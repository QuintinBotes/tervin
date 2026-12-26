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
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::PermissionsExt;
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

/// How long an agent nobody has ever owned may run: the launch that asked for it is gone.
const UNTAKEN: Duration = Duration::from_secs(30);

/// Serve one agent, if `args` ask for that. Never returns to a caller that would open a window.
pub fn serve_from_args(args: &[String]) -> Option<i32> {
    let (flag, rest) = args.split_first()?;
    if flag != FLAG {
        return None;
    }
    let [socket, lock, client, build, unattended, program, args @ ..] = rest else {
        eprintln!("tervin: {FLAG} is started by Tervin and not by hand");
        return Some(2);
    };
    let Ok(unattended) = unattended.parse().map(Duration::from_millis) else {
        eprintln!("tervin: `{unattended}` is not a number of milliseconds");
        return Some(2);
    };
    let started = start(Path::new(lock), Path::new(socket), program, args);
    let (locked, listener, child, agent) = match started {
        Ok(started) => started,
        Err(e) => {
            say(&Ready::Failed {
                not_found: e.kind() == io::ErrorKind::NotFound,
                message: e.to_string(),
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

type Started = (std::fs::File, UnixListener, Child, Process);

fn start(lock: &Path, socket: &Path, program: &str, args: &[String]) -> io::Result<Started> {
    use std::os::unix::fs::OpenOptionsExt;
    let locked = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .mode(0o600)
        .open(lock)?;
    // SAFETY: `flock` takes a descriptor this function owns.
    if unsafe { libc::flock(locked.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        return Err(io::Error::last_os_error());
    }
    let _ = std::fs::remove_file(socket);
    let listener = UnixListener::bind(socket)?;
    std::fs::set_permissions(socket, std::fs::Permissions::from_mode(0o600))?;
    // Blocked before any other thread exists, so one thread is given it. The agent is not
    // born with it blocked: `Command` clears a child's mask.
    // SAFETY: the set is initialised by `sigemptyset` before it is read.
    unsafe {
        let mut term: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut term);
        libc::sigaddset(&mut term, libc::SIGTERM);
        libc::pthread_sigmask(libc::SIG_BLOCK, &term, std::ptr::null_mut());
    }
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Its own group, so ending it reaches what it started.
        .process_group(0)
        .spawn()?;
    match Process::read(child.id()) {
        Ok(agent) => Ok((locked, listener, child, agent)),
        Err(why) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(io::Error::other(why))
        }
    }
}

struct Core {
    client: PathBuf,
    build: String,
    unattended: Duration,
    group: i32,
    agent: Process,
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
    conns: HashMap<u64, Conn>,
    owner: Option<u64>,
    owners: u32,
    /// Since when nobody has owned the agent.
    alone: Instant,
    through: u64,
    state: Value,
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
    /// Where the output from before it took the agent ends, until it has been told.
    backlog: Option<u64>,
    wants_end: bool,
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
            conns: HashMap::new(),
            owner: None,
            owners: 0,
            alone: Instant::now(),
            through: 0,
            state: Value::Null,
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

    /// The next frame for `id`, in the order its owner needs them.
    fn next_for(&mut self, id: u64) -> Option<io::Result<Vec<u8>>> {
        let owns = self.owner == Some(id);
        let conn = self.conns.get_mut(&id)?;
        if let Some(reply) = conn.replies.pop_front() {
            return Some(Ok(reply));
        }
        if owns {
            if !self.err.is_empty() {
                let mut text = Vec::new();
                if self.err_dropped > 0 {
                    let dropped = std::mem::take(&mut self.err_dropped);
                    text = format!("({dropped} earlier bytes of stderr were not kept)\n").into();
                }
                text.extend(self.err.drain(..));
                return Some(output(1, 0, 0, &text));
            }
            if conn.backlog.is_some_and(|mark| conn.sent >= mark) {
                conn.backlog = None;
                return Some(control(&FromHolder::CaughtUp));
            }
            let at = self
                .out
                .partition_point(|c| c.offset + c.bytes.len() as u64 <= conn.sent);
            if let Some(chunk) = self.out.get(at) {
                conn.sent = chunk.offset + chunk.bytes.len() as u64;
                return Some(output(0, chunk.offset, chunk.at, &chunk.bytes));
            }
        }
        match &self.ended {
            Some(ended) if (owns || conn.wants_end) && !conn.told_end => {
                conn.told_end = true;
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
        let (stdin, stdout, stderr) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take());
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
                core.change(|inner| inner.reply(conn, &answer));
            }
        });
        let core = self.clone();
        std::thread::spawn(move || {
            core.keep_output(stdout);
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

    fn keep_output(&self, stdout: Option<impl Read>) {
        let mut chunk = vec![0; 64 * 1024];
        let Some(mut stdout) = stdout else { return };
        loop {
            {
                let mut inner = self.inner.lock();
                // Once it has exited what is left in the pipe is bounded by the pipe, until something
                // it left running goes on printing.
                while inner.kept >= MOST_KEPT && (!inner.exited || inner.ended.is_some()) {
                    self.changed.wait(&mut inner);
                }
            }
            let got = match stdout.read(&mut chunk) {
                Ok(0) => return,
                Ok(got) => got,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => return,
            };
            self.change(|inner| {
                inner.out.push_back(Chunk {
                    offset: inner.end,
                    at: now_ms(),
                    bytes: chunk[..got].to_vec(),
                });
                inner.end += got as u64;
                inner.kept += got;
            });
        }
    }

    /// The agent's end, read as its parent. It is not reaped until its group has been ended, so
    /// the id the group is ended by cannot be another process's.
    fn read_ending(&self, mut child: Child) {
        loop {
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
                break;
            }
        }
        let at = now_ms();
        self.change(|inner| inner.exited = true);
        let (stopped, unattended) = {
            let mut inner = self.inner.lock();
            // A command it left running can hold the pipe open past it.
            self.wait(&mut inner, SETTLE, |inner| inner.out_closed);
            (inner.stop, inner.owner.is_none())
        };
        if stopped {
            self.kill_group();
        }
        let status = child.wait();
        let deadline = Instant::now() + SETTLE;
        let left = loop {
            // SAFETY: signal 0 sends nothing and asks whether the group has anyone in it.
            let left = unsafe { libc::killpg(self.group, 0) } == 0;
            if !left || Instant::now() >= deadline {
                break left;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        let status = status.ok();
        self.change(|inner| {
            inner.input = None;
            inner.ended = Some(Ended {
                code: status.and_then(|s| s.code()),
                signal: status.and_then(|s| s.signal()),
                at,
                left,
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
                self.wait(&mut inner, SETTLE, |inner| {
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
            if inner.owner.is_none() && !inner.stop && inner.ended.is_none() && waited >= limit {
                inner.stop = true;
                // One that was handed over keeps its ending for whoever comes back.
                inner.leave = inner.owners == 0;
                continue;
            }
            // A change wakes this; the limit is all it has to look at the clock for.
            let next = match inner.owner.is_none() && inner.ended.is_none() {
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
                        if let Some(frame) = inner.next_for(id) {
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
                self.changed.notify_all();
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
                });
                inner.reply(id, &welcome);
            }
            Some(ToHolder::Take { build }) if build != self.build => {
                refuse(inner, "held by another build of Tervin".into());
            }
            // One ended at the cap has an ending to take; one still being ended has nothing yet.
            Some(ToHolder::Take { .. }) if inner.leave || (inner.stop && inner.ended.is_none()) => {
                refuse(inner, "the agent is being ended".into());
            }
            Some(ToHolder::Take { .. }) => {
                if let Some(owner) = inner.owner {
                    let pid = inner.conns.get(&owner).map_or(0, |c| c.pid);
                    return refuse(inner, format!("held by another Tervin (process {pid})"));
                }
                inner.owner = Some(id);
                inner.owners += 1;
                let taken = FromHolder::Taken {
                    through: inner.through,
                    state: std::mem::take(&mut inner.state),
                };
                let (through, end) = (inner.through, inner.end);
                if let Some(conn) = inner.conns.get_mut(&id) {
                    conn.pid = pid;
                    conn.sent = through;
                    conn.backlog = Some(end);
                }
                inner.reply(id, &taken);
            }
            Some(ToHolder::Write { id: write, line }) if owns => {
                let sent = inner
                    .input
                    .as_ref()
                    .is_some_and(|input| input.send((id, write, line)).is_ok());
                if !sent {
                    let reason = "the agent is ending".into();
                    inner.reply(id, &FromHolder::WriteFailed { id: write, reason });
                }
            }
            Some(ToHolder::Done { through }) if owns => {
                inner.through = through;
                inner.free(through);
            }
            Some(ToHolder::Detach { through, state }) if owns => {
                inner.free(through);
                (inner.through, inner.state) = (through, state);
                (inner.owner, inner.alone) = (None, Instant::now());
                inner.reply(id, &FromHolder::Detached);
                inner.close(id);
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
            self.owner = None;
            self.alone = Instant::now();
            (self.stop, self.leave) = (true, true);
        }
    }
}
