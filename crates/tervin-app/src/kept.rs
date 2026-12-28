//! The terminals that go on without the window (#992): starting the process that holds them,
//! asking it what it holds, and ending one of them or all.
//!
//! The process itself is `daemon.rs`, in the binary, and `terminal_core::daemon` is what it
//! serves. This is the half both the window and `tervin daemon` need, so there is one way to
//! start it and one way to stop it.
//!
//! Tervin starts it at launch, by default. A supervisor of another version is asked what it
//! holds and is replaced only once the person has read that list and said so.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use terminal_core::daemon::server::running_daemon_pid;
use terminal_core::daemon::{Held, Inquiry};
use terminal_core::{process, ClientError, DaemonClient};
use tervin_core::{paths, PaneId};

use crate::cli::IDLE_TIMEOUT_FLAG;
use crate::macos::notify::program::clean_to;
use crate::state::Terminals;

/// The flag that turns this process into the daemon.
///
/// Named like `--tervin-hook` and for the same reason: it is Tervin talking to itself
/// rather than an option anyone is meant to type, and a prefix nobody would reach for
/// by accident cannot be confused with an argument meant for something else.
pub const DAEMON_FLAG: &str = "--tervin-daemon";

/// What the daemon itself needs: its home and account, and where its sockets and files are.
const OWN_ENVIRONMENT: [&str; 7] = [
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "XDG_DATA_HOME",
    "XDG_CONFIG_HOME",
    "XDG_RUNTIME_DIR",
];

/// How long a daemon with no client and no live pane waits before exiting.
///
/// Such a daemon is holding nothing: there is no build to lose and no window watching.
/// The only argument against exiting the instant the last client leaves is that a
/// reload reconnects within seconds, and respawning a daemon per reload would make
/// working on Tervin slower rather than faster. Five minutes covers a reload, a
/// relaunch and a walk to the kettle, and leaves nothing behind for longer than that.
///
/// The default rather than the rule: `--idle-timeout` moves it, within the bounds below.
pub const DEFAULT_IDLE_TIMEOUT: Duration = Duration::from_secs(5 * 60);

/// How long a start waits for a new daemon to answer.
///
/// A process start and a `bind`, which is milliseconds — but the binary is tens of
/// megabytes and the first launch after a build pages all of it in off a cold disk.
/// Ten seconds is far more than that and still short enough to fail rather than hang.
const START_PATIENCE: Duration = Duration::from_secs(10);

/// How long a stop waits for the daemon to go.
///
/// Shutting down is hanging up on the clients and killing the children, which is
/// signals and `waitpid`. Ten seconds is generous for that, and past it saying so and
/// naming the pid is more use than waiting longer.
const STOP_PATIENCE: Duration = Duration::from_secs(10);

/// How often `start` and `stop` look to see whether what they asked for has happened.
///
/// Short, because both are commands a person is waiting on at a prompt.
const POLL_INTERVAL: Duration = Duration::from_millis(50);

/// Most bytes of daemon log kept across restarts.
///
/// The daemon writes one line when it starts and one when it ends, so this only fills
/// when something is failing over and over — which is exactly when the log matters and
/// exactly when it can run away. A megabyte is tens of thousands of those lines and
/// still a file that opens instantly. It is emptied rather than trimmed: half a line at
/// the front of a log is worse than a log that starts at a stated moment.
const MAX_LOG_BYTES: u64 = 1024 * 1024;

/// How long the supervisor may take to say what it holds. It answers out of its own tables, and
/// quitting waits for this on the main thread.
const ASK_PATIENCE: Duration = Duration::from_secs(1);

/// How long one terminal may take to end. The supervisor gives a program a quarter of a second
/// after the hangup, and then kills it.
const END_PATIENCE: Duration = Duration::from_secs(3);

/// Whether this build may start a supervisor. The automation build only uses one that is there:
/// its scenarios start their own, and its harness ends the app and not what the app started.
pub const MAY_START: bool = !cfg!(any(feature = "e2e", feature = "e2e-live"));

