// Credit card part of the account page: limit, current bill, installments.
import { $, esc, money, fmtDate, openSheet, closeSheet, attempt, confirmDialog } from '../ui.js';
import { creditStatus, payOffInstallment, undoPayOff, cancelInstallment } from '../credit.js';
import { todayISO } from '../repo.js';
import { changed } from './common.js';
import { openTxForm } from './txform.js';

const monthFmt = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' });
const monthShort = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' });
export const fmtMonth = (m, short = false) => {
  const [y, mm] = m.split('-').map(Number);
  return (short ? monthShort : monthFmt).format(new Date(y, mm - 1, 1));
};
const planName = (p) => p.note || p.category_name || 'Cicilan';

function dueText(b) {
  if (b.status === 'paid') return '<span class="pill ok">✓ Lunas</span>';
  if (b.status === 'none') return '<span class="muted small">Tidak ada tagihan</span>';
  if (b.daysLeft === null) return '';
  if (b.daysLeft < 0) return `<span class="pill bad">⛔ Terlambat ${-b.daysLeft} hari</span>`;
  if (b.daysLeft === 0) return '<span class="pill warn">⚠️ Jatuh tempo hari ini</span>';
  return `<span class="pill ${b.daysLeft <= 7 ? 'warn' : ''}">${b.daysLeft <= 7 ? '⚠️ ' : ''}${b.daysLeft} hari lagi</span>`;
}

