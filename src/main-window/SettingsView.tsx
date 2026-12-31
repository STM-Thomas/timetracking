import { useCallback, useEffect, useRef, useState } from "react";
import {
  getAppInfo,
  getAutostart,
  getPreferences,
  getShortcuts,
  openFolder,
  resetShortcuts,
  resumeShortcuts,
  setAppKeys,
  setAutostart,
  setJiraBaseUrl,
  setShortcut,
  suspendShortcuts,
  type AppInfo,
  type Folder,
  type ShortcutStatus,
} from "../api";
import { BackupSettings } from "./BackupSettings";
import { OptionsSettings } from "./OptionsSettings";
import { JiraAccountSettings } from "../jira/JiraAccountSettings";
import { useOptions } from "../preferences/useOptions";
import {
  acceleratorOf,
  APP_KEYS,
  comboOf,
  DEFAULT_KEYMAP,
  formatKey,
  keymapOverrides,
  keyProblem,
  resolveKeymap,
  type AppKeyAction,
  type Keymap,
} from "../preferences/keymap";

/** Saisie d'une combinaison : le prochain appui (hors Échap) est transmis à `onKey`. */
function useKeyCapture(active: boolean, onKey: (e: KeyboardEvent) => void, onCancel: () => void) {
  const latest = useRef({ onKey, onCancel });
  useEffect(() => {
    latest.current = { onKey, onCancel };
  });
  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => {
      // Avant tout autre gestionnaire : la touche ne doit rien déclencher d'autre.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        latest.current.onCancel();
      } else {
        latest.current.onKey(e);
      }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [active]);
}

const CAPTURE_PROMPT = "Appuyez sur la combinaison… (Échap pour annuler)";

function KeyCell({ combo, capturing }: { combo: string | null; capturing: boolean }) {
  if (capturing) {
    return (
      <span className="capture" role="status">
        {CAPTURE_PROMPT}
      </span>
    );
  }
  return combo ? <kbd>{formatKey(combo)}</kbd> : <span className="muted">désactivé</span>;
}

