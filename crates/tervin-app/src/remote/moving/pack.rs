//! What goes with an agent that moves, read and packed so that it is whole (spec 063, T003).
//!
//! Every file is copied into a folder of Tervin's own first and the digest is of the copy, so what
//! is sent is never read twice. The originals are then read again, and a difference packs once more
//! and then gives up: a file that is being written is never sent half.

use std::io::{Read as _, Write as _};
use std::os::unix::fs::{OpenOptionsExt as _, PermissionsExt as _};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use git_service::carry::Carried;
use git_service::GitService;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tervin_core::binaries;

use crate::commands::{CommandError, Result};

/// The largest single file. An agent's own work is text; one past this is a build's output or a
/// data set, which a person copies on purpose and not under a sheet about an agent.
const FILE_LIMIT: u64 = 256 * 1024 * 1024;

/// All of it, which is nine minutes at 2 MB/s, inside the half hour a send may take.
const TOTAL_LIMIT: u64 = 1024 * 1024 * 1024;

/// `tar` reads and writes at most [`TOTAL_LIMIT`] on this machine's own disk.
const TAR_LIMIT: Duration = Duration::from_secs(5 * 60);

/// A file as the sheet names it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Row {
    pub name: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Kind {
    File {
        sha256: String,
        bytes: u64,
        /// Whether it can be run.
        runs: bool,
    },
    Link(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Entry {
    path: String,
    kind: Kind,
}

impl Entry {
    fn bytes(&self) -> u64 {
        match &self.kind {
            Kind::File { bytes, .. } => *bytes,
            Kind::Link(_) => 0,
        }
    }

    fn line(&self) -> String {
        match &self.kind {
            Kind::File { sha256, runs, .. } => format!("file {sha256} {runs} {}\n", self.path),
            Kind::Link(target) => format!("link {} -> {target}\n", self.path),
        }
    }
}

/// The uncommitted work of a worktree, each file with its digest.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Work {
    pub carried: Carried,
    files: Vec<Entry>,
}

impl Work {
    pub fn read(git: &GitService, root: &Path) -> Result<Self> {
        Self::copied(git, root, None)
    }

    fn copied(git: &GitService, root: &Path, into: Option<&Path>) -> Result<Self> {
        let carried = git.carried(root).map_err(|e| in_the_way(e.to_string()))?;
        let names = carried.changed.iter().chain(&carried.new);
        let files = entries(root, names, into)?;
        for name in &carried.removed {
            plain_name(name)?;
        }
        Ok(Self { carried, files })
    }

    pub fn rows(&self, of: &[String]) -> Vec<Row> {
        self.files
            .iter()
            .filter(|file| of.contains(&file.path))
            .map(|file| Row {
                name: file.path.clone(),
                bytes: file.bytes(),
            })
            .collect()
    }

    pub fn bytes(&self) -> u64 {
        self.files.iter().map(Entry::bytes).sum()
    }

    /// One digest of all of it, for a sheet to be compared by.
    pub fn sha256(&self) -> String {
        let mut said = format!("head {}\n", self.carried.head);
        for name in &self.carried.removed {
            said.push_str(&format!("removed {name}\n"));
        }
        said.extend(self.files.iter().map(Entry::line));
        hex(&Sha256::digest(said.as_bytes()))
    }
}

/// A conversation as Claude Code keeps it: `<id>.jsonl`, and for a larger one the folder `<id>/`
/// beside it (`specs/063-move-agent/seen.md`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Talk {
    file: Entry,
    beside: Vec<Entry>,
}

/// What a sheet said of a conversation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TalkShown {
    pub bytes: u64,
    pub sha256: String,
    /// The files in the folder beside it.
    pub beside: usize,
    pub beside_bytes: u64,
    pub beside_sha256: String,
}

impl Talk {
    pub fn read(file: &Path) -> Result<Self> {
        Self::copied(file, None)
    }

