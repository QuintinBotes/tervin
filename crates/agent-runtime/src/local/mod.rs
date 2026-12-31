//! Local and OpenAI-compatible model endpoints.
//!
//! LM Studio, Ollama, vLLM, and llama.cpp all expose the same shape: `GET /v1/models`
//! and a streaming `POST /v1/chat/completions`. So this is one adapter for all of
//! them and for any remote endpoint that speaks the same dialect — the same argument
//! as the ACP adapter, applied to models rather than agents.
//!
//! ## What this is not
//!
//! A chat endpoint is not an agent. It has no tools, writes no files, runs no
//! commands, and produces no plan — so there is nothing to approve, and
//! [`Tier::Conversational`] says so rather than dressing it up as a structured
//! runtime with most of its capabilities switched off.
//!
//! What it is good for is the thing that has no other answer in Tervin: reasoning
//! about the workspace's own context cheaply and privately. A local model can read a
//! Block, a diff, or a failing test and say something useful without any of it
//! leaving the machine — which is the whole point of running one.
//!
//! ## Nothing is sent that was not attached
//!
//! Like every runtime here, this one only sees explicit [`Attachment`]s. A local
//! endpoint feels safe enough that quietly including scrollback would be tempting;
//! it is exactly as forbidden here as anywhere else.

pub mod embeddings;
pub mod identify;

use crate::listed;
use crate::runtime::{
    AgentRuntime, AgentSession, Attachment, Discovery, LaunchChoice, LaunchConfig, LaunchOptions,
    LaunchedSession, PermissionState, Result, RuntimeDiagnostic, RuntimeError, Sent,
    SessionMetadata, SessionMode,
};
use async_trait::async_trait;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tervin_core::events::{CostSnapshot, TokenScope};
use tervin_core::requests::Feature;
use tervin_core::{
    AgentIdentity, Capabilities, CapabilityLevel, EventPayload, TervinEvent, ThreadId, ThreadState,
    Tier,
};
use tokio::sync::mpsc;

/// How long to wait for an endpoint to say it exists.
///
/// Short: discovery runs at startup for every configured endpoint, and a machine
/// with none of them running must not pay for that.
pub(crate) const PROBE_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(1500);

/// An endpoint that answered with an empty list: there, and nothing to choose.
const NO_MODEL_LOADED: &str =
    "The endpoint answered but has no model loaded. Load one and refresh.";

/// Largest response Tervin will accumulate from one turn.
const MAX_REPLY_BYTES: usize = 4 * 1024 * 1024;

/// A local runtime Tervin knows how to look for.
#[derive(Debug, Clone)]
pub struct LocalEndpoint {
    /// The adapter's id, and an address rather than a product.
    ///
    /// Built-ins are `local-<port>`. `llamacpp` for an address four products
    /// document between them was the same guess [`AgentRuntime::discover`] stopped
    /// making in the display name, one layer down and in the value that reaches
    /// `agents.toml`, a Thread and every table keyed on a runtime id. A port is
    /// something Tervin knows about the address it probed.
    pub runtime_id: String,
    /// The row's label when nothing has been observed, and no more than that.
    ///
    /// This is deliberately not a claim about which product is behind the address.
    /// A configured name cannot survive contact with a server that answered:
    /// [`AgentRuntime::discover`] replaces it with the product [`identify`] proved,
    /// or with the address, and this value is what remains when the endpoint said
    /// nothing at all.
    ///
    /// Which is why a built-in on a *contested* port does not carry a product name
    /// here at all, and [`known_local_endpoints`] holds the address instead. "Nothing
    /// answered" is the ordinary outcome for every port on a stock machine, so this
    /// value is the one most readers ever see; four products document `:8080`, and a
    /// row titled with one of them reports that one's absence to a reader who runs
    /// another. A user's own endpoint keeps whatever they called it — that label is
    /// not a guess, and no branch overwrites it while nothing has answered.
    pub display_name: String,
    /// Base URL including the `/v1` prefix.
    pub base_url: String,
    /// Shown when nothing answers.
    pub install_hint: String,
}

/// The endpoints Tervin probes by default.
///
/// Ports are the documented defaults for each, and the id is the port: the display
/// name here is the label a row wears when *nothing answered*, so it names what
/// Tervin went looking for, while the id names the address it looked at.
///
/// ## What earns an address a place here
///
/// Three things, and `every_probed_address_can_say_why_it_is_probed` fails the build
/// without them. An address, which is the product's own documented default port. An
/// install hint, because a row that reports an absence and says nothing about it is
/// a dead end. And a documented reason to look there at all — either a product
/// [`identify`] can prove from the server's own answer, or a candidate list in
/// [`identify::ports_documented_by`], which is where the label below is checked
/// against the port so the two tables cannot drift apart.
///
/// Adding an address is not free, and what it costs is a place in
/// [`crate::registry::discover_snapshot`]'s bounded wave rather than a whole
/// [`PROBE_TIMEOUT`] of its own: a refusal — the ordinary case for a port nobody is
/// serving — costs a loopback round trip, and only an address something holds
/// silently costs the timeout. The bound is what makes the count matter. Every entry
/// added here is one more adapter in a registry the user also adds to, so the number
/// this list can grow to before probes start queueing is `CONCURRENT_PROBES` there,
/// and that constant's reasoning is written against the shipped total.
/// `the_shipped_registry_fits_in_one_wave_of_probes` is what holds the two together —
/// this list grew from four to nine while the bound stayed at twelve, and nothing said
/// so until the arithmetic was done by hand.
///
/// This list is a convenience, not a limit: [`LocalModelRuntime::custom`] accepts
/// any base URL, and [`is_model_endpoint_id`] is what lets an endpoint added that
/// way be recognised as one without being listed here.
pub fn known_local_endpoints() -> Vec<LocalEndpoint> {
    vec![
        LocalEndpoint {
            runtime_id: "local-1234".into(),
            display_name: "LM Studio".into(),
            base_url: "http://127.0.0.1:1234/v1".into(),
            install_hint: "Start LM Studio and enable its local server.".into(),
        },
        LocalEndpoint {
            runtime_id: "local-11434".into(),
            display_name: "Ollama".into(),
            // Ollama serves an OpenAI-compatible surface alongside its own API.
            base_url: "http://127.0.0.1:11434/v1".into(),
            install_hint: "Install Ollama and run `ollama serve`.".into(),
        },
        LocalEndpoint {
            runtime_id: "local-8000".into(),
            display_name: "vLLM".into(),
            base_url: "http://127.0.0.1:8000/v1".into(),
            install_hint: "Start vLLM with `vllm serve <model>`.".into(),
        },
        LocalEndpoint {
            runtime_id: "local-8080".into(),
            // The contested one. LocalAI, `mlx-lm` and Text Generation Inference all
            // document this port too, so they are candidates on this entry rather
            // than three more entries: three adapters probing one address would draw
            // three rows for one server, which is a different untruth from the one
            // the identification table was written to remove. `discover` names the
            // row from what answered when something does.
            //
            // And when nothing does, which is the ordinary case on a machine where
            // none of the four is running: the label here is the address, because a
            // row titled "llama.cpp server — nothing is answering" is one product's
            // absence reported on behalf of four. The hint names all four for the same
            // reason — "start `llama-server`" sends a reader who runs LocalAI to
            // install a program they did not want.
            display_name: "127.0.0.1:8080".into(),
            base_url: "http://127.0.0.1:8080/v1".into(),
            install_hint: "Four servers document this port: start llama.cpp server, \
                           LocalAI, mlx-lm or Text Generation Inference on it and \
                           Tervin will name the row from what answers."
                .into(),
        },
        LocalEndpoint {
            runtime_id: "local-1337".into(),
            display_name: "Jan".into(),
            base_url: "http://127.0.0.1:1337/v1".into(),
            install_hint: "Start Jan and turn on its local API server.".into(),
        },
        LocalEndpoint {
            runtime_id: "local-4891".into(),
            display_name: "GPT4All".into(),
            base_url: "http://127.0.0.1:4891/v1".into(),
            install_hint: "Start GPT4All and enable its local API server in Settings.".into(),
        },
        LocalEndpoint {
            runtime_id: "local-5001".into(),
            display_name: "KoboldCpp".into(),
            base_url: "http://127.0.0.1:5001/v1".into(),
            install_hint: "Start KoboldCpp with a model loaded.".into(),
        },
        LocalEndpoint {
            runtime_id: "local-5000".into(),
            display_name: "text-generation-webui".into(),
            base_url: "http://127.0.0.1:5000/v1".into(),
            // The API is not on by default, so "it is running and Tervin cannot see
            // it" is the likely reading of an absence here.
            install_hint: "Start text-generation-webui with `--api`, which is what \
                           opens this port."
                .into(),
        },
        LocalEndpoint {
            runtime_id: "local-4000".into(),
            display_name: "LiteLLM proxy".into(),
            base_url: "http://127.0.0.1:4000/v1".into(),
            install_hint: "Run `litellm --config <config.yaml>` to start the proxy.".into(),
        },
    ]
}

