import { useCallback, useEffect, useState, type ReactNode } from "react";
import { getPreferences, onPreferencesChanged } from "../api";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { DEFAULT_PREFERENCES, PreferencesContext, type PreferencesValue } from "./context";
import { resolveKeymap } from "./keymap";
import { applyTheme, DEFAULT_OPTIONS } from "./options";

/** Charge les préférences, les tient à jour quand elles changent et applique le thème. */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<PreferencesValue>(DEFAULT_PREFERENCES);

  const load = useCallback(() => {
    getPreferences()
      .then((p) =>
        setValue({
          keymap: resolveKeymap(p.appKeys),
          jiraBaseUrl: p.jiraBaseUrl,
          options: { ...DEFAULT_OPTIONS, ...p.options },
        }),
      )
      .catch(() => {
        // Préférences illisibles : on garde les valeurs par défaut.
      });
  }, []);
  useEffect(load, [load]);
  useTauriEvent(onPreferencesChanged, load);

  const theme = value.options.theme;
  useEffect(() => applyTheme(theme), [theme]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
