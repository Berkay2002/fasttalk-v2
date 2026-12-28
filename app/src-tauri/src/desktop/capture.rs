//! A capture belongs to a single HWND. Never fall back to copying the monitor.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use windows::{
    Foundation::TypedEventHandler,
    Graphics::{
        Capture::*,
        DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
        Imaging::{BitmapEncoder, SoftwareBitmap},
    },
    Media::Ocr::OcrEngine,
    Storage::Streams::{Buffer, DataReader, InMemoryRandomAccessStream, InputStreamOptions},
    Win32::{
        Foundation::{CloseHandle, HMODULE, HWND, LPARAM, RECT},
        Graphics::{
            Direct3D::D3D_DRIVER_TYPE_HARDWARE,
            Direct3D11::*,
            Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute},
            Dxgi::IDXGIDevice,
        },
        System::{
            Threading::*,
            WinRT::{
                Direct3D11::CreateDirect3D11DeviceFromDXGIDevice,
                Graphics::Capture::IGraphicsCaptureItemInterop, *,
            },
        },
        UI::WindowsAndMessaging::*,
    },
    core::{BOOL, Interface, PWSTR, Result, factory},
};

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Target {
    pub id: String,
    pub title: String,
    pub app: String,
}

fn excluded(app: &str, title: &str) -> bool {
    let identity = format!("{app} {title}").to_lowercase();
    [
        "fasttalk-app.exe",
        "1password",
        "bitwarden",
        "keepass",
        "proton pass",
        "credentialui",
        "logonui",
        "windows security",
        "password",
        "lösenord",
        "inprivate",
        "incognito",
        "private browsing",
        "bankid",
        "lockapp.exe",
        "league of legends",
        "leagueclient",
        "valorant",
        "riot client",
    ]
    .iter()
    .any(|name| identity.contains(name))
}

fn pid(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
    }
    pid
}

fn describe(hwnd: HWND) -> Option<Target> {
    let process = pid(hwnd);
    if process == 0 || process == std::process::id() {
        return None;
    }
    // Only inspect top-level windows owned by an accessible process. No control
    // contents are read when populating the chooser.
    unsafe {
        if !IsWindowVisible(hwnd).as_bool()
            || IsIconic(hwnd).as_bool()
            || GetAncestor(hwnd, GA_ROOT) != hwnd
        {
            return None;
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4);
        let mut affinity = 0;
        let _ = GetWindowDisplayAffinity(hwnd, &mut affinity);
        let mut rect = RECT::default();
        GetWindowRect(hwnd, &mut rect).ok()?;
        if cloaked != 0
            || affinity != 0
            || rect.right - rect.left < 120
            || rect.bottom - rect.top < 80
        {
            return None;
        }
        let mut title = [0u16; 512];
        let len = GetWindowTextW(hwnd, &mut title);
        if len == 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&title[..len as usize]);
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let mut path = [0u16; 1024];
        let mut size = path.len() as u32;
        let status = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut size,
        );
        let _ = CloseHandle(handle);
        status.ok()?;
        let path = String::from_utf16_lossy(&path[..size as usize]);
        let app = path.rsplit('\\').next()?.to_string();
        if excluded(&app, &title) || title == "Program Manager" {
            return None;
        }
        Some(Target {
            id: format!("{}-{process}", hwnd.0 as usize),
            title,
            app,
        })
    }
}

pub fn windows() -> Vec<Target> {
    unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> BOOL {
        if let Some(target) = describe(hwnd) {
            // EnumWindows calls synchronously, with the pointer supplied below.
            unsafe {
                (*(data.0 as *mut Vec<Target>)).push(target);
            }
        }
        BOOL(1)
    }
    let mut result = Vec::<Target>::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM((&raw mut result) as isize));
    }
    result
}

pub(super) fn resolve(id: &str) -> Option<(HWND, Target)> {
    let hwnd = HWND(id.split_once('-')?.0.parse::<usize>().ok()? as *mut _);
    let target = describe(hwnd)?;
    (target.id == id).then_some((hwnd, target))
}

pub enum Selection {
    Window(Target),
    SelfFocused,
    Unavailable,
}

pub fn select(id: Option<&str>) -> Selection {
    let target = if let Some(id) = id {
        resolve(id).map(|(_, target)| target)
    } else {
        let hwnd = unsafe { GetForegroundWindow() };
        if pid(hwnd) == std::process::id() {
            return Selection::SelfFocused;
        }
        describe(hwnd)
    };
    target.map_or(Selection::Unavailable, Selection::Window)
}

