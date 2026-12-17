//! Signe de vie périodique : permet de savoir jusqu'à quand l'application
//! tournait, et donc de proposer une heure de fin réaliste pour une activité
//! restée en cours (PC éteint, plantage, mise en veille).

use std::thread;
use std::time::Duration as StdDuration;

use chrono::{Duration, Utc};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::{AppState, lock};
use crate::{backups, notify, tray, windows};

const INTERVAL: StdDuration = StdDuration::from_secs(60);

/// Au-delà de ce silence, on considère que l'application (ou le PC) était arrêtée.
pub fn threshold() -> Duration {
    Duration::minutes(5)
}

/// Événement envoyé à la fenêtre principale quand une reprise est à décider.
pub const RECOVERY_EVENT: &str = "recovery-pending";

/// Vérifie s'il y a une reprise à proposer, puis enregistre le signe de vie.
fn tick(app: &AppHandle) {
    let state = app.state::<AppState>();
    let now = Utc::now();
    let (recovery, running) = {
        let store = state.store();
        let recovery = store.pending_recovery(now, threshold());
        if let Err(e) = store.record_heartbeat(now) {
            log::error!("signe de vie : {e}");
        }
        (recovery, store.current().ok().flatten())
    };
    match recovery {
        Ok(Some(recovery)) => {
            log::info!(
                "activité « {} » restée en cours depuis {}",
                recovery.running.activity.name,
                recovery.last_seen_at
            );
            *lock(&state.recovery) = Some(recovery);
            *lock(&state.away) = None;
            windows::show_main(app);
            let _ = app.emit_to(windows::MAIN, RECOVERY_EVENT, ());
        }
        Ok(None) => {
            if lock(&state.recovery).is_none() {
                notify::remind(app, running.as_ref(), now);
            }
        }
        Err(e) => log::error!("détection de reprise : {e}"),
    }
    backups::daily(app);
    // Met à jour la durée affichée dans l'infobulle.
    tray::refresh(app);
}

/// Premier contrôle immédiat (au démarrage), puis toutes les minutes.
pub fn start(app: AppHandle) {
    thread::Builder::new()
        .name("heartbeat".into())
        .spawn(move || {
            loop {
                tick(&app);
                thread::sleep(INTERVAL);
            }
        })
        .expect("lancement du fil de signe de vie");
}
