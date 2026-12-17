//! Raccourcis clavier globaux : actions disponibles et combinaisons par défaut.
//!
//! Les valeurs par défaut évitent `Ctrl+Alt+chiffre` : sur un clavier AZERTY,
//! `Ctrl+Alt` équivaut à `AltGr`, et `AltGr+chiffre` sert à taper `# { [ | \ @ ]`.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::error::{Error, Result};

/// Action déclenchable par un raccourci global.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ShortcutAction {
    OpenLauncher,
    Stop,
    ResumeLast,
    ShowMain,
    /// Démarrer le favori n° 1 à 9.
    StartFavorite(u8),
}

impl ShortcutAction {
    pub fn all() -> Vec<Self> {
        let mut all = vec![
            Self::OpenLauncher,
            Self::Stop,
            Self::ResumeLast,
            Self::ShowMain,
        ];
        all.extend((1..=9).map(Self::StartFavorite));
        all
    }

    /// Identifiant stable, utilisé dans les réglages et par l'interface.
    pub fn id(self) -> String {
        match self {
            Self::OpenLauncher => "openLauncher".into(),
            Self::Stop => "stop".into(),
            Self::ResumeLast => "resumeLast".into(),
            Self::ShowMain => "showMain".into(),
            Self::StartFavorite(n) => format!("favorite{n}"),
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::all().into_iter().find(|a| a.id() == id)
    }

    pub fn label(self) -> String {
        match self {
            Self::OpenLauncher => "Ouvrir le lanceur (démarrer / rechercher)".into(),
            Self::Stop => "Arrêter l'activité en cours".into(),
            Self::ResumeLast => "Reprendre la dernière activité".into(),
            Self::ShowMain => "Afficher la fenêtre principale".into(),
            Self::StartFavorite(n) => format!("Démarrer le favori n° {n}"),
        }
    }

    pub fn default_accelerator(self) -> String {
        match self {
            Self::OpenLauncher => "Ctrl+Alt+Space".into(),
            Self::Stop => "Ctrl+Alt+S".into(),
            Self::ResumeLast => "Ctrl+Alt+R".into(),
            Self::ShowMain => "Ctrl+Alt+T".into(),
            Self::StartFavorite(n) => format!("Ctrl+Alt+F{n}"),
        }
    }
}

/// Un raccourci tel qu'affiché et enregistré.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutBinding {
    pub action: String,
    pub label: String,
    /// `None` : raccourci désactivé.
    pub accelerator: Option<String>,
}

/// Personnalisations enregistrées : identifiant d'action → combinaison
/// (`None` pour désactiver). Les actions absentes gardent leur valeur par défaut.
pub type ShortcutOverrides = BTreeMap<String, Option<String>>;

pub fn bindings(overrides: &ShortcutOverrides) -> Vec<ShortcutBinding> {
    ShortcutAction::all()
        .into_iter()
        .map(|action| ShortcutBinding {
            action: action.id(),
            label: action.label(),
            accelerator: match overrides.get(&action.id()) {
                Some(custom) => custom.clone(),
                None => Some(action.default_accelerator()),
            },
        })
        .collect()
}

/// Modificateurs reconnus, dans l'ordre d'affichage.
const MODIFIERS: [(&str, &[&str]); 4] = [
    ("Ctrl", &["CTRL", "CONTROL"]),
    ("Alt", &["ALT", "OPTION"]),
    ("Shift", &["SHIFT"]),
    ("Super", &["SUPER", "WIN", "CMD", "COMMAND", "META"]),
];

