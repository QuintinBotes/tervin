//! A pane's child process, named so that a later reader can tell it from a reused id.
//!
//! A process id alone names whichever process holds it now, which after the child exits can be
//! another one. Its start time, read from the kernel once when the pane is spawned, is what
//! tells the two apart: a later reader compares two copies of one stored kernel value, which no
//! clock change alters (`specs/040-gated-control-surface/research.md`, R2 and R3).

use serde::{Deserialize, Serialize};

/// A process as the kernel described it: its id and the time it started.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChildProcess {
    pub pid: u32,
    pub started_sec: u64,
    pub started_usec: u64,
}

/// `pid` with its start time, or `None` when the kernel would not say: the process does not
/// exist (`ESRCH`), or belongs to another user (`EPERM`).
pub fn read(pid: u32) -> Option<ChildProcess> {
    read_lineage(pid).map(|lineage| lineage.process)
}

/// A process with its parent's id and whether a debugger has it, from one kernel answer: what
/// a walk up from a caller to a pane reads at each step.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Lineage {
    pub process: ChildProcess,
    pub parent: u32,
    /// A traced process is reparented to its debugger, so its parent says who attached to it
    /// and not who started it.
    pub traced: bool,
}

/// `pid` as [`read`] describes it, with its [`Lineage`].
pub fn read_lineage(pid: u32) -> Option<Lineage> {
    read_bsd_info(pid)
}

/// `PROC_FLAG_TRACED` in XNU's `sys/proc_info.h`, which `libc` does not carry.
#[cfg(target_os = "macos")]
const PROC_FLAG_TRACED: u32 = 0x2;

/// What a pane's terminal shows now: the program in front, and the folder its shell is in.
///
/// Names only. A program's arguments can hold a password, so they are not read.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Doing {
    pub program: Option<String>,
    pub cwd: Option<String>,
    /// Whether the program in front is the child itself, and not something it runs.
    pub itself: bool,
    /// Whether nothing else is in the child's own group. A shell gives each command of a person's
    /// a group; what a script runs is in the script's.
    pub alone: bool,
}

/// What `child`'s terminal is doing, or nothing when that process is gone or its id was reused.
#[cfg(target_os = "macos")]
pub fn doing(child: &ChildProcess) -> Doing {
    let Some(info) = bsd_info(child.pid).filter(|info| lineage(info).process == *child) else {
        return Doing::default();
    };
    // `e_tpgid` is the terminal's foreground group, whose leader is the program a person sees.
    // A leader that has ended leaves the shell to name.
    let front = info.e_tpgid;
    let program = (front != 0)
        .then(|| bsd_info(front))
        .flatten()
        .or(Some(info))
        .map(|info| {
            text(&info.pbi_name).unwrap_or_else(|| text(&info.pbi_comm).unwrap_or_default())
        })
        .filter(|name| !name.is_empty());
    let paths = ask::<libc::proc_vnodepathinfo>(child.pid, libc::PROC_PIDVNODEPATHINFO);
    Doing {
        program,
        cwd: paths.and_then(|paths| text(paths.pvi_cdir.vip_path.as_flattened())),
        itself: front == child.pid,
        alone: alone_in_group(child.pid),
    }
}

/// Whether `leader` is all there is of the group it leads. False where the kernel would not say.
#[cfg(target_os = "macos")]
fn alone_in_group(leader: u32) -> bool {
    let mut pids = [0 as libc::pid_t; 2];
    let size = std::mem::size_of_val(&pids) as libc::c_int;
    let Ok(group) = libc::pid_t::try_from(leader) else {
        return false;
    };
    // SAFETY: the buffer holds the `size` bytes the call may write, and it answers how many ids.
    unsafe { libc::proc_listpgrppids(group, pids.as_mut_ptr().cast(), size) == 1 }
}

#[cfg(not(target_os = "macos"))]
pub fn doing(_child: &ChildProcess) -> Doing {
    Doing::default()
}

