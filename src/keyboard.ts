/** Outils communs aux raccourcis clavier internes. */

/** La touche a-t-elle été frappée dans un champ de saisie ? */
export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [contenteditable='true']") !== null
  );
}

/** Un dialogue est-il ouvert ? Les raccourcis de la vue sont alors inactifs. */
export const dialogOpen = () => document.querySelector("[role='dialog']") !== null;

/** Ctrl+Z (ou Cmd+Z), sans autre modificateur. */
export const isUndoKey = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z";
