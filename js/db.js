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
];

function schemaVersion(d) {
  return d.exec('PRAGMA user_version')[0].values[0][0];
}

function migrate(d) {
  let v = schemaVersion(d);
  if (v > MIGRATIONS.length) {
    throw new Error('This data was created by a newer version of the app. Please update the app first.');
  }
  const fresh = v === 0;
  while (v < MIGRATIONS.length) {
    d.exec('BEGIN');
    try {
      d.exec(MIGRATIONS[v]);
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
const DEFAULT_EXPENSE = [
  ['Food & Drink', '🍽️', '#e8590c', ['Groceries', 'Restaurants', 'Coffee & Snacks']],
  ['Transportation', '🚗', '#1c7ed6', ['Fuel', 'Parking & Toll', 'Public Transport', 'Ride-hailing', 'Vehicle Service']],
  ['Housing', '🏠', '#7048e8', ['Rent / Mortgage', 'Electricity', 'Water', 'Internet', 'Home Maintenance']],
  ['Bills & Subscriptions', '🧾', '#0c8599', ['Phone & Data', 'Streaming', 'Insurance']],
  ['Shopping', '🛍️', '#d6336c', ['Clothing', 'Electronics', 'Household Items']],
  ['Health', '💊', '#2f9e44', ['Doctor', 'Medicine', 'Fitness']],
  ['Education', '📚', '#5c940d', ['Tuition', 'Books & Courses']],
  ['Entertainment', '🎬', '#ae3ec9', ['Movies & Events', 'Hobbies', 'Travel']],
  ['Family & Social', '🎁', '#f08c00', ['Gifts', 'Donation & Zakat', 'Family Support']],
  ['Personal Care', '💇', '#e64980', []],
  ['Fees & Charges', '🏦', '#868e96', ['Bank Fees', 'Admin Fees', 'Taxes']],
  ['Other Expense', '📦', '#495057', []],
];
const DEFAULT_INCOME = [
  ['Salary', '💼', '#2f9e44', []],
  ['Bonus', '🎉', '#37b24d', []],
  ['Business', '🏪', '#1971c2', []],
  ['Investment Returns', '📈', '#0ca678', []],
  ['Gifts Received', '🎁', '#f08c00', []],
  ['Refunds', '↩️', '#4263eb', []],
  ['Other Income', '💰', '#495057', []],
];

function seed(d) {
  d.exec('BEGIN');
  const ins = d.prepare('INSERT INTO categories (name, kind, parent_id, color, icon, sort_order) VALUES (?,?,?,?,?,?)');
  const add = (list, kind) => {
    list.forEach(([name, icon, color, subs], i) => {
      ins.run([name, kind, null, color, icon, i]);
      const pid = d.exec('SELECT last_insert_rowid()')[0].values[0][0];
      subs.forEach((s, j) => ins.run([s, kind, pid, color, icon, j]));
    });
  };
  add(DEFAULT_EXPENSE, 'expense');
  add(DEFAULT_INCOME, 'income');
  ins.free();
  d.run("INSERT INTO accounts (name, type, color, icon) VALUES ('Cash', 'cash', '#2f9e44', '💵')");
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
  if (header !== 'SQLite format 3') throw new Error('This file is not a SQLite backup.');
  let candidate;
  try {
    candidate = new SQL.Database(u8);
    const appId = candidate.exec("SELECT value FROM meta WHERE key = 'app_id'");
    if (!appId.length || appId[0].values[0][0] !== APP_ID) throw new Error();
  } catch {
    candidate && candidate.close();
    throw new Error('This file is not a backup from this app.');
  }
  try {
    candidate.exec('PRAGMA foreign_keys = ON');
    const ok = candidate.exec('PRAGMA integrity_check')[0].values[0][0];
    if (ok !== 'ok') throw new Error('The backup file is damaged.');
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
