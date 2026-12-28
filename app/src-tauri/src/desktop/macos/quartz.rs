//! Quartz windows. A capture always names one window id and never the screen.
use super::super::{
    Result,
    view::{Selection, Target, excluded},
};
use super::accessibility;
use dispatch2::DispatchQueue;
use image::RgbImage;
use objc2::{MainThreadMarker, MainThreadOnly, rc::Retained, rc::autoreleasepool};
use objc2_app_kit::{
    NSApplicationActivationOptions, NSBackingStoreType, NSColor, NSRunningApplication, NSScreen,
    NSStatusWindowLevel, NSWindow, NSWindowStyleMask, NSWorkspace,
};
use objc2_core_foundation::{CFDictionary, CFNumber, CFString, CFType, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGDataProvider, CGImage, CGPreflightScreenCaptureAccess,
    CGRectMakeWithDictionaryRepresentation, CGRequestScreenCaptureAccess, CGWindowImageOption,
    CGWindowListCopyWindowInfo, CGWindowListOption,
};
// ScreenCaptureKit only answers asynchronously; this call still works and takes one window id.
#[allow(deprecated)]
use objc2_core_graphics::CGWindowListCreateImage;
use std::{
    sync::Once,
    thread::sleep,
    time::{Duration, Instant},
};

const NOT_ALLOWED: &str = "Allow FastTalk in System Settings → Privacy & Security → Screen & System Audio Recording, then restart it.";

pub fn ready() -> Result<()> {
    if CGPreflightScreenCaptureAccess() {
        Ok(())
    } else {
        Err(NOT_ALLOWED.into())
    }
}

/// Shows the system question the first time and puts FastTalk on the list in System Settings.
pub fn request_access() {
    static ASKED: Once = Once::new();
    ASKED.call_once(|| {
        CGRequestScreenCaptureAccess();
    });
}

struct Entry {
    number: u32,
    pid: u32,
    bounds: CGRect,
    shared: bool,
    target: Target,
}

/// Ordinary windows on the visible desktops, front to back.
fn entries() -> Vec<Entry> {
    let options =
        CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
    let Some(list) = CGWindowListCopyWindowInfo(options, 0) else {
        return Vec::new();
    };
    (0..list.count())
        .filter_map(|index| {
            // SAFETY: the documented contents are dictionaries, owned by `list` during this call.
            let info = unsafe { list.value_at_index(index).cast::<CFDictionary>().as_ref()? };
            let number = |key| value(info, key)?.downcast_ref::<CFNumber>()?.as_i64();
            let text = |key| Some(value(info, key)?.downcast_ref::<CFString>()?.to_string());
            if number("kCGWindowLayer")? != 0 {
                return None;
            }
            let mut bounds = CGRect::default();
            let area = value(info, "kCGWindowBounds")?.downcast_ref::<CFDictionary>()?;
            // SAFETY: `bounds` is a live CGRect for the duration of the call.
            if !unsafe { CGRectMakeWithDictionaryRepresentation(Some(area), &mut bounds) } {
                return None;
            }
            let id = number("kCGWindowNumber")? as u32;
            let pid = number("kCGWindowOwnerPID")? as u32;
            Some(Entry {
                number: id,
                pid,
                bounds,
                shared: number("kCGWindowSharingState")? != 0,
                target: Target {
                    id: format!("{id}-{pid}"),
                    title: text("kCGWindowName").unwrap_or_default(),
                    app: text("kCGWindowOwnerName")?,
                },
            })
        })
        .collect()
}

fn value<'a>(info: &'a CFDictionary, key: &str) -> Option<&'a CFType> {
    let key = CFString::from_str(key);
    // SAFETY: window dictionaries have CFString keys and keep their CoreFoundation values alive.
    unsafe {
        info.value((&raw const *key).cast())
            .cast::<CFType>()
            .as_ref()
    }
}

impl Entry {
    fn eligible(&self) -> bool {
        // The names are translated by macOS. The bundle id is not.
        let bundle = autoreleasepool(|_| {
            NSRunningApplication::runningApplicationWithProcessIdentifier(self.pid as i32)
                .and_then(|app| app.bundleIdentifier())
                .map(|id| id.to_string())
        });
        let identity = format!("{} {}", self.target.app, bundle.unwrap_or_default());
        self.pid != std::process::id()
            && self.shared
            && self.bounds.size.width >= 120.
            && self.bounds.size.height >= 80.
            && !self.target.title.is_empty()
            && !excluded(&identity, &self.target.title)
    }
}

fn resolve(id: &str) -> Option<Entry> {
    entries()
        .into_iter()
        .find(|entry| entry.target.id == id && entry.eligible())
}

pub fn windows() -> Vec<Target> {
    entries()
        .into_iter()
        .filter(Entry::eligible)
        .map(|entry| entry.target)
        .collect()
}

pub fn select(id: Option<&str>) -> Selection {
    let entry = if let Some(id) = id {
        resolve(id)
    } else {
        let active = autoreleasepool(|_| {
            NSWorkspace::sharedWorkspace()
                .frontmostApplication()
                .map(|app| app.processIdentifier() as u32)
        });
        if active == Some(std::process::id()) {
            return Selection::SelfFocused;
        }
        entries()
            .into_iter()
            .find(|entry| Some(entry.pid) == active)
            .filter(Entry::eligible)
    };
    entry.map_or(Selection::Unavailable, |entry| {
        Selection::Window(entry.target)
    })
}

