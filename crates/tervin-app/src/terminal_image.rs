//! The picture behind the terminal (#995): one PNG or JPEG, copied into Tervin's own folder.
//!
//! A copy and not a path, because a stored path is one that `settings.toml`, or anything else
//! that writes a setting, could point at another file to be read at each launch. The copy also
//! stays when the original moves, and macOS asks about the Desktop or Documents folder once at
//! most.
//!
//! The web view names no path anywhere here: the host opens the dialog, and what may be read
//! back is the copy. A picture replaces the one in use only after the page has decoded it,
//! because a header can be sound and the rest damaged.

use std::io::Read;
use std::path::{Path, PathBuf};

use parking_lot::Mutex;

/// A photo from a camera is 5 to 15 MB; more is a file nobody means to put behind text.
pub(crate) const MAX_BYTES: u64 = 20 * 1024 * 1024;

/// Decoded, a picture is four bytes a pixel: 200 MB at this many, once, before it is scaled down.
/// Above any camera's ordinary output, and a small file can claim far more.
const MAX_PIXELS: u64 = 50_000_000;

/// Where the copy is.
pub fn stored() -> PathBuf {
    tervin_core::paths::data_dir().join("terminal-image")
}

/// The picture last picked, between the dialog and the page's answer that it could draw it.
static OFFERED: Mutex<Option<Vec<u8>>> = Mutex::new(None);

/// Check the file a person picked and answer its bytes, held until [`settle`].
pub fn offer(from: &Path) -> Result<Vec<u8>, String> {
    let bytes = check(from).map_err(|why| format!("{} {why}", from.display()))?;
    *OFFERED.lock() = Some(bytes.clone());
    Ok(bytes)
}

/// Copy the picture that was offered to `dest`, or let it go.
pub fn settle(keep: bool, dest: &Path) -> Result<(), String> {
    let offered = OFFERED.lock().take();
    if !keep {
        return Ok(());
    }
    let bytes = offered.ok_or("No picture was chosen.")?;
    let base = dest.parent().unwrap_or(dest);
    tervin_core::paths::write_private_within(base, dest, &bytes)
        .map_err(|e| format!("The picture could not be copied: {e}"))
}

/// The bytes of a picture somebody keeps anywhere, through a link too.
fn check(from: &Path) -> Result<Vec<u8>, String> {
    read_checked(open(from)?)
}

/// A file somebody named, through a link too.
pub(crate) fn open(from: &Path) -> Result<std::fs::File, String> {
    // Before it is opened, because opening a pipe waits for a writer.
    let kind = std::fs::metadata(from).map_err(|e| format!("cannot be read: {e}"))?;
    if !kind.is_file() {
        return Err("is not a file.".into());
    }
    std::fs::File::open(from).map_err(|e| format!("cannot be read: {e}"))
}

/// Delete the copy. One that is not there is already deleted.
pub fn clear(dest: &Path) -> Result<(), String> {
    match std::fs::remove_file(dest) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("The picture could not be removed: {e}"))
        }
        _ => Ok(()),
    }
}

/// The copy's bytes, checked again: the file is on a disk other programs write to.
pub fn read(stored: &Path) -> Result<Vec<u8>, String> {
    let said = |e: std::io::Error| match e.kind() {
        std::io::ErrorKind::NotFound => "There is no picture in Tervin's folder.".to_string(),
        _ => format!("Tervin's copy of the picture cannot be read: {e}"),
    };
    // Before it is opened, for the reason in `check`.
    let kind = std::fs::symlink_metadata(stored).map_err(said)?;
    if !kind.is_file() {
        return Err("Tervin's copy of the picture is no longer a file.".into());
    }
    let file = tervin_core::paths::open_not_following(stored).map_err(said)?;
    read_checked(file).map_err(|why| format!("Tervin's copy of the picture {why}"))
}

/// Everything in `file`, if it is a picture within the bounds. The error finishes a sentence
/// that starts with the file's name.
pub(crate) fn read_checked(file: std::fs::File) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    // One over, so a file that grows while it is read is still refused.
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot be read: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("is larger than 20 MB.".into());
    }
    drawable(&bytes)?;
    Ok(bytes)
}

/// Whether the header is a PNG's or a JPEG's, with a size a window can decode.
pub(crate) fn drawable(bytes: &[u8]) -> Result<(), String> {
    let Some((width, height)) = size_in_pixels(bytes) else {
        return Err("is not a PNG or JPEG picture.".into());
    };
    in_bounds(width, height)
}

/// Whether a window can decode a picture of this size.
pub(crate) fn in_bounds(width: u32, height: u32) -> Result<(), String> {
    if width == 0 || height == 0 {
        return Err("has no pixels.".into());
    }
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(format!(
            "is {width} by {height} pixels. The most is 50 megapixels."
        ));
    }
    Ok(())
}

