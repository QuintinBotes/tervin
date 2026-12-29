//! Model providers: whose models a runtime reaches, and how that provider is asked.
//!
//! One table, so the Settings panel, the status command and the test command read the same
//! answer rather than three lists that can fall out of step (spec 009, US1). The table holds
//! no value: a key appears only as the *name* of the variable it is read from.
//!
//! [`request_models`] is the one request a press sends, and the only network call spec 009
//! adds. It is a site in `nothing_leaves_this_machine.rs`'s `OUTBOUND` and in SECURITY.md's
//! enumeration. Nothing in this file logs or prints: a reason is built from a status, an
//! error's kind or a bound, never from the reply's body or the request.

use serde::{Deserialize, Serialize};

use crate::listed;
use crate::local::is_model_endpoint_id;
use tervin_core::requests::Feature;

// `lowercase`, not the plan's `snake_case`, which spells `OpenAi` as `open_ai` (review gate,
// item 1). `a_provider_id_is_one_lowercase_word_on_the_wire` holds the five spellings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderId {
    Anthropic,
    OpenAi,
    Google,
    Meta,
    Local,
}

/// One row of the panel. Every field is a name or a place, never a value: the key is read
/// from `variable` by whoever sends the request, for that request only.
#[derive(Debug, Clone, Copy)]
pub struct Provider {
    pub id: ProviderId,
    pub name: &'static str,
    pub variable: Option<&'static str>,
    pub cli: Option<&'static str>,
    /// Arguments to `cli` that report sign-in without a model turn, where one is known.
    pub status_verb: Option<&'static [&'static str]>,
    /// `None` where no list route for this provider's key has been read; the row then has
    /// no request test rather than a guessed one.
    pub route: Option<ModelsRoute>,
}

/// The one request a test may send: `GET` of `path` on `host`, with the key in `auth`, and
/// the reply read by `shape`.
#[derive(Debug, Clone, Copy)]
pub struct ModelsRoute {
    pub host: &'static str,
    pub path: &'static str,
    pub auth: KeyHeader,
    pub shape: ListShape,
}

/// How one route's reply is read. One decoder per route, because a shared one cannot tell an
/// empty list from a body that is not a list at all (review gate, round 1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListShape {
    /// `{"data":[{"id":..}], "has_more": bool}`.
    Anthropic,
    /// `{"data":[{"id":..}]}`, with no pagination documented for this route.
    OpenAi,
    /// `{"models":[{"name":"models/<id>"}], "nextPageToken": ..}`, an empty page omitting
    /// `models` as proto3's JSON mapping does.
    Google,
}

/// Which header carries the key. Its own arm per provider, because a custom header is not
/// stripped on a cross-host redirect the way `Authorization` is (research.md R2.5).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyHeader {
    /// `x-api-key`, with `anthropic-version` beside it.
    XApiKey { version: &'static str },
    /// `Authorization: Bearer`.
    Bearer,
    /// `x-goog-api-key`.
    GoogApiKey,
}

/// In the panel's order: the design's four (D:1426-1431) with Meta composed beside them
/// (spec 009, ruling 4). Neither half has been observed from this machine: the status verbs
/// are from each CLI's help and what they print is unread (T012 reads it from the installed
/// binaries), and the routes are from each vendor's public reference (T015 sends the first
/// live request). research.md R4.
pub const PROVIDERS: [Provider; 5] = [
    Provider {
        id: ProviderId::Anthropic,
        name: "Anthropic",
        variable: Some("ANTHROPIC_API_KEY"),
        cli: Some("claude"),
        status_verb: Some(&["auth", "status", "--json"]),
        route: Some(ModelsRoute {
            host: "api.anthropic.com",
            path: "/v1/models",
            // The API version the public reference documents for this route. It is the
            // contract the reply is read against, so it moves only with a reading of the
            // newer reply, not with a newer date.
            auth: KeyHeader::XApiKey {
                version: "2023-06-01",
            },
            shape: ListShape::Anthropic,
        }),
    },
    Provider {
        id: ProviderId::OpenAi,
        name: "OpenAI",
        variable: Some("OPENAI_API_KEY"),
        cli: Some("codex"),
        status_verb: Some(&["login", "status"]),
        route: Some(ModelsRoute {
            host: "api.openai.com",
            path: "/v1/models",
            auth: KeyHeader::Bearer,
            shape: ListShape::OpenAi,
        }),
    },
    Provider {
        id: ProviderId::Google,
        name: "Google",
        // The owner's decision on 2026-11-14 (T016); `gemini --help` names no variable.
        variable: Some("GEMINI_API_KEY"),
        cli: Some("gemini"),
        // No status verb has been read for Gemini CLI, so this row has no CLI test.
        status_verb: None,
        // Unverified: host, path and header are from Google's public Gemini API reference,
        // and its reply lists `models` rather than `data`, so the request task reads it
        // with its own parser rather than `parse_model_list` (review gate, item 5).
        route: Some(ModelsRoute {
            host: "generativelanguage.googleapis.com",
            path: "/v1beta/models",
            auth: KeyHeader::GoogApiKey,
            shape: ListShape::Google,
        }),
    },
    Provider {
        id: ProviderId::Meta,
        name: "Meta",
        variable: Some("META_API_KEY"),
        cli: Some("muse"),
        status_verb: Some(&["usage", "--json"]),
        // No list route for this key has been read; `muse usage` is the row's test.
        route: None,
    },
    Provider {
        id: ProviderId::Local,
        name: "Local",
        // An endpoint's key is per endpoint (`SavedEndpoint::api_key_env`) and its test is
        // the loopback probe in `local/mod.rs`, so the provider has neither.
        variable: None,
        cli: None,
        status_verb: None,
        route: None,
    },
];

