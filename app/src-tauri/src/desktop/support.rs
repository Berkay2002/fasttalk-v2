//! What works on this computer right now. Looks only: no model starts and nothing asks for access.
use super::{Desktop, Result, message, shell};
#[cfg(not(windows))]
use super::{capture, os};
use crate::{
    AppState,
    native::{NativeRuntime, VOICE_SETUP},
};
use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
pub struct Support {
    os: &'static str,
    features: Vec<Feature>,
}
#[derive(Serialize)]
struct Feature {
    id: &'static str,
    available: bool,
    detail: String,
}

/// Ok explains what provides a feature, Err what is missing and how to get it.
type Probe = Result<String>;

#[tauri::command]
pub async fn desktop_support(app: AppHandle) -> Result<Support> {
    tokio::task::spawn_blocking(move || Support {
        os: std::env::consts::OS,
        features: [
            ("capture", capture()),
            ("text", text()),
            ("vision", vision(&app)),
            ("voice", voice(&app)),
            ("actions", actions()),
            ("shortcut", shortcut(&app)),
            ("autostart", autostart(&app)),
            ("secrets", secrets()),
        ]
        .into_iter()
        .map(|(id, probe)| Feature {
            id,
            available: probe.is_ok(),
            detail: probe.unwrap_or_else(|missing| missing),
        })
        .collect(),
    })
    .await
    .map_err(message)
}

fn vision(app: &AppHandle) -> Probe {
    let state = app.state::<AppState>();
    let runtime = state.runtime.lock().map_err(message)?;
    NativeRuntime::vision_files(&app.state::<Desktop>().cache).map_err(message)?;
    let worker = runtime.worker("llm", "llama-server").map_err(message)?;
    if !worker.is_file() {
        return Err("llama-server is missing. Install FastTalk again.".into());
    }
    Ok("Qwen3-VL and llama-server are installed. The model loads with your first question.".into())
}

fn voice(app: &AppHandle) -> Probe {
    let state = app.state::<AppState>();
    let (profile, own_card) = {
        let runtime = state.runtime.lock().map_err(message)?;
        for (folder, name) in [("asr", "nemo-speech"), ("tts", "kokoro-worker")] {
            if !runtime.worker(folder, name).map_err(message)?.is_file() {
                return Err(format!("{name} is missing. Install FastTalk again."));
            }
        }
        #[cfg(target_os = "linux")]
        let speech = runtime.worker("asr", "nemo-speech").map_err(message)?;
        #[cfg(target_os = "linux")]
        let own_card = crate::native::speech_device(&speech).map_err(message)?.1;
        #[cfg(not(target_os = "linux"))]
        let own_card = true;
        (runtime.profile().clone(), own_card)
    };
    for model in [
        &profile.asr,
        &profile.fallback_tts,
        &profile.vad,
        &profile.turn_detector,
    ] {
        if !state.models.is_present(&model.group_id) {
            return Err(format!("Speech models are missing. Run {VOICE_SETUP}."));
        }
    }
    if !own_card {
        return Ok("Parakeet and Kokoro are installed. Without a separate graphics card they may lag behind you.".into());
    }
    Ok("Parakeet and Kokoro are installed. They load when you turn on the microphone.".into())
}

#[cfg(windows)]
fn capture() -> Probe {
    match windows::Graphics::Capture::GraphicsCaptureSession::IsSupported() {
        Ok(true) => Ok("Windows Graphics Capture shares one window at a time.".into()),
        _ => Err("This version of Windows cannot share a single window. Update Windows.".into()),
    }
}
#[cfg(target_os = "linux")]
fn capture() -> Probe {
    capture::ready()?;
    Ok(if os::wayland() {
        "Only apps running through XWayland can be shared, and private browser windows may not be recognised. Log in with an X11 session for the rest."
    } else {
        "X11 shares one window at a time. It cannot recognise every private browser window."
    }
    .into())
}
#[cfg(target_os = "macos")]
fn capture() -> Probe {
    capture::ready()?;
    Ok("Screen Recording is allowed. FastTalk shares one window at a time.".into())
}

#[cfg(windows)]
fn text() -> Probe {
    windows::Media::Ocr::OcrEngine::TryCreateFromUserProfileLanguages()
        .map(|_| "Windows reads the text in a shared window.".into())
        .map_err(|_| "Add text recognition for your language in Windows language settings.".into())
}
#[cfg(target_os = "linux")]
fn text() -> Probe {
    let languages = os::languages();
    if languages.is_empty() {
        return Err("Install tesseract-ocr to read text in a shared window.".into());
    }
    Ok(format!(
        "Tesseract reads the text in a shared window ({}).",
        languages.join(", ")
    ))
}
#[cfg(target_os = "macos")]
fn text() -> Probe {
    if os::languages().is_empty() {
        return Err("Text recognition needs macOS 14 or newer. Update macOS.".into());
    }
    Ok("Apple Vision reads the text in a shared window.".into())
}

#[cfg(windows)]
fn actions() -> Probe {
    Ok("FastTalk can highlight, open, search and fill after you confirm.".into())
}
#[cfg(target_os = "linux")]
fn actions() -> Probe {
    capture::ready()?;
    os::opener()?;
    Ok("FastTalk can highlight, open and search. Filling a field also needs the app's accessibility support.".into())
}
#[cfg(target_os = "macos")]
fn actions() -> Probe {
    if !os::trusted() {
        return Err("Opening and searching work. To highlight and fill, allow FastTalk in System Settings → Privacy & Security → Accessibility.".into());
    }
    Ok("FastTalk can highlight, open, search and fill after you confirm.".into())
}

fn shortcut(app: &AppHandle) -> Probe {
    #[cfg(not(windows))]
    os::shortcuts()?;
    if !app.state::<Desktop>().shortcut {
        return Err(
            "Another program uses Ctrl + Alt + Shift + X. Free it and restart FastTalk.".into(),
        );
    }
    Ok("Ctrl + Alt + Shift + X stops the session from any app.".into())
}

#[cfg(windows)]
fn autostart(_: &AppHandle) -> Probe {
    shell::desktop_startup(None)?;
    Ok("FastTalk can start in the tray when you sign in.".into())
}
#[cfg(not(windows))]
fn autostart(app: &AppHandle) -> Probe {
    shell::desktop_startup(app.clone(), None)?;
    Ok(match shell::tray(app) {
        Ok(()) => "FastTalk can start in the tray when you log in.".into(),
        Err(reason) => format!("FastTalk can start with its window open. {reason}"),
    })
}

#[cfg(windows)]
fn secrets() -> Probe {
    shell::protect(b"probe", true)?;
    Ok("Windows encrypts the notebook for your account.".into())
}
#[cfg(target_os = "linux")]
fn secrets() -> Probe {
    match os::keyring_locked() {
        Some(false) => Ok("Your login keyring holds the notebook key.".into()),
        Some(true) => {
            Ok("Your keyring is locked. It asks for its password when the notebook opens.".into())
        }
        None => {
            Err("No keyring answers. Install gnome-keyring or KWallet to save the notebook.".into())
        }
    }
}
#[cfg(target_os = "macos")]
fn secrets() -> Probe {
    match keyring::Entry::store_status() {
        Ok(()) => Ok("Your macOS keychain holds the notebook key.".into()),
        Err(error) => Err(format!("The macOS keychain is unavailable. {error}")),
    }
}
