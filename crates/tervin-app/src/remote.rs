//! A Task on a host the person brings (spec 045).
//!
//! The host is an alias from the person's own `~/.ssh/config`, and `ssh` resolves its name,
//! user, port and keys. The supervisor there is the host's own `tmux`: the agent's CLI runs
//! in a `remain-on-exit` pane in a worktree cut at the pinned commit, so the run outlives the
//! connection and an exit status is tmux's record, never Tervin's inference.
//!
//! A launch is one `ssh <alias> sh -s` connection. The login shell on the host reads only
//! `'sh' '-s'`; everything else, the prompt included, is a script POSIX `sh` reads from
//! standard input, so no Task text is ever parsed by a login shell that may not be POSIX.
//! The preview carries both byte for byte, and the launch sends exactly those.
//!
//! Nothing here gates the agent on the host: Tervin Rules evaluate in this process, and an
//! agent running while Tervin is not connected is outside it. The host CLI's own permission
//! prompt is the only gate there, so a launch with a flag that turns it off is refused. That
//! CLI's settings on the host can turn it off too; Tervin does not read them, and says so.

use std::io::{BufRead as _, Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use session_manager::tmux_control::{host_command, sh_quote, ssh_env};
use tervin_core::binaries::{self, RunFailure};
use tervin_core::requests::{asked, Ended, Feature, To};
use tervin_core::ThreadId;
use tervin_work::{RemoteRun, Store as Board, Task};

use crate::commands::{CommandError, Result};
use crate::work::PreparedLaunch;

pub mod board;
pub mod line;
pub mod moving;
pub mod picture;
pub mod read;
pub mod sessions;
pub mod shell;

/// What every remote run is drawn and recorded as, until a gate on the host is built.
pub const NOT_GATED: &str = "not gated by Tervin";

/// How far a launch on a host has been seen to work (FR-011). A launch, a cut connection and a
/// re-attach were each observed on a second machine by `tests/real_host.rs`; `Partial` until a person
/// has done what is left of 045's T035.
pub fn capability() -> tervin_core::CapabilityLevel {
    tervin_core::CapabilityLevel::partial(
        "observed with a stand-in agent on Ubuntu 24.04 with tmux 3.4, a virtual machine on one Mac; \
         not yet with a real agent or across a closed lid",
    )
}

/// The host the person picked in the launch modal, and the repository's path there.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDraft {
    pub alias: String,
    pub repo: String,
    /// The person's setting for this host, read from the store by the app and never taken
    /// from the window's draft.
    #[serde(skip)]
    pub disconnect: Disconnect,
}

/// What a run on a host does while no one is attached to its session: the person's choice
/// per host (owner, 2026-11-14 and 2026-11-15), "wait" unless they chose otherwise.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Disconnect {
    #[default]
    Wait,
    Pause,
    /// Drawn as an absence: it is a second evaluator on a machine Tervin does not control.
    DenyOnly,
}

/// When "pause" stops the run, and when it continues it, as tmux formats on the session.
/// Both need a live pane: with `remain-on-exit`, a dead pane's pid may since be another
/// process group's.
pub const STOP_WHEN: &str = "#{&&:#{==:#{session_attached},0},#{==:#{pane_dead},0}}";
pub const CONTINUE_WHEN: &str = "#{==:#{pane_dead},0}";

/// The tmux commands, each after a `\;`, that make "pause" hold on the session `$session`
/// names in the script. The pane's own `sh`, which waits for the agent, is left out: tmux
/// sends SIGCONT to a pane process it sees stop, so the rest of its group is signalled.
fn pause_hooks() -> String {
    let signal = |sig: &str| {
        format!(
            r#"run-shell \"pgrep -g #{{pane_pid}} | grep -vx #{{pane_pid}} | xargs kill -{sig}\""#
        )
    };
    format!(
        r#" \; set-hook -t "=$session:" client-detached 'if-shell -F "{STOP_WHEN}" "{}"' \; set-hook -t "=$session:" client-attached 'if-shell -F "{CONTINUE_WHEN}" "{}"'"#,
        signal("STOP"),
        signal("CONT"),
    )
}

const DISCONNECT_KEY: &str = "remote.disconnect:";

/// The sentence the setting and the launch preview give for `choice`.
pub fn disconnect_note(choice: Disconnect) -> &'static str {
    match choice {
        Disconnect::Wait => {
            "Tervin sets nothing on the session: where the agent's CLI asks, its own permission \
             prompt waits in its pane until you re-attach. Tervin does not read that CLI's \
             settings on the host, which can let it act without asking."
        }
        Disconnect::Pause => {
            "Tervin sets a tmux hook on the session: when its last client detaches, the agent's \
             processes are stopped with SIGSTOP, and continued with SIGCONT when one attaches. \
             A request the agent had in flight may be lost. A connection that drops without \
             closing, such as a closed lid, counts as detached only once the host notices, \
             which can take hours, and a session no one has attached is never paused."
        }
        Disconnect::DenyOnly => {
            "A standing deny-only policy on the host is not built: needs a reviewed design. It \
             would be a second rule evaluator on a machine Tervin does not control."
        }
    }
}

/// The person's setting for `alias`; "wait" where none was saved.
pub fn disconnect(store: &block_engine::Store, alias: &str) -> Disconnect {
    match store.kv_get(&format!("{DISCONNECT_KEY}{alias}")) {
        Ok(Some(value)) if value == "pause" => Disconnect::Pause,
        _ => Disconnect::Wait,
    }
}

/// Every host with a setting other than "wait".
pub fn disconnect_settings(
    store: &block_engine::Store,
) -> std::collections::BTreeMap<String, Disconnect> {
    store
        .kv_under(DISCONNECT_KEY)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|row| {
            let (key, value) = row.ok()?;
            let alias = key.strip_prefix(DISCONNECT_KEY)?.to_string();
            (value == "pause").then_some((alias, Disconnect::Pause))
        })
        .collect()
}

/// Save the person's setting for `alias`. "Wait" is the absence of a row; deny-only is refused.
pub fn save_disconnect(store: &block_engine::Store, alias: &str, choice: Disconnect) -> Result<()> {
    session_manager::tmux_control::host_argv(alias, None, &[])
        .map_err(|e| CommandError::new("host_refused", e))?;
    let key = format!("{DISCONNECT_KEY}{alias}");
    match choice {
        Disconnect::Wait => store.kv_delete(&key)?,
        Disconnect::Pause => store.kv_set(&key, "pause")?,
        Disconnect::DenyOnly => {
            return Err(CommandError::new(
                "disconnect_deny_only",
                disconnect_note(Disconnect::DenyOnly),
            ))
        }
    }
    Ok(())
}

/// Everything a launch on a host will send, shown before the press.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostPreview {
    pub alias: String,
    pub repo: String,
    pub worktree: String,
    /// The tmux session the agent runs in.
    pub session: String,
    /// The line `ssh` hands the host's login shell.
    pub command_line: String,
    /// The script the host's `sh` reads from standard input, the prompt inside it.
    pub stdin: String,
    /// What crosses, a sentence each.
    pub crosses: Vec<String>,
    /// How far a launch on a host has been seen to work, drawn beside it.
    pub capability: tervin_core::CapabilityLevel,
}

/// A Task on a host as its card draws it: where, that Tervin does not gate it, and either
/// what the host's tmux reported during this connection or how long Tervin has not heard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RemoteCard {
    pub alias: String,
    pub worktree: String,
    pub session: String,
    pub gate: String,
    pub reach: String,
    /// What tmux said on this process's last connection, where it said anything.
    pub heard: Option<Heard>,
    /// "Resume on `<alias>`", once tmux has listed the run as ended or its session as gone.
    pub resume: Option<ResumeOffer>,
    /// Where its agent was moved there from this Mac (spec 063).
    pub moved: Option<moving::MovedCard>,
}

/// A resume as the card draws it: working only where the runtime's `resume` is `Supported`
/// and Tervin knows that CLI's own resume words; otherwise the reason, and no control.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ResumeOffer {
    pub label: String,
    pub cli: String,
    pub available: bool,
    pub note: Option<String>,
    #[serde(skip)]
    runtime_id: String,
}

/// What a launch on a host ran, kept so a resume knows whose resume to start.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Launched {
    runtime_id: String,
    cli: String,
    alias: String,
    /// Whose CLI this is: the row is the Task's, and outlives the run. Empty in one written before
    /// it was kept.
    #[serde(default)]
    session: String,
}

const LAUNCHED_KEY: &str = "remote.launched:";

/// The CLI's own words for continuing its last conversation in the directory it starts in,
/// for the runtimes that declare `resume` `Supported`.
fn resume_words(runtime_id: &str) -> Option<&'static [&'static str]> {
    match runtime_id {
        "claude-code" => Some(&["--continue"]),
        "codex" => Some(&["resume", "--last"]),
        _ => None,
    }
}

/// Offer a resume on the card of a run tmux listed as ended or gone on this process's last
/// connection, as `level_of` (the runtime's declared `resume`) allows. Nothing for a run
/// still live or not yet heard, or one launched before Tervin recorded its CLI.
pub fn offer_resume(
    store: &block_engine::Store,
    task: &tervin_core::TaskId,
    level_of: impl Fn(&str) -> Option<tervin_core::CapabilityLevel>,
) {
    use tervin_core::CapabilityLevel;
    let Some(launched) = store
        .kv_get(&format!("{LAUNCHED_KEY}{task}"))
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str::<Launched>(&raw).ok())
    else {
        return;
    };
    let mut heard = HEARD.lock();
    let Some(report) = heard
        .get_mut(task)
        .filter(|r| matches!(r.heard, Heard::Ended | Heard::Missing))
        .filter(|r| launched.session.is_empty() || launched.session == r.session)
    else {
        return;
    };
    let cli = launched.cli;
    let note = match level_of(&launched.runtime_id).unwrap_or(CapabilityLevel::Unknown) {
        CapabilityLevel::Supported if resume_words(&launched.runtime_id).is_some() => None,
        CapabilityLevel::Supported => Some(format!(
            "Tervin does not know how {cli} resumes on a host, so it offers no resume there."
        )),
        CapabilityLevel::Partial { note } => Some(note),
        CapabilityLevel::Unsupported { reason } => Some(reason),
        CapabilityLevel::Unknown => Some(format!("{cli} has not said whether it can resume.")),
    };
    report.resume = Some(ResumeOffer {
        label: format!("Resume on {}", launched.alias),
        cli,
        available: note.is_none(),
        note,
        runtime_id: launched.runtime_id,
    });
}

/// What the host's tmux said about a run during one connection (FR-006).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Heard {
    /// tmux listed the session with a live process.
    Live,
    /// tmux listed the session with a dead process and the status it recorded.
    Ended,
    /// tmux did not list the session: no exit was observed.
    Missing,
    /// A resume was started there; nothing has been heard since.
    Resumed,
}

/// One report: what was heard, its sentence, and the connection it was heard on.
#[derive(Debug, Clone)]
struct Report {
    /// The tmux session it is about: another Tervin on this board can launch the Task again.
    session: String,
    heard: Heard,
    /// Before the host was asked, by this machine's clock, and when the board said then that the
    /// run was last seen.
    asked: tervin_core::Timestamp,
    seen: Option<tervin_core::Timestamp>,
    sentence: String,
    connection: Option<String>,
    resume: Option<ResumeOffer>,
}

impl Report {
    /// Whether `run` was seen going on since this was asked: another Tervin on this board resumed
    /// it, or heard it. An end or an absence is then no longer what is known of it.
    fn overtaken(&self, run: &RemoteRun) -> bool {
        matches!(self.heard, Heard::Ended | Heard::Missing) && run.seen_since(self.asked, self.seen)
    }
}

/// What each Task's host said during this process's connections to it. Empty at startup:
/// a relaunched window has heard nothing and contacts no host until Reconnect.
static HEARD: std::sync::LazyLock<
    parking_lot::Mutex<std::collections::HashMap<tervin_core::TaskId, Report>>,
