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
  const name = `keuangan-cadangan-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.sqlite`;
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.sqlite3' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  await setMeta('last_backup_at', d.toISOString());
  toast(`Cadangan diunduh: ${name}`, 'ok');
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
  if (!isoStr) return 'Belum pernah';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(isoStr));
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
    title: 'Lainnya',
    html: `
      <div class="section-label">Data</div>
      <div class="list">
        ${item('#/accounts', '👛', 'Akun', 'Dompet, bank, dompet digital, kartu kredit')}
        ${item('#/categories', '🏷️', 'Kategori', 'Kategori pemasukan dan pengeluaran')}
        ${item('#/tags', '🔖', 'Tag', 'Label lintas kategori, mis. liburan atau proyek')}
      </div>
      <div class="section-label">Perencanaan</div>
      <div class="list">
        ${item('#/budgets', '🎯', 'Anggaran', 'Batas pengeluaran per kategori')}
        ${item('#/recurring', '🔁', 'Transaksi rutin', 'Gaji, tagihan, langganan, cicilan')}
        ${item('#/goals', '🐷', 'Target tabungan', 'Target dan progres')}
      </div>
      <div class="section-label">Aplikasi</div>
      <div class="list">
        ${item('#/backup', '💾', 'Cadangan & Pemulihan', `Cadangan terakhir: ${esc(fmtWhen(getMeta('last_backup_at')))}`)}
        ${item('#/settings', '⚙️', 'Pengaturan', 'Awal periode, pengingat cadangan')}
        ${item('#/security', '🔒', 'Kunci aplikasi', 'PIN dan sidik jari')}
      </div>
      <p class="muted small" style="text-align:center">Keuangan v${APP_VERSION} · Bisa offline · Data Anda tetap di perangkat ini</p>`,
  };
}

// ---------- Backup & Restore ----------
export function backup() {
  return {
    title: 'Cadangan & Pemulihan',
    back: '#/more',
    html: `
      <div class="card">
        <div class="card-title">Cadangkan</div>
        <p class="muted small" style="margin-top:0">Mengunduh seluruh database sebagai satu file <b>.sqlite</b> ke folder Download. Simpan di tempat aman, misalnya Google Drive atau komputer.</p>
        <div class="kv"><span class="k">Cadangan terakhir</span><span>${esc(fmtWhen(getMeta('last_backup_at')))}</span></div>
        <div class="kv"><span class="k">Transaksi</span><span class="num">${transactionCount()}</span></div>
        <div class="kv"><span class="k">Akun</span><span class="num">${listAccounts({ includeArchived: true }).length}</span></div>
        <div class="kv"><span class="k">Ukuran database</span><span>${fmtBytes(dbSize())}</span></div>
        <button class="btn primary block" id="bk-download" style="margin-top:10px">⬇️ Unduh cadangan</button>
      </div>
      <div class="card">
        <div class="card-title">Pulihkan</div>
        <p class="muted small" style="margin-top:0">Mengganti <b>semua</b> data di perangkat ini dengan data dari file cadangan.</p>
        <input type="file" id="bk-file" accept=".sqlite,.db,application/vnd.sqlite3,application/octet-stream" hidden>
        <button class="btn block" id="bk-restore">⬆️ Pilih file cadangan…</button>
      </div>
      <div class="card">
        <div class="card-title">Penyimpanan</div>
        <div class="kv"><span class="k">Terlindung dari pembersihan</span><span id="bk-persist">Memeriksa…</span></div>
        <p class="hint">Data disimpan di dalam browser ini. Menghapus data situs atau meng-uninstall browser akan menghapusnya, jadi rutinlah membuat cadangan.</p>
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
          `Pulihkan dari "${f.name}"?\n\nSemua data saat ini di perangkat akan diganti. Unduh cadangan dulu jika mungkin masih diperlukan.`,
          { okText: 'Pulihkan', danger: true }
        );
        if (!ok) return;
        if (await attempt(async () => importBytes(await f.arrayBuffer()), 'Data dipulihkan')) { location.hash = '#/home'; changed(); }
      };
      const el = $('#bk-persist', root);
      if (navigator.storage?.persisted) {
        navigator.storage.persisted().then((p) => (el.textContent = p ? 'Ya' : 'Tidak (browser bisa menghapusnya jika penyimpanan penuh)'));
      } else el.textContent = 'Tidak diketahui';
    },
  };
}

// ---------- Settings ----------
export function settings() {
  const start = periodStartDay();
  const remind = backupReminderDays();
  return {
    title: 'Pengaturan',
    back: '#/more',
    html: `
      <div class="card">
        <div class="card-title">Tampilan</div>
        <div class="seg" role="radiogroup" aria-label="Tema">
          ${[['light', '☀️ Terang'], ['dark', '🌙 Gelap']].map(([v, l]) => `<label><input type="radio" name="theme" value="${v}" ${window.keuanganTheme?.get() === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        </div>
        <div class="hint">Berlaku langsung di perangkat ini, tidak mengikuti pengaturan HP.</div>
      </div>
      <form id="setf" class="card">
        <div class="field">
          <label for="s-start">Tanggal awal periode</label>
          <select id="s-start" class="input">
            ${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === start ? 'selected' : ''}>${d === 1 ? '1 (bulan kalender)' : d}</option>`).join('')}
          </select>
          <div class="hint">Isi dengan tanggal gajian (mis. 25) agar "bulan ini" dihitung dari gajian ke gajian.</div>
        </div>
        <div class="field">
          <label for="s-remind">Pengingat cadangan</label>
          <select id="s-remind" class="input">
            ${[[0, 'Mati'], [3, 'Setiap 3 hari'], [7, 'Setiap minggu'], [14, 'Setiap 2 minggu'], [30, 'Setiap bulan']]
              .map(([v, l]) => `<option value="${v}" ${v === remind ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <button class="btn primary block" type="submit">Simpan</button>
      </form>
      <div class="card">
        <div class="card-title">Zona berbahaya</div>
        <button class="btn danger block" id="s-reset">Hapus semua data</button>
      </div>`,
    mount(root) {
      root.querySelectorAll('input[name=theme]').forEach((r) => (r.onchange = () => window.keuanganTheme?.set(r.value)));
      $('#setf', root).onsubmit = async (e) => {
        e.preventDefault();
        await attempt(async () => {
          await setMeta('period_start_day', $('#s-start', root).value);
          await setMeta('backup_reminder_days', $('#s-remind', root).value);
        }, 'Pengaturan tersimpan');
        changed();
      };
      $('#s-reset', root).onclick = async () => {
        if (!(await confirmDialog('Hapus SEMUA akun, kategori, dan transaksi di perangkat ini?\n\nTidak bisa dibatalkan kecuali Anda punya file cadangan.', { okText: 'Hapus semua', danger: true }))) return;
        if (!(await confirmDialog('Yakin? Ini kesempatan terakhir.', { okText: 'Ya, hapus', danger: true }))) return;
        await attempt(async () => {
          await resetDatabase();
        }, 'Semua data dihapus');
        location.hash = '#/home'; changed();
      };
    },
  };
}
