import { defineAction, z, type ActionsModule, type Ctx } from "./sdk";
import { and, desc, eq, gte, lte, ne } from "drizzle-orm";
import * as schema from "./schema";

// MySQL note: MySQL has no RETURNING clause, so inserts use
// $returningId() + a select by id, and updates are followed by a
// select by the same WHERE clause. API responses are unchanged.

// No default credentials ship with this artifact. The artifact owner
// creates the first admin account through the one-time setup flow
// (setupAdmin), gated on ctx.viewer.isOwner.

const resultShape = z.object({
  id: z.number(),
  resultDate: z.string(),
  number: z.string(),
  drawName: z.string(),
  drawCode: z.string().nullable(),
  drawTime: z.string().nullable(),
  firstPrizeAmount: z.number().nullable(),
  firstPrizeTicket: z.string().nullable(),
  secondPrizeAmount: z.number().nullable(),
  secondPrizeTicket: z.string().nullable(),
  thirdPrizeAmount: z.number().nullable(),
  thirdPrizeTicket: z.string().nullable(),
  status: z.enum(["draft", "scheduled", "published", "unpublished"]),
  publishAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  isSample: z.boolean(),
  hasPdf: z.boolean(),
  pdfName: z.string().nullable(),
  pdfSize: z.number().nullable(),
  visible: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
type ResultOut = z.infer<typeof resultShape>;
type ResultRow = typeof schema.results.$inferSelect;

const settingsShape = z.object({
  siteName: z.string(),
  tagline: z.string(),
  heroLabel: z.string(),
  heroBoxOne: z.string(),
  heroBoxTwo: z.string(),
  heroBoxesEnabled: z.boolean(),
  countdownEnabled: z.boolean(),
  countdownTargetAt: z.string().nullable(),
  timezone: z.string(),
  defaultPublishTime: z.string(),
  archiveYears: z.number(),
});

const adminShape = z.object({
  id: z.number(),
  username: z.string(),
  email: z.string(),
  displayName: z.string(),
});

/* Two guessing-number portals, Nalla Neram first, then KL (Kerala Lottery);
   each is entered separately by the admin. */
const guessingPortal = z.enum(["nalla_neram", "kerala"]);
type GuessingPortal = z.infer<typeof guessingPortal>;
const guessingPortalLabel = (portal: GuessingPortal) =>
  portal === "kerala" ? "Kerala Lottery (KL)" : "Nalla Neram";

const guessingShape = z.object({
  portal: guessingPortal,
  guessDate: z.string(),
  numbers: z.array(z.string()),
  isPublished: z.boolean(),
  isSample: z.boolean(),
  updatedAt: z.string(),
});
type GuessingOut = z.infer<typeof guessingShape>;
type GuessingRow = typeof schema.guessingNumbers.$inferSelect;

function parseGuessingNumbers(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((n): n is string => typeof n === "string" && /^\d{2}$/.test(n));
  } catch {
    return [];
  }
}

function toGuessing(row: GuessingRow): GuessingOut {
  return {
    portal: row.portal,
    guessDate: row.guessDate,
    numbers: parseGuessingNumbers(row.numbers),
    isPublished: row.isPublished === 1,
    isSample: row.isSample === 1,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* The only Nalla Neram result timings, used everywhere on the site. */
export const RESULT_TIMES = ["11:00", "13:10", "14:10", "17:10", "18:10", "20:10"] as const;
const rollerSlot = z.enum(RESULT_TIMES);
type RollerSlot = z.infer<typeof rollerSlot>;
const ROLLER_SLOT_LABELS: Record<RollerSlot, string> = { "11:00": "11:00 AM", "13:10": "1:10 PM", "14:10": "2:10 PM", "17:10": "5:10 PM", "18:10": "6:10 PM", "20:10": "8:10 PM" };
const rollerSlotLabel = (slot: RollerSlot) => ROLLER_SLOT_LABELS[slot];

/* Roller results: one six-digit number per timing per date for the
   homepage roller. The admin sets the number and the publish time
   separately — a number entered before its allocated time stays
   hidden until the publish time the admin chose (or shows early if
   the admin publishes it now). Scheduled numbers are never sent to
   the public page. */
const rollerShape = z.object({
  drawDate: z.string(),
  slot: rollerSlot,
  number: z.string().nullable(),
  publishAt: z.string().nullable(),
  live: z.boolean(),
  scheduled: z.boolean(),
  isSample: z.boolean(),
  updatedAt: z.string().nullable(),
});
type RollerOut = z.infer<typeof rollerShape>;
type RollerRow = typeof schema.rollerResults.$inferSelect;

function rollerLive(row: RollerRow, now = Date.now()): boolean {
  return Boolean(row.publishAt && row.publishAt.getTime() <= now);
}

/* Public view: the number is only included once it is live. */
function toRollerPublic(slot: RollerSlot, drawDate: string, row: RollerRow | undefined, now: number): RollerOut {
  const live = row ? rollerLive(row, now) : false;
  return {
    drawDate,
    slot,
    number: live && row ? row.number : null,
    publishAt: row?.publishAt ? row.publishAt.toISOString() : null,
    live,
    scheduled: Boolean(row?.publishAt && row.publishAt.getTime() > now),
    isSample: false,
    updatedAt: row ? row.updatedAt.toISOString() : null,
  };
}

/* Admin view: the admin always sees the number they entered. */
function toRollerAdmin(slot: RollerSlot, drawDate: string, row: RollerRow | undefined, now: number): RollerOut {
  return {
    drawDate,
    slot,
    number: row ? row.number : null,
    publishAt: row?.publishAt ? row.publishAt.toISOString() : null,
    live: row ? rollerLive(row, now) : false,
    scheduled: Boolean(row?.publishAt && row.publishAt.getTime() > now),
    isSample: row ? row.isSample === 1 : false,
    updatedAt: row ? row.updatedAt.toISOString() : null,
  };
}

/* The allocated slot time in IST (UTC+5:30) as an instant. */
function slotInstantIST(drawDate: string, slot: RollerSlot): Date {
  return new Date(`${drawDate}T${slot}:00+05:30`);
}

const dailyChartShape = z.object({
  id: z.number(),
  entryDate: z.string(),
  slot1100: z.string().nullable(),
  slot1310: z.string().nullable(),
  slot1410: z.string().nullable(),
  slot1710: z.string().nullable(),
  slot1810: z.string().nullable(),
  slot2010: z.string().nullable(),
  isPublished: z.boolean(),
  isSample: z.boolean(),
  updatedAt: z.string(),
});
type DailyChartOut = z.infer<typeof dailyChartShape>;
type DailyChartRow = typeof schema.dailyChartEntries.$inferSelect;

function toDailyChart(row: DailyChartRow): DailyChartOut {
  return {
    id: row.id,
    entryDate: row.entryDate,
    slot1100: row.slot1100,
    slot1310: row.slot1310,
    slot1410: row.slot1410,
    slot1710: row.slot1710,
    slot1810: row.slot1810,
    slot2010: row.slot2010,
    isPublished: row.isPublished === 1,
    isSample: row.isSample === 1,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* Year charts: "kerala" and "nalla_neram" DATE × JAN–DEC six-digit
   numbers, admin-entered per date. Dummy numbers (isSample=1)
   are deterministic per chart+date and marked Dummy in Admin only, with no public label. */
const timingNumberShape = z.object({
  slot: rollerSlot,
  label: z.string(),
  number: z.string().nullable(),
});
const yearChartEntryShape = z.object({
  id: z.number(),
  chart: z.enum(["kerala", "nalla_neram"]),
  entryDate: z.string(),
  number: z.string(),
  /* Nalla Neram: all six timing results for the date (null = not
     published yet). Kerala: single entry mirroring `number`. */
  timings: z.array(timingNumberShape),
  isPublished: z.boolean(),
  isSample: z.boolean(),
  updatedAt: z.string(),
});
type YearChartEntryOut = z.infer<typeof yearChartEntryShape>;
type YearChartEntryRow = typeof schema.yearChartEntries.$inferSelect;

const YEAR_SLOT_COLUMNS = ["slot1100","slot1310","slot1410","slot1710","slot1810","slot2010"] as const;
function yearTimings(row: YearChartEntryRow) {
  if (row.chart !== "nalla_neram") {
    return [{ slot: "11:00" as RollerSlot, label: "Result", number: row.number }];
  }
  return RESULT_TIMES.map((slot, i) => ({
    slot,
    label: rollerSlotLabel(slot),
    number: row[YEAR_SLOT_COLUMNS[i]!] ?? (i === 0 ? row.number : null),
  }));
}

type NallaNeramChartRow = {
  id: number;
  entryDate: string;
  number: string;
  timings: ReturnType<typeof yearTimings>;
  isSample: boolean;
  resultId: number | null;
  drawName: string;
  drawCode: string | null;
  updatedAt: string;
};

function nallaNeramChartByDate(
  entries: YearChartEntryRow[],
  results: ResultRow[],
  year?: number,
): Map<string, NallaNeramChartRow> {
  const byDate = new Map<string, NallaNeramChartRow>();
  for (const entry of entries) {
    if (
      entry.chart !== "nalla_neram" ||
      entry.isPublished !== 1 ||
      (year !== undefined && Number(entry.entryDate.slice(0, 4)) !== year)
    ) continue;
    byDate.set(entry.entryDate, {
      id: entry.id,
      entryDate: entry.entryDate,
      number: entry.number,
      timings: yearTimings(entry),
      isSample: entry.isSample === 1,
      resultId: null,
      drawName: "",
      drawCode: null,
      updatedAt: entry.updatedAt.toISOString(),
    });
  }
  for (const result of results) {
    if (
      !isVisible(result) ||
      (year !== undefined && Number(result.resultDate.slice(0, 4)) !== year)
    ) continue;
    const existing = byDate.get(result.resultDate);
    if (result.isSample === 1 && existing) continue;
    const timings = existing
      ? existing.timings.map((timing) => ({ ...timing }))
      : RESULT_TIMES.map((slot) => ({
          slot,
          label: rollerSlotLabel(slot),
          number: null as string | null,
        }));
    const slot = (RESULT_TIMES as readonly string[]).includes(result.drawTime ?? "")
      ? result.drawTime!
      : "11:00";
    timings[RESULT_TIMES.indexOf(slot as RollerSlot)]!.number = result.number;
    byDate.set(result.resultDate, {
      id: result.id,
      entryDate: result.resultDate,
      number: timings[0]!.number ?? result.number,
      timings,
      isSample: existing && result.isSample !== 1 ? false : result.isSample === 1,
      resultId: result.id,
      drawName: result.drawName,
      drawCode: result.drawCode,
      updatedAt: result.updatedAt.toISOString(),
    });
  }
  return byDate;
}

function toYearChartEntry(row: YearChartEntryRow): YearChartEntryOut {
  return {
    id: row.id,
    chart: row.chart,
    entryDate: row.entryDate,
    number: row.number,
    timings: yearTimings(row),
    isPublished: row.isPublished === 1,
    isSample: row.isSample === 1,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function dummyYearChartNumber(chart: string, iso: string): string {
  let h = 2166136261;
  const seed = `${chart}:${iso}`;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return String((h >>> 0) % 1000000).padStart(6, "0");
}

/* Fills both year charts with dummy numbers for
   every date from 1 Jan of the current year up to today that has no entry
   yet. Never overwrites an existing (real or dummy) entry. */
async function insertYearChartSamples(ctx: Ctx, today: string) {
  const db = ctx.db<typeof schema>();
  const year = today.slice(0, 4);
  const existing = await db.select().from(schema.yearChartEntries);
  const have = new Set(existing.map((r) => `${r.chart}:${r.entryDate}`));
  const values: Array<typeof schema.yearChartEntries.$inferInsert> = [];
  let skipped = 0;
  for (const chart of ["kerala", "nalla_neram"] as const) {
    for (let d = new Date(`${year}-01-01T00:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      if (iso > today) break;
      if (have.has(`${chart}:${iso}`)) {
        skipped++;
        continue;
      }
      const slots = RESULT_TIMES.map((slot) =>
        chart === "nalla_neram" ? dummyYearChartNumber(`nalla_neram:${slot}`, iso) : null,
      );
      values.push({
        chart,
        entryDate: iso,
        number: chart === "nalla_neram" ? slots[0]! : dummyYearChartNumber(chart, iso),
        slot1100: slots[0], slot1310: slots[1], slot1410: slots[2],
        slot1710: slots[3], slot1810: slots[4], slot2010: slots[5],
        isPublished: 1,
        isSample: 1,
        createdBy: "dummy-data",
      });
    }
  }
  for (let i = 0; i < values.length; i += 200) {
    await db.insert(schema.yearChartEntries).values(values.slice(i, i + 200));
  }
  /* Top up existing dummy Nalla Neram rows created before the six-timing
     yearly chart: fill only missing timing slots, never real rows. */
  let toppedUp = 0;
  for (const row of existing) {
    if (row.chart !== "nalla_neram" || row.isSample !== 1) continue;
    const fill: Record<string, string> = {};
    RESULT_TIMES.forEach((slot, i) => {
      const col = YEAR_SLOT_COLUMNS[i]!;
      if (!row[col]) fill[col] = i === 0 ? row.number : dummyYearChartNumber(`nalla_neram:${slot}`, row.entryDate);
    });
    if (Object.keys(fill).length) {
      await db.update(schema.yearChartEntries).set({ ...fill, updatedAt: new Date() })
        .where(eq(schema.yearChartEntries.id, row.id));
      toppedUp += Object.keys(fill).length;
    }
  }
  return { inserted: values.length, skipped, toppedUp };
}

function isRealDate(iso: string): boolean {
  const [y = 0, m = 0, d = 0] = iso.split("-").map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const activityShape = z.object({
  id: z.number(),
  adminName: z.string(),
  action: z.string(),
  details: z.string(),
  createdAt: z.string(),
});

function isVisible(row: ResultRow, now = Date.now()): boolean {
  if (row.status === "published") return true;
  if (row.status === "scheduled" && row.publishAt && row.publishAt.getTime() <= now) return true;
  return false;
}

function toResult(row: ResultRow): ResultOut {
  return {
    id: row.id,
    resultDate: row.resultDate,
    number: row.number,
    drawName: row.drawName,
    drawCode: row.drawCode,
    drawTime: row.drawTime,
    firstPrizeAmount: row.firstPrizeAmount,
    firstPrizeTicket: row.firstPrizeTicket,
    secondPrizeAmount: row.secondPrizeAmount,
    secondPrizeTicket: row.secondPrizeTicket,
    thirdPrizeAmount: row.thirdPrizeAmount,
    thirdPrizeTicket: row.thirdPrizeTicket,
    status: row.status,
    publishAt: row.publishAt ? row.publishAt.toISOString() : null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    isSample: row.isSample === 1,
    hasPdf: Boolean(row.pdfBlobKey),
    pdfName: row.pdfName,
    pdfSize: row.pdfSize,
    visible: isVisible(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashSecret(secret: string, salt: string): Promise<string> {
  let h = await sha256Hex(`${salt}:${secret}`);
  for (let i = 0; i < 2000; i++) h = await sha256Hex(`${h}:${salt}`);
  return h;
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function dateInTimezone(tz: string, at = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

async function ensureSeed(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existingSettings = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
  if (existingSettings.length === 0) {
    // Default countdown: the next 11:00 AM IST result time
    // (Asia/Kolkata is UTC+5:30; only the six result timings are used).
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    ist.setUTCHours(11, 0, 0, 0);
    if (ist.getTime() - 5.5 * 60 * 60 * 1000 <= now.getTime()) {
      ist.setUTCDate(ist.getUTCDate() + 1);
    }
    const target = new Date(ist.getTime() - 5.5 * 60 * 60 * 1000);
    // Race-safe: concurrent first loads must not fail on the singleton row.
    // (MySQL has no ON CONFLICT DO NOTHING; ON DUPLICATE KEY UPDATE id = 1
    // is the no-op equivalent for this singleton row.)
    await db
      .insert(schema.settings)
      .values({ id: 1, countdownTargetAt: target })
      .onDuplicateKeyUpdate({ set: { id: 1 } });
  }
}

async function getSettings(ctx: Ctx) {
  await ensureSeed(ctx);
  const db = ctx.db<typeof schema>();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
  if (!row) throw new Error("Settings unavailable.");
  return row;
}

function toSettings(row: typeof schema.settings.$inferSelect): z.infer<typeof settingsShape> {
  return {
    siteName: row.siteName,
    tagline: row.tagline,
    heroLabel: row.heroLabel,
    heroBoxOne: row.heroBoxOne,
    heroBoxTwo: row.heroBoxTwo,
    heroBoxesEnabled: row.heroBoxesEnabled === 1,
    countdownEnabled: row.countdownEnabled === 1,
    countdownTargetAt: row.countdownTargetAt ? row.countdownTargetAt.toISOString() : null,
    timezone: row.timezone,
    defaultPublishTime: row.defaultPublishTime,
    archiveYears: row.archiveYears,
  };
}

async function requireAdmin(ctx: Ctx, token: string) {
  await ensureSeed(ctx);
  const db = ctx.db<typeof schema>();
  const tokenHash = await sha256Hex(token);
  const [session] = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.tokenHash, tokenHash))
    .limit(1);
  if (!session || session.expiresAt.getTime() <= Date.now()) {
    throw new Error("Your session has expired. Please log in again.");
  }
  const [admin] = await db.select().from(schema.admins).where(eq(schema.admins.id, session.adminId)).limit(1);
  if (!admin) throw new Error("Admin account not found.");
  return admin;
}

async function logActivity(ctx: Ctx, adminName: string, action: string, details: string) {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.activityLog).values({ adminName, action, details });
}

const tokenField = z.string().min(10);
const ADMIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;


async function createSession(ctx: Ctx, adminId: number): Promise<string> {
  const db = ctx.db<typeof schema>();
  const token = randomHex(32);
  await db.insert(schema.sessions).values({
    adminId, tokenHash: await sha256Hex(token),
    expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_MS),
  });
  return token;
}

function generateLoginOtp(): string {
  let code = "";
  const bytes = new Uint8Array(1);
  while (code.length < 6) {
    crypto.getRandomValues(bytes);
    if (bytes[0]! < 250) code += String(bytes[0]! % 10);
  }
  return code;
}

function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  return `${name?.slice(0, 1) ?? ""}•••@${domain ?? ""}`;
}

async function sendLoginOtpEmail(to: string, code: string): Promise<void> {
  const env = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const apiKey = env?.RESEND_API_KEY?.trim();
  const from = env?.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) {
    throw new Error("Email verification is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL on the server.");
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Your Nalla Neram admin login code",
      text: `Your admin login code is ${code}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`,
      html: `<p>Your Nalla Neram admin login code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:8px">${code}</p><p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const details = await response.text().catch(() => "");
    throw new Error(`Resend could not send the login code (HTTP ${response.status})${details ? `: ${details.slice(0, 300)}` : "."}`);
  }
}

export const Actions = {
  getHome: defineAction({
    description: "Returns today's roller numbers for the six timings (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM — a number is included only once its admin-set publish time has arrived), recent past roller results, today's published result, recent published results, today's published guessing numbers for both portals (Nalla Neram first, then Kerala Lottery/KL), and countdown/branding settings for the public homepage.",
    request: z.object({}),
    response: z.object({
      todayDate: z.string(),
      rollerSlots: z.array(rollerShape),
      rollerPast: z.array(rollerShape),
      todayResult: resultShape.nullable(),
      latestResult: resultShape.nullable(),
      recent: z.array(resultShape),
      guessingNumbers: z.array(z.string()),
      guessingIsSample: z.boolean(),
      keralaGuessingNumbers: z.array(z.string()),
      keralaGuessingIsSample: z.boolean(),
      settings: settingsShape,
      serverNow: z.string(),
    }),
    async handler(ctx) {
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.results).orderBy(desc(schema.results.resultDate));
      const visible = rows.filter((r) => isVisible(r));
      const todayDate = dateInTimezone(s.timezone);
      const today = visible.find((r) => r.resultDate === todayDate) ?? null;
      const guessingRows = await db
        .select()
        .from(schema.guessingNumbers)
        .where(eq(schema.guessingNumbers.guessDate, todayDate));
      const guessing = guessingRows.find((r) => r.portal === "nalla_neram");
      const keralaGuessing = guessingRows.find((r) => r.portal === "kerala");
      /* Roller: today's six timings plus the recent past column.
         A scheduled number stays server-side until its publish time. */
      const now = Date.now();
      const rollerRows = await db
        .select()
        .from(schema.rollerResults)
        .orderBy(desc(schema.rollerResults.drawDate), desc(schema.rollerResults.slot));
      const rollerSlots = RESULT_TIMES.map((slot) =>
        toRollerPublic(slot, todayDate, rollerRows.find((r) => r.drawDate === todayDate && r.slot === slot), now),
      );
      const rollerPast = rollerRows
        .filter((r) => rollerLive(r, now))
        .slice(0, 9)
        .map((r) => toRollerPublic(r.slot, r.drawDate, r, now));
      return {
        todayDate,
        rollerSlots,
        rollerPast,
        todayResult: today ? toResult(today) : null,
        latestResult: visible[0] ? toResult(visible[0]) : null,
        recent: visible.slice(0, 12).map(toResult),
        // Hidden or unset guessing numbers never reach the public page.
        guessingNumbers:
          guessing && guessing.isPublished === 1 ? parseGuessingNumbers(guessing.numbers) : [],
        guessingIsSample: Boolean(
          guessing && guessing.isPublished === 1 && guessing.isSample === 1,
        ),
        keralaGuessingNumbers:
          keralaGuessing && keralaGuessing.isPublished === 1
            ? parseGuessingNumbers(keralaGuessing.numbers)
            : [],
        keralaGuessingIsSample: Boolean(
          keralaGuessing && keralaGuessing.isPublished === 1 && keralaGuessing.isSample === 1,
        ),
        settings: toSettings(s),
        serverNow: new Date().toISOString(),
      };
    },
  }),

  listArchive: defineAction({
    description: "Lists publicly visible historical results with year/month/date filters and pagination.",
    request: z.object({
      year: z.number().int().min(2000).max(2100).nullable().default(null),
      month: z.number().int().min(1).max(12).nullable().default(null),
      searchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(50).default(10),
    }),
    response: z.object({
      items: z.array(resultShape),
      total: z.number(),
      page: z.number(),
      pageCount: z.number(),
      years: z.array(z.number()),
    }),
    async handler(ctx, args) {
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.results).orderBy(desc(schema.results.resultDate));
      const cutoffYear = new Date().getFullYear() - s.archiveYears + 1;
      let visible = rows.filter((r) => isVisible(r) && Number(r.resultDate.slice(0, 4)) >= cutoffYear);
      const years = [...new Set(visible.map((r) => Number(r.resultDate.slice(0, 4))))].sort((a, b) => b - a);
      if (args.searchDate) visible = visible.filter((r) => r.resultDate === args.searchDate);
      if (args.year) visible = visible.filter((r) => Number(r.resultDate.slice(0, 4)) === args.year);
      if (args.month) visible = visible.filter((r) => Number(r.resultDate.slice(5, 7)) === args.month);
      const total = visible.length;
      const pageCount = Math.max(1, Math.ceil(total / args.pageSize));
      const page = Math.min(args.page, pageCount);
      const items = visible.slice((page - 1) * args.pageSize, page * args.pageSize).map(toResult);
      return { items, total, page, pageCount, years };
    },
  }),

  /* Past Results sections (Kerala + Nalla Neram): date-wise six-digit
     numbers for past dates only, newest first, with year/month/date
     search and pagination. Numbers come from the same admin-edited
     year-chart entries (Admin → Year Charts & Past Results), so editing
     a number there updates the year chart and Past Results together.
     Dummy numbers carry isSample=1 and are marked Dummy in Admin only.
     For Nalla Neram a real published result always wins over the chart
     entry for its date and links to the full result. */
  listPastResults: defineAction({
    description: "Lists past-date six-digit results for the Kerala or Nalla Neram Past Results section (newest first) with year/month/date search and pagination; dummy numbers are flagged isSample, and real published Nalla Neram results win over chart entries and carry their result id.",
    request: z.object({
      chart: z.enum(["kerala", "nalla_neram"]),
      year: z.number().int().min(2000).max(2100).nullable().default(null),
      month: z.number().int().min(1).max(12).nullable().default(null),
      searchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(50).default(10),
    }),
    response: z.object({
      items: z.array(
        z.object({
          entryDate: z.string(),
          number: z.string(),
          timings: z.array(timingNumberShape),
          isSample: z.boolean(),
          resultId: z.number().nullable(),
        }),
      ),
      total: z.number(),
      page: z.number(),
      pageCount: z.number(),
      years: z.array(z.number()),
      hasSample: z.boolean(),
    }),
    async handler(ctx, args) {
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const today = dateInTimezone(s.timezone);
      const byDate = new Map<string, { entryDate: string; number: string; timings: ReturnType<typeof yearTimings>; isSample: boolean; resultId: number | null }>();
      const entries = await db.select().from(schema.yearChartEntries);
      for (const e of entries) {
        if (e.chart !== args.chart || e.isPublished !== 1 || e.entryDate >= today) continue;
        byDate.set(e.entryDate, {
          entryDate: e.entryDate,
          number: e.number,
          timings: yearTimings(e),
          isSample: e.isSample === 1,
          resultId: null,
        });
      }
      if (args.chart === "nalla_neram") {
        const rows = await db.select().from(schema.results);
        for (const r of rows) {
          if (!isVisible(r) || r.resultDate >= today) continue;
          const existing = byDate.get(r.resultDate);
          /* Real published result wins; a dummy result only fills a
             date the chart has no entry for. */
          if (!existing || r.isSample !== 1) {
            const timings = existing ? existing.timings.map((t) => ({ ...t })) :
              RESULT_TIMES.map((slot) => ({ slot, label: rollerSlotLabel(slot), number: null as string | null }));
            const slot = (RESULT_TIMES as readonly string[]).includes(r.drawTime ?? "") ? r.drawTime! : "11:00";
            const idx = RESULT_TIMES.indexOf(slot as RollerSlot);
            if (r.isSample !== 1 || !timings[idx]!.number) timings[idx]!.number = r.number;
            byDate.set(r.resultDate, {
              entryDate: r.resultDate,
              number: existing && r.isSample === 1 ? existing.number : r.number,
              timings,
              isSample: existing && r.isSample !== 1 ? false : r.isSample === 1 && (!existing || existing.isSample),
              resultId: r.id,
            });
          }
        }
      }
      let all = [...byDate.values()].sort((a, b) => b.entryDate.localeCompare(a.entryDate));
      const years = [...new Set(all.map((r) => Number(r.entryDate.slice(0, 4))))].sort((a, b) => b - a);
      if (args.searchDate) all = all.filter((r) => r.entryDate === args.searchDate);
      if (args.year) all = all.filter((r) => Number(r.entryDate.slice(0, 4)) === args.year);
      if (args.month) all = all.filter((r) => Number(r.entryDate.slice(5, 7)) === args.month);
      const total = all.length;
      const pageCount = Math.max(1, Math.ceil(total / args.pageSize));
      const page = Math.min(args.page, pageCount);
      return {
        items: all.slice((page - 1) * args.pageSize, page * args.pageSize),
        total,
        page,
        pageCount,
        years,
        hasSample: all.some((r) => r.isSample),
      };
    },
  }),

  getResultDetail: defineAction({
    description: "Returns one publicly visible result and its PDF URL when a document is attached.",
    request: z.object({ id: z.number().int().positive(), token: z.string().nullable().default(null) }),
    response: z.object({
      result: resultShape.nullable(),
      pdfUrl: z.string().nullable(),
    }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.results).where(eq(schema.results.id, args.id)).limit(1);
      if (!row) return { result: null, pdfUrl: null };
      if (!isVisible(row)) {
        if (!args.token) return { result: null, pdfUrl: null };
        await requireAdmin(ctx, args.token);
      }
      const pdfUrl = row.pdfBlobKey ? await ctx.blobs.getUrl(row.pdfBlobKey) : null;
      return { result: toResult(row), pdfUrl };
    },
  }),

  getSetupStatus: defineAction({
    description: "Reports whether the first admin account still needs to be created, and whether this viewer may create it.",
    request: z.object({}),
    response: z.object({ needsSetup: z.boolean(), canSetup: z.boolean() }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const admins = await db.select().from(schema.admins).limit(1);
      return {
        needsSetup: admins.length === 0,
        canSetup: Boolean(ctx.viewer?.isOwner),
      };
    },
  }),

  setupAdmin: defineAction({
    description: "One-time creation of the first admin account by the artifact owner; returns a session token.",
    request: z.object({
      username: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_.-]+$/, "Username may use letters, numbers, dots, dashes, and underscores."),
      email: z.string().trim().email().max(120),
      displayName: z.string().trim().min(1).max(80),
      password: z.string().min(8).max(200),
      recoveryPhrase: z.string().trim().min(6).max(200),
    }),
    response: z.object({ token: z.string(), admin: adminShape }),
    async handler(ctx, args) {
      if (!ctx.viewer?.isOwner) {
        throw new Error("Only the site owner can complete first-time admin setup.");
      }
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.admins).limit(1);
      if (existing.length > 0) throw new Error("An admin account already exists. Please log in.");
      const passwordSalt = randomHex(16);
      const recoverySalt = randomHex(16);
      const [__insertedId1] = await db
        .insert(schema.admins)
        .values({
          username: args.username,
          email: args.email,
          displayName: args.displayName,
          passwordSalt,
          passwordHash: await hashSecret(args.password, passwordSalt),
          recoverySalt,
          recoveryHash: await hashSecret(args.recoveryPhrase, recoverySalt),
        })
        .$returningId();
      const [admin] = await db.select().from(schema.admins).where(eq(schema.admins.id, __insertedId1?.id ?? -1)).limit(1);
      if (!admin) throw new Error("Could not create the admin account.");
      const token = randomHex(32);
      await db.insert(schema.sessions).values({
        adminId: admin.id,
        tokenHash: await sha256Hex(token),
        expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_MS),
      });
      await logActivity(ctx, admin.displayName, "setup", `Initial admin account "${admin.username}" created by the site owner.`);
      return {
        token,
        admin: { id: admin.id, username: admin.username, email: admin.email, displayName: admin.displayName },
      };
    },
  }),

  startLoginOtp: defineAction({
    description: "Validates admin credentials and sends a login code to the admin's registered Gmail address through Resend.",
    request: z.object({
      identifier: z.string().trim().min(1).max(120),
      password: z.string().min(1).max(200),
      email: z.string().trim().email().max(255),
    }),
    response: z.object({
      challengeToken: z.string(),
      maskedEmail: z.string(),
      expiresInMinutes: z.number(),
    }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const admins = await db.select().from(schema.admins);
      const ident = args.identifier.toLowerCase();
      const admin = admins.find(
        (a) => a.username.toLowerCase() === ident || a.email.toLowerCase() === ident,
      );
      if (!admin || (await hashSecret(args.password, admin.passwordSalt)) !== admin.passwordHash) {
        throw new Error("Invalid username or password.");
      }
      if (args.email.toLowerCase() !== admin.email.trim().toLowerCase()) {
        throw new Error("The Gmail address must match the email saved for this admin account.");
      }

      const now = new Date();
      const [recent] = await db
        .select()
        .from(schema.loginOtpChallenges)
        .where(eq(schema.loginOtpChallenges.adminId, admin.id))
        .limit(1);
      if (recent && now.getTime() - recent.lastSentAt.getTime() < 30_000) {
        throw new Error("Please wait 30 seconds before requesting another login code.");
      }

      const challengeToken = randomHex(32);
      const challengeTokenHash = await sha256Hex(challengeToken);
      const code = generateLoginOtp();
      const otpSalt = randomHex(16);
      const otpHash = await hashSecret(code, otpSalt);
      await sendLoginOtpEmail(admin.email, code);

      await db.delete(schema.loginOtpChallenges).where(eq(schema.loginOtpChallenges.adminId, admin.id));
      await db.insert(schema.loginOtpChallenges).values({
        challengeTokenHash,
        adminId: admin.id,
        otpHash,
        otpSalt,
        attempts: 0,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        lastSentAt: now,
      });
      return { challengeToken, maskedEmail: maskEmail(admin.email), expiresInMinutes: 5 };
    },
  }),

  verifyLoginOtp: defineAction({
    description: "Verifies an emailed admin login code and issues the admin session token.",
    request: z.object({
      challengeToken: z.string().min(32).max(128),
      otp: z.string().trim().regex(/^\d{6}$/, "Enter the six-digit verification code."),
    }),
    response: z.object({ token: z.string(), user: adminShape }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const challengeTokenHash = await sha256Hex(args.challengeToken);
      const [challenge] = await db
        .select()
        .from(schema.loginOtpChallenges)
        .where(eq(schema.loginOtpChallenges.challengeTokenHash, challengeTokenHash))
        .limit(1);
      if (!challenge) throw new Error("This login code is invalid or expired. Please log in again.");
      if (challenge.expiresAt.getTime() <= Date.now()) {
        await db.delete(schema.loginOtpChallenges).where(eq(schema.loginOtpChallenges.id, challenge.id));
        throw new Error("This login code has expired. Please request a new one.");
      }
      if (challenge.attempts >= 5) {
        await db.delete(schema.loginOtpChallenges).where(eq(schema.loginOtpChallenges.id, challenge.id));
        throw new Error("Too many incorrect codes. Please log in again.");
      }
      if ((await hashSecret(args.otp, challenge.otpSalt)) !== challenge.otpHash) {
        const attempts = challenge.attempts + 1;
        if (attempts >= 5) {
          await db.delete(schema.loginOtpChallenges).where(eq(schema.loginOtpChallenges.id, challenge.id));
          throw new Error("Too many incorrect codes. Please log in again.");
        }
        await db.update(schema.loginOtpChallenges).set({ attempts }).where(eq(schema.loginOtpChallenges.id, challenge.id));
        throw new Error(`Incorrect code. ${5 - attempts} attempt${5 - attempts === 1 ? "" : "s"} left.`);
      }

      const [admin] = await db.select().from(schema.admins).where(eq(schema.admins.id, challenge.adminId)).limit(1);
      await db.delete(schema.loginOtpChallenges).where(eq(schema.loginOtpChallenges.id, challenge.id));
      if (!admin) throw new Error("Admin account not found.");
      const token = await createSession(ctx, admin.id);
      await logActivity(ctx, admin.displayName, "login", `${admin.username} logged in with email verification.`);
      return { token, user: { id: admin.id, username: admin.username, email: admin.email, displayName: admin.displayName } };
    },
  }),

  resendLoginOtp: defineAction({
    description: "Resends the active admin login code to the registered email address through Resend.",
    request: z.object({ challengeToken: z.string().min(32).max(128) }),
    response: z.object({ maskedEmail: z.string(), expiresInMinutes: z.number() }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const challengeTokenHash = await sha256Hex(args.challengeToken);
      const [challenge] = await db
        .select()
        .from(schema.loginOtpChallenges)
        .where(eq(schema.loginOtpChallenges.challengeTokenHash, challengeTokenHash))
        .limit(1);
      if (!challenge || challenge.expiresAt.getTime() <= Date.now()) {
        throw new Error("This login session has expired. Please log in again.");
      }
      const now = new Date();
      if (now.getTime() - challenge.lastSentAt.getTime() < 30_000) {
        throw new Error("Please wait 30 seconds before requesting another login code.");
      }
      const [admin] = await db.select().from(schema.admins).where(eq(schema.admins.id, challenge.adminId)).limit(1);
      if (!admin) throw new Error("Admin account not found.");
      const code = generateLoginOtp();
      const otpSalt = randomHex(16);
      const otpHash = await hashSecret(code, otpSalt);
      await sendLoginOtpEmail(admin.email, code);
      await db
        .update(schema.loginOtpChallenges)
        .set({ otpHash, otpSalt, attempts: 0, expiresAt: new Date(now.getTime() + 5 * 60_000), lastSentAt: now })
        .where(eq(schema.loginOtpChallenges.id, challenge.id));
      return { maskedEmail: maskEmail(admin.email), expiresInMinutes: 5 };
    },
  }),

  logout: defineAction({
    description: "Ends the current admin session.",
    request: z.object({ token: tokenField }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, await sha256Hex(args.token)));
      return { ok: true };
    },
  }),

  me: defineAction({
    description: "Returns the logged-in administrator for a session token.",
    request: z.object({ token: tokenField }),
    response: z.object({ admin: adminShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      return { admin: { id: admin.id, username: admin.username, email: admin.email, displayName: admin.displayName } };
    },
  }),

  forgotPassword: defineAction({
    description: "Resets the admin password when the correct recovery phrase is provided.",
    request: z.object({
      identifier: z.string().trim().min(1).max(120),
      recoveryPhrase: z.string().min(1).max(200),
      newPassword: z.string().min(8).max(200),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const admins = await db.select().from(schema.admins);
      const ident = args.identifier.toLowerCase();
      const admin = admins.find(
        (a) => a.username.toLowerCase() === ident || a.email.toLowerCase() === ident,
      );
      if (!admin) throw new Error("No admin account matches that username or email.");
      const hash = await hashSecret(args.recoveryPhrase.trim(), admin.recoverySalt);
      if (hash !== admin.recoveryHash) throw new Error("Recovery phrase is incorrect.");
      const salt = randomHex(16);
      await db
        .update(schema.admins)
        .set({ passwordSalt: salt, passwordHash: await hashSecret(args.newPassword, salt), updatedAt: new Date() })
        .where(eq(schema.admins.id, admin.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.adminId, admin.id));
      await logActivity(ctx, admin.displayName, "password-reset", "Password reset using recovery phrase.");
      return { ok: true };
    },
  }),

  adminDashboard: defineAction({
    description: "Returns admin dashboard statistics, today's result, settings, and recent activity.",
    request: z.object({ token: tokenField }),
    response: z.object({
      todayDate: z.string(),
      todayResult: resultShape.nullable(),
      totalPublished: z.number(),
      scheduledCount: z.number(),
      draftCount: z.number(),
      historicalCount: z.number(),
      lastPublishedDate: z.string().nullable(),
      recentActivity: z.array(activityShape),
      settings: settingsShape,
      sampleData: z.object({
        results: z.number(),
        guessing: z.number(),
        dailyChart: z.number(),
        yearChart: z.number(),
        roller: z.number(),
        total: z.number(),
        visible: z.number(),
      }),
    }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.results).orderBy(desc(schema.results.resultDate));
      const now = Date.now();
      const visible = rows.filter((r) => isVisible(r, now));
      const todayDate = dateInTimezone(s.timezone);
      const today = rows.find((r) => r.resultDate === todayDate) ?? null;
      const sampleResults = rows.filter((r) => r.isSample === 1);
      const sampleGuessing = (await db.select().from(schema.guessingNumbers)).filter(
        (r) => r.isSample === 1,
      );
      const sampleDaily = (await db.select().from(schema.dailyChartEntries)).filter(
        (r) => r.isSample === 1,
      );
      const sampleYearChart = (await db.select().from(schema.yearChartEntries)).filter(
        (r) => r.isSample === 1,
      );
      const sampleRoller = (await db.select().from(schema.rollerResults)).filter(
        (r) => r.isSample === 1,
      );
      const activity = await db
        .select()
        .from(schema.activityLog)
        .orderBy(desc(schema.activityLog.id))
        .limit(10);
      return {
        todayDate,
        todayResult: today ? toResult(today) : null,
        totalPublished: visible.length,
        scheduledCount: rows.filter((r) => r.status === "scheduled" && r.publishAt && r.publishAt.getTime() > now).length,
        draftCount: rows.filter((r) => r.status === "draft" || r.status === "unpublished").length,
        historicalCount: visible.filter((r) => r.resultDate < todayDate).length,
        lastPublishedDate: visible[0]?.resultDate ?? null,
        recentActivity: activity.map((a) => ({
          id: a.id,
          adminName: a.adminName,
          action: a.action,
          details: a.details,
          createdAt: a.createdAt.toISOString(),
        })),
        settings: toSettings(s),
        sampleData: {
          results: sampleResults.length,
          guessing: sampleGuessing.length,
          dailyChart: sampleDaily.length,
          yearChart: sampleYearChart.length,
          roller: sampleRoller.length,
          total:
            sampleResults.length +
            sampleGuessing.length +
            sampleDaily.length +
            sampleYearChart.length +
            sampleRoller.length,
          visible:
            sampleResults.filter((r) => isVisible(r, now)).length +
            sampleGuessing.filter((r) => r.isPublished === 1).length +
            sampleDaily.filter((r) => r.isPublished === 1).length +
            sampleYearChart.filter((r) => r.isPublished === 1).length +
            sampleRoller.filter((r) => rollerLive(r, now)).length,
        },
      };
    },
  }),

  listResults: defineAction({
    description: "Lists all results for the admin, including drafts and scheduled records, with optional filters.",
    request: z.object({
      token: tokenField,
      year: z.number().int().min(2000).max(2100).nullable().default(null),
      month: z.number().int().min(1).max(12).nullable().default(null),
      searchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      status: z.enum(["all", "draft", "scheduled", "published", "unpublished"]).default("all"),
    }),
    response: z.object({ items: z.array(resultShape) }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      let rows = await db.select().from(schema.results).orderBy(desc(schema.results.resultDate));
      if (args.status !== "all") rows = rows.filter((r) => r.status === args.status);
      if (args.searchDate) rows = rows.filter((r) => r.resultDate === args.searchDate);
      if (args.year) rows = rows.filter((r) => Number(r.resultDate.slice(0, 4)) === args.year);
      if (args.month) rows = rows.filter((r) => Number(r.resultDate.slice(5, 7)) === args.month);
      return { items: rows.map(toResult) };
    },
  }),

  saveResult: defineAction({
    description: "Creates or edits a result (draw name/code/time, six-digit number, optional 1st/2nd/3rd prize tiers) as draft, scheduled, or published; one result per date.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive().nullable().default(null),
      resultDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      number: z.string().regex(/^\d{6}$/, "Enter exactly six digits."),
      drawName: z.string().trim().min(1, "Enter the draw name.").max(80),
      drawCode: z.string().trim().min(1, "Enter the draw code.").max(20)
        .regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/, "Draw code may use letters, numbers, and dashes."),
      drawTime: z.enum(RESULT_TIMES).nullable().default(null),
      firstPrizeAmount: z.number().int().min(0).max(999999999999).nullable().default(null),
      firstPrizeTicket: z.string().trim().max(30)
        .regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/, "Ticket may use letters, numbers, spaces, and dashes.")
        .nullable().default(null),
      secondPrizeAmount: z.number().int().min(0).max(999999999999).nullable().default(null),
      secondPrizeTicket: z.string().trim().max(30)
        .regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/, "Ticket may use letters, numbers, spaces, and dashes.")
        .nullable().default(null),
      thirdPrizeAmount: z.number().int().min(0).max(999999999999).nullable().default(null),
      thirdPrizeTicket: z.string().trim().max(30)
        .regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/, "Ticket may use letters, numbers, spaces, and dashes.")
        .nullable().default(null),
      publishAt: z.string().nullable().default(null),
      mode: z.enum(["draft", "schedule", "publish"]),
    }),
    response: z.object({ result: resultShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const publishAt = args.publishAt ? new Date(args.publishAt) : null;
      if (args.mode === "schedule" && !publishAt) {
        throw new Error("Choose a publication date and time to schedule this result.");
      }
      if (publishAt && Number.isNaN(publishAt.getTime())) throw new Error("Publication date/time is invalid.");

      const dupes = await db
        .select()
        .from(schema.results)
        .where(
          args.id
            ? and(eq(schema.results.resultDate, args.resultDate), ne(schema.results.id, args.id))
            : eq(schema.results.resultDate, args.resultDate),
        )
        .limit(1);
      if (dupes.length > 0) {
        throw new Error(`A result already exists for ${args.resultDate}. Edit that record instead.`);
      }

      let status: ResultRow["status"] = "draft";
      let publishedAt: Date | null = null;
      if (args.mode === "publish") {
        if (publishAt && publishAt.getTime() > Date.now()) {
          status = "scheduled";
        } else {
          status = "published";
          publishedAt = new Date();
        }
      } else if (args.mode === "schedule") {
        status = publishAt && publishAt.getTime() <= Date.now() ? "published" : "scheduled";
        if (status === "published") publishedAt = new Date();
      }

      let row: ResultRow | undefined;
      if (args.id) {
        const [existing] = await db.select().from(schema.results).where(eq(schema.results.id, args.id)).limit(1);
        if (!existing) throw new Error("Result not found.");
        await db
          .update(schema.results)
          .set({
            resultDate: args.resultDate,
            number: args.number,
            drawName: args.drawName,
            drawCode: args.drawCode,
            drawTime: args.drawTime,
            firstPrizeAmount: args.firstPrizeAmount,
            firstPrizeTicket: args.firstPrizeTicket,
            secondPrizeAmount: args.secondPrizeAmount,
            secondPrizeTicket: args.secondPrizeTicket,
            thirdPrizeAmount: args.thirdPrizeAmount,
            thirdPrizeTicket: args.thirdPrizeTicket,
            status,
            publishAt,
            // An admin-edited record is real data, no longer a dummy.
            isSample: 0,
            publishedAt: publishedAt ?? existing.publishedAt,
            updatedAt: new Date(),
          })
          .where(eq(schema.results.id, args.id));
        const [updated] = await db.select().from(schema.results).where(eq(schema.results.id, args.id)).limit(1);
        row = updated;
        await logActivity(
          ctx,
          admin.displayName,
          status === "published" ? "publish" : status === "scheduled" ? "schedule" : "edit",
          `${args.drawName} ${args.drawCode} result for ${args.resultDate} (${args.number}) updated — status: ${status}.`,
        );
      } else {
        const [__insertedId3] = await db
          .insert(schema.results)
          .values({
            resultDate: args.resultDate,
            number: args.number,
            drawName: args.drawName,
            drawCode: args.drawCode,
            drawTime: args.drawTime,
            firstPrizeAmount: args.firstPrizeAmount,
            firstPrizeTicket: args.firstPrizeTicket,
            secondPrizeAmount: args.secondPrizeAmount,
            secondPrizeTicket: args.secondPrizeTicket,
            thirdPrizeAmount: args.thirdPrizeAmount,
            thirdPrizeTicket: args.thirdPrizeTicket,
            status,
            publishAt,
            publishedAt,
            createdBy: admin.username,
          })
          .$returningId();
        const [inserted] = await db.select().from(schema.results).where(eq(schema.results.id, __insertedId3?.id ?? -1)).limit(1);
        row = inserted;
        await logActivity(
          ctx,
          admin.displayName,
          status === "published" ? "publish" : status === "scheduled" ? "schedule" : "create",
          `${args.drawName} ${args.drawCode} result for ${args.resultDate} (${args.number}) created — status: ${status}.`,
        );
      }
      if (!row) throw new Error("Could not save the result.");
      ctx.invalidateQueries();
      return { result: toResult(row) };
    },
  }),

  setResultStatus: defineAction({
    description: "Publishes, unpublishes, or returns a result to draft.",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive(),
      status: z.enum(["published", "unpublished", "draft"]),
    }),
    response: z.object({ result: resultShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.results).where(eq(schema.results.id, args.id)).limit(1);
      if (!existing) throw new Error("Result not found.");
      await db
        .update(schema.results)
        .set({
          status: args.status,
          publishedAt: args.status === "published" ? new Date() : existing.publishedAt,
          updatedAt: new Date(),
        })
        .where(eq(schema.results.id, args.id));
      const [updated] = await db.select().from(schema.results).where(eq(schema.results.id, args.id)).limit(1);
      if (!updated) throw new Error("Could not update the result.");
      await logActivity(
        ctx,
        admin.displayName,
        args.status === "published" ? "publish" : args.status,
        `Result for ${existing.resultDate} (${existing.number}) marked ${args.status}.`,
      );
      ctx.invalidateQueries();
      return { result: toResult(updated) };
    },
  }),

  deleteResult: defineAction({
    description: "Deletes a result record and its attached PDF.",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.results).where(eq(schema.results.id, args.id)).limit(1);
      if (!existing) throw new Error("Result not found.");
      if (existing.pdfBlobKey) {
        try {
          await ctx.blobs.delete(existing.pdfBlobKey);
        } catch {
          // record deletion still proceeds
        }
      }
      await db.delete(schema.results).where(eq(schema.results.id, args.id));
      await logActivity(
        ctx,
        admin.displayName,
        "delete",
        `Result for ${existing.resultDate} (${existing.number}) deleted.`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadPdf: defineAction({
    description: "Uploads or replaces the PDF document attached to a result date.",
    request: z.object({
      token: tokenField,
      resultId: z.number().int().positive(),
      fileName: z.string().trim().min(1).max(200),
      dataBase64: z.string().min(1),
    }),
    response: z.object({ result: resultShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      if (!args.fileName.toLowerCase().endsWith(".pdf")) {
        throw new Error("Only PDF files are allowed.");
      }
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (bytes.length > 10 * 1024 * 1024) throw new Error("PDF is too large (maximum 10 MB).");
      const header = String.fromCharCode(...bytes.slice(0, 5));
      if (header !== "%PDF-") throw new Error("That file is not a valid PDF.");
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.results).where(eq(schema.results.id, args.resultId)).limit(1);
      if (!existing) throw new Error("Result not found. Save the result before attaching a PDF.");
      const key = `results/${existing.resultDate}-${randomHex(6)}.pdf`;
      await ctx.blobs.put(key, bytes, { contentType: "application/pdf" });
      if (existing.pdfBlobKey) {
        try {
          await ctx.blobs.delete(existing.pdfBlobKey);
        } catch {
          // replaced document cleanup is best-effort
        }
      }
      await db
        .update(schema.results)
        .set({ pdfBlobKey: key, pdfName: args.fileName, pdfSize: bytes.length, updatedAt: new Date() })
        .where(eq(schema.results.id, args.resultId));
      const [updated] = await db.select().from(schema.results).where(eq(schema.results.id, args.resultId)).limit(1);
      if (!updated) throw new Error("Could not attach the PDF.");
      await logActivity(
        ctx,
        admin.displayName,
        existing.pdfBlobKey ? "pdf-replace" : "pdf-upload",
        `PDF "${args.fileName}" attached to result ${existing.resultDate}.`,
      );
      ctx.invalidateQueries();
      return { result: toResult(updated) };
    },
  }),

  deletePdf: defineAction({
    description: "Removes the PDF document attached to a result.",
    request: z.object({ token: tokenField, resultId: z.number().int().positive() }),
    response: z.object({ result: resultShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.results).where(eq(schema.results.id, args.resultId)).limit(1);
      if (!existing) throw new Error("Result not found.");
      if (existing.pdfBlobKey) {
        try {
          await ctx.blobs.delete(existing.pdfBlobKey);
        } catch {
          // record update still proceeds
        }
      }
      await db
        .update(schema.results)
        .set({ pdfBlobKey: null, pdfName: null, pdfSize: null, updatedAt: new Date() })
        .where(eq(schema.results.id, args.resultId));
      const [updated] = await db.select().from(schema.results).where(eq(schema.results.id, args.resultId)).limit(1);
      if (!updated) throw new Error("Could not remove the PDF.");
      await logActivity(ctx, admin.displayName, "pdf-delete", `PDF removed from result ${existing.resultDate}.`);
      ctx.invalidateQueries();
      return { result: toResult(updated) };
    },
  }),

  updateCountdown: defineAction({
    description: "Updates the public countdown target, timezone, and enabled state.",
    request: z.object({
      token: tokenField,
      enabled: z.boolean(),
      targetAt: z.string().nullable(),
      timezone: z.string().trim().min(1).max(60),
    }),
    response: z.object({ settings: settingsShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      try {
        new Intl.DateTimeFormat("en", { timeZone: args.timezone });
      } catch {
        throw new Error("That timezone is not recognised. Use an IANA name such as Asia/Kolkata.");
      }
      const target = args.targetAt ? new Date(args.targetAt) : null;
      if (target && Number.isNaN(target.getTime())) throw new Error("Countdown date/time is invalid.");
      if (args.enabled && !target) throw new Error("Set a countdown date and time, or disable the countdown.");
      if (target) {
        // The countdown announces a result, so it must land on one of the
        // six Nalla Neram result timings in the chosen timezone.
        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: args.timezone, hour: "2-digit", minute: "2-digit", hour12: false,
        }).format(target);
        const hhmm = parts.startsWith("24:") ? `00:${parts.slice(3)}` : parts;
        if (!(RESULT_TIMES as readonly string[]).includes(hhmm)) {
          throw new Error("Countdown time must be one of the result timings: 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, or 8:10 PM.");
        }
      }
      const db = ctx.db<typeof schema>();
      await getSettings(ctx);
      await db
        .update(schema.settings)
        .set({
          countdownEnabled: args.enabled ? 1 : 0,
          countdownTargetAt: target,
          timezone: args.timezone,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      const [updated] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
      if (!updated) throw new Error("Could not update countdown settings.");
      await logActivity(
        ctx,
        admin.displayName,
        "schedule-change",
        `Countdown ${args.enabled ? `set to ${target?.toISOString()} (${args.timezone})` : "disabled"}.`,
      );
      ctx.invalidateQueries();
      return { settings: toSettings(updated) };
    },
  }),

  updateSettings: defineAction({
    description: "Updates admin profile, branding, publication defaults, and archive configuration.",
    request: z.object({
      token: tokenField,
      displayName: z.string().trim().min(1).max(80),
      email: z.string().trim().email().max(120),
      siteName: z.string().trim().min(1).max(80),
      tagline: z.string().trim().max(160),
      defaultPublishTime: z.enum(RESULT_TIMES),
      archiveYears: z.number().int().min(1).max(10),
    }),
    response: z.object({ admin: adminShape, settings: settingsShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.admins)
        .set({ displayName: args.displayName, email: args.email, updatedAt: new Date() })
        .where(eq(schema.admins.id, admin.id));
      const [updatedAdmin] = await db.select().from(schema.admins).where(eq(schema.admins.id, admin.id)).limit(1);
      await getSettings(ctx);
      await db
        .update(schema.settings)
        .set({
          siteName: args.siteName,
          tagline: args.tagline,
          defaultPublishTime: args.defaultPublishTime,
          archiveYears: args.archiveYears,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      const [updatedSettings] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
      if (!updatedAdmin || !updatedSettings) throw new Error("Could not save settings.");
      await logActivity(ctx, updatedAdmin.displayName, "settings", "Profile / website settings updated.");
      ctx.invalidateQueries();
      return {
        admin: {
          id: updatedAdmin.id,
          username: updatedAdmin.username,
          email: updatedAdmin.email,
          displayName: updatedAdmin.displayName,
        },
        settings: toSettings(updatedSettings),
      };
    },
  }),

  changePassword: defineAction({
    description: "Changes the admin password after verifying the current one.",
    request: z.object({
      token: tokenField,
      currentPassword: z.string().min(1).max(200),
      newPassword: z.string().min(8).max(200),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      if ((await hashSecret(args.currentPassword, admin.passwordSalt)) !== admin.passwordHash) {
        throw new Error("Current password is incorrect.");
      }
      const salt = randomHex(16);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.admins)
        .set({ passwordSalt: salt, passwordHash: await hashSecret(args.newPassword, salt), updatedAt: new Date() })
        .where(eq(schema.admins.id, admin.id));
      await logActivity(ctx, admin.displayName, "password-change", "Admin password changed.");
      return { ok: true };
    },
  }),

  setRecoveryPhrase: defineAction({
    description: "Sets the recovery phrase used by the forgot-password flow.",
    request: z.object({
      token: tokenField,
      currentPassword: z.string().min(1).max(200),
      phrase: z.string().trim().min(6).max(200),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      if ((await hashSecret(args.currentPassword, admin.passwordSalt)) !== admin.passwordHash) {
        throw new Error("Current password is incorrect.");
      }
      const salt = randomHex(16);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.admins)
        .set({ recoverySalt: salt, recoveryHash: await hashSecret(args.phrase, salt), updatedAt: new Date() })
        .where(eq(schema.admins.id, admin.id));
      await logActivity(ctx, admin.displayName, "settings", "Recovery phrase updated.");
      return { ok: true };
    },
  }),

  listActivity: defineAction({
    description: "Lists recent administrative activity with admin name and timestamp.",
    request: z.object({ token: tokenField, limit: z.number().int().min(1).max(200).default(50) }),
    response: z.object({ items: z.array(activityShape) }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.activityLog)
        .orderBy(desc(schema.activityLog.id))
        .limit(args.limit);
      return {
        items: rows.map((a) => ({
          id: a.id,
          adminName: a.adminName,
          action: a.action,
          details: a.details,
          createdAt: a.createdAt.toISOString(),
        })),
      };
    },
  }),

  getYearCharts: defineAction({
    description: "Returns both DATE x JAN–DEC year charts for a year: the Kerala Lottery year chart and the Nalla Neram year chart (admin-entered numbers; dummy numbers flagged isSample and marked Dummy in Admin only, with no public label). A real published Nalla Neram result wins over its year-chart entry and links to the full result.",
    request: z.object({ year: z.number().int().min(2000).max(2100) }),
    response: z.object({
      year: z.number(),
      years: z.array(z.number()),
      kerala: z.array(yearChartEntryShape),
      nallaNeram: z.array(
        z.object({
          entryDate: z.string(),
          number: z.string(),
          timings: z.array(timingNumberShape),
          isSample: z.boolean(),
          resultId: z.number().nullable(),
          drawName: z.string(),
          drawCode: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const allEntries = await db.select().from(schema.yearChartEntries);
      const entries = allEntries.filter(
        (r) => r.isPublished === 1 && Number(r.entryDate.slice(0, 4)) === args.year,
      );
      const rows = await db.select().from(schema.results).orderBy(desc(schema.results.resultDate));
      const visible = rows.filter((r) => isVisible(r));
      const currentYear = Number(dateInTimezone(s.timezone).slice(0, 4));
      const years = [
        ...new Set([
          currentYear,
          ...visible.map((r) => Number(r.resultDate.slice(0, 4))),
          ...allEntries.map((r) => Number(r.entryDate.slice(0, 4))),
        ]),
      ].sort((a, b) => b - a);
      const nallaByDate = nallaNeramChartByDate(allEntries, rows, args.year);
      return {
        year: args.year,
        years,
        kerala: entries.filter((r) => r.chart === "kerala").map(toYearChartEntry),
        nallaNeram: [...nallaByDate.values()].sort((a, b) => a.entryDate.localeCompare(b.entryDate)),
      };
    },
  }),

  listYearChartAdmin: defineAction({
    description: "Lists year-chart entries for one chart (kerala or nalla_neram) and one month, including hidden rows and dummy numbers, for the admin editor.",
    request: z.object({
      token: tokenField,
      chart: z.enum(["kerala", "nalla_neram"]),
      year: z.number().int().min(2000).max(2100),
      month: z.number().int().min(1).max(12),
    }),
    response: z.object({ items: z.array(yearChartEntryShape) }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const prefix = `${args.year}-${String(args.month).padStart(2, "0")}-`;
      const rows = (await db.select().from(schema.yearChartEntries)).filter(
        (r) => r.chart === args.chart && r.entryDate.startsWith(prefix),
      );
      return { items: rows.map(toYearChartEntry).sort((a, b) => a.entryDate.localeCompare(b.entryDate)) };
    },
  }),

  saveYearChartEntry: defineAction({
    description: "Adds or updates the six-digit year-chart number for one date on the kerala or nalla_neram chart (publish or hide); editing a dummy number turns it into real data.",
    request: z.object({
      token: tokenField,
      chart: z.enum(["kerala", "nalla_neram"]),
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      number: z.string().trim().regex(/^(\d{6})?$/, "Enter exactly 6 digits (leading zeros are kept).").default(""),
      /* Nalla Neram: six timing numbers (blank = not published).
         Kerala uses `number` only. */
      timings: z.array(z.string().trim().regex(/^(\d{6})?$/, "Each timing number must be exactly 6 digits, or blank.")).length(6).nullable().default(null),
      isPublished: z.boolean(),
    }),
    response: z.object({ entry: yearChartEntryShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      if (!isRealDate(args.entryDate)) throw new Error("That is not a real calendar date.");
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.yearChartEntries)
        .where(
          and(
            eq(schema.yearChartEntries.chart, args.chart),
            eq(schema.yearChartEntries.entryDate, args.entryDate),
          ),
        )
        .limit(1);
      const timingValues = args.chart === "nalla_neram"
        ? (args.timings ?? [args.number, "", "", "", "", ""])
        : null;
      if (args.chart === "kerala" && !args.number) throw new Error("Enter exactly 6 digits (leading zeros are kept).");
      if (timingValues && !timingValues.some(Boolean)) throw new Error("Enter at least one timing number (exactly 6 digits each).");
      const values = {
        number: timingValues ? (timingValues[0] || timingValues.find(Boolean)!) : args.number,
        slot1100: timingValues ? (timingValues[0] || null) : null,
        slot1310: timingValues ? (timingValues[1] || null) : null,
        slot1410: timingValues ? (timingValues[2] || null) : null,
        slot1710: timingValues ? (timingValues[3] || null) : null,
        slot1810: timingValues ? (timingValues[4] || null) : null,
        slot2010: timingValues ? (timingValues[5] || null) : null,
        isPublished: args.isPublished ? 1 : 0,
        isSample: 0,
        updatedAt: new Date(),
      };
      let row: YearChartEntryRow | undefined;
      if (existing) {
        await db
          .update(schema.yearChartEntries)
          .set(values)
          .where(eq(schema.yearChartEntries.id, existing.id));
        const [updated] = await db.select().from(schema.yearChartEntries).where(eq(schema.yearChartEntries.id, existing.id)).limit(1);
        row = updated;
      } else {
        const [__insertedId11] = await db
          .insert(schema.yearChartEntries)
          .values({ chart: args.chart, entryDate: args.entryDate, ...values, createdBy: admin.username })
          .$returningId();
        const [inserted] = await db.select().from(schema.yearChartEntries).where(eq(schema.yearChartEntries.id, __insertedId11?.id ?? -1)).limit(1);
        row = inserted;
      }
      if (!row) throw new Error("Could not save the year-chart number.");
      await logActivity(
        ctx,
        admin.displayName,
        "year-chart",
        `${args.chart === "kerala" ? "Kerala Lottery" : "Nalla Neram"} year chart ${args.entryDate} saved (${timingValues ? timingValues.map((n, i) => `${rollerSlotLabel(RESULT_TIMES[i]!)} ${n || "******"}`).join(", ") : args.number}) — ${args.isPublished ? "published" : "hidden"}.`,
      );
      ctx.invalidateQueries();
      return { entry: toYearChartEntry(row) };
    },
  }),

  deleteYearChartEntry: defineAction({
    description: "Deletes the year-chart number for one date on the kerala or nalla_neram chart.",
    request: z.object({
      token: tokenField,
      chart: z.enum(["kerala", "nalla_neram"]),
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.yearChartEntries)
        .where(
          and(
            eq(schema.yearChartEntries.chart, args.chart),
            eq(schema.yearChartEntries.entryDate, args.entryDate),
          ),
        )
        .limit(1);
      if (!existing) throw new Error("No year-chart number exists for that date.");
      await db.delete(schema.yearChartEntries).where(eq(schema.yearChartEntries.id, existing.id));
      await logActivity(
        ctx,
        admin.displayName,
        "year-chart-delete",
        `${args.chart === "kerala" ? "Kerala Lottery" : "Nalla Neram"} year chart ${args.entryDate} deleted.`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* One-time seed (post-submit): dummy numbers for both year
     charts, once ever (yearChartSampleSeeded flag). If the admin later
     hides/deletes dummy entries they never come back on their own; the
     dashboard Load dummy data button can top them up again. */
  seedYearChartSamples: defineAction({
    description: "One-time seed: fills the Kerala Lottery and Nalla Neram year charts with dummy numbers from 1 January to today for dates with no entry yet. Never overwrites real data and runs only once ever.",
    request: z.object({}),
    response: z.object({ inserted: z.number(), alreadySeeded: z.boolean() }),
    async handler(ctx) {
      const s = await getSettings(ctx);
      if (s.yearChartSampleSeeded === 1) return { inserted: 0, alreadySeeded: true };
      const db = ctx.db<typeof schema>();
      const today = dateInTimezone(s.timezone);
      const { inserted } = await insertYearChartSamples(ctx, today);
      await db
        .update(schema.settings)
        .set({ yearChartSampleSeeded: 1, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      await logActivity(
        ctx,
        "Dummy data",
        "dummy-data",
        `Year-chart dummy numbers loaded for Kerala Lottery and Nalla Neram charts (${inserted} dates).`,
      );
      ctx.invalidateQueries();
      return { inserted, alreadySeeded: false };
    },
  }),

  saveYearChartMonth: defineAction({
    description: "Bulk-saves a whole month of year-chart numbers for the kerala or nalla_neram chart: each entry adds/updates that date (blank number deletes it), with per-date publish/hide; admin-saved numbers are real data, no longer dummy.",
    request: z.object({
      token: tokenField,
      chart: z.enum(["kerala", "nalla_neram"]),
      entries: z
        .array(
          z.object({
            entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            number: z.string().trim().regex(/^(\d{6})?$/, "Each number must be exactly 6 digits, or blank to delete.").default(""),
            timings: z.array(z.string().trim().regex(/^(\d{6})?$/, "Each timing number must be exactly 6 digits, or blank.")).length(6).nullable().default(null),
            isPublished: z.boolean(),
          }),
        )
        .min(1)
        .max(31),
    }),
    response: z.object({ saved: z.number(), deleted: z.number() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      let saved = 0;
      let deleted = 0;
      for (const e of args.entries) {
        if (!isRealDate(e.entryDate)) throw new Error(`${e.entryDate} is not a real calendar date.`);
        const [existing] = await db
          .select()
          .from(schema.yearChartEntries)
          .where(
            and(
              eq(schema.yearChartEntries.chart, args.chart),
              eq(schema.yearChartEntries.entryDate, e.entryDate),
            ),
          )
          .limit(1);
        const timingValues = args.chart === "nalla_neram" ? (e.timings ?? [e.number, "", "", "", "", ""]) : null;
        const hasNumber = timingValues ? timingValues.some(Boolean) : Boolean(e.number);
        if (!hasNumber) {
          if (existing) {
            await db.delete(schema.yearChartEntries).where(eq(schema.yearChartEntries.id, existing.id));
            deleted++;
          }
          continue;
        }
        const values = {
          number: timingValues ? (timingValues[0] || timingValues.find(Boolean)!) : e.number,
          slot1100: timingValues ? (timingValues[0] || null) : null,
          slot1310: timingValues ? (timingValues[1] || null) : null,
          slot1410: timingValues ? (timingValues[2] || null) : null,
          slot1710: timingValues ? (timingValues[3] || null) : null,
          slot1810: timingValues ? (timingValues[4] || null) : null,
          slot2010: timingValues ? (timingValues[5] || null) : null,
          isPublished: e.isPublished ? 1 : 0,
          isSample: 0,
          updatedAt: new Date(),
        };
        if (existing) {
          /* Skip untouched dummy rows the admin did not change, so a bulk
             save does not silently turn dummy numbers into real data. */
          const existingTimings = yearTimings(existing).map((t) => t.number ?? "");
          const unchanged = timingValues
            ? existingTimings.every((n, i) => n === timingValues[i])
            : existing.number === e.number;
          if (existing.isSample === 1 && unchanged && (existing.isPublished === 1) === e.isPublished) {
            continue;
          }
          await db.update(schema.yearChartEntries).set(values).where(eq(schema.yearChartEntries.id, existing.id));
        } else {
          await db.insert(schema.yearChartEntries).values({
            chart: args.chart, entryDate: e.entryDate, ...values, createdBy: admin.username,
          });
        }
        saved++;
      }
      await logActivity(
        ctx,
        admin.displayName,
        "year-chart-bulk",
        `${args.chart === "kerala" ? "Kerala Lottery" : "Nalla Neram"} year chart bulk month save (${saved} saved, ${deleted} deleted).`,
      );
      ctx.invalidateQueries();
      return { saved, deleted };
    },
  }),

  setYearChartSampleVisibility: defineAction({
    description: "Hides or shows every dummy number in both year charts (Kerala Lottery and Nalla Neram) in one click; real numbers are untouched.",
    request: z.object({ token: tokenField, visible: z.boolean() }),
    response: z.object({ updated: z.number() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const dummyEntries = (await db.select().from(schema.yearChartEntries)).filter((r) => r.isSample === 1);
      for (const r of dummyEntries) {
        await db
          .update(schema.yearChartEntries)
          .set({ isPublished: args.visible ? 1 : 0, updatedAt: new Date() })
          .where(eq(schema.yearChartEntries.id, r.id));
      }
      await logActivity(
        ctx,
        admin.displayName,
        "year-chart-dummy",
        `Year-chart dummy numbers ${args.visible ? "shown" : "hidden"} (${dummyEntries.length} entries).`,
      );
      ctx.invalidateQueries();
      return { updated: dummyEntries.length };
    },
  }),

  deleteYearChartSamples: defineAction({
    description: "Permanently deletes every dummy number in both year charts (Kerala Lottery and Nalla Neram); real numbers are untouched and dummies are not re-seeded automatically.",
    request: z.object({ token: tokenField }),
    response: z.object({ deleted: z.number() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const dummyEntries = (await db.select().from(schema.yearChartEntries)).filter((r) => r.isSample === 1);
      await db.delete(schema.yearChartEntries).where(eq(schema.yearChartEntries.isSample, 1));
      await logActivity(
        ctx,
        admin.displayName,
        "year-chart-dummy",
        `Year-chart dummy numbers deleted (${dummyEntries.length} entries removed).`,
      );
      ctx.invalidateQueries();
      return { deleted: dummyEntries.length };
    },
  }),

  getGuessingAdmin: defineAction({
    description: "Returns the guessing numbers saved for one portal (nalla_neram or kerala) and date (published or hidden) for the admin editor.",
    request: z.object({
      token: tokenField,
      portal: guessingPortal.default("nalla_neram"),
      guessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ guessing: guessingShape.nullable() }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.guessingNumbers)
        .where(
          and(
            eq(schema.guessingNumbers.portal, args.portal),
            eq(schema.guessingNumbers.guessDate, args.guessDate),
          ),
        )
        .limit(1);
      return { guessing: row ? toGuessing(row) : null };
    },
  }),

  listGuessingAdmin: defineAction({
    description: "Lists recent guessing-number sets by date for one portal (nalla_neram or kerala) for the admin.",
    request: z.object({ token: tokenField, portal: guessingPortal.default("nalla_neram") }),
    response: z.object({ items: z.array(guessingShape) }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.guessingNumbers)
        .where(eq(schema.guessingNumbers.portal, args.portal))
        .orderBy(desc(schema.guessingNumbers.guessDate))
        .limit(30);
      return { items: rows.map(toGuessing) };
    },
  }),

  saveGuessing: defineAction({
    description: "Sets or edits the ordered two-digit guessing numbers for one portal (nalla_neram or kerala) and date and whether they are published on the public page.",
    request: z.object({
      token: tokenField,
      portal: guessingPortal.default("nalla_neram"),
      guessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      numbers: z
        .array(z.string().regex(/^\d{2}$/, "Each guessing number must be two digits, 00 to 99."))
        .min(1, "Add at least one guessing number, or clear this date instead.")
        .max(40, "At most 40 guessing numbers per date."),
      isPublished: z.boolean(),
    }),
    response: z.object({ guessing: guessingShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.guessingNumbers)
        .where(
          and(
            eq(schema.guessingNumbers.portal, args.portal),
            eq(schema.guessingNumbers.guessDate, args.guessDate),
          ),
        )
        .limit(1);
      let row: GuessingRow | undefined;
      if (existing) {
        await db
          .update(schema.guessingNumbers)
          .set({
            numbers: JSON.stringify(args.numbers),
            isPublished: args.isPublished ? 1 : 0,
            isSample: 0,
            updatedAt: new Date(),
          })
          .where(eq(schema.guessingNumbers.id, existing.id));
        const [updated] = await db.select().from(schema.guessingNumbers).where(eq(schema.guessingNumbers.id, existing.id)).limit(1);
        row = updated;
      } else {
        const [__insertedId13] = await db
          .insert(schema.guessingNumbers)
          .values({
            portal: args.portal,
            guessDate: args.guessDate,
            numbers: JSON.stringify(args.numbers),
            isPublished: args.isPublished ? 1 : 0,
            createdBy: admin.username,
          })
          .$returningId();
        const [inserted] = await db.select().from(schema.guessingNumbers).where(eq(schema.guessingNumbers.id, __insertedId13?.id ?? -1)).limit(1);
        row = inserted;
      }
      if (!row) throw new Error("Could not save the guessing numbers.");
      await logActivity(
        ctx,
        admin.displayName,
        "guessing-numbers",
        `${guessingPortalLabel(args.portal)} guessing numbers for ${args.guessDate} set (${args.numbers.join(", ")}) — ${args.isPublished ? "published" : "hidden"}.`,
      );
      ctx.invalidateQueries();
      return { guessing: toGuessing(row) };
    },
  }),

  clearGuessing: defineAction({
    description: "Removes the guessing numbers saved for one portal (nalla_neram or kerala) and date.",
    request: z.object({
      token: tokenField,
      portal: guessingPortal.default("nalla_neram"),
      guessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.guessingNumbers)
        .where(
          and(
            eq(schema.guessingNumbers.portal, args.portal),
            eq(schema.guessingNumbers.guessDate, args.guessDate),
          ),
        );
      await logActivity(
        ctx,
        admin.displayName,
        "guessing-numbers",
        `${guessingPortalLabel(args.portal)} guessing numbers for ${args.guessDate} cleared.`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listRollerAdmin: defineAction({
    description: "Admin: returns the roller number and publish time set for each of the six timings (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM) on one date.",
    request: z.object({
      token: tokenField,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ date: z.string(), slots: z.array(rollerShape) }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      if (!isRealDate(args.date)) throw new Error("Please choose a valid date.");
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.rollerResults)
        .where(eq(schema.rollerResults.drawDate, args.date));
      const now = Date.now();
      return {
        date: args.date,
        slots: RESULT_TIMES.map((slot) =>
          toRollerAdmin(slot, args.date, rows.find((r) => r.slot === slot), now),
        ),
      };
    },
  }),

  saveRollerResult: defineAction({
    description: "Admin: sets the six-digit roller number for one timing (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, or 8:10 PM) on one date, together with the time it should appear in the roller — publish now, at the allocated slot time, at a custom time, or keep hidden. The number may be entered before the allocated time; it stays hidden until the chosen publish time.",
    request: z.object({
      token: tokenField,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot: rollerSlot,
      number: z.string().regex(/^\d{6}$/, "Enter exactly 6 digits."),
      publishAt: z.string().datetime().nullable(),
    }),
    response: z.object({ slot: rollerShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      if (!isRealDate(args.date)) throw new Error("Please choose a valid date.");
      const publishAt = args.publishAt ? new Date(args.publishAt) : null;
      if (publishAt && Number.isNaN(publishAt.getTime())) {
        throw new Error("Please choose a valid publish time.");
      }
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.rollerResults)
        .where(
          and(
            eq(schema.rollerResults.drawDate, args.date),
            eq(schema.rollerResults.slot, args.slot),
          ),
        )
        .limit(1);
      /* Saving from Admin makes it real data — a dummy entry edited
         here stops being dummy. */
      if (existing) {
        await db
          .update(schema.rollerResults)
          .set({
            number: args.number,
            publishAt,
            isSample: 0,
            createdBy: admin.displayName,
            updatedAt: new Date(),
          })
          .where(eq(schema.rollerResults.id, existing.id));
      } else {
        await db.insert(schema.rollerResults).values({
          drawDate: args.date,
          slot: args.slot,
          number: args.number,
          publishAt,
          isSample: 0,
          createdBy: admin.displayName,
        });
      }
      const now = Date.now();
      const state = !publishAt
        ? "kept hidden"
        : publishAt.getTime() <= now
          ? "live in the roller now"
          : `scheduled to appear ${publishAt.toISOString()}`;
      await logActivity(
        ctx,
        admin.displayName,
        "roller-result",
        `Roller number for ${args.date} ${rollerSlotLabel(args.slot)} set to ${args.number} (${state}).`,
      );
      ctx.invalidateQueries();
      const [row] = await db
        .select()
        .from(schema.rollerResults)
        .where(
          and(
            eq(schema.rollerResults.drawDate, args.date),
            eq(schema.rollerResults.slot, args.slot),
          ),
        )
        .limit(1);
      return { slot: toRollerAdmin(args.slot, args.date, row, now) };
    },
  }),

  deleteRollerResult: defineAction({
    description: "Admin: deletes the roller number set for one timing on one date, so that timing shows as awaiting again.",
    request: z.object({
      token: tokenField,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot: rollerSlot,
    }),
    response: z.object({ deleted: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.rollerResults)
        .where(
          and(
            eq(schema.rollerResults.drawDate, args.date),
            eq(schema.rollerResults.slot, args.slot),
          ),
        )
        .limit(1);
      if (!existing) return { deleted: false };
      await db.delete(schema.rollerResults).where(eq(schema.rollerResults.id, existing.id));
      await logActivity(
        ctx,
        admin.displayName,
        "roller-result",
        `Roller number for ${args.date} ${rollerSlotLabel(args.slot)} deleted.`,
      );
      ctx.invalidateQueries();
      return { deleted: true };
    },
  }),

  updateHeroBoxes: defineAction({
    description: "Admin: sets the hero roller label (default KL Nalla Neram BR) and the two box values shown under the date line in the hero roller card, or hides the boxes.",
    request: z.object({
      token: tokenField,
      label: z.string().trim().min(1).max(60),
      boxOne: z.string().trim().max(16),
      boxTwo: z.string().trim().max(16),
      enabled: z.boolean(),
    }),
    response: z.object({ settings: settingsShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await getSettings(ctx);
      await db
        .update(schema.settings)
        .set({
          heroLabel: args.label,
          heroBoxOne: args.boxOne,
          heroBoxTwo: args.boxTwo,
          heroBoxesEnabled: args.enabled ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      const [updated] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
      if (!updated) throw new Error("Could not save the hero boxes.");
      await logActivity(
        ctx,
        admin.displayName,
        "hero-boxes",
        `Hero boxes ${args.enabled ? "shown" : "hidden"}: "${args.label}" [${args.boxOne || "—"}] [${args.boxTwo || "—"}].`,
      );
      ctx.invalidateQueries();
      return { settings: toSettings(updated) };
    },
  }),

  getDailyChart: defineAction({
    description: "Returns the Nalla Neram result-chart's published six-digit timing values for the daily chart (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM), plus the years with published entries.",
    request: z.object({
      year: z.number().int().min(2000).max(2100),
      month: z.number().int().min(1).max(12),
    }),
    response: z.object({
      year: z.number(),
      month: z.number(),
      years: z.array(z.number()),
      items: z.array(dailyChartShape),
    }),
    async handler(ctx, args) {
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const entries = await db.select().from(schema.yearChartEntries);
      const results = await db.select().from(schema.results);
      const chartRows = nallaNeramChartByDate(entries, results);
      const currentYear = Number(dateInTimezone(s.timezone).slice(0, 4));
      const years = [
        ...new Set([currentYear, ...[...chartRows.keys()].map((date) => Number(date.slice(0, 4)))]),
      ].sort((a, b) => b - a);
      const prefix = `${args.year}-${String(args.month).padStart(2, "0")}-`;
      return {
        year: args.year,
        month: args.month,
        years,
        items: [...chartRows.values()]
          .filter((row) => row.entryDate.startsWith(prefix))
          .sort((a, b) => a.entryDate.localeCompare(b.entryDate))
          .map((row) => ({
            id: row.id,
            entryDate: row.entryDate,
            slot1100: row.timings[0]?.number ?? null,
            slot1310: row.timings[1]?.number ?? null,
            slot1410: row.timings[2]?.number ?? null,
            slot1710: row.timings[3]?.number ?? null,
            slot1810: row.timings[4]?.number ?? null,
            slot2010: row.timings[5]?.number ?? null,
            isPublished: true,
            isSample: row.isSample,
            updatedAt: row.updatedAt,
          })),
      };
    },
  }),

  listDailyChartAdmin: defineAction({
    description: "Lists all daily chart entries for one month for the admin, including hidden (unpublished) rows.",
    request: z.object({
      token: tokenField,
      year: z.number().int().min(2000).max(2100),
      month: z.number().int().min(1).max(12),
    }),
    response: z.object({ items: z.array(dailyChartShape) }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.dailyChartEntries)
        .orderBy(schema.dailyChartEntries.entryDate);
      const prefix = `${args.year}-${String(args.month).padStart(2, "0")}-`;
      return { items: rows.filter((r) => r.entryDate.startsWith(prefix)).map(toDailyChart) };
    },
  }),

  saveDailyChartEntry: defineAction({
    description: "Adds or updates the six daily chart numbers (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM) for a date; a null slot clears that timing, and hidden rows never appear publicly.",
    request: z.object({
      token: tokenField,
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot1100: z.string().regex(/^\d{3}$/, "11:00 AM number must be exactly three digits.").nullable().default(null),
      slot1310: z.string().regex(/^\d{3}$/, "1:10 PM number must be exactly three digits.").nullable().default(null),
      slot1410: z.string().regex(/^\d{3}$/, "2:10 PM number must be exactly three digits.").nullable().default(null),
      slot1710: z.string().regex(/^\d{3}$/, "5:10 PM number must be exactly three digits.").nullable().default(null),
      slot1810: z.string().regex(/^\d{3}$/, "6:10 PM number must be exactly three digits.").nullable().default(null),
      slot2010: z.string().regex(/^\d{3}$/, "8:10 PM number must be exactly three digits.").nullable().default(null),
      isPublished: z.boolean(),
    }),
    response: z.object({ entry: dailyChartShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      if (!isRealDate(args.entryDate)) throw new Error("That is not a real calendar date.");
      if (!args.slot1100 && !args.slot1310 && !args.slot1410 && !args.slot1710 && !args.slot1810 && !args.slot2010) {
        throw new Error("Enter at least one number, or delete this date's entry instead.");
      }
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.dailyChartEntries)
        .where(eq(schema.dailyChartEntries.entryDate, args.entryDate))
        .limit(1);
      let row: DailyChartRow | undefined;
      if (existing) {
        await db
          .update(schema.dailyChartEntries)
          .set({
            slot1100: args.slot1100,
            slot1310: args.slot1310,
            slot1410: args.slot1410,
            slot1710: args.slot1710,
            slot1810: args.slot1810,
            slot2010: args.slot2010,
            isPublished: args.isPublished ? 1 : 0,
            isSample: 0,
            updatedAt: new Date(),
          })
          .where(eq(schema.dailyChartEntries.id, existing.id));
        const [updated] = await db.select().from(schema.dailyChartEntries).where(eq(schema.dailyChartEntries.id, existing.id)).limit(1);
        row = updated;
      } else {
        const [__insertedId16] = await db
          .insert(schema.dailyChartEntries)
          .values({
            entryDate: args.entryDate,
            slot1100: args.slot1100,
            slot1310: args.slot1310,
            slot1410: args.slot1410,
            slot1710: args.slot1710,
            slot1810: args.slot1810,
            slot2010: args.slot2010,
            isPublished: args.isPublished ? 1 : 0,
            createdBy: admin.username,
          })
          .$returningId();
        const [inserted] = await db.select().from(schema.dailyChartEntries).where(eq(schema.dailyChartEntries.id, __insertedId16?.id ?? -1)).limit(1);
        row = inserted;
      }
      if (!row) throw new Error("Could not save the daily chart entry.");
      const fmt = (v: string | null) => v ?? "***";
      await logActivity(
        ctx,
        admin.displayName,
        "daily-chart",
        `Daily chart ${args.entryDate} saved (11:00 AM ${fmt(args.slot1100)}, 1:10 PM ${fmt(args.slot1310)}, 2:10 PM ${fmt(args.slot1410)}, 5:10 PM ${fmt(args.slot1710)}, 6:10 PM ${fmt(args.slot1810)}, 8:10 PM ${fmt(args.slot2010)}) — ${args.isPublished ? "published" : "hidden"}.`,
      );
      ctx.invalidateQueries();
      return { entry: toDailyChart(row) };
    },
  }),

  deleteDailyChartSlot: defineAction({
    description: "Deletes one timing's number (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, or 8:10 PM) from a daily chart date, leaving the other timings untouched.",
    request: z.object({
      token: tokenField,
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot: z.enum(["slot1100", "slot1310", "slot1410", "slot1710", "slot1810", "slot2010"]),
    }),
    response: z.object({ entry: dailyChartShape.nullable() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.dailyChartEntries)
        .where(eq(schema.dailyChartEntries.entryDate, args.entryDate))
        .limit(1);
      if (!existing) throw new Error("No daily chart entry exists for that date.");
      const labels = { slot1100: "11:00 AM", slot1310: "1:10 PM", slot1410: "2:10 PM", slot1710: "5:10 PM", slot1810: "6:10 PM", slot2010: "8:10 PM" } as const;
      const next = {
        slot1100: args.slot === "slot1100" ? null : existing.slot1100,
        slot1310: args.slot === "slot1310" ? null : existing.slot1310,
        slot1410: args.slot === "slot1410" ? null : existing.slot1410,
        slot1710: args.slot === "slot1710" ? null : existing.slot1710,
        slot1810: args.slot === "slot1810" ? null : existing.slot1810,
        slot2010: args.slot === "slot2010" ? null : existing.slot2010,
      };
      let entry: DailyChartOut | null = null;
      if (!next.slot1100 && !next.slot1310 && !next.slot1410 && !next.slot1710 && !next.slot1810 && !next.slot2010) {
        await db.delete(schema.dailyChartEntries).where(eq(schema.dailyChartEntries.id, existing.id));
      } else {
        await db
          .update(schema.dailyChartEntries)
          .set({ ...next, updatedAt: new Date() })
          .where(eq(schema.dailyChartEntries.id, existing.id));
        const [updated] = await db.select().from(schema.dailyChartEntries).where(eq(schema.dailyChartEntries.id, existing.id)).limit(1);
        if (!updated) throw new Error("Could not delete that number.");
        entry = toDailyChart(updated);
      }
      await logActivity(
        ctx,
        admin.displayName,
        "daily-chart-delete",
        `Daily chart ${labels[args.slot]} number for ${args.entryDate} deleted.`,
      );
      ctx.invalidateQueries();
      return { entry };
    },
  }),

  deleteDailyChartEntry: defineAction({
    description: "Deletes the whole daily chart entry (all six timings) for a date.",
    request: z.object({
      token: tokenField,
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.dailyChartEntries)
        .where(eq(schema.dailyChartEntries.entryDate, args.entryDate))
        .limit(1);
      if (!existing) throw new Error("No daily chart entry exists for that date.");
      await db.delete(schema.dailyChartEntries).where(eq(schema.dailyChartEntries.id, existing.id));
      await logActivity(
        ctx,
        admin.displayName,
        "daily-chart-delete",
        `Daily chart entry for ${args.entryDate} deleted (all timings).`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---- Dummy data ----
     Dummy rows carry isSample=1 and are marked Dummy in Admin only, with no label on the public site (owner request). Loading never overwrites an existing
     date. The no-token form is the one-time post-submit seed: it runs only
     until settings.sampleDataSeeded is set, so dummy entries the admin hides or
     deletes never come back on their own. With an admin token it can be
     re-run any time to top up missing dummy dates. */
  loadSampleData: defineAction({
    description: "Loads dummy data (dummy results with prize tiers, dummy roller numbers for the six timings, dummy guessing numbers, dummy daily chart numbers, dummy year-chart numbers for both year charts) for dates that have no entry yet; never overwrites real data. Without a token it runs only once ever.",
    request: z.object({ token: z.string().nullable().default(null) }),
    response: z.object({
      resultsInserted: z.number(),
      guessingInserted: z.number(),
      dailyChartInserted: z.number(),
      yearChartInserted: z.number(),
      rollerInserted: z.number(),
      skipped: z.number(),
      alreadySeeded: z.boolean(),
    }),
    async handler(ctx, args) {
      const admin = args.token ? await requireAdmin(ctx, args.token) : null;
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      if (!admin && s.sampleDataSeeded === 1) {
        return {
          resultsInserted: 0,
          guessingInserted: 0,
          dailyChartInserted: 0,
          yearChartInserted: 0,
          rollerInserted: 0,
          skipped: 0,
          alreadySeeded: true,
        };
      }
      const today = dateInTimezone(s.timezone);
      const shift = (iso: string, days: number) => {
        const d = new Date(`${iso}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
      };
      let skipped = 0;

      const sampleResults = [
        {
          offset: 0, number: "482719", drawTime: "11:00",
          firstPrizeAmount: 1000000, firstPrizeTicket: "1001",
          secondPrizeAmount: 500000, secondPrizeTicket: "2002",
          thirdPrizeAmount: 100000, thirdPrizeTicket: "3003",
        },
        {
          offset: -1, number: "739204", drawTime: "14:10",
          firstPrizeAmount: 1000000, firstPrizeTicket: "1101",
          secondPrizeAmount: 500000, secondPrizeTicket: "2202",
          thirdPrizeAmount: 100000, thirdPrizeTicket: "3303",
        },
        {
          offset: -2, number: "056831", drawTime: "18:10",
          firstPrizeAmount: 1000000, firstPrizeTicket: "1201",
          secondPrizeAmount: 500000, secondPrizeTicket: "2302",
          thirdPrizeAmount: 100000, thirdPrizeTicket: "3403",
        },
      ] as const;
      let resultsInserted = 0;
      for (const dummy of sampleResults) {
        const resultDate = shift(today, dummy.offset);
        const [existing] = await db
          .select()
          .from(schema.results)
          .where(eq(schema.results.resultDate, resultDate))
          .limit(1);
        if (existing) {
          skipped++;
          continue;
        }
        await db.insert(schema.results).values({
          resultDate,
          number: dummy.number,
          drawName: "",
          drawCode: null,
          drawTime: dummy.drawTime,
          firstPrizeAmount: dummy.firstPrizeAmount,
          firstPrizeTicket: dummy.firstPrizeTicket,
          secondPrizeAmount: dummy.secondPrizeAmount,
          secondPrizeTicket: dummy.secondPrizeTicket,
          thirdPrizeAmount: dummy.thirdPrizeAmount,
          thirdPrizeTicket: dummy.thirdPrizeTicket,
          status: "published",
          publishedAt: new Date(),
          isSample: 1,
          createdBy: "dummy-data",
        });
        resultsInserted++;
      }

      let guessingInserted = 0;
      const sampleGuessingPortals = [
        { portal: "nalla_neram" as const, numbers: ["07", "14", "23", "38", "45", "56", "72", "89"] },
        { portal: "kerala" as const, numbers: ["03", "19", "27", "41", "58", "66", "74", "92"] },
      ];
      for (const sample of sampleGuessingPortals) {
        const [existingGuessing] = await db
          .select()
          .from(schema.guessingNumbers)
          .where(
            and(
              eq(schema.guessingNumbers.portal, sample.portal),
              eq(schema.guessingNumbers.guessDate, today),
            ),
          )
          .limit(1);
        if (existingGuessing) {
          skipped++;
          continue;
        }
        await db.insert(schema.guessingNumbers).values({
          portal: sample.portal,
          guessDate: today,
          numbers: JSON.stringify(sample.numbers),
          isPublished: 1,
          isSample: 1,
          createdBy: "dummy-data",
        });
        guessingInserted++;
      }

      const sampleDaily = [
        { offset: 0, slot1100: "007", slot1310: "031", slot1410: "048", slot1710: "096", slot1810: "129", slot2010: "204" },
        { offset: -1, slot1100: "214", slot1310: "287", slot1410: "056", slot1710: "319", slot1810: "783", slot2010: "845" },
        { offset: -2, slot1100: "090", slot1310: "163", slot1410: "341", slot1710: "428", slot1810: "512", slot2010: "597" },
        { offset: -3, slot1100: "678", slot1310: "741", slot1410: "009", slot1710: "156", slot1810: "234", slot2010: "308" },
        { offset: -4, slot1100: "451", slot1310: "526", slot1410: "827", slot1710: "903", slot1810: "063", slot2010: "117" },
      ] as const;
      let dailyChartInserted = 0;
      for (const dummy of sampleDaily) {
        const entryDate = shift(today, dummy.offset);
        const [existing] = await db
          .select()
          .from(schema.dailyChartEntries)
          .where(eq(schema.dailyChartEntries.entryDate, entryDate))
          .limit(1);
        if (existing) {
          /* Top up dummy rows from the old three timings; real rows untouched. */
          if (existing.isSample === 1) {
            await db.update(schema.dailyChartEntries).set({
              slot1100: existing.slot1100 ?? dummy.slot1100,
              slot1310: existing.slot1310 ?? dummy.slot1310,
              slot1410: existing.slot1410 ?? dummy.slot1410,
              slot1710: existing.slot1710 ?? dummy.slot1710,
              slot1810: existing.slot1810 ?? dummy.slot1810,
              slot2010: existing.slot2010 ?? dummy.slot2010,
              updatedAt: new Date(),
            }).where(eq(schema.dailyChartEntries.id, existing.id));
          }
          skipped++;
          continue;
        }
        await db.insert(schema.dailyChartEntries).values({
          entryDate,
          slot1100: dummy.slot1100,
          slot1310: dummy.slot1310,
          slot1410: dummy.slot1410,
          slot1710: dummy.slot1710,
          slot1810: dummy.slot1810,
          slot2010: dummy.slot2010,
          isPublished: 1,
          isSample: 1,
          createdBy: "dummy-data",
        });
        dailyChartInserted++;
      }

      /* Dummy roller numbers: today + previous 3 days, all three
         timings, each appearing at its allocated IST slot time. */
      let rollerInserted = 0;
      const existingRoller = await db.select().from(schema.rollerResults);
      const haveRoller = new Set(existingRoller.map((r) => `${r.drawDate}:${r.slot}`));
      for (let back = 3; back >= 0; back--) {
        const drawDate = shift(today, -back);
        for (const slot of RESULT_TIMES) {
          if (haveRoller.has(`${drawDate}:${slot}`)) {
            skipped++;
            continue;
          }
          await db.insert(schema.rollerResults).values({
            drawDate,
            slot,
            number: dummyYearChartNumber(`roller:${slot}`, drawDate),
            publishAt: slotInstantIST(drawDate, slot),
            isSample: 1,
            createdBy: "dummy-data",
          });
          rollerInserted++;
        }
      }

      const yearChart = await insertYearChartSamples(ctx, today);
      skipped += yearChart.skipped;

      await db
        .update(schema.settings)
        .set({ sampleDataSeeded: 1, yearChartSampleSeeded: 1, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      await logActivity(
        ctx,
        admin?.displayName ?? "Dummy data",
        "dummy-data",
        `Dummy data loaded (${resultsInserted} dummy results, ${rollerInserted} dummy roller numbers, ${guessingInserted} guessing sets, ${dailyChartInserted} daily chart dates, ${yearChart.inserted} year-chart dummy numbers; ${skipped} dates skipped because an entry already exists).`,
      );
      ctx.invalidateQueries();
      return {
        resultsInserted,
        guessingInserted,
        dailyChartInserted,
        yearChartInserted: yearChart.inserted,
        rollerInserted,
        skipped,
        alreadySeeded: false,
      };
    },
  }),

  /* One-time seed for today's dummy result + daily chart (post-submit):
     - While dummy mode is on (visible dummy results exist) and today has
       no result entry at all, today's dummy winning number is added so
       the roller shows it, with no public label. A real published result
       for today is never touched and replaces the dummy in the roller.
     - Same for today's daily-chart dummy row.
     If dummy entries were hidden/deleted (dummy mode off), nothing is added. */
  seedSampleTables: defineAction({
    description: "One-time seed: while dummy mode is on, adds today's dummy Nalla Neram winning number, dummy roller numbers for the six timings (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM) for today and the previous three days, today's daily-chart row, and dummy guessing numbers for both portals (Nalla Neram first, then Kerala Lottery/KL) wherever no entry exists yet. Never overwrites real data.",
    request: z.object({}),
    response: z.object({
      todaySampleResultInserted: z.boolean(),
      todaySampleDailyInserted: z.boolean(),
      todaySampleGuessingInserted: z.number(),
      rollerSampleInserted: z.number(),
      alreadySeeded: z.boolean(),
    }),
    async handler(ctx) {
      const s = await getSettings(ctx);
      const db = ctx.db<typeof schema>();
      const today = dateInTimezone(s.timezone);
      const allResults = await db.select().from(schema.results);
      const sampleModeOn = allResults.some((r) => r.isSample === 1 && isVisible(r));
      let todaySampleResultInserted = false;
      let todaySampleDailyInserted = false;
      let todaySampleGuessingInserted = 0;
      let rollerSampleInserted = 0;
      if (sampleModeOn) {
        /* Dummy hero boxes, only while both are still empty. */
        if (!s.heroBoxOne && !s.heroBoxTwo) {
          await db
            .update(schema.settings)
            .set({ heroBoxOne: "1234565", heroBoxTwo: "78945", updatedAt: new Date() })
            .where(eq(schema.settings.id, 1));
        }
        /* Dummy roller numbers: today + previous 3 days, all three
           timings, each appearing at its allocated IST slot time. */
        const existingRoller = await db.select().from(schema.rollerResults);
        const haveRoller = new Set(existingRoller.map((r) => `${r.drawDate}:${r.slot}`));
        for (let back = 3; back >= 0; back--) {
          const d = new Date(`${today}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() - back);
          const drawDate = d.toISOString().slice(0, 10);
          for (const slot of RESULT_TIMES) {
            if (haveRoller.has(`${drawDate}:${slot}`)) continue;
            await db.insert(schema.rollerResults).values({
              drawDate,
              slot,
              number: dummyYearChartNumber(`roller:${slot}`, drawDate),
              publishAt: slotInstantIST(drawDate, slot),
              isSample: 1,
              createdBy: "dummy-data",
            });
            rollerSampleInserted++;
          }
        }
        if (!allResults.some((r) => r.resultDate === today)) {
          await db.insert(schema.results).values({
            resultDate: today,
            number: "482719",
            drawName: "",
            drawCode: null,
            drawTime: "11:00",
            firstPrizeAmount: 1000000,
            firstPrizeTicket: "1001",
            secondPrizeAmount: 500000,
            secondPrizeTicket: "2002",
            thirdPrizeAmount: 100000,
            thirdPrizeTicket: "3003",
            status: "published",
            publishedAt: new Date(),
            isSample: 1,
            createdBy: "dummy-data",
          });
          todaySampleResultInserted = true;
        }
        const [existingDaily] = await db
          .select()
          .from(schema.dailyChartEntries)
          .where(eq(schema.dailyChartEntries.entryDate, today))
          .limit(1);
        if (existingDaily && existingDaily.isSample === 1) {
          const fill = {
            slot1100: existingDaily.slot1100 ?? "007",
            slot1310: existingDaily.slot1310 ?? "031",
            slot1410: existingDaily.slot1410 ?? "048",
            slot1710: existingDaily.slot1710 ?? "096",
            slot1810: existingDaily.slot1810 ?? "129",
            slot2010: existingDaily.slot2010 ?? "204",
          };
          if (Object.entries(fill).some(([k, v]) => existingDaily[k as keyof typeof fill] !== v)) {
            await db.update(schema.dailyChartEntries)
              .set({ ...fill, updatedAt: new Date() })
              .where(eq(schema.dailyChartEntries.id, existingDaily.id));
            todaySampleDailyInserted = true;
          }
        } else if (!existingDaily) {
          await db.insert(schema.dailyChartEntries).values({
            entryDate: today,
            slot1100: "007",
            slot1310: "031",
            slot1410: "048",
            slot1710: "096",
            slot1810: "129",
            slot2010: "204",
            isPublished: 1,
            isSample: 1,
            createdBy: "dummy-data",
          });
          todaySampleDailyInserted = true;
        }
        const sampleGuessingPortals = [
          { portal: "nalla_neram" as const, numbers: ["07", "14", "23", "38", "45", "56", "72", "89"] },
          { portal: "kerala" as const, numbers: ["03", "19", "27", "41", "58", "66", "74", "92"] },
        ];
        for (const sample of sampleGuessingPortals) {
          const [existingGuessing] = await db
            .select()
            .from(schema.guessingNumbers)
            .where(
              and(
                eq(schema.guessingNumbers.portal, sample.portal),
                eq(schema.guessingNumbers.guessDate, today),
              ),
            )
            .limit(1);
          if (existingGuessing) continue;
          await db.insert(schema.guessingNumbers).values({
            portal: sample.portal,
            guessDate: today,
            numbers: JSON.stringify(sample.numbers),
            isPublished: 1,
            isSample: 1,
            createdBy: "dummy-data",
          });
          todaySampleGuessingInserted++;
        }
      }
      if (
        todaySampleResultInserted ||
        todaySampleDailyInserted ||
        todaySampleGuessingInserted > 0 ||
        rollerSampleInserted > 0
      ) {
        await logActivity(
          ctx,
          "Dummy data",
          "dummy-data",
          `Today dummy seed (${[
            todaySampleResultInserted ? "today's dummy winning number" : "",
            rollerSampleInserted > 0
              ? `dummy roller numbers for the six timings (${rollerSampleInserted} entries)`
              : "",
            todaySampleDailyInserted ? "today's dummy daily chart row" : "",
            todaySampleGuessingInserted > 0
              ? `today's dummy guessing numbers (${todaySampleGuessingInserted} portal${todaySampleGuessingInserted === 1 ? "" : "s"})`
              : "",
          ]
            .filter(Boolean)
            .join(", ")}).`,
        );
        ctx.invalidateQueries();
      }
      return {
        todaySampleResultInserted,
        todaySampleDailyInserted,
        todaySampleGuessingInserted,
        rollerSampleInserted,
        alreadySeeded:
          !todaySampleResultInserted &&
          !todaySampleDailyInserted &&
          todaySampleGuessingInserted === 0 &&
          rollerSampleInserted === 0,
      };
    },
  }),

  setSampleVisibility: defineAction({
    description: "Hides or shows every Dummy row (results, guessing numbers, daily chart, both year charts) in one click; real data is untouched.",
    request: z.object({ token: tokenField, visible: z.boolean() }),
    response: z.object({ updated: z.number() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const sampleResults = (await db.select().from(schema.results)).filter((r) => r.isSample === 1);
      const sampleGuessing = (await db.select().from(schema.guessingNumbers)).filter(
        (r) => r.isSample === 1,
      );
      const sampleDaily = (await db.select().from(schema.dailyChartEntries)).filter(
        (r) => r.isSample === 1,
      );
      const sampleKerala = (await db.select().from(schema.keralaLotteryResults)).filter(
        (r) => r.isSample === 1,
      );
      for (const r of sampleResults) {
        await db
          .update(schema.results)
          .set({
            status: args.visible ? "published" : "unpublished",
            publishedAt: args.visible ? new Date() : r.publishedAt,
            updatedAt: new Date(),
          })
          .where(eq(schema.results.id, r.id));
      }
      for (const g of sampleGuessing) {
        await db
          .update(schema.guessingNumbers)
          .set({ isPublished: args.visible ? 1 : 0, updatedAt: new Date() })
          .where(eq(schema.guessingNumbers.id, g.id));
      }
      for (const d of sampleDaily) {
        await db
          .update(schema.dailyChartEntries)
          .set({ isPublished: args.visible ? 1 : 0, updatedAt: new Date() })
          .where(eq(schema.dailyChartEntries.id, d.id));
      }
      for (const k of sampleKerala) {
        await db
          .update(schema.keralaLotteryResults)
          .set({ isPublished: args.visible ? 1 : 0, updatedAt: new Date() })
          .where(eq(schema.keralaLotteryResults.id, k.id));
      }
      const sampleYearChart = (await db.select().from(schema.yearChartEntries)).filter(
        (r) => r.isSample === 1,
      );
      for (const y of sampleYearChart) {
        await db
          .update(schema.yearChartEntries)
          .set({ isPublished: args.visible ? 1 : 0, updatedAt: new Date() })
          .where(eq(schema.yearChartEntries.id, y.id));
      }
      const sampleRoller = (await db.select().from(schema.rollerResults)).filter(
        (r) => r.isSample === 1,
      );
      for (const r of sampleRoller) {
        await db
          .update(schema.rollerResults)
          .set({
            /* Hiding clears the publish time; showing restores the
               allocated slot time for that date. */
            publishAt: args.visible ? slotInstantIST(r.drawDate, r.slot) : null,
            updatedAt: new Date(),
          })
          .where(eq(schema.rollerResults.id, r.id));
      }
      const updated =
        sampleResults.length +
        sampleGuessing.length +
        sampleDaily.length +
        sampleYearChart.length +
        sampleRoller.length;
      await logActivity(
        ctx,
        admin.displayName,
        "dummy-data",
        `Dummy data ${args.visible ? "shown" : "hidden"} (${updated} dummy entries).`,
      );
      ctx.invalidateQueries();
      return { updated };
    },
  }),

  deleteSampleData: defineAction({
    description: "Permanently deletes every Dummy row (results, guessing numbers, daily chart, both year charts) in one click; real data is untouched and dummy entries are not re-seeded automatically.",
    request: z.object({ token: tokenField }),
    response: z.object({ deleted: z.number() }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const sampleResults = (await db.select().from(schema.results)).filter((r) => r.isSample === 1);
      for (const r of sampleResults) {
        if (r.pdfBlobKey) {
          try {
            await ctx.blobs.delete(r.pdfBlobKey);
          } catch {
            // record deletion still proceeds
          }
        }
      }
      await db.delete(schema.results).where(eq(schema.results.isSample, 1));
      const sampleGuessing = (await db.select().from(schema.guessingNumbers)).filter(
        (r) => r.isSample === 1,
      );
      await db.delete(schema.guessingNumbers).where(eq(schema.guessingNumbers.isSample, 1));
      const sampleDaily = (await db.select().from(schema.dailyChartEntries)).filter(
        (r) => r.isSample === 1,
      );
      await db.delete(schema.dailyChartEntries).where(eq(schema.dailyChartEntries.isSample, 1));
      await db
        .delete(schema.keralaLotteryResults)
        .where(eq(schema.keralaLotteryResults.isSample, 1));
      const sampleYearChart = (await db.select().from(schema.yearChartEntries)).filter(
        (r) => r.isSample === 1,
      );
      await db.delete(schema.yearChartEntries).where(eq(schema.yearChartEntries.isSample, 1));
      const sampleRoller = (await db.select().from(schema.rollerResults)).filter(
        (r) => r.isSample === 1,
      );
      await db.delete(schema.rollerResults).where(eq(schema.rollerResults.isSample, 1));
      /* Clear the dummy hero boxes if they still hold the dummy values. */
      const currentSettings = await getSettings(ctx);
      if (currentSettings.heroBoxOne === "1234565" && currentSettings.heroBoxTwo === "78945") {
        await db
          .update(schema.settings)
          .set({ heroBoxOne: "", heroBoxTwo: "", updatedAt: new Date() })
          .where(eq(schema.settings.id, 1));
      }
      const deleted =
        sampleResults.length +
        sampleGuessing.length +
        sampleDaily.length +
        sampleYearChart.length +
        sampleRoller.length;
      await logActivity(
        ctx,
        admin.displayName,
        "dummy-data",
        `Dummy data deleted (${deleted} dummy entries removed).`,
      );
      ctx.invalidateQueries();
      return { deleted };
    },
  }),

  seoIndex: defineAction({
    description: "Returns canonical-ready sitemap entries (home, archive, past results, daily chart, guides, guessing numbers, info pages, each published result slug) with change frequency and priority, plus sitemap.xml and robots.txt content for public-domain deployment (brand searches: nallaneram, klnallaneram).",
    request: z.object({}),
    response: z.object({
      entries: z.array(z.object({
        path: z.string(),
        lastModified: z.string().nullable(),
        changeFrequency: z.string(),
        priority: z.number(),
      })),
      sitemapXml: z.string(),
      robotsTxt: z.string(),
    }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.results).orderBy(desc(schema.results.resultDate));
      const slugify = (v: string) =>
        v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      const realVisible = rows.filter((r) => isVisible(r) && r.isSample !== 1);
      const latestModified = realVisible[0]?.updatedAt.toISOString().slice(0, 10) ?? null;
      const entries = [
        { path: "/", lastModified: latestModified, changeFrequency: "daily", priority: 1.0 },
        { path: "/previous-results/", lastModified: latestModified, changeFrequency: "daily", priority: 0.9 },
        { path: "/past-results/", lastModified: latestModified, changeFrequency: "daily", priority: 0.9 },
        { path: "/daily-chart/", lastModified: latestModified, changeFrequency: "daily", priority: 0.9 },
        { path: "/monthly-chart/", lastModified: latestModified, changeFrequency: "daily", priority: 0.8 },
        { path: "/result-chart-and-guides/", lastModified: latestModified, changeFrequency: "daily", priority: 0.8 },
        { path: "/guessing-numbers/", lastModified: latestModified, changeFrequency: "daily", priority: 0.8 },
        { path: "/kerala-guessing-numbers/", lastModified: latestModified, changeFrequency: "daily", priority: 0.8 },
        { path: "/about/", lastModified: null as string | null, changeFrequency: "monthly", priority: 0.5 },
        { path: "/terms/", lastModified: null as string | null, changeFrequency: "yearly", priority: 0.3 },
        { path: "/privacy/", lastModified: null as string | null, changeFrequency: "yearly", priority: 0.3 },
        { path: "/disclaimer/", lastModified: null as string | null, changeFrequency: "yearly", priority: 0.3 },
        { path: "/contact/", lastModified: null as string | null, changeFrequency: "monthly", priority: 0.4 },
        { path: "/sitemap/", lastModified: null as string | null, changeFrequency: "weekly", priority: 0.4 },
        ...realVisible.map((r) => {
          const draw = [slugify(r.drawName), slugify(r.drawCode ?? "")]
            .filter(Boolean)
            .join("-");
          return {
            path: `/result/${draw ? `${draw}-` : ""}${r.resultDate}/`,
            lastModified: r.updatedAt.toISOString().slice(0, 10),
            changeFrequency: "monthly",
            priority: 0.7,
          };
        }),
      ];
      // Paths are canonical-ready: prepend the public domain
      // (klnallaneram) at deployment so every <loc> is absolute.
      const sitemapXml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...entries.map(
          (e) =>
            `  <url><loc>${e.path}</loc>${e.lastModified ? `<lastmod>${e.lastModified}</lastmod>` : ""}<changefreq>${e.changeFrequency}</changefreq><priority>${e.priority.toFixed(1)}</priority></url>`,
        ),
        "</urlset>",
      ].join("\n");
      const robotsTxt = [
        "# Nalla Neram — KL Nalla Neram (nallaneram · klnallaneram)",
        "User-agent: *",
        "Allow: /",
        "Disallow: /admin/",
        "",
        "User-agent: Googlebot",
        "Allow: /",
        "Disallow: /admin/",
        "",
        "User-agent: Bingbot",
        "Allow: /",
        "Disallow: /admin/",
        "",
        "Sitemap: /sitemap.xml",
      ].join("\n");
      return { entries, sitemapXml, robotsTxt };
    },
  }),

  // Kept for archive range helpers / future reporting; harmless read.
  archiveRange: defineAction({
    description: "Returns the earliest and latest publicly visible result dates.",
    request: z.object({}),
    response: z.object({ earliest: z.string().nullable(), latest: z.string().nullable() }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.results)
        .where(and(gte(schema.results.resultDate, "2000-01-01"), lte(schema.results.resultDate, "2100-12-31")))
        .orderBy(desc(schema.results.resultDate));
      const visible = rows.filter((r) => isVisible(r));
      return {
        earliest: visible[visible.length - 1]?.resultDate ?? null,
        latest: visible[0]?.resultDate ?? null,
      };
    },
  }),
} satisfies ActionsModule;
