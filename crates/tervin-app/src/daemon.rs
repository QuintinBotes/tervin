//! `tervin daemon`: the process that owns the pseudo-terminals, and its lifetime.
//!
//! [`terminal_core::daemon`] has the supervisor and the client. What it does not have
//! is a *process* — a `Supervisor` serves for as long as something holds it, and until
//! this module existed the only thing holding one was the app, which is the thing the
//! panes were supposed to outlive. This is where the daemon becomes a process of its
//! own: how it is started, how it is found, when it exits, and what it says when the
//! build that started it and the build asking for it do not agree.
//!
//! ### The same binary
//!
//! `tervin --tervin-daemon <socket>` *is* the daemon, dispatched in `main` before any
//! window, database or Tauri context exists — the arrangement `--tervin-hook` already
//! uses, and for the reasons `docs/ARCHITECTURE.md` gives for it: `current_exe()` is
//! exact where a `PATH` lookup is a guess, and a second executable would have to be
//! bundled into the `.app`, signed, and kept in step with the first.
//!
//! The three words a person actually types — `start`, `status`, `stop` — are parsed by
//! hand. An argument parser is a reasonable dependency for a CLI and this is not one:
//! the whole grammar is one literal and three alternatives, and a build-time
//! dependency in the desktop host is a cost paid by every compile of it.
//!
//! ### Detached on purpose
//!
//! A daemon spawned as an ordinary child dies with the terminal that started its
//! parent, because the hangup goes to the foreground process group and the child is in
//! it. The whole value of this subsystem is that a build survives exactly that, so the
//! spawn calls `setsid` between `fork` and `exec` — a new session with no controlling
//! terminal — and a `setsid` that fails is an error rather than something to carry on
//! past. Its output goes to a log file, because a detached process writing to a
//! terminal that has gone is a process writing into a closed pipe.
//!
//! ### When it exits
//!
//! Three ways, and no others. It is asked to (`tervin daemon stop`, which is a
//! `SIGTERM`); it has been idle — no client attached and no pane running — for its idle
//! timeout, [`DEFAULT_IDLE_TIMEOUT`] unless `--idle-timeout` said otherwise; or nothing
//! has attached to it for [`MAX_DETACHED`], which is the cap that stops a forgotten
//! daemon being immortal. The middle one costs nothing by construction. The other two
//! can end a running process, so each says what it ended, in the log, before it goes.
//!
//! The idle timeout is the one of the three that is configurable, and only that one.
//! Shortening it is a choice about this machine — a laptop where a daemon left over
//! from the morning is clutter — and it can be made safely because an idle daemon holds
//! nothing. The hard cap is not offered, because a cap somebody can raise to a century
//! is not a cap; and there is no way to ask for a daemon that never idles out, because
//! the number that would express it is [`MAX_DETACHED`] and that limit already exists.
//!
//! What is deliberately *not* here is anything that ends a daemon to make room for a
//! newer one. A daemon speaking an older protocol is refused and explained by both
//! halves of [`terminal_core::daemon`]; it is not killed, because it is the one holding
//! the user's running processes and a newer binary turning up is not a reason to lose
//! them.
//!
//! ### What this does not do
//!
//! It does not start itself. A daemon exists because somebody ran `tervin daemon start`;
//! a window that finds none owns its own pseudo-terminals and says so, in Settings and
//! in every pane it restores. That is `crate::state::Terminals::connect`'s decision
//! rather than this module's, and the argument for it is written there.
//!
//! Nor does it end anything to make room for itself: a daemon speaking an older protocol
//! is refused and explained by both halves of [`terminal_core::daemon`], never killed,
//! because it is the one holding the user's running processes.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use terminal_core::daemon::server::running_daemon_pid;
use terminal_core::daemon::{ClientError, DaemonClient, Supervisor, PROTOCOL_VERSION};
use tervin_core::paths;

/// The flag that turns this process into the daemon.
///
/// Named like `--tervin-hook` and for the same reason: it is Tervin talking to itself
/// rather than an option anyone is meant to type, and a prefix nobody would reach for
/// by accident cannot be confused with an argument meant for something else.
const DAEMON_FLAG: &str = "--tervin-daemon";

/// The daemon's socket, inside [`paths::socket_dir`].
///
/// Short on purpose. `socket_dir` budgets twenty bytes for a socket's name because the
/// hook socket needs nineteen, and a Unix socket path is capped near a hundred and four
/// bytes in total — so a descriptive name here would be spent out of the same allowance
/// that keeps this bindable under a deep home directory.
const SOCKET_NAME: &str = "daemon.sock";

