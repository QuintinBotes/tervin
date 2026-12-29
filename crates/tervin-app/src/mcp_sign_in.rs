//! Signing in to an MCP server, as the protocol's authorization specification has it (#1018).
//!
//! Two presses. [`SignIns::look`] asks the server, reads where its sign-in is and answers with a
//! sheet. [`SignIns::sign_in`] opens the browser at the address on that sheet and waits on
//! `127.0.0.1` for one answer. What was looked at is kept here, so the window cannot hand back
//! another address.
//!
//! A sign-in is for one server's URL. Its tokens, and the addresses they may be sent to, are one
//! item in the Keychain; [`Drawn`], the file beside `mcp.json`, holds what Settings draws and is
//! never asked where a token goes. No type here that holds a token can be printed, and no answer,
//! error, audit row or trace line is made from one.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_runtime::{listed, McpServer};
use base64::Engine;
use parking_lot::Mutex;
use reqwest::header::{self, HeaderMap, HeaderName, HeaderValue};
use reqwest::{Client, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tervin_core::requests::{asked, Feature, To};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;

use crate::commands::{blocking, CommandError};
use crate::mcp_door::{open_older, Refusal};
use crate::mcp_reach::{address, answered, json, no_answer, shown, to_the_server, Reach, SMALL};
use crate::scf::SseReader;
use crate::variable_sets::Secrets;

type Said<T> = Result<T, String>;

/// How long a sheet may be answered. The addresses on it were looked at when it was drawn.
const SHEET_STANDS: Duration = Duration::from_secs(10 * 60);

/// How long the person has in the browser: long enough to find a password and a second factor.
const BROWSER_WAIT: Duration = Duration::from_secs(5 * 60);

/// The probe and the older transport's first event.
const SERVER_WAIT: Duration = Duration::from_secs(15);

/// How long a caller of the loopback address may take. The only honest one is on this Mac.
const HEAD_WAIT: Duration = Duration::from_secs(10);

/// A code and a `state` are under two.
const LONGEST_HEAD: usize = 16 * 1024;

/// A browser opens a connection or two ahead of asking. More than this is not a browser.
const MOST_CALLERS: usize = 16;

/// A token used this close to its end could reach the server after it.
const EARLY: i64 = 60;

/// Longer than any token seen, a JWT of many claims among them, and short of what servers take in
/// one header.
const LONGEST_TOKEN: usize = 16 * 1024;

/// What the current specification calls itself.
pub const PROTOCOL: &str = "2025-11-25";

/// How Tervin shows itself at the token endpoint.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Method {
    None,
    ClientSecretBasic,
    ClientSecretPost,
}

impl Method {
    fn name(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::ClientSecretBasic => "client_secret_basic",
            Self::ClientSecretPost => "client_secret_post",
        }
    }
}

/// Who Tervin is to one sign-in service. No `Debug`: it may hold a secret.
#[derive(Clone, Serialize, Deserialize)]
struct Known {
    id: String,
    secret: Option<String>,
    method: Method,
}

/// One sign-in, as the Keychain has it. No `Debug` and no `Display`.
#[derive(Clone, Serialize, Deserialize)]
struct Kept {
    /// The one address `access` is sent to.
    url: String,
    client: Known,
    token_endpoint: String,
    revocation_endpoint: Option<String>,
    resource: String,
    access: String,
    refresh: Option<String>,
    /// When to renew it, in Unix seconds, where the service said how long it lasts.
    renew_at: Option<i64>,
}

/// One sign-in, as Settings draws it and the file has it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Drawn {
    /// Who signed the person in.
    pub issuer: String,
    pub scopes: Vec<String>,
    /// RFC 3339.
    pub at: String,
    /// It was refused since, and what was held is deleted.
    #[serde(default)]
    pub again: bool,
}

enum Holding {
    /// Not read from the Keychain yet.
    Unread,
    Held(Box<Kept>),
    Gone,
}

/// One server's sign-in.
struct Entry {
    /// Locked for the whole of a refresh, a sign-out and the keeping of a sign-in.
    holding: tokio::sync::Mutex<Holding>,
    /// Goes up with each sign-in begun and each sign-out, so that one begun earlier and answered
    /// later does not undo what the person did since.
    turn: AtomicU64,
}

/// Why there is no token to send.
pub enum NoToken {
    /// Only the person can help.
    Again,
    Said(String),
}

pub const AGAIN: &str =
    "The sign-in to this MCP server has ended. Sign in again in Tervin: Settings, Agents, MCP servers for ACP agents.";

/// What a sign-in would do, for the person to read before it does.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Sheet {
    /// Hands back which look is being answered.
    pub ticket: String,
    pub server: String,
    pub issuer: String,
    /// The address the browser opens.
    pub opens: String,
    /// Where the answer is exchanged and later renewed.
    pub exchanges: String,
    /// Where Tervin makes itself known first. `None` where the person types a client id.
    pub registers: Option<String>,
    /// What is asked for, as the server named it. Empty where it named nothing.
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Found {
    /// It answers. `older`: over the transport of 2024-11-05.
    Answers {
        older: bool,
        signed_in: bool,
    },
    SignIn(Sheet),
}

/// What became of the tokens at the service that issued them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Revoked {
    Yes,
    NotOffered,
    /// Asked, and not confirmed: they may work until they run out.
    Failed,
    /// None were held.
    Nothing,
}

struct Service {
    issuer: String,
    authorize: Url,
    token: Url,
    register: Option<Url>,
    revoke: Option<Url>,
    /// `None` where it does not say, which means one thing (RFC 8414).
    methods: Option<Vec<String>>,
    /// It says it names itself in its answer, so an answer that does not is another's.
    names_itself: bool,
}

struct Looked {
    at: Instant,
    ticket: String,
    server: Url,
    service: Service,
    resource: String,
    scopes: Vec<String>,
}

pub struct SignIns {
    file: PathBuf,
    keychain: Arc<dyn Secrets + Send + Sync>,
    reach: Reach,
    store: Arc<block_engine::Store>,
    entries: Mutex<HashMap<String, Arc<Entry>>>,
    looked: Mutex<Option<Looked>>,
    /// What a server asked for beyond the sign-in it has, by its address, until the next one.
    more: Mutex<HashMap<String, BTreeMap<String, String>>>,
    /// Renewed, and the Keychain did not take it: gone when Tervin closes, unless it does later.
    unsaved: Mutex<HashSet<String>>,
    /// The sign-in waiting on the browser, if one is.
    waiting: Mutex<Option<Arc<Notify>>>,
    /// A read, a change and a write of the file are one act.
    writing: Mutex<()>,
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

fn random() -> Said<[u8; 32]> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "The system gave no randomness.".to_string())?;
    Ok(bytes)
}

