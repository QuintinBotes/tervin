//! Runtime discovery and the adapter registry.
//!
//! Tervin lists every agent it can find, not only the ones it has a deep adapter
//! for. An agent with no adapter still runs — as a Tier 3 managed command in a
//! pane, with full terminal fidelity and no structured events — and the Bridge
//! panel says exactly that. Hiding a runtime because Tervin cannot introspect it
//! would make Tervin the thing deciding which agents a user is allowed to use.
//!
//! ## Where Tier 3 lives
//!
//! Tier 3 is deliberately *not* implemented as an [`AgentRuntime`]. A generic
//! agent is a command in a terminal pane, and panes are owned by the application
//! layer, which already renders them, captures Blocks from them, and tracks their
//! Git delta. Wrapping that in an adapter would mean a second, parallel owner of
//! the same PTY. What this module provides instead is honest discovery and
//! capability reporting, so a Tier 3 agent appears in the picker and the UI knows
//! precisely which controls to withhold.

use crate::acp::{known_acp_agents, AcpRuntime};
use crate::claude::ClaudeCodeRuntime;
use crate::local::{known_local_endpoints, LocalModelRuntime};
use crate::profile::SavedEndpoint;
use crate::runtime::{AgentRuntime, Discovery, PermissionArbiter};
use futures_util::future::BoxFuture;
use futures_util::stream::{self, StreamExt};
use std::sync::Arc;
use tervin_core::{Capabilities, Tier};

/// How many discovery probes may be in flight at once.
///
/// Bounded rather than an unbounded join, because a probe is not always a socket: the
/// binary-backed adapters run `<agent> --version`, so joining the whole registry forks
/// one child per registered runtime at the same instant, and the registry's length
/// belongs to the user — every saved endpoint and every configured ACP agent adds to
/// it.
///
/// Sixteen, because fourteen adapters ship: Claude Code, Codex, the three
/// [`known_acp_agents`] and the nine [`known_local_endpoints`]. The bound has to be at
/// or above that number or a stock machine's probes do not go out in one wave — the
/// ones past it wait for a free slot, and if any adapter ahead of them is holding a
/// socket that accepts and never answers, they wait a whole `local::PROBE_TIMEOUT` —
/// 1500ms — for it. That is precisely the serial cost this bound exists to remove,
/// reintroduced at the end of the list. It was twelve against nine shipped, and stayed
/// twelve when the endpoint list itself grew to nine, which left
/// `local-5000` — the one address most likely to be slow rather than instantly refused,
/// because AirPlay Receiver holds it on a stock Mac — first in the queue.
/// `the_shipped_registry_fits_in_one_wave_of_probes` fails the build the next time that
/// happens rather than leaving it to be measured.
///
/// Past the shipped total it is the ceiling on how many children a registry somebody
/// has grown may have alive at once.
const CONCURRENT_PROBES: usize = 16;

/// A known agent that has no structured adapter.
#[derive(Debug, Clone, Copy)]
pub struct GenericAgent {
    pub runtime_id: &'static str,
    pub display_name: &'static str,
    pub binary: &'static str,
    /// Why there is no deeper integration yet, shown in the Bridge panel.
    ///
    /// Written to be useful rather than apologetic: it names the route to a better
    /// integration where one exists, so a user can take it today instead of waiting
    /// for Tervin to ship an adapter.
    pub note: &'static str,
}

