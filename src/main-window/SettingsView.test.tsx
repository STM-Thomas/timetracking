import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShortcutStatus } from "../api";
import { mockApi } from "../test/api";
import { SettingsView } from "./SettingsView";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

const status = (overrides: Partial<ShortcutStatus>): ShortcutStatus => ({
  action: "stop",
  label: "Arrêter l'activité en cours",
  accelerator: "Ctrl+Alt+S",
  defaultAccelerator: "Ctrl+Alt+S",
  error: null,
  warning: null,
  ...overrides,
});

const globalRow = (label: string) =>
  within(screen.getByRole("table", { name: "Raccourcis globaux" }))
    .getByRole("rowheader", { name: label })
    .closest("tr")!;
const appRow = (label: string) =>
  within(screen.getByRole("table", { name: "Touches de la fenêtre principale" }))
    .getByRole("rowheader", { name: label })
    .closest("tr")!;

describe("SettingsView", () => {
  beforeEach(() => {
    api = mockApi();
    const list = [
      status({}),
      status({
        action: "resumeLast",
        label: "Reprendre la dernière activité",
        accelerator: "Ctrl+Alt+4",
        defaultAccelerator: "Ctrl+Alt+R",
        warning: "équivaut à AltGr sur un clavier AZERTY : empêche de taper « { »",
      }),
      status({
        action: "showMain",
        label: "Afficher la fenêtre principale",
        accelerator: "Ctrl+Alt+T",
        defaultAccelerator: "Ctrl+Alt+T",
        error: "indisponible (sans doute déjà utilisé par une autre application)",
      }),
    ];
    // Le cœur renvoie l'état de tous les raccourcis après chaque changement.
    api.getShortcuts.mockResolvedValue(list);
    api.resumeShortcuts.mockResolvedValue(list);
    api.setShortcut.mockResolvedValue(list);
  });

  it("affiche l'état des raccourcis globaux", async () => {
    render(<SettingsView />);
    await screen.findByRole("rowheader", { name: "Arrêter l'activité en cours" });
    expect(globalRow("Arrêter l'activité en cours")).toHaveTextContent("✓ actif");
    expect(globalRow("Reprendre la dernière activité")).toHaveTextContent("⚠ équivaut à AltGr");
    expect(globalRow("Afficher la fenêtre principale")).toHaveTextContent("⚠ indisponible");
    // Personnalisé : retour au défaut possible.
    expect(
      within(globalRow("Reprendre la dernière activité")).getByRole("button", {
        name: "Rétablir Ctrl+Alt+R : Reprendre la dernière activité",
      }),
    ).toBeInTheDocument();
    expect(
      within(globalRow("Arrêter l'activité en cours")).queryByRole("button", { name: /Rétablir/ }),
    ).toBeNull();
  });

  it("capture une nouvelle combinaison globale, raccourcis suspendus pendant la saisie", async () => {
    const user = userEvent.setup();
    api.setShortcut.mockResolvedValue([status({ accelerator: "Ctrl+Shift+K" })]);
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    render(<SettingsView />);
    await screen.findByRole("rowheader", { name: "Arrêter l'activité en cours" });

    await user.click(
      screen.getByRole("button", { name: "Modifier : Arrêter l'activité en cours" }),
    );
    expect(api.suspendShortcuts).toHaveBeenCalled();
    expect(globalRow("Arrêter l'activité en cours")).toHaveTextContent(
      "Appuyez sur la combinaison",
    );
    // Un modificateur seul ne termine pas la saisie.
    fireEvent.keyDown(window, { key: "Control", code: "ControlLeft", ctrlKey: true });
    expect(api.setShortcut).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "K", code: "KeyK", ctrlKey: true, shiftKey: true });
    expect(api.setShortcut).toHaveBeenCalledWith("stop", "Ctrl+Shift+K");
    // La touche capturée n'a déclenché aucun autre raccourci de la fenêtre.
    expect(onWindowKey).not.toHaveBeenCalled();
    window.removeEventListener("keydown", onWindowKey);
    expect(await screen.findByText("Ctrl+Maj+K")).toBeInTheDocument();
  });

  it("Échap annule la saisie et rétablit les raccourcis ; une erreur est affichée", async () => {
    const user = userEvent.setup();
    api.setShortcut.mockRejectedValue("Ctrl+Alt+X n'a pas pu être enregistré : déjà utilisé");
    render(<SettingsView />);
    await screen.findByRole("rowheader", { name: "Arrêter l'activité en cours" });

    await user.click(
      screen.getByRole("button", { name: "Modifier : Arrêter l'activité en cours" }),
    );
    fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
    expect(api.resumeShortcuts).toHaveBeenCalled();
    expect(api.setShortcut).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Modifier : Arrêter l'activité en cours" }),
    );
    fireEvent.keyDown(window, { key: "x", code: "KeyX", ctrlKey: true, altKey: true });
    expect(await screen.findByRole("alert")).toHaveTextContent("déjà utilisé");
  });

  it("désactive un raccourci global ou les rétablit tous", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);
    await screen.findByRole("rowheader", { name: "Arrêter l'activité en cours" });
    await user.click(
      screen.getByRole("button", { name: "Désactiver : Arrêter l'activité en cours" }),
    );
    expect(api.setShortcut).toHaveBeenCalledWith("stop", null);
    await user.click(screen.getByRole("button", { name: "Rétablir tous les raccourcis globaux" }));
    expect(api.resetShortcuts).toHaveBeenCalled();
  });

  it("personnalise les touches de la fenêtre principale", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);
    await waitFor(() => expect(api.getPreferences).toHaveBeenCalled());

    await user.click(
      screen.getByRole("button", { name: "Modifier : Annuler la dernière modification" }),
    );
    // Déjà prise : refusée, la saisie continue.
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "J est déjà utilisée pour « Calendrier, vue Jour »",
    );
    expect(api.setAppKeys).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(api.setAppKeys).toHaveBeenCalledWith({ undo: "Ctrl+Y" });
    await waitFor(() =>
      expect(appRow("Annuler la dernière modification")).toHaveTextContent("Ctrl+Y"),
    );

    await user.click(
      screen.getByRole("button", { name: "Désactiver : Calendrier : revenir à aujourd'hui" }),
    );
    expect(api.setAppKeys).toHaveBeenLastCalledWith({ undo: "Ctrl+Y", today: null });
    await user.click(screen.getByRole("button", { name: "Rétablir toutes les touches" }));
    expect(api.setAppKeys).toHaveBeenLastCalledWith({});
  });

  it("enregistre l'adresse JIRA", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);
    const input = await screen.findByRole("textbox", { name: "Adresse du serveur JIRA" });
    await user.type(input, "https://jira.example.fr/");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(api.setJiraBaseUrl).toHaveBeenCalledWith("https://jira.example.fr/");
    expect(await screen.findByText("https://jira.example.fr/browse/IVLIS-123")).toBeInTheDocument();
    expect(input).toHaveValue("https://jira.example.fr");
  });
});
