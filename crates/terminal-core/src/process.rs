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

#[cfg(target_os = "macos")]
fn read_bsd_info(pid: u32) -> Option<Lineage> {
    let pid_arg = libc::c_int::try_from(pid).ok()?;
    let size = std::mem::size_of::<libc::proc_bsdinfo>();
    let size_arg = libc::c_int::try_from(size).ok()?;
    let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::zeroed();
    // SAFETY: the buffer is a `proc_bsdinfo` of exactly the size passed, which is what
    // `PROC_PIDTBSDINFO` writes; the call writes no more than `size_arg` bytes.
    let wrote = unsafe {
        libc::proc_pidinfo(
            pid_arg,
            libc::PROC_PIDTBSDINFO,
            0,
            info.as_mut_ptr().cast(),
            size_arg,
        )
    };
    // A short answer is a failure, not a partial description.
    if usize::try_from(wrote).ok()? != size {
        return None;
    }
    // SAFETY: the kernel filled all `size` bytes, checked above, and every field is plain data.
    let info = unsafe { info.assume_init() };
    Some(Lineage {
        process: ChildProcess {
            pid: info.pbi_pid,
            started_sec: info.pbi_start_tvsec,
            started_usec: info.pbi_start_tvusec,
        },
        parent: info.pbi_ppid,
        traced: info.pbi_flags & PROC_FLAG_TRACED != 0,
    })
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
    fn a_process_that_does_not_exist_is_not_described() {
        // Above `kern.maxproc`'s ceiling on macOS (99,999 ids), so no process can hold it.
        assert_eq!(read(4_000_000), None);
    }
}
