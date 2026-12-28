//! Linux and macOS side of capture.rs. A capture belongs to a single window, never the monitor.
pub use super::view::{Line, Selection, Target};
use super::{Result, message, os};
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{RgbImage, codecs::jpeg::JpegEncoder, imageops};
use std::{
    cell::Cell,
    hash::{DefaultHasher, Hash, Hasher},
    time::{Duration, Instant},
};

pub use os::{focus, ready, select, windows};

/// Windows needs a COM apartment per thread. Here it only keeps the callers the same.
pub struct Apartment;
impl Apartment {
    pub fn new() -> Result<Self> {
        Ok(Self)
    }
}

pub struct Camera;
impl Camera {
    pub fn new() -> Result<Self> {
        ready().map(|()| Self)
    }
    pub fn open(&self, target: &Target) -> Result<Stream> {
        Ok(Stream {
            id: target.id.clone(),
            source: os::Source::open(target)?,
            seen: Cell::new(None),
        })
    }
}

pub struct Stream {
    pub id: String,
    source: os::Source,
    seen: Cell<Option<(Instant, u64)>>,
}
impl Stream {
    /// None means nothing new, as with a static surface on Windows. The observer asks more
    /// often than a copy is worth, and unchanged pixels must not start text recognition.
    pub fn read(&self, _: &Camera) -> Result<Option<(String, Vec<Line>)>> {
        let previous = self.seen.get();
        if previous.is_some_and(|(at, _)| at.elapsed() < Duration::from_secs(1)) {
            return Ok(None);
        }
        let image = self.source.grab()?;
        let mut hasher = DefaultHasher::new();
        (image.dimensions(), image.as_raw()).hash(&mut hasher);
        let hash = hasher.finish();
        self.seen.set(Some((Instant::now(), hash)));
        if previous.is_some_and(|(_, old)| old == hash) {
            return Ok(None);
        }
        let mut lines = os::recognize(&image);
        lines.truncate(240);
        Ok(Some((encode(image)?, lines)))
    }
}

fn encode(mut image: RgbImage) -> Result<String> {
    let (w, h) = image.dimensions();
    let scale = 1440.0 / w.max(h) as f64;
    if scale < 1.0 {
        let size = |v: u32| ((v as f64 * scale).round() as u32).max(1);
        image = imageops::resize(&image, size(w), size(h), imageops::FilterType::Triangle);
    }
    let mut bytes = Vec::new();
    JpegEncoder::new_with_quality(&mut bytes, 85)
        .encode_image(&image)
        .map_err(message)?;
    Ok(STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn frames_fit_the_preview() {
        let data = STANDARD.decode(encode(RgbImage::new(2880, 900)).unwrap());
        let image = image::load_from_memory(&data.unwrap()).unwrap();
        assert_eq!((image.width(), image.height()), (1440, 450));
    }
}
