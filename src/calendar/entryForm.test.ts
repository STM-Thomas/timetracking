import { describe, expect, it } from "vitest";
import {
  endsNextDay,
  floorToMinutes,
  fromFields,
  splitProposal,
  timeWithin,
  toFields,
} from "./entryForm";

const local = (d: number, h: number, m = 0, s = 0) => new Date(2026, 11, d, h, m, s);
const iso = (d: Date) => d.toISOString();

describe("entryForm", () => {
  it("convertit un créneau en champs et inversement", () => {
    const fields = toFields(local(17, 9, 5), local(17, 10, 30));
    expect(fields).toEqual({ date: "2026-12-17", start: "09:05", end: "10:30" });
    expect(fromFields(fields, false)).toEqual({
      startedAt: iso(local(17, 9, 5)),
      endedAt: iso(local(17, 10, 30)),
    });
    expect(toFields(local(17, 9), null).end).toBe("");
  });

  it("garde les secondes d'origine quand une heure n'a pas changé", () => {
    const original = { startedAt: iso(local(17, 9, 0, 42)), endedAt: iso(local(17, 10, 0, 7)) };
    const fields = toFields(local(17, 9, 0, 42), local(17, 10, 0, 7));
    expect(fromFields(fields, false, original)).toEqual(original);
    expect(fromFields({ ...fields, end: "10:15" }, false, original)).toEqual({
      startedAt: original.startedAt,
      endedAt: iso(local(17, 10, 15)),
    });
  });

  it("place une heure de fin inférieure au début le lendemain", () => {
    const fields = { date: "2026-12-16", start: "22:00", end: "01:30" };
    expect(endsNextDay(fields)).toBe(true);
    expect(fromFields(fields, false)).toEqual({
      startedAt: iso(local(16, 22)),
      endedAt: iso(local(17, 1, 30)),
    });
    expect(endsNextDay({ ...fields, end: "22:00" })).toBe(false);
  });

  it("ignore l'heure de fin d'un créneau en cours", () => {
    expect(fromFields({ date: "2026-12-17", start: "14:00", end: "" }, true)).toEqual({
      startedAt: iso(local(17, 14)),
      endedAt: null,
    });
  });

  it("signale les champs invalides", () => {
    expect(fromFields({ date: "", start: "09:00", end: "10:00" }, false)).toHaveProperty("error");
    expect(fromFields({ date: "2026-12-17", start: "25:00", end: "10:00" }, false)).toHaveProperty(
      "error",
    );
    expect(fromFields({ date: "2026-12-17", start: "09:00", end: "" }, false)).toEqual({
      error: "Heure de fin invalide",
    });
  });

  it("arrondit à la minute près vers le bas", () => {
    expect(floorToMinutes(local(17, 9, 7, 30), 5)).toEqual(local(17, 9, 5));
    expect(floorToMinutes(local(17, 9, 7, 30), 1)).toEqual(local(17, 9, 7));
  });

  it("propose de scinder au milieu et retrouve l'heure dans le créneau", () => {
    expect(splitProposal(iso(local(17, 9)), iso(local(17, 10, 10)), 0)).toBe("09:35");
    const night = [iso(local(16, 22)), iso(local(17, 2))] as const;
    expect(timeWithin("01:00", night[0], night[1], 0)).toBe(iso(local(17, 1)));
    expect(timeWithin("23:00", night[0], night[1], 0)).toBe(iso(local(16, 23)));
    expect(timeWithin("22:00", night[0], night[1], 0)).toBeNull();
    expect(timeWithin("03:00", night[0], night[1], 0)).toBeNull();
    // Créneau en cours : jusqu'à maintenant.
    expect(timeWithin("15:00", iso(local(17, 14)), null, local(17, 16).getTime())).toBe(
      iso(local(17, 15)),
    );
  });
});
