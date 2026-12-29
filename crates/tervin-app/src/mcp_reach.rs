//! Which addresses may be asked about an MCP server, and one bounded way to ask (#1018).
//!
//! A server says where its sign-in is, and that sign-in says where everything else is, so both are
//! an outsider's words. Each such address is https to a public name whose every answer is public,
//! and the connection is held to the answers that were looked at. Two are let through without
//! that: the origin the person typed themselves, and this machine where the server is on it too.
//!
//! No redirect is followed, no proxy is used and nothing is sent twice by the client. What a
//! refusal says is Tervin's own words: an error of the client's names the address, query included.

use std::sync::Arc;
use std::time::Duration;

use agent_runtime::{listed, mcp::is_loopback};
pub use reqwest::Url;
use reqwest::{Client, Response, StatusCode};
use serde_json::Value;
use tervin_core::requests::Feature;

use crate::commands::blocking;
use crate::preview::Site;
use crate::preview_guard::{public_addresses, Internet};

/// For one whole question that is not an MCP request. Each answer is a small JSON document, and a
/// person is waiting for it. Looking the name up has as long again, before it.
const ANSWER_WAIT: Duration = Duration::from_secs(15);

const CONNECT_WAIT: Duration = Duration::from_secs(10);

/// Metadata, a registration and a token answer are each under a few kilobytes.
pub const SMALL: usize = 256 * 1024;

/// One page of a registry: a hundred entries of the 2026 one are about 300 KB.
pub const PAGE: usize = 4 * 1024 * 1024;

type Said<T> = Result<T, String>;

#[derive(Clone, Default)]
pub struct Reach {
    internet: Arc<Internet>,
}

fn on_this_mac(url: &Url) -> bool {
    url.host_str().is_some_and(is_loopback)
}

/// As it may be shown and written down: no query, which can hold a key.
pub fn shown(url: &Url) -> String {
    let mut url = url.clone();
    url.set_query(None);
    url.set_fragment(None);
    url.to_string()
}

fn builder() -> reqwest::ClientBuilder {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .retry(reqwest::retry::never())
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .no_zstd()
        .referer(false)
        .connect_timeout(CONNECT_WAIT)
}

const NO_CLIENT: &str = "Tervin could not set up HTTPS.";

/// To the server itself, for as long as a request takes: a tool may run for an hour.
pub fn to_the_server() -> Said<Client> {
    builder().build().map_err(|_| NO_CLIENT.into())
}

/// `text` as an address somebody else gave, for what `what` names.
pub fn address(text: &str, what: &str) -> Said<Url> {
    let url = Url::parse(text).map_err(|_| format!("{what} is not an address."))?;
    if text.len() > 2048 || !url.username().is_empty() || url.password().is_some() {
        return Err(format!(
            "{what} is too long, or carries a user name, so it was not used."
        ));
    }
    if url.fragment().is_some() {
        return Err(format!("{what} carries a fragment, so it was not used."));
    }
    Ok(url)
}

impl Reach {
    /// A client held to where `url` leads, or why `server` may not send anybody there.
    pub async fn client(&self, url: &Url, server: &Url) -> Said<Client> {
        let builder = builder().timeout(ANSWER_WAIT);
        let build = |b: reqwest::ClientBuilder| b.build().map_err(|_| NO_CLIENT.to_string());
        if url.origin() == server.origin() || (on_this_mac(server) && on_this_mac(url)) {
            return build(builder);
        }
        let refused = |why: &str| {
            Err(format!(
                "The server names {}, {why}, so nothing was sent there.",
                shown(url)
            ))
        };
        if url.scheme() != "https" {
            return refused("which is not https");
        }
        let (Some(host), Some(port)) = (url.host_str(), url.port_or_known_default()) else {
            return refused("which names no host");
        };
        let host = host.to_string();
        let (internet, site) = (
            Arc::clone(&self.internet),
            Site {
                host: host.clone(),
                port,
            },
        );
        // Off the async worker: the system's resolver blocks.
        let look_up = blocking(move || Ok(public_addresses(&site, &internet)));
        let Ok(Ok(Some(found))) = tokio::time::timeout(ANSWER_WAIT, look_up).await else {
            return refused("which is not a public address, or could not be looked up");
        };
        let at: Vec<_> = found.into_iter().map(|ip| (ip, port).into()).collect();
        build(builder.resolve_to_addrs(&host, &at).https_only(true))
    }

    /// The JSON document at `url`, or `None` where there is none.
    pub async fn document(&self, url: &Url, server: &Url) -> Said<Option<Value>> {
        let client = self.client(url, server).await?;
        let request = client.get(url.clone()).header("accept", "application/json");
        let answer = listed::send(Feature::McpReach, request)
            .await
            .map_err(|e| no_answer(&e, url))?;
        match answer.status() {
            StatusCode::OK => json(answer, SMALL, url).await.map(Some),
            // Only these say there is nothing here and to look at the next place.
            StatusCode::NOT_FOUND
            | StatusCode::METHOD_NOT_ALLOWED
            | StatusCode::BAD_REQUEST
            | StatusCode::UNAUTHORIZED
            | StatusCode::FORBIDDEN => Ok(None),
            status => Err(answered(status, url)),
        }
    }

