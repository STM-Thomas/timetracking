import type { EntryWithActivity } from "../api";
import { ActivityName } from "../components/ActivityName";
import { formatTime } from "../format";

/** Créneaux qu'une modification chevaucherait, et ce que fera l'ajustement. */
export function ConflictList({ conflicts }: { conflicts: EntryWithActivity[] }) {
  return (
    <>
      <p>
        {conflicts.length > 1 ? "Ces créneaux chevauchent" : "Ce créneau chevauche"} la saisie :
      </p>
      <ul className="conflict-list">
        {conflicts.map(({ entry, activity }) => (
          <li key={entry.id}>
            <span className="conflict-time">
              {formatTime(entry.startedAt)} –{" "}
              {entry.endedAt ? formatTime(entry.endedAt) : "en cours"}
            </span>{" "}
            <ActivityName activity={activity} />
          </li>
        ))}
      </ul>
      <p className="muted">
        Les ajuster les raccourcit, les coupe ou les supprime pour faire la place. Ctrl+Z annule.
      </p>
    </>
  );
}
