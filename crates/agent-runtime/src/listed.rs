//! The one way an HTTP request of Tervin's goes out and its answer is read, so that every one is
//! in the list of requests (#1019). It takes the address and the size of the body off the request
//! itself, and sends it exactly as `reqwest` would have.

use std::sync::Arc;

use reqwest::{Error, RequestBuilder, Response};
use tervin_core::requests::{start, By, Ended, Feature, Listed, To};

/// `request.send()`, listed under `feature`.
pub async fn send(feature: Feature, request: RequestBuilder) -> Result<Response, Error> {
    out(feature, By::Tervin, request).await
}

/// [`send`] for a client that takes a proxy from Tervin's environment, as only the one for model
/// endpoints does. Such a request may go to the proxy, one for an address on this Mac included.
pub async fn send_as_the_environment_says(
    feature: Feature,
    request: RequestBuilder,
) -> Result<Response, Error> {
    let set = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"]
        .iter()
        .flat_map(|name| {
            [
                std::env::var_os(name),
                std::env::var_os(name.to_lowercase()),
            ]
        })
        .flatten()
        .any(|proxy| !proxy.is_empty());
    let by = match set {
        true => By::TervinMaybeProxied,
        false => By::Tervin,
    };
    out(feature, by, request).await
}

async fn out(feature: Feature, by: By, request: RequestBuilder) -> Result<Response, Error> {
    let (client, request) = request.build_split();
    // One that could not be built goes nowhere, and is not listed.
    let request = request?;
    let sent = match request.body() {
        None => Some(0),
        Some(body) => body.as_bytes().map(|bytes| bytes.len() as u64),
    };
    let listed = start(feature, by, To::Url(request.url().as_str()), sent);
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
    // With the answer, so that whoever reads it adds to its row.
    response.extensions_mut().insert(Arc::new(listed));
    Ok(response)
}

/// `response.chunk()`, counted on the row of the request it answers.
pub async fn chunk(
    response: &mut Response,
) -> Result<Option<impl std::ops::Deref<Target = [u8]>>, Error> {
    let chunk = response.chunk().await?;
    if let (Some(chunk), Some(listed)) = (&chunk, response.extensions().get::<Arc<Listed>>()) {
        listed.received(chunk.len());
    }
    Ok(chunk)
}

/// The whole of an answer's body, counted the same way.
pub async fn body(response: &mut Response) -> Result<Vec<u8>, Error> {
    let mut body = Vec::new();
    while let Some(chunk) = chunk(response).await? {
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}