/// Agents Tervin recognises and can host generically.
///
/// **An agent that gains an adapter leaves this list**, and the two halves of
/// [`discover_snapshot`] are why. Both emit a [`Discovery`], everything downstream
/// identifies one by `runtime_id` — the Settings lists key their rows on it,
/// `agents_from_discovery` turns it into one `AgentFound`, `runtime_display_names` maps
/// it to a name — so an id in both places is not two findings. It is one runtime
/// described twice, by a probe that ran the binary and by a PATH lookup that did not,
/// and the two disagree about the tier, the version and every capability.
///
/// Codex sat in both for a release after `CodexRuntime` shipped. The window logged
/// *"Encountered two children with the same key, `codex`"* at every startup, Settings
/// drew whichever of the two React reconciled to and dropped the other with nothing
/// said, and the entry that used to be here still told the reader a structured adapter
/// was "not implemented yet, and not claimed" while that adapter was the thing running
/// its Threads. Removing the entry is the fix;
/// `a_generic_entry_never_names_an_agent_that_has_an_adapter` is what makes the next one
/// a failed build instead of a line in a console nobody reads.
pub const GENERIC_AGENTS: [GenericAgent; 4] = [
    GenericAgent {
        runtime_id: "gemini",
        display_name: "Gemini CLI (own UI)",
        binary: "gemini",
        note: "Runs as a managed pane with its own interface. For structured events, \
               plans, and a real permission gate, use the Gemini CLI entry that speaks \
               the Agent Client Protocol instead.",
    },
    GenericAgent {
        runtime_id: "aider",
        display_name: "Aider",
        binary: "aider",
        note: "Runs as a managed pane. Aider commits its own work, so Tervin sees \
               changes through Git rather than being told about them — the Review \
               surface still works, attributed to the commit rather than to a tool \
               call.",
    },
    GenericAgent {
        runtime_id: "opencode",
        display_name: "OpenCode",
        binary: "opencode",
        note: "Runs as a managed pane with its own interface. If your build speaks the \
               Agent Client Protocol, add it under Settings › Agents › Add an ACP \
               agent for a full structured integration with a real permission gate.",
    },
    GenericAgent {
        runtime_id: "cursor-agent",
        display_name: "Cursor Agent",
        binary: "cursor-agent",
        note: "Runs as a managed pane with its own interface. If your build speaks the \
               Agent Client Protocol, add it under Settings › Agents › Add an ACP \
               agent for a full structured integration with a real permission gate.",
    },
];

/// Adapters and discovery.
pub struct RuntimeRegistry {
    runtimes: Vec<Arc<dyn AgentRuntime>>,
}

impl RuntimeRegistry {
    /// Build the registry, wiring Tervin Rules in as the permission arbiter.
    ///
    /// One adapter is registered per known ACP agent. They share the ACP
    /// implementation entirely — the spec is data, not code — which is the whole
    /// argument for integrating with a protocol rather than with vendors.
    pub fn new(arbiter: Option<Arc<dyn PermissionArbiter>>) -> Self {
        let mut runtimes: Vec<Arc<dyn AgentRuntime>> = Vec::new();

        runtimes.push(Arc::new(match arbiter.clone() {
            Some(a) => ClaudeCodeRuntime::new().with_arbiter(a),
            None => ClaudeCodeRuntime::new(),
        }));

        // Codex takes no arbiter, for the same reason a model endpoint does not: there is
        // nothing to gate. `codex exec` never asks permission, so handing it an arbiter
        // would imply a decision that never happens.
        runtimes.push(Arc::new(crate::codex::CodexRuntime::new()));

        for spec in known_acp_agents() {
            runtimes.push(Arc::new(match arbiter.clone() {
                Some(a) => AcpRuntime::new(spec).with_arbiter(a),
                None => AcpRuntime::new(spec),
            }));
        }

        // Model endpoints take no arbiter: they cannot act, so there is nothing to
        // gate. Passing one would imply a decision that never happens.
        for endpoint in known_local_endpoints() {
            runtimes.push(Arc::new(LocalModelRuntime::new(endpoint)));
        }

        Self { runtimes }
    }

    /// Register a user-configured model endpoint.
    ///
    /// Any server speaking the OpenAI dialect, local or remote — the same argument as
    /// [`Self::add_acp_agent`], applied to models rather than agents. Replacing rather
    /// than appending, so an id registered twice does not leave a stale adapter
    /// shadowing the new one, and so applying the same saved set twice is a no-op.
    ///
    /// `typed_key` is a value the user typed into the running app. It wins over the
    /// variable for this session and is written nowhere; `api_key_env` is the name of a
    /// variable, which is the only credential-shaped thing that reaches disk.
    pub fn add_saved_endpoint(&mut self, endpoint: &SavedEndpoint, typed_key: Option<String>) {
        self.runtimes.retain(|r| r.runtime_id() != endpoint.id);
        let mut runtime = LocalModelRuntime::custom(
            endpoint.id.clone(),
            endpoint.name.clone(),
            endpoint.base_url.clone(),
        )
        .with_api_key_from_env(endpoint.api_key_env.clone());
        if typed_key.is_some() {
            runtime = runtime.with_api_key(typed_key);
        }
        self.runtimes.push(Arc::new(runtime));
    }

