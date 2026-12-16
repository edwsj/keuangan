// Data access: accounts, categories, transactions, summaries.
import { all, get, scalar, write, getMeta } from './db.js';

export const ACCOUNT_TYPES = {
  cash: { label: 'Tunai', icon: '💵' },
  bank: { label: 'Bank', icon: '🏦' },
  ewallet: { label: 'Dompet Digital', icon: '📱' },
  credit: { label: 'Kartu Kredit', icon: '💳' },
  investment: { label: 'Investasi', icon: '📈' },
  other: { label: 'Lainnya', icon: '👛' },
};

// ---------- Dates & periods ----------
export function todayISO() {
  const d = new Date();
  return iso(d);
}
export function iso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function clampDay(y, m, day) {
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(day, last));
}
/**
 * Budget period containing `ref`, honoring the "period start day" setting
 * (e.g. 25 = payday). offset -1 = previous period, +1 = next.
 * Returns { start, end } as ISO dates, end exclusive.
 */
export function periodRange(ref = new Date(), offset = 0, startDay = periodStartDay()) {
  let y = ref.getFullYear();
  let m = ref.getMonth();
  if (ref.getDate() < clampDay(y, m, startDay).getDate()) m -= 1;
  m += offset;
  const start = clampDay(y, m, startDay);
  const end = clampDay(y, m + 1, startDay);
  return { start: iso(start), end: iso(end), startDate: start, endDate: end };
}
export function periodStartDay() {
  return Number(getMeta('period_start_day', 1)) || 1;
}

// ---------- Accounts ----------
const BALANCE_SQL = `
  a.opening_balance + COALESCE((
    SELECT SUM(CASE
      WHEN t.type = 'income' AND t.account_id = a.id THEN t.amount
      WHEN t.type = 'expense' AND t.account_id = a.id THEN -t.amount
      WHEN t.type = 'adjustment' AND t.account_id = a.id THEN t.amount
      WHEN t.type = 'transfer' AND t.account_id = a.id THEN -(t.amount + t.fee)
      WHEN t.type = 'transfer' AND t.to_account_id = a.id THEN t.amount
      ELSE 0 END)
    FROM transactions t
    WHERE (t.account_id = a.id OR t.to_account_id = a.id) AND t.date <= ?
  ), 0)`;

