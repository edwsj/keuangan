// Budgets and recurring transactions.
import { all, get, scalar, write } from './db.js';
import { iso, periodRange, todayISO, summary } from './repo.js';
import { parseISO } from './ui.js';

// ================= Budgets =================

function categorySpent(categoryId, start, end) {
  return scalar(
    `SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
     JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND t.date >= ? AND t.date < ? AND (c.id = ? OR c.parent_id = ?)`,
    [start, end, categoryId, categoryId]
  );
}
function spent(b, start, end) {
  return b.category_id ? categorySpent(b.category_id, start, end) : summary(start, end).expense;
}

/**
 * Budgets with progress for the period at `offset` (0 = current).
 * available = amount + carry (carry = last period's unused amount when rollover is on).
 */
export function listBudgets(offset = 0) {
  const p = periodRange(new Date(), offset);
  const prev = periodRange(new Date(), offset - 1);
  const rows = all(
    `SELECT b.*, c.name, c.icon, c.color, c.archived
     FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
     ORDER BY b.category_id IS NOT NULL, c.sort_order, c.id`
  );
  return rows.map((b) => {
    const used = spent(b, p.start, p.end);
    // Carry only from periods after the budget was created.
    const createdDay = b.created_at.slice(0, 10);
    const carry = b.rollover && prev.end > createdDay ? Math.max(0, b.amount - spent(b, prev.start, prev.end)) : 0;
    const available = b.amount + carry;
    return {
      ...b,
      name: b.category_id ? b.name : 'All spending',
      icon: b.category_id ? b.icon : '🎯',
      spent: used, carry, available,
      remaining: available - used,
      pct: available ? used / available : 0,
    };
  });
}
/** Status for a budget: ok / warning (>= 80%) / over (> 100%). */
export function budgetStatus(b) {
  if (b.spent > b.available) return 'over';
  if (b.pct >= 0.8) return 'warning';
  return 'ok';
}
export function getBudget(id) {
  return get('SELECT * FROM budgets WHERE id = ?', [id]);
}
export function saveBudget(b) {
  if (!(b.amount > 0)) throw new Error('Budget amount must be more than 0.');
  const clash = scalar('SELECT id FROM budgets WHERE category_id IS ? AND id IS NOT ?', [b.category_id || null, b.id || null]);
  if (clash) throw new Error('That category already has a budget.');
  return write(({ run, lastId }) => {
    if (b.id) {
      run('UPDATE budgets SET category_id=?, amount=?, rollover=? WHERE id=?', [b.category_id || null, b.amount, b.rollover ? 1 : 0, b.id]);
      return b.id;
    }
    run('INSERT INTO budgets (category_id, amount, rollover) VALUES (?,?,?)', [b.category_id || null, b.amount, b.rollover ? 1 : 0]);
    return lastId();
  });
}
export function deleteBudget(id) {
  return write(({ run }) => run('DELETE FROM budgets WHERE id = ?', [id]));
}

// ================= Recurring =================

export const FREQUENCIES = {
  daily: { label: 'Daily', unit: 'day' },
  weekly: { label: 'Weekly', unit: 'week' },
  monthly: { label: 'Monthly', unit: 'month' },
  yearly: { label: 'Yearly', unit: 'year' },
};
export function describeSchedule(r) {
  const f = FREQUENCIES[r.frequency];
  return r.every === 1 ? f.label : `Every ${r.every} ${f.unit}s`;
}

/** Occurrence n (0-based) of a schedule. Monthly/yearly keep the start day (31 → last day of shorter months). */
function occurrence(r, n) {
  const s = parseISO(r.start_date);
  const k = n * r.every;
  if (r.frequency === 'daily') return iso(new Date(s.getFullYear(), s.getMonth(), s.getDate() + k));
  if (r.frequency === 'weekly') return iso(new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7 * k));
  const months = r.frequency === 'monthly' ? k : 12 * k;
  const y = s.getFullYear();
  const m = s.getMonth() + months;
  const last = new Date(y, m + 1, 0).getDate();
  return iso(new Date(y, m, Math.min(s.getDate(), last)));
}
/** First occurrence strictly after `after` (or the first one when after is null), honoring end_date. */
function firstOccurrenceAfter(r, after) {
  for (let n = 0; n < 100000; n++) {
    const d = occurrence(r, n);
    if (r.end_date && d > r.end_date) return null;
    if (!after || d > after) return d;
  }
  return null;
}
function lastPostedDate(id) {
  return scalar('SELECT MAX(date) FROM transactions WHERE recurring_id = ?', [id]);
}
function nextAfter(r, date) {
  return firstOccurrenceAfter(r, date);
}