> = std::sync::LazyLock::new(Default::default);

/// What this process last heard of `run`, and nothing it heard of another run of the Task.
fn heard_of(task: &tervin_core::TaskId, run: &RemoteRun) -> Option<Report> {
    let report = HEARD.lock().get(task).cloned();
    report.filter(|report| report.session == run.session && !report.overtaken(run))
}

/// Forget `report`, which its host has just said otherwise of, and not one heard since.
fn unhear(task: &tervin_core::TaskId, report: &Report) {
    let mut heard = HEARD.lock();
    if heard
        .get(task)
        .is_some_and(|r| (&r.session, r.asked) == (&report.session, report.asked))
    {
        heard.remove(task);
    }
}

/// Hold `task` to act on the run it names on its host, with both as they are under that hold.
/// `refusal` is asked before too, so a run that is not to be acted on is refused for that reason
/// and not for whatever holds the Task. What the host says of the run is asked by the act itself,
/// and under the hold: what was heard of it earlier is from before another Tervin's turn.
fn hold_run(
    board: &Board,
    task: &tervin_core::TaskId,
    doing: impl Fn(&str) -> String,
    refusal: impl Fn(&Task, &RemoteRun) -> Option<CommandError>,
) -> Result<(crate::work::TaskHold, RemoteRun, Task)> {
    let read = || -> Result<(RemoteRun, Task)> {
        let run = board
            .remote_run(task)?
            .ok_or_else(|| CommandError::new("not_remote", "This Task does not run on a host."))?;
        let current = board
            .task(task)?
            .ok_or_else(|| CommandError::new("task_not_found", "The Task is gone."))?;
        match refusal(&current, &run) {
            Some(refused) => Err(refused),
            None => Ok((run, current)),
        }
    };
    let (run, _) = read()?;
    // A verdict in another Tervin reads and removes the checkouts of this Task (#786).
    let held = crate::work::hold_task_alone(board, task, &doing(&run.alias))?;
    let (run, current) = read()?;
    Ok((held, run, current))
}

fn still_going(run: &RemoteRun, so: &str) -> CommandError {
    CommandError::new(
        "host_running",
        format!(
            "tmux on {} lists a process still running in session {}, so {so}. Press Reconnect to \
             see it.",
            run.alias, run.session
        ),
    )
}

fn not_said(run: &RemoteRun, said: &str, so: &str) -> CommandError {
    CommandError::new(
        "host_unreached",
        format!(
            "tmux on {} did not say whether a process is still running in session {}, so {so}: {}",
            run.alias,
            run.session,
            said.trim()
        ),
    )
}

/// Refuse with `so` unless the host's tmux says, now, that nothing goes on in `run`'s session.
fn refuse_going_on(run: &RemoteRun, ssh: &Ssh, so: &str) -> Result<()> {
    // The colon makes it a session: without one tmux looks for a window of that name first.
    let session = format!("={}:", run.session);
    let words = [
        "tmux",
        "list-panes",
        "-s",
        "-t",
        &session,
        "-F",
        "#{pane_dead}",
    ];
    let panes = ssh
        .output(&run.alias, &words)
        .map_err(|e| not_said(run, &e.message, so))?;
    let said = String::from_utf8_lossy(&panes.stderr);
    if !panes.status.success() {
        return match session_gone(&said) {
            true => Ok(()),
            false => Err(not_said(run, &said, so)),
        };
    }
    // Only a pane tmux calls dead has nothing in it, and a listing of none says nothing.
    let listed = String::from_utf8_lossy(&panes.stdout);
    if listed.lines().any(|pane| pane == "0") {
        return Err(still_going(run, so));
    }
    match !listed.is_empty() && listed.lines().all(|pane| pane == "1") {
        true => Ok(()),
        false => Err(not_said(run, &format!("it answered {listed:?}"), so)),
    }
}

/// Keep `report` as what the host said of `run`, unless the Task has been launched again since
/// `run` was read: the report is then another run's, and is dropped.
fn hear(board: &Board, task: &tervin_core::TaskId, run: &RemoteRun, report: Report) -> Result<()> {
    // Held over the read, so a launch clears either this report or nothing.
    let mut heard = HEARD.lock();
    let current = board.remote_run(task)?;
    if current
        .as_ref()
        .is_some_and(|now| now.session == run.session && report.overtaken(now))
    {
        return Err(CommandError::new(
            "run_seen_since",
            format!(
                "This run was seen going on on {} while Tervin was reaching it, so what was heard \
                 of its end is not kept. Press Reconnect again.",
                run.alias
            ),
        ));
    }
    if current
        .is_none_or(|now| (now.alias, now.session) != (run.alias.clone(), run.session.clone()))
    {
        return Err(CommandError::new(
            "run_replaced",
            format!(
                "This Task was launched again while Tervin was reaching its earlier run on {}, \
                 so what was heard of that run is not kept.",
                run.alias
            ),
        ));
    }
    heard.insert(task.clone(), report);
    Ok(())
}

/// The card's remote lines for `task`, or `None` for a Task on this machine.
pub fn card(
    board: &Board,
    task: &Task,
) -> std::result::Result<Option<RemoteCard>, tervin_work::WorkError> {
    let Some(run) = board.remote_run(&task.id)? else {
        return Ok(None);
    };
    let mut report = heard_of(&task.id, &run);
    if let (Some(offer), Some(why)) = (
        report.as_mut().and_then(|report| report.resume.as_mut()),
        resume_refusal(task, &run),
    ) {
        offer.available = false;
        offer.note = Some(why);
    }
    let reach = match &report {
        Some(report) => report.sentence.clone(),
        None => match run.last_seen_at {
            // Seen running and not heard of since: the Task is still where a run is.
            Some(since) if task.status == tervin_work::status::TaskStatus::InProgress => {
                tervin_core::Reach::OutOfReach { since }
                    .sentence(&run.alias)
                    .unwrap_or_default()
            }
            // A launch whose answer never came: only one the host answered has a time.
            None if task.status == tervin_work::status::TaskStatus::InProgress => format!(
                "Tervin could not confirm that the agent started on {}; press Reconnect to ask it",
                run.alias
            ),
            _ => format!("Tervin is not connected to {}", run.alias),
        },
    };
    Ok(Some(RemoteCard {
        moved: moving::card(&task.id, &run.session),
        alias: run.alias,
        worktree: run.worktree,
        session: run.session,
        gate: NOT_GATED.to_string(),
        reach,
        heard: report.as_ref().map(|r| r.heard),
        resume: report.and_then(|r| r.resume),
    }))
}

/// Why `run` is not the run of the launch that holds `task`, or `None`. A launch claims the Task
/// before it replaces the run the board names, and one that is refused puts that run back before it
/// lets the claim go.
fn replaced(task: &Task, run: &RemoteRun) -> Option<String> {
    let thread = task.thread_id.as_ref()?;
    (!run.session.ends_with(&session_tail(thread))).then(|| {
        format!(
            "This Task was launched again, so its run on {} no longer holds it.",
            run.alias
        )
    })
}

/// Why a Task's earlier `run` is not resumed, or `None`.
fn resume_refusal(task: &Task, run: &RemoteRun) -> Option<String> {
    let alias = &run.alias;
    if let Some(why) = replaced(task, run) {
        return Some(why);
    }
    if let Some(local) = &task.worktree {
        return Some(fetched_already(alias, local));
    }
    // Sent back, so an earlier session of it on this machine may go on, beside this one (#844).
    task.thread_id.is_none().then(|| {
        format!(
            "This Task was sent back, so its run on {alias} no longer holds it. Launch the Task again."
        )
    })
}

/// Why a run whose branch is here is not resumed there.
fn fetched_already(alias: &str, local: &str) -> String {
    format!(
        "This run's branch was fetched to {local}, and a branch is fetched once, so what a resumed \
         agent commits on {alias} would not reach Review. Send the Task back and launch it again."
    )
}

/// A fetched Task, and what the fetch left on the host.
#[derive(Debug, Clone, Serialize)]
pub struct Fetched {
    #[serde(flatten)]
    pub task: Task,
    /// The files there that no commit holds, or that Tervin could not read whether there are any.
    pub left: Option<String>,
}

/// The paths in `git status --porcelain`'s answer, for a sentence.
fn named(status: &str) -> String {
    // Enough to recognise the work by; a build directory can list thousands.
    const SHOWN: usize = 20;
    let files: Vec<&str> = status
        .lines()
        .map(|line| line.get(3..).unwrap_or(line))
        .collect();
    let more = files.len().saturating_sub(SHOWN);
    let shown = files[..files.len() - more].join(", ");
    match more {
        0 => shown,
        more => format!("{shown} and {more} more"),
    }
}

/// What tmux says of a session it does not have, which is an answer; anything else is not one. By
/// line and by tmux's whole sentence, because a host's banner arrives on the same stream.
fn session_gone(said: &str) -> bool {
    said.lines().map(str::trim).any(|line| {
        line.contains("can't find session: ")
            || line.contains("no server running on ")
            || line.ends_with("no sessions")
    })
}

/// Fetch a run's branch from its host into this repository, in a worktree of its own, so
/// review, diff and verdict proceed as they do for a local launch (US4). Only once tmux on
/// this process's last connection listed the run as ended or its session as gone: a live
/// run is still writing. Through the person's own `ssh`, with the environment cleared as
/// for every other connection to a host. Blocking.
pub fn fetch(
    board: &Board,
    git: &git_service::GitService,
    root: &Path,
    worktrees: &Path,
    task: &tervin_core::TaskId,
    ssh: &Ssh,
) -> Result<Fetched> {
    let (held, run, current) = hold_run(
        board,
        task,
        |alias| format!("fetching this Task's branch from {alias}"),
        |current, run| {
            if current.thread_id.is_none() {
                return Some(CommandError::new(
                    "no_claim",
                    "This Task holds no launch claim.",
                ));
            }
            if let Some(why) = replaced(current, run) {
                return Some(CommandError::new("run_replaced", why));
            }
            let local = current.worktree.as_deref().filter(|w| !w.is_empty())?;
            Some(CommandError::new(
                "fetched",
                format!("This run's branch was already fetched to {local}."),
            ))
        },
    )?;
    check_host_key(&run, ssh)?;
    let alias = &run.alias;
    let report = heard_of(task, &run);
    let heard = report.as_ref().map(|r| r.heard);
    if !matches!(heard, Some(Heard::Ended | Heard::Missing)) {
        return Err(CommandError::new(
            "fetch_unheard",
            format!(
                "Fetch once tmux on {alias} has listed this run as ended or its session as gone; \
                 press Reconnect to ask it."
            ),
        ));
    }
    let branch = current
        .branch
        .clone()
        .ok_or_else(|| CommandError::new("no_branch", "This Task records no branch."))?;
    // The path crosses as git's own upload-pack argument, read by the host's login shell.
    session_manager::tmux_control::host_argv(alias, None, &[std::ffi::OsStr::new(&run.worktree)])
        .map_err(|e| CommandError::new("host_refused", e))?;
    let repo = git.repo_root(root).ok_or_else(|| {
        CommandError::new("not_a_repository", "This project has no Git repository.")
    })?;
    let mut env = ssh_env(std::env::vars_os());
    // The same terms as `host_argv`: a key the config would accept unseen is not one to fetch by.
    let mut through = "ssh -o StrictHostKeyChecking=yes -o ConnectTimeout=10 \
                       -o ServerAliveInterval=15 -o ServerAliveCountMax=4"
        .to_string();
    if let Some(config) = &ssh.config {
        through.push_str(&format!(" -F {}", sh_quote(&config.display().to_string())));
    }
    env.push(("GIT_SSH_COMMAND".into(), through.into()));
    // Asked now: another Tervin can have resumed it since this one heard it end.
    refuse_going_on(&run, ssh, "its branch was not fetched").inspect_err(|e| {
        if let Some(report) = report.as_ref().filter(|_| e.code == "host_running") {
            unhear(task, report);
        }
    })?;
    let limit = ssh.wait.unwrap_or(FETCH_LIMIT);
    let sha = git
        .fetch_from_host(&repo, alias, &run.worktree, &branch, &env, limit)
        .map_err(|e| {
            let why = match e {
                // The fetch, and not the `rev-parse` on this machine that follows it.
                git_service::GitError::TimedOut { limit: ran, .. } if ran == limit => {
                    stopped_waiting(alias, limit)
                }
                e => e.to_string(),
            };
            CommandError::new(
                "host_fetch",
                format!("The branch {branch} could not be fetched from {alias}: {why}"),
            )
        })?;
    let thread = current
        .thread_id
        .clone()
        .ok_or_else(|| CommandError::new("no_claim", "This Task holds no launch claim."))?;
    let checkout = git
        .add_worktree_from(&repo, &worktrees.join(thread.as_str()), &branch, &sha)
        .map_err(|e| CommandError::new("git", e))?;
    // That column alone: the fetch takes as long as the network does, and an edit made since the
    // Task was read stands.
    let task = board.set_fetched_worktree(task, &thread, &checkout.path, tervin_core::now())?;
    // What is left is only a sentence for the person, and no verdict waits on the host for it.
    drop(held);
    let status = ssh.output(
        alias,
        &["git", "-C", &run.worktree, "status", "--porcelain"],
    );
    let left = match status {
        Ok(out) if out.status.success() => {
            let dirty = String::from_utf8_lossy(&out.stdout);
            (!dirty.trim().is_empty()).then(|| {
                format!(
                    "Files on {alias} in {} that no commit holds were not fetched: {}.",
                    run.worktree,
                    named(dirty.trim_end())
                )
            })
        }
        other => Some(format!(
            "Tervin could not read whether files that no commit holds are left on {alias} in {}: {}",
            run.worktree,
            match other {
                Ok(out) => String::from_utf8_lossy(&out.stderr).trim().to_string(),
                Err(e) => e.message,
            }
        )),
    };
    Ok(Fetched { task, left })
}

