import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryWithActivity, SentWorklog, WorklogRow, WorklogStatus } from "../api";
import { activity, mockApi } from "../test/api";
import type { RangeChoice } from "../table/rows";
import { JiraView } from "./JiraView";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

const local = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const ivlis = activity({ id: 1, name: "IVLIS-123 export PDF", jiraKey: "IVLIS-123" });
const support = activity({ id: 2, name: "Support client V2" });

let nextId = 1;

function entry(act: typeof ivlis, start: Date, end: Date, note: string | null = null) {
  return {
    entry: {
      id: nextId++,
      activityId: act.id,
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      note,
      ticket: null,
    },
    activity: act,
  } satisfies EntryWithActivity;
}

function row(
  item: EntryWithActivity | null,
  status: WorklogStatus,
  issueKey: string | null,
  sent: SentWorklog | null = null,
): WorklogRow {
  const content =
    item && issueKey
      ? {
          issueKey,
          startedAt: item.entry.startedAt,
          seconds: (Date.parse(item.entry.endedAt ?? "") - Date.parse(item.entry.startedAt)) / 1000,
          comment: item.entry.note,
        }
      : null;
  return { entry: item, content, sent, status };
}

const toSend = entry(ivlis, local(7, 9), local(7, 10), "revue");
const noTicket = entry(support, local(7, 10), local(7, 11));
const sentItem = entry(ivlis, local(8, 9), local(8, 9, 30));
const sentRecord: SentWorklog = {
  id: 5,
  entryId: sentItem.entry.id,
  worklogId: "10042",
  content: {
    issueKey: "IVLIS-123",
    startedAt: sentItem.entry.startedAt,
    seconds: 1800,
    comment: null,
  },
  sentAt: local(8, 18).toISOString(),
};
const orphan: SentWorklog = {
  ...sentRecord,
  id: 6,
  entryId: null,
  worklogId: "10043",
  content: { ...sentRecord.content, startedAt: local(8, 14).toISOString() },
};

const ROWS: WorklogRow[] = [
  row(toSend, "toSend", "IVLIS-123"),
  row(noTicket, "noTicket", null),
  row(sentItem, "sent", "IVLIS-123", sentRecord),
  { entry: null, content: null, sent: orphan, status: "deleted" },
];

function Harness({ onOpenSettings = () => undefined }: { onOpenSettings?: () => void }) {
  const [range, setRange] = useState<RangeChoice>({
    preset: "custom",
    from: "2026-12-07",
    to: "2026-12-13",
  });
  return <JiraView range={range} onRangeChange={setRange} onOpenSettings={onOpenSettings} />;
}

const CONFIGURED = { baseUrl: "https://x.atlassian.net", email: "moi@x.fr", hasToken: true };

const dataRows = () =>
  screen
    .getAllByRole<HTMLTableRowElement>("row")
    .filter((r) => r.classList.contains("worklog-row"));

