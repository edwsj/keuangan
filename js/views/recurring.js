import { $, $$, esc, money, fmtDate, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog } from '../ui.js';
import { listAccounts, todayISO } from '../repo.js';
import { FREQUENCIES, describeSchedule, listRecurring, getRecurring, saveRecurring, deleteRecurring, postNext, skipNext, runAutoPost } from '../plan.js';
import { accountOptions, categoryOptions } from './txform.js';
import { changed, TYPE_LABELS } from './common.js';

function title(r) {
  if (r.note) return r.note;
  if (r.type === 'transfer') return `Transfer ke ${r.to_account_name}`;
  return r.category_name || 'Transaksi rutin';
}
function signed(r) {
  return r.type === 'income' ? r.amount : -(r.amount + (r.fee || 0));
}

/** A recurring row; shared with the dashboard "Upcoming" card. */
export function recurringRow(r, { showDue = true } = {}) {
  const today = todayISO();
  let when;
  if (!r.active) when = 'Dijeda';
  else if (!r.next_date) when = 'Selesai';
  else if (r.next_date < today) when = `Terlambat · ${fmtDate(r.next_date)}`;
  else if (r.next_date === today) when = 'Jatuh tempo hari ini';
  else when = `Berikutnya ${fmtDate(r.next_date)}`;
  const due = showDue && r.active && r.next_date && r.next_date <= today && !r.auto_post;
  const amt = signed(r);
  return `
    <button class="row ${r.active && r.next_date ? '' : 'archived'}" data-rec="${r.id}">
      <div class="ic" style="--c:${esc(r.category_color || '#868e96')}">${esc(r.type === 'transfer' ? '🔁' : r.category_icon || '🔁')}</div>
      <div class="main"><div class="t">${esc(title(r))}</div>
        <div class="s">${esc(when)} · ${esc(describeSchedule(r))}${r.auto_post ? ' · otomatis' : ''}</div></div>
      <div class="amt"><div class="num ${amt > 0 ? 'income' : ''}">${money(amt, { signed: amt > 0 })}</div>
        ${due ? '<div class="pill warn">Konfirmasi</div>' : ''}</div>
    </button>`;
}

export function render() {
  const rows = listRecurring();
  return {
    title: 'Transaksi rutin',
    back: '#/more',
    actions: '<button class="btn small primary" id="r-add">＋ Tambah</button>',
    html: rows.length
      ? `<div class="list" id="r-list">${rows.map((r) => recurringRow(r)).join('')}</div>
         <p class="hint" style="text-align:center">“Otomatis” dicatat sendiri pada tanggalnya saat aplikasi dibuka. Yang lain menunggu konfirmasi Anda, sehingga jumlahnya bisa diubah (mis. tagihan listrik).</p>`
      : `<div class="empty"><div class="big">🔁</div>Belum ada transaksi rutin.<br>Tambahkan gaji, sewa, langganan, atau cicilan agar tidak terlupa.<br><br>
           <button class="btn primary" id="r-add2">＋ Tambah transaksi rutin</button></div>`,
    mount(root) {
      $('#r-add').onclick = () => openRecurringForm();
      $('#r-add2', root)?.addEventListener('click', () => openRecurringForm());
      $('#r-list', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rec]');
        b && openRecurringAction(Number(b.dataset.rec));
      });
    },
  };
}

/** Sheet for one schedule: record/skip the due occurrence, or edit. */
export function openRecurringAction(id) {
  const r = listRecurring().find((x) => x.id === id);
  if (!r) return;
  const canPost = r.active && r.next_date;
  openSheet(title(r), `
    <div class="kv"><span class="k">Jadwal</span><span>${esc(describeSchedule(r))}${r.auto_post ? ' · otomatis' : ''}</span></div>
    <div class="kv"><span class="k">Akun</span><span>${esc(r.account_name)}${r.type === 'transfer' ? ` → ${esc(r.to_account_name)}` : ''}</span></div>
    <div class="kv"><span class="k">Tanggal berikutnya</span><span>${r.next_date ? esc(fmtDate(r.next_date)) : '—'}</span></div>
    <div class="kv"><span class="k">Sudah dicatat</span><span class="num">${r.posted}×</span></div>
    ${canPost ? `
      <form id="ra" style="margin-top:12px">
        <div class="field"><label for="ra-amt">Jumlah untuk ${esc(fmtDate(r.next_date))} (Rp)</label>
          <input id="ra-amt" class="input amount num" inputmode="numeric" value="${amountValue(r.amount)}"></div>
        <div class="btn-row" style="margin-top:0">
          <button type="button" class="btn" id="ra-skip">Lewati yang ini</button>
          <button type="submit" class="btn primary">Catat sekarang</button>
        </div>
      </form>` : ''}
    <button class="btn block" id="ra-edit" style="margin-top:10px">✏️ Ubah jadwal</button>`, {
    onMount(panel) {
      const amt = $('#ra-amt', panel);
      amt && bindAmount(amt);
      $('#ra', panel)?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (await attempt(() => postNext(r.id, readAmount(amt)), 'Dicatat')) { await closeSheet(); changed(); }
      });
      $('#ra-skip', panel)?.addEventListener('click', async () => {
        if (await attempt(() => skipNext(r.id), 'Dilewati')) { await closeSheet(); changed(); }
      });
      $('#ra-edit', panel).onclick = () => openRecurringForm(getRecurring(r.id));
    },
  });
}

