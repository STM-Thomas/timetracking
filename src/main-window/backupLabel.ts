import type { BackupFile } from "../api";

/** Libellé d'une sauvegarde : sa date si elle est quotidienne, sinon son nom. */
export function backupLabel(file: BackupFile): string {
  const match = file.date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(file.date) : null;
  if (!match) return file.name;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(
    "fr-FR",
    {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    },
  );
}