pub fn focus(target: &Target, rect: Option<[f32; 4]>) -> bool {
    let Some((hwnd, now)) = resolve(&target.id) else {
        return false;
    };
    if now != *target {
        return false;
    }
    if unsafe { GetForegroundWindow() } != hwnd {
        let _ = unsafe { SetForegroundWindow(hwnd) };
        for _ in 0..15 {
            if unsafe { GetForegroundWindow() } == hwnd {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(12));
        }
    }
    if unsafe { GetForegroundWindow() } != hwnd {
        return false;
    }
    if let Some(rect) = rect {
        let handle = hwnd.0 as usize;
        std::thread::spawn(move || unsafe { outline(HWND(handle as *mut _), rect) });
    }
    true
}

// Paint a click-through border on top of the original window. It cannot
// receive keyboard focus or forward any pointer or keyboard events.
unsafe fn outline(target: HWND, [x, y, w, h]: [f32; 4]) {
    use std::{
        sync::Once,
        time::{Duration, Instant},
    };
    use windows::Win32::Foundation::{LRESULT, WPARAM};
    use windows::Win32::{
        Foundation::COLORREF,
        Graphics::{Dwm::DWMWA_EXTENDED_FRAME_BOUNDS, Gdi::*},
    };
    use windows::core::w;
    unsafe extern "system" fn procedure(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        unsafe { DefWindowProcW(hwnd, msg, w, l) }
    }
    static REGISTER: Once = Once::new();
    let class = w!("FastTalkGuide");
    unsafe {
        REGISTER.call_once(|| {
            let cls = WNDCLASSW {
                lpfnWndProc: Some(procedure),
                lpszClassName: class,
                hbrBackground: CreateSolidBrush(COLORREF(0x00e2da28)),
                ..Default::default()
            };
            RegisterClassW(&cls);
        });
        let mut r = RECT::default();
        if DwmGetWindowAttribute(
            target,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&raw mut r).cast(),
            size_of::<RECT>() as u32,
        )
        .is_err()
        {
            return;
        }
        let width = (r.right - r.left) as f32;
        let height = (r.bottom - r.top) as f32;
        let left = r.left + (x * width) as i32 - 6;
        let top = r.top + (y * height) as i32 - 6;
        let wide = (w * width) as i32 + 12;
        let high = (h * height) as i32 + 12;
        let mut bars = Vec::new();
        for (x, y, w, h) in [
            (0, 0, wide, 3),
            (0, high - 3, wide, 3),
            (0, 0, 3, high),
            (wide - 3, 0, 3, high),
        ] {
            if let Ok(bar) = CreateWindowExW(
                WS_EX_LAYERED
                    | WS_EX_TRANSPARENT
                    | WS_EX_NOACTIVATE
                    | WS_EX_TOOLWINDOW
                    | WS_EX_TOPMOST,
                class,
                None,
                WS_POPUP,
                left + x,
                top + y,
                w,
                h,
                None,
                None,
                None,
                None,
            ) {
                let _ = SetLayeredWindowAttributes(bar, COLORREF(0), 245, LWA_ALPHA);
                let _ = ShowWindow(bar, SW_SHOWNOACTIVATE);
                bars.push(bar);
            }
        }
        let until = Instant::now() + Duration::from_secs(3);
        while Instant::now() < until && GetForegroundWindow() == target {
            let mut msg = MSG::default();
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&msg);
            }
            std::thread::sleep(Duration::from_millis(32));
        }
        for bar in bars {
            let _ = DestroyWindow(bar);
        }
    }
}

pub struct Apartment;
impl Apartment {
    pub fn new() -> Result<Self> {
        unsafe {
            RoInitialize(RO_INIT_MULTITHREADED)?;
        }
        Ok(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            RoUninitialize();
        }
    }
}

pub struct Camera {
    device: IDirect3DDevice,
    ocr: Option<OcrEngine>,
}
impl Camera {
    pub fn new() -> Result<Self> {
        let mut device = None;
        let device: IDirect3DDevice = unsafe {
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                None,
            )?;
            let dx: IDXGIDevice = device.unwrap().cast()?;
            CreateDirect3D11DeviceFromDXGIDevice(&dx)?.cast()?
        };
        Ok(Self {
            device,
            ocr: OcrEngine::TryCreateFromUserProfileLanguages().ok(),
        })
    }
    pub fn open(&self, target: &Target) -> Result<Stream> {
        let (hwnd, _) = resolve(&target.id).ok_or_else(windows::core::Error::from_thread)?;
        let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
        let item: GraphicsCaptureItem = unsafe { interop.CreateForWindow(hwnd)? };
        let size = item.Size()?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &self.device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            3,
            size,
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        let _ = session.SetIsCursorCaptureEnabled(false);
        // The compositor may deliver a burst followed by an indefinitely static
        // surface. Drain immediately so the last update isn't lost to a full pool.
        // Only one pending GPU frame survives between sampled OCR reads.
        let pending = Arc::new(Mutex::new(None::<Direct3D11CaptureFrame>));
        let sink = pending.clone();
        let token = pool.FrameArrived(&TypedEventHandler::<
            Direct3D11CaptureFramePool,
            windows::core::IInspectable,
        >::new(move |source, _| {
            if let Some(pool) = source.as_ref()
                && let Ok(mut slot) = sink.lock()
                && let Ok(frame) = pool.TryGetNextFrame()
            {
                if let Some(old) = slot.replace(frame) {
                    let _ = old.Close();
                }
            }
            Ok(())
        }))?;
        session.StartCapture()?;
        Ok(Stream {
            token,
            pending,
            pool,
            session,
            size,
            id: target.id.clone(),
        })
    }
}

