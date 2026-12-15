import { $, esc, money, fmtDate, openSheet, closeSheet, bindAmount, readAmount, amountValue, attempt, confirmDialog, iconPicker, colorPicker } from '../ui.js';
import { listAccounts, todayISO } from '../repo.js';
import { listGoals, getGoal, goalEntries, saveGoal, deleteGoal, addGoalEntry, deleteGoalEntry } from '../goals.js';
import { changed } from './common.js';

/** Goal progress card; shared with the dashboard. */
export function goalCard(g, { hidden = false } = {}) {
  const pct = Math.round(g.pct * 100);
  let note;
  if (g.done) note = '🎉 Goal reached';
  else if (g.overdue) note = `⚠️ Target date passed · ${money(g.remaining, { hidden })} to go`;
  else if (g.perMonth) note = `${money(g.perMonth, { hidden })}/month to reach it by ${fmtDate(g.target_date)}`;
  else note = `${money(g.remaining, { hidden })} to go`;
  return `
    <a class="goal" href="#/goal/${g.id}" style="--c:${esc(g.color)}">
      <div class="top">
        <span class="name">${esc(g.icon)} ${esc(g.name)}</span>
        <span class="num"><b>${pct}%</b></span>
      </div>
      <div class="goal-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(g.name)} ${pct}%"><div style="width:${g.pct * 100}%"></div></div>
      <div class="sub"><span class="num">${money(g.saved, { hidden })} of ${money(g.target, { hidden })}</span></div>
      <div class="sub ${g.overdue ? 'warn' : ''}">${note}</div>
    </a>`;
}

export function render() {
  const goals = listGoals({ includeArchived: true });
  const active = goals.filter((g) => !g.archived);
  const archived = goals.filter((g) => g.archived);
  return {
    title: 'Savings goals',
    back: '#/more',
    actions: '<button class="btn small primary" id="g-add">＋ Add</button>',
    html: goals.length
      ? `${active.map((g) => `<div class="card">${goalCard(g)}</div>`).join('')}
         ${archived.length ? `<div class="section-label">Archived</div>${archived.map((g) => `<div class="card archived">${goalCard(g)}</div>`).join('')}` : ''}`
      : `<div class="empty"><div class="big">🐷</div>No savings goals yet.<br>Saving for a trip, an emergency fund or a new phone? Set a target and track your progress.<br><br>
           <button class="btn primary" id="g-add2">＋ Add goal</button></div>`,
    mount(root) {
      $('#g-add').onclick = () => openGoalForm();
      $('#g-add2', root)?.addEventListener('click', () => openGoalForm());
    },
  };
}

export function detail([id]) {
  const g = getGoal(Number(id));
  if (!g) return { title: 'Not found', back: '#/goals', html: '<div class="empty">Goal not found.</div>' };
  const manual = !g.account_id;
  const entries = manual ? goalEntries(g.id) : [];
  return {
    title: g.name,
    back: '#/goals',
    actions: '<button class="icon-btn" id="g-edit" aria-label="Edit goal">✏️</button>',
    html: `
      <div class="card">${goalCard(g).replace('<a class="goal"', '<div class="goal"').replace('</a>', '</div>')}</div>
      <div class="card">
        <div class="kv"><span class="k">Target</span><span class="num">${money(g.target)}</span></div>
        <div class="kv"><span class="k">Saved</span><span class="num">${money(g.saved)}</span></div>
        <div class="kv"><span class="k">Remaining</span><span class="num">${money(g.remaining)}</span></div>
        <div class="kv"><span class="k">Target date</span><span>${g.target_date ? esc(fmtDate(g.target_date)) : '—'}</span></div>
        <div class="kv"><span class="k">Tracked by</span><span>${manual ? 'Manual entries' : `Balance of ${esc(g.account_name)}`}</span></div>
      </div>
      ${manual ? `
        <div class="btn-row" style="margin:0 0 12px">
          <button class="btn" id="g-out">➖ Withdraw</button>
          <button class="btn primary" id="g-in">➕ Add money</button>
        </div>
        ${entries.length ? `<div class="list" id="g-entries">${entries.map((e) => `
          <button class="row" data-entry="${e.id}">
            <div class="ic" style="--c:${esc(g.color)}">${e.amount > 0 ? '➕' : '➖'}</div>
            <div class="main"><div class="t">${esc(e.note || (e.amount > 0 ? 'Added' : 'Withdrawn'))}</div><div class="s">${esc(fmtDate(e.date))}</div></div>
            <div class="amt num ${e.amount > 0 ? 'income' : 'expense'}">${money(e.amount, { signed: true })}</div>
          </button>`).join('')}</div>` : '<div class="empty small">No entries yet. Tap “Add money” when you set money aside.</div>'}
        <p class="hint">Manual entries only track this goal; they do not change your account balances.</p>`
      : `<p class="hint">Progress follows the balance of <b>${esc(g.account_name)}</b>. Transfer money into that account to move towards the goal.</p>`}`,
    mount(root) {
      $('#g-edit').onclick = () => openGoalForm(g);
      $('#g-in', root)?.addEventListener('click', () => openEntryForm(g, 1));
      $('#g-out', root)?.addEventListener('click', () => openEntryForm(g, -1));
      $('#g-entries', root)?.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-entry]');
        if (!b) return;
        if (!(await confirmDialog('Delete this entry?', { okText: 'Delete', danger: true }))) return;
        if (await attempt(() => deleteGoalEntry(Number(b.dataset.entry)), 'Deleted')) changed();
      });
    },
  };
}

