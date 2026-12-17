import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activity, emit, mockApi, running } from "../test/api";
import { CurrentBar } from "./CurrentBar";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

describe("CurrentBar", () => {
  beforeEach(() => {
    api = mockApi();
  });

  it("sans activité : propose de démarrer ou de reprendre", async () => {
    render(<CurrentBar />);
    expect(await screen.findByText("Aucune activité en cours")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Démarrer une activité…" }));
    expect(api.openLauncher).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reprendre la dernière" }));
    expect(api.resumeLastActivity).toHaveBeenCalled();
  });

  it("affiche l'activité en cours avec sa référence JIRA et un chronomètre", async () => {
    const started = new Date(Date.now() - 65_000).toISOString();
    api.getCurrent.mockResolvedValue(
      running(activity({ name: "IVLIS-7 revue", jiraKey: "IVLIS-7" }), started),
    );
    render(<CurrentBar />);
    expect(await screen.findByText("IVLIS-7")).toHaveClass("jira-key");
    expect(screen.getByText(/^0:01:0\d$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Arrêter" }));
    expect(api.stopActivity).toHaveBeenCalled();
  });

  it("enregistre la note du créneau", async () => {
    const r = running(activity({ name: "Build" }));
    api.getCurrent.mockResolvedValue(r);
    render(<CurrentBar />);
    const note = await screen.findByRole("textbox", { name: "Note du créneau" });
    fireEvent.change(note, { target: { value: " Release 2.3 " } });
    fireEvent.blur(note);
    expect(api.setEntryNote).toHaveBeenCalledWith(r.entry.id, "Release 2.3");
  });

  it("se met à jour quand l'activité change ailleurs", async () => {
    render(<CurrentBar />);
    await screen.findByText("Aucune activité en cours");
    api.getCurrent.mockResolvedValue(running(activity({ name: "Gestion mail" })));
    act(() => emit("trackingChanged"));
    await waitFor(() => expect(screen.getByText("Gestion mail")).toBeInTheDocument());
  });
});
