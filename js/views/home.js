import { $, esc, money, fmtPeriod, attempt } from '../ui.js';
import { listAccounts, periodRange, summary, expenseByCategory, listTransactions, iso } from '../repo.js';
import { getMeta, setMeta } from '../db.js';
import { txRow, changed } from './common.js';
import { openTxForm } from './txform.js';
import { backupDue, doBackup } from './more.js';
import { listBudgets, upcoming } from '../plan.js';
import { budgetRow, daysLeftIn } from './budgets.js';
import { recurringRow, openRecurringAction } from './recurring.js';
import { listGoals } from '../goals.js';
import { goalCard } from './goals.js';

const TOP_N = 5;

export function render() {
  const hidden = getMeta('hide_balance') === '1';
  const accounts = listAccounts();
  const total = accounts.filter((a) => a.include_in_total).reduce((s, a) => s + a.balance, 0);

  const cur = periodRange(new Date(), 0);
  const prev = periodRange(new Date(), -1);
  const s = summary(cur.start, cur.end);

  // Fair comparison: spending so far this period vs. the same number of days into last period.
  const today = new Date();
  const elapsed = Math.floor((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - cur.startDate) / 86400000) + 1;
  const totalDays = Math.round((cur.endDate - cur.startDate) / 86400000);
  const prevSameCut = iso(new Date(prev.startDate.getFullYear(), prev.startDate.getMonth(), prev.startDate.getDate() + elapsed));
  const prevSoFar = summary(prev.start, prevSameCut < prev.end ? prevSameCut : prev.end).expense;
  const dailyAvg = Math.round(s.expense / elapsed);
  const projected = dailyAvg * totalDays;

  let delta = '';
  if (prevSoFar > 0 && s.expense > 0) {
    const pct = Math.round(((s.expense - prevSoFar) / prevSoFar) * 100);
    delta = pct === 0
      ? 'Spending is the same as this point last period.'
      : `Spending is <b class="${pct > 0 ? 'expense' : 'income'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'}</b> than this point last period.`;
  }

  // Top categories; everything past TOP_N folds into "Other".
  const cats = expenseByCategory(cur.start, cur.end);
  const top = cats.slice(0, TOP_N);
  if (cats.length > TOP_N) {
    top.push({ id: -1, name: 'Other', icon: '⋯', total: cats.slice(TOP_N).reduce((a, c) => a + c.total, 0) });
  }
  const catTotal = cats.reduce((a, c) => a + c.total, 0);
  const maxCat = Math.max(1, ...top.map((c) => c.total));

  const recent = listTransactions({ limit: 8 });
  const budgets = listBudgets(0).sort((a, b) => b.pct - a.pct);
  const soon = upcoming(7);
  const goals = listGoals().filter((g) => !g.done).slice(0, 3);
  const due = backupDue();

  return {
    title: 'Keuangan',
    html: `
      ${due !== null ? `
        <div class="banner">
          <span>💾 ${due === Infinity ? "You haven't made a backup yet." : `Last backup was ${due} days ago.`}</span>
          <button class="btn small primary" id="h-backup">Back up</button>
        </div>` : ''}

      <div class="card hero">
        <div class="label">Total balance <button class="eye" id="h-eye" aria-label="${hidden ? 'Show' : 'Hide'} balances">${hidden ? '👁 Show' : '🙈 Hide'}</button></div>
        <div class="big num">${money(total, { hidden })}</div>
      </div>

      <div class="card">
        <div class="card-title"><span>${esc(fmtPeriod(cur))}</span><a href="#/transactions?reset">History ›</a></div>
        <div class="stats">
          <div class="stat"><div class="k">Income</div><div class="v num income">${money(s.income, { hidden })}</div></div>
          <div class="stat"><div class="k">Expense</div><div class="v num expense">${money(s.expense, { hidden })}</div></div>
          <div class="stat full"><span class="k">Net (income − expense)</span><span class="v num">${money(s.net, { signed: true, hidden })}</span></div>
        </div>
        ${s.expense ? `<div class="delta">Daily average <b class="num">${money(dailyAvg, { hidden })}</b> · on pace for <b class="num">${money(projected, { hidden })}</b> this period.</div>` : ''}
        ${delta && !hidden ? `<div class="delta">${delta}</div>` : ''}
      </div>

      ${soon.length ? `
        <div class="card" style="padding:0">
          <div class="card-title" style="padding:14px 16px 0"><span>Upcoming (7 days)</span><a href="#/recurring">All ›</a></div>
          <div id="h-soon">${soon.map((r) => recurringRow(r)).join('')}</div>
        </div>` : ''}

      ${budgets.length ? `
        <div class="card">
          <div class="card-title"><span>Budgets</span><a href="#/budgets">All ›</a></div>
          <div class="budgets" id="h-budgets">${budgets.slice(0, 4).map((b) => budgetRow(b, { daysLeft: daysLeftIn(cur), hidden })).join('')}</div>
        </div>` : ''}

      ${goals.length ? `
        <div class="card">
          <div class="card-title"><span>Savings goals</span><a href="#/goals">All ›</a></div>
          <div class="goals">${goals.map((g) => goalCard(g, { hidden })).join('')}</div>
        </div>` : ''}

      ${accounts.length ? `
        <div class="section-label">Accounts</div>
        <div class="hscroll">
          ${accounts.map((a) => `
            <a class="acc-card" href="#/account/${a.id}" style="--c:${esc(a.color)}">
              <div class="n">${esc(a.icon)} ${esc(a.name)}</div>
              <div class="b num ${a.balance < 0 ? 'expense' : ''}">${money(a.balance, { hidden })}</div>
            </a>`).join('')}
          <a class="acc-card" href="#/accounts" style="--c:var(--border)"><div class="n">Manage</div><div class="b">＋ / ✏️</div></a>
        </div>` : ''}

      <div class="card">
        <div class="card-title"><span>Top spending</span><span class="muted small">${esc(fmtPeriod(cur))}</span></div>
        ${top.length ? `
          <div class="bars" role="list">
            ${top.map((c) => {
              const pct = catTotal ? Math.round((c.total / catTotal) * 100) : 0;
              return `
              <div class="bar-row" role="listitem" title="${esc(c.name)}: ${money(c.total)} (${pct}%)">
                <div class="top">
                  <span class="name">${esc(c.icon)} ${esc(c.name)}<span class="pct">${pct}%</span></span>
                  <span class="num">${money(c.total, { hidden })}</span>
                </div>
                <div class="bar-track"><div class="bar-fill" style="width:${(c.total / maxCat) * 100}%"></div></div>
              </div>`;
            }).join('')}
          </div>` : '<div class="empty small">No spending recorded this period.</div>'}
      </div>

      <div class="card" style="padding:0">
        <div class="card-title" style="padding:14px 16px 0"><span>Recent transactions</span><a href="#/transactions?reset">See all ›</a></div>
        ${recent.length
          ? `<div id="h-recent">${recent.map((t) => txRow(t, { showDate: true })).join('')}</div>`
          : `<div class="empty"><div class="big">✍️</div>No transactions yet.<br>Tap <b>＋</b> to add your first one.</div>`}
      </div>`,
    mount(root) {
      $('#h-eye', root).onclick = async () => { await setMeta('hide_balance', hidden ? '0' : '1'); changed(); };
      $('#h-backup', root)?.addEventListener('click', () => attempt(doBackup).then(changed));
      $('#h-soon', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rec]');
        b && openRecurringAction(Number(b.dataset.rec));
      });
      $('#h-budgets', root)?.addEventListener('click', () => (location.hash = '#/budgets'));
      $('#h-recent', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
    },
  };
}
