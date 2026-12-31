// Nalla Neram standalone server — MySQL edition (shared-hosting friendly).
//
// - POST /actions        { action, args } -> runs the matching action from
//                        actions.ts (zod-validated request + response)
// - GET  /blobs/<key>    uploaded result PDFs, from data/blobs/
// - GET  /*              the built client (dist/client) in production
//
// Data lives in MySQL (not a local file), so results, settings, admin
// account and sessions survive server restarts and redeploys on shared
// hosting. Connection comes from environment variables:
//   DB_HOST (default localhost), DB_PORT (default 3306),
//   DB_USER, DB_PASSWORD, DB_NAME
// Locally you can instead put those in a .env file next to package.json
// (see .env.example); on Hostinger set them in the Node.js app settings.
// Uploaded PDFs still live as files in data/blobs/ — back that folder up.
//
// Tables are created automatically on first boot by running schema.sql
// (CREATE TABLE IF NOT EXISTS). Importing schema.sql in phpMyAdmin first
// also works; either path, or both, is fine. A fresh database has no
// admin yet (create it in the Admin tab; there is no demo password).
// Dummy numbers auto-load ONCE on first start, matching the current site
// (results, guessing numbers, daily chart, both year charts / Past
// Results); they carry no label publicly, are marked "Dummy" in Admin
// only, and can be hidden/deleted in Admin -> Dashboard before real
// results are published. They never re-seed after deletion.
//
// Timed publishing is publish-on-read (as in v4): a scheduled result or
// roller number becomes visible when a request arrives after its publish
// time. No background timer/cron is needed, but the app must be running
// (or start on the next visit) for visitors to see it.

import express from "express";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Actions } from "./actions";
import * as schema from "./schema";
import type { Ctx } from "./sdk";

/** Walk up from this file until the folder containing schema.sql + package.json. */
function findProjectRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "schema.sql")) && fs.existsSync(path.join(dir, "package.json"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const root = findProjectRoot();

// Local convenience: load .env next to package.json if present (Node 20.12+).
// Real environment variables (e.g. set in hPanel) always win, because
// loadEnvFile does not overwrite variables that are already set.
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile) && typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile(envFile);
  } catch (err) {
    console.error(`[env] could not read ${envFile}:`, err);
  }
}

const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data");
const blobsDir = path.join(dataDir, "blobs");
fs.mkdirSync(blobsDir, { recursive: true });

const dbHost = process.env.DB_HOST ?? "localhost";
const dbPort = Number(process.env.DB_PORT ?? 3306);
const dbUser = process.env.DB_USER ?? "";
const dbPassword = process.env.DB_PASSWORD ?? "";
const dbName = process.env.DB_NAME ?? "";
if (!dbUser || !dbName) {
  console.error(
    "[db] Missing MySQL settings. Set DB_USER and DB_NAME (and usually DB_PASSWORD) " +
      "in the hosting panel's environment variables, or in a .env file next to package.json " +
      "(copy .env.example). DB_HOST defaults to localhost and DB_PORT to 3306. " +
      "See DEPLOY-HOSTINGER-MYSQL.md.",
  );
  process.exit(1);
}

// Small pool: shared hosting limits simultaneous MySQL connections, and
// this site's queries are short. DB_POOL_LIMIT can raise it (max 10).
const poolLimit = Math.min(10, Math.max(1, Number(process.env.DB_POOL_LIMIT ?? 5) || 5));
const pool = mysql.createPool({
  host: dbHost,
  port: dbPort,
  user: dbUser,
  password: dbPassword,
  database: dbName,
  // MySQL 8+ password login over a non-TLS connection needs the server's
  // public key. Only fetch it on Railway's private (encrypted) network.
  allowPublicKeyRetrieval: dbHost.endsWith(".railway.internal"),
  connectionLimit: poolLimit,
  waitForConnections: true,
  queueLimit: 50,
  connectTimeout: 10_000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  charset: "utf8mb4",
  // Pin to UTC: DATETIME(3) values are written/read as UTC instants, so
  // publish times never shift with the host server's timezone.
  timezone: "Z",
});
// A dropped idle connection (common on shared hosting) must not crash
// the app; the pool replaces it on the next query.
(pool as unknown as { on(event: "error", listener: (err: Error) => void): void }).on("error", (err) => {
  console.error("[db] pool error (connection will be replaced):", err.message);
});
const db = drizzle(pool, { schema, mode: "default" });

