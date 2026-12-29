//! The program in front of a pane's shell, and stopping it without the shell noticing (#1006).
//!
//! A shell with job control waits for its foreground job with `WUNTRACED`. Stop the job and zsh,
//! bash and fish all take the terminal back, print "suspended" and read the next key themselves.
//! So the shell is stopped first and goes on last: when it asks again, its job is running.

use std::io;
use std::time::{Duration, Instant};

use crate::process::ChildProcess;

/// The foreground job of a pane, whose leader the pane's own process started, or is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Job {
    pub leader: ChildProcess,
    /// Everything in its group and everything started under those.
    pub processes: Vec<Member>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Member {
    pub process: ChildProcess,
    /// The name of the file it runs, never an argument.
    pub name: String,
    /// It is in the job's own process group, so a signal to the group reaches it.
    pub in_group: bool,
    pub cpu: Duration,
}

/// What the terminal of a pane's shell is set to while the shell itself is in front.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LineEditor {
    /// The shell reads key by key, as its line editor does and a program in canonical mode does not.
    pub reading: bool,
    /// A Return arrives as a line break and a line break as a Return, as zsh sets it.
    pub swaps_returns: bool,
}

/// Most processes looked at. An agent with its servers is a dozen; past this it is not idle.
#[cfg(target_os = "macos")]
const MOST: usize = 256;

/// How long a process may take to stop. The kernel does it at once, or as soon as the process next
/// runs, and other panes can be waiting for this: one that takes longer is tried at the next look.
#[cfg(target_os = "macos")]
const STOP_PATIENCE: Duration = Duration::from_millis(20);

#[cfg(target_os = "macos")]
mod kernel {
    use super::*;
    use crate::process::{ask, bsd_info, lineage, text};

    /// `child`, if it is still the process it was.
    fn same(child: &ChildProcess) -> Option<libc::proc_bsdinfo> {
        bsd_info(child.pid).filter(|info| lineage(info).process == *child)
    }

    pub fn stopped(process: &ChildProcess) -> bool {
        same(process).is_some_and(|info| info.pbi_status == libc::SSTOP)
    }

    /// Who leads the group in front of `child`'s terminal, where `child` started it or is it.
    pub fn leader(child: &ChildProcess) -> Option<ChildProcess> {
        let shell = same(child)?;
        let front = lineage(&bsd_info(shell.e_tpgid)?);
        let its_own = front.process == *child || front.parent == child.pid;
        // The shell itself, at its prompt, is a job only where it is not a shell: the caller
        // knows which, by what it looks for in the group.
        its_own.then_some(front.process)
    }

    fn cpu(pid: u32) -> Option<Duration> {
        let task = ask::<libc::proc_taskinfo>(pid, libc::PROC_PIDTASKINFO)?;
        #[allow(deprecated, reason = "a crate for one call that does not change")]
        let (numer, denom) = {
            let mut base = libc::mach_timebase_info { numer: 0, denom: 0 };
            // SAFETY: it writes the two numbers of the struct it is given.
            unsafe { libc::mach_timebase_info(&mut base) };
            (u64::from(base.numer), u64::from(base.denom.max(1)))
        };
        let ticks = task.pti_total_user + task.pti_total_system;
        Some(Duration::from_nanos(ticks.saturating_mul(numer) / denom))
    }

    type Lister = unsafe extern "C" fn(libc::pid_t, *mut libc::c_void, libc::c_int) -> libc::c_int;

    /// The ids one of the kernel's lists holds, or `None` for more than fit.
    fn listed(list: Lister, of: u32) -> Option<Vec<u32>> {
        let mut ids = [0 as libc::pid_t; MOST];
        let bytes = libc::c_int::try_from(std::mem::size_of_val(&ids)).ok()?;
        // SAFETY: the kernel is given the buffer and its size in bytes, and answers with a count.
        let count = unsafe { list(of as libc::pid_t, ids.as_mut_ptr().cast(), bytes) };
        let count = usize::try_from(count).ok().filter(|n| *n < MOST)?;
        Some(ids[..count].iter().map(|id| *id as u32).collect())
    }

