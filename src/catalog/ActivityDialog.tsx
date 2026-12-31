import { useId, useState, type FormEvent } from "react";
import { ensureActivity, updateActivity, type Activity } from "../api";
import { cssColor, PALETTE } from "../calendar/colors";
import { invalidTicket, parseTicket } from "../jira/tickets";
import { sameName } from "../names";
import { detectJiraKey } from "./catalog";

interface Props {
  /** Activité à modifier, ou `null` pour en créer une. */
  activity: Activity | null;
  /** Activités existantes, pour signaler un nom déjà pris. */
  existing: Activity[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

const CUSTOM_DEFAULT = "#4f7cff";

/** Création ou modification d'une activité : nom, description, couleur. */
export function ActivityDialog({ activity, existing, onClose, onSaved }: Props) {
  const [name, setName] = useState(activity?.name ?? "");
  const [description, setDescription] = useState(activity?.description ?? "");
  const [ticket, setTicket] = useState(activity?.ticket ?? "");
  const ids = useId();
  const [color, setColor] = useState<string | null>(activity?.color ?? null);
  const [custom, setCustom] = useState(
    activity?.color?.startsWith("#") ? activity.color : CUSTOM_DEFAULT,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const jiraKey = detectJiraKey(name);
  const duplicate = existing.find(
    (a) => a.id !== activity?.id && !a.archived && sameName(a.name, name),
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Le nom est obligatoire.");
      return;
    }
    const parsedTicket = parseTicket(ticket);
    if (parsedTicket === undefined) {
      setError(invalidTicket(ticket));
      return;
    }
    if (duplicate) {
      setError(
        `Une activité nommée « ${duplicate.name} » existe déjà. Pour regrouper deux activités, utilisez « Fusionner… ».`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = activity ? activity.id : (await ensureActivity(name)).id;
      const saved = await updateActivity(id, {
        name,
        description: description.trim() || null,
        color,
        ticket: parsedTicket,
      });
      onSaved(activity ? `« ${saved.name} » modifiée` : `« ${saved.name} » créée`);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  const swatch = (value: string | null, label: string, background: string) => (
    <button
      key={label}
      type="button"
      className="color-choice"
      role="radio"
      aria-checked={color === value}
      aria-label={label}
      title={label}
      style={{ background }}
      onClick={() => setColor(value)}
    />
  );

  return (
    <div className="overlay">
      <div
        className="dialog entry-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-dialog-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <h2 id="activity-dialog-title">{activity ? "Modifier l'activité" : "Nouvelle activité"}</h2>
        <form className="entry-form" onSubmit={(e) => void submit(e)}>
          <label className="field">
            <span className="field-label">Nom</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            <span className="field-hint">
              {jiraKey ? (
                <>
                  Référence JIRA détectée : <span className="jira-key">{jiraKey}</span>
                </>
              ) : (
                "Une référence JIRA (ex. IVLIS-123) dans le nom est reconnue automatiquement."
              )}
            </span>
          </label>
          <label className="field">
            <span className="field-label">Description</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="field ticket-field">
            <label className="field-label" htmlFor={`${ids}-ticket`}>
              Ticket JIRA pour l'envoi des temps
            </label>
            <input
              id={`${ids}-ticket`}
              aria-describedby={`${ids}-ticket-hint`}
              value={ticket}
              spellCheck={false}
              placeholder={jiraKey ?? "aucun"}
              onChange={(e) => setTicket(e.target.value)}
            />
            <span className="field-hint" id={`${ids}-ticket-hint`}>
              {jiraKey
                ? `Vide : les créneaux sont envoyés sur ${jiraKey}, la référence du nom.`
                : "Pour envoyer à JIRA le temps d'une activité sans référence dans son nom (ex. IVLIS-456). Vide : hors JIRA."}
            </span>
          </div>
          <div className="field">
            <span className="field-label" id="color-label">
              Couleur
            </span>
            <div className="color-choices" role="radiogroup" aria-labelledby="color-label">
              <button
                type="button"
                className="color-choice auto"
                role="radio"
                aria-checked={color === null}
                title="Automatique"
                onClick={() => setColor(null)}
              >
                Auto
              </button>
              {PALETTE.map((p, i) => swatch(p, `Teinte ${i + 1}`, cssColor(p)))}
              <label
                className="color-custom"
                data-checked={color?.startsWith("#") ?? false}
                title="Couleur personnalisée"
              >
                <input
                  type="color"
                  aria-label="Couleur personnalisée"
                  value={custom}
                  onChange={(e) => {
                    setCustom(e.target.value);
                    setColor(e.target.value);
                  }}
                />
              </label>
            </div>
          </div>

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
              {activity ? "Enregistrer" : "Créer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
