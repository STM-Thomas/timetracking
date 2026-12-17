//! Conversion des dates vers et depuis la base.
//!
//! Format stocké : `2026-12-17T08:30:00.000Z` (UTC, millisecondes). Il a une
//! longueur fixe, donc l'ordre alphabétique est aussi l'ordre chronologique,
//! ce qui permet de trier et de filtrer directement en SQL.

use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::Row;
use rusqlite::types::Type;

pub fn to_db(dt: DateTime<Utc>) -> String {
    dt.to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Ramène une date à la milliseconde, la précision stockée.
pub fn truncate(dt: DateTime<Utc>) -> DateTime<Utc> {
    DateTime::from_timestamp_millis(dt.timestamp_millis()).unwrap_or(dt)
}

fn parse(idx: usize, s: &str) -> rusqlite::Result<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s)
        .map(|d| d.with_timezone(&Utc))
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(idx, Type::Text, Box::new(e)))
}

pub fn get(row: &Row<'_>, idx: usize) -> rusqlite::Result<DateTime<Utc>> {
    parse(idx, &row.get::<_, String>(idx)?)
}

pub fn get_opt(row: &Row<'_>, idx: usize) -> rusqlite::Result<Option<DateTime<Utc>>> {
    row.get::<_, Option<String>>(idx)?
        .map(|s| parse(idx, &s))
        .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn format_fixe_et_triable() {
        let a = Utc.with_ymd_and_hms(2026, 1, 2, 3, 4, 5).unwrap();
        assert_eq!(to_db(a), "2026-01-02T03:04:05.000Z");
        let b = a + chrono::Duration::milliseconds(1);
        assert!(to_db(a) < to_db(b));
    }

    #[test]
    fn tronque_a_la_milliseconde() {
        let dt = Utc.timestamp_opt(1_700_000_000, 123_456_789).unwrap();
        assert_eq!(truncate(dt).timestamp_subsec_nanos(), 123_000_000);
    }
}
