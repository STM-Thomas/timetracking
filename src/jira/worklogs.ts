/** Lignes de l'onglet JIRA : état de chaque créneau et ce que l'envoi en fera. */
import type { WorklogRow, WorklogStatus } from "../api";
import { dayKey, startOfDay } from "../calendar/period";
import type { RangeChoice } from "../table/rows";

/** Périodes proposées dans l'onglet JIRA. */
export const JIRA_PRESETS: { id: RangeChoice["preset"]; label: string }[] = [
  { id: "today", label: "Aujourd'hui" },
  { id: "thisWeek", label: "Cette semaine" },
  { id: "lastWeek", label: "Semaine dernière" },
  { id: "thisMonth", label: "Ce mois" },
  { id: "custom", label: "Personnalisée" },
];

/** Identifiant stable d'une ligne : créneau (`e12`) ou worklog d'un créneau supprimé (`s3`). */
export const rowKey = (row: WorklogRow) =>
  row.entry ? `e${row.entry.entry.id}` : `s${row.sent?.id ?? 0}`;

/** L'envoi changera quelque chose dans JIRA pour cette ligne. */
export const actionable = (row: WorklogRow) =>
  row.status === "toSend" || row.status === "modified" || row.status === "deleted";

export const STATUS_LABELS: Record<WorklogStatus, string> = {
  toSend: "À envoyer",
  sent: "Envoyé",
  modified: "Modifié depuis l'envoi",
  deleted: "Supprimé depuis l'envoi",
  noTicket: "Sans ticket",
  tooShort: "Moins d'une minute",
  running: "En cours",
};

/** Ce que l'envoi fera de cette ligne, ou `null` s'il n'y a rien à faire. */
export function actionLabel(row: WorklogRow): string | null {
  const { sent, content } = row;
  if (!actionable(row)) return null;
  if (!sent) return "sera ajouté";
  if (!content) return "sera retiré de JIRA";
  if (content.issueKey !== sent.content.issueKey)
    return `passera de ${sent.content.issueKey} à ${content.issueKey}`;
  return "sera mis à jour";
}

/** Ticket affiché : celui de l'envoi à venir, sinon celui du dernier envoi. */
export const rowTicket = (row: WorklogRow) =>
  row.content?.issueKey ?? row.sent?.content.issueKey ?? null;

/** Début (ms) : celui du créneau, ou du worklog pour un créneau supprimé. */
export function rowStart(row: WorklogRow): number {
  return Date.parse(row.entry?.entry.startedAt ?? row.sent?.content.startedAt ?? "");
}

/** Durée (ms) : celle du créneau (jusqu'à maintenant s'il est en cours) ou du worklog. */
export function rowDuration(row: WorklogRow, now: number): number {
  if (row.entry) {
    const { startedAt, endedAt } = row.entry.entry;
    return Math.max(0, (endedAt ? Date.parse(endedAt) : now) - Date.parse(startedAt));
  }
  return (row.sent?.content.seconds ?? 0) * 1000;
}

export interface DayGroup {
  key: string;
  day: Date;
  rows: WorklogRow[];
}

/** Lignes regroupées par jour de début, dans l'ordre reçu (chronologique). */
export function groupByDay(rows: WorklogRow[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const row of rows) {
    const day = startOfDay(new Date(rowStart(row)));
    const key = dayKey(day);
    let group = groups.get(key);
    if (!group) {
      group = { key, day, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()];
}
