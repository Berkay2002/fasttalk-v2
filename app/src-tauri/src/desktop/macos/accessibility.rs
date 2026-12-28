//! Raises one window and fills one named, empty field through the Accessibility API.
//! Never sends key strokes.
use super::super::{Result, view::Target};
use super::quartz;
use objc2_application_services::{AXError, AXIsProcessTrusted, AXUIElement};
use objc2_core_foundation::{CFArray, CFBoolean, CFRetained, CFString, CFType, Type};
use std::{
    ptr::{NonNull, null},
    time::Duration,
};

type Element = CFRetained<AXUIElement>;

pub fn trusted() -> bool {
    // SAFETY: takes no arguments and never prompts.
    unsafe { AXIsProcessTrusted() }
}

fn attribute(element: &AXUIElement, name: &str) -> Option<CFRetained<CFType>> {
    let mut value: *const CFType = null();
    // SAFETY: `value` is live, and a successful copy hands us one reference to release.
    unsafe {
        let status =
            element.copy_attribute_value(&CFString::from_str(name), NonNull::from(&mut value));
        if status != AXError::Success {
            return None;
        }
        NonNull::new(value.cast_mut()).map(|value| CFRetained::from_raw(value))
    }
}

fn text(element: &AXUIElement, name: &str) -> Option<String> {
    let value = attribute(element, name)?;
    Some(value.downcast_ref::<CFString>()?.to_string())
}

fn elements(element: &AXUIElement, name: &str) -> Vec<Element> {
    let Some(list) = attribute(element, name).and_then(|v| v.downcast::<CFArray>().ok()) else {
        return Vec::new();
    };
    (0..list.count())
        .filter_map(|index| {
            // SAFETY: the array owns its CoreFoundation members while we borrow and retain them.
            let item = unsafe { list.value_at_index(index).cast::<CFType>().as_ref()? };
            Some(item.downcast_ref::<AXUIElement>()?.retain())
        })
        .collect()
}

/// The accessibility tree of the shared window: same process and same title.
fn window(target: &Target) -> Result<Element> {
    let pid = target
        .id
        .split_once('-')
        .and_then(|(_, pid)| pid.parse().ok());
    // SAFETY: any process id is accepted. A dead one only makes later calls fail.
    let app = unsafe { AXUIElement::new_application(pid.ok_or("That window changed.")?) };
    let mut windows = elements(&app, "AXWindows")
        .into_iter()
        .filter(|window| text(window, "AXTitle").as_deref() == Some(&target.title));
    match (windows.next(), windows.next()) {
        (Some(window), None) => Ok(window),
        (None, _) => Err("That app does not expose its fields to accessibility tools.".into()),
        _ => Err("Two windows of that app have the same title.".into()),
    }
}

pub fn raise(target: &Target) {
    if trusted()
        && let Ok(window) = window(target)
    {
        // SAFETY: a documented action without arguments.
        unsafe { window.perform_action(&CFString::from_static_str("AXRaise")) };
    }
}

fn named(element: &AXUIElement, field: &str) -> bool {
    let label = attribute(element, "AXTitleUIElement").and_then(|label| {
        let label = label.downcast_ref::<AXUIElement>()?;
        text(label, "AXValue").or_else(|| text(label, "AXTitle"))
    });
    [
        text(element, "AXTitle"),
        text(element, "AXDescription"),
        label,
    ]
    .into_iter()
    .flatten()
    .any(|name| name.trim().eq_ignore_ascii_case(field))
}

pub fn fill(
    target: &Target,
    field: &str,
    value: &str,
    still_active: impl Fn() -> bool,
) -> Result<String> {
    if !trusted() {
        return Err("Allow FastTalk in System Settings → Privacy & Security → Accessibility to fill fields.".into());
    }
    let unchanged = || quartz::windows().contains(target);
    if !unchanged() {
        return Err("That window changed.".into());
    }
    let mut pending = vec![window(target)?];
    let mut matched = None;
    let mut visited = 0;
    while let Some(element) = pending.pop() {
        visited += 1;
        if visited > 4000 {
            return Err("Too many fields to safely identify the target.".into());
        }
        let role = text(&element, "AXRole").unwrap_or_default();
        if ["AXTextField", "AXTextArea", "AXComboBox"].contains(&role.as_str())
            && named(&element, field)
        {
            if matched.is_some() {
                return Err("Multiple fields have that name.".into());
            }
            let enabled = attribute(&element, "AXEnabled")
                .is_some_and(|v| v.downcast_ref::<CFBoolean>().is_some_and(|v| v.as_bool()));
            if !enabled || text(&element, "AXSubrole").as_deref() == Some("AXSecureTextField") {
                return Err("Protected or disabled field.".into());
            }
            matched = Some(element.clone());
        }
        pending.extend(elements(&element, "AXChildren"));
    }
    let item = matched.ok_or("No visible editable field with that exact accessible name.")?;
    let key = CFString::from_static_str("AXValue");
    let mut writable = 0;
    // SAFETY: `writable` is live for the call.
    let status = unsafe { item.is_attribute_settable(&key, NonNull::from(&mut writable)) };
    // A value we cannot read must not be treated as empty.
    if status != AXError::Success
        || writable == 0
        || text(&item, "AXValue").is_none_or(|current| !current.is_empty())
    {
        return Err("Only empty writable fields can be filled.".into());
    }
    if !unchanged() || !still_active() {
        return Err("Session or view changed.".into());
    }
    // SAFETY: AXValue of a text field is a string.
    if unsafe { item.set_attribute_value(&key, &CFString::from_str(value)) } != AXError::Success {
        return Err("The app refused the value. Check the field.".into());
    }
    // Some apps update their accessibility tree a moment later. Never repeat the write.
    for _ in 0..24 {
        if text(&item, "AXValue").as_deref() == Some(value) {
            return Ok(format!("Filled {field}. No submit command sent."));
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    Err("The app did not confirm the value. Check the field.".into())
}
