//! The one place in this crate that reads the disk: whether a word names a local branch of
//! the repository git would use in a directory, and names no path there (spec 054, D4,
//! FR-028 to FR-031).
//!
//! `git checkout <name>` switches to `<name>` when it resolves as a revision, and otherwise
//! reads it as a path and restores that path from the index, which loses its uncommitted
//! change (research R13). The line cannot say which, so the classifier asks unless this
//! lookup confirms a branch and no path of the same name.
//!
//! **It reads git's files rather than running git.** Running `git` against a repository
//! can run that repository's `core.fsmonitor` and clean filters (graphs review round 1,
//! P1), so nothing here starts a process or writes anything; it reads the files the way
//! git's files backend does (research R14). Every disk call goes through one of five
//! helpers, [`physical`], [`is_local`], [`parent_without_links`], [`lstat_here`] and
//! [`open_regular`], each counting itself on a counter that belongs to one call, so a test
//! can see that a caller with no name read nothing at all (round 2 P3 10, round 3 P3 8).
//! The last two reach what they read through the third, which follows no link on the way.
//!
//! **The answer is not a guarantee.** The reads are made one after another and the line
//! runs later still, so a change to the repository in between can make the answer wrong
//! (FR-031). Anything the lookup does not expect, cannot read, or reads past a bound is
//! [`Lookup::NotConfirmed`], and the reading asks.

use std::ffi::{CStr, CString, OsStr};
use std::io::{self, Read};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::ffi::OsStrExt;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// What the lookup found for one name in one directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Lookup {
    /// No name was asked about, so nothing was read.
    NotAsked,
    /// `refs/heads/<name>` holds a commit id and no path `<name>` exists in the directory.
    Branch(String),
    /// Everything else. Not a branch, a branch that is also a path, and a lookup that could
    /// not finish are one answer, because the reading does the same with each: it asks.
    NotConfirmed,
}

/// How long the caller waits for the worker. A read on a network filesystem can block
/// with no bound a byte count gives, and the `MNT_LOCAL` check cannot bound the calls
/// that reach one before it answers (`canonicalize`, `statfs` itself); a gate that waits
/// without limit is worse than one that asks. 100 ms until T018 has measured the slowest
/// lookup, the 4 MiB `packed-refs` scan; above 10 ms there, this is revisited (FR-030).
const LOOKUP_DEADLINE: Duration = Duration::from_millis(100);

/// `.git` and `commondir` each hold a path and its prefix. git allows a `.git` of 1 MiB
/// (`setup.c:958`), and one longer than this asks rather than being read.
const PATH_FILE_LIMIT: u64 = 4 * 1024;

/// A loose ref as git writes it is 41 or 65 bytes, an id and a newline; this is room for
/// that and nothing a reader would need to page through.
const LOOSE_REF_LIMIT: u64 = 256;

/// The largest `packed-refs` on this machine on 2026-11-16 was 9,425 bytes (research R14),
/// so this is over four hundred times it; a repository past it gets the answer the line
/// had with no lookup.
const PACKED_REFS_LIMIT: u64 = 4 * 1024 * 1024;

/// The same file's lines, bounded separately so the scan's cost does not depend on how
/// short the lines are: one line per ref, and 65,536 refs is past any repository the
/// bound above was measured against.
const PACKED_REFS_LINES: usize = 65_536;

/// Whether `name` is a local branch of the repository git would use in `dir`, and no path
/// in `dir` (FR-030). `None` reads nothing. Otherwise the reading runs on a thread of its
/// own and this waits at most [`LOOKUP_DEADLINE`] for it.
pub(crate) fn look(name: Option<&str>, dir: &str) -> Lookup {
    // The worker is dropped, not joined: past the deadline it finishes alone and sends
    // its answer to a receiver nobody holds.
    ask(name, dir, &Arc::default(), read).0
}

/// The worker and the wait. `reader` is [`read`] everywhere but the deadline's test, which
/// is how that test makes a reading slow without a slow filesystem.
fn ask(
    name: Option<&str>,
    dir: &str,
    calls: &Arc<AtomicUsize>,
    reader: fn(&str, &str, &AtomicUsize) -> Lookup,
) -> (Lookup, Option<JoinHandle<()>>) {
    let Some(name) = name else {
        return (Lookup::NotAsked, None);
    };
    let (answer, waiting) = mpsc::channel();
    let (name, dir, calls) = (name.to_owned(), dir.to_owned(), Arc::clone(calls));
    let worker = thread::Builder::new()
        .name("repository-lookup".to_owned())
        .spawn(move || {
            // Fails only once the caller has stopped waiting, and then nobody wants it.
            let _ = answer.send(reader(&name, &dir, &calls));
        });
    let Ok(worker) = worker else {
        return (Lookup::NotConfirmed, None);
    };
    let found = waiting
        .recv_timeout(LOOKUP_DEADLINE)
        .unwrap_or(Lookup::NotConfirmed);
    (found, Some(worker))
}

/// The reading itself, on the worker.
fn read(name: &str, dir: &str, calls: &AtomicUsize) -> Lookup {
    match confirmed(name, Path::new(dir), calls) {
        Some(()) => Lookup::Branch(name.to_owned()),
        None => Lookup::NotConfirmed,
    }
}

