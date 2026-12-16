import { $, esc, money, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog, iconPicker, colorPicker } from '../ui.js';
import { ACCOUNT_TYPES, listAccounts, getAccount, saveAccount, deleteAccount, adjustBalance, listTransactions } from '../repo.js';
import { changed, txGroupedList } from './common.js';
import { creditSection, bindCreditSection } from './credit.js';
import { openTxForm } from './txform.js';

export function render() {
  const accounts = listAccounts({ includeArchived: true });
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const total = active.filter((a) => a.include_in_total).reduce((s, a) => s + a.balance, 0);
  const assets = active.filter((a) => a.include_in_total && a.balance > 0).reduce((s, a) => s + a.balance, 0);
  const debts = active.filter((a) => a.include_in_total && a.balance < 0).reduce((s, a) => s + a.balance, 0);

  const groups = Object.entries(ACCOUNT_TYPES)
    .map(([type, meta]) => ({ type, meta, items: active.filter((a) => a.type === type) }))
    .filter((g) => g.items.length);

  const row = (a) => `
    <a class="row ${a.archived ? 'archived' : ''}" href="#/account/${a.id}">
      <div class="ic" style="--c:${esc(a.color)}">${esc(a.icon)}</div>
      <div class="main"><div class="t">${esc(a.name)}</div>
        <div class="s">${ACCOUNT_TYPES[a.type].label}${a.include_in_total ? '' : ' · tidak dihitung di total'}</div></div>
      <div class="amt num ${a.balance < 0 ? 'expense' : ''}">${money(a.balance)}</div>
    </a>`;

  return {
    title: 'Akun',
    actions: '<button class="btn small primary" id="acc-add">＋ Tambah</button>',
    html: `
      <div class="card">
        <div class="kv"><span class="k">Total saldo</span><b class="num">${money(total)}</b></div>
        <div class="kv"><span class="k">Aset</span><span class="num">${money(assets)}</span></div>
        <div class="kv"><span class="k">Hutang</span><span class="num expense">${money(debts)}</span></div>
      </div>
      ${groups.map((g) => `
        <div class="section-label">${g.meta.label}</div>
        <div class="list">${g.items.map(row).join('')}</div>`).join('')}
      ${active.length ? '' : '<div class="empty"><div class="big">👛</div>Belum ada akun.</div>'}
      ${archived.length ? `<div class="section-label">Diarsipkan</div><div class="list">${archived.map(row).join('')}</div>` : ''}`,
    mount() {
      $('#acc-add').onclick = () => openAccountForm();
    },
  };
}

