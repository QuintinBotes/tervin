//! The IPC surface between the Rust core and the workspace UI.
//!
//! Three rules shape this module.
//!
//! **Nothing blocking runs on the async runtime.** Git and database calls are
//! blocking, and a `git status` on a cold repository is slow enough to drop
//! frames, so they are moved to a blocking pool. The terminal write path is the
//! exception: it is a lock and a `write`, and pushing it through a task queue
//! would add latency to every keystroke.
//!
//! **Terminal bytes never become JSON.** Output is delivered over an IPC channel
//! as raw binary, arriving in the UI as an `ArrayBuffer`. Encoding a build log as
//! a JSON string array would cost several times the bytes and a parse per frame.
//!
//! **Every path the webview hands Rust is either confined or deliberately not, and
//! the list below says which.** Every command that takes a path, a directory, or an
//! executable name from the UI is named here. Which of them check anything is not a
//! question a reader should have to answer by reading every function body, and it is
//! not a question a separate document can keep answering correctly once the code
//! moves — so the audit lives beside the commands, and
//! `the_path_audit_names_every_command_that_takes_one` fails when one is added
//! without a line in it.
//!
//! *Confined to the open project **and to the worktrees Tervin cut for Threads*** by
//! [`confined_to_project`], which canonicalises before it compares, so `..` and a
//! symlink pointing out of the tree are the same case rather than one caught and one
//! missed:
//!
//! - [`fs_list_dir`] — the file explorer. It expands one directory at a time from
//!   paths a previous listing gave it, so nothing it legitimately asks for is
//!   outside the project. A symlinked directory that leaves the project is refused
//!   with the destination named, which is a real behaviour change: the tree used to
//!   follow it.
//! - [`git_status`] — its optional `path` chooses which directory git is asked
//!   about, and git does not bound that the way it bounds a pathspec: pointed at
//!   another repository it reports that repository in full. Only the requested
//!   directory is confined. The repository git then finds by walking up from it may
//!   still enclose the project, because that is also true of the default, and a
//!   project opened at `repo/crates` has to keep reporting `repo`'s status.
//! - [`git_diff`], [`git_apply_hunks`] and [`review_attribution`] — each takes an
//!   optional `root`, which is the working tree the question is about rather than a
//!   file inside it. Review reads a Thread's own checkout through it, which is the
//!   only way the surface says anything true while isolated worktrees are the default.
//!   The `path` arguments beside it stay bounded by git, as below.
//!
//! The second root exists because a Thread's edits are outside the project on
//! purpose — [`place_thread`] checks each one out under
//! `tervin_core::paths::worktrees_dir()`, so a confinement that knew only the project
//! root would refuse every question about the work agents are actually doing. What is
//! accepted is what `AppState::worktrees` holds: a checkout this process created and
//! has not removed. The registry is the check, never the shape of the path.
//!
//! That registry is also the limit on what Review can be pointed at. A worktree kept
//! because it held uncommitted work outlives the process that made it, and after a
//! restart it is on disk, listed by [`thread_worktrees`], and in no registry — so it
//! is named there and not readable here. Accepting it on the strength of its branch
//! prefix would make the shape of a path the check, which is the thing this boundary
//! exists to not do.
//!
//! The remaining git commands — [`git_stage`], [`git_unstage`], [`git_branches`],
//! [`git_log`] — still resolve against `AppState::project_root` alone. That is a limit
//! and not a protection, and it is why Review's staging controls act on the tree its
//! diff came from and its branch and log panels do not.
//!
//! *Bounded by something other than a check here*, which is why adding one would be
//! duplication that later reads as the only protection:
//!
//! - [`git_diff`], [`git_stage`], [`git_unstage`], [`git_apply_hunks`] — every `path`
//!   is a git pathspec run with the repository root as the working directory, and
//!   git exits 128 with "is outside repository" for `../x` and for `/etc/x` alike.
//!   `git_apply_hunks` never applies a caller-supplied patch either: the patch is
//!   rebuilt from git's own diff output for the hunks that were selected.
//! - [`path_complete`] — `relative_to` is a string prefix filter over an in-memory
//!   snapshot whose entries are paths *relative to* the project root, produced by the
//!   index walk. The command touches the filesystem not at all, so the index root is
//!   the bound and a `..` matches nothing rather than escaping.
//! - [`thread_start`] and [`thread_send`] attachments — an `Attachment::File` becomes
//!   the line "Relevant file: <path>" in the prompt. Tervin does not open it. Naming
//!   a path to an agent that can already read the filesystem is not Tervin reading
//!   it, and this is the boundary that keeps "never send anything the user did not
//!   attach" true.
//!
//! *Reaches no filesystem*, so there is nothing to confine and a check would be
//! theatre:
//!
//! - [`rules_evaluate`] — `cwd` is classified as a string and recorded in the audit.
//! - [`command_inspect`] — the same string, handed to the same classifier, which reads
//!   it to describe a side effect and never opens it.
//! - [`connection_launch_spec`] — `cwd` is copied into the returned spec, which is
//!   shown to the user and becomes real only if it comes back through `pty_spawn`.
//! - [`connection_profile_save`] — the `cwd` on a saved connection is stored as JSON
//!   in the settings table and, on the way back out, copied into a launch spec
//!   exactly as above. It is refused outright for the kinds that would ignore it,
//!   which is a check about honesty rather than about containment.
//! - [`scrollback_save`] — `cwd` is stored as a column.
//! - [`forget_directory`] — deletes the row with that key.
//! - [`recent_directories`] — takes a query, not a path. It does stat the paths it
//!   returns, to mark the ones that are gone, but those came from the shell hook
//!   recording directories the user was actually in.
//!
//! *Deliberately unconfined*, because a check would remove the feature rather than
//! protect it:
//!
//! - [`pty_spawn`] — a terminal that can only open a shell inside one directory is
//!   not a terminal.
//! - [`thread_start`] — `cwd` is where the agent works, and the user chooses it. What
//!   the agent does once it is there is gated by Tervin Rules, which is the control
//!   that exists for this; a confined `cwd` would suggest a second one that does not.
//! - [`set_project_root`] — this *is* the user naming a project. It rejects a path
//!   that is not a directory and accepts any directory on the machine, which is
//!   correct: every other bound on this list is measured from its result.
//! - [`shell_complete`] — `cwd` is the directory the line was typed in, and it decides
//!   the answer as much as the line does: `git checkout ` outside a repository offers
//!   nothing at all. Confining it to the project would break completion in every pane
//!   opened elsewhere, which is most of them. What runs there is the user's own
//!   compsys inside a `zsh -f` that reads none of their rc files — the same code the
//!   same Tab press would run in that directory, and nothing sourced from the
//!   directory itself.
//! - [`agents_add_acp`] and [`agents_save_profiles`] — `binary` is an executable to
//!   run, typed into Settings. Same decision as `pty_spawn`'s `program`.
//! - [`terminal_profiles_save`] — a terminal profile is a shell to run and a directory
//!   to run it in, both typed into Settings, and the whole point of naming one is that
//!   it opens somewhere other than here. Same decision as `pty_spawn`, whose argument
//!   it inherits: a terminal that can only open a shell inside one directory is not a
//!   terminal. What is checked instead is honesty — arguments with no program to pass
//!   them to, a font size no setting could undo, a default naming a profile that is not
//!   there — see `TerminalProfileConfig::problem`.
//! - [`terminal_profile_launch_spec`] — `cwd` is where a saved profile would open,
//!   copied into the returned spec and becoming real only if it comes back through
//!   `pty_spawn`. The profile it names is looked up in the set already loaded, so this
//!   reads no file the user did not already put in `terminals.toml`.
//! - [`open_path`] — outside the project *and* the home directory is a question for
//!   the user rather than a refusal, because the path was printed by a command they
//!   ran. See [`decide_and_open`].
//! - [`theme_import`] — the file the user chose in the open dialog, which is anywhere
//!   they keep files; confining it to the project would leave a theme importable only
//!   from inside a checkout. What comes back is not the file: the text is returned only
//!   if it parses as a theme document, so a path that is not one yields an error naming
//!   it rather than its contents. That is the bound, and it is narrower than a check on
//!   the path would be — see [`read_theme_file`]. Its sibling [`theme_export`] takes no
//!   path at all: the directory is Tervin's own and the file name is the theme's id,
//!   which must be a file name before anything is written.

use crate::state::{AppState, PaneState, ThreadRuntime, ThreadWorktree};
use agent_runtime::runtime::{Attachment, LaunchConfig};
use agent_runtime::{AgentProfile, ImportCandidate, ProfileConfig};
use block_engine::{
    BlockBuilder, BlockEvent, BlockFilter, BlockSummary, NestedKind, PaneIntegration,
};
use git_service::{DiffMode, FileDiff, RepoStatus};
use rules_engine::{ActionContext, ActionKind, ApprovalOutcome, ApprovalRequest, Decision};
use serde::{Deserialize, Serialize};
use shell_integration::{HelpParsing, IntegrationStatus, Shell, ShellAliases};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, State};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_core::{BlockId, PaneId, SessionId, ThreadId};

/// Errors crossing the IPC boundary, rendered as a plain message for the UI.
#[derive(Debug, Serialize)]
pub struct CommandError {
    pub message: String,
    /// A short, stable code the UI can branch on.
    pub code: String,
}

impl CommandError {
    fn new(code: &str, message: impl std::fmt::Display) -> Self {
        Self {
            code: code.to_string(),
            message: message.to_string(),
        }
    }
}

impl<E: std::fmt::Display> From<E> for CommandError {
    fn from(e: E) -> Self {
        Self::new("error", e)
    }
}

type Result<T> = std::result::Result<T, CommandError>;

/// Run blocking work off the async runtime.
async fn blocking<T, F>(f: F) -> Result<T>
where
    F: FnOnce() -> Result<T> + Send + 'static,
    T: Send + 'static,
{
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| CommandError::new("panic", e))?
}

// ============================================================ terminal

/// Everything needed to open a pane.
#[derive(Debug, Deserialize)]
pub struct SpawnRequest {
    pub cwd: Option<String>,
    pub cols: u16,
    pub rows: u16,
    /// Run this instead of the user's shell — the Tier 3 agent path.
    pub program: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: Vec<(String, String)>,
    /// Attribute this pane's Blocks to a Thread.
    pub thread_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SpawnResponse {
    pub pane_id: String,
    pub shell: Option<Shell>,
    /// Whether the hook will load in this pane, whether by injection or because
    /// the user sourced it themselves.
    pub integration_installed: bool,
    /// Why integration is unavailable, when it is. Surfaced rather than leaving
    /// an empty Blocks list unexplained.
    pub integration_note: Option<String>,
}

/// Open a terminal pane and start streaming its output.
#[tauri::command]
pub async fn pty_spawn(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    request: SpawnRequest,
    on_output: Channel<InvokeResponseBody>,
) -> Result<SpawnResponse> {
    let pane_id = PaneId::new();
    let cwd = request
        .cwd
        .clone()
        .unwrap_or_else(|| state.project_root().display().to_string());

    let mut config = match &request.program {
        Some(program) => PtyConfig::command(
            pane_id.clone(),
            program.clone(),
            request.args.clone(),
            Some(cwd.clone()),
        ),
        None => PtyConfig::login_shell(pane_id.clone(), Some(cwd.clone())),
    };
    config.cols = request.cols.max(1);
    config.rows = request.rows.max(1);
    config.env = request.env.clone();

    // Shell integration, injected rather than requested.
    //
    // Blocks need the shell to report prompt boundaries. Asking the user to edit
    // their rc file first would mean the product does not work when they open it,
    // so Tervin injects the hook itself — via ZDOTDIR for zsh, --init-file for
    // bash, vendor_conf.d for fish — without modifying anything they own.
    let shell = Shell::detect(&config.program);
    let shell_dir = tervin_core::paths::shell_dir();

    let mut integration_active = false;
    let mut integration_note: Option<String> = None;

    // A hook the user sourced themselves already works, whatever this pane was
    // opened to run; injecting on top would load it twice.
    let already_sourced =
        shell.is_some_and(|shell| shell_integration::status(shell, &shell_dir).installed);

    // What this pane was opened to run, before injection rewrites any of it. Read
    // below to decide whether the pane's prompt starts out somewhere Tervin's hook
    // cannot reach — `ssh` — which is a statement about the command line and has to
    // be made from the one that was asked for.
    let launch_argv: Vec<String> = std::iter::once(config.program.clone())
        .chain(config.args.iter().cloned())
        .collect();

    if already_sourced {
        integration_active = true;
    } else if let Some(shell) = shell.filter(|_| injectable_launch(&request.program, &launch_argv))
    {
        let injection =
            shell_integration::prepare_injection(shell, &shell_dir, state.injection_mode());
        if let Some(reason) = &injection.unavailable {
            integration_note = Some(reason.clone());
        } else if injection.is_active() {
            integration_active = true;
            // `apply_args` owns the ordering: `--init-file` has to precede
            // the shell's own arguments and PowerShell's `-Command` has to
            // follow them, because it consumes everything after itself.
            config.args = injection.apply_args(&config.args);
            config.env.extend(injection.env);
        }
    } else if let Some(program) = &request.program {
        // A managed command — `ssh`, tmux, a serial line, an agent CLI — is not
        // Tervin's to reconfigure, so nothing was injected and no hook is claimed.
        // What that costs is not knowable from here: `ssh` reaches a shell whose rc
        // files Tervin has never seen, and the far side either loads a hook or does
        // not. So this states what Tervin did, and leaves the outcome to
        // `pane://integration`, which reports what the byte stream actually shows.
        //
        // Said at all because the alternative was silence: this branch used to leave
        // the note `None`, and the pane filled the gap with "Tervin has no shell hook
        // for this shell" — wrong twice over an SSH pane, because there is a hook and
        // the shell in question is on another machine.
        integration_note = Some(managed_command_note(program));
    }

    // Per-pane Block assembly.
    let mut builder = BlockBuilder::new(
        pane_id.clone(),
        SessionId::new(),
        cwd.clone(),
        state.spill_dir.clone(),
    );
    builder.set_thread(request.thread_id.clone().map(ThreadId::from_external));
    // A pane opened *as* a handoff has no local shell to bracket anything, so the
    // only statement of where its prompt is comes from the command it was started
    // with. Without this an SSH pane could never reach `unreported`, and the app's
    // own connect path was the one route that was never offered the remote install —
    // the user had to know to open a local pane and retype `ssh host` by hand.
    //
    // Only where Tervin injected nothing. A pane that got the hook is reporting, and
    // a `zsh` profile launched by name would otherwise be read as a subshell handoff
    // for the moment before its first mark arrives.
    if !integration_active {
        builder.set_launch_command(&launch_argv);
    }
    builder.set_project(
        std::path::Path::new(&cwd)
            .file_name()
            .and_then(|s| s.to_str())
            .map(String::from),
    );

    state.panes.write().insert(
        pane_id.clone(),
        PaneState {
            builder,
            thread_id: request.thread_id.clone().map(ThreadId::from_external),
        },
    );

    let sink_state = state.inner().clone();
    let sink_app = app.clone();
    let sink = Arc::new(move |event: PtyEvent| match event {
        PtyEvent::Chunk(chunk) => {
            // Bytes to the renderer first: nothing else may delay drawing.
            let _ = on_output.send(InvokeResponseBody::Raw(chunk.bytes.clone()));

            // Colour-scheme handling before the Block engine, because it is not a Block
            // concern: it is the terminal answering a question the program asked.
            answer_color_scheme(&sink_state, &chunk);

            // `133;B` is deliberately *not* announced here. It says the shell has drawn
            // a prompt and is reading, and what the UI wants from it is a column — which
            // only means anything at the point in the byte stream where the marker sits.
            // An event travels on a different transport from the bytes, so it cannot be
            // ordered against them, and the pane component ended up waiting for xterm's
            // whole write queue to drain instead: a column past any type-ahead the same
            // chunk carried. `TerminalPane.tsx` reads the marker out of the stream with
            // an OSC handler, which is why the bytes above go to the renderer verbatim.

            let events = match sink_state.panes.write().get_mut(&chunk.pane_id) {
                Some(pane) => pane.builder.consume(&chunk),
                None => Vec::new(),
            };
            handle_block_events(&sink_state, &sink_app, events);
        }
        PtyEvent::Exited { pane_id, exit_code } => {
            let events = match sink_state.panes.write().get_mut(&pane_id) {
                Some(pane) => pane.builder.on_session_end(exit_code),
                None => Vec::new(),
            };
            handle_block_events(&sink_state, &sink_app, events);
            // The Threads stay on disk — the conversation happened. Only the live
            // session mapping goes, so a new agent in a reused pane id starts clean.
            sink_state.pane_agents.forget_pane(&pane_id);
            let _ = sink_app.emit(
                "pane://exited",
                serde_json::json!({ "paneId": pane_id.as_str(), "exitCode": exit_code }),
            );
        }
    });

    state
        .terminals
        .spawn(config, sink)
        .map_err(|e| CommandError::new("pty_spawn", e))?;

    Ok(SpawnResponse {
        pane_id: pane_id.to_string(),
        shell,
        integration_installed: integration_active,
        integration_note,
    })
}

/// Whether this launch is a shell Tervin may rewrite the arguments of.
///
/// `Shell::detect` answers a question about a *name*, and injection needs one about a
/// launch. Three cases, and the middle one is the repair:
///
/// - No `program`: the ordinary login shell, which Tervin composed itself.
/// - A `program` that ends at a prompt: `Connections → Shells` resolves a profile to
///   `/bin/zsh` and puts it on the pane as `program`. That used to be read as a
///   managed command, so injection was skipped and the pane was told it "was opened
///   to run `/bin/zsh`, not a shell on this machine" — false in both halves, and it
///   argued against the one repair that would have worked.
/// - A `program` that does not: `bash -c 'make'` and `sh deploy.sh` name a shell and
///   run one thing. Injection adds `--init-file` and `-i`, which would make a launch
///   interactive that must not be.
///
/// The third case is decided by `nested::classify_argv` rather than by a rule spelled
/// out again here, because it is the same question the pane's own integration state
/// asks about the same argv, and two spellings of it would eventually disagree.
fn injectable_launch(program: &Option<String>, launch_argv: &[String]) -> bool {
    if program.is_none() {
        return true;
    }
    matches!(
        block_engine::nested::classify_argv(launch_argv),
        Some(env) if env.kind == block_engine::NestedKind::Subshell
    )
}

/// What a pane opened to run a command is told about its shell hook.
///
/// Deliberately a statement about Tervin's own action and nothing else. Whether
/// Blocks form in a pane running `ssh` is a fact about a machine this process has
/// never contacted, and a note that answered it here would be guessing; the answer
/// arrives later, from bytes, on `pane://integration`.
fn managed_command_note(program: &str) -> String {
    format!(
        "Tervin did not install its shell hook in this pane: it was opened to run `{program}`, not a shell on this machine. Blocks form here only if whatever that reaches reports prompt boundaries itself."
    )
}

/// Answer a program's light/dark question, and remember whether it wants updates.
///
/// The reply is written back as *input* to the program, which is how terminal status
/// reports work — so it goes through the same path as a keystroke.
///
/// Public because it is half a claim that only holds end to end. `pty_spawn`'s sink is
/// the only caller that ships, and `tests/system_color_scheme.rs` is the other: it puts
/// this on a sink over a real PTY so "a program that enabled 2031 is told when the
/// theme follows the system" is asserted through the same two functions the app runs,
/// rather than against a copy of them.
pub fn answer_color_scheme(state: &Arc<AppState>, chunk: &terminal_core::PtyChunk) {
    let has_query = chunk
        .queries
        .iter()
        .any(|q| matches!(q, terminal_core::TerminalQuery::ColorScheme { .. }));

    let scheme = {
        let mut cs = state.color_scheme.lock();
        // Subscription is carried on every chunk rather than inferred from a change, so
        // a pane that enabled the mode before Tervin started watching is still known.
        if chunk.color_scheme_updates {
            cs.subscribers.insert(chunk.pane_id.clone());
        } else {
            cs.subscribers.remove(&chunk.pane_id);
        }
        cs.scheme
    };

    if has_query {
        if let Err(e) = state.terminals.write(&chunk.pane_id, scheme.report()) {
            tracing::debug!("could not answer a colour-scheme query: {e}");
        }
    }
}

/// Tell every subscribed pane that the theme changed.
///
/// Called from the UI when the theme changes, because the UI owns the themes and the
/// backend only learns the resulting background colour. That includes a change the user
/// did not make by hand: with "follow the system light/dark setting" on, a change to the
/// OS appearance reaches here by the same route as a click in Settings, so there is one
/// path that reports to programs rather than two that could disagree.
#[tauri::command]
pub fn color_scheme_set(state: State<'_, Arc<AppState>>, dark: bool) -> Result<usize> {
    Ok(set_color_scheme(&state, dark))
}

/// The body of [`color_scheme_set`], reachable without a Tauri `State`.
///
/// Split out for the reason the theme-file helpers are: a `State` cannot be built
/// outside a running app, so a test that wanted this had the choice of asserting
/// against a reimplementation of it or asserting nothing. The command above is now
/// three lines and this is what both it and `tests/system_color_scheme.rs` run.
///
/// Returns how many panes were actually written to, which is the honest number: it
/// counts writes that landed, not subscriptions on the books.
pub fn set_color_scheme(state: &Arc<AppState>, dark: bool) -> usize {
    let scheme = if dark {
        terminal_core::ColorScheme::Dark
    } else {
        terminal_core::ColorScheme::Light
    };

    let subscribers = {
        let mut cs = state.color_scheme.lock();
        // Nothing to report when it has not actually changed. Programs redraw on this,
        // so a spurious report is a visible flicker.
        if cs.scheme == scheme {
            return 0;
        }
        cs.scheme = scheme;
        cs.subscribers.iter().cloned().collect::<Vec<_>>()
    };

    let mut told = 0;
    for pane in subscribers {
        // A pane that has since exited simply fails to write; that is not an error worth
        // reporting, and the next chunk would have dropped it anyway.
        if state.terminals.write(&pane, scheme.report()).is_ok() {
            told += 1;
        }
    }
    told
}

/// Whether the operating system is set to light or dark.
///
/// An observation, never a setting, and the difference is the point: Tervin follows
/// this only if the user turned sync on, and the theme in force stays the UI's
/// decision. So the answer travels up rather than being applied here.
///
/// It could not be answered honestly until recently. `tauri.conf.json` pinned
/// `"theme": "Dark"` on the main window, which on macOS forces `NSApp`'s appearance —
/// this would have said "dark" for ever, on a machine set to light, and
/// `tauri://theme-changed` would never have fired. Removing the pin is what makes both
/// halves real, and it is why the native title bar now follows the OS for everyone.
#[tauri::command]
pub fn system_appearance(window: tauri::Window) -> Result<&'static str> {
    let theme = window
        .theme()
        .map_err(|e| CommandError::new("system_appearance", e))?;
    match theme {
        tauri::Theme::Light => Ok("light"),
        tauri::Theme::Dark => Ok("dark"),
        // `Theme` is `#[non_exhaustive]`, so a variant added by a later Tauri arrives
        // here with no theme of Tervin's to map onto. Refused by name rather than
        // rounded to one of the two: the UI treats an error as "not observed" and stays
        // on the theme the user chose, which is the honest reading of not knowing.
        other => Err(CommandError::new(
            "system_appearance",
            format!("this build does not recognise the window theme {other:?}"),
        )),
    }
}

