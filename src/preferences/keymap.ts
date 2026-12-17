/**
 * Touches et combinaisons : raccourcis internes de la fenêtre principale
 * (personnalisables) et saisie des raccourcis globaux.
 *
 * Une touche interne s'écrit comme `Ctrl+Z`, `J`, `ArrowLeft` ou `Delete` :
 * modificateurs (Ctrl, Alt, Shift) puis la touche (`KeyboardEvent.key`, en
 * majuscule pour un caractère). Pour un caractère, Maj n'est pas noté : il
 * est déjà pris en compte par le caractère obtenu.
 */

export type AppKeyAction =
  | "dayView"
  | "weekView"
  | "previous"
  | "next"
  | "today"
  | "newEntry"
  | "tableTab"
  | "catalogTab"
  | "search"
  | "deleteEntry"
  | "undo";

export interface AppKeyDef {
  id: AppKeyAction;
  label: string;
  defaultKey: string;
}

export const APP_KEYS: readonly AppKeyDef[] = [
  { id: "dayView", label: "Calendrier, vue Jour", defaultKey: "J" },
  { id: "weekView", label: "Calendrier, vue Semaine", defaultKey: "S" },
  { id: "previous", label: "Calendrier : période précédente", defaultKey: "ArrowLeft" },
  { id: "next", label: "Calendrier : période suivante", defaultKey: "ArrowRight" },
  { id: "today", label: "Calendrier : revenir à aujourd'hui", defaultKey: "A" },
  { id: "tableTab", label: "Ouvrir le tableau", defaultKey: "T" },
  { id: "catalogTab", label: "Ouvrir le catalogue des activités", defaultKey: "C" },
  { id: "newEntry", label: "Saisir un créneau", defaultKey: "N" },
  { id: "deleteEntry", label: "Supprimer le créneau sélectionné", defaultKey: "Delete" },
  { id: "undo", label: "Annuler la dernière modification", defaultKey: "Ctrl+Z" },
  { id: "search", label: "Rechercher (tableau, catalogue)", defaultKey: "Ctrl+F" },
];

export type Keymap = Record<AppKeyAction, string | null>;

export const DEFAULT_KEYMAP = Object.fromEntries(
  APP_KEYS.map((k) => [k.id, k.defaultKey]),
) as Keymap;

/** Touches qui gardent un rôle fixe (listes, dialogues) : non attribuables. */
const RESERVED = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "Space"]);

const MODIFIER_KEYS = new Set(["Control", "Alt", "AltGraph", "Shift", "Meta", "OS", "CapsLock"]);

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

/** Touche interne correspondant à un appui, `null` pour un modificateur seul. */
export function comboOf(e: KeyLike): string | null {
  if (MODIFIER_KEYS.has(e.key) || e.key === "Dead" || e.key === "Unidentified") return null;
  const printable = e.key.length === 1;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey && !printable) parts.push("Shift");
  parts.push(e.key === " " ? "Space" : printable ? e.key.toUpperCase() : e.key);
  return parts.join("+");
}

/** L'appui correspond-il à l'action ? */
export function matches(keymap: Keymap, action: AppKeyAction, e: KeyLike): boolean {
  const key = keymap[action];
  return key !== null && comboOf(e)?.toUpperCase() === key.toUpperCase();
}

/** Les touches sans Ctrl ni Alt ne doivent pas agir pendant la frappe. */
export const isPlainKey = (combo: string) => !/^(Ctrl|Alt)\+/.test(combo);

/** Raccourcis effectifs, à partir des personnalisations enregistrées. */
export function resolveKeymap(overrides: Record<string, string | null>): Keymap {
  const keymap = { ...DEFAULT_KEYMAP };
  for (const def of APP_KEYS) {
    if (def.id in overrides) keymap[def.id] = overrides[def.id] ?? null;
  }
  return keymap;
}

/** Personnalisations à enregistrer : seulement ce qui diffère des valeurs par défaut. */
export function keymapOverrides(keymap: Keymap): Record<string, string | null> {
  const overrides: Record<string, string | null> = {};
  for (const def of APP_KEYS) {
    if (keymap[def.id] !== def.defaultKey) overrides[def.id] = keymap[def.id];
  }
  return overrides;
}

/** Raison de refuser `combo` pour `action`, ou `null` s'il convient. */
export function keyProblem(keymap: Keymap, action: AppKeyAction, combo: string): string | null {
  if (RESERVED.has(combo)) {
    return `${formatKey(combo)} est réservée (navigation dans les listes et les dialogues)`;
  }
  const other = APP_KEYS.find(
    (k) => k.id !== action && keymap[k.id]?.toUpperCase() === combo.toUpperCase(),
  );
  return other ? `${formatKey(combo)} est déjà utilisée pour « ${other.label} »` : null;
}

// ------------------------------------------------------ raccourcis globaux

/** Noms de touches (`KeyboardEvent.code`) reconnus par les raccourcis globaux. */
const GLOBAL_CODES = new Set([
  "Space",
  "Enter",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Comma",
  "Period",
  "Semicolon",
  "Slash",
  "Backslash",
  "Backquote",
  "BracketLeft",
  "BracketRight",
  "Quote",
  "Minus",
  "Equal",
  "Pause",
  "PrintScreen",
  "ScrollLock",
]);

/**
 * Combinaison globale (format des raccourcis Tauri, ex. `Ctrl+Alt+Space`)
 * correspondant à un appui, `null` pour un modificateur seul ou une touche
 * non prise en charge.
 *
 * Une lettre est prise d'après le caractère tapé, donc la disposition du
 * clavier (A reste A sur un clavier AZERTY) ; les autres touches d'après
 * leur position.
 */
export function acceleratorOf(e: KeyLike & Pick<KeyboardEvent, "code">): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  let key: string | null = null;
  if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase();
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^(F\d{1,2}|Numpad\w+)$/.test(e.code) || GLOBAL_CODES.has(e.code)) key = e.code;
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Super");
  parts.push(key);
  return parts.join("+");
}

// ----------------------------------------------------------------- affichage

const KEY_NAMES: Record<string, string> = {
  Shift: "Maj",
  Super: "Win",
  Space: "Espace",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Delete: "Suppr",
  Backspace: "Retour arrière",
  Escape: "Échap",
  Enter: "Entrée",
  Insert: "Inser",
  Home: "Début",
  End: "Fin",
  PageUp: "Page préc.",
  PageDown: "Page suiv.",
  Comma: ",",
  Period: ".",
  Semicolon: ";",
  Slash: "/",
  Backslash: "\\",
  Quote: "'",
  Minus: "-",
  Equal: "=",
};

/** Combinaison lisible : `Ctrl+Alt+Space` → `Ctrl+Alt+Espace`. */
export function formatKey(combo: string): string {
  return combo
    .split("+")
    .map((part) => KEY_NAMES[part] ?? part.replace(/^(Key|Digit)(\w)$/, "$2"))
    .join("+");
}

/** Indication à ajouter à un libellé : ` (J)`, ou rien si la touche est désactivée. */
export function keyHint(keymap: Keymap, action: AppKeyAction): string {
  const key = keymap[action];
  return key ? ` (${formatKey(key)})` : "";
}