export function detail([id]) {
  const a = getAccount(Number(id));
  if (!a) return { title: 'Tidak ditemukan', back: '#/accounts', html: '<div class="empty">Akun tidak ditemukan.</div>' };
  const rows = listTransactions({ accountId: a.id, limit: 300 });
  return {
    title: a.name,
    back: '#/accounts',
    actions: '<button class="icon-btn" id="acc-edit" aria-label="Ubah akun">✏️</button>',
    html: `
      <div class="card hero" style="background:${esc(a.color)}">
        <div class="label">${esc(a.icon)} ${ACCOUNT_TYPES[a.type].label}${a.archived ? ' · diarsipkan' : ''}</div>
        <div class="big num">${money(a.balance)}</div>
      </div>
      ${a.type === 'credit' ? creditSection(a) : ''}
      <div class="btn-row" style="margin:0 0 4px">
        <button class="btn" id="acc-adjust">⚖️ Sesuaikan saldo</button>
        <a class="btn" href="#/transactions?account=${a.id}">📋 Per periode</a>
      </div>
      <div id="acc-tx">
        ${rows.length ? txGroupedList(rows, { accountId: a.id }) : '<div class="empty"><div class="big">🗒️</div>Belum ada transaksi.</div>'}
        ${rows.length === 300 ? '<p class="muted small" style="text-align:center">Menampilkan 300 terbaru. Gunakan Riwayat untuk yang lebih lama.</p>' : ''}
      </div>`,
    mount(root) {
      $('#acc-edit').onclick = () => openAccountForm(a);
      $('#acc-adjust').onclick = () => openAdjust(a);
      if (a.type === 'credit') bindCreditSection(root, a);
      $('#acc-tx', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
    },
  };
}

function openAdjust(a) {
  openSheet('Sesuaikan saldo', `
    <form id="adjf">
      <p class="muted small">Masukkan saldo sebenarnya (misalnya dari aplikasi bank). Selisihnya dicatat sebagai penyesuaian dan tidak dihitung sebagai pemasukan atau pengeluaran.</p>
      <div class="kv"><span class="k">Saldo di aplikasi</span><b class="num">${money(a.balance)}</b></div>
      <div class="field">
        <label for="adj-v">Saldo sebenarnya (Rp)</label>
        <input id="adj-v" class="input amount num" inputmode="text" value="${amountValue(a.balance)}">
        <div class="hint">Gunakan tanda minus untuk saldo negatif (misalnya hutang kartu kredit).</div>
      </div>
      <button class="btn primary block" type="submit">Simpan penyesuaian</button>
    </form>`, {
    onMount(panel) {
      const input = $('#adj-v', panel);
      bindAmount(input, { allowNegative: true });
      $('#adjf', panel).onsubmit = async (e) => {
        e.preventDefault();
        if (await attempt(() => adjustBalance(a.id, readAmount(input)), 'Saldo diperbarui')) { await closeSheet(); changed(); }
      };
    },
  });
}

export function openAccountForm(a = null) {
  const v = a || { name: '', type: 'bank', opening_balance: 0, color: '#257de0', icon: '🏦', include_in_total: 1, archived: 0, credit_limit: 0, statement_day: null, due_day: null };
  const dayOptions = (sel) => '<option value="">—</option>' + Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === sel ? 'selected' : ''}>${d}</option>`).join('');
  // Shared limit: cards that can be a parent (credit, active, not themselves in another group).
  const allAccounts = listAccounts({ includeArchived: true });
  const children = a ? allAccounts.filter((x) => x.limit_parent_id === a.id && x.type === 'credit') : [];
  const parents = allAccounts.filter((x) => x.type === 'credit' && !x.archived && !x.limit_parent_id && x.id !== a?.id);
  const parentRow = children.length
    ? `<div class="hint" style="margin:-4px 0 12px">🔗 Kartu ini induk limit gabungan untuk: <b>${children.map((c) => esc(c.name)).join(', ')}</b>. Isi total limit gabungan di kolom limit di bawah.</div>`
    : parents.length ? `
        <div class="field"><label for="a-parent">Limit gabungan dengan</label>
          <select id="a-parent" class="input">
            <option value="">— Tidak (limit sendiri)</option>
            ${parents.map((p) => `<option value="${p.id}" ${p.id === v.limit_parent_id ? 'selected' : ''}>${esc(p.icon)} ${esc(p.name)}${p.credit_limit ? ` (limit ${money(p.credit_limit)})` : ''}</option>`).join('')}
          </select>
          <div class="hint">Pilih bila beberapa kartu dari bank yang sama memakai satu limit. Isi total limit di kartu induk.</div></div>` : '';
  openSheet(a ? 'Ubah akun' : 'Akun baru', `
    <form id="accf" autocomplete="off">
      <div class="field"><label for="a-name">Nama</label>
        <input id="a-name" class="input" required maxlength="40" placeholder="mis. BCA, GoPay, Dompet" value="${esc(v.name)}"></div>
      <div class="field"><label for="a-type">Jenis</label>
        <select id="a-type" class="input">${Object.entries(ACCOUNT_TYPES).map(([k, m]) => `<option value="${k}" ${k === v.type ? 'selected' : ''}>${m.icon} ${m.label}</option>`).join('')}</select></div>
      <div class="field"><label for="a-open">Saldo awal (Rp)</label>
        <input id="a-open" class="input num" inputmode="text" value="${amountValue(v.opening_balance)}" placeholder="0">
        <div class="hint">Saldo sebelum transaksi pertama yang dicatat. Untuk kartu kredit, isi hutang sebagai angka negatif.</div></div>
      <div id="a-credit">
        ${parentRow}
        <div class="field"><label for="a-limit" id="a-limit-lbl">Limit kredit (Rp)</label>
          <input id="a-limit" class="input num" inputmode="numeric" value="${amountValue(v.credit_limit || 0)}" placeholder="0">
          <div class="hint" id="a-limit-hint">Untuk menghitung sisa limit. Kosongkan jika tidak perlu.</div></div>
        <div class="two">
          <div class="field"><label for="a-stmt">Tanggal cetak tagihan</label><select id="a-stmt" class="input">${dayOptions(v.statement_day)}</select></div>
          <div class="field"><label for="a-due">Tanggal jatuh tempo</label><select id="a-due" class="input">${dayOptions(v.due_day)}</select></div>
        </div>
        <div class="hint" style="margin-top:-6px;margin-bottom:12px">Lihat di lembar tagihan kartu. Dipakai untuk menghitung tagihan dan pengingat jatuh tempo.</div>
      </div>
      <div class="field"><span class="lbl">Ikon</span>${iconPicker('a-icon', v.icon)}</div>
      <div class="field"><span class="lbl">Warna</span>${colorPicker('a-color', v.color)}</div>
      <label class="check"><input type="checkbox" id="a-total" ${v.include_in_total ? 'checked' : ''}> Hitung di total saldo</label>
      ${a ? `<label class="check"><input type="checkbox" id="a-arch" ${v.archived ? 'checked' : ''}> Diarsipkan (disembunyikan dari daftar)</label>` : ''}
      <div class="btn-row">
        ${a ? '<button type="button" class="btn danger" id="a-del">Hapus</button>' : ''}
        <button class="btn primary" type="submit">${a ? 'Simpan' : 'Buat'}</button>
      </div>
    </form>`, {
    onMount(panel) {
      const open = $('#a-open', panel);
      bindAmount(open, { allowNegative: true });
      const typeSel = $('#a-type', panel);
      const limit = $('#a-limit', panel);
      bindAmount(limit);
      const parentSel = $('#a-parent', panel);
      const syncCredit = () => {
        $('#a-credit', panel).classList.toggle('hidden', typeSel.value !== 'credit');
        const inGroup = !!parentSel?.value;
        $('#a-limit-lbl', panel).textContent = inGroup ? 'Batas kartu ini (Rp, opsional)' : children.length ? 'Limit gabungan (Rp)' : 'Limit kredit (Rp)';
        $('#a-limit-hint', panel).textContent = inGroup
          ? 'Maksimal pemakaian kartu ini di dalam limit gabungan. Kosongkan bila tidak ada batas khusus.'
          : 'Untuk menghitung sisa limit. Kosongkan jika tidak perlu.';
      };
      parentSel && (parentSel.onchange = syncCredit);
      syncCredit();
      typeSel.onchange = () => {
        syncCredit();
        // Suggest the type's icon when the user hasn't picked one yet.
        if (!a) {
          const r = panel.querySelector(`input[name=a-icon][value="${ACCOUNT_TYPES[typeSel.value].icon}"]`);
          r && (r.checked = true);
        }
      };
      $('#accf', panel).onsubmit = async (e) => {
        e.preventDefault();
        const name = $('#a-name', panel).value.trim();
        const data = {
          id: a?.id, name, type: typeSel.value,
          opening_balance: readAmount(open),
          icon: panel.querySelector('input[name=a-icon]:checked')?.value || '💵',
          color: panel.querySelector('input[name=a-color]:checked')?.value || '#257de0',
          include_in_total: $('#a-total', panel).checked,
          archived: a ? $('#a-arch', panel).checked : false,
          credit_limit: readAmount(limit),
          statement_day: Number($('#a-stmt', panel).value) || null,
          due_day: Number($('#a-due', panel).value) || null,
          limit_parent_id: parentSel ? Number(parentSel.value) || null : a?.limit_parent_id || null,
        };
        let newId;
        const ok = await attempt(async () => {
          if (!name) throw new Error('Nama wajib diisi.');
          newId = await saveAccount(data);
        }, a ? 'Tersimpan' : 'Akun dibuat');
        if (ok) { await closeSheet(); if (!a) location.hash = `#/account/${newId}`; else changed(); }
      };
      $('#a-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Hapus akun "${a.name}"?`, { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteAccount(a.id), 'Akun dihapus')) { await closeSheet(); location.hash = '#/accounts'; }
      });
    },
  });
}