/** Create any missing tables by running schema.sql (idempotent). */
async function ensureTables(): Promise<void> {
  const sqlFile = path.join(root, "schema.sql");
  const raw = fs.readFileSync(sqlFile, "utf8");
  const statements = raw
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  // Shared-hosting MySQL can be briefly unavailable while the app boots;
  // retry a few times before giving up with a clear message.
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      for (const statement of statements) {
        await pool.query(statement);
      }
      console.log(`[db] tables ready in MySQL database "${dbName}" on ${dbHost}:${dbPort}`);
      return;
    } catch (err) {
      lastErr = err;
      console.error(`[db] connection attempt ${attempt}/5 failed:`, err instanceof Error ? err.message : err);
      if (attempt < 5) await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  console.error(
    "[db] Could not connect to MySQL. Check DB_HOST, DB_PORT, DB_USER, DB_PASSWORD and DB_NAME " +
      "match the database created in hPanel (Databases -> MySQL Databases), then restart the app.",
  );
  throw lastErr;
}


/** Add the sample-data bookkeeping flags to older settings tables. */
async function migrateSettingsSampleFlags(): Promise<void> {
  const [cols] = await pool.query(
    "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'settings'",
  ) as unknown as [Array<{ name: string }>];
  const have = new Set(cols.map((c) => c.name));
  for (const col of ["sample_data_seeded", "kerala_sample_seeded", "year_chart_sample_seeded"]) {
    if (!have.has(col)) {
      await pool.query(`ALTER TABLE settings ADD COLUMN ${col} TINYINT NOT NULL DEFAULT 0`);
      console.log(`[db] added missing settings column ${col}`);
    }
  }
}


/** Upgrade an existing three-timing database (11:05/14:05/18:05) to the
 *  six client timings (11:00/13:10/14:10/17:10/18:10/20:10).
 *  Idempotent: on a fresh six-timing database every step is a no-op.
 *  Existing numbers move to the nearest new timing
 *  (11:05->11:00, 14:05->14:10, 18:05->18:10); nothing real is overwritten. */
async function migrateSixTimings(): Promise<void> {
  const [cols] = await pool.query(
    "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_chart_entries'",
  ) as unknown as [Array<{ name: string }>];
  const have = new Set(cols.map((c) => c.name));
  for (const col of ["slot_1100", "slot_1310", "slot_1410", "slot_1710", "slot_1810", "slot_2010"]) {
    if (!have.has(col)) await pool.query(`ALTER TABLE daily_chart_entries ADD COLUMN ${col} VARCHAR(16) NULL`);
  }
  const moves: Array<[string, string, string, string]> = [
    // old column, new column, old slot, new slot
    ["slot_1105", "slot_1100", "11:05", "11:00"],
    ["slot_1405", "slot_1410", "14:05", "14:10"],
    ["slot_1805", "slot_1810", "18:05", "18:10"],
  ];
  for (const [oldCol, newCol] of moves) {
    if (have.has(oldCol)) {
      await pool.query(
        `UPDATE daily_chart_entries SET ${newCol} = COALESCE(${newCol}, ${oldCol}) WHERE ${oldCol} IS NOT NULL`,
      );
      await pool.query(`ALTER TABLE daily_chart_entries DROP COLUMN ${oldCol}`);
    }
  }
  for (const [, , oldSlot, newSlot] of moves) {
    // Drop an old-slot roller row only if the new slot already has one.
    await pool.query(
      `DELETE old_row FROM roller_results old_row
       JOIN roller_results new_row
         ON new_row.draw_date = old_row.draw_date AND new_row.slot = ?
       WHERE old_row.slot = ?`,
      [newSlot, oldSlot],
    );
    // Shift an allocated-time publish instant with its slot; custom times stay.
    const [rows] = await pool.query(
      "SELECT id, draw_date AS drawDate, publish_at AS publishAt FROM roller_results WHERE slot = ?",
      [oldSlot],
    ) as unknown as [Array<{ id: number; drawDate: string; publishAt: Date | null }>];
    for (const row of rows) {
      const allocated = new Date(`${row.drawDate}T${oldSlot}:00+05:30`);
      if (row.publishAt && new Date(row.publishAt).getTime() === allocated.getTime()) {
        await pool.query("UPDATE roller_results SET publish_at = ? WHERE id = ?", [
          new Date(`${row.drawDate}T${newSlot}:00+05:30`),
          row.id,
        ]);
      }
    }
    await pool.query("UPDATE roller_results SET slot = ? WHERE slot = ?", [newSlot, oldSlot]);
    await pool.query("UPDATE results SET draw_time = ? WHERE draw_time = ?", [newSlot, oldSlot]);
    await pool.query("UPDATE settings SET default_publish_time = ? WHERE default_publish_time = ?", [newSlot, oldSlot]);
  }
  // Countdown target landing on an old timing moves to the nearest new one (IST).
  const [settingsRows] = await pool.query(
    "SELECT countdown_target_at AS target FROM settings WHERE id = 1",
  ) as unknown as [Array<{ target: Date | null }>];
  const target = settingsRows[0]?.target ? new Date(settingsRows[0].target) : null;
  if (target) {
    const ist = new Date(target.getTime() + 5.5 * 60 * 60 * 1000);
    const hhmm = `${String(ist.getUTCHours()).padStart(2, "0")}:${String(ist.getUTCMinutes()).padStart(2, "0")}`;
    const shiftMinutes: Record<string, number> = { "11:05": -5, "14:05": 5, "18:05": 5 };
    const shift = shiftMinutes[hhmm];
    if (shift) {
      await pool.query("UPDATE settings SET countdown_target_at = ? WHERE id = 1", [
        new Date(target.getTime() + shift * 60 * 1000),
      ]);
    }
  }
}

