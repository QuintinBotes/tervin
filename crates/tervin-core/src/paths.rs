//! Local-first storage locations, and the facts about the user's own directories
//! that more than one crate has to agree on.
//!
//! Everything Tervin persists lives under the user's own config and data
//! directories. There is no cloud path here by design.
//!
//! [`protects`] is here for the reason [`crate::binaries`] is: it was written once, in
//! one crate, for a walk that is not the only walk. See its own note.

use std::path::{Path, PathBuf};

/// Where configuration lives.
///
/// Platform-dependent: `~/Library/Application Support/tervin` on macOS,
/// `~/.config/tervin` on Linux. Never write the path down in documentation or the
/// interface — resolve it, so what a user is told matches what exists.
pub fn config_dir() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("tervin")
}

/// Where the workspace database, block index, and event log live.
pub fn data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("tervin")
}

/// The single local workspace database.
pub fn workspace_db() -> PathBuf {
    data_dir().join("workspace.sqlite3")
}

/// The board's database: Specs, Tasks, Roles, verdicts and gate requests.
///
/// A second file rather than a second set of tables in [`workspace_db`], and
/// `tervin-work`'s `store.rs` opens with the argument. The mechanical half is
/// `PRAGMA user_version`, which is one number per database: two crates migrating one
/// file would each stamp it with their own schema version and each refuse the other's.
/// The product half is the ledger, which lives in the file above under append-only
/// triggers while the board's rows are edited constantly.
pub fn board_db() -> PathBuf {
    data_dir().join("board.sqlite3")
}

/// Generated shell-integration scripts.
pub fn shell_dir() -> PathBuf {
    config_dir().join("shell")
}

/// Where a Thread's own git worktree is checked out.
///
/// Outside the project, deliberately. A worktree created *inside* the checkout is an
/// untracked directory in the user's own `git status`, is walked by the file index
/// and by every `grep -r` they run, and is the sort of thing a clean-up aimed at
/// build output takes with it. Under `data_dir` it is Tervin's to create and remove,
/// and a project looks the same whether or not a Thread is running in it.
///
/// Not under [`runtime_dir`], which is cleared between runs: a worktree holding
/// uncommitted work outlives the Tervin that made it, on purpose.
pub fn worktrees_dir() -> PathBuf {
    data_dir().join("worktrees")
}

/// Sockets and generated per-session files, valid only while Tervin runs.
///
/// Separate from `data_dir` because nothing here should survive a restart, and
/// because it is created with owner-only permissions: a socket in here is a way to
/// answer permission questions on Tervin's behalf, so another user's process must
/// not be able to reach it.
pub fn runtime_dir() -> PathBuf {
    data_dir().join("run")
}

/// The most bytes a Unix socket path may occupy.
///
/// `bind` copies the path into `sockaddr_un::sun_path`, which is `char[104]` on macOS
/// (`<sys/un.h>`, line 79) and `char[108]` on Linux, and the path is NUL-terminated
/// inside it. 103 is therefore the smaller platform's real ceiling. Probed rather than
/// inferred: on this machine a bind at 103 bytes succeeds and one at 104 fails with
/// `AF_UNIX path too long`.
const MAX_SOCKET_PATH: usize = 103;

/// Bytes reserved for a socket's own file name, separator included.
///
/// The hook socket is the long one — `h-<12 chars of thread id>.sock`, 19 bytes, in
/// `agent-runtime/src/claude/hooks.rs` — plus 1 for the `/`. The budget is the longest
/// name rather than the one being created, so a single directory serves every socket
/// this workspace issues; sizing it to a short name like the daemon's would just move
/// the failure to whichever socket was created second.
const SOCKET_NAME_BUDGET: usize = 20;

/// A directory that sockets can actually be bound in.
///
/// [`runtime_dir`] is the right home for them and is usually where this lands. But a
/// Unix socket path is capped near 104 bytes, far below `PATH_MAX`, and
/// `~/Library/Application Support/tervin/run` costs 39 bytes before the home directory
/// is counted. Under a real home that fits; under the throwaway home the E2E harness
/// and several cargo tests set — an `mkdtemp` path is already ~60 bytes — it does not,
/// and `bind` fails at runtime with `AF_UNIX path too long`.
///
/// So: `runtime_dir()` when the longest socket name still fits, and a short private
/// directory under the temp directory when it does not. Sockets are per-run state that
/// nothing should outlive, which is what makes the temp directory an acceptable second
/// choice — but only a second choice, because on Linux it is shared between accounts.
pub fn socket_dir() -> PathBuf {
    socket_dir_for(&data_dir())
}