/// Combinaison normalisée : modificateurs dans un ordre fixe (Ctrl, Alt,
/// Shift, Super), puis la touche. Une combinaison globale doit contenir Ctrl,
/// Alt ou Win, sauf pour les touches de fonction : sinon la touche ne
/// pourrait plus être tapée normalement dans les autres applications.
///
/// La validité de la touche elle-même est vérifiée par l'application, au
/// moment de l'enregistrer auprès du système.
pub fn normalize(accelerator: &str) -> Result<String> {
    let invalid = |why: &str| Error::InvalidAccelerator(format!("{accelerator} ({why})"));
    let tokens: Vec<&str> = accelerator.split('+').map(str::trim).collect();
    let Some((key, modifiers)) = tokens.split_last() else {
        return Err(invalid("vide"));
    };
    let modifier_index = |token: &str| {
        let upper = token.to_uppercase();
        MODIFIERS
            .iter()
            .position(|(_, names)| names.contains(&upper.as_str()))
    };
    if key.is_empty() || modifier_index(key).is_some() {
        return Err(invalid("touche principale manquante"));
    }
    let mut present = [false; MODIFIERS.len()];
    for token in modifiers {
        let index = modifier_index(token).ok_or_else(|| invalid("modificateur inconnu"))?;
        present[index] = true;
    }
    let mut chars = key.chars();
    let key: String = match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => unreachable!("touche vide déjà refusée"),
    };
    let is_function_key = key
        .strip_prefix('F')
        .is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()));
    if !(present[0] || present[1] || present[3] || is_function_key) {
        return Err(invalid("ajoutez Ctrl, Alt ou Win"));
    }
    let mut parts: Vec<&str> = MODIFIERS
        .iter()
        .zip(present)
        .filter(|(_, on)| *on)
        .map(|((name, _), _)| *name)
        .collect();
    parts.push(&key);
    Ok(parts.join("+"))
}

/// Même combinaison, à la casse près.
fn same(a: &str, b: &str) -> bool {
    match (normalize(a), normalize(b)) {
        (Ok(a), Ok(b)) => a.eq_ignore_ascii_case(&b),
        _ => a.eq_ignore_ascii_case(b),
    }
}

/// Avertissement pour les combinaisons `Ctrl+Alt` qui, sur un clavier
/// AZERTY, correspondent à `AltGr` et servent à taper des caractères.
pub fn altgr_warning(accelerator: &str) -> Option<String> {
    let normalized = normalize(accelerator).ok()?;
    let key = normalized.strip_prefix("Ctrl+Alt+")?;
    let typed = match key.to_uppercase().as_str() {
        "0" | "DIGIT0" => "@",
        "2" | "DIGIT2" => "~",
        "3" | "DIGIT3" => "#",
        "4" | "DIGIT4" => "{",
        "5" | "DIGIT5" => "[",
        "6" | "DIGIT6" => "|",
        "7" | "DIGIT7" => "`",
        "8" | "DIGIT8" => "\\",
        "9" | "DIGIT9" => "^",
        "E" | "KEYE" => "€",
        "=" | "EQUAL" => "}",
        "-" | "MINUS" => "]",
        _ => return None,
    };
    Some(format!(
        "équivaut à AltGr sur un clavier AZERTY : empêche de taper « {typed} »"
    ))
}

