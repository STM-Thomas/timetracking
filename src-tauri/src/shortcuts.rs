//! Enregistrement des raccourcis clavier globaux auprès du système.

use std::collections::HashMap;
use std::str::FromStr;

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
use timetracking_core::shortcuts::ShortcutAction;

use crate::state::{AppState, ShortcutStatus, lock};
use crate::tracking;

/// Appelé par le plugin pour chaque raccourci enregistré.
pub fn handle(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state != ShortcutState::Pressed {
        return;
    }
    let action = lock(&app.state::<AppState>().shortcut_actions)
        .get(&shortcut.id())
        .copied();
    if let Some(action) = action {
        tracking::run_shortcut(app, action);
    }
}

/// (Ré)enregistre tous les raccourcis configurés. Un raccourci refusé (déjà
/// pris par une autre application, combinaison invalide) n'empêche pas les
/// autres de fonctionner : l'erreur est conservée pour être affichée.
pub fn register_all(app: &AppHandle) {
    let state = app.state::<AppState>();
    let global = app.global_shortcut();
    if let Err(e) = global.unregister_all() {
        log::warn!("désenregistrement des raccourcis : {e}");
    }

    let bindings = match state.store().shortcut_bindings() {
        Ok(b) => b,
        Err(e) => {
            log::error!("lecture des raccourcis : {e}");
            return;
        }
    };

    // Construites à part puis remplacées d'un coup : aucun verrou n'est tenu
    // pendant les appels au système.
    let mut actions = HashMap::new();
    let mut statuses = Vec::with_capacity(bindings.len());

    for binding in bindings {
        let error = match (
            &binding.accelerator,
            ShortcutAction::from_id(&binding.action),
        ) {
            (None, _) | (_, None) => None,
            (Some(accelerator), Some(action)) => match Shortcut::from_str(accelerator) {
                Err(e) => Some(format!("combinaison invalide : {e}")),
                Ok(shortcut) => match global.register(shortcut) {
                    Ok(()) => {
                        actions.insert(shortcut.id(), action);
                        None
                    }
                    Err(e) => Some(format!(
                        "indisponible (sans doute déjà utilisé par une autre application) : {e}"
                    )),
                },
            },
        };
        if let Some(e) = &error {
            log::warn!(
                "raccourci {:?} pour « {} » : {e}",
                binding.accelerator,
                binding.label
            );
        }
        statuses.push(ShortcutStatus {
            action: binding.action,
            label: binding.label,
            accelerator: binding.accelerator,
            error,
        });
    }
    *lock(&state.shortcut_actions) = actions;
    *lock(&state.shortcut_statuses) = statuses;
}

#[cfg(test)]
mod tests {
    use super::*;
    use timetracking_core::shortcuts::{ShortcutOverrides, bindings};

    #[test]
    fn les_raccourcis_par_defaut_sont_reconnus() {
        for b in bindings(&ShortcutOverrides::new()) {
            let acc = b.accelerator.unwrap();
            assert!(Shortcut::from_str(&acc).is_ok(), "{acc} non reconnu");
        }
    }
}
