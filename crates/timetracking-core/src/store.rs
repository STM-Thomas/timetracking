//! Accès aux données et règles de suivi du temps.

use std::path::Path;

use chrono::{DateTime, Duration, Utc};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::error::{Error, Result};
use crate::model::{Activity, EntryWithActivity, Recovery, TimeEntry};
use crate::options::Options;
use crate::shortcuts::{self, ShortcutBinding, ShortcutOverrides};
use crate::{db, jira, search, time};

mod catalog;
mod edit;
mod worklog;

pub use catalog::{ActivityPatch, CatalogItem};
pub use edit::{Edited, EntryDraft, Undo};
pub use worklog::{SentWorklog, WorklogAction, WorklogContent, WorklogRow, WorklogStatus};

const ACTIVITY_COLUMNS: &str = "a.id, a.name, a.description, a.jira_key, a.favorite_rank, \
     a.color, a.archived, a.created_at, a.last_used_at, a.ticket";

const SHORTCUTS_SETTING: &str = "shortcuts";
const JIRA_URL_SETTING: &str = "jira_base_url";
const JIRA_EMAIL_SETTING: &str = "jira_email";
const APP_KEYS_SETTING: &str = "app_keys";
const OPTIONS_SETTING: &str = "options";

/// Raccourcis internes à l'application personnalisés : identifiant d'action
/// → touche (`None` pour désactiver). L'interface connaît les actions et
/// leurs valeurs par défaut ; le cœur ne fait que conserver ce choix.
pub type AppKeys = std::collections::BTreeMap<String, Option<String>>;

fn activity_from_row(row: &Row<'_>, offset: usize) -> rusqlite::Result<Activity> {
    Ok(Activity {
        id: row.get(offset)?,
        name: row.get(offset + 1)?,
        description: row.get(offset + 2)?,
        jira_key: row.get(offset + 3)?,
        favorite_rank: row.get(offset + 4)?,
        color: row.get(offset + 5)?,
        archived: row.get(offset + 6)?,
        created_at: time::get(row, offset + 7)?,
        last_used_at: time::get_opt(row, offset + 8)?,
        ticket: row.get(offset + 9)?,
    })
}

fn entry_with_activity_from_row(row: &Row<'_>) -> rusqlite::Result<EntryWithActivity> {
    Ok(EntryWithActivity {
        entry: TimeEntry {
            id: row.get(0)?,
            activity_id: row.get(1)?,
            started_at: time::get(row, 2)?,
            ended_at: time::get_opt(row, 3)?,
            note: row.get(4)?,
            ticket: row.get(5)?,
        },
        activity: activity_from_row(row, 6)?,
    })
}

fn entry_select(filter: &str) -> String {
    format!(
        "SELECT e.id, e.activity_id, e.started_at, e.ended_at, e.note, e.ticket, \
         {ACTIVITY_COLUMNS} \
         FROM time_entry e JOIN activity a ON a.id = e.activity_id {filter}"
    )
}