pub struct Stream {
    token: i64,
    pending: Arc<Mutex<Option<Direct3D11CaptureFrame>>>,
    pub id: String,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    size: windows::Graphics::SizeInt32,
}
impl Drop for Stream {
    fn drop(&mut self) {
        let _ = self.pool.RemoveFrameArrived(self.token);
        if let Ok(mut slot) = self.pending.lock()
            && let Some(frame) = slot.take()
        {
            let _ = frame.Close();
        }
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

#[derive(Clone, Serialize)]
pub struct Line {
    pub text: String,
    pub rect: [f32; 4],
}

impl Stream {
    pub fn read(&self, camera: &Camera) -> Result<Option<(String, Vec<Line>)>> {
        let Some(frame) = self.pending.lock().ok().and_then(|mut slot| slot.take()) else {
            return Ok(None);
        };
        let size = frame.ContentSize()?;
        if size != self.size || size.Width < 1 || size.Height < 1 {
            return Err(windows::core::Error::new(
                windows::core::HRESULT(-1),
                "Window resized",
            ));
        }
        let bitmap = SoftwareBitmap::CreateCopyFromSurfaceAsync(&frame.Surface()?)?.join()?;
        frame.Close()?;
        let image = encode(&bitmap)?;
        let lines = camera
            .ocr
            .as_ref()
            .and_then(|ocr| recognize(ocr, &bitmap).ok())
            .unwrap_or_default();
        bitmap.Close()?;
        Ok(Some((image, lines)))
    }
}

fn encode(bitmap: &SoftwareBitmap) -> Result<String> {
    let stream = InMemoryRandomAccessStream::new()?;
    let encoder = BitmapEncoder::CreateAsync(BitmapEncoder::JpegEncoderId()?, &stream)?.join()?;
    encoder.SetSoftwareBitmap(bitmap)?;
    let (w, h) = (bitmap.PixelWidth()? as u32, bitmap.PixelHeight()? as u32);
    let scale = 1440.0 / w.max(h) as f64;
    if scale < 1.0 {
        let transform = encoder.BitmapTransform()?;
        transform.SetScaledWidth((w as f64 * scale).round() as u32)?;
        transform.SetScaledHeight((h as f64 * scale).round() as u32)?;
    }
    encoder.FlushAsync()?.join()?;
    let n = stream.Size()? as u32;
    stream.Seek(0)?;
    let buffer = stream
        .ReadAsync(&Buffer::Create(n)?, n, InputStreamOptions::None)?
        .join()?;
    let reader = DataReader::FromBuffer(&buffer)?;
    let mut bytes = vec![0; n as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(STANDARD.encode(bytes))
}

fn recognize(ocr: &OcrEngine, bitmap: &SoftwareBitmap) -> Result<Vec<Line>> {
    let result = ocr.RecognizeAsync(bitmap)?.join()?;
    let (w, h) = (bitmap.PixelWidth()? as f32, bitmap.PixelHeight()? as f32);
    let mut lines = Vec::new();
    for line in result.Lines()?.into_iter().take(240) {
        let (mut x, mut y, mut right, mut bottom) = (w, h, 0f32, 0f32);
        for word in line.Words()? {
            let r = word.BoundingRect()?;
            x = x.min(r.X);
            y = y.min(r.Y);
            right = right.max(r.X + r.Width);
            bottom = bottom.max(r.Y + r.Height);
        }
        if right > x && bottom > y {
            lines.push(Line {
                text: line.Text()?.to_string(),
                rect: [x / w, y / h, (right - x) / w, (bottom - y) / h],
            });
        }
    }
    Ok(lines)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protected_apps_and_titles_are_excluded() {
        assert!(excluded("chrome.exe", "Sign in - Incognito"));
        assert!(excluded("KeePassXC.exe", "Vault"));
        assert!(excluded("App.exe", "Lösenord"));
        assert!(!excluded("notepad.exe", "Shopping list"));
    }
}
