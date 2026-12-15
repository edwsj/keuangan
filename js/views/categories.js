import { $, esc, openSheet, closeSheet, attempt, confirmDialog, iconPicker, colorPicker } from '../ui.js';
import { categoryTree, saveCategory, deleteCategory, getCategory } from '../repo.js';
import { changed } from './common.js';

let kind = 'expense';

export function render() {
  const tree = categoryTree(kind, { includeArchived: true });
  const row = (c, sub) => `
    <button class="row ${sub ? 'sub' : ''} ${c.archived ? 'archived' : ''}" data-cat="${c.id}">
      ${sub ? '' : `<div class="ic" style="--c:${esc(c.color)}">${esc(c.icon)}</div>`}
      <div class="main"><div class="t">${esc(c.name)}</div>
        <div class="s">${c.archived ? 'Diarsipkan · ' : ''}${c.tx_count} transaksi</div></div>
      ${sub ? '' : `<span class="btn small" data-addsub="${c.id}">＋ Sub</span>`}
    </button>`;
  return {
    title: 'Kategori',
    back: '#/more',
    actions: '<button class="btn small primary" id="cat-add">＋ Tambah</button>',
    html: `
      <div class="seg">
        <label><input type="radio" name="kind" value="expense" ${kind === 'expense' ? 'checked' : ''}><span>Pengeluaran</span></label>
        <label><input type="radio" name="kind" value="income" ${kind === 'income' ? 'checked' : ''}><span>Pemasukan</span></label>
      </div>
      ${tree.map((p) => `<div class="list">${row(p, false)}${p.children.map((c) => row(c, true)).join('')}</div>`).join('')}
      ${tree.length ? '' : '<div class="empty">Belum ada kategori.</div>'}`,
    mount(root) {
      root.querySelectorAll('input[name=kind]').forEach((r) => (r.onchange = () => { kind = r.value; changed(); }));
      $('#cat-add').onclick = () => openCategoryForm({ kind });
      root.addEventListener('click', (e) => {
        const add = e.target.closest('[data-addsub]');
        if (add) { e.stopPropagation(); openCategoryForm({ kind, parent_id: Number(add.dataset.addsub) }); return; }
        const b = e.target.closest('[data-cat]');
        b && openCategoryForm(getCategory(Number(b.dataset.cat)));
      });
    },
  };
}

function openCategoryForm(c) {
  const editing = !!c.id;
  const parent = c.parent_id ? getCategory(c.parent_id) : null;
  const v = { name: '', icon: parent?.icon || '🏷️', color: parent?.color || '#257de0', archived: 0, ...c };
  const title = editing ? 'Ubah kategori' : parent ? `Subkategori baru untuk ${parent.name}` : `Kategori ${v.kind === 'income' ? 'pemasukan' : 'pengeluaran'} baru`;
  openSheet(title, `
    <form id="catf" autocomplete="off">
      <div class="field"><label for="c-name">Nama</label>
        <input id="c-name" class="input" required maxlength="40" value="${esc(v.name)}"></div>
      ${parent ? '' : `
        <div class="field"><span class="lbl">Ikon</span>${iconPicker('c-icon', v.icon)}</div>
        <div class="field"><span class="lbl">Warna</span>${colorPicker('c-color', v.color)}</div>`}
      ${editing ? `<label class="check"><input type="checkbox" id="c-arch" ${v.archived ? 'checked' : ''}> Diarsipkan (disembunyikan saat menambah transaksi)</label>` : ''}
      <div class="btn-row">
        ${editing ? '<button type="button" class="btn danger" id="c-del">Hapus</button>' : ''}
        <button class="btn primary" type="submit">${editing ? 'Simpan' : 'Buat'}</button>
      </div>
    </form>`, {
    onMount(panel) {
      $('#catf', panel).onsubmit = async (e) => {
        e.preventDefault();
        const data = {
          ...v,
          name: $('#c-name', panel).value.trim(),
          icon: panel.querySelector('input[name=c-icon]:checked')?.value || v.icon,
          color: panel.querySelector('input[name=c-color]:checked')?.value || v.color,
          archived: editing ? $('#c-arch', panel).checked : false,
        };
        const ok = await attempt(async () => {
          if (!data.name) throw new Error('Nama wajib diisi.');
          await saveCategory(data);
        }, 'Tersimpan');
        if (ok) { await closeSheet(); changed(); }
      };
      $('#c-del', panel)?.addEventListener('click', async () => {
        const msg = v.parent_id ? `Hapus "${v.name}"?` : `Hapus "${v.name}" beserta subkategorinya?`;
        if (!(await confirmDialog(msg, { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => deleteCategory(v.id), 'Dihapus')) { await closeSheet(); changed(); }
      });
    },
  });
}
