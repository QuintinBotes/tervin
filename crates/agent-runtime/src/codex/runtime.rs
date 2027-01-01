//! Launching Codex, and being honest about the shape of it.
//!
//! A Thread, new or resumed, is opened over `codex app-server` ([`super::app_server`]),
//! which asks before acting outside its sandbox and so can be gated. This module chooses
//! the transport and is the other one: `codex exec`, taken when `permission_mode` is
//! `exec` or when the binary does not answer as an app-server, and observed only.
//!
//! `codex exec` is a **one-shot invocation**, not a long-lived session. That single fact
//! decides almost everything on this path:
//!
//! - A turn is a process. It starts, streams JSONL, and exits.
//! - A follow-up is a *new* process — `codex exec resume <thread_id> <prompt>` — which is
//!   why multi-turn works at all, and why it is Partial rather than Supported: the model
//!   keeps its context, but nothing is held open in between.
//! - There is no approval channel. `codex exec` has no `--ask-for-approval`, only
//!   `--dangerously-bypass-approvals-and-sandbox`. So Tervin cannot gate Codex on this
//!   path, and it says so rather than showing a control that would never fire.
//!
//! ## What Tervin deliberately does not pass
//!
//! Not `--dangerously-bypass-approvals-and-sandbox`, and not `--dangerously-bypass-hook-trust`.
//! On `exec` Codex's own sandbox is the only thing standing between an agent and the
//! filesystem, and over the app-server it is what makes Codex ask at all: the gate sees
//! only what the sandbox would block. Turning it off to make Tervin's integration look
//! smoother would be trading the user's safety for our convenience.
//!
//! ## stdin is closed on purpose
//!
//! Observed, not assumed: with a prompt given as an argument *and* stdin left as a pipe,
//! `codex exec` prints "Reading additional input from stdin..." and appends whatever
//! arrives as a `<stdin>` block. An adapter that left stdin open would either hang or
//! silently extend the user's prompt with nothing.

use super::normalize::CodexNormalizer;
use crate::runtime::{
    AgentRuntime, AgentSession, Attachment, Discovery, FormAsker, LaunchConfig, LaunchedSession,
    OneText, PermissionState, Result, RuntimeDiagnostic, RuntimeError, Sent, SessionMetadata,
};
use async_trait::async_trait;
use parking_lot::Mutex;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tervin_core::capability::{Capabilities, CapabilityLevel};
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadState, Tier};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};

/// The default executable.
pub const DEFAULT_BINARY: &str = "codex";

/// Lines of stderr kept as diagnostics.
///
/// Codex logs a line per reconnect attempt and can produce a great many; the newest are
/// the ones that explain a failure.
const MAX_DIAGNOSTICS: usize = 40;

pub struct CodexRuntime {
    /// The catalogue and why there is none, as one value: see [`crate::runtime::Models`].
    catalogue: Mutex<crate::runtime::Models<crate::runtime::LaunchChoice>>,
    /// Tervin Rules, consulted when the app-server asks before running a command. `exec`
    /// never asks, so it never reaches this.
    arbiter: Option<Arc<dyn crate::runtime::PermissionArbiter>>,
    forms: Option<Arc<dyn FormAsker>>,
}

impl CodexRuntime {
    pub fn new() -> Self {
        Self {
            catalogue: Mutex::new(crate::runtime::Models::new()),
            arbiter: None,
            forms: None,
        }
    }

    pub fn with_arbiter(mut self, arbiter: Arc<dyn crate::runtime::PermissionArbiter>) -> Self {
        self.arbiter = Some(arbiter);
        self
    }

    pub fn with_forms(mut self, forms: Arc<dyn FormAsker>) -> Self {
        self.forms = Some(forms);
        self
    }

    fn identity_for(version: Option<String>) -> AgentIdentity {
        let mut identity = AgentIdentity::new("codex", "Codex", Tier::Structured);
        identity.version = version;
        identity
    }

    async fn refresh_catalogue(&self, program: &str) -> Option<String> {
        use crate::runtime::ModelList;
        // Not held across the read: a lock per write, and the generation decides whose
        // answer is kept.
        let generation = self.catalogue.lock().begin();
        let (list, note) = match read_catalogue(program, CATALOGUE_TIMEOUT).await {
            Ok(models) => (ModelList::Read(models), None),
            Err(reason) => {
                let note = format!(
                    "Could not enumerate Codex models: {reason} A profile's model still reaches the CLI."
                );
                (ModelList::Failed(note.clone()), Some(note))
            }
        };
        self.catalogue.lock().finish(generation, list);
        note
    }
}

// Discovery already runs several probes in parallel. Allow 1.5 seconds for this
// local subprocess (measured at 14 ms), then drop and kill it rather than delay
// the whole discovery wave for a CLI that never answers.
const CATALOGUE_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(1500);

#[derive(serde::Deserialize)]
struct Catalogue {
    models: Vec<CatalogueModel>,
}

#[derive(serde::Deserialize)]
struct CatalogueModel {
    slug: String,
    display_name: String,
    description: String,
    visibility: String,
    /// Optional because a catalogue that names no default for a model is a thing the
    /// empty row has to be able to say, rather than a level invented to fill the note.
    #[serde(default)]
    default_reasoning_level: Option<String>,
    /// Defaulted for the same reason: a model the catalogue lists no levels for gets no
    /// effort picker at all, which is not the same as one whose levels went unread.
    #[serde(default)]
    supported_reasoning_levels: Vec<CatalogueReasoningLevel>,
}

#[derive(serde::Deserialize)]
struct CatalogueReasoningLevel {
    effort: String,
    description: String,
}