/** Raccourcis globaux : capture, désactivation, retour au défaut. */
function GlobalShortcuts() {
  const [shortcuts, setShortcuts] = useState<ShortcutStatus[]>([]);
  const [capturing, setCapturing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getShortcuts()
      .then(setShortcuts)
      .catch((e: unknown) => setError(String(e)));
  }, []);

  // Raccourcis globaux suspendus pendant la saisie, rétablis en sortant.
  const capturingRef = useRef(capturing);
  useEffect(() => {
    capturingRef.current = capturing;
  });
  useEffect(
    () => () => {
      if (capturingRef.current) void resumeShortcuts();
    },
    [],
  );

  const apply = (action: string, accelerator: string | null) => {
    setError(null);
    setCapturing(null);
    setShortcut(action, accelerator)
      .then(setShortcuts)
      .catch((e: unknown) => setError(String(e)));
  };

  const start = (action: string) => {
    setError(null);
    setCapturing(action);
    suspendShortcuts().catch((e: unknown) => setError(String(e)));
  };

  const cancel = useCallback(() => {
    setCapturing(null);
    resumeShortcuts()
      .then(setShortcuts)
      .catch((e: unknown) => setError(String(e)));
  }, []);

  useKeyCapture(
    capturing !== null,
    (e) => {
      const accelerator = acceleratorOf(e);
      if (accelerator && capturing) apply(capturing, accelerator);
    },
    cancel,
  );

  const reset = () => {
    setError(null);
    resetShortcuts()
      .then(setShortcuts)
      .catch((e: unknown) => setError(String(e)));
  };

  const customized = shortcuts.some((s) => s.accelerator !== s.defaultAccelerator);

  return (
    <>
      <h2>Raccourcis clavier globaux</h2>
      <p className="muted">
        Ils fonctionnent depuis n'importe quelle application. Une combinaison doit comporter Ctrl,
        Alt ou Win (sauf les touches de fonction F1 à F24).
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <table className="shortcuts" aria-label="Raccourcis globaux">
        <tbody>
          {shortcuts.map((s) => (
            <tr key={s.action}>
              <th scope="row">{s.label}</th>
              <td>
                <KeyCell combo={s.accelerator} capturing={capturing === s.action} />
              </td>
              <td>
                {s.error ? (
                  <span className="error">⚠ {s.error}</span>
                ) : s.warning ? (
                  <span className="warning">⚠ {s.warning}</span>
                ) : (
                  s.accelerator && <span className="ok">✓ actif</span>
                )}
              </td>
              <td className="row-actions">
                {capturing === s.action ? (
                  <button onClick={cancel}>Annuler</button>
                ) : (
                  <button
                    aria-label={`Modifier : ${s.label}`}
                    disabled={capturing !== null}
                    onClick={() => start(s.action)}
                  >
                    Modifier
                  </button>
                )}
                {s.accelerator && (
                  <button
                    aria-label={`Désactiver : ${s.label}`}
                    disabled={capturing !== null}
                    onClick={() => apply(s.action, null)}
                  >
                    Désactiver
                  </button>
                )}
                {s.accelerator !== s.defaultAccelerator && (
                  <button
                    aria-label={`Rétablir ${formatKey(s.defaultAccelerator)} : ${s.label}`}
                    title={`Rétablir ${formatKey(s.defaultAccelerator)}`}
                    disabled={capturing !== null}
                    onClick={() => apply(s.action, s.defaultAccelerator)}
                  >
                    Par défaut
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {customized && (
        <button disabled={capturing !== null} onClick={reset}>
          Rétablir tous les raccourcis globaux
        </button>
      )}
    </>
  );
}

/** Touches de la fenêtre principale. */
function AppShortcuts() {
  const [keymap, setKeymap] = useState<Keymap>(DEFAULT_KEYMAP);
  const [capturing, setCapturing] = useState<AppKeyAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPreferences()
      .then((p) => setKeymap(resolveKeymap(p.appKeys)))
      .catch((e: unknown) => setError(String(e)));
  }, []);

  const save = (next: Keymap) => {
    setError(null);
    setCapturing(null);
    setAppKeys(keymapOverrides(next))
      .then((p) => setKeymap(resolveKeymap(p.appKeys)))
      .catch((e: unknown) => setError(String(e)));
  };

  const cancel = useCallback(() => setCapturing(null), []);

  useKeyCapture(
    capturing !== null,
    (e) => {
      const combo = comboOf(e);
      if (!combo || !capturing) return;
      const problem = keyProblem(keymap, capturing, combo);
      if (problem) setError(`${problem}. Choisissez une autre touche.`);
      else save({ ...keymap, [capturing]: combo });
    },
    cancel,
  );

  const customized = APP_KEYS.some((k) => keymap[k.id] !== k.defaultKey);

  return (
    <>
      <h2>Touches de la fenêtre principale</h2>
      <p className="muted">
        Actives quand la fenêtre TimeTracking a le focus, hors des champs de saisie. Entrée, Échap,
        Tab et les flèches ↑ ↓ gardent leur rôle dans les listes et les dialogues.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <table className="shortcuts" aria-label="Touches de la fenêtre principale">
        <tbody>
          {APP_KEYS.map((k) => (
            <tr key={k.id}>
              <th scope="row">{k.label}</th>
              <td>
                <KeyCell combo={keymap[k.id]} capturing={capturing === k.id} />
              </td>
              <td className="row-actions">
                {capturing === k.id ? (
                  <button onClick={cancel}>Annuler</button>
                ) : (
                  <button
                    aria-label={`Modifier : ${k.label}`}
                    disabled={capturing !== null}
                    onClick={() => {
                      setError(null);
                      setCapturing(k.id);
                    }}
                  >
                    Modifier
                  </button>
                )}
                {keymap[k.id] && (
                  <button
                    aria-label={`Désactiver : ${k.label}`}
                    disabled={capturing !== null}
                    onClick={() => save({ ...keymap, [k.id]: null })}
                  >
                    Désactiver
                  </button>
                )}
                {keymap[k.id] !== k.defaultKey && (
                  <button
                    aria-label={`Rétablir ${formatKey(k.defaultKey)} : ${k.label}`}
                    title={`Rétablir ${formatKey(k.defaultKey)}`}
                    disabled={capturing !== null}
                    onClick={() => {
                      const problem = keyProblem(keymap, k.id, k.defaultKey);
                      if (problem) setError(`${problem}.`);
                      else save({ ...keymap, [k.id]: k.defaultKey });
                    }}
                  >
                    Par défaut
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {customized && (
        <button disabled={capturing !== null} onClick={() => save(DEFAULT_KEYMAP)}>
          Rétablir toutes les touches
        </button>
      )}
    </>
  );
}

/** Adresse du site JIRA (liens vers les tickets) et compte pour l'envoi des temps. */
function JiraSettings() {
  const [saved, setSaved] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    getPreferences()
      .then((p) => {
        setSaved(p.jiraBaseUrl);
        setValue(p.jiraBaseUrl ?? "");
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);

  const save = () => {
    setError(null);
    setDone(false);
    setJiraBaseUrl(value)
      .then((p) => {
        setSaved(p.jiraBaseUrl);
        setValue(p.jiraBaseUrl ?? "");
        setDone(true);
      })
      .catch((e: unknown) => setError(String(e)));
  };

  return (
    <>
      <h2>JIRA</h2>
      <form
        className="inline-form jira-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="field grow">
          <span className="field-label">Adresse du site JIRA</span>
          <input
            type="url"
            placeholder="https://entreprise.atlassian.net"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setDone(false);
            }}
          />
        </label>
        <button type="submit" disabled={value.trim() === (saved ?? "")}>
          Enregistrer
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="muted">
        {saved ? (
          <>
            Les références comme IVLIS-123 ouvrent <code>{saved}/browse/IVLIS-123</code> dans le
            navigateur.
          </>
        ) : (
          "Renseignez l'adresse pour que les références JIRA deviennent des liens vers les tickets. Laissez vide pour les désactiver."
        )}
        {done && <span className="ok"> ✓ Enregistré</span>}
      </p>
      <JiraAccountSettings />
    </>
  );
}

/** Dossier de l'application, avec un bouton pour l'ouvrir. */
function FolderRow({
  label,
  path,
  folder,
  onError,
}: {
  label: string;
  path: string;
  folder: Folder;
  onError: (e: unknown) => void;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <code>{path}</code>{" "}
        <button className="link-button" onClick={() => openFolder(folder).catch(onError)}>
          Ouvrir
        </button>
      </dd>
    </>
  );
}

function About({ info, onError }: { info: AppInfo; onError: (e: unknown) => void }) {
  return (
    <>
      <h2>À propos</h2>
      <p>
        <strong>TimeTracking {info.version}</strong> : suivi du temps de travail. Les données
        restent sur ce PC.
      </p>
      <dl className="about">
        <FolderRow label="Données" path={info.dataDir} folder="data" onError={onError} />
        <FolderRow label="Journaux" path={info.logDir} folder="logs" onError={onError} />
        <dt>Composants</dt>
        <dd>
          Tauri {info.tauriVersion}
          {info.webviewVersion && <>, WebView {info.webviewVersion}</>}, React, FullCalendar, SQLite
        </dd>
        <dt>Licence</dt>
        <dd>MIT</dd>
      </dl>
      <p className="muted">
        Le guide d'utilisation (docs/GUIDE.md) décrit toutes les fonctions. En cas de problème,
        joignez les journaux à votre signalement.
      </p>
    </>
  );
}

export function SettingsView() {
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const options = useOptions();

  useEffect(() => {
    const fail = (e: unknown) => setError(String(e));
    getAutostart().then(setAutostartState).catch(fail);
    getAppInfo().then(setInfo).catch(fail);
  }, []);

  const fail = (e: unknown) => setError(String(e));
  const toggleAutostart = (enabled: boolean) => {
    setError(null);
    setAutostart(enabled).then(setAutostartState).catch(fail);
  };

  return (
    <section className="settings" aria-label="Réglages">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <OptionsSettings state={options} presenceSupported={info?.presenceSupported ?? true} />

      <h2>Démarrage</h2>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={autostart ?? false}
          disabled={autostart === null}
          onChange={(e) => toggleAutostart(e.target.checked)}
        />
        Lancer TimeTracking au démarrage de Windows (dans la zone de notification)
      </label>

      <GlobalShortcuts />
      <AppShortcuts />
      <JiraSettings />
      <BackupSettings state={options} />

      {info && <About info={info} onError={fail} />}
    </section>
  );
}
