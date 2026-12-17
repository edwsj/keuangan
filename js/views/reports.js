import { $, esc, money, moneyShort, fmtPeriod, toast, attempt } from '../ui.js';
import { listAccounts, categoryTree, periodRange, listTransactions } from '../repo.js';
import { cashflow, categoryBreakdown, incomeBreakdown, categoryTrend, netWorth, statement, RANGES, resolveRange } from '../reports.js';
import { listBudgets } from '../plan.js';
import { columnChart, lineChart, tableView } from '../charts.js';
import { budgetRow } from './budgets.js';
import { txRow, changed, TYPE_LABELS } from './common.js';
import { openTxForm } from './txform.js';
import { listTags, tagReport } from '../tags.js';
import { fmtDate } from '../ui.js';

// Remembered choices per report.
const state = {
  periods: 6,
  range: 'p0',
  kind: 'expense',
  parent: null,
  trendCat: null,
  account: null,
  budgetOffset: 0,
  tag: null,
  tagRange: 'all',
};

const REPORTS = {
  cashflow: { icon: '📊', title: 'Arus kas', sub: 'Pemasukan vs pengeluaran per periode', render: cashflowReport },
  spending: { icon: '🍩', title: 'Pengeluaran per kategori', sub: 'Ke mana uang pergi, dan perubahannya', render: spendingReport },
  trend: { icon: '📈', title: 'Tren kategori', sub: 'Satu kategori dari waktu ke waktu', render: trendReport },
  tags: { icon: '🔖', title: 'Per tag', sub: 'Total transaksi dengan tag tertentu', render: tagsReport },
  budget: { icon: '🎯', title: 'Anggaran vs realisasi', sub: 'Hasil setiap anggaran', render: budgetReport },
  statement: { icon: '🧾', title: 'Mutasi rekening', sub: 'Saldo awal, masuk, keluar, saldo akhir', render: statementReport },
  networth: { icon: '🏦', title: 'Kekayaan bersih', sub: 'Total saldo dari waktu ke waktu', render: networthReport },
  export: { icon: '⬇️', title: 'Ekspor CSV', sub: 'Transaksi untuk Excel / Sheets', render: exportReport },
};

export function render() {
  return {
    title: 'Laporan',
    html: `<div class="list">${Object.entries(REPORTS).map(([k, r]) => `
      <a class="row" href="#/reports/${k}">
        <div class="ic">${r.icon}</div>
        <div class="main"><div class="t">${r.title}</div><div class="s">${r.sub}</div></div>
        <span class="muted">›</span>
      </a>`).join('')}</div>`,
  };
}

export function report([key], query = {}) {
  const r = REPORTS[key];
  if (!r) return { title: 'Laporan', back: '#/reports', html: '<div class="empty">Laporan tidak ditemukan.</div>' };
  return { title: r.title, back: '#/reports', ...r.render(query) };
}

// ---------- shared controls ----------
const periodsSelect = () => `
  <select id="r-n" class="input" aria-label="Jumlah periode">
    ${[3, 6, 12].map((n) => `<option value="${n}" ${state.periods === n ? 'selected' : ''}>${n} periode terakhir</option>`).join('')}
  </select>`;
const rangeSelect = () => `
  <select id="r-range" class="input" aria-label="Rentang tanggal">
    ${RANGES.map(([k, l]) => `<option value="${k}" ${state.range === k ? 'selected' : ''}>${l}</option>`).join('')}
  </select>`;
