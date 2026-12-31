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
  /** Référence détectée dans le nom (ex. `IVLIS-123`). */
  jiraKey: string | null;
  /** Ticket associé à la main, prioritaire pour l'envoi des temps. */
  ticket: string | null;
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
  /** Ticket associé à ce seul créneau, prioritaire sur celui de l'activité. */
  ticket: string | null;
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
  ticket: string | null;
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
  /** `null` : raccourci désactivé. */
  accelerator: string | null;
  defaultAccelerator: string;
  /** Refusé par Windows (déjà pris par une autre application…). */
  error: string | null;
  /** Fonctionne, mais gêne la frappe (AltGr sur AZERTY). */
  warning: string | null;
}

/** Activité du catalogue, avec le temps qui lui a été consacré. */
export interface CatalogItem {
  activity: Activity;
  totalSeconds: number;
  entryCount: number;
}

export interface ActivityPatch {
  name: string;
  description: string | null;
  /** `series-1` à `series-8`, `#rrggbb`, ou `null` (automatique). */
  color: string | null;
  /** Ticket JIRA associé à toute l'activité, ou `null`. */
  ticket: string | null;
}

/** Raccourcis internes personnalisés : action → touche (`null` : désactivé). */
export type AppKeyOverrides = Record<string, string | null>;

export type Theme = "system" | "light" | "dark";

/** Options générales (apparence, absences, notifications, sauvegardes). */
export interface Options {
  theme: Theme;
  /** Proposer de retirer le temps passé loin du PC. */
  awayEnabled: boolean;
  /** Inactivité (minutes) à partir de laquelle on est absent : 1 à 240. */
  awayMinutes: number;
  /** Notification quand l'activité change hors de la fenêtre principale. */
  notifyOnSwitch: boolean;
  /** Rappel « Toujours sur X ? » toutes les N heures (0 : jamais), 0 à 12. */
  reminderHours: number;
  /** Sauvegardes quotidiennes conservées : 1 à 365. */
  backupKeep: number;
}

export interface Preferences {
  jiraBaseUrl: string | null;
  appKeys: AppKeyOverrides;
  options: Options;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  logDir: string;
  tauriVersion: string;
  webviewVersion: string | null;
  /** La détection des absences fonctionne-t-elle sur ce système ? */
  presenceSupported: boolean;
}

/** Absence (session verrouillée, inactivité) pendant une activité en cours. */
export interface PendingAway {
  running: EntryWithActivity;
  from: IsoDate;
  to: IsoDate;
}

/** `remove` : retirer ce temps ; `stop` : arrêter au départ ; `keep` : le garder. */
export type AwayChoice = "remove" | "stop" | "keep";

export interface BackupFile {
  name: string;
  path: string;
  size: number;
  /** `AAAA-MM-JJ` pour une sauvegarde quotidienne, `null` pour une autre copie. */
  date: string | null;
}

export interface Backups {
  dir: string;
  files: BackupFile[];
}

export type Folder = "data" | "backups" | "logs";

/** Compte JIRA Cloud configuré (le jeton n'est jamais renvoyé). */
export interface JiraAccount {
  baseUrl: string | null;
  email: string | null;
  hasToken: boolean;
}

/** Ce qui est (ou serait) envoyé à JIRA pour un créneau. */
export interface WorklogContent {
  issueKey: string;
  startedAt: IsoDate;
  seconds: number;
  comment: string | null;
}

export interface SentWorklog {
  id: number;
  /** `null` si le créneau a été supprimé depuis l'envoi. */
  entryId: number | null;
  worklogId: string;
  content: WorklogContent;
  sentAt: IsoDate;
}

export type WorklogStatus =
  "toSend" | "sent" | "modified" | "deleted" | "noTicket" | "tooShort" | "running";

/** Un créneau de la période (ou le worklog d'un créneau supprimé). */
export interface WorklogRow {
  entry: EntryWithActivity | null;
  /** Ce qui serait envoyé maintenant ; `null` s'il n'y a rien à envoyer. */
  content: WorklogContent | null;
  sent: SentWorklog | null;
  status: WorklogStatus;
}

export interface SendFailure {
  entryId: number | null;
  sentId: number | null;
  message: string;
}

export interface SendReport {
  /** Créneaux mis à jour dans JIRA. */
  done: number;
  failures: SendFailure[];
}

