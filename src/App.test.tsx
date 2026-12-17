import { render, screen } from "@testing-library/react";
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
    expect(screen.getByRole("tab", { name: "Aujourd'hui" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("affiche le lanceur dans sa fenêtre", async () => {
    render(<App windowLabel="launcher" />);
    expect(await screen.findByRole("combobox", { name: "Activité" })).toHaveFocus();
  });
});