function bindControls(root) {
  const n = $('#r-n', root);
  n && (n.onchange = () => { state.periods = Number(n.value); changed(); });
  const r = $('#r-range', root);
  r && (r.onchange = () => { state.range = r.value; changed(); });
}
const pctChange = (cur, prev) => {
  if (!prev) return cur ? 'baru' : '';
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
        ${tableView(['Periode', 'Pemasukan', 'Pengeluaran', 'Selisih'], data.map((d) => [d.label, money(d.income), money(d.expense), money(d.net, { signed: true })]))}
      </div>
      <div class="stats">
        <div class="stat"><div class="k">Rata-rata pemasukan / periode</div><div class="v num">${money(avgIn)}</div></div>
        <div class="stat"><div class="k">Rata-rata pengeluaran / periode</div><div class="v num">${money(avgOut)}</div></div>
        <div class="stat"><div class="k">Total ditabung</div><div class="v num ${totNet < 0 ? 'expense' : ''}">${money(totNet, { signed: true })}</div></div>
        <div class="stat"><div class="k">Rasio tabungan</div><div class="v num">${rate === null ? '—' : rate + '%'}</div></div>
      </div>
      <p class="hint">Rasio tabungan = (pemasukan − pengeluaran) ÷ pemasukan. Transfer antar akun tidak dihitung; biaya transfernya dihitung.</p>`,
    mount(root) {
      bindControls(root);
      columnChart($('#r-chart', root), {
        labels: data.map((d) => d.short),
        titles: data.map((d) => d.label),
        series: [
          { name: 'Pemasukan', color: '--series-1', values: data.map((d) => d.income) },
          { name: 'Pengeluaran', color: '--series-2', values: data.map((d) => d.expense) },
        ],
        extra: (i) => [{ value: money(data[i].net, { signed: true }), label: 'Selisih' }],
      }, { ariaLabel: 'Pemasukan dan pengeluaran per periode' });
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
        <label><input type="radio" name="r-kind" value="expense" ${isExpense ? 'checked' : ''}><span>Pengeluaran</span></label>
        <label><input type="radio" name="r-kind" value="income" ${!isExpense ? 'checked' : ''}><span>Pemasukan</span></label>
      </div>
      <div class="filters">${rangeSelect()}</div>
      <div class="card">
        <div class="card-title"><span>${parentInfo ? `<button class="btn small" id="r-up">‹ Semua</button> ${esc(parentInfo.icon)} ${esc(parentInfo.name)}` : isExpense ? 'Pengeluaran' : 'Pemasukan'}</span><b class="num">${money(res.total)}</b></div>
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
                ${isExpense ? `<div class="sub muted">sebelumnya: ${money(r.prev)} <b>${pctChange(r.total, r.prev)}</b></div>` : ''}
              </${isExpense && !state.parent && r.id ? 'button' : 'div'}>`).join('')}
          </div>
          ${isExpense && !state.parent ? '<p class="hint">Ketuk kategori untuk melihat subkategorinya.</p>' : ''}
          ${tableView(isExpense ? ['Kategori', 'Jumlah', 'Porsi', 'Sebelumnya'] : ['Kategori', 'Jumlah', 'Porsi'],
            res.rows.map((r) => isExpense ? [r.name, money(r.total), Math.round(r.share * 100) + '%', money(r.prev)] : [r.name, money(r.total), Math.round(r.share * 100) + '%']))}`
          : `<div class="empty small">Tidak ada ${state.kind === 'income' ? 'pemasukan' : 'pengeluaran'} di rentang ini.</div>`}
      </div>
      ${isExpense ? '<p class="hint">"Sebelumnya" = jumlah hari yang sama tepat sebelum rentang ini.</p>' : ''}`,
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
        <select id="r-cat" class="input" aria-label="Kategori">
          <optgroup label="Pengeluaran">${exp.map(opt).join('')}</optgroup>
          <optgroup label="Pemasukan">${inc.map(opt).join('')}</optgroup>
        </select>
      </div>
      <div class="filters">${periodsSelect()}</div>
      ${cat ? `
        <div class="card">
          <div class="card-title"><span>${esc(cat.icon)} ${esc(cat.name)}</span><span class="muted small">rata-rata ${money(avg)} / periode</span></div>
          <div id="r-chart"></div>
          ${tableView(['Periode', 'Jumlah'], data.map((d) => [d.label, money(d.total)]))}
        </div>
        <p class="hint">Termasuk subkategorinya.</p>` : '<div class="empty">Belum ada kategori.</div>'}`,
    mount(root) {
      bindControls(root);
      $('#r-cat', root).onchange = (e) => { state.trendCat = Number(e.target.value); changed(); };
      if (!cat) return;
      columnChart($('#r-chart', root), {
        labels: data.map((d) => d.short),
        titles: data.map((d) => d.label),
        series: [{ name: cat.name, color: '--series-1', values: data.map((d) => d.total) }],
        refLine: avg ? { value: avg, label: `Rata-rata ${moneyShort(avg)}` } : null,
      }, { ariaLabel: `${cat.name} per periode` });
    },
  };
}

// ---------- Per tag ----------
function tagsReport(query = {}) {
  const tags = listTags();
  if (!tags.length) {
    return { html: '<div class="empty"><div class="big">🔖</div>Belum ada tag.<br>Tambahkan tag saat mencatat transaksi, misalnya <b>#liburan-bali</b>, lalu lihat totalnya di sini.</div>' };
  }
  if (query.tag) state.tag = Number(query.tag);
  if (!tags.some((g) => g.id === state.tag)) state.tag = tags[0].id;
  const tag = tags.find((g) => g.id === state.tag);
  const range = state.tagRange === 'all' ? null : resolveRange(state.tagRange);
  const r = tagReport(tag.id, range?.start, range?.end);
  const max = Math.max(1, ...r.byCategory.map((c) => c.total));
  return {
    html: `
      <div class="filters">
        <select id="r-tag" class="input" aria-label="Tag">
          ${tags.map((g) => `<option value="${g.id}" ${g.id === tag.id ? 'selected' : ''}>#${esc(g.name)} (${g.tx_count})</option>`).join('')}
        </select>
      </div>
      <div class="filters">
        <select id="r-trange" class="input" aria-label="Rentang tanggal">
          <option value="all" ${state.tagRange === 'all' ? 'selected' : ''}>Semua waktu</option>
          ${RANGES.map(([k, l]) => `<option value="${k}" ${state.tagRange === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="stats">
        <div class="stat"><div class="k">Pengeluaran</div><div class="v num expense">${money(r.expense)}</div></div>
        <div class="stat"><div class="k">Pemasukan</div><div class="v num income">${money(r.income)}</div></div>
        <div class="stat"><div class="k">Transaksi</div><div class="v num">${r.rows.length}</div></div>
        <div class="stat"><div class="k">Selisih</div><div class="v num ${r.income - r.expense < 0 ? 'expense' : r.income - r.expense > 0 ? 'income' : ''}">${r.income - r.expense > 0 ? '+' : ''}${money(r.income - r.expense)}</div></div>
      </div>
      ${r.byCategory.length ? `
        <div class="card">
          <div class="card-title"><span>Pengeluaran per kategori</span><b class="num">${money(r.expense)}</b></div>
          <div class="bars">${r.byCategory.map((c) => `
            <div class="bar-row" title="${esc(c.name)}: ${money(c.total)}">
              <div class="top"><span class="name">${esc(c.icon || '')} ${esc(c.name)}<span class="pct">${Math.round(c.share * 100)}%</span></span><span class="num">${money(c.total)}</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${(c.total / max) * 100}%"></div></div>
            </div>`).join('')}</div>
          ${tableView(['Kategori', 'Jumlah', 'Porsi'], r.byCategory.map((c) => [c.name, money(c.total), Math.round(c.share * 100) + '%']))}
        </div>` : ''}
      ${r.rows.length ? `<div class="list" id="r-rows">${r.rows.map((t) => txRow(t, { showDate: true })).join('')}</div>`
        : '<div class="empty small">Tidak ada transaksi dengan tag ini di rentang tersebut.</div>'}`,
    mount(root) {
      $('#r-tag', root).onchange = (e) => { state.tag = Number(e.target.value); location.hash = '#/reports/tags'; changed(); };
      $('#r-trange', root).onchange = (e) => { state.tagRange = e.target.value; changed(); };
      $('#r-rows', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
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
        <button class="icon-btn" id="rb-prev" aria-label="Periode sebelumnya">‹</button>
        <div class="lbl">${esc(fmtPeriod(p))}</div>
        <button class="icon-btn" id="rb-next" aria-label="Periode berikutnya" ${state.budgetOffset >= 0 ? 'disabled' : ''}>›</button>
      </div>
      ${list.length ? `
        <div class="card budgets">${list.map((b) => budgetRow(b, { button: false })).join('')}
          ${tableView(['Anggaran', 'Batas', 'Terpakai', 'Sisa'], list.map((b) => [b.name, money(b.available), money(b.spent), money(b.remaining)]))}
        </div>
        <div class="stats">
          <div class="stat"><div class="k">Sesuai anggaran</div><div class="v">${list.filter((b) => b.spent <= b.available).length} dari ${list.length}</div></div>
          <div class="stat"><div class="k">Lewat anggaran</div><div class="v ${list.some((b) => b.spent > b.available) ? 'expense' : ''}">${list.filter((b) => b.spent > b.available).length}</div></div>
        </div>`
      : '<div class="empty"><div class="big">🎯</div>Belum ada anggaran.<br><br><a class="btn primary" href="#/budgets">Atur anggaran</a></div>'}`,
    mount(root) {
      $('#rb-prev', root).onclick = () => { state.budgetOffset--; changed(); };
      $('#rb-next', root).onclick = () => { state.budgetOffset = Math.min(0, state.budgetOffset + 1); changed(); };
    },
  };
}

// ---------- Account statement ----------
function statementReport() {
  const accounts = listAccounts({ includeArchived: true });
  if (!accounts.length) return { html: '<div class="empty">Belum ada akun.</div>' };
  if (!accounts.some((a) => a.id === state.account)) state.account = accounts[0].id;
  const range = resolveRange(state.range);
  const s = statement(state.account, range.start, range.end);
  return {
    html: `
      <div class="filters">
        <select id="r-acc" class="input" aria-label="Akun">
          ${accounts.map((a) => `<option value="${a.id}" ${a.id === state.account ? 'selected' : ''}>${esc(a.icon)} ${esc(a.name)}${a.archived ? ' (diarsipkan)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="filters">${rangeSelect()}</div>
      <div class="card">
        <div class="muted small" style="margin-bottom:6px">${esc(range.label)}</div>
        <div class="kv"><span class="k">Saldo awal</span><span class="num">${money(s.opening)}</span></div>
        <div class="kv"><span class="k">Uang masuk</span><span class="num income">${money(s.moneyIn, { signed: true })}</span></div>
        <div class="kv"><span class="k">Uang keluar</span><span class="num expense">${money(s.moneyOut)}</span></div>
        <div class="kv" style="border-top:1px solid var(--border);margin-top:4px;padding-top:8px"><b>Saldo akhir</b><b class="num">${money(s.closing)}</b></div>
      </div>
      ${s.rows.length ? `
        <div class="list" id="r-rows">${s.rows.map((t) => `
          <div class="stmt">${txRow(t, { accountId: state.account, showDate: true })}<div class="run num">Saldo ${money(t.running)}</div></div>`).join('')}
        </div>` : '<div class="empty small">Tidak ada transaksi di rentang ini.</div>'}`,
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
        <div class="stat full"><span class="k">Kekayaan bersih saat ini</span><span class="v num">${money(last.total)}</span></div>
        <div class="stat"><div class="k">Aset</div><div class="v num">${money(last.assets)}</div></div>
        <div class="stat"><div class="k">Hutang</div><div class="v num expense">${money(last.debts)}</div></div>
      </div>
      <div class="card">
        <div class="card-title"><span>Saldo akhir periode</span><span class="small ${diff < 0 ? 'expense' : 'income'}">${money(diff, { signed: true })}</span></div>
        <div id="r-chart"></div>
        ${tableView(['Akhir periode', 'Kekayaan bersih', 'Aset', 'Hutang'], data.map((d) => [d.label, money(d.total), money(d.assets), money(d.debts)]))}
      </div>
      <p class="hint">Jumlah akun bertanda "Hitung di total saldo" (termasuk yang diarsipkan). Hutang kartu kredit dihitung negatif.</p>`,
    mount(root) {
      bindControls(root);
      lineChart($('#r-chart', root), {
        labels: data.map((d) => d.short),
        titles: data.map((d) => d.label),
        values: data.map((d) => d.total),
        name: 'Kekayaan bersih',
        color: '--series-1',
        extra: (i) => [{ value: money(data[i].assets), label: 'Aset' }, { value: money(data[i].debts), label: 'Hutang' }],
      }, { ariaLabel: 'Kekayaan bersih dari waktu ke waktu' });
    },
  };
}

// ---------- Export CSV ----------
function exportReport() {
  return {
    html: `
      <form id="ex" class="card">
        <div class="field"><label for="r-range">Rentang</label>${rangeSelect()}
          <label class="check"><input type="checkbox" id="ex-all"> Semua transaksi (abaikan rentang)</label></div>
        <div class="field"><label for="ex-sep">Pemisah</label>
          <select id="ex-sep" class="input">
            <option value=",">Koma ( , )</option>
            <option value=";">Titik koma ( ; ) — jika di Excel semua masuk satu kolom</option>
          </select></div>
        <button class="btn primary block" type="submit">⬇️ Unduh CSV</button>
        <p class="hint">Kolom: tanggal, jenis, jumlah, akun, ke akun, kategori, subkategori, biaya, catatan, tag. Pengeluaran bernilai negatif sehingga SUM menghasilkan selisihnya.</p>
      </form>`,
    mount(root) {
      $('#r-range', root).onchange = (e) => { state.range = e.target.value; };
      $('#ex', root).onsubmit = (e) => {
        e.preventDefault();
        attempt(() => {
          const all = $('#ex-all', root).checked;
          const range = resolveRange(state.range);
          const rows = listTransactions(all ? {} : { start: range.start, end: range.end }).reverse();
          if (!rows.length) throw new Error('Tidak ada transaksi untuk diekspor.');
          downloadCsv(rows, $('#ex-sep', root).value, all ? 'semua' : `${range.start}_sd_${range.end}`);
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
  const lines = [['Tanggal', 'Jenis', 'Jumlah', 'Akun', 'Ke akun', 'Kategori', 'Subkategori', 'Biaya', 'Catatan', 'Tag']];
  for (const t of rows) {
    const amount = t.type === 'expense' ? -t.amount : t.amount;
    const cat = t.parent_category_name || t.category_name || '';
    const sub = t.parent_category_name ? t.category_name : '';
    lines.push([t.date, TYPE_LABELS[t.type], amount, t.account_name, t.to_account_name || '', cat, sub, t.fee || '', t.note, t.tags.join(', ')]);
  }
  // BOM so Excel reads UTF-8 (emoji, accents) correctly.
  const csv = '﻿' + lines.map((l) => l.map(cell).join(sep)).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `keuangan-transaksi-${label}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(`${rows.length} transaksi diekspor`, 'ok');
}
