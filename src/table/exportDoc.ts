/**
 * Document d'export du tableau : le détail des lignes affichées, et des
 * synthèses par activité et par jour (classeur Excel seulement).
 */
import { dayKey, type Period } from "../calendar/period";
import { periodBounds, totalOf, type Row } from "./rows";

/** Cellule typée, telle qu'attendue par le cœur (`export::Cell`). */
export type Cell =
  | { t: "text"; v: string }
  | { t: "date"; v: string }
  /** Minutes depuis minuit ; 1440 pour 24:00. */
  | { t: "time"; v: number }
  /** Secondes. */
  | { t: "duration"; v: number }
  | { t: "number"; v: number }
  | { t: "empty" };

export interface Column {
  header: string;
  width?: number;
}

export interface Sheet {
  name: string;
  columns: Column[];
  rows: Cell[][];
  total?: Cell[];
}

export interface ExportDocument {
  sheets: Sheet[];
}

export type ExportFormat = "csv" | "xlsx";

const text = (v: string | null | undefined): Cell => (v ? { t: "text", v } : { t: "empty" });
const date = (d: Date): Cell => ({ t: "date", v: dayKey(d) });
const time = (ms: number): Cell => {
  const d = new Date(ms);
  return { t: "time", v: d.getHours() * 60 + d.getMinutes() };
};
const duration = (ms: number): Cell => ({ t: "duration", v: Math.round(ms / 1000) });
const hours = (ms: number): Cell => ({ t: "number", v: Math.round(ms / 36_000) / 100 });
const empty: Cell = { t: "empty" };

function detailSheet(rows: Row[]): Sheet {
  return {
    name: "Créneaux",
    columns: [
      { header: "Date", width: 11 },
      { header: "Début", width: 7 },
      { header: "Fin", width: 9 },
      { header: "Durée", width: 8 },
      { header: "Heures", width: 8 },
      { header: "Activité", width: 40 },
      { header: "JIRA", width: 12 },
      { header: "Description", width: 30 },
      { header: "Note", width: 40 },
    ],
    rows: rows.map(({ item: { activity, entry }, day, start, end, running, toNextDay }) => [
      date(day),
      time(start),
      running ? text("en cours") : toNextDay ? { t: "time", v: 1440 } : time(end),
      duration(end - start),
      hours(end - start),
      text(activity.name),
      text(activity.jiraKey),
      text(activity.description),
      text(entry.note),
    ]),
    total: [
      text("Total"),
      empty,
      empty,
      duration(totalOf(rows)),
      hours(totalOf(rows)),
      empty,
      empty,
      empty,
      empty,
    ],
  };
}

function byActivitySheet(rows: Row[]): Sheet {
  const totals = new Map<number, { row: Row; total: number }>();
  for (const row of rows) {
    const t = totals.get(row.item.activity.id) ?? { row, total: 0 };
    t.total += row.duration;
    totals.set(row.item.activity.id, t);
  }
  const all = totalOf(rows);
  const share = (ms: number): Cell => ({
    t: "number",
    v: all > 0 ? Math.round((ms / all) * 10_000) / 100 : 0,
  });
  return {
    name: "Par activité",
    columns: [
      { header: "Activité", width: 40 },
      { header: "JIRA", width: 12 },
      { header: "Durée", width: 8 },
      { header: "Heures", width: 8 },
      { header: "Part (%)", width: 9 },
    ],
    rows: [...totals.values()]
      .sort((a, b) => b.total - a.total)
      .map(({ row, total }) => [
        text(row.item.activity.name),
        text(row.item.activity.jiraKey),
        duration(total),
        hours(total),
        share(total),
      ]),
    total: [text("Total"), empty, duration(all), hours(all), share(all)],
  };
}

function byDaySheet(rows: Row[]): Sheet {
  const totals = new Map<string, { day: Date; total: number }>();
  for (const row of rows) {
    const key = dayKey(row.day);
    const t = totals.get(key) ?? { day: row.day, total: 0 };
    t.total += row.duration;
    totals.set(key, t);
  }
  return {
    name: "Par jour",
    columns: [
      { header: "Date", width: 11 },
      { header: "Durée", width: 8 },
      { header: "Heures", width: 8 },
    ],
    rows: [...totals.values()]
      .sort((a, b) => a.day.getTime() - b.day.getTime())
      .map(({ day, total }) => [date(day), duration(total), hours(total)]),
    total: [text("Total"), duration(totalOf(rows)), hours(totalOf(rows))],
  };
}

/** Document à exporter : la première feuille seule pour le CSV. */
export function buildExport(rows: Row[]): ExportDocument {
  return { sheets: [detailSheet(rows), byActivitySheet(rows), byDaySheet(rows)] };
}

/** `temps_2026-12-14_2026-12-20.csv` */
export function exportFileName(period: Period, format: ExportFormat): string {
  const { from, to } = periodBounds(period);
  return `temps_${from === to ? from : `${from}_${to}`}.${format}`;
}
