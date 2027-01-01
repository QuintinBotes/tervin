//! Spec 015's host side: the Integrations rows, a test press, and the notifications that go
//! to Slack.
//!
//! `tervin-connect` sends; this module decides when and writes down what happened. A row is
//! built from `tervin_connect::registry()` and the board's `integrations` table and nothing
//! else, so a `.tervin/` that arrives with a clone cannot name a connector, a variable or a
//! host. A test press writes one Ledger row, the person's and `ungated` (the press is the
//! consent), naming the host and the path and never a token. A notification is consented by
//! its matrix cell instead, and every post gets a row in the board's `notifications` table.

use crate::commands::{blocking, CommandError, Result};
use crate::macos::notify::SlackCells;
use crate::past_notices::Source;
use crate::project_extras::services::{MayAsk, GITHUB, SLACK};
use crate::state::AppState;
use block_engine::run::{Actor, Gate, Outcome, Run};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use tauri::State;
use tervin_connect::{github, slack, trackers, Variable};
use tervin_core::binaries::LoginVar;
use tervin_core::{RunId, ThreadState};
use tervin_work::{Delivery, IntegrationTest};

/// One Integrations row, as the window draws it. Holds no secret: `variable` is a name and
/// `variable_words` says whether it is set, never to what.
#[derive(Debug, Clone, Serialize)]
pub struct IntegrationRow {
    pub kind: String,
    pub display: String,
    /// One of the seven outside trackers, drawn under Board sync.
    pub tracker: bool,
    /// The host the person named, empty while they have named none. `None` for a service
    /// whose host is Tervin's to name.
    pub host: Option<String>,
    /// An example for the host's field.
    pub host_example: Option<String>,
    pub hosts: Vec<String>,
    pub sends: Vec<String>,
    pub variable: String,
    pub variable_words: String,
    pub variable_set: bool,
    pub last_test: Option<IntegrationTest>,
    /// `Connected` is drawn from this alone: a stored answer that succeeded.
    pub connected: bool,
    /// The note the row draws until a test answered.
    pub note: String,
    /// A proxy in the environment, named as not used.
    pub proxy: Option<String>,
}

/// Where a test sends. Production is GitHub's API, the Slack host check and each tracker's own
/// host; a test names its loopback server and lets its URL through.
pub struct Endpoints {
    pub github: String,
    /// `None` is `https://` and the host the row named.
    pub tracker: Option<String>,
    pub allow_webhook: fn(&str) -> std::result::Result<(), String>,
    /// How long one press may take, from the press: the login shell and the request share it.
    pub bound: std::time::Duration,
}

impl Endpoints {
    fn production() -> Self {
        Self {
            github: format!("https://{}", github::HOST),
            tracker: None,
            allow_webhook: slack::checked_webhook,
            bound: tervin_connect::TEST_TIMEOUT,
        }
    }
}

fn connector(kind: &str) -> std::result::Result<&'static tervin_connect::Connector, String> {
    tervin_connect::registry()
        .iter()
        .find(|c| c.id == kind)
        .ok_or_else(|| format!("{kind} is not a connector this build has"))
}

/// The host the person named for `c`, or empty. Checked again here, at every use: one that
/// would be refused now is no host at all, whatever wrote it.
fn named_host(
    c: &tervin_connect::Connector,
    saved: Option<&tervin_work::Integration>,
) -> Option<String> {
    c.host_example?;
    let kept = saved.and_then(|s| s.host.as_deref());
    Some(
        kept.and_then(|host| trackers::checked_host(host).ok())
            .unwrap_or_default(),
    )
}

/// `variable` is `None` for a tracker nobody saved a variable for: its default name was not
/// looked up, because the person has not said to use it.
fn row(
    connector: &tervin_connect::Connector,
    saved: Option<&tervin_work::Integration>,
    variable: Option<&Variable>,
    env: &impl Fn(&str) -> Option<String>,
) -> IntegrationRow {
    let name = saved.map_or(connector.variable, |s| s.variable.as_str());
    let last_test = saved.and_then(|s| s.last_test.clone());
    let connected = last_test.as_ref().is_some_and(|t| t.ok);
    let host = named_host(connector, saved);
    let named = host.iter().filter(|host| !host.is_empty()).cloned();
    IntegrationRow {
        kind: connector.id.to_string(),
        display: connector.display.to_string(),
        tracker: trackers::find(connector.id).is_some(),
        hosts: connector
            .hosts
            .iter()
            .map(|h| h.to_string())
            .chain(named)
            .collect(),
        host,
        host_example: connector.host_example.map(str::to_string),
        sends: connector.sends.iter().map(|s| s.to_string()).collect(),
        variable: name.to_string(),
        variable_words: variable.map_or("No variable saved".to_string(), |variable| {
            tervin_connect::variable_words(name, variable)
        }),
        variable_set: matches!(variable, Some(Variable::Set(_))),
        last_test,
        connected,
        note: connector.note.to_string(),
        proxy: tervin_connect::proxy_note(env),
    }
}

