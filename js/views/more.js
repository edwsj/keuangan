import { $, esc, attempt, confirmDialog, toast } from '../ui.js';
import { exportBytes, importBytes, getMeta, setMeta, dbSize, resetDatabase } from '../db.js';
import { transactionCount, listAccounts, periodStartDay } from '../repo.js';
import { APP_VERSION } from '../config.js';
import { changed } from './common.js';

// ---------- Backup helpers (also used by the dashboard banner) ----------
export async function doBackup() {
  const bytes = exportBytes();
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const name = `keuangan-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.sqlite`;
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.sqlite3' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  await setMeta('last_backup_at', d.toISOString());
  toast(`Backup downloaded: ${name}`, 'ok');
}

export function backupReminderDays() {
  return Number(getMeta('backup_reminder_days', 7));
}
/** Days since last backup, or null if a reminder is not due. */
export function backupDue() {
  const every = backupReminderDays();
  if (!every || !transactionCount()) return null;
  const last = getMeta('last_backup_at');
  if (!last) return Infinity;
  const days = Math.floor((Date.now() - new Date(last).getTime()) / 86400000);
  return days >= every ? days : null;
}

function fmtBytes(n) {
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}
function fmtWhen(isoStr) {
  if (!isoStr) return 'Never';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(isoStr));
}

// ---------- More (menu) ----------
export function render() {
  const item = (href, icon, title, sub) => `
    <a class="row" href="${href}">
      <div class="ic">${icon}</div>
      <div class="main"><div class="t">${title}</div><div class="s">${sub}</div></div>
      <span class="muted">›</span>
    </a>`;
  return {
    title: 'More',
    html: `
      <div class="section-label">Data</div>
      <div class="list">
        ${item('#/accounts', '👛', 'Accounts', 'Wallets, banks, e-wallets, credit cards')}
        ${item('#/categories', '🏷️', 'Categories', 'Income and expense categories')}
      </div>
      <div class="section-label">Planning</div>
      <div class="list">
        ${item('#/budgets', '🎯', 'Budgets', 'Spending limits per category')}
        ${item('#/recurring', '🔁', 'Recurring', 'Salary, bills, subscriptions, installments')}
      </div>
      <div class="section-label">App</div>
      <div class="list">
        ${item('#/backup', '💾', 'Backup & Restore', `Last backup: ${esc(fmtWhen(getMeta('last_backup_at')))}`)}
        ${item('#/settings', '⚙️', 'Settings', 'Period start day, backup reminder')}
      </div>
      <div class="section-label">Coming next</div>
      <div class="card small muted">Debts &amp; receivables, savings goals and PIN lock arrive in the next stage.</div>
      <p class="muted small" style="text-align:center">Keuangan v${APP_VERSION} · Works offline · Your data stays on this device</p>`,
  };
}

// ---------- Backup & Restore ----------
export function backup() {
  return {
    title: 'Backup & Restore',
    back: '#/more',
    html: `
      <div class="card">
        <div class="card-title">Backup</div>
        <p class="muted small" style="margin-top:0">Downloads your whole database as one <b>.sqlite</b> file to your Downloads folder. Keep it somewhere safe, such as Google Drive or your computer.</p>
        <div class="kv"><span class="k">Last backup</span><span>${esc(fmtWhen(getMeta('last_backup_at')))}</span></div>
        <div class="kv"><span class="k">Transactions</span><span class="num">${transactionCount()}</span></div>
        <div class="kv"><span class="k">Accounts</span><span class="num">${listAccounts({ includeArchived: true }).length}</span></div>
        <div class="kv"><span class="k">Database size</span><span>${fmtBytes(dbSize())}</span></div>
        <button class="btn primary block" id="bk-download" style="margin-top:10px">⬇️ Download backup</button>
      </div>
      <div class="card">
        <div class="card-title">Restore</div>
        <p class="muted small" style="margin-top:0">Replaces <b>all</b> data on this device with the data from a backup file.</p>
        <input type="file" id="bk-file" accept=".sqlite,.db,application/vnd.sqlite3,application/octet-stream" hidden>
        <button class="btn block" id="bk-restore">⬆️ Choose backup file…</button>
      </div>
      <div class="card">
        <div class="card-title">Storage</div>
        <div class="kv"><span class="k">Protected from cleanup</span><span id="bk-persist">Checking…</span></div>
        <p class="hint">Data is stored inside this browser. Clearing the browser's site data or uninstalling the browser deletes it, so keep regular backups.</p>
      </div>`,
    mount(root) {
      $('#bk-download', root).onclick = () => attempt(doBackup).then(changed);
      const file = $('#bk-file', root);
      $('#bk-restore', root).onclick = () => file.click();
      file.onchange = async () => {
        const f = file.files[0];
        file.value = '';
        if (!f) return;
        const ok = await confirmDialog(
          `Restore from "${f.name}"?\n\nAll current data on this device will be replaced. Download a backup first if you might need it.`,
          { okText: 'Restore', danger: true }
        );
        if (!ok) return;
        if (await attempt(async () => importBytes(await f.arrayBuffer()), 'Data restored')) { location.hash = '#/home'; changed(); }
      };
      const el = $('#bk-persist', root);
      if (navigator.storage?.persisted) {
        navigator.storage.persisted().then((p) => (el.textContent = p ? 'Yes' : 'No (the browser may clear it if storage is full)'));
      } else el.textContent = 'Unknown';
    },
  };
}

// ---------- Settings ----------
export function settings() {
  const start = periodStartDay();
  const remind = backupReminderDays();
  return {
    title: 'Settings',
    back: '#/more',
    html: `
      <form id="setf" class="card">
        <div class="field">
          <label for="s-start">Period start day</label>
          <select id="s-start" class="input">
            ${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === start ? 'selected' : ''}>${d === 1 ? '1 (calendar month)' : d}</option>`).join('')}
          </select>
          <div class="hint">Set this to your payday (e.g. 25) so "this month" runs from payday to payday.</div>
        </div>
        <div class="field">
          <label for="s-remind">Backup reminder</label>
          <select id="s-remind" class="input">
            ${[[0, 'Off'], [3, 'Every 3 days'], [7, 'Every week'], [14, 'Every 2 weeks'], [30, 'Every month']]
              .map(([v, l]) => `<option value="${v}" ${v === remind ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <button class="btn primary block" type="submit">Save</button>
      </form>
      <div class="card">
        <div class="card-title">Danger zone</div>
        <button class="btn danger block" id="s-reset">Delete all data</button>
      </div>`,
    mount(root) {
      $('#setf', root).onsubmit = async (e) => {
        e.preventDefault();
        await attempt(async () => {
          await setMeta('period_start_day', $('#s-start', root).value);
          await setMeta('backup_reminder_days', $('#s-remind', root).value);
        }, 'Settings saved');
        changed();
      };
      $('#s-reset', root).onclick = async () => {
        if (!(await confirmDialog('Delete ALL accounts, categories and transactions on this device?\n\nThis cannot be undone unless you have a backup file.', { okText: 'Delete everything', danger: true }))) return;
        if (!(await confirmDialog('Are you sure? Last chance.', { okText: 'Yes, delete', danger: true }))) return;
        await attempt(async () => {
          await resetDatabase();
        }, 'All data deleted');
        location.hash = '#/home'; changed();
      };
    },
  };
}