pub fn random_hex() -> Said<String> {
    Ok(random()?.iter().map(|b| format!("{b:02x}")).collect())
}

fn url64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// `Authorization: Bearer`, marked so that nothing prints it.
fn bearer(token: &str) -> Said<HeaderValue> {
    let mut value = HeaderValue::from_str(&format!("Bearer {token}"))
        .map_err(|_| "The token cannot be put in a header.".to_string())?;
    value.set_sensitive(true);
    Ok(value)
}

/// What `mcp.json` gives the server, as headers.
pub fn configured(headers: impl IntoIterator<Item = (String, String)>) -> Said<HeaderMap> {
    let mut map = HeaderMap::new();
    for (name, value) in headers {
        let bad = || format!("The header `{name}` in mcp.json cannot be sent.");
        let key = HeaderName::from_bytes(name.as_bytes()).map_err(|_| bad())?;
        let mut value = HeaderValue::from_str(&value).map_err(|_| bad())?;
        value.set_sensitive(true);
        map.append(key, value);
    }
    Ok(map)
}

/// The `Bearer` challenge's parameters. The rest of a header is not read.
fn challenge(headers: &HeaderMap) -> BTreeMap<String, String> {
    let mut found = BTreeMap::new();
    for value in headers.get_all(header::WWW_AUTHENTICATE) {
        let Ok(text) = value.to_str() else { continue };
        let lower = text.to_ascii_lowercase();
        let Some(at) = lower.find("bearer") else {
            continue;
        };
        let mut rest = &text[at + "bearer".len()..];
        while let Some((key, after)) = rest.split_once('=') {
            let key = key.trim_matches([' ', ',', '\t']).to_ascii_lowercase();
            let after = after.trim_start();
            let (value, next) = match after.strip_prefix('"') {
                Some(quoted) => match quoted.split_once('"') {
                    Some(pair) => pair,
                    None => break,
                },
                None => after.split_once(',').unwrap_or((after, "")),
            };
            found.entry(key).or_insert_with(|| value.trim().to_string());
            rest = next;
        }
    }
    found
}

fn text(document: &Value, key: &str) -> Option<String> {
    document[key].as_str().map(str::to_string)
}

fn words(document: &Value, key: &str) -> Vec<String> {
    let list = document[key].as_array().into_iter().flatten();
    list.filter_map(|w| w.as_str().map(str::to_string))
        .collect()
}

/// Scope names in the grammar OAuth gives them, few enough to be read on a sheet.
fn readable(scopes: Vec<String>) -> Said<Vec<String>> {
    let fits = |scope: &String| {
        (1..=200).contains(&scope.len())
            && scope
                .bytes()
                .all(|b| b.is_ascii_graphic() && b != b'"' && b != b'\\')
    };
    if scopes.len() > 100 || !scopes.iter().all(fits) {
        return Err("The server asks for scopes Tervin cannot show you, so it stopped.".into());
    }
    Ok(scopes)
}

/// An issuer or a resource with and without its last slash is one.
fn same(a: &str, b: &str) -> bool {
    a.trim_end_matches('/') == b.trim_end_matches('/')
}

/// Whether `resource`, by its own word, is the server at `server` or what it is a part of.
fn covers(resource: &Url, server: &Url) -> bool {
    let over = resource.path().trim_end_matches('/');
    resource.origin() == server.origin()
        && server
            .path()
            .strip_prefix(over)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

fn at_path(url: &Url, path: &str) -> Url {
    let mut url = url.clone();
    url.set_query(None);
    url.set_fragment(None);
    url.set_path(path);
    url
}

/// OAuth's own word for a refusal, where it is one Tervin knows. Nothing else of such an answer is
/// repeated: it is an outsider's prose, and may quote what was sent.
fn known_error(word: &str) -> &'static str {
    const WORDS: [&str; 12] = [
        "access_denied",
        "invalid_client",
        "invalid_client_metadata",
        "invalid_grant",
        "invalid_redirect_uri",
        "invalid_request",
        "invalid_scope",
        "invalid_target",
        "server_error",
        "temporarily_unavailable",
        "unauthorized_client",
        "unsupported_grant_type",
    ];
    WORDS
        .into_iter()
        .find(|known| *known == word)
        .unwrap_or("for a reason Tervin does not repeat")
}

/// A refusal is either the grant's, which the person has to renew, or the service's, which passes.
enum Exchange {
    Refused(&'static str),
    Said(String),
}

impl Exchange {
    fn said(self) -> String {
        match self {
            Self::Refused(word) => format!("The sign-in service refused: {word}."),
            Self::Said(why) => why,
        }
    }
}

impl SignIns {
    pub fn new(
        file: PathBuf,
        keychain: Arc<dyn Secrets + Send + Sync>,
        store: Arc<block_engine::Store>,
    ) -> Self {
        Self {
            file,
            keychain,
            reach: Reach::default(),
            store,
            entries: Mutex::default(),
            looked: Mutex::default(),
            more: Mutex::default(),
            unsaved: Mutex::default(),
            waiting: Mutex::default(),
            writing: Mutex::default(),
        }
    }

    pub fn reach(&self) -> &Reach {
        &self.reach
    }

    // -------------------------------------------------------------- what is written down

    /// Every sign-in, by the server's address. A file that cannot be read says so: taking it for
    /// an empty one would hand a server to an agent without its sign-in and without a word.
    pub fn drawn(&self) -> Said<BTreeMap<String, Drawn>> {
        match std::fs::read(&self.file) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| format!("{} could not be parsed.", self.file.display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
            Err(e) => Err(format!("{} could not be read: {e}", self.file.display())),
        }
    }

    fn draw(&self, change: impl FnOnce(&mut BTreeMap<String, Drawn>)) -> Said<()> {
        let _writing = self.writing.lock();
        let mut all = self.drawn()?;
        change(&mut all);
        let text = serde_json::to_string_pretty(&all).map_err(|e| e.to_string())?;
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        tervin_core::paths::write_private(&self.file, text)
            .map_err(|e| format!("{} could not be written: {e}", self.file.display()))
    }

