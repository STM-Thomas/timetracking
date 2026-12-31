import { describe, expect, it } from "vitest";
import type { EntryWithActivity } from "../api";
import { activity } from "../test/api";
import { buildExport, exportFileName } from "./exportDoc";
import { buildRows } from "./rows";

const local = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const week = { start: local(14), end: local(21) };
const ivlis = activity({ id: 1, name: "IVLIS-123 export", jiraKey: "IVLIS-123" });
const mail = activity({ id: 2, name: "Gestion mail", description: "Boîte partagée" });

function entry(act: typeof ivlis, start: Date, end: Date | null, note: string | null = null) {
  return {
    entry: {
      id: start.getTime(),
      activityId: act.id,
      startedAt: start.toISOString(),
      endedAt: end?.toISOString() ?? null,
      note,
      ticket: null,
    },
    activity: act,
  } satisfies EntryWithActivity;
}

describe("export", () => {
  const rows = buildRows(
    [
      entry(mail, local(14, 8, 30), local(14, 9), "tri"),
      entry(ivlis, local(16, 22), local(17, 1)),
      entry(ivlis, local(17, 14), null),
    ],
    week,
    local(17, 15, 15).getTime(),
  );
  const [detail, byActivity, byDay] = buildExport(rows).sheets;

  it("détaille chaque ligne avec des cellules typées", () => {
    expect(detail!.name).toBe("Créneaux");
    expect(detail!.columns.map((c) => c.header)).toEqual([
      "Date",
      "Début",
      "Fin",
      "Durée",
      "Heures",
      "Activité",
      "JIRA",
      "Description",
      "Note",
    ]);
    expect(detail!.rows[0]).toEqual([
      { t: "date", v: "2026-12-14" },
      { t: "time", v: 510 },
      { t: "time", v: 540 },
      { t: "duration", v: 1800 },
      { t: "number", v: 0.5 },
      { t: "text", v: "Gestion mail" },
      { t: "empty" },
      { t: "text", v: "Boîte partagée" },
      { t: "text", v: "tri" },
    ]);
    // Coupé à minuit : 22:00 – 24:00 puis 00:00 – 01:00.
    expect(detail!.rows[1]!.slice(0, 4)).toEqual([
      { t: "date", v: "2026-12-16" },
      { t: "time", v: 1320 },
      { t: "time", v: 1440 },
      { t: "duration", v: 7200 },
    ]);
    expect(detail!.rows[2]![1]).toEqual({ t: "time", v: 0 });
    expect(detail!.rows[3]![2]).toEqual({ t: "text", v: "en cours" });
    expect(detail!.total!.slice(0, 5)).toEqual([
      { t: "text", v: "Total" },
      { t: "empty" },
      { t: "empty" },
      { t: "duration", v: 4.75 * 3600 },
      { t: "number", v: 4.75 },
    ]);
  });

  it("synthétise par activité et par jour", () => {
    expect(byActivity!.rows).toEqual([
      [
        { t: "text", v: "IVLIS-123 export" },
        { t: "text", v: "IVLIS-123" },
        { t: "duration", v: 4.25 * 3600 },
        { t: "number", v: 4.25 },
        { t: "number", v: 89.47 },
      ],
      [
        { t: "text", v: "Gestion mail" },
        { t: "empty" },
        { t: "duration", v: 1800 },
        { t: "number", v: 0.5 },
        { t: "number", v: 10.53 },
      ],
    ]);
    expect(byDay!.rows.map((r) => r[0])).toEqual([
      { t: "date", v: "2026-12-14" },
      { t: "date", v: "2026-12-16" },
      { t: "date", v: "2026-12-17" },
    ]);
  });

  it("nomme le fichier d'après la période", () => {
    expect(exportFileName(week, "csv")).toBe("temps_2026-12-14_2026-12-20.csv");
    expect(exportFileName({ start: local(17), end: local(18) }, "xlsx")).toBe(
      "temps_2026-12-17.xlsx",
    );
  });
});
