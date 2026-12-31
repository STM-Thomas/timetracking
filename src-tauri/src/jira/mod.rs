//! Envoi des temps vers JIRA Cloud : compte, jeton, récapitulatif et envoi
//! des worklogs (un par créneau terminé).
//!
//! Le cœur dit, pour chaque créneau, ce qu'il faut faire (créer, mettre à
//! jour, déplacer ou supprimer un worklog) ; ce module fait les appels et
//! note le résultat. Rien n'est envoyé sans une demande de l'utilisateur.

mod client;
mod secret;

use std::sync::atomic::{AtomicBool, Ordering};

use chrono::{DateTime, Utc};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use timetracking_core::{WorklogAction, WorklogRow};

use crate::backups;
use crate::state::AppState;
use client::{Client, Deleted};

type CmdResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Événement d'avancement de l'envoi : `{ done, total }`.
const PROGRESS_EVENT: &str = "jira-progress";

/// Un seul envoi à la fois (double clic, deux fenêtres…).
static SENDING: AtomicBool = AtomicBool::new(false);

/// Compte JIRA configuré. Le jeton lui-même n'est jamais renvoyé.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JiraAccount {
    base_url: Option<String>,
    email: Option<String>,
    has_token: bool,
}

fn account(app: &AppHandle) -> CmdResult<JiraAccount> {
    let (base_url, email) = {
        let state = app.state::<AppState>();
        let store = state.store();
        (
            store.jira_base_url().map_err(err)?,
            store.jira_email().map_err(err)?,
        )
    };
    let has_token = secret::get(&backups::data_dir(app)?)?.is_some();
    Ok(JiraAccount {
        base_url,
        email,
        has_token,
    })
}

#[tauri::command]
pub fn get_jira_account(app: AppHandle) -> CmdResult<JiraAccount> {
    account(&app)
}

/// Enregistre l'adresse e-mail et, s'il est donné, le jeton d'API.
#[tauri::command]
pub fn set_jira_account(
    app: AppHandle,
    state: State<'_, AppState>,
    email: String,
    token: Option<String>,
) -> CmdResult<JiraAccount> {
    state.store().set_jira_email(&email).map_err(err)?;
    if let Some(token) = token.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        if token.chars().any(char::is_whitespace) {
            return Err("le jeton d'API ne doit pas contenir d'espace".into());
        }
        secret::set(&backups::data_dir(&app)?, token)?;
        log::info!("jeton JIRA enregistré");
    }
    account(&app)
}

#[tauri::command]
pub fn clear_jira_token(app: AppHandle) -> CmdResult<JiraAccount> {
    secret::delete(&backups::data_dir(&app)?)?;
    log::info!("jeton JIRA supprimé");
    account(&app)
}

/// Page Atlassian où l'on crée un jeton d'API.
const API_TOKEN_PAGE: &str = "https://id.atlassian.com/manage-profile/security/api-tokens";

#[tauri::command]
pub fn open_api_token_page(app: AppHandle) -> CmdResult<()> {
    app.opener()
        .open_url(API_TOKEN_PAGE, None::<&str>)
        .map_err(err)
}

/// Client configuré, ou message expliquant ce qu'il manque.
fn client(app: &AppHandle) -> CmdResult<Client> {
    let JiraAccount {
        base_url, email, ..
    } = account(app)?;
    let base = base_url.ok_or("indiquez d'abord l'adresse de votre site JIRA dans les Réglages")?;
    let email = email.ok_or("indiquez d'abord votre adresse e-mail Atlassian dans les Réglages")?;
    let token = secret::get(&backups::data_dir(app)?)?
        .ok_or("enregistrez d'abord votre jeton d'API JIRA dans les Réglages")?;
    Client::new(&base, &email, &token)
}

/// Vérifie la connexion ; renvoie le nom du compte.
#[tauri::command]
pub async fn test_jira(app: AppHandle) -> CmdResult<String> {
    let name = client(&app)?.myself().await?;
    log::info!("connexion à JIRA vérifiée");
    Ok(name)
}

/// Créneaux commencés dans la période, avec leur situation vis-à-vis de JIRA.
#[tauri::command]
pub fn worklog_rows(
    state: State<'_, AppState>,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
) -> CmdResult<Vec<WorklogRow>> {
    state.store().worklog_rows(from, to).map_err(err)
}