/// Personnalisations après avoir attribué `accelerator` à l'action (`None`
/// pour la désactiver). Refuse une combinaison déjà utilisée par une autre
/// action. Revenir à la valeur par défaut efface la personnalisation.
pub fn with_override(
    overrides: &ShortcutOverrides,
    action_id: &str,
    accelerator: Option<&str>,
) -> Result<ShortcutOverrides> {
    let action = ShortcutAction::from_id(action_id)
        .ok_or_else(|| Error::UnknownShortcut(action_id.into()))?;
    let accelerator = accelerator.map(normalize).transpose()?;
    if let Some(new) = &accelerator {
        let taken = bindings(overrides).into_iter().find(|b| {
            b.action != action_id && b.accelerator.as_deref().is_some_and(|a| same(a, new))
        });
        if let Some(other) = taken {
            return Err(Error::ShortcutConflict {
                accelerator: new.clone(),
                label: other.label,
            });
        }
    }
    let mut result = overrides.clone();
    match accelerator {
        Some(new) if same(&new, &action.default_accelerator()) => {
            result.remove(action_id);
        }
        value => {
            result.insert(action_id.into(), value);
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiants_reversibles() {
        for action in ShortcutAction::all() {
            assert_eq!(ShortcutAction::from_id(&action.id()), Some(action));
        }
        assert_eq!(ShortcutAction::from_id("inconnu"), None);
    }

    #[test]
    fn valeurs_par_defaut_sans_altgr_chiffre() {
        for b in bindings(&ShortcutOverrides::new()) {
            let acc = b.accelerator.unwrap();
            let key = acc.rsplit('+').next().unwrap();
            assert!(
                !(acc.contains("Ctrl+Alt") && key.chars().all(|c| c.is_ascii_digit())),
                "{acc} entre en conflit avec AltGr sur AZERTY"
            );
        }
    }

    #[test]
    fn personnalisation_et_desactivation() {
        let mut overrides = ShortcutOverrides::new();
        overrides.insert("stop".into(), Some("Ctrl+Shift+X".into()));
        overrides.insert("showMain".into(), None);
        let list = bindings(&overrides);
        let get = |id: &str| {
            list.iter()
                .find(|b| b.action == id)
                .unwrap()
                .accelerator
                .clone()
        };
        assert_eq!(get("stop").as_deref(), Some("Ctrl+Shift+X"));
        assert_eq!(get("showMain"), None);
        assert_eq!(get("resumeLast").as_deref(), Some("Ctrl+Alt+R"));
    }

    #[test]
    fn normalisation() {
        assert_eq!(normalize("shift + ctrl+k").unwrap(), "Ctrl+Shift+K");
        assert_eq!(normalize("Win+Alt+space").unwrap(), "Alt+Super+Space");
        assert_eq!(normalize("F13").unwrap(), "F13");
        assert_eq!(normalize("Ctrl+ArrowLeft").unwrap(), "Ctrl+ArrowLeft");
        for bad in ["", "Ctrl+", "Ctrl+Alt", "Shift+A", "K", "Hyper+K", "Ctrl++"] {
            assert!(
                matches!(normalize(bad), Err(Error::InvalidAccelerator(_))),
                "{bad:?} aurait dû être refusé"
            );
        }
    }

    #[test]
    fn avertissement_altgr() {
        assert!(altgr_warning("Ctrl+Alt+4").unwrap().contains('{'));
        assert!(altgr_warning("alt+ctrl+e").unwrap().contains('€'));
        assert_eq!(altgr_warning("Ctrl+Alt+Shift+4"), None);
        assert_eq!(altgr_warning("Ctrl+Alt+F4"), None);
        assert_eq!(altgr_warning("Ctrl+Alt+S"), None);
    }

    #[test]
    fn modification_avec_detection_des_conflits() {
        let none = ShortcutOverrides::new();
        let o = with_override(&none, "stop", Some("ctrl+shift+x")).unwrap();
        assert_eq!(o.get("stop"), Some(&Some("Ctrl+Shift+X".into())));

        // Déjà pris par une autre action, quelle que soit l'écriture.
        let err = with_override(&o, "resumeLast", Some("Shift+Ctrl+X")).unwrap_err();
        assert!(matches!(&err, Error::ShortcutConflict { label, .. } if label.contains("Arrêter")));
        let err = with_override(&none, "stop", Some("Ctrl+Alt+F1")).unwrap_err();
        assert!(err.to_string().contains("favori n° 1"));

        // Réattribuer sa propre combinaison ou revenir au défaut efface la personnalisation.
        let back = with_override(&o, "stop", Some("Ctrl+Alt+S")).unwrap();
        assert!(back.is_empty());

        // Désactiver libère la combinaison pour une autre action.
        let freed = with_override(&none, "stop", None).unwrap();
        let o = with_override(&freed, "resumeLast", Some("Ctrl+Alt+S")).unwrap();
        assert_eq!(o.get("stop"), Some(&None));
        assert_eq!(o.get("resumeLast"), Some(&Some("Ctrl+Alt+S".into())));

        assert!(matches!(
            with_override(&none, "inconnu", None),
            Err(Error::UnknownShortcut(_))
        ));
    }
}