/// Persist finished Blocks and forward Block activity to the UI.
fn handle_block_events(state: &Arc<AppState>, app: &AppHandle, events: Vec<BlockEvent>) {
    for event in events {
        match event {
            BlockEvent::Started(block) => {
                let _ = app.emit("block://started", &block);
            }
            BlockEvent::Progress {
                block_id,
                total_bytes,
            } => {
                // Progress is high-frequency; the UI throttles its own redraw.
                let _ = app.emit(
                    "block://progress",
                    serde_json::json!({ "blockId": block_id.as_str(), "totalBytes": total_bytes }),
                );
            }
            BlockEvent::Finished(block) => {
                // Writing is blocking; keep it off the PTY pump thread's caller.
                let store = state.store.clone();
                let app = app.clone();
                let to_emit = block.clone();
                std::thread::spawn(move || {
                    if let Err(e) = store.upsert_block(&block) {
                        tracing::warn!("could not persist block {}: {e}", block.id);
                    }
                    let _ = app.emit("block://finished", &to_emit);
                });
            }
            BlockEvent::CwdChanged { pane_id, cwd, host } => {
                // Recorded before it is announced, so a `cd` is in the recent list even
                // if the UI is not listening yet.
                //
                // Only local directories: a path on a remote host does not exist here, and
                // offering to `cd` into it from a local pane would fail.
                if host.is_none() {
                    let store = state.store.clone();
                    let path = cwd.clone();
                    std::thread::spawn(move || {
                        if let Err(e) = store.record_directory(&path) {
                            tracing::debug!("could not record {path}: {e}");
                        }
                    });
                }
                let _ = app.emit(
                    "pane://cwd",
                    serde_json::json!({ "paneId": pane_id.as_str(), "cwd": cwd, "host": host }),
                );
            }
            BlockEvent::AgentActivity { pane_id, activity } => {
                // Reading a transcript is blocking file I/O and this runs on the PTY
                // pump, where a stall shows up as the terminal freezing. Off the
                // thread it goes.
                let state = state.clone();
                let app = app.clone();
                std::thread::spawn(move || {
                    let observation = state.pane_agents.observe(&activity, &pane_id, &state.store);

                    if let Some(thread) = &observation.thread {
                        if let Err(e) = state.store.upsert_thread(thread) {
                            tracing::warn!("could not persist observed thread: {e}");
                        }
                        let _ = app.emit("thread://observed", thread);
                    }
                    for event in &observation.events {
                        if let Err(e) = state.store.append_event(event, None) {
                            tracing::warn!("could not persist observed event: {e}");
                        }
                        let _ = app.emit("thread://event", event);

                        // A session someone ran themselves gets Blocks too. Its commands
                        // come from the transcript, so they arrive as `tool.requested`
                        // rather than `command.started` — the bridge ignores what it does
                        // not recognise, which keeps this a single code path.
                        if let Some(thread_id) = &event.thread_id {
                            let update = state.agent_blocks.observe(thread_id, event);
                            if update.started.is_some() || update.finished.is_some() {
                                crate::agent_blocks::apply(&state.store, &app, update);
                            }
                        }
                    }
                    if let Some((thread_id, thread_state)) = &observation.state {
                        let _ = app.emit(
                            "thread://state",
                            serde_json::json!({
                                "threadId": thread_id.as_str(),
                                "state": thread_state,
                                "label": thread_state.label(),
                            }),
                        );
                    }
                });
            }

            BlockEvent::TitleChanged { pane_id, title } => {
                // Shaped like `pane://cwd` and for the same reason: the pane component
                // is the only place that knows both this id — the one `pty_spawn` made
                // — and the id the UI gave the pane before its shell existed.
                //
                // Already de-duplicated by the builder, so one of these is one real
                // change rather than another prompt redraw.
                let _ = app.emit(
                    "pane://title",
                    serde_json::json!({ "paneId": pane_id.as_str(), "title": title }),
                );
            }

            BlockEvent::NotificationRequested {
                pane_id,
                title,
                body,
            } => {
                // Forwarded for the UI to show in its own notice rail. Not raised as a
                // system notification: a process asking for one is not the same as the
                // person wanting one, and OSC 777 can arrive from a remote host.
                let _ = app.emit(
                    "pane://notification",
                    serde_json::json!({
                        "paneId": pane_id.as_str(),
                        "title": title,
                        "body": body,
                    }),
                );
            }

            BlockEvent::ClipboardRequested {
                pane_id,
                host,
                selection,
                bytes,
            } => {
                // Surfaced, never performed here: a remote host must not be able
                // to take the local clipboard without the user seeing it.
                //
                // Named by pane for the reason `pane://cwd` is — the pane component is
                // the one place that holds both this id and the one the UI gave the
                // pane — and by host because that is what an answer is remembered
                // about. `text` is lossy on purpose: a clipboard write is text, and a
                // sequence that is not valid UTF-8 is still something the person
                // deciding should be shown rather than an error they cannot act on.
                let _ = app.emit(
                    "clipboard://requested",
                    serde_json::json!({
                        "paneId": pane_id.as_str(),
                        "host": host,
                        "selection": selection,
                        "text": String::from_utf8_lossy(&bytes),
                        "bytes": bytes.len(),
                    }),
                );
            }

            BlockEvent::IntegrationChanged { pane_id, state } => {
                // Named by pane for the reason `pane://cwd` is: the pane component is
                // the one place that holds both this id and the one the UI gave the
                // pane before its shell existed.
                //
                // Emitted synchronously, unlike the store writes above. These states
                // describe one pane over time — a guess, its confirmation, and the
                // recovery — and a thread each could deliver them in an order that
                // never happened, leaving a pane that has come back saying it is
                // still blind.
                let _ = app.emit("pane://integration", integration_payload(&pane_id, &state));
            }

            BlockEvent::ClipboardReadRefused {
                pane_id,
                host,
                selection,
            } => {
                // The whole of Tervin's response to an OSC 52 read: say so. Nothing is
                // written back to the pane, here or anywhere — answering would hand the
                // local clipboard to whatever asked, which over SSH is another machine.
                let _ = app.emit(
                    "clipboard://read-refused",
                    serde_json::json!({
                        "paneId": pane_id.as_str(),
                        "host": host,
                        "selection": selection,
                    }),
                );
            }
        }
    }
}

/// What the UI is told when a pane's view of its shell changes.
///
/// Flat, and with each state's own fields, so a consumer reads one shape rather
/// than unwrapping a tagged union it has to keep in step with Rust.
///
/// The two names for a destination are kept apart on purpose. `target` is the
/// token a person typed, which is a claim; `configuredTarget` is what
/// `~/.ssh/config` says that alias means, which is a claim by a file. Neither is
/// an observation of a machine, and neither may be shown where `host` is shown —
/// `host` comes from OSC 7, from a shell that is actually running.
fn integration_payload(pane_id: &PaneId, state: &PaneIntegration) -> serde_json::Value {
    // Resolved here rather than in the Block engine, which has no business reading
    // the user's SSH config, and behind a seam so the shape below can be asserted
    // against a config that is not this machine's — `SshConfig::load` reads the
    // developer's own `~/.ssh/config`, and a test written against that would be
    // asserting their infrastructure.
    integration_payload_with(pane_id, state, |alias| {
        session_manager::SshConfig::load()
            .get(alias)
            .map(|host| host.target())
    })
}

fn integration_payload_with(
    pane_id: &PaneId,
    state: &PaneIntegration,
    configured_target: impl Fn(&str) -> Option<String>,
) -> serde_json::Value {
    let (label, env, command) = match state {
        PaneIntegration::Reporting { host } => {
            return serde_json::json!({
                "paneId": pane_id.as_str(),
                "state": "reporting",
                "host": host,
            });
        }
        PaneIntegration::Entered { env, command } => ("entered", env, command),
        PaneIntegration::Unreported { env, command } => ("unreported", env, command),
    };

    // Only for an alias the config actually names — an invented expansion would be
    // worse than none. One small file read, on entering an SSH session rather than
    // per chunk, which is why it can sit on the pump thread the ordering above
    // depends on.
    let configured = match env.kind {
        NestedKind::Ssh => env.target.as_deref().and_then(configured_target),
        _ => None,
    };

    serde_json::json!({
        "paneId": pane_id.as_str(),
        "state": label,
        "kind": env.kind,
        "target": env.target,
        "configuredTarget": configured,
        "shell": env.shell,
        "command": command,
    })
}

/// Send user input to a pane.
///
/// Deliberately synchronous: this is on the keystroke path.
#[tauri::command]
pub fn pty_write(state: State<'_, Arc<AppState>>, pane_id: String, data: Vec<u8>) -> Result<()> {
    state
        .terminals
        .write(&PaneId::from_external(pane_id), &data)
        .map_err(|e| CommandError::new("pty_write", e))
}

#[tauri::command]
pub fn pty_resize(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    cols: u16,
    rows: u16,
) -> Result<()> {
    state
        .terminals
        .resize(&PaneId::from_external(pane_id), cols, rows)
        .map_err(|e| CommandError::new("pty_resize", e))
}

#[tauri::command]
pub fn pty_close(state: State<'_, Arc<AppState>>, pane_id: String) -> Result<()> {
    let id = PaneId::from_external(pane_id);
    state.panes.write().remove(&id);
    state
        .terminals
        .close(&id)
        .map_err(|e| CommandError::new("pty_close", e))
}

// ============================================================ blocks

#[tauri::command]
pub async fn blocks_query(
    state: State<'_, Arc<AppState>>,
    filter: BlockFilter,
) -> Result<Vec<BlockSummary>> {
    let store = state.store.clone();
    blocking(move || store.query_blocks(&filter).map_err(CommandError::from)).await
}

#[tauri::command]
pub async fn block_get(
    state: State<'_, Arc<AppState>>,
    block_id: String,
) -> Result<Option<block_engine::Block>> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || store.get_block(&id).map_err(CommandError::from)).await
}

/// Full raw output, including anything that spilled to disk.
#[tauri::command]
/// A Block's full output, as a reader would see it.
///
/// Escape sequences come off here rather than in the interface, with the same
/// routine the preview and the search index already use — three views of one
/// output that have to agree, and previously did not. Handing the bytes over
/// untouched put the terminal's own bookkeeping in front of the user: zsh's
/// partial-line marker and a window-title sequence rendered as `[1m[7m%[27m`,
/// which is not output they produced and not something they can act on.
pub async fn block_output(state: State<'_, Arc<AppState>>, block_id: String) -> Result<String> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || {
        let bytes = store.read_full_output(&id).map_err(CommandError::from)?;
        Ok(block_engine::parse::strip_ansi(&String::from_utf8_lossy(
            &bytes,
        )))
    })
    .await
}

#[tauri::command]
pub async fn block_set_bookmark(
    state: State<'_, Arc<AppState>>,
    block_id: String,
    bookmarked: bool,
) -> Result<()> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || {
        store
            .set_bookmark(&id, bookmarked)
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn block_set_tags(
    state: State<'_, Arc<AppState>>,
    block_id: String,
    tags: Vec<String>,
) -> Result<()> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || store.set_tags(&id, &tags).map_err(CommandError::from)).await
}

#[tauri::command]
pub async fn block_set_note(
    state: State<'_, Arc<AppState>>,
    block_id: String,
    note: Option<String>,
) -> Result<()> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || {
        store
            .set_note(&id, note.as_deref())
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn block_tags_all(state: State<'_, Arc<AppState>>) -> Result<Vec<String>> {
    let store = state.store.clone();
    blocking(move || store.all_tags().map_err(CommandError::from)).await
}

/// The machines Blocks have been recorded on, most recent first.
///
/// The vocabulary History builds its host filter from. It comes from what was
/// recorded rather than from the SSH config: a host in `~/.ssh/config` that nothing
/// has ever run on would be a filter with no answer behind it.
#[tauri::command]
pub async fn block_hosts_all(state: State<'_, Arc<AppState>>) -> Result<Vec<String>> {
    let store = state.store.clone();
    blocking(move || store.all_hosts().map_err(CommandError::from)).await
}

/// Attach a note to a range of lines in a Block's output.
///
/// The lines are 1-based and inclusive, counted over what [`block_output`] returned —
/// the same text the panel drew, escape sequences already off. There is deliberately no
/// counterpart for a region of live scrollback: the reason a Block's output can carry an
/// anchor and a pane cannot is written out on `Store::add_annotation`.
///
/// Returns nothing, though the store hands back the row it wrote. The panel re-reads the
/// list instead, so what it draws is what the database holds rather than what the write
/// said it would hold — the same reason the note field re-queries rather than trusting
/// its own draft.
#[tauri::command]
pub async fn annotation_add(
    state: State<'_, Arc<AppState>>,
    block_id: String,
    first_line: u32,
    last_line: u32,
    text: String,
) -> Result<()> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || {
        store
            .add_annotation(&id, first_line, last_line, &text)
            .map(|_| ())
            .map_err(CommandError::from)
    })
    .await
}

/// Every annotation on a Block, in the order they appear in its output.
#[tauri::command]
pub async fn annotation_list(
    state: State<'_, Arc<AppState>>,
    block_id: String,
) -> Result<Vec<block_engine::Annotation>> {
    let store = state.store.clone();
    let id = BlockId::from_external(block_id);
    blocking(move || store.annotations_for(&id).map_err(CommandError::from)).await
}

/// Forget one annotation. The Block and its output are untouched.
#[tauri::command]
pub async fn annotation_remove(state: State<'_, Arc<AppState>>, id: String) -> Result<()> {
    let store = state.store.clone();
    blocking(move || store.remove_annotation(&id).map_err(CommandError::from)).await
}

// ============================================================ git

#[tauri::command]
pub async fn git_status(
    state: State<'_, Arc<AppState>>,
    path: Option<String>,
) -> Result<Option<RepoStatus>> {
    let git = state.git.clone();
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || status_of(&git, path, &root, &worktrees)).await
}

/// All of [`git_status`] but the state lookup, so a test drives what the command runs
/// rather than a second copy of it.
pub fn status_of(
    git: &git_service::GitService,
    requested: Option<String>,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<Option<RepoStatus>> {
    // `path` selects the directory git is asked about, and git will report whichever
    // repository encloses it — including one that has nothing to do with the open
    // project. This is the only `git_*` argument git itself does not bound.
    let dir = confined_to_project(requested, project_root, thread_worktrees)?;
    let Some(repo) = git.repo_root(&dir) else {
        return Ok(None);
    };
    git.status(&repo).map(Some).map_err(CommandError::from)
}

/// How many untracked files [`git_diff`] reads before it stops.
///
/// One `git diff --no-index` subprocess per file, so this is a bound on spawns rather
/// than on bytes: a worktree someone unpacked an archive into would otherwise start
/// thousands of them before Review drew anything. Two hundred is far past the point
/// where the changed-file tree stops being something a person reads — the inspector's
/// footer gives up at twelve and points here — and nothing is unreachable beyond it,
/// because asking for one path still answers for any untracked file.
const UNTRACKED_DIFF_LIMIT: usize = 200;

#[tauri::command]
pub async fn git_diff(
    state: State<'_, Arc<AppState>>,
    mode: DiffMode,
    path: Option<String>,
    root: Option<String>,
) -> Result<Vec<FileDiff>> {
    let git = state.git.clone();
    let project = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || {
        let dir = confined_to_project(root, &project, &worktrees)?;
        let Some(repo) = git.repo_root(&dir) else {
            return Ok(Vec::new());
        };
        // An untracked file is uncommitted, and every one of `git diff`'s three modes is
        // blind to it — so the two scopes that claim to cover uncommitted work say so
        // with the files in them. `Staged` is left alone: a file in the index is tracked
        // by definition, and adding untracked ones there would make the scope a lie in
        // the other direction.
        let untracked = !matches!(mode, DiffMode::Staged);
        match path {
            Some(p) => {
                let tracked = git.diff_file(&repo, mode, &p).map_err(CommandError::from)?;
                match tracked {
                    Some(diff) => Ok(vec![diff]),
                    // No tracked change under that path. It is either untracked — the
                    // route the inspector's changed-file footer takes, which promises
                    // this exact file rather than whichever one Review had open — or it
                    // has no change at all, and then this is empty and says so.
                    None if untracked => Ok(git
                        .diff_untracked(&repo, &p)
                        .map_err(CommandError::from)?
                        .into_iter()
                        .collect()),
                    None => Ok(Vec::new()),
                }
            }
            None => {
                let mut diffs = git.diff(&repo, mode).map_err(CommandError::from)?;
                if untracked {
                    diffs.extend(
                        git.diff_untracked_all(&repo, UNTRACKED_DIFF_LIMIT)
                            .map_err(CommandError::from)?,
                    );
                }
                Ok(diffs)
            }
        }
    })
    .await
}

#[tauri::command]
pub async fn git_branches(state: State<'_, Arc<AppState>>) -> Result<Vec<git_service::Branch>> {
    let git = state.git.clone();
    let root = state.project_root();
    blocking(move || match git.repo_root(&root) {
        Some(repo) => git.branches(&repo).map_err(CommandError::from),
        None => Ok(Vec::new()),
    })
    .await
}

#[tauri::command]
pub async fn git_log(
    state: State<'_, Arc<AppState>>,
    limit: usize,
) -> Result<Vec<git_service::Commit>> {
    let git = state.git.clone();
    let root = state.project_root();
    blocking(move || match git.repo_root(&root) {
        // Commits Tervin did not make are marked so agent and external work is
        // never presented as the user's own.
        Some(repo) => git
            .log(&repo, limit.min(500), Some("Tervin-Session:"))
            .map_err(CommandError::from),
        None => Ok(Vec::new()),
    })
    .await
}

#[tauri::command]
pub async fn git_stage(state: State<'_, Arc<AppState>>, paths: Vec<String>) -> Result<()> {
    let git = state.git.clone();
    let root = state.project_root();
    blocking(move || match git.repo_root(&root) {
        Some(repo) => git.stage(&repo, &paths).map_err(CommandError::from),
        None => Err(CommandError::new("no_repo", "Not a git repository.")),
    })
    .await
}

#[tauri::command]
pub async fn git_unstage(state: State<'_, Arc<AppState>>, paths: Vec<String>) -> Result<()> {
    let git = state.git.clone();
    let root = state.project_root();
    blocking(move || match git.repo_root(&root) {
        Some(repo) => git.unstage(&repo, &paths).map_err(CommandError::from),
        None => Err(CommandError::new("no_repo", "Not a git repository.")),
    })
    .await
}

/// Apply or revert selected hunks.
///
/// Reverting is a destructive edit to the working tree, so it goes through
/// Tervin Rules like any other destructive action.
#[tauri::command]
pub async fn git_apply_hunks(
    state: State<'_, Arc<AppState>>,
    path: String,
    mode: DiffMode,
    hunks: Vec<usize>,
    reverse: bool,
    cached: bool,
    root: Option<String>,
) -> Result<()> {
    let git = state.git.clone();
    let project = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || {
        // The same checkout the diff was read from. Staging a hunk against the project
        // tree because that is where this command used to look would apply an agent's
        // change to a file it never edited — the failure worth spending an argument on,
        // because git would accept it whenever the two trees are close enough.
        let dir = confined_to_project(root, &project, &worktrees)?;
        let Some(repo) = git.repo_root(&dir) else {
            return Err(CommandError::new("no_repo", "Not a git repository."));
        };
        let diff = git
            .diff_file(&repo, mode, &path)
            .map_err(CommandError::from)?
            .ok_or_else(|| CommandError::new("no_diff", "That file has no diff any more."))?;
        let patch = diff
            .patch_for_hunks(&hunks)
            .ok_or_else(|| CommandError::new("no_hunks", "No applicable hunks were selected."))?;
        git.apply_patch(&repo, &patch, reverse, cached)
            .map_err(CommandError::from)
    })
    .await
}

/// One Thread's claim on one file, ready to be read out in a sentence.
#[derive(Debug, Clone, Serialize)]
pub struct ThreadClaim {
    pub thread_id: String,
    pub runtime_id: String,
    /// The runtime's own name where this build knows it, and the runtime id where it
    /// does not. An adapter registered after this list was built is named by its key
    /// rather than by a guess at what it calls itself.
    pub runtime_name: String,
    /// RFC3339, when Tervin recorded the change.
    pub ts: String,
}

/// Who changed one file, and who else did.
#[derive(Debug, Clone, Serialize)]
pub struct PathAttribution {
    /// Repository-relative, which is how `git diff` names files and therefore how
    /// Review does.
    pub path: String,
    /// The Thread that changed it most recently.
    pub author: ThreadClaim,
    /// Every other Thread that also changed it, newest first.
    ///
    /// Non-empty is the overlap §4.1 asks to be surfaced. Tervin shows it and stops
    /// there: nothing here merges, resolves, or ranks two agents' work.
    pub also: Vec<ThreadClaim>,
}

/// How many recorded file changes attribution reads.
///
/// A bound on rows, not on answers — a `patch.applied` for twenty files is one row.
/// Two thousand covers a working day of several agents editing steadily, and the cost
/// of the query is one indexed scan of `events` by kind; the alternative, a window in
/// days, would make attribution disappear from a file nobody had touched for a while,
/// which is exactly when someone asks who changed it.
const ATTRIBUTION_EVENTS: usize = 2000;

/// Which Thread changed each file Review can show, and who else changed it.
///
/// Two limits are real and are stated wherever this is rendered rather than left in a
/// comment. Attribution is **file-level**: `patch.applied` carries no line ranges, so
/// "the same file" is derivable and "the same region" is not. And a change with no
/// `file.changed` or `patch.applied` behind it — an agent editing through a shell
/// command, a Tier 3 pane — has no author here, rather than being handed to whichever
/// Thread happened to be running.
///
/// `root` answers *which tree*, and it has to, because a Thread working in a worktree
/// of its own records paths that are under no part of the project checkout: with the
/// project root as the only frame, every claim an isolated Thread ever made was
/// dropped by [`repo_relative`] and every file in Review read "no Thread reported
/// changing this file". It is confined the same way [`git_status`]'s directory is —
/// the project, or a worktree this process cut and still holds.
#[tauri::command]
pub async fn review_attribution(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
) -> Result<Vec<PathAttribution>> {
    let store = state.store.clone();
    let git = state.git.clone();
    let project = state.project_root();
    let worktrees = state.worktree_roots();
    // Resolved before the hop onto the blocking pool: the registry is a lock in this
    // process, and holding it across a thread boundary would put every Thread launch
    // behind a Review refresh.
    let names = runtime_display_names(&state.agents.read());
    blocking(move || {
        let dir = confined_to_project(root, &project, &worktrees)?;
        // Review shows one working tree, so a repository is what makes any of these
        // claims addressable. Without one there is no diff to attribute.
        let Some(repo) = git.repo_root(&dir) else {
            return Ok(Vec::new());
        };
        let rows = store
            .file_attributions(ATTRIBUTION_EVENTS)
            .map_err(CommandError::from)?;
        Ok(attribute_paths(&repo, rows, &names))
    })
    .await
}

/// Runtime id → the name that runtime calls itself.
pub fn runtime_display_names(
    registry: &agent_runtime::RuntimeRegistry,
) -> std::collections::HashMap<String, String> {
    let mut names: std::collections::HashMap<String, String> = agent_runtime::GENERIC_AGENTS
        .iter()
        .map(|a| (a.runtime_id.to_string(), a.display_name.to_string()))
        .collect();
    // Adapters last, so a structured adapter's own name wins over the generic entry
    // for the same binary — "Codex" the adapter and "Codex" the managed pane are the
    // same product, and the adapter is the one that produced the event.
    for adapter in registry.snapshot() {
        names.insert(
            adapter.runtime_id().to_string(),
            adapter.identity().display_name,
        );
    }
    names
}

/// Group recorded claims by the file they name, newest first.
///
/// Separate from the command so it can be driven against a real store and a real
/// repository without a Tauri handle.
pub fn attribute_paths(
    repo: &Path,
    rows: Vec<block_engine::FileAttribution>,
    names: &std::collections::HashMap<String, String>,
) -> Vec<PathAttribution> {
    // Insertion order is the answer's order — the store hands these over newest first,
    // and a map that sorted by path would lose that.
    let mut order: Vec<String> = Vec::new();
    let mut claims: std::collections::HashMap<String, Vec<ThreadClaim>> =
        std::collections::HashMap::new();

    for row in rows {
        let Some(path) = repo_relative(repo, &row.path, row.cwd.as_deref()) else {
            continue;
        };
        let entry = claims.entry(path.clone()).or_insert_with(|| {
            order.push(path);
            Vec::new()
        });
        // A Thread that edited one file forty times is one claim on it. The count is
        // not the point; who touched it is.
        if entry.iter().any(|c| c.thread_id == row.thread_id) {
            continue;
        }
        entry.push(ThreadClaim {
            runtime_name: names
                .get(&row.runtime_id)
                .cloned()
                .unwrap_or_else(|| row.runtime_id.clone()),
            thread_id: row.thread_id,
            runtime_id: row.runtime_id,
            ts: row.ts,
        });
    }

    order
        .into_iter()
        .filter_map(|path| {
            let mut threads = claims.remove(&path)?.into_iter();
            let author = threads.next()?;
            Some(PathAttribution {
                path,
                author,
                also: threads.collect(),
            })
        })
        .collect()
}

/// A recorded path as `git diff` would name it, or nothing.
///
/// Nothing in three cases, and each is a claim Tervin declines to make rather than a
/// failure: a relative path with no directory to resolve it against; a path that is
/// not valid UTF-8, which would have to be mangled to be reported at all; and a path
/// outside this repository. The last one is the common one and the important one — a
/// Thread working in its own worktree changed `src/lib.rs` *there*, and the project
/// tree's `src/lib.rs` is a different file that Thread never touched.
fn repo_relative(repo: &Path, path: &str, cwd: Option<&str>) -> Option<String> {
    let raw = Path::new(path);
    let absolute = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        Path::new(cwd?).join(raw)
    };
    // `strip_prefix` rather than a string comparison, because it matches whole
    // components: a repository at `/src/tervin` must not swallow `/src/tervin-app`.
    absolute
        .strip_prefix(repo)
        .ok()?
        .to_str()
        .map(str::to_string)
}

// ============================================================ rules

#[tauri::command]
pub fn rules_list(state: State<'_, Arc<AppState>>) -> Vec<rules_engine::PolicyRule> {
    state.rules.rules()
}

#[tauri::command]
pub fn rules_pending(state: State<'_, Arc<AppState>>) -> Vec<ApprovalRequest> {
    state.rules.pending_requests()
}

/// What Tervin would do with a command, without running it.
///
/// Aliases are expanded first: the risk of `deploy` depends entirely on what
/// `deploy` is aliased to.
#[derive(Debug, Serialize)]
pub struct EvaluationResult {
    pub decision: Decision,
    /// Set when an alias changed what will actually run.
    pub expansion: Option<shell_integration::Expansion>,
}

#[tauri::command]
pub async fn rules_evaluate(
    state: State<'_, Arc<AppState>>,
    command: String,
    cwd: Option<String>,
) -> Result<EvaluationResult> {
    let cwd = cwd.unwrap_or_else(|| state.project_root().display().to_string());
    let aliases = crate::aliases_snapshot();
    let expansion = aliases.expand_command_line(&command);
    let effective = if expansion.changed() {
        expansion.expanded.clone()
    } else {
        command.clone()
    };

    let ctx = ActionContext::user(cwd);
    let decision = state.rules.evaluate(&effective, ActionKind::Command, &ctx);

    Ok(EvaluationResult {
        decision,
        expansion: expansion.changed().then_some(expansion),
    })
}

/// What Tervin Rules makes of a line that has been typed but not run.
///
/// The parse and the tiers are the classifier's own, and `expansion` is set when an
/// alias meant the classifier read something other than what is on the screen.
#[derive(Debug, Serialize)]
pub struct CommandInspection {
    #[serde(flatten)]
    pub parse: rules_engine::LineParse,
    /// Set when an alias changed what would actually run.
    pub expansion: Option<shell_integration::Expansion>,
    /// What the tiers above were read without.
    ///
    /// Empty on a machine whose shell answered and whose line uses nothing Tervin
    /// declines to emulate. Each sentence names a thing that was not taken into
    /// account, because an empty alias table means either "you have no aliases" or
    /// "Tervin could not read them", and the second one makes every tier here a tier
    /// for a line that may not be the one that runs. `SettingsPanel` draws the same
    /// distinction for agent accounts; a strip that classifies `deploy` as typed while
    /// the shell would have expanded it is the same omission with a worse consequence.
    pub caveats: Vec<String>,
}