/// How long the daemon waits between looking at its own state.
///
/// This is the worst case a person waits for `tervin daemon stop` to be noticed, which
/// is what sets it: a quarter of a second is below the threshold where a command feels
/// like it has stalled. The cost is four wakeups a second on an otherwise idle process,
/// far less than a single pane's pump already costs while a shell sits at a prompt.
const SUPERVISION_TICK: Duration = Duration::from_millis(250);

/// How long a daemon with no client and no live pane waits before exiting.
///
/// Such a daemon is holding nothing: there is no build to lose and no window watching.
/// The only argument against exiting the instant the last client leaves is that a
/// reload reconnects within seconds, and respawning a daemon per reload would make
/// working on Tervin slower rather than faster. Five minutes covers a reload, a
/// relaunch and a walk to the kettle, and leaves nothing behind for longer than that.
///
/// The default rather than the rule: `--idle-timeout` moves it, within the bounds below.
const DEFAULT_IDLE_TIMEOUT: Duration = Duration::from_secs(5 * 60);

/// The shortest idle timeout `--idle-timeout` will accept.
///
/// One second is four turns of [`SUPERVISION_TICK`], which is the resolution the loop
/// can actually answer at — asking for less would be asking for a promise the daemon
/// cannot keep, and the honest answer to that is to refuse rather than to round. It is
/// short enough to be startling: a daemon started with this exits about a second after
/// `tervin daemon start` confirms it, if nothing has connected in between. That is what
/// was asked for, and `start` says the number back so it is not a surprise.
const MIN_IDLE_TIMEOUT: Duration = Duration::from_secs(1);

/// How long a daemon nobody has attached to keeps running, whatever it holds.
///
/// The cap that stops a forgotten daemon being immortal, and the one bound here that
/// can cost a user something: panes still running when it expires end with the daemon.
/// Seven days is chosen to be longer than any weekend — the longest gap a real "leave
/// it and come back to it" produces — so reaching it means nothing has looked at this
/// daemon across an entire week. It writes down what it ended before it goes.
///
/// Also the ceiling on `--idle-timeout`, because this fires whatever that one says: an
/// idle timeout past it is a setting that could never take effect, and accepting one
/// would be accepting a number the daemon does not intend to honour.
const MAX_DETACHED: Duration = Duration::from_secs(7 * 24 * 60 * 60);

/// How long `tervin daemon start` waits for a new daemon to answer.
///
/// A process start and a `bind`, which is milliseconds — but the binary is tens of
/// megabytes and the first launch after a build pages all of it in off a cold disk.
/// Ten seconds is far more than that and still short enough to fail rather than hang.
const START_PATIENCE: Duration = Duration::from_secs(10);

/// How long `tervin daemon stop` waits for the daemon to go.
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

/// Nothing was wrong.
const EXIT_OK: i32 = 0;
/// The command could not do what was asked, and said why on stderr.
const EXIT_FAILED: i32 = 1;
/// The words after `daemon` were not ones this build knows.
const EXIT_USAGE: i32 = 2;
/// `status` looked, and nothing is running.
///
/// Not a failure — the question was answered — but a separate code so a script can
/// branch on it without parsing English. 3 is what `systemctl status` returns for the
/// same answer, and borrowing a convention costs nothing.
const EXIT_NOT_RUNNING: i32 = 3;

const USAGE: &str = "\
usage: tervin daemon <start|status|stop>

  start [--idle-timeout <duration>]
          start a daemon if none is listening, and wait until it answers
  status  what the running daemon owns, or that nothing is running
  stop    stop the running daemon; the panes it owns end with it

A <duration> is a whole number of seconds, or a number with a unit: 90s, 10m, 2h. It
says how long a daemon holding no pane and carrying no client waits before it exits;
one holding a pane is not idle and is not affected by it.";

/// The option that moves the idle timeout, on `daemon start` and on the daemon itself.
const IDLE_TIMEOUT_FLAG: &str = "--idle-timeout";

/// Set by the signal handler, read by the supervision loop.
static STOP_REQUESTED: AtomicBool = AtomicBool::new(false);

/// Where this build's daemon listens.
pub fn socket_path() -> PathBuf {
    paths::socket_dir().join(SOCKET_NAME)
}

/// The socket to serve on, if this process was started as the daemon.
///
/// Shaped like `hook_socket_from_args` so the two dispatches in `main` read the same
/// way. A flag with no value after it is not a daemon run: serving on a path nobody
/// gave us would be inventing one.
fn socket_from_args<I, S>(args: I) -> Option<PathBuf>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut iter = args.into_iter();
    while let Some(arg) = iter.next() {
        if arg.as_ref() == DAEMON_FLAG {
            return iter.next().map(|s| PathBuf::from(s.as_ref()));
        }
    }
    None
}

