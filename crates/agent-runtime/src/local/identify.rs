//! Naming an endpoint after what answered on it.
//!
//! Four products document `:8080` between them — llama.cpp's server, LocalAI,
//! `mlx-lm` and Text Generation Inference — so the port cannot name the row.
//! Printing "llama.cpp server" because something replied there is the honesty rule
//! broken in the one panel whose whole job is to report what is present. This is the
//! other half of the answer: ask the server a question only one product knows how to
//! answer, and name the row from the reply.
//!
//! ## The rule an entry has to pass
//!
//! An identifier is written only when its route *and* the shape of its response were
//! read out of the product's own published documentation. Every entry below carries
//! the document it was checked against and the date it was checked. A product whose
//! route could not be checked does not get an entry — it goes in
//! [`ports_documented_by`] as a candidate instead, and the row it would have named
//! keeps its address.
//!
//! That rule bites, and it is supposed to. vLLM, Jan, GPT4All, KoboldCpp,
//! text-generation-webui, LiteLLM, LocalAI and `mlx-lm` are candidates here rather
//! than identifiers: each documents a default port, and for none of them could a
//! response body be read out of the published documentation on 2026-08-18 without
//! guessing at it. A guess in this table is worse than an unnamed row, because an
//! unnamed row says what it does not know.
//!
//! ## Nothing is sent that was not asked for
//!
//! These are bare GET requests: no body, no bearer token, and no route is tried
//! until `/v1/models` has already answered, so nothing reaches a port that has not
//! proved it speaks the dialect. The bearer token is deliberately withheld — the key
//! was configured for the model API, and identification has no business spending it
//! on a route whose semantics Tervin does not know.

use futures_util::StreamExt;
use serde_json::Value;
use std::time::Duration;

/// Largest identification response Tervin will hold in memory.
///
/// llama.cpp's `/props` is the biggest of these by some way — it embeds the whole
/// chat template, a few kilobytes on a typical model — so 64 KiB is generous for
/// every documented body while still bounding what an endpoint can stream into
/// startup discovery. A body over the cap is not truncated and re-parsed: it stops
/// counting as a match, and the row falls back to its address.
const MAX_IDENTITY_BYTES: usize = 64 * 1024;

/// One product's fingerprint: a route it serves, and a field only its answer carries.
pub struct Identifier {
    /// The product's name, spelled the way its own documentation spells it.
    pub product: &'static str,
    /// Path relative to the endpoint's *origin*, not to its `/v1` base. None of these
    /// live under `/v1`: that prefix is the shared OpenAI dialect, which by
    /// definition cannot tell two OpenAI-compatible servers apart.
    pub route: &'static str,
    /// A top-level key the product's own response to `route` carries. Presence is the
    /// whole test — the value is the server's business, and matching on it would turn
    /// a version bump into a row that lost its name.
    pub marker: &'static str,
}

/// Every identifier Tervin can prove, in the order they are tried.
///
/// Order is not significant to correctness — the routes are distinct, so at most one
/// can match a given server — but the search stops at the first match, so no endpoint
/// is asked more questions than it took to name it.
const IDENTIFIERS: &[Identifier] = &[
    Identifier {
        product: "Ollama",
        // https://github.com/ollama/ollama/blob/main/docs/api.md — "Version:
        // GET /api/version", returning `{"version": "0.5.1"}`. Checked 2026-08-18.
        // Ollama's OpenAI surface hangs off the same origin as its own API, so an
        // endpoint configured as `:11434/v1` reaches this by going back up to `/`.
        route: "/api/version",
        marker: "version",
    },
    Identifier {
        product: "LM Studio",
        // https://lmstudio.ai/docs/developer/rest/list — "GET /api/v1/models",
        // returning `{"models": [{"key": …, "architecture": …}]}`. Checked
        // 2026-08-18. This is LM Studio's own REST API, not the OpenAI one it also
        // serves at `/v1/models`; the two differ in both path and envelope.
        route: "/api/v1/models",
        marker: "models",
    },
    Identifier {
        product: "llama.cpp server",
        // https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md —
        // "GET /props: Get server global properties", whose response carries
        // `default_generation_settings`, `total_slots`, `chat_template` and
        // `build_info`. Checked 2026-08-18. `default_generation_settings` is matched
        // rather than `total_slots` because it is llama.cpp's own vocabulary; a slot
        // count is a number anything could report.
        route: "/props",
        marker: "default_generation_settings",
    },
    Identifier {
        product: "Text Generation Inference",
        // https://github.com/huggingface/text-generation-inference/blob/main/docs/openapi.json —
        // "GET /info", "Text Generation Inference endpoint info", whose Info schema
        // carries `model_id`, `max_concurrent_requests`, `router`, `docker_label` and
        // `version`. Checked 2026-08-18. `max_concurrent_requests` is matched because
        // `model_id` and `version` are words any server might use.
        route: "/info",
        marker: "max_concurrent_requests",
    },
];