/// What every path that lands a Task's merge does about its host: nothing for a Task on this
/// machine, else [`remove_after_merge`]. The caller holds the Task. Blocking.
pub fn after_merge(
    board: &Board,
    task: &tervin_core::TaskId,
    ssh: &Ssh,
    merged: impl Fn(&str) -> bool,
) -> Result<()> {
    match board.remote_run(task)? {
        Some(_) => remove_after_merge(board, task, ssh, merged),
        None => Ok(()),
    }
}

/// The host a Task's work is still on: its run was launched there and its branch not fetched.
pub fn unfetched(board: &Board, task: &Task) -> Result<Option<String>> {
    Ok(board
        .remote_run(&task.id)?
        .filter(|_| task.worktree.is_none())
        .map(|run| run.alias))
}

/// What an answer that lets go of a Task says about a run on a host: that it was not stopped,
/// and how to stop it, unless the host's tmux last listed it as ended or gone. Tervin sends no
/// kill to a host. `None` for a Task on this machine.
pub fn not_stopped(board: &Board, task: &tervin_core::TaskId) -> Result<Option<String>> {
    let Some(run) = board.remote_run(task)? else {
        return Ok(None);
    };
    let alias = &run.alias;
    let heard = heard_of(task, &run).map(|report| report.heard);
    let known = match heard {
        Some(Heard::Ended | Heard::Missing) => return Ok(None),
        Some(Heard::Live) => "Tervin last heard it live there",
        Some(Heard::Resumed) => "Tervin has not heard from it since it was resumed",
        None => "Tervin does not know whether it has ended",
    };
    Ok(Some(format!(
        "The run on {alias} was not stopped; {known}. To stop it, run this on {alias}: \
         tmux kill-session -t {}",
        sh_quote(&format!("={}", run.session))
    )))
}

/// Remove a run's worktree on its host once its merge has landed here: the Task is Done,
/// which only an approval that squashed it makes it. `git worktree remove` without
/// `--force`, after naming any uncommitted work, which stays on the host. `merged` says whether
/// what landed holds a commit; a worktree at one it does not is left too. Blocking.
pub fn remove_after_merge(
    board: &Board,
    task: &tervin_core::TaskId,
    ssh: &Ssh,
    merged: impl Fn(&str) -> bool,
) -> Result<()> {
    let run = board
        .remote_run(task)?
        .ok_or_else(|| CommandError::new("not_remote", "This Task does not run on a host."))?;
    check_host_key(&run, ssh)?;
    let alias = &run.alias;
    let current = board
        .task(task)?
        .ok_or_else(|| CommandError::new("task_not_found", "The Task is gone."))?;
    if current.status != tervin_work::status::TaskStatus::Done {
        return Err(CommandError::new(
            "not_merged",
            format!(
                "The worktree on {alias} is removed only after the merge has landed here; \
                 this Task is not Done."
            ),
        ));
    }
    let left = format!("The worktree {} is left on {alias}", run.worktree);
    let ask = |words: &[&str]| {
        ssh.output(alias, words)
            .map_err(|e| CommandError::new(&e.code, format!("{left}: {}", e.message)))
    };
    // A pane still running there, a resumed agent say, is working in that worktree.
    refuse_going_on(
        &run,
        ssh,
        &format!("the worktree {} is left there", run.worktree),
    )?;
    // Work committed there after the fetch, or on another branch, never came here.
    let head = ask(&["git", "-C", &run.worktree, "rev-parse", "--verify", "HEAD"])?;
    let commit = String::from_utf8_lossy(&head.stdout).trim().to_string();
    if !head.status.success() || !merged(&commit) {
        let at = if commit.is_empty() {
            String::from_utf8_lossy(&head.stderr).trim().to_string()
        } else {
            format!("it is at {commit}")
        };
        return Err(CommandError::new(
            "host_ahead",
            format!(
                "The worktree {} on {alias} is not at a commit the merge holds, so it is left \
                 there: {at}.",
                run.worktree
            ),
        ));
    }
    // Ignored files too: `git worktree remove` deletes those without `--force`.
    let status = ask(&[
        "git",
        "-C",
        &run.worktree,
        "status",
        "--porcelain",
        "--ignored",
    ])?;
    if !status.status.success() {
        return Err(CommandError::new(
            "host_unreached",
            format!(
                "git on {alias} could not read {}: {}",
                run.worktree,
                String::from_utf8_lossy(&status.stderr).trim()
            ),
        ));
    }
    let dirty = String::from_utf8_lossy(&status.stdout);
    let dirty = dirty.trim_end();
    if !dirty.is_empty() {
        return Err(CommandError::new(
            "host_uncommitted",
            format!(
                "Uncommitted or ignored files on {alias} in {} are not in the merge, so the \
                 worktree is left there: {}.",
                run.worktree,
                named(dirty)
            ),
        ));
    }
    // Asked to go, so an answer that never came does not say it is left.
    let removed = ssh
        .output(
            alias,
            &["git", "-C", &run.repo, "worktree", "remove", &run.worktree],
        )
        .map_err(|e| {
            CommandError::new(
                &e.code,
                format!(
                    "Tervin does not know whether the worktree {} was removed: {}",
                    run.worktree, e.message
                ),
            )
        })?;
    if !removed.status.success() {
        return Err(CommandError::new(
            "host_worktree",
            format!(
                "The worktree {} on {alias} was left there: {}",
                run.worktree,
                String::from_utf8_lossy(&removed.stderr).trim()
            ),
        ));
    }
    Ok(())
}

/// Refuse before the first connection to `run`'s host unless this machine still holds, for the
/// alias, one of the keys recorded at launch. One and not all: `ssh` learns a host's other keys as
/// it goes (`UpdateHostKeys`), and drops one the host retired.
fn check_host_key(run: &RemoteRun, ssh: &Ssh) -> Result<()> {
    let recorded = run.host_key_fingerprint.as_deref();
    still_that_host(&run.alias, recorded, "this Task launched", ssh)
}

/// Refuse unless this machine holds for `alias` one of the keys `recorded` when `then`.
fn still_that_host(alias: &str, recorded: Option<&str>, then: &str, ssh: &Ssh) -> Result<()> {
    let Some(recorded) = recorded else {
        return Err(CommandError::new(
            "host_key_unrecorded",
            format!(
                "No host key for {alias} was recorded when {then}, so Tervin cannot \
                 check that {alias} is still that machine, and did not connect."
            ),
        ));
    };
    let now = host_key(alias, ssh)?;
    // Not `split`, whose answer for no key at all is one empty key, the same as another's.
    let held: Vec<&str> = now
        .as_deref()
        .unwrap_or_default()
        .split_whitespace()
        .collect();
    if !recorded.split_whitespace().any(|key| held.contains(&key)) {
        return Err(CommandError::new(
            "host_key_changed",
            format!(
                "The host key this machine holds for {alias} ({}) is not one recorded when \
                 {then} there ({recorded}). Tervin did not connect. If {alias} was \
                 rebuilt or now names another machine, check it before trusting it.",
                now.as_deref().unwrap_or("none")
            ),
        ));
    }
    Ok(())
}

/// What a press of Reconnect found.
#[derive(Debug, Clone, Serialize)]
pub struct Reconnected {
    pub heard: Heard,
    /// The card's sentence for it, in tmux's terms.
    pub report: String,
    /// The session as the window draws it, where tmux listed one.
    pub attached: Option<crate::tmux_cc::AttachedSession>,
}

