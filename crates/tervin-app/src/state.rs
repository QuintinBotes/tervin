//! Application state and the wiring between subsystems.
//!
//! Everything long-lived hangs off [`AppState`]. Subsystems do not know about
//! each other: the terminal does not know what a Thread is, and the agent runtime
//! does not know what a pane is. This module is the only place they meet, which
//! is what keeps the dependency graph a tree rather than a web.

use agent_runtime::runtime::{AgentSession, ArbiterDecision, ArbiterRequest, PermissionArbiter};
use agent_runtime::{AgentProfile, ProfileConfig, RuntimeRegistry};
use block_engine::{BlockBuilder, Store};
use file_index::FileIndex;
use git_service::GitService;
use parking_lot::{Mutex, RwLock};
use rules_engine::{ActionContext, ActionKind, Decision, RulesEngine};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use terminal_core::TerminalRegistry;
use tervin_core::{PaneId, ThreadId};

/// Per-pane bookkeeping the terminal layer does not own.
///
/// A pane's title is deliberately not here. It was, written at spawn from a field no
/// caller ever set and read by nothing, so it described a pane's title in the sense
/// that "Shell" describes every pane. The title a pane actually wears comes from
/// OSC 0/2 and belongs to the tab strip that draws it; it reaches the UI as
/// `pane://title` and is not mirrored here, because a second copy that nothing reads
/// is the thing that was wrong with the first one.
pub struct PaneState {
    pub builder: BlockBuilder,
    /// Set when this pane hosts an agent rather than a user shell.
    pub thread_id: Option<ThreadId>,
}

/// A live agent Thread.
pub struct ThreadRuntime {
    /// `Arc` rather than `Box` so a caller can take a handle and release the
    /// registry lock before awaiting. Holding a lock across `.await` risks a
    /// deadlock and makes the resulting future `!Send`.
    pub session: Arc<dyn AgentSession>,
    pub profile_id: String,
    pub runtime_id: String,
}

/// The terminal's reported light/dark state, and who wants to hear about changes.
pub struct ColorSchemeState {
    pub scheme: terminal_core::ColorScheme,
    /// Panes that enabled mode 2031. A report sent to a pane that never asked would
    /// appear as stray characters on its command line.
    pub subscribers: std::collections::HashSet<PaneId>,
}

impl Default for ColorSchemeState {
    fn default() -> Self {
        Self {
            // Dark until the UI says otherwise: every Tervin theme shipped dark by
            // default, and guessing light would misreport for one frame at startup.
            scheme: terminal_core::ColorScheme::Dark,
            subscribers: std::collections::HashSet::new(),
        }
    }
}

/// Everything the application owns.
pub struct AppState {
    pub terminals: Arc<TerminalRegistry>,
    pub panes: RwLock<HashMap<PaneId, PaneState>>,
    pub store: Arc<Store>,
    pub git: GitService,
    /// Project file index, backing `@path` completion and file search.
    pub files: FileIndex,
    pub rules: Arc<RulesEngine>,
    pub agents: RwLock<RuntimeRegistry>,
    /// Tervin Rules as a permission arbiter, kept so an adapter registered later
    /// gets the same gate as the ones present at startup.
    arbiter: RwLock<Option<Arc<dyn PermissionArbiter>>>,
    /// The agent profiles in force.
    ///
    /// Loaded from `agents.toml` at startup, rewritten by Settings, and replaced by
    /// [`crate::config_watch`] when the file changes under a running Tervin — but only
    /// ever by a file that parsed. A failed reload leaves this exactly as it was.
    pub profiles: RwLock<ProfileConfig>,
    pub threads: RwLock<HashMap<ThreadId, ThreadRuntime>>,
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
    /// Whether the active theme's background is dark, and which panes asked to be told
    /// when that changes (DEC mode 2031).
    ///
    /// Held here because the answer comes from the UI's theme while the question arrives
    /// on the PTY pump, and the two never meet otherwise.
    pub color_scheme: Mutex<ColorSchemeState>,
    /// Commands agents ran, being turned into Blocks.
    pub agent_blocks: crate::agent_blocks::AgentBlocks,
}

