// Report queries.
import { all, scalar } from './db.js';
import { periodRange, summary, iso, listAccounts, getAccount, listTransactions } from './repo.js';
import { parseISO, fmtPeriod } from './ui.js';

const shortMonth = new Intl.DateTimeFormat('id-ID', { month: 'short' });
const shortDay = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' });

/** Last n periods, oldest first, each with a short axis label. */
export function lastPeriods(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const p = periodRange(new Date(), -i);
    const startsOnFirst = p.startDate.getDate() === 1;
    const short = startsOnFirst
      ? shortMonth.format(p.startDate) + (p.startDate.getMonth() === 0 || out.length === 0 ? ` ${String(p.startDate.getFullYear()).slice(2)}` : '')
      : shortDay.format(p.startDate);
    out.push({ ...p, short, label: fmtPeriod(p) });
  }
  return out;
}

/** Named date ranges for snapshot reports. */
export const RANGES = [
  ['p0', 'Periode ini'],
  ['p-1', 'Periode lalu'],
  ['n3', '3 periode terakhir'],
  ['n6', '6 periode terakhir'],
  ['n12', '12 periode terakhir'],
  ['y0', 'Tahun ini'],
  ['y-1', 'Tahun lalu'],
];
export function resolveRange(key) {
  const now = new Date();
  if (key === 'p0' || key === 'p-1') {
    const p = periodRange(now, key === 'p0' ? 0 : -1);
    return { start: p.start, end: p.end, label: fmtPeriod(p) };
  }
  if (key[0] === 'n') {
    const n = Number(key.slice(1));
    const first = periodRange(now, -(n - 1));
    const last = periodRange(now, 0);
    return { start: first.start, end: last.end, label: `${fmtPeriod(first)} – ${fmtPeriod(last)}` };
  }
  const y = now.getFullYear() + (key === 'y0' ? 0 : -1);
  return { start: `${y}-01-01`, end: `${y + 1}-01-01`, label: String(y) };
}
/** The range of equal length right before [start, end), for comparisons. */
export function previousRange(start, end) {
  const s = parseISO(start);
  const e = parseISO(end);
  const days = Math.round((e - s) / 86400000);
  return { start: iso(new Date(s.getFullYear(), s.getMonth(), s.getDate() - days)), end: start };
}

// ---------- Cash flow ----------
export function cashflow(n) {
  return lastPeriods(n).map((p) => ({ ...p, ...summary(p.start, p.end) }));
}

// ---------- Spending by category ----------
/**
 * Expense totals by top-level category, or by sub-category of `parentId`.
 * Each row has total, prev (same-length range before), and share of the whole.
 */
export function categoryBreakdown(start, end, parentId = null) {
  const prev = previousRange(start, end);
  const groupExpr = parentId ? 'c.id' : 'COALESCE(p.id, c.id)';
  const where = parentId ? 'AND (c.id = ? OR c.parent_id = ?)' : '';
  const sql = (s, e) => all(
    `SELECT ${groupExpr} AS id, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id LEFT JOIN categories p ON p.id = c.parent_id
     WHERE t.type = 'expense' AND t.date >= ? AND t.date < ? ${where}
     GROUP BY 1`,
    parentId ? [s, e, parentId, parentId] : [s, e]
  );
  const cur = sql(start, end);
  const before = Object.fromEntries(sql(prev.start, prev.end).map((r) => [r.id, r.total]));
  const meta = Object.fromEntries(all('SELECT id, name, icon, color, parent_id FROM categories').map((c) => [c.id, c]));
  const rows = cur.map((r) => ({ ...meta[r.id], id: r.id, total: r.total, prev: before[r.id] || 0 }));
  if (!parentId) {
    const fees = scalar("SELECT COALESCE(SUM(fee),0) FROM transactions WHERE type='transfer' AND date >= ? AND date < ?", [start, end]);
    const feesPrev = scalar("SELECT COALESCE(SUM(fee),0) FROM transactions WHERE type='transfer' AND date >= ? AND date < ?", [prev.start, prev.end]);
    if (fees) rows.push({ id: 0, name: 'Biaya transfer', icon: '🔁', total: fees, prev: feesPrev });
  }
  // A parent with spending booked directly on it shows as "(General)" in the drill-down.
  if (parentId) rows.forEach((r) => { if (r.id === parentId) r.name = `${r.name} (umum)`; });
  const sum = rows.reduce((a, r) => a + r.total, 0);
  return { rows: rows.sort((a, b) => b.total - a.total).map((r) => ({ ...r, share: sum ? r.total / sum : 0 })), total: sum };
}

