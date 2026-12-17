/**
 * Couleur d'une activité dans les vues calendrier et les récapitulatifs.
 *
 * Huit teintes catégorielles (variables CSS `--series-1` à `--series-8`,
 * déclinées pour les thèmes clair et sombre dans App.css), attribuées selon
 * l'identifiant de l'activité : une activité garde toujours la même couleur,
 * quel que soit le filtre ou la période. Au-delà de huit activités les teintes
 * se répètent ; le nom, toujours affiché à côté, reste le repère principal.
 * La couleur choisie dans le catalogue (`activity.color`) prime : une teinte
 * de la palette (`series-N`, qui suit le thème) ou une couleur libre (`#rrggbb`).
 */
import type { Activity } from "../api";

export const SERIES_COUNT = 8;

/** Teintes proposées dans le catalogue : `series-1` à `series-8`. */
export const PALETTE = Array.from({ length: SERIES_COUNT }, (_, i) => `series-${i + 1}`);

/** Valeur CSS d'une couleur enregistrée (`series-N` ou `#rrggbb`). */
export function cssColor(color: string): string {
  return /^series-\d$/.test(color) ? `var(--${color})` : color;
}

export function activityColor(activity: Pick<Activity, "id" | "color">): string {
  if (activity.color) return cssColor(activity.color);
  const slot = (((activity.id - 1) % SERIES_COUNT) + SERIES_COUNT) % SERIES_COUNT;
  return `var(--series-${slot + 1})`;
}

/** Fond teinté pour un bloc de texte : la teinte mêlée à la surface. */
export function activityTint(activity: Pick<Activity, "id" | "color">, percent = 22): string {
  return `color-mix(in srgb, ${activityColor(activity)} ${percent}%, var(--surface))`;
}
