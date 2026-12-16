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
import { billsDue, installmentsThisCycle } from '../credit.js';
import { fmtDate } from '../ui.js';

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
      ? 'Pengeluaran sama dengan titik yang sama periode lalu.'
      : `Pengeluaran <b class="${pct > 0 ? 'expense' : 'income'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% ${pct > 0 ? 'lebih banyak' : 'lebih sedikit'}</b> dibanding titik yang sama periode lalu.`;
  }

  // Top categories; everything past TOP_N folds into "Other".
  const cats = expenseByCategory(cur.start, cur.end);
  const top = cats.slice(0, TOP_N);
  if (cats.length > TOP_N) {
    top.push({ id: -1, name: 'Lainnya', icon: '⋯', total: cats.slice(TOP_N).reduce((a, c) => a + c.total, 0) });
  }
  const catTotal = cats.reduce((a, c) => a + c.total, 0);
  const maxCat = Math.max(1, ...top.map((c) => c.total));

  const recent = listTransactions({ limit: 8 });
  const budgets = listBudgets(0).sort((a, b) => b.pct - a.pct);
  const soon = upcoming(7);
  const goals = listGoals().filter((g) => !g.done).slice(0, 3);
  const due = backupDue();
  const bills = billsDue(7);
  const instCards = installmentsThisCycle();
  const instTotal = instCards.reduce((x, c) => x + c.installmentsNext, 0);
  const billWhen = (b) => (b.daysLeft < 0 ? `⛔ Terlambat ${-b.daysLeft} hari` : b.daysLeft === 0 ? '⚠️ Jatuh tempo hari ini' : `⚠️ ${b.daysLeft} hari lagi`);

  return {
    title: 'Keuangan',
    html: `
      ${due !== null ? `
        <div class="banner">
          <span>💾 ${due === Infinity ? 'Anda belum pernah membuat cadangan.' : `Cadangan terakhir ${due} hari lalu.`}</span>
          <button class="btn small primary" id="h-backup">Cadangkan</button>
        </div>` : ''}

      <div class="card hero">
        <div class="label">Total saldo <button class="eye" id="h-eye" aria-label="${hidden ? 'Tampilkan' : 'Sembunyikan'} saldo">${hidden ? '👁 Tampilkan' : '🙈 Sembunyikan'}</button></div>
        <div class="big num">${money(total, { hidden })}</div>
      </div>

      <div class="card">
        <div class="card-title"><span>${esc(fmtPeriod(cur))}</span><a href="#/transactions?reset">Riwayat ›</a></div>
        <div class="stats">
          <div class="stat"><div class="k">Pemasukan</div><div class="v num income">${money(s.income, { hidden })}</div></div>
          <div class="stat"><div class="k">Pengeluaran</div><div class="v num expense">${money(s.expense, { hidden })}</div></div>
          <div class="stat full"><span class="k">Selisih (pemasukan − pengeluaran)</span><span class="v num">${money(s.net, { signed: true, hidden })}</span></div>
        </div>
        ${s.expense ? `<div class="delta">Rata-rata harian <b class="num">${money(dailyAvg, { hidden })}</b> · perkiraan <b class="num">${money(projected, { hidden })}</b> untuk periode ini.</div>` : ''}
        ${delta && !hidden ? `<div class="delta">${delta}</div>` : ''}
      </div>

      ${bills.length || instTotal ? `
        <div class="card" style="padding:0">
          <div class="card-title" style="padding:14px 16px 0"><span>Kartu kredit</span></div>
          <div class="list flat">
            ${bills.map((c) => `
              <a class="row cc-plan" href="#/account/${c.acc.id}">
                <div class="ic" style="--c:${esc(c.acc.color)}">${esc(c.acc.icon)}</div>
                <div class="main"><div class="t">Tagihan ${esc(c.acc.name)}</div>
                  <div class="s"><span class="${c.bill.daysLeft < 0 ? 'expense' : ''}">${billWhen(c.bill)}</span> · jatuh tempo ${esc(fmtDate(c.bill.due))}</div></div>
                <div class="amt num expense">${money(c.bill.remaining, { hidden })}</div>
              </a>`).join('')}
            ${instTotal ? `
              <div class="row static cc-plan">
                <div class="ic">💳</div>
                <div class="main"><div class="t">Cicilan berikutnya</div>
                  <div class="s">${instCards.map((c) => esc(c.acc.name)).join(', ')} · ${instCards.reduce((x, c) => x + c.active.filter((p) => p.nextAmount).length, 0)} cicilan</div></div>
                <div class="amt num">${money(instTotal, { hidden })}</div>
              </div>` : ''}
          </div>
        </div>` : ''}

      ${soon.length ? `
        <div class="card" style="padding:0">
          <div class="card-title" style="padding:14px 16px 0"><span>Akan datang (7 hari)</span><a href="#/recurring">Semua ›</a></div>
          <div id="h-soon">${soon.map((r) => recurringRow(r)).join('')}</div>
        </div>` : ''}

      ${budgets.length ? `
        <div class="card">
          <div class="card-title"><span>Anggaran</span><a href="#/budgets">Semua ›</a></div>
          <div class="budgets" id="h-budgets">${budgets.slice(0, 4).map((b) => budgetRow(b, { daysLeft: daysLeftIn(cur), hidden })).join('')}</div>
        </div>` : ''}

      ${goals.length ? `
        <div class="card">
          <div class="card-title"><span>Target tabungan</span><a href="#/goals">Semua ›</a></div>
          <div class="goals">${goals.map((g) => goalCard(g, { hidden })).join('')}</div>
        </div>` : ''}

      ${accounts.length ? `
        <div class="section-label">Akun</div>
        <div class="hscroll">
          ${accounts.map((a) => `
            <a class="acc-card" href="#/account/${a.id}" style="--c:${esc(a.color)}">
              <div class="n">${esc(a.icon)} ${esc(a.name)}</div>
              <div class="b num ${a.balance < 0 ? 'expense' : ''}">${money(a.balance, { hidden })}</div>
            </a>`).join('')}
          <a class="acc-card" href="#/accounts" style="--c:var(--border)"><div class="n">Kelola</div><div class="b">＋ / ✏️</div></a>
        </div>` : ''}

      <div class="card">
        <div class="card-title"><span>Pengeluaran terbesar</span><span class="muted small">${esc(fmtPeriod(cur))}</span></div>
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
          </div>` : '<div class="empty small">Belum ada pengeluaran di periode ini.</div>'}
      </div>

      <div class="card" style="padding:0">
        <div class="card-title" style="padding:14px 16px 0"><span>Transaksi terakhir</span><a href="#/transactions?reset">Lihat semua ›</a></div>
        ${recent.length
          ? `<div id="h-recent">${recent.map((t) => txRow(t, { showDate: true })).join('')}</div>`
          : `<div class="empty"><div class="big">✍️</div>Belum ada transaksi.<br>Ketuk <b>＋</b> untuk menambah yang pertama.</div>`}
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