/// [`socket_dir`] as a function of the data directory, so the length rule can be tested
/// without mutating a process-wide `HOME`.
pub fn socket_dir_for(data_dir: &Path) -> PathBuf {
    let run = data_dir.join("run");
    if run.as_os_str().len() + SOCKET_NAME_BUDGET <= MAX_SOCKET_PATH {
        return run;
    }
    // Named from the data directory, not from the process: two profiles must not share
    // one socket directory, and the same profile must find its own again on the next
    // launch. If even this path is too long — a very long `TMPDIR` — there is nothing
    // better to return, and the caller's `bind` reports it rather than this function
    // guessing.
    std::env::temp_dir().join(format!(
        "tervin-{}",
        short_hash(data_dir.as_os_str().as_encoded_bytes())
    ))
}

/// Create the socket directory for a data directory and hand back the path.
///
/// The 0700 mode is the authentication for everything bound in here, so a directory
/// that cannot be given that mode is an error rather than a warning.
fn ensure_socket_dir_for(data_dir: &Path) -> std::io::Result<PathBuf> {
    let dir = socket_dir_for(data_dir);
    create_private_dir(&dir)?;
    #[cfg(unix)]
    {
        // The temp fallback can live in a directory other accounts can write to, where
        // the name is guessable. `create_private_dir` already rejects a hijacked
        // directory — only the owner may `chmod`, so `set_permissions` fails with
        // EPERM on someone else's — but a symlink planted at the name is chmod'd at its
        // target and would leave the socket somewhere the planter chose.
        if std::fs::symlink_metadata(&dir)?.file_type().is_symlink() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                format!("{} is a symlink, not a directory", dir.display()),
            ));
        }
    }
    Ok(dir)
}

/// A stable, short discriminator for a path.
///
/// FNV-1a rather than `DefaultHasher`, whose output is explicitly not guaranteed stable
/// across Rust releases: a daemon socket has to be found again by a process built later
/// than the one that bound it. This names a directory, it does not defend one — the
/// 0700 mode is what keeps other accounts out.
fn short_hash(bytes: &[u8]) -> String {
    // FNV-1a, 64-bit, with the published offset basis and prime.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// Ensure the directories Tervin writes to exist.
pub fn ensure_dirs() -> std::io::Result<()> {
    std::fs::create_dir_all(config_dir())?;
    std::fs::create_dir_all(data_dir())?;
    std::fs::create_dir_all(shell_dir())?;
    create_private_dir(&runtime_dir())?;
    // Usually the same directory as `runtime_dir`, and a no-op second time. Different
    // only under a home deep enough that a socket path would not fit.
    ensure_socket_dir_for(&data_dir())?;
    Ok(())
}

/// Create a directory only its owner can enter.
///
/// The permissions are the authentication for the hook socket, so they are set
/// explicitly rather than left to the process umask.
pub fn create_private_dir(path: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

/// Write a file only its owner can read.
///
/// For the files that name credentials or invite the user to add them: `agents.toml`
/// says which account an agent runs as, and `mcp.json` carries an `env` block per
/// server, which is where a server's API token ends up. The mode is set explicitly
/// rather than left to the process umask, which on a default macOS or Linux install
/// leaves a new file readable by every other account on the machine.
///
/// The old contents or the new are on disk at every instant, never an empty file: the
/// bytes go to a temporary file beside the target, are synced, and are renamed over
/// it. Truncating in place lost a hand-written `env` block to a crash or a full disk
/// between the truncate and the write, and let a watcher read the file half-written.
pub fn write_private(path: &Path, contents: impl AsRef<[u8]>) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        // A file someone keeps as a link into their dotfiles stays a link: the rename
        // lands on what it points at. A path that does not exist yet is used as given.
        let path = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        // A fresh UUID per write, so two writers in one process never share a name (spec
        // 008, A3 as decided): a file found at it is another writer's, never a leftover.
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(format!(
            ".tmp-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        let temp = path.with_file_name(name);

        // `create_new`, so a file is never opened through a link left at this name, and
        // `mode` on creation, so it is never briefly wider than 0o600. A file already there
        // is an error and is not removed. A write that crashed leaves its temporary file,
        // mode 0600 and never read.
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temp)?;
        let written = file
            .write_all(contents.as_ref())
            .and_then(|()| file.sync_all())
            .and_then(|()| std::fs::rename(&temp, &path));
        if written.is_err() {
            let _ = std::fs::remove_file(&temp);
        }
        written
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, contents)
    }
}

