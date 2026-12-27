//! One PATH resolution, shared by every lookup and every spawn.
//!
//! A macOS `.app` launched from Finder, the Dock or Spotlight inherits launchd's
//! PATH — `/usr/bin:/bin:/usr/sbin:/sbin` — rather than the one the user's shell
//! builds. Every Homebrew, npm-global, MacPorts and Nix install is invisible to a
//! process that only reads `std::env::var_os("PATH")`, so a released Tervin found
//! none of its agents and reported each as "not found on PATH": Tervin's own short
//! PATH, worded as the user's mistake.
//!
//! Resolution therefore happens here, once, over two search paths: the one this
//! process inherited, and the one an interactive login shell would build. Every
//! `which`-shaped lookup and every adapter spawn goes through it, because a report
//! that finds the binary and a launch that cannot is the same bug twice.
//!
//! ## Why this lives in `tervin-core`
//!
//! It was written in `agent-runtime`, which fixed it for `claude`, `codex` and the
//! ACP agents and for nothing else. `session-manager` kept its own `which` over
//! `std::env::var_os("PATH")` alone, so on the same Finder-launched bundle a
//! Homebrew `tmux` was invisible and the multiplexer list was silently empty.
//! Shell discovery escaped that migration by carrying a hardcoded list of
//! directories, which is the workaround this module exists to replace; it reads
//! [`search_dirs`] now, because a caller that enumerates needs the same two search
//! paths a caller that resolves gets.
//!
//! `tervin-core` is the crate every other one already depends on, so putting it here
//! is what makes "one resolution" true rather than aspirational. It is also why this
//! module is plain blocking code with no runtime of its own: `session-manager` has no
//! async, and a caller that must not block a shared thread wraps
//! [`prime_login_search_path`] itself — `agent-runtime` does exactly that.

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Duration;

/// How long the user's shell gets to print its PATH before Tervin stops waiting.
///
/// An interactive login shell runs version managers and prompt frameworks, some of
/// which hit the network. It is paid at most once per process and off the hot path,
/// so a shell that spends the whole of it costs one discovery rather than every
/// lookup — which is what makes a generous budget nearly free and a tight one
/// expensive.
///
/// It was five seconds, and five was too few. A reported `.app` found no `claude` on
/// a machine that had one: oh-my-zsh with plugins, `compinit` rebuilding its dump and
/// an nvm init went past the budget, the probe was abandoned, and every lookup for the
/// rest of that session ran on launchd's four directories. The number is not a
/// measurement of any particular shell — it is the point past which a person is
/// already reaching for the mouse, spent on the one question whose wrong answer
/// costs them every agent they have installed.
///
/// Deliberately *not* shared with `profile.rs`'s `ALIAS_TIMEOUT`, which sources the
/// same rc files on a different bargain: aliases are a convenience, so a shell that
/// will not answer promptly is simply one that offers nothing. This answer has no
/// such fallback.
const LOGIN_PATH_TIMEOUT: Duration = Duration::from_secs(10);

/// Marks the PATH in the shell's output, so rc-file chatter cannot be mistaken for
/// it. A banner printed without a trailing newline would otherwise run straight
/// into the value.
const PATH_MARKER: &str = "__tervin_path__";

/// What the login shell is asked to print. Its output is parsed, never executed.
const PATH_PROBE: &str = "printf '\\n__tervin_path__%s\\n' \"$PATH\"";

/// The same question in nushell, which needs asking differently.
///
/// nushell does not interpolate inside `"…"` and keeps `PATH` as a list rather than
/// a colon-joined string, so the POSIX spelling above *succeeds* under it and prints
/// the three characters `$PATH` — a non-empty answer that is not a search path, which
/// is worse than no answer. It accepts `-lic` like the others, so nothing else in the
/// probe changes. `char esep` is the platform's entry separator and `char nl` the
/// newline the marker needs in front of it.
///
/// Verified against nu 0.114.1: the POSIX probe returns `__tervin_path__$PATH`, this
/// one returns the real search path.
const NUSHELL_PATH_PROBE: &str =
    "print $\"(char nl)__tervin_path__($env.PATH | str join (char esep))\"";

/// Where a binary is, and what finding it there says about Tervin's own PATH.
///
/// The three failure shapes are separate because they need different things from
/// the reader: install it, nothing, or "Tervin could not check".
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
pub enum Located {
    /// Found on the PATH this process inherited — the ordinary case.
    OnPath(PathBuf),
    /// Found only on the login shell's PATH. Tervin's own PATH does not reach it,
    /// which is what a `.app` launched from Finder always looks like.
    OnLoginPath(PathBuf),
    /// On neither PATH, and the login shell did answer. It really is absent.
    NotInstalled,
    /// Absent from the inherited PATH, with the login shell's PATH unknown.
    /// Absence is *not* established, so nothing here may say it is.
    Unproven { reason: String },
}

/// The clause that says absence was *not* established.
///
/// Named rather than typed out because it has to be recognised somewhere else. A
/// discovery result carries "available: false" and a note, and that bool covers two
/// different claims: "it is not installed" and "the search could not tell", so a surface
/// reading one has only the note to separate them. The distinction itself travels in
/// `Located`'s arms: `tmux_control::capability_for` matches on those arms and takes its
/// sentence from `Located::note`, not from this string, so no surface matches on the
/// sentence itself. What holds the sentence to this constant is two tests:
/// `a_login_shell_that_did_not_answer_is_never_reported_as_a_tmux_that_is_not_there` in
/// `session-manager`, and
/// `the_connections_payload_carries_the_control_mode_note_never_a_bare_level` in `tervin-app`.
pub const ABSENCE_NOT_ESTABLISHED: &str = "cannot tell whether it is installed";

impl Located {
    /// The absolute path, when one was found.
    pub fn path(&self) -> Option<&Path> {
        match self {
            Self::OnPath(p) | Self::OnLoginPath(p) => Some(p),
            Self::NotInstalled | Self::Unproven { .. } => None,
        }
    }

    /// The sentence a user reads about this binary, or `None` when there is
    /// nothing worth saying.
    ///
    /// One place owns the wording so discovery cannot drift between adapters —
    /// three copies of this message drifting apart is how the original bug stayed
    /// three separate bugs.
    pub fn note(&self, binary: &str) -> Option<String> {
        match self {
            Self::OnPath(_) => None,
            Self::OnLoginPath(path) => Some(format!(
                "`{binary}` is not on the PATH Tervin itself was started with. \
                 It was found at {} through your login shell, and Tervin launches it from there.",
                path.display()
            )),
            // An explicit path is a different claim from a name: nothing was searched,
            // so "not installed" would be answering a question nobody asked.
            Self::NotInstalled if binary.contains('/') => {
                Some(format!("`{binary}` is not an executable file."))
            }
            Self::NotInstalled => Some(format!(
                "`{binary}` is not installed: it is on neither Tervin's PATH nor your login shell's PATH."
            )),
            Self::Unproven { reason } => Some(format!(
                "`{binary}` was not found on the PATH Tervin was started with, and your \
                 login shell's PATH could not be read ({reason}), so Tervin \
                 {ABSENCE_NOT_ESTABLISHED}."
            )),
        }
    }
}

/// Find `binary` in an explicit search path.
///
/// Pure: it reads no environment of its own, which is what lets the tests exercise
/// a short PATH without mutating the process's.
pub fn resolve_in(binary: &str, search_path: &OsStr) -> Option<PathBuf> {
    if binary.contains('/') {
        let given = PathBuf::from(binary);
        return is_executable_file(&given).then_some(given);
    }
    std::env::split_paths(search_path)
        // An empty PATH entry means the working directory to a shell. Tervin does not
        // honour it: a pane's directory is often a repository someone else wrote, and
        // a `claude` checked into it must not win over the installed one.
        .filter(|dir| !dir.as_os_str().is_empty())
        .map(|dir| dir.join(binary))
        .find(|candidate| is_executable_file(candidate))
}

/// Every directory Tervin will look in, in the order [`locate`] tries them.
///
/// For the one caller that enumerates rather than resolves. Shell discovery asks a
/// different question from every other lookup here — not "where is `fish`" but "which
/// of the shells I know about are on this machine", and a machine can have two installs
/// of the same one with `$SHELL` naming the second. [`locate`] answers with the first
/// match and would hide it.
///
/// Sharing the list is what keeps that from being a second PATH implementation.
/// Discovery used to walk `std::env::var_os("PATH")` plus six hardcoded directories —
/// `/opt/homebrew/bin`, `/usr/local/bin` and their neighbours — which is the workaround
/// this module exists to remove: a shell reachable only through the login PATH and
/// outside those six, in `~/.nix-profile/bin` or an `asdf` shim directory, was missing
/// from the list with nothing said.
pub fn search_dirs() -> Vec<PathBuf> {
    // Bound rather than inlined: the answer is owned now, and a temporary would be
    // dropped while `search_dirs_over` still holds a reference into it.
    let login = login_search_path();
    search_dirs_over(std::env::var_os("PATH").as_deref(), login.as_deref().ok())
}

/// [`search_dirs`] for a caller that must never start the login shell: its PATH only where
/// the probe has already answered, as [`locate_without_probe`] reads it.
pub fn search_dirs_without_probe() -> Vec<PathBuf> {
    let login = LOGIN_PATH
        .try_lock()
        .ok()
        .and_then(|cached| cached.clone())
        .and_then(Result::ok);
    search_dirs_over(std::env::var_os("PATH").as_deref(), login.as_deref())
}

/// [`search_dirs`] over search paths given rather than discovered.
fn search_dirs_over(inherited: Option<&OsStr>, login: Option<&OsStr>) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    for path in [inherited, login].into_iter().flatten() {
        for dir in std::env::split_paths(path) {
            // Same two exclusions `resolve_in` applies, for the same reasons: an empty
            // entry is the working directory to a shell and not to Tervin, and a
            // duplicate would report one install twice.
            if dir.as_os_str().is_empty() || dirs.contains(&dir) {
                continue;
            }
            dirs.push(dir);
        }
    }
    dirs
}

/// The names of the programs in `dirs` that `keep` answers yes to.
///
/// For a caller that has a name nobody can resolve and wants the ones near it (#973). `keep` is
/// asked before the file is looked at, so a few names cost a few `stat`s and not thousands.
/// A relative entry is left out for the reason an empty one is in [`resolve_in`].
pub fn programs_named(
    dirs: &[PathBuf],
    keep: impl Fn(&str) -> bool,
) -> std::collections::BTreeSet<String> {
    dirs.iter()
        .filter(|dir| dir.is_absolute())
        .filter_map(|dir| std::fs::read_dir(dir).ok())
        .flat_map(|entries| entries.flatten())
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            (keep(&name) && is_executable_file(&entry.path())).then_some(name)
        })
        .collect()
}

/// A file that can actually be run.
///
/// The mode check is not pedantry. A directory on PATH can hold a non-executable
/// file of the same name — a partly-written install, a README, a wrapper someone
/// forgot to `chmod` — and spawning that fails with `EACCES`, which surfaces as a
/// broken launch instead of as "keep looking".
#[cfg(unix)]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    match std::fs::metadata(path) {
        // `metadata` follows symlinks on purpose: a Homebrew `bin` is all symlinks.
        Ok(meta) => meta.is_file() && meta.permissions().mode() & 0o111 != 0,
        Err(_) => false,
    }
}

#[cfg(not(unix))]
fn is_executable_file(path: &Path) -> bool {
    path.is_file()
}

/// Resolve a binary against both PATHs Tervin knows about.
pub fn locate(binary: &str) -> Located {
    let login = login_search_path();
    locate_with(
        binary,
        std::env::var_os("PATH").as_deref(),
        login.as_deref().map_err(String::as_str),
    )
}

/// [`locate`] over search paths given rather than discovered.
///
/// The inherited PATH is tried first so the answer records *which* PATH found it:
/// that distinction is the whole difference between "you have not installed this"
/// and "Tervin cannot see what you installed".
pub fn locate_with(
    binary: &str,
    inherited: Option<&OsStr>,
    login: Result<&OsStr, &str>,
) -> Located {
    if let Some(found) = inherited.and_then(|path| resolve_in(binary, path)) {
        return Located::OnPath(found);
    }
    match login {
        Ok(path) => match resolve_in(binary, path) {
            Some(found) => Located::OnLoginPath(found),
            None => Located::NotInstalled,
        },
        // A binary named by an explicit path was never a PATH question, so a shell
        // that would not answer tells us nothing we did not already know.
        Err(_) if binary.contains('/') => Located::NotInstalled,
        Err(reason) => Located::Unproven {
            reason: reason.to_string(),
        },
    }
}

/// How long [`locate_without_probe`] waits for the login-PATH cache's lock.
///
/// The lock is held across a login-shell probe of up to [`LOGIN_PATH_TIMEOUT`], and the
/// one caller is a person's press (the code map's cargo row), which answers "could not
/// check" rather than wait ten seconds behind a probe somebody else started. An
/// uncontended lock is taken in microseconds, so a quarter of a second only ever costs
/// the case where the answer is not there to read.
pub const LOOKUP_DEADLINE: Duration = Duration::from_millis(250);

/// How often [`locate_without_probe`] tries the lock within [`LOOKUP_DEADLINE`]: ten tries.
const LOOKUP_POLL: Duration = Duration::from_millis(25);

