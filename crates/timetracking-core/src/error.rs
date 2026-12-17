use thiserror::Error;

use crate::model::EntryWithActivity;

/// Erreurs métier, avec des messages directement affichables à l'utilisateur.
#[derive(Debug, Error)]
pub enum Error {
    #[error("erreur de base de données : {0}")]
    Db(#[from] rusqlite::Error),

    #[error("le nom de l'activité est obligatoire")]
    EmptyName,

    #[error("une activité nommée « {0} » existe déjà")]
    DuplicateName(String),

    #[error("activité introuvable (n° {0})")]
    ActivityNotFound(i64),

    #[error("créneau introuvable (n° {0})")]
    EntryNotFound(i64),

    #[error("aucun favori en position {0}")]
    NoFavorite(usize),

    #[error("aucune activité à reprendre")]
    NothingToResume,

    #[error("l'heure de fin doit être postérieure au début de l'activité ({0})")]
    InvalidEnd(String),

    #[error("la base de données a été créée par une version plus récente de TimeTracking")]
    NewerSchema,

    #[error("réglage « {0} » invalide")]
    InvalidSetting(String),

    #[error("{} chevauche{} ce créneau", conflicts_label(.0.len()), if .0.len() > 1 { "nt" } else { "" })]
    Overlap(Vec<EntryWithActivity>),

    #[error("l'heure de fin doit être postérieure à l'heure de début")]
    InvalidRange,

    #[error("l'heure de fin est obligatoire")]
    MissingEnd,

    #[error("un créneau ne peut pas se situer dans le futur")]
    InFuture,

    #[error("un créneau terminé ne peut pas être remis en cours")]
    CannotReopen,

    #[error("l'heure de scission doit se trouver à l'intérieur du créneau")]
    InvalidSplit,

    #[error("échec de la création du fichier Excel : {0}")]
    Export(String),
}

fn conflicts_label(count: usize) -> String {
    if count > 1 {
        format!("{count} autres créneaux")
    } else {
        "un autre créneau".into()
    }
}

pub type Result<T> = std::result::Result<T, Error>;
