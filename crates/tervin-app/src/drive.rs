//! The previews the main app opened, and which Thread, if any, the person let drive each.
//!
//! Spec 044 US1 and the security design's D8 and D9. A preview the person opens from the
//! window is this app's child, started with one end of a socket pair it inherits by number:
//! the channel has no path and no port, so no other process can find it, and a preview typed
//! at a prompt has none and is not listed here. A session is granted only by
//! [`Previews::grant_session`], which only the `drive_grant` command calls: no `ctl` verb,
//! MCP tool or other command starts or extends one.
//!
//! Sessions live in memory and end with the app. Nothing queues across an end: a message
//! is written only while its session stands, and the preview drops one from an older
//! session by its number.

use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Write};
use std::os::fd::AsRawFd;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::preview_control::{Message, Reply, Said, Told, LONGEST_WAIT};

/// Four previews at once. Each is a process of its own with WebKit's page, network and GPU
/// processes behind it: for a one-line page on macOS 27.2.1 (2026-12-16) the preview held
/// about 100 MB in a debug build and the three WebKit processes about 57 MB more, so four are
/// over 600 MB before any page is heavy. Four windows is also as many as a person can keep an
/// eye on beside the work (034 FR-009, D9).
pub const MOST_PREVIEWS: usize = 4;

/// A session nobody has used for this long is over: an agent that comes back half an hour
/// later is asked again, not let in on a grant the person may have forgotten (D9).
pub const IDLE_END: Duration = Duration::from_secs(30 * 60);

/// A session ends after this many actions, so a loop that has lost its way stops on its
/// own and the person is asked again (D9).
pub const MOST_ACTIONS: u32 = 500;

/// How long an action waits for the preview's answer: the longest `wait-for-text`, and a
/// little for the page to be asked.
const ANSWER_WAIT: Duration = Duration::from_secs(LONGEST_WAIT.as_secs() + 5);

/// One preview, as the window lists it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PreviewRow {
    pub id: u64,
    /// Host and port: never the path, where a page or a person may put a secret.
    pub address: String,
    pub driving: Option<Driver>,
    /// The preview's process, for the tests that close it as a person would.
    #[serde(skip)]
    pub pid: u32,
}

/// Who a session was granted to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Driver {
    pub thread_id: String,
    /// Tervin's own words for the Thread, the ones the preview's bar shows.
    pub name: String,
    pub session: u64,
}

struct Session {
    driver: Driver,
    last: Instant,
    actions: u32,
}

struct Open {
    address: String,
    pid: u32,
    channel: UnixStream,
    session: Option<Session>,
    /// What the preview said back, taken by one action at a time.
    said: Arc<Mutex<mpsc::Receiver<Reply>>>,
}

#[derive(Default)]
struct Shared {
    next_preview: u64,
    next_session: u64,
    open: BTreeMap<u64, Open>,
    /// Why each preview's last session ended, so the next action is told who stopped it.
    ended: HashMap<u64, String>,
}

/// Every preview this app opened and has not seen close.
pub struct Previews {
    exe: PathBuf,
    shared: Arc<Mutex<Shared>>,
}

fn lock(shared: &Mutex<Shared>) -> MutexGuard<'_, Shared> {
    shared.lock().unwrap_or_else(|e| e.into_inner())
}

fn send(channel: &mut UnixStream, told: &Told) -> std::io::Result<()> {
    let mut line = serde_json::to_vec(told).map_err(std::io::Error::other)?;
    line.push(b'\n');
    channel.write_all(&line)
}

impl Previews {
    /// `exe` is the `tervin` binary the previews are started from: this one, in the app.
    pub fn new(exe: PathBuf) -> Previews {
        Previews {
            exe,
            shared: Arc::default(),
        }
    }

    /// Open a preview on what the person typed, as this app's child.
    pub fn open(&self, typed: &str) -> Result<PreviewRow, String> {
        self.open_with(typed, Stdio::inherit())
    }

