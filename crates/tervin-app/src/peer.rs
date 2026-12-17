//! Who is on the other end of `ctl.sock`: the caller's process, and whether it was started in
//! one of Tervin's panes (spec 040 Part A, `specs/040-gated-control-surface/replan-part-a.md`).
//!
//! The socket's file modes prove the caller runs as this user and nothing else. Under the
//! default access mode the socket answers only a process whose parent chain, as it is when the
//! request arrives, passes a pane's child as Tervin recorded it when it spawned the pane: its id
//! and its start time, so a dead pane's id held by another process does not match.
//!
//! That is a narrowing and not a boundary against a program already running as the user, which
//! can type into a pane or edit what a pane's shell reads at startup. And the peer id names the
//! last process to use the connection, so a connection two processes share is judged by
//! whichever used it last. `TERVIN_PANE` is never read: any process can set it.

use terminal_core::process::{ChildProcess, Lineage};

/// Most parents a walk reads before it gives up. A login shell, a multiplexer and a build tool
/// nest a dozen deep at most; the bound is for a chain made long on purpose.
pub const MAX_ANCESTRY: usize = 64;

/// What the walk established about a caller, and no more than that.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Origin {
    /// The chain passed this pane's child, matched by id and start time.
    Descended { pane_id: String },
    /// The chain reached launchd without passing a pane whose child Tervin recorded.
    /// `unrecorded` counts the panes whose child Tervin could not read, any of which a caller
    /// started there would read as this too.
    NotTraced { unrecorded: usize },
    /// Something the walk needed could not be read.
    CouldNotEstablish { reason: String },
}

/// One pane and its child as Tervin recorded it when it spawned the pane, if it could.
pub type PaneChild = (String, Option<ChildProcess>);

/// Judge the caller on a connection.
///
/// `peer` asks the socket who used it last, `read` asks the kernel for a process and its
/// parent, and `panes` lists the recorded pane children. Each is read in the order the review
/// asked for: the caller, then the caller's process, then the panes, then the walk, then the
/// caller and its process again. The last read is what stops a request left by a client that
/// has since gone from being judged as whoever holds its id now.
pub fn judge(
    peer: &dyn Fn() -> Result<u32, String>,
    read: &dyn Fn(u32) -> Option<Lineage>,
    panes: &dyn Fn() -> Result<Vec<PaneChild>, String>,
) -> Origin {
    let could_not = |reason: &str| Origin::CouldNotEstablish {
        reason: reason.to_string(),
    };
    let pid = match peer() {
        Ok(pid) => pid,
        Err(reason) => return Origin::CouldNotEstablish { reason },
    };
    let Some(first) = read(pid) else {
        return could_not("the calling process could not be read");
    };
    let panes = match panes() {
        Ok(panes) => panes,
        Err(reason) => return Origin::CouldNotEstablish { reason },
    };
    let origin = walk(first, read, &panes);
    // The connection must still name the process the walk began at, and that process must be
    // the same one: a client that left is gone from the connection, or its id now names a
    // process that started at another time.
    if peer().ok() != Some(pid) || read(pid) != Some(first) {
        return could_not(
            "the process on the connection changed, or could not be read again, while it was \
             checked",
        );
    }
    origin
}

fn walk(first: Lineage, read: &dyn Fn(u32) -> Option<Lineage>, panes: &[PaneChild]) -> Origin {
    let mut at = first;
    for _ in 0..MAX_ANCESTRY {
        if let Some((pane_id, _)) = panes.iter().find(|(_, child)| *child == Some(at.process)) {
            return Origin::Descended {
                pane_id: pane_id.clone(),
            };
        }
        // Its parent is whoever attached to it, so the chain above says nothing about where it
        // started (round 1's debugger case). A pane's own process is matched above by identity.
        if at.traced {
            return Origin::CouldNotEstablish {
                reason: format!(
                    "process {} in its parent chain is being debugged, so its parent is its \
                     debugger",
                    at.process.pid
                ),
            };
        }
        let parent = at.parent;
        if parent <= 1 {
            return Origin::NotTraced {
                unrecorded: panes.iter().filter(|(_, child)| child.is_none()).count(),
            };
        }
        let Some(next) = read(parent) else {
            return Origin::CouldNotEstablish {
                reason: format!("process {parent}, a parent of the caller, could not be read"),
            };
        };
        // A parent that exits reparents its child at once, so a parent id reused before it was
        // read shows here as a changed parent.
        if read(at.process.pid) != Some(at) {
            return Origin::CouldNotEstablish {
                reason: "the caller's parent chain changed while it was read".to_string(),
            };
        }
        at = next;
    }
    Origin::CouldNotEstablish {
        reason: format!("its parent chain is longer than {MAX_ANCESTRY} processes"),
    }
}

