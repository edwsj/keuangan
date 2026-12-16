// Credit cards: limit, statement cycle, bill and installments.
//
// Approach (decided with the user): a purchase is an expense for its full amount on the day it is
// bought, so the card balance (negative = debt) always equals what is owed to the bank. Converting it
// to installments only changes what each monthly statement bills; the unbilled principal still uses
// up the limit, as banks do.
import { all, get, scalar, write } from './db.js';
import { getAccount, listAccounts, clampDay, iso, todayISO } from './repo.js';
import { parseISO } from './ui.js';

const ym = (y, m) => { const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const parseYM = (s) => { const [y, m] = s.split('-').map(Number); return [y, m - 1]; };
export const addMonths = (s, n) => { const [y, m] = parseYM(s); return ym(y, m + n); };

/** Statement (closing) date of the cycle named by month (y, m). Without a statement day: month end. */
function statementOn(acc, y, m) {
  return iso(acc.statement_day ? clampDay(y, m, acc.statement_day) : new Date(y, m + 1, 0));
}
export function statementDateOf(acc, month) {
  const [y, m] = parseYM(month);
  return statementOn(acc, y, m);
}
/** 'YYYY-MM' of the statement that will include a purchase made on dateISO. */
export function cycleOf(acc, dateISO) {
  const d = parseISO(dateISO);
  const y = d.getFullYear(), m = d.getMonth();
  return dateISO <= statementOn(acc, y, m) ? ym(y, m) : ym(y, m + 1);
}
/** Latest statement date on or before `today` (only meaningful with a statement day). */
function lastStatement(acc, today) {
  const c = cycleOf(acc, today);
  const s = statementDateOf(acc, c);
  return s === today ? s : statementDateOf(acc, addMonths(c, -1));
}
/** Due date for the statement closing on S. A due day after the statement day falls in the same month. */
function dueDateFor(acc, S) {
  if (!acc.due_day) return null;
  const d = parseISO(S);
  const sameMonth = acc.due_day > d.getDate();
  return iso(clampDay(d.getFullYear(), d.getMonth() + (sameMonth ? 0 : 1), acc.due_day));
}

/** Installment schedule: equal amounts, the last one takes the rounding difference. */
export function schedule(plan, amount, acc) {
  const per = Math.floor(amount / plan.months);
  // An early payoff bills everything left on the statement that follows the payoff date.
  const payoffStatement = plan.paid_off_date ? statementDateOf(acc, cycleOf(acc, plan.paid_off_date)) : null;
  return Array.from({ length: plan.months }, (_, i) => {
    const month = addMonths(plan.first_month, i);
    const date = statementDateOf(acc, month);
    const billedOn = payoffStatement && date > payoffStatement ? payoffStatement : date;
    return { n: i + 1, month, date, billedOn, early: billedOn !== date, amount: i === plan.months - 1 ? amount - per * (plan.months - 1) : per };
  });
}

function plansFor(acc) {
  return all(
    `SELECT i.*, t.amount, t.date AS tx_date, t.note, c.name AS category_name, c.icon AS category_icon, p.name AS parent_category_name
     FROM installments i
     JOIN transactions t ON t.id = i.transaction_id
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN categories p ON p.id = c.parent_id
     WHERE t.account_id = ? AND t.type = 'expense'
     ORDER BY t.date DESC, t.id DESC`,
    [acc.id]
  ).map((p) => ({ ...p, items: schedule(p, p.amount, acc) }));
}

/** Principal of purchases made by `S` that statements up to S have not billed yet. */
const unbilledAt = (plans, S) =>
  plans.filter((p) => p.tx_date <= S).reduce((s, p) => s + p.items.filter((it) => it.billedOn > S).reduce((a, it) => a + it.amount, 0), 0);

/**
 * Shared-limit group this card belongs to, or null when it uses its own limit.
 * The root (parent) card holds the group limit; members point to it with limit_parent_id and may
 * have their own cap (credit_limit). A parent that is gone, archived, not a card, or itself a member
 * is ignored, so the card falls back to its own limit.
 */
export function limitGroup(acc) {
  let root = acc;
  if (acc.limit_parent_id) {
    const p = getAccount(acc.limit_parent_id);
    root = p && p.type === 'credit' && !p.archived && !p.limit_parent_id ? p : null;
    if (!root) return null;
  }
  const kids = all(`SELECT id FROM accounts WHERE limit_parent_id = ? AND type = 'credit'`, [root.id]).map((r) => getAccount(r.id));
  if (!kids.length) return null;
  const members = [root, ...kids].map((m) => ({ id: m.id, name: m.name, icon: m.icon, used: Math.max(0, -m.balance), cap: m.id === root.id ? 0 : m.credit_limit || 0 }));
  const principal = [root, ...kids].reduce((s, m) => s + plansFor(m).reduce((x, p) => x + p.items.filter((it) => it.billedOn > todayISO()).reduce((y, it) => y + it.amount, 0), 0), 0);
  return {
    root: { id: root.id, name: root.name },
    isRoot: root.id === acc.id,
    limit: root.credit_limit || 0,
    used: members.reduce((s, m) => s + m.used, 0),
    cap: root.id === acc.id ? 0 : acc.credit_limit || 0,
    members,
    principal,
  };
}

/** Everything the card page and Home need. */
export function creditStatus(accOrId, today = todayISO()) {
  const acc = typeof accOrId === 'object' ? accOrId : getAccount(accOrId);
  if (!acc || acc.type !== 'credit') return null;
  const plans = plansFor(acc);
  const used = Math.max(0, -acc.balance);
  const group = limitGroup(acc);
  let limit, available, pct;
  if (group) {
    const groupAvail = group.limit - group.used;
    const capAvail = group.cap ? group.cap - used : Infinity;
    limit = group.limit;
    // Parent without a limit yet: only the card's own cap (if any) applies.
    available = group.limit ? Math.min(groupAvail, capAvail) : group.cap ? capAvail : null;
    pct = Math.max(group.limit ? group.used / group.limit : 0, group.cap ? used / group.cap : 0);
  } else {
    limit = acc.credit_limit || 0;
    available = limit ? limit - used : null;
    pct = limit ? used / limit : 0;
  }

  const nextS = statementDateOf(acc, cycleOf(acc, today));
  const active = [], finished = [];
  for (const p of plans) {
    const billed = p.items.filter((it) => it.billedOn <= today);
    const left = p.items.filter((it) => it.billedOn > today);
    const info = {
      ...p,
      billedCount: billed.length,
      remaining: left.reduce((s, it) => s + it.amount, 0),
      perMonth: p.items[0].amount,
      nextAmount: p.items.filter((it) => it.billedOn === nextS).reduce((s, it) => s + it.amount, 0),
      lastMonth: p.items[p.items.length - 1].month,
    };
    (left.length ? active : finished).push(info);
  }

  let bill = null;
  if (acc.statement_day) {
    const S = lastStatement(acc, today);
    const owedAtS = Math.max(0, -getAccount(acc.id, S).balance);
    const amount = Math.max(0, owedAtS - unbilledAt(plans, S));
    // Money that came into the card after the statement: payments (transfers in) and refunds.
    const paid = scalar(
      `SELECT COALESCE(SUM(amount), 0) FROM transactions
       WHERE date > ? AND date <= ? AND ((type = 'transfer' AND to_account_id = ?) OR (type = 'income' AND account_id = ?))`,
      [S, today, acc.id, acc.id]
    );
    const due = dueDateFor(acc, S);
    const prevS = statementDateOf(acc, addMonths(cycleOf(acc, S), -1));
    const start = parseISO(prevS); start.setDate(start.getDate() + 1);
    const remaining = Math.max(0, amount - paid);
    const daysLeft = due ? Math.round((parseISO(due) - parseISO(today)) / 86400000) : null;
    bill = {
      statementDate: S, cycleStart: iso(start), amount, paid, remaining, due, daysLeft,
      status: remaining <= 0 ? (amount > 0 ? 'paid' : 'none') : daysLeft !== null && daysLeft < 0 ? 'overdue' : daysLeft !== null && daysLeft <= 7 ? 'soon' : 'open',
    };
  }

  return {
    acc, limit, used, available, pct, group,
    active, finished,
    nextStatement: nextS,
    installmentsNext: active.reduce((s, p) => s + p.nextAmount, 0),
    bill,
  };
}

/** Credit cards whose bill needs attention: unpaid and due within `days` (or overdue). */
export function billsDue(days = 7, today = todayISO()) {
  return listAccounts()
    .filter((a) => a.type === 'credit' && a.statement_day && a.due_day)
    .map((a) => creditStatus(a, today))
    .filter((s) => s.bill && s.bill.remaining > 0 && s.bill.daysLeft !== null && s.bill.daysLeft <= days);
}

/** Installments billed on the upcoming statements of all cards. */
export function installmentsThisCycle(today = todayISO()) {
  return listAccounts()
    .filter((a) => a.type === 'credit')
    .map((a) => creditStatus(a, today))
    .filter((s) => s.installmentsNext > 0);
}

export function getInstallment(txId) {
  return get('SELECT * FROM installments WHERE transaction_id = ?', [txId]);
}
/** Early payoff: everything still unbilled goes on the statement after `date`. */
export function payOffInstallment(txId, date = todayISO()) {
  return write(({ run }) => run('UPDATE installments SET paid_off_date = ? WHERE transaction_id = ?', [date, txId]));
}
export function undoPayOff(txId) {
  return write(({ run }) => run('UPDATE installments SET paid_off_date = NULL WHERE transaction_id = ?', [txId]));
}
export function cancelInstallment(txId) {
  return write(({ run }) => run('DELETE FROM installments WHERE transaction_id = ?', [txId]));
}
