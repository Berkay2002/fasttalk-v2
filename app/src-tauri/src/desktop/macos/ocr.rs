//! Text recognition by Apple's Vision framework, on this Mac.
use super::super::view::Line;
use image::{RgbImage, codecs::jpeg::JpegEncoder};
use objc2::{AnyThread, rc::autoreleasepool};
use objc2_foundation::{NSArray, NSData, NSDictionary};
use objc2_vision::{
    VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel,
};

fn request() -> objc2::rc::Retained<VNRecognizeTextRequest> {
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    request.setAutomaticallyDetectsLanguage(true);
    request
}

pub fn languages() -> Vec<String> {
    autoreleasepool(|_| {
        // SAFETY: plain property query on a request that was just created.
        unsafe { request().supportedRecognitionLanguagesAndReturnError() }
            .map(|names| names.iter().map(|name| name.to_string()).collect())
            .unwrap_or_default()
    })
}

pub fn recognize(image: &RgbImage) -> Vec<Line> {
    let mut bytes = Vec::new();
    if JpegEncoder::new_with_quality(&mut bytes, 95)
        .encode_image(image)
        .is_err()
    {
        return Vec::new();
    }
    autoreleasepool(|_| {
        let handler = VNImageRequestHandler::initWithData_options(
            VNImageRequestHandler::alloc(),
            &NSData::with_bytes(&bytes),
            &NSDictionary::new(),
        );
        let request = request();
        let requests: &VNRequest = &request;
        if let Err(error) = handler.performRequests_error(&NSArray::from_slice(&[requests])) {
            log::warn!("text recognition failed: {}", error.localizedDescription());
            return Vec::new();
        }
        let found = request.results().map(|r| r.to_vec()).unwrap_or_default();
        found
            .iter()
            .filter_map(|line| {
                let text = line.topCandidates(1).firstObject()?.string().to_string();
                // SAFETY: plain getter. Vision measures from the bottom left corner.
                let area = unsafe { line.boundingBox() };
                let top = 1.0 - area.origin.y - area.size.height;
                Some(Line {
                    text,
                    rect: [area.origin.x, top, area.size.width, area.size.height]
                        .map(|v| v.clamp(0.0, 1.0) as f32),
                })
            })
            .collect()
    })
}
