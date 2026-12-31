//! Agent profiles: several installs or accounts of the same runtime.
//!
//! It is normal to have more than one of the same agent — a work account and a
//! personal one, a stable release and a nightly, a local model and a hosted one.
//! For Claude Code these are usually distinguished by `CLAUDE_CONFIG_DIR`, and
//! people typically wire them up as shell aliases:
//!
//! ```text
//! alias claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'
//! alias claude-personal='CLAUDE_CONFIG_DIR=~/.claude-personal claude'
//! ```
//!
//! **Those aliases cannot work here.** Tervin launches agents as direct child
//! processes rather than through an interactive shell, which is deliberate: going
//! through a shell would mean quoting user input into a command line, and would
//! make what actually ran depend on the user's rc files. An alias is a shell
//! feature and is simply not visible to `execve`.
//!
//! So the same idea is modelled explicitly. A profile names a runtime, a binary,
//! and the environment to launch it with — and [`import_candidates`] can read
//! existing aliases and config directories so an existing setup carries over
//! rather than being retyped.
//!
//! ## Environment isolation
//!
//! A profile's environment is authoritative. Tervin scrubs the variables that
//! select an account before applying the profile's own, because Tervin may itself
//! have been launched from a shell where `CLAUDE_CONFIG_DIR` is already set — and
//! silently inheriting it would run the *work* account under a profile labelled
//! *personal*. Getting that wrong is not a cosmetic bug.
//!
//! ## Secrets
//!
//! The aliases people actually have often carry a key inline:
//! `alias claude-work='ANTHROPIC_API_KEY=sk-… claude'`. Importing one verbatim
//! would copy a live credential into `agents.toml` and print it in Settings, so a
//! secret-shaped name is kept and its value is not: it goes in
//! [`AgentProfile::secrets_from_env`], and [`AgentProfile::resolved_env`] reads the
//! value from Tervin's own environment at launch. A profile that names a secret
//! nobody exported refuses to start rather than failing on authentication later.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tervin_core::binaries::run_briefly;

/// Variables that select which account or configuration an agent uses.
///
/// These are cleared before a profile's own environment is applied, so a profile
/// fully determines the identity it runs as.
pub const ACCOUNT_SELECTING_VARS: [&str; 4] = [
    "CLAUDE_CONFIG_DIR",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
];

/// Variables Tervin always clears from a child agent's environment.
///
/// These are set by an enclosing Claude Code session. Leaking them into a child
/// makes the child believe it is a continuation of its parent.
pub const INHERITED_SESSION_VARS: [&str; 6] = [
    "CLAUDECODE",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_PID",
    "CLAUDE_PARENT_SESSION_ID",
];

/// Substrings that make a variable name a credential rather than a setting.
///
/// Matched against the name, never the value: a value test would have to guess at
/// key formats and would miss whichever one is invented next, while a name that says
/// `KEY` is the user saying what it holds. The match is deliberately broad. A false
/// positive costs a value Tervin declines to store and reads from the environment
/// instead — visible, and said out loud before a Thread starts. A false negative
/// writes a live credential into a config file, which is the failure this exists to
/// prevent.
///
/// Every credential in [`ACCOUNT_SELECTING_VARS`] matches one of these today;
/// `every_account_selecting_credential_is_a_secret` fails if a future one does not.
const SECRET_NAME_MARKERS: [&str; 4] = ["KEY", "TOKEN", "SECRET", "PASSWORD"];

/// Whether a variable name is one whose value Tervin refuses to hold.
fn is_secret_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    SECRET_NAME_MARKERS.iter().any(|m| upper.contains(m))
}

/// Where a secret goes when the agent asks a local address of Tervin's for it: names only. The
/// value is pasted in Settings and held by the app, in memory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SecretAddress {
    /// The variable the agent finds a stand-in in, such as `EXAMPLE_TOKEN`.
    pub name: String,
    /// The one host the value is sent to, such as `api.example.com`.
    pub host: String,
    /// The variable the agent's tool reads its address from, such as `EXAMPLE_URL`.
    pub address_env: String,
}

fn one_or_many<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Vec<SecretAddress>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Written {
        One(SecretAddress),
        Many(Vec<SecretAddress>),
    }
    Ok(match Option::<Written>::deserialize(from)? {
        None => Vec::new(),
        Some(Written::One(one)) => vec![one],
        Some(Written::Many(many)) => many,
    })
}

/// One configured agent the user can pick from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentProfile {
    /// Stable key, used in config, the CLI, and workspace defaults.
    pub id: String,
    /// What the picker shows, e.g. "Claude · Work".
    pub name: String,
    /// Which adapter drives it.
    pub runtime_id: String,
    /// Executable to run. Resolved on `PATH` when not absolute.
    pub binary: String,
    /// The address this profile talks to, for a profile that runs no binary at all.
    ///
    /// Set only by [`Self::for_endpoint`]. A model endpoint is reached over HTTP, so
    /// `binary` is empty for one of these and there is nothing else on the profile
    /// that says which server it is — the id is a slug and the name is whatever the
    /// user typed. It is a label and not the address the adapter uses: the
    /// `[[endpoint]]` block holds that, and [`crate::registry::RuntimeRegistry`]
    /// builds the adapter from it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub endpoint: Option<String>,
    /// Arguments placed before Tervin's own.
    #[serde(default)]
    pub args: Vec<String>,
    /// Environment applied after scrubbing. `~` and `$HOME` are expanded in values.
    ///
    /// Written to `agents.toml` with its values, and the one place a credential-shaped
    /// value can be at rest in that file. See [`ProfileConfig::save_to`] for why it is
    /// kept rather than filtered, and [`Self::secrets_from_env`] for the field that
    /// keeps a value out of the file entirely.
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Names of variables whose *values* Tervin refuses to hold.
    ///
    /// The value is read from the environment Tervin itself is running in, at
    /// launch, and is never written to `agents.toml`. This exists because the
    /// aliases people already have look like
    /// `alias claude-work='ANTHROPIC_API_KEY=sk-… claude'`, and importing one
    /// verbatim would copy a live credential into a config file and print it in
    /// Settings. A profile that names a secret it cannot find says so before a
    /// Thread starts; see [`AgentProfile::missing_secrets`].
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub secrets_from_env: Vec<String>,
    /// The secrets this profile's agent may use and is never given (#916, #1028), each for its own
    /// site. The app reads them at a launch; [`Self::resolved_env`] does not, so nothing here hands
    /// the agent anything for one. `secret_address`, one table, is how a file said it before #1028.
    #[serde(
        default,
        alias = "secret_address",
        deserialize_with = "one_or_many",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub secret_addresses: Vec<SecretAddress>,
    /// Whether an agent started by hand under this profile goes on when Tervin's window closes
    /// (#911). The app decides which launches can; absent is off.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub keep_on_quit: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<String>,
    /// The version of the Agent Client Protocol to ask this agent for; absent is 1. Under 2 the
    /// agent runs its own commands and writes its own files, so the window cannot set it: the app
    /// does, once a person confirmed it for this profile as it stands (spec 033 US3).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acp_protocol: Option<u32>,
    /// A short label for the status rail, e.g. "work".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub badge: Option<String>,
    /// Marks a profile as touching production or a shared account, so the UI can
    /// make that visible before a Thread starts.
    #[serde(default)]
    pub sensitive: bool,
}

impl AgentProfile {
    /// The default profile: whatever `claude` resolves to, with no overrides.
    pub fn default_claude() -> Self {
        Self {
            id: "claude".to_string(),
            name: "Claude Code".to_string(),
            runtime_id: "claude-code".to_string(),
            binary: "claude".to_string(),
            endpoint: None,
            args: Vec::new(),
            env: BTreeMap::new(),
            secrets_from_env: Vec::new(),
            secret_addresses: Vec::new(),
            keep_on_quit: false,
            model: None,
            permission_mode: None,
            acp_protocol: None,
            badge: None,
            sensitive: false,
        }
    }

    /// The profile that makes a saved endpoint selectable.
    ///
    /// Persisting an endpoint is not the same as being able to use it. A Thread is
    /// started from a profile and from nothing else — `thread_start` resolves its
    /// adapter with `profile.runtime_id` — so an endpoint with a `[[endpoint]]` block
    /// and no profile is registered, discovered, listed in the survey, and impossible
    /// to pick. Both records are built from one [`SavedEndpoint`] here rather than at
    /// the call site, so the address in the picker and the address the adapter talks
    /// to cannot come apart.
    ///
    /// `binary` stays empty because this profile launches no process.
    /// `thread_start` filters an empty binary out of the [`crate::LaunchConfig`] it
    /// builds, and [`crate::local::LocalModelRuntime`] reads none of it: it is an
    /// HTTP client.
    ///
    /// Nothing here upgrades an endpoint into an agent. What the picker draws beside
    /// it is the runtime's tier, and [`crate::local::LocalModelRuntime`] declares
    /// [`tervin_core::Tier::Conversational`] — it answers, and it cannot act. That is a
    /// claim about another crate's interface, so it is named rather than assumed:
    /// `tervin_app::commands::AgentsOverview` carries the tier per runtime id, and
    /// `ui/src/app.profilepicker.dom.test.tsx` is what fails if the row stops drawing
    /// it. It did not draw it when this comment was first written, and a row for
    /// something that cannot act looked exactly like a row for something that can.
    pub fn for_endpoint(endpoint: &SavedEndpoint) -> Self {
        Self {
            // The registry registers the adapter under the endpoint's id, so this is
            // also the `runtime_id` that has to resolve for a Thread to start.
            id: endpoint.id.clone(),
            name: endpoint.name.clone(),
            runtime_id: endpoint.id.clone(),
            binary: String::new(),
            endpoint: Some(endpoint.base_url.clone()),
            args: Vec::new(),
            env: BTreeMap::new(),
            // Deliberately not `api_key_env`. A secret named on the profile makes
            // `missing_secrets` refuse to start a Thread when the variable is unset,
            // and an endpoint that wants no key is the ordinary case — a local server
            // usually has none. The registry resolves the name when it builds the
            // adapter; see [`crate::registry::RuntimeRegistry::apply_saved_endpoints`].
            secrets_from_env: Vec::new(),
            secret_addresses: Vec::new(),
            keep_on_quit: false,
            model: None,
            permission_mode: None,
            acp_protocol: None,
            badge: None,
            sensitive: false,
        }
    }

