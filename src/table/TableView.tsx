import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  entriesBetween,
  exportTable,
  onTrackingChanged,
  openLastExport,
  type EntryWithActivity,
} from "../api";
import { ActivityName } from "../components/ActivityName";
import { activityColor } from "../calendar/colors";
import { dayKey, parseDayKey } from "../calendar/period";
import { defaultNewRange } from "../editing/entryForm";
import { useEntryEditing } from "../editing/useEntryEditing";
import { formatDuration } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { dialogOpen, isTypingTarget } from "../keyboard";
import { usePreferences } from "../preferences/context";
import { formatKey, keyHint, matches } from "../preferences/keymap";
import { buildExport, exportFileName, type ExportFormat } from "./exportDoc";
import {
  buildRows,
  groupRows,
  matchesQuery,
  periodBounds,
  periodLabel,
  periodOfChoice,
  PRESETS,
  sortRows,
  totalOf,
  type GroupBy,
  type Group,
  type RangeChoice,
  type Row,
  type SortDir,
  type SortKey,
} from "./rows";

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

const dayLabel = (d: Date) =>
  d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });

const longDayLabel = (d: Date) =>
  d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

const percent = (part: number, all: number) => (all > 0 ? Math.round((part / all) * 100) : 0);

const fileNameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Colonnes triables : clic sur l'en-tête, second clic pour inverser. */
const SORTABLE: { key: SortKey; label: string; className?: string }[] = [
  { key: "date", label: "Date" },
  { key: "duration", label: "Durée", className: "num" },
  { key: "activity", label: "Activité" },
];

interface Props {
  range: RangeChoice;
  onRangeChange: (range: RangeChoice) => void;
}

/**
 * Tableau de tous les créneaux d'une période (B10) : filtre, tri,
 * regroupement avec sous-totaux, modification et export CSV ou Excel.
 */
