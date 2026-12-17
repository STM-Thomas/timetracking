import frLocale from "@fullcalendar/core/locales/fr";
import type {
  DayHeaderContentArg,
  EventContentArg,
  EventInput,
  EventMountArg,
} from "@fullcalendar/core";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { entriesBetween, onTrackingChanged, type EntryWithActivity } from "../api";
import { ActivityName } from "../components/ActivityName";
import { formatDuration, formatTime } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { activityColor, activityTint } from "./colors";
import {
  breakdownByActivity,
  dayKey,
  hourToTime,
  parseDayKey,
  periodOf,
  periodTitle,
  scrollHour,
  shiftAnchor,
  totalsByDay,
  visibleHours,
  type ViewMode,
} from "./period";
import { PeriodSummary } from "./PeriodSummary";

const VIEWS: Record<ViewMode, string> = { day: "timeGridDay", week: "timeGridWeek" };

/** Raccourcis clavier internes : ignorés pendant la saisie ou sous un dialogue. */
function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [contenteditable='true']") !== null
  );
}

interface Props {
  mode: ViewMode;
  anchor: Date;
  onModeChange: (mode: ViewMode) => void;
  onAnchorChange: (anchor: Date) => void;
}

/**
 * Vues Jour et Semaine (et semaines passées) façon calendrier, avec le total
 * de chaque jour dans son en-tête et un récapitulatif de la période.
 */
