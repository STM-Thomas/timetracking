//! Actions de suivi partagées par les commandes, les raccourcis globaux et
//! le menu de l'icône de notification. Après chaque changement, les fenêtres
//! sont prévenues et l'icône est mise à jour.

use chrono::Utc;
use tauri::{AppHandle, Emitter, Manager};
use timetracking_core::shortcuts::ShortcutAction;
use timetracking_core::{EntryWithActivity, Result};

use crate::state::AppState;
use crate::{notify, tray, windows};

/// Événement envoyé aux fenêtres quand l'activité en cours ou l'historique change.
pub const CHANGED_EVENT: &str = "tracking-changed";

pub fn notify_changed(app: &AppHandle) {
    let _ = app.emit(CHANGED_EVENT, ());
    tray::refresh(app);
}

fn with_change<T>(
    app: &AppHandle,
    action: impl FnOnce(&mut timetracking_core::Store) -> Result<T>,
) -> Result<T> {
    let state = app.state::<AppState>();
    let (result, before, after) = {
        let mut store = state.store();
        let before = store.current().ok().flatten();
        let result = action(&mut store);
        (result, before, store.current().ok().flatten())
    };
    if result.is_ok() {
        state.clear_undo();
        notify_changed(app);
        notify::after_switch(app, before.as_ref(), after.as_ref());
    }
    result
}

pub fn start(app: &AppHandle, activity_id: i64) -> Result<EntryWithActivity> {
    with_change(app, |s| s.start(activity_id, Utc::now()))
}

pub fn start_by_name(
    app: &AppHandle,
    name: &str,
    description: Option<&str>,
) -> Result<EntryWithActivity> {
    with_change(app, |s| s.start_by_name(name, description, Utc::now()))
}

pub fn start_favorite(app: &AppHandle, position: usize) -> Result<EntryWithActivity> {
    with_change(app, |s| s.start_favorite(position, Utc::now()))
}

pub fn resume_last(app: &AppHandle) -> Result<EntryWithActivity> {
    with_change(app, |s| s.resume_last(Utc::now()))
}

pub fn stop(app: &AppHandle) -> Result<Option<EntryWithActivity>> {
    with_change(app, |s| s.stop(Utc::now()))
}

/// Exécute l'action associée à un raccourci global.
pub fn run_shortcut(app: &AppHandle, action: ShortcutAction) {
    let result = match action {
        ShortcutAction::OpenLauncher => {
            windows::toggle_launcher(app);
            Ok(())
        }
        ShortcutAction::ShowMain => {
            windows::show_main(app);
            Ok(())
        }
        ShortcutAction::Stop => stop(app).map(drop),
        ShortcutAction::ResumeLast => resume_last(app).map(drop),
        ShortcutAction::StartFavorite(n) => start_favorite(app, n.into()).map(drop),
    };
    if let Err(e) = result {
        log::warn!("raccourci « {} » : {e}", action.label());
    }
}
