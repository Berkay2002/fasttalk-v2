//! X11 windows through the Composite extension, so a covered window still shows its own pixels.
//! Never reads the root window: the monitor must not be a fallback.
use super::super::{
    Result, message,
    view::{Selection, Target, excluded},
};
use image::RgbImage;
use std::{
    sync::OnceLock,
    thread::sleep,
    time::{Duration, Instant},
};
use x11rb::{
    connection::Connection,
    protocol::{
        composite::{ConnectionExt as _, Redirect},
        res::{ClientIdMask, ClientIdSpec, ConnectionExt as _},
        shape::{ConnectionExt as _, SK, SO},
        xproto::*,
    },
    rust_connection::RustConnection,
};

x11rb::atom_manager! {
    Atoms: AtomsCookie {
        _GTK_FRAME_EXTENTS,
        _NET_ACTIVE_WINDOW,
        _NET_CLIENT_LIST,
        _NET_WM_NAME,
        _NET_WM_PID,
        _NET_WM_STATE,
        _NET_WM_STATE_HIDDEN,
        _NET_WM_WINDOW_TYPE,
        _NET_WM_WINDOW_TYPE_DESKTOP,
        _NET_WM_WINDOW_TYPE_DOCK,
    }
}

struct Display {
    conn: RustConnection,
    root: Window,
    atoms: Atoms,
}

fn display() -> Result<&'static Display> {
    static DISPLAY: OnceLock<Display> = OnceLock::new();
    if let Some(display) = DISPLAY.get() {
        return Ok(display);
    }
    let (conn, screen) = x11rb::connect(None).map_err(|_| {
        "Sharing a window needs an X11 display, and none was found. Log in with an X11 session."
    })?;
    let atoms = Atoms::new(&conn).map_err(message)?;
    let atoms = atoms.reply().map_err(message)?;
    // The extensions must be announced before their other requests are accepted.
    let old = "This X server is too old to share a single window.";
    conn.composite_query_version(0, 4)
        .map_err(message)?
        .reply()
        .map_err(|_| old)?;
    let root = conn.setup().roots[screen].root;
    Ok(DISPLAY.get_or_init(|| Display { conn, root, atoms }))
}

/// Older desktops dock tray icons through X11 instead of D-Bus.
pub fn tray() -> bool {
    let owner = || {
        let display = display().ok()?;
        let name = b"_NET_SYSTEM_TRAY_S0";
        let atom = display.conn.intern_atom(false, name).ok()?.reply().ok()?;
        let owner = display.conn.get_selection_owner(atom.atom).ok()?;
        Some(owner.reply().ok()?.owner)
    };
    owner().is_some_and(|window| window != 0)
}

pub fn ready() -> Result<()> {
    let display = display()?;
    if display
        .values(display.root, display.atoms._NET_CLIENT_LIST)
        .is_none()
    {
        return Err("This window manager does not list its windows, so none can be shared.".into());
    }
    Ok(())
}

impl Display {
    fn values(&self, window: Window, property: Atom) -> Option<Vec<u32>> {
        let reply = self
            .conn
            .get_property(false, window, property, AtomEnum::ANY, 0, 4096)
            .ok()?
            .reply()
            .ok()?;
        Some(reply.value32()?.collect())
    }

    fn text(&self, window: Window, property: impl Into<Atom>) -> Option<String> {
        let reply = self
            .conn
            .get_property(false, window, property.into(), AtomEnum::ANY, 0, 512)
            .ok()?
            .reply()
            .ok()?;
        (!reply.value.is_empty()).then(|| String::from_utf8_lossy(&reply.value).into_owned())
    }

    /// Ask the server who is connected. The window's own claim is wrong inside a sandbox.
    fn pid(&self, window: Window) -> Option<u32> {
        let spec = ClientIdSpec {
            client: window,
            mask: ClientIdMask::LOCAL_CLIENT_PID,
        };
        self.conn
            .res_query_client_ids(&[spec])
            .ok()
            .and_then(|cookie| cookie.reply().ok())
            .and_then(|reply| reply.ids.first()?.value.first().copied())
            .or_else(|| {
                self.values(window, self.atoms._NET_WM_PID)?
                    .first()
                    .copied()
            })
    }

    fn active(&self) -> Option<Window> {
        self.values(self.root, self.atoms._NET_ACTIVE_WINDOW)?
            .first()
            .copied()
            .filter(|window| *window != 0)
    }

    /// The window without the invisible shadow that GTK draws around its own title bar.
    fn content(&self, window: Window) -> Option<(i16, i16, u16, u16)> {
        let size = self.conn.get_geometry(window).ok()?.reply().ok()?;
        let extents = self.values(window, self.atoms._GTK_FRAME_EXTENTS);
        let [left, right, top, bottom] = extents
            .and_then(|e| <[u32; 4]>::try_from(e).ok())
            .map(|e| e.map(|v| v.min(200) as u16))
            .unwrap_or_default();
        Some((
            left as i16,
            top as i16,
            size.width.checked_sub(left + right)?,
            size.height.checked_sub(top + bottom)?,
        ))
    }