    fn copied(file: &Path, into: Option<&Path>) -> Result<Self> {
        let unread = |what: &Path, e: std::io::Error| {
            in_the_way(format!("{} could not be read: {e}", what.display()))
        };
        let (Some(folder), Some(name), Some(id)) = (
            file.parent(),
            file.file_name().and_then(|n| n.to_str()),
            file.file_stem().and_then(|n| n.to_str()),
        ) else {
            return Err(in_the_way("The conversation's file has no name.".into()));
        };
        let mut names = Vec::new();
        let beside = folder.join(id);
        // A link there would take along files that are no part of the conversation.
        let linked = |path: &Path| {
            in_the_way(format!(
                "{} is a link, which is not followed.",
                path.display()
            ))
        };
        if std::fs::symlink_metadata(&beside).is_ok_and(|facts| facts.is_symlink()) {
            return Err(linked(&beside));
        }
        let mut folders = vec![beside];
        while let Some(dir) = folders.pop() {
            let listed = match std::fs::read_dir(&dir) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                listed => listed.map_err(|e| unread(&dir, e))?,
            };
            for entry in listed {
                let entry = entry.map_err(|e| unread(&dir, e))?;
                let path = entry.path();
                let kind = entry.file_type().map_err(|e| unread(&path, e))?;
                if kind.is_symlink() {
                    return Err(linked(&path));
                }
                if kind.is_dir() {
                    folders.push(path);
                    continue;
                }
                let name = path.strip_prefix(folder).ok().and_then(Path::to_str);
                names.push(name.map(str::to_string).ok_or_else(|| {
                    in_the_way(format!("{} has a name that is not text.", path.display()))
                })?);
            }
        }
        names.sort();
        let beside = entries(folder, names.iter(), into)?;
        let main = entries(folder, [name.to_string()].iter(), into)?.pop();
        match main {
            Some(file) if matches!(file.kind, Kind::File { .. }) => Ok(Self { file, beside }),
            _ => Err(in_the_way("The conversation is not a plain file.".into())),
        }
    }

    pub fn shown(&self) -> TalkShown {
        let lines: String = self.beside.iter().map(Entry::line).collect();
        TalkShown {
            bytes: self.file.bytes(),
            sha256: match &self.file.kind {
                Kind::File { sha256, .. } => sha256.clone(),
                Kind::Link(_) => String::new(),
            },
            beside: self.beside.len(),
            beside_bytes: self.beside.iter().map(Entry::bytes).sum(),
            beside_sha256: hex(&Sha256::digest(lines.as_bytes())),
        }
    }
}

/// Whether the conversation copied to `file` is the one `shown`, or that and what Claude Code adds
/// as it stops. Anything said since is not: the person has not seen that it goes.
fn only_closed_since(file: &Path, shown: &TalkShown, now: &TalkShown) -> std::io::Result<bool> {
    if (now.beside, &now.beside_sha256) != (shown.beside, &shown.beside_sha256) {
        return Ok(false);
    }
    let mut file = std::fs::File::open(file)?;
    let mut sum = Sha256::new();
    let mut before = std::io::Read::by_ref(&mut file).take(shown.bytes);
    std::io::copy(&mut before, &mut Hashing(&mut sum))?;
    let mut since = String::new();
    file.read_to_string(&mut since)?;
    let said = |line: &str| {
        serde_json::from_str::<serde_json::Value>(line)
            .ok()
            .and_then(|line| Some(line.get("type")?.as_str()?.to_string()))
            .is_none_or(|kind| kind == "user" || kind == "assistant")
    };
    Ok(hex(&sum.finalize()) == shown.sha256
        && !since.lines().filter(|line| !line.is_empty()).any(said))
}

struct Hashing<'a>(&'a mut Sha256);

impl std::io::Write for Hashing<'_> {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.update(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// A folder of Tervin's own that goes with this value.
pub struct Staging(PathBuf);

impl Staging {
    pub fn new(under: &Path) -> std::io::Result<Self> {
        let dir = under.join(format!("pack-{}", uuid::Uuid::new_v4().simple()));
        tervin_core::paths::create_private_dir(&dir)?;
        Ok(Self(dir))
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        // It holds a conversation. One a crash leaves goes at the next start.
        if let Err(e) = std::fs::remove_dir_all(&self.0) {
            tracing::warn!("{} could not be deleted: {e}", self.0.display());
        }
    }
}

/// What is packed from where.
pub struct Source<'a> {
    pub git: &'a GitService,
    pub root: &'a Path,
    pub conversation: &'a Path,
    /// The commits the other machine has, of those that are here too.
    pub known: &'a [String],
    pub work_sha256: &'a str,
    pub talk: &'a TalkShown,
}

