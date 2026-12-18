//! Settings, Model providers (spec 009): the rows the panel draws.
//!
//! **Composing the rows sends nothing and spawns nothing.** Every input is something the host
//! already holds or can read without a process: the registry's ids, the discovery the window
//! last asked for (cached on `AppState`), the profiles, `std::env::var_os`, and a binary
//! lookup that never starts a login shell. That is what lets the panel open without a request
//! to any endpoint and without running anyone's rc files.
//!
//! **No field here can hold a key.** A variable is its name, whether Tervin's environment has
//! a non-empty value for it, and which profiles name it. The wire types are built from those
//! and from the provider table, never from a value.
//!
//! **A test is one press, one act.** [`test_with`] sends one request to the row's own route,
//! with the key resolved at that moment (Tervin's environment, then the login shell) and not
//! written, logged, sent to the window or kept; or [`cli_status`] runs the row's own status
//! verb under one deadline that covers finding the CLI and running it. Nothing in this file
//! logs or prints, and nothing here can start a shell to find a binary.

use std::ffi::OsString;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use agent_runtime::models::{provider_of, Provider, ProviderId, PROVIDERS};
use agent_runtime::runtime::{Discovery, EndpointObservation, Presence};
use agent_runtime::{AgentProfile, RuntimeRegistry, GENERIC_AGENTS};
use serde::{Deserialize, Serialize};
use tervin_core::binaries::{Located, LoginVar};

use crate::state::AppState;

/// How long one status call waits for its CLI lookups, all of them together.
///
/// Longer than any holder of the login-PATH lock other than a probe in flight (each other
/// holder clones the cached answer or writes one field) and than a lookup over a filesystem
/// that answers, which is a few `stat` calls; short enough that opening the panel is not
/// visibly held up. A lookup past it says "could not check in time".
pub const STATUS_LOOKUP_WAIT: Duration = Duration::from_millis(250);

/// The discovery the window last asked for, which the endpoint rows are drawn from.
///
/// Written by `agents_discovery` and nothing else; read by the status, which therefore sends
/// nothing to an endpoint. Of two discoveries that overlap, the one started last is kept,
/// whichever finishes first: an older one finishing late does not replace a newer answer.
#[derive(Default)]
pub struct DiscoveryCache {
    started: AtomicU64,
    latest: parking_lot::RwLock<Option<CachedDiscovery>>,
}

struct CachedDiscovery {
    generation: u64,
    taken_at: String,
    rows: Vec<Discovery>,
}

impl DiscoveryCache {
    /// Run `discover` and keep its rows unless a later discovery has started meanwhile.
    pub async fn discover<F>(&self, discover: F) -> Vec<Discovery>
    where
        F: Future<Output = Vec<Discovery>>,
    {
        let generation = self.started.fetch_add(1, Ordering::SeqCst) + 1;
        let rows = discover.await;
        let taken_at = tervin_core::now().to_rfc3339_opts(tervin_core::SecondsFormat::Secs, true);
        let mut latest = self.latest.write();
        // Checked under the write lock, so a later discovery cannot start and store between
        // the check and the store.
        let newest = self.started.load(Ordering::SeqCst) == generation;
        let newer_stored = latest.as_ref().is_some_and(|c| c.generation > generation);
        if newest && !newer_stored {
            *latest = Some(CachedDiscovery {
                generation,
                taken_at,
                rows: rows.clone(),
            });
        }
        rows
    }

    /// When the cached discovery was taken, and its rows; `None` before the first one.
    pub fn read(&self) -> Option<(String, Vec<Discovery>)> {
        self.latest
            .read()
            .as_ref()
            .map(|c| (c.taken_at.clone(), c.rows.clone()))
    }
}