/// Serve, if these arguments say to. `None` means they do not.
///
/// The one entry point `main` uses, so everything a serving run needs is parsed in one
/// place. A malformed `--idle-timeout` ends the process here rather than being ignored:
/// carrying on with the default would leave a daemon running to a policy nobody asked
/// for, and the person who typed it would have no way to tell.
pub fn serve_from_args(args: &[String]) -> Option<i32> {
    let socket = socket_from_args(args)?;
    let idle_timeout = match idle_timeout_from_args(args) {
        Ok(Some(timeout)) => timeout,
        Ok(None) => DEFAULT_IDLE_TIMEOUT,
        Err(problem) => {
            note(&problem);
            return Some(EXIT_USAGE);
        }
    };
    Some(serve(&socket, idle_timeout))
}

/// The idle timeout these arguments ask for, if they ask for one.
///
/// `Ok(None)` is "nothing was said", which is the ordinary case and takes the default.
/// Everything else is either a duration or a sentence about why it is not one.
fn idle_timeout_from_args(args: &[String]) -> Result<Option<Duration>, String> {
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        if arg != IDLE_TIMEOUT_FLAG {
            continue;
        }
        let Some(value) = iter.next() else {
            return Err(format!(
                "{IDLE_TIMEOUT_FLAG} needs a duration after it, such as 10m"
            ));
        };
        return parse_idle_timeout(value).map(Some);
    }
    Ok(None)
}

/// A duration written the way a person writes one, inside the bounds the daemon honours.
///
/// Bare digits are seconds, which is the unit a script reaches for. The refusals name
/// the bound rather than the value, because "5s is too short" is only useful next to
/// what short means here.
fn parse_idle_timeout(text: &str) -> Result<Duration, String> {
    // Sliced by byte, which is sound here and would not be in general: no continuation
    // byte of a multi-byte character can be `s`, `m` or `h` — they all have the top bit
    // set — so a last byte matching one of these is a whole character and the index
    // before it is a boundary. Anything else takes the string untouched.
    let (digits, seconds_per_unit) = match text.as_bytes().last() {
        Some(b's') => (&text[..text.len() - 1], 1),
        Some(b'm') => (&text[..text.len() - 1], 60),
        Some(b'h') => (&text[..text.len() - 1], 60 * 60),
        _ => (text, 1),
    };
    let count: u64 = digits
        .parse()
        .map_err(|_| format!("`{text}` is not a duration; write 90s, 10m or 2h"))?;
    // Saturating rather than wrapping: `4294967296h` is a number this arithmetic cannot
    // hold, and the answer to it is the ceiling's refusal below, not a small duration
    // that looks like it was accepted.
    let asked = Duration::from_secs(count.saturating_mul(seconds_per_unit));

    if asked < MIN_IDLE_TIMEOUT {
        return Err(format!(
            "an idle timeout of {text} is shorter than {}, which is the shortest the daemon can \
             answer to",
            round_secs(MIN_IDLE_TIMEOUT)
        ));
    }
    if asked > MAX_DETACHED {
        return Err(format!(
            "an idle timeout of {text} is longer than {}, after which a daemon nobody has \
             attached to exits anyway; it would never be reached",
            round_secs(MAX_DETACHED)
        ));
    }
    Ok(asked)
}

/// Handle `tervin daemon …`, or hand the arguments back untouched.
///
/// `None` means these were not our words and the app should start normally. Anything
/// beginning with `daemon` is ours, including a misspelling of a subcommand: silently
/// opening a window because the third word was wrong would be the worst of the
/// available answers.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != "daemon" {
        return None;
    }
    let socket = socket_path();
    match rest.first().map(String::as_str) {
        Some("start") => Some(match idle_timeout_for_start(&rest[1..]) {
            Ok(idle_timeout) => start(&socket, idle_timeout),
            Err(problem) => {
                eprintln!("tervin: {problem}\n\n{USAGE}");
                EXIT_USAGE
            }
        }),
        Some("status") if rest.len() == 1 => Some(status(&socket)),
        Some("stop") if rest.len() == 1 => Some(stop(&socket)),
        _ => {
            eprintln!("{USAGE}");
            Some(EXIT_USAGE)
        }
    }
}

/// What `daemon start`'s remaining words say the idle timeout should be.
///
/// The whole grammar is one optional option, so anything else is refused by name rather
/// than skipped: a word this build does not know is far more likely to be a typo for one
/// it does than something to carry on past.
fn idle_timeout_for_start(rest: &[String]) -> Result<Duration, String> {
    match rest {
        [] => Ok(DEFAULT_IDLE_TIMEOUT),
        [flag, value] if flag == IDLE_TIMEOUT_FLAG => parse_idle_timeout(value),
        [flag] if flag == IDLE_TIMEOUT_FLAG => Err(format!(
            "{IDLE_TIMEOUT_FLAG} needs a duration after it, such as 10m"
        )),
        [unknown, ..] => Err(format!("`{unknown}` is not something `daemon start` takes")),
    }
}

