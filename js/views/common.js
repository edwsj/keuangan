import { esc, money, fmtDate } from '../ui.js';

export const changed = () => window.dispatchEvent(new Event('data-changed'));

export const TYPE_LABELS = { expense: 'Pengeluaran', income: 'Pemasukan', transfer: 'Transfer', adjustment: 'Penyesuaian' };

/**
 * One transaction row. With `accountId`, transfers show as in/out relative to that account.
 */
export function txRow(t, { accountId, showDate = false } = {}) {
  let icon, color, title, sub, amount, cls;
  const note = t.note ? ` · ${t.note}` : '';
  const date = showDate ? `${fmtDate(t.date)} · ` : '';
  if (t.type === 'transfer') {
    icon = '🔁'; color = '#868e96';
    title = t.note || 'Transfer';
    sub = `${t.account_name} → ${t.to_account_name}${t.fee ? ` · biaya ${money(t.fee)}` : ''}`;
    if (accountId && Number(accountId) === t.to_account_id) { amount = t.amount; cls = 'income'; }
    else if (accountId) { amount = -(t.amount + t.fee); cls = 'expense'; }
    else { amount = t.amount; cls = ''; }
  } else if (t.type === 'adjustment') {
    icon = '⚖️'; color = '#868e96';
    title = 'Penyesuaian saldo';
    sub = `${t.account_name}${note}`;
    amount = t.amount; cls = t.amount < 0 ? 'expense' : 'income';
  } else {
    icon = t.category_icon || '🏷️'; color = t.category_color;
    title = t.parent_category_name ? `${t.category_name}` : t.category_name || '(tanpa kategori)';
    sub = `${t.parent_category_name ? t.parent_category_name + ' · ' : ''}${t.account_name}${note}`;
    amount = t.type === 'income' ? t.amount : -t.amount;
    cls = t.type;
  }
  return `
    <button class="row" data-tx="${t.id}">
      <div class="ic" style="--c:${esc(color)}">${esc(icon)}</div>
      <div class="main"><div class="t">${esc(title)}</div><div class="s">${esc(date + sub)}</div>${t.tags?.length || t.inst_months ? `<div class="tags">${t.inst_months ? `<span class="tag inst">💳 Cicilan ${t.inst_months}×</span>` : ''}${(t.tags || []).map((g) => `<span class="tag">#${esc(g)}</span>`).join('')}</div>` : ''}</div>
      <div class="amt num ${cls}">${money(amount, { signed: cls === 'income' })}</div>
    </button>`;
}

/** Transactions grouped by date with a daily net. */
export function txGroupedList(rows, opts = {}) {
  if (!rows.length) return '';
  const groups = [];
  for (const t of rows) {
    let g = groups[groups.length - 1];
    if (!g || g.date !== t.date) groups.push((g = { date: t.date, rows: [], net: 0 }));
    g.rows.push(t);
    if (t.type === 'income') g.net += t.amount;
    if (t.type === 'expense') g.net -= t.amount;
    if (t.type === 'transfer') g.net -= t.fee;
  }
  return groups.map((g) => `
    <div class="day-head"><span>${esc(fmtDate(g.date))}</span><span class="num">${g.net ? money(g.net, { signed: true }) : ''}</span></div>
    <div class="list">${g.rows.map((t) => txRow(t, opts)).join('')}</div>`).join('');
}