/// What holds a port by default when it is not a model server at all.
///
/// This is the half of the truth about a port that [`identify::ports_documented_by`]
/// cannot carry: that table answers "which model servers document this port", and
/// for `:5000` on a Mac the useful answer is "none of them is what you are talking
/// to". A row that offered only text-generation-webui there would send someone
/// looking for a model server they never started.
///
/// Keyed on the port rather than kept on [`LocalEndpoint`] so that an address a user
/// typed themselves gets the same sentence as a built-in — the port is the thing
/// that is contested, and it is contested whoever wrote it down.
///
/// Printed on one branch only, [`ProbeOutcome::Undecided`], because that is the only
/// one where the reader is looking at an answer that identified nothing. A model list
/// or a product's own route is evidence and outranks this; a refusal means nothing is
/// there for it to be about.
///
/// Short on purpose. An entry belongs here only for something that holds the port
/// *without being started*: every port in this file is some dev server's favourite
/// on some machine, and listing those would be speculation printed as context.
fn foreign_default_on(port: u16) -> Option<&'static str> {
    match port {
        // macOS Monterey and later bind AirPlay Receiver to :5000 with AirDrop &
        // Handoff on, which is the shipped default, so this is the one port in the
        // table that answers on a machine where no model server was ever installed.
        // Observed on 2026-08-18: `GET /v1/models` there returns 403 with
        // `Server: AirTunes/960.13.1`, which is an answer that identifies nothing.
        5000 => Some(
            "On macOS, port 5000 is AirPlay Receiver's unless it has been turned off in \
             System Settings > General > AirDrop & Handoff. An answer here that does not \
             identify itself is more likely to be that than a model server.",
        ),
        _ => None,
    }
}

/// Whether a runtime id names a model endpoint rather than an agent.
///
/// Both shapes Tervin mints are covered: `local-<port>` is what
/// [`known_local_endpoints`] gives a built-in, and `<slug>-model` is what
/// `agents_add_local_model` gives an endpoint someone adds. Keying on the shape is
/// what makes the two the same kind of thing everywhere the id is read — a written-out
/// list of the built-in product names answered `Unknown` for the user's own endpoint,
/// which cost it both its tier and the instruction files Tervin could have passed it.
///
/// `-acp` is excluded first, and that arm is load-bearing rather than defensive. An
/// ACP agent a user calls "Local helper" is registered as `local-helper-acp`; it is
/// a structured agent that may read instruction files itself, and treating it as an
/// endpoint would inject a file into an agent that has already read it.
///
/// # What this does not cover, and why it is left uncovered
///
/// A `[[endpoint]]` block written into `agents.toml` by hand carries whatever id its
/// author typed, and hand-editing that file is a supported route — `config_watch`
/// watches it and `an_endpoint_added_to_the_file_by_hand_is_registered_without_a_relaunch`
/// covers it. `id = "studio"` satisfies neither shape, so this answers `false` for it.
///
/// The consequence is one word in one panel. [`crate::instructions::readership`] falls
/// through to `Readership::Unknown` for it, so Settings › Instructions says "Tervin does
/// not know whether this runtime reads it" where it could say "Tervin can pass this in".
/// Nothing acts on either: no path in Tervin injects an instruction file, and
/// `Unknown` is the deliberately understated answer.
///
/// The tier used to be a second consequence and no longer is.
/// [`crate::registry::RuntimeRegistry::tier_for`] asks the adapter, and a hand-written
/// endpoint has one — `config_watch` registers it — so `id = "studio"` answers
/// `Tier::Conversational` like every other endpoint. It is the id's spelling that has
/// stopped deciding, which is the whole of what was wrong with the free function that
/// method replaced.
///
/// The two fixes both cost more than that. Normalising the id on the way in renames an
/// identifier its author wrote, in their own file. Keying the family off the
/// `[[endpoint]]` record means `readership` takes it as an argument, and that table is
/// mirrored in `ui/src/components/ProjectInstructions.tsx` against a generated fixture,
/// so it is a signature change in two languages to move one tag from "unknown" to
/// "injectable". Recorded here rather than done, so the next person meets a decision
/// rather than a gap.
pub fn is_model_endpoint_id(runtime_id: &str) -> bool {
    if runtime_id.ends_with("-acp") {
        return false;
    }
    runtime_id.starts_with("local-") || runtime_id.ends_with("-model")
}

/// An OpenAI-compatible model endpoint.
pub struct LocalModelRuntime {
    endpoint: LocalEndpoint,
    /// Sent as a bearer token. Local servers ignore it; remote ones need it.
    api_key: Option<String>,
    /// The variable the key was to be read from, when the endpoint named one.
    ///
    /// Kept beside the value rather than discarded once it has been resolved, because
    /// the interesting case is the one where resolving it produced nothing. Tervin
    /// stores names and reads values from the environment it was launched in, and
    /// `launchd` hands a `.app` opened from Finder none of the user's environment — so
    /// a variable that is set in the login shell is *absent* on the most ordinary
    /// launch there is. Without this the request went out with no `Authorization`
    /// header, the server answered 401, and the row said Tervin could not establish
    /// what was there. It could: the variable the user named is not set.
    api_key_env: Option<String>,
    client: reqwest::Client,
    /// Choices reuse the existing probe; opening a composer sends no request. The list and
    /// why there is none are one value: see [`crate::runtime::Models`].
    observed_models: Mutex<crate::runtime::Models<String>>,
}

impl LocalModelRuntime {
    pub fn new(endpoint: LocalEndpoint) -> Self {
        Self {
            endpoint,
            api_key: None,
            api_key_env: None,
            client: endpoint_client(),
            observed_models: Mutex::new(crate::runtime::Models::new()),
        }
    }

    /// Any endpoint speaking the same dialect, local or remote.
    pub fn custom(
        runtime_id: impl Into<String>,
        display_name: impl Into<String>,
        base_url: impl Into<String>,
    ) -> Self {
        Self::new(LocalEndpoint {
            runtime_id: runtime_id.into(),
            display_name: display_name.into(),
            base_url: normalise_base_url(&base_url.into()),
            install_hint: String::new(),
        })
    }

    pub fn with_api_key(mut self, key: Option<String>) -> Self {
        self.api_key = key.filter(|k| !k.trim().is_empty());
        self
    }

    /// Read the key out of the environment variable the endpoint names.
    ///
    /// The one resolution, so that what `discover` reports and what `authorized` sends
    /// cannot be two different answers. Both callers reached for `std::env::var(name)
    /// .ok()` and dropped the failure on the floor; the name is kept here instead, and
    /// [`Self::key_variable_is_unset`] is what turns it into something a reader sees.
    ///
    /// An unset variable is not an error and does not refuse anything. Most local
    /// servers want no key at all, and a request without an `Authorization` header is
    /// better than one with an empty one — the endpoint is still usable, and the row
    /// says what was and was not found.
    pub fn with_api_key_from_env(mut self, name: Option<String>) -> Self {
        let name = name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
        self.api_key = name
            .as_deref()
            .and_then(|n| std::env::var(n).ok())
            .filter(|k| !k.trim().is_empty());
        self.api_key_env = name;
        self
    }

    /// The name of a key variable that was named and resolved to nothing.
    ///
    /// `None` covers both "no variable was named" and "it had a value", which are the
    /// two states with nothing to report.
    pub fn key_variable_is_unset(&self) -> Option<&str> {
        match (&self.api_key_env, &self.api_key) {
            (Some(name), None) => Some(name.as_str()),
            _ => None,
        }
    }

    pub fn endpoint(&self) -> &LocalEndpoint {
        &self.endpoint
    }

    /// The port's own caveat, for a row where something answered and said nothing.
    ///
    /// One branch reaches this: [`ProbeOutcome::Undecided`]. A product that named
    /// itself is evidence and [`foreign_default_on`] is not; so is a model list, and
    /// a refusal means nothing holds the port for the caveat to be about. Undecided
    /// is the only outcome where a reader is looking at an answer that identifies
    /// nothing, which is what AirPlay Receiver's 403 is.
    fn foreign_default_note(&self) -> Option<String> {
        identify::port_of(&self.endpoint.base_url)
            .and_then(foreign_default_on)
            .map(str::to_string)
    }

    /// What a model endpoint can and cannot do, stated plainly.
    fn static_capabilities() -> Capabilities {
        // One reason, used for everything that needs the ability to act.
        let cannot_act = || {
            CapabilityLevel::unsupported(
                "This is a model endpoint, not an agent: it answers, and cannot run \
                 commands, edit files, or use tools.",
            )
        };
        Capabilities {
            tier: Tier::Conversational,
            plan_mode: cannot_act(),
            resume: CapabilityLevel::unsupported(
                "The conversation lives in Tervin, not on the server, so there is no \
                 session to resume; reopening the Thread keeps its history.",
            ),
            fork: CapabilityLevel::unsupported(
                "This is a model endpoint, not an agent: it edits no files, so there is nothing \
                 for a second worktree to hold. Start another Thread.",
            ),
            compact: CapabilityLevel::unsupported(
                "A model endpoint has no command that shortens a conversation, and Tervin does not write a \
                summary for it. Start another Thread.",
            ),
            hold: CapabilityLevel::unsupported(
                "This is a model endpoint: an answer it is giving ends when Tervin closes. Ask \
                 again when you open Tervin.",
            ),
            tool_events: cannot_act(),
            file_edits: cannot_act(),
            native_permission_bridge: CapabilityLevel::unsupported(
                "Nothing to gate: this runtime cannot take an action.",
            ),
            mcp: cannot_act(),
            hooks: cannot_act(),
            subagents: cannot_act(),
            // Seen from Ollama with qwen3.8 on 2026-12-31. The format promises no such field,
            // so whether a given server and model send one is only known when they do.
            reasoning_text: CapabilityLevel::partial(
                "Shown when the server sends the model's reasoning apart from its answer, as \
                 Ollama does. A server that does not leaves nothing to show.",
            ),
            image_input: CapabilityLevel::unsupported(
                "Tervin sends this endpoint text only. Name the file's path in the prompt instead.",
            ),
            cost_reporting: CapabilityLevel::partial(
                "Token counts are reported when the endpoint returns them. There is no \
                 price for a model running on your own machine.",
            ),
            // The point of the adapter: pick from what the server actually has. Observed:
            // `discovery_reports_the_models_the_server_actually_has` (tests/local_model.rs),
            // against a hand-written HTTP server, since the choice is Tervin's request.
            model_selection: CapabilityLevel::Supported,
            remote_execution: CapabilityLevel::unsupported(
                "Runs wherever the endpoint is. Tervin does not execute anything for it.",
            ),
            // Observed: `the_conversation_is_carried_because_the_server_keeps_nothing`.
            multi_turn: CapabilityLevel::Supported,
            // Not a server limit — a correctness one. The conversation is assembled
            // here, and the assistant reply only joins it once the stream ends, so a
            // turn started mid-answer would be sent a conversation missing the answer
            // it is replying to.
            concurrent_turns: CapabilityLevel::unsupported(
                "One request at a time. A prompt sent while the model is still answering \
                 is refused rather than queued, because the conversation Tervin sends \
                 would be missing the reply that has not finished arriving. Interrupt \
                 it, or start a second Thread.",
            ),
            steer: CapabilityLevel::unsupported(
                "An endpoint answers one request at a time and cannot take more input into \
                 an answer in progress. Interrupt it and send the prompt as the next turn.",
            ),
            channel_relay: CapabilityLevel::unsupported(
                "An endpoint cannot act, so it asks nothing that could be relayed to a channel.",
            ),
            skills: CapabilityLevel::unsupported(
                "An endpoint answers and cannot act, so it loads no skill. Launch an agent to use one.",
            ),
            // Observed: `interrupting_mid_stream_is_not_reported_as_a_failure`.
            interrupt: CapabilityLevel::Supported,
        }
    }

