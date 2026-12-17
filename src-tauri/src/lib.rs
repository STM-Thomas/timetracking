//! Application de bureau : branche le cœur métier sur Tauri (fenêtres,
//! commandes appelées par l'interface, et plus tard raccourcis globaux,
//! icône de notification et démarrage automatique).

use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct AppInfo {
    version: String,
}

/// Informations générales sur l'application (affichées dans l'interface).
#[tauri::command]
fn app_info(app: tauri::AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
    }
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("échec du démarrage de TimeTracking");
}
