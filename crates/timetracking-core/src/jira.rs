//! Détection des références JIRA (ex. `IVLIS-123`) dans le nom d'une activité.

use std::sync::LazyLock;

use regex::Regex;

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

#[cfg(test)]
mod tests {
    use super::find_key;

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