/// The catalogue writes a level in lower case (`xhigh`); a picker row is a label.
fn effort_label(effort: &str) -> String {
    let mut chars = effort.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

/// One model's efforts, in the catalogue's own order, behind an empty row.
///
/// The empty row is there for the reason the model list has one: an empty selection
/// means "override nothing", and without a row for it a native select shows its first
/// real effort for a state that is not that. It names the level the catalogue reports as
/// this model's default rather than selecting it, because what runs with no override is
/// whatever `config.toml` and the profile already set, which the catalogue cannot see.
fn effort_choices(model: &CatalogueModel) -> Vec<crate::runtime::LaunchChoice> {
    if model.supported_reasoning_levels.is_empty() {
        return Vec::new();
    }
    let names_default = match model.default_reasoning_level.as_deref() {
        Some(level) => format!("Codex's catalogue names {level} as this model's default."),
        None => "Codex's catalogue names no default for this model.".to_string(),
    };
    let mut choices = vec![crate::runtime::LaunchChoice::new("", "Model default")
        .with_note(format!("Nothing is overridden. {names_default}"))];
    choices.extend(model.supported_reasoning_levels.iter().map(|level| {
        crate::runtime::LaunchChoice::new(level.effort.as_str(), effort_label(&level.effort))
            .with_note(level.description.as_str())
    }));
    choices
}

fn parse_catalogue(bytes: &[u8]) -> std::result::Result<Vec<crate::runtime::LaunchChoice>, String> {
    let catalogue: Catalogue = serde_json::from_slice(bytes)
        .map_err(|error| format!("Invalid catalogue JSON: {error}."))?;
    let models: Vec<_> = catalogue
        .models
        .into_iter()
        .filter(|model| model.visibility == "list")
        .map(|model| {
            let efforts = effort_choices(&model);
            crate::runtime::LaunchChoice::new(model.slug, model.display_name)
                .with_note(model.description)
                .with_efforts(efforts)
        })
        .collect();
    if models.is_empty() {
        Err("The CLI returned no visible models; Tervin could not establish a catalogue.".into())
    } else if models.iter().any(|model| model.value.trim().is_empty()) {
        Err("The CLI returned a model with no slug.".into())
    } else if models
        .iter()
        .flat_map(|model| &model.efforts)
        .any(|effort| {
            // The empty row is Tervin's own "override nothing", never sent.
            !effort.value.is_empty() && !crate::runtime::is_effort_token(&effort.value)
        })
    {
        // Without the value: it is the thing that could not be trusted.
        Err("The CLI returned a reasoning level Tervin cannot pass as a launch flag.".into())
    } else {
        Ok(models)
    }
}

async fn read_catalogue(
    program: &str,
    budget: std::time::Duration,
) -> std::result::Result<Vec<crate::runtime::LaunchChoice>, String> {
    let output = tokio::time::timeout(
        budget,
        Command::new(program)
            // The CLI documents --bundled as skipping refresh. Discovery must not
            // contact a provider, even when its cached catalogue has expired.
            .args(["debug", "models", "--bundled"])
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| {
        format!(
            "`codex debug models --bundled` exceeded its {} ms budget.",
            budget.as_millis()
        )
    })?
    .map_err(|error| format!("`codex debug models --bundled` could not start: {error}."))?;
    if !output.status.success() {
        return Err(format!(
            "`codex debug models --bundled` failed ({}).",
            output.status
        ));
    }
    parse_catalogue(&output.stdout)
}

impl Default for CodexRuntime {
    fn default() -> Self {
        Self::new()
    }
}

/// What Codex can and cannot do, each stated with its reason.
///
/// Nothing here is aspirational. Where a capability is absent the note says what would
/// have to change, because "unsupported" with no reason is indistinguishable from "not
/// implemented yet" and users deserve to know which.
pub fn codex_capabilities() -> Capabilities {
    Capabilities {
        tier: Tier::Structured,
        // Codex emits a `plan` item, so Tervin can *show* a plan. It cannot ask for one:
        // there is no plan-mode flag on `exec`.
        plan_mode: CapabilityLevel::Partial {
            note: "Codex reports a plan when it makes one, but `codex exec` has no way to ask for plan mode.".to_string(),
        },
        // Observed: `a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`
        // (tests/codex_app_server.rs, live, codex-cli 0.169.0) and, on `exec`,
        // `codex_exec_starts_each_command_in_a_fresh_shell` (tests/fresh_shell.rs, live,
        // 2026-11-16).
        resume: CapabilityLevel::Supported,
        fork: CapabilityLevel::unsupported(
            "`codex exec` can only go on with the original conversation, not copy it. Run Codex \
             as an app-server, or use Copy context bundle in the Thread's menu and paste it into \
             a new Thread.",
        ),
        compact: CapabilityLevel::unsupported(
            "`codex exec` takes no request to shorten a conversation; Codex as an app-server does. \
             Use Copy context bundle in the Thread's menu and paste it into a new Thread.",
        ),
        hold: CapabilityLevel::unsupported(
            "Each turn of `codex exec` is a process of its own, which ends with Tervin. Run Codex \
             as an app-server.",
        ),
        // Observed: the two `codex_*_starts_each_command_in_a_fresh_shell` runs (live, codex-cli
        // 0.169.0, 2026-11-16) read each command Codex ran from this stream, on both transports.
        tool_events: CapabilityLevel::Supported,
        // The item shape is the schema's (normalize.rs's header); no live run recorded one.
        file_edits: CapabilityLevel::partial(
            "Tervin reads the file changes Codex reports. No real Codex turn has been seen \
             reporting one yet, so Git is the record of what changed.",
        ),
        // The one that matters most, and the one an integration is most tempted to
        // overstate.
        native_permission_bridge: CapabilityLevel::Unsupported {
            reason: "`codex exec` is non-interactive: it has no approval request to answer, so Tervin Rules cannot gate it. Codex's own sandbox decides, and Tervin does not disable it.".to_string(),
        },
        mcp: CapabilityLevel::Partial {
            note: "Codex loads MCP servers from its own config; Tervin does not forward its list to it.".to_string(),
        },
        hooks: CapabilityLevel::Unsupported {
            reason: "Codex has its own hook system with its own trust model, which Tervin does not drive.".to_string(),
        },
        subagents: CapabilityLevel::Unknown,
        // A `reasoning` item arrives with a `summary` array, and the summary is real
        // text — `reasoning_is_marked_so_it_stays_out_of_prompt_search` reads it back
        // out of a real line. `Partial` rather than `Supported` because a summary is
        // what the runtime chose to say about its reasoning and not the reasoning: the
        // control shows what arrives, and the note is what stops that being read as the
        // whole chain.
        reasoning_text: CapabilityLevel::partial(
            "Codex sends a summary of its reasoning rather than the whole of it.",
        ),
        // Codex takes `-i` on a first prompt; Tervin does not pass it.
        image_input: CapabilityLevel::unsupported(
            "Tervin sends Codex text only and refuses an image rather than dropping it. Name the file's path in the prompt instead.",
        ),
        cost_reporting: CapabilityLevel::Partial {
            note: "Codex reports token counts, never money. Usage can estimate a cost from complete app-server totals when one listed model covers the whole thread.".to_string(),
        },
        // Observed: the 2026-11-16 live runs launched codex-cli 0.169.0 with `gpt-6-luna`.
        model_selection: CapabilityLevel::Supported,
        remote_execution: CapabilityLevel::Unknown,
        // Real, but worth qualifying: each turn is a fresh process resuming the thread.
        multi_turn: CapabilityLevel::Partial {
            note: "Each turn is a separate `codex exec resume`. The conversation continues; nothing is held open between turns.".to_string(),
        },
        // The limit `CodexHandle::send_input` enforces, stated where it can be read
        // before it is met.
        concurrent_turns: CapabilityLevel::Unsupported {
            reason: "`codex exec` runs one turn at a time, and nothing is held open between them: a second turn is a fresh `codex exec resume` of the same thread, so two at once would be two processes resuming the same conversation. Tervin refuses the second and says so. Start another Thread to work in parallel.".to_string(),
        },
        steer: CapabilityLevel::unsupported(
            "`codex exec` is one non-interactive turn with no channel to send more into it. Interrupt the turn and send the prompt as the next one.",
        ),
        // Shared by the app-server's set, which starts from this one: worded to be true of
        // both, the one that asks Tervin and the one that asks nothing.
        channel_relay: CapabilityLevel::unsupported(
            "Tervin relays nothing Codex asks to another channel. A request Codex sends Tervin is answered in this window.",
        ),
        skills: crate::skills::capability("codex"),
        interrupt: CapabilityLevel::Partial {
            note: "Tervin kills the running turn. Codex is not asked to wind down first, because a one-shot invocation has nothing to ask.".to_string(),
        },
    }
}

#[async_trait]
impl AgentRuntime for CodexRuntime {
    fn runtime_id(&self) -> &str {
        "codex"
    }

    fn identity(&self) -> AgentIdentity {
        Self::identity_for(None)
    }

    async fn discover(&self) -> Discovery {
        let mut notes = Vec::new();
        let located = crate::path::locate(DEFAULT_BINARY);
        // The resolved path when there is one, and the bare name when there is not:
        // an unresolvable name still has to reach the OS so the failure is `NotFound`.
        let program = crate::path::spawn_name(DEFAULT_BINARY);
        let output = Command::new(&program)
            .arg("--version")
            .stdin(Stdio::null())
            .output()
            .await;
        // A binary that ran is found, whatever its exit status and whatever the search
        // concluded: the same contradiction rule the notes below apply.
        let presence = match &output {
            Ok(_) => crate::runtime::Presence::Observed,
            Err(_) => crate::runtime::Presence::from(&located),
        };

        let (available, version) = match output {
            Ok(out) if out.status.success() => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                // `codex-cli 0.146.0` — take the version, not the whole line.
                let version = text.split_whitespace().last().map(str::to_string);
                (true, version)
            }
            Ok(_) => {
                notes.push(
                    "`codex --version` failed, so Tervin cannot tell which version is installed."
                        .to_string(),
                );
                (true, None)
            }
            Err(_) => (false, None),
        };

        if let Some(note) = self.refresh_catalogue(&program).await {
            notes.push(note);
        }
        // After the catalogue read, which is this row's last probe.
        let checked_at = crate::runtime::checked_now();

        // `Located` owns the wording: whether Codex is absent, or installed somewhere
        // this process's PATH does not reach, or unknown because the login shell would
        // not answer, are three different things to tell the reader. Withheld when the
        // version probe contradicts it: a binary that answered `--version` is
        // installed, whatever the search concluded.
        if located.path().is_some() || !available {
            if let Some(note) = located.note(DEFAULT_BINARY) {
                notes.push(note);
            }
        }
        if !available {
            notes.push("Install it with `npm i -g @openai/codex`.".to_string());
        } else {
            notes.push(discovery_note(self.arbiter.is_some()).to_string());
        }

        Discovery {
            presence,
            checked_at,
            runtime_id: "codex".to_string(),
            display_name: "Codex".to_string(),
            available,
            version: version.clone(),
            path: located.path().map(|p| p.display().to_string()),
            notes,
            capabilities: super::app_server::runtime_capabilities(self.arbiter.is_some()),
            endpoint: None,
        }
    }

    fn capabilities(&self) -> Capabilities {
        super::app_server::runtime_capabilities(self.arbiter.is_some())
    }

    fn launch_options(&self) -> crate::runtime::LaunchOptions {
        use crate::runtime::ModelList;
        // One lock, so the list and the sentence are from the same moment.
        let (mut models, models_absent) = match &self.catalogue.lock().list {
            ModelList::NotRead => (
                Vec::new(),
                Some(
                    "Codex's model catalogue is read during discovery, which has not run yet."
                        .into(),
                ),
            ),
            ModelList::Reading => (
                Vec::new(),
                Some("Codex's model catalogue is being read.".into()),
            ),
            ModelList::Read(list) => (list.clone(), None),
            ModelList::Failed(sentence) => (Vec::new(), Some(sentence.clone())),
        };
        if !models.is_empty() {
            // An empty selection leaves the profile/config in charge. Without this
            // row the native select would display its first model for that state.
            models.insert(
                0,
                crate::runtime::LaunchChoice::new("", "Profile default")
                    .with_note("Whatever the profile or the CLI's own configuration selects."),
            );
        }
        crate::runtime::LaunchOptions {
            // Observed in tests/shutdown_wait.rs:
            // `codex_shutdown_reaps_the_active_turn_and_stops_its_writes_before_returning`.
            observed_termination: tervin_core::CapabilityLevel::Supported,
            permission_level: tervin_core::CapabilityLevel::partial(
                "Under a Role that asks or only plans, or holds neither edit nor shell, Codex \
                 runs in its read-only sandbox and \
                 asks Tervin before it leaves it, so it cannot edit files with its own patch \
                 tool. Tools from your own MCP servers run outside that sandbox and are not \
                 held.",
            ),
            token_limit: tervin_core::CapabilityLevel::partial(
                "Codex does most of its work without asking Tervin, so past the limit its turn is \
                 stopped at its next token report. A Thread on `codex exec` is not counted.",
            ),
            models,
            models_absent,
            // Empty is the true statement here rather than a missing control: Codex's
            // catalogue defines efforts per model — two of its visible models accept
            // different sets — so there is no one list for the runtime. Each model row
            // carries its own, and `LaunchChoice::efforts` is where they are read.
            efforts: Vec::new(),
            // The two sandboxes a Thread can start in, which are the two in which Codex
            // still asks before acting outside it. `danger-full-access` is absent because
            // it is refused, and `exec` because it is a headless choice, not a picker row.
            modes: vec![
                crate::runtime::LaunchChoice::new("workspace-write", "Workspace write").with_note(
                    "Codex may read anywhere and write inside the Thread's directory. It asks before a command that would go further.",
                ),
                crate::runtime::LaunchChoice::new("read-only", "Read only").with_note(
                    "Codex may read and may not write. It asks before any command that would.",
                ),
            ],
        }
    }

    fn mcp_offer(&self, server: &crate::mcp::OfferedServer) -> Option<String> {
        Some(crate::mcp::shell_join(&server.codex_args()))
    }

    async fn launch(&self, config: LaunchConfig) -> Result<LaunchedSession> {
        start(config, None, false, self).await
    }

    async fn resume(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession> {
        start(config, Some(resume_id.to_string()), false, self).await
    }

    async fn take_back(
        &self,
        config: LaunchConfig,
    ) -> Result<(LaunchedSession, serde_json::Value)> {
        super::app_server::take_back(&config, self.arbiter.clone(), self.forms.clone()).await
    }

    async fn fork(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession> {
        start(config, Some(resume_id.to_string()), true, self).await
    }
}

/// What discovery says about the gate, before any Thread runs. Both transports are
/// named, because which one a launch gets is decided by the binary and not by the reader.
fn discovery_note(arbiter: bool) -> &'static str {
    if arbiter {
        "A Codex Thread runs over `codex app-server`: each command Codex asks to run outside its sandbox is put to you, to allow once or deny, and what the sandbox allows is observed. A `codex exec` one-shot, and a codex that does not run as an app-server, is observed only: `exec` has no approval request to answer."
    } else {
        "A Codex Thread runs over `codex app-server` with no Tervin Rules arbiter installed, so Tervin declines every approval Codex asks for and observes what its sandbox allows. A `codex exec` one-shot is observed only."
    }
}

/// The permission mode that selects `codex exec` over the app-server: chosen, not
/// fallen back to, so the session carries no fallback note.
pub const EXEC_MODE: &str = "exec";

/// A Codex prompt with its attachments before it as their text; neither way of running Codex is
/// sent an image.
pub(super) fn with_attachments(content: String, attachments: &[Attachment]) -> Result<OneText> {
    crate::runtime::with_attachments(content, attachments).ok_or_else(|| {
        RuntimeError::not_sent(RuntimeError::Unsupported {
            runtime: "codex".to_string(),
            feature: "an image attachment: Tervin sends Codex text only. Name the file's path in \
                      the prompt instead"
                .to_string(),
        })
    })
}

/// The launch's first turn, or `None` where the Thread starts with nothing to send.
pub(super) fn first_turn(config: &LaunchConfig) -> Result<Option<OneText>> {
    let prompt = config.prompt.clone().unwrap_or_default();
    let turn = with_attachments(prompt, &config.attachments)?;
    Ok((!turn.text.trim().is_empty()).then_some(turn))
}

/// Spawn one turn, and hand back the session that owns the rest of them.
async fn start(
    config: LaunchConfig,
    resume: Option<String>,
    fork: bool,
    runtime: &CodexRuntime,
) -> Result<LaunchedSession> {
    // Resolved once, against Tervin's own directory, and used for everything after: Codex
    // reads a relative `cwd` against the directory its child already runs in, so `repo`
    // spawned in `/w/repo` and sent as `repo` means `/w/repo/repo` to it.
    let mut config = LaunchConfig {
        cwd: absolute_cwd(&config.cwd)?,
        ..config
    };
    // Before anything is spawned, so an attachment Codex is not sent refuses the launch.
    let first = first_turn(&config)?;
    // After a profile's own arguments, and before the spawn: an error here starts nothing.
    let mut leaves_out = false;
    if let Some(mut leave) = config.leave_out.take() {
        if config.container.is_some() {
            const WHY: &str =
                "What this project has switched off is not left out of this session: \
                               Tervin does not know what Codex has in a container.";
            leave.notes = vec![WHY.into()];
        } else {
            let (args, unsaid) = leave.codex_args(&config).map_err(|why| {
                let source = std::io::Error::other(why);
                let runtime = "codex".into();
                RuntimeError::Launch { runtime, source }
            })?;
            leaves_out = !args.is_empty();
            config.extra_args.extend(args);
            leave.notes.extend(unsaid);
        }
        config.leave_out = Some(leave);
    }
    if let Some(server) = &config.offered_mcp {
        config.extra_args.extend(server.codex_args());
    }
    let (tx, rx) = mpsc::unbounded_channel();
    let binary = config
        .binary
        .clone()
        .filter(|b| !b.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_BINARY.to_string());
    // Resolved once, here, rather than on each turn: every turn is a fresh
    // `codex exec`, and a `.app` launched from Finder has launchd's PATH, which
    // reaches no npm-global or Homebrew directory. Against the profile's `PATH`
    // when it sets one, so pinning an install selects it rather than only being
    // handed to the process Tervin had already chosen.
    let program = crate::path::spawn_name_for(&binary, &config.env);

    // A Thread, new or resumed, goes to the app-server, which asks before acting outside
    // its sandbox; `exec` cannot be asked anything.
    let mut fell_back = None;
    // `exec` named as the mode is the explicit choice of the observed path.
    let wants_exec = config.permission_mode.as_deref() == Some(EXEC_MODE);
    if !wants_exec {
        match super::app_server::open(
            &config,
            &binary,
            &program,
            runtime.arbiter.clone(),
            runtime.forms.clone(),
            resume.as_deref(),
            fork,
        )
        .await?
        {
            super::app_server::Opened::Session(launched) => return Ok(launched),
            // What was asked of it may be what stopped it, and `exec` asks Tervin nothing (#1070).
            super::app_server::Opened::Unavailable(why) if leaves_out => {
                return Err(RuntimeError::Launch {
                    runtime: "codex".into(),
                    source: std::io::Error::other(format!(
                        "Codex did not start with what this project has switched off left out \
                         ({why}). Tervin did not start it another way, because then nothing it \
                         does would be asked about. See This project in Settings"
                    )),
                })
            }
            super::app_server::Opened::Unavailable(why) => fell_back = Some(why),
        }
    }
    // `codex exec resume` in the new directory would write into the original conversation.
    if fork {
        return Err(RuntimeError::Unsupported {
            runtime: "Codex".into(),
            feature: format!(
                "a fork on `codex exec`, which can only go on with the original conversation{}",
                fell_back.map_or(String::new(), |why| format!(
                    " (this codex did not answer as an app-server: {why})"
                ))
            ),
        });
    }
    // `exec` asks Tervin nothing, chosen or fallen back to, so nothing would hold the Role.
    if config.role_is_narrowed() && config.permission_level == tervin_core::PermissionLevel::AsRules
    {
        return Err(RuntimeError::Unsupported {
            runtime: "Codex".into(),
            feature: "a Role that holds fewer than all six kinds of tool here: this Thread would \
                      run on `codex exec`, which asks Tervin nothing, so nothing would hold the \
                      Role. Run Codex as an app-server, or launch it under another Role."
                .into(),
        });
    }
    if config.permission_level != tervin_core::PermissionLevel::AsRules {
        return Err(crate::runtime::no_gate_for_the_role(
            "Codex",
            "this Thread would run on `codex exec`, which asks Tervin nothing.",
        ));
    }
    let binary = program;

    let session = Arc::new(CodexSession {
        binary,
        tervin_thread: config.thread_id.clone(),
        cwd: config.cwd.clone(),
        model: config.model.clone(),
        effort: config.effort.clone(),
        extra_args: config.extra_args.clone(),
        env: config.env.clone(),
        container: config.container.clone(),
        events: tx,
        state: Mutex::new(Shared {
            normalizer: CodexNormalizer::new(
                CodexRuntime::identity_for(None),
                config.thread_id.clone(),
                config.cwd.clone(),
                // What the launcher named, falling back to the directory. Derived from
                // the directory alone, a Thread placed in a worktree of its own recorded
                // every event under the worktree's name, which is the Thread's id.
                config.project_name(),
            ),
            thread_id: resume.clone(),
            diagnostics: Vec::new(),
            running: false,
            last_exit: None,
            started: false,
        }),
        turn: tokio::sync::Mutex::new(None),
        stopped: AtomicBool::new(false),
    });

    for message in config.leave_out.into_iter().flat_map(|leave| leave.notes) {
        session.state.lock().diagnostics.push(RuntimeDiagnostic {
            severity: tervin_core::events::Severity::Warning,
            message,
            at: tervin_core::now(),
        });
    }
    if let Some(why) = fell_back {
        session.state.lock().diagnostics.push(RuntimeDiagnostic {
            severity: tervin_core::events::Severity::Warning,
            message: format!(
                "This codex did not answer as an app-server ({why}), so the Thread runs on \
                 `codex exec`, which Tervin can observe and cannot gate."
            ),
            at: tervin_core::now(),
        });
    }

    // A Thread may start without a prompt — the composer is where the first one is typed.
    if let Some(prompt) = first {
        session
            .clone()
            .run_turn(prompt, resume.map_or(Resume::Fresh, Resume::Thread))
            .await?;
    }

    Ok(LaunchedSession {
        session: Box::new(CodexHandle {
            inner: session.clone(),
        }),
        events: rx,
    })
}

/// The launch directory as an absolute path, read against Tervin's own when it is relative.
/// Symlinks are kept: the comparison with `thread/read`'s answer resolves those itself.
fn absolute_cwd(cwd: &str) -> Result<String> {
    let launch = |source| RuntimeError::Launch {
        runtime: "codex".into(),
        source,
    };
    // A lossy spelling would name a directory nobody asked for, so it is refused instead.
    std::path::absolute(cwd)
        .map_err(launch)?
        .into_os_string()
        .into_string()
        .map_err(|_| {
            launch(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Tervin's working directory is not valid UTF-8, so a relative launch directory cannot be named to Codex",
            ))
        })
}

