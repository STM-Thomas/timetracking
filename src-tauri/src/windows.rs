//! Affichage des fenêtres principale et du lanceur.

use tauri::{AppHandle, Emitter, Manager};

pub const MAIN: &str = "main";
pub const LAUNCHER: &str = "launcher";

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn show_launcher(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LAUNCHER) {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        // L'interface vide le champ de recherche et y place le curseur.
        let _ = app.emit_to(LAUNCHER, "launcher-opened", ());
    }
}

pub fn hide_launcher(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LAUNCHER) {
        let _ = w.hide();
    }
}

/// Raccourci du lanceur : l'ouvre, ou le ferme s'il est déjà au premier plan.
pub fn toggle_launcher(app: &AppHandle) {
    let focused = app
        .get_webview_window(LAUNCHER)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false));
    if focused {
        hide_launcher(app);
    } else {
        show_launcher(app);
    }
}
