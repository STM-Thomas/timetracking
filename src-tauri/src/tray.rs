//! Icône dans la zone de notification : infobulle avec l'activité en cours
//! et menu d'accès rapide (arrêter, favoris, activités récentes…).

use chrono::{Duration, Local, Utc};
use tauri::menu::{Menu, MenuBuilder, MenuEvent, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use timetracking_core::{Activity, EntryWithActivity};

use crate::state::AppState;
use crate::{tracking, windows};

const TRAY_ID: &str = "main";
const RECENT_IN_MENU: usize = 8;

/// Durée lisible : `45 min`, `1 h 05`.
pub fn format_duration(d: Duration) -> String {
    let minutes = d.num_minutes().max(0);
    if minutes < 60 {
        format!("{minutes} min")
    } else {
        format!("{} h {:02}", minutes / 60, minutes % 60)
    }
}

/// Coupe un texte trop long, en ajoutant « … ».
fn truncate(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        let mut s: String = text.chars().take(max.saturating_sub(1)).collect();
        s.push('…');
        s
    }
}

/// Dans un menu Windows, `&` souligne la lettre suivante : il faut le doubler.
fn menu_label(text: &str) -> String {
    truncate(text, 60).replace('&', "&&")
}

fn running_summary(running: &EntryWithActivity) -> String {
    let started = running.entry.started_at;
    format!(
        "{} — {} (depuis {})",
        running.activity.name,
        format_duration(Utc::now() - started),
        started.with_timezone(&Local).format("%H:%M")
    )
}

fn tooltip(running: Option<&EntryWithActivity>) -> String {
    match running {
        // Windows limite l'infobulle à 127 caractères.
        Some(r) => truncate(&format!("TimeTracking\n{}", running_summary(r)), 127),
        None => "TimeTracking — aucune activité en cours".into(),
    }
}

struct MenuData {
    running: Option<EntryWithActivity>,
    favorites: Vec<Activity>,
    recent: Vec<Activity>,
}

fn load(app: &AppHandle) -> MenuData {
    let state = app.state::<AppState>();
    let store = state.store();
    let favorites = store.favorites().unwrap_or_default();
    let recent = store
        .recent_activities(RECENT_IN_MENU + favorites.len())
        .unwrap_or_default()
        .into_iter()
        .filter(|a| !a.is_favorite())
        .take(RECENT_IN_MENU)
        .collect();
    MenuData {
        running: store.current().ok().flatten(),
        favorites,
        recent,
    }
}

fn build_menu(app: &AppHandle, data: &MenuData) -> tauri::Result<Menu<tauri::Wry>> {
    let status = match &data.running {
        Some(r) => format!("▶ {}", running_summary(r)),
        None => "Aucune activité en cours".into(),
    };
    let mut menu = MenuBuilder::new(app)
        .item(
            &MenuItemBuilder::with_id("status", menu_label(&status))
                .enabled(false)
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("stop", "Arrêter")
                .enabled(data.running.is_some())
                .build(app)?,
        )
        .separator()
        .text("launcher", "Démarrer une activité…");

    if !data.favorites.is_empty() {
        let mut sub = SubmenuBuilder::new(app, "Favoris");
        for (i, a) in data.favorites.iter().enumerate() {
            sub = sub.text(
                format!("start:{}", a.id),
                format!("{}. {}", i + 1, menu_label(&a.name)),
            );
        }
        menu = menu.item(&sub.build()?);
    }
    if !data.recent.is_empty() {
        let mut sub = SubmenuBuilder::new(app, "Récentes");
        for a in &data.recent {
            sub = sub.text(format!("start:{}", a.id), menu_label(&a.name));
        }
        menu = menu.item(&sub.build()?);
    }

    menu.separator()
        .text("show", "Ouvrir TimeTracking")
        .text("quit", "Quitter")
        .build()
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    let result = match id {
        "stop" => tracking::stop(app).map(drop),
        "launcher" => {
            windows::show_launcher(app);
            Ok(())
        }
        "show" => {
            windows::show_main(app);
            Ok(())
        }
        "quit" => {
            // L'activité en cours n'est pas arrêtée : elle sera proposée à la
            // reprise au prochain lancement.
            app.exit(0);
            Ok(())
        }
        _ => match id.strip_prefix("start:").and_then(|s| s.parse().ok()) {
            Some(activity_id) => tracking::start(app, activity_id).map(drop),
            None => Ok(()),
        },
    };
    if let Err(e) = result {
        log::warn!("menu « {id} » : {e}");
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let data = load(app);
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(tooltip(data.running.as_ref()))
        .menu(&build_menu(app, &data)?)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                windows::show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Met à jour l'infobulle et le menu (après un changement, et chaque minute
/// pour la durée écoulée).
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let data = load(app);
    let _ = tray.set_tooltip(Some(tooltip(data.running.as_ref())));
    match build_menu(app, &data) {
        Ok(menu) => {
            let _ = tray.set_menu(Some(menu));
        }
        Err(e) => log::warn!("menu de l'icône : {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durees_lisibles() {
        assert_eq!(format_duration(Duration::seconds(59)), "0 min");
        assert_eq!(format_duration(Duration::minutes(45)), "45 min");
        assert_eq!(format_duration(Duration::minutes(65)), "1 h 05");
        assert_eq!(format_duration(Duration::minutes(-3)), "0 min");
    }

    #[test]
    fn libelles_de_menu() {
        assert_eq!(menu_label("R&D"), "R&&D");
        let long = "x".repeat(80);
        assert_eq!(menu_label(&long).chars().count(), 60);
        assert!(menu_label(&long).ends_with('…'));
    }
}
