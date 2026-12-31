import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activity, closed, mockApi, running } from "../test/api";
import { EntryDialog, type DialogTarget } from "./EntryDialog";

vi.mock("../api");

let api: ReturnType<typeof mockApi>;

const local = (d: number, h: number, m = 0, s = 0) => new Date(2026, 11, d, h, m, s);
const ivlis = activity({ id: 1, name: "IVLIS-123 export", jiraKey: "IVLIS-123" });
const mail = activity({ id: 2, name: "Gestion mail" });

function renderDialog(target: DialogTarget) {
  const onClose = vi.fn();
  const onEdited = vi.fn();
  render(<EntryDialog target={target} onClose={onClose} onEdited={onEdited} />);
  return { onClose, onEdited, user: userEvent.setup() };
}

const field = (name: string) => screen.getByLabelText(name);
const button = (name: string) => screen.getByRole("button", { name });

/** Créneau terminé du 17/12, 9 h – 10 h, avec des secondes. */
const existing = closed(
  mail,
  local(17, 9, 0, 42).toISOString(),
  local(17, 10, 0, 7).toISOString(),
  "tri",
);

describe("EntryDialog", () => {
  beforeEach(() => {
    api = mockApi();
    api.searchActivities.mockImplementation((q) =>
      Promise.resolve([ivlis, mail].filter((a) => a.name.toLowerCase().includes(q.toLowerCase()))),
    );
  });

  it("crée un créneau pour une activité existante choisie au clavier", async () => {
    const { onClose, onEdited, user } = renderDialog({
      kind: "create",
      start: local(17, 14),
      end: local(17, 15, 30),
    });
    expect(screen.getByRole("heading", { name: "Nouveau créneau" })).toBeInTheDocument();
    expect(field("Début")).toHaveValue("14:00");
    expect(field("Fin")).toHaveValue("15:30");
    expect(screen.getByText("1 h 30")).toBeInTheDocument();

    const combo = screen.getByRole("combobox", { name: "Activité" });
    expect(combo).toHaveFocus();
    await user.type(combo, "ivl");
    const option = await screen.findByRole("option", { name: /IVLIS-123 export/ });
    expect(option).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(combo).toHaveValue("IVLIS-123 export");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await user.type(field("Note"), "  revue ");
    await user.click(button("Enregistrer"));
    expect(api.createEntry).toHaveBeenCalledWith(
      {
        activityId: 1,
        startedAt: local(17, 14).toISOString(),
        endedAt: local(17, 15, 30).toISOString(),
        note: "revue",
        ticket: null,
      },
      false,
    );
    expect(api.ensureActivity).not.toHaveBeenCalled();
    await waitFor(() => expect(onEdited).toHaveBeenCalledWith("Créneau ajouté"));
    expect(onClose).toHaveBeenCalled();
  });

  it("crée l'activité si le nom saisi est nouveau", async () => {
    const { user } = renderDialog({ kind: "create", start: local(17, 14), end: local(17, 15) });
    const combo = screen.getByRole("combobox", { name: "Activité" });
    await user.type(combo, "Génération build");
    expect(
      await screen.findByRole("option", { name: "Nouvelle activité « Génération build »" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(api.ensureActivity).toHaveBeenCalledWith("Génération build"));
    expect(api.createEntry).toHaveBeenCalledWith(
      expect.objectContaining({ activityId: (await api.ensureActivity.mock.results[0]!.value).id }),
      false,
    );
  });

  it("exige un nom d'activité", async () => {
    const { user } = renderDialog({ kind: "create", start: local(17, 14), end: local(17, 15) });
    await user.click(button("Enregistrer"));
    expect(screen.getByRole("alert")).toHaveTextContent("Le nom de l'activité est obligatoire");
    expect(api.createEntry).not.toHaveBeenCalled();
  });

  it("modifie un créneau sans décaler les heures non touchées", async () => {
    const { onEdited, user } = renderDialog({ kind: "edit", item: existing });
    expect(screen.getByRole("heading", { name: "Modifier le créneau" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Activité" })).toHaveValue("Gestion mail");
    expect(field("Jour")).toHaveValue("2026-12-17");
    expect(field("Note")).toHaveValue("tri");

    fireEvent.change(field("Fin"), { target: { value: "10:45" } });
    await user.clear(field("Note"));
    await user.click(button("Enregistrer"));
    expect(api.updateEntry).toHaveBeenCalledWith(
      existing.entry.id,
      {
        activityId: mail.id,
        startedAt: existing.entry.startedAt,
        endedAt: local(17, 10, 45).toISOString(),
        note: null,
        ticket: null,
      },
      false,
    );
    await waitFor(() => expect(onEdited).toHaveBeenCalledWith("Créneau modifié"));
  });

  it("signale un chevauchement et propose d'ajuster les voisins", async () => {
    const neighbor = closed(ivlis, local(17, 10).toISOString(), local(17, 11).toISOString());
    api.updateEntry.mockResolvedValueOnce({ status: "conflict", conflicts: [neighbor] });
    const { onEdited, user } = renderDialog({ kind: "edit", item: existing });
    fireEvent.change(field("Fin"), { target: { value: "10:30" } });
    await user.click(button("Enregistrer"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Ce créneau chevauche la saisie");
    expect(within(alert).getByRole("listitem")).toHaveTextContent("IVLIS-123 export");
    expect(onEdited).not.toHaveBeenCalled();

    await user.click(button("Ajuster les créneaux voisins"));
    expect(api.updateEntry).toHaveBeenLastCalledWith(
      existing.entry.id,
      expect.objectContaining({ endedAt: local(17, 10, 30).toISOString() }),
      true,
    );
    await waitFor(() => expect(onEdited).toHaveBeenCalledWith("Créneau modifié"));
  });

  it("revient à la saisie après un chevauchement", async () => {
    api.updateEntry.mockResolvedValueOnce({ status: "conflict", conflicts: [closed(ivlis)] });
    const { user } = renderDialog({ kind: "edit", item: existing });
    await user.click(button("Enregistrer"));
    await user.click(await screen.findByRole("button", { name: "Modifier la saisie" }));
    expect(button("Enregistrer")).toBeInTheDocument();
  });

  it("affiche l'erreur renvoyée par le cœur", async () => {
    api.updateEntry.mockRejectedValueOnce("un créneau ne peut pas se situer dans le futur");
    const { onClose, user } = renderDialog({ kind: "edit", item: existing });
    await user.click(button("Enregistrer"));
    expect(await screen.findByRole("alert")).toHaveTextContent("dans le futur");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("supprime le créneau", async () => {
    const { onEdited, user } = renderDialog({ kind: "edit", item: existing });
    await user.click(button("Supprimer"));
    expect(api.deleteEntry).toHaveBeenCalledWith(existing.entry.id);
    await waitFor(() => expect(onEdited).toHaveBeenCalledWith("Créneau supprimé"));
  });

  it("scinde le créneau à l'heure choisie", async () => {
    const { onEdited, user } = renderDialog({ kind: "edit", item: existing });
    await user.click(button("Scinder…"));
    const time = field("Heure de scission");
    expect(time).toHaveValue("09:30");
    fireEvent.change(time, { target: { value: "09:20" } });
    await user.click(button("Scinder"));
    expect(api.splitEntry).toHaveBeenCalledWith(existing.entry.id, local(17, 9, 20).toISOString());
    await waitFor(() => expect(onEdited).toHaveBeenCalledWith("Créneau scindé"));

    fireEvent.change(field("Heure de scission"), { target: { value: "11:00" } });
    await user.click(button("Scinder"));
    expect(screen.getByRole("alert")).toHaveTextContent("à l'intérieur du créneau");
  });

  it("scinde avec Entrée dans le champ de l'heure", async () => {
    const { user } = renderDialog({ kind: "edit", item: existing });
    await user.click(button("Scinder…"));
    expect(field("Heure de scission")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(api.splitEntry).toHaveBeenCalledWith(existing.entry.id, local(17, 9, 30).toISOString());
    expect(api.updateEntry).not.toHaveBeenCalled();
  });

  it("garde en cours le créneau en cours, ou l'arrête si on décoche", async () => {
    const current = running(ivlis, local(17, 14).toISOString());
    const { user } = renderDialog({ kind: "edit", item: current });
    expect(field("Fin")).toHaveValue("en cours");
    await user.click(button("Enregistrer"));
    expect(api.updateEntry).toHaveBeenCalledWith(
      current.entry.id,
      expect.objectContaining({ startedAt: current.entry.startedAt, endedAt: null }),
      false,
    );

    await user.click(screen.getByRole("checkbox", { name: /En cours/ }));
    fireEvent.change(field("Fin"), { target: { value: "15:10" } });
    await user.click(button("Enregistrer"));
    expect(api.updateEntry).toHaveBeenLastCalledWith(
      current.entry.id,
      expect.objectContaining({ endedAt: local(17, 15, 10).toISOString() }),
      false,
    );
  });

  it("se ferme avec Échap", async () => {
    const { onClose } = renderDialog({ kind: "edit", item: existing });
    await act(async () => {
      fireEvent.keyDown(field("Début"), { key: "Escape" });
    });
    expect(onClose).toHaveBeenCalled();
  });
  it("associe un ticket JIRA à ce seul créneau", async () => {
    const { onEdited, user } = renderDialog({ kind: "edit", item: existing });
    const ticket = field("Ticket JIRA de ce créneau");
    expect(ticket).toHaveAttribute("placeholder", "aucun");
    expect(screen.getByText(/ce créneau reste hors JIRA/)).toBeInTheDocument();
    await user.type(ticket, "pas un ticket");
    await user.click(button("Enregistrer"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "« pas un ticket » n'est pas une référence JIRA",
    );
    expect(api.updateEntry).not.toHaveBeenCalled();
    await user.clear(ticket);
    await user.type(ticket, " ivlis-456 ");
    await user.click(button("Enregistrer"));
    expect(api.updateEntry).toHaveBeenCalledWith(
      existing.entry.id,
      expect.objectContaining({ ticket: "IVLIS-456" }),
      false,
    );
    expect(onEdited).toHaveBeenCalledWith("Créneau modifié");
  });

  it("propose le ticket de l'activité", () => {
    renderDialog({ kind: "edit", item: closed(ivlis) });
    expect(field("Ticket JIRA de ce créneau")).toHaveAttribute("placeholder", "IVLIS-123");
    expect(screen.getByText(/envoyé sur IVLIS-123, le ticket de l'activité/)).toBeInTheDocument();
  });
});