/// `c`'s row, its variable read for whether it is set.
fn read_row(
    c: &tervin_connect::Connector,
    saved: Option<&tervin_work::Integration>,
    env: &impl Fn(&str) -> Option<String>,
    login: &impl Fn(&str) -> std::result::Result<LoginVar, String>,
) -> IntegrationRow {
    let named = saved.map(|s| s.variable.as_str());
    let name = named.or_else(|| trackers::find(c.id).is_none().then_some(c.variable));
    let variable = name.map(|name| tervin_connect::read_variable(name, env, login));
    row(c, saved, variable.as_ref(), env)
}

/// Every connector's row, or `only` one's. Each variable is read for whether it is set, and
/// its value dropped here: nothing is sent.
///
/// shortcut: one login shell per saved variable, in turn; read them together when a person
/// with several trackers finds the panel slow to open.
pub fn rows(
    board: &tervin_work::Store,
    only: Option<&str>,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> std::result::Result<LoginVar, String>,
) -> std::result::Result<Vec<IntegrationRow>, String> {
    let saved = board.integrations().map_err(|e| e.to_string())?;
    Ok(tervin_connect::registry()
        .iter()
        .filter(|c| only.is_none_or(|kind| kind == c.id))
        .map(|c| {
            let saved = saved.iter().find(|s| s.kind == c.id);
            read_row(c, saved, &env, &login)
        })
        .collect())
}

/// Name the variable a connector's secret is read from and, for a service the person reaches
/// at a host of their own, that host. Sends nothing. The two are one write, which forgets an
/// answer observed with another of either.
pub fn save(
    board: &tervin_work::Store,
    kind: &str,
    variable: &str,
    host: Option<&str>,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> std::result::Result<LoginVar, String>,
) -> std::result::Result<IntegrationRow, String> {
    let c = connector(kind)?;
    let host = match (c.host_example, host) {
        (Some(_), Some(host)) => Some(trackers::checked_host(host)?),
        (Some(_), None) => return Err(format!("Name the {} host as well.", c.display)),
        (None, Some(_)) => return Err(format!("{}'s host is not yours to name.", c.display)),
        (None, None) => None,
    };
    let saved = board
        .save_integration(c.id, variable.trim(), host.as_deref())
        .map_err(|e| e.to_string())?;
    Ok(read_row(c, Some(&saved), &env, &login))
}

