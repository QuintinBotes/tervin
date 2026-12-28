//! A picture, or a page of a PDF, for the file panel (#1014).
//!
//! Both are a stranger's bytes: they can have come with a clone. What goes to the window is a
//! picture and nothing else, and the window shows it in an `<img>`.
//!
//! A PDF is drawn by macOS and never handed to the web view, whose own view of one follows links and
//! would need the content security policy opened. The drawing is in a process of its own
//! ([`serve_from_args`]), so a file that crashes or hangs the parser costs one page, and that process has
//! no network and can write no file. It is given an open file and no name.

use std::io::{Read, Write};
use std::path::Path;
use std::time::Duration;

use crate::terminal_image::{in_bounds, open, size_in_pixels, MAX_BYTES};

/// A scanned book is some tens of megabytes. The process that draws holds all of it.
const MAX_PDF: u64 = 64 * 1024 * 1024;

/// Twice the panel's 800 points, for a Retina screen.
const PAGE_WIDTH: f64 = 1600.0;
/// Two of A4's proportions at that width. A longer page is drawn smaller.
const PAGE_HEIGHT: f64 = 3200.0;

/// A page of a scan takes under a second. This is for a Mac that is busy.
const DRAW_FOR: Duration = Duration::from_secs(15);
/// Above that many pixels at four bytes each, which is what a picture that does not compress takes.
const MAX_PAGE: u64 = 32 * 1024 * 1024;

const FLAG: &str = "--pdf-page";

/// The bytes of a PNG, JPEG, GIF or WebP within the bounds. An error finishes a sentence that starts
/// with the file's name, here and in [`pdf_page`].
pub fn picture(target: &Path) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    // One over, so a file that grows while it is read is still refused.
    open(target)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot be read: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("is larger than 20 MB, which is the most this panel shows.".into());
    }
    let (width, height) = size_in_pixels(&bytes)
        .or_else(|| gif(&bytes))
        .or_else(|| webp(&bytes))
        .ok_or(
            "is not a PNG, JPEG, GIF or WebP picture Tervin can read, whatever its name says.",
        )?;
    in_bounds(width, height)?;
    Ok(bytes)
}

/// The largest of a GIF's screen and its frames, because a frame may be larger than the screen.
fn gif(bytes: &[u8]) -> Option<(u32, u32)> {
    let half = |at: usize| Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?).into());
    // The bytes of the colour table that `flags` announce.
    let table = |flags: u8| match flags & 0x80 {
        0 => 0,
        _ => 3 << ((flags & 7) + 1),
    };
    if !bytes.starts_with(b"GIF87a") && !bytes.starts_with(b"GIF89a") {
        return None;
    }
    let (mut width, mut height): (u32, u32) = (half(6)?, half(8)?);
    let mut at = 13 + table(*bytes.get(10)?);
    // A file that is cut off ends the walk, and what was read of it is what a window would draw.
    while let Some(kind) = bytes.get(at) {
        match kind {
            // An extension: its label, then blocks.
            0x21 => at += 2,
            // A frame: its place, its size, its flags, a colour table and one byte, then blocks.
            0x2C => {
                let (Some(w), Some(h), Some(flags)) =
                    (half(at + 5), half(at + 7), bytes.get(at + 9))
                else {
                    break;
                };
                (width, height) = (width.max(w), height.max(h));
                at += 11 + table(*flags);
            }
            _ => break,
        }
        while let Some(&length) = bytes.get(at) {
            at += 1 + usize::from(length);
            if length == 0 {
                break;
            }
        }
    }
    Some((width, height))
}

fn webp(bytes: &[u8]) -> Option<(u32, u32)> {
    if !bytes.starts_with(b"RIFF") || bytes.get(8..12)? != b"WEBP" {
        return None;
    }
    let word = |at: usize| Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?));
    match bytes.get(12..16)? {
        // Two numbers of 24 bits, each one less than the size.
        b"VP8X" => Some(((word(24)? & 0xFF_FFFF) + 1, (word(26)? >> 8) + 1)),
        // Two of 14 bits after a signature, each one less.
        b"VP8L" => {
            let bits = word(21)?;
            Some(((bits & 0x3FFF) + 1, (bits >> 14 & 0x3FFF) + 1))
        }
        // Two of 14 bits after the frame's tag and start code.
        b"VP8 " => {
            let bits = word(26)?;
            Some((bits & 0x3FFF, bits >> 16 & 0x3FFF))
        }
        _ => None,
    }
}