export function listAccounts({ includeArchived = false, asOf = '9999-12-31' } = {}) {
  return all(
    `SELECT a.*, ${BALANCE_SQL} AS balance,
       (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id OR t.to_account_id = a.id) AS tx_count
     FROM accounts a
     ${includeArchived ? '' : 'WHERE a.archived = 0'}
     ORDER BY a.archived, a.sort_order, a.id`,
    [asOf]
  );
}
export function getAccount(id, asOf = '9999-12-31') {
  return get(`SELECT a.*, ${BALANCE_SQL} AS balance FROM accounts a WHERE a.id = ?`, [asOf, id]);
}
export function totalBalance() {
  return listAccounts()
    .filter((a) => a.include_in_total)
    .reduce((s, a) => s + a.balance, 0);
}
export function saveAccount(a) {
  const isCredit = a.type === 'credit';
  const day = (d) => (isCredit && Number(d) >= 1 && Number(d) <= 31 ? Number(d) : null);
  const limit = isCredit ? Number(a.credit_limit) || 0 : 0;
  if (limit < 0) throw new Error('Limit tidak boleh negatif.');
  // Shared limit: this card joins the parent card's limit; its own limit becomes a per-card cap.
  const parentId = isCredit && Number(a.limit_parent_id) ? Number(a.limit_parent_id) : null;
  if (parentId) {
    if (parentId === a.id) throw new Error('Kartu tidak bisa menjadi induk limitnya sendiri.');
    const p = get('SELECT type, limit_parent_id, credit_limit FROM accounts WHERE id = ?', [parentId]);
    if (!p || p.type !== 'credit') throw new Error('Kartu induk harus berjenis Kartu Kredit.');
    if (p.limit_parent_id) throw new Error('Kartu induk itu sendiri ikut limit gabungan kartu lain. Pilih kartu induknya.');
    if (a.id && scalar('SELECT COUNT(*) FROM accounts WHERE limit_parent_id = ?', [a.id])) {
      throw new Error('Kartu ini sudah menjadi induk limit gabungan untuk kartu lain.');
    }
    if (p.credit_limit > 0 && limit > p.credit_limit) {
      throw new Error(`Batas kartu ini tidak boleh lebih besar dari limit gabungan (Rp ${p.credit_limit.toLocaleString('id-ID')}).`);
    }
  }
  const credit = [limit, day(a.statement_day), day(a.due_day), parentId];
  return write(({ run, lastId }) => {
    if (a.id) {
      run(
        `UPDATE accounts SET name=?, type=?, opening_balance=?, color=?, icon=?, include_in_total=?, archived=?,
           credit_limit=?, statement_day=?, due_day=?, limit_parent_id=?, updated_at=datetime('now') WHERE id=?`,
        [a.name, a.type, a.opening_balance, a.color, a.icon, a.include_in_total ? 1 : 0, a.archived ? 1 : 0, ...credit, a.id]
      );
      return a.id;
    }
    const order = scalar('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM accounts');
    run(
      'INSERT INTO accounts (name, type, opening_balance, color, icon, include_in_total, sort_order, credit_limit, statement_day, due_day, limit_parent_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [a.name, a.type, a.opening_balance, a.color, a.icon, a.include_in_total ? 1 : 0, order, ...credit]
    );
    return lastId();
  });
}
export function deleteAccount(id) {
  const used = scalar('SELECT COUNT(*) FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
  if (used) throw new Error('Akun ini memiliki transaksi. Arsipkan saja.');
  if (scalar('SELECT COUNT(*) FROM recurring WHERE account_id = ? OR to_account_id = ?', [id, id])) {
    throw new Error('Akun ini dipakai transaksi rutin. Hapus transaksi rutinnya dulu.');
  }
  if (scalar('SELECT COUNT(*) FROM goals WHERE account_id = ?', [id])) {
    throw new Error('Akun ini terhubung ke target tabungan. Lepaskan dulu tautannya.');
  }
  return write(({ run }) => {
    run('UPDATE accounts SET limit_parent_id = NULL WHERE limit_parent_id = ?', [id]);
    run('DELETE FROM accounts WHERE id = ?', [id]);
  });
}
/** Record an adjustment so the account balance equals `actual`. */
export function adjustBalance(accountId, actual, note = 'Penyesuaian saldo') {
  const acc = getAccount(accountId);
  const diff = actual - acc.balance;
  if (diff === 0) return Promise.resolve(null);
  return saveTransaction({ type: 'adjustment', date: todayISO(), amount: diff, account_id: accountId, note });
}

// ---------- Categories ----------
export function listCategories(kind, { includeArchived = false } = {}) {
  return all(
    `SELECT c.*, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS tx_count
     FROM categories c
     WHERE c.kind = ? ${includeArchived ? '' : 'AND c.archived = 0'}
     ORDER BY c.sort_order, c.id`,
    [kind]
  );
}
/** Categories as a tree: [{...parent, children: [...] }] */
export function categoryTree(kind, opts) {
  const rows = listCategories(kind, opts);
  const parents = rows.filter((c) => !c.parent_id).map((c) => ({ ...c, children: [] }));
  const byId = Object.fromEntries(parents.map((p) => [p.id, p]));
  rows.filter((c) => c.parent_id).forEach((c) => byId[c.parent_id] && byId[c.parent_id].children.push(c));
  return parents;
}
export function getCategory(id) {
  return get('SELECT * FROM categories WHERE id = ?', [id]);
}
export function saveCategory(c) {
  return write(({ run, lastId }) => {
    if (c.id) {
      run('UPDATE categories SET name=?, parent_id=?, color=?, icon=?, archived=? WHERE id=?', [
        c.name, c.parent_id || null, c.color, c.icon, c.archived ? 1 : 0, c.id,
      ]);
      // Sub-categories follow their parent's archive state.
      // Sub-categories also share the parent's icon and color.
      if (!c.parent_id) {
        run('UPDATE categories SET archived=?, icon=?, color=? WHERE parent_id=?', [c.archived ? 1 : 0, c.icon, c.color, c.id]);
      }
      return c.id;
    }
    const order = scalar('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories WHERE kind = ? AND parent_id IS ?', [
      c.kind, c.parent_id || null,
    ]);
    run('INSERT INTO categories (name, kind, parent_id, color, icon, sort_order) VALUES (?,?,?,?,?,?)', [
      c.name, c.kind, c.parent_id || null, c.color, c.icon, order,
    ]);
    return lastId();
  });
}
export function deleteCategory(id) {
  const used = scalar(
    'SELECT COUNT(*) FROM transactions WHERE category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)',
    [id, id]
  );
  if (used) throw new Error('Kategori ini dipakai transaksi. Arsipkan saja.');
  if (scalar('SELECT COUNT(*) FROM recurring WHERE category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)', [id, id])) {
    throw new Error('Kategori ini dipakai transaksi rutin. Ubah transaksi rutinnya dulu.');
  }
  return write(({ run }) => {
    run('DELETE FROM budgets WHERE category_id = ?', [id]);
    run('DELETE FROM categories WHERE parent_id = ?', [id]);
    run('DELETE FROM categories WHERE id = ?', [id]);
  });
}

// ---------- Transactions ----------
const TX_SELECT = `
  SELECT t.*,
    a.name AS account_name, a.icon AS account_icon,
    ta.name AS to_account_name, ta.icon AS to_account_icon,
    c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
    p.name AS parent_category_name,
    (SELECT group_concat(g.name, char(31)) FROM transaction_tags x JOIN tags g ON g.id = x.tag_id WHERE x.transaction_id = t.id) AS tag_list,
    a.type AS account_type,
    (SELECT i.months FROM installments i WHERE i.transaction_id = t.id) AS inst_months,
    (SELECT i.first_month FROM installments i WHERE i.transaction_id = t.id) AS inst_first_month,
    (SELECT i.paid_off_date FROM installments i WHERE i.transaction_id = t.id) AS inst_paid_off
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN accounts ta ON ta.id = t.to_account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories p ON p.id = c.parent_id`;

/** Adds `tags` (array of names, sorted) from the tag_list column. */
const withTags = (t) => {
  if (!t) return t;
  t.tags = t.tag_list ? t.tag_list.split('\x1f').sort((a, b) => a.localeCompare(b, 'id')) : [];
  delete t.tag_list;
  return t;
};

export function listTransactions({ start, end, accountId, type, categoryId, tagId, search, limit } = {}) {
  const where = [];
  const params = [];
  if (start) { where.push('t.date >= ?'); params.push(start); }
  if (end) { where.push('t.date < ?'); params.push(end); }
  if (accountId) { where.push('(t.account_id = ? OR t.to_account_id = ?)'); params.push(accountId, accountId); }
  if (type) { where.push('t.type = ?'); params.push(type); }
  if (categoryId) { where.push('(t.category_id = ? OR c.parent_id = ?)'); params.push(categoryId, categoryId); }
  if (tagId) { where.push('t.id IN (SELECT transaction_id FROM transaction_tags WHERE tag_id = ?)'); params.push(tagId); }
  if (search) {
    where.push(`(t.note LIKE ? OR c.name LIKE ? OR p.name LIKE ? OR a.name LIKE ?
      OR t.id IN (SELECT x.transaction_id FROM transaction_tags x JOIN tags g ON g.id = x.tag_id WHERE g.name LIKE ?))`);
    const q = `%${search.replace(/^#/, '')}%`;
    params.push(q, q, q, q, q);
  }
  return all(
    `${TX_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY t.date DESC, t.id DESC ${limit ? 'LIMIT ' + Number(limit) : ''}`,
    params
  ).map(withTags);
}
export function getTransaction(id) {
  return withTags(get(`${TX_SELECT} WHERE t.id = ?`, [id]));
}

/** Trim, drop a leading #, collapse spaces. Commas are not allowed (they separate tags while typing). */
export function cleanTagName(name) {
  return String(name || '').replace(/[,\x1f]/g, ' ').trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, 30);
}
/** Replace a transaction's tags inside an open write(). Creates tags that don't exist yet. */
function setTags(run, get, txId, names) {
  run('DELETE FROM transaction_tags WHERE transaction_id = ?', [txId]);
  const seen = new Set();
  for (const raw of names) {
    const name = cleanTagName(raw);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    run('INSERT OR IGNORE INTO tags (name) VALUES (?)', [name]);
    const tag = get('SELECT id FROM tags WHERE name = ?', [name]);
    run('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)', [txId, tag.id]);
  }
}
export function saveTransaction(t) {
  validateTx(t);
  const vals = [
    t.type, t.date, t.amount, t.account_id,
    t.type === 'transfer' ? t.to_account_id : null,
    t.type === 'income' || t.type === 'expense' ? t.category_id : null,
    t.type === 'transfer' ? t.fee || 0 : 0,
    t.note || '',
  ];
  return write(({ run, lastId, get }) => {
    let id = t.id;
    if (id) {
      run(
        `UPDATE transactions SET type=?, date=?, amount=?, account_id=?, to_account_id=?, category_id=?, fee=?, note=?, updated_at=datetime('now') WHERE id=?`,
        [...vals, id]
      );
    } else {
      run('INSERT INTO transactions (type, date, amount, account_id, to_account_id, category_id, fee, note) VALUES (?,?,?,?,?,?,?,?)', vals);
      id = lastId();
    }
    // Tags are only touched when the caller passes them (the form does; adjustments don't).
    if (Array.isArray(t.tags)) setTags(run, get, id, t.type === 'adjustment' ? [] : t.tags);
    // Installments: only an expense on a credit card can carry one.
    const onCard = t.type === 'expense' && get('SELECT type FROM accounts WHERE id = ?', [t.account_id])?.type === 'credit';
    if (!onCard || t.installment === null) {
      run('DELETE FROM installments WHERE transaction_id = ?', [id]);
    } else if (t.installment) {
      const { months, first_month } = t.installment;
      run(
        `INSERT INTO installments (transaction_id, months, first_month) VALUES (?, ?, ?)
         ON CONFLICT(transaction_id) DO UPDATE SET months = excluded.months, first_month = excluded.first_month`,
        [id, months, first_month]
      );
    }
    return id;
  });
}
function validateTx(t) {
  if (!t.date) throw new Error('Tanggal wajib diisi.');
  if (!t.account_id) throw new Error('Pilih akun.');
  if (t.type === 'adjustment') {
    if (!t.amount) throw new Error('Jumlah wajib diisi.');
    return;
  }
  if (!(t.amount > 0)) throw new Error('Jumlah harus lebih dari 0.');
  if (t.type === 'transfer') {
    if (!t.to_account_id) throw new Error('Pilih akun tujuan.');
    if (t.to_account_id === t.account_id) throw new Error('Akun asal dan tujuan harus berbeda.');
    if (t.fee < 0) throw new Error('Biaya tidak boleh negatif.');
  } else if (!t.category_id) {
    throw new Error('Pilih kategori.');
  }
  if (t.installment) {
    const m = Number(t.installment.months);
    if (!(m >= 2 && m <= 60)) throw new Error('Tenor cicilan 2–60 bulan.');
    if (!/^\d{4}-\d{2}$/.test(t.installment.first_month || '')) throw new Error('Pilih bulan cicilan pertama.');
    if (t.amount < m) throw new Error('Jumlah terlalu kecil untuk dicicil.');
  }
}
export function deleteTransaction(id) {
  return write(({ run }) => {
    run('DELETE FROM transaction_tags WHERE transaction_id = ?', [id]);
    run('DELETE FROM installments WHERE transaction_id = ?', [id]);
    run('DELETE FROM transactions WHERE id = ?', [id]);
  });
}

