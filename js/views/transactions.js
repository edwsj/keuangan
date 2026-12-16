import { $, esc, money, fmtPeriod } from '../ui.js';
import { listTransactions, listAccounts, periodRange, summary } from '../repo.js';
import { txGroupedList } from './common.js';
import { listTags } from '../tags.js';
import { openTxForm } from './txform.js';

// Filters survive re-renders (e.g. after editing a transaction).
const filters = { offset: 0, type: '', account: '', tag: '', search: '' };

export function render(_params, query) {
  if (query.reset !== undefined) Object.assign(filters, { offset: 0, type: '', account: '', tag: '', search: '' });
  if (query.account) filters.account = query.account;
  if (query.tag) filters.tag = query.tag;
  const accounts = listAccounts({ includeArchived: true });
  const tags = listTags();
  if (filters.tag && !tags.some((g) => String(g.id) === filters.tag)) filters.tag = '';
  return {
    title: 'Riwayat',
    actions: '<a class="icon-btn" href="#/calendar" aria-label="Kalender pengeluaran">📅</a>',
    html: `
      <div class="period-nav">
        <button class="icon-btn" id="p-prev" aria-label="Periode sebelumnya">‹</button>
        <div class="lbl" id="p-label"></div>
        <button class="icon-btn" id="p-next" aria-label="Periode berikutnya">›</button>
      </div>
      <div class="filters">
        <select id="f-type" class="input" aria-label="Jenis">
          <option value="">Semua jenis</option>
          <option value="expense">Pengeluaran</option>
          <option value="income">Pemasukan</option>
          <option value="transfer">Transfer</option>
          <option value="adjustment">Penyesuaian</option>
        </select>
        <select id="f-acc" class="input" aria-label="Akun">
          <option value="">Semua akun</option>
          ${accounts.map((a) => `<option value="${a.id}">${esc(a.icon)} ${esc(a.name)}${a.archived ? ' (diarsipkan)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="filters">
        <input id="f-search" class="input" type="search" placeholder="Cari catatan, kategori, tag…" aria-label="Cari">
        ${tags.length ? `<select id="f-tag" class="input" aria-label="Tag">
          <option value="">Semua tag</option>
          ${tags.map((g) => `<option value="${g.id}">#${esc(g.name)}</option>`).join('')}
        </select>` : ''}
      </div>
      <div class="totals-bar" id="totals"></div>
      <div id="tx-list"></div>`,
    mount(root) {
      const typeSel = $('#f-type', root);
      const accSel = $('#f-acc', root);
      const search = $('#f-search', root);
      typeSel.value = filters.type;
      accSel.value = filters.account;
      search.value = filters.search;
      const tagSel = $('#f-tag', root);
      if (tagSel) tagSel.value = filters.tag;

      const update = () => {
        const p = periodRange(new Date(), filters.offset);
        $('#p-label', root).textContent = fmtPeriod(p);
        $('#p-next', root).disabled = filters.offset >= 0;
        const rows = listTransactions({
          start: p.start, end: p.end,
          type: filters.type || undefined,
          accountId: filters.account ? Number(filters.account) : undefined,
          tagId: filters.tag ? Number(filters.tag) : undefined,
          search: filters.search.trim() || undefined,
        });
        const unfiltered = !filters.type && !filters.account && !filters.tag && !filters.search.trim();
        if (unfiltered) {
          const s = summary(p.start, p.end);
          $('#totals', root).innerHTML = `
            <div><div class="k">Pemasukan</div><div class="num income">${money(s.income)}</div></div>
            <div><div class="k">Pengeluaran</div><div class="num expense">${money(s.expense)}</div></div>
            <div><div class="k">Selisih</div><div class="num">${money(s.net, { signed: true })}</div></div>`;
        } else {
          $('#totals', root).innerHTML = `<div><div class="k">Hasil</div><div class="num">${rows.length} transaksi</div></div>`;
        }
        $('#tx-list', root).innerHTML = rows.length
          ? txGroupedList(rows, { accountId: filters.account || undefined })
          : `<div class="empty"><div class="big">🗒️</div>Tidak ada transaksi di periode ini.</div>`;
      };

      $('#p-prev', root).onclick = () => { filters.offset--; update(); };
      $('#p-next', root).onclick = () => { filters.offset++; update(); };
      typeSel.onchange = () => { filters.type = typeSel.value; update(); };
      accSel.onchange = () => { filters.account = accSel.value; update(); };
      search.oninput = () => { filters.search = search.value; update(); };
      if (tagSel) tagSel.onchange = () => { filters.tag = tagSel.value; update(); };
      $('#tx-list', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
      update();
    },
  };
}
