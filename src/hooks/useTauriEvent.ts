import { useEffect, useRef } from "react";
import type { UnlistenFn } from "../api";

/**
 * Abonne le composant à un événement Tauri pendant toute sa durée de vie.
 * `subscribe` est par exemple `onTrackingChanged` (voir `api.ts`).
 */
export function useTauriEvent(
  subscribe: (cb: () => void) => Promise<UnlistenFn>,
  callback: () => void,
) {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });

  useEffect(() => {
    let unlisten: UnlistenFn | undefined;
    let cancelled = false;
    subscribe(() => latest.current())
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // Hors de Tauri (tests, navigateur) : pas d'événements.
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [subscribe]);
}
