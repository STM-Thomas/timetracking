import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  getCurrent,
  hideLauncher,
  launcherSuggestions,
  onLauncherOpened,
  onTrackingChanged,
  onWindowBlur,
  searchActivities,
  setFavorite,
  startActivity,
  startActivityByName,
  type Activity,
  type EntryWithActivity,
  type LauncherSuggestions,
} from "../api";
import { ActivityName } from "../components/ActivityName";
import { formatClock } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";

type Item =
  | { kind: "activity"; activity: Activity; section: "favorites" | "recent" | "results" }
  | { kind: "create"; name: string };

const SECTION_TITLES = { favorites: "Favoris", recent: "Récentes", results: null } as const;

/** Comparaison de noms insensible à la casse et aux espaces superflus. */
const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

function buildItems(query: string, suggestions: LauncherSuggestions, results: Activity[]): Item[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [
      ...suggestions.favorites.map((activity) => ({
        kind: "activity" as const,
        activity,
        section: "favorites" as const,
      })),
      ...suggestions.recent.map((activity) => ({
        kind: "activity" as const,
        activity,
        section: "recent" as const,
      })),
    ];
  }
  const items: Item[] = results.map((activity) => ({
    kind: "activity",
    activity,
    section: "results",
  }));
  if (!results.some((a) => sameName(a.name, trimmed))) {
    items.push({ kind: "create", name: trimmed });
  }
  return items;
}

/**
 * Lanceur rapide, affiché par le raccourci global : recherche, favoris,
 * activités récentes et création d'une activité, entièrement au clavier.
 */
