//! What both stores do around a schema version: read the one a file records from its
//! bytes, and keep a copy of the file before a step changes it (spec 046).
//!
//! Both stores refuse a file a newer Tervin wrote (spec 046, US4), and the refusal is
//! only worth anything if asking leaves the file as it was. Asking through an ordinary
//! SQLite connection does not: a read of a file in WAL mode takes a read mark in the
//! `-shm`, and a connection that finds a WAL nobody holds recovers it and folds it into
//! the file on close. So the file's own header is read through an `immutable` connection,
//! which touches neither, and the WAL is read here from its bytes.
//!
//! That connection takes no lock, so it can read while a closing one folds the WAL into the
//! file from page 1 up, when the header already counts pages the file has not grown to.
//! SQLite calls such a file malformed. Each caller sets `writable_schema`, which turns that
//! one comparison off, on a connection that can write nothing: whether the file is damaged is
//! for the open that waits for the locks to say (#854).
//!
//! Not with `std::fs::File` on the database itself: closing any descriptor on it drops
//! every POSIX lock this process holds on that file, another connection's included, and
//! SQLite's own descriptors are the ones that know to wait.

use std::io::Read;
use std::path::{Path, PathBuf};

/// The `user_version` the database at `path` records, committed to the file or to its
/// `-wal`, or `None` when there is no file. `read_header` answers `PRAGMA user_version`
/// over the `immutable` URI it is handed, which reads the file and never its WAL.
///
/// The WAL is read first: a checkpoint writes a page into the file before the WAL lets
/// go of it, so a stamp moving between the two while this asks is seen in one of them.
pub fn stamped_version(
    path: &Path,
    read_header: impl FnOnce(&str) -> std::io::Result<i64>,
) -> std::io::Result<Option<i64>> {
    // SQLite opens a link's target and looks for the WAL beside that.
    let path = match std::fs::canonicalize(path) {
        Ok(path) => path,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let mut wal = path.clone().into_os_string();
    wal.push("-wal");
    let in_wal = match std::fs::File::open(&wal) {
        Ok(file) => committed_in_wal(std::io::BufReader::new(file))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    let mut uri = String::from("file:");
    for c in path.to_string_lossy().chars() {
        match c {
            '%' => uri.push_str("%25"),
            '?' => uri.push_str("%3f"),
            '#' => uri.push_str("%23"),
            c => uri.push(c),
        }
    }
    uri.push_str("?immutable=1");
    let in_file = read_header(&uri)?;
    Ok(Some(in_wal.map_or(in_file, |v| v.max(in_file))))
}

/// The `user_version` of the last page 1 a committed transaction in this WAL wrote, read
/// as SQLite's recovery reads it: the header and every frame checksummed, a frame
/// counting only while its salts are the header's, and a transaction only once its
/// commit frame is there. Anything after the first frame that fails is not in the WAL.
fn committed_in_wal(mut wal: impl Read) -> std::io::Result<Option<i64>> {
    let mut header = [0u8; 32];
    if read_whole(&mut wal, &mut header)?.is_none() {
        return Ok(None);
    }
    let big_endian = match be32(&header[0..4]) {
        0x377f_0682 => false,
        0x377f_0683 => true,
        _ => return Ok(None),
    };
    let page_size = be32(&header[8..12]) as usize;
    if be32(&header[4..8]) != 3_007_000
        || !page_size.is_power_of_two()
        || !(512..=65536).contains(&page_size)
    {
        return Ok(None);
    }
    let mut sum = checksum((0, 0), &header[..24], big_endian);
    if sum != (be32(&header[24..28]), be32(&header[28..32])) {
        return Ok(None);
    }
    let mut frame = vec![0u8; 24 + page_size];
    let (mut page_one, mut committed) = (None, None);
    while read_whole(&mut wal, &mut frame)?.is_some() {
        if frame[8..16] != header[16..24] {
            break;
        }
        sum = checksum(
            checksum(sum, &frame[..8], big_endian),
            &frame[24..],
            big_endian,
        );
        if sum != (be32(&frame[16..20]), be32(&frame[20..24])) {
            break;
        }
        if be32(&frame[0..4]) == 1 {
            page_one = Some(version_in(&frame[24..]));
        }
        if be32(&frame[4..8]) != 0 {
            committed = page_one.or(committed);
        }
    }
    Ok(committed)
}

/// SQLite's WAL checksum, continued from `sum` over `bytes`, eight at a time.
fn checksum(sum: (u32, u32), bytes: &[u8], big_endian: bool) -> (u32, u32) {
    let word = |b: &[u8]| {
        let b = [b[0], b[1], b[2], b[3]];
        if big_endian {
            u32::from_be_bytes(b)
        } else {
            u32::from_le_bytes(b)
        }
    };
    bytes.as_chunks::<8>().0.iter().fold(sum, |(s0, s1), pair| {
        let s0 = s0.wrapping_add(word(&pair[..4])).wrapping_add(s1);
        let s1 = s1.wrapping_add(word(&pair[4..])).wrapping_add(s0);
        (s0, s1)
    })
}

/// Fill `buf`, or `None` at a clean or a torn end.
fn read_whole(from: &mut impl Read, buf: &mut [u8]) -> std::io::Result<Option<()>> {
    match from.read_exact(buf) {
        Ok(()) => Ok(Some(())),
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => Ok(None),
        Err(e) => Err(e),
    }
}

/// Keep one copy of the database at `path` beside it, as `<file>.before-v<version>`,
/// before a step brings it to `version` (FR-009). `write` fills the file it is handed,
/// which is created empty and readable only by its owner first.
///
/// One copy, because its purpose is undoing the step just taken: an earlier one is
/// removed, and only once this one is in place. An error names the file and says the
/// step did not run, because the caller returns it before running the step.
pub fn keep_one_copy(
    path: &Path,
    version: i64,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> std::io::Result<PathBuf> {
    let prefix = format!(
        "{}.before-v",
        path.file_name().unwrap_or_default().to_string_lossy()
    );
    let copy = path.with_file_name(format!("{prefix}{version}"));
    let partial = path.with_file_name(format!("{prefix}{version}.partial"));
    let taken = (|| {
        // What an interrupted copy left; one that is not a file fails the create below.
        let _ = std::fs::remove_file(&partial);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.open(&partial)?;
        write(&partial)?;
        std::fs::rename(&partial, &copy)
    })();
    if let Err(e) = taken {
        let _ = std::fs::remove_file(&partial);
        return Err(std::io::Error::new(
            e.kind(),
            format!(
                "Could not keep a copy of {} as {} before bringing it to schema version \
                 {version}, so that step did not run: {e}",
                path.display(),
                copy.display()
            ),
        ));
    }
    // Best effort: an earlier copy that will not go is left beside this one, which loses
    // nothing, and the step's own copy is already in place. Only a name this function
    // gives, so a file the person named `<file>.before-v3.saved` is theirs and stays.
    let parent = copy.parent().filter(|p| !p.as_os_str().is_empty());
    let entries = std::fs::read_dir(parent.unwrap_or(Path::new(".")));
    for entry in entries.into_iter().flatten().flatten() {
        let name = entry.file_name();
        let earlier = name
            .to_str()
            .and_then(|name| name.strip_prefix(&prefix))
            .is_some_and(|v| !v.is_empty() && v.bytes().all(|b| b.is_ascii_digit()));
        if earlier && Some(name.as_os_str()) != copy.file_name() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(copy)
}

/// `user_version`, a signed 32-bit integer at offset 60 of page 1.
fn version_in(page: &[u8]) -> i64 {
    i64::from(be32(&page[60..64]) as i32)
}

fn be32(bytes: &[u8]) -> u32 {
    u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A WAL holding one page-1 frame stamped `version`, committed or not, its checksums
    /// as SQLite writes them unless `torn`.
    fn wal(version: i32, commit: bool, torn: bool) -> Vec<u8> {
        let page_size = 512usize;
        let mut header = Vec::new();
        for word in [0x377f_0682u32, 3_007_000, page_size as u32, 0, 7, 9] {
            header.extend_from_slice(&word.to_be_bytes());
        }
        let sum = checksum((0, 0), &header, false);
        header.extend_from_slice(&sum.0.to_be_bytes());
        header.extend_from_slice(&sum.1.to_be_bytes());
        let mut page = vec![0u8; page_size];
        page[60..64].copy_from_slice(&version.to_be_bytes());
        let mut frame = Vec::new();
        frame.extend_from_slice(&1u32.to_be_bytes());
        frame.extend_from_slice(&u32::from(commit).to_be_bytes());
        frame.extend_from_slice(&header[16..24]);
        let sum = checksum(checksum(sum, &frame[..8], false), &page, false);
        frame.extend_from_slice(&sum.0.to_be_bytes());
        frame.extend_from_slice(&sum.1.to_be_bytes());
        if torn {
            page[0] ^= 1;
        }
        [header, frame, page].concat()
    }

    #[test]
    fn only_a_committed_frame_that_checksums_counts() {
        assert_eq!(
            committed_in_wal(&wal(99, true, false)[..]).unwrap(),
            Some(99)
        );
        assert_eq!(committed_in_wal(&wal(99, false, false)[..]).unwrap(), None);
        assert_eq!(committed_in_wal(&wal(99, true, true)[..]).unwrap(), None);
        assert_eq!(committed_in_wal(&b"not a wal"[..]).unwrap(), None);
    }

    #[test]
    fn no_file_is_no_stamp() {
        let dir = tempfile::tempdir().unwrap();
        let asked = stamped_version(&dir.path().join("db"), |_| panic!("nothing to ask"));
        assert_eq!(asked.unwrap(), None);
    }
}