/// Reconnect to `task`'s run on its host: one press, one host. The host key is compared
/// with the one recorded at launch before anything is sent; then the worktree is checked
/// with `test -d`, and the session is attached in control mode through `ssh`, where
/// `list-panes` says whether its process is alive or what status tmux recorded. "Live" is
/// said only from that listing; a session tmux does not list is missing, never an exit.
/// Blocking.
pub fn reconnect(
    board: &std::sync::Arc<Board>,
    cc: &crate::tmux_cc::TmuxCc,
    task: &tervin_core::TaskId,
    ssh: &Ssh,
    cols: u16,
    rows: u16,
    events: crate::tmux_cc::CcEventSink,
) -> Result<Reconnected> {
    let run = board
        .remote_run(task)?
        .ok_or_else(|| CommandError::new("not_remote", "This Task does not run on a host."))?;
    let alias = run.alias.clone();
    let asked = tervin_core::now();
    check_host_key(&run, ssh)?;
    // The worktree first: a session can outlive it, and nothing here recreates it.
    let out = ssh.output(&alias, &["test", "-d", &run.worktree])?;
    let worktree_gone = match out.status.code() {
        Some(0) => false,
        Some(1) => true,
        _ => {
            return Err(CommandError::new(
                "host_unreached",
                format!(
                    "Tervin could not reach {alias}: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ),
            ))
        }
    };
    let missing_tree = worktree_gone.then(|| {
        format!(
            "the worktree {} is no longer on {alias}; Tervin did not recreate it",
            run.worktree
        )
    });
    let wrapped: crate::tmux_cc::CcEventSink = {
        let board = std::sync::Arc::clone(board);
        let task = task.clone();
        let session = run.session.clone();
        std::sync::Arc::new(move |event| {
            if let crate::tmux_cc::CcEvent::Ended {
                connection_id,
                last_heard_at,
                ..
            } = &event
            {
                let mut heard = HEARD.lock();
                // Only a run heard alive was last seen running, and the card goes back to
                // reach; an ended or missing report stays, since tmux said it.
                if heard.get(&task).is_some_and(|r| {
                    r.connection.as_deref() == Some(connection_id) && r.heard == Heard::Live
                }) {
                    heard.remove(&task);
                    // Refused where another Tervin launched the Task again: this is not its run.
                    let _ = board.set_task_last_seen(&task, &session, *last_heard_at);
                }
            }
            events(event);
        })
    };
    let attach = session_manager::tmux_control::Attach {
        session: run.session.clone(),
        via: Some(alias.clone()),
        ssh_config: ssh.config.clone(),
        own: ssh.own,
        ..Default::default()
    };
    let attached = match cc.attach_with(attach, cols, rows, wrapped) {
        Ok(attached) => attached,
        Err(e) => {
            let said = e.to_string();
            if !session_gone(&said) {
                return Err(CommandError::new(
                    "host_unreached",
                    format!("Tervin could not reach {alias}: {said}"),
                ));
            }
            let sentence = [
                Some(match run.last_seen_at {
                    Some(_) => format!("the session is no longer on {alias}; no exit was observed"),
                    None => format!(
                        "tmux on {alias} does not list the session, and Tervin could not confirm \
                         that the agent started there; no exit was observed"
                    ),
                }),
                missing_tree,
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("; ");
            hear(
                board,
                task,
                &run,
                Report {
                    session: run.session.clone(),
                    heard: Heard::Missing,
                    asked,
                    seen: run.last_seen_at,
                    sentence: sentence.clone(),
                    connection: None,
                    resume: None,
                },
            )?;
            return Ok(Reconnected {
                heard: Heard::Missing,
                report: sentence,
                attached: None,
            });
        }
    };
    let (heard, mut sentence, now) = listed(cc, &attached, &alias, &run.session)?;
    if let Some(tree) = missing_tree {
        sentence = format!("{sentence}; {tree}");
    }
    let report = Report {
        session: run.session.clone(),
        heard,
        asked,
        seen: run.last_seen_at,
        sentence: sentence.clone(),
        connection: Some(attached.connection_id.clone()),
        resume: None,
    };
    let settled = hear(board, task, &run, report.clone()).and_then(|()| {
        match heard {
            Heard::Live => board.set_task_last_seen(task, &run.session, now)?,
            // The run is over by tmux's record, so the Task moves as a finished run does.
            Heard::Ended => {
                let tool = format!("tmux on {alias}");
                let actor = tervin_work::MoveActor::External { tool };
                board.end_host_run(task, &run, asked, &actor, &sentence, now)?;
            }
            _ => {}
        }
        Ok(())
    });
    // Nobody is given this connection, and an attached client nobody sees keeps a paused run going.
    if let Err(e) = settled {
        unhear(task, &report);
        let _ = cc.detach(&attached.connection_id);
        return Err(e);
    }
    Ok(Reconnected {
        heard,
        report: sentence,
        attached: Some(attached),
    })
}

/// What the host's tmux says of `session` on a connection just made to it, in a sentence, with the
/// connection set to replay tmux's history from there. An answer that cannot be read ends the
/// connection. Also the time it was asked.
fn listed(
    cc: &crate::tmux_cc::TmuxCc,
    attached: &crate::tmux_cc::AttachedSession,
    alias: &str,
    session: &str,
) -> Result<(Heard, String, tervin_core::Timestamp)> {
    let listed = cc.command(
        &attached.connection_id,
        &format!(
            // Separated, because tmux leaves the status and the signal empty where they do not apply.
            // Every window's: a resume runs in one of its own, and the person can look at another.
            "list-panes -s -t ={}: -F \"#{{pane_dead}}|#{{history_size}}|#{{history_limit}}|#{{pane_dead_status}}|#{{pane_dead_signal}}|#{{window_active}}\"",
            session
        ),
    );
    let listed = match listed {
        Ok(reply) => reply.text().to_string(),
        Err(e) => {
            let _ = cc.detach(&attached.connection_id);
            return Err(CommandError::new(
                "host_unreached",
                format!("tmux on {alias} did not list the session: {e}"),
            ));
        }
    };
    // A row that is not the six fields asked for is not tmux's answer. One over the most drawn is
    // enough to refuse a listing by.
    let panes: Option<Vec<Vec<&str>>> = listed
        .trim()
        .lines()
        .take(crate::tmux_cc::HOST_PANES + 1)
        .map(|line| {
            let fields: Vec<&str> = line.trim().splitn(7, '|').collect();
            (fields.len() == 6).then_some(fields)
        })
        .collect();
    let panes = panes
        .filter(|panes| panes.len() <= crate::tmux_cc::HOST_PANES)
        .unwrap_or_default();
    // A pane with a process is the run going on; with none, the newest window's is how it ended.
    let fields = panes
        .iter()
        .find(|pane| pane.first() == Some(&"0"))
        .or(panes.last())
        .cloned()
        .unwrap_or_default();
    let number = |of: &[&str], i: usize| of.get(i).and_then(|f| f.parse::<u64>().ok());
    let now = tervin_core::now();
    // tmux's own word for the signal, a number or a name by version.
    let signal = fields.get(4).copied().filter(|f| !f.is_empty());
    let (heard, sentence) = match (fields.first(), number(&fields, 3), signal) {
        (Some(&"1"), Some(status), _) => (
            Heard::Ended,
            format!("ended on {alias} with status {status}, as tmux recorded it"),
        ),
        (Some(&"1"), None, Some(signal)) => (
            Heard::Ended,
            format!("ended on {alias} by signal {signal}, as tmux recorded it"),
        ),
        // tmux before 3.3 names no signal, and 3.4 on Ubuntu can miss that the process ended until
        // another of its own does. The pane is dead all the same.
        (Some(&"1"), None, None) => (
            Heard::Ended,
            format!("ended on {alias}; tmux recorded neither a status nor a signal"),
        ),
        // Dated, because the card keeps it for as long as the connection stays open.
        (Some(&"0"), _, _) => (
            Heard::Live,
            format!(
                "live on {alias} when Tervin asked at {} (this machine's clock)",
                now.as_jiff().strftime("%Y-%m-%d %H:%M UTC")
            ),
        ),
        _ => {
            let _ = cc.detach(&attached.connection_id);
            return Err(CommandError::new(
                "host_unreached",
                format!(
                    "tmux on {alias} answered the listing with {:?}",
                    listed.chars().take(200).collect::<String>()
                ),
            ));
        }
    };
    // What is replayed is the window on show.
    let drawn = panes.iter().find(|pane| pane.get(5) == Some(&"1"));
    let drawn = drawn.map_or(&[][..], Vec::as_slice);
    let gap = match (number(drawn, 1), number(drawn, 2)) {
        (Some(size), Some(limit)) if limit > 0 && size >= limit => Some(format!(
            "[earlier output went past tmux's history of {limit} lines on {alias} and is not \
             shown]"
        )),
        _ => None,
    };
    cc.set_replay(
        &attached.connection_id,
        crate::tmux_cc::Replay {
            gap,
            marker: format!("[replayed from tmux's history on {alias}; live from here]"),
        },
    );
    Ok((heard, sentence, now))
}

/// How to reach a host. Tests point `config` at the sshd fixture's; the product leaves it
/// `None`, so `ssh` reads the person's own config.
#[derive(Debug, Clone, Default)]
pub struct Ssh {
    pub config: Option<PathBuf>,
    /// How long to wait for the host in place of [`HOST_LIMIT`] and [`FETCH_LIMIT`]: tests, and [`sessions`].
    pub wait: Option<Duration>,
    /// A connection of its own that forwards nothing, as a kept shell's is ([`shell`]).
    pub own: bool,
}

/// How long a program on a host may take to answer, a launch included, before Tervin stops waiting
/// and lets the Task go (#884). `ssh` itself gives up on a host that is gone within a minute; this
/// is for one that is there while its `git` or `tmux` hangs. As long as `git-service` gives a `git`
/// on this machine, because a checkout of a large repository is slow and is not stalled.
const HOST_LIMIT: Duration = Duration::from_secs(5 * 60);

/// The same for a `git fetch`, which moves what the agent committed: half an hour is about 3 GB at
/// 2 MB/s. A fetch that is stopped starts from nothing the next time, so this errs long.
const FETCH_LIMIT: Duration = Duration::from_secs(30 * 60);

/// How long a read on this Mac of how a host is reached may take. It opens no connection, so what is
/// slow in it is a `Match exec` of the person's, which may ask a network whether it is there.
const CONFIG_LIMIT: Duration = Duration::from_secs(30);

/// What a wait that ran out says: what Tervin did, and nothing about what the host did.
fn stopped_waiting(alias: &str, limit: Duration) -> String {
    let after = match limit.as_secs() {
        seconds if seconds < 60 => format!("{seconds} seconds"),
        seconds => format!("{} minutes", seconds / 60),
    };
    format!(
        "Tervin stopped waiting for {alias} after {after} without an answer; what it asked for may \
         still be going on there"
    )
}

impl Ssh {
    fn command(&self, alias: &str, words: &[&str]) -> Result<Command> {
        host_command(alias, self.config.as_deref(), words, self.own)
            .map_err(|e| CommandError::new("host_refused", e))
    }

    /// What `words` answered on the host, waited for no longer than [`HOST_LIMIT`].
    fn output(&self, alias: &str, words: &[&str]) -> Result<Output> {
        self.output_from(alias, words, Stdio::null())
    }

    /// [`Ssh::output`], with `stdin` for the program on the host to read.
    fn output_from(&self, alias: &str, words: &[&str], stdin: Stdio) -> Result<Output> {
        let mut command = self.command(alias, words)?;
        command.stdin(stdin);
        let limit = self.wait.unwrap_or(HOST_LIMIT);
        let listed = asked(Feature::HostWork, "ssh", To::Alias(alias));
        match binaries::run_bounded_whole(&mut command, limit) {
            Ok((status, stdout, stderr)) => Ok(Output {
                status,
                stdout,
                stderr,
            }),
            Err(RunFailure::NotStarted(why)) => {
                listed.ended(Ended::NoConnection);
                Err(CommandError::new("host_unreached", why))
            }
            Err(RunFailure::TimedOut | RunFailure::Overflow { .. }) => Err(CommandError::new(
                "host_unreached",
                stopped_waiting(alias, limit),
            )),
        }
    }
}

/// Flags that turn off a host CLI's own permission prompts, which are the only gate on a
/// host (FR-008): Claude Code's and Codex's, by their documented spellings.
const UNPROMPTED: &[&str] = &[
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--dangerously-bypass-approvals-and-sandbox",
    "--yolo",
    "-y",
    "--allow-all-tools",
    "--allow-all",
    // Codex answers its own requests.
    "--approve-for-me",
    // These grant what the prompt would have asked about, in words or in a file Tervin does not
    // read.
    "--settings",
    "--allowedTools",
    "--allowed-tools",
    "--allow-tool",
];

/// Flags whose value turns the prompts off: Gemini's approval mode and Codex's approval policy.
const UNPROMPTED_VALUES: &[(&str, &str)] = &[
    ("--approval-mode", "yolo"),
    ("--ask-for-approval", "never"),
    ("-a", "never"),
];

/// Why a Muse profile may not run on a host, whatever its arguments: `muse` with no profile named
/// starts on `:auto-review` (spec 003 research R11).
pub const MUSE_ANSWERS_ITSELF: &str = "On a host an agent's own permission prompts are the only \
    gate while Tervin is not connected, and Muse Code's default lets an AI answer them instead of \
    you, so it cannot launch there. Launch it on this machine.";

/// Why a launch with these arguments may not run on a host, or `None`.
pub fn unprompted(args: &[String], permission_mode: Option<&str>) -> Option<String> {
    let bypass = |mode: &str| mode == "bypassPermissions";
    // `-c approval_policy=never`, in any TOML spelling: quoted, in a profile's key, or in an
    // inline table. One that only names both words is refused too, which is the safe mistake.
    let never = |config: &str| config.contains("approval_policy") && config.contains("never");
    let named = args
        .iter()
        .enumerate()
        .find_map(|(i, arg)| {
            // A short flag's value can be attached: `-anever`, `-a=never`.
            let attached = ["-a", "-c", "-y"].iter().find_map(|flag| {
                let value = arg.strip_prefix(flag).filter(|value| !value.is_empty())?;
                Some((*flag, value.strip_prefix('=').unwrap_or(value)))
            });
            let (flag, inline) = match (attached, arg.split_once('=')) {
                (Some((flag, value)), _) => (flag, Some(value)),
                (None, Some((flag, value))) if flag.starts_with("--") => (flag, Some(value)),
                _ => (arg.as_str(), None),
            };
            if UNPROMPTED.contains(&flag) {
                return Some(arg.clone());
            }
            let value = inline.or_else(|| args.get(i + 1).map(String::as_str))?;
            let shown = || match inline {
                Some(_) => arg.clone(),
                None => format!("{arg} {value}"),
            };
            let off = match flag {
                "--permission-mode" => bypass(value),
                "-c" | "--config" => never(value),
                _ => UNPROMPTED_VALUES.contains(&(flag, value)),
            };
            off.then(shown)
        })
        .or_else(|| {
            permission_mode
                .filter(|mode| bypass(mode))
                .map(|mode| format!("permission mode {mode}"))
        })?;
    Some(format!(
        "This profile turns off, or can turn off, the agent's own permission prompts ({named}). \
         On a host they are the only gate while Tervin is not connected, so it cannot launch there."
    ))
}

/// The words `runtime_id`'s CLI takes an effort in, as its launch on this machine passes them,
/// or why it cannot be passed on a host.
pub fn effort_words(runtime_id: &str, effort: &str) -> std::result::Result<Vec<String>, String> {
    if !agent_runtime::runtime::is_effort_token(effort) {
        return Err("This effort is not one word a launch flag can carry. Choose another.".into());
    }
    match runtime_id {
        "claude-code" => Ok(vec!["--effort".into(), effort.into()]),
        "codex" => Ok(vec![
            "-c".into(),
            format!("model_reasoning_effort={effort}"),
        ]),
        _ => Err(
            "Tervin does not know how this profile's CLI takes an effort on a host, so it would \
             not be sent. Leave the effort at its default, or launch it on this machine."
                .into(),
        ),
    }
}

/// The words that give `mode`, a profile's permission mode, to `runtime_id`'s CLI, as its launch
/// on this machine does, or why it cannot be given there.
pub fn mode_words(
    runtime_id: &str,
    mode: Option<&str>,
) -> std::result::Result<Vec<String>, String> {
    match mode.map(str::trim).filter(|mode| !mode.is_empty()) {
        None => Ok(Vec::new()),
        Some(mode) if runtime_id == "claude-code" => {
            Ok(vec!["--permission-mode".into(), mode.into()])
        }
        Some(mode) => Err(format!(
            "This profile sets the permission mode {mode}, which Tervin can pass on a host only to \
             Claude Code, so it would not be sent. Take it off the profile, or launch it on this \
             machine."
        )),
    }
}

/// Why a Task held to this Role's permission level or tool set, or to a token limit, may not
/// run on a host.
pub fn unheld(role: Option<&tervin_work::Role>, limited: bool) -> Option<&'static str> {
    if role.is_some_and(|role| role.permission != tervin_core::PermissionLevel::AsRules) {
        Some(
            "This Role asks or only plans, and Tervin has no gate on a host to hold the agent to \
             it there. Launch it on this machine, or choose another Role.",
        )
    } else if role.is_some_and(|role| {
        tervin_core::ToolKind::ALL
            .iter()
            .any(|kind| !role.tools.contains(kind))
    }) {
        Some(
            "This Role lacks some tools, and Tervin has no gate on a host to keep the agent from \
             them there. Launch it on this machine, or choose another Role.",
        )
    } else if limited {
        Some(
            "This Task has a token limit, and Tervin has no gate on a host to hold the agent to \
             it there. Launch it on this machine, or take the limit off.",
        )
    } else {
        None
    }
}

/// A name's letters, digits and `-`, in lower case.
fn plain(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect::<String>()
        .to_lowercase()
}

/// What a session's name ends in, which says whose launch made it.
fn session_tail(thread: &ThreadId) -> String {
    let thread = plain(thread.as_str());
    format!("-{}", &thread[thread.len().saturating_sub(8)..])
}

/// The tmux session name for a launch: letters, digits and `-` only, so it means the same
/// to tmux, to `sh` and to a login shell, and never contains tmux's `.` or `:`.
fn session_name(task_key: &str, thread: &ThreadId) -> String {
    format!("tervin-{}{}", plain(task_key), session_tail(thread))
}

/// Why what a launch would send may not be: `sh` drops a NUL as it reads, so a line that is not
/// the heredoc's delimiter here can be it there, and the prompt's next line would run.
pub fn unsendable(shown: &HostPreview) -> Option<&'static str> {
    shown.stdin.contains('\0').then_some(
        "What this launch would send holds a NUL character, which the host's sh drops, so part of \
         the prompt could run there as a command. Take it out of the Task, its criteria, the \
         review note, the Role or the profile, then launch again.",
    )
}