/// One file, ready to be sent.
pub struct Packed {
    pub file: PathBuf,
    pub sha256: String,
    pub bytes: u64,
    _staging: Staging,
}

/// Pack `from` in a new folder under `under`. `sheet_changed` where it is not what was shown.
/// Blocking.
pub fn pack(from: &Source<'_>, under: &Path) -> Result<Packed> {
    pack_with(from, under, || {})
}

/// `between` runs after the copies are made and before the originals are read again: a test writes
/// there.
fn pack_with(from: &Source<'_>, under: &Path, mut between: impl FnMut()) -> Result<Packed> {
    let failed = |e: std::io::Error| CommandError::new("move_pack", e);
    for _ in 0..2 {
        let staging = Staging::new(under).map_err(failed)?;
        let dir = &staging.0;
        let (files, talked) = (dir.join("work"), dir.join("talk"));
        for new in [&files, &talked] {
            std::fs::create_dir(new).map_err(failed)?;
        }
        let work = Work::copied(from.git, from.root, Some(&files))?;
        let talk = Talk::copied(from.conversation, Some(&talked))?;
        between();
        if Work::read(from.git, from.root)? != work || Talk::read(from.conversation)? != talk {
            continue;
        }
        let copy = talked.join(&talk.file.path);
        if work.sha256() != from.work_sha256
            || !only_closed_since(&copy, from.talk, &talk.shown()).map_err(failed)?
        {
            return Err(CommandError::new(
                "sheet_changed",
                "The work or the conversation is no longer what the sheet showed.",
            ));
        }
        let beyond = (from.git)
            .commits_beyond(from.root, &work.carried.head, from.known)
            .map_err(|e| CommandError::new("move_pack", e))?;
        if beyond > 0 {
            (from.git)
                .bundle_head(
                    from.root,
                    &dir.join("commits.bundle"),
                    &work.carried.head,
                    from.known,
                )
                .map_err(|e| CommandError::new("move_pack", e))?;
        }
        let shown = talk.shown();
        let bundle = std::fs::metadata(dir.join("commits.bundle")).map_or(0, |file| file.len());
        within_limit(work.bytes() + shown.bytes + shown.beside_bytes + bundle)?;
        write_lists(dir, &work, &talk).map_err(failed)?;
        let names: Vec<String> = work
            .files
            .iter()
            .map(|f| format!("./{}\n", f.path))
            .collect();
        let list = dir.join("names");
        std::fs::write(&list, names.concat()).map_err(failed)?;
        tar(
            &dir.join("work.tar"),
            &files,
            &[std::ffi::OsStr::new("-T"), list.as_os_str()],
        )?;
        let mut parts = vec!["work.tar", "work.sums", "work.links", "work.runs"];
        parts.extend(["work.removed", "talk", "talk.sums"]);
        if beyond > 0 {
            parts.push("commits.bundle");
        }
        let parts: Vec<&std::ffi::OsStr> = parts.iter().map(std::ffi::OsStr::new).collect();
        let file = dir.join("pack.tar");
        tar(&file, dir, &parts)?;
        let mut sum = Sha256::new();
        let bytes = std::fs::File::open(&file)
            .and_then(|mut file| std::io::copy(&mut file, &mut Hashing(&mut sum)))
            .map_err(failed)?;
        return Ok(Packed {
            file,
            sha256: hex(&sum.finalize()),
            bytes,
            _staging: staging,
        });
    }
    Err(CommandError::new(
        "move_changing",
        "Something is still writing in this worktree or in the conversation, so it could not be packed whole.",
    ))
}

