# Deploy Nalla Neram on Hostinger (shared hosting + MySQL)

Plain-English steps for the **Hostinger Unlimited** plan with the free
**klnallaneram.com** domain (the cart you saw: ₹5,366.64 for 12 months).
Everything — domain, hosting, MySQL database, Node.js app — stays in the
one Hostinger account.

Why this version works on shared hosting: the data now lives in
**MySQL**, not in a file inside the app. If Hostinger restarts the Node
process or you redeploy the code, your results, charts, settings and
admin account are still there, because they are in the database.

> Honest limits, read once:
> - Shared hosting can still restart/stop the Node process (memory
>   limits, idle timeout, host maintenance). With MySQL your **data**
>   survives that; the site may just be slow on the first visit after a
>   restart while the app starts again.
> - Timed publishing (11:00 AM / 1:10 PM / 2:10 PM / 5:10 PM / 6:10 PM / 8:10 PM) is
>   **publish-on-read**: a scheduled number appears on the first visit
>   after its publish time. There is no background timer, so if nobody
>   visits and the app is stopped, nothing "publishes" until the next
>   visit starts the app — then it shows correctly. This is the same
>   behaviour as the v4 site.
> - Uploaded result PDFs are files in `data/blobs/` inside the app
>   folder. Keep a backup of that folder before redeploying.
> - Expected traffic ~2,000 visitors/day is fine for this setup, but
>   shared hosting is shared: if the site grows a lot, a VPS is the
>   next step. The database can be exported and moved as-is.

> Update 30 Dec 2026: daily chart AND yearly chart both hold all six
> timing results per date (Kerala yearly chart: one per date). Admin
> login uses username/email and password. Existing databases upgrade
> automatically on first boot (new columns/tables added, dummy yearly
> numbers topped up to six timings; real data untouched).

---

## Step 1 — Buy the plan and claim the free domain

1. Buy **Hostinger Unlimited** (12 months) and claim the free domain
   **klnallaneram.com** during checkout / in hPanel → Domains.
2. Wait until the hosting account and domain show as active in hPanel.

## Step 2 — Create the MySQL database and user

1. In hPanel, open **Databases → MySQL Databases**.
2. Create a new database, e.g. name `nalla` — Hostinger adds a prefix,
   so the full name will look like `u123456789_nalla`. Note the
   **full** database name exactly as shown.
3. Create a database user with a strong password (or use the user
   Hostinger creates with the database). Note the **full username**
   (also prefixed, e.g. `u123456789_nalla`) and the password.
4. Make sure the user is assigned to the database with all privileges
   (Hostinger does this automatically when created together).

Keep these three values ready: database name, username, password.
Host is `localhost`, port is `3306` on Hostinger shared hosting.

## Step 3 — (Optional) Import the tables in phpMyAdmin

You can skip this step: the app creates the tables itself on first
start. Do it only if you want to see the tables before starting.

1. hPanel → **Databases → phpMyAdmin**, open your new database.
2. Click **Import**, choose `schema.sql` from the unzipped
   `nalla-neram-mysql` folder, and run it.
3. You should see 10 tables (admins, sessions, results,
   guessing_numbers, daily_chart_entries, kerala_lottery_results,
   year_chart_entries, roller_results, settings, activity_log).
   Importing again is safe — it never drops or changes existing data.

## Step 4 — Create the Node.js app and upload the code

1. hPanel → **Websites → klnallaneram.com → Node.js** (on some plans:
   **Advanced → Node.js**). Create a new Node.js application:
   - **Node.js version:** 20 or newer (pick the newest 20/22 offered).
   - **Application root:** the folder for this site (default is fine,
     e.g. `domains/klnallaneram.com/public_html` or the folder hPanel
     suggests for the Node app).
   - **Application URL:** `klnallaneram.com`.
   - **Application startup file:** `dist-server/index.js`
     (you will create this file in Step 6 by building; set the name now).
2. Upload the code: in hPanel → **File Manager**, open the application
   root folder, upload **`nalla-neram-mysql.zip`**, then extract it.
   Move the **contents** of the extracted `nalla-neram-mysql` folder
   into the application root, so `package.json`, `schema.sql`,
   `client/`, `server/` sit directly in the application root.
   (Do not upload `node_modules` — there is none in the zip, on purpose.)
3. Do **not** create a `.env` file on the server. Use environment
   variables in the next step instead, so the password is not sitting
   in a file in the web folder.

## Step 5 — Set the environment variables

