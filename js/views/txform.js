// Add / edit transaction sheet.
import { $, $$, esc, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog, money } from '../ui.js';
import { listAccounts, categoryTree, getTransaction, saveTransaction, deleteTransaction, todayISO, cleanTagName } from '../repo.js';
import { listTags } from '../tags.js';
import { cycleOf, addMonths } from '../credit.js';

const TENORS = [3, 6, 12, 18, 24, 36];
const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' });
import { getMeta, setMeta } from '../db.js';
import { changed, TYPE_LABELS } from './common.js';

export function accountOptions(accounts, selected) {
  return accounts.map((a) => `<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${esc(a.icon)} ${esc(a.name)} (${money(a.balance)})</option>`).join('');
}
export function categoryOptions(kind, selected) {
  const tree = categoryTree(kind);
  return '<option value="">Pilih kategori…</option>' + tree.map((p) => `
    <optgroup label="${esc(p.icon)} ${esc(p.name)}">
      <option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)}</option>
      ${p.children.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>  ${esc(c.name)}</option>`).join('')}
    </optgroup>`).join('');
}

/**
 * openTxForm({ id }) to edit, openTxForm({ type, accountId }) to add,
 * or openTxForm({ id, copy: true }) to add a new one prefilled from an existing one (date = today).
 * openTxForm({ type: 'transfer', toAccountId, amount }) prefills a payment (e.g. a credit card bill).
 * Adjustments are edited here too (amount + date + note only).
 */
export function openTxForm({ id, type, accountId, toAccountId, amount: presetAmount, note: presetNote, copy = false } = {}) {
  const src = id ? getTransaction(id) : null; // values to prefill
  const t = copy ? null : src; // the transaction being edited, if any
  const accounts = listAccounts();
  // Keep an archived account selectable when editing an old transaction.
  if (src) {
    for (const aid of [src.account_id, src.to_account_id]) {
      if (aid && !accounts.some((a) => a.id === aid)) {
        accounts.push(...listAccounts({ includeArchived: true }).filter((a) => a.id === aid));
      }
    }
  }
  if (!accounts.length) {
    openSheet('Belum ada akun', `<p>Buat akun terlebih dahulu.</p><a class="btn primary block" href="#/accounts">Buka Akun</a>`);
    $('#sheet a').addEventListener('click', () => closeSheet());
    return;
  }
  const lastAcc = Number(getMeta('last_account_id', 0));
  let defaultAcc = accountId || (accounts.some((a) => a.id === lastAcc) ? lastAcc : accounts[0].id);
  // Paying into toAccountId: the source must be a different account, preferably not another card.
  if (toAccountId && defaultAcc === toAccountId) {
    const others = accounts.filter((x) => x.id !== toAccountId);
    const funds = others.filter((x) => x.type !== 'credit').sort((x, y) => y.balance - x.balance);
    defaultAcc = (funds[0] || others[0])?.id;
  }
  const state = {
    type: src ? src.type : type || 'expense',
    account_id: src ? src.account_id : defaultAcc,
    to_account_id: src?.to_account_id || toAccountId || accounts.find((a) => a.id !== (src ? src.account_id : defaultAcc))?.id,
    category_id: src ? src.category_id : null,
    tags: src ? [...src.tags] : [],
    // Installments belong to one purchase; a copy starts without one.
    inst: t && t.inst_months ? { months: t.inst_months, first_month: t.inst_first_month, auto: false } : null,
  };
  const isAdj = state.type === 'adjustment';

  const html = `
    <form id="txf" autocomplete="off">
      ${isAdj ? '' : `
      <div class="seg" role="radiogroup">
        ${['expense', 'income', 'transfer'].map((k) => `
          <label><input type="radio" name="type" value="${k}" ${state.type === k ? 'checked' : ''}><span>${TYPE_LABELS[k]}</span></label>`).join('')}
      </div>`}
      <div class="field">
        <label for="f-amount">Jumlah (Rp)${isAdj ? ' — negatif untuk mengurangi' : ''}</label>
        <input id="f-amount" class="input amount num" inputmode="${isAdj ? 'text' : 'numeric'}" placeholder="0" value="${amountValue(src ? src.amount : presetAmount || 0)}" required>
      </div>
      <div class="field">
        <label for="f-account" id="lbl-account">Akun</label>
        <select id="f-account" class="input">${accountOptions(accounts, state.account_id)}</select>
      </div>
      <div class="field" data-for="transfer">
        <label for="f-to">Ke akun</label>
        <select id="f-to" class="input">${accountOptions(accounts, state.to_account_id)}</select>
      </div>
      <div class="field" data-for="transfer">
        <label for="f-fee">Biaya transfer (opsional)</label>
        <input id="f-fee" class="input num" inputmode="numeric" placeholder="0" value="${amountValue(src ? src.fee : 0)}">
        <div class="hint">Dibebankan ke akun asal dan dihitung sebagai pengeluaran.</div>
      </div>
      <div class="field" data-for="income expense">
        <label for="f-cat">Kategori</label>
        <select id="f-cat" class="input"></select>
      </div>
      <div class="field inst-field" data-for="expense" id="f-inst-wrap">
        <label for="f-inst">💳 Cicilan</label>
        <select id="f-inst" class="input">
          <option value="0">Tidak dicicil (bayar penuh)</option>
          ${[...new Set([...TENORS, state.inst?.months].filter(Boolean))].sort((a, b) => a - b).map((n) => `<option value="${n}" ${state.inst?.months === n ? 'selected' : ''}>${n} bulan</option>`).join('')}
        </select>
        <div id="f-inst-more" class="hidden">
          <label for="f-inst-first" style="margin-top:10px">Cicilan pertama masuk tagihan</label>
          <select id="f-inst-first" class="input"></select>
          <div class="hint" id="f-inst-hint"></div>
        </div>
      </div>
      <div class="two">
        <div class="field">
          <label for="f-date">Tanggal</label>
          <input id="f-date" type="date" class="input" value="${t ? t.date : todayISO()}" required>
        </div>
        <div class="field">
          <label for="f-note">Catatan</label>
          <input id="f-note" class="input" maxlength="200" placeholder="Opsional" value="${esc(src ? src.note : presetNote || '')}">
        </div>
      </div>
      ${isAdj ? '' : `
      <div class="field">
        <label for="f-tag">Tag <span class="muted small">(opsional, mis. liburan-bali)</span></label>
        <div class="tag-box" id="f-tagbox">
          <span id="f-chips"></span>
          <input id="f-tag" maxlength="30" placeholder="Tambah tag…" enterkeyhint="done" autocomplete="off" autocapitalize="none">
        </div>
        <div class="tag-suggest" id="f-suggest"></div>
      </div>`}
      <div class="btn-row">
        ${t ? '<button type="button" class="btn danger" id="f-del">Hapus</button>' : ''}
        ${t && !isAdj ? '<button type="button" class="btn" id="f-copy">📄 Salin</button>' : ''}
        <button type="submit" class="btn primary">${t ? 'Simpan' : 'Tambah'}</button>
      </div>
    </form>`;

  const title = t ? (isAdj ? 'Ubah penyesuaian' : 'Ubah transaksi') : copy ? 'Salin transaksi' : 'Transaksi baru';
  openSheet(title, html, {
    onMount(panel) {
      const form = $('#txf', panel);
      const amount = $('#f-amount', panel);
      const fee = $('#f-fee', panel);
      const cat = $('#f-cat', panel);
      bindAmount(amount, { allowNegative: isAdj });
      bindAmount(fee);

      const sync = () => {
        $$('[data-for]', panel).forEach((el) => el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(state.type)));
        $('#lbl-account', panel).textContent = state.type === 'transfer' ? 'Dari akun' : 'Akun';
        if (state.type === 'income' || state.type === 'expense') {
          // Keep the chosen category only if it belongs to this kind.
          cat.innerHTML = categoryOptions(state.type, state.category_id);
          if (cat.value === '') state.category_id = null;
        }
      };
      $$('input[name=type]', panel).forEach((r) => r.addEventListener('change', () => { state.type = r.value; sync(); }));
      cat.addEventListener('change', () => (state.category_id = Number(cat.value) || null));
      sync();

      // ---- installments (expense from a credit card only) ----
      const instWrap = $('#f-inst-wrap', panel);
      const instSel = $('#f-inst', panel);
      const instFirst = $('#f-inst-first', panel);
      const dateEl = $('#f-date', panel);
      const accSel = $('#f-account', panel);
      const cardOf = () => accounts.find((a) => a.id === Number(accSel.value && accSel.value));
      let firstTouched = !!state.inst; // keep a saved first month unless the user changes the date
      const drawInst = () => {
        if (!instWrap) return;
        const card = cardOf();
        const show = state.type === 'expense' && card?.type === 'credit';
        instWrap.classList.toggle('hidden', !show);
        const months = Number(instSel.value);
        $('#f-inst-more', panel).classList.toggle('hidden', !show || !months);
        if (!show || !months) return;
        const base = cycleOf(card, dateEl.value || todayISO());
        const keep = firstTouched && instFirst.value ? instFirst.value : state.inst?.first_month || base;
        const opts = [-1, 0, 1, 2].map((k) => addMonths(base, k));
        if (!opts.includes(keep)) opts.push(keep);
        instFirst.innerHTML = opts.sort().map((m) => {
          const [y, mm] = m.split('-').map(Number);
          return `<option value="${m}" ${m === keep ? 'selected' : ''}>Tagihan ${monthLabel.format(new Date(y, mm - 1, 1))}${m === base ? ' (bulan pembelian)' : ''}</option>`;
        }).join('');
        const amt = readAmount(amount);
        const per = Math.floor(amt / months);
        const last = addMonths(instFirst.value, months - 1).split('-').map(Number);
        $('#f-inst-hint', panel).innerHTML = amt >= months
          ? `${money(per)}/bulan × ${months}${amt - per * months ? ` (cicilan terakhir ${money(amt - per * (months - 1))})` : ''} · lunas tagihan ${monthLabel.format(new Date(last[0], last[1] - 1, 1))}.<br>Pengeluaran tetap dicatat penuh di tanggal pembelian; limit terpakai berkurang tiap cicilan dibayar.`
          : 'Isi jumlah terlebih dahulu.';
      };
      if (instWrap) {
        instSel.addEventListener('change', drawInst);
        instFirst.addEventListener('change', () => { firstTouched = true; drawInst(); });
        dateEl.addEventListener('change', () => { firstTouched = false; state.inst = null; drawInst(); });
        accSel.addEventListener('change', drawInst);
        amount.addEventListener('input', drawInst);
        $$('input[name=type]', panel).forEach((r) => r.addEventListener('change', drawInst));
        drawInst();
      }

      // ---- tags ----
      const tagInput = $('#f-tag', panel);
      const knownTags = isAdj ? [] : listTags().map((g) => g.name);
      const has = (n) => state.tags.some((x) => x.toLowerCase() === n.toLowerCase());
      const addTag = (raw) => {
        const n = cleanTagName(raw);
        if (!n || has(n)) return;
        // Reuse the existing spelling of a known tag.
        state.tags.push(knownTags.find((k) => k.toLowerCase() === n.toLowerCase()) || n);
      };
      const drawTags = () => {
        if (!tagInput) return;
        $('#f-chips', panel).innerHTML = state.tags.map((n, i) =>
          `<button type="button" class="tag-chip on" data-rm="${i}" aria-label="Hapus tag ${esc(n)}">#${esc(n)} ✕</button>`).join('');
        const q = cleanTagName(tagInput.value).toLowerCase();
        const sug = knownTags.filter((k) => !has(k) && (!q || k.toLowerCase().includes(q))).slice(0, 8);
        $('#f-suggest', panel).innerHTML = sug.map((k) => `<button type="button" class="tag-chip" data-add="${esc(k)}">#${esc(k)}</button>`).join('');
      };
      const commitInput = () => {
        if (!tagInput || !tagInput.value.trim()) return false;
        tagInput.value.split(',').forEach(addTag);
        tagInput.value = '';
        drawTags();
        return true;
      };
      if (tagInput) {
        tagInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ',') {
            if (commitInput() || e.key === ',') e.preventDefault();
          } else if (e.key === 'Backspace' && !tagInput.value && state.tags.length) {
            state.tags.pop(); drawTags();
          }
        });
        tagInput.addEventListener('input', () => (tagInput.value.includes(',') ? commitInput() : drawTags()));
        $('#f-tagbox', panel).addEventListener('click', (e) => {
          const b = e.target.closest('[data-rm]');
          if (b) { state.tags.splice(Number(b.dataset.rm), 1); drawTags(); } else tagInput.focus();
        });
        $('#f-suggest', panel).addEventListener('click', (e) => {
          const b = e.target.closest('[data-add]');
          if (b) { addTag(b.dataset.add); tagInput.value = ''; drawTags(); }
        });
        drawTags();
      }
      if (!t) setTimeout(() => { amount.focus(); amount.select(); }, 250);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        commitInput();
        const data = {
          id: t?.id,
          type: state.type,
          amount: readAmount(amount),
          account_id: Number($('#f-account', panel).value),
          to_account_id: Number($('#f-to', panel).value),
          category_id: Number(cat.value) || null,
          fee: readAmount(fee),
          date: $('#f-date', panel).value,
          note: $('#f-note', panel).value.trim(),
          tags: isAdj ? undefined : state.tags,
          installment: undefined,
        };
        if (instWrap) {
          const months = Number(instSel.value);
          const onCard = data.type === 'expense' && cardOf()?.type === 'credit';
          data.installment = onCard && months ? { months, first_month: instFirst.value } : null;
        }
        const ok = await attempt(async () => {
          await saveTransaction(data);
          if (!t) await setMeta('last_account_id', data.account_id);
        }, t ? 'Tersimpan' : 'Transaksi ditambahkan');
        if (ok) { await closeSheet(); changed(); }
      });

      $('#f-copy', panel)?.addEventListener('click', async () => {
        await closeSheet();
        openTxForm({ id: t.id, copy: true });
      });

      $('#f-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog('Hapus transaksi ini?', { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteTransaction(t.id), 'Dihapus')) { await closeSheet(); changed(); }
      });
    },
  });
}
