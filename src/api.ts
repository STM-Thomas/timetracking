/**
 * Point d'entrée unique vers le cœur Rust : commandes, événements et fenêtre.
 * Tout ce qui touche à Tauri passe par ce module, ce qui permet de le simuler
 * entièrement dans les tests.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ExportDocument, ExportFormat } from "./table/exportDoc";

export type { UnlistenFn };

/** Dates : chaînes ISO 8601 en UTC, renvoyées telles quelles par le cœur. */
export type IsoDate = string;

export interface Activity {
  id: number;
  name: string;
  description: string | null;
  jiraKey: string | null;
  /** Position dans les favoris (1 = premier), `null` si non favori. */
  favoriteRank: number | null;
  color: string | null;
  archived: boolean;
  createdAt: IsoDate;
  lastUsedAt: IsoDate | null;
}

export interface TimeEntry {
  id: number;
  activityId: number;
  startedAt: IsoDate;
  /** `null` tant que le créneau est en cours. */
  endedAt: IsoDate | null;
  note: string | null;
}

export interface EntryWithActivity {
  entry: TimeEntry;
  activity: Activity;
}

export interface Recovery {
  running: EntryWithActivity;
  /** Dernier signe de vie de l'application : heure de fin proposée. */
  lastSeenAt: IsoDate;
}

/** Créneau saisi dans le calendrier. */
export interface EntryDraft {
  activityId: number;
  startedAt: IsoDate;
  /** `null` uniquement pour le créneau en cours, qui le reste. */
  endedAt: IsoDate | null;
  note: string | null;
}

/**
 * Résultat d'une modification : appliquée, ou refusée parce qu'elle
 * chevaucherait d'autres créneaux (elle peut alors être refaite en ajustant
 * ces voisins).
 */
export type EditOutcome =
  | { status: "applied"; entry: EntryWithActivity }
  | { status: "conflict"; conflicts: EntryWithActivity[] };

export type RecoveryChoice = { action: "stopAt"; at: IsoDate } | { action: "keepRunning" };

export interface LauncherSuggestions {
  favorites: Activity[];
  recent: Activity[];
}

export interface ShortcutStatus {
  action: string;
  label: string;
  accelerator: string | null;
  error: string | null;
}

export interface AppInfo {
  version: string;
  dataDir: string;
}

// ------------------------------------------------------------- commandes

export const getAppInfo = () => invoke<AppInfo>("app_info");

export const getCurrent = () => invoke<EntryWithActivity | null>("get_current");

export const startActivity = (activityId: number) =>
  invoke<EntryWithActivity>("start_activity", { activityId });

export const startActivityByName = (name: string, description?: string | null) =>
  invoke<EntryWithActivity>("start_activity_by_name", { name, description: description ?? null });

export const stopActivity = () => invoke<EntryWithActivity | null>("stop_activity");

export const resumeLastActivity = () => invoke<EntryWithActivity>("resume_last_activity");

export const setEntryNote = (entryId: number, note: string | null) =>
  invoke<EntryWithActivity>("set_entry_note", { entryId, note });

export const entriesBetween = (from: IsoDate, to: IsoDate) =>
  invoke<EntryWithActivity[]>("entries_between", { from, to });

export const createEntry = (draft: EntryDraft, adjust = false) =>
  invoke<EditOutcome>("create_entry", { draft, adjust });

export const updateEntry = (entryId: number, draft: EntryDraft, adjust = false) =>
  invoke<EditOutcome>("update_entry", { entryId, draft, adjust });

export const deleteEntry = (entryId: number) =>
  invoke<EntryWithActivity>("delete_entry", { entryId });

export const splitEntry = (entryId: number, at: IsoDate) =>
  invoke<EntryWithActivity>("split_entry", { entryId, at });

/**
 * Exporte un tableau : l'utilisateur choisit le fichier. Renvoie son chemin,
 * ou `null` s'il a annulé.
 */
export const exportTable = (format: ExportFormat, fileName: string, document: ExportDocument) =>
  invoke<string | null>("export_table", { format, fileName, document });

/** Ouvre le dernier fichier exporté dans l'application associée (Excel). */
export const openLastExport = () => invoke<void>("open_last_export");

/** Annule la dernière modification ; renvoie sa description, ou `null`. */
export const undoEdit = () => invoke<string | null>("undo_edit");

/** Activité portant ce nom, créée si besoin. */
export const ensureActivity = (name: string) => invoke<Activity>("ensure_activity", { name });

export const launcherSuggestions = () => invoke<LauncherSuggestions>("launcher_suggestions");

export const searchActivities = (query: string) =>
  invoke<Activity[]>("search_activities", { query });

export const setFavorite = (activityId: number, favorite: boolean) =>
  invoke<Activity>("set_favorite", { activityId, favorite });

export const getRecovery = () => invoke<Recovery | null>("get_recovery");

export const resolveRecovery = (choice: RecoveryChoice) =>
  invoke<void>("resolve_recovery", { choice });

export const getShortcuts = () => invoke<ShortcutStatus[]>("get_shortcuts");

export const getAutostart = () => invoke<boolean>("get_autostart");

export const setAutostart = (enabled: boolean) => invoke<boolean>("set_autostart", { enabled });

export const openLauncher = () => invoke<void>("open_launcher");

export const hideLauncher = () => invoke<void>("hide_launcher");

// ------------------------------------------------------------- événements

/** L'activité en cours ou l'historique a changé (quelle que soit la fenêtre). */
export const onTrackingChanged = (cb: () => void) => listen("tracking-changed", () => cb());

/** Le lanceur vient d'être affiché. */
export const onLauncherOpened = (cb: () => void) => listen("launcher-opened", () => cb());

/** Une activité est restée en cours pendant une absence de l'application. */
export const onRecoveryPending = (cb: () => void) => listen("recovery-pending", () => cb());

// ---------------------------------------------------------------- fenêtre

/** Libellé de la fenêtre courante (`main` ou `launcher`). */
export const currentWindowLabel = () => getCurrentWindow().label;

/** Appelé quand la fenêtre courante perd le focus. */
export const onWindowBlur = (cb: () => void) =>
  getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (!focused) cb();
  });