/** Yearly chart six timings: add slot columns to an existing
 *  year_chart_entries table and top up existing DUMMY Nalla Neram rows
 *  with deterministic dummy numbers for the new timings. Real rows are
 *  never touched; deleted dummy rows are not recreated. Idempotent. */
async function migrateYearChartSixTimings(): Promise<void> {
  const [cols] = await pool.query(
    "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'year_chart_entries'",
  ) as unknown as [Array<{ name: string }>];
  const have = new Set(cols.map((c) => c.name));
  for (const col of ["slot_1100", "slot_1310", "slot_1410", "slot_1710", "slot_1810", "slot_2010"]) {
    if (!have.has(col)) await pool.query(`ALTER TABLE year_chart_entries ADD COLUMN ${col} VARCHAR(32) NULL`);
  }
  const dummy = (seed: string): string => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13;
    return String((h >>> 0) % 1000000).padStart(6, "0");
  };
  const slots: Array<[string, string]> = [
    ["slot_1100", "11:00"], ["slot_1310", "13:10"], ["slot_1410", "14:10"],
    ["slot_1710", "17:10"], ["slot_1810", "18:10"], ["slot_2010", "20:10"],
  ];
  const [rows] = await pool.query(
    "SELECT id, entry_date AS entryDate, number, slot_1100 AS s0, slot_1310 AS s1, slot_1410 AS s2, slot_1710 AS s3, slot_1810 AS s4, slot_2010 AS s5 FROM year_chart_entries WHERE chart = 'nalla_neram' AND is_sample = 1",
  ) as unknown as [Array<Record<string, string | number | null>>];
  for (const row of rows) {
    const sets: string[] = []; const params: string[] = [];
    slots.forEach(([col, slot], i) => {
      if (!row[`s${i}`]) {
        sets.push(`${col} = ?`);
        params.push(i === 0 ? String(row.number) : dummy(`nalla_neram:${slot}:${row.entryDate}`));
      }
    });
    if (sets.length) await pool.query(`UPDATE year_chart_entries SET ${sets.join(", ")} WHERE id = ?`, [...params, row.id]);
  }
}

/** Resolve a blob key to a file inside data/blobs (rejects path escapes). */
function blobFile(key: string): string {
  const resolved = path.resolve(blobsDir, key);
  if (resolved !== blobsDir && !resolved.startsWith(blobsDir + path.sep)) {
    throw new Error("Invalid file key.");
  }
  return resolved;
}