export function listRecurring() {
  return all(
    `SELECT r.*, a.name AS account_name, a.icon AS account_icon, ta.name AS to_account_name,
            c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
            (SELECT COUNT(*) FROM transactions t WHERE t.recurring_id = r.id) AS posted
     FROM recurring r
     JOIN accounts a ON a.id = r.account_id
     LEFT JOIN accounts ta ON ta.id = r.to_account_id
     LEFT JOIN categories c ON c.id = r.category_id
     ORDER BY r.active DESC, r.next_date IS NULL, r.next_date, r.id`
  );
}
export function getRecurring(id) {
  return get('SELECT * FROM recurring WHERE id = ?', [id]);
}

function validateRecurring(r) {
  if (!(r.amount > 0)) throw new Error('Amount must be more than 0.');
  if (!r.account_id) throw new Error('Choose an account.');
  if (!r.start_date) throw new Error('Start date is required.');
  if (r.end_date && r.end_date < r.start_date) throw new Error('End date must be after the start date.');
  if (!(r.every >= 1)) throw new Error('Repeat interval must be at least 1.');
  if (r.type === 'transfer') {
    if (!r.to_account_id) throw new Error('Choose the destination account.');
    if (r.to_account_id === r.account_id) throw new Error('Source and destination must be different.');
  } else if (!r.category_id) throw new Error('Choose a category.');
}

export function saveRecurring(r) {
  validateRecurring(r);
  const rec = { ...r };
  // Next occurrence: first scheduled date after the last one already recorded.
  rec.next_date = firstOccurrenceAfter(rec, r.id ? lastPostedDate(r.id) : null);
  const vals = [
    rec.type, rec.amount, rec.account_id,
    rec.type === 'transfer' ? rec.to_account_id : null,
    rec.type === 'transfer' ? null : rec.category_id,
    rec.type === 'transfer' ? rec.fee || 0 : 0,
    rec.note || '', rec.frequency, rec.every, rec.start_date, rec.end_date || null, rec.next_date,
    rec.auto_post ? 1 : 0, rec.active ? 1 : 0,
  ];
  return write(({ run, lastId }) => {
    if (r.id) {
      run(
        `UPDATE recurring SET type=?, amount=?, account_id=?, to_account_id=?, category_id=?, fee=?, note=?,
           frequency=?, every=?, start_date=?, end_date=?, next_date=?, auto_post=?, active=? WHERE id=?`,
        [...vals, r.id]
      );
      return r.id;
    }
    run(
      `INSERT INTO recurring (type, amount, account_id, to_account_id, category_id, fee, note,
         frequency, every, start_date, end_date, next_date, auto_post, active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      vals
    );
    return lastId();
  });
}

export function deleteRecurring(id) {
  return write(({ run }) => {
    run('UPDATE transactions SET recurring_id = NULL WHERE recurring_id = ?', [id]);
    run('DELETE FROM recurring WHERE id = ?', [id]);
  });
}

function postInto(run, r, date, amount = r.amount) {
  run(
    'INSERT INTO transactions (type, date, amount, account_id, to_account_id, category_id, fee, note, recurring_id) VALUES (?,?,?,?,?,?,?,?,?)',
    [r.type, date, amount, r.account_id, r.to_account_id, r.category_id, r.fee, r.note, r.id]
  );
}

/** Record the due occurrence (optionally with a different amount), then move to the next one. */
export function postNext(id, amount) {
  const r = getRecurring(id);
  if (!r || !r.next_date) return Promise.resolve();
  return write(({ run }) => {
    postInto(run, r, r.next_date, amount || r.amount);
    run('UPDATE recurring SET next_date = ? WHERE id = ?', [nextAfter(r, r.next_date), id]);
  });
}
/** Skip the due occurrence without recording it. */
export function skipNext(id) {
  const r = getRecurring(id);
  if (!r || !r.next_date) return Promise.resolve();
  return write(({ run }) => run('UPDATE recurring SET next_date = ? WHERE id = ?', [nextAfter(r, r.next_date), id]));
}

/** Record every auto-post occurrence that is due up to today. Returns how many were recorded. */
export async function runAutoPost(today = todayISO()) {
  const due = all("SELECT * FROM recurring WHERE active = 1 AND auto_post = 1 AND next_date IS NOT NULL AND next_date <= ?", [today]);
  if (!due.length) return 0;
  let count = 0;
  await write(({ run }) => {
    for (const r of due) {
      let next = r.next_date;
      let guard = 0;
      while (next && next <= today && guard++ < 1000) {
        postInto(run, r, next);
        count++;
        next = nextAfter(r, next);
      }
      run('UPDATE recurring SET next_date = ? WHERE id = ?', [next, r.id]);
    }
  });
  return count;
}

/** Active schedules whose next date is within `days` from today (overdue included). */
export function upcoming(days = 7, today = todayISO()) {
  const t = parseISO(today);
  const horizon = iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() + days));
  return listRecurring()
    .filter((r) => r.active && r.next_date && r.next_date <= horizon)
    .map((r) => ({ ...r, due: r.next_date <= today }));
}
