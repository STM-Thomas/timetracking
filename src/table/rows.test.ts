import { describe, expect, it } from "vitest";
import type { EntryWithActivity } from "../api";
import { activity } from "../test/api";
import {
  buildRows,
  groupRows,
  matchesQuery,
  periodLabel,
  periodOfChoice,
  presetPeriod,
  sortRows,
  totalOf,
} from "./rows";

const local = (d: number, h = 0, m = 0, month = 11) => new Date(2026, month, d, h, m);
const H = 3_600_000;

const ivlis = activity({
  id: 1,
  name: "IVLIS-123 export PDF",
  jiraKey: "IVLIS-123",
  description: "Génération des états",
});
const mail = activity({ id: 2, name: "Gestion mail" });
const build = activity({ id: 3, name: "Génération build" });

let nextId = 1;
function entry(
  act: typeof ivlis,
  start: Date,
  end: Date | null,
  note: string | null = null,
): EntryWithActivity {
  return {
    entry: {
      id: nextId++,
      activityId: act.id,
      startedAt: start.toISOString(),
      endedAt: end?.toISOString() ?? null,
      note,
      ticket: null,
    },
    activity: act,
  };
}

const week = { start: local(14), end: local(21) };

describe("périodes", () => {
  it("prédéfinies, à partir du jour courant", () => {
    const today = local(17, 15); // jeudi
    expect(presetPeriod("thisWeek", today)).toEqual(week);
    expect(presetPeriod("lastWeek", today)).toEqual({ start: local(7), end: local(14) });
    expect(presetPeriod("thisMonth", today)).toEqual({ start: local(1), end: local(1, 0, 0, 12) });
    expect(presetPeriod("lastMonth", today)).toEqual({
      start: local(1, 0, 0, 10),
      end: local(1),
    });
    // Janvier : le mois dernier est décembre de l'année précédente.
    expect(presetPeriod("lastMonth", new Date(2027, 0, 5))).toEqual({
      start: local(1),
      end: new Date(2027, 0, 1),
    });
  });

  it("personnalisée, jours inclus", () => {
    const choice = { preset: "custom" as const, from: "2026-12-01", to: "2026-12-03" };
    expect(periodOfChoice(choice, local(17))).toEqual({ start: local(1), end: local(4) });
    expect(periodOfChoice({ ...choice, to: "2026-11-30" }, local(17))).toBeNull();
    expect(periodOfChoice({ ...choice, from: "" }, local(17))).toBeNull();
  });

  it("libellé", () => {
    expect(periodLabel(week)).toBe("du lundi 14 décembre au dimanche 20 décembre 2026");
    expect(periodLabel({ start: local(17), end: local(18) })).toBe("jeudi 17 décembre 2026");
    expect(periodLabel({ start: local(29), end: new Date(2027, 0, 3) })).toBe(
      "du mardi 29 décembre 2026 au samedi 2 janvier 2027",
    );
  });
});

describe("lignes", () => {
  it("coupe à minuit et limite à la période", () => {
    const night = entry(build, local(16, 22), local(17, 1, 30));
    const before = entry(mail, local(13, 23), local(14, 0, 30));
    const rows = buildRows([before, night], week, local(20).getTime());
    expect(
      rows.map((r) => [r.key.split(":")[1], r.duration / H, r.fromPreviousDay, r.toNextDay]),
    ).toEqual([
      ["2026-12-14", 0.5, true, false],
      ["2026-12-16", 2, false, true],
      ["2026-12-17", 1.5, true, false],
    ]);
  });

  it("le créneau en cours compte jusqu'à maintenant", () => {
    const now = local(17, 15, 30).getTime();
    const [row] = buildRows([entry(ivlis, local(17, 14), null)], week, now);
    expect(row).toMatchObject({ running: true, toNextDay: false, end: now, duration: 1.5 * H });
    // Vu depuis une période passée, il continue au-delà.
    const rows = buildRows(
      [entry(ivlis, local(13, 22), null)],
      { start: local(13), end: local(14) },
      now,
    );
    expect(rows[0]).toMatchObject({ running: false, toNextDay: true, duration: 2 * H });
  });

  it("filtre sans tenir compte des accents ni de la casse", () => {
    const rows = buildRows(
      [
        entry(ivlis, local(14, 9), local(14, 10)),
        entry(mail, local(14, 10), local(14, 11), "Réponse à Benoît"),
        entry(build, local(14, 11), local(14, 12)),
      ],
      week,
      0,
    );
    const names = (q: string) =>
      rows.filter((r) => matchesQuery(r, q)).map((r) => r.item.activity.id);
    expect(names("")).toEqual([1, 2, 3]);
    expect(names("generation")).toEqual([1, 3]); // nom ou description
    expect(names("ivlis-123")).toEqual([1]);
    expect(names("benoit reponse")).toEqual([2]); // note, mots dans le désordre
    expect(names("mail build")).toEqual([]);
  });

  it("trie, regroupe et totalise", () => {
    const rows = buildRows(
      [
        entry(ivlis, local(14, 9), local(14, 11)),
        entry(mail, local(14, 11), local(14, 11, 30)),
        entry(ivlis, local(15, 9), local(15, 10)),
        entry(build, local(15, 10), local(15, 13)),
      ],
      week,
      0,
    );
    expect(totalOf(rows)).toBe(6.5 * H);
    const ids = (list: typeof rows) => list.map((r) => r.item.entry.id - rows[0]!.item.entry.id);
    expect(ids(sortRows(rows, "duration", "desc"))).toEqual([3, 0, 2, 1]);
    expect(ids(sortRows(rows, "activity", "asc"))).toEqual([3, 1, 0, 2]);
    expect(ids(sortRows(rows, "date", "desc"))).toEqual([3, 2, 1, 0]);

    const byActivity = groupRows(rows, "activity");
    expect(byActivity.map((g) => [g.activity?.name, g.total / H, g.rows.length])).toEqual([
      // À durée égale, par nom.
      ["Génération build", 3, 1],
      ["IVLIS-123 export PDF", 3, 2],
      ["Gestion mail", 0.5, 1],
    ]);
    const byDay = groupRows(rows, "day");
    expect(byDay.map((g) => [g.key, g.total / H])).toEqual([
      ["2026-12-14", 2.5],
      ["2026-12-15", 4],
    ]);
  });
});
