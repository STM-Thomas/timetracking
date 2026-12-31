//! Notifications Windows : changement d'activité et rappel d'une activité
//! en cours depuis longtemps. Toutes deux sont facultatives (Réglages).

use chrono::{DateTime, Local, Utc};
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;
use timetracking_core::EntryWithActivity;
use timetracking_core::presence::reminder_due;

use crate::state::{AppState, lock};
use crate::tray::format_duration;
use crate::windows;

pub fn send(app: &AppHandle, title: &str, body: &str) {
    log::info!("notification : {title} — {body}");
    if let Err(e) = app.notification().builder().title(title).body(body).show() {
        log::warn!("notification : {e}");
    }
}

fn local_time(at: DateTime<Utc>) -> String {
    at.with_timezone(&Local).format("%H:%M").to_string()
}

/// Titre et texte de la notification d'un changement d'activité.
pub fn switch_message(
    before: Option<&EntryWithActivity>,
    after: Option<&EntryWithActivity>,
    now: DateTime<Utc>,
) -> Option<(String, String)> {
    let elapsed = |e: &EntryWithActivity| format_duration(now - e.entry.started_at);
    match (before, after) {
        (_, Some(a)) if before.is_some_and(|b| b.entry.id == a.entry.id) => None,
        (Some(b), Some(a)) => Some((
            format!("▶ {}", a.activity.name),
            format!("« {} » arrêtée après {}", b.activity.name, elapsed(b)),
        )),
        (None, Some(a)) => Some((
            format!("▶ {}", a.activity.name),
            format!("Démarrée à {}", local_time(a.entry.started_at)),
        )),
        (Some(b), None) => Some((
            format!("■ {} arrêtée", b.activity.name),
            format!("Durée : {}", elapsed(b)),
        )),
        (None, None) => None,
    }
}

/// Après un changement d'activité, prévient l'utilisateur s'il l'a demandé
/// et que la fenêtre principale n'est pas au premier plan (il voit alors
/// déjà le changement).
pub fn after_switch(
    app: &AppHandle,
    before: Option<&EntryWithActivity>,
    after: Option<&EntryWithActivity>,
) {
    let state = app.state::<AppState>();
    if !state.store().options().is_ok_and(|o| o.notify_on_switch) {
        return;
    }
    let main_focused = app
        .get_webview_window(windows::MAIN)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false));
    if main_focused {
        return;
    }
    if let Some((title, body)) = switch_message(before, after, Utc::now()) {
        send(app, &title, &body);
    }
}

/// Rappel « Toujours sur X ? » quand une même activité dure depuis un
/// multiple de l'intervalle choisi.
pub fn remind(app: &AppHandle, running: Option<&EntryWithActivity>, now: DateTime<Utc>) {
    let state = app.state::<AppState>();
    let every = state
        .store()
        .options()
        .map(|o| o.reminder_hours)
        .unwrap_or(0);
    let mut reminders = lock(&state.reminders);
    let Some(running) = running else {
        *reminders = None;
        return;
    };
    let sent = match *reminders {
        Some((id, sent)) if id == running.entry.id => sent,
        _ => 0,
    };
    if let Some(due) = reminder_due(running.entry.started_at, now, every, sent) {
        *reminders = Some((running.entry.id, due));
        send(
            app,
            &format!("Toujours sur « {} » ?", running.activity.name),
            &format!(
                "En cours depuis {} ({}). Arrêtez-la ou changez d'activité si elle est terminée.",
                local_time(running.entry.started_at),
                format_duration(now - running.entry.started_at)
            ),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, TimeZone};
    use timetracking_core::{Activity, TimeEntry};

    fn entry(id: i64, name: &str, started: DateTime<Utc>) -> EntryWithActivity {
        EntryWithActivity {
            entry: TimeEntry {
                id,
                activity_id: id,
                started_at: started,
                ended_at: None,
                note: None,
                ticket: None,
            },
            activity: Activity {
                id,
                name: name.into(),
                description: None,
                jira_key: None,
                favorite_rank: None,
                color: None,
                archived: false,
                created_at: started,
                last_used_at: None,
                ticket: None,
            },
        }
    }

    #[test]
    fn messages_de_changement() {
        let t0 = Utc.with_ymd_and_hms(2026, 12, 17, 8, 0, 0).unwrap();
        let now = t0 + Duration::minutes(65);
        let mail = entry(1, "Mail", t0);
        let build = entry(2, "Build", now);

        let (title, body) = switch_message(Some(&mail), Some(&build), now).unwrap();
        assert_eq!(title, "▶ Build");
        assert_eq!(body, "« Mail » arrêtée après 1 h 05");

        let (title, body) = switch_message(Some(&mail), None, now).unwrap();
        assert_eq!(title, "■ Mail arrêtée");
        assert_eq!(body, "Durée : 1 h 05");

        let (title, body) = switch_message(None, Some(&build), now).unwrap();
        assert_eq!(title, "▶ Build");
        assert!(body.starts_with("Démarrée à "));

        assert_eq!(switch_message(Some(&mail), Some(&mail), now), None);
        assert_eq!(switch_message(None, None, now), None);
    }
}
