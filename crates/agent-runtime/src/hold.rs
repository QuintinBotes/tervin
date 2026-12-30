//! Reaching the process that holds an agent's pipes, so the agent can outlive the window
//! (issue #911, `specs/056-thread-survives-window`).
//!
//! The process is [`crate::holder`]. This is its protocol, the window's end of it, and what
//! both read about the process on the other end of the socket. Neither side names an agent:
//! what crosses is lines to write, bytes that were printed, and a state the holder keeps
//! without reading.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::unix::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::UnixStream;
use tokio::sync::{mpsc, oneshot, watch};

use crate::isolation::{read_start, KernelRead};

/// The holder's own protocol, apart from the pane daemon's so neither refuses the other's.
///
/// A holder is as old as the Tervin that started it, so a newer build has to speak to it as it is
/// (`specs/held-update-911/plan.md`). What any build may rely on, whatever this number says:
/// `Hello`, `Stop`, and the fields of `Welcome`, `Exited` and `Refused` as they are here.
/// They gain fields and never lose or change one, and a field a reader does not know is ignored.
/// Every other message is spoken only at the number both sides know: adding or changing one raises
/// it, and this side goes on speaking each older one from [`OLDEST`].
///
/// 1 gave an agent back to its own build alone. 2 gives it to any build that speaks 2, which reads
/// what was left with the agent before it takes it, so one that cannot has changed nothing.
pub const PROTOCOL: u32 = 2;

/// The oldest holder this build can go on with. An older one can still be looked at and stopped.
const OLDEST: u32 = 2;

/// The form of what an agent is handed over with: `[the adapter's state, the host's]`.
///
/// A new field needs no new number: give it a default, so what an older build left is read, and
/// [`read_whole`] has that older build refuse one it does not know. Raise it where a field changes its meaning
/// or goes, and go on reading the ones before: `tests/fixtures/held_state_1.json` in `tervin-app`
/// is what a build of today leaves with a Codex, `held_claude_state_1.json` with a Claude Code, and
/// both stay readable.
pub const STATE: u32 = 1;

/// Whether an agent can be held here. Who is on the other end of a socket is read the way
/// macOS answers it, and a holder that cannot tell refuses everyone.
pub const SUPPORTED: bool = cfg!(target_os = "macos");

/// Why no agent is held anywhere else, and what to do.
pub(crate) const ONLY_MACOS: &str = "Tervin can keep an agent running only on macOS, where it can \
    tell which program asks for it. Resume the Thread when you open Tervin again.";

/// How long an agent runs with no Tervin attached before its holder ends it (Q2).
pub const UNATTENDED: Duration = Duration::from_secs(24 * 60 * 60);

/// The longest frame. A handed-over state holds the output of commands still running, and a
/// longer one is refused, which ends the agent rather than cutting what it said.
pub(crate) const MAX_FRAME: usize = 64 * 1024 * 1024;

/// The summary of the one event that says a holder is gone, which the app tells it by:
/// `Disconnected` alone is also what a runtime closing its own session becomes.
pub const LOST: &str = "Tervin lost the process holding this agent and did not see the agent end.";

/// How long the holder has to say its agent started: a process start on a loaded machine.
const READY: Duration = Duration::from_secs(15);

/// How long the holder has to answer a question about itself. It reads no disk to do it.
const ANSWER: Duration = Duration::from_secs(5);

const CONTROL: u8 = 0;
const OUTPUT: u8 = 1;

/// A process, told from a later one with the same id by when it started. In every record and every
/// `Welcome`, so its fields are these for good.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Process {
    pub pid: u32,
    pub start_sec: u64,
    pub start_usec: u64,
}

/// What a recorded process is now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Now {
    Running,
    Gone,
    /// Never read as gone, and why it could not be told.
    Unknown(String),
}

impl Process {
    pub fn read(pid: u32) -> Result<Self, String> {
        match read_start(pid) {
            Ok((start_sec, start_usec)) => Ok(Self {
                pid,
                start_sec,
                start_usec,
            }),
            Err(KernelRead::Refused(why)) => Err(why),
            Err(_) => Err(format!("process {pid} is not running")),
        }
    }

    pub fn now(&self) -> Now {
        match read_start(self.pid) {
            Ok(at) if at == (self.start_sec, self.start_usec) => Now::Running,
            Err(KernelRead::Refused(why)) => Now::Unknown(why),
            _ => Now::Gone,
        }
    }
}

/// Whether a state can be read whole, or what in it cannot.
pub type Reads = fn(&Value) -> Result<(), String>;

