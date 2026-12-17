/** Outils communs aux raccourcis clavier internes. */

/** La touche a-t-elle été frappée dans un champ de saisie ? */
export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [contenteditable='true']") !== null
  );
}

/** Un dialogue est-il ouvert ? Les raccourcis de la vue sont alors inactifs. */
export const dialogOpen = () =>
  document.querySelector("[role='dialog'], [role='alertdialog']") !== null;
