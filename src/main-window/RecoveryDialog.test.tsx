import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatTime } from "../format";
import { activity, emit, mockApi, running } from "../test/api";
import { RecoveryDialog } from "./RecoveryDialog";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;
const lastSeenAt = "2026-12-16T17:42:00.000Z";
const recovery = {
  running: running(activity({ name: "IVLIS-1" }), "2026-12-16T14:00:00.000Z"),
  lastSeenAt,
};

describe("RecoveryDialog", () => {
  beforeEach(() => {
    api = mockApi();
  });

  it("n'affiche rien sans reprise en attente", async () => {
    render(<RecoveryDialog />);
    await waitFor(() => expect(api.getRecovery).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("propose d'arrêter au dernier signe de vie", async () => {
    api.getRecovery.mockResolvedValue(recovery);
    render(<RecoveryDialog />);
    const button = await screen.findByRole("button", {
      name: `Arrêter à ${formatTime(lastSeenAt)}`,
    });
    expect(screen.getByRole("dialog")).toHaveTextContent("IVLIS-1");
    fireEvent.click(button);
    expect(api.resolveRecovery).toHaveBeenCalledWith({ action: "stopAt", at: lastSeenAt });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("permet de choisir une autre heure de fin", async () => {
    api.getRecovery.mockResolvedValue(recovery);
    render(<RecoveryDialog />);
    const field = await screen.findByLabelText("Autre heure de fin");
    fireEvent.change(field, { target: { value: "2026-12-16T18:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Arrêter à cette heure" }));
    expect(api.resolveRecovery).toHaveBeenCalledWith({
      action: "stopAt",
      at: new Date(2026, 11, 16, 18, 30).toISOString(),
    });
  });

  it("permet de garder l'activité en cours", async () => {
    api.getRecovery.mockResolvedValue(recovery);
    render(<RecoveryDialog />);
    fireEvent.click(await screen.findByRole("button", { name: /garder en cours/ }));
    expect(api.resolveRecovery).toHaveBeenCalledWith({ action: "keepRunning" });
  });

  it("apparaît quand le cœur signale une reprise", async () => {
    render(<RecoveryDialog />);
    await waitFor(() => expect(api.getRecovery).toHaveBeenCalled());
    api.getRecovery.mockResolvedValue(recovery);
    act(() => emit("recoveryPending"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