export default function Launcher() {
  const [query, setQuery] = useState("");
  const [description, setDescription] = useState("");
  const [suggestions, setSuggestions] = useState<LauncherSuggestions>({
    favorites: [],
    recent: [],
  });
  const [results, setResults] = useState<Activity[]>([]);
  const [selected, setSelected] = useState(0);
  const [current, setCurrent] = useState<EntryWithActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchSeq = useRef(0);
  const now = useNow(1000);

  const refresh = useCallback(() => {
    launcherSuggestions()
      .then(setSuggestions)
      .catch((e: unknown) => setError(String(e)));
    getCurrent()
      .then(setCurrent)
      .catch(() => setCurrent(null));
  }, []);

  const search = useCallback((q: string) => {
    const seq = ++searchSeq.current;
    if (!q.trim()) {
      setResults([]);
      return;
    }
    searchActivities(q)
      .then((found) => {
        if (seq === searchSeq.current) setResults(found);
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);

  const reset = useCallback(() => {
    setQuery("");
    setDescription("");
    setSelected(0);
    setError(null);
    search("");
    refresh();
    inputRef.current?.focus();
  }, [refresh, search]);

  useEffect(() => {
    refresh();
  }, [refresh]);
  useTauriEvent(onLauncherOpened, reset);
  useTauriEvent(onTrackingChanged, refresh);
  useTauriEvent(onWindowBlur, () => void hideLauncher());

  const items = buildItems(query, suggestions, results);
  const selectedIndex = Math.min(selected, Math.max(0, items.length - 1));
  const createItem = items.find((i) => i.kind === "create");

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selectedIndex]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await hideLauncher();
    } catch (e) {
      setError(String(e));
    }
  };

  const activate = (item: Item | undefined) => {
    if (!item) return;
    if (item.kind === "activity") void run(() => startActivity(item.activity.id));
    else void run(() => startActivityByName(item.name, description.trim() || null));
  };

  const createFromQuery = () => {
    const name = query.trim();
    if (name) void run(() => startActivityByName(name, description.trim() || null));
  };

  const toggleFavorite = async (activity: Activity) => {
    try {
      const updated = await setFavorite(activity.id, activity.favoriteRank === null);
      setResults((list) => list.map((a) => (a.id === updated.id ? updated : a)));
      refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  const onQueryKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Alt+1…9 : favori n° 1…9 (code physique, indépendant du clavier AZERTY).
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (e.altKey && digit) {
      e.preventDefault();
      const favorite = suggestions.favorites[Number(digit) - 1];
      if (favorite) void run(() => startActivity(favorite.id));
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelected(Math.min(items.length - 1, selectedIndex + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelected(Math.max(0, selectedIndex - 1));
        break;
      case "Enter":
        e.preventDefault();
        if (e.shiftKey) createFromQuery();
        else activate(items[selectedIndex]);
        break;
      case "Escape":
        e.preventDefault();
        void hideLauncher();
        break;
      case "d":
      case "D": {
        const item = items[selectedIndex];
        if (e.ctrlKey && item?.kind === "activity") {
          e.preventDefault();
          void toggleFavorite(item.activity);
        }
        break;
      }
    }
  };

  const onDescriptionKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      createFromQuery();
    } else if (e.key === "Escape") {
      e.preventDefault();
      void hideLauncher();
    }
  };

  return (
    <div className="launcher">
      <input
        ref={inputRef}
        className="launcher-query"
        autoFocus
        role="combobox"
        aria-label="Activité"
        aria-expanded={items.length > 0}
        aria-controls="launcher-list"
        aria-activedescendant={items.length ? `launcher-item-${selectedIndex}` : undefined}
        placeholder="Rechercher ou créer une activité (ex. IVLIS-123 correction export)…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelected(0);
          setError(null);
          search(e.target.value);
        }}
        onKeyDown={onQueryKeyDown}
      />
      {createItem && (
        <input
          className="launcher-description"
          aria-label="Description"
          placeholder="Description de la nouvelle activité (facultative) — Tab pour la saisir"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={onDescriptionKeyDown}
        />
      )}

      {error && (
        <p className="launcher-error" role="alert">
          {error}
        </p>
      )}

      <ul id="launcher-list" className="launcher-list" role="listbox" ref={listRef}>
        {items.map((item, index) => {
          const previous = items[index - 1];
          const header =
            item.kind === "activity" &&
            (previous?.kind !== "activity" || previous.section !== item.section)
              ? SECTION_TITLES[item.section]
              : null;
          const isSelected = index === selectedIndex;
          return [
            header && (
              <li
                key={`h-${item.kind === "activity" ? item.section : ""}`}
                role="presentation"
                className="launcher-section"
              >
                {header}
              </li>
            ),
            <li
              key={item.kind === "activity" ? `a-${item.activity.id}` : "create"}
              id={`launcher-item-${index}`}
              role="option"
              aria-selected={isSelected}
              className={`launcher-item${isSelected ? " selected" : ""}`}
              onMouseMove={() => setSelected(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => activate(item)}
            >
              {item.kind === "activity" ? (
                <>
                  <span
                    className="launcher-star"
                    aria-label={item.activity.favoriteRank ? "Favori" : undefined}
                  >
                    {item.activity.favoriteRank ? "★" : ""}
                  </span>
                  <span className="launcher-main">
                    <ActivityName activity={item.activity} />
                    {item.activity.description && (
                      <span className="launcher-desc">{item.activity.description}</span>
                    )}
                  </span>
                  {current?.activity.id === item.activity.id && (
                    <span className="badge running">en cours</span>
                  )}
                  {item.section === "favorites" &&
                    (item.activity.favoriteRank ?? Infinity) <= 9 && (
                      <kbd>Alt+{item.activity.favoriteRank}</kbd>
                    )}
                </>
              ) : (
                <>
                  <span className="launcher-star">＋</span>
                  <span className="launcher-main">
                    <span>
                      Créer et démarrer « <strong>{item.name}</strong> »
                    </span>
                  </span>
                  <kbd>Maj+Entrée</kbd>
                </>
              )}
            </li>,
          ];
        })}
      </ul>

      {items.length === 0 && (
        <p className="launcher-empty">
          Tapez le nom d'une activité (ou une référence JIRA) pour la créer et la démarrer.
        </p>
      )}

      <footer className="launcher-footer">
        <span className="launcher-current">
          {current ? (
            <>
              En cours : <ActivityName activity={current.activity} />{" "}
              <span className="clock">
                {formatClock(now - Date.parse(current.entry.startedAt))}
              </span>
            </>
          ) : (
            "Aucune activité en cours"
          )}
        </span>
        <span className="launcher-hints">
          <kbd>↑↓</kbd> choisir <kbd>Entrée</kbd> démarrer <kbd>Ctrl+D</kbd> favori <kbd>Échap</kbd>{" "}
          fermer
        </span>
      </footer>
    </div>
  );
}