    /// The environment to launch with: the current environment, scrubbed of
    /// account- and session-selecting variables, then overlaid with the profile's.
    ///
    /// Returned as explicit `(key, value)` pairs, with removals represented as an
    /// empty value so the caller can apply them deterministically.
    ///
    /// Names in `secrets_from_env` are read from Tervin's own environment on the way
    /// through. A name that is not set there is left absent rather than emptied —
    /// [`Self::missing_secrets`] is what reports it.
    ///
    /// # Every launch path this is applied on
    ///
    /// This function only produces a list. Something else has to put it on a child
    /// process, and a launch path that assembles an environment of its own instead is
    /// how the scrub below silently stops happening: the profile still looks right in
    /// Settings, `missing_secrets` still refuses, and an ambient `CLAUDE_CONFIG_DIR`
    /// decides which account runs anyway. So there is one producer and four runtimes,
    /// and all of them are named here.
    ///
    /// **Produced** by `tervin_app::commands::thread_start`, which assigns it to
    /// [`crate::runtime::LaunchConfig`]'s `env`. That is the only place in the app
    /// where a profile becomes a running process, which is why it is also the only
    /// place [`Self::missing_secrets`] has to be consulted.
    ///
    /// **Applied** by [`crate::claude::ClaudeCodeRuntime`], [`crate::codex::CodexRuntime`],
    /// [`crate::acp::AcpRuntime`] and [`crate::muse::MuseRuntime`], each through
    /// [`crate::runtime::apply_env`] —
    /// the only thing that spells an empty value as a removal rather than as an empty
    /// string. Codex clones the list onto its session and re-applies it per turn,
    /// because every `codex exec` is a fresh process.
    ///
    /// **Not applied** by [`crate::local::LocalModelRuntime`], which starts no process
    /// at all: it is an HTTP client, and an endpoint's API key is held in memory for
    /// as long as the app runs and is written nowhere.
    ///
    /// Panes are deliberately not on that list. `terminal_core::PtySession::spawn`
    /// builds a shell's environment itself and no profile reaches it, and an agent
    /// someone starts by hand in a pane is observed rather than launched — see
    /// `tervin_app::pane_agents`, which spawns nothing.
    ///
    /// `every_agent_runtime_is_named_with_how_it_gets_the_environment` holds the
    /// runtime half of that list against the source. The producer is in another crate
    /// and out of its reach; that half is a claim in prose.
    pub fn resolved_env(&self) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = Vec::new();

        // Anything the profile sets wins outright.
        for (k, v) in &self.env {
            out.push((k.clone(), expand_home(v)));
        }

        // Named secrets are read from Tervin's own environment here, and the names
        // that produced a value are then held back from the scrub below. Order is
        // load-bearing: the scrub pushes an *empty* value, an empty value is a
        // removal (see `apply_env`), and `ANTHROPIC_API_KEY=""` would unset the very
        // key the user exported rather than pass it through.
        let mut passed_through: Vec<&str> = Vec::new();
        for name in &self.secrets_from_env {
            if self.env.contains_key(name) {
                continue;
            }
            match std::env::var(name) {
                Ok(value) if !value.is_empty() => {
                    out.push((name.clone(), value));
                    passed_through.push(name.as_str());
                }
                // Absent, or present but empty, which the child cannot tell apart
                // from absent. Left to the scrub, and reported by `missing_secrets`
                // before a Thread starts.
                _ => {}
            }
        }

        // Clear identity-bearing variables the profile did not set, so an
        // ambient value cannot decide which account runs.
        for var in ACCOUNT_SELECTING_VARS
            .iter()
            .chain(INHERITED_SESSION_VARS.iter())
        {
            if !self.env.contains_key(*var) && !passed_through.contains(var) {
                out.push((var.to_string(), String::new()));
            }
        }

        out
    }

    /// Secrets this profile names that are not set where Tervin is running.
    ///
    /// A profile carries the name and not the value, so an absent variable means the
    /// agent would launch and then fail on authentication with an error of its own
    /// wording. Saying it here, before anything starts, is the only place the answer
    /// is still specific: this profile, this variable name.
    pub fn missing_secrets(&self) -> Vec<String> {
        self.secrets_from_env
            .iter()
            .filter(|name| !self.env.contains_key(*name))
            .filter(|name| !matches!(std::env::var(name.as_str()), Ok(v) if !v.is_empty()))
            .cloned()
            .collect()
    }

    /// A one-line description of what makes this profile distinct, for the picker.
    pub fn describe(&self) -> String {
        if let Some(dir) = self.env.get("CLAUDE_CONFIG_DIR") {
            return format!("config: {}", abbreviate(&expand_home(dir)));
        }
        if self.env.contains_key("ANTHROPIC_API_KEY") {
            return "API key from profile".to_string();
        }
        if let Some(first) = self.secrets_from_env.first() {
            return format!("{first} from your environment");
        }
        // An endpoint profile has no executable, and the line below would describe it
        // by the one thing it does not have: "binary: ". The address is what tells two
        // endpoints apart, and it is the thing a reader can check.
        if let Some(url) = &self.endpoint {
            return format!("endpoint: {url}");
        }
        if self.binary != "claude" {
            return format!("binary: {}", self.binary);
        }
        "default configuration".to_string()
    }
}

/// A model endpoint the user added by hand.
///
/// Endpoints live in `agents.toml` beside profiles rather than in a file of their own
/// because they answer the same question a profile does — *which* thing an agent
/// picker offers — and one document means one thing to read, write and watch.
///
/// This is deliberately not the shape [`crate::local::LocalEndpoint`] has. That type
/// carries an `install_hint`, which only makes sense for an endpoint Tervin ships a
/// suggestion for, and it carries no key at all because the runtime holds the key in
/// memory. What is persisted is the address and, at most, the *name* of the variable
/// the key comes from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedEndpoint {
    /// Runtime id, which is what the registry registers the adapter under. An id that
    /// matches one Tervin ships replaces it, so an endpoint moved to another port is
    /// corrected rather than duplicated.
    pub id: String,
    /// What the picker shows.
    pub name: String,
    /// Base URL, with or without the `/v1` suffix. [`crate::local::normalise_base_url`]
    /// accepts it written the way a person types it.
    pub base_url: String,
    /// Name of the variable holding the key — never the key.
    ///
    /// The same rule as [`AgentProfile::secrets_from_env`] and for the same reason:
    /// writing a bearer token into `agents.toml` would be a secret at rest in a
    /// plain file, and the decision on record is that Tervin stores the name and
    /// reads the value from its own environment when the adapter is built. An
    /// endpoint whose variable is unset still loads and still works against a server
    /// that wants no key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key_env: Option<String>,
}

/// The on-disk profile set.
///
/// `PartialEq` so a reload can ask whether the file now says something *different*
/// rather than merely that it was written. Tervin writes this file itself from
/// Settings, and a watcher that acted on every write would answer the user's own save
/// with a reload of the value they just saved.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ProfileConfig {
    /// Profile id used when none is chosen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_profile: Option<String>,
    #[serde(default, rename = "profile")]
    pub profiles: Vec<AgentProfile>,
    /// Model endpoints the user added. `serde(default)` so every `agents.toml`
    /// written before this existed still parses as one with no endpoints.
    #[serde(default, rename = "endpoint")]
    pub endpoints: Vec<SavedEndpoint>,
    /// `[[routing.rule]]`, in file order (spec 002). Written by hand; Settings never edits it,
    /// and [`Self::replacing_profiles`] carries it forward.
    #[serde(default, skip_serializing_if = "Routing::is_empty")]
    pub routing: Routing,
}

/// The `[routing]` table of `agents.toml`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Routing {
    #[serde(default, rename = "rule")]
    pub rules: Vec<crate::routing::RoutingRule>,
}

impl Routing {
    fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }
}

impl ProfileConfig {
    /// Path of the profile file. Platform-dependent; see
    /// [`tervin_core::paths::config_dir`].
    pub fn path() -> PathBuf {
        tervin_core::paths::config_dir().join("agents.toml")
    }

    /// Load profiles, falling back to a single default profile.
    ///
    /// A malformed file is reported rather than silently replaced, so a typo
    /// never quietly discards a user's configuration.
    ///
    /// This answers the *startup* question — "what should Tervin begin with" — where a
    /// bootstrap is the only answer available. It is the wrong answer once something is
    /// already running, which is why [`Self::read`] exists beside it.
    pub fn load() -> (Self, Option<String>) {
        let path = Self::path();
        match Self::read(&path) {
            Ok(config) => (config, None),
            // No file yet is not a fault: the first run writes one. A link whose target is
            // missing is a file that cannot be read, and is said (#532).
            Err(_) if path.symlink_metadata().is_err() => (Self::bootstrap(), None),
            Err(e) => (Self::bootstrap(), Some(e)),
        }
    }

