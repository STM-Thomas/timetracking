import { describe, expect, it } from "vitest";
import type { SentWorklog, WorklogContent, WorklogRow } from "../api";
import { actionLabel, actionable, rowKey, rowTicket } from "./worklogs";
import { parseTicket } from "./tickets";

const content = (issueKey: string): WorklogContent => ({
  issueKey,
  startedAt: "2026-12-17T08:00:00.000Z",
  seconds: 3600,
  comment: null,
});

const sent = (issueKey: string): SentWorklog => ({
  id: 3,
  entryId: null,
  worklogId: "1",
  content: content(issueKey),
  sentAt: "2026-12-17T18:00:00.000Z",
});

const row = (r: Partial<WorklogRow>): WorklogRow => ({
  entry: null,
  content: null,
  sent: null,
  status: "toSend",
  ...r,
});

describe("lignes de l'onglet JIRA", () => {
  it("dit ce que l'envoi fera", () => {
    expect(actionLabel(row({ content: content("A-1") }))).toBe("sera ajouté");
    expect(
      actionLabel(row({ status: "modified", content: content("A-1"), sent: sent("A-1") })),
    ).toBe("sera mis à jour");
    expect(
      actionLabel(row({ status: "modified", content: content("A-2"), sent: sent("A-1") })),
    ).toBe("passera de A-1 à A-2");
    expect(actionLabel(row({ status: "modified", sent: sent("A-1") }))).toBe("sera retiré de JIRA");
    expect(actionLabel(row({ status: "sent", content: content("A-1"), sent: sent("A-1") }))).toBe(
      null,
    );
    expect(actionable(row({ status: "noTicket" }))).toBe(false);
  });

  it("clé et ticket d'un créneau supprimé", () => {
    const orphan = row({ status: "deleted", sent: sent("A-1") });
    expect(rowKey(orphan)).toBe("s3");
    expect(rowTicket(orphan)).toBe("A-1");
  });

  it("lit un ticket saisi à la main", () => {
    expect(parseTicket("  ivlis-456 ")).toBe("IVLIS-456");
    expect(parseTicket("")).toBeNull();
    expect(parseTicket("IVLIS 456")).toBeUndefined();
    expect(parseTicket("I-4")).toBeUndefined();
  });
});
