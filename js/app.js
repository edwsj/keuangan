import { openDatabase } from './db.js';
import { $, $$, esc, toast } from './ui.js';
import { openTxForm } from './views/txform.js';
import * as home from './views/home.js';
import * as transactions from './views/transactions.js';
import * as accounts from './views/accounts.js';
import * as categories from './views/categories.js';
import * as more from './views/more.js';
import * as budgets from './views/budgets.js';
import * as recurring from './views/recurring.js';
import * as reports from './views/reports.js';
import * as goals from './views/goals.js';
import { runAutoPost } from './plan.js';
import { lockNow, initAutoLock } from './lock.js';
import * as security from './views/security.js';
import * as tags from './views/tags.js';
import * as calendar from './views/calendar.js';

// route pattern -> view module. Each view exports render(params) -> { title, html, actions?, back?, mount? }
const ROUTES = [
  [/^\/home$/, home, 'home'],
  [/^\/transactions$/, transactions, 'transactions'],
  [/^\/accounts$/, accounts, 'more'],
  [/^\/account\/(\d+)$/, accounts.detail, 'more'],
  [/^\/budgets$/, budgets, 'more'],
  [/^\/recurring$/, recurring, 'more'],
  [/^\/goals$/, goals, 'more'],
  [/^\/goal\/(\d+)$/, goals.detail, 'more'],
  [/^\/reports$/, reports, 'reports'],
  [/^\/reports\/([a-z-]+)$/, reports.report, 'reports'],
  [/^\/categories$/, categories, 'more'],
  [/^\/more$/, more, 'more'],
  [/^\/backup$/, more.backup, 'more'],
  [/^\/settings$/, more.settings, 'more'],
  [/^\/security$/, security, 'more'],
  [/^\/tags$/, tags, 'more'],
  [/^\/calendar$/, calendar, 'transactions'],
];

function currentPath() {
  return (location.hash || '#/home').slice(1);
}

export function render() {
  const path = currentPath().split('?')[0];
  const found = ROUTES.find(([re]) => re.test(path));
  if (!found) { location.hash = '#/home'; return; }
  const [re, view, tab] = found;
  const params = path.match(re).slice(1);
  const query = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
  const fn = typeof view === 'function' ? view : view.render;
  let out;
  try {
    out = fn(params, query);
  } catch (e) {
    console.error(e);
    out = { title: 'Kesalahan', html: `<div class="empty">Terjadi kesalahan.<br><span class="small">${esc(e.message)}</span></div>` };
  }
  $('#page-title').innerHTML = (out.back ? `<a class="back" href="${out.back}" aria-label="Kembali">‹</a>` : '') + esc(out.title);
  $('#topbar-actions').innerHTML = out.actions || '';
  const viewEl = $('#view');
  viewEl.innerHTML = out.html;
  $$('.bottomnav a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  out.mount && out.mount(viewEl);
  document.title = `${out.title} · Keuangan`;
}

// Re-render the current page after any data change.
window.addEventListener('data-changed', () => render());
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

$('#fab').addEventListener('click', () => {
  const m = currentPath().split('?')[0].match(/^\/account\/(\d+)/);
  openTxForm({ accountId: m ? Number(m[1]) : undefined });
});

// ---------- Service worker (offline + updates) ----------
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const showUpdate = (worker) => {
      $('#update-bar').hidden = false;
      $('#update-reload').onclick = () => worker.postMessage('skip-waiting');
    };
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
      });
    });
  }).catch((e) => console.warn('SW registration failed', e));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
}

async function postRecurring() {
  try {
    const n = await runAutoPost();
    if (n) toast(`${n} transaksi rutin dicatat`, 'ok');
    return n;
  } catch (e) {
    console.error(e);
    return 0;
  }
}

async function start() {
  try {
    await openDatabase();
  } catch (e) {
    console.error(e);
    $('#view').innerHTML = `<div class="empty"><div class="big">⚠️</div>Database tidak bisa dibuka.<br><span class="small">${esc(e.message)}</span></div>`;
    return;
  }
  // Ask the browser not to evict our data when storage is low.
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((p) => p || navigator.storage.persist()).catch(() => {});
  }
  if (!location.hash) history.replaceState(null, '', '#/home');
  initAutoLock();
  await lockNow(); // no-op when the app lock is off
  await postRecurring();
  render();
  // Catch up recurring items when the app comes back after midnight.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && (await postRecurring())) render();
  });
  registerSW();
}

window.addEventListener('error', (e) => toast(e.message, 'error'));
start();