    /// `None` where any of it could not be read, which is not the same as nothing there.
    pub fn front(child: &ChildProcess) -> Option<Job> {
        let leader = leader(child)?;
        let mut ids = listed(libc::proc_listpgrppids, leader.pid)?;
        let mut processes = Vec::new();
        let mut at = 0;
        while let Some(&pid) = ids.get(at) {
            at += 1;
            let info = bsd_info(pid)?;
            processes.push(Member {
                process: lineage(&info).process,
                name: text(&info.pbi_name).or_else(|| text(&info.pbi_comm))?,
                in_group: info.pbi_pgid == leader.pid,
                cpu: cpu(pid)?,
            });
            for under in listed(libc::proc_listchildpids, pid)? {
                if !ids.contains(&under) {
                    ids.push(under);
                }
            }
            if ids.len() >= MOST {
                return None;
            }
        }
        Some(Job { leader, processes })
    }

    fn signal(what: libc::pid_t, signal: libc::c_int) -> io::Result<()> {
        // SAFETY: sends one signal; a negative id is a group, as `kill(2)` has it.
        match unsafe { libc::kill(what, signal) } {
            0 => Ok(()),
            _ => Err(io::Error::last_os_error()),
        }
    }

    fn stop_one(process: &ChildProcess, what: libc::pid_t) -> io::Result<()> {
        signal(what, libc::SIGSTOP)?;
        let until = Instant::now() + STOP_PATIENCE;
        while !stopped(process) {
            if Instant::now() >= until {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "it did not stop"));
            }
            std::thread::sleep(Duration::from_millis(1));
        }
        Ok(())
    }

    pub fn stop(child: &ChildProcess, job: &ChildProcess) -> io::Result<()> {
        let gone = || io::Error::new(io::ErrorKind::NotFound, "it is no longer in front");
        let group = libc::pid_t::try_from(job.pid).map_err(|_| gone())?;
        if leader(child) != Some(*job) {
            return Err(gone());
        }
        if child != job {
            stop_one(child, child.pid as libc::pid_t)?;
            // Asked again now that the shell can start nothing else in front.
            if leader(child) != Some(*job) {
                return Err(gone());
            }
        }
        stop_one(job, -group)?;
        match unread(child) {
            Some(0) => Ok(()),
            _ => Err(io::Error::other("something was typed at it just now")),
        }
    }

    /// `child`'s own terminal, opened for a look.
    fn terminal(child: &ChildProcess) -> Option<std::fs::File> {
        use std::os::unix::fs::OpenOptionsExt as _;
        extern "C" {
            fn devname_r(
                dev: libc::dev_t,
                kind: libc::mode_t,
                buf: *mut libc::c_char,
                len: libc::c_int,
            ) -> *mut libc::c_char;
        }
        let device = same(child)?.e_tdev as libc::dev_t;
        let mut name = [0 as libc::c_char; 64];
        // SAFETY: it writes a name and its NUL into the buffer, no longer than the length given.
        let found = unsafe { devname_r(device, libc::S_IFCHR, name.as_mut_ptr(), 64) };
        let name = (!found.is_null()).then(|| text(&name)).flatten()?;
        std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOCTTY | libc::O_NONBLOCK)
            .open(format!("/dev/{name}"))
            .ok()
    }

    pub fn unread(child: &ChildProcess) -> Option<usize> {
        use std::os::fd::AsRawFd as _;
        let terminal = terminal(child)?;
        let mut waiting: libc::c_int = 0;
        // SAFETY: `FIONREAD` writes one int. It takes nothing out of the queue.
        let asked = unsafe { libc::ioctl(terminal.as_raw_fd(), libc::FIONREAD, &mut waiting) };
        (asked == 0).then(|| usize::try_from(waiting).ok())?
    }

    pub fn line_editor(child: &ChildProcess) -> Option<LineEditor> {
        use std::os::fd::AsRawFd as _;
        if leader(child) != Some(*child) {
            return None;
        }
        let terminal = terminal(child)?;
        // SAFETY: `tcgetattr` only reads, and only into the local struct.
        let settings = unsafe {
            let mut settings: libc::termios = std::mem::zeroed();
            if libc::tcgetattr(terminal.as_raw_fd(), &mut settings) != 0 {
                return None;
            }
            settings
        };
        Some(LineEditor {
            reading: settings.c_lflag & libc::ICANON == 0,
            swaps_returns: settings.c_iflag & libc::ICRNL != 0
                && settings.c_iflag & libc::INLCR != 0
                && settings.c_iflag & libc::IGNCR == 0,
        })
    }

    /// Whether `process` is known to run, or to be gone. An answer the kernel did not give is
    /// neither.
    fn runs_or_is_gone(process: &ChildProcess) -> bool {
        match bsd_info(process.pid) {
            Some(info) => lineage(&info).process != *process || info.pbi_status != libc::SSTOP,
            // SAFETY: signal 0 sends nothing and asks whether the id is held.
            None => signal(process.pid as libc::pid_t, 0)
                .is_err_and(|e| e.raw_os_error() == Some(libc::ESRCH)),
        }
    }

    pub fn go_on(child: &ChildProcess, job: &ChildProcess) -> bool {
        if same(job).is_some() {
            let _ = signal(-(job.pid as libc::pid_t), libc::SIGCONT);
        }
        if child != job && same(child).is_some() {
            let _ = signal(child.pid as libc::pid_t, libc::SIGCONT);
        }
        runs_or_is_gone(job) && runs_or_is_gone(child)
    }
}