/// FR-030's five steps in order, `None` at the first that fails, finds something it does
/// not expect, or reaches a bound.
fn confirmed(name: &str, dir: &Path, calls: &AtomicUsize) -> Option<()> {
    // FR-029 (2) is the caller's to hold. This only keeps every path below inside
    // `refs/heads` and `dir` should a caller ever not; a leading `/` is an empty first part.
    if name.contains('\0')
        || name.contains("..")
        || name.split('/').any(|part| part.is_empty() || part == ".")
    {
        return None;
    }

    // 1. git starts from `getcwd`, which reports the directory with every link resolved,
    // while a pane's OSC 7 path is the shell's logical `$PWD` (round 1 P3).
    if !dir.is_absolute() {
        return None;
    }
    let dir = physical(dir, calls)?;
    is_local(&dir, calls).then_some(())?;
    let git_dir = physical(&discover(&dir, calls)?, calls)?;
    is_local(&git_dir, calls).then_some(())?;

    // 2. A linked worktree's branches are in the repository it was made from.
    let common = match open_regular(&git_dir.join("commondir"), PATH_FILE_LIMIT, calls) {
        Ok(bytes) => physical(&git_dir.join(path_file(&bytes)?), calls)?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => git_dir.clone(),
        Err(_) => return None,
    };
    is_local(&common, calls).then_some(())?;
    (is_git_directory(&git_dir, &common, calls) == Some(true)).then_some(())?;

    // 3. Its refs are in a binary format this does not parse, and what sits under
    // `refs/heads` there is not what git reads.
    (lstat_here(&common.join("reftable"), calls) == Kind::Absent).then_some(())?;

    // 4. git's own order (`refs/files-backend.c:501-541`): the loose file, then packed
    // refs when it is absent or a directory. A link is refused whichever way git would
    // take it, as a symbolic ref or followed (R14).
    let loose = common.join("refs/heads").join(name);
    match lstat_here(&loose, calls) {
        Kind::Regular => {
            let bytes = open_regular(&loose, LOOSE_REF_LIMIT, calls).ok()?;
            object_id(bytes.strip_suffix(b"\n")?).then_some(())?;
        }
        Kind::Absent | Kind::Directory => {
            let packed = common.join("packed-refs");
            let packed = open_regular(&packed, PACKED_REFS_LIMIT, calls).ok()?;
            packed_branch(&packed, name)?.then_some(())?;
        }
        Kind::Other => return None,
    }

    // 5. A path of the same name in the directory git runs in. Opening the one name,
    // rather than listing the directory, finds `MAIN` for `main` on a case-insensitive
    // volume, as git's own pathspec matching does there.
    (lstat_here(&dir.join(name), calls) == Kind::Absent).then_some(())
}

/// Step 1's walk, in git's order at each level (`setup.c:1590-1599`): its `.git`, then
/// whether the directory is itself a git directory. The answer is the git directory a
/// `.git` names, not yet checked. A bare repository or the inside of a `.git` is `None`,
/// because git refuses a checkout with no work tree there and the walk does not read past
/// one; so is anything it does not expect, and reaching `/` with nothing found.
fn discover(dir: &Path, calls: &AtomicUsize) -> Option<PathBuf> {
    for level in dir.ancestors() {
        let dot_git = level.join(".git");
        match lstat_here(&dot_git, calls) {
            Kind::Directory => return Some(dot_git),
            Kind::Regular => {
                let bytes = open_regular(&dot_git, PATH_FILE_LIMIT, calls).ok()?;
                // Relative for a submodule and absolute for a linked worktree (R14), and
                // `join` keeps an absolute one whole.
                return Some(level.join(path_file(bytes.strip_prefix(b"gitdir: ")?)?));
            }
            Kind::Other => return None,
            Kind::Absent => {}
        }
        if is_git_directory(level, level, calls) != Some(false) {
            return None;
        }
    }
    None
}

/// git's `is_git_directory` (`setup.c:416`): `HEAD` in the git directory, `objects` and
/// `refs` in its common directory, which for a linked worktree is another directory.
/// `Some(false)` only where one of the three is absent, which git's own test cannot pass
/// either; anything else this does not expect, a link among them included, is `None`.
fn is_git_directory(git_dir: &Path, common: &Path, calls: &AtomicUsize) -> Option<bool> {
    let found = [
        (lstat_here(&git_dir.join("HEAD"), calls), Kind::Regular),
        (lstat_here(&common.join("objects"), calls), Kind::Directory),
        (lstat_here(&common.join("refs"), calls), Kind::Directory),
    ];
    if found.iter().all(|(kind, wanted)| kind == wanted) {
        Some(true)
    } else if found.iter().any(|(kind, _)| *kind == Kind::Absent) {
        Some(false)
    } else {
        None
    }
}

/// git's grammar for `.git` and `commondir` (`read_gitfile_gently`, `setup.c:956-1003`;
/// `get_common_dir_noenv`, `:324-335`): the whole remainder is the path once trailing
/// carriage returns and line feeds are gone. One left inside it, or a NUL, which ends
/// git's C string early, would let the file be read two ways, so it is refused rather
/// than read either (round 1 finding 10).
fn path_file(mut bytes: &[u8]) -> Option<&Path> {
    while let [rest @ .., b'\r' | b'\n'] = bytes {
        bytes = rest;
    }
    let clean = !bytes.is_empty() && !bytes.iter().any(|b| matches!(b, b'\r' | b'\n' | b'\0'));
    clean.then(|| Path::new(OsStr::from_bytes(bytes)))
}

/// 40 or 64 lowercase hexadecimal digits, a SHA-1 or SHA-256 id as git writes one, and
/// not the null id, which git reads without complaint (R9) and is no commit to switch to.
fn object_id(hex: &[u8]) -> bool {
    matches!(hex.len(), 40 | 64)
        && hex.iter().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        && hex.iter().any(|&b| b != b'0')
}

/// Whether `packed-refs` holds the line `<id> refs/heads/<name>`, read to its end. `None`
/// past [`PACKED_REFS_LINES`], or where its last line has no newline, which git refuses
/// as an unterminated line.
fn packed_branch(packed: &[u8], name: &str) -> Option<bool> {
    let body = if packed.is_empty() {
        packed
    } else {
        packed.strip_suffix(b"\n")?
    };
    let wanted = [b" refs/heads/".as_slice(), name.as_bytes()].concat();
    let mut found = false;
    for (number, line) in body.split(|&b| b == b'\n').enumerate() {
        if number == PACKED_REFS_LINES {
            return None;
        }
        found |= line.strip_suffix(wanted.as_slice()).is_some_and(object_id);
    }
    Some(found)
}

/// What `lstat` found at a path, the link itself rather than what it points to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Absent,
    Regular,
    Directory,
    /// A link, a FIFO, a socket, a device, or an error other than absence.
    Other,
}

/// `canonicalize`, counted.
fn physical(path: &Path, calls: &AtomicUsize) -> Option<PathBuf> {
    calls.fetch_add(1, Ordering::Relaxed);
    std::fs::canonicalize(path).ok()
}