/// Whether the person has Tervin keep terminals running: the `appearance` setting's `keepTerminals`, on
/// when absent, and only while the last session is reopened, because nothing else would show
/// the terminals again and each launch would leave more of them behind.
pub fn wanted(store: &block_engine::Store) -> bool {
    let keep = store
        .kv_get("appearance")
        .ok()
        .flatten()
        .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
        .and_then(|v| v["keepTerminals"].as_bool())
        .unwrap_or(true);
    keep && crate::window::restore_enabled(store)
}

/// A pane's id without the word every one of them starts with.
pub fn bare_id(id: &str) -> &str {
    id.strip_prefix("pane_").unwrap_or(id)
}

/// One terminal that goes on without the window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Kept {
    pub pane_id: String,
    /// The program in front. Its arguments are never read: they can hold a password.
    pub program: Option<String>,
    pub cwd: Option<String>,
    /// The tab it is shown in, where this Tervin shows it.
    pub tab: Option<u32>,
    /// Where it is in words, for a pane the tab's number does not place (#930).
    pub at: Option<String>,
    /// Whether this Tervin could show it: false for one a supervisor of another version holds.
    pub showable: bool,
    /// A shell is in front, and not something it runs.
    #[serde(skip)]
    pub at_shell: bool,
    /// The same, with nothing else in its group: all that says a terminal no window shows is idle.
    /// shortcut: a pane whose own program is a shell script that runs nothing but the shell's own
    /// words looks the same, because arguments are never read. It goes on after a quit.
    #[serde(skip)]
    pub idle: bool,
}

/// The names a shell runs under. Any other program that is a terminal's own is something running.
const SHELLS: [&str; 10] = [
    "zsh", "bash", "fish", "nu", "pwsh", "sh", "dash", "ksh", "tcsh", "csh",
];

impl Kept {
    fn of(held: Held, showable: bool) -> Self {
        let doing = held.child.as_ref().map(process::doing).unwrap_or_default();
        let shell = |name: &String| SHELLS.contains(&name.trim_start_matches('-'));
        let at_shell = doing.itself && doing.program.as_ref().is_some_and(shell);
        Self {
            at_shell,
            idle: at_shell && doing.alone,
            pane_id: held.pane_id.to_string(),
            // Any program names itself and any folder is named by whoever made it.
            program: doing.program.map(|name| clean_to(&name, 40)),
            cwd: doing.cwd.map(|path| clean_to(&path, 200)),
            tab: None,
            at: None,
            showable,
        }
    }

    /// As much of the id as a person has to read or type: what `git` shows of a commit.
    pub fn short_id(&self) -> &str {
        let id = bare_id(&self.pane_id);
        id.get(..8).unwrap_or(id)
    }

    /// `npm in shop`, for a question that has one line for it.
    pub fn name(&self) -> String {
        let unnamed = format!("terminal {}", self.short_id());
        let program = self.program.as_deref().unwrap_or(&unnamed);
        let folder = self.cwd.as_deref().map(Path::new).and_then(Path::file_name);
        match folder {
            Some(folder) => format!("{program} in {}", folder.to_string_lossy()),
            None => program.to_string(),
        }
    }
}

/// Everything the supervisor on `socket` keeps running. Empty where nothing is listening.
pub fn list(socket: &Path) -> Result<Vec<Kept>, String> {
    let Some(mut inquiry) = ask(socket)? else {
        return Ok(Vec::new());
    };
    let showable = inquiry.protocol() == terminal_core::daemon::PROTOCOL_VERSION;
    let held = inquiry.held().map_err(unanswered)?;
    Ok(held.into_iter().map(|h| Kept::of(h, showable)).collect())
}

/// End one terminal, and answer once it has ended.
pub fn end(socket: &Path, pane_id: &PaneId) -> Result<(), String> {
    match ask(socket)? {
        Some(mut inquiry) => inquiry.end(pane_id, END_PATIENCE).map_err(unanswered),
        None => Ok(()),
    }
}

fn ask(socket: &Path) -> Result<Option<Inquiry>, String> {
    use std::io::ErrorKind::{ConnectionRefused, NotFound};
    match Inquiry::open(socket, ASK_PATIENCE) {
        Ok(inquiry) => Ok(Some(inquiry)),
        // Nothing listening is an answer only where no process holds the lock either.
        Err(e)
            if matches!(e.kind(), ConnectionRefused | NotFound)
                && running_daemon_pid(socket).is_none() =>
        {
            Ok(None)
        }
        Err(e) => Err(unanswered(e)),
    }
}

