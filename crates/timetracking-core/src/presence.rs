//! Détection des absences et rappels.
//!
//! L'application interroge régulièrement le système (session verrouillée ?
//! depuis combien de temps aucune touche n'a été frappée ni la souris
//! bougée ?) et transmet chaque relevé à un [`AwayTracker`]. Celui-ci repère
//! le début d'une absence et, au retour, renvoie la période passée loin du
//! PC, que l'on propose alors de retirer de l'activité en cours.

use chrono::{DateTime, Duration, Utc};
use serde::Serialize;

/// Relevé de l'état de la session.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Presence {
    /// Temps écoulé depuis la dernière action au clavier ou à la souris.
    pub idle: Duration,
    /// Session verrouillée (`Win+L`, écran de veille protégé…).
    pub locked: bool,
}

/// Période passée loin du PC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Away {
    /// Dernière action avant l'absence (ou verrouillage).
    pub from: DateTime<Utc>,
    /// Retour : première action après l'absence.
    pub to: DateTime<Utc>,
}

/// Au-delà de cet écart entre deux relevés, le PC était en veille (ou
/// l'application figée) : la reprise après veille est gérée par le signe de
/// vie, l'absence en cours est donc oubliée.
const MAX_GAP: Duration = Duration::minutes(2);

/// Suit les relevés successifs pour repérer les absences.
#[derive(Debug, Default)]
pub struct AwayTracker {
    since: Option<DateTime<Utc>>,
    last_seen: Option<DateTime<Utc>>,
}

impl AwayTracker {
    /// Début de l'absence en cours, s'il y en a une.
    pub fn away_since(&self) -> Option<DateTime<Utc>> {
        self.since
    }

    /// Oublie l'absence en cours.
    pub fn reset(&mut self) {
        self.since = None;
    }

    /// Prend en compte un relevé. Renvoie l'absence qui vient de se terminer
    /// si elle a duré au moins `threshold`.
    pub fn observe(
        &mut self,
        now: DateTime<Utc>,
        presence: Presence,
        threshold: Duration,
    ) -> Option<Away> {
        if self.last_seen.is_some_and(|last| now - last > MAX_GAP) {
            self.since = None;
        }
        self.last_seen = Some(now);

        let last_input = now - presence.idle.max(Duration::zero());
        if presence.locked || presence.idle >= threshold {
            self.since.get_or_insert(last_input);
            return None;
        }
        let from = self.since.take()?;
        let to = last_input.max(from);
        (to - from >= threshold).then_some(Away { from, to })
    }
}

/// Numéro du rappel à envoyer pour une activité en cours depuis `started`,
/// avec un rappel toutes les `every_hours` heures, si `sent` rappels ont déjà
/// été envoyés pour elle. `None` : rien à envoyer.
pub fn reminder_due(
    started: DateTime<Utc>,
    now: DateTime<Utc>,
    every_hours: u32,
    sent: u32,
) -> Option<u32> {
    if every_hours == 0 {
        return None;
    }
    let due = (now - started).num_minutes() / (i64::from(every_hours) * 60);
    let due = u32::try_from(due).ok()?;
    (due > sent).then_some(due)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(h: u32, m: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 17, h, m, 0).unwrap()
    }

    fn idle(minutes: i64) -> Presence {
        Presence {
            idle: Duration::minutes(minutes),
            locked: false,
        }
    }

    fn locked(minutes: i64) -> Presence {
        Presence {
            idle: Duration::minutes(minutes),
            locked: true,
        }
    }

    /// Relevés toutes les minutes de `from` à `to` (inclus), avec l'état
    /// donné par `presence(minute)`.
    fn run(
        tracker: &mut AwayTracker,
        from: DateTime<Utc>,
        to: DateTime<Utc>,
        presence: impl Fn(DateTime<Utc>) -> Presence,
    ) -> Vec<Away> {
        let mut found = Vec::new();
        let mut now = from;
        while now <= to {
            found.extend(tracker.observe(now, presence(now), Duration::minutes(10)));
            now += Duration::minutes(1);
        }
        found
    }

    #[test]
    fn une_inactivite_prolongee_est_une_absence() {
        let mut t = AwayTracker::default();
        // Dernière action à 12:00, retour à 12:45.
        let away = run(&mut t, at(11, 50), at(13, 0), |now| {
            if now < at(12, 45) {
                idle((now - at(12, 0)).num_minutes().max(0))
            } else {
                idle(0)
            }
        });
        assert_eq!(
            away,
            [Away {
                from: at(12, 0),
                to: at(12, 45)
            }]
        );
        assert_eq!(t.away_since(), None);
    }

    #[test]
    fn une_courte_pause_n_est_pas_une_absence() {
        let mut t = AwayTracker::default();
        let away = run(&mut t, at(12, 0), at(12, 20), |now| {
            idle(if now < at(12, 8) {
                (now - at(12, 0)).num_minutes()
            } else {
                0
            })
        });
        assert!(away.is_empty());
    }

    #[test]
    fn le_verrouillage_commence_l_absence_aussitot() {
        let mut t = AwayTracker::default();
        assert_eq!(t.observe(at(12, 0), locked(0), Duration::minutes(10)), None);
        assert_eq!(t.away_since(), Some(at(12, 0)));
        // Un verrouillage bref ne compte pas…
        assert_eq!(t.observe(at(12, 3), idle(0), Duration::minutes(10)), None);
        // … un long, si.
        t.observe(at(12, 10), locked(1), Duration::minutes(10));
        t.observe(at(12, 11), locked(2), Duration::minutes(10));
        assert_eq!(
            t.observe(at(12, 30), idle(0), Duration::minutes(10)),
            None,
            "écart de plus de 2 min entre deux relevés : veille, absence oubliée"
        );
        t.observe(at(13, 0), locked(0), Duration::minutes(10));
        for m in 1..=15 {
            assert_eq!(
                t.observe(at(13, m), locked(m.into()), Duration::minutes(10)),
                None
            );
        }
        assert_eq!(
            t.observe(at(13, 16), idle(0), Duration::minutes(10)),
            Some(Away {
                from: at(13, 0),
                to: at(13, 16)
            })
        );
    }

    #[test]
    fn rappels_successifs() {
        let start = at(8, 0);
        assert_eq!(reminder_due(start, at(10, 59), 3, 0), None);
        assert_eq!(reminder_due(start, at(11, 0), 3, 0), Some(1));
        assert_eq!(reminder_due(start, at(13, 0), 3, 1), None);
        assert_eq!(reminder_due(start, at(14, 0), 3, 1), Some(2));
        assert_eq!(reminder_due(start, at(14, 0), 0, 0), None);
    }
}
