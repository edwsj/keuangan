import { $, esc, money, fmtDate, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog, iconPicker, colorPicker } from '../ui.js';
import { listAccounts, todayISO } from '../repo.js';
import { listGoals, getGoal, goalEntries, saveGoal, deleteGoal, addGoalEntry, deleteGoalEntry } from '../goals.js';
import { changed } from './common.js';

/** Goal progress card; shared with the dashboard. */
export function goalCard(g, { hidden = false } = {}) {
  const pct = Math.round(g.pct * 100);
  let note;
  if (g.done) note = '🎉 Target tercapai';
  else if (g.overdue) note = `⚠️ Tanggal target terlewat · kurang ${money(g.remaining, { hidden })}`;
  else if (g.perMonth) note = `${money(g.perMonth, { hidden })}/bulan agar tercapai pada ${fmtDate(g.target_date)}`;
  else note = `kurang ${money(g.remaining, { hidden })}`;
  return `
    <a class="goal" href="#/goal/${g.id}" style="--c:${esc(g.color)}">
      <div class="top">
        <span class="name">${esc(g.icon)} ${esc(g.name)}</span>
        <span class="num"><b>${pct}%</b></span>
      </div>
      <div class="goal-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(g.name)} ${pct}%"><div style="width:${g.pct * 100}%"></div></div>
      <div class="sub"><span class="num">${money(g.saved, { hidden })} dari ${money(g.target, { hidden })}</span></div>
      <div class="sub ${g.overdue ? 'warn' : ''}">${note}</div>
    </a>`;
}

export function render() {
  const goals = listGoals({ includeArchived: true });
  const active = goals.filter((g) => !g.archived);
  const archived = goals.filter((g) => g.archived);
  return {
    title: 'Target tabungan',
    back: '#/more',
    actions: '<button class="btn small primary" id="g-add">＋ Tambah</button>',
    html: goals.length
      ? `${active.map((g) => `<div class="card">${goalCard(g)}</div>`).join('')}
         ${archived.length ? `<div class="section-label">Diarsipkan</div>${archived.map((g) => `<div class="card archived">${goalCard(g)}</div>`).join('')}` : ''}`
      : `<div class="empty"><div class="big">🐷</div>Belum ada target tabungan.<br>Menabung untuk liburan, dana darurat, atau HP baru? Tetapkan target dan pantau progresnya.<br><br>
           <button class="btn primary" id="g-add2">＋ Tambah target</button></div>`,
    mount(root) {
      $('#g-add').onclick = () => openGoalForm();
      $('#g-add2', root)?.addEventListener('click', () => openGoalForm());
    },
  };
}

export function detail([id]) {
  const g = getGoal(Number(id));
  if (!g) return { title: 'Tidak ditemukan', back: '#/goals', html: '<div class="empty">Target tidak ditemukan.</div>' };
  const manual = !g.account_id;
  const entries = manual ? goalEntries(g.id) : [];
  return {
    title: g.name,
    back: '#/goals',
    actions: '<button class="icon-btn" id="g-edit" aria-label="Ubah target">✏️</button>',
    html: `
      <div class="card">${goalCard(g).replace('<a class="goal"', '<div class="goal"').replace('</a>', '</div>')}</div>
      <div class="card">
        <div class="kv"><span class="k">Target</span><span class="num">${money(g.target)}</span></div>
        <div class="kv"><span class="k">Terkumpul</span><span class="num">${money(g.saved)}</span></div>
        <div class="kv"><span class="k">Kekurangan</span><span class="num">${money(g.remaining)}</span></div>
        <div class="kv"><span class="k">Tanggal target</span><span>${g.target_date ? esc(fmtDate(g.target_date)) : '—'}</span></div>
        <div class="kv"><span class="k">Dilacak dari</span><span>${manual ? 'Catatan manual' : `Saldo ${esc(g.account_name)}`}</span></div>
      </div>
      ${manual ? `
        <div class="btn-row" style="margin:0 0 12px">
          <button class="btn" id="g-out">➖ Ambil</button>
          <button class="btn primary" id="g-in">➕ Tambah dana</button>
        </div>
        ${entries.length ? `<div class="list" id="g-entries">${entries.map((e) => `
          <button class="row" data-entry="${e.id}">
            <div class="ic" style="--c:${esc(g.color)}">${e.amount > 0 ? '➕' : '➖'}</div>
            <div class="main"><div class="t">${esc(e.note || (e.amount > 0 ? 'Ditambah' : 'Diambil'))}</div><div class="s">${esc(fmtDate(e.date))}</div></div>
            <div class="amt num ${e.amount > 0 ? 'income' : 'expense'}">${money(e.amount, { signed: true })}</div>
          </button>`).join('')}</div>` : '<div class="empty small">Belum ada catatan. Ketuk “Tambah dana” saat Anda menyisihkan uang.</div>'}
        <p class="hint">Catatan manual hanya melacak target ini; saldo akun Anda tidak berubah.</p>`
      : `<p class="hint">Progres mengikuti saldo <b>${esc(g.account_name)}</b>. Transfer uang ke akun tersebut untuk mendekati target.</p>`}`,
    mount(root) {
      $('#g-edit').onclick = () => openGoalForm(g);
      $('#g-in', root)?.addEventListener('click', () => openEntryForm(g, 1));
      $('#g-out', root)?.addEventListener('click', () => openEntryForm(g, -1));
      $('#g-entries', root)?.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-entry]');
        if (!b) return;
        if (!(await confirmDialog('Hapus catatan ini?', { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteGoalEntry(Number(b.dataset.entry)), 'Dihapus')) changed();
      });
    },
  };
}