/// Read a typed command line the way the classifier reads it, without running it.
///
/// The completion menu draws this above its candidates: the commands the line splits
/// into, what each one's program and arguments are, and the tier the rules engine
/// gives each. It exists because a line is easiest to reconsider before Return, and
/// there is nothing else in the interface that says `echo hi && rm -rf /` is two
/// commands and one of them is critical.
///
/// **Every assessment comes back unenforceable, and that is the whole honesty of the
/// surface.** [`rules_engine::classify`] marks an assessment enforceable to mean
/// Tervin *can* hold a gate for that kind of action — true of an agent's tool calls,
/// which go through [`crate::state::TervinArbiter`] and can be refused. Nothing gates
/// what a user types into their own shell: the bytes go to a pty and the shell runs
/// them. Passing the classifier's `true` through to a strip drawn above a prompt would
/// present an observation as a gate, so this is the caller `classify`'s own comment
/// names — the one that only observes, and says so.
///
/// Aliases are expanded first, for the reason [`rules_evaluate`] expands them: the risk
/// of `deploy` is entirely the risk of what `deploy` is aliased to. The expansion is
/// returned rather than quietly applied, because a parse of a line the user cannot see
/// is worse than no parse.
///
/// **The three things the alias snapshot knows that the classifier cannot.** A shell
/// function is not expandable and reads as an unknown binary; a global alias is a word
/// Tervin declines to substitute; and an alias table that could not be read at all is an
/// empty table, indistinguishable from a machine with no aliases. Each of those makes
/// the tier below it a tier for a line other than the one that will run, so each is said
/// out loud — in a command's own reasons for the first, and in `caveats` for the rest.
///
/// Cheap enough to answer inline: a split, a tokenise and a table of rules over one
/// line of text, with no process, no database and no filesystem behind it.
#[tauri::command]
pub fn command_inspect(
    state: State<'_, Arc<AppState>>,
    line: String,
    cwd: Option<String>,
) -> CommandInspection {
    // An empty string is a pane that has not learned its directory yet, not a
    // directory — the same case `shell_complete` guards, and the same fallback.
    let cwd = cwd
        .filter(|c| !c.is_empty())
        .unwrap_or_else(|| state.project_root().display().to_string());

    inspect_line(&line, &cwd, &crate::aliases_snapshot())
}

/// The body of [`command_inspect`], with the two things it reads passed in.
///
/// Separated so the claim that matters here can be tested without a window: the
/// aliases are a process-wide snapshot and the project root lives in `AppState`, and
/// neither is what these assertions are about.
pub fn inspect_line(line: &str, cwd: &str, aliases: &ShellAliases) -> CommandInspection {
    let expansion = aliases.expand_command_line(line);
    let effective = if expansion.changed() {
        expansion.expanded.as_str()
    } else {
        line
    };

    let mut parse = rules_engine::inspect(effective, cwd);

    // A shell function is not an alias and does not expand: its body is code inside the
    // user's shell, which Tervin cannot read. The classifier meets an unknown program
    // and finds nothing to say, and "nothing to say" drawn as `low` is the classifier's
    // own module doc read backwards — uncertainty reported as safety. `deploy() {
    // kubectl apply --context prod; }` is the case: a function, so no expansion, and a
    // strip that stayed quiet about it would be quietest about the worst line.
    for command in &mut parse.commands {
        if aliases.is_function(&command.program) {
            let reason = format!(
                "`{}` is a shell function. Tervin cannot read its body, so what it runs is unknown.",
                command.program
            );
            note_unknown(&mut command.risk, &reason);
            note_unknown(&mut parse.line, &reason);
        }
    }

    let caveats = inspection_caveats(&parse, aliases);

    mark_observed(&mut parse.line);
    for command in &mut parse.commands {
        mark_observed(&mut command.risk);
    }

    CommandInspection {
        parse,
        expansion: expansion.changed().then_some(expansion),
        caveats,
    }
}

/// Fold something Tervin could not read into an assessment of what it could.
///
/// Never downgrades. A line that runs a shell function *and* `rm -rf /` is still
/// critical; the unknown is added to what is known rather than replacing it. `Moderate`
/// is the floor because it is what `classify` already uses for a command whose effects
/// it cannot see, and a second answer to the same question would be a second classifier.
fn note_unknown(risk: &mut tervin_core::RiskAssessment, reason: &str) {
    risk.level = risk.level.max(tervin_core::RiskLevel::Moderate);
    if !risk.reasons.iter().any(|r| r == reason) {
        risk.reasons.push(reason.to_string());
    }
    let effect = "Unknown — Tervin could not inspect this action.";
    if !risk.side_effects.iter().any(|e| e == effect) {
        risk.side_effects.push(effect.to_string());
    }
}

/// What the classification could not take into account, in sentences that name a cause.
///
/// Both of these are cases where the strip would otherwise be confidently describing a
/// line other than the one that will run, with nothing on screen to say so.
fn inspection_caveats(parse: &rules_engine::LineParse, aliases: &ShellAliases) -> Vec<String> {
    let mut out = Vec::new();

    if !aliases.enumerated {
        // The failure this covers is silent by construction: an unrecognised `$SHELL`
        // or an rc file that outlasts the enumeration timeout both leave an empty map,
        // and an empty map expands nothing. The tier would then be the tier of the word
        // the user typed — which is the exact failure expansion exists to prevent.
        out.push(
            "Tervin could not read your shell aliases, so this line was classified exactly as \
             typed. This is not the same as having none."
                .to_string(),
        );
        // And whatever went wrong, verbatim rather than summarised: the note names the
        // shell and the cause, which is the only thing that distinguishes a timeout from
        // a `$SHELL` Tervin does not recognise. Only when enumeration failed — the notes
        // a *successful* read leaves behind describe the table rather than this line, and
        // a caveat that appears under every line is one people learn to stop reading.
        out.extend(aliases.notes.iter().cloned());
    }

    if !aliases.global_aliases.is_empty() {
        // zsh global aliases substitute a word in *any* position, and `shell-integration`
        // deliberately does not emulate them — guessing at where they apply would be
        // worse than not trying. What it can do is say the word is one, and what it
        // stands for, so the user can see that the tier was read without it.
        for word in parse
            .commands
            .iter()
            .flat_map(|c| {
                std::iter::once(c.program.as_str())
                    .chain(c.arguments.iter().map(|a| a.text.as_str()))
            })
            .collect::<std::collections::BTreeSet<_>>()
        {
            if let Some(value) = aliases.global_aliases.get(word) {
                out.push(format!(
                    "`{word}` is a zsh global alias for `{value}`. Tervin does not apply global \
                     aliases, so the tiers above were read without it."
                ));
            }
        }
    }

    out
}

/// Mark an assessment as the observation it is.
///
/// One line, and it is the difference between describing a command and claiming to
/// stand between the user and it.
fn mark_observed(risk: &mut tervin_core::RiskAssessment) {
    risk.enforceable = false;
}

#[tauri::command]
pub fn rules_resolve(
    state: State<'_, Arc<AppState>>,
    request_id: String,
    outcome: ApprovalOutcome,
) -> Result<serde_json::Value> {
    let id = tervin_core::RequestId::from_external(request_id);
    let result = state.rules.resolve(&id, outcome);

    let (kind, command) = match &result {
        rules_engine::ResolveResult::Approved {
            request,
            command,
            scope,
        } => {
            let _ = state.store.append_audit(
                request.thread_id.as_ref(),
                "user",
                &request.action,
                "decided",
                Some("approved"),
                Some("tervin"),
                Some(scope.label()),
                serde_json::to_string(&request.risk).ok().as_deref(),
                None,
            );
            ("approved", Some(command.clone()))
        }
        rules_engine::ResolveResult::Denied { request, reason } => {
            let _ = state.store.append_audit(
                request.thread_id.as_ref(),
                "user",
                &request.action,
                "decided",
                Some("denied"),
                Some("tervin"),
                None,
                None,
                Some(reason),
            );
            ("denied", None)
        }
        rules_engine::ResolveResult::ReEvaluate { command, .. } => {
            ("re_evaluate", Some(command.clone()))
        }
        rules_engine::ResolveResult::Unknown => ("unknown", None),
    };

    Ok(serde_json::json!({ "result": kind, "command": command }))
}

#[tauri::command]
pub fn rules_add(state: State<'_, Arc<AppState>>, rule: rules_engine::PolicyRule) {
    state.rules.add_rule(rule);
}

#[tauri::command]
pub fn rules_remove(state: State<'_, Arc<AppState>>, id: String) -> bool {
    state.rules.remove_rule(&id)
}

#[tauri::command]
pub async fn audit_recent(
    state: State<'_, Arc<AppState>>,
    limit: usize,
) -> Result<Vec<block_engine::AuditRecord>> {
    let store = state.store.clone();
    blocking(move || {
        store
            .recent_audit(limit.min(1000))
            .map_err(CommandError::from)
    })
    .await
}

// ============================================================ agents

/// What the user configured, read from disk and nothing else.
///
/// Deliberately separate from [`AgentsDiscovery`]. These two answer different
/// questions — "what did I set up?" and "what is on this machine?" — and only the
/// second one has to leave the process to find out. Serving them together meant a
/// profile the user had written by hand could not be shown until every agent binary
/// on the machine had been probed, and could not be shown *at all* if one of those
/// probes failed: the whole command returned an error, the UI had no profiles, and
/// it said "No agent profile configured" to a user with five of them.
#[derive(Debug, Serialize)]
pub struct AgentsOverview {
    pub profiles: Vec<AgentProfile>,
    pub default_profile: Option<String>,
    /// What each runtime accepts at launch, keyed by runtime id.
    ///
    /// Carried here rather than with discovery because the composer draws these
    /// controls before anything has been probed, and a control that only appears
    /// once a subprocess finishes is one the user will not find. It is also free:
    /// every adapter declares this statically.
    pub launch_options: std::collections::BTreeMap<String, agent_runtime::LaunchOptions>,
    /// Where the files the UI mentions actually are.
    ///
    /// Resolved rather than written into the interface, because the location differs by
    /// platform: an interface that names `~/.config/tervin` on macOS is telling the
    /// user to look somewhere that does not exist.
    pub profiles_path: String,
    pub mcp_path: String,
}

/// What Tervin found on the machine. Every field here costs a subprocess.
#[derive(Debug, Serialize)]
pub struct AgentsDiscovery {
    pub discovered: Vec<agent_runtime::Discovery>,
    /// Profiles Tervin found but has not adopted.
    pub import_candidates: Vec<ImportCandidate>,
}

/// The user's own configuration. Cheap, local, and cannot fail on a missing binary.
#[tauri::command]
pub async fn agents_overview(state: State<'_, Arc<AppState>>) -> Result<AgentsOverview> {
    let profiles = state.profiles.read().clone();
    // Static declarations, so this stays a lock and a map with nothing spawned.
    let launch_options = state
        .agents
        .read()
        .snapshot()
        .into_iter()
        .map(|a| (a.runtime_id().to_string(), a.launch_options()))
        .collect();

    Ok(AgentsOverview {
        default_profile: profiles.default_profile,
        profiles: profiles.profiles,
        launch_options,
        profiles_path: tervin_core::paths::abbreviate(&ProfileConfig::path()),
        mcp_path: tervin_core::paths::abbreviate(&agent_runtime::McpConfig::path()),
    })
}

/// What is installed. Slow and failure-prone by nature, which is why it stands alone.
#[tauri::command]
pub async fn agents_discovery(state: State<'_, Arc<AppState>>) -> Result<AgentsDiscovery> {
    // Snapshot under the lock, then release it: discovery spawns processes and
    // must not hold the registry lock while it awaits them.
    let adapters = state.agents.read().snapshot();
    let mut discovered = Vec::new();
    for adapter in adapters {
        discovered.push(adapter.discover().await);
    }
    for agent in agent_runtime::GENERIC_AGENTS {
        discovered.push(agent_runtime::registry::discover_generic(agent).await);
    }

    let existing: Vec<String> = state
        .profiles
        .read()
        .profiles
        .iter()
        .map(|p| p.id.clone())
        .collect();

    let import_candidates = blocking(move || {
        Ok(agent_runtime::profile::import_candidates()
            .into_iter()
            .filter(|c| !existing.contains(&c.profile.id))
            .collect::<Vec<_>>())
    })
    .await?;

    Ok(AgentsDiscovery {
        discovered,
        import_candidates,
    })
}

/// What other tools have already written into this project.
#[derive(Debug, Serialize)]
pub struct ProjectInstructions {
    pub discovered: agent_runtime::instructions::Discovered,
    /// MCP servers found in another tool's configuration that Tervin could adopt.
    ///
    /// Offered, never applied: Tervin supplies MCP servers to ACP agents, so copying
    /// one here genuinely adds tools to an agent, which is the user's call.
    pub adoptable: Vec<agent_runtime::McpAdoption>,
    /// The project this was read from, so the panel can never be ambiguous about
    /// which directory it is describing.
    pub project_root: String,
}

/// Report instruction files and MCP configuration already present in the project.
///
/// Read-only, and reads names rather than contents. Which of these a given runtime
/// will actually obey is decided in [`agent_runtime::instructions::readership`], and
/// the UI asks per runtime rather than presenting one list as universal, because the
/// same `CLAUDE.md` is in force for Claude Code and ignored by Codex.
#[tauri::command]
pub async fn project_instructions(state: State<'_, Arc<AppState>>) -> Result<ProjectInstructions> {
    let root = state.project_root();
    // Tervin's own configured servers, so an offer to adopt can say whether it would
    // overwrite one that is already there.
    let existing: Vec<String> = agent_runtime::McpConfig::load()
        .0
        .enabled()
        .map(|(name, _)| name.clone())
        .collect();

    blocking(move || {
        // A filesystem walk, so off the UI thread. `home_dir` is resolved here rather
        // than inside discovery so the walk itself stays testable against temporary
        // directories.
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
        let discovered = agent_runtime::instructions::discover(&root, &home);
        let adoptable = agent_runtime::adoption_candidates(&discovered.mcp, &existing);
        Ok(ProjectInstructions {
            discovered,
            adoptable,
            project_root: tervin_core::paths::abbreviate(&root),
        })
    })
    .await
}

/// Register a user-configured agent that speaks the Agent Client Protocol.
///
/// This is the payoff of integrating with a protocol rather than with vendors: an
/// agent Tervin has never heard of becomes a full structured integration — plans,
/// tool events, and a real permission gate — from a command line typed in Settings.
///
/// The profile is saved too, so the agent is selectable immediately rather than
/// registered but invisible.
#[tauri::command]
pub async fn agents_add_acp(
    state: State<'_, Arc<AppState>>,
    display_name: String,
    binary: String,
    args: Vec<String>,
) -> Result<agent_runtime::Discovery> {
    let display_name = display_name.trim().to_string();
    let binary = binary.trim().to_string();
    if display_name.is_empty() || binary.is_empty() {
        return Err(CommandError::new(
            "invalid_agent",
            "An ACP agent needs a name and a command.",
        ));
    }

    // Suffixed so `tier_for` treats it as structured, and so it cannot collide with
    // a generic entry for the same tool.
    let runtime_id = format!("{}-acp", slug(&display_name));
    let spec = agent_runtime::AcpAgentSpec {
        runtime_id: runtime_id.clone(),
        display_name: display_name.clone(),
        binary: binary.clone(),
        args: args.clone(),
        note: "A user-configured agent speaking the Agent Client Protocol. Tervin Rules \
               gate every action it asks about."
            .to_string(),
        install_hint: String::new(),
    };

    {
        let arbiter = state.arbiter();
        state.agents.write().add_acp_agent(spec, arbiter);
    }

    let mut config = state.profiles.read().clone();
    let profile = AgentProfile {
        id: runtime_id.clone(),
        name: display_name,
        runtime_id: runtime_id.clone(),
        binary,
        // The ACP flags live on the profile here because Tervin has no built-in spec
        // for this agent — the user's command line is the whole definition.
        args,
        env: Default::default(),
        secrets_from_env: Vec::new(),
        model: None,
        permission_mode: None,
        badge: None,
        sensitive: false,
    };
    config.profiles.retain(|p| p.id != profile.id);
    config.profiles.push(profile);
    config
        .save()
        .map_err(|e| CommandError::new("save_profiles", e))?;
    *state.profiles.write() = config;

    let discovery = state
        .agents
        .read()
        .get(&runtime_id)
        .ok_or_else(|| CommandError::new("no_adapter", "The agent was not registered."))?;
    Ok(discovery.discover().await)
}

/// Register a user-configured model endpoint.
///
/// Deliberately does not create an agent profile: a model endpoint is selected as a
/// runtime, and giving it a profile alongside the agents would suggest it can be used
/// interchangeably with them.
#[tauri::command]
pub async fn agents_add_local_model(
    state: State<'_, Arc<AppState>>,
    display_name: String,
    base_url: String,
    api_key: Option<String>,
) -> Result<agent_runtime::Discovery> {
    let display_name = display_name.trim().to_string();
    let base_url = base_url.trim().to_string();
    if display_name.is_empty() || base_url.is_empty() {
        return Err(CommandError::new(
            "invalid_endpoint",
            "A model endpoint needs a name and an address.",
        ));
    }

    let runtime_id = format!("{}-model", slug(&display_name));
    state
        .agents
        .write()
        .add_local_model(runtime_id.clone(), display_name, base_url, api_key);

    let discovery = state
        .agents
        .read()
        .get(&runtime_id)
        .ok_or_else(|| CommandError::new("no_adapter", "The endpoint was not registered."))?;
    Ok(discovery.discover().await)
}

/// A stable, filesystem- and config-safe id from a display name.
fn slug(name: &str) -> String {
    let mut out = String::new();
    let mut last_dash = true;
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash {
            out.push('-');
            last_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "agent".to_string()
    } else {
        trimmed
    }
}

#[tauri::command]
pub fn agents_save_profiles(
    state: State<'_, Arc<AppState>>,
    profiles: Vec<AgentProfile>,
    default_profile: Option<String>,
) -> Result<String> {
    let config = ProfileConfig {
        default_profile,
        profiles,
    };
    let path = config
        .save()
        .map_err(|e| CommandError::new("save_profiles", e))?;
    *state.profiles.write() = config;
    Ok(path.display().to_string())
}

// ============================================================ thread worktrees

/// Where a Thread's edits go, and — when they go where everything else does — why.
///
/// A Thread gets a git worktree of its own by default, which is what lets two agents
/// edit one repository without landing in each other's working tree. Not every
/// project can have one, and each case where it cannot is a value here rather than a
/// silent fallback: "the agent is editing a checkout of its own" and "the agent is
/// editing the files you are looking at" are different situations, and the interface
/// has to be able to say which one is happening.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ThreadPlacement {
    /// The Thread has a checkout to itself.
    Isolated { worktree: ThreadWorktree },
    /// The Thread edits the directory it was given, alongside everything else there.
    Shared { path: PathBuf, reason: String },
}

impl ThreadPlacement {
    /// The directory the agent is actually launched in.
    pub fn cwd(&self) -> &Path {
        match self {
            Self::Isolated { worktree } => &worktree.cwd,
            Self::Shared { path, .. } => path,
        }
    }

    pub fn worktree(&self) -> Option<&ThreadWorktree> {
        match self {
            Self::Isolated { worktree } => Some(worktree),
            Self::Shared { .. } => None,
        }
    }
}

/// How much of a Thread id goes into its branch name.
///
/// A `ThreadId` is `thr_` and thirty-two hex characters; a `git branch` listing of
/// those is a wall of noise, and the branch name is the part of this a person reads.
/// Eight hex characters is 2^32 values against the handful of Threads one repository
/// holds at a time, and the worktree directory still carries the whole id, so the
/// mapping back to a Thread is exact rather than a prefix search.
///
/// A collision is not silent. `git worktree add -b` refuses a branch that exists, and
/// the Thread is then placed with git's own refusal as the stated reason.
const BRANCH_ID_CHARS: usize = 8;

/// The label [`git_service::thread_branch_name`] turns into this Thread's branch.
fn branch_label(thread_id: &ThreadId) -> String {
    let id = thread_id.as_str();
    // `ThreadId::new` builds `thr_<uuid>`; an id adopted from a runtime may have no
    // separator at all, and then the whole of it is the label.
    let stem = id.rsplit('_').next().unwrap_or(id);
    stem.chars().take(BRANCH_ID_CHARS).collect()
}

/// Give a Thread a worktree of its own, or say why it has none.
///
/// **Blocking**: up to three git subprocesses and a checkout. Callers on the async
/// runtime move it to the blocking pool.
///
/// `worktrees_root` is a parameter rather than [`tervin_core::paths::worktrees_dir`]
/// so a test can drive the real thing without writing into the user's data
/// directory.
///
/// Two fallbacks, each stated rather than assumed:
///
/// - **Not a git repository.** There is no worktree to make, so the Thread edits the
///   directory it was given.
/// - **A repository with no commits.** `git worktree add -b` does *not* fail there:
///   git infers `--orphan` and hands back an empty directory containing none of the
///   project. An agent started in it would find nothing to work on, which is worse
///   than sharing, so the Thread edits the directory it was given.
pub fn place_thread(
    git: &git_service::GitService,
    thread_id: &ThreadId,
    cwd: &Path,
    worktrees_root: &Path,
    share: bool,
) -> ThreadPlacement {
    let shared = |reason: String| ThreadPlacement::Shared {
        path: cwd.to_path_buf(),
        reason,
    };

    if share {
        return shared(
            "This Thread was started with the project's working tree shared, so its \
             edits land in the files you are looking at."
                .to_string(),
        );
    }

    let Some(repo) = git.repo_root(cwd) else {
        return shared(format!(
            "{} is not inside a git repository, so there is no worktree to cut. This \
             Thread edits the directory directly.",
            cwd.display()
        ));
    };

    match git.worktrees(&repo) {
        Ok(existing) => {
            if existing.iter().any(|w| w.is_current && w.unborn) {
                return shared(format!(
                    "{} has no commits yet, and a worktree cut from it would be an empty \
                     directory rather than a copy of the project. This Thread edits the \
                     directory directly; commit once and the next Thread gets its own.",
                    repo.display()
                ));
            }
        }
        Err(e) => {
            // Not "no worktree exists" — "nothing here knows". Creating one on the
            // strength of an unanswered question is how an orphan checkout gets handed
            // to an agent as if it were the project.
            return shared(format!(
                "git could not describe the worktrees of {} ({e}), so this Thread edits \
                 the directory directly.",
                repo.display()
            ));
        }
    }

    // The whole id, so the directory names the Thread exactly; the branch gets the
    // short form because that is the one people read.
    let path = worktrees_root.join(thread_id.as_str());
    if let Err(e) = std::fs::create_dir_all(worktrees_root) {
        return shared(format!(
            "Tervin could not create {} ({e}), so this Thread edits the directory \
             directly.",
            worktrees_root.display()
        ));
    }

    let branch = git_service::thread_branch_name(&branch_label(thread_id));
    let created = match git.add_worktree(&repo, &path, &branch) {
        Ok(created) => created,
        Err(e) => {
            return shared(format!(
                "Tervin could not create a worktree for this Thread ({e}), so it edits {} \
                 directly.",
                cwd.display()
            ))
        }
    };

    // git's resolved path, not the one asked for. Everything downstream — the
    // confinement widening, the attachment rewrite, the removal at the end — compares
    // against this, and on macOS the two differ by `/private`.
    let root = PathBuf::from(&created.path);

    // A project opened at `repo/crates` gets `<worktree>/crates`. Without this the
    // agent is silently moved to the top of a repository it was not pointed at.
    let inner = match relative_within(cwd, &repo) {
        // The empty case is excluded rather than left to `join`, which appends a
        // separator for it: `cwd` is written into `LaunchConfig` and onto the
        // persisted Thread, and a trailing slash there is a second spelling of the
        // same directory for everything downstream to compare against.
        Some(relative) if !relative.as_os_str().is_empty() => root.join(relative),
        _ => root.clone(),
    };
    if !inner.is_dir() {
        // The directory exists in the main tree and not at HEAD — it is untracked, or
        // it only ever existed as a build output. Rather than start the agent
        // somewhere it did not ask for, undo the checkout and say so.
        //
        // `false` here too, although nothing has touched this worktree since git made
        // it a moment ago and it is clean by construction. If a checkout filter has
        // left it dirty anyway, git refuses and the directory is left for
        // [`thread_worktrees`] to report — Tervin passing `--force` on a path it
        // chose, in a branch nobody is watching, is exactly the habit this slice's
        // cleanup policy exists to not have.
        let _ = git.remove_worktree(&repo, &root, false);
        let _ = git.delete_branch(&repo, &branch);

        return shared(format!(
            "{} is not in the last commit, so a worktree cut from {} does not contain it. \
             This Thread edits the directory directly.",
            cwd.display(),
            repo.display()
        ));
    }

    ThreadPlacement::Isolated {
        worktree: ThreadWorktree {
            path: root,
            cwd: inner,
            repo,
            // git's own name for the branch it made, falling back to the requested one
            // only if `worktree list` reported none.
            branch: created.branch.unwrap_or(branch),
        },
    }
}

/// `path`'s position inside `root`, canonicalising both before comparing.
///
/// `None` when it is not inside, which includes the case where either has gone away
/// between one git call and the next.
fn relative_within(path: &Path, root: &Path) -> Option<PathBuf> {
    let path = path.canonicalize().ok()?;
    let root = root.canonicalize().ok()?;
    path.strip_prefix(&root).ok().map(Path::to_path_buf)
}

/// What became of a Thread's worktree when the Thread stopped.
///
/// The cleanup policy in one type. Tervin never passes `--force` on its own, so git's
/// refusal to remove a worktree with work in it is the whole of what stands between a
/// Thread ending and an agent's uncommitted changes being deleted. Discarding them is
/// a user action, taken deliberately, on a worktree that has been named.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WorktreeOutcome {
    /// The Thread had no worktree of its own; nothing was removed.
    None,
    /// It was clean, so the checkout and its branch are both gone.
    Removed { path: String, branch: String },
    /// The checkout is gone and the branch is not: it carries commits that are on no
    /// other branch, and `git branch -d` will not throw those away.
    BranchKept {
        path: String,
        branch: String,
        reason: String,
    },
    /// Kept whole, because removing it would have destroyed uncommitted work.
    Kept {
        path: String,
        branch: String,
        /// Files git reports as changed there.
        ///
        /// `None` when git could not be asked a second time. The refusal in `reason`
        /// has already established that there is something in the worktree; a `0`
        /// here would say the opposite.
        uncommitted: Option<usize>,
        /// git's own words for why it refused.
        reason: String,
    },
}

