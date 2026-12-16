// Lainnya → Tag: see, rename, merge and delete tags.
import { $, esc, openSheet, closeSheet, attempt, confirmDialog, fmtDate } from '../ui.js';
import { listTags, renameTag, deleteTag } from '../tags.js';
import { changed } from './common.js';

export function render() {
  const tags = listTags();
  return {
    title: 'Tag',
    back: '#/more',
    html: tags.length ? `
      <div class="list" id="tg-list">${tags.map((g) => `
        <button class="row" data-tag="${g.id}">
          <div class="ic">🔖</div>
          <div class="main"><div class="t">#${esc(g.name)}</div>
            <div class="s">${g.tx_count} transaksi${g.last_date ? ` · terakhir ${esc(fmtDate(g.last_date))}` : ''}</div></div>
          <span class="muted">›</span>
        </button>`).join('')}
      </div>
      <p class="hint">Tag dibuat saat Anda mengetiknya di formulir transaksi. Mengganti nama menjadi nama tag lain akan menggabungkan keduanya.</p>`
      : `<div class="empty"><div class="big">🔖</div>Belum ada tag.<br>Ketik tag di formulir transaksi, misalnya <b>liburan-bali</b> atau <b>renovasi</b>, untuk mengelompokkan transaksi lintas kategori.</div>`,
    mount(root) {
      $('#tg-list', root)?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tag]');
        if (b) openTagSheet(tags.find((g) => g.id === Number(b.dataset.tag)));
      });
    },
  };
}

function openTagSheet(g) {
  openSheet(`#${g.name}`, `
    <form id="tgf" autocomplete="off">
      <a class="btn block" href="#/reports/tags?tag=${g.id}" id="tg-report">📊 Lihat laporan tag ini</a>
      <a class="btn block" href="#/transactions?reset&tag=${g.id}" id="tg-history" style="margin-top:8px">📋 Lihat di Riwayat</a>
      <div class="field" style="margin-top:14px">
        <label for="tg-name">Nama</label>
        <input id="tg-name" class="input" maxlength="30" value="${esc(g.name)}" required autocapitalize="none">
      </div>
      <div class="btn-row">
        <button type="button" class="btn danger" id="tg-del">Hapus</button>
        <button type="submit" class="btn primary">Simpan</button>
      </div>
    </form>`, {
    onMount(panel) {
      // Links leave the sheet: close it first so Back doesn't reopen it.
      for (const id of ['#tg-report', '#tg-history']) {
        $(id, panel).addEventListener('click', async (e) => {
          e.preventDefault();
          const href = e.currentTarget.getAttribute('href');
          await closeSheet();
          location.hash = href;
        });
      }
      $('#tgf', panel).onsubmit = async (e) => {
        e.preventDefault();
        const ok = await attempt(() => renameTag(g.id, $('#tg-name', panel).value), 'Tersimpan');
        if (ok) { await closeSheet(); changed(); }
      };
      $('#tg-del', panel).onclick = async () => {
        if (!(await confirmDialog(`Hapus tag "#${g.name}"?\n\nTransaksinya tetap ada, hanya tag ini yang dilepas.`, { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteTag(g.id), 'Tag dihapus')) { await closeSheet(); changed(); }
      };
    },
  });
}