/// The heredoc delimiter: a line the prompt does not contain, so the prompt ends where it does.
fn delimiter(prompt: &str) -> String {
    let mut delim = "TERVIN_PROMPT_END".to_string();
    while prompt.lines().any(|line| line == delim) {
        delim.push('_');
    }
    delim
}

/// One word of a command tmux is given, quoted for the `sh` that gives it: tmux takes an argument
/// ending in `;` as the end of its command, unless a backslash stands before it.
fn tmux_word(word: &str) -> String {
    match word.strip_suffix(';') {
        Some(rest) => sh_quote(&format!("{rest}\\;")),
        None => sh_quote(word),
    }
}

/// `path` as tmux's `-c` takes it: tmux expands formats there, and `#(...)` in one is a command.
fn tmux_dir(path: &str) -> String {
    sh_quote(&path.replace('#', "##"))
}

/// The agent's command name on the host: the profile binary's last component, which the
/// host's own `PATH` resolves.
fn cli_name(binary: &str) -> Result<&str> {
    Path::new(binary)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| CommandError::new("host_cli", "This profile names no agent binary."))
}

/// Put before a program in a pane's `sh -c`: where its `PATH` does not have it, `~/.local/bin` goes at
/// the end of that `PATH`. Claude Code's installer puts `claude` there, and on Ubuntu only a login
/// shell's start files add that folder, which a command sent by `ssh` does not read.
const LOCAL_BIN: &str = "command -v \"$1\" >/dev/null 2>&1 || PATH=$PATH:$HOME/.local/bin; ";

/// Said above `ready`, so nothing is made: tmux before 3.0 has no `send-keys -H`, and what a person types
/// into a pane there is dropped without a word (seen on 2.6 and 2.9a).
const TMUX_TOO_OLD: &str = "case \"$(tmux -V 2>/dev/null)\" in 'tmux 0.'*|'tmux 1.'*|'tmux 2.'*) \
     echo \"tervin: old $(tmux -V)\"; exit 0;; esac\n";

fn too_old(alias: &str, said: &str) -> String {
    format!(
        "{alias} has {said}. Tervin needs tmux 3.0 or newer there: an older one drops what you type. \
         Nothing was made there.",
        said = said.trim_start_matches("old").trim()
    )
}

/// Start the CLI's own resume on the host (US5): a new tmux window in the run's session, or
/// the session again where tmux no longer lists it, in the same worktree. Only after this
/// process heard the run end or its session go, and only where the card offers it as
/// working. Tervin held none of the conversation, so the card claims only that the CLI was
/// started, in the CLI's name. One Run in the Ledger, observed and not gated. Blocking.
pub fn resume(
    board: &Board,
    ledger: &block_engine::Store,
    task: &tervin_core::TaskId,
    ssh: &Ssh,
) -> Result<Task> {
    use block_engine::run::{Actor, Gate, Outcome, Run};
    let (_held, run, _) = hold_run(
        board,
        task,
        |alias| format!("resuming this Task's run on {alias}"),
        |current, run| {
            Some(CommandError::new(
                "resume_refused",
                resume_refusal(current, run)?,
            ))
        },
    )?;
    let alias = &run.alias;
    check_host_key(&run, ssh)?;
    let report = heard_of(task, &run);
    let Some(report) = report.filter(|r| matches!(r.heard, Heard::Ended | Heard::Missing)) else {
        return Err(CommandError::new(
            "resume_unheard",
            format!(
                "Resume once tmux on {alias} has listed this run as ended or its session as \
                 gone; press Reconnect to ask it."
            ),
        ));
    };
    let offer = report.resume.clone().ok_or_else(|| {
        CommandError::new(
            "resume_unknown",
            "Tervin did not record which CLI ran this Task, so it offers no resume.",
        )
    })?;
    let words = match (offer.available, resume_words(&offer.runtime_id)) {
        (true, Some(words)) => words,
        _ => {
            return Err(CommandError::new(
                "resume_unsupported",
                offer.note.unwrap_or_default(),
            ))
        }
    };
    let cli = &offer.cli;
    // Through a `sh` that stays, as at launch, so a pause stops the CLI and not only its children.
    // It goes into the worktree itself: tmux starts a pane in the home directory where its `-c` is
    // gone, and another Tervin can remove the worktree before a slow script gets here.
    let run_it = format!("cd \"$1\" || exit 1; shift; {LOCAL_BIN}\"$@\"; exit $?");
    let argv: Vec<&str> = ["sh", "-c", &run_it, "sh", &run.worktree, cli]
        .into_iter()
        .chain(words.iter().copied())
        .collect();
    // One that was moved there goes on in its own conversation and not in the folder's latest.
    let again = moving::again(task, &run.session);
    let argv = match &again {
        Some(again) => again.iter().map(String::as_str).collect(),
        None => argv,
    };
    let quoted = |quote: fn(&str) -> String| {
        let words: Vec<String> = argv.iter().map(|word| quote(word)).collect();
        words.join(" ")
    };
    // A session tmux no longer lists is made again, with the hooks this host's setting asks for.
    let hooks = match disconnect(ledger, alias) {
        Disconnect::Pause => pause_hooks(),
        _ => String::new(),
    };
    // The host decides. tmux tests that every pane of the session is dead and starts the agent in one
    // command of one client, with no other client's between, so of two scripts however late one starts
    // an agent, and the other finds it. A session that is gone is made again under its name, which
    // tmux gives once. The name is in the test because `if-shell` takes another session where its
    // target is gone.
    let panes = "#{W:#{P:#{pane_dead}}}";
    let all_dead = format!(
        "#{{&&:#{{==:#{{session_name}},{}}},#{{?#{{m:*0*,{panes}}},0,#{{m:*1*,{panes}}}}}}}",
        run.session
    );
    let target = sh_quote(&format!("={}:", run.session));
    let start_it = format!(
        "new-window -t {target} -c {} {} ; set-option -w -t {target} remain-on-exit on ; \
         display-message -p 'tervin: launched'",
        tmux_dir(&run.worktree),
        quoted(sh_quote),
    );
    let say = format!("display-message -p -t {target} 'tervin: panes #{{session_name}} {panes}'");
    let stdin = format!(
        "echo\n\
         set -u\n\
         worktree={worktree}\n\
         start={start}\n\
         session={session}\n\
         if [ ! -d \"$worktree\" ]; then echo 'tervin: no worktree'; exit 0; fi\n\
         {READY}\
         if tmux has-session -t \"=$session\" 2>/dev/null; then\n\
         said=$(tmux if-shell -F -t \"=$session:\" {all_dead} {start_it} {say} 2>&1)\n\
         case \"$said\" in\n\
         *'tervin: launched'*) ;;\n\
         \"tervin: panes $session \"*0*) echo 'tervin: still running'; exit 0;;\n\
         *) echo \"$said\" >&2\n\
         case \"$said\" in 'tervin: panes '*) echo 'tervin: not said';; *) echo 'tervin: unsure';; esac\n\
         exit 0;;\n\
         esac\n\
         else\n\
         tmux new-session -d -s \"$session\" -c \"$start\" {argv} \\; set-option -w -t \"=$session:\" remain-on-exit on{hooks} || {{ if tmux has-session -t \"=$session\" 2>/dev/null; then echo 'tervin: unsure'; else echo 'tervin: no session'; fi; exit 0; }}\n\
         fi\n\
         echo 'tervin: launched'\n",
        all_dead = sh_quote(&all_dead),
        start_it = sh_quote(&start_it),
        say = sh_quote(&say),
        argv = quoted(tmux_word),
        worktree = sh_quote(&run.worktree),
        start = tmux_dir(&run.worktree),
        session = sh_quote(&run.session),
    );
    let shown = HostPreview {
        alias: alias.clone(),
        repo: run.repo.clone(),
        worktree: run.worktree.clone(),
        session: run.session.clone(),
        command_line: "'sh' '-s'".to_string(),
        stdin,
        crosses: Vec::new(),
        capability: capability(),
    };
    send(alias, &shown, ssh).map_err(|e| match e {
        Unsent::Refused(e) if e.code == "host_worktree" => CommandError::new(
            "host_worktree",
            format!(
                "the worktree {} is no longer on {alias}; Tervin did not recreate it",
                run.worktree
            ),
        ),
        Unsent::Refused(e) if e.code == "host_running" => {
            unhear(task, &report);
            still_going(&run, "no other agent was started")
        }
        Unsent::Refused(e) if e.code == "host_not_said" => {
            not_said(&run, &e.message, "no agent was started")
        }
        Unsent::Refused(e) => e,
        Unsent::Unsure(why) => {
            // The run that ended may be going again, so its end no longer offers a Fetch.
            HEARD.lock().insert(
                task.clone(),
                Report {
                    session: run.session.clone(),
                    heard: Heard::Resumed,
                    asked: tervin_core::now(),
                    seen: None,
                    sentence: format!("may have started {cli} on {alias}; Tervin lost the answer"),
                    connection: None,
                    resume: None,
                },
            );
            CommandError::new(
                "host_unsure",
                format!(
                    "{why} {cli} may have started there in tmux session {}. Press Reconnect to \
                     ask it.",
                    run.session
                ),
            )
        }
    })?;
    let now = tervin_core::now();
    // On the board, so a Tervin that heard this run end does not go on saying so. Always a new time,
    // which is how it tells, also where this machine's clock has been set back.
    let tick = jiff::SignedDuration::from_millis(1);
    let at = run.last_seen_at.map_or(now, |seen| now.max(seen + tick));
    let seen = board.set_task_last_seen(task, &run.session, at);
    let resumed = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: serde_json::json!({
            "kind": "task_resume", "remote": alias, "gate": NOT_GATED, "cli": cli,
            "words": words, "worktree": run.worktree, "session": run.session,
        })
        .to_string(),
        cwd: format!("{alias}:{}", run.worktree),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: now,
        ended_at: now,
        exit_code: None,
        outcome: Outcome::Ok,
        gate: Gate::Observed,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
    .caused_by(Some(task.clone()), None)
    .map_err(|refused| CommandError::new("refused_cause", refused))?;
    HEARD.lock().insert(
        task.clone(),
        Report {
            session: run.session.clone(),
            heard: Heard::Resumed,
            asked: now,
            seen: None,
            sentence: format!("started {cli} {} on {alias}", words.join(" ")),
            connection: None,
            resume: None,
        },
    );
    ledger.append_run(&resumed).map_err(|e| {
        CommandError::new(
            "launch_persistence",
            format!("{cli} was started on {alias}, but its Ledger row could not be written: {e}"),
        )
    })?;
    seen.map_err(|e| {
        CommandError::new(
            "launch_persistence",
            format!("{cli} was started on {alias}, but the board could not record it: {e}"),
        )
    })?;
    board
        .task(task)?
        .ok_or_else(|| CommandError::new("no_such_task", "That Task is no longer on the board."))
}