/// Remove a Thread's worktree if git will let go of it, and say what happened.
///
/// **Blocking**: two or three git subprocesses.
pub fn retire_worktree(
    git: &git_service::GitService,
    worktree: &ThreadWorktree,
) -> WorktreeOutcome {
    let path = worktree.path.display().to_string();
    let branch = worktree.branch.clone();

    // `false`, always. See [`git_service::GitService::remove_worktree`]: without it
    // git refuses a worktree that "contains modified or untracked files", and that
    // refusal is the policy rather than an obstacle to it.
    if let Err(e) = git.remove_worktree(&worktree.repo, &worktree.path, false) {
        // Counted *after* the refusal, never before. What keeps a worktree is git's
        // answer; this is only the sentence that describes it, and a count taken first
        // would be a second opinion competing with the one that decided.
        let uncommitted = git.status(&worktree.path).map(|s| s.files.len()).ok();
        return WorktreeOutcome::Kept {
            path,
            branch,
            uncommitted,
            reason: e.to_string(),
        };
    }

    if let Err(e) = git.delete_branch(&worktree.repo, &worktree.branch) {
        return WorktreeOutcome::BranchKept {
            path,
            branch,
            reason: e.to_string(),
        };
    }
    WorktreeOutcome::Removed { path, branch }
}

/// A worktree Tervin made for a Thread and has not removed.
#[derive(Debug, Clone, Serialize)]
pub struct KeptWorktree {
    pub path: String,
    pub branch: String,
    /// True while a Thread is still registered against it.
    pub in_use: bool,
    /// Files git reports as changed there. `None` when git could not be asked.
    pub uncommitted: Option<usize>,
}

/// Every Thread worktree the open project still has on disk.
///
/// Read from git rather than from [`AppState::worktrees`], and that is the point: a
/// worktree kept because it held uncommitted work outlives the Tervin that made it,
/// and a list assembled from running Threads would show none of them after a restart.
/// Accumulation is the cost of never forcing a removal, so it is made visible rather
/// than left to be discovered.
///
/// Only branches under [`git_service::THREAD_BRANCH_PREFIX`] are reported. A worktree
/// the user made themselves is theirs and is not Tervin's to list as leftovers.
#[tauri::command]
pub async fn thread_worktrees(state: State<'_, Arc<AppState>>) -> Result<Vec<KeptWorktree>> {
    let git = state.git.clone();
    let root = state.project_root();
    let registered = state.worktree_roots();
    blocking(move || kept_worktrees(&git, &root, &registered)).await
}

/// All of [`thread_worktrees`] but the state lookup, so a test drives what the command
/// runs rather than a second copy of it.
pub fn kept_worktrees(
    git: &git_service::GitService,
    project_root: &Path,
    registered: &[PathBuf],
) -> Result<Vec<KeptWorktree>> {
    let Some(repo) = git.repo_root(project_root) else {
        return Ok(Vec::new());
    };
    Ok(git
        .worktrees(&repo)
        .map_err(CommandError::from)?
        .into_iter()
        .filter(|w| {
            w.branch
                .as_deref()
                .is_some_and(|b| b.starts_with(git_service::THREAD_BRANCH_PREFIX))
        })
        .map(|w| {
            let path = PathBuf::from(&w.path);
            KeptWorktree {
                in_use: registered.iter().any(|r| r == &path),
                uncommitted: git.status(&path).map(|s| s.files.len()).ok(),
                branch: w.branch.unwrap_or_default(),
                path: w.path,
            }
        })
        .collect())
}

/// Point attached file paths at the Thread's own checkout.
///
/// An `Attachment::File` becomes the line "Relevant file: <path>" and the agent opens
/// it itself — Tervin does not read it, which is what keeps "never send anything the
/// user did not attach" true. That makes the path the agent's problem, and an agent
/// rooted in a worktree is confined to that worktree: a path under the main tree is
/// refused there, and the user sees an agent that appears to have been given nothing.
///
/// So a path is rewritten only when the same position inside the worktree actually
/// exists. One that does not — a file that was never committed, a path outside the
/// project altogether — is left exactly as it was and named in the returned notices.
/// Pointing an agent at a file that is not there would be worse than pointing it at
/// one it may not open, and doing either without saying so would be worse than both.
///
/// Only `File` is touched. A `Diff` carries its patch inline and a `Block` its output,
/// so their paths are labels on text that has already been sent, not instructions to
/// go and read something.
pub fn rebase_attachments(
    attachments: Vec<Attachment>,
    worktree: Option<&ThreadWorktree>,
) -> (Vec<Attachment>, Vec<String>) {
    let Some(worktree) = worktree else {
        return (attachments, Vec::new());
    };

    let mut notices = Vec::new();
    let rebased = attachments
        .into_iter()
        .map(|attachment| match attachment {
            Attachment::File { path } => match rebase_path(&path, &worktree.repo, &worktree.path) {
                Some(moved) => Attachment::File { path: moved },
                None => {
                    notices.push(format!(
                        "{path} is not in this Thread's worktree ({}), so it was attached \
                         as it is. The agent may not be allowed to open it.",
                        worktree.path.display()
                    ));
                    Attachment::File { path }
                }
            },
            other => other,
        })
        .collect();
    (rebased, notices)
}

/// The same relative path under `to`, if it is under `from` and exists over there.
fn rebase_path(path: &str, from: &Path, to: &Path) -> Option<String> {
    let requested = PathBuf::from(shellexpand_tilde(path));
    // Relative to the tree it was attached from, which is the only reading under which
    // a relative attachment means anything at all.
    let absolute = if requested.is_absolute() {
        requested
    } else {
        from.join(requested)
    };
    let relative = relative_within(&absolute, from)?;
    let moved = to.join(relative);
    moved.exists().then(|| moved.display().to_string())
}

// ============================================================ threads

#[derive(Debug, Deserialize)]
pub struct ThreadStartRequest {
    pub profile_id: Option<String>,
    pub cwd: Option<String>,
    pub prompt: String,
    #[serde(default)]
    pub attachments: Vec<Attachment>,
    pub model: Option<String>,
    /// Reasoning effort, where the runtime offers it.
    pub effort: Option<String>,
    pub permission_mode: Option<String>,
    pub task_title: Option<String>,
    /// Resume a previous session by its runtime-issued id.
    pub resume_id: Option<String>,
    /// Run in the project's own working tree instead of a worktree of this Thread's.
    ///
    /// Off by default, which is the decision: isolation is what makes two agents in
    /// one repository safe, so it is what happens when nobody chooses. Sharing is
    /// per Thread and opt-in — there is one legitimate reason for it (work in
    /// progress that is not committed and therefore is not in any worktree) and it
    /// costs the guarantee, so it is asked for rather than inherited.
    #[serde(default)]
    pub share_worktree: bool,
}

#[derive(Debug, Serialize)]
pub struct ThreadStartResponse {
    pub thread_id: String,
    pub profile_id: String,
    pub runtime_id: String,
    pub capabilities: tervin_core::Capabilities,
    pub permissions: agent_runtime::PermissionState,
    /// Where this Thread's edits go — its own checkout, or the directory itself
    /// together with the reason it has none.
    pub placement: ThreadPlacement,
    /// Attached files that are not in the Thread's worktree, named rather than
    /// silently rewritten to somewhere they are not or silently left to be refused.
    pub attachment_notices: Vec<String>,
}

/// Start an agent Thread.
#[tauri::command]
pub async fn thread_start(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    request: ThreadStartRequest,
) -> Result<ThreadStartResponse> {
    let profile = state
        .profile(request.profile_id.as_deref())
        .ok_or_else(|| CommandError::new("no_profile", "No agent profile is configured."))?;

    // A profile names the secrets it needs and never holds their values. Absent
    // means the agent would start and fail its own authentication, with an error
    // that says nothing about which profile or which variable — so the refusal
    // happens here, where both are still known.
    let missing = profile.missing_secrets();
    if !missing.is_empty() {
        let (subject, object) = if missing.len() == 1 {
            ("it is", "it")
        } else {
            ("they are", "them")
        };
        return Err(CommandError::new(
            "missing_secret",
            format!(
                "Profile `{}` reads {} from the environment, and {subject} not set where \
                 Tervin is running. Tervin does not store secret values. Export {object} in \
                 the shell Tervin is launched from, or put a value in the profile's `env` in \
                 {}, which does store it in that file.",
                profile.name,
                missing.join(", "),
                tervin_core::paths::abbreviate(&ProfileConfig::path()),
            ),
        ));
    }

    let runtime = state
        .agents
        .read()
        .get(&profile.runtime_id)
        .ok_or_else(|| {
            CommandError::new(
                "no_adapter",
                format!(
                    "`{}` has no structured adapter. Run it as a managed pane instead.",
                    profile.runtime_id
                ),
            )
        })?;

    let thread_id = ThreadId::new();
    let requested_cwd = request
        .cwd
        .unwrap_or_else(|| state.project_root().display().to_string());

    // A checkout and up to three git subprocesses, so it does not run on the async
    // runtime. It happens before `LaunchConfig` is built because `cwd` is the thing
    // it decides, and the ACP adapter confines the agent to `config.cwd` — the
    // worktree is the isolation boundary, not a directory the agent starts in.
    let placement = {
        let git = state.git.clone();
        let id = thread_id.clone();
        let dir = PathBuf::from(&requested_cwd);
        let share = request.share_worktree;
        blocking(move || {
            Ok(place_thread(
                &git,
                &id,
                &dir,
                &tervin_core::paths::worktrees_dir(),
                share,
            ))
        })
        .await?
    };
    let cwd = placement.cwd().display().to_string();
    let (attachments, attachment_notices) =
        rebase_attachments(request.attachments, placement.worktree());

    let mut config = LaunchConfig::new(thread_id.clone(), cwd.clone());
    config.prompt = Some(request.prompt.clone());
    config.attachments = attachments;
    // An empty selection means "whatever the profile or the CLI already chooses",
    // which is not the same as passing an empty flag value.
    config.model = request
        .model
        .filter(|m| !m.trim().is_empty())
        .or_else(|| profile.model.clone());
    config.effort = request.effort.filter(|e| !e.trim().is_empty());
    config.permission_mode = request
        .permission_mode
        .or_else(|| profile.permission_mode.clone());
    config.task_title = request.task_title.clone();
    // The profile fully determines identity: ambient account variables are
    // cleared, then the profile's own applied.
    config.env = profile.resolved_env();
    // And which executable runs, so two profiles can drive one adapter against
    // different installs.
    config.binary = Some(profile.binary.clone()).filter(|b| !b.trim().is_empty());
    config.extra_args = profile.args.clone();

    let launched = match match &request.resume_id {
        Some(id) => runtime.resume(id, config).await,
        None => runtime.launch(config).await,
    } {
        Ok(launched) => launched,
        Err(e) => {
            // A worktree for a Thread that never started is an empty checkout nobody
            // will ever look at. It is clean by construction, so this is the one
            // removal that cannot destroy work.
            if let Some(worktree) = placement.worktree() {
                let git = state.git.clone();
                let worktree = worktree.clone();
                let _ = blocking(move || Ok(retire_worktree(&git, &worktree))).await;
            }
            return Err(CommandError::new("launch", e));
        }
    };

    // Registered only once the agent is running, and before the first event can
    // arrive. This is what widens the project confinement, so an entry that stands
    // for no live Thread would be a standing grant to a directory nothing is using.
    if let Some(worktree) = placement.worktree() {
        state
            .worktrees
            .write()
            .insert(thread_id.clone(), worktree.clone());
    }

    // Persist the Thread so it survives a restart.
    let mut thread = tervin_core::thread::Thread::new(
        runtime.identity(),
        cwd.clone(),
        request
            .task_title
            .unwrap_or_else(|| first_line(&request.prompt)),
    );
    thread.id = thread_id.clone();
    thread.state = tervin_core::ThreadState::Starting;
    // Recorded on the Thread itself, so a restart can still say where a kept
    // worktree came from. Both fields already existed and were never filled.
    thread.worktree = placement.worktree().map(|w| w.path.display().to_string());
    thread.git_branch = placement.worktree().map(|w| w.branch.clone());
    let _ = state.store.upsert_thread(&thread);

    let capabilities = launched.session.capabilities();
    let permissions = launched.session.permissions();

    // The bodies behind each event's raw pointer. Taken before the session is
    // handed to the registry, because it can only be taken once.
    let mut raw_rx = launched.session.take_raw_stream();

    // Drain the event stream into the store and on to the UI.
    {
        let store = state.store.clone();
        // The whole state, not just the store: the Block bridge holds the command
        // currently open for this Thread. `State<'_, _>` cannot cross into the task, so
        // the inner `Arc` is cloned out first.
        let app_state = state.inner().clone();
        let app = app.clone();
        let thread_id = thread_id.clone();
        let mut events = launched.events;
        tokio::spawn(async move {
            // Pointer to body, for events not yet seen. The runtime sends a payload
            // before the event that references it, so this is normally empty or
            // holds one entry; it is drained on the way past rather than by its own
            // task, which would race the event it belongs to.
            let mut bodies: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();

            while let Some(event) = events.recv().await {
                if let Some(rx) = raw_rx.as_mut() {
                    while let Ok((pointer, body)) = rx.try_recv() {
                        bodies.insert(pointer, body);
                    }
                }
                let _ = app.emit("thread://event", &event);

                // A command an agent ran is the same kind of thing as one you ran, so it
                // becomes a Block — searchable and bookmarkable with the rest of your
                // history rather than only a row on this timeline.
                let update = app_state.agent_blocks.observe(&thread_id, &event);
                if update.started.is_some() || update.finished.is_some() {
                    crate::agent_blocks::apply(&store, &app, update);
                }

                if let tervin_core::EventPayload::ThreadState { state } = &event.payload {
                    let _ = app.emit(
                        "thread://state",
                        serde_json::json!({
                            "threadId": thread_id.as_str(),
                            "state": state,
                            "label": state.label(),
                        }),
                    );
                }
                // Save what the runtime actually said alongside the event. Without
                // this the pointer on the event names nothing, and the first
                // question asked of a surprising event — what did the runtime
                // really send? — cannot be answered after the fact.
                let body = event
                    .raw
                    .as_ref()
                    .and_then(|raw| bodies.remove(&raw.pointer));

                // Anything still held belongs to an event that never arrived. Rare,
                // but this map outlives every event in the session, so it is capped
                // rather than left to grow.
                if bodies.len() > 64 {
                    bodies.clear();
                }

                let store = store.clone();
                let event = event.clone();
                // Persisting is blocking; keep it off the event loop.
                let _ = tokio::task::spawn_blocking(move || {
                    store.append_event(&event, body.as_deref())
                })
                .await;
            }
        });
    }

    state.threads.write().insert(
        thread_id.clone(),
        ThreadRuntime {
            // Box to Arc so handles can be taken without holding the lock.
            session: Arc::from(launched.session),
            profile_id: profile.id.clone(),
            runtime_id: profile.runtime_id.clone(),
        },
    );

    Ok(ThreadStartResponse {
        thread_id: thread_id.to_string(),
        profile_id: profile.id,
        runtime_id: profile.runtime_id,
        capabilities,
        permissions,
        placement,
        attachment_notices,
    })
}

/// Continue a Thread, and say what happened to what was attached.
///
/// The rebase is [`thread_start`]'s, for the reason [`rebase_attachments`] gives: an
/// agent rooted in a worktree is confined to it, so `@src/lib.rs` resolved against the
/// project tree is a path the agent is either refused or — worse, because it looks like
/// it worked — allowed to read a stale copy of. Doing it only on the first prompt meant
/// every reply after it attached a file from a tree the agent is not in, silently.
///
/// The notices are returned rather than pushed, so the surface that knows a prompt was
/// just sent is the one that says a file went with it unchanged.
#[tauri::command]
pub async fn thread_send(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    content: String,
    attachments: Vec<Attachment>,
) -> Result<Vec<String>> {
    let session = session_for(&state, &thread_id)?;
    let id = ThreadId::from_external(thread_id);
    let worktree = state.thread_worktree(&id);
    let (attachments, notices) = rebase_attachments(attachments, worktree.as_ref());
    session
        .send_input(content, attachments)
        .await
        .map_err(|e| CommandError::new("send", e))?;
    Ok(notices)
}

#[tauri::command]
pub async fn thread_interrupt(state: State<'_, Arc<AppState>>, thread_id: String) -> Result<()> {
    let session = session_for(&state, &thread_id)?;
    session
        .interrupt()
        .await
        .map_err(|e| CommandError::new("interrupt", e))
}

#[tauri::command]
pub async fn thread_set_permission_mode(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    mode: String,
) -> Result<()> {
    let session = session_for(&state, &thread_id)?;
    session
        .set_permission_mode(&mode)
        .await
        .map_err(|e| CommandError::new("permission_mode", e))
}

/// Take a handle to a live session, releasing the registry lock immediately.
fn session_for(state: &AppState, thread_id: &str) -> Result<Arc<dyn agent_runtime::AgentSession>> {
    let id = ThreadId::from_external(thread_id.to_string());
    state
        .threads
        .read()
        .get(&id)
        .map(|t| t.session.clone())
        .ok_or_else(|| CommandError::new("no_thread", "That Thread is not running."))
}

#[derive(Debug, Serialize)]
pub struct ThreadInfo {
    pub thread_id: String,
    pub profile_id: String,
    pub runtime_id: String,
    pub running: bool,
    /// Whether the next prompt continues this Thread instead of starting one.
    ///
    /// Reported separately from `running` because they disagree on Codex, where a
    /// session is resumable for the whole time no process is alive. The composer keys
    /// on this one; `running` still answers "is there a process to stop".
    pub accepts_input: bool,
    /// Whether a prompt sent right now would be refused because a turn is in flight.
    pub turn_active: bool,
    pub metadata: agent_runtime::SessionMetadata,
    pub permissions: agent_runtime::PermissionState,
    pub capabilities: tervin_core::Capabilities,
    pub diagnostics: Vec<agent_runtime::runtime::RuntimeDiagnostic>,
}

#[tauri::command]
pub fn thread_info(state: State<'_, Arc<AppState>>, thread_id: String) -> Option<ThreadInfo> {
    let id = ThreadId::from_external(thread_id.clone());
    let threads = state.threads.read();
    threads.get(&id).map(|t| ThreadInfo {
        thread_id,
        profile_id: t.profile_id.clone(),
        runtime_id: t.runtime_id.clone(),
        running: t.session.is_running(),
        accepts_input: t.session.accepts_input(),
        turn_active: t.session.turn_active(),
        metadata: t.session.session_metadata(),
        permissions: t.session.permissions(),
        capabilities: t.session.capabilities(),
        diagnostics: t.session.diagnostics(),
    })
}

#[tauri::command]
pub async fn thread_events(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    limit: usize,
) -> Result<Vec<tervin_core::TervinEvent>> {
    let store = state.store.clone();
    let id = ThreadId::from_external(thread_id);
    blocking(move || {
        store
            .thread_events(&id, limit.min(5000))
            .map_err(CommandError::from)
    })
    .await
}

/// Build a portable handoff from a Thread's recorded work.
///
/// Reads the persisted event stream rather than live state, so a handoff can be taken
/// from a Thread that has already finished — which is when it is usually wanted.
#[tauri::command]
pub async fn thread_handoff(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
) -> Result<HandoffResponse> {
    let store = state.store.clone();
    let id = ThreadId::from_external(thread_id);
    blocking(move || {
        // The whole stream: a partial one would produce a briefing that reads as
        // complete.
        let events = store.thread_events(&id, 50_000)?;
        if events.is_empty() {
            return Err(CommandError::new(
                "no_events",
                "This Thread has no recorded work to hand over.",
            ));
        }
        let bundle = agent_runtime::ContextBundle::from_events(&events);
        Ok(HandoffResponse {
            prompt: bundle.to_prompt(),
            summary: bundle.describe(),
            bundle,
        })
    })
    .await
}

#[derive(Debug, Serialize)]
pub struct HandoffResponse {
    /// Ready to send as the first prompt of a new Thread.
    pub prompt: String,
    /// One line for the UI.
    pub summary: String,
    pub bundle: agent_runtime::ContextBundle,
}

/// Search past prompts and agent replies.
///
/// The gap this fills: a shell keeps command history, and no agent keeps a searchable
/// record of what you asked it. Sessions end and the conversation goes with them.
#[tauri::command]
pub async fn prompts_search(
    state: State<'_, Arc<AppState>>,
    query: String,
    limit: usize,
) -> Result<Vec<block_engine::PromptHit>> {
    let store = state.store.clone();
    blocking(move || {
        store
            .search_prompts(&query, limit.clamp(1, 500))
            .map_err(CommandError::from)
    })
    .await
}

#[derive(Debug, Serialize)]
pub struct RetentionInfo {
    /// Days of agent history kept. Zero means nothing is pruned.
    pub days: u32,
    pub default_days: u32,
}

#[tauri::command]
pub fn history_retention(state: State<'_, Arc<AppState>>) -> Result<RetentionInfo> {
    Ok(RetentionInfo {
        days: state.retention_days(),
        default_days: crate::state::DEFAULT_RETENTION_DAYS,
    })
}

/// Change how long agent history is kept, pruning immediately if it shrank.
///
/// Pruning now rather than at the next launch, because a user who just reduced the
/// window expects the data to be gone — not to be told it will go eventually.
#[tauri::command]
pub async fn history_set_retention(state: State<'_, Arc<AppState>>, days: u32) -> Result<usize> {
    // A year is the ceiling: beyond that the setting is indistinguishable from "keep
    // everything", which `0` already says more clearly.
    let days = days.min(365);
    state
        .store
        .kv_set(crate::state::RETENTION_KEY, &days.to_string())
        .map_err(CommandError::from)?;

    if days == 0 {
        return Ok(0);
    }
    let store = state.store.clone();
    blocking(move || store.prune_events(days).map_err(CommandError::from)).await
}

#[tauri::command]
pub async fn threads_list(
    state: State<'_, Arc<AppState>>,
    limit: usize,
) -> Result<Vec<tervin_core::thread::Thread>> {
    let store = state.store.clone();
    blocking(move || {
        store
            .list_threads(limit.min(500))
            .map_err(CommandError::from)
    })
    .await
}

/// Stop a Thread, and decide what to do with the worktree it was working in.
///
/// The end of life for a Thread worktree, stated once here because "decide,
/// implement, and say which" is the whole of what the spec asks for. A clean
/// worktree is removed and its branch deleted; a dirty one is kept, whole, with its
/// path and how much is in it in the returned [`WorktreeOutcome`]. Tervin never
/// passes `--force`: throwing away an agent's uncommitted work is a decision for the
/// person whose repository it is, taken on a worktree that has been named.
///
/// A kept worktree stays in [`AppState::worktrees`] although its Thread is gone. The
/// registry is what lets `git_status` and the file explorer look outside the project,
/// and the reason the checkout was kept — there is work in it — is exactly the reason
/// someone needs to be able to look at it.
#[tauri::command]
pub async fn thread_stop(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
) -> Result<WorktreeOutcome> {
    let id = ThreadId::from_external(thread_id);
    let runtime = state.threads.write().remove(&id);
    if let Some(runtime) = runtime {
        let _ = runtime.session.shutdown().await;
    }
    state.rules.clear_task_grants(&id);

    // After the shutdown, not before: git counts what is on disk, and a process still
    // writing to the worktree would be counted mid-write.
    let Some(worktree) = state.thread_worktree(&id) else {
        return Ok(WorktreeOutcome::None);
    };
    let git = state.git.clone();
    let outcome = blocking(move || Ok(retire_worktree(&git, &worktree))).await?;
    if !matches!(outcome, WorktreeOutcome::Kept { .. }) {
        state.worktrees.write().remove(&id);
    }
    Ok(outcome)
}

// ============================================================ environment

#[derive(Debug, Serialize)]
pub struct ShellEnvironment {
    pub shell: Option<Shell>,
    pub integration: Vec<IntegrationStatus>,
    pub aliases: ShellAliases,
    pub project_root: String,
    pub home: Option<String>,
    pub notices: Vec<String>,
    /// The shell there is no completion driver for, when the user runs one.
    ///
    /// `None` for zsh, bash and fish, and that absence is deliberate: a row saying a
    /// driver exists would be a capability claimed from configuration, and whether the
    /// shell has anything to offer is only known once one has been asked. Only the
    /// shortfall is stated here, which is the direction the honesty rule allows without
    /// evidence.
    pub completion: Option<shell_integration::UndrivableShell>,
}

#[tauri::command]
pub async fn environment(state: State<'_, Arc<AppState>>) -> Result<ShellEnvironment> {
    let dir = tervin_core::paths::shell_dir();
    let project_root = state.project_root().display().to_string();
    let app = state.inner().clone();

    blocking(move || {
        let integration = shell_integration::ALL_SHELLS
            .into_iter()
            .map(|s| shell_integration::status(s, &dir))
            .collect();
        // Resolved inside the blocking pool because it stats the search path for a
        // shell binary, and recorded as it is read — so the notice exists for a user
        // who opens Tervin under nushell and never presses ⌘E. Read before the notices
        // are copied, or the line it just wrote would not be in the list it returns
        // until the next refresh.
        let completion = app.completion_degradation();
        Ok(ShellEnvironment {
            shell: Shell::from_env(),
            integration,
            aliases: crate::aliases_snapshot(),
            project_root,
            home: dirs::home_dir().map(|p| p.display().to_string()),
            notices: app.startup_notices.read().clone(),
            completion,
        })
    })
    .await
}

/// What Tervin could learn about reaching one SSH host.
///
/// On demand only, and per host. A `~/.ssh/config` can name a hundred machines across
/// several networks, so probing them all on open would be a port scan of the user's
/// infrastructure — slow, noisy in someone's logs, and quite possibly a conversation with
/// their security team.
#[tauri::command]
pub async fn ssh_probe(alias: String) -> Result<session_manager::Reachability> {
    blocking(move || {
        let config = session_manager::SshConfig::load();
        let Some(host) = config.get(&alias).cloned() else {
            return Ok(session_manager::Reachability::Skipped {
                reason: format!("{alias} is not in your SSH config"),
            });
        };
        Ok(session_manager::probe(&host))
    })
    .await
}

