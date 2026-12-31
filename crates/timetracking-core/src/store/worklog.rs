//! Temps envoyés à JIRA (worklogs) : un worklog par créneau terminé.
//!
//! Chaque envoi est noté avec une copie de ce qui a été envoyé (ticket,
//! début, durée, commentaire). En la comparant au créneau tel qu'il est
//! maintenant, on sait s'il faut l'envoyer, le mettre à jour ou supprimer
//! son worklog. Rien n'est envoyé d'ici : le cœur ne fait que dire quoi faire.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use rusqlite::{OptionalExtension, Row, params};
use serde::Serialize;

use super::{Store, entry_select, entry_with_activity_from_row};
use crate::error::{Error, Result};
use crate::model::EntryWithActivity;
use crate::time;

/// En dessous d'une minute, un créneau n'est pas envoyé.
pub const MIN_SECONDS: i64 = 60;

/// Ce qui est envoyé (ou serait envoyé) pour un créneau.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorklogContent {
    pub issue_key: String,
    pub started_at: DateTime<Utc>,
    /// Durée exacte, arrondie à la seconde.
    pub seconds: i64,
    /// Note du créneau.
    pub comment: Option<String>,
}

/// Worklog déjà envoyé.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentWorklog {
    pub id: i64,
    /// `None` si le créneau a été supprimé depuis l'envoi.
    pub entry_id: Option<i64>,
    /// Identifiant du worklog dans JIRA.
    pub worklog_id: String,
    pub content: WorklogContent,
    pub sent_at: DateTime<Utc>,
}

/// Situation d'un créneau vis-à-vis de JIRA.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WorklogStatus {
    /// Jamais envoyé.
    ToSend,
    /// Identique à ce qui a été envoyé.
    Sent,
    /// Modifié depuis l'envoi : le worklog est à mettre à jour, ou à
    /// supprimer si le créneau n'a plus de ticket.
    Modified,
    /// Créneau supprimé depuis l'envoi : le worklog est à supprimer.
    Deleted,
    /// Aucun ticket : le créneau reste hors JIRA.
    NoTicket,
    /// Moins d'une minute : pas envoyé.
    TooShort,
    /// En cours : il pourra être envoyé une fois terminé.
    Running,
}

/// Un créneau (ou un worklog dont le créneau a été supprimé) et ce qu'il
/// faut faire dans JIRA.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorklogRow {
    /// `None` pour un créneau supprimé depuis l'envoi.
    pub entry: Option<EntryWithActivity>,
    /// Ce qui serait envoyé maintenant ; `None` s'il n'y a rien à envoyer.
    pub content: Option<WorklogContent>,
    pub sent: Option<SentWorklog>,
    pub status: WorklogStatus,
}

/// Ce qu'il faut faire dans JIRA pour mettre un créneau à jour.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorklogAction<'a> {
    Create(&'a WorklogContent),
    /// Même ticket : le worklog est modifié.
    Update {
        sent: &'a SentWorklog,
        content: &'a WorklogContent,
    },
    /// Le ticket a changé : l'ancien worklog est supprimé, un autre créé.
    Move {
        sent: &'a SentWorklog,
        content: &'a WorklogContent,
    },
    Delete(&'a SentWorklog),
}

/// Ce qui serait envoyé pour ce créneau, ou la raison pour laquelle il ne
/// l'est pas.
pub fn content_of(item: &EntryWithActivity) -> std::result::Result<WorklogContent, WorklogStatus> {
    let Some(end) = item.entry.ended_at else {
        return Err(WorklogStatus::Running);
    };
    let Some(key) = item.worklog_key() else {
        return Err(WorklogStatus::NoTicket);
    };
    let seconds = ((end - item.entry.started_at).num_milliseconds() + 500) / 1000;
    if seconds < MIN_SECONDS {
        return Err(WorklogStatus::TooShort);
    }
    Ok(WorklogContent {
        issue_key: key.to_string(),
        started_at: item.entry.started_at,
        seconds,
        comment: item.entry.note.clone(),
    })
}

impl WorklogRow {
    pub fn new(entry: Option<EntryWithActivity>, sent: Option<SentWorklog>) -> Self {
        let (content, status) = match &entry {
            None => (None, WorklogStatus::Deleted),
            Some(item) => match (content_of(item), &sent) {
                (Ok(content), Some(sent)) if content == sent.content => {
                    (Some(content), WorklogStatus::Sent)
                }
                (Ok(content), Some(_)) => (Some(content), WorklogStatus::Modified),
                (Ok(content), None) => (Some(content), WorklogStatus::ToSend),
                (Err(_), Some(_)) => (None, WorklogStatus::Modified),
                (Err(reason), None) => (None, reason),
            },
        };
        Self {
            entry,
            content,
            sent,
            status,
        }
    }

    /// Ce qu'il reste à faire dans JIRA, s'il y a quelque chose.
    pub fn action(&self) -> Option<WorklogAction<'_>> {
        match (&self.sent, &self.content) {
            (None, Some(content)) => Some(WorklogAction::Create(content)),
            (Some(sent), Some(content)) if sent.content == *content => None,
            (Some(sent), Some(content)) if sent.content.issue_key == content.issue_key => {
                Some(WorklogAction::Update { sent, content })
            }
            (Some(sent), Some(content)) => Some(WorklogAction::Move { sent, content }),
            (Some(sent), None) => Some(WorklogAction::Delete(sent)),
            (None, None) => None,
        }
    }

    fn started_at(&self) -> Option<DateTime<Utc>> {
        self.entry
            .as_ref()
            .map(|e| e.entry.started_at)
            .or(self.sent.as_ref().map(|s| s.content.started_at))
    }
}

