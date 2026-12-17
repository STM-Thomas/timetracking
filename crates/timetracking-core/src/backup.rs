//! Sauvegardes de la base.
//!
//! Une sauvegarde automatique est faite chaque jour, dans un fichier nommé
//! d'après la date (`timetracking-2026-12-17.db`) ; seules les plus récentes
//! sont conservées. Les autres fichiers du dossier (sauvegardes manuelles,
//! copie faite avant une restauration) ne sont jamais supprimés.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::NaiveDate;
use rusqlite::backup::Backup;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

use crate::db;
use crate::error::{Error, Result};
use crate::store::Store;

const PREFIX: &str = "timetracking-";
const EXTENSION: &str = ".db";

/// Nom du fichier de la sauvegarde automatique d'un jour.
pub fn daily_file_name(date: NaiveDate) -> String {
    format!("{PREFIX}{}{EXTENSION}", date.format("%Y-%m-%d"))
}

/// Date d'une sauvegarde automatique d'après son nom de fichier.
pub fn daily_date(file_name: &str) -> Option<NaiveDate> {
    let date = file_name.strip_prefix(PREFIX)?.strip_suffix(EXTENSION)?;
    NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()
}

/// Sauvegardes automatiques en trop : toutes sauf les `keep` plus récentes.
pub fn surplus(file_names: &[String], keep: usize) -> Vec<String> {
    let mut daily: Vec<(NaiveDate, &String)> = file_names
        .iter()
        .filter_map(|name| Some((daily_date(name)?, name)))
        .collect();
    daily.sort_by_key(|d| std::cmp::Reverse(d.0));
    daily
        .into_iter()
        .skip(keep)
        .map(|(_, name)| name.clone())
        .collect()
}

/// Fichier de sauvegarde présent dans le dossier.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub name: String,
    pub path: PathBuf,
    pub size: u64,
    /// Date pour une sauvegarde automatique, `None` pour une autre copie.
    pub date: Option<NaiveDate>,
}

/// Fichiers `.db` du dossier, les sauvegardes automatiques les plus récentes
/// en premier, puis les autres par nom.
pub fn list(dir: &Path) -> Result<Vec<BackupFile>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry?;
        let meta = entry.metadata()?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if meta.is_file() && name.ends_with(EXTENSION) {
            files.push(BackupFile {
                date: daily_date(&name),
                path: entry.path(),
                size: meta.len(),
                name,
            });
        }
    }
    files.sort_by(|a, b| match (a.date, b.date) {
        (Some(x), Some(y)) => y.cmp(&x),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => a.name.cmp(&b.name),
    });
    Ok(files)
}

/// Sauvegarde du jour, si elle n'existe pas encore, puis suppression des
/// sauvegardes automatiques en trop. Renvoie le fichier créé.
pub fn daily(store: &Store, dir: &Path, today: NaiveDate, keep: usize) -> Result<Option<PathBuf>> {
    fs::create_dir_all(dir)?;
    let path = dir.join(daily_file_name(today));
    let created = if path.exists() {
        None
    } else {
        store.backup_to(&path)?;
        Some(path)
    };
    let names: Vec<String> = list(dir)?.into_iter().map(|f| f.name).collect();
    for name in surplus(&names, keep) {
        fs::remove_file(dir.join(name))?;
    }
    Ok(created)
}

impl Store {
    /// Copie cohérente et compacte de la base dans `path` (remplacé s'il
    /// existe). La copie est écrite à côté puis renommée : un fichier
    /// existant n'est jamais laissé à moitié écrit.
    pub fn backup_to(&self, path: &Path) -> Result<()> {
        let mut partial = path.as_os_str().to_owned();
        partial.push(".partiel");
        let partial = PathBuf::from(partial);
        if partial.exists() {
            fs::remove_file(&partial)?;
        }
        let target = partial
            .to_str()
            .ok_or(Error::InvalidOption("chemin de sauvegarde invalide"))?;
        self.conn.execute("VACUUM INTO ?1", [target])?;
        fs::rename(&partial, path)?;
        Ok(())
    }

    /// Remplace tout le contenu de la base par celui de la sauvegarde
    /// `path`, après avoir vérifié qu'il s'agit bien d'une base TimeTracking.
    /// Une sauvegarde d'une version antérieure est mise à niveau.
    pub fn restore_from(&mut self, path: &Path) -> Result<()> {
        let source = open_backup(path)?;
        {
            let backup = Backup::new(&source, &mut self.conn)?;
            backup.run_to_completion(256, std::time::Duration::ZERO, None)?;
        }
        db::configure(&mut self.conn)
    }
}