    /// Read and parse one profile file, with no fallback of any kind.
    ///
    /// [`Self::load`] turns a malformed file into a bootstrap because at startup there
    /// is nothing else to run with. A *reload* has something else — the profiles that
    /// were working a second ago — and substituting a bootstrap there would discard a
    /// user's whole configuration the moment they saved a half-typed line. So this
    /// hands back the parser's own error, with the file named, and leaves the choice of
    /// what to keep to the caller.
    ///
    /// An empty `[[profile]]` list still yields the default profile, exactly as `load`
    /// does. Startup and reload must not disagree about what an empty file means, or
    /// the picker would hold one agent until the file was next touched and none after.
    pub fn read(path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|e| format!("{} could not be read: {e}", path.display()))?;
        Self::parse(&text, path)
    }

    /// This as it reads back from the file it is written to, which is what the file is compared with
    /// before the next save (#1042).
    pub fn as_written(self) -> Self {
        let text = toml::to_string_pretty(&self).unwrap_or_default();
        Self::parse(&text, &Self::path()).unwrap_or(self)
    }

    fn parse(text: &str, path: &Path) -> Result<Self, String> {
        let mut config = toml::from_str::<Self>(text)
            .map_err(|e| format!("{} could not be parsed: {e}", path.display()))?;
        config.routing_problem().map_or(Ok(()), |problem| {
            Err(format!("{}: {problem}", path.display()))
        })?;
        if config.profiles.is_empty() {
            config.profiles.push(AgentProfile::default_claude());
        }
        config.give_every_endpoint_a_profile();
        config.read_every_binary_once();
        Ok(config)
    }

    /// What makes the rules unusable as written: two with one id, or a word that is not plain.
    /// Refused whole, as a parse error is, rather than dropped. A rule naming a profile id is
    /// not refused here: `agent` is only compared with runtime ids, so it selects nothing and
    /// the route says so, and a Settings save that adds a profile cannot make the file unreadable.
    fn routing_problem(&self) -> Option<String> {
        let rules = &self.routing.rules;
        if let Some((rule, word)) = rules.iter().find_map(|rule| {
            [&rule.id, &rule.agent]
                .into_iter()
                .chain(&rule.categories)
                .find(|w| !crate::routing::plain(w))
                .map(|w| (rule, w))
        }) {
            return Some(format!(
                "routing rule `{}` holds {word:?}, which is not a plain word: an id, a category \
                 and an agent are letters, digits, `-`, `_` and `.`.",
                rule.id.escape_debug()
            ));
        }
        rules
            .iter()
            .enumerate()
            .find(|(at, rule)| rules[..*at].iter().any(|r| r.id == rule.id))
            .map(|(_, rule)| format!("two routing rules are named `{}`.", rule.id))
    }

    /// Read every profile's `binary` here, once, so every launch path is handed one value.
    ///
    /// Trimmed, and on a built-in ACP id or a structured adapter's a blank one becomes that
    /// adapter's own program. The Thread, the Task preview and the Task assembly each used to read
    /// the raw string their own way, and code review rounds 3 to 5 each found one more spelling
    /// they disagreed on: a trailing space, then a blank, then a file named " " that the Task found
    /// on PATH; #221 found a blank `codex` that a Thread started and a Task looked up as "". A blank
    /// binary on any other runtime stays blank, because an endpoint legitimately has none.
    ///
    /// Applied on both ways in: the file, here, and Settings, in [`Self::replacing_profiles`].
    fn read_every_binary_once(&mut self) {
        let built_ins = crate::acp::known_acp_agents();
        for profile in &mut self.profiles {
            profile.binary = profile.binary.trim().to_string();
            if profile.binary.is_empty() {
                let own = built_ins
                    .iter()
                    .find(|spec| spec.runtime_id == profile.runtime_id)
                    .map(|spec| spec.binary.clone())
                    .or_else(|| match profile.runtime_id.as_str() {
                        crate::claude::RUNTIME_ID => Some(crate::claude::default_binary()),
                        "codex" => Some(crate::codex::runtime::DEFAULT_BINARY.to_string()),
                        crate::muse::RUNTIME_ID => Some(crate::muse::BINARY.to_string()),
                        _ => None,
                    });
                if let Some(binary) = own {
                    profile.binary = binary;
                }
            }
        }
    }

    /// Give any saved endpoint that has no profile the one that makes it selectable.
    ///
    /// [`Self::adding_endpoint`] writes both records, so an endpoint added under
    /// Settings arrives with its profile already beside it. A `[[endpoint]]` block
    /// somebody typed into `agents.toml` does not — and hand-editing that file is a
    /// supported route, watched and reloaded while Tervin runs. Without this the
    /// endpoint is registered, discovered, listed under Discovered runtimes, and
    /// impossible to start: a Thread comes from a profile and from nothing else, and
    /// `thread_start` resolves its adapter with `profile.runtime_id`, so there is
    /// nothing for it to resolve. That is the exact failure [`AgentProfile::for_endpoint`]
    /// exists to make impossible, reachable through the one door it was not applied to.
    ///
    /// Done on the way in rather than at the call sites, so both doors — startup and the
    /// watcher's reload — are the same door.
    ///
    /// Matched on `runtime_id` and not on `id`, because `runtime_id` is what has to
    /// resolve. A profile the user wrote themselves, under whatever id they liked, is
    /// already what this is for and is left alone.
    fn give_every_endpoint_a_profile(&mut self) {
        let missing: Vec<AgentProfile> = self
            .endpoints
            .iter()
            .filter(|e| !self.profiles.iter().any(|p| p.runtime_id == e.id))
            .map(AgentProfile::for_endpoint)
            .collect();
        self.profiles.extend(missing);
    }

    /// A starting configuration, including any profiles discoverable from an
    /// existing setup.
    pub fn bootstrap() -> Self {
        let mut profiles = vec![AgentProfile::default_claude()];
        // Added unasked, so not on a name alone: whether a `muse` is Muse Code is its version
        // line's to say, which the offer in Settings reads.
        for candidate in import_candidates()
            .into_iter()
            .filter(|c| c.profile.runtime_id != crate::muse::RUNTIME_ID)
        {
            if !profiles.iter().any(|p| p.id == candidate.profile.id) {
                profiles.push(candidate.profile);
            }
        }
        Self {
            default_profile: Some("claude".to_string()),
            profiles,
            // Nothing to import: an endpoint is added by hand, and there is no
            // existing setup on the machine to read one out of.
            endpoints: Vec::new(),
            routing: Routing::default(),
        }
    }

    /// This configuration with a new profile set, and everything else kept.
    ///
    /// Settings edits profiles and sends back only profiles, so the obvious way to
    /// apply that — construct a `ProfileConfig` from the two fields that arrived —
    /// silently drops every field the panel does not know about. That is not a
    /// hypothetical: `agents.toml` now also holds `[[endpoint]]`, and building the
    /// config literally would have deleted every saved endpoint the first time
    /// somebody pressed Save on an unrelated profile. The knowledge of what else is
    /// in the file belongs to the type that owns the file, so a field added later is
    /// carried forward by construction rather than by a caller remembering to.
    pub fn replacing_profiles(
        &self,
        profiles: Vec<AgentProfile>,
        default_profile: Option<String>,
    ) -> Self {
        let mut next = Self {
            default_profile,
            profiles,
            ..self.clone()
        };
        next.read_every_binary_once();
        next
    }

    /// This configuration with an endpoint added, and the profile that makes it
    /// choosable added beside it.
    ///
    /// Two records for one endpoint, written together here rather than by the caller.
    /// The `[[endpoint]]` block is what the registry rebuilds an adapter from after a
    /// restart; the `[[profile]]` is what the composer's agent picker lists, and
    /// `thread_start` accepts nothing else. Writing one without the other is the
    /// defect this exists to make impossible — an endpoint that is saved, registered,
    /// discovered, and cannot be started.
    ///
    /// Both are replaced rather than appended. The id is derived from the name the
    /// user typed, so adding the same name again with a different address is that
    /// server having moved, not a second one.
    pub fn adding_endpoint(&self, endpoint: SavedEndpoint) -> Self {
        let profile = AgentProfile::for_endpoint(&endpoint);
        let mut next = self.clone();
        next.endpoints.retain(|e| e.id != endpoint.id);
        next.profiles.retain(|p| p.id != profile.id);
        next.endpoints.push(endpoint);
        next.profiles.push(profile);
        next
    }

    pub fn save(&self) -> std::io::Result<PathBuf> {
        self.save_to(&Self::path())
    }

    /// Write the profile set to a given path.
    ///
    /// A parameter rather than always [`Self::path`] so what lands on disk can be
    /// asserted without writing over the developer's own configuration — the same
    /// reason [`crate::instructions::discover`] takes a home directory.
    pub fn save_to(&self, path: &Path) -> std::io::Result<PathBuf> {
        // The file is rebuilt whole from what is loaded, so one that was refused would lose the
        // hand edit it was refused for. Asked of the link itself, as `load` does.
        if path.symlink_metadata().is_ok() {
            Self::read(path).map_err(|why| {
                std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    format!("Nothing was saved, so your edit is still in the file. Fix it and try again. {why}"),
                )
            })?;
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let text = toml::to_string_pretty(self)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        let header = "# Tervin agent profiles.\n\
                      #\n\
                      # Each profile is one agent install or account. Shell aliases cannot be\n\
                      # used here: Tervin launches agents directly rather than through a shell,\n\
                      # so the environment is set explicitly below.\n\
                      #\n\
                      # `secrets_from_env` names variables read from the environment Tervin was\n\
                      # launched in. Tervin never writes their values here.\n\
                      #\n\
                      # A value you write into a profile's `env` is kept: it is written back\n\
                      # exactly as you left it, credential-shaped or not, because dropping it\n\
                      # would delete configuration you typed. Use `secrets_from_env` for a\n\
                      # value you would rather was not in a file. This file is owner-only.\n\
                      #\n\
                      # Each `[[endpoint]]` is a model endpoint you added. Its address is written\n\
                      # here so it is still there after a restart, and the `[[profile]]` beside it\n\
                      # is what puts it in the agent picker. `api_key_env` is the name of the\n\
                      # variable its key is read from, at use time; the key itself is never\n\
                      # written to this file.\n\
                      #\n\
                      # Switch with the command palette, the composer's agent picker, or\n\
                      # `tervin agent --profile <id>`.\n\n";
        // Owner-only: this file says which account each agent runs as, and the user
        // may well add a value to `env` by hand that they would not want readable by
        // every other account on the machine.
        //
        // That mode is also what carries the one exception to no-secret-at-rest. Every
        // path where *Tervin* turns something typed into something persisted drops the
        // value and keeps the name: `parse_alias_line` for an adopted alias, and
        // [`SavedEndpoint`], which has no field for a key at all. `AgentProfile::env`
        // is the exception, because the value there is not Tervin's to remove — it was
        // hand-written into this file, and `agents_save_profiles` rewrites the whole
        // file on any save at all, so filtering here would delete a user's credential
        // the first time they picked a different default profile. The decision is
        // therefore: keep it, say so in the header above, and rely on the mode.
        // `a_value_hand_written_into_a_profiles_env_is_kept_and_the_file_stays_owner_only`
        // is what fails if either half of that stops being true.
        tervin_core::paths::write_private(path, format!("{header}{text}"))?;
        Ok(path.to_path_buf())
    }

    pub fn get(&self, id: &str) -> Option<&AgentProfile> {
        self.profiles.iter().find(|p| p.id == id)
    }

    pub fn default_or_first(&self) -> Option<&AgentProfile> {
        self.default_profile
            .as_deref()
            .and_then(|id| self.get(id))
            .or_else(|| self.profiles.first())
    }
}

/// A profile Tervin found on the machine but has not adopted.
///
/// Never enabled automatically: adopting a profile decides which account an agent
/// runs as, and that is the user's call.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportCandidate {
    pub profile: AgentProfile,
    /// Where this was found, shown verbatim before the user accepts it.
    pub source: String,
}

/// Discover plausible profiles from the existing setup.
///
/// Two sources, both read-only:
///
/// 1. **Shell aliases.** The conventional way to run multiple accounts. The
///    user's interactive shell is asked to list its aliases, and any that invoke a
///    known agent binary with environment overrides are offered.
/// 2. **Config directories.** `~/.claude-*` siblings, which is what
///    `CLAUDE_CONFIG_DIR` points at.
/// 3. **Installed ACP agents.** Any agent Tervin can drive over the Agent Client
///    Protocol whose binary is on `PATH`, because a structured integration that
///    the user has to hand-configure is one most people will never find.
pub fn import_candidates() -> Vec<ImportCandidate> {
    import_candidates_in(dirs::home_dir().as_deref())
}

/// [`import_candidates`] with the home directory named rather than discovered.
///
/// Only the config-directory scan takes it, because that is the only source here that
/// is a question about one directory: the other three ask the machine — its PATH, its
/// login shell's aliases — and mean the same thing whichever home is being surveyed.
///
/// It is a parameter so a caller can survey a home that is not this process's without
/// setting `$HOME`, which is a process-wide change that every other thread and every
/// other test would see.
pub fn import_candidates_in(home: Option<&Path>) -> Vec<ImportCandidate> {
    let mut out: Vec<ImportCandidate> = Vec::new();
    let mut seen: Vec<String> = Vec::new();

    for candidate in candidates_from_aliases()
        .into_iter()
        .chain(candidates_from_config_dirs(home))
        .chain(candidates_from_acp_agents())
        .chain(candidates_from_codex())
        .chain(candidates_from_muse())
    {
        if seen.contains(&candidate.profile.id) {
            continue;
        }
        seen.push(candidate.profile.id.clone());
        out.push(candidate);
    }
    out
}

/// Offer a profile for every installed ACP agent.
/// Offer Codex when it is installed.
///
/// Offered rather than added: the source line says what Tervin can and cannot do with it,
/// and a user who sees "cannot gate" before accepting is making an informed choice. A
/// profile that appeared on its own would not give them that.
fn candidates_from_codex() -> Vec<ImportCandidate> {
    let binary = crate::codex::runtime::DEFAULT_BINARY;
    let Some(path) = crate::path::which(binary) else {
        return Vec::new();
    };
    vec![ImportCandidate {
        profile: AgentProfile {
            id: "codex".to_string(),
            name: "Codex".to_string(),
            runtime_id: "codex".to_string(),
            binary: binary.to_string(),
            endpoint: None,
            // `exec --json` belongs to the adapter, not the profile: a user who removed
            // it from here would get a session that produces no events at all.
            args: Vec::new(),
            env: BTreeMap::new(),
            secrets_from_env: Vec::new(),
            secret_addresses: Vec::new(),
            keep_on_quit: false,
            model: None,
            permission_mode: None,
            acp_protocol: None,
            badge: None,
            sensitive: false,
        },
        source: format!(
            "{path} (structured JSONL; Tervin reads it but cannot gate it: Codex's own sandbox decides)"
        ),
    }]
}

