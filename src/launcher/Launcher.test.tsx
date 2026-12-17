import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activity, emit, mockApi, running } from "../test/api";
import Launcher from "./Launcher";

vi.mock("../api");

const fav1 = activity({ id: 1, name: "IVLIS-123 export", jiraKey: "IVLIS-123", favoriteRank: 1 });
const fav2 = activity({ id: 2, name: "Gestion mail", favoriteRank: 2 });
const recent = activity({ id: 3, name: "Génération build", description: "Nightly" });

let api: ReturnType<typeof mockApi>;

const input = () => screen.getByRole("combobox", { name: "Activité" });
const options = () => screen.getAllByRole("option");
const selectedText = () =>
  screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true")
    ?.textContent;

async function renderLauncher() {
  render(<Launcher />);
  await screen.findByText("Favoris");
}

describe("Launcher", () => {
  beforeEach(() => {
    api = mockApi();
    api.launcherSuggestions.mockResolvedValue({ favorites: [fav1, fav2], recent: [recent] });
  });

  it("propose les favoris puis les activités récentes", async () => {
    await renderLauncher();
    expect(screen.getByText("Favoris")).toBeInTheDocument();
    expect(screen.getByText("Récentes")).toBeInTheDocument();
    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringContaining("IVLIS-123 export"),
      expect.stringContaining("Gestion mail"),
      expect.stringContaining("Génération build"),
    ]);
    expect(within(options()[1]!).getByText("Alt+2")).toBeInTheDocument();
    expect(screen.getByText("Nightly")).toBeInTheDocument();
  });

  it("démarre l'activité choisie au clavier puis se ferme", async () => {
    await renderLauncher();
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    expect(selectedText()).toContain("Génération build");
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    expect(selectedText()).toContain("Génération build");
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    fireEvent.keyDown(input(), { key: "Enter" });
    await waitFor(() => expect(api.hideLauncher).toHaveBeenCalled());
    expect(api.startActivity).toHaveBeenCalledWith(2);
  });

  it("recherche et démarre un résultat", async () => {
    api.searchActivities.mockResolvedValue([recent]);
    await renderLauncher();
    fireEvent.change(input(), { target: { value: "gen" } });
    expect(api.searchActivities).toHaveBeenCalledWith("gen");
    await waitFor(() => expect(options()[0]).toHaveTextContent("Génération build"));
    expect(options()[1]).toHaveTextContent("Créer et démarrer « gen »");
    fireEvent.click(options()[0]!);
    await waitFor(() => expect(api.startActivity).toHaveBeenCalledWith(3));
  });

  it("ne propose pas de créer une activité qui existe déjà", async () => {
    api.searchActivities.mockResolvedValue([fav2]);
    await renderLauncher();
    fireEvent.change(input(), { target: { value: "gestion  MAIL " } });
    await waitFor(() => expect(options()).toHaveLength(1));
    expect(screen.queryByRole("textbox", { name: "Description" })).not.toBeInTheDocument();
  });

  it("crée une nouvelle activité avec sa description", async () => {
    await renderLauncher();
    fireEvent.change(input(), { target: { value: "IVLIS-999 revue" } });
    const description = await screen.findByRole("textbox", { name: "Description" });
    fireEvent.change(description, { target: { value: "Revue de code" } });
    fireEvent.keyDown(description, { key: "Enter" });
    await waitFor(() =>
      expect(api.startActivityByName).toHaveBeenCalledWith("IVLIS-999 revue", "Revue de code"),
    );
    expect(api.hideLauncher).toHaveBeenCalled();
  });

  it("Maj+Entrée crée l'activité saisie même si un résultat est sélectionné", async () => {
    api.searchActivities.mockResolvedValue([fav2]);
    await renderLauncher();
    fireEvent.change(input(), { target: { value: "Gestion" } });
    await waitFor(() => expect(options()[0]).toHaveTextContent("Gestion mail"));
    fireEvent.keyDown(input(), { key: "Enter", shiftKey: true });
    await waitFor(() => expect(api.startActivityByName).toHaveBeenCalledWith("Gestion", null));
  });

  it("Alt+chiffre démarre le favori correspondant (clavier AZERTY compris)", async () => {
    await renderLauncher();
    fireEvent.keyDown(input(), { key: "é", code: "Digit2", altKey: true });
    await waitFor(() => expect(api.startActivity).toHaveBeenCalledWith(2));
  });

  it("Ctrl+D ajoute ou retire des favoris", async () => {
    await renderLauncher();
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "d", ctrlKey: true });
    await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith(3, true));
  });

  it("Échap ou la perte du focus ferment le lanceur", async () => {
    await renderLauncher();
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(api.hideLauncher).toHaveBeenCalledTimes(1);
    act(() => emit("windowBlur"));
    expect(api.hideLauncher).toHaveBeenCalledTimes(2);
  });

  it("se réinitialise à chaque ouverture", async () => {
    await renderLauncher();
    fireEvent.change(input(), { target: { value: "abc" } });
    act(() => emit("launcherOpened"));
    await waitFor(() => expect(input()).toHaveValue(""));
    expect(input()).toHaveFocus();
  });

  it("indique l'activité en cours", async () => {
    api.getCurrent.mockResolvedValue(running(fav2));
    await renderLauncher();
    expect(await screen.findByText(/En cours :/)).toHaveTextContent("Gestion mail");
    expect(within(options()[1]!).getByText("en cours")).toBeInTheDocument();
  });

  it("affiche les erreurs du cœur", async () => {
    api.startActivity.mockRejectedValue("activité introuvable (n° 1)");
    await renderLauncher();
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(await screen.findByRole("alert")).toHaveTextContent("activité introuvable");
    expect(api.hideLauncher).not.toHaveBeenCalled();
  });
});
