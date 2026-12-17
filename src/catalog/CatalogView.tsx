import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteActivity,
  getCatalog,
  getShortcuts,
  onTrackingChanged,
  reorderFavorites,
  setArchived,
  setFavorite,
  type Activity,
  type CatalogItem,
  type ShortcutStatus,
} from "../api";
import { activityColor } from "../calendar/colors";
import { ActivityName } from "../components/ActivityName";
import { Toast, type ToastAction, type ToastMessage } from "../components/Toast";
import { formatDuration } from "../format";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { dialogOpen } from "../keyboard";
import { usePreferences } from "../preferences/context";
import { formatKey, keyHint, matches } from "../preferences/keymap";
import { ActivityDialog } from "./ActivityDialog";
import {
  favoritesOf,
  formatLastUsed,
  matchesCatalog,
  moveFavorite,
  sortCatalog,
  type CatalogSort,
} from "./catalog";
import { MergeDialog } from "./MergeDialog";

const SORTS: { key: CatalogSort; label: string; className?: string }[] = [
  { key: "name", label: "Activité" },
  { key: "total", label: "Temps total", className: "num" },
  { key: "lastUsed", label: "Dernière utilisation" },
];

type Dialog = { kind: "edit"; activity: Activity | null } | { kind: "merge"; item: CatalogItem };

/**
 * Catalogue de toutes les activités (besoin B8) : temps passé, favoris et
 * leur ordre, couleur, renommage, archivage, fusion des doublons.
 */
