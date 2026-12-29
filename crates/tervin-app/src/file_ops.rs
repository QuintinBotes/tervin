//! Making, renaming and trashing one entry of the file tree (#989).
//!
//! Each is a person's press on a row of the explorer, confined as `fs_write_text` is: the folder
//! the entry is in is resolved by `confined_to_project`, held open, and asked of the kernel, and
//! a create or a rename is then made relative to it. Only that folder is resolved. The entry's own
//! name is never followed, so an act on a link is an act on the link.
//!
//! What the held folder does not hold against is what `replace_beside` in `commands.rs` says of
//! it: a process running as the same person that moves the folder itself while this runs. Like that
//! write, this is built for macOS and Linux, because nowhere else can an open folder be asked where
//! it is.

use crate::commands::{
    confined_to_project, held_directory_path, inside_project, open_directory, retrying,
    CommandError, Result,
};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::path::{Path, PathBuf};

/// The folder an entry is in, held open and found inside the project.
struct Held<'a> {
    dir: OwnedFd,
    /// The kernel's own path for `dir`.
    real: PathBuf,
    project_root: &'a Path,
    thread_worktrees: &'a [PathBuf],
}

impl<'a> Held<'a> {
    fn open(
        folder: &Path,
        project_root: &'a Path,
        thread_worktrees: &'a [PathBuf],
    ) -> Result<Self> {
        let named = folder.display().to_string();
        let target = confined_to_project(Some(named), project_root, thread_worktrees)?;
        let failed = |e: std::io::Error| {
            CommandError::new("no_such_path", format!("{}: {e}", target.display()))
        };
        let dir = open_directory(None, &c_string(target.as_os_str())?).map_err(failed)?;
        let real = held_directory_path(&dir).map_err(failed)?;
        let held = Self {
            dir,
            real,
            project_root,
            thread_worktrees,
        };
        if !held.inside(&held.real) {
            return Err(CommandError::new(
                "outside_project",
                format!(
                    "{} is now {}, which is outside the open project. Nothing was changed.",
                    target.display(),
                    held.real.display()
                ),
            ));
        }
        Ok(held)
    }

    fn inside(&self, path: &Path) -> bool {
        inside_project(path, self.project_root, self.thread_worktrees)
    }

    /// What has `name` in the folder now, a link itself rather than what it names.
    fn look(&self, name: &str) -> std::io::Result<libc::stat> {
        let c = std::ffi::CString::new(name)?;
        let mut stat = std::mem::MaybeUninit::<libc::stat>::uninit();
        // SAFETY: `dir` is open, `c` is NUL-terminated and outlives the call, and `stat` is room
        // for the one `stat` the call writes.
        retrying(|| unsafe {
            libc::fstatat(
                self.dir.as_raw_fd(),
                c.as_ptr(),
                stat.as_mut_ptr(),
                libc::AT_SYMLINK_NOFOLLOW,
            )
        })?;
        // SAFETY: the call above succeeded, so it filled `stat`.
        Ok(unsafe { stat.assume_init() })
    }

    /// The entry a rename or the Trash is about. Refused where it is, or holds, a checkout Tervin
    /// cut for a Thread: a Thread may be working in it, and its removal is Tervin's own.
    fn entry(&self, name: &str) -> Result<libc::stat> {
        let at = self.real.join(name);
        let found = self
            .look(name)
            .map_err(|e| CommandError::new("no_such_path", format!("{}: {e}", at.display())))?;
        let holds = |root: &PathBuf| root.canonicalize().is_ok_and(|root| root.starts_with(&at));
        if self.thread_worktrees.iter().any(holds) {
            return Err(CommandError::new(
                "thread_worktree",
                format!(
                    "{} is, or holds, a Thread's own checkout. Remove it from that Thread instead. Nothing was changed.",
                    at.display()
                ),
            ));
        }
        Ok(found)
    }

    /// The path of `name` after a change, or where it went when the folder left the project
    /// while the change was being made.
    fn done(&self, name: &str) -> Result<String> {
        match held_directory_path(&self.dir) {
            Ok(now) if self.inside(&now) => Ok(now.join(name).display().to_string()),
            now => Err(CommandError::new(
                "write_failed",
                format!(
                    "{} was moved out of the project while this ran. The change was made there: {}.",
                    self.real.display(),
                    now.map_or_else(
                        |e| format!("Tervin could not ask where it is now ({e})"),
                        |now| format!("it is now {}", now.join(name).display())
                    )
                ),
            )),
        }
    }
}

/// One name a person typed, as the last part of a path and nothing more.
fn one_name(name: &str) -> Result<()> {
    let why = if name.trim().is_empty() {
        "A name is needed."
    } else if name == "." || name == ".." {
        "That name means a folder that is already there."
    } else if name.contains('/') {
        "A name cannot hold a /. Make or rename one entry at a time."
    } else if name.chars().any(char::is_control) {
        "A name cannot hold a control character, such as a line break."
    } else {
        return Ok(());
    };
    Err(CommandError::new(
        "bad_name",
        format!("{why} Nothing was changed."),
    ))
}

/// `path` as the folder it is in and its own name.
fn split(path: &str) -> Result<(&Path, &str)> {
    let path = Path::new(path);
    match (path.parent(), path.file_name().and_then(|n| n.to_str())) {
        (Some(folder), Some(name)) if path.is_absolute() => Ok((folder, name)),
        _ => Err(CommandError::new(
            "no_such_path",
            format!("{} does not name an entry of a folder.", path.display()),
        )),
    }
}

