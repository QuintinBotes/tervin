//! The process that holds one agent's pipes while no Tervin is open (issue #911, spec 056 D1).
//!
//! `tervin --tervin-hold …`, one per agent. It writes to the agent only the bytes an owner sent
//! it, keeps what the agent prints until an owner has handled it, and reads the agent's end as
//! its parent. It has no rules, parses nothing the agent says, opens no database and logs
//! nothing, so with no window there is nobody here who could answer a question.
//!
//! An owner that goes without handing over ends the agent, which is what a quit or a crash of
//! Tervin does to an agent it does not hold. Only a `Detach` leaves one running.

use std::collections::{HashMap, VecDeque};
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, OwnedFd};
use std::os::unix::fs::{FileTypeExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

use parking_lot::{Condvar, Mutex, MutexGuard};
use serde_json::Value;

use crate::hold::{
    check_peer, control, frame_len, output, read_control, Ended, FromHolder, Process, Ready,
    ToHolder, Welcome, PROTOCOL,
};

pub(crate) const FLAG: &str = "--tervin-hold";

/// Output kept for an owner that has not handled it. At the bound the holder stops reading, so
/// the agent waits on its own pipe and nothing is dropped. Far above a turn's text, and small
/// enough for several agents on a 16 GB Mac.
const MOST_KEPT: usize = 64 * 1024 * 1024;

/// The end of stderr that is kept: diagnostics, and never protocol.
const MOST_STDERR: usize = 64 * 1024;

/// How long the agent has to end after its stdin closes, as `SHUTDOWN_GRACE` gives one that is
/// not held.
const GRACE: Duration = Duration::from_secs(3);

/// How long the last output and the last of a killed process group are waited for. Both are
/// already on their way out when this starts.
const SETTLE: Duration = Duration::from_secs(1);

/// How long whoever is owed the ending has to take it, before the holder goes. A window reads
/// its socket without waiting for anything, so one that has not by then is not going to.
const TOLD: Duration = Duration::from_secs(10);

/// How long an owner is kept from the point where it is caught up by an agent that never stops
/// printing. An agent that pauses at all is caught up exactly.
const NEVER_QUIET: Duration = Duration::from_secs(30);

/// How long an agent nobody has ever owned may run: the launch that asked for it is gone.
const UNTAKEN: Duration = Duration::from_secs(30);

/// Serve one agent, if `args` ask for that. Never returns to a caller that would open a window.
pub fn serve_from_args(args: &[String]) -> Option<i32> {
    let (flag, rest) = args.split_first()?;
    if flag != FLAG {
        return None;
    }
    let [socket, client, build, unattended, program, args @ ..] = rest else {
        eprintln!("tervin: {FLAG} is started by Tervin and not by hand");
        return Some(2);
    };
    let Ok(unattended) = unattended.parse().map(Duration::from_millis) else {
        eprintln!("tervin: `{unattended}` is not a number of milliseconds");
        return Some(2);
    };
    let started = claim(Path::new(socket)).and_then(|(locked, listener)| {
        let mut command = Command::new(program);
        let (child, agent) = spawn(command.args(args))?;
        Ok((locked, listener, child, agent))
    });
    let (locked, listener, mut child, agent) = match started {
        Ok(started) => started,
        Err(Refused { not_found, why }) => {
            say(&Ready::Failed {
                not_found,
                message: why.to_string(),
            });
            return Some(1);
        }
    };
    let client = PathBuf::from(client);
    let core = Arc::new(Core {
        client: client.canonicalize().unwrap_or(client),
        build: build.clone(),
        unattended,
        group: agent.pid as i32,
        agent: agent.clone(),
        // A file, because a file can be read through a shared reference.
        stdout: child
            .stdout
            .take()
            .map(|out| File::from(OwnedFd::from(out))),
        inner: Mutex::new(Inner::new()),
        changed: Condvar::new(),
    });
    core.clone().run(listener, child);
    say(&Ready::Agent(agent));
    core.supervise();
    let _ = std::fs::remove_file(socket);
    drop(locked);
    Some(0)
}

/// The one line on stdout, which is then closed so its reader sees the end of it.
fn say(ready: &Ready) {
    let mut out = io::stdout().lock();
    if let Ok(line) = serde_json::to_string(ready) {
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
    if let Ok(null) = std::fs::OpenOptions::new().write(true).open("/dev/null") {
        // SAFETY: both descriptors are open, and `dup2` touches no memory.
        unsafe {
            libc::dup2(null.as_raw_fd(), libc::STDOUT_FILENO);
        }
    }
}

struct Refused {
    /// The agent's program is not there, which is not a failure of the holder's.
    not_found: bool,
    why: io::Error,
}

impl From<io::Error> for Refused {
    fn from(why: io::Error) -> Self {
        Self {
            not_found: false,
            why,
        }
    }
}

/// The socket, and the lock beside it that makes its name this process's alone.
fn claim(socket: &Path) -> Result<(std::fs::File, UnixListener), Refused> {
    use std::os::unix::fs::OpenOptionsExt;
    let locked = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW)
        .open(crate::hold::lock_of(socket))?;
    // SAFETY: `flock` takes a descriptor this function owns.
    if unsafe { libc::flock(locked.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        return Err(io::Error::last_os_error().into());
    }
    locked.set_permissions(std::fs::Permissions::from_mode(0o600))?;
    // Left by a holder that was killed, since nobody has the lock. Anything else is not ours.
    if let Ok(there) = std::fs::symlink_metadata(socket) {
        if !there.file_type().is_socket() {
            let why = format!("{} is there and is not a socket", socket.display());
            return Err(io::Error::new(io::ErrorKind::AlreadyExists, why).into());
        }
        std::fs::remove_file(socket)?;
    }
    let listener = UnixListener::bind(socket)?;
    std::fs::set_permissions(socket, std::fs::Permissions::from_mode(0o600))?;
    Ok((locked, listener))
}

fn spawn(command: &mut Command) -> Result<(Child, Process), Refused> {
    // Blocked before any other thread exists, so one thread is given it.
    // SAFETY: both sets are initialised before they are read.
    let (before, blocked) = unsafe {
        let mut term: libc::sigset_t = std::mem::zeroed();
        let mut before: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut term);
        libc::sigaddset(&mut term, libc::SIGTERM);
        let blocked = libc::pthread_sigmask(libc::SIG_BLOCK, &term, &mut before);
        (before, blocked)
    };
    if blocked != 0 {
        return Err(io::Error::from_raw_os_error(blocked).into());
    }
    // SAFETY: `pthread_sigmask` is async-signal-safe, and nothing here allocates.
    unsafe {
        command.pre_exec(move || {
            // A child keeps the mask it is born with, and this one is asked to end by SIGTERM too.
            match libc::pthread_sigmask(libc::SIG_SETMASK, &before, std::ptr::null_mut()) {
                0 => Ok(()),
                failed => Err(io::Error::from_raw_os_error(failed)),
            }
        });
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Its own group, so ending it reaches what it started.
        .process_group(0)
        .spawn()
        .map_err(|why| Refused {
            not_found: why.kind() == io::ErrorKind::NotFound,
            why,
        })?;
    match Process::read(child.id()) {
        Ok(agent) => Ok((child, agent)),
        Err(why) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(io::Error::other(why).into())
        }
    }
}

/// Whether reading `fd` now would give something, or its end.
fn readable(fd: std::os::fd::RawFd, wait: libc::c_int) -> bool {
    let mut poll = libc::pollfd {
        fd,
        events: libc::POLLIN,
        revents: 0,
    };
    // SAFETY: one `pollfd`, and a descriptor its caller keeps open.
    unsafe { libc::poll(&mut poll, 1, wait) > 0 }
}

struct Core {
    client: PathBuf,
    build: String,
    unattended: Duration,
    group: i32,
    agent: Process,
    /// Read only while `inner` is locked, so what the agent printed is in the pipe or in
    /// `out` and never between the two.
    stdout: Option<File>,
    inner: Mutex<Inner>,
    changed: Condvar,
}

struct Chunk {
    offset: u64,
    at: u64,
    bytes: Vec<u8>,
}

struct Inner {
    out: VecDeque<Chunk>,
    kept: usize,
    /// The offset the next byte of stdout will have.
    end: u64,
    out_closed: bool,
    err: VecDeque<u8>,
    err_dropped: u64,
    /// To the thread that owns the agent's stdin. Gone once the agent is being ended.
    input: Option<mpsc::Sender<(u64, u64, String)>>,
    /// Lines taken from an owner and not yet in the agent's pipe, or refused by it.
    writing: usize,
    /// A hand-over that waits for those: the connection, `through`, the state and its form.
    detaching: Option<(u64, u64, Value, u32)>,
    conns: HashMap<u64, Conn>,
    owner: Option<u64>,
    owners: u32,
    /// Since when nobody has owned the agent.
    alone: Instant,
    through: u64,
    state: Value,
    /// Which form `state` is in, which is for whoever takes the agent to read.
    format: Option<u32>,
    /// The agent is to be ended.
    stop: bool,
    /// The agent has exited and is not reaped yet.
    exited: bool,
    ended: Option<Ended>,
    /// Nobody will come for the ending.
    leave: bool,
}

/// What is still to be sent on one connection.
#[derive(Default)]
struct Conn {
    pid: u32,
    replies: VecDeque<Vec<u8>>,
    /// The next byte of stdout an owner is sent.
    sent: u64,
    /// How much had been read when it took the agent, and when that was, until it is told that
    /// it has everything from before.
    backlog: Option<(u64, Instant)>,
    wants_end: bool,
    /// Chosen as the next frame, which is not yet sent.
    telling_end: bool,
    told_end: bool,
    closing: bool,
}

impl Inner {
    fn new() -> Self {
        Self {
            out: VecDeque::new(),
            kept: 0,
            end: 0,
            out_closed: false,
            err: VecDeque::new(),
            err_dropped: 0,
            input: None,
            writing: 0,
            detaching: None,
            conns: HashMap::new(),
            owner: None,
            owners: 0,
            alone: Instant::now(),
            through: 0,
            state: Value::Null,
            format: None,
            stop: false,
            exited: false,
            ended: None,
            leave: false,
        }
    }

    fn free(&mut self, through: u64) {
        while let Some(chunk) = self.out.front_mut() {
            let end = chunk.offset + chunk.bytes.len() as u64;
            if end <= through {
                self.kept -= chunk.bytes.len();
                self.out.pop_front();
                continue;
            }
            // A hand-over in the middle of a line leaves the start of it to be sent again.
            if chunk.offset < through {
                let cut = (through - chunk.offset) as usize;
                chunk.bytes.drain(..cut);
                chunk.offset = through;
                self.kept -= cut;
            }
            return;
        }
    }

    /// The next frame for `id`, in the order its owner needs them. `quiet` is a pipe with
    /// nothing in it.
    fn next_for(&mut self, id: u64, quiet: bool) -> Option<io::Result<Vec<u8>>> {
        let owns = self.owner == Some(id);
        let conn = self.conns.get_mut(&id)?;
        if let Some(reply) = conn.replies.pop_front() {
            return Some(Ok(reply));
        }
        if owns {
            let at = self
                .out
                .partition_point(|c| c.offset + c.bytes.len() as u64 <= conn.sent);
            if let Some(chunk) = self.out.get(at) {
                let from = conn.sent.saturating_sub(chunk.offset) as usize;
                let offset = chunk.offset + from as u64;
                conn.sent = chunk.offset + chunk.bytes.len() as u64;
                return Some(output(0, offset, chunk.at, &chunk.bytes[from..]));
            }
            let due = |(mark, since): (u64, Instant)| {
                conn.sent >= mark && (quiet || since.elapsed() >= NEVER_QUIET)
            };
            if conn.backlog.is_some_and(due) {
                conn.backlog = None;
                return Some(control(&FromHolder::CaughtUp));
            }
            if !self.err.is_empty() {
                let mut text = Vec::new();
                if self.err_dropped > 0 {
                    let dropped = std::mem::take(&mut self.err_dropped);
                    text = format!("({dropped} earlier bytes of stderr were not kept)\n").into();
                }
                text.extend(self.err.drain(..));
                return Some(output(1, 0, 0, &text));
            }
        }
        match &self.ended {
            Some(ended) if (owns || conn.wants_end) && !conn.telling_end => {
                conn.telling_end = true;
                Some(control(&FromHolder::Exited(ended.clone())))
            }
            _ => None,
        }
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

impl Core {
    fn change<T>(&self, act: impl FnOnce(&mut Inner) -> T) -> T {
        let answer = act(&mut self.inner.lock());
        self.changed.notify_all();
        answer
    }

    /// Wait for `ready`, for at most `within`. Whether it came.
    fn wait(
        &self,
        inner: &mut MutexGuard<'_, Inner>,
        within: Duration,
        ready: impl Fn(&Inner) -> bool,
    ) -> bool {
        let deadline = Instant::now() + within;
        while !ready(inner) {
            if self.changed.wait_until(inner, deadline).timed_out() {
                return ready(inner);
            }
        }
        true
    }

    fn run(self: Arc<Self>, listener: UnixListener, mut child: Child) {
        let (stdin, stderr) = (child.stdin.take(), child.stderr.take());
        let (input, lines) = mpsc::channel::<(u64, u64, String)>();
        self.inner.lock().input = Some(input);

        // On a thread of its own, so an agent that is not reading never holds up a stop.
        let core = self.clone();
        std::thread::spawn(move || {
            let Some(mut stdin) = stdin else { return };
            for (conn, id, line) in lines {
                if core.inner.lock().stop {
                    break;
                }
                let wrote = stdin
                    .write_all(line.as_bytes())
                    .and_then(|()| stdin.flush());
                let answer = match wrote {
                    Ok(()) => FromHolder::Wrote { id },
                    Err(e) => FromHolder::WriteFailed {
                        id,
                        reason: e.to_string(),
                    },
                };
                core.change(|inner| {
                    inner.reply(conn, &answer);
                    inner.writing -= 1;
                    inner.hand_over();
                });
            }
        });
        let core = self.clone();
        std::thread::spawn(move || {
            core.keep_output();
            core.change(|inner| inner.out_closed = true);
        });
        let core = self.clone();
        std::thread::spawn(move || {
            let mut chunk = [0; 8 * 1024];
            let Some(mut stderr) = stderr else { return };
            while let Ok(got @ 1..) = stderr.read(&mut chunk) {
                core.change(|inner| {
                    inner.err.extend(&chunk[..got]);
                    let over = inner.err.len().saturating_sub(MOST_STDERR);
                    inner.err.drain(..over);
                    inner.err_dropped += over as u64;
                });
            }
        });
        let core = self.clone();
        std::thread::spawn(move || core.read_ending(child));
        let core = self.clone();
        std::thread::spawn(move || {
            let mut got = 0;
            // SAFETY: the set is initialised before it is read, and `got` is an `int`.
            let term = unsafe {
                let mut term: libc::sigset_t = std::mem::zeroed();
                libc::sigemptyset(&mut term);
                libc::sigaddset(&mut term, libc::SIGTERM);
                libc::sigwait(&term, &mut got)
            };
            if term == 0 {
                core.change(|inner| (inner.stop, inner.leave) = (true, true));
            }
        });
        std::thread::spawn(move || {
            for (id, stream) in listener.incoming().enumerate() {
                match stream {
                    Ok(stream) => self.clone().connected(id as u64, stream),
                    // Out of descriptors, say. The agent goes on, and the next one may get in.
                    Err(_) => std::thread::sleep(Duration::from_millis(100)),
                }
            }
        });
    }

    fn keep_output(&self) {
        let Some(mut stdout) = self.stdout.as_ref() else {
            return;
        };
        let mut chunk = vec![0; 64 * 1024];
        loop {
            while !readable(stdout.as_raw_fd(), -1) {}
            let mut inner = self.inner.lock();
            // Once it has exited, what is left in the pipe is read past the bound, and what
            // something it left running goes on printing is not.
            let room = |inner: &Inner| match inner.exited && inner.ended.is_none() {
                true => (2 * MOST_KEPT).saturating_sub(inner.kept),
                false => MOST_KEPT.saturating_sub(inner.kept),
            };
            while room(&inner) == 0 {
                self.changed.wait(&mut inner);
            }
            let most = room(&inner).min(chunk.len());
            let got = match stdout.read(&mut chunk[..most]) {
                Ok(0) => return,
                Ok(got) => &chunk[..got],
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => return,
            };
            let at = now_ms();
            match inner.out.back_mut() {
                // Many small writes are one piece, so what is kept is what they said.
                Some(last) if last.at == at => last.bytes.extend_from_slice(got),
                _ => {
                    let offset = inner.end;
                    inner.out.push_back(Chunk {
                        offset,
                        at,
                        bytes: got.to_vec(),
                    });
                }
            }
            inner.end += got.len() as u64;
            inner.kept += got.len();
            drop(inner);
            self.changed.notify_all();
        }
    }

    /// The agent's end, read as its parent. It is not reaped until its group has been ended, so
    /// the id the group is ended by cannot be another process's.
    fn read_ending(&self, mut child: Child) {
        let seen = loop {
            // SAFETY: `info` is plain data the call fills, and the id is this process's own
            // child, which nothing else waits for.
            let got = unsafe {
                let mut info: libc::siginfo_t = std::mem::zeroed();
                libc::waitid(
                    libc::P_PID,
                    child.id() as libc::id_t,
                    &mut info,
                    libc::WEXITED | libc::WNOWAIT,
                )
            };
            if got == 0 || io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
                break got == 0;
            }
        };
        // Not seen, it is waited for the other way, and its group is then not signalled: its id
        // may be another's.
        let mut status = (!seen).then(|| child.wait());
        let at = now_ms();
        let unattended = self.change(|inner| {
            inner.exited = true;
            inner.owner.is_none()
        });
        let (stopped, cut) = {
            let mut inner = self.inner.lock();
            // A command it left running can hold the pipe open past it. The answer to a line it was
            // sent comes before its ending too, or that line reads as never delivered.
            self.wait(&mut inner, SETTLE, |inner| {
                inner.out_closed && inner.writing == 0
            });
            (inner.stop, !inner.out_closed)
        };
        if stopped && seen {
            self.kill_group();
        }
        let Ok(status) = status.take().unwrap_or_else(|| child.wait()) else {
            // An ending nobody saw is not reported: with this process gone the agent is lost.
            std::process::exit(1);
        };
        let deadline = Instant::now() + SETTLE;
        let left = loop {
            // SAFETY: signal 0 sends nothing and asks whether the group has anyone in it.
            let gone = unsafe { libc::killpg(self.group, 0) } != 0
                && io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH);
            if gone || Instant::now() >= deadline {
                break !gone;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        self.change(|inner| {
            inner.input = None;
            inner.ended = Some(Ended {
                code: status.code(),
                signal: status.signal(),
                at,
                left,
                cut,
                unattended,
            });
        });
    }

    fn kill_group(&self) {
        // SAFETY: the leader is this process's child and is not reaped yet, so the group's id
        // is still its own.
        unsafe {
            libc::killpg(self.group, libc::SIGKILL);
        }
    }

    /// Runs until there is no agent and nobody left to tell of it.
    fn supervise(&self) {
        let mut inner = self.inner.lock();
        loop {
            if inner.stop && !inner.exited {
                // Asked by its closed stdin first, as an agent that is not held is.
                inner.input = None;
                self.changed.notify_all();
                if !self.wait(&mut inner, GRACE, |inner| inner.exited) {
                    self.kill_group();
                    self.wait(&mut inner, GRACE, |inner| inner.exited);
                }
            }
            if inner.ended.is_some() && inner.leave {
                // Whoever asked is told before the socket goes.
                self.wait(&mut inner, TOLD, |inner| {
                    let hears = |id, c: &Conn| c.wants_end || inner.owner == Some(id);
                    let mut conns = inner.conns.iter();
                    conns.all(|(id, c)| c.told_end || !hears(*id, c))
                });
                return;
            }
            let limit = match inner.owners {
                0 => UNTAKEN,
                _ => self.unattended,
            };
            let waited = inner.alone.elapsed();
            // An ending is kept for whoever handed the agent over, and nobody else is coming.
            let waits = inner.owner.is_none()
                && !inner.stop
                && (inner.ended.is_none() || inner.owners == 0);
            if waits && waited >= limit {
                inner.stop = true;
                // One that was handed over keeps its ending for whoever comes back.
                inner.leave = inner.owners == 0;
                continue;
            }
            // A change wakes this; the limit is all it has to look at the clock for.
            let next = match waits {
                true => limit.saturating_sub(waited),
                false => Duration::from_secs(60),
            };
            self.changed.wait_for(&mut inner, next);
        }
    }

    fn connected(self: Arc<Self>, id: u64, stream: UnixStream) {
        let Ok(mut out) = stream.try_clone() else {
            return;
        };
        self.change(|inner| inner.conns.insert(id, Conn::default()));
        let core = self.clone();
        std::thread::spawn(move || {
            core.read_from(id, stream);
            core.change(|inner| inner.gone(id));
        });
        std::thread::spawn(move || {
            loop {
                let frame = {
                    let mut inner = self.inner.lock();
                    loop {
                        let quiet = inner.out_closed
                            || !self
                                .stdout
                                .as_ref()
                                .is_some_and(|out| readable(out.as_raw_fd(), 0));
                        if let Some(frame) = inner.next_for(id, quiet) {
                            break Some(frame);
                        }
                        if inner.conns.get(&id).is_none_or(|c| c.closing) {
                            break None;
                        }
                        self.changed.wait(&mut inner);
                    }
                };
                let Some(Ok(frame)) = frame else { break };
                if out.write_all(&frame).is_err() {
                    break;
                }
                // `supervise` waits for an ending to have been told.
                self.change(|inner| {
                    if let Some(conn) = inner.conns.get_mut(&id) {
                        conn.told_end = conn.telling_end;
                    }
                });
            }
            let _ = out.shutdown(std::net::Shutdown::Both);
        });
    }

    fn read_from(&self, id: u64, mut stream: UnixStream) {
        loop {
            let mut head = [0; 4];
            if stream.read_exact(&mut head).is_err() {
                return;
            }
            let Ok(len) = frame_len(head) else { return };
            // Asked for every message, because a connection can be handed to another process,
            // and before the body, so a stranger is given no memory.
            let peer = check_peer(stream.as_raw_fd(), &self.client, Some(self.agent.pid));
            let pid = match peer {
                Ok(pid) => pid,
                Err(reason) => {
                    self.change(|inner| {
                        inner.reply(id, &FromHolder::Refused { reason });
                        inner.close(id);
                    });
                    // Until the refusal is sent and the socket shut: going now would drop it.
                    let _ = io::copy(&mut stream, &mut io::sink());
                    return;
                }
            };
            let mut frame = vec![0; len];
            if stream.read_exact(&mut frame).is_err() {
                return;
            }
            let asked = read_control::<ToHolder>(&frame);
            self.change(|inner| self.answer(inner, id, pid, asked));
        }
    }

    fn answer(&self, inner: &mut Inner, id: u64, pid: u32, asked: Option<ToHolder>) {
        let owns = inner.owner == Some(id);
        let refuse = |inner: &mut Inner, reason: String| {
            inner.reply(id, &FromHolder::Refused { reason });
        };
        match asked {
            Some(ToHolder::Hello) => {
                let owned_by = inner.owner.and_then(|o| inner.conns.get(&o)).map(|c| c.pid);
                let welcome = FromHolder::Welcome(Welcome {
                    protocol: PROTOCOL,
                    build: self.build.clone(),
                    agent: self.agent.clone(),
                    owners: inner.owners,
                    owned_by,
                    ended: inner.ended.clone(),
                    format: inner.format,
                });
                inner.reply(id, &welcome);
            }
            Some(ToHolder::Left | ToHolder::Take { .. }) if inner.owner.is_some() => {
                let pid =
                    (inner.owner.and_then(|owner| inner.conns.get(&owner))).map_or(0, |c| c.pid);
                refuse(inner, format!("held by another Tervin (process {pid})"));
            }
            Some(ToHolder::Left) => {
                let state = inner.state.clone();
                inner.reply(id, &FromHolder::Left { state });
            }
            // Any build that speaks as this one does: whether it can read what was left with the
            // agent is its own to say, before it asks.
            Some(ToHolder::Take { protocol, .. }) if protocol != PROTOCOL => {
                refuse(inner, "held by another build of Tervin".into());
            }
            // One ended at the cap has an ending to take; one still being ended has nothing yet.
            Some(ToHolder::Take { .. }) if inner.leave || (inner.stop && inner.ended.is_none()) => {
                refuse(inner, "the agent is being ended".into());
            }
            Some(ToHolder::Take { owners, .. }) if owners != inner.owners => {
                refuse(inner, "another Tervin had it meanwhile".into());
            }
            Some(ToHolder::Take { .. }) => {
                inner.owner = Some(id);
                inner.owners += 1;
                let taken = FromHolder::Taken {
                    through: inner.through,
                };
                inner.state = Value::Null;
                let (through, end) = (inner.through, inner.end);
                if let Some(conn) = inner.conns.get_mut(&id) {
                    conn.pid = pid;
                    conn.sent = through;
                    conn.backlog = Some((end, Instant::now()));
                }
                inner.reply(id, &taken);
            }
            Some(ToHolder::Write { id: write, line }) if owns => {
                let sent = inner
                    .input
                    .as_ref()
                    .is_some_and(|input| input.send((id, write, line)).is_ok());
                inner.writing += usize::from(sent);
                if !sent {
                    let reason = "the agent is ending".into();
                    inner.reply(id, &FromHolder::WriteFailed { id: write, reason });
                }
            }
            Some(ToHolder::Done { through } | ToHolder::Detach { through, .. })
                if owns && !inner.was_sent(id, through) =>
            {
                refuse(inner, "it says it handled what it was not sent".into());
                inner.close(id);
            }
            Some(ToHolder::Done { through }) if owns => {
                inner.through = through;
                inner.free(through);
            }
            Some(ToHolder::Detach {
                through,
                format,
                state,
            }) if owns => {
                inner.detaching = Some((id, through, state, format));
                inner.hand_over();
            }
            // One that was never handed over has nobody to come back for it, and goes by `UNTAKEN`.
            Some(ToHolder::End) if inner.owner.is_none() && inner.owners > 0 => {
                inner.stop = true;
                if let Some(conn) = inner.conns.get_mut(&id) {
                    conn.wants_end = true;
                }
            }
            Some(ToHolder::Stop) if owns || inner.owner.is_none() => {
                (inner.stop, inner.leave) = (true, true);
                if let Some(conn) = inner.conns.get_mut(&id) {
                    conn.wants_end = true;
                }
            }
            Some(_) => refuse(inner, "held by another Tervin".into()),
            None => refuse(inner, "this holder does not know that message".into()),
        }
    }
}

impl Inner {
    fn was_sent(&self, id: u64, through: u64) -> bool {
        let sent = self.conns.get(&id).map_or(0, |conn| conn.sent);
        (self.through..=sent).contains(&through)
    }

    /// Let the agent go on alone, once nothing its owner sent is still on the way to it.
    fn hand_over(&mut self) {
        if self.writing > 0 {
            return;
        }
        let Some((id, through, state, format)) = self.detaching.take() else {
            return;
        };
        self.free(through);
        (self.through, self.state, self.format) = (through, state, Some(format));
        (self.owner, self.alone) = (None, Instant::now());
        self.reply(id, &FromHolder::Detached);
        self.close(id);
    }

    fn reply(&mut self, id: u64, answer: &FromHolder) {
        let frame = control(answer).or_else(|_| {
            control(&FromHolder::Refused {
                reason: "the answer is too long to send".into(),
            })
        });
        if let (Some(conn), Ok(frame)) = (self.conns.get_mut(&id), frame) {
            conn.replies.push_back(frame);
        }
    }

    fn close(&mut self, id: u64) {
        if let Some(conn) = self.conns.get_mut(&id) {
            conn.closing = true;
        }
    }

    /// A connection ended. An owner's going without a hand-over ends the agent; one that had
    /// been told of the agent's end has taken it.
    fn gone(&mut self, id: u64) {
        self.conns.remove(&id);
        if self.owner == Some(id) {
            self.detaching = None;
            self.owner = None;
            self.alone = Instant::now();
            (self.stop, self.leave) = (true, true);
        }
    }
}
