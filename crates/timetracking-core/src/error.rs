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

    #[error("« {0} » n'est pas une couleur valide")]
    InvalidColor(String),

    #[error("l'activité « {0} » est archivée")]
    Archived(String),

    #[error(
        "l'activité « {name} » a {count} créneau{} : elle ne peut pas être supprimée (archivez-la ou fusionnez-la plutôt)",
        if *.count > 1 { "x" } else { "" }
    )]
    ActivityInUse { name: String, count: i64 },

    #[error("choisissez au moins une autre activité à fusionner")]
    NothingToMerge,

    #[error("une activité ne peut pas être fusionnée avec elle-même")]
    MergeIntoItself,

    #[error(
        "l'adresse JIRA doit commencer par http:// ou https:// (ex. https://jira.entreprise.fr)"
    )]
    InvalidJiraUrl,

    #[error("aucune adresse JIRA n'est configurée (voir Réglages)")]
    JiraNotConfigured,

    #[error("« {0} » n'est pas une référence JIRA")]
    InvalidJiraKey(String),

    #[error("raccourci inconnu : {0}")]
    UnknownShortcut(String),

    #[error("combinaison invalide : {0}")]
    InvalidAccelerator(String),

    #[error("{accelerator} est déjà utilisé pour « {label} »")]
    ShortcutConflict { accelerator: String, label: String },

    #[error("{0}")]
    InvalidOption(&'static str),

    #[error("erreur de fichier : {0}")]
    Io(#[from] std::io::Error),

    #[error("ce fichier n'est pas une sauvegarde de TimeTracking")]
    NotABackup,

    #[error("ce créneau n'est plus en cours")]
    NotRunning,

    #[error("« {0} » n'est pas une adresse e-mail valide")]
    InvalidEmail(String),

    #[error("worklog JIRA introuvable (n° {0})")]
    WorklogNotFound(i64),
}

fn conflicts_label(count: usize) -> String {
    if count > 1 {
        format!("{count} autres créneaux")
    } else {
        "un autre créneau".into()
    }
}

pub type Result<T> = std::result::Result<T, Error>;