/// What the other side checks each file by, in the forms `sha256sum -c` and `read` take. No name in
/// them holds a line break or a backslash: [`plain_name`].
fn write_lists(dir: &Path, work: &Work, talk: &Talk) -> std::io::Result<()> {
    let sums = |entries: &[&Entry]| -> String {
        let line = |entry: &&Entry| match &entry.kind {
            Kind::File { sha256, .. } => format!("{sha256}  ./{}\n", entry.path),
            Kind::Link(_) => String::new(),
        };
        entries.iter().map(line).collect()
    };
    let (mut links, mut runs) = (String::new(), String::new());
    for file in &work.files {
        match &file.kind {
            Kind::Link(target) => links.push_str(&format!("./{}\n{target}\n", file.path)),
            Kind::File { runs: true, .. } => runs.push_str(&format!("./{}\n", file.path)),
            Kind::File { .. } => {}
        }
    }
    let removed: String = (work.carried.removed.iter())
        .map(|name| format!("./{name}\n"))
        .collect();
    let files: Vec<&Entry> = work.files.iter().collect();
    let said: Vec<&Entry> = talk.beside.iter().chain([&talk.file]).collect();
    for (name, text) in [
        ("work.sums", sums(&files)),
        ("work.links", links),
        ("work.runs", runs),
        ("work.removed", removed),
        ("talk.sums", sums(&said)),
    ] {
        std::fs::write(dir.join(name), text)?;
    }
    Ok(())
}

/// `tar -cf <to> -C <dir> <words>`, with names as the bytes they are and nothing of macOS's own.
fn tar(to: &Path, dir: &Path, words: &[&std::ffi::OsStr]) -> Result<()> {
    let located = binaries::locate("tar");
    let program = located
        .path()
        .ok_or_else(|| CommandError::new("move_pack", "There is no tar on this machine."))?;
    // The one format both write that holds a name's bytes and no locale.
    let format = match cfg!(target_os = "macos") {
        true => "--format=gnutar",
        false => "--format=gnu",
    };
    let mut command = Command::new(program);
    command
        .env("COPYFILE_DISABLE", "1")
        .args(["--no-xattrs", format, "-cf"])
        .arg(to)
        .arg("-C")
        .arg(dir)
        .args(words);
    match binaries::run_bounded_whole(&mut command, TAR_LIMIT) {
        Ok((status, _, _)) if status.success() => Ok(()),
        Ok((_, _, stderr)) => Err(CommandError::new(
            "move_pack",
            format!(
                "tar did not pack it: {}",
                String::from_utf8_lossy(&stderr).trim()
            ),
        )),
        Err(_) => Err(CommandError::new("move_pack", "tar did not finish.")),
    }
}

/// Each of `names` under `root` with its digest, copied into `into` as it is read.
fn entries<'a>(
    root: &Path,
    names: impl Iterator<Item = &'a String>,
    into: Option<&Path>,
) -> Result<Vec<Entry>> {
    let mut total = 0;
    let mut found = Vec::new();
    for name in names {
        plain_name(name)?;
        let entry = entry(root, name, into).map_err(|e| match e.kind() {
            std::io::ErrorKind::FileTooLarge => in_the_way(format!(
                "{name} is larger than {} MB, the most one file may be.",
                FILE_LIMIT / 1024 / 1024
            )),
            _ => in_the_way(format!("{name} could not be read: {e}")),
        })?;
        total += entry.bytes();
        within_limit(total)?;
        found.push(entry);
    }
    Ok(found)
}

fn entry(root: &Path, name: &str, into: Option<&Path>) -> std::io::Result<Entry> {
    let from = root.join(name);
    let to = into.map(|dir| dir.join(name));
    if let Some(above) = to.as_ref().and_then(|to| to.parent()) {
        std::fs::create_dir_all(above)?;
    }
    let path = name.to_string();
    if std::fs::symlink_metadata(&from)?.is_symlink() {
        let target = std::fs::read_link(&from)?;
        let text = target.to_str().filter(|t| !t.chars().any(char::is_control));
        let Some(text) = text else {
            return Err(std::io::Error::other("what it links to has no plain name"));
        };
        if let Some(to) = &to {
            std::os::unix::fs::symlink(&target, to)?;
        }
        return Ok(Entry {
            path,
            kind: Kind::Link(text.to_string()),
        });
    }
    // A pipe put there would otherwise be waited on for ever.
    let mut file = std::fs::File::options()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(&from)?;
    let facts = file.metadata()?;
    if !facts.is_file() {
        return Err(std::io::Error::other("it is not a plain file"));
    }
    let runs = facts.permissions().mode() & 0o100 != 0;
    let mut copy = match &to {
        Some(to) => Some(
            std::fs::File::options()
                .write(true)
                .create_new(true)
                .mode(if runs { 0o755 } else { 0o644 })
                .open(to)?,
        ),
        None => None,
    };
    let mut sum = Sha256::new();
    let mut bytes = 0;
    let mut chunk = vec![0; 64 * 1024];
    loop {
        let read = file.read(&mut chunk)?;
        let Some(piece) = chunk.get(..read).filter(|piece| !piece.is_empty()) else {
            break;
        };
        bytes += read as u64;
        if bytes > FILE_LIMIT {
            return Err(std::io::ErrorKind::FileTooLarge.into());
        }
        sum.update(piece);
        if let Some(copy) = &mut copy {
            copy.write_all(piece)?;
        }
    }
    Ok(Entry {
        path,
        kind: Kind::File {
            sha256: hex(&sum.finalize()),
            bytes,
            runs,
        },
    })
}

