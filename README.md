# Nalla Neram — MySQL edition (shared hosting / Hostinger)

Lottery-results website for **Nalla Neram / KL Nalla Neram**
("Your daily number, right on time."). Same site, same design, same
admin as standalone v4 — but the database is now **MySQL** instead of a
local SQLite file, so it can run on shared hosting (Hostinger) and the
data **survives server restarts and redeploys**.

**Deploying to Hostinger? Follow `DEPLOY-HOSTINGER-MYSQL.md` step by step.**

## What changed vs v4 (and what did not)

Changed:
- Database: SQLite file → MySQL (Drizzle `mysql-core` schema +
  `mysql2` connection pool, limit 5, from `DB_*` environment variables).
- Tables are created from the single `schema.sql` file — automatically
  on first server boot, or by importing it in phpMyAdmin. Either works.
- No more `drizzle/` migration folder, no `@libsql/client`.

Not changed:
- Design, theme, logo, navbar, homepage order, admin screens.
- Six results per day (client update, 29 Dec 2026). The Nalla Neram daily chart displays the same six-digit timing values as the Nalla Neram result chart; it reads from the shared result-chart data. Kerala yearly chart stays one number per date. Result timings: only **11:00 AM / 1:10 PM / 2:10 PM / 5:10 PM / 6:10 PM / 8:10 PM** site-wide.
- Dummy numbers still auto-load **once** on a fresh database, carry
  **no public label**, are marked "Dummy" in Admin only, and can be
  hidden/deleted in Admin → Dashboard. They never re-seed after deletion.
- Timed publishing is still publish-on-read: a scheduled number becomes
  visible on the first visit after its publish time (no cron needed,
  but the app must be running / start on visit — see deploy guide).
- Uploaded PDFs still live as files in `data/blobs/` (back that folder up).

## Run it locally (Windows)

You need **Node.js 20+** (https://nodejs.org, LTS) **and a local MySQL**
— for example XAMPP (start MySQL in the XAMPP control panel) or MariaDB.
This version will not start without a MySQL database; that is expected.

1. Unzip `nalla-neram-mysql.zip`. You get one folder,
   `nalla-neram-mysql\` — open **that** folder (the one containing
   `package.json`).
2. In phpMyAdmin (XAMPP: http://localhost/phpmyadmin) create a database,
   e.g. `nalla_neram`. You do not need to create tables.
3. Double-click **`START.bat`**. First time, it creates a `.env` file and
   asks you to fill it: open `.env` in Notepad and set
   `DB_USER`, `DB_PASSWORD`, `DB_NAME` (XAMPP default user is `root`
   with an empty password), save, then double-click `START.bat` again.
4. Browser opens **http://127.0.0.1:5173**. Keep the window open;
   `Ctrl+C` stops it.

Or manually in PowerShell, in the folder containing `package.json`:

```powershell
copy .env.example .env   # then edit .env with your MySQL details
npm install
npm run dev
```

`npm run dev` starts the website (5173) + API server (3001).
If you see a MySQL connection error, check MySQL is running and the
`DB_` values in `.env` are correct.

## First-time admin + dummy data

1. Open the site, click **Admin**.
2. Create the first admin account (username, email, display name,
   password 8+ characters, recovery phrase). No demo password.
3. Keep the recovery phrase private — it resets the password.

A fresh database auto-loads **dummy numbers once** (roller, guessing,
daily/year charts, past results) so layouts can be checked. Dummy is
marked **"Dummy" in Admin only**, no public label. **Before real
results / client handover, hide or delete all dummy data in
Admin → Dashboard.** Deleted dummy never re-seeds; real data is
never overwritten.

## Production (any server)

```powershell
npm install --include=dev
npm run build
npm start
```

Open **http://127.0.0.1:3001** (single port: site + API + PDFs).
Environment variables: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`,
`DB_NAME`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (see `.env.example`);
optional `PORT`, `HOST`, `DB_POOL_LIMIT`, `DATA_DIR`. Start file for hosting panels:
**`dist-server/index.js`**.

## Data / backup

- **MySQL database** — everything (results, charts, settings, admin,
  sessions). Back it up in phpMyAdmin → Export, or hPanel backups.
- **`data/blobs/`** — uploaded result PDFs. Back up this folder too.

## Layout

```
client/            React + TypeScript (Vite) — unchanged from v4
server/src/
  actions.ts       All server actions (MySQL adaptations noted at top)
  schema.ts        Drizzle MySQL schema
  index.ts         Express: /actions, /blobs, static site, MySQL pool,
                   auto-creates tables from schema.sql on boot
  sdk.ts           defineAction / Ctx types
schema.sql         Single idempotent MySQL schema (phpMyAdmin import
                   OR auto-run on first boot)
.env.example       DB_* settings template (copy to .env locally)
START.bat          Windows double-click start (local MySQL required)
DEPLOY-HOSTINGER-MYSQL.md   Plain-English Hostinger deploy guide
```

Notes: fonts load from Google Fonts (first load needs internet).
Type-check anytime: `npm run typecheck`.
If a port is in use, close the other copy / old terminal and retry.