/// Which conversation a turn continues.
enum Resume {
    /// A new one: the launch's first prompt, with no thread to resume.
    Fresh,
    /// The thread a resume named.
    Thread(String),
    /// Whatever the session has: its thread if Codex named one, a first turn if none has
    /// run, and a refusal if one ran and named nothing. Decided under the spawn lock.
    Next,
}

struct Shared {
    normalizer: CodexNormalizer,
    /// Codex's thread id, learned from the first `thread.started` and used to resume.
    thread_id: Option<String>,
    diagnostics: Vec<RuntimeDiagnostic>,
    running: bool,
    last_exit: Option<i32>,
    /// Whether a turn has ever been spawned. A Thread launched with no prompt has not, and
    /// its first prompt starts a fresh turn; one whose first turn ran and named no id
    /// cannot be resumed.
    started: bool,
}

struct CodexSession {
    binary: String,
    /// Tervin's Thread, which is not Codex's.
    ///
    /// `Shared::thread_id` beside this is Codex's own session id, learned from its
    /// output and used to resume. This one comes from the launch and is what every
    /// event has to be stamped with: an event that does not carry it belongs to no
    /// Thread, so nothing can group it, reopen it, or find it again after a restart.
    tervin_thread: tervin_core::ThreadId,
    cwd: String,
    model: Option<String>,
    /// The reasoning effort this Thread launched with, applied to every turn.
    ///
    /// Held for the same reason `model` is: `codex exec` is one process per turn, so a
    /// choice made at launch has to be re-passed on each one or a Thread would drift to
    /// the config default after its first.
    effort: Option<String>,
    extra_args: Vec<String>,
    env: Vec<(String, String)>,
    /// A container launch's container: each turn's client starts one under this name,
    /// and the turn's reaper removes it before the next can start (008, A1 part 1).
    container: Option<crate::isolation::ContainerIdentity>,
    events: mpsc::UnboundedSender<TervinEvent>,
    state: Mutex<Shared>,
    /// The reaper owns the child so waiting never prevents another caller killing it.
    /// This lock also serializes a new spawn with permanent session shutdown.
    turn: tokio::sync::Mutex<Option<TurnProcess>>,
    stopped: AtomicBool,
}

struct TurnProcess {
    stop: Option<oneshot::Sender<()>>,
    reaped: crate::runtime::Reaped,
}

/// The arguments for one turn, after the binary and any user-supplied extra args.
///
/// Split out from the spawn so the exact argv is assertable. The shape a follow-up turn
/// takes is the part that is easy to get wrong: `resume` is a subcommand of `exec`, and
/// it accepts a strict subset of `exec`'s options.
fn turn_args(
    resume: Option<&str>,
    model: Option<&str>,
    effort: Option<&str>,
    prompt: &str,
) -> Result<Vec<String>> {
    let mut args = vec!["exec".to_string()];

    // Resume before the flags, because `resume` is a subcommand of `exec`.
    if let Some(id) = resume {
        args.push("resume".to_string());
        args.push(id.to_string());
    }

    args.push("--json".to_string());
    // Tervin opens panes in directories that are not always repositories.
    args.push("--skip-git-repo-check".to_string());

    if let Some(model) = model {
        args.push("--model".to_string());
        args.push(model.to_string());
    }

    // Effort has no flag of its own: `codex` carries it in `~/.codex/config.toml` as
    // `model_reasoning_effort`, and `-c key=value` is the CLI's own way of overriding
    // that for one invocation. So this is the same control the CLI has, reached the way
    // the CLI reaches it, rather than a Tervin invention layered beside it.
    //
    // Unquoted, and quoting would not change what Codex reads: its override parser
    // (`codex-rs/utils/cli/src/config_override.rs` upstream, read on 2026-11-16; codex-cli
    // 0.180.0 was seen to run at the effort given, 2026-12-29) parses the value as TOML first and falls back to a bare string, so a
    // quoted string loses its delimiters. What keeps the value the word that was chosen
    // is `is_effort_token`, which admits nothing TOML reads as anything but a bare word.
    if let Some(effort) = effort {
        if !crate::runtime::is_effort_token(effort) {
            return Err(crate::runtime::effort_refusal("codex"));
        }
        args.push("-c".to_string());
        args.push(format!("model_reasoning_effort={effort}"));
    }

    args.push(prompt.to_string());
    Ok(args)
}

impl CodexSession {
    /// Send one event, stamped with the Thread it belongs to.
    ///
    /// Every emit goes through here rather than touching `events` directly. The adapter
    /// had two send sites and neither stamped, so all 37 Codex events in a real profile
    /// were recorded against no Thread at all while every Claude event carried one.
    fn emit(&self, event: TervinEvent) -> bool {
        self.events
            .send(event.with_thread(self.tervin_thread.clone()))
            .is_ok()
    }

    /// Run one turn to completion, streaming its events.
    async fn run_turn(self: Arc<Self>, prompt: OneText, resume: Resume) -> Result<Sent> {
        let mut turn = self.turn.lock().await;
        if self.stopped.load(Ordering::SeqCst) {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        if self.state.lock().running {
            return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: "a second turn while one is running: `codex exec` runs one at a time"
                    .into(),
            }));
        }
        // Decided under the spawn lock, so two first prompts racing on an empty Thread cannot
        // both see "never started" and fork it into two conversations.
        let resume = match resume {
            Resume::Fresh => None,
            Resume::Thread(id) => Some(id),
            Resume::Next => {
                let state = self.state.lock();
                match (state.thread_id.clone(), state.started) {
                    (Some(id), _) => Some(id),
                    (None, false) => None,
                    (None, true) => {
                        return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                            runtime: "codex".to_string(),
                            feature: "continuing a session Codex never gave an id for; start a new Thread"
                                .to_string(),
                        }))
                    }
                }
            }
        };
        if let Some(container) = &self.container {
            // The previous turn's container was confirmed removed, or no turn starts.
            let previous = turn.as_ref().and_then(|t| t.reaped.borrow().clone());
            if let Some(Err(removal)) = previous {
                self.stopped.store(true, Ordering::SeqCst);
                return Err(RuntimeError::not_sent(RuntimeError::ContainerUnconfirmed {
                    container: Box::new(container.clone()),
                    cause: "the previous turn ended".into(),
                    removal,
                }));
            }
            // Cleared before every spawn, so a crash between this spawn and its record is
            // never read as the previous, finished client (A1 part 8).
            let record = container.record.clone();
            let cleared =
                tokio::task::spawn_blocking(move || crate::isolation::clear_client(&record))
                    .await
                    .unwrap_or_else(|e| Err(e.to_string()));
            if let Err(why) = cleared {
                self.stopped.store(true, Ordering::SeqCst);
                return Err(RuntimeError::not_sent(RuntimeError::Protocol(format!(
                    "the container record could not be cleared before this turn: {why}"
                ))));
            }
        }
        let mut command = Command::new(&self.binary);
        for arg in &self.extra_args {
            command.arg(arg);
        }
        for arg in turn_args(
            resume.as_deref(),
            self.model.as_deref(),
            self.effort.as_deref(),
            &prompt.text,
        )
        .map_err(RuntimeError::not_sent)?
        {
            command.arg(arg);
        }

        crate::runtime::apply_env(&mut command, &self.env);
        command
            // The working directory is set on the process rather than passed as `-C`,
            // because `-C` is an option on `exec` and not on `exec resume`: passing it
            // to a follow-up turn is a clap parse error, and the turn exits 2 having run
            // nothing. Every other adapter here sets `current_dir` for the same reason
            // it is right — it is the one mechanism both subcommands honour.
            .current_dir(&self.cwd)
            // Closed deliberately: with a prompt argument and a piped stdin, `codex exec`
            // waits on stdin and appends it to the prompt.
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        // A spawn that failed ran nothing.
        let mut child = command.spawn().map_err(|source| {
            RuntimeError::not_sent(RuntimeError::Launch {
                runtime: self.binary.clone(),
                source,
            })
        })?;

        // The prompt is on the process's command line, so a spawned turn has it. Emitted here,
        // before the readers start, so nothing the turn prints can precede it.
        let prompted = {
            let mut state = self.state.lock();
            state.started = true;
            state.normalizer.event(
                prompt
                    .text
                    .lines()
                    .next()
                    .unwrap_or("")
                    .chars()
                    .take(120)
                    .collect::<String>(),
                prompt.prompted(),
            )
        };
        let prompt_event = prompted.id.clone();
        self.emit(prompted);

        let stdout = child.stdout.take().ok_or_else(|| {
            RuntimeError::possibly_sent(RuntimeError::Protocol(
                "codex produced no stdout to read".to_string(),
            ))
        })?;
        let stderr = child.stderr.take();

        if let Some(container) = &self.container {
            let (record, pid) = (container.record.clone(), child.id().unwrap_or_default());
            let recorded =
                tokio::task::spawn_blocking(move || crate::isolation::record_client(&record, pid))
                    .await
                    .unwrap_or_else(|e| Err(e.to_string()));
            if let Err(why) = recorded {
                // Nothing was written to this client; it is stopped, and no turn follows.
                self.stopped.store(true, Ordering::SeqCst);
                let _ = child.kill().await;
                let _ = child.wait().await;
                let removed = crate::isolation::after_client_reaped(Some(container), &self.cwd);
                return Err(RuntimeError::possibly_sent(match removed.await {
                    Ok(()) => RuntimeError::Protocol(why),
                    Err(removal) => {
                        // Kept for a later Stop to answer with, as a turn that ran keeps its own.
                        let reaped = tokio::sync::watch::channel(Some(Err(removal.clone()))).1;
                        *turn = Some(TurnProcess { stop: None, reaped });
                        RuntimeError::ContainerUnconfirmed {
                            container: Box::new(container.clone()),
                            cause: why,
                            removal,
                        }
                    }
                }));
            }
        }

        self.state.lock().running = true;
        let (stop_tx, stop_rx) = oneshot::channel::<()>();
        let (reaped_tx, reaped_rx) = tokio::sync::watch::channel(None);
        *turn = Some(TurnProcess {
            stop: Some(stop_tx),
            reaped: reaped_rx,
        });

        // stdout: the protocol. Answers whether it said the turn is over, which the reaper asks.
        let stdout_pump = {
            let session = self.clone();
            tokio::spawn(async move {
                let mut ended = false;
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let mut state = session.state.lock();
                    let events = state.normalizer.line(&line);
                    // Learned once, then used for every following turn.
                    if state.thread_id.is_none() {
                        state.thread_id = state.normalizer.session_id().map(str::to_string);
                    }
                    // Sent while the lock is held: the next turn's reader can start
                    // before this one has finished, and a completion and the test result
                    // read from the same line must reach the channel side by side. A send
                    // on an unbounded channel neither blocks nor takes a lock.
                    for event in events {
                        ended |= (event.payload.announces_state()).is_some_and(|s| s.is_terminal());
                        if !session.emit(event) {
                            // Nobody is listening any more; the Thread is gone.
                            return true;
                        }
                    }
                }
                ended
            })
        };

        // stderr: logs, never the protocol. Kept as diagnostics so a failure has an
        // explanation, and deliberately not parsed — a tracing line is not an event.
        let stderr_pump = stderr.map(|stderr| {
            let session = self.clone();
            // The lines are returned as well as recorded, so the reaper can say why a
            // turn died instead of reporting a bare exit code it cannot explain.
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                let mut seen: Vec<String> = Vec::new();
                while let Ok(Some(line)) = lines.next_line().await {
                    let line = line.trim().to_string();
                    if line.is_empty() {
                        continue;
                    }
                    let mut state = session.state.lock();
                    if state.diagnostics.len() >= MAX_DIAGNOSTICS {
                        state.diagnostics.remove(0);
                    }
                    state.diagnostics.push(RuntimeDiagnostic {
                        severity: tervin_core::events::Severity::Info,
                        message: line.clone(),
                        at: tervin_core::now(),
                    });
                    drop(state);
                    if seen.len() >= MAX_DIAGNOSTICS {
                        seen.remove(0);
                    }
                    seen.push(line);
                }
                seen
            })
        });

        // Reap it, so a Thread whose turn died reports that rather than sitting idle.
        {
            let session = self.clone();
            tokio::spawn(async move {
                let finished = tokio::select! {
                    status = child.wait() => Some(status),
                    _ = stop_rx => None,
                };
                let interrupted = finished.is_none();
                let status = match finished {
                    Some(status) => status,
                    None => {
                        let _ = child.kill().await;
                        child.wait().await
                    }
                };
                // A turn's container is removed before the turn reports finished, so the
                // next turn, under the same name, never starts beside it.
                let (published, _) = crate::isolation::reaped_and_said(
                    session.container.as_ref(),
                    &session.cwd,
                    &status,
                )
                .await;
                let _ = reaped_tx.send(Some(published));

                // Drained before the exit is reported, not concurrently with it: stderr
                // reaches EOF when the process goes, so awaiting the pump is what makes
                // the reason available at the moment there is a failure to explain.
                let said = match stderr_pump {
                    Some(handle) => handle.await.unwrap_or_default(),
                    None => Vec::new(),
                };
                let ended = stdout_pump.await.unwrap_or_default();

                let code = status.ok().and_then(|s| s.code());
                let mut state = session.state.lock();
                state.running = false;
                state.last_exit = code;
                drop(state);

                // A non-zero exit with no `turn.failed` on the wire means the process
                // died before it could say why — reported rather than swallowed. So is an exit
                // that leaves a turn open, or the Thread reads as working with nothing running.
                if interrupted && !ended && !session.stopped.load(Ordering::SeqCst) {
                    session.emit(TervinEvent::new(
                        CodexRuntime::identity_for(None),
                        "Interrupted from Tervin.",
                        EventPayload::ThreadState {
                            state: ThreadState::Interrupted,
                        },
                    ));
                } else if !interrupted && (code.unwrap_or(0) != 0 || !ended) {
                    let event = TervinEvent::new(
                        CodexRuntime::identity_for(None),
                        {
                            let process = crate::isolation::exited_process(
                                session.container.as_ref(),
                                "codex",
                            );
                            let exit = match code {
                                Some(0) => {
                                    format!("{process} exited and never said its turn ended")
                                }
                                Some(code) => format!("{process} exited {code}"),
                                None => format!("{process} was terminated"),
                            };
                            match crate::runtime::reason_from_stderr(&said) {
                                Some(reason) => format!("{exit}: {reason}"),
                                None => exit,
                            }
                        },
                        EventPayload::ThreadState {
                            state: ThreadState::Failed,
                        },
                    );
                    session.emit(event);
                }
            });
        }

        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }
}