/// Registered agents whose provider is set in their own configuration, which Tervin does
/// not read. Placing one under a row would be a claim nothing observed; the panel names
/// them in one line beneath the rows instead. Copilot picks among several vendors' models
/// (plan Q4). An ACP agent the user added is not listed: it is `None` by rule.
pub const OWN_CONFIGURATION: [&str; 4] = ["aider", "opencode", "cursor-agent", "copilot-acp"];

/// Exact ids rather than prefixes, because an id's spelling is not evidence of what it
/// runs: a user's `gemini-fast-acp` is whatever its own configuration says.
///
/// `None` is an answer, for [`OWN_CONFIGURATION`] and for an ACP agent the user added.
pub fn provider_of(runtime_id: &str) -> Option<ProviderId> {
    match runtime_id {
        // The bridge runs Claude Code itself (research.md R2.1).
        "claude-code" | "claude-code-acp" => Some(ProviderId::Anthropic),
        "codex" => Some(ProviderId::OpenAi),
        "gemini" | "gemini-acp" => Some(ProviderId::Google),
        // Spec 003's id. Nothing registers it yet, so the Meta row lists no runtime.
        "muse" => Some(ProviderId::Meta),
        // shortcut: a hand-written `[[endpoint]]` whose id fits neither shape answers
        // `None`; see `is_model_endpoint_id` for why the id is not normalised.
        id if is_model_endpoint_id(id) => Some(ProviderId::Local),
        _ => None,
    }
}

/// How much of a reply is read before Tervin stops.
///
/// A list of a few hundred models at well under a kilobyte each is a fraction of this, and a
/// reply past it is not a list a person needs counted. Argued, not measured against a real
/// reply.
pub const MODELS_REPLY_LIMIT: usize = 1024 * 1024;

/// What one reply established. `Listed` only for a reply the route's own decoder accepted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ModelsReply {
    /// How many models this reply listed, and whether it said there are more.
    Listed { models: usize, more: bool },
    /// The connection was refused: the one failure that establishes nothing is there.
    Refused,
    /// Nothing was established, and why, in Tervin's words: a status, an error's kind, a bound.
    Undecided(String),
}