/** Income totals by category for [start, end). */
export function incomeBreakdown(start, end) {
  const rows = all(
    `SELECT COALESCE(p.id, c.id) AS id, COALESCE(p.name, c.name) AS name, COALESCE(p.icon, c.icon) AS icon, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id LEFT JOIN categories p ON p.id = c.parent_id
     WHERE t.type = 'income' AND t.date >= ? AND t.date < ? GROUP BY 1 ORDER BY total DESC`,
    [start, end]
  );
  const sum = rows.reduce((a, r) => a + r.total, 0);
  return { rows: rows.map((r) => ({ ...r, share: sum ? r.total / sum : 0 })), total: sum };
}

// ---------- Category trend ----------
export function categoryTrend(categoryId, n) {
  return lastPeriods(n).map((p) => ({
    ...p,
    total: scalar(
      `SELECT COALESCE(SUM(t.amount), 0) FROM transactions t JOIN categories c ON c.id = t.category_id
       WHERE t.type IN ('expense','income') AND t.date >= ? AND t.date < ? AND (c.id = ? OR c.parent_id = ?)`,
      [p.start, p.end, categoryId, categoryId]
    ),
  }));
}

// ---------- Net worth ----------
function dayBefore(isoDate) {
  const d = parseISO(isoDate);
  return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
}
/** Total of included accounts (archived too) at the end of each of the last n periods. */
export function netWorth(n) {
  return lastPeriods(n).map((p) => {
    const accs = listAccounts({ includeArchived: true, asOf: dayBefore(p.end) }).filter((a) => a.include_in_total);
    const assets = accs.filter((a) => a.balance > 0).reduce((s, a) => s + a.balance, 0);
    const debts = accs.filter((a) => a.balance < 0).reduce((s, a) => s + a.balance, 0);
    return { ...p, total: assets + debts, assets, debts };
  });
}

// ---------- Account statement ----------
export function statement(accountId, start, end) {
  const acc = getAccount(accountId);
  const bal = (asOf) => listAccounts({ includeArchived: true, asOf }).find((a) => a.id === accountId).balance;
  const opening = bal(dayBefore(start));
  const closing = bal(dayBefore(end));
  // Oldest first so we can compute the running balance.
  const rows = listTransactions({ accountId, start, end }).reverse();
  rows.forEach((t) => {
    if (t.type === 'income' || t.type === 'adjustment') t.delta = t.amount;
    else if (t.type === 'expense') t.delta = -t.amount;
    else t.delta = t.to_account_id === accountId ? t.amount : -(t.amount + t.fee);
  });
  let run = opening;
  rows.forEach((r) => { run += r.delta; r.running = run; });
  const moneyIn = rows.filter((r) => r.delta > 0).reduce((s, r) => s + r.delta, 0);
  const moneyOut = rows.filter((r) => r.delta < 0).reduce((s, r) => s + r.delta, 0);
  return { account: acc, opening, closing, moneyIn, moneyOut, rows };
}

/** Daily totals in [start, end): { 'YYYY-MM-DD': { expense, income } }. Transfer fees count as expense. */
export function dailyTotals(start, end) {
  const out = {};
  for (const r of all(
    `SELECT date,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount WHEN type = 'transfer' THEN fee END), 0) AS expense,
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0) AS income
     FROM transactions WHERE date >= ? AND date < ? GROUP BY date`,
    [start, end]
  )) out[r.date] = { expense: r.expense, income: r.income };
  return out;
}
