import { useEffect, useState } from "react";
import {
  getAppInfo,
  getAutostart,
  getShortcuts,
  setAutostart,
  type AppInfo,
  type ShortcutStatus,
} from "../api";

export function SettingsView() {
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutStatus[]>([]);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fail = (e: unknown) => setError(String(e));
    getAutostart().then(setAutostartState).catch(fail);
    getShortcuts().then(setShortcuts).catch(fail);
    getAppInfo().then(setInfo).catch(fail);
  }, []);

  const toggleAutostart = (enabled: boolean) => {
    setError(null);
    setAutostart(enabled)
      .then(setAutostartState)
      .catch((e: unknown) => setError(String(e)));
  };

  return (
    <section className="settings" aria-label="Réglages">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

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

      <h2>Raccourcis clavier globaux</h2>
      <p className="muted">
        Ils fonctionnent depuis n'importe quelle application. La personnalisation arrivera dans une
        prochaine version.
      </p>
      <table className="shortcuts">
        <tbody>
          {shortcuts.map((s) => (
            <tr key={s.action}>
              <td>{s.label}</td>
              <td>
                {s.accelerator ? (
                  <kbd>{s.accelerator}</kbd>
                ) : (
                  <span className="muted">désactivé</span>
                )}
              </td>
              <td>
                {s.error ? (
                  <span className="error">⚠ {s.error}</span>
                ) : (
                  s.accelerator && <span className="ok">✓ actif</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>À propos</h2>
      {info && (
        <dl className="about">
          <dt>Version</dt>
          <dd>{info.version}</dd>
          <dt>Données</dt>
          <dd>
            <code>{info.dataDir}</code>
          </dd>
        </dl>
      )}
    </section>
  );
}
