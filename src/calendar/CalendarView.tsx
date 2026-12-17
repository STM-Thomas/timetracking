import frLocale from "@fullcalendar/core/locales/fr";
import type {
  DateSelectArg,
  DateSpanApi,
  DayHeaderContentArg,
  EventClickArg,
  EventContentArg,
  EventDropArg,
  EventInput,
  EventMountArg,
} from "@fullcalendar/core";
import interactionPlugin, { type EventResizeDoneArg } from "@fullcalendar/interaction";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteEntry,
  entriesBetween,
  onTrackingChanged,
  undoEdit,
  updateEntry,
  type EditOutcome,
  type EntryWithActivity,
} from "../api";
import { ActivityName } from "../components/ActivityName";
import { Toast, type ToastMessage } from "../components/Toast";
import { formatDuration, formatTime } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { activityColor, activityTint } from "./colors";
import { ConflictDialog } from "./ConflictDialog";
import { EntryDialog, type DialogTarget } from "./EntryDialog";
import { CLICK_DURATION, defaultNewRange, floorToMinutes } from "./entryForm";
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

const MINUTE = 60_000;
/** Marge acceptée pour une fin légèrement dans le futur (magnétisme de 5 min). */
const FUTURE_TOLERANCE = 5 * MINUTE;

/** Modification refusée pour chevauchement, en attente de décision. */
interface PendingConflict {
  conflicts: EntryWithActivity[];
  adjust: () => Promise<EditOutcome>;
  revert: () => void;
}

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
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const [pending, setPending] = useState<PendingConflict | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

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

  const notify = useCallback((text: string, undoable: boolean) => {
    setToast((t) => ({ id: (t?.id ?? 0) + 1, text, undoable }));
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);
  const fail = useCallback((e: unknown) => setError(String(e)), []);

  const undo = useCallback(() => {
    undoEdit()
      .then((label) => notify(label ? `Annulé : ${label.toLowerCase()}` : "Rien à annuler", false))
      .catch(fail);
  }, [notify, fail]);

  /** Applique une modification ; en cas de chevauchement, demande quoi faire. */
  const applyEdit = useCallback(
    (attempt: (adjust: boolean) => Promise<EditOutcome>, revert: () => void) => {
      attempt(false)
        .then((outcome) => {
          if (outcome.status === "applied") notify("Créneau modifié", true);
          else setPending({ conflicts: outcome.conflicts, adjust: () => attempt(true), revert });
        })
        .catch((e: unknown) => {
          revert();
          fail(e);
        });
    },
    [notify, fail],
  );

  const removeEntry = useCallback(
    (id: number) => {
      deleteEntry(id)
        .then(() => notify("Créneau supprimé", true))
        .catch(fail);
    },
    [notify, fail],
  );

  const openCreate = useCallback(
    () => setDialog({ kind: "create", ...defaultNewRange(mode, anchor, new Date()) }),
    [mode, anchor],
  );

  // Raccourcis : ← → période, J jour, S semaine, A aujourd'hui, N nouveau
  // créneau, Ctrl+Z annuler.
  const latest = useRef({ mode, anchor, onModeChange, onAnchorChange, openCreate, undo });
  useEffect(() => {
    latest.current = { mode, anchor, onModeChange, onAnchorChange, openCreate, undo };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector("[role='dialog']")) return;
      const { mode, anchor, onModeChange, onAnchorChange, openCreate, undo } = latest.current;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const actions: Record<string, () => void> = {
        ArrowLeft: () => onAnchorChange(shiftAnchor(mode, anchor, -1)),
        ArrowRight: () => onAnchorChange(shiftAnchor(mode, anchor, 1)),
        j: () => onModeChange("day"),
        s: () => onModeChange("week"),
        a: () => onAnchorChange(new Date()),
        n: openCreate,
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
        // Le créneau en cours se modifie dans la fenêtre d'édition.
        editable: entry.endedAt !== null,
        extendedProps: { entry, activity },
      })),
    [entries, now],
  );

  const renderEvent = (arg: EventContentArg) => {
    const { entry, activity } = arg.event.extendedProps as Partial<EntryWithActivity>;
    // Aperçu d'une plage en cours de sélection : pas encore de créneau.
    if (!entry || !activity) {
      return <div className="cal-event cal-event-time">{arg.timeText}</div>;
    }
    // Pendant un déplacement, l'aperçu montre les nouvelles heures.
    const start = arg.isMirror && arg.event.start ? arg.event.start.toISOString() : entry.startedAt;
    const endIso = arg.isMirror && arg.event.end ? arg.event.end.toISOString() : entry.endedAt;
    const end = endIso ? Date.parse(endIso) : now;
    return (
      <div className="cal-event">
        <div className="cal-event-name">
          <ActivityName activity={activity} />
        </div>
        <div className="cal-event-time">
          {formatTime(start)} – {endIso ? formatTime(endIso) : "en cours"} ·{" "}
          {formatDuration(end - Date.parse(start))}
        </div>
        {entry.note && <div className="cal-event-note">{entry.note}</div>}
      </div>
    );
  };

  const onEventMount = (arg: EventMountArg) => {
    const { entry, activity } = arg.event.extendedProps as Partial<EntryWithActivity>;
    if (!entry || !activity || arg.isMirror) return;
    const lines = [
      activity.name,
      `${formatTime(entry.startedAt)} – ${entry.endedAt ? formatTime(entry.endedAt) : "en cours"}`,
      activity.description,
      entry.note,
    ];
    arg.el.title = lines.filter(Boolean).join("\n");
    // Au clavier : Entrée ouvre le créneau, Suppr le supprime.
    arg.el.tabIndex = 0;
    arg.el.setAttribute("aria-label", lines.slice(0, 2).join(", "));
    arg.el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setDialog({ kind: "edit", item: { entry, activity } });
      } else if (e.key === "Delete") {
        e.preventDefault();
        removeEntry(entry.id);
      }
    });
  };

  const onEventClick = (arg: EventClickArg) => {
    arg.jsEvent.preventDefault();
    setDialog({ kind: "edit", item: arg.event.extendedProps as EntryWithActivity });
  };

  const onEventChange = (info: EventDropArg | EventResizeDoneArg) => {
    const { entry } = info.event.extendedProps as EntryWithActivity;
    const { start, end } = info.event;
    if (!start || !end) {
      info.revert();
      return;
    }
    const draft = {
      activityId: entry.activityId,
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      note: entry.note,
    };
    applyEdit((adjust) => updateEntry(entry.id, draft, adjust), info.revert);
  };

  const onSelect = (arg: DateSelectArg) => {
    arg.view.calendar.unselect();
    const start = arg.start;
    let end = arg.end;
    if (end.getTime() - start.getTime() < 15 * MINUTE) {
      end = new Date(start.getTime() + CLICK_DURATION);
    }
    const latestEnd = floorToMinutes(new Date(), 1);
    if (end > latestEnd) end = latestEnd;
    if (end <= start) return;
    setDialog({ kind: "create", start, end });
  };

  const notInFuture = (span: DateSpanApi) => span.end.getTime() <= Date.now() + FUTURE_TOLERANCE;
  const startsInPast = (span: DateSpanApi) => span.start.getTime() < Date.now();

  const resolvePending = (adjust: boolean) => {
    if (!pending) return;
    setPending(null);
    if (!adjust) {
      pending.revert();
      return;
    }
    pending
      .adjust()
      .then((outcome) => {
        if (outcome.status === "applied") notify("Créneau modifié", true);
        else pending.revert();
      })
      .catch((e: unknown) => {
        pending.revert();
        fail(e);
      });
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
        <button title="Saisir un créneau passé (N)" onClick={openCreate}>
          + Créneau
        </button>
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
            plugins={[timeGridPlugin, interactionPlugin]}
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
            snapDuration="00:05:00"
            eventMinHeight={14}
            expandRows
            height="100%"
            events={events}
            eventContent={renderEvent}
            eventDidMount={onEventMount}
            editable
            eventResizableFromStart
            eventAllow={notInFuture}
            eventClick={onEventClick}
            eventDrop={onEventChange}
            eventResize={onEventChange}
            selectable
            selectMirror
            selectAllow={startsInPast}
            select={onSelect}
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

      {dialog && (
        <EntryDialog
          target={dialog}
          onClose={() => setDialog(null)}
          onEdited={(message) => notify(message, true)}
        />
      )}
      {pending && (
        <ConflictDialog
          conflicts={pending.conflicts}
          onAdjust={() => resolvePending(true)}
          onCancel={() => resolvePending(false)}
        />
      )}
      <Toast toast={toast} onUndo={undo} onDismiss={dismissToast} />
    </section>
  );
}
