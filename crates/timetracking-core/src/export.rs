//! Export d'un tableau en CSV (pour Excel en français) ou au format Excel.
//!
//! L'interface décrit le tableau tel qu'affiché (feuilles, colonnes, cellules
//! typées, en heure locale) ; ce module se charge uniquement de l'écrire.

use chrono::NaiveDate;
use rust_xlsxwriter::{Format, Workbook, Worksheet, XlsxError};
use serde::Deserialize;

use crate::error::{Error, Result};

/// Une cellule, avec son type pour qu'Excel puisse calculer dessus.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "t", content = "v", rename_all = "camelCase")]
pub enum Cell {
    Text(String),
    /// Jour (heure locale).
    Date(NaiveDate),
    /// Heure du jour en minutes depuis minuit ; 1440 représente 24:00.
    Time(u32),
    /// Durée en secondes.
    Duration(i64),
    Number(f64),
    Empty,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Column {
    pub header: String,
    /// Largeur dans Excel, en caractères.
    #[serde(default)]
    pub width: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    /// Nom de l'onglet Excel (31 caractères au plus).
    pub name: String,
    pub columns: Vec<Column>,
    pub rows: Vec<Vec<Cell>>,
    /// Ligne de total, mise en gras en bas du tableau.
    #[serde(default)]
    pub total: Option<Vec<Cell>>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub sheets: Vec<Sheet>,
}

// --------------------------------------------------------------------- CSV

const CSV_SEPARATOR: char = ';';

fn csv_text(text: &str) -> String {
    // Excel interpréterait comme une formule une cellule qui commence par `=`,
    // `+` ou `@` : une apostrophe initiale l'en empêche.
    let text = match text.chars().next() {
        Some('=' | '+' | '@') => format!("'{text}"),
        _ => text.to_string(),
    };
    if text.contains([CSV_SEPARATOR, '"', '\n', '\r']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text
    }
}

fn clock(minutes: i64) -> String {
    format!("{}:{:02}", minutes / 60, minutes % 60)
}

fn csv_cell(cell: &Cell) -> String {
    match cell {
        Cell::Text(text) => csv_text(text),
        Cell::Date(date) => date.format("%d/%m/%Y").to_string(),
        Cell::Time(minutes) => {
            let minutes = i64::from(*minutes);
            format!("{:02}:{:02}", minutes / 60, minutes % 60)
        }
        // Arrondi à la minute la plus proche, comme l'affichage.
        Cell::Duration(seconds) => clock((seconds + 30).div_euclid(60)),
        Cell::Number(n) => format!("{n:.2}").replace('.', ","),
        Cell::Empty => String::new(),
    }
}

fn csv_line(out: &mut String, cells: impl Iterator<Item = String>) {
    let line: Vec<String> = cells.collect();
    out.push_str(&line.join(&CSV_SEPARATOR.to_string()));
    out.push_str("\r\n");
}

/// CSV lisible directement par Excel en français : UTF-8 avec BOM,
/// séparateur `;`, virgule décimale, fins de ligne Windows.
pub fn to_csv(sheet: &Sheet) -> Vec<u8> {
    let mut out = String::from('\u{feff}');
    csv_line(&mut out, sheet.columns.iter().map(|c| csv_text(&c.header)));
    for row in sheet.rows.iter().chain(&sheet.total) {
        csv_line(&mut out, row.iter().map(csv_cell));
    }
    out.into_bytes()
}

// -------------------------------------------------------------------- Excel

/// Numéro de jour Excel (1900, avec son 29 février fictif compensé).
fn excel_day(date: NaiveDate) -> f64 {
    let epoch = NaiveDate::from_ymd_opt(1899, 12, 30).expect("date valide");
    (date - epoch).num_days() as f64
}

struct Formats {
    bold: bool,
    text: Format,
    date: Format,
    time: Format,
    duration: Format,
    number: Format,
}

impl Formats {
    fn new(bold: bool) -> Self {
        let base = if bold {
            Format::new().set_bold()
        } else {
            Format::new()
        };
        Self {
            bold,
            text: base.clone(),
            date: base.clone().set_num_format("dd/mm/yyyy"),
            time: base.clone().set_num_format("[hh]:mm"),
            duration: base.clone().set_num_format("[h]:mm"),
            number: base.set_num_format("0.00"),
        }
    }
}

fn write_row(
    ws: &mut Worksheet,
    row: u32,
    cells: &[Cell],
    f: &Formats,
) -> std::result::Result<(), XlsxError> {
    for (col, cell) in cells.iter().enumerate() {
        let col = u16::try_from(col).map_err(|_| XlsxError::RowColumnLimitError)?;
        match cell {
            Cell::Text(text) => {
                ws.write_string_with_format(row, col, text, &f.text)?;
            }
            Cell::Date(date) => {
                ws.write_number_with_format(row, col, excel_day(*date), &f.date)?;
            }
            Cell::Time(minutes) => {
                ws.write_number_with_format(row, col, f64::from(*minutes) / 1440.0, &f.time)?;
            }
            Cell::Duration(seconds) => {
                ws.write_number_with_format(row, col, *seconds as f64 / 86_400.0, &f.duration)?;
            }
            Cell::Number(n) => {
                ws.write_number_with_format(row, col, *n, &f.number)?;
            }
            // Une ligne de total reste en gras sur toute sa largeur.
            Cell::Empty if f.bold => {
                ws.write_blank(row, col, &f.text)?;
            }
            Cell::Empty => {}
        }
    }
    Ok(())
}

fn write_sheet(workbook: &mut Workbook, sheet: &Sheet) -> std::result::Result<(), XlsxError> {
    let ws = workbook.add_worksheet();
    ws.set_name(&sheet.name)?;
    let normal = Formats::new(false);
    let bold = Formats::new(true);

    for (col, column) in sheet.columns.iter().enumerate() {
        let col = u16::try_from(col).map_err(|_| XlsxError::RowColumnLimitError)?;
        ws.write_string_with_format(0, col, &column.header, &bold.text)?;
        if let Some(width) = column.width {
            ws.set_column_width(col, width)?;
        }
    }
    let mut row = 1;
    for cells in &sheet.rows {
        write_row(ws, row, cells, &normal)?;
        row += 1;
    }
    let last_col = u16::try_from(sheet.columns.len().saturating_sub(1)).unwrap_or(u16::MAX);
    if !sheet.columns.is_empty() {
        ws.autofilter(0, 0, row - 1, last_col)?;
    }
    if let Some(total) = &sheet.total {
        write_row(ws, row, total, &bold)?;
    }
    ws.set_freeze_panes(1, 0)?;
    Ok(())
}

/// Classeur Excel (`.xlsx`), une feuille par tableau.
pub fn to_xlsx(document: &Document) -> Result<Vec<u8>> {
    let mut workbook = Workbook::new();
    for sheet in &document.sheets {
        write_sheet(&mut workbook, sheet).map_err(|e| Error::Export(e.to_string()))?;
    }
    workbook
        .save_to_buffer()
        .map_err(|e| Error::Export(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    fn sheet() -> Sheet {
        Sheet {
            name: "Créneaux".into(),
            columns: [
                "Date",
                "Début",
                "Fin",
                "Durée",
                "Heures",
                "Activité",
                "Note",
            ]
            .map(|h| Column {
                header: h.into(),
                width: Some(12.0),
            })
            .to_vec(),
            rows: vec![
                vec![
                    Cell::Date(day(14)),
                    Cell::Time(9 * 60),
                    Cell::Time(11 * 60 + 30),
                    Cell::Duration(9000),
                    Cell::Number(2.5),
                    Cell::Text("IVLIS-123 export".into()),
                    Cell::Text("revue; avec \"l'équipe\"\nsuite".into()),
                ],
                vec![
                    Cell::Date(day(16)),
                    Cell::Time(22 * 60),
                    Cell::Time(1440),
                    Cell::Duration(7199),
                    Cell::Number(2.0),
                    Cell::Text("=SOMME(A1)".into()),
                    Cell::Empty,
                ],
            ],
            total: Some(vec![
                Cell::Text("Total".into()),
                Cell::Empty,
                Cell::Empty,
                Cell::Duration(16_199),
                Cell::Number(4.5),
                Cell::Empty,
                Cell::Empty,
            ]),
        }
    }

    #[test]
    fn csv_pour_excel_en_francais() {
        let csv = String::from_utf8(to_csv(&sheet())).unwrap();
        let expected = "\u{feff}Date;Début;Fin;Durée;Heures;Activité;Note\r\n\
            14/12/2026;09:00;11:30;2:30;2,50;IVLIS-123 export;\"revue; avec \"\"l'équipe\"\"\nsuite\"\r\n\
            16/12/2026;22:00;24:00;2:00;2,00;'=SOMME(A1);\r\n\
            Total;;;4:30;4,50;;\r\n";
        assert_eq!(csv, expected);
    }

    #[test]
    fn classeur_excel_valide() {
        let document = Document {
            sheets: vec![
                sheet(),
                Sheet {
                    name: "Par activité".into(),
                    columns: vec![Column {
                        header: "Activité".into(),
                        width: None,
                    }],
                    rows: vec![],
                    total: None,
                },
            ],
        };
        let bytes = to_xlsx(&document).unwrap();
        // Un fichier .xlsx est une archive zip.
        assert_eq!(&bytes[..2], b"PK");
        assert!(bytes.len() > 1000);
    }

    #[test]
    fn refuse_un_nom_de_feuille_invalide() {
        let mut bad = sheet();
        bad.name = "a/b".into();
        let err = to_xlsx(&Document { sheets: vec![bad] }).unwrap_err();
        assert!(matches!(err, Error::Export(_)));
    }

    #[test]
    fn jours_excel() {
        assert_eq!(
            excel_day(NaiveDate::from_ymd_opt(1900, 3, 1).unwrap()),
            61.0
        );
        assert_eq!(excel_day(day(17)), 46373.0);
    }

    #[test]
    fn lit_le_document_envoye_par_l_interface() {
        let json = r#"{"sheets":[{"name":"S","columns":[{"header":"Date"}],
            "rows":[[{"t":"date","v":"2026-12-17"},{"t":"time","v":540},
            {"t":"duration","v":60},{"t":"number","v":1.5},{"t":"text","v":"x"},{"t":"empty"}]]}]}"#;
        let doc: Document = serde_json::from_str(json).unwrap();
        assert_eq!(
            doc.sheets[0].rows[0],
            vec![
                Cell::Date(day(17)),
                Cell::Time(540),
                Cell::Duration(60),
                Cell::Number(1.5),
                Cell::Text("x".into()),
                Cell::Empty
            ]
        );
        assert_eq!(doc.sheets[0].total, None);
    }
}
