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
use crate::state::AppState;
use block_engine::run::{Actor, Gate, Outcome, Run};
use serde::Serialize;
use std::sync::{Arc, OnceLock};
use tauri::State;
use tervin_connect::{github, slack, Variable};
use tervin_core::binaries::LoginVar;
use tervin_core::{RunId, ThreadState};
use tervin_work::{Delivery, IntegrationTest};

/// One Integrations row, as the window draws it. Holds no secret: `variable` is a name and
/// `variable_words` says whether it is set, never to what.
#[derive(Debug, Clone, Serialize)]
pub struct IntegrationRow {
    pub kind: String,
    pub display: String,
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

/// Where a test sends. Production is GitHub's API and the Slack host check; a test names its
/// loopback server and lets its URL through.
pub struct Endpoints {
    pub github: String,
    pub allow_webhook: fn(&str) -> std::result::Result<(), String>,
    /// How long one press may take, from the press: the login shell and the request share it.
    pub bound: std::time::Duration,
}

impl Endpoints {
    fn production() -> Self {
        Self {
            github: format!("https://{}", github::HOST),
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

fn row(
    connector: &tervin_connect::Connector,
    saved: Option<&tervin_work::Integration>,
    variable: &Variable,
    env: &impl Fn(&str) -> Option<String>,
) -> IntegrationRow {
    let name = saved.map_or(connector.variable, |s| s.variable.as_str());
    let last_test = saved.and_then(|s| s.last_test.clone());
    let connected = last_test.as_ref().is_some_and(|t| t.ok);
    IntegrationRow {
        kind: connector.id.to_string(),
        display: connector.display.to_string(),
        hosts: connector.hosts.iter().map(|h| h.to_string()).collect(),
        sends: connector.sends.iter().map(|s| s.to_string()).collect(),
        variable: name.to_string(),
        variable_words: tervin_connect::variable_words(name, variable),
        variable_set: matches!(variable, Variable::Set(_)),
        last_test,
        connected,
        note: connector.note.to_string(),
        proxy: tervin_connect::proxy_note(env),
    }
}

/// Every connector's row. Each variable is read for whether it is set, and its value dropped
/// here: nothing is sent.
pub fn rows(
    board: &tervin_work::Store,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> std::result::Result<LoginVar, String>,
) -> std::result::Result<Vec<IntegrationRow>, String> {
    let saved = board.integrations().map_err(|e| e.to_string())?;
    Ok(tervin_connect::registry()
        .iter()
        .map(|c| {
            let saved = saved.iter().find(|s| s.kind == c.id);
            let name = saved.map_or(c.variable, |s| s.variable.as_str());
            let variable = tervin_connect::read_variable(name, &env, &login);
            row(c, saved, &variable, &env)
        })
        .collect())
}

/// One press of Test connection.
///
/// `origin` is the open project's remote as a web URL, which only GitHub reads. A variable
/// that is not set sends nothing and records nothing: the row says so. Otherwise one request
/// goes to the connector's host, its answer is stored, and one Ledger row is written.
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
    let saved = board.integrations().map_err(|e| e.to_string())?;
    let name = saved
        .iter()
        .find(|s| s.kind == c.id)
        .map_or(c.variable, |s| s.variable.as_str())
        .to_string();
    let variable = tervin_connect::read_variable(&name, &env, &login);
    let Variable::Set(secret) = &variable else {
        let saved = saved.iter().find(|s| s.kind == c.id);
        return Ok(row(c, saved, &variable, &env));
    };

    // The row exists before the request goes, so the answer is recorded against this
    // variable, and refused if another was saved while the request was out.
    if !saved.iter().any(|s| s.kind == c.id) {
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
        other => return Err(format!("{other} has no test in this build")),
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
        .record_integration_test(c.id, tervin_core::now(), &words, ok, &name)
        .map_err(|e| e.to_string())?;
    // The value was dropped above; the row reads the variable as set because it was.
    Ok(row(c, Some(&stored), &Variable::Set(String::new()), &env))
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
    LongCommand,
}

impl Event {
    /// The id a delivery row stores.
    pub fn id(self) -> &'static str {
        match self {
            Event::Approval => "approval",
            Event::RunFailed => "run_failed",
            Event::GateRefused => "gate_refused",
            Event::ThreadEnd => "thread_end",
            Event::LongCommand => "long_command",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Event::Approval => "Approval requested",
            Event::RunFailed => "Run failed",
            Event::GateRefused => "Gate refused a command",
            Event::ThreadEnd => "Thread ended",
            Event::LongCommand => "Long command finished",
        }
    }

    fn on(self, cells: &SlackCells) -> bool {
        match self {
            Event::Approval => cells.approval,
            Event::RunFailed => cells.run_failed,
            Event::GateRefused => cells.gate_refused,
            Event::ThreadEnd => cells.thread_end,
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

/// Post `event` to Slack if its cell is on, and record the delivery whatever came of it.
/// `None` when the cell is off, or when `still_due` says the event was settled before the
/// post went (an approval answered meanwhile): nothing was sent and nothing is recorded.
#[allow(
    clippy::too_many_arguments,
    reason = "each is a seam a test replaces: the store, the switches, the environment, the host check, the recheck"
)]
pub async fn deliver_with(
    board: &tervin_work::Store,
    event: Event,
    context: &Context,
    cells: &SlackCells,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> std::result::Result<LoginVar, String>,
    allow_webhook: fn(&str) -> std::result::Result<(), String>,
    still_due: impl Fn() -> bool,
) -> Option<Delivery> {
    let post = post_for(event, context, cells)?;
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
                Ok(()) if !still_due() => return None,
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

/// Raise `event` on every channel other than the desktop whose cell is on. Returns at once;
/// the post runs on the async runtime, so no caller waits on Slack.
pub fn notify(event: Event, context: Context) {
    notify_while(event, context, || true);
}

/// [`notify`], with `still_due` asked just before the post goes: an approval answered while
/// the variable was read is not posted.
pub fn notify_while(
    event: Event,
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
    tauri::async_runtime::spawn(async move {
        let _ = tokio::task::spawn_blocking(move || {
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

/// Every connector's row: what it reaches, what it sends, its variable and what was last
/// observed. Reads each variable for whether it is set; sends nothing.
#[tauri::command]
pub async fn integration_list(state: State<'_, Arc<AppState>>) -> Result<Vec<IntegrationRow>> {
    let board = state.work.clone();
    blocking(move || {
        rows(
            &board,
            |name| std::env::var(name).ok(),
            tervin_core::binaries::login_env_var,
        )
        .map_err(|e| CommandError::new("integrations", e))
    })
    .await
}

/// Name the variable a connector's secret is read from. Refused unless it is a variable's
/// name. Sends nothing.
#[tauri::command]
pub async fn integration_save(
    state: State<'_, Arc<AppState>>,
    kind: String,
    variable: String,
) -> Result<IntegrationRow> {
    let board = state.work.clone();
    blocking(move || {
        let c = connector(&kind).map_err(|e| CommandError::new("not_offered", e))?;
        board
            .save_integration_variable(c.id, variable.trim())
            .map_err(|e| CommandError::new("integrations", e.to_string()))?;
        rows(
            &board,
            |name| std::env::var(name).ok(),
            tervin_core::binaries::login_env_var,
        )
        .map_err(|e| CommandError::new("integrations", e))?
        .into_iter()
        .find(|r| r.kind == c.id)
        .ok_or_else(|| CommandError::new("integrations", "the row was not found"))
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
        // Only GitHub's test reads the origin; Slack's does not wait on git.
        let origin = (kind == github::CONNECTOR.id)
            .then(|| git.remote_web_url(&root))
            .flatten();
        tokio::runtime::Handle::current()
            .block_on(test_with(
                &board,
                &ledger,
                &kind,
                origin,
                &Endpoints::production(),
                |name| std::env::var(name).ok(),
                tervin_core::binaries::login_env_var,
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