/// Page `page` of the PDF, counted from one: how many pages there are, as four bytes with the largest
/// first, and then a PNG. `own` is this program.
pub fn pdf_page(own: &Path, target: &Path, page: u32) -> Result<Vec<u8>, String> {
    if cfg!(not(target_os = "macos")) {
        return Err("is a PDF, which Tervin can draw on macOS only.".into());
    }
    let file = open(target)?;
    let size = file
        .metadata()
        .map_err(|e| format!("cannot be read: {e}"))?
        .len();
    if size > MAX_PDF {
        return Err("is larger than 64 MB, which is the most this panel draws of a PDF.".into());
    }
    let mut command = crate::confine::reads_only(own);
    command.arg(FLAG).arg(page.to_string()).stdin(file);
    use tervin_core::binaries::{run_bounded_keeping_stderr, RunFailure};
    match run_bounded_keeping_stderr(&mut command, DRAW_FOR, MAX_PAGE) {
        Ok((status, out, _)) if status.success() => Ok(out),
        // The one code this program answers with its own sentence. A crash has none.
        Ok((status, _, said)) if status.code() == Some(REFUSED) => {
            Err(String::from_utf8_lossy(&said).trim().to_string())
        }
        Ok((status, ..)) => Err(format!(
            "could not be drawn: the drawing ended with {status}."
        )),
        Err(RunFailure::TimedOut) => Err(format!(
            "was not drawn in {} seconds, so it was stopped.",
            DRAW_FOR.as_secs()
        )),
        Err(RunFailure::Overflow { .. }) => {
            Err("could not be drawn: the picture of this page is too large.".into())
        }
        Err(_) => Err("could not be drawn: the program that draws it did not start.".into()),
    }
}

/// What [`serve_from_args`] ends with when standard error holds one sentence of its own.
const REFUSED: i32 = 3;

/// Draw one page of the PDF on standard input, if `args` ask for that.
pub fn serve_from_args(args: &[String]) -> Option<i32> {
    let [flag, page] = args else { return None };
    if flag != FLAG {
        return None;
    }
    let mut bytes = Vec::new();
    let drawn = std::io::stdin()
        .take(MAX_PDF)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot be read: {e}"))
        .and_then(|_| draw(&bytes, page.parse().unwrap_or(0)));
    Some(match drawn {
        Ok((pages, png)) => {
            let mut out = std::io::stdout();
            let wrote = out
                .write_all(&pages.to_be_bytes())
                .and_then(|()| out.write_all(&png))
                .and_then(|()| out.flush());
            i32::from(wrote.is_err())
        }
        Err(why) => {
            eprintln!("{why}");
            REFUSED
        }
    })
}

#[cfg(not(target_os = "macos"))]
fn draw(_: &[u8], _: u32) -> Result<(u32, Vec<u8>), String> {
    Err("is a PDF, which Tervin can draw on macOS only.".into())
}