    /// One row about one press: the server without its query, and never what was issued.
    pub fn audit(&self, actor: &str, action: String, outcome: &str) {
        let written = self.store.append_audit(
            None,
            actor,
            &action,
            "completed",
            None,
            Some("tervin"),
            None,
            None,
            Some(outcome),
        );
        if let Err(e) = written {
            tracing::warn!("an MCP sign-in's audit row was not written: {e}");
        }
    }

    fn entry(&self, url: &str) -> Arc<Entry> {
        let mut entries = self.entries.lock();
        Arc::clone(entries.entry(url.to_string()).or_insert_with(|| {
            Arc::new(Entry {
                holding: tokio::sync::Mutex::new(Holding::Unread),
                turn: AtomicU64::new(0),
            })
        }))
    }

    /// Whether what is held for `url` is only in memory.
    pub fn unsaved(&self, url: &str) -> bool {
        self.unsaved.lock().contains(url)
    }

    /// Whether `answer` asks for more than the sign-in to `url` allows, which the next
    /// [`Self::look`] then draws a sheet for.
    pub fn wants_more(&self, url: &str, answer: &Response) -> bool {
        let asked = challenge(answer.headers());
        let more = asked
            .get("error")
            .is_some_and(|e| e == "insufficient_scope");
        if more {
            self.more.lock().insert(url.to_string(), asked);
        }
        more
    }

    /// macOS may ask the person first, so not on a thread anything else waits for.
    async fn keychain<T: Send + 'static>(
        &self,
        act: impl FnOnce(&dyn Secrets) -> Said<T> + Send + 'static,
    ) -> Said<T> {
        let keychain = Arc::clone(&self.keychain);
        blocking(move || act(&*keychain).map_err(|why| CommandError::new("keychain", why)))
            .await
            .map_err(|e| e.message)
    }