    fn url(&self, path: &str) -> String {
        format!("{}/{}", self.endpoint.base_url.trim_end_matches('/'), path)
    }

    fn authorized(&self, builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        match &self.api_key {
            Some(key) => builder.bearer_auth(key),
            None => builder,
        }
    }

    /// Ask the endpoint what it has, and keep the two ways of failing apart.
    ///
    /// [`models`](Self::models) flattens both into one error, which is right for a
    /// caller about to send a prompt and wrong for [`discover`](AgentRuntime::discover):
    /// there, "nothing is listening" and "Tervin could not tell" are different things
    /// to put in front of a user, and only one of them was observed.
    pub async fn probe(&self) -> ProbeOutcome {
        use crate::runtime::ModelList;
        // A failed refresh must not keep offering the previous server's catalogue: the
        // list is cleared and said to be being read in one write, and of two refreshes
        // the one started last is kept. No lock is held across the request.
        let generation = self.observed_models.lock().begin();
        let outcome = self.ask_for_models().await;
        let list = match &outcome {
            ProbeOutcome::Answered(models) => ModelList::Read(models.clone()),
            ProbeOutcome::Refused => ModelList::Failed(self.refused_sentence()),
            ProbeOutcome::Undecided(reason) => ModelList::Failed(self.undecided_sentence(reason)),
        };
        self.observed_models.lock().finish(generation, list);
        outcome
    }

    /// How every string a person reads names this endpoint: see [`identify::display_origin`].
    fn shown(&self) -> String {
        identify::display_origin(&self.endpoint.base_url)
    }

    fn refused_sentence(&self) -> String {
        format!("Nothing is answering at {}.", self.shown())
    }

    fn undecided_sentence(&self, reason: &str) -> String {
        format!("Could not establish what is at {}: {reason}", self.shown())
    }

    async fn ask_for_models(&self) -> ProbeOutcome {
        let ask = self
            .authorized(self.client.get(self.url("models")))
            .timeout(PROBE_TIMEOUT);
        let sent = listed::send_as_the_environment_says(Feature::ModelEndpoint, ask).await;
        let mut response = match sent {
            Ok(response) => response,
            Err(e) if is_refusal(&e) => return ProbeOutcome::Refused,
            Err(e) if e.is_redirect() => return self.undecided(REDIRECTED.to_string()),
            // Scrubbed here rather than where it is drawn, because this string leaves
            // through more than one door: `discover` writes it into a note, and
            // `models` turns it into a `RuntimeError` a Thread reports. `reqwest`
            // writes the request URL into its own message with the credentials still
            // in it, and the endpoint may well have been configured with some. Without
            // its URL first, because a key can sit in the path or the query as well.
            Err(e) => return self.undecided(e.without_url().to_string()),
        };

        if !response.status().is_success() {
            // Something is there — it answered with a status — so this is not an
            // absence, however unhelpful the answer was.
            return self.undecided(format!("{} returned {}", self.shown(), response.status()));
        }

        let body = match listed::body(&mut response).await {
            Ok(body) => body,
            Err(e) => return self.undecided(e.without_url().to_string()),
        };
        match serde_json::from_slice::<Value>(&body) {
            Ok(body) => ProbeOutcome::Answered(parse_model_list(&body)),
            // What `Response::json` said of it, before the body was counted here.
            Err(_) => self.undecided("error decoding response body".to_string()),
        }
    }

    /// An undecided outcome carrying a reason nobody's password is in.
    fn undecided(&self, reason: String) -> ProbeOutcome {
        ProbeOutcome::Undecided(identify::without_credentials(&reason))
    }

    /// The models the server actually has.
    pub async fn models(&self) -> Result<Vec<String>> {
        match self.probe().await {
            ProbeOutcome::Answered(models) => Ok(models),
            ProbeOutcome::Refused => Err(RuntimeError::Protocol(format!(
                "nothing is listening at {}",
                self.shown()
            ))),
            ProbeOutcome::Undecided(reason) => Err(RuntimeError::Protocol(reason)),
        }
    }
}

/// What a probe of `/v1/models` established.
///
/// Three outcomes rather than two, because the two ways of failing are different
/// claims about the machine. Collapsing them is what made every port nobody runs
/// appear in Settings as a server that had been found and then failed.
#[derive(Debug)]
pub enum ProbeOutcome {
    /// The endpoint answered. The list may be empty: a server with nothing loaded is
    /// still running, and saying otherwise would be the same untruth pointed the
    /// other way.
    Answered(Vec<String>),
    /// The connection was refused, which *establishes* that no process holds the
    /// port. This is the only outcome that lets Tervin report an absence.
    Refused,
    /// Nothing was established, and the string says why. A timeout, a name that would
    /// not resolve, a status Tervin did not expect: the endpoint may well be there.
    Undecided(String),
}

impl From<&ProbeOutcome> for crate::runtime::Presence {
    fn from(outcome: &ProbeOutcome) -> Self {
        use crate::runtime::Presence;
        match outcome {
            // Whatever the list holds: `available` is what says whether a model is loaded.
            ProbeOutcome::Answered(_) => Presence::Observed,
            ProbeOutcome::Refused => Presence::Absent,
            ProbeOutcome::Undecided(reason) => Presence::Unproven {
                reason: reason.clone(),
            },
        }
    }
}

