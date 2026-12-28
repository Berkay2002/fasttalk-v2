#[cfg(windows)]
use super::capture::{self, Target};
#[cfg(not(windows))]
use super::os;
use super::{Desktop, Result, message};
use serde::Deserialize;
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
use std::{path::PathBuf, process::Command};
use tauri::{AppHandle, Manager, State};
#[cfg(windows)]
use windows::{
    Win32::{
        System::{Com::*, Variant::VARIANT},
        UI::Accessibility::*,
    },
    core::BSTR,
};

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Action {
    Open { app: String },
    Folder { folder: String },
    Search { query: String },
    Fill { field: String, value: String },
}

#[cfg(windows)]
fn application(name: &str) -> Result<&'static str> {
    match name {
        "calculator" => Ok("System32/calc.exe"),
        "notepad" => Ok("System32/notepad.exe"),
        "explorer" => Ok("explorer.exe"),
        _ => Err("Unknown application.".into()),
    }
}
fn check_field(field: &str, value: &str) -> Result<()> {
    if field.trim().is_empty()
        || value.trim().is_empty()
        || field.len() > 80
        || value.len() > 240
        || field.chars().chain(value.chars()).any(char::is_control)
        || [
            "password",
            "pin",
            "token",
            "card",
            "secret",
            "security",
            "code",
            "payment",
            "lösenord",
            "passphrase",
            "cvv",
            "credential",
            "otp",
        ]
        .iter()
        .any(|k| field.to_lowercase().contains(k))
    {
        return Err("Use a short, non-sensitive field name and a single line of text.".into());
    }
    Ok(())
}

#[cfg(windows)]
fn fill(
    target: &Target,
    field: &str,
    value: &str,
    still_active: impl Fn() -> bool,
) -> Result<String> {
    check_field(field, value)?;
    let _apartment = capture::Apartment::new().map_err(message)?;
    let resolve = || {
        capture::resolve(&target.id)
            .filter(|(_, t)| t == target)
            .map(|p| p.0)
            .ok_or("That window changed.")
    };
    let hwnd = resolve()?;
    // Use the named control directly. Never type into the foreground window
    // or fall back to keystrokes, clipboard operations or a form submission.
    unsafe {
        let ui: IUIAutomation =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(message)?;
        let root = ui.ElementFromHandle(hwnd).map_err(message)?;
        let edits = ui
            .CreatePropertyCondition(
                UIA_ControlTypePropertyId,
                &VARIANT::from(UIA_EditControlTypeId.0),
            )
            .map_err(message)?;
        let fields = root
            .FindAll(TreeScope_Descendants, &edits)
            .map_err(message)?;
        let count = fields.Length().map_err(message)?;
        if count > 120 {
            return Err("Too many fields to safely identify the target.".into());
        }
        let mut matched = None;
        for i in 0..count {
            let item = fields.GetElement(i).map_err(message)?;
            if item
                .CurrentName()
                .map_err(message)?
                .to_string()
                .trim()
                .eq_ignore_ascii_case(field)
                && !item.CurrentIsOffscreen().map_err(message)?.as_bool()
            {
                if matched.is_some() {
                    return Err("Multiple fields have that name.".into());
                }
                matched = Some(item);
            }
        }
        let item = matched.ok_or("No visible editable field with that exact accessible name.")?;
        if item.CurrentIsPassword().map_err(message)?.as_bool()
            || !item.CurrentIsEnabled().map_err(message)?.as_bool()
        {
            return Err("Protected or disabled field.".into());
        }
        let pattern: IUIAutomationValuePattern = item
            .GetCurrentPatternAs(UIA_ValuePatternId)
            .map_err(message)?;
        if pattern.CurrentIsReadOnly().map_err(message)?.as_bool()
            || !pattern.CurrentValue().map_err(message)?.is_empty()
        {
            return Err("Only empty writable fields can be filled.".into());
        }
        if resolve()? != hwnd || !still_active() {
            return Err("Session or view changed.".into());
        }
        pattern.SetValue(&BSTR::from(value)).map_err(message)?;
        // Chromium updates its accessibility cache asynchronously. Never repeat the write.
        for _ in 0..24 {
            if pattern.CurrentValue().map_err(message)?.to_string() == value {
                return Ok(format!("Filled {field}. No submit command sent."));
            }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
    }
    Err("The app did not confirm the value. Check the field.".into())
}

#[cfg(not(windows))]
use os::fill;

/// Hidden and system files, and links that could lead outside the folder.
fn skip(entry: &std::fs::DirEntry, meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        let _ = entry;
        meta.file_attributes() & (0x400 | 0x2 | 0x4) != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink() || entry.file_name().as_encoded_bytes().starts_with(b".")
    }
}

