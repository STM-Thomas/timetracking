/**
 * Conversion entre un créneau (dates ISO) et les champs de la fenêtre
 * d'édition (jour, heure de début, heure de fin, en heure locale).
 */

import { periodOf, type ViewMode } from "../calendar/period";

export interface EntryFields {
  /** `AAAA-MM-JJ`, jour du début. */
  date: string;
  /** `HH:MM`. */
  start: string;
  /** `HH:MM` ; une heure de fin inférieure au début désigne le lendemain. */
  end: string;
}

const MINUTE = 60_000;

/** Durée proposée pour un nouveau créneau (clic simple, bouton, touche N). */
export const CLICK_DURATION = 30 * MINUTE;
const pad = (n: number) => String(n).padStart(2, "0");

const dateField = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeField = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Arrondit une date à `step` minutes, vers le bas. */
export function floorToMinutes(date: Date, step: number): Date {
  const ms = step * MINUTE;
  const local = date.getTime() - date.getTimezoneOffset() * MINUTE;
  return new Date(date.getTime() - (((local % ms) + ms) % ms));
}

export function toFields(start: Date, end: Date | null): EntryFields {
  return { date: dateField(start), start: timeField(start), end: end ? timeField(end) : "" };
}

function parseTime(value: string): [number, number] | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2])];
  return h < 24 && min < 60 ? [h, min] : null;
}

function atTime(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = parseTime(time);
  if (!d || !t) return null;
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), t[0], t[1]);
}

/** La fin tombe-t-elle le lendemain du début ? */
export function endsNextDay(fields: EntryFields): boolean {
  const start = parseTime(fields.start);
  const end = parseTime(fields.end);
  return start !== null && end !== null && end[0] * 60 + end[1] < start[0] * 60 + start[1];
}

export type Range = { startedAt: string; endedAt: string | null };

/** `iso` si elle tombe dans la même minute que `computed`, sinon `computed`. */
function keepSeconds(computed: Date, iso: string | null | undefined): string {
  return iso && floorToMinutes(new Date(iso), 1).getTime() === computed.getTime()
    ? iso
    : computed.toISOString();
}

/**
 * Dates ISO correspondant aux champs. `running` : pas d'heure de fin.
 * Une heure inchangée par rapport à `original` garde ses secondes : ouvrir
 * puis enregistrer un créneau ne le décale pas.
 */
export function fromFields(
  fields: EntryFields,
  running: boolean,
  original?: Range,
): Range | { error: string } {
  const start = atTime(fields.date, fields.start);
  if (!start) return { error: "Jour ou heure de début invalide" };
  const startedAt = keepSeconds(start, original?.startedAt);
  if (running) return { startedAt, endedAt: null };

  const end = atTime(fields.date, fields.end);
  if (!end) return { error: "Heure de fin invalide" };
  if (endsNextDay(fields)) end.setDate(end.getDate() + 1);
  return { startedAt, endedAt: keepSeconds(end, original?.endedAt) };
}

/** Milieu d'un créneau, arrondi à 5 minutes : heure de scission proposée. */
export function splitProposal(startedAt: string, endedAt: string | null, now: number): string {
  const start = Date.parse(startedAt);
  const end = endedAt ? Date.parse(endedAt) : now;
  const middle = floorToMinutes(new Date((start + end) / 2), 5);
  return timeField(middle.getTime() > start ? middle : new Date((start + end) / 2));
}

/** Date ISO de l'heure `time` (HH:MM) pendant le créneau, ou `null`. */
export function timeWithin(
  time: string,
  startedAt: string,
  endedAt: string | null,
  now: number,
): string | null {
  const t = parseTime(time);
  if (!t) return null;
  const start = Date.parse(startedAt);
  const end = endedAt ? Date.parse(endedAt) : now;
  const candidate = new Date(start);
  candidate.setHours(t[0], t[1], 0, 0);
  // Le créneau peut passer minuit : essayer aussi le lendemain.
  for (let i = 0; i < 2; i++) {
    const ms = candidate.getTime();
    if (ms > start && ms < end) return candidate.toISOString();
    candidate.setDate(candidate.getDate() + 1);
  }
  return null;
}

/**
 * Plage proposée pour un nouveau créneau : la dernière demi-heure si la
 * période affichée contient aujourd'hui, sinon 9 h – 10 h le jour affiché.
 */
export function defaultNewRange(
  mode: ViewMode,
  anchor: Date,
  now: Date,
): { start: Date; end: Date } {
  const period = periodOf(mode, anchor);
  if (now >= period.start && now < period.end) {
    const end = floorToMinutes(now, 5);
    return { start: new Date(end.getTime() - CLICK_DURATION), end };
  }
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 9);
  return { start, end: new Date(start.getTime() + 60 * MINUTE) };
}