pub struct Source(String);
impl Source {
    pub fn open(target: &Target) -> Result<Self> {
        ready()?;
        resolve(&target.id).ok_or("That window changed.")?;
        Ok(Self(target.id.clone()))
    }

    // shortcut: CGWindowListCreateImage is deprecated, move to ScreenCaptureKit when macOS drops it.
    #[allow(deprecated)]
    pub fn grab(&self) -> Result<RgbImage> {
        let entry = resolve(&self.0).ok_or("That window closed.")?;
        let image = CGWindowListCreateImage(
            entry.bounds,
            CGWindowListOption::OptionIncludingWindow,
            entry.number,
            CGWindowImageOption::BoundsIgnoreFraming,
        );
        let image = image.as_deref();
        let (width, height) = (CGImage::width(image), CGImage::height(image));
        let row = CGImage::bytes_per_row(image);
        let provider = CGImage::data_provider(image);
        let data = CGDataProvider::data(provider.as_deref())
            .map(|data| data.to_vec())
            .unwrap_or_default();
        if width == 0
            || height == 0
            || CGImage::bits_per_pixel(image) != 32
            || row < width * 4
            || data.len() < row * (height - 1) + width * 4
        {
            return Err("macOS returned no picture of that window.".into());
        }
        let pixels = data
            .chunks(row)
            .take(height)
            .flat_map(|line| line[..width * 4].as_chunks::<4>().0)
            .flat_map(|p| [p[2], p[1], p[0]])
            .collect();
        RgbImage::from_raw(width as u32, height as u32, pixels)
            .ok_or_else(|| "The window returned an incomplete picture.".into())
    }
}

fn in_front(number: u32) -> bool {
    entries()
        .first()
        .is_some_and(|entry| entry.number == number)
}

pub fn focus(target: &Target, rect: Option<[f32; 4]>) -> bool {
    let Some(entry) = resolve(&target.id).filter(|entry| entry.target == *target) else {
        return false;
    };
    let number = entry.number;
    if !in_front(number) {
        autoreleasepool(|_| {
            // Picks the right window when the app has several. Needs Accessibility permission.
            accessibility::raise(target);
            if let Some(app) =
                NSRunningApplication::runningApplicationWithProcessIdentifier(entry.pid as i32)
            {
                app.activateWithOptions(NSApplicationActivationOptions::empty());
            }
        });
        for _ in 0..40 {
            if in_front(number) {
                break;
            }
            sleep(Duration::from_millis(25));
        }
    }
    if !in_front(number) {
        return false;
    }
    if let Some(rect) = rect {
        std::thread::spawn(move || outline(number, entry.bounds, rect));
    }
    true
}

/// Main-thread windows that only travel through this thread on their way back to the main queue.
struct Bars(Vec<Retained<NSWindow>>);
// SAFETY: created, used and dropped on the main queue only. See `outline`.
unsafe impl Send for Bars {}

/// A click-through border above the original window for three seconds.
fn outline(number: u32, window: CGRect, [x, y, w, h]: [f32; 4]) {
    let (send, receive) = std::sync::mpsc::channel();
    DispatchQueue::main().exec_async(move || {
        let _ = send.send(Bars(bars(window, [x, y, w, h].map(f64::from))));
    });
    let Ok(bars) = receive.recv() else { return };
    let until = Instant::now() + Duration::from_secs(3);
    while Instant::now() < until && in_front(number) {
        sleep(Duration::from_millis(100));
    }
    DispatchQueue::main().exec_async(move || {
        let bars = bars;
        for bar in &bars.0 {
            bar.close();
        }
    });
}

fn bars(window: CGRect, [x, y, w, h]: [f64; 4]) -> Vec<Retained<NSWindow>> {
    let Some(main) = MainThreadMarker::new() else {
        return Vec::new();
    };
    // Quartz counts down from the top of the first screen, AppKit up from its bottom.
    let Some(screen) = NSScreen::screens(main).firstObject() else {
        return Vec::new();
    };
    let left = window.origin.x + x * window.size.width - 6.;
    let top = window.origin.y + y * window.size.height - 6.;
    let (wide, high) = (w * window.size.width + 12., h * window.size.height + 12.);
    let ceiling = screen.frame().size.height;
    let color = NSColor::colorWithSRGBRed_green_blue_alpha(0.157, 0.855, 0.886, 0.96);
    [
        (0., 0., wide, 3.),
        (0., high - 3., wide, 3.),
        (0., 0., 3., high),
        (wide - 3., 0., 3., high),
    ]
    .map(|(dx, dy, w, h)| {
        let origin = CGPoint::new(left + dx, ceiling - (top + dy + h));
        // SAFETY: on the main thread, and Rust owns the window instead of `close`.
        let bar = unsafe {
            let bar = NSWindow::initWithContentRect_styleMask_backing_defer(
                NSWindow::alloc(main),
                CGRect::new(origin, CGSize::new(w, h)),
                NSWindowStyleMask::Borderless,
                NSBackingStoreType::Buffered,
                false,
            );
            bar.setReleasedWhenClosed(false);
            bar
        };
        bar.setBackgroundColor(Some(&color));
        bar.setIgnoresMouseEvents(true);
        bar.setLevel(NSStatusWindowLevel);
        bar.orderFrontRegardless();
        bar
    })
    .into()
}