    /// Register every endpoint saved in `agents.toml`.
    ///
    /// Called once at startup, after [`Self::new`] has put the built-in endpoints in
    /// place, so a saved endpoint sharing an id with one Tervin ships replaces it
    /// rather than sitting behind it — [`Self::add_saved_endpoint`] does that part, and
    /// using it here is also what makes applying the same set twice a no-op.
    ///
    /// The key is resolved from Tervin's own environment here and lives only in the
    /// adapter. What is on disk is the variable's name; see
    /// [`SavedEndpoint::api_key_env`].
    ///
    /// The *name* goes to the adapter as well as the value, and that is the half this
    /// used to drop: `std::env::var(name).ok()` threw the failure away, so an endpoint
    /// whose variable is unset sent no key, got a 401, and reported a server Tervin
    /// could not identify. See [`LocalModelRuntime::with_api_key_from_env`].
    pub fn apply_saved_endpoints(&mut self, saved: &[SavedEndpoint]) {
        for endpoint in saved {
            // No typed key: nothing typed into a previous run survives it, which is the
            // decision on record — Tervin stores names and reads values.
            self.add_saved_endpoint(endpoint, None);
        }
    }

    /// Register a user-configured ACP agent.
    ///
    /// This is how an agent Tervin has never heard of becomes a first-class,
    /// structured integration without a release.
    pub fn add_acp_agent(
        &mut self,
        spec: crate::acp::AcpAgentSpec,
        arbiter: Option<Arc<dyn PermissionArbiter>>,
    ) {
        // Replacing rather than appending, so re-registering an id does not leave a
        // stale adapter shadowing the new one.
        self.runtimes.retain(|r| r.runtime_id() != spec.runtime_id);
        self.runtimes.push(Arc::new(match arbiter {
            Some(a) => AcpRuntime::new(spec).with_arbiter(a),
            None => AcpRuntime::new(spec),
        }));
    }

    pub fn get(&self, runtime_id: &str) -> Option<Arc<dyn AgentRuntime>> {
        self.runtimes
            .iter()
            .find(|r| r.runtime_id() == runtime_id)
            .cloned()
    }

    pub fn adapters(&self) -> &[Arc<dyn AgentRuntime>] {
        &self.runtimes
    }

    /// Clone the adapter handles so discovery can run without holding a lock on
    /// the registry across an await.
    pub fn snapshot(&self) -> Vec<Arc<dyn AgentRuntime>> {
        self.runtimes.clone()
    }

    /// Everything Tervin can find on this machine, adapters first.
    pub async fn discover_all(&self) -> Vec<Discovery> {
        discover_snapshot(self.snapshot()).await
    }
}