/// The body `providers_status` runs: the cached discovery, the registry, the profiles,
/// Tervin's environment by name, and `locate_cached` under one deadline for every row.
/// Sends nothing and starts no process.
pub fn status_from_state(state: &AppState) -> ProvidersStatus {
    let deadline = Instant::now() + STATUS_LOOKUP_WAIT;
    let registered = registered(&state.agents.read());
    let profiles = state.profiles.read().profiles.clone();
    let cached = state.discovery.read();
    status(
        &registered,
        cached
            .as_ref()
            .map(|(taken_at, rows)| (taken_at.as_str(), rows.as_slice())),
        &profiles,
        |name| std::env::var_os(name),
        |binary| tervin_core::binaries::locate_cached(binary, deadline),
    )
}

/// A runtime the app registered, by id and by the name a person reads.
#[derive(Debug, Clone)]
pub struct Registered {
    pub runtime_id: String,
    pub display_name: String,
}

/// Every runtime the app registers: the adapters, then the generic panes no adapter answers
/// for, which is the set `discover_snapshot` reports.
pub fn registered(registry: &RuntimeRegistry) -> Vec<Registered> {
    let mut out: Vec<Registered> = registry
        .adapters()
        .iter()
        .map(|runtime| Registered {
            runtime_id: runtime.runtime_id().to_string(),
            display_name: runtime.identity().display_name,
        })
        .collect();
    for agent in GENERIC_AGENTS {
        if !out.iter().any(|r| r.runtime_id == agent.runtime_id) {
            out.push(Registered {
                runtime_id: agent.runtime_id.to_string(),
                display_name: agent.display_name.to_string(),
            });
        }
    }
    out
}