export function CatalogView() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [shortcuts, setShortcuts] = useState<ShortcutStatus[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [sort, setSort] = useState<CatalogSort>("lastUsed");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const favoritesRef = useRef<HTMLOListElement>(null);
  const { keymap } = usePreferences();

  const load = useCallback(() => {
    getCatalog()
      .then((list) => {
        setItems(list);
        setLoaded(true);
      })
      .catch((e: unknown) => setError(String(e)));
    getShortcuts()
      .then(setShortcuts)
      .catch(() => {
        // Sans les raccourcis, les favoris s'affichent simplement sans eux.
      });
  }, []);
  useEffect(load, [load]);
  useTauriEvent(onTrackingChanged, load);

  const notify = (text: string, action?: ToastAction) =>
    setToast((t) => ({ id: (t?.id ?? 0) + 1, text, action }));
  const dismiss = useCallback(() => setToast(null), []);
  const fail = (e: unknown) => setError(String(e));
  const run = (promise: Promise<unknown>, message?: string, action?: ToastAction) => {
    setError(null);
    promise
      .then(() => {
        if (message) notify(message, action);
        load();
      })
      .catch(fail);
  };

  // Ctrl+F (personnalisable) : rechercher.
  const latestKeymap = useRef(keymap);
  useEffect(() => {
    latestKeymap.current = keymap;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen() || !matches(latestKeymap.current, "search", e)) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const favorites = useMemo(() => favoritesOf(items), [items]);
  const archivedCount = items.filter((i) => i.activity.archived).length;
  const visible = useMemo(
    () =>
      sortCatalog(
        items.filter((i) => (showArchived || !i.activity.archived) && matchesCatalog(i, query)),
        sort,
      ),
    [items, showArchived, query, sort],
  );
  const total = visible.reduce((sum, i) => sum + i.totalSeconds, 0);

  const favoriteShortcut = (rank: number) =>
    shortcuts.find((s) => s.action === `favorite${rank}`)?.accelerator ?? null;

  const move = (index: number, delta: number) => {
    const ids = moveFavorite(favorites, index, delta);
    if (!ids) return;
    setError(null);
    reorderFavorites(ids)
      .then(() => {
        load();
        // Garder le focus sur l'élément déplacé, pour enchaîner au clavier.
        requestAnimationFrame(() => {
          const rows = favoritesRef.current?.querySelectorAll<HTMLElement>("li");
          rows?.[index + delta]?.focus();
        });
      })
      .catch(fail);
  };

  const toggleFavorite = (activity: Activity) => {
    const favorite = activity.favoriteRank === null;
    run(
      setFavorite(activity.id, favorite),
      favorite
        ? `« ${activity.name} » ajoutée aux favoris`
        : `« ${activity.name} » retirée des favoris`,
    );
  };

  const toggleArchived = (activity: Activity) => {
    const archived = !activity.archived;
    run(
      setArchived(activity.id, archived),
      archived ? `« ${activity.name} » archivée` : `« ${activity.name} » ressortie des archives`,
      archived ? { label: "Annuler", run: () => run(setArchived(activity.id, false)) } : undefined,
    );
  };

  const remove = (activity: Activity) =>
    run(deleteActivity(activity.id), `« ${activity.name} » supprimée`);

  const closeDialog = (message?: string) => {
    setDialog(null);
    if (message) notify(message);
    load();
  };

  return (
    <section className="catalog-view" aria-label="Activités">
      <div className="toolbar">
        <input
          ref={searchRef}
          type="search"
          className="table-search"
          aria-label="Rechercher une activité"
          placeholder={`Rechercher : nom, JIRA, description${keyHint(keymap, "search")}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              setQuery("");
            }
          }}
        />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Afficher les archivées ({archivedCount})
        </label>
        <span className="spacer" />
        <button onClick={() => setDialog({ kind: "edit", activity: null })}>
          + Nouvelle activité
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="catalog-body">
        <aside className="favorites-panel" aria-labelledby="favorites-title">
          <h2 id="favorites-title">Favoris</h2>
          <p className="muted small">
            L'ordre donne les raccourcis globaux et les touches Alt+1 à Alt+9 du lanceur.
          </p>
          {favorites.length === 0 ? (
            <p className="muted">Aucun favori : cliquez sur ☆ dans la liste.</p>
          ) : (
            <ol className="favorites" ref={favoritesRef}>
              {favorites.map((activity, index) => {
                const shortcut = favoriteShortcut(index + 1);
                return (
                  <li
                    key={activity.id}
                    tabIndex={0}
                    aria-label={`${index + 1}. ${activity.name}`}
                    onKeyDown={(e) => {
                      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
                        e.preventDefault();
                        move(index, e.key === "ArrowUp" ? -1 : 1);
                      }
                    }}
                  >
                    <span className="favorite-rank">{index + 1}</span>
                    <span className="favorite-name">
                      <span className="swatch" style={{ background: activityColor(activity) }} />
                      <ActivityName activity={activity} />
                      {shortcut && index < 9 && (
                        <>
                          <br />
                          <kbd>{formatKey(shortcut)}</kbd>
                        </>
                      )}
                    </span>
                    <span className="favorite-buttons">
                      <button
                        className="icon"
                        aria-label={`Monter « ${activity.name} »`}
                        title="Monter (Alt+↑)"
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        className="icon"
                        aria-label={`Descendre « ${activity.name} »`}
                        title="Descendre (Alt+↓)"
                        disabled={index === favorites.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        ↓
                      </button>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </aside>

        <div className="catalog-list">
          <p className="table-summary">
            {visible.length} activité{visible.length > 1 ? "s" : ""}
            {query ? " trouvée" + (visible.length > 1 ? "s" : "") : ""} ·{" "}
            <strong>{formatDuration(total * 1000)}</strong>
          </p>
          <div className="table-scroll">
            <table className="entries catalog">
              <thead>
                <tr>
                  <th scope="col" aria-label="Favori" />
                  {SORTS.map((s) => (
                    <th
                      key={s.key}
                      scope="col"
                      className={s.className}
                      aria-sort={
                        sort === s.key ? (s.key === "name" ? "ascending" : "descending") : undefined
                      }
                    >
                      <button className="sort" onClick={() => setSort(s.key)}>
                        {s.label}
                        {sort === s.key && (
                          <span className="sort-mark"> {s.key === "name" ? "▲" : "▼"}</span>
                        )}
                      </button>
                    </th>
                  ))}
                  <th scope="col" className="num">
                    Créneaux
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const { activity } = item;
                  const favorite = activity.favoriteRank !== null;
                  return (
                    <tr key={activity.id} className={activity.archived ? "archived" : undefined}>
                      <td>
                        <button
                          className="icon star"
                          aria-pressed={favorite}
                          aria-label={
                            favorite
                              ? `Retirer « ${activity.name} » des favoris`
                              : `Ajouter « ${activity.name} » aux favoris`
                          }
                          title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
                          disabled={activity.archived}
                          onClick={() => toggleFavorite(activity)}
                        >
                          {favorite ? "★" : "☆"}
                        </button>
                      </td>
                      <td>
                        <span className="swatch" style={{ background: activityColor(activity) }} />
                        <ActivityName activity={activity} link />
                        {activity.archived && <span className="badge">archivée</span>}
                        {activity.description && (
                          <div className="muted small clamp">{activity.description}</div>
                        )}
                      </td>
                      <td className="num">{formatDuration(item.totalSeconds * 1000)}</td>
                      <td>{formatLastUsed(activity.lastUsedAt)}</td>
                      <td className="num">{item.entryCount}</td>
                      <td className="row-actions">
                        <button onClick={() => setDialog({ kind: "edit", activity })}>
                          Modifier…
                        </button>
                        <button onClick={() => setDialog({ kind: "merge", item })}>
                          Fusionner…
                        </button>
                        <button onClick={() => toggleArchived(activity)}>
                          {activity.archived ? "Désarchiver" : "Archiver"}
                        </button>
                        {item.entryCount === 0 && (
                          <button className="danger" onClick={() => remove(activity)}>
                            Supprimer
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {loaded && visible.length === 0 && (
              <p className="empty-state">
                {items.length === 0
                  ? "Aucune activité pour l'instant : elles apparaissent ici dès qu'on en démarre une."
                  : "Aucune activité ne correspond."}
              </p>
            )}
          </div>
        </div>
      </div>

      {dialog?.kind === "edit" && (
        <ActivityDialog
          activity={dialog.activity}
          existing={items.map((i) => i.activity)}
          onClose={() => setDialog(null)}
          onSaved={closeDialog}
        />
      )}
      {dialog?.kind === "merge" && (
        <MergeDialog
          source={dialog.item}
          items={items}
          onClose={() => setDialog(null)}
          onMerged={closeDialog}
        />
      )}
      <Toast toast={toast} onDismiss={dismiss} />
    </section>
  );
}
