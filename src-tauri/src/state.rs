//! État partagé de l'application.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};

use serde::Serialize;
use timetracking_core::shortcuts::ShortcutAction;
use timetracking_core::{Recovery, Store};

/// Raccourci tel qu'affiché dans l'interface, avec le résultat de son
/// enregistrement auprès de Windows.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub action: String,
    pub label: String,
    pub accelerator: Option<String>,
    /// Message si le raccourci n'a pas pu être enregistré (déjà pris par une
    /// autre application, combinaison invalide…).
    pub error: Option<String>,
}

pub struct AppState {
    store: Mutex<Store>,
    /// Activité restée en cours pendant que l'application ne tournait pas,
    /// en attente d'une décision de l'utilisateur.
    pub recovery: Mutex<Option<Recovery>>,
    /// Identifiant du raccourci (attribué par le plugin) → action.
    pub shortcut_actions: Mutex<HashMap<u32, ShortcutAction>>,
    pub shortcut_statuses: Mutex<Vec<ShortcutStatus>>,
}

impl AppState {
    pub fn new(store: Store) -> Self {
        Self {
            store: Mutex::new(store),
            recovery: Mutex::new(None),
            shortcut_actions: Mutex::new(HashMap::new()),
            shortcut_statuses: Mutex::new(Vec::new()),
        }
    }

    /// Accès exclusif à la base. Un verrou « empoisonné » (panique pendant
    /// qu'il était tenu) est récupéré : chaque opération est transactionnelle,
    /// la base reste donc cohérente.
    pub fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Verrouille un `Mutex` en ignorant l'empoisonnement (voir [`AppState::store`]).
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
