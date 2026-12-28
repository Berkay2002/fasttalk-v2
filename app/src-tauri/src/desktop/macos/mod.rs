//! macOS half of the desktop companion: Quartz windows, Vision text and Accessibility fields.
mod accessibility;
mod ocr;
mod quartz;

use super::Result;
pub use accessibility::{fill, trusted};
pub use ocr::{languages, recognize};
pub use quartz::{Source, focus, ready, request_access, select, windows};
use std::process::Command;

pub fn shortcuts() -> Result<()> {
    Ok(())
}

/// The names come from the Windows actions.
pub fn application(name: &str) -> Result<Command> {
    let mut command = opener()?;
    match name {
        "calculator" => command.args(["-a", "Calculator"]),
        "notepad" => command.args(["-a", "TextEdit"]),
        "explorer" => command.args(["-a", "Finder"]),
        _ => return Err("Unknown application.".into()),
    };
    Ok(command)
}

pub fn opener() -> Result<Command> {
    Ok(Command::new("/usr/bin/open"))
}