/// [`locate`] for a caller that must never start the login shell.
///
/// The inherited PATH first, then the login PATH only if the probe has already answered.
/// It never runs the probe and never waits behind one in flight past [`LOOKUP_DEADLINE`],
/// because the probe sources the person's rc files, which can reach the network, and the
/// code map promises to start nothing but cargo. No answer is `Unproven`, never
/// `NotInstalled`: absence was not checked.
pub fn locate_without_probe(binary: &str) -> Located {
    locate_without_probe_over(binary, std::env::var_os("PATH").as_deref(), &LOGIN_PATH)
}

/// [`locate_without_probe`] over a cache given rather than the process's own, for the reason
/// [`forget_a_failure`] is split out.
fn locate_without_probe_over(
    binary: &str,
    inherited: Option<&OsStr>,
    cache: &Mutex<Option<Result<OsString, String>>>,
) -> Located {
    if let Some(found) = inherited.and_then(|path| resolve_in(binary, path)) {
        return Located::OnPath(found);
    }
    // What the probe left, or a reason; never a probe of its own.
    let read = |cached: &Option<Result<OsString, String>>| {
        cached.clone().unwrap_or_else(|| {
            Err("your login shell has not been asked yet in this session".to_string())
        })
    };
    let started = std::time::Instant::now();
    let login = loop {
        match cache.try_lock() {
            Ok(cached) => break read(&cached),
            // The same tolerance `login_search_path` has: a panicked probe left an answer
            // or nothing, and either is still readable.
            Err(std::sync::TryLockError::Poisoned(e)) => break read(&e.into_inner()),
            Err(std::sync::TryLockError::WouldBlock) if started.elapsed() < LOOKUP_DEADLINE => {
                std::thread::sleep(LOOKUP_POLL);
            }
            Err(std::sync::TryLockError::WouldBlock) => {
                break Err(format!(
                    "your login shell was still being asked after {} ms",
                    LOOKUP_DEADLINE.as_millis()
                ))
            }
        }
    };
    locate_with(binary, inherited, login.as_deref().map_err(String::as_str))
}

/// Resolve a binary to an absolute path, on either PATH Tervin can see.
///
/// The only `which` in this crate. Discovery, profiles and every adapter answer
/// "where does this come from" through it, or the launchd-PATH bug comes back in
/// whichever copy was missed — which is how it arrived with three copies.
pub fn which(binary: &str) -> Option<String> {
    locate(binary).path().map(|p| p.display().to_string())
}

/// The program to hand `Command::new` for `binary`.
///
/// The absolute path when one resolves, and `binary` unchanged when none does: an
/// unresolvable name still has to reach the spawn, so the failure stays `NotFound`
/// and is reported as not installed rather than becoming a different error here.
pub fn spawn_name(binary: &str) -> String {
    which(binary).unwrap_or_else(|| binary.to_string())
}

/// [`spawn_name`] for a child that will be given `env`.
///
/// A profile that sets `PATH` is choosing an install. Before resolution moved in
/// here, that worked by accident and correctly: `Command::new("claude")` hands a bare
/// name to `execvp`, which resolves it against the *child's* environment, so the
/// profile's `PATH` picked the executable. Resolving against Tervin's own PATH and
/// then handing the child a different one runs one install while the profile names
/// another — with no way to see it, because the version Settings reports comes from
/// the resolution rather than from the process that started.
///
/// So when the profile sets a `PATH`, that is the only search path consulted. Falling
/// back to Tervin's would reintroduce the bug in the case that matters most: a profile
/// pinning an install precisely because the ambient one is wrong.
pub fn spawn_name_for(binary: &str, env: &[(String, String)]) -> String {
    locate_for(binary, env)
        .path()
        .map(|p| p.display().to_string())
        // Unresolvable still has to reach the spawn, so the failure stays `NotFound` and is
        // reported as not installed rather than as something else.
        .unwrap_or_else(|| binary.to_string())
}

/// [`locate`] for a child that will be given `env`, by the rule [`spawn_name_for`] spawns by:
/// under a profile's own `PATH`, that list alone, and Tervin's own and the login shell's
/// otherwise. A Task's preview that read Tervin's PATH for a profile pinning another named one
/// install while a Thread on the same profile started the other (#221).
///
/// Found under a pinned `PATH`, the answer is `OnPath`: the PATH the child is given, which is the
/// one that decides.
pub fn locate_for(binary: &str, env: &[(String, String)]) -> Located {
    match path_override(env) {
        Some(path) => resolve_in(binary, &path).map_or(Located::NotInstalled, Located::OnPath),
        None => locate(binary),
    }
}

/// [`Located::note`] for an answer from [`locate_for`]: an absence under a profile's own `PATH`
/// is an absence there, and says nothing about Tervin's PATH or the login shell's.
pub fn note_for(located: &Located, binary: &str, env: &[(String, String)]) -> Option<String> {
    match path_override(env) {
        Some(path) if located.path().is_none() && !binary.contains('/') => Some(format!(
            "`{binary}` is not on the PATH this profile sets ({}).",
            path.to_string_lossy()
        )),
        _ => located.note(binary),
    }
}

/// The `PATH` a child launched with `env` would see, when the profile sets one.
///
/// An empty value is a *removal* rather than an empty path (see `apply_env`), and a
/// child with no `PATH` is left to the system default — which is not a search path
/// Tervin can read, so it is not an override either.
///
/// Public because a caller that is about to launch needs the same answer for a second
/// question: whether re-asking the login shell could change anything. Under a pinned
/// `PATH` it cannot, and a duplicate of the last-wins and empty-is-removal rules
/// living in `agent-runtime` would be the second PATH implementation this module
/// exists to prevent.
pub fn path_override(env: &[(String, String)]) -> Option<OsString> {
    env.iter()
        // Last wins, the way repeated `Command::env` calls do.
        .rev()
        .find(|(key, _)| key == "PATH")
        .filter(|(_, value)| !value.is_empty())
        .map(|(_, value)| OsString::from(value))
}

/// The PATH the user's login shell builds, cached after the first answer.
///
/// Cached, because the probe sources rc files: doing it per lookup would run the
/// user's shell for every agent in the picker.
fn login_search_path() -> Result<OsString, String> {
    // A panicking probe must not turn every later lookup into a panic of its own.
    // This is on the path of every agent launch, and a poisoned mutex there would
    // convert one bad answer into a dead application.
    let mut cached = LOGIN_PATH.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(answer) = cached.as_ref() {
        return answer.clone();
    }
    // The lock is deliberately held across the probe: a second thread arriving mid-
    // flight should wait for the answer rather than start a second login shell, which
    // is the behaviour the `OnceLock` this replaced had.
    let answer = match std::env::var("SHELL") {
        Ok(s) if !s.is_empty() => search_path_from(&s, None),
        // Said plainly rather than guessed at. Falling back to `/opt/homebrew/bin`
        // would be right on one machine and wrong on a MacPorts or Nix one.
        _ => Err("$SHELL is not set".to_string()),
    };
    *cached = Some(answer.clone());
    answer
}

/// The cached answer, or `None` before the first probe and after a failure is forgotten.
///
/// A `OnceLock` until a released Tervin found no `claude` on a machine that had one.
/// The probe timed out once during launch, and a `OnceLock` cannot express "ask me
/// again": the failure was cached exactly as a success is, so every lookup for the
/// rest of that session ran on launchd's four directories and a new Thread re-read a
/// note saying the shell could not be asked. Nothing the user could do from inside
/// the running app cleared it. See [`retry_login_search_path`].
static LOGIN_PATH: Mutex<Option<Result<OsString, String>>> = Mutex::new(None);

/// Whether the login-shell probe has already been paid for.
///
/// Exists so a caller that must not block a thread others are waiting on can tell
/// the cheap case from the expensive one without running the probe to find out.
/// `agent-runtime` uses it to decide whether a lookup needs moving off a tokio
/// worker; once resolved, every later lookup is a string search.
pub fn login_path_is_resolved() -> bool {
    LOGIN_PATH
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some()
}

/// Forget a cached *failure* so the next lookup asks the shell again.
///
/// Only a failure. A successful answer is kept for the life of the process, because
/// re-running the user's rc files to re-learn something already known is the cost this
/// cache exists to avoid, and a PATH does not usefully change under a running app.
///
/// The caller decides when re-asking is worth ten seconds, and there is exactly one
/// such moment: a person starting a Thread. Retrying on every lookup would run a login
/// shell per agent in the picker — the original reason for caching — and retrying on a
/// timer would spend the budget while nobody is waiting for the answer.
///
/// Returns whether anything was forgotten, so a caller can tell a retry from a no-op.
pub fn retry_login_search_path() -> bool {
    forget_a_failure(&mut LOGIN_PATH.lock().unwrap_or_else(|e| e.into_inner()))
}

/// [`retry_login_search_path`] over a cache given rather than the process's own.
///
/// Split out to be testable. The real cache is a `static` that every other test in
/// this module reaches through `locate`, so a test that cleared it would be reaching
/// into shared state the rest of the suite is concurrently reading — and the decision
/// worth pinning is this one, not the lock around it.
fn forget_a_failure(cached: &mut Option<Result<OsString, String>>) -> bool {
    if matches!(cached.as_ref(), Some(Err(_))) {
        *cached = None;
        return true;
    }
    false
}

/// Pay the login-shell probe now, on this thread.
///
/// The probe is otherwise paid by whichever lookup happens to be first, which in a
/// Tauri app is an IPC command with a person waiting on it. A caller that can afford
/// the wait — a blocking pool, a startup task — calls this so the ones that cannot
/// find the answer already there.
pub fn prime_login_search_path() {
    let _ = login_search_path();
}

/// What a lookup that did not answer by its caller's deadline says.
///
/// It claims no cause, because the caller cannot tell which it was: a login-shell probe
/// holding the cache's lock (up to twenty seconds) or a filesystem that does not answer.
pub const COULD_NOT_CHECK_IN_TIME: &str = "could not check in time";

/// How many lookup workers may be alive at once, process-wide.
///
/// One status call looks up at most four CLIs (the provider table's four) and a sandbox
/// probe one, so eight lets those overlap while an earlier lookup is still held. A stalled
/// mount holds every worker that touches it until it answers, and a ninth waiting on the
/// same mount would learn nothing the first eight will not.
pub const LOOKUP_WORKERS: usize = 8;

static LOOKUP_WORKERS_ALIVE: AtomicUsize = AtomicUsize::new(0);

/// How many lookup workers are alive now. For the tests that hold the bound.
#[doc(hidden)]
pub fn lookup_workers_alive() -> usize {
    LOOKUP_WORKERS_ALIVE.load(Ordering::SeqCst)
}

/// [`locate`] without ever starting a login shell, answered by `deadline`.
///
/// `None`: no login-shell answer is cached yet, so Tervin did not look. Otherwise the answer
/// over the inherited PATH and the cached one, a cached failure included (which is
/// `Unproven`), or `Unproven` with [`COULD_NOT_CHECK_IN_TIME`] when the lookup did not
/// finish by `deadline`.
///
/// The whole lookup runs on a worker, the lock and the filesystem calls both, and the
/// caller stops waiting at the deadline. A late answer is sent into a closed channel and
/// discarded, so nothing a caller does can follow from it.
pub fn locate_cached(binary: &str, deadline: std::time::Instant) -> Option<Located> {
    locate_cached_over(binary, deadline, locate_with)
}

/// [`locate_cached`] with the resolution its worker runs given, which production passes as
/// [`locate_with`]. A seam for the deadline tests, which stand a resolver that does not
/// answer in for a mount that does not, and for `tervin-app`'s `known_programs`, whose own
/// file checks belong inside the same bound.
#[doc(hidden)]
pub fn locate_cached_over<R>(
    binary: &str,
    deadline: std::time::Instant,
    resolve: R,
) -> Option<Located>
where
    R: FnOnce(&str, Option<&OsStr>, Result<&OsStr, &str>) -> Located + Send + 'static,
{
    locate_cached_in(&LOGIN_PATH, binary, deadline, resolve)
}

/// [`locate_cached_over`] over a cache given rather than the process's own.
fn locate_cached_in<R>(
    cache: &'static Mutex<Option<Result<OsString, String>>>,
    binary: &str,
    deadline: std::time::Instant,
    resolve: R,
) -> Option<Located>
where
    R: FnOnce(&str, Option<&OsStr>, Result<&OsStr, &str>) -> Located + Send + 'static,
{
    let in_time = || {
        Some(Located::Unproven {
            reason: COULD_NOT_CHECK_IN_TIME.to_string(),
        })
    };
    if std::time::Instant::now() >= deadline {
        return in_time();
    }
    // A slot is taken before the spawn and given back when the worker ends, so the count
    // is of workers alive rather than of callers still waiting. A compare-exchange loop
    // rather than `fetch_update`, which 1.97 deprecates for a name the 1.90 MSRV lacks.
    let mut alive = LOOKUP_WORKERS_ALIVE.load(Ordering::SeqCst);
    loop {
        if alive >= LOOKUP_WORKERS {
            return in_time();
        }
        match LOOKUP_WORKERS_ALIVE.compare_exchange_weak(
            alive,
            alive + 1,
            Ordering::SeqCst,
            Ordering::SeqCst,
        ) {
            Ok(_) => break,
            Err(now) => alive = now,
        }
    }
    struct Slot;
    impl Drop for Slot {
        fn drop(&mut self) {
            LOOKUP_WORKERS_ALIVE.fetch_sub(1, Ordering::SeqCst);
        }
    }

    let (answer, received) = std::sync::mpsc::channel();
    let binary_owned = binary.to_string();
    let spawned = std::thread::Builder::new()
        .name("tervin-locate-cached".into())
        .spawn(move || {
            let _slot = Slot;
            // One acquisition: the clone is the cache as it was at one instant, and the
            // filesystem is read outside the lock, as `locate` already reads it.
            let cached = cache.lock().unwrap_or_else(|e| e.into_inner()).clone();
            let found = cached.map(|login| {
                resolve(
                    &binary_owned,
                    std::env::var_os("PATH").as_deref(),
                    login.as_deref().map_err(String::as_str),
                )
            });
            let _ = answer.send(found);
        });
    if let Err(error) = spawned {
        LOOKUP_WORKERS_ALIVE.fetch_sub(1, Ordering::SeqCst);
        return Some(Located::Unproven {
            reason: format!("could not check: {error}"),
        });
    }
    match received.recv_timeout(deadline.saturating_duration_since(std::time::Instant::now())) {
        Ok(found) => found,
        Err(_) => in_time(),
    }
}

