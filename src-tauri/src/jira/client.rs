//! Appels à l'API REST v3 de JIRA Cloud : compte connecté et worklogs.

use std::time::Duration;

use reqwest::{Method, RequestBuilder, Response, StatusCode};
use serde::Deserialize;
use serde_json::Value;
use timetracking_core::WorklogContent;
use timetracking_core::jira::{self, error_message};

/// Au-delà, une requête est abandonnée.
const TIMEOUT: Duration = Duration::from_secs(30);

/// Paramètres des requêtes sur les worklogs : l'estimation restante est
/// ajustée comme dans JIRA, et les observateurs du ticket ne reçoivent pas un
/// courriel par créneau.
const QUERY: &str = "adjustEstimate=auto&notifyUsers=false";

/// Attente maximale demandée par JIRA (`Retry-After`) avant un nouvel essai.
const MAX_RETRY_WAIT: Duration = Duration::from_secs(10);

pub struct Client {
    http: reqwest::Client,
    base: String,
    email: String,
    token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Myself {
    display_name: Option<String>,
    email_address: Option<String>,
}

#[derive(Deserialize)]
struct Created {
    id: String,
}

/// Résultat de la modification ou de la suppression d'un worklog.
#[derive(Debug, PartialEq, Eq)]
pub enum Deleted {
    Done,
    /// Il n'existe plus (supprimé dans JIRA).
    AlreadyGone,
}

impl Client {
    pub fn new(base: &str, email: &str, token: &str) -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .timeout(TIMEOUT)
            .user_agent(concat!("TimeTracking/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self::with_http(http, base, email, token))
    }

    pub fn with_http(http: reqwest::Client, base: &str, email: &str, token: &str) -> Self {
        Self {
            http,
            base: base.trim_end_matches('/').to_string(),
            email: email.to_string(),
            token: token.to_string(),
        }
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.http
            .request(method, format!("{}/rest/api/3/{path}", self.base))
            .basic_auth(&self.email, Some(&self.token))
            .header("Accept", "application/json")
    }

    /// Envoie la requête ; en cas de limite de débit (429), attend le délai
    /// indiqué par JIRA (borné) et réessaie une fois.
    async fn send(&self, build: impl Fn() -> RequestBuilder) -> Result<Response, String> {
        let mut retried = false;
        loop {
            let response = build().send().await.map_err(|e| {
                if e.is_timeout() {
                    "JIRA ne répond pas (délai dépassé)".to_string()
                } else {
                    format!("JIRA injoignable : {}", root_cause(&e))
                }
            })?;
            if response.status() == StatusCode::TOO_MANY_REQUESTS && !retried {
                retried = true;
                let wait = response
                    .headers()
                    .get("Retry-After")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.trim().parse::<u64>().ok())
                    .map_or(Duration::from_secs(2), Duration::from_secs)
                    .min(MAX_RETRY_WAIT);
                tokio::time::sleep(wait).await;
                continue;
            }
            return Ok(response);
        }
    }

    /// Réponse en échec → message lisible.
    async fn check(response: Response) -> Result<Response, String> {
        if response.status().is_success() {
            return Ok(response);
        }
        let status = response.status().as_u16();
        let body = response.text().await.unwrap_or_default();
        Err(error_message(status, &body))
    }

    /// Vérifie la connexion ; renvoie le nom du compte connecté.
    pub async fn myself(&self) -> Result<String, String> {
        let response = self.send(|| self.request(Method::GET, "myself")).await?;
        let me: Myself = Self::check(response)
            .await?
            .json()
            .await
            .map_err(|_| "réponse inattendue : est-ce bien l'adresse d'un site JIRA Cloud ?")?;
        Ok(me
            .display_name
            .or(me.email_address)
            .unwrap_or_else(|| self.email.clone()))
    }

    fn worklogs_path(issue: &str) -> Result<String, String> {
        // La clé vient de la base, mais elle finit dans l'adresse : on la
        // vérifie encore.
        if jira::find_key(issue) != Some(issue) {
            return Err(format!("« {issue} » n'est pas une référence JIRA"));
        }
        Ok(format!("issue/{issue}/worklog"))
    }

