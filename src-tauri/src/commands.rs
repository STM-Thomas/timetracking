//! Commandes appelées par l'interface (`invoke`).
//!
//! Les erreurs sont renvoyées sous forme de message lisible, affiché tel quel.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use timetracking_core::options::Options;
use timetracking_core::shortcuts::normalize;
use timetracking_core::{
    Activity, ActivityPatch, AppKeys, CatalogItem, Edited, EntryDraft, EntryWithActivity, Error,
    Recovery, Store,
};

use crate::presence::{self, PendingAway};
use crate::state::{AppState, ShortcutStatus, UndoItem, lock};
use crate::{shortcuts, theme, tracking, windows};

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
    log_dir: String,
    tauri_version: String,
    webview_version: Option<String>,
    /// La détection des absences fonctionne-t-elle sur ce système ?
    presence_supported: bool,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    let path = |p: tauri::Result<std::path::PathBuf>| {
        p.map(|p| p.display().to_string()).unwrap_or_default()
    };
    AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: path(app.path().app_data_dir()),
        log_dir: path(app.path().app_log_dir()),
        tauri_version: tauri::VERSION.to_string(),
        webview_version: tauri::webview_version().ok(),
        presence_supported: presence::supported(),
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

// ------------------------------------------------- modification des créneaux

/// Résultat d'une modification de créneau.
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum EditOutcome {
    Applied {
        entry: Box<EntryWithActivity>,
    },
    /// Refusée car elle chevaucherait ces créneaux ; elle peut être refaite
    /// en demandant d'ajuster les voisins.
    Conflict {
        conflicts: Vec<EntryWithActivity>,
    },
}

/// Applique une modification, la rend annulable et prévient les fenêtres.
fn edit<T>(
    app: &AppHandle,
    state: &AppState,
    label: &'static str,
    action: impl FnOnce(&mut Store) -> timetracking_core::Result<Edited<T>>,
) -> timetracking_core::Result<T> {
    let Edited { value, undo } = action(&mut state.store())?;
    state.push_undo(UndoItem { label, undo });
    tracking::notify_changed(app);
    Ok(value)
}

fn outcome(result: timetracking_core::Result<EntryWithActivity>) -> CmdResult<EditOutcome> {
    match result {
        Ok(entry) => Ok(EditOutcome::Applied {
            entry: Box::new(entry),
        }),
        Err(Error::Overlap(conflicts)) => Ok(EditOutcome::Conflict { conflicts }),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
pub fn create_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    draft: EntryDraft,
    adjust: bool,
) -> CmdResult<EditOutcome> {
    outcome(edit(&app, &state, "Créneau ajouté", |s| {
        s.create_entry(&draft, adjust, Utc::now())
    }))
}

#[tauri::command]
pub fn update_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: i64,
    draft: EntryDraft,
    adjust: bool,
) -> CmdResult<EditOutcome> {
    outcome(edit(&app, &state, "Créneau modifié", |s| {
        s.update_entry(entry_id, &draft, adjust, Utc::now())
    }))
}

#[tauri::command]
pub fn delete_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: i64,
) -> CmdResult<EntryWithActivity> {
    edit(&app, &state, "Créneau supprimé", |s| {
        s.delete_entry(entry_id)
    })
    .map_err(err)
}

#[tauri::command]
pub fn split_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: i64,
    at: DateTime<Utc>,
) -> CmdResult<EntryWithActivity> {
    edit(&app, &state, "Créneau scindé", |s| {
        s.split_entry(entry_id, at, Utc::now())
    })
    .map_err(err)
}

/// Associe un ticket JIRA à ce seul créneau (`None` : celui de l'activité).
#[tauri::command]
pub fn set_entry_ticket(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: i64,
    ticket: Option<String>,
) -> CmdResult<EntryWithActivity> {
    edit(&app, &state, "Ticket du créneau modifié", |s| {
        s.set_entry_ticket(entry_id, ticket.as_deref())
    })
    .map_err(err)
}

/// Associe un ticket JIRA à toute une activité (`None` : celui de son nom).
#[tauri::command]
pub fn set_activity_ticket(
    app: AppHandle,
    state: State<'_, AppState>,
    activity_id: i64,
    ticket: Option<String>,
) -> CmdResult<Activity> {
    let activity = state
        .store()
        .set_activity_ticket(activity_id, ticket.as_deref())
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(activity)
}