/// Which SSH keys the agent is holding, and what that means per host.
///
/// One call for the whole list rather than one per host: `ssh-add -l` is a single question
/// and asking it once per host would be the same answer many times over.
#[tauri::command]
pub async fn ssh_key_status() -> Result<Vec<(String, session_manager::KeyStatus)>> {
    blocking(move || {
        let agent = session_manager::agent_state();
        let config = session_manager::SshConfig::load();
        Ok(config
            .hosts
            .iter()
            .map(|host| {
                (
                    host.alias.clone(),
                    session_manager::key_status(host, &agent),
                )
            })
            .collect())
    })
    .await
}

/// Everything Tervin can attach a pane to.
///
/// Blocking: it reads `~/.ssh/config`, probes `/dev`, and shells out to tmux and
/// zellij, so it runs on the blocking pool rather than the async runtime.
#[tauri::command]
pub async fn connections() -> Result<session_manager::Connections> {
    blocking(move || Ok(session_manager::Connections::discover())).await
}

/// Resolve a session into the command that opens it, without running it.
///
/// Separate from `pty_spawn` so the UI can show exactly what will run — an SSH
/// host, a tmux attach, a serial device — before anything starts.
#[tauri::command]
pub async fn connection_launch_spec(
    kind: session_manager::SessionKind,
    cwd: Option<String>,
) -> Result<session_manager::LaunchSpec> {
    blocking(move || {
        let shells = session_manager::discover_shells();
        Ok(session_manager::resolve(&kind, &shells, cwd))
    })
    .await
}