/// Shorten a path for display by replacing the home prefix with `~`.
///
/// Display-only. Never use the result to open anything.
pub fn abbreviate(path: &Path) -> String {
    if let Some(home) = dirs::home_dir() {
        if let Ok(rest) = path.strip_prefix(&home) {
            if rest.as_os_str().is_empty() {
                return "~".to_string();
            }
            return format!("~/{}", rest.display());
        }
    }
    path.display().to_string()
}

/// Directories macOS guards behind a permission prompt.
///
/// Named relative to the home directory. `~/Library` is included for a different
/// reason — it is enormous, it is not source code, and walking it wastes the entire
/// budget.
pub const PROTECTED_HOME_DIRS: [&str; 7] = [
    "Desktop",
    "Documents",
    "Downloads",
    "Music",
    "Pictures",
    "Movies",
    "Library",
];

/// Whether descending into `path` would cross into a protected folder unasked.
///
/// Returns false when the walk root is already inside that folder: a user who opened
/// `~/Documents/project` asked for it, and a single expected prompt for a directory
/// they named is entirely different from an unexplained one for a directory they did
/// not.
///
/// ## Why this is in `tervin-core` and not in the crate that wrote it
///
/// It lived in `file-index`, which is one of the two crates that walks a tree from
/// whatever directory the user has open. The other is `agent-runtime`, whose
/// `instructions::discover` looks for `AGENTS.md` and `CLAUDE.md` below the project
/// root, and it had no such guard — so a Tervin opened at `~`, which is what it opens
/// at when no project is chosen, asked for the Photo Library the moment somebody
/// opened Settings → Agents. Reading a page about agent profiles is the least
/// connectable thing a Photos prompt could arrive from, and the file-index comment
/// this is lifted from had already written down why that costs trust.
///
/// One list, then, and in the crate both already depend on: the failure was not that
/// the rule was wrong but that only one walk knew it.
pub fn protects(root: &Path, path: &Path) -> bool {
    match dirs::home_dir() {
        Some(home) => protects_under(root, path, &home),
        // Without a home directory nothing here is a direct child of one, so there is
        // nothing to protect and no prompt to avoid.
        None => false,
    }
}

