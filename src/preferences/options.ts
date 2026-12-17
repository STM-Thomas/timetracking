import type { Options, Theme } from "../api";

/** Valeurs par défaut, identiques à celles du cœur (`options.rs`). */
export const DEFAULT_OPTIONS: Options = {
  theme: "system",
  awayEnabled: true,
  awayMinutes: 10,
  notifyOnSwitch: false,
  reminderHours: 0,
  backupKeep: 14,
};

/** Bornes des valeurs numériques, identiques à celles du cœur. */
export const LIMITS = {
  awayMinutes: { min: 1, max: 240 },
  reminderHours: { min: 0, max: 12 },
  backupKeep: { min: 1, max: 365 },
} as const;

/** Thème choisi : posé sur `<html data-theme>`, que la feuille de style suit. */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
}