/// One `GET` to `url` with `key` in `route`'s header, read by `route`'s shape.
///
/// No body, no query. `PROBE_TIMEOUT` covers the whole exchange, body included. No redirect is
/// followed, because a custom key header is not stripped on a cross-host hop; no proxy is
/// used, because the button names one destination and a proxy is a second party on the
/// connection. A non-success status is reported from the status alone and its body is not
/// read, so a provider that quotes the key back in an error never puts it in a reason.
///
/// `url` is whole so a test can point it at a loopback server; production builds it from the
/// provider table and nothing else.
pub async fn request_models(url: &str, route: &ModelsRoute, key: &str) -> ModelsReply {
    use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
    let undecided = |reason: &str| ModelsReply::Undecided(reason.to_string());

    let mut headers = HeaderMap::new();
    let value = match route.auth {
        KeyHeader::Bearer => HeaderValue::from_str(&format!("Bearer {key}")),
        KeyHeader::XApiKey { .. } | KeyHeader::GoogApiKey => HeaderValue::from_str(key),
    };
    let Ok(mut value) = value else {
        return undecided("the key cannot be sent as a header");
    };
    value.set_sensitive(true);
    match route.auth {
        KeyHeader::Bearer => {
            headers.insert(AUTHORIZATION, value);
        }
        KeyHeader::XApiKey { version } => {
            headers.insert("x-api-key", value);
            headers.insert("anthropic-version", HeaderValue::from_static(version));
        }
        KeyHeader::GoogApiKey => {
            headers.insert("x-goog-api-key", value);
        }
    }

    let Ok(client) = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()
    else {
        return undecided("could not start an HTTP client");
    };
    let request = client
        .get(url)
        .headers(headers)
        .timeout(crate::local::PROBE_TIMEOUT);
    let mut response = match listed::send(Feature::ModelTest, request).await {
        Ok(response) => response,
        Err(e) if crate::local::is_refusal(&e) => return ModelsReply::Refused,
        Err(e) => return undecided(failure(&e)),
    };

    let status = response.status();
    if !status.is_success() {
        let mut reason = format!("the provider answered {status}");
        if status.is_redirection() {
            reason.push_str(", and Tervin does not follow a redirect with a key on it");
        }
        return ModelsReply::Undecided(reason);
    }

    let mut body = Vec::new();
    loop {
        match listed::chunk(&mut response).await {
            Ok(Some(chunk)) => {
                if body.len() + chunk.len() > MODELS_REPLY_LIMIT {
                    return undecided("the reply was larger than 1 MiB");
                }
                body.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(e) => return undecided(failure(&e)),
        }
    }
    match serde_json::from_slice::<serde_json::Value>(&body)
        .ok()
        .and_then(|reply| decode(route.shape, &reply))
    {
        Some((models, more)) => ModelsReply::Listed { models, more },
        None => undecided("the reply was not a model list"),
    }
}

/// A transport failure in Tervin's words, from its kind alone: never its text, which can
/// carry the URL.
fn failure(error: &reqwest::Error) -> &'static str {
    if error.is_timeout() {
        "timed out after 1500 ms"
    } else if error.is_connect() {
        "could not connect"
    } else if error.is_body() || error.is_decode() {
        "the reply could not be read"
    } else {
        "the request failed"
    }
}