/// Ask a shell for the PATH an interactive login session would have.
///
/// `-lic`, not the `-ic` alias enumeration uses. Homebrew's `eval "$(brew
/// shellenv)"` conventionally goes in `~/.zprofile`, which only a *login* shell
/// reads, so the interactive-only spelling can miss the single directory this
/// exists to find. The difference is invisible from a terminal — an interactive
/// shell inherits its parent's PATH, so both spellings look identical there — and
/// appears only under launchd's four-entry PATH, which is the case that matters.
///
/// `home` overrides the child's `HOME`. Production passes `None`; it is a parameter
/// so a test can point a real shell at a real profile file that is not the user's.
fn search_path_from(shell: &str, home: Option<&Path>) -> Result<OsString, String> {
    let mut command = std::process::Command::new(shell);
    command
        .args(["-lic", probe_for(shell)])
        // The rc files may contain a stray `read`. Nothing is waiting to type at them.
        .stdin(std::process::Stdio::null());
    if let Some(home) = home {
        command.env("HOME", home);
    }

    let Some(stdout) = run_briefly(&mut command, LOGIN_PATH_TIMEOUT) else {
        return Err(format!(
            "`{shell}` did not answer within {}s, or could not be started",
            LOGIN_PATH_TIMEOUT.as_secs()
        ));
    };

    // The rc files are the user's, so their output is untrusted input: it is searched
    // for one marked line and only ever parsed. A PATH entry that is not valid UTF-8
    // is mangled by the lossy conversion into a directory that does not exist, so it
    // resolves to nothing — wrong in the safe direction rather than to a wrong file.
    let text = String::from_utf8_lossy(&stdout);
    let value = text
        .lines()
        // Last first: the probe runs after every rc file, so the last marked line is
        // ours even if something earlier echoed the marker back.
        .rev()
        .find_map(|line| line.trim_end_matches('\r').split_once(PATH_MARKER))
        .map(|(_, value)| value);

    match value {
        Some("") => Err(format!("`{shell}` reported an empty PATH")),
        Some(value) if looks_like_a_search_path(value) => Ok(OsString::from(value)),
        // Something came back that is not a search path. Taking it at face value is how
        // a shell that never answered turns into "not installed": `resolve_in` would
        // split it into entries that are not directories, find nothing, and Tervin would
        // report an absence it had no grounds for.
        Some(_) => Err(format!(
            "`{shell}` printed something that is not a search path"
        )),
        None => Err(format!("`{shell}` printed no PATH")),
    }
}

/// The probe to send a given shell.
///
/// Chosen by the shell's own name, because `$SHELL` is all Tervin has and running a
/// POSIX probe to find out whether the shell is POSIX is the question itself.
fn probe_for(shell: &str) -> &'static str {
    match Path::new(shell).file_stem().and_then(|s| s.to_str()) {
        Some("nu") => NUSHELL_PATH_PROBE,
        _ => PATH_PROBE,
    }
}

/// Whether what came back is a search path rather than an unexpanded variable.
///
/// A shell that does not expand what it was asked to expand prints the request back,
/// and a non-empty answer would otherwise be taken at face value. Requiring one
/// absolute directory is the cheapest thing that tells a real PATH from an echo, and
/// it is a property every real PATH has: the entries are directories to search, and a
/// relative one would depend on where Tervin happened to be started.
///
/// This is the guard rather than a list of shells, because the next shell that does
/// not expand `"$PATH"` should reach `Unproven` — "Tervin cannot tell" — rather than a
/// confident and wrong "not installed".
fn looks_like_a_search_path(value: &str) -> bool {
    std::env::split_paths(OsStr::new(value)).any(|dir| dir.is_absolute())
}

/// Run a command, collect its standard output, and give up after `limit`.
///
/// `std::process::Command` offers no timeout, and the one thing worse than a
/// discovery that finds nothing is a discovery that never returns. Returns `None`
/// if the command could not start, ran out of time, or was killed — all of which
/// mean the same thing to every caller here: no answer.
///
/// Shared with the login-shell probe below and with `agent-runtime`'s alias
/// enumeration: both ask the user's shell to source the same rc files, and both need
/// the same bound on how long it may take about it.
pub fn run_briefly(
    command: &mut std::process::Command,
    limit: std::time::Duration,
) -> Option<Vec<u8>> {
    run_briefly_for_status(command, limit).map(|(_, stdout)| stdout)
}

/// [`run_briefly`], for a caller that has to know whether the command *succeeded*.
///
/// The two shapes are one implementation because the timeout is the hard part and a
/// second copy of it is a second place for the pipe-drain deadlock in [`run_bounded`] to come back.
///
/// The distinction exists because [`run_briefly`]'s own callers genuinely do not need
/// it — a login shell that printed a PATH has answered the question whatever it exited
/// with, and so has an alias enumeration — and a caller reading a *version* does. A
/// program that failed and printed something version-shaped to standard output is
/// otherwise indistinguishable from one that answered, and `toolchain.rs` would draw a
/// version no working program reported. Shape is not a substitute for the status: `20.11.0`
/// is a well-formed version whether the program meant it as an answer or as the thing it
/// was looking for and could not find.
pub fn run_briefly_for_status(
    command: &mut std::process::Command,
    limit: std::time::Duration,
) -> Option<(std::process::ExitStatus, Vec<u8>)> {
    run_bounded(command, limit, u64::MAX).ok()
}

/// Why [`run_bounded`] has no answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunFailure {
    /// The program could not be started, with the system's reason.
    NotStarted(String),
    /// It ran past its time and was killed.
    TimedOut,
    /// It printed more than `limit` bytes; the read stopped there and it was killed.
    Overflow { limit: u64 },
}

/// Run a command with a bound on its time and on the standard output Tervin holds.
///
/// The output bound is enforced by the read, not checked after it: `drain` stops one byte
/// past the bound, which kills the child and answers `Overflow`. A check after collecting
/// bounds nothing, because the collecting is the allocation, and a child that never stops
/// printing (`yes`, or a manifest's `[package.metadata]` repeated by `cargo metadata`) would
/// otherwise be held whole until the deadline. `u64::MAX` is no bound, which is
/// [`run_briefly_for_status`].
///
/// Stopping it stops everything it started and did not detach ([`end_whole`]): a shim that is
/// killed alone leaves the program it started running (#116).
///
/// A child that has exited is answered with what was read, even where something else holds
/// its pipe open: that costs a second `limit` and is not a timeout. What it left running is left
/// alone.
///
/// Standard error is discarded; a caller that needs to know whether the command
/// succeeded reads the status.
pub fn run_bounded(
    command: &mut std::process::Command,
    limit: std::time::Duration,
    max_bytes: u64,
) -> Result<(std::process::ExitStatus, Vec<u8>), RunFailure> {
    run_bounded_with(command, limit, max_bytes, None, false, false)
        .map(|(status, stdout, _)| (status, stdout))
}

/// How much of standard error [`run_bounded_keeping_stderr`] holds. A first line is what its
/// callers say; past this the program is still read to its end and the rest is dropped.
pub const STDERR_KEPT: u64 = 16 * 1024;

/// [`run_bounded`], also answering with the first [`STDERR_KEPT`] bytes of standard error, for
/// a caller that names why a program failed in the program's own words.
pub fn run_bounded_keeping_stderr(
    command: &mut std::process::Command,
    limit: std::time::Duration,
    max_bytes: u64,
) -> Result<(std::process::ExitStatus, Vec<u8>, Vec<u8>), RunFailure> {
    run_bounded_with(command, limit, max_bytes, Some(STDERR_KEPT), false, false)
}

/// The program's whole answer within `limit`, or none. For a caller that acts on what is *not* in
/// the output: where [`run_bounded`] answers with what was read when something still holds the
/// pipe after the exit, this is a timeout, and no error text is cut.
pub fn run_bounded_whole(
    command: &mut std::process::Command,
    limit: std::time::Duration,
) -> Result<(std::process::ExitStatus, Vec<u8>, Vec<u8>), RunFailure> {
    run_bounded_with(command, limit, u64::MAX, Some(u64::MAX), true, false)
}

/// [`run_bounded_whole`], holding at most `max_bytes` of the answer and the first
/// [`STDERR_KEPT`] of standard error: for a program somebody else decides the output of. What it
/// left running in its session ends with it, whichever way it ended.
pub fn run_bounded_whole_within(
    command: &mut std::process::Command,
    limit: std::time::Duration,
    max_bytes: u64,
) -> Result<(std::process::ExitStatus, Vec<u8>, Vec<u8>), RunFailure> {
    run_bounded_with(command, limit, max_bytes, Some(STDERR_KEPT), true, true)
}

fn run_bounded_with(
    command: &mut std::process::Command,
    limit: std::time::Duration,
    max_bytes: u64,
    keep_stderr: Option<u64>,
    whole: bool,
    end_rest: bool,
) -> Result<(std::process::ExitStatus, Vec<u8>, Vec<u8>), RunFailure> {
    let stderr = if keep_stderr.is_some() {
        std::process::Stdio::piped()
    } else {
        std::process::Stdio::null()
    };
    let deadline = std::time::Instant::now() + limit;
    in_its_own_session(command)
        .stdout(std::process::Stdio::piped())
        .stderr(stderr);
    let mut child = match spawn_before(command, limit) {
        Some(Ok(child)) => child,
        Some(Err(e)) => return Err(RunFailure::NotStarted(e.to_string())),
        None => return Err(RunFailure::TimedOut),
    };
    // Read to its end and keep only the head, so a program with a lot to say on standard
    // error is not stopped by a pipe nobody reads.
    let kept = child
        .stderr
        .take()
        .zip(keep_stderr)
        .map(|(pipe, keep)| drain_head(pipe, keep));
    let stop = |child: &mut std::process::Child, failure: RunFailure| {
        end_whole(child);
        Err(failure)
    };

    // Drain the pipe on another thread. A child that fills the pipe buffer blocks
    // until someone reads it, so waiting for exit without draining would be waiting
    // for a child that is itself waiting for us.
    let Some(pipe) = child.stdout.take() else {
        return stop(
            &mut child,
            RunFailure::NotStarted("no standard output".to_string()),
        );
    };
    let (read, ended) = drain(pipe, max_bytes);
    let past = || lock(&read).len() as u64 > max_bytes;

    loop {
        // Read while it runs, so a child still printing past the bound is stopped now
        // rather than at the deadline.
        if past() {
            return stop(&mut child, RunFailure::Overflow { limit: max_bytes });
        }
        // Not reaped yet where its group is still to be ended, so that its id stays its own.
        let gone = if end_rest {
            exited(&mut child)
        } else {
            child.try_wait().map(|status| status.is_some())
        };
        match gone {
            Ok(true) => break,
            Ok(false) if std::time::Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            // Out of time: whatever it is still doing, nobody is waiting for it now.
            Ok(false) => return stop(&mut child, RunFailure::TimedOut),
            // It cannot be waited on, so its id may no longer be its own: nothing is signalled.
            Err(_) => return Err(RunFailure::TimedOut),
        }
    }

    // A second `limit`, so the worst case here is twice it. The exit is not the end of the
    // output: a grandchild that inherited the pipe holds it open past its parent, which is
    // exactly what a version-manager shim that backgrounds work does. So can a child another
    // thread started while the pipe was being made, because macOS marks it close-on-exec in
    // a second step (#423). Neither is this child running late, so what was read by then is
    // the answer.
    let after_exit = if whole {
        deadline
    } else {
        std::time::Instant::now() + limit
    };
    let left = || after_exit.saturating_duration_since(std::time::Instant::now());
    let late =
        ended.recv_timeout(left()) == Err(std::sync::mpsc::RecvTimeoutError::Timeout) && whole;
    // Before anything returns: what still holds the pipe is what there is to end.
    if end_rest {
        end_whole(&mut child);
    }
    if late {
        return Err(RunFailure::TimedOut);
    }
    if past() {
        return Err(RunFailure::Overflow { limit: max_bytes });
    }
    let stdout = std::mem::take(&mut *lock(&read));
    // Inside standard output's bound and not a second one after it: a grandchild that holds
    // one pipe usually holds both.
    let stderr = kept
        .map(|(kept, ended)| {
            let cut = ended.recv_timeout(left()) == Err(std::sync::mpsc::RecvTimeoutError::Timeout);
            (!(cut && whole)).then(|| std::mem::take(&mut *lock(&kept)))
        })
        .unwrap_or_else(|| Some(Vec::new()))
        .ok_or(RunFailure::TimedOut)?;
    // Reaped above, on either path, so this is the status it kept.
    let status = child.wait().map_err(|_| RunFailure::TimedOut)?;
    Ok((status, stdout, stderr))
}