/// Width and height from the header of a PNG or a JPEG, and `None` for anything else. What the
/// bytes are decides it, and never the file's name.
pub(crate) fn size_in_pixels(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        // IHDR is always first: its length and name, then the two sizes.
        if bytes.get(12..16)? != b"IHDR" {
            return None;
        }
        let word = |at: usize| Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?));
        return Some((word(16)?, word(20)?));
    }
    if !bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return None;
    }
    let half = |at: usize| Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?));
    let mut at = 2;
    loop {
        if *bytes.get(at)? != 0xFF {
            return None;
        }
        let marker = *bytes.get(at + 1)?;
        match marker {
            // Any number of fill bytes may stand before a marker.
            0xFF => at += 1,
            // The start of a frame, in any of its thirteen forms: length, precision, height, width.
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF => {
                return Some((half(at + 7)?.into(), half(at + 5)?.into()));
            }
            // The scan or the end, before any frame.
            0xD9 | 0xDA => return None,
            _ => at += 2 + usize::from(half(at + 2)?).max(2),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One picture is offered at a time in the app, and these tests share it.
    static ONE: Mutex<()> = Mutex::new(());

    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut out = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        out.extend(width.to_be_bytes());
        out.extend(height.to_be_bytes());
        out
    }

    /// Two segments, one with fill bytes before it, then a progressive frame.
    fn jpeg(width: u16, height: u16) -> Vec<u8> {
        let mut out = vec![
            0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xFF, 0xDB, 0, 3, 9,
        ];
        out.extend([0xFF, 0xC2, 0, 17, 8]);
        out.extend(height.to_be_bytes());
        out.extend(width.to_be_bytes());
        out
    }

    #[test]
    fn a_picture_is_known_by_its_bytes_and_copied_for_its_owner_alone() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("terminal-image");
        let _one = ONE.lock();
        for (name, bytes) in [("a.txt", png(640, 480)), ("b.png", jpeg(640, 480))] {
            let from = dir.path().join(name);
            std::fs::write(&from, &bytes).unwrap();
            assert_eq!(offer(&from).unwrap(), bytes, "{name}");
            settle(true, &dest).unwrap();
            // The original may go: what is read is the copy.
            std::fs::remove_file(&from).unwrap();
            assert_eq!(read(&dest).unwrap(), bytes, "{name}");
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&dest).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn a_file_that_is_no_picture_is_refused_and_the_picture_in_use_stays() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("terminal-image");
        let good = dir.path().join("good.png");
        std::fs::write(&good, png(10, 10)).unwrap();
        let _one = ONE.lock();
        offer(&good).unwrap();
        settle(true, &dest).unwrap();

        let mut long = png(10, 10);
        long.resize(MAX_BYTES as usize + 1, 0);
        for (bytes, why) in [
            (b"AWS_SECRET=1".to_vec(), "is not a PNG or JPEG"),
            (b"<svg onload='x'/>".to_vec(), "is not a PNG or JPEG"),
            (b"GIF89a\x01\0\x01\0".to_vec(), "is not a PNG or JPEG"),
            (vec![], "is not a PNG or JPEG"),
            // Cut off inside the header, and a frame that never comes.
            (png(10, 10)[..18].to_vec(), "is not a PNG or JPEG"),
            (jpeg(10, 10)[..12].to_vec(), "is not a PNG or JPEG"),
            (vec![0xFF, 0xD8, 0xFF, 0xDA, 0, 2], "is not a PNG or JPEG"),
            (png(0, 10), "has no pixels"),
            (png(u32::MAX, u32::MAX), "50 megapixels"),
            (jpeg(10_000, 5_001), "50 megapixels"),
            (long, "larger than 20 MB"),
        ] {
            // Named as a picture, which is not what decides it.
            let from = dir.path().join("x.png");
            std::fs::write(&from, bytes).unwrap();
            let said = offer(&from).unwrap_err();
            assert!(said.contains(why), "{said}");
            assert!(!said.contains("SECRET"), "{said}");
        }
        assert!(offer(dir.path()).unwrap_err().contains("not a file"));
        // A sound header the page could not draw the rest of: what was in use stays.
        let from = dir.path().join("cut.png");
        std::fs::write(&from, png(20, 20)).unwrap();
        offer(&from).unwrap();
        settle(false, &dest).unwrap();
        settle(true, &dest).unwrap_err();
        assert_eq!(read(&dest).unwrap(), png(10, 10));
    }

    #[test]
    fn a_copy_that_is_gone_or_was_swapped_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("terminal-image");
        assert!(read(&dest).unwrap_err().contains("no picture"));
        std::fs::write(&dest, "not a picture").unwrap();
        assert!(read(&dest).unwrap_err().contains("not a PNG"));
        clear(&dest).unwrap();
        clear(&dest).unwrap();
        assert!(!dest.exists());
        #[cfg(unix)]
        {
            let other = dir.path().join("other.png");
            std::fs::write(&other, png(1, 1)).unwrap();
            std::os::unix::fs::symlink(&other, &dest).unwrap();
            read(&dest).unwrap_err();
            // A pipe nobody writes to, which would hold an open for ever.
            std::fs::remove_file(&dest).unwrap();
            let name = std::ffi::CString::new(dest.to_str().unwrap()).unwrap();
            assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
            assert!(read(&dest).unwrap_err().contains("no longer a file"));
        }
    }
}