In the Node.js app settings in hPanel, add these environment variables
(exact names, values from Step 2):

| Name                | Value                                                     |
|---------------------|-----------------------------------------------------------|
| `DB_HOST`           | `localhost`                                               |
| `DB_PORT`           | `3306`                                                    |
| `DB_USER`           | full database username, e.g. `u123456789_nalla`           |
| `DB_PASSWORD`       | the database user password                                |
| `DB_NAME`           | full database name, e.g. `u123456789_nalla`               |
| `RESEND_API_KEY`    | a Resend sending key                                      |
| `RESEND_FROM_EMAIL` | sender address on a domain verified in Resend             |

Admin sign in sends a one time code to the email saved for the admin
account. The Gmail address entered on the login screen must match it.
Configure both Resend values above before using email verification.

Do not set `PORT` — Hostinger provides it. Do not set `HOST`.

## Step 6 — Install and build

Use the Node.js app page's **Run NPM Install** button if shown, or open
the hPanel **Terminal** (SSH) in the application root and run:

```bash
npm install --include=dev
npm run build
```

`--include=dev` matters: the build tools (Vite, esbuild) are
devDependencies, and hosting panels often install production-only.
The build creates `dist/client/` (the website) and
`dist-server/index.js` (the start file from Step 4).

## Step 7 — Start / restart the app and check

1. In the Node.js app page, click **Restart** (or Start).
2. Open **https://klnallaneram.com** — the homepage should load with
   the roller (11:00 AM / 1:10 PM / 2:10 PM / 5:10 PM / 6:10 PM / 8:10 PM), guessing numbers and
   charts. On a fresh database, dummy numbers load once automatically
   (marked "Dummy" in Admin only, no public label).
3. If it does not load, check the app's log/error output in hPanel:
   - `Missing MySQL settings` → an environment variable name/value in
     Step 5 is wrong. Fix and restart.
   - `Could not connect to MySQL` → database name, username or
     password does not match Step 2 (check the prefix), or the user is
     not assigned to the database. Fix and restart.
   - Blank page / 503 → the app did not start: confirm the startup
     file is `dist-server/index.js` and Step 6 finished without errors,
     then restart.

## Step 8 — Point the domain and enable free SSL

1. If the Node app was created on klnallaneram.com, the domain already
   points at it. In hPanel → **Domains**, confirm klnallaneram.com is
   attached to this hosting account (nameservers stay Hostinger's).
2. hPanel → **Security → SSL**: install the **free SSL** (Let's
   Encrypt) for klnallaneram.com and `www`, then enable
   **Force HTTPS** if offered.
3. Check both `https://klnallaneram.com` and
   `https://www.klnallaneram.com` load the site.

## Step 9 — Create the admin and clear dummy data

1. Open the site → **Admin** → create the first admin account
   (username, email, display name, password 8+ characters, recovery
   phrase). There is no demo password. Keep the recovery phrase safe.
2. Before real results / client handover: **Admin → Dashboard →
   hide or delete all dummy data**. Deleted dummy never comes back.
3. Enter real roller numbers, guessing numbers and charts in Admin.
   Six results per day. Timings are only 11:00 AM / 1:10 PM / 2:10 PM / 5:10 PM / 6:10 PM / 8:10 PM.

## Updating the site later (redeploy)

1. Back up first: phpMyAdmin → Export (database) and download the
   `data/blobs/` folder (PDFs) from File Manager.
2. Upload the new zip, extract, and replace the code files
   (`client/`, `server/`, `package.json`, `schema.sql`, etc.).
   **Do not delete** `data/` and do not touch the MySQL database —
   your data is in MySQL and survives the redeploy.
3. Run `npm install --include=dev` and `npm run build` again, then
   Restart the Node app. Tables are re-checked on boot
   (`CREATE TABLE IF NOT EXISTS`), existing data is kept.

## Quick checklist

- [ ] Unlimited plan bought, klnallaneram.com claimed and active
- [ ] MySQL database + user created, full prefixed names noted
- [ ] (Optional) `schema.sql` imported in phpMyAdmin — or skipped
- [ ] Node.js app created, startup file `dist-server/index.js`
- [ ] Zip uploaded and extracted into the application root
- [ ] `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` set in hPanel
- [ ] `npm install --include=dev` + `npm run build` done, app restarted
- [ ] Site loads on the domain, free SSL on, HTTPS forced
- [ ] Admin account created, dummy data hidden/deleted before launch
