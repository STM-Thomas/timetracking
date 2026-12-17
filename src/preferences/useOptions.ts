import { useCallback, useEffect, useState } from "react";
import { getPreferences, setOptions, type Options } from "../api";
import { DEFAULT_OPTIONS } from "./options";

export interface OptionsState {
  /** `null` tant que les options ne sont pas chargées. */
  options: Options | null;
  update: (patch: Partial<Options>) => void;
  error: string | null;
}

/**
 * Options générales, partagées par plusieurs sections des Réglages : chaque
 * modification est enregistrée aussitôt (l'objet complet est envoyé, il ne
 * doit donc exister qu'une copie de ces options à l'écran).
 */
export function useOptions(): OptionsState {
  const [options, setState] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPreferences()
      .then((p) => setState({ ...DEFAULT_OPTIONS, ...p.options }))
      .catch((e: unknown) => setError(String(e)));
  }, []);

  const update = useCallback(
    (patch: Partial<Options>) => {
      if (!options) return;
      setError(null);
      const next = { ...options, ...patch };
      setState(next);
      setOptions(next)
        .then((p) => setState(p.options))
        .catch((e: unknown) => {
          setState(options);
          setError(String(e));
        });
    },
    [options],
  );

  return { options, update, error };
}
