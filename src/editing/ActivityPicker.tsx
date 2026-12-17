import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { searchActivities, type Activity } from "../api";
import { ActivityName } from "../components/ActivityName";
import { sameName } from "../names";

/** Activité choisie : `activity` est `null` tant que le texte n'en désigne pas une. */
export interface ActivityChoice {
  text: string;
  activity: Activity | null;
}

type Option = { kind: "activity"; activity: Activity } | { kind: "create"; name: string };

const MAX_OPTIONS = 8;

interface Props {
  value: ActivityChoice;
  onChange: (value: ActivityChoice) => void;
  autoFocus?: boolean;
}

/**
 * Champ de saisie d'activité avec suggestions (recherche dans le catalogue)
 * et création d'une nouvelle activité. Au clavier : ↑ ↓ pour parcourir,
 * Entrée pour choisir, Échap pour fermer la liste.
 */
export function ActivityPicker({ value, onChange, autoFocus }: Props) {
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Activity[]>([]);
  const [highlight, setHighlight] = useState(0);
  const seq = useRef(0);
  const listId = useId();

  const query = value.text;
  useEffect(() => {
    if (!open) return;
    const id = ++seq.current;
    searchActivities(query)
      .then((list) => {
        if (id === seq.current) setResults(list.slice(0, MAX_OPTIONS));
      })
      .catch(() => setResults([]));
  }, [query, open]);

  const trimmed = query.trim();
  const options: Option[] = results.map((activity) => ({ kind: "activity", activity }));
  if (trimmed && !results.some((a) => sameName(a.name, trimmed))) {
    options.push({ kind: "create", name: trimmed });
  }
  const active = Math.min(highlight, options.length - 1);

  const choose = (option: Option) => {
    onChange(
      option.kind === "activity"
        ? { text: option.activity.name, activity: option.activity }
        : { text: option.name, activity: null },
    );
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = e.key === "ArrowDown" ? 1 : -1;
      setHighlight((h) => Math.max(0, Math.min(options.length - 1, h + delta)));
    } else if (e.key === "Enter" && open && options[active]) {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const showList = open && options.length > 0;
  return (
    <div className="picker">
      <input
        type="text"
        role="combobox"
        aria-label="Activité"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        autoFocus={autoFocus}
        autoComplete="off"
        placeholder="Nom de l'activité ou référence JIRA"
        value={query}
        onChange={(e) => {
          onChange({ text: e.target.value, activity: null });
          setHighlight(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <ul id={listId} role="listbox" className="picker-list">
          {options.map((option, i) => (
            <li
              key={option.kind === "activity" ? option.activity.id : "create"}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "selected" : undefined}
              // Avant le blur du champ, qui fermerait la liste.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(option);
              }}
              onMouseMove={() => setHighlight(i)}
            >
              {option.kind === "activity" ? (
                <ActivityName activity={option.activity} />
              ) : (
                <span>
                  Nouvelle activité « <strong>{option.name}</strong> »
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