export function creditSection(a) {
  const s = creditStatus(a);
  const pct = Math.round(s.pct * 100);
  const st = s.pct > 1 || (s.available !== null && s.available < 0) ? 'over' : pct >= 80 ? 'warning' : '';
  const b = s.bill;
  const g = s.group;

  const groupCard = g && (g.limit || g.cap) ? `
    <div class="card">
      <div class="card-title"><span>🔗 Limit gabungan</span><span class="muted small">${pct}% terpakai</span></div>
      <div class="meter ${st}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Limit ${pct}% terpakai"><div style="width:${Math.min(100, s.pct * 100)}%"></div></div>
      ${g.limit ? `
        <div class="kv" style="margin-top:10px"><span class="k">Limit gabungan</span><span class="num">${money(g.limit)}</span></div>
        <div class="kv"><span class="k">Terpakai semua kartu</span><span class="num expense">${money(g.used)}</span></div>
        ${g.members.map((m) => `<div class="kv sub-kv"><span class="k">${esc(m.icon)} ${esc(m.name)}${m.id === g.root.id ? ' (induk)' : ''}${m.cap ? ` · batas ${money(m.cap)}` : ''}</span><span class="num">${money(m.used)}</span></div>`).join('')}
        <div class="kv"><span class="k">Sisa limit gabungan</span><span class="num ${g.limit - g.used < 0 ? 'expense' : ''}">${money(g.limit - g.used)}</span></div>` : '<div class="hint" style="margin-top:8px">Isi limit gabungan di kartu induk untuk menghitung sisa limit.</div>'}
      ${g.cap ? `<div class="kv"><span class="k">Batas kartu ini</span><span class="num">${money(g.cap)} · sisa ${money(g.cap - s.used)}</span></div>` : ''}
      ${s.available !== null ? `<div class="kv"><b>Sisa limit kartu ini</b><b class="num ${s.available < 0 ? 'expense' : ''}">${money(s.available)}</b></div>` : ''}
      ${g.cap && g.limit && g.limit - g.used < g.cap - s.used ? '<div class="hint">Sisa limit kartu ini dibatasi oleh sisa limit gabungan.</div>' : g.cap && g.limit ? '<div class="hint">Sisa limit kartu ini dibatasi oleh batas kartunya.</div>' : ''}
      ${g.principal ? `<div class="hint">Terpakai termasuk sisa pokok cicilan semua kartu ${money(g.principal)}.</div>` : ''}
      ${g.isRoot ? '' : `<a class="btn small" href="#/account/${g.root.id}" style="margin-top:8px">Buka kartu induk ›</a>`}
    </div>` : '';

  const limitCard = g ? groupCard : s.limit ? `
    <div class="card">
      <div class="card-title"><span>Limit</span><span class="muted small">${pct}% terpakai</span></div>
      <div class="meter ${st}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Limit ${pct}% terpakai"><div style="width:${Math.min(100, s.pct * 100)}%"></div></div>
      <div class="kv" style="margin-top:10px"><span class="k">Limit kredit</span><span class="num">${money(s.limit)}</span></div>
      <div class="kv"><span class="k">Terpakai</span><span class="num expense">${money(s.used)}</span></div>
      <div class="kv"><b>Sisa limit</b><b class="num ${s.available < 0 ? 'expense' : ''}">${money(s.available)}</b></div>
      ${s.active.length ? `<div class="hint">Terpakai termasuk sisa pokok cicilan ${money(s.active.reduce((x, p) => x + p.remaining, 0))}.</div>` : ''}
    </div>` : '';

  const billCard = b ? `
    <div class="card">
      <div class="card-title"><span>Tagihan</span>${dueText(b)}</div>
      <div class="muted small" style="margin:-6px 0 8px">Periode ${esc(fmtDate(b.cycleStart))} – ${esc(fmtDate(b.statementDate))}</div>
      <div class="kv"><span class="k">Total tagihan</span><span class="num">${money(b.amount)}</span></div>
      <div class="kv"><span class="k">Sudah dibayar</span><span class="num income">${money(b.paid)}</span></div>
      <div class="kv"><b>Sisa tagihan</b><b class="num ${b.remaining ? 'expense' : ''}">${money(b.remaining)}</b></div>
      ${b.due ? `<div class="kv"><span class="k">Jatuh tempo</span><span>${esc(fmtDate(b.due))}</span></div>` : '<div class="hint">Isi tanggal jatuh tempo (✏️) untuk pengingat.</div>'}
      ${b.remaining ? '<button class="btn primary block" id="cc-pay" style="margin-top:10px">💸 Bayar tagihan</button>' : ''}
      <div class="hint">Tagihan berikutnya dicetak ${esc(fmtDate(s.nextStatement))}${s.installmentsNext ? `, termasuk cicilan ${money(s.installmentsNext)}` : ''}. Bayar dengan transfer dari rekening ke kartu ini.</div>
    </div>` : `
    <div class="card"><div class="card-title"><span>Tagihan</span></div>
      <p class="muted small" style="margin:0">Isi <b>tanggal cetak tagihan</b> dan <b>jatuh tempo</b> lewat tombol ✏️ untuk melihat tagihan per siklus dan pengingat jatuh tempo.</p>
      ${s.limit ? '' : '<p class="muted small">Isi juga <b>limit kredit</b> untuk melihat sisa limit.</p>'}
    </div>`;

  const planRow = (p) => `
    <button class="row cc-plan" data-inst="${p.transaction_id}">
      <div class="ic">💳</div>
      <div class="main"><div class="t">${esc(planName(p))}</div>
        <div class="s">${p.paid_off_date ? 'Dilunasi · ' : `Cicilan ${p.billedCount}/${p.months} · `}${money(p.perMonth)}/bulan · s/d ${esc(fmtMonth(p.lastMonth, true))}</div></div>
      <div class="amt num">${p.remaining ? `<span class="muted small">sisa</span><br>${money(p.remaining)}` : money(p.amount)}</div>
    </button>`;
  const plansCard = s.active.length || s.finished.length ? `
    <div class="card" style="padding:0">
      <div class="card-title" style="padding:14px 16px 0"><span>Cicilan aktif</span><span class="muted small">${s.active.length ? `${money(s.installmentsNext)} di tagihan berikutnya` : ''}</span></div>
      ${s.active.length ? `<div class="list flat" id="cc-plans">${s.active.map(planRow).join('')}</div>` : '<p class="muted small" style="padding:0 16px">Tidak ada cicilan aktif.</p>'}
      ${s.finished.length ? `<details class="cc-done"><summary>Cicilan selesai (${s.finished.length})</summary><div class="list flat" id="cc-plans-done">${s.finished.map(planRow).join('')}</div></details>` : ''}
    </div>` : '';

  return limitCard + billCard + plansCard;
}