fn unanswered(e: std::io::Error) -> String {
    format!("the process that keeps terminals running did not answer: {e}")
}

/// The question an update asks: the supervisor's version, this one's, and what would end.
pub type AsksToReplace<'a> = &'a dyn Fn(&str) -> bool;

/// The panes' owner for this launch, started here if nothing answers.
///
/// `replace` is asked before a supervisor of another version is ended, with the sentence that
/// names what ends with it. What cannot be had falls back to this process, and says so.
pub fn open(socket: &Path, exe: &Path, replace: AsksToReplace) -> Terminals {
    let used = match DaemonClient::connect(socket) {
        Ok(client) => Ok(client),
        Err(ClientError::Connect { .. }) => started(exe, socket),
        Err(ClientError::VersionSkew { daemon, client }) => {
            make_way(socket, daemon, client, replace).and_then(|()| started(exe, socket))
        }
        Err(e) => Err(format!(
            "The process that keeps terminals running could not be used, so new terminals end \
             when Tervin quits: {e}"
        )),
    };
    match used {
        // The connection that was made and not a second one: a supervisor that ended in
        // between would otherwise be a window that keeps nothing and does not say so.
        Ok(client) => Terminals::over(socket, client).restarted_with(exe),
        Err(why) => Terminals::fallen_back(socket, why),
    }
}

fn started(exe: &Path, socket: &Path) -> Result<Arc<DaemonClient>, String> {
    start(exe, socket, DEFAULT_IDLE_TIMEOUT)
        .and_then(|()| DaemonClient::connect(socket).map_err(|e| e.to_string()))
        .map_err(|why| {
            format!(
                "Tervin could not start the process that keeps terminals running, so they end \
                 when Tervin quits: {why}"
            )
        })
}

/// Most terminals one question names. An alert does not scroll, and past this its buttons could
/// be off a small screen. More than this are left alone, for Settings to list.
const MOST_ASKED_ABOUT: usize = 40;

/// End a supervisor of another version, if nothing runs in it or the person says to.
///
/// What was agreed to is the terminals that were named, so those are ended one by one, by id, and
/// one that was opened while the question was up is asked about in its turn. Only an empty
/// supervisor is stopped.
fn make_way(socket: &Path, theirs: u32, ours: u32, replace: AsksToReplace) -> Result<(), String> {
    let stays = "New terminals open in this window and end when Tervin quits.";
    loop {
        // Never on a list that could not be read: what it would end could not be named.
        let running = list(socket).map_err(|why| {
            format!(
                "Terminals from another version of Tervin may still be running, and {why}. They \
                 were left as they are. {stays}"
            )
        })?;
        if running.is_empty() {
            return stop(socket);
        }
        let names: Vec<String> = running.iter().map(Kept::name).collect();
        let count = match running.len() {
            1 => "1 terminal".to_string(),
            n => format!("{n} terminals"),
        };
        let question = format!(
            "Another version of Tervin keeps {count} running, and this one cannot show them: \
             it was made for version {ours} of the way the two talk, and theirs is {theirs}.\n\n{}\n\n\
             If you keep them, they go on where you cannot see them, and new terminals end when \
             Tervin quits. Settings, Shell lists them and can stop each one.",
            crate::quit::all_listed("Closing them ends:", &names)
        );
        if running.len() > MOST_ASKED_ABOUT || !replace(&question) {
            return Err(format!(
                "{count} from another version of Tervin still run, and this one cannot show them. \
                 Settings, Shell lists them. {stays}"
            ));
        }
        for one in &running {
            end(socket, &PaneId::from_external(one.pane_id.clone())).map_err(|why| {
                format!("A terminal from another version of Tervin was not closed: {why}. {stays}")
            })?;
        }
    }
}

