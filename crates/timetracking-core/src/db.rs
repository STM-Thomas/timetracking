//! Ouverture de la base et migrations du schéma.

use std::time::Duration;

use rusqlite::Connection;

use crate::error::{Error, Result};

/// Chaque élément fait passer le schéma à la version suivante
/// (`PRAGMA user_version`). Ne jamais modifier une migration publiée :
/// en ajouter une nouvelle.
const MIGRATIONS: &[&str] = &[
    // Version 1 : schéma initial.
    r#"
    CREATE TABLE activity (
        id            INTEGER PRIMARY KEY,
        name          TEXT    NOT NULL CHECK (length(trim(name)) > 0),
        -- Nom normalisé (minuscules, espaces réduits) pour l'unicité.
        name_key      TEXT    NOT NULL,
        description   TEXT,
        jira_key      TEXT,
        favorite_rank INTEGER,
        color         TEXT,
        archived      INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT    NOT NULL,
        last_used_at  TEXT
    );
    CREATE UNIQUE INDEX ux_activity_name_key ON activity(name_key) WHERE archived = 0;
    CREATE INDEX ix_activity_last_used ON activity(last_used_at);

    CREATE TABLE time_entry (
        id          INTEGER PRIMARY KEY,
        activity_id INTEGER NOT NULL REFERENCES activity(id),
        started_at  TEXT    NOT NULL,
        ended_at    TEXT,
        note        TEXT,
        CHECK (ended_at IS NULL OR ended_at > started_at)
    );
    -- Au plus UN créneau en cours : toutes les lignes de cet index partiel
    -- ont la même valeur, l'unicité interdit donc d'en avoir deux.
    CREATE UNIQUE INDEX ux_time_entry_one_running ON time_entry((ended_at IS NULL))
        WHERE ended_at IS NULL;
    CREATE INDEX ix_time_entry_started ON time_entry(started_at);
    CREATE INDEX ix_time_entry_activity ON time_entry(activity_id);

    CREATE TABLE setting (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE heartbeat (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        at TEXT NOT NULL
    );
    "#,
];

/// Version du schéma créé par cette version de l'application.
pub fn schema_version() -> i64 {
    MIGRATIONS.len() as i64
}

pub fn configure(conn: &mut Connection) -> Result<()> {
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "foreign_keys", true)?;
    // Renvoie le mode obtenu ("memory" pour une base en mémoire) : on l'ignore.
    conn.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    migrate(conn)
}

fn migrate(conn: &mut Connection) -> Result<()> {
    let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    let version = usize::try_from(version).map_err(|_| Error::NewerSchema)?;
    if version > MIGRATIONS.len() {
        return Err(Error::NewerSchema);
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(version) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", index as i64 + 1)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_idempotente() {
        let mut conn = Connection::open_in_memory().unwrap();
        configure(&mut conn).unwrap();
        configure(&mut conn).unwrap();
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version as usize, MIGRATIONS.len());
    }

    #[test]
    fn refuse_une_base_plus_recente() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", 999).unwrap();
        assert!(matches!(configure(&mut conn), Err(Error::NewerSchema)));
    }
}