// ---------- Summaries ----------
/** Income/expense totals in [start, end). Transfer fees count as expense; adjustments are excluded. */
export function summary(start, end) {
  const r = get(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0) AS income,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount WHEN type = 'transfer' THEN fee END), 0) AS expense,
       COUNT(CASE WHEN type IN ('income','expense') THEN 1 END) AS count
     FROM transactions WHERE date >= ? AND date < ?`,
    [start, end]
  );
  return { ...r, net: r.income - r.expense };
}
/** Spending per top-level category in [start, end), largest first. */
export function expenseByCategory(start, end) {
  const rows = all(
    `SELECT COALESCE(p.id, c.id) AS id, COALESCE(p.name, c.name) AS name,
            COALESCE(p.icon, c.icon) AS icon, COALESCE(p.color, c.color) AS color,
            SUM(t.amount) AS total
     FROM transactions t
     JOIN categories c ON c.id = t.category_id
     LEFT JOIN categories p ON p.id = c.parent_id
     WHERE t.type = 'expense' AND t.date >= ? AND t.date < ?
     GROUP BY 1 ORDER BY total DESC`,
    [start, end]
  );
  const fees = scalar("SELECT COALESCE(SUM(fee), 0) FROM transactions WHERE type = 'transfer' AND date >= ? AND date < ?", [start, end]);
  if (fees) rows.push({ id: 0, name: 'Biaya transfer', icon: '🔁', color: '#868e96', total: fees });
  return rows.sort((a, b) => b.total - a.total);
}
export function transactionCount() {
  return scalar('SELECT COUNT(*) FROM transactions');
}
