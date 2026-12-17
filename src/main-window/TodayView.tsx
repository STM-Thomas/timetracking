import { useCallback, useEffect, useState } from "react";
import { entriesBetween, onTrackingChanged, type EntryWithActivity } from "../api";
import { ActivityName } from "../components/ActivityName";
import { clippedDuration, dayBounds, formatDuration, formatTime } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";

/** Créneaux du jour et total. Remplacé par la vue calendrier au lot 2. */
export function TodayView() {
  const now = useNow(30_000);
  const { from, to } = dayBounds(new Date(now));
  const [entries, setEntries] = useState<EntryWithActivity[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    entriesBetween(from, to)
      .then(setEntries)
      .catch((e: unknown) => setError(String(e)));
  }, [from, to]);
  useEffect(() => {
    load();
  }, [load]);
  useTauriEvent(onTrackingChanged, load);

  const duration = (e: EntryWithActivity) =>
    clippedDuration(e.entry.startedAt, e.entry.endedAt, now, from, to);
  const total = entries.reduce((sum, e) => sum + duration(e), 0);
  const title = new Date(now).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <section className="today" aria-label="Aujourd'hui">
      <header className="section-header">
        <h2>Aujourd'hui, {title}</h2>
        <div className="total">
          Total : <strong>{formatDuration(total)}</strong>
        </div>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {entries.length === 0 ? (
        <p className="empty">Aucune activité aujourd'hui.</p>
      ) : (
        <table className="entries">
          <thead>
            <tr>
              <th>Début</th>
              <th>Fin</th>
              <th className="num">Durée</th>
              <th>Activité</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.entry.id} className={e.entry.endedAt ? undefined : "running"}>
                <td>{formatTime(e.entry.startedAt)}</td>
                <td>
                  {e.entry.endedAt ? (
                    formatTime(e.entry.endedAt)
                  ) : (
                    <span className="badge running">en cours</span>
                  )}
                </td>
                <td className="num">{formatDuration(duration(e))}</td>
                <td>
                  <ActivityName activity={e.activity} />
                </td>
                <td className="muted">{e.entry.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