/// The names of the files `process` has open, or `None` where any of it could not be read or the
/// process is gone: a list that lacks one must not be taken for the whole. Names only, no contents.
#[cfg(target_os = "macos")]
pub fn open_files(process: &ChildProcess) -> Option<Vec<std::path::PathBuf>> {
    let pid = libc::c_int::try_from(process.pid).ok()?;
    let one = std::mem::size_of::<libc::proc_fdinfo>();
    // SAFETY: with no buffer it writes nothing, and answers how many bytes the list needs now.
    let needs =
        unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDLISTFDS, 0, std::ptr::null_mut(), 0) };
    // Room for some opened between the two calls. A full buffer may have left some out.
    let room = usize::try_from(needs).ok().filter(|n| *n > 0)? / one + 32;
    let nothing = libc::proc_fdinfo {
        proc_fd: 0,
        proc_fdtype: 0,
    };
    let mut open = vec![nothing; room];
    let size = libc::c_int::try_from(room * one).ok()?;
    // SAFETY: the buffer holds the `size` bytes the call may write, and it answers how many it did.
    let wrote = unsafe {
        libc::proc_pidinfo(
            pid,
            libc::PROC_PIDLISTFDS,
            0,
            open.as_mut_ptr().cast(),
            size,
        )
    };
    let listed = usize::try_from(wrote).ok().filter(|n| *n > 0)? / one;
    if listed >= room {
        return None;
    }
    open.truncate(listed);
    let mut names = Vec::new();
    for fd in open {
        if fd.proc_fdtype != libc::PROX_FDTYPE_VNODE as u32 {
            continue;
        }
        match file_name(pid, fd.proc_fd) {
            Ok(name) => names.extend(name),
            // Closed since it was listed.
            Err(e) if e.raw_os_error() == Some(libc::EBADF) => {}
            Err(_) => return None,
        }
    }
    // The id was this process's all the while, or the list may be another's.
    (read(process.pid) == Some(*process)).then_some(names)
}

#[cfg(not(target_os = "macos"))]
pub fn open_files(_process: &ChildProcess) -> Option<Vec<std::path::PathBuf>> {
    None
}

/// The path behind one open file, or `None` for one that has none.
#[cfg(target_os = "macos")]
fn file_name(pid: libc::c_int, fd: i32) -> std::io::Result<Option<std::path::PathBuf>> {
    use std::os::unix::ffi::OsStringExt as _;
    /// `struct vnode_fdinfowithpath` of XNU's `sys/proc_info.h`, which `libc` does not carry: the
    /// 24 bytes of its `struct proc_fileinfo`, which nothing here reads, and then the path.
    #[repr(C)]
    struct WithPath {
        file: [u64; 3],
        vnode: libc::vnode_info_path,
    }
    /// `PROC_PIDFDVNODEPATHINFO` there.
    const FLAVOR: libc::c_int = 2;
    let size = std::mem::size_of::<WithPath>();
    let mut info = std::mem::MaybeUninit::<WithPath>::zeroed();
    // SAFETY: the buffer is the C struct the flavor writes, of exactly the size passed.
    let wrote = unsafe {
        libc::proc_pidfdinfo(
            pid,
            fd,
            FLAVOR,
            info.as_mut_ptr().cast(),
            size as libc::c_int,
        )
    };
    if usize::try_from(wrote).ok() != Some(size) {
        return Err(std::io::Error::last_os_error());
    }
    // SAFETY: the kernel filled all `size` bytes, checked above, and every field is plain data.
    let info = unsafe { info.assume_init() };
    let path: Vec<u8> = (info.vnode.vip_path.as_flattened().iter())
        .take_while(|c| **c != 0)
        .map(|c| *c as u8)
        .collect();
    Ok((!path.is_empty()).then(|| std::ffi::OsString::from_vec(path).into()))
}

/// A C string in a fixed buffer, or `None` when it is empty.
#[cfg(target_os = "macos")]
pub(crate) fn text(raw: &[libc::c_char]) -> Option<String> {
    let bytes: Vec<u8> = raw
        .iter()
        .take_while(|c| **c != 0)
        .map(|c| *c as u8)
        .collect();
    (!bytes.is_empty()).then(|| String::from_utf8_lossy(&bytes).into_owned())
}