/// Probe a set of adapters, then every generic agent, adapters first.
///
/// Takes the adapters by value rather than borrowing the registry, because the
/// application layer cannot hold the registry lock across any of this: the same
/// reason [`RuntimeRegistry::snapshot`] exists, and why this is one function both
/// callers reach rather than a loop written twice.
///
/// `buffered`, not `buffer_unordered`: the rows are drawn in this order, so a probe
/// that answers late must not reorder the list under somebody already reading it.
pub async fn discover_snapshot(adapters: Vec<Arc<dyn AgentRuntime>>) -> Vec<Discovery> {
    // Boxed rather than left as an anonymous future. The future of `discover()` on an
    // `Arc<dyn AgentRuntime>` is inferred over one region, and `#[tauri::command]`
    // needs the whole discovery future to hold for any lifetime; the two only agree
    // once the type is erased here. Collected before the first await, so the closure
    // never appears in this function's own state machine either.
    let probes: Vec<BoxFuture<'static, Discovery>> = adapters
        .into_iter()
        .map(|runtime| -> BoxFuture<'static, Discovery> {
            Box::pin(async move { runtime.discover().await })
        })
        .collect();
    let mut out: Vec<Discovery> = stream::iter(probes)
        .buffered(CONCURRENT_PROBES)
        .collect()
        .await;
    // A second pass rather than one stream with the adapters, and it costs nothing:
    // a generic agent's probe is a PATH lookup against an answer that is already
    // cached by the time the first adapter has finished with it.
    //
    // Adapters first is also what makes the filter below safe. A generic entry for an
    // id an adapter has already answered is not a second observation of this machine:
    // it is the same binary looked at less closely — the adapter ran `--version` and
    // read what came back, this pass only asks PATH where the file is — so the adapter's
    // row carries every fact the generic row would have and a version and a real
    // capability set besides. Nothing about the machine is dropped here. What is dropped
    // is a second row under an id everything downstream treats as an identity, which is
    // the [`GENERIC_AGENTS`] hazard arriving at a reader.
    //
    // The shipped set has no such pair and a test holds it that way, so this is a guard
    // and the const is the fix. It is here rather than left to the const alone because
    // the const cannot see the registry: an adapter added without touching this file is
    // exactly how Codex ended up in both.
    let answered: std::collections::HashSet<String> =
        out.iter().map(|d| d.runtime_id.clone()).collect();
    let generic: Vec<Discovery> = stream::iter(
        GENERIC_AGENTS
            .into_iter()
            .filter(|a| !answered.contains(a.runtime_id))
            .map(discover_generic),
    )
    .buffered(CONCURRENT_PROBES)
    .collect()
    .await;
    out.extend(generic);
    out
}

/// Discover a generic agent by looking for its binary.
pub async fn discover_generic(agent: GenericAgent) -> Discovery {
    let located = crate::path::locate(agent.binary);
    let path = located.path().map(|p| p.display().to_string());
    let available = path.is_some();

    let mut notes = vec![agent.note.to_string()];
    // First, because it is the sentence that decides whether the rest is worth
    // reading. `Located` owns the wording: "not installed", "installed where Tervin
    // cannot see it" and "could not check" are three different asks of the reader.
    if let Some(note) = located.note(agent.binary) {
        notes.insert(0, note);
    }

    Discovery {
        runtime_id: agent.runtime_id.to_string(),
        display_name: agent.display_name.to_string(),
        available,
        // Version probing is skipped: every CLI spells `--version` differently
        // and guessing wrong would print a misleading number.
        version: None,
        path,
        notes,
        capabilities: Capabilities::generic_terminal(),
    }
}

