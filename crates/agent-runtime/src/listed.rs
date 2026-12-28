//! The one way an HTTP request of Tervin's goes out and its answer is read, so that every one is
//! in the list of requests (#1019). It takes the address and the size of the body off the request
//! itself, and sends it exactly as `reqwest` would have.

use std::sync::Arc;

use reqwest::{Error, RequestBuilder, Response, Url};
use tervin_core::requests::{start, By, Ended, Feature, Listed, To};

/// `request.send()`, listed under `feature`.
pub async fn send(feature: Feature, request: RequestBuilder) -> Result<Response, Error> {
    out(feature, |_| By::Tervin, request).await
}

/// [`send`] for a client that takes a proxy from Tervin's environment, as only the one for model
/// endpoints does. Such a request may go to the proxy, one for an address on this Mac included.
pub async fn send_as_the_environment_says(
    feature: Feature,
    request: RequestBuilder,
) -> Result<Response, Error> {
    let by = |url: &Url| match maybe_proxied(url, |name| std::env::var(name).ok()) {
        true => By::TervinMaybeProxied,
        false => By::Tervin,
    };
    out(feature, by, request).await
}

/// Whether the variables name a proxy for `url`. An exception written as a range or a part of a
/// name is not read, and leaves it at maybe.
fn maybe_proxied(url: &Url, env: impl Fn(&str) -> Option<String>) -> bool {
    let set = |name: &str| {
        [name.to_lowercase(), name.to_string()]
            .iter()
            .find_map(|name| env(name).filter(|value| !value.is_empty()))
    };
    let own = match url.scheme() {
        "https" => "HTTPS_PROXY",
        _ => "HTTP_PROXY",
    };
    let host = url.host_str().unwrap_or_default();
    set(own).or_else(|| set("ALL_PROXY")).is_some()
        && !set("NO_PROXY").is_some_and(|direct| {
            direct
                .split(',')
                .map(str::trim)
                .any(|name| name == "*" || name.eq_ignore_ascii_case(host))
        })
}

async fn out(
    feature: Feature,
    by: impl Fn(&Url) -> By,
    request: RequestBuilder,
) -> Result<Response, Error> {
    let (client, request) = request.build_split();
    // One that could not be built goes nowhere, and is not listed.
    let request = request?;
    let sent = match request.body() {
        None => Some(0),
        Some(body) => body.as_bytes().map(|bytes| bytes.len() as u64),
    };
    let url = request.url().clone();
    let listed = start(feature, by(&url), To::Url(url.as_str()), sent);
    let mut response = client.execute(request).await.inspect_err(|e| {
        listed.ended(if e.is_connect() || e.is_builder() {
            Ended::NoConnection
        } else if e.is_timeout() {
            Ended::TimedOut
        } else {
            Ended::Failed
        });
    })?;
    listed.ended(Ended::Answered);
    // A redirect was followed, and it may have taken the body along a second time.
    if *response.url() != url {
        listed.repeated();
    }
    // With the answer, so that whoever reads it adds to its row.
    response.extensions_mut().insert(Arc::new(listed));
    Ok(response)
}

/// `response.chunk()`, counted on the row of the request it answers.
pub async fn chunk(
    response: &mut Response,
) -> Result<Option<impl std::ops::Deref<Target = [u8]>>, Error> {
    let chunk = response.chunk().await;
    if let Some(listed) = response.extensions().get::<Arc<Listed>>() {
        match &chunk {
            Ok(Some(chunk)) => listed.received(chunk.len()),
            Ok(None) => {}
            Err(_) => listed.ended(Ended::CutOff),
        }
    }
    chunk
}

/// The whole of an answer's body, counted the same way.
pub async fn body(response: &mut Response) -> Result<Vec<u8>, Error> {
    let mut body = Vec::new();
    while let Some(chunk) = chunk(response).await? {
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_proxy_that_is_not_for_an_address_is_not_said_to_have_taken_it() {
        let near = Url::parse("http://127.0.0.1:1234/v1").unwrap();
        let said = |set: &[(&str, &str)]| {
            maybe_proxied(&near, |name| {
                let found = set.iter().find(|(known, _)| *known == name);
                found.map(|(_, value)| value.to_string())
            })
        };
        let proxy = "http://proxy.example:8080";
        assert!(said(&[("HTTP_PROXY", proxy)]));
        assert!(said(&[("all_proxy", proxy), ("NO_PROXY", "other.example")]));
        assert!(!said(&[]));
        assert!(!said(&[("HTTP_PROXY", "")]));
        assert!(!said(&[("HTTPS_PROXY", proxy)]), "it is not for http");
        assert!(!said(&[
            ("HTTP_PROXY", proxy),
            ("NO_PROXY", "a.example, 127.0.0.1")
        ]));
    }
}
