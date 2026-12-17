//! Commandes appelées par l'interface (`invoke`).
//!
//! Les erreurs sont renvoyées sous forme de message lisible, affiché tel quel.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use timetracking_core::{Activity, EntryWithActivity, Recovery};

use crate::state::{AppState, ShortcutStatus, lock};
use crate::{tracking, windows};

type CmdResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

const SEARCH_LIMIT: usize = 20;
const RECENT_LIMIT: usize = 10;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    data_dir: String,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: app
            .path()
            .app_data_dir()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
    }
}

// ------------------------------------------------------------------- suivi

#[tauri::command]
pub fn get_current(state: State<'_, AppState>) -> CmdResult<Option<EntryWithActivity>> {
    state.store().current().map_err(err)
}

#[tauri::command]
pub fn start_activity(app: AppHandle, activity_id: i64) -> CmdResult<EntryWithActivity> {
    tracking::start(&app, activity_id).map_err(err)
}

#[tauri::command]
pub fn start_activity_by_name(
    app: AppHandle,
    name: String,
    description: Option<String>,
) -> CmdResult<EntryWithActivity> {
    tracking::start_by_name(&app, &name, description.as_deref()).map_err(err)
}

#[tauri::command]
pub fn stop_activity(app: AppHandle) -> CmdResult<Option<EntryWithActivity>> {
    tracking::stop(&app).map_err(err)
}

#[tauri::command]
pub fn resume_last_activity(app: AppHandle) -> CmdResult<EntryWithActivity> {
    tracking::resume_last(&app).map_err(err)
}

#[tauri::command]
pub fn set_entry_note(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: i64,
    note: Option<String>,
) -> CmdResult<EntryWithActivity> {
    let entry = state
        .store()
        .set_entry_note(entry_id, note.as_deref())
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(entry)
}

#[tauri::command]
pub fn entries_between(
    state: State<'_, AppState>,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
) -> CmdResult<Vec<EntryWithActivity>> {
    state.store().entries_between(from, to).map_err(err)
}

// -------------------------------------------------------------- activités

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherSuggestions {
    favorites: Vec<Activity>,
    /// Activités récentes qui ne sont pas déjà dans les favoris.
    recent: Vec<Activity>,
}

#[tauri::command]
pub fn launcher_suggestions(state: State<'_, AppState>) -> CmdResult<LauncherSuggestions> {
    let store = state.store();
    let favorites = store.favorites().map_err(err)?;
    let recent = store
        .recent_activities(RECENT_LIMIT + favorites.len())
        .map_err(err)?
        .into_iter()
        .filter(|a| !a.is_favorite())
        .take(RECENT_LIMIT)
        .collect();
    Ok(LauncherSuggestions { favorites, recent })
}

#[tauri::command]
pub fn search_activities(state: State<'_, AppState>, query: String) -> CmdResult<Vec<Activity>> {
    state
        .store()
        .search_activities(&query, SEARCH_LIMIT)
        .map_err(err)
}

#[tauri::command]
pub fn set_favorite(
    app: AppHandle,
    state: State<'_, AppState>,
    activity_id: i64,
    favorite: bool,
) -> CmdResult<Activity> {
    let activity = state
        .store()
        .set_favorite(activity_id, favorite)
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(activity)
}

// ---------------------------------------------------------------- reprise

/// Activité restée en cours pendant que l'application ne tournait pas.
#[tauri::command]
pub fn get_recovery(state: State<'_, AppState>) -> CmdResult<Option<Recovery>> {
    let mut pending = lock(&state.recovery);
    // Obsolète si l'activité a été arrêtée ou changée entre-temps.
    let current_id = state.store().current().map_err(err)?.map(|r| r.entry.id);
    if pending.as_ref().map(|r| r.running.entry.id) != current_id {
        *pending = None;
    }
    Ok(pending.clone())
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum RecoveryChoice {
    /// Arrêter l'activité à l'heure indiquée.
    StopAt { at: DateTime<Utc> },
    /// Considérer que l'activité a continué pendant l'absence.
    KeepRunning,
}

#[tauri::command]
pub fn resolve_recovery(
    app: AppHandle,
    state: State<'_, AppState>,
    choice: RecoveryChoice,
) -> CmdResult<()> {
    if let RecoveryChoice::StopAt { at } = choice {
        state.store().stop_at(at).map_err(err)?;
        tracking::notify_changed(&app);
    }
    *lock(&state.recovery) = None;
    Ok(())
}

// -------------------------------------------------------------- réglages

#[tauri::command]
pub fn get_shortcuts(state: State<'_, AppState>) -> Vec<ShortcutStatus> {
    lock(&state.shortcut_statuses).clone()
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> CmdResult<bool> {
    app.autolaunch().is_enabled().map_err(err)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> CmdResult<bool> {
    let launcher = app.autolaunch();
    if enabled {
        launcher.enable().map_err(err)?;
    } else {
        launcher.disable().map_err(err)?;
    }
    launcher.is_enabled().map_err(err)
}

// --------------------------------------------------------------- fenêtres

#[tauri::command]
pub fn open_launcher(app: AppHandle) {
    windows::show_launcher(&app);
}

#[tauri::command]
pub fn hide_launcher(app: AppHandle) {
    windows::hide_launcher(&app);
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    windows::show_main(&app);
}