/// Whether `child` has exited, leaving it unreaped so that [`end_whole`] may still signal its group.
#[cfg(unix)]
fn exited(child: &mut std::process::Child) -> std::io::Result<bool> {
    // SAFETY: all zeroes is a `siginfo_t`, which `waitid` fills in.
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    let how = libc::WEXITED | libc::WNOHANG | libc::WNOWAIT;
    // SAFETY: `info` outlives the call, and the id is of a child nobody has reaped.
    match unsafe { libc::waitid(libc::P_PID, child.id() as libc::id_t, &mut info, how) } {
        // Zero with nothing filled in is "still running".
        0 => Ok(info.si_signo != 0),
        _ => Err(std::io::Error::last_os_error()),
    }
}

#[cfg(not(unix))]
fn exited(child: &mut std::process::Child) -> std::io::Result<bool> {
    child.try_wait().map(|status| status.is_some())
}

/// Start `command` in a session of its own, so [`end_whole`] can end what it starts with it.
///
/// A session and not only a group. Some callers run an interactive login shell, and one that has
/// a terminal but is not in its foreground group stops itself until it is: from `pnpm app` or
/// `tervin` in a terminal, a group alone would make the PATH probe time out. With no controlling
/// terminal there is nothing to wait for, which is already what a `.app` gives it.
fn in_its_own_session(command: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(unix)]
    // SAFETY: `pre_exec` runs between `fork` and `exec`, where only async-signal-safe calls are
    // allowed: `setsid`, `getpgrp` and `getpid` are, and the error is an integer from `errno`.
    unsafe {
        use std::os::unix::process::CommandExt;
        command.pre_exec(|| {
            // Refused to a process that already leads its group, which is what a caller that
            // asked for one, or a second run of the same `Command`, gives it. That is enough
            // for the stop.
            if libc::setsid() == -1 && libc::getpgrp() != libc::getpid() {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    command
}

/// `command.spawn()` [in its own session](in_its_own_session), so that [`end_whole`] ends what it
/// starts; `None` where the start itself took longer than `limit`, and `command` is spent.
pub fn spawn_whole(
    command: &mut std::process::Command,
    limit: std::time::Duration,
) -> Option<std::io::Result<std::process::Child>> {
    spawn_before(in_its_own_session(command), limit)
}

/// `command.spawn()`, waited for no longer than `limit`; `None` past it, and `command` is spent.
///
/// With a `pre_exec` the parent waits on a pipe until the child execs. macOS marks that pipe
/// close-on-exec in a second step, so a child another thread starts in between holds it open, and
/// the wait lasts as long as that child lives, which for a sidecar is for ever (#423's gap).
fn spawn_before(
    command: &mut std::process::Command,
    limit: std::time::Duration,
) -> Option<std::io::Result<std::process::Child>> {
    let mut own = std::mem::replace(command, std::process::Command::new(""));
    // No capacity, so a child that arrives late comes back to the sender rather than being
    // dropped, still running, with the channel.
    let (send, spawned) = std::sync::mpsc::sync_channel(0);
    let started = std::thread::Builder::new().spawn(move || {
        let child = own.spawn();
        if let Err(std::sync::mpsc::SendError((_, Ok(mut late)))) = send.send((own, child)) {
            end_whole(&mut late);
        }
    });
    if let Err(e) = started {
        return Some(Err(e));
    }
    let (own, child) = spawned.recv_timeout(limit).ok()?;
    *command = own;
    Some(child)
}

/// Kill a child started by [`in_its_own_session`] and everything still in its group, then reap
/// it. A descendant that moved to a group of its own is not reached.
///
/// Only for a child that has not been reaped: until then its id, and so its group's, cannot be
/// another process's.
pub fn end_whole(child: &mut std::process::Child) {
    #[cfg(unix)]
    // SAFETY: only sends a signal, to the group the unreaped child leads.
    unsafe {
        libc::killpg(child.id() as libc::pid_t, libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Read `pipe` to its end on a thread of its own, holding only its first `keep` bytes.
fn drain_head(
    mut pipe: impl std::io::Read + Send + 'static,
    keep: u64,
) -> (
    std::sync::Arc<Mutex<Vec<u8>>>,
    std::sync::mpsc::Receiver<()>,
) {
    let read = std::sync::Arc::new(Mutex::new(Vec::new()));
    let (finished, ended) = std::sync::mpsc::channel();
    let into = read.clone();
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            match std::io::Read::read(&mut pipe, &mut chunk) {
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let mut buf = lock(&into);
                    let room = keep.saturating_sub(buf.len() as u64);
                    buf.extend_from_slice(&chunk[..(n as u64).min(room) as usize]);
                }
            }
        }
        let _ = finished.send(());
    });
    (read, ended)
}

/// Read `pipe` on a thread of its own until it ends or is one byte past `max_bytes`.
///
/// What was read so far is shared rather than handed over at the end, so it is there for a
/// caller that stops waiting for a pipe something else still holds open. The channel hears
/// the read end.
fn drain(
    mut pipe: std::process::ChildStdout,
    max_bytes: u64,
) -> (
    std::sync::Arc<Mutex<Vec<u8>>>,
    std::sync::mpsc::Receiver<()>,
) {
    let read = std::sync::Arc::new(Mutex::new(Vec::new()));
    let (finished, ended) = std::sync::mpsc::channel();
    let into = read.clone();
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            match std::io::Read::read(&mut pipe, &mut chunk) {
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let mut buf = lock(&into);
                    let room = max_bytes.saturating_add(1) - buf.len() as u64;
                    buf.extend_from_slice(&chunk[..(n as u64).min(room) as usize]);
                    if buf.len() as u64 > max_bytes {
                        break;
                    }
                }
            }
        }
        let _ = finished.send(());
    });
    (read, ended)
}

fn lock<T>(read: &Mutex<Vec<T>>) -> std::sync::MutexGuard<'_, Vec<T>> {
    read.lock().unwrap_or_else(|e| e.into_inner())
}

/// How much a login shell asked for one variable may print before Tervin stops reading.
///
/// The probe's own record is at most a 4096-byte value and two 32-character markers; the
/// rest is whatever the user's login files print, and a banner is a few lines. Argued, not
/// measured: past this the output is not one Tervin needs, and a login file that prints
/// without end is stopped here rather than read into memory.
pub const SHELL_OUTPUT_LIMIT: usize = 64 * 1024;

/// The longest value Tervin will send as a key. Far past any provider's key, and short
/// enough that a value this long is more likely something else than a credential.
const KEY_LIMIT: usize = 4096;

/// What the login shell said about one variable.
///
/// No `Debug`, `Clone` or `Serialize`: `Set` holds a key, and a derive is how a value ends up
/// in a log line or a test failure message.
pub enum LoginVar {
    /// The shell answered, and the variable is not in its environment.
    Unset,
    /// The shell answered with this value, complete and on one line.
    Set(String),
    /// The shell answered, and the value cannot be a key: why, never the value.
    Unusable(String),
}

/// Read one variable through the user's login shell, for one request.
///
/// `Err(reason)`: the shell did not answer, or its answer could not be read; nothing was
/// established, so this is never reported as unset. Nothing is cached: the login files run on
/// every call, which is the cost of reading a variable only the login shell has.
///
/// `name` is checked as an identifier before any shell runs; it and a fresh marker are the
/// only text put into the probe. The marker guards against accidental output (a banner, a
/// logout file printing after the probe, a `set -x` trace), not against a hostile login file,
/// which controls its own shell's output entirely.
pub fn login_env_var(name: &str) -> Result<LoginVar, String> {
    if !is_identifier(name) {
        return Err(format!("{name:?} is not a variable name"));
    }
    match std::env::var("SHELL") {
        Ok(shell) if !shell.is_empty() => login_env_var_from(&shell, None, name),
        _ => Err("$SHELL is not set".to_string()),
    }
}

fn is_identifier(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// [`login_env_var`] with the shell named and, for a test, `HOME` given.
fn login_env_var_from(shell: &str, home: Option<&Path>, name: &str) -> Result<LoginVar, String> {
    if !is_identifier(name) {
        return Err(format!("{name:?} is not a variable name"));
    }
    let marker = uuid::Uuid::new_v4().simple().to_string();
    let probe = match Path::new(shell).file_stem().and_then(|s| s.to_str()) {
        // `$env.NAME?` is null for an absent variable rather than an error.
        Some("nu") => format!(
            "if $env.{name}? == null {{ print $\"(char nl){marker}:unset::{marker}\" }} \
             else {{ print $\"(char nl){marker}:set:($env.{name} | into string):{marker}\" }}"
        ),
        // `set -q` succeeds for a variable set to anything, the empty string included.
        Some("fish") => format!(
            "if set -q {name}; printf '\\n%s:set:%s:%s\\n' {marker} \"${name}\" {marker}; \
             else; printf '\\n%s:unset::%s\\n' {marker} {marker}; end"
        ),
        // `${NAME+set}` is `set` for a variable that is set, to the empty string included.
        _ => format!(
            "if [ \"${{{name}+set}}\" = set ]; then printf '\\n%s:set:%s:%s\\n' \"{marker}\" \
             \"${name}\" \"{marker}\"; else printf '\\n%s:unset::%s\\n' \"{marker}\" \"{marker}\"; fi"
        ),
    };
    let mut command = std::process::Command::new(shell);
    command
        .args(["-lic", &probe])
        .stdin(std::process::Stdio::null());
    if let Some(home) = home {
        command.env("HOME", home);
    }
    let deadline = std::time::Instant::now() + LOGIN_PATH_TIMEOUT;
    let (_, stdout) =
        run_briefly_bounded(&mut command, deadline, SHELL_OUTPUT_LIMIT).map_err(|reason| {
            match reason.as_str() {
                COULD_NOT_CHECK_IN_TIME => format!(
                    "`{shell}` did not answer within {}s",
                    LOGIN_PATH_TIMEOUT.as_secs()
                ),
                _ => format!("`{shell}` {reason}"),
            }
        })?;
    read_record(&stdout, marker.as_bytes()).map_err(|reason| format!("`{shell}` {reason}"))
}

/// The record between exactly two markers: `\nM:set:<value>:M\n` or `\nM:unset::M\n`.
///
/// Read whole or not at all. The value is every byte between `set:` and `:M`, so a value
/// holding a newline is never cut into a shorter, different key.
fn read_record(stdout: &[u8], marker: &[u8]) -> Result<LoginVar, String> {
    let at: Vec<usize> = (0..stdout.len().saturating_sub(marker.len() - 1))
        .filter(|&i| stdout[i..].starts_with(marker))
        .collect();
    let (open, close) = match at.as_slice() {
        [open, close] => (*open, *close),
        [] | [_] => return Err("printed no answer".to_string()),
        _ => {
            return Err("repeated the probe's marker, so its answer could not be read".to_string())
        }
    };
    let framed = open > 0
        && stdout[open - 1] == b'\n'
        && stdout.get(open + marker.len()) == Some(&b':')
        && close > open + marker.len()
        && stdout[close - 1] == b':'
        && stdout.get(close + marker.len()) == Some(&b'\n');
    if !framed {
        return Err("printed an answer that is not the probe's".to_string());
    }
    let record = &stdout[open + marker.len() + 1..close - 1];
    if record == b"unset:" {
        return Ok(LoginVar::Unset);
    }
    let Some(value) = record.strip_prefix(b"set:") else {
        return Err("printed an answer that is not the probe's".to_string());
    };
    Ok(match usable_key(value) {
        Ok(key) => LoginVar::Set(key),
        Err(why) => LoginVar::Unusable(why.to_string()),
    })
}

/// Whether a value can be sent as a key: what an HTTP header value carries without folding.
/// The reason never quotes the value.
pub fn usable_key(value: &[u8]) -> Result<String, &'static str> {
    if value.is_empty() {
        return Err("is set to an empty value");
    }
    let Ok(text) = std::str::from_utf8(value) else {
        return Err("is not valid UTF-8");
    };
    if text.len() > KEY_LIMIT {
        return Err("is longer than 4096 bytes");
    }
    if text.contains(['\n', '\r']) {
        return Err("holds more than one line");
    }
    if text.chars().any(|c| c.is_ascii_control()) {
        return Err("holds a control character");
    }
    Ok(text.to_string())
}

/// The children [`run_briefly_bounded`] is waiting for, none of them reaped.
static ASKED: Mutex<Vec<u32>> = Mutex::new(Vec::new());

/// End `id`, a child in a session of its own, when this process exits before its deadline: nobody
/// is left to keep that, and one asking a daemon that hangs would wait for ever (#867). A process
/// that is killed or aborts runs no exit handler and still leaves its children.
fn end_at_exit(id: u32) {
    #[cfg(unix)]
    {
        extern "C" fn end_asked() {
            let Ok(asked) = ASKED.try_lock() else { return };
            for id in asked.iter() {
                // SAFETY: only sends a signal, to a group whose leader is not reaped.
                unsafe { libc::killpg(*id as libc::pid_t, libc::SIGKILL) };
            }
            // Kept to the end of the process, so no other thread reaps one meanwhile.
            std::mem::forget(asked);
        }
        static ONCE: std::sync::Once = std::sync::Once::new();
        // SAFETY: registers a function that allocates nothing and cannot panic.
        ONCE.call_once(|| unsafe {
            libc::atexit(end_asked);
        });
    }
    lock(&ASKED).push(id);
}

