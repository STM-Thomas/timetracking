import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  createEntry,
  deleteEntry,
  ensureActivity,
  splitEntry,
  updateEntry,
  type EntryWithActivity,
} from "../api";
import { formatDuration } from "../format";
import { activityTicket, invalidTicket, parseTicket } from "../jira/tickets";
import { useNow } from "../hooks/useNow";
import { sameName } from "../names";
import { ActivityPicker, type ActivityChoice } from "./ActivityPicker";
import { ConflictList } from "./ConflictList";
import {
  endsNextDay,
  floorToMinutes,
  fromFields,
  splitProposal,
  timeWithin,
  toFields,
  type EntryFields,
} from "./entryForm";

/** Créneau à modifier, ou plage horaire d'un nouveau créneau. */
export type DialogTarget =
  { kind: "edit"; item: EntryWithActivity } | { kind: "create"; start: Date; end: Date };

interface Props {
  target: DialogTarget;
  onClose: () => void;
  /** Appelé après une modification réussie, avec sa description. */
  onEdited: (message: string) => void;
}

function initialFields(target: DialogTarget): EntryFields {
  if (target.kind === "create") return toFields(target.start, target.end);
  const { startedAt, endedAt } = target.item.entry;
  return toFields(new Date(startedAt), endedAt ? new Date(endedAt) : null);
}

/**
 * Fenêtre de saisie d'un créneau : activité (existante ou nouvelle), jour,
 * heures, note ; et pour un créneau existant, suppression et scission.
 * Les chevauchements sont signalés avec la possibilité d'ajuster les voisins.
 */