/// Whether a transport failure established that nothing is listening.
///
/// Only a refusal does. The host's network stack answered, and its answer was that no
/// process holds that port — an observation, and the one thing that earns leaving an
/// endpoint out of a survey rather than reporting it as broken. A timeout, a DNS
/// failure or a TLS error each leave the question open: the server may be there and
/// slow, or the name may resolve on a network this machine is not on. Reporting
/// either of those as an absence would be a guess.
///
/// The kind is read off the `io::Error` at the bottom of the chain rather than from
/// `reqwest::Error::is_connect`, which is also true of a name that would not resolve.
pub(crate) fn is_refusal(err: &reqwest::Error) -> bool {
    let mut source: Option<&(dyn std::error::Error + 'static)> = Some(err);
    while let Some(e) = source {
        if let Some(io) = e.downcast_ref::<std::io::Error>() {
            return io.kind() == std::io::ErrorKind::ConnectionRefused;
        }
        source = e.source();
    }
    false
}

/// Pull model ids out of a `/v1/models` response.
///
/// Tolerant on purpose: the shape is `{"data":[{"id":...}]}` everywhere that matters,
/// but a server returning a bare array should not make Tervin report no models.
pub fn parse_model_list(body: &Value) -> Vec<String> {
    let items = body
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| body.as_array());
    items
        .map(|list| {
            list.iter()
                .filter_map(|m| {
                    m.get("id")
                        .and_then(Value::as_str)
                        .or_else(|| m.get("name").and_then(Value::as_str))
                        .or_else(|| m.as_str())
                        .map(String::from)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Accept a base URL written the way a person would, with or without `/v1`.
pub fn normalise_base_url(input: &str) -> String {
    let trimmed = input.trim().trim_end_matches('/');
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        // A bare `localhost:1234` is what someone types; http is the only sensible
        // reading for a loopback address.
        format!("http://{trimmed}")
    };
    if with_scheme.ends_with("/v1") {
        with_scheme
    } else {
        format!("{with_scheme}/v1")
    }
}

#[async_trait]
impl AgentRuntime for LocalModelRuntime {
    fn runtime_id(&self) -> &str {
        &self.endpoint.runtime_id
    }

    fn identity(&self) -> AgentIdentity {
        // Not named from evidence, and it cannot be: this is sync, so nothing has
        // been observed by the time it is called. It carries the configured label,
        // which is the user's own name for the endpoint on every path that reaches
        // here — a Thread is titled with what its owner called the thing, while the
        // discovery row reports what answered at the address.
        AgentIdentity::new(
            self.endpoint.runtime_id.clone(),
            self.endpoint.display_name.clone(),
            Tier::Conversational,
        )
    }

    async fn discover(&self) -> Discovery {
        let mut notes = Vec::new();
        // Everything on this row that a person reads names the endpoint by this, and
        // never by `endpoint.base_url` itself. `normalise_base_url` accepts
        // `https://svc:s3cr3t@models.corp/v1` unchanged, so the configured string is
        // the one place a bearer token can be sitting in plain sight, and Settings
        // draws these notes verbatim under the row.
        let shown = self.shown();
        // `path` is load-bearing rather than decorative, which is why it is decided
        // here alongside `available` instead of being filled in below: the two are one
        // answer about one endpoint, and a path is the claim that something really is
        // at that address. Filling it in from the configured base URL made every
        // endpoint nobody is running look like a server that had been reached and had
        // then failed, which is why the refused branch below carries no address at all.
        let address = || Some(shown.clone());
        let outcome = self.probe().await;

        // Identification runs only against an endpoint that has already answered
        // `/v1/models`. Nothing is sent to a port that has not proved it speaks the
        // dialect, and a refusal or a timeout ends the exchange where it stands.
        // Taken before the match below consumes the outcome.
        let presence = crate::runtime::Presence::from(&outcome);
        let answered = matches!(outcome, ProbeOutcome::Answered(_));
        let listed = match &outcome {
            ProbeOutcome::Answered(models) => models.len(),
            ProbeOutcome::Refused | ProbeOutcome::Undecided(_) => 0,
        };
        let identified = if answered {
            identify::identify(&self.client, &self.endpoint.base_url, PROBE_TIMEOUT).await
        } else {
            None
        };
        // After identification, which is this row's last request.
        let checked_at = crate::runtime::checked_now();

        let (available, version, path) = match outcome {
            ProbeOutcome::Answered(models) if !models.is_empty() => {
                notes.push(format!(
                    "{} model(s) loaded: {}",
                    models.len(),
                    models
                        .iter()
                        .take(4)
                        .cloned()
                        .collect::<Vec<_>>()
                        .join(", ")
                ));
                // The first model's name is more useful here than a server version,
                // which most of these do not report.
                (true, models.first().cloned(), address())
            }
            ProbeOutcome::Answered(_) => {
                notes.push(NO_MODEL_LOADED.to_string());
                (false, None, address())
            }
            ProbeOutcome::Refused => {
                notes.push(self.refused_sentence());
                if !self.endpoint.install_hint.is_empty() {
                    notes.push(self.endpoint.install_hint.clone());
                }
                (false, None, None)
            }
            ProbeOutcome::Undecided(reason) => {
                // No install hint here: it would be advice to start a server that may
                // already be running, which is the guess this branch exists to avoid.
                notes.push(self.undecided_sentence(&reason));
                // This is the branch AirPlay Receiver lands in — it answers, and its
                // answer says nothing — so it is where the port's own caveat is worth
                // most.
                notes.extend(self.foreign_default_note());
                (false, None, address())
            }
        };

        // The row is named by what answered, not by what usually holds the port.
        // llama.cpp's server, LocalAI, `mlx-lm` and Text Generation Inference all
        // document `:8080`, so printing one of their names because something replied
        // there is a guess in the one panel whose job is to report what is present.
        let display_name = match &identified {
            Some(found) => {
                notes.push(format!(
                    "Identified as {} by its answer to {}. The name is from that answer, \
                     not from the port.",
                    found.product, found.route
                ));
                found.product.to_string()
            }
            None if answered => {
                // The fallback is the scrubbed URL and never the configured one: a
                // string `authority_of` could not parse is exactly the one nobody has
                // established the shape of, which is not the moment to print it raw.
                let authority = identify::authority_of(&self.endpoint.base_url)
                    .unwrap_or_else(|| shown.clone());
                notes.push(format!(
                    "Something OpenAI-compatible answered on {authority}, and nothing it \
                     returned said which server it is."
                ));
                if let Some(port) = identify::port_of(&self.endpoint.base_url) {
                    let candidates = identify::ports_documented_by(port);
                    // Two sentences rather than one with a plural in it: "which of
                    // them" reads as a list where there is one name, and the reader
                    // is being told how much Tervin does not know.
                    match candidates.len() {
                        0 => {}
                        1 => notes.push(format!(
                            "Port {port} is {}'s documented default, and that is the whole \
                             of the reason to think so; nothing in the reply confirmed it.",
                            candidates[0]
                        )),
                        _ => notes.push(format!(
                            "Port {port} is a documented default for {}. Tervin did not \
                             establish which of them, if any, is answering here.",
                            candidates.join(", ")
                        )),
                    }
                }
                // No port caveat here, and that is a deliberate omission rather than
                // an oversight: a 200 with a model list in it is a model server by
                // any reading, so "this is more likely to be AirPlay" would be false
                // on the one branch where the server has already proved otherwise.
                format!("OpenAI-compatible endpoint on {authority}")
            }
            // Nothing answered, so there is no evidence to name the row from in
            // either direction. The configured label stays: it says which endpoint
            // Tervin looked at, and the note above already says what it found there.
            None => self.endpoint.display_name.clone(),
        };

        // Before the closing sentence about what an endpoint is for, because it is a
        // fact about *this* endpoint and the one above it may be an unexplained 401.
        // Reported on every outcome, including the one where the server answered: a
        // key that was meant to be sent and was not is worth saying either way.
        if let Some(name) = self.key_variable_is_unset() {
            notes.push(format!(
                "{name} is not set in the environment Tervin was launched in, so requests \
                 to this endpoint carry no key. Tervin stores the variable's name and \
                 never its value; an app opened from Finder is given none of a login \
                 shell's environment, so exporting it there and relaunching from a \
                 terminal is what makes it visible."
            ));
        }

        notes.push(
            "Answers questions about your workspace and carries context between agents. \
             It cannot run commands or edit files."
                .to_string(),
        );

        let endpoint = crate::runtime::EndpointObservation {
            models: listed,
            product: identified.as_ref().map(|found| found.product.to_string()),
            unset_key_variable: self.key_variable_is_unset().map(str::to_string),
        };

        Discovery {
            presence,
            checked_at,
            runtime_id: self.endpoint.runtime_id.clone(),
            display_name,
            available,
            version,
            path,
            notes,
            capabilities: Self::static_capabilities(),
            endpoint: Some(endpoint),
        }
    }

    fn capabilities(&self) -> Capabilities {
        Self::static_capabilities()
    }

    fn launch_options(&self) -> LaunchOptions {
        use crate::runtime::ModelList;
        let shown = self.shown();
        // One lock, so the list and the sentence are from the same moment.
        let (observed, models_absent) = match &self.observed_models.lock().list {
            ModelList::NotRead => (
                Vec::new(),
                Some(
                    "This endpoint's models are read during discovery, which has not run yet."
                        .to_string(),
                ),
            ),
            ModelList::Reading => (
                Vec::new(),
                Some("This endpoint's models are being read.".to_string()),
            ),
            ModelList::Read(list) if list.is_empty() => {
                (Vec::new(), Some(NO_MODEL_LOADED.to_string()))
            }
            ModelList::Read(list) => (list.clone(), None),
            ModelList::Failed(sentence) => (Vec::new(), Some(sentence.clone())),
        };
        let mut models: Vec<_> = observed
            .iter()
            .map(|model| LaunchChoice::new(model, model).with_note(&shown))
            .collect();
        if !models.is_empty() {
            // The empty value clears an override; it is not an enumerated model.
            models.insert(
                0,
                LaunchChoice::new("", "Profile default").with_note(&shown),
            );
        }
        LaunchOptions {
            models,
            models_absent,
            token_limit: CapabilityLevel::unsupported(
                "A local model takes no actions, so a token limit never stops it.",
            ),
            ..LaunchOptions::default()
        }
    }

    async fn launch(&self, config: LaunchConfig) -> Result<LaunchedSession> {
        // Keep the request stable across turns. The endpoint's response decides
        // which model the session can report.
        let model = match config.model.clone() {
            Some(model) => model,
            None => self.models().await?.into_iter().next().ok_or_else(|| {
                RuntimeError::Protocol(
                    "the endpoint has no model loaded, so there is nothing to ask".into(),
                )
            })?,
        };

        let (events_tx, events_rx) = mpsc::unbounded_channel();
        let identity = self.identity();

        let shared = Arc::new(Shared {
            identity: identity.clone(),
            thread_id: config.thread_id.clone(),
            cwd: config.cwd.clone(),
            project: std::path::Path::new(&config.cwd)
                .file_name()
                .and_then(|s| s.to_str())
                .map(String::from),
            model: model.clone(),
            history: Mutex::new(Vec::new()),
            state: Mutex::new(ThreadState::Starting),
            cost: Mutex::new(CostSnapshot::default()),
            diagnostics: Mutex::new(Vec::new()),
            turn_active: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
            cancel: tokio::sync::Notify::new(),
            running: AtomicBool::new(true),
            events: events_tx,
        });

        shared.emit(vec![shared.event(
            format!("Session started · {model}"),
            EventPayload::ThreadStarted {
                tier: Tier::Conversational,
                task_title: config.task_title.clone(),
                // The conversation lives in Tervin, so there is nothing on the
                // server to resume.
                resume_id: None,
            },
        )]);
        shared.transition(ThreadState::AwaitingInput);

        let session = LocalSession {
            shared: shared.clone(),
            client: self.client.clone(),
            url: self.url("chat/completions"),
            api_key: self.api_key.clone(),
        };

        if let Some(prompt) = config.prompt.clone() {
            session
                .send_input(prompt, config.attachments.clone())
                .await?;
        }

        Ok(LaunchedSession {
            session: Box::new(session),
            events: events_rx,
        })
    }

    async fn resume(&self, _resume_id: &str, _config: LaunchConfig) -> Result<LaunchedSession> {
        Err(RuntimeError::Unsupported {
            runtime: self.endpoint.runtime_id.clone(),
            feature: "resuming (the conversation is kept by Tervin, not the server)".into(),
        })
    }
}

/// One message in the conversation.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct ChatMessage {
    role: String,
    content: String,
}

struct Shared {
    identity: AgentIdentity,
    thread_id: ThreadId,
    cwd: String,
    project: Option<String>,
    model: String,
    /// The whole conversation. Held here because the server keeps nothing.
    history: Mutex<Vec<ChatMessage>>,
    state: Mutex<ThreadState>,
    cost: Mutex<CostSnapshot>,
    diagnostics: Mutex<Vec<RuntimeDiagnostic>>,
    turn_active: AtomicBool,
    cancelled: AtomicBool,
    /// Wakes the turn when it is cancelled.
    ///
    /// A flag alone is not enough: the stream loop only sees a flag when a chunk
    /// arrives, and a model that has gone quiet — a slow first token, which local
    /// models do constantly — would never be interrupted at all.
    cancel: tokio::sync::Notify,
    running: AtomicBool,
    events: mpsc::UnboundedSender<TervinEvent>,
}

impl Shared {
    fn event(&self, summary: impl Into<String>, payload: EventPayload) -> TervinEvent {
        TervinEvent::new(self.identity.clone(), summary, payload)
            .with_thread(self.thread_id.clone())
            .with_location(self.project.clone(), Some(self.cwd.clone()))
    }

    fn emit(&self, events: Vec<TervinEvent>) {
        for event in events {
            let _ = self.events.send(event);
        }
    }

    fn transition(&self, next: ThreadState) {
        let changed = {
            let mut state = self.state.lock();
            if *state == next {
                false
            } else {
                *state = next;
                true
            }
        };
        if changed {
            self.emit(vec![
                self.event(next.label(), EventPayload::ThreadState { state: next })
            ]);
        }
    }

    fn note(&self, severity: tervin_core::events::Severity, message: impl Into<String>) {
        self.diagnostics.lock().push(RuntimeDiagnostic {
            severity,
            message: message.into(),
            at: tervin_core::now(),
        });
    }
}

/// A conversation with a model endpoint.
pub struct LocalSession {
    shared: Arc<Shared>,
    client: reqwest::Client,
    url: String,
    api_key: Option<String>,
}

#[async_trait]
impl AgentSession for LocalSession {
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        if !self.shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        if (attachments.iter()).any(|a| matches!(a, Attachment::Image { .. })) {
            return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                runtime: "a local endpoint".into(),
                feature: "an image attachment: Tervin sends it text only. Name the file's path in \
                          the prompt instead"
                    .into(),
            }));
        }
        if self
            .shared
            .turn_active
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "the model is still answering; interrupt it first".into(),
            )));
        }
        self.shared.cancelled.store(false, Ordering::SeqCst);
        // A new turn may be routed differently; only its answer can name its model.
        // Nor may the last turn's counts stand for a turn whose server reports none (#914).
        *self.shared.cost.lock() = CostSnapshot {
            token_scope: Some(TokenScope::Turn),
            ..CostSnapshot::default()
        };

        // Attachments become visible prompt text. Nothing implicit is sent: a local
        // endpoint feels safe enough that including scrollback would be tempting,
        // and it is exactly as forbidden here as anywhere else.
        let mut turn = String::new();
        let mut kinds = Vec::new();
        for attachment in &attachments {
            kinds.push(attachment.describe());
            if let Some(text) = attachment.to_prompt_text() {
                turn.push_str(&text);
                turn.push_str("\n\n");
            }
        }
        turn.push_str(&content);

        let mut events = Vec::new();
        if !kinds.is_empty() {
            events.push(self.shared.event(
                format!("Attached {} item(s)", kinds.len()),
                EventPayload::ContextAttached {
                    description: kinds.join(", "),
                    kinds,
                },
            ));
        }
        events.push(self.shared.event(
            first_line(&content, 120),
            EventPayload::UserPrompted {
                text: content,
                attached: None,
            },
        ));
        let prompt_event = crate::runtime::prompted(&events).ok_or_else(|| {
            RuntimeError::not_sent(RuntimeError::Protocol("no prompt event".into()))
        })?;
        self.shared.emit(events);

        self.shared.history.lock().push(ChatMessage {
            role: "user".into(),
            content: turn,
        });
        self.shared.transition(ThreadState::Understanding);

        let shared = self.shared.clone();
        let client = self.client.clone();
        let url = self.url.clone();
        let api_key = self.api_key.clone();

        // Answered off-thread so the call returns as soon as the turn is queued. reqwest says
        // a request was taken only when the response headers arrive, and waiting for them
        // would tie every send to how long the server takes to start answering, so this
        // returns `handed_over: false`: queued, not yet handed to the server.
        tokio::spawn(async move {
            // Raced against cancellation so an interrupt lands even while waiting for
            // the first byte, not only between chunks.
            let result = tokio::select! {
                result = stream_turn(&client, &url, api_key.as_deref(), &shared) => result,
                _ = shared.cancel.notified() => {
                    Err(RuntimeError::Protocol("cancelled".into()))
                }
            };
            shared.turn_active.store(false, Ordering::SeqCst);

            match result {
                Ok(()) => {}
                Err(e) if shared.cancelled.load(Ordering::SeqCst) => {
                    // Interrupting is not a failure.
                    let _ = e;
                    *shared.state.lock() = ThreadState::Interrupted;
                    shared.emit(vec![shared.event(
                        "Interrupted",
                        EventPayload::ThreadFailed {
                            reason: "Stopped from Tervin.".into(),
                            recoverable: Some(true),
                        },
                    )]);
                }
                Err(e) => {
                    shared.note(tervin_core::events::Severity::Error, e.to_string());
                    *shared.state.lock() = ThreadState::Failed;
                    shared.emit(vec![shared.event(
                        format!("Failed: {e}"),
                        EventPayload::ThreadFailed {
                            reason: e.to_string(),
                            recoverable: Some(true),
                        },
                    )]);
                }
            }
        });

        Ok(Sent {
            prompt_event,
            handed_over: false,
        })
    }

    async fn interrupt(&self) -> Result<()> {
        // The flag classifies what happened; the notify actually stops it. Dropping
        // the response closes the connection, which is the only way to stop a server
        // that is mid-generation.
        self.shared.cancelled.store(true, Ordering::SeqCst);
        // `notify_one` rather than `notify_waiters`: it stores a permit, so an
        // interrupt that arrives before the turn starts waiting is not lost.
        self.shared.cancel.notify_one();
        Ok(())
    }

    async fn set_permission_mode(&self, _mode: &str) -> Result<()> {
        Err(RuntimeError::Unsupported {
            runtime: self.shared.identity.runtime_id.clone(),
            feature: "permission modes (there is nothing for this runtime to permit)".into(),
        })
    }

    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata {
            resume_id: None,
            model: self.shared.cost.lock().model.clone(),
            permission_mode: None,
            reported_mode: None,
            runtime_version: None,
            tools: Vec::new(),
            mcp_servers: Vec::new(),
            slash_commands: Vec::new(),
            hook_runs: Vec::new(),
            tervin_hook_events: Vec::new(),
            plugins: Vec::new(),
            skills: Vec::new(),
            workspace_trusted: None,
            modes: Vec::<SessionMode>::new(),
            instruction_sources: Vec::new(),
            cwd: Some(self.shared.cwd.clone()),
            protocol: None,
        }
    }

    fn permissions(&self) -> PermissionState {
        PermissionState {
            mode: "none".into(),
            // Not a gate, and not a gap: there is no action to intercept.
            tervin_can_intercept: false,
            explanation: "This runtime only answers: it cannot run commands or change \
                          files, so there is nothing to approve."
                .into(),
            denials: Vec::new(),
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        self.shared.diagnostics.lock().clone()
    }

    fn capabilities(&self) -> Capabilities {
        LocalModelRuntime::static_capabilities()
    }

    fn is_running(&self) -> bool {
        self.shared.running.load(Ordering::SeqCst)
    }

    /// The same flag `send_input` refuses on. The conversation is assembled here, so a
    /// prompt sent mid-answer would be sent a history missing the reply it answers.
    fn turn_active(&self) -> bool {
        self.shared.turn_active.load(Ordering::SeqCst)
    }

    async fn shutdown(&self) -> Result<()> {
        self.shared.cancelled.store(true, Ordering::SeqCst);
        self.shared.cancel.notify_one();
        self.shared.running.store(false, Ordering::SeqCst);
        Ok(())
    }
}

