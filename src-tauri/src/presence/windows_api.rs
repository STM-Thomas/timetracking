//! Relevés de présence sous Windows : inactivité du clavier et de la souris,
//! verrouillage de la session.

#![allow(unsafe_code)]

use std::time::Duration;

use windows_sys::Win32::System::RemoteDesktop::{
    WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK, WTSFreeMemory,
    WTSINFOEXW, WTSQuerySessionInformationW, WTSSessionInfoEx,
};
use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

/// Temps écoulé depuis la dernière action au clavier ou à la souris.
pub fn idle() -> Option<Duration> {
    let mut info = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    // SAFETY: `info` est une structure valide dont `cbSize` est renseigné,
    // comme l'exige GetLastInputInfo ; elle n'est utilisée qu'après l'appel.
    let ok = unsafe { GetLastInputInfo(&mut info) } != 0;
    if !ok {
        return None;
    }
    // SAFETY: fonction sans paramètre ni effet de bord.
    let now = unsafe { GetTickCount() };
    // Les deux compteurs reviennent à zéro tous les 49,7 jours.
    Some(Duration::from_millis(now.wrapping_sub(info.dwTime).into()))
}

/// Session verrouillée ? `None` si l'information n'est pas disponible.
pub fn locked() -> Option<bool> {
    let mut buffer: *mut u16 = std::ptr::null_mut();
    let mut bytes = 0u32;
    // SAFETY: les pointeurs de sortie sont valides ; en cas de succès, le
    // système alloue `buffer`, libéré plus bas par WTSFreeMemory.
    let ok = unsafe {
        WTSQuerySessionInformationW(
            WTS_CURRENT_SERVER_HANDLE,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut buffer,
            &mut bytes,
        )
    } != 0;
    if !ok || buffer.is_null() {
        return None;
    }
    let result = if bytes as usize >= size_of::<WTSINFOEXW>() {
        // SAFETY: pour WTSSessionInfoEx, le système renvoie une structure
        // WTSINFOEXW (taille vérifiée) ; le niveau 1 est le seul défini.
        let info = unsafe { &*(buffer as *const WTSINFOEXW) };
        (info.Level == 1).then(|| {
            // SAFETY: `Level == 1` : c'est la variante WTSInfoExLevel1 de l'union.
            let flags = unsafe { info.Data.WTSInfoExLevel1.SessionFlags };
            flags == WTS_SESSIONSTATE_LOCK as i32
        })
    } else {
        None
    };
    // SAFETY: `buffer` a été alloué par WTSQuerySessionInformationW.
    unsafe { WTSFreeMemory(buffer.cast()) };
    result
}
