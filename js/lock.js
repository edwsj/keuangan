// App lock: PIN (PBKDF2-hashed) with optional fingerprint (WebAuthn platform authenticator).
// This is a privacy screen: it keeps people who pick up your phone out of the app.
// The database itself is not encrypted.
import { getMeta, setMeta, resetDatabase } from './db.js';
import { $, esc, confirmDialog, toast } from './ui.js';

const ITERATIONS = 150000;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hashPin(pin, saltB64) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: ITERATIONS }, key, 256);
  return b64(bits);
}

export const isLockEnabled = () => !!getMeta('lock_pin_hash');
export const pinLength = () => Number(getMeta('lock_pin_len', 4));
export const lockAfter = () => Number(getMeta('lock_after', 0)); // seconds in background before locking
export const bioEnrolled = () => !!getMeta('lock_bio_id');

export async function setPin(pin) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  await setMeta('lock_pin_salt', salt);
  await setMeta('lock_pin_len', pin.length);
  await setMeta('lock_pin_hash', await hashPin(pin, salt));
  await setMeta('lock_fail_count', 0);
}
export async function verifyPin(pin) {
  const h = await hashPin(pin, getMeta('lock_pin_salt'));
  return h === getMeta('lock_pin_hash');
}
export async function disableLock() {
  for (const k of ['lock_pin_hash', 'lock_pin_salt', 'lock_pin_len', 'lock_bio_id', 'lock_fail_count', 'lock_fail_until']) await setMeta(k, '');
}

// ---------- Fingerprint (WebAuthn) ----------
export async function bioAvailable() {
  try {
    return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch {
    return false;
  }
}
export async function enrollBio() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Keuangan' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'keuangan-app-lock', displayName: 'Kunci aplikasi Keuangan' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000,
    },
  });
  await setMeta('lock_bio_id', b64(cred.rawId));
}
export async function disableBio() {
  await setMeta('lock_bio_id', '');
}
async function unlockWithBio() {
  await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id: unb64(getMeta('lock_bio_id')), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
}

// ---------- PIN pad component ----------
/**
 * Renders a PIN pad into `el`. Calls onComplete(pin) when `length` digits are entered.
 * onComplete returns true to accept or false to shake and clear.
 */
export function pinPad(el, { title, subtitle = '', length, onComplete, bio = null }) {
  let pin = '';
  let busy = false;
  removePad(el);
  el.innerHTML = `
    <div class="pin">
      <div class="pin-title">${esc(title)}</div>
      <div class="pin-sub">${esc(subtitle)}</div>
      <div class="pin-dots" aria-live="polite">${'<i></i>'.repeat(length)}</div>
      <div class="pin-msg" role="alert"></div>
      <div class="pin-keys">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('')}
        ${bio ? '<button type="button" data-k="bio" aria-label="Gunakan sidik jari">👆</button>' : '<span></span>'}
        <button type="button" data-k="0">0</button>
        <button type="button" data-k="del" aria-label="Hapus">⌫</button>
      </div>
    </div>`;
  const dots = [...el.querySelectorAll('.pin-dots i')];
  const msg = el.querySelector('.pin-msg');
  const paint = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const api = {
    message(text) { msg.textContent = text; },
    reset() { pin = ''; paint(); },
    disable(on) { el.querySelectorAll('.pin-keys button').forEach((b) => (b.disabled = on)); },
  };
  const press = async (k) => {
    if (busy) return;
    if (k === 'bio') { bio && bio(); return; }
    if (k === 'del') { pin = pin.slice(0, -1); paint(); return; }
    if (pin.length >= length) return;
    pin += k;
    paint();
    if (pin.length === length) {
      busy = true;
      const ok = await onComplete(pin, api);
      busy = false;
      if (!ok) {
        el.querySelector('.pin-dots').classList.add('shake');
        setTimeout(() => el.querySelector('.pin-dots')?.classList.remove('shake'), 400);
        pin = '';
        paint();
      }
    }
  };
  el.querySelector('.pin-keys').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    b && press(b.dataset.k);
  });
  // Hardware / desktop keyboard support.
  el._keyHandler = (e) => {
    if (!el.isConnected) { removePad(el); return; }
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    // While the lock screen is up, only its own pad listens.
    if (document.body.classList.contains('locked') && !el.closest('#lock')) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
  };
  document.addEventListener('keydown', el._keyHandler);
  return api;
}
function removePad(el) {
  el._keyHandler && document.removeEventListener('keydown', el._keyHandler);
  el._keyHandler = null;
}

