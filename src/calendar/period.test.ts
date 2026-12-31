import { describe, expect, it } from "vitest";
import type { EntryWithActivity } from "../api";
import { activity } from "../test/api";
import {
  breakdownByActivity,
  dayKey,
  daysOf,
  isoWeek,
  parseDayKey,
  periodOf,
  periodTitle,
  scrollHour,
  shiftAnchor,
  totalsByDay,
  visibleHours,
} from "./period";

const H = 3_600_000;
const local = (d: number, h: number, m = 0, month = 11, year = 2026) =>
  new Date(year, month, d, h, m);

function entry(act: ReturnType<typeof activity>, start: Date, end: Date | null): EntryWithActivity {
  return {
    entry: {
      id: Math.random(),
      activityId: act.id,
      startedAt: start.toISOString(),
      endedAt: end?.toISOString() ?? null,
      note: null,
      ticket: null,
    },
    activity: act,
  };
}

describe("périodes", () => {
  it("une semaine va du lundi au dimanche", () => {
    // Jeudi 17 décembre 2026.
    const p = periodOf("week", local(17, 15));
    expect(p.start).toEqual(local(14, 0));
    expect(p.end).toEqual(local(21, 0));
    expect(daysOf(p).map(dayKey)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
  });

  it("le dimanche appartient à la semaine qui se termine", () => {
    expect(periodOf("week", local(20, 23)).start).toEqual(local(14, 0));
  });

  it("une journée va de minuit à minuit", () => {
    const p = periodOf("day", local(17, 15));
    expect(p.start).toEqual(local(17, 0));
    expect(p.end).toEqual(local(18, 0));
  });

  it("navigue d'une période à l'autre", () => {
    expect(shiftAnchor("week", local(17, 9), -1)).toEqual(local(10, 0));
    expect(shiftAnchor("day", local(31, 9), 1)).toEqual(new Date(2027, 0, 1));
  });

  it("numéro de semaine ISO", () => {
    expect(isoWeek(local(17, 12))).toBe(51);
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1);
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53);
  });

  it("titres en français", () => {
    expect(periodTitle("day", periodOf("day", local(17, 9)))).toBe("jeudi 17 décembre 2026");
    expect(periodTitle("week", periodOf("week", local(17, 9)))).toBe(
      "Semaine 51 · du 14 au 20 décembre 2026",
    );
    expect(periodTitle("week", periodOf("week", local(1, 9)))).toBe(
      "Semaine 49 · du 30 novembre au 6 décembre 2026",
    );
    expect(periodTitle("week", periodOf("week", local(29, 9)))).toBe(
      "Semaine 53 · du 28 décembre 2026 au 3 janvier 2027",
    );
  });

  it("clés de jour", () => {
    expect(parseDayKey("2026-12-07")).toEqual(local(7, 0));
    expect(parseDayKey("")).toBeNull();
  });
});

describe("totaux", () => {
  const a = activity({ id: 1, name: "IVLIS-1" });
  const b = activity({ id: 2, name: "Gestion mail" });
  const week = periodOf("week", local(17, 9));

  it("totaux par jour, créneau de nuit coupé à minuit", () => {
    const entries = [entry(a, local(14, 9), local(14, 11)), entry(b, local(15, 22), local(16, 1))];
    const totals = totalsByDay(entries, week, 0);
    expect(totals.get("2026-12-14")).toBe(2 * H);
    expect(totals.get("2026-12-15")).toBe(2 * H);
    expect(totals.get("2026-12-16")).toBe(1 * H);
    expect(totals.get("2026-12-17")).toBe(0);
  });

  it("le créneau en cours compte jusqu'à maintenant", () => {
    const now = local(17, 10, 30).getTime();
    const totals = totalsByDay([entry(a, local(17, 9), null)], week, now);
    expect(totals.get("2026-12-17")).toBe(1.5 * H);
  });

  it("ne compte que la partie d'un créneau comprise dans la période", () => {
    const entries = [entry(a, local(13, 23), local(14, 2))];
    expect(breakdownByActivity(entries, week, 0)).toEqual([{ activity: a, ms: 2 * H }]);
  });

  it("répartition par activité, de la plus longue à la plus courte", () => {
    const entries = [
      entry(a, local(14, 9), local(14, 10)),
      entry(b, local(14, 10), local(14, 13)),
      entry(a, local(15, 9), local(15, 10)),
    ];
    expect(breakdownByActivity(entries, week, 0)).toEqual([
      { activity: b, ms: 3 * H },
      { activity: a, ms: 2 * H },
    ]);
  });
});

describe("plage horaire visible", () => {
  const a = activity({ id: 1 });
  const day = periodOf("day", local(17, 9));

  it("7 h – 20 h par défaut", () => {
    expect(visibleHours([entry(a, local(17, 9), local(17, 12))], day, 0)).toEqual({
      min: 7,
      max: 20,
    });
  });

  it("s'élargit aux créneaux matinaux ou tardifs", () => {
    const entries = [
      entry(a, local(17, 5, 45), local(17, 6)),
      entry(a, local(17, 21), local(17, 22, 10)),
    ];
    expect(visibleHours(entries, day, 0)).toEqual({ min: 5, max: 23 });
  });

  it("un créneau qui passe minuit va jusqu'en bas", () => {
    expect(visibleHours([entry(a, local(17, 22), local(18, 1))], day, 0)).toEqual({
      min: 7,
      max: 24,
    });
  });
});

describe("défilement initial", () => {
  const a = activity({ id: 1 });
  const day = periodOf("day", local(17, 9));

  it("8 h par défaut, ou plus tôt si la journée commence plus tôt", () => {
    expect(scrollHour([], day)).toBe(8);
    expect(scrollHour([entry(a, local(17, 9), local(17, 10))], day)).toBe(8);
    expect(scrollHour([entry(a, local(17, 6, 30), local(17, 7))], day)).toBe(6);
  });

  it("ignore les créneaux de nuit et ceux d'avant la période", () => {
    const entries = [entry(a, local(16, 22), local(17, 1)), entry(a, local(17, 2), local(17, 3))];
    expect(scrollHour(entries, day)).toBe(8);
  });
});
