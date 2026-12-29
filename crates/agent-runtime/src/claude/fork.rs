//! Watching a forked Claude Code conversation be a copy, and not the original (#1017).
//!
//! `--resume <id> --fork-session` is documented to copy. Tervin does not take that on trust: it
//! reads what the original's transcript held before the copy starts, which session Claude Code then
//! says it is in, and the transcript again once the copy has had a turn. Only that sequence, seen
//! whole, changes what the capability says.

use super::transcript_of;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use tervin_core::CapabilityLevel;

/// What the capability says until this Tervin has watched one.
const UNSEEN: &str = "Claude Code 2.1.358 was seen to copy a conversation. Since Tervin started, none \
    has been checked here. It asks for a copy \
    with `--resume` and `--fork-session`, checks that Claude Code answers in a new session and that \
    the original's file is unchanged when its first turn ends, and stops the copy if either is not \
    so. By then your prompt may be in the original. The copy is made with its first prompt: before \
    that there is nothing of it to resume.";
const SEEN: &str =
    "Since Tervin started, Claude Code was seen to answer a copy in a new session, with \
    the original's file unchanged when that turn ended. Each copy is checked the same way, and \
    stopped if it is not one. Tervin does not check what a copy remembers.";

pub(super) fn level(seen: bool) -> CapabilityLevel {
    CapabilityLevel::partial(if seen { SEEN } else { UNSEEN })
}

/// The original's transcript as it was before the copy started.
struct Before {
    file: PathBuf,
    len: u64,
    digest: [u8; 32],
}

/// What became of the original while the copy had its first turn.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Original {
    Unchanged,
    /// Something was added to it, and nothing of that names the copy's directory: its own Thread, or
    /// a `claude` in a pane, may have gone on with it.
    WentOn,
    /// Its file could not be found or read.
    NotRead,
}

pub(super) struct ForkWatch {
    original: String,
    /// The copy's directory, which Claude Code writes on each line of a transcript.
    cwd: String,
    before: Option<Before>,
    named: bool,
}

impl ForkWatch {
    /// `Err` where Claude Code's folder is known and holds no transcript to copy. `config` is `None`
    /// where Tervin cannot say which folder the process will use, and then only the session is watched.
    pub(super) fn before(
        original: &str,
        cwd: &str,
        config: Option<&Path>,
    ) -> Result<Self, &'static str> {
        const NOTHING: &str = "Claude Code has no saved conversation for this Thread, so there is \
                               nothing to copy";
        // It becomes a file name below, and an argument.
        if uuid::Uuid::parse_str(original).is_err() {
            return Err("its session id is not one Claude Code gives");
        }
        let file = match config.map(|dir| transcript_of(dir, original)) {
            Some(Ok(Some(file))) => Some(file),
            Some(Ok(None)) => return Err(NOTHING),
            Some(Err(_)) | None => None,
        };
        let before = file.and_then(|file| {
            let len = std::fs::metadata(&file).ok()?.len();
            let digest = digest(&file, len).ok()?;
            Some(Before { file, len, digest })
        });
        Ok(Self {
            original: original.to_string(),
            cwd: cwd.to_string(),
            before,
            named: false,
        })
    }

    /// Claude Code said which session it is in.
    pub(super) fn answered(&mut self, session: Option<&str>) -> Result<(), &'static str> {
        match session {
            Some(id) if id.eq_ignore_ascii_case(&self.original) => {
                Err("Claude Code went on with the original conversation and made no copy")
            }
            Some(id) if uuid::Uuid::parse_str(id).is_ok() => {
                self.named = true;
                Ok(())
            }
            _ => Err("Claude Code did not say which session it is in"),
        }
    }

    pub(super) fn is_named(&self) -> bool {
        self.named
    }

    /// Read the original again. `Err` where the copy wrote in it.
    pub(super) fn after(&self) -> Result<Original, &'static str> {
        const CHANGED: &str = "the original conversation's file no longer holds what it held";
        let Some(before) = &self.before else {
            return Ok(Original::NotRead);
        };
        match digest(&before.file, before.len) {
            Ok(digest) if digest == before.digest => {}
            Ok(_) => return Err(CHANGED),
            Err(_) => return Ok(Original::NotRead),
        }
        // Read after the digest, which takes a while on a long one: what came meanwhile counts.
        match added(&before.file, before.len) {
            Ok(text) if text.is_empty() => Ok(Original::Unchanged),
            Ok(text) if self.wrote(&text) => {
                Err("the copy wrote in the original conversation's file")
            }
            Ok(_) => Ok(Original::WentOn),
            Err(_) => Ok(Original::NotRead),
        }
    }

    /// Whether a line of `text` was written by a process in the copy's directory, under either
    /// spelling of it: `/var` and `/private/var` are one directory on macOS.
    fn wrote(&self, text: &str) -> bool {
        let real = std::fs::canonicalize(&self.cwd).map(|p| p.display().to_string());
        text.lines()
            .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
            .filter_map(|line| Some(line.get("cwd")?.as_str()?.to_string()))
            .any(|cwd| cwd == self.cwd || Ok(&cwd) == real.as_ref().map_err(|_| ()))
    }
}