export interface SendProgress {
  done: number;
  total: number;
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

/** Ticket JIRA de ce seul créneau (`null` : celui de l'activité). Annulable. */
export const setEntryTicket = (entryId: number, ticket: string | null) =>
  invoke<EntryWithActivity>("set_entry_ticket", { entryId, ticket });

/** Ticket JIRA de toute l'activité (`null` : la référence de son nom). */
export const setActivityTicket = (activityId: number, ticket: string | null) =>
  invoke<Activity>("set_activity_ticket", { activityId, ticket });

export const getJiraAccount = () => invoke<JiraAccount>("get_jira_account");

/** Adresse e-mail et, s'il est donné, jeton d'API (rangé dans le coffre Windows). */
export const setJiraAccount = (email: string, token: string | null) =>
  invoke<JiraAccount>("set_jira_account", { email, token });

export const clearJiraToken = () => invoke<JiraAccount>("clear_jira_token");

/** Vérifie la connexion ; renvoie le nom du compte. */
export const testJira = () => invoke<string>("test_jira");

/** Ouvre la page Atlassian de création des jetons d'API. */
export const openApiTokenPage = () => invoke<void>("open_api_token_page");

export const worklogRows = (from: IsoDate, to: IsoDate) =>
  invoke<WorklogRow[]>("worklog_rows", { from, to });

/** Envoie les créneaux choisis et supprime les worklogs des créneaux supprimés choisis. */
export const sendWorklogs = (entryIds: number[], sentIds: number[]) =>
  invoke<SendReport>("send_worklogs", { entryIds, sentIds });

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

export const getAway = () => invoke<PendingAway | null>("get_away");

export const resolveAway = (choice: AwayChoice) => invoke<void>("resolve_away", { choice });

export const getShortcuts = () => invoke<ShortcutStatus[]>("get_shortcuts");

/**
 * Attribue une combinaison à un raccourci global (`null` le désactive) et
 * rétablit les raccourcis suspendus. Échoue si la combinaison est déjà
 * utilisée, par une autre action ou par une autre application.
 */
export const setShortcut = (action: string, accelerator: string | null) =>
  invoke<ShortcutStatus[]>("set_shortcut", { action, accelerator });

export const resetShortcuts = () => invoke<ShortcutStatus[]>("reset_shortcuts");

/** Suspend les raccourcis globaux pendant la saisie d'une combinaison. */
export const suspendShortcuts = () => invoke<void>("suspend_shortcuts");

export const resumeShortcuts = () => invoke<ShortcutStatus[]>("resume_shortcuts");

export const getPreferences = () => invoke<Preferences>("get_preferences");

export const setJiraBaseUrl = (url: string) => invoke<Preferences>("set_jira_base_url", { url });

export const setAppKeys = (keys: AppKeyOverrides) => invoke<Preferences>("set_app_keys", { keys });

/** Ouvre le ticket dans le navigateur (adresse JIRA des réglages). */
export const setOptions = (options: Options) => invoke<Preferences>("set_options", { options });

export const listBackups = () => invoke<Backups>("list_backups");

/** Copie des données dans un fichier choisi ; `null` si annulé. */
export const backupNow = () => invoke<string | null>("backup_now");

/** Restaure le fichier indiqué, ou celui choisi (`null`) ; `false` si annulé. */
export const restoreBackup = (path: string | null) => invoke<boolean>("restore_backup", { path });

export const openFolder = (folder: Folder) => invoke<void>("open_folder", { folder });

export const openJira = (key: string) => invoke<void>("open_jira", { key });

export const getCatalog = () => invoke<CatalogItem[]>("catalog");

export const updateActivity = (activityId: number, patch: ActivityPatch) =>
  invoke<Activity>("update_activity", { activityId, patch });

export const setArchived = (activityId: number, archived: boolean) =>
  invoke<Activity>("set_archived", { activityId, archived });

/** Supprime une activité sans aucun créneau. */
export const deleteActivity = (activityId: number) =>
  invoke<void>("delete_activity", { activityId });

/** Rattache les créneaux des doublons à la cible, puis les supprime. */
export const mergeActivities = (targetId: number, sourceIds: number[]) =>
  invoke<Activity>("merge_activities", { targetId, sourceIds });

/** Nouvelle liste des favoris, dans l'ordre. */
export const reorderFavorites = (activityIds: number[]) =>
  invoke<Activity[]>("reorder_favorites", { activityIds });

export const getAutostart = () => invoke<boolean>("get_autostart");

export const setAutostart = (enabled: boolean) => invoke<boolean>("set_autostart", { enabled });

export const openLauncher = () => invoke<void>("open_launcher");

export const hideLauncher = () => invoke<void>("hide_launcher");

// ------------------------------------------------------------- événements

/** L'activité en cours ou l'historique a changé (quelle que soit la fenêtre). */
export const onTrackingChanged = (cb: () => void) => listen("tracking-changed", () => cb());

/** Le lanceur vient d'être affiché. */
export const onLauncherOpened = (cb: () => void) => listen("launcher-opened", () => cb());

/** Avancement de l'envoi vers JIRA. */
export const onJiraProgress = (cb: (progress: SendProgress) => void) =>
  listen<SendProgress>("jira-progress", (e) => cb(e.payload));

/** Les préférences (adresse JIRA, touches) ont changé. */
export const onPreferencesChanged = (cb: () => void) => listen("preferences-changed", () => cb());

/** Une activité est restée en cours pendant une absence de l'application. */
export const onRecoveryPending = (cb: () => void) => listen("recovery-pending", () => cb());

/** Une absence est à traiter (retour après verrouillage ou inactivité). */
export const onAwayPending = (cb: () => void) => listen("away-pending", () => cb());

// ---------------------------------------------------------------- fenêtre

/** Libellé de la fenêtre courante (`main` ou `launcher`). */
export const currentWindowLabel = () => getCurrentWindow().label;

/** Appelé quand la fenêtre courante perd le focus. */
export const onWindowBlur = (cb: () => void) =>
  getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (!focused) cb();
  });