/// Where one agent's holder is, and what starting one needs.
#[derive(Debug, Clone)]
pub struct Hold {
    /// The executable the holder runs, which is Tervin's own.
    pub tervin: PathBuf,
    /// The program allowed to attach: the one asking for the agent to be held.
    pub client: PathBuf,
    /// Which build of Tervin started it, which its holder says to anyone who looks.
    pub build: String,
    pub socket: PathBuf,
    /// How long the agent may run with nobody attached. See [`UNATTENDED`].
    pub unattended: Duration,
    /// The holder and the agent as they were recorded, which a [`take`] and a [`stop_unowned`]
    /// refuse any other for. `None` where nothing was recorded yet.
    pub recorded: Option<(Process, Process)>,
    /// Whether the host can read its own part of what was left with the agent, asked before
    /// anything goes on: an agent is not taken from a build whose state this one would lose.
    pub reads: Option<Reads>,
}

/// Beside the socket at `socket`: locked by its holder for its whole life, so that nobody has it
/// is an observation, and two holders never share a name.
pub fn lock_of(socket: &Path) -> PathBuf {
    socket.with_extension("lock")
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ToHolder {
    /// Look, and own nothing.
    Hello,
    /// Say what was left with the agent, and change nothing.
    Left,
    /// Become the owner.
    Take {
        /// The protocol it will be spoken to in. Absent in 1.
        #[serde(default)]
        protocol: u32,
        /// How often it had been taken when it was looked at. More by now is another Tervin that
        /// came and went, and what was read is no longer what is there.
        #[serde(default)]
        owners: u32,
    },
    Write {
        id: u64,
        line: String,
    },
    /// Everything before this byte was handled, so it need not be kept.
    Done {
        through: u64,
    },
    Detach {
        through: u64,
        /// Which [`STATE`] `state` is in.
        format: u32,
        state: Value,
    },
    /// End an agent nobody owns and keep what it printed and its ending for whoever takes it, as
    /// at the cap (#1034). A holder from before this message refuses it.
    End,
    /// The one message whose meaning no version may change: any build can end an agent.
    Stop,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FromHolder {
    Welcome(Welcome),
    Left {
        state: Value,
    },
    Taken {
        through: u64,
    },
    Wrote {
        id: u64,
    },
    WriteFailed {
        id: u64,
        reason: String,
    },
    /// Everything printed before this owner took the agent has been sent.
    CaughtUp,
    Detached,
    Exited(Ended),
    Refused {
        reason: String,
    },
}

/// What a holder says of itself to anyone allowed to look.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Welcome {
    pub protocol: u32,
    pub build: String,
    pub agent: Process,
    /// How many times the agent has been taken, the first launch included.
    pub owners: u32,
    /// The process that has it now.
    pub owned_by: Option<u32>,
    pub ended: Option<Ended>,
    /// Which [`STATE`] the agent was left in, once it was handed over.
    #[serde(default)]
    pub format: Option<u32>,
}

impl Welcome {
    /// Why this build cannot go on with the agent. It can still end it.
    pub fn out_of_reach(&self) -> Option<&'static str> {
        if self.protocol < OLDEST {
            Some(
                "Held by another build of Tervin, an older one, which gives an agent back to \
                 itself alone. That build can go on with it; this one can only stop it.",
            )
        } else if self.protocol > PROTOCOL || self.format.is_some_and(|f| !(1..=STATE).contains(&f))
        {
            Some(
                "Held by another build of Tervin, in a form this one does not know. That build can \
                 go on with it; this one can only stop it.",
            )
        } else {
            None
        }
    }
}

/// `value` as a `T`, refused if a `T` would leave any of it out: what another build wrote and
/// this one does not know is said, and not dropped.
pub fn read_whole<T: Serialize + serde::de::DeserializeOwned>(value: &Value) -> Result<T, String> {
    let read: T = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
    let again = serde_json::to_value(&read).map_err(|e| e.to_string())?;
    match left_out(value, &again) {
        Some(at) => Err(format!("this build does not know `{at}`")),
        None => Ok(read),
    }
}

/// Where `again` is without something `was` has. More in `again` is a default, which loses nothing.
fn left_out(was: &Value, again: &Value) -> Option<String> {
    let under = |name: String, (was, again): (&Value, Option<&Value>)| match again {
        Some(again) => left_out(was, again).map(|at| match at.is_empty() {
            true => name,
            false => format!("{name}.{at}"),
        }),
        None => Some(name),
    };
    match (was, again) {
        (Value::Object(was), Value::Object(again)) => was
            .iter()
            .find_map(|(key, value)| under(key.clone(), (value, again.get(key)))),
        (Value::Array(was), Value::Array(again)) if was.len() == again.len() => was
            .iter()
            .enumerate()
            .find_map(|(n, value)| under(n.to_string(), (value, again.get(n)))),
        _ => (was != again).then(String::new),
    }
}

