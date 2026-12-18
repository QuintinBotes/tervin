//! What both stores do around a schema version: read the one a file records from its
//! bytes, and keep a copy of the file before a step changes it (spec 046).
//!
//! Both stores refuse a file a newer Tervin wrote (spec 046, US4), and the refusal is
//! only worth anything if asking leaves the file as it was. Asking through SQLite does
//! not: a read of a file in WAL mode takes a read mark in the `-shm`, and a connection
//! that finds a WAL nobody holds recovers it and folds it into the file on close. So the
//! question is answered from the bytes, before SQLite opens anything.

use std::io::Read;
use std::path::{Path, PathBuf};

/// The highest `user_version` the file at `path` or its `-wal` records, or `None` when
/// there is no file.
///
/// The highest rather than the committed one: a page-1 frame the newer build has not
/// committed yet is still a newer build writing this file, and the answer only decides
/// whether to refuse. A file that is not a SQLite database reads as 0 and is left to
/// SQLite to name.
pub fn stamped_version(path: &Path) -> std::io::Result<Option<i64>> {
    let mut header = Vec::with_capacity(100);
    match std::fs::File::open(path) {
        Ok(file) => file.take(100).read_to_end(&mut header)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    if header.len() < 100 || !header.starts_with(b"SQLite format 3\0") {
        return Ok(Some(0));
    }
    let mut highest = version_in(&header);
    let mut wal_path = PathBuf::from(path).into_os_string();
    wal_path.push("-wal");
    let wal = match std::fs::read(&wal_path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Some(highest)),
        Err(e) => return Err(e),
    };
    // The WAL format: a 32-byte header, then frames of a 24-byte header and one page.
    // A frame belongs to this WAL only while its salts match the header's; the first
    // that does not is where an earlier generation's leftovers begin.
    if wal.len() < 32 || !matches!(be32(&wal[0..4]), 0x377f_0682 | 0x377f_0683) {
        return Ok(Some(highest));
    }
    let page_size = be32(&wal[8..12]) as usize;
    let salts = &wal[16..24];
    let mut at = 32;
    while page_size >= 100 && at + 24 + page_size <= wal.len() {
        let frame = &wal[at..at + 24 + page_size];
        if &frame[8..16] != salts {
            break;
        }
        if be32(&frame[0..4]) == 1 {
            highest = highest.max(version_in(&frame[24..]));
        }
        at += 24 + page_size;
    }
    Ok(Some(highest))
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
    // nothing, and the step's own copy is already in place.
    let parent = copy.parent().filter(|p| !p.as_os_str().is_empty());
    let entries = std::fs::read_dir(parent.unwrap_or(Path::new(".")));
    for entry in entries.into_iter().flatten().flatten() {
        if entry.file_name().to_string_lossy().starts_with(&prefix) && entry.path() != copy {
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

    #[test]
    fn no_file_is_no_stamp_and_a_file_that_is_not_sqlite_is_zero() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        assert_eq!(stamped_version(&path).unwrap(), None);
        std::fs::write(&path, b"not a database").unwrap();
        assert_eq!(stamped_version(&path).unwrap(), Some(0));
    }
}