export function EntryDialog({ target, onClose, onEdited }: Props) {
  const editing = target.kind === "edit" ? target.item : null;
  const wasRunning = editing !== null && editing.entry.endedAt === null;

  const [choice, setChoice] = useState<ActivityChoice>(() =>
    editing
      ? { text: editing.activity.name, activity: editing.activity }
      : { text: "", activity: null },
  );
  const [fields, setFields] = useState(() => initialFields(target));
  const [running, setRunning] = useState(wasRunning);
  const [note, setNote] = useState(editing?.entry.note ?? "");
  const [ticket, setTicket] = useState(editing?.entry.ticket ?? "");
  const ids = useId();
  const [conflicts, setConflicts] = useState<EntryWithActivity[] | null>(null);
  const [splitAt, setSplitAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const now = useNow(30_000);
  const choiceTicket =
    choice.activity && sameName(choice.activity.name, choice.text)
      ? activityTicket(choice.activity)
      : null;
  const range = fromFields(fields, running, editing?.entry);
  const duration =
    "error" in range
      ? null
      : (range.endedAt ? Date.parse(range.endedAt) : now) - Date.parse(range.startedAt);

  const setField = (name: keyof EntryFields) => (e: { target: { value: string } }) => {
    setFields((f) => ({ ...f, [name]: e.target.value }));
    setConflicts(null);
  };

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    try {
      const message = await action();
      if (message) {
        onEdited(message);
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = (adjust: boolean) =>
    run(async () => {
      if ("error" in range) throw new Error(range.error);
      const name = choice.text.trim();
      if (!name) throw new Error("Le nom de l'activité est obligatoire");
      const entryTicket = parseTicket(ticket);
      if (entryTicket === undefined) throw new Error(invalidTicket(ticket));
      const activityId =
        choice.activity && sameName(choice.activity.name, name)
          ? choice.activity.id
          : (await ensureActivity(name)).id;
      const draft = { activityId, ...range, note: note.trim() || null, ticket: entryTicket };
      const outcome = editing
        ? await updateEntry(editing.entry.id, draft, adjust)
        : await createEntry(draft, adjust);
      if (outcome.status === "conflict") {
        setConflicts(outcome.conflicts);
        return null;
      }
      return editing ? "Créneau modifié" : "Créneau ajouté";
    });

  const remove = (entry: EntryWithActivity) =>
    run(async () => {
      await deleteEntry(entry.entry.id);
      return "Créneau supprimé";
    });

  const split = (entry: EntryWithActivity, time: string) =>
    run(async () => {
      const { startedAt, endedAt } = entry.entry;
      const at = timeWithin(time, startedAt, endedAt, Date.now());
      if (!at) throw new Error("L'heure de scission doit se trouver à l'intérieur du créneau");
      await splitEntry(entry.entry.id, at);
      return "Créneau scindé";
    });

  /** Entrée (ou Ctrl+Entrée) : action principale de l'étape affichée. */
  const submit = () => {
    if (busy) return;
    if (splitAt !== null && editing) void split(editing, splitAt);
    else void save(conflicts !== null);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog entry-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-dialog-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="entry-dialog-title">{editing ? "Modifier le créneau" : "Nouveau créneau"}</h2>
        <form onSubmit={onSubmit} className="entry-form">
          <div className="field">
            <span className="field-label">Activité</span>
            <ActivityPicker
              value={choice}
              onChange={(value) => {
                setChoice(value);
                setConflicts(null);
              }}
              autoFocus={!editing}
            />
            {editing?.activity.description && (
              <span className="field-hint">{editing.activity.description}</span>
            )}
          </div>

          <div className="field-row">
            <label className="field">
              <span className="field-label">Jour</span>
              <input type="date" required value={fields.date} onChange={setField("date")} />
            </label>
            <label className="field">
              <span className="field-label">Début</span>
              <input
                type="time"
                required
                autoFocus={editing !== null}
                value={fields.start}
                onChange={setField("start")}
              />
            </label>
            <label className="field">
              <span className="field-label">Fin</span>
              {running ? (
                <input type="text" value="en cours" disabled aria-label="Fin" />
              ) : (
                <input type="time" required value={fields.end} onChange={setField("end")} />
              )}
            </label>
            <span className="field-hint duration" aria-live="polite">
              {duration !== null && duration > 0 && formatDuration(duration)}
              {!running && endsNextDay(fields) && " (fin le lendemain)"}
            </span>
          </div>

          {wasRunning && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={running}
                onChange={(e) => {
                  setRunning(e.target.checked);
                  if (!e.target.checked) {
                    const end = floorToMinutes(new Date(), 1);
                    setFields((f) => ({ ...f, end: toFields(end, end).end }));
                  }
                }}
              />
              En cours (décocher pour l'arrêter à l'heure de fin)
            </label>
          )}

          <label className="field">
            <span className="field-label">Note</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>

          <div className="field ticket-field">
            <label className="field-label" htmlFor={`${ids}-ticket`}>
              Ticket JIRA de ce créneau
            </label>
            <input
              id={`${ids}-ticket`}
              aria-describedby={`${ids}-ticket-hint`}
              value={ticket}
              spellCheck={false}
              placeholder={choiceTicket ?? "aucun"}
              onChange={(e) => setTicket(e.target.value)}
            />
            <span className="field-hint" id={`${ids}-ticket-hint`}>
              {choiceTicket
                ? `Vide : le temps est envoyé sur ${choiceTicket}, le ticket de l'activité.`
                : "Facultatif : l'activité n'a pas de ticket, ce créneau reste hors JIRA."}
            </span>
          </div>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          {conflicts ? (
            <div className="conflict" role="alert">
              <ConflictList conflicts={conflicts} />
              <div className="form-actions">
                <span className="spacer" />
                <button type="button" onClick={() => setConflicts(null)}>
                  Modifier la saisie
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  Ajuster les créneaux voisins
                </button>
              </div>
            </div>
          ) : splitAt !== null && editing ? (
            <div className="form-actions">
              <label className="inline-form">
                Scinder à
                <input
                  type="time"
                  aria-label="Heure de scission"
                  autoFocus
                  value={splitAt}
                  onChange={(e) => setSplitAt(e.target.value)}
                />
              </label>
              <span className="spacer" />
              <button type="button" onClick={() => setSplitAt(null)}>
                Retour
              </button>
              <button type="submit" className="primary" disabled={busy}>
                Scinder
              </button>
            </div>
          ) : (
            <div className="form-actions">
              {editing && (
                <>
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    onClick={() => void remove(editing)}
                  >
                    Supprimer
                  </button>
                  <button
                    type="button"
                    title="Couper ce créneau en deux"
                    onClick={() =>
                      setSplitAt(
                        splitProposal(editing.entry.startedAt, editing.entry.endedAt, Date.now()),
                      )
                    }
                  >
                    Scinder…
                  </button>
                </>
              )}
              <span className="spacer" />
              <button type="button" onClick={onClose}>
                Annuler
              </button>
              <button type="submit" className="primary" disabled={busy}>
                Enregistrer
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