/// One press of Test connection.
///
/// `origin` is the open project's remote as a web URL, which only GitHub reads. A variable
/// that is not set sends nothing and records nothing: the row says so. Otherwise one request
/// goes to the connector's host, its answer is stored, and one Ledger row is written. A tracker
/// nobody saved a variable for is never called, whatever its default variable holds.
pub async fn test_with(
    board: &tervin_work::Store,
    ledger: &block_engine::Store,
    kind: &str,
    origin: Option<String>,
    endpoints: &Endpoints,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> std::result::Result<LoginVar, String>,
) -> std::result::Result<IntegrationRow, String> {
    let pressed = std::time::Instant::now();
    let c = connector(kind)?;
    let tracker = trackers::find(c.id);
    let saved = board.integrations().map_err(|e| e.to_string())?;
    let kept = saved.iter().find(|s| s.kind == c.id);
    if tracker.is_some() && kept.is_none() {
        return Ok(row(c, None, None, &env));
    }
    let host = named_host(c, kept);
    if host.as_deref() == Some("") {
        return Err(format!(
            "Name the {} host first. Nothing was sent.",
            c.display
        ));
    }
    let name = kept.map_or(c.variable, |s| s.variable.as_str()).to_string();
    let variable = tervin_connect::read_variable(&name, &env, &login);
    let Variable::Set(secret) = &variable else {
        return Ok(row(c, kept, Some(&variable), &env));
    };

    // The row exists before the request goes, so the answer is recorded against this
    // variable, and refused if another was saved while the request was out.
    if kept.is_none() {
        board
            .save_integration_variable(c.id, &name)
            .map_err(|e| e.to_string())?;
    }
    let started_at = tervin_core::now();
    let left = endpoints.bound.saturating_sub(pressed.elapsed());
    let (words, ok, outcome, intent) = match c.id {
        "github" => {
            let (owner, repo) = origin
                .as_deref()
                .and_then(github::repository)
                .ok_or_else(|| {
                    "This project's origin is not a github.com repository, so there is nothing for the GitHub test to ask about.".to_string()
                })?;
            let answer = if left.is_zero() {
                github::Answer::NoAnswer
            } else {
                github::test(&endpoints.github, &owner, &repo, secret, left).await
            };
            let outcome = match &answer {
                github::Answer::Reached { .. } => Outcome::Ok,
                github::Answer::Refused { .. } => Outcome::Failed,
                github::Answer::NoAnswer | github::Answer::Unreached(_) => Outcome::Unobserved,
            };
            (
                answer.words(&name, &owner, &repo, github::HOST),
                answer.ok(),
                outcome,
                format!("github test → {} /repos/{owner}/{repo}", github::HOST),
            )
        }
        "slack" => {
            (endpoints.allow_webhook)(secret)?;
            let text = format!(
                "Tervin test connection at {}.",
                jiff::ZonedDateTime::now().strftime("%H:%M")
            );
            let answer = if left.is_zero() {
                slack::Answer::NoAnswer
            } else {
                slack::send(secret, &text, left).await
            };
            let outcome = match &answer {
                slack::Answer::Delivered => Outcome::Ok,
                slack::Answer::Refused { .. } => Outcome::Failed,
                slack::Answer::NoAnswer | slack::Answer::Unreached(_) => Outcome::Unobserved,
            };
            // The webhook's path is the secret, so the row names the host alone.
            (
                answer.words(),
                answer.ok(),
                outcome,
                format!("slack test → {}", slack::HOST),
            )
        }
        other => {
            let tracker = tracker.ok_or_else(|| format!("{other} has no test in this build"))?;
            let to = host.as_deref().or(c.hosts.first().copied()).unwrap_or("");
            let base = endpoints
                .tracker
                .clone()
                .unwrap_or_else(|| format!("https://{to}"));
            let answer = if left.is_zero() {
                trackers::Answer::NoAnswer
            } else {
                tracker
                    .test(&base, secret, left)
                    .await
                    .map_err(|why| format!("{name} {why}."))?
            };
            let outcome = match &answer {
                trackers::Answer::Account(_) => Outcome::Ok,
                trackers::Answer::Refused { .. } | trackers::Answer::Unnamed => Outcome::Failed,
                trackers::Answer::NoAnswer | trackers::Answer::Unreached(_) => Outcome::Unobserved,
            };
            (
                answer.words(c.display, &name, to),
                answer.ok(),
                outcome,
                format!("{} test → {to} {}", c.id, tracker.path),
            )
        }
    };
    drop(variable);

    let run = Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent,
        cwd: "/".into(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at,
        ended_at: tervin_core::now(),
        exit_code: None,
        outcome,
        gate: Gate::Ungated,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    if let Err(e) = ledger.append_run(&run) {
        tracing::warn!("a connector test could not be recorded in the ledger: {e}");
    }
    let stored = board
        .record_integration_test(c.id, tervin_core::now(), &words, ok, &name, host.as_deref())
        .map_err(|e| e.to_string())?;
    // The value was dropped above; the row reads the variable as set because it was.
    Ok(row(
        c,
        Some(&stored),
        Some(&Variable::Set(String::new())),
        &env,
    ))
}

// ------------------------------------------------------------------ notifications

/// A row of the notification matrix that can reach Slack. A program's text has none: it
/// stays on this Mac (owner, 2026-12-10).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
    Approval,
    RunFailed,
    GateRefused,
    ThreadEnd,
    /// What held an agent is gone: under Thread ended's switch, and never in its words (#911).
    AgentLost,
    LongCommand,
}

