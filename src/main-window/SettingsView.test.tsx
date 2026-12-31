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
    const input = await screen.findByRole("textbox", { name: "Adresse du site JIRA" });
    await user.type(input, "https://jira.example.fr/");
    const form = input.closest("form") as HTMLElement;
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    expect(api.setJiraBaseUrl).toHaveBeenCalledWith("https://jira.example.fr/");
    expect(await screen.findByText("https://jira.example.fr/browse/IVLIS-123")).toBeInTheDocument();
    expect(input).toHaveValue("https://jira.example.fr");
  });

  it("enregistre aussitôt le thème, les absences et les rappels", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);
    await user.click(await screen.findByRole("radio", { name: "Sombre" }));
    expect(api.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: "dark", awayMinutes: 10 }),
    );

    const minutes = screen.getByRole("spinbutton", { name: /Absent après/ });
    await user.clear(minutes);
    await user.type(minutes, "500{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Entre 1 et 240.");
    expect(api.setOptions).toHaveBeenCalledTimes(1);
    await user.clear(minutes);
    await user.type(minutes, "15");
    await user.tab();
    expect(api.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: "dark", awayMinutes: 15 }),
    );

    await user.selectOptions(
      screen.getByRole("combobox", { name: /Rappeler l'activité en cours/ }),
      "toutes les 3 h",
    );
    expect(api.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ awayMinutes: 15, reminderHours: 3 }),
    );

    await user.click(screen.getByRole("checkbox", { name: /retirer le temps d'absence/ }));
    expect(api.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ awayEnabled: false }),
    );
    expect(minutes).toBeDisabled();
  });

  it("rétablit l'option si l'enregistrement est refusé", async () => {
    api.setOptions.mockRejectedValue("réglage refusé");
    const user = userEvent.setup();
    render(<SettingsView />);
    const box = await screen.findByRole("checkbox", { name: /Signaler chaque changement/ });
    await user.click(box);
    expect(await screen.findByText("réglage refusé")).toBeInTheDocument();
    expect(box).not.toBeChecked();
  });

  it("signale que la détection des absences n'est pas disponible", async () => {
    api.getAppInfo.mockResolvedValue({
      ...(await api.getAppInfo()),
      presenceSupported: false,
    });
    render(<SettingsView />);
    expect(
      await screen.findByText("La détection des absences n'est pas disponible sur ce système."),
    ).toBeInTheDocument();
  });

  it("liste les sauvegardes et restaure après confirmation", async () => {
    api.listBackups.mockResolvedValue({
      dir: "C:\\data\\backups",
      files: [
        {
          name: "timetracking-2026-12-17.db",
          path: "C:\\data\\backups\\timetracking-2026-12-17.db",
          size: 86_016,
          date: "2026-12-17",
        },
        {
          name: "avant-restauration-2026-12-10-101500.db",
          path: "C:\\data\\backups\\avant-restauration-2026-12-10-101500.db",
          size: 2_621_440,
          date: null,
        },
      ],
    });
    const user = userEvent.setup();
    render(<SettingsView />);
    const table = await screen.findByRole("table", { name: "Sauvegardes disponibles" });
    const [, daily, other] = within(table).getAllByRole("row") as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(daily).toHaveTextContent("jeudi 17 décembre 2026");
    expect(daily).toHaveTextContent("84 Ko");
    expect(other).toHaveTextContent("avant-restauration-2026-12-10-101500.db");
    expect(other).toHaveTextContent("2,5 Mo");

    await user.click(within(daily).getByRole("button", { name: "Restaurer…" }));
    const confirm = screen.getByRole("alertdialog", { name: "Restaurer une sauvegarde" });
    expect(confirm).toHaveTextContent("jeudi 17 décembre 2026");
    await user.click(within(confirm).getByRole("button", { name: "Annuler" }));
    expect(api.restoreBackup).not.toHaveBeenCalled();

    await user.click(within(daily).getByRole("button", { name: "Restaurer…" }));
    await user.click(screen.getByRole("button", { name: "Restaurer" }));
    expect(api.restoreBackup).toHaveBeenCalledWith("C:\\data\\backups\\timetracking-2026-12-17.db");
    expect(await screen.findByRole("status")).toHaveTextContent("✓ Données restaurées");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("sauvegarde dans un fichier ou restaure un fichier choisi", async () => {
    api.backupNow.mockResolvedValue("D:\\copie.db");
    const user = userEvent.setup();
    render(<SettingsView />);
    expect(await screen.findByText("Aucune sauvegarde pour le moment.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sauvegarder maintenant…" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "✓ Données sauvegardées dans D:\\copie.db",
    );

    api.restoreBackup.mockResolvedValue(false);
    await user.click(screen.getByRole("button", { name: "Restaurer depuis un fichier…" }));
    await user.click(screen.getByRole("button", { name: "Choisir le fichier…" }));
    expect(api.restoreBackup).toHaveBeenCalledWith(null);
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());

    api.restoreBackup.mockRejectedValue("ce fichier n'est pas une sauvegarde de TimeTracking");
    await user.click(screen.getByRole("button", { name: "Restaurer depuis un fichier…" }));
    await user.click(screen.getByRole("button", { name: "Choisir le fichier…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("n'est pas une sauvegarde");
  });

  it("présente l'application et ouvre ses dossiers", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);
    expect(await screen.findByText(/TimeTracking 1\.0\.0/)).toBeInTheDocument();
    expect(screen.getByText("C:\\logs")).toBeInTheDocument();
    const about = screen.getByText("Journaux").closest("dl")!;
    const [data, logs] = within(about).getAllByRole("button", { name: "Ouvrir" }) as [
      HTMLElement,
      HTMLElement,
    ];
    await user.click(data);
    await user.click(logs);
    await user.click(screen.getByRole("button", { name: "Ouvrir le dossier" }));
    expect(api.openFolder.mock.calls).toEqual([["data"], ["logs"], ["backups"]]);
  });
  it("enregistre le compte JIRA et teste la connexion", async () => {
    const user = userEvent.setup();
    api.getJiraAccount.mockResolvedValue({
      baseUrl: "https://x.atlassian.net",
      email: null,
      hasToken: false,
    });
    api.setJiraAccount.mockResolvedValue({
      baseUrl: "https://x.atlassian.net",
      email: "moi@x.fr",
      hasToken: true,
    });
    render(<SettingsView />);
    const form = await screen.findByRole("form", { name: "Compte JIRA" });
    const test = within(form).getByRole("button", { name: "Tester la connexion" });
    expect(test).toBeDisabled();
    await user.type(within(form).getByLabelText("Adresse e-mail Atlassian"), "moi@x.fr");
    const token = within(form).getByLabelText("Jeton d'API");
    await user.type(token, "secret");
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    expect(api.setJiraAccount).toHaveBeenCalledWith("moi@x.fr", "secret");
    expect(await within(form).findByText("✓ Enregistré")).toBeInTheDocument();
    expect(token).toHaveValue("");
    expect(token).toHaveAttribute("placeholder", "•••••••• (enregistré)");
    await user.click(test);
    expect(await within(form).findByText("✓ Connecté en tant que Marie Curie")).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Oublier le jeton" }));
    expect(api.clearJiraToken).toHaveBeenCalled();
  });
});
