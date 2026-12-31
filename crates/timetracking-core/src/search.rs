//! Recherche d'activités tolérante : sans tenir compte de la casse ni des
//! accents, sur plusieurs mots, avec un repli « lettres dans l'ordre »
//! (`gbld` trouve `génération build`).

use crate::model::Activity;

/// Minuscules, sans accents, espaces réduits : forme de comparaison.
pub fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for word in text.split_whitespace() {
        if !out.is_empty() {
            out.push(' ');
        }
        for c in word.chars().flat_map(char::to_lowercase) {
            match c {
                'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => out.push('a'),
                'ç' => out.push('c'),
                'è' | 'é' | 'ê' | 'ë' => out.push('e'),
                'ì' | 'í' | 'î' | 'ï' => out.push('i'),
                'ñ' => out.push('n'),
                'ò' | 'ó' | 'ô' | 'õ' | 'ö' => out.push('o'),
                'ù' | 'ú' | 'û' | 'ü' => out.push('u'),
                'ý' | 'ÿ' => out.push('y'),
                'œ' => out.push_str("oe"),
                'æ' => out.push_str("ae"),
                _ => out.push(c),
            }
        }
    }
    out
}

/// Vrai si `needle` apparaît dans `haystack` au début d'un mot.
fn at_word_start(haystack: &str, needle: &str) -> bool {
    haystack.match_indices(needle).any(|(i, _)| {
        haystack[..i]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric())
    })
}

/// Vrai si les lettres de `needle` apparaissent dans l'ordre dans `haystack`.
fn is_subsequence(needle: &str, haystack: &str) -> bool {
    let mut chars = haystack.chars();
    needle.chars().all(|n| chars.any(|h| h == n))
}

/// Pertinence d'une activité pour une requête déjà normalisée par [`fold`] ;
/// `None` si elle ne correspond pas.
pub fn score(activity: &Activity, query: &str) -> Option<i64> {
    if query.is_empty() {
        return None;
    }
    let name = fold(&activity.name);
    let description = activity
        .description
        .as_deref()
        .map(fold)
        .unwrap_or_default();

    let mut score = 0;
    let tokens: Vec<&str> = query.split(' ').collect();
    let all_tokens_match = tokens
        .iter()
        .all(|t| name.contains(t) || description.contains(t));

    if all_tokens_match {
        if name == query {
            score += 1000;
        } else if name.starts_with(query) {
            score += 500;
        }
        for token in &tokens {
            score += if at_word_start(&name, token) {
                100
            } else if name.contains(token) {
                50
            } else {
                10
            };
        }
    } else if is_subsequence(&query.replace(' ', ""), &name) {
        score += 5;
    } else {
        return None;
    }

    if activity.is_favorite() {
        score += 25;
    }
    Some(score)
}

/// Trie les activités par pertinence (puis par utilisation la plus récente)
/// et ne garde que celles qui correspondent.
pub fn rank(activities: Vec<Activity>, query: &str, limit: usize) -> Vec<Activity> {
    let query = fold(query);
    let mut scored: Vec<(i64, Activity)> = activities
        .into_iter()
        .filter_map(|a| score(&a, &query).map(|s| (s, a)))
        .collect();
    scored.sort_by(|(sa, a), (sb, b)| {
        sb.cmp(sa)
            .then_with(|| b.last_used_at.cmp(&a.last_used_at))
            .then_with(|| a.name.cmp(&b.name))
    });
    scored.into_iter().take(limit).map(|(_, a)| a).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{TimeZone, Utc};

    fn activity(id: i64, name: &str, description: Option<&str>) -> Activity {
        Activity {
            id,
            name: name.into(),
            description: description.map(Into::into),
            jira_key: None,
            ticket: None,
            favorite_rank: None,
            color: None,
            archived: false,
            created_at: Utc.timestamp_opt(0, 0).unwrap(),
            last_used_at: None,
        }
    }

    fn names(list: &[Activity]) -> Vec<&str> {
        list.iter().map(|a| a.name.as_str()).collect()
    }

    #[test]
    fn fold_retire_casse_accents_et_espaces() {
        assert_eq!(fold("  Génération   BUILD  "), "generation build");
        assert_eq!(fold("Cœur Ça"), "coeur ca");
    }

    #[test]
    fn ignore_casse_et_accents() {
        let list = vec![activity(1, "Génération build", None)];
        assert_eq!(names(&rank(list, "GENERATION", 10)), ["Génération build"]);
    }

    #[test]
    fn exige_tous_les_mots() {
        let list = vec![
            activity(1, "IVLIS-123 export PDF", None),
            activity(2, "IVLIS-456 import", None),
        ];
        assert_eq!(
            names(&rank(list, "ivlis export", 10)),
            ["IVLIS-123 export PDF"]
        );
    }

    #[test]
    fn cherche_aussi_dans_la_description() {
        let list = vec![activity(1, "IVLIS-9", Some("Migration de la base"))];
        assert_eq!(names(&rank(list, "migration", 10)), ["IVLIS-9"]);
    }

    #[test]
    fn classe_correspondance_exacte_puis_debut_puis_milieu() {
        let list = vec![
            activity(1, "Revue mail", None),
            activity(2, "Mail urgent", None),
            activity(3, "Mail", None),
            activity(4, "Gmail", None),
        ];
        assert_eq!(
            names(&rank(list, "mail", 10)),
            ["Mail", "Mail urgent", "Revue mail", "Gmail"]
        );
    }

    #[test]
    fn repli_sur_les_lettres_dans_l_ordre() {
        let list = vec![
            activity(1, "Génération build", None),
            activity(2, "Mail", None),
        ];
        assert_eq!(names(&rank(list, "gbld", 10)), ["Génération build"]);
    }

    #[test]
    fn a_pertinence_egale_la_plus_recente_d_abord() {
        let mut old = activity(1, "Réunion A", None);
        old.last_used_at = Some(Utc.timestamp_opt(100, 0).unwrap());
        let mut recent = activity(2, "Réunion B", None);
        recent.last_used_at = Some(Utc.timestamp_opt(200, 0).unwrap());
        assert_eq!(
            names(&rank(vec![old, recent], "reunion", 10)),
            ["Réunion B", "Réunion A"]
        );
    }

    #[test]
    fn respecte_la_limite() {
        let list = (1..=5)
            .map(|i| activity(i, &format!("Tâche {i}"), None))
            .collect();
        assert_eq!(rank(list, "tache", 3).len(), 3);
    }
}
