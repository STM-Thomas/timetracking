import { useMemo, useState } from "react";
import { mergeActivities, type CatalogItem } from "../api";
import { activityColor } from "../calendar/colors";
import { ActivityName } from "../components/ActivityName";
import { formatDuration } from "../format";
import { matchesCatalog, sortCatalog } from "./catalog";

interface Props {
  /** Doublon à fusionner (il sera supprimé). */
  source: CatalogItem;
  items: CatalogItem[];
  onClose: () => void;
  onMerged: (message: string) => void;
}

/**
 * Fusion d'un doublon dans une autre activité : ses créneaux sont rattachés
 * à l'activité choisie, puis il est supprimé.
 */
export function MergeDialog({ source, items, onClose, onMerged }: Props) {
  const [query, setQuery] = useState("");
  const [targetId, setTargetId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const candidates = useMemo(
    () =>
      sortCatalog(
        items.filter((i) => i.activity.id !== source.activity.id && matchesCatalog(i, query)),
        "lastUsed",
      ),
    [items, source, query],
  );
  const target = items.find((i) => i.activity.id === targetId) ?? null;

  const merge = () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    mergeActivities(target.activity.id, [source.activity.id])
      .then((merged) => onMerged(`« ${source.activity.name} » fusionnée dans « ${merged.name} »`))
      .catch((e: unknown) => {
        setError(String(e));
        setBusy(false);
      });
  };

  const count = source.entryCount;
  return (
    <div className="overlay">
      <div
        className="dialog merge-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="merge-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <h2 id="merge-title">
          Fusionner « <ActivityName activity={source.activity} /> »
        </h2>
        <p className="muted">
          Choisissez l'activité à conserver.{" "}
          {count > 0
            ? `${count === 1 ? "Le créneau" : `Les ${count} créneaux`} de « ${source.activity.name} » (${formatDuration(source.totalSeconds * 1000)}) lui ${count === 1 ? "sera rattaché" : "seront rattachés"}`
            : `« ${source.activity.name} » n'a aucun créneau`}
          , puis « {source.activity.name} » sera supprimée.
        </p>
        <input
          type="search"
          aria-label="Rechercher l'activité à conserver"
          placeholder="Rechercher l'activité à conserver"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Entrée : choisir la première activité trouvée.
            const first = candidates[0];
            if (e.key === "Enter" && first) {
              e.preventDefault();
              setTargetId(first.activity.id);
            }
          }}
        />
        <ul className="merge-list" role="listbox" aria-label="Activité à conserver">
          {candidates.map(({ activity, totalSeconds }) => (
            <li
              key={activity.id}
              role="option"
              aria-selected={activity.id === targetId}
              tabIndex={0}
              onClick={() => setTargetId(activity.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setTargetId(activity.id);
                }
              }}
            >
              <span className="swatch" style={{ background: activityColor(activity) }} />
              <ActivityName activity={activity} />
              {activity.archived && <span className="badge">archivée</span>}
              <span className="spacer" />
              <span className="muted num">{formatDuration(totalSeconds * 1000)}</span>
            </li>
          ))}
          {candidates.length === 0 && <li className="muted">Aucune activité trouvée.</li>}
        </ul>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="muted merge-summary">
          {target ? (
            <>
              Conserver « <ActivityName activity={target.activity} /> ». Cette fusion ne peut pas
              être annulée.
            </>
          ) : (
            "Aucune activité choisie."
          )}
        </p>
        <div className="form-actions">
          <span className="spacer" />
          <button onClick={onClose}>Annuler</button>
          <button className="danger" disabled={!target || busy} onClick={merge}>
            Fusionner
          </button>
        </div>
      </div>
    </div>
  );
}