describe("JiraView", () => {
  beforeEach(() => {
    nextId = 1;
    api = mockApi();
    api.worklogRows.mockResolvedValue(ROWS);
    api.getJiraAccount.mockResolvedValue(CONFIGURED);
  });

  it("liste les créneaux par jour avec leur état", async () => {
    render(<Harness />);
    await screen.findByText("Support client V2");
    expect(api.worklogRows).toHaveBeenCalledWith(local(7).toISOString(), local(14).toISOString());
    expect(screen.getByText("lundi 7 décembre")).toBeInTheDocument();
    expect(screen.getByText("mardi 8 décembre")).toBeInTheDocument();
    const [first, second, third, fourth] = dataRows() as unknown as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(first).toHaveTextContent("À envoyer");
    expect(first).toHaveTextContent("sera ajouté");
    expect(second).toHaveTextContent("Sans ticket");
    expect(within(second).getByRole("button", { name: "Associer un ticket…" })).toBeVisible();
    expect(within(second).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(third).toHaveTextContent("Envoyé");
    expect(fourth).toHaveTextContent("Créneau supprimé");
    expect(fourth).toHaveTextContent("sera retiré de JIRA");
    expect(screen.getByText("2 créneaux cochés sur 2 à traiter · 1 h 30")).toBeInTheDocument();
  });

  it("envoie les créneaux cochés et signale les échecs", async () => {
    const user = userEvent.setup();
    api.sendWorklogs.mockResolvedValue({
      done: 0,
      failures: [{ entryId: toSend.entry.id, sentId: null, message: "ticket introuvable" }],
    });
    render(<Harness />);
    await screen.findByText("Support client V2");
    const orphanBox = within(dataRows()[3]!).getByRole("checkbox");
    await user.click(orphanBox);
    expect(orphanBox).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Envoyer à JIRA" }));
    expect(api.sendWorklogs).toHaveBeenCalledWith([toSend.entry.id], []);
    expect(await screen.findByText("ticket introuvable")).toBeInTheDocument();
    expect(screen.getByText("0 créneau à jour, 1 en échec")).toBeInTheDocument();
    // Rechargé après l'envoi.
    await waitFor(() => expect(api.worklogRows).toHaveBeenCalledTimes(2));
  });

  it("tout cocher ou tout décocher", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText("Support client V2");
    const all = screen.getByRole("checkbox", { name: "Tout cocher" });
    expect(all).toBeChecked();
    await user.click(all);
    expect(screen.getByRole("button", { name: "Envoyer à JIRA" })).toBeDisabled();
    await user.click(all);
    await user.click(screen.getByRole("button", { name: "Envoyer à JIRA" }));
    expect(api.sendWorklogs).toHaveBeenCalledWith([toSend.entry.id], [orphan.id]);
  });

  it("invite à configurer le compte JIRA", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    api.getJiraAccount.mockResolvedValue({ baseUrl: null, email: null, hasToken: false });
    render(<Harness onOpenSettings={onOpenSettings} />);
    await user.click(await screen.findByRole("button", { name: "Ouvrir les Réglages" }));
    expect(onOpenSettings).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Envoyer à JIRA" })).toBeDisabled();
  });

  it("associe un ticket à toute l'activité", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText("Support client V2");
    await user.click(screen.getByRole("button", { name: "Associer un ticket…" }));
    const dialog = screen.getByRole("dialog", { name: "Ticket JIRA" });
    await user.type(within(dialog).getByRole("textbox", { name: "Ticket" }), "ivlis-456");
    expect(within(dialog).getByText("Le temps sera envoyé sur IVLIS-456.")).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /Toute l'activité/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    expect(api.setActivityTicket).toHaveBeenCalledWith(support.id, "IVLIS-456");
    expect(api.setEntryTicket).not.toHaveBeenCalled();
    expect(
      await screen.findByText("« Support client V2 » : temps envoyés sur IVLIS-456"),
    ).toBeInTheDocument();
  });

  it("associe un ticket à un seul créneau, de façon annulable", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText("Support client V2");
    await user.click(screen.getByRole("button", { name: "Associer un ticket…" }));
    const dialog = screen.getByRole("dialog", { name: "Ticket JIRA" });
    await user.type(within(dialog).getByRole("textbox", { name: "Ticket" }), "IVLIS-7");
    await user.click(within(dialog).getByRole("radio", { name: /Ce créneau seulement/ }));
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    expect(api.setEntryTicket).toHaveBeenCalledWith(noTicket.entry.id, "IVLIS-7");
    expect(await screen.findByText("Créneau associé à IVLIS-7")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(api.undoEdit).toHaveBeenCalled();
  });

  it("refuse un ticket mal formé", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText("Support client V2");
    await user.click(screen.getByRole("button", { name: "Associer un ticket…" }));
    const dialog = screen.getByRole("dialog", { name: "Ticket JIRA" });
    await user.type(within(dialog).getByRole("textbox", { name: "Ticket" }), "support");
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "« support » n'est pas une référence JIRA",
    );
    expect(api.setActivityTicket).not.toHaveBeenCalled();
  });
});