/// One `proc_pidinfo` answer, whole or not at all. `T` is the struct `flavor` writes.
#[cfg(target_os = "macos")]
pub(crate) fn ask<T>(pid: u32, flavor: libc::c_int) -> Option<T> {
    let pid_arg = libc::c_int::try_from(pid).ok()?;
    let size = std::mem::size_of::<T>();
    let size_arg = libc::c_int::try_from(size).ok()?;
    let mut info = std::mem::MaybeUninit::<T>::zeroed();
    // SAFETY: the buffer is the plain C struct `flavor` writes, of exactly the size passed;
    // the call writes no more than `size_arg` bytes.
    let wrote =
        unsafe { libc::proc_pidinfo(pid_arg, flavor, 0, info.as_mut_ptr().cast(), size_arg) };
    // A short answer is a failure, not a partial description.
    if usize::try_from(wrote).ok()? != size {
        return None;
    }
    // SAFETY: the kernel filled all `size` bytes, checked above, and every field is plain data.
    Some(unsafe { info.assume_init() })
}

#[cfg(target_os = "macos")]
pub(crate) fn bsd_info(pid: u32) -> Option<libc::proc_bsdinfo> {
    ask(pid, libc::PROC_PIDTBSDINFO)
}

#[cfg(target_os = "macos")]
fn read_bsd_info(pid: u32) -> Option<Lineage> {
    bsd_info(pid).map(|info| lineage(&info))
}

#[cfg(target_os = "macos")]
pub(crate) fn lineage(info: &libc::proc_bsdinfo) -> Lineage {
    Lineage {
        process: ChildProcess {
            pid: info.pbi_pid,
            started_sec: info.pbi_start_tvsec,
            started_usec: info.pbi_start_tvusec,
        },
        parent: info.pbi_ppid,
        traced: info.pbi_flags & PROC_FLAG_TRACED != 0,
    }
}

#[cfg(not(target_os = "macos"))]
fn read_bsd_info(_pid: u32) -> Option<Lineage> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn this_process_is_read_with_its_start_time() {
        let me = read(std::process::id()).expect("this process can read itself");
        assert_eq!(me.pid, std::process::id());
        assert!(me.started_sec > 0);
        // The same stored kernel value on every read, which is what a later match relies on.
        assert_eq!(read(std::process::id()), Some(me));
    }

    #[test]
    fn this_process_is_read_with_the_parent_that_started_it_and_no_debugger() {
        let me = read_lineage(std::process::id()).expect("this process reads itself");
        assert_eq!(Some(me.process), read(std::process::id()));
        assert_eq!(me.parent, std::os::unix::process::parent_id());
        assert!(!me.traced);
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn a_script_that_runs_something_is_not_alone_in_its_group() {
        use std::os::unix::process::CommandExt;
        let start = |script: &str| {
            std::process::Command::new("/bin/sh")
                .args(["-c", script])
                .stdin(std::process::Stdio::piped())
                .process_group(0)
                .spawn()
                .unwrap()
        };
        // `read` is the shell's own, and `; :` keeps it from becoming the sleep.
        let mut waits = start("read line; :");
        let mut runs = start("sleep 30; :");
        std::thread::sleep(std::time::Duration::from_millis(500));
        let alone = (alone_in_group(waits.id()), alone_in_group(runs.id()));
        for child in [&mut waits, &mut runs] {
            // SAFETY: a signal to the group this test made.
            unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
            child.wait().unwrap();
        }
        assert_eq!(alone, (true, false));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn what_a_process_does_is_its_name_and_folder_and_nothing_of_a_reused_id() {
        let me = read(std::process::id()).expect("this process can read itself");
        let now = doing(&me);
        let here = std::env::current_dir().unwrap().canonicalize().unwrap();
        assert_eq!(now.cwd.as_deref(), here.to_str());
        assert!(now.program.is_some());
        let earlier = ChildProcess {
            started_sec: me.started_sec - 1,
            ..me
        };
        assert_eq!(doing(&earlier), Doing::default());
    }

    #[test]
    fn a_process_that_does_not_exist_is_not_described() {
        // Above `kern.maxproc`'s ceiling on macOS (99,999 ids), so no process can hold it.
        assert_eq!(read(4_000_000), None);
    }
}
