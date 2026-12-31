import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, bytesToBase64, PdfViewer, actionFields } from "./shims";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import kathakaliArt from "./assets/kathakali.webp";
import logoFull from "./assets/logo.webp";
import logoIcon from "./assets/logo-icon.webp";
import { DailyChartSection, DAILY_SLOTS } from "./DailyChart";
import { YearChartAdmin } from "./YearChartAdmin";

const FIELDS = actionFields<typeof Actions>();

type Home = ApiResponse<typeof api, "getHome">;
type ResultItem = Home["recent"][number];
type RollerSlotItem = Home["rollerSlots"][number];
type Settings = Home["settings"];
type Admin = ApiResponse<typeof api, "verifyLoginOtp">["user"];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const TIMEZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Kuala_Lumpur",
  "Europe/London", "America/New_York", "America/Chicago", "America/Los_Angeles",
  "Australia/Sydney", "UTC",
];

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}

function fmtDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function fmtDateShort(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function fmtDateTime(iso: string | null, tz?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
    ...(tz ? { timeZone: tz } : {}),
  });
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDateDots(isoDate: string): string {
  const [y = "", m = "", d = ""] = isoDate.split("-");
  return `${d}.${m}.${y}`;
}

function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

function fmtMoney(amount: number | null): string {
  if (amount === null) return "—";
  return `₹${amount.toLocaleString("en-IN")}`;
}

/* Only the six Nalla Neram result timings are ever shown. */
function fmtDrawTime(time: string | null): string | null {
  if (!time) return null;
  return DAILY_SLOTS.find((slot) => slot.time === time)?.label ?? null;
}

type PrizeTier = { label: string; amount: number | null; ticket: string | null };

function prizeTiers(r: ResultItem): PrizeTier[] {
  return [
    { label: "1st Prize", amount: r.firstPrizeAmount, ticket: r.firstPrizeTicket },
    { label: "2nd Prize", amount: r.secondPrizeAmount, ticket: r.secondPrizeTicket },
    { label: "3rd Prize", amount: r.thirdPrizeAmount, ticket: r.thirdPrizeTicket },
  ];
}

function drawTitle(r: ResultItem, siteName: string): string {
  return r.drawName.trim() || siteName;
}

/* Canonical-ready result slug: draw name + code + date.
   e.g. /result/win-win-nn-306-2026-12-20/ once on the public domain;
   in-app it is the #/result/... deep link. */
function slugify(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function resultSlug(r: ResultItem): string {
  const draw = [slugify(r.drawName), slugify(r.drawCode ?? "")].filter(Boolean).join("-");
  return `${draw ? `${draw}-` : ""}${r.resultDate}`;
}
function resultPath(r: ResultItem): string {
  return `/result/${resultSlug(r)}/`;
}

/* Brand search variants: people search "nallaneram" and "klnallaneram"
   (no spaces) as often as the spaced names, so every title, description,
   keyword set and structured-data block carries all forms. */
const BRAND_ALTERNATES = ["nallaneram", "KL Nalla Neram", "klnallaneram", "KLNallaNeram", "Nalla Neram Lottery"];
const BRAND_KEYWORDS =
  "nallaneram, klnallaneram, Nalla Neram, KL Nalla Neram, Nalla Neram result today, KL Nalla Neram result, nallaneram result, klnallaneram result, Nalla Neram lottery, Kerala lottery result, KL lottery";

/* Homepage FAQ — rendered visibly on the home page and mirrored exactly
   in the FAQPage JSON-LD, so search engines can show rich answers. */
const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: "What time is the Nalla Neram result announced?",
    a: "The Nalla Neram result is announced six times a day — 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM IST. Each winning number appears in the roller at the top of this page at its allocated time, with a live countdown to the next result.",
  },
  {
    q: "What is KL Nalla Neram (klnallaneram)?",
    a: "KL Nalla Neram — also searched as klnallaneram or nallaneram — is this website: daily Nalla Neram winning numbers together with Kerala Lottery (KL) guessing numbers, past results and result charts, updated every day.",
  },
  {
    q: "How do I check today's Nalla Neram winning number?",
    a: "Open this page and look at the roller on the main screen: it shows the latest published six-digit winning number for today, with tabs for the 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM timings. Full result cards below the roller carry prize details and the official PDF.",
  },
  {
    q: "Where can I see past Nalla Neram and Kerala Lottery results?",
    a: "The Past Results section lists date-wise winning numbers for both Nalla Neram and Kerala Lottery, newest first, with search by date and month/year filters. The daily chart and the yearly result charts (DATE × JAN–DEC) show the same numbers in chart form.",
  },
  {
    q: "What are the guessing numbers?",
    a: "Guessing numbers are two-digit numbers published daily for Nalla Neram first and Kerala Lottery (KL) second, entered separately by the administrator. They are for information and entertainment only — they do not predict or guarantee any result.",
  },
  {
    q: "Is this the official lottery website?",
    a: "No. Nalla Neram publishes results, guessing numbers and charts for informational purposes only and is not affiliated with official lottery authorities. Always verify winning numbers against official publications before claiming a prize, and buy tickets only through authorized agents.",
  },
];

/* Per-view SEO: unique title/description/keywords, Open Graph + Twitter
   cards, robots (admin noindex), canonical + hreflang, article dates on
   result pages, and truthful JSON-LD. Absolute canonical URLs and
   sitemap.xml take effect on the public domain; paths here are
   canonical-ready (see the seoIndex action). */
function Seo({
  title, description, keywords, path, noindex = false, jsonLd, publishedTime, modifiedTime,
}: {
  title: string; description: string; keywords: string; path: string;
  noindex?: boolean; jsonLd?: Record<string, unknown>;
  publishedTime?: string | null; modifiedTime?: string | null;
}) {
  const jsonLdText = jsonLd ? JSON.stringify(jsonLd) : "";
  useEffect(() => {
    document.title = title;
    const setMeta = (selector: string, attr: string, key: string, content: string | null) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector);
      if (content === null) {
        el?.remove();
        return;
      }
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    };
    const robots = noindex
      ? "noindex, nofollow"
      : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";
    setMeta('meta[name="description"]', "name", "description", description);
    setMeta('meta[name="keywords"]', "name", "keywords", keywords);
    setMeta('meta[name="robots"]', "name", "robots", robots);
    setMeta('meta[name="googlebot"]', "name", "googlebot", robots);
    setMeta('meta[property="og:title"]', "property", "og:title", title);
    setMeta('meta[property="og:description"]', "property", "og:description", description);
    setMeta('meta[property="og:type"]', "property", "og:type", path.startsWith("/result/") ? "article" : "website");
    setMeta('meta[property="og:site_name"]', "property", "og:site_name", "Nalla Neram — KL Nalla Neram");
    setMeta('meta[property="og:locale"]', "property", "og:locale", "en_IN");
    setMeta('meta[property="article:published_time"]', "property", "article:published_time", publishedTime ?? null);
    setMeta('meta[property="article:modified_time"]', "property", "article:modified_time", modifiedTime ?? null);
    setMeta('meta[name="twitter:title"]', "name", "twitter:title", title);
    setMeta('meta[name="twitter:description"]', "name", "twitter:description", description);
    setMeta('meta[name="twitter:card"]', "name", "twitter:card", "summary_large_image");
    const setLink = (selector: string, attrs: Record<string, string>) => {
      let el = document.head.querySelector<HTMLLinkElement>(selector);
      if (!el) {
        el = document.createElement("link");
        document.head.appendChild(el);
      }
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    };
    // Canonical-ready path; becomes absolute on the public domain.
    setLink('link[rel="canonical"]', { rel: "canonical", href: path });
    setLink('link[rel="alternate"][hreflang="en-IN"]', { rel: "alternate", hreflang: "en-IN", href: path });
    setLink('link[rel="alternate"][hreflang="x-default"]', { rel: "alternate", hreflang: "x-default", href: path });
    let script = document.getElementById("seo-jsonld") as HTMLScriptElement | null;
    if (jsonLdText) {
      if (!script) {
        script = document.createElement("script");
        script.id = "seo-jsonld";
        script.type = "application/ld+json";
        document.head.appendChild(script);
      }
      script.textContent = jsonLdText;
    } else if (script) {
      script.remove();
    }
  }, [title, description, keywords, path, noindex, jsonLdText, publishedTime, modifiedTime]);
  return null;
}

/* Live badge for today's published result; otherwise the draw-time badge. */
/* Dummy data is marked Dummy in Admin only (so it can be hidden or
   deleted before real results are published); the public site shows
   no label, per the owner's request. */
function DummyBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-[#3d2c05] uppercase">
      Dummy
    </span>
  );
}

function LiveBadge({ result }: { result: ResultItem }) {
  const time = fmtDrawTime(result.drawTime);
  if (result.visible && result.resultDate === todayIST()) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger)] px-2.5 py-0.5 text-xs font-bold tracking-wide text-white uppercase">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
        Live{time ? ` · ${time}` : ""}
      </span>
    );
  }
  if (time) {
    return (
      <span className="rounded-full border border-[var(--gold)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent)]">
        {time}
      </span>
    );
  }
  return (
    <span className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--dim)]">
      Daily Result
    </span>
  );
}

