import { $, esc, money, fmtPeriod, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog } from '../ui.js';
import { periodRange, categoryTree } from '../repo.js';
import { listBudgets, budgetStatus, getBudget, saveBudget, deleteBudget } from '../plan.js';
import { changed } from './common.js';

let offset = 0;

/** One budget meter row. Shared with the dashboard. */
export function budgetRow(b, { daysLeft = null, hidden = false, button = true } = {}) {
  const st = budgetStatus(b);
  const pct = Math.round(b.pct * 100);
  const fill = Math.min(100, b.pct * 100);
  let statusText;
  if (st === 'over') statusText = `⛔ Lewat ${money(b.spent - b.available, { hidden })}`;
  else if (st === 'warning') statusText = `⚠️ ${pct}% terpakai · sisa ${money(b.remaining, { hidden })}`;
  else statusText = `${pct}% terpakai · sisa ${money(b.remaining, { hidden })}`;
  const perDay = daysLeft && b.remaining > 0 && st !== 'over' ? ` · ${money(Math.floor(b.remaining / daysLeft), { hidden })}/hari` : '';
  const tag = button ? 'button' : 'div';
  return `
    <${tag} class="budget-row" ${button ? `data-budget="${b.id}"` : ''}>
      <div class="top">
        <span class="name">${esc(b.icon)} ${esc(b.name)}</span>
        <span class="num">${money(b.spent, { hidden })} <span class="muted">/ ${money(b.available, { hidden })}</span></span>
      </div>
      <div class="meter ${st}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(b.name)} ${pct}% terpakai">
        <div style="width:${fill}%"></div>
      </div>
      <div class="sub ${st}">${statusText}${perDay}${b.carry ? ` · termasuk ${money(b.carry, { hidden })} sisa periode lalu` : ''}</div>
    </${tag}>`;
}

export function daysLeftIn(p) {
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.max(1, Math.round((p.endDate - today) / 86400000));
}

export function render() {
  const p = periodRange(new Date(), offset);
  const budgets = listBudgets(offset);
  const isCurrent = offset === 0;
  const totalBudget = budgets.filter((b) => b.category_id).reduce((s, b) => s + b.available, 0);
  const totalSpent = budgets.filter((b) => b.category_id).reduce((s, b) => s + b.spent, 0);
  return {
    title: 'Anggaran',
    back: '#/more',
    actions: '<button class="btn small primary" id="b-add">＋ Tambah</button>',
    html: `
      <div class="period-nav">
        <button class="icon-btn" id="b-prev" aria-label="Periode sebelumnya">‹</button>
        <div class="lbl">${esc(fmtPeriod(p))}</div>
        <button class="icon-btn" id="b-next" aria-label="Periode berikutnya" ${offset >= 0 ? 'disabled' : ''}>›</button>
      </div>
      ${budgets.length ? `
        ${budgets.some((b) => b.category_id) ? `
          <div class="card">
            <div class="kv"><span class="k">Anggaran kategori</span><b class="num">${money(totalBudget)}</b></div>
            <div class="kv"><span class="k">Terpakai di kategori tersebut</span><span class="num">${money(totalSpent)}</span></div>
            <div class="kv"><span class="k">Sisa</span><span class="num ${totalBudget - totalSpent < 0 ? 'expense' : ''}">${money(totalBudget - totalSpent)}</span></div>
          </div>` : ''}
        <div class="card budgets" id="b-list">
          ${budgets.map((b) => budgetRow(b, { daysLeft: isCurrent ? daysLeftIn(p) : null })).join('')}
        </div>
        <p class="hint" style="text-align:center">Anggaran berulang setiap periode. Ketuk anggaran untuk mengubahnya.</p>`
      : `<div class="empty"><div class="big">🎯</div>Belum ada anggaran.<br>Tetapkan batas pengeluaran untuk satu kategori, atau untuk semua pengeluaran.<br><br>
           <button class="btn primary" id="b-add2">＋ Tambah anggaran</button></div>`}`,
    mount(root) {
      $('#b-add').onclick = () => openBudgetForm();
      $('#b-add2', root)?.addEventListener('click', () => openBudgetForm());
      $('#b-prev', root).onclick = () => { offset--; changed(); };
      $('#b-next', root).onclick = () => { offset = Math.min(0, offset + 1); changed(); };
      $('#b-list', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-budget]');
        b && openBudgetForm(getBudget(Number(b.dataset.budget)));
      });
    },
  };
}

export function openBudgetForm(b = null) {
  const taken = new Set(listBudgets(0).filter((x) => !b || x.id !== b.id).map((x) => x.category_id || 0));
  const tree = categoryTree('expense');
  const options = [
    !taken.has(0) ? `<option value="0" ${b && !b.category_id ? 'selected' : ''}>🎯 Semua pengeluaran (batas keseluruhan)</option>` : '',
    ...tree.filter((c) => !taken.has(c.id)).map((c) => `<option value="${c.id}" ${b && b.category_id === c.id ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`),
  ].join('');
  if (!options) {
    openSheet('Tambah anggaran', '<p>Semua kategori sudah punya anggaran.</p>');
    return;
  }
  openSheet(b ? 'Ubah anggaran' : 'Anggaran baru', `
    <form id="bf">
      <div class="field"><label for="bf-cat">Kategori</label>
        <select id="bf-cat" class="input">${options}</select>
        <div class="hint">Pengeluaran di subkategori ikut dihitung ke kategori ini.</div></div>
      <div class="field"><label for="bf-amt">Batas per periode (Rp)</label>
        <input id="bf-amt" class="input amount num" inputmode="numeric" placeholder="0" value="${amountValue(b ? b.amount : 0)}"></div>
      <label class="check"><input type="checkbox" id="bf-roll" ${b && b.rollover ? 'checked' : ''}> Bawa sisa anggaran ke periode berikutnya</label>
      <div class="btn-row">
        ${b ? '<button type="button" class="btn danger" id="bf-del">Hapus</button>' : ''}
        <button class="btn primary" type="submit">${b ? 'Simpan' : 'Buat'}</button>
      </div>
    </form>`, {
    onMount(panel) {
      const amt = $('#bf-amt', panel);
      bindAmount(amt);
      if (!b) setTimeout(() => amt.focus(), 250);
      $('#bf', panel).onsubmit = async (e) => {
        e.preventDefault();
        const data = { id: b?.id, category_id: Number($('#bf-cat', panel).value) || null, amount: readAmount(amt), rollover: $('#bf-roll', panel).checked };
        if (await attempt(() => saveBudget(data), 'Anggaran tersimpan')) { await closeSheet(); changed(); }
      };
      $('#bf-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog('Hapus anggaran ini? Transaksi Anda tidak terpengaruh.', { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteBudget(b.id), 'Anggaran dihapus')) { await closeSheet(); changed(); }
      });
    },
  });
}
