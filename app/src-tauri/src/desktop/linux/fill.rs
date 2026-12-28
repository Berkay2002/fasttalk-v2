//! Fills one named, empty field through the AT-SPI accessibility bus. Never sends key strokes.
use super::super::{Result, message, view::Target};
use super::x11;
use std::time::Duration;
use zbus::{
    blocking::{Connection, connection::Builder},
    names::OwnedBusName,
    zvariant::{DynamicType, OwnedObjectPath, OwnedValue},
};

type Node = (OwnedBusName, OwnedObjectPath);
const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const TEXT: &str = "org.a11y.atspi.Text";
const EDITABLE: &str = "org.a11y.atspi.EditableText";
// Bit numbers of AtspiStateType.
const EDITABLE_STATE: u32 = 7;
const SENSITIVE: u32 = 24;
const SHOWING: u32 = 25;

fn bus() -> Result<Connection> {
    let missing = "Filling a field needs the desktop's accessibility service (at-spi2-core).";
    let session = Connection::session().map_err(|_| missing)?;
    let address: String = session
        .call_method(
            Some("org.a11y.Bus"),
            "/org/a11y/bus",
            Some("org.a11y.Bus"),
            "GetAddress",
            &(),
        )
        .and_then(|reply| reply.body().deserialize())
        .map_err(|_| missing)?;
    Builder::address(address.as_str())
        .and_then(|b| b.method_timeout(Duration::from_secs(3)).build())
        .map_err(message)
}

fn call<B>(
    bus: &Connection,
    node: &Node,
    interface: &str,
    method: &str,
    body: &B,
) -> zbus::Result<zbus::Message>
where
    B: serde::Serialize + DynamicType,
{
    bus.call_method(Some(&node.0), &node.1, Some(interface), method, body)
}

fn children(bus: &Connection, node: &Node) -> Vec<Node> {
    call(bus, node, ACCESSIBLE, "GetChildren", &())
        .and_then(|reply| reply.body().deserialize())
        .unwrap_or_default()
}

fn name(bus: &Connection, node: &Node) -> String {
    call(
        bus,
        node,
        "org.freedesktop.DBus.Properties",
        "Get",
        &(ACCESSIBLE, "Name"),
    )
    .and_then(|reply| {
        let value: OwnedValue = reply.body().deserialize()?;
        Ok(String::try_from(value)?)
    })
    .unwrap_or_default()
}

fn role(bus: &Connection, node: &Node) -> String {
    call(bus, node, ACCESSIBLE, "GetRoleName", &())
        .and_then(|reply| reply.body().deserialize())
        .unwrap_or_default()
}

fn states(bus: &Connection, node: &Node) -> Result<u32> {
    let words: Vec<u32> = call(bus, node, ACCESSIBLE, "GetState", &())
        .and_then(|reply| reply.body().deserialize())
        .map_err(message)?;
    Ok(words.first().copied().unwrap_or(0))
}

fn content(bus: &Connection, node: &Node) -> Result<String> {
    call(bus, node, TEXT, "GetText", &(0i32, -1i32))
        .and_then(|reply| reply.body().deserialize())
        .map_err(message)
}

/// The accessibility tree of the shared window: same process and same title.
fn window(bus: &Connection, target: &Target) -> Result<Node> {
    let pid = target
        .id
        .split_once('-')
        .and_then(|(_, pid)| pid.parse::<u32>().ok());
    let registry: Node = (
        "org.a11y.atspi.Registry".try_into().map_err(message)?,
        "/org/a11y/atspi/accessible/root"
            .try_into()
            .map_err(message)?,
    );
    let mut frames = children(bus, &registry)
        .into_iter()
        .filter(|app| {
            bus.call_method(
                Some("org.freedesktop.DBus"),
                "/org/freedesktop/DBus",
                Some("org.freedesktop.DBus"),
                "GetConnectionUnixProcessID",
                &(app.0.as_str(),),
            )
            .and_then(|reply| reply.body().deserialize::<u32>())
            .ok()
                == pid
        })
        .flat_map(|app| children(bus, &app))
        .filter(|frame| name(bus, frame) == target.title);
    match (frames.next(), frames.next()) {
        (Some(frame), None) => Ok(frame),
        (None, _) => Err("That app does not expose its fields to accessibility tools.".into()),
        _ => Err("Two windows of that app have the same title.".into()),
    }
}

pub fn fill(
    target: &Target,
    field: &str,
    value: &str,
    still_active: impl Fn() -> bool,
) -> Result<String> {
    let unchanged = || x11::windows().contains(target);
    if !unchanged() {
        return Err("That window changed.".into());
    }
    let bus = bus()?;
    let mut pending = vec![window(&bus, target)?];
    let mut matched = None;
    let mut visited = 0;
    while let Some(node) = pending.pop() {
        visited += 1;
        if visited > 4000 {
            return Err("Too many fields to safely identify the target.".into());
        }
        if name(&bus, &node).trim().eq_ignore_ascii_case(field) {
            let state = states(&bus, &node)?;
            let password = role(&bus, &node) == "password text";
            if state & (1 << SHOWING) != 0 && (password || state & (1 << EDITABLE_STATE) != 0) {
                if matched.is_some() {
                    return Err("Multiple fields have that name.".into());
                }
                if password || state & (1 << SENSITIVE) == 0 {
                    return Err("Protected or disabled field.".into());
                }
                matched = Some(node.clone());
            }
        }
        pending.extend(children(&bus, &node));
    }
    let item = matched.ok_or("No visible editable field with that exact accessible name.")?;
    if !content(&bus, &item)?.is_empty() {
        return Err("Only empty writable fields can be filled.".into());
    }
    if !unchanged() || !still_active() {
        return Err("Session or view changed.".into());
    }
    let accepted: bool = call(&bus, &item, EDITABLE, "SetTextContents", &(value,))
        .and_then(|reply| reply.body().deserialize())
        .map_err(message)?;
    // Some apps update their accessibility tree a moment later. Never repeat the write.
    for _ in 0..24 {
        if accepted && content(&bus, &item)? == value {
            return Ok(format!("Filled {field}. No submit command sent."));
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    Err("The app did not confirm the value. Check the field.".into())
}
