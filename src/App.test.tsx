import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { DEFAULT_OPTIONS } from "./preferences/options";
import { emit, mockApi } from "./test/api";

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

  it("ouvre le catalogue avec C, et suit les touches personnalisées", async () => {
    const api = mockApi();
    render(<App windowLabel="main" />);
    await screen.findByText("Aucune activité en cours");
    fireEvent.keyDown(window, { key: "c" });
    expect(await screen.findByRole("region", { name: "Activités" })).toBeInTheDocument();

    // Le tableau passe sur G : T ne fait plus rien.
    api.getPreferences.mockResolvedValue({
      jiraBaseUrl: null,
      appKeys: { tableTab: "G" },
      options: DEFAULT_OPTIONS,
    });
    act(() => emit("preferencesChanged"));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Tableau" })).toHaveAttribute("title", "Tableau (G)"),
    );
    fireEvent.keyDown(window, { key: "t" });
    expect(screen.getByRole("tab", { name: "Activités" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(window, { key: "g" });
    expect(screen.getByRole("tab", { name: "Tableau" })).toHaveAttribute("aria-selected", "true");
  });

  it("applique le thème choisi, dans les deux fenêtres", async () => {
    const api = mockApi();
    api.getPreferences.mockResolvedValue({
      jiraBaseUrl: null,
      appKeys: {},
      options: { ...DEFAULT_OPTIONS, theme: "dark" },
    });
    const { unmount } = render(<App windowLabel="launcher" />);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
    unmount();

    api.getPreferences.mockResolvedValue({
      jiraBaseUrl: null,
      appKeys: {},
      options: DEFAULT_OPTIONS,
    });
    render(<App windowLabel="main" />);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBeUndefined());
  });

  it("affiche le lanceur dans sa fenêtre", async () => {
    render(<App windowLabel="launcher" />);
    expect(await screen.findByRole("combobox", { name: "Activité" })).toHaveFocus();
  });
});
