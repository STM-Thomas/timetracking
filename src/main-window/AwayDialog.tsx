import { useCallback, useEffect, useState } from "react";
import {
  getAway,
  onAwayPending,
  onTrackingChanged,
  resolveAway,
  type AwayChoice,
  type PendingAway,
} from "../api";
import { ActivityName } from "../components/ActivityName";
import { formatDuration, formatTime } from "../format";
import { useTauriEvent } from "../hooks/useTauriEvent";

/**
 * Proposée au retour après une absence (session verrouillée, ou ni clavier
 * ni souris pendant la durée choisie dans les Réglages) alors qu'une
 * activité était en cours.
 */
export function AwayDialog() {
  const [away, setAway] = useState<PendingAway | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getAway()
      .then(setAway)
      .catch((e: unknown) => setError(String(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useTauriEvent(onAwayPending, load);
  useTauriEvent(onTrackingChanged, load);

  if (!away) return null;

  const choose = (choice: AwayChoice) => {
    setError(null);
    resolveAway(choice)
      .then(() => setAway(null))
      .catch((e: unknown) => setError(String(e)));
  };

  const from = formatTime(away.from);
  const to = formatTime(away.to);
  const duration = formatDuration(Date.parse(away.to) - Date.parse(away.from));

  return (
    <div className="overlay">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="away-title"
        aria-describedby="away-text"
      >
        <h2 id="away-title">Absence de {duration}</h2>
        <p id="away-text">
          Le PC n'a pas été utilisé de {from} à {to} (session verrouillée ou ni clavier ni souris),
          alors que « <ActivityName activity={away.running.activity} /> » était en cours. Ce temps
          doit-il lui être compté ?
        </p>
        <div className="dialog-actions">
          <button className="primary" autoFocus onClick={() => choose("remove")}>
            Retirer ces {duration}
          </button>
          <button onClick={() => choose("stop")}>Arrêter l'activité à {from}</button>
          <button onClick={() => choose("keep")}>Garder ce temps</button>
        </div>
        <p className="small">
          « Retirer » arrête l'activité à {from} et la reprend à {to}.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
