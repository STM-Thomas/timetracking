import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatTime } from "../format";
import { activity, emit, mockApi, running } from "../test/api";
import { AwayDialog } from "./AwayDialog";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;
const away = {
  running: running(activity({ name: "IVLIS-9" }), "2026-12-17T08:00:00.000Z"),
  from: "2026-12-17T11:50:00.000Z",
  to: "2026-12-17T13:05:00.000Z",
};

describe("AwayDialog", () => {
  beforeEach(() => {
    api = mockApi();
  });

  it("n'affiche rien sans absence", async () => {
    render(<AwayDialog />);
    await waitFor(() => expect(api.getAway).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("s'affiche au retour et propose de retirer l'absence", async () => {
    render(<AwayDialog />);
    await waitFor(() => expect(api.getAway).toHaveBeenCalled());
    api.getAway.mockResolvedValue(away);
    act(() => emit("awayPending"));

    const dialog = await screen.findByRole("dialog", { name: "Absence de 1 h 15" });
    expect(dialog).toHaveTextContent("IVLIS-9");
    expect(dialog).toHaveTextContent(`de ${formatTime(away.from)} à ${formatTime(away.to)}`);
    const remove = screen.getByRole("button", { name: "Retirer ces 1 h 15" });
    expect(remove).toHaveFocus();
    fireEvent.click(remove);
    expect(api.resolveAway).toHaveBeenCalledWith("remove");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("peut arrêter l'activité au départ, ou garder le temps", async () => {
    api.getAway.mockResolvedValue(away);
    render(<AwayDialog />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: `Arrêter l'activité à ${formatTime(away.from)}`,
      }),
    );
    expect(api.resolveAway).toHaveBeenCalledWith("stop");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    api.getAway.mockResolvedValue(away);
    act(() => emit("awayPending"));
    fireEvent.click(await screen.findByRole("button", { name: "Garder ce temps" }));
    expect(api.resolveAway).toHaveBeenLastCalledWith("keep");
  });

  it("affiche l'erreur si le choix échoue", async () => {
    api.getAway.mockResolvedValue(away);
    api.resolveAway.mockRejectedValue("ce créneau n'est plus en cours");
    render(<AwayDialog />);
    fireEvent.click(await screen.findByRole("button", { name: "Retirer ces 1 h 15" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("n'est plus en cours");
  });
});
