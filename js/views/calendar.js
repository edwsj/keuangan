// Spending calendar: one period as a month grid, shaded by how much was spent each day.
import { $, esc, money, moneyShort, fmtPeriod, fmtDate } from '../ui.js';
import { periodRange, iso, todayISO, listTransactions } from '../repo.js';
import { dailyTotals } from '../reports.js';
import { txRow } from './common.js';
import { openTxForm } from './txform.js';

const view = { offset: 0, selected: null };
const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const LEVELS = 4;

/** 0 = no spending, 1..LEVELS relative to the period's biggest day. */
const level = (amount, max) => (amount > 0 ? Math.max(1, Math.ceil((amount / max) * LEVELS)) : 0);

export function render() {
  const p = periodRange(new Date(), view.offset);
  const today = todayISO();
  const totals = dailyTotals(p.start, p.end);

  const days = [];
  for (let d = new Date(p.startDate); iso(d) < p.end; d.setDate(d.getDate() + 1)) days.push(iso(d));
  if (!days.includes(view.selected)) view.selected = days.includes(today) ? today : null;

  const spend = (d) => totals[d]?.expense || 0;
  const max = Math.max(1, ...days.map(spend));
  const elapsed = days.filter((d) => d <= today);
  const total = days.reduce((s, d) => s + spend(d), 0);
  const noSpend = elapsed.filter((d) => !spend(d)).length;
  const top = days.reduce((b, d) => (spend(d) > spend(b) ? d : b), days[0]);
  const lead = (p.startDate.getDay() + 6) % 7; // Monday first

  const cells = [
    ...Array.from({ length: lead }, () => '<div class="cal-cell blank" aria-hidden="true"></div>'),
    ...days.map((d) => {
      const e = spend(d);
      const lv = level(e, max);
      const dayNum = Number(d.slice(8));
      const cls = ['cal-cell', `lv${lv}`, d === today ? 'today' : '', d > today ? 'future' : '', d === view.selected ? 'sel' : ''].join(' ');
      const label = `${fmtDate(d)}: ${e ? 'pengeluaran ' + money(e) : 'tidak ada pengeluaran'}`;
      return `<button class="${cls}" data-day="${d}" aria-label="${esc(label)}" aria-pressed="${d === view.selected}">
        <span class="d">${dayNum}</span><span class="v num">${e ? esc(moneyShort(e)) : ''}</span></button>`;
    }),
  ].join('');

  return {
    title: 'Kalender',
    back: '#/transactions',
    html: `
      <div class="period-nav">
        <button class="icon-btn" id="c-prev" aria-label="Periode sebelumnya">‹</button>
        <div class="lbl">${esc(fmtPeriod(p))}</div>
        <button class="icon-btn" id="c-next" aria-label="Periode berikutnya" ${view.offset >= 0 ? 'disabled' : ''}>›</button>
      </div>
      <div class="stats">
        <div class="stat"><div class="k">Total pengeluaran</div><div class="v num expense">${money(total)}</div></div>
        <div class="stat"><div class="k">Rata-rata / hari</div><div class="v num">${money(elapsed.length ? Math.round(elapsed.reduce((s, d) => s + spend(d), 0) / elapsed.length) : 0)}</div></div>
        <div class="stat"><div class="k">Hari tanpa pengeluaran</div><div class="v num">${noSpend} <span class="muted small">dari ${elapsed.length}</span></div></div>
        <div class="stat"><div class="k">Hari terboros</div><div class="v small">${spend(top) ? `${esc(fmtDate(top))}<br><b class="num">${money(spend(top))}</b>` : '—'}</div></div>
      </div>
      <div class="card cal">
        <div class="cal-grid cal-head">${WEEKDAYS.map((w) => `<div>${w}</div>`).join('')}</div>
        <div class="cal-grid" id="c-grid">${cells}</div>
        <div class="cal-legend" aria-hidden="true"><span>Sedikit</span>${Array.from({ length: LEVELS }, (_, i) => `<i class="lv${i + 1}"></i>`).join('')}<span>Banyak</span></div>
      </div>
      <div id="c-day"></div>`,
    mount(root) {
      $('#c-prev', root).onclick = () => { view.offset--; view.selected = null; rerender(root); };
      $('#c-next', root).onclick = () => { view.offset = Math.min(0, view.offset + 1); view.selected = null; rerender(root); };
      $('#c-grid', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-day]');
        if (!b) return;
        view.selected = b.dataset.day;
        root.querySelectorAll('.cal-cell.sel').forEach((c) => { c.classList.remove('sel'); c.setAttribute('aria-pressed', 'false'); });
        b.classList.add('sel');
        b.setAttribute('aria-pressed', 'true');
        drawDay(root, totals);
      });
      $('#c-day', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
      drawDay(root, totals);
    },
  };
}

function rerender(root) {
  const out = render();
  root.innerHTML = out.html;
  out.mount(root);
}

function drawDay(root, totals) {
  const el = $('#c-day', root);
  const d = view.selected;
  if (!d) { el.innerHTML = '<p class="hint" style="text-align:center">Ketuk tanggal untuk melihat transaksinya.</p>'; return; }
  const next = new Date(d + 'T00:00:00');
  next.setDate(next.getDate() + 1);
  const rows = listTransactions({ start: d, end: iso(next) });
  const t = totals[d] || { expense: 0, income: 0 };
  el.innerHTML = `
    <div class="day-head"><span>${esc(fmtDate(d))}</span>
      <span class="num">${t.expense ? `<span class="expense">−${money(t.expense)}</span>` : ''}${t.income ? ` <span class="income">+${money(t.income)}</span>` : ''}</span></div>
    ${rows.length ? `<div class="list">${rows.map((x) => txRow(x)).join('')}</div>` : '<div class="empty small">Tidak ada transaksi di tanggal ini.</div>'}`;
}
