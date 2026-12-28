//! Linux half of the desktop companion: X11 windows, Tesseract text and AT-SPI fields.
mod fill;
mod ocr;
mod x11;

use super::{Result, programs::executable};
pub use fill::fill;
pub use ocr::{languages, recognize};
use std::{env, process::Command};
pub use x11::{Source, focus, ready, select, windows};

pub fn wayland() -> bool {
    env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
        || env::var_os("XDG_SESSION_TYPE").is_some_and(|v| v == "wayland")
}

/// The shortcut library reports success without an X server and under Wayland, where no key
/// press would ever arrive.
pub fn shortcuts() -> Result<()> {
    if wayland() {
        return Err(
            "Wayland does not offer global shortcuts to apps. Log in with an X11 session to use them."
                .into(),
        );
    }
    x11::ready()
}

/// An icon that no panel shows cannot bring a hidden window back.
pub fn tray() -> Result<()> {
    let watched = || -> zbus::Result<bool> {
        zbus::blocking::Connection::session()?
            .call_method(
                Some("org.freedesktop.DBus"),
                "/org/freedesktop/DBus",
                Some("org.freedesktop.DBus"),
                "NameHasOwner",
                &("org.kde.StatusNotifierWatcher",),
            )?
            .body()
            .deserialize()
    };
    if watched().unwrap_or_default() || x11::tray() {
        Ok(())
    } else {
        Err("This desktop shows no system tray. GNOME needs its AppIndicator extension.".into())
    }
}

/// The names come from the Windows actions. Each maps to the first installed equivalent.
pub fn application(name: &str) -> Result<Command> {
    let candidates: &[&str] = match name {
        "calculator" => &[
            "gnome-calculator",
            "kcalc",
            "mate-calc",
            "galculator",
            "qalculate-gtk",
            "xcalc",
        ],
        "notepad" => &[
            "gnome-text-editor",
            "gedit",
            "kate",
            "kwrite",
            "xed",
            "pluma",
            "mousepad",
            "featherpad",
        ],
        "explorer" => {
            let mut command = opener()?;
            command.arg(env::home_dir().ok_or("Could not locate your home folder.")?);
            return Ok(command);
        }
        _ => return Err("Unknown application.".into()),
    };
    candidates
        .iter()
        .find_map(|name| executable(name))
        .map(Command::new)
        .ok_or_else(|| {
            format!(
                "No known {name} app is installed. Install {}.",
                candidates[0]
            )
        })
}

pub fn opener() -> Result<Command> {
    executable("xdg-open")
        .map(Command::new)
        .ok_or_else(|| "Install xdg-utils to open apps and folders.".into())
}

/// Whether the default keyring is locked. None without a keyring. Reading this never prompts.
pub fn keyring_locked() -> Option<bool> {
    use zbus::{
        blocking::Connection,
        zvariant::{OwnedObjectPath, OwnedValue},
    };
    let bus = Connection::session().ok()?;
    let name = Some("org.freedesktop.secrets");
    let reply = bus
        .call_method(
            name,
            "/org/freedesktop/secrets",
            Some("org.freedesktop.Secret.Service"),
            "ReadAlias",
            &("default",),
        )
        .ok()?;
    let collection: OwnedObjectPath = reply.body().deserialize().ok()?;
    if collection.as_str() == "/" {
        return None;
    }
    let reply = bus
        .call_method(
            name,
            &collection,
            Some("org.freedesktop.DBus.Properties"),
            "Get",
            &("org.freedesktop.Secret.Collection", "Locked"),
        )
        .ok()?;
    bool::try_from(reply.body().deserialize::<OwnedValue>().ok()?).ok()
}