/// The connections the user has named.
///
/// Each comes back with the command it would run *now*, resolved through the same
/// `session-manager` call the previews and the launch use, so a row cannot show one
/// command and open another.
#[tauri::command]
pub async fn connection_profiles(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::connection_profiles::SavedConnections> {
    let store = state.store.clone();
    blocking(move || {
        let shells = session_manager::discover_shells();
        crate::connection_profiles::load(&store, &shells).map_err(CommandError::from)
    })
    .await
}

/// Name a connection, or rename the one with this id.
///
/// Errors carry the reason as a sentence for the user — an unnamed connection, or a
/// directory the session would ignore — rather than a code the UI would have to
/// translate.
#[tauri::command]
pub async fn connection_profile_save(
    state: State<'_, Arc<AppState>>,
    profile: session_manager::ConnectionProfile,
) -> Result<crate::connection_profiles::SavedConnections> {
    let store = state.store.clone();
    blocking(move || {
        let shells = session_manager::discover_shells();
        crate::connection_profiles::save(&store, profile, &shells)
            .map_err(|e| CommandError::new("invalid", e))
    })
    .await
}

/// The terminal profile set, plus the file it is kept in.
///
/// The path is here rather than composed in the UI because the config directory differs
/// by platform — the same reason [`theme_export`] returns the file it wrote. Settings
/// invites the user to edit this file by hand, and an invitation that names the wrong
/// path is worse than none.
#[derive(Debug, Serialize)]
pub struct TerminalProfiles {
    pub path: String,
    pub default_profile: Option<String>,
    pub profiles: Vec<session_manager::TerminalProfile>,
}

/// The terminal profiles in force, as `terminals.toml` says they are.
///
/// Read from memory rather than from disk: the file is re-read by
/// [`crate::config_watch`] when it changes, and reading it here as well would give
/// Settings a second answer that could disagree with the one every launch uses.
#[tauri::command]
pub fn terminal_profiles(state: State<'_, Arc<AppState>>) -> TerminalProfiles {
    let config = state.terminal_profiles.read();
    TerminalProfiles {
        path: session_manager::TerminalProfileConfig::path()
            .display()
            .to_string(),
        default_profile: config.default_profile.clone(),
        profiles: config.profiles.clone(),
    }
}

/// Replace the terminal profile set, writing `terminals.toml`.
///
/// Refused with a sentence for the user rather than a code — a profile with arguments
/// and no program to pass them to, two profiles sharing an id, a default naming a
/// profile that is not there. Each of those would otherwise be stored and then
/// silently do nothing.
#[tauri::command]
pub fn terminal_profiles_save(
    state: State<'_, Arc<AppState>>,
    profiles: Vec<session_manager::TerminalProfile>,
    default_profile: Option<String>,
) -> Result<String> {
    let config = session_manager::TerminalProfileConfig {
        default_profile,
        profiles,
    };
    if let Some(problem) = config.problem() {
        return Err(CommandError::new("invalid", problem));
    }
    let path = config
        .save()
        .map_err(|e| CommandError::new("save_terminal_profiles", e))?;
    *state.terminal_profiles.write() = config;
    Ok(path.display().to_string())
}

/// Resolve a terminal profile into the command that opens it, without running it.
///
/// Separate from `pty_spawn` for the reason [`connection_launch_spec`] is: the palette
/// and Settings show what will run before anything starts. Resolved on every read
/// rather than at save time, so a login shell that moved between `/usr/bin` and
/// Homebrew changes what the row previews instead of silently running the old answer.
#[tauri::command]
pub fn terminal_profile_launch_spec(
    state: State<'_, Arc<AppState>>,
    id: String,
    cwd: Option<String>,
) -> Result<session_manager::TerminalLaunch> {
    let profiles = state.terminal_profiles.read();
    let profile = profiles.get(&id).ok_or_else(|| {
        CommandError::new("unknown_profile", format!("No terminal profile `{id}`"))
    })?;
    // Synchronous, and it touches no filesystem: a profile that names no program leaves
    // the login shell for `pty_spawn` to open, so there is nothing here to discover.
    Ok(profile.to_launch(cwd))
}

#[tauri::command]
pub async fn connection_profile_delete(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<crate::connection_profiles::SavedConnections> {
    let store = state.store.clone();
    blocking(move || {
        let shells = session_manager::discover_shells();
        crate::connection_profiles::delete(&store, &id, &shells).map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn shell_integration_install(shell: Shell) -> Result<shell_integration::InstallOutcome> {
    let dir = tervin_core::paths::shell_dir();
    blocking(move || shell_integration::install(shell, &dir).map_err(CommandError::from)).await
}

#[tauri::command]
pub async fn shell_integration_uninstall(shell: Shell) -> Result<bool> {
    blocking(move || shell_integration::uninstall(shell).map_err(CommandError::from)).await
}

/// What installing the hook on the far side of a live pane would do, and the bytes
/// that would do it.
///
/// Both halves cross, and they are different kinds of text. `install_script` is
/// what runs, and it is what the sheet shows for consent — paths, the fence, the
/// hook, and the sentence saying nothing else on that host is read or changed.
/// `install_text` is what Tervin types into the pane: the same script carried as
/// one encoded line, because the prompt it is handed to belongs to a shell nobody
/// here has identified. `shell_integration::remote::carried` is where that choice
/// is argued, and `the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown`
/// is what stops the two from ever describing different installs.
#[derive(Debug, Serialize)]
pub struct RemoteIntegrationPlan {
    pub shell: Shell,
    /// Where the hook lands, with `$HOME` left for the remote to expand.
    pub script_path: String,
    /// The startup file the loader goes into. For bash this names a choice
    /// between three files rather than one path, in those words.
    pub rc_path: String,
    /// The install, as `sh` — the text shown before anything is sent.
    pub install_script: String,
    /// The exact reverse, as `sh`.
    pub uninstall_script: String,
    /// The bytes typed into the pane to run the install there, newline included.
    pub install_text: String,
    /// The bytes typed into the pane to take it back off.
    pub uninstall_text: String,
    /// Where this shell's hook already is, on **this** machine.
    ///
    /// Nothing about the remote, and never sent to one. A second shell started
    /// at a pane's own prompt — `zsh`, `exec bash`, `nix-shell` — is running on
    /// this disk, under this process's `TERM_PROGRAM`, so there is nothing to
    /// install: the whole repair is to read the file the pane's first shell
    /// already read.
    pub local_script_path: String,
    /// The line that reads it, or `None` for a shell that takes no line.
    ///
    /// `None` is nushell and nushell alone, for the reason
    /// `nushell_is_never_offered_a_line_it_cannot_guard` gives: `source`
    /// resolves while parsing, so a line naming a file is a startup error rather
    /// than a no-op if the file has moved. A nested nushell is also the one that
    /// keeps forming Blocks without the hook — see
    /// `Shell::hook_reaches_a_nested_shell` — so there is nothing being withheld
    /// here that anybody needs.
    pub local_loader: Option<String>,
    /// What still has to be true before the hook this install writes will load.
    ///
    /// The other half of the install, and the half that used to go unsaid: writing
    /// the file is not the capability. Generated by `remote::RemotePlan` beside the
    /// loader it describes rather than written into the sheet, so the sentence and
    /// the mechanism cannot drift apart.
    pub marker_requirement: String,
}

/// Where a remote install is being offered, as the pane's own event named it.
///
/// Only the two the offer is ever raised for. It decides which startup file the
/// install writes — `docker exec -it api bash` reads `$HOME/.bashrc` and none of the
/// login files an `ssh` bash reads — and which of the two true sentences about the
/// marker is shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RemoteDestination {
    Ssh,
    Container,
}

impl RemoteDestination {
    fn entry(self) -> shell_integration::remote::RemoteEntry {
        use shell_integration::remote::RemoteEntry;
        match self {
            // `ssh host` runs the far side's shell as a login shell.
            Self::Ssh => RemoteEntry::Login,
            // `docker exec -it api bash` runs it interactive and non-login.
            Self::Container => RemoteEntry::Interactive,
        }
    }
}

/// Render the remote install for one shell. Nothing here connects or writes.
///
/// Synchronous and free of I/O: `remote::plan` reads no file and contacts no host,
/// which is the property that lets a sheet render the whole install before the user
/// has agreed to any of it.
///
/// `destination` is what the pane said it was handed to. `None` is the Settings row,
/// which is showing the *uninstall* for an answer already recorded and has no live
/// pane to ask — and there `Login` is the right default because it is what an SSH
/// host, the only destination whose answer outlives its pane, was installed as.
#[tauri::command]
pub fn remote_integration_plan(
    shell: Shell,
    destination: Option<RemoteDestination>,
) -> RemoteIntegrationPlan {
    let entry = destination.map_or(shell_integration::remote::RemoteEntry::Login, |d| d.entry());
    let plan = shell_integration::remote::plan(shell, entry);
    // Where `write_all_scripts` put the hook at startup, which is the same
    // directory injection reads from — so a line built here names a file that is
    // already on disk rather than one this command would have to write.
    let local_script = tervin_core::paths::shell_dir().join(shell.script_name());
    RemoteIntegrationPlan {
        shell,
        script_path: plan.script_path().to_string(),
        rc_path: plan.rc_path().to_string(),
        install_script: plan.install_script(),
        uninstall_script: plan.uninstall_script(),
        install_text: plan.install_command(),
        uninstall_text: plan.uninstall_command(),
        local_script_path: local_script.display().to_string(),
        marker_requirement: plan.marker_requirement(),
        local_loader: match shell.mechanism() {
            shell_integration::InstallMechanism::SourceLine => {
                Some(shell.source_line(&local_script))
            }
            shell_integration::InstallMechanism::VendorAutoload => None,
        },
    }
}

/// Re-read aliases, for the settings pane's refresh action.
#[tauri::command]
pub async fn aliases_reload() -> Result<ShellAliases> {
    blocking(move || Ok(crate::reload_aliases())).await
}

/// Expand a command the way the shell would, for previews and re-runs.
#[tauri::command]
pub fn alias_expand(command: String) -> shell_integration::Expansion {
    crate::aliases_snapshot().expand_command_line(&command)
}

// ========================================================== path completion

/// Complete a path against the project index.
///
/// `relative_to` scopes results to a subdirectory, which is how a pane's own
/// working directory is honoured — completing in `crates/` should not offer `ui/`
/// paths. Reads an in-memory snapshot, so it is safe to call on every keystroke.
#[tauri::command]
pub async fn path_complete(
    state: State<'_, Arc<AppState>>,
    query: String,
    want: file_index::Want,
    relative_to: Option<String>,
    limit: usize,
) -> Result<Vec<file_index::Completion>> {
    let files = state.files.clone();
    blocking(move || Ok(files.complete(&query, want, relative_to.as_deref(), limit.clamp(1, 200))))
        .await
}

/// What the user's own shell offers for a command line.
///
/// `line` is the line as typed — `git commit -` — and `cwd` is the directory it was
/// typed in, which decides the answer as much as the line does: `git checkout `
/// outside a repository offers nothing at all. A missing `cwd` falls back to the open
/// project rather than to Tervin's own process directory, which under `tauri dev` is
/// whichever crate the binary was run from.
///
/// Which shell is asked follows the user's own `$SHELL`: zsh, bash and fish each have
/// a driver, and anything else is refused with `completion_unsupported` and a reason
/// rather than with an empty list. `support` on the answer is the other half of that
/// honesty — bash can be driven perfectly and still have nothing registered, and the
/// note says which, so the UI is never left showing an empty menu with no account of
/// why it is empty.
///
/// A shell there is no driver for is also **stated once outside the menu**, which is
/// 03.6: [`AppState::shell_completions`] records the sentence in `startup_notices`,
/// which refuses a string it already holds, so typing against an undrivable shell all
/// afternoon leaves one line rather than one per keystroke. The same fact is a row in
/// Settings → Shell integration, from [`environment`], for the user who never opens the
/// menu at all.
///
/// Nothing here is guessed: the answer is whatever the user's own shell already knows.
/// It is slow — 180–510 ms under zsh, which needs a pty, an interactive shell and a
/// `compinit` — so it goes through the blocking pool, and the cache behind it is what
/// makes a second identical prefix free.
///
/// **One binary can be executed, and only on the user's say-so.** With
/// [`HELP_PARSING_KEY`] turned on, a line the shell had *nothing* for falls back to
/// running `<command> --help` and reading the flags out of it; the answer then carries
/// `help_program` naming what was run. The setting is read here, on every request,
/// rather than cached in memory: it decides whether Tervin starts processes, so turning
/// it off has to take effect on the next keystroke rather than on the next launch.
#[tauri::command]
pub async fn shell_complete(
    state: State<'_, Arc<AppState>>,
    line: String,
    cwd: Option<String>,
) -> Result<shell_integration::ShellCompletions> {
    let app = state.inner().clone();
    let project = state.project_root();
    blocking(move || {
        // An empty string is a pane that has not learned its directory yet, not a
        // directory; treating it as one spawns a shell in nowhere and reports the
        // failure as if the shell had none to offer.
        let cwd = cwd
            .filter(|c| !c.is_empty())
            .map(PathBuf::from)
            .unwrap_or(project);
        // A row that cannot be read is a row that is not there, and both mean off. The
        // failure mode of guessing the other way is that a database error starts
        // running the user's binaries.
        let stored = app.store.kv_get(HELP_PARSING_KEY).ok().flatten();
        let help = HelpParsing::from_setting(stored.as_deref());
        app.shell_completions(
            // The user's own shell, read here rather than inside the state so the value
            // that decided the answer is the one this request was made under. Everything
            // below takes it as an argument for the same reason.
            &std::env::var("SHELL").unwrap_or_default(),
            &line,
            &cwd,
            help,
            shell_integration::completion::DEFAULT_TIMEOUT,
        )
        .map_err(completion_error)
    })
    .await
}

/// Where the user's answer about `--help` parsing is kept.
///
/// Written by the Settings toggle in `SettingsPanel.tsx`, which spells the key the same
/// way — there is no shared source for it across the two languages, so the pair is held
/// together by `the_help_parsing_setting_is_off_until_it_is_stored` here and by the
/// Settings test on the other side.
///
/// Absent means off, and nothing writes a default row at startup. That keeps "off" and
/// "never asked" the same behaviour while leaving them distinguishable in the database,
/// which is what a later slice would need to offer this once rather than never.
pub const HELP_PARSING_KEY: &str = "completion.help_parsing";

/// A completion failure, with a code the UI can tell the cases apart by.
///
/// The distinction is 03.6's: a shell Tervin cannot drive is a standing fact worth
/// saying once, while a shell that ran out of time is one slow answer and worth saying
/// nothing about. Collapsing them into one message would make Tervin report the user's
/// shell as unsupported on the strength of a busy machine.
///
/// `completion_unsupported` is read in `CompletionMenu.tsx`, which drops the
/// "could not complete this line" phrasing for it — nothing about the line failed, and
/// the next keystroke will read the same — and keeps it for the three codes that
/// describe an attempt. The standing version of that statement is the notice and the
/// Settings row; this is the per-request one.
///
/// None of the four is an empty answer, and that is what this function is really for:
/// a failure that arrived as `Ok(no candidates)` would be drawn as "your shell was
/// asked and offered nothing", which is a claim about the user's completion system
/// rather than about Tervin.
fn completion_error(e: shell_integration::CompletionError) -> CommandError {
    use shell_integration::CompletionError as Failure;
    let code = match e {
        Failure::Unsupported { .. } => "completion_unsupported",
        Failure::TimedOut => "completion_timeout",
        Failure::Io(_) => "completion_failed",
        // Its own code rather than `completion_failed`: the shell ran and answered
        // here, and a surface that later wants to say so — or to count how often the
        // driver loses an answer it was given — cannot recover that from an IO error.
        Failure::Unreadable { .. } => "completion_unreadable",
    };
    CommandError::new(code, e)
}

/// A saved command, with its holes already worked out for the UI.
#[derive(Debug, Serialize)]
pub struct SavedCommandView {
    #[serde(flatten)]
    pub command: block_engine::SavedCommand,
    /// Parsed here rather than in the UI, so one parser decides what a hole is. A second
    /// implementation in TypeScript would eventually disagree with this one, and the
    /// disagreement would show up as a corrupted command.
    pub parameters: Vec<block_engine::Parameter>,
}

#[tauri::command]
pub async fn saved_commands(state: State<'_, Arc<AppState>>) -> Result<Vec<SavedCommandView>> {
    let store = state.store.clone();
    blocking(move || {
        Ok(store
            .saved_commands()
            .map_err(CommandError::from)?
            .into_iter()
            .map(|command| SavedCommandView {
                parameters: block_engine::saved::parameters(&command.template),
                command,
            })
            .collect())
    })
    .await
}

/// One command from history, ranked and with its last outcome.
#[derive(Debug, Serialize)]
pub struct CommandSuggestion {
    pub command: String,
    pub uses: u32,
    pub age_hours: u32,
    /// True when the most recent run failed, which is worth seeing before rerunning it.
    pub failed_last_time: bool,
}

/// Commands you have run, ranked for a query.
///
/// What a shell's own `Ctrl-R` cannot do: it searches one shell's history, on one machine,
/// with no idea whether the command worked. This searches everything Tervin has recorded,
/// across panes and projects, and says whether it succeeded last time.
///
/// Same two signals as the directory picker, combined rather than chosen between: the fuzzy
/// score and frecency.
#[tauri::command]
pub async fn command_history(
    state: State<'_, Arc<AppState>>,
    query: String,
    project: Option<String>,
    limit: usize,
) -> Result<Vec<CommandSuggestion>> {
    let store = state.store.clone();
    blocking(move || {
        let hits = store
            .command_history(project.as_deref(), limit.clamp(1, 200))
            .map_err(|e| CommandError::new("command_history", e))?;

        let query = query.trim().to_string();
        let mut matcher = file_index::fuzzy::Matcher::default();
        let mut scored: Vec<(f64, block_engine::CommandHit)> = Vec::new();
        for hit in hits {
            let score = if query.is_empty() {
                hit.frecency()
            } else {
                match matcher.score(&query, &hit.command) {
                    Some(m) => f64::from(m.score) + hit.frecency(),
                    None => continue,
                }
            };
            scored.push((score, hit));
        }
        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                // A stable tiebreak, so the list does not reshuffle between keystrokes.
                .then_with(|| a.1.command.cmp(&b.1.command))
        });
        scored.truncate(limit.clamp(1, 200));

        Ok(scored
            .into_iter()
            .map(|(_, hit)| CommandSuggestion {
                failed_last_time: hit.failed_last_time(),
                age_hours: hit.age_hours.min(f64::from(u32::MAX)) as u32,
                uses: hit.uses,
                command: hit.command,
            })
            .collect())
    })
    .await
}

/// A directory offered for `cd`, with why it ranked where it did.
#[derive(Debug, Serialize)]
pub struct DirSuggestion {
    pub path: String,
    /// The last component, for a compact list.
    pub name: String,
    pub visits: u32,
    /// Rounded to whole hours; the UI turns it into "3d".
    pub age_hours: u32,
    /// True when the directory is gone. Shown rather than hidden, with the offer to
    /// forget it — silently dropping it would look like the history had lost something.
    pub missing: bool,
}

/// Directories you have actually been in, ranked for a query.
///
/// Two signals, combined rather than chosen between: how well the path matches what was
/// typed, and frecency. Matching alone puts a directory visited once above the one lived
/// in daily; frecency alone ignores the query. The fuzzy score dominates once something
/// is typed, which is what makes an empty box show "where I usually am" and a typed one
/// show "the thing I mean".
#[tauri::command]
pub async fn recent_directories(
    state: State<'_, Arc<AppState>>,
    query: String,
    limit: usize,
) -> Result<Vec<DirSuggestion>> {
    let store = state.store.clone();
    blocking(move || {
        let mut dirs = store
            .recent_directories()
            .map_err(|e| CommandError::new("recent_dirs", e))?;

        let query = query.trim().to_string();
        let mut scored: Vec<(f64, block_engine::RecentDir)> = Vec::new();
        let mut matcher = file_index::fuzzy::Matcher::default();

        for dir in dirs.drain(..) {
            let score = if query.is_empty() {
                dir.frecency()
            } else {
                // Matched against the whole path, not just the last component: people
                // type `app/src` as readily as `src`.
                match matcher.score(&query, &dir.path) {
                    Some(m) => f64::from(m.score) + dir.frecency(),
                    None => continue,
                }
            };
            scored.push((score, dir));
        }

        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                // A stable tiebreak, so the list does not reshuffle between keystrokes.
                .then_with(|| a.1.path.cmp(&b.1.path))
        });
        scored.truncate(limit.clamp(1, 200));

        Ok(scored
            .into_iter()
            .map(|(_, dir)| DirSuggestion {
                name: std::path::Path::new(&dir.path)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&dir.path)
                    .to_string(),
                // Checked at query time rather than on record: a directory is deleted
                // long after it was visited, and a stale flag is worse than none.
                missing: !std::path::Path::new(&dir.path).is_dir(),
                age_hours: dir.age_hours.min(f64::from(u32::MAX)) as u32,
                visits: dir.visits,
                path: dir.path,
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn saved_command_upsert(
    state: State<'_, Arc<AppState>>,
    name: String,
    template: String,
    description: Option<String>,
) -> Result<()> {
    let store = state.store.clone();
    blocking(move || {
        store
            .upsert_saved_command(&block_engine::SavedCommand {
                // Only used for a brand-new command; a save under an existing name keeps
                // the id the row already has.
                id: format!("sc_{}", uuid::Uuid::new_v4().simple()),
                name,
                template,
                description: description.filter(|d| !d.trim().is_empty()),
                uses: 0,
            })
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn saved_command_delete(state: State<'_, Arc<AppState>>, id: String) -> Result<()> {
    let store = state.store.clone();
    blocking(move || store.delete_saved_command(&id).map_err(CommandError::from)).await
}

/// Fill a saved command's holes and note that it was used.
///
/// Rendered in Rust rather than in the UI for the same reason the parameters are: one
/// implementation of what a hole is.
#[tauri::command]
pub async fn saved_command_render(
    state: State<'_, Arc<AppState>>,
    id: String,
    template: String,
    values: Vec<(String, String)>,
) -> Result<String> {
    let store = state.store.clone();
    blocking(move || {
        // Recorded even if the user never sends the line: they reached for it, which is
        // what the ranking is trying to measure.
        let _ = store.record_saved_command_use(&id);
        Ok(block_engine::saved::render(&template, &values))
    })
    .await
}

/// Forget a directory, for one that no longer exists.
#[tauri::command]
pub async fn forget_directory(state: State<'_, Arc<AppState>>, path: String) -> Result<()> {
    let store = state.store.clone();
    blocking(move || store.forget_directory(&path).map_err(CommandError::from)).await
}

/// One entry in a directory listing.
#[derive(Debug, Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    /// True for a dot-file. Reported rather than filtered, so the explorer can offer
    /// to show them without a second round trip.
    pub hidden: bool,
    /// True when this is a symlink, because following one silently is how a file tree
    /// ends up walking in circles.
    pub symlink: bool,
}

/// List one directory, for the file explorer.
///
/// Deliberately one level at a time. A tree that eagerly reads a whole repository
/// spends seconds on `node_modules` before drawing anything, and the file index — which
/// does walk broadly — is for search, not for browsing.
///
/// The listing is bounded: a directory with a hundred thousand entries in it would
/// otherwise stall the UI thread rendering rows nobody will scroll to.
///
/// It is also confined to the open project, and to the worktrees Tervin cut for
/// running Threads. The explorer only ever asks for a path a previous listing handed
/// it, so the confinement costs it nothing — except for a symlinked directory that
/// leaves the project, which the tree used to follow and now refuses with the
/// destination named.
#[tauri::command]
pub async fn fs_list_dir(
    state: State<'_, Arc<AppState>>,
    path: Option<String>,
) -> Result<Vec<DirEntry>> {
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || list_project_directory(path, &root, &worktrees)).await
}

/// All of [`fs_list_dir`] but the state lookup, so a test drives what the command runs
/// rather than a second copy of it.
pub fn list_project_directory(
    requested: Option<String>,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<Vec<DirEntry>> {
    const MAX_ENTRIES: usize = 2_000;

    let target = confined_to_project(requested, project_root, thread_worktrees)?;

    let read = std::fs::read_dir(&target)
        .map_err(|e| CommandError::new("read_dir", format!("{}: {e}", target.display())))?;

    let mut entries: Vec<DirEntry> = Vec::new();
    for item in read.flatten() {
        if entries.len() >= MAX_ENTRIES {
            break;
        }
        let name = item.file_name().to_string_lossy().to_string();
        // `file_type` does not follow symlinks, which is what is wanted: a link to
        // a directory should be marked, not silently descended into.
        let file_type = item.file_type().ok();
        let symlink = file_type.is_some_and(|t| t.is_symlink());
        let is_dir = if symlink {
            // Resolve only to decide whether it is expandable.
            item.path().is_dir()
        } else {
            file_type.is_some_and(|t| t.is_dir())
        };
        entries.push(DirEntry {
            hidden: name.starts_with('.'),
            path: item.path().display().to_string(),
            name,
            is_dir,
            symlink,
        });
    }

    // Directories first, then case-insensitive by name — the order every file tree
    // uses, and the one people can scan without reading.
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// What the index currently holds, for the settings pane.
#[derive(Debug, Serialize)]
pub struct IndexStatus {
    pub root: String,
    pub files: usize,
    pub directories: usize,
    pub truncated: bool,
    pub duration_ms: u64,
}

#[tauri::command]
pub fn path_index_status(state: State<'_, Arc<AppState>>) -> IndexStatus {
    let snapshot = state.files.snapshot();
    IndexStatus {
        root: snapshot.root.display().to_string(),
        files: snapshot.file_count(),
        directories: snapshot.dir_count(),
        truncated: snapshot.truncated,
        duration_ms: snapshot.duration_ms,
    }
}

/// Re-walk the project.
///
/// Explicit rather than watched: a filesystem watcher on a large tree costs more
/// than it saves, and completion staleness is measured in seconds of annoyance
/// rather than correctness.
#[tauri::command]
pub async fn path_index_rebuild(state: State<'_, Arc<AppState>>) -> Result<IndexStatus> {
    let app = state.inner().clone();
    let root = state.project_root();
    blocking(move || {
        // Through the task producer rather than straight to `FileIndex`, so a rebuild
        // started from Settings appears in the rail exactly as the startup walk does.
        let snapshot = crate::tasks::index_project(&app.tasks, &app.files, &root);
        Ok(IndexStatus {
            root: snapshot.root.display().to_string(),
            files: snapshot.file_count(),
            directories: snapshot.dir_count(),
            truncated: snapshot.truncated,
            duration_ms: snapshot.duration_ms,
        })
    })
    .await
}

// ============================================================ tasks

/// Background work this session, newest first.
///
/// The whole registry rather than a page of it: it is bounded at sixty-four entries
/// and a limit argument would be a bound on top of a bound, with the outer one free
/// to disagree with what `task://changed` has already delivered.
///
/// Read on mount as well as listened to, because both producers run inside
/// `AppState::new` — before Tauri has a handle to announce through. A UI that only
/// listened would miss the startup prune every single launch.
#[tauri::command]
pub fn tasks_list(state: State<'_, Arc<AppState>>) -> Vec<tervin_core::task::Task> {
    state.tasks.list()
}

// ======================================================== frontend logging

/// Record a message from the UI in Tervin's own log.
///
/// Without this, a frontend failure is invisible: the webview has no console a
/// user can reach, and a crashed React tree renders a blank window with nothing
/// to report. Routing UI errors through here means `TERVIN_LOG=debug tervin`
/// shows what actually went wrong.
#[tauri::command]
pub fn ui_log(level: String, message: String, detail: Option<String>) {
    let detail = detail.unwrap_or_default();
    match level.as_str() {
        "error" => tracing::error!(target: "tervin::ui", "{message}{}{detail}",
            if detail.is_empty() { "" } else { "\n" }),
        "warn" => tracing::warn!(target: "tervin::ui", "{message}"),
        "debug" => tracing::debug!(target: "tervin::ui", "{message}"),
        _ => tracing::info!(target: "tervin::ui", "{message}"),
    }
}

// ============================================================ settings

#[tauri::command]
pub async fn settings_get(state: State<'_, Arc<AppState>>, key: String) -> Result<Option<String>> {
    let store = state.store.clone();
    blocking(move || store.kv_get(&key).map_err(CommandError::from)).await
}

#[tauri::command]
pub async fn settings_set(
    state: State<'_, Arc<AppState>>,
    key: String,
    value: String,
) -> Result<()> {
    let store = state.store.clone();
    blocking(move || store.kv_set(&key, &value).map_err(CommandError::from)).await
}

/// The global hotkey as it stands: the chord chosen, and whether the OS took it.
///
/// Read from application state rather than from the settings table, and the difference
/// is the point. The table holds what the user chose; this holds what is registered
/// right now, and a chord the system refused is exactly where the two part company.
#[tauri::command]
pub fn hotkey_status(state: State<'_, Arc<AppState>>) -> crate::hotkey::HotkeyStatus {
    state.hotkey.status()
}

/// Set — or, with `None`, remove — the chord that summons the window.
///
/// Stored only after the registration was accepted, so the setting cannot outlive the
/// capability it describes: a chord another application already holds comes back as an
/// error naming what the system said, and nothing is written. The previous hotkey is
/// still in force in that case, which is why [`crate::hotkey::apply`] registers before
/// it releases.
///
/// Registration itself never crosses to the webview. The plugin's own `register`
/// command would need `global-shortcut:allow-register` in `capabilities/default.json`,
/// which is the power to take any chord on the machine and decide what it does; this
/// takes an accelerator and can only ever attach it to `summon_or_hide`.
#[tauri::command]
pub async fn hotkey_set(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    accelerator: Option<String>,
) -> Result<crate::hotkey::HotkeyStatus> {
    let state = Arc::clone(&state);
    blocking(move || {
        let status = crate::hotkey::apply(&app, &state, accelerator.as_deref())
            .map_err(|e| CommandError::new("hotkey", e))?;
        // An empty value rather than a deleted row: `kv_set` is the only write the
        // store offers, and `hotkey::chosen` reads an empty string and an absent key
        // as the same state — no hotkey.
        //
        // The error names what did and did not happen, because the two have parted
        // company by this point: the operating system has the chord for the rest of
        // this run, and the next launch will not ask for it. "Could not be saved" alone
        // would leave the user pressing a hotkey that works today and not tomorrow with
        // nothing said about why.
        state
            .store
            .kv_set(
                crate::hotkey::HOTKEY_KEY,
                accelerator.as_deref().unwrap_or_default(),
            )
            .map_err(|e| {
                CommandError::new(
                    "hotkey",
                    format!(
                        "the hotkey is registered for this session but the setting could \
                         not be saved, so it will not come back on the next launch: {e}"
                    ),
                )
            })?;
        Ok(status)
    })
    .await
}

/// Save a pane's terminal output so it can be restored.
///
/// Keyed by the pane id that the *saved session* records, because pane ids are generated
/// per run — restoring maps the old key onto whichever pane takes its place.
#[tauri::command]
pub async fn scrollback_save(
    state: State<'_, Arc<AppState>>,
    pane_key: String,
    program: Option<String>,
    cwd: Option<String>,
    body: String,
) -> Result<()> {
    let store = state.store.clone();
    blocking(move || {
        store
            .save_scrollback(&pane_key, program.as_deref(), cwd.as_deref(), &body)
            .map_err(CommandError::from)
    })
    .await
}

/// Load a pane's saved output.
///
/// Returns nothing when the pane is now running a different program, so a shell's history
/// cannot be restored into an SSH session.
#[tauri::command]
pub async fn scrollback_load(
    state: State<'_, Arc<AppState>>,
    pane_key: String,
    program: Option<String>,
) -> Result<Option<String>> {
    let store = state.store.clone();
    blocking(move || {
        store
            .load_scrollback(&pane_key, program.as_deref())
            .map_err(CommandError::from)
    })
    .await
}

/// Forget saved output for panes the session no longer contains.
///
/// Called after a session is saved, so closing a pane stops its output being kept. An
/// empty list clears everything, which is what turning session restore off must do.
#[tauri::command]
pub async fn scrollback_retain(
    state: State<'_, Arc<AppState>>,
    pane_keys: Vec<String>,
) -> Result<usize> {
    let store = state.store.clone();
    blocking(move || {
        store
            .retain_scrollback(&pane_keys)
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn workspace_save(
    state: State<'_, Arc<AppState>>,
    id: String,
    name: String,
    json: String,
) -> Result<()> {
    let store = state.store.clone();
    blocking(move || {
        store
            .save_workspace(&id, &name, &json)
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn workspace_load(state: State<'_, Arc<AppState>>, id: String) -> Result<Option<String>> {
    let store = state.store.clone();
    blocking(move || store.load_workspace(&id).map_err(CommandError::from)).await
}

/// Every saved workspace row as `(id, name)`, most recently written first.
///
/// The JSON is deliberately not included. A launch configuration carries a whole pane
/// tree and every pane's environment, and the caller wants the *names* — to draw a list
/// — far more often than it wants the documents. Whoever needs one asks for it by id.
#[tauri::command]
pub async fn workspace_list(state: State<'_, Arc<AppState>>) -> Result<Vec<(String, String)>> {
    let store = state.store.clone();
    blocking(move || store.list_workspaces().map_err(CommandError::from)).await
}

#[tauri::command]
pub async fn workspace_delete(state: State<'_, Arc<AppState>>, id: String) -> Result<()> {
    let store = state.store.clone();
    blocking(move || store.delete_workspace(&id).map_err(CommandError::from)).await
}

#[tauri::command]
pub fn set_project_root(state: State<'_, Arc<AppState>>, path: String) -> Result<String> {
    let path = PathBuf::from(shellexpand_tilde(&path));
    if !path.is_dir() {
        return Err(CommandError::new(
            "not_a_dir",
            "That path is not a directory.",
        ));
    }
    *state.project_root.lock() = path.clone();
    // Remembered so the next launch opens here rather than re-inferring.
    let _ = state
        .store
        .kv_set(crate::state::LAST_PROJECT_KEY, &path.display().to_string());

    // A new project means a new index. Off-thread: the caller is a UI action.
    {
        let files = state.files.clone();
        let root = path.clone();
        std::thread::spawn(move || {
            files.rebuild(&root);
        });
    }

    Ok(path.display().to_string())
}

// ============================================================ opening paths

/// What happened when the UI asked for a path to be opened.
///
/// A refusal is a value rather than an error. "This is outside your project" is a
/// question for the user; "that file is gone" is a failure. Returning both as `Err`
/// would put them in the same channel and lose the difference.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OpenOutcome {
    /// Handed to the user's own default application for that file type.
    Opened { path: String },
    /// Nothing was opened: the destination is outside both the project root and the
    /// home directory, so the user is asked first.
    ///
    /// `path` is where it *resolves* to, which is what the prompt has to show — the
    /// text that was clicked can be a symlink naming somewhere else entirely.
    NeedsConfirmation { path: String, reason: String },
}

/// Open a path the user clicked in terminal output.
///
/// The webview cannot do this itself. `opener:allow-open-path` is not granted,
/// because a Tauri capability scope is static JSON compiled into the binary while
/// the project root is chosen at runtime by [`set_project_root`] — so "inside the
/// project" is not a scope that can be written there, and what was written instead
/// was `**`. The decision lives here, where the root is known.
///
/// Symlinks are resolved before the comparison, so a link inside the project cannot
/// be used to reach outside it. That is the rule ACP filesystem access already
/// applies (SECURITY.md), and two rules for the same question should not disagree.
///
/// What this is not: containment of a hostile webview. Anything that can call this
/// command can also pass `confirmed`. What it removes is the standing grant that let
/// any path on disk be opened with none of Tervin's code involved.
#[tauri::command]
pub fn open_path(
    state: State<'_, Arc<AppState>>,
    path: String,
    confirmed: bool,
) -> Result<OpenOutcome> {
    decide_and_open(
        &path,
        &state.project_root(),
        dirs::home_dir().as_deref(),
        confirmed,
        open_with_default_application,
    )
}

/// Hand a path to the user's own default application for that file type.
///
/// The only side effect on this path, and the reason [`decide_and_open`] takes it as
/// a parameter: called for real from a test, it would launch an editor on the
/// machine running `cargo test`. The decision is the thing under test; this is the
/// thing it decides about.
fn open_with_default_application(path: &Path) -> Result<()> {
    tauri_plugin_opener::open_path(path, None::<&str>)
        .map_err(|e| CommandError::new("open_failed", e))
}

/// Resolve `requested`, decide whether it may be opened without asking, and open it.
fn decide_and_open(
    requested: &str,
    project_root: &Path,
    home: Option<&Path>,
    confirmed: bool,
    open: impl FnOnce(&Path) -> Result<()>,
) -> Result<OpenOutcome> {
    let requested = PathBuf::from(shellexpand_tilde(requested));
    let resolved = requested.canonicalize().map_err(|e| {
        CommandError::new(
            "no_such_path",
            format!("{} cannot be opened: {e}", requested.display()),
        )
    })?;

    if !confirmed && !contained_by(&resolved, project_root, home) {
        let reason = if resolved == requested {
            "This path is outside the project and your home directory.".to_string()
        } else {
            format!(
                "{} resolves to a path outside the project and your home directory.",
                requested.display()
            )
        };
        return Ok(OpenOutcome::NeedsConfirmation {
            path: resolved.display().to_string(),
            reason,
        });
    }

    open(&resolved)?;
    Ok(OpenOutcome::Opened {
        path: resolved.display().to_string(),
    })
}

/// Whether `path` lies inside the project root or the home directory.
///
/// Home is included because a path printed by a command the user ran in their own
/// terminal is usually theirs; what the boundary excludes is system locations, other
/// users, and mounted volumes — the destinations where "I clicked a file name" and
/// "something opened" should not be the same event.
///
/// Both roots are canonicalised first. On macOS a temporary directory is reached
/// through `/var`, which is a symlink to `/private/var`, so a prefix test against the
/// unresolved form reports "outside" for a path that is plainly inside.
fn contained_by(path: &Path, project_root: &Path, home: Option<&Path>) -> bool {
    [Some(project_root), home]
        .into_iter()
        .flatten()
        .filter_map(|root| root.canonicalize().ok())
        // Component-wise, not textual: `/w/project-two` is not inside `/w/project`.
        .any(|root| path.starts_with(root))
}

/// Whether `path` is inside a worktree Tervin cut for a Thread.
///
/// `worktrees` comes from [`AppState::worktree_roots`], which holds only checkouts
/// this process created and has not removed. That is the entire grant: a Thread's
/// work is outside the project by design, and this is how a question about it is
/// answered without also answering questions about the rest of the disk.
///
/// Canonicalised the same way [`contained_by`] canonicalises, and for the same
/// reason — a temporary directory on macOS is reached through `/var`, which is a
/// symlink to `/private/var`.
fn inside_a_thread_worktree(path: &Path, worktrees: &[PathBuf]) -> bool {
    worktrees
        .iter()
        .filter_map(|root| root.canonicalize().ok())
        .any(|root| path.starts_with(root))
}

/// Resolve a directory the webview asked about, refusing anything outside the project.
///
/// `None` means the project root itself, and it is returned unresolved. That value is
/// Tervin's own rather than the webview's, and canonicalising it here would change
/// every path the explorer displays from the one the user opened into its symlink
/// destination — a cosmetic change to the answer, from a function whose job is to
/// decide whether to answer at all.
///
/// Anything else is canonicalised before the comparison, which is the whole point:
/// `..` and a symlink out of the tree become one case instead of one caught and one
/// waved through. It is the rule [`decide_and_open`] applies and the rule SECURITY.md
/// states for ACP filesystem access; three answers to the same question would
/// eventually be three different answers.
///
/// Home is deliberately not a second root here, unlike [`open_path`]. Clicking a path
/// printed in your own terminal is a request about one named file; these commands
/// enumerate, and "list anything under my home directory" is a wider grant than
/// either caller has a use for.
///
/// `thread_worktrees` is the one widening, and it is narrow on purpose. A Thread's
/// edits live in a checkout outside the project ([`tervin_core::paths::worktrees_dir`]),
/// so a confinement that knew only about the project root would refuse every question
/// about the work agents are actually doing. What is accepted is a directory Tervin
/// itself created and still holds in [`AppState::worktrees`] — the registry, never the
/// shape of the path. `worktrees_dir()` is a directory anyone can name a child of, and
/// "it looks like one of ours" is a check the caller can satisfy by typing.
fn confined_to_project(
    requested: Option<String>,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<PathBuf> {
    let Some(requested) = requested else {
        return Ok(project_root.to_path_buf());
    };
    let requested = PathBuf::from(shellexpand_tilde(&requested));
    let resolved = requested.canonicalize().map_err(|e| {
        CommandError::new(
            "no_such_path",
            format!("{} cannot be read: {e}", requested.display()),
        )
    })?;

    if !contained_by(&resolved, project_root, None)
        && !inside_a_thread_worktree(&resolved, thread_worktrees)
    {
        // The resolved path is named whenever it differs, for the reason the open
        // prompt names it: when a link is involved, it is the only string in the
        // exchange that says where the request actually went.
        let message = if resolved == requested {
            format!("{} is outside the open project.", requested.display())
        } else {
            format!(
                "{} resolves to {}, which is outside the open project.",
                requested.display(),
                resolved.display()
            )
        };
        return Err(CommandError::new("outside_project", message));
    }
    Ok(resolved)
}

fn shellexpand_tilde(path: &str) -> String {
    match path.strip_prefix("~/") {
        Some(rest) => dirs::home_dir()
            .map(|h| h.join(rest).display().to_string())
            .unwrap_or_else(|| path.to_string()),
        None => path.to_string(),
    }
}

fn first_line(text: &str) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    if line.chars().count() > 80 {
        line.chars().take(80).collect::<String>() + "…"
    } else {
        line.to_string()
    }
}

// ============================================================ themes

/// Where an exported theme is written.
///
/// Resolved rather than written down, here and in the interface: `config_dir` is
/// platform-dependent, so a path in a sentence is a path that is wrong somewhere.
/// [`theme_export`] returns the path it used, and the editor shows that.
fn themes_dir() -> PathBuf {
    tervin_core::paths::config_dir().join("themes")
}

/// The longest theme id that may become a file name.
///
/// A file name is one path component, and every filesystem Tervin runs on caps a
/// component at 255 bytes. Sixty-four leaves room for the `.json` suffix several times
/// over and is already longer than a name anyone types. The cap is repeated here rather
/// than trusted from the editor because this is the side that opens the file.
const MAX_THEME_ID: usize = 64;

/// The largest theme file that will be read.
///
/// The fifteen shipped themes serialise to about 1.5 KB each. 256 KiB is a hundred
/// times the largest theme anybody will hand-write, and small enough that a file chosen
/// by mistake — a core dump, a recording — is refused by its size before any of it is
/// read into memory.
const MAX_THEME_FILE: u64 = 256 * 1024;

/// Whether `id` can be a file name, which is what an exported theme's id becomes.
///
/// A whitelist rather than a search for `..` and `/`, because the question is which ids
/// are safe and a blacklist answers a different question every time a platform gives a
/// character a meaning. `ui/src/design/theme-file.ts` applies the same rule so the
/// editor can say so before a write is attempted; what it can produce is a subset of
/// what this accepts, so the two cannot disagree about a theme the editor made.
fn theme_id_is_a_file_name(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_THEME_ID
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && !id.starts_with(['-', '_'])
}

/// Write a theme document to `dir`, named after its own id, and return the path.
///
/// `dir` is a parameter for the reason [`decide_and_open`] takes its opener: called for
/// real from a test this would write into the config directory of whoever ran
/// `cargo test`. The command passes [`themes_dir`] and the tests pass a temporary one.
///
/// The text is stored exactly as the editor produced it rather than re-serialised here.
/// Re-serialising would need a second definition of a theme in Rust, and the two would
/// eventually disagree about which fields exist; the format has one owner, and it is
/// `ui/src/design/theme-file.ts`.
fn write_theme_file(dir: &Path, theme: &str) -> Result<PathBuf> {
    let document: serde_json::Value = serde_json::from_str(theme)
        .map_err(|e| CommandError::new("not_a_theme", format!("this is not a theme: {e}")))?;
    let id = document
        .get("id")
        .and_then(|value| value.as_str())
        .unwrap_or_default();
    if !theme_id_is_a_file_name(id) {
        return Err(CommandError::new(
            "bad_theme_id",
            format!(
                "{id:?} cannot be a file name, and a theme is exported under its id. \
                 Use letters, digits, - and _, up to {MAX_THEME_ID} characters."
            ),
        ));
    }

    std::fs::create_dir_all(dir).map_err(|e| {
        CommandError::new(
            "export_failed",
            format!("{} could not be created: {e}", dir.display()),
        )
    })?;
    let path = dir.join(format!("{id}.json"));
    std::fs::write(&path, theme).map_err(|e| {
        CommandError::new(
            "export_failed",
            format!("{} could not be written: {e}", path.display()),
        )
    })?;
    Ok(path)
}

/// Whether a JSON document is shaped like a theme.
///
/// The four names and the two tables, and nothing about which colours are in them. What
/// a theme must carry is stated once, in `describeThemeProblem` in
/// `ui/src/design/themes.ts`; stating it again here would be two lists that drift, with
/// this one quietly refusing a theme the editor would have accepted the day a token is
/// added. This decides whether the file is a theme at all, which is a question the UI
/// cannot ask on its behalf — see [`read_theme_file`] for why it is asked here.
fn looks_like_a_theme(document: &serde_json::Value) -> bool {
    let Some(object) = document.as_object() else {
        return false;
    };
    let named = ["id", "name", "appearance", "note"]
        .iter()
        .all(|key| object.get(*key).is_some_and(|value| value.is_string()));
    let tabled = ["surface", "ansi"].iter().all(|key| {
        object
            .get(*key)
            .and_then(|value| value.as_object())
            .is_some_and(|table| !table.is_empty() && table.values().all(|v| v.is_string()))
    });
    named && tabled
}

/// Read a theme file the user picked, and return it only if it is one.
///
/// The narrowing is the whole point of the command existing. Handing back whatever bytes
/// are at a path would put a general "read any file" primitive on the webview's side of
/// the boundary, which is a far wider grant than importing a theme needs — so the text
/// comes back only when it parses as JSON shaped like a theme. Pointed at an ssh key or
/// an `.env`, this returns an error naming the file and never a byte of its contents.
///
/// Not a claim about a hostile webview, for the reason [`open_path`] states about
/// itself: anything that can call this can call it again with another path. What it
/// removes is a standing ability to read arbitrary files that nothing here needs.
fn read_theme_file(path: &Path) -> Result<String> {
    let metadata = std::fs::metadata(path).map_err(|e| {
        CommandError::new(
            "no_such_path",
            format!("{} cannot be read: {e}", path.display()),
        )
    })?;
    if !metadata.is_file() {
        return Err(CommandError::new(
            "not_a_theme",
            format!("{} is not a file.", path.display()),
        ));
    }
    if metadata.len() > MAX_THEME_FILE {
        return Err(CommandError::new(
            "not_a_theme",
            format!(
                "{} is {} bytes. A theme file is a few kilobytes, so nothing over {} is read.",
                path.display(),
                metadata.len(),
                MAX_THEME_FILE
            ),
        ));
    }

    // `read_to_string` rather than `read`: a file that is not UTF-8 fails here, with an
    // error that names the file and quotes none of it.
    let text = std::fs::read_to_string(path).map_err(|e| {
        CommandError::new(
            "not_a_theme",
            format!("{} cannot be read as text: {e}", path.display()),
        )
    })?;
    let document: serde_json::Value = serde_json::from_str(&text).map_err(|e| {
        CommandError::new(
            "not_a_theme",
            format!("{} is not a theme file: {e}", path.display()),
        )
    })?;
    if !looks_like_a_theme(&document) {
        return Err(CommandError::new(
            "not_a_theme",
            format!(
                "{} is JSON, but not a theme: a theme carries id, name, appearance, note, \
                 and the surface and ansi colour tables.",
                path.display()
            ),
        ));
    }
    Ok(text)
}

/// Write a theme to a file the user keeps, and answer with where it went.
///
/// Takes the document rather than a path. The destination is Tervin's own themes
/// directory and the file name comes from the theme's id, so the webview names no part
/// of the path — which is why this command is not in the audit at the top of this file
/// and its sibling [`theme_import`] is.
#[tauri::command]
pub async fn theme_export(theme: String) -> Result<String> {
    blocking(move || write_theme_file(&themes_dir(), &theme).map(|p| p.display().to_string())).await
}

/// Read back a theme file, so a theme can be moved between machines.
#[tauri::command]
pub async fn theme_import(path: String) -> Result<String> {
    blocking(move || read_theme_file(Path::new(&path))).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    /// No Thread has a worktree registered, which is what these tests are about: the
    /// project root is the only boundary here, and the widening is proved against
    /// real worktrees in `tests/thread_worktrees.rs` rather than described here.
    const NO_WORKTREES: &[PathBuf] = &[];

    // The tests below pass `decide_and_open` a closure that records the path instead
    // of [`open_with_default_application`], which launches the user's editor — not
    // something `cargo test` may do to the machine it runs on. Everything before that
    // one call is real: tilde expansion, symlink resolution on a real filesystem, and
    // the containment decision, which is the thing under test.

    /// A real directory on disk, addressed by its canonical path.
    ///
    /// The canonicalisation is not tidiness. On macOS a temporary directory is handed
    /// out as `/var/folders/…`, and `/var` is a symlink to `/private/var` — so every
    /// path built from `TempDir::path` resolves to something else, and a test that
    /// skipped this would be asserting the symlink case in all six of these tests
    /// while appearing to cover both.
    fn scratch(dir: &tempfile::TempDir) -> PathBuf {
        dir.path().canonicalize().unwrap()
    }

    /// A file, with its parent directories.
    fn touch(path: &Path) -> PathBuf {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "").unwrap();
        path.to_path_buf()
    }

    /// What `command_inspect` sends the completion menu's strip.
    ///
    /// Grouped so `cargo test -p tervin-app -- inspector` runs them together. The claims
    /// about the *parse* belong to `rules-engine`, whose classifier makes it; these are
    /// about what this command does on top of it, which is two things — expand an alias
    /// first, and refuse to pass on a gate it does not have.
    mod inspector {
        use super::*;

        /// The directory the inspector's assessments are made in.
        ///
        /// Nothing on disk is touched — the classifier reads it to say "this deletes the
        /// project" rather than "this deletes a directory" — so it does not have to exist.
        const INSPECT_CWD: &str = "/Users/dev/proj";

        /// A shell that was asked and had no aliases.
        ///
        /// `enumerated` is set deliberately rather than taken from `Default`: an empty
        /// map means "no aliases" only when the shell answered, and the default is the
        /// other case — never asked — which the strip has to disclose. Leaving it false
        /// here would put that disclosure under every line in every test below.
        fn no_aliases() -> ShellAliases {
            ShellAliases {
                enumerated: true,
                ..Default::default()
            }
        }

        #[test]
        fn every_tier_the_command_inspector_returns_is_marked_unenforceable() {
            // The classifier calls its own assessments enforceable, and for an agent's tool
            // calls it is right: `TervinArbiter` can refuse one. Nothing refuses what a user
            // types at their own prompt. A strip that inherited `true` would be an
            // observation drawn as a gate, in the one place someone is deciding whether to
            // press Return.
            for line in [
                "sudo rm -rf /tmp/x && git push",
                "ls -la",
                "git push --force origin main",
            ] {
                let seen = inspect_line(line, INSPECT_CWD, &no_aliases());
                assert!(
                    !seen.parse.line.enforceable,
                    "{line}: the line came back as if Tervin held a gate on it"
                );
                for command in &seen.parse.commands {
                    assert!(
                        !command.risk.enforceable,
                        "{line}: `{}` came back as if Tervin held a gate on it",
                        command.raw
                    );
                }
            }
            // And the classifier really does say the opposite, so the assertion above is
            // about this function rather than about a value that was already false.
            assert!(
                rules_engine::classify("git push --force origin main", INSPECT_CWD).enforceable
            );
        }

        #[test]
        fn a_compound_line_arrives_as_two_commands_with_a_tier_each() {
            let seen = inspect_line("sudo rm -rf /tmp/x && git push", INSPECT_CWD, &no_aliases());

            let names: Vec<&str> = seen
                .parse
                .commands
                .iter()
                .map(|c| c.program.as_str())
                .collect();
            assert_eq!(names, vec!["sudo", "git"]);
            assert_eq!(
                seen.parse.commands[0].risk.level,
                tervin_core::RiskLevel::Critical
            );
            assert_eq!(
                seen.parse.commands[1].risk.level,
                tervin_core::RiskLevel::Low
            );
            // Nothing was aliased, so the strip shows the line as it was typed.
            assert!(seen.expansion.is_none());
        }

        #[test]
        fn an_alias_is_expanded_before_it_is_classified_and_the_substitution_is_returned() {
            // The failure this prevents: `deploy` is an unknown program and classifies as
            // low, so a strip that read the typed line would report the safest possible
            // tier for the most dangerous possible command. `rules_evaluate` expands for
            // the same reason.
            let mut aliases = no_aliases();
            // Parsed from what `alias` actually prints, rather than written into the map,
            // so the quoting the shell emits is part of what is being tested.
            aliases.absorb(
                shell_integration::Shell::Zsh,
                "deploy='kubectl apply -f k8s/ --context prod-cluster'\n",
            );

            let seen = inspect_line("deploy", INSPECT_CWD, &aliases);

            assert_eq!(seen.parse.commands.len(), 1);
            assert_eq!(seen.parse.commands[0].program, "kubectl");
            assert_eq!(
                seen.parse.line.level,
                tervin_core::RiskLevel::Critical,
                "an alias to a production deploy classified as {:?}",
                seen.parse.line.level
            );
            // Returned rather than quietly applied: a parse of a line the user cannot see
            // is worse than no parse at all.
            let expansion = seen.expansion.expect("the substitution was not reported");
            assert_eq!(expansion.original, "deploy");
            assert!(expansion.expanded.contains("kubectl apply"));
        }

        #[test]
        fn a_shell_function_is_reported_as_unreadable_rather_than_as_low() {
            // The gap an alias-only strip has: `deploy` defined as a function is not an
            // alias, so nothing expands it, the classifier meets an unknown program, and
            // the surface built to show risk shows `low` with nothing to say — for a
            // command that runs a production deploy. `ShellAliases::functions` exists to
            // make this sayable; before this it had no production caller at all.
            let mut aliases = no_aliases();
            aliases.absorb(shell_integration::Shell::Zsh, "\u{1}fn\u{1}deploy\n");
            assert!(
                aliases.is_function("deploy"),
                "the fixture is not a function"
            );

            let seen = inspect_line("deploy", INSPECT_CWD, &aliases);

            assert_eq!(seen.parse.commands.len(), 1);
            // Not `low`. The floor is the one `classify` already uses for a command it
            // cannot see inside, so the strip and the classifier answer alike.
            assert_eq!(
                seen.parse.commands[0].risk.level,
                tervin_core::RiskLevel::Moderate
            );
            assert_eq!(seen.parse.line.level, tervin_core::RiskLevel::Moderate);
            assert!(
                seen.parse.commands[0]
                    .risk
                    .reasons
                    .iter()
                    .any(|r| r.contains("shell function")),
                "the row has to say why: {:?}",
                seen.parse.commands[0].risk.reasons
            );
            // Nothing was expanded, so the strip shows the word that was typed and the
            // reason explains why there is no expansion to show.
            assert!(seen.expansion.is_none());

            // And the same name on a machine where it is not a function is untouched:
            // this adds a fact about the user's shell, not a blanket downgrade.
            assert_eq!(
                inspect_line("deploy", INSPECT_CWD, &no_aliases())
                    .parse
                    .line
                    .level,
                tervin_core::RiskLevel::Low
            );
        }

        #[test]
        fn a_shell_function_never_lowers_a_tier_the_classifier_already_reached() {
            // The unknown is added to what is known. A function named `git` must not turn
            // a force-push into a moderate line.
            let mut aliases = no_aliases();
            aliases.absorb(shell_integration::Shell::Zsh, "\u{1}fn\u{1}git\n");

            let seen = inspect_line("git push --force origin main", INSPECT_CWD, &aliases);

            assert_eq!(
                seen.parse.commands[0].risk.level,
                tervin_core::RiskLevel::Critical
            );
            assert!(seen.parse.commands[0]
                .risk
                .reasons
                .iter()
                .any(|r| r.contains("shell function")));
        }

        #[test]
        fn an_alias_table_that_could_not_be_read_is_disclosed_rather_than_read_as_no_aliases() {
            // An unrecognised `$SHELL`, or an rc file slower than the enumeration
            // timeout, leaves an empty map — and an empty map expands nothing, so the
            // strip classifies the literal word. That is the failure expansion exists to
            // prevent, reached silently. Settings already draws this distinction; the
            // strip is where the tier is, so it has to draw it too.
            let unread = ShellAliases {
                enumerated: false,
                notes: vec!["Could not read aliases from zsh: timed out after 5s".to_string()],
                ..Default::default()
            };

            let seen = inspect_line("deploy", INSPECT_CWD, &unread);

            assert!(
                seen.caveats
                    .iter()
                    .any(|c| c.contains("not the same as having none")),
                "an unread alias table was not disclosed: {:?}",
                seen.caveats
            );
            // The cause, verbatim, because a timeout and an unrecognised shell are
            // different things to go and fix.
            assert!(seen.caveats.iter().any(|c| c.contains("timed out")));

            // A shell that answered and had nothing says nothing: this is a disclosure
            // of a failure, not a permanent disclaimer that would train people past it.
            let answered = ShellAliases {
                enumerated: true,
                ..Default::default()
            };
            assert!(inspect_line("deploy", INSPECT_CWD, &answered)
                .caveats
                .is_empty());
        }

        #[test]
        fn a_global_alias_the_line_uses_is_disclosed_because_tervin_does_not_apply_it() {
            // `alias -g PROD='--context prod-cluster'` can substitute a word anywhere,
            // and `shell-integration` deliberately does not emulate that. What it must
            // not do is stay quiet: the tier was computed without the substitution, so
            // `kubectl apply PROD` is read as an ordinary deploy while the shell would
            // run a production one.
            let mut aliases = ShellAliases {
                enumerated: true,
                ..Default::default()
            };
            aliases.absorb(
                shell_integration::Shell::Zsh,
                "\u{1}g\u{1}PROD='--context prod-cluster'\n",
            );
            assert!(
                aliases.global_aliases.contains_key("PROD"),
                "the fixture is not a global alias"
            );

            let seen = inspect_line("kubectl apply -f k8s/ PROD", INSPECT_CWD, &aliases);

            let caveat = seen
                .caveats
                .iter()
                .find(|c| c.contains("PROD"))
                .expect("the global alias in the line was not disclosed");
            // Named with its value: the user can only judge what was left out if they
            // can see it.
            assert!(caveat.contains("--context prod-cluster"), "{caveat}");
            assert!(caveat.contains("global alias"), "{caveat}");

            // A line that does not use it says nothing about it.
            assert!(inspect_line("kubectl get pods", INSPECT_CWD, &aliases)
                .caveats
                .is_empty());
        }

        #[test]
        fn the_inspection_crosses_ipc_under_the_names_the_menu_reads() {
            // `CompletionMenu.tsx` reads these keys off the JSON, and TypeScript checks its
            // own declaration rather than this one. A rename here would compile, pass every
            // Rust test, and reach a user as a strip with an empty column in it.
            let json = serde_json::to_value(inspect_line(
                "sudo rm -rf /tmp/x && git push",
                INSPECT_CWD,
                &no_aliases(),
            ))
            .expect("the inspection has to serialise to reach the UI at all");

            let commands = json["commands"]
                .as_array()
                .expect("`commands` is what the strip maps over");
            assert_eq!(commands.len(), 2);

            let first = &commands[0];
            for key in [
                "raw",
                "program",
                "env",
                "first_argument",
                "arguments",
                "unparsed",
                "risk",
            ] {
                assert!(!first[key].is_null(), "`{key}` is missing from a command");
            }
            assert_eq!(first["program"], "sudo");
            assert_eq!(first["first_argument"], "rm");
            // In the order they were typed, each with the role the classifier read it
            // as. The strip draws this list left to right, so the order crossing IPC is
            // the command line the user is shown.
            assert_eq!(
                first["arguments"],
                serde_json::json!([
                    { "text": "rm", "role": "first" },
                    { "text": "-rf", "role": "flag" },
                    { "text": "/tmp/x", "role": "operand" },
                ])
            );
            // Present and empty rather than absent: the strip maps over both, and an
            // undefined would throw where an empty list draws nothing.
            assert!(json["cross_command_reasons"]
                .as_array()
                .expect("`cross_command_reasons` has to arrive as a list")
                .is_empty());
            assert!(json["caveats"]
                .as_array()
                .expect("`caveats` has to arrive as a list")
                .is_empty());
            assert_eq!(first["risk"]["level"], "critical");
            // The field the copy is read off. `false` is what makes the strip say
            // "observed", so its name and its type are both load-bearing.
            assert_eq!(first["risk"]["enforceable"], false);
            assert_eq!(json["line"]["level"], "critical");
            // Null rather than absent: the menu branches on it to decide whether to show a
            // substitution at all.
            assert!(json["expansion"].is_null());
        }
    }

    #[test]
    fn the_help_parsing_setting_is_off_until_it_is_stored() {
        // Against a real store rather than a map: the claim is about what a fresh
        // profile's database answers, and the thing that would break it — a default row
        // written at startup, a key spelled differently at one end — lives in the
        // database rather than in the reader.
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");

        assert_eq!(
            store.kv_get(HELP_PARSING_KEY).expect("reading the setting"),
            None,
            "a fresh profile already has a row for `--help` parsing"
        );
        assert_eq!(
            HelpParsing::from_setting(
                store
                    .kv_get(HELP_PARSING_KEY)
                    .expect("reading the setting")
                    .as_deref()
            ),
            HelpParsing::Off,
        );

        // The two spellings Settings writes, read back through the same key it writes
        // to. A rename on either side turns this red, which is the only thing holding
        // the Rust constant and the TypeScript string together.
        store.kv_set(HELP_PARSING_KEY, "true").expect("storing on");
        assert_eq!(
            HelpParsing::from_setting(store.kv_get(HELP_PARSING_KEY).unwrap().as_deref()),
            HelpParsing::On,
        );
        store
            .kv_set(HELP_PARSING_KEY, "false")
            .expect("storing off");
        assert_eq!(
            HelpParsing::from_setting(store.kv_get(HELP_PARSING_KEY).unwrap().as_deref()),
            HelpParsing::Off,
        );
    }

    #[test]
    fn a_path_outside_the_project_is_not_opened_without_confirmation() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = touch(&scratch(&sibling_dir).join("notes.txt"));

        let opened: RefCell<Vec<PathBuf>> = RefCell::new(Vec::new());
        let outcome = decide_and_open(
            &outside.display().to_string(),
            &project,
            // No home root: this asserts the project boundary on its own.
            None,
            false,
            |path: &Path| {
                opened.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
        )
        .unwrap();

        assert_eq!(
            outcome,
            OpenOutcome::NeedsConfirmation {
                path: outside.display().to_string(),
                reason: "This path is outside the project and your home directory.".to_string(),
            }
        );
        // The claim that matters is not that it was classified: it is that nothing
        // reached the system opener before the user was asked.
        assert!(
            opened.borrow().is_empty(),
            "opened {:?} before asking",
            opened.borrow()
        );
    }

    #[test]
    fn a_symlink_pointing_out_of_the_project_is_treated_as_outside_it() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let secret = touch(&scratch(&sibling_dir).join("id_rsa"));
        // A real symlink, because the whole question is what the filesystem does with
        // it: by every textual test, the path handed in is inside the project.
        let link = project.join("key");
        std::os::unix::fs::symlink(&secret, &link).unwrap();

        let opened: RefCell<Vec<PathBuf>> = RefCell::new(Vec::new());
        let outcome = decide_and_open(
            &link.display().to_string(),
            &project,
            None,
            false,
            |path: &Path| {
                opened.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
        )
        .unwrap();

        match outcome {
            OpenOutcome::NeedsConfirmation { path, reason } => {
                // The prompt shows the destination, not the link. Showing the link
                // would ask the user to approve the one string that does not say
                // where this goes.
                assert_eq!(path, secret.display().to_string());
                assert!(reason.contains("resolves to"), "{reason}");
            }
            other => panic!("a symlink out of the project was opened without asking: {other:?}"),
        }
        assert!(opened.borrow().is_empty());
    }

    #[test]
    fn a_path_inside_the_project_opens_without_asking() {
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let file = touch(&project.join("src").join("main.rs"));

        let opened: RefCell<Vec<PathBuf>> = RefCell::new(Vec::new());
        let outcome = decide_and_open(
            &file.display().to_string(),
            &project,
            None,
            false,
            |path: &Path| {
                opened.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
        )
        .unwrap();

        assert_eq!(
            outcome,
            OpenOutcome::Opened {
                path: file.display().to_string()
            }
        );
        assert_eq!(*opened.borrow(), vec![file]);
    }

    #[test]
    fn a_path_in_the_home_directory_opens_without_asking() {
        let project_dir = tempfile::tempdir().unwrap();
        let home_dir = tempfile::tempdir().unwrap();
        let home = scratch(&home_dir);
        let file = touch(&home.join(".zshrc"));

        let opened: RefCell<Vec<PathBuf>> = RefCell::new(Vec::new());
        let outcome = decide_and_open(
            &file.display().to_string(),
            &scratch(&project_dir),
            Some(&home),
            false,
            |path: &Path| {
                opened.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
        )
        .unwrap();

        assert_eq!(
            outcome,
            OpenOutcome::Opened {
                path: file.display().to_string()
            }
        );
        assert_eq!(*opened.borrow(), vec![file]);
    }

    #[test]
    fn a_confirmed_path_outside_the_project_is_opened() {
        // Without this the prompt would be a control that does nothing, which is worse
        // than not offering it at all.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let outside = touch(&scratch(&sibling_dir).join("crash.log"));

        let opened: RefCell<Vec<PathBuf>> = RefCell::new(Vec::new());
        let outcome = decide_and_open(
            &outside.display().to_string(),
            &scratch(&project_dir),
            None,
            true,
            |path: &Path| {
                opened.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
        )
        .unwrap();

        assert_eq!(
            outcome,
            OpenOutcome::Opened {
                path: outside.display().to_string()
            }
        );
        assert_eq!(*opened.borrow(), vec![outside]);
    }

    #[test]
    fn a_path_that_no_longer_exists_is_reported_rather_than_ignored() {
        // A stale path in old scrollback is the common case. The click used to do
        // nothing at all, which from the outside is a slow open.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let gone = project.join("deleted.txt");

        let opened: RefCell<Vec<PathBuf>> = RefCell::new(Vec::new());
        let error = decide_and_open(
            &gone.display().to_string(),
            &project,
            None,
            false,
            |path: &Path| {
                opened.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
        )
        .expect_err("a missing path reported success");

        assert_eq!(error.code, "no_such_path");
        assert!(error.message.contains("deleted.txt"), "{}", error.message);
        assert!(opened.borrow().is_empty());
    }

    #[test]
    fn a_sibling_directory_sharing_a_prefix_is_not_inside_the_project() {
        // `starts_with` on a `Path` is component-wise; on a string it is not, and
        // `/w/project-two` would then be inside `/w/project`.
        let workspace_dir = tempfile::tempdir().unwrap();
        let workspace = scratch(&workspace_dir);
        let project = workspace.join("project");
        let file = touch(&workspace.join("project-two").join("main.rs"));
        std::fs::create_dir_all(&project).unwrap();

        assert!(!contained_by(&file, &project, None));
    }

    #[test]
    fn a_slug_is_stable_safe_and_never_empty() {
        // The slug becomes a persisted profile id and a runtime id, so a name that
        // collapses to nothing must still produce something addressable.
        assert_eq!(slug("My Agent"), "my-agent");
        assert_eq!(slug("Gemini CLI 2.0"), "gemini-cli-2-0");
        assert_eq!(slug("  spaced  out  "), "spaced-out");
        assert_eq!(slug("../../etc/passwd"), "etc-passwd");
        assert_eq!(slug("!!!"), "agent");
        assert_eq!(slug(""), "agent");
        // Same input, same id: re-adding an agent must replace it rather than
        // accumulate duplicates.
        assert_eq!(slug("My Agent"), slug("my   agent"));
    }

    #[test]
    fn a_slug_contains_nothing_that_needs_escaping() {
        for name in ["A/B", "x\"y", "a b\tc", "Ünïcödé nàme", "..", "*"] {
            let s = slug(name);
            assert!(!s.is_empty(), "{name} produced an empty slug");
            assert!(
                s.chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'),
                "{name} produced {s}"
            );
            assert!(
                !s.starts_with('-') && !s.ends_with('-'),
                "{name} produced {s}"
            );
        }
    }

    // ---------------------------------------------------- confined commands
    //
    // Real directories, real symlinks, and a real `git` against real repositories.
    // The question these answer is what the filesystem does with a path, which is not
    // a question a fixture can be asked.

    /// The entry names a listing returned, in the order it returned them.
    fn names(entries: &[DirEntry]) -> Vec<&str> {
        entries.iter().map(|e| e.name.as_str()).collect()
    }

    #[test]
    fn listing_a_directory_outside_the_project_is_refused_rather_than_returning_its_contents() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        touch(&outside.join("id_rsa"));

        // Listed first as its own project, so what follows is the boundary refusing
        // and not a directory that is empty, missing, or unreadable.
        let its_own =
            list_project_directory(Some(outside.display().to_string()), &outside, NO_WORKTREES)
                .expect("a directory could not be listed as its own project");
        assert_eq!(names(&its_own), vec!["id_rsa"]);

        let error =
            list_project_directory(Some(outside.display().to_string()), &project, NO_WORKTREES)
                .expect_err("a directory outside the project was listed");

        assert_eq!(error.code, "outside_project");
        assert!(
            error.message.contains(&outside.display().to_string()),
            "the refusal does not say which path it refused: {}",
            error.message
        );
    }

    #[test]
    fn a_symlinked_directory_leaving_the_project_is_not_listed_through_its_link_path() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        touch(&outside.join("id_rsa"));
        // A real symlink, because that is the whole question: by every textual test
        // the path being asked for is inside the project.
        let link = project.join("keys");
        std::os::unix::fs::symlink(&outside, &link).unwrap();

        let error =
            list_project_directory(Some(link.display().to_string()), &project, NO_WORKTREES)
                .expect_err("a symlink out of the project was followed");

        assert_eq!(error.code, "outside_project");
        // Named by destination, not by link: the link path is the one string in the
        // exchange that does not say where the listing would have gone.
        assert!(
            error.message.contains(&outside.display().to_string()),
            "the refusal does not name the destination: {}",
            error.message
        );
    }

    #[test]
    fn listing_a_directory_inside_the_project_still_returns_its_entries() {
        // The other half of the claim. A confinement that refused everything would
        // pass both tests above and break the file explorer.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        touch(&project.join("src").join("main.rs"));
        touch(&project.join("Cargo.toml"));

        // Directories first, then by name — asserted here because the sort is the
        // rest of what this function does.
        let root = list_project_directory(None, &project, NO_WORKTREES).unwrap();
        assert_eq!(names(&root), vec!["src", "Cargo.toml"]);

        let src = project.join("src").display().to_string();
        let nested = list_project_directory(Some(src), &project, NO_WORKTREES).unwrap();
        assert_eq!(names(&nested), vec!["main.rs"]);
    }

    /// A real repository with one untracked file in it.
    fn init_repo(dir: &Path, file: &str) {
        let ok = std::process::Command::new("git")
            .arg("init")
            .arg("--quiet")
            .current_dir(dir)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        assert!(ok, "git init failed in {}", dir.display());
        touch(&dir.join(file));
    }

    #[test]
    fn a_repository_outside_the_project_is_not_reported_by_git_status() {
        let git = git_service::GitService::new();
        // A contributor without git installed should not see a red suite.
        if !git.is_available() {
            return;
        }

        let project_dir = tempfile::tempdir().unwrap();
        let other_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let other = scratch(&other_dir);
        init_repo(&project, "README.md");
        init_repo(&other, "secret.txt");

        // Reported in full when it is the open project, so the refusal below is the
        // boundary rather than git declining this repository for its own reasons.
        let its_own = status_of(&git, None, &other, NO_WORKTREES)
            .unwrap()
            .expect("a real repository reported no status");
        assert!(
            its_own.files.iter().any(|f| f.path == "secret.txt"),
            "the repository under test reports nothing: {its_own:?}"
        );

        let error = status_of(
            &git,
            Some(other.display().to_string()),
            &project,
            NO_WORKTREES,
        )
        .expect_err("another repository's status was reported");
        assert_eq!(error.code, "outside_project");
    }

    // ------------------------------------------------------- the audit itself

    /// Parameter names that mean a path, and the type names that carry one inside.
    ///
    /// Both halves are needed. `pty_spawn` and `thread_start` take a request struct,
    /// so a scan that only looked at parameter names would miss the two commands with
    /// the widest reach while reporting that it had checked everything.
    /// `root` is here because the git commands needed a second path-shaped word: `path`
    /// on those already means a pathspec git bounds itself, and the working tree the
    /// question is *about* is the argument that has to be confined.
    const PATH_SHAPED_PARAMS: &[&str] = &[
        "path",
        "paths",
        "cwd",
        "relative_to",
        "binary",
        "dir",
        "root",
    ];

    /// (type, the field that is a path, where it is declared, relative to the
    /// workspace root).
    ///
    /// The declaration is checked so a renamed field fails here rather than quietly
    /// dropping its command out of the audit — which is the failure this whole test
    /// exists to prevent, arriving through the back door.
    const PATH_CARRYING_TYPES: &[(&str, &str, &str)] = &[
        ("SpawnRequest", "cwd", "crates/tervin-app/src/commands.rs"),
        (
            "ThreadStartRequest",
            "cwd",
            "crates/tervin-app/src/commands.rs",
        ),
        ("Attachment", "path", "crates/agent-runtime/src/runtime.rs"),
        (
            "ConnectionProfile",
            "cwd",
            "crates/session-manager/src/lib.rs",
        ),
        (
            "AgentProfile",
            "binary",
            "crates/agent-runtime/src/profile.rs",
        ),
        (
            "TerminalProfile",
            "cwd",
            "crates/session-manager/src/terminal_profile.rs",
        ),
    ];

    fn workspace_root() -> PathBuf {
        // CARGO_MANIFEST_DIR is crates/tervin-app, so the workspace is two levels up.
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("the manifest directory has no grandparent")
            .to_path_buf()
    }

    fn source_of_this_module() -> (PathBuf, String) {
        let path = workspace_root().join("crates/tervin-app/src/commands.rs");
        let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
        (path, text)
    }

    /// The `//!` block at the top of the file.
    fn module_header(source: &str) -> String {
        source
            .lines()
            .take_while(|line| line.starts_with("//!") || line.is_empty())
            .collect::<Vec<_>>()
            .join("\n")
    }

    /// From `open` to its matching close, brace- or paren-balanced.
    ///
    /// A parameter list is not scannable to the next `)`: `Vec<(String, String)>` is a
    /// real parameter type in this file and would end the signature early.
    fn balanced(text: &str, from: usize, open: char, close: char) -> Option<&str> {
        let mut depth = 0usize;
        for (offset, ch) in text[from..].char_indices() {
            if ch == open {
                depth += 1;
            } else if ch == close {
                depth -= 1;
                if depth == 0 {
                    return Some(&text[from..from + offset + close.len_utf8()]);
                }
            }
        }
        None
    }

    /// Every `#[tauri::command]` in this file, as (name, parameter list).
    ///
    /// The signature is found by its line beginning `pub fn` or `pub async fn` rather
    /// than by the next `fn `, because `block_output` carries a doc comment *between*
    /// its attribute and its signature and a comment is free to contain any word.
    fn commands_with_signatures(source: &str) -> Vec<(String, String)> {
        let mut out = Vec::new();
        for (index, _) in source.match_indices("#[tauri::command]") {
            let rest = &source[index..];
            let Some(signature) = rest
                .match_indices("\npub ")
                .map(|(at, _)| at + 1)
                .find(|&at| {
                    rest[at..].starts_with("pub fn ") || rest[at..].starts_with("pub async fn ")
                })
                .map(|at| &rest[at..])
            else {
                continue;
            };
            let Some(fn_at) = signature.find("fn ") else {
                continue;
            };
            let after = &signature[fn_at + 3..];
            let Some(paren) = after.find('(') else {
                continue;
            };
            let name = after[..paren].trim().to_string();
            let Some(params) = balanced(after, paren, '(', ')') else {
                continue;
            };
            out.push((name, params.to_string()));
        }
        out
    }

    /// Identifiers in `text`, so `path` does not match `path_complete` or `pathspec`.
    fn identifiers(text: &str) -> Vec<&str> {
        text.split(|c: char| !c.is_alphanumeric() && c != '_')
            .filter(|t| !t.is_empty())
            .collect()
    }

    #[test]
    fn the_path_audit_names_every_command_that_takes_one() {
        let (path, source) = source_of_this_module();
        let header = module_header(&source);
        // The header is a third of this file's documentation; if the scan for it
        // breaks, every assertion below passes for the wrong reason.
        assert!(
            header.contains("Every path the webview hands Rust"),
            "the module header scan is broken: {} lines found in {}",
            header.lines().count(),
            path.display()
        );

        let commands = commands_with_signatures(&source);
        // Registered commands are counted in `ui/src/lib/ipc.registered.test.ts`; this
        // only needs to know the scan found the surface rather than a handful of it.
        assert!(
            commands.len() > 60,
            "the command scan is broken: it found {} commands in {}",
            commands.len(),
            path.display()
        );

        let mut takes_a_path: Vec<&str> = Vec::new();
        for (name, params) in &commands {
            let tokens = identifiers(params);
            let by_name = tokens.iter().any(|t| PATH_SHAPED_PARAMS.contains(t));
            let by_type = PATH_CARRYING_TYPES
                .iter()
                .any(|(ty, ..)| tokens.contains(ty));
            if by_name || by_type {
                takes_a_path.push(name.as_str());
            }
        }
        assert!(
            takes_a_path.len() > 10,
            "the path-parameter scan is broken: it flagged {takes_a_path:?}"
        );

        let missing: Vec<&&str> = takes_a_path
            .iter()
            .filter(|name| !header.contains(&format!("[`{name}`]")))
            .collect();
        assert!(
            missing.is_empty(),
            "these commands take a path from the UI and are not named in the audit at \
             the top of {}: {missing:?}",
            path.display()
        );
    }

    #[test]
    fn every_path_carrying_request_type_still_carries_the_field_the_audit_scans_for() {
        for (ty, field, file) in PATH_CARRYING_TYPES {
            let path = workspace_root().join(file);
            let source = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
            let declaration = ["pub struct ", "pub enum "]
                .iter()
                .find_map(|kw| source.find(&format!("{kw}{ty}")))
                .unwrap_or_else(|| panic!("{ty} is no longer declared in {}", path.display()));
            let brace = source[declaration..]
                .find('{')
                .map(|at| declaration + at)
                .unwrap_or_else(|| panic!("{ty} has no body in {}", path.display()));
            let body = balanced(&source, brace, '{', '}')
                .unwrap_or_else(|| panic!("{ty}'s body is unterminated in {}", path.display()));

            assert!(
                body.contains(&format!("{field}:")),
                "{ty} no longer has a `{field}` field, so the path audit in commands.rs \
                 is scanning for something that is not there any more ({})",
                path.display()
            );
        }
    }

    #[test]
    fn every_function_the_audit_links_to_exists() {
        // A rename leaves the audit describing a command by a name nothing answers to,
        // which reads as a rule that is still in force.
        let (path, source) = source_of_this_module();
        let header = module_header(&source);

        let mut linked: Vec<&str> = Vec::new();
        let mut rest = header.as_str();
        while let Some(at) = rest.find("[`") {
            rest = &rest[at + 2..];
            let Some(end) = rest.find("`]") else { break };
            linked.push(&rest[..end]);
            rest = &rest[end + 2..];
        }
        assert!(
            linked.len() > 15,
            "the intra-doc link scan is broken: it found {linked:?}"
        );

        for name in linked {
            assert!(
                source.contains(&format!("fn {name}(")),
                "the audit at the top of {} links to `{name}`, which is not a function \
                 in this file",
                path.display()
            );
        }
    }

    /// The whole OSC 133 vocabulary plus the two other markers a prompt sits between,
    /// written by a real `/bin/sh` on a real PTY.
    ///
    /// Split by a `sleep` rather than by a chunk boundary the test hopes for. The pump
    /// coalesces on a 6ms window, so a second of silence guarantees the five markers
    /// before it and the one after it arrive as separate chunks.
    ///
    /// `printf` writes the real escape bytes; the shell's echo of the command line
    /// carries the characters `\033` as four literal characters and no escape at all,
    /// so the echo cannot contribute a marker.
    const MARKER_SCRIPT: &str = "printf '\\033]133;A\\a'; \
         printf '\\033]7;file://localhost/tmp\\a'; \
         printf '\\033]0;a title\\a'; \
         printf '\\033]133;C\\a'; \
         printf '\\033]133;D;0\\a'; \
         sleep 1; \
         printf '\\033]133;B\\a'";

    #[test]
    fn the_prompt_marker_reaches_the_renderer_in_the_bytes_the_shell_wrote() {
        use std::sync::mpsc;
        use terminal_core::{PtySession, ShellSignal};

        let pane = PaneId::new();
        let config = PtyConfig::command(
            pane.clone(),
            "/bin/sh",
            vec!["-c".to_string(), MARKER_SCRIPT.to_string()],
            Some(std::env::temp_dir().display().to_string()),
        );

        let (tx, rx) = mpsc::channel::<PtyEvent>();
        let session = PtySession::spawn(
            config,
            Arc::new(move |event| {
                let _ = tx.send(event);
            }),
        )
        .expect("could not open a pty");

        // Comfortably past the script's own second of sleep. Only reached when the
        // child never exits, which is a broken test rather than a slow machine.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        let mut seen: Vec<ShellSignal> = Vec::new();
        // Every byte the renderer would have been sent, in order, because that is the
        // stream the claim is about.
        let mut forwarded: Vec<u8> = Vec::new();

        while std::time::Instant::now() < deadline {
            match rx.recv_timeout(std::time::Duration::from_millis(200)) {
                Ok(PtyEvent::Chunk(chunk)) => {
                    // Exactly what the sink hands `on_output`, and nothing derived from
                    // it: a test that asserted on a re-encoding would not be asserting
                    // that the bytes were forwarded verbatim.
                    forwarded.extend_from_slice(&chunk.bytes);
                    seen.extend(chunk.signals.iter().map(|s| s.signal.clone()));
                }
                Ok(PtyEvent::Exited { .. }) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
        let _ = session.kill();

        // Without this the rest is vacuous: five other markers have to have gone
        // through the same scanner for its non-destructiveness to mean anything.
        for expected in [
            ShellSignal::PromptStart,
            ShellSignal::CommandExecuted,
            ShellSignal::CommandFinished { exit_code: Some(0) },
            ShellSignal::Title {
                title: "a title".to_string(),
            },
        ] {
            assert!(
                seen.contains(&expected),
                "the shell never produced {expected:?}; seen: {seen:?}"
            );
        }
        assert!(
            seen.iter().any(|s| matches!(s, ShellSignal::Cwd { .. })),
            "the shell never produced an OSC 7; seen: {seen:?}"
        );
        assert!(
            seen.contains(&ShellSignal::PromptEnd),
            "the shell never produced OSC 133;B; seen: {seen:?}"
        );

        // The claim. `TerminalPane.tsx` finds the prompt column by registering an OSC
        // handler with xterm, so the marker has to survive the scanner and reach the
        // renderer as the shell wrote it. A scanner that consumed what it recognised
        // would leave every assertion above passing and `currentLine` answering null
        // for the life of every pane — the feature gone, and nothing red.
        let has = |needle: &[u8]| {
            forwarded
                .windows(needle.len())
                .any(|window| window == needle)
        };
        assert!(
            has(b"\x1b]133;B\x07"),
            "the prompt marker did not reach the renderer; the OSC scanner is no longer \
             non-destructive and the pane can no longer find the prompt column"
        );
        // The rest of the vocabulary, for the same reason one step out: the scanner
        // reads all of these, and any of them being swallowed is the same bug.
        for marker in [
            &b"\x1b]133;A\x07"[..],
            b"\x1b]133;C\x07",
            b"\x1b]133;D;0\x07",
            b"\x1b]0;a title\x07",
        ] {
            assert!(
                has(marker),
                "{} did not reach the renderer",
                String::from_utf8_lossy(marker).escape_debug()
            );
        }
    }

    #[test]
    fn a_pane_running_ssh_is_not_told_that_tervin_lacks_a_hook_for_its_shell() {
        // The note this replaces did not exist: `pty_spawn` returned `None` for every
        // managed command, and `TerminalPane` filled the silence with "Tervin has no
        // shell hook for this shell" — which over `ssh` is wrong about both halves.
        // There is a hook for zsh, and the shell being described is on another machine.
        let note = managed_command_note("ssh");

        assert!(
            note.contains("`ssh`"),
            "the note does not say what was run: {note}"
        );
        assert!(
            !note.contains("no shell hook"),
            "a pane running a command is still being told Tervin has no hook: {note}"
        );
        // And it stops short of the claim it is not in a position to make. Whether
        // Blocks form on the far side is settled by a mark arriving, not here.
        assert!(
            !note.contains("will not be captured"),
            "the note decides an outcome it cannot observe: {note}"
        );
    }

    /// What a pane's integration state looks like by the time the UI sees it.
    ///
    /// The claims are about the boundary rather than the state machine — the
    /// builder's own tests own that — and the boundary is where a name from a
    /// command line could quietly become a name for a machine.
    mod integration_events {
        use super::*;
        use block_engine::{NestedEnvironment, NestedKind};

        fn ssh_to(alias: &str) -> NestedEnvironment {
            NestedEnvironment {
                kind: NestedKind::Ssh,
                target: Some(alias.to_string()),
                shell: None,
            }
        }

        /// A config that names one host, parsed from text rather than read from the
        /// machine running the test.
        fn config() -> session_manager::SshConfig {
            session_manager::SshConfig::parse_str(
                "Host build-server\n  HostName 10.0.0.5\n  User deploy\n",
            )
        }

        fn payload(state: &PaneIntegration) -> serde_json::Value {
            integration_payload_with(&PaneId::new(), state, |alias| {
                config().get(alias).map(|host| host.target())
            })
        }

        #[test]
        fn a_host_named_only_by_a_command_line_never_reaches_the_ui_as_a_host() {
            // The whole reason these are different fields. `ssh buidl-server` — with
            // the typo — is a machine that was never contacted, and if a pane could
            // report it as its host then a Block, a clipboard grant and the status
            // rail would all name it.
            let event = payload(&PaneIntegration::Unreported {
                env: ssh_to("build-server"),
                command: "ssh build-server".to_string(),
            });

            assert_eq!(event["state"], "unreported");
            assert_eq!(event["kind"], "ssh");
            assert_eq!(event["target"], "build-server");
            assert!(
                event.get("host").is_none(),
                "a command line's destination was published as the pane's host: {event}"
            );
        }

        #[test]
        fn an_alias_is_expanded_from_the_config_only_when_the_config_names_it() {
            let known = payload(&PaneIntegration::Entered {
                env: ssh_to("build-server"),
                command: "ssh build-server".to_string(),
            });
            assert_eq!(known["state"], "entered");
            // What `ssh build-server` would connect to, said by the user's own file
            // and labelled as coming from it.
            assert_eq!(known["configuredTarget"], "deploy@10.0.0.5");
            // And the typed token is still there, unreplaced: it is what the person
            // will recognise, and what they would have to correct.
            assert_eq!(known["target"], "build-server");

            let unknown = payload(&PaneIntegration::Entered {
                env: ssh_to("staging"),
                command: "ssh staging".to_string(),
            });
            assert!(
                unknown["configuredTarget"].is_null(),
                "an expansion was invented for a host the config does not name: {unknown}"
            );
        }

        #[test]
        fn a_pane_that_is_reporting_names_the_machine_a_shell_told_it_about() {
            let event = payload(&PaneIntegration::Reporting {
                host: "build-server-07".to_string(),
            });
            assert_eq!(event["state"], "reporting");
            assert_eq!(event["host"], "build-server-07");
            // Nothing from a command line survives into this state: the pane can see
            // again, and what it can see is all it says.
            assert!(event.get("target").is_none(), "{event}");
            assert!(event.get("command").is_none(), "{event}");
        }

        #[test]
        fn a_container_shell_is_reported_without_ever_asking_the_ssh_config() {
            // `docker exec -it api sh` names a container. Resolving that through
            // `~/.ssh/config` would be reading the wrong file for the wrong name, and
            // any answer it produced would be a coincidence.
            let event = integration_payload_with(
                &PaneId::new(),
                &PaneIntegration::Unreported {
                    env: NestedEnvironment {
                        kind: NestedKind::Container,
                        target: Some("build-server".to_string()),
                        shell: Some("sh".to_string()),
                    },
                    command: "docker exec -it build-server sh".to_string(),
                },
                |_| panic!("the SSH config was consulted for a container"),
            );
            assert_eq!(event["kind"], "container");
            assert_eq!(event["shell"], "sh");
            assert!(event["configuredTarget"].is_null());
        }
    }

    /// The remote install as it crosses to the interface.
    ///
    /// `shell-integration` owns what the text does — its tests run it against a real
    /// filesystem and type it at real prompts. What can only go wrong here is the
    /// pairing: a field that shows one thing while the button beside it sends
    /// another.
    mod injection_choice {
        use super::*;

        fn argv(line: &str) -> Vec<String> {
            line.split_whitespace().map(str::to_string).collect()
        }

        #[test]
        fn a_shell_opened_from_connections_is_injected_into_like_any_other_shell() {
            // The pane whose status rail said "no Blocks" with the tooltip "it was
            // opened to run `/bin/zsh`, not a shell on this machine" — untrue twice
            // over, and it pointed the user at a remote that does not exist while the
            // real cause was Tervin declining to inject.
            for line in [
                "/bin/zsh",
                "/bin/zsh -l",
                "/opt/homebrew/bin/fish",
                "bash -l",
            ] {
                assert!(
                    injectable_launch(&Some(argv(line)[0].clone()), &argv(line)),
                    "{line} was treated as a managed command"
                );
            }
            // The ordinary login shell, which names no program at all.
            assert!(injectable_launch(&None, &argv("/bin/zsh -l")));
        }

        #[test]
        fn a_shell_that_runs_one_command_is_not_made_interactive_to_inject_into_it() {
            // Injection adds `--init-file` and `-i`. A pane opened to run `bash -c
            // 'make deploy'` has to stay non-interactive: it runs one thing and exits,
            // and there is no prompt for a hook to bracket anyway.
            for line in ["bash -c make", "sh deploy.sh", "zsh -lc cargo"] {
                assert!(
                    !injectable_launch(&Some(argv(line)[0].clone()), &argv(line)),
                    "{line} would have been made interactive"
                );
            }
        }

        #[test]
        fn a_program_that_is_not_a_shell_is_never_a_launch_to_rewrite() {
            // Belt and braces: `Shell::detect` already answers `None` for these, and
            // this is the second half of the same refusal. `ssh` in particular must
            // reach the arm that says what Tervin did rather than one that reconfigures
            // someone else's program.
            for line in ["ssh -t build-server", "tmux new-session", "claude"] {
                assert!(!injectable_launch(
                    &Some(argv(line)[0].clone()),
                    &argv(line)
                ));
            }
        }
    }

    mod remote_plan {
        use super::*;

        /// Every plan the sheet can render: five shells against both destinations it
        /// is ever raised for, plus the Settings row, which has no live pane.
        fn every_offer() -> Vec<(Shell, Option<RemoteDestination>)> {
            shell_integration::ALL_SHELLS
                .into_iter()
                .flat_map(|shell| {
                    [
                        (shell, Some(RemoteDestination::Ssh)),
                        (shell, Some(RemoteDestination::Container)),
                        (shell, None),
                    ]
                })
                .collect()
        }

        #[test]
        fn a_container_install_is_rendered_for_the_shell_a_container_exec_starts() {
            // The destination is not decoration on the way through: `docker exec -it
            // api bash` starts an interactive non-login bash, which reads `.bashrc`
            // and none of the three login files. Sent the login plan, the install
            // wrote files into someone's container that nothing in it would open.
            let container =
                remote_integration_plan(Shell::Bash, Some(RemoteDestination::Container));
            assert_eq!(container.rc_path, "$HOME/.bashrc");
            assert!(container.install_script.contains("$HOME/.bashrc"));

            let host = remote_integration_plan(Shell::Bash, Some(RemoteDestination::Ssh));
            assert!(host.rc_path.contains(".bash_profile"));

            // And the Settings row, which is showing an uninstall for an answer
            // recorded against a host, gets the host's answer.
            let remembered = remote_integration_plan(Shell::Bash, None);
            assert_eq!(remembered.rc_path, host.rc_path);
        }

        #[test]
        fn every_plan_says_what_the_install_alone_will_not_do() {
            // The honesty rule at the point where it is easiest to break: an install
            // that reports success and a prompt that goes on not reporting look
            // identical from the pane. Both facts have to reach the sheet — the
            // session at this prompt does not change, and the hook stays inert until
            // a connection carries the marker.
            for (shell, destination) in every_offer() {
                let plan = remote_integration_plan(shell, destination);
                assert!(
                    plan.marker_requirement
                        .contains(tervin_core::SSH_INTEGRATION_MARKER),
                    "{} does not carry the requirement across: {}",
                    shell.name(),
                    plan.marker_requirement
                );
            }
        }

        #[test]
        fn the_bytes_sent_to_install_are_the_install_and_not_the_uninstall() {
            // A transposition here reads correctly in every review — both fields are
            // long shell scripts — and removes the hook from a host the user just
            // agreed to add it to.
            for (shell, destination) in every_offer() {
                let plan = remote_integration_plan(shell, destination);
                let carried = |line: &str| {
                    use base64::Engine as _;
                    let payload = line.split('\'').nth(1).expect("the payload is quoted");
                    String::from_utf8(
                        base64::engine::general_purpose::STANDARD
                            .decode(payload)
                            .expect("the payload is base64"),
                    )
                    .expect("the payload is text")
                };

                assert_eq!(
                    carried(&plan.install_text),
                    plan.install_script,
                    "{} sends something other than the install it shows",
                    shell.name()
                );
                assert_eq!(
                    carried(&plan.uninstall_text),
                    plan.uninstall_script,
                    "{} sends something other than the uninstall it shows",
                    shell.name()
                );
            }
        }

        #[test]
        fn the_paths_shown_beside_the_script_are_paths_the_script_writes() {
            // The sheet names two destinations above four kilobytes of shell, and
            // nobody reads the shell to check them. They are the same strings.
            for (shell, destination) in every_offer() {
                let plan = remote_integration_plan(shell, destination);
                assert!(
                    plan.install_script.contains(&plan.script_path),
                    "{} names a hook path its install does not write: {}",
                    shell.name(),
                    plan.script_path
                );
                assert!(
                    plan.install_script.contains(&plan.rc_path),
                    "{} names a startup file its install does not open: {}",
                    shell.name(),
                    plan.rc_path
                );
                // Nothing resolved on this machine: the remote expands `$HOME`, and a
                // path answered here would point at the keyboard rather than the host.
                assert!(!plan.script_path.starts_with('/'), "{}", plan.script_path);
            }
        }

        #[test]
        fn the_line_offered_to_a_local_subshell_names_a_file_on_this_machine() {
            // The same struct carries a path for a machine nothing has contacted and
            // a path on this disk, and the two are one character apart in a sheet.
            // Handing a subshell the remote one would name `$HOME/.local/share/...`,
            // which the local shell would expand to a file that is not there — and
            // `[ -f ]` makes that silent, so the prompt would simply go on not
            // reporting with no error anywhere.
            for (shell, destination) in every_offer() {
                let plan = remote_integration_plan(shell, destination);
                assert!(
                    plan.local_script_path.starts_with('/')
                        && plan.local_script_path.ends_with(shell.script_name()),
                    "{}'s local hook is not an absolute path to its own script: {}",
                    shell.name(),
                    plan.local_script_path
                );
                match &plan.local_loader {
                    Some(line) => {
                        assert!(
                            line.contains(&plan.local_script_path),
                            "{}'s loader does not name the local hook: {line}",
                            shell.name()
                        );
                        assert!(
                            !line.contains("$HOME"),
                            "{} would hand a local shell a path only the remote can expand: \
                             {line}",
                            shell.name()
                        );
                    }
                    // nushell, and only nushell — the shell that takes no line and
                    // also the one whose nested prompt still forms Blocks.
                    None => assert_eq!(
                        shell.mechanism(),
                        shell_integration::InstallMechanism::VendorAutoload,
                        "{} is offered no loader and has no reason not to be",
                        shell.name()
                    ),
                }
            }
        }
    }
    // ------------------------------------------------------------------ themes
    //
    // Real files in a real temporary directory, for the reason the whole suite works
    // that way: what is under test here is what happens when bytes reach the disk and
    // come back, and a stubbed filesystem would assert the two functions agree with
    // each other rather than with the machine.

    /// A theme document of the shape the editor writes, with `id` substituted.
    fn theme_document(id: &str) -> String {
        format!(
            r##"{{
  "id": "{id}",
  "name": "Test",
  "appearance": "dark",
  "note": "For a test.",
  "surface": {{ "bg": "#141514", "ink": "#E5E8E5" }},
  "ansi": {{ "black": "#141514", "red": "#D77D79" }}
}}
"##
        )
    }

    #[test]
    fn an_exported_theme_reads_back_exactly_as_it_was_written() {
        let dir = tempfile::TempDir::new().unwrap();
        let themes = scratch(&dir).join("themes");
        let document = theme_document("midnight-2");

        let written = write_theme_file(&themes, &document).expect("the export should succeed");
        assert_eq!(
            written.file_name().unwrap(),
            "midnight-2.json",
            "the file is named after the theme's id, which is how the editor finds it again"
        );

        let read = read_theme_file(&written).expect("the import should succeed");
        assert_eq!(
            read, document,
            "a theme that changed on the way through would come back as a different theme"
        );
    }

    #[test]
    fn a_theme_id_that_names_a_directory_is_refused_before_anything_is_written() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = scratch(&dir);
        let themes = root.join("themes");

        for id in ["../escaped", "..", "/etc/passwd", "with space", ".hidden"] {
            let error = write_theme_file(&themes, &theme_document(id))
                .err()
                .unwrap_or_else(|| panic!("{id:?} was accepted as a file name"));
            assert_eq!(
                error.code, "bad_theme_id",
                "for id {id:?}: {}",
                error.message
            );
        }

        // Nothing was created anywhere: the id is checked before the directory is, so a
        // refused export does not even leave the folder behind.
        assert!(
            !themes.exists(),
            "a refused export created {}",
            themes.display()
        );
        assert!(
            !root.join("escaped.json").exists(),
            "an export escaped the themes directory"
        );
    }

    #[test]
    fn a_file_that_is_not_a_theme_is_refused_rather_than_returned() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = scratch(&dir);

        // The shapes a mis-click actually produces: something that is not JSON at all,
        // something that is JSON but not a theme, something with the right keys holding
        // the wrong kind of value, and — the case the four name checks exist for — a
        // file that does carry two colour tables and none of the things that would make
        // it a theme.
        let secret = root.join("id_ed25519");
        std::fs::write(&secret, "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNza\n").unwrap();
        let config = root.join("settings.json");
        std::fs::write(&config, r#"{"token": "sk-live-1234", "id": "x"}"#).unwrap();
        let nested = root.join("nested.json");
        std::fs::write(
            &nested,
            r##"{"id":"a","name":"b","appearance":"dark","note":"c","surface":{"bg":{"secret":"x"}},"ansi":{"black":"#000"}}"##,
        )
        .unwrap();

        let unnamed = root.join("palette.json");
        std::fs::write(
            &unnamed,
            r##"{"surface":{"bg":"#000000"},"ansi":{"black":"#000000"}}"##,
        )
        .unwrap();
        let untyped = root.join("untyped.json");
        std::fs::write(
            &untyped,
            r##"{"id":"a","name":"b","appearance":2031,"note":"c","surface":{"bg":"#000000"},"ansi":{"black":"#000000"}}"##,
        )
        .unwrap();

        for path in [&secret, &config, &nested, &unnamed, &untyped] {
            let error = read_theme_file(path)
                .expect_err(&format!("{} was returned as a theme", path.display()));
            assert_eq!(error.code, "not_a_theme", "{}", error.message);
            // The whole point of the refusal: the error carries the path and nothing
            // that was inside the file.
            assert!(
                !error.message.contains("OPENSSH") && !error.message.contains("sk-live-1234"),
                "the refusal quoted the file back: {}",
                error.message
            );
        }
    }

    #[test]
    fn a_file_too_large_to_be_a_theme_is_refused_by_its_size() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = scratch(&dir).join("huge.json");
        // Valid JSON of the right shape, and one byte over the cap: the size is what
        // decides, not the contents, so this must fail even though it would parse.
        let padding = "x".repeat(MAX_THEME_FILE as usize);
        std::fs::write(
            &path,
            format!(
                r##"{{"id":"a","name":"b","appearance":"dark","note":"{padding}","surface":{{"bg":"#000"}},"ansi":{{"black":"#000"}}}}"##
            ),
        )
        .unwrap();

        let error = read_theme_file(&path).expect_err("an oversized file was read");
        assert_eq!(error.code, "not_a_theme", "{}", error.message);
        assert!(
            error.message.contains(&MAX_THEME_FILE.to_string()),
            "the refusal should say what the limit is: {}",
            error.message
        );
    }

    #[test]
    fn a_theme_export_replaces_the_file_it_wrote_last_time() {
        // Editing a theme and exporting it again must not leave two files claiming the
        // same id, because the id is what the registry keys on.
        let dir = tempfile::TempDir::new().unwrap();
        let themes = scratch(&dir).join("themes");

        let first = write_theme_file(&themes, &theme_document("edited")).unwrap();
        let second = write_theme_file(
            &themes,
            &theme_document("edited").replace("For a test.", "Edited."),
        )
        .unwrap();

        assert_eq!(first, second, "the same id must write the same file");
        assert!(
            read_theme_file(&second).unwrap().contains("Edited."),
            "the second export did not replace the first"
        );
        assert_eq!(
            std::fs::read_dir(&themes).unwrap().count(),
            1,
            "the themes directory holds one file per id"
        );
    }
}
