//! Cœur métier de TimeTracking.
//!
//! Cette bibliothèque ne dépend ni de Tauri ni de l'interface : elle contient
//! les règles (activités, saisies de temps, favoris, recherche, reprise après
//! arrêt brutal) et se teste avec un simple `cargo test -p timetracking-core`,
//! sur n'importe quel système.
//!
//! Toutes les heures sont manipulées en UTC et à la milliseconde près ; la
//! conversion en heure locale est faite par l'interface.

pub mod backup;
mod db;
mod error;
pub mod export;
pub mod jira;
mod model;
pub mod options;
pub mod presence;
pub mod search;
pub mod shortcuts;
mod store;
mod time;

pub use error::{Error, Result};
pub use model::{Activity, EntryWithActivity, Recovery, TimeEntry};
pub use store::{
    ActivityPatch, AppKeys, CatalogItem, Edited, EntryDraft, SentWorklog, Store, Undo,
    WorklogAction, WorklogContent, WorklogRow, WorklogStatus,
};
