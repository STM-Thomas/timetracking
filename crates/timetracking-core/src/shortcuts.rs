//! Raccourcis clavier globaux : actions disponibles et combinaisons par défaut.
//!
//! Les valeurs par défaut évitent `Ctrl+Alt+chiffre` : sur un clavier AZERTY,
//! `Ctrl+Alt` équivaut à `AltGr`, et `AltGr+chiffre` sert à taper `# { [ | \ @ ]`.

use std::collections::BTreeMap;

use serde::Serialize;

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
}