/// Ouvre une sauvegarde en lecture seule et vérifie son contenu.
fn open_backup(path: &Path) -> Result<Connection> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    let version: i64 = conn
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(|_| Error::NotABackup)?;
    if version > db::schema_version() {
        return Err(Error::NewerSchema);
    }
    let tables: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' \
             AND name IN ('activity', 'time_entry', 'setting')",
            [],
            |r| r.get(0),
        )
        .map_err(|_| Error::NotABackup)?;
    if version < 1 || tables != 3 {
        return Err(Error::NotABackup);
    }
    Ok(conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{TimeZone, Utc};

    fn day(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    #[test]
    fn noms_des_sauvegardes_quotidiennes() {
        assert_eq!(daily_file_name(day(7)), "timetracking-2026-12-07.db");
        assert_eq!(daily_date("timetracking-2026-12-07.db"), Some(day(7)));
        assert_eq!(daily_date("timetracking-avant-restauration.db"), None);
        assert_eq!(daily_date("timetracking-2026-12-07.db.partiel"), None);
    }

    #[test]
    fn ne_garde_que_les_plus_recentes() {
        let names: Vec<String> = [
            "timetracking-2026-12-03.db",
            "manuelle.db",
            "timetracking-2026-12-05.db",
            "timetracking-2026-12-01.db",
            "timetracking-2026-12-04.db",
        ]
        .map(String::from)
        .into();
        assert_eq!(
            surplus(&names, 2),
            ["timetracking-2026-12-03.db", "timetracking-2026-12-01.db"]
        );
        assert!(surplus(&names, 10).is_empty());
    }

    #[test]
    fn sauvegarde_quotidienne_puis_restauration() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(dir.path().join("timetracking.db")).unwrap();
        let now = Utc.with_ymd_and_hms(2026, 12, 17, 9, 0, 0).unwrap();
        store.start_by_name("IVLIS-1", None, now).unwrap();
        store.set_setting("jira_base_url", "https://jira").unwrap();

        let backups = dir.path().join("backups");
        for d in 1..=4 {
            daily(&store, &backups, day(d), 3).unwrap();
        }
        // Déjà faite aujourd'hui : rien de plus.
        assert_eq!(daily(&store, &backups, day(4), 3).unwrap(), None);
        let names: Vec<_> = list(&backups)
            .unwrap()
            .into_iter()
            .map(|f| f.name)
            .collect();
        assert_eq!(
            names,
            [
                "timetracking-2026-12-04.db",
                "timetracking-2026-12-03.db",
                "timetracking-2026-12-02.db"
            ]
        );

        // Modifications après la sauvegarde, puis restauration.
        store.stop(now + chrono::Duration::hours(1)).unwrap();
        store.start_by_name("Réunion", None, now).unwrap();
        store.delete_setting("jira_base_url").unwrap();
        store
            .restore_from(&backups.join("timetracking-2026-12-04.db"))
            .unwrap();
        let running = store.current().unwrap().unwrap();
        assert_eq!(running.activity.name, "IVLIS-1");
        assert!(store.find_activity_by_name("Réunion").unwrap().is_none());
        assert_eq!(
            store.setting("jira_base_url").unwrap().as_deref(),
            Some("https://jira")
        );
    }

    #[test]
    fn refuse_un_fichier_qui_n_est_pas_une_sauvegarde() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open_in_memory().unwrap();

        let text = dir.path().join("notes.db");
        fs::write(&text, "pas une base").unwrap();
        assert!(matches!(store.restore_from(&text), Err(Error::NotABackup)));

        let other = dir.path().join("autre.db");
        Connection::open(&other)
            .unwrap()
            .execute_batch("CREATE TABLE t (x); PRAGMA user_version = 1;")
            .unwrap();
        assert!(matches!(store.restore_from(&other), Err(Error::NotABackup)));

        let newer = dir.path().join("future.db");
        Store::open(&newer).unwrap();
        Connection::open(&newer)
            .unwrap()
            .pragma_update(None, "user_version", 999)
            .unwrap();
        assert!(matches!(
            store.restore_from(&newer),
            Err(Error::NewerSchema)
        ));
    }
}
