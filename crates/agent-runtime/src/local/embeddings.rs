//! `POST /v1/embeddings`: the one route that sends a project's file text off to be read
//! (spec 014).
//!
//! It carries what the caller hands it, the text of a project's passages or a query, to the
//! embedder a person chose for that project, and nothing else: no key unless one was named,
//! no path, no project name. Which project's text may go, and to whom, is the caller's to
//! decide (`tervin-app/src/knowledge.rs`), since only it knows what the person consented to.

use crate::listed;
use serde_json::{json, Value};
use tervin_core::requests::Feature;

/// Most passages in one request. Every OpenAI-compatible server takes a list, and one request
/// per passage would be thousands for a mid-sized project; a few dozen of at most 4 KiB each
/// stay well inside any server's body limit.
pub const MOST_PER_REQUEST: usize = 32;

/// Longest a request may take. A local server may load its model on the first one, which is
/// slow, and an answer that takes longer is not coming.
const TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

/// Largest answer read. 32 vectors of 4,096 floats written as JSON are about 3 MiB.
const MOST_ANSWER_BYTES: usize = 32 * 1024 * 1024;

/// An embedder's address as Tervin reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Address {
    /// As parsed, and so as sent: a spelling one parser reads as loopback and a client as
    /// another host is never both.
    pub url: String,
    /// Scheme, host and port, for a person to read: a path or query can hold a key.
    pub origin: String,
    /// `localhost` or a loopback address.
    pub on_this_machine: bool,
}

/// An `http` or `https` address with a host, or why it is not one.
pub fn address(input: &str) -> Result<Address, String> {
    let url = reqwest::Url::parse(&super::normalise_base_url(input.trim()))
        .map_err(|e| format!("{input:?} is not an address: {e}."))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("{input:?} is not an http or https address."));
    }
    let Some(host) = url.host_str() else {
        return Err(format!("{input:?} names no host."));
    };
    Ok(Address {
        on_this_machine: crate::mcp::is_loopback(host),
        origin: url.origin().ascii_serialization(),
        url: url.to_string(),
    })
}

/// One embedder: its address (with `/v1`), the model asked for, and the key named for it.
pub struct Embeddings {
    base_url: String,
    /// What an error names: a path or query can hold a key.
    origin: String,
    model: String,
    key: Option<String>,
    client: reqwest::Client,
}

impl Embeddings {
    pub fn new(address: &Address, model: &str, key: Option<String>) -> Self {
        Self {
            base_url: address.url.clone(),
            origin: address.origin.clone(),
            model: model.to_string(),
            key: key.filter(|k| !k.trim().is_empty()),
            // No proxy from the environment: an `HTTP_PROXY` would carry the text, and the
            // key, through a host the person never chose, even to one on this machine.
            client: super::endpoint_client_from(|| reqwest::Client::builder().no_proxy()),
        }
    }

    /// One vector per text, in order, from one request. `Err` says why in words a person can
    /// act on; nothing is retried.
    pub async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, String> {
        let url = format!("{}/embeddings", self.base_url.trim_end_matches('/'));
        let mut request = self
            .client
            .post(&url)
            .timeout(TIMEOUT)
            .json(&json!({ "model": self.model, "input": texts }));
        if let Some(key) = &self.key {
            request = request.bearer_auth(key);
        }
        // Every error names the origin, and the transport's own words lose the URL, so a key
        // in the address's path is never kept in a message.
        let origin = &self.origin;
        let failed = |e: reqwest::Error| super::describe_transport_error(&e.without_url(), origin);
        let mut response = listed::send(Feature::ProjectSearch, request)
            .await
            .map_err(failed)?;
        let status = response.status();
        if !status.is_success() {
            return Err(format!("{origin} answered {status}."));
        }
        let mut body = Vec::new();
        while let Some(piece) = listed::chunk(&mut response).await.map_err(failed)? {
            if body.len() + piece.len() > MOST_ANSWER_BYTES {
                return Err(format!("{origin} answered with more than Tervin reads."));
            }
            body.extend_from_slice(&piece);
        }
        let answer: Value = serde_json::from_slice(&body)
            .map_err(|_| format!("{origin} did not answer with JSON."))?;
        vectors_of(&answer, texts.len()).ok_or_else(|| {
            format!(
                "{origin} did not answer with one embedding for each of the {} passages.",
                texts.len()
            )
        })
    }
}

