# Keuangan – Personal Finance (PWA)

A personal finance tracker that runs fully offline in the browser and installs like an app on Android.
It is built with HTML, vanilla JS and SQLite (sql.js / WebAssembly).

**Data stays on the device.** The database lives in the browser's IndexedDB. GitHub Pages only hosts the program files, and nothing is ever uploaded.

## Features

### Stage 1

- **Accounts**: Cash, Bank, E-Wallet, Credit Card, Investment, Other. Opening balance, icon, color, include/exclude from total, archive. **Adjust balance** to match the real balance.
- **Categories**: two levels (category → sub-category) for income and expense, with defaults included. Archive or delete unused ones.
- **Transactions**: Expense, Income, Transfer between accounts (with optional fee, counted as expense), and Adjustment.
- **Dashboard**: total balance (can be hidden), this period's income/expense/net, daily average and projection, comparison with the same point last period, account cards, top spending categories, recent transactions, and a backup reminder.
- **History**: browse by period, filter by type/account, search.
- **Settings**: period start day (e.g. payday = 25), backup reminder interval, delete all data.
- **Backup & Restore**: downloads a `.sqlite` file to Downloads. Restore checks the file before replacing the data.
- **PWA**: installable and works offline. When a new version is published, the app shows a "Reload" prompt.

### Stage 2

- **Budgets**: a limit per top-level expense category (sub-categories count towards it), plus an optional overall "All spending" budget. They repeat every period, and you can carry unused amounts over to the next period. Meters show used / left / per-day allowance and turn amber at 80% and red when over. The top 4 appear on the dashboard.
- **Recurring transactions**: income, expense or transfer, every N days/weeks/months/years, with an optional end date. Monthly items keep their day (the 31st falls on the last day of shorter months). **Auto** items are recorded when you open the app. Others appear in the dashboard's **Upcoming (7 days)** card to confirm (amount editable) or skip.
- **Reports** (bottom tab):
  - Cash flow: income vs expense per period, averages, savings rate
  - Spending by category: share and change vs the previous equal-length range, with drill-down to sub-categories; also an income breakdown
  - Category trend: one category over 3/6/12 periods with an average line
  - Budget vs actual for any past period
  - Account statement: opening, money in/out, closing, running balance
  - Net worth: end-of-period total, assets and debts
  - Every chart has a "Show table" view with the exact values.
- **Export CSV**: a range or all transactions, comma or semicolon separator, with a UTF-8 BOM for Excel. Expenses are negative.

## Run locally

```powershell
node tools/serve.js 5173
```

Then open http://localhost:5173.

## Publish to GitHub Pages

1. Create a new GitHub repository, e.g. `keuangan`. It can be public, because it contains only code and no data.
2. Push this folder to the `main` branch.
3. On GitHub, go to **Settings → Pages → Build and deployment**, set **Source: Deploy from a branch**, choose **Branch: main / (root)**, and click **Save**.
4. After about a minute the app is at `https://<username>.github.io/keuangan/`.

### Install on Android

1. Open the URL in **Chrome**.
2. Tap menu **⋮ → Install app** (or **Add to Home screen**).
3. Open it from the home screen icon. After the first load it works without internet.

### Important

- **Do not rename the repository or change the URL.** The data is tied to the address. If you must change it, back up first and restore at the new address.
- Clearing Chrome's site data or uninstalling Chrome deletes the data. **Back up regularly.**
- Changing phones: back up on the old phone, then restore on the new one.

## Releasing an update

After changing any file, bump `CACHE` in `sw.js` and `APP_VERSION` in `js/config.js`, then push.
Installed apps show *"A new version is ready → Reload"*.
If you add a new file, also add it to the `FILES` list in `sw.js`.

Database schema changes go in `MIGRATIONS` in `js/db.js` as a **new entry**. Never edit an old one, so existing data and old backups upgrade automatically.

## Structure

```
index.html              App shell
manifest.webmanifest    PWA manifest
sw.js                   Service worker (offline cache)
css/app.css             Styles (light & dark)
js/app.js               Router & startup
js/db.js                SQLite + IndexedDB, schema, migrations, backup/restore
js/repo.js              Data access & summaries
js/ui.js                Formatting, sheets, dialogs, toasts
js/plan.js              Budgets & recurring schedules
js/reports.js           Report queries
js/charts.js            SVG column/line charts with tooltips + table view
js/views/*.js           Pages (home, transactions, accounts, categories, budgets, recurring, reports, more) and the transaction form
js/vendor/              sql.js 1.17.0 (MIT)
tools/                  Local server and icon generator (not needed on the phone)
```

## Roadmap

- **Stage 3**: debts/receivables, savings goals, PIN lock.