/// How the agent ended, as its parent read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ended {
    pub code: Option<i32>,
    pub signal: Option<i32>,
    /// Milliseconds since the epoch.
    pub at: u64,
    /// Something in the agent's process group was still there when the holder last looked, or
    /// that could not be told.
    pub left: bool,
    /// Its output was still open, held by something it started, so what came after is not read.
    pub cut: bool,
    /// Whether no Tervin was attached when it ended.
    pub unattended: bool,
}

impl Ended {
    pub fn describe(&self) -> String {
        match (self.code, self.signal) {
            (Some(code), _) => format!("exit status: {code}"),
            (None, Some(signal)) => format!("signal: {signal}"),
            (None, None) => "its status could not be read".into(),
        }
    }
}

/// The first line on a holder's stdout.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Ready {
    Agent(Process),
    Failed { not_found: bool, message: String },
}

/// One thing the agent printed, or the point where what it printed unattended ends.
#[derive(Debug)]
pub enum Piece {
    Out {
        offset: u64,
        at: u64,
        bytes: Vec<u8>,
    },
    CaughtUp,
    Err(Vec<u8>),
}

/// How a link ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum End {
    Exited(Ended),
    /// The holder is gone and said nothing of the agent.
    Lost,
}

impl End {
    /// Whether the agent is known to have ended, with everything in its process group.
    pub(crate) fn reaped(&self, agent: &Process) -> Result<(), String> {
        match self {
            Self::Exited(ended) if ended.left => Err(format!(
                "the agent ended, and something it started (process group {}) is still running or could not be checked",
                agent.pid
            )),
            Self::Exited(_) => Ok(()),
            Self::Lost => Err(LOST.into()),
        }
    }
}

pub(crate) fn control(message: &impl Serialize) -> io::Result<Vec<u8>> {
    let json = serde_json::to_vec(message)?;
    framed(CONTROL, &[&json])
}

pub(crate) fn output(stream: u8, offset: u64, at: u64, bytes: &[u8]) -> io::Result<Vec<u8>> {
    let head = [&[stream][..], &offset.to_be_bytes(), &at.to_be_bytes()].concat();
    framed(OUTPUT, &[&head, bytes])
}

fn framed(kind: u8, parts: &[&[u8]]) -> io::Result<Vec<u8>> {
    let len = 1 + parts.iter().map(|p| p.len()).sum::<usize>();
    let head = u32::try_from(len)
        .ok()
        .filter(|_| len <= MAX_FRAME)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "a message is too long"))?;
    let mut frame = Vec::with_capacity(4 + len);
    frame.extend_from_slice(&head.to_be_bytes());
    frame.push(kind);
    for part in parts {
        frame.extend_from_slice(part);
    }
    Ok(frame)
}

/// The length a frame's first four bytes say, refused past [`MAX_FRAME`].
pub(crate) fn frame_len(head: [u8; 4]) -> io::Result<usize> {
    let len = u32::from_be_bytes(head) as usize;
    if (1..=MAX_FRAME).contains(&len) {
        Ok(len)
    } else {
        Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "not a holder's message",
        ))
    }
}

/// A control message, or `None` for a frame of another kind.
pub(crate) fn read_control<T: serde::de::DeserializeOwned>(frame: &[u8]) -> Option<T> {
    match frame.split_first() {
        Some((&CONTROL, json)) => serde_json::from_slice(json).ok(),
        _ => None,
    }
}

enum Frame {
    Control(FromHolder),
    Piece(Piece),
}

async fn read_frame(from: &mut OwnedReadHalf) -> io::Result<Frame> {
    let bad = || io::Error::new(io::ErrorKind::InvalidData, "not a holder's message");
    let mut head = [0; 4];
    from.read_exact(&mut head).await?;
    let mut frame = vec![0; frame_len(head)?];
    from.read_exact(&mut frame).await?;
    if frame[0] != OUTPUT {
        return read_control(&frame).map(Frame::Control).ok_or_else(bad);
    }
    let number = |at: usize| -> Option<u64> {
        Some(u64::from_be_bytes(frame.get(at..at + 8)?.try_into().ok()?))
    };
    let (Some(stream), Some(offset), Some(at)) = (frame.get(1).copied(), number(2), number(10))
    else {
        return Err(bad());
    };
    let bytes = frame.split_off(18);
    Ok(Frame::Piece(match stream {
        0 => Piece::Out { offset, at, bytes },
        _ => Piece::Err(bytes),
    }))
}

// ------------------------------------------------------------------- who is on the socket

/// Whether the holder that answers at `socket` is there, by the lock it has for its whole life.
/// Taking it for a moment is no harm: a holder takes it before it starts its agent.
pub(crate) fn is_there(socket: &Path) -> bool {
    std::fs::File::open(lock_of(socket)).is_ok_and(|lock| {
        matches!(
            lock.try_lock_shared(),
            Err(std::fs::TryLockError::WouldBlock)
        )
    })
}