    async fn read<'a>(&self, url: &str, holding: &'a mut Holding) -> Said<&'a mut Holding> {
        if matches!(holding, Holding::Unread) {
            let account = url.to_string();
            let found = self.keychain(move |k| k.get(&account)).await?;
            // The address inside is what says where it goes, whatever the item is filed under.
            let kept = found
                .and_then(|text| serde_json::from_str::<Kept>(&text).ok())
                .filter(|kept| kept.url == url);
            *holding = kept.map_or(Holding::Gone, |k| Holding::Held(Box::new(k)));
        }
        Ok(holding)
    }

    async fn put(&self, kept: &Kept) -> Said<()> {
        let account = kept.url.clone();
        let text = serde_json::to_string(kept)
            .map_err(|_| "The sign-in could not be kept.".to_string())?;
        self.keychain(move |k| k.put(&account, &text)).await
    }

    // -------------------------------------------------------------- the token, for one request

    /// The header to send to `url`. `refused` is the one the server has just answered 401 to,
    /// which asks for a new one unless another request has already fetched it.
    pub async fn token(
        &self,
        url: &str,
        refused: Option<&HeaderValue>,
    ) -> Result<HeaderValue, NoToken> {
        let entry = self.entry(url);
        let mut holding = entry.holding.lock().await;
        let kept = match self.read(url, &mut holding).await.map_err(NoToken::Said)? {
            Holding::Held(kept) => Kept::clone(kept),
            _ => return Err(NoToken::Again),
        };
        let current = bearer(&kept.access).map_err(NoToken::Said)?;
        if self.unsaved(url) && self.put(&kept).await.is_ok() {
            self.unsaved.lock().remove(url);
        }
        let ended = kept.renew_at.is_some_and(|at| at <= now());
        if !ended && refused != Some(&current) {
            return Ok(current);
        }
        let Some(refresh) = kept.refresh.clone() else {
            return Err(self.ended(url, &mut holding).await);
        };
        let form = [
            ("grant_type", "refresh_token".to_string()),
            ("refresh_token", refresh),
            ("resource", kept.resource.clone()),
        ];
        match self.exchange(kept, &form).await {
            Ok((kept, _)) => {
                let header = bearer(&kept.access).map_err(NoToken::Said)?;
                // In memory it stands whatever the Keychain says: the old one is spent.
                if let Err(why) = self.put(&kept).await {
                    tracing::warn!("a renewed MCP sign-in is not in the Keychain: {why}");
                    self.unsaved.lock().insert(url.to_string());
                } else {
                    self.unsaved.lock().remove(url);
                }
                *holding = Holding::Held(Box::new(kept));
                Ok(header)
            }
            Err(Exchange::Refused(_)) => Err(self.ended(url, &mut holding).await),
            Err(Exchange::Said(why)) => Err(NoToken::Said(why)),
        }
    }

    /// Nothing held for `url` works any more: delete it and say so in Settings.
    async fn ended(&self, url: &str, holding: &mut Holding) -> NoToken {
        *holding = Holding::Gone;
        self.unsaved.lock().remove(url);
        let account = url.to_string();
        if let Err(why) = self.keychain(move |k| k.forget(&account)).await {
            tracing::warn!("a refused MCP sign-in is still in the Keychain: {why}");
        }
        let written = self.draw(|all| {
            if let Some(one) = all.get_mut(url) {
                one.again = true;
            }
        });
        if let Err(why) = written {
            tracing::warn!("{why}");
        }
        NoToken::Again
    }

    /// One question to the token endpoint. `kept` comes back with what was issued in it, beside
    /// the scopes the service says it gave.
    async fn exchange(
        &self,
        mut kept: Kept,
        form: &[(&'static str, String)],
    ) -> Result<(Kept, Option<Vec<String>>), Exchange> {
        let said = Exchange::Said;
        let server = Url::parse(&kept.url).map_err(|_| said("No server.".into()))?;
        let url = address(&kept.token_endpoint, "The token address").map_err(said)?;
        let answer = self
            .post(&url, &server, &kept.client, form)
            .await
            .map_err(said)?;
        let status = answer.status();
        // 408 and 429 are 4xx, and are about now and not about the grant.
        let passes = matches!(
            status,
            StatusCode::REQUEST_TIMEOUT | StatusCode::TOO_MANY_REQUESTS
        );
        if status.is_client_error() && !passes {
            let body = json(answer, SMALL, &url).await.unwrap_or_default();
            // Only these are about what is held. Any other, a page that is not there for a minute
            // among them, leaves the sign-in as it was.
            return Err(match body["error"].as_str() {
                Some(word @ ("invalid_grant" | "invalid_client" | "unauthorized_client")) => {
                    Exchange::Refused(known_error(word))
                }
                Some(word) => said(format!(
                    "The sign-in service refused: {}.",
                    known_error(word)
                )),
                None => said(answered(status, &url)),
            });
        }
        if status != StatusCode::OK {
            return Err(said(answered(status, &url)));
        }
        let body = json(answer, SMALL, &url).await.map_err(said)?;
        let usable = |token: &String| {
            (1..=LONGEST_TOKEN).contains(&token.len())
                && token.bytes().all(|b| b.is_ascii_graphic())
        };
        let kind = body["token_type"].as_str().unwrap_or_default();
        let access = text(&body, "access_token").filter(usable);
        let (Some(access), true) = (access, kind.eq_ignore_ascii_case("bearer")) else {
            return Err(said(format!(
                "{} answered without a bearer token Tervin can use.",
                shown(&url)
            )));
        };
        kept.access = access;
        // One that is not given again stays as it is.
        if let Some(refresh) = text(&body, "refresh_token").filter(usable) {
            kept.refresh = Some(refresh);
        }
        // Early only where it can be renewed, and never so early that each request would.
        let early = kept.refresh.as_ref().map_or(0, |_| EARLY);
        kept.renew_at = body["expires_in"]
            .as_i64()
            .filter(|s| *s > 0)
            .map(|s| now().saturating_add(s - early.min(s / 2)));
        let scopes = text(&body, "scope")
            .map(|s| s.split_whitespace().map(str::to_string).collect::<Vec<_>>())
            .and_then(|s| readable(s).ok());
        Ok((kept, scopes))
    }

    /// A form to the sign-in service, as the client it knows.
    async fn post(
        &self,
        url: &Url,
        server: &Url,
        client: &Known,
        form: &[(&'static str, String)],
    ) -> Said<Response> {
        let mut form: Vec<(&str, &str)> = form.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let secret = client.secret.as_deref().unwrap_or_default();
        let mut request = self.reach.client(url, server).await?.post(url.clone());
        if client.method == Method::ClientSecretBasic {
            // Encoded first, as RFC 6749 section 2.3.1 has it.
            let coded = |text: &str| -> String {
                reqwest::Url::parse_with_params("x:/", [("a", text)])
                    .ok()
                    .and_then(|u| u.query().map(|q| q[2..].to_string()))
                    .unwrap_or_default()
            };
            request = request.basic_auth(coded(&client.id), Some(coded(secret)));
        } else {
            form.push(("client_id", &client.id));
        }
        if client.method == Method::ClientSecretPost {
            form.push(("client_secret", secret));
        }
        let request = request
            .header(header::ACCEPT, "application/json")
            .form(&form);
        listed::send(Feature::McpSignIn, request)
            .await
            .map_err(|e| no_answer(&e, url))
    }

    // -------------------------------------------------------------- looking

    /// Ask the server at `server.url`, and where it wants a sign-in read what that would be. Sends
    /// one or two requests to the server and, for a sign-in, a few reads to the addresses named.
    pub async fn look(&self, server: &McpServer) -> Said<Found> {
        server.check()?;
        let url = server
            .checked_url()
            .filter(|_| server.is_remote())
            .ok_or("This server is a program on this Mac. It has no sign-in Tervin can do.")?;
        if let Some(variable) = &server.bearer_token_env {
            return Err(format!(
                "This server is given the token in the variable `{variable}`, so Tervin does not \
                 sign in to it. Take `bearerTokenEnv` out of its entry in mcp.json first."
            ));
        }
        *self.looked.lock() = None;
        let at = Url::parse(&url).map_err(|_| "Not an address.".to_string())?;
        let client = to_the_server()?;
        let headers = configured(server.headers.clone())?;
        let mut token = if self.drawn()?.contains_key(&url) {
            match self.token(&url, None).await {
                Ok(token) => Some(token),
                Err(NoToken::Again) => None,
                Err(NoToken::Said(why)) => return Err(why),
            }
        } else {
            None
        };
        // Twice at most: a token the server no longer takes is renewed once.
        let mut renewed = false;
        let challenged = loop {
            let mut headers = headers.clone();
            if let Some(token) = &token {
                headers.insert(header::AUTHORIZATION, token.clone());
            }
            match probe(&client, &at, server.is_older(), headers).await? {
                Probe::Answers { older } => {
                    let more = self.more.lock().get(&url).cloned();
                    if let Some(more) = more.filter(|_| token.is_some()) {
                        break self.beside(&url, more)?;
                    }
                    return Ok(Found::Answers {
                        older,
                        signed_in: token.is_some(),
                    });
                }
                Probe::Refused(status, headers) => {
                    if status == StatusCode::UNAUTHORIZED && token.is_some() && !renewed {
                        renewed = true;
                        token = self.token(&url, token.as_ref()).await.ok();
                        continue;
                    }
                    break self.beside(&url, challenge(&headers))?;
                }
            }
        };
        let looked = self.discover(at, &challenged).await?;
        let service = &looked.service;
        let sheet = Sheet {
            ticket: looked.ticket.clone(),
            server: shown(&looked.server),
            issuer: service.issuer.clone(),
            opens: shown(&service.authorize),
            exchanges: shown(&service.token),
            registers: service.register.as_ref().map(shown),
            scopes: looked.scopes.clone(),
        };
        *self.looked.lock() = Some(looked);
        Ok(Found::SignIn(sheet))
    }

    /// Where the server asks for more than the sign-in to `url` has, that beside what it has:
    /// allowing one thing would otherwise take another back.
    fn beside(
        &self,
        url: &str,
        mut asked: BTreeMap<String, String>,
    ) -> Said<BTreeMap<String, String>> {
        if asked
            .get("error")
            .is_some_and(|e| e == "insufficient_scope")
        {
            let mut all = self.drawn()?.remove(url).map_or(vec![], |d| d.scopes);
            let new = asked.get("scope").cloned().unwrap_or_default();
            for scope in new.split_whitespace() {
                if !all.iter().any(|had| had == scope) {
                    all.push(scope.to_string());
                }
            }
            asked.insert("scope".into(), all.join(" "));
        }
        Ok(asked)
    }

    async fn discover(&self, server: Url, asked: &BTreeMap<String, String>) -> Said<Looked> {
        let mut places = Vec::new();
        match asked.get("resource_metadata") {
            Some(named) => places.push(address(named, "What the server says about itself")?),
            None => {
                let well_known = "/.well-known/oauth-protected-resource";
                let path = server.path().trim_end_matches('/');
                places.push(at_path(&server, &format!("{well_known}{path}")));
                if !path.is_empty() {
                    places.push(at_path(&server, well_known));
                }
            }
        }
        let mut about = None;
        for place in &places {
            about = self.reach.document(place, &server).await?;
            if about.is_some() {
                break;
            }
        }
        let own = {
            let mut own = server.clone();
            own.set_fragment(None);
            let text = own.to_string();
            match own.path() {
                "/" => text.trim_end_matches('/').to_string(),
                _ => text,
            }
        };
        let (issuer, resource, supported) = match &about {
            Some(about) => {
                let resource = text(about, "resource").unwrap_or_default();
                let covered = address(&resource, "The resource").is_ok_and(|r| covers(&r, &server));
                if !covered {
                    return Err(
                        "What this server says about itself is about another server, so Tervin \
                         did not go on: a token for one must not go to the other."
                            .into(),
                    );
                }
                let issuer = words(about, "authorization_servers")
                    .into_iter()
                    .next()
                    .ok_or("The server asks for a sign-in and does not say where.")?;
                (issuer, resource, words(about, "scopes_supported"))
            }
            // The protocol's revision of March 2025: the server is its own sign-in service.
            None => (
                server.origin().ascii_serialization(),
                own.clone(),
                Vec::new(),
            ),
        };
        let service = self.service(&issuer, &server).await?;
        let scopes = match asked.get("scope") {
            Some(scope) => scope.split_whitespace().map(str::to_string).collect(),
            None => supported,
        };
        Ok(Looked {
            at: Instant::now(),
            ticket: random_hex()?,
            server,
            service,
            resource,
            scopes: readable(scopes)?,
        })
    }

    async fn service(&self, issuer: &str, server: &Url) -> Said<Service> {
        let base = address(issuer, "The sign-in service")?;
        let path = base.path().trim_end_matches('/').to_string();
        let oauth = "/.well-known/oauth-authorization-server";
        let openid = "/.well-known/openid-configuration";
        let mut places = vec![format!("{oauth}{path}"), format!("{openid}{path}")];
        if !path.is_empty() {
            places.push(format!("{path}{openid}"));
        }
        let mut found = None;
        for place in places {
            found = self.reach.document(&at_path(&base, &place), server).await?;
            if found.is_some() {
                break;
            }
        }
        let about = found.ok_or_else(|| {
            format!(
                "The server asks for a sign-in, and {} does not say how it is done, so Tervin \
                 cannot do it. An agent's own sign-in, or a token in a variable, may still work.",
                shown(&base)
            )
        })?;
        if !text(&about, "issuer").is_some_and(|said| same(&said, issuer)) {
            return Err(format!(
                "What {} serves is another service's, so Tervin did not go on.",
                shown(&base)
            ));
        }
        if !words(&about, "code_challenge_methods_supported").contains(&"S256".to_string()) {
            return Err(format!(
                "{} does not say it supports PKCE with S256, which the protocol asks for, so \
                 Tervin did not go on.",
                shown(&base)
            ));
        }
        let place = |key: &str| {
            text(&about, key)
                .map(|url| address(&url, &format!("Its `{key}`")))
                .transpose()
        };
        let missing = |key: &str| format!("{} gives no `{key}`.", shown(&base));
        let service = Service {
            issuer: issuer.to_string(),
            authorize: place("authorization_endpoint")?
                .ok_or_else(|| missing("authorization_endpoint"))?,
            token: place("token_endpoint")?.ok_or_else(|| missing("token_endpoint"))?,
            register: place("registration_endpoint")?,
            revoke: place("revocation_endpoint")?,
            methods: about
                .get("token_endpoint_auth_methods_supported")
                .map(|_| words(&about, "token_endpoint_auth_methods_supported")),
            names_itself: about["authorization_response_iss_parameter_supported"] == true,
        };
        // Ours are added to it, and a second one of either would leave which is meant to chance.
        let ours = |(key, _): (std::borrow::Cow<str>, _)| ASKED.contains(&&*key);
        if service.authorize.query_pairs().any(ours) {
            return Err("The sign-in address already carries parts of a request.".into());
        }
        // Looked at before the sheet is drawn, and again as each is used.
        let mut named = vec![&service.authorize, &service.token];
        named.extend(&service.register);
        named.extend(&service.revoke);
        for url in named {
            self.reach.client(url, server).await?;
        }
        Ok(service)
    }

    // -------------------------------------------------------------- signing in

    /// Sign in as the sheet with `ticket` said, with `client_id` where the person typed one. `open`
    /// is handed the browser's address once and is the only thing that is.
    pub async fn sign_in(
        &self,
        ticket: &str,
        client_id: Option<String>,
        open: impl FnOnce(&Url) -> Said<()>,
    ) -> Said<()> {
        let looked = {
            let mut held = self.looked.lock();
            match held.take() {
                Some(l) if l.ticket == ticket && l.at.elapsed() < SHEET_STANDS => l,
                other => {
                    *held = other;
                    return Err(
                        "That sheet is no longer the one Tervin read. Press Check again.".into(),
                    );
                }
            }
        };
        let turn = self.next_turn(looked.server.as_str());
        let stop = Arc::new(Notify::new());
        if let Some(earlier) = self.waiting.lock().replace(Arc::clone(&stop)) {
            earlier.notify_one();
        }
        let done = tokio::select! {
            done = self.through_the_browser(&looked, client_id, open, &stop, turn) => done,
            () = stop.notified() => Err("The sign-in was cancelled.".into()),
        };
        self.past_waiting(&stop);
        let outcome = if done.is_ok() {
            "signed in"
        } else {
            "not signed in"
        };
        self.audit(
            "user",
            format!("MCP sign-in: {}", shown(&looked.server)),
            outcome,
        );
        done
    }

    fn next_turn(&self, url: &str) -> u64 {
        self.entry(url).turn.fetch_add(1, Ordering::SeqCst) + 1
    }

    /// From here a Cancel is too late for this one.
    fn past_waiting(&self, stop: &Arc<Notify>) {
        let mut waiting = self.waiting.lock();
        if waiting.as_ref().is_some_and(|w| Arc::ptr_eq(w, stop)) {
            *waiting = None;
        }
    }

    /// Stop waiting for the browser, and close the address it would have come back to.
    pub fn cancel(&self) {
        if let Some(waiting) = self.waiting.lock().take() {
            waiting.notify_one();
        }
    }

    async fn through_the_browser(
        &self,
        looked: &Looked,
        client_id: Option<String>,
        open: impl FnOnce(&Url) -> Said<()>,
        stop: &Arc<Notify>,
        turn: u64,
    ) -> Said<()> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(|e| format!("Tervin could not open a local address: {e}."))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Tervin could not open a local address: {e}."))?
            .port();
        let back = format!("http://{}:{port}{CALLBACK}", Ipv4Addr::LOCALHOST);
        let typed = client_id
            .map(|id| id.trim().to_string())
            .filter(|id| !id.is_empty());
        let service = &looked.service;
        let client = match (typed, &service.register) {
            (Some(id), _) if id.len() > 2048 || !id.bytes().all(|b| b.is_ascii_graphic()) => {
                return Err("That is not a client id.".into())
            }
            (Some(id), _) => Known {
                id,
                secret: None,
                method: Method::None,
            },
            (None, Some(at)) => self.register(at, looked, &back).await?,
            (None, None) => {
                return Err(
                    "This service knows only clients it was told of. Give a client id.".into(),
                )
            }
        };

        let (verifier, state) = (url64(&random()?), random_hex()?);
        let mut address = service.authorize.clone();
        address
            .query_pairs_mut()
            .append_pair("response_type", "code")
            .append_pair("client_id", &client.id)
            .append_pair("redirect_uri", &back)
            .append_pair("state", &state)
            .append_pair("code_challenge", &url64(&Sha256::digest(&verifier)))
            .append_pair("code_challenge_method", "S256")
            .append_pair("resource", &looked.resource);
        if !looked.scopes.is_empty() {
            address
                .query_pairs_mut()
                .append_pair("scope", &looked.scopes.join(" "));
        }
        self.reach.client(&address, &looked.server).await?;
        open(&address)?;
        asked(
            Feature::McpSignIn,
            "your browser",
            To::Url(address.as_str()),
        );

        let answer = tokio::time::timeout(BROWSER_WAIT, wait(listener, port, &state))
            .await
            .map_err(|_| "Nothing came back from the browser within five minutes.".to_string())?;
        // Dropped halfway through what follows, the Keychain could hold what nothing draws.
        self.past_waiting(stop);
        let from_another = match &answer.issuer {
            Some(said) => !same(said, &service.issuer),
            None => service.names_itself,
        };
        if from_another {
            return Err("The answer came from another sign-in service, so it was not used.".into());
        }
        let code = answer
            .code
            .map_err(|word| format!("The sign-in page said no: {word}."))?;

        let fresh = Kept {
            url: looked.server.to_string(),
            client,
            token_endpoint: service.token.to_string(),
            revocation_endpoint: service.revoke.as_ref().map(Url::to_string),
            resource: looked.resource.clone(),
            access: String::new(),
            refresh: None,
            renew_at: None,
        };
        let form = [
            ("grant_type", "authorization_code".to_string()),
            ("code", code),
            ("redirect_uri", back),
            ("code_verifier", verifier),
            ("resource", looked.resource.clone()),
        ];
        let (kept, given) = self.exchange(fresh, &form).await.map_err(Exchange::said)?;
        self.keep(kept, looked, given, turn).await
    }

    /// From here nothing waits on the outside, so a sign-in is whole or is not there.
    async fn keep(
        &self,
        kept: Kept,
        looked: &Looked,
        given: Option<Vec<String>>,
        turn: u64,
    ) -> Said<()> {
        let url = kept.url.clone();
        let entry = self.entry(&url);
        let mut holding = entry.holding.lock().await;
        if entry.turn.load(Ordering::SeqCst) != turn {
            drop(holding);
            self.revoke(&kept).await;
            return Err(
                "You signed out or began again meanwhile, so this one was not kept.".into(),
            );
        }
        self.put(&kept).await.map_err(|why| {
            format!("You are signed in there, and Tervin could not keep it. {why}")
        })?;
        let drawn = Drawn {
            issuer: looked.service.issuer.clone(),
            scopes: given.unwrap_or_else(|| looked.scopes.clone()),
            at: tervin_core::now().to_rfc3339(),
            again: false,
        };
        let written = self.draw(|all| {
            all.insert(url.clone(), drawn);
        });
        if let Err(why) = written {
            *holding = Holding::Gone;
            let _ = self.keychain(move |k| k.forget(&url)).await;
            return Err(why);
        }
        *holding = Holding::Held(Box::new(kept));
        self.more.lock().remove(&url);
        self.unsaved.lock().remove(&url);
        Ok(())
    }

    /// Make Tervin known to the service for this one sign-in: the address it comes back to has a
    /// port of its own each time.
    async fn register(&self, at: &Url, looked: &Looked, back: &str) -> Said<Known> {
        let method = match &looked.service.methods {
            None => Method::ClientSecretBasic,
            Some(offered) => [
                Method::None,
                Method::ClientSecretPost,
                Method::ClientSecretBasic,
            ]
            .into_iter()
            .find(|m| offered.iter().any(|o| o == m.name()))
            .ok_or("The service takes no way of naming a client that Tervin has.")?,
        };
        let mut asked = json!({
            "client_name": "Tervin",
            "redirect_uris": [back],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": method.name(),
            "application_type": "native",
        });
        if !looked.scopes.is_empty() {
            asked["scope"] = looked.scopes.join(" ").into();
        }
        let request = self
            .reach
            .client(at, &looked.server)
            .await?
            .post(at.clone())
            .header(header::ACCEPT, "application/json")
            .json(&asked);
        let answer = listed::send(Feature::McpSignIn, request)
            .await
            .map_err(|e| no_answer(&e, at))?;
        let status = answer.status();
        if !matches!(status, StatusCode::OK | StatusCode::CREATED) {
            let body = json(answer, SMALL, at).await.unwrap_or_default();
            let word = known_error(body["error"].as_str().unwrap_or_default());
            return Err(format!(
                "{} did not register Tervin ({}): {word}.",
                shown(at),
                status.as_u16()
            ));
        }
        let body = json(answer, SMALL, at).await?;
        let usable =
            |v: &String| (1..=2048).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_graphic());
        let id = text(&body, "client_id")
            .filter(usable)
            .ok_or_else(|| format!("{} registered Tervin and gave no client id.", shown(at)))?;
        let secret = text(&body, "client_secret").filter(usable);
        let said: Option<Method> =
            serde_json::from_value(body["token_endpoint_auth_method"].clone()).ok();
        let method = match said.unwrap_or(method) {
            _ if secret.is_none() => Method::None,
            method => method,
        };
        Ok(Known { id, secret, method })
    }

    // -------------------------------------------------------------- signing out

    /// Ask the service to end the tokens where it offers that, and delete them here whatever it
    /// answers. An open door has none at its next request.
    pub async fn sign_out(&self, url: &str) -> Said<Revoked> {
        // Before the lock: one that is being answered now is then not kept.
        self.next_turn(url);
        let entry = self.entry(url);
        let mut holding = entry.holding.lock().await;
        let kept = match self.read(url, &mut holding).await {
            Ok(Holding::Held(kept)) => Some(Kept::clone(kept)),
            _ => None,
        };
        // Before the service is asked, which can take its whole time: nothing uses it from here.
        *holding = Holding::Gone;
        self.unsaved.lock().remove(url);
        self.more.lock().remove(url);
        let account = url.to_string();
        let forgotten = self.keychain(move |k| k.forget(&account)).await;
        let written = match &forgotten {
            // Still drawn where the item stays, so that a person can press again.
            Err(_) => Ok(()),
            Ok(()) => self.draw(|all| {
                all.remove(url);
            }),
        };
        let revoked = match kept {
            Some(kept) => self.revoke(&kept).await,
            None => Revoked::Nothing,
        };
        let at = Url::parse(url).map_or_else(|_| String::new(), |u| shown(&u));
        let outcome = if forgotten.is_ok() {
            "signed out"
        } else {
            "still in the Keychain"
        };
        self.audit("user", format!("MCP sign-out: {at}"), outcome);
        forgotten.map_err(|why| {
            format!("The tokens are still in your Keychain, under “Tervin MCP sign-in”. {why}")
        })?;
        written?;
        Ok(revoked)
    }

    async fn revoke(&self, kept: &Kept) -> Revoked {
        let Some(at) = &kept.revocation_endpoint else {
            return Revoked::NotOffered;
        };
        let (Ok(at), Ok(server)) = (address(at, "It"), Url::parse(&kept.url)) else {
            return Revoked::Failed;
        };
        // The longer-lived one first; RFC 7009 has it take the other along, and not all do.
        let tokens = [
            ("refresh_token", kept.refresh.as_ref()),
            ("access_token", Some(&kept.access)),
        ];
        let mut all = true;
        for (hint, token) in tokens {
            let Some(token) = token else { continue };
            let form = [
                ("token", token.clone()),
                ("token_type_hint", hint.to_string()),
            ];
            let said = self.post(&at, &server, &kept.client, &form).await;
            all &= said.is_ok_and(|a| a.status() == StatusCode::OK);
        }
        if all {
            Revoked::Yes
        } else {
            Revoked::Failed
        }
    }
}

const ASKED: [&str; 8] = [
    "response_type",
    "client_id",
    "redirect_uri",
    "state",
    "code_challenge",
    "code_challenge_method",
    "resource",
    "scope",
];

// ------------------------------------------------------------------ asking the server

enum Probe {
    Answers { older: bool },
    Refused(StatusCode, HeaderMap),
}

fn wants_a_sign_in(answer: &Response) -> bool {
    match answer.status() {
        StatusCode::UNAUTHORIZED => true,
        StatusCode::FORBIDDEN => challenge(answer.headers())
            .get("error")
            .is_some_and(|e| e == "insufficient_scope"),
        _ => false,
    }
}

/// The first message of a session, and nothing after it: first as the current transport has it,
/// then, where that is refused as the specification lists, as the older one does.
async fn probe(client: &Client, url: &Url, older: bool, headers: HeaderMap) -> Said<Probe> {
    if !older {
        let request = client
            .post(url.clone())
            .headers(headers.clone())
            .header(header::ACCEPT, "application/json, text/event-stream")
            .json(&json!({
                "jsonrpc": "2.0", "id": 1, "method": "initialize",
                "params": { "protocolVersion": PROTOCOL, "capabilities": {},
                            "clientInfo": { "name": "Tervin", "version": "0" } },
            }))
            .timeout(SERVER_WAIT);
        let answer = listed::send(Feature::McpSignIn, request)
            .await
            .map_err(|e| no_answer(&e, url))?;
        if wants_a_sign_in(&answer) {
            return Ok(Probe::Refused(answer.status(), answer.headers().clone()));
        }
        match answer.status() {
            StatusCode::OK => {
                if speaks_mcp(answer, url).await? {
                    return Ok(Probe::Answers { older: false });
                }
                return Err(format!(
                    "{} answers, and not as an MCP server does.",
                    shown(url)
                ));
            }
            StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED => {}
            status => return Err(answered(status, url)),
        }
    }
    let opened = tokio::time::timeout(
        SERVER_WAIT,
        open_older(Feature::McpSignIn, client, url, headers),
    )
    .await
    .map_err(|_| format!("{} did not answer in time.", shown(url)))?;
    match opened {
        Ok(_) => Ok(Probe::Answers { older: true }),
        Err(Refusal::Answered(answer)) if wants_a_sign_in(&answer) => {
            Ok(Probe::Refused(answer.status(), answer.headers().clone()))
        }
        Err(Refusal::Answered(answer)) => Err(answered(answer.status(), url)),
        Err(Refusal::Said(why)) => Err(why),
    }
}

/// Whether the answer to `initialize` is one: a JSON-RPC message, as JSON or in an event stream.
async fn speaks_mcp(mut answer: Response, url: &Url) -> Said<bool> {
    let kind = answer.headers().get(header::CONTENT_TYPE);
    let kind = kind.map(|k| k.as_bytes().to_ascii_lowercase());
    let is = |start: &[u8]| kind.as_ref().is_some_and(|k| k.starts_with(start));
    if is(b"application/json") {
        let said = json(answer, SMALL, url).await?;
        return Ok(said["jsonrpc"] == "2.0");
    }
    if !is(b"text/event-stream") {
        return Ok(false);
    }
    let mut reader = SseReader::default();
    let mut read = 0;
    while let Some(chunk) = listed::chunk(&mut answer)
        .await
        .map_err(|e| no_answer(&e, url))?
    {
        read += chunk.len();
        let messages = reader.feed(&chunk).unwrap_or_default();
        let one = |data: &str| {
            serde_json::from_str::<Value>(data).is_ok_and(|said| said["jsonrpc"] == "2.0")
        };
        if messages.iter().any(|m| one(&m.data)) {
            return Ok(true);
        }
        if read > SMALL {
            break;
        }
    }
    Ok(false)
}

// ------------------------------------------------------------------ the browser's answer

const CALLBACK: &str = "/callback";

struct Answer {
    code: Result<String, &'static str>,
    issuer: Option<String>,
}

/// The first request with the right `state`. Any other is answered and changes nothing, so another
/// page or program cannot end a sign-in by asking first. Dropped, it closes the address.
async fn wait(listener: TcpListener, port: u16, state: &str) -> Answer {
    let expected: [u8; 32] = Sha256::digest(state).into();
    let mut callers = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            caller = listener.accept(), if callers.len() < MOST_CALLERS => match caller {
                Ok((caller, _)) => {
                    callers.spawn(answer(caller, port, expected));
                }
                Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
            },
            Some(done) = callers.join_next(), if !callers.is_empty() => {
                if let Ok(Some(answer)) = done {
                    return answer;
                }
            }
        }
    }
}

