import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogItem } from "../api";
import { PreferencesContext, DEFAULT_PREFERENCES } from "../preferences/context";
import { activity, mockApi } from "../test/api";
import { CatalogView } from "./CatalogView";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

const item = (
  overrides: Parameters<typeof activity>[0],
  totalSeconds = 0,
  entryCount = totalSeconds > 0 ? 2 : 0,
): CatalogItem => ({ activity: activity(overrides), totalSeconds, entryCount });

const ivlis = item(
  {
    id: 1,
    name: "IVLIS-123 export PDF",
    jiraKey: "IVLIS-123",
    favoriteRank: 1,
    lastUsedAt: "2026-12-17T08:00:00.000Z",
  },
  3 * 3600,
);
const mail = item(
  { id: 2, name: "Gestion mail", favoriteRank: 2, lastUsedAt: "2026-12-16T08:00:00.000Z" },
  1800,
);
const typo = item({ id: 3, name: "Gestoin mail" });
const old = item({ id: 4, name: "Ancien projet", archived: true }, 600);

const rowOf = (name: string) => within(screen.getByRole("table")).getByText(name).closest("tr")!;
const favoriteNames = () =>
  within(screen.getByRole("complementary", { name: "Favoris" }))
    .getAllByRole("listitem")
    .map((li) => li.getAttribute("aria-label"));