const SENT_COLUMNS: &str =
    "id, entry_id, worklog_id, issue_key, started_at, seconds, comment, sent_at";

fn sent_from_row(row: &Row<'_>) -> rusqlite::Result<SentWorklog> {
    Ok(SentWorklog {
        id: row.get(0)?,
        entry_id: row.get(1)?,
        worklog_id: row.get(2)?,
        content: WorklogContent {
            issue_key: row.get(3)?,
            started_at: time::get(row, 4)?,
            seconds: row.get(5)?,
            comment: row.get(6)?,
        },
        sent_at: time::get(row, 7)?,
    })
}

impl Store {
    /// Créneaux commencés dans `[from, to[` et worklogs de créneaux
    /// supprimés depuis leur envoi, dans l'ordre chronologique.
    pub fn worklog_rows(&self, from: DateTime<Utc>, to: DateTime<Utc>) -> Result<Vec<WorklogRow>> {
        let (from, to) = (time::to_db(from), time::to_db(to));
        let mut sent: HashMap<i64, SentWorklog> = HashMap::new();
        let mut orphans = Vec::new();
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {SENT_COLUMNS} FROM jira_worklog WHERE entry_id IN \
             (SELECT id FROM time_entry WHERE started_at >= ?1 AND started_at < ?2) \
             OR (entry_id IS NULL AND started_at >= ?1 AND started_at < ?2)"
        ))?;
        for row in stmt.query_map([&from, &to], sent_from_row)? {
            let row = row?;
            match row.entry_id {
                Some(id) => {
                    sent.insert(id, row);
                }
                None => orphans.push(row),
            }
        }

        let mut stmt = self.conn.prepare(&entry_select(
            "WHERE e.started_at >= ?1 AND e.started_at < ?2 ORDER BY e.started_at",
        ))?;
        let entries = stmt.query_map([&from, &to], entry_with_activity_from_row)?;
        let mut rows = Vec::new();
        for item in entries {
            let item = item?;
            let sent = sent.remove(&item.entry.id);
            rows.push(WorklogRow::new(Some(item), sent));
        }
        rows.extend(orphans.into_iter().map(|s| WorklogRow::new(None, Some(s))));
        rows.sort_by_key(WorklogRow::started_at);
        Ok(rows)
    }

    /// État actuel d'un créneau.
    pub fn worklog_row_of_entry(&self, entry_id: i64) -> Result<WorklogRow> {
        let entry = self.entry(entry_id)?;
        let sent = self
            .conn
            .query_row(
                &format!("SELECT {SENT_COLUMNS} FROM jira_worklog WHERE entry_id = ?1"),
                [entry_id],
                sent_from_row,
            )
            .optional()?;
        Ok(WorklogRow::new(Some(entry), sent))
    }

    /// État actuel d'un worklog envoyé (son créneau a pu être supprimé).
    pub fn worklog_row_of_sent(&self, sent_id: i64) -> Result<WorklogRow> {
        let sent = self
            .conn
            .query_row(
                &format!("SELECT {SENT_COLUMNS} FROM jira_worklog WHERE id = ?1"),
                [sent_id],
                sent_from_row,
            )
            .optional()?
            .ok_or(Error::WorklogNotFound(sent_id))?;
        match sent.entry_id {
            Some(entry_id) => self.worklog_row_of_entry(entry_id),
            None => Ok(WorklogRow::new(None, Some(sent))),
        }
    }

    /// Note qu'un créneau a été envoyé (ou renvoyé) dans le worklog
    /// `worklog_id`, avec ce contenu.
    pub fn record_worklog(
        &mut self,
        entry_id: i64,
        worklog_id: &str,
        content: &WorklogContent,
        now: DateTime<Utc>,
    ) -> Result<SentWorklog> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM jira_worklog WHERE entry_id = ?1", [entry_id])?;
        tx.execute(
            "INSERT INTO jira_worklog (entry_id, entry_ref, issue_key, worklog_id, started_at, \
             seconds, comment, sent_at) VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                entry_id,
                content.issue_key,
                worklog_id,
                time::to_db(content.started_at),
                content.seconds,
                content.comment,
                time::to_db(time::truncate(now)),
            ],
        )?;
        let id = tx.last_insert_rowid();
        let sent = tx.query_row(
            &format!("SELECT {SENT_COLUMNS} FROM jira_worklog WHERE id = ?1"),
            [id],
            sent_from_row,
        )?;
        tx.commit()?;
        Ok(sent)
    }

    /// Oublie un worklog qui n'existe plus dans JIRA.
    pub fn forget_worklog(&self, sent_id: i64) -> Result<()> {
        self.conn
            .execute("DELETE FROM jira_worklog WHERE id = ?1", [sent_id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::EntryDraft;
    use chrono::{Duration, TimeZone};

    fn at(h: u32, m: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 17, h, m, 0).unwrap()
    }

    fn now() -> DateTime<Utc> {
        at(18, 0)
    }

    fn day(s: &Store) -> Vec<WorklogRow> {
        s.worklog_rows(at(0, 0), at(23, 59)).unwrap()
    }

    fn statuses(s: &Store) -> Vec<WorklogStatus> {
        day(s).into_iter().map(|r| r.status).collect()
    }

    fn draft(activity_id: i64, from: (u32, u32), to: (u32, u32)) -> EntryDraft {
        EntryDraft {
            activity_id,
            started_at: at(from.0, from.1),
            ended_at: Some(at(to.0, to.1)),
            note: None,
            ticket: None,
        }
    }

    /// Envoie (pour de faux) tout ce qui est à envoyer.
    fn send_all(s: &mut Store) {
        for row in day(s) {
            if let (Some(item), Some(content)) = (&row.entry, &row.content) {
                s.record_worklog(item.entry.id, "w", content, now())
                    .unwrap();
            }
        }
    }

    #[test]
    fn etats_avant_envoi() {
        let mut s = Store::open_in_memory().unwrap();
        let ticket = s.create_activity("IVLIS-1 export", None, at(8, 0)).unwrap();
        let support = s
            .create_activity("Support client V2", None, at(8, 0))
            .unwrap();
        s.create_entry(&draft(ticket.id, (9, 0), (10, 0)), false, now())
            .unwrap();
        s.create_entry(&draft(support.id, (10, 0), (11, 0)), false, now())
            .unwrap();
        let mut short = draft(ticket.id, (11, 0), (11, 0));
        short.ended_at = Some(at(11, 0) + Duration::seconds(59));
        s.create_entry(&short, false, now()).unwrap();
        s.start(ticket.id, at(12, 0)).unwrap();

        let rows = day(&s);
        assert_eq!(
            rows.iter().map(|r| r.status).collect::<Vec<_>>(),
            [
                WorklogStatus::ToSend,
                WorklogStatus::NoTicket,
                WorklogStatus::TooShort,
                WorklogStatus::Running
            ]
        );
        assert_eq!(
            rows[0].content,
            Some(WorklogContent {
                issue_key: "IVLIS-1".into(),
                started_at: at(9, 0),
                seconds: 3600,
                comment: None,
            })
        );
        assert!(matches!(rows[0].action(), Some(WorklogAction::Create(_))));
        assert!(rows[1..].iter().all(|r| r.action().is_none()));
    }

    #[test]
    fn ticket_du_creneau_puis_de_l_activite_puis_du_nom() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_activity("IVLIS-1 export", None, at(8, 0)).unwrap();
        let id = s
            .create_entry(&draft(a.id, (9, 0), (10, 0)), false, now())
            .unwrap()
            .value
            .entry
            .id;
        let key = |s: &Store| day(s)[0].content.as_ref().unwrap().issue_key.clone();
        assert_eq!(key(&s), "IVLIS-1");
        s.set_activity_ticket(a.id, Some("ivlis-2")).unwrap();
        assert_eq!(key(&s), "IVLIS-2");
        s.set_entry_ticket(id, Some("IVLIS-3")).unwrap();
        assert_eq!(key(&s), "IVLIS-3");
        assert!(matches!(
            s.set_entry_ticket(id, Some("pas un ticket")),
            Err(Error::InvalidJiraKey(_))
        ));
    }

    #[test]
    fn suit_les_modifications_apres_envoi() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_activity("IVLIS-1", None, at(8, 0)).unwrap();
        let b = s.create_activity("Réunion", None, at(8, 0)).unwrap();
        let first = s
            .create_entry(&draft(a.id, (9, 0), (10, 0)), false, now())
            .unwrap()
            .value
            .entry
            .id;
        s.create_entry(&draft(a.id, (10, 0), (11, 0)), false, now())
            .unwrap();
        send_all(&mut s);
        assert_eq!(statuses(&s), [WorklogStatus::Sent, WorklogStatus::Sent]);

        // Note ajoutée : mise à jour du même worklog.
        let mut changed = draft(a.id, (9, 0), (10, 0));
        changed.note = Some("revue".into());
        let edit = s.update_entry(first, &changed, false, now()).unwrap();
        let rows = day(&s);
        assert_eq!(rows[0].status, WorklogStatus::Modified);
        assert!(matches!(
            rows[0].action(),
            Some(WorklogAction::Update { .. })
        ));

        // Annuler revient exactement à ce qui a été envoyé.
        s.undo(&edit.undo).unwrap();
        assert_eq!(day(&s)[0].status, WorklogStatus::Sent);

        // Autre ticket : l'ancien worklog est supprimé, un autre créé.
        s.set_entry_ticket(first, Some("IVLIS-9")).unwrap();
        assert!(matches!(
            day(&s)[0].action(),
            Some(WorklogAction::Move { .. })
        ));

        // Plus de ticket : le worklog est à supprimer.
        s.update_entry(first, &draft(b.id, (9, 0), (10, 0)), false, now())
            .unwrap();
        let rows = day(&s);
        assert_eq!(rows[0].status, WorklogStatus::Modified);
        assert!(matches!(rows[0].action(), Some(WorklogAction::Delete(_))));
    }

    #[test]
    fn suppression_puis_annulation() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_activity("IVLIS-1", None, at(8, 0)).unwrap();
        let id = s
            .create_entry(&draft(a.id, (9, 0), (10, 0)), false, now())
            .unwrap()
            .value
            .entry
            .id;
        send_all(&mut s);

        let deleted = s.delete_entry(id).unwrap();
        let rows = day(&s);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].status, WorklogStatus::Deleted);
        assert!(rows[0].entry.is_none());
        let sent_id = rows[0].sent.as_ref().unwrap().id;
        assert!(matches!(rows[0].action(), Some(WorklogAction::Delete(_))));
        assert_eq!(
            s.worklog_row_of_sent(sent_id).unwrap().status,
            WorklogStatus::Deleted
        );

        s.undo(&deleted.undo).unwrap();
        assert_eq!(statuses(&s), [WorklogStatus::Sent]);

        // Supprimé dans JIRA : oublié.
        s.delete_entry(id).unwrap();
        s.forget_worklog(sent_id).unwrap();
        assert!(day(&s).is_empty());
    }

    #[test]
    fn un_creneau_ajuste_par_un_voisin_devient_modifie() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_activity("IVLIS-1", None, at(8, 0)).unwrap();
        s.create_entry(&draft(a.id, (9, 0), (11, 0)), false, now())
            .unwrap();
        send_all(&mut s);
        // Un créneau inséré au milieu coupe le premier en deux.
        s.create_entry(&draft(a.id, (10, 0), (10, 30)), true, now())
            .unwrap();
        assert_eq!(
            statuses(&s),
            [
                WorklogStatus::Modified,
                WorklogStatus::ToSend,
                WorklogStatus::ToSend
            ]
        );
    }

    #[test]
    fn renvoyer_remplace_la_trace_precedente() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_activity("IVLIS-1", None, at(8, 0)).unwrap();
        let id = s
            .create_entry(&draft(a.id, (9, 0), (10, 0)), false, now())
            .unwrap()
            .value
            .entry
            .id;
        send_all(&mut s);
        s.set_entry_ticket(id, Some("IVLIS-2")).unwrap();
        let content = day(&s)[0].content.clone().unwrap();
        let sent = s.record_worklog(id, "w2", &content, now()).unwrap();
        let row = s.worklog_row_of_entry(id).unwrap();
        assert_eq!(row.status, WorklogStatus::Sent);
        assert_eq!(row.sent, Some(sent));
        let count: i64 = s
            .conn
            .query_row("SELECT COUNT(*) FROM jira_worklog", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn periode_selon_le_debut_du_creneau() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_activity("IVLIS-1", None, at(8, 0)).unwrap();
        s.create_entry(&draft(a.id, (9, 0), (10, 0)), false, now())
            .unwrap();
        assert_eq!(s.worklog_rows(at(9, 30), at(23, 0)).unwrap().len(), 0);
        assert_eq!(s.worklog_rows(at(9, 0), at(9, 1)).unwrap().len(), 1);
    }
}
