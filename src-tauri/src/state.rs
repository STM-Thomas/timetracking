//! État partagé de l'application.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use chrono::NaiveDate;
use serde::Serialize;
use timetracking_core::shortcuts::ShortcutAction;
use timetracking_core::{Recovery, Store, Undo};

use crate::presence::PendingAway;

/// Raccourci tel qu'affiché dans l'interface, avec le résultat de son
/// enregistrement auprès de Windows.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub action: String,
    pub label: String,
    pub accelerator: Option<String>,
    pub default_accelerator: String,
    /// Message si le raccourci n'a pas pu être enregistré (déjà pris par une
    /// autre application, combinaison invalide…).
    pub error: Option<String>,
    /// Remarque sur une combinaison qui fonctionne mais gêne la frappe
    /// (`Ctrl+Alt+chiffre` = `AltGr` sur AZERTY).
    pub warning: Option<String>,
}

pub struct AppState {
    store: Mutex<Store>,
    /// Activité restée en cours pendant que l'application ne tournait pas,
    /// en attente d'une décision de l'utilisateur.
    pub recovery: Mutex<Option<Recovery>>,
    /// Absence pendant une activité, en attente d'une décision.
    pub away: Mutex<Option<PendingAway>>,
    /// Rappels déjà envoyés pour le créneau en cours : (créneau, nombre).
    pub reminders: Mutex<Option<(i64, u32)>>,
    /// Jour de la dernière sauvegarde automatique tentée.
    pub last_backup_day: Mutex<Option<NaiveDate>>,
    /// Identifiant du raccourci (attribué par le plugin) → action.
    pub shortcut_actions: Mutex<HashMap<u32, ShortcutAction>>,
    pub shortcut_statuses: Mutex<Vec<ShortcutStatus>>,
    /// Modifications manuelles annulables, la plus récente à la fin.
    undo_stack: Mutex<Vec<UndoItem>>,
    /// Dernier fichier exporté, que l'interface peut faire ouvrir.
    pub last_export: Mutex<Option<PathBuf>>,
}

/// Modification manuelle annulable.
pub struct UndoItem {
    /// Description affichée après l'annulation (« Créneau supprimé »…).
    pub label: &'static str,
    pub undo: Undo,
}

/// Nombre de modifications que l'on peut annuler successivement.
const UNDO_DEPTH: usize = 50;

impl AppState {
    pub fn new(store: Store) -> Self {
        Self {
            store: Mutex::new(store),
            recovery: Mutex::new(None),
            away: Mutex::new(None),
            reminders: Mutex::new(None),
            last_backup_day: Mutex::new(None),
            shortcut_actions: Mutex::new(HashMap::new()),
            shortcut_statuses: Mutex::new(Vec::new()),
            undo_stack: Mutex::new(Vec::new()),
            last_export: Mutex::new(None),
        }
    }

    /// Accès exclusif à la base. Un verrou « empoisonné » (panique pendant
    /// qu'il était tenu) est récupéré : chaque opération est transactionnelle,
    /// la base reste donc cohérente.
    pub fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn push_undo(&self, item: UndoItem) {
        let mut stack = lock(&self.undo_stack);
        stack.push(item);
        let excess = stack.len().saturating_sub(UNDO_DEPTH);
        stack.drain(..excess);
    }

    pub fn pop_undo(&self) -> Option<UndoItem> {
        lock(&self.undo_stack).pop()
    }

    /// Oublie les modifications annulables : à appeler quand le suivi change
    /// autrement (démarrage, arrêt), car les annuler n'aurait plus de sens.
    pub fn clear_undo(&self) {
        lock(&self.undo_stack).clear();
    }
}

/// Verrouille un `Mutex` en ignorant l'empoisonnement (voir [`AppState::store`]).
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
