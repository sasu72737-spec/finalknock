import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";

/* Daily Nalla Neram Lottery Chart — exactly six result timings:
   11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM, 8:10 PM. Numbers are 3-digit strings entered and
   published by the admin only (leading zeros preserved, e.g. 007, 048).
   An unpublished timing shows *** and a future date stays blank. Dummy
   data (isSample) carries no label on the public site, per the owner's
   request; it is marked Dummy in Admin only and can be hidden or
   deleted in one click from Admin → Dashboard. */

export type DailyChartEntry = ApiResponse<typeof api, "getDailyChart">["items"][number];

export const DAILY_SLOTS = [
  { key: "slot1100", label: "11:00 AM", time: "11:00" },
  { key: "slot1310", label: "1:10 PM", time: "13:10" },
  { key: "slot1410", label: "2:10 PM", time: "14:10" },
  { key: "slot1710", label: "5:10 PM", time: "17:10" },
  { key: "slot1810", label: "6:10 PM", time: "18:10" },
  { key: "slot2010", label: "8:10 PM", time: "20:10" },
] as const;
export type DailySlotKey = (typeof DAILY_SLOTS)[number]["key"];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const labelCls = "mb-1.5 block text-sm font-semibold text-[var(--text)]";
const primaryBtn = "brand-gradient rounded-lg px-5 py-2.5 font-bold disabled:opacity-60";
const ghostBtn =
  "rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-2 font-bold text-[var(--accent)] disabled:opacity-60";
const smallBtn =
  "rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-bold text-[var(--accent)] disabled:opacity-60";

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}

function isoOf(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}
function fmtDateShort(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
function fmtDateDots(iso: string): string {
  const [y = "", m = "", d = ""] = iso.split("-");
  return `${d}.${m}.${y}`;
}
function weekdayShort(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { weekday: "short" });
}

/* Cell text for downloads/print: the published number, *** for a past or
   current date not yet published, blank for future/invalid dates. */
function cellText(
  entry: DailyChartEntry | undefined,
  slot: DailySlotKey,
  iso: string,
  todayDate: string,
  valid: boolean,
): string {
  if (!valid) return "";
  const value = entry?.[slot] ?? null;
  if (value) return value;
  return iso <= todayDate ? "***" : "";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function chartRows(
  year: number,
  month: number,
  byDate: Map<string, DailyChartEntry>,
  todayDate: string,
): string[][] {
  const dim = daysInMonth(year, month);
  return Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
    const iso = isoOf(year, month, day);
    const valid = day <= dim;
    const entry = valid ? byDate.get(iso) : undefined;
    return [
      valid ? fmtDateDots(iso) : String(day),
      cellText(entry, "slot1100", iso, todayDate, valid),
      cellText(entry, "slot1310", iso, todayDate, valid),
      cellText(entry, "slot1410", iso, todayDate, valid),
      cellText(entry, "slot1710", iso, todayDate, valid),
      cellText(entry, "slot1810", iso, todayDate, valid),
      cellText(entry, "slot2010", iso, todayDate, valid),
    ];
  });
}

function downloadCsv(siteName: string, year: number, month: number, rows: string[][]) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [
    [`${siteName} Daily Lottery Chart — ${MONTHS[month - 1] ?? ""} ${year}`].map(esc).join(","),
    ["Date", "11:00 AM", "1:10 PM", "2:10 PM", "5:10 PM", "6:10 PM", "8:10 PM"].join(","),
    ...rows.map((r) => r.map(esc).join(",")),
    ["*** = not published yet. Verify winning numbers with official publications."].map(esc).join(","),
  ];
  downloadBlob(
    new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    `nalla-neram-daily-chart-${year}-${String(month).padStart(2, "0")}.csv`,
  );
}

