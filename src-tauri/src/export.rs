//! Export du tableau : choix du fichier, écriture, ouverture dans Excel.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use timetracking_core::export::{self, Document};

use crate::state::{AppState, lock};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportFormat {
    Csv,
    Xlsx,
}

impl ExportFormat {
    fn extension(self) -> &'static str {
        match self {
            Self::Csv => "csv",
            Self::Xlsx => "xlsx",
        }
    }

    fn filter_name(self) -> &'static str {
        match self {
            Self::Csv => "CSV (séparateur point-virgule)",
            Self::Xlsx => "Classeur Excel",
        }
    }

    fn encode(self, document: &Document) -> Result<Vec<u8>, String> {
        match self {
            Self::Csv => document
                .sheets
                .first()
                .map(export::to_csv)
                .ok_or_else(|| "rien à exporter".to_string()),
            Self::Xlsx => export::to_xlsx(document).map_err(|e| e.to_string()),
        }
    }
}

/// Chemin avec l'extension du format, si l'utilisateur l'a retirée.
fn with_extension(mut path: PathBuf, format: ExportFormat) -> PathBuf {
    if path.extension().is_none() {
        path.set_extension(format.extension());
    }
    path
}

fn write_error(path: &Path, e: &std::io::Error) -> String {
    let name = path.file_name().map_or_else(
        || path.display().to_string(),
        |n| n.to_string_lossy().into(),
    );
    match e.kind() {
        // Sous Windows, un fichier ouvert dans Excel est verrouillé.
        ErrorKind::PermissionDenied => format!(
            "impossible d'enregistrer « {name} » : le fichier est peut-être ouvert dans Excel, \
             ou le dossier est protégé"
        ),
        _ => format!("impossible d'enregistrer « {name} » : {e}"),
    }
}

/// Demande où enregistrer le tableau et l'écrit. Renvoie le chemin choisi,
/// ou `None` si l'utilisateur a annulé.
///
/// Commande asynchrone : la boîte de dialogue ne doit pas bloquer le fil
/// principal de l'application.
#[tauri::command]
pub async fn export_table(
    window: WebviewWindow,
    state: State<'_, AppState>,
    format: ExportFormat,
    file_name: String,
    document: Document,
) -> Result<Option<String>, String> {
    let bytes = format.encode(&document)?;
    let chosen = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Exporter le tableau")
        .set_file_name(file_name)
        .add_filter(format.filter_name(), &[format.extension()])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = with_extension(chosen.into_path().map_err(|e| e.to_string())?, format);
    std::fs::write(&path, bytes).map_err(|e| write_error(&path, &e))?;
    log::info!("export : {}", path.display());
    *lock(&state.last_export) = Some(path.clone());
    Ok(Some(path.display().to_string()))
}

/// Ouvre le dernier fichier exporté avec l'application associée (Excel).
#[tauri::command]
pub fn open_last_export(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let path = lock(&state.last_export)
        .clone()
        .ok_or_else(|| "aucun fichier exporté".to_string())?;
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ajoute_l_extension_manquante() {
        let p = with_extension(PathBuf::from("temps"), ExportFormat::Xlsx);
        assert_eq!(p, PathBuf::from("temps.xlsx"));
        let p = with_extension(PathBuf::from("temps.txt"), ExportFormat::Csv);
        assert_eq!(p, PathBuf::from("temps.txt"));
    }

    #[test]
    fn message_si_le_fichier_est_verrouille() {
        let e = std::io::Error::from(ErrorKind::PermissionDenied);
        let msg = write_error(Path::new("/tmp/temps.csv"), &e);
        assert!(
            msg.starts_with("impossible d'enregistrer « temps.csv »"),
            "{msg}"
        );
        assert!(msg.contains("Excel"));
    }
}
