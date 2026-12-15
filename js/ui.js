// Small UI helpers: formatting, escaping, sheets, toasts, confirm dialogs.

const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

/** 1250000 -> "Rp 1.250.000" ; signed: "+Rp 1.250.000" / "−Rp 1.250.000" */
export function money(n, { signed = false, hidden = false } = {}) {
  if (hidden) return 'Rp •••••';
  const abs = idr.format(Math.abs(n || 0));
  const sign = n < 0 ? '−' : signed && n > 0 ? '+' : '';
  return `${sign}Rp ${abs}`;
}
/** Compact form for tight spaces: 1.2 jt, 350 rb */
export function moneyShort(n) {
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1).replace('.', ',')} M`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(1).replace('.', ',')} jt`;
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)} rb`;
  return `${s}${a}`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
export const parseISO = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const fmtDate = (s) => dateFmt.format(parseISO(s));
export const fmtShort = (s) => shortFmt.format(parseISO(s));
export function fmtPeriod({ startDate, endDate }) {
  if (startDate.getDate() === 1) return monthFmt.format(startDate);
  const last = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - 1);
  return `${shortFmt.format(startDate)} – ${shortFmt.format(last)} ${last.getFullYear()}`;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- Amount input (thousand separators while typing) ----------
export function bindAmount(input, { allowNegative = false } = {}) {
  const fmt = () => {
    const neg = allowNegative && input.value.trim().startsWith('-');
    const digits = input.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    input.value = (neg ? '-' : '') + (digits ? idr.format(Number(digits)) : '');
  };
  input.addEventListener('input', fmt);
  fmt();
}
export function readAmount(input) {
  const neg = input.value.trim().startsWith('-');
  const n = Number(input.value.replace(/\D/g, '')) || 0;
  return neg ? -n : n;
}
export const amountValue = (n) => (n ? (n < 0 ? '-' : '') + idr.format(Math.abs(n)) : '');

// ---------- Toast ----------
let toastTimer;
export function toast(msg, kind = 'info') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 2600);
}

// ---------- Bottom sheet ----------
let sheetCloseHandler = null;
let sheetHideTimer = null;
export function openSheet(title, bodyHTML, { onMount } = {}) {
  const root = $('#sheet');
  clearTimeout(sheetHideTimer);
  root.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Close">✕</button>
      </div>
      <div class="sheet-body">${bodyHTML}</div>
    </div>`;
  root.hidden = false;
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => root.classList.add('open'));
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', closeSheet));
  // Android back button closes the sheet instead of leaving the page.
  // If a sheet is already open, reuse its history entry.
  if (!sheetCloseHandler) {
    history.pushState({ sheet: true }, '');
    sheetCloseHandler = () => closeSheet({ fromPop: true });
    window.addEventListener('popstate', sheetCloseHandler, { once: true });
  }
  onMount && onMount($('.sheet-panel', root));
}
/** Close the sheet. Resolves once the history entry it pushed is gone (safe to navigate after). */
export function closeSheet({ fromPop = false } = {}) {
  const root = $('#sheet');
  if (root.hidden) return Promise.resolve();
  root.classList.remove('open');
  document.body.classList.remove('no-scroll');
  if (sheetCloseHandler) window.removeEventListener('popstate', sheetCloseHandler);
  sheetCloseHandler = null;
  sheetHideTimer = setTimeout(() => { root.hidden = true; root.innerHTML = ''; }, 200);
  if (!fromPop && history.state && history.state.sheet) {
    return new Promise((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true });
      history.back();
    });
  }
  return Promise.resolve();
}

// ---------- Confirm dialog ----------
export function confirmDialog(message, { okText = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    const root = $('#dialog');
    root.innerHTML = `
      <div class="dialog-backdrop"></div>
      <div class="dialog-panel" role="alertdialog" aria-modal="true">
        <p>${esc(message)}</p>
        <div class="dialog-actions">
          <button class="btn ghost" data-v="0">Cancel</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(okText)}</button>
        </div>
      </div>`;
    root.hidden = false;
    $$('button', root).forEach((b) =>
      b.addEventListener('click', () => {
        root.hidden = true;
        root.innerHTML = '';
        resolve(b.dataset.v === '1');
      })
    );
  });
}

/** Run an async action, show errors as a toast. Returns true on success. */
export async function attempt(fn, okMsg) {
  try {
    await fn();
    okMsg && toast(okMsg, 'ok');
    return true;
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 'error');
    return false;
  }
}

export const ICON_CHOICES = ['💵', '🏦', '📱', '💳', '📈', '👛', '🪙', '💰', '🐷', '🏠', '🚗', '🍽️', '🛒', '🛍️', '🧾', '💊', '📚', '🎬', '🎁', '✈️', '💼', '🎉', '🏪', '⚡', '💧', '🌐', '📞', '👶', '🐾', '🎮', '☕', '⛽', '🅿️', '🚌', '🔧', '👕', '💇', '🏋️', '🕌', '❤️', '📦', '🏷️'];
export const COLOR_CHOICES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#0c8599', '#868e96'];

export function iconPicker(name, current) {
  return `<div class="chip-grid">${ICON_CHOICES.map(
    (i) => `<label class="chip-pick"><input type="radio" name="${name}" value="${i}" ${i === current ? 'checked' : ''}><span>${i}</span></label>`
  ).join('')}</div>`;
}
export function colorPicker(name, current) {
  return `<div class="chip-grid">${COLOR_CHOICES.map(
    (c) => `<label class="chip-pick color"><input type="radio" name="${name}" value="${c}" ${c === current ? 'checked' : ''}><span style="background:${c}"></span></label>`
  ).join('')}</div>`;
}
