//! Détection des références JIRA (ex. `IVLIS-123`) dans le nom d'une activité.

use std::sync::LazyLock;

use regex::Regex;

use crate::error::{Error, Result};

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

/// Adresse d'un ticket. La clé doit être une référence JIRA complète.
pub fn browse_url(base: &str, key: &str) -> Result<String> {
    if find_key(key) != Some(key) {
        return Err(Error::InvalidJiraKey(key.into()));
    }
    Ok(format!("{base}/browse/{key}"))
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
}