describe("CatalogView", () => {
  beforeEach(() => {
    api = mockApi();
    api.getCatalog.mockResolvedValue([ivlis, mail, typo, old]);
    api.getShortcuts.mockResolvedValue([
      {
        action: "favorite1",
        label: "Démarrer le favori n° 1",
        accelerator: "Ctrl+Alt+F1",
        defaultAccelerator: "Ctrl+Alt+F1",
        error: null,
        warning: null,
      },
    ]);
  });

  it("liste les activités avec leur temps, sans les archivées", async () => {
    const user = userEvent.setup();
    render(<CatalogView />);
    expect(await screen.findByText("Gestoin mail")).toBeInTheDocument();
    expect(within(rowOf("export PDF")).getByText("3 h 00")).toBeInTheDocument();
    expect(screen.queryByText("Ancien projet")).not.toBeInTheDocument();
    expect(screen.getByText(/3 activités/)).toHaveTextContent("3 h 30");

    await user.click(screen.getByRole("checkbox", { name: /archivées \(1\)/ }));
    expect(within(rowOf("Ancien projet")).getByText("archivée")).toBeInTheDocument();
    expect(
      within(rowOf("Ancien projet")).getByRole("button", { name: "Désarchiver" }),
    ).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Rechercher une activité" }), "gestoin");
    expect(screen.getByText(/1 activité trouvée/)).toBeInTheDocument();
    expect(within(screen.getByRole("table")).queryByText("Gestion mail")).not.toBeInTheDocument();
  });

  it("affiche les favoris dans l'ordre, avec leur raccourci, et les déplace", async () => {
    const user = userEvent.setup();
    api.reorderFavorites.mockImplementation(() => {
      api.getCatalog.mockResolvedValue([
        { ...ivlis, activity: { ...ivlis.activity, favoriteRank: 2 } },
        { ...mail, activity: { ...mail.activity, favoriteRank: 1 } },
        typo,
        old,
      ]);
      return Promise.resolve([]);
    });
    render(<CatalogView />);
    await waitFor(() =>
      expect(favoriteNames()).toEqual(["1. IVLIS-123 export PDF", "2. Gestion mail"]),
    );
    expect(screen.getByText("Ctrl+Alt+F1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Monter « Gestion mail »" }));
    expect(api.reorderFavorites).toHaveBeenCalledWith([2, 1]);
    await waitFor(() =>
      expect(favoriteNames()).toEqual(["1. Gestion mail", "2. IVLIS-123 export PDF"]),
    );

    // Alt+↓ au clavier sur un favori.
    screen.getAllByRole("listitem")[0]!.focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(api.reorderFavorites).toHaveBeenLastCalledWith([1, 2]);
  });

  it("ajoute aux favoris, archive avec annulation, supprime une activité inutilisée", async () => {
    const user = userEvent.setup();
    render(<CatalogView />);
    await screen.findByText("Gestoin mail");

    await user.click(screen.getByRole("button", { name: "Ajouter « Gestoin mail » aux favoris" }));
    expect(api.setFavorite).toHaveBeenCalledWith(3, true);

    // Seule l'activité sans créneau peut être supprimée.
    expect(within(rowOf("Gestion mail")).queryByRole("button", { name: "Supprimer" })).toBeNull();
    await user.click(within(rowOf("Gestoin mail")).getByRole("button", { name: "Supprimer" }));
    expect(api.deleteActivity).toHaveBeenCalledWith(3);
    expect(await screen.findByText("« Gestoin mail » supprimée")).toBeInTheDocument();

    await user.click(within(rowOf("Gestion mail")).getByRole("button", { name: "Archiver" }));
    expect(api.setArchived).toHaveBeenCalledWith(2, true);
    await user.click(await screen.findByRole("button", { name: "Annuler" }));
    expect(api.setArchived).toHaveBeenLastCalledWith(2, false);
  });

  it("modifie le nom, la description et la couleur", async () => {
    const user = userEvent.setup();
    render(<CatalogView />);
    await screen.findByText("Gestoin mail");
    await user.click(within(rowOf("Gestoin mail")).getByRole("button", { name: "Modifier…" }));

    const dialog = screen.getByRole("dialog", { name: "Modifier l'activité" });
    const name = within(dialog).getByRole("textbox", { name: /Nom/ });
    await user.clear(name);
    await user.type(name, "gestion MAIL");
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(/existe déjà.*Fusionner/);
    expect(api.updateActivity).not.toHaveBeenCalled();

    await user.clear(name);
    await user.type(name, "IVLIS-9 courrier");
    expect(within(dialog).getByText("IVLIS-9")).toBeInTheDocument();
    await user.type(within(dialog).getByRole("textbox", { name: "Description" }), "Boîte partagée");
    await user.click(within(dialog).getByRole("radio", { name: "Teinte 3" }));
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    expect(api.updateActivity).toHaveBeenCalledWith(3, {
      name: "IVLIS-9 courrier",
      description: "Boîte partagée",
      color: "series-3",
      ticket: null,
    });
    expect(await screen.findByText("« IVLIS-9 courrier » modifiée")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("crée une activité sans la démarrer", async () => {
    const user = userEvent.setup();
    render(<CatalogView />);
    await screen.findByText("Gestoin mail");
    await user.click(screen.getByRole("button", { name: "+ Nouvelle activité" }));
    const dialog = screen.getByRole("dialog", { name: "Nouvelle activité" });
    await user.type(within(dialog).getByRole("textbox", { name: /Nom/ }), "Formation");
    await user.click(within(dialog).getByRole("button", { name: "Créer" }));
    expect(api.ensureActivity).toHaveBeenCalledWith("Formation");
    expect(api.updateActivity).toHaveBeenCalledWith(expect.any(Number), {
      name: "Formation",
      description: null,
      color: null,
      ticket: null,
    });
    expect(api.startActivity).not.toHaveBeenCalled();
  });

  it("fusionne un doublon dans l'activité choisie", async () => {
    const user = userEvent.setup();
    render(<CatalogView />);
    await screen.findByText("Gestoin mail");
    await user.click(within(rowOf("Gestoin mail")).getByRole("button", { name: "Fusionner…" }));

    const dialog = screen.getByRole("dialog", { name: /Fusionner/ });
    expect(dialog).toHaveTextContent("« Gestoin mail » n'a aucun créneau");
    const merge = within(dialog).getByRole("button", { name: "Fusionner" });
    expect(merge).toBeDisabled();
    await user.type(within(dialog).getByRole("searchbox"), "gestion");
    expect(within(dialog).getAllByRole("option")).toHaveLength(1);
    // Entrée dans la recherche choisit la première activité trouvée.
    await user.keyboard("{Enter}");
    expect(within(dialog).getByRole("option")).toHaveAttribute("aria-selected", "true");
    expect(dialog).toHaveTextContent("Conserver « Gestion mail »");
    await user.click(merge);
    expect(api.mergeActivities).toHaveBeenCalledWith(2, [3]);
    expect(await screen.findByText(/« Gestoin mail » fusionnée/)).toBeInTheDocument();
  });

  it("fait des références JIRA des liens quand l'adresse est configurée", async () => {
    const user = userEvent.setup();
    render(
      <PreferencesContext.Provider
        value={{ ...DEFAULT_PREFERENCES, jiraBaseUrl: "https://jira.example.fr" }}
      >
        <CatalogView />
      </PreferencesContext.Provider>,
    );
    const link = await screen.findByRole("link", { name: "IVLIS-123" });
    expect(link).toHaveAttribute("href", "https://jira.example.fr/browse/IVLIS-123");
    await user.click(link);
    expect(api.openJira).toHaveBeenCalledWith("IVLIS-123");
  });
});