function openEntryForm(g, sign) {
  openSheet(sign > 0 ? `Add money · ${g.name}` : `Withdraw · ${g.name}`, `
    <form id="gef">
      <div class="field"><label for="ge-amt">Amount (Rp)</label>
        <input id="ge-amt" class="input amount num" inputmode="numeric" placeholder="0"></div>
      <div class="two">
        <div class="field"><label for="ge-date">Date</label><input id="ge-date" class="input" type="date" value="${todayISO()}"></div>
        <div class="field"><label for="ge-note">Note</label><input id="ge-note" class="input" maxlength="100" placeholder="Optional"></div>
      </div>
      <button class="btn primary block" type="submit">${sign > 0 ? 'Add' : 'Withdraw'}</button>
    </form>`, {
    onMount(panel) {
      const amt = $('#ge-amt', panel);
      bindAmount(amt);
      setTimeout(() => amt.focus(), 250);
      $('#gef', panel).onsubmit = async (e) => {
        e.preventDefault();
        const ok = await attempt(() => addGoalEntry(g.id, sign * readAmount(amt), $('#ge-date', panel).value, $('#ge-note', panel).value.trim()), 'Saved');
        if (ok) { await closeSheet(); changed(); }
      };
    },
  });
}

export function openGoalForm(g = null) {
  const accounts = listAccounts({ includeArchived: !!g });
  const v = g || { name: '', target: 0, target_date: '', account_id: null, icon: '🐷', color: '#00b894', archived: 0 };
  openSheet(g ? 'Edit goal' : 'New savings goal', `
    <form id="gf" autocomplete="off">
      <div class="field"><label for="gf-name">Name</label>
        <input id="gf-name" class="input" maxlength="40" placeholder="e.g. Emergency fund, Holiday, New laptop" value="${esc(v.name)}" required></div>
      <div class="field"><label for="gf-target">Target amount (Rp)</label>
        <input id="gf-target" class="input amount num" inputmode="numeric" placeholder="0" value="${amountValue(v.target)}"></div>
      <div class="field"><label for="gf-date">Target date (optional)</label>
        <input id="gf-date" class="input" type="date" value="${v.target_date || ''}">
        <div class="hint">With a date, the app shows how much to save each month.</div></div>
      <div class="field"><label for="gf-acc">Track progress by</label>
        <select id="gf-acc" class="input">
          <option value="">Manual entries (add money to the goal yourself)</option>
          ${accounts.map((a) => `<option value="${a.id}" ${a.id === v.account_id ? 'selected' : ''}>Balance of ${esc(a.icon)} ${esc(a.name)}</option>`).join('')}
        </select>
        <div class="hint">Pick an account if you keep this money in its own account (e.g. a savings account).</div></div>
      <div class="field"><span class="lbl">Icon</span>${iconPicker('gf-icon', v.icon)}</div>
      <div class="field"><span class="lbl">Color</span>${colorPicker('gf-color', v.color)}</div>
      ${g ? `<label class="check"><input type="checkbox" id="gf-arch" ${v.archived ? 'checked' : ''}> Archived</label>` : ''}
      <div class="btn-row">
        ${g ? '<button type="button" class="btn danger" id="gf-del">Delete</button>' : ''}
        <button class="btn primary" type="submit">${g ? 'Save' : 'Create'}</button>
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
          if (!(await confirmDialog('This goal has manual entries. Linking an account means progress follows the account balance instead (the entries are kept but not counted). Continue?'))) return;
        }
        let newId;
        const ok = await attempt(async () => { newId = await saveGoal(data); }, g ? 'Saved' : 'Goal created');
        if (ok) { await closeSheet(); if (!g) location.hash = `#/goal/${newId}`; else changed(); }
      };
      $('#gf-del', panel)?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete goal "${g.name}" and its entries?\n\nYour accounts and transactions are not affected.`, { okText: 'Delete', danger: true }))) return;
        if (await attempt(() => deleteGoal(g.id), 'Goal deleted')) { await closeSheet(); location.hash = '#/goals'; }
      });
    },
  });
}