fn search(root: PathBuf, query: &str) -> Result<String> {
    let needle = query.trim().to_lowercase();
    if needle.len() < 2 || needle.len() > 100 {
        return Err("Search for 2–100 characters.".into());
    }
    let mut pending = vec![(root.clone(), 0)];
    let mut results = Vec::new();
    let mut scanned = 0;
    let mut skipped = false;
    'dirs: while let Some((dir, depth)) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(dir) else {
            skipped = true;
            continue;
        };
        for entry in entries.flatten() {
            scanned += 1;
            if scanned > 5000 || results.len() >= 8 {
                skipped = true;
                break 'dirs;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if skip(&entry, &meta) {
                continue;
            }
            if meta.is_dir() {
                if depth < 5 {
                    pending.push((entry.path(), depth + 1))
                } else {
                    skipped = true
                }
            } else if entry
                .file_name()
                .to_string_lossy()
                .to_lowercase()
                .contains(&needle)
            {
                let path = entry.path();
                results.push(
                    path.strip_prefix(&root)
                        .unwrap_or(&path)
                        .display()
                        .to_string(),
                );
            }
        }
    }
    if results.is_empty() {
        results.push("No matching filenames found in the folders checked.".into())
    }
    if skipped {
        results.push("Partial results · search limit or inaccessible folder.".into())
    }
    Ok(results.join("\n"))
}

fn start(mut command: Command) -> Result<()> {
    #[cfg(not(windows))]
    super::programs::as_user(&mut command);
    let child = command.spawn().map_err(message)?;
    // Unix keeps a finished child as a zombie until its parent collects it.
    #[cfg(not(windows))]
    std::thread::spawn({
        let mut child = child;
        move || child.wait()
    });
    #[cfg(windows)]
    drop(child);
    Ok(())
}

#[tauri::command]
pub async fn desktop_action(
    app: AppHandle,
    desktop: State<'_, Desktop>,
    key: String,
    seq: u64,
    action: Action,
) -> Result<String> {
    let target = {
        let guard = desktop.session.lock().map_err(message)?;
        let session = guard
            .as_ref()
            .filter(|s| s.key == key)
            .ok_or("Session ended.")?;
        let state = session.evidence.lock().map_err(message)?;
        state
            .latest
            .as_ref()
            .filter(|f| f.seq == seq)
            .ok_or("View changed. Ask again.")?
            .target
            .clone()
    };
    tokio::task::spawn_blocking(move || {
        let active = || {
            app.state::<Desktop>().session.lock().is_ok_and(|s| {
                s.as_ref().is_some_and(|s| {
                    s.key == key
                        && s.evidence
                            .lock()
                            .is_ok_and(|e| e.latest.as_ref().is_some_and(|f| f.seq == seq))
                })
            })
        };
        if !active() {
            return Err("View changed.".into());
        }
        #[cfg(windows)]
        let launch = |name: &str| -> Result<Command> {
            let root = std::env::var_os("SystemRoot").ok_or("Could not locate Windows.")?;
            Ok(Command::new(PathBuf::from(root).join(application(name)?)))
        };
        #[cfg(not(windows))]
        let launch = os::application;
        match action {
            Action::Open { app: name } => {
                start(launch(&name)?)?;
                Ok(format!("Requested {name}."))
            }
            Action::Folder { folder } => {
                let path = match folder.as_str() {
                    "documents" => app.path().document_dir(),
                    "downloads" => app.path().download_dir(),
                    "desktop" => app.path().desktop_dir(),
                    _ => return Err("Unknown folder.".into()),
                }
                .map_err(|_| format!("This account has no {folder} folder."))?;
                #[cfg(windows)]
                let mut opener = launch("explorer")?;
                #[cfg(not(windows))]
                let mut opener = os::opener()?;
                opener.arg(path);
                start(opener)?;
                Ok(format!("Requested the {folder} folder."))
            }
            Action::Search { query } => {
                let documents = app.path().document_dir();
                search(
                    documents.map_err(|_| "This account has no documents folder.")?,
                    &query,
                )
            }
            Action::Fill { field, value } => {
                #[cfg(not(windows))]
                check_field(&field, &value)?;
                fill(&target, &field, &value, active)
            }
        }
    })
    .await
    .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn actions_are_bounded() {
        #[cfg(windows)]
        assert!(application("notepad").is_ok());
        #[cfg(not(windows))]
        use os::application;
        assert!(application("cmd.exe").is_err());
        assert!(check_field("Name", "Jo").is_ok());
        for label in ["Password", "PIN", "Card number", "Security code"] {
            assert!(check_field(label, "42").is_err())
        }
        assert!(check_field("Name", "Jo\nsubmit").is_err());
    }
    #[test]
    fn only_filenames_are_searched() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/desktop");
        assert!(
            search(dir.clone(), "actions.rs")
                .unwrap()
                .contains("actions.rs")
        );
        assert!(
            !search(dir, "only_filenames_are_searched")
                .unwrap()
                .contains("actions.rs")
        );
    }
}