    fn worklog_path(issue: &str, worklog_id: &str) -> Result<String, String> {
        if worklog_id.is_empty() || !worklog_id.chars().all(|c| c.is_ascii_digit()) {
            return Err(format!("identifiant de worklog inattendu : {worklog_id}"));
        }
        Ok(format!("{}/{worklog_id}", Self::worklogs_path(issue)?))
    }

    /// Ajoute un worklog ; renvoie son identifiant.
    pub async fn create(&self, content: &WorklogContent) -> Result<String, String> {
        let path = Self::worklogs_path(&content.issue_key)?;
        let body = jira::worklog_body(content, false);
        let response = self
            .send(|| self.with_body(Method::POST, &path, &body))
            .await?;
        let created: Created = Self::check(response)
            .await?
            .json()
            .await
            .map_err(|_| "réponse inattendue de JIRA à l'ajout du worklog".to_string())?;
        Ok(created.id)
    }

    /// Met à jour un worklog existant (même ticket). `Gone` s'il a été
    /// supprimé dans JIRA entre-temps.
    pub async fn update(
        &self,
        worklog_id: &str,
        content: &WorklogContent,
    ) -> Result<Deleted, String> {
        let path = Self::worklog_path(&content.issue_key, worklog_id)?;
        let body = jira::worklog_body(content, true);
        let response = self
            .send(|| self.with_body(Method::PUT, &path, &body))
            .await?;
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(Deleted::AlreadyGone);
        }
        Self::check(response).await.map(|_| Deleted::Done)
    }

    /// Supprime un worklog. Un worklog déjà supprimé dans JIRA n'est pas une
    /// erreur.
    pub async fn delete(&self, issue: &str, worklog_id: &str) -> Result<Deleted, String> {
        let path = Self::worklog_path(issue, worklog_id)?;
        let response = self
            .send(|| self.request(Method::DELETE, &format!("{path}?{QUERY}")))
            .await?;
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(Deleted::AlreadyGone);
        }
        Self::check(response).await.map(|_| Deleted::Done)
    }

    fn with_body(&self, method: Method, path: &str, body: &Value) -> RequestBuilder {
        self.request(method, &format!("{path}?{QUERY}")).json(body)
    }
}

