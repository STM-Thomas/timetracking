import { createContext, useContext } from "react";
import { DEFAULT_KEYMAP, type Keymap } from "./keymap";

export interface PreferencesValue {
  keymap: Keymap;
  /** Adresse du serveur JIRA ; `null` : les références ne sont pas des liens. */
  jiraBaseUrl: string | null;
}

export const DEFAULT_PREFERENCES: PreferencesValue = { keymap: DEFAULT_KEYMAP, jiraBaseUrl: null };

export const PreferencesContext = createContext<PreferencesValue>(DEFAULT_PREFERENCES);

/** Préférences de l'utilisateur (valeurs par défaut hors de `PreferencesProvider`). */
export const usePreferences = () => useContext(PreferencesContext);
