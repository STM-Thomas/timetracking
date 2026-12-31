/**
 * Lignes du tableau : créneaux d'une période, coupés à minuit comme dans le
 * calendrier, puis filtrés, triés et regroupés. Tout est en heure locale.
 */
import type { Activity, EntryWithActivity } from "../api";
import {
  addDays,
  dayKey,
  parseDayKey,
  startOfDay,
  startOfWeek,
  type Period,
} from "../calendar/period";
import { fold } from "../names";

// ---------------------------------------------------------------- périodes

export type RangePreset = "today" | "thisWeek" | "lastWeek" | "thisMonth" | "lastMonth" | "custom";

export const PRESETS: { id: RangePreset; label: string }[] = [
  { id: "thisWeek", label: "Cette semaine" },
  { id: "lastWeek", label: "Semaine dernière" },
  { id: "thisMonth", label: "Ce mois" },
  { id: "lastMonth", label: "Mois dernier" },
  { id: "custom", label: "Personnalisée" },
];

/** Période choisie : prédéfinie, ou du jour `from` au jour `to` inclus (`AAAA-MM-JJ`). */
export interface RangeChoice {
  preset: RangePreset;
  from: string;
  to: string;
}

export function presetPeriod(preset: Exclude<RangePreset, "custom">, today: Date): Period {
  const monday = startOfWeek(today);
  const first = new Date(today.getFullYear(), today.getMonth(), 1);
  switch (preset) {
    case "today": {
      const day = startOfDay(today);
      return { start: day, end: addDays(day, 1) };
    }
    case "thisWeek":
      return { start: monday, end: addDays(monday, 7) };
    case "lastWeek":
      return { start: addDays(monday, -7), end: monday };
    case "thisMonth":
      return { start: first, end: new Date(first.getFullYear(), first.getMonth() + 1, 1) };
    case "lastMonth":
      return { start: new Date(first.getFullYear(), first.getMonth() - 1, 1), end: first };
  }
}

/** Période d'un choix ; `null` si les dates personnalisées sont invalides. */
export function periodOfChoice(choice: RangeChoice, today: Date): Period | null {
  if (choice.preset !== "custom") return presetPeriod(choice.preset, today);
  const from = parseDayKey(choice.from);
  const to = parseDayKey(choice.to);
  if (!from || !to || to < from) return null;
  return { start: from, end: addDays(to, 1) };
}

/** Bornes affichables (jours inclus) d'une période. */
export function periodBounds(period: Period): { from: string; to: string } {
  return { from: dayKey(period.start), to: dayKey(addDays(period.end, -1)) };
}

/** `du lundi 14 décembre au dimanche 20 décembre 2026`. */
export function periodLabel(period: Period): string {
  const last = addDays(period.end, -1);
  const fmt = (d: Date, year: boolean) =>
    d.toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: year ? "numeric" : undefined,
    });
  if (dayKey(last) === dayKey(period.start)) return fmt(last, true);
  const sameYear = last.getFullYear() === period.start.getFullYear();
  return `du ${fmt(period.start, !sameYear)} au ${fmt(last, true)}`;
}

// ------------------------------------------------------------------ lignes

/** Partie d'un créneau comprise dans une journée. */
export interface Row {
  /** Unique : créneau et jour. */
  key: string;
  item: EntryWithActivity;
  /** Jour (à minuit). */
  day: Date;
  start: number;
  /** Fin de la partie ; maintenant pour le créneau en cours. */
  end: number;
  /** La partie se termine « en cours ». */
  running: boolean;
  /** Le créneau commence la veille. */
  fromPreviousDay: boolean;
  /** Le créneau continue le lendemain : fin affichée « 24:00 ». */
  toNextDay: boolean;
  duration: number;
}

/**
 * Lignes des créneaux sur la période : un créneau qui passe minuit donne une
 * ligne par jour, et seule la partie dans la période compte.
 */
export function buildRows(entries: EntryWithActivity[], period: Period, now: number): Row[] {
  const rows: Row[] = [];
  const periodStart = period.start.getTime();
  const periodEnd = period.end.getTime();
  for (const item of entries) {
    const begin = Math.max(Date.parse(item.entry.startedAt), periodStart);
    const finish = Math.min(
      item.entry.endedAt ? Date.parse(item.entry.endedAt) : Math.max(now, begin),
      periodEnd,
    );
    for (let day = startOfDay(new Date(begin)); day.getTime() < finish; day = addDays(day, 1)) {
      const next = addDays(day, 1).getTime();
      const start = Math.max(begin, day.getTime());
      const end = Math.min(finish, next);
      if (end <= start && item.entry.endedAt) continue;
      const toNextDay = end === next;
      rows.push({
        key: `${item.entry.id}:${dayKey(day)}`,
        item,
        day,
        start,
        end,
        running: item.entry.endedAt === null && !toNextDay && end >= Math.min(now, periodEnd),
        fromPreviousDay: start === day.getTime() && Date.parse(item.entry.startedAt) < start,
        toNextDay,
        duration: Math.max(0, end - start),
      });
    }
  }
  return rows;
}

/** Tous les mots du filtre se retrouvent dans l'activité, sa description ou la note. */
export function matchesQuery(row: Row, query: string): boolean {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const { activity, entry } = row.item;
  const haystack = fold(
    [activity.name, activity.jiraKey, activity.description, entry.note].filter(Boolean).join(" "),
  );
  return tokens.every((t) => haystack.includes(t));
}

export const totalOf = (rows: Row[]) => rows.reduce((sum, r) => sum + r.duration, 0);

// --------------------------------------------------------------------- tri

export type SortKey = "date" | "duration" | "activity";
export type SortDir = "asc" | "desc";

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

export function sortRows(rows: Row[], key: SortKey, dir: SortDir): Row[] {
  const sign = dir === "asc" ? 1 : -1;
  const compare: Record<SortKey, (a: Row, b: Row) => number> = {
    date: (a, b) => a.start - b.start,
    duration: (a, b) => a.duration - b.duration,
    activity: (a, b) => collator.compare(a.item.activity.name, b.item.activity.name),
  };
  // Départage par heure de début, toujours croissante.
  return [...rows].sort((a, b) => sign * compare[key](a, b) || a.start - b.start);
}

// ------------------------------------------------------------ regroupement

export type GroupBy = "none" | "activity" | "day";

export interface Group {
  key: string;
  /** Activité du groupe (regroupement par activité). */
  activity?: Activity;
  /** Jour du groupe (regroupement par jour). */
  day?: Date;
  rows: Row[];
  total: number;
}

/**
 * Groupes de lignes, dans l'ordre des lignes reçues (déjà triées). Par
 * activité, les groupes vont du plus long au plus court.
 */
export function groupRows(rows: Row[], by: Exclude<GroupBy, "none">): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = by === "activity" ? `a${row.item.activity.id}` : dayKey(row.day);
    let group = groups.get(key);
    if (!group) {
      group =
        by === "activity"
          ? { key, activity: row.item.activity, rows: [], total: 0 }
          : { key, day: row.day, rows: [], total: 0 };
      groups.set(key, group);
    }
    group.rows.push(row);
    group.total += row.duration;
  }
  const list = [...groups.values()];
  if (by === "activity") {
    list.sort((a, b) => b.total - a.total || collator.compare(a.activity!.name, b.activity!.name));
  }
  return list;
}