// ------------------------------------------------------------------- being the daemon

/// Serve on `socket` until asked to stop, or until the lifetime policy says so.
///
/// The return is this process's exit status. Everything it writes goes to whatever
/// stdio it was given, which for a daemon spawned by [`start`] is the log file.
fn serve(socket: &Path, idle_timeout: Duration) -> i32 {
    let supervisor = match Supervisor::bind(socket) {
        Ok(supervisor) => supervisor,
        Err(err) => {
            // Named rather than swallowed: this is the message that tells the person
            // reading the log why a `daemon start` gave up waiting.
            note(&format!("could not serve {}: {err}", socket.display()));
            return EXIT_FAILED;
        }
    };

    if let Err(err) = catch_stop_signals() {
        // Refused rather than run anyway. A daemon that cannot hear `SIGTERM` is one
        // `tervin daemon stop` cannot end, and a process holding the user's PTYs with
        // no way to ask it to let go is worse than no daemon at all.
        note(&format!("could not install the stop handler: {err}"));
        supervisor.shutdown();
        return EXIT_FAILED;
    }

    note(&format!(
        "listening on {} as pid {}, protocol {PROTOCOL_VERSION}, idle timeout {}",
        socket.display(),
        std::process::id(),
        round_secs(idle_timeout)
    ));

    // Both start now: a daemon that is started and never attached to is idle from its
    // first tick, which is what makes `IDLE_TIMEOUT` collect one that was spawned by a
    // launch that then failed.
    let mut last_client = Instant::now();
    let mut last_work = Instant::now();

    let ending = loop {
        std::thread::sleep(SUPERVISION_TICK);

        if STOP_REQUESTED.load(Ordering::SeqCst) {
            break Ending::Asked;
        }

        let clients = supervisor.client_count();
        let panes = supervisor.pane_ids().len();
        let now = Instant::now();
        if clients > 0 {
            last_client = now;
        }
        if clients > 0 || panes > 0 {
            last_work = now;
        }

        if let Some(ending) = ending_now(last_work.elapsed(), last_client.elapsed(), idle_timeout) {
            break ending;
        }
    };

    // Read before the shutdown, because the shutdown is what ends them.
    let panes = supervisor.pane_ids().len();
    note(&format!(
        "stopping: {}",
        ending.describe(panes, idle_timeout)
    ));

    supervisor.shutdown();
    // Dropping the supervisor drops the registry, and `PtySession`'s own `Drop` kills
    // each child. That is the whole of the cost the message above named.
    drop(supervisor);
    EXIT_OK
}

/// Whether this tick is the one to stop on, and why.
///
/// Lifted out of the supervision loop so both bounds can be asserted without waiting
/// for either. The idle timeout is minutes and the detached cap is seven days, and a
/// test that waited for the second is a test nobody would run — so before this existed
/// the cap was read in one place, never observed anywhere, and grouped in the docs with
/// two behaviours that *are* driven against a real daemon process.
///
/// What it still cannot say is that a daemon left alone for a week exits. That is this
/// rule plus a loop, a clock and a process, and nothing observes it. `daemon_lifecycle.rs`
/// drives the idle timeout end to end because a second is a length a test can wait; the
/// cap has no equivalent, and saying so is the alternative to implying otherwise.
fn ending_now(
    since_work: Duration,
    since_client: Duration,
    idle_timeout: Duration,
) -> Option<Ending> {
    // Idle is asked first, and the order carries a claim rather than a preference: a
    // daemon that has been idle long enough is one holding no panes, so it is already
    // gone by the time the cap could apply. That is what leaves `Forgotten` meaning
    // "still holding something after a week" — which is the only reading under which
    // its message naming what it ends is worth printing.
    if since_work >= idle_timeout {
        return Some(Ending::Idle);
    }
    if since_client >= MAX_DETACHED {
        return Some(Ending::Forgotten);
    }
    None
}

/// Why the daemon is exiting.
enum Ending {
    Asked,
    Idle,
    Forgotten,
}

impl Ending {
    /// One line for the log, naming what this ending costs.
    ///
    /// `idle_timeout` is passed in rather than read from a constant because it is no
    /// longer one: the line has to name the number this daemon was actually running to,
    /// or it would be reporting the default at a daemon started with something else.
    fn describe(&self, panes: usize, idle_timeout: Duration) -> String {
        match self {
            Self::Asked => format!("asked to stop; {}", ended(panes)),
            // No `ended` here on purpose: this ending is only reached with nothing
            // running, so quoting a count would imply it could have been otherwise.
            Self::Idle => format!(
                "no client and no pane for {}, so there was nothing left to hold",
                round_secs(idle_timeout)
            ),
            Self::Forgotten => format!(
                "no client has attached for {}; {}",
                round_secs(MAX_DETACHED),
                ended(panes)
            ),
        }
    }
}