    /// [`Self::open`], with the preview's stderr sent where the caller says.
    pub fn open_with(&self, typed: &str, stderr: Stdio) -> Result<PreviewRow, String> {
        let url = crate::preview::address(typed)?;
        let site = crate::preview::Site::of(&url).ok_or("that address is not on this machine")?;
        let mut shared = lock(&self.shared);
        if shared.open.len() >= MOST_PREVIEWS {
            return Err(format!(
                "{MOST_PREVIEWS} previews are open, the most Tervin keeps at once. Close one first."
            ));
        }
        let (ours, theirs) =
            UnixStream::pair().map_err(|e| format!("could not make the channel: {e}"))?;
        let fd = theirs.as_raw_fd();
        let mut command = Command::new(&self.exe);
        command
            .args([
                crate::cli::WORD_PREVIEW,
                crate::cli::VERB_PREVIEW_OPEN,
                url.as_str(),
                crate::cli::CONTROL_FD_FLAG,
                &fd.to_string(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(stderr);
        // SAFETY: only `fcntl`, `getdtablesize` and `close` between fork and exec, all
        // async-signal-safe.
        unsafe {
            command.pre_exec(move || {
                // The child's end is the one descriptor it inherits on purpose. Any other a
                // library left inheritable is closed, so the preview holds nothing of the
                // app's; std's own are close-on-exec and are left for exec to close.
                if libc::fcntl(fd, libc::F_SETFD, 0) == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                for other in 3..libc::getdtablesize() {
                    let flags = libc::fcntl(other, libc::F_GETFD);
                    if other != fd && flags != -1 && flags & libc::FD_CLOEXEC == 0 {
                        libc::close(other);
                    }
                }
                Ok(())
            });
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("could not start the preview: {e}"))?;
        drop(theirs);

        let reading = match ours.try_clone() {
            Ok(reading) => reading,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("could not read the channel: {e}"));
            }
        };
        let id = shared.next_preview;
        shared.next_preview += 1;
        let (tell, said) = mpsc::channel();
        let pid = child.id();
        let open = Open {
            address: site.to_string(),
            pid,
            channel: ours,
            session: None,
            said: Arc::new(Mutex::new(said)),
        };
        let listed = row(id, &open);
        shared.open.insert(id, open);
        drop(shared);

        let shared = Arc::clone(&self.shared);
        std::thread::spawn(move || {
            for line in BufReader::new(reading).lines() {
                let Ok(line) = line else { break };
                let Ok(said) = serde_json::from_str::<Said>(&line) else {
                    eprintln!("tervin: preview {id} said something unreadable");
                    continue;
                };
                let mut held = lock(&shared);
                let Some(open) = held.open.get_mut(&id) else {
                    break;
                };
                let now = open.session.as_ref().map(|s| s.driver.session);
                match said {
                    // A reply to a session that has ended answers nobody.
                    Said::Reply { session, reply } if now == Some(session) => {
                        let _ = tell.send(reply);
                    }
                    Said::StoppedHere { session } if now == Some(session) => {
                        open.session = None;
                        held.ended
                            .insert(id, "the person, in the preview".to_string());
                    }
                    _ => {}
                }
            }
            // The preview closed, or was closed: whatever was granted on it is over.
            let mut held = lock(&shared);
            if held
                .open
                .remove(&id)
                .is_some_and(|open| open.session.is_some())
            {
                held.ended.insert(id, "the preview was closed".to_string());
            }
            drop(held);
            let _ = child.wait();
        });
        Ok(listed)
    }

    /// Every preview open now, with who is driving each.
    pub fn list(&self) -> Vec<PreviewRow> {
        let shared = lock(&self.shared);
        shared
            .open
            .iter()
            .map(|(id, open)| row(*id, open))
            .collect()
    }

    /// Let one Thread drive one preview, until Stop, the preview closing, the Thread ending
    /// or the app exiting. The person's act, and only theirs: see this file's head.
    pub fn grant_session(
        &self,
        preview: u64,
        thread_id: &str,
        name: &str,
    ) -> Result<PreviewRow, String> {
        let mut shared = lock(&self.shared);
        if let Some(other) = shared.open.iter().find_map(|(id, open)| {
            open.session
                .as_ref()
                .filter(|s| s.driver.thread_id == thread_id && *id != preview)
        }) {
            return Err(format!(
                "{} is already driving another preview, and a Thread drives one at a time.",
                other.driver.name
            ));
        }
        let session = shared.next_session + 1;
        let open = shared
            .open
            .get_mut(&preview)
            .ok_or("That preview is not open.")?;
        if let Some(first) = &open.session {
            return Err(format!(
                "{} is driving this preview already. Stop it first.",
                first.driver.name
            ));
        }
        send(
            &mut open.channel,
            &Told {
                session,
                generation: None,
                message: Message::Driving {
                    by: Some(name.to_string()),
                },
            },
        )
        .map_err(|e| format!("The preview did not take it: {e}"))?;
        open.session = Some(Session {
            driver: Driver {
                thread_id: thread_id.to_string(),
                name: name.to_string(),
                session,
            },
            last: Instant::now(),
            actions: 0,
        });
        let listed = row(preview, open);
        shared.next_session = session;
        shared.ended.remove(&preview);
        Ok(listed)
    }

    /// End the session on a preview and close its window, so page script the agent set
    /// going ends with it (D9). `who` is said to the next action that tries.
    pub fn stop(&self, preview: u64, who: &str) -> Result<(), String> {
        let mut shared = lock(&self.shared);
        let open = shared
            .open
            .get_mut(&preview)
            .ok_or("That preview is not open.")?;
        let session = open
            .session
            .take()
            .ok_or("Nobody is driving that preview.")?;
        let _ = send(
            &mut open.channel,
            &Told {
                session: session.driver.session,
                generation: None,
                message: Message::Stop,
            },
        );
        // The message asks; this makes sure. The entry is still listed, so the reader has
        // not reaped the child and the number is still the preview's.
        unsafe {
            libc::kill(open.pid as libc::pid_t, libc::SIGTERM);
        }
        shared.ended.insert(preview, who.to_string());
        Ok(())
    }

    /// End the session a Thread holds, as when the Thread ends.
    pub fn end_for_thread(&self, thread_id: &str, why: &str) {
        let held: Vec<u64> = lock(&self.shared)
            .open
            .iter()
            .filter(|(_, open)| {
                open.session
                    .as_ref()
                    .is_some_and(|s| s.driver.thread_id == thread_id)
            })
            .map(|(id, _)| *id)
            .collect();
        for preview in held {
            let _ = self.stop(preview, why);
        }
    }

    /// Hand one message to a driven preview and wait for its answer.
    ///
    /// No agent reaches this yet: `browser-act` (044 T013) is to be its one caller, and it
    /// evaluates the action with Rules and writes the audit pair before calling it.
    pub fn act(
        &self,
        preview: u64,
        generation: Option<u64>,
        message: Message,
    ) -> Result<Reply, String> {
        let mut shared = lock(&self.shared);
        let ended = |shared: &Shared| match shared.ended.get(&preview) {
            Some(who) => format!("The session on that preview was ended by {who}."),
            None => "Nobody was let drive that preview.".to_string(),
        };
        let Some(open) = shared.open.get_mut(&preview) else {
            return Err(ended(&shared));
        };
        let Some(session) = open.session.as_mut() else {
            return Err(ended(&shared));
        };
        let over = if session.last.elapsed() > IDLE_END {
            Some(format!(
                "Tervin, after {} minutes with no action",
                IDLE_END.as_secs() / 60
            ))
        } else if session.actions >= MOST_ACTIONS {
            Some(format!("Tervin, after {MOST_ACTIONS} actions"))
        } else {
            None
        };
        if let Some(why) = over {
            drop(shared);
            let _ = self.stop(preview, &why);
            return Err(format!("The session on that preview was ended by {why}."));
        }
        session.last = Instant::now();
        session.actions += 1;
        let number = session.driver.session;
        let said = Arc::clone(&open.said);
        // One action at a time on a preview, so an answer belongs to the message before it.
        let said = said.lock().unwrap_or_else(|e| e.into_inner());
        while said.try_recv().is_ok() {}
        send(
            &mut open.channel,
            &Told {
                session: number,
                generation,
                message,
            },
        )
        .map_err(|e| format!("The preview did not take it: {e}"))?;
        drop(shared);
        Ok(said.recv_timeout(ANSWER_WAIT).unwrap_or(Reply::TimedOut))
    }
}

/// The app's end of every channel closes with it, so each preview is told at once that
/// nothing can drive it now, and says so; a process that ends does the same.
impl Drop for Previews {
    fn drop(&mut self) {
        for open in lock(&self.shared).open.values() {
            let _ = open.channel.shutdown(std::net::Shutdown::Both);
        }
    }
}

fn row(id: u64, open: &Open) -> PreviewRow {
    PreviewRow {
        id,
        address: open.address.clone(),
        driving: open.session.as_ref().map(|s| s.driver.clone()),
        pid: open.pid,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A stand-in for `tervin` that holds the channel open and does nothing.
    fn sleeper() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("tervin");
        std::fs::write(&exe, "#!/bin/sh\nexec sleep 30\n").unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        (dir, exe)
    }

    fn close(row: &PreviewRow) {
        unsafe { libc::kill(row.pid as libc::pid_t, libc::SIGKILL) };
    }

    #[test]
    fn at_most_four_previews_are_open_at_once() {
        let (_dir, exe) = sleeper();
        let previews = Previews::new(exe);
        let opened: Vec<PreviewRow> = (0..MOST_PREVIEWS)
            .map(|_| previews.open_with("3000", Stdio::null()).unwrap())
            .collect();
        let fifth = previews.open_with("3000", Stdio::null()).unwrap_err();
        assert!(fifth.starts_with("4 previews are open"), "{fifth}");
        opened.iter().for_each(close);
        // A closed one makes room again.
        let end = Instant::now() + Duration::from_secs(10);
        while previews.list().len() == MOST_PREVIEWS {
            assert!(Instant::now() < end, "the closed previews stayed listed");
            std::thread::sleep(Duration::from_millis(20));
        }
        close(&previews.open_with("3000", Stdio::null()).unwrap());
    }

    #[test]
    fn an_address_off_this_machine_starts_nothing() {
        let (_dir, exe) = sleeper();
        let previews = Previews::new(exe);
        assert!(previews
            .open_with("https://example.com", Stdio::null())
            .is_err());
        assert!(previews.list().is_empty());
    }
}