impl Event {
    /// The id a delivery row stores.
    pub fn id(self) -> &'static str {
        match self {
            Event::Approval => "approval",
            Event::RunFailed => "run_failed",
            Event::GateRefused => "gate_refused",
            Event::ThreadEnd | Event::AgentLost => "thread_end",
            Event::LongCommand => "long_command",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Event::Approval => "Approval requested",
            Event::RunFailed => "Run failed",
            Event::GateRefused => "Gate refused a command",
            Event::ThreadEnd => "Thread ended",
            Event::AgentLost => "Agent lost; Tervin did not see what became of it",
            Event::LongCommand => "Long command finished",
        }
    }

    fn on(self, cells: &SlackCells) -> bool {
        match self {
            Event::Approval => cells.approval,
            Event::RunFailed => cells.run_failed,
            Event::GateRefused => cells.gate_refused,
            Event::ThreadEnd | Event::AgentLost => cells.thread_end,
            Event::LongCommand => cells.long_command,
        }
    }
}

/// Failed is Run failed; the other three ends are Thread ended, so "failed" is never posted
/// for a success.
pub fn thread_event(state: ThreadState) -> Option<Event> {
    match state {
        ThreadState::Failed => Some(Event::RunFailed),
        ThreadState::Completed | ThreadState::Interrupted | ThreadState::Disconnected => {
            Some(Event::ThreadEnd)
        }
        _ => None,
    }
}

/// Only a decision Tervin enforced is a refusal to post; an observed one stopped nothing.
pub fn gate_event(gate: &Gate) -> Option<Event> {
    matches!(gate, Gate::EnforcedDeny).then_some(Event::GateRefused)
}

/// What a post can say about where an event happened.
#[derive(Debug, Clone, Default)]
pub struct Context {
    pub thread_id: Option<String>,
    pub thread_title: Option<String>,
    pub task_key: Option<String>,
    pub deadline_kind: Option<String>,
    /// Sent only when the person switched "include the command text" on.
    pub command: Option<String>,
}

/// The post `event` earns, or `None` when its Slack cell is off.
pub fn post_for(event: Event, context: &Context, cells: &SlackCells) -> Option<slack::Post> {
    event.on(cells).then(|| slack::Post {
        event: event.label().to_string(),
        thread_title: context.thread_title.clone(),
        task_key: context.task_key.clone(),
        deadline_kind: context.deadline_kind.clone(),
        when: jiff::ZonedDateTime::now().strftime("%H:%M").to_string(),
        // A long command's line can be written by a program in the pane, whose text stays
        // on this Mac.
        command: if cells.include_command && event != Event::LongCommand {
            context.command.clone()
        } else {
            None
        },
    })
}

/// Whether an action of `kind` has text the "include the command text" switch names: a
/// shell command. A tool's input (a search, a URL, a file's contents) is not.
pub fn is_command_text(kind: &rules_engine::ActionKind) -> bool {
    matches!(kind, rules_engine::ActionKind::Command)
}

/// Whether Slack may be told of something that happened at `source`. Blocking: it reads git's files.
///
/// The Thread's project counts beside the folder's, because a post names the Thread. What happened
/// on another computer, or in a folder that is gone, is of a project nobody can tell.
pub fn may_tell(store: &Arc<block_engine::Store>, source: &Source) -> MayAsk {
    let nowhere = || MayAsk::about(store, [], SLACK);
    let thread = match source.thread.as_ref().map(|id| store.get_thread(id)) {
        None | Some(Ok(None)) => None,
        Some(Ok(Some(thread))) if thread.host == crate::commands::LOCAL_HOST => Some(thread),
        Some(_) => return nowhere(),
    };
    if source.elsewhere {
        return nowhere();
    }
    let mut places: Vec<PathBuf> = source.dir.iter().map(PathBuf::from).collect();
    if let Some(thread) = thread {
        // Its worktree is the repository's it was cut from, and can go before the repository does.
        let repo = thread.launch.and_then(|launch| launch.repo);
        let of = [repo, thread.worktree, Some(thread.cwd)];
        let mut there = of.into_iter().flatten().map(PathBuf::from);
        let Some(there) = there.find(|dir| dir.is_dir()) else {
            return nowhere();
        };
        places.push(there);
    }
    MayAsk::about(store, places.iter().map(PathBuf::as_path), SLACK)
}