fn ended(panes: usize) -> String {
    match panes {
        0 => "nothing was running in it".to_string(),
        1 => "1 running pane ends with it".to_string(),
        many => format!("{many} running panes end with it"),
    }
}

/// A duration as the unit a person would have written it in.
///
/// Only ever applied to the constants above, which are whole seconds, whole minutes or
/// whole days; nothing here tries to be a general formatter. `{:?}` on a `Duration`
/// would say "604800s", which is the same fact in a form nobody reads as a week.
fn round_secs(duration: Duration) -> String {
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

/// Ask the supervision loop to stop, from inside a signal handler.
extern "C" fn note_stop_signal(_signal: libc::c_int) {
    // An atomic store and nothing else. Almost nothing in this file may be called from
    // a signal handler — not allocation, not `println!`, not a mutex — and this is on
    // the short list of what may. `serve` does the rest on its next tick.
    STOP_REQUESTED.store(true, Ordering::SeqCst);
}

/// Catch the three signals that mean "stop", rather than dying on them.
///
/// `SIGTERM` is what [`stop`] sends and what a system shutdown sends. `SIGINT` is
/// Ctrl-C, for a daemon somebody started by hand in a terminal to watch it. `SIGHUP`
/// should never arrive at a process that has called `setsid`, but a daemon started
/// without going through [`start`] has not, and dying on the default action would skip
/// the socket file's removal and the line in the log that says what was lost.
fn catch_stop_signals() -> std::io::Result<()> {
    for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
        // Through a pointer rather than straight to an integer: a function item is a
        // zero-sized type, and casting one directly to `usize` is the pattern that
        // silently yields a handler address of nothing.
        let handler = note_stop_signal as *const () as libc::sighandler_t;
        // SAFETY: `signal` installs a handler for one signal number. The handler is a
        // real `extern "C"` function with the right signature, valid for the life of
        // the process, and it touches nothing but one static atomic.
        let previous = unsafe { libc::signal(signal, handler) };
        if previous == libc::SIG_ERR {
            return Err(std::io::Error::last_os_error());
        }
    }
    Ok(())
}

// ----------------------------------------------------------------------- the commands

/// `tervin daemon start`.
fn start(socket: &Path, idle_timeout: Duration) -> i32 {
    if let Err(err) = paths::ensure_dirs() {
        eprintln!("tervin: could not create Tervin's own directories: {err}");
        return EXIT_FAILED;
    }

    if let Some(pid) = running_daemon_pid(socket) {
        // Already the state that was asked for. Reported as what is true rather than as
        // an error, and with the pid, so a second `start` in a script is not a failure.
        println!(
            "a daemon is already listening on {} as pid {pid}",
            socket.display()
        );
        if idle_timeout != DEFAULT_IDLE_TIMEOUT {
            // Said, because nothing here restarts the incumbent to apply it — that would
            // end the panes it is holding — and an option that quietly did nothing would
            // leave someone believing they had changed a policy they had not.
            println!(
                "its idle timeout is unchanged; {} applies to a daemon this command starts, and \
                 stopping the one running would end the panes it owns",
                round_secs(idle_timeout)
            );
        }
        return EXIT_OK;
    }

    let mut child = match spawn_detached(socket, idle_timeout) {
        Ok(child) => child,
        Err(err) => {
            eprintln!("tervin: could not start the daemon: {err}");
            return EXIT_FAILED;
        }
    };

    // "Started" means observed answering. A process that exists is not a daemon that
    // serves, and reporting success off the spawn alone would be claiming a capability
    // from configuration.
    let deadline = Instant::now() + START_PATIENCE;
    loop {
        if std::os::unix::net::UnixStream::connect(socket).is_ok() {
            break;
        }
        if let Ok(Some(status)) = child.try_wait() {
            eprintln!(
                "tervin: the daemon exited immediately ({status}); its reason is in {}",
                log_path().display()
            );
            return EXIT_FAILED;
        }
        if Instant::now() >= deadline {
            eprintln!(
                "tervin: the daemon did not answer {} within {}; see {}",
                socket.display(),
                round_secs(START_PATIENCE),
                log_path().display()
            );
            return EXIT_FAILED;
        }
        std::thread::sleep(POLL_INTERVAL);
    }

    // Read back rather than assumed from the spawn: if two `start`s raced, the daemon
    // now holding the socket may not be the one this call created.
    match running_daemon_pid(socket) {
        Some(pid) => println!("daemon listening on {} as pid {pid}", socket.display()),
        None => println!("daemon listening on {}", socket.display()),
    }
    // The lifetime policy, stated at the moment it is chosen. A daemon is a process
    // somebody has to remember; how long it stays if nothing uses it is the one thing
    // about it worth knowing at the prompt, and it is the number this command just set.
    println!(
        "it exits after {} with no client and no pane; a pane running keeps it",
        round_secs(idle_timeout)
    );
    EXIT_OK
}

