use chrono::{DateTime, Utc};
use serde::Serialize;

/// Une activité réutilisable : ticket JIRA ou tâche générique.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    /// Référence JIRA détectée dans le nom (ex. `IVLIS-123`).
    pub jira_key: Option<String>,
    /// Ticket JIRA associé à la main, prioritaire sur `jira_key` pour l'envoi
    /// des temps (ex. « Support client V2 » → `IVLIS-456`).
    pub ticket: Option<String>,
    /// Position dans les favoris (1 = premier), `None` si ce n'est pas un favori.
    pub favorite_rank: Option<i64>,
    pub color: Option<String>,
    pub archived: bool,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
}

impl Activity {
    pub fn is_favorite(&self) -> bool {
        self.favorite_rank.is_some()
    }
}

/// Un créneau de temps passé sur une activité.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeEntry {
    pub id: i64,
    pub activity_id: i64,
    pub started_at: DateTime<Utc>,
    /// `None` tant que le créneau est en cours.
    pub ended_at: Option<DateTime<Utc>>,
    /// Note propre à ce créneau.
    pub note: Option<String>,
    /// Ticket JIRA associé à ce seul créneau, prioritaire sur celui de
    /// l'activité.
    pub ticket: Option<String>,
}

impl EntryWithActivity {
    /// Ticket sur lequel envoyer le temps de ce créneau : celui du créneau,
    /// sinon celui associé à l'activité, sinon la référence de son nom.
    pub fn worklog_key(&self) -> Option<&str> {
        self.entry
            .ticket
            .as_deref()
            .or(self.activity.ticket.as_deref())
            .or(self.activity.jira_key.as_deref())
    }
}

/// Un créneau accompagné de son activité, pour l'affichage.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryWithActivity {
    pub entry: TimeEntry,
    pub activity: Activity,
}

/// Activité restée « en cours » alors que l'application ne tournait plus
/// (PC éteint, plantage, mise en veille).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recovery {
    pub running: EntryWithActivity,
    /// Dernier instant où l'application était active : heure de fin proposée.
    pub last_seen_at: DateTime<Utc>,
}