async fn answer(mut caller: TcpStream, port: u16, expected: [u8; 32]) -> Option<Answer> {
    let head = tokio::time::timeout(HEAD_WAIT, read_head(&mut caller))
        .await
        .ok()??;
    let answer = read_answer(&head, port, &expected);
    let (status, said) = match &answer {
        Some(Answer { code: Ok(_), .. }) => (
            "200 OK",
            "Tervin has the answer. Close this page and go back to Tervin.",
        ),
        Some(_) => (
            "200 OK",
            "The sign-in was refused. Close this page and go back to Tervin.",
        ),
        None => ("404 Not Found", "There is nothing here."),
    };
    let page = format!(
        "HTTP/1.1 {status}\r\ncontent-type: text/plain; charset=utf-8\r\ncontent-length: {}\r\n\
         cache-control: no-store\r\nreferrer-policy: no-referrer\r\n\
         x-content-type-options: nosniff\r\nconnection: close\r\n\r\n{said}",
        said.len()
    );
    let _ = tokio::time::timeout(HEAD_WAIT, async {
        caller.write_all(page.as_bytes()).await?;
        caller.shutdown().await
    })
    .await;
    answer
}

async fn read_head(caller: &mut TcpStream) -> Option<Vec<u8>> {
    let mut head = Vec::new();
    loop {
        if caller.read_buf(&mut head).await.ok()? == 0 || head.len() > LONGEST_HEAD {
            return None;
        }
        if head.windows(4).any(|part| part == b"\r\n\r\n") {
            return Some(head);
        }
    }
}