    /// One page of a registry the person typed the address of, asked for on a press. Nothing goes
    /// but the request: no cookie, no name of this program and no word but the ones they typed.
    pub async fn registry(&self, address: &str, words: &str) -> Said<(Url, Value)> {
        let mut url = self::address(address.trim(), "That")?;
        if url.scheme() != "https" && !(url.scheme() == "http" && on_this_mac(&url)) {
            return Err("Give an https address, or http on this Mac.".into());
        }
        if url.query().is_some() {
            return Err("Give the registry's address without a query.".into());
        }
        let path = url.path().trim_end_matches('/').to_string();
        url.set_path(&format!("{path}/v0.1/servers"));
        url.query_pairs_mut()
            .append_pair("limit", "100")
            .append_pair("version", "latest");
        if !words.trim().is_empty() {
            url.query_pairs_mut().append_pair("search", words.trim());
        }
        // Typed by the person, so it stands for itself, as the server's own origin does.
        let client = self.client(&url, &url).await?;
        let request = client.get(url.clone()).header("accept", "application/json");
        let answer = listed::send(Feature::McpReach, request)
            .await
            .map_err(|e| no_answer(&e, &url))?;
        if answer.status() != StatusCode::OK {
            return Err(answered(answer.status(), &url));
        }
        let page = json(answer, PAGE, &url).await?;
        Ok((url, page))
    }
}

pub fn answered(status: StatusCode, url: &Url) -> String {
    let at = shown(url);
    if status.is_redirection() {
        return format!(
            "{at} sent Tervin on to another address, which it does not follow. If the server has \
             moved, use its new address."
        );
    }
    format!("{at} answered {}.", status.as_u16())
}

pub fn no_answer(e: &reqwest::Error, url: &Url) -> String {
    let at = shown(url);
    if e.is_timeout() {
        format!("{at} did not answer in time.")
    } else if e.is_connect() {
        format!(
            "{at} could not be reached, or its certificate was not accepted. Tervin uses no proxy \
             here."
        )
    } else {
        format!("{at} closed the connection without an answer.")
    }
}

/// The body as JSON, read up to `most` and never quoted.
pub async fn json(mut answer: Response, most: usize, url: &Url) -> Said<Value> {
    let mut body = Vec::new();
    while let Some(chunk) = listed::chunk(&mut answer)
        .await
        .map_err(|e| no_answer(&e, url))?
    {
        if body.len() + chunk.len() > most {
            return Err(format!("{} sent more than Tervin reads.", shown(url)));
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body)
        .map_err(|_| format!("{} answered with something that is not JSON.", shown(url)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn looking_up(ip: &'static str) -> Reach {
        Reach {
            internet: Arc::new(Internet {
                look_up: Box::new(move |_| Ok(vec![ip.parse().unwrap()])),
                ..Internet::default()
            }),
        }
    }

    #[tokio::test]
    async fn an_address_the_server_names_is_public_https_unless_the_server_is_on_this_mac() {
        let url = |text: &str| Url::parse(text).unwrap();
        let far = url("https://mcp.example.com/mcp");
        let near = url("http://127.0.0.1:9000/mcp");
        let public = looking_up("93.184.216.34");

        for (named, server) in [
            ("https://auth.example.org/token", &far),
            ("https://auth.example.org/token", &near),
            ("https://mcp.example.com/token", &far),
            ("http://127.0.0.1:9001/token", &near),
            ("http://localhost:9001/token", &near),
        ] {
            assert!(public.client(&url(named), server).await.is_ok(), "{named}");
        }
        for (named, server) in [
            ("http://auth.example.org/token", &far),
            ("http://127.0.0.1:9001/token", &far),
            ("https://127.0.0.1/token", &far),
            ("https://localhost/token", &far),
            ("https://10.0.0.8/token", &far),
            ("https://10.0.0.8/token", &near),
            ("http://192.168.1.1/token", &near),
            ("https://router.local/token", &far),
            ("https://vault.internal/token", &far),
            ("https://[::1]/token", &far),
        ] {
            assert!(public.client(&url(named), server).await.is_err(), "{named}");
        }
        // A public name that leads somewhere private, as a rebinding answer does.
        for ip in ["10.0.0.8", "127.0.0.1", "169.254.169.254"] {
            let private = looking_up(ip);
            let named = url("https://auth.example.org/token");
            let why = private.client(&named, &far).await.unwrap_err();
            assert!(why.contains("not a public address"), "{why}");
        }
    }

    #[test]
    fn what_is_shown_of_an_address_has_no_query() {
        let url = Url::parse("https://a.example/x?key=secret").unwrap();
        assert_eq!(shown(&url), "https://a.example/x");
    }
}
