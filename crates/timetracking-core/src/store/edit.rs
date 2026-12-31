//! Modification manuelle des créneaux (calendrier et fenêtre d'édition).
//!
//! Chaque modification se fait dans une transaction et renvoie un [`Undo`] qui
//! permet de revenir exactement à l'état précédent.
//!
//! Deux créneaux ne peuvent pas se chevaucher. Quand une modification en
//! créerait un, elle est refusée avec [`Error::Overlap`], qui liste les
//! créneaux en cause ; l'appelant peut alors la refaire en demandant
//! d'ajuster les voisins (`adjust = true`) :
//!
//! - un voisin entièrement recouvert est supprimé ;
//! - un voisin qui englobe le créneau est coupé en deux autour de lui ;
//! - un voisin qui déborde d'un côté est raccourci de ce côté.
//!
//! Le créneau en cours est traité comme s'il se terminait maintenant.

use chrono::{DateTime, Duration, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;

use super::{Store, clean_optional, entry_select, entry_with_activity_from_row};
use crate::error::{Error, Result};
use crate::model::{EntryWithActivity, TimeEntry};
use crate::{jira, time};

/// Une heure de fin un peu dans le futur (magnétisme du calendrier sur
/// 5 minutes) est ramenée à maintenant ; au-delà, elle est refusée.
const FUTURE_TOLERANCE: Duration = Duration::minutes(5);

/// Contenu d'un créneau saisi par l'utilisateur.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryDraft {
    pub activity_id: i64,
    pub started_at: DateTime<Utc>,
    /// `None` uniquement pour le créneau en cours, qui le reste.
    pub ended_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub note: Option<String>,
    /// Ticket JIRA associé à ce seul créneau (voir [`jira::clean_ticket`]).
    #[serde(default)]
    pub ticket: Option<String>,
}

/// De quoi annuler une modification : les lignes à remettre telles qu'elles
/// étaient et celles, créées par la modification, à supprimer.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Undo {
    restore: Vec<TimeEntry>,
    remove: Vec<i64>,
}

impl Undo {
    pub fn is_empty(&self) -> bool {
        self.restore.is_empty() && self.remove.is_empty()
    }
}

/// Résultat d'une modification, accompagné de son annulation.
#[derive(Debug, Clone, PartialEq)]
pub struct Edited<T> {
    pub value: T,
    pub undo: Undo,
}

/// Créneau saisi, vérifié et ramené à la précision stockée.
struct Checked {
    activity_id: i64,
    start: DateTime<Utc>,
    end: Option<DateTime<Utc>>,
    /// Fin effective : `end`, ou maintenant pour le créneau en cours.
    until: DateTime<Utc>,
    note: Option<String>,
    ticket: Option<String>,
}

/// Applique les écritures d'une transaction en notant comment les défaire.
#[derive(Default)]
struct Recorder {
    undo: Undo,
}

impl Recorder {
    /// Mémorise l'état d'origine d'une ligne, la première fois seulement.
    fn remember(&mut self, conn: &Connection, id: i64) -> Result<()> {
        let known = self.undo.remove.contains(&id) || self.undo.restore.iter().any(|e| e.id == id);
        if !known {
            self.undo.restore.push(raw_entry(conn, id)?);
        }
        Ok(())
    }

    fn update(&mut self, conn: &Connection, entry: &TimeEntry) -> Result<()> {
        self.remember(conn, entry.id)?;
        conn.execute(
            "UPDATE time_entry SET activity_id = ?1, started_at = ?2, ended_at = ?3, note = ?4, \
             ticket = ?5 WHERE id = ?6",
            params![
                entry.activity_id,
                time::to_db(entry.started_at),
                entry.ended_at.map(time::to_db),
                entry.note,
                entry.ticket,
                entry.id
            ],
        )?;
        Ok(())
    }