/// The `data[].embedding` lists of an answer in `index` order, where there is one of equal
/// length for each of `count` inputs.
fn vectors_of(answer: &Value, count: usize) -> Option<Vec<Vec<f32>>> {
    let data = answer.get("data")?.as_array()?;
    if data.len() != count {
        return None;
    }
    let mut out: Vec<Option<Vec<f32>>> = vec![None; count];
    for (at, item) in data.iter().enumerate() {
        let index = item
            .get("index")
            .and_then(Value::as_u64)
            .map_or(at, |i| i as usize);
        let vector: Vec<f32> = item
            .get("embedding")?
            .as_array()?
            .iter()
            .map(|n| n.as_f64().map(|f| f as f32))
            .collect::<Option<_>>()?;
        let slot = out.get_mut(index)?;
        if slot.is_some() || vector.is_empty() {
            return None;
        }
        *slot = Some(vector);
    }
    let out: Vec<Vec<f32>> = out.into_iter().collect::<Option<_>>()?;
    let length = out.first().map(Vec::len)?;
    out.iter().all(|v| v.len() == length).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_says_whether_it_is_this_machine_by_the_host_it_parses_to() {
        let local = address("http://127.0.0.1:1234/v1").expect("an address");
        assert!(local.on_this_machine);
        assert_eq!(local.origin, "http://127.0.0.1:1234");
        assert!(
            address("http://localhost:11434")
                .expect("an address")
                .on_this_machine
        );
        assert!(
            address("http://[::1]:8080/v1")
                .expect("an address")
                .on_this_machine
        );
        let remote = address("https://api.example.com/v1?key=x").expect("an address");
        assert!(!remote.on_this_machine);
        assert_eq!(remote.origin, "https://api.example.com");
        assert!(
            !address("http://127.0.0.1.example.com/v1")
                .unwrap()
                .on_this_machine
        );
        assert!(address("file:///etc/passwd").is_err());
        assert!(address("not a url").is_err());
    }

    #[tokio::test]
    async fn an_error_names_the_origin_and_never_the_path_a_key_may_be_in() {
        // A port taken and let go: nothing answers there.
        let gone = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap();
        let at = address(&format!("http://{gone}/secret-key-014/v1")).unwrap();
        let said = Embeddings::new(&at, "m", None)
            .embed(&["text".into()])
            .await
            .unwrap_err();
        assert!(!said.contains("secret-key-014"), "{said}");
        assert!(said.contains(&at.origin), "{said}");
    }

    #[test]
    fn an_answer_is_read_in_index_order_and_refused_when_it_does_not_fit() {
        let answer = json!({ "data": [
            { "index": 1, "embedding": [0.0, 1.0] },
            { "index": 0, "embedding": [1.0, 0.0] },
        ]});
        assert_eq!(
            vectors_of(&answer, 2),
            Some(vec![vec![1.0, 0.0], vec![0.0, 1.0]])
        );
        assert_eq!(vectors_of(&answer, 3), None);
        let ragged = json!({ "data": [
            { "index": 0, "embedding": [1.0] },
            { "index": 1, "embedding": [0.0, 1.0] },
        ]});
        assert_eq!(vectors_of(&ragged, 2), None);
        let twice = json!({ "data": [
            { "index": 0, "embedding": [1.0] },
            { "index": 0, "embedding": [1.0] },
        ]});
        assert_eq!(vectors_of(&twice, 2), None);
        assert_eq!(vectors_of(&json!({ "data": [] }), 0), None);
    }
}