/* Minimal, dependency-free PDF writer: one A4 page with the chart table. */
function downloadPdf(siteName: string, year: number, month: number, rows: string[][]) {
  const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const colX = [56, 126, 195, 264, 333, 402, 471];
  const colW = [70, 69, 69, 69, 69, 69, 68];
  const top = 742;
  const rowH = 17.5;
  const parts: string[] = [];
  const text = (x: number, y: number, size: number, bold: boolean, value: string, rgb = "0.09 0.15 0.12") => {
    parts.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb} rg ${x} ${y} Td (${esc(value)}) Tj ET`);
  };
  const rect = (x: number, y: number, w: number, h: number, rgb: string) => {
    parts.push(`${rgb} rg ${x} ${y} ${w} ${h} re f`);
  };
  text(56, 788, 19, true, `${siteName} Daily Lottery Chart`, "0.02 0.23 0.20");
  text(56, 766, 13, true, `${MONTHS[month - 1] ?? ""} ${year}`, "0.54 0.43 0.16");
  // Header band
  rect(56, top - 6, 483, 24, "0.02 0.23 0.20");
  ["Date", "11:00 AM", "1:10 PM", "2:10 PM", "5:10 PM", "6:10 PM", "8:10 PM"].forEach((h, i) => {
    text((colX[i] ?? 56) + 6, top + 2, 10, true, h, "0.96 0.96 0.94");
  });
  rows.forEach((row, r) => {
    const yTop = top - 6 - (r + 1) * rowH;
    if (r % 2 === 1) rect(56, yTop, 483, rowH, "0.93 0.95 0.91");
    row.forEach((value, c) => {
      const bold = c === 0 || (value !== "***" && value !== "");
      text((colX[c] ?? 56) + 6, yTop + 5, 11, bold, value, value === "***" ? "0.45 0.50 0.46" : "0.09 0.15 0.12");
    });
  });
  const gridBottom = top - 6 - rows.length * rowH;
  parts.push(`0.81 0.86 0.81 RG 0.7 w`);
  for (let r = 0; r <= rows.length; r++) {
    const y = top - 6 - r * rowH;
    parts.push(`56 ${y} m 539 ${y} l S`);
  }
  colX.forEach((x, i) => {
    parts.push(`${x} ${top + 18} m ${x} ${gridBottom} l S`);
    if (i === colX.length - 1) parts.push(`${x + (colW[i] ?? 0)} ${top + 18} m ${x + (colW[i] ?? 0)} ${gridBottom} l S`);
  });
  text(56, gridBottom - 24, 9.5, false, "*** = not published yet. Verify winning numbers with official publications.", "0.36 0.42 0.38");
  text(56, gridBottom - 38, 9.5, false, "Daily chart - 11:00 AM, 1:10 PM, 2:10 PM, 5:10 PM, 6:10 PM and 8:10 PM result timings.", "0.36 0.42 0.38");
  const stream = parts.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((off) => {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  downloadBlob(
    new Blob([pdf], { type: "application/pdf" }),
    `nalla-neram-daily-chart-${year}-${String(month).padStart(2, "0")}.pdf`,
  );
}

function DailyChartTable({
  year, month, byDate, todayDate, highlightDate, idPrefix,
}: {
  year: number; month: number; byDate: Map<string, DailyChartEntry>;
  todayDate: string; highlightDate: string | null; idPrefix: string;
}) {
  const dim = daysInMonth(year, month);
  return (
    <div className="result-chart-wrap">
      <div className="result-chart-heading">
        <span>{MONTHS[month - 1]} {year} — Daily Chart</span>
        <span className="chart-swipe-hint" aria-hidden="true">Swipe →</span>
      </div>
      <div
        className="result-chart-scroll"
        role="region"
        aria-label={`${MONTHS[month - 1]} ${year} daily chart. Swipe horizontally to view all result timings.`}
        tabIndex={0}
      >
      <table className="result-chart">
        <caption className="sr-only">{MONTHS[month - 1]} {year} — Daily Chart</caption>
        <colgroup>
          <col style={{ width: "96px" }} />
          <col style={{ width: "134px" }} />
          <col style={{ width: "134px" }} />
          <col style={{ width: "134px" }} />
          <col style={{ width: "134px" }} />
          <col style={{ width: "134px" }} />
          <col style={{ width: "134px" }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Date</th>
            {DAILY_SLOTS.map((slot) => (
              <th key={slot.key} scope="col">
                {slot.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
            const iso = isoOf(year, month, day);
            const valid = day <= dim;
            const entry = valid ? byDate.get(iso) : undefined;
            const isToday = iso === todayDate;
            const isHighlighted = highlightDate === iso;
            return (
              <tr
                key={day}
                id={`${idPrefix}-row-${iso}`}
                className={`${
                  isHighlighted
                    ? "bg-[color-mix(in_srgb,var(--gold)_34%,var(--surface))] outline-2 outline-[var(--gold-deep)]"
                    : isToday
                      ? "bg-[color-mix(in_srgb,var(--gold)_24%,var(--surface))]"
                      : day % 2 === 0
                        ? "bg-[color-mix(in_srgb,var(--surface-alt)_55%,var(--surface))]"
                        : "bg-[var(--surface)]"
                } ${valid ? "" : "opacity-45"}`}
              >
                <th
                  scope="row"
                  className="bg-[color-mix(in_srgb,var(--gold)_14%,var(--surface))]"
                  aria-label={valid ? fmtDateShort(iso) : `Date ${day} (not in ${MONTHS[month - 1]})`}
                >
                  <span className="font-numbers block text-base leading-tight font-bold text-[var(--danger)]">{day}</span>
                  <span className="block text-[11px] leading-tight font-semibold text-[var(--dim)]">
                    {valid ? weekdayShort(iso) : "—"}
                    {isToday && <span className="font-bold text-[var(--danger)] uppercase"> · Today</span>}
                  </span>
                </th>
                {DAILY_SLOTS.map((slot) => {
                  const value = entry?.[slot.key] ?? null;
                  return (
                    <td key={slot.key} className="tabular-nums"
                      aria-label={
                        !valid
                          ? undefined
                          : value
                            ? `${slot.label} on ${fmtDateShort(iso)}: ${value}`
                            : iso <= todayDate
                              ? `${slot.label} on ${fmtDateShort(iso)}: not published yet`
                              : `${slot.label} on ${fmtDateShort(iso)}: upcoming`
                      }
                    >
                      {value ? (
                        <span className="chart-number">{value}</span>
                      ) : valid && iso <= todayDate ? (
                        <span className="tracking-[0.3em] text-[var(--dim)]" aria-hidden="true">***</span>
                      ) : (
                        <span aria-hidden="true" />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

export function DailyChartSection({
  siteName, todayDate, idPrefix = "daily-chart", heading = "h2", title,
}: {
  siteName: string; todayDate: string; idPrefix?: string; heading?: "h1" | "h2" | "h3"; title?: string;
}) {
  const [ty = 2026, tm = 1] = todayDate.split("-").map(Number);
  const [year, setYear] = useState(ty);
  const [month, setMonth] = useState(tm);
  const [searchDate, setSearchDate] = useState("");
  const [highlightDate, setHighlightDate] = useState<string | null>(null);
  const [searchNote, setSearchNote] = useState("");
  const [printOpen, setPrintOpen] = useState(false);

  const query = useQuery({
    queryKey: ["daily-chart", year, month],
    queryFn: () => api.getDailyChart({ year, month }),
  });
  const byDate = useMemo(
    () => new Map((query.data?.items ?? []).map((r) => [r.entryDate, r])),
    [query.data],
  );
  const years = useMemo(() => {
    const set = new Set<number>(query.data?.years ?? [ty]);
    for (let y = ty - 5; y <= ty + 1; y++) set.add(y);
    set.add(year);
    return [...set].sort((a, b) => b - a);
  }, [query.data, ty, year]);

  const monthLabel = `${MONTHS[month - 1] ?? ""} ${year}`;
  const publishedCount = query.data?.items.length ?? 0;
  const Heading = heading;

  const stepMonth = (dir: -1 | 1) => {
    const next = new Date(year, month - 1 + dir, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
    setHighlightDate(null);
    setSearchNote("");
  };

  const runSearch = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(searchDate)) {
      setSearchNote("Choose a date to search the daily chart.");
      return;
    }
    const [y = ty, m = tm] = searchDate.split("-").map(Number);
    setYear(y);
    setMonth(m);
    setHighlightDate(searchDate);
    setSearchNote("");
    window.setTimeout(() => {
      document
        .getElementById(`${idPrefix}-row-${searchDate}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 350);
  };

  const searchedEntry = highlightDate ? byDate.get(highlightDate) : undefined;
  const rows = chartRows(year, month, byDate, todayDate);

  useEffect(() => {
    if (!printOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setPrintOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [printOpen]);

  return (
    <section id={idPrefix} className="scroll-mt-6 pt-10" aria-label={`Daily ${siteName} lottery chart`}>
      <Heading className="font-display text-[22px] text-[var(--accent)] sm:text-2xl">
        {title ?? `Daily ${siteName} Lottery Chart`}
      </Heading>
      <p className="mt-2 text-[15px] leading-relaxed text-[var(--text)]">
        Every day&apos;s published 3-digit numbers at the six {siteName} result timings —{" "}
        <strong>11:00 AM</strong>, <strong>1:10 PM</strong>, <strong>2:10 PM</strong>, <strong>5:10 PM</strong>, <strong>6:10 PM</strong> and <strong>8:10 PM</strong>.
        Pick a month and year, step to the previous or next month, or search by date to view
        earlier daily charts.
      </p>
      <p className="mt-2 text-sm text-[var(--dim)]">
        <span className="font-bold tracking-widest">***</span> means that timing has not been
        published yet; future dates stay blank. Always verify winning numbers through official
        publications.
      </p>

      <div className="no-print mt-5 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        <button
          type="button"
          className={`${ghostBtn} order-3 sm:order-none`}
          onClick={() => stepMonth(-1)}
          aria-label="Previous month daily chart"
        >
          ← Previous month
        </button>
        <div>
          <label className={labelCls} htmlFor={`${idPrefix}-month`}>Month</label>
          <select
            id={`${idPrefix}-month`}
            aria-label="Daily chart month"
            className={`${inputCls} w-full font-bold text-[var(--accent)] sm:w-auto`}
            value={month}
            onChange={(e) => {
              setMonth(Number(e.target.value));
              setHighlightDate(null);
            }}
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor={`${idPrefix}-year`}>Year</label>
          <select
            id={`${idPrefix}-year`}
            aria-label="Daily chart year"
            className={`${inputCls} w-full font-bold text-[var(--accent)] sm:w-auto`}
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              setHighlightDate(null);
            }}
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className={`${ghostBtn} order-4 sm:order-none`}
          onClick={() => stepMonth(1)}
          aria-label="Next month daily chart"
        >
          Next month →
        </button>
        <button
          type="button"
          className={`${smallBtn} order-5 col-span-2 sm:order-none sm:col-span-1`}
          onClick={() => {
            setYear(ty);
            setMonth(tm);
            setHighlightDate(todayDate);
            window.setTimeout(() => {
              document
                .getElementById(`${idPrefix}-row-${todayDate}`)
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 150);
          }}
          aria-label="Go to today's daily chart"
        >
          Today
        </button>
      </div>

      <form className="no-print mt-4 flex flex-wrap items-end gap-3" onSubmit={runSearch}>
        <div className="min-w-44 flex-1 sm:flex-none">
          <label className={labelCls} htmlFor={`${idPrefix}-search`}>Search by date</label>
          <input
            id={`${idPrefix}-search`}
            type="date"
            aria-label="Search daily chart by date"
            className={`${inputCls} w-full sm:w-auto`}
            value={searchDate}
            onChange={(e) => setSearchDate(e.target.value)}
          />
        </div>
        <button type="submit" className={primaryBtn} aria-label="Search daily chart">
          Search
        </button>
        {highlightDate && (
          <button
            type="button"
            className={ghostBtn}
            onClick={() => {
              setHighlightDate(null);
              setSearchDate("");
              setSearchNote("");
            }}
            aria-label="Clear daily chart search"
          >
            Clear search
          </button>
        )}
      </form>
      {searchNote && (
        <p className="mt-2 text-sm font-semibold text-[var(--danger)]" role="alert">{searchNote}</p>
      )}
      {highlightDate && !query.isPending && (
        <div className="mt-4 rounded-xl border border-[var(--gold)] bg-[var(--surface)] px-4 py-3.5" role="status">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 font-bold text-[var(--text)]">
            <span>
              {fmtDateShort(highlightDate)} —{" "}
              {searchedEntry
                ? "published numbers"
                : "no numbers published for this date yet"}
            </span>
          </p>
          <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[15px] text-[var(--text)]">
            {DAILY_SLOTS.map((slot) => (
              <span key={slot.key}>
                <span className="font-semibold text-[var(--dim)]">{slot.label}:</span>{" "}
                <span className="font-numbers text-lg font-bold tracking-[0.18em] text-[var(--accent)]">
                  {searchedEntry?.[slot.key] ?? (highlightDate <= todayDate ? "***" : "—")}
                </span>
              </span>
            ))}
          </p>
        </div>
      )}

      <div className="no-print mt-5 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
        <button
          type="button"
          className={ghostBtn}
          onClick={() => setPrintOpen(true)}
          aria-label={`Open printable ${monthLabel} daily chart`}
        >
          🖨 Printable chart
        </button>
        <button
          type="button"
          className={ghostBtn}
          disabled={query.isPending}
          onClick={() => downloadCsv(siteName, year, month, rows)}
          aria-label={`Download the ${monthLabel} daily chart as CSV`}
        >
          ⬇ Download CSV
        </button>
        <button
          type="button"
          className={ghostBtn}
          disabled={query.isPending}
          onClick={() => downloadPdf(siteName, year, month, rows)}
          aria-label={`Download the ${monthLabel} daily chart as PDF`}
        >
          ⬇ Download PDF
        </button>
        <button
          type="button"
          className={`${smallBtn} col-span-2 sm:col-span-1 sm:ml-auto`}
          onClick={() => void query.refetch()}
          aria-label="Refresh daily chart"
        >
          ↻ Refresh
        </button>
      </div>

      <p className="mt-4 text-sm text-[var(--dim)]" role="status">
        {query.isPending
          ? `Loading ${monthLabel} chart…`
          : query.error
            ? `Couldn't load the chart. ${errMsg(query.error)}`
            : publishedCount === 0
              ? `No daily chart numbers published for ${monthLabel} yet — they will appear here once the administrator publishes them.`
              : `${publishedCount} ${publishedCount === 1 ? "date" : "dates"} with numbers in ${monthLabel}.`}
      </p>

      <div className="mt-3">
        <DailyChartTable
          year={year}
          month={month}
          byDate={byDate}
          todayDate={todayDate}
          highlightDate={highlightDate}
          idPrefix={idPrefix}
        />
      </div>
      <p className="mt-2.5 text-center text-sm text-[var(--dim)]">
        {siteName} daily chart — Date · 11:00 AM · 1:10 PM · 2:10 PM · 5:10 PM · 6:10 PM · 8:10 PM. Leading zeros are kept
        (for example 007, 048, 009). Always verify winning numbers through official publications.
      </p>

      {printOpen && (
        <div
          className="fixed inset-0 z-50 overflow-auto bg-[var(--bg)] p-3 pt-safe pb-safe sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`Printable ${siteName} daily chart for ${monthLabel}`}
        >
          <div className="no-print mx-auto flex w-full max-w-3xl flex-wrap items-center gap-3 pb-4">
            <h3 className="font-display text-xl text-[var(--accent)]">Printable chart</h3>
            <button
              type="button"
              className={`${ghostBtn} ml-auto`}
              onClick={() => setPrintOpen(false)}
              aria-label="Close printable chart view"
            >
              ✕ Close
            </button>
            <p className="w-full text-sm text-[var(--dim)]">
              This view is print-ready: use your browser&apos;s print command (Ctrl+P / Cmd+P, or
              Share → Print on mobile) and only the chart below will print. You can also download
              the chart as a PDF from the chart controls.
            </p>
          </div>
          <div className="print-sheet mx-auto w-full max-w-3xl bg-white p-4 text-black sm:p-6">
            <h3 className="font-display text-center text-2xl text-[var(--accent)]">
              Daily {siteName} Lottery Chart
            </h3>
            <p className="mt-1 text-center font-bold text-[var(--gold-deep)]">{monthLabel}</p>
            <div className="mt-4">
              <DailyChartTable
                year={year}
                month={month}
                byDate={byDate}
                todayDate={todayDate}
                highlightDate={null}
                idPrefix={`${idPrefix}-print`}
              />
            </div>
            <p className="mt-3 text-center text-sm text-[var(--dim)]">
              *** = not published yet. Always verify winning numbers through official
              publications.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- Admin: daily chart management ---------- */
type Draft = { slot1100: string; slot1310: string; slot1410: string; slot1710: string; slot1810: string; slot2010: string; isPublished: boolean };
const emptyDraft = (): Draft => ({ slot1100: "", slot1310: "", slot1410: "", slot1710: "", slot1810: "", slot2010: "", isPublished: true });

export function DailyChartAdmin({
  token, defaultDate, notify, onSaved,
}: {
  token: string; defaultDate: string;
  notify: (msg: string, tone: "ok" | "err") => void; onSaved: () => void;
}) {
  const [ty = 2026, tm = 1] = defaultDate.split("-").map(Number);
  const [year, setYear] = useState(ty);
  const [month, setMonth] = useState(tm);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [syncedKey, setSyncedKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [searchDate, setSearchDate] = useState(defaultDate);
  const [highlightDate, setHighlightDate] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "entry"; iso: string }
    | { kind: "slot"; iso: string; slot: DailySlotKey; label: string }
    | null
  >(null);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["daily-chart-admin", token, year, month],
    queryFn: () => api.listDailyChartAdmin({ token, year, month }),
  });
  const savedByDate = useMemo(
    () => new Map((query.data?.items ?? []).map((r) => [r.entryDate, r])),
    [query.data],
  );
  const monthKey = `${year}-${month}`;
  const dim = daysInMonth(year, month);
  const monthLabel = `${MONTHS[month - 1] ?? ""} ${year}`;

  // Load the month's saved rows into editable drafts once per month view;
  // typing is never overwritten by a background refetch.
  useEffect(() => {
    if (!query.data || syncedKey === monthKey) return;
    const next: Record<string, Draft> = {};
    for (const item of query.data.items) {
      next[item.entryDate] = {
        slot1100: item.slot1100 ?? "",
        slot1310: item.slot1310 ?? "",
        slot1410: item.slot1410 ?? "",
        slot1710: item.slot1710 ?? "",
        slot1810: item.slot1810 ?? "",
        slot2010: item.slot2010 ?? "",
        isPublished: item.isPublished,
      };
    }
    setDrafts(next);
    setSyncedKey(monthKey);
    setError("");
  }, [query.data, monthKey, syncedKey]);

  const draftOf = (iso: string): Draft => drafts[iso] ?? emptyDraft();
  const setDraft = (iso: string, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [iso]: { ...emptyDraft(), ...d[iso], ...patch } }));
  const isDirty = (iso: string): boolean => {
    const saved = savedByDate.get(iso);
    const draft = draftOf(iso);
    if (!saved) return Boolean(draft.slot1100 || draft.slot1310 || draft.slot1410 || draft.slot1710 || draft.slot1810 || draft.slot2010);
    return (
      draft.slot1100 !== (saved.slot1100 ?? "") ||
      draft.slot1310 !== (saved.slot1310 ?? "") ||
      draft.slot1410 !== (saved.slot1410 ?? "") ||
      draft.slot1710 !== (saved.slot1710 ?? "") ||
      draft.slot1810 !== (saved.slot1810 ?? "") ||
      draft.slot2010 !== (saved.slot2010 ?? "") ||
      draft.isPublished !== saved.isPublished
    );
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["daily-chart-admin", token, year, month] });
    void queryClient.invalidateQueries({ queryKey: ["daily-chart"] });
    onSaved();
  };

  const save = useMutation({
    mutationFn: (iso: string) => {
      const draft = draftOf(iso);
      const norm = (v: string) => (v.trim() ? v.trim().padStart(3, "0") : null);
      return api.saveDailyChartEntry({
        token,
        entryDate: iso,
        slot1100: norm(draft.slot1100),
        slot1310: norm(draft.slot1310),
        slot1410: norm(draft.slot1410),
        slot1710: norm(draft.slot1710),
        slot1810: norm(draft.slot1810),
        slot2010: norm(draft.slot2010),
        isPublished: draft.isPublished,
      });
    },
    onSuccess: (data) => {
      const e = data.entry;
      setDrafts((d) => ({
        ...d,
        [e.entryDate]: {
          slot1100: e.slot1100 ?? "",
          slot1310: e.slot1310 ?? "",
          slot1410: e.slot1410 ?? "",
          slot1710: e.slot1710 ?? "",
          slot1810: e.slot1810 ?? "",
          slot2010: e.slot2010 ?? "",
          isPublished: e.isPublished,
        },
      }));
      notify(
        `Daily chart for ${fmtDateShort(e.entryDate)} saved — ${e.isPublished ? "published on the public chart" : "hidden from the public chart"}.`,
        "ok",
      );
      refresh();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const deleteEntry = useMutation({
    mutationFn: (iso: string) => api.deleteDailyChartEntry({ token, entryDate: iso }),
    onSuccess: (_data, iso) => {
      setConfirm(null);
      setDrafts((d) => ({ ...d, [iso]: emptyDraft() }));
      notify(`Daily chart entry for ${fmtDateShort(iso)} deleted.`, "ok");
      refresh();
    },
    onError: (e) => {
      setConfirm(null);
      setError(errMsg(e));
    },
  });

  const deleteSlot = useMutation({
    mutationFn: (args: { iso: string; slot: DailySlotKey }) =>
      api.deleteDailyChartSlot({ token, entryDate: args.iso, slot: args.slot }),
    onSuccess: (data, args) => {
      setConfirm(null);
      const label = DAILY_SLOTS.find((s) => s.key === args.slot)?.label ?? "";
      if (data.entry) {
        const e = data.entry;
        setDrafts((d) => ({
          ...d,
          [e.entryDate]: {
            slot1100: e.slot1100 ?? "",
            slot1310: e.slot1310 ?? "",
            slot1410: e.slot1410 ?? "",
            slot1710: e.slot1710 ?? "",
            slot1810: e.slot1810 ?? "",
            slot2010: e.slot2010 ?? "",
            isPublished: e.isPublished,
          },
        }));
      } else {
        setDrafts((d) => ({ ...d, [args.iso]: emptyDraft() }));
      }
      notify(`${label} number for ${fmtDateShort(args.iso)} deleted.`, "ok");
      refresh();
    },
    onError: (e) => {
      setConfirm(null);
      setError(errMsg(e));
    },
  });

  const saveRow = (iso: string) => {
    setError("");
    const draft = draftOf(iso);
    for (const slot of DAILY_SLOTS) {
      const v = draft[slot.key].trim();
      if (v && !/^\d{1,3}$/.test(v)) {
        setError(`${slot.label} number for ${fmtDateShort(iso)} must be three digits (for example 007).`);
        return;
      }
    }
    if (!draft.slot1100.trim() && !draft.slot1310.trim() && !draft.slot1410.trim() && !draft.slot1710.trim() && !draft.slot1810.trim() && !draft.slot2010.trim()) {
      setError(
        savedByDate.has(iso)
          ? `All numbers are empty for ${fmtDateShort(iso)}. Use Delete to remove this date, or enter a number.`
          : `Enter at least one number for ${fmtDateShort(iso)} before saving.`,
      );
      return;
    }
    save.mutate(iso);
  };

  const stepMonth = (dir: -1 | 1) => {
    const next = new Date(year, month - 1 + dir, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
    setHighlightDate(null);
  };

  const jumpToDate = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(searchDate)) {
      setError("Choose a date to jump to in the daily chart editor.");
      return;
    }
    const [y = ty, m = tm] = searchDate.split("-").map(Number);
    setYear(y);
    setMonth(m);
    setHighlightDate(searchDate);
    setError("");
    window.setTimeout(() => {
      document
        .getElementById(`daily-chart-admin-row-${searchDate}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 400);
  };

  const years = Array.from({ length: 9 }, (_, i) => ty + 2 - i);
  if (!years.includes(year)) years.push(year);

  return (
    <div className="mt-4">
      <h3 className="font-display text-2xl text-[var(--text)]">Daily Chart Numbers</h3>
      <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">
        Add, edit, or delete the 3-digit numbers for <strong>11:00 AM</strong>, <strong>1:10 PM</strong>, <strong>2:10 PM</strong>, <strong>5:10 PM</strong>, <strong>6:10 PM</strong>, and <strong>8:10 PM</strong> by date. Leading zeros are kept
        (type 7 and it is saved as 007). Publish a row to show it on the public daily chart, or
        keep it hidden while you prepare it. Use the month and year selectors to manage monthly
        and yearly charts, including previous months.
      </p>

      <div className="mt-5 flex flex-wrap items-end gap-3">
        <button type="button" className={ghostBtn} onClick={() => stepMonth(-1)} aria-label="Previous month in daily chart editor">
          ← Previous month
        </button>
        <div>
          <label className={labelCls} htmlFor="daily-chart-admin-month">Month</label>
          <select
            id="daily-chart-admin-month"
            aria-label="Daily chart editor month"
            className={`${inputCls} w-auto font-bold text-[var(--accent)]`}
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="daily-chart-admin-year">Year</label>
          <select
            id="daily-chart-admin-year"
            aria-label="Daily chart editor year"
            className={`${inputCls} w-auto font-bold text-[var(--accent)]`}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <button type="button" className={ghostBtn} onClick={() => stepMonth(1)} aria-label="Next month in daily chart editor">
          Next month →
        </button>
      </div>

      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={jumpToDate}>
        <div>
          <label className={labelCls} htmlFor="daily-chart-admin-search">Update by date</label>
          <input
            id="daily-chart-admin-search"
            type="date"
            aria-label="Jump to a date in the daily chart editor"
            className={`${inputCls} w-auto`}
            value={searchDate}
            onChange={(e) => setSearchDate(e.target.value)}
          />
        </div>
        <button type="submit" className={primaryBtn} aria-label="Go to date in daily chart editor">
          Go to date
        </button>
        <p className="text-sm text-[var(--dim)]">
          {monthLabel}: {savedByDate.size} {savedByDate.size === 1 ? "date" : "dates"} entered
          {query.isPending ? " · loading…" : ""}
        </p>
      </form>

      {error && (
        <p className="mt-4 rounded-lg border border-[var(--danger)] bg-[var(--surface-alt)] px-4 py-3 text-sm font-semibold text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
      {query.error && (
        <p className="mt-4 text-sm font-semibold text-[var(--danger)]">
          Couldn&apos;t load the daily chart. {errMsg(query.error)}
        </p>
      )}

      <div className="mt-5 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full min-w-[760px] border-collapse">
          <caption className="border-b-2 border-[var(--gold)] bg-[var(--surface-alt)] px-3 py-2.5 text-center text-sm font-bold tracking-[0.18em] text-[var(--accent)] uppercase">
            {monthLabel} — Daily Chart Editor
          </caption>
          <thead>
            <tr>
              <th scope="col" className="bg-[var(--maroon)] px-3 py-3 text-left text-sm font-bold text-[var(--offwhite)]">Date</th>
              {DAILY_SLOTS.map((slot) => (
                <th
                  key={slot.key}
                  scope="col"
                  className="border-l border-[var(--border)] bg-[color-mix(in_srgb,var(--gold)_20%,var(--surface))] px-3 py-3 text-sm font-bold whitespace-nowrap text-[var(--danger)]"
                >
                  {slot.label}
                </th>
              ))}
              <th scope="col" className="border-l border-[var(--border)] bg-[color-mix(in_srgb,var(--gold)_20%,var(--surface))] px-3 py-3 text-sm font-bold text-[var(--danger)]">
                Status
              </th>
              <th scope="col" className="border-l border-[var(--border)] bg-[color-mix(in_srgb,var(--gold)_20%,var(--surface))] px-3 py-3 text-sm font-bold text-[var(--danger)]">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
              const iso = isoOf(year, month, day);
              const valid = day <= dim;
              const saved = savedByDate.get(iso);
              const draft = draftOf(iso);
              const dirty = valid && isDirty(iso);
              const isToday = iso === defaultDate;
              return (
                <tr
                  key={day}
                  id={`daily-chart-admin-row-${iso}`}
                  className={`${
                    highlightDate === iso
                      ? "bg-[color-mix(in_srgb,var(--gold)_30%,var(--surface))]"
                      : isToday
                        ? "bg-[color-mix(in_srgb,var(--gold)_18%,var(--surface))]"
                        : day % 2 === 0
                          ? "bg-[color-mix(in_srgb,var(--surface-alt)_55%,var(--surface))]"
                          : "bg-[var(--surface)]"
                  } ${valid ? "" : "opacity-45"}`}
                >
                  <th scope="row" className="border-t border-[var(--border)] px-3 py-2 text-left whitespace-nowrap">
                    <span className="font-bold text-[var(--text)]">{day}</span>{" "}
                    <span className="text-xs font-semibold text-[var(--dim)]">
                      {valid ? `${weekdayShort(iso)} ${MONTHS[month - 1]?.slice(0, 3)}` : "not in month"}
                      {isToday && <span className="font-bold text-[var(--danger)] uppercase"> · Today</span>}
                    </span>
                    {dirty && <span className="ml-1.5 text-xs font-bold text-[var(--gold-deep)]">● unsaved</span>}
                    {saved?.isSample && (
                      <span className="ml-1.5 inline-block rounded-full bg-[var(--gold)] px-1.5 py-px align-middle text-[10px] font-extrabold tracking-wide text-[#3d2c05] uppercase">
                        Dummy
                      </span>
                    )}
                  </th>
                  {DAILY_SLOTS.map((slot) => (
                    <td key={slot.key} className="border-t border-l border-[var(--border)] px-2 py-2">
                      <span className="flex items-center justify-center gap-1">
                        <input
                          aria-label={`${slot.label} number for ${fmtDateShort(iso)}`}
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={3}
                          placeholder="***"
                          disabled={!valid}
                          className="font-numbers w-[4.5rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-center text-lg font-bold tracking-[0.2em] text-[var(--accent)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] disabled:opacity-50"
                          value={draft[slot.key]}
                          onChange={(e) =>
                            setDraft(iso, { [slot.key]: e.target.value.replace(/\D/g, "").slice(0, 3) })
                          }
                          onBlur={() => {
                            const v = draft[slot.key].trim();
                            if (v && v.length < 3) setDraft(iso, { [slot.key]: v.padStart(3, "0") });
                          }}
                        />
                        {saved?.[slot.key] && (
                          <button
                            type="button"
                            className="min-h-0 px-1 font-bold text-[var(--danger)]"
                            aria-label={`Delete ${slot.label} number for ${fmtDateShort(iso)}`}
                            title={`Delete the saved ${slot.label} number`}
                            onClick={() => setConfirm({ kind: "slot", iso, slot: slot.key, label: slot.label })}
                          >
                            ✕
                          </button>
                        )}
                      </span>
                    </td>
                  ))}
                  <td className="border-t border-l border-[var(--border)] px-3 py-2 whitespace-nowrap">
                    {valid ? (
                      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--text)]">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-[#660f1e]"
                          checked={draft.isPublished}
                          onChange={(e) => setDraft(iso, { isPublished: e.target.checked })}
                          aria-label={`Publish daily chart row for ${fmtDateShort(iso)}`}
                        />
                        {saved ? (saved.isPublished ? "Published" : "Hidden") : "Not entered"}
                      </label>
                    ) : (
                      <span className="text-sm text-[var(--dim)]">—</span>
                    )}
                  </td>
                  <td className="border-t border-l border-[var(--border)] px-3 py-2 whitespace-nowrap">
                    {valid && (
                      <span className="flex gap-2">
                        <button
                          type="button"
                          className={smallBtn}
                          disabled={save.isPending || !dirty}
                          onClick={() => saveRow(iso)}
                          aria-label={`Save daily chart numbers for ${fmtDateShort(iso)}`}
                        >
                          {save.isPending && save.variables === iso ? "Saving…" : saved ? "Update" : "Add"}
                        </button>
                        {saved && (
                          <button
                            type="button"
                            className={`${smallBtn} text-[var(--danger)]`}
                            disabled={deleteEntry.isPending}
                            onClick={() => setConfirm({ kind: "entry", iso })}
                            aria-label={`Delete daily chart entry for ${fmtDateShort(iso)}`}
                          >
                            Delete
                          </button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2.5 text-sm text-[var(--dim)]">
        Clear a number and press Update to remove just that timing, use ✕ to delete a saved timing
        immediately, or Delete to remove the whole date. Hidden rows never appear on the public
        chart — visitors see *** for unpublished timings.
      </p>

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Confirm daily chart deletion">
          <div className="w-full max-w-md rounded-xl border-2 border-[var(--gold)] bg-[var(--surface)] p-6 shadow-2xl">
            <h4 className="font-display text-xl text-[var(--text)]">
              {confirm.kind === "entry" ? "Delete this date's numbers?" : `Delete the ${confirm.label} number?`}
            </h4>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {confirm.kind === "entry"
                ? `All daily chart numbers for ${fmtDateShort(confirm.iso)} will be permanently deleted. The public chart will show *** for that date.`
                : `The saved ${confirm.label} number for ${fmtDateShort(confirm.iso)} will be deleted. The other timings for that date stay as they are.`}
            </p>
            <div className="mt-6 flex gap-3">
              <button type="button" onClick={() => setConfirm(null)} className="flex-1 rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold text-[var(--text)]">
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteEntry.isPending || deleteSlot.isPending}
                onClick={() => {
                  if (confirm.kind === "entry") deleteEntry.mutate(confirm.iso);
                  else deleteSlot.mutate({ iso: confirm.iso, slot: confirm.slot });
                }}
                className="brand-gradient flex-1 rounded-xl px-4 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-60"
              >
                {deleteEntry.isPending || deleteSlot.isPending ? "Deleting…" : "Yes, delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
