// MySQL schema (converted from the SQLite v4 schema; same table and
// column names, same semantics).
//
// Type choices, so app behaviour is identical to v4:
// - Dates/times were INTEGER epoch-ms in SQLite and surfaced in JS as
//   Date objects. Here they are DATETIME(3) (millisecond precision),
//   read/written as Date objects in UTC (the mysql2 pool is pinned to
//   timezone "Z" in index.ts, so the host's timezone never shifts a
//   publish time).
// - Flags were INTEGER 0/1 and are compared with === 1 in actions.ts,
//   so they stay numeric: TINYINT 0/1 (not BOOLEAN, which mysql2 could
//   surface differently).
// - Date-only values (result_date etc.) were TEXT "YYYY-MM-DD" and stay
//   VARCHAR(10) text, so string comparisons/sorting behave as before.
// - Guessing numbers stay JSON text ("[]"), exactly as v4.
// - Unique keys match v4: admins.username, sessions.token_hash,
//   results.result_date, guessing_numbers(portal, guess_date),
//   daily_chart_entries.entry_date, kerala_lottery_results.result_date,
//   year_chart_entries(chart, entry_date), roller_results(draw_date, slot).
//
// schema.sql at the project root creates these exact tables
// (CREATE TABLE IF NOT EXISTS, utf8mb4) and the server also runs it
// automatically on first boot, so either path works.