#[derive(Debug, Serialize)]
pub struct ProvidersStatus {
    pub rows: Vec<ProviderRow>,
    /// Display names of registered agents whose provider is chosen in their own configuration.
    pub own_configuration: Vec<String>,
    /// When the cached discovery the endpoint rows come from was taken; `None` before one.
    pub discovered_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProviderRow {
    pub provider: ProviderId,
    pub name: String,
    pub runtimes: Vec<String>,
    pub variable: Option<VariableStatus>,
    pub cli: Option<CliPresence>,
    /// What this row's buttons will do, decided here so a label and its act cannot differ.
    pub tests: Vec<TestPlan>,
    pub endpoints: Vec<EndpointRow>,
}

/// A variable by name and presence. There is no field for its value.
#[derive(Debug, Serialize)]
pub struct VariableStatus {
    pub name: String,
    /// Tervin's own environment has a non-empty value. The login shell is asked only on a press.
    pub set: bool,
    /// Ids of the profiles whose `secrets_from_env` names it.
    pub named_by: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct CliPresence {
    pub binary: String,
    /// `None`: Tervin has not read the login shell's PATH yet, so it did not look.
    pub located: Option<Located>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TestPlan {
    /// Selected by the `request` action.
    Request {
        host: String,
        path: String,
        variable: String,
    },
    /// Selected by the `cli_status` action.
    Cli { command: String },
}

#[derive(Debug, Serialize)]
pub struct EndpointRow {
    pub runtime_id: String,
    pub name: String,
    /// The cached `Discovery::path`, which spec 007's display rule makes an origin or "the
    /// configured address"; never a configured base URL.
    pub address: Option<String>,
    pub presence: Presence,
    pub observation: Option<EndpointObservation>,
}

/// The rows, from plain inputs. `discovery` is the cached discovery's time and rows, `env` is
/// `std::env::var_os` in production, and `lookup` is a lookup that never starts a shell.
pub fn status(
    registered: &[Registered],
    discovery: Option<(&str, &[Discovery])>,
    profiles: &[AgentProfile],
    env: impl Fn(&str) -> Option<OsString>,
    lookup: impl Fn(&str) -> Option<Located>,
) -> ProvidersStatus {
    let rows = PROVIDERS
        .iter()
        .map(|provider| row(provider, registered, discovery, profiles, &env, &lookup))
        .collect();
    let own_configuration = registered
        .iter()
        .filter(|r| provider_of(&r.runtime_id).is_none())
        .map(|r| r.display_name.clone())
        .collect();
    ProvidersStatus {
        rows,
        own_configuration,
        discovered_at: discovery.map(|(taken_at, _)| taken_at.to_string()),
    }
}

fn row(
    provider: &Provider,
    registered: &[Registered],
    discovery: Option<(&str, &[Discovery])>,
    profiles: &[AgentProfile],
    env: &impl Fn(&str) -> Option<OsString>,
    lookup: &impl Fn(&str) -> Option<Located>,
) -> ProviderRow {
    let runtimes = registered
        .iter()
        .filter(|r| provider_of(&r.runtime_id) == Some(provider.id))
        .map(|r| r.runtime_id.clone())
        .collect::<Vec<_>>();

    let variable = provider.variable.map(|name| VariableStatus {
        name: name.to_string(),
        // An empty value is a removal, as `LaunchConfig.env` treats one, and is not a key.
        set: env(name).is_some_and(|value| !value.is_empty()),
        named_by: profiles
            .iter()
            .filter(|p| p.secrets_from_env.iter().any(|s| s == name))
            .map(|p| p.id.clone())
            .collect(),
    });

    let cli = provider.cli.map(|binary| CliPresence {
        binary: binary.to_string(),
        located: lookup(binary),
    });

    let mut tests = Vec::new();
    if let (Some(route), Some(name)) = (provider.route, provider.variable) {
        tests.push(TestPlan::Request {
            host: route.host.to_string(),
            path: route.path.to_string(),
            variable: name.to_string(),
        });
    }
    let located = cli
        .as_ref()
        .and_then(|c| c.located.as_ref())
        .is_some_and(|l| l.path().is_some());
    if let (Some(binary), Some(verb), true) = (provider.cli, provider.status_verb, located) {
        tests.push(TestPlan::Cli {
            command: std::iter::once(binary)
                .chain(verb.iter().copied())
                .collect::<Vec<_>>()
                .join(" "),
        });
    }

    let endpoints = match discovery {
        Some((_, rows)) if provider.id == ProviderId::Local => rows
            .iter()
            .filter(|d| runtimes.contains(&d.runtime_id))
            .map(|d| EndpointRow {
                runtime_id: d.runtime_id.clone(),
                name: d.display_name.clone(),
                address: d.path.clone(),
                presence: d.presence.clone(),
                observation: d.endpoint.clone(),
            })
            .collect(),
        _ => Vec::new(),
    };

    ProviderRow {
        provider: provider.id,
        name: provider.name.to_string(),
        runtimes,
        variable,
        cli,
        tests,
        endpoints,
    }
}

/// Which of a row's two tests a press asks for. A closed set: anything else fails to
/// deserialise before a body runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TestAction {
    Request,
    CliStatus,
}

/// What one press established. No field is filled from a key or from a CLI's own output.
#[derive(Debug, Serialize)]
pub struct TestResult {
    pub kind: TestKind,
    pub outcome: TestOutcome,
    /// Models listed in this reply.
    pub models: usize,
    /// The reply said there are more than it listed.
    pub more: bool,
    /// Built from a status, an error's kind or a bound, never from the request or a body.
    pub reason: Option<String>,
    pub from: Option<KeySource>,
    /// RFC 3339, when the reply arrived.
    pub checked_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TestKind {
    Request,
    Cli,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TestOutcome {
    Answered,
    Refused,
    Undecided,
    SignedIn,
    NotSignedIn,
    VariableUnset,
    VariableUnusable,
    CouldNotCheck,
}

/// Where the key a request carried was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum KeySource {
    Tervin,
    LoginShell,
}

/// One deadline for finding a CLI and running its status verb together.
///
/// Twice the slowest status verb observed: `muse usage --json` took 1.41, 1.52 and 1.63 s in
/// three runs on this machine (research.md R4.2), so the 1500 ms this began at, the figure the
/// probe of a model endpoint has, read Muse as "could not check in time" about half the time.
/// `claude` and `codex` answered in 404 and 184 ms; a press is still a person waiting.
pub const CLI_DEADLINE: Duration = Duration::from_millis(3000);

/// How much of a CLI's standard output is read. A status verb prints a line or a small JSON
/// object; argued, not measured.
pub const CLI_OUTPUT_LIMIT: usize = 64 * 1024;

fn stamp() -> String {
    tervin_core::now().to_rfc3339_opts(tervin_core::SecondsFormat::Millis, true)
}

/// Whether `provider`'s row offers `action`; refused before anything runs when it does not.
fn offered(provider: &Provider, action: TestAction) -> Result<(), String> {
    let offers = match action {
        TestAction::Request => provider.route.is_some() && provider.variable.is_some(),
        TestAction::CliStatus => provider.cli.is_some() && provider.status_verb.is_some(),
    };
    if offers {
        Ok(())
    } else {
        Err(format!("{} offers no {action:?} test", provider.name))
    }
}

/// One press, with every source given: the URL, the environment, the login shell and the CLI
/// lookup. `Err` is a refusal of an action the row does not offer; nothing ran.
///
/// Production is [`test`], which builds `url` from the provider's route and nothing else.
pub async fn test_with(
    provider: &Provider,
    action: TestAction,
    url: &str,
    env: impl Fn(&str) -> Option<OsString>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
    lookup: impl Fn(&str, Instant) -> Option<Located>,
) -> Result<TestResult, String> {
    offered(provider, action)?;
    if action == TestAction::CliStatus {
        return Ok(cli_status(provider, lookup));
    }
    // `offered` has established both for a request; the `else` is the type's, not a path.
    let (Some(route), Some(name)) = (provider.route, provider.variable) else {
        return Err(format!("{} offers no request test", provider.name));
    };
    let request = |outcome, reason: Option<String>, from| TestResult {
        kind: TestKind::Request,
        outcome,
        models: 0,
        more: false,
        reason,
        from,
        checked_at: stamp(),
    };

    // Tervin's own environment first. An empty value is a removal, as `LaunchConfig.env`
    // treats one, so the login shell is asked; a value that cannot be a key is reported and
    // the login shell is not asked, because the user's launch set it.
    let in_tervin = env(name).filter(|value| !value.is_empty());
    let (key, from) = match in_tervin {
        Some(value) => {
            use std::os::unix::ffi::OsStrExt;
            match tervin_core::binaries::usable_key(value.as_bytes()) {
                Ok(key) => (key, KeySource::Tervin),
                Err(why) => {
                    return Ok(request(
                        TestOutcome::VariableUnusable,
                        Some(why.to_string()),
                        Some(KeySource::Tervin),
                    ))
                }
            }
        }
        None => match login(name) {
            Ok(LoginVar::Set(key)) => (key, KeySource::LoginShell),
            Ok(LoginVar::Unset) => return Ok(request(TestOutcome::VariableUnset, None, None)),
            Ok(LoginVar::Unusable(why)) => {
                return Ok(request(
                    TestOutcome::VariableUnusable,
                    Some(why),
                    Some(KeySource::LoginShell),
                ))
            }
            Err(reason) => return Ok(request(TestOutcome::CouldNotCheck, Some(reason), None)),
        },
    };

    let reply = agent_runtime::models::request_models(url, &route, &key).await;
    drop(key);
    let mut result = request(TestOutcome::Undecided, None, Some(from));
    match reply {
        agent_runtime::models::ModelsReply::Listed { models, more } => {
            result.outcome = TestOutcome::Answered;
            result.models = models;
            result.more = more;
        }
        agent_runtime::models::ModelsReply::Refused => result.outcome = TestOutcome::Refused,
        agent_runtime::models::ModelsReply::Undecided(reason) => result.reason = Some(reason),
    }
    Ok(result)
}

/// Run the row's status verb, found by `lookup` and run under one [`CLI_DEADLINE`] for both.
///
/// `lookup` never starts a shell (production: `binaries::locate_cached`); anything but a
/// located path is "could not check" and nothing is spawned. The CLI's own output is read for
/// the verdicts recorded in research.md R4.1 and then dropped: it never crosses to the window.
pub fn cli_status(
    provider: &Provider,
    lookup: impl Fn(&str, Instant) -> Option<Located>,
) -> TestResult {
    let deadline = Instant::now() + CLI_DEADLINE;
    let could_not_check = |reason: String| TestResult {
        kind: TestKind::Cli,
        outcome: TestOutcome::CouldNotCheck,
        models: 0,
        more: false,
        reason: Some(reason),
        from: None,
        checked_at: stamp(),
    };
    let (Some(cli), Some(verb)) = (provider.cli, provider.status_verb) else {
        return could_not_check(format!("{} has no status verb", provider.name));
    };
    let path = match lookup(cli, deadline) {
        Some(Located::OnPath(path) | Located::OnLoginPath(path)) => path,
        None => {
            return could_not_check(format!(
                "Tervin has not read your login shell's PATH yet, so it did not look for {cli}."
            ))
        }
        Some(Located::NotInstalled) => {
            return could_not_check(format!("{cli} is on neither PATH."))
        }
        Some(Located::Unproven { reason }) => return could_not_check(reason),
    };
    let mut command = std::process::Command::new(path);
    command.args(verb).stdin(std::process::Stdio::null());
    let (status, stdout) = match tervin_core::binaries::run_briefly_bounded(
        &mut command,
        deadline,
        CLI_OUTPUT_LIMIT,
    ) {
        Ok(answer) => answer,
        Err(reason) => return could_not_check(reason),
    };
    let outcome = match verdict(provider.id, status.code(), &stdout) {
        Some(true) => TestOutcome::SignedIn,
        Some(false) => TestOutcome::NotSignedIn,
        None => {
            return could_not_check(match status.code() {
                Some(code) => {
                    format!("it exited with status {code} and an answer Tervin does not recognise")
                }
                None => "it was stopped by a signal".to_string(),
            })
        }
    };
    TestResult {
        kind: TestKind::Cli,
        outcome,
        models: 0,
        more: false,
        reason: None,
        from: None,
        checked_at: stamp(),
    }
}

/// Signed in, not signed in, or `None` for anything not recorded in research.md R4.1.
fn verdict(provider: ProviderId, code: Option<i32>, stdout: &[u8]) -> Option<bool> {
    let json = || serde_json::from_slice::<serde_json::Value>(stdout).ok();
    match (provider, code) {
        // `claude auth status --json`: `loggedIn` true with 0, false with 1.
        (ProviderId::Anthropic, Some(0)) => json()?
            .get("loggedIn")?
            .as_bool()
            .filter(|signed_in| *signed_in),
        (ProviderId::Anthropic, Some(1)) => json()?
            .get("loggedIn")?
            .as_bool()
            .filter(|signed_in| !signed_in),
        // `codex login status`: its words are on stderr; exit 0 with nothing on stdout.
        (ProviderId::OpenAi, Some(0)) => stdout.trim_ascii().is_empty().then_some(true),
        // `muse usage --json`: an `allowance` object with 0.
        (ProviderId::Meta, Some(0)) => json()?.get("allowance")?.is_object().then_some(true),
        _ => None,
    }
}

/// `provider_test`'s body: the row's own URL, Tervin's environment, the login shell, and a
/// CLI lookup that never starts a shell. Runs on a blocking thread: the login shell and the CLI
/// are waited for there.
pub async fn test(provider_id: ProviderId, action: TestAction) -> Result<TestResult, String> {
    let provider = PROVIDERS
        .iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| format!("{provider_id:?} is not in the provider table"))?;
    let url = provider
        .route
        .map(|route| format!("https://{}{}", route.host, route.path))
        .unwrap_or_default();
    test_with(
        provider,
        action,
        &url,
        |name| std::env::var_os(name),
        tervin_core::binaries::login_env_var,
        tervin_core::binaries::locate_cached,
    )
    .await
}
