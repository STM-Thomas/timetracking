import { createContext, useContext } from "react";
import type { Options } from "../api";
import { DEFAULT_KEYMAP, type Keymap } from "./keymap";
import { DEFAULT_OPTIONS } from "./options";

export interface PreferencesValue {
  keymap: Keymap;
  /** Adresse du serveur JIRA ; `null` : les références ne sont pas des liens. */
  jiraBaseUrl: string | null;
  options: Options;
}

export const DEFAULT_PREFERENCES: PreferencesValue = {
  keymap: DEFAULT_KEYMAP,
  jiraBaseUrl: null,
  options: DEFAULT_OPTIONS,
};

export const PreferencesContext = createContext<PreferencesValue>(DEFAULT_PREFERENCES);

/** Préférences de l'utilisateur (valeurs par défaut hors de `PreferencesProvider`). */
export const usePreferences = () => useContext(PreferencesContext);