/// The handle the app layer holds.
struct CodexHandle {
    inner: Arc<CodexSession>,
}

#[async_trait]
impl AgentSession for CodexHandle {
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        if self.inner.stopped.load(Ordering::SeqCst) {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        let content = with_attachments(content, &attachments)?;
        if self.inner.state.lock().running {
            return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                runtime: "codex".to_string(),
                feature: "a second turn while one is running: `codex exec` runs one at a time"
                    .to_string(),
            }));
        }

        // Whether this is a first turn or a resume is decided inside `run_turn`, under the
        // spawn lock.
        self.inner.clone().run_turn(content, Resume::Next).await
    }

    async fn interrupt(&self) -> Result<()> {
        // Killed rather than asked to stop: a one-shot invocation has no protocol for
        // winding down, and pretending to ask would just delay the kill.
        if let Some(turn) = self.inner.turn.lock().await.as_mut() {
            if let Some(stop) = turn.stop.take() {
                let _ = stop.send(());
            }
        }
        Ok(())
    }

    async fn set_permission_mode(&self, _mode: &str) -> Result<()> {
        Err(RuntimeError::Unsupported {
            runtime: "codex".to_string(),
            feature: "changing the permission mode mid-session: the sandbox and approval policy are fixed when the turn starts and cannot be changed"
                .to_string(),
        })
    }

    fn session_metadata(&self) -> SessionMetadata {
        let state = self.inner.state.lock();
        SessionMetadata {
            resume_id: state.thread_id.clone(),
            // `exec --json` has not reported a model. A launch request is no report.
            model: None,
            // Fixed at launch and not changeable, which `set_permission_mode` refuses.
            permission_mode: Some("codex sandbox".to_string()),
            reported_mode: None,
            runtime_version: None,
            tools: Vec::new(),
            mcp_servers: Vec::new(),
            slash_commands: Vec::new(),
            hook_runs: Vec::new(),
            // Tervin registers no hook on Codex (the follow-up spec's, after 029's review).
            tervin_hook_events: Vec::new(),
            plugins: Vec::new(),
            skills: Vec::new(),
            workspace_trusted: None,
            // No modes: `codex exec` has no plan mode to switch into, so offering a
            // picker would be offering something that cannot work.
            modes: Vec::new(),
            // Codex reads its own AGENTS.md and config, and does not report which files it
            // loaded. Listing a guess here would put unverified paths in the Bridge panel.
            instruction_sources: Vec::new(),
            cwd: Some(self.inner.cwd.clone()),
            // `exec --json` has no handshake; spec 027 records the app-server's.
            protocol: None,
        }
    }

    fn permissions(&self) -> PermissionState {
        PermissionState {
            mode: "codex sandbox".to_string(),
            // False, and this is the field the UI keys off to decide whether to show an
            // approval control at all.
            tervin_can_intercept: false,
            // The honest statement, and the same one the capability carries. A user
            // reading this needs to know Tervin is not the thing deciding.
            explanation:
                "Codex's own sandbox decides what runs. `codex exec` has no approval request to answer, so Tervin Rules cannot gate this session. Tervin does not pass the flags that would disable Codex's sandbox."
                    .to_string(),
            denials: Vec::new(),
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        let state = self.inner.state.lock();
        let mut out = state.diagnostics.clone();
        // Surfaced rather than left in a log: a protocol change shows up here first.
        let unrecognised = state.normalizer.unrecognised();
        if unrecognised > 0 {
            out.push(RuntimeDiagnostic {
                severity: tervin_core::events::Severity::Warning,
                message: format!(
                    "{unrecognised} line(s) from codex were not recognised. They are on the timeline as unclassified rather than dropped; a jump here usually means Codex changed its output format."
                ),
                at: tervin_core::now(),
            });
        }
        out
    }

    fn capabilities(&self) -> Capabilities {
        codex_capabilities()
    }

    fn is_running(&self) -> bool {
        self.inner.state.lock().running
    }

    /// A stopped session accepts nothing; between turns an id makes it resumable.
    ///
    /// The trait's liveness default is wrong here: nothing is held open between turns, so
    /// `is_running` is false the moment a turn ends and stays false however resumable the
    /// session is. Keyed on liveness, every prompt after the first forked a new Thread.
    fn accepts_input(&self) -> bool {
        let state = self.inner.state.lock();
        // A Thread that has run no turn takes its first prompt; after that, only one with an
        // id to resume.
        !self.inner.stopped.load(Ordering::SeqCst) && (state.thread_id.is_some() || !state.started)
    }

    /// The condition `send_input` refuses on, read before it is met rather than after.
    fn turn_active(&self) -> bool {
        self.inner.state.lock().running
    }

    async fn shutdown(&self) -> Result<()> {
        self.shutdown_and_wait().await
    }

    async fn shutdown_and_wait(&self) -> Result<()> {
        let reaped = {
            let mut turn = self.inner.turn.lock().await;
            // Closing under the spawn lock prevents a follow-up process appearing
            // between the cleanup caller's observation and its filesystem work.
            self.inner.stopped.store(true, Ordering::SeqCst);
            turn.as_mut().map(|turn| {
                if let Some(stop) = turn.stop.take() {
                    let _ = stop.send(());
                }
                turn.reaped.clone()
            })
        };
        if let Some(reaped) = reaped {
            crate::runtime::wait_for_reaped(&reaped).await?;
        }
        self.inner.state.lock().running = false;
        Ok(())
    }
}

#[cfg(test)]
mod effort_tests {
    use super::*;

    #[test]
    fn effort_travels_as_the_config_override_the_cli_itself_uses() {
        // `codex exec` has no `--effort`. The CLI carries reasoning effort in
        // `~/.codex/config.toml` as `model_reasoning_effort`, and `-c key=value` is its
        // own documented way of overriding that for one invocation — so this is the same
        // control the CLI has, reached the way the CLI reaches it.
        let args = turn_args(None, None, Some("xhigh"), "hi").unwrap();
        let i = args
            .iter()
            .position(|a| a == "-c")
            .expect("no config override was passed");
        assert_eq!(args[i + 1], "model_reasoning_effort=xhigh");
        // Before the prompt, which is positional and must stay last.
        assert_eq!(args.last().map(String::as_str), Some("hi"));
    }

    #[test]
    fn an_effort_outside_the_token_syntax_never_reaches_codex_argv() {
        for effort in ["\"high\"", "true", "-x"] {
            let refused = turn_args(None, None, Some(effort), "hi");
            assert!(refused.is_err(), "{effort:?} became argv: {refused:?}");
        }
    }

    #[test]
    fn no_effort_means_no_override_rather_than_an_empty_one() {
        // An empty selection is "whatever the profile or config.toml already sets", and
        // `-c model_reasoning_effort=` would be a different thing entirely.
        let args = turn_args(None, None, None, "hi").unwrap();
        assert!(!args.iter().any(|a| a == "-c"), "args were {args:?}");
    }

    #[test]
    fn codex_does_not_offer_one_effort_list_for_every_model() {
        assert!(CodexRuntime::new().launch_options().efforts.is_empty());
    }

