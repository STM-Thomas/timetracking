use thiserror::Error;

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
}

pub type Result<T> = std::result::Result<T, Error>;
