//! Application de bureau : branche le cœur métier sur Tauri (fenêtres,
//! icône de notification, raccourcis globaux, démarrage avec Windows).

mod backups;
mod commands;
mod export;
mod heartbeat;
mod jira;
mod notify;
mod presence;
mod shortcuts;
mod state;
mod theme;
mod tracking;
mod tray;
mod windows;

use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_log::{Target, TargetKind};
use timetracking_core::Store;

use crate::state::AppState;

/// Argument ajouté au lancement automatique avec Windows : l'application
/// démarre alors discrètement, dans la zone de notification.
const MINIMIZED_ARG: &str = "--minimized";

const AUTOSTART_INITIALIZED: &str = "autostart_initialized";

fn open_store(app: &AppHandle) -> Result<Store, Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(backups::DB_FILE);
    log::info!("base de données : {}", path.display());
    Ok(Store::open(path)?)
}

/// Au tout premier lancement de la version installée, active le démarrage
/// avec Windows (désactivable ensuite dans les réglages).
fn init_autostart(app: &AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let state = app.state::<AppState>();
    let store = state.store();
    if store
        .setting(AUTOSTART_INITIALIZED)
        .ok()
        .flatten()
        .is_some()
    {
        return;
    }
    match app.autolaunch().enable() {
        Ok(()) => log::info!("démarrage avec Windows activé"),
        Err(e) => log::warn!("activation du démarrage avec Windows : {e}"),
    }
    let _ = store.set_setting(AUTOSTART_INITIALIZED, "1");
}

pub fn run() {
    tauri::Builder::default()
        // En premier : un second lancement ramène simplement la fenêtre existante.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::show_main(app);
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::Stdout),
                    Target::new(TargetKind::LogDir { file_name: None }),
                ])
                .level(log::LevelFilter::Info)
                .max_file_size(1_000_000)
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![MINIMIZED_ARG]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(shortcuts::handle)
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            app.manage(AppState::new(open_store(&handle)?));

            init_autostart(&handle);
            let options = handle
                .state::<AppState>()
                .store()
                .options()
                .unwrap_or_default();
            theme::apply(&handle, options.theme);
            tray::create(&handle)?;
            shortcuts::register_all(&handle);

            if !std::env::args().any(|a| a == MINIMIZED_ARG) {
                windows::show_main(&handle);
            }
            heartbeat::start(handle.clone());
            presence::start(handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Fermer une fenêtre la masque : l'application reste active dans la
            // zone de notification (« Quitter » est dans le menu de l'icône).
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::get_current,
            commands::start_activity,
            commands::start_activity_by_name,
            commands::stop_activity,
            commands::resume_last_activity,
            commands::set_entry_note,
            commands::entries_between,
            commands::create_entry,
            commands::update_entry,
            commands::delete_entry,
            commands::split_entry,
            commands::set_entry_ticket,
            commands::set_activity_ticket,
            jira::get_jira_account,
            jira::set_jira_account,
            jira::clear_jira_token,
            jira::test_jira,
            jira::open_api_token_page,
            jira::worklog_rows,
            jira::send_worklogs,
            commands::undo_edit,
            commands::ensure_activity,
            export::export_table,
            export::open_last_export,
            commands::launcher_suggestions,
            commands::search_activities,
            commands::set_favorite,
            commands::get_recovery,
            commands::resolve_recovery,
            commands::get_away,
            commands::resolve_away,
            commands::set_options,
            backups::list_backups,
            backups::backup_now,
            backups::restore_backup,
            backups::open_folder,
            commands::get_shortcuts,
            commands::set_shortcut,
            commands::reset_shortcuts,
            commands::suspend_shortcuts,
            commands::resume_shortcuts,
            commands::get_preferences,
            commands::set_jira_base_url,
            commands::set_app_keys,
            commands::catalog,
            commands::update_activity,
            commands::set_archived,
            commands::delete_activity,
            commands::merge_activities,
            commands::reorder_favorites,
            commands::open_jira,
            commands::get_autostart,
            commands::set_autostart,
            commands::open_launcher,
            commands::hide_launcher,
            commands::show_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("échec du démarrage de TimeTracking");
}