#[cfg(target_os = "macos")]
fn draw(bytes: &[u8], page: u32) -> Result<(u32, Vec<u8>), String> {
    use objc2::AllocAnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSColor, NSDeviceRGBColorSpace, NSGraphicsContext,
        NSPDFImageRep, NSRectFill,
    };
    use objc2_foundation::{NSData, NSDictionary, NSPoint, NSRect, NSSize};

    let unread = "could not be read as a PDF. It is damaged, or it needs a password.";
    let pdf = NSPDFImageRep::imageRepWithData(&NSData::with_bytes(bytes)).ok_or(unread)?;
    // What AppKit answers for bytes that are no PDF is one with no pages.
    let pages = u32::try_from(pdf.pageCount()).unwrap_or(0);
    if pages == 0 {
        return Err(unread.into());
    }
    if page == 0 || page > pages {
        return Err(format!("has no page {page}. It has {pages}."));
    }
    pdf.setCurrentPage(page as isize - 1);
    let size = pdf.bounds().size;
    let scale = (PAGE_WIDTH / size.width).min(PAGE_HEIGHT / size.height);
    if !scale.is_finite() || scale <= 0.0 {
        return Err(format!("says page {page} has no size."));
    }
    let across = |points: f64| (points * scale).round().max(1.0);
    let whole = NSRect::new(
        NSPoint::new(0.0, 0.0),
        NSSize::new(across(size.width), across(size.height)),
    );
    let failed = || "could not be drawn: macOS gave no picture.".to_string();
    // SAFETY: no planes are passed, so AppKit allocates them, and the four samples of eight bits are
    // what an RGB space with alpha has.
    let bitmap = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            std::ptr::null_mut(),
            whole.size.width as isize,
            whole.size.height as isize,
            8,
            4,
            true,
            false,
            NSDeviceRGBColorSpace,
            0,
            0,
        )
    }
    .ok_or_else(failed)?;
    let context =
        NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap).ok_or_else(failed)?;
    NSGraphicsContext::setCurrentContext(Some(&context));
    // Paper: a PDF draws on nothing, and its text is black under both themes.
    NSColor::whiteColor().setFill();
    NSRectFill(whole);
    if !pdf.drawInRect(whole) {
        return Err(failed());
    }
    context.flushGraphics();
    // SAFETY: the dictionary is empty, so no value in it has a wrong type.
    let png = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    }
    .ok_or_else(failed)?;
    Ok((pages, png.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refusal(bytes: &[u8]) -> Option<String> {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.png");
        std::fs::write(&path, bytes).unwrap();
        picture(&path).err()
    }

    fn a_gif(screen: (u16, u16), frame: (u16, u16)) -> Vec<u8> {
        let mut out = b"GIF89a".to_vec();
        out.extend(screen.0.to_le_bytes());
        out.extend(screen.1.to_le_bytes());
        // A colour table of two, then an extension with one block.
        out.extend([0x80, 0, 0, 0, 0, 0, 255, 255, 255]);
        out.extend([0x21, 0xF9, 4, 0, 0, 0, 0, 0]);
        out.extend([0x2C, 0, 0, 0, 0]);
        out.extend(frame.0.to_le_bytes());
        out.extend(frame.1.to_le_bytes());
        out.extend([0, 2, 2, 0x4C, 1, 0, 0x3B]);
        out
    }

    fn a_webp(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        [b"RIFF\0\0\0\0WEBP", &kind[..], &[0; 4], body].concat()
    }

    #[test]
    fn a_picture_is_shown_for_what_its_bytes_are_and_never_for_its_name() {
        assert_eq!(refusal(&a_gif((1, 1), (1, 1))), None);
        assert!(refusal(b"<svg xmlns='http://www.w3.org/2000/svg'/>")
            .unwrap()
            .contains("is not a PNG, JPEG, GIF or WebP"));
        assert!(refusal(b"").is_some());
    }

    #[test]
    fn a_small_file_that_claims_a_huge_picture_is_refused_before_a_window_decodes_it() {
        let huge = "The most is 50 megapixels.";
        for bytes in [
            a_gif((60_000, 60_000), (1, 1)),
            // The size the window would draw is the frame's, not the screen's.
            a_gif((1, 1), (60_000, 60_000)),
            a_webp(b"VP8X", &[0, 0, 0, 0, 0xFF, 0xFF, 0, 0xFF, 0xFF, 0]),
            a_webp(b"VP8L", &[0x2F, 0xFF, 0xFF, 0xFF, 0x0F]),
            a_webp(b"VP8 ", &[0, 0, 0, 0x9D, 1, 0x2A, 0xFF, 0x3F, 0xFF, 0x3F]),
        ] {
            let why = refusal(&bytes).expect("a huge picture was let through");
            assert!(why.contains(huge), "{why}");
        }
        assert_eq!(
            webp(&a_webp(b"VP8X", &[0, 0, 0, 0, 9, 0, 0, 4, 0, 0])),
            Some((10, 5))
        );
        assert_eq!(
            webp(&a_webp(b"VP8 ", &[0, 0, 0, 0x9D, 1, 0x2A, 10, 0, 5, 0])),
            Some((10, 5))
        );
        // 9 and 4, which are one less, in 14 bits each.
        let bits = (9u32 | 4 << 14).to_le_bytes();
        assert_eq!(
            webp(&a_webp(b"VP8L", &[&[0x2F], &bits[..]].concat())),
            Some((10, 5))
        );
    }

    #[test]
    fn a_picture_over_the_limit_is_refused_with_the_limit() {
        let mut bytes = a_gif((1, 1), (1, 1));
        bytes.resize(MAX_BYTES as usize + 1, 0);
        assert!(refusal(&bytes).unwrap().contains("20 MB"));
    }
}
