import { useCallback, useEffect, useState } from "react";
import {
  getCurrent,
  onTrackingChanged,
  openLauncher,
  resumeLastActivity,
  setEntryNote,
  stopActivity,
  type EntryWithActivity,
} from "../api";
import { ActivityName } from "../components/ActivityName";
import { formatClock, formatTime } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";

/** Note du créneau en cours, enregistrée à la sortie du champ ou sur Entrée. */
function NoteField({ entry }: { entry: EntryWithActivity["entry"] }) {
  const [draft, setDraft] = useState(entry.note ?? "");
  const save = () => {
    if (draft.trim() !== (entry.note ?? "")) void setEntryNote(entry.id, draft.trim() || null);
  };
  return (
    <input
      className="note-field"
      aria-label="Note du créneau"
      placeholder="Ajouter une note à ce créneau…"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

function Clock({ since }: { since: string }) {
  const now = useNow(1000);
  return <span className="clock">{formatClock(now - Date.parse(since))}</span>;
}

/** Bandeau du haut : activité en cours, chronomètre et actions rapides. */
export function CurrentBar() {
  const [current, setCurrent] = useState<EntryWithActivity | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getCurrent()
      .then(setCurrent)
      .catch((e: unknown) => setError(String(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useTauriEvent(onTrackingChanged, load);

  const act = (action: () => Promise<unknown>) => {
    setError(null);
    action().catch((e: unknown) => setError(String(e)));
  };

  return (
    <section className={`current-bar${current ? " running" : ""}`} aria-label="Activité en cours">
      {current ? (
        <>
          <div className="current-main">
            <div className="current-label">
              En cours depuis {formatTime(current.entry.startedAt)}
            </div>
            <div className="current-name">
              <ActivityName activity={current.activity} link />
            </div>
            <NoteField key={current.entry.id} entry={current.entry} />
          </div>
          <Clock since={current.entry.startedAt} />
          <div className="current-actions">
            <button className="primary" onClick={() => act(stopActivity)}>
              Arrêter
            </button>
            <button onClick={() => act(openLauncher)}>Changer d'activité…</button>
          </div>
        </>
      ) : (
        <>
          <div className="current-main">
            <div className="current-name idle">Aucune activité en cours</div>
          </div>
          <div className="current-actions">
            <button className="primary" onClick={() => act(openLauncher)}>
              Démarrer une activité…
            </button>
            <button onClick={() => act(resumeLastActivity)}>Reprendre la dernière</button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
