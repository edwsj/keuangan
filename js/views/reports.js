import { $, esc, money, moneyShort, fmtPeriod, toast, attempt } from '../ui.js';
import { listAccounts, categoryTree, periodRange, listTransactions } from '../repo.js';
import { cashflow, categoryBreakdown, incomeBreakdown, categoryTrend, netWorth, statement, RANGES, resolveRange } from '../reports.js';
import { listBudgets } from '../plan.js';
import { columnChart, lineChart, tableView } from '../charts.js';
import { budgetRow } from './budgets.js';
import { txRow, changed } from './common.js';
import { openTxForm } from './txform.js';

// Remembered choices per report.
const state = {
  periods: 6,
  range: 'p0',
  kind: 'expense',
  parent: null,
  trendCat: null,
  account: null,
  budgetOffset: 0,
};

const REPORTS = {
  cashflow: { icon: '📊', title: 'Cash flow', sub: 'Income vs expense per period', render: cashflowReport },
  spending: { icon: '🍩', title: 'Spending by category', sub: 'Where the money went, with change vs before', render: spendingReport },
  trend: { icon: '📈', title: 'Category trend', sub: 'One category over time', render: trendReport },
  budget: { icon: '🎯', title: 'Budget vs actual', sub: 'How each budget did', render: budgetReport },
  statement: { icon: '🧾', title: 'Account statement', sub: 'Opening, in, out, closing', render: statementReport },
  networth: { icon: '🏦', title: 'Net worth', sub: 'Total balance over time', render: networthReport },
  export: { icon: '⬇️', title: 'Export CSV', sub: 'Transactions for Excel / Sheets', render: exportReport },
};

export function render() {
  return {
    title: 'Reports',
    html: `<div class="list">${Object.entries(REPORTS).map(([k, r]) => `
      <a class="row" href="#/reports/${k}">
        <div class="ic">${r.icon}</div>
        <div class="main"><div class="t">${r.title}</div><div class="s">${r.sub}</div></div>
        <span class="muted">›</span>
      </a>`).join('')}</div>`,
  };
}

export function report([key]) {
  const r = REPORTS[key];
  if (!r) return { title: 'Reports', back: '#/reports', html: '<div class="empty">Report not found.</div>' };
  return { title: r.title, back: '#/reports', ...r.render() };
}

// ---------- shared controls ----------
const periodsSelect = () => `
  <select id="r-n" class="input" aria-label="Number of periods">
    ${[3, 6, 12].map((n) => `<option value="${n}" ${state.periods === n ? 'selected' : ''}>Last ${n} periods</option>`).join('')}
  </select>`;
const rangeSelect = () => `
  <select id="r-range" class="input" aria-label="Date range">
    ${RANGES.map(([k, l]) => `<option value="${k}" ${state.range === k ? 'selected' : ''}>${l}</option>`).join('')}
  </select>`;
function bindControls(root) {
  const n = $('#r-n', root);
  n && (n.onchange = () => { state.periods = Number(n.value); changed(); });
  const r = $('#r-range', root);
  r && (r.onchange = () => { state.range = r.value; changed(); });
}
const pctChange = (cur, prev) => {
  if (!prev) return cur ? 'new' : '';
  const p = Math.round(((cur - prev) / prev) * 100);
  return p === 0 ? '±0%' : `${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%`;
};

// ---------- Cash flow ----------
function cashflowReport() {
  const data = cashflow(state.periods);
  const n = data.length;
  const avgIn = Math.round(data.reduce((s, d) => s + d.income, 0) / n);
  const avgOut = Math.round(data.reduce((s, d) => s + d.expense, 0) / n);
  const totIn = data.reduce((s, d) => s + d.income, 0);
  const totNet = data.reduce((s, d) => s + d.net, 0);
  const rate = totIn ? Math.round((totNet / totIn) * 100) : null;
  return {
    html: `
      <div class="filters">${periodsSelect()}</div>
      <div class="card">
        <div id="r-chart"></div>
        ${tableView(['Period', 'Income', 'Expense', 'Net'], data.map((d) => [d.label, money(d.income), money(d.expense), money(d.net, { signed: true })]))}
      </div>
      <div class="stats">
        <div class="stat"><div class="k">Avg income / period</div><div class="v num">${money(avgIn)}</div></div>
        <div class="stat"><div class="k">Avg expense / period</div><div class="v num">${money(avgOut)}</div></div>
        <div class="stat"><div class="k">Total saved</div><div class="v num ${totNet < 0 ? 'expense' : ''}">${money(totNet, { signed: true })}</div></div>
        <div class="stat"><div class="k">Savings rate</div><div class="v num">${rate === null ? '—' : rate + '%'}</div></div>
      </div>
      <p class="hint">Savings rate = (income − expense) ÷ income. Transfers between your accounts are not counted; transfer fees are.</p>`,
    mount(root) {
      bindControls(root);
      columnChart($('#r-chart', root), {
        labels: data.map((d) => d.short),
        titles: data.map((d) => d.label),
        series: [
          { name: 'Income', color: '--series-1', values: data.map((d) => d.income) },
          { name: 'Expense', color: '--series-2', values: data.map((d) => d.expense) },
        ],
        extra: (i) => [{ value: money(data[i].net, { signed: true }), label: 'Net' }],
      }, { ariaLabel: 'Income and expense per period' });
    },
  };
}