/// Cause première d'une erreur réseau (« connexion refusée », « certificat
/// invalide »…), plus parlante que l'enveloppe de reqwest.
fn root_cause(e: &(dyn std::error::Error + 'static)) -> String {
    let mut cause = e;
    while let Some(next) = cause.source() {
        cause = next;
    }
    cause.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{TimeZone, Utc};
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// Requête reçue par le faux serveur.
    #[derive(Debug, Clone)]
    struct Received {
        line: String,
        authorization: Option<String>,
        body: String,
    }

    /// Faux JIRA : répond dans l'ordre les réponses données (statut, corps)
    /// et garde les requêtes reçues.
    fn fake_jira(responses: Vec<(u16, &'static str)>) -> (String, Arc<Mutex<Vec<Received>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let received = Arc::new(Mutex::new(Vec::new()));
        let log = received.clone();
        std::thread::spawn(move || {
            for (status, body) in responses {
                let (stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(stream);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let (mut length, mut authorization) = (0, None);
                loop {
                    let mut header = String::new();
                    reader.read_line(&mut header).unwrap();
                    let header = header.trim_end();
                    if header.is_empty() {
                        break;
                    }
                    let (name, value) = header.split_once(':').unwrap();
                    match name.to_ascii_lowercase().as_str() {
                        "content-length" => length = value.trim().parse().unwrap(),
                        "authorization" => authorization = Some(value.trim().to_string()),
                        _ => {}
                    }
                }
                let mut request_body = vec![0; length];
                reader.read_exact(&mut request_body).unwrap();
                log.lock().unwrap().push(Received {
                    line: line.trim_end().to_string(),
                    authorization,
                    body: String::from_utf8(request_body).unwrap(),
                });
                let mut stream = reader.into_inner();
                let retry = if status == 429 {
                    "Retry-After: 0\r\n"
                } else {
                    ""
                };
                write!(
                    stream,
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\n{retry}\
                     Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
        });
        (base, received)
    }

    fn client(base: &str) -> Client {
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        Client::with_http(http, base, "moi@entreprise.fr", "jeton")
    }

    fn content() -> WorklogContent {
        WorklogContent {
            issue_key: "IVLIS-1".into(),
            started_at: Utc.with_ymd_and_hms(2026, 12, 17, 8, 0, 0).unwrap(),
            seconds: 3600,
            comment: Some("revue".into()),
        }
    }

    fn run<T>(future: impl std::future::Future<Output = T>) -> T {
        tauri::async_runtime::block_on(future)
    }

    #[test]
    fn verifie_la_connexion() {
        let (base, received) = fake_jira(vec![(200, r#"{"displayName":"Marie Curie"}"#)]);
        assert_eq!(run(client(&base).myself()).unwrap(), "Marie Curie");
        let request = received.lock().unwrap()[0].clone();
        assert_eq!(request.line, "GET /rest/api/3/myself HTTP/1.1");
        // moi@entreprise.fr:jeton en base 64.
        assert_eq!(
            request.authorization.as_deref(),
            Some("Basic bW9pQGVudHJlcHJpc2UuZnI6amV0b24=")
        );
    }

    #[test]
    fn jeton_refuse() {
        let (base, _) = fake_jira(vec![(401, "")]);
        let error = run(client(&base).myself()).unwrap_err();
        assert!(error.contains("jeton"), "{error}");
    }

    #[test]
    fn ajoute_un_worklog() {
        let (base, received) = fake_jira(vec![(201, r#"{"id":"10042","issueId":"1"}"#)]);
        assert_eq!(run(client(&base).create(&content())).unwrap(), "10042");
        let request = received.lock().unwrap()[0].clone();
        assert_eq!(
            request.line,
            "POST /rest/api/3/issue/IVLIS-1/worklog?adjustEstimate=auto&notifyUsers=false HTTP/1.1"
        );
        let body: Value = serde_json::from_str(&request.body).unwrap();
        assert_eq!(body["started"], "2026-12-17T08:00:00.000+0000");
        assert_eq!(body["timeSpentSeconds"], 3600);
        assert_eq!(body["comment"]["content"][0]["content"][0]["text"], "revue");
    }

    #[test]
    fn reessaie_apres_une_limite_de_debit() {
        let (base, received) = fake_jira(vec![(429, ""), (201, r#"{"id":"7"}"#)]);
        assert_eq!(run(client(&base).create(&content())).unwrap(), "7");
        assert_eq!(received.lock().unwrap().len(), 2);
    }

    #[test]
    fn met_a_jour_et_supprime() {
        let (base, received) = fake_jira(vec![(200, "{}"), (404, ""), (204, ""), (404, "")]);
        let c = client(&base);
        assert_eq!(run(c.update("10042", &content())).unwrap(), Deleted::Done);
        assert_eq!(
            run(c.update("10042", &content())).unwrap(),
            Deleted::AlreadyGone
        );
        assert_eq!(run(c.delete("IVLIS-1", "10042")).unwrap(), Deleted::Done);
        assert_eq!(
            run(c.delete("IVLIS-1", "10042")).unwrap(),
            Deleted::AlreadyGone
        );
        let lines: Vec<String> = received
            .lock()
            .unwrap()
            .iter()
            .map(|r| r.line.clone())
            .collect();
        assert!(lines[0].starts_with("PUT /rest/api/3/issue/IVLIS-1/worklog/10042?"));
        assert!(lines[2].starts_with("DELETE /rest/api/3/issue/IVLIS-1/worklog/10042?"));
    }

    #[test]
    fn erreur_de_jira() {
        let (base, _) = fake_jira(vec![(
            400,
            r#"{"errorMessages":[],"errors":{"timeLogged":"Time logging is disabled"}}"#,
        )]);
        let error = run(client(&base).create(&content())).unwrap_err();
        assert_eq!(error, "JIRA a refusé la demande (Time logging is disabled)");
    }

    #[test]
    fn refuse_une_cle_ou_un_identifiant_douteux() {
        let c = client("http://127.0.0.1:9");
        let bad = WorklogContent {
            issue_key: "IVLIS-1/../x".into(),
            ..content()
        };
        assert!(run(c.create(&bad)).is_err());
        assert!(run(c.delete("IVLIS-1", "1/../2")).is_err());
    }

    #[test]
    fn serveur_injoignable() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);
        let error = run(client(&base).myself()).unwrap_err();
        assert!(error.starts_with("JIRA injoignable"), "{error}");
    }
}