/// The identifiers Tervin can prove, for a caller that wants to assert on them.
pub fn identifiers() -> &'static [Identifier] {
    IDENTIFIERS
}

/// Products documenting `port` as a default, for a row Tervin could not name.
///
/// This is a list of candidates and never an answer: it is printed under a sentence
/// saying Tervin did not establish which of them, if any, is there. The ports are the
/// defaults named in `docs/v1/specs/27-local-runtimes.md` together with the four
/// already probed by `known_local_endpoints`.
pub fn ports_documented_by(port: u16) -> &'static [&'static str] {
    match port {
        1234 => &["LM Studio"],
        11434 => &["Ollama"],
        8000 => &["vLLM"],
        // The collision that made this module necessary.
        8080 => &[
            "llama.cpp server",
            "LocalAI",
            "mlx-lm",
            "Text Generation Inference",
        ],
        1337 => &["Jan"],
        4891 => &["GPT4All"],
        5000 => &["text-generation-webui"],
        5001 => &["KoboldCpp"],
        4000 => &["LiteLLM proxy"],
        _ => &[],
    }
}

/// A product named by its own answer, and the route that proved it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Identified {
    pub product: &'static str,
    pub route: &'static str,
}

/// Ask an endpoint which product it is, and take no answer for an answer.
///
/// The caller must have had `/v1/models` answer first. `None` is the ordinary
/// outcome — most OpenAI-compatible servers have nothing distinctive to say — and it
/// means the row is named by its address rather than by a product.
pub async fn identify(
    client: &reqwest::Client,
    base_url: &str,
    timeout: Duration,
) -> Option<Identified> {
    let origin = origin_of(base_url)?;
    for identifier in IDENTIFIERS {
        let url = format!("{origin}{}", identifier.route);
        // Every failure here is the same non-answer: a route the server does not
        // have, a body that is not JSON, a connection that went away mid-reply. None
        // of them says anything about which product this is, so none of them is worth
        // telling apart — the row simply stays unnamed.
        let Ok(response) = client.get(&url).timeout(timeout).send().await else {
            continue;
        };
        if !response.status().is_success() {
            continue;
        }
        let Some(body) = read_capped(response).await else {
            continue;
        };
        let Ok(value) = serde_json::from_slice::<Value>(&body) else {
            continue;
        };
        if value.get(identifier.marker).is_some() {
            return Some(Identified {
                product: identifier.product,
                route: identifier.route,
            });
        }
    }
    None
}

