import { useEffect } from "react";

export interface ToastMessage {
  /** Change à chaque message, pour relancer le délai d'affichage. */
  id: number;
  text: string;
  /** Proposer d'annuler la modification qui vient d'être faite. */
  undoable: boolean;
}

interface Props {
  toast: ToastMessage | null;
  onUndo: () => void;
  onDismiss: () => void;
}

const DURATION_MS = 8000;

/** Message bref en bas de la fenêtre, avec un bouton « Annuler » facultatif. */
export function Toast({ toast, onUndo, onDismiss }: Props) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div className="toast">
          <span>{toast.text}</span>
          {toast.undoable && (
            <button className="link" onClick={onUndo} title="Annuler (Ctrl+Z)">
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