// ---------- Spending by category ----------
function spendingReport() {
  const range = resolveRange(state.range);
  const isExpense = state.kind === 'expense';
  const parentInfo = isExpense && state.parent ? categoryTree('expense', { includeArchived: true }).find((c) => c.id === state.parent) : null;
  if (!parentInfo) state.parent = null;
  const res = isExpense ? categoryBreakdown(range.start, range.end, state.parent) : incomeBreakdown(range.start, range.end);
  const max = Math.max(1, ...res.rows.map((r) => r.total));
  return {
    html: `
      <div class="seg">
        <label><input type="radio" name="r-kind" value="expense" ${isExpense ? 'checked' : ''}><span>Expense</span></label>
        <label><input type="radio" name="r-kind" value="income" ${!isExpense ? 'checked' : ''}><span>Income</span></label>
      </div>
      <div class="filters">${rangeSelect()}</div>
      <div class="card">
        <div class="card-title"><span>${parentInfo ? `<button class="btn small" id="r-up">‹ All</button> ${esc(parentInfo.icon)} ${esc(parentInfo.name)}` : isExpense ? 'Expense' : 'Income'}</span><b class="num">${money(res.total)}</b></div>
        <div class="muted small" style="margin:-6px 0 12px">${esc(range.label)}</div>
        ${res.rows.length ? `
          <div class="bars">
            ${res.rows.map((r) => `
              <${isExpense && !state.parent && r.id ? 'button' : 'div'} class="bar-row ${isExpense && !state.parent && r.id ? 'tap' : ''}" data-cat="${r.id}"
                  title="${esc(r.name)}: ${money(r.total)}">
                <div class="top">
                  <span class="name">${esc(r.icon || '')} ${esc(r.name)}<span class="pct">${Math.round(r.share * 100)}%</span></span>
                  <span class="num">${money(r.total)}</span>
                </div>
                <div class="bar-track"><div class="bar-fill" style="width:${(r.total / max) * 100}%"></div></div>
                ${isExpense ? `<div class="sub muted">vs before: ${money(r.prev)} <b>${pctChange(r.total, r.prev)}</b></div>` : ''}
              </${isExpense && !state.parent && r.id ? 'button' : 'div'}>`).join('')}
          </div>
          ${isExpense && !state.parent ? '<p class="hint">Tap a category to see its sub-categories.</p>' : ''}
          ${tableView(isExpense ? ['Category', 'Amount', 'Share', 'Before'] : ['Category', 'Amount', 'Share'],
            res.rows.map((r) => isExpense ? [r.name, money(r.total), Math.round(r.share * 100) + '%', money(r.prev)] : [r.name, money(r.total), Math.round(r.share * 100) + '%']))}`
          : `<div class="empty small">No ${state.kind} in this range.</div>`}
      </div>
      ${isExpense ? '<p class="hint">"Before" is the same number of days right before this range.</p>' : ''}`,
    mount(root) {
      bindControls(root);
      root.querySelectorAll('input[name=r-kind]').forEach((x) => (x.onchange = () => { state.kind = x.value; state.parent = null; changed(); }));
      $('#r-up', root)?.addEventListener('click', () => { state.parent = null; changed(); });
      root.querySelectorAll('.bar-row.tap').forEach((b) => (b.onclick = () => { state.parent = Number(b.dataset.cat); changed(); }));
    },
  };
}