/// What a launch of `cli` with `args` on the host will send, composed before anything is.
#[allow(
    clippy::too_many_arguments,
    reason = "Each is a value the preview shows and the launch sends unchanged."
)]
pub fn preview(
    draft: &HostDraft,
    task_key: &str,
    thread: &ThreadId,
    branch: &str,
    sha: &str,
    binary: &str,
    args: &[String],
    model: Option<&str>,
    chosen: &[String],
    prompt: &str,
) -> Result<HostPreview> {
    let alias = draft.alias.trim();
    // The alias is refused here as `ssh` would be refused at the press, so the preview never
    // shows a launch that cannot be sent.
    session_manager::tmux_control::host_argv(alias, None, &[])
        .map_err(|e| CommandError::new("host_refused", e))?;
    let repo = draft.repo.trim().trim_end_matches('/');
    if !repo.starts_with('/') || repo.chars().any(char::is_control) {
        return Err(CommandError::new(
            "host_repo",
            "Give the repository's absolute path on the host, such as /home/you/project.",
        ));
    }
    if draft.disconnect == Disconnect::DenyOnly {
        return Err(CommandError::new(
            "disconnect_deny_only",
            disconnect_note(Disconnect::DenyOnly),
        ));
    }
    // On the session Tervin creates and no other, so the hooks die with it. The pane's own
    // process, the `sh` that waits for the agent, is left running: tmux sends SIGCONT to a
    // pane process it sees stop, so only the rest of its process group is stopped.
    let (hooks, needs) = match draft.disconnect {
        // Asked of the sh's own group, because BusyBox has a `pgrep` that knows no `-g`: the hooks
        // would then stop nothing. One that knows it complains of nothing, found or not.
        Disconnect::Pause => (
            pause_hooks(),
            "[ -z \"$(pgrep -g 0 2>&1 >/dev/null)\" ] || missing=\"$missing pgrep -g\"\n",
        ),
        _ => (String::new(), ""),
    };
    let cli = cli_name(binary)?;
    let session = session_name(task_key, thread);
    let worktree = format!("{repo}/.git/tervin-worktrees/{session}");
    // Reconnect, fetch and removal pass these paths as words on the host's command line, so a
    // path refused there is refused here, before anything is launched.
    session_manager::tmux_control::host_argv(
        alias,
        None,
        &[std::ffi::OsStr::new(repo), std::ffi::OsStr::new(&worktree)],
    )
    .map_err(|e| CommandError::new("host_repo", format!("The repository path on {alias}: {e}")))?;
    let mut argv = vec![cli.to_string()];
    argv.extend(args.iter().cloned());
    if let Some(model) = model {
        argv.extend(["--model".to_string(), model.to_string()]);
    }
    argv.extend(chosen.iter().cloned());
    let quoted_argv: Vec<String> = argv.iter().map(|w| tmux_word(w)).collect();
    let delim = delimiter(prompt);
    let stdin = format!(
        // Nothing is made on the host above `ready`, and Tervin sends the rest only once it has read
        // that word (`send`), so a connection lost before it is one that started nothing.
        // The first `echo` ends a line the host's shell startup may have left open, which would
        // otherwise run into the first thing said here.
        "echo\n\
         set -u\n\
         repo={repo}\n\
         sha={sha}\n\
         worktree={worktree}\n\
         start={start}\n\
         branch={branch}\n\
         session={session}\n\
         missing=\n\
         for b in git tmux; do command -v \"$b\" >/dev/null 2>&1 || missing=\"$missing $b\"; done\n\
         cli={cli}\n\
         command -v \"$cli\" >/dev/null 2>&1 || [ -x \"$HOME/.local/bin/$cli\" ] || missing=\"$missing $cli\"\n\
         {needs}\
         if [ -n \"$missing\" ]; then echo \"tervin: missing$missing\"; exit 0; fi\n\
         {TMUX_TOO_OLD}\
         if ! git -C \"$repo\" cat-file -e \"$sha^{{commit}}\" 2>/dev/null; then echo 'tervin: no commit'; exit 0; fi\n\
         {READY}\
         if ! git -C \"$repo\" worktree add -q -b \"$branch\" \"$worktree\" \"$sha\"; then echo 'tervin: no worktree'; exit 0; fi\n\
         prompt=\"$(git -C \"$worktree\" rev-parse --absolute-git-dir)/tervin-prompt\"\n\
         cat > \"$prompt\" <<'{delim}'\n\
         {prompt}\n\
         {delim}\n\
         if ! tmux new-session -d -s \"$session\" -c \"$start\" sh -c 'p=$1; shift; {LOCAL_BIN}\"$@\" \"$(cat \"$p\")\"; exit $?' sh \"$prompt\" {argv} \\; set-option -w -t \"=$session:\" remain-on-exit on{hooks}; then\n\
         if tmux has-session -t \"=$session\" 2>/dev/null; then echo 'tervin: unsure'; else echo 'tervin: no session'; fi\n\
         exit 0; fi\n\
         echo 'tervin: launched'\n",
        repo = sh_quote(repo),
        sha = sh_quote(sha),
        worktree = sh_quote(&worktree),
        start = tmux_dir(&worktree),
        branch = sh_quote(branch),
        session = sh_quote(&session),
        cli = sh_quote(cli),
        argv = quoted_argv.join(" "),
    );
    let crosses = vec![
        format!("To your login shell on {alias}, through your own ssh: 'sh' '-s'."),
        format!(
            "To sh on {alias}, on its standard input, the script below: the repository path, \
             the commit, the branch, the worktree path, the tmux session name, the agent's \
             command line ({}), and the prompt ({} bytes), which carries the Task's title, \
             criteria and Spec path and, where there are any, the answers recorded for it, the \
             review note, Orbit's report and the Role's instructions.",
            argv.join(" "),
            prompt.len()
        ),
        format!(
            "The script looks for {cli} on the PATH that sh has there and then in ~/.local/bin, \
             where Claude Code's installer puts it. Where it is only there, the agent runs with \
             that folder at the end of its PATH."
        ),
        format!(
            "Nothing else: no key, no environment variable, no file from this machine. The run \
             there is {NOT_GATED}. Its only gate is the CLI's own permission prompt, and Tervin \
             does not check the CLI's settings on {alias}, which can turn that off."
        ),
        format!(
            "While no one is attached, as your setting for {alias} says: {}",
            disconnect_note(draft.disconnect)
        ),
    ];
    Ok(HostPreview {
        alias: alias.to_string(),
        repo: repo.to_string(),
        worktree,
        session,
        command_line: "'sh' '-s'".to_string(),
        stdin,
        crosses,
        capability: capability(),
    })
}

/// What a program on this Mac printed about how `alias` is reached: a read of the person's ssh
/// config or of a known-hosts file. Empty where it could not start. One that has not ended by
/// [`CONFIG_LIMIT`] is a refusal, because what it would have said is not known.
fn read_here(alias: &str, command: &mut Command, ssh: &Ssh) -> Result<String> {
    let limit = ssh.wait.map_or(CONFIG_LIMIT, |wait| wait.min(CONFIG_LIMIT));
    let program = Path::new(command.get_program()).file_name();
    let program = program.unwrap_or_default().to_string_lossy().into_owned();
    match binaries::run_bounded_whole(command.stdin(Stdio::null()), limit) {
        Ok((_, stdout, _)) => Ok(String::from_utf8_lossy(&stdout).into_owned()),
        Err(RunFailure::NotStarted(_)) => Ok(String::new()),
        Err(RunFailure::TimedOut | RunFailure::Overflow { .. }) => Err(CommandError::new(
            "host_config_slow",
            format!(
                "Tervin asked {program} on this Mac how {alias} is reached and had no answer \
                 after {} seconds, so it did not connect. A Match exec line in your ssh config \
                 that does not end can cause this.",
                limit.as_secs()
            ),
        )),
    }
}

/// What `ssh -G` says it would use for `alias`: a read of the person's config that opens no
/// connection. Asked with the options and a command, as a real connection has them, because a
/// `Match sessiontype exec` can name another machine for those.
fn resolve(alias: &str, ssh: &Ssh) -> Result<String> {
    let real = ssh.command(alias, &["sh", "-s"])?;
    let mut command = Command::new(real.get_program());
    command
        .env_clear()
        .envs(ssh_env(std::env::vars_os()))
        .arg("-G")
        .args(real.get_args());
    read_here(alias, &mut command, ssh)
}

/// The first value `ssh -G` printed for `key`.
fn setting(resolved: &str, key: &str) -> Option<String> {
    resolved.lines().find_map(|line| {
        line.strip_prefix(key)
            .and_then(|rest| rest.strip_prefix(' '))
            .map(str::to_string)
    })
}

