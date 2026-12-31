//! Références JIRA (ex. `IVLIS-123`) et requêtes de l'API REST de JIRA Cloud
//! (v3) pour l'envoi des temps : préparation des corps et lecture des erreurs,
//! sans réseau (les appels eux-mêmes sont faits par l'application).

use std::sync::LazyLock;

use chrono::{DateTime, Utc};
use regex::Regex;
use serde_json::{Value, json};

use crate::error::{Error, Result};
use crate::store::WorklogContent;

/// Clé de projet (une majuscule, puis majuscules, chiffres ou `_`), un tiret,
/// puis le numéro du ticket. La référence doit être un mot entier.
static JIRA_KEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b[A-Z][A-Z0-9_]+-[0-9]+\b").expect("expression régulière JIRA valide")
});

/// Renvoie la première référence JIRA trouvée dans `text`, s'il y en a une.
///
/// ```
/// use timetracking_core::jira::find_key;
/// assert_eq!(find_key("IVLIS-123 correction export"), Some("IVLIS-123"));
/// assert_eq!(find_key("gestion mail"), None);
/// ```
pub fn find_key(text: &str) -> Option<&str> {
    JIRA_KEY.find(text).map(|m| m.as_str())
}

/// Adresse JIRA saisie dans les réglages, nettoyée : sans espaces, sans `/`
/// final et sans la partie `/browse/…` si l'on a collé l'adresse d'un ticket.
/// `None` pour une saisie vide (lien désactivé).
///
/// ```
/// use timetracking_core::jira::normalize_base_url;
/// assert_eq!(
///     normalize_base_url(" https://jira.entreprise.fr/browse/IVLIS-1 ").unwrap().as_deref(),
///     Some("https://jira.entreprise.fr")
/// );
/// ```
pub fn normalize_base_url(input: &str) -> Result<Option<String>> {
    let url = input.trim();
    if url.is_empty() {
        return Ok(None);
    }
    let lower = url.to_ascii_lowercase();
    let rest = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
        .ok_or(Error::InvalidJiraUrl)?;
    if rest.is_empty()
        || rest.starts_with('/')
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(Error::InvalidJiraUrl);
    }
    let base = match lower.find("/browse/") {
        Some(index) => &url[..index],
        None => url,
    };
    Ok(Some(base.trim_end_matches('/').to_string()))
}

/// Ticket saisi à la main (association d'une activité ou d'un créneau) :
/// espaces retirés, en majuscules. `None` pour une saisie vide.
///
/// ```
/// use timetracking_core::jira::clean_ticket;
/// assert_eq!(clean_ticket(Some(" ivlis-456 ")).unwrap().as_deref(), Some("IVLIS-456"));
/// assert_eq!(clean_ticket(Some("")).unwrap(), None);
/// assert!(clean_ticket(Some("Support V2")).is_err());
/// ```
pub fn clean_ticket(input: Option<&str>) -> Result<Option<String>> {
    let Some(text) = input.map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    let key = text.to_uppercase();
    if find_key(&key) != Some(key.as_str()) {
        return Err(Error::InvalidJiraKey(text.into()));
    }
    Ok(Some(key))
}

/// Adresse d'un ticket. La clé doit être une référence JIRA complète.
pub fn browse_url(base: &str, key: &str) -> Result<String> {
    if find_key(key) != Some(key) {
        return Err(Error::InvalidJiraKey(key.into()));
    }
    Ok(format!("{base}/browse/{key}"))
}

// ------------------------------------------------- API REST de JIRA Cloud

/// Heure de début au format attendu par JIRA (`2026-12-17T08:30:00.000+0000`).
pub fn started(at: DateTime<Utc>) -> String {
    at.format("%Y-%m-%dT%H:%M:%S%.3f%z").to_string()
}

/// Texte au format ADF (Atlassian Document Format) de l'API v3 : un
/// paragraphe par ligne non vide. Un texte vide donne un document vide.
pub fn document(text: Option<&str>) -> Value {
    let paragraphs: Vec<Value> = text
        .unwrap_or_default()
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.trim().is_empty())
        .map(|line| json!({ "type": "paragraph", "content": [{ "type": "text", "text": line }] }))
        .collect();
    json!({ "type": "doc", "version": 1, "content": paragraphs })
}

/// Corps d'un worklog. À la création, un commentaire vide est omis ; à la
/// mise à jour, il est envoyé vide pour effacer l'ancien.
pub fn worklog_body(content: &WorklogContent, update: bool) -> Value {
    let mut body = json!({
        "started": started(content.started_at),
        "timeSpentSeconds": content.seconds,
    });
    if update || content.comment.is_some() {
        body["comment"] = document(content.comment.as_deref());
    }
    body
}