export function CalendarView({ mode, anchor, onModeChange, onAnchorChange }: Props) {
  const calendarRef = useRef<FullCalendar>(null);
  const now = useNow(30_000);
  const [entries, setEntries] = useState<EntryWithActivity[]>([]);
  const [error, setError] = useState<string | null>(null);

  const period = useMemo(() => periodOf(mode, anchor), [mode, anchor]);
  const fromIso = period.start.toISOString();
  const toIso = period.end.toISOString();

  const load = useCallback(() => {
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

  // FullCalendar garde sa propre date : on la synchronise avec la nôtre.
  useEffect(() => {
    calendarRef.current?.getApi().changeView(VIEWS[mode], anchor);
  }, [mode, anchor]);

  // Raccourcis : ← → période, J jour, S semaine, A aujourd'hui.
  const latest = useRef({ mode, anchor, onModeChange, onAnchorChange });
  useEffect(() => {
    latest.current = { mode, anchor, onModeChange, onAnchorChange };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || isTypingTarget(e.target)) return;
      if (document.querySelector("[role='dialog']")) return;
      const { mode, anchor, onModeChange, onAnchorChange } = latest.current;
      const actions: Record<string, () => void> = {
        ArrowLeft: () => onAnchorChange(shiftAnchor(mode, anchor, -1)),
        ArrowRight: () => onAnchorChange(shiftAnchor(mode, anchor, 1)),
        j: () => onModeChange("day"),
        s: () => onModeChange("week"),
        a: () => onAnchorChange(new Date()),
      };
      const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const dayTotals = useMemo(() => totalsByDay(entries, period, now), [entries, period, now]);
  const breakdown = useMemo(
    () => breakdownByActivity(entries, period, now),
    [entries, period, now],
  );
  const total = [...dayTotals.values()].reduce((a, b) => a + b, 0);
  const hours = useMemo(() => visibleHours(entries, period, now), [entries, period, now]);
  const scrollTo = useMemo(() => scrollHour(entries, period), [entries, period]);

  // Après un changement de période ou de plage horaire, revenir au début de journée.
  useEffect(() => {
    calendarRef.current?.getApi().scrollToTime(hourToTime(Math.max(scrollTo, hours.min)));
  }, [scrollTo, hours.min, hours.max, mode, anchor]);

  const events: EventInput[] = useMemo(
    () =>
      entries.map(({ entry, activity }) => ({
        id: String(entry.id),
        title: activity.name,
        start: entry.startedAt,
        end: entry.endedAt ?? new Date(Math.max(now, Date.parse(entry.startedAt) + 60_000)),
        backgroundColor: activityTint(activity),
        borderColor: activityColor(activity),
        textColor: "var(--fg)",
        classNames: entry.endedAt ? [] : ["running"],
        extendedProps: { entry, activity },
      })),
    [entries, now],
  );

  const renderEvent = (arg: EventContentArg) => {
    const { entry, activity } = arg.event.extendedProps as EntryWithActivity;
    const end = entry.endedAt ? Date.parse(entry.endedAt) : now;
    return (
      <div className="cal-event">
        <div className="cal-event-name">
          <ActivityName activity={activity} />
        </div>
        <div className="cal-event-time">
          {formatTime(entry.startedAt)} – {entry.endedAt ? formatTime(entry.endedAt) : "en cours"} ·{" "}
          {formatDuration(end - Date.parse(entry.startedAt))}
        </div>
        {entry.note && <div className="cal-event-note">{entry.note}</div>}
      </div>
    );
  };

  const onEventMount = (arg: EventMountArg) => {
    const { entry, activity } = arg.event.extendedProps as EntryWithActivity;
    const lines = [
      activity.name,
      `${formatTime(entry.startedAt)} – ${entry.endedAt ? formatTime(entry.endedAt) : "en cours"}`,
      activity.description,
      entry.note,
    ];
    arg.el.title = lines.filter(Boolean).join("\n");
  };

  const renderDayHeader = (arg: DayHeaderContentArg) => {
    const label =
      mode === "day"
        ? arg.date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })
        : arg.date.toLocaleDateString("fr-FR", {
            weekday: "short",
            day: "2-digit",
            month: "2-digit",
          });
    const dayTotal = dayTotals.get(dayKey(arg.date)) ?? 0;
    return (
      <div className="day-header" aria-label={`${label} : ${formatDuration(dayTotal)}`}>
        <span className="day-label">{label}</span>
        <span className={`day-total${dayTotal === 0 ? " zero" : ""}`}>
          {formatDuration(dayTotal)}
        </span>
      </div>
    );
  };

  return (
    <section className="calendar-view" aria-label="Calendrier">
      <header className="calendar-toolbar">
        <div className="button-group">
          <button
            aria-label={mode === "day" ? "Jour précédent" : "Semaine précédente"}
            title="Période précédente (←)"
            onClick={() => onAnchorChange(shiftAnchor(mode, anchor, -1))}
          >
            ‹
          </button>
          <button title="Aujourd'hui (A)" onClick={() => onAnchorChange(new Date())}>
            Aujourd'hui
          </button>
          <button
            aria-label={mode === "day" ? "Jour suivant" : "Semaine suivante"}
            title="Période suivante (→)"
            onClick={() => onAnchorChange(shiftAnchor(mode, anchor, 1))}
          >
            ›
          </button>
        </div>
        <h2 className="calendar-title">{periodTitle(mode, period)}</h2>
        <label className="goto">
          Aller au{" "}
          <input
            type="date"
            aria-label="Aller à la date"
            value={dayKey(anchor)}
            onChange={(e) => {
              const d = parseDayKey(e.target.value);
              if (d) onAnchorChange(d);
            }}
          />
        </label>
        <div className="segmented" role="group" aria-label="Affichage">
          <button
            aria-pressed={mode === "day"}
            title="Vue Jour (J)"
            onClick={() => onModeChange("day")}
          >
            Jour
          </button>
          <button
            aria-pressed={mode === "week"}
            title="Vue Semaine (S)"
            onClick={() => onModeChange("week")}
          >
            Semaine
          </button>
        </div>
      </header>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="calendar-body">
        <div className="calendar-grid">
          <FullCalendar
            ref={calendarRef}
            plugins={[timeGridPlugin]}
            initialView={VIEWS[mode]}
            initialDate={anchor}
            headerToolbar={false}
            locale={frLocale}
            firstDay={1}
            allDaySlot={false}
            nowIndicator
            slotMinTime={hourToTime(hours.min)}
            slotMaxTime={hourToTime(hours.max)}
            slotDuration="00:30:00"
            slotLabelInterval="01:00"
            scrollTime={hourToTime(scrollTo)}
            eventMinHeight={14}
            expandRows
            height="100%"
            events={events}
            eventContent={renderEvent}
            eventDidMount={onEventMount}
            dayHeaderContent={renderDayHeader}
            navLinks={mode === "week"}
            navLinkDayClick={(date) => {
              onAnchorChange(date);
              onModeChange("day");
            }}
          />
        </div>
        <PeriodSummary mode={mode} total={total} breakdown={breakdown} />
      </div>
    </section>
  );
}