export function openRecurringForm(r = null) {
  const accounts = listAccounts({ includeArchived: !!r });
  if (!accounts.length) { openSheet('Belum ada akun', '<p>Buat akun terlebih dahulu.</p>'); return; }
  const v = r || {
    type: 'expense', amount: 0, account_id: accounts[0].id, to_account_id: accounts[1]?.id, category_id: null, fee: 0, note: '',
    frequency: 'monthly', every: 1, start_date: todayISO(), end_date: '', auto_post: 0, active: 1,
  };
  const state = { type: v.type, category_id: v.category_id };
  openSheet(r ? 'Ubah transaksi rutin' : 'Transaksi rutin baru', `
    <form id="rf" autocomplete="off">
      <div class="seg">
        ${['expense', 'income', 'transfer'].map((k) => `<label><input type="radio" name="rtype" value="${k}" ${v.type === k ? 'checked' : ''}><span>${TYPE_LABELS[k]}</span></label>`).join('')}
      </div>
      <div class="field"><label for="rf-amt">Jumlah (Rp)</label>
        <input id="rf-amt" class="input amount num" inputmode="numeric" placeholder="0" value="${amountValue(v.amount)}"></div>
      <div class="field"><label for="rf-acc" id="rf-acc-lbl">Akun</label>
        <select id="rf-acc" class="input">${accountOptions(accounts, v.account_id)}</select></div>
      <div class="field" data-for="transfer"><label for="rf-to">Ke akun</label>
        <select id="rf-to" class="input">${accountOptions(accounts, v.to_account_id)}</select></div>
      <div class="field" data-for="transfer"><label for="rf-fee">Biaya transfer (opsional)</label>
        <input id="rf-fee" class="input num" inputmode="numeric" placeholder="0" value="${amountValue(v.fee)}"></div>
      <div class="field" data-for="income expense"><label for="rf-cat">Kategori</label>
        <select id="rf-cat" class="input"></select></div>
      <div class="field"><label for="rf-note">Nama / catatan</label>
        <input id="rf-note" class="input" maxlength="200" placeholder="mis. Gaji, Sewa, Netflix, Cicilan mobil" value="${esc(v.note)}"></div>
      <div class="two">
        <div class="field"><label for="rf-every">Ulangi setiap</label>
          <input id="rf-every" class="input num" type="number" min="1" max="99" value="${v.every}"></div>
        <div class="field"><label for="rf-freq">&nbsp;</label>
          <select id="rf-freq" class="input">${Object.entries(FREQUENCIES).map(([k, f]) => `<option value="${k}" ${k === v.frequency ? 'selected' : ''}>${f.unit}</option>`).join('')}</select></div>
      </div>
      <div class="two">
        <div class="field"><label for="rf-start">Tanggal pertama</label>
          <input id="rf-start" class="input" type="date" value="${v.start_date}" required></div>
        <div class="field"><label for="rf-end">Tanggal akhir (opsional)</label>
          <input id="rf-end" class="input" type="date" value="${v.end_date || ''}"></div>
      </div>
      <label class="check"><input type="checkbox" id="rf-auto" ${v.auto_post ? 'checked' : ''}> Catat otomatis pada tanggalnya</label>
      <div class="hint" style="margin:-2px 0 8px 30px">Mati = muncul di beranda untuk Anda konfirmasi (cocok untuk tagihan yang berubah-ubah).</div>
      ${r ? `<label class="check"><input type="checkbox" id="rf-active" ${v.active ? 'checked' : ''}> Aktif</label>` : ''}
      ${!r ? '<div class="hint">Jika tanggal pertama sudah lewat, jadwal yang terlewat langsung jatuh tempo.</div>' : ''}
      <div class="btn-row">
        ${r ? '<button type="button" class="btn danger" id="rf-del">Hapus</button>' : ''}
        <button class="btn primary" type="submit">${r ? 'Simpan' : 'Buat'}</button>
      </div>
    </form>`, {
    onMount(panel) {
      const amt = $('#rf-amt', panel);
      const fee = $('#rf-fee', panel);
      const cat = $('#rf-cat', panel);
      bindAmount(amt);
      bindAmount(fee);
      const sync = () => {
        $$('[data-for]', panel).forEach((el) => el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(state.type)));
        $('#rf-acc-lbl', panel).textContent = state.type === 'transfer' ? 'Dari akun' : 'Akun';
        if (state.type !== 'transfer') {
          cat.innerHTML = categoryOptions(state.type, state.category_id);
          if (cat.value === '') state.category_id = null;
        }
      };
      $$('input[name=rtype]', panel).forEach((x) => x.addEventListener('change', () => { state.type = x.value; sync(); }));
      cat.addEventListener('change', () => (state.category_id = Number(cat.value) || null));
      sync();
      $('#rf', panel).onsubmit = async (e) => {
        e.preventDefault();
        const data = {
          id: r?.id, type: state.type, amount: readAmount(amt),
          account_id: Number($('#rf-acc', panel).value), to_account_id: Number($('#rf-to', panel).value),
          category_id: Number(cat.value) || null, fee: readAmount(fee), note: $('#rf-note', panel).value.trim(),
          frequency: $('#rf-freq', panel).value, every: Math.max(1, Number($('#rf-every', panel).value) || 1),
          start_date: $('#rf-start', panel).value, end_date: $('#rf-end', panel).value || null,
          auto_post: $('#rf-auto', panel).checked, active: r ? $('#rf-active', panel).checked : true,
        };
        const ok = await attempt(async () => {
          await saveRecurring(data);
          // Auto items that are already due get recorded right away.
          await runAutoPost();
        }, 'Tersimpan');
        if (ok) { await closeSheet(); changed(); }
      };
      $('#rf-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog('Hapus jadwal rutin ini?\n\nTransaksi yang sudah dicatat tetap disimpan.', { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteRecurring(r.id), 'Dihapus')) { await closeSheet(); changed(); }
      });
    },
  });
}
