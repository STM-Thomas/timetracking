import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { mockApi } from "./test/api";

vi.mock("./api");

describe("App", () => {
  beforeEach(() => {
    mockApi();
  });

  it("affiche la fenêtre principale", async () => {
    render(<App windowLabel="main" />);
    expect(await screen.findByText("Aucune activité en cours")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Calendrier" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("passe du calendrier au tableau au clavier", async () => {
    render(<App windowLabel="main" />);
    await screen.findByText("Aucune activité en cours");
    fireEvent.keyDown(window, { key: "t" });
    expect(screen.getByRole("tab", { name: "Tableau" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("region", { name: "Tableau" })).toBeInTheDocument();
    // J et S ramènent au calendrier, dans la vue demandée.
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByRole("tab", { name: "Calendrier" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByRole("button", { name: "Jour", pressed: true })).toBeInTheDocument();
  });

  it("affiche le lanceur dans sa fenêtre", async () => {
    render(<App windowLabel="launcher" />);
    expect(await screen.findByRole("combobox", { name: "Activité" })).toHaveFocus();
  });
});