/// The process on the other end of `fd`, refused unless it runs `program` and nothing it
/// descends from is `agent`. **This narrows who may attach and is not a boundary**: a program
/// running as the same person can still get inside Tervin's own (spec 056, D5).
#[cfg(target_os = "macos")]
pub(crate) fn check_peer(
    fd: std::os::fd::RawFd,
    program: &Path,
    agent: Option<u32>,
) -> Result<u32, String> {
    let (pid, token) = peer(fd)?;
    if program_of(token)? != program {
        return Err(format!("process {pid} is not Tervin"));
    }
    if descends(pid, agent)? {
        return Err(format!("process {pid} was started by the agent"));
    }
    Ok(pid)
}

/// Whether process `pid` is `agent` or was started by it, however far up.
#[cfg(target_os = "macos")]
fn descends(pid: u32, agent: Option<u32>) -> Result<bool, String> {
    let mut at = pid;
    // Far more parents than any real chain has; a longer one is a loop in what was read.
    for _ in 0..64 {
        if Some(at) == agent {
            return Ok(true);
        }
        if at <= 1 {
            return Ok(false);
        }
        at = parent(at)?;
    }
    Err(format!("the parents of process {pid} could not be read"))
}

/// Whether the process on the other end of `fd` runs `program` and was started by `agent`.
#[cfg(target_os = "macos")]
pub(crate) fn is_from(fd: std::os::fd::RawFd, program: &Path, agent: u32) -> Result<bool, String> {
    let (pid, token) = peer(fd)?;
    Ok(program_of(token)? == program && descends(pid, Some(agent))?)
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn is_from(_: std::os::fd::RawFd, _: &Path, _: u32) -> Result<bool, String> {
    Ok(false)
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn check_peer(
    _fd: std::os::fd::RawFd,
    _program: &Path,
    _agent: Option<u32>,
) -> Result<u32, String> {
    Err("this platform does not say which program is on the other end".into())
}

/// The peer's process id and its audit token, which a reused id does not share.
#[cfg(target_os = "macos")]
fn peer(fd: std::os::fd::RawFd) -> Result<(u32, [u32; 8]), String> {
    /// `LOCAL_PEERTOKEN` in XNU's `sys/un.h`, which `libc` does not carry.
    const LOCAL_PEERTOKEN: libc::c_int = 0x006;
    let mut token = [0u32; 8];
    let mut len = std::mem::size_of_val(&token) as libc::socklen_t;
    // SAFETY: `token` is the 32-byte `audit_token_t` the option writes and `len` its size.
    let got = unsafe {
        libc::getsockopt(
            fd,
            libc::SOL_LOCAL,
            LOCAL_PEERTOKEN,
            token.as_mut_ptr().cast(),
            &mut len,
        )
    };
    if got != 0 || len as usize != std::mem::size_of_val(&token) {
        return Err(format!(
            "the process on the other end could not be read: {}",
            io::Error::last_os_error()
        ));
    }
    Ok((token[5], token))
}

#[cfg(not(target_os = "macos"))]
fn peer(_fd: std::os::fd::RawFd) -> Result<(u32, [u32; 8]), String> {
    Err("this platform does not say which process is on the other end".into())
}

/// Where the program of the process with `token` is now, which is nowhere once its file is gone.
#[cfg(target_os = "macos")]
fn program_of(mut token: [u32; 8]) -> Result<PathBuf, String> {
    extern "C" {
        fn proc_pidpath_audittoken(
            token: *mut [u32; 8],
            buffer: *mut libc::c_void,
            size: u32,
        ) -> libc::c_int;
    }
    let mut path = [0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    // SAFETY: `token` is an `audit_token_t` and `path` a buffer of the size passed.
    let wrote =
        unsafe { proc_pidpath_audittoken(&mut token, path.as_mut_ptr().cast(), path.len() as u32) };
    let len = usize::try_from(wrote).unwrap_or(0);
    if len == 0 {
        return Err("the program on the other end could not be read".into());
    }
    use std::os::unix::ffi::OsStrExt;
    Ok(PathBuf::from(std::ffi::OsStr::from_bytes(&path[..len])))
}

/// A process's parent. The short form, which the kernel answers for another user's process
/// too: `login`, above every shell in Terminal, is root's.
#[cfg(target_os = "macos")]
fn parent(pid: u32) -> Result<u32, String> {
    /// `PROC_PIDT_SHORTBSDINFO` in XNU's `sys/proc_info.h`, and the size of its answer.
    const SHORT_INFO: libc::c_int = 13;
    const WORDS: usize = 16;
    let size = (WORDS * 4) as libc::c_int;
    let mut info = [0u32; WORDS];
    // SAFETY: `info` is `proc_bsdshortinfo`'s 64 bytes, and the call writes at most `size`.
    let got = unsafe {
        libc::proc_pidinfo(
            pid as libc::c_int,
            SHORT_INFO,
            0,
            info.as_mut_ptr().cast(),
            size,
        )
    };
    if got != size || info[0] != pid {
        return Err(format!(
            "process {pid}, a parent of the caller, could not be read"
        ));
    }
    Ok(info[1])
}

// ------------------------------------------------------------------------- the window's end

/// Start a holder for `command`'s agent and wait until it says the agent runs. `Err(None)` is
/// an agent program that was not found.
pub async fn start(
    hold: &Hold,
    env: &[(String, String)],
    cwd: &str,
    program: &str,
    args: &[String],
) -> Result<Process, Option<String>> {
    let said = |e: io::Error| {
        Some(format!(
            "Tervin could not start the process that holds it: {e}"
        ))
    };
    let mut command = tokio::process::Command::new(&hold.tervin);
    // On the holder as on the agent, which inherits them: no value of it crosses the socket.
    crate::runtime::apply_env(&mut command, env);
    command
        .arg(crate::holder::FLAG)
        .arg(&hold.socket)
        .arg(&hold.client)
        .arg(&hold.build)
        .arg(hold.unattended.as_millis().to_string())
        .arg(program)
        .args(args)
        .current_dir(cwd)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());
    // SAFETY: `setsid` is async-signal-safe, and the error holds an integer.
    unsafe {
        command.pre_exec(|| {
            // Its own session, so nothing that ends the window's ends it.
            if libc::setsid() == -1 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let mut child = command.spawn().map_err(said)?;
    let mut line = Vec::new();
    let ready = async {
        let mut out = child.stdout.take()?.take(64 * 1024);
        out.read_to_end(&mut line).await.ok()?;
        serde_json::from_slice::<Ready>(&line).ok()
    };
    match tokio::time::timeout(READY, ready).await {
        Ok(Some(Ready::Agent(agent))) => Ok(agent),
        Ok(Some(Ready::Failed {
            not_found: true, ..
        })) => Err(None),
        Ok(Some(Ready::Failed { message, .. })) => Err(Some(message)),
        _ => {
            let mut why = "the process that holds the agent did not say it started".to_string();
            if let Some(pid) = child.id() {
                // SAFETY: a signal to this process's own child, which is not reaped yet. The one
                // that lets it end its agent, which a kill would leave running.
                unsafe {
                    libc::kill(pid as libc::pid_t, libc::SIGTERM);
                }
                if tokio::time::timeout(ENDS, child.wait()).await.is_err() {
                    why.push_str(&format!(", and process {pid} did not end"));
                }
            }
            Err(Some(why))
        }
    }
}

const ANOTHER: &str = "another process answers for this agent than the one Tervin started";

/// Connect to the holder of `hold`. Which process it is, is told by its program until it is
/// written down, and by the process that was written down after that: an update moves or deletes
/// the file a running program came from, and the kernel then names another path for it, or none.
async fn connect(hold: &Hold) -> Result<(UnixStream, u32), String> {
    let stream = UnixStream::connect(&hold.socket)
        .await
        .map_err(|e| format!("the process holding the agent does not answer: {e}"))?;
    use std::os::fd::AsRawFd;
    let fd = stream.as_raw_fd();
    let pid = match &hold.recorded {
        Some((holder, _)) => {
            let (pid, _) = peer(fd)?;
            // Read after the connection was made, so the process that answered is the one that
            // runs.
            if pid != holder.pid || holder.now() != Now::Running {
                return Err(ANOTHER.into());
            }
            pid
        }
        None => {
            let tervin = (hold.tervin.canonicalize()).unwrap_or_else(|_| hold.tervin.clone());
            check_peer(fd, &tervin, None)?
        }
    };
    Ok((stream, pid))
}

/// Whether `agent` is the one that was recorded.
fn the_recorded_one(hold: &Hold, agent: &Process) -> Result<(), String> {
    match &hold.recorded {
        Some((_, holds)) if agent != holds => Err(ANOTHER.into()),
        _ => Ok(()),
    }
}

/// Ask a holder about itself, on a connection of its own that changes nothing when it goes.
/// Which process answered is part of the answer, for a caller that recorded one.
pub async fn look(hold: &Hold) -> Result<(u32, Welcome), String> {
    let asked = async {
        let (stream, pid) = connect(hold).await?;
        let (mut from, mut to) = stream.into_split();
        match ask(&mut from, &mut to, &ToHolder::Hello).await? {
            FromHolder::Welcome(welcome) => Ok((pid, welcome)),
            FromHolder::Refused { reason } => Err(reason),
            _ => Err("the process holding the agent answered something else".into()),
        }
    };
    tokio::time::timeout(ANSWER, asked)
        .await
        .unwrap_or_else(|_| Err("the process holding the agent did not answer".into()))
}

/// End an agent this Tervin does not own, whichever build holds it, and wait for the ending.
pub async fn stop_unowned(hold: &Hold) -> Result<Ended, String> {
    ended_by(hold, &ToHolder::Stop).await
}

/// End an agent nobody owns, and leave its holder there with what nobody has read yet.
pub async fn end_unread(hold: &Hold) -> Result<Ended, String> {
    ended_by(hold, &ToHolder::End).await
}

async fn ended_by(hold: &Hold, message: &ToHolder) -> Result<Ended, String> {
    let (stream, _) = connect(hold).await?;
    let (mut from, mut to) = stream.into_split();
    let answer = tokio::time::timeout(ENDS, async {
        match ask(&mut from, &mut to, &ToHolder::Hello).await? {
            FromHolder::Welcome(welcome) => the_recorded_one(hold, &welcome.agent)?,
            FromHolder::Refused { reason } => return Err(reason),
            _ => return Err("the process holding the agent answered something else".into()),
        }
        ask(&mut from, &mut to, message).await
    });
    match answer.await {
        Ok(Ok(FromHolder::Exited(ended))) => Ok(ended),
        Ok(Ok(FromHolder::Refused { reason })) | Ok(Err(reason)) => Err(reason),
        _ => Err("the process holding the agent did not say it ended".into()),
    }
}

/// Ends the agent of a take-back that was dropped before it was done.
pub(crate) struct EndOnDrop(pub Option<Arc<Link>>);

impl Drop for EndOnDrop {
    fn drop(&mut self) {
        if let Some(link) = &self.0 {
            link.stop();
        }
    }
}

/// The longest line read from a held agent (spec 056 D3). Half of what its holder keeps, so one
/// line can never fill that and stop the agent for good; a command's whole output, the longest
/// thing an agent puts on a line, is far below it.
pub(crate) const MOST_LINE: usize = 32 * 1024 * 1024;

/// How much an agent prints between two reports that it was handled, which is what lets its holder
/// forget it: small beside what the holder keeps, and not a message per line.
const TELL_EVERY: u64 = 256 * 1024;

/// Where the reader of a held agent stopped.
#[derive(Debug, Clone, Copy)]
pub(crate) struct ReadTo {
    /// The start of the first line it did not handle.
    pub through: u64,
    /// Inside a line past [`MOST_LINE`], whose rest is not read either.
    pub dropping: bool,
}

/// One thing read of a held agent.
pub(crate) enum Said {
    /// A line of its protocol, and when it was printed.
    Line { at: u64, text: String },
    /// A line past [`MOST_LINE`] began, which is not read.
    TooLong { at: u64 },
    /// What it wrote on stderr.
    Err(String),
    /// Everything printed before this window had the agent has been given.
    CaughtUp,
}

/// What a held agent prints, a line at a time.
pub(crate) struct Lines {
    pieces: mpsc::UnboundedReceiver<Piece>,
    link: Arc<Link>,
    /// The piece being divided, how much of it was, where it began and when it was printed.
    piece: Vec<u8>,
    divided: usize,
    offset: u64,
    at: u64,
    line: Vec<u8>,
    to: ReadTo,
    told: u64,
}

impl Lines {
    pub fn new(pieces: mpsc::UnboundedReceiver<Piece>, link: Arc<Link>, to: ReadTo) -> Self {
        Self {
            pieces,
            link,
            piece: Vec::new(),
            divided: 0,
            offset: to.through,
            at: 0,
            line: Vec::new(),
            told: to.through,
            to,
        }
    }

    /// Where the reader is once it has handled what it was given last. What is after that is sent
    /// again to whoever is next.
    pub fn to(&self) -> ReadTo {
        self.to
    }

    /// The next thing, and `None` once the agent's output is over. Asking for it says that the
    /// last was handled; a caller that stops waiting loses nothing.
    pub async fn next(&mut self) -> Option<Said> {
        loop {
            while let Some(part) = (self.piece[self.divided..])
                .split_inclusive(|b| *b == b'\n')
                .next()
            {
                let ends = part.ends_with(b"\n");
                let through = self.offset + (self.divided + part.len()) as u64;
                let long = self.to.dropping || self.line.len() + part.len() > MOST_LINE;
                if !long {
                    self.line.extend_from_slice(part);
                }
                self.divided += part.len();
                if long {
                    let began = !std::mem::replace(&mut self.to.dropping, !ends);
                    self.to.through = through;
                    self.line = Vec::new();
                    if began {
                        return Some(Said::TooLong { at: self.at });
                    }
                } else if ends {
                    self.to.through = through;
                    return Some(self.whole_line());
                }
            }
            if self.to.through - self.told >= TELL_EVERY {
                self.told = self.to.through;
                self.link.done(self.told);
            }
            match self.pieces.recv().await {
                Some(Piece::Out { offset, at, bytes }) => {
                    (self.piece, self.divided, self.offset, self.at) = (bytes, 0, offset, at);
                }
                Some(Piece::Err(bytes)) => {
                    return Some(Said::Err(String::from_utf8_lossy(&bytes).into_owned()))
                }
                Some(Piece::CaughtUp) => return Some(Said::CaughtUp),
                // Its last line, where it ended without finishing one.
                None if !self.line.is_empty() => return Some(self.whole_line()),
                None => return None,
            }
        }
    }

    fn whole_line(&mut self) -> Said {
        let text = String::from_utf8_lossy(&self.line).trim().to_string();
        self.line.clear();
        Said::Line { at: self.at, text }
    }
}

/// When a holder read something, as an event's time.
pub(crate) fn printed_at(ms: u64) -> Option<tervin_core::Timestamp> {
    tervin_core::Timestamp::from_timestamp_millis(i64::try_from(ms).ok()?)
}

/// Past the holder's own grace, its kill and its last look at the group.
pub const ENDS: Duration = Duration::from_secs(10);

async fn ask(
    from: &mut OwnedReadHalf,
    to: &mut OwnedWriteHalf,
    message: &ToHolder,
) -> Result<FromHolder, String> {
    let lost = |e: io::Error| format!("the process holding the agent went away: {e}");
    to.write_all(&control(message).map_err(lost)?)
        .await
        .map_err(lost)?;
    loop {
        if let Frame::Control(answer) = read_frame(from).await.map_err(lost)? {
            return Ok(answer);
        }
    }
}

type Waiting = Mutex<HashMap<u64, oneshot::Sender<Result<(), String>>>>;

/// The owner's connection to a holder.
pub struct Link {
    /// To the task that writes the socket, so a caller that is dropped never leaves half a
    /// message, and a holder that is not reading holds nobody up.
    to: mpsc::UnboundedSender<Vec<u8>>,
    next: AtomicU64,
    waiting: Arc<Waiting>,
    detached: watch::Receiver<Option<Result<(), String>>>,
    end: watch::Receiver<Option<End>>,
    pub agent: Process,
}

/// An agent this window now owns.
pub struct Taken {
    pub link: Arc<Link>,
    pub pieces: mpsc::UnboundedReceiver<Piece>,
    pub through: u64,
    pub state: Value,
}

/// Become the owner of a held agent, whatever was left with it.
pub async fn take(hold: &Hold) -> Result<Taken, String> {
    take_if(hold, |_| Ok(())).await.map(|(taken, ())| taken)
}

/// Become the owner of a held agent if `reads` can read what was left with it, which is asked
/// first: an owner cannot let go without a trace, so one that would have to is never made.
pub async fn take_if<T>(
    hold: &Hold,
    reads: impl FnOnce(&Value) -> Result<T, String>,
) -> Result<(Taken, T), String> {
    let taking = async {
        let (stream, _) = connect(hold).await?;
        let (mut from, mut to) = stream.into_split();
        let welcome = match ask(&mut from, &mut to, &ToHolder::Hello).await? {
            FromHolder::Welcome(welcome) => welcome,
            FromHolder::Refused { reason } => return Err(reason),
            _ => return Err("the process holding the agent answered something else".into()),
        };
        the_recorded_one(hold, &welcome.agent)?;
        if let Some(why) = welcome.out_of_reach() {
            return Err(why.into());
        }
        let state = match ask(&mut from, &mut to, &ToHolder::Left).await? {
            FromHolder::Left { state } => state,
            FromHolder::Refused { reason } => return Err(reason),
            _ => return Err("the process holding the agent answered something else".into()),
        };
        let read = reads(&state)
            .map_err(|e| format!("what was kept of this Thread could not be read: {e}"))?;
        let take = ToHolder::Take {
            // As it speaks, which is one this build knows.
            protocol: welcome.protocol,
            owners: welcome.owners,
        };
        match ask(&mut from, &mut to, &take).await? {
            FromHolder::Taken { through } => Ok((from, to, welcome.agent, through, state, read)),
            FromHolder::Refused { reason } => Err(reason),
            _ => Err("the process holding the agent answered something else".into()),
        }
    };
    let (mut from, mut socket, agent, through, state, read) = tokio::time::timeout(ANSWER, taking)
        .await
        .unwrap_or_else(|_| Err("the process holding the agent did not answer".into()))?;
    let (pieces_tx, pieces) = mpsc::unbounded_channel();
    let (detached_tx, detached) = watch::channel(None);
    let (to, mut frames) = mpsc::unbounded_channel::<Vec<u8>>();
    tokio::spawn(async move {
        while let Some(frame) = frames.recv().await {
            if socket.write_all(&frame).await.is_err() {
                return;
            }
        }
    });
    let (end_tx, end) = watch::channel(None);
    let waiting: Arc<Waiting> = Arc::default();
    let answers = waiting.clone();
    tokio::spawn(async move {
        let mut ended = End::Lost;
        while let Ok(frame) = read_frame(&mut from).await {
            match frame {
                Frame::Piece(piece) => {
                    let _ = pieces_tx.send(piece);
                }
                Frame::Control(FromHolder::CaughtUp) => {
                    let _ = pieces_tx.send(Piece::CaughtUp);
                }
                Frame::Control(FromHolder::Wrote { id }) => {
                    if let Some(tx) = answers.lock().remove(&id) {
                        let _ = tx.send(Ok(()));
                    }
                }
                Frame::Control(FromHolder::WriteFailed { id, reason }) => {
                    if let Some(tx) = answers.lock().remove(&id) {
                        let _ = tx.send(Err(reason));
                    }
                }
                Frame::Control(FromHolder::Detached) => {
                    let _ = detached_tx.send(Some(Ok(())));
                }
                Frame::Control(FromHolder::Exited(how)) => {
                    ended = End::Exited(how);
                    break;
                }
                // The only thing it refuses its owner is a message it could not take, and the only
                // one such a message can be is a hand-over.
                Frame::Control(FromHolder::Refused { reason }) => {
                    let _ = detached_tx.send(Some(Err(reason)));
                }
                Frame::Control(_) => {}
            }
        }
        // The output first, so its reader has the last line before anything hears of an end.
        drop(pieces_tx);
        let _ = end_tx.send(Some(ended));
        answers.lock().clear();
    });
    let taken = Taken {
        link: Arc::new(Link {
            to,
            next: AtomicU64::new(1),
            waiting,
            detached,
            end,
            agent,
        }),
        pieces,
        through,
        state,
    };
    Ok((taken, read))
}

impl Link {
    fn send(&self, message: &ToHolder) -> Result<(), String> {
        let frame = control(message).map_err(|e| e.to_string())?;
        let gone = "the process holding the agent went away";
        self.to.send(frame).map_err(|_| gone.into())
    }

    /// Returns once the bytes are in the agent's pipe.
    pub async fn write(&self, line: String) -> Result<(), String> {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        self.waiting.lock().insert(id, tx);
        // Looked at after it is in, because what waits is let go right after the end is said.
        if self.end.borrow().is_some() {
            self.waiting.lock().remove(&id);
            return Err("the process holding the agent went away".into());
        }
        if let Err(e) = self.send(&ToHolder::Write { id, line }) {
            self.waiting.lock().remove(&id);
            return Err(e);
        }
        rx.await
            .unwrap_or_else(|_| Err("the process holding the agent went away".into()))
    }

    pub fn done(&self, through: u64) {
        let _ = self.send(&ToHolder::Done { through });
    }

    pub fn stop(&self) {
        let _ = self.send(&ToHolder::Stop);
    }

    /// Hand the agent over, which waits for every line sent before it to be in its pipe. An error
    /// is a hand-over that was refused or never sent. `false` is one whose answer was lost: still
    /// a hand-over if the holder read the message, and the next Tervin asks it.
    pub async fn detach(&self, through: u64, state: Value) -> Result<bool, String> {
        self.send(&ToHolder::Detach {
            through,
            format: STATE,
            state,
        })?;
        let mut detached = self.detached.clone();
        let done = detached.wait_for(Option::is_some).await;
        match done.ok().and_then(|done| done.clone()) {
            Some(said) => said.map(|()| true),
            None => Ok(false),
        }
    }

    pub async fn ended(&self) -> End {
        let mut end = self.end.clone();
        let ended = end.wait_for(Option::is_some).await;
        ended.ok().and_then(|e| e.clone()).unwrap_or(End::Lost)
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::os::fd::AsRawFd;

    #[test]
    fn a_client_that_cannot_be_read_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("s");
        let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
        let nc = Path::new("/usr/bin/nc");
        let mut client = std::process::Command::new(nc)
            .arg("-U")
            .arg(&socket)
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let (stream, _) = listener.accept().unwrap();
        let fd = stream.as_raw_fd();
        assert_eq!(check_peer(fd, nc, None), Ok(client.id()));
        assert!(check_peer(fd, nc, Some(std::process::id())).is_err());
        client.kill().unwrap();
        client.wait().unwrap();
        assert!(
            check_peer(fd, nc, None).is_err(),
            "a process that is gone was let in"
        );
    }
}
