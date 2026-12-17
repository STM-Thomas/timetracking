import type { EntryWithActivity } from "../api";
import { ConflictList } from "./ConflictList";

interface Props {
  conflicts: EntryWithActivity[];
  onAdjust: () => void;
  onCancel: () => void;
}

/** Confirmation d'un déplacement ou redimensionnement qui chevauche d'autres créneaux. */
export function ConflictDialog({ conflicts, onAdjust, onCancel }: Props) {
  return (
    <div className="overlay">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <h2 id="conflict-title">Chevauchement</h2>
        <ConflictList conflicts={conflicts} />
        <div className="form-actions">
          <span className="spacer" />
          <button onClick={onCancel}>Annuler le déplacement</button>
          <button className="primary" autoFocus onClick={onAdjust}>
            Ajuster les créneaux voisins
          </button>
        </div>
      </div>
    </div>
  );
}