/// Start a daemon on `socket`, and answer once it does. One already there is the answer too.
pub fn start(exe: &Path, socket: &Path, idle_timeout: Duration) -> Result<(), String> {
    // The socket's directory as well: under a deep home `ensure_dirs` may leave the temp
    // fallback to whoever binds in it (#407), and the daemon binds there.
    let made = paths::ensure_dirs().and_then(|()| match socket.parent() {
        Some(dir) => paths::create_socket_dir(dir),
        None => Ok(()),
    });
    made.map_err(|err| format!("could not create Tervin's own directories: {err}"))?;

    let mut child = spawn_detached(exe, socket, idle_timeout)
        .map_err(|err| format!("could not start the daemon: {err}"))?;

    // "Started" means observed answering. A process that exists is not a daemon that
    // serves, and reporting success off the spawn alone would be claiming a capability
    // from configuration.
    let deadline = Instant::now() + START_PATIENCE;
    let answer = loop {
        if std::os::unix::net::UnixStream::connect(socket).is_ok() {
            break Ok(());
        }
        // One that lost a race to another start leaves that one holding the lock, about to
        // listen.
        if let (Ok(Some(status)), None) = (child.try_wait(), running_daemon_pid(socket)) {
            break Err(format!(
                "the daemon exited immediately ({status}); its reason is in {}",
                log_path().display()
            ));
        }
        if Instant::now() >= deadline {
            break Err(format!(
                "the daemon did not answer {} within {}; see {}",
                socket.display(),
                round_secs(START_PATIENCE),
                log_path().display()
            ));
        }
        std::thread::sleep(POLL_INTERVAL);
    };
    // Waited for, or one that ends while this process runs stays a zombie of it.
    let _ = std::thread::Builder::new()
        .name("tervin-daemon-reap".to_string())
        .spawn(move || child.wait());
    answer
}

/// Stop the daemon on `socket`, and every terminal in it, and answer once it has gone.
pub fn stop(socket: &Path) -> Result<(), String> {
    let Some(pid) = running_daemon_pid(socket) else {
        return Ok(());
    };
    // The lock's file outlives whoever wrote it, and one taken over a moment ago can still hold
    // the last holder's number. So the process that serves the socket has to say it too, and the
    // connection is held until the signal has gone out.
    let serving = std::os::unix::net::UnixStream::connect(socket).map_err(unanswered)?;
    #[cfg(target_os = "macos")]
    {
        use std::os::fd::AsRawFd;
        let peer = crate::peer::peer_pid(serving.as_raw_fd())?;
        if peer != pid {
            return Err(format!(
                "pid {pid} holds the lock on {} and pid {peer} serves it, so neither was stopped",
                socket.display()
            ));
        }
    }
    let Ok(pid_t) = libc::pid_t::try_from(pid) else {
        return Err(format!(
            "{pid} is not a process id this system could have issued"
        ));
    };
    // SAFETY: `kill` sends one signal to one process id and touches nothing in this
    // process. The id came from the lock file of a daemon still holding its lock.
    if unsafe { libc::kill(pid_t, libc::SIGTERM) } != 0 {
        let err = std::io::Error::last_os_error();
        return Err(format!("could not signal the daemon at pid {pid}: {err}"));
    }
    drop(serving);

    // Waited for rather than assumed. The lock going is the daemon's process ending,
    // which is the only evidence that the panes it owned have actually gone with it.
    let deadline = Instant::now() + STOP_PATIENCE;
    while Instant::now() < deadline {
        if running_daemon_pid(socket).is_none() {
            return Ok(());
        }
        std::thread::sleep(POLL_INTERVAL);
    }
    Err(format!(
        "the daemon at pid {pid} was asked to stop and has not, {} later; it still \
         holds {}",
        round_secs(STOP_PATIENCE),
        socket.display()
    ))
}

