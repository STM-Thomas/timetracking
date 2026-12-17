import { useCallback, useEffect, useState } from "react";
import {
  getRecovery,
  onRecoveryPending,
  onTrackingChanged,
  resolveRecovery,
  type Recovery,
  type RecoveryChoice,
} from "../api";
import { ActivityName } from "../components/ActivityName";
import { formatDateTime, formatTime, toDateTimeLocal } from "../format";
import { useTauriEvent } from "../hooks/useTauriEvent";

/**
 * Proposée quand une activité est restée en cours alors que TimeTracking ne
 * tournait plus (PC éteint ou en veille, application fermée, plantage).
 */
export function RecoveryDialog() {
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [custom, setCustom] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getRecovery()
      .then((r) => {
        setRecovery(r);
        if (r) setCustom(toDateTimeLocal(r.lastSeenAt));
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useTauriEvent(onRecoveryPending, load);
  useTauriEvent(onTrackingChanged, load);

  if (!recovery) return null;

  const choose = (choice: RecoveryChoice) => {
    setError(null);
    resolveRecovery(choice)
      .then(() => setRecovery(null))
      .catch((e: unknown) => setError(String(e)));
  };

  const customDate = custom ? new Date(custom) : null;
  const customValid = customDate !== null && !Number.isNaN(customDate.getTime());

  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="recovery-title">
        <h2 id="recovery-title">Activité restée en cours</h2>
        <p>
          « <ActivityName activity={recovery.running.activity} /> » a été démarrée{" "}
          {formatDateTime(recovery.running.entry.startedAt)} et était encore en cours quand
          TimeTracking a cessé de fonctionner, {formatDateTime(recovery.lastSeenAt)} (PC éteint ou
          en veille, application fermée…).
        </p>
        <div className="dialog-actions">
          <button
            className="primary"
            autoFocus
            onClick={() => choose({ action: "stopAt", at: recovery.lastSeenAt })}
          >
            Arrêter à {formatTime(recovery.lastSeenAt)}
          </button>
          <span className="inline-form">
            <label>
              ou à :{" "}
              <input
                type="datetime-local"
                aria-label="Autre heure de fin"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
            <button
              disabled={!customValid}
              onClick={() =>
                customDate && choose({ action: "stopAt", at: customDate.toISOString() })
              }
            >
              Arrêter à cette heure
            </button>
          </span>
          <button onClick={() => choose({ action: "keepRunning" })}>
            Non, elle a continué : la garder en cours
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