/// Run a command under one deadline for its exit and its output together, reading at most
/// `max_bytes` of standard output.
///
/// [`run_briefly_for_status`] reads without a bound and waits a second `limit` for the pipe
/// after the child exits; this one spends one `Instant` on both, so a caller that resolved
/// something first runs under what is left. Nothing is started once the deadline has passed.
/// A child past the byte cap or the deadline is killed with what it started, as [`run_bounded`]
/// does. A grandchild that holds the pipe after the child exits
/// does not extend the deadline: what was read by then is the answer.
///
/// `Err` holds a reason: [`COULD_NOT_CHECK_IN_TIME`], "printed more than N KiB", or "could not
/// be started: ...". Standard error is discarded.
pub fn run_briefly_bounded(
    command: &mut std::process::Command,
    deadline: std::time::Instant,
    max_bytes: usize,
) -> Result<(std::process::ExitStatus, Vec<u8>), String> {
    use std::time::Instant;
    if Instant::now() >= deadline {
        return Err(COULD_NOT_CHECK_IN_TIME.to_string());
    }
    in_its_own_session(command)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());
    let left = deadline.saturating_duration_since(Instant::now());
    let mut child = match spawn_before(command, left) {
        Some(Ok(child)) => child,
        Some(Err(e)) => return Err(format!("could not be started: {e}")),
        None => return Err(COULD_NOT_CHECK_IN_TIME.to_string()),
    };
    end_at_exit(child.id());
    let end_whole = |child: &mut std::process::Child| {
        lock(&ASKED).retain(|id| *id != child.id());
        end_whole(child);
    };
    let Some(pipe) = child.stdout.take() else {
        end_whole(&mut child);
        return Err("could not be started: no output pipe".to_string());
    };

    let (read, ended) = drain(pipe, max_bytes as u64);
    let taken = || std::mem::take(&mut *lock(&read));

    let mut exited = None;
    loop {
        if lock(&read).len() > max_bytes {
            if exited.is_none() {
                end_whole(&mut child);
            }
            return Err(format!("printed more than {} KiB", max_bytes / 1024));
        }
        if exited.is_none() {
            // Held over the reaping, after which the id can be another process's.
            let mut asked = lock(&ASKED);
            match child.try_wait() {
                Ok(Some(status)) => {
                    asked.retain(|id| *id != child.id());
                    exited = Some(status);
                }
                Ok(None) => {}
                // Its id may no longer be its own, so nothing is signalled, at exit either.
                Err(e) => {
                    asked.retain(|id| *id != child.id());
                    return Err(format!("could not be waited on: {e}"));
                }
            }
        }
        if let Some(status) = exited {
            if ended.try_recv().is_ok() {
                return Ok((status, taken()));
            }
        }
        if Instant::now() >= deadline {
            return match exited {
                Some(status) => Ok((status, taken())),
                None => {
                    end_whole(&mut child);
                    Err(COULD_NOT_CHECK_IN_TIME.to_string())
                }
            };
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// A directory holding an executable of the given name, plus a `.profile` that
    /// puts that directory on PATH. Real files, a real mode bit, a real profile.
    struct Install {
        home: tempfile::TempDir,
    }

    impl Install {
        fn with(binary: &str) -> Self {
            let home = tempfile::tempdir().expect("temp dir");
            let bin = home.path().join("bin");
            std::fs::create_dir_all(&bin).expect("bin dir");

            let program = bin.join(binary);
            let mut f = std::fs::File::create(&program).expect("create binary");
            f.write_all(b"#!/bin/sh\nexit 0\n").expect("write binary");
            drop(f);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755))
                    .expect("chmod");
            }

            let profile = format!("export PATH=\"$PATH:{}\"\n", bin.display());
            std::fs::write(home.path().join(".profile"), profile).expect("write profile");
            Self { home }
        }

        fn bin(&self) -> PathBuf {
            self.home.path().join("bin")
        }
    }

    /// A search path that deliberately contains nothing interesting.
    fn bare_path() -> OsString {
        OsString::from("/usr/bin:/bin:/usr/sbin:/sbin")
    }

    /// This test binary again, as a process that exits with a question open.
    #[cfg(unix)]
    #[test]
    fn a_question_still_open_when_the_process_exits_is_ended_with_it() {
        use std::time::{Duration, Instant};
        const NAME: &str =
            "binaries::tests::a_question_still_open_when_the_process_exits_is_ended_with_it";
        let wait = |until: &dyn Fn() -> bool| {
            let by = Instant::now() + Duration::from_secs(20);
            while !until() && Instant::now() < by {
                std::thread::sleep(Duration::from_millis(20));
            }
            until()
        };
        if let Some(at) = std::env::var_os("TERVIN_TEST_ASKS") {
            let said = PathBuf::from(&at);
            std::thread::spawn(move || {
                let mut ask = std::process::Command::new("/bin/sh");
                ask.args(["-c", "echo $$ > \"$0\"; exec sleep 300"]).arg(at);
                let _ = run_briefly_bounded(&mut ask, Instant::now() + Duration::from_secs(60), 64);
            });
            let asked = || std::fs::read_to_string(&said).is_ok_and(|id| id.ends_with('\n'));
            assert!(wait(&asked) && wait(&|| !lock(&ASKED).is_empty()));
            std::process::exit(0);
        }
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path().join("id");
        let ran = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", NAME])
            .env("TERVIN_TEST_ASKS", &at)
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(ran.success(), "{ran}");
        let id: libc::pid_t = std::fs::read_to_string(&at)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        // SAFETY: signal 0 only asks whether the process is there.
        let gone = wait(&|| unsafe { libc::kill(id, 0) } == -1);
        // SAFETY: the `sleep` this test started, where the claim does not hold.
        unsafe { libc::kill(id, libc::SIGKILL) };
        assert!(gone, "it outlived the process that asked");
    }

    /// The bound covers the spawn too, which can wait on a pipe an unrelated child holds. Stood in
    /// for by a child that is slow to exec, which is the same wait in the parent.
    #[cfg(unix)]
    #[test]
    fn a_spawn_that_does_not_return_is_past_the_bound_and_what_it_started_is_ended() {
        use std::os::unix::process::CommandExt;
        use std::time::{Duration, Instant};
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("ran");
        let slow = || {
            let mut command = std::process::Command::new("/bin/sh");
            command
                .args(["-c", "sleep 1; : > \"$1\"", "sh"])
                .arg(&marker);
            // SAFETY: `sleep` is async-signal-safe.
            unsafe {
                command.pre_exec(|| {
                    libc::sleep(2);
                    Ok(())
                });
            }
            command
        };
        let started = Instant::now();
        let limit = Duration::from_millis(200);
        assert_eq!(
            run_bounded(&mut slow(), limit, 1024),
            Err(RunFailure::TimedOut)
        );
        assert_eq!(
            run_briefly_bounded(&mut slow(), Instant::now() + limit, 1024),
            Err(COULD_NOT_CHECK_IN_TIME.to_string())
        );
        assert!(started.elapsed() < Duration::from_millis(1800));
        // Past when either would have written it.
        std::thread::sleep(Duration::from_secs(4));
        assert!(!marker.exists(), "a child that came late was left running");
    }

    #[test]
    fn a_directory_only_the_login_shell_names_is_still_one_tervin_searches() {
        let dirs = search_dirs_over(
            Some(&bare_path()),
            Some(OsStr::new("/opt/homebrew/bin:/usr/bin:")),
        );

        // The whole point of the second path: a caller that enumerates gets the
        // directories launchd's PATH does not reach, or shell discovery goes back to
        // finding only what a bundle opened from Finder happens to inherit.
        assert!(
            dirs.contains(&PathBuf::from("/opt/homebrew/bin")),
            "{dirs:?}"
        );
        // Order is the order lookups try, so the inherited PATH comes first.
        assert_eq!(dirs.first(), Some(&PathBuf::from("/usr/bin")));
        // `/usr/bin` is in both paths and appears once: a duplicate here would report
        // one install of a shell twice.
        assert_eq!(
            dirs.iter()
                .filter(|d| *d == &PathBuf::from("/usr/bin"))
                .count(),
            1,
            "{dirs:?}"
        );
        // The empty trailing entry is the working directory to a shell and nothing to
        // Tervin, the same exclusion `resolve_in` makes.
        assert!(!dirs.iter().any(|d| d.as_os_str().is_empty()), "{dirs:?}");
    }

    #[test]
    fn a_binary_only_the_login_shell_can_see_is_still_resolved() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let install = Install::with("tervin-fake-agent");

        // A real shell, reading a real profile file, with `HOME` pointed at the
        // fixture so nothing of the user's is touched.
        let login = search_path_from("/bin/sh", Some(install.home.path()))
            .expect("a login shell should print its PATH");

        // The PATH handed in omits the directory entirely — this is the launchd case.
        assert_eq!(
            resolve_in("tervin-fake-agent", &bare_path()),
            None,
            "the fixture must not be reachable from the short PATH, or the test proves nothing"
        );

        let located = locate_with(
            "tervin-fake-agent",
            Some(&bare_path()),
            Ok(login.as_os_str()),
        );
        assert_eq!(
            located.path(),
            Some(install.bin().join("tervin-fake-agent").as_path()),
            "the profile's directory should have supplied it"
        );
        assert!(matches!(located, Located::OnLoginPath(_)));
    }

    #[test]
    fn a_binary_on_neither_path_reads_as_not_installed_rather_than_as_hidden() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        // The same real shell and the same real profile, asked for a binary the
        // profile does not supply.
        let install = Install::with("tervin-fake-agent");
        let login = search_path_from("/bin/sh", Some(install.home.path())).expect("login PATH");

        let absent = locate_with(
            "tervin-absent-agent",
            Some(&bare_path()),
            Ok(login.as_os_str()),
        );
        assert_eq!(absent, Located::NotInstalled);

        let note = absent.note("tervin-absent-agent").expect("a note");
        assert!(note.contains("not installed"), "{note}");
        // The other sentence, the one this must not be mistaken for. A binary Tervin
        // found where its own PATH does not reach needs nothing installed.
        let hidden = locate_with(
            "tervin-fake-agent",
            Some(&bare_path()),
            Ok(login.as_os_str()),
        );
        let hidden_note = hidden.note("tervin-fake-agent").expect("a note");
        assert!(hidden_note.contains("was found at"), "{hidden_note}");
        assert!(
            !note.contains("was found at"),
            "an absent binary must not be described as one Tervin merely cannot see: {note}"
        );
        assert!(
            !hidden_note.contains("not installed"),
            "a binary Tervin can see must not be reported as absent: {hidden_note}"
        );
    }

    #[test]
    fn a_shell_that_will_not_answer_leaves_absence_unproven() {
        let located = locate_with(
            "tervin-absent-agent",
            Some(&bare_path()),
            Err("$SHELL is not set"),
        );
        let note = located.note("tervin-absent-agent").expect("a note");
        assert!(
            !note.contains("not installed"),
            "Tervin cannot claim absence it did not check: {note}"
        );
        assert!(note.contains("$SHELL is not set"), "{note}");
        // The distinction travels in `Located`'s arms, not in this sentence's wording:
        // what holds it to the constant is two tests, this one and
        // `the_connections_payload_carries_the_control_mode_note_never_a_bare_level` in
        // `tmux_control_mode.rs`.
        assert!(note.contains(ABSENCE_NOT_ESTABLISHED), "{note}");
    }

    #[test]
    fn a_binary_found_on_the_inherited_path_says_nothing_extra() {
        let located = locate_with("sh", Some(&bare_path()), Err("$SHELL is not set"));
        assert!(matches!(located, Located::OnPath(_)));
        assert_eq!(located.note("sh"), None);
    }

    #[test]
    fn a_file_that_cannot_be_executed_is_not_a_resolution() {
        let dir = tempfile::tempdir().expect("temp dir");
        let dud = dir.path().join("tervin-not-a-program");
        std::fs::write(&dud, b"README, not a binary\n").expect("write");

        let search = OsString::from(dir.path());
        assert_eq!(resolve_in("tervin-not-a-program", &search), None);
    }

    #[test]
    fn an_empty_path_entry_is_not_taken_as_the_working_directory() {
        let dir = tempfile::tempdir().expect("temp dir");
        let program = dir.path().join("tervin-cwd-agent");
        std::fs::write(&program, b"#!/bin/sh\nexit 0\n").expect("write");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755))
                .expect("chmod");
        }

        // `:` around an empty entry is how a shell spells "the current directory".
        // Tervin resolves nothing from it, whatever the process's cwd happens to be.
        let search = OsString::from(":/usr/bin:");
        assert_eq!(resolve_in("tervin-cwd-agent", &search), None);
    }

    #[test]
    fn an_explicit_path_is_taken_as_given_rather_than_searched() {
        assert_eq!(
            resolve_in("/bin/sh", &OsString::from("")),
            Some(PathBuf::from("/bin/sh")),
            "a name with a slash is a path, not something to look up"
        );
        let located = locate_with("/nonexistent/agent", Some(&bare_path()), Ok(&bare_path()));
        let note = located.note("/nonexistent/agent").expect("a note");
        assert!(
            note.contains("not an executable file"),
            "an explicit path is not a PATH question: {note}"
        );
    }

    #[test]
    fn the_name_handed_to_a_spawn_is_absolute_when_it_resolves() {
        // What the adapters pass to `Command::new`. Resolving correctly and then
        // spawning a bare name would leave the launch failing on a launchd PATH,
        // which was half of the original bug.
        let program = spawn_name("sh");
        assert!(
            Path::new(&program).is_absolute(),
            "a resolvable name should reach the spawn as a path: {program}"
        );

        // And the resolved path still runs, which is the only thing that makes the
        // absolute form an improvement rather than a rename.
        let status = std::process::Command::new(&program)
            .args(["-c", "exit 7"])
            .status()
            .expect("the resolved path should start");
        assert_eq!(status.code(), Some(7));

        // This one consults the real login shell, so it is also the check that the
        // production probe answers on this machine rather than hanging. An
        // unresolvable name passes through untouched, so the spawn still fails with
        // `NotFound` and is reported as not installed rather than as some other error.
        assert_eq!(spawn_name("tervin-absent-agent"), "tervin-absent-agent");
    }

    #[test]
    fn a_shell_that_does_not_expand_the_probe_leaves_absence_unproven() {
        // nushell is a shell Tervin supports, and it does not interpolate inside
        // `"…"` — so the POSIX probe *succeeds* under it and prints the literal
        // `$PATH`. Taken at face value that is a search path with one entry that is
        // not a directory, and every binary looked up in it comes back
        // `NotInstalled`: a confident false absence, stated more strongly than the
        // message this module was written to remove.
        let echoed = "$PATH";
        assert!(
            !looks_like_a_search_path(echoed),
            "an unexpanded variable is not a search path"
        );
        assert!(
            looks_like_a_search_path("/usr/bin:/bin"),
            "a real search path must still be accepted"
        );

        // What the user is told when it happens: that Tervin cannot tell, never that
        // the binary is absent.
        let located = locate_with(
            "tervin-absent-agent",
            Some(&bare_path()),
            Err("`nu` printed something that is not a search path"),
        );
        let note = located.note("tervin-absent-agent").expect("a note");
        assert!(note.contains("cannot tell"), "{note}");
        assert!(
            !note.contains("not installed"),
            "a shell that did not answer is not evidence of absence: {note}"
        );
    }

    #[test]
    fn the_real_nushell_answers_the_probe_written_for_it() {
        // The real shell, because the whole failure was a probe that looked correct
        // and was not. A contributor without nushell sees this return rather than fail.
        let Some(nu) = ["/opt/homebrew/bin/nu", "/usr/local/bin/nu", "/usr/bin/nu"]
            .into_iter()
            .find(|p| Path::new(p).exists())
        else {
            return;
        };

        // The POSIX spelling is the bug: it succeeds and answers with a non-path.
        let posix = std::process::Command::new(nu)
            .args(["-lic", PATH_PROBE])
            .stdin(std::process::Stdio::null())
            .output()
            .expect("nushell should run");
        let posix = String::from_utf8_lossy(&posix.stdout);
        let echoed = posix
            .lines()
            .rev()
            .find_map(|l| l.split_once(PATH_MARKER))
            .map(|(_, v)| v)
            .expect("nushell runs the POSIX probe, it just does not expand it");
        assert!(
            !looks_like_a_search_path(echoed),
            "if nushell ever expands this, the guard below is what would go stale: {echoed}"
        );

        // And the spelling nushell needs produces a real one.
        let resolved = search_path_from(nu, None).expect("nushell should print its PATH");
        assert!(
            looks_like_a_search_path(&resolved.to_string_lossy()),
            "nushell's own probe must yield a search path: {resolved:?}"
        );
        assert!(
            resolve_in("sh", &resolved).is_some(),
            "a PATH from a login shell should still find `sh`: {resolved:?}"
        );
    }

    #[test]
    fn a_profile_that_pins_a_path_selects_the_binary_rather_than_only_receiving_it() {
        // Two installs of the same name. The profile's `PATH` names one; Tervin's own
        // resolution would find the other first, and the launch would then run an
        // executable the profile did not choose while reporting the one it did.
        let pinned = Install::with("tervin-two-installs");
        let ambient = Install::with("tervin-two-installs");

        let env = vec![("PATH".to_string(), pinned.bin().display().to_string())];
        assert_eq!(
            spawn_name_for("tervin-two-installs", &env),
            pinned
                .bin()
                .join("tervin-two-installs")
                .display()
                .to_string(),
            "the profile's PATH must decide which install runs"
        );
        assert_ne!(
            spawn_name_for("tervin-two-installs", &env),
            ambient
                .bin()
                .join("tervin-two-installs")
                .display()
                .to_string()
        );

        // An empty value is a removal, not an empty search path, so it is not an
        // override and resolution falls back to Tervin's own.
        let removed = vec![("PATH".to_string(), String::new())];
        assert_eq!(
            spawn_name_for("sh", &removed),
            spawn_name("sh"),
            "removing PATH is not the same as pinning one"
        );

        // What a Task's preview reads is the same answer (#221), and an absence under the
        // pin is said as one there.
        assert_eq!(
            locate_for("tervin-two-installs", &env).path(),
            Some(pinned.bin().join("tervin-two-installs").as_path())
        );
        let pin = vec![("PATH".to_string(), "/usr/bin".to_string())];
        let absent = locate_for("tervin-two-installs", &pin);
        assert_eq!(absent, Located::NotInstalled);
        assert_eq!(
            note_for(&absent, "tervin-two-installs", &pin).as_deref(),
            Some("`tervin-two-installs` is not on the PATH this profile sets (/usr/bin).")
        );

        // A profile that pins a PATH the binary is not on must fail as not installed,
        // not quietly fall back to a different install.
        assert_eq!(
            spawn_name_for(
                "tervin-two-installs",
                &[("PATH".to_string(), "/usr/bin".to_string())]
            ),
            "tervin-two-installs",
            "an unresolvable pin reaches the spawn unchanged, so it fails as NotFound"
        );
    }

    #[test]
    fn a_command_that_failed_is_told_apart_from_one_that_answered() {
        // The distinction `run_briefly` deliberately does not make and `toolchain.rs`
        // cannot do without: a program that prints something plausible and exits non-zero.
        // Real `/bin/sh`, because the claim is about a real `ExitStatus` rather than about
        // this function's own arithmetic.
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let limit = Duration::from_secs(10);

        let mut failing = std::process::Command::new("/bin/sh");
        failing.args(["-c", "printf '20.11.0\n'; exit 1"]);
        let (status, stdout) =
            run_bounded(&mut failing, limit, u64::MAX).expect("the command should have run");
        assert!(!status.success(), "a non-zero exit was reported as success");
        assert_eq!(
            String::from_utf8_lossy(&stdout).trim(),
            "20.11.0",
            "the output is still delivered; it is the status that says not to trust it"
        );

        // And the shorthand still answers for the two callers that do not care.
        let mut ok = std::process::Command::new("/bin/sh");
        ok.args(["-c", "printf 'fine\n'"]);
        assert_eq!(
            run_briefly(&mut ok, limit).map(|out| String::from_utf8_lossy(&out).trim().to_string()),
            Some("fine".to_string())
        );
    }

    #[test]
    fn the_probe_prints_the_marker_the_parser_looks_for() {
        // They are two literals and drifting apart would break resolution silently,
        // in a way that only shows up on a machine with a short PATH.
        assert!(PATH_PROBE.contains(PATH_MARKER));
    }

    #[test]
    fn rc_file_chatter_does_not_become_the_path() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let install = Install::with("tervin-fake-agent");
        // A banner with no trailing newline: without the marker, this would be
        // glued to the front of the first PATH entry.
        let profile = format!(
            "export PATH=\"$PATH:{}\"\nprintf 'welcome back'\n",
            install.bin().display()
        );
        std::fs::write(install.home.path().join(".profile"), profile).expect("write profile");

        let login = search_path_from("/bin/sh", Some(install.home.path())).expect("login PATH");
        assert_eq!(
            resolve_in("tervin-fake-agent", &login),
            Some(install.bin().join("tervin-fake-agent")),
            "the banner should not have contaminated the first entry"
        );
    }

    #[test]
    fn a_shell_that_does_not_exist_is_a_reason_rather_than_a_panic() {
        let err = search_path_from("/nonexistent/not-a-shell", None)
            .expect_err("a missing shell cannot print a PATH");
        assert!(err.contains("/nonexistent/not-a-shell"), "{err}");
    }

    /// The bug this cache was changed for. A `OnceLock` remembers a timed-out probe
    /// exactly as it remembers a good one, so a single slow launch meant every lookup
    /// for the rest of the session ran on launchd's four directories — and a user who
    /// noticed and started a fresh Thread got the same cached "could not ask" back.
    /// Nothing reachable from inside the running app could clear it.
    #[test]
    fn a_shell_that_would_not_answer_can_be_asked_again_and_a_good_answer_is_not_re_asked() {
        let mut failed = Some(Err("`zsh` did not answer within 10s".to_string()));
        assert!(
            forget_a_failure(&mut failed),
            "a failure the user can act on must be forgettable"
        );
        assert!(
            failed.is_none(),
            "and actually forgotten, so the next lookup asks"
        );

        // The other direction is the reason this is not simply "clear the cache". The
        // probe sources the user's rc files; re-running them to re-learn a PATH already
        // known would put a login shell behind every agent in the picker, which is the
        // cost the cache exists to avoid.
        let good = OsString::from("/opt/homebrew/bin:/usr/bin");
        let mut resolved = Some(Ok(good.clone()));
        assert!(
            !forget_a_failure(&mut resolved),
            "a good answer must be kept"
        );
        assert_eq!(resolved, Some(Ok(good)));

        // And a retry before anything has been cached is a no-op rather than a probe:
        // the caller is told nothing was forgotten, so it can tell a retry from a first
        // attempt.
        let mut fresh = None;
        assert!(!forget_a_failure(&mut fresh));
        assert_eq!(fresh, None);
    }

    #[test]
    fn a_cached_lookup_finds_a_binary_on_the_inherited_path_without_the_cache() {
        // The cache's lock is held across the whole call, as a probe in flight holds it:
        // an answer that arrives at all came from the inherited PATH without waiting.
        let cache = Mutex::new(None);
        let _held = cache.lock().expect("lock");
        let started = std::time::Instant::now();
        let located = locate_without_probe_over("sh", Some(&bare_path()), &cache);
        assert!(matches!(located, Located::OnPath(_)), "{located:?}");
        assert!(
            started.elapsed() < LOOKUP_DEADLINE,
            "the inherited PATH answered, so nothing should have waited on the lock"
        );
    }

    #[test]
    fn a_cached_lookup_before_the_probe_is_unproven_and_never_not_installed() {
        let cold = Mutex::new(None);
        let located = locate_without_probe_over("tervin-absent-agent", Some(&bare_path()), &cold);
        assert!(matches!(located, Located::Unproven { .. }), "{located:?}");
        let note = located.note("tervin-absent-agent").expect("a note");
        assert!(note.contains(ABSENCE_NOT_ESTABLISHED), "{note}");
        assert!(
            !note.contains("not installed"),
            "a login PATH nobody has read yet is no evidence of absence: {note}"
        );
        assert!(
            cold.lock().expect("lock").is_none(),
            "a cached lookup stores nothing"
        );

        // Once the probe has answered, its answer is used, found and absent alike.
        let install = Install::with("tervin-fake-agent");
        let warm = Mutex::new(Some(Ok(install.bin().into_os_string())));
        assert_eq!(
            locate_without_probe_over("tervin-fake-agent", Some(&bare_path()), &warm),
            Located::OnLoginPath(install.bin().join("tervin-fake-agent"))
        );
        assert_eq!(
            locate_without_probe_over("tervin-absent-agent", Some(&bare_path()), &warm),
            Located::NotInstalled
        );
        // And a probe that failed is still "could not check", with its own reason.
        let failed = Mutex::new(Some(Err("`zsh` did not answer within 10s".to_string())));
        let located = locate_without_probe_over("tervin-absent-agent", Some(&bare_path()), &failed);
        let note = located.note("tervin-absent-agent").expect("a note");
        assert!(note.contains("did not answer within 10s"), "{note}");
        assert!(!note.contains("not installed"), "{note}");
    }

    /// The child half of [`a_cached_lookup_never_starts_the_login_shell`]: the real
    /// `locate_without_probe` over the real cache, in a process whose `$SHELL` writes a mark.
    /// Ignored in an ordinary run, because it proves nothing without that `$SHELL`.
    #[test]
    #[ignore = "run in a process of its own by a_cached_lookup_never_starts_the_login_shell"]
    fn locate_cached_in_a_process_of_its_own() {
        let located = locate_without_probe("tervin-absent-agent");
        println!("located={located:?}");
        println!("resolved={}", login_path_is_resolved());
    }

    #[test]
    fn a_cached_lookup_never_starts_the_login_shell() {
        // A process of its own, because `$SHELL` and the cache are the process's: setting
        // either here would reach every other test in this binary that resolves a name.
        let dir = tempfile::tempdir().expect("temp dir");
        let mark = dir.path().join("mark");
        let shell = dir.path().join("marking-shell");
        std::fs::write(
            &shell,
            format!(
                "#!/bin/sh\necho ran > '{}'\nprintf '\\n{PATH_MARKER}/usr/bin\\n'\n",
                mark.display()
            ),
        )
        .expect("write shell");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755))
                .expect("chmod");
        }

        let exe = std::env::current_exe().expect("this test binary");
        let out = std::process::Command::new(exe)
            .args([
                "--exact",
                "binaries::tests::locate_cached_in_a_process_of_its_own",
                "--ignored",
                "--nocapture",
                "--test-threads=1",
            ])
            .env("SHELL", &shell)
            .env("PATH", bare_path())
            .output()
            .expect("the child should run");
        let stdout = String::from_utf8_lossy(&out.stdout);
        assert!(out.status.success(), "{stdout}");
        // Without this the assertions below pass for a child that ran no test at all.
        assert!(
            stdout.contains("located="),
            "the child ran nothing: {stdout}"
        );

        assert!(
            !mark.exists(),
            "a cached lookup started the login shell: {stdout}"
        );
        assert!(
            stdout.contains("resolved=false"),
            "a cached lookup filled the cache: {stdout}"
        );
        assert!(stdout.contains("Unproven"), "{stdout}");
    }

    #[test]
    fn a_cached_lookup_does_not_wait_on_a_probe_in_flight_past_its_deadline() {
        let cache = std::sync::Arc::new(Mutex::new(None));
        let (held_tx, held_rx) = std::sync::mpsc::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();
        // A probe in flight, as `login_search_path` holds the lock across one: three
        // seconds, ten times the deadline, so a lookup that waited for it cannot pass.
        let holder = std::thread::spawn({
            let cache = cache.clone();
            move || {
                let _guard = cache.lock().expect("lock");
                held_tx.send(()).expect("send");
                let _ = release_rx.recv_timeout(Duration::from_secs(3));
            }
        });
        held_rx.recv().expect("the lock is held");

        let started = std::time::Instant::now();
        let located = locate_without_probe_over("tervin-absent-agent", Some(&bare_path()), &cache);
        let waited = started.elapsed();
        let _ = release_tx.send(());
        holder.join().expect("holder");

        assert!(matches!(located, Located::Unproven { .. }), "{located:?}");
        // One poll past the deadline is the design; the rest is a loaded machine's
        // scheduling, which on 2026-09-03 ran at a load average of 70 here.
        let slack = Duration::from_millis(500);
        assert!(
            waited < LOOKUP_DEADLINE + LOOKUP_POLL + slack,
            "waited {waited:?} behind a probe in flight"
        );
    }

    #[test]
    fn a_child_that_prints_past_the_bound_is_stopped_while_it_is_still_printing() {
        // `yes` never exits, so the only way to an answer before the deadline is a read
        // that stopped at the bound: collecting to the end and checking afterwards would
        // run the whole thirty seconds and come back timed out.
        let Some(yes) = ["/usr/bin/yes", "/bin/yes"]
            .into_iter()
            .find(|p| Path::new(p).exists())
        else {
            return;
        };
        let limit = Duration::from_secs(30);
        let started = std::time::Instant::now();
        let answer = run_bounded(&mut std::process::Command::new(yes), limit, 64 * 1024);
        assert_eq!(answer, Err(RunFailure::Overflow { limit: 64 * 1024 }));
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "took {:?}: the read did not stop at the bound",
            started.elapsed()
        );
    }

    #[test]
    fn a_helper_holding_both_pipes_costs_one_wait_and_not_two() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        // Review finding 3: the program exits and leaves a helper holding standard output and
        // standard error. Both are waited for within one bound, not one bound each.
        let mut command = std::process::Command::new("/bin/sh");
        command.args(["-c", "sleep 5 & echo answered; echo said >&2"]);
        let started = std::time::Instant::now();
        let (_, stdout, stderr) =
            run_bounded_keeping_stderr(&mut command, Duration::from_secs(1), 1024)
                .expect("it exited");
        assert_eq!(stdout, b"answered\n");
        assert_eq!(stderr, b"said\n");
        assert!(
            started.elapsed() < Duration::from_millis(1800),
            "took {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn an_answer_something_still_holds_the_pipe_of_is_not_a_whole_one() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let run = |script: &str| {
            let mut command = std::process::Command::new("/bin/sh");
            command.args(["-c", script]);
            run_bounded_whole(&mut command, Duration::from_secs(1))
        };
        // The program is gone with a good status and what it started has the rest still to say.
        assert_eq!(
            run("(sleep 5; echo 0) & echo 1").unwrap_err(),
            RunFailure::TimedOut
        );
        assert_eq!(
            run("sleep 5 >/dev/null & echo 1").unwrap_err(),
            RunFailure::TimedOut,
            "standard error is part of it"
        );
        let within = |script: &str, most| {
            let mut command = std::process::Command::new("/bin/sh");
            command.args(["-c", script]);
            run_bounded_whole_within(&mut command, Duration::from_secs(1), most)
        };
        let started = std::time::Instant::now();
        assert_eq!(
            within("sleep 0.7; sleep 5 & echo 1", 64).unwrap_err(),
            RunFailure::TimedOut
        );
        assert!(
            started.elapsed() < Duration::from_millis(1500),
            "a second limit"
        );
        assert_eq!(
            within("yes", 64).unwrap_err(),
            RunFailure::Overflow { limit: 64 }
        );
        let (_, stdout, stderr) = run("echo 1; head -c 102400 /dev/zero >&2").unwrap();
        assert_eq!((stdout.as_slice(), stderr.len()), (&b"1\n"[..], 102_400));
    }

    #[test]
    fn standard_error_is_kept_in_its_first_bytes_and_read_to_its_end() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        // 100 KiB on standard error is past what is kept and past a pipe's buffer: a run that
        // stopped reading at the bound would leave the child blocked until the deadline.
        let mut command = std::process::Command::new("/bin/sh");
        command.args([
            "-c",
            "echo 'first line' >&2; head -c 102400 /dev/zero >&2; printf out; exit 2",
        ]);
        let started = std::time::Instant::now();
        let (status, stdout, stderr) =
            run_bounded_keeping_stderr(&mut command, Duration::from_secs(10), 1024)
                .expect("it exited");
        assert_eq!(status.code(), Some(2));
        assert_eq!(stdout, b"out");
        assert_eq!(stderr.len() as u64, STDERR_KEPT);
        assert!(stderr.starts_with(b"first line\n"));
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn a_child_within_the_bound_is_answered_with_its_status_and_output() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let mut command = std::process::Command::new("/bin/sh");
        command.args(["-c", "printf 'within'; exit 3"]);
        let (status, stdout) =
            run_bounded(&mut command, Duration::from_secs(10), 6).expect("an answer");
        assert_eq!(status.code(), Some(3));
        assert_eq!(stdout, b"within", "exactly the bound is within it");
    }

    /// Something else holding the pipe open says nothing about the child (#423). The holder
    /// here is a grandchild. Another thread's child is one as well where macOS starts it
    /// between a pipe being made and being marked close-on-exec.
    #[test]
    fn a_child_that_exited_is_answered_though_something_still_holds_its_pipe() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let mut command = std::process::Command::new("/bin/sh");
        command.args(["-c", "sleep 30 & printf '20.11.0\n'; exit 1"]);
        let (status, stdout) =
            run_bounded(&mut command, Duration::from_secs(3), 1024).expect("it exited and printed");
        assert_eq!(status.code(), Some(1));
        assert_eq!(stdout, b"20.11.0\n");
    }

    /// What a pipe's holder prints is still under the bound (#423).
    #[test]
    fn a_holder_that_prints_past_the_bound_after_the_child_exits_is_still_an_overflow() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let mut command = std::process::Command::new("/bin/sh");
        command.args([
            "-c",
            "(sleep 0.3; printf 'past the bound'; sleep 30) & exit 0",
        ]);
        let answer = run_bounded(&mut command, Duration::from_secs(5), 4);
        assert_eq!(answer, Err(RunFailure::Overflow { limit: 4 }));
    }

    #[test]
    fn a_child_that_outlives_the_deadline_is_killed_and_reported_as_timed_out() {
        if !Path::new("/bin/sleep").exists() {
            return;
        }
        let mut command = std::process::Command::new("/bin/sleep");
        command.arg("30");
        let started = std::time::Instant::now();
        let answer = run_bounded(&mut command, Duration::from_millis(200), 1024);
        assert_eq!(answer, Err(RunFailure::TimedOut));
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "took {:?}: the child was waited for rather than killed",
            started.elapsed()
        );
    }

    /// The pid a script wrote to `file`, once it has.
    #[cfg(unix)]
    fn pid_in(file: &Path) -> i32 {
        for _ in 0..200 {
            if let Some(pid) = std::fs::read_to_string(file)
                .ok()
                .and_then(|text| text.trim().parse().ok())
            {
                return pid;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        panic!("the script wrote no pid");
    }

    /// Whether `pid` goes within five seconds; it is killed if it does not, so a failure
    /// leaves nothing running.
    #[cfg(unix)]
    fn goes(pid: i32) -> bool {
        for _ in 0..200 {
            // SAFETY: signal 0 checks existence and sends nothing.
            if unsafe { libc::kill(pid, 0) } != 0 {
                return true;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        // SAFETY: the pid of the `sleep` this test's own script started.
        unsafe { libc::kill(pid, libc::SIGKILL) };
        false
    }

    /// `/bin/sh` as a shim is: it starts the program that does the work, writes its pid to
    /// `file`, runs `then` and waits for it.
    #[cfg(unix)]
    fn shim(file: &Path, then: &str) -> std::process::Command {
        let mut command = std::process::Command::new("/bin/sh");
        command
            .args(["-c", &format!("sleep 60 & echo $! > \"$0\"; {then}; wait")])
            .arg(file);
        command
    }

    /// #116: a shim was killed and the program it had started ran on.
    #[cfg(unix)]
    #[test]
    fn a_run_past_its_time_or_its_bound_takes_what_it_started_with_it() {
        let dir = tempfile::tempdir().expect("temp dir");
        let limit = Duration::from_millis(500);
        let run = |name: &str, then: &str, run: &dyn Fn(&mut std::process::Command) -> bool| {
            let file = dir.path().join(name);
            assert!(run(&mut shim(&file, then)), "{name}: not the failure meant");
            assert!(
                goes(pid_in(&file)),
                "{name}: the grandchild outlived the run"
            );
        };
        run("bounded-late", ":", &|c| {
            run_bounded(c, limit, 1024) == Err(RunFailure::TimedOut)
        });
        run("bounded-long", "echo 0123456789", &|c| {
            run_bounded(c, Duration::from_secs(20), 4) == Err(RunFailure::Overflow { limit: 4 })
        });
        run("briefly-late", ":", &|c| {
            run_briefly_bounded(c, std::time::Instant::now() + limit, 1024)
                .is_err_and(|why| why == COULD_NOT_CHECK_IN_TIME)
        });
        run("briefly-long", "echo 0123456789", &|c| {
            run_briefly_bounded(c, std::time::Instant::now() + Duration::from_secs(20), 4)
                .is_err_and(|why| why.contains("printed more"))
        });
    }

    /// Once the child has exited and been reaped its id may be somebody else's, so nothing is
    /// signalled after it: what it left running is left running, as before #116.
    #[cfg(unix)]
    #[test]
    fn what_a_child_that_exited_left_running_is_not_signalled() {
        let dir = tempfile::tempdir().expect("temp dir");
        let limit = Duration::from_secs(1);
        let leaves = |name: &str, script: &str, run: &dyn Fn(&mut std::process::Command)| {
            let file = dir.path().join(name);
            let mut command = std::process::Command::new("/bin/sh");
            command.args(["-c", script]).arg(&file);
            run(&mut command);
            let pid = pid_in(&file);
            // SAFETY: signal 0 sends nothing, `getsid` reads, and the pid is the one this
            // test's own script wrote.
            let (alive, session) = unsafe { (libc::kill(pid, 0) == 0, libc::getsid(pid)) };
            unsafe { libc::kill(pid, libc::SIGKILL) };
            assert!(alive, "{name}: it was ended with a child that had exited");
            // A session of its own, so an interactive shell among the callers has no terminal
            // it could be stopped by for not being in front.
            assert_ne!(session, unsafe { libc::getsid(0) }, "{name}: our session");
        };
        let quiet = "sleep 60 & echo $! > \"$0\"; echo ok";
        leaves("bounded", quiet, &|c| {
            let (status, out) = run_bounded(c, limit, 1024).expect("it exited");
            assert!(status.success());
            assert_eq!(out, b"ok\n");
        });
        leaves("briefly", quiet, &|c| {
            let (status, out) =
                run_briefly_bounded(c, std::time::Instant::now() + limit, 1024).expect("it exited");
            assert!(status.success());
            assert_eq!(out, b"ok\n");
        });
        leaves(
            "overflow-after-exit",
            "(echo $(exec sh -c 'echo $PPID') > \"$0\"; sleep 0.5; echo past-the-bound; exec sleep 60) & exit 0",
            &|c| {
                assert_eq!(
                    run_bounded(c, Duration::from_secs(5), 4),
                    Err(RunFailure::Overflow { limit: 4 })
                );
            },
        );
    }

    /// A caller that already gives its command a group of its own, or runs one command twice,
    /// is still started: its child leads its group, which is all a stop needs.
    #[cfg(unix)]
    #[test]
    fn a_command_that_already_leads_its_group_still_runs_and_is_still_ended_whole() {
        use std::os::unix::process::CommandExt;
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("grouped");
        let mut command = shim(&file, ":");
        command.process_group(0);
        for _ in 0..2 {
            let answer = run_bounded(&mut command, Duration::from_millis(500), 1024);
            assert_eq!(answer, Err(RunFailure::TimedOut));
            assert!(goes(pid_in(&file)), "the grandchild outlived the run");
        }
    }

    /// The budget is the whole difference between finding a user's agents and telling
    /// them they have none, so it is asserted rather than left to a comment. Ten
    /// seconds is not a measurement of any one shell; it is the floor a heavy
    /// oh-my-zsh has already been observed to cross at five.
    #[test]
    fn the_login_shell_gets_longer_than_a_heavy_rc_file_takes() {
        assert!(
            LOGIN_PATH_TIMEOUT >= Duration::from_secs(10),
            "a budget this tight is how a working install reads as a missing one"
        );
    }

    /// A cache of its own, so the answer does not depend on which other test in this
    /// binary reached the process's `LOGIN_PATH` first.
    type Cache = Mutex<Option<Result<OsString, String>>>;

    #[test]
    fn locate_cached_never_starts_a_shell_and_says_none_before_the_first_answer() {
        static EMPTY: Cache = Mutex::new(None);
        let resolved = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let seen = resolved.clone();
        let answer = locate_cached_in(
            &EMPTY,
            "sh",
            std::time::Instant::now() + Duration::from_secs(1),
            move |binary, inherited, login| {
                seen.store(true, std::sync::atomic::Ordering::SeqCst);
                locate_with(binary, inherited, login)
            },
        );
        // `None` is "Tervin has not read your login shell's PATH yet": not an absence,
        // and not a reason to go and read it. The cache is untouched, so nothing ran.
        assert_eq!(answer, None);
        assert!(!resolved.load(std::sync::atomic::Ordering::SeqCst));
        assert!(EMPTY.lock().unwrap().is_none());
    }

    #[test]
    fn locate_cached_uses_a_cached_failure_and_reports_unproven() {
        static FAILED: Cache = Mutex::new(None);
        *FAILED.lock().unwrap() = Some(Err("`/bin/zsh` did not answer within 10s".into()));
        let answer = locate_cached_in(
            &FAILED,
            "tervin-009-no-such-binary",
            std::time::Instant::now() + Duration::from_secs(5),
            locate_with,
        );
        assert_eq!(
            answer,
            Some(Located::Unproven {
                reason: "`/bin/zsh` did not answer within 10s".into()
            })
        );
        // And a cached success is used too.
        static ANSWERED: Cache = Mutex::new(None);
        *ANSWERED.lock().unwrap() = Some(Ok(bare_path()));
        let answer = locate_cached_in(
            &ANSWERED,
            "tervin-009-no-such-binary",
            std::time::Instant::now() + Duration::from_secs(5),
            locate_with,
        );
        assert_eq!(answer, Some(Located::NotInstalled));
    }

    // ------------------------------------------------ one variable, read through the login shell

    /// What a `login_env_var` answer says, for an assertion. Test-only: `LoginVar` derives no
    /// `Debug`, because `Set` holds a key.
    fn said(answer: &Result<LoginVar, String>) -> String {
        match answer {
            Ok(LoginVar::Unset) => "unset".into(),
            Ok(LoginVar::Set(value)) => format!("set:{value}"),
            Ok(LoginVar::Unusable(why)) => format!("unusable:{why}"),
            Err(reason) => format!("err:{reason}"),
        }
    }

    /// The POSIX shells macOS ships, each with the login file it reads under `-lic`.
    const POSIX_SHELLS: [(&str, &str); 3] = [
        ("/bin/sh", ".profile"),
        ("/bin/zsh", ".zshrc"),
        ("/bin/bash", ".bash_profile"),
    ];

    /// A shell installed at one of the usual places, or `None` after saying it is absent.
    fn installed(name: &str) -> Option<&'static str> {
        let found = match name {
            "fish" => [
                "/opt/homebrew/bin/fish",
                "/usr/local/bin/fish",
                "/usr/bin/fish",
            ],
            _ => ["/opt/homebrew/bin/nu", "/usr/local/bin/nu", "/usr/bin/nu"],
        }
        .into_iter()
        .find(|p| Path::new(p).exists());
        if found.is_none() {
            eprintln!("skipped for {name}: it is not installed on this machine");
        }
        found
    }

    /// A temporary `HOME` whose login file for `shell` holds `lines`.
    fn home_for(shell: &str, lines: &str) -> tempfile::TempDir {
        let home = tempfile::tempdir().expect("temp dir");
        let file = match Path::new(shell).file_name().and_then(|n| n.to_str()) {
            Some("fish") => home.path().join(".config/fish/config.fish"),
            Some("nu") => home
                .path()
                .join("Library/Application Support/nushell/config.nu"),
            Some("zsh") => home.path().join(".zshrc"),
            Some("bash") => home.path().join(".bash_profile"),
            _ => home.path().join(".profile"),
        };
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, lines).unwrap();
        if Path::new(shell).file_name().and_then(|n| n.to_str()) == Some("nu") {
            let linux = home.path().join(".config/nushell/config.nu");
            std::fs::create_dir_all(linux.parent().unwrap()).unwrap();
            std::fs::write(linux, lines).unwrap();
        }
        home
    }

    fn read(shell: &str, home: &tempfile::TempDir, name: &str) -> Result<LoginVar, String> {
        login_env_var_from(shell, Some(home.path()), name)
    }

    #[test]
    fn a_variable_exported_in_the_login_profile_is_read_through_the_login_shell() {
        for (shell, _) in POSIX_SHELLS {
            let home = home_for(shell, "export TERVIN_009_READ='value-from-login'\n");
            assert_eq!(
                said(&read(shell, &home, "TERVIN_009_READ")),
                "set:value-from-login",
                "{shell}"
            );
        }
        if let Some(fish) = installed("fish") {
            let home = home_for(fish, "set -gx TERVIN_009_READ value-from-login\n");
            assert_eq!(
                said(&read(fish, &home, "TERVIN_009_READ")),
                "set:value-from-login"
            );
        }
        if let Some(nu) = installed("nu") {
            let home = home_for(nu, "$env.TERVIN_009_READ = \"value-from-login\"\n");
            assert_eq!(
                said(&read(nu, &home, "TERVIN_009_READ")),
                "set:value-from-login"
            );
        }
    }

    #[test]
    fn a_variable_the_login_shell_does_not_have_is_unset_and_that_is_an_observation() {
        let mut shells: Vec<&str> = POSIX_SHELLS.iter().map(|(s, _)| *s).collect();
        shells.extend(installed("fish"));
        shells.extend(installed("nu"));
        for shell in shells {
            let home = home_for(shell, "\n");
            assert_eq!(
                said(&read(shell, &home, "TERVIN_009_NEVER_SET")),
                "unset",
                "{shell}"
            );
        }
    }

    #[test]
    fn a_login_shell_that_does_not_answer_could_not_be_checked_and_is_not_unset() {
        // The login file ends the shell before the probe runs: no record, so no answer.
        let mut shells: Vec<&str> = POSIX_SHELLS.iter().map(|(s, _)| *s).collect();
        shells.extend(installed("fish"));
        for shell in shells {
            let home = home_for(shell, "exit 0\n");
            let answer = read(shell, &home, "TERVIN_009_NEVER_SET");
            assert!(answer.is_err(), "{shell}: {}", said(&answer));
        }
        let missing = login_env_var_from("/nonexistent/tervin-009-shell", None, "HOME");
        assert!(missing.is_err());
    }

    #[test]
    fn rc_file_chatter_around_the_marker_is_not_mistaken_for_the_value() {
        for (shell, _) in POSIX_SHELLS {
            let home = home_for(
                shell,
                "printf 'a banner with no newline'\n\
                 echo ':set:forged-value:'\n\
                 export TERVIN_009_CHATTER='real-value'\n\
                 echo 'set:forged-again'\n",
            );
            assert_eq!(
                said(&read(shell, &home, "TERVIN_009_CHATTER")),
                "set:real-value",
                "{shell}"
            );
        }
    }

    #[test]
    fn a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs() {
        let home = tempfile::tempdir().unwrap();
        let ran = home.path().join("ran");
        std::fs::write(
            home.path().join(".profile"),
            format!("touch '{}'\n", ran.display()),
        )
        .unwrap();
        for name in ["A;B", "$(x)", "A\nB", "", "1ABC", "A B"] {
            let answer = login_env_var_from("/bin/sh", Some(home.path()), name);
            assert!(answer.is_err(), "{name:?}: {}", said(&answer));
        }
        assert!(
            !ran.exists(),
            "a shell ran for a name that is not an identifier"
        );
    }

    #[test]
    fn the_login_shell_is_handed_the_name_and_never_a_value() {
        // A stand-in for `$SHELL` that writes the arguments it was given, then becomes /bin/sh.
        let home = home_for("/bin/sh", "export TERVIN_009_ARGV='the-value-SENTINEL'\n");
        let argv = home.path().join("argv");
        let shell = home.path().join("logging-sh");
        std::fs::write(
            &shell,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$@\" > '{}'\nexec /bin/sh \"$@\"\n",
                argv.display()
            ),
        )
        .unwrap();
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let answer = read(shell.to_str().unwrap(), &home, "TERVIN_009_ARGV");
        assert_eq!(said(&answer), "set:the-value-SENTINEL");
        let handed = std::fs::read_to_string(&argv).unwrap();
        assert!(handed.contains("TERVIN_009_ARGV"), "{handed}");
        assert!(!handed.contains("SENTINEL"), "{handed}");
    }

    #[test]
    fn a_variable_set_to_the_empty_string_is_set_and_unusable_and_not_unset() {
        for (shell, _) in POSIX_SHELLS {
            let home = home_for(shell, "export TERVIN_009_EMPTY=''\n");
            assert_eq!(
                said(&read(shell, &home, "TERVIN_009_EMPTY")),
                "unusable:is set to an empty value",
                "{shell}"
            );
        }
        if let Some(fish) = installed("fish") {
            let home = home_for(fish, "set -gx TERVIN_009_EMPTY ''\n");
            assert_eq!(
                said(&read(fish, &home, "TERVIN_009_EMPTY")),
                "unusable:is set to an empty value"
            );
        }
    }

    #[test]
    fn a_value_holding_a_newline_or_a_carriage_return_is_unusable_and_never_shortened() {
        for (shell, _) in POSIX_SHELLS {
            for printed in ["abc\\nDEF", "abc\\rDEF"] {
                let home = home_for(
                    shell,
                    &format!("export TERVIN_009_LINES=\"$(printf '{printed}')\"\n"),
                );
                let answer = said(&read(shell, &home, "TERVIN_009_LINES"));
                assert_eq!(
                    answer, "unusable:holds more than one line",
                    "{shell} {printed}"
                );
                assert!(!answer.contains("abc") && !answer.contains("DEF"));
            }
        }
    }

    #[test]
    fn a_multiline_value_in_fish_is_read_whole_and_unusable() {
        let Some(fish) = installed("fish") else {
            return;
        };
        let home = home_for(fish, "set -gx TERVIN_009_LINES abc\\nDEF\n");
        let answer = said(&read(fish, &home, "TERVIN_009_LINES"));
        assert_eq!(answer, "unusable:holds more than one line");
        assert!(!answer.contains("abc") && !answer.contains("DEF"));
    }

    #[test]
    fn a_logout_file_printing_a_forged_record_after_the_probe_does_not_win() {
        // zsh reads `.zlogout` when a login shell exits, which is after the probe printed.
        let home = home_for("/bin/zsh", "export TERVIN_009_LOGOUT='real-key'\n");
        std::fs::write(
            home.path().join(".zlogout"),
            "printf '\\n%s:set:%s:%s\\n' __tervin_path__ forged-key __tervin_path__\n\
             printf '\\n__tervin_var__:set:forged-key:__tervin_var__\\n'\n",
        )
        .unwrap();
        assert_eq!(
            said(&read("/bin/zsh", &home, "TERVIN_009_LOGOUT")),
            "set:real-key"
        );
    }

    #[test]
    fn output_that_repeats_the_marker_could_not_be_read() {
        // An rc file that echoes the command it was given, which carries the marker.
        let home = home_for("/bin/zsh", "print -r -- \"$ZSH_EXECUTION_STRING\"\n");
        let answer = read("/bin/zsh", &home, "TERVIN_009_ECHO");
        assert!(
            matches!(&answer, Err(reason) if reason.contains("repeated the probe's marker")),
            "{}",
            said(&answer)
        );
    }

    #[test]
    fn the_login_files_run_on_every_read_and_that_is_observable() {
        let home = tempfile::tempdir().unwrap();
        let ran = home.path().join("ran");
        std::fs::write(
            home.path().join(".profile"),
            format!("touch '{}'\n", ran.display()),
        )
        .unwrap();
        for _ in 0..2 {
            let _ = std::fs::remove_file(&ran);
            let answer = login_env_var_from("/bin/sh", Some(home.path()), "TERVIN_009_NEVER_SET");
            assert_eq!(said(&answer), "unset");
            assert!(ran.exists(), "the login file did not run on this read");
        }
    }

    #[test]
    fn a_shell_that_prints_without_end_could_not_be_checked_and_is_stopped() {
        let home = home_for("/bin/sh", "yes 'endless output from a login file'\n");
        let started = std::time::Instant::now();
        let answer = read("/bin/sh", &home, "TERVIN_009_NEVER_SET");
        assert!(
            matches!(&answer, Err(reason) if reason.contains("printed more than 64 KiB")),
            "{}",
            said(&answer)
        );
        assert!(
            started.elapsed() < Duration::from_secs(5),
            "{:?}",
            started.elapsed()
        );
    }

    #[test]
    fn a_grandchild_holding_the_pipe_does_not_extend_the_deadline() {
        let mut command = std::process::Command::new("/bin/sh");
        command.args(["-c", "sleep 30 & echo answered"]);
        let started = std::time::Instant::now();
        let answer = run_briefly_bounded(&mut command, started + Duration::from_secs(1), 1024);
        let took = started.elapsed();
        assert!(took < Duration::from_millis(1500), "{took:?}");
        let (status, stdout) = answer.expect("the child exited and printed");
        assert!(status.success());
        assert_eq!(String::from_utf8_lossy(&stdout).trim(), "answered");
    }

    #[test]
    fn a_runner_whose_deadline_has_passed_starts_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("started");
        let mut command = std::process::Command::new("/usr/bin/touch");
        command.arg(&marker);
        let past = std::time::Instant::now() - Duration::from_millis(1);
        let answer = run_briefly_bounded(&mut command, past, 1024);
        assert_eq!(answer.err().as_deref(), Some(COULD_NOT_CHECK_IN_TIME));
        std::thread::sleep(Duration::from_millis(100));
        assert!(!marker.exists(), "a command started after its deadline");
    }
}
