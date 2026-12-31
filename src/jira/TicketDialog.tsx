import { useState, type FormEvent } from "react";
import { setActivityTicket, setEntryTicket, type EntryWithActivity } from "../api";
import { activityTicket, invalidTicket, parseTicket } from "./tickets";

type Scope = "activity" | "entry";

interface Props {
  item: EntryWithActivity;
  onClose: () => void;
  /** Appelé après l'enregistrement, avec sa description ; `undoable` si Ctrl+Z l'annule. */
  onSaved: (message: string, undoable: boolean) => void;
}

const slot = (item: EntryWithActivity) => {
  const start = new Date(item.entry.startedAt);
  const day = start.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const end = item.entry.endedAt ? time(new Date(item.entry.endedAt)) : "maintenant";
  return `du ${day}, ${time(start)}–${end}`;
};

/**
 * Associe un ticket JIRA à un créneau, ou à toute son activité : son temps
 * pourra alors être envoyé à JIRA.
 */
export function TicketDialog({ item, onClose, onSaved }: Props) {
  const { activity, entry } = item;
  const [scope, setScope] = useState<Scope>(entry.ticket ? "entry" : "activity");
  const [text, setText] = useState(entry.ticket ?? activity.ticket ?? activity.jiraKey ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ticket = parseTicket(text);
  const fallback = activity.jiraKey;
  const target = ticket ?? (scope === "entry" ? activityTicket(activity) : fallback);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (ticket === undefined) {
      setError(invalidTicket(text));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (scope === "activity") {
        // Le ticket propre au créneau l'emporterait sur celui de l'activité.
        if (entry.ticket) await setEntryTicket(entry.id, null);
        await setActivityTicket(activity.id, ticket === activity.jiraKey ? null : ticket);
        onSaved(
          ticket
            ? `« ${activity.name} » : temps envoyés sur ${ticket}`
            : `« ${activity.name} » n'a plus de ticket associé`,
          false,
        );
      } else {
        await setEntryTicket(entry.id, ticket);
        onSaved(ticket ? `Créneau associé à ${ticket}` : "Ticket du créneau retiré", true);
      }
      onClose();
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-dialog-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <h2 id="ticket-dialog-title">Ticket JIRA</h2>
        <form className="entry-form" onSubmit={(e) => void submit(e)}>
          <label className="field">
            <span className="field-label">Ticket</span>
            <input
              autoFocus
              value={text}
              spellCheck={false}
              placeholder="IVLIS-456"
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
            />
          </label>
          <fieldset className="choices">
            <legend>S'applique à</legend>
            <label className="checkbox">
              <input
                type="radio"
                name="ticket-scope"
                checked={scope === "activity"}
                onChange={() => setScope("activity")}
              />
              <span>
                Toute l'activité « {activity.name} »
                <span className="choice-detail">
                  tous ses créneaux, passés et à venir
                  {entry.ticket ? " (le ticket propre à ce créneau est retiré)" : ""}
                </span>
              </span>
            </label>
            <label className="checkbox">
              <input
                type="radio"
                name="ticket-scope"
                checked={scope === "entry"}
                onChange={() => setScope("entry")}
              />
              <span>
                Ce créneau seulement
                <span className="choice-detail">{slot(item)}</span>
              </span>
            </label>
          </fieldset>
          <p className="field-hint" aria-live="polite">
            {ticket === undefined
              ? invalidTicket(text)
              : target
                ? `Le temps sera envoyé sur ${target}.`
                : "Sans ticket, le temps reste hors JIRA."}
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <span className="spacer" />
            <button type="button" onClick={onClose}>
              Annuler
            </button>
            <button type="submit" className="primary" disabled={busy}>
              Enregistrer
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
