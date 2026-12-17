import { useCallback, useEffect, useState } from "react";
import {
  backupNow,
  listBackups,
  openFolder,
  restoreBackup,
  type BackupFile,
  type Backups,
} from "../api";
import { formatSize } from "../format";
import { LIMITS } from "../preferences/options";
import type { OptionsState } from "../preferences/useOptions";
import { backupLabel } from "./backupLabel";
import { NumberSetting } from "./OptionsSettings";

/** Restauration à confirmer : un fichier de la liste, ou à choisir (`null`). */
type Pending = { file: BackupFile | null };

export function BackupSettings({ state }: { state: OptionsState }) {
  const { options, update } = state;
  const [backups, setBackups] = useState<Backups | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    listBackups()
      .then(setBackups)
      .catch((e: unknown) => setError(String(e)));
  }, []);
  useEffect(load, [load]);

  const run = <T,>(action: () => Promise<T>, done: (value: T) => void) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    action()
      .then(done)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => {
        setBusy(false);
        load();
      });
  };

  const save = () =>
    run(backupNow, (path) => {
      if (path) setMessage(`✓ Données sauvegardées dans ${path}`);
    });

  const restore = (file: BackupFile | null) => {
    setPending(null);
    run(
      () => restoreBackup(file?.path ?? null),
      (restored) => {
        if (restored) {
          setMessage(
            `✓ Données restaurées${file ? ` (sauvegarde du ${backupLabel(file)})` : ""}. Les données remplacées ont été copiées dans le dossier des sauvegardes.`,
          );
        }
      },
    );
  };

  return (
    <>
      <h2>Sauvegardes</h2>
      {options && (
        <p>
          Une copie des données est faite chaque jour.{" "}
          <NumberSetting
            label="Conserver les"
            value={options.backupKeep}
            limits={LIMITS.backupKeep}
            suffix="dernières copies quotidiennes."
            onChange={(backupKeep) => update({ backupKeep })}
          />
        </p>
      )}

      {backups && backups.files.length > 0 ? (
        <table className="backups" aria-label="Sauvegardes disponibles">
          <thead>
            <tr>
              <th scope="col">Sauvegarde</th>
              <th scope="col" className="num">
                Taille
              </th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {backups.files.map((f) => (
              <tr key={f.path}>
                <td className={f.date ? "date" : undefined} title={f.path}>
                  {backupLabel(f)}
                </td>
                <td className="num">{formatSize(f.size)}</td>
                <td className="row-actions">
                  <button disabled={busy} onClick={() => setPending({ file: f })}>
                    Restaurer…
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        backups && <p className="muted">Aucune sauvegarde pour le moment.</p>
      )}

      <p className="button-row">
        <button disabled={busy} onClick={save}>
          Sauvegarder maintenant…
        </button>
        <button disabled={busy} onClick={() => setPending({ file: null })}>
          Restaurer depuis un fichier…
        </button>
        <button onClick={() => openFolder("backups").catch((e: unknown) => setError(String(e)))}>
          Ouvrir le dossier
        </button>
      </p>
      {message && (
        <p className="ok" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {pending && (
        <div className="overlay">
          <div
            className="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="restore-title"
            aria-describedby="restore-text"
            onKeyDown={(e) => {
              if (e.key === "Escape") setPending(null);
            }}
          >
            <h2 id="restore-title">Restaurer une sauvegarde</h2>
            <p id="restore-text">
              {pending.file
                ? `Toutes les données actuelles (créneaux, activités, réglages) seront remplacées par celles de la sauvegarde du ${backupLabel(pending.file)}.`
                : "Toutes les données actuelles (créneaux, activités, réglages) seront remplacées par celles du fichier que vous allez choisir."}{" "}
              Une copie des données actuelles est faite avant, dans le dossier des sauvegardes.
            </p>
            <div className="dialog-actions">
              <button className="danger" onClick={() => restore(pending.file)}>
                {pending.file ? "Restaurer" : "Choisir le fichier…"}
              </button>
              <button autoFocus onClick={() => setPending(null)}>
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
