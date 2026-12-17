//! Cœur métier de TimeTracking.
//!
//! Cette bibliothèque ne dépend ni de Tauri ni de l'interface : elle contient
//! les règles (activités, saisies de temps, totaux) et se teste avec un simple
//! `cargo test -p timetracking-core`, sur n'importe quel système.

pub mod jira;