/// Whether `statfs` says the filesystem holding `path` is local, `MNT_LOCAL`, counted.
#[cfg(target_os = "macos")]
fn is_local(path: &Path, calls: &AtomicUsize) -> bool {
    calls.fetch_add(1, Ordering::Relaxed);
    let Ok(path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    let mut answer = std::mem::MaybeUninit::<libc::statfs>::uninit();
    // SAFETY: `path` is NUL-terminated and outlives the call, and `answer` has room for
    // the struct `statfs` fills.
    if unsafe { libc::statfs(path.as_ptr(), answer.as_mut_ptr()) } != 0 {
        return false;
    }
    // SAFETY: `statfs` returned 0, so it filled `answer`.
    let answer = unsafe { answer.assume_init() };
    answer.f_flags & libc::MNT_LOCAL as u32 != 0
}

/// `MNT_LOCAL` is macOS's, and it is the only answer to "is this filesystem local" the
/// lookup reads; elsewhere every lookup is not confirmed rather than guessed. Counted all
/// the same, so the count means the same thing on every platform.
#[cfg(not(target_os = "macos"))]
fn is_local(_path: &Path, calls: &AtomicUsize) -> bool {
    calls.fetch_add(1, Ordering::Relaxed);
    false
}

/// The directory holding `path`'s last component, reached from `/` one component at a time,
/// each opened relative to the descriptor of the one before with `O_NOFOLLOW`, and that last
/// component. A link anywhere on the way is refused rather than followed (code review round
/// 1 finding 7); `physical`, which resolves the gitdir and commondir FR-030 supports, is the
/// one place a link is followed on purpose, and every path read here is under its answer.
///
/// What this does not close: each read walks again at its own moment, so the steps see the
/// repository at different instants, as FR-031 says of the whole lookup; and a directory
/// moved after the walk opened it is still read through the descriptor, which names the
/// directory rather than the path. Every directory from `/` must be readable, not only
/// searchable, for `O_RDONLY | O_DIRECTORY`; where one is not, the lookup is not confirmed.
/// Counted.
fn parent_without_links(path: &Path, calls: &AtomicUsize) -> io::Result<(OwnedFd, CString)> {
    calls.fetch_add(1, Ordering::Relaxed);
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::RootDir => {}
            Component::Normal(part) => parts.push(CString::new(part.as_bytes())?),
            _ => return Err(io::Error::other("not a physical path")),
        }
    }
    let leaf = match parts.pop() {
        Some(leaf) if path.has_root() => leaf,
        _ => return Err(io::Error::other("not a physical path")),
    };
    let open = |at: libc::c_int, name: &CStr| {
        let flags = libc::O_RDONLY
            | libc::O_DIRECTORY
            | libc::O_NOFOLLOW
            | libc::O_NONBLOCK
            | libc::O_CLOEXEC;
        // SAFETY: `name` is NUL-terminated and outlives the call.
        let fd = unsafe { libc::openat(at, name.as_ptr(), flags) };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: `openat` returned a descriptor that nothing else owns.
        Ok(unsafe { OwnedFd::from_raw_fd(fd) })
    };
    let mut dir = open(libc::AT_FDCWD, c"/")?;
    for part in &parts {
        dir = open(dir.as_raw_fd(), part)?;
    }
    Ok((dir, leaf))
}

/// `lstat`, through [`parent_without_links`], counted.
fn lstat_here(path: &Path, calls: &AtomicUsize) -> Kind {
    calls.fetch_add(1, Ordering::Relaxed);
    let found = parent_without_links(path, calls).and_then(|(dir, leaf)| {
        let mut status = std::mem::MaybeUninit::<libc::stat>::uninit();
        // SAFETY: `dir` is open, `leaf` is NUL-terminated, and `status` has room for the
        // struct `fstatat` fills.
        let failed = unsafe {
            libc::fstatat(
                dir.as_raw_fd(),
                leaf.as_ptr(),
                status.as_mut_ptr(),
                libc::AT_SYMLINK_NOFOLLOW,
            )
        };
        if failed != 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: `fstatat` returned 0, so it filled `status`.
        Ok(unsafe { status.assume_init() }.st_mode & libc::S_IFMT)
    });
    match found {
        Ok(libc::S_IFREG) => Kind::Regular,
        Ok(libc::S_IFDIR) => Kind::Directory,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Kind::Absent,
        _ => Kind::Other,
    }
}

/// Opens `path` through [`parent_without_links`], without following a link or waiting on a
/// FIFO, refuses it unless the open handle is a regular file, and reads at most `limit`
/// bytes, a longer file being an error rather than a short read. As `read_inside_after` in
/// tervin-app does, for the same reason: a FIFO or a link put in place after an `lstat` is
/// refused rather than waited on or followed (round 1 P3). Counted.
fn open_regular(path: &Path, limit: u64, calls: &AtomicUsize) -> io::Result<Vec<u8>> {
    calls.fetch_add(1, Ordering::Relaxed);
    let (dir, leaf) = parent_without_links(path, calls)?;
    let flags = libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC;
    // SAFETY: `dir` is open and `leaf` is NUL-terminated and outlives the call.
    let fd = unsafe { libc::openat(dir.as_raw_fd(), leaf.as_ptr(), flags) };
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `openat` returned a descriptor that nothing else owns.
    let file = std::fs::File::from(unsafe { OwnedFd::from_raw_fd(fd) });
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("not a regular file"));
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(io::Error::other("longer than its bound"));
    }
    Ok(bytes)
}

