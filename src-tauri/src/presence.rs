//! Détection des absences : l'état de la session est relevé toutes les
//! quelques secondes et, au retour après une absence (session verrouillée ou
//! aucune action au clavier ni à la souris), la fenêtre principale propose de
//! retirer ce temps de l'activité en cours.

#[cfg(windows)]
mod windows_api;

use std::thread;
use std::time::Duration as StdDuration;

use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use timetracking_core::EntryWithActivity;
use timetracking_core::presence::{AwayTracker, Presence};

use crate::state::{AppState, lock};
use crate::windows;

const INTERVAL: StdDuration = StdDuration::from_secs(5);

/// Événement envoyé à la fenêtre principale quand une absence est à traiter.
pub const AWAY_EVENT: &str = "away-pending";

/// Absence pendant laquelle une activité était en cours.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingAway {
    pub running: EntryWithActivity,
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
}

/// État de la session, `None` si le système ne le fournit pas.
#[cfg(windows)]
fn probe() -> Option<Presence> {
    let idle = Duration::from_std(windows_api::idle()?).ok()?;
    Some(Presence {
        idle,
        locked: windows_api::locked().unwrap_or(false),
    })
}

/// Hors Windows, pour le développement et les essais : l'état est lu dans le
/// fichier désigné par cette variable d'environnement, sous la forme
/// « <secondes d'inactivité> [verrouillée] ».
#[cfg(not(windows))]
const SIMULATION_ENV: &str = "TIMETRACKING_PRESENCE_FILE";

#[cfg(not(windows))]
fn probe() -> Option<Presence> {
    let text = std::fs::read_to_string(std::env::var_os(SIMULATION_ENV)?).ok()?;
    let mut words = text.split_whitespace();
    let idle = Duration::seconds(words.next()?.parse().ok()?);
    Some(Presence {
        idle,
        locked: words.next() == Some("verrouillée"),
    })
}

/// La détection des absences fonctionne-t-elle sur ce système ?
pub fn supported() -> bool {
    probe().is_some()
}

fn tick(app: &AppHandle, tracker: &mut AwayTracker) {
    let state = app.state::<AppState>();
    let options = state.store().options().unwrap_or_default();
    if !options.away_enabled {
        tracker.reset();
        return;
    }
    let Some(presence) = probe() else {
        return;
    };
    let threshold = Duration::minutes(options.away_minutes.into());
    let Some(away) = tracker.observe(Utc::now(), presence, threshold) else {
        return;
    };
    // Après une veille, c'est la reprise (signe de vie) qui s'en occupe.
    if lock(&state.recovery).is_some() {
        return;
    }
    let Ok(Some(running)) = state.store().current() else {
        return;
    };
    let from = away.from.max(running.entry.started_at);
    if away.to - from < threshold {
        return;
    }
    log::info!(
        "absence de {} à {} pendant « {} »",
        from,
        away.to,
        running.activity.name
    );
    *lock(&state.away) = Some(PendingAway {
        running,
        from,
        to: away.to,
    });
    windows::show_main(app);
    let _ = app.emit_to(windows::MAIN, AWAY_EVENT, ());
}

pub fn start(app: AppHandle) {
    thread::Builder::new()
        .name("presence".into())
        .spawn(move || {
            let mut tracker = AwayTracker::default();
            loop {
                tick(&app, &mut tracker);
                thread::sleep(INTERVAL);
            }
        })
        .expect("lancement du fil de détection des absences");
}