/// Read a response body, giving up rather than growing past [`MAX_IDENTITY_BYTES`].
async fn read_capped(response: reqwest::Response) -> Option<Vec<u8>> {
    let mut stream = response.bytes_stream();
    let mut body = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.ok()?;
        if body.len() + chunk.len() > MAX_IDENTITY_BYTES {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    Some(body)
}

/// `scheme://host:port` for a base URL, with any `user:pass@` dropped.
///
/// Identification routes hang off the origin rather than the `/v1` base, because
/// that is where every product puts its own API. Credentials are stripped because
/// this string reaches a display name and a note, and a row is not a place to print
/// a password.
pub fn origin_of(base_url: &str) -> Option<String> {
    let (scheme, rest) = base_url.split_once("://")?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let authority = authority.rsplit('@').next().unwrap_or(authority);
    if authority.is_empty() {
        return None;
    }
    Some(format!("{scheme}://{authority}"))
}

/// Anything about to be printed, with the `user:pass@` taken out of every URL in it.
///
/// [`origin_of`] already drops credentials, and drops the path with them — which is
/// right for building a request and wrong for a note, because "nothing is answering at
/// `https://models.corp`" names a host where the user configured a route. This keeps
/// everything and removes only the thing a row may never draw.
///
/// It takes a whole message rather than a URL because the dangerous string is rarely
/// one Tervin wrote. `reqwest` puts the request URL into its own `Display` verbatim,
/// credentials included, so a timeout against `https://svc:s3cr3t@models.corp/v1`
/// reports itself as `error sending request for url (https://svc:s3cr3t@…)` — and that
/// sentence becomes a note in Settings and a field in the onboarding survey.
/// [`crate::local::normalise_base_url`] accepts such a URL unchanged, because it is
/// legal and some deployments need it, so the address is *carried* with the secret in
/// it and *printed* without, on every branch and with no exceptions.
///
/// Structural rather than a search for the configured password: `url` percent-encodes
/// what it was given, so the secret in `reqwest`'s message is not always the byte
/// sequence Tervin holds. What is always true is where it sits — between `://` and the
/// last `@` before the authority ends.
///
/// Not an `Option`, and not fallible: a caller holding a string it could not parse
/// still has to print something, and handing back the input to be printed verbatim is
/// the exact failure this exists to prevent.
pub fn without_credentials(message: &str) -> String {
    let mut out = String::with_capacity(message.len());
    let mut rest = message;
    while let Some(at) = rest.find("://") {
        let (head, tail) = rest.split_at(at + 3);
        out.push_str(head);
        // Where the authority ends. The URL delimiters, and then the characters a URL
        // is wrapped in when it appears inside a sentence — `reqwest` writes
        // `for url (https://…)`, so an unclosed paren would swallow the rest of the
        // message and take the host with it.
        let end = tail
            .find(|c: char| {
                matches!(c, '/' | '?' | '#' | '(' | ')' | '<' | '>' | '"' | '\'')
                    || c.is_whitespace()
            })
            .unwrap_or(tail.len());
        let (authority, after) = tail.split_at(end);
        // The last `@`, not the first: a password may legally contain one, and
        // splitting at the first would leave the tail of it in the string.
        match authority.rsplit_once('@') {
            Some((_, host)) => out.push_str(host),
            None => out.push_str(authority),
        }
        rest = after;
    }
    out.push_str(rest);
    out
}

/// `host:port`, as the address a row is named after when nothing identified it.
pub fn authority_of(base_url: &str) -> Option<String> {
    let origin = origin_of(base_url)?;
    origin
        .split_once("://")
        .map(|(_, authority)| authority.to_string())
}

/// The port an endpoint is on, when it wrote one.
pub fn port_of(base_url: &str) -> Option<u16> {
    let authority = authority_of(base_url)?;
    // An IPv6 literal is bracketed and full of colons, so the port is only what
    // follows the last colon *outside* the brackets.
    let tail = match authority.rsplit_once(']') {
        Some((_, after_bracket)) => after_bracket,
        None => authority.as_str(),
    };
    tail.rsplit_once(':')
        .and_then(|(_, port)| port.parse::<u16>().ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_identifier_asks_outside_the_shared_openai_dialect() {
        // An identifier under `/v1` would be asking the OpenAI surface to tell two
        // OpenAI-compatible servers apart, which is the one thing it cannot do.
        for identifier in IDENTIFIERS {
            assert!(
                identifier.route.starts_with('/'),
                "{} takes an origin-relative route",
                identifier.product
            );
            assert!(
                !identifier.route.starts_with("/v1/") && identifier.route != "/v1",
                "{} is identified by {}, which is the shared dialect",
                identifier.product,
                identifier.route
            );
            assert!(!identifier.marker.is_empty(), "{}", identifier.product);
        }
    }

    #[test]
    fn no_two_identifiers_claim_the_same_route() {
        // Two products matching one route would make identification depend on table
        // order, which is not evidence.
        for (i, one) in IDENTIFIERS.iter().enumerate() {
            for other in &IDENTIFIERS[i + 1..] {
                assert_ne!(
                    one.route, other.route,
                    "{} and {} share a route",
                    one.product, other.product
                );
            }
        }
    }

    #[test]
    fn a_port_with_four_products_on_it_names_all_four() {
        // The whole reason the module exists: `:8080` cannot be read as one product.
        let candidates = ports_documented_by(8080);
        assert!(candidates.len() > 1, "{candidates:?}");
        assert!(candidates.contains(&"llama.cpp server"));
        assert!(candidates.contains(&"LocalAI"));
        // And a port nobody documents offers nothing rather than a nearest guess.
        assert!(ports_documented_by(50713).is_empty());
    }

    #[test]
    fn an_origin_is_taken_without_the_credentials_in_it() {
        assert_eq!(
            origin_of("http://127.0.0.1:1234/v1").as_deref(),
            Some("http://127.0.0.1:1234")
        );
        // A password in a base URL must not survive into a name or a note.
        assert_eq!(
            origin_of("https://someone:hunter2@models.example.com/v1").as_deref(),
            Some("https://models.example.com")
        );
        assert_eq!(
            authority_of("https://someone:hunter2@models.example.com/v1").as_deref(),
            Some("models.example.com")
        );
        assert_eq!(origin_of("127.0.0.1:1234/v1"), None);
    }

    #[test]
    fn nothing_a_row_prints_carries_the_password_the_address_was_configured_with() {
        // `origin_of` drops the path with the credentials, which is why it cannot be
        // what a note is written from: the note has to name the route the user
        // configured. This keeps everything else.
        assert_eq!(
            without_credentials("https://someone:hunter2@models.example.com/v1"),
            "https://models.example.com/v1"
        );
        assert_eq!(
            without_credentials("http://127.0.0.1:1234/v1"),
            "http://127.0.0.1:1234/v1"
        );

        // The message that matters is the one Tervin did not write. This is
        // `reqwest`'s own wording, which puts the request URL in the sentence
        // verbatim, and it reaches a Settings row and the onboarding survey.
        let reqwest_says = "error sending request for url                             (https://someone:hunter2@models.example.com/v1/models)";
        let printed = without_credentials(reqwest_says);
        assert!(
            !printed.contains("hunter2"),
            "a password survived into a note: {printed}"
        );
        assert!(
            printed.contains("models.example.com/v1/models"),
            "the address the message was about has to survive: {printed}"
        );

        // A password with an `@` in it, which is legal and is what a naive split at the
        // first `@` leaves half of behind.
        assert_eq!(
            without_credentials("https://someone:p@ss@models.example.com/v1"),
            "https://models.example.com/v1"
        );
        // And two URLs in one sentence, because a message may name the route it tried
        // as well as the endpoint.
        let both =
            without_credentials("https://a:b@one.example/v1 then https://c:d@two.example/v1");
        assert_eq!(both, "https://one.example/v1 then https://two.example/v1");
        // Nothing to scrub is left exactly as it was: this runs over every message,
        // and a scrubber that rewrites ordinary prose is a different kind of wrong.
        assert_eq!(
            without_credentials("the endpoint answered but has no model loaded"),
            "the endpoint answered but has no model loaded"
        );
    }

    #[test]
    fn a_port_is_read_off_the_address_including_an_ipv6_one() {
        assert_eq!(port_of("http://127.0.0.1:8080/v1"), Some(8080));
        assert_eq!(port_of("http://[::1]:8080/v1"), Some(8080));
        // No port written is not port zero, and not a guess at 80 either: nothing
        // downstream may print a number the user did not.
        assert_eq!(port_of("https://models.example.com/v1"), None);
        assert_eq!(port_of("http://[::1]/v1"), None);
    }
}
