// Savings goals.
import { all, get, scalar, write } from './db.js';
import { getAccount, todayISO } from './repo.js';
import { parseISO } from './ui.js';

/** Months left until `dateISO`, rounded up (0 when the date has passed). */
function monthsUntil(dateISO) {
  const days = (parseISO(dateISO) - parseISO(todayISO())) / 86400000;
  return days <= 0 ? 0 : Math.ceil(days / 30.4375);
}

function withProgress(g) {
  const acc = g.account_id ? getAccount(g.account_id) : null;
  const saved = acc ? Math.max(0, acc.balance) : scalar('SELECT COALESCE(SUM(amount), 0) FROM goal_entries WHERE goal_id = ?', [g.id]);
  const remaining = Math.max(0, g.target - saved);
  const done = saved >= g.target;
  let perMonth = null;
  let overdue = false;
  if (g.target_date && !done) {
    const months = monthsUntil(g.target_date);
    if (months === 0) overdue = true;
    else perMonth = Math.ceil(remaining / months);
  }
  return {
    ...g,
    account_name: acc?.name || null,
    saved, remaining, done, perMonth, overdue,
    pct: Math.min(1, saved / g.target),
  };
}

export function listGoals({ includeArchived = false } = {}) {
  return all(`SELECT * FROM goals ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY archived, sort_order, id`).map(withProgress);
}
export function getGoal(id) {
  const g = get('SELECT * FROM goals WHERE id = ?', [id]);
  return g ? withProgress(g) : null;
}
export function goalEntries(goalId) {
  return all('SELECT * FROM goal_entries WHERE goal_id = ? ORDER BY date DESC, id DESC', [goalId]);
}

export function saveGoal(g) {
  if (!g.name) throw new Error('Nama wajib diisi.');
  if (!(g.target > 0)) throw new Error('Jumlah target harus lebih dari 0.');
  return write(({ run, lastId }) => {
    const vals = [g.name, g.icon, g.color, g.target, g.target_date || null, g.account_id || null, g.archived ? 1 : 0];
    if (g.id) {
      run('UPDATE goals SET name=?, icon=?, color=?, target=?, target_date=?, account_id=?, archived=? WHERE id=?', [...vals, g.id]);
      return g.id;
    }
    const order = scalar('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM goals');
    run('INSERT INTO goals (name, icon, color, target, target_date, account_id, archived, sort_order) VALUES (?,?,?,?,?,?,?,?)', [...vals, order]);
    return lastId();
  });
}
export function deleteGoal(id) {
  return write(({ run }) => {
    run('DELETE FROM goal_entries WHERE goal_id = ?', [id]);
    run('DELETE FROM goals WHERE id = ?', [id]);
  });
}
/** Add (positive) or withdraw (negative) money for a manually tracked goal. */
export function addGoalEntry(goalId, amount, date, note = '') {
  if (!amount) throw new Error('Jumlah wajib diisi.');
  if (!date) throw new Error('Tanggal wajib diisi.');
  return write(({ run }) => run('INSERT INTO goal_entries (goal_id, date, amount, note) VALUES (?,?,?,?)', [goalId, date, amount, note]));
}
export function deleteGoalEntry(id) {
  return write(({ run }) => run('DELETE FROM goal_entries WHERE id = ?', [id]));
}