function PrizeTierTable({ result }: { result: ResultItem }) {
  // All three tiers always stay in place; unentered ones show an awaiting
  // state until the admin updates them later.
  const tiers = prizeTiers(result);
  const noneEntered = tiers.every((t) => t.amount === null && !t.ticket);
  return (
    <>
    {noneEntered && (
      <p className="mt-3 text-sm text-[var(--dim)]">
        Prize details will appear here once they are published for this result.
      </p>
    )}
    <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="main-bar grid grid-cols-[1fr_auto] gap-3 px-4 py-2.5 text-sm font-bold sm:grid-cols-3">
        <span>Prize</span>
        <span className="text-right sm:text-left">Amount</span>
        <span className="hidden text-right sm:block">Winning Ticket</span>
      </div>
      <ul className="divide-y divide-[var(--border)]">
        {tiers.map((t) => (
          <li key={t.label} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3.5 sm:grid-cols-3">
            <span className="font-display text-[15px] text-[var(--accent)]">{t.label}</span>
            <span className="font-numbers text-right font-bold text-[var(--text)] sm:text-left">
              {t.amount !== null ? fmtMoney(t.amount) : <span className="font-semibold text-[var(--dim)]">To be updated</span>}
            </span>
            <span className="col-span-2 text-sm text-[var(--dim)] sm:col-span-1 sm:text-right">
              Winning ticket:{" "}
              {t.ticket ? (
                <span className="font-numbers font-bold tracking-wider text-[var(--text)]">{t.ticket}</span>
              ) : (
                <span className="font-semibold">To be updated</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
    </>
  );
}

function QuickLinks({
  onToday, onChart, onPrevious, active,
}: {
  onToday: () => void; onChart: () => void; onPrevious: () => void;
  active?: "today" | "chart" | "previous";
}) {
  const cls = (key: string) =>
    `rounded-lg border-2 px-3.5 py-2 text-sm font-bold ${
      active === key
        ? "border-[var(--maroon)] bg-[var(--maroon)] text-[var(--offwhite)]"
        : "border-[var(--accent)] bg-[var(--surface)] text-[var(--accent)]"
    }`;
  return (
    <nav className="flex flex-wrap gap-2.5" aria-label="Quick links">
      <a href="#/today" className={cls("today")} onClick={(e) => { e.preventDefault(); onToday(); }}>Today&apos;s Result</a>
      <a href="#/daily-chart" className={cls("chart")} onClick={(e) => { e.preventDefault(); onChart(); }}>Daily Chart</a>
      <a href="#/previous-results" className={cls("previous")} onClick={(e) => { e.preventDefault(); onPrevious(); }}>Previous Results</a>
    </nav>
  );
}

function statusLabel(r: ResultItem): string {
  if (r.status === "scheduled" && r.visible) return "Published";
  return r.status.charAt(0).toUpperCase() + r.status.slice(1);
}

/* ---------- Brand logo (user-supplied artwork, 2026-12-21) ----------
   logo.webp is the complete logo (Kathakali + "Nalla Neram" lettering)
   with the white background removed and trimmed tight to the artwork, so
   it sits cleanly on the site background at any size — always shown
   whole with object-contain, never cropped, stretched, or boxed in a
   white card. logo-icon.webp (complete crown/face, transparent, padded
   square) is only the favicon. */
function SiteLogo({ className = "w-44", eager = false }: { className?: string; eager?: boolean }) {
  return (
    <span className={`block shrink-0 ${className}`}>
      <img
        src={logoFull}
        alt="Nalla Neram — KL Nalla Neram logo"
        width={720}
        height={601}
        className="h-auto w-full object-contain drop-shadow-[0_4px_10px_rgba(102,15,30,0.16)]"
        loading={eager ? "eager" : "lazy"}
        decoding="async"
      />
    </span>
  );
}


/* Kathakali artwork in a maroon/gold temple-arch frame, kept in the hero */
function KathakaliArt({ className = "w-28 sm:w-36 lg:w-44" }: { className?: string }) {
  return (
    <div
      className={`shrink-0 overflow-hidden rounded-t-[999px] rounded-b-xl border-[3px] border-[var(--gold)] bg-[var(--maroon)] shadow-[0_14px_30px_rgba(102,15,30,0.35)] ring-2 ring-[var(--maroon)] ${className}`}
    >
      <img
        src={kathakaliArt}
        alt="Kathakali performer in a traditional Kerala crown and costume — Nalla Neram"
        width={432}
        height={540}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        className="aspect-[4/5] w-full object-cover object-top"
      />
    </div>
  );
}

/* ---------- Slot-machine result roller: maroon reels, gold trim ---------- */
function ResultRoller({
  number, animate = true, compact = false,
}: {
  number: string | null; animate?: boolean; compact?: boolean;
}) {
  const [run, setRun] = useState(0);
  const [settledCount, setSettledCount] = useState(animate && number ? 0 : 6);
  useEffect(() => {
    if (!animate || !number) { setSettledCount(6); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setSettledCount(6); return; }
    setSettledCount(0);
    const timers: number[] = [];
    for (let i = 0; i < 6; i++) {
      timers.push(window.setTimeout(() => setSettledCount(i + 1), 750 + i * 480));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [number, animate, run]);

  const reelH = compact ? "h-16 sm:h-20" : "h-24 sm:h-32";
  const digitCls = compact ? "text-4xl sm:text-5xl" : "text-5xl sm:text-6xl";
  const neighbourCls = compact ? "text-lg" : "text-2xl";
  const digits = number ? number.split("") : ["–", "–", "–", "–", "–", "–"];
  const spinDigits = ["0","1","2","3","4","5","6","7","8","9","0","1","2","3","4","5","6","7","8","9"];

  return (
    <div>
      <div
        className="roller-panel rounded-[22px] px-2.5 py-2 sm:px-3.5"
        role="img"
        aria-label={number ? `Winning number ${digits.join(" ")}` : "Result not yet published"}
      >
        <div className="roller-lights" aria-hidden="true" />
        <div className="flex overflow-hidden rounded-xl border-2 border-[var(--gold)]" aria-hidden="true">
          {digits.map((d, i) => {
            const settled = i < settledCount;
            const n = Number(d);
            const prev = Number.isNaN(n) ? "–" : String((n + 9) % 10);
            const next = Number.isNaN(n) ? "–" : String((n + 1) % 10);
            return (
              <div key={`${run}-${i}`} className={`reel relative flex-1 overflow-hidden ${reelH}`}>
                {settled ? (
                  <div className="reel-landed relative flex h-full items-center justify-center">
                    {number && <span className={`reel-digit reel-neighbour absolute top-0.5 ${neighbourCls}`}>{prev}</span>}
                    <span className={`reel-digit ${digitCls} ${number ? "" : "opacity-80"}`}>{d}</span>
                    {number && <span className={`reel-digit reel-neighbour absolute bottom-0.5 ${neighbourCls}`}>{next}</span>}
                  </div>
                ) : (
                  <div className="reel-strip flex flex-col" style={{ animationDuration: `${0.34 + i * 0.05}s` }}>
                    {spinDigits.map((sd, k) => (
                      <span key={k} className={`reel-digit flex ${reelH} items-center justify-center ${digitCls}`}>{sd}</span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="roller-lights mt-0.5" aria-hidden="true" />
      </div>
      {animate && number && settledCount >= 6 && (
        <div className="mt-2.5 text-center">
          <button
            type="button"
            onClick={() => setRun((r) => r + 1)}
            className="rounded-full border border-[var(--gold)] px-4 py-1 text-sm font-bold text-[var(--accent)]"
            aria-label="Replay the result roller"
          >
            ↻ Replay roller
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Homepage roller: six timings, admin-set number + time ----------
   The admin enters a six-digit number for each timing (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM) and chooses when it appears — at the allocated
   time, earlier, or at a custom time. Until that time the slot shows
   as awaiting; the number itself is never sent to the page early.
   Past roller results sit in a column at the bottom of the card. */
function RollerSection({ home, siteName }: { home: Home; siteName: string }) {
  const slots = home.rollerSlots;
  const latestLive = [...slots].reverse().find((s) => s.live && s.number) ?? null;
  const nextSlot = slots.find((s) => !s.live) ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const selected: RollerSlotItem | null =
    slots.find((s) => s.slot === picked) ?? latestLive ?? nextSlot ?? slots[0] ?? null;
  /* Fallback: until roller numbers are set for today, a published
     daily result still shows in the roller as before. */
  const fallbackNumber =
    !latestLive && home.todayResult ? home.todayResult.number : null;
  const rollerNumber = selected?.live ? selected.number : fallbackNumber;
  const selectedLabel = selected ? fmtDrawTime(selected.slot) : null;
  /* Past column: earlier live timings, newest first, without
     repeating the number currently in the roller. */
  const past = home.rollerPast
    .filter(
      (p) =>
        !(
          selected?.live &&
          p.drawDate === home.todayDate &&
          p.slot === selected.slot
        ),
    )
    .slice(0, 8);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_2px_10px_rgba(102,15,30,0.08)] sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-numbers font-bold text-[var(--text)]">{fmtDateDots(home.todayDate)}</span>
        <span className="font-display text-lg text-[var(--accent)] uppercase">{siteName}</span>
        {latestLive ? (
          <span className="rounded-full bg-[var(--success)] px-2.5 py-0.5 text-xs font-bold text-white">
            Live · {fmtDrawTime(latestLive.slot)} result
          </span>
        ) : (
          <span className="rounded-full border border-[var(--gold)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent)]">
            Awaiting result
          </span>
        )}
      </div>

      {/* KL Nalla Neram BR + two boxes: values entered by the admin
          (Admin → Roller Numbers → Hero boxes). */}
      {home.settings.heroBoxesEnabled && (
        <div className="mt-3 text-center">
          <p className="font-display text-xl tracking-wide text-[var(--accent)] sm:text-2xl">
            {home.settings.heroLabel}
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            {[home.settings.heroBoxOne, home.settings.heroBoxTwo].map((value, i) => (
              <span
                key={i}
                className="font-numbers min-w-32 rounded-lg border-2 border-[var(--gold)] bg-[var(--surface-alt)] px-5 py-2.5 text-xl font-bold tracking-[0.2em] text-[var(--accent)] shadow-[0_1px_4px_rgba(102,15,30,0.10)]"
                aria-label={`${home.settings.heroLabel} box ${i + 1}: ${value || "to be updated"}`}
              >
                {value || "—"}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-6" role="tablist" aria-label="Today's result timings">
        {slots.map((s) => {
          const active = selected?.slot === s.slot;
          return (
            <button
              key={s.slot}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={`${fmtDrawTime(s.slot)} result${s.live && s.number ? ` ${s.number}` : " awaiting"}`}
              onClick={() => setPicked(s.slot)}
              className={`rounded-lg border-2 px-2 py-2.5 text-center ${
                active
                  ? "border-[var(--gold)] bg-[var(--surface-alt)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <span className="block text-xs font-bold tracking-wide text-[var(--dim)] uppercase">
                {fmtDrawTime(s.slot)}
              </span>
              <span className="font-numbers mt-0.5 block text-base font-bold tracking-wider text-[var(--accent)] sm:text-lg">
                {s.live && s.number ? s.number : "******"}
              </span>
              <span className="mt-0.5 block text-[11px] font-semibold text-[var(--dim)]">
                {s.live ? "Published" : s.scheduled ? "Scheduled" : "Awaiting"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        <p className="mb-2.5 text-center text-sm font-bold tracking-wide text-[var(--accent)] uppercase">
          {rollerNumber
            ? `${selectedLabel ?? "Today's"} ${siteName} winning number`
            : `Today's ${siteName} winning number`}
        </p>
        <ResultRoller
          key={`${selected?.slot ?? "none"}-${rollerNumber ?? "awaiting"}`}
          number={rollerNumber}
          animate={Boolean(rollerNumber)}
        />
        {!rollerNumber && (
          <div className="result-box mt-4 rounded-lg px-4 py-3.5">
            <p className="text-[15px] text-[var(--text)]">
              Winning Number — <span className="font-display text-xl text-[var(--danger)]">Result</span>
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {selected?.scheduled && selected.publishAt
                ? `The ${selectedLabel} number is set and will appear here at ${fmtDateTime(selected.publishAt, "Asia/Kolkata")} (IST).`
                : `Awaiting the ${selectedLabel ?? "next"} result — it will appear here the moment it is published.`}
            </p>
          </div>
        )}
        <NextResultTimer home={home} />
      </div>

      {/* Past results column at the bottom of the roller card. */}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <h3 className="font-display text-lg text-[var(--accent)]">Past Results</h3>
        {past.length > 0 ? (
          <ul className="mt-2 grid gap-x-8 sm:grid-cols-2" aria-label="Past roller results, newest first">
            {past.map((p) => (
              <li
                key={`${p.drawDate}-${p.slot}`}
                className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-2 last:border-b-0"
              >
                <span className="text-sm text-[var(--dim)]">
                  <span className="font-numbers font-semibold text-[var(--text)]">{fmtDateDots(p.drawDate)}</span>{" "}
                  · {fmtDrawTime(p.slot)}
                </span>
                <span className="font-numbers text-base font-bold tracking-wider text-[var(--accent)]">
                  {p.number}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Past results will be listed here as each timing is published.
          </p>
        )}
        <button
          type="button"
          onClick={() => scrollToId("past-results")}
          className="mt-3 text-sm font-bold text-[var(--accent)] underline decoration-[var(--gold)] decoration-2 underline-offset-2"
          aria-label="See all past results for Nalla Neram and Kerala Lottery"
        >
          All past results — {siteName} &amp; Kerala Lottery ›
        </button>
      </div>
    </div>
  );
}

/* "Next result in …" countdown below the roller: ticks every second
   to the next timing's publish time (the admin-set time when one is
   scheduled, otherwise the allocated 11:00 AM / 1:10 PM / 2:10 PM / 5:10 PM / 6:10 PM / 8:10 PM
   IST slot), rolling over to tomorrow's 11:00 AM after the last one. */
function NextResultTimer({ home }: { home: Home }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const candidates = home.rollerSlots
    .filter((s) => !s.live)
    .map((s) => ({
      slot: s.slot,
      at: s.scheduled && s.publishAt
        ? new Date(s.publishAt).getTime()
        : new Date(`${home.todayDate}T${s.slot}:00+05:30`).getTime(),
      scheduled: s.scheduled,
    }))
    .filter((c) => c.at > now)
    .sort((a, b) => a.at - b.at);
  const tomorrow = new Date(`${home.todayDate}T11:00:00+05:30`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const next = candidates[0] ?? { slot: "11:00" as const, at: tomorrow.getTime(), scheduled: false };
  const diff = Math.max(0, next.at - now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const countdown = `${pad(Math.floor(diff / 3600000))}:${pad(Math.floor((diff % 3600000) / 60000))}:${pad(Math.floor((diff % 60000) / 1000))}`;
  const label = `Next result in ${countdown}, ${fmtDrawTime(next.slot)} IST`;

  return (
    <p className="mt-4 text-center" role="timer" aria-label={label}>
      <span className="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-full border border-[var(--gold)] bg-[var(--surface-alt)] px-4 py-2">
        <span aria-hidden="true">⏳</span>
        <span className="text-sm font-bold text-[var(--text)]">Next result in</span>
        <span className="font-numbers text-lg font-bold tracking-wider text-[var(--danger)]">{countdown}</span>
        <span className="text-sm font-semibold text-[var(--dim)]">
          · {fmtDrawTime(next.slot)} (IST)
          {candidates.length === 0 ? " tomorrow" : ""}
        </span>
      </span>
    </p>
  );
}

function MiniDigits({ number }: { number: string }) {
  return (
    <span className="inline-flex overflow-hidden rounded-md border border-[var(--gold)]" aria-label={`Number ${number.split("").join(" ")}`}>
      {number.split("").map((d, i) => (
        <span
          key={i}
          className="reel reel-digit flex h-9 w-7 items-center justify-center text-lg"
          style={i > 0 ? { borderLeft: "1px solid rgba(217,154,43,.55)" } : undefined}
        >
          {d}
        </span>
      ))}
    </span>
  );
}

/* ---------- Inline countdown, like the reference "Result in 00h .." line ---------- */
function CountdownLine({
  settings, hasTodayResult, onRefresh,
}: {
  settings: Pick<Settings, "countdownEnabled" | "countdownTargetAt">; hasTodayResult: boolean; onRefresh?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const enabled = settings.countdownEnabled && settings.countdownTargetAt;
  const diff = enabled ? Math.max(0, new Date(settings.countdownTargetAt as string).getTime() - now) : 0;
  const pad = (n: number) => String(n).padStart(2, "0");
  const label = !enabled
    ? null
    : diff <= 0
      ? hasTodayResult
        ? "Today's result is published"
        : "Announcement time has arrived — result will appear here once published"
      : `Result in ${pad(Math.floor(diff / 3600000))}h ${pad(Math.floor((diff % 3600000) / 60000))}m ${pad(Math.floor((diff % 60000) / 1000))}s (IST)`;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {label && (
        <p className="text-sm font-bold text-[var(--danger)]" role="timer" aria-label={label}>
          ⏳{" "}
          {diff > 0 && enabled ? (
            <>
              Result in{" "}
              <span className="font-numbers">
                {pad(Math.floor(diff / 3600000))}h {pad(Math.floor((diff % 3600000) / 60000))}m{" "}
                {pad(Math.floor((diff % 60000) / 1000))}s
              </span>{" "}
              (IST)
            </>
          ) : (
            label
          )}
        </p>
      )}
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          className="brand-gradient ml-auto rounded-md px-3.5 py-1.5 text-sm font-bold"
          aria-label="Refresh results"
        >
          ↻ Refresh
        </button>
      )}
    </div>
  );
}

function Countdown({ settings, hasTodayResult }: { settings: Settings; hasTodayResult: boolean }) {
  return (
    <div className="mx-auto max-w-md px-2 py-4">
      <CountdownLine settings={settings} hasTodayResult={hasTodayResult} />
      {settings.countdownEnabled && settings.countdownTargetAt && (
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Next announcement: {fmtDateTime(settings.countdownTargetAt, settings.timezone)} · {settings.timezone.replace("_", " ")}
        </p>
      )}
    </div>
  );
}


/* ---------- Shared UI ---------- */
function Notice({ text, tone }: { text: string; tone: "ok" | "err" }) {
  if (!text) return null;
  return (
    <div
      role="status"
      className={`mx-auto my-4 max-w-3xl rounded-lg border px-4 py-3 text-sm font-medium ${
        tone === "ok"
          ? "border-[var(--success)] bg-[var(--surface-alt)] text-[var(--success)]"
          : "border-[var(--danger)] bg-[var(--surface-alt)] text-[var(--danger)]"
      }`}
    >
      {text}
    </div>
  );
}

function ConfirmModal({
  title, body, confirmLabel, onConfirm, onCancel, busy,
}: {
  title: string; body: string; confirmLabel: string;
  onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-md rounded-xl border-2 border-[var(--gold)] bg-[var(--surface)] p-6 shadow-2xl">
        <h3 className="font-display text-xl text-[var(--text)]">{title}</h3>
        <p className="mt-2 text-sm text-[var(--dim)]">{body}</p>
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold text-[var(--text)]">
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="brand-gradient flex-1 rounded-xl px-4 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-60"
          >
            {busy ? "Please wait…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const adminInputCls =
  "admin-login-input w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-lg text-[var(--text)] outline-none placeholder:text-[var(--dim)]/70 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const labelCls = "mb-1.5 block text-base font-bold text-[var(--text)]";
const primaryBtn =
  "brand-gradient rounded-lg px-5 py-2.5 font-bold disabled:opacity-60";
const ghostBtn =
  "rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-2 font-bold text-[var(--accent)] disabled:opacity-60";
const smallBtn =
  "rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-bold text-[var(--accent)] disabled:opacity-60";

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <span className={labelCls}>{label}</span>
      {children}
      {hint && <p className="mt-1 text-sm text-[var(--accent)]">{hint}</p>}
    </div>
  );
}

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  return bytesToBase64(new Uint8Array(buf));
}

/* ---------- Public site ---------- */
type Page = "home" | "archive" | "past" | "chart" | "detail" | "admin" | "info";
type InfoPageKey = "terms" | "privacy" | "disclaimer" | "about" | "contact" | "sitemap";

function PublicNav({
  siteName, tagline, page, go,
}: {
  siteName: string; tagline: string; page: Page; go: (p: Page, anchor?: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = (p: Page, anchor?: string) => {
    setMenuOpen(false);
    go(p, anchor);
  };
  /* Real anchors with hrefs (not buttons) so search engines can crawl
     every section; onClick keeps the in-app navigation. */
  const primary: Array<{ label: string; href: string; active: boolean; onClick: () => void }> = [
    { label: "Home", href: "#/", active: page === "home", onClick: () => navigate("home") },
    { label: "Today's Result", href: "#/today", active: false, onClick: () => navigate("home", "today-result") },
    {
      label: "Results Archive",
      href: "#/previous-results",
      active: page === "archive" || page === "detail",
      onClick: () => navigate("archive"),
    },
    { label: "Daily Chart", href: "#/daily-chart", active: page === "chart", onClick: () => navigate("chart") },
  ];
  const secondary: Array<{ label: string; href: string; onClick: () => void }> = [
    { label: "Past Results", href: "#/past-results", onClick: () => navigate("past") },
    { label: "Previous Results", href: "#/previous-results", onClick: () => navigate("archive") },
    { label: "Guessing Numbers", href: "#/guessing-numbers", onClick: () => navigate("home", "guessing-numbers") },
    { label: "KL Guessing Numbers", href: "#/kerala-guessing-numbers", onClick: () => navigate("home", "kerala-guessing-numbers") },
    { label: "Result Chart & Guides", href: "#/result-chart-and-guides", onClick: () => navigate("home", "chart-guides") },
    { label: `About ${siteName}`, href: "#/about", onClick: () => navigate("home", "about") },
  ];
  const anchorClick = (fn: () => void) => (e: { preventDefault: () => void }) => {
    e.preventDefault();
    fn();
  };
  const linkCls = (active: boolean) =>
    `group relative px-1 py-2 text-[15px] font-semibold tracking-wide transition-colors duration-200 ${
      active
        ? "text-[var(--gold-light)]"
        : "text-[color-mix(in_srgb,var(--cream)_86%,transparent)] hover:text-[var(--gold-light)]"
    }`;
  const underlineCls = (active: boolean) =>
    `absolute inset-x-1 -bottom-0.5 h-[2.5px] origin-left rounded-full bg-[var(--gold)] transition-transform duration-300 ${
      active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"
    }`;
  const mobileCls = (active: boolean) =>
    `flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-base font-semibold transition-colors duration-200 ${
      active
        ? "bg-white/12 text-white"
        : "text-[color-mix(in_srgb,var(--offwhite)_82%,transparent)] hover:bg-white/8 hover:text-white"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b-2 border-[var(--gold)] bg-[linear-gradient(120deg,var(--maroon-deep),var(--maroon)_45%,var(--maroon-bright)_110%)] shadow-[0_8px_28px_rgba(66,6,15,0.35)]">
      <div className="mx-auto max-w-[1120px] px-3 pt-safe sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 py-2 sm:gap-4">
          <a
            href="#/"
            onClick={anchorClick(() => navigate("home"))}
            className="flex min-w-0 items-center gap-3 text-left sm:gap-4"
            aria-label={`${siteName} home`}
          >
            {/* Cream plaque: the logo's maroon lettering stays readable
                on the maroon navbar */}
            <span className="shrink-0 rounded-2xl bg-[var(--cream)] px-2.5 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.30)] ring-1 ring-[color-mix(in_srgb,var(--gold)_75%,transparent)]">
              <img
                src={logoFull}
                alt=""
                width={720}
                height={601}
                className="h-14 w-auto object-contain sm:h-16 lg:h-[4.25rem]"
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            </span>
            <span className="tagline min-w-0 text-[15px] leading-snug font-semibold text-[var(--gold-light)] sm:text-lg">
              {tagline}
            </span>
          </a>

          <nav className="ml-auto hidden items-center gap-5 lg:flex xl:gap-7" aria-label="Main navigation">
            {primary.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className={linkCls(item.active)}
                onClick={anchorClick(item.onClick)}
                aria-current={item.active ? "page" : undefined}
              >
                {item.label}
                <span aria-hidden="true" className={underlineCls(item.active)} />
              </a>
            ))}
            <a
              href="#/admin"
              onClick={anchorClick(() => navigate("admin"))}
              aria-current={page === "admin" ? "page" : undefined}
              className={`rounded-full bg-[var(--gold)] px-5 py-2.5 text-[15px] font-bold tracking-wide text-[#3d2c05] shadow-[0_6px_16px_rgba(0,0,0,0.35)] transition-all duration-200 hover:-translate-y-px hover:bg-[var(--gold-light)] hover:shadow-[0_10px_22px_rgba(0,0,0,0.40)] ${
                page === "admin" ? "ring-2 ring-[var(--cream)] ring-offset-2 ring-offset-[var(--maroon)]" : ""
              }`}
            >
              Admin
            </a>
          </nav>

          <button
            type="button"
            className="ml-auto flex h-11 w-11 shrink-0 flex-col items-center justify-center gap-[5px] rounded-full border border-[color-mix(in_srgb,var(--gold)_80%,transparent)] bg-white/10 shadow-[0_4px_12px_rgba(0,0,0,0.30)] transition-colors duration-200 hover:bg-white/20 lg:hidden"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-menu"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            <span
              aria-hidden="true"
              className={`h-[2.5px] w-5 rounded-full bg-[var(--cream)] transition-transform duration-300 ${menuOpen ? "translate-y-[7.5px] rotate-45" : ""}`}
            />
            <span
              aria-hidden="true"
              className={`h-[2.5px] w-5 rounded-full bg-[var(--gold)] transition-opacity duration-200 ${menuOpen ? "opacity-0" : "opacity-100"}`}
            />
            <span
              aria-hidden="true"
              className={`h-[2.5px] w-5 rounded-full bg-[var(--cream)] transition-transform duration-300 ${menuOpen ? "-translate-y-[7.5px] -rotate-45" : ""}`}
            />
          </button>
        </div>
      </div>

      {/* Slim deep-maroon ribbon with the chart/guide links on desktop */}
      <div className="hidden border-t border-[color-mix(in_srgb,var(--gold)_35%,transparent)] bg-[linear-gradient(90deg,var(--maroon-deep),#560a17_50%,var(--maroon-deep))] lg:block">
        <div className="mx-auto flex max-w-[1120px] items-center gap-1 px-6 lg:px-8">
          <nav className="flex items-center" aria-label="Chart and guide links">
            {secondary.map((item, i) => (
              <span key={item.label} className="flex items-center">
                {i > 0 && (
                  <span aria-hidden="true" className="mx-1 h-1 w-1 rotate-45 bg-[var(--gold)] opacity-70" />
                )}
                <a
                  href={item.href}
                  onClick={anchorClick(item.onClick)}
                  className="px-3 py-2.5 text-sm font-semibold tracking-wide text-[color-mix(in_srgb,var(--offwhite)_85%,transparent)] transition-colors duration-200 hover:text-[#f6dc9a]"
                >
                  {item.label}
                </a>
              </span>
            ))}
          </nav>
          
        </div>
      </div>

      {/* Mobile / tablet menu */}
      {menuOpen && (
      <div id="mobile-nav-menu" className="menu-in lg:hidden">
        <nav
          className="mx-3 mb-3 rounded-2xl bg-[linear-gradient(165deg,#8c1d2f,var(--maroon)_45%,#42060f)] p-2.5 shadow-[0_16px_36px_rgba(102,15,30,0.35)] ring-1 ring-[var(--gold)] sm:mx-6"
          aria-label="Mobile navigation"
        >
          {primary.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className={mobileCls(item.active)}
              onClick={anchorClick(item.onClick)}
              aria-current={item.active ? "page" : undefined}
            >
              {item.label}
            </a>
          ))}
          <div aria-hidden="true" className="mx-4 my-2 h-px bg-[color-mix(in_srgb,var(--gold)_45%,transparent)]" />
          <div className="grid grid-cols-1 min-[480px]:grid-cols-2">
            {secondary.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className={`${mobileCls(false)} text-[15px]`}
                onClick={anchorClick(item.onClick)}
              >
                {item.label}
              </a>
            ))}
          </div>
          <a
            href="#/admin"
            onClick={anchorClick(() => navigate("admin"))}
            aria-current={page === "admin" ? "page" : undefined}
            className={`mt-2.5 block w-full rounded-xl px-4 py-3 text-center text-base font-bold tracking-wide transition-colors duration-200 ${
              page === "admin"
                ? "bg-[var(--gold)] text-[#3d2c05]"
                : "bg-[var(--gold)]/15 text-[#f6dc9a] ring-1 ring-[var(--gold)] hover:bg-[var(--gold)] hover:text-[#3d2c05]"
            }`}
          >
            Admin
          </a>
        </nav>
      </div>
      )}
    </header>
  );
}

/* Floating back-to-top: appears after scrolling down, smooth-scrolls
   back to the top. Maroon disc, gold ring and chevron. */
function BackToTop() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // The page may scroll on the window or inside the SDK root element,
    // so listen in the capture phase and check both.
    const onScroll = () => {
      const root = document.querySelector<HTMLElement>("[data-generated-space-root]");
      const y = Math.max(
        window.scrollY,
        document.documentElement.scrollTop,
        root?.scrollTop ?? 0,
      );
      setVisible(y > 600);
    };
    onScroll();
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  if (!visible) return null;
  return (
    <button
      type="button"
      aria-label="Back to top"
      onClick={() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const behavior = reduced ? "auto" : "smooth";
        window.scrollTo({ top: 0, behavior });
        document
          .querySelector<HTMLElement>("[data-generated-space-root]")
          ?.scrollTo({ top: 0, behavior });
      }}
      className="menu-in no-print bottom-safe-offset-6 fixed right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--maroon)] shadow-[0_10px_24px_rgba(102,15,30,0.40)] ring-2 ring-[var(--gold)] transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#8c1d2f] sm:right-6 sm:h-13 sm:w-13"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 19V5M5 12l7-7 7 7"
          stroke="#f6dc9a"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/* Result card in the reference style: date + name + pill, dashed box, buttons */
function ResultCard({
  result, siteName, onOpen, roller = false,
}: {
  result: ResultItem; siteName: string; onOpen: (id: number, slug?: string) => void; roller?: boolean;
}) {
  const spanCls = roller ? "lg:col-span-2" : "";
  return (
    <li className={`list-none rounded-xl border bg-[var(--surface)] p-4 shadow-[0_2px_10px_rgba(102,15,30,0.08)] sm:p-5 ${spanCls} border-[var(--border)]`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-numbers font-bold text-[var(--text)]">{fmtDateDots(result.resultDate)}</span>
        <span className="font-display text-lg text-[var(--accent)] uppercase">{drawTitle(result, siteName)}</span>
        {result.drawCode && (
          <span className="font-numbers rounded-md border border-[var(--gold)] px-2 py-0.5 text-xs font-bold tracking-wider text-[var(--accent)]">
            {result.drawCode}
          </span>
        )}
        <LiveBadge result={result} />
      </div>
      {roller ? (
        <div className="mt-4">
          <p className="mb-2.5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-center text-sm font-bold tracking-wide text-[var(--accent)] uppercase">
            <span>
              Today&apos;s {siteName} winning number
            </span>
          </p>
          <ResultRoller number={result.number} />
          {(result.firstPrizeAmount !== null || result.firstPrizeTicket) && (
            <p className="mt-3 text-center text-sm text-[var(--dim)]">
              1st Prize <span className="font-numbers font-bold text-[var(--text)]">{fmtMoney(result.firstPrizeAmount)}</span>
              {result.firstPrizeTicket && <> · Ticket <span className="font-semibold text-[var(--text)]">{result.firstPrizeTicket}</span></>}
            </p>
          )}
        </div>
      ) : (
        <div className="result-box mt-3.5 rounded-lg px-4 py-3.5">
          <p className="text-[15px] text-[var(--text)]">
            Winning Number —{" "}
            <span className="font-numbers text-xl font-bold tracking-wider text-[var(--accent)]">{result.number}</span>
          </p>
          {(result.firstPrizeAmount !== null || result.firstPrizeTicket) && (
            <p className="mt-1 text-sm text-[var(--dim)]">
              1st Prize {fmtMoney(result.firstPrizeAmount)}
              {result.firstPrizeTicket && <> · Ticket <span className="font-semibold text-[var(--text)]">{result.firstPrizeTicket}</span></>}
            </p>
          )}
        </div>
      )}
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => onOpen(result.id, resultSlug(result))}
          className="brand-gradient rounded-lg px-5 py-2.5 font-bold"
          aria-label={`Full result for ${fmtDateShort(result.resultDate)}`}
        >
          Full result
        </button>
        <button
          type="button"
          onClick={() => onOpen(result.id, resultSlug(result))}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-bold text-[var(--accent)]"
          aria-label={`View PDF for ${fmtDateShort(result.resultDate)}`}
        >
          View PDF
        </button>
        <button
          type="button"
          onClick={() => onOpen(result.id, resultSlug(result))}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-bold text-[var(--accent)]"
          aria-label={`Download PDF for ${fmtDateShort(result.resultDate)}`}
        >
          Download PDF
        </button>
      </div>
      <p className="mt-2.5 text-sm text-[var(--dim)]">
        {result.hasPdf
            ? "Official result PDF is available — open the full result to view or download it."
            : "PDF will appear once published."}
      </p>
    </li>
  );
}


/* ---------- Past Results (Kerala + Nalla Neram) ----------
   Date-wise past six-digit numbers, newest first, with search by date
   and month/year filters.
   The admin edits these numbers in Admin → Year Charts & Past Results
   (the same entries feed the year charts). */
function PastResultsList({
  chart, title, note, onOpen, pageSize = 10, heading = "h3",
}: {
  chart: "kerala" | "nalla_neram";
  title: string;
  note?: string;
  onOpen: (id: number) => void;
  pageSize?: number;
  heading?: "h2" | "h3";
}) {
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [searchDate, setSearchDate] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["past-results", chart, year, month, searchDate, page, pageSize],
    queryFn: () =>
      api.listPastResults({ chart, year, month, searchDate: searchDate || null, page, pageSize }),
  });
  const data = query.data;
  const resetPage = () => setPage(1);
  const Heading = heading;
  const label = chart === "kerala" ? "Kerala Lottery" : "Nalla Neram";
  return (
    <section
      aria-label={`${label} past results`}
      className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_2px_10px_rgba(102,15,30,0.08)]"
    >
      <div className="main-bar flex flex-wrap items-center gap-2.5 px-4 py-3">
        <Heading className="font-display text-lg sm:text-xl">{title}</Heading>
      </div>
      <div className="px-4 py-4">
        {note && <p className="text-sm leading-relaxed text-[var(--dim)]">{note}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label="Search by date">
            <input
              type="date"
              aria-label={`Search ${label} past results by date`}
              className={inputCls}
              value={searchDate}
              onChange={(e) => { setSearchDate(e.target.value); resetPage(); }}
            />
          </Field>
          <Field label="Month">
            <select
              aria-label={`Filter ${label} past results by month`}
              className={inputCls}
              value={month ?? ""}
              onChange={(e) => { setMonth(e.target.value ? Number(e.target.value) : null); resetPage(); }}
            >
              <option value="">All months</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </Field>
          <Field label="Year">
            <select
              aria-label={`Filter ${label} past results by year`}
              className={inputCls}
              value={year ?? ""}
              onChange={(e) => { setYear(e.target.value ? Number(e.target.value) : null); resetPage(); }}
            >
              <option value="">All years</option>
              {(data?.years ?? []).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <div className="flex items-end">
            <button
              type="button"
              className={`${ghostBtn} w-full`}
              aria-label={`Clear ${label} past results filters`}
              onClick={() => { setYear(null); setMonth(null); setSearchDate(""); resetPage(); }}
            >
              Clear filters
            </button>
          </div>
        </div>

        {query.isPending && <p className="py-10 text-center text-[var(--dim)]">Loading past results…</p>}
        {query.error && (
          <p className="py-10 text-center text-[var(--danger)]">
            Couldn&apos;t load past results. {errMsg(query.error)}
          </p>
        )}
        {data && data.items.length === 0 && (
          <p className="py-10 text-center text-sm text-[var(--dim)]">
            {searchDate || year || month
              ? `No ${label} past result matches these filters. Try a different date, month, or year.`
              : `No ${label} past results have been published yet.`}
          </p>
        )}
        {data && data.items.length > 0 && (
          <>
            <p className="mt-4 text-sm text-[var(--dim)]">
              {data.total} past {data.total === 1 ? "result" : "results"} · Page {data.page} of {data.pageCount}
            </p>
            <div className="mt-2 overflow-hidden rounded-lg border border-[var(--border)]">
              <table className="w-full table-fixed border-collapse text-left">
                <caption className="sr-only">{title} — date and winning number</caption>
                <thead>
                  <tr className="bg-[color-mix(in_srgb,var(--gold)_20%,var(--surface))] text-sm text-[var(--danger)]">
                    <th scope="col" className="w-20 px-2 py-2.5 font-bold sm:w-28 sm:px-3.5">Date</th>
                    <th scope="col" className="px-3.5 py-2.5 font-bold">Winning Number</th>
                    <th scope="col" className="w-20 px-2 py-2.5 text-right font-bold sm:w-24 sm:px-3.5">
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.items.map((r) => (
                    <tr key={r.entryDate}>
                      <th scope="row" className="px-2 py-3 text-xs font-semibold text-[var(--text)] sm:whitespace-nowrap sm:px-3.5 sm:text-sm">
                        {fmtDateShort(r.entryDate)}
                      </th>
                      <td className="min-w-0 px-1.5 py-3 sm:px-3.5">
                        {chart === "nalla_neram" ? (
                          <span className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-2 sm:gap-x-3">
                            {r.timings.map((t) => (
                              <span key={t.slot} className="flex min-w-0 flex-col items-start leading-tight">
                                <span className="text-[10px] font-bold text-[var(--dim)] sm:text-xs">{t.label}</span>
                                <span className="font-numbers text-sm font-bold tracking-[0.04em] text-[var(--accent)] sm:text-base sm:tracking-[0.1em]">{t.number ?? "******"}</span>
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="font-numbers text-base font-bold tracking-[0.14em] text-[var(--accent)] sm:text-lg">
                            {r.number}
                          </span>
                        )}
                      </td>
                      <td className="px-1.5 py-3 text-right sm:px-3.5 sm:whitespace-nowrap">
                        {r.resultId !== null && (
                          <button
                            type="button"
                            className="text-sm font-bold text-[var(--accent)] underline decoration-[var(--gold)] decoration-2 underline-offset-2"
                            aria-label={`Full result for ${fmtDateShort(r.entryDate)}`}
                            onClick={() => onOpen(r.resultId as number)}
                          >
                            Full result
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                className={ghostBtn}
                disabled={data.page <= 1}
                aria-label={`Previous page of ${label} past results`}
                onClick={() => setPage(data.page - 1)}
              >
                Previous
              </button>
              <span className="font-numbers text-sm font-bold text-[var(--dim)]">
                {data.page} / {data.pageCount}
              </span>
              <button
                type="button"
                className={ghostBtn}
                disabled={data.page >= data.pageCount}
                aria-label={`Next page of ${label} past results`}
                onClick={() => setPage(data.page + 1)}
              >
                Next
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function PastResultsPage({
  siteName, onOpen,
}: {
  siteName: string; onOpen: (id: number) => void;
}) {
  return (
    <section className="mx-auto max-w-[1120px] px-3 py-8 sm:px-6 lg:px-8" aria-label="Past results">
      <nav aria-label="Breadcrumb" className="text-sm text-[var(--dim)]">
        <span className="font-semibold text-[var(--accent)]">{siteName}</span> › Past Results
      </nav>
      <h1 className="font-display mt-3 text-2xl text-[var(--accent)] sm:text-3xl">
        Past Results — {siteName} &amp; Kerala Lottery
      </h1>
      <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[var(--text)]">
        Date-wise past winning numbers for both {siteName} and Kerala Lottery, newest first.
        Search by date, or filter by month and year. Please verify numbers against official
        publications.
      </p>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <PastResultsList
          chart="nalla_neram"
          title={`${siteName} Past Results`}
          note={`Past ${siteName} winning numbers by date. Where a full result is published, open it for prize details and the official PDF.`}
          onOpen={onOpen}
          pageSize={20}
          heading="h2"
        />
        <PastResultsList
          chart="kerala"
          title="Kerala Lottery Past Results"
          note="Past Kerala Lottery winning numbers by date. This site is not affiliated with official lottery authorities — please verify against official publications."
          onOpen={onOpen}
          pageSize={20}
          heading="h2"
        />
      </div>
    </section>
  );
}

function ArchiveSection({
  onOpen, archiveYears, siteName, onToday, onChart,
}: {
  onOpen: (id: number, slug?: string) => void; archiveYears: number; siteName: string;
  onToday: () => void; onChart: () => void;
}) {
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [searchDate, setSearchDate] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["archive", year, month, searchDate, page],
    queryFn: () => api.listArchive({ year, month, searchDate: searchDate || null, page, pageSize: 10 }),
  });
  const data = query.data;
  const resetPage = () => setPage(1);
  return (
    <section className="mx-auto max-w-[1120px] px-3 py-8 sm:px-6 lg:px-8" aria-label="Historical results archive">
      <nav aria-label="Breadcrumb" className="text-sm text-[var(--dim)]">
        <span className="font-semibold text-[var(--accent)]">{siteName}</span> › Previous Results Archive
      </nav>
      <h1 className="font-display mt-3 text-2xl text-[var(--accent)] sm:text-3xl">
        {siteName} Result Archive — Previous Daily Winning Numbers
      </h1>
      <p className="mt-2 text-[15px] text-[var(--text)]">
        Browse the published archive of the latest {archiveYears} {archiveYears === 1 ? "year" : "years"}.
        Each card shows the winning number with <strong>Full result</strong> and official <strong>PDF</strong> links.
      </p>
      <div className="mt-4">
        <QuickLinks active="previous" onToday={onToday} onChart={onChart} onPrevious={() => window.scrollTo({ top: 0 })} />
      </div>
      <div className="mt-4">
        <CountdownLine settings={{ countdownEnabled: false, countdownTargetAt: null }} hasTodayResult={false} onRefresh={() => void query.refetch()} />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Year">
          <select aria-label="Filter by year" className={inputCls} value={year ?? ""}
            onChange={(e) => { setYear(e.target.value ? Number(e.target.value) : null); resetPage(); }}>
            <option value="">All years</option>
            {(data?.years ?? []).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
        <Field label="Month">
          <select aria-label="Filter by month" className={inputCls} value={month ?? ""}
            onChange={(e) => { setMonth(e.target.value ? Number(e.target.value) : null); resetPage(); }}>
            <option value="">All months</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <Field label="Search by date">
          <input type="date" aria-label="Search results by date" className={inputCls} value={searchDate}
            onChange={(e) => { setSearchDate(e.target.value); resetPage(); }} />
        </Field>
        <div className="flex items-end">
          <button type="button" className={`${ghostBtn} w-full`}
            onClick={() => { setYear(null); setMonth(null); setSearchDate(""); resetPage(); }}>
            Clear filters
          </button>
        </div>
      </div>

      {query.isPending && <p className="py-12 text-center text-[var(--dim)]">Loading results…</p>}
      {query.error && <p className="py-12 text-center text-[var(--danger)]">Couldn&apos;t load the archive. {errMsg(query.error)}</p>}
      {data && data.items.length === 0 && (
        <div className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
          <div className="flex justify-center"><SiteLogo className="w-36 max-w-full" /></div>
          <p className="font-display mt-3 text-xl text-[var(--text)]">No results found</p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--dim)]">
            {searchDate || year || month
              ? "No published result matches these filters. Try a different date, month, or year."
              : "Published results will appear here once the first result is announced."}
          </p>
        </div>
      )}
      {data && data.items.length > 0 && (
        <>
          <p className="mt-6 text-sm text-[var(--dim)]">
            {data.total} published {data.total === 1 ? "result" : "results"} · Page {data.page} of {data.pageCount}
          </p>
          <ul className="mt-3 space-y-4">
            {data.items.map((r) => <ResultCard key={r.id} result={r} siteName={siteName} onOpen={onOpen} />)}
          </ul>
          <div className="mt-6 flex items-center justify-center gap-2">
            <button type="button" className={ghostBtn} disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button>
            {Array.from({ length: data.pageCount }, (_, i) => i + 1)
              .filter((pg) => pg === 1 || pg === data.pageCount || Math.abs(pg - data.page) <= 1)
              .map((pg, i, arr) => (
                <span key={pg} className="flex items-center gap-2">
                  {i > 0 && arr[i - 1] !== undefined && pg - (arr[i - 1] as number) > 1 && <span className="text-[var(--dim)]">…</span>}
                  <button type="button" aria-label={`Go to page ${pg}`} aria-current={pg === data.page ? "page" : undefined}
                    onClick={() => setPage(pg)}
                    className={`h-10 w-10 rounded-lg font-bold ${pg === data.page ? "brand-gradient" : "border-2 border-[var(--accent)] text-[var(--accent)]"}`}>
                    {pg}
                  </button>
                </span>
              ))}
            <button type="button" className={ghostBtn} disabled={data.page >= data.pageCount} onClick={() => setPage(data.page + 1)}>Next</button>
          </div>
        </>
      )}
    </section>
  );
}



/* Daily chart page: Date 1-31 x 11:00 AM / 1:10 PM / 2:10 PM / 5:10 PM / 6:10 PM / 8:10 PM, with
   month/year selection, previous/next month, search by date, print and
   CSV/PDF download. Numbers are admin-published only. */
function MonthlyChartSection({
  siteName, todayDate, onToday, onPrevious,
}: {
  siteName: string; todayDate: string;
  onToday: () => void; onPrevious: () => void;
}) {
  return (
    <section className="mx-auto max-w-[1120px] px-3 py-8 sm:px-6 lg:px-8" aria-label="Daily lottery chart">
      <nav aria-label="Breadcrumb" className="text-sm text-[var(--dim)]">
        <span className="font-semibold text-[var(--accent)]">{siteName}</span> › Daily Chart
      </nav>
      <h1 className="font-display mt-3 text-2xl text-[var(--accent)] sm:text-3xl">
        Daily {siteName} Lottery Chart
      </h1>
      <p className="mt-2 text-[15px] text-[var(--text)]">
        Day-by-day six-digit values from the Nalla Neram result chart for the six daily timings —{" "}
        <strong>11:00 AM</strong>, <strong>1:10 PM</strong>, <strong>2:10 PM</strong>, <strong>5:10 PM</strong>, <strong>6:10 PM</strong> and <strong>8:10 PM</strong> —
        for this month and every previous month.
      </p>
      <div className="mt-4">
        <QuickLinks active="chart" onToday={onToday} onChart={() => window.scrollTo({ top: 0 })} onPrevious={onPrevious} />
      </div>
      <DailyChartSection siteName={siteName} todayDate={todayDate} idPrefix="daily-chart-page" heading="h2" title="Daily chart by month" />
    </section>
  );
}

function ResultDetail({ id, token, siteName, onBack }: { id: number; token: string | null; siteName: string; onBack: () => void }) {
  const query = useQuery({
    queryKey: ["result-detail", id, Boolean(token)],
    queryFn: () => api.getResultDetail({ id, token }),
  });
  const result = query.data?.result ?? null;
  const pdfUrl = query.data?.pdfUrl ?? null;
  return (
    <section className="mx-auto max-w-[1120px] px-3 py-8 sm:px-6 lg:px-8" aria-label="Result details">
      {result && (
        <Seo
          title={`${drawTitle(result, siteName)}${result.drawCode ? ` ${result.drawCode}` : ""} Result ${fmtDateDots(result.resultDate)} | ${siteName} Winning Number ${result.number}`}
          description={`${drawTitle(result, siteName)}${result.drawCode ? ` ${result.drawCode}` : ""} lottery result for ${fmtDate(result.resultDate)}: winning number ${result.number}, with 1st, 2nd and 3rd prize details and the official PDF.`}
          keywords={`${BRAND_KEYWORDS}, ${drawTitle(result, siteName)} result, ${result.drawCode ?? ""} result, ${siteName} result ${fmtDateDots(result.resultDate)}, winning number ${result.number}, prize details`}
          path={resultPath(result)}
          noindex={result.isSample}
          publishedTime={result.publishedAt}
          modifiedTime={result.updatedAt}
          jsonLd={result.isSample ? undefined : {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: `${drawTitle(result, siteName)}${result.drawCode ? ` ${result.drawCode}` : ""} Result — ${fmtDate(result.resultDate)}`,
            description: `Winning number ${result.number} for ${fmtDate(result.resultDate)}, with prize details and official PDF.`,
            ...(result.publishedAt ? { datePublished: result.publishedAt } : {}),
            dateModified: result.updatedAt,
            author: { "@type": "Organization", name: siteName, alternateName: BRAND_ALTERNATES },
            publisher: { "@type": "Organization", name: siteName, alternateName: BRAND_ALTERNATES },
            inLanguage: "en-IN",
            isPartOf: { "@type": "WebSite", name: siteName, alternateName: BRAND_ALTERNATES },
          }}
        />
      )}
      <p className="text-sm text-[var(--dim)]">
        <button type="button" onClick={onBack} className="font-semibold text-[var(--accent)]">{siteName}</button>
        {" › "}Results Archive{result ? ` › ${fmtDateDots(result.resultDate)}` : ""}
      </p>
      <button type="button" onClick={onBack} className={`${ghostBtn} mt-4`}>← Back to archive</button>
      {query.isPending && <p className="py-16 text-center text-[var(--dim)]">Loading result…</p>}
      {query.error && <p className="py-16 text-center text-[var(--danger)]">Couldn&apos;t load this result. {errMsg(query.error)}</p>}
      {query.data && !result && (
        <div className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
          <p className="font-display text-xl text-[var(--text)]">Result not available</p>
          <p className="mt-2 text-sm text-[var(--dim)]">This result has not been published, or it no longer exists.</p>
        </div>
      )}
      {result && (
        <div className="mt-6">
          <h1 className="font-display text-center text-2xl text-[var(--accent)] sm:text-3xl">
            {`${drawTitle(result, siteName)}${result.drawCode ? ` ${result.drawCode}` : ""} Result`} — {fmtDate(result.resultDate)}
          </h1>
          <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_2px_10px_rgba(102,15,30,0.08)] sm:p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-numbers font-bold text-[var(--text)]">{fmtDateDots(result.resultDate)}</span>
              <span className="font-display text-lg text-[var(--accent)] uppercase">{drawTitle(result, siteName)}</span>
              {result.drawCode && (
                <span className="font-numbers rounded-md border border-[var(--gold)] px-2 py-0.5 text-xs font-bold tracking-wider text-[var(--accent)]">
                  {result.drawCode}
                </span>
              )}
              <LiveBadge result={result} />
            </div>
            <div className="mt-4">
              <ResultRoller number={result.number} />
            </div>
            <div className="result-box mt-4 rounded-lg px-4 py-3.5">
              <p className="text-[15px] text-[var(--text)]">
                Winning Number — <span className="font-numbers text-xl font-bold tracking-wider text-[var(--accent)]">{result.number}</span>
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Status: {statusLabel(result)}
                {result.publishedAt && <> · Published {fmtDateTime(result.publishedAt)}</>}
              </p>
            </div>
          </div>

          <h3 className="font-display mt-8 text-2xl text-[var(--accent)]">
            Prize Details
          </h3>
          <PrizeTierTable result={result} />

          <h3 className="font-display mt-8 text-2xl text-[var(--accent)]">
            Official PDF
          </h3>
          {pdfUrl ? (
            <>
              <div className="mt-4 overflow-hidden rounded-xl border border-[var(--border)]">
                <PdfViewer src={pdfUrl} ariaLabel={`Result document for ${fmtDate(result.resultDate)}`} className="h-[70vh] w-full" />
              </div>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <a href={pdfUrl} download={result.pdfName ?? `nalla-neram-${result.resultDate}.pdf`} className={`${primaryBtn} inline-block`}>Download PDF</a>
                <a href={pdfUrl} target="_blank" rel="noreferrer" className={`${ghostBtn} inline-block`}>View PDF</a>
              </div>
              {result.pdfName && <p className="mt-2 text-xs text-[var(--dim)]">{result.pdfName}</p>}
            </>
          ) : (
            <p className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-6 text-sm text-[var(--dim)]">
              PDF will appear once published.
            </p>
          )}
        </div>
      )}
    </section>
  );
}


const MONTHS_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
}

/* Guessing numbers portal, in the reference design: dated title, two-digit
   chips in rounded boxes, disclaimer. There are two portals, shown one
   after another with Nalla Neram first, then Kerala Lottery (KL); both are
   entered separately by the admin (Admin → Guessing Numbers). */
function GuessingSection({
  id, title, todayDate, numbers, note,
}: {
  id: string; title: string; todayDate: string; numbers: string[]; note?: string;
}) {
  return (
    <section
      id={id}
      className="mt-6 scroll-mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_2px_10px_rgba(102,15,30,0.08)] sm:p-6"
      aria-label={`${title} guessing numbers`}
    >
      <h2 className="font-display flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xl text-[var(--accent)] sm:text-2xl">
        <span>{todayDate} {title} Guessing Numbers</span>
      </h2>
      {numbers.length > 0 ? (
        <ul className="mx-auto mt-5 flex max-w-2xl flex-wrap justify-center gap-2.5" aria-label={`Today's ${title} guessing numbers`}>
          {numbers.map((n, i) => (
            <li
              key={`${n}-${i}`}
              className="font-numbers min-w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-center text-lg font-bold text-[var(--text)] shadow-[0_1px_4px_rgba(102,15,30,0.10)]"
            >
              {n}
            </li>
          ))}
        </ul>
      ) : (
        <div className="result-box mx-auto mt-5 max-w-2xl rounded-lg px-4 py-6 text-center">
          <p className="font-display text-lg text-[var(--accent)]">Guessing numbers to be updated</p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Today&apos;s {title} guessing numbers will appear here once they are published.
          </p>
        </div>
      )}
      <p className="mt-5 text-sm text-[var(--dim)]">
        Informational/educational only — not predictive; no ticket sales or betting.
        {note ? <> {note}</> : null}
      </p>
    </section>
  );
}

type YearChartCell = {
  number: string; isSample: boolean;
  timings?: Array<{ slot: string; label: string; number: string | null }>;
  resultId: number | null; drawName: string; drawCode: string | null;
};

/* Year chart in the reference design: DATE rows 1–31 × JAN–DEC columns.
   Used for both the Kerala Lottery and Nalla Neram year charts; numbers
   are admin-entered, and
   unpublished past dates show ******. */
function YearChartTable({
  chartTitle, year, todayDate, byDate, onOpen, enlarged = false,
}: {
  chartTitle: string; year: number; todayDate: string;
  byDate: Map<string, YearChartCell>;
  onOpen: (id: number, slug?: string) => void; enlarged?: boolean;
}) {
  const cellPad = enlarged ? "px-2 py-2.5" : "px-0.5 py-2 sm:px-1.5 sm:py-1.5";
  const cellText = enlarged ? "text-[15px]" : "text-[12.5px] sm:text-sm";
  const scrollRef = useRef<HTMLDivElement>(null);
  const currentYear = Number(todayDate.slice(0, 4));
  const currentMonth = Number(todayDate.slice(5, 7));
  /* On phones the full year can't fit, so open the chart already scrolled
     to the current month (DATE column stays pinned) instead of January. */
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    if (year !== currentYear || box.scrollWidth <= box.clientWidth) {
      box.scrollLeft = 0;
      return;
    }
    const th = box.querySelector<HTMLElement>(`th[data-month="${currentMonth}"]`);
    const dateCol = box.querySelector<HTMLElement>("th[data-date-col]");
    if (th) box.scrollLeft = Math.max(0, th.offsetLeft - (dateCol?.offsetWidth ?? 0) - 4);
  }, [year, currentYear, currentMonth, enlarged]);
  return (
    <div className="relative">
    <div className="flex items-center justify-center gap-2 rounded-t-lg border border-b-2 border-[var(--border)] border-b-[var(--gold)] bg-[var(--surface-alt)] px-3 py-2 text-center text-sm font-bold tracking-[0.2em] text-[var(--accent)]">
      <span>{year} CHART</span>
    </div>
    <div
      ref={scrollRef}
      className="year-chart-scroll overflow-x-auto rounded-b-lg border border-t-0 border-[var(--border)] bg-[var(--surface)]"
      tabIndex={0}
      role="region"
      aria-label={`${chartTitle} ${year} chart table — swipe or scroll sideways to see all months`}
    >
      <table
        aria-label={`${chartTitle} ${year} chart`}
        className={`w-full border-collapse text-center ${enlarged ? "min-w-[900px]" : "min-w-[700px] lg:min-w-0"}`}
      >
        <thead>
          <tr>
            <th
              scope="col"
              data-date-col=""
              className={`year-chart-date-col sticky left-0 z-20 bg-[var(--maroon)] font-bold tracking-wide text-[var(--offwhite)] ${cellPad} ${cellText}`}
            >
              DATE
            </th>
            {MONTHS_SHORT.map((m, mi) => {
              const isCurrentMonth = year === currentYear && mi + 1 === currentMonth;
              return (
              <th
                key={m}
                scope="col"
                data-month={mi + 1}
                aria-current={isCurrentMonth ? "date" : undefined}
                className={`border-l border-[var(--border)] font-bold tracking-wide ${cellPad} ${cellText} ${
                  isCurrentMonth
                    ? "bg-[var(--maroon)] text-[var(--offwhite)]"
                    : "bg-[color-mix(in_srgb,var(--gold)_20%,var(--surface))] text-[var(--danger)]"
                }`}
              >
                {m}
              </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
            <tr key={day} className={day % 2 === 0 ? "bg-[color-mix(in_srgb,var(--surface-alt)_55%,var(--surface))]" : "bg-[var(--surface)]"}>
              <th
                scope="row"
                className={`year-chart-date-col sticky left-0 z-10 border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--gold)_16%,var(--surface))] font-bold text-[var(--danger)] ${cellPad} ${cellText}`}
              >
                {day}
              </th>
              {MONTHS_SHORT.map((_, mi) => {
                const month = mi + 1;
                const valid = day <= new Date(year, month, 0).getDate();
                const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const r = valid ? byDate.get(iso) : undefined;
                const isToday = iso === todayDate;
                const isCurrentMonth = year === currentYear && month === currentMonth;
                return (
                  <td
                    key={iso}
                    className={`border-t border-l border-[var(--border)] tabular-nums ${cellPad} ${cellText} ${
                      isToday
                        ? "bg-[color-mix(in_srgb,var(--gold)_34%,var(--surface))] font-bold"
                        : isCurrentMonth && valid
                          ? "bg-[color-mix(in_srgb,var(--gold)_10%,var(--surface))]"
                          : ""
                    } ${valid ? "" : "bg-[var(--surface-alt)]"}`}
                  >
                    {!valid ? (
                      <span aria-hidden="true" />
                    ) : r && r.resultId !== null ? (
                      <button
                        type="button"
                        onClick={() => onOpen(r.resultId as number)}
                        className="font-numbers min-h-0 font-semibold tracking-normal whitespace-nowrap text-[var(--text)] underline decoration-[var(--gold)] decoration-2 underline-offset-2"
                        aria-label={`Full result for ${fmtDateShort(iso)}: ${r.number}`}
                        title={`${fmtDateShort(iso)}${r.drawName ? ` · ${r.drawName}` : ""}${r.drawCode ? ` ${r.drawCode}` : ""}`}
                      >
                        {r.timings && r.timings.length > 1 ? (
                          <span className="flex flex-col gap-0.5">
                            {r.timings.map((t) => (
                              <span key={t.slot} className="whitespace-nowrap">
                                <span className="text-[10px] font-bold text-[var(--dim)]">{t.label} </span>
                                <span>{t.number ?? "******"}</span>
                              </span>
                            ))}
                          </span>
                        ) : r.number}
                      </button>
                    ) : r ? (
                      r.timings && r.timings.length > 1 ? (
                        <span className="flex flex-col gap-0.5" title={fmtDateShort(iso)}>
                          {r.timings.map((t) => (
                            <span key={t.slot} className="whitespace-nowrap">
                              <span className="text-[10px] font-bold text-[var(--dim)]">{t.label} </span>
                              <span className="font-numbers font-semibold tracking-normal text-[var(--text)]">{t.number ?? "******"}</span>
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span
                          className="font-numbers font-semibold tracking-normal whitespace-nowrap text-[var(--text)]"
                          title={fmtDateShort(iso)}
                        >
                          {r.number}
                        </span>
                      )
                    ) : iso <= todayDate ? (
                      <span className="tracking-wider text-[var(--dim)]" aria-label={`No result published for ${fmtDateShort(iso)}`}>
                        ******
                      </span>
                    ) : (
                      <span aria-hidden="true" />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {/* Right-edge fade: months continue past the phone screen edge */}
    <div
      aria-hidden="true"
      className="pointer-events-none absolute right-px bottom-px top-10 w-8 rounded-br-lg bg-gradient-to-l from-[var(--surface)] to-transparent lg:hidden"
    />
    </div>
  );
}

/* Renders the year chart to a canvas image (WEBP/JPG download), in the
   same maroon/gold design as the on-screen table. */
function downloadYearChartImage(opts: {
  chartTitle: string; year: number; todayDate: string; format: "webp" | "jpg";
  byDate: Map<string, { number: string; isSample: boolean; timings?: Array<{ label: string; number: string | null }> }>;
}): Promise<boolean> {
  const { chartTitle, year, todayDate, format, byDate } = opts;
  const multi = [...byDate.values()].some((v) => (v.timings?.length ?? 0) > 1);
  const dateW = 84;
  const colW = multi ? 150 : 104;
  const captionH = 54;
  const headH = 44;
  const rowH = multi ? 108 : 36;
  const footerH = 46;
  const width = dateW + colW * 12;
  const height = captionH + headH + rowH * 31 + footerH;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(false);
  ctx.scale(scale, scale);
  const maroon = "#660f1e";
  const gold = "#d99a2b";
  const danger = "#b42318";
  const border = "#e0c69c";
  const alt = "#f7ecd4";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  /* Caption */
  ctx.fillStyle = alt;
  ctx.fillRect(0, 0, width, captionH);
  ctx.fillStyle = maroon;
  ctx.font = "700 22px Newsreader, Georgia, serif";
  ctx.fillText(`${chartTitle.toUpperCase()}  ·  ${year} CHART`, width / 2, captionH / 2);
  ctx.fillStyle = gold;
  ctx.fillRect(0, captionH - 3, width, 3);
  /* Header */
  const headY = captionH;
  ctx.fillStyle = maroon;
  ctx.fillRect(0, headY, dateW, headH);
  ctx.fillStyle = "#fdf6e9";
  ctx.font = "700 17px Newsreader, Georgia, serif";
  ctx.fillText("DATE", dateW / 2, headY + headH / 2);
  MONTHS_SHORT.forEach((m, mi) => {
    const x = dateW + colW * mi;
    const isCurrentMonth = year === Number(todayDate.slice(0, 4)) && mi + 1 === Number(todayDate.slice(5, 7));
    ctx.fillStyle = isCurrentMonth ? maroon : "#f3ead2";
    ctx.fillRect(x, headY, colW, headH);
    ctx.fillStyle = isCurrentMonth ? "#fdf6e9" : danger;
    ctx.fillText(m, x + colW / 2, headY + headH / 2);
  });
  /* Rows */
  ctx.font = "600 17px 'Space Grotesk', sans-serif";
  for (let day = 1; day <= 31; day += 1) {
    const y = captionH + headH + rowH * (day - 1);
    if (day % 2 === 0) {
      ctx.fillStyle = "#fffdf7";
      ctx.fillRect(0, y, width, rowH);
    }
    ctx.fillStyle = "#f3ead2";
    ctx.fillRect(0, y, dateW, rowH);
    ctx.fillStyle = danger;
    ctx.font = "700 17px Newsreader, Georgia, serif";
    ctx.fillText(String(day), dateW / 2, y + rowH / 2);
    ctx.font = "600 17px 'Space Grotesk', sans-serif";
    for (let mi = 0; mi < 12; mi += 1) {
      const month = mi + 1;
      const x = dateW + colW * mi;
      const valid = day <= new Date(year, month, 0).getDate();
      const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (!valid) {
        ctx.fillStyle = alt;
        ctx.fillRect(x, y, colW, rowH);
        continue;
      }
      if (iso === todayDate) {
        ctx.fillStyle = "#ecdcb2";
        ctx.fillRect(x, y, colW, rowH);
      }
      const r = byDate.get(iso);
      if (r && multi && r.timings && r.timings.length > 1) {
        ctx.fillStyle = "#2e1710";
        ctx.font = "600 14px 'Space Grotesk', sans-serif";
        r.timings.forEach((t, ti) => {
          ctx.fillText(`${t.label}  ${t.number ?? "******"}`, x + colW / 2, y + 14 + ti * 16);
        });
        ctx.font = "600 17px 'Space Grotesk', sans-serif";
      } else if (r) {
        ctx.fillStyle = "#2e1710";
        ctx.fillText(r.number, x + colW / 2, y + rowH / 2);
      } else if (iso <= todayDate) {
        ctx.fillStyle = "#74584a";
        ctx.fillText("******", x + colW / 2, y + rowH / 2);
      }
    }
  }
  /* Grid */
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 12; i += 1) {
    const x = dateW + colW * i - (i === 12 ? 0.5 : 0);
    ctx.beginPath();
    ctx.moveTo(x, captionH);
    ctx.lineTo(x, captionH + headH + rowH * 31);
    ctx.stroke();
  }
  for (let i = 0; i <= 31; i += 1) {
    const y = captionH + headH + rowH * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
  /* Footer */
  ctx.fillStyle = "#74584a";
  ctx.font = "500 15px Newsreader, Georgia, serif";
  ctx.fillText(
    `${chartTitle} — ****** means not published yet. Verify with official publications.`,
    width / 2,
    height - footerH / 2,
  );
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(false);
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${chartTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${year}.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        resolve(true);
      },
      format === "webp" ? "image/webp" : "image/jpeg",
      0.92,
    );
  });
}

/* One year chart (Kerala Lottery or Nalla Neram) with its own heading,
   mobile swipe table, click-to-enlarge fullscreen view and WEBP/JPG
   downloads. */
function YearChartBlock({
  chartTitle, captionText, note, year, years, onYearChange, todayDate, byDate, loading, error, onOpen,
}: {
  chartTitle: string; captionText: string; note?: string;
  year: number; years: number[]; onYearChange: (y: number) => void;
  todayDate: string; byDate: Map<string, YearChartCell>;
  loading: boolean; error: string; onOpen: (id: number, slug?: string) => void;
}) {
  const [enlarged, setEnlarged] = useState(false);
  const [downloading, setDownloading] = useState<"webp" | "jpg" | null>(null);
  const [downloadError, setDownloadError] = useState("");
  useEffect(() => {
    if (!enlarged) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setEnlarged(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enlarged]);

  const onDownload = async (format: "webp" | "jpg") => {
    setDownloading(format);
    setDownloadError("");
    try {
      const ok = await downloadYearChartImage({ chartTitle, year, todayDate, format, byDate });
      if (!ok) setDownloadError("Download failed in this browser — try the other format, or enlarge the chart and take a screenshot.");
    } catch {
      setDownloadError("Download failed in this browser — try the other format, or enlarge the chart and take a screenshot.");
    } finally {
      setDownloading(null);
    }
  };
  const downloadButtons = (
    <div className="flex flex-wrap items-center justify-center gap-2.5">
      <button
        type="button"
        className="brand-gradient min-h-11 rounded-lg px-5 py-2.5 font-bold disabled:opacity-60"
        onClick={() => void onDownload("webp")}
        disabled={downloading !== null || loading}
        aria-label={`Download the ${chartTitle} ${year} chart as a WEBP image`}
      >
        ↓ {downloading === "webp" ? "Preparing…" : "Download (WEBP)"}
      </button>
      <button
        type="button"
        className="min-h-11 rounded-lg border-2 border-[var(--gold)] bg-[var(--surface)] px-5 py-2.5 font-bold text-[var(--accent)] disabled:opacity-60"
        onClick={() => void onDownload("jpg")}
        disabled={downloading !== null || loading}
        aria-label={`Download the ${chartTitle} ${year} chart as a JPG image`}
      >
        {downloading === "jpg" ? "Preparing…" : "JPG"}
      </button>
    </div>
  );
  const yearSelect = (label: string) => (
    <select
      aria-label={label}
      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-bold text-[var(--accent)]"
      value={year}
      onChange={(e) => onYearChange(Number(e.target.value))}
    >
      {(years.includes(year) ? years : [year, ...years]).map((y) => (
        <option key={y} value={y}>{y}</option>
      ))}
    </select>
  );

  return (
    <div className="mt-8 first:mt-5">
      <h3 className="font-display flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xl text-[var(--accent)] sm:text-2xl">
        <span>{chartTitle}</span>
      </h3>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
          Year {yearSelect(`${chartTitle} year`)}
        </label>
        <button
          type="button"
          className="ml-auto rounded-lg border border-[var(--gold)] bg-[var(--surface)] px-3.5 py-2 text-sm font-bold text-[var(--accent)]"
          onClick={() => setEnlarged(true)}
          aria-label={`Enlarge the ${chartTitle} ${year} chart`}
        >
          ⛶ Click to enlarge
        </button>
      </div>
      <p className="mt-3 text-center text-[13px] font-semibold text-[var(--dim)] lg:hidden">
        ← Swipe for all months · DATE stays fixed →
      </p>
      <div className="mt-2 lg:mt-3">
        {loading ? (
          <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-10 text-center text-[var(--dim)]">
            Loading {year} chart…
          </p>
        ) : error ? (
          <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-10 text-center text-[var(--danger)]">
            Couldn&apos;t load the chart. {error}
          </p>
        ) : (
          <YearChartTable chartTitle={chartTitle} year={year} todayDate={todayDate} byDate={byDate} onOpen={onOpen} />
        )}
      </div>
      <p className="mt-2.5 text-center text-sm text-[var(--dim)]">
        {captionText} —{" "}
        <button
          type="button"
          className="font-bold text-[var(--accent)] underline decoration-[var(--gold)] decoration-2 underline-offset-2"
          onClick={() => setEnlarged(true)}
          aria-label={`Enlarge the ${chartTitle} ${year} chart`}
        >
          click to enlarge
        </button>
        . ****** means the result is not published yet.
        {note && <span className="mt-1 block">{note}</span>}
      </p>
      <div className="mt-3.5">{downloadButtons}</div>
      {downloadError && (
        <p className="mt-2 text-center text-sm font-semibold text-[var(--danger)]" role="alert">
          {downloadError}
        </p>
      )}

      {enlarged && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)] p-3 pt-safe pb-safe sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`${chartTitle} ${year} chart, enlarged`}
        >
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 pb-3">
            <h3 className="font-display flex flex-wrap items-center gap-x-3 gap-y-1 text-xl text-[var(--accent)]">
              <span>{chartTitle} — {year}</span>
                  </h3>
            <label className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
              Year {yearSelect(`Enlarged ${chartTitle} year`)}
            </label>
            <button
              type="button"
              className="brand-gradient ml-auto rounded-lg px-4 py-2 font-bold"
              onClick={() => setEnlarged(false)}
              aria-label="Close enlarged chart"
            >
              ✕ Close
            </button>
          </div>
          <div className="mx-auto w-full max-w-6xl flex-1 overflow-auto">
            <YearChartTable
              chartTitle={chartTitle}
              year={year}
              todayDate={todayDate}
              byDate={byDate}
              enlarged
              onOpen={(id, slug) => {
                setEnlarged(false);
                onOpen(id, slug);
              }}
            />
          </div>
          <p className="mx-auto w-full max-w-6xl pt-3 text-center text-sm text-[var(--dim)]">
            <span className="mb-1 block font-semibold lg:hidden">← Swipe for all months · DATE stays fixed →</span>
            ****** means the result is not published yet.
          </p>
          <div className="mx-auto w-full max-w-6xl pt-3">{downloadButtons}</div>
          {downloadError && (
            <p className="mx-auto w-full max-w-6xl pt-2 text-center text-sm font-semibold text-[var(--danger)]" role="alert">
              {downloadError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function YearChartSection({
  siteName, todayDate, todayResult, onOpen, onDaily, onWeekly, onMonthly, onFaq,
}: {
  siteName: string; todayDate: string; todayResult: ResultItem | null;
  onOpen: (id: number, slug?: string) => void;
  onDaily: () => void; onWeekly: () => void; onMonthly: () => void; onFaq: () => void;
}) {
  const currentYear = Number(todayDate.slice(0, 4)) || new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const query = useQuery({
    queryKey: ["year-charts", year],
    queryFn: () => api.getYearCharts({ year }),
  });
  const keralaByDate = useMemo(
    () =>
      new Map<string, YearChartCell>(
        (query.data?.kerala ?? []).map((r) => [
          r.entryDate,
          { number: r.number, timings: r.timings, isSample: r.isSample, resultId: null, drawName: "", drawCode: null },
        ]),
      ),
    [query.data],
  );
  const nallaByDate = useMemo(
    () =>
      new Map<string, YearChartCell>(
        (query.data?.nallaNeram ?? []).map((r) => [
          r.entryDate,
          { number: r.number, timings: r.timings, isSample: r.isSample, resultId: r.resultId, drawName: r.drawName, drawCode: r.drawCode },
        ]),
      ),
    [query.data],
  );
  const years = query.data?.years ?? [currentYear];
  const guideCls =
    "rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-3.5 py-2 text-sm font-bold text-[var(--accent)]";

  return (
    <section id="chart-guides" className="scroll-mt-6 pt-10" aria-label={`${siteName} result chart and guides`}>
      <h2 className="font-display text-[22px] text-[var(--accent)] sm:text-2xl">
        {siteName} Result Chart &amp; Guides
      </h2>
      <p className="mt-2 text-[15px] leading-relaxed text-[var(--text)]">
        The {year} charts below list the {siteName} and Kerala Lottery daily winning numbers by
        date and month. On the {siteName} chart, tap a published number to open its full result
        with prize details and the official PDF.
      </p>
      <nav className="mt-4 flex flex-wrap gap-2.5" aria-label="Chart and guide links">
        <button type="button" className={guideCls} onClick={onDaily}>Daily Result</button>
        <button type="button" className={guideCls} onClick={onWeekly}>Weekly / Previous Results</button>
        <button type="button" className={guideCls} onClick={onMonthly}>Daily Chart</button>
        <button type="button" className={guideCls} onClick={() => scrollToId("chart-guides")}>Yearly Chart</button>
        <button type="button" className={guideCls} onClick={onFaq}>FAQ / About {siteName}</button>
        <button
          type="button"
          className={guideCls}
          onClick={() => (todayResult ? onOpen(todayResult.id, resultSlug(todayResult)) : onDaily())}
        >
          Today&apos;s Result PDF
        </button>
      </nav>

      <YearChartBlock
        chartTitle={`${siteName} Lottery Result Chart`}
        captionText={`${siteName} daily results`}
        year={year}
        years={years}
        onYearChange={setYear}
        todayDate={todayDate}
        byDate={nallaByDate}
        loading={query.isPending}
        error={query.error ? errMsg(query.error) : ""}
        onOpen={onOpen}
      />
      <YearChartBlock
        chartTitle="Kerala Lottery Result Chart"
        captionText="Kerala Lottery results"
        note="This site is not affiliated with the Kerala State Lotteries Department — please verify numbers with official publications."
        year={year}
        years={years}
        onYearChange={setYear}
        todayDate={todayDate}
        byDate={keralaByDate}
        loading={query.isPending}
        error={query.error ? errMsg(query.error) : ""}
        onOpen={onOpen}
      />
    </section>
  );
}


/* About copy supplied verbatim by the user (2026-12-20). */
function AboutLotteryText() {
  const p = "mt-3 leading-relaxed text-[var(--text)]";
  return (
    <div className="max-w-3xl">
      <p className={p}>
        Welcome to <strong>Nalla Neram Lottery</strong>, your online destination for the latest
        lottery news, updates, results, and information. Our goal is to provide visitors with easy
        access to timely lottery-related information through a simple, user-friendly, and
        informative platform.
      </p>
      <p className={p}>
        At Nalla Neram Lottery, we focus on sharing lottery updates, daily lottery information,
        winning number announcements, result details, and other relevant lottery news in one
        convenient place. We aim to make it easier for visitors to stay informed and find the
        lottery information they are looking for.
      </p>
      <p className={p}>
        Whether you are searching for{" "}
        <strong>
          Nalla Neram Lottery Results, Latest Lottery Updates, Daily Lottery Results, Winning
          Lottery Numbers, or Lottery News
        </strong>
        , our website is designed to help you find relevant information quickly and conveniently.
      </p>
      <p className={p}>
        Many visitors find us by searching <strong>nallaneram</strong> or{" "}
        <strong>klnallaneram</strong> — both lead here, to <strong>KL Nalla Neram</strong>:
        the daily winning numbers at <strong>11:00 AM</strong>, <strong>1:10 PM</strong>, <strong>2:10 PM</strong>, <strong>5:10 PM</strong>, <strong>6:10 PM</strong> and <strong>8:10 PM</strong> IST, guessing numbers for Nalla Neram and Kerala Lottery
        (KL), daily and yearly result charts, and date-wise past results in one place.
      </p>
      <p className={p}>
        We believe in providing clear, accessible, and regularly updated content to create a better
        browsing experience for our visitors.
      </p>
      <p className={`${p} font-bold text-[var(--accent)]`}>
        Nalla Neram Lottery – Your Destination for Lottery Updates and Information.
      </p>
      <p className="mt-3 text-sm leading-relaxed text-[var(--dim)] italic">
        Disclaimer: This website is intended for informational purposes only. Please verify lottery
        results and announcements through the relevant official sources. Participation in lotteries
        is subject to applicable laws and regulations.
      </p>
    </div>
  );
}

function HomePage({
  home, onOpen, goArchive, goChart, goPast, onRefresh,
}: {
  home: Home; onOpen: (id: number, slug?: string) => void; goArchive: () => void; goChart: () => void; goPast: () => void; onRefresh: () => void;
}) {
  const { settings, todayResult, recent } = home;
  const siteName = settings.siteName;
  const todayLabel = fmtDate(home.todayDate);
  const [showOlder, setShowOlder] = useState(false);
  // Latest 3 result cards first; "Show older results" expands the rest inline.
  const visibleCards = showOlder ? recent : recent.slice(0, 3);
  const linkCls = "font-bold text-[var(--accent)] underline decoration-[var(--gold)] decoration-2 underline-offset-2";
  return (
    <div className="mx-auto max-w-[1120px] px-3 sm:px-6 lg:px-8">
      {/* Compact title row so the roller itself is on the main screen. */}
      <div className="mt-5 flex items-center gap-4 sm:gap-6 lg:mt-7 lg:gap-8">
        <KathakaliArt className="w-16 sm:w-28 lg:w-36" />
        <div className="min-w-0">
          <h1 className="font-display text-[22px] leading-tight text-[var(--accent)] sm:text-[28px] lg:text-4xl">
            {siteName} Result Today — KL {siteName} Daily Winning Number
          </h1>
          <div className="mt-2 flex items-center gap-2.5">
            <span aria-hidden="true" className="h-px w-7 shrink-0 bg-[var(--gold)] sm:w-10" />
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rotate-45 bg-[var(--gold)]" />
            <p className="tagline text-[17px] leading-snug font-semibold text-[var(--accent)] sm:text-xl lg:text-2xl">
              {settings.tagline}
            </p>
          </div>
          <p className="mt-1.5 text-sm text-[var(--dim)]">
            <span className="font-semibold text-[var(--accent)]">{siteName}</span> › Today&apos;s Result
          </p>
        </div>
      </div>

      {/* 1. Main screen: today's result roller (Nalla Neram first).
          The admin sets a six-digit number for each timing — 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM — and the time it appears; past results
          sit in the column at the bottom of the roller card. */}
      <h2 id="today-result" className="font-display mt-6 scroll-mt-6 text-[22px] text-[var(--accent)] sm:text-2xl">
        {siteName} Result Today — {todayLabel}
      </h2>
      <p className="mt-2 text-[15px] text-[var(--text)]">
        Winning numbers are announced six times a day — <strong>11:00 AM</strong>, <strong>1:10 PM</strong>, <strong>2:10 PM</strong>, <strong>5:10 PM</strong>, <strong>6:10 PM</strong> and <strong>8:10 PM</strong> (IST) — with{" "}
        <strong>Full result</strong> and official <strong>PDF</strong> links on each card below.
      </p>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={onRefresh}
          className="brand-gradient rounded-md px-3.5 py-1.5 text-sm font-bold"
          aria-label="Refresh results"
        >
          ↻ Refresh
        </button>
      </div>

      <div className="mt-3">
        <RollerSection home={home} siteName={siteName} />
      </div>

      {visibleCards.length > 0 && (
        <ul className="mt-4 grid gap-4 lg:grid-cols-2">
          {visibleCards.map((r) => (
            <ResultCard key={r.id} result={r} siteName={siteName} onOpen={onOpen} />
          ))}
        </ul>
      )}

      {recent.length === 0 && !todayResult && (
        <p className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-8 text-center text-sm text-[var(--dim)]">
          No results have been published yet. Once the first daily result is announced, it will be listed here and kept in the archive.
        </p>
      )}

      {recent.length > 3 && !showOlder ? (
        <button
          type="button"
          onClick={() => setShowOlder(true)}
          className="mt-4 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-left font-bold text-[var(--accent)]"
          aria-label="Show older results"
          aria-expanded={false}
        >
          Show older results ›
        </button>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={goArchive}
            className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-left font-bold text-[var(--accent)]"
            aria-label="Browse the full results archive"
          >
            Previous results — browse the full archive ›
          </button>
          <button
            type="button"
            onClick={goChart}
            className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-left font-bold text-[var(--accent)]"
            aria-label="Open the daily chart"
          >
            Daily chart ›
          </button>
        </div>
      )}

      {/* 2. Guessing numbers: two portals, one after another —
          Nalla Neram first, then Kerala Lottery (KL). Both are
          entered separately by the admin. */}
      <GuessingSection
        id="guessing-numbers"
        title={`${siteName} Lottery`}
        todayDate={home.todayDate}
        numbers={home.guessingNumbers}
      />
      <GuessingSection
        id="kerala-guessing-numbers"
        title="Kerala Lottery (KL)"
        todayDate={home.todayDate}
        numbers={home.keralaGuessingNumbers}
        note="This site is not affiliated with official lottery authorities — please verify against official publications."
      />

      {/* 3. Description. */}
      <section id="description" className="scroll-mt-6 pt-10" aria-label={`About the ${siteName} daily result`}>
        <h2 className="font-display text-center text-[22px] text-[var(--text)] sm:text-2xl">
          {siteName} Daily Result: Today&apos;s Winning Number
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-[15px] leading-relaxed text-[var(--text)]">
          The daily six-digit result is announced here first, then preserved in the archive
          with the official result document for each date. Rooted in Kerala&apos;s Kathakali
          tradition — one number, announced at the appointed time, recorded faithfully for
          everyone to verify.
        </p>
        <p className="mx-auto mt-3 max-w-2xl text-center text-[15px] leading-relaxed text-[var(--text)]">
          For complete archives, charts, and detailed past results, explore the sections below.
          These links help you quickly find{" "}
          <button type="button" className={linkCls} onClick={() => scrollToId("today-result")}>Daily</button>,{" "}
          <button type="button" className={linkCls} onClick={goArchive}>Weekly</button>,{" "}
          <button type="button" className={linkCls} onClick={goChart}>Monthly</button>, and{" "}
          <button type="button" className={linkCls} onClick={() => scrollToId("chart-guides")}>Yearly</button>{" "}
          {siteName} charts, along with{" "}
          <button type="button" className={linkCls} onClick={() => scrollToId("faq")}>FAQs</button> and previous results.
          Looking for today&apos;s official result PDF? Go to the{" "}
          <button type="button" className={linkCls} onClick={() => scrollToId("today-result")}>today&apos;s result section</button>.
        </p>
        <div className="updated-banner mt-5 flex flex-wrap items-center gap-3 px-4 py-3.5">
          <p className="min-w-0 flex-1 text-[15px] text-[var(--text)]">
            <strong>Updated on {todayLabel} (IST):</strong> This page is updated daily with the latest{" "}
            {siteName} result.
          </p>
          <button type="button" onClick={onRefresh} className="rounded-md border border-[var(--gold)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-bold text-[var(--accent)]" aria-label="Refresh this page">
            ↻ Refresh
          </button>
        </div>
        <div className="mt-4">
          <QuickLinks
            active="today"
            onToday={() => document.getElementById("today-result")?.scrollIntoView({ behavior: "smooth" })}
            onChart={goChart}
            onPrevious={goArchive}
          />
        </div>
      </section>

      {/* 4. Past results — Nalla Neram first, then Kerala Lottery.
          Admin-controlled in Admin → Year Charts & Past Results. */}
      <section id="past-results" className="scroll-mt-6 pt-10" aria-label="Past results">
        <h2 className="font-display text-[22px] text-[var(--accent)] sm:text-2xl">
          Past Results — {siteName} &amp; Kerala Lottery
        </h2>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[var(--text)]">
          Date-wise past winning numbers for both {siteName} and Kerala Lottery, newest first.
          Search by date, or filter by month and year.
        </p>
        <div className="mt-5 grid items-start gap-6 lg:grid-cols-2">
          <PastResultsList
            chart="nalla_neram"
            title={`${siteName} Past Results`}
            note={`Past ${siteName} winning numbers by date. Where a full result is published, open it for prize details and the official PDF.`}
            onOpen={onOpen}
            pageSize={10}
          />
          <PastResultsList
            chart="kerala"
            title="Kerala Lottery Past Results"
            note="Past Kerala Lottery winning numbers by date. This site is not affiliated with official lottery authorities — please verify against official publications."
            onOpen={onOpen}
            pageSize={10}
          />
        </div>
        <button
          type="button"
          onClick={goPast}
          className="mt-5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-left font-bold text-[var(--accent)]"
          aria-label="Open the full past results page for Nalla Neram and Kerala Lottery"
        >
          Past Results — {siteName} &amp; Kerala full archive ›
        </button>
      </section>

      {/* 5. Daily result table (six timings), then 6. the past-data
          year charts — Nalla Neram first, then Kerala Lottery —
          both admin-controlled in Admin → Year Charts & Past Results. */}
      <section id="result-tables" className="scroll-mt-6 pt-10" aria-label={`${siteName} daily result table`}>
        <h2 className="font-display text-[22px] text-[var(--accent)] sm:text-2xl">
          {siteName} Daily Result Table
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--text)]">
          The daily {siteName} chart, updated by the administrator at the six result timings
          (<strong>11:00 AM</strong>, <strong>1:10 PM</strong>, <strong>2:10 PM</strong>, <strong>5:10 PM</strong>, <strong>6:10 PM</strong>, <strong>8:10 PM</strong>).
        </p>
        <DailyChartSection
          siteName={siteName}
          todayDate={home.todayDate}
          idPrefix="daily-chart"
          heading="h3"
          title={`Daily ${siteName} Lottery Chart`}
        />
      </section>

      <YearChartSection
        siteName={siteName}
        todayDate={home.todayDate}
        todayResult={todayResult}
        onOpen={onOpen}
        onDaily={() => scrollToId("today-result")}
        onWeekly={goArchive}
        onMonthly={goChart}
        onFaq={() => scrollToId("faq")}
      />

      <section id="about" className="scroll-mt-6 pt-12" aria-label="About Nalla Neram Lottery">
        <div className="main-bar rounded-md px-3.5 py-2 text-[15px] font-bold">About</div>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <SiteLogo className="w-28 max-w-full" />
          <h2 className="font-display text-2xl text-[var(--accent)]">About Nalla Neram Lottery</h2>
        </div>
        <AboutLotteryText />
      </section>

      {/* FAQ — visible answers mirrored in the FAQPage JSON-LD. */}
      <section id="faq" className="scroll-mt-6 py-12" aria-label={`${siteName} result frequently asked questions`}>
        <div className="main-bar rounded-md px-3.5 py-2 text-[15px] font-bold">FAQ</div>
        <h2 className="font-display mt-5 text-2xl text-[var(--accent)]">
          {siteName} Result — Frequently Asked Questions
        </h2>
        <div className="mt-4 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {FAQ_ITEMS.map((item) => (
            <details key={item.q} className="group px-4 py-1 sm:px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-[15px] font-bold text-[var(--accent)] [&::-webkit-details-marker]:hidden">
                <h3 className="text-[15px] font-bold">{item.q}</h3>
                <span aria-hidden="true" className="shrink-0 text-lg text-[var(--gold-deep)] transition-transform duration-200 group-open:rotate-45">+</span>
              </summary>
              <p className="pb-4 text-[15px] leading-relaxed text-[var(--text)]">{item.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}


/* ---------- Admin: login ---------- */
function AdminLogin({ onLogin }: { onLogin: (token: string, admin: Admin) => void }) {
  const setupStatus = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => api.getSetupStatus({}),
  });
  const [setupUsername, setSetupUsername] = useState("");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupName, setSetupName] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupRecovery, setSetupRecovery] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [loginStep, setLoginStep] = useState<"credentials" | "otp">("credentials");
  const [challengeToken, setChallengeToken] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [recoveryPhrase, setRecoveryPhrase] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  const setup = useMutation({
    mutationFn: () =>
      api.setupAdmin({
        username: setupUsername.trim(),
        email: setupEmail.trim(),
        displayName: setupName.trim(),
        password: setupPassword,
        recoveryPhrase: setupRecovery.trim(),
      }),
    onSuccess: (data) => onLogin(data.token, data.admin),
    onError: (e) => setError(errMsg(e)),
  });
  const login = useMutation({
    mutationFn: () => api.startLoginOtp({ identifier: identifier.trim(), password, email: loginEmail.trim() }),
    onSuccess: (data) => {
      setChallengeToken(data.challengeToken);
      setMaskedEmail(data.maskedEmail);
      setOtpCode("");
      setLoginStep("otp");
      setResendIn(30);
      setError("");
      setNotice(`A verification code was sent to ${data.maskedEmail}. It expires in ${data.expiresInMinutes} minutes.`);
      window.setTimeout(() => otpRefs.current[0]?.focus(), 0);
    },
    onError: (e) => setError(errMsg(e)),
  });
  const verifyOtp = useMutation({
    mutationFn: () => api.verifyLoginOtp({ challengeToken, otp: otpCode }),
    onSuccess: (data) => onLogin(data.token, data.user),
    onError: (e) => setError(errMsg(e)),
  });
  const resendOtp = useMutation({
    mutationFn: () => api.resendLoginOtp({ challengeToken }),
    onSuccess: (data) => {
      setMaskedEmail(data.maskedEmail);
      setOtpCode("");
      setResendIn(30);
      setError("");
      setNotice(`A new verification code was sent to ${data.maskedEmail}.`);
      otpRefs.current[0]?.focus();
    },
    onError: (e) => setError(errMsg(e)),
  });
  const forgot = useMutation({
    mutationFn: () =>
      api.forgotPassword({ identifier: identifier.trim(), recoveryPhrase, newPassword }),
    onSuccess: () => {
      setMode("login");
      setPassword("");
      setRecoveryPhrase("");
      setNewPassword("");
      setError("");
      setNotice("Password reset successfully. Log in with your new password.");
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!identifier.trim()) {
      setError("Enter your username or email.");
      return;
    }
    if (loginStep === "otp") {
      if (!/^\d{6}$/.test(otpCode)) {
        setError("Enter the six-digit verification code.");
        return;
      }
      verifyOtp.mutate();
      return;
    }
    if (mode === "login") {
      if (!password) {
        setError("Enter your password.");
        return;
      }
      if (!/^[^\s@]+@gmail\.com$/i.test(loginEmail.trim())) {
        setError("Enter the Gmail address saved for this admin account.");
        return;
      }
      login.mutate();
    } else {
      if (!recoveryPhrase.trim()) {
        setError("Enter your recovery phrase.");
        return;
      }
      if (newPassword.length < 8) {
        setError("New password must be at least 8 characters.");
        return;
      }
      forgot.mutate();
    }
  };

  return (
    <section className="admin-login-page mx-auto max-w-[600px] px-7 pb-10 pt-4" aria-label="Admin login">
      <div>
        <div className="flex justify-center"><SiteLogo className="w-64 max-w-full" /></div>
        <h2 className="font-display mt-3 text-center text-4xl leading-tight text-[var(--text)]">
          {setupStatus.data?.needsSetup
            ? "First-Time Admin Setup"
            : loginStep === "otp"
              ? "Verify Your Email"
            : mode === "login"
                ? "Admin Login"
                : "Reset Password"}
        </h2>
        <p className="mt-2 text-center text-lg text-[var(--accent)]">
          {setupStatus.data?.needsSetup
            ? setupStatus.data.canSetup
              ? "Create the administrator account for this website. You will use these credentials to publish results — keep them safe and share them only with the authorised admin."
              : "The administrator account has not been created yet. The site owner must open this page and complete the one-time setup first."
            : loginStep === "otp"
              ? `Enter the six-digit code sent to ${maskedEmail}.`
            : mode === "login"
                ? "Authorised administrators only."
                : "Use the recovery phrase set in Settings to choose a new password."}
        </p>
        <Notice text={notice} tone="ok" />
        <Notice text={error} tone="err" />
        {setupStatus.data?.needsSetup && setupStatus.data.canSetup && (
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              if (setupUsername.trim().length < 3) return setError("Choose a username of at least 3 characters.");
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(setupEmail.trim())) return setError("Enter a valid admin email address.");
              if (!setupName.trim()) return setError("Enter the admin display name.");
              if (setupPassword.length < 8) return setError("Password must be at least 8 characters.");
              if (setupRecovery.trim().length < 6) return setError("Recovery phrase must be at least 6 characters.");
              setup.mutate();
            }}
          >
            <Field label="Admin username">
              <input {...FIELDS.setupAdmin.username} aria-label="Admin username" autoComplete="username" className={inputCls} value={setupUsername} onChange={(e) => setSetupUsername(e.target.value)} placeholder="e.g. nallaneram-admin" />
            </Field>
            <Field label="Admin email">
              <input {...FIELDS.setupAdmin.email} aria-label="Admin email" autoComplete="email" className={inputCls} value={setupEmail} onChange={(e) => setSetupEmail(e.target.value)} placeholder="admin@example.com" />
            </Field>
            <Field label="Display name">
              <input {...FIELDS.setupAdmin.displayName} aria-label="Admin display name" className={inputCls} value={setupName} onChange={(e) => setSetupName(e.target.value)} placeholder="Administrator" />
            </Field>
            <Field label="Password">
              <div className="relative">
                <input {...FIELDS.setupAdmin.password} aria-label="Admin password" autoComplete="new-password" type={showPassword ? "text" : "password"} className={`${inputCls} pr-20`} value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)} placeholder="At least 8 characters" />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg px-2.5 py-1 text-sm font-semibold text-[var(--accent)]">
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>
            <Field label="Recovery phrase" hint="Used if the password is forgotten. Only the admin should know it.">
              <input {...FIELDS.setupAdmin.recoveryPhrase} aria-label="Recovery phrase" className={inputCls} value={setupRecovery} onChange={(e) => setSetupRecovery(e.target.value)} placeholder="A phrase only the admin knows" />
            </Field>
            <button type="submit" disabled={setup.isPending} className={`${primaryBtn} w-full`}>
              {setup.isPending ? "Creating account…" : "Create admin account"}
            </button>
          </form>
        )}
        {!setupStatus.data?.needsSetup && loginStep === "otp" && (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="Email verification code">
              <div className="flex justify-center gap-2" role="group" aria-label="Six-digit email verification code">
                {Array.from({ length: 6 }, (_, index) => (
                  <input
                    key={index}
                    ref={(element) => { otpRefs.current[index] = element; }}
                    aria-label={`Verification digit ${index + 1} of 6`}
                    className={`${inputCls} font-numbers h-14 w-11 px-1 text-center text-2xl font-bold sm:w-12`}
                    inputMode="numeric"
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    maxLength={index === 0 ? 6 : 1}
                    value={otpCode[index] ?? ""}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, "");
                      if (digits.length > 1) {
                        const next = digits.slice(0, 6);
                        setOtpCode(next);
                        otpRefs.current[Math.min(next.length, 5)]?.focus();
                        return;
                      }
                      const next = otpCode.padEnd(6, " ").split("");
                      next[index] = digits || " ";
                      setOtpCode(next.join("").trimEnd());
                      if (digits && index < 5) otpRefs.current[index + 1]?.focus();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Backspace" && !otpCode[index] && index > 0) otpRefs.current[index - 1]?.focus();
                    }}
                    onPaste={(event) => {
                      event.preventDefault();
                      const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                      if (pasted) {
                        setOtpCode(pasted);
                        otpRefs.current[Math.min(pasted.length, 5)]?.focus();
                      }
                    }}
                  />
                ))}
              </div>
            </Field>
            <button type="submit" disabled={verifyOtp.isPending} className={`${primaryBtn} w-full`}>
              {verifyOtp.isPending ? "Verifying…" : "Verify & Log in"}
            </button>
            <button
              type="button"
              disabled={resendIn > 0 || resendOtp.isPending}
              className="w-full text-center text-sm font-semibold text-[var(--accent)] disabled:opacity-60"
              onClick={() => { setError(""); resendOtp.mutate(); }}
            >
              {resendOtp.isPending ? "Sending…" : resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
            </button>
            <button
              type="button"
              className="w-full text-center text-sm text-[var(--dim)]"
              onClick={() => {
                setLoginStep("credentials");
                setChallengeToken("");
                setOtpCode("");
                setNotice("");
                setError("");
              }}
            >
              Back to login
            </button>
          </form>
        )}
        {!setupStatus.data?.needsSetup && loginStep === "credentials" && (
        <form onSubmit={submit} className="mt-6 space-y-5">
          <Field label="Username or email">
            <input
              {...FIELDS.login.identifier}
              aria-label="Username or email"
              autoComplete="username"
              className={adminInputCls}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin"
            />
          </Field>
          {mode === "login" ? (
            <>
            <Field label="Gmail address" hint="Must match the email saved for this admin account.">
              <input
                type="email"
                aria-label="Gmail address"
                autoComplete="email"
                className={adminInputCls}
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="admin@gmail.com"
              />
            </Field>
            <Field label="Password">
              <div className="relative">
                <input
                  {...FIELDS.login.password}
                  aria-label="Password"
                  autoComplete="current-password"
                  type={showPassword ? "text" : "password"}
                  className={`${adminInputCls} pr-20`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg px-2.5 py-1 text-base font-bold text-[var(--accent)]"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>
            </>
          ) : (
            <>
              <Field label="Recovery phrase" hint="The phrase set by the administrator in Settings.">
                <input
                  {...FIELDS.forgotPassword.recoveryPhrase}
                  aria-label="Recovery phrase"
                  className={inputCls}
                  value={recoveryPhrase}
                  onChange={(e) => setRecoveryPhrase(e.target.value)}
                  placeholder="Recovery phrase"
                />
              </Field>
              <Field label="New password">
                <div className="relative">
                  <input
                    {...FIELDS.forgotPassword.newPassword}
                    aria-label="New password"
                    autoComplete="new-password"
                    type={showPassword ? "text" : "password"}
                    className={`${inputCls} pr-20`}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg px-2.5 py-1 text-sm font-semibold text-[var(--accent)]"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </Field>
            </>
          )}
          <button type="submit" disabled={login.isPending || forgot.isPending} className="admin-login-button w-full rounded-lg bg-[var(--accent)] px-5 py-3.5 text-xl font-bold text-[var(--cream)] disabled:opacity-60">
            {login.isPending || forgot.isPending
              ? "Please wait…"
              : mode === "login"
                ? "Log in"
                : "Reset password"}
          </button>
        </form>
        )}
        {!setupStatus.data?.needsSetup && loginStep === "credentials" && (
        <button
          type="button"
          className="mt-5 w-full text-center text-lg font-bold text-[var(--accent)]"
          onClick={() => {
            setMode(mode === "login" ? "forgot" : "login");
            setError("");
            setNotice("");
          }}
        >
          {mode === "login" ? "Forgot password?" : "Back to login"}
        </button>
        )}
      </div>
    </section>
  );
}

/* ---------- Admin: result form ---------- */
function SixDigitInput({
  value, onChange, labelPrefix = "Result number",
}: {
  value: string; onChange: (v: string) => void; labelPrefix?: string;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.padEnd(6, " ").slice(0, 6).split("");
  const setDigit = (i: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = digits.map((d, j) => (j === i ? " " : d)).join("").trimEnd();
      onChange(next.replace(/\s/g, ""));
      return;
    }
    if (cleaned.length > 1) {
      onChange(cleaned.slice(0, 6));
      refs.current[Math.min(5, cleaned.length)]?.focus();
      return;
    }
    const arr = value.padEnd(6, " ").slice(0, 6).split("");
    arr[i] = cleaned;
    onChange(arr.join("").replace(/\s/g, ""));
    if (i < 5) refs.current[i + 1]?.focus();
  };
  return (
    <div className="flex gap-1.5 sm:gap-2" role="group" aria-label={`${labelPrefix} — six digit number`}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          aria-label={`${labelPrefix} digit ${i + 1} of 6`}
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          className="font-numbers h-16 w-11 rounded-lg border-2 border-[var(--gold)] bg-[var(--maroon)] text-center text-3xl font-bold text-[#e9c96f] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] sm:h-[4.5rem] sm:w-14 sm:text-4xl"
          value={d.trim()}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !digits[i]?.trim() && i > 0) refs.current[i - 1]?.focus();
          }}
          onPaste={(e) => {
            e.preventDefault();
            const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
            if (text) onChange(text);
          }}
        />
      ))}
    </div>
  );
}

function PdfControls({
  token, result, onChanged, notify,
}: {
  token: string;
  result: ResultItem;
  onChanged: () => void;
  notify: (msg: string, tone: "ok" | "err") => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (!file.name.toLowerCase().endsWith(".pdf")) throw new Error("Only PDF files are allowed.");
      if (file.size > 10 * 1024 * 1024) throw new Error("PDF is too large (maximum 10 MB).");
      const dataBase64 = await fileToBase64(file);
      return api.uploadPdf({ token, resultId: result.id, fileName: file.name, dataBase64 });
    },
    onSuccess: () => {
      notify(`PDF attached to ${fmtDateShort(result.resultDate)}.`, "ok");
      onChanged();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  const remove = useMutation({
    mutationFn: () => api.deletePdf({ token, resultId: result.id }),
    onSuccess: () => {
      notify(`PDF removed from ${fmtDateShort(result.resultDate)}.`, "ok");
      onChanged();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        aria-label={`Upload PDF for ${fmtDateShort(result.resultDate)}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload.mutate(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className={smallBtn}
        disabled={upload.isPending}
        onClick={() => fileRef.current?.click()}
        aria-label={`${result.hasPdf ? "Replace" : "Upload"} PDF for ${fmtDateShort(result.resultDate)}`}
      >
        {upload.isPending ? "Uploading…" : result.hasPdf ? "Replace PDF" : "Upload PDF"}
      </button>
      {result.hasPdf && (
        <button
          type="button"
          className={smallBtn}
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
          aria-label={`Delete PDF for ${fmtDateShort(result.resultDate)}`}
        >
          Delete PDF
        </button>
      )}
    </span>
  );
}

function ResultForm({
  token, existing, defaultDate, defaultPublishTime, onSaved, notify,
}: {
  token: string;
  existing: ResultItem | null;
  defaultDate: string;
  defaultPublishTime: string;
  onSaved: () => void;
  notify: (msg: string, tone: "ok" | "err") => void;
}) {
  const [resultDate, setResultDate] = useState(existing?.resultDate ?? defaultDate);
  const [number, setNumber] = useState(existing?.number ?? "");
  const [drawName, setDrawName] = useState(existing?.drawName ?? "");
  const [drawCode, setDrawCode] = useState(existing?.drawCode ?? "");
  const [drawTime, setDrawTime] = useState<string>(
    DAILY_SLOTS.some((slot) => slot.time === (existing?.drawTime ?? defaultPublishTime))
      ? ((existing?.drawTime ?? defaultPublishTime) as string)
      : "11:00",
  );
  const [tiers, setTiers] = useState({
    firstAmount: existing?.firstPrizeAmount?.toString() ?? "",
    firstTicket: existing?.firstPrizeTicket ?? "",
    secondAmount: existing?.secondPrizeAmount?.toString() ?? "",
    secondTicket: existing?.secondPrizeTicket ?? "",
    thirdAmount: existing?.thirdPrizeAmount?.toString() ?? "",
    thirdTicket: existing?.thirdPrizeTicket ?? "",
  });
  const setTier = (key: keyof typeof tiers, value: string) =>
    setTiers((t) => ({ ...t, [key]: value }));
  const amountOrNull = (v: string) => (v.trim() ? Number(v.replace(/[₹,\s]/g, "")) : null);
  const ticketOrNull = (v: string) => (v.trim() ? v.trim() : null);
  const [publishAt, setPublishAt] = useState(
    existing?.publishAt ? toLocalInput(existing.publishAt) : `${defaultDate}T${defaultPublishTime}`,
  );
  const [error, setError] = useState("");
  const [confirmPublish, setConfirmPublish] = useState(false);
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: (mode: "draft" | "schedule" | "publish") =>
      api.saveResult({
        token,
        id: existing?.id ?? null,
        resultDate,
        number,
        drawName: drawName.trim(),
        drawCode: drawCode.trim(),
        drawTime: (DAILY_SLOTS.find((slot) => slot.time === drawTime)?.time ?? null) as "11:00" | "13:10" | "14:10" | "17:10" | "18:10" | "20:10" | null,
        firstPrizeAmount: amountOrNull(tiers.firstAmount),
        firstPrizeTicket: ticketOrNull(tiers.firstTicket),
        secondPrizeAmount: amountOrNull(tiers.secondAmount),
        secondPrizeTicket: ticketOrNull(tiers.secondTicket),
        thirdPrizeAmount: amountOrNull(tiers.thirdAmount),
        thirdPrizeTicket: ticketOrNull(tiers.thirdTicket),
        publishAt: publishAt ? new Date(publishAt).toISOString() : null,
        mode,
      }),
    onSuccess: (data, mode) => {
      setConfirmPublish(false);
      notify(
        mode === "publish"
          ? data.result.status === "scheduled"
            ? `Result for ${fmtDateShort(data.result.resultDate)} scheduled for ${fmtDateTime(data.result.publishAt)}.`
            : `Result for ${fmtDateShort(data.result.resultDate)} published: ${data.result.number}.`
          : mode === "schedule"
            ? `Result for ${fmtDateShort(data.result.resultDate)} scheduled.`
            : `Draft saved for ${fmtDateShort(data.result.resultDate)}.`,
        "ok",
      );
      void queryClient.invalidateQueries();
      onSaved();
    },
    onError: (e) => {
      setConfirmPublish(false);
      setError(errMsg(e));
    },
  });

  const validate = (mode: "draft" | "schedule" | "publish"): boolean => {
    setError("");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(resultDate)) {
      setError("Choose the result date.");
      return false;
    }
    if (!/^\d{6}$/.test(number)) {
      setError("Enter exactly six digits for the result number.");
      return false;
    }
    if (!drawName.trim()) {
      setError("Enter the draw name (for example, the name of this draw).");
      return false;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(drawCode.trim())) {
      setError("Enter the draw code using letters, numbers, and dashes (for example NN-306).");
      return false;
    }
    if (!DAILY_SLOTS.some((slot) => slot.time === drawTime)) {
      setError("Draw time must be one of 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, or 8:10 PM.");
      return false;
    }
    const tierChecks: Array<[string, string, string]> = [
      ["1st Prize", tiers.firstAmount, tiers.firstTicket],
      ["2nd Prize", tiers.secondAmount, tiers.secondTicket],
      ["3rd Prize", tiers.thirdAmount, tiers.thirdTicket],
    ];
    for (const [label, amount, ticket] of tierChecks) {
      if (amount.trim() && !/^\d+$/.test(amount.replace(/[₹,\s]/g, ""))) {
        setError(`${label} amount must be a whole number of rupees, or left blank to fill in later.`);
        return false;
      }
      if (ticket.trim() && !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(ticket.trim())) {
        setError(`${label} winning ticket may use letters, numbers, spaces, and dashes.`);
        return false;
      }
    }
    if (mode === "schedule" && !publishAt) {
      setError("Choose a publication date and time to schedule this result.");
      return false;
    }
    return true;
  };

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
      <h3 className="font-display text-2xl text-[var(--text)]">
        {existing ? `Edit result — ${fmtDateShort(existing.resultDate)}` : "Add daily result"}
      </h3>
      <Notice text={error} tone="err" />
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <Field label="Result date">
          <input
            type="date"
            aria-label="Result date"
            className={inputCls}
            value={resultDate}
            onChange={(e) => setResultDate(e.target.value)}
          />
        </Field>
        <Field label="Publication date & time" hint="Used for scheduling. Publishing immediately ignores a past time.">
          <input
            type="datetime-local"
            aria-label="Publication date and time"
            className={inputCls}
            value={publishAt}
            onChange={(e) => setPublishAt(e.target.value)}
          />
        </Field>
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-3">
        <Field label="Draw name" hint="Shown on the result card, e.g. the name of this draw.">
          <input
            {...FIELDS.saveResult.drawName}
            aria-label="Draw name"
            className={inputCls}
            value={drawName}
            onChange={(e) => setDrawName(e.target.value)}
            placeholder="Draw name"
          />
        </Field>
        <Field label="Draw code" hint="Letters, numbers, dashes.">
          <input
            {...FIELDS.saveResult.drawCode}
            aria-label="Draw code"
            className={inputCls}
            value={drawCode}
            onChange={(e) => setDrawCode(e.target.value)}
            placeholder="e.g. NN-306"
          />
        </Field>
        <Field label="Draw time" hint="Only the six daily result timings. Shown as the time badge; today's result shows LIVE.">
          <select
            aria-label="Draw time"
            className={inputCls}
            value={drawTime}
            onChange={(e) => setDrawTime(e.target.value)}
          >
            {DAILY_SLOTS.map((slot) => (
              <option key={slot.time} value={slot.time}>{slot.label}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="mt-6">
        <span className={labelCls}>Six-digit number</span>
        <SixDigitInput value={number} onChange={setNumber} />
        <p className="mt-2 text-xs text-[var(--dim)]">{number.length} of 6 digits entered. Paste a full number into any box.</p>
      </div>

      <fieldset className="mt-7 rounded-xl border border-[var(--border)] px-4 py-5 sm:px-5">
        <legend className="px-2 text-sm font-bold text-[var(--text)]">Prize details (optional — update later anytime)</legend>
        <p className="text-sm text-[var(--dim)]">
          Enter the 1st, 2nd, and 3rd prize amounts and winning tickets when they are known.
          Leave a tier blank until then — the public page shows a clean awaiting state, never a guessed amount.
        </p>
        <div className="mt-4 space-y-4">
          {(
            [
              ["1st Prize", "firstAmount", "firstTicket", FIELDS.saveResult.firstPrizeAmount, FIELDS.saveResult.firstPrizeTicket],
              ["2nd Prize", "secondAmount", "secondTicket", FIELDS.saveResult.secondPrizeAmount, FIELDS.saveResult.secondPrizeTicket],
              ["3rd Prize", "thirdAmount", "thirdTicket", FIELDS.saveResult.thirdPrizeAmount, FIELDS.saveResult.thirdPrizeTicket],
            ] as const
          ).map(([label, amountKey, ticketKey, amountField, ticketField]) => (
            <div key={label} className="grid gap-3 sm:grid-cols-[110px_1fr_1fr] sm:items-end">
              <span className="font-display text-[15px] text-[var(--accent)]">{label}</span>
              <Field label={`${label} amount (₹)`}>
                <input
                  {...amountField}
                  type="text"
                  inputMode="numeric"
                  aria-label={`${label} amount in rupees`}
                  className={`${inputCls} font-numbers`}
                  value={tiers[amountKey]}
                  onChange={(e) => setTier(amountKey, e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="Amount in ₹"
                />
              </Field>
              <Field label={`${label} winning ticket`}>
                <input
                  {...ticketField}
                  aria-label={`${label} winning ticket`}
                  className={inputCls}
                  value={tiers[ticketKey]}
                  onChange={(e) => setTier(ticketKey, e.target.value)}
                  placeholder="Winning ticket / number"
                />
              </Field>
            </div>
          ))}
        </div>
      </fieldset>

      <div className="arch-pattern mt-6 rounded-2xl bg-[var(--surface-alt)] px-4 py-6 text-center" aria-label="Result display">
        <p className="text-xs font-semibold tracking-widest text-[var(--dim)] uppercase">Display · {resultDate ? fmtDate(resultDate) : "No date chosen"}</p>
        <p className="font-display mt-2 text-lg text-[var(--accent)] uppercase">
          {drawName.trim() || "Draw name"}{drawCode.trim() ? ` · ${drawCode.trim()}` : ""}
          {drawTime && <span className="ml-2 align-middle text-xs font-bold text-[var(--dim)]">{fmtDrawTime(drawTime)}</span>}
        </p>
        <div className="mt-4">
          {/^\d{6}$/.test(number) ? (
            <ResultRoller number={number} animate={false} compact />
          ) : (
            <p className="py-4 text-sm text-[var(--dim)]">Enter all six digits to see the jackpot display.</p>
          )}
        </div>
        <div className="mx-auto mt-4 max-w-md text-left">
          {(
            [
              ["1st Prize", tiers.firstAmount, tiers.firstTicket],
              ["2nd Prize", tiers.secondAmount, tiers.secondTicket],
              ["3rd Prize", tiers.thirdAmount, tiers.thirdTicket],
            ] as const
          ).map(([label, a, t]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2 py-0.5 text-sm">
              <span className="font-semibold text-[var(--accent)]">{label}</span>
              <span className="text-[var(--text)]">
                {a.trim() || t.trim()
                  ? `${a.trim() ? fmtMoney(Number(a)) : "To be updated"}${t.trim() ? ` · ${t.trim()}` : ""}`
                  : "To be updated"}
              </span>
            </div>
          ))}
        </div>
      </div>

      {existing && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--surface-alt)] px-4 py-4">
          <div className="text-sm">
            <span className="font-semibold text-[var(--text)]">Result PDF:</span>{" "}
            <span className="text-[var(--dim)]">{existing.hasPdf ? existing.pdfName : "none attached"}</span>
          </div>
          <span className="ml-auto">
            <PdfControls token={token} result={existing} notify={notify} onChanged={() => void queryClient.invalidateQueries()} />
          </span>
        </div>
      )}

      <div className="mt-7 flex flex-wrap gap-3">
        <button
          type="button"
          className={ghostBtn}
          disabled={save.isPending}
          onClick={() => validate("draft") && save.mutate("draft")}
        >
          Save as draft
        </button>
        <button
          type="button"
          className={ghostBtn}
          disabled={save.isPending}
          onClick={() => validate("schedule") && save.mutate("schedule")}
        >
          Schedule publication
        </button>
        <button
          type="button"
          className={primaryBtn}
          disabled={save.isPending}
          onClick={() => validate("publish") && setConfirmPublish(true)}
        >
          Publish result
        </button>
      </div>

      {confirmPublish && (
        <ConfirmModal
          title="Publish this result?"
          body={`The ${drawName.trim()} ${drawCode.trim()} number ${number} for ${fmtDate(resultDate)} will become visible on the public website${
            publishAt && new Date(publishAt).getTime() > Date.now()
              ? ` at ${fmtDateTime(new Date(publishAt).toISOString())} (scheduled)`
              : " immediately"
          }. Please double-check the digits before confirming.`}
          confirmLabel="Yes, publish"
          busy={save.isPending}
          onCancel={() => setConfirmPublish(false)}
          onConfirm={() => save.mutate("publish")}
        />
      )}
    </div>
  );
}

/* ---------- Admin panel ---------- */
type AdminTab = "dashboard" | "roller" | "results" | "add" | "daily-chart" | "year-charts" | "guessing" | "countdown" | "pdfs" | "activity" | "settings";

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
      <div className="text-xs font-semibold tracking-widest text-[var(--dim)] uppercase">{label}</div>
      <div className="font-numbers mt-1.5 text-3xl font-bold text-[var(--accent)]">{value}</div>
      {sub && <div className="mt-1 text-sm text-[var(--dim)]">{sub}</div>}
    </div>
  );
}

function AdminPanel({
  token, admin, onLogout, onOpenDetail,
}: {
  token: string;
  admin: Admin;
  onLogout: () => void;
  onOpenDetail: (id: number) => void;
}) {
  const [tab, setTab] = useState<AdminTab>("dashboard");
  const [editing, setEditing] = useState<ResultItem | null>(null);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"ok" | "err">("ok");
  const [confirmDelete, setConfirmDelete] = useState<ResultItem | null>(null);
  const [confirmDeleteSamples, setConfirmDeleteSamples] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "scheduled" | "published" | "unpublished">("all");
  const [yearFilter, setYearFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const queryClient = useQueryClient();

  const notify = (msg: string, tone: "ok" | "err") => {
    setNotice(msg);
    setNoticeTone(tone);
  };
  const refreshAll = () => void queryClient.invalidateQueries();

  const dashboard = useQuery({
    queryKey: ["admin-dashboard", token],
    queryFn: () => api.adminDashboard({ token }),
  });
  const resultsQuery = useQuery({
    queryKey: ["admin-results", token, statusFilter, yearFilter, monthFilter, dateFilter],
    queryFn: () =>
      api.listResults({
        token,
        status: statusFilter,
        year: yearFilter ? Number(yearFilter) : null,
        month: monthFilter ? Number(monthFilter) : null,
        searchDate: dateFilter || null,
      }),
    enabled: tab === "results" || tab === "pdfs",
  });
  const activityQuery = useQuery({
    queryKey: ["admin-activity", token],
    queryFn: () => api.listActivity({ token, limit: 100 }),
    enabled: tab === "activity",
  });

  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: "published" | "unpublished" | "draft" }) =>
      api.setResultStatus({ token, id: args.id, status: args.status }),
    onSuccess: (data) => {
      notify(`Result for ${fmtDateShort(data.result.resultDate)} is now ${statusLabel(data.result).toLowerCase()}.`, "ok");
      refreshAll();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  const deleteResult = useMutation({
    mutationFn: (id: number) => api.deleteResult({ token, id }),
    onSuccess: () => {
      setConfirmDelete(null);
      notify("Result deleted.", "ok");
      refreshAll();
    },
    onError: (e) => {
      setConfirmDelete(null);
      notify(errMsg(e), "err");
    },
  });
  const loadSamples = useMutation({
    mutationFn: () => api.loadSampleData({ token }),
    onSuccess: (data) => {
      const added =
        data.resultsInserted + data.guessingInserted + data.dailyChartInserted + data.yearChartInserted + data.rollerInserted;
      notify(
        added > 0
          ? `Dummy data loaded: ${data.resultsInserted} dummy results, ${data.rollerInserted} dummy roller numbers, ${data.guessingInserted} guessing sets, ${data.dailyChartInserted} daily chart dates, ${data.yearChartInserted} year-chart dummy numbers${data.skipped > 0 ? ` (${data.skipped} dates skipped — an entry already exists there)` : ""}. Dummy entries are marked Dummy in Admin only.`
          : "No dummy data added — every dummy date already has an entry. Use “Show dummy” if dummy entries are currently hidden.",
        "ok",
      );
      refreshAll();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  const sampleVisibility = useMutation({
    mutationFn: (visible: boolean) => api.setSampleVisibility({ token, visible }),
    onSuccess: (data, visible) => {
      notify(
        visible
          ? `Dummy data is now visible on the site (${data.updated} dummy entries, marked Dummy in Admin only).`
          : `Dummy data hidden (${data.updated} dummy entries). Visitors no longer see any dummy numbers.`,
        "ok",
      );
      refreshAll();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  const deleteSamples = useMutation({
    mutationFn: () => api.deleteSampleData({ token }),
    onSuccess: (data) => {
      setConfirmDeleteSamples(false);
      notify(`Dummy data deleted (${data.deleted} dummy entries removed). Real data was not touched.`, "ok");
      refreshAll();
    },
    onError: (e) => {
      setConfirmDeleteSamples(false);
      notify(errMsg(e), "err");
    },
  });
  const logout = useMutation({
    mutationFn: () => api.logout({ token }),
    onSettled: () => onLogout(),
  });

  const dash = dashboard.data;
  const tabs: Array<[AdminTab, string]> = [
    ["dashboard", "Dashboard"],
    ["roller", "Roller Numbers"],
    ["results", "Results"],
    ["add", editing ? "Edit Result" : "Add Result"],
    ["daily-chart", "Daily Chart"],
    ["year-charts", "Year Charts & Past Results"],
    ["guessing", "Guessing Numbers"],
    ["countdown", "Countdown"],
    ["pdfs", "PDF Archive"],
    ["activity", "Activity"],
    ["settings", "Settings"],
  ];

  return (
    <section className="mx-auto max-w-6xl px-4 py-8" aria-label="Admin panel">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="font-display text-3xl text-[var(--text)]">Admin Panel</h2>
          <p className="text-sm text-[var(--dim)]">
            Signed in as {admin.displayName} ({admin.username})
          </p>
        </div>
        <button type="button" className={`${ghostBtn} ml-auto`} disabled={logout.isPending} onClick={() => logout.mutate()}>
          Log out
        </button>
      </div>

      <nav className="mt-6 flex flex-wrap gap-1.5" aria-label="Admin sections">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-current={tab === key ? "page" : undefined}
            onClick={() => {
              if (key === "add" && tab !== "add") setEditing(null);
              setTab(key);
            }}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${
              tab === key ? "brand-gradient text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      <Notice text={notice} tone={noticeTone} />

      {dashboard.isPending && tab === "dashboard" && <p className="py-12 text-center text-[var(--dim)]">Loading dashboard…</p>}
      {dashboard.error && tab === "dashboard" && (
        <p className="py-12 text-center text-[var(--danger)]">Couldn&apos;t load the dashboard. {errMsg(dashboard.error)}</p>
      )}

      {tab === "dashboard" && dash && (
        <div className="mt-4">
          <div className="arch-pattern rounded-xl bg-[var(--surface-alt)] px-5 py-8 text-center">
            <p className="text-sm font-semibold tracking-widest text-[var(--accent)] uppercase">
              Today · {fmtDate(dash.todayDate)}
            </p>
            {dash.todayResult ? (
              <>
                <div className="mt-5">
                  <ResultRoller number={dash.todayResult.number} animate={false} compact />
                </div>
                <p className="font-display mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-lg text-[var(--accent)] uppercase">
                  <span>
                    {dash.todayResult.drawName || dash.settings.siteName}
                    {dash.todayResult.drawCode ? ` · ${dash.todayResult.drawCode}` : ""}
                  </span>
                  {dash.todayResult.isSample && <DummyBadge />}
                </p>
                {dash.todayResult.isSample && (
                  <p className="mx-auto mt-2 max-w-md text-sm font-semibold text-[#5c430a]">
                    This is dummy data, not a verified result — it carries no label on the public site. Hide or delete it below,
                    or edit it into the real result.
                  </p>
                )}
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Status: <span className="font-semibold text-[var(--text)]">{statusLabel(dash.todayResult)}</span>
                  {dash.todayResult.status === "scheduled" && dash.todayResult.publishAt && (
                    <> · Publishes {fmtDateTime(dash.todayResult.publishAt, dash.settings.timezone)}</>
                  )}
                </p>
              </>
            ) : (
              <>
                <p className="font-display mt-4 text-2xl text-[var(--text)]">No result entered for today yet</p>
                <button
                  type="button"
                  className={`${primaryBtn} mt-5`}
                  onClick={() => {
                    setEditing(null);
                    setTab("add");
                  }}
                >
                  Enter today&apos;s result
                </button>
              </>
            )}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Published results" value={String(dash.totalPublished)} />
            <StatCard label="Scheduled" value={String(dash.scheduledCount)} sub="Waiting for publication time" />
            <StatCard label="Drafts / unpublished" value={String(dash.draftCount)} />
            <StatCard
              label="Historical archive"
              value={String(dash.historicalCount)}
              sub={dash.lastPublishedDate ? `Last published ${fmtDateShort(dash.lastPublishedDate)}` : "Nothing published yet"}
            />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <div className="rounded-xl border-2 border-dashed border-[var(--gold-deep)] bg-[color-mix(in_srgb,var(--gold)_10%,var(--surface))] p-6">
              <h3 className="font-display flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xl text-[var(--text)]">
                Dummy Data <DummyBadge />
              </h3>
              <p className="mt-2 text-sm text-[var(--dim)]">
                {dash.sampleData.total > 0
                  ? `${dash.sampleData.total} dummy entries (${dash.sampleData.results} results, ${dash.sampleData.roller} roller numbers, ${dash.sampleData.guessing} guessing sets, ${dash.sampleData.dailyChart} daily chart dates, ${dash.sampleData.yearChart} year-chart dummy numbers) — ${dash.sampleData.visible} currently visible on the site with no public label — marked Dummy here in Admin only, so hide or delete them before publishing real results.`
                  : "No dummy data right now. Load dummy data to see how the homepage, guessing numbers, results, daily chart and both year charts look filled in. Dummy entries carry no label on the public site and are marked Dummy here in Admin only — hide or delete them before publishing real results."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={ghostBtn}
                  disabled={loadSamples.isPending}
                  onClick={() => loadSamples.mutate()}
                  aria-label="Load dummy data"
                >
                  {loadSamples.isPending ? "Loading dummy…" : "Load dummy data"}
                </button>
                {dash.sampleData.total > 0 && dash.sampleData.visible > 0 && (
                  <button
                    type="button"
                    className={ghostBtn}
                    disabled={sampleVisibility.isPending}
                    onClick={() => sampleVisibility.mutate(false)}
                    aria-label="Hide all dummy data from the site"
                  >
                    Hide dummy
                  </button>
                )}
                {dash.sampleData.total > 0 && dash.sampleData.visible < dash.sampleData.total && (
                  <button
                    type="button"
                    className={ghostBtn}
                    disabled={sampleVisibility.isPending}
                    onClick={() => sampleVisibility.mutate(true)}
                    aria-label="Show all dummy data on the site"
                  >
                    Show dummy
                  </button>
                )}
                {dash.sampleData.total > 0 && (
                  <button
                    type="button"
                    className={`${ghostBtn} text-[var(--danger)]`}
                    disabled={deleteSamples.isPending}
                    onClick={() => setConfirmDeleteSamples(true)}
                    aria-label="Delete all dummy data"
                  >
                    Delete dummy
                  </button>
                )}
              </div>
              <p className="mt-3 text-xs text-[var(--dim)]">
                Loading never overwrites a date that already has an entry. Editing a dummy
                record turns it into real data. Hiding or deleting dummy entries never touches real
                results.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
              <h3 className="font-display text-xl text-[var(--text)]">Roller Numbers</h3>
              <p className="mt-2 text-sm text-[var(--dim)]">
                Set the six-digit roller number for each timing — 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM — and the time it appears. Enter numbers before their allocated
                time, publish early, or schedule a custom time.
              </p>
              <button type="button" className={`${ghostBtn} mt-4`} onClick={() => setTab("roller")}>
                Set roller numbers &amp; times
              </button>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
              <h3 className="font-display text-xl text-[var(--text)]">Daily Chart</h3>
              <p className="mt-2 text-sm text-[var(--dim)]">
                The daily chart uses the same six-digit timing values as the Nalla Neram result chart. Manage those shared values here.
              </p>
              <button type="button" className={`${ghostBtn} mt-4`} onClick={() => setTab("daily-chart")}>
                Manage daily chart values
              </button>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
              <h3 className="font-display text-xl text-[var(--text)]">Year Charts &amp; Past Results</h3>
              <p className="mt-2 text-sm text-[var(--dim)]">
                Add, edit, delete, publish, or hide numbers for both Kerala Lottery and{" "}
                {dash.settings.siteName} — the same numbers feed the DATE × JAN–DEC year charts
                and the Past Results sections. Bulk-edit a month, and hide or delete the
                dummy numbers.
              </p>
              <button type="button" className={`${ghostBtn} mt-4`} onClick={() => setTab("year-charts")}>
                Manage year charts & past results
              </button>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
              <h3 className="font-display text-xl text-[var(--text)]">Guessing Numbers</h3>
              <p className="mt-2 text-sm text-[var(--dim)]">
                Set today&apos;s two-digit guessing numbers for both homepage portals — Nalla Neram first, then Kerala Lottery (KL) — or hide them.
              </p>
              <button type="button" className={`${ghostBtn} mt-4`} onClick={() => setTab("guessing")}>
                Set guessing numbers
              </button>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
              <h3 className="font-display text-xl text-[var(--text)]">Countdown</h3>
              {dash.settings.countdownEnabled && dash.settings.countdownTargetAt ? (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  Next announcement:{" "}
                  <span className="font-semibold text-[var(--text)]">
                    {fmtDateTime(dash.settings.countdownTargetAt, dash.settings.timezone)}
                  </span>{" "}
                  ({dash.settings.timezone.replace("_", " ")})
                </p>
              ) : (
                <p className="mt-2 text-sm text-[var(--dim)]">Countdown is currently disabled on the public website.</p>
              )}
              <button type="button" className={`${ghostBtn} mt-4`} onClick={() => setTab("countdown")}>
                Configure countdown
              </button>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
              <h3 className="font-display text-xl text-[var(--text)]">Recent activity</h3>
              {dash.recentActivity.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--dim)]">No activity recorded yet.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {dash.recentActivity.slice(0, 6).map((a) => (
                    <li key={a.id} className="text-sm">
                      <span className="font-semibold text-[var(--text)]">{a.adminName}</span>{" "}
                      <span className="text-[var(--dim)]">· {fmtDateTime(a.createdAt)}</span>
                      <div className="text-[var(--dim)]">{a.details}</div>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className={`${ghostBtn} mt-4`} onClick={() => setTab("activity")}>
                View full activity log
              </button>
            </div>
          </div>
        </div>
      )}

      {(tab === "results" || tab === "pdfs") && (
        <div className="mt-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <h3 className="font-display text-2xl text-[var(--text)]">
                {tab === "pdfs" ? "PDF Archive Management" : "Result Management"}
              </h3>
              <p className="text-sm text-[var(--dim)]">
                {tab === "pdfs"
                  ? "Upload, replace, view, or delete the official PDF for each result date."
                  : "Drafts and scheduled results never appear on the public website until published."}
              </p>
            </div>
            <button
              type="button"
              className={`${primaryBtn} ml-auto`}
              onClick={() => {
                setEditing(null);
                setTab("add");
              }}
            >
              Add result
            </button>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Field label="Status">
              <select
                aria-label="Filter by status"
                className={inputCls}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="published">Published</option>
                <option value="unpublished">Unpublished</option>
              </select>
            </Field>
            <Field label="Year">
              <input
                {...FIELDS.listResults.year}
                aria-label="Filter by year"
                inputMode="numeric"
                placeholder="e.g. 2026"
                className={inputCls}
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </Field>
            <Field label="Month">
              <select aria-label="Filter by month" className={inputCls} value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
                <option value="">All months</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Search by date">
              <input type="date" aria-label="Search by date" className={inputCls} value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
            </Field>
          </div>

          {resultsQuery.isPending && <p className="py-12 text-center text-[var(--dim)]">Loading results…</p>}
          {resultsQuery.error && <p className="py-12 text-center text-[var(--danger)]">{errMsg(resultsQuery.error)}</p>}
          {resultsQuery.data && resultsQuery.data.items.length === 0 && (
            <div className="mt-6 rounded-2xl bg-[var(--surface-alt)] px-6 py-14 text-center">
              <p className="font-display text-xl text-[var(--text)]">No results here yet</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--dim)]">
                Add the first daily or historical result — it stays hidden from the public until you publish it.
              </p>
            </div>
          )}
          {resultsQuery.data && resultsQuery.data.items.length > 0 && (
            <ul className="mt-5 space-y-3">
              {resultsQuery.data.items.map((r) => (
                <li key={r.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 sm:px-5">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                    <div className="min-w-36">
                      <div className="font-semibold text-[var(--text)]">{fmtDateShort(r.resultDate)}</div>
                      <div className="text-xs text-[var(--dim)]">
                        {r.drawName ? `${r.drawName}${r.drawCode ? ` · ${r.drawCode}` : ""}` : "No draw name/code yet — edit to add"}
                        {r.firstPrizeAmount !== null || r.firstPrizeTicket
                          ? ` · 1st ${fmtMoney(r.firstPrizeAmount)}${r.firstPrizeTicket ? ` (${r.firstPrizeTicket})` : ""}`
                          : " · Prize details awaiting"}
                      </div>
                      <div className="text-xs text-[var(--dim)]">
                        {r.hasPdf ? `PDF: ${r.pdfName}` : "No PDF attached"}
                      </div>
                    </div>
                    <MiniDigits number={r.number} />
                    {r.isSample && <DummyBadge />}
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold tracking-wide uppercase ${
                        r.visible
                          ? "brand-gradient text-[var(--on-accent)]"
                          : "bg-[var(--surface-alt)] text-[var(--dim)]"
                      }`}
                    >
                      {statusLabel(r)}
                    </span>
                    {r.status === "scheduled" && r.publishAt && (
                      <span className="text-xs text-[var(--dim)]">Publishes {fmtDateTime(r.publishAt)}</span>
                    )}
                  </div>
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={smallBtn}
                      onClick={() => {
                        setEditing(r);
                        setTab("add");
                      }}
                      aria-label={`Edit result for ${fmtDateShort(r.resultDate)}`}
                    >
                      Edit
                    </button>
                    {!r.visible && (
                      <button
                        type="button"
                        className={smallBtn}
                        disabled={setStatus.isPending}
                        onClick={() => setStatus.mutate({ id: r.id, status: "published" })}
                        aria-label={`Publish result for ${fmtDateShort(r.resultDate)}`}
                      >
                        Publish now
                      </button>
                    )}
                    {r.visible && (
                      <button
                        type="button"
                        className={smallBtn}
                        disabled={setStatus.isPending}
                        onClick={() => setStatus.mutate({ id: r.id, status: "unpublished" })}
                        aria-label={`Unpublish result for ${fmtDateShort(r.resultDate)}`}
                      >
                        Unpublish
                      </button>
                    )}
                    {r.status !== "draft" && (
                      <button
                        type="button"
                        className={smallBtn}
                        disabled={setStatus.isPending}
                        onClick={() => setStatus.mutate({ id: r.id, status: "draft" })}
                        aria-label={`Move result for ${fmtDateShort(r.resultDate)} to draft`}
                      >
                        Move to draft
                      </button>
                    )}
                    <PdfControls token={token} result={r} notify={notify} onChanged={refreshAll} />
                    {r.hasPdf && (
                      <button type="button" className={smallBtn} onClick={() => onOpenDetail(r.id)} aria-label={`View PDF for ${fmtDateShort(r.resultDate)}`}>
                        View PDF
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${smallBtn} text-[var(--danger)]`}
                      onClick={() => setConfirmDelete(r)}
                      aria-label={`Delete result for ${fmtDateShort(r.resultDate)}`}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "roller" && dash && (
        <RollerAdmin token={token} defaultDate={dash.todayDate} settings={dash.settings} notify={notify} onSaved={refreshAll} />
      )}

      {tab === "add" && dash && (
        <div className="mt-4">
          <ResultForm
            key={editing?.id ?? "new"}
            token={token}
            existing={editing}
            defaultDate={dash.todayDate}
            defaultPublishTime={dash.settings.defaultPublishTime}
            notify={notify}
            onSaved={() => {
              setEditing(null);
              setTab("results");
            }}
          />
        </div>
      )}

      {tab === "daily-chart" && dash && (
        <YearChartAdmin
          token={token}
          siteName={dash.settings.siteName}
          defaultDate={dash.todayDate}
          notify={notify}
          onSaved={refreshAll}
          chartOnly="nalla_neram"
        />
      )}

      {tab === "year-charts" && dash && (
        <YearChartAdmin token={token} siteName={dash.settings.siteName} defaultDate={dash.todayDate} notify={notify} onSaved={refreshAll} />
      )}

      {tab === "guessing" && dash && (
        <GuessingAdmin token={token} defaultDate={dash.todayDate} notify={notify} onSaved={refreshAll} />
      )}

      {tab === "countdown" && dash && (
        <CountdownSettings token={token} settings={dash.settings} notify={notify} onSaved={refreshAll} />
      )}

      {tab === "activity" && (
        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h3 className="font-display text-2xl text-[var(--text)]">Activity Log</h3>
          {activityQuery.isPending && <p className="py-8 text-center text-[var(--dim)]">Loading activity…</p>}
          {activityQuery.error && <p className="py-8 text-center text-[var(--danger)]">{errMsg(activityQuery.error)}</p>}
          {activityQuery.data && activityQuery.data.items.length === 0 && (
            <p className="py-8 text-center text-sm text-[var(--dim)]">No activity recorded yet.</p>
          )}
          {activityQuery.data && activityQuery.data.items.length > 0 && (
            <ul className="mt-4 divide-y divide-[var(--border)]">
              {activityQuery.data.items.map((a) => (
                <li key={a.id} className="py-3 text-sm">
                  <span className="font-semibold text-[var(--text)]">{a.adminName}</span>{" "}
                  <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">{a.action}</span>{" "}
                  <span className="text-[var(--dim)]">{fmtDateTime(a.createdAt)}</span>
                  <div className="mt-0.5 text-[var(--dim)]">{a.details}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "settings" && dash && (
        <AdminSettings token={token} admin={admin} settings={dash.settings} notify={notify} onSaved={refreshAll} />
      )}

      {confirmDeleteSamples && (
        <ConfirmModal
          title="Delete all dummy data?"
          body="Every dummy entry — dummy results, dummy guessing numbers, dummy daily chart numbers and year-chart dummy numbers — will be permanently deleted. Real results and real chart numbers are not touched. You can load fresh dummy data again later from the dashboard."
          confirmLabel="Yes, delete dummy"
          busy={deleteSamples.isPending}
          onCancel={() => setConfirmDeleteSamples(false)}
          onConfirm={() => deleteSamples.mutate()}
        />
      )}
      {confirmDelete && (
        <ConfirmModal
          title="Delete this result?"
          body={`The result ${confirmDelete.number} for ${fmtDate(confirmDelete.resultDate)}${confirmDelete.hasPdf ? " and its attached PDF" : ""} will be permanently deleted. This cannot be undone.`}
          confirmLabel="Yes, delete"
          busy={deleteResult.isPending}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => deleteResult.mutate(confirmDelete.id)}
        />
      )}
    </section>
  );
}

/* Admin control for the homepage roller: one six-digit number per
   timing (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM) per date, with two controls
   per timing — set the number, and set the time it appears. The admin
   may enter a number before its allocated time: it stays hidden
   until the chosen publish time, or shows early with Publish now. */
type RollerPublishMode = "now" | "slot" | "custom" | "hidden";

function RollerAdmin({
  token, defaultDate, settings, notify, onSaved,
}: {
  token: string; defaultDate: string; settings: Settings;
  notify: (msg: string, tone: "ok" | "err") => void; onSaved: () => void;
}) {
  const [date, setDate] = useState(defaultDate);
  const query = useQuery({
    queryKey: ["roller-admin", token, date],
    queryFn: () => api.listRollerAdmin({ token, date }),
  });
  const shiftDay = (days: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setDate(d.toISOString().slice(0, 10));
  };
  return (
    <div className="mt-4">
      <h3 className="font-display text-2xl text-[var(--text)]">Roller Numbers — 11:00 AM · 1:10 PM · 2:10 PM · 5:10 PM · 6:10 PM · 8:10 PM</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        Set the six-digit number shown in the homepage roller for each timing, and
        set the time it appears. You can enter a number <strong>before its allocated
        time</strong> — it stays hidden until the publish time you choose. Choose{" "}
        <strong>Publish now</strong> to show it early, <strong>At allocated time</strong>{" "}
        for the usual timing, a <strong>custom time</strong> of your choice, or keep it{" "}
        <strong>hidden</strong>. Past timings appear in the Past Results column under the roller.
      </p>

      <HeroBoxesAdmin
        key={`${settings.heroLabel}|${settings.heroBoxOne}|${settings.heroBoxTwo}|${settings.heroBoxesEnabled}`}
        token={token}
        settings={settings}
        notify={notify}
        onSaved={onSaved}
      />
      <div className="mt-5 flex flex-wrap items-end gap-2.5">
        <div>
          <label htmlFor="roller-date" className={labelCls}>Date</label>
          <input
            id="roller-date"
            type="date"
            className={inputCls}
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </div>
        <button type="button" className={ghostBtn} onClick={() => shiftDay(-1)} aria-label="Previous day roller numbers">
          ‹ Previous day
        </button>
        <button type="button" className={ghostBtn} onClick={() => setDate(defaultDate)} aria-label="Today roller numbers">
          Today
        </button>
        <button type="button" className={ghostBtn} onClick={() => shiftDay(1)} aria-label="Next day roller numbers">
          Next day ›
        </button>
        <p className="pb-2.5 text-sm font-semibold text-[var(--accent)]">{fmtDate(date)}</p>
      </div>

      {query.isPending && <p className="py-10 text-center text-[var(--dim)]">Loading roller numbers…</p>}
      {query.error && <p className="py-10 text-center text-[var(--danger)]">{errMsg(query.error)}</p>}
      {query.data && (
        <div className="mt-5 grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
          {query.data.slots.map((slot) => (
            <RollerSlotAdmin
              key={`${date}-${slot.slot}-${slot.updatedAt ?? "new"}`}
              token={token}
              date={date}
              slot={slot}
              notify={notify}
              onSaved={onSaved}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* Hero boxes control: the "KL Nalla Neram BR" label and its two boxes
   under the date line in the hero roller card. The admin enters the
   number shown in each box. */
function HeroBoxesAdmin({
  token, settings, notify, onSaved,
}: {
  token: string; settings: Settings;
  notify: (msg: string, tone: "ok" | "err") => void; onSaved: () => void;
}) {
  const [label, setLabel] = useState(settings.heroLabel);
  const [boxOne, setBoxOne] = useState(settings.heroBoxOne);
  const [boxTwo, setBoxTwo] = useState(settings.heroBoxTwo);
  const [enabled, setEnabled] = useState(settings.heroBoxesEnabled);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.updateHeroBoxes({ token, label, boxOne, boxTwo, enabled }),
    onSuccess: () => {
      setError("");
      notify(
        enabled
          ? `Hero boxes saved: "${label}" [${boxOne || "—"}] [${boxTwo || "—"}] now show in the hero roller.`
          : "Hero boxes hidden from the hero roller.",
        "ok",
      );
      onSaved();
    },
    onError: (e) => {
      setError(errMsg(e));
      notify(errMsg(e), "err");
    },
  });
  const submit = () => {
    if (!label.trim()) {
      setError("Enter the hero label, for example KL Nalla Neram BR.");
      return;
    }
    setError("");
    save.mutate();
  };
  return (
    <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h4 className="font-display text-xl text-[var(--accent)]">Hero Boxes — KL Nalla Neram BR</h4>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        Shown in the hero roller card under the date line. Enter the number for
        each of the two boxes; leave a box empty to show a dash until you fill it.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="hero-label" className={labelCls}>Label</label>
          <input
            id="hero-label"
            className={inputCls}
            {...FIELDS.updateHeroBoxes.label}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="KL Nalla Neram BR"
          />
        </div>
        <div>
          <label htmlFor="hero-box-one" className={labelCls}>Box 1 number</label>
          <input
            id="hero-box-one"
            className={`${inputCls} font-numbers tracking-widest`}
            {...FIELDS.updateHeroBoxes.boxOne}
            value={boxOne}
            inputMode="numeric"
            onChange={(e) => setBoxOne(e.target.value)}
            placeholder="1234565"
          />
        </div>
        <div>
          <label htmlFor="hero-box-two" className={labelCls}>Box 2 number</label>
          <input
            id="hero-box-two"
            className={`${inputCls} font-numbers tracking-widest`}
            {...FIELDS.updateHeroBoxes.boxTwo}
            value={boxTwo}
            inputMode="numeric"
            onChange={(e) => setBoxTwo(e.target.value)}
            placeholder="78945"
          />
        </div>
      </div>
      <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-[var(--text)]">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          aria-label="Show hero boxes in the hero roller"
        />
        Show label and boxes in the hero roller
      </label>
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-[var(--danger)]">{error}</p>
      )}
      <button
        type="button"
        className={`${primaryBtn} mt-4`}
        disabled={save.isPending}
        onClick={submit}
        aria-label="Save hero boxes"
      >
        {save.isPending ? "Saving…" : "Save hero boxes"}
      </button>
    </div>
  );
}

function RollerSlotAdmin({
  token, date, slot, notify, onSaved,
}: {
  token: string; date: string; slot: RollerSlotItem;
  notify: (msg: string, tone: "ok" | "err") => void; onSaved: () => void;
}) {
  const label = fmtDrawTime(slot.slot) ?? slot.slot;
  const slotInstant = new Date(`${date}T${slot.slot}:00+05:30`);
  const initialMode: RollerPublishMode = !slot.number
    ? "slot"
    : !slot.publishAt
      ? "hidden"
      : slot.live
        ? "now"
        : "custom";
  const [number, setNumber] = useState(slot.number ?? "");
  const [mode, setMode] = useState<RollerPublishMode>(initialMode);
  const [customTime, setCustomTime] = useState(
    slot.publishAt && slot.scheduled ? toLocalInput(slot.publishAt) : toLocalInput(slotInstant.toISOString()),
  );
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = useMutation({
    mutationFn: (publishAt: string | null) =>
      api.saveRollerResult({ token, date, slot: slot.slot, number, publishAt }),
    onSuccess: (data) => {
      setError("");
      const s = data.slot;
      notify(
        !s.publishAt
          ? `${label} roller number ${s.number} saved and kept hidden.`
          : s.live
            ? `${label} roller number ${s.number} is live in the roller now.`
            : `${label} roller number ${s.number} saved — it will appear at ${fmtDateTime(s.publishAt, "Asia/Kolkata")} (IST).`,
        "ok",
      );
      onSaved();
    },
    onError: (e) => {
      setError(errMsg(e));
      notify(errMsg(e), "err");
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteRollerResult({ token, date, slot: slot.slot }),
    onSuccess: () => {
      setConfirmDelete(false);
      notify(`${label} roller number for ${fmtDateShort(date)} deleted.`, "ok");
      onSaved();
    },
    onError: (e) => {
      setConfirmDelete(false);
      notify(errMsg(e), "err");
    },
  });

  const submit = () => {
    if (!/^\d{6}$/.test(number)) {
      setError("Enter exactly 6 digits for the roller number.");
      return;
    }
    if (mode === "custom" && !customTime) {
      setError("Choose the date and time this number should appear.");
      return;
    }
    setError("");
    const publishAt =
      mode === "hidden"
        ? null
        : mode === "now"
          ? new Date().toISOString()
          : mode === "slot"
            ? slotInstant.toISOString()
            : new Date(customTime).toISOString();
    save.mutate(publishAt);
  };

  const status = !slot.number
    ? { text: "Not set", cls: "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]" }
    : slot.live
      ? { text: "Live in roller", cls: "border-[var(--success)] bg-[var(--surface-alt)] text-[var(--success)]" }
      : slot.scheduled
        ? { text: `Scheduled · ${fmtDateTime(slot.publishAt, "Asia/Kolkata")} IST`, cls: "border-[var(--gold)] bg-[var(--surface-alt)] text-[var(--accent)]" }
        : { text: "Hidden", cls: "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]" };

  const modeOptions: Array<[RollerPublishMode, string, string]> = [
    ["now", "Publish now", "Shows in the roller immediately, even before the allocated time."],
    ["slot", `At allocated time (${label} IST)`, "Appears automatically at the usual timing."],
    ["custom", "Custom time", "Appears at the date and time you set below."],
    ["hidden", "Keep hidden", "Saved only — visitors keep seeing Awaiting."],
  ];

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <h4 className="font-display text-xl text-[var(--accent)]">{label} Result</h4>
        {slot.isSample && <DummyBadge />}
        <span className={`ml-auto rounded-full border px-2.5 py-0.5 text-xs font-bold ${status.cls}`}>
          {status.text}
        </span>
      </div>

      <p className={`${labelCls} mt-4`}>1 · Set the number</p>
      <SixDigitInput value={number} onChange={setNumber} labelPrefix={`${label} roller number`} />
      {slot.isSample && (
        <p className="mt-2 text-xs font-semibold text-[#5c430a]">
          Dummy number — saving here replaces it with the real number.
        </p>
      )}

      <fieldset className="mt-5">
        <legend className={labelCls}>2 · Set the time it appears</legend>
        <div className="grid gap-2">
          {modeOptions.map(([value, text, hint]) => (
            <label
              key={value}
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                mode === value
                  ? "border-[var(--gold)] bg-[var(--surface-alt)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <input
                type="radio"
                name={`roller-mode-${date}-${slot.slot}`}
                value={value}
                checked={mode === value}
                onChange={() => setMode(value)}
                className="mt-1"
                aria-label={`${label} publish option: ${text}`}
              />
              <span>
                <span className="block text-sm font-bold text-[var(--text)]">{text}</span>
                <span className="block text-xs text-[var(--dim)]">{hint}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === "custom" && (
          <div className="mt-3">
            <label htmlFor={`roller-custom-${date}-${slot.slot}`} className={labelCls}>
              Publish date &amp; time
            </label>
            <input
              id={`roller-custom-${date}-${slot.slot}`}
              type="datetime-local"
              className={inputCls}
              value={customTime}
              onChange={(e) => setCustomTime(e.target.value)}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              Set any time — before or after the allocated {label} timing. The number
              stays hidden until then.
            </p>
          </div>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-[var(--danger)]">{error}</p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryBtn}
          disabled={save.isPending}
          onClick={submit}
          aria-label={`Save ${label} roller number for ${fmtDateShort(date)}`}
        >
          {save.isPending ? "Saving…" : `Save ${label} number`}
        </button>
        {slot.number && (
          <button
            type="button"
            className={`${ghostBtn} text-[var(--danger)]`}
            disabled={remove.isPending}
            onClick={() => setConfirmDelete(true)}
            aria-label={`Delete ${label} roller number for ${fmtDateShort(date)}`}
          >
            Delete
          </button>
        )}
      </div>

      {confirmDelete && (
        <ConfirmModal
          title={`Delete the ${label} roller number?`}
          body={`The number ${slot.number} set for ${fmtDate(date)} at ${label} will be removed, and that timing will show as Awaiting again. This cannot be undone.`}
          confirmLabel="Yes, delete"
          busy={remove.isPending}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => remove.mutate()}
        />
      )}
    </div>
  );
}

/* Admin control for the public guessing numbers: two portals, one after
   another — Nalla Neram first, then Kerala Lottery (KL). Each portal is
   entered separately: set/edit/clear per date, add/remove/reorder
   two-digit numbers, publish or hide. */
function GuessingAdmin({
  token, defaultDate, notify, onSaved,
}: {
  token: string; defaultDate: string;
  notify: (msg: string, tone: "ok" | "err") => void; onSaved: () => void;
}) {
  return (
    <div className="mt-4">
      <h3 className="font-display text-2xl text-[var(--text)]">Guessing Numbers</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        Two guessing-number portals on the homepage, one after another:{" "}
        <strong>Nalla Neram first, then Kerala Lottery (KL)</strong>. Enter each
        portal separately below — set the date, add the two-digit numbers, then
        publish. Nothing appears publicly until you publish here.
      </p>
      <GuessingPortalAdmin
        portal="nalla_neram"
        title="Nalla Neram"
        token={token}
        defaultDate={defaultDate}
        notify={notify}
        onSaved={onSaved}
      />
      <GuessingPortalAdmin
        portal="kerala"
        title="Kerala Lottery (KL)"
        token={token}
        defaultDate={defaultDate}
        notify={notify}
        onSaved={onSaved}
      />
    </div>
  );
}

function GuessingPortalAdmin({
  portal, title, token, defaultDate, notify, onSaved,
}: {
  portal: "nalla_neram" | "kerala"; title: string;
  token: string; defaultDate: string;
  notify: (msg: string, tone: "ok" | "err") => void; onSaved: () => void;
}) {
  const [date, setDate] = useState(defaultDate);
  const [numbers, setNumbers] = useState<string[]>([]);
  const [published, setPublished] = useState(true);
  const [syncedDate, setSyncedDate] = useState<string | null>(null);
  const [newNum, setNewNum] = useState("");
  const [bulk, setBulk] = useState("");
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const queryClient = useQueryClient();

  const current = useQuery({
    queryKey: ["guessing-admin", token, portal, date],
    queryFn: () => api.getGuessingAdmin({ token, portal, guessDate: date }),
  });
  const recent = useQuery({
    queryKey: ["guessing-admin-list", token, portal],
    queryFn: () => api.listGuessingAdmin({ token, portal }),
  });

  useEffect(() => {
    if (current.data && syncedDate !== date) {
      setNumbers(current.data.guessing?.numbers ?? []);
      setPublished(current.data.guessing?.isPublished ?? true);
      setSyncedDate(date);
      setError("");
    }
  }, [current.data, date, syncedDate]);

  const pad2 = (v: string) => v.padStart(2, "0");
  const addNumbers = (values: string[]) => {
    const cleaned = values.map((v) => v.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setError("Enter a two-digit number first (00–99).");
      return false;
    }
    if (cleaned.some((v) => !/^\d{1,2}$/.test(v))) {
      setError("Each guessing number must be two digits, 00 to 99. Separate numbers with commas or spaces.");
      return false;
    }
    if (numbers.length + cleaned.length > 40) {
      setError("At most 40 guessing numbers per date.");
      return false;
    }
    setNumbers([...numbers, ...cleaned.map(pad2)]);
    setError("");
    return true;
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= numbers.length) return;
    const next = [...numbers];
    const [item] = next.splice(i, 1);
    if (item === undefined) return;
    next.splice(j, 0, item);
    setNumbers(next);
  };

  const save = useMutation({
    mutationFn: () => api.saveGuessing({ token, portal, guessDate: date, numbers, isPublished: published }),
    onSuccess: (data) => {
      setNumbers(data.guessing.numbers);
      setPublished(data.guessing.isPublished);
      notify(
        `${title} guessing numbers for ${fmtDateShort(date)} saved — ${data.guessing.isPublished ? "published on the homepage" : "hidden from the public page"}.`,
        "ok",
      );
      void queryClient.invalidateQueries({ queryKey: ["guessing-admin-list", token, portal] });
      void queryClient.invalidateQueries({ queryKey: ["guessing-admin", token, portal, date] });
      onSaved();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  const clear = useMutation({
    mutationFn: () => api.clearGuessing({ token, portal, guessDate: date }),
    onSuccess: () => {
      setConfirmClear(false);
      setNumbers([]);
      notify(`${title} guessing numbers for ${fmtDateShort(date)} cleared.`, "ok");
      void queryClient.invalidateQueries({ queryKey: ["guessing-admin-list", token, portal] });
      void queryClient.invalidateQueries({ queryKey: ["guessing-admin", token, portal, date] });
      onSaved();
    },
    onError: (e) => {
      setConfirmClear(false);
      notify(errMsg(e), "err");
    },
  });

  const hasSaved = Boolean(current.data?.guessing);
  const invalid = numbers.some((n) => !/^\d{2}$/.test(n));

  return (
    <section className="mt-8" aria-label={`${title} guessing numbers admin`}>
      <h4 className="font-display text-xl text-[var(--accent)]">{title} Guessing Numbers</h4>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">
        Set the two-digit {title} guessing numbers shown on the homepage for a date.
        Add, remove, and reorder them, then publish — or hide them without deleting.
      </p>

      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="grid gap-4 sm:grid-cols-[220px_1fr] sm:items-end">
          <Field label="Date">
            <input
              type="date"
              aria-label={`${title} guessing numbers date`}
              className={inputCls}
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
          </Field>
          <p className="text-sm text-[var(--dim)]">
            {current.isPending
              ? "Loading saved numbers…"
              : hasSaved
                ? `Saved for ${fmtDateShort(date)} — currently ${current.data?.guessing?.isPublished ? "published" : "hidden"}${current.data?.guessing?.isSample ? " · Dummy data (saving your own numbers replaces the dummy)" : ""}.`
                : `No ${title} guessing numbers saved for ${fmtDateShort(date)} yet — the homepage shows “Guessing numbers to be updated”.`}
          </p>
        </div>

        <form
          className="mt-5 flex flex-wrap items-end gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (addNumbers([newNum])) setNewNum("");
          }}
        >
          <Field label="Add a number (00–99)" hint="One digit is padded, e.g. 4 becomes 04.">
            <input
              aria-label={`New ${title} guessing number`}
              inputMode="numeric"
              maxLength={2}
              placeholder="44"
              className={`${inputCls} font-numbers w-28 text-center text-lg font-bold`}
              value={newNum}
              onChange={(e) => setNewNum(e.target.value.replace(/\D/g, "").slice(0, 2))}
            />
          </Field>
          <button type="submit" className={primaryBtn}>Add number</button>
        </form>

        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (addNumbers(bulk.split(/[\s,]+/))) setBulk("");
          }}
        >
          <div className="min-w-56 flex-1">
            <Field label="Or paste several at once" hint="Comma or space separated, e.g. 44, 63, 52, 81">
              <input
                aria-label={`Paste several ${title} guessing numbers`}
                placeholder="44, 63, 52, 81, 47"
                className={inputCls}
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
              />
            </Field>
          </div>
          <button type="submit" className={ghostBtn}>Add all</button>
        </form>

        {error && <p className="mt-3 text-sm font-semibold text-[var(--danger)]" role="alert">{error}</p>}

        <h4 className="font-display mt-6 text-lg text-[var(--accent)]">
          Numbers for {fmtDateShort(date)} ({numbers.length})
        </h4>
        {numbers.length === 0 ? (
          <p className="result-box mt-3 rounded-lg px-4 py-5 text-center text-sm text-[var(--dim)]">
            No numbers yet. Add them above, then save and publish.
          </p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2.5" aria-label={`${title} guessing numbers being edited`}>
            {numbers.map((n, i) => (
              <li
                key={i}
                className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1.5 shadow-[0_1px_4px_rgba(102,15,30,0.10)]"
              >
                <input
                  aria-label={`${title} guessing number ${i + 1}`}
                  inputMode="numeric"
                  maxLength={2}
                  className="font-numbers w-11 rounded-md bg-transparent py-1 text-center text-lg font-bold text-[var(--text)] outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
                  value={n}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, "").slice(0, 2);
                    setNumbers(numbers.map((x, k) => (k === i ? v : x)));
                  }}
                  onBlur={() => {
                    if (/^\d$/.test(n)) setNumbers(numbers.map((x, k) => (k === i ? pad2(x) : x)));
                  }}
                />
                <span className="flex flex-col">
                  <button
                    type="button"
                    className="min-h-0 px-1 text-xs font-bold text-[var(--accent)] disabled:opacity-30"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={`Move ${title} guessing number ${n || i + 1} earlier`}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className="min-h-0 px-1 text-xs font-bold text-[var(--accent)] disabled:opacity-30"
                    disabled={i === numbers.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${title} guessing number ${n || i + 1} later`}
                  >
                    →
                  </button>
                </span>
                <button
                  type="button"
                  className="min-h-0 px-1.5 font-bold text-[var(--danger)]"
                  onClick={() => setNumbers(numbers.filter((_, k) => k !== i))}
                  aria-label={`Remove ${title} guessing number ${n || i + 1}`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {invalid && (
          <p className="mt-2 text-sm font-semibold text-[var(--danger)]">
            Every number must be exactly two digits (00–99) before saving.
          </p>
        )}

        <label className="mt-6 flex cursor-pointer items-center gap-3 text-[15px] font-semibold text-[var(--text)]">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[#660f1e]"
            checked={published}
            onChange={(e) => setPublished(e.target.checked)}
            aria-label={`Publish ${title} guessing numbers on the homepage`}
          />
          Publish on the homepage
          <span className="text-sm font-normal text-[var(--dim)]">
            {published ? "Visitors will see these numbers for this date." : "Hidden — visitors see “Guessing numbers to be updated”."}
          </span>
        </label>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            className={primaryBtn}
            disabled={save.isPending || numbers.length === 0 || invalid}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : published ? "Save & publish" : "Save (hidden)"}
          </button>
          {hasSaved && (
            <button
              type="button"
              className={`${ghostBtn} text-[var(--danger)]`}
              disabled={clear.isPending}
              onClick={() => setConfirmClear(true)}
            >
              Clear this date
            </button>
          )}
        </div>
        {numbers.length === 0 && hasSaved && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            To remove the saved numbers from the site, use “Clear this date” — or unpublish and save with numbers present.
          </p>
        )}
      </div>

      <div className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h5 className="font-display text-lg text-[var(--accent)]">Recent {title} guessing-number dates</h5>
        {recent.isPending && <p className="py-4 text-sm text-[var(--dim)]">Loading…</p>}
        {recent.data && recent.data.items.length === 0 && (
          <p className="py-4 text-sm text-[var(--dim)]">No {title} guessing numbers saved yet.</p>
        )}
        {recent.data && recent.data.items.length > 0 && (
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {recent.data.items.map((g) => (
              <li key={g.guessDate} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3">
                <span className="font-bold text-[var(--text)]">{fmtDateShort(g.guessDate)}</span>
                {g.isSample && <DummyBadge />}
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide uppercase ${
                    g.isPublished ? "brand-gradient" : "bg-[var(--surface-alt)] text-[var(--dim)]"
                  }`}
                >
                  {g.isPublished ? "Published" : "Hidden"}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-[var(--dim)]">
                  {g.numbers.join(" · ")}
                </span>
                <button
                  type="button"
                  className={smallBtn}
                  onClick={() => setDate(g.guessDate)}
                  aria-label={`Edit ${title} guessing numbers for ${fmtDateShort(g.guessDate)}`}
                >
                  Edit
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {confirmClear && (
        <ConfirmModal
          title={`Clear ${title} guessing numbers?`}
          body={`The ${title} guessing numbers saved for ${fmtDate(date)} will be removed. The homepage will show “Guessing numbers to be updated” for that date.`}
          confirmLabel="Yes, clear"
          busy={clear.isPending}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => clear.mutate()}
        />
      )}
    </section>
  );
}

function CountdownSettings({
  token, settings, notify, onSaved,
}: {
  token: string;
  settings: Settings;
  notify: (msg: string, tone: "ok" | "err") => void;
  onSaved: () => void;
}) {
  const [enabled, setEnabled] = useState(settings.countdownEnabled);
  const initialTarget = toLocalInput(settings.countdownTargetAt);
  const [targetDate, setTargetDate] = useState(initialTarget.slice(0, 10));
  const [targetTime, setTargetTime] = useState<string>(
    DAILY_SLOTS.some((slot) => slot.time === initialTarget.slice(11, 16))
      ? initialTarget.slice(11, 16)
      : "11:00",
  );
  const targetAt = targetDate ? `${targetDate}T${targetTime}` : "";
  const [timezone, setTimezone] = useState(settings.timezone);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api.updateCountdown({
        token,
        enabled,
        targetAt: targetAt ? new Date(targetAt).toISOString() : null,
        timezone,
      }),
    onSuccess: () => {
      notify("Countdown settings saved.", "ok");
      onSaved();
    },
    onError: (e) => setError(errMsg(e)),
  });
  const dummy: Settings = {
    ...settings,
    countdownEnabled: enabled,
    countdownTargetAt: targetAt ? new Date(targetAt).toISOString() : null,
    timezone,
  };
  return (
    <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
      <h3 className="font-display text-2xl text-[var(--text)]">Countdown Configuration</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Set when the next result will be announced — one of the six daily result timings
        (11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM). The public countdown counts down to this moment.
      </p>
      <Notice text={error} tone="err" />
      <div className="mt-6 grid gap-5 sm:grid-cols-3">
        <Field label="Announcement date">
          <input
            type="date"
            aria-label="Countdown announcement date"
            className={inputCls}
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
          />
        </Field>
        <Field label="Result timing">
          <select
            aria-label="Countdown result timing"
            className={inputCls}
            value={targetTime}
            onChange={(e) => setTargetTime(e.target.value)}
          >
            {DAILY_SLOTS.map((slot) => (
              <option key={slot.time} value={slot.time}>{slot.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Timezone">
          <select aria-label="Countdown timezone" className={inputCls} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>{tz.replace("_", " ")}</option>
            ))}
            {!TIMEZONES.includes(timezone) && <option value={timezone}>{timezone}</option>}
          </select>
        </Field>
      </div>
      <label className="mt-5 flex cursor-pointer items-center gap-3 text-sm font-semibold text-[var(--text)]">
        <input
          type="checkbox"
          aria-label="Enable countdown on public website"
          className="h-5 w-5 accent-[#660f1e]"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        Show countdown on the public website
      </label>

      <div className="mt-6 rounded-2xl bg-[var(--surface-alt)]">
        <p className="pt-5 text-center text-xs font-semibold tracking-widest text-[var(--dim)] uppercase">Display</p>
        {enabled && targetAt ? (
          <Countdown settings={dummy} hasTodayResult={false} />
        ) : (
          <p className="px-6 py-10 text-center text-sm text-[var(--dim)]">
            {enabled ? "Choose a date and time to see the countdown." : "Countdown is disabled — it will not appear on the public website."}
          </p>
        )}
      </div>

      <button
        type="button"
        className={`${primaryBtn} mt-6`}
        disabled={save.isPending}
        onClick={() => {
          setError("");
          if (enabled && !targetAt) {
            setError("Choose an announcement date and result timing, or disable the countdown.");
            return;
          }
          save.mutate();
        }}
      >
        {save.isPending ? "Saving…" : "Save countdown settings"}
      </button>
    </div>
  );
}


function AdminSettings({
  token, admin, settings, notify, onSaved,
}: {
  token: string;
  admin: Admin;
  settings: Settings;
  notify: (msg: string, tone: "ok" | "err") => void;
  onSaved: () => void;
}) {
  const [displayName, setDisplayName] = useState(admin.displayName);
  const [email, setEmail] = useState(admin.email);
  const [siteName, setSiteName] = useState(settings.siteName);
  const [tagline, setTagline] = useState(settings.tagline);
  const [defaultPublishTime, setDefaultPublishTime] = useState<string>(
    DAILY_SLOTS.some((slot) => slot.time === settings.defaultPublishTime)
      ? settings.defaultPublishTime
      : "11:00",
  );
  const [archiveYears, setArchiveYears] = useState(settings.archiveYears);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [recoveryPhrase, setRecoveryPhrase] = useState("");
  const [error, setError] = useState("");

  const saveSettings = useMutation({
    mutationFn: () =>
      api.updateSettings({ token, displayName, email, siteName, tagline, defaultPublishTime: defaultPublishTime as "11:00" | "13:10" | "14:10" | "17:10" | "18:10" | "20:10", archiveYears }),
    onSuccess: () => {
      notify("Settings saved.", "ok");
      onSaved();
    },
    onError: (e) => setError(errMsg(e)),
  });
  const changePassword = useMutation({
    mutationFn: () => api.changePassword({ token, currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      notify("Password changed.", "ok");
    },
    onError: (e) => setError(errMsg(e)),
  });
  const saveRecovery = useMutation({
    mutationFn: () => api.setRecoveryPhrase({ token, currentPassword, phrase: recoveryPhrase }),
    onSuccess: () => {
      setRecoveryPhrase("");
      notify("Recovery phrase updated. Keep it somewhere safe.", "ok");
    },
    onError: (e) => setError(errMsg(e)),
  });

  return (
    <div className="mt-4 space-y-6">
      <Notice text={error} tone="err" />
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <h3 className="font-display text-2xl text-[var(--text)]">Profile & Website Settings</h3>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <Field label="Admin display name">
            <input {...FIELDS.updateSettings.displayName} aria-label="Admin display name" className={inputCls} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </Field>
          <Field label="Admin email">
            <input {...FIELDS.updateSettings.email} aria-label="Admin email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Website name">
            <input {...FIELDS.updateSettings.siteName} aria-label="Website name" className={inputCls} value={siteName} onChange={(e) => setSiteName(e.target.value)} />
          </Field>
          <Field label="Tagline">
            <input {...FIELDS.updateSettings.tagline} aria-label="Website tagline" className={inputCls} value={tagline} onChange={(e) => setTagline(e.target.value)} />
          </Field>
          <Field label="Default publication time" hint="One of the six daily result timings, pre-filled when adding a new result.">
            <select aria-label="Default publication time" className={inputCls} value={defaultPublishTime} onChange={(e) => setDefaultPublishTime(e.target.value)}>
              {DAILY_SLOTS.map((slot) => (
                <option key={slot.time} value={slot.time}>{slot.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Historical archive (years)" hint="How many years of results the public archive covers.">
            <input
              {...FIELDS.updateSettings.archiveYears}
              aria-label="Historical archive years"
              className={inputCls}
              value={archiveYears}
              onChange={(e) => setArchiveYears(Math.max(1, Math.min(10, Number(e.target.value) || 2)))}
            />
          </Field>
        </div>

        <div className="arch-pattern mt-6 rounded-2xl bg-[var(--surface-alt)] px-5 py-7 text-center" aria-label="Branding display">
          <p className="text-xs font-semibold tracking-widest text-[var(--dim)] uppercase">Branding display</p>
          <div className="mt-3 flex justify-center">
            <SiteLogo className="w-44 max-w-full" />
          </div>
          <p className="mt-1 text-sm text-[var(--dim)]">{tagline}</p>
          <div className="mt-4 flex justify-center gap-2" aria-hidden="true">
            {["#660F1E", "#D99A2B", "#FDF6E9", "#5C8A1E", "#42060F"].map((c) => (
              <span key={c} className="h-6 w-10 rounded-md border border-[var(--border)]" style={{ background: c }} title={c} />
            ))}
          </div>
        </div>

        <button
          type="button"
          className={`${primaryBtn} mt-6`}
          disabled={saveSettings.isPending}
          onClick={() => {
            setError("");
            if (!displayName.trim() || !siteName.trim()) {
              setError("Display name and website name cannot be empty.");
              return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
              setError("Enter a valid admin email address.");
              return;
            }
            saveSettings.mutate();
          }}
        >
          {saveSettings.isPending ? "Saving…" : "Save settings"}
        </button>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <h3 className="font-display text-2xl text-[var(--text)]">Password & Recovery</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Keep your password strong, and set a recovery phrase only you know — it is
          used by the “Forgot password” flow.
        </p>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <Field label="Current password">
            <input
              {...FIELDS.changePassword.currentPassword}
              aria-label="Current password"
              type="password"
              autoComplete="current-password"
              className={inputCls}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
          <Field label="New password">
            <input
              {...FIELDS.changePassword.newPassword}
              aria-label="New password"
              type="password"
              autoComplete="new-password"
              className={inputCls}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </Field>
        </div>
        <button
          type="button"
          className={`${primaryBtn} mt-5`}
          disabled={changePassword.isPending}
          onClick={() => {
            setError("");
            if (!currentPassword) return setError("Enter your current password.");
            if (newPassword.length < 8) return setError("New password must be at least 8 characters.");
            changePassword.mutate();
          }}
        >
          {changePassword.isPending ? "Changing…" : "Change password"}
        </button>

        <div className="mt-7 border-t border-[var(--border)] pt-6">
          <Field label="New recovery phrase" hint="Uses the current password entered above.">
            <input
              {...FIELDS.setRecoveryPhrase.phrase}
              aria-label="New recovery phrase"
              className={inputCls}
              value={recoveryPhrase}
              onChange={(e) => setRecoveryPhrase(e.target.value)}
              placeholder="A phrase only you would know"
            />
          </Field>
          <button
            type="button"
            className={`${ghostBtn} mt-4`}
            disabled={saveRecovery.isPending}
            onClick={() => {
              setError("");
              if (!currentPassword) return setError("Enter your current password first.");
              if (recoveryPhrase.trim().length < 6) return setError("Recovery phrase must be at least 6 characters.");
              saveRecovery.mutate();
            }}
          >
            {saveRecovery.isPending ? "Saving…" : "Save recovery phrase"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- App root ---------- */
/* Footer info pages: Terms · Privacy · Disclaimer · About · Contact · Sitemap */
function InfoPage({
  info, siteName, go, goInfo,
}: {
  info: InfoPageKey; siteName: string;
  go: (p: Page, anchor?: string) => void; goInfo: (p: InfoPageKey) => void;
}) {
  const titles: Record<InfoPageKey, string> = {
    terms: "Terms of Use",
    privacy: "Privacy Policy",
    disclaimer: "Disclaimer",
    about: "About Nalla Neram Lottery",
    contact: "Contact",
    sitemap: "Sitemap",
  };
  const linkCls = "font-bold text-[var(--accent)] underline decoration-[var(--gold)] decoration-2 underline-offset-2";
  const h3 = "font-display mt-7 text-xl text-[var(--accent)]";
  const p = "mt-2.5 leading-relaxed text-[var(--text)]";
  return (
    <section className="mx-auto max-w-[1120px] px-3 py-8 sm:px-6 lg:px-8" aria-label={titles[info]}>
      <nav aria-label="Breadcrumb" className="text-sm text-[var(--dim)]">
        <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => go("home")}>{siteName}</button>
        {" › "}{titles[info]}
      </nav>
      <h1 className="font-display mt-3 text-2xl text-[var(--accent)] sm:text-3xl">{titles[info]}</h1>

      {info === "terms" && (
        <div>
          <p className={p}>
            {siteName} publishes daily lottery results, guessing numbers, and result charts for
            informational purposes only. By using this website you agree to these terms.
          </p>
          <h3 className={h3}>Information only</h3>
          <p className={p}>
            This website does not sell lottery tickets, run predictors, provide betting, or operate
            gambling or casino services. There are no visitor accounts, wallets, payments, or prize
            claims on this website.
          </p>
          <h3 className={h3}>Accuracy of results</h3>
          <p className={p}>
            Results are published as announced and preserved in the archive with the official result
            document where available. Always verify a result against official publications before
            relying on it; official revisions prevail over anything shown here.
          </p>
          <h3 className={h3}>Guessing numbers</h3>
          <p className={p}>
            Guessing numbers are informational/educational only and are not predictive. They are not
            a recommendation to buy any ticket. Please purchase tickets only through authorized agents.
          </p>
          <h3 className={h3}>Changes</h3>
          <p className={p}>
            Content, sections, and these terms may be updated as the website develops. Continued use
            of the website after a change means you accept the updated terms. See also our{" "}
            <button type="button" className={linkCls} onClick={() => goInfo("disclaimer")}>Disclaimer</button> and{" "}
            <button type="button" className={linkCls} onClick={() => goInfo("privacy")}>Privacy Policy</button>.
          </p>
        </div>
      )}

      {info === "privacy" && (
        <div>
          <p className={p}>
            {siteName} is a public results website. Its public pages do not ask visitors to create
            an account or submit personal details.
          </p>
          <h3 className={h3}>What this website stores</h3>
          <p className={p}>
            Published results, guessing numbers, charts, and official result documents are stored so
            they can be shown in the archive. When an administrator signs in, the admin session is
            kept in that administrator&apos;s own browser so they stay signed in; visitors who never
            open the admin panel have no session stored.
          </p>
          <h3 className={h3}>Contact details</h3>
          <p className={p}>
            No phone number, email address, or postal address is published on this website yet. When
            official contact details are confirmed, they will appear on the{" "}
            <button type="button" className={linkCls} onClick={() => goInfo("contact")}>Contact</button> page,
            and this policy will be updated to explain how messages sent there are handled.
          </p>
          <h3 className={h3}>Your choices</h3>
          <p className={p}>
            You can read every result, chart, and guide here without providing any personal
            information. Clearing your browser storage removes the admin session from that browser.
          </p>
        </div>
      )}

      {info === "disclaimer" && (
        <div>
          <p className={p}>
            We publish <strong>{siteName} daily lottery results</strong>, winning numbers,{" "}
            <strong>guessing numbers</strong>, and <strong>result charts</strong> for informational
            purposes only. We do not sell lottery tickets, run predictors, provide betting, or
            operate gambling/casino services.
          </p>
          <p className={p}>
            We are not affiliated with official lottery authorities. Results shown here should be
            verified against official publications, and official revisions prevail. Guessing numbers
            are informational/educational only — not predictive.
          </p>
          <p className={p}>
            Please purchase tickets only through authorized agents, and check the official result
            document for your draw date before making any claim.
          </p>
        </div>
      )}

      {info === "about" && (
        <div>
          <div className="mt-4">
            <SiteLogo className="w-60 max-w-full" />
          </div>
          <AboutLotteryText />
          <div className="mt-6 flex flex-wrap gap-2.5">
            <button type="button" className={ghostBtn} onClick={() => go("home", "today-result")}>Today&apos;s Result</button>
            <button type="button" className={ghostBtn} onClick={() => go("home", "guessing-numbers")}>Guessing Numbers</button>
            <button type="button" className={ghostBtn} onClick={() => go("home", "chart-guides")}>Result Chart &amp; Guides</button>
            <button type="button" className={ghostBtn} onClick={() => go("archive")}>Previous Results</button>
          </div>
        </div>
      )}
      {info === "contact" && (
        <div>
          <p className={p}>
            Contact details to be updated. The official phone number, email address, and address for{" "}
            {siteName} will be published on this page once they are confirmed — nothing is listed
            here until then, so please do not rely on contact details for {siteName} shown anywhere else.
          </p>
          <p className={p}>
            In the meantime, today&apos;s result, the result chart, and the full archive are all
            available on this website:
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <button type="button" className={ghostBtn} onClick={() => go("home", "today-result")}>Today&apos;s Result</button>
            <button type="button" className={ghostBtn} onClick={() => go("archive")}>Results Archive</button>
            <button type="button" className={ghostBtn} onClick={() => go("home", "chart-guides")}>Result Chart &amp; Guides</button>
          </div>
        </div>
      )}

      {info === "sitemap" && (
        <div>
          <p className={p}>Every section of {siteName}, in one place.</p>
          <h3 className={h3}>Results</h3>
          <ul className="mt-2.5 space-y-2">
            <li><a href="#/" className={linkCls} onClick={(e) => { e.preventDefault(); go("home"); }}>Home — {siteName} Result Today</a></li>
            <li><a href="#/today" className={linkCls} onClick={(e) => { e.preventDefault(); go("home", "today-result"); }}>Today&apos;s Result &amp; Official PDF</a></li>
            <li><a href="#/guessing-numbers" className={linkCls} onClick={(e) => { e.preventDefault(); go("home", "guessing-numbers"); }}>{siteName} Guessing Numbers</a></li>
            <li><a href="#/kerala-guessing-numbers" className={linkCls} onClick={(e) => { e.preventDefault(); go("home", "kerala-guessing-numbers"); }}>Kerala Lottery (KL) Guessing Numbers</a></li>
            <li><a href="#/result-chart-and-guides" className={linkCls} onClick={(e) => { e.preventDefault(); go("home", "chart-guides"); }}>Result Chart &amp; Guides (Yearly Chart)</a></li>
            <li><a href="#/daily-chart" className={linkCls} onClick={(e) => { e.preventDefault(); go("chart"); }}>Daily Chart (11:00 AM · 1:10 PM · 2:10 PM · 5:10 PM · 6:10 PM · 8:10 PM)</a></li>
            <li><a href="#/past-results" className={linkCls} onClick={(e) => { e.preventDefault(); go("past"); }}>Past Results — {siteName} &amp; Kerala Lottery</a></li>
            <li><a href="#/previous-results" className={linkCls} onClick={(e) => { e.preventDefault(); go("archive"); }}>Previous Results Archive</a></li>
          </ul>
          <h3 className={h3}>Information</h3>
          <ul className="mt-2.5 space-y-2">
            <li><a href="#/about" className={linkCls} onClick={(e) => { e.preventDefault(); goInfo("about"); }}>About {siteName}</a></li>
            <li><a href="#/terms" className={linkCls} onClick={(e) => { e.preventDefault(); goInfo("terms"); }}>Terms of Use</a></li>
            <li><a href="#/privacy" className={linkCls} onClick={(e) => { e.preventDefault(); goInfo("privacy"); }}>Privacy Policy</a></li>
            <li><a href="#/disclaimer" className={linkCls} onClick={(e) => { e.preventDefault(); goInfo("disclaimer"); }}>Disclaimer</a></li>
            <li><a href="#/contact" className={linkCls} onClick={(e) => { e.preventDefault(); goInfo("contact"); }}>Contact</a></li>
          </ul>
        </div>
      )}
    </section>
  );
}


/* Golden paper popper burst when the site opens: two cannons fire gold
   papers up and they flutter down over ~2.5s. Non-blocking, once per
   session, skipped for prefers-reduced-motion. */
function GoldenPopper() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem("nalla-neram-popper-shown")) return;
      window.sessionStorage.setItem("nalla-neram-popper-shown", "1");
    } catch {
      // storage unavailable: still show once for this load
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShow(true);
    const t = window.setTimeout(() => setShow(false), 3400);
    return () => window.clearTimeout(t);
  }, []);
  const pieces = useMemo(() => {
    const golds = ["#d99a2b", "#e9c96f", "#f6dc9a", "#a9822f", "#d4af37", "#f1d27a"];
    // Deterministic pseudo-random spread so every load looks composed.
    let seed = 20261220;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    return Array.from({ length: 110 }, (_, i) => {
      const fromLeft = i % 2 === 0;
      const ribbon = rand() > 0.72;
      const circle = !ribbon && rand() > 0.78;
      const dx = (fromLeft ? 1 : -1) * (6 + rand() * 42);
      return {
        left: fromLeft ? 3 + rand() * 5 : 92 + rand() * 5,
        dx: `${dx.toFixed(1)}vw`,
        peak: `${(-38 - rand() * 42).toFixed(1)}vh`,
        rot: `${Math.round((rand() - 0.5) * 1080)}deg`,
        delay: `${(rand() * 0.28).toFixed(2)}s`,
        duration: `${(2.1 + rand() * 0.9).toFixed(2)}s`,
        width: ribbon ? 4 + rand() * 3 : 7 + rand() * 6,
        height: ribbon ? 16 + rand() * 14 : circle ? 8 + rand() * 4 : 5 + rand() * 5,
        color: rand() > 0.88 ? "#5c8a1e" : (golds[Math.floor(rand() * golds.length)] ?? "#d99a2b"),
        radius: circle ? "50%" : "2px",
      };
    });
  }, []);
  if (!show) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden="true">
      {pieces.map((piece, i) => (
        <span
          key={i}
          className="confetti-piece"
          style={
            {
              left: `${piece.left}%`,
              width: piece.width,
              height: piece.height,
              backgroundColor: piece.color,
              borderRadius: piece.radius,
              boxShadow: "0 1px 3px rgba(138,106,31,.45)",
              animationDelay: piece.delay,
              animationDuration: piece.duration,
              "--dx": piece.dx,
              "--peak": piece.peak,
              "--rot": piece.rot,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

const TOKEN_KEY = "nalla-neram-admin-token";

export function App() {
  const [page, setPage] = useState<Page>("home");
  const [infoPage, setInfoPage] = useState<InfoPageKey>("about");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [admin, setAdmin] = useState<Admin | null>(null);
  const queryClient = useQueryClient();

  /* Favicon + social image from the site logo (the bundled asset URL is
     only known at runtime, so it is set here rather than in index.html). */
  useEffect(() => {
    let icon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) {
      icon = document.createElement("link");
      icon.setAttribute("rel", "icon");
      document.head.appendChild(icon);
    }
    icon.setAttribute("type", "image/webp");
    icon.setAttribute("href", logoIcon);
    let apple = document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (!apple) {
      apple = document.createElement("link");
      apple.setAttribute("rel", "apple-touch-icon");
      document.head.appendChild(apple);
    }
    apple.setAttribute("href", logoIcon);
    for (const [attr, key] of [["property", "og:image"], ["name", "twitter:image"]] as const) {
      let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute(attr, key);
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", logoFull);
    }
  }, []);

  const home = useQuery({
    queryKey: ["home"],
    queryFn: () => api.getHome({}),
    refetchInterval: 60000,
  });

  const me = useQuery({
    queryKey: ["me", token],
    queryFn: () => api.me({ token: token as string }),
    enabled: Boolean(token) && !admin,
    retry: false,
  });
  useEffect(() => {
    if (me.data) setAdmin(me.data.admin);
    if (me.error) {
      setToken(null);
      try {
        window.localStorage.removeItem(TOKEN_KEY);
      } catch {
        // storage unavailable
      }
    }
  }, [me.data, me.error]);

  const go = (p: Page, anchor?: string) => {
    setPage(p);
    const hash =
      anchor === "about" ? "#/about"
      : anchor === "today-result" ? "#/today"
      : anchor === "guessing-numbers" ? "#/guessing-numbers"
      : anchor === "kerala-guessing-numbers" ? "#/kerala-guessing-numbers"
      : anchor === "chart-guides" ? "#/result-chart-and-guides"
      : p === "archive" ? "#/previous-results"
      : p === "past" ? "#/past-results"
      : p === "chart" ? "#/daily-chart"
      : p === "admin" ? "#/admin"
      : "#/";
    try {
      window.history.replaceState(null, "", hash);
    } catch {
      // hash routing unavailable
    }
    window.setTimeout(() => {
      if (anchor) {
        document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" });
      } else {
        window.scrollTo({ top: 0 });
      }
    }, 50);
  };
  const goInfo = (p: InfoPageKey) => {
    setInfoPage(p);
    setPage("info");
    try {
      window.history.replaceState(null, "", `#/${p}`);
    } catch {
      // hash routing unavailable
    }
    window.scrollTo({ top: 0 });
  };
  const openDetail = (id: number, slug?: string) => {
    setDetailId(id);
    setPage("detail");
    try {
      window.history.replaceState(null, "", slug ? `#/result/${slug}` : `#/result/id-${id}`);
    } catch {
      // hash routing unavailable
    }
    window.scrollTo({ top: 0 });
  };

  // Deep links: #/today, #/previous-results, #/daily-chart, #/about,
  // #/admin, #/result/<draw-name>-<draw-code>-<yyyy-mm-dd>
  useEffect(() => {
    const hash = window.location.hash.replace(/^#\/?/, "");
    if (!hash) return;
    if (hash === "previous-results") setPage("archive");
    else if (hash === "past-results") setPage("past");
    else if (hash === "daily-chart" || hash === "monthly-chart") setPage("chart");
    else if (hash === "admin") setPage("admin");
    else if (["terms", "privacy", "disclaimer", "about", "contact", "sitemap"].includes(hash)) {
      setInfoPage(hash as InfoPageKey);
      setPage("info");
    }
    else if (
      hash === "today" || hash === "guessing-numbers" || hash === "kerala-guessing-numbers" ||
      hash === "result-chart-and-guides"
    ) {
      setPage("home");
      const targetId =
        hash === "today" ? "today-result"
        : hash === "guessing-numbers" ? "guessing-numbers"
        : hash === "kerala-guessing-numbers" ? "kerala-guessing-numbers"
        : "chart-guides";
      // The home sections render once getHome resolves; retry briefly.
      let tries = 0;
      const timer = window.setInterval(() => {
        tries += 1;
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView();
          window.clearInterval(timer);
        } else if (tries > 20) {
          window.clearInterval(timer);
        }
      }, 250);
    } else if (hash.startsWith("result/")) {
      const slug = hash.slice("result/".length);
      const idMatch = slug.match(/^id-(\d+)$/);
      const dateMatch = slug.match(/(\d{4}-\d{2}-\d{2})$/);
      if (idMatch?.[1]) {
        setDetailId(Number(idMatch[1]));
        setPage("detail");
      } else if (dateMatch?.[1]) {
        void api
          .listArchive({ year: null, month: null, searchDate: dateMatch[1], page: 1, pageSize: 1 })
          .then((data) => {
            const found = data.items[0];
            if (found) {
              setDetailId(found.id);
              setPage("detail");
            }
          })
          .catch(() => undefined);
      }
    }
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const siteName = home.data?.settings.siteName ?? "Nalla Neram";
  const tagline = home.data?.settings.tagline ?? "Your daily number, right on time.";
  const archiveYears = useMemo(() => home.data?.settings.archiveYears ?? 2, [home.data]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <GoldenPopper />
      {page === "home" && (
        <Seo
          title={`${siteName} Result Today ${fmtDateShort(home.data?.todayDate ?? todayIST())} — KL ${siteName} Daily Winning Number, Guessing Numbers & Chart`}
          description={`${siteName} (nallaneram) & KL ${siteName} (klnallaneram) result today — daily winning numbers at 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM & 8:10 PM IST with prize details, guessing numbers, daily & yearly result chart, past results and official PDF.`}
          keywords={`${BRAND_KEYWORDS}, guessing numbers, daily chart, result chart, 11:00 AM result, 1:10 PM result, 2:10 PM result, 5:10 PM result, 6:10 PM result, 8:10 PM result, past results, previous results, winning number today`}
          path="/"
          jsonLd={{
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "WebSite",
                name: siteName,
                alternateName: BRAND_ALTERNATES,
                description: `${siteName} and KL ${siteName} daily lottery results — winning numbers at 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM IST, guessing numbers, daily and yearly result charts, past results and official PDF.`,
                inLanguage: "en-IN",
              },
              {
                "@type": "Organization",
                name: siteName,
                alternateName: ["nallaneram", `KL ${siteName}`, "klnallaneram"],
                description: `Daily ${siteName} and Kerala Lottery (KL) result updates, guessing numbers and result charts for informational purposes.`,
                areaServed: { "@type": "State", name: "Kerala" },
              },
              {
                "@type": "FAQPage",
                mainEntity: FAQ_ITEMS.map((item) => ({
                  "@type": "Question",
                  name: item.q,
                  acceptedAnswer: { "@type": "Answer", text: item.a },
                })),
              },
              ...(home.data && home.data.recent.some((r) => !r.isSample)
                ? [{
                    "@type": "ItemList",
                    name: `Latest ${siteName} Results`,
                    itemListElement: home.data.recent.filter((r) => !r.isSample).map((r, i) => ({
                      "@type": "ListItem",
                      position: i + 1,
                      name: `${drawTitle(r, siteName)}${r.drawCode ? ` ${r.drawCode}` : ""} Result ${fmtDateDots(r.resultDate)} — ${r.number}`,
                      url: resultPath(r),
                    })),
                  }]
                : []),
            ],
          }}
        />
      )}
      {page === "archive" && (
        <Seo
          title={`${siteName} Previous Results Archive — KL ${siteName} Past Winning Numbers`}
          description={`Browse previous ${siteName} (nallaneram) and KL ${siteName} (klnallaneram) daily results by year, month or date — every published winning number with full prize details and the official PDF.`}
          keywords={`${BRAND_KEYWORDS}, ${siteName} previous results, ${siteName} result archive, past winning numbers, old results`}
          path="/previous-results/"
          jsonLd={{ "@context": "https://schema.org", "@type": "CollectionPage", name: `${siteName} Previous Results Archive`, inLanguage: "en-IN" }}
        />
      )}
      {page === "past" && (
        <Seo
          title={`Past Results — ${siteName} & Kerala Lottery (KL) | Date-wise Winning Numbers`}
          description={`Date-wise past winning numbers for ${siteName} (nallaneram), KL ${siteName} (klnallaneram) and Kerala Lottery, newest first, with search by date and month/year filters.`}
          keywords={`${BRAND_KEYWORDS}, Kerala Lottery past results, ${siteName} past results, past winning numbers, old lottery results, date wise results`}
          path="/past-results/"
          jsonLd={{ "@context": "https://schema.org", "@type": "CollectionPage", name: `Past Results — ${siteName} & Kerala Lottery`, inLanguage: "en-IN" }}
        />
      )}
      {page === "chart" && (
        <Seo
          title={`Daily ${siteName} Lottery Chart — KL ${siteName} 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM & 8:10 PM Numbers`}
          description={`Daily ${siteName} (nallaneram) lottery chart — date-wise six-digit result values for 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM for every month and year, matching the Nalla Neram result chart.`}
          keywords={`${BRAND_KEYWORDS}, ${siteName} daily chart, daily lottery chart, 11:00 AM result, 1:10 PM result, 2:10 PM result, 5:10 PM result, 6:10 PM result, 8:10 PM result, date wise chart`}
          path="/daily-chart/"
          jsonLd={{ "@context": "https://schema.org", "@type": "CollectionPage", name: `Daily ${siteName} Lottery Chart`, inLanguage: "en-IN" }}
        />
      )}
      {page === "admin" && (
        <Seo
          title={`${siteName} Admin`}
          description="Administrator sign-in."
          keywords=""
          path="/admin/"
          noindex
        />
      )}
      {page === "info" && (
        <Seo
          title={`${{ terms: "Terms of Use", privacy: "Privacy Policy", disclaimer: "Disclaimer", about: `About ${siteName}`, contact: "Contact", sitemap: "Sitemap" }[infoPage]} | ${siteName}`}
          description={`${siteName} (nallaneram) & KL ${siteName} (klnallaneram) ${infoPage} — daily lottery results, guessing numbers and result charts for informational purposes only; no ticket sales, betting or gambling.`}
          keywords={`${BRAND_KEYWORDS}, ${siteName} ${infoPage}, ${siteName} daily result, guessing numbers, result chart`}
          path={`/${infoPage}/`}
        />
      )}
      {page !== "admin" && <PublicNav siteName={siteName} tagline={tagline} page={page} go={go} />}

      <main>
        {page === "home" && (
          <>
            {home.isPending && <p className="py-24 text-center text-[var(--dim)]">Loading {siteName}…</p>}
            {home.error && (
              <div className="px-4 py-24 text-center">
                <p className="text-[var(--danger)]">Couldn&apos;t load today&apos;s result. {errMsg(home.error)}</p>
                <button type="button" className={`${primaryBtn} mt-5`} onClick={() => void home.refetch()}>
                  Try again
                </button>
              </div>
            )}
            {home.data && <HomePage home={home.data} onOpen={openDetail} goArchive={() => go("archive")} goChart={() => go("chart")} goPast={() => go("past")} onRefresh={() => void home.refetch()} />}
          </>
        )}

        {page === "archive" && (
          <ArchiveSection
            onOpen={openDetail}
            archiveYears={archiveYears}
            siteName={siteName}
            onToday={() => go("home", "today-result")}
            onChart={() => go("chart")}
          />
        )}

        {page === "past" && (
          <PastResultsPage siteName={siteName} onOpen={openDetail} />
        )}

        {page === "chart" && (
          <MonthlyChartSection
            siteName={siteName}
            todayDate={home.data?.todayDate ?? todayIST()}
            onToday={() => go("home", "today-result")}
            onPrevious={() => go("archive")}
          />
        )}

        {page === "detail" && detailId !== null && (
          <ResultDetail id={detailId} token={token} siteName={siteName} onBack={() => go("archive")} />
        )}

        {page === "info" && (
          <InfoPage info={infoPage} siteName={siteName} go={go} goInfo={goInfo} />
        )}

        {page === "admin" &&
          (token && admin ? (
            <AdminPanel
              token={token}
              admin={admin}
              onOpenDetail={openDetail}
              onLogout={() => {
                setToken(null);
                setAdmin(null);
                try {
                  window.localStorage.removeItem(TOKEN_KEY);
                } catch {
                  // storage unavailable
                }
                void queryClient.invalidateQueries();
              }}
            />
          ) : token && me.isPending ? (
            <p className="py-24 text-center text-[var(--dim)]">Checking your session…</p>
          ) : (
            <AdminLogin
              onLogin={(t, a) => {
                setToken(t);
                setAdmin(a);
                try {
                  window.localStorage.setItem(TOKEN_KEY, t);
                } catch {
                  // storage unavailable
                }
              }}
            />
          ))}
      </main>

      {page !== "admin" && <footer className="mx-auto max-w-[1120px] px-3 pb-safe sm:px-6 lg:px-8">
        <div className="mt-4 border-t-2 border-[color-mix(in_srgb,var(--gold)_65%,var(--border))] py-7 text-[15px] leading-relaxed text-[var(--dim)]">
          <a
            href="#/"
            onClick={(e) => { e.preventDefault(); go("home"); }}
            aria-label={`${siteName} home`}
            className="mb-5 block w-fit"
          >
            <SiteLogo className="w-52 max-w-full sm:w-60" />
          </a>
          <p>
            © 2026{" "}
            <a
              href="#/"
              onClick={(e) => { e.preventDefault(); go("home"); }}
              className="font-semibold text-[var(--accent)] underline decoration-[var(--gold)] decoration-2 underline-offset-2"
              aria-label={`${siteName} home`}
            >
              {siteName}
            </a>{" "}
            — All Rights Reserved to Nalla Neram ©️ 2026
          </p>
          <p className="mt-2">
            <strong className="text-[var(--accent)]">{siteName} · KL {siteName}</strong>{" "}
            (nallaneram · klnallaneram) — daily winning numbers at 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM &amp; 8:10 PM IST, guessing numbers, result charts and past results.
          </p>
          <nav className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="Footer navigation">
            {(
              [
                ["#/today", "Today's Result", () => go("home", "today-result")],
                ["#/guessing-numbers", "Guessing Numbers", () => go("home", "guessing-numbers")],
                ["#/kerala-guessing-numbers", "KL Guessing Numbers", () => go("home", "kerala-guessing-numbers")],
                ["#/daily-chart", "Daily Chart", () => go("chart")],
                ["#/result-chart-and-guides", "Result Chart & Guides", () => go("home", "chart-guides")],
                ["#/past-results", "Past Results", () => go("past")],
                ["#/previous-results", "Previous Results", () => go("archive")],
              ] as Array<[string, string, () => void]>
            ).map(([href, label, fn]) => (
              <span key={label} className="flex items-center gap-2">
                <a
                  href={href}
                  onClick={(e) => { e.preventDefault(); fn(); }}
                  className="font-semibold text-[var(--accent)]"
                >
                  {label}
                </a>
                <span aria-hidden="true">·</span>
              </span>
            ))}
            {(
              [
                ["terms", "Terms"],
                ["privacy", "Privacy"],
                ["disclaimer", "Disclaimer"],
                ["about", "About"],
                ["contact", "Contact"],
                ["sitemap", "Sitemap"],
              ] as Array<[InfoPageKey, string]>
            ).map(([key, label], i) => (
              <span key={key} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden="true">·</span>}
                <a
                  href={`#/${key}`}
                  onClick={(e) => { e.preventDefault(); goInfo(key); }}
                  className="font-semibold text-[var(--accent)]"
                  aria-current={page === "info" && infoPage === key ? "page" : undefined}
                >
                  {label}
                </a>
              </span>
            ))}
          </nav>
          <p className="mt-4 max-w-4xl">
            Disclaimer: We publish <strong className="text-[var(--text)]">{siteName} daily lottery results</strong>,{" "}
            <strong className="text-[var(--text)]">winning numbers</strong>,{" "}
            <strong className="text-[var(--text)]">guessing numbers</strong>, and{" "}
            <strong className="text-[var(--text)]">result chart</strong> updates for informational
            purposes only. We do not sell lottery tickets, run predictors, provide betting, or
            operate gambling/casino services. We are not affiliated with official lottery
            authorities; results should be verified against official publications, and official
            revisions prevail. Please purchase tickets only through authorized agents.
          </p>
        </div>
      </footer>}
      <BackToTop />
    </div>
  );
}
