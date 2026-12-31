/** Tickets JIRA associés aux activités et aux créneaux (mêmes règles que le cœur Rust). */
import type { Activity, EntryWithActivity } from "../api";

const EXACT_KEY = /^[A-Z][A-Z0-9_]+-[0-9]+$/;

/**
 * Ticket saisi à la main : espaces retirés, en majuscules ; `null` pour une
 * saisie vide, `undefined` si ce n'est pas une référence JIRA.
 */
export function parseTicket(text: string): string | null | undefined {
  const key = text.trim().toUpperCase();
  if (key === "") return null;
  return EXACT_KEY.test(key) ? key : undefined;
}

/** Message d'erreur pour une saisie invalide. */
export const invalidTicket = (text: string) =>
  `« ${text.trim()} » n'est pas une référence JIRA (ex. IVLIS-456)`;

/** Ticket de l'activité : associé à la main, sinon détecté dans son nom. */
export const activityTicket = (activity: Pick<Activity, "ticket" | "jiraKey">) =>
  activity.ticket ?? activity.jiraKey;

/** Ticket sur lequel le temps d'un créneau est envoyé. */
export const entryTicket = (item: EntryWithActivity) =>
  item.entry.ticket ?? activityTicket(item.activity);