    /// The shape `codex debug models --bundled` returns, trimmed to the fields Tervin
    /// reads and to two of the models the installed binary lists. Their level sets
    /// genuinely differ — `gpt-5.6-luna` takes `max` and `gpt-5.5` does not — which is
    /// the fact that makes one runtime-wide list impossible rather than merely awkward.
    const CATALOGUE_WITH_LEVELS: &str = r#"{"models":[
        {"slug":"gpt-5.6-luna","display_name":"GPT-5.6-Luna","description":"Everyday work.",
         "visibility":"list","default_reasoning_level":"medium",
         "supported_reasoning_levels":[
           {"effort":"low","description":"Fast responses with lighter reasoning"},
           {"effort":"medium","description":"Balances speed and reasoning depth for everyday tasks"},
           {"effort":"high","description":"Greater reasoning depth for complex problems"},
           {"effort":"xhigh","description":"Extra high reasoning depth for complex problems"},
           {"effort":"max","description":"Maximum reasoning depth for the hardest problems"}]},
        {"slug":"gpt-5.5","display_name":"GPT-5.5","description":"The generation before it.",
         "visibility":"list","default_reasoning_level":"medium",
         "supported_reasoning_levels":[
           {"effort":"low","description":"Fast responses with lighter reasoning"},
           {"effort":"medium","description":"Balances speed and reasoning depth for everyday tasks"},
           {"effort":"high","description":"Greater reasoning depth for complex problems"},
           {"effort":"xhigh","description":"Extra high reasoning depth for complex problems"}]}
    ]}"#;

    fn luna() -> crate::runtime::LaunchChoice {
        parse_catalogue(CATALOGUE_WITH_LEVELS.as_bytes())
            .expect("the fixture is the catalogue's own shape")
            .into_iter()
            .find(|model| model.value == "gpt-5.6-luna")
            .expect("the fixture lists it")
    }

    #[test]
    fn a_codex_model_carries_the_efforts_the_catalogue_lists_for_it() {
        let model = luna();
        // Behind the empty row, in the catalogue's own order, with the catalogue's own
        // description on each. Nothing here is a list written in this repository.
        assert_eq!(
            model
                .efforts
                .iter()
                .map(|effort| (effort.value.as_str(), effort.label.as_str()))
                .collect::<Vec<_>>(),
            vec![
                ("", "Model default"),
                ("low", "Low"),
                ("medium", "Medium"),
                ("high", "High"),
                ("xhigh", "Xhigh"),
                ("max", "Max"),
            ]
        );
        assert_eq!(
            model.efforts[3].note.as_deref(),
            Some("Greater reasoning depth for complex problems")
        );
        // One level: an effort row never carries efforts of its own, and a reader that
        // descended into one would be reading a structure nothing produces.
        assert!(model.efforts.iter().all(|effort| effort.efforts.is_empty()));
    }

    #[test]
    fn a_models_default_reasoning_level_is_named_rather_than_preselected() {
        let model = luna();
        let default = &model.efforts[0];
        // An empty value is "override nothing", which is not the same as sending the
        // catalogue's default: `config.toml` and the profile are what actually decide,
        // and neither is visible from here. So the row names the level and stops.
        assert_eq!(default.value, "");
        assert!(
            default
                .note
                .as_deref()
                .is_some_and(|note| note.contains("medium")),
            "{default:?}"
        );
        assert_ne!(model.efforts[2].value, "");
    }

    #[test]
    fn an_effort_a_model_does_not_accept_is_not_offered_for_it() {
        let models = parse_catalogue(CATALOGUE_WITH_LEVELS.as_bytes()).unwrap();
        let levels = |slug: &str| {
            models
                .iter()
                .find(|model| model.value == slug)
                .unwrap()
                .efforts
                .iter()
                .map(|effort| effort.value.clone())
                .collect::<Vec<_>>()
        };
        assert!(levels("gpt-5.6-luna").contains(&"max".to_string()));
        assert!(!levels("gpt-5.5").contains(&"max".to_string()));
        assert_ne!(levels("gpt-5.6-luna"), levels("gpt-5.5"));
    }

    #[test]
    fn a_model_the_catalogue_lists_no_levels_for_claims_none_of_its_own() {
        // Neither field is present here. Empty means "the runtime-wide list still
        // applies", so inventing an empty default row would turn that silence into a
        // claim that the model has exactly one effort and it is "change nothing".
        let models = parse_catalogue(
            br#"{"models":[{"slug":"silent","display_name":"Silent","description":"No levels named.","visibility":"list"}]}"#,
        )
        .unwrap();
        assert!(models[0].efforts.is_empty());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_models_offered_are_exactly_the_real_binarys_visible_catalogue() {
        let Some(binary) = tervin_core::binaries::which(DEFAULT_BINARY) else {
            return;
        };
        // Wider than discovery's 1.5-second budget so the reference read can survive
        // a loaded test host, while a hung installed binary still cannot stall the suite.
        let output = tokio::time::timeout(
            std::time::Duration::from_secs(5),
            Command::new(binary)
                .args(["debug", "models", "--bundled"])
                .stdin(Stdio::null())
                .kill_on_drop(true)
                .output(),
        )
        .await
        .expect("the real catalogue probe must finish")
        .expect("the real Codex must start");
        assert!(output.status.success(), "{output:?}");
        let body: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        let expected: Vec<_> = body["models"]
            .as_array()
            .expect("Codex must report its catalogue")
            .iter()
            .filter(|model| model["visibility"] == "list")
            .map(|model| {
                crate::runtime::LaunchChoice::new(
                    model["slug"].as_str().unwrap(),
                    model["display_name"].as_str().unwrap(),
                )
                .with_note(model["description"].as_str().unwrap())
            })
            .collect();
        assert!(
            !expected.is_empty(),
            "the installed catalogue offered nothing"
        );
        let runtime = CodexRuntime::new();
        runtime.discover().await;
        let offered = runtime.launch_options().models;
        assert_eq!(offered[0].value, "");
        // Compared without the efforts, which the reference above does not build: the
        // claim here is about which models are offered, and the claim about which
        // efforts travel with each is the assertion below.
        let named: Vec<_> = offered[1..]
            .iter()
            .map(|choice| {
                let mut bare = choice.clone();
                bare.efforts = Vec::new();
                bare
            })
            .collect();
        assert_eq!(named, expected);

        // Every visible model the installed binary lists carries that model's own
        // levels, in the binary's order, behind the empty row. Read out of the same
        // JSON the adapter parsed, so a level the catalogue names and Tervin drops is a
        // failure here rather than an absence nobody sees.
        for model in body["models"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|model| model["visibility"] == "list")
        {
            let slug = model["slug"].as_str().unwrap();
            let row = offered
                .iter()
                .find(|choice| choice.value == slug)
                .unwrap_or_else(|| panic!("{slug} is missing from the picker"));
            let mut want = vec![String::new()];
            want.extend(
                model["supported_reasoning_levels"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|level| level["effort"].as_str().unwrap().to_string()),
            );
            assert_eq!(
                row.efforts
                    .iter()
                    .map(|effort| effort.value.clone())
                    .collect::<Vec<_>>(),
                want,
                "{slug}"
            );
        }
        // And the runtime still names no single list, because the models disagree.
        assert!(runtime.launch_options().efforts.is_empty());
    }

    const CATALOGUE: &str = r#"{"models":[
        {"slug":"listed","display_name":"Listed","description":"Visible model",
         "visibility":"list","supported_in_api":false},
        {"slug":"internal","display_name":"Internal","description":"Hidden model",
         "visibility":"hide","supported_in_api":true}
    ]}"#;

    #[test]
    fn catalogue_visibility_decides_the_rows_not_api_availability() {
        let models = parse_catalogue(CATALOGUE.as_bytes()).unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].value, "listed");
        assert_eq!(models[0].label, "Listed");
        assert_eq!(models[0].note.as_deref(), Some("Visible model"));
    }

    #[test]
    fn an_unrecognised_or_empty_catalogue_is_not_a_successful_empty_picker() {
        for body in [
            "not json",
            "{}",
            r#"{"models":[]}"#,
            r#"{"models":[{"slug":"missing-fields"}]}"#,
            r#"{"models":[{"slug":"hidden","display_name":"Hidden","description":"",
                "visibility":"hide"}]}"#,
            r#"{"models":[{"slug":" ","display_name":"Broken","description":"",
                "visibility":"list"}]}"#,
        ] {
            let error = parse_catalogue(body.as_bytes()).expect_err(body);
            assert!(!error.trim().is_empty(), "{body}");
        }
    }

    #[tokio::test]
    async fn a_failed_catalogue_refresh_explains_itself_and_removes_stale_choices() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = CodexRuntime::new();
        let binary = fake_codex(dir.path(), &[CATALOGUE], 0);
        assert_eq!(runtime.refresh_catalogue(&binary).await, None);
        assert_eq!(runtime.launch_options().models[1].value, "listed");
        assert_eq!(runtime.launch_options().models_absent, None);
        for (body, status) in [("broken", 0), (CATALOGUE, 2), (r#"{"models":[]}"#, 0)] {
            fake_codex(dir.path(), &[body], status);
            let note = runtime.refresh_catalogue(&binary).await.unwrap();
            assert!(note.contains("Could not enumerate Codex models"), "{note}");
            assert!(
                note.contains("profile's model still reaches the CLI"),
                "{note}"
            );
            let options = runtime.launch_options();
            assert!(options.models.is_empty());
            // The sentence where the picker would be is the one discovery wrote.
            assert_eq!(options.models_absent.as_deref(), Some(note.as_str()));
        }
    }

    #[test]
    fn before_discovery_has_run_codex_says_its_catalogue_has_not_been_read() {
        let options = CodexRuntime::new().launch_options();
        assert!(options.models.is_empty());
        assert_eq!(
            options.models_absent.as_deref(),
            Some("Codex's model catalogue is read during discovery, which has not run yet.")
        );
    }

    /// A `codex` that answers with `catalogue` once `gate` no longer exists.
    fn held_codex(dir: &std::path::Path, gate: &std::path::Path, catalogue: &str) -> String {
        let binary = fake_codex(dir, &[], 0);
        std::fs::write(
            &binary,
            format!(
                "#!/bin/sh\nwhile [ -e {} ]; do sleep 0.02; done\nprintf '%s\\n' {}\n",
                shell_quote(&gate.display().to_string()),
                shell_quote(catalogue)
            ),
        )
        .unwrap();
        binary
    }

    async fn until_reading(runtime: &CodexRuntime) {
        for _ in 0..500 {
            if runtime.launch_options().models_absent.as_deref()
                == Some("Codex's model catalogue is being read.")
            {
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(2)).await;
        }
        panic!("the refresh never said it was reading");
    }

    #[tokio::test]
    async fn while_the_catalogue_is_being_read_codex_says_so_and_offers_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = Arc::new(CodexRuntime::new());
        // A list from an earlier read, which must not be offered while the next is pending.
        let earlier = fake_codex(dir.path(), &[CATALOGUE], 0);
        assert_eq!(runtime.refresh_catalogue(&earlier).await, None);

        let held = tempfile::tempdir().unwrap();
        let gate = held.path().join("gate");
        std::fs::write(&gate, "").unwrap();
        let binary = held_codex(held.path(), &gate, CATALOGUE);
        let reading = {
            let runtime = runtime.clone();
            tokio::spawn(async move { runtime.refresh_catalogue(&binary).await })
        };
        until_reading(&runtime).await;
        assert!(runtime.launch_options().models.is_empty());
        std::fs::remove_file(&gate).unwrap();
        assert_eq!(reading.await.unwrap(), None);
        let options = runtime.launch_options();
        assert_eq!(options.models[1].value, "listed");
        assert_eq!(options.models_absent, None);
    }

    #[tokio::test]
    async fn a_catalogue_read_that_started_first_and_finished_last_does_not_replace_the_newer_one()
    {
        let older_catalogue = CATALOGUE.replace("\"listed\"", "\"older\"");
        let newer_catalogue = CATALOGUE.replace("\"listed\"", "\"newer\"");
        let runtime = Arc::new(CodexRuntime::new());
        let held = tempfile::tempdir().unwrap();
        let gate = held.path().join("gate");
        std::fs::write(&gate, "").unwrap();
        let older = held_codex(held.path(), &gate, &older_catalogue);
        let first = {
            let runtime = runtime.clone();
            tokio::spawn(async move { runtime.refresh_catalogue(&older).await })
        };
        until_reading(&runtime).await;

        let quick = tempfile::tempdir().unwrap();
        let newer = fake_codex(quick.path(), &[&newer_catalogue], 0);
        assert_eq!(runtime.refresh_catalogue(&newer).await, None);
        assert_eq!(runtime.launch_options().models[1].value, "newer");

        std::fs::remove_file(&gate).unwrap();
        assert_eq!(first.await.unwrap(), None);
        assert_eq!(
            runtime.launch_options().models[1].value,
            "newer",
            "a slower answer about an older moment replaced the newer one"
        );
    }

    #[tokio::test]
    async fn a_catalogue_offering_a_level_outside_the_token_syntax_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = CodexRuntime::new();
        let quoted = r#"{"models":[{"slug":"listed","display_name":"Listed","description":"Visible",
            "visibility":"list","supported_reasoning_levels":[{"effort":"\"high\"","description":"Quoted"}]}]}"#;
        let binary = fake_codex(dir.path(), &[quoted], 0);
        let note = runtime.refresh_catalogue(&binary).await.unwrap();
        assert!(
            note.contains(
                "The CLI returned a reasoning level Tervin cannot pass as a launch flag."
            ),
            "{note}"
        );
        assert!(
            !note.contains("\"high\""),
            "the refusal quoted the value: {note}"
        );
        assert!(runtime.launch_options().models.is_empty());
    }

    #[tokio::test]
    async fn the_catalogue_probe_uses_bundled_mode_and_closes_stdin() {
        let dir = tempfile::tempdir().unwrap();
        let binary = fake_codex(dir.path(), &[], 0);
        std::fs::write(
            &binary,
            format!(
                "#!/bin/sh\n[ \"$*\" = 'debug models --bundled' ] || exit 2\n\
                 if read -r line; then exit 3; fi\nprintf '%s\\n' {}\n",
                shell_quote(CATALOGUE)
            ),
        )
        .unwrap();
        // Not discovery's budget: this test is about the arguments and stdin, and a loaded
        // machine can take longer than 1500 ms to start `/bin/sh` and answer (#349).
        let budget = std::time::Duration::from_secs(60);
        assert_eq!(
            read_catalogue(&binary, budget).await.unwrap()[0].value,
            "listed"
        );
    }

    #[tokio::test]
    async fn the_catalogue_probe_times_out_and_kills_the_process_it_started() {
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("outlived-probe");
        let binary = fake_codex(dir.path(), &[], 0);
        std::fs::write(
            &binary,
            format!(
                "#!/bin/sh\nsleep 2\nprintf alive > {}\nprintf '%s\\n' {}\n",
                shell_quote(&marker.display().to_string()),
                shell_quote(CATALOGUE)
            ),
        )
        .unwrap();
        let note = CodexRuntime::new()
            .refresh_catalogue(&binary)
            .await
            .unwrap();
        assert!(note.contains("1500 ms budget"), "{note}");
        // The child would write at two seconds if dropping the timed-out future
        // forgot to kill it. Wait beyond that point to check cleanup, not just return.
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        assert!(!marker.exists(), "the timed-out subprocess kept running");
    }

    #[tokio::test]
    async fn a_requested_codex_model_is_not_a_report_from_the_session() {
        let runtime = CodexRuntime::new();
        let dir = tempfile::tempdir().unwrap();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            dir.path().display().to_string(),
        );
        // A fake, so the test does not depend on a real `codex` being installed (CI has none).
        config.binary = Some(fake_codex(dir.path(), &[], 0));
        config.model = Some("a-model-the-cli-decides-about".into());
        let launched = runtime.launch(config).await.unwrap();
        assert_eq!(launched.session.session_metadata().model, None);
        for resume in [None, Some("existing-session")] {
            let args =
                turn_args(resume, Some("a-model-the-cli-decides-about"), None, "hi").unwrap();
            let model_flag = args.iter().position(|arg| arg == "--model").unwrap();
            assert_eq!(args[model_flag + 1], "a-model-the-cli-decides-about");
        }
    }

    #[test]
    fn the_permission_capability_says_tervin_cannot_gate_codex() {
        // Pins the `exec` path, which is the one-shot and the fallback. `codex exec` has
        // no approval request, so a Supported here would be a lie that shows the user a
        // gate that never fires. The app-server's set is `app_server::gate_capabilities`.
        let caps = codex_capabilities();
        match caps.native_permission_bridge {
            CapabilityLevel::Unsupported { ref reason } => {
                assert!(reason.contains("non-interactive"));
                assert!(
                    reason.contains("sandbox"),
                    "the reason should name what does decide"
                );
            }
            ref other => panic!("Tervin must not claim it can gate Codex: {other:?}"),
        }
    }

    #[test]
    fn discovery_names_the_gate_for_threads_and_observation_for_one_shots() {
        let gated = discovery_note(true);
        assert!(gated.contains("codex app-server"), "{gated}");
        assert!(gated.contains("allow once or deny"), "{gated}");
        assert!(gated.contains("observed only"), "{gated}");
        // With no arbiter nothing is put to anyone, and the note must not say it is.
        let ungated = discovery_note(false);
        assert!(ungated.contains("declines every approval"), "{ungated}");
        assert!(!ungated.contains("allow once"), "{ungated}");
    }

    #[test]
    fn launch_options_offer_workspace_write_and_read_only_and_nothing_wider() {
        let modes: Vec<String> = CodexRuntime::new()
            .launch_options()
            .modes
            .into_iter()
            .map(|m| m.value)
            .collect();
        assert_eq!(modes, ["workspace-write", "read-only"]);
        // Every row offered is one a launch accepts.
        for mode in &modes {
            assert!(super::super::app_server::SandboxMode::from_mode(Some(mode)).is_ok());
        }
    }

    #[test]
    fn multi_turn_is_qualified_rather_than_claimed_outright() {
        // It genuinely works, via `codex exec resume`, but each turn is a new process.
        // Saying Supported would imply a live session that stays open.
        match codex_capabilities().multi_turn {
            CapabilityLevel::Partial { ref note } => assert!(note.contains("resume")),
            ref other => panic!("expected a qualified capability, got {other:?}"),
        }
    }

    #[test]
    fn the_one_turn_at_a_time_limit_is_declared_rather_than_left_to_be_hit() {
        // `send_input` refuses a second turn. A user who only finds that out by being
        // refused has been told too late, and has no idea a second Thread is the answer.
        match codex_capabilities().concurrent_turns {
            CapabilityLevel::Unsupported { ref reason } => {
                assert!(
                    reason.contains("codex exec"),
                    "the reason should name what imposes the limit: {reason}"
                );
                assert!(
                    reason.contains("resume"),
                    "and that nothing is held open between turns: {reason}"
                );
                assert!(
                    reason.contains("Thread"),
                    "and what to do instead: {reason}"
                );
            }
            ref other => panic!("Codex cannot run concurrent turns: {other:?}"),
        }
    }

    #[test]
    fn cost_reporting_promises_tokens_and_not_money() {
        match codex_capabilities().cost_reporting {
            CapabilityLevel::Partial { ref note } => {
                assert!(note.contains("token"));
                assert!(note.contains("money") || note.contains("price"));
            }
            ref other => panic!("expected a qualified capability, got {other:?}"),
        }
    }

    #[test]
    fn every_absent_capability_explains_itself() {
        // "Unsupported" with no reason is indistinguishable from "not built yet", and the
        // user cannot tell which without being told.
        let caps = codex_capabilities();
        for (name, level) in [
            ("native_permission_bridge", &caps.native_permission_bridge),
            ("hooks", &caps.hooks),
            ("plan_mode", &caps.plan_mode),
            ("mcp", &caps.mcp),
            ("image_input", &caps.image_input),
            ("multi_turn", &caps.multi_turn),
            ("concurrent_turns", &caps.concurrent_turns),
            ("interrupt", &caps.interrupt),
            ("cost_reporting", &caps.cost_reporting),
        ] {
            match level {
                CapabilityLevel::Unsupported { reason } => {
                    assert!(reason.len() > 20, "{name} has a token reason: {reason:?}")
                }
                CapabilityLevel::Partial { note } => {
                    assert!(note.len() > 20, "{name} has a token note: {note:?}")
                }
                _ => {}
            }
        }
    }

    /// Every event a turn emits, read until the turn says it is over.
    ///
    /// Bounded rather than untimed: a hung CLI must fail the test rather than the run.
    /// Two minutes is many times what a one-word answer costs and still finite.
    async fn drain_one_turn(launched: &mut LaunchedSession) -> Vec<String> {
        const BUDGET: std::time::Duration = std::time::Duration::from_secs(120);
        let deadline = tokio::time::Instant::now() + BUDGET;
        let mut seen = Vec::new();
        loop {
            let left = deadline.saturating_duration_since(tokio::time::Instant::now());
            if left.is_zero() {
                seen.push("timed out waiting for the turn to end".to_string());
                break;
            }
            match tokio::time::timeout(left, launched.events.recv()).await {
                Ok(Some(event)) => {
                    // `exec` ends a turn with a state, the app-server with `thread.completed`
                    // or `thread.failed`; reading only the first waited out the budget.
                    let done = matches!(
                        event.payload,
                        EventPayload::ThreadState {
                            state: ThreadState::Completed | ThreadState::Failed
                        } | EventPayload::ThreadCompleted { .. }
                            | EventPayload::ThreadFailed { .. }
                    );
                    seen.push(format!("{} · {}", event.kind(), event.summary));
                    if done {
                        break;
                    }
                }
                // The sender is gone, or the budget ran out mid-wait.
                Ok(None) | Err(_) => break,
            }
        }
        seen
    }

    /// The gate against the real Codex CLI, over two turns.
    ///
    /// Everything else here proves a piece: that the argv omits `-C`, that the installed
    /// parser accepts it, that a failure quotes its reason. This proves the thing the
    /// user actually hit — that a Codex Thread survives its *second* prompt. The first
    /// turn always worked; it was the resume that exited 2 having run nothing.
    ///
    /// Costs tokens and needs a signed-in account, so it runs only when asked:
    /// `TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime -- --nocapture
    /// a_real_codex_thread_survives_its_second_prompt`.
    #[tokio::test]
    async fn a_real_codex_thread_survives_its_second_prompt() {
        if std::env::var("TERVIN_LIVE_CODEX").is_err() {
            return;
        }
        // A contributor without Codex installed should not see a red suite.
        if tervin_core::binaries::which(DEFAULT_BINARY).is_none() {
            return;
        }

        let project = tempfile::tempdir().unwrap();
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            project.path().display().to_string(),
        );
        config.prompt = Some("Reply with the single word: one".to_string());
        let mut launched = runtime.launch(config).await.expect("should launch");

        let first = drain_one_turn(&mut launched).await;
        assert!(
            !first.iter().any(|line| line.contains("codex exited")),
            "the first turn should not have failed: {first:#?}"
        );
        let resumed_from = launched.session.session_metadata().resume_id;
        assert!(
            resumed_from.is_some(),
            "a completed turn should leave an id to resume from: {first:#?}"
        );
        // Only a held session is still alive between turns; `exec` had exited by now.
        assert!(
            launched.session.is_running(),
            "the Thread's one Codex process should outlive its first turn: {first:#?}"
        );

        // The second prompt is the whole point: this is the one that used to exit 2.
        launched
            .session
            .send_input("Reply with the single word: two".to_string(), Vec::new())
            .await
            .expect("a session between turns should take the next prompt");
        let second = drain_one_turn(&mut launched).await;

        assert!(
            !second.iter().any(|line| line.contains("codex exited")),
            "the second turn died, which is the bug this fix is for: {second:#?}"
        );
        assert!(
            second.iter().any(|line| line.contains("two")),
            "the second turn should have answered: {second:#?}"
        );
    }

    /// The efforts Codex wrote into a session's own rollout file: the turn's, and the one its
    /// settings resolved to. `exec --json` prints neither.
    fn efforts_recorded(rollout: &str) -> std::collections::BTreeSet<String> {
        rollout
            .lines()
            .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
            .flat_map(|line| {
                [
                    "/payload/effort",
                    "/payload/thread_settings/reasoning_effort",
                ]
                .map(|at| line.pointer(at).and_then(|v| v.as_str()).map(String::from))
            })
            .flatten()
            .collect()
    }

    #[test]
    fn the_effort_a_rollout_records_is_read_and_its_absence_is_not_an_effort() {
        // The two lines codex-cli 0.179.0 writes, cut to the fields that matter here.
        let rollout = r#"{"type":"event_msg","payload":{"thread_settings":{"reasoning_effort":"low"}}}
{"type":"turn_context","payload":{"model":"m","effort":"high"}}"#;
        assert_eq!(
            Vec::from_iter(efforts_recorded(rollout)),
            ["high", "low"],
            "a disagreement between the two has to be visible"
        );
        assert!(
            efforts_recorded(r#"{"type":"turn_context","payload":{"effort":null}}"#).is_empty()
        );
    }

    /// What the installed Codex does with `-c model_reasoning_effort=<token>` (spec 007 T031).
    ///
    /// A rollout naming no effort is a result too, and is printed rather than failed; one
    /// naming another effort fails.
    ///
    /// `RECORD codex "codex-cli 0.180.0" asked=low recorded={"low"}`, 2026-12-29.
    ///
    /// `low` on the cheapest model, and one turn: `TERVIN_LIVE_CODEX=1 cargo test -p
    /// agent-runtime --lib -- --nocapture
    /// a_real_codex_exec_turn_runs_at_the_effort_it_was_launched_with`.
    #[tokio::test]
    async fn a_real_codex_exec_turn_runs_at_the_effort_it_was_launched_with() {
        if std::env::var("TERVIN_LIVE_CODEX").is_err() {
            return;
        }
        let Some(codex) = tervin_core::binaries::which(DEFAULT_BINARY) else {
            eprintln!("skipped: codex is not on this PATH");
            return;
        };
        let project = tempfile::tempdir().unwrap();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            project.path().display().to_string(),
        );
        config.binary = Some(codex.clone());
        config.model = Some("gpt-6-luna".into());
        config.effort = Some("low".into());
        config.permission_mode = Some("exec".into());
        config.prompt = Some("Reply with the single word: one".to_string());
        let mut launched = CodexRuntime::new()
            .launch(config)
            .await
            .expect("should launch");
        let turn = drain_one_turn(&mut launched).await;
        let id = launched
            .session
            .session_metadata()
            .resume_id
            .unwrap_or_else(|| panic!("the turn named no session: {turn:#?}"));
        let _ = launched.session.shutdown_and_wait().await;
        assert!(
            !turn.iter().any(|line| line.contains("codex exited")),
            "Codex refused the launch: {turn:#?}"
        );

        let version = std::process::Command::new(&codex)
            .arg("--version")
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
        let sessions = std::env::var_os("CODEX_HOME")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(".codex"))
            .join("sessions");
        let rollout = walk_for(&sessions, &id);
        let recorded = rollout
            .as_ref()
            .and_then(|path| std::fs::read_to_string(path).ok())
            .map(|text| efforts_recorded(&text))
            .unwrap_or_default();
        eprintln!("RECORD codex {version:?} asked=low rollout={rollout:?} recorded={recorded:?}");
        assert!(
            recorded.iter().all(|effort| effort == "low"),
            "launched at low, and Codex recorded {recorded:?}"
        );
    }

    /// The file under `dir` whose name holds `id`: Codex files rollouts by year, month and day.
    fn walk_for(dir: &std::path::Path, id: &str) -> Option<std::path::PathBuf> {
        std::fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
            let path = entry.path();
            if path.is_dir() {
                return walk_for(&path, id);
            }
            entry
                .file_name()
                .to_string_lossy()
                .contains(id)
                .then_some(path)
        })
    }

    #[test]
    fn a_clap_rejection_is_quoted_rather_than_the_usage_text_that_follows_it() {
        // The shape of what Codex prints when it refuses an argument: the reason first,
        // then a tip, then usage. Reporting the last line tells the user to try --help.
        let said = vec![
            "error: unexpected argument '-C' found".to_string(),
            "tip: to pass '-C' as a value, use '-- -C'".to_string(),
            "Usage: codex exec resume [OPTIONS] [SESSION_ID] [PROMPT]".to_string(),
            "For more information, try '--help'.".to_string(),
        ];
        assert_eq!(
            crate::runtime::reason_from_stderr(&said).as_deref(),
            Some("error: unexpected argument '-C' found")
        );
    }

    #[test]
    fn a_failure_after_a_minute_of_logging_quotes_the_error_and_not_the_first_log_line() {
        let said = vec![
            "2026-08-22T13:00:00Z INFO starting".to_string(),
            "2026-08-22T13:00:01Z INFO connected".to_string(),
            "Error: thread/resume failed: no rollout found (code -32600)".to_string(),
        ];
        assert_eq!(
            crate::runtime::reason_from_stderr(&said).as_deref(),
            Some("Error: thread/resume failed: no rollout found (code -32600)")
        );
    }

    #[test]
    fn the_docker_clients_own_line_is_the_reason_and_not_its_usage_hint() {
        // What docker 29 prints for `run --pull never` of an image it does not hold: the
        // reason, a blank line, then a hint. The hint is last and is not the reason.
        let said = vec![
            "docker: Error response from daemon: No such image: tervin/absent:latest".to_string(),
            String::new(),
            "Run 'docker run --help' for more information".to_string(),
        ];
        assert_eq!(
            crate::runtime::reason_from_stderr(&said).as_deref(),
            Some("docker: Error response from daemon: No such image: tervin/absent:latest")
        );
    }

    #[test]
    fn a_turn_that_died_saying_nothing_reports_the_exit_code_alone() {
        // The honesty rule downwards: with no stderr there is no reason to quote, and
        // inventing one would be worse than the bare code.
        assert_eq!(crate::runtime::reason_from_stderr(&[]), None);
    }

    /// A `codex` that writes the prompt it was given, its last argument, beside itself.
    fn fake_codex_echoing(dir: &std::path::Path) -> String {
        let path = fake_codex(
            dir,
            &[
                r#"{"type":"thread.started","thread_id":"t"}"#,
                r#"{"type":"turn.completed","usage":{}}"#,
            ],
            0,
        );
        let body = std::fs::read_to_string(&path).unwrap();
        let keep = format!(
            "#!/bin/sh\nfor last; do :; done\nprintf '%s' \"$last\" > {}\n",
            shell_quote(&dir.join("prompt").display().to_string())
        );
        std::fs::write(&path, body.replacen("#!/bin/sh\n", &keep, 1)).unwrap();
        path
    }

    /// A stand-in `codex` that writes the given lines and exits with the given code.
    ///
    /// Real subprocess, real pipe, real JSON in the shape Codex writes. The claim under
    /// test is the adapter's own plumbing, so the agent is the part worth standing in for.
    fn fake_codex(dir: &std::path::Path, lines: &[&str], exit: i32) -> String {
        let path = dir.join("codex");
        let mut body = String::from("#!/bin/sh\n");
        for line in lines {
            body.push_str(&format!("printf '%s\\n' {}\n", shell_quote(line)));
        }
        body.push_str(&format!("exit {exit}\n"));
        std::fs::write(&path, body).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        path.display().to_string()
    }

    fn shell_quote(s: &str) -> String {
        format!("'{}'", s.replace('\'', "'\\''"))
    }

    #[tokio::test]
    async fn an_mcp_offer_reaches_both_codex_transports_on_launch_and_resume() {
        let runtime = CodexRuntime::new();
        let server =
            crate::mcp::OfferedServer::new("proofmesh", "/opt/Proof Mesh/bin", vec!["mcp".into()])
                .unwrap();
        let preview = runtime.mcp_offer(&server).unwrap();
        assert_eq!(shell_words::split(&preview).unwrap(), server.codex_args());

        for resume in [None, Some("earlier-thread")] {
            let dir = tempfile::tempdir().unwrap();
            let binary = fake_codex(dir.path(), &[], 0);
            // Exiting without answering initialize makes the same launch fall back to exec.
            std::fs::write(&binary, "#!/bin/sh\nprintf '%s\\n' \"$@\" >> argv\n").unwrap();
            let mut config = LaunchConfig::new(
                tervin_core::ThreadId::new(),
                dir.path().display().to_string(),
            )
            .with_prompt("hello");
            config.binary = Some(binary);
            config.extra_args = vec!["--profile".into(), "work".into()];
            config.offered_mcp = Some(server.clone());
            let mut prefix = config.extra_args.clone();
            prefix.extend(server.codex_args());
            let launched = match resume {
                Some(id) => runtime.resume(id, config).await,
                None => runtime.launch(config).await,
            }
            .unwrap();
            drain_to_end(launched).await;

            let mut expected = prefix.clone();
            expected.push("app-server".into());
            expected.extend(prefix);
            expected.extend(turn_args(resume, None, None, "hello").unwrap());
            let argv = std::fs::read_to_string(dir.path().join("argv")).unwrap();
            assert_eq!(argv.lines().collect::<Vec<_>>(), expected);
        }
    }

    /// Drain a launched session to the end of its stream.
    ///
    /// The handle is dropped first on purpose: the sender lives inside the session, so
    /// holding it means `recv` can never answer `None` and every such test would sit out
    /// its whole timeout waiting for an end that cannot arrive.
    async fn drain_to_end(launched: LaunchedSession) -> Vec<TervinEvent> {
        let LaunchedSession {
            session,
            mut events,
        } = launched;
        drop(session);
        let mut seen = Vec::new();
        // Bounded anyway, so a stand-in that hangs fails the test rather than the run.
        while let Ok(Some(event)) =
            tokio::time::timeout(std::time::Duration::from_secs(10), events.recv()).await
        {
            seen.push(event);
        }
        seen
    }

    async fn run_fake(lines: &[&str], exit: i32) -> (tervin_core::ThreadId, Vec<TervinEvent>) {
        let dir = tempfile::tempdir().unwrap();
        let binary = fake_codex(dir.path(), lines, exit);
        let thread_id = tervin_core::ThreadId::new();
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(thread_id.clone(), dir.path().display().to_string());
        config.binary = Some(binary);
        config.prompt = Some("hello".to_string());
        let launched = runtime.launch(config).await.expect("should launch");
        (thread_id.clone(), drain_to_end(launched).await)
    }

    const CODEX_TURN: &[&str] = &[
        r#"{"type":"thread.started","thread_id":"019fc392-d9b6-7731-abd6-7e6d5804184d"}"#,
        r#"{"type":"turn.started"}"#,
        r#"{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"Hi."}}"#,
        r#"{"type":"turn.completed","usage":{"input_tokens":1,"cached_input_tokens":0,"cache_write_input_tokens":0,"output_tokens":1,"reasoning_output_tokens":0}}"#,
    ];

    #[tokio::test]
    async fn every_event_a_codex_turn_emits_carries_the_thread_it_belongs_to() {
        // The defect this pins down, measured in a real profile: all 37 Codex events in
        // the store had no thread id, while all 2188 Claude ones had theirs. An event
        // belonging to no Thread cannot be grouped, reopened, or found again -- and the
        // adapter had two send sites, neither of which stamped.
        let (thread_id, seen) = run_fake(CODEX_TURN, 0).await;
        assert!(
            seen.len() >= 3,
            "expected events to check, got {}",
            seen.len()
        );
        for event in &seen {
            assert_eq!(
                event.thread_id.as_ref(),
                Some(&thread_id),
                "{} was recorded against no Thread",
                event.kind()
            );
        }
    }

    #[tokio::test]
    async fn a_turn_that_finished_does_not_leave_the_thread_reading_as_working() {
        // What the owner saw: a Thread that had answered and stopped went on showing the
        // working dot, and the Deck went on filing it under working. Codex announces a
        // state exactly once -- `Understanding`, which groups as working -- and the event
        // that says the turn is over is `ThreadCompleted`, which a reader matching only
        // on the variant named for state never sees.
        //
        // Asserted on the events themselves rather than on the host bridge, because this
        // is where the claim has to hold: whatever reads them must be able to learn that
        // the turn ended.
        let (_thread, seen) = run_fake(CODEX_TURN, 0).await;

        let announced: Vec<_> = seen
            .iter()
            .filter_map(|e| e.payload.announces_state())
            .collect();
        assert!(
            !announced.is_empty(),
            "a turn should announce some state: {:?}",
            seen.iter().map(|e| e.kind()).collect::<Vec<_>>()
        );
        let last = announced.last().copied().expect("just checked");
        assert!(
            last.is_terminal(),
            "the last state a finished turn announced was {last:?}, so the Thread reads \
             as still working"
        );
    }

    #[tokio::test]
    async fn the_event_a_dying_turn_emits_carries_its_thread_too() {
        // The second send site, and the one the first test cannot reach: the reaper only
        // speaks on a non-zero exit. `codex exited 2` is exactly the event the `-C` bug
        // produced, so leaving its stamp unproven would leave the failure path -- the one
        // a user actually meets -- as the unattributable one.
        let (thread_id, seen) = run_fake(&["hello from stderr is not this"], 2).await;
        let failure = seen
            .iter()
            .find(|e| e.summary.contains("codex exited 2"))
            .expect("a non-zero exit should be reported");
        assert_eq!(
            failure.thread_id.as_ref(),
            Some(&thread_id),
            "the failure event was recorded against no Thread"
        );
    }

    #[tokio::test]
    async fn a_turn_whose_process_goes_without_ending_it_does_not_read_as_working() {
        // Seen in the window on 2026-12-31: a `codex exec` that exited 0 and said nothing more left
        // its Thread under Running, with no process behind it.
        let (_, seen) = run_fake(&CODEX_TURN[..3], 0).await;
        let last = seen.last().unwrap();
        assert_eq!(last.payload.announces_state(), Some(ThreadState::Failed));
        assert_eq!(last.summary, "codex exited and never said its turn ended");
    }

    #[tokio::test]
    async fn an_interrupted_exec_turn_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let binary = fake_codex(dir.path(), &[], 0);
        // The app-server is refused, so the launch falls back to `exec`, which then works on.
        std::fs::write(
            &binary,
            "#!/bin/sh\ncase \"$*\" in *exec*) exec /bin/sleep 60;; esac\n",
        )
        .unwrap();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            dir.path().display().to_string(),
        )
        .with_prompt("hello");
        config.binary = Some(binary);
        let launched = CodexRuntime::new().launch(config).await.unwrap();
        launched.session.interrupt().await.unwrap();
        let seen = drain_to_end(launched).await;
        let states: Vec<_> = (seen.iter())
            .filter_map(|e| e.payload.announces_state())
            .collect();
        assert_eq!(states.last(), Some(&ThreadState::Interrupted));
    }

    #[test]
    fn a_follow_up_turn_does_not_carry_the_one_flag_resume_refuses() {
        // The bug this pins down: `-C` is an option on `codex exec` and not on
        // `codex exec resume`. Tervin passed it on both, so the first turn of a Codex
        // thread answered and every turn after it exited 2 on a clap parse error,
        // having run nothing. The Thread went `failed` with no output to explain it.
        let follow_up = turn_args(
            Some("01a0299a-bab9-7ac0-9977-665af72b03a2"),
            None,
            None,
            "hi",
        )
        .unwrap();
        assert!(
            !follow_up.iter().any(|a| a == "-C" || a == "--cd"),
            "a resume turn must not ask Codex for a flag it rejects: {follow_up:?}"
        );
        // The cwd still has to reach Codex, and `current_dir` is where it comes from now.
        assert_eq!(
            follow_up,
            vec![
                "exec",
                "resume",
                "01a0299a-bab9-7ac0-9977-665af72b03a2",
                "--json",
                "--skip-git-repo-check",
                "hi"
            ]
        );
    }

    #[test]
    fn a_first_turn_resumes_nothing_and_still_asks_for_json() {
        let first = turn_args(None, Some("gpt-5"), None, "hi").unwrap();
        assert!(!first.iter().any(|a| a == "resume"));
        assert_eq!(
            first,
            vec![
                "exec",
                "--json",
                "--skip-git-repo-check",
                "--model",
                "gpt-5",
                "hi"
            ]
        );
    }

    #[tokio::test]
    async fn the_real_codex_parser_accepts_the_argv_a_follow_up_turn_sends() {
        // Asserting the argv against a hand-written expectation only proves Tervin is
        // self-consistent; which options `exec resume` takes is a fact about the
        // installed Codex. So ask the real binary. Resuming an id that cannot exist is
        // rejected in well under a second and reaches no network: getting as far as the
        // lookup is itself the proof that the parser was satisfied.
        let Some(binary) = tervin_core::binaries::which(DEFAULT_BINARY) else {
            // A contributor without Codex installed should not see a red suite.
            return;
        };

        let args = turn_args(
            Some("00000000-0000-4000-8000-000000000000"),
            None,
            None,
            "say nothing",
        )
        .unwrap();
        let output = tokio::process::Command::new(&binary)
            .args(&args)
            .current_dir(std::env::temp_dir())
            .stdin(Stdio::null())
            .output()
            .await
            .expect("codex should spawn");

        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            !stderr.contains("unexpected argument"),
            "the installed Codex rejected an argument Tervin sends: {stderr}"
        );
        assert!(
            stderr.contains("no rollout found") || stderr.contains("thread/resume"),
            "expected the session lookup to be what failed, got: {stderr}"
        );
    }

    #[tokio::test]
    async fn discovery_reports_a_missing_binary_with_how_to_install_it() {
        // A user whose Codex is not installed should be told what to do, not shown an
        // agent that silently fails on first use.
        let runtime = CodexRuntime::new();
        let found = runtime.discover().await;
        assert_eq!(found.runtime_id, "codex");
        if !found.available {
            assert_ne!(
                found.presence,
                crate::runtime::Presence::Observed,
                "a Codex nothing found or ran was called found"
            );
            assert!(
                found
                    .notes
                    .iter()
                    .any(|n| n.contains("npm i -g @openai/codex")),
                "a missing binary should say how to install it: {:?}",
                found.notes
            );
        } else {
            // When it is installed, the note that matters is the one about gating: what
            // is put to a person, and what is only observed.
            assert!(
                found.notes.iter().any(|n| n.contains("observed only")),
                "an available runtime should still state its limit: {:?}",
                found.notes
            );
        }
    }

    #[tokio::test]
    async fn a_missing_binary_fails_to_launch_with_the_name_in_the_message() {
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            std::env::temp_dir().display().to_string(),
        );
        config.permission_mode = Some(EXEC_MODE.to_string());
        config.binary = Some("codex-that-does-not-exist".to_string());
        config.prompt = Some("hello".to_string());

        match runtime.launch(config).await {
            Err(error) if matches!(error.cause(), RuntimeError::Launch { .. }) => {
                let message = error.to_string();
                assert!(
                    message.contains("codex-that-does-not-exist"),
                    "the message should name the binary: {message}"
                );
            }
            Err(other) => panic!("expected a launch error, got {other:?}"),
            Ok(_) => panic!("launching a nonexistent binary should not succeed"),
        }
    }

    #[tokio::test]
    async fn a_thread_with_no_prompt_launches_without_running_anything() {
        // The composer is where the first prompt is often typed, so a Thread can exist
        // before there is anything to run.
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            std::env::temp_dir().display().to_string(),
        );
        config.permission_mode = Some(EXEC_MODE.to_string());
        let launched = runtime.launch(config).await.expect("should launch");
        assert!(!launched.session.is_running());
        // Nothing has run, so Codex has issued no id to resume from yet.
        assert_eq!(launched.session.session_metadata().resume_id, None);
    }

    #[tokio::test]
    async fn a_codex_session_between_turns_takes_the_next_prompt_rather_than_a_new_thread() {
        // The bug this pins down: `is_running` on Codex means "a turn is in flight", not
        // "the session is alive", and there is no process between turns. A composer that
        // read liveness started a brand-new Thread for every prompt after the first, and
        // the work of one session arrived in the Deck as a row of unrelated one-turn
        // Threads. `accepts_input` is the question that actually gets asked.
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            std::env::temp_dir().display().to_string(),
        );
        // Named so the resume that follows cannot reach a real Codex on this machine:
        // the claim under test is which refusal comes back, not what Codex would answer.
        config.binary = Some("codex-that-does-not-exist".to_string());
        config.permission_mode = Some(EXEC_MODE.to_string());
        let launched = runtime
            .resume("thread-from-an-earlier-turn", config)
            .await
            .expect("resuming should not need the binary until a turn runs");

        assert!(
            !launched.session.is_running(),
            "nothing is held open between Codex turns"
        );
        assert!(
            launched.session.accepts_input(),
            "a session with a thread id is exactly the one the next prompt continues"
        );
        assert!(
            !launched.session.turn_active(),
            "no turn is in flight, so nothing should be refused"
        );

        // And it means it: the session tries to resume rather than sending the user off
        // to start a new Thread. Failing on the binary is the proof it got that far.
        let error = launched
            .session
            .send_input("the next turn".to_string(), Vec::new())
            .await
            .expect_err("the binary does not exist, so the turn cannot run");
        let message = error.to_string();
        assert!(
            !message.contains("new Thread"),
            "a resumable session must not be told to start over: {message}"
        );
        assert!(
            message.contains("codex-that-does-not-exist"),
            "the failure should be the launch, which means the resume was attempted: {message}"
        );
    }

    /// A Codex `exec` session whose first turn ran and ended without naming a thread: a
    /// fake `codex` that prints nothing and exits 1.
    async fn first_turn_named_no_thread() -> (tempfile::TempDir, LaunchedSession) {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let codex = dir.path().join("codex");
        std::fs::write(&codex, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&codex, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            dir.path().display().to_string(),
        )
        .with_prompt("hello");
        config.binary = Some(codex.display().to_string());
        config.permission_mode = Some(EXEC_MODE.to_string());
        let launched = CodexRuntime::new()
            .launch(config)
            .await
            .expect("should launch");
        for _ in 0..100 {
            if !launched.session.is_running() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        (dir, launched)
    }

    #[tokio::test]
    async fn two_first_prompts_at_once_start_one_conversation_not_two() {
        // Both see an empty Thread; only one may start a conversation. This holds the outcome,
        // and does not reproduce the race the decision under the spawn lock closes: that needs
        // the first turn to exit and be reaped between the second prompt taking the lock and
        // reading the state, a window too narrow to hit here. With the decision moved back
        // outside the lock this test still passed, so the fix rests on its construction.
        use std::os::unix::fs::PermissionsExt;
        for round in 0..20 {
            let dir = tempfile::tempdir().unwrap();
            let codex = dir.path().join("codex");
            let log = dir.path().join("launches");
            std::fs::write(
                &codex,
                format!("#!/bin/sh\necho launch >> '{}'\nexit 1\n", log.display()),
            )
            .unwrap();
            std::fs::set_permissions(&codex, std::fs::Permissions::from_mode(0o755)).unwrap();
            let mut config = LaunchConfig::new(
                tervin_core::ThreadId::new(),
                dir.path().display().to_string(),
            );
            config.binary = Some(codex.display().to_string());
            config.permission_mode = Some(EXEC_MODE.to_string());
            let launched = CodexRuntime::new()
                .launch(config)
                .await
                .expect("should launch");
            let (a, b) = tokio::join!(
                launched.session.send_input("one".into(), Vec::new()),
                launched.session.send_input("two".into(), Vec::new()),
            );
            assert_eq!(
                [a.is_ok(), b.is_ok()].iter().filter(|ok| **ok).count(),
                1,
                "round {round}: {a:?} {b:?}"
            );
            for _ in 0..100 {
                if !launched.session.is_running() {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
            let launches = std::fs::read_to_string(&log).unwrap_or_default();
            assert_eq!(
                launches.lines().count(),
                1,
                "round {round}: one conversation, not two"
            );
        }
    }

    #[tokio::test]
    async fn an_empty_codex_thread_takes_its_first_prompt() {
        // Launched with no prompt, no turn has run, so the first prompt starts one rather
        // than being refused for want of a thread to resume.
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            std::env::temp_dir().display().to_string(),
        );
        config.permission_mode = Some(EXEC_MODE.to_string());
        config.binary = Some("codex-that-does-not-exist".to_string());
        let launched = runtime.launch(config).await.expect("should launch");
        assert!(launched.session.accepts_input());
        // It tries to run the turn: the binary is missing, so the refusal is a spawn's.
        let error = launched
            .session
            .send_input("first".into(), Vec::new())
            .await
            .expect_err("the binary is missing");
        assert!(matches!(
            error,
            RuntimeError::Dispatch {
                reached: crate::runtime::Reached::NotSent,
                ..
            }
        ));
        assert!(
            matches!(error.cause(), RuntimeError::Launch { .. }),
            "{error:?}"
        );
    }

    #[tokio::test]
    async fn a_codex_session_with_no_thread_id_does_not_pretend_to_accept_input() {
        // The other half. Reached when the first turn died before Codex announced an id,
        // and `send_input` has nothing to resume — so the composer must offer to start a
        // Thread rather than a control that can only fail.
        let (_dir, launched) = first_turn_named_no_thread().await;
        assert!(!launched.session.accepts_input());
    }

    #[tokio::test]
    async fn an_exec_turn_sends_an_attachment_as_text_first_or_later_and_refuses_an_image() {
        let dir = tempfile::tempdir().unwrap();
        let config = |prompt: Option<&str>, attachments: Vec<Attachment>| {
            let mut config = LaunchConfig::new(
                tervin_core::ThreadId::new(),
                dir.path().display().to_string(),
            );
            config.permission_mode = Some(EXEC_MODE.to_string());
            // Answers with its own last argument, which is the prompt it was given.
            config.binary = Some(fake_codex_echoing(dir.path()));
            config.prompt = prompt.map(String::from);
            config.attachments = attachments;
            config
        };
        let text = || Attachment::Text {
            label: "commit 1".to_string(),
            text: "the diff".to_string(),
        };
        let sent = || std::fs::read_to_string(dir.path().join("prompt")).unwrap();

        let mut launched = CodexRuntime::new()
            .launch(config(Some("review this"), vec![text()]))
            .await
            .unwrap();
        drain_one_turn(&mut launched).await;
        assert_eq!(sent(), "the diff\n\nreview this");

        let mut launched = CodexRuntime::new()
            .launch(config(None, Vec::new()))
            .await
            .unwrap();
        launched
            .session
            .send_input("and this".to_string(), vec![text()])
            .await
            .unwrap();
        drain_one_turn(&mut launched).await;
        assert_eq!(sent(), "the diff\n\nand this");

        let image = || Attachment::Image {
            media_type: "image/png".to_string(),
            data: "iVBORw0KGgo=".to_string(),
        };
        let refused = CodexRuntime::new()
            .launch(config(Some("look"), vec![image()]))
            .await
            .err()
            .unwrap();
        assert!(refused.to_string().contains("text only"), "{refused}");
        let refused = launched
            .session
            .send_input("look".to_string(), vec![text(), image()])
            .await
            .unwrap_err();
        assert!(refused.to_string().contains("text only"), "{refused}");
        assert_eq!(sent(), "the diff\n\nand this");
    }

    #[tokio::test]
    async fn continuing_without_a_thread_id_says_to_start_a_new_thread() {
        // Reached when the first turn died before Codex announced an id. The message has
        // to say what to do, because there is no way to recover this session.
        let (_dir, launched) = first_turn_named_no_thread().await;

        let error = launched
            .session
            .send_input("next".to_string(), Vec::new())
            .await
            .expect_err("there is no session to continue");
        assert!(format!("{error}").contains("new Thread"), "{error}");
    }

    #[tokio::test]
    async fn changing_the_permission_mode_is_refused_with_a_reason() {
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            std::env::temp_dir().display().to_string(),
        );
        config.permission_mode = Some(EXEC_MODE.to_string());
        let launched = runtime.launch(config).await.unwrap();

        let error = launched
            .session
            .set_permission_mode("plan")
            .await
            .expect_err("codex cannot change mode mid-session");
        assert!(format!("{error}").contains("cannot be changed"), "{error}");
    }

    #[tokio::test]
    async fn the_permission_state_names_what_actually_decides() {
        let runtime = CodexRuntime::new();
        let mut config = LaunchConfig::new(
            tervin_core::ThreadId::new(),
            std::env::temp_dir().display().to_string(),
        );
        config.permission_mode = Some(EXEC_MODE.to_string());
        let launched = runtime.launch(config).await.unwrap();

        let permissions = launched.session.permissions();
        assert!(
            !permissions.tervin_can_intercept,
            "Tervin cannot intercept anything here"
        );
        assert!(permissions.explanation.contains("Codex's own sandbox"));
        // And that Tervin is not quietly disabling it.
        assert!(permissions.explanation.contains("does not pass the flags"));
    }
}