function openEntryForm(g, sign) {
  openSheet(sign > 0 ? `Tambah dana · ${g.name}` : `Ambil dana · ${g.name}`, `
    <form id="gef">
      <div class="field"><label for="ge-amt">Jumlah (Rp)</label>
        <input id="ge-amt" class="input amount num" inputmode="numeric" placeholder="0"></div>
      <div class="two">
        <div class="field"><label for="ge-date">Tanggal</label><input id="ge-date" class="input" type="date" value="${todayISO()}"></div>
        <div class="field"><label for="ge-note">Catatan</label><input id="ge-note" class="input" maxlength="100" placeholder="Opsional"></div>
      </div>
      <button class="btn primary block" type="submit">${sign > 0 ? 'Tambah' : 'Ambil'}</button>
    </form>`, {
    onMount(panel) {
      const amt = $('#ge-amt', panel);
      bindAmount(amt);
      setTimeout(() => amt.focus(), 250);
      $('#gef', panel).onsubmit = async (e) => {
        e.preventDefault();
        const ok = await attempt(() => addGoalEntry(g.id, sign * readAmount(amt), $('#ge-date', panel).value, $('#ge-note', panel).value.trim()), 'Tersimpan');
        if (ok) { await closeSheet(); changed(); }
      };
    },
  });
}

export function openGoalForm(g = null) {
  const accounts = listAccounts({ includeArchived: !!g });
  const v = g || { name: '', target: 0, target_date: '', account_id: null, icon: '🐷', color: '#00b894', archived: 0 };
  openSheet(g ? 'Ubah target' : 'Target tabungan baru', `
    <form id="gf" autocomplete="off">
      <div class="field"><label for="gf-name">Nama</label>
        <input id="gf-name" class="input" maxlength="40" placeholder="mis. Dana darurat, Liburan, Laptop baru" value="${esc(v.name)}" required></div>
      <div class="field"><label for="gf-target">Jumlah target (Rp)</label>
        <input id="gf-target" class="input amount num" inputmode="numeric" placeholder="0" value="${amountValue(v.target)}"></div>
      <div class="field"><label for="gf-date">Tanggal target (opsional)</label>
        <input id="gf-date" class="input" type="date" value="${v.target_date || ''}">
        <div class="hint">Dengan tanggal, aplikasi menghitung berapa yang perlu ditabung tiap bulan.</div></div>
      <div class="field"><label for="gf-acc">Lacak progres dari</label>
        <select id="gf-acc" class="input">
          <option value="">Catatan manual (tambah dana ke target sendiri)</option>
          ${accounts.map((a) => `<option value="${a.id}" ${a.id === v.account_id ? 'selected' : ''}>Saldo ${esc(a.icon)} ${esc(a.name)}</option>`).join('')}
        </select>
        <div class="hint">Pilih akun jika uang ini disimpan di akun tersendiri (mis. rekening tabungan).</div></div>
      <div class="field"><span class="lbl">Ikon</span>${iconPicker('gf-icon', v.icon)}</div>
      <div class="field"><span class="lbl">Warna</span>${colorPicker('gf-color', v.color)}</div>
      ${g ? `<label class="check"><input type="checkbox" id="gf-arch" ${v.archived ? 'checked' : ''}> Diarsipkan</label>` : ''}
      <div class="btn-row">
        ${g ? '<button type="button" class="btn danger" id="gf-del">Hapus</button>' : ''}
        <button class="btn primary" type="submit">${g ? 'Simpan' : 'Buat'}</button>
      </div>
    </form>`, {
    onMount(panel) {
      const target = $('#gf-target', panel);
      bindAmount(target);
      $('#gf', panel).onsubmit = async (e) => {
        e.preventDefault();
        const data = {
          id: g?.id,
          name: $('#gf-name', panel).value.trim(),
          target: readAmount(target),
          target_date: $('#gf-date', panel).value || null,
          account_id: Number($('#gf-acc', panel).value) || null,
          icon: panel.querySelector('input[name=gf-icon]:checked')?.value || '🐷',
          color: panel.querySelector('input[name=gf-color]:checked')?.value || '#00b894',
          archived: g ? $('#gf-arch', panel).checked : false,
        };
        if (g && g.account_id === null && data.account_id && goalEntries(g.id).length) {
          if (!(await confirmDialog('Target ini punya catatan manual. Jika ditautkan ke akun, progres akan mengikuti saldo akun (catatan tetap disimpan tapi tidak dihitung). Lanjutkan?'))) return;
        }
        let newId;
        const ok = await attempt(async () => { newId = await saveGoal(data); }, g ? 'Tersimpan' : 'Target dibuat');
        if (ok) { await closeSheet(); if (!g) location.hash = `#/goal/${newId}`; else changed(); }
      };
      $('#gf-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Hapus target "${g.name}" beserta catatannya?\n\nAkun dan transaksi Anda tidak terpengaruh.`, { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteGoal(g.id), 'Target dihapus')) { await closeSheet(); location.hash = '#/goals'; }
      });
    },
  });
}