// ---------- Category trend ----------
function trendReport() {
  const exp = categoryTree('expense', { includeArchived: true });
  const inc = categoryTree('income', { includeArchived: true });
  if (!state.trendCat) state.trendCat = exp[0]?.id;
  const cat = [...exp, ...inc].find((c) => c.id === state.trendCat);
  const data = cat ? categoryTrend(cat.id, state.periods) : [];
  const avg = data.length ? Math.round(data.reduce((s, d) => s + d.total, 0) / data.length) : 0;
  const opt = (c) => `<option value="${c.id}" ${c.id === state.trendCat ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`;
  return {
    html: `
      <div class="filters">
        <select id="r-cat" class="input" aria-label="Category">
          <optgroup label="Expense">${exp.map(opt).join('')}</optgroup>
          <optgroup label="Income">${inc.map(opt).join('')}</optgroup>
        </select>
      </div>
      <div class="filters">${periodsSelect()}</div>
      ${cat ? `
        <div class="card">
          <div class="card-title"><span>${esc(cat.icon)} ${esc(cat.name)}</span><span class="muted small">avg ${money(avg)} / period</span></div>
          <div id="r-chart"></div>
          ${tableView(['Period', 'Amount'], data.map((d) => [d.label, money(d.total)]))}
        </div>
        <p class="hint">Includes its sub-categories.</p>` : '<div class="empty">No categories.</div>'}`,
    mount(root) {
      bindControls(root);
      $('#r-cat', root).onchange = (e) => { state.trendCat = Number(e.target.value); changed(); };
      if (!cat) return;
      columnChart($('#r-chart', root), {
        labels: data.map((d) => d.short),
        titles: data.map((d) => d.label),
        series: [{ name: cat.name, color: '--series-1', values: data.map((d) => d.total) }],
        refLine: avg ? { value: avg, label: `Avg ${moneyShort(avg)}` } : null,
      }, { ariaLabel: `${cat.name} per period` });
    },
  };
}

// ---------- Budget vs actual ----------
function budgetReport() {
  const p = periodRange(new Date(), state.budgetOffset);
  const list = listBudgets(state.budgetOffset);
  return {
    html: `
      <div class="period-nav">
        <button class="icon-btn" id="rb-prev" aria-label="Previous period">‹</button>
        <div class="lbl">${esc(fmtPeriod(p))}</div>
        <button class="icon-btn" id="rb-next" aria-label="Next period" ${state.budgetOffset >= 0 ? 'disabled' : ''}>›</button>
      </div>
      ${list.length ? `
        <div class="card budgets">${list.map((b) => budgetRow(b, { button: false })).join('')}
          ${tableView(['Budget', 'Limit', 'Spent', 'Left'], list.map((b) => [b.name, money(b.available), money(b.spent), money(b.remaining)]))}
        </div>
        <div class="stats">
          <div class="stat"><div class="k">Within budget</div><div class="v">${list.filter((b) => b.spent <= b.available).length} of ${list.length}</div></div>
          <div class="stat"><div class="k">Over budget</div><div class="v ${list.some((b) => b.spent > b.available) ? 'expense' : ''}">${list.filter((b) => b.spent > b.available).length}</div></div>
        </div>`
      : '<div class="empty"><div class="big">🎯</div>No budgets yet.<br><br><a class="btn primary" href="#/budgets">Set up budgets</a></div>'}`,
    mount(root) {
      $('#rb-prev', root).onclick = () => { state.budgetOffset--; changed(); };
      $('#rb-next', root).onclick = () => { state.budgetOffset = Math.min(0, state.budgetOffset + 1); changed(); };
    },
  };
}