export function TableView({ range, onRangeChange }: Props) {
  const now = useNow(30_000);
  const [entries, setEntries] = useState<EntryWithActivity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "date", dir: "asc" });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const editing = useEntryEditing((e) => setError(String(e)));
  const { openEdit, openCreate, removeEntry, notify } = editing;

  // La période ne change qu'avec le choix ou le jour courant.
  const todayKey = dayKey(new Date(now));
  const period = useMemo(() => {
    const today = parseDayKey(todayKey);
    return today ? periodOfChoice(range, today) : null;
  }, [range, todayKey]);
  const fromIso = period?.start.toISOString();
  const toIso = period?.end.toISOString();

  const load = useCallback(() => {
    if (!fromIso || !toIso) return;
    entriesBetween(fromIso, toIso)
      .then((list) => {
        setEntries(list);
        setError(null);
      })
      .catch((e: unknown) => setError(String(e)));
  }, [fromIso, toIso]);
  useEffect(() => {
    load();
  }, [load]);
  useTauriEvent(onTrackingChanged, load);

  const rows = useMemo(() => {
    if (!period) return [];
    const all = buildRows(entries, period, now).filter((r) => matchesQuery(r, query));
    return sortRows(all, sort.key, sort.dir);
  }, [entries, period, now, query, sort]);
  const total = totalOf(rows);
  const groups: Group[] | null = groupBy === "none" ? null : groupRows(rows, groupBy);

  const choosePreset = (preset: RangeChoice["preset"]) => {
    // En passant à « Personnalisée », partir de la période affichée.
    const bounds = period ? periodBounds(period) : { from: range.from, to: range.to };
    onRangeChange({
      preset,
      ...(preset === "custom" ? bounds : { from: range.from, to: range.to }),
    });
  };

  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "duration" ? "desc" : "asc" },
    );

  const toggleGroup = (key: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const createEntry = useCallback(() => {
    // Période en cours : la dernière demi-heure ; période passée : son premier jour.
    const current = !period || (now >= period.start.getTime() && now < period.end.getTime());
    const anchor = current ? new Date(now) : period.start;
    const { start, end } = defaultNewRange("day", anchor, new Date(now));
    openCreate(start, end);
  }, [period, now, openCreate]);

  const doExport = (format: ExportFormat) => {
    if (!period || exporting) return;
    setExporting(true);
    setError(null);
    exportTable(format, exportFileName(period, format), buildExport(rows))
      .then((path) => {
        if (path) {
          notify(`Exporté : ${fileNameOf(path)}`, {
            label: "Ouvrir",
            title: path,
            run: () => void openLastExport().catch((e: unknown) => setError(String(e))),
          });
        }
      })
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setExporting(false));
  };

  // Raccourcis (personnalisables) : Ctrl+F filtre, N nouveau créneau
  // (Ctrl+Z : voir useEntryEditing).
  const { keymap } = usePreferences();
  const latest = useRef({ createEntry, keymap });
  useEffect(() => {
    latest.current = { createEntry, keymap };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen()) return;
      const { createEntry, keymap } = latest.current;
      if (matches(keymap, "search", e)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (matches(keymap, "newEntry", e) && !isTypingTarget(e.target)) {
        e.preventDefault();
        createEntry();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Clavier sur une ligne : Entrée modifie, Suppr supprime, ↑ ↓ changent de ligne. */
  const onRowKeyDown = (e: ReactKeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (e.key === "Enter") {
      e.preventDefault();
      openEdit(row.item);
    } else if (matches(keymap, "deleteEntry", e)) {
      e.preventDefault();
      removeEntry(row.item.entry.id);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const focusable = [
        ...(tableRef.current?.querySelectorAll<HTMLElement>("tbody [tabindex]") ?? []),
      ];
      const index = focusable.indexOf(e.currentTarget);
      focusable[index + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    }
  };

  const renderRow = (row: Row) => {
    const { activity, entry } = row.item;
    return (
      <tr
        key={row.key}
        tabIndex={0}
        className={`entry-row${row.running ? " running" : ""}`}
        title={`Entrée ou clic : modifier${keymap.deleteEntry ? ` · ${formatKey(keymap.deleteEntry)} : supprimer` : ""}`}
        onClick={() => openEdit(row.item)}
        onKeyDown={(e) => onRowKeyDown(e, row)}
      >
        <td className="nowrap">{dayLabel(row.day)}</td>
        <td className="num">
          {clock(row.start)}
          {row.fromPreviousDay && (
            <span className="muted" title="Commencé la veille">
              {" "}
              ↤
            </span>
          )}
        </td>
        <td className="num">
          {row.running ? (
            <span className="ok">en cours</span>
          ) : row.toNextDay ? (
            <span title="Continue le lendemain">24:00</span>
          ) : (
            clock(row.end)
          )}
        </td>
        <td className="num">{formatDuration(row.duration)}</td>
        <td>
          <span className="swatch" style={{ background: activityColor(activity) }} />
          <ActivityName activity={activity} link />
        </td>
        <td className="muted clamp">{activity.description}</td>
        <td className="clamp">{entry.note}</td>
      </tr>
    );
  };

  const renderGroup = (group: Group) => {
    const open = !collapsed.has(group.key);
    const label = group.activity ? (
      <ActivityName activity={group.activity} link />
    ) : (
      <span className="first-upper">{group.day ? longDayLabel(group.day) : ""}</span>
    );
    return (
      <tbody key={group.key} className="group">
        <tr className="group-row">
          <th colSpan={3} scope="rowgroup">
            <button
              className="group-toggle"
              aria-expanded={open}
              onClick={() => toggleGroup(group.key)}
            >
              <span className="chevron" aria-hidden="true">
                {open ? "▾" : "▸"}
              </span>
              {group.activity && (
                <span className="swatch" style={{ background: activityColor(group.activity) }} />
              )}
              {label}
              <span className="muted"> · {group.rows.length}</span>
            </button>
          </th>
          <td className="num strong">{formatDuration(group.total)}</td>
          <td colSpan={3} className="muted">
            {percent(group.total, total)} %
          </td>
        </tr>
        {open && group.rows.map(renderRow)}
      </tbody>
    );
  };

  const filtered = query.trim() !== "";
  return (
    <section className="table-view" aria-label="Tableau">
      <header className="table-toolbar">
        <div className="segmented" role="group" aria-label="Période">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              aria-pressed={range.preset === p.id}
              onClick={() => choosePreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {range.preset === "custom" && (
          <span className="inline-form">
            <label>
              du{" "}
              <input
                type="date"
                aria-label="Premier jour"
                value={range.from}
                onChange={(e) => onRangeChange({ ...range, from: e.target.value })}
              />
            </label>
            <label>
              au{" "}
              <input
                type="date"
                aria-label="Dernier jour"
                value={range.to}
                onChange={(e) => onRangeChange({ ...range, to: e.target.value })}
              />
            </label>
          </span>
        )}
        <span className="spacer" />
        <button
          title={`Saisir un créneau passé${keyHint(keymap, "newEntry")}`}
          onClick={createEntry}
        >
          + Créneau
        </button>
        <div className="button-group" role="group" aria-label="Exporter">
          <button
            disabled={!period || rows.length === 0 || exporting}
            title="CSV pour Excel (séparateur point-virgule)"
            onClick={() => doExport("csv")}
          >
            Exporter CSV
          </button>
          <button
            disabled={!period || rows.length === 0 || exporting}
            title="Classeur Excel, avec synthèses par activité et par jour"
            onClick={() => doExport("xlsx")}
          >
            Exporter Excel
          </button>
        </div>
      </header>

      <div className="table-toolbar">
        <input
          ref={searchRef}
          type="search"
          className="table-search"
          aria-label="Filtrer"
          placeholder={`Filtrer : activité, JIRA, description, note${keyHint(keymap, "search")}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              setQuery("");
            }
          }}
        />
        <label className="inline-form">
          Regrouper
          <select
            aria-label="Regrouper par"
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as GroupBy)}
          >
            <option value="none">sans regroupement</option>
            <option value="activity">par activité</option>
            <option value="day">par jour</option>
          </select>
        </label>
        <span className="spacer" />
        <p className="table-summary" aria-live="polite">
          {period ? (
            <>
              <span className="first-upper">{periodLabel(period)}</span> · {rows.length} créneau
              {rows.length > 1 ? "x" : ""}
              {filtered ? " (filtrés)" : ""} · <strong>{formatDuration(total)}</strong>
            </>
          ) : (
            <span className="error">
              Période invalide : le premier jour doit précéder le dernier.
            </span>
          )}
        </p>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="table-scroll">
        <table className="entries" ref={tableRef}>
          <thead>
            <tr>
              {(
                ["date", "start", "end", "duration", "activity", "description", "note"] as const
              ).map((col) => {
                const sortable = SORTABLE.find((s) => s.key === col);
                const labels = {
                  date: "Date",
                  start: "Début",
                  end: "Fin",
                  duration: "Durée",
                  activity: "Activité",
                  description: "Description",
                  note: "Note",
                };
                const numeric = col === "start" || col === "end" || col === "duration";
                if (!sortable) {
                  return (
                    <th key={col} scope="col" className={numeric ? "num" : undefined}>
                      {labels[col]}
                    </th>
                  );
                }
                const active = sort.key === sortable.key;
                return (
                  <th
                    key={col}
                    scope="col"
                    className={numeric ? "num" : undefined}
                    aria-sort={
                      active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined
                    }
                  >
                    <button className="sort" onClick={() => toggleSort(sortable.key)}>
                      {labels[col]}
                      <span aria-hidden="true" className="sort-mark">
                        {active ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          {groups ? groups.map(renderGroup) : <tbody>{rows.map(renderRow)}</tbody>}
          <tfoot>
            <tr>
              <th colSpan={3} scope="row">
                Total
              </th>
              <td className="num strong">{formatDuration(total)}</td>
              <td colSpan={3} className="muted">
                {rows.length} créneau{rows.length > 1 ? "x" : ""}
              </td>
            </tr>
          </tfoot>
        </table>
        {period && rows.length === 0 && (
          <p className="empty-state">
            {filtered
              ? "Aucun créneau ne correspond au filtre."
              : "Aucun créneau sur cette période."}
          </p>
        )}
      </div>
      {editing.ui}
    </section>
  );
}