/// Post `event` to Slack if its cell is on, and record the delivery whatever came of it.
/// `None` when the cell is off, when `may` says Slack is off for the project it is about, or when
/// `still_due` says the event was settled before the post went (an approval answered meanwhile):
/// nothing was sent and nothing is recorded. Both are asked again just before the request.
#[allow(
    clippy::too_many_arguments,
    reason = "each is a seam a test replaces: the store, the switches, the environment, the host check, the recheck"
)]
pub async fn deliver_with(
    board: &tervin_work::Store,
    may: &MayAsk,
    event: Event,
    context: &Context,
    cells: &SlackCells,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> std::result::Result<LoginVar, String>,
    allow_webhook: fn(&str) -> std::result::Result<(), String>,
    still_due: impl Fn() -> bool,
) -> Option<Delivery> {
    let post = post_for(event, context, cells)?;
    may.now().ok()?;
    // A board that cannot say which variable was named sends nothing: the default one may
    // be another channel's.
    let named = board.integrations().map(|rows| {
        rows.into_iter()
            .find(|r| r.kind == slack::CONNECTOR.id)
            .map_or(slack::CONNECTOR.variable.to_string(), |r| r.variable)
    });
    let (outcome, ok) = match named {
        Err(_) => (
            "Tervin could not read which variable holds the Slack webhook, so nothing was sent."
                .to_string(),
            false,
        ),
        Ok(name) => match tervin_connect::read_variable(&name, &env, &login) {
            Variable::Set(url) => match allow_webhook(&url) {
                Ok(()) if !still_due() || may.now().is_err() => return None,
                Ok(()) => {
                    let answer =
                        slack::send(&url, &slack::text(&post), tervin_connect::TEST_TIMEOUT).await;
                    (answer.words(), answer.ok())
                }
                Err(refused) => (refused, false),
            },
            other => (tervin_connect::variable_words(&name, &other), false),
        },
    };
    let delivery = Delivery {
        id: 0,
        event: event.id().to_string(),
        channel: "slack".into(),
        destination_host: slack::HOST.into(),
        posted_at: tervin_core::now(),
        outcome,
        ok,
        thread_id: context.thread_id.clone(),
        task_id: context.task_key.clone(),
    };
    if let Err(e) = board.record_delivery(&delivery) {
        tracing::warn!("a notification delivery could not be recorded: {e}");
    }
    Some(delivery)
}

/// The two stores a notification reads, set once when the application state is built.
/// Global because the routes that raise an event (the arbiter, the Block recorder, the
/// Thread watcher) each hold a different part of the state and none holds all of it.
static NOTIFIER: OnceLock<(Arc<block_engine::Store>, Arc<tervin_work::Store>)> = OnceLock::new();

pub fn install(store: Arc<block_engine::Store>, board: Arc<tervin_work::Store>) {
    let _ = NOTIFIER.set((store, board));
}

/// Where a delivery is announced, so one that failed is a problem row in the window.
static WINDOW: OnceLock<tauri::AppHandle> = OnceLock::new();

/// The window's event name for a delivery and what came of it.
pub const DELIVERY_EVENT: &str = "notification://delivery";

pub fn attach(app: tauri::AppHandle) {
    let _ = WINDOW.set(app);
}

/// The application, once it is up: `None` in every test binary.
pub(crate) fn window() -> Option<&'static tauri::AppHandle> {
    WINDOW.get()
}

/// Raise `event`, which happened at `source`, on every channel other than the desktop whose cell
/// is on. The post runs on the async runtime, so no caller waits on Slack.
pub fn notify(event: Event, source: &Source, context: Context) {
    notify_while(event, source, context, || true);
}