import { bigint, datetime, int, mysqlTable, text, tinyint, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

const ts = (name: string) => datetime(name, { mode: "date", fsp: 3 });
const flag = (name: string, def: 0 | 1) => tinyint(name).notNull().default(def);

export const admins = mysqlTable("admins", {
  id: int("id").primaryKey().autoincrement(),
  username: varchar("username", { length: 191 }).notNull().unique(),
  email: varchar("email", { length: 255 }).notNull(),
  displayName: varchar("display_name", { length: 255 }).notNull(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  passwordSalt: varchar("password_salt", { length: 255 }).notNull(),
  recoveryHash: varchar("recovery_hash", { length: 255 }).notNull(),
  recoverySalt: varchar("recovery_salt", { length: 255 }).notNull(),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const sessions = mysqlTable("sessions", {
  id: int("id").primaryKey().autoincrement(),
  adminId: int("admin_id").notNull(),
  tokenHash: varchar("token_hash", { length: 191 }).notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const loginOtpChallenges = mysqlTable("login_otp_challenges", {
  id: int("id").primaryKey().autoincrement(),
  challengeTokenHash: varchar("challenge_token_hash", { length: 64 }).notNull().unique(),
  adminId: int("admin_id").notNull(),
  otpHash: varchar("otp_hash", { length: 64 }).notNull(),
  otpSalt: varchar("otp_salt", { length: 64 }).notNull(),
  attempts: int("attempts").notNull().default(0),
  expiresAt: ts("expires_at").notNull(),
  lastSentAt: ts("last_sent_at").notNull(),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const results = mysqlTable("results", {
  id: int("id").primaryKey().autoincrement(),
  resultDate: varchar("result_date", { length: 10 }).notNull().unique(),
  number: varchar("number", { length: 32 }).notNull(),
  drawName: varchar("draw_name", { length: 255 }).notNull().default(""),
  drawCode: varchar("draw_code", { length: 64 }),
  drawTime: varchar("draw_time", { length: 5 }),
  firstPrizeAmount: bigint("first_prize_amount", { mode: "number" }),
  firstPrizeTicket: varchar("first_prize_ticket", { length: 64 }),
  secondPrizeAmount: bigint("second_prize_amount", { mode: "number" }),
  secondPrizeTicket: varchar("second_prize_ticket", { length: 64 }),
  thirdPrizeAmount: bigint("third_prize_amount", { mode: "number" }),
  thirdPrizeTicket: varchar("third_prize_ticket", { length: 64 }),
  status: varchar("status", { length: 20, enum: ["draft", "scheduled", "published", "unpublished"] })
    .notNull()
    .default("draft"),
  publishAt: ts("publish_at"),
  publishedAt: ts("published_at"),
  /* 1 = dummy data, never a verified result. No label on the public
     site (owner request); marked Dummy in Admin only. Admin edits
     clear the flag; Admin → Dashboard can hide/delete all. */
  isSample: flag("is_sample", 0),
  pdfBlobKey: varchar("pdf_blob_key", { length: 512 }),
  pdfName: varchar("pdf_name", { length: 255 }),
  pdfSize: int("pdf_size"),
  createdBy: varchar("created_by", { length: 191 }),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

/* Admin-set two-digit guessing numbers for a date (JSON array of "00".."99"
   strings, in display order). Two portals, shown one after another with
   Nalla Neram first: "nalla_neram" and "kerala" (KL Lottery), each entered
   separately by the admin — one row per portal per date
   (UNIQUE(portal, guess_date)). */
export const guessingNumbers = mysqlTable(
  "guessing_numbers",
  {
    id: int("id").primaryKey().autoincrement(),
    portal: varchar("portal", { length: 20, enum: ["nalla_neram", "kerala"] }).notNull().default("nalla_neram"),
    guessDate: varchar("guess_date", { length: 10 }).notNull(),
    numbers: text("numbers").notNull().$defaultFn(() => "[]"),
    isPublished: flag("is_published", 1),
    isSample: flag("is_sample", 0),
    createdBy: varchar("created_by", { length: 191 }),
    createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("guessing_numbers_portal_date_idx").on(table.portal, table.guessDate)],
);

/* Daily chart: one row per date, six admin-entered 3-digit numbers for the
   only Nalla Neram result timings — 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM. Stored as
   text so leading zeros (007, 048) are preserved. Never seeded; a null slot
   means that timing has not been published for the date. */
export const dailyChartEntries = mysqlTable("daily_chart_entries", {
  id: int("id").primaryKey().autoincrement(),
  entryDate: varchar("entry_date", { length: 10 }).notNull().unique(),
  slot1100: varchar("slot_1100", { length: 16 }),
  slot1310: varchar("slot_1310", { length: 16 }),
  slot1410: varchar("slot_1410", { length: 16 }),
  slot1710: varchar("slot_1710", { length: 16 }),
  slot1810: varchar("slot_1810", { length: 16 }),
  slot2010: varchar("slot_2010", { length: 16 }),
  isPublished: flag("is_published", 1),
  isSample: flag("is_sample", 0),
  createdBy: varchar("created_by", { length: 191 }),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

/* Retired Kerala Lottery daily table (removed 2026-12-21: it duplicated
   the Kerala Lottery year chart in Result Chart & Guides, which is now
   the only Kerala Lottery chart on the site). The table is kept so
   existing rows are not destroyed; nothing reads or writes it any more
   except dummy-data hide/delete, which still cleans up its dummy
   rows. */
export const keralaLotteryResults = mysqlTable("kerala_lottery_results", {
  id: int("id").primaryKey().autoincrement(),
  resultDate: varchar("result_date", { length: 10 }).notNull().unique(),
  drawName: varchar("draw_name", { length: 255 }).notNull().default(""),
  drawCode: varchar("draw_code", { length: 64 }),
  winningNumber: varchar("winning_number", { length: 32 }).notNull(),
  firstPrizeAmount: bigint("first_prize_amount", { mode: "number" }),
  isPublished: flag("is_published", 1),
  isSample: flag("is_sample", 0),
  createdBy: varchar("created_by", { length: 191 }),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

/* Year charts (Result Chart & Guides): DATE 1–31 × JAN–DEC six-digit
   numbers, one row per date per chart — "kerala" (Kerala Lottery year
   chart) and "nalla_neram" (Nalla Neram year chart). Admin-entered per
   date/month; dummy numbers carry isSample=1, carry no public label, and
   are marked Dummy in Admin only. A real published Nalla Neram result for a date
   always wins over its year-chart entry on the public chart. */
export const yearChartEntries = mysqlTable(
  "year_chart_entries",
  {
    id: int("id").primaryKey().autoincrement(),
    chart: varchar("chart", { length: 20, enum: ["kerala", "nalla_neram"] }).notNull(),
    entryDate: varchar("entry_date", { length: 10 }).notNull(),
    number: varchar("number", { length: 32 }).notNull(),
    /* Nalla Neram chart only: all six daily timing results per date
       (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM).
       `number` mirrors slot_1100 for older readers. Kerala rows leave
       these null (one number per date). */
    slot1100: varchar("slot_1100", { length: 32 }),
    slot1310: varchar("slot_1310", { length: 32 }),
    slot1410: varchar("slot_1410", { length: 32 }),
    slot1710: varchar("slot_1710", { length: 32 }),
    slot1810: varchar("slot_1810", { length: 32 }),
    slot2010: varchar("slot_2010", { length: 32 }),
    isPublished: flag("is_published", 1),
    isSample: flag("is_sample", 0),
    createdBy: varchar("created_by", { length: 191 }),
    createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("year_chart_entries_chart_date_idx").on(table.chart, table.entryDate)],
);

/* Roller results: the six-digit number shown in the homepage roller,
   one per result timing per date — 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM
   (UNIQUE(draw_date, slot)). The admin sets the number and its publish time separately: publishAt null = hidden
   draft, a future publishAt = scheduled (the admin may enter the
   number before the allocated time; it stays hidden until the chosen
   time), a past publishAt = live in the roller. Dummy numbers carry
   isSample=1, no public label, marked Dummy in Admin only. */
export const rollerResults = mysqlTable(
  "roller_results",
  {
    id: int("id").primaryKey().autoincrement(),
    drawDate: varchar("draw_date", { length: 10 }).notNull(),
    slot: varchar("slot", { length: 5, enum: ["11:00", "13:10", "14:10", "17:10", "18:10", "20:10"] }).notNull(),
    number: varchar("number", { length: 32 }).notNull(),
    publishAt: ts("publish_at"),
    isSample: flag("is_sample", 0),
    createdBy: varchar("created_by", { length: 191 }),
    createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
    updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("roller_results_draw_date_slot_idx").on(table.drawDate, table.slot)],
);

export const settings = mysqlTable("settings", {
  id: int("id").primaryKey(),
  siteName: varchar("site_name", { length: 255 }).notNull().default("Nalla Neram"),
  tagline: varchar("tagline", { length: 255 }).notNull().default("Your daily number, right on time."),
  /* Hero roller boxes: label (default "KL Nalla Neram BR") plus two
     admin-entered box values shown under the date line in the hero
     roller card. Empty box = dashes until the admin fills it. */
  heroLabel: varchar("hero_label", { length: 255 }).notNull().default("KL Nalla Neram BR"),
  heroBoxOne: varchar("hero_box_one", { length: 255 }).notNull().default(""),
  heroBoxTwo: varchar("hero_box_two", { length: 255 }).notNull().default(""),
  heroBoxesEnabled: flag("hero_boxes_enabled", 1),
  countdownEnabled: flag("countdown_enabled", 1),
  countdownTargetAt: ts("countdown_target_at"),
  timezone: varchar("timezone", { length: 64 }).notNull().default("Asia/Kolkata"),
  defaultPublishTime: varchar("default_publish_time", { length: 5 }).notNull().default("11:00"),
  archiveYears: int("archive_years").notNull().default(2),
  /* Set once the one-time dummy-data load has run, so it never re-seeds
     after the admin hides/deletes the dummy entries. */
  sampleDataSeeded: flag("sample_data_seeded", 0),
  /* Legacy flag for the retired Kerala daily table dummy load; unused. */
  keralaSampleSeeded: flag("kerala_sample_seeded", 0),
  /* Set once the one-time year-chart dummy load has run. */
  yearChartSampleSeeded: flag("year_chart_sample_seeded", 0),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const activityLog = mysqlTable("activity_log", {
  id: int("id").primaryKey().autoincrement(),
  adminName: varchar("admin_name", { length: 255 }).notNull(),
  action: varchar("action", { length: 191 }).notNull(),
  details: text("details").notNull(),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

