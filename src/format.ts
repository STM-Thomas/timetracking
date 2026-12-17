/** Mise en forme des durées et des dates (français, heure locale). */

const MINUTE = 60_000;

/** Durée lisible : `45 min`, `1 h 05`. */
export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** Taille de fichier lisible : `84 Ko`, `1,2 Mo`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
}

/** Chronomètre : `0:04:09`, `12:30:00`. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Heure locale : `09:30`. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

/** Date et heure locales : `mardi 17/12 à 18:42`. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "2-digit" });
  return `${day} à ${formatTime(iso)}`;
}

/** Début et fin (exclue) du jour local contenant `date`, en ISO UTC. */
export function dayBounds(date: Date): { from: string; to: string } {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

/**
 * Durée d'un créneau en millisecondes, limitée à l'intervalle `[from, to[`
 * (un créneau commencé la veille ne compte que pour sa partie du jour).
 * Un créneau en cours compte jusqu'à `now`.
 */
export function clippedDuration(
  startedAt: string,
  endedAt: string | null,
  now: number,
  from?: string,
  to?: string,
): number {
  const start = Math.max(Date.parse(startedAt), from ? Date.parse(from) : -Infinity);
  const end = Math.min(endedAt ? Date.parse(endedAt) : now, to ? Date.parse(to) : Infinity);
  return Math.max(0, end - start);
}

/** Valeur pour un `<input type="datetime-local">` à partir d'une date ISO. */
export function toDateTimeLocal(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
