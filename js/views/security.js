import { $, openSheet, closeSheet, attempt, toast } from '../ui.js';
import { setMeta } from '../db.js';
import { isLockEnabled, pinLength, lockAfter, bioEnrolled, bioAvailable, enrollBio, disableBio, setPin, verifyPin, disableLock, pinPad } from '../lock.js';
import { changed } from './common.js';

const LOCK_AFTER = [[0, 'Langsung'], [60, 'Setelah 1 menit'], [300, 'Setelah 5 menit'], [900, 'Setelah 15 menit']];

export function render() {
  const on = isLockEnabled();
  return {
    title: 'Kunci aplikasi',
    back: '#/more',
    html: `
      <div class="card">
        <div class="kv"><span class="k">Kunci aplikasi</span><b>${on ? `Aktif · PIN ${pinLength()} digit` : 'Mati'}</b></div>
        ${on ? `
          <div class="btn-row">
            <button class="btn" id="s-change">Ganti PIN</button>
            <button class="btn danger" id="s-off">Matikan</button>
          </div>` : `
          <p class="muted small">Minta PIN setiap kali aplikasi dibuka, agar orang lain yang memakai HP Anda tidak bisa melihat keuangan Anda.</p>
          <div class="btn-row">
            <button class="btn" id="s-on4">PIN 4 digit</button>
            <button class="btn primary" id="s-on6">PIN 6 digit</button>
          </div>`}
      </div>
      ${on ? `
        <form class="card" id="s-form">
          <div class="field"><label for="s-after">Kunci saat aplikasi ditinggal</label>
            <select id="s-after" class="input">${LOCK_AFTER.map(([v, l]) => `<option value="${v}" ${v === lockAfter() ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div id="s-bio-box"></div>
        </form>` : ''}
      <p class="hint">Kunci hanya menyembunyikan aplikasi; data Anda tidak dienkripsi. File cadangan juga tidak dienkripsi, jadi simpan di tempat pribadi. Jika lupa PIN, satu-satunya cara masuk adalah menghapus semua data di perangkat ini lalu memulihkan cadangan.</p>`,
    mount(root) {
      $('#s-on4', root)?.addEventListener('click', () => setupPin(4));
      $('#s-on6', root)?.addEventListener('click', () => setupPin(6));
      $('#s-change', root)?.addEventListener('click', () => askCurrent('Ganti PIN', () => setupPin(pinLength())));
      $('#s-off', root)?.addEventListener('click', () => askCurrent('Matikan kunci aplikasi', async () => {
        if (await attempt(disableLock, 'Kunci aplikasi dimatikan')) { await closeSheet(); changed(); }
      }));
      $('#s-after', root)?.addEventListener('change', async (e) => {
        await setMeta('lock_after', e.target.value);
        toast('Tersimpan', 'ok');
      });
      if (on) renderBio($('#s-bio-box', root));
    },
  };
}

async function renderBio(box) {
  if (!(await bioAvailable())) {
    box.innerHTML = '<p class="hint" style="margin:0">Buka dengan sidik jari tidak tersedia di perangkat atau browser ini.</p>';
    return;
  }
  box.innerHTML = `<label class="check"><input type="checkbox" id="s-bio" ${bioEnrolled() ? 'checked' : ''}> Buka dengan sidik jari / wajah</label>
    <div class="hint" style="margin-left:30px">PIN tetap bisa dipakai sebagai cadangan.</div>`;
  const cb = $('#s-bio', box);
  cb.onchange = async () => {
    const ok = await attempt(() => (cb.checked ? enrollBio() : disableBio()), cb.checked ? 'Buka dengan sidik jari aktif' : 'Buka dengan sidik jari nonaktif');
    if (!ok) cb.checked = !cb.checked;
  };
}

/** Ask for the current PIN, then run `next`. */
function askCurrent(title, next) {
  openSheet(title, '<div id="pp"></div>', {
    onMount(panel) {
      pinPad($('#pp', panel), {
        title: 'Masukkan PIN saat ini',
        length: pinLength(),
        async onComplete(pin, api) {
          if (await verifyPin(pin)) { await next(); return true; }
          api.message('PIN salah.');
          return false;
        },
      });
    },
  });
}

/** Choose a new PIN and confirm it. */
function setupPin(length) {
  let first = null;
  openSheet('Atur PIN', '<div id="pp"></div>', {
    onMount(panel) {
      const el = $('#pp', panel);
      const step = () => pinPad(el, {
        title: first ? 'Masukkan sekali lagi' : `Pilih PIN ${length} digit`,
        subtitle: first ? 'Untuk memastikan sudah benar' : 'Hindari PIN mudah seperti 1234 atau tanggal lahir',
        length,
        async onComplete(pin, api) {
          if (!first) {
            if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) {
              api.message('Terlalu mudah ditebak. Pilih PIN lain.');
              return false;
            }
            first = pin;
            step();
            return true;
          }
          if (pin !== first) {
            first = null;
            step();
            el.querySelector('.pin-msg').textContent = 'PIN tidak cocok. Ulangi dari awal.';
            return true;
          }
          const ok = await attempt(() => setPin(pin), 'Kunci aplikasi aktif');
          if (ok) { await closeSheet(); changed(); }
          return ok;
        },
      });
      step();
    },
  });
}