/// The id of the process that last used the connection on `fd`, from the kernel.
///
/// `LOCAL_PEERPID` and not tokio's `peer_cred()`, which asks `LOCAL_PEEREPID`, the id a
/// delegated socket can claim to act for: the question is which process holds the connection.
/// It fails once the endpoint is no longer connected; an endpoint stays connected while any
/// descriptor for it exists, in another process or in flight in a message.
#[cfg(target_os = "macos")]
pub fn peer_pid(fd: std::os::fd::RawFd) -> Result<u32, String> {
    let mut pid: libc::pid_t = 0;
    let mut len = std::mem::size_of::<libc::pid_t>() as libc::socklen_t;
    // SAFETY: `pid` is a `pid_t` and `len` its size, which is what `LOCAL_PEERPID` writes.
    let rc = unsafe {
        libc::getsockopt(
            fd,
            libc::SOL_LOCAL,
            libc::LOCAL_PEERPID,
            (&mut pid as *mut libc::pid_t).cast(),
            &mut len,
        )
    };
    if rc != 0 {
        let e = std::io::Error::last_os_error();
        return Err(format!(
            "the connection has no process on its other end ({e})"
        ));
    }
    u32::try_from(pid).map_err(|_| "the connection named no process".to_string())
}

#[cfg(not(target_os = "macos"))]
pub fn peer_pid(_fd: std::os::fd::RawFd) -> Result<u32, String> {
    Err("this platform does not say which process is on the other end".to_string())
}

/// A process's audit token, as the kernel stamps it on a message it carries: among its words
/// the process id (the sixth) and that id's version (the eighth), which a reused id does not
/// share.
pub type AuditToken = [u32; 8];

