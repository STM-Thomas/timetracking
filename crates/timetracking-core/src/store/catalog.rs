//! Catalogue des activités : temps passé, renommage, couleur, archivage,
//! fusion des doublons et ordre des favoris.
//!
//! Les positions des favoris restent continues (1, 2, 3…) : elles
//! déterminent les raccourcis « Démarrer le favori n° 1 à 9 ». Une activité
//! archivée n'est jamais un favori.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use super::{ACTIVITY_COLUMNS, Store, activity_from_row, clean_name, clean_optional, name_key};
use crate::error::{Error, Result};
use crate::model::Activity;
use crate::{jira, time};

/// Nombre de teintes de la palette de l'interface (`series-1` à `series-8`).
const PALETTE_SIZE: u32 = 8;

/// Une activité du catalogue, avec le temps qui lui a été consacré.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogItem {
    pub activity: Activity,
    /// Temps total, en secondes (le créneau en cours compté jusqu'à maintenant).
    pub total_seconds: i64,
    pub entry_count: i64,
}

/// Modification d'une activité depuis le catalogue.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityPatch {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    /// `series-1` à `series-8` (palette qui suit le thème clair ou sombre),
    /// `#rrggbb`, ou `None` pour la couleur automatique.
    #[serde(default)]
    pub color: Option<String>,
    /// Ticket JIRA associé à toute l'activité (voir [`jira::clean_ticket`]).
    #[serde(default)]
    pub ticket: Option<String>,
}

/// Couleur nettoyée, ou erreur si elle n'est pas d'une forme reconnue.
fn clean_color(color: Option<&str>) -> Result<Option<String>> {
    let Some(color) = color.map(str::trim).filter(|c| !c.is_empty()) else {
        return Ok(None);
    };
    let palette = color
        .strip_prefix("series-")
        .and_then(|n| n.parse::<u32>().ok())
        .is_some_and(|n| (1..=PALETTE_SIZE).contains(&n) && color == format!("series-{n}"));
    let hex = color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if palette {
        Ok(Some(color.to_string()))
    } else if hex {
        Ok(Some(color.to_ascii_lowercase()))
    } else {
        Err(Error::InvalidColor(color.into()))
    }
}

/// Rend les positions des favoris continues, dans l'ordre actuel, et retire
/// des favoris les activités archivées.
fn renumber_favorites(conn: &Connection) -> Result<()> {
    conn.execute(
        "UPDATE activity SET favorite_rank = NULL WHERE archived = 1",
        [],
    )?;
    let ids: Vec<i64> = conn
        .prepare(
            "SELECT id FROM activity WHERE favorite_rank IS NOT NULL \
             ORDER BY favorite_rank, id",
        )?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    for (index, id) in ids.iter().enumerate() {
        conn.execute(
            "UPDATE activity SET favorite_rank = ?1 WHERE id = ?2",
            params![index as i64 + 1, id],
        )?;
    }
    Ok(())
}

impl Store {
    /// Une autre activité active porte-t-elle déjà ce nom ?
    fn name_taken(&self, name: &str, except: &[i64]) -> Result<bool> {
        Ok(self
            .find_activity_by_name(name)?
            .is_some_and(|other| !except.contains(&other.id)))
    }