/// Send the conversation and stream the reply.
async fn stream_turn(
    client: &reqwest::Client,
    url: &str,
    api_key: Option<&str>,
    shared: &Arc<Shared>,
) -> Result<()> {
    let body = json!({
        "model": shared.model,
        "messages": shared.history.lock().clone(),
        "stream": true,
        // Ask for token counts. Servers that do not support it ignore the field.
        "stream_options": { "include_usage": true },
    });

    let mut request = client.post(url).json(&body);
    if let Some(key) = api_key {
        request = request.bearer_auth(key);
    }

    // By its origin and without `reqwest`'s own URL: a configured address can hold a key.
    let shown = identify::display_origin(url);
    let failed = |e: reqwest::Error| {
        RuntimeError::Protocol(describe_transport_error(&e.without_url(), &shown))
    };
    let mut response = listed::send_as_the_environment_says(Feature::ModelEndpoint, request)
        .await
        .map_err(failed)?;

    if !response.status().is_success() {
        let status = response.status();
        // The body usually says what was actually wrong — a missing model, an
        // unsupported field — and a bare status code would waste that.
        let detail = listed::body(&mut response).await.unwrap_or_default();
        let detail = String::from_utf8_lossy(&detail);
        return Err(RuntimeError::Protocol(format!(
            "{status}{}",
            first_line(&detail, 300)
                .is_empty()
                .then(String::new)
                .unwrap_or_else(|| format!(": {}", first_line(&detail, 300)))
        )));
    }

    shared.transition(ThreadState::Understanding);

    // Bytes and not text: a chunk can end inside a letter.
    let mut buffer: Vec<u8> = Vec::new();
    let mut reply = String::new();
    // Apart from the reply: it is not what the model answered, and is never sent back to it.
    let mut reasoning = String::new();
    let mut truncated = false;

    'answer: while let Some(chunk) = listed::chunk(&mut response).await.transpose() {
        if shared.cancelled.load(Ordering::SeqCst) {
            return Err(RuntimeError::Protocol("cancelled".into()));
        }
        buffer.extend_from_slice(&chunk.map_err(failed)?);

        // Server-sent events: one event per blank-line-terminated block, but every
        // implementation here emits exactly one `data:` line per event, so splitting
        // on newlines is enough and avoids buffering a whole event.
        while let Some(newline) = buffer.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = buffer.drain(..=newline).collect();
            let line = String::from_utf8_lossy(&line);
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let Some(payload) = line.strip_prefix("data:") else {
                continue;
            };
            let payload = payload.trim();
            // The answer is whole, and a server may keep the connection open after it.
            if payload == "[DONE]" {
                break 'answer;
            }
            let Ok(value) = serde_json::from_str::<Value>(payload) else {
                continue;
            };

            if let Some(model) = value
                .get("model")
                .and_then(Value::as_str)
                .filter(|model| !model.trim().is_empty())
            {
                shared.cost.lock().model = Some(model.to_string());
            }

            if let Some(usage) = value.get("usage").filter(|u| !u.is_null()) {
                let mut cost = shared.cost.lock();
                cost.input_tokens = usage.get("prompt_tokens").and_then(Value::as_u64);
                cost.output_tokens = usage.get("completion_tokens").and_then(Value::as_u64);
                // No `total_cost_usd`: a model on your own machine has no price, and
                // inventing one would be worse than leaving it blank.
            }

            let Some(delta) = value.pointer("/choices/0/delta") else {
                continue;
            };
            let said = |field: &str| delta.get(field).and_then(Value::as_str);
            // `reasoning` is Ollama's name for it and `reasoning_content` llama.cpp's. One of
            // them, because a server that sends both sends the same words twice.
            let thought = said("reasoning").or_else(|| said("reasoning_content"));
            for (part, text) in [(&mut reasoning, thought), (&mut reply, said("content"))] {
                let text = text.unwrap_or_default();
                if part.len() + text.len() > MAX_REPLY_BYTES {
                    truncated = true;
                } else {
                    part.push_str(text);
                }
            }
        }
    }

    if truncated {
        shared.note(
            tervin_core::events::Severity::Warning,
            format!(
                "The reply or its reasoning exceeded {} MB and was truncated.",
                MAX_REPLY_BYTES / (1024 * 1024)
            ),
        );
    }

    let reasoning = reasoning.trim().to_string();
    if !reasoning.is_empty() {
        shared.emit(vec![shared.event(
            first_line(&reasoning, 120),
            EventPayload::AgentMessage {
                text: reasoning,
                is_reasoning: true,
                parent_tool_use_id: None,
            },
        )]);
    }

    let trimmed = reply.trim().to_string();
    if !trimmed.is_empty() {
        shared.history.lock().push(ChatMessage {
            role: "assistant".into(),
            content: trimmed.clone(),
        });
        shared.emit(vec![shared.event(
            first_line(&trimmed, 120),
            EventPayload::AgentMessage {
                text: trimmed,
                is_reasoning: false,
                parent_tool_use_id: None,
            },
        )]);
    }

    let cost = shared.cost.lock().clone();
    *shared.state.lock() = ThreadState::AwaitingInput;
    shared.emit(vec![
        shared.event("Answered", EventPayload::CostUpdated { snapshot: cost }),
        shared.event(
            ThreadState::AwaitingInput.label(),
            EventPayload::ThreadState {
                state: ThreadState::AwaitingInput,
            },
        ),
    ]);
    Ok(())
}