/// The id of the process that sent a message stamped `token`, while that process still holds
/// it. An Apple event has no connection to ask again, so this is what the walk asks before and
/// after it: a sender that exited, its id since given to another process, fails here.
#[cfg(target_os = "macos")]
pub fn token_pid(token: &AuditToken) -> Result<u32, String> {
    extern "C" {
        // libproc: looks the process up by the token's id and fails unless its id version is
        // the token's.
        fn proc_pidpath_audittoken(
            token: *mut AuditToken,
            buffer: *mut libc::c_void,
            size: u32,
        ) -> libc::c_int;
    }
    let mut token = *token;
    let mut path = [0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    // SAFETY: `token` is the 32-byte `audit_token_t` the call reads, and `path` a buffer of
    // the size passed.
    let wrote =
        unsafe { proc_pidpath_audittoken(&mut token, path.as_mut_ptr().cast(), path.len() as u32) };
    if wrote <= 0 {
        return Err("the program that sent the Apple event is no longer running".to_string());
    }
    Ok(token[5])
}

#[cfg(not(target_os = "macos"))]
pub fn token_pid(_token: &AuditToken) -> Result<u32, String> {
    Err("this platform does not say which process sent the event".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    fn p(pid: u32, started: u64) -> ChildProcess {
        ChildProcess {
            pid,
            started_sec: started,
            started_usec: 0,
        }
    }

    fn l(pid: u32, started: u64, parent: u32) -> Lineage {
        Lineage {
            process: p(pid, started),
            parent,
            traced: false,
        }
    }

    /// A process table: pid to its lineage.
    fn table(rows: &[(u32, u64, u32)]) -> HashMap<u32, Lineage> {
        rows.iter()
            .map(|&(pid, started, parent)| (pid, l(pid, started, parent)))
            .collect()
    }

    fn judged(peer: u32, processes: &HashMap<u32, Lineage>, panes: Vec<PaneChild>) -> Origin {
        judge(&|| Ok(peer), &|pid| processes.get(&pid).copied(), &|| {
            Ok(panes.clone())
        })
    }

    #[test]
    fn a_process_whose_parent_chain_reaches_a_recorded_pane_child_is_descended() {
        // caller 300 <- 200 <- pane child 100 <- tervin 50 <- launchd
        let t = table(&[(300, 30, 200), (200, 20, 100), (100, 10, 50), (50, 5, 1)]);
        let origin = judged(300, &t, vec![("pane-a".into(), Some(p(100, 10)))]);
        assert_eq!(
            origin,
            Origin::Descended {
                pane_id: "pane-a".into()
            }
        );
    }

    #[test]
    fn a_chain_that_ends_at_launchd_is_not_traced() {
        let t = table(&[(300, 30, 200), (200, 20, 1)]);
        let origin = judged(
            300,
            &t,
            vec![("pane-a".into(), Some(p(100, 10))), ("pane-b".into(), None)],
        );
        // The pane whose child was never read is counted, so the refusal can say so.
        assert_eq!(origin, Origin::NotTraced { unrecorded: 1 });
    }

    #[test]
    fn a_recorded_child_whose_start_time_differs_is_not_matched() {
        // Pane child 100 died; another process holds id 100 now, started later.
        let t = table(&[(300, 30, 100), (100, 25, 1)]);
        let origin = judged(300, &t, vec![("pane-a".into(), Some(p(100, 10)))]);
        assert_eq!(origin, Origin::NotTraced { unrecorded: 0 });
    }

    #[test]
    fn an_unreadable_parent_could_not_be_established_and_is_never_not_allowed() {
        // 200 belongs to another user: proc_pidinfo answers EPERM.
        let t = table(&[(300, 30, 200)]);
        match judged(300, &t, vec![("pane-a".into(), Some(p(100, 10)))]) {
            Origin::CouldNotEstablish { reason } => assert!(reason.contains("200"), "{reason}"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn the_walk_stops_at_its_bound() {
        // A chain of 100 processes, each the child of the next.
        let rows: Vec<(u32, u64, u32)> = (1000..1100).map(|pid| (pid, 1, pid + 1)).collect();
        let t = table(&rows);
        match judged(1000, &t, vec![]) {
            Origin::CouldNotEstablish { reason } => assert!(reason.contains("64"), "{reason}"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_parent_that_changed_during_the_walk_could_not_be_established() {
        // 300's parent reads as 200, then 300 is read again with launchd as its parent: 200
        // exited between the reads and its id may now be anyone's.
        let reads = RefCell::new(0);
        let origin = judge(
            &|| Ok(300),
            &|pid| match pid {
                300 => {
                    *reads.borrow_mut() += 1;
                    Some(l(300, 30, if *reads.borrow() <= 1 { 200 } else { 1 }))
                }
                200 => Some(l(200, 20, 100)),
                100 => Some(l(100, 10, 1)),
                _ => None,
            },
            &|| Ok(vec![("pane-a".into(), Some(p(100, 10)))]),
        );
        assert!(
            matches!(origin, Origin::CouldNotEstablish { .. }),
            "{origin:?}"
        );
    }

    #[test]
    fn a_caller_gone_from_the_connection_after_the_walk_is_not_answered() {
        // The client wrote and exited: the connection answers the walk's first read and not
        // the one after it.
        let asked = RefCell::new(0);
        let t = table(&[(300, 30, 100), (100, 10, 1)]);
        let origin = judge(
            &|| {
                *asked.borrow_mut() += 1;
                if *asked.borrow() == 1 {
                    Ok(300)
                } else {
                    Err("the connection has no process on its other end".into())
                }
            },
            &|pid| t.get(&pid).copied(),
            &|| Ok(vec![("pane-a".into(), Some(p(100, 10)))]),
        );
        assert!(
            matches!(&origin, Origin::CouldNotEstablish { reason } if reason.contains("changed")),
            "{origin:?}"
        );
    }

    #[test]
    fn a_callers_id_reused_during_the_walk_is_not_answered() {
        // Round 3's P1: an outside client 300 (parent launchd) is read, exits, and a pane's
        // descendant takes id 300 before the walk reads it. The walk then sees the pane's
        // descendant, but the re-read of 300 names a process with another start time.
        let reads = RefCell::new(0);
        let origin = judge(
            &|| Ok(300),
            &|pid| match pid {
                300 => {
                    *reads.borrow_mut() += 1;
                    if *reads.borrow() == 1 {
                        Some(l(300, 30, 1))
                    } else {
                        Some(l(300, 99, 100))
                    }
                }
                100 => Some(l(100, 10, 1)),
                _ => None,
            },
            &|| Ok(vec![("pane-a".into(), Some(p(100, 10)))]),
        );
        assert!(
            matches!(&origin, Origin::CouldNotEstablish { reason } if reason.contains("changed")),
            "{origin:?}"
        );
    }

    #[test]
    fn a_process_a_debugger_in_a_pane_adopted_is_not_traced_through_it() {
        // An outside process 300 is attached to by a debugger 200 started in a pane: its
        // parent now reads as the debugger, whose chain reaches the pane child.
        let mut t = table(&[(300, 30, 200), (200, 20, 100), (100, 10, 1)]);
        t.get_mut(&300).expect("in the table").traced = true;
        let origin = judged(300, &t, vec![("pane-a".into(), Some(p(100, 10)))]);
        assert!(
            matches!(&origin, Origin::CouldNotEstablish { reason } if reason.contains("debugged")),
            "{origin:?}"
        );
    }

    #[test]
    fn panes_that_cannot_be_listed_could_not_be_established() {
        let t = table(&[(300, 30, 1)]);
        let origin = judge(&|| Ok(300), &|pid| t.get(&pid).copied(), &|| {
            Err("Tervin's daemon did not list its panes".into())
        });
        assert!(
            matches!(&origin, Origin::CouldNotEstablish { reason } if reason.contains("daemon")),
            "{origin:?}"
        );
    }

    #[test]
    fn a_connected_peer_is_this_process_and_a_closed_peer_has_no_process() {
        use std::os::fd::AsRawFd;
        let (a, b) = std::os::unix::net::UnixStream::pair().expect("a socket pair");
        assert_eq!(peer_pid(a.as_raw_fd()), Ok(std::process::id()));
        drop(b);
        assert!(peer_pid(a.as_raw_fd()).is_err());
    }

    /// This process's own audit token, as the kernel stamps it on a socket it connects.
    fn my_token() -> AuditToken {
        use std::os::fd::AsRawFd;
        let (a, _b) = std::os::unix::net::UnixStream::pair().expect("a socket pair");
        let mut token: AuditToken = [0; 8];
        let mut len = std::mem::size_of::<AuditToken>() as libc::socklen_t;
        // SAFETY: `token` is 32 bytes and `len` says so, which is what `LOCAL_PEERTOKEN` writes.
        let rc = unsafe {
            libc::getsockopt(
                a.as_raw_fd(),
                libc::SOL_LOCAL,
                libc::LOCAL_PEERTOKEN,
                token.as_mut_ptr().cast(),
                &mut len,
            )
        };
        assert_eq!(rc, 0, "{}", std::io::Error::last_os_error());
        token
    }

    #[test]
    fn a_token_names_its_sender_only_while_that_process_holds_the_id() {
        let token = my_token();
        assert_eq!(token_pid(&token), Ok(std::process::id()));
        // The same id at another version is a process that has since gone.
        let mut gone = token;
        gone[7] = gone[7].wrapping_add(1);
        assert!(token_pid(&gone).is_err());
    }

    #[test]
    fn this_process_walks_to_launchd_through_the_real_kernel() {
        // The real reads, end to end: the test binary was not started in a recorded pane.
        let origin = judge(
            &|| Ok(std::process::id()),
            &terminal_core::process::read_lineage,
            &|| Ok(vec![]),
        );
        assert!(
            matches!(
                origin,
                Origin::NotTraced { .. } | Origin::CouldNotEstablish { .. }
            ),
            "{origin:?}"
        );
        // And a pane child recorded as this very process is matched on its first step.
        let me = terminal_core::process::read(std::process::id()).expect("this process");
        let origin = judge(
            &|| Ok(std::process::id()),
            &terminal_core::process::read_lineage,
            &|| Ok(vec![("pane-a".into(), Some(me))]),
        );
        assert_eq!(
            origin,
            Origin::Descended {
                pane_id: "pane-a".into()
            }
        );
    }
}