/// Nom nettoyé : sans espaces superflus.
fn clean_name(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Clé d'unicité d'un nom : insensible à la casse et aux espaces.
fn name_key(name: &str) -> String {
    clean_name(name).to_lowercase()
}

/// Texte facultatif : `None` s'il est vide ou ne contient que des espaces.
fn clean_optional(text: Option<&str>) -> Option<String> {
    text.map(str::trim)
        .filter(|t| !t.is_empty())
        .map(String::from)
}

/// Base de données de TimeTracking.
///
/// Les méthodes qui modifient plusieurs lignes prennent `&mut self` et
/// travaillent dans une transaction : elles réussissent entièrement ou pas du tout.
pub struct Store {
    pub(crate) conn: Connection,
}

impl Store {
    /// Ouvre (ou crée) la base à l'emplacement donné et applique les migrations.
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        Self::init(Connection::open(path)?)
    }

    /// Base en mémoire, pour les tests.
    pub fn open_in_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> Result<Self> {
        db::configure(&mut conn)?;
        Ok(Self { conn })
    }

    // ----------------------------------------------------------------- activités

    pub fn activity(&self, id: i64) -> Result<Activity> {
        self.conn
            .query_row(
                &format!("SELECT {ACTIVITY_COLUMNS} FROM activity a WHERE a.id = ?1"),
                [id],
                |r| activity_from_row(r, 0),
            )
            .optional()?
            .ok_or(Error::ActivityNotFound(id))
    }

    /// Activité (non archivée) portant ce nom, sans tenir compte de la casse.
    pub fn find_activity_by_name(&self, name: &str) -> Result<Option<Activity>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT {ACTIVITY_COLUMNS} FROM activity a \
                     WHERE a.name_key = ?1 AND a.archived = 0"
                ),
                [name_key(name)],
                |r| activity_from_row(r, 0),
            )
            .optional()?)
    }

    pub fn create_activity(
        &self,
        name: &str,
        description: Option<&str>,
        now: DateTime<Utc>,
    ) -> Result<Activity> {
        let name = clean_name(name);
        if name.is_empty() {
            return Err(Error::EmptyName);
        }
        if self.find_activity_by_name(&name)?.is_some() {
            return Err(Error::DuplicateName(name));
        }
        self.conn.execute(
            "INSERT INTO activity (name, name_key, description, jira_key, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                name,
                name_key(&name),
                clean_optional(description),
                jira::find_key(&name),
                time::to_db(now),
            ],
        )?;
        self.activity(self.conn.last_insert_rowid())
    }

    /// Activité existante portant ce nom, ou nouvelle activité. Si l'activité
    /// existe sans description, la description fournie lui est ajoutée.
    pub fn find_or_create_activity(
        &self,
        name: &str,
        description: Option<&str>,
        now: DateTime<Utc>,
    ) -> Result<Activity> {
        match self.find_activity_by_name(name)? {
            Some(existing) => {
                let description = clean_optional(description);
                if existing.description.is_none() && description.is_some() {
                    self.conn.execute(
                        "UPDATE activity SET description = ?1 WHERE id = ?2",
                        params![description, existing.id],
                    )?;
                    return self.activity(existing.id);
                }
                Ok(existing)
            }
            None => self.create_activity(name, description, now),
        }
    }

    fn activities_where(&self, filter: &str, limit: usize) -> Result<Vec<Activity>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ACTIVITY_COLUMNS} FROM activity a {filter} LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit as i64], |r| activity_from_row(r, 0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Favoris, dans l'ordre de leur position.
    pub fn favorites(&self) -> Result<Vec<Activity>> {
        self.activities_where(
            "WHERE a.favorite_rank IS NOT NULL AND a.archived = 0 ORDER BY a.favorite_rank",
            usize::MAX >> 1,
        )
    }

    /// Activités utilisées le plus récemment.
    pub fn recent_activities(&self, limit: usize) -> Result<Vec<Activity>> {
        self.activities_where(
            "WHERE a.last_used_at IS NOT NULL AND a.archived = 0 ORDER BY a.last_used_at DESC",
            limit,
        )
    }

    /// Recherche par nom, référence JIRA ou description (voir [`search`]).
    pub fn search_activities(&self, query: &str, limit: usize) -> Result<Vec<Activity>> {
        let all = self.activities_where("WHERE a.archived = 0", usize::MAX >> 1)?;
        Ok(search::rank(all, query, limit))
    }

    /// Ajoute l'activité à la fin des favoris, ou l'en retire (les positions
    /// suivantes sont alors décalées pour rester continues).
    pub fn set_favorite(&mut self, id: i64, favorite: bool) -> Result<Activity> {
        let current = self.activity(id)?;
        if current.is_favorite() == favorite {
            return Ok(current);
        }
        let tx = self.conn.transaction()?;
        if favorite {
            tx.execute(
                "UPDATE activity SET favorite_rank = \
                 (SELECT COALESCE(MAX(favorite_rank), 0) + 1 FROM activity) WHERE id = ?1",
                [id],
            )?;
        } else {
            tx.execute(
                "UPDATE activity SET favorite_rank = favorite_rank - 1 WHERE favorite_rank > ?1",
                [current.favorite_rank],
            )?;
            tx.execute(
                "UPDATE activity SET favorite_rank = NULL WHERE id = ?1",
                [id],
            )?;
        }
        tx.commit()?;
        self.activity(id)
    }

    // ------------------------------------------------------------------- suivi

    /// Créneau en cours, s'il y en a un.
    pub fn current(&self) -> Result<Option<EntryWithActivity>> {
        Ok(self
            .conn
            .query_row(
                &entry_select("WHERE e.ended_at IS NULL"),
                [],
                entry_with_activity_from_row,
            )
            .optional()?)
    }

    fn entry(&self, id: i64) -> Result<EntryWithActivity> {
        self.conn
            .query_row(
                &entry_select("WHERE e.id = ?1"),
                [id],
                entry_with_activity_from_row,
            )
            .optional()?
            .ok_or(Error::EntryNotFound(id))
    }

    /// Démarre une activité existante. L'activité en cours est arrêtée au même
    /// instant. Si c'est déjà elle qui est en cours, rien ne change.
    pub fn start(&mut self, activity_id: i64, now: DateTime<Utc>) -> Result<EntryWithActivity> {
        let now = time::truncate(now);
        self.activity(activity_id)?;
        if let Some(running) = self.current()?
            && running.activity.id == activity_id
        {
            return Ok(running);
        }
        let tx = self.conn.transaction()?;
        close_running(&tx, now)?;
        tx.execute(
            "INSERT INTO time_entry (activity_id, started_at) VALUES (?1, ?2)",
            params![activity_id, time::to_db(now)],
        )?;
        let entry_id = tx.last_insert_rowid();
        tx.execute(
            "UPDATE activity SET last_used_at = ?1, archived = 0 WHERE id = ?2",
            params![time::to_db(now), activity_id],
        )?;
        tx.commit()?;
        self.entry(entry_id)
    }

    /// Démarre une activité désignée par son nom, en la créant si besoin.
    pub fn start_by_name(
        &mut self,
        name: &str,
        description: Option<&str>,
        now: DateTime<Utc>,
    ) -> Result<EntryWithActivity> {
        let activity = self.find_or_create_activity(name, description, now)?;
        self.start(activity.id, now)
    }

    /// Démarre le favori n° `position` (à partir de 1).
    pub fn start_favorite(
        &mut self,
        position: usize,
        now: DateTime<Utc>,
    ) -> Result<EntryWithActivity> {
        let favorite = position
            .checked_sub(1)
            .and_then(|i| self.favorites().ok()?.into_iter().nth(i))
            .ok_or(Error::NoFavorite(position))?;
        self.start(favorite.id, now)
    }

    /// Redémarre la dernière activité terminée. Si une activité est déjà en
    /// cours, elle est simplement renvoyée.
    pub fn resume_last(&mut self, now: DateTime<Utc>) -> Result<EntryWithActivity> {
        if let Some(running) = self.current()? {
            return Ok(running);
        }
        let last: Option<i64> = self
            .conn
            .query_row(
                "SELECT activity_id FROM time_entry ORDER BY ended_at DESC, id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match last {
            Some(activity_id) => self.start(activity_id, now),
            None => Err(Error::NothingToResume),
        }
    }

    /// Arrête l'activité en cours maintenant. Renvoie le créneau terminé,
    /// ou `None` s'il n'y avait rien en cours (ou un créneau de durée nulle,
    /// qui est alors supprimé).
    pub fn stop(&mut self, now: DateTime<Utc>) -> Result<Option<EntryWithActivity>> {
        let now = time::truncate(now);
        let tx = self.conn.transaction()?;
        let closed = close_running(&tx, now)?;
        tx.commit()?;
        closed.map(|id| self.entry(id)).transpose()
    }

    /// Arrête l'activité en cours à une heure donnée (reprise après un arrêt
    /// brutal). L'heure doit être postérieure au début du créneau.
    pub fn stop_at(&mut self, at: DateTime<Utc>) -> Result<Option<EntryWithActivity>> {
        let at = time::truncate(at);
        let Some(running) = self.current()? else {
            return Ok(None);
        };
        if at <= running.entry.started_at {
            return Err(Error::InvalidEnd(time::to_db(running.entry.started_at)));
        }
        self.conn.execute(
            "UPDATE time_entry SET ended_at = ?1 WHERE id = ?2",
            params![time::to_db(at), running.entry.id],
        )?;
        self.entry(running.entry.id).map(Some)
    }

    /// Remplace la note d'un créneau (une note vide la supprime).
    pub fn set_entry_note(&self, entry_id: i64, note: Option<&str>) -> Result<EntryWithActivity> {
        let changed = self.conn.execute(
            "UPDATE time_entry SET note = ?1 WHERE id = ?2",
            params![clean_optional(note), entry_id],
        )?;
        if changed == 0 {
            return Err(Error::EntryNotFound(entry_id));
        }
        self.entry(entry_id)
    }

    /// Créneaux qui chevauchent l'intervalle `[from, to[`, du plus ancien au
    /// plus récent (le créneau en cours compris).
    pub fn entries_between(
        &self,
        from: DateTime<Utc>,
        to: DateTime<Utc>,
    ) -> Result<Vec<EntryWithActivity>> {
        let mut stmt = self.conn.prepare(&entry_select(
            "WHERE e.started_at < ?2 AND (e.ended_at IS NULL OR e.ended_at > ?1) \
             ORDER BY e.started_at",
        ))?;
        let rows = stmt.query_map(
            params![time::to_db(from), time::to_db(to)],
            entry_with_activity_from_row,
        )?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    // ------------------------------------------------- présence et reprise

    /// Note que l'application est active à cet instant.
    pub fn record_heartbeat(&self, now: DateTime<Utc>) -> Result<()> {
        self.conn.execute(
            "INSERT INTO heartbeat (id, at) VALUES (1, ?1) \
             ON CONFLICT(id) DO UPDATE SET at = excluded.at",
            [time::to_db(time::truncate(now))],
        )?;
        Ok(())
    }

    pub fn last_heartbeat(&self) -> Result<Option<DateTime<Utc>>> {
        Ok(self
            .conn
            .query_row("SELECT at FROM heartbeat WHERE id = 1", [], |r| {
                time::get(r, 0)
            })
            .optional()?)
    }

    /// Activité restée en cours alors que l'application n'a donné aucun signe
    /// de vie depuis plus de `threshold` (PC éteint, plantage, veille).
    pub fn pending_recovery(
        &self,
        now: DateTime<Utc>,
        threshold: Duration,
    ) -> Result<Option<Recovery>> {
        let Some(running) = self.current()? else {
            return Ok(None);
        };
        let last_seen_at = self
            .last_heartbeat()?
            .map_or(running.entry.started_at, |hb| {
                hb.max(running.entry.started_at)
            });
        if now - last_seen_at <= threshold {
            return Ok(None);
        }
        Ok(Some(Recovery {
            running,
            last_seen_at,
        }))
    }

    // ---------------------------------------------------------------- réglages

    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT value FROM setting WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO setting (key, value) VALUES (?1, ?2) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn delete_setting(&self, key: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM setting WHERE key = ?1", [key])?;
        Ok(())
    }

    pub fn shortcut_overrides(&self) -> Result<ShortcutOverrides> {
        match self.setting(SHORTCUTS_SETTING)? {
            Some(json) => serde_json::from_str(&json)
                .map_err(|_| Error::InvalidSetting(SHORTCUTS_SETTING.into())),
            None => Ok(ShortcutOverrides::new()),
        }
    }

    /// Raccourcis globaux : valeurs par défaut et personnalisations.
    pub fn shortcut_bindings(&self) -> Result<Vec<ShortcutBinding>> {
        Ok(shortcuts::bindings(&self.shortcut_overrides()?))
    }

    pub fn set_shortcut_overrides(&self, overrides: &ShortcutOverrides) -> Result<()> {
        if overrides.is_empty() {
            return self.delete_setting(SHORTCUTS_SETTING);
        }
        let json = serde_json::to_string(overrides)
            .map_err(|_| Error::InvalidSetting(SHORTCUTS_SETTING.into()))?;
        self.set_setting(SHORTCUTS_SETTING, &json)
    }

    /// Attribue une combinaison à un raccourci global (`None` pour le
    /// désactiver), après avoir vérifié qu'aucune autre action ne l'utilise.
    pub fn set_shortcut(&self, action: &str, accelerator: Option<&str>) -> Result<()> {
        let overrides = shortcuts::with_override(&self.shortcut_overrides()?, action, accelerator)?;
        self.set_shortcut_overrides(&overrides)
    }

    /// Adresse du serveur JIRA, pour faire des références des liens.
    pub fn jira_base_url(&self) -> Result<Option<String>> {
        self.setting(JIRA_URL_SETTING)
    }

    /// Enregistre l'adresse JIRA (une saisie vide la supprime) et la renvoie
    /// nettoyée.
    pub fn set_jira_base_url(&self, input: &str) -> Result<Option<String>> {
        let url = jira::normalize_base_url(input)?;
        match &url {
            Some(url) => self.set_setting(JIRA_URL_SETTING, url)?,
            None => self.delete_setting(JIRA_URL_SETTING)?,
        }
        Ok(url)
    }

    /// Adresse e-mail du compte Atlassian qui envoie les temps.
    pub fn jira_email(&self) -> Result<Option<String>> {
        self.setting(JIRA_EMAIL_SETTING)
    }

    /// Enregistre l'adresse e-mail du compte JIRA (une saisie vide la
    /// supprime) et la renvoie nettoyée.
    pub fn set_jira_email(&self, input: &str) -> Result<Option<String>> {
        let email = input.trim();
        if email.is_empty() {
            self.delete_setting(JIRA_EMAIL_SETTING)?;
            return Ok(None);
        }
        let valid = email
            .split_once('@')
            .is_some_and(|(user, domain)| !user.is_empty() && domain.contains('.'))
            && !email.chars().any(|c| c.is_whitespace() || c.is_control());
        if !valid {
            return Err(Error::InvalidEmail(email.into()));
        }
        self.set_setting(JIRA_EMAIL_SETTING, email)?;
        Ok(Some(email.to_string()))
    }

    /// Adresse du ticket `key` sur le serveur JIRA configuré.
    pub fn jira_url(&self, key: &str) -> Result<String> {
        let base = self.jira_base_url()?.ok_or(Error::JiraNotConfigured)?;
        jira::browse_url(&base, key)
    }

    pub fn app_keys(&self) -> Result<AppKeys> {
        match self.setting(APP_KEYS_SETTING)? {
            Some(json) => serde_json::from_str(&json)
                .map_err(|_| Error::InvalidSetting(APP_KEYS_SETTING.into())),
            None => Ok(AppKeys::new()),
        }
    }

    pub fn set_app_keys(&self, keys: &AppKeys) -> Result<()> {
        let reasonable = |text: &str| !text.trim().is_empty() && text.len() <= 40;
        if !keys
            .iter()
            .all(|(action, key)| reasonable(action) && key.as_deref().is_none_or(reasonable))
        {
            return Err(Error::InvalidSetting(APP_KEYS_SETTING.into()));
        }
        if keys.is_empty() {
            return self.delete_setting(APP_KEYS_SETTING);
        }
        let json = serde_json::to_string(keys)
            .map_err(|_| Error::InvalidSetting(APP_KEYS_SETTING.into()))?;
        self.set_setting(APP_KEYS_SETTING, &json)
    }

    /// Options générales ; les valeurs par défaut si elles n'ont jamais été
    /// modifiées ou sont illisibles.
    pub fn options(&self) -> Result<Options> {
        Ok(self
            .setting(OPTIONS_SETTING)?
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default())
    }

    pub fn set_options(&self, options: &Options) -> Result<()> {
        options.validate()?;
        let json = serde_json::to_string(options)
            .map_err(|_| Error::InvalidSetting(OPTIONS_SETTING.into()))?;
        self.set_setting(OPTIONS_SETTING, &json)
    }
}

/// Termine le créneau en cours à `now`. Un créneau qui n'aurait pas encore
/// duré (démarré à la même milliseconde) est supprimé plutôt que gardé vide.
/// Renvoie l'identifiant du créneau terminé.
fn close_running(conn: &Connection, now: DateTime<Utc>) -> Result<Option<i64>> {
    let now = time::to_db(now);
    let closed = conn
        .query_row(
            "UPDATE time_entry SET ended_at = ?1 \
             WHERE ended_at IS NULL AND started_at < ?1 RETURNING id",
            [&now],
            |r| r.get(0),
        )
        .optional()?;
    conn.execute(
        "DELETE FROM time_entry WHERE ended_at IS NULL AND started_at >= ?1",
        [&now],
    )?;
    Ok(closed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(h: u32, m: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 17, h, m, 0).unwrap()
    }

    fn store() -> Store {
        Store::open_in_memory().unwrap()
    }

    fn running_name(s: &Store) -> Option<String> {
        s.current().unwrap().map(|r| r.activity.name)
    }

    #[test]
    fn adresse_e_mail_jira() {
        let s = store();
        assert_eq!(
            s.set_jira_email(" moi@entreprise.fr ").unwrap().as_deref(),
            Some("moi@entreprise.fr")
        );
        assert_eq!(
            s.jira_email().unwrap().as_deref(),
            Some("moi@entreprise.fr")
        );
        for bad in ["moi", "@entreprise.fr", "moi@local", "moi @x.fr"] {
            assert!(matches!(s.set_jira_email(bad), Err(Error::InvalidEmail(_))));
        }
        assert_eq!(s.set_jira_email("").unwrap(), None);
        assert_eq!(s.jira_email().unwrap(), None);
    }

    #[test]
    fn cree_une_activite_avec_reference_jira() {
        let s = store();
        let a = s
            .create_activity("  IVLIS-123   export ", Some("  "), at(9, 0))
            .unwrap();
        assert_eq!(a.name, "IVLIS-123 export");
        assert_eq!(a.jira_key.as_deref(), Some("IVLIS-123"));
        assert_eq!(a.description, None);
        assert!(!a.is_favorite());
    }

    #[test]
    fn refuse_un_nom_vide_ou_en_double() {
        let s = store();
        assert!(matches!(
            s.create_activity("   ", None, at(9, 0)),
            Err(Error::EmptyName)
        ));
        s.create_activity("Gestion mail", None, at(9, 0)).unwrap();
        assert!(matches!(
            s.create_activity("gestion  MAIL", None, at(9, 0)),
            Err(Error::DuplicateName(_))
        ));
    }

    #[test]
    fn find_or_create_reutilise_et_complete_la_description() {
        let s = store();
        let a = s.find_or_create_activity("Build", None, at(9, 0)).unwrap();
        let b = s
            .find_or_create_activity("build", Some("Génération nocturne"), at(9, 0))
            .unwrap();
        assert_eq!(a.id, b.id);
        assert_eq!(b.description.as_deref(), Some("Génération nocturne"));
        let c = s
            .find_or_create_activity("BUILD", Some("Autre"), at(9, 0))
            .unwrap();
        assert_eq!(c.description.as_deref(), Some("Génération nocturne"));
    }

    #[test]
    fn demarrer_arrete_l_activite_en_cours() {
        let mut s = store();
        let first = s.start_by_name("IVLIS-1", None, at(9, 0)).unwrap();
        s.start_by_name("Gestion mail", None, at(9, 30)).unwrap();

        assert_eq!(running_name(&s).as_deref(), Some("Gestion mail"));
        let day = s.entries_between(at(0, 0), at(23, 59)).unwrap();
        assert_eq!(day.len(), 2);
        assert_eq!(day[0].entry.id, first.entry.id);
        assert_eq!(day[0].entry.ended_at, Some(at(9, 30)));
        assert_eq!(day[1].entry.ended_at, None);
    }

    #[test]
    fn redemarrer_l_activite_en_cours_ne_change_rien() {
        let mut s = store();
        let first = s.start_by_name("IVLIS-1", None, at(9, 0)).unwrap();
        let again = s.start_by_name("ivlis-1", None, at(9, 10)).unwrap();
        assert_eq!(first.entry, again.entry);
        assert_eq!(s.entries_between(at(0, 0), at(23, 0)).unwrap().len(), 1);
    }

    #[test]
    fn la_base_interdit_deux_creneaux_en_cours() {
        let mut s = store();
        let a = s.start_by_name("A", None, at(9, 0)).unwrap();
        let err = s.conn.execute(
            "INSERT INTO time_entry (activity_id, started_at) VALUES (?1, ?2)",
            params![a.activity.id, time::to_db(at(10, 0))],
        );
        assert!(err.is_err());
    }

    #[test]
    fn bascule_dans_la_meme_milliseconde_supprime_le_creneau_vide() {
        let mut s = store();
        s.start_by_name("A", None, at(9, 0)).unwrap();
        s.start_by_name("B", None, at(9, 0)).unwrap();
        let day = s.entries_between(at(0, 0), at(23, 0)).unwrap();
        assert_eq!(day.len(), 1);
        assert_eq!(day[0].activity.name, "B");
    }

    #[test]
    fn arreter() {
        let mut s = store();
        assert_eq!(s.stop(at(9, 0)).unwrap(), None);
        s.start_by_name("A", None, at(9, 0)).unwrap();
        let stopped = s.stop(at(10, 15)).unwrap().unwrap();
        assert_eq!(stopped.entry.ended_at, Some(at(10, 15)));
        assert_eq!(s.current().unwrap(), None);
    }

    #[test]
    fn met_a_jour_les_activites_recentes() {
        let mut s = store();
        s.create_activity("Jamais utilisée", None, at(8, 0))
            .unwrap();
        s.start_by_name("A", None, at(9, 0)).unwrap();
        s.start_by_name("B", None, at(10, 0)).unwrap();
        s.start_by_name("A", None, at(11, 0)).unwrap();
        let recent: Vec<_> = s
            .recent_activities(10)
            .unwrap()
            .into_iter()
            .map(|a| a.name)
            .collect();
        assert_eq!(recent, ["A", "B"]);
        assert_eq!(s.recent_activities(1).unwrap().len(), 1);
    }

    #[test]
    fn reprendre_la_derniere_activite() {
        let mut s = store();
        assert!(matches!(
            s.resume_last(at(8, 0)),
            Err(Error::NothingToResume)
        ));
        s.start_by_name("A", None, at(9, 0)).unwrap();
        s.start_by_name("B", None, at(10, 0)).unwrap();
        s.stop(at(11, 0)).unwrap();
        let resumed = s.resume_last(at(12, 0)).unwrap();
        assert_eq!(resumed.activity.name, "B");
        assert_eq!(resumed.entry.started_at, at(12, 0));
        // Déjà en cours : simple retour du créneau.
        assert_eq!(s.resume_last(at(12, 5)).unwrap().entry.id, resumed.entry.id);
    }

    #[test]
    fn favoris_ordonnes_et_positions_continues() {
        let mut s = store();
        let a = s.create_activity("A", None, at(9, 0)).unwrap();
        let b = s.create_activity("B", None, at(9, 0)).unwrap();
        let c = s.create_activity("C", None, at(9, 0)).unwrap();
        for x in [&a, &b, &c] {
            s.set_favorite(x.id, true).unwrap();
        }
        // Idempotent.
        assert_eq!(s.set_favorite(c.id, true).unwrap().favorite_rank, Some(3));

        s.set_favorite(a.id, false).unwrap();
        let favs: Vec<_> = s
            .favorites()
            .unwrap()
            .into_iter()
            .map(|f| (f.name, f.favorite_rank))
            .collect();
        assert_eq!(favs, [("B".into(), Some(1)), ("C".into(), Some(2))]);

        let started = s.start_favorite(2, at(10, 0)).unwrap();
        assert_eq!(started.activity.name, "C");
        assert!(matches!(
            s.start_favorite(3, at(10, 0)),
            Err(Error::NoFavorite(3))
        ));
        assert!(matches!(
            s.start_favorite(0, at(10, 0)),
            Err(Error::NoFavorite(0))
        ));
    }

    #[test]
    fn recherche() {
        let s = store();
        s.create_activity("IVLIS-123 export PDF", None, at(9, 0))
            .unwrap();
        s.create_activity("Génération build", Some("Nightly"), at(9, 0))
            .unwrap();
        let found = s.search_activities("generation", 10).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "Génération build");
        assert_eq!(
            s.search_activities("ivlis-123", 10).unwrap()[0].name,
            "IVLIS-123 export PDF"
        );
        assert!(s.search_activities("inexistant", 10).unwrap().is_empty());
    }

    #[test]
    fn note_du_creneau() {
        let mut s = store();
        let r = s.start_by_name("A", None, at(9, 0)).unwrap();
        let noted = s
            .set_entry_note(r.entry.id, Some(" Revue avec Paul "))
            .unwrap();
        assert_eq!(noted.entry.note.as_deref(), Some("Revue avec Paul"));
        let cleared = s.set_entry_note(r.entry.id, Some("")).unwrap();
        assert_eq!(cleared.entry.note, None);
        assert!(matches!(
            s.set_entry_note(999, None),
            Err(Error::EntryNotFound(999))
        ));
    }

    #[test]
    fn creneaux_qui_chevauchent_la_periode() {
        let mut s = store();
        s.start_by_name("Veille", None, at(1, 0)).unwrap();
        s.start_by_name("Matin", None, at(8, 0)).unwrap();
        s.start_by_name("Midi", None, at(12, 0)).unwrap();
        s.stop(at(13, 0)).unwrap();
        let names = |from, to| -> Vec<String> {
            s.entries_between(from, to)
                .unwrap()
                .into_iter()
                .map(|e| e.activity.name)
                .collect()
        };
        assert_eq!(names(at(7, 0), at(9, 0)), ["Veille", "Matin"]);
        assert_eq!(names(at(12, 0), at(14, 0)), ["Midi"]);
        assert!(names(at(13, 0), at(14, 0)).is_empty());
    }

    #[test]
    fn reprise_apres_arret_brutal() {
        let mut s = store();
        let threshold = Duration::minutes(5);
        s.start_by_name("A", None, at(9, 0)).unwrap();
        s.record_heartbeat(at(9, 1)).unwrap();
        s.record_heartbeat(at(17, 42)).unwrap();

        // Application active récemment : rien à reprendre.
        assert_eq!(s.pending_recovery(at(17, 45), threshold).unwrap(), None);

        // Le lendemain matin : proposer d'arrêter au dernier signe de vie.
        let next_day = at(17, 42) + Duration::hours(15);
        let recovery = s.pending_recovery(next_day, threshold).unwrap().unwrap();
        assert_eq!(recovery.last_seen_at, at(17, 42));
        assert_eq!(recovery.running.activity.name, "A");

        assert!(matches!(s.stop_at(at(8, 0)), Err(Error::InvalidEnd(_))));
        let stopped = s.stop_at(recovery.last_seen_at).unwrap().unwrap();
        assert_eq!(stopped.entry.ended_at, Some(at(17, 42)));
        assert_eq!(s.pending_recovery(next_day, threshold).unwrap(), None);
    }

    #[test]
    fn reprise_sans_heartbeat_apres_le_demarrage() {
        let mut s = store();
        s.record_heartbeat(at(8, 0)).unwrap();
        s.start_by_name("A", None, at(9, 0)).unwrap();
        let recovery = s
            .pending_recovery(at(12, 0), Duration::minutes(5))
            .unwrap()
            .unwrap();
        assert_eq!(recovery.last_seen_at, at(9, 0));
    }

    #[test]
    fn reglages_et_raccourcis() {
        let s = store();
        assert_eq!(s.setting("x").unwrap(), None);
        s.set_setting("x", "1").unwrap();
        s.set_setting("x", "2").unwrap();
        assert_eq!(s.setting("x").unwrap().as_deref(), Some("2"));

        let stop = |s: &Store| {
            s.shortcut_bindings()
                .unwrap()
                .into_iter()
                .find(|b| b.action == "stop")
                .unwrap()
                .accelerator
        };
        assert_eq!(stop(&s).as_deref(), Some("Ctrl+Alt+S"));
        s.set_setting(SHORTCUTS_SETTING, r#"{"stop":"Ctrl+Shift+S"}"#)
            .unwrap();
        assert_eq!(stop(&s).as_deref(), Some("Ctrl+Shift+S"));
        s.set_setting(SHORTCUTS_SETTING, "pas du json").unwrap();
        assert!(matches!(
            s.shortcut_bindings(),
            Err(Error::InvalidSetting(_))
        ));
    }

    #[test]
    fn personnaliser_les_raccourcis() {
        let s = store();
        s.set_shortcut("stop", Some("ctrl+shift+x")).unwrap();
        s.set_shortcut("showMain", None).unwrap();
        let get = |id: &str| {
            s.shortcut_bindings()
                .unwrap()
                .into_iter()
                .find(|b| b.action == id)
                .unwrap()
                .accelerator
        };
        assert_eq!(get("stop").as_deref(), Some("Ctrl+Shift+X"));
        assert_eq!(get("showMain"), None);
        assert!(matches!(
            s.set_shortcut("resumeLast", Some("Ctrl+Shift+X")),
            Err(Error::ShortcutConflict { .. })
        ));
        assert_eq!(get("resumeLast").as_deref(), Some("Ctrl+Alt+R"));

        s.set_shortcut_overrides(&ShortcutOverrides::new()).unwrap();
        assert_eq!(s.setting(SHORTCUTS_SETTING).unwrap(), None);
        assert_eq!(get("stop").as_deref(), Some("Ctrl+Alt+S"));
    }

    #[test]
    fn adresse_jira() {
        let s = store();
        assert!(matches!(
            s.jira_url("IVLIS-1"),
            Err(Error::JiraNotConfigured)
        ));
        assert_eq!(
            s.set_jira_base_url(" https://jira.x.fr/ ")
                .unwrap()
                .as_deref(),
            Some("https://jira.x.fr")
        );
        assert_eq!(
            s.jira_url("IVLIS-1").unwrap(),
            "https://jira.x.fr/browse/IVLIS-1"
        );
        assert!(matches!(
            s.set_jira_base_url("jira.x.fr"),
            Err(Error::InvalidJiraUrl)
        ));
        assert_eq!(
            s.jira_base_url().unwrap().as_deref(),
            Some("https://jira.x.fr")
        );
        assert_eq!(s.set_jira_base_url("").unwrap(), None);
        assert_eq!(s.jira_base_url().unwrap(), None);
    }

    #[test]
    fn touches_de_l_application() {
        let s = store();
        assert!(s.app_keys().unwrap().is_empty());
        let mut keys = AppKeys::new();
        keys.insert("undo".into(), Some("Ctrl+Y".into()));
        keys.insert("today".into(), None);
        s.set_app_keys(&keys).unwrap();
        assert_eq!(s.app_keys().unwrap(), keys);

        keys.insert("x".into(), Some(" ".into()));
        assert!(matches!(
            s.set_app_keys(&keys),
            Err(Error::InvalidSetting(_))
        ));
        s.set_app_keys(&AppKeys::new()).unwrap();
        assert_eq!(s.setting(APP_KEYS_SETTING).unwrap(), None);
    }

    #[test]
    fn options_generales() {
        let s = store();
        assert_eq!(s.options().unwrap(), Options::default());
        let dark = Options {
            theme: crate::options::Theme::Dark,
            reminder_hours: 3,
            ..Options::default()
        };
        s.set_options(&dark).unwrap();
        assert_eq!(s.options().unwrap(), dark);
        let invalid = Options {
            away_minutes: 0,
            ..dark.clone()
        };
        assert!(s.set_options(&invalid).is_err());
        assert_eq!(s.options().unwrap(), dark);
        // Réglage illisible : valeurs par défaut plutôt qu'une erreur.
        s.set_setting(OPTIONS_SETTING, "{").unwrap();
        assert_eq!(s.options().unwrap(), Options::default());
    }

    #[test]
    fn persistance_sur_disque() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        {
            let mut s = Store::open(&path).unwrap();
            s.start_by_name("IVLIS-7", None, at(9, 0)).unwrap();
        }
        let s = Store::open(&path).unwrap();
        assert_eq!(running_name(&s).as_deref(), Some("IVLIS-7"));
    }
}