// ---------- Lock screen ----------
let locked = false;
let hiddenAt = null;
let unlockResolvers = [];
let currentBio = null; // fingerprint prompt for the lock screen being shown

function lockoutRemaining() {
  const until = Number(getMeta('lock_fail_until', 0)) || 0;
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}
async function registerFailure() {
  const n = (Number(getMeta('lock_fail_count', 0)) || 0) + 1;
  await setMeta('lock_fail_count', n);
  if (n >= 5) {
    const secs = Math.min(900, 30 * 2 ** (n - 5)); // 30s, 60s, 120s … max 15 min
    await setMeta('lock_fail_until', Date.now() + secs * 1000);
    return secs;
  }
  return 0;
}

/** Show the lock screen. Resolves when the user unlocks. */
export function lockNow() {
  if (!isLockEnabled()) return Promise.resolve();
  const p = new Promise((resolve) => unlockResolvers.push(resolve));
  if (locked) return p;
  locked = true;
  const root = $('#lock');
  root.hidden = false;
  document.body.classList.add('locked');
  const done = () => {
    locked = false;
    currentBio = null;
    removePad(root);
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('locked');
    unlockResolvers.splice(0).forEach((r) => r());
  };
  const tryBio = async () => {
    try {
      await unlockWithBio();
      await setMeta('lock_fail_count', 0);
      done();
    } catch (e) {
      console.warn('Fingerprint unlock failed', e);
      pad.message('Sidik jari tidak dikenali. Gunakan PIN.');
    }
  };
  currentBio = bioEnrolled() ? tryBio : null;
  const pad = pinPad(root, {
    title: 'Keuangan terkunci',
    subtitle: 'Masukkan PIN Anda',
    length: pinLength(),
    bio: bioEnrolled() ? tryBio : null,
    async onComplete(pin, api) {
      const wait = lockoutRemaining();
      if (wait) { api.message(`Terlalu banyak percobaan. Coba lagi dalam ${wait} detik.`); return false; }
      if (await verifyPin(pin)) {
        await setMeta('lock_fail_count', 0);
        done();
        return true;
      }
      const secs = await registerFailure();
      api.message(secs ? `PIN salah. Dikunci ${secs} detik.` : 'PIN salah.');
      return false;
    },
  });
  const forgot = document.createElement('button');
  forgot.className = 'btn ghost small pin-forgot';
  forgot.textContent = 'Lupa PIN?';
  forgot.onclick = async () => {
    const ok = await confirmDialog(
      'PIN tidak bisa dipulihkan.\n\nAnda bisa menghapus SEMUA data di perangkat ini dan mulai dari awal, lalu memulihkan file cadangan (cadangan memakai PIN yang berlaku saat dibuat).',
      { okText: 'Hapus semua data', danger: true }
    );
    if (!ok || !(await confirmDialog('Hapus semua data di perangkat ini? Tidak bisa dibatalkan.', { okText: 'Ya, hapus', danger: true }))) return;
    await resetDatabase();
    toast('Semua data dihapus', 'ok');
    done();
    location.hash = '#/home';
    window.dispatchEvent(new Event('data-changed'));
  };
  root.querySelector('.pin').appendChild(forgot);
  if (bioEnrolled() && document.visibilityState === 'visible') tryBio();
  return p;
}

/** Wire auto-lock: lock when the app has been in the background for `lockAfter()` seconds. */
export function initAutoLock() {
  document.addEventListener('visibilitychange', () => {
    if (!isLockEnabled()) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      // "Immediately": lock now so the app switcher preview shows the lock screen.
      if (lockAfter() === 0) lockNow();
    } else if (hiddenAt !== null) {
      const away = (Date.now() - hiddenAt) / 1000;
      hiddenAt = null;
      if (away >= lockAfter()) lockNow();
      // Back from the background on the lock screen: offer the fingerprint right away.
      if (locked && currentBio) currentBio();
    }
  });
}