const ctx: Ctx = {
  db: () => db as never,
  blobs: {
    async put(key, bytes) {
      const file = blobFile(key);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    },
    async getUrl(key) {
      return `/blobs/${key.split("/").map(encodeURIComponent).join("/")}`;
    },
    async delete(key) {
      fs.rmSync(blobFile(key), { force: true });
    },
  },
  viewer: { isOwner: true },
  invalidateQueries: () => undefined,
};

const app = express();
// PDF uploads arrive base64-encoded inside the JSON body (max 10 MB PDF).
app.use(express.json({ limit: "16mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/actions", async (req, res) => {
  const body = (req.body ?? {}) as { action?: unknown; args?: unknown };
  const name = typeof body.action === "string" ? body.action : "";
  const def = (Actions as Record<string, (typeof Actions)[keyof typeof Actions] | undefined>)[name];
  if (!def) {
    res.status(404).json({ error: `Unknown action: ${name || "(missing)"}` });
    return;
  }
  const parsed = def.request.safeParse(body.args ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path?.length ? `${first.path.join(".")}: ` : "";
    res.status(400).json({ error: `${where}${first?.message ?? "Invalid request."}` });
    return;
  }
  try {
    const result = await def.handler(ctx, parsed.data as never);
    const checked = def.response.safeParse(result);
    if (!checked.success) {
      console.error(`[actions] ${name} returned an invalid response`, checked.error.issues);
      res.status(500).json({ error: "The server returned an unexpected response." });
      return;
    }
    res.json(checked.data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Something went wrong. Please try again.";
    res.status(400).json({ error: message });
  }
});

app.get("/blobs/*", (req, res) => {
  const key = decodeURIComponent(req.path.replace(/^\/blobs\//, ""));
  let file: string;
  try {
    file = blobFile(key);
  } catch {
    res.status(400).json({ error: "Invalid file key." });
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.status(404).json({ error: "File not found." });
    return;
  }
  res.type(path.extname(file) === ".pdf" ? "application/pdf" : "application/octet-stream");
  res.setHeader("Content-Disposition", "inline");
  fs.createReadStream(file).pipe(res);
});

// Production: serve the built client. In dev this folder may not exist and
// Vite serves the client instead (proxying /actions and /blobs here).
const clientDist = path.join(root, "dist", "client");
if (fs.existsSync(path.join(clientDist, "index.html"))) {
  app.use(express.static(clientDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/actions") || req.path.startsWith("/blobs")) return next();
    res.sendFile(path.join(clientDist, "index.html"));
  });
} else {
  app.get("/", (_req, res) => {
    res
      .status(200)
      .send("Nalla Neram API server is running. For the website in dev, open the Vite URL (http://127.0.0.1:5173). For production, run `npm run build` then `npm start`.");
  });
}

const port = Number(process.env.PORT ?? 3001);
// Shared hosting (Hostinger Node.js app) proxies to the app, so listen on
// all interfaces unless HOST is set. Locally, HOST=127.0.0.1 restricts it.
const host = process.env.HOST ?? "0.0.0.0";
await ensureTables();
await migrateSettingsSampleFlags();
await migrateSixTimings();
await migrateYearChartSixTimings();
// One-time dummy-data seed (no-op once settings.sampleDataSeeded is set,
// so dummy data the admin hides/deletes never comes back on its own).
try {
  const seeded = await Actions.loadSampleData.handler(ctx, { token: null });
  if (!seeded.alreadySeeded) {
    console.log(
      `[seed] dummy data loaded once (${seeded.resultsInserted} results, ${seeded.rollerInserted} roller numbers, ${seeded.yearChartInserted} year-chart numbers). Hide/delete it in Admin -> Dashboard before real results.`,
    );
  }
} catch (err) {
  console.error("[seed] dummy-data seed failed (site still starts):", err);
}
app.listen(port, host, () => {
  console.log(`[server] Nalla Neram listening on http://${host}:${port} (open http://127.0.0.1:${port} locally)`);
  console.log(`[server] database: MySQL "${dbName}" on ${dbHost}:${dbPort} (pool limit ${poolLimit})`);
});
