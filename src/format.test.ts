import { describe, expect, it } from "vitest";
import { clippedDuration, dayBounds, formatClock, formatDuration, toDateTimeLocal } from "./format";

const MIN = 60_000;

describe("formatDuration", () => {
  it("affiche les minutes puis les heures", () => {
    expect(formatDuration(59_000)).toBe("0 min");
    expect(formatDuration(45 * MIN)).toBe("45 min");
    expect(formatDuration(65 * MIN)).toBe("1 h 05");
    expect(formatDuration(-5)).toBe("0 min");
  });
});

describe("formatClock", () => {
  it("affiche heures, minutes et secondes", () => {
    expect(formatClock(249_000)).toBe("0:04:09");
    expect(formatClock(12.5 * 3600_000)).toBe("12:30:00");
  });
});

describe("dayBounds", () => {
  it("couvre le jour local entier", () => {
    const { from, to } = dayBounds(new Date(2026, 11, 17, 15, 30));
    expect(new Date(from)).toEqual(new Date(2026, 11, 17));
    expect(new Date(to)).toEqual(new Date(2026, 11, 18));
  });
});

describe("clippedDuration", () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 17, h, m).toISOString();

  it("durée d'un créneau terminé", () => {
    expect(clippedDuration(at(9), at(10, 30), 0)).toBe(90 * MIN);
  });

  it("un créneau en cours compte jusqu'à maintenant", () => {
    expect(clippedDuration(at(9), null, Date.parse(at(9, 20)))).toBe(20 * MIN);
  });

  it("limite à la période demandée", () => {
    const { from, to } = dayBounds(new Date(2026, 11, 17));
    const yesterday = new Date(2026, 11, 16, 23).toISOString();
    expect(clippedDuration(yesterday, at(1), 0, from, to)).toBe(60 * MIN);
  });
});

describe("toDateTimeLocal", () => {
  it("formate en heure locale", () => {
    expect(toDateTimeLocal(new Date(2026, 0, 5, 7, 3).toISOString())).toBe("2026-01-05T07:03");
  });
});
