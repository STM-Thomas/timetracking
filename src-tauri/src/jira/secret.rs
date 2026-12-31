//! Jeton d'API JIRA : rangé dans le Gestionnaire d'identification Windows,
//! jamais dans la base (il ne doit se retrouver ni dans les sauvegardes ni
//! dans les exports).
//!
//! Hors Windows (développement, essais), il est gardé dans un fichier du
//! dossier des données, lisible par le seul utilisateur.

use std::path::Path;

#[cfg(windows)]
mod imp {
    use std::path::Path;

    const SERVICE: &str = "app.timetracking.desktop";
    const USER: &str = "jira-api-token";

    fn entry() -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, USER).map_err(|e| e.to_string())
    }

    pub fn get(_dir: &Path) -> Result<Option<String>, String> {
        match entry()?.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn set(_dir: &Path, token: &str) -> Result<(), String> {
        entry()?.set_password(token).map_err(|e| e.to_string())
    }

    pub fn delete(_dir: &Path) -> Result<(), String> {
        match entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::io::{ErrorKind, Write};
    use std::path::{Path, PathBuf};

    const FILE: &str = "jira-token";

    fn path(dir: &Path) -> PathBuf {
        dir.join(FILE)
    }

    pub fn get(dir: &Path) -> Result<Option<String>, String> {
        match std::fs::read_to_string(path(dir)) {
            Ok(token) => Ok(Some(token.trim().to_string()).filter(|t| !t.is_empty())),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn set(dir: &Path, token: &str) -> Result<(), String> {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(path(dir)).map_err(|e| e.to_string())?;
        file.write_all(token.as_bytes()).map_err(|e| e.to_string())
    }

    pub fn delete(dir: &Path) -> Result<(), String> {
        match std::fs::remove_file(path(dir)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// Jeton enregistré, s'il y en a un. `dir` : dossier des données (utilisé
/// hors Windows seulement).
pub fn get(dir: &Path) -> Result<Option<String>, String> {
    imp::get(dir).map_err(|e| format!("lecture du jeton JIRA impossible : {e}"))
}

pub fn set(dir: &Path, token: &str) -> Result<(), String> {
    imp::set(dir, token).map_err(|e| format!("enregistrement du jeton JIRA impossible : {e}"))
}

pub fn delete(dir: &Path) -> Result<(), String> {
    imp::delete(dir).map_err(|e| format!("suppression du jeton JIRA impossible : {e}"))
}

#[cfg(all(test, not(windows)))]
mod tests {
    #[test]
    fn enregistre_lit_et_supprime() {
        let dir = tempfile_dir();
        assert_eq!(super::get(&dir).unwrap(), None);
        super::set(&dir, "secret").unwrap();
        assert_eq!(super::get(&dir).unwrap().as_deref(), Some("secret"));
        super::delete(&dir).unwrap();
        super::delete(&dir).unwrap();
        assert_eq!(super::get(&dir).unwrap(), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn tempfile_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("tt-secret-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }
}
