//! Options générales de l'application : apparence, détection des absences,
//! notifications et sauvegardes.
//!
//! Elles sont enregistrées ensemble, en JSON, dans le réglage `options`. Une
//! option absente du JSON (ajoutée par une version plus récente, ou jamais
//! modifiée) prend sa valeur par défaut.

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

/// Thème de l'interface.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    /// Suit le réglage de Windows (clair ou sombre).
    #[default]
    System,
    Light,
    Dark,
}

/// Bornes des valeurs numériques.
pub const AWAY_MINUTES: (u32, u32) = (1, 240);
pub const REMINDER_HOURS: (u32, u32) = (0, 12);
pub const BACKUP_KEEP: (u32, u32) = (1, 365);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    pub theme: Theme,
    /// Proposer de retirer le temps passé loin du PC (session verrouillée ou
    /// aucune activité du clavier et de la souris).
    pub away_enabled: bool,
    /// Durée d'inactivité, en minutes, à partir de laquelle on est « absent ».
    pub away_minutes: u32,
    /// Notification Windows quand l'activité change depuis un raccourci
    /// global, le lanceur ou le menu de l'icône.
    pub notify_on_switch: bool,
    /// Rappel « Toujours sur X ? » toutes les N heures d'une même activité
    /// (0 : jamais).
    pub reminder_hours: u32,
    /// Nombre de sauvegardes quotidiennes conservées.
    pub backup_keep: u32,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            theme: Theme::System,
            away_enabled: true,
            away_minutes: 10,
            notify_on_switch: false,
            reminder_hours: 0,
            backup_keep: 14,
        }
    }
}

fn within(value: u32, (min, max): (u32, u32)) -> bool {
    (min..=max).contains(&value)
}

impl Options {
    /// Vérifie que les valeurs sont dans leurs bornes.
    pub fn validate(&self) -> Result<()> {
        if !within(self.away_minutes, AWAY_MINUTES) {
            return Err(Error::InvalidOption(
                "la durée d'absence doit être comprise entre 1 et 240 minutes",
            ));
        }
        if !within(self.reminder_hours, REMINDER_HOURS) {
            return Err(Error::InvalidOption(
                "l'intervalle de rappel doit être compris entre 0 et 12 heures",
            ));
        }
        if !within(self.backup_keep, BACKUP_KEEP) {
            return Err(Error::InvalidOption(
                "le nombre de sauvegardes conservées doit être compris entre 1 et 365",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn les_options_absentes_prennent_leur_valeur_par_defaut() {
        let options: Options = serde_json::from_str(r#"{"theme":"dark","inconnue":1}"#).unwrap();
        assert_eq!(
            options,
            Options {
                theme: Theme::Dark,
                ..Options::default()
            }
        );
    }

    #[test]
    fn refuse_les_valeurs_hors_bornes() {
        let ok = Options::default();
        assert!(ok.validate().is_ok());
        for bad in [
            Options {
                away_minutes: 0,
                ..ok.clone()
            },
            Options {
                reminder_hours: 13,
                ..ok.clone()
            },
            Options {
                backup_keep: 0,
                ..ok.clone()
            },
        ] {
            assert!(matches!(bad.validate(), Err(Error::InvalidOption(_))));
        }
    }
}
