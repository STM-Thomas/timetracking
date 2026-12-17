//! Sauvegardes : copie quotidienne automatique, sauvegarde et restauration
//! manuelles, ouverture des dossiers de l'application.

use std::path::{Path, PathBuf};

use chrono::Local;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use timetracking_core::backup::{self, BackupFile};

use crate::commands::PREFERENCES_EVENT;
use crate::state::{AppState, lock};
use crate::{shortcuts, theme, tracking};

pub const DB_FILE: &str = "timetracking.db";
const BACKUP_DIR: &str = "backups";
const FILTER_NAME: &str = "Base TimeTracking";

type CmdResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn data_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    app.path().app_data_dir().map_err(err)
}

pub fn db_path(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(data_dir(app)?.join(DB_FILE))
}

pub fn backup_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(data_dir(app)?.join(BACKUP_DIR))
}

/// Même fichier que la base en service ? Y écrire ou la restaurer
/// depuis elle-même n'aurait pas de sens (et l'abîmerait).
fn is_live_db(app: &AppHandle, path: &Path) -> bool {
    let canonical = |p: &Path| p.canonicalize().ok();
    match (
        canonical(path),
        db_path(app).ok().as_deref().and_then(canonical),
    ) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

/// Sauvegarde du jour, une fois par jour (appelée par le signe de vie).
pub fn daily(app: &AppHandle) {
    let state = app.state::<AppState>();
    let today = Local::now().date_naive();
    {
        let mut last = lock(&state.last_backup_day);
        if *last == Some(today) {
            return;
        }
        // Même en cas d'échec : un nouvel essai demain plutôt que chaque minute.
        *last = Some(today);
    }
    let Ok(dir) = backup_dir(app) else {
        return;
    };
    let store = state.store();
    let keep = store.options().map(|o| o.backup_keep).unwrap_or(14) as usize;
    match backup::daily(&store, &dir, today, keep) {
        Ok(Some(path)) => log::info!("sauvegarde : {}", path.display()),
        Ok(None) => {}
        Err(e) => log::error!("sauvegarde quotidienne : {e}"),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backups {
    dir: String,
    files: Vec<BackupFile>,
}

#[tauri::command]
pub fn list_backups(app: AppHandle) -> CmdResult<Backups> {
    let dir = backup_dir(&app)?;
    Ok(Backups {
        files: backup::list(&dir).map_err(err)?,
        dir: dir.display().to_string(),
    })
}

/// Demande où enregistrer une copie de la base et l'écrit. Renvoie le
/// chemin choisi, ou `None` si l'utilisateur a annulé.
#[tauri::command]
pub async fn backup_now(app: AppHandle, window: WebviewWindow) -> CmdResult<Option<String>> {
    let chosen = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Sauvegarder les données")
        .set_file_name(format!(
            "timetracking-sauvegarde-{}.db",
            Local::now().format("%Y-%m-%d")
        ))
        .add_filter(FILTER_NAME, &["db"])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let mut path = chosen.into_path().map_err(err)?;
    if path.extension().is_none() {
        path.set_extension("db");
    }
    if is_live_db(&app, &path) {
        return Err("choisissez un autre fichier que la base en service".into());
    }
    app.state::<AppState>()
        .store()
        .backup_to(&path)
        .map_err(err)?;
    log::info!("sauvegarde manuelle : {}", path.display());
    Ok(Some(path.display().to_string()))
}

/// Remplace les données par celles d'une sauvegarde : le fichier indiqué,
/// ou celui choisi dans une boîte de dialogue (`None`). Une copie des
/// données actuelles est faite avant, dans le dossier des sauvegardes.
/// Renvoie `false` si l'utilisateur a annulé.
#[tauri::command]
pub async fn restore_backup(
    app: AppHandle,
    window: WebviewWindow,
    path: Option<String>,
) -> CmdResult<bool> {
    let dir = backup_dir(&app)?;
    let path = match path {
        Some(path) => PathBuf::from(path),
        None => {
            let chosen = window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Restaurer une sauvegarde")
                .set_directory(&dir)
                .add_filter(FILTER_NAME, &["db"])
                .blocking_pick_file();
            match chosen {
                Some(chosen) => chosen.into_path().map_err(err)?,
                None => return Ok(false),
            }
        }
    };
    if is_live_db(&app, &path) {
        return Err("ce fichier est la base en service, pas une sauvegarde".into());
    }
    restore(&app, &dir, &path)?;
    Ok(true)
}

fn restore(app: &AppHandle, dir: &Path, path: &Path) -> CmdResult<()> {
    let state = app.state::<AppState>();
    let safety = dir.join(format!(
        "avant-restauration-{}.db",
        Local::now().format("%Y-%m-%d-%H%M%S")
    ));
    let options = {
        let mut store = state.store();
        std::fs::create_dir_all(dir).map_err(err)?;
        store.backup_to(&safety).map_err(err)?;
        store.restore_from(path).map_err(err)?;
        store.options().unwrap_or_default()
    };
    log::info!(
        "restauration de {} (données précédentes : {})",
        path.display(),
        safety.display()
    );
    // Tout ce qui désignait les anciennes données est oublié.
    state.clear_undo();
    *lock(&state.recovery) = None;
    *lock(&state.away) = None;
    *lock(&state.reminders) = None;
    shortcuts::register_all(app);
    theme::apply(app, options.theme);
    let _ = app.emit(PREFERENCES_EVENT, ());
    tracking::notify_changed(app);
    Ok(())
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Folder {
    Data,
    Backups,
    Logs,
}

/// Ouvre un dossier de l'application dans l'Explorateur.
#[tauri::command]
pub fn open_folder(app: AppHandle, folder: Folder) -> CmdResult<()> {
    let dir = match folder {
        Folder::Data => data_dir(&app)?,
        Folder::Backups => backup_dir(&app)?,
        Folder::Logs => app.path().app_log_dir().map_err(err)?,
    };
    std::fs::create_dir_all(&dir).map_err(err)?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(err)
}
