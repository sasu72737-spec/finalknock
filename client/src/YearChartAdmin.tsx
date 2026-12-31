import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "./shims";
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
const TIMING_LABELS = ["11:00 AM", "1:10 PM", "2:10 PM", "5:10 PM", "6:10 PM", "8:10 PM"];

/* Admin → Year Charts: full control of both DATE × JAN–DEC year charts
   (Kerala Lottery and Nalla Neram). Add / edit / delete / publish / hide
   per date, bulk-edit a whole month and save once, and hide or delete
   the dummy numbers. Editing a dummy number turns it into real
   data; untouched dummy rows stay dummy on a bulk save. */

type ChartKey = "kerala" | "nalla_neram";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const labelCls = "mb-1.5 block text-sm font-semibold text-[var(--text)]";
const primaryBtn = "brand-gradient rounded-lg px-5 py-2.5 font-bold disabled:opacity-60";
const ghostBtn =
  "rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-2 font-bold text-[var(--accent)] disabled:opacity-60";
const smallBtn =
  "rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-bold text-[var(--accent)] disabled:opacity-60";

function DummyBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-[#3d2c05] uppercase">
      Dummy
    </span>
  );
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}

export function YearChartAdmin({
  token, siteName, defaultDate, notify, onSaved, chartOnly,
}: {
  token: string;
  siteName: string;
  defaultDate: string;
  notify: (msg: string, tone: "ok" | "err") => void;
  onSaved: () => void;
  chartOnly?: ChartKey;
}) {
  const queryClient = useQueryClient();
  const [chart, setChart] = useState<ChartKey>(chartOnly ?? "kerala");
  const [year, setYear] = useState(Number(defaultDate.slice(0, 4)) || new Date().getFullYear());
  const [month, setMonth] = useState(Number(defaultDate.slice(5, 7)) || 1);
  /* Local edits keyed by ISO date; untouched dates read from the server,
     so a refresh never discards what the admin has typed. */
  const [edits, setEdits] = useState<Record<string, { number: string; timings: string[]; isPublished: boolean }>>({});
  const [rowError, setRowError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmDeleteSamples, setConfirmDeleteSamples] = useState(false);

  const chartLabel = chart === "kerala" ? "Kerala Lottery" : siteName;
  const list = useQuery({
    queryKey: ["year-chart-admin", token, chart, year, month],
    queryFn: () => api.listYearChartAdmin({ token, chart, year, month }),
  });
  const serverByDate = useMemo(
    () => new Map((list.data?.items ?? []).map((r) => [r.entryDate, r])),
    [list.data],
  );
  const daysInMonth = new Date(year, month, 0).getDate();
  const dates = Array.from({ length: daysInMonth }, (_, i) =>
    `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`,
  );
  const valueFor = (iso: string) =>
    edits[iso] ?? {
      number: serverByDate.get(iso)?.number ?? "",
      timings: TIMING_LABELS.map((_, i) => serverByDate.get(iso)?.timings[i]?.number ?? ""),
      isPublished: serverByDate.get(iso)?.isPublished ?? true,
    };
  const dirtyCount = dates.filter((iso) => {
    const e = edits[iso];
    if (!e) return false;
    const s = serverByDate.get(iso);
    const serverTimings = TIMING_LABELS.map((_, i) => s?.timings[i]?.number ?? "");
    return e.number !== (s?.number ?? "") || e.timings.some((n, i) => n !== serverTimings[i]) || e.isPublished !== (s?.isPublished ?? true);
  }).length;
  const sampleCount = (list.data?.items ?? []).filter((r) => r.isSample).length;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["year-chart-admin"] });
    void queryClient.invalidateQueries({ queryKey: ["year-charts"] });
    onSaved();
  };
  const clearEdits = (isos: string[]) =>
    setEdits((prev) => {
      const next = { ...prev };
      for (const iso of isos) delete next[iso];
      return next;
    });

  const saveRow = useMutation({
    mutationFn: (iso: string) => {
      const v = valueFor(iso);
      return api.saveYearChartEntry({ token, chart, entryDate: iso, number: v.number.trim(), timings: chart === "nalla_neram" ? v.timings.map((n) => n.trim()) : null, isPublished: v.isPublished });
    },
    onSuccess: (data) => {
      clearEdits([data.entry.entryDate]);
      setRowError("");
      notify(`${chartLabel} year chart ${data.entry.entryDate} saved (${data.entry.number}) — ${data.entry.isPublished ? "published" : "hidden"}.`, "ok");
      refresh();
    },
    onError: (e) => {
      setRowError(errMsg(e));
      notify(errMsg(e), "err");
    },
  });
  const deleteRow = useMutation({
    mutationFn: (iso: string) => api.deleteYearChartEntry({ token, chart, entryDate: iso }),
    onSuccess: (_data, iso) => {
      setConfirmDelete(null);
      clearEdits([iso]);
      notify(`${chartLabel} year chart number for ${iso} deleted.`, "ok");
      refresh();
    },
    onError: (e) => {
      setConfirmDelete(null);
      notify(errMsg(e), "err");
    },
  });
  const bulkSave = useMutation({
    mutationFn: () =>
      api.saveYearChartMonth({
        token,
        chart,
        entries: dates.map((iso) => {
          const v = valueFor(iso);
          return { entryDate: iso, number: v.number.trim(), timings: chart === "nalla_neram" ? v.timings.map((n) => n.trim()) : null, isPublished: v.isPublished };
        }),
      }),
    onSuccess: (data) => {
      clearEdits(dates);
      setRowError("");
      notify(
        `${chartLabel} year chart ${MONTHS[month - 1]} ${year} saved (${data.saved} numbers saved${data.deleted ? `, ${data.deleted} deleted` : ""}). Untouched dummy numbers stay marked Dummy in Admin.`,
        "ok",
      );
      refresh();
    },
    onError: (e) => {
      setRowError(errMsg(e));
      notify(errMsg(e), "err");
    },
  });
  const sampleVisibility = useMutation({
    mutationFn: (visible: boolean) => api.setYearChartSampleVisibility({ token, visible }),
    onSuccess: (data, visible) => {
      notify(
        visible
          ? `Year-chart dummy numbers are visible again (${data.updated} entries, marked Dummy in Admin only).`
          : `Year-chart dummy numbers hidden (${data.updated} entries). Real numbers stay visible.`,
        "ok",
      );
      refresh();
    },
    onError: (e) => notify(errMsg(e), "err"),
  });
  const deleteSamples = useMutation({
    mutationFn: () => api.deleteYearChartSamples({ token }),
    onSuccess: (data) => {
      setConfirmDeleteSamples(false);
      notify(`Year-chart dummy numbers deleted (${data.deleted} entries). Real numbers were not touched.`, "ok");
      refresh();
    },
    onError: (e) => {
      setConfirmDeleteSamples(false);
      notify(errMsg(e), "err");
    },
  });

  const validateRow = (iso: string): boolean => {
    const v = valueFor(iso);
    if (chart === "nalla_neram") {
      if (!v.timings.some((n) => /^\d{6}$/.test(n.trim())) || v.timings.some((n) => n.trim() !== "" && !/^\d{6}$/.test(n.trim()))) {
        setRowError(`Enter the six timing numbers for ${iso} (exactly 6 digits each, blank = not published), or use Delete to remove the date.`);
        return false;
      }
      setRowError("");
      return true;
    }
    const n = v.number.trim();
    if (!/^\d{6}$/.test(n)) {
      setRowError(`Enter exactly 6 digits for ${iso} (leading zeros are kept), or use Delete to remove the number.`);
      return false;
    }
    setRowError("");
    return true;
  };
  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };
  const currentYear = Number(defaultDate.slice(0, 4)) || new Date().getFullYear();
  const yearOptions = Array.from({ length: 7 }, (_, i) => currentYear + 1 - i);

  return (
    <div className="mt-4">
      <h3 className="font-display text-2xl text-[var(--text)]">
        {chartOnly === "nalla_neram" ? `${siteName} Daily Chart Results` : "Year Charts & Past Results"}
      </h3>
      <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">
        {chartOnly === "nalla_neram"
          ? `These six-digit timing values are shared with the ${siteName} daily chart and Result Chart & Guides, so editing them here updates both charts. Add, edit, delete, publish or hide numbers by date, or bulk-edit a whole month below. Numbers marked Dummy here are dummy data only and carry no label on the public site.`
          : `Control the Kerala Lottery and ${siteName} numbers behind both the DATE × JAN–DEC year charts in Result Chart & Guides and the Past Results sections — editing a number here updates both. Add, edit, delete, publish or hide the six-digit number for any date, or bulk-edit a whole month below and save once. Numbers marked Dummy here are dummy data only and carry no label on the public site; editing one turns it into real data.`}
      </p>

      {!chartOnly && (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Choose year chart">
          {(
            [
              ["kerala", "Kerala Lottery Year Chart"],
              ["nalla_neram", `${siteName} Year Chart`],
            ] as Array<[ChartKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={chart === key}
              onClick={() => setChart(key)}
              className={`min-h-11 rounded-full px-4 py-2 text-sm font-bold ${
                chart === key
                  ? "brand-gradient text-[var(--on-accent)]"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label className={labelCls} htmlFor="yc-month">Month</label>
          <select
            id="yc-month"
            className={inputCls}
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="yc-year">Year</label>
          <select
            id="yc-year"
            className={inputCls}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {(yearOptions.includes(year) ? yearOptions : [year, ...yearOptions]).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <button type="button" className={ghostBtn} onClick={() => shiftMonth(-1)} aria-label="Previous month">
          ← Prev month
        </button>
        <button type="button" className={ghostBtn} onClick={() => shiftMonth(1)} aria-label="Next month">
          Next month →
        </button>
        <button
          type="button"
          className={`${primaryBtn} ml-auto`}
          disabled={bulkSave.isPending || list.isPending}
          onClick={() => {
            const bad = dates.find((iso) => {
              const v = valueFor(iso);
              return chart === "nalla_neram"
                ? v.timings.some((n) => n.trim() !== "" && !/^\d{6}$/.test(n.trim()))
                : v.number.trim() !== "" && !/^\d{6}$/.test(v.number.trim());
            });
            if (bad) {
              setRowError(`Enter exactly 6 digits for ${bad} (leading zeros are kept), or clear it to delete that date.`);
              return;
            }
            setRowError("");
            bulkSave.mutate();
          }}
          aria-label={`Save the whole ${MONTHS[month - 1]} ${year} month for the ${chartLabel} year chart`}
        >
          {bulkSave.isPending ? "Saving month…" : `Save whole month${dirtyCount ? ` (${dirtyCount} changed)` : ""}`}
        </button>
      </div>

      {rowError && (
        <p className="mt-3 rounded-lg border border-[var(--danger)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-semibold text-[var(--danger)]" role="alert">
          {rowError}
        </p>
      )}
      {list.isPending && <p className="py-10 text-center text-[var(--dim)]">Loading {MONTHS[month - 1]} {year}…</p>}
      {list.error && <p className="py-10 text-center text-[var(--danger)]">Couldn&apos;t load the month. {errMsg(list.error)}</p>}

      {!list.isPending && !list.error && (
        <div className="mt-4 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] bg-[var(--surface-alt)] px-4 py-3 text-sm font-bold text-[var(--accent)]">
            {chartLabel} — {MONTHS[month - 1]} {year}
            {sampleCount > 0 && (
              <span className="ml-2 font-semibold text-[#5c430a]">
                ({sampleCount} dummy numbers this month)
              </span>
            )}
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {dates.map((iso) => {
              const server = serverByDate.get(iso);
              const v = valueFor(iso);
              const weekday = new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
              return (
                <li key={iso} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                  <span className="font-numbers w-28 shrink-0 text-sm font-bold text-[var(--text)]">
                    {iso.slice(8)} {MONTHS[month - 1]?.slice(0, 3)} · {weekday}
                  </span>
                  {chart === "nalla_neram" ? (
                    <span className="flex flex-wrap gap-1.5">
                      {TIMING_LABELS.map((label, ti) => (
                        <label key={label} className="flex flex-col items-center gap-0.5">
                          <span className="text-[11px] font-bold text-[var(--dim)]">{label}</span>
                          <input
                            aria-label={`${chartLabel} ${label} year chart number for ${iso}`}
                            className="font-numbers w-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-center font-bold tracking-widest text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                            inputMode="numeric"
                            placeholder="******"
                            value={v.timings[ti] ?? ""}
                            onChange={(e) =>
                              setEdits((prev) => {
                                const timings = [...v.timings];
                                timings[ti] = e.target.value.replace(/[^\d]/g, "").slice(0, 6);
                                return { ...prev, [iso]: { number: timings[0] ?? "", timings, isPublished: v.isPublished } };
                              })
                            }
                          />
                        </label>
                      ))}
                    </span>
                  ) : (
                  <input
                    {...FIELDS.saveYearChartEntry.number}
                    aria-label={`${chartLabel} year chart number for ${iso}`}
                    className="font-numbers w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-center font-bold tracking-widest text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                    inputMode="numeric"
                    placeholder="******"
                    value={v.number}
                    onChange={(e) =>
                      setEdits((prev) => ({
                        ...prev,
                        [iso]: { number: e.target.value.replace(/[^\d]/g, "").slice(0, 6), timings: v.timings, isPublished: v.isPublished },
                      }))
                    }
                  />
                  )}
                  {server?.isSample && <DummyBadge />}
                  {server && !server.isPublished && (
                    <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--dim)]">Hidden</span>
                  )}
                  <label className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-[#660f1e]"
                      checked={v.isPublished}
                      aria-label={`Publish ${chartLabel} year chart number for ${iso}`}
                      onChange={(e) =>
                        setEdits((prev) => ({ ...prev, [iso]: { number: v.number, timings: v.timings, isPublished: e.target.checked } }))
                      }
                    />
                    Published
                  </label>
                  <span className="ml-auto flex gap-2">
                    <button
                      type="button"
                      className={smallBtn}
                      disabled={saveRow.isPending}
                      aria-label={`Save ${chartLabel} year chart number for ${iso}`}
                      onClick={() => {
                        if (validateRow(iso)) saveRow.mutate(iso);
                      }}
                    >
                      Save
                    </button>
                    {server && confirmDelete !== iso && (
                      <button
                        type="button"
                        className={`${smallBtn} text-[var(--danger)]`}
                        aria-label={`Delete ${chartLabel} year chart number for ${iso}`}
                        onClick={() => setConfirmDelete(iso)}
                      >
                        Delete
                      </button>
                    )}
                    {server && confirmDelete === iso && (
                      <>
                        <button
                          type="button"
                          className={`${smallBtn} border-[var(--danger)] font-extrabold text-[var(--danger)]`}
                          disabled={deleteRow.isPending}
                          aria-label={`Confirm delete ${chartLabel} year chart number for ${iso}`}
                          onClick={() => deleteRow.mutate(iso)}
                        >
                          Confirm delete
                        </button>
                        <button type="button" className={smallBtn} onClick={() => setConfirmDelete(null)}>
                          Cancel
                        </button>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] bg-[var(--surface-alt)] px-4 py-3">
            <p className="text-sm text-[var(--dim)]">
              Blank number + Save whole month deletes that date. Untouched dummy numbers stay
              marked Dummy in Admin.
            </p>
            <button
              type="button"
              className={`${primaryBtn} ml-auto`}
              disabled={bulkSave.isPending}
              onClick={() => bulkSave.mutate()}
              aria-label={`Save the whole ${MONTHS[month - 1]} ${year} month for the ${chartLabel} year chart`}
            >
              {bulkSave.isPending ? "Saving month…" : "Save whole month"}
            </button>
          </div>
        </div>
      )}

      <div className="mt-6 rounded-xl border-2 border-dashed border-[var(--gold-deep)] bg-[color-mix(in_srgb,var(--gold)_10%,var(--surface))] p-6">
        <h4 className="font-display flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xl text-[var(--text)]">
          Year-chart dummy numbers <DummyBadge />
        </h4>
        <p className="mt-2 text-sm text-[var(--dim)]">
          Hide, show, or delete every dummy number in both year charts (Kerala Lottery and{" "}
          {siteName}) in one click. Real numbers you have saved are never touched, and deleted
          dummies do not come back on their own — use Load dummy data on the Dashboard to bring
          fresh dummy data back.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={ghostBtn}
            disabled={sampleVisibility.isPending}
            onClick={() => sampleVisibility.mutate(false)}
            aria-label="Hide year-chart dummy numbers from the site"
          >
            Hide year-chart dummy
          </button>
          <button
            type="button"
            className={ghostBtn}
            disabled={sampleVisibility.isPending}
            onClick={() => sampleVisibility.mutate(true)}
            aria-label="Show year-chart dummy numbers on the site"
          >
            Show year-chart dummy
          </button>
          {!confirmDeleteSamples ? (
            <button
              type="button"
              className={`${ghostBtn} text-[var(--danger)]`}
              onClick={() => setConfirmDeleteSamples(true)}
              aria-label="Delete year-chart dummy numbers"
            >
              Delete year-chart dummy
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`${ghostBtn} border-[var(--danger)] font-extrabold text-[var(--danger)]`}
                disabled={deleteSamples.isPending}
                onClick={() => deleteSamples.mutate()}
                aria-label="Confirm delete year-chart dummy numbers"
              >
                {deleteSamples.isPending ? "Deleting…" : "Confirm delete dummy"}
              </button>
              <button type="button" className={ghostBtn} onClick={() => setConfirmDeleteSamples(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
