//! Thème des fenêtres (barre de titre comprise) : celui de Windows, ou
//! clair ou sombre au choix. L'interface applique aussi ses couleurs.

use tauri::{AppHandle, Manager};
use timetracking_core::options::Theme;

pub fn apply(app: &AppHandle, theme: Theme) {
    let theme = match theme {
        Theme::System => None,
        Theme::Light => Some(tauri::Theme::Light),
        Theme::Dark => Some(tauri::Theme::Dark),
    };
    for window in app.webview_windows().values() {
        if let Err(e) = window.set_theme(theme) {
            log::warn!("thème de la fenêtre « {} » : {e}", window.label());
        }
    }
}
