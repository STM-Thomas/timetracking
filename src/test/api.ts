/**
 * Outils de test : valeurs par défaut pour le module `api` simulé
 * (`vi.mock("../api")` dans le fichier de test) et émission d'événements.
 */
import { vi } from "vitest";
import * as api from "../api";
import type { Activity, EntryWithActivity } from "../api";
import { DEFAULT_OPTIONS } from "../preferences/options";

type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();

function subscribable(name: string) {
  return (cb: Listener) => {
    const set = listeners.get(name) ?? new Set<Listener>();
    set.add(cb);
    listeners.set(name, set);
    return Promise.resolve(() => {
      set.delete(cb);
    });
  };
}

/** Déclenche un événement simulé (`trackingChanged`, `launcherOpened`…). */
export function emit(
  name:
    | "trackingChanged"
    | "launcherOpened"
    | "recoveryPending"
    | "awayPending"
    | "windowBlur"
    | "preferencesChanged",
) {
  listeners.get(name)?.forEach((cb) => cb());
}

export function mockApi() {
  listeners.clear();
  const m = vi.mocked(api);
  m.getAppInfo.mockResolvedValue({
    version: "1.0.0",
    dataDir: "C:\\data",
    logDir: "C:\\logs",
    tauriVersion: "2.13.1",
    webviewVersion: "131.0",
    presenceSupported: true,
  });
  m.getCurrent.mockResolvedValue(null);
  m.startActivity.mockImplementation((id) => Promise.resolve(running(activity({ id }))));
  m.startActivityByName.mockImplementation((name) => Promise.resolve(running(activity({ name }))));
  m.stopActivity.mockResolvedValue(null);
  m.resumeLastActivity.mockImplementation(() => Promise.resolve(running(activity())));
  m.setEntryNote.mockImplementation(() => Promise.resolve(running(activity())));
  m.entriesBetween.mockResolvedValue([]);
  m.createEntry.mockImplementation((draft) =>
    Promise.resolve({ status: "applied", entry: closed(activity({ id: draft.activityId })) }),
  );
  m.updateEntry.mockImplementation((_id, draft) =>
    Promise.resolve({ status: "applied", entry: closed(activity({ id: draft.activityId })) }),
  );
  m.deleteEntry.mockImplementation(() => Promise.resolve(closed(activity())));
  m.splitEntry.mockImplementation(() => Promise.resolve(closed(activity())));
  m.undoEdit.mockResolvedValue("Créneau modifié");
  m.setEntryTicket.mockImplementation((entryId, ticket) => {
    const item = closed(activity());
    return Promise.resolve({ ...item, entry: { ...item.entry, id: entryId, ticket } });
  });
  m.setActivityTicket.mockImplementation((id, ticket) => Promise.resolve(activity({ id, ticket })));
  m.getJiraAccount.mockResolvedValue({ baseUrl: null, email: null, hasToken: false });
  m.setJiraAccount.mockImplementation((email, token) =>
    Promise.resolve({ baseUrl: null, email: email.trim() || null, hasToken: token !== null }),
  );
  m.clearJiraToken.mockResolvedValue({ baseUrl: null, email: null, hasToken: false });
  m.testJira.mockResolvedValue("Marie Curie");
  m.openApiTokenPage.mockResolvedValue(undefined);
  m.worklogRows.mockResolvedValue([]);
  m.sendWorklogs.mockImplementation((entryIds, sentIds) =>
    Promise.resolve({ done: entryIds.length + sentIds.length, failures: [] }),
  );
  m.onJiraProgress.mockImplementation(() => Promise.resolve(() => undefined));
  m.ensureActivity.mockImplementation((name) => Promise.resolve(activity({ name })));
  m.exportTable.mockImplementation((_format, fileName) =>
    Promise.resolve(`C:\\Users\\moi\\Documents\\${fileName}`),
  );
  m.openLastExport.mockResolvedValue(undefined);
  m.launcherSuggestions.mockResolvedValue({ favorites: [], recent: [] });
  m.searchActivities.mockResolvedValue([]);
  m.setFavorite.mockImplementation((id, favorite) =>
    Promise.resolve(activity({ id, favoriteRank: favorite ? 1 : null })),
  );
  m.getRecovery.mockResolvedValue(null);
  m.resolveRecovery.mockResolvedValue(undefined);
  m.getShortcuts.mockResolvedValue([]);
  m.setShortcut.mockResolvedValue([]);
  m.resetShortcuts.mockResolvedValue([]);
  m.suspendShortcuts.mockResolvedValue(undefined);
  m.resumeShortcuts.mockResolvedValue([]);
  m.getAway.mockResolvedValue(null);
  m.resolveAway.mockResolvedValue(undefined);
  const prefs = (p: Partial<api.Preferences> = {}): api.Preferences => ({
    jiraBaseUrl: null,
    appKeys: {},
    options: { ...DEFAULT_OPTIONS },
    ...p,
  });
  m.getPreferences.mockImplementation(() => Promise.resolve(prefs()));
  m.setJiraBaseUrl.mockImplementation((url) =>
    Promise.resolve(prefs({ jiraBaseUrl: url.trim().replace(/\/$/, "") || null })),
  );
  m.setAppKeys.mockImplementation((keys) => Promise.resolve(prefs({ appKeys: keys })));
  m.setOptions.mockImplementation((options) => Promise.resolve(prefs({ options })));
  m.listBackups.mockResolvedValue({ dir: "C:\\data\\backups", files: [] });
  m.backupNow.mockResolvedValue(null);
  m.restoreBackup.mockResolvedValue(true);
  m.openFolder.mockResolvedValue(undefined);
  m.openJira.mockResolvedValue(undefined);
  m.getCatalog.mockResolvedValue([]);
  m.updateActivity.mockImplementation((id, patch) =>
    Promise.resolve(activity({ id, name: patch.name, color: patch.color })),
  );
  m.setArchived.mockImplementation((id, archived) => Promise.resolve(activity({ id, archived })));
  m.deleteActivity.mockResolvedValue(undefined);
  m.mergeActivities.mockImplementation((targetId) => Promise.resolve(activity({ id: targetId })));
  m.reorderFavorites.mockResolvedValue([]);
  m.getAutostart.mockResolvedValue(false);
  m.setAutostart.mockImplementation((enabled) => Promise.resolve(enabled));
  m.openLauncher.mockResolvedValue(undefined);
  m.hideLauncher.mockResolvedValue(undefined);
  m.currentWindowLabel.mockReturnValue("main");
  m.onTrackingChanged.mockImplementation(subscribable("trackingChanged"));
  m.onLauncherOpened.mockImplementation(subscribable("launcherOpened"));
  m.onRecoveryPending.mockImplementation(subscribable("recoveryPending"));
  m.onAwayPending.mockImplementation(subscribable("awayPending"));
  m.onPreferencesChanged.mockImplementation(subscribable("preferencesChanged"));
  m.onWindowBlur.mockImplementation(subscribable("windowBlur"));
  return m;
}

let nextId = 100;

export function activity(overrides: Partial<Activity> = {}): Activity {
  const id = overrides.id ?? nextId++;
  return {
    id,
    name: `Activité ${id}`,
    description: null,
    jiraKey: null,
    ticket: null,
    favoriteRank: null,
    color: null,
    archived: false,
    createdAt: "2026-12-17T08:00:00.000Z",
    lastUsedAt: null,
    ...overrides,
  };
}

export function running(
  act: Activity,
  startedAt = "2026-12-17T08:00:00.000Z",
  note: string | null = null,
): EntryWithActivity {
  return {
    entry: { id: nextId++, activityId: act.id, startedAt, endedAt: null, note, ticket: null },
    activity: act,
  };
}

export function closed(
  act: Activity,
  startedAt = "2026-12-17T08:00:00.000Z",
  endedAt = "2026-12-17T09:00:00.000Z",
  note: string | null = null,
): EntryWithActivity {
  return {
    entry: { id: nextId++, activityId: act.id, startedAt, endedAt, note, ticket: null },
    activity: act,
  };
}