/// [`notify`], with `still_due` asked just before the post goes: an approval answered while
/// the variable was read is not posted.
pub fn notify_while(
    event: Event,
    source: &Source,
    mut context: Context,
    still_due: impl Fn() -> bool + Send + 'static,
) {
    let Some((store, board)) = NOTIFIER.get().cloned() else {
        return;
    };
    let cells = crate::state::notification_prefs_in(&store).slack;
    if !event.on(&cells) {
        return;
    }
    let source = source.clone();
    tauri::async_runtime::spawn(async move {
        let _ = tokio::task::spawn_blocking(move || {
            // Here and not before: a permission waits behind whoever raised this.
            let may = may_tell(&store, &source);
            if let Some(id) = context.thread_id.clone() {
                let thread = tervin_core::ThreadId::from_external(&id);
                if context.thread_title.is_none() {
                    context.thread_title = store
                        .get_thread(&thread)
                        .ok()
                        .flatten()
                        .map(|t| t.task_title)
                        .filter(|t| !t.trim().is_empty());
                }
                if context.task_key.is_none() {
                    context.task_key = board.task_on_thread(&thread).ok().flatten().map(|t| t.key);
                }
            }
            let delivered = tokio::runtime::Handle::current().block_on(deliver_with(
                &board,
                &may,
                event,
                &context,
                &cells,
                |name| std::env::var(name).ok(),
                tervin_core::binaries::login_env_var,
                slack::checked_webhook,
                still_due,
            ));
            if let (Some(delivery), Some(app)) = (delivered, WINDOW.get()) {
                use tauri::Emitter;
                let _ = app.emit(DELIVERY_EVENT, &delivery);
            }
        })
        .await;
    });
}

// ------------------------------------------------------------------ commands

/// Every connector's row, or the one `kind` names: what it reaches, what it sends, its
/// variable and what was last observed. Reads each variable for whether it is set; sends
/// nothing.
#[tauri::command]
pub async fn integration_list(
    state: State<'_, Arc<AppState>>,
    kind: Option<String>,
) -> Result<Vec<IntegrationRow>> {
    let board = state.work.clone();
    blocking(move || {
        rows(
            &board,
            kind.as_deref(),
            |name| std::env::var(name).ok(),
            tervin_core::binaries::login_env_var,
        )
        .map_err(|e| CommandError::new("integrations", e))
    })
    .await
}

/// Name the variable a connector's secret is read from, and the host for a tracker that has
/// none of its own. Refused unless each is one. Sends nothing.
#[tauri::command]
pub async fn integration_save(
    state: State<'_, Arc<AppState>>,
    kind: String,
    variable: String,
    host: Option<String>,
) -> Result<IntegrationRow> {
    let board = state.work.clone();
    blocking(move || {
        save(
            &board,
            &kind,
            &variable,
            host.as_deref(),
            |name| std::env::var(name).ok(),
            tervin_core::binaries::login_env_var,
        )
        .map_err(|e| CommandError::new("integrations", e))
    })
    .await
}

/// One press of Test connection: one request to the row's host, its answer stored, one
/// Ledger row. On the blocking pool, because the login shell is waited for there.
#[tauri::command]
pub async fn integration_test(
    state: State<'_, Arc<AppState>>,
    kind: String,
) -> Result<IntegrationRow> {
    let (board, ledger, git, root) = (
        state.work.clone(),
        state.store.clone(),
        state.git.clone(),
        state.project_root(),
    );
    blocking(move || {
        // Only GitHub's test reads the origin, and names the open project's repository, so it is
        // asked as `gh` is. Slack's names no project.
        let of = (kind == github::CONNECTOR.id).then(|| MayAsk::of(&ledger, &root, GITHUB));
        let origin = of.is_some().then(|| git.remote_web_url(&root)).flatten();
        let may = || of.as_ref().map_or(Ok(()), MayAsk::now);
        may().map_err(|why| CommandError::new("integration_test", why))?;
        tokio::runtime::Handle::current()
            .block_on(test_with(
                &board,
                &ledger,
                &kind,
                origin,
                &Endpoints::production(),
                |name| std::env::var(name).ok(),
                // Again after the login shell, which takes its time.
                |name| tervin_core::binaries::login_env_var(name).and_then(|v| may().map(|()| v)),
            ))
            .map_err(|e| CommandError::new("integration_test", e))
    })
    .await
}

/// The newest deliveries to channels other than the desktop, newest first.
#[tauri::command]
pub async fn notification_list(state: State<'_, Arc<AppState>>) -> Result<Vec<Delivery>> {
    let board = state.work.clone();
    blocking(move || {
        board
            .deliveries(DELIVERY_LOG)
            .map_err(|e| CommandError::new("notifications", e.to_string()))
    })
    .await
}

/// How many deliveries the log shows: a page of them, and the table keeps the rest.
const DELIVERY_LOG: u32 = 50;