/// `tervin daemon status`.
///
/// The socket line comes first and comes out whatever happens, because "where would it
/// be?" is a question worth answering even — especially — when the answer to "is it
/// running?" is no.
fn status(socket: &Path) -> i32 {
    println!("socket    {}", socket.display());

    let client = match DaemonClient::connect(socket) {
        Ok(client) => client,
        Err(ClientError::Connect { .. }) => {
            // Nothing answered. Whether a process is nonetheless holding the lock is a
            // different state from nothing running at all, and a person debugging a
            // launch that hangs needs them told apart.
            return match running_daemon_pid(socket) {
                Some(pid) => {
                    println!("daemon    pid {pid} holds the lock but did not answer");
                    EXIT_FAILED
                }
                None => {
                    println!("daemon    not running");
                    EXIT_NOT_RUNNING
                }
            };
        }
        Err(err) => {
            // Version skew arrives here, and its message is the whole of what this
            // command has to say: it names both versions and what stopping the daemon
            // would cost. Nothing is stopped on the strength of it.
            if let Some(pid) = running_daemon_pid(socket) {
                println!("daemon    running as pid {pid}");
            }
            eprintln!("tervin: {err}");
            return EXIT_FAILED;
        }
    };

    match running_daemon_pid(socket) {
        Some(pid) => println!("daemon    running as pid {pid}"),
        // A daemon answering without holding the lock is not one this build started.
        // Said, rather than rounded off to "running".
        None => println!("daemon    answering, but holding no lock of Tervin's"),
    }
    // Stated only after the handshake, because that is what makes it an observation:
    // both halves said this number and neither refused the other.
    println!("protocol  {PROTOCOL_VERSION}");

    match client.list() {
        Ok(panes) => {
            let running = panes.iter().filter(|pane| pane.alive).count();
            let finished = panes.len() - running;
            if panes.is_empty() {
                println!("panes     none");
            } else {
                println!("panes     {running} running, {finished} finished");
            }
            EXIT_OK
        }
        Err(err) => {
            eprintln!("tervin: {err}");
            EXIT_FAILED
        }
    }
}

/// `tervin daemon stop`.
fn stop(socket: &Path) -> i32 {
    let Some(pid) = running_daemon_pid(socket) else {
        // The asked-for state already holds. Not an error to reach it twice.
        println!("no daemon is listening on {}", socket.display());
        return EXIT_OK;
    };

    // What it costs, before it costs it, and written down whichever way it goes. A
    // count that could not be read is said as that and never as zero.
    match live_pane_count(socket) {
        Ok(0) => println!("stopping the daemon at pid {pid}; nothing was running in it"),
        Ok(panes) => println!("stopping the daemon at pid {pid}; {}", ended(panes)),
        Err(err) => println!(
            "stopping the daemon at pid {pid}; what it is running could not be read: {err}"
        ),
    }

    let Ok(pid_t) = libc::pid_t::try_from(pid) else {
        eprintln!("tervin: {pid} is not a process id this system could have issued");
        return EXIT_FAILED;
    };
    // SAFETY: `kill` sends one signal to one process id and touches nothing in this
    // process. The id came from the lock file of a daemon still holding its lock.
    if unsafe { libc::kill(pid_t, libc::SIGTERM) } != 0 {
        let err = std::io::Error::last_os_error();
        eprintln!("tervin: could not signal the daemon at pid {pid}: {err}");
        return EXIT_FAILED;
    }

    // Waited for rather than assumed. The lock going is the daemon's process ending,
    // which is the only evidence that the panes it owned have actually gone with it.
    let deadline = Instant::now() + STOP_PATIENCE;
    while Instant::now() < deadline {
        if running_daemon_pid(socket).is_none() {
            println!("stopped");
            return EXIT_OK;
        }
        std::thread::sleep(POLL_INTERVAL);
    }

    eprintln!(
        "tervin: the daemon at pid {pid} was asked to stop and has not, {} later; it still \
         holds {}",
        round_secs(STOP_PATIENCE),
        socket.display()
    );
    EXIT_FAILED
}

/// How many panes the daemon is running, asked over the socket.
fn live_pane_count(socket: &Path) -> Result<usize, ClientError> {
    let client = DaemonClient::connect(socket)?;
    Ok(client.list()?.iter().filter(|pane| pane.alive).count())
}

// -------------------------------------------------------------------- starting it up