export function bindCreditSection(root, a) {
  $('#cc-pay', root)?.addEventListener('click', () => {
    const b = creditStatus(a).bill;
    openTxForm({ type: 'transfer', toAccountId: a.id, amount: b.remaining, note: `Bayar tagihan ${a.name}` });
  });
  for (const id of ['#cc-plans', '#cc-plans-done']) {
    $(id, root)?.addEventListener('click', (e) => {
      const r = e.target.closest('[data-inst]');
      if (!r) return;
      const s = creditStatus(a);
      const p = [...s.active, ...s.finished].find((x) => x.transaction_id === Number(r.dataset.inst));
      p && openPlan(a, p);
    });
  }
}

function openPlan(a, p) {
  const today = todayISO();
  openSheet(planName(p), `
    <div class="kv"><span class="k">Total</span><b class="num">${money(p.amount)}</b></div>
    <div class="kv"><span class="k">Tanggal beli</span><span>${esc(fmtDate(p.tx_date))}</span></div>
    <div class="kv"><span class="k">Tenor</span><span>${p.months} bulan · ${money(p.perMonth)}/bulan</span></div>
    <div class="kv"><span class="k">Sisa pokok</span><b class="num">${money(p.remaining)}</b></div>
    <div class="list flat cc-sched" style="margin:10px 0">
      ${p.items.map((it) => `
        <div class="row static">
          <div class="main"><div class="t">Cicilan ${it.n}</div>
            <div class="s">${it.early ? `Dilunasi · masuk tagihan ${esc(fmtDate(it.billedOn))}` : `Tagihan ${esc(fmtMonth(it.month))} · cetak ${esc(fmtDate(it.date))}`}</div></div>
          <div class="amt num">${money(it.amount)}<br><span class="small ${it.billedOn <= today ? 'income' : 'muted'}">${it.billedOn <= today ? '✓ Ditagih' : 'Belum'}</span></div>
        </div>`).join('')}
    </div>
    ${p.remaining && !p.paid_off_date ? '<button class="btn block" id="pl-payoff">⚡ Pelunasan dipercepat</button>' : ''}
    ${p.paid_off_date ? '<button class="btn block" id="pl-undo">↩️ Batalkan pelunasan</button>' : ''}
    <div class="btn-row">
      <button class="btn danger" id="pl-cancel">Batalkan cicilan</button>
      <button class="btn" id="pl-edit">✏️ Ubah transaksi</button>
    </div>
    <p class="hint">Status "Ditagih" mengikuti tanggal cetak tagihan. Pembayarannya tercatat lewat tagihan kartu.</p>`, {
    onMount(panel) {
      $('#pl-edit', panel).onclick = async () => { await closeSheet(); openTxForm({ id: p.transaction_id }); };
      $('#pl-payoff', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Lunasi sisa cicilan ${money(p.remaining)} sekarang?\n\nSisanya akan masuk ke tagihan berikutnya. Catat pembayarannya seperti biasa lewat "Bayar tagihan".`, { okText: 'Lunasi' }))) return;
        if (await attempt(() => payOffInstallment(p.transaction_id, today), 'Cicilan dilunasi')) { await closeSheet(); changed(); }
      });
      $('#pl-undo', panel)?.addEventListener('click', async () => {
        if (await attempt(() => undoPayOff(p.transaction_id), 'Pelunasan dibatalkan')) { await closeSheet(); changed(); }
      });
      $('#pl-cancel', panel).onclick = async () => {
        if (!(await confirmDialog('Batalkan cicilan ini?\n\nTransaksinya tetap ada dan dianggap dibayar penuh di tagihan bulan pembelian.', { okText: 'Batalkan cicilan', danger: true }))) return;
        if (await attempt(() => cancelInstallment(p.transaction_id), 'Cicilan dibatalkan')) { await closeSheet(); changed(); }
      };
    },
  });
}
