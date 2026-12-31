import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryWithActivity } from "../api";
import { activity, emit, mockApi } from "../test/api";
import type { RangeChoice } from "./rows";
import { TableView } from "./TableView";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

const local = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const ivlis = activity({ id: 1, name: "IVLIS-123 export PDF", jiraKey: "IVLIS-123" });
const mail = activity({ id: 2, name: "Gestion mail" });

function entry(act: typeof ivlis, start: Date, end: Date, note: string | null = null) {
  return {
    entry: {
      id: start.getTime(),
      activityId: act.id,
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      note,
      ticket: null,
    },
    activity: act,
  } satisfies EntryWithActivity;
}

/** Semaine du 7 au 13 décembre 2026, toujours dans le passé. */
const ENTRIES = [
  entry(mail, local(7, 8, 30), local(7, 9)),
  entry(ivlis, local(7, 9), local(7, 11, 30), "Revue avec l'équipe"),
  entry(ivlis, local(8, 14), local(8, 15)),
];

function Harness({ initial }: { initial?: RangeChoice }) {
  const [range, setRange] = useState<RangeChoice>(
    initial ?? { preset: "custom", from: "2026-12-07", to: "2026-12-13" },
  );
  return <TableView range={range} onRangeChange={setRange} />;
}

const table = () => screen.getByRole("table");
const bodyRows = (): HTMLTableRowElement[] =>
  within(table())
    .getAllByRole<HTMLTableRowElement>("row")
    .filter((r) => r.classList.contains("entry-row"));
const footer = () => table().querySelector("tfoot")!;

