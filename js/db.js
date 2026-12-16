// Database layer: SQLite (sql.js / WASM) kept in memory, persisted to IndexedDB.
// Nothing here talks to the network — data never leaves the device.

const IDB_NAME = 'keuangan';
const IDB_STORE = 'files';
const IDB_KEY = 'main.sqlite';
const APP_ID = 'keuangan-app';

let SQL = null;   // sql.js module
let db = null;    // current Database
let saveChain = Promise.resolve();

// ---------- IndexedDB (raw file storage) ----------
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const r = d.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
}
async function idbPut(key, value) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- Schema & migrations ----------
// Amounts are stored as INTEGER rupiah (IDR has no decimals in practice).
const MIGRATIONS = [
  // v1
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('cash','bank','ewallet','credit','investment','other')),
    opening_balance INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#2a78d6',
    icon TEXT NOT NULL DEFAULT '💵',
    include_in_total INTEGER NOT NULL DEFAULT 1,
    archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
    parent_id INTEGER REFERENCES categories(id),
    color TEXT NOT NULL DEFAULT '#6b7280',
    icon TEXT NOT NULL DEFAULT '🏷️',
    archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  -- type: income | expense | transfer | adjustment
  -- amount > 0 for income/expense/transfer; signed for adjustment.
  -- transfer: money leaves account_id, arrives at to_account_id; fee is charged to account_id.
  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('income','expense','transfer','adjustment')),
    date TEXT NOT NULL,
    amount INTEGER NOT NULL,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    to_account_id INTEGER REFERENCES accounts(id),
    category_id INTEGER REFERENCES categories(id),
    fee INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_tx_date ON transactions(date);
  CREATE INDEX idx_tx_account ON transactions(account_id);
  CREATE INDEX idx_tx_to_account ON transactions(to_account_id);
  CREATE INDEX idx_tx_category ON transactions(category_id);
  `,
  // v2: budgets + recurring transactions
  `
  -- category_id NULL = overall budget (all spending). Otherwise a top-level expense category
  -- (its sub-categories count towards it). Same amount every period.
  -- rollover = add last period's unused amount to this period.
  CREATE TABLE budgets (
    id INTEGER PRIMARY KEY,
    category_id INTEGER UNIQUE REFERENCES categories(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    rollover INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- next_date = date of the next occurrence not yet recorded.
  -- auto_post = 1: recorded automatically when due; 0: shown as "due" for you to confirm.
  CREATE TABLE recurring (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('income','expense','transfer')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    to_account_id INTEGER REFERENCES accounts(id),
    category_id INTEGER REFERENCES categories(id),
    fee INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
    every INTEGER NOT NULL DEFAULT 1 CHECK (every >= 1),
    start_date TEXT NOT NULL,
    end_date TEXT,
    next_date TEXT,
    auto_post INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  ALTER TABLE transactions ADD COLUMN recurring_id INTEGER REFERENCES recurring(id);
  CREATE INDEX idx_tx_recurring ON transactions(recurring_id);
  `,
  // v3: savings goals
  `
  -- account_id set: progress = that account's balance (e.g. a dedicated savings account).
  -- account_id NULL: progress = sum of goal_entries (money you set aside, tracked by hand).
  CREATE TABLE goals (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '🎯',
    color TEXT NOT NULL DEFAULT '#257de0',
    target INTEGER NOT NULL CHECK (target > 0),
    target_date TEXT,
    account_id INTEGER REFERENCES accounts(id),
    archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE goal_entries (
    id INTEGER PRIMARY KEY,
    goal_id INTEGER NOT NULL REFERENCES goals(id),
    date TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount <> 0),
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_goal_entries_goal ON goal_entries(goal_id);
  `,
  // v4: Indonesian names for the untouched default categories and account
  () => renameDefaultsSQL(),
  // v5: tags (many per transaction)
  `
  CREATE TABLE tags (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE transaction_tags (
    transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (transaction_id, tag_id)
  );
  CREATE INDEX idx_transaction_tags_tag ON transaction_tags(tag_id);
  `,
  // v6: credit cards — limit, statement & due day, installment plans
  `
  ALTER TABLE accounts ADD COLUMN credit_limit INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN statement_day INTEGER;
  ALTER TABLE accounts ADD COLUMN due_day INTEGER;
  -- An expense on a credit card converted to installments. The expense itself stays
  -- the full amount (counted when bought); this only spreads what gets billed.
  -- first_month = 'YYYY-MM' of the statement that carries installment 1.
  -- paid_off_date set = the rest was billed at once (early payoff).
  CREATE TABLE installments (
    id INTEGER PRIMARY KEY,
    transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
    months INTEGER NOT NULL CHECK (months BETWEEN 2 AND 60),
    first_month TEXT NOT NULL,
    paid_off_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // v7: shared credit limit. A card with limit_parent_id uses the parent card's credit_limit as
  // the group limit; its own credit_limit then becomes an optional per-card cap inside that group.
  `
  ALTER TABLE accounts ADD COLUMN limit_parent_id INTEGER REFERENCES accounts(id);
  `,
];

function schemaVersion(d) {
  return d.exec('PRAGMA user_version')[0].values[0][0];
}

function migrate(d) {
  let v = schemaVersion(d);
  if (v > MIGRATIONS.length) {
    throw new Error('Data ini dibuat oleh versi aplikasi yang lebih baru. Perbarui aplikasi terlebih dahulu.');
  }
  const fresh = v === 0;
  while (v < MIGRATIONS.length) {
    d.exec('BEGIN');
    try {
      const m = MIGRATIONS[v];
      d.exec(typeof m === 'function' ? m() : m);
      v++;
      d.exec(`PRAGMA user_version = ${v}`);
      d.exec('COMMIT');
    } catch (e) {
      d.exec('ROLLBACK');
      throw e;
    }
  }
  if (fresh) seed(d);
}

// ---------- Default data ----------
// Default names, [English (pre-1.3), Indonesian]. The v4 migration renames
// rows that still carry the English name; fresh databases get Indonesian.
const N = (en, id) => ({ en, id });
const DEFAULT_EXPENSE = [
  [N('Food & Drink', 'Makan & Minum'), '🍽️', '#e8590c', [N('Groceries', 'Belanja Dapur'), N('Restaurants', 'Restoran'), N('Coffee & Snacks', 'Kopi & Camilan')]],
  [N('Transportation', 'Transportasi'), '🚗', '#1c7ed6', [N('Fuel', 'Bensin'), N('Parking & Toll', 'Parkir & Tol'), N('Public Transport', 'Transportasi Umum'), N('Ride-hailing', 'Ojek / Taksi Online'), N('Vehicle Service', 'Servis Kendaraan')]],
  [N('Housing', 'Tempat Tinggal'), '🏠', '#7048e8', [N('Rent / Mortgage', 'Sewa / KPR'), N('Electricity', 'Listrik'), N('Water', 'Air'), N('Internet', 'Internet'), N('Home Maintenance', 'Perawatan Rumah')]],
  [N('Bills & Subscriptions', 'Tagihan & Langganan'), '🧾', '#0c8599', [N('Phone & Data', 'Pulsa & Paket Data'), N('Streaming', 'Streaming'), N('Insurance', 'Asuransi')]],
  [N('Shopping', 'Belanja'), '🛍️', '#d6336c', [N('Clothing', 'Pakaian'), N('Electronics', 'Elektronik'), N('Household Items', 'Perlengkapan Rumah')]],
  [N('Health', 'Kesehatan'), '💊', '#2f9e44', [N('Doctor', 'Dokter'), N('Medicine', 'Obat'), N('Fitness', 'Olahraga')]],
  [N('Education', 'Pendidikan'), '📚', '#5c940d', [N('Tuition', 'Biaya Sekolah'), N('Books & Courses', 'Buku & Kursus')]],
  [N('Entertainment', 'Hiburan'), '🎬', '#ae3ec9', [N('Movies & Events', 'Film & Acara'), N('Hobbies', 'Hobi'), N('Travel', 'Liburan')]],
  [N('Family & Social', 'Keluarga & Sosial'), '🎁', '#f08c00', [N('Gifts', 'Hadiah'), N('Donation & Zakat', 'Donasi & Zakat'), N('Family Support', 'Bantuan Keluarga')]],
  [N('Personal Care', 'Perawatan Diri'), '💇', '#e64980', []],
  [N('Fees & Charges', 'Biaya & Potongan'), '🏦', '#868e96', [N('Bank Fees', 'Biaya Bank'), N('Admin Fees', 'Biaya Admin'), N('Taxes', 'Pajak')]],
  [N('Other Expense', 'Pengeluaran Lain'), '📦', '#495057', []],
];
const DEFAULT_INCOME = [
  [N('Salary', 'Gaji'), '💼', '#2f9e44', []],
  [N('Bonus', 'Bonus'), '🎉', '#37b24d', []],
  [N('Business', 'Usaha'), '🏪', '#1971c2', []],
  [N('Investment Returns', 'Hasil Investasi'), '📈', '#0ca678', []],
  [N('Gifts Received', 'Hadiah Diterima'), '🎁', '#f08c00', []],
  [N('Refunds', 'Pengembalian Dana'), '↩️', '#4263eb', []],
  [N('Other Income', 'Pemasukan Lain'), '💰', '#495057', []],
];

function renameDefaultsSQL() {
  const q = (t) => "'" + t.replace(/'/g, "''") + "'";
  const out = [];
  for (const [list, kind] of [[DEFAULT_EXPENSE, 'expense'], [DEFAULT_INCOME, 'income']]) {
    for (const [p, , , subs] of list) {
      if (p.en !== p.id) out.push(`UPDATE categories SET name = ${q(p.id)} WHERE kind = '${kind}' AND parent_id IS NULL AND name = ${q(p.en)};`);
      for (const c of subs) {
        if (c.en === c.id) continue;
        out.push(`UPDATE categories SET name = ${q(c.id)} WHERE kind = '${kind}' AND name = ${q(c.en)}
          AND parent_id IN (SELECT id FROM categories WHERE parent_id IS NULL AND name IN (${q(p.en)}, ${q(p.id)}));`);
      }
    }
  }
  out.push("UPDATE accounts SET name = 'Tunai' WHERE name = 'Cash' AND type = 'cash';");
  return out.join('\n');
}

function seed(d) {
  d.exec('BEGIN');
  const ins = d.prepare('INSERT INTO categories (name, kind, parent_id, color, icon, sort_order) VALUES (?,?,?,?,?,?)');
  const add = (list, kind) => {
    list.forEach(([name, icon, color, subs], i) => {
      ins.run([name.id, kind, null, color, icon, i]);
      const pid = d.exec('SELECT last_insert_rowid()')[0].values[0][0];
      subs.forEach((s, j) => ins.run([s.id, kind, pid, color, icon, j]));
    });
  };
  add(DEFAULT_EXPENSE, 'expense');
  add(DEFAULT_INCOME, 'income');
  ins.free();
  d.run("INSERT INTO accounts (name, type, color, icon) VALUES ('Tunai', 'cash', '#2f9e44', '💵')");
  d.run('INSERT INTO meta (key, value) VALUES (?, ?)', ['app_id', APP_ID]);
  d.run('INSERT INTO meta (key, value) VALUES (?, ?)', ['created_at', new Date().toISOString()]);
  d.exec('COMMIT');
}

// ---------- Public API ----------
export async function openDatabase() {
  SQL = await window.initSqlJs({ locateFile: (f) => `js/vendor/${f}` });
  const bytes = await idbGet(IDB_KEY);
  db = bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON');
  const before = schemaVersion(db);
  migrate(db);
  if (!bytes || schemaVersion(db) !== before) await save();
  return db;
}

/** Persist the whole DB file to IndexedDB. Writes are serialized. */
export function save() {
  const data = db.export();
  // export() can reset PRAGMAs on the connection; re-apply.
  db.exec('PRAGMA foreign_keys = ON');
  saveChain = saveChain.then(() => idbPut(IDB_KEY, data));
  return saveChain;
}

/** Run a SELECT and return rows as objects. */
export function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}
export function get(sql, params = []) {
  return all(sql, params)[0] || null;
}
export function scalar(sql, params = []) {
  const r = get(sql, params);
  return r ? Object.values(r)[0] : null;
}

/** Run one or more write statements atomically, then persist. */
export async function write(fn) {
  db.exec('BEGIN');
  let result;
  try {
    result = fn({
      run: (sql, params = []) => db.run(sql, params),
      lastId: () => db.exec('SELECT last_insert_rowid()')[0].values[0][0],
      get, all, scalar,
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  await save();
  return result;
}

export function getMeta(key, fallback = null) {
  const v = scalar('SELECT value FROM meta WHERE key = ?', [key]);
  return v === null ? fallback : v;
}
export async function setMeta(key, value) {
  db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, String(value)]);
  await save();
}

/** Raw SQLite file bytes for backup. */
export function exportBytes() {
  const data = db.export();
  db.exec('PRAGMA foreign_keys = ON');
  return data;
}

/** Validate and replace the current DB with a backup file. */
export async function importBytes(bytes) {
  const u8 = new Uint8Array(bytes);
  const header = new TextDecoder().decode(u8.slice(0, 15));
  if (header !== 'SQLite format 3') throw new Error('File ini bukan file cadangan SQLite.');
  let candidate;
  try {
    candidate = new SQL.Database(u8);
    const appId = candidate.exec("SELECT value FROM meta WHERE key = 'app_id'");
    if (!appId.length || appId[0].values[0][0] !== APP_ID) throw new Error();
  } catch {
    candidate && candidate.close();
    throw new Error('File ini bukan cadangan dari aplikasi ini.');
  }
  try {
    candidate.exec('PRAGMA foreign_keys = ON');
    const ok = candidate.exec('PRAGMA integrity_check')[0].values[0][0];
    if (ok !== 'ok') throw new Error('File cadangan rusak.');
    migrate(candidate); // upgrade older backups; throws on newer ones
  } catch (e) {
    candidate.close();
    throw e;
  }
  db.close();
  db = candidate;
  await save();
}

export function dbSize() {
  return scalar('SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()');
}

/** Wipe everything and start with fresh default data. */
export async function resetDatabase() {
  db.close();
  db = new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  await save();
}
