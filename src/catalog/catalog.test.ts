import { describe, expect, it } from "vitest";
import type { CatalogItem } from "../api";
import { activity } from "../test/api";
import { detectJiraKey, favoritesOf, matchesCatalog, moveFavorite, sortCatalog } from "./catalog";

const item = (overrides: Parameters<typeof activity>[0], totalSeconds = 0): CatalogItem => ({
  activity: activity(overrides),
  totalSeconds,
  entryCount: totalSeconds > 0 ? 1 : 0,
});

describe("catalogue", () => {
  it("détecte la référence JIRA comme le cœur", () => {
    expect(detectJiraKey("IVLIS-123 export")).toBe("IVLIS-123");
    expect(detectJiraKey("Revue [ABC2-7]")).toBe("ABC2-7");
    expect(detectJiraKey("ivlis-123")).toBeNull();
    expect(detectJiraKey("aIVLIS-12")).toBeNull();
    expect(detectJiraKey("I-12")).toBeNull();
  });

  it("filtre sans tenir compte des accents", () => {
    const build = item({ name: "Génération build", description: "Nocturne" });
    expect(matchesCatalog(build, "generation noct")).toBe(true);
    expect(matchesCatalog(build, "mail")).toBe(false);
    expect(matchesCatalog(item({ name: "x", jiraKey: "IVLIS-1" }), "ivlis")).toBe(true);
  });

  it("trie par nom, temps ou dernière utilisation", () => {
    const a = item({ name: "Écriture", lastUsedAt: "2026-12-10T08:00:00.000Z" }, 60);
    const b = item({ name: "build", lastUsedAt: null }, 600);
    const c = item({ name: "Admin", lastUsedAt: "2026-12-16T08:00:00.000Z" }, 60);
    const names = (list: CatalogItem[]) => list.map((i) => i.activity.name);
    expect(names(sortCatalog([a, b, c], "name"))).toEqual(["Admin", "build", "Écriture"]);
    expect(names(sortCatalog([a, b, c], "total"))).toEqual(["build", "Admin", "Écriture"]);
    expect(names(sortCatalog([a, b, c], "lastUsed"))).toEqual(["Admin", "Écriture", "build"]);
  });

  it("ordonne et déplace les favoris", () => {
    const list = [
      item({ id: 1, favoriteRank: 2 }),
      item({ id: 2, favoriteRank: null }),
      item({ id: 3, favoriteRank: 1 }),
      item({ id: 4, favoriteRank: 3, archived: true }),
    ];
    const favorites = favoritesOf(list);
    expect(favorites.map((a) => a.id)).toEqual([3, 1]);
    expect(moveFavorite(favorites, 1, -1)).toEqual([1, 3]);
    expect(moveFavorite(favorites, 0, -1)).toBeNull();
    expect(moveFavorite(favorites, 1, 1)).toBeNull();
  });
});