    /// Toutes les activités, archivées comprises, avec leur temps total.
    /// Les plus récemment utilisées d'abord.
    pub fn catalog(&self, now: DateTime<Utc>) -> Result<Vec<CatalogItem>> {
        let mut totals: HashMap<i64, (i64, i64)> = HashMap::new();
        let mut stmt = self
            .conn
            .prepare("SELECT activity_id, started_at, ended_at FROM time_entry")?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, time::get(r, 1)?, time::get_opt(r, 2)?))
        })?;
        for row in rows {
            let (activity_id, start, end) = row?;
            let millis = (end.unwrap_or(now) - start).num_milliseconds().max(0);
            let total = totals.entry(activity_id).or_default();
            total.0 += millis;
            total.1 += 1;
        }

        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ACTIVITY_COLUMNS} FROM activity a \
             ORDER BY a.last_used_at IS NULL, a.last_used_at DESC, a.name_key"
        ))?;
        let activities = stmt.query_map([], |r| activity_from_row(r, 0))?;
        activities
            .map(|activity| {
                let activity = activity?;
                let (millis, entry_count) = totals.get(&activity.id).copied().unwrap_or_default();
                Ok(CatalogItem {
                    activity,
                    total_seconds: (millis + 500) / 1000,
                    entry_count,
                })
            })
            .collect()
    }

    /// Renomme une activité et change sa description, sa couleur et son
    /// ticket associé. La référence JIRA est recalculée à partir du nouveau nom.
    pub fn update_activity(&self, id: i64, patch: &ActivityPatch) -> Result<Activity> {
        let current = self.activity(id)?;
        let name = clean_name(&patch.name);
        if name.is_empty() {
            return Err(Error::EmptyName);
        }
        if !current.archived && self.name_taken(&name, &[id])? {
            return Err(Error::DuplicateName(name));
        }
        let color = clean_color(patch.color.as_deref())?;
        let ticket = jira::clean_ticket(patch.ticket.as_deref())?;
        self.conn.execute(
            "UPDATE activity SET name = ?1, name_key = ?2, jira_key = ?3, description = ?4, \
             color = ?5, ticket = ?6 WHERE id = ?7",
            params![
                name,
                name_key(&name),
                jira::find_key(&name),
                clean_optional(patch.description.as_deref()),
                color,
                ticket,
                id,
            ],
        )?;
        self.activity(id)
    }

    /// Associe un ticket JIRA à toute l'activité (`None` : la référence de
    /// son nom, s'il y en a une).
    pub fn set_activity_ticket(&self, id: i64, ticket: Option<&str>) -> Result<Activity> {
        self.activity(id)?;
        self.conn.execute(
            "UPDATE activity SET ticket = ?1 WHERE id = ?2",
            params![jira::clean_ticket(ticket)?, id],
        )?;
        self.activity(id)
    }

    /// Archive une activité (elle disparaît du lanceur, des favoris et de la
    /// recherche, mais ses créneaux restent) ou la ressort des archives.
    pub fn set_archived(&mut self, id: i64, archived: bool) -> Result<Activity> {
        let current = self.activity(id)?;
        if current.archived == archived {
            return Ok(current);
        }
        if !archived && self.name_taken(&current.name, &[id])? {
            return Err(Error::DuplicateName(current.name));
        }
        let tx = self.conn.transaction()?;
        tx.execute(
            "UPDATE activity SET archived = ?1 WHERE id = ?2",
            params![archived, id],
        )?;
        renumber_favorites(&tx)?;
        tx.commit()?;
        self.activity(id)
    }

    /// Supprime une activité qui n'a aucun créneau (faute de frappe…).
    pub fn delete_activity(&mut self, id: i64) -> Result<()> {
        let activity = self.activity(id)?;
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM time_entry WHERE activity_id = ?1",
            [id],
            |r| r.get(0),
        )?;
        if count > 0 {
            return Err(Error::ActivityInUse {
                name: activity.name,
                count,
            });
        }
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM activity WHERE id = ?1", [id])?;
        renumber_favorites(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Fusionne des doublons dans `target_id` : leurs créneaux lui sont
    /// rattachés, puis ils sont supprimés. La cible garde son nom ; elle
    /// reprend la description, la couleur, le ticket associé et la place dans
    /// les favoris d'un doublon si elle n'en a pas.
    pub fn merge_activities(&mut self, target_id: i64, source_ids: &[i64]) -> Result<Activity> {
        let target = self.activity(target_id)?;
        let mut sources: Vec<Activity> = Vec::new();
        for &id in source_ids {
            if id == target_id {
                return Err(Error::MergeIntoItself);
            }
            if !sources.iter().any(|s| s.id == id) {
                sources.push(self.activity(id)?);
            }
        }
        if sources.is_empty() {
            return Err(Error::NothingToMerge);
        }
        let source_ids: Vec<i64> = sources.iter().map(|s| s.id).collect();

        // La cible reste active si l'une des activités fusionnées l'était.
        let archived = target.archived && sources.iter().all(|s| s.archived);
        if target.archived && !archived {
            let mut except = source_ids.clone();
            except.push(target_id);
            if self.name_taken(&target.name, &except)? {
                return Err(Error::DuplicateName(target.name));
            }
        }
        let description = target
            .description
            .clone()
            .or_else(|| sources.iter().find_map(|s| s.description.clone()));
        let color = target
            .color
            .clone()
            .or_else(|| sources.iter().find_map(|s| s.color.clone()));
        let ticket = target
            .ticket
            .clone()
            .or_else(|| sources.iter().find_map(|s| s.ticket.clone()));
        let favorite_rank = target
            .favorite_rank
            .or_else(|| sources.iter().filter_map(|s| s.favorite_rank).min());
        let last_used_at = sources
            .iter()
            .filter_map(|s| s.last_used_at)
            .chain(target.last_used_at)
            .max();
        let created_at = sources
            .iter()
            .map(|s| s.created_at)
            .chain([target.created_at])
            .min()
            .unwrap_or(target.created_at);

        let tx = self.conn.transaction()?;
        for id in &source_ids {
            tx.execute(
                "UPDATE time_entry SET activity_id = ?1 WHERE activity_id = ?2",
                params![target_id, id],
            )?;
            tx.execute("DELETE FROM activity WHERE id = ?1", [id])?;
        }
        tx.execute(
            "UPDATE activity SET description = ?1, color = ?2, favorite_rank = ?3, \
             last_used_at = ?4, created_at = ?5, archived = ?6, ticket = ?8 WHERE id = ?7",
            params![
                description,
                color,
                favorite_rank,
                last_used_at.map(time::to_db),
                time::to_db(created_at),
                archived,
                target_id,
                ticket,
            ],
        )?;
        renumber_favorites(&tx)?;
        tx.commit()?;
        self.activity(target_id)
    }

    /// Remplace la liste des favoris par `ids`, dans cet ordre.
    pub fn reorder_favorites(&mut self, ids: &[i64]) -> Result<Vec<Activity>> {
        let mut ordered: Vec<i64> = Vec::with_capacity(ids.len());
        for &id in ids {
            let activity = self.activity(id)?;
            if activity.archived {
                return Err(Error::Archived(activity.name));
            }
            if !ordered.contains(&id) {
                ordered.push(id);
            }
        }
        let tx = self.conn.transaction()?;
        tx.execute("UPDATE activity SET favorite_rank = NULL", [])?;
        for (index, id) in ordered.iter().enumerate() {
            tx.execute(
                "UPDATE activity SET favorite_rank = ?1 WHERE id = ?2",
                params![index as i64 + 1, id],
            )?;
        }
        tx.commit()?;
        self.favorites()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(h: u32, m: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 17, h, m, 0).unwrap()
    }

    fn patch(name: &str, description: Option<&str>, color: Option<&str>) -> ActivityPatch {
        ActivityPatch {
            name: name.into(),
            description: description.map(String::from),
            color: color.map(String::from),
            ticket: None,
        }
    }

    fn favorite_names(s: &Store) -> Vec<String> {
        s.favorites().unwrap().into_iter().map(|a| a.name).collect()
    }

    #[test]
    fn temps_total_et_nombre_de_creneaux() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.start_by_name("A", None, at(9, 0)).unwrap().activity;
        s.start_by_name("B", None, at(10, 30)).unwrap();
        s.start(a.id, at(11, 0)).unwrap();
        s.create_activity("Jamais utilisée", None, at(8, 0))
            .unwrap();

        let catalog = s.catalog(at(11, 15)).unwrap();
        let names: Vec<_> = catalog.iter().map(|c| c.activity.name.as_str()).collect();
        assert_eq!(names, ["A", "B", "Jamais utilisée"]);
        // 1 h 30 terminée + 15 min en cours.
        assert_eq!(catalog[0].total_seconds, 105 * 60);
        assert_eq!(catalog[0].entry_count, 2);
        assert_eq!(catalog[1].total_seconds, 30 * 60);
        assert_eq!(catalog[2].total_seconds, 0);
        assert_eq!(catalog[2].entry_count, 0);
    }

    #[test]
    fn renommer_recalcule_la_reference_jira() {
        let s = Store::open_in_memory().unwrap();
        let a = s.create_activity("Revue de code", None, at(9, 0)).unwrap();
        s.create_activity("Gestion mail", None, at(9, 0)).unwrap();

        let renamed = s
            .update_activity(
                a.id,
                &patch(" IVLIS-77  revue ", Some(" Équipe "), Some("series-3")),
            )
            .unwrap();
        assert_eq!(renamed.name, "IVLIS-77 revue");
        assert_eq!(renamed.jira_key.as_deref(), Some("IVLIS-77"));
        assert_eq!(renamed.description.as_deref(), Some("Équipe"));
        assert_eq!(renamed.color.as_deref(), Some("series-3"));
        assert_eq!(
            s.find_activity_by_name("ivlis-77 REVUE")
                .unwrap()
                .unwrap()
                .id,
            a.id
        );

        // Changer seulement la casse de son propre nom est permis.
        let same = s
            .update_activity(a.id, &patch("ivlis-77 revue", None, Some("#A0B1C2")))
            .unwrap();
        assert_eq!(same.color.as_deref(), Some("#a0b1c2"));
        assert_eq!(same.jira_key, None, "« ivlis-77 » n'est pas une référence");

        assert!(matches!(
            s.update_activity(a.id, &patch("gestion MAIL", None, None)),
            Err(Error::DuplicateName(_))
        ));
        assert!(matches!(
            s.update_activity(a.id, &patch("  ", None, None)),
            Err(Error::EmptyName)
        ));
        for bad in ["red", "series-9", "series-01", "#12345", "#12345g"] {
            assert!(matches!(
                s.update_activity(a.id, &patch("X", None, Some(bad))),
                Err(Error::InvalidColor(_))
            ));
        }
    }

    #[test]
    fn archiver_retire_des_favoris_et_de_la_recherche() {
        let mut s = Store::open_in_memory().unwrap();
        let ids: Vec<i64> = ["A", "B", "C"]
            .iter()
            .map(|n| {
                let a = s.create_activity(n, None, at(9, 0)).unwrap();
                s.set_favorite(a.id, true).unwrap();
                a.id
            })
            .collect();

        let archived = s.set_archived(ids[0], true).unwrap();
        assert!(archived.archived);
        assert_eq!(archived.favorite_rank, None);
        assert_eq!(favorite_names(&s), ["B", "C"]);
        assert_eq!(s.activity(ids[1]).unwrap().favorite_rank, Some(1));
        assert!(s.search_activities("A", 10).unwrap().is_empty());

        // Un nom repris entre-temps empêche de la ressortir.
        s.create_activity("a", None, at(10, 0)).unwrap();
        assert!(matches!(
            s.set_archived(ids[0], false),
            Err(Error::DuplicateName(_))
        ));
    }

    #[test]
    fn supprimer_seulement_une_activite_sans_creneau() {
        let mut s = Store::open_in_memory().unwrap();
        let used = s
            .start_by_name("Utilisée", None, at(9, 0))
            .unwrap()
            .activity;
        let typo = s.create_activity("Gestoin mail", None, at(9, 0)).unwrap();
        s.set_favorite(typo.id, true).unwrap();
        s.set_favorite(used.id, true).unwrap();

        let err = s.delete_activity(used.id).unwrap_err();
        assert!(err.to_string().contains("1 créneau :"), "{err}");
        s.delete_activity(typo.id).unwrap();
        assert!(matches!(
            s.activity(typo.id),
            Err(Error::ActivityNotFound(_))
        ));
        assert_eq!(s.activity(used.id).unwrap().favorite_rank, Some(1));
    }

    #[test]
    fn fusionner_des_doublons() {
        let mut s = Store::open_in_memory().unwrap();
        let fav = s.create_activity("Favori", None, at(8, 0)).unwrap();
        s.set_favorite(fav.id, true).unwrap();
        let target = s.start_by_name("IVLIS-5 export", None, at(9, 0)).unwrap();
        let dup = s
            .start_by_name("Export IVLIS-5", Some("Export PDF"), at(10, 0))
            .unwrap();
        s.set_favorite(dup.activity.id, true).unwrap();
        s.update_activity(
            dup.activity.id,
            &patch("Export IVLIS-5", Some("Export PDF"), Some("series-2")),
        )
        .unwrap();
        let old = s
            .create_activity("export ivlis-5 (ancien)", None, at(7, 0))
            .unwrap();
        s.set_archived(old.id, true).unwrap();

        let merged = s
            .merge_activities(
                target.activity.id,
                &[dup.activity.id, old.id, dup.activity.id],
            )
            .unwrap();
        assert_eq!(merged.name, "IVLIS-5 export");
        assert_eq!(merged.description.as_deref(), Some("Export PDF"));
        assert_eq!(merged.color.as_deref(), Some("series-2"));
        assert_eq!(merged.favorite_rank, Some(2));
        assert_eq!(merged.created_at, at(7, 0));
        assert_eq!(merged.last_used_at, Some(at(10, 0)));
        assert!(!merged.archived);

        // Les créneaux suivent, le créneau en cours compris.
        let day = s.entries_between(at(0, 0), at(23, 0)).unwrap();
        assert!(day.iter().all(|e| e.activity.id == target.activity.id));
        assert_eq!(
            s.current().unwrap().unwrap().activity.id,
            target.activity.id
        );
        assert!(s.activity(dup.activity.id).is_err());
        assert!(s.activity(old.id).is_err());
        assert_eq!(favorite_names(&s), ["Favori", "IVLIS-5 export"]);

        assert!(matches!(
            s.merge_activities(fav.id, &[fav.id]),
            Err(Error::MergeIntoItself)
        ));
        assert!(matches!(
            s.merge_activities(fav.id, &[]),
            Err(Error::NothingToMerge)
        ));
        assert!(matches!(
            s.merge_activities(fav.id, &[999]),
            Err(Error::ActivityNotFound(999))
        ));
    }

    #[test]
    fn ordre_des_favoris() {
        let mut s = Store::open_in_memory().unwrap();
        let ids: Vec<i64> = ["A", "B", "C", "D"]
            .iter()
            .map(|n| s.create_activity(n, None, at(9, 0)).unwrap().id)
            .collect();
        s.set_favorite(ids[0], true).unwrap();
        s.set_favorite(ids[1], true).unwrap();

        let list = s
            .reorder_favorites(&[ids[2], ids[0], ids[2], ids[3]])
            .unwrap();
        let names: Vec<_> = list.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["C", "A", "D"]);
        assert_eq!(s.activity(ids[1]).unwrap().favorite_rank, None);
        assert_eq!(s.activity(ids[3]).unwrap().favorite_rank, Some(3));

        s.set_archived(ids[1], true).unwrap();
        assert!(matches!(
            s.reorder_favorites(&[ids[1]]),
            Err(Error::Archived(_))
        ));
        assert_eq!(favorite_names(&s), ["C", "A", "D"], "liste inchangée");
    }
}