/// The host key `ssh` would check for `alias`, as this machine's known-hosts files hold it:
/// `ssh -G` and `ssh-keygen -F`, both local reads. `None` where they name none.
pub fn host_key(alias: &str, ssh: &Ssh) -> Result<Option<String>> {
    let resolved = resolve(alias, ssh)?;
    let value = |key: &str| setting(&resolved, key);
    // `HostKeyAlias` is the name ssh looks the key up under, where the config sets one.
    let name = match value("hostkeyalias").filter(|a| a != "none") {
        Some(alias) => alias,
        None => {
            let Some(name) = value("hostname") else {
                return Ok(None);
            };
            match value("port").as_deref() {
                Some("22") | None => name,
                Some(port) => format!("[{name}]:{port}"),
            }
        }
    };
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let ssh_at = tervin_core::binaries::locate("ssh");
    let Some(keygen) = ssh_at.path().map(|at| at.with_file_name("ssh-keygen")) else {
        return Ok(None);
    };
    let mut keys = Vec::new();
    let files = [value("userknownhostsfile"), value("globalknownhostsfile")];
    for file in files.iter().flatten().flat_map(|f| f.split_whitespace()) {
        let file = match (file.strip_prefix("~/"), &home) {
            (Some(rest), Some(home)) => home.join(rest),
            _ => PathBuf::from(file),
        };
        let mut command = Command::new(&keygen);
        command.args(["-l", "-F", &name, "-f"]).arg(&file);
        keys.extend(
            read_here(alias, &mut command, ssh)?
                .lines()
                .filter(|line| !line.starts_with('#'))
                .filter_map(|line| line.split_whitespace().nth(2).map(str::to_string)),
        );
    }
    keys.sort();
    keys.dedup();
    Ok((!keys.is_empty()).then(|| keys.join(" ")))
}

/// The status line the launch script printed last, if it printed one.
fn reported(stdout: &str) -> Option<&str> {
    stdout
        .lines()
        .rev()
        .find_map(|line| line.strip_prefix("tervin: "))
}

/// Launch what the preview showed on its host: one `ssh` connection carrying exactly the
/// preview's bytes, then the Task's claim, its host fields and one Ledger Run marked
/// [`NOT_GATED`]. `claimed` runs once the board names this launch, before anything is sent. Blocking.
pub fn launch(
    board: &Board,
    ledger: &block_engine::Store,
    prepared: &PreparedLaunch,
    ssh: &Ssh,
    claimed: impl FnOnce(),
) -> Result<Task> {
    use block_engine::run::{Gate, Outcome, Run};
    let view = &prepared.view;
    let shown = view
        .host
        .as_ref()
        .ok_or_else(|| CommandError::new("no_host", "This preview names no host."))?;
    if let Some(reason) = &view.launch_unmet {
        return Err(CommandError::new("launch_unmet", reason));
    }
    let alias = &shown.alias;
    // What was shown may have changed under an open preview, as for a launch on this machine.
    crate::work::answers_still_shown(board, ledger, prepared)?;
    crate::work::routing_still_consented(ledger, prepared)?;
    // Every later connection compares with this key, so a launch that cannot read one is
    // refused before anything is sent.
    let key = host_key(alias, ssh)?.ok_or_else(|| {
        CommandError::new(
            "host_key_unread",
            format!(
                "Tervin could not read a host key for {alias} from the known-hosts files your \
                 ssh config names, so it could not check later that it reaches the same machine. \
                 Connect once with ssh {alias} to record it, then launch again."
            ),
        )
    })?;
    let now = tervin_core::now();
    let intent = |error: Option<&str>| {
        serde_json::json!({
            "kind": "task_launch", "remote": alias, "gate": NOT_GATED,
            "prompt": view.prompt, "base": view.base_branch, "base_sha": view.base_sha,
            "worktree": shown.worktree, "session": shown.session, "error": error,
        })
        .to_string()
    };
    let mut run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: prepared.launched_by().clone(),
        intent: intent(None),
        cwd: format!("{alias}:{}", shown.worktree),
        // Paths on the host, so none is written where this machine's paths are read.
        repo_root: None,
        worktree: None,
        branch: Some(view.branch.clone()),
        started_at: now,
        ended_at: now,
        exit_code: None,
        outcome: Outcome::Failed,
        // Tervin saw the launch and holds nothing the agent does there.
        gate: Gate::Observed,
        thread_id: Some(prepared.thread_id.clone()),
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
    .caused_by(
        Some(prepared.task.id.clone()),
        prepared.approved_hash.clone(),
    )
    .and_then(|run| {
        run.launched_as(
            prepared.role.as_ref().map(|role| role.id.clone()),
            prepared.role.as_ref().map(|role| role.name.clone()),
        )
    })
    .map_err(|refused| CommandError::new("refused_cause", refused))?;
    // Before the claim, as a launch on this machine holds it (#786). Only until this returns: the
    // run is the host's tmux's, and any Tervin may reconnect to it.
    let _held = crate::work::hold_task(board, &prepared.task.id)?;
    // Where the run will be, before anything can start there: a Tervin that dies while the host
    // answers leaves a claim that names the host and its session.
    let mut recorded = RemoteRun {
        alias: alias.clone(),
        repo: shown.repo.clone(),
        worktree: shown.worktree.clone(),
        session: shown.session.clone(),
        host_key_fingerprint: Some(key),
        last_seen_at: None,
    };
    let sending = Sending {
        task: prepared.task.id.clone(),
        thread: prepared.thread_id.clone(),
        at: now,
        branch: view.branch.clone(),
        role: view.role_id.clone(),
        mover: prepared.mover(),
        run: recorded.clone(),
        launched: Launched {
            runtime_id: prepared.profile.runtime_id.clone(),
            cli: cli_name(&prepared.profile.binary)?.to_string(),
            alias: alias.clone(),
            session: shown.session.clone(),
        },
    };
    // By Thread: one that was cut short still has its row when another launch is tried over it.
    let sending_key = format!("{SENDING_KEY}{}", prepared.thread_id);
    let raw = serde_json::to_string(&sending).map_err(|e| CommandError::new("launch_record", e))?;
    // Before the claim, so no claim of a launch that was cut short is without it.
    ledger.kv_set(&sending_key, &raw)?;
    if let Err(e) = board.claim_task_launch(
        &prepared.task,
        &prepared.criteria,
        prepared.approved_hash.as_deref(),
        &prepared.thread_id,
        prepared.role.as_ref(),
    ) {
        forget_sending(ledger, &sending_key);
        return Err(e.into());
    }
    claimed();
    let earlier = board.remote_run(&prepared.task.id);
    let sent = (|| {
        if let Err(e) = &earlier {
            return Err(Unsent::Refused(CommandError::new("board_unreadable", e)));
        }
        let refused = |e: tervin_work::WorkError| Unsent::Refused(e.into());
        board
            .begin_host_launch(
                &prepared.task.id,
                &prepared.thread_id,
                &view.branch,
                &recorded,
            )
            .map_err(refused)?;
        // Set since the preview. The board refuses one from the line above on, and the claim asked
        // the same of a Role made stricter.
        let limited = board
            .token_use(&prepared.task.id)
            .map_err(refused)?
            .is_some_and(|tokens| tokens.limit.is_some());
        if let Some(why) = unheld(prepared.role.as_ref(), limited) {
            return Err(Unsent::Refused(CommandError::new("launch_unmet", why)));
        }
        send(alias, shown, ssh)
    })();
    run.ended_at = tervin_core::now();
    // What the host said is shown and not stored for a folder that has no project here (057, Q7).
    let not_kept = self::board::is_id(&prepared.task.project_root);
    let unsure = match sent {
        Ok(()) => None,
        Err(Unsent::Unsure(why)) => Some(why),
        Err(Unsent::Refused(error)) => {
            let mut message = error.message;
            let code = &error.code;
            run.intent = match not_kept {
                true => intent(Some(&format!("The launch was refused: {code}."))),
                false => intent(Some(&message)),
            };
            if let Err(e) = ledger.append_run(&run) {
                message.push_str(&format!(" Launch ledger row could not be written: {e}"));
            }
            // The card goes back to the earlier run, where there was one.
            let released = match &earlier {
                Ok(earlier) => {
                    board.refuse_host_launch(&prepared.task, &prepared.thread_id, earlier.as_ref())
                }
                // Nothing was written over it.
                Err(_) => {
                    board.release_task_launch(&prepared.task.id, &prepared.thread_id, None, None)
                }
            };
            match released {
                Ok(()) => forget_sending(ledger, &sending_key),
                Err(e) => message.push_str(&format!(" Launch claim could not be released: {e}")),
            }
            return Err(CommandError::new(&error.code, message));
        }
    };
    let mut problems = Vec::new();
    match &unsure {
        None => {
            run.outcome = Outcome::Ok;
            recorded.last_seen_at = Some(run.ended_at);
        }
        Some(why) => {
            run.intent = intent(Some(match not_kept {
                true => UNSURE_THERE,
                false => why,
            }));
            run.outcome = Outcome::Unobserved;
        }
    }
    if let Err(e) = ledger.append_run(&run) {
        problems.push(format!("the launch ledger row could not be written: {e}"));
    }
    // Before the finish, after which a death would leave the earlier run's CLI to resume this one.
    if let Err(e) = remember_launched(ledger, &prepared.task.id, &sending.launched) {
        problems.push(format!(
            "which CLI ran could not be recorded: {}",
            e.message
        ));
    }
    let finished = board.finish_host_launch(
        &prepared.task.id,
        &prepared.thread_id,
        &view.branch,
        view.role_id.as_ref(),
        &sending.mover,
        &recorded,
        match &unsure {
            None => "Agent launch returned successfully.",
            Some(_) if not_kept => UNSURE_THERE,
            Some(why) => why,
        },
    );
    if finished.is_ok() {
        forget_sending(ledger, &sending_key);
    }
    // What was heard was about the Task's earlier run, which this one replaces on the card.
    // After the fields, which [`hear`] compares: a report still on its way is dropped there.
    HEARD.lock().remove(&prepared.task.id);
    let finished = finished.map_err(|e| {
        problems.push(format!("the Task could not be moved: {e}"));
    });
    if let Some(why) = unsure {
        let also = match problems.as_slice() {
            [] => String::new(),
            problems => format!(" Also, {}.", problems.join("; ")),
        };
        return Err(CommandError::new(
            "host_unsure",
            format!(
                "{why} The agent may have started there in tmux session {}, so the Task is still \
                 claimed by this launch.{also} Do not launch it again; press Reconnect on its card \
                 to ask {alias}.",
                shown.session
            ),
        ));
    }
    match (finished, problems.is_empty()) {
        (Ok(task), true) => Ok(task),
        _ => Err(CommandError::new(
            "launch_persistence",
            format!(
                "The agent started on {alias} in tmux session {}, but {}. Do not launch it \
                     again; reconnect to that session instead.",
                shown.session,
                problems.join("; ")
            ),
        )),
    }
}

/// A launch on its way to a host, kept from before its claim until it is finished or refused.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Sending {
    task: tervin_core::TaskId,
    thread: ThreadId,
    /// Before the claim: a move since is the launch's own finish or a person's.
    at: tervin_core::Timestamp,
    branch: String,
    role: Option<tervin_core::RoleId>,
    mover: tervin_work::MoveActor,
    run: RemoteRun,
    launched: Launched,
}

const SENDING_KEY: &str = "remote.sending:";

/// What is stored of a launch nobody heard the end of, where the host's own words are not.
const UNSURE_THERE: &str = "Tervin did not hear whether the agent started there.";

/// A row that stays is read again, and changes nothing once the Task has moved on.
fn forget_sending(ledger: &block_engine::Store, key: &str) {
    if let Err(e) = ledger.kv_delete(key) {
        tracing::warn!("a launch on a host that is over is still recorded as being sent: {e}");
    }
}