fn digest(file: &Path, len: u64) -> std::io::Result<[u8; 32]> {
    let mut read = std::fs::File::open(file)?.take(len);
    let mut hash = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        match read.read(&mut buffer)? {
            0 => return Ok(hash.finalize().into()),
            n => hash.update(&buffer[..n]),
        }
    }
}

fn added(file: &Path, from: u64) -> std::io::Result<String> {
    use std::io::Seek;
    let mut read = std::fs::File::open(file)?;
    read.seek(std::io::SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    read.read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    fn kept(text: &str) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("projects/-w-repo");
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join(format!("{ID}.jsonl"));
        std::fs::write(&file, text).unwrap();
        (dir, file)
    }

    #[test]
    fn the_original_is_said_to_be_unchanged_only_where_its_file_is() {
        let (dir, file) = kept("{\"cwd\":\"/w/repo\"}\n");
        let watch = ForkWatch::before(ID, "/w/copy", Some(dir.path())).unwrap();
        assert_eq!(watch.after(), Ok(Original::Unchanged));

        std::fs::write(&file, "{\"cwd\":\"/w/repo\"}\n{\"cwd\":\"/w/repo\"}\n").unwrap();
        assert_eq!(watch.after(), Ok(Original::WentOn));
        std::fs::write(&file, "{\"cwd\":\"/w/repo\"}\n{\"cwd\":\"/w/copy\"}\n").unwrap();
        assert!(watch.after().unwrap_err().contains("wrote in"));
        std::fs::write(&file, "{\"cwd\":\"/w/xxxx\"}\n").unwrap();
        assert!(watch.after().unwrap_err().contains("no longer holds"));
        std::fs::write(&file, "").unwrap();
        assert!(watch.after().unwrap_err().contains("no longer holds"));
        std::fs::remove_file(&file).unwrap();
        assert_eq!(watch.after(), Ok(Original::NotRead));
    }

    #[test]
    fn a_thread_with_nothing_saved_is_not_forked_and_an_unknown_folder_is_not_read() {
        let (dir, _) = kept("{}\n");
        let other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
        let refused = |r: Result<ForkWatch, &'static str>| r.err().expect("it was let through");
        assert!(refused(ForkWatch::before(other, "/c", Some(dir.path()))).contains("no saved"));
        assert!(refused(ForkWatch::before("../../x", "/c", Some(dir.path()))).contains("not one"));
        let watch = ForkWatch::before(ID, "/c", None).unwrap();
        assert_eq!(watch.after(), Ok(Original::NotRead));
    }

    #[test]
    fn an_answer_in_the_original_or_in_no_named_session_is_not_a_copy() {
        let mut watch = ForkWatch::before(ID, "/c", None).unwrap();
        assert!(watch.answered(Some(&ID.to_uppercase())).is_err());
        assert!(watch.answered(None).is_err());
        assert!(!watch.is_named());
        assert!(watch.answered(Some("")).is_err());
        watch
            .answered(Some("22222222-2222-4222-8222-222222222222"))
            .unwrap();
        assert!(watch.is_named());
    }
}
