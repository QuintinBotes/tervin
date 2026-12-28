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

/// Most processes looked at. An agent with its servers is a dozen; past this it is not idle.
#[cfg(target_os = "macos")]
const MOST: usize = 256;

/// How long a process may take to stop. The kernel does it as soon as the process next runs.
#[cfg(target_os = "macos")]
const STOP_PATIENCE: Duration = Duration::from_millis(200);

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
        let done = (|| {
            if child != job {
                stop_one(child, child.pid as libc::pid_t)?;
                // Asked again now that the shell can start nothing else in front.
                if leader(child) != Some(*job) {
                    return Err(gone());
                }
            }
            stop_one(job, -group)?;
            // Something typed at the pane from elsewhere, just now.
            if child != job && !stopped(child) {
                return Err(io::Error::other("the shell went on"));
            }
            Ok(())
        })();
        if done.is_err() {
            go_on(child, Some(job));
        }
        done
    }

    pub fn go_on(child: &ChildProcess, job: Option<&ChildProcess>) -> bool {
        let shell = same(child).filter(|info| info.pbi_status == libc::SSTOP);
        let front = match (job, &shell) {
            (Some(job), _) => same(job).map(|_| job.pid),
            (None, Some(info)) => Some(info.e_tpgid),
            (None, None) => None,
        };
        if let Some(front) = front.filter(|front| *front > 1) {
            let _ = signal(-(front as libc::pid_t), libc::SIGCONT);
        }
        if shell.is_some() && front != Some(child.pid) {
            let _ = signal(child.pid as libc::pid_t, libc::SIGCONT);
        }
        shell.is_some()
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
    pub fn go_on(_child: &ChildProcess, _job: Option<&ChildProcess>) -> bool {
        false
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

/// Stop `job`, which must still be in front, and before it the pane's shell. All or nothing.
pub fn stop(child: &ChildProcess, job: &ChildProcess) -> io::Result<()> {
    kernel::stop(child, job)
}

/// Undo [`stop`]: the job goes on, then the shell. Without `job`, whatever is in front of a stopped
/// `child`. Says whether `child` was stopped.
///
/// A pane's own process is never stopped in use: nothing above it could start it again.
pub fn go_on(child: &ChildProcess, job: Option<&ChildProcess>) -> bool {
    kernel::go_on(child, job)
}