fn remember_launched(
    ledger: &block_engine::Store,
    task: &tervin_core::TaskId,
    launched: &Launched,
) -> Result<()> {
    let raw = serde_json::to_string(launched).map_err(|e| CommandError::new("launch_record", e))?;
    Ok(ledger.kv_set(&format!("{LAUNCHED_KEY}{task}"), &raw)?)
}

/// Finish what a Tervin that died while launching on a host left, as
/// [`crate::work::arena::settle_abandoned`] does for a handoff. Contacts no host.
///
/// A failure is logged and tried again at the next preview: it is not a reason to refuse one.
pub fn settle_cut_short(board: &Board, ledger: &block_engine::Store) {
    let rows = ledger.kv_under(SENDING_KEY).unwrap_or_else(|e| {
        tracing::warn!("launches on a host that were cut short could not be read: {e}");
        Vec::new()
    });
    for (key, raw) in rows.into_iter().flatten() {
        if let Err(e) = settle_one(board, ledger, &key, &raw) {
            tracing::warn!("{key}: a launch cut short was not settled: {}", e.message);
        }
    }
}

fn settle_one(board: &Board, ledger: &block_engine::Store, key: &str, raw: &str) -> Result<()> {
    let sending: Sending =
        serde_json::from_str(raw).map_err(|e| CommandError::new("launch_record", e))?;
    let id = &sending.task;
    // One that is still launching holds the Task, and is left alone.
    let Some(_alone) = crate::work::hold_if_free(board, id) else {
        return Ok(());
    };
    // Asked under the hold: the launch may have ended since the rows were listed.
    if ledger.kv_get(key)?.is_none() {
        return Ok(());
    }
    let ours = board
        .task(id)?
        .filter(|task| task.thread_id.as_ref() == Some(&sending.thread));
    if let Some(task) = ours {
        match board.remote_run(id)? {
            Some(run) if run.session == sending.run.session => {
                remember_launched(ledger, id, &sending.launched)?;
                let moved = board
                    .transitions(id)?
                    .last()
                    .is_some_and(|last| last.at >= sending.at);
                // Its run is on the board already, so a card that finished, or that a person put
                // somewhere since, stays where it is.
                if !moved && task.worktree.is_none() {
                    // What the host did with it is not known, so an agent may be there.
                    board.finish_host_launch(
                        id,
                        &sending.thread,
                        &sending.branch,
                        sending.role.as_ref(),
                        &sending.mover,
                        &run,
                        &format!(
                            "This launch on {} was cut short before Tervin could confirm that the \
                             agent started there. Press Reconnect to ask it.",
                            run.alias
                        ),
                    )?;
                }
            }
            // Only this launch, under its claim, could have named its host, and it does so before
            // it sends anything.
            _ => board.release_task_launch(id, &sending.thread, None, None)?,
        }
    }
    ledger.kv_delete(key)?;
    Ok(())
}

/// The script's line between what only reads the host and what makes something there.
const READY: &str = "echo 'tervin: ready'\n";

/// Why [`send`] did not hear that the agent started.
enum Unsent {
    /// The host said why not, or was never sent the part that starts anything.
    Refused(CommandError),
    /// It was sent, and what came of it was not heard.
    Unsure(String),
}

/// What a script a host was sent said.
struct Said {
    /// It reached [`READY`], so the part after that was sent.
    ready: bool,
    heard: String,
    /// What `ssh` or the host said beside it, or why Tervin stopped listening.
    stderr: String,
}

/// The most a script's answer may say. Its own lines are a few hundred bytes; the rest is room for
/// what the account's shell startup prints. A host could otherwise fill this machine's memory.
const SAID_LIMIT: u64 = 1024 * 1024;

/// One `ssh <alias> sh -s` carrying `script`, and what the host said: at most [`SAID_LIMIT`], and
/// within `limit`, past which the connection is a lost one. An error is one that was never made.
fn talk(alias: &str, script: &str, ssh: &Ssh, limit: Duration) -> Result<Said> {
    let mut command = ssh.command(alias, &["sh", "-s"])?;
    let deadline = std::time::Instant::now() + limit;
    let unreached = |why: String| {
        CommandError::new(
            "host_unreached",
            format!("Tervin could not check {alias}: {why}"),
        )
    };
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = binaries::spawn_whole(&mut command, limit)
        .ok_or_else(|| unreached(stopped_waiting(alias, limit)))?
        .map_err(|e| unreached(format!("ssh did not start: {e}")))?;
    asked(Feature::HostWork, "ssh", To::Alias(alias));
    let pipes = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let (Some(mut stdin), Some(stdout), Some(mut stderr)) = pipes else {
        // All three were asked for above. Nothing was sent, so nothing started there.
        binaries::end_whole(&mut child);
        return Err(unreached("ssh gave no pipe to speak through".to_string()));
    };
    let (asked, rest) = match script.find(READY) {
        Some(at) => script.split_at(at + READY.len()),
        None => ("", script),
    };
    let (asked, rest) = (asked.to_string(), rest.to_string());
    let started = Arc::new(AtomicBool::new(false));
    let starting = Arc::clone(&started);
    let (answer, answered) = std::sync::mpsc::channel();
    // On threads of their own, because a pipe can outlive the `ssh` that is ended: whatever else
    // holds its other end keeps a read here waiting.
    std::thread::spawn(move || {
        let mut stdout = std::io::BufReader::new(stdout.take(SAID_LIMIT));
        // Read beside stdout, so neither pipe fills while the other is waited for.
        let errors = std::thread::spawn(move || {
            let mut said = Vec::new();
            let _ = (&mut stderr).take(SAID_LIMIT).read_to_end(&mut said);
            // Read on and dropped, so an ssh that says more is not blocked on a full pipe.
            let _ = std::io::copy(&mut stderr, &mut std::io::sink());
            said
        });
        // A write that fails is a connection that ended; what was read below says so.
        let _ = stdin.write_all(asked.as_bytes());
        let mut heard = String::new();
        let mut line = Vec::new();
        let mut ready = asked.is_empty();
        while !ready && matches!(stdout.read_until(b'\n', &mut line), Ok(n) if n > 0) {
            let text = String::from_utf8_lossy(&line).into_owned();
            ready = text.trim_end() == "tervin: ready";
            heard.push_str(&text);
            line.clear();
        }
        if ready {
            // Before the write, so a script that was sent is never one that reads as unsent.
            starting.store(true, Ordering::SeqCst);
            let _ = stdin.write_all(rest.as_bytes());
        }
        drop(stdin);
        let mut left = Vec::new();
        let _ = stdout.read_to_end(&mut left);
        heard.push_str(&String::from_utf8_lossy(&left));
        // Still talking, and nothing more of it is read: its errors would be waited for in vain.
        let errors = match stdout.get_ref().limit() {
            0 => None,
            _ => Some(errors.join().unwrap_or_default()),
        };
        let _ = answer.send((heard, errors));
    });
    let left = deadline.saturating_duration_since(std::time::Instant::now());
    let said = answered.recv_timeout(left);
    if matches!(said, Ok((_, Some(_)))) {
        // Reaped whenever it goes and waited for by nobody: with `ControlMaster` in the person's
        // config it can stay to carry their other sessions, which ending it would cut.
        std::thread::spawn(move || child.wait());
    } else {
        binaries::end_whole(&mut child);
    }
    let (heard, stderr) = match said {
        Ok((heard, Some(errors))) => (heard, String::from_utf8_lossy(&errors).into_owned()),
        Ok((heard, None)) => (
            heard,
            format!("it said more than {SAID_LIMIT} bytes, so Tervin stopped reading"),
        ),
        // Whatever it said until then may be half a line, so none of it settles anything.
        Err(_) => (String::new(), stopped_waiting(alias, limit)),
    };
    Ok(Said {
        // Read once `ssh` is gone or has answered, after which nothing more can reach the host.
        ready: started.load(Ordering::SeqCst),
        heard,
        stderr,
    })
}

/// [`talk`] with the preview's script, and what came of it.
///
/// The script goes in two parts, the second only once the host has answered [`READY`] to the
/// first, which makes nothing there. So a connection lost before that is known to have started
/// nothing, and one lost after it is not. The whole exchange has [`HOST_LIMIT`], and one that is
/// not over by then is a lost one.
fn send(alias: &str, shown: &HostPreview, ssh: &Ssh) -> std::result::Result<(), Unsent> {
    if let Some(why) = unsendable(shown) {
        return Err(Unsent::Refused(CommandError::new("launch_unmet", why)));
    }
    let Said {
        ready,
        heard,
        stderr,
    } = talk(alias, &shown.stdin, ssh, ssh.wait.unwrap_or(HOST_LIMIT)).map_err(Unsent::Refused)?;
    let stderr = stderr.trim();
    let refused =
        |code: &str, message: String| Err(Unsent::Refused(CommandError::new(code, message)));
    match reported(&heard) {
        Some("launched") => Ok(()),
        // The two a resume's script says in place of starting a second agent.
        Some("still running") => refused("host_running", stderr.to_string()),
        Some("not said") => refused("host_not_said", stderr.to_string()),
        Some("no commit") => refused(
            "host_no_commit",
            format!("that commit is not on {alias}; push the branch or fetch it there"),
        ),
        Some(line) if line.starts_with("missing") => {
            let names = line.trim_start_matches("missing").trim();
            refused(
                "host_missing",
                format!(
                    "{alias} has no {names} on the PATH a non-interactive ssh command sees \
                     there. Tervin looked there, and for the agent's own CLI in ~/.local/bin too. \
                     Install {names} on {alias}, or put it on that PATH, and launch again."
                ),
            )
        }
        Some(line) if line.starts_with("old tmux") => refused("host_missing", too_old(alias, line)),
        Some("no worktree") => refused(
            "host_worktree",
            format!(
                "git on {alias} could not cut the worktree {}: {stderr}",
                shown.worktree
            ),
        ),
        Some("no session") => refused(
            "host_session",
            format!(
                "tmux on {alias} could not start the session {}: {stderr}. The worktree {} is \
                 left there.",
                shown.session, shown.worktree
            ),
        ),
        _ => {
            let why = if stderr.is_empty() {
                "the connection ended without an answer"
            } else {
                stderr
            };
            if ready {
                Err(Unsent::Unsure(format!(
                    "Tervin sent {alias} what starts the agent and did not hear that it had: {why}."
                )))
            } else {
                refused(
                    "host_unreached",
                    format!("Tervin could not check {alias}: {why}"),
                )
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_prompt_holding_the_delimiter_line_does_not_end_the_heredoc_early() {
        let prompt = "first\nTERVIN_PROMPT_END\nlast";
        let delim = delimiter(prompt);
        assert!(!prompt.lines().any(|line| line == delim), "{delim}");
    }

    #[test]
    fn no_key_on_either_side_is_not_the_same_key() {
        let place = tempfile::tempdir().unwrap();
        let config = place.path().join("config");
        let known = "UserKnownHostsFile /dev/null\nGlobalKnownHostsFile /dev/null\n";
        std::fs::write(&config, format!("Host box\nHostName 127.0.0.1\n{known}")).unwrap();
        let ssh = Ssh {
            config: Some(config),
            ..Ssh::default()
        };
        let refused = still_that_host("box", Some(""), "it opened", &ssh).unwrap_err();
        assert_eq!(refused.code, "host_key_changed");
    }

    #[test]
    fn a_banner_about_sessions_is_not_tmux_saying_that_one_is_gone() {
        assert!(!session_gone(
            "Welcome. There are no sessions available today.\nPermission denied (publickey)."
        ));
        for said in [
            "banner\ncan't find session: tervin-0123456789ab",
            "no server running on /tmp/tmux-501/default\n",
            "tmux control mode ended: no sessions",
        ] {
            assert!(session_gone(said), "{said}");
        }
    }

    #[test]
    fn a_session_name_holds_nothing_tmux_or_a_shell_reads_specially() {
        let name = session_name("WEB-12", &ThreadId::from_external("thr_AB.c:9'x"));
        assert!(
            name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "{name}"
        );
        assert!(name.starts_with("tervin-web-12-"), "{name}");
    }
}