/// The words sent ahead of what the person typed when they ask for a command line (#566).
///
/// Fixed text and nothing about the machine: no shell, no directory, no history. The person
/// attached their description by typing it into the box and asking; this is the request it
/// is wrapped in, and SECURITY.md's row for this file says both are what is sent.
pub const PROPOSE_INSTRUCTION: &str = "Reply with exactly one shell command line that does what \
     is described below, and nothing else: no explanation, no code fence, no second line.\n\n";

/// The longest description accepted, in characters. A sentence or a paragraph describes a
/// command; anything longer is a paste of something else, which this box does not send.
pub const MAX_DESCRIPTION_CHARS: usize = 2_000;

/// How long a proposal may take. Two minutes, because a local model loading its weights on
/// the first request can take most of one, and a box that gave up sooner would report a
/// failure for an endpoint that was about to answer.
const PROPOSE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

/// Ask a model endpoint for one command line that does what `description` says (#566).
///
/// Only a runtime of the [`Tier::Conversational`] tier is asked: a model endpoint answers and
/// cannot act, while an agent given the same words could run something on its own, and a
/// proposal is a line for the person to read and never something run. The session is one
/// turn, started with the endpoint's first listed model and shut down when it answers. The
/// answer is reduced to one line by [`one_command_line`].
pub async fn propose_command_line(runtime: &dyn AgentRuntime, description: &str) -> Result<String> {
    if runtime.capabilities().tier != Tier::Conversational {
        return Err(RuntimeError::Unsupported {
            runtime: runtime.runtime_id().to_string(),
            feature: "proposing a command line (only a model endpoint, which cannot act, is asked)"
                .into(),
        });
    }
    let description = description.trim();
    if description.is_empty() {
        return Err(RuntimeError::Protocol(
            "there is no description to send".into(),
        ));
    }
    if description.chars().count() > MAX_DESCRIPTION_CHARS {
        return Err(RuntimeError::Protocol(format!(
            "a description is at most {MAX_DESCRIPTION_CHARS} characters"
        )));
    }
    // No directory of the person's: the session records one on its events, and none is sent.
    let config = LaunchConfig::new(ThreadId::new(), "/")
        .with_prompt(format!("{PROPOSE_INSTRUCTION}{description}"));
    let LaunchedSession {
        session,
        mut events,
    } = runtime.launch(config).await?;
    let answer = tokio::time::timeout(PROPOSE_TIMEOUT, async {
        // The session waits for input once before the prompt and once after the answer; only
        // the second ends the turn, and it ends it without a message when the reply was empty.
        let mut prompted = false;
        while let Some(event) = events.recv().await {
            match event.payload {
                EventPayload::UserPrompted { .. } => prompted = true,
                EventPayload::AgentMessage { text, .. } => return Ok(text),
                EventPayload::ThreadFailed { reason, .. } => {
                    return Err(RuntimeError::Protocol(reason))
                }
                EventPayload::ThreadState {
                    state: ThreadState::AwaitingInput,
                } if prompted => {
                    return Err(RuntimeError::Protocol(
                        "the model answered with nothing".into(),
                    ))
                }
                _ => {}
            }
        }
        Err(RuntimeError::SessionEnded)
    })
    .await;
    let _ = session.shutdown().await;
    let text = answer.map_err(|_| {
        RuntimeError::Protocol(format!(
            "no answer within {} seconds",
            PROPOSE_TIMEOUT.as_secs()
        ))
    })??;
    one_command_line(&text)
}

/// The command line in a model's answer: the first non-blank line, outside a code fence's
/// markers and without a `$ ` prompt in front of it.
///
/// Refused rather than cleaned when what is left holds a control character, because the line
/// is typed at a prompt and a line editor reads one as a key.
pub fn one_command_line(answer: &str) -> Result<String> {
    let line = answer
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with("```"))
        .map(|line| line.strip_prefix("$ ").unwrap_or(line).trim())
        .unwrap_or("");
    if line.is_empty() {
        return Err(RuntimeError::Protocol(
            "the model answered with no command line".into(),
        ));
    }
    if line.chars().any(char::is_control) {
        return Err(RuntimeError::Protocol(
            "the model's line holds a control character, so it is not offered".into(),
        ));
    }
    Ok(line.to_string())
}

/// The client every request to an endpoint goes out on. A redirect is followed only within the
/// origin the person configured: to another, it would carry the conversation, and a key in the
/// URL or its `Referer`, to a host they never named (#611).
fn endpoint_client() -> reqwest::Client {
    endpoint_client_from(reqwest::Client::builder)
}

/// [`endpoint_client`] starting from `builder`, which may set more than it does.
fn endpoint_client_from(builder: impl Fn() -> reqwest::ClientBuilder) -> reqwest::Client {
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        let same = attempt
            .previous()
            .last()
            .is_some_and(|from| from.origin() == attempt.url().origin());
        match (same, attempt.previous().len()) {
            (false, _) => attempt.error(OFF_ORIGIN),
            (true, 10..) => attempt.stop(),
            (true, _) => attempt.follow(),
        }
    });
    // A client that follows nothing in its place, never one that follows anywhere. Should
    // both fail, `Client::default` fails the same way, as the `Client::new` before this did.
    builder()
        .redirect(policy)
        .build()
        .or_else(|_| {
            builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
        })
        .unwrap_or_default()
}

const OFF_ORIGIN: &str = "the endpoint redirected to another address";

/// What the person is told when [`endpoint_client`] did not follow a redirect.
const REDIRECTED: &str = "The endpoint redirected this request to another address. Tervin did \
     not follow it, because that would send the conversation, and any key, to a server you did \
     not configure. Use the address it redirects to in Settings if you trust it.";

/// Turn a transport failure into something a user can act on.
fn describe_transport_error(error: &reqwest::Error, url: &str) -> String {
    // Only [`endpoint_client`]'s policy ends a redirect in an error.
    if error.is_redirect() {
        return REDIRECTED.to_string();
    }
    if error.is_connect() {
        return format!(
            "Nothing is answering at {url}. Start the server, or change its address in \
             Settings."
        );
    }
    if error.is_timeout() {
        return format!("{url} did not respond in time.");
    }
    error.to_string()
}