/// `(models in this reply, says there are more)` for a reply in `shape`, or `None`.
fn decode(shape: ListShape, reply: &serde_json::Value) -> Option<(usize, bool)> {
    let object = reply.as_object()?;
    match shape {
        ListShape::Anthropic | ListShape::OpenAi => {
            let data = object.get("data")?.as_array()?;
            let named = |entry: &serde_json::Value| {
                entry
                    .get("id")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|id| !id.is_empty())
            };
            if !data.iter().all(named) {
                return None;
            }
            let more = shape == ListShape::Anthropic
                && object.get("has_more").and_then(serde_json::Value::as_bool) == Some(true);
            Some((data.len(), more))
        }
        ListShape::Google => {
            let more = match object.get("nextPageToken") {
                None => false,
                Some(serde_json::Value::String(token)) => !token.is_empty(),
                Some(_) => return None,
            };
            match object.get("models") {
                Some(models) => {
                    let models = models.as_array()?;
                    // `models/{model}`: one non-empty segment after the prefix.
                    let named = |entry: &serde_json::Value| {
                        entry
                            .get("name")
                            .and_then(serde_json::Value::as_str)
                            .and_then(|name| name.strip_prefix("models/"))
                            .is_some_and(|id| !id.is_empty() && !id.contains('/'))
                    };
                    models.iter().all(named).then_some((models.len(), more))
                }
                // An empty page omits `models`; anything else beside the token is an error.
                None => object
                    .keys()
                    .all(|k| k == "nextPageToken")
                    .then_some((0, more)),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acp::{known_acp_agents, AcpAgentSpec};
    use crate::registry::{RuntimeRegistry, GENERIC_AGENTS};

    /// Every id the app registers at startup: the adapters, then the generic panes, which
    /// is the set `discover_snapshot` reports.
    fn registered_ids() -> Vec<String> {
        RuntimeRegistry::new(None)
            .adapters()
            .iter()
            .map(|runtime| runtime.runtime_id().to_string())
            .chain(GENERIC_AGENTS.iter().map(|a| a.runtime_id.to_string()))
            .collect()
    }

    /// A runtime that is neither placed nor named as choosing its own provider would be
    /// drawn under no row with nothing said. The build fails here instead (spec 009, US1).
    #[test]
    fn every_registered_runtime_belongs_to_exactly_one_provider() {
        let ids = registered_ids();
        assert!(!ids.is_empty(), "the registry registered nothing");

        for id in &ids {
            let placed = provider_of(id);
            let own = OWN_CONFIGURATION.contains(&id.as_str());
            assert!(
                placed.is_some() != own,
                "{id}: provider_of answers {placed:?} and OWN_CONFIGURATION {} it. Exactly \
                 one of the two must hold every registered runtime",
                if own { "lists" } else { "does not list" },
            );
            if let Some(provider) = placed {
                assert_eq!(
                    PROVIDERS.iter().filter(|row| row.id == provider).count(),
                    1,
                    "{id} maps to {provider:?}, which PROVIDERS does not hold exactly once",
                );
            }
        }
    }

    #[test]
    fn each_of_the_five_providers_names_at_least_one_runtime_id() {
        use ProviderId::*;
        assert_eq!(
            PROVIDERS.map(|p| p.id),
            [Anthropic, OpenAi, Google, Meta, Local],
            "the panel draws the rows in the table's order",
        );

        // `muse` is spec 003's id and nothing registers it yet, so Meta is named by the
        // table alone until that spec lands, and its row lists no runtime (plan Q2).
        let mut ids = registered_ids();
        ids.push("muse".to_string());
        for provider in PROVIDERS {
            assert!(
                ids.iter().any(|id| provider_of(id) == Some(provider.id)),
                "{} names no runtime id",
                provider.name,
            );
        }
    }

    /// `agents_add_acp` mints `<slug>-acp`, and what that agent runs is set in its own
    /// configuration. A name that starts like a vendor's is not evidence of the vendor, and
    /// `local-helper-acp` is the spelling that would read as an endpoint if
    /// `is_model_endpoint_id` lost its `-acp` arm.
    #[test]
    fn an_acp_agent_the_user_added_belongs_to_no_provider() {
        let mut registry = RuntimeRegistry::new(None);
        for id in [
            "my-agent-acp",
            "local-helper-acp",
            "gemini-fast-acp",
            "claude-helper-acp",
        ] {
            registry.add_acp_agent(
                AcpAgentSpec {
                    runtime_id: id.to_string(),
                    display_name: id.to_string(),
                    binary: id.to_string(),
                    args: Vec::new(),
                    note: String::new(),
                    install_hint: String::new(),
                },
                None,
            );
            assert!(registry.get(id).is_some(), "{id} was not registered");
            assert_eq!(provider_of(id), None, "{id} was placed under a provider");
            assert!(!OWN_CONFIGURATION.contains(&id));
        }
    }

    /// Both are Tervin's own registrations, so neither falls under the user-added rule:
    /// the bridge runs Claude Code, and Copilot picks among several vendors' models in
    /// settings Tervin does not read (plan Q4).
    #[test]
    fn claude_code_over_its_acp_bridge_is_anthropic_and_copilot_chooses_its_own() {
        let known: Vec<String> = known_acp_agents()
            .into_iter()
            .map(|spec| spec.runtime_id)
            .collect();
        assert!(known.iter().any(|id| id == "claude-code-acp"));
        assert!(known.iter().any(|id| id == "copilot-acp"));

        assert_eq!(provider_of("claude-code-acp"), Some(ProviderId::Anthropic));
        assert_eq!(provider_of("copilot-acp"), None);
        assert!(OWN_CONFIGURATION.contains(&"copilot-acp"));
    }

    /// A route with no variable is a button that would send a request carrying nothing,
    /// and a 401 drawn as an answer about the provider.
    #[test]
    fn a_provider_with_a_route_names_the_variable_its_request_carries() {
        assert!(
            PROVIDERS.iter().any(|p| p.route.is_some()),
            "no provider has a route, so this test holds nothing"
        );
        for provider in PROVIDERS {
            if provider.route.is_some() {
                assert!(
                    provider.variable.is_some_and(|name| !name.is_empty()),
                    "{} has a route and names no variable for its key",
                    provider.name,
                );
            }
        }
    }

    /// `snake_case` spells `OpenAi` as `open_ai` (review gate, item 1), which is not what
    /// anyone writing `api.ts` would type. The spelling is fixed here so the two sides
    /// cannot disagree without one of them failing.
    #[test]
    fn a_provider_id_is_one_lowercase_word_on_the_wire() {
        use ProviderId::*;
        for (id, spelled) in [
            (Anthropic, "anthropic"),
            (OpenAi, "openai"),
            (Google, "google"),
            (Meta, "meta"),
            (Local, "local"),
        ] {
            assert_eq!(serde_json::to_value(id).unwrap(), spelled);
            assert_eq!(
                serde_json::from_value::<ProviderId>(spelled.into()).unwrap(),
                id
            );
        }
    }
}
