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

use std::ffi::OsString;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use agent_runtime::models::{provider_of, Provider, ProviderId, PROVIDERS};
use agent_runtime::runtime::{Discovery, EndpointObservation, Presence};
use agent_runtime::{AgentProfile, RuntimeRegistry, GENERIC_AGENTS};
use serde::Serialize;
use tervin_core::binaries::Located;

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
        let taken_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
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
/// `std::env::var_os` in production, and `locate` is a lookup that never starts a shell.
pub fn status(
    registered: &[Registered],
    discovery: Option<(&str, &[Discovery])>,
    profiles: &[AgentProfile],
    env: impl Fn(&str) -> Option<OsString>,
    locate: impl Fn(&str) -> Option<Located>,
) -> ProvidersStatus {
    let rows = PROVIDERS
        .iter()
        .map(|provider| row(provider, registered, discovery, profiles, &env, &locate))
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
    locate: &impl Fn(&str) -> Option<Located>,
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
        located: locate(binary),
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
