//! The one HTTP client every connector sends through, so each send is built the same way.
//!
//! No redirect is followed and no proxy is used: a row names one destination before a press,
//! and the request goes there and nowhere else, with the secret on it. An answer is read to a
//! bound and then dropped by the caller once its words are taken.

use std::time::Duration;

use tervin_core::requests::{start, By, Ended, Feature, To};

/// What came back, or why nothing did.
pub(crate) enum Reply {
    Answered { status: u16, body: Vec<u8> },
    NoAnswer,
    Unreached(String),
}

/// The most of an answer read. A repository's JSON is a few kilobytes and a webhook's `ok`
/// two bytes; past this the answer is not one a connector asked for.
const ANSWER_LIMIT: usize = 256 * 1024;

/// URLs are parsed with the client's own parser, so a host checked here is the host sent to.
pub(crate) use reqwest::Url;

/// `GET url` with `token` as a bearer and `headers`, which are the connector's own fixed values.
pub(crate) async fn get(
    url: &str,
    token: &str,
    headers: &[(&'static str, &'static str)],
    within: Duration,
) -> Reply {
    let bearer = format!("Bearer {token}");
    send_with(url, ("Authorization", &bearer), headers, None, within).await
}

/// One request with the `secret` header, marked sensitive so the client never prints it, and
/// `headers`: a `POST` of the JSON `body` when there is one, and a `GET` when there is none.
pub(crate) async fn send_with(
    url: &str,
    secret: (&'static str, &str),
    headers: &[(&'static str, &'static str)],
    body: Option<&'static str>,
    within: Duration,
) -> Reply {
    let client = match client() {
        Ok(client) => client,
        Err(why) => return Reply::Unreached(why),
    };
    let Ok(mut value) = reqwest::header::HeaderValue::from_str(secret.1) else {
        return Reply::Unreached("the token cannot be sent as a header".into());
    };
    value.set_sensitive(true);
    let mut request = match body {
        Some(body) => client
            .post(url)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(body),
        None => client.get(url),
    }
    .header(secret.0, value);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    send(request, within).await
}

/// `POST url` with a JSON `body` and nothing else.
pub(crate) async fn post_json(url: &str, body: String, within: Duration) -> Reply {
    let client = match client() {
        Ok(client) => client,
        Err(why) => return Reply::Unreached(why),
    };
    let request = client
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body);
    send(request, within).await
}

/// Listed here and not by `agent_runtime::listed`, which this crate cannot see.
async fn send(request: reqwest::RequestBuilder, within: Duration) -> Reply {
    let (client, request) = request.timeout(within).build_split();
    let Ok(request) = request else {
        return Reply::Unreached("the request could not be built".into());
    };
    let size = request.body().map_or(Some(0), |body| {
        body.as_bytes().map(|bytes| bytes.len() as u64)
    });
    let listed = start(
        Feature::Connectors,
        By::Tervin,
        To::Url(request.url().as_str()),
        size,
    );
    let sent = client.execute(request).await;
    let mut response = match sent {
        Ok(response) => {
            listed.ended(Ended::Answered);
            response
        }
        Err(e) if e.is_timeout() => {
            listed.ended(Ended::TimedOut);
            return Reply::NoAnswer;
        }
        Err(e) if e.is_connect() => {
            listed.ended(Ended::NoConnection);
            return Reply::Unreached("the connection was refused or could not be made".into());
        }
        Err(e) if e.is_builder() => {
            listed.ended(Ended::NoConnection);
            return Reply::Unreached("the request could not be built".into());
        }
        Err(_) => {
            listed.ended(Ended::Failed);
            return Reply::Unreached("the request failed before an answer".into());
        }
    };
    let status = response.status().as_u16();
    let mut body = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                listed.received(chunk.len());
                let room = ANSWER_LIMIT.saturating_sub(body.len());
                body.extend_from_slice(&chunk[..chunk.len().min(room)]);
                if body.len() >= ANSWER_LIMIT {
                    break;
                }
            }
            Ok(None) => break,
            Err(e) => {
                listed.ended(Ended::CutOff);
                // A body that stopped short is not an answer, whatever its status said.
                return match e.is_timeout() {
                    true => Reply::NoAnswer,
                    false => Reply::Unreached("the answer was cut off".into()),
                };
            }
        }
    }
    Reply::Answered { status, body }
}

/// A client that follows no redirect, uses no proxy and sends a request once: HTTP/2's own
/// retry would make one press several requests.
fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .retry(reqwest::retry::never())
        .build()
        .map_err(|_| "could not start an HTTP client".to_string())
}

/// `text` with every copy of `secret` replaced, so words a server sent back can be kept and
/// drawn. A server may quote what it was sent: a token in an error, a URL in a refusal.
pub(crate) fn scrub(text: &str, secret: &str, instead: &str) -> String {
    if secret.is_empty() {
        return text.to_string();
    }
    text.replace(secret, instead)
}