    fn delete(&mut self, conn: &Connection, id: i64) -> Result<()> {
        self.remember(conn, id)?;
        conn.execute("DELETE FROM time_entry WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Ajoute un créneau ; seuls son activité, sa note et son ticket sont
    /// repris de `like`.
    fn insert(
        &mut self,
        conn: &Connection,
        like: &TimeEntry,
        start: DateTime<Utc>,
        end: Option<DateTime<Utc>>,
    ) -> Result<i64> {
        conn.execute(
            "INSERT INTO time_entry (activity_id, started_at, ended_at, note, ticket) \
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                like.activity_id,
                time::to_db(start),
                end.map(time::to_db),
                like.note,
                like.ticket
            ],
        )?;
        let id = conn.last_insert_rowid();
        self.undo.remove.push(id);
        Ok(id)
    }
}

fn raw_entry(conn: &Connection, id: i64) -> Result<TimeEntry> {
    conn.query_row(
        "SELECT id, activity_id, started_at, ended_at, note, ticket FROM time_entry WHERE id = ?1",
        [id],
        |r| {
            Ok(TimeEntry {
                id: r.get(0)?,
                activity_id: r.get(1)?,
                started_at: time::get(r, 2)?,
                ended_at: time::get_opt(r, 3)?,
                note: r.get(4)?,
                ticket: r.get(5)?,
            })
        },
    )
    .optional()?
    .ok_or(Error::EntryNotFound(id))
}

fn entry_with_activity(conn: &Connection, id: i64) -> Result<EntryWithActivity> {
    conn.query_row(
        &entry_select("WHERE e.id = ?1"),
        [id],
        entry_with_activity_from_row,
    )
    .optional()?
    .ok_or(Error::EntryNotFound(id))
}

/// Créneaux (autres que `exclude`) qui chevauchent `[start, until[`, le
/// créneau en cours étant considéré comme se terminant à `now`.
fn overlapping(
    conn: &Connection,
    start: DateTime<Utc>,
    until: DateTime<Utc>,
    exclude: Option<i64>,
    now: DateTime<Utc>,
) -> Result<Vec<EntryWithActivity>> {
    let mut stmt = conn.prepare(&entry_select(
        "WHERE e.id IS NOT ?3 AND e.started_at < ?2 AND COALESCE(e.ended_at, ?4) > ?1 \
         ORDER BY e.started_at",
    ))?;
    let rows = stmt.query_map(
        params![
            time::to_db(start),
            time::to_db(until),
            exclude,
            time::to_db(now)
        ],
        entry_with_activity_from_row,
    )?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Libère la place `[start, until[` en supprimant, coupant ou raccourcissant
/// les créneaux voisins.
fn make_room(
    rec: &mut Recorder,
    conn: &Connection,
    start: DateTime<Utc>,
    until: DateTime<Utc>,
    exclude: Option<i64>,
    now: DateTime<Utc>,
) -> Result<()> {
    for neighbor in overlapping(conn, start, until, exclude, now)? {
        let mut entry = neighbor.entry;
        let before = entry.started_at < start;
        let after = entry.ended_at.unwrap_or(now) > until;
        match (before, after) {
            (false, false) => rec.delete(conn, entry.id)?,
            (true, true) => {
                let end = entry.ended_at;
                entry.ended_at = Some(start);
                rec.update(conn, &entry)?;
                rec.insert(conn, &entry, until, end)?;
            }
            (true, false) => {
                entry.ended_at = Some(start);
                rec.update(conn, &entry)?;
            }
            (false, true) => {
                entry.started_at = until;
                rec.update(conn, &entry)?;
            }
        }
    }
    Ok(())
}

/// Range l'activité parmi les récentes si ce créneau est son dernier usage.
fn touch_activity(conn: &Connection, activity_id: i64, at: DateTime<Utc>) -> Result<()> {
    conn.execute(
        "UPDATE activity SET last_used_at = ?1 \
         WHERE id = ?2 AND (last_used_at IS NULL OR last_used_at < ?1)",
        params![time::to_db(at), activity_id],
    )?;
    Ok(())
}

impl Store {
    fn check(&self, draft: &EntryDraft, now: DateTime<Utc>) -> Result<Checked> {
        self.activity(draft.activity_id)?;
        let start = time::truncate(draft.started_at);
        let end = match draft.ended_at.map(time::truncate) {
            Some(end) if end > now + FUTURE_TOLERANCE => return Err(Error::InFuture),
            Some(end) => Some(end.min(now)),
            None => None,
        };
        if start > now {
            return Err(Error::InFuture);
        }
        if let Some(end) = end
            && end <= start
        {
            return Err(Error::InvalidRange);
        }
        Ok(Checked {
            activity_id: draft.activity_id,
            start,
            end,
            until: end.unwrap_or(now),
            note: clean_optional(draft.note.as_deref()),
            ticket: jira::clean_ticket(draft.ticket.as_deref())?,
        })
    }

    /// Ajoute un créneau terminé (saisie après coup).
    pub fn create_entry(
        &mut self,
        draft: &EntryDraft,
        adjust: bool,
        now: DateTime<Utc>,
    ) -> Result<Edited<EntryWithActivity>> {
        let now = time::truncate(now);
        let c = self.check(draft, now)?;
        if c.end.is_none() {
            return Err(Error::MissingEnd);
        }
        let tx = self.conn.transaction()?;
        let conflicts = overlapping(&tx, c.start, c.until, None, now)?;
        if !conflicts.is_empty() && !adjust {
            return Err(Error::Overlap(conflicts));
        }
        let mut rec = Recorder::default();
        make_room(&mut rec, &tx, c.start, c.until, None, now)?;
        let like = TimeEntry {
            id: 0,
            activity_id: c.activity_id,
            started_at: c.start,
            ended_at: c.end,
            note: c.note,
            ticket: c.ticket,
        };
        let id = rec.insert(&tx, &like, c.start, c.end)?;
        touch_activity(&tx, c.activity_id, c.start)?;
        let value = entry_with_activity(&tx, id)?;
        tx.commit()?;
        Ok(Edited {
            value,
            undo: rec.undo,
        })
    }

    /// Modifie un créneau : activité, horaires, note. Donner une heure de fin
    /// au créneau en cours l'arrête ; un créneau terminé ne peut pas être
    /// remis en cours.
    pub fn update_entry(
        &mut self,
        id: i64,
        draft: &EntryDraft,
        adjust: bool,
        now: DateTime<Utc>,
    ) -> Result<Edited<EntryWithActivity>> {
        let now = time::truncate(now);
        let existing = self.entry(id)?;
        let c = self.check(draft, now)?;
        if existing.entry.ended_at.is_some() && c.end.is_none() {
            return Err(Error::CannotReopen);
        }
        let tx = self.conn.transaction()?;
        let conflicts = overlapping(&tx, c.start, c.until, Some(id), now)?;
        if !conflicts.is_empty() && !adjust {
            return Err(Error::Overlap(conflicts));
        }
        let mut rec = Recorder::default();
        make_room(&mut rec, &tx, c.start, c.until, Some(id), now)?;
        let entry = TimeEntry {
            id,
            activity_id: c.activity_id,
            started_at: c.start,
            ended_at: c.end,
            note: c.note,
            ticket: c.ticket,
        };
        rec.update(&tx, &entry)?;
        touch_activity(&tx, c.activity_id, c.start)?;
        let value = entry_with_activity(&tx, id)?;
        tx.commit()?;
        Ok(Edited {
            value,
            undo: rec.undo,
        })
    }

    /// Supprime un créneau (le créneau en cours compris). Renvoie le créneau
    /// supprimé.
    pub fn delete_entry(&mut self, id: i64) -> Result<Edited<EntryWithActivity>> {
        let value = self.entry(id)?;
        let tx = self.conn.transaction()?;
        let mut rec = Recorder::default();
        rec.delete(&tx, id)?;
        tx.commit()?;
        Ok(Edited {
            value,
            undo: rec.undo,
        })
    }

    /// Associe un ticket JIRA à ce seul créneau (`None` : celui de l'activité).
    pub fn set_entry_ticket(
        &mut self,
        id: i64,
        ticket: Option<&str>,
    ) -> Result<Edited<EntryWithActivity>> {
        let ticket = jira::clean_ticket(ticket)?;
        let existing = self.entry(id)?.entry;
        let tx = self.conn.transaction()?;
        let mut rec = Recorder::default();
        rec.update(&tx, &TimeEntry { ticket, ..existing })?;
        let value = entry_with_activity(&tx, id)?;
        tx.commit()?;
        Ok(Edited {
            value,
            undo: rec.undo,
        })
    }

    /// Coupe un créneau en deux à l'heure `at`. La seconde partie garde
    /// l'activité et la note, et reste en cours si le créneau l'était.
    /// Renvoie la seconde partie.
    pub fn split_entry(
        &mut self,
        id: i64,
        at: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> Result<Edited<EntryWithActivity>> {
        let now = time::truncate(now);
        let at = time::truncate(at);
        let existing = self.entry(id)?.entry;
        if at <= existing.started_at || at >= existing.ended_at.unwrap_or(now) {
            return Err(Error::InvalidSplit);
        }
        let tx = self.conn.transaction()?;
        let mut rec = Recorder::default();
        let first = TimeEntry {
            ended_at: Some(at),
            ..existing.clone()
        };
        rec.update(&tx, &first)?;
        let second = rec.insert(&tx, &existing, at, existing.ended_at)?;
        let value = entry_with_activity(&tx, second)?;
        tx.commit()?;
        Ok(Edited {
            value,
            undo: rec.undo,
        })
    }

    /// Retire du créneau en cours le temps passé loin du PC, `[from, to[` :
    /// le créneau s'arrête à `from` et l'activité reprend à `to`, dans un
    /// nouveau créneau qui garde la note. Si l'absence commence avant le
    /// créneau, celui-ci commence simplement à `to`.
    pub fn remove_away(
        &mut self,
        id: i64,
        from: DateTime<Utc>,
        to: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> Result<Edited<EntryWithActivity>> {
        let (from, to) = (time::truncate(from), time::truncate(to));
        let existing = self.entry(id)?.entry;
        if existing.ended_at.is_some() {
            return Err(Error::NotRunning);
        }
        if to > time::truncate(now) {
            return Err(Error::InFuture);
        }
        let from = from.max(existing.started_at);
        if to <= from {
            return Err(Error::InvalidRange);
        }
        let tx = self.conn.transaction()?;
        let mut rec = Recorder::default();
        let resumed = if from == existing.started_at {
            rec.update(
                &tx,
                &TimeEntry {
                    started_at: to,
                    ..existing.clone()
                },
            )?;
            existing.id
        } else {
            rec.update(
                &tx,
                &TimeEntry {
                    ended_at: Some(from),
                    ..existing.clone()
                },
            )?;
            rec.insert(&tx, &existing, to, None)?
        };
        let value = entry_with_activity(&tx, resumed)?;
        tx.commit()?;
        Ok(Edited {
            value,
            undo: rec.undo,
        })
    }

    /// Annule une modification.
    pub fn undo(&mut self, undo: &Undo) -> Result<()> {
        let tx = self.conn.transaction()?;
        for id in &undo.remove {
            tx.execute("DELETE FROM time_entry WHERE id = ?1", [id])?;
        }
        // Les créneaux terminés d'abord : un seul créneau peut être en cours.
        let mut rows: Vec<&TimeEntry> = undo.restore.iter().collect();
        rows.sort_by_key(|e| e.ended_at.is_none());
        for e in rows {
            tx.execute(
                "INSERT INTO time_entry (id, activity_id, started_at, ended_at, note, ticket) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6) \
                 ON CONFLICT(id) DO UPDATE SET activity_id = excluded.activity_id, \
                 started_at = excluded.started_at, ended_at = excluded.ended_at, \
                 note = excluded.note, ticket = excluded.ticket",
                params![
                    e.id,
                    e.activity_id,
                    time::to_db(e.started_at),
                    e.ended_at.map(time::to_db),
                    e.note,
                    e.ticket
                ],
            )?;
            // Un créneau supprimé puis rétabli retrouve son worklog JIRA.
            tx.execute(
                "UPDATE jira_worklog SET entry_id = ?1 WHERE id = \
                 (SELECT id FROM jira_worklog WHERE entry_ref = ?1 AND entry_id IS NULL \
                  ORDER BY id DESC LIMIT 1) \
                 AND NOT EXISTS (SELECT 1 FROM jira_worklog WHERE entry_id = ?1)",
                [e.id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(h: u32, m: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 17, h, m, 0).unwrap()
    }

    /// Fin de journée : tous les créneaux de test sont dans le passé.
    fn now() -> DateTime<Utc> {
        at(18, 0)
    }

    struct Fixture {
        s: Store,
        mail: i64,
        build: i64,
        ticket: i64,
    }

    fn fixture() -> Fixture {
        let s = Store::open_in_memory().unwrap();
        let mail = s
            .create_activity("Gestion mail", None, at(8, 0))
            .unwrap()
            .id;
        let build = s
            .create_activity("Génération build", None, at(8, 0))
            .unwrap()
            .id;
        let ticket = s.create_activity("IVLIS-123", None, at(8, 0)).unwrap().id;
        Fixture {
            s,
            mail,
            build,
            ticket,
        }
    }

    fn draft(activity_id: i64, from: (u32, u32), to: Option<(u32, u32)>) -> EntryDraft {
        EntryDraft {
            activity_id,
            started_at: at(from.0, from.1),
            ended_at: to.map(|(h, m)| at(h, m)),
            note: None,
            ticket: None,
        }
    }

    impl Fixture {
        fn add(&mut self, activity_id: i64, from: (u32, u32), to: (u32, u32)) -> i64 {
            self.s
                .create_entry(&draft(activity_id, from, Some(to)), false, now())
                .unwrap()
                .value
                .entry
                .id
        }

        /// Journée résumée : (activité, début, fin) en « hh:mm ».
        fn day(&self) -> Vec<(String, String, String)> {
            let fmt = |d: DateTime<Utc>| d.format("%H:%M").to_string();
            self.s
                .entries_between(at(0, 0), at(23, 59))
                .unwrap()
                .into_iter()
                .map(|e| {
                    let end = e.entry.ended_at.map_or("…".into(), fmt);
                    (e.activity.name, fmt(e.entry.started_at), end)
                })
                .collect()
        }
    }

    fn row(name: &str, from: &str, to: &str) -> (String, String, String) {
        (name.into(), from.into(), to.into())
    }

    #[test]
    fn cree_un_creneau_apres_coup() {
        let mut f = fixture();
        let mut d = draft(f.ticket, (9, 0), Some((10, 30)));
        d.note = Some("  revue  ".into());
        let created = f.s.create_entry(&d, false, now()).unwrap().value;
        assert_eq!(created.activity.name, "IVLIS-123");
        assert_eq!(created.entry.note.as_deref(), Some("revue"));
        assert_eq!(f.day(), vec![row("IVLIS-123", "09:00", "10:30")]);
        let recent = f.s.recent_activities(1).unwrap();
        assert_eq!(recent[0].id, f.ticket);
    }

    #[test]
    fn refuse_les_creneaux_incoherents() {
        let mut f = fixture();
        let mail = f.mail;
        let err = |f: &mut Fixture, d: EntryDraft| f.s.create_entry(&d, false, now()).unwrap_err();
        assert!(matches!(
            err(&mut f, draft(mail, (10, 0), Some((10, 0)))),
            Error::InvalidRange
        ));
        assert!(matches!(
            err(&mut f, draft(mail, (10, 0), Some((9, 0)))),
            Error::InvalidRange
        ));
        assert!(matches!(
            err(&mut f, draft(mail, (10, 0), None)),
            Error::MissingEnd
        ));
        assert!(matches!(
            err(&mut f, draft(mail, (17, 0), Some((19, 0)))),
            Error::InFuture
        ));
        assert!(matches!(
            err(&mut f, draft(999, (9, 0), Some((10, 0)))),
            Error::ActivityNotFound(999)
        ));
        assert!(f.day().is_empty());
    }

    #[test]
    fn ramene_a_maintenant_une_fin_a_peine_dans_le_futur() {
        let mut f = fixture();
        let created =
            f.s.create_entry(&draft(f.mail, (17, 30), Some((18, 5))), false, now())
                .unwrap()
                .value;
        assert_eq!(created.entry.ended_at, Some(now()));
    }

    #[test]
    fn signale_les_chevauchements_sans_rien_modifier() {
        let mut f = fixture();
        f.add(f.mail, (9, 0), (10, 0));
        f.add(f.build, (10, 0), (11, 0));
        let before = f.day();
        let err =
            f.s.create_entry(&draft(f.ticket, (9, 30), Some((10, 30))), false, now())
                .unwrap_err();
        let Error::Overlap(conflicts) = &err else {
            panic!("{err:?}")
        };
        let names: Vec<_> = conflicts.iter().map(|c| c.activity.name.as_str()).collect();
        assert_eq!(names, ["Gestion mail", "Génération build"]);
        assert_eq!(err.to_string(), "2 autres créneaux chevauchent ce créneau");
        assert_eq!(f.day(), before);
        // Des créneaux bout à bout ne se chevauchent pas.
        f.add(f.ticket, (11, 0), (12, 0));
    }

    #[test]
    fn ajuste_les_voisins_et_annule() {
        let mut f = fixture();
        f.add(f.mail, (8, 0), (9, 0)); // recouvert : supprimé
        f.add(f.build, (9, 0), (12, 0)); // englobe : coupé en deux
        f.add(f.mail, (12, 0), (13, 0));
        let before = f.day();

        let edit =
            f.s.create_entry(&draft(f.ticket, (7, 30), Some((9, 15))), true, now())
                .unwrap();
        assert_eq!(
            f.day(),
            vec![
                row("IVLIS-123", "07:30", "09:15"),
                row("Génération build", "09:15", "12:00"),
                row("Gestion mail", "12:00", "13:00"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.day(), before);

        let edit =
            f.s.create_entry(&draft(f.ticket, (10, 0), Some((12, 30))), true, now())
                .unwrap();
        assert_eq!(
            f.day(),
            vec![
                row("Gestion mail", "08:00", "09:00"),
                row("Génération build", "09:00", "10:00"),
                row("IVLIS-123", "10:00", "12:30"),
                row("Gestion mail", "12:30", "13:00"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.day(), before);

        let edit =
            f.s.create_entry(&draft(f.ticket, (10, 0), Some((11, 0))), true, now())
                .unwrap();
        assert_eq!(
            f.day(),
            vec![
                row("Gestion mail", "08:00", "09:00"),
                row("Génération build", "09:00", "10:00"),
                row("IVLIS-123", "10:00", "11:00"),
                row("Génération build", "11:00", "12:00"),
                row("Gestion mail", "12:00", "13:00"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.day(), before);
    }

    #[test]
    fn modifie_un_creneau_et_annule() {
        let mut f = fixture();
        let id = f.add(f.mail, (9, 0), (10, 0));
        f.add(f.build, (10, 0), (11, 0));
        let mut d = draft(f.ticket, (9, 30), Some((10, 30)));
        d.note = Some("déplacé".into());

        assert!(matches!(
            f.s.update_entry(id, &d, false, now()),
            Err(Error::Overlap(c)) if c.len() == 1
        ));
        let edit = f.s.update_entry(id, &d, true, now()).unwrap();
        assert_eq!(edit.value.entry.note.as_deref(), Some("déplacé"));
        assert_eq!(
            f.day(),
            vec![
                row("IVLIS-123", "09:30", "10:30"),
                row("Génération build", "10:30", "11:00"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(
            f.day(),
            vec![
                row("Gestion mail", "09:00", "10:00"),
                row("Génération build", "10:00", "11:00"),
            ]
        );
        assert_eq!(f.s.entry(id).unwrap().entry.note, None);
    }

    #[test]
    fn un_creneau_ne_se_chevauche_pas_lui_meme() {
        let mut f = fixture();
        let id = f.add(f.mail, (9, 0), (10, 0));
        let edit =
            f.s.update_entry(id, &draft(f.mail, (9, 15), Some((10, 15))), false, now())
                .unwrap();
        assert_eq!(edit.value.entry.started_at, at(9, 15));
    }

    #[test]
    fn modifie_le_creneau_en_cours() {
        let mut f = fixture();
        f.add(f.mail, (9, 0), (10, 0));
        let running = f.s.start(f.build, at(17, 0)).unwrap().entry.id;

        // Avancer son début empiète sur le créneau précédent.
        let edit =
            f.s.update_entry(running, &draft(f.build, (9, 30), None), true, now())
                .unwrap();
        assert_eq!(edit.value.entry.ended_at, None);
        assert_eq!(
            f.day(),
            vec![
                row("Gestion mail", "09:00", "09:30"),
                row("Génération build", "09:30", "…"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.s.current().unwrap().unwrap().entry.started_at, at(17, 0));

        // Lui donner une fin l'arrête.
        f.s.update_entry(
            running,
            &draft(f.build, (17, 0), Some((17, 45))),
            false,
            now(),
        )
        .unwrap();
        assert!(f.s.current().unwrap().is_none());
    }

    #[test]
    fn un_creneau_termine_ne_peut_pas_etre_rouvert() {
        let mut f = fixture();
        let id = f.add(f.mail, (9, 0), (10, 0));
        assert!(matches!(
            f.s.update_entry(id, &draft(f.mail, (9, 0), None), false, now()),
            Err(Error::CannotReopen)
        ));
    }

    #[test]
    fn coupe_le_creneau_en_cours_quand_on_saisit_au_milieu() {
        let mut f = fixture();
        f.s.start(f.build, at(14, 0)).unwrap();
        let err =
            f.s.create_entry(&draft(f.mail, (15, 0), Some((16, 0))), false, now())
                .unwrap_err();
        assert!(matches!(err, Error::Overlap(_)));

        let edit =
            f.s.create_entry(&draft(f.mail, (15, 0), Some((16, 0))), true, now())
                .unwrap();
        assert_eq!(
            f.day(),
            vec![
                row("Génération build", "14:00", "15:00"),
                row("Gestion mail", "15:00", "16:00"),
                row("Génération build", "16:00", "…"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.day(), vec![row("Génération build", "14:00", "…")]);
    }

    #[test]
    fn saisir_jusqu_a_maintenant_arrete_le_creneau_en_cours() {
        let mut f = fixture();
        f.s.start(f.build, at(14, 0)).unwrap();
        f.s.create_entry(&draft(f.mail, (15, 0), Some((18, 0))), true, now())
            .unwrap();
        assert!(f.s.current().unwrap().is_none());
        assert_eq!(
            f.day(),
            vec![
                row("Génération build", "14:00", "15:00"),
                row("Gestion mail", "15:00", "18:00"),
            ]
        );
    }

    #[test]
    fn supprime_et_restaure() {
        let mut f = fixture();
        let id = f.add(f.mail, (9, 0), (10, 0));
        f.s.set_entry_note(id, Some("à garder")).unwrap();
        let edit = f.s.delete_entry(id).unwrap();
        assert_eq!(edit.value.entry.id, id);
        assert!(f.day().is_empty());
        f.s.undo(&edit.undo).unwrap();
        let restored = f.s.entry(id).unwrap();
        assert_eq!(restored.entry.note.as_deref(), Some("à garder"));
        assert!(matches!(
            f.s.delete_entry(999),
            Err(Error::EntryNotFound(999))
        ));
    }

    #[test]
    fn supprime_et_restaure_le_creneau_en_cours() {
        let mut f = fixture();
        let running = f.s.start(f.build, at(14, 0)).unwrap().entry.id;
        let edit = f.s.delete_entry(running).unwrap();
        assert!(f.s.current().unwrap().is_none());
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.s.current().unwrap().unwrap().entry.id, running);
    }

    #[test]
    fn scinde_un_creneau() {
        let mut f = fixture();
        let id = f.add(f.mail, (9, 0), (11, 0));
        f.s.set_entry_note(id, Some("tri")).unwrap();
        for bad in [at(9, 0), at(11, 0), at(8, 0)] {
            assert!(matches!(
                f.s.split_entry(id, bad, now()),
                Err(Error::InvalidSplit)
            ));
        }
        let edit = f.s.split_entry(id, at(10, 0), now()).unwrap();
        assert_eq!(edit.value.entry.note.as_deref(), Some("tri"));
        assert_eq!(
            f.day(),
            vec![
                row("Gestion mail", "09:00", "10:00"),
                row("Gestion mail", "10:00", "11:00"),
            ]
        );
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.day(), vec![row("Gestion mail", "09:00", "11:00")]);
    }

    #[test]
    fn scinde_le_creneau_en_cours() {
        let mut f = fixture();
        let running = f.s.start(f.build, at(14, 0)).unwrap().entry.id;
        let edit = f.s.split_entry(running, at(15, 0), now()).unwrap();
        assert_eq!(edit.value.entry.ended_at, None);
        assert_eq!(
            f.s.current().unwrap().unwrap().entry.id,
            edit.value.entry.id
        );
        assert!(matches!(
            f.s.split_entry(edit.value.entry.id, at(18, 30), now()),
            Err(Error::InvalidSplit)
        ));
        f.s.undo(&edit.undo).unwrap();
        assert_eq!(f.s.current().unwrap().unwrap().entry.id, running);
        assert_eq!(f.day(), vec![row("Génération build", "14:00", "…")]);
    }

    #[test]
    fn retire_une_absence_du_creneau_en_cours() {
        let mut f = fixture();
        let running = f.s.start(f.ticket, at(9, 0)).unwrap().entry.id;
        f.s.set_entry_note(running, Some("revue")).unwrap();
        let before = f.day();

        let edited =
            f.s.remove_away(running, at(12, 0), at(13, 30), now())
                .unwrap();
        assert_eq!(edited.value.entry.note.as_deref(), Some("revue"));
        assert_eq!(
            f.day(),
            [
                row("IVLIS-123", "09:00", "12:00"),
                row("IVLIS-123", "13:30", "…")
            ]
        );
        f.s.undo(&edited.undo).unwrap();
        assert_eq!(f.day(), before);

        // Absence commencée avant le créneau : il commence au retour.
        f.s.remove_away(running, at(8, 0), at(10, 0), now())
            .unwrap();
        assert_eq!(f.day(), [row("IVLIS-123", "10:00", "…")]);

        assert!(matches!(
            f.s.remove_away(running, at(11, 0), at(9, 0), now()),
            Err(Error::InvalidRange)
        ));
        assert!(matches!(
            f.s.remove_away(running, at(11, 0), at(19, 0), now()),
            Err(Error::InFuture)
        ));
        f.s.stop(at(17, 0)).unwrap();
        assert!(matches!(
            f.s.remove_away(running, at(11, 0), at(12, 0), now()),
            Err(Error::NotRunning)
        ));
    }

    #[test]
    fn le_brouillon_se_lit_depuis_le_json_de_l_interface() {
        let d: EntryDraft = serde_json::from_str(
            r#"{"activityId":3,"startedAt":"2026-12-17T09:00:00.000Z","endedAt":null}"#,
        )
        .unwrap();
        assert_eq!(d, draft(3, (9, 0), None));
    }
}