/// Échec de l'envoi d'un créneau (ou d'un worklog de créneau supprimé).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendFailure {
    entry_id: Option<i64>,
    sent_id: Option<i64>,
    message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendReport {
    /// Créneaux mis à jour dans JIRA.
    done: usize,
    failures: Vec<SendFailure>,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    total: usize,
}

#[derive(Clone, Copy)]
enum Target {
    Entry(i64),
    Sent(i64),
}

/// Remet le drapeau d'envoi à zéro, même en cas d'erreur.
struct SendingGuard;

impl Drop for SendingGuard {
    fn drop(&mut self) {
        SENDING.store(false, Ordering::SeqCst);
    }
}

/// Envoie les créneaux choisis (`entry_ids`) et supprime les worklogs des
/// créneaux supprimés choisis (`sent_ids`), un par un.
#[tauri::command]
pub async fn send_worklogs(
    app: AppHandle,
    entry_ids: Vec<i64>,
    sent_ids: Vec<i64>,
) -> CmdResult<SendReport> {
    if SENDING.swap(true, Ordering::SeqCst) {
        return Err("un envoi vers JIRA est déjà en cours".into());
    }
    let _guard = SendingGuard;
    let client = client(&app)?;
    let targets: Vec<Target> = entry_ids
        .into_iter()
        .map(Target::Entry)
        .chain(sent_ids.into_iter().map(Target::Sent))
        .collect();
    let total = targets.len();
    let mut report = SendReport {
        done: 0,
        failures: Vec::new(),
    };
    let _ = app.emit(PROGRESS_EVENT, Progress { done: 0, total });
    for (index, target) in targets.into_iter().enumerate() {
        match process(&app, &client, target).await {
            Ok(true) => report.done += 1,
            Ok(false) => {}
            Err(message) => {
                let (entry_id, sent_id) = match target {
                    Target::Entry(id) => (Some(id), None),
                    Target::Sent(id) => (None, Some(id)),
                };
                report.failures.push(SendFailure {
                    entry_id,
                    sent_id,
                    message,
                });
            }
        }
        let _ = app.emit(
            PROGRESS_EVENT,
            Progress {
                done: index + 1,
                total,
            },
        );
    }
    log::info!(
        "envoi vers JIRA : {} créneau(x) à jour, {} échec(s)",
        report.done,
        report.failures.len()
    );
    Ok(report)
}

/// Situation actuelle (relue juste avant l'appel : le créneau a pu changer).
fn current_row(app: &AppHandle, target: Target) -> CmdResult<WorklogRow> {
    let state = app.state::<AppState>();
    let store = state.store();
    match target {
        Target::Entry(id) => store.worklog_row_of_entry(id),
        Target::Sent(id) => store.worklog_row_of_sent(id),
    }
    .map_err(err)
}

/// Met un créneau à jour dans JIRA. `false` s'il n'y avait rien à faire.
async fn process(app: &AppHandle, client: &Client, target: Target) -> CmdResult<bool> {
    let row = current_row(app, target)?;
    let entry_id = row.entry.as_ref().map(|e| e.entry.id);
    let record = |worklog_id: &str, content| -> CmdResult<()> {
        let id = entry_id.ok_or("créneau introuvable")?;
        let state = app.state::<AppState>();
        let mut store = state.store();
        store
            .record_worklog(id, worklog_id, content, Utc::now())
            .map(drop)
            .map_err(err)
    };
    match row.action() {
        None => return Ok(false),
        Some(WorklogAction::Create(content)) => {
            let id = client.create(content).await?;
            record(&id, content)?;
        }
        Some(WorklogAction::Update { sent, content }) => {
            match client.update(&sent.worklog_id, content).await? {
                Deleted::Done => record(&sent.worklog_id, content)?,
                // Supprimé dans JIRA entre-temps : il est recréé.
                Deleted::AlreadyGone => record(&client.create(content).await?, content)?,
            }
        }
        Some(WorklogAction::Move { sent, content }) => {
            client
                .delete(&sent.content.issue_key, &sent.worklog_id)
                .await?;
            let id = client.create(content).await?;
            record(&id, content)?;
        }
        Some(WorklogAction::Delete(sent)) => {
            client
                .delete(&sent.content.issue_key, &sent.worklog_id)
                .await?;
            let state = app.state::<AppState>();
            state.store().forget_worklog(sent.id).map_err(err)?;
        }
    }
    Ok(true)
}