/// Start the daemon in a session of its own.
///
/// The idle timeout travels on the command line rather than through the environment, so
/// the policy a running daemon is holding to can be read out of `ps` by anyone wondering
/// why theirs went — or did not.
///
/// It is given [`OWN_ENVIRONMENT`] and nothing else. A pane is sent the window's whole
/// environment when it opens, so a variable kept here would only be one a later window does
/// not have: a stale `SSH_AUTH_SOCK`, or a key somebody exported for one afternoon.
fn spawn_detached(
    exe: &Path,
    socket: &Path,
    idle_timeout: Duration,
) -> std::io::Result<std::process::Child> {
    let log = open_log()?;
    let mut command = Command::new(exe);
    command
        .env_clear()
        .envs(
            OWN_ENVIRONMENT
                .iter()
                .filter_map(|key| Some((key, std::env::var_os(key)?))),
        )
        // Or it would hold the folder it was started from, and the disk that is on.
        .current_dir("/")
        .arg(DAEMON_FLAG)
        .arg(socket)
        .arg(IDLE_TIMEOUT_FLAG)
        .arg(format!("{}s", idle_timeout.as_secs()))
        // No stdin at all: a detached process has no terminal to read one from, and an
        // inherited one would leave it competing with the shell for the keyboard.
        .stdin(Stdio::null())
        .stdout(log.try_clone()?)
        .stderr(log);

    // SAFETY: `pre_exec` runs between `fork` and `exec`, where only async-signal-safe
    // calls are allowed. This closure makes one — `setsid` — and constructs an
    // `io::Error` from `errno`, which stores an integer and allocates nothing.
    unsafe {
        use std::os::unix::process::CommandExt;
        command.pre_exec(|| {
            // The point of the whole spawn. Without a session of its own the daemon
            // stays in the process group of whatever started it, and the hangup that
            // ends that group ends the daemon with it — which is the failure this
            // subsystem exists to remove. A `setsid` that fails is reported, never
            // carried past: a daemon that only looks detached is worse than none.
            if libc::setsid() == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }

    command.spawn()
}

/// Where the daemon's own output goes.
pub fn log_path() -> PathBuf {
    paths::runtime_dir().join("daemon.log")
}

fn open_log() -> std::io::Result<std::fs::File> {
    open_log_at(&log_path())
}

/// [`open_log`] as a function of the path, so what it leaves on disk can be tested
/// without writing into the developer's own runtime directory.
fn open_log_at(path: &Path) -> std::io::Result<std::fs::File> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    if std::fs::metadata(path).is_ok_and(|meta| meta.len() > MAX_LOG_BYTES) {
        std::fs::remove_file(path)?;
    }
    // 0600 for the same reason the socket beside it is: this file records when panes
    // were open and what ended them, which is nobody else's business on a shared
    // machine. Appended to, so a daemon that fails to start twice leaves both attempts.
    let file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(path)?;
    // `mode` applies only when this call creates the file, so a log an earlier build
    // left behind at a wider umask would keep that width for as long as it exists —
    // and this one is appended to rather than replaced, so that is for ever. Narrowed
    // afterwards for the reason `paths::write_private` gives: what decides who can read
    // a file is the mode it has now, not the mode whoever created it asked for.
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    Ok(file)
}

/// A duration as the unit a person would have written it in.
///
/// Only ever applied to this module's and `daemon.rs`'s constants, which are whole seconds, whole minutes or
/// whole days; nothing here tries to be a general formatter. `{:?}` on a `Duration`
/// would say "604800s", which is the same fact in a form nobody reads as a week.
pub fn round_secs(duration: Duration) -> String {
    const MINUTE: u64 = 60;
    const DAY: u64 = 24 * 60 * 60;
    let secs = duration.as_secs();

    let days = secs / DAY;
    if days * DAY == secs {
        return units(days, "day");
    }
    let minutes = secs / MINUTE;
    if minutes * MINUTE == secs {
        return units(minutes, "minute");
    }
    units(secs, "second")
}

fn units(count: u64, noun: &str) -> String {
    if count == 1 {
        format!("1 {noun}")
    } else {
        format!("{count} {noun}s")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_log_left_by_an_earlier_build_is_narrowed_rather_than_inherited() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().expect("could not make a temporary directory");
        let path = dir.path().join("daemon.log");
        // What a Tervin built before this function set a mode leaves behind: the file is
        // there, it is world-readable, and every later run appends to that same file.
        std::fs::write(&path, "an earlier daemon said this\n").expect("could not write a log");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644))
            .expect("could not widen the log");

        let file = open_log_at(&path).expect("could not open the log");
        drop(file);

        assert_eq!(
            std::fs::metadata(&path)
                .expect("the log must still be there")
                .permissions()
                .mode()
                & 0o777,
            0o600,
            "a log naming when panes were open and what ended them stayed readable by \
             every other account on the machine"
        );
        // And narrowed rather than replaced. `paths::write_private` replaces the file, which is
        // right for a settings file and wrong here: reusing it would take the reason a
        // daemon exited with it.
        assert_eq!(
            std::fs::read_to_string(&path).expect("could not read the log back"),
            "an earlier daemon said this\n"
        );
    }
}