/// Offer Muse Code when a `muse` is installed. Whether it is Muse Code is the version line's to
/// say, which discovery reads and this does not.
fn candidates_from_muse() -> Vec<ImportCandidate> {
    let binary = crate::muse::BINARY;
    let Some(path) = crate::path::which(binary) else {
        return Vec::new();
    };
    vec![ImportCandidate {
        profile: AgentProfile {
            id: crate::muse::RUNTIME_ID.to_string(),
            name: crate::muse::DISPLAY_NAME.to_string(),
            runtime_id: crate::muse::RUNTIME_ID.to_string(),
            binary: binary.to_string(),
            endpoint: None,
            args: Vec::new(),
            env: BTreeMap::new(),
            secrets_from_env: Vec::new(),
            secret_addresses: Vec::new(),
            keep_on_quit: false,
            model: None,
            permission_mode: None,
            acp_protocol: None,
            badge: None,
            sensitive: false,
        },
        source: format!(
            "{path} (its own session protocol; it asks Tervin where its profile and your saved \
             Muse rules do not allow a command)"
        ),
    }]
}

fn candidates_from_acp_agents() -> Vec<ImportCandidate> {
    crate::acp::known_acp_agents()
        .into_iter()
        .filter_map(|spec| {
            let path = crate::path::which(&spec.binary)?;
            Some(ImportCandidate {
                profile: AgentProfile {
                    id: spec.runtime_id.clone(),
                    name: spec.display_name.clone(),
                    runtime_id: spec.runtime_id,
                    binary: spec.binary,
                    endpoint: None,
                    // The ACP flag belongs to the adapter, not the profile: putting
                    // it here would let a user remove it and get a silent hang.
                    args: Vec::new(),
                    env: BTreeMap::new(),
                    secrets_from_env: Vec::new(),
                    secret_addresses: Vec::new(),
                    keep_on_quit: false,
                    model: None,
                    permission_mode: None,
                    acp_protocol: None,
                    badge: None,
                    sensitive: false,
                },
                source: format!("{path} (speaks the Agent Client Protocol)"),
            })
        })
        .collect()
}

/// How long the user's shell gets to list its aliases before Tervin stops caring.
const ALIAS_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

/// Ask the user's shell for its aliases and parse agent-launching ones.
///
/// Runs `$SHELL -ic alias`, which sources the user's rc files. That is the only
/// way to see aliases, and it is why the results are *offered* rather than
/// adopted: the command's output is treated as untrusted input and only ever
/// parsed, never executed.
fn candidates_from_aliases() -> Vec<ImportCandidate> {
    let shell = match std::env::var("SHELL") {
        Ok(s) if !s.is_empty() => s,
        _ => return Vec::new(),
    };

    // An interactive shell runs whatever the user's rc files contain, and some of
    // that waits: version managers that hit the network, prompt frameworks, a stray
    // `read`. Aliases are a convenience, so a shell that will not answer promptly is
    // simply one that offers nothing — never a reason to keep the caller waiting.
    let Some(stdout) = run_briefly(
        std::process::Command::new(&shell)
            .args(["-ic", "alias"])
            .stdin(std::process::Stdio::null()),
        ALIAS_TIMEOUT,
    ) else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&stdout);

    text.lines().filter_map(candidate_from_alias_line).collect()
}

/// One `alias` line as an offer, including what Tervin will not carry over.
fn candidate_from_alias_line(line: &str) -> Option<ImportCandidate> {
    let (name, profile) = parse_alias_line(line)?;
    // A dropped value is said here rather than discovered at launch. An alias is
    // often the only place a key is written down, so an offer that stayed quiet
    // about it would look complete and then fail on authentication.
    let source = match profile.secrets_from_env.join(", ") {
        s if s.is_empty() => format!("shell alias `{name}`"),
        s => format!(
            "shell alias `{name}` ({s} read from your environment at launch; \
             Tervin does not copy the value out of the alias)"
        ),
    };
    Some(ImportCandidate { profile, source })
}

/// Parse one `alias` line into a profile, if it launches a known agent.
///
/// Handles both `name='body'` and `alias name='body'`, with either quote style.
fn parse_alias_line(line: &str) -> Option<(String, AgentProfile)> {
    let line = line.trim().strip_prefix("alias ").unwrap_or(line.trim());
    let (name, body) = line.split_once('=')?;
    let name = name.trim();
    if name.is_empty() || name.contains(char::is_whitespace) {
        return None;
    }

    let body = body.trim();
    let body = body
        .strip_prefix('\'')
        .and_then(|b| b.strip_suffix('\''))
        .or_else(|| body.strip_prefix('"').and_then(|b| b.strip_suffix('"')))
        .unwrap_or(body);

    let tokens = shell_words_split(body)?;

    // Leading VAR=value assignments, then the program. A name that looks like a
    // credential keeps its name and loses its value: the value goes no further than
    // this function, and the profile records where to read it from instead.
    let mut env = BTreeMap::new();
    let mut secrets_from_env = Vec::new();
    let mut rest = tokens.into_iter().peekable();
    while let Some(tok) = rest.peek() {
        match tok.split_once('=') {
            Some((k, v))
                if !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') =>
            {
                if is_secret_name(k) {
                    secrets_from_env.push(k.to_string());
                } else {
                    env.insert(k.to_string(), v.to_string());
                }
                rest.next();
            }
            _ => break,
        }
    }

    let binary = rest.next()?;
    let program = binary.rsplit('/').next().unwrap_or(&binary).to_string();
    let runtime_id = runtime_for_program(&program)?;

    // An alias with no overrides adds nothing over the default profile.
    if env.is_empty() && secrets_from_env.is_empty() {
        return None;
    }

    let args: Vec<String> = rest.collect();
    let badge = name
        .rsplit('-')
        .next()
        .filter(|s| *s != name)
        .map(|s| s.to_string());

    Some((
        name.to_string(),
        AgentProfile {
            id: name.to_string(),
            name: pretty_name(name),
            runtime_id,
            binary,
            endpoint: None,
            args,
            env,
            secrets_from_env,
            secret_addresses: Vec::new(),
            keep_on_quit: false,
            model: None,
            permission_mode: None,
            acp_protocol: None,
            badge,
            sensitive: name.contains("work") || name.contains("prod"),
        },
    ))
}

/// Offer a profile per `~/.claude-*` configuration directory.
fn candidates_from_config_dirs(home: Option<&Path>) -> Vec<ImportCandidate> {
    let Some(home) = home else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(home) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        if !entry.path().is_dir() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        let Some(suffix) = name.strip_prefix(".claude-") else {
            continue;
        };
        // Only directories that look like a real config home.
        if !looks_like_claude_config(&entry.path()) {
            continue;
        }

        let id = format!("claude-{suffix}");
        let mut env = BTreeMap::new();
        env.insert(
            "CLAUDE_CONFIG_DIR".to_string(),
            entry.path().display().to_string(),
        );

        out.push(ImportCandidate {
            source: format!(
                "config directory {}",
                abbreviate(&entry.path().display().to_string())
            ),
            profile: AgentProfile {
                id: id.clone(),
                name: pretty_name(&id),
                runtime_id: "claude-code".to_string(),
                binary: "claude".to_string(),
                endpoint: None,
                args: Vec::new(),
                env,
                secrets_from_env: Vec::new(),
                secret_addresses: Vec::new(),
                keep_on_quit: false,
                model: None,
                permission_mode: None,
                acp_protocol: None,
                badge: Some(suffix.to_string()),
                sensitive: suffix.contains("work") || suffix.contains("prod"),
            },
        });
    }
    out.sort_by(|a, b| a.profile.id.cmp(&b.profile.id));
    out
}

/// Whether a directory is a Claude Code config home.
///
/// The test is for a *session store*, not merely a settings file. Plugins and
/// adjacent tools write their own `~/.claude-*` directories and often drop a
/// `settings.json` in them; treating that as an account produced profiles that
/// pointed at a plugin's database. A session store — conversation history, the
/// per-project directory, or stored credentials — only exists where Claude Code
/// has actually run.
fn looks_like_claude_config(path: &Path) -> bool {
    const SESSION_MARKERS: [&str; 3] = ["history.jsonl", "projects", ".credentials.json"];
    SESSION_MARKERS.iter().any(|m| path.join(m).exists())
}

/// Map a program name to the adapter that drives it.
fn runtime_for_program(program: &str) -> Option<String> {
    match program {
        "claude" => Some("claude-code".to_string()),
        "codex" => Some("codex".to_string()),
        "gemini" => Some("gemini".to_string()),
        "aider" => Some("aider".to_string()),
        "opencode" => Some("opencode".to_string()),
        _ => None,
    }
}

/// `claude-work` becomes `Claude · Work`.
fn pretty_name(id: &str) -> String {
    let mut parts = id.splitn(2, '-');
    let base = parts.next().unwrap_or(id);
    let base = match base {
        "claude" => "Claude".to_string(),
        other => capitalise(other),
    };
    match parts.next() {
        Some(rest) if !rest.is_empty() => format!("{base} · {}", capitalise(rest)),
        _ => base,
    }
}

fn capitalise(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

/// Expand the home-directory shorthands a shell would have expanded itself.
///
/// `~`, `~/…`, `$HOME/…` and `${HOME}/…`. All four reach a profile by the same route:
/// [`import_candidates`] reads the aliases people already have, and
/// `alias claude-personal='CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude'` is as
/// ordinary a spelling as the tilde. A shell expands both before it ever calls
/// `execve`; Tervin deliberately does not go through a shell, so it expands them here
/// or hands the child a literal `$HOME` — which is a *relative* path. Claude Code then
/// finds an empty config directory and asks the user to sign in to the account they
/// picked the profile for precisely because they were already signed into it.
///
/// **`HOME` and nothing else.** Expanding `$VAR` generally would read Tervin's own
/// environment, which is the thing [`AgentProfile::resolved_env`] scrubs:
/// `CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR` would run the ambient account under a profile
/// that names a different one. `HOME` is the one variable here whose value is not an
/// identity, and Tervin already knows it by another route.
fn expand_home(value: &str) -> String {
    let rest = value
        .strip_prefix("~/")
        .or_else(|| value.strip_prefix("$HOME/"))
        .or_else(|| value.strip_prefix("${HOME}/"));
    if let Some(rest) = rest {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest).display().to_string();
        }
    }
    if matches!(value, "~" | "$HOME" | "${HOME}") {
        if let Some(home) = dirs::home_dir() {
            return home.display().to_string();
        }
    }
    value.to_string()
}

fn abbreviate(path: &str) -> String {
    match dirs::home_dir() {
        Some(home) => {
            let home = home.display().to_string();
            match path.strip_prefix(&home) {
                Some(rest) => format!("~{rest}"),
                None => path.to_string(),
            }
        }
        None => path.to_string(),
    }
}