/// Message d'erreur lisible pour une réponse en échec de JIRA.
pub fn error_message(status: u16, body: &str) -> String {
    let details = serde_json::from_str::<Value>(body)
        .ok()
        .map(|json| {
            let mut messages: Vec<String> = json["errorMessages"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|m| m.as_str().map(String::from))
                .collect();
            if let Some(errors) = json["errors"].as_object() {
                messages.extend(errors.values().filter_map(|m| m.as_str().map(String::from)));
            }
            messages.join(" ")
        })
        .filter(|m| !m.is_empty());
    let summary = match status {
        401 => "JIRA refuse l'adresse e-mail ou le jeton d'API (voir Réglages)",
        403 => "vous n'avez pas le droit de saisir du temps sur ce ticket",
        404 => "ticket ou worklog introuvable, ou vous n'y avez pas accès",
        429 => "JIRA limite le nombre de requêtes : réessayez dans un moment",
        500..=599 => "JIRA ne répond pas correctement pour le moment",
        _ => "JIRA a refusé la demande",
    };
    match details {
        Some(details) if status != 401 => format!("{summary} ({details})"),
        _ => format!("{summary} (code {status})"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adresse_de_base() {
        let ok = |s: &str| normalize_base_url(s).unwrap();
        assert_eq!(ok(""), None);
        assert_eq!(ok("   "), None);
        assert_eq!(
            ok("https://jira.entreprise.fr/").as_deref(),
            Some("https://jira.entreprise.fr")
        );
        assert_eq!(
            ok("HTTP://intranet/jira/browse/ABC-1").as_deref(),
            Some("HTTP://intranet/jira")
        );
        for bad in [
            "jira.entreprise.fr",
            "ftp://x",
            "https://",
            "https:///x",
            "https://a b",
        ] {
            assert!(
                matches!(normalize_base_url(bad), Err(Error::InvalidJiraUrl)),
                "{bad:?} aurait dû être refusée"
            );
        }
    }

    #[test]
    fn adresse_d_un_ticket() {
        assert_eq!(
            browse_url("https://j", "IVLIS-12").unwrap(),
            "https://j/browse/IVLIS-12"
        );
        assert!(browse_url("https://j", "IVLIS-12/../x").is_err());
        assert!(browse_url("https://j", "x IVLIS-12").is_err());
    }

    #[test]
    fn ticket_saisi_a_la_main() {
        assert_eq!(clean_ticket(None).unwrap(), None);
        assert_eq!(clean_ticket(Some("  ")).unwrap(), None);
        assert_eq!(
            clean_ticket(Some("Ivlis-456")).unwrap().as_deref(),
            Some("IVLIS-456")
        );
        for bad in ["IVLIS", "IVLIS-4 x", "x IVLIS-4", "IVLIS-4/../5"] {
            assert!(
                matches!(clean_ticket(Some(bad)), Err(Error::InvalidJiraKey(_))),
                "{bad:?} aurait dû être refusé"
            );
        }
    }

    #[test]
    fn detecte_une_reference_seule() {
        assert_eq!(find_key("IVLIS-123"), Some("IVLIS-123"));
    }

    #[test]
    fn detecte_une_reference_au_milieu_du_texte() {
        assert_eq!(
            find_key("Revue de IVLIS-42 avec l'équipe"),
            Some("IVLIS-42")
        );
        assert_eq!(find_key("[ABC2-7] build"), Some("ABC2-7"));
    }

    #[test]
    fn renvoie_la_premiere_reference() {
        assert_eq!(find_key("IVLIS-1 puis IVLIS-2"), Some("IVLIS-1"));
    }

    #[test]
    fn ignore_les_noms_generiques() {
        assert_eq!(find_key("gestion mail"), None);
        assert_eq!(find_key("génération build"), None);
    }

    #[test]
    fn ignore_les_formes_invalides() {
        assert_eq!(find_key("ivlis-123"), None, "clé en minuscules");
        assert_eq!(find_key("I-123"), None, "clé d'une seule lettre");
        assert_eq!(find_key("IVLIS-"), None, "numéro manquant");
        assert_eq!(find_key("IVLIS-12a"), None, "numéro suivi de lettres");
        assert_eq!(find_key("XIVLIS-12"), Some("XIVLIS-12"));
        assert_eq!(find_key("aIVLIS-12"), None, "collé à un autre mot");
    }

    #[test]
    fn corps_d_un_worklog() {
        use chrono::TimeZone;
        let content = WorklogContent {
            issue_key: "IVLIS-1".into(),
            started_at: Utc.with_ymd_and_hms(2026, 12, 17, 8, 30, 0).unwrap(),
            seconds: 3725,
            comment: None,
        };
        assert_eq!(
            worklog_body(&content, false),
            json!({ "started": "2026-12-17T08:30:00.000+0000", "timeSpentSeconds": 3725 })
        );
        assert_eq!(
            worklog_body(&content, true)["comment"],
            json!({ "type": "doc", "version": 1, "content": [] })
        );
        let with_note = WorklogContent {
            comment: Some("Revue\n\n  du code  ".into()),
            ..content
        };
        assert_eq!(
            worklog_body(&with_note, false)["comment"]["content"],
            json!([
                { "type": "paragraph", "content": [{ "type": "text", "text": "Revue" }] },
                { "type": "paragraph", "content": [{ "type": "text", "text": "  du code" }] }
            ])
        );
    }

    #[test]
    fn messages_d_erreur() {
        assert_eq!(
            error_message(
                404,
                r#"{"errorMessages":["Issue does not exist or you do not have permission to see it."],"errors":{}}"#
            ),
            "ticket ou worklog introuvable, ou vous n'y avez pas accès \
             (Issue does not exist or you do not have permission to see it.)"
        );
        assert_eq!(
            error_message(
                400,
                r#"{"errorMessages":[],"errors":{"timeLogged":"Time logging is disabled"}}"#
            ),
            "JIRA a refusé la demande (Time logging is disabled)"
        );
        assert_eq!(
            error_message(401, "<html>Unauthorized</html>"),
            "JIRA refuse l'adresse e-mail ou le jeton d'API (voir Réglages) (code 401)"
        );
        assert_eq!(
            error_message(503, ""),
            "JIRA ne répond pas correctement pour le moment (code 503)"
        );
    }
}