    fn describe(&self, window: Window) -> Option<Target> {
        let attributes = self.conn.get_window_attributes(window).ok()?.reply().ok()?;
        let has = |property, values: &[Atom]| {
            self.values(window, property)
                .is_some_and(|found| found.iter().any(|v| values.contains(v)))
        };
        let atoms = &self.atoms;
        let (_, _, width, height) = self.content(window)?;
        if attributes.map_state != MapState::VIEWABLE
            || width < 120
            || height < 80
            || has(atoms._NET_WM_STATE, &[atoms._NET_WM_STATE_HIDDEN])
            || has(
                atoms._NET_WM_WINDOW_TYPE,
                &[
                    atoms._NET_WM_WINDOW_TYPE_DESKTOP,
                    atoms._NET_WM_WINDOW_TYPE_DOCK,
                ],
            )
        {
            return None;
        }
        let title = self
            .text(window, atoms._NET_WM_NAME)
            .or_else(|| self.text(window, AtomEnum::WM_NAME))?;
        let pid = self.pid(window)?;
        if pid == std::process::id() {
            return None;
        }
        let program = std::fs::read_link(format!("/proc/{pid}/exe"))
            .ok()
            .and_then(|path| Some(path.file_name()?.to_string_lossy().into_owned()));
        // Two strings, each ended by a zero: the instance and the application's class.
        let class = self.text(window, AtomEnum::WM_CLASS);
        let app = class
            .as_deref()
            .and_then(|c| c.split('\0').nth(1))
            .filter(|c| !c.is_empty())
            .or(program.as_deref())?
            .to_owned();
        let identity = [class.as_deref(), program.as_deref()].map(Option::unwrap_or_default);
        if excluded(&identity.join(" "), &title) || started_private(pid) {
            return None;
        }
        Some(Target {
            id: format!("{window}-{pid}"),
            title,
            app,
        })
    }

    fn resolve(&self, id: &str) -> Option<(Window, Target)> {
        let window = id.split_once('-')?.0.parse().ok()?;
        let target = self.describe(window)?;
        (target.id == id).then_some((window, target))
    }
}

/// Chrome marks an incognito window nowhere in X11. A browser started that way at least shows it
/// on its command line. One opened from an ordinary browser's menu cannot be told apart.
fn started_private(pid: u32) -> bool {
    std::fs::read(format!("/proc/{pid}/cmdline")).is_ok_and(|line| private(&line))
}

fn private(command_line: &[u8]) -> bool {
    command_line.split(|byte| *byte == 0).any(|argument| {
        [
            &b"--incognito"[..],
            b"--inprivate",
            b"--private",
            b"--private-window",
            b"-private",
            b"-private-window",
        ]
        .contains(&argument)
    })
}

pub fn windows() -> Vec<Target> {
    let Ok(display) = display() else {
        return Vec::new();
    };
    display
        .values(display.root, display.atoms._NET_CLIENT_LIST)
        .unwrap_or_default()
        .into_iter()
        .rev()
        .filter_map(|window| display.describe(window))
        .collect()
}

pub fn select(id: Option<&str>) -> Selection {
    let Ok(display) = display() else {
        return Selection::Unavailable;
    };
    let target = if let Some(id) = id {
        display.resolve(id).map(|(_, target)| target)
    } else {
        let Some(window) = display.active() else {
            return Selection::Unavailable;
        };
        if display.pid(window) == Some(std::process::id()) {
            return Selection::SelfFocused;
        }
        display.describe(window)
    };
    target.map_or(Selection::Unavailable, Selection::Window)
}

pub struct Source {
    display: &'static Display,
    window: Window,
}
impl Source {
    pub fn open(target: &Target) -> Result<Self> {
        let display = display()?;
        let (window, _) = display.resolve(&target.id).ok_or("That window changed.")?;
        // Gives the window its own pixels even when others cover it.
        display
            .conn
            .composite_redirect_window(window, Redirect::AUTOMATIC)
            .map_err(message)?
            .check()
            .map_err(|_| "This window cannot be shared.")?;
        Ok(Self { display, window })
    }