/// [`protects`] against a home directory given rather than discovered.
///
/// A parameter so the walkers' tests can build a home-shaped tree in a temporary
/// directory instead of asserting against whatever the machine running them has in
/// `~/Pictures`.
pub fn protects_under(root: &Path, path: &Path, home: &Path) -> bool {
    // Only ever applies to a direct child of the home directory.
    let Ok(relative) = path.strip_prefix(home) else {
        return false;
    };
    let mut parts = relative.components();
    let Some(first) = parts.next() else {
        return false;
    };
    if parts.next().is_some() {
        // Deeper than a direct child, so the decision was already made above it.
        return false;
    }
    let name = first.as_os_str().to_string_lossy();
    if !PROTECTED_HOME_DIRS.contains(&name.as_ref()) {
        return false;
    }
    // The root itself, or anything under it, was explicitly opened.
    !root.starts_with(path)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn scratch() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tervin-paths-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("could not create a scratch directory");
        dir
    }

    fn mode_of(path: &Path) -> u32 {
        std::fs::metadata(path)
            .expect("the file should exist")
            .permissions()
            .mode()
    }

    #[test]
    fn a_private_write_is_unreadable_by_other_accounts() {
        let dir = scratch();
        let path = dir.join("agents.toml");
        write_private(&path, "contents").expect("write failed");
        assert_eq!(
            mode_of(&path) & 0o077,
            0,
            "group and other must have no access at all"
        );
        assert_eq!(
            std::fs::read_to_string(&path).expect("read failed"),
            "contents",
            "narrowing the mode must not cost the contents"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// What `AppState::new` sees under a home the E2E harness made with `mkdtemp`:
    /// `data_dir()` is the throwaway home plus `Library/Application Support/tervin`.
    /// Returns the scratch root too, because that is what has to be removed after.
    /// A scratch home whose data directory is *guaranteed* past the bind limit.
    ///
    /// The suffix is padded rather than inherited from the host's temp directory, and
    /// that is the fix for a real failure rather than defensive dressing. This used to be
    /// `scratch().join("Library/Application Support/tervin")` and relied on macOS handing
    /// out a long `TMPDIR` — `/var/folders/xy/…/T/` is about 50 characters. Linux hands
    /// out `/tmp`, the same fixture came to 89 characters, and the assertion that it was
    /// "long enough to matter" failed on a test whose whole subject is a path being too
    /// long. A fixture that depends on the host for the property under test is not a
    /// fixture.
    ///
    /// 120 with room to spare: `sun_path` is 104 bytes on macOS and 108 on Linux, and
    /// the socket name is appended after this.
    fn deep_data_dir() -> (PathBuf, PathBuf) {
        let home = scratch();
        let mut data = home.join("Library/Application Support/tervin");
        while data.as_os_str().len() <= 120 {
            data = data.join("deeper");
        }
        (home, data)
    }

    /// The longest name any socket in this workspace takes, from
    /// `agent-runtime/src/claude/hooks.rs`: 12 trailing characters of a thread id.
    const LONGEST_SOCKET_NAME: &str = "h-0123456789ab.sock";

    #[test]
    fn a_socket_dir_stays_beside_the_data_dir_when_a_socket_path_fits() {
        // The ordinary case. Sockets belong in `runtime_dir`, and the fallback exists
        // only for homes that cannot hold one.
        let data = PathBuf::from("/Users/q/Library/Application Support/tervin");
        assert_eq!(
            socket_dir_for(&data),
            data.join("run"),
            "a home this short has no reason to leave the data directory"
        );
    }

    #[test]
    fn a_socket_dir_leaves_a_data_dir_too_long_to_bind_under() {
        let (home, data) = deep_data_dir();
        assert!(
            data.as_os_str().len() > 100,
            "the fixture must be long enough to matter, was {}",
            data.as_os_str().len()
        );
        let dir = socket_dir_for(&data);
        assert!(
            dir.starts_with(std::env::temp_dir()),
            "a socket that cannot be bound in the data directory belongs elsewhere, got {}",
            dir.display()
        );
        std::fs::remove_dir_all(&home).ok();
    }

    #[test]
    fn two_data_dirs_never_share_a_socket_directory() {
        // Two profiles, or two tests running at once, must not bind over each other.
        let (one_home, one) = deep_data_dir();
        let (two_home, two) = deep_data_dir();
        assert_ne!(
            socket_dir_for(&one),
            socket_dir_for(&two),
            "the fallback must be per data directory"
        );
        std::fs::remove_dir_all(&one_home).ok();
        std::fs::remove_dir_all(&two_home).ok();
    }

    #[test]
    fn a_socket_under_a_deep_home_can_actually_be_bound() {
        // The claim the length arithmetic exists to make. Nothing short of a real
        // `bind` proves it: the kernel, not `PATH_MAX`, decides what fits.
        let (home, data) = deep_data_dir();

        // First, that the move is load-bearing rather than cautious: `runtime_dir`'s
        // own path under this home is a directory the filesystem accepts and the
        // socket layer does not.
        let run = data.join("run");
        create_private_dir(&run).expect("the filesystem is fine with a path this long");
        let refused = std::os::unix::net::UnixListener::bind(run.join(LONGEST_SOCKET_NAME))
            .expect_err("if this binds, the fallback below is unnecessary and should be deleted");
        assert_eq!(
            refused.kind(),
            std::io::ErrorKind::InvalidInput,
            "the refusal has to be about the length, not something incidental: {refused}"
        );

        let dir = ensure_socket_dir_for(&data).expect("the socket directory must be creatable");
        assert_ne!(dir, run, "the whole point is that it moved");

        let socket = dir.join(LONGEST_SOCKET_NAME);
        let listener = std::os::unix::net::UnixListener::bind(&socket)
            .unwrap_or_else(|e| panic!("bind failed at {} bytes: {e}", socket.as_os_str().len()));
        assert!(socket.exists(), "a bound socket must be on disk");
        drop(listener);

        assert_eq!(
            mode_of(&dir) & 0o777,
            0o700,
            "the mode is the authentication for every socket in here"
        );

        std::fs::remove_dir_all(&dir).ok();
        std::fs::remove_dir_all(&home).ok();
    }

    #[test]
    fn a_private_write_narrows_a_file_that_already_existed() {
        // The upgrade case, and the reason `set_permissions` runs even when the file
        // was opened with a mode: an `agents.toml` written by an earlier Tervin is
        // already on disk at whatever the umask gave it.
        let dir = scratch();
        let path = dir.join("agents.toml");
        std::fs::write(&path, "old").expect("write failed");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644))
            .expect("chmod failed");

        write_private(&path, "new").expect("write failed");
        assert_eq!(
            mode_of(&path) & 0o077,
            0,
            "a world-readable file must not stay that way"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_private_file_is_replaced_whole_and_never_emptied_in_place() {
        use std::os::unix::fs::MetadataExt;
        let dir = scratch();
        let path = dir.join("agents.toml");
        std::fs::write(&path, "old").expect("write failed");
        let before = std::fs::metadata(&path).expect("stat failed").ino();

        write_private(&path, "new").expect("write failed");

        assert_eq!(std::fs::read_to_string(&path).expect("read failed"), "new");
        // A different file under the same name is what a rename leaves. The same one
        // would mean it was truncated and rewritten, which is the window a crash, a
        // full disk or a watcher falls into.
        assert_ne!(
            std::fs::metadata(&path).expect("stat failed").ino(),
            before,
            "the file was rewritten in place"
        );
        let left: Vec<_> = std::fs::read_dir(&dir)
            .expect("read_dir failed")
            .map(|e| e.expect("entry").file_name())
            .collect();
        assert_eq!(left, vec![std::ffi::OsString::from("agents.toml")]);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_private_file_kept_as_a_link_stays_a_link_and_a_link_at_the_temporary_name_is_not_followed()
    {
        let dir = scratch();
        let real = dir.join("dotfiles-agents.toml");
        let path = dir.join("agents.toml");
        std::fs::write(&real, "old").expect("write failed");
        std::os::unix::fs::symlink(&real, &path).expect("symlink failed");

        // Something left at the name the temporary file took before it carried a UUID,
        // pointing elsewhere. The writer never opens that name, and never removes it.
        let victim = dir.join("victim");
        std::fs::write(&victim, "untouched").expect("write failed");
        let temp = dir.join(format!("dotfiles-agents.toml.tmp-{}", std::process::id()));
        std::os::unix::fs::symlink(&victim, &temp).expect("symlink failed");

        write_private(&path, "new").expect("write failed");
        assert!(
            std::fs::symlink_metadata(&temp)
                .expect("the link at the old temporary name was removed")
                .file_type()
                .is_symlink(),
            "a file another writer may own was removed"
        );

        assert!(
            std::fs::symlink_metadata(&path)
                .expect("stat failed")
                .file_type()
                .is_symlink(),
            "the link into someone's dotfiles was replaced by a file"
        );
        assert_eq!(std::fs::read_to_string(&real).expect("read failed"), "new");
        assert_eq!(
            std::fs::read_to_string(&victim).expect("read failed"),
            "untouched",
            "the write went through a link left at the temporary name"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn two_private_writes_in_one_process_never_take_each_others_temporary_file() {
        // Spec 008, A3 as decided: one writer used to find the other's temporary file at
        // the pid-only name, remove it as a dead process's leftover and rename over it,
        // so a reader could see half a file and a writer could report a rename that
        // failed. Large enough that a write is still in progress when the other starts.
        const SIZE: usize = 256 * 1024;
        let dir = scratch();
        let path = dir.join("isolation.toml");
        write_private(&path, vec![b'a'; SIZE]).expect("write failed");
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let writers: Vec<_> = [b'a', b'b']
            .into_iter()
            .map(|byte| {
                let path = path.clone();
                std::thread::spawn(move || {
                    for _ in 0..200 {
                        write_private(&path, vec![byte; SIZE]).expect("a write failed");
                    }
                })
            })
            .collect();
        let reader = {
            let (path, stop) = (path.clone(), stop.clone());
            std::thread::spawn(move || {
                while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                    let read = std::fs::read(&path).expect("read failed");
                    assert_eq!(read.len(), SIZE, "a reader saw a partial file");
                    assert!(
                        read.iter().all(|b| *b == read[0]),
                        "a reader saw two writes in one file"
                    );
                }
            })
        };
        for writer in writers {
            writer.join().expect("a writer failed");
        }
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        reader.join().expect("the reader failed");
        let left: Vec<_> = std::fs::read_dir(&dir)
            .expect("read_dir failed")
            .map(|e| e.expect("entry").file_name())
            .collect();
        assert_eq!(left, vec![std::ffi::OsString::from("isolation.toml")]);
        std::fs::remove_dir_all(&dir).ok();
    }
}
