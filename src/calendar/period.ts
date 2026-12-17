/**
 * Périodes affichées par les vues calendrier (jour, semaine) et calculs de
 * totaux. Tout est en heure locale ; une semaine commence le lundi.
 */
import type { Activity, EntryWithActivity } from "../api";
import { clippedDuration } from "../format";

export type ViewMode = "day" | "week";

export interface Period {
  start: Date;
  /** Exclue. */
  end: Date;
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Lundi de la semaine contenant `d`. */
export function startOfWeek(d: Date): Date {
  const day = startOfDay(d);
  const offset = (day.getDay() + 6) % 7; // lundi = 0 … dimanche = 6
  return addDays(day, -offset);
}

export function periodOf(mode: ViewMode, anchor: Date): Period {
  const start = mode === "day" ? startOfDay(anchor) : startOfWeek(anchor);
  return { start, end: addDays(start, mode === "day" ? 1 : 7) };
}

/** Date décalée d'une période vers le passé (`-1`) ou le futur (`+1`). */
export function shiftAnchor(mode: ViewMode, anchor: Date, delta: number): Date {
  return addDays(anchor, delta * (mode === "day" ? 1 : 7));
}

/** Jours (à minuit) de la période. */
export function daysOf({ start, end }: Period): Date[] {
  const days: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Clé `AAAA-MM-JJ` d'un jour local. */
export function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Jour local à partir d'une clé `AAAA-MM-JJ` (valeur d'un `<input type="date">`). */
export function parseDayKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Numéro de semaine ISO 8601. */
export function isoWeek(d: Date): number {
  const thursday = addDays(startOfWeek(d), 3);
  const firstThursday = addDays(startOfWeek(new Date(thursday.getFullYear(), 0, 4)), 3);
  return 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

const fmt = (d: Date, options: Intl.DateTimeFormatOptions) =>
  d.toLocaleDateString("fr-FR", options);

/** « jeudi 17 décembre 2026 » ou « Semaine 51 · du 14 au 20 décembre 2026 ». */
export function periodTitle(mode: ViewMode, period: Period): string {
  const { start } = period;
  if (mode === "day") {
    return fmt(start, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  const last = addDays(period.end, -1);
  const sameYear = start.getFullYear() === last.getFullYear();
  const sameMonth = sameYear && start.getMonth() === last.getMonth();
  const from = sameMonth
    ? fmt(start, { day: "numeric" })
    : fmt(
        start,
        sameYear
          ? { day: "numeric", month: "long" }
          : { day: "numeric", month: "long", year: "numeric" },
      );
  const to = fmt(last, { day: "numeric", month: "long", year: "numeric" });
  return `Semaine ${isoWeek(start)} · du ${from} au ${to}`;
}

/** Durée de chaque jour de la période (créneaux coupés à minuit), par clé de jour. */
export function totalsByDay(
  entries: EntryWithActivity[],
  period: Period,
  now: number,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const day of daysOf(period)) {
    const from = day.toISOString();
    const to = addDays(day, 1).toISOString();
    let sum = 0;
    for (const { entry } of entries) {
      sum += clippedDuration(entry.startedAt, entry.endedAt, now, from, to);
    }
    totals.set(dayKey(day), sum);
  }
  return totals;
}

export interface ActivityTotal {
  activity: Activity;
  ms: number;
}

/** Temps par activité sur la période, du plus long au plus court. */
export function breakdownByActivity(
  entries: EntryWithActivity[],
  period: Period,
  now: number,
): ActivityTotal[] {
  const from = period.start.toISOString();
  const to = period.end.toISOString();
  const byId = new Map<number, ActivityTotal>();
  for (const { entry, activity } of entries) {
    const ms = clippedDuration(entry.startedAt, entry.endedAt, now, from, to);
    if (ms <= 0) continue;
    const total = byId.get(activity.id) ?? { activity, ms: 0 };
    total.ms += ms;
    byId.set(activity.id, total);
  }
  return [...byId.values()].sort(
    (a, b) => b.ms - a.ms || a.activity.name.localeCompare(b.activity.name, "fr"),
  );
}

/**
 * Plage horaire affichée : 7 h – 20 h par défaut, élargie à l'heure pleine
 * pour montrer les créneaux plus matinaux ou plus tardifs.
 */
export function visibleHours(
  entries: EntryWithActivity[],
  period: Period,
  now: number,
): { min: number; max: number } {
  let min = 7;
  let max = 20;
  for (const day of daysOf(period)) {
    const dayStart = day.getTime();
    const dayEnd = addDays(day, 1).getTime();
    for (const { entry } of entries) {
      const s = Math.max(Date.parse(entry.startedAt), dayStart);
      const e = Math.min(entry.endedAt ? Date.parse(entry.endedAt) : now, dayEnd);
      if (e <= s) continue;
      min = Math.min(min, new Date(s).getHours());
      max = Math.max(max, e >= dayEnd ? 24 : Math.ceil((e - dayStart) / 3_600_000));
    }
  }
  return { min, max };
}

/**
 * Heure à faire défiler à l'ouverture : début de journée (premier créneau
 * commencé à partir de 6 h), 8 h par défaut. Les créneaux de nuit restent
 * visibles en remontant.
 */
export function scrollHour(entries: EntryWithActivity[], period: Period): number {
  let first = Infinity;
  for (const { entry } of entries) {
    const start = new Date(entry.startedAt);
    if (start < period.start || start >= period.end) continue;
    const hour = start.getHours();
    if (hour >= 6) first = Math.min(first, hour);
  }
  return Number.isFinite(first) ? Math.min(first, 8) : 8;
}

/** `"07:00:00"` pour FullCalendar. */
export const hourToTime = (h: number) => `${String(h).padStart(2, "0")}:00:00`;