/// Annule la dernière modification. Renvoie sa description, ou `None` s'il
/// n'y a rien à annuler.
#[tauri::command]
pub fn undo_edit(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<String>> {
    let Some(item) = state.pop_undo() else {
        return Ok(None);
    };
    state.store().undo(&item.undo).map_err(err)?;
    tracking::notify_changed(&app);
    Ok(Some(item.label.into()))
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

/// Activité portant ce nom, créée si elle n'existe pas encore.
#[tauri::command]
pub fn ensure_activity(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> CmdResult<Activity> {
    let activity = state
        .store()
        .find_or_create_activity(&name, None, Utc::now())
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(activity)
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

// -------------------------------------------------------------- catalogue

#[tauri::command]
pub fn catalog(state: State<'_, AppState>) -> CmdResult<Vec<CatalogItem>> {
    state.store().catalog(Utc::now()).map_err(err)
}

#[tauri::command]
pub fn update_activity(
    app: AppHandle,
    state: State<'_, AppState>,
    activity_id: i64,
    patch: ActivityPatch,
) -> CmdResult<Activity> {
    let activity = state
        .store()
        .update_activity(activity_id, &patch)
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(activity)
}

#[tauri::command]
pub fn set_archived(
    app: AppHandle,
    state: State<'_, AppState>,
    activity_id: i64,
    archived: bool,
) -> CmdResult<Activity> {
    let activity = state
        .store()
        .set_archived(activity_id, archived)
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(activity)
}

#[tauri::command]
pub fn delete_activity(
    app: AppHandle,
    state: State<'_, AppState>,
    activity_id: i64,
) -> CmdResult<()> {
    state.store().delete_activity(activity_id).map_err(err)?;
    tracking::notify_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn merge_activities(
    app: AppHandle,
    state: State<'_, AppState>,
    target_id: i64,
    source_ids: Vec<i64>,
) -> CmdResult<Activity> {
    let activity = state
        .store()
        .merge_activities(target_id, &source_ids)
        .map_err(err)?;
    // Les modifications annulables désignent peut-être les activités supprimées.
    state.clear_undo();
    tracking::notify_changed(&app);
    Ok(activity)
}

#[tauri::command]
pub fn reorder_favorites(
    app: AppHandle,
    state: State<'_, AppState>,
    activity_ids: Vec<i64>,
) -> CmdResult<Vec<Activity>> {
    let favorites = state
        .store()
        .reorder_favorites(&activity_ids)
        .map_err(err)?;
    tracking::notify_changed(&app);
    Ok(favorites)
}

/// Ouvre le ticket JIRA dans le navigateur par défaut. L'adresse est
/// construite ici, à partir du réglage et d'une référence vérifiée.
#[tauri::command]
pub fn open_jira(app: AppHandle, state: State<'_, AppState>, key: String) -> CmdResult<()> {
    let url = state.store().jira_url(&key).map_err(err)?;
    app.opener().open_url(&url, None::<&str>).map_err(err)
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
        state.clear_undo();
        tracking::notify_changed(&app);
    }
    *lock(&state.recovery) = None;
    Ok(())
}

// ---------------------------------------------------------------- absences

/// Absence à traiter, si l'activité concernée est toujours en cours.
#[tauri::command]
pub fn get_away(state: State<'_, AppState>) -> CmdResult<Option<PendingAway>> {
    let mut pending = lock(&state.away);
    let current_id = state.store().current().map_err(err)?.map(|r| r.entry.id);
    if pending.as_ref().map(|a| a.running.entry.id) != current_id {
        *pending = None;
    }
    Ok(pending.clone())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AwayChoice {
    /// Retirer l'absence : l'activité s'arrête au départ et reprend au retour.
    Remove,
    /// Arrêter l'activité au départ.
    Stop,
    /// Garder ce temps (absence liée au travail : réunion, pause café…).
    Keep,
}

#[tauri::command]
pub fn resolve_away(
    app: AppHandle,
    state: State<'_, AppState>,
    choice: AwayChoice,
) -> CmdResult<()> {
    let Some(away) = lock(&state.away).take() else {
        return Ok(());
    };
    let id = away.running.entry.id;
    match choice {
        AwayChoice::Remove => {
            let edited = state
                .store()
                .remove_away(id, away.from, away.to, Utc::now())
                .map_err(err)?;
            state.push_undo(UndoItem {
                label: "Absence retirée",
                undo: edited.undo,
            });
        }
        AwayChoice::Stop => {
            state.store().stop_at(away.from).map_err(err)?;
            state.clear_undo();
        }
        AwayChoice::Keep => return Ok(()),
    }
    tracking::notify_changed(&app);
    Ok(())
}

// -------------------------------------------------------------- réglages

/// Événement envoyé aux fenêtres quand les préférences changent.
pub const PREFERENCES_EVENT: &str = "preferences-changed";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    jira_base_url: Option<String>,
    app_keys: AppKeys,
    options: Options,
}

fn preferences(store: &Store) -> CmdResult<Preferences> {
    Ok(Preferences {
        jira_base_url: store.jira_base_url().map_err(err)?,
        app_keys: store.app_keys().map_err(err)?,
        options: store.options().map_err(err)?,
    })
}

fn preferences_changed(app: &AppHandle, store: &Store) -> CmdResult<Preferences> {
    let prefs = preferences(store)?;
    let _ = app.emit(PREFERENCES_EVENT, ());
    Ok(prefs)
}

#[tauri::command]
pub fn get_preferences(state: State<'_, AppState>) -> CmdResult<Preferences> {
    preferences(&state.store())
}

#[tauri::command]
pub fn set_jira_base_url(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> CmdResult<Preferences> {
    let store = state.store();
    store.set_jira_base_url(&url).map_err(err)?;
    preferences_changed(&app, &store)
}

#[tauri::command]
pub fn set_app_keys(
    app: AppHandle,
    state: State<'_, AppState>,
    keys: AppKeys,
) -> CmdResult<Preferences> {
    let store = state.store();
    store.set_app_keys(&keys).map_err(err)?;
    preferences_changed(&app, &store)
}

#[tauri::command]
pub fn set_options(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Options,
) -> CmdResult<Preferences> {
    let prefs = {
        let store = state.store();
        store.set_options(&options).map_err(err)?;
        preferences_changed(&app, &store)?
    };
    theme::apply(&app, options.theme);
    Ok(prefs)
}

#[tauri::command]
pub fn get_shortcuts(state: State<'_, AppState>) -> Vec<ShortcutStatus> {
    lock(&state.shortcut_statuses).clone()
}

/// Attribue une combinaison à un raccourci global (`None` le désactive).
/// Si Windows la refuse (déjà prise par une autre application), l'ancienne
/// combinaison est rétablie et l'erreur renvoyée, pour en choisir une autre.
/// Rétablit dans tous les cas les raccourcis suspendus pendant la saisie.
#[tauri::command]
pub fn set_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    action: String,
    accelerator: Option<String>,
) -> CmdResult<Vec<ShortcutStatus>> {
    let result = apply_shortcut(&app, &state, &action, accelerator.as_deref());
    if result.is_err() {
        shortcuts::register_all(&app);
    }
    result
}

fn apply_shortcut(
    app: &AppHandle,
    state: &AppState,
    action: &str,
    accelerator: Option<&str>,
) -> CmdResult<Vec<ShortcutStatus>> {
    if let Some(accelerator) = accelerator {
        shortcuts::parse(&normalize(accelerator).map_err(err)?)?;
    }
    let previous = {
        let store = state.store();
        let previous = store.shortcut_overrides().map_err(err)?;
        store.set_shortcut(action, accelerator).map_err(err)?;
        previous
    };
    shortcuts::register_all(app);
    let statuses = lock(&state.shortcut_statuses).clone();
    let refused = statuses
        .iter()
        .find(|s| s.action == action)
        .and_then(|s| Some((s.accelerator.clone()?, s.error.clone()?)));
    if let Some((accelerator, error)) = refused {
        state
            .store()
            .set_shortcut_overrides(&previous)
            .map_err(err)?;
        shortcuts::register_all(app);
        return Err(format!(
            "{accelerator} n'a pas pu être enregistré : {error}. Choisissez une autre combinaison."
        ));
    }
    Ok(statuses)
}

/// Rétablit toutes les combinaisons par défaut.
#[tauri::command]
pub fn reset_shortcuts(
    app: AppHandle,
    state: State<'_, AppState>,
) -> CmdResult<Vec<ShortcutStatus>> {
    state
        .store()
        .set_shortcut_overrides(&Default::default())
        .map_err(err)?;
    shortcuts::register_all(&app);
    Ok(lock(&state.shortcut_statuses).clone())
}

/// Suspend les raccourcis globaux pendant la saisie d'une combinaison.
#[tauri::command]
pub fn suspend_shortcuts(app: AppHandle) {
    shortcuts::suspend(&app);
}

/// Rétablit les raccourcis globaux (saisie annulée).
#[tauri::command]
pub fn resume_shortcuts(app: AppHandle) -> Vec<ShortcutStatus> {
    shortcuts::register_all(&app);
    lock(&app.state::<AppState>().shortcut_statuses).clone()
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