fn first_line(text: &str, max: usize) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    if line.chars().count() <= max {
        line.trim().to_string()
    } else {
        format!("{}…", line.chars().take(max).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_proposal_is_reduced_to_one_line_and_a_control_character_is_refused() {
        assert_eq!(one_command_line("ls -la\n").unwrap(), "ls -la");
        assert_eq!(
            one_command_line("```bash\n$ git log -1\n```").unwrap(),
            "git log -1"
        );
        assert_eq!(
            one_command_line("\n\n  du -sh .  \nthen more").unwrap(),
            "du -sh ."
        );
        assert!(one_command_line("```\n```").is_err());
        assert!(one_command_line("echo \u{1b}[31m").is_err());
    }

    #[test]
    fn a_model_endpoint_never_claims_it_can_act() {
        // The whole reason for a separate tier. Every ability that would imply
        // acting has to be refused, with a reason.
        let caps = LocalModelRuntime::static_capabilities();
        assert_eq!(caps.tier, Tier::Conversational);
        for (name, level) in [
            ("plan_mode", &caps.plan_mode),
            ("tool_events", &caps.tool_events),
            ("file_edits", &caps.file_edits),
            ("native_permission_bridge", &caps.native_permission_bridge),
            ("hooks", &caps.hooks),
            ("mcp", &caps.mcp),
        ] {
            match level {
                CapabilityLevel::Unsupported { reason } => assert!(!reason.is_empty(), "{name}"),
                other => panic!("{name} must be refused, was {other:?}"),
            }
        }
        // And the two things it is actually for.
        assert!(matches!(caps.model_selection, CapabilityLevel::Supported));
        assert!(matches!(caps.multi_turn, CapabilityLevel::Supported));
    }

    #[test]
    fn the_conversational_tier_is_not_ranked_below_a_terminal() {
        // Numbering it 4 would read as "worse than Tier 3", which it is not — it is
        // a different kind of thing.
        assert_eq!(Tier::Conversational.number(), 0);
        assert!(Tier::Conversational.label().contains("cannot act"));
    }

    #[test]
    fn a_base_url_is_accepted_the_way_a_person_writes_it() {
        for input in [
            "http://127.0.0.1:1234",
            "http://127.0.0.1:1234/",
            "http://127.0.0.1:1234/v1",
            "127.0.0.1:1234",
        ] {
            assert_eq!(
                normalise_base_url(input),
                "http://127.0.0.1:1234/v1",
                "input was {input}"
            );
        }
        // An explicit scheme is never rewritten.
        assert_eq!(
            normalise_base_url("https://models.example.com/v1"),
            "https://models.example.com/v1"
        );
    }

    #[test]
    fn model_lists_parse_in_every_shape_a_server_returns() {
        assert_eq!(
            parse_model_list(&json!({"data":[{"id":"qwen3-8b"},{"id":"llama-3.3"}]})),
            vec!["qwen3-8b", "llama-3.3"]
        );
        // Ollama-style, and a bare array, both rather than reporting none.
        assert_eq!(
            parse_model_list(&json!([{"name":"mistral"}])),
            vec!["mistral"]
        );
        assert_eq!(parse_model_list(&json!({"data":[]})), Vec::<String>::new());
        assert_eq!(parse_model_list(&json!({})), Vec::<String>::new());
    }

    #[test]
    fn every_probed_address_can_say_why_it_is_probed() {
        // The old name — "the known endpoints use their documented ports" — stopped
        // describing this the moment the table grew past the four it listed. Probing
        // an address is a decision Tervin makes on the user's machine, and each one
        // has to be able to answer three questions: what address, what to do when
        // nothing is there, and who says a model server lives at that number.
        let endpoints = known_local_endpoints();
        let by_id = |id: &str| {
            endpoints
                .iter()
                .find(|e| e.runtime_id == id)
                .expect(id)
                .base_url
                .clone()
        };
        assert_eq!(by_id("local-1234"), "http://127.0.0.1:1234/v1");
        assert_eq!(by_id("local-11434"), "http://127.0.0.1:11434/v1");
        assert_eq!(by_id("local-8000"), "http://127.0.0.1:8000/v1");
        assert_eq!(by_id("local-8080"), "http://127.0.0.1:8080/v1");
        assert_eq!(by_id("local-1337"), "http://127.0.0.1:1337/v1");
        assert_eq!(by_id("local-4891"), "http://127.0.0.1:4891/v1");
        assert_eq!(by_id("local-5001"), "http://127.0.0.1:5001/v1");
        assert_eq!(by_id("local-5000"), "http://127.0.0.1:5000/v1");
        assert_eq!(by_id("local-4000"), "http://127.0.0.1:4000/v1");

        let provable: Vec<&str> = identify::identifiers().iter().map(|i| i.product).collect();
        for endpoint in &endpoints {
            let port = identify::port_of(&endpoint.base_url)
                .unwrap_or_else(|| panic!("{} has no address to probe", endpoint.runtime_id));
            assert!(
                !endpoint.install_hint.is_empty(),
                "{} reports an absence with nothing to do about it",
                endpoint.runtime_id
            );

            let candidates = identify::ports_documented_by(port);
            assert!(
                !candidates.is_empty() || provable.contains(&endpoint.display_name.as_str()),
                "{} probes :{port} for no documented reason: no product claims that \
                 port and none can be identified from an answer there",
                endpoint.runtime_id
            );
            // And the label agrees with the port, checked across the two tables that
            // hold it rather than against a third list written here. A port typed
            // wrong is otherwise a row that reports the wrong product's absence.
            match candidates {
                [] => {}
                [only] => assert_eq!(
                    &endpoint.display_name, only,
                    "{} is labelled {:?} but :{port} is documented by {only:?}",
                    endpoint.runtime_id, endpoint.display_name
                ),
                // More than one product documents this port, so no product's name can
                // be the label. "Nothing answered" is what every row on a stock machine
                // says, and a row saying it under one of four names reports that one's
                // absence to a reader who runs another — the guess `identify` exists to
                // remove, pointed at an absence. The address is what Tervin looked at.
                many => {
                    let authority = identify::authority_of(&endpoint.base_url)
                        .unwrap_or_else(|| panic!("{} has no authority", endpoint.runtime_id));
                    assert_eq!(
                        endpoint.display_name, authority,
                        "{} is labelled {:?}, but :{port} is documented by {many:?} and a \
                         row cannot wear one of their names while nothing has answered",
                        endpoint.runtime_id, endpoint.display_name
                    );
                    // And the same rule applied to the sentence under it: one product's
                    // install hint on a contested port sends a reader to install
                    // something they did not ask for.
                    for product in many {
                        assert!(
                            endpoint.install_hint.contains(product),
                            "{} offers {:?}, which does not mention {product}, one of the \
                             {} products documenting :{port}",
                            endpoint.runtime_id,
                            endpoint.install_hint,
                            many.len()
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn a_port_something_else_holds_by_default_says_so_before_a_model_is_suggested() {
        // :5000 is text-generation-webui's documented default and also AirPlay
        // Receiver's on a stock macOS, where it is on and answering without anything
        // having been installed. A row that only offered the model server there sends
        // the reader after a process they never started.
        let note = foreign_default_on(5000).expect("port 5000 is contested");
        assert!(note.contains("AirPlay"), "{note}");
        assert!(
            note.contains("more likely to be that than a model server"),
            "the caveat has to say which way it leans: {note}"
        );
        // Every other probed port is a model server's alone, as far as Tervin knows,
        // and a caveat invented for one would be speculation printed as context.
        for endpoint in known_local_endpoints() {
            let port = identify::port_of(&endpoint.base_url).expect(&endpoint.base_url);
            if port != 5000 {
                assert_eq!(
                    foreign_default_on(port),
                    None,
                    "{} carries a caveat nothing observed",
                    endpoint.runtime_id
                );
            }
        }
    }

    #[test]
    fn a_built_in_endpoint_id_names_the_address_and_not_the_product() {
        // The id reaches `agents.toml`, a Thread's `runtime_id`, and every table
        // keyed on one. `llamacpp` for `:8080` was a claim about which of four
        // products was there, made before anything had answered — so it is derived
        // from the address here rather than asserted against a list, and a new
        // endpoint added with a product's name for an id fails this.
        for endpoint in known_local_endpoints() {
            let port = identify::port_of(&endpoint.base_url).expect(&endpoint.base_url);
            assert_eq!(
                endpoint.runtime_id,
                format!("local-{port}"),
                "{} is named after something other than its address",
                endpoint.runtime_id
            );
            assert!(
                is_model_endpoint_id(&endpoint.runtime_id),
                "{} is not recognised as an endpoint by the rule every table now uses",
                endpoint.runtime_id
            );
        }
    }

    #[test]
    fn an_endpoint_a_user_added_is_recognised_the_way_a_built_in_one_is() {
        // `agents_add_local_model` mints `<slug>-model`. Before the shape rule, that
        // id was in no list, so the endpoint the user configured themselves was the
        // one Tervin knew least about.
        assert!(is_model_endpoint_id("my-server-model"));
        assert!(is_model_endpoint_id("local-11434"));
    }

    #[test]
    fn an_acp_agent_whose_name_begins_with_local_is_an_agent_and_not_an_endpoint() {
        // `agents_add_acp` mints `<slug>-acp`, so "Local helper" collides with the
        // prefix. It is a structured agent that may read instruction files itself;
        // calling it an endpoint would hand it a file it has already read.
        assert!(!is_model_endpoint_id("local-helper-acp"));
        assert!(!is_model_endpoint_id("gemini-acp"));
        assert!(!is_model_endpoint_id("claude-code"));
        assert!(!is_model_endpoint_id("codex"));
    }

    /// A loopback port a connection to which has been *observed* to be refused.
    ///
    /// Binding a port to learn a free number and then releasing it is not the same as
    /// holding one. Between the release and the probe, anything on this machine may take
    /// it — and under `cargo test --workspace` that is not hypothetical: several test
    /// binaries bind `127.0.0.1:0` at the same moment, and some of them hold the listener
    /// open and never answer on it. A probe of *that* times out, which `probe` reports as
    /// undecided — the right answer to the question it was asked, and the wrong one for
    /// the question here. It is how this test failed once on a full run and never on its
    /// own.
    ///
    /// So the refusal is observed before the port is handed over, and specifically:
    /// `ConnectionRefused` and nothing else, because a machine out of file descriptors
    /// also fails to connect and that is not an absence.
    fn closed_loopback_port() -> u16 {
        // Ten attempts. Each costs a bind and one refused connect over loopback, so this
        // is microseconds; needing a second one already means something took the port in
        // the instant after it was released, and needing ten means the answer this helper
        // exists to give cannot be got on this machine right now.
        for _ in 0..10 {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a loopback port");
            let port = listener.local_addr().expect("the bound address").port();
            drop(listener);
            // A socket somebody is holding without accepting still completes the
            // handshake into its backlog, so a connection that *succeeds* is exactly the
            // case being screened out.
            match std::net::TcpStream::connect(("127.0.0.1", port)) {
                Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => return port,
                _ => continue,
            }
        }
        panic!("no loopback port could be observed refusing a connection");
    }

    /// A real socket that accepts a connection and then says nothing on it.
    ///
    /// Not a mock of the client: the case that matters is a TCP handshake that
    /// *succeeds* and tells Tervin nothing after it, and only a real listener
    /// produces that. The thread holds every accepted stream, because dropping one
    /// would close the connection and turn the silence into an answer.
    fn silent_loopback_port() -> u16 {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a loopback port");
        let port = listener.local_addr().expect("the bound address").port();
        std::thread::spawn(move || {
            let mut held = Vec::new();
            while let Ok((stream, _)) = listener.accept() {
                held.push(stream);
            }
        });
        port
    }

    /// A 307 to another origin would re-send the body and its key there (#611).
    #[tokio::test]
    async fn a_redirect_to_another_origin_is_not_followed_and_says_why() {
        use std::io::{Read, Write};
        let elsewhere = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let elsewhere_port = elsewhere.local_addr().unwrap().port();
        elsewhere.set_nonblocking(true).unwrap();
        let endpoint = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = endpoint.local_addr().unwrap().port();
        std::thread::spawn(move || {
            while let Ok((mut stream, _)) = endpoint.accept() {
                let mut buf = [0u8; 4096];
                let _ = stream.read(&mut buf);
                let _ = write!(
                    stream,
                    "HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:{elsewhere_port}/v1/x\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
            }
        });

        let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
        let error = endpoint_client()
            .post(&url)
            .bearer_auth("sk-secret")
            .body("{}")
            // The other origin never answers, so a client that follows waits on it.
            .timeout(std::time::Duration::from_secs(3))
            .send()
            .await
            .expect_err("the redirect was followed");
        assert!(
            elsewhere.accept().is_err(),
            "the request reached the other origin"
        );
        let said = describe_transport_error(&error, &url);
        assert!(said.contains("did not follow"), "{said}");

        // Listing its models, as a launch with none chosen does, says the same.
        let rt = LocalModelRuntime::custom("r", "R", format!("http://127.0.0.1:{port}/v1"));
        let error = rt.models().await.expect_err("the redirect was followed");
        assert!(error.to_string().contains("did not follow"), "{error}");
        assert!(
            elsewhere.accept().is_err(),
            "the probe reached the other origin"
        );
    }

    #[tokio::test]
    async fn a_refused_connection_is_an_absence_and_a_silent_socket_is_not() {
        // The whole point of the split. A refusal is the host's network stack saying
        // no process holds the port, which is an observation Tervin may act on. A
        // socket that accepts and never answers has established nothing, and calling
        // it absent would be a guess.
        let refused = LocalModelRuntime::custom(
            "refused",
            "Refused",
            format!("http://127.0.0.1:{}", closed_loopback_port()),
        );
        assert!(
            matches!(refused.probe().await, ProbeOutcome::Refused),
            "a closed loopback port must be read as a refusal"
        );

        let silent = LocalModelRuntime::custom(
            "silent",
            "Silent",
            format!("http://127.0.0.1:{}", silent_loopback_port()),
        );
        match silent.probe().await {
            ProbeOutcome::Undecided(reason) => assert!(
                !reason.is_empty(),
                "an undecided probe has to carry the reason it could not decide"
            ),
            other => panic!("a socket that never answers decides nothing, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn an_endpoint_whose_key_variable_is_unset_says_which_variable_that_was() {
        // The variable is only read, never written, so this needs no serialisation
        // against the rest of the suite — and a name with this shape has no chance of
        // being exported on a machine running the tests.
        const NAME: &str = "TERVIN_A_KEY_VARIABLE_NOBODY_HAS_EXPORTED";
        assert!(
            std::env::var(NAME).is_err(),
            "{NAME} is set, so this test proves nothing"
        );

        let rt = LocalModelRuntime::custom(
            "corp-model",
            "Corp models",
            format!("http://127.0.0.1:{}/v1", closed_loopback_port()),
        )
        .with_api_key_from_env(Some(NAME.to_string()));
        assert_eq!(rt.key_variable_is_unset(), Some(NAME));

        let row = rt.discover().await;
        // The fact, and the variable's own name in it. Tervin knew the name, read it,
        // got nothing, and used to say none of that — while the request went out with
        // no `Authorization` header and the row blamed the server for the 401.
        assert!(
            row.notes.iter().any(|n| n.contains(NAME)),
            "the row does not name the variable that resolved to nothing: {:?}",
            row.notes
        );
        assert!(
            row.notes.iter().any(|n| n.contains("carry no key")),
            "naming the variable is only half of it — the row has to say what the \
             absence costs: {:?}",
            row.notes
        );

        // And the other half of the claim: an endpoint that names no variable says
        // nothing about one, because most local servers want no key at all and a note
        // on every row would stop meaning anything.
        let plain = LocalModelRuntime::custom(
            "plain-model",
            "Plain",
            format!("http://127.0.0.1:{}/v1", closed_loopback_port()),
        );
        assert_eq!(plain.key_variable_is_unset(), None);
        assert!(
            !plain
                .discover()
                .await
                .notes
                .iter()
                .any(|n| n.contains("carry no key")),
            "an endpoint that named no variable must not report one missing"
        );

        // A variable that *is* set reports nothing either: the note is about an
        // absence, and `PATH` is the one variable a test can count on having a value.
        let resolved = LocalModelRuntime::custom(
            "set-model",
            "Set",
            format!("http://127.0.0.1:{}/v1", closed_loopback_port()),
        )
        .with_api_key_from_env(Some("PATH".to_string()));
        assert_eq!(resolved.key_variable_is_unset(), None);
    }

    #[tokio::test]
    async fn a_row_for_an_endpoint_configured_with_a_password_does_not_print_it() {
        // A remote endpoint with credentials in the URL is legal, `normalise_base_url`
        // keeps it, and the adapter has to send it — so the only defence is that every
        // string leaving `discover` has been through `without_credentials`. Driven
        // against a port nothing holds, because the refused and undecided branches are
        // the ones a configured-and-not-running endpoint actually lands in, and they
        // are where the address is printed rather than replaced by what answered.
        let rt = LocalModelRuntime::custom(
            "corp-model",
            "Corp models",
            format!(
                "http://someone:hunter2@127.0.0.1:{}/v1",
                closed_loopback_port()
            ),
        );
        let row = rt.discover().await;
        let printed = format!("{:?}", row);
        assert!(
            !printed.contains("hunter2"),
            "the configured password reached a discovery row: {printed}"
        );
        assert!(
            row.notes.iter().any(|n| n.contains("127.0.0.1")),
            "the address still has to be named, or the note says nothing: {:?}",
            row.notes
        );

        // And the other door out of the adapter: `models` turns the same probe into a
        // `RuntimeError` a Thread reports, which is a second place the string is drawn.
        let error = rt.models().await.expect_err("nothing is listening");
        assert!(
            !error.to_string().contains("hunter2"),
            "the configured password reached a runtime error: {error}"
        );
    }

    #[tokio::test]
    async fn an_endpoint_that_is_not_running_is_reported_without_failing() {
        // Discovery runs at startup for every configured endpoint; none of them
        // being up is the normal case and must be quiet and fast.
        let rt = LocalModelRuntime::custom("test", "Test", "http://127.0.0.1:1");
        let started = std::time::Instant::now();
        let discovery = rt.discover().await;
        assert!(!discovery.available);
        assert!(discovery
            .notes
            .iter()
            .any(|n| n.contains("Nothing is answering")));
        assert!(
            started.elapsed() < std::time::Duration::from_secs(5),
            "probing a dead endpoint took {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn an_endpoint_that_answered_is_observed_a_refusal_is_absent_and_an_undecided_one_says_why() {
        use crate::runtime::Presence;
        assert_eq!(
            Presence::from(&ProbeOutcome::Answered(vec![])),
            Presence::Observed,
            "a server with no model loaded still answered"
        );
        assert_eq!(Presence::from(&ProbeOutcome::Refused), Presence::Absent);
        assert_eq!(
            Presence::from(&ProbeOutcome::Undecided("timed out after 2s".into())),
            Presence::Unproven {
                reason: "timed out after 2s".into()
            }
        );
    }
}
