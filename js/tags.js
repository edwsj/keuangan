// Tags: free labels across categories (e.g. a trip or a project).
import { all, get, write } from './db.js';
import { cleanTagName, listTransactions } from './repo.js';

/** All tags with usage, most recently used first. */
export function listTags() {
  return all(`
    SELECT g.id, g.name,
      COUNT(x.transaction_id) AS tx_count,
      MAX(t.date) AS last_date
    FROM tags g
    LEFT JOIN transaction_tags x ON x.tag_id = g.id
    LEFT JOIN transactions t ON t.id = x.transaction_id
    GROUP BY g.id
    ORDER BY last_date IS NULL, last_date DESC, g.name COLLATE NOCASE`);
}

export function getTag(id) {
  return get('SELECT * FROM tags WHERE id = ?', [id]);
}

/** Rename a tag. If another tag already has that name, the two are merged. Returns the surviving id. */
export function renameTag(id, newName) {
  const name = cleanTagName(newName);
  if (!name) throw new Error('Nama tag wajib diisi.');
  return write(({ run, get }) => {
    const other = get('SELECT id FROM tags WHERE name = ? AND id <> ?', [name, id]);
    if (!other) {
      run('UPDATE tags SET name = ? WHERE id = ?', [name, id]);
      return id;
    }
    run('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) SELECT transaction_id, ? FROM transaction_tags WHERE tag_id = ?', [other.id, id]);
    run('DELETE FROM transaction_tags WHERE tag_id = ?', [id]);
    run('DELETE FROM tags WHERE id = ?', [id]);
    return other.id;
  });
}

/** Delete a tag. Its transactions are kept; they just lose this tag. */
export function deleteTag(id) {
  return write(({ run }) => {
    run('DELETE FROM transaction_tags WHERE tag_id = ?', [id]);
    run('DELETE FROM tags WHERE id = ?', [id]);
  });
}

/**
 * Totals for one tag in [start, end) (both optional = all time).
 * Expense includes transfer fees, matching the rest of the app; adjustments are left out.
 */
export function tagReport(tagId, start, end) {
  const rows = listTransactions({ tagId, start, end });
  let income = 0, expense = 0;
  const cats = new Map();
  for (const t of rows) {
    let amt = 0, key, name, icon;
    if (t.type === 'income') income += t.amount;
    if (t.type === 'expense') {
      amt = t.amount;
      key = t.parent_category_name ? `p:${t.parent_category_name}` : `c:${t.category_id}`;
      name = t.parent_category_name || t.category_name;
      icon = t.category_icon;
    } else if (t.type === 'transfer' && t.fee) {
      amt = t.fee; key = 'fee'; name = 'Biaya transfer'; icon = '🔁';
    }
    if (!amt) continue;
    expense += amt;
    const c = cats.get(key) || { name, icon, total: 0 };
    c.total += amt;
    cats.set(key, c);
  }
  const byCategory = [...cats.values()].sort((a, b) => b.total - a.total)
    .map((c) => ({ ...c, share: expense ? c.total / expense : 0 }));
  return {
    rows, income, expense, net: income - expense, byCategory,
    first: rows.length ? rows[rows.length - 1].date : null,
    last: rows.length ? rows[0].date : null,
  };
}
