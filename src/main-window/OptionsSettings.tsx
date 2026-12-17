import { useState } from "react";
import type { Theme } from "../api";
import { LIMITS } from "../preferences/options";
import type { OptionsState } from "../preferences/useOptions";

/** Champ numérique enregistré quand on le quitte (ou avec Entrée). */
export function NumberSetting({
  label,
  value,
  limits,
  suffix,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  limits: { min: number; max: number };
  suffix: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const [invalid, setInvalid] = useState(false);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    // Valeur changée ailleurs (enregistrement, refus) : on l'affiche.
    setShown(value);
    setText(String(value));
  }

  const commit = () => {
    const n = Number(text);
    if (!Number.isInteger(n) || n < limits.min || n > limits.max) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (n !== value) onChange(n);
  };

  return (
    <span className="number-setting">
      <label>
        {label}{" "}
        <input
          type="number"
          min={limits.min}
          max={limits.max}
          step={1}
          value={text}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />{" "}
        {suffix}
      </label>
      {invalid && (
        <span className="error" role="alert">
          {" "}
          Entre {limits.min} et {limits.max}.
        </span>
      )}
    </span>
  );
}

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "Comme Windows" },
  { value: "light", label: "Clair" },
  { value: "dark", label: "Sombre" },
];

const REMINDERS = [0, 1, 2, 3, 4, 6, 8];

/** Sections Apparence, Absences et Notifications des Réglages. */
export function OptionsSettings({
  state,
  presenceSupported,
}: {
  state: OptionsState;
  presenceSupported: boolean;
}) {
  const { options, update, error } = state;
  if (!options) return null;
  const reminders = REMINDERS.includes(options.reminderHours)
    ? REMINDERS
    : [...REMINDERS, options.reminderHours].sort((a, b) => a - b);

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <h2>Apparence</h2>
      <fieldset className="choices">
        <legend>Thème</legend>
        {THEMES.map((t) => (
          <label key={t.value}>
            <input
              type="radio"
              name="theme"
              value={t.value}
              checked={options.theme === t.value}
              onChange={() => update({ theme: t.value })}
            />{" "}
            {t.label}
          </label>
        ))}
      </fieldset>

      <h2>Absences</h2>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={options.awayEnabled}
          onChange={(e) => update({ awayEnabled: e.target.checked })}
        />
        Au retour devant le PC, proposer de retirer le temps d'absence de l'activité en cours
      </label>
      <p className="setting-detail">
        <NumberSetting
          label="Absent après"
          value={options.awayMinutes}
          limits={LIMITS.awayMinutes}
          suffix="minutes sans clavier ni souris (ou dès le verrouillage de la session)"
          disabled={!options.awayEnabled}
          onChange={(awayMinutes) => update({ awayMinutes })}
        />
      </p>
      {!presenceSupported && (
        <p className="muted">La détection des absences n'est pas disponible sur ce système.</p>
      )}

      <h2>Notifications</h2>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={options.notifyOnSwitch}
          onChange={(e) => update({ notifyOnSwitch: e.target.checked })}
        />
        Signaler chaque changement d'activité fait hors de cette fenêtre (raccourci, lanceur, icône)
      </label>
      <p className="setting-detail">
        <label>
          Rappeler l'activité en cours{" "}
          <select
            value={options.reminderHours}
            onChange={(e) => update({ reminderHours: Number(e.target.value) })}
          >
            {reminders.map((h) => (
              <option key={h} value={h}>
                {h === 0 ? "jamais" : `toutes les ${h} h`}
              </option>
            ))}
          </select>
        </label>{" "}
        <span className="muted">(« Toujours sur … ? », pour ne pas oublier de l'arrêter)</span>
      </p>
    </>
  );
}