    pub fn grab(&self) -> Result<RgbImage> {
        let conn = &self.display.conn;
        let (x, y, width, height) = self
            .display
            .content(self.window)
            .filter(|(_, _, w, h)| *w > 0 && *h > 0)
            .ok_or("That window closed.")?;
        let pixmap = conn.generate_id().map_err(message)?;
        conn.composite_name_window_pixmap(self.window, pixmap)
            .map_err(message)?
            .check()
            .map_err(message)?;
        let border = conn
            .get_geometry(self.window)
            .map_err(message)?
            .reply()
            .map_or(0, |g| g.border_width as i16);
        let image = conn
            .get_image(
                ImageFormat::Z_PIXMAP,
                pixmap,
                x + border,
                y + border,
                width,
                height,
                !0,
            )
            .map_err(message)?
            .reply();
        conn.free_pixmap(pixmap).map_err(message)?;
        let image = image.map_err(message)?;
        let (width, height) = (width as usize, height as usize);
        if !matches!(image.depth, 24 | 32) || image.data.len() != width * height * 4 {
            return Err("This display's colour depth is not supported.".into());
        }
        let little = conn.setup().image_byte_order == ImageOrder::LSB_FIRST;
        let pixels = image
            .data
            .as_chunks::<4>()
            .0
            .iter()
            .flat_map(|p| {
                if little {
                    [p[2], p[1], p[0]]
                } else {
                    [p[1], p[2], p[3]]
                }
            })
            .collect();
        RgbImage::from_raw(width as u32, height as u32, pixels)
            .ok_or_else(|| "The window returned an incomplete picture.".into())
    }
}
impl Drop for Source {
    fn drop(&mut self) {
        let conn = &self.display.conn;
        if let Ok(cookie) = conn.composite_unredirect_window(self.window, Redirect::AUTOMATIC) {
            // The window may be gone already.
            let _ = cookie.check();
        }
    }
}

pub fn focus(target: &Target, rect: Option<[f32; 4]>) -> bool {
    let Ok(display) = display() else {
        return false;
    };
    let Some((window, now)) = display.resolve(&target.id) else {
        return false;
    };
    if now != *target {
        return false;
    }
    if display.active() != Some(window) {
        // 2 marks a direct request from the user, as taskbars send.
        let event = ClientMessageEvent::new(
            32,
            window,
            display.atoms._NET_ACTIVE_WINDOW,
            [2, x11rb::CURRENT_TIME, 0, 0, 0],
        );
        let mask = EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY;
        let conn = &display.conn;
        if conn.send_event(false, display.root, mask, event).is_err() || conn.flush().is_err() {
            return false;
        }
        for _ in 0..30 {
            if display.active() == Some(window) {
                break;
            }
            sleep(Duration::from_millis(12));
        }
    }
    if display.active() != Some(window) {
        return false;
    }
    if let Some(rect) = rect {
        std::thread::spawn(move || {
            if let Err(error) = outline(display, window, rect) {
                log::warn!("highlight failed: {error}");
            }
        });
    }
    true
}

/// A click-through border above the original window for three seconds.
fn outline(display: &Display, target: Window, [x, y, w, h]: [f32; 4]) -> Result<()> {
    let conn = &display.conn;
    let (inset_x, inset_y, width, height) = display.content(target).ok_or("Window closed.")?;
    let origin = conn
        .translate_coordinates(target, display.root, inset_x, inset_y)
        .map_err(message)?
        .reply()
        .map_err(message)?;
    let left = origin.dst_x + (x * width as f32) as i16 - 6;
    let top = origin.dst_y + (y * height as f32) as i16 - 6;
    let wide = (w * width as f32) as u16 + 12;
    let high = (h * height as f32) as u16 + 12;
    let look = CreateWindowAux::new()
        .background_pixel(0x28dae2)
        .override_redirect(1);
    let mut bars = Vec::new();
    for (dx, dy, w, h) in [
        (0, 0, wide, 3),
        (0, high as i16 - 3, wide, 3),
        (0, 0, 3, high),
        (wide as i16 - 3, 0, 3, high),
    ] {
        let bar = conn.generate_id().map_err(message)?;
        conn.create_window(
            x11rb::COPY_DEPTH_FROM_PARENT,
            bar,
            display.root,
            left + dx,
            top + dy,
            w,
            h,
            0,
            WindowClass::INPUT_OUTPUT,
            x11rb::COPY_FROM_PARENT,
            &look,
        )
        .map_err(message)?;
        // An empty input shape lets every click reach the window below.
        conn.shape_rectangles(SO::SET, SK::INPUT, ClipOrdering::UNSORTED, bar, 0, 0, &[])
            .map_err(message)?;
        conn.map_window(bar).map_err(message)?;
        bars.push(bar);
    }
    conn.flush().map_err(message)?;
    let until = Instant::now() + Duration::from_secs(3);
    while Instant::now() < until && display.active() == Some(target) {
        sleep(Duration::from_millis(50));
    }
    for bar in bars {
        conn.destroy_window(bar).map_err(message)?;
    }
    conn.flush().map_err(message)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_browsers_show_on_their_command_line() {
        assert!(private(b"/opt/google/chrome/chrome\0--incognito\0"));
        assert!(private(
            b"/usr/lib/firefox/firefox\0-private-window\0about:blank\0"
        ));
        assert!(!private(
            b"/opt/google/chrome/chrome\0https://a.example/--incognito\0"
        ));
    }
}