#[cfg(not(target_os = "macos"))]
mod kernel {
    use super::*;

    pub fn stopped(_process: &ChildProcess) -> bool {
        false
    }
    pub fn leader(_child: &ChildProcess) -> Option<ChildProcess> {
        None
    }
    pub fn front(_child: &ChildProcess) -> Option<Job> {
        None
    }
    pub fn stop(_child: &ChildProcess, _job: &ChildProcess) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }
    pub fn unread(_child: &ChildProcess) -> Option<usize> {
        None
    }
    pub fn line_editor(_child: &ChildProcess) -> Option<LineEditor> {
        None
    }
    pub fn go_on(_child: &ChildProcess, _job: &ChildProcess) -> bool {
        true
    }
}

/// `process` is stopped and is still the process it was.
pub fn stopped(process: &ChildProcess) -> bool {
    kernel::stopped(process)
}

/// Who leads the job in front of the pane `child` was started for.
pub fn leader(child: &ChildProcess) -> Option<ChildProcess> {
    kernel::leader(child)
}

/// The job in front of the pane `child` was started for, or `None` where it could not be read whole.
pub fn front(child: &ChildProcess) -> Option<Job> {
    kernel::front(child)
}

/// Stop `job`, which must still be in front with nothing typed at it, and before it the pane's
/// shell. After an error either can be stopped: the caller lets them [`go_on`].
pub fn stop(child: &ChildProcess, job: &ChildProcess) -> io::Result<()> {
    kernel::stop(child, job)
}

/// How many bytes wait at `child`'s terminal for its program to read, taking none.
///
/// A program stopped inside a blocking `read` takes the first key all the same, so there this
/// shows from the second. One that waits with `poll` or `kqueue`, as an agent does, takes none.
pub fn unread(child: &ChildProcess) -> Option<usize> {
    kernel::unread(child)
}

/// How the terminal of the pane `child` was started for is set, where `child` itself is in front of
/// it, or `None` where something else is or it could not be read.
pub fn line_editor(child: &ChildProcess) -> Option<LineEditor> {
    kernel::line_editor(child)
}

/// Undo [`stop`]: `job` goes on, then the pane's shell. True once both are seen to run, or to be
/// gone; anything else is to be tried again.
pub fn go_on(child: &ChildProcess, job: &ChildProcess) -> bool {
    kernel::go_on(child, job)
}