// ---------- Account statement ----------
function statementReport() {
  const accounts = listAccounts({ includeArchived: true });
  if (!accounts.length) return { html: '<div class="empty">No accounts.</div>' };
  if (!accounts.some((a) => a.id === state.account)) state.account = accounts[0].id;
  const range = resolveRange(state.range);
  const s = statement(state.account, range.start, range.end);
  return {
    html: `
      <div class="filters">
        <select id="r-acc" class="input" aria-label="Account">
          ${accounts.map((a) => `<option value="${a.id}" ${a.id === state.account ? 'selected' : ''}>${esc(a.icon)} ${esc(a.name)}${a.archived ? ' (archived)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="filters">${rangeSelect()}</div>
      <div class="card">
        <div class="muted small" style="margin-bottom:6px">${esc(range.label)}</div>
        <div class="kv"><span class="k">Opening balance</span><span class="num">${money(s.opening)}</span></div>
        <div class="kv"><span class="k">Money in</span><span class="num income">${money(s.moneyIn, { signed: true })}</span></div>
        <div class="kv"><span class="k">Money out</span><span class="num expense">${money(s.moneyOut)}</span></div>
        <div class="kv" style="border-top:1px solid var(--border);margin-top:4px;padding-top:8px"><b>Closing balance</b><b class="num">${money(s.closing)}</b></div>
      </div>
      ${s.rows.length ? `
        <div class="list" id="r-rows">${s.rows.map((t) => `
          <div class="stmt">${txRow(t, { accountId: state.account, showDate: true })}<div class="run num">Balance ${money(t.running)}</div></div>`).join('')}
        </div>` : '<div class="empty small">No transactions in this range.</div>'}`,
    mount(root) {
      bindControls(root);
      $('#r-acc', root).onchange = (e) => { state.account = Number(e.target.value); changed(); };
      $('#r-rows', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
    },
  };
}

// ---------- Net worth ----------
function networthReport() {
  const data = netWorth(Math.max(state.periods, 3));
  const last = data[data.length - 1];
  const first = data[0];
  const diff = last.total - first.total;
  return {
    html: `
      <div class="filters">${periodsSelect()}</div>
      <div class="stats" style="margin-bottom:12px">
        <div class="stat full"><span class="k">Net worth now</span><span class="v num">${money(last.total)}</span></div>
        <div class="stat"><div class="k">Assets</div><div class="v num">${money(last.assets)}</div></div>
        <div class="stat"><div class="k">Debts</div><div class="v num expense">${money(last.debts)}</div></div>
      </div>
      <div class="card">
        <div class="card-title"><span>End-of-period balance</span><span class="small ${diff < 0 ? 'expense' : 'income'}">${money(diff, { signed: true })}</span></div>
        <div id="r-chart"></div>
        ${tableView(['Period end', 'Net worth', 'Assets', 'Debts'], data.map((d) => [d.label, money(d.total), money(d.assets), money(d.debts)]))}
      </div>
      <p class="hint">Sum of accounts marked "Include in total" (archived ones too). Credit card debt counts as negative.</p>`,
    mount(root) {
      bindControls(root);
      lineChart($('#r-chart', root), {
        labels: data.map((d) => d.short),
        titles: data.map((d) => d.label),
        values: data.map((d) => d.total),
        name: 'Net worth',
        color: '--series-1',
        extra: (i) => [{ value: money(data[i].assets), label: 'Assets' }, { value: money(data[i].debts), label: 'Debts' }],
      }, { ariaLabel: 'Net worth over time' });
    },
  };
}

// ---------- Export CSV ----------
function exportReport() {
  return {
    html: `
      <form id="ex" class="card">
        <div class="field"><label for="r-range">Range</label>${rangeSelect()}
          <label class="check"><input type="checkbox" id="ex-all"> All transactions (ignore range)</label></div>
        <div class="field"><label for="ex-sep">Separator</label>
          <select id="ex-sep" class="input">
            <option value=",">Comma ( , )</option>
            <option value=";">Semicolon ( ; ) — if Excel puts everything in one column</option>
          </select></div>
        <button class="btn primary block" type="submit">⬇️ Download CSV</button>
        <p class="hint">Columns: date, type, amount, account, to account, category, sub-category, fee, note. Expenses are negative so a SUM gives the net.</p>
      </form>`,
    mount(root) {
      $('#r-range', root).onchange = (e) => { state.range = e.target.value; };
      $('#ex', root).onsubmit = (e) => {
        e.preventDefault();
        attempt(() => {
          const all = $('#ex-all', root).checked;
          const range = resolveRange(state.range);
          const rows = listTransactions(all ? {} : { start: range.start, end: range.end }).reverse();
          if (!rows.length) throw new Error('No transactions to export.');
          downloadCsv(rows, $('#ex-sep', root).value, all ? 'all' : `${range.start}_to_${range.end}`);
        });
      };
    },
  };
}

function downloadCsv(rows, sep, label) {
  const cell = (v) => {
    const s = String(v ?? '');
    return /["\n\r,;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [['Date', 'Type', 'Amount', 'Account', 'To account', 'Category', 'Sub-category', 'Fee', 'Note']];
  for (const t of rows) {
    const amount = t.type === 'expense' ? -t.amount : t.amount;
    const cat = t.parent_category_name || t.category_name || '';
    const sub = t.parent_category_name ? t.category_name : '';
    lines.push([t.date, t.type, amount, t.account_name, t.to_account_name || '', cat, sub, t.fee || '', t.note]);
  }
  // BOM so Excel reads UTF-8 (emoji, accents) correctly.
  const csv = '﻿' + lines.map((l) => l.map(cell).join(sep)).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `keuangan-transactions-${label}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(`Exported ${rows.length} transactions`, 'ok');
}