/// Start the daemon in a session of its own.
///
/// The idle timeout travels on the command line rather than through the environment, so
/// the policy a running daemon is holding to can be read out of `ps` by anyone wondering
/// why theirs went — or did not.
fn spawn_detached(socket: &Path, idle_timeout: Duration) -> std::io::Result<std::process::Child> {
    let exe = std::env::current_exe()?;
    let log = open_log()?;
    let mut command = Command::new(exe);
    command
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
fn log_path() -> PathBuf {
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

/// One line of the daemon's own account of itself.
///
/// Written straight to stderr rather than through `tracing`: this process never builds
/// a subscriber — it is dispatched before anything in `lib.rs` runs — and a line that
/// went nowhere would be worse than no line.
fn note(message: &str) {
    let stamp = chrono::Local::now().format("%Y-%m-%d %H:%M:%S");
    let mut stderr = std::io::stderr().lock();
    let _ = writeln!(stderr, "{stamp} tervin-daemon: {message}");
    let _ = stderr.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_daemon_run_is_recognised_only_with_a_socket_after_the_flag() {
        assert_eq!(
            socket_from_args(["--tervin-daemon", "/run/d.sock"]),
            Some(PathBuf::from("/run/d.sock"))
        );
        // A flag with nothing after it must not be a daemon run: there is no path to
        // serve on, and picking one would be inventing it.
        assert_eq!(socket_from_args(["--tervin-daemon"]), None);
        assert_eq!(socket_from_args(["daemon", "status"]), None);
    }

    #[test]
    fn anything_beginning_with_daemon_is_answered_rather_than_opening_a_window() {
        let words = |args: &[&str]| -> Vec<String> {
            args.iter().map(|word| (*word).to_string()).collect()
        };
        // A misspelling is ours to refuse. Falling through would open the workspace,
        // which is not what somebody typing `tervin daemon staus` asked for.
        assert_eq!(
            run_subcommand(&words(&["daemon", "staus"])),
            Some(EXIT_USAGE)
        );
        assert_eq!(run_subcommand(&words(&["daemon"])), Some(EXIT_USAGE));
        // Extra words are refused too, rather than ignored: `daemon stop now` reads
        // like it means something.
        assert_eq!(
            run_subcommand(&words(&["daemon", "stop", "now"])),
            Some(EXIT_USAGE)
        );
        // Not ours at all.
        assert_eq!(run_subcommand(&words(&["--version"])), None);
        assert_eq!(run_subcommand(&[]), None);
    }

    #[test]
    fn the_daemon_socket_fits_the_budget_its_directory_reserves() {
        // `socket_dir` promises twenty bytes for a name and its separator. A longer
        // name here would bind fine under a short home and fail under a deep one,
        // which is the failure that budget exists to make impossible.
        const BUDGET: usize = 20;
        const SEPARATOR: usize = 1;
        assert!(
            SOCKET_NAME.len() + SEPARATOR <= BUDGET,
            "`{SOCKET_NAME}` does not fit the allowance `paths::socket_dir` reserves"
        );
    }

    #[test]
    fn an_ending_names_what_it_costs() {
        // The honesty this subsystem turns on: a stop that ends running processes says
        // so, and one that ends nothing does not imply it might have.
        assert!(Ending::Asked
            .describe(2, DEFAULT_IDLE_TIMEOUT)
            .contains("2 running panes end with it"));
        assert!(Ending::Asked
            .describe(0, DEFAULT_IDLE_TIMEOUT)
            .contains("nothing was running"));
        assert!(Ending::Forgotten
            .describe(1, DEFAULT_IDLE_TIMEOUT)
            .contains("1 running pane ends with it"));
        assert!(!Ending::Idle
            .describe(0, DEFAULT_IDLE_TIMEOUT)
            .contains("pane ends"));
        // And it names the timeout this daemon was running to rather than the default,
        // which is the whole reason the number is passed in.
        assert!(Ending::Idle
            .describe(0, Duration::from_secs(90))
            .contains("no client and no pane for 90 seconds"));
    }

    #[test]
    fn a_daemon_nobody_has_attached_to_for_a_week_stops_however_busy_its_panes_are() {
        // A pane doing work, so the idle timeout is never what fires: this is the cap
        // on its own. The two ticks either side of it, because a bound that is only
        // asserted past its edge would pass just as happily on `>` as on `>=`.
        let busy = Duration::ZERO;
        assert!(
            ending_now(busy, MAX_DETACHED - SUPERVISION_TICK, DEFAULT_IDLE_TIMEOUT).is_none(),
            "a daemon still inside the cap was collected"
        );
        assert!(
            matches!(
                ending_now(busy, MAX_DETACHED, DEFAULT_IDLE_TIMEOUT),
                Some(Ending::Forgotten)
            ),
            "a week with nobody attached did not end the daemon, so a forgotten one is \
             immortal after all"
        );
        // And what it then says, which is the half that costs a user something: the
        // panes it was holding end with it, and the line names how many.
        assert!(Ending::Forgotten
            .describe(2, DEFAULT_IDLE_TIMEOUT)
            .contains("7 days"));

        // The order of the two bounds. A daemon that is idle *and* past the cap is
        // holding nothing, and `Idle` is the ending that says so without quoting a
        // count of zero ended panes.
        assert!(matches!(
            ending_now(DEFAULT_IDLE_TIMEOUT, MAX_DETACHED, DEFAULT_IDLE_TIMEOUT),
            Some(Ending::Idle)
        ));

        // What is *not* asserted here, and is asserted nowhere: that a real daemon left
        // alone for seven days exits. This is the rule the supervision loop applies,
        // read at a clock this test supplies. `daemon_lifecycle.rs` drives the idle
        // timeout against a real process because one second is a length a test can wait
        // for; the cap has no equivalent and is unobserved.
    }

    #[test]
    fn an_idle_timeout_is_read_as_written_or_refused_with_the_bound_it_broke() {
        assert_eq!(parse_idle_timeout("90"), Ok(Duration::from_secs(90)));
        assert_eq!(parse_idle_timeout("90s"), Ok(Duration::from_secs(90)));
        assert_eq!(parse_idle_timeout("10m"), Ok(Duration::from_secs(600)));
        assert_eq!(parse_idle_timeout("2h"), Ok(Duration::from_secs(7200)));

        // Each refusal has to say what the bound is, because the value alone is only
        // half the sentence: nobody knows what "too short" means here without it.
        let short = parse_idle_timeout("0").expect_err("zero was accepted as a timeout");
        assert!(short.contains("1 second"), "{short}");
        let long = parse_idle_timeout("8000h").expect_err("a timeout past the cap was accepted");
        assert!(long.contains("7 days"), "{long}");
        // Not an overflow into something small: this many hours is a count a `u64`
        // holds and a number of seconds it does not, and the answer has to be the
        // ceiling's refusal rather than whatever the multiplication wrapped to.
        let huge =
            parse_idle_timeout("9000000000000000h").expect_err("an unholdable number parsed");
        assert!(huge.contains("7 days"), "{huge}");
        assert!(parse_idle_timeout("soon").is_err());
        assert!(parse_idle_timeout("10 m").is_err());
        assert!(parse_idle_timeout("").is_err());
    }

    #[test]
    fn a_start_that_was_given_a_word_it_does_not_know_refuses_rather_than_defaulting() {
        assert_eq!(idle_timeout_for_start(&[]), Ok(DEFAULT_IDLE_TIMEOUT));
        let words = |args: &[&str]| -> Vec<String> {
            args.iter().map(|word| (*word).to_string()).collect()
        };
        assert_eq!(
            idle_timeout_for_start(&words(&["--idle-timeout", "30m"])),
            Ok(Duration::from_secs(30 * 60))
        );
        // A flag with nothing after it, a flag nobody here knows, and a bare word. Each
        // is far likelier to be a mistake than a request to run with the default, and a
        // daemon quietly started on a policy nobody asked for cannot be told from one
        // started on the policy they did.
        assert!(idle_timeout_for_start(&words(&["--idle-timeout"])).is_err());
        assert!(idle_timeout_for_start(&words(&["--forever"])).is_err());
        assert!(idle_timeout_for_start(&words(&["30m"])).is_err());
    }

    #[test]
    fn a_serving_run_carries_its_own_idle_timeout_and_refuses_a_broken_one() {
        let words = |args: &[&str]| -> Vec<String> {
            args.iter().map(|word| (*word).to_string()).collect()
        };
        assert_eq!(
            idle_timeout_from_args(&words(&["--tervin-daemon", "/run/d.sock"])),
            Ok(None)
        );
        assert_eq!(
            idle_timeout_from_args(&words(&[
                "--tervin-daemon",
                "/run/d.sock",
                "--idle-timeout",
                "45s"
            ])),
            Ok(Some(Duration::from_secs(45)))
        );
        assert!(idle_timeout_from_args(&words(&["--idle-timeout", "later"])).is_err());
        // The refusal is what `serve_from_args` turns into an exit rather than a
        // default, which is the half that stops a typo becoming a policy.
        assert_eq!(
            serve_from_args(&words(&[
                "--tervin-daemon",
                "/run/d.sock",
                "--idle-timeout",
                "later"
            ])),
            Some(EXIT_USAGE)
        );
        // And these are not a serving run at all, so nothing is served and no exit code
        // is claimed for them.
        assert_eq!(serve_from_args(&words(&["daemon", "status"])), None);
    }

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
        // And narrowed rather than replaced. `paths::write_private` truncates, which is
        // right for a settings file and wrong here: reusing it would take the reason a
        // daemon exited with it.
        assert_eq!(
            std::fs::read_to_string(&path).expect("could not read the log back"),
            "an earlier daemon said this\n"
        );
    }
}
