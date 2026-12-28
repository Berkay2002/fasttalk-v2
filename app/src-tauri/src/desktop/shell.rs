use super::{AppState, Desktop, Result, message};
use tauri::{
    AppHandle, Emitter, Manager, State,
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows::Win32::{
    Foundation::{HLOCAL, LocalFree},
    Security::Cryptography::*,
};
use winreg::{RegKey, enums::*};

pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn stop(app: &AppHandle) {
    let desktop = app.state::<Desktop>();
    if !desktop
        .session
        .lock()
        .is_ok_and(|session| session.is_some())
    {
        return;
    }
    let _ = desktop_push(app.clone(), false);
    desktop.stop();
    if let Some(tray) = app.tray_by_id("companion") {
        let _ = tray.set_tooltip(Some("FastTalk"));
    }
    let _ = app.emit("desktop-ended", ());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = super::super::conversation_stop(app.state()).await;
        let _ = super::super::audio_stop(app.state());
        let _ = super::super::runtime_stop(app.state()).await;
    });
}

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .text("show", "Open FastTalk")
        .text("stop", "Stop desktop session")
        .separator()
        .text("quit", "Quit FastTalk")
        .build()?;
    TrayIconBuilder::with_id("companion")
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("FastTalk")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show(app),
            "stop" => stop(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show(icon.app_handle())
            }
        })
        .build(app)?;
    if std::env::args().any(|a| a == "--tray") {
        app.get_webview_window("main").unwrap().hide()?;
    }
    Ok(())
}

#[tauri::command]
pub fn desktop_hide(window: tauri::WebviewWindow) -> Result<()> {
    window.hide().map_err(message)
}

#[tauri::command]
pub fn desktop_startup(enable: Option<bool>) -> Result<bool> {
    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            KEY_READ | if enable.is_some() { KEY_SET_VALUE } else { 0 },
        )
        .map_err(message)?;
    let value = format!(
        "\"{}\" --tray",
        std::env::current_exe().map_err(message)?.display()
    );
    let name = "FastTalkDesktop";
    let existing = key.get_value::<String, _>(name).unwrap_or_default();
    if let Some(enable) = enable {
        if !existing.is_empty() && existing != value {
            return Err("Another FastTalk installation owns startup.".into());
        }
        if enable {
            key.set_value(name, &value).map_err(message)?
        } else if !existing.is_empty() {
            key.delete_value(name).map_err(message)?
        }
    }
    Ok(key.get_value::<String, _>(name).ok().as_ref() == Some(&value))
}

const PUSH: &str = "Ctrl+Alt+Space";
#[tauri::command]
pub fn desktop_push(app: AppHandle, enable: bool) -> Result<()> {
    let shortcuts = app.global_shortcut();
    if shortcuts.is_registered(PUSH) {
        shortcuts.unregister(PUSH).map_err(message)?;
    }
    if !enable {
        return Ok(());
    }
    shortcuts
        .on_shortcut(PUSH, |app, _, event| {
            let down = event.state == ShortcutState::Pressed;
            let state = app.state::<AppState>();
            if let Ok(audio) = state.audio.lock()
                && let Some(engine) = audio.as_ref()
            {
                engine.set_muted(!down);
                let _ = app.emit("desktop-push", down);
            }
        })
        .map_err(|_| "Ctrl+Alt+Space is already in use.".to_string())
}

// Windows DPAPI binds the local notebook to this Windows user.
fn protect(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        if encrypt {
            CryptProtectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
        .map_err(message)?;
        let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(result)
    }
}

#[tauri::command]
pub fn desktop_memory(
    app: AppHandle,
    desktop: State<Desktop>,
    save: Option<String>,
) -> Result<Option<String>> {
    let _guard = desktop.notebook.lock().map_err(message)?;
    let dir = app.path().app_local_data_dir().map_err(message)?;
    std::fs::create_dir_all(&dir).map_err(message)?;
    let path = dir.join("companion.dpapi");
    let temp = dir.join("companion.new");
    if let Some(data) = save {
        if data.is_empty() {
            for p in [temp, path] {
                if p.exists() {
                    std::fs::remove_file(p).map_err(message)?;
                }
            }
        } else {
            if data.len() > 512 * 1024 {
                return Err("Memory is full.".into());
            }
            std::fs::write(&temp, protect(data.as_bytes(), true)?).map_err(message)?;
            std::fs::rename(temp, path).map_err(message)?;
        }
        return Ok(None);
    }
    if !path.exists() {
        return Ok(None);
    }
    let encrypted = std::fs::read(path).map_err(message)?;
    String::from_utf8(protect(&encrypted, false)?)
        .map(Some)
        .map_err(message)
}

#[cfg(test)]
mod tests {
    #[test]
    fn notebook_round_trip() {
        let text = b"project preferences";
        let encrypted = super::protect(text, true).unwrap();
        assert_ne!(encrypted, text);
        assert_eq!(super::protect(&encrypted, false).unwrap(), text);
    }
}