describe("TableView", () => {
  beforeEach(() => {
    api = mockApi();
    api.entriesBetween.mockResolvedValue(ENTRIES);
  });

  it("liste les créneaux de la période avec le total", async () => {
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    expect(api.entriesBetween).toHaveBeenCalledWith(
      local(7).toISOString(),
      local(14).toISOString(),
    );
    const cells = within(bodyRows()[1]!)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    expect(cells).toEqual([
      "lun. 07/12",
      "09:00",
      "11:30",
      "2 h 30",
      "IVLIS-123 export PDF",
      "",
      "Revue avec l'équipe",
    ]);
    expect(footer()).toHaveTextContent("Total4 h 003 créneaux");
    expect(
      screen.getByText(/du lundi 7 décembre au dimanche 13 décembre 2026/),
    ).toBeInTheDocument();
  });

  it("charge la période prédéfinie choisie", async () => {
    render(<Harness initial={{ preset: "thisWeek", from: "", to: "" }} />);
    await waitFor(() => expect(api.entriesBetween).toHaveBeenCalled());
    const [from, to] = api.entriesBetween.mock.calls[0]!;
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeCloseTo(7, 0);
    expect(new Date(from).getDay()).toBe(1); // lundi

    fireEvent.click(screen.getByRole("button", { name: "Mois dernier" }));
    await waitFor(() => expect(api.entriesBetween).toHaveBeenCalledTimes(2));
    expect(new Date(api.entriesBetween.mock.calls[1]![0]).getDate()).toBe(1);

    // « Personnalisée » part de la période affichée.
    fireEvent.click(screen.getByRole("button", { name: "Personnalisée" }));
    expect(screen.getByLabelText("Premier jour")).toHaveValue(
      api.entriesBetween.mock.calls[1]![0].slice(0, 7) + "-01",
    );
  });

  it("signale une période personnalisée invalide", async () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Dernier jour"), { target: { value: "2026-12-01" } });
    expect(await screen.findByText(/Période invalide/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exporter CSV" })).toBeDisabled();
  });

  it("filtre les lignes", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    await user.type(screen.getByRole("searchbox", { name: "Filtrer" }), "equipe");
    expect(bodyRows()).toHaveLength(1);
    expect(footer()).toHaveTextContent("2 h 30");
    expect(screen.getByText(/1 créneau \(filtrés\)/)).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), " zzz");
    expect(screen.getByText("Aucun créneau ne correspond au filtre.")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(bodyRows()).toHaveLength(3);
  });

  it("trie en cliquant sur un en-tête", async () => {
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    const durationHeader = screen.getByRole("columnheader", { name: /Durée/ });
    fireEvent.click(within(durationHeader).getByRole("button"));
    expect(durationHeader).toHaveAttribute("aria-sort", "descending");
    expect(bodyRows().map((r) => r.cells[3]!.textContent)).toEqual(["2 h 30", "1 h 00", "30 min"]);
    fireEvent.click(within(durationHeader).getByRole("button"));
    expect(durationHeader).toHaveAttribute("aria-sort", "ascending");
    expect(bodyRows()[0]!.cells[3]).toHaveTextContent("30 min");
  });

  it("regroupe avec sous-totaux, et replie un groupe", async () => {
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    fireEvent.change(screen.getByLabelText("Regrouper par"), { target: { value: "activity" } });
    const groups = screen.getAllByRole("rowgroup").filter((g) => g.classList.contains("group"));
    expect(groups).toHaveLength(2);
    const header = within(groups[0]!).getAllByRole("row")[0]!;
    expect(header).toHaveTextContent("IVLIS-123 export PDF · 23 h 3088 %");
    const toggle = within(header).getByRole("button", { expanded: true });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(bodyRows()).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("Regrouper par"), { target: { value: "day" } });
    const days = screen.getAllByRole("button", { expanded: true });
    expect(days.map((d) => d.textContent)).toEqual([
      "▾lundi 7 décembre · 2",
      "▾mardi 8 décembre · 1",
    ]);
  });

  it("modifie et supprime un créneau, au clic ou au clavier", async () => {
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    fireEvent.click(bodyRows()[1]!);
    const dialog = await screen.findByRole("dialog", { name: "Modifier le créneau" });
    expect(within(dialog).getByLabelText("Note")).toHaveValue("Revue avec l'équipe");
    fireEvent.keyDown(dialog, { key: "Escape" });

    const row = bodyRows()[0]!;
    row.focus();
    fireEvent.keyDown(row, { key: "ArrowDown" });
    expect(bodyRows()[1]).toHaveFocus();
    fireEvent.keyDown(bodyRows()[1]!, { key: "Delete" });
    expect(api.deleteEntry).toHaveBeenCalledWith(ENTRIES[1]!.entry.id);
    expect(await screen.findByRole("status")).toHaveTextContent("Créneau supprimé");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await waitFor(() => expect(api.undoEdit).toHaveBeenCalled());
  });

  it("ouvre la saisie d'un créneau avec N", async () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: "n" });
    const dialog = await screen.findByRole("dialog", { name: "Nouveau créneau" });
    // Période passée : 9 h – 10 h le premier jour.
    expect(within(dialog).getByLabelText("Jour")).toHaveValue("2026-12-07");
    expect(within(dialog).getByLabelText("Début")).toHaveValue("09:00");
  });

  it("exporte en CSV puis propose d'ouvrir le fichier", async () => {
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Exporter CSV" }));
    await waitFor(() => expect(api.exportTable).toHaveBeenCalled());
    const [format, fileName, document] = api.exportTable.mock.calls[0]!;
    expect(format).toBe("csv");
    expect(fileName).toBe("temps_2026-12-07_2026-12-13.csv");
    expect(document.sheets[0]!.rows).toHaveLength(3);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Exporté : temps_2026-12-07_2026-12-13.csv");
    fireEvent.click(within(status).getByRole("button", { name: "Ouvrir" }));
    expect(api.openLastExport).toHaveBeenCalled();
  });

  it("n'affiche rien si l'export est annulé, et l'erreur s'il échoue", async () => {
    api.exportTable.mockResolvedValueOnce(null);
    render(<Harness />);
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Exporter Excel" }));
    await waitFor(() =>
      expect(api.exportTable).toHaveBeenCalledWith("xlsx", expect.any(String), expect.anything()),
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    api.exportTable.mockRejectedValueOnce("impossible d'enregistrer « temps.xlsx »");
    fireEvent.click(screen.getByRole("button", { name: "Exporter Excel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("impossible d'enregistrer");
  });

  it("Ctrl+F place le curseur dans le filtre, et recharge sur changement", async () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(screen.getByRole("searchbox")).toHaveFocus();
    await waitFor(() => expect(api.entriesBetween).toHaveBeenCalledTimes(1));
    act(() => emit("trackingChanged"));
    await waitFor(() => expect(api.entriesBetween).toHaveBeenCalledTimes(2));
  });
});