impl AppState {
    /// Build application state, opening the local database.
    pub fn new() -> anyhow::Result<Arc<Self>> {
        tervin_core::paths::ensure_dirs()?;

        let store = Arc::new(Store::open(&tervin_core::paths::workspace_db())?);
        let rules = Arc::new(RulesEngine::new());
        for rule in rules_engine::default_rules() {
            rules.add_rule(rule);
        }

        // Retention, applied at startup.
        //
        // Agent transcripts are the part of history people lose: a session ends and the
        // conversation goes with it. Tervin keeps them so "what did I ask about this
        // last week" is answerable — but keeping them forever would grow the database
        // without bound, so old ones are pruned and the window is the user's to set.
        //
        // Blocks are deliberately exempt: a command and its output are small and stay
        // useful for years, while a transcript is large and stops being useful quickly.
        let retention = store
            .kv_get(RETENTION_KEY)
            .ok()
            .flatten()
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(DEFAULT_RETENTION_DAYS);
        let mut notices = Vec::new();
        if retention > 0 {
            match store.prune_events(retention) {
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

        let (profiles, profile_error) = ProfileConfig::load();
        if let Some(err) = profile_error {
            notices.push(err);
        }
        // Write the file on first run so there is something to edit.
        if !ProfileConfig::path().exists() {
            if let Err(e) = profiles.save() {
                notices.push(format!("Could not write the agent profile file: {e}"));
            }
        }

        // Same for MCP: an empty file that explains itself beats a feature nobody
        // discovers because it has no visible surface.
        let mcp_path = agent_runtime::McpConfig::path();
        if !mcp_path.exists() {
            let _ = agent_runtime::McpConfig::write_example(&mcp_path);
        }
        if let (_, Some(error)) = agent_runtime::McpConfig::load() {
            notices.push(error);
        }

        let spill_dir = tervin_core::paths::data_dir().join("blocks");
        std::fs::create_dir_all(&spill_dir)?;

        // A previously chosen project wins over any inferred default: reopening
        // Tervin should land where the user left off.
        let project_root = store
            .kv_get(LAST_PROJECT_KEY)
            .ok()
            .flatten()
            .map(PathBuf::from)
            .filter(|p| p.is_dir())
            .unwrap_or_else(default_project_root);

        let state = Arc::new(Self {
            terminals: Arc::new(TerminalRegistry::new()),
            panes: RwLock::new(HashMap::new()),
            store,
            git: GitService::new(),
            files: FileIndex::new(),
            rules: rules.clone(),
            // Populated below, once the arbiter can reference the finished state.
            agents: RwLock::new(RuntimeRegistry::new(None)),
            arbiter: RwLock::new(None),
            profiles: RwLock::new(profiles),
            threads: RwLock::new(HashMap::new()),
            spill_dir,
            project_root: Mutex::new(project_root),
            startup_notices: RwLock::new(notices),
            pane_agents: crate::pane_agents::PaneAgents::new(),
            color_scheme: Mutex::new(ColorSchemeState::default()),
            agent_blocks: crate::agent_blocks::AgentBlocks::new(),
        });

        // Build the file index off the startup path: walking a large project takes
        // long enough to delay the first window paint.
        {
            let files = state.files.clone();
            let root = state.project_root();
            std::thread::spawn(move || {
                let snapshot = files.rebuild(&root);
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

        // Wire Tervin Rules in as the permission arbiter. This only takes effect
        // for runtimes that actually ask; for the rest the UI reports approvals
        // as provider-native.
        let arbiter: Arc<dyn PermissionArbiter> = Arc::new(TervinArbiter {
            rules,
            store: state.store.clone(),
        });
        *state.agents.write() = RuntimeRegistry::new(Some(arbiter.clone()));
        *state.arbiter.write() = Some(arbiter);

        Ok(state)
    }

    /// How long agent history is kept, in days. Zero disables pruning.
    pub fn retention_days(&self) -> u32 {
        self.store
            .kv_get(RETENTION_KEY)
            .ok()
            .flatten()
            .and_then(|v| v.parse().ok())
            .unwrap_or(DEFAULT_RETENTION_DAYS)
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

/// How long agent history is kept, in days.
///
/// A month: long enough to answer "what did I ask about this recently", short enough
/// that a year of transcripts does not accumulate silently. Zero disables pruning.
pub const DEFAULT_RETENTION_DAYS: u32 = 30;

/// Where the retention window is stored.
pub const RETENTION_KEY: &str = "history.retention_days";

/// Key under which the last opened project is remembered.
pub const LAST_PROJECT_KEY: &str = "last_project_root";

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
fn enclosing_project(start: &std::path::Path, home: Option<&std::path::Path>) -> Option<PathBuf> {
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

fn default_project_root() -> PathBuf {
    let home = dirs::home_dir();

    if let Ok(cwd) = std::env::current_dir() {
        let is_root = cwd.parent().is_none();
        // A cwd equal to `/` or to the home directory carries no intent; anything
        // else means Tervin was launched from a directory on purpose.
        let is_home = home.as_ref().is_some_and(|h| &cwd == h);
        if !is_root && !is_home {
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
/// open that `docs/MANUAL-TEST.md` §8 exists to catch.
const SHELL_TOOLS: [&str; 2] = ["Bash", "execute"];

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

/// Tervin Rules acting as an agent runtime's permission arbiter.
///
/// Reached only when a runtime asks Tervin before acting. Every decision is
/// written to the audit log, whichever way it goes, so the record shows what was
/// requested as well as what ran.
struct TervinArbiter {
    rules: Arc<RulesEngine>,
    store: Arc<Store>,
}

#[async_trait::async_trait]
impl PermissionArbiter for TervinArbiter {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        let ArbiterRequest {
            thread_id,
            runtime_id,
            tool_name,
            input,
            cwd,
        } = request;

        // Render the action the way the user will see it — and, more importantly,
        // the way the classifier has to read it. Everything below hangs off this
        // string: `RulesEngine::evaluate` hands it to `classify`, matches policy
        // patterns against it, and keys standing grants on it.
        let action = match shell_command(tool_name, input) {
            Some(command) => command.to_string(),
            None => format!(
                "{tool_name} {}",
                agent_runtime::claude::normalize::summarise_tool_input(tool_name, input, cwd)
            ),
        };

        let kind = match tool_name {
            name if is_shell_tool(name) => ActionKind::Command,
            "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => ActionKind::FileWrite,
            "WebFetch" | "WebSearch" => ActionKind::NetworkRequest,
            _ => ActionKind::ToolCall,
        };

        // The runtime that asked, not whichever one was written down first. This is
        // the name the approval sheet shows under "Who requested this" and the agent
        // an audit row is attributed to, and one arbiter serves every adapter — a
        // Gemini session asking to `rm -rf` a directory must not be presented to the
        // user as Claude Code asking.
        let ctx = ActionContext::agent(runtime_id, cwd, thread_id.clone(), true);
        let decision = self.rules.evaluate(&action, kind, &ctx);

        let _ = self.store.append_audit(
            Some(thread_id),
            runtime_id,
            &action,
            "requested",
            None,
            Some("tervin"),
            None,
            None,
            None,
        );

        match decision {
            Decision::Allow { reason, .. } => {
                let _ = self.store.append_audit(
                    Some(thread_id),
                    "tervin",
                    &action,
                    "decided",
                    Some("allowed"),
                    Some("tervin"),
                    None,
                    None,
                    Some(&reason),
                );
                ArbiterDecision::Allow
            }
            Decision::Deny { reason, .. } => {
                let _ = self.store.append_audit(
                    Some(thread_id),
                    "tervin",
                    &action,
                    "decided",
                    Some("denied"),
                    Some("tervin"),
                    None,
                    None,
                    Some(&reason),
                );
                ArbiterDecision::Deny { reason }
            }
            // The action needs a human. The request is already queued for the
            // UI; refusing this attempt is the safe answer, and the user can
            // approve and let the agent retry.
            Decision::RequireApproval { request } => {
                let reason = format!(
                    "Held for review by Tervin Rules: {}. Approve it in Tervin and ask the agent to retry.",
                    request.reason
                );
                let _ = self.store.append_audit(
                    Some(thread_id),
                    "tervin",
                    &action,
                    "decided",
                    Some("held"),
                    Some("tervin"),
                    None,
                    serde_json::to_string(&request.risk).ok().as_deref(),
                    Some(&reason),
                );
                ArbiterDecision::Deny { reason }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_runtime::runtime::PermissionArbiter;

    /// The arbiter as the application wires it: the real rules engine, the default
    /// rule set, and a real database for the audit rows.
    ///
    /// The store is kept alongside the arbiter because `TempDir` deletes the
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
                store: Arc::new(store),
            },
            dir,
        )
    }

    /// A request as an adapter builds one, with the fields a test does not care
    /// about filled in. Keeps a five-field struct literal out of every case.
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
            cwd: "/tmp",
        }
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

        let ArbiterDecision::Deny { reason } = decision else {
            panic!("`rm -rf` was allowed through the gate");
        };
        // The refusal has to be the agent's next instruction, not a bare "no": the
        // agent is blocked on this string and it is what reaches the timeline.
        assert!(
            reason.contains("Approve it in Tervin"),
            "the refusal should say what to do next: {reason}"
        );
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
                cwd: "/tmp",
            })
            .await;

        let entries = arbiter.store.recent_audit(10).unwrap();
        let requested = entries
            .iter()
            .find(|e| e.phase == "requested")
            .expect("the request itself should be recorded, not only the decision");
        assert_eq!(requested.actor, "gemini-acp");
        assert_eq!(requested.thread_id.as_deref(), Some(thread.as_str()));
    }

    #[test]
    fn every_shell_tool_name_is_one_an_adapter_actually_sends() {
        // A guard against this list growing by guesswork. `Bash` is Claude Code's
        // tool name and `execute` is what the ACP adapter passes on both routes an
        // agent can ask to run something; both are asserted against the adapter
        // source rather than restated, because a rename there is exactly what would
        // silently reopen the hole.
        let acp = include_str!("../../agent-runtime/src/acp/mod.rs");
        assert!(
            acp.contains(r#"conn.decide("execute""#),
            "the ACP adapter no longer asks about `execute` for terminal/create; \
             SHELL_TOOLS is now wrong"
        );
        assert!(
            acp.contains(r#"Some(_) => "execute","#),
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
}