/// Minimal POSIX-ish tokeniser, sufficient for alias bodies.
fn shell_words_split(input: &str) -> Option<Vec<String>> {
    shell_words::split(input).ok().filter(|v| !v.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_that_answers_is_read_in_full() {
        let out = run_briefly(
            std::process::Command::new("sh").args(["-c", "echo alias-one; echo alias-two"]),
            std::time::Duration::from_secs(10),
        )
        .expect("a prompt command should produce output");
        let text = String::from_utf8_lossy(&out);
        assert!(
            text.contains("alias-one") && text.contains("alias-two"),
            "{text}"
        );
    }

    #[test]
    fn a_command_that_hangs_is_abandoned_rather_than_waited_on() {
        // The bug this exists to prevent: `$SHELL -ic alias` sources rc files, and an
        // rc file that blocks used to block the whole agents view behind it.
        let started = std::time::Instant::now();
        let out = run_briefly(
            std::process::Command::new("sh").args(["-c", "sleep 30"]),
            std::time::Duration::from_millis(300),
        );
        assert!(out.is_none(), "a hung command has no answer to give");
        assert!(
            started.elapsed() < std::time::Duration::from_secs(5),
            "gave up after {:?}, which is not giving up",
            started.elapsed()
        );
    }

    #[test]
    fn a_command_that_does_not_exist_is_not_an_answer() {
        assert!(run_briefly(
            &mut std::process::Command::new("tervin-no-such-binary-anywhere"),
            std::time::Duration::from_secs(5),
        )
        .is_none());
    }

    #[test]
    fn parses_a_config_dir_alias() {
        // The exact shape people actually use for multiple accounts.
        let (name, profile) =
            parse_alias_line("claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'").unwrap();
        assert_eq!(name, "claude-work");
        assert_eq!(profile.runtime_id, "claude-code");
        assert_eq!(profile.binary, "claude");
        assert_eq!(
            profile.env.get("CLAUDE_CONFIG_DIR").map(String::as_str),
            Some("~/.claude-work")
        );
        assert_eq!(profile.name, "Claude · Work");
        assert_eq!(profile.badge.as_deref(), Some("work"));
    }

    #[test]
    fn parses_an_alias_with_the_alias_keyword_and_double_quotes() {
        let (_, profile) = parse_alias_line(
            "alias claude-personal=\"CLAUDE_CONFIG_DIR=~/.claude-personal claude\"",
        )
        .unwrap();
        assert_eq!(profile.id, "claude-personal");
        assert!(!profile.sensitive);
    }

    #[test]
    fn ignores_aliases_that_are_not_agents() {
        assert!(parse_alias_line("ll='ls -la'").is_none());
        assert!(parse_alias_line("g='git'").is_none());
        assert!(parse_alias_line("claude-mem='/path/to/bun script.cjs'").is_none());
    }

    #[test]
    fn ignores_an_alias_that_adds_nothing() {
        // `alias c='claude'` is not a distinct profile.
        assert!(parse_alias_line("c='claude'").is_none());
    }

    #[test]
    fn a_work_profile_is_marked_sensitive() {
        let (_, profile) =
            parse_alias_line("claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'").unwrap();
        assert!(
            profile.sensitive,
            "a work account should be visibly distinct before a Thread starts"
        );
    }

    /// A directory of this run's own, so a test never writes over a real config, removed
    /// when the test ends however it ends (#400).
    fn scratch_dir() -> tempfile::TempDir {
        tempfile::Builder::new()
            .prefix("tervin-profile-")
            .tempdir()
            .expect("could not create a scratch directory")
    }

    #[test]
    fn a_binary_is_read_trimmed_and_a_blank_one_on_a_built_in_acp_id_is_that_built_ins_program() {
        // Code review round 5, P1: the Task preview located the raw " " on PATH while the
        // Thread read it as absent, so one profile started two different programs.
        let scratch = scratch_dir();
        let path = scratch.path().join("agents.toml");
        std::fs::write(
            &path,
            r#"
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = " "

[[profile]]
id = "gemini-pinned"
name = "Gemini pinned"
runtime_id = "gemini-acp"
binary = "BIN/gemini "

[[profile]]
id = "lm-studio"
name = "LM Studio"
runtime_id = "lm-studio"
binary = ""
endpoint = "http://127.0.0.1:1234/v1"

[[profile]]
id = "codex-blank"
name = "Codex"
runtime_id = "codex"
binary = ""
"#,
        )
        .unwrap();
        let config = ProfileConfig::read(&path).expect("the file should parse");
        let binary = |id: &str| config.get(id).map(|p| p.binary.clone());

        assert_eq!(
            binary("gemini-acp").as_deref(),
            Some("gemini"),
            "a blank binary on a built-in ACP id is not read as that built-in's own program"
        );
        assert_eq!(
            binary("gemini-pinned").as_deref(),
            Some("BIN/gemini"),
            "a binary is not read trimmed"
        );
        assert_eq!(
            binary("lm-studio").as_deref(),
            Some(""),
            "an endpoint runs no program, and was given one"
        );
        assert_eq!(
            binary("codex-blank").as_deref(),
            Some("codex"),
            "a blank binary on a structured adapter is not read as that adapter's own program (#221)"
        );

        // Settings is the other way in, and reads it the same.
        let mut blank = config.get("gemini-acp").unwrap().clone();
        blank.binary = " ".into();
        let saved = config.replacing_profiles(vec![blank], None);
        assert_eq!(
            saved.profiles[0].binary, "gemini",
            "a blank binary saved from Settings is not read the way the file's is"
        );
    }

    /// The first run saves what it finds, and any program can be named `muse` (#98). Says
    /// nothing on a machine without one, where neither list has it.
    #[test]
    fn a_muse_on_path_is_offered_and_never_added_by_itself() {
        let is_muse = |p: &AgentProfile| p.runtime_id == crate::muse::RUNTIME_ID;
        assert!(!ProfileConfig::bootstrap().profiles.iter().any(is_muse));
        let offered = import_candidates().iter().any(|c| is_muse(&c.profile));
        assert_eq!(offered, crate::path::which(crate::muse::BINARY).is_some());
    }

    #[test]
    fn a_save_never_replaces_a_file_that_cannot_be_read() {
        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = dir.join("agents.toml");
        let loaded = ProfileConfig::bootstrap();
        loaded
            .save_to(&path)
            .expect("the first save makes the file");
        loaded.save_to(&path).expect("a readable file is replaced");

        let edit = "default_profile = \"mine\"\n[[profile]\nid = \"mine\"\n";
        std::fs::write(&path, edit).unwrap();
        let refused = loaded.save_to(&path).unwrap_err().to_string();
        assert!(refused.contains("Nothing was saved"), "{refused}");
        assert!(refused.contains("could not be parsed"), "{refused}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), edit);
    }

    #[test]
    fn an_adopted_alias_never_writes_its_api_key_to_disk() {
        // The whole slice in one line of shell. `agents.toml` is a plain file in the
        // user's config directory, and a copied key would sit in it indefinitely.
        let (_, profile) = parse_alias_line(
            "alias claude-work='ANTHROPIC_API_KEY=sk-do-not-store CLAUDE_CONFIG_DIR=~/.claude-work claude'",
        )
        .expect("an alias that launches claude with overrides is a profile");

        let config = ProfileConfig {
            default_profile: Some("claude-work".to_string()),
            profiles: vec![profile],
            endpoints: Vec::new(),
            routing: Routing::default(),
        };
        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = config
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");
        let text = std::fs::read_to_string(&path).expect("the file should be readable");

        assert!(
            text.contains("CLAUDE_CONFIG_DIR") && text.contains(".claude-work"),
            "the setting that distinguishes the account must survive:\n{text}"
        );
        assert!(
            text.contains("ANTHROPIC_API_KEY"),
            "the name is kept, so the profile can say where the value comes from:\n{text}"
        );
        assert!(
            !text.contains("sk-do-not-store"),
            "the value must not reach disk:\n{text}"
        );
    }

    #[test]
    fn an_alias_whose_only_override_is_a_key_is_still_a_profile() {
        // Dropping the value must not drop the profile: this alias is how a second
        // account is spelled when the key is the only thing that differs.
        let (_, profile) = parse_alias_line("claude-alt='ANTHROPIC_API_KEY=sk-alt claude'")
            .expect("an alias that only sets a key is still a distinct profile");
        assert!(profile.env.is_empty(), "no value should have been kept");
        assert_eq!(profile.secrets_from_env, vec!["ANTHROPIC_API_KEY"]);
    }

    #[test]
    fn an_offered_alias_says_which_value_it_did_not_copy() {
        // An offer that stayed quiet would look complete and then fail to authenticate.
        let candidate = candidate_from_alias_line(
            "claude-work='ANTHROPIC_API_KEY=sk-do-not-store CLAUDE_CONFIG_DIR=~/.claude-work claude'",
        )
        .expect("the alias should be offered");
        assert!(
            candidate.source.contains("ANTHROPIC_API_KEY")
                && candidate.source.contains("your environment"),
            "the source line must say where the value will come from: {}",
            candidate.source
        );
        assert!(
            !candidate.source.contains("sk-do-not-store"),
            "and must not print the value it declined to keep: {}",
            candidate.source
        );

        let plain =
            candidate_from_alias_line("claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'")
                .expect("the alias should be offered");
        assert_eq!(
            plain.source, "shell alias `claude-work`",
            "an alias with nothing to withhold says nothing extra"
        );
    }

    #[test]
    fn every_account_selecting_credential_is_a_secret() {
        // CLAUDE_CONFIG_DIR is a path and belongs in `env` — it is the whole reason
        // profiles exist. Every other account-selecting variable authenticates, so a
        // new one added to that list must be caught by the name markers.
        for var in ACCOUNT_SELECTING_VARS {
            let expected = var != "CLAUDE_CONFIG_DIR";
            assert_eq!(
                is_secret_name(var),
                expected,
                "{var} is classified wrongly; add a marker to SECRET_NAME_MARKERS"
            );
        }
        assert!(!is_secret_name("CLAUDE_CONFIG_DIR"));
        assert!(is_secret_name("OPENAI_API_KEY"));
        assert!(is_secret_name("GITHUB_TOKEN"));
        assert!(is_secret_name("AWS_SECRET_ACCESS_KEY"));
        assert!(is_secret_name("DB_PASSWORD"));
    }

    #[test]
    fn a_secret_named_in_a_profile_is_read_from_the_environment_not_from_disk() {
        // Set for real rather than injected: the value has to come from the process
        // environment Tervin was launched with, which is the thing under test.
        std::env::set_var("ANTHROPIC_API_KEY", "sk-live-from-the-environment");

        let mut profile = AgentProfile::default_claude();
        profile.secrets_from_env = vec!["ANTHROPIC_API_KEY".to_string()];
        let env = profile.resolved_env();

        let entries: Vec<&(String, String)> = env
            .iter()
            .filter(|(k, _)| k == "ANTHROPIC_API_KEY")
            .collect();
        assert_eq!(
            entries.len(),
            1,
            "exactly one entry, so application order cannot decide the outcome: {env:?}"
        );
        assert_eq!(
            entries[0].1, "sk-live-from-the-environment",
            "the live value must be passed through"
        );
        // The trap this ordering exists to avoid: an empty value is a removal, so a
        // scrub entry here would unset the key the user exported.
        assert!(
            !env.iter()
                .any(|(k, v)| k == "ANTHROPIC_API_KEY" && v.is_empty()),
            "no removal may be emitted for a passed-through secret: {env:?}"
        );
        // And the scrub still runs for everything else.
        assert_eq!(
            env.iter()
                .find(|(k, _)| k == "CLAUDE_CONFIG_DIR")
                .map(|(_, v)| v.as_str()),
            Some(""),
            "naming one secret must not stop the rest being cleared"
        );
        assert!(
            profile.missing_secrets().is_empty(),
            "a secret that is set is not missing"
        );
    }

    #[test]
    fn a_profile_whose_secret_is_absent_says_so_before_launching() {
        // An agent launched without its key fails on authentication, in its own
        // wording, naming neither the profile nor the variable. This is the only
        // point where both are still known.
        let mut profile = AgentProfile::default_claude();
        profile.secrets_from_env = vec!["TERVIN_TEST_ABSENT_API_KEY".to_string()];
        assert!(std::env::var("TERVIN_TEST_ABSENT_API_KEY").is_err());

        assert_eq!(
            profile.missing_secrets(),
            vec!["TERVIN_TEST_ABSENT_API_KEY".to_string()]
        );
        let env = profile.resolved_env();
        assert!(
            !env.iter().any(|(k, _)| k == "TERVIN_TEST_ABSENT_API_KEY"),
            "an absent secret must not be launched as an empty value: {env:?}"
        );
    }

    #[test]
    fn a_value_set_in_the_profile_beats_the_environment_for_the_same_name() {
        // A hand-edited `agents.toml` is the user's own file: if they put a value in
        // `env` themselves, that is the value, and nothing here overwrites it.
        std::env::set_var("TERVIN_TEST_PROFILE_WINS_KEY", "from-the-environment");
        let mut profile = AgentProfile::default_claude();
        profile.env.insert(
            "TERVIN_TEST_PROFILE_WINS_KEY".to_string(),
            "from-the-profile".to_string(),
        );
        profile.secrets_from_env = vec!["TERVIN_TEST_PROFILE_WINS_KEY".to_string()];

        let env = profile.resolved_env();
        let entries: Vec<&(String, String)> = env
            .iter()
            .filter(|(k, _)| k == "TERVIN_TEST_PROFILE_WINS_KEY")
            .collect();
        assert_eq!(entries.len(), 1, "{env:?}");
        assert_eq!(entries[0].1, "from-the-profile");
        assert!(profile.missing_secrets().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn the_profile_file_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;

        // Both files as the app writes them on first run: `state.rs` calls exactly
        // these two functions. The mode is the point — an `agents.toml` left at the
        // umask is readable by every other account on a shared machine.
        let scratch = scratch_dir();
        let dir = scratch.path();
        let config = ProfileConfig {
            default_profile: None,
            profiles: vec![AgentProfile::default_claude()],
            endpoints: Vec::new(),
            routing: Routing::default(),
        };
        let profiles = config
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");
        let mcp = dir.join("mcp.json");
        crate::McpConfig::write_example(&mcp).expect("writing the starter file failed");

        for path in [&profiles, &mcp] {
            let mode = std::fs::metadata(path)
                .expect("the file should exist")
                .permissions()
                .mode();
            assert_eq!(
                mode & 0o077,
                0,
                "{} is readable beyond its owner: {:o}",
                path.display(),
                mode
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_value_hand_written_into_a_profiles_env_is_kept_and_the_file_stays_owner_only() {
        use std::os::unix::fs::PermissionsExt;

        // The one exception to no-secret-at-rest, decided rather than asserted around.
        // `agents_save_profiles` rewrites this whole file from the profile set Settings
        // hands back, and Settings hands back the set it was shown — so a key the user
        // typed into `[profile.env]` themselves passes through here on the next save of
        // anything at all, including the default-profile radio. Filtering it would
        // delete configuration nobody asked Tervin to touch, and would do it silently.
        let mut profile = AgentProfile::default_claude();
        profile.env.insert(
            "ANTHROPIC_API_KEY".to_string(),
            "sk-the-users-own".to_string(),
        );

        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = ProfileConfig::default()
            .replacing_profiles(vec![profile], Some("claude".to_string()))
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");
        let text = std::fs::read_to_string(&path).expect("the file should be readable");

        assert!(
            text.contains("sk-the-users-own"),
            "a value the user wrote into `env` must survive a save that was not about it:\n{text}"
        );
        // Read from the file rather than from the header constant, because the point is
        // that the user is told at the place they would find the value: a rule with an
        // exception nobody is told about is not one they can act on.
        assert!(
            text.contains("exactly as you left it"),
            "the file must say that `env` values are written back verbatim:\n{text}"
        );

        // The mode is the whole of the mitigation, so it is asserted here as well as in
        // `the_profile_file_is_owner_only` — that test is about the file, this one is
        // about the value in it, and the argument for keeping the value needs both.
        let mode = std::fs::metadata(&path)
            .expect("the file should exist")
            .permissions()
            .mode();
        assert_eq!(
            mode & 0o077,
            0,
            "a file that keeps a hand-written credential must not be readable beyond \
             its owner: {mode:o}"
        );
    }

    #[test]
    fn resolved_env_scrubs_an_ambient_config_dir() {
        // The bug this prevents: Tervin launched from a shell where
        // CLAUDE_CONFIG_DIR is already set, running the wrong account under a
        // profile labelled otherwise.
        let profile = AgentProfile::default_claude();
        let env = profile.resolved_env();
        let cleared = env
            .iter()
            .find(|(k, _)| k == "CLAUDE_CONFIG_DIR")
            .expect("CLAUDE_CONFIG_DIR must be addressed explicitly");
        assert_eq!(cleared.1, "", "an unset profile must clear, not inherit");
    }

    #[test]
    fn a_profile_env_value_wins_and_is_tilde_expanded() {
        let mut profile = AgentProfile::default_claude();
        profile.env.insert(
            "CLAUDE_CONFIG_DIR".to_string(),
            "~/.claude-personal".to_string(),
        );
        let env = profile.resolved_env();
        let value = env
            .iter()
            .find(|(k, _)| k == "CLAUDE_CONFIG_DIR")
            .map(|(_, v)| v.clone())
            .unwrap();
        assert!(value.ends_with("/.claude-personal"));
        assert!(!value.starts_with('~'), "tilde must be expanded: {value}");
        // Exactly one entry for the key, so application order cannot matter.
        assert_eq!(
            env.iter().filter(|(k, _)| k == "CLAUDE_CONFIG_DIR").count(),
            1
        );
    }

    #[test]
    fn a_dollar_home_config_dir_reaches_the_child_as_a_real_path() {
        // The defect: `$HOME/.claude-personal` was carried through verbatim, so the
        // child was handed a *relative* path with a directory literally named `$HOME`.
        // Claude Code found nothing in it and asked for a login — under a profile
        // pointing at an account that was already signed in.
        for spelling in ["$HOME/.claude-personal", "${HOME}/.claude-personal"] {
            let mut profile = AgentProfile::default_claude();
            profile
                .env
                .insert("CLAUDE_CONFIG_DIR".to_string(), spelling.to_string());
            let value = profile
                .resolved_env()
                .into_iter()
                .find(|(k, _)| k == "CLAUDE_CONFIG_DIR")
                .map(|(_, v)| v)
                .unwrap();
            assert!(
                std::path::Path::new(&value).is_absolute(),
                "{spelling} must reach the child as an absolute path, got {value}"
            );
            assert!(value.ends_with("/.claude-personal"), "{value}");
            assert!(!value.contains("$HOME"), "{value}");
        }
    }

    #[test]
    fn the_alias_spelling_people_have_survives_import_and_launch() {
        // `import_candidates` reads this line off a real shell, and quoting the value
        // is the form the shell's own advice produces. Parsing it is only half the
        // job: what the profile stores has to still name the right directory once
        // something spawns a process with it.
        let (_, profile) = parse_alias_line(
            "alias claude-personal='CLAUDE_CONFIG_DIR=\"$HOME/.claude-personal\" claude'",
        )
        .unwrap();
        assert_eq!(
            profile.env.get("CLAUDE_CONFIG_DIR").map(String::as_str),
            Some("$HOME/.claude-personal"),
            "stored as written, so Settings shows what the user typed"
        );
        let home = dirs::home_dir().expect("a home directory");
        let value = profile
            .resolved_env()
            .into_iter()
            .find(|(k, _)| k == "CLAUDE_CONFIG_DIR")
            .map(|(_, v)| v)
            .unwrap();
        assert_eq!(value, home.join(".claude-personal").display().to_string());
        // And the picker names the same directory the launch will use, rather than
        // echoing a `$HOME` the user cannot check against their filesystem.
        assert_eq!(profile.describe(), "config: ~/.claude-personal");
    }

    #[test]
    fn parent_session_variables_are_always_cleared() {
        // Without this a spawned agent believes it is a continuation of the
        // Claude Code session that launched Tervin.
        let env = AgentProfile::default_claude().resolved_env();
        for var in INHERITED_SESSION_VARS {
            let entry = env.iter().find(|(k, _)| k == var);
            assert_eq!(
                entry.map(|(_, v)| v.as_str()),
                Some(""),
                "{var} must be cleared for a child agent"
            );
        }
    }

    #[test]
    fn profiles_describe_what_makes_them_different() {
        let mut profile = AgentProfile::default_claude();
        assert_eq!(profile.describe(), "default configuration");
        profile.env.insert(
            "CLAUDE_CONFIG_DIR".to_string(),
            "~/.claude-work".to_string(),
        );
        assert!(profile.describe().starts_with("config: "));

        let mut keyed = AgentProfile::default_claude();
        keyed.secrets_from_env = vec!["ANTHROPIC_API_KEY".to_string()];
        assert_eq!(
            keyed.describe(),
            "ANTHROPIC_API_KEY from your environment",
            "a profile distinguished only by a secret still has to say what it is"
        );
    }

    #[test]
    fn config_round_trips_through_toml() {
        let mut config = ProfileConfig {
            default_profile: Some("claude-work".to_string()),
            profiles: vec![AgentProfile::default_claude()],
            endpoints: Vec::new(),
            routing: Routing::default(),
        };
        let mut work = AgentProfile::default_claude();
        work.id = "claude-work".to_string();
        work.name = "Claude · Work".to_string();
        work.env.insert(
            "CLAUDE_CONFIG_DIR".to_string(),
            "~/.claude-work".to_string(),
        );
        config.profiles.push(work);

        let text = toml::to_string_pretty(&config).unwrap();
        let parsed: ProfileConfig = toml::from_str(&text).unwrap();
        assert_eq!(parsed.profiles.len(), 2);
        assert_eq!(parsed.default_or_first().unwrap().id, "claude-work");
    }

    /// A profile set carrying one endpoint, for the tests that go through the file.
    fn config_with_endpoint(endpoint: SavedEndpoint) -> ProfileConfig {
        ProfileConfig {
            default_profile: None,
            profiles: vec![AgentProfile::default_claude()],
            endpoints: vec![endpoint],
            routing: Routing::default(),
        }
    }

    /// A real one-shot HTTP server answering `/v1/models`, and its port.
    ///
    /// Hand-written over a real socket rather than a stubbed client, because both
    /// tests below make a claim about what the server received — and a stub would be
    /// asserting against the code under test. Joining the handle yields the request
    /// exactly as it arrived.
    fn a_server_that_answers_once() -> (u16, std::thread::JoinHandle<String>) {
        use std::io::{Read, Write};

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a loopback port");
        let port = listener.local_addr().expect("a bound address").port();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("one connection");
            // Read to the blank line rather than to EOF: the probe sends a GET and
            // then waits for a response, so waiting for it to close would deadlock.
            let mut request = Vec::new();
            let mut byte = [0u8; 1];
            while !request.ends_with(b"\r\n\r\n") {
                match stream.read(&mut byte) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => request.push(byte[0]),
                }
            }
            let body = r#"{"data":[{"id":"a-model"}]}"#;
            let _ = stream.write_all(
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
                    body.len()
                )
                .as_bytes(),
            );
            String::from_utf8_lossy(&request).into_owned()
        });
        (port, handle)
    }

    #[tokio::test]
    async fn an_endpoint_saved_to_disk_is_registered_when_the_registry_is_rebuilt() {
        // The defect in one test. An endpoint added by hand went into a `Vec` in
        // memory, and the next launch built a registry that had never heard of it —
        // so this goes the long way round, through the file, rather than asserting on
        // the value it just constructed.
        let (port, served) = a_server_that_answers_once();
        let base_url = format!("http://127.0.0.1:{port}/v1");
        let config = config_with_endpoint(SavedEndpoint {
            id: "my-endpoint".to_string(),
            name: "My endpoint".to_string(),
            base_url: base_url.clone(),
            api_key_env: None,
        });
        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = config
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");

        let reloaded = ProfileConfig::read(&path).expect("the written file should parse");
        let mut registry = crate::registry::RuntimeRegistry::new(None);
        registry.apply_saved_endpoints(&reloaded.endpoints);

        let found = registry
            .get("my-endpoint")
            .expect("an endpoint saved to disk must be in a registry built after a restart")
            .discover()
            .await;
        let request = served.join().expect("the server thread should not panic");

        // The request reaching this server is the round trip; the row names the endpoint
        // by its origin, because a key can sit in a configured path (spec 007, C4).
        assert_eq!(
            found.path.as_deref(),
            Some(format!("http://127.0.0.1:{port}").as_str()),
            "the address must survive the round trip intact, or the endpoint is listed \
             and points somewhere else"
        );
        assert!(
            !request.to_ascii_lowercase().contains("authorization"),
            "an endpoint that names no variable must send no credential:\n{request}"
        );
    }

    #[tokio::test]
    async fn an_added_endpoint_is_selectable_as_a_profile() {
        // Persisting an endpoint is not the same as being able to use it. The composer
        // lists profiles and nothing else, and `thread_start` resolves its adapter from
        // `profile.runtime_id` — so an endpoint saved without a profile is registered,
        // discovered, listed in Settings, and cannot start a Thread. This takes the
        // route a restart takes: through the file, into a registry built from nothing,
        // and on into a live session started from the profile alone.
        let (port, served) = a_server_that_answers_once();
        let base_url = format!("http://127.0.0.1:{port}/v1");
        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = ProfileConfig {
            default_profile: None,
            profiles: vec![AgentProfile::default_claude()],
            endpoints: Vec::new(),
            routing: Routing::default(),
        }
        .adding_endpoint(SavedEndpoint {
            id: "my-endpoint-model".to_string(),
            name: "My endpoint".to_string(),
            base_url: base_url.clone(),
            api_key_env: None,
        })
        .save_to(&dir.join("agents.toml"))
        .expect("saving the profile set failed");

        let reloaded = ProfileConfig::read(&path).expect("the written file should parse");
        assert_eq!(
            reloaded.profiles.len(),
            2,
            "the endpoint's profile is written beside the agents already configured, \
             not instead of them"
        );
        let profile = reloaded
            .get("my-endpoint-model")
            .expect("an added endpoint must leave a profile behind, or nothing can pick it")
            .clone();
        assert_eq!(
            profile.describe(),
            format!("endpoint: {base_url}"),
            "the picker's line for an endpoint has to say where it points: there is no \
             binary for it to be described by, and `binary: ` describes it by what it \
             does not have"
        );

        let mut registry = crate::registry::RuntimeRegistry::new(None);
        registry.apply_saved_endpoints(&reloaded.endpoints);
        let runtime = registry.get(&profile.runtime_id).expect(
            "the profile's runtime_id must resolve in a registry built after a restart, \
             or `thread_start` refuses it with `no_adapter`",
        );

        // Spelled the way `thread_start` spells it: an empty binary is no binary, and
        // not an empty argv[0] handed to a spawn.
        let mut config =
            crate::LaunchConfig::new(tervin_core::ThreadId::new(), dir.display().to_string());
        config.binary = Some(profile.binary.clone()).filter(|b| !b.trim().is_empty());
        assert!(
            config.binary.is_none(),
            "an endpoint profile launches no process, so it must hand a spawn nothing"
        );

        let launched = runtime
            .launch(config)
            .await
            .expect("a Thread must start against the endpoint the profile names");
        let request = served.join().expect("the server thread should not panic");

        assert!(
            request.starts_with("GET /v1/models "),
            "the session must have been started against the saved address, and this is \
             the only evidence of that which comes from outside the code under test:\n{request}"
        );
        assert_eq!(
            launched.session.capabilities().tier,
            tervin_core::Tier::Conversational,
            "a profile must not promote an endpoint into an agent: what the picker \
             draws beside it is the tier, and this one cannot act"
        );
    }

    #[test]
    fn an_endpoints_key_is_named_in_the_file_and_never_written_into_it() {
        // A sentinel rather than a plausible-looking key, so a hit anywhere in the
        // file can only have come from this variable.
        const VAR: &str = "TERVIN_TEST_ENDPOINT_KEY";
        const SENTINEL: &str = "value-that-must-not-be-written-to-disk";
        std::env::set_var(VAR, SENTINEL);

        let config = config_with_endpoint(SavedEndpoint {
            id: "keyed".to_string(),
            name: "A remote endpoint".to_string(),
            base_url: "https://models.example.invalid/v1".to_string(),
            api_key_env: Some(VAR.to_string()),
        });
        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = config
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");

        let written = std::fs::read(&path).expect("the file should be readable");
        let text = String::from_utf8_lossy(&written);
        assert!(
            !text.contains(SENTINEL),
            "a key's value must never reach agents.toml:\n{text}"
        );
        assert!(
            text.contains(VAR),
            "the variable's name is the whole of what gets stored, and without it the \
             endpoint cannot authenticate at all:\n{text}"
        );
        assert!(
            text.contains("[[endpoint]]"),
            "the header this file carries tells the reader to look for `[[endpoint]]`, \
             so that is what has to be written:\n{text}"
        );
    }

    #[test]
    fn saving_profiles_from_settings_leaves_a_saved_endpoint_where_it_was() {
        // Settings sends back profiles and a default, and nothing else — so a save
        // that rebuilt the config from those two fields wrote a file with no
        // `[[endpoint]]` in it and took the user's endpoints with it. The route here
        // is the real one: replace the profiles, write the file, read it back.
        let config = config_with_endpoint(SavedEndpoint {
            id: "lm-studio-model".to_string(),
            name: "LM Studio".to_string(),
            base_url: "http://127.0.0.1:1234/v1".to_string(),
            api_key_env: Some("LM_STUDIO_KEY".to_string()),
        });

        let mut edited = AgentProfile::default_claude();
        edited.id = "claude-work".to_string();
        edited.name = "Claude · Work".to_string();
        let saved = config.replacing_profiles(vec![edited], Some("claude-work".to_string()));

        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = saved
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");
        let reloaded = ProfileConfig::read(&path).expect("the written file should parse");

        assert_eq!(
            reloaded.endpoints.len(),
            1,
            "editing a profile must not remove an endpoint the panel never showed"
        );
        assert_eq!(
            reloaded.endpoints[0].base_url, "http://127.0.0.1:1234/v1",
            "the endpoint has to come back pointing where it did"
        );
        assert_eq!(
            reloaded.endpoints[0].api_key_env.as_deref(),
            Some("LM_STUDIO_KEY"),
            "the variable name is the endpoint's only route to a key; losing it \
             breaks authentication as thoroughly as losing the address"
        );
        assert!(
            reloaded.profiles.iter().any(|p| p.id == "claude-work"),
            "the profile the panel sent is the one that got written: {:?}",
            reloaded.profiles.iter().map(|p| &p.id).collect::<Vec<_>>()
        );
        assert_eq!(reloaded.default_profile.as_deref(), Some("claude-work"));
        assert!(
            !reloaded.profiles.iter().any(|p| p.id == "claude"),
            "the profile the panel replaced is gone, or nothing was replaced"
        );

        // And the endpoint came back *selectable*, which is the half the assertion here
        // used to forbid. The panel's list carries no profile for it in this fixture,
        // and a `[[endpoint]]` block somebody typed by hand carries none either, so
        // `read` supplies one — see `give_every_endpoint_a_profile`. Requiring the
        // profile list to be exactly what the panel sent would be requiring the file to
        // be readable back as an endpoint with an address, a row under Discovered
        // runtimes, and no way to start a Thread on it.
        assert!(
            reloaded
                .profiles
                .iter()
                .any(|p| p.runtime_id == "lm-studio-model"),
            "the endpoint survived the save and nothing can reach it: {:?}",
            reloaded
                .profiles
                .iter()
                .map(|p| (&p.id, &p.runtime_id))
                .collect::<Vec<_>>()
        );
    }

    #[tokio::test]
    async fn a_saved_endpoints_key_is_read_from_the_environment_at_use_time() {
        // The other half of the test above: the file holds a name, and the name still
        // has to produce a request the server accepts. Nothing but the variable is
        // written down, so if this passes the key was read from the environment.
        const VAR: &str = "TERVIN_TEST_WIRE_KEY";
        const SENTINEL: &str = "wire-sentinel-key";
        std::env::set_var(VAR, SENTINEL);

        let (port, served) = a_server_that_answers_once();
        let config = config_with_endpoint(SavedEndpoint {
            id: "wired".to_string(),
            name: "A keyed endpoint".to_string(),
            base_url: format!("http://127.0.0.1:{port}/v1"),
            api_key_env: Some(VAR.to_string()),
        });
        let scratch = scratch_dir();
        let dir = scratch.path();
        let path = config
            .save_to(&dir.join("agents.toml"))
            .expect("saving the profile set failed");
        let reloaded = ProfileConfig::read(&path).expect("the written file should parse");
        let mut registry = crate::registry::RuntimeRegistry::new(None);
        registry.apply_saved_endpoints(&reloaded.endpoints);

        let found = registry
            .get("wired")
            .expect("the saved endpoint must be registered")
            .discover()
            .await;
        let request = served.join().expect("the server thread should not panic");

        assert!(
            request.contains(&format!("Bearer {SENTINEL}")),
            "the key named in the file must be resolved from the environment and sent:\n{request}"
        );
        assert!(
            found.available,
            "a server that answered must be reported as available: {:?}",
            found.notes
        );
    }

    #[test]
    fn a_malformed_config_is_reported_not_silently_replaced() {
        let bad: Result<ProfileConfig, _> = toml::from_str("this is not toml {{{");
        assert!(bad.is_err());
    }

    #[test]
    fn a_plugin_data_directory_is_not_mistaken_for_an_account() {
        // Regression: `~/.claude-mem` is a plugin's data directory. It carries a
        // settings.json, which is why a settings-file test produced a profile
        // pointing at a plugin database instead of a Claude account.
        let base = std::env::temp_dir().join(format!("tervin-cfg-{}", uuid::Uuid::new_v4()));
        let plugin = base.join(".claude-plugin");
        let account = base.join(".claude-work");
        std::fs::create_dir_all(&plugin).unwrap();
        std::fs::create_dir_all(&account).unwrap();

        std::fs::write(plugin.join("settings.json"), "{}").unwrap();
        std::fs::write(plugin.join("plugin.db"), "").unwrap();

        std::fs::write(account.join("settings.json"), "{}").unwrap();
        std::fs::write(account.join("history.jsonl"), "").unwrap();

        assert!(
            !looks_like_claude_config(&plugin),
            "a settings.json alone must not make a directory an account"
        );
        assert!(
            looks_like_claude_config(&account),
            "a session store identifies a real account"
        );

        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn a_projects_directory_alone_identifies_an_account() {
        let base = std::env::temp_dir().join(format!("tervin-cfg-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(base.join("projects")).unwrap();
        assert!(looks_like_claude_config(&base));
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn pretty_names_read_well() {
        assert_eq!(pretty_name("claude"), "Claude");
        assert_eq!(pretty_name("claude-work"), "Claude · Work");
        assert_eq!(pretty_name("claude-personal"), "Claude · Personal");
    }

    /// Everything that can start a Thread, and how the profile's environment reaches
    /// what it starts.
    ///
    /// This is the enforced half of the list on [`AgentProfile::resolved_env`]. The
    /// failure it guards is a new adapter that assembles a child environment itself:
    /// the scrub keeps running, the profile keeps looking right, and an ambient
    /// account variable decides which account runs anyway. A runtime that is not in
    /// this table fails the test, and a `Spawns` entry fails until its file actually
    /// calls `apply_env`.
    const LAUNCH_PATHS: &[(&str, &str, Reaches)] = &[
        (
            "ClaudeCodeRuntime",
            "claude/mod.rs",
            Reaches::Spawns("one `claude` process per Thread"),
        ),
        (
            "CodexRuntime",
            "codex/runtime.rs",
            Reaches::Spawns("one `codex exec` process per turn, so it is applied per turn"),
        ),
        (
            "AcpRuntime",
            "acp/mod.rs",
            Reaches::Spawns("one agent process per session, spoken to over its pipes"),
        ),
        (
            "MuseRuntime",
            "muse/mod.rs",
            Reaches::Spawns(
                "one `muse serve` per Thread; the person's model read starts another, which no \
                 profile reaches because it belongs to no Thread",
            ),
        ),
        (
            "LocalModelRuntime",
            "local/mod.rs",
            Reaches::StartsNothing("an HTTP client; there is no child to give an environment to"),
        ),
    ];

    /// How a runtime relates to a child environment. The string is the reason, not a
    /// label: a table entry that cannot say why is an entry nobody checked.
    enum Reaches {
        Spawns(&'static str),
        StartsNothing(&'static str),
    }

    /// Everything a file compiles outside `cfg(test)`, best-effort.
    ///
    /// The split is the file's first `#[cfg(test)]`, which holds because every file in
    /// this crate keeps its unit tests in one module at the end. Proved on a fixture
    /// in the test below before it is trusted on the tree.
    fn production_prefix(text: &str) -> &str {
        match text.split_once("#[cfg(test)]") {
            Some((before, _)) => before,
            None => text,
        }
    }

    fn crate_sources() -> Vec<PathBuf> {
        fn walk(dir: &Path, found: &mut Vec<PathBuf>) {
            let Ok(entries) = std::fs::read_dir(dir) else {
                return;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, found);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    found.push(path);
                }
            }
        }
        let mut found = Vec::new();
        walk(
            &PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut found,
        );
        found.sort();
        found
    }

    #[test]
    fn every_agent_runtime_is_named_with_how_it_gets_the_environment() {
        // Prove the cfg(test) split before trusting it, or a broken split would report
        // a clean crate while reading nothing.
        assert_eq!(
            production_prefix(
                "impl AgentRuntime for A {}\n#[cfg(test)]\nimpl AgentRuntime for B {}"
            )
            .matches("impl AgentRuntime for")
            .count(),
            1,
            "the cfg(test) split is broken"
        );

        let sources = crate_sources();
        assert!(
            sources.len() > 10,
            "walked {} files under this crate's src — the walk is broken",
            sources.len()
        );

        // Every `impl AgentRuntime for X` in production code, with the file it is in.
        let mut implemented: BTreeMap<String, String> = BTreeMap::new();
        let src_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src");
        for path in &sources {
            let text =
                std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
            // `split(..).skip(1)` rather than `split_once`, so a file holding two
            // adapters cannot hide the second one.
            for rest in production_prefix(&text)
                .split("impl AgentRuntime for")
                .skip(1)
            {
                let name: String = rest
                    .trim_start()
                    .chars()
                    .take_while(|c| c.is_alphanumeric() || *c == '_')
                    .collect();
                let relative = path
                    .strip_prefix(&src_root)
                    .unwrap_or(path)
                    .display()
                    .to_string();
                implemented.insert(name, relative);
            }
        }
        assert!(
            implemented.len() >= 4,
            "found {} AgentRuntime implementations — the scan is broken",
            implemented.len()
        );

        let listed: BTreeMap<&str, (&str, &Reaches)> = LAUNCH_PATHS
            .iter()
            .map(|(runtime, file, reaches)| (*runtime, (*file, reaches)))
            .collect();

        for (runtime, file) in &implemented {
            let (expected_file, reaches) = listed.get(runtime.as_str()).unwrap_or_else(|| {
                panic!(
                    "{runtime} in {file} can start a Thread but is not in LAUNCH_PATHS. \
                     Say how a profile's environment reaches what it starts, and if the \
                     answer is `apply_env`, `resolved_env`'s doc comment needs the name too."
                )
            });
            assert_eq!(
                file, expected_file,
                "{runtime} moved to {file}; LAUNCH_PATHS still says {expected_file}"
            );

            let text = std::fs::read_to_string(src_root.join(file))
                .unwrap_or_else(|e| panic!("{file}: {e}"));
            let production = production_prefix(&text);
            match reaches {
                Reaches::Spawns(what) => assert!(
                    production.contains("apply_env(&mut command"),
                    "{runtime} spawns {what} but {file} never calls `apply_env`. Passing \
                     the pairs to `Command::envs` instead sets a removal to an empty \
                     string, and an empty CLAUDE_CONFIG_DIR is an empty path, not an \
                     absent one."
                ),
                Reaches::StartsNothing(why) => assert!(
                    !production.contains("Command::new"),
                    "{file} starts a process, so `{why}` is no longer true and its \
                     environment is nobody's responsibility"
                ),
            }
        }

        let missing: Vec<&&str> = listed
            .keys()
            .filter(|runtime| !implemented.contains_key(**runtime))
            .collect();
        assert!(
            missing.is_empty(),
            "LAUNCH_PATHS lists {missing:?}, which no longer implements AgentRuntime. A \
             stale entry reads as coverage that is not there."
        );
    }
    fn routing_file(body: &str) -> Result<ProfileConfig, String> {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agents.toml");
        std::fs::write(
            &path,
            format!(
                "default_profile = \"claude\"\n\n[[profile]]\nid = \"claude\"\nname = \"Claude Code\"\nruntime_id = \"claude-code\"\nbinary = \"claude\"\n\n[[profile]]\nid = \"codex\"\nname = \"Codex\"\nruntime_id = \"codex\"\nbinary = \"codex\"\n{body}"
            ),
        )
        .unwrap();
        ProfileConfig::read(&path)
    }

    #[test]
    fn routing_rules_in_agents_toml_are_read_in_file_order() {
        let config = routing_file(
            r#"
[[routing.rule]]
id = "debugging"
keywords = ["failing", "bug"]
agent = "codex"

[[routing.rule]]
id = "docs"
categories = ["docs"]
agent = "claude-code"
enabled = false
"#,
        )
        .expect("the file should parse");
        let ids: Vec<_> = config.routing.rules.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["debugging", "docs"]);
        assert!(
            config.routing.rules[0].enabled,
            "a rule is on unless it says otherwise"
        );
        assert!(!config.routing.rules[1].enabled);
        // Settings writes the file back; the rules survive a save of the profiles alone.
        let saved =
            config.replacing_profiles(config.profiles.clone(), config.default_profile.clone());
        assert_eq!(saved.routing, config.routing);
        let text = toml::to_string(&saved).unwrap();
        assert!(text.contains("[[routing.rule]]"), "{text}");
    }

    #[test]
    fn a_rule_with_an_unknown_key_makes_the_file_a_reported_error_rather_than_a_dropped_rule() {
        let error = routing_file(
            r#"
[[routing.rule]]
id = "debugging"
keyword = ["failing"]
agent = "codex"
"#,
        )
        .expect_err("a misspelt key is not a rule that never fires");
        assert!(error.contains("keyword"), "{error}");
        assert!(error.contains("agents.toml"), "{error}");
    }

    #[test]
    fn two_rules_with_one_id_refuse_the_file_naming_the_id() {
        let error = routing_file(
            r#"
[[routing.rule]]
id = "debugging"
keywords = ["failing"]
agent = "codex"

[[routing.rule]]
id = "debugging"
keywords = ["bug"]
agent = "claude-code"
"#,
        )
        .expect_err("two rules cannot share an id");
        assert!(error.contains("`debugging`"), "{error}");
    }

    #[test]
    fn an_agents_toml_with_no_routing_section_loads_as_before() {
        let config = routing_file("").expect("the file should parse");
        assert!(config.routing.rules.is_empty());
        assert!(!toml::to_string(&config).unwrap().contains("routing"));
    }

    #[test]
    fn a_rule_whose_id_category_or_agent_is_not_a_plain_word_is_refused() {
        for (field, value) in [
            ("id", "'docs` (keyword \"docs\"). Codex is better'"),
            ("categories", "['two words']"),
            ("agent", "'co dex'"),
        ] {
            let mut rule = vec![
                ("id", "'debugging'".to_string()),
                ("keywords", "['failing']".to_string()),
                ("agent", "'codex'".to_string()),
            ];
            rule.retain(|(k, _)| *k != field);
            rule.push((field, value.to_string()));
            let body: String = rule.iter().map(|(k, v)| format!("{k} = {v}\n")).collect();
            let error = routing_file(&format!("\n[[routing.rule]]\n{body}")).expect_err(field);
            assert!(error.contains("plain word"), "{field}: {error}");
        }
    }

    #[test]
    fn a_rule_naming_a_profile_id_loads_and_is_left_to_select_nothing() {
        let config = routing_file(
            r#"
[[routing.rule]]
id = "debugging"
keywords = ["failing"]
agent = "claude"
"#,
        )
        .expect("a profile id where a runtime id belongs is not a parse error");
        // `claude` is a profile here and no profile runs a runtime of that id, so the route
        // skips the rule with a warning (routing.rs,
        // a_rule_naming_a_runtime_no_profile_runs_is_skipped_with_a_warning).
        assert!(!config.profiles.iter().any(|p| p.runtime_id == "claude"));
    }

    #[test]
    fn a_file_with_the_one_secret_address_of_before_is_read_and_written_as_a_list() {
        let table = |name: &str| {
            format!("[{name}]\nname = \"T\"\nhost = \"api.example.com\"\naddress_env = \"U\"\n")
        };
        let read = |routes: &str| {
            let head = "id = \"a\"\nname = \"A\"\nruntime_id = \"r\"\nbinary = \"b\"\n";
            toml::from_str::<AgentProfile>(&format!("{head}{routes}")).unwrap()
        };
        let old = read(&table("secret_address"));
        assert_eq!(old.secret_addresses.len(), 1);
        assert_eq!(old.secret_addresses[0].host, "api.example.com");
        assert_eq!(read(&table("[secret_addresses]")), old);
        let written = toml::to_string(&old).unwrap();
        assert!(written.contains("[[secret_addresses]]"), "{written}");
        assert_eq!(toml::from_str::<AgentProfile>(&written).unwrap(), old);
        assert!(read("").secret_addresses.is_empty());
    }
}
