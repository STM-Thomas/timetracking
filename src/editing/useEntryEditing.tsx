import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { deleteEntry, undoEdit, type EditOutcome, type EntryWithActivity } from "../api";
import { Toast, type ToastAction, type ToastMessage } from "../components/Toast";
import { dialogOpen, isTypingTarget } from "../keyboard";
import { usePreferences } from "../preferences/context";
import { matches } from "../preferences/keymap";
import { ConflictDialog } from "./ConflictDialog";
import { EntryDialog, type DialogTarget } from "./EntryDialog";

/** Modification refusée pour chevauchement, en attente de décision. */
interface PendingConflict {
  conflicts: EntryWithActivity[];
  adjust: () => Promise<EditOutcome>;
  revert: () => void;
}

export interface EntryEditing {
  /** Ouvre la fenêtre d'édition d'un créneau. */
  openEdit: (item: EntryWithActivity) => void;
  /** Ouvre la fenêtre de saisie d'un nouveau créneau sur cette plage. */
  openCreate: (start: Date, end: Date) => void;
  /**
   * Applique une modification faite hors de la fenêtre d'édition (glisser-
   * déposer…) ; en cas de chevauchement, demande quoi faire. `revert` remet
   * l'affichage en l'état si elle est abandonnée.
   */
  applyEdit: (attempt: (adjust: boolean) => Promise<EditOutcome>, revert: () => void) => void;
  removeEntry: (id: number) => void;
  undo: () => void;
  /** Affiche un message bref, avec une action facultative. */
  notify: (text: string, action?: ToastAction) => void;
  /** Fenêtres et message à placer dans la vue. */
  ui: ReactNode;
}

/**
 * Modification des créneaux, commune au calendrier et au tableau : fenêtre
 * d'édition, chevauchements, suppression, annulation (Ctrl+Z ou message).
 */
export function useEntryEditing(onError: (e: unknown) => void): EntryEditing {
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const [pending, setPending] = useState<PendingConflict | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const fail = useRef(onError);
  useEffect(() => {
    fail.current = onError;
  });

  const notify = useCallback((text: string, action?: ToastAction) => {
    setToast((t) => ({ id: (t?.id ?? 0) + 1, text, action }));
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  const undo = useCallback(() => {
    undoEdit()
      .then((label) => notify(label ? `Annulé : ${label.toLowerCase()}` : "Rien à annuler"))
      .catch((e: unknown) => fail.current(e));
  }, [notify]);

  /** Message après une modification, avec de quoi l'annuler. */
  const edited = useCallback(
    (text: string) => notify(text, { label: "Annuler", title: "Annuler (Ctrl+Z)", run: undo }),
    [notify, undo],
  );

  const applyEdit = useCallback(
    (attempt: (adjust: boolean) => Promise<EditOutcome>, revert: () => void) => {
      attempt(false)
        .then((outcome) => {
          if (outcome.status === "applied") edited("Créneau modifié");
          else setPending({ conflicts: outcome.conflicts, adjust: () => attempt(true), revert });
        })
        .catch((e: unknown) => {
          revert();
          fail.current(e);
        });
    },
    [edited],
  );

  const removeEntry = useCallback(
    (id: number) => {
      deleteEntry(id)
        .then(() => edited("Créneau supprimé"))
        .catch((e: unknown) => fail.current(e));
    },
    [edited],
  );

  const openEdit = useCallback((item: EntryWithActivity) => setDialog({ kind: "edit", item }), []);
  const openCreate = useCallback(
    (start: Date, end: Date) => setDialog({ kind: "create", start, end }),
    [],
  );

  // Ctrl+Z (personnalisable), hors des champs de saisie, qui gardent leur
  // propre annulation.
  const { keymap } = usePreferences();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matches(keymap, "undo", e) || isTypingTarget(e.target) || dialogOpen()) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, keymap]);

  const resolvePending = (adjust: boolean) => {
    if (!pending) return;
    setPending(null);
    if (!adjust) {
      pending.revert();
      return;
    }
    pending
      .adjust()
      .then((outcome) => {
        if (outcome.status === "applied") edited("Créneau modifié");
        else pending.revert();
      })
      .catch((e: unknown) => {
        pending.revert();
        fail.current(e);
      });
  };

  const ui = (
    <>
      {dialog && <EntryDialog target={dialog} onClose={() => setDialog(null)} onEdited={edited} />}
      {pending && (
        <ConflictDialog
          conflicts={pending.conflicts}
          onAdjust={() => resolvePending(true)}
          onCancel={() => resolvePending(false)}
        />
      )}
      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );

  return { openEdit, openCreate, applyEdit, removeEntry, undo, notify, ui };
}
