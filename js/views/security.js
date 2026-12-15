import { $, openSheet, closeSheet, attempt, toast } from '../ui.js';
import { setMeta } from '../db.js';
import { isLockEnabled, pinLength, lockAfter, bioEnrolled, bioAvailable, enrollBio, disableBio, setPin, verifyPin, disableLock, pinPad } from '../lock.js';
import { changed } from './common.js';

const LOCK_AFTER = [[0, 'Immediately'], [60, 'After 1 minute'], [300, 'After 5 minutes'], [900, 'After 15 minutes']];

export function render() {
  const on = isLockEnabled();
  return {
    title: 'App lock',
    back: '#/more',
    html: `
      <div class="card">
        <div class="kv"><span class="k">App lock</span><b>${on ? `On · ${pinLength()}-digit PIN` : 'Off'}</b></div>
        ${on ? `
          <div class="btn-row">
            <button class="btn" id="s-change">Change PIN</button>
            <button class="btn danger" id="s-off">Turn off</button>
          </div>` : `
          <p class="muted small">Ask for a PIN every time the app opens, so others who use your phone can't see your finances.</p>
          <div class="btn-row">
            <button class="btn" id="s-on4">4-digit PIN</button>
            <button class="btn primary" id="s-on6">6-digit PIN</button>
          </div>`}
      </div>
      ${on ? `
        <form class="card" id="s-form">
          <div class="field"><label for="s-after">Lock when the app is in the background</label>
            <select id="s-after" class="input">${LOCK_AFTER.map(([v, l]) => `<option value="${v}" ${v === lockAfter() ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div id="s-bio-box"></div>
        </form>` : ''}
      <p class="hint">The lock hides the app; it does not encrypt your data. Backup files are not encrypted either, so keep them somewhere private. If you forget the PIN, the only way back in is to delete all data on this device and restore a backup.</p>`,
    mount(root) {
      $('#s-on4', root)?.addEventListener('click', () => setupPin(4));
      $('#s-on6', root)?.addEventListener('click', () => setupPin(6));
      $('#s-change', root)?.addEventListener('click', () => askCurrent('Change PIN', () => setupPin(pinLength())));
      $('#s-off', root)?.addEventListener('click', () => askCurrent('Turn off app lock', async () => {
        if (await attempt(disableLock, 'App lock turned off')) { await closeSheet(); changed(); }
      }));
      $('#s-after', root)?.addEventListener('change', async (e) => {
        await setMeta('lock_after', e.target.value);
        toast('Saved', 'ok');
      });
      if (on) renderBio($('#s-bio-box', root));
    },
  };
}

async function renderBio(box) {
  if (!(await bioAvailable())) {
    box.innerHTML = '<p class="hint" style="margin:0">Fingerprint unlock is not available on this device or browser.</p>';
    return;
  }
  box.innerHTML = `<label class="check"><input type="checkbox" id="s-bio" ${bioEnrolled() ? 'checked' : ''}> Unlock with fingerprint / face</label>
    <div class="hint" style="margin-left:30px">Your PIN still works as a backup.</div>`;
  const cb = $('#s-bio', box);
  cb.onchange = async () => {
    const ok = await attempt(() => (cb.checked ? enrollBio() : disableBio()), cb.checked ? 'Fingerprint unlock on' : 'Fingerprint unlock off');
    if (!ok) cb.checked = !cb.checked;
  };
}

/** Ask for the current PIN, then run `next`. */
function askCurrent(title, next) {
  openSheet(title, '<div id="pp"></div>', {
    onMount(panel) {
      pinPad($('#pp', panel), {
        title: 'Enter your current PIN',
        length: pinLength(),
        async onComplete(pin, api) {
          if (await verifyPin(pin)) { await next(); return true; }
          api.message('Wrong PIN.');
          return false;
        },
      });
    },
  });
}

/** Choose a new PIN and confirm it. */
function setupPin(length) {
  let first = null;
  openSheet('Set PIN', '<div id="pp"></div>', {
    onMount(panel) {
      const el = $('#pp', panel);
      const step = () => pinPad(el, {
        title: first ? 'Enter it again' : `Choose a ${length}-digit PIN`,
        subtitle: first ? 'To make sure it’s right' : 'Avoid easy ones like 1234 or your birthday',
        length,
        async onComplete(pin, api) {
          if (!first) {
            if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) {
              api.message('Too easy to guess. Choose another PIN.');
              return false;
            }
            first = pin;
            step();
            return true;
          }
          if (pin !== first) {
            first = null;
            step();
            el.querySelector('.pin-msg').textContent = 'PINs did not match. Start again.';
            return true;
          }
          const ok = await attempt(() => setPin(pin), 'App lock is on');
          if (ok) { await closeSheet(); changed(); }
          return ok;
        },
      });
      step();
    },
  });
}
