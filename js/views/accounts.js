import { $, esc, money, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog, iconPicker, colorPicker } from '../ui.js';
import { ACCOUNT_TYPES, listAccounts, getAccount, saveAccount, deleteAccount, adjustBalance, listTransactions } from '../repo.js';
import { changed, txGroupedList } from './common.js';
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
        <div class="s">${ACCOUNT_TYPES[a.type].label}${a.include_in_total ? '' : ' · not in total'}</div></div>
      <div class="amt num ${a.balance < 0 ? 'expense' : ''}">${money(a.balance)}</div>
    </a>`;

  return {
    title: 'Accounts',
    actions: '<button class="btn small primary" id="acc-add">＋ Add</button>',
    html: `
      <div class="card">
        <div class="kv"><span class="k">Total balance</span><b class="num">${money(total)}</b></div>
        <div class="kv"><span class="k">Assets</span><span class="num">${money(assets)}</span></div>
        <div class="kv"><span class="k">Debts</span><span class="num expense">${money(debts)}</span></div>
      </div>
      ${groups.map((g) => `
        <div class="section-label">${g.meta.label}</div>
        <div class="list">${g.items.map(row).join('')}</div>`).join('')}
      ${active.length ? '' : '<div class="empty"><div class="big">👛</div>No accounts yet.</div>'}
      ${archived.length ? `<div class="section-label">Archived</div><div class="list">${archived.map(row).join('')}</div>` : ''}`,
    mount() {
      $('#acc-add').onclick = () => openAccountForm();
    },
  };
}

export function detail([id]) {
  const a = getAccount(Number(id));
  if (!a) return { title: 'Not found', back: '#/accounts', html: '<div class="empty">Account not found.</div>' };
  const rows = listTransactions({ accountId: a.id, limit: 300 });
  return {
    title: a.name,
    back: '#/accounts',
    actions: '<button class="icon-btn" id="acc-edit" aria-label="Edit account">✏️</button>',
    html: `
      <div class="card hero" style="background:${esc(a.color)}">
        <div class="label">${esc(a.icon)} ${ACCOUNT_TYPES[a.type].label}${a.archived ? ' · archived' : ''}</div>
        <div class="big num">${money(a.balance)}</div>
      </div>
      <div class="btn-row" style="margin:0 0 4px">
        <button class="btn" id="acc-adjust">⚖️ Adjust balance</button>
        <a class="btn" href="#/transactions?account=${a.id}">📋 By period</a>
      </div>
      <div id="acc-tx">
        ${rows.length ? txGroupedList(rows, { accountId: a.id }) : '<div class="empty"><div class="big">🗒️</div>No transactions yet.</div>'}
        ${rows.length === 300 ? '<p class="muted small" style="text-align:center">Showing the latest 300. Use History for older ones.</p>' : ''}
      </div>`,
    mount(root) {
      $('#acc-edit').onclick = () => openAccountForm(a);
      $('#acc-adjust').onclick = () => openAdjust(a);
      $('#acc-tx', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-tx]');
        b && openTxForm({ id: Number(b.dataset.tx) });
      });
    },
  };
}

function openAdjust(a) {
  openSheet('Adjust balance', `
    <form id="adjf">
      <p class="muted small">Enter the real balance (e.g. from your banking app). The difference is recorded as an adjustment and is not counted as income or expense.</p>
      <div class="kv"><span class="k">Balance in app</span><b class="num">${money(a.balance)}</b></div>
      <div class="field">
        <label for="adj-v">Actual balance (Rp)</label>
        <input id="adj-v" class="input amount num" inputmode="text" value="${amountValue(a.balance)}">
        <div class="hint">Use a minus sign for a negative balance (e.g. credit card debt).</div>
      </div>
      <button class="btn primary block" type="submit">Save adjustment</button>
    </form>`, {
    onMount(panel) {
      const input = $('#adj-v', panel);
      bindAmount(input, { allowNegative: true });
      $('#adjf', panel).onsubmit = async (e) => {
        e.preventDefault();
        if (await attempt(() => adjustBalance(a.id, readAmount(input)), 'Balance updated')) { await closeSheet(); changed(); }
      };
    },
  });
}

export function openAccountForm(a = null) {
  const v = a || { name: '', type: 'bank', opening_balance: 0, color: '#257de0', icon: '🏦', include_in_total: 1, archived: 0 };
  openSheet(a ? 'Edit account' : 'New account', `
    <form id="accf" autocomplete="off">
      <div class="field"><label for="a-name">Name</label>
        <input id="a-name" class="input" required maxlength="40" placeholder="e.g. BCA, GoPay, Wallet" value="${esc(v.name)}"></div>
      <div class="field"><label for="a-type">Type</label>
        <select id="a-type" class="input">${Object.entries(ACCOUNT_TYPES).map(([k, m]) => `<option value="${k}" ${k === v.type ? 'selected' : ''}>${m.icon} ${m.label}</option>`).join('')}</select></div>
      <div class="field"><label for="a-open">Opening balance (Rp)</label>
        <input id="a-open" class="input num" inputmode="text" value="${amountValue(v.opening_balance)}" placeholder="0">
        <div class="hint">Balance before your first recorded transaction. For credit cards, enter debt as negative.</div></div>
      <div class="field"><span class="lbl">Icon</span>${iconPicker('a-icon', v.icon)}</div>
      <div class="field"><span class="lbl">Color</span>${colorPicker('a-color', v.color)}</div>
      <label class="check"><input type="checkbox" id="a-total" ${v.include_in_total ? 'checked' : ''}> Include in total balance</label>
      ${a ? `<label class="check"><input type="checkbox" id="a-arch" ${v.archived ? 'checked' : ''}> Archived (hidden from lists)</label>` : ''}
      <div class="btn-row">
        ${a ? '<button type="button" class="btn danger" id="a-del">Delete</button>' : ''}
        <button class="btn primary" type="submit">${a ? 'Save' : 'Create'}</button>
      </div>
    </form>`, {
    onMount(panel) {
      const open = $('#a-open', panel);
      bindAmount(open, { allowNegative: true });
      const typeSel = $('#a-type', panel);
      typeSel.onchange = () => {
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
        };
        let newId;
        const ok = await attempt(async () => {
          if (!name) throw new Error('Name is required.');
          newId = await saveAccount(data);
        }, a ? 'Saved' : 'Account created');
        if (ok) { await closeSheet(); if (!a) location.hash = `#/account/${newId}`; else changed(); }
      };
      $('#a-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete account "${a.name}"?`, { okText: 'Delete', danger: true }))) return;
        if (await attempt(() => deleteAccount(a.id), 'Account deleted')) { await closeSheet(); location.hash = '#/accounts'; }
      });
    },
  });
}