fn read_answer(head: &[u8], port: u16, expected: &[u8; 32]) -> Option<Answer> {
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut request = httparse::Request::new(&mut headers);
    request
        .parse(head)
        .ok()
        .filter(httparse::Status::is_complete)?;
    let here = format!("{}:{port}", Ipv4Addr::LOCALHOST);
    let hosts: Vec<_> = request
        .headers
        .iter()
        .filter(|h| h.name.eq_ignore_ascii_case("host"))
        .collect();
    let target = request.path?;
    if request.method != Some("GET")
        || !matches!(hosts[..], [host] if host.value == here.as_bytes())
        || !target.starts_with('/')
    {
        return None;
    }
    let url = Url::parse(&format!("http://{here}{target}")).ok()?;
    if url.path() != CALLBACK {
        return None;
    }
    let one = |name: &str| {
        let mut all = url.query_pairs().filter(|(key, _)| key == name);
        let first = all.next().map(|(_, value)| value.into_owned());
        // Two of one name is not an answer to choose from.
        first.filter(|_| all.next().is_none())
    };
    // By digest, so the time a wrong one takes says nothing about the right one.
    if Sha256::digest(one("state")?)[..] != expected[..] {
        return None;
    }
    let code = match (one("code"), one("error")) {
        (Some(code), None) if !code.is_empty() => Ok(code),
        (_, Some(word)) => Err(known_error(&word)),
        _ => return None,
    };
    Some(Answer {
        code,
        issuer: one("iss"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_challenge_is_read_whatever_its_order_and_quotes() {
        let read = |text: &str| {
            let mut headers = HeaderMap::new();
            headers.insert(header::WWW_AUTHENTICATE, text.parse().unwrap());
            challenge(&headers)
        };
        let both = read(
            r#"Bearer error="invalid_token", resource_metadata="https://a.example/x?y=1,2", scope="files:read files:write""#,
        );
        assert_eq!(both["resource_metadata"], "https://a.example/x?y=1,2");
        assert_eq!(both["scope"], "files:read files:write");
        assert_eq!(read("bearer scope=read, realm=x")["scope"], "read");
        assert!(read("Basic realm=\"x\"").is_empty());
        assert!(read("Bearer scope=\"never closed").is_empty());
    }

    #[test]
    fn a_resource_covers_only_its_own_paths_on_its_own_origin() {
        let url = |text: &str| Url::parse(text).unwrap();
        let server = url("https://a.example/team/mcp");
        for yes in [
            "https://a.example/team/mcp",
            "https://a.example/team",
            "https://a.example/",
        ] {
            assert!(covers(&url(yes), &server), "{yes}");
        }
        for no in [
            "https://b.example/team/mcp",
            "https://a.example/tea",
            "https://a.example/team/mcp/more",
            "http://a.example/team/mcp",
            "https://a.example:8443/team/mcp",
        ] {
            assert!(!covers(&url(no), &server), "{no}");
        }
    }

    #[test]
    fn only_the_right_state_on_this_address_is_an_answer() {
        let expected: [u8; 32] = Sha256::digest("right").into();
        let ask = |line: &str, host: &str| {
            let head = format!("{line} HTTP/1.1\r\nHost: {host}\r\n\r\n");
            read_answer(head.as_bytes(), 9000, &expected)
        };
        let here = "127.0.0.1:9000";
        let good = ask("GET /callback?code=c&state=right&iss=https%3A%2F%2Fa", here).unwrap();
        assert_eq!(good.code, Ok("c".into()));
        assert_eq!(good.issuer.as_deref(), Some("https://a"));
        let no = ask("GET /callback?error=access_denied&state=right", here).unwrap();
        assert_eq!(no.code, Err("access_denied"));
        // An outsider's words are not repeated.
        let odd = ask("GET /callback?error=%3Cscript%3E&state=right", here).unwrap();
        assert_eq!(odd.code, Err("for a reason Tervin does not repeat"));
        for (line, host) in [
            ("GET /callback?code=c&state=wrong", here),
            ("GET /callback?code=c", here),
            ("GET /callback?code=c&state=right&state=right", here),
            ("GET /callback?code=c&code=d&state=right", here),
            ("GET /other?code=c&state=right", here),
            ("POST /callback?code=c&state=right", here),
            ("GET /callback?code=c&state=right", "evil.example:9000"),
        ] {
            assert!(ask(line, host).is_none(), "{line} {host}");
        }
    }
}
