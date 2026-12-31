import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryWithActivity } from "../api";
import { activity, emit, mockApi } from "../test/api";
import { CalendarView } from "./CalendarView";
import { defaultNewRange } from "../editing/entryForm";
import type { ViewMode } from "./period";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);
const ivlis = activity({ id: 1, name: "IVLIS-123 export", jiraKey: "IVLIS-123" });
const mail = activity({ id: 2, name: "Gestion mail" });

function entry(
  act: typeof ivlis,
  start: Date,
  end: Date,
  note: string | null = null,
): EntryWithActivity {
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
  };
}

/** Semaine du 14 au 20 décembre 2026. */
const WEEK = [
  entry(ivlis, local(14, 9), local(14, 11, 30), "Revue avec l'équipe"),
  entry(mail, local(14, 11, 30), local(14, 12)),
  entry(ivlis, local(16, 22), local(17, 1)),
];

function Harness({ initialMode = "week" as ViewMode }) {
  const [mode, setMode] = useState<ViewMode>(initialMode);
  const [anchor, setAnchor] = useState(local(17, 10));
  return (
    <CalendarView mode={mode} anchor={anchor} onModeChange={setMode} onAnchorChange={setAnchor} />
  );
}

const header = (label: RegExp) => screen.getByLabelText(label);
const summary = () => screen.getByRole("complementary", { name: "Récapitulatif de la période" });

describe("CalendarView", () => {
  beforeEach(() => {
    api = mockApi();
    api.entriesBetween.mockResolvedValue(WEEK);
  });

  it("charge et affiche la semaine avec les totaux par jour", async () => {
    render(<Harness />);
    expect(
      screen.getByRole("heading", { name: "Semaine 51 · du 14 au 20 décembre 2026" }),
    ).toBeInTheDocument();
    expect(api.entriesBetween).toHaveBeenCalledWith(
      local(14, 0).toISOString(),
      local(21, 0).toISOString(),
    );
    await waitFor(() =>
      expect(header(/^lun\. 14\/12/)).toHaveAccessibleName("lun. 14/12 : 3 h 00"),
    );
    // Créneau de 22 h à 1 h : coupé à minuit.
    expect(header(/^mer\. 16\/12/)).toHaveAccessibleName("mer. 16/12 : 2 h 00");
    expect(header(/^jeu\. 17\/12/)).toHaveAccessibleName("jeu. 17/12 : 1 h 00");
    expect(header(/^ven\. 18\/12/)).toHaveAccessibleName("ven. 18/12 : 0 min");
  });

  it("récapitule la période et la répartition par activité", async () => {
    render(<Harness />);
    await waitFor(() => expect(within(summary()).getByText("6 h 00")).toBeInTheDocument());
    const rows = within(summary()).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("title"))).toEqual([
      "IVLIS-123 export : 5 h 30 (92 %)",
      "Gestion mail : 30 min (8 %)",
    ]);
  });

  it("affiche les créneaux avec leur note", async () => {
    render(<Harness />);
    expect(await screen.findByText("Revue avec l'équipe")).toBeInTheDocument();
    expect(screen.getAllByText("IVLIS-123").length).toBeGreaterThan(0);
  });

  it("navigue entre les semaines", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Semaine précédente" }));
    expect(
      await screen.findByRole("heading", { name: /du 7 au 13 décembre 2026/ }),
    ).toBeInTheDocument();
    expect(api.entriesBetween).toHaveBeenLastCalledWith(
      local(7, 0).toISOString(),
      local(14, 0).toISOString(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Semaine suivante" }));
    expect(await screen.findByRole("heading", { name: /du 14 au 20/ })).toBeInTheDocument();
  });

  it("va directement à une date passée", async () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Aller à la date"), { target: { value: "2026-11-03" } });
    expect(
      await screen.findByRole("heading", { name: /du 2 au 8 novembre 2026/ }),
    ).toBeInTheDocument();
  });

  it("raccourcis clavier : J, S, flèches", async () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: "j" });
    expect(
      await screen.findByRole("heading", { name: "jeudi 17 décembre 2026" }),
    ).toBeInTheDocument();
    expect(within(summary()).getByText("Total du jour")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(
      await screen.findByRole("heading", { name: "mercredi 16 décembre 2026" }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "S" });
    expect(await screen.findByRole("heading", { name: /^Semaine 51/ })).toBeInTheDocument();
  });

  it("ignore les raccourcis pendant une saisie", async () => {
    render(<Harness />);
    fireEvent.keyDown(screen.getByLabelText("Aller à la date"), { key: "j" });
    expect(screen.getByRole("heading", { name: /^Semaine 51/ })).toBeInTheDocument();
  });

  it("recharge quand une activité démarre ou s'arrête", async () => {
    render(<Harness />);
    await waitFor(() => expect(api.entriesBetween).toHaveBeenCalledTimes(1));
    act(() => emit("trackingChanged"));
    await waitFor(() => expect(api.entriesBetween).toHaveBeenCalledTimes(2));
  });

  it("période vide", async () => {
    api.entriesBetween.mockResolvedValue([]);
    render(<Harness initialMode="day" />);
    expect(await screen.findByText("Aucune activité sur cette période.")).toBeInTheDocument();
    expect(within(summary()).getByText("0 min")).toBeInTheDocument();
  });

  it("ouvre la fenêtre d'édition au clic sur un créneau", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByText("Revue avec l'équipe"));
    const dialog = await screen.findByRole("dialog", { name: "Modifier le créneau" });
    expect(within(dialog).getByRole("combobox", { name: "Activité" })).toHaveValue(
      "IVLIS-123 export",
    );
    expect(within(dialog).getByLabelText("Note")).toHaveValue("Revue avec l'équipe");
    // Les raccourcis du calendrier sont inactifs sous la fenêtre.
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByRole("heading", { name: /^Semaine 51/ })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ouvre et supprime un créneau au clavier, puis annule", async () => {
    render(<Harness />);
    const event = (await screen.findByText("Revue avec l'équipe")).closest(".fc-event");
    expect(event).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(event!, { key: "Enter" });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    fireEvent.keyDown(event!, { key: "Delete" });
    expect(api.deleteEntry).toHaveBeenCalledWith(WEEK[0]!.entry.id);
    expect(await screen.findByRole("status")).toHaveTextContent("Créneau supprimé");
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(api.undoEdit).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Annulé : créneau modifié"),
    );
  });

  it("saisit un créneau depuis la barre d'outils ou avec N", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "+ Créneau" }));
    expect(await screen.findByRole("dialog", { name: "Nouveau créneau" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "n" });
    expect(await screen.findByRole("dialog", { name: "Nouveau créneau" })).toBeInTheDocument();
  });

  it("annule la dernière modification avec Ctrl+Z", async () => {
    api.undoEdit.mockResolvedValueOnce(null);
    render(<Harness />);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(await screen.findByRole("status")).toHaveTextContent("Rien à annuler");
    fireEvent.keyDown(window, { key: "Z", ctrlKey: true });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Annulé : créneau modifié"),
    );
    expect(api.undoEdit).toHaveBeenCalledTimes(2);
  });

  it("propose une plage par défaut pour un nouveau créneau", () => {
    // Période en cours : la dernière demi-heure, arrondie à 5 minutes.
    expect(defaultNewRange("week", local(17, 10), local(17, 16, 47))).toEqual({
      start: local(17, 16, 15),
      end: local(17, 16, 45),
    });
    // Période passée : 9 h – 10 h le jour affiché.
    expect(defaultNewRange("day", local(3, 10), local(17, 16, 47))).toEqual({
      start: local(3, 9),
      end: local(3, 10),
    });
  });
});
