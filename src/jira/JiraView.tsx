import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getJiraAccount,
  onJiraProgress,
  onPreferencesChanged,
  onTrackingChanged,
  openJira,
  sendWorklogs,
  worklogRows,
  type EntryWithActivity,
  type JiraAccount,
  type SendProgress,
  type WorklogRow,
} from "../api";
import { activityColor } from "../calendar/colors";
import { dayKey, parseDayKey } from "../calendar/period";
import { ActivityName } from "../components/ActivityName";
import { useEntryEditing } from "../editing/useEntryEditing";
import { formatDuration } from "../format";
import { useNow } from "../hooks/useNow";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { periodBounds, periodLabel, periodOfChoice, type RangeChoice } from "../table/rows";
import { TicketDialog } from "./TicketDialog";
import {
  actionable,
  actionLabel,
  groupByDay,
  rowDuration,
  rowKey,
  rowTicket,
  JIRA_PRESETS,
  STATUS_LABELS,
} from "./worklogs";

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

const longDayLabel = (d: Date) =>
  d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

const sentLabel = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "x" : ""}`;

interface Props {
  range: RangeChoice;
  onRangeChange: (range: RangeChoice) => void;
  /** Ouvre l'onglet Réglages (compte JIRA à configurer). */
  onOpenSettings: () => void;
}

/**
 * Envoi des temps vers JIRA : les créneaux de la période avec leur état ;
 * ceux à envoyer, à mettre à jour ou à retirer sont cochés, et partent d'un
 * clic. Rien n'est envoyé sans cette action.
 */
export function JiraView({ range, onRangeChange, onOpenSettings }: Props) {
  const now = useNow(30_000);
  const [rows, setRows] = useState<WorklogRow[]>([]);
  const [account, setAccount] = useState<JiraAccount | null>(null);
  // Lignes décochées par l'utilisateur : les autres lignes à traiter sont cochées.
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Map<string, string>>(new Map());
  const [progress, setProgress] = useState<SendProgress | null>(null);
  const [ticketFor, setTicketFor] = useState<EntryWithActivity | null>(null);
  const [error, setError] = useState<string | null>(null);

  const editing = useEntryEditing((e) => setError(String(e)));
  const { openEdit, notify, undo } = editing;

  const todayKey = dayKey(new Date(now));
  const period = useMemo(() => {
    const today = parseDayKey(todayKey);
    return today ? periodOfChoice(range, today) : null;
  }, [range, todayKey]);
  const fromIso = period?.start.toISOString();
  const toIso = period?.end.toISOString();

  const load = useCallback(() => {
    getJiraAccount()
      .then(setAccount)
      .catch((e: unknown) => setError(String(e)));
    if (!fromIso || !toIso) return;
    worklogRows(fromIso, toIso)
      .then((list) => {
        setRows(list);
        setError(null);
      })
      .catch((e: unknown) => setError(String(e)));
  }, [fromIso, toIso]);
  useEffect(() => {
    load();
  }, [load]);
  useTauriEvent(onTrackingChanged, load);
  useTauriEvent(onPreferencesChanged, load);
  useEffect(() => {
    const unlisten = onJiraProgress(setProgress);
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  const pending = rows.filter(actionable);
  const selected = pending.filter((r) => !excluded.has(rowKey(r)));
  const selectedTotal = selected.reduce((sum, r) => sum + rowDuration(r, now), 0);
  const configured = account !== null && account.baseUrl && account.email && account.hasToken;
  const sending = progress !== null && progress.done < progress.total;

  const toggle = (row: WorklogRow) =>
    setExcluded((set) => {
      const next = new Set(set);
      const key = rowKey(row);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const allSelected = pending.length > 0 && selected.length === pending.length;
  const toggleAll = () => setExcluded(allSelected ? new Set(pending.map(rowKey)) : new Set());

  const choosePreset = (preset: RangeChoice["preset"]) => {
    const bounds = period ? periodBounds(period) : { from: range.from, to: range.to };
    onRangeChange({
      preset,
      ...(preset === "custom" ? bounds : { from: range.from, to: range.to }),
    });
  };

  const send = () => {
    if (selected.length === 0 || sending) return;
    const entryIds = selected.flatMap((r) => (r.entry ? [r.entry.entry.id] : []));
    const sentIds = selected.flatMap((r) => (!r.entry && r.sent ? [r.sent.id] : []));
    setError(null);
    setFailures(new Map());
    setProgress({ done: 0, total: selected.length });
    sendWorklogs(entryIds, sentIds)
      .then((report) => {
        setFailures(
          new Map(
            report.failures.map((f) => [
              f.entryId !== null ? `e${f.entryId}` : `s${f.sentId ?? 0}`,
              f.message,
            ]),
          ),
        );
        const failed = report.failures.length;
        notify(
          failed === 0
            ? `${plural(report.done, "créneau")} à jour dans JIRA`
            : `${plural(report.done, "créneau")} à jour, ${failed} en échec`,
        );
      })
      .catch((e: unknown) => setError(String(e)))
      .finally(() => {
        setProgress(null);
        load();
      });
  };

  const renderRow = (row: WorklogRow) => {
    const key = rowKey(row);
    const item = row.entry;
    const ticket = rowTicket(row);
    const action = actionLabel(row);
    const failure = failures.get(key);
    const checkable = actionable(row);
    const start = item?.entry.startedAt ?? row.sent?.content.startedAt ?? "";
    const end = item ? item.entry.endedAt : null;
    return (
      <tr key={key} className={`worklog-row status-${row.status}`}>
        <td className="check">
          {checkable && (
            <input
              type="checkbox"
              aria-label={`Envoyer le créneau de ${clock(start)}`}
              checked={!excluded.has(key)}
              disabled={sending}
              onChange={() => toggle(row)}
            />
          )}
        </td>
        <td className="num nowrap">
          {clock(start)}
          {item && <> – {end ? clock(end) : "…"}</>}
        </td>
        <td className="num">{formatDuration(rowDuration(row, now))}</td>
        <td>
          {item ? (
            <button
              className="link-button"
              title="Modifier le créneau"
              onClick={() => openEdit(item)}
            >
              <span className="swatch" style={{ background: activityColor(item.activity) }} />
              <ActivityName activity={item.activity} />
            </button>
          ) : (
            <span className="muted">Créneau supprimé</span>
          )}
        </td>
        <td className="nowrap">
          {ticket && (
            <a
              className="jira-key jira-link"
              href={account?.baseUrl ? `${account.baseUrl}/browse/${ticket}` : undefined}
              title={`Ouvrir ${ticket} dans JIRA`}
              onClick={(e) => {
                e.preventDefault();
                openJira(ticket).catch(() => undefined);
              }}
            >
              {ticket}
            </a>
          )}
          {item && (
            <button
              className="link-button ticket-button"
              disabled={sending}
              title="Associer un ticket à ce créneau ou à son activité"
              onClick={() => setTicketFor(item)}
            >
              {ticket ? "Changer…" : "Associer un ticket…"}
            </button>
          )}
        </td>
        <td className="clamp" title={row.content?.comment ?? row.sent?.content.comment ?? ""}>
          {item ? item.entry.note : row.sent?.content.comment}
        </td>
        <td>
          <span className={`badge worklog-${row.status}`}>{STATUS_LABELS[row.status]}</span>
          {row.status === "sent" && row.sent && (
            <span className="muted small"> le {sentLabel(row.sent.sentAt)}</span>
          )}
          {action && <span className="muted small"> · {action}</span>}
          {failure && (
            <span className="error small worklog-failure" role="alert">
              {failure}
            </span>
          )}
        </td>
      </tr>
    );
  };

  const groups = groupByDay(rows);
  return (
    <section className="table-view jira-view" aria-label="JIRA">
      <header className="table-toolbar">
        <div className="segmented" role="group" aria-label="Période">
          {JIRA_PRESETS.map((p) => (
            <button
              key={p.id}
              aria-pressed={range.preset === p.id}
              onClick={() => choosePreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {range.preset === "custom" && (
          <span className="inline-form">
            <label>
              du{" "}
              <input
                type="date"
                aria-label="Premier jour"
                value={range.from}
                onChange={(e) => onRangeChange({ ...range, from: e.target.value })}
              />
            </label>
            <label>
              au{" "}
              <input
                type="date"
                aria-label="Dernier jour"
                value={range.to}
                onChange={(e) => onRangeChange({ ...range, to: e.target.value })}
              />
            </label>
          </span>
        )}
        <span className="spacer" />
        <p className="table-summary" aria-live="polite">
          {period ? (
            <span className="first-upper">{periodLabel(period)}</span>
          ) : (
            <span className="error">
              Période invalide : le premier jour doit précéder le dernier.
            </span>
          )}
        </p>
      </header>

      {account && !configured && (
        <div className="notice" role="status">
          <span>
            Pour envoyer vos temps, renseignez dans les Réglages l'adresse de votre site JIRA Cloud,
            votre adresse e-mail Atlassian et un jeton d'API.
          </span>
          <button onClick={onOpenSettings}>Ouvrir les Réglages</button>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="table-scroll">
        <table className="entries worklogs">
          <thead>
            <tr>
              <th scope="col" className="check">
                <input
                  type="checkbox"
                  aria-label="Tout cocher"
                  checked={allSelected}
                  disabled={pending.length === 0 || sending}
                  onChange={toggleAll}
                />
              </th>
              <th scope="col" className="num">
                Horaires
              </th>
              <th scope="col" className="num">
                Durée
              </th>
              <th scope="col">Activité</th>
              <th scope="col">Ticket</th>
              <th scope="col">Note (commentaire)</th>
              <th scope="col">État</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.key} className="group">
              <tr className="group-row">
                <th colSpan={7} scope="rowgroup" className="first-upper">
                  {longDayLabel(group.day)}
                  <span className="muted">
                    {" "}
                    · {formatDuration(group.rows.reduce((s, r) => s + rowDuration(r, now), 0))}
                  </span>
                </th>
              </tr>
              {group.rows.map(renderRow)}
            </tbody>
          ))}
        </table>
        {period && rows.length === 0 && (
          <p className="empty-state">Aucun créneau sur cette période.</p>
        )}
      </div>

      <footer className="table-toolbar send-bar">
        <span aria-live="polite">
          {sending && progress
            ? `Envoi vers JIRA… ${progress.done} / ${progress.total}`
            : pending.length === 0
              ? rows.length > 0
                ? "Rien à envoyer : JIRA est à jour pour cette période."
                : ""
              : `${plural(selected.length, "créneau")} coché${selected.length > 1 ? "s" : ""} sur ${pending.length} à traiter · ${formatDuration(selectedTotal)}`}
        </span>
        <span className="spacer" />
        <button
          className="primary"
          disabled={!configured || selected.length === 0 || sending}
          title={configured ? undefined : "Configurez d'abord JIRA dans les Réglages"}
          onClick={send}
        >
          Envoyer à JIRA
        </button>
      </footer>

      {ticketFor && (
        <TicketDialog
          item={ticketFor}
          onClose={() => setTicketFor(null)}
          onSaved={(message, undoable) =>
            undoable
              ? notify(message, { label: "Annuler", title: "Annuler (Ctrl+Z)", run: undo })
              : notify(message)
          }
        />
      )}
      {editing.ui}
    </section>
  );
}