/// A name every tool on both sides reads as itself, on a line of its own.
fn plain_name(name: &str) -> Result<()> {
    match name.contains('\\') || name.chars().any(char::is_control) {
        true => Err(in_the_way(format!(
            "{name:?} has a backslash or a control character in its name, which is not carried."
        ))),
        false => Ok(()),
    }
}

pub(super) fn within_limit(bytes: u64) -> Result<()> {
    match bytes > TOTAL_LIMIT {
        true => Err(in_the_way(format!(
            "The files are together larger than {} MB, the most a move sends.",
            TOTAL_LIMIT / 1024 / 1024
        ))),
        false => Ok(()),
    }
}

fn in_the_way(why: String) -> CommandError {
    CommandError::new("move_not_whole", why)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Made {
        dir: tempfile::TempDir,
        root: PathBuf,
        talk: PathBuf,
        head: String,
    }

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@t.invalid"])
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }

    /// A repository with a commit the other side has and one it lacks, a changed, a new, a removed,
    /// a linked and an ignored file, and a conversation with a folder beside it.
    fn made() -> Made {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        for (name, text) in [
            ("a.txt", "one\n"),
            ("b.txt", "b\n"),
            (".gitignore", ".env\n"),
        ] {
            std::fs::write(root.join(name), text).unwrap();
        }
        git(&root, &["add", "."]);
        git(&root, &["commit", "-qm", "first"]);
        let head = git(&root, &["rev-parse", "HEAD"]);
        std::fs::write(root.join("c.txt"), "c\n").unwrap();
        git(&root, &["add", "."]);
        git(&root, &["commit", "-qm", "second"]);
        std::fs::write(root.join("a.txt"), "two\n").unwrap();
        std::fs::create_dir(root.join("dir")).unwrap();
        std::fs::write(root.join("dir/new \u{e9}.sh"), "#!/bin/sh\n").unwrap();
        let runs = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(root.join("dir/new \u{e9}.sh"), runs).unwrap();
        std::os::unix::fs::symlink("a.txt", root.join("link")).unwrap();
        std::fs::write(root.join(".env"), "ignored\n").unwrap();
        std::fs::remove_file(root.join("b.txt")).unwrap();
        let folder = dir.path().join("projects/x");
        std::fs::create_dir_all(folder.join("id/subagents")).unwrap();
        std::fs::write(folder.join("id.jsonl"), "{\"type\":\"user\"}\n").unwrap();
        std::fs::write(folder.join("id/subagents/one.jsonl"), "{}\n").unwrap();
        Made {
            talk: folder.join("id.jsonl"),
            dir,
            root,
            head,
        }
    }

    fn packed(made: &Made, between: impl FnMut()) -> Result<Packed> {
        let git = GitService::new();
        let work = Work::read(&git, &made.root).unwrap();
        let talk = Talk::read(&made.talk).unwrap().shown();
        pack_with(
            &Source {
                git: &git,
                root: &made.root,
                conversation: &made.talk,
                known: std::slice::from_ref(&made.head),
                work_sha256: &work.sha256(),
                talk: &talk,
            },
            &made.dir.path().join("packs"),
            between,
        )
    }

    fn unpacked(made: &Made, packed: &Packed) -> PathBuf {
        let out = made.dir.path().join("out");
        std::fs::create_dir_all(out.join("work")).unwrap();
        for (file, into) in [
            (&packed.file, &out),
            (&out.join("work.tar"), &out.join("work")),
        ] {
            let done = Command::new("tar")
                .arg("-xmof")
                .arg(file)
                .arg("-C")
                .arg(into)
                .output();
            let done = done.unwrap();
            assert!(done.status.success(), "{done:?}");
        }
        out
    }

    #[test]
    fn a_pack_holds_uncommitted_and_new_files_and_names_the_ignored_ones() {
        let made = made();
        let git_here = GitService::new();
        let work = Work::read(&git_here, &made.root).unwrap();
        assert_eq!(work.carried.ignored, [".env"]);
        assert_eq!(work.carried.removed, ["b.txt"]);
        assert_eq!(work.rows(&work.carried.changed)[0].name, "a.txt");

        let packed = packed(&made, || {}).unwrap();
        let out = unpacked(&made, &packed);
        let read = |name: &str| std::fs::read_to_string(out.join(name)).unwrap();
        assert_eq!(read("work/a.txt"), "two\n");
        assert_eq!(read("work/dir/new \u{e9}.sh"), "#!/bin/sh\n");
        assert_eq!(
            std::fs::read_link(out.join("work/link")).unwrap(),
            Path::new("a.txt")
        );
        assert!(!out.join("work/.env").exists(), "an ignored file was sent");
        assert!(
            !out.join("work/c.txt").exists(),
            "a committed file was sent twice"
        );
        assert_eq!(read("work.removed"), "./b.txt\n");
        assert_eq!(read("work.runs"), "./dir/new \u{e9}.sh\n");
        assert_eq!(read("talk/id.jsonl"), "{\"type\":\"user\"}\n");
        assert_eq!(read("talk/id/subagents/one.jsonl"), "{}\n");
        // The commit the other side lacks, and only that one.
        let clone = made.dir.path().join("clone");
        git(made.dir.path(), &["init", "-q", "clone"]);
        git(
            &clone,
            &["fetch", "-q", made.root.to_str().unwrap(), &made.head],
        );
        let bundle = out.join("commits.bundle");
        git(&clone, &["bundle", "unbundle", bundle.to_str().unwrap()]);
        git(&clone, &["cat-file", "-e", &work.carried.head]);

        let staged = packed.file.parent().unwrap().to_path_buf();
        drop(packed);
        assert!(!staged.exists(), "the packed conversation was left behind");

        // A link beside the conversation would take along files that are no part of it.
        let beside = made.talk.with_extension("");
        for link in [beside.join("elsewhere"), beside.clone()] {
            if link == beside {
                std::fs::remove_dir_all(&beside).unwrap();
            }
            std::os::unix::fs::symlink(&made.root, &link).unwrap();
            assert!(Talk::read(&made.talk)
                .unwrap_err()
                .message
                .contains("is a link"));
        }
    }

    #[test]
    fn a_file_that_changes_while_packing_is_never_sent_half() {
        let made = made();
        let file = made.root.join("a.txt");
        // Something that goes on writing: neither look finds what the copy holds.
        let mut n = 0;
        let refused = packed(&made, || {
            n += 1;
            std::fs::write(&file, format!("{n} again\n")).unwrap();
        });
        assert_eq!(
            (refused.err().unwrap().code.as_str(), n),
            ("move_changing", 2)
        );
        std::fs::write(&file, "two\n").unwrap();
        // One that wrote once and stopped is not what the sheet showed.
        let mut n = 0;
        let refused = packed(&made, || {
            n += 1;
            if n == 1 {
                std::fs::write(&file, "once\n").unwrap();
            }
        });
        assert_eq!(refused.err().unwrap().code, "sheet_changed");
        // Nor is a conversation somebody spoke in, and what Claude Code adds as it stops is no word.
        for (line, code) in [
            ("{\"type\":\"last-prompt\"}\n", None),
            ("{\"type\":\"user\"}\n", Some("sheet_changed")),
        ] {
            let mut n = 0;
            let answer = packed(&made, || {
                n += 1;
                if n == 1 {
                    let mut talk = std::fs::File::options()
                        .append(true)
                        .open(&made.talk)
                        .unwrap();
                    talk.write_all(line.as_bytes()).unwrap();
                }
            });
            assert_eq!(answer.err().map(|e| e.code).as_deref(), code);
        }
        let left = std::fs::read_dir(made.dir.path().join("packs"))
            .unwrap()
            .count();
        assert_eq!(left, 0, "a pack that was given up was left behind");
    }
}