fn c_string(name: &std::ffi::OsStr) -> Result<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt;
    std::ffi::CString::new(name.as_bytes())
        .map_err(|e| CommandError::new("bad_name", e.to_string()))
}

/// The refusal for a change the kernel would not make.
fn refused(at: &Path, e: &std::io::Error) -> CommandError {
    if e.kind() == std::io::ErrorKind::AlreadyExists {
        return CommandError::new(
            "already_exists",
            format!("{} is already there. Nothing was changed.", at.display()),
        );
    }
    CommandError::new(
        "write_failed",
        format!("{}: {e}. Nothing was changed.", at.display()),
    )
}

/// Make an empty file, or a folder, called `name` in `dir`. Answers its path.
pub fn create(
    dir: &str,
    name: &str,
    folder: bool,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<String> {
    one_name(name)?;
    let held = Held::open(Path::new(dir), project_root, thread_worktrees)?;
    let c = c_string(name.as_ref())?;
    // The modes `mkdir` and `touch` ask for, so the umask decides.
    const FOLDER: libc::mode_t = 0o777;
    const FILE: libc::c_uint = 0o666;
    let at = held.dir.as_raw_fd();
    let made = if folder {
        // SAFETY: `held.dir` is open and `c` is NUL-terminated and outlives the call.
        retrying(|| unsafe { libc::mkdirat(at, c.as_ptr(), FOLDER) }).map(drop)
    } else {
        // `O_EXCL` also refuses a link at the name, dangling or not.
        let flags = libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_CLOEXEC;
        // SAFETY: as above; `O_CREAT` reads the mode argument and one is passed.
        retrying(|| unsafe { libc::openat(at, c.as_ptr(), flags, FILE) })
            // SAFETY: `fd` was returned by the `openat` above and nothing else owns it.
            .map(|fd| drop(unsafe { OwnedFd::from_raw_fd(fd) }))
    };
    made.map_err(|e| refused(&held.real.join(name), &e))?;
    held.done(name)
}

/// Rename the entry at `path` to `name`, in the folder it is in. Answers its new path.
pub fn rename(
    path: &str,
    name: &str,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<String> {
    one_name(name)?;
    let (folder, from) = split(path)?;
    let held = Held::open(folder, project_root, thread_worktrees)?;
    held.entry(from)?;
    let (from_c, to_c) = (c_string(from.as_ref())?, c_string(name.as_ref())?);
    let at = held.dir.as_raw_fd();
    // Exclusive in the kernel, so a file made at the new name a moment ago is not replaced. A
    // filesystem that cannot rename exclusively says so, and that is the refusal.
    // SAFETY: `held.dir` is open and both names are NUL-terminated and outlive the call.
    retrying(|| unsafe {
        #[cfg(target_os = "macos")]
        return libc::renameatx_np(at, from_c.as_ptr(), at, to_c.as_ptr(), libc::RENAME_EXCL);
        #[cfg(target_os = "linux")]
        return libc::renameat2(
            at,
            from_c.as_ptr(),
            at,
            to_c.as_ptr(),
            libc::RENAME_NOREPLACE,
        );
    })
    .map_err(|e| refused(&held.real.join(name), &e))?;
    held.done(name)
}

/// Hand the entry at `path` to `to_trash`, which is [`to_the_trash`] in the application.
///
/// A parameter so that no test reaches the person's Trash. Nothing here unlinks: an error from
/// `to_trash` is the refusal, and there is no second way.
///
/// `to_trash` takes a path and not a descriptor, because macOS offers nothing else. The path is
/// the held folder's own, asked of the kernel just before, and the gap from there to the call is
/// left.
pub fn trash(
    path: &str,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
    to_trash: impl FnOnce(&Path) -> std::result::Result<(), String>,
) -> Result<()> {
    let (folder, name) = split(path)?;
    let held = Held::open(folder, project_root, thread_worktrees)?;
    let found = held.entry(name)?;
    let at = held.real.join(name);
    let not_moved = |why: String| {
        CommandError::new(
            "not_trashed",
            format!(
                "{} was not moved to the Trash: {why} Tervin deletes nothing another way.",
                at.display()
            ),
        )
    };
    if found.st_mode & libc::S_IFMT == libc::S_IFLNK {
        return Err(not_moved(
            "it is a link, and whether macOS would move the link or what it names was not \
             checked. Remove the link in a pane."
                .into(),
        ));
    }
    to_trash(&at).map_err(not_moved)?;
    match held.look(name) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        // Another entry took the name: this one is gone from it.
        Ok(now) if (now.st_dev, now.st_ino) != (found.st_dev, found.st_ino) => Ok(()),
        Ok(_) => Err(not_moved(
            "macOS reported success and it is still there.".into(),
        )),
        Err(e) => Err(CommandError::new(
            "not_trashed",
            format!(
                "macOS reported that {} went to the Trash, and Tervin could not look whether it is gone: {e}.",
                at.display()
            ),
        )),
    }
}

/// Move one entry to the Trash with macOS's own call, which refuses where there is no Trash.
#[cfg(target_os = "macos")]
pub fn to_the_trash(path: &Path) -> std::result::Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    let named = path.to_str().ok_or("its path is not text.")?;
    objc2::rc::autoreleasepool(|_| {
        let url = NSURL::fileURLWithPath(&NSString::from_str(named));
        NSFileManager::defaultManager()
            .trashItemAtURL_resultingItemURL_error(&url, None)
            .map_err(|e| e.localizedDescription().to_string())
    })
}

#[cfg(not(target_os = "macos"))]
pub fn to_the_trash(_path: &Path) -> std::result::Result<(), String> {
    Err("Tervin moves files to the Trash on macOS only.".into())
}