#[cfg(test)]
pub(crate) fn look_counted(name: Option<&str>, dir: &str) -> (Lookup, usize) {
    let calls = Arc::default();
    let (answer, worker) = ask(name, dir, &calls, read);
    // Joined before the count is read, so a late increment is in it and cannot land in
    // another test's (round 3 P3 8).
    if let Some(worker) = worker {
        let _ = worker.join();
    }
    (answer, calls.load(Ordering::Relaxed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use std::process::{Command, Output};
    use std::time::Instant;

    /// The git the repositories are built with. Its version decides what it writes, and
    /// research R13 and R14 were observed with this one, 2.54.0.
    const GIT: &str = "/usr/bin/git";

    /// A directory of the test's own under the system's temporary directory, removed when
    /// the test ends.
    struct Scratch(PathBuf);

    impl Scratch {
        /// `None`, having said why, where the repositories cannot be built or the lookup
        /// cannot answer: without git, or off macOS, where `is_local` cannot say a
        /// filesystem is local and every lookup is not confirmed.
        fn with_git(label: &str) -> Option<Self> {
            if !cfg!(target_os = "macos") {
                eprintln!("skipped: MNT_LOCAL is macOS's, and elsewhere no lookup confirms");
                return None;
            }
            match Command::new(GIT).arg("--version").output() {
                Ok(out) if out.status.success() => {}
                _ => {
                    eprintln!("skipped: {GIT} did not run, so no repository could be built");
                    return None;
                }
            }
            let path = std::env::temp_dir()
                .join(format!("tervin-repository-{label}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("make the scratch directory");
            Some(Self(path))
        }

        fn path(&self, relative: &str) -> PathBuf {
            self.0.join(relative)
        }

        /// A repository in the files format, on `main`, with one commit holding `README.md`.
        fn repo(&self, relative: &str) -> PathBuf {
            self.repo_with(relative, "--ref-format=files")
        }

        fn repo_with(&self, relative: &str, ref_format: &str) -> PathBuf {
            // A git older than 2.45 has no `--ref-format` (the CI runner's /usr/bin/git), and
            // files is the only format it writes, so the flag is dropped rather than asked for.
            let mut args = vec!["init", "-q", "-b", "main", ref_format, relative];
            if ref_format == "--ref-format=files" && !knows_ref_format() {
                args.retain(|a| *a != ref_format);
            }
            git(&self.0, &args);
            let repo = self.path(relative);
            fs::write(repo.join("README.md"), "readme\n").expect("write README.md");
            git(&repo, &["add", "README.md"]);
            git(&repo, &["commit", "-q", "-m", "one"]);
            repo
        }
    }

    /// Whether this git's `init` takes `--ref-format`, read from its own usage text.
    fn knows_ref_format() -> bool {
        Command::new(GIT)
            .args(["init", "-h"])
            .output()
            .map(|o| {
                String::from_utf8_lossy(&o.stdout).contains("--ref-format")
                    || String::from_utf8_lossy(&o.stderr).contains("--ref-format")
            })
            .unwrap_or(false)
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// git with nobody's configuration but the repository's own, and no inherited variable
    /// that would point it at another repository.
    fn git_output(dir: &Path, args: &[&str]) -> Output {
        Command::new(GIT)
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_AUTHOR_NAME", "Tervin")
            .env("GIT_AUTHOR_EMAIL", "tervin@example.invalid")
            .env("GIT_COMMITTER_NAME", "Tervin")
            .env("GIT_COMMITTER_EMAIL", "tervin@example.invalid")
            .env_remove("GIT_DIR")
            .env_remove("GIT_WORK_TREE")
            .env_remove("GIT_COMMON_DIR")
            .env_remove("GIT_INDEX_FILE")
            .output()
            .expect("run git")
    }

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = git_output(dir, args);
        assert!(
            out.status.success(),
            "git {args:?} in {}: {}",
            dir.display(),
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim_end().to_owned()
    }

    fn text(path: &Path) -> &str {
        path.to_str().expect("a UTF-8 scratch path")
    }

    /// The reading without the wait. Every test but the deadline's asks this, so that an
    /// answer on a loaded machine is the reading's and not 100 ms running out, which is a
    /// different claim with a test of its own.
    fn reading(name: &str, dir: &Path) -> Lookup {
        read(name, text(dir), &AtomicUsize::new(0))
    }

    fn branch(name: &str) -> Lookup {
        Lookup::Branch(name.to_owned())
    }

    fn mkfifo(path: &Path) {
        let made = Command::new("mkfifo")
            .arg(path)
            .status()
            .expect("run mkfifo");
        assert!(made.success(), "mkfifo {}", path.display());
    }

    #[test]
    fn a_local_branch_with_no_path_of_its_name_is_confirmed_loose_or_packed() {
        let Some(scratch) = Scratch::with_git("loose-or-packed") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        assert!(repo.join(".git/refs/heads/topic").is_file());
        assert_eq!(reading("topic", &repo), branch("topic"), "a loose ref");

        git(&repo, &["pack-refs", "--all"]);
        assert!(!repo.join(".git/refs/heads/topic").exists());
        assert_eq!(reading("topic", &repo), branch("topic"), "a packed ref");

        git(&repo, &["branch", "feature/x"]);
        assert!(repo.join(".git/refs/heads/feature").is_dir());
        assert_eq!(reading("feature", &repo), Lookup::NotConfirmed);
        assert_eq!(reading("feature/x", &repo), branch("feature/x"));
    }

    #[test]
    fn a_branch_that_is_also_a_path_here_is_not_confirmed() {
        let Some(scratch) = Scratch::with_git("also-a-path") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "docs"]);
        assert_eq!(
            reading("docs", &repo),
            branch("docs"),
            "before the directory"
        );
        fs::create_dir(repo.join("docs")).expect("mkdir docs");
        assert_eq!(reading("docs", &repo), Lookup::NotConfirmed, "a directory");

        git(&repo, &["branch", "notes"]);
        fs::write(repo.join("notes"), "notes\n").expect("write notes");
        assert_eq!(reading("notes", &repo), Lookup::NotConfirmed, "a file");

        fs::write(repo.join("case-probe"), "").expect("write the probe");
        let insensitive = repo.join("CASE-PROBE").symlink_metadata().is_ok();
        println!(
            "the volume holding {} is case-{}",
            repo.display(),
            if insensitive {
                "insensitive"
            } else {
                "sensitive"
            }
        );
        if insensitive {
            assert_eq!(reading("main", &repo), branch("main"), "before MAIN");
            fs::write(repo.join("MAIN"), "main\n").expect("write MAIN");
            assert_eq!(
                reading("main", &repo),
                Lookup::NotConfirmed,
                "git's pathspec matches MAIN for main on this volume"
            );
        }
    }

    #[test]
    fn a_name_only_a_remote_tracking_branch_holds_is_not_confirmed() {
        let Some(scratch) = Scratch::with_git("remote-tracking") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["update-ref", "refs/remotes/origin/feat", "HEAD"]);
        assert!(!repo.join(".git/refs/heads/feat").exists());
        assert_eq!(reading("feat", &repo), Lookup::NotConfirmed);
    }

    #[test]
    fn a_name_the_repository_does_not_hold_is_not_confirmed() {
        let Some(scratch) = Scratch::with_git("not-held") else {
            return;
        };
        let repo = scratch.repo("r");
        assert_eq!(reading("README.md", &repo), Lookup::NotConfirmed);

        // FR-029 (2) is the caller's to hold, so this name never arrives; if it did,
        // `refs/heads/../heads/main` is `main`'s loose ref, and the lookup refuses it
        // before reading anything rather than confirming a name git would not take.
        let calls = AtomicUsize::new(0);
        assert_eq!(
            read("../heads/main", text(&repo), &calls),
            Lookup::NotConfirmed
        );
        assert_eq!(calls.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn a_linked_worktree_and_a_submodule_are_read_through_their_dot_git_files() {
        let Some(scratch) = Scratch::with_git("worktree-submodule") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        let worktree = scratch.path("wt");
        git(
            &repo,
            &["worktree", "add", "-q", text(&worktree), "-b", "wtb"],
        );
        let dot_git = fs::read_to_string(worktree.join(".git")).expect("read the worktree's .git");
        let named = dot_git
            .trim_end()
            .strip_prefix("gitdir: /")
            .expect("an absolute gitdir");
        assert!(Path::new("/").join(named).join("commondir").is_file());
        assert_eq!(
            reading("topic", &worktree),
            branch("topic"),
            "from the worktree"
        );

        let library = scratch.repo("library");
        git(
            &repo,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                "-q",
                text(&library),
                "sub",
            ],
        );
        let sub = repo.join("sub");
        let dot_git = fs::read_to_string(sub.join(".git")).expect("read the submodule's .git");
        assert!(
            dot_git.starts_with("gitdir: ../"),
            "a relative gitdir: {dot_git:?}"
        );
        assert!(!repo.join(".git/modules/sub/commondir").exists());
        git(&sub, &["branch", "sub-own"]);
        assert_eq!(
            reading("sub-own", &sub),
            branch("sub-own"),
            "inside the submodule"
        );
        assert_eq!(
            reading("sub-own", &repo),
            Lookup::NotConfirmed,
            "the superproject's"
        );
        assert_eq!(
            reading("topic", &sub),
            Lookup::NotConfirmed,
            "the submodule's own refs"
        );
    }

    #[test]
    fn a_directory_in_no_repository_is_not_confirmed() {
        let Some(scratch) = Scratch::with_git("no-repository") else {
            return;
        };
        let lonely = scratch.path("lonely");
        fs::create_dir(&lonely).expect("mkdir lonely");
        assert!(
            !git_output(&lonely, &["rev-parse", "--git-dir"])
                .status
                .success(),
            "git finds a repository above {}, so this test cannot say what it claims",
            lonely.display()
        );
        assert_eq!(reading("main", &lonely), Lookup::NotConfirmed);

        // Refused before the first read, where a relative path would have been resolved
        // against whatever this process's directory happens to be.
        let calls = AtomicUsize::new(0);
        assert_eq!(read("main", "relative/dir", &calls), Lookup::NotConfirmed);
        assert_eq!(calls.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn a_reftable_repository_is_not_read() {
        let Some(scratch) = Scratch::with_git("reftable") else {
            return;
        };
        if !knows_ref_format() {
            eprintln!(
                "skipped: {GIT} predates --ref-format, so it cannot write a reftable repository"
            );
            return;
        }
        let repo = scratch.repo_with("rt", "--ref-format=reftable");
        git(&repo, &["branch", "b1"]);
        assert!(repo.join(".git/reftable").is_dir());
        assert_eq!(reading("b1", &repo), Lookup::NotConfirmed);

        // A loose ref where the files backend would look is not what git reads here.
        let oid = git(&repo, &["rev-parse", "HEAD"]);
        let heads = repo.join(".git/refs/heads");
        fs::remove_file(&heads).expect("remove the reftable stub");
        fs::create_dir(&heads).expect("mkdir refs/heads");
        fs::write(heads.join("b1"), format!("{oid}\n")).expect("write a stale loose ref");
        assert_eq!(
            reading("b1", &repo),
            Lookup::NotConfirmed,
            "a stale loose ref"
        );
    }

    #[test]
    fn a_symbolic_malformed_or_oversized_ref_or_dot_git_file_is_not_read() {
        let Some(scratch) = Scratch::with_git("malformed") else {
            return;
        };
        let repo = scratch.repo("r");
        let heads = repo.join(".git/refs/heads");
        let oid = git(&repo, &["rev-parse", "HEAD"]);
        assert_eq!(
            reading("main", &repo),
            branch("main"),
            "the ordinary loose ref"
        );

        git(
            &repo,
            &["symbolic-ref", "refs/heads/alias", "refs/heads/main"],
        );
        assert_eq!(
            reading("alias", &repo),
            Lookup::NotConfirmed,
            "a symbolic ref"
        );

        // R14: git reads the first link as a symbolic ref and follows the second.
        symlink("refs/heads/main", heads.join("linked-ref")).expect("link to a ref name");
        fs::write(scratch.path("id"), format!("{oid}\n")).expect("write an id file");
        symlink(scratch.path("id"), heads.join("linked-file")).expect("link to an id file");
        for name in ["linked-ref", "linked-file"] {
            let verify = format!("refs/heads/{name}");
            let git_reads = git_output(&repo, &["rev-parse", "--verify", "-q", &verify]);
            assert!(git_reads.status.success(), "git reads {name} as a branch");
            assert_eq!(reading(name, &repo), Lookup::NotConfirmed, "{name}");
        }

        let mut oversized = format!("{oid}\n");
        oversized.push_str(&" ".repeat(257 - oversized.len()));
        let contents = [
            ("short", format!("{}\n", &oid[..39])),
            ("null", format!("{}\n", "0".repeat(40))),
            ("oversized", oversized),
        ];
        for (name, content) in contents {
            fs::write(heads.join(name), &content).expect("write a loose ref");
            assert_eq!(
                reading(name, &repo),
                Lookup::NotConfirmed,
                "{name}: {content:?}"
            );
        }
        assert_eq!(
            fs::metadata(heads.join("oversized")).expect("stat").len(),
            257
        );

        let target = scratch.repo("target");
        git(&target, &["branch", "topic"]);
        let pointer = scratch.path("pointer");
        fs::create_dir(&pointer).expect("mkdir pointer");
        let gitdir = target.join(".git");
        let gitdir = gitdir.display();
        fs::write(pointer.join(".git"), format!("gitdir: {gitdir}\n")).expect("write .git");
        assert_eq!(
            reading("topic", &pointer),
            branch("topic"),
            "an ordinary .git file"
        );
        let padded = format!("gitdir: {gitdir}{}", "\n".repeat(4 * 1024));
        fs::write(pointer.join(".git"), padded).expect("write a long .git");
        assert!(
            git_output(&pointer, &["rev-parse", "--git-dir"])
                .status
                .success(),
            "git reads a .git file up to 1 MiB"
        );
        assert_eq!(
            reading("topic", &pointer),
            Lookup::NotConfirmed,
            "a .git over 4 KiB"
        );
        fs::write(pointer.join(".git"), format!("{gitdir}\n")).expect("write a bare path");
        assert_eq!(
            reading("topic", &pointer),
            Lookup::NotConfirmed,
            "no `gitdir: `"
        );

        let packed = target.join(".git/packed-refs");
        let ends_with_topic = |filler: &str| format!("{filler}{oid} refs/heads/topic\n");
        git(&target, &["pack-refs", "--all"]);
        assert_eq!(reading("topic", &target), branch("topic"), "packed");

        let mut filler = String::new();
        let mut tag = 0;
        while filler.len() <= 4 * 1024 * 1024 {
            filler.push_str(&format!("{oid} refs/tags/{tag:0>120}\n"));
            tag += 1;
        }
        assert!(
            tag < 65_536,
            "the byte bound and not the line bound decides"
        );
        fs::write(&packed, ends_with_topic(&filler)).expect("write a long packed-refs");
        assert!(
            git_output(
                &target,
                &["rev-parse", "--verify", "-q", "refs/heads/topic"]
            )
            .status
            .success(),
            "git reads topic from the long packed-refs"
        );
        assert_eq!(
            reading("topic", &target),
            Lookup::NotConfirmed,
            "over 4 MiB"
        );

        let lines = |count: usize| {
            (0..count)
                .map(|tag| format!("{oid} refs/tags/t{tag}\n"))
                .collect::<String>()
        };
        fs::write(&packed, ends_with_topic(&lines(65_535))).expect("write 65,536 lines");
        assert_eq!(reading("topic", &target), branch("topic"), "65,536 lines");
        let one_more = ends_with_topic(&lines(65_536));
        assert!(
            one_more.len() < 4 * 1024 * 1024,
            "the line bound and not the byte bound"
        );
        fs::write(&packed, one_more).expect("write 65,537 lines");
        assert_eq!(
            reading("topic", &target),
            Lookup::NotConfirmed,
            "65,537 lines"
        );

        fs::write(&packed, format!("{oid} refs/heads/topic")).expect("write no newline");
        assert_eq!(
            reading("topic", &target),
            Lookup::NotConfirmed,
            "EOF inside a line"
        );
    }

    #[test]
    fn the_path_files_are_read_whole_as_git_reads_them() {
        let Some(scratch) = Scratch::with_git("path-files") else {
            return;
        };
        let target = scratch.repo("target");
        git(&target, &["branch", "topic"]);
        let gitdir = target.join(".git");
        let physical_gitdir = fs::canonicalize(&gitdir).expect("canonicalize the gitdir");

        for (label, ending) in [("crlf", "\r\n"), ("blank-line", "\n\n")] {
            let dir = scratch.path(label);
            fs::create_dir(&dir).expect("mkdir");
            let content = format!("gitdir: {}{ending}", gitdir.display());
            fs::write(dir.join(".git"), content).expect("write .git");
            let git_reads = git(&dir, &["rev-parse", "--git-dir"]);
            assert_eq!(
                fs::canonicalize(git_reads).expect("canonicalize git's answer"),
                physical_gitdir,
                "git reads {label}'s .git as the path"
            );
            assert_eq!(reading("topic", &dir), branch("topic"), "{label}");
        }

        let suffixed = scratch.path("suffixed");
        fs::create_dir(&suffixed).expect("mkdir suffixed");
        let content = format!("gitdir: {}\nsuffix", gitdir.display());
        fs::write(suffixed.join(".git"), content).expect("write .git");
        assert_eq!(
            reading("topic", &suffixed),
            Lookup::NotConfirmed,
            "a path then a line"
        );

        let worktree = scratch.path("wt");
        git(
            &target,
            &["worktree", "add", "-q", text(&worktree), "-b", "w1"],
        );
        assert_eq!(
            reading("topic", &worktree),
            branch("topic"),
            "the worktree as made"
        );
        let commondir = gitdir.join("worktrees/wt/commondir");
        assert_eq!(
            fs::read_to_string(&commondir).expect("read commondir"),
            "../..\n"
        );
        let broken: [(&str, &[u8]); 3] = [
            ("a line ending inside", b"../..\nx"),
            ("a NUL", b"../..\0"),
            ("nothing", b""),
        ];
        for (label, content) in broken {
            fs::write(&commondir, content).expect("write commondir");
            assert_eq!(reading("topic", &worktree), Lookup::NotConfirmed, "{label}");
        }
    }

    #[test]
    fn a_link_anywhere_on_the_way_to_a_ref_or_a_path_is_not_followed() {
        // Code review round 1 finding 7: only the last component was refused as a link, so
        // `refs/heads/feature -> outside` let `feature/topic` be read from outside the
        // repository and the checkout confirmed Low.
        use crate::classify::{classify_in, Execution, GitLocation};
        use tervin_core::RiskLevel;
        let Some(scratch) = Scratch::with_git("intermediate-link") else {
            return;
        };
        let repo = scratch.repo("r");
        let oid = git(&repo, &["rev-parse", "HEAD"]);
        let outside = scratch.path("outside");
        fs::create_dir(&outside).expect("mkdir outside");
        fs::write(outside.join("topic"), format!("{oid}\n")).expect("write outside/topic");
        symlink(&outside, repo.join(".git/refs/heads/feature")).expect("link refs/heads/feature");
        assert!(!repo.join("feature/topic").exists());
        assert_eq!(
            reading("feature/topic", &repo),
            Lookup::NotConfirmed,
            "a link inside refs/heads"
        );
        let here = Execution {
            dir: text(&repo),
            git_location: GitLocation::Observed,
        };
        assert!(classify_in("git checkout feature/topic", &here).level >= RiskLevel::High);

        // The same for the work tree's side: `work` is a link to a directory with no `topic`.
        git(&repo, &["branch", "work/topic"]);
        assert_eq!(
            reading("work/topic", &repo),
            branch("work/topic"),
            "before the link"
        );
        let elsewhere = scratch.path("elsewhere");
        fs::create_dir(&elsewhere).expect("mkdir elsewhere");
        symlink(&elsewhere, repo.join("work")).expect("link work");
        assert_eq!(
            reading("work/topic", &repo),
            Lookup::NotConfirmed,
            "a link in the work tree"
        );
    }

    #[test]
    fn a_bare_repository_or_the_inside_of_a_git_directory_is_not_confirmed() {
        let Some(scratch) = Scratch::with_git("bare") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        git(&repo, &["init", "-q", "--bare", "bare.git"]);
        assert_eq!(reading("topic", &repo), branch("topic"), "the work tree");
        assert_eq!(
            reading("topic", &repo.join("bare.git")),
            Lookup::NotConfirmed,
            "bare"
        );
        assert_eq!(
            reading("topic", &repo.join(".git")),
            Lookup::NotConfirmed,
            ".git"
        );
    }

    #[test]
    fn the_lookup_walks_the_physical_directory() {
        let Some(scratch) = Scratch::with_git("physical") else {
            return;
        };
        let a = scratch.repo("a");
        let b = scratch.repo("b");
        git(&b, &["branch", "only-b"]);
        fs::create_dir(b.join("src")).expect("mkdir src");
        symlink(b.join("src"), a.join("link")).expect("link A/link to B/src");
        let git_reads = git(&a, &["-C", "link", "rev-parse", "--git-dir"]);
        assert_eq!(
            fs::canonicalize(git_reads).expect("canonicalize git's answer"),
            fs::canonicalize(b.join(".git")).expect("canonicalize B's .git"),
            "git run in A/link reads B"
        );
        assert_eq!(reading("only-b", &a.join("link")), branch("only-b"));
    }

    /// The lookup, joined, on a thread of its own, failing the test if it has not answered
    /// in 5 s: far past any lookup here, and short enough that a blocked open fails the
    /// run rather than hanging it.
    fn within_five_seconds(name: &str, dir: &Path) -> Lookup {
        let (name, dir) = (name.to_owned(), text(dir).to_owned());
        let (sent, received) = mpsc::channel();
        thread::spawn(move || {
            let _ = sent.send(look_counted(Some(&name), &dir).0);
        });
        received
            .recv_timeout(Duration::from_secs(5))
            .expect("the lookup answered within 5 s, which a blocked open would not have")
    }

    #[test]
    fn every_file_the_lookup_opens_must_be_a_regular_file_and_is_not_waited_on() {
        let Some(scratch) = Scratch::with_git("fifo") else {
            return;
        };
        let dot_git = scratch.path("dot-git");
        fs::create_dir(&dot_git).expect("mkdir");
        mkfifo(&dot_git.join(".git"));
        assert_eq!(
            within_five_seconds("main", &dot_git),
            Lookup::NotConfirmed,
            ".git"
        );

        let repo = scratch.repo("r");
        let worktree = scratch.path("wt");
        git(
            &repo,
            &["worktree", "add", "-q", text(&worktree), "-b", "w1"],
        );
        let commondir = repo.join(".git/worktrees/wt/commondir");
        fs::remove_file(&commondir).expect("remove commondir");
        mkfifo(&commondir);
        assert_eq!(
            within_five_seconds("main", &worktree),
            Lookup::NotConfirmed,
            "commondir"
        );

        let loose = scratch.repo("loose");
        mkfifo(&loose.join(".git/refs/heads/waiting"));
        assert_eq!(
            within_five_seconds("waiting", &loose),
            Lookup::NotConfirmed,
            "a loose ref"
        );

        let packed = scratch.repo("packed");
        let _ = fs::remove_file(packed.join(".git/packed-refs"));
        mkfifo(&packed.join(".git/packed-refs"));
        assert_eq!(
            within_five_seconds("waiting", &packed),
            Lookup::NotConfirmed,
            "packed-refs"
        );
    }

    /// The deadline's test reader: the reading, half a second late.
    fn half_a_second_late(name: &str, dir: &str, calls: &AtomicUsize) -> Lookup {
        thread::sleep(Duration::from_millis(500));
        read(name, dir, calls)
    }

    #[test]
    fn a_lookup_past_its_deadline_answers_not_confirmed() {
        // This tests the waiting and not a filesystem. A hung network filesystem was not
        // available to test against, so the slow read is a reader that sleeps; what holds
        // the `MNT_LOCAL` check is only `statfs`'s answer for this machine's root volume,
        // read at the end.
        let Some(scratch) = Scratch::with_git("deadline") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        assert_eq!(
            reading("topic", &repo),
            branch("topic"),
            "so the answer below is the wait's"
        );

        let started = Instant::now();
        let (answer, worker) = ask(
            Some("topic"),
            text(&repo),
            &Arc::default(),
            half_a_second_late,
        );
        let waited = started.elapsed();
        assert_eq!(answer, Lookup::NotConfirmed);
        assert!(
            waited >= LOOKUP_DEADLINE,
            "returned after {waited:?}, before the deadline"
        );
        assert!(
            waited < Duration::from_millis(500),
            "waited {waited:?}, as long as the read"
        );
        // `look` drops the worker; this joins it only so the late read finds its directory.
        if let Some(worker) = worker {
            let _ = worker.join();
        }

        assert!(
            is_local(Path::new("/"), &AtomicUsize::new(0)),
            "the root volume is local"
        );
    }

    #[test]
    fn the_lookup_runs_nothing_the_repository_configures() {
        let Some(scratch) = Scratch::with_git("configured") else {
            return;
        };
        let repo = scratch.repo("r");
        fs::write(repo.join("tracked.txt"), "aaaa\n").expect("write tracked.txt");
        fs::write(repo.join(".gitattributes"), "tracked.txt filter=mark\n").expect("write");
        git(&repo, &["add", "tracked.txt", ".gitattributes"]);
        git(&repo, &["commit", "-q", "-m", "two"]);
        git(&repo, &["branch", "topic"]);

        let monitor_ran = scratch.path("fsmonitor-ran");
        let filter_ran = scratch.path("clean-ran");
        let monitor = scratch.path("fsmonitor.sh");
        let filter = scratch.path("clean.sh");
        let script =
            |marker: &Path, tail: &str| format!("#!/bin/sh\ntouch '{}'\n{tail}", marker.display());
        fs::write(&monitor, script(&monitor_ran, "")).expect("write the fsmonitor hook");
        fs::write(&filter, script(&filter_ran, "cat\n")).expect("write the clean filter");
        for executable in [&monitor, &filter] {
            fs::set_permissions(executable, fs::Permissions::from_mode(0o755)).expect("chmod");
        }
        git(&repo, &["config", "core.fsmonitor", text(&monitor)]);
        git(&repo, &["config", "filter.mark.clean", text(&filter)]);
        // The same length, so git has to read the file, through its filter, to compare it.
        fs::write(repo.join("tracked.txt"), "bbbb\n").expect("modify tracked.txt");

        assert_eq!(reading("topic", &repo), branch("topic"));
        assert!(!monitor_ran.exists(), "the lookup ran core.fsmonitor");
        assert!(!filter_ran.exists(), "the lookup ran the clean filter");

        git(&repo, &["status", "--porcelain"]);
        assert!(
            monitor_ran.exists(),
            "git status runs the hook, so it was there to run"
        );
        assert!(
            filter_ran.exists(),
            "git status runs the filter, so it was there to run"
        );
    }

    /// Everything before the first `cfg(test)` attribute, which is `look_counted` and then
    /// these tests: the code that ships.
    fn shipped() -> &'static str {
        let source = include_str!("repository.rs");
        let shipped = source
            .split("#[cfg(test)]")
            .next()
            .expect("split always yields a first part");
        for function in [
            "fn look(",
            "fn physical(",
            "fn is_local(",
            "fn parent_without_links(",
            "fn lstat_here(",
            "fn open_regular(",
        ] {
            assert!(
                shipped.contains(function),
                "`{function}` is not before the first cfg(test), so the split misses it"
            );
        }
        shipped
    }

    #[test]
    fn the_lookup_starts_no_process_and_writes_nothing() {
        let forbidden = [
            "std::process",
            "Command",
            ".write(",
            ".append(",
            ".create(",
            ".truncate(",
            "File::create",
            "fs::write",
            "create_dir",
            "remove_",
            "rename",
            "set_permissions",
            "hard_link",
        ];
        for needle in forbidden {
            assert!(
                !shipped().contains(needle),
                "repository.rs contains `{needle}`; the lookup reads git's files and may \
                 neither start a process nor write (FR-030)"
            );
        }
    }

    #[test]
    fn the_lookup_reads_the_disk_only_through_its_counted_helpers() {
        // Comments call nothing, and the helpers' own say what they wrap.
        let mut rest = shipped()
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n");
        for helper in [
            "fn physical(",
            "fn is_local(",
            "fn parent_without_links(",
            "fn lstat_here(",
            "fn open_regular(",
        ] {
            let mut found = 0;
            while let Some(start) = rest.find(helper) {
                let open = start + rest[start..].find('{').expect("a body");
                let mut depth = 0;
                let mut end = open;
                for (offset, character) in rest[open..].char_indices() {
                    match character {
                        '{' => depth += 1,
                        '}' => depth -= 1,
                        _ => continue,
                    }
                    if depth == 0 {
                        end = open + offset + 1;
                        break;
                    }
                }
                assert!(
                    rest[open..end].contains("fetch_add(1"),
                    "`{helper}` counts itself"
                );
                rest.replace_range(start..end, "");
                found += 1;
            }
            assert!(found > 0, "`{helper}` is in the shipped source");
        }
        let disk = [
            "fs::",
            "OpenOptions",
            "File",
            "libc::",
            "canonicalize",
            "metadata",
            "read_link",
            "read_dir",
            "exists(",
            ".is_file(",
            ".is_dir(",
            ".is_symlink(",
        ];
        for needle in disk {
            assert!(
                !rest.contains(needle),
                "`{needle}` outside physical, is_local, parent_without_links, lstat_here and \
                 open_regular, where the counter cannot see it"
            );
        }
    }

    #[test]
    fn a_lookup_with_no_name_reads_nothing() {
        let Some(scratch) = Scratch::with_git("no-name") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        assert_eq!(look_counted(None, text(&repo)), (Lookup::NotAsked, 0));
        let (_, calls) = look_counted(Some("topic"), text(&repo));
        assert!(
            calls > 0,
            "the same lookup with a name counted {calls} disk calls"
        );
    }

    /// `rate` once more while `low` says no, up to fifty times in all.
    ///
    /// A lookup past its 100 ms rates the line High, the safe answer, which
    /// `a_lookup_past_its_deadline_answers_not_confirmed` claims on its own. On a loaded
    /// machine any one lookup can run past it (#391), and the claims below are about what
    /// the reading says once it finishes, so a High from the clock is asked again. A
    /// reading that never says Low still fails.
    fn once_read_in_time<T>(rate: impl Fn() -> T, low: impl Fn(&T) -> bool) -> T {
        let mut rated = rate();
        for _ in 1..50 {
            if low(&rated) {
                break;
            }
            rated = rate();
        }
        rated
    }

    #[test]
    fn classify_in_reads_the_directory_it_is_given_and_classify_reads_nothing() {
        use crate::classify::{classify, classify_in, Execution, GitLocation};
        use tervin_core::RiskLevel;
        let Some(scratch) = Scratch::with_git("classify-in") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        let here = Execution {
            dir: text(&repo),
            git_location: GitLocation::Observed,
        };
        let line = "git checkout topic";
        assert_eq!(
            once_read_in_time(|| classify_in(line, &here).level, |l| *l == RiskLevel::Low),
            RiskLevel::Low
        );
        assert!(classify(line, text(&repo)).level >= RiskLevel::High);
        git(&repo, &["branch", "-D", "topic"]);
        assert!(classify_in(line, &here).level >= RiskLevel::High);
    }

    #[test]
    fn without_evidence_of_the_environment_the_repository_is_not_read() {
        // Round 1 finding 9, round 2 P3 10: with no record of the environment the line runs
        // in, `GIT_DIR` may point git at another repository, so nothing is read here. The
        // count is this call's own, so another test's lookup cannot change it.
        use crate::classify::{classify_in_counted, Execution, GitLocation};
        use tervin_core::RiskLevel;
        let Some(scratch) = Scratch::with_git("unknown-location") else {
            return;
        };
        let repo = scratch.repo("r");
        git(&repo, &["branch", "topic"]);
        let line = "git checkout topic";
        let unknown = Execution {
            dir: text(&repo),
            git_location: GitLocation::Unknown,
        };
        let (rated, calls) = classify_in_counted(line, &unknown);
        assert!(rated.level >= RiskLevel::High);
        assert_eq!(calls, 0, "an Unknown location read the disk");
        let observed = Execution {
            git_location: GitLocation::Observed,
            ..unknown
        };
        let (rated, calls) = once_read_in_time(
            || classify_in_counted(line, &observed),
            |(rated, _)| rated.level == RiskLevel::Low,
        );
        assert_eq!(rated.level, RiskLevel::Low);
        assert!(
            calls > 0,
            "the counter counted nothing for an Observed lookup"
        );
    }
}