/// The tier Tervin can offer for a runtime id.
pub fn tier_for(runtime_id: &str) -> Tier {
    if runtime_id == "claude-code"
        || known_acp_agents()
            .iter()
            .any(|a| a.runtime_id == runtime_id)
    {
        return Tier::Structured;
    }
    // Shape, not a written-out list of built-ins: an endpoint a user added is the same kind
    // of thing as one Tervin ships, and matching only the built-ins gave it
    // `GenericTerminal` — a claim that it runs as a command in a pane, which no
    // address does. `is_model_endpoint_id` excludes `-acp` itself, so the arm below
    // still wins for an ACP agent whose name happens to start with "local".
    if crate::local::is_model_endpoint_id(runtime_id) {
        return Tier::Conversational;
    }
    // Anything registered as an ACP agent is structured by construction, so the
    // suffix is honoured for user-configured agents too.
    if runtime_id.ends_with("-acp") {
        return Tier::Structured;
    }
    Tier::GenericTerminal
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    /// Register `count` endpoints pointing at listeners that accept and then say
    /// nothing, and time one whole discovery pass over the registry.
    ///
    /// Stalling rather than closed, because a closed port cannot tell a concurrent
    /// pass from a serial one: a refusal comes back instantly either way, which is
    /// exactly why this cost stayed invisible on a developer's machine.
    async fn a_pass_over_stalled_endpoints(
        count: usize,
    ) -> (Duration, Vec<Discovery>, Vec<SavedEndpoint>) {
        let mut listeners = Vec::new();
        let mut endpoints = Vec::new();
        for n in 0..count {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            listeners.push(tokio::spawn(async move {
                // The accepted sockets are held rather than dropped: dropping one
                // sends a FIN, and the probe then fails as fast as a refusal.
                let mut open = Vec::new();
                while let Ok((socket, _)) = listener.accept().await {
                    open.push(socket);
                }
            }));
            endpoints.push(SavedEndpoint {
                id: format!("stalled-{n}-model"),
                name: format!("Stalled {n}"),
                base_url: format!("http://127.0.0.1:{port}/v1"),
                api_key_env: None,
            });
        }

        let mut registry = RuntimeRegistry::new(None);
        registry.apply_saved_endpoints(&endpoints);

        // Paid before the clock starts. The login-shell PATH probe is a one-time cost
        // charged to whichever binary lookup happens to be first, and it is not what
        // this measures.
        tervin_core::binaries::prime_login_search_path();

        let started = Instant::now();
        let found = registry.discover_all().await;
        let elapsed = started.elapsed();

        for listener in listeners {
            listener.abort();
        }
        (elapsed, found, endpoints)
    }

    /// Discovery is on the boot path — `App.tsx` calls `refreshAgents` at startup —
    /// and both loops that answer it awaited one adapter before starting the next. A
    /// closed port refuses instantly, so the common case was cheap and the cost stayed
    /// out of sight; a port held by something that is not a model server is not cheap,
    /// and several of the addresses worth probing collide with things people actually
    /// run. Serially, the price of probing one more endpoint is one more timeout added
    /// end to end, paid at every launch — which is a reason not to probe more of them.
    ///
    /// The unit is measured rather than written down: one stalled endpoint's pass
    /// already contains this machine's fixed cost — the built-in endpoints, and
    /// `--version` for whatever agents are installed here — so comparing against it
    /// asks about the *shape* of the growth and needs no timeout constant in scope.
    #[tokio::test]
    async fn discovery_of_many_dead_endpoints_finishes_in_about_one_timeout_rather_than_all_of_them(
    ) {
        let (one, _, _) = a_pass_over_stalled_endpoints(1).await;
        let (ten, found, endpoints) = a_pass_over_stalled_endpoints(10).await;

        // Awaited one at a time, ten stalls cost the fixed part plus nine more
        // timeouts, which is around seven times this. Three leaves room for a loaded
        // machine without leaving room for a serial pass.
        assert!(
            ten < one * 3,
            "one stalled endpoint took {one:?}, ten took {ten:?}: that is a queue of \
             timeouts, not a pass over them"
        );

        // Present, and in registration order — which is what `buffered` buys over
        // `buffer_unordered`. The rows are drawn in this order, so a probe that
        // answers late must not move an entry under somebody reading the list.
        let positions: Vec<usize> = endpoints
            .iter()
            .map(|e| {
                found
                    .iter()
                    .position(|d| d.runtime_id == e.id)
                    .unwrap_or_else(|| panic!("{} missing from discovery", e.id))
            })
            .collect();
        assert_eq!(positions.len(), 10);
        assert!(
            positions.windows(2).all(|w| w[0] < w[1]),
            "endpoints came back out of registration order: {positions:?}"
        );

        // Nothing answered at any of them, so no row may say otherwise.
        for endpoint in &endpoints {
            let row = found.iter().find(|d| d.runtime_id == endpoint.id).unwrap();
            assert!(!row.available, "{} reported available", endpoint.id);
        }
    }

    #[tokio::test]
    async fn discovery_lists_adapters_and_generic_agents() {
        let registry = RuntimeRegistry::new(None);
        let found = registry.discover_all().await;

        assert!(found.iter().any(|d| d.runtime_id == "claude-code"));
        for agent in GENERIC_AGENTS {
            assert!(
                found.iter().any(|d| d.runtime_id == agent.runtime_id),
                "{} missing from discovery",
                agent.runtime_id
            );
        }
    }

    /// One runtime, one row. This is the claim the window was already making against
    /// the product — *"Encountered two children with the same key, `codex`"* — and it is
    /// about identity rather than tidiness: `runtime_id` is what Settings keys its rows
    /// on, what `agents_from_discovery` collapses to one `AgentFound`, and what
    /// `runtime_display_names` maps to a name. Two rows under one id is one runtime with
    /// two tiers, two capability sets and two answers about whether it is installed, and
    /// every reader downstream silently keeps whichever it saw last.
    #[tokio::test]
    async fn no_runtime_is_discovered_twice() {
        let found = RuntimeRegistry::new(None).discover_all().await;

        let mut seen: std::collections::HashMap<&str, Vec<&Discovery>> =
            std::collections::HashMap::new();
        for row in &found {
            seen.entry(row.runtime_id.as_str()).or_default().push(row);
        }

        for (runtime_id, rows) in &seen {
            assert_eq!(
                rows.len(),
                1,
                "{runtime_id} was discovered {} times, as {:?}",
                rows.len(),
                rows.iter()
                    .map(|r| (r.capabilities.tier, r.version.clone()))
                    .collect::<Vec<_>>()
            );
        }
        assert!(!found.is_empty(), "discovery found nothing at all");
    }

    /// The other half, asserted without probing anything: an id in [`GENERIC_AGENTS`]
    /// that an adapter also answers to. `discover_snapshot` filters it out so a reader
    /// never sees the pair, but a filter is not the fix — the generic entry's `note` is
    /// still shown wherever the list itself is read, and Codex's said a structured
    /// adapter was "not implemented yet" for a release after `CodexRuntime` shipped.
    #[test]
    fn a_generic_entry_never_names_an_agent_that_has_an_adapter() {
        let registry = RuntimeRegistry::new(None);
        for agent in GENERIC_AGENTS {
            assert!(
                registry.get(agent.runtime_id).is_none(),
                "{} is listed in GENERIC_AGENTS as having no adapter, and has one. An \
                 adapter reads the agent's own protocol; the generic entry says it runs \
                 as a pane with no structured events. Delete the entry — the adapter's \
                 discovery already carries the path, the version and the capabilities \
                 this one only guesses at",
                agent.runtime_id
            );
        }
    }

    /// The guard, driven rather than reasoned about. An adapter registered under an id
    /// [`GENERIC_AGENTS`] also holds is the shape of the Codex defect, and what has to
    /// survive it is not just the count: the surviving row must be the *adapter's*, or
    /// deduplication has swapped an observation for a guess.
    #[tokio::test]
    async fn an_adapter_registered_over_a_generic_entry_leaves_one_row_and_it_is_the_adapters() {
        let mut registry = RuntimeRegistry::new(None);
        registry.add_acp_agent(
            crate::acp::AcpAgentSpec {
                // `aider` on purpose: a real member of `GENERIC_AGENTS`, so this is the
                // collision itself and not a stand-in for it.
                runtime_id: "aider".into(),
                display_name: "Aider over ACP".into(),
                // Absent by construction, so the probe is a PATH lookup that fails fast
                // and this test spawns nothing.
                binary: "tervin-no-such-agent".into(),
                args: vec!["--acp".into()],
                note: "n".into(),
                install_hint: String::new(),
            },
            None,
        );

        let found = registry.discover_all().await;
        let rows: Vec<&Discovery> = found.iter().filter(|d| d.runtime_id == "aider").collect();

        assert_eq!(rows.len(), 1, "aider came back {} times", rows.len());
        assert_eq!(
            rows[0].capabilities.tier,
            Tier::Structured,
            "the generic row won: the list now says an agent with a protocol adapter \
             runs as a pane with no structured events"
        );
        assert_eq!(rows[0].display_name, "Aider over ACP");
    }

    #[tokio::test]
    async fn unavailable_runtimes_are_listed_with_an_explanation() {
        // A runtime that is not installed still appears, so the user learns it is
        // supported rather than finding an empty list.
        let found = discover_generic(GENERIC_AGENTS[0]).await;
        assert!(!found.notes.is_empty());
        if !found.available {
            // Either "not installed" or "Tervin could not read your login shell's
            // PATH" — never a bare "not found on PATH", which blamed the user for a
            // directory Tervin had not looked in.
            assert!(
                found.notes[0].contains("not installed") || found.notes[0].contains("cannot tell"),
                "{}",
                found.notes[0]
            );
        }
    }

    /// The claim spec 11.5b made, re-checked against this machine rather than
    /// assumed: the path a discovery row shows and the name a launch hands to
    /// `Command::new` are one answer, per binary. They can agree only while both come
    /// from `tervin_core::binaries`. A second `which` on either route puts a row in
    /// Settings for a binary that will not start, or starts a different install from
    /// the one the row names — and neither failure says anything when it happens.
    #[tokio::test]
    async fn an_agent_the_owner_named_is_found_by_the_same_resolution_a_launch_uses() {
        // `claude` is not in `GENERIC_AGENTS` — it has an adapter — but it is half of
        // the question this test answers, so it is checked through that adapter's own
        // discovery rather than through a stand-in. The override is read the way the
        // adapter reads it, so a pinned install is checked rather than skipped.
        let claude_binary =
            std::env::var("TERVIN_CLAUDE_BINARY").unwrap_or_else(|_| "claude".to_string());

        let mut rows: Vec<(String, Discovery)> = Vec::new();
        for agent in GENERIC_AGENTS {
            rows.push((agent.binary.to_string(), discover_generic(agent).await));
        }
        rows.push((claude_binary, ClaudeCodeRuntime::new().discover().await));

        for (binary, row) in rows {
            let located = crate::path::locate(&binary);
            let Some(found) = located.path() else {
                // Absent here, or the login shell would not answer. A contributor
                // without Codex installed must not see a red suite — but an absent
                // binary still has something to prove, which is that nothing invents a
                // path for it.
                println!("skipped {binary}: {located:?}");
                assert_eq!(
                    row.path, None,
                    "{binary} did not resolve, so no row may show a path for it"
                );
                continue;
            };

            let found = found.display().to_string();
            let spawn = crate::path::spawn_name(&binary);
            assert_eq!(
                row.path.as_deref(),
                Some(found.as_str()),
                "{binary}: the discovery row shows a path the shared resolution did not produce"
            );
            assert_eq!(
                spawn, found,
                "{binary}: Settings names {found} and a launch would run {spawn}"
            );
            assert!(
                std::path::Path::new(&spawn).is_absolute(),
                "{binary}: a resolved binary is launched by absolute path, got {spawn}"
            );
            println!("checked {binary}: {spawn}");
        }
    }

    #[test]
    fn generic_agents_declare_no_structured_capabilities() {
        // The UI must withhold controls that cannot work, with a reason.
        let caps = Capabilities::generic_terminal();
        assert_eq!(caps.tier, Tier::GenericTerminal);
        assert!(!caps.plan_mode.is_usable());
        assert!(!caps.tool_events.is_usable());
        assert!(!caps.cost_reporting.is_usable());
        assert!(
            caps.plan_mode.note().is_some(),
            "a refusal must be explained"
        );
        assert!(
            !caps.native_permission_bridge.is_usable(),
            "Tervin cannot gate an unmanaged command and must not imply it can"
        );
    }

    #[test]
    fn structured_tier_covers_claude_code_and_every_acp_agent() {
        assert_eq!(tier_for("claude-code"), Tier::Structured);
        assert_eq!(tier_for("gemini-acp"), Tier::Structured);
        // A user-configured ACP agent is structured too: the protocol is what
        // makes it so, not a hard-coded list.
        assert_eq!(tier_for("some-new-agent-acp"), Tier::Structured);
        assert_eq!(tier_for("aider"), Tier::GenericTerminal);
        assert_eq!(tier_for("something-new"), Tier::GenericTerminal);
    }

    #[test]
    fn a_model_endpoint_is_conversational_however_it_was_registered() {
        // Built-in and user-added are the same kind of thing, and the tier is what
        // the interface reads to decide which controls exist. A user's own endpoint
        // answered `GenericTerminal` while this matched only the shipped four —
        // Tier 3 is "a command in a pane", which is a claim no address can meet.
        for endpoint in known_local_endpoints() {
            assert_eq!(
                tier_for(&endpoint.runtime_id),
                Tier::Conversational,
                "{}",
                endpoint.runtime_id
            );
        }
        assert_eq!(tier_for("my-server-model"), Tier::Conversational);
        // And the collision the shape rule has to survive: an ACP agent called
        // "Local helper" is a structured agent, not an endpoint.
        assert_eq!(tier_for("local-helper-acp"), Tier::Structured);
    }

    #[test]
    fn the_shipped_registry_fits_in_one_wave_of_probes() {
        // `CONCURRENT_PROBES`'s reasoning is written against the shipped total, and
        // the two came apart silently once already: the endpoint list went from four
        // entries to nine while the bound stayed at twelve, so the last two adapters
        // registered could not start until one of the first twelve had finished. The
        // arithmetic is asserted here rather than left in a comment, because a comment
        // claiming a number is the thing that was wrong.
        let shipped = RuntimeRegistry::new(None).adapters().len();
        assert!(
            shipped <= CONCURRENT_PROBES,
            "{shipped} adapters ship and at most {CONCURRENT_PROBES} probe at once, so \
             the last {} wait for a free slot on every launch — one whole PROBE_TIMEOUT \
             each if anything ahead of them is holding a socket silently, which is the \
             queue this bound exists to prevent",
            shipped - CONCURRENT_PROBES
        );
        // And the other half of a bound that means anything: it is not so far above the
        // shipped total that it has stopped bounding. A stock registry is what the
        // ceiling is measured against, so a bound at twice it would be no ceiling.
        assert!(
            CONCURRENT_PROBES <= shipped * 2,
            "a bound of {CONCURRENT_PROBES} against {shipped} shipped adapters is not \
             bounding anything"
        );
    }

    #[tokio::test]
    async fn every_known_acp_agent_gets_an_adapter() {
        let registry = RuntimeRegistry::new(None);
        for spec in known_acp_agents() {
            assert!(
                registry.get(&spec.runtime_id).is_some(),
                "{} has no adapter",
                spec.runtime_id
            );
        }
        // Codex is not an ACP agent but must still be reachable, or the adapter exists
        // and nothing can select it.
        assert!(registry.get("codex").is_some(), "codex has no adapter");
    }

    #[test]
    fn a_user_configured_acp_agent_can_be_registered_and_replaced() {
        let mut registry = RuntimeRegistry::new(None);
        let before = registry.adapters().len();

        let spec = crate::acp::AcpAgentSpec {
            runtime_id: "my-agent-acp".into(),
            display_name: "My agent".into(),
            binary: "my-agent".into(),
            args: vec!["--acp".into()],
            note: "n".into(),
            install_hint: String::new(),
        };
        registry.add_acp_agent(spec.clone(), None);
        assert_eq!(registry.adapters().len(), before + 1);
        assert!(registry.get("my-agent-acp").is_some());

        // Re-registering must not leave a stale adapter shadowing the new one.
        registry.add_acp_agent(spec, None);
        assert_eq!(registry.adapters().len(), before + 1);
    }

    #[tokio::test]
    async fn an_acp_adapter_declares_a_real_permission_gate() {
        // The reason ACP is worth adopting, asserted at the registry level so it
        // cannot regress silently.
        let registry = RuntimeRegistry::new(None);
        let acp = registry.get("gemini-acp").expect("no gemini-acp adapter");
        assert!(
            acp.capabilities().native_permission_bridge.is_usable(),
            "an ACP adapter must offer a usable permission bridge"
        );
    }
}
