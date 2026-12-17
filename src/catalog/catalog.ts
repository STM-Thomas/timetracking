/** Calculs du catalogue des activités : filtre, tri, ordre des favoris. */
import type { Activity, CatalogItem } from "../api";
import { fold } from "../names";

export type CatalogSort = "lastUsed" | "name" | "total";

/** Même règle que le cœur Rust (`jira::find_key`). */
const JIRA_KEY = /(?<![\p{L}\p{N}_])[A-Z][A-Z0-9_]+-[0-9]+(?![\p{L}\p{N}_])/u;

/** Référence JIRA qui sera détectée dans ce nom. */
export function detectJiraKey(name: string): string | null {
  return JIRA_KEY.exec(name)?.[0] ?? null;
}

/** Tous les mots de la recherche figurent dans le nom, la clé JIRA ou la description. */
export function matchesCatalog(item: CatalogItem, query: string): boolean {
  const { name, jiraKey, description } = item.activity;
  const haystack = fold([name, jiraKey, description].filter(Boolean).join(" "));
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

export function sortCatalog(items: CatalogItem[], sort: CatalogSort): CatalogItem[] {
  const byName = (a: CatalogItem, b: CatalogItem) =>
    collator.compare(a.activity.name, b.activity.name);
  const compare: Record<CatalogSort, (a: CatalogItem, b: CatalogItem) => number> = {
    name: byName,
    total: (a, b) => b.totalSeconds - a.totalSeconds || byName(a, b),
    // Jamais utilisées en dernier.
    lastUsed: (a, b) =>
      (b.activity.lastUsedAt ?? "").localeCompare(a.activity.lastUsedAt ?? "") || byName(a, b),
  };
  return [...items].sort(compare[sort]);
}

/** Favoris dans l'ordre de leur position. */
export function favoritesOf(items: CatalogItem[]): Activity[] {
  return items
    .map((i) => i.activity)
    .filter((a) => a.favoriteRank !== null && !a.archived)
    .sort((a, b) => (a.favoriteRank ?? 0) - (b.favoriteRank ?? 0));
}

/** Identifiants des favoris après avoir déplacé celui d'indice `index` de `delta` places. */
export function moveFavorite(favorites: Activity[], index: number, delta: number): number[] | null {
  const target = index + delta;
  if (target < 0 || target >= favorites.length || index < 0 || index >= favorites.length) {
    return null;
  }
  const ids = favorites.map((a) => a.id);
  const [moved] = ids.splice(index, 1);
  if (moved === undefined) return null;
  ids.splice(target, 0, moved);
  return ids;
}

/** Date de dernière utilisation : `17/12/2026`, ou « jamais ». */
export function formatLastUsed(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString("fr-FR") : "jamais";
}
