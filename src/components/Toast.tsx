import { useEffect } from "react";

export interface ToastAction {
  label: string;
  /** Infobulle, par exemple le raccourci équivalent. */
  title?: string;
  run: () => void;
}

export interface ToastMessage {
  /** Change à chaque message, pour relancer le délai d'affichage. */
  id: number;
  text: string;
  action?: ToastAction;
}

interface Props {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

const DURATION_MS = 8000;

/** Message bref en bas de la fenêtre, avec une action facultative (« Annuler »…). */
export function Toast({ toast, onDismiss }: Props) {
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
          {toast.action && (
            <button
              className="link"
              title={toast.action.title}
              onClick={() => {
                toast.action?.run();
                onDismiss();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
