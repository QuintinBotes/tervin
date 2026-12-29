//! The address on this Mac an agent is given in place of an MCP server it cannot be sent to
//! directly (#1018): one the person signed in to, or one that speaks the older transport.
//!
//! One door is one server for one session. It listens on `127.0.0.1` at a port of its own, answers
//! only the stand-in that session was handed, and closes when the agent's process ends. The agent
//! speaks streamable HTTP to it. Behind it Tervin asks that one server again from checked parts,
//! with the token where there is a sign-in, and streams the answer back. No redirect is followed,
//! so the token goes nowhere else.
//!
//! The older transport (2024-11-05) is one long `GET` that carries every answer, and a second
//! address, which its first event names, that takes the questions. A door keeps one such pair for
//! each session the agent begins, and gives each answer to the request it is for.

use std::collections::{HashMap, VecDeque};
use std::net::Ipv4Addr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::listed;
use agent_runtime::mcp::{Door, DoorAsk, McpDoors};
use parking_lot::Mutex;
use reqwest::header::{self, HeaderMap, HeaderName, HeaderValue};
use reqwest::{Client, Method, Response, StatusCode, Url};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tervin_core::requests::Feature;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;

use crate::mcp_reach::{answered, no_answer, shown, to_the_server};
use crate::mcp_sign_in::{configured, random_hex, NoToken, SignIns, AGAIN};
use crate::scf::{Message, SseReader};

/// The start of every stand-in, so one met in a file or a log says what it is.
pub const STAND_IN: &str = "tervin-mcp-stand-in-";

const PATH: &str = "/mcp";

/// A request line and headers, as `secret_address.rs` has it.
const LONGEST_HEAD: usize = 16 * 1024;

/// One JSON-RPC message, which may carry a file an agent writes.
const LONGEST_MESSAGE: usize = 8 * 1024 * 1024;

/// How long a caller may take to say what it wants. The only honest one is on this Mac.
const HEAD_WAIT: Duration = Duration::from_secs(30);

/// Requests at once: an agent's listening stream and its tool calls beside each other.
const MOST_AT_ONCE: usize = 64;

/// Sessions with one older server at once. An agent has one, and one more after each it lost.
const MOST_SESSIONS: usize = 8;

/// Until the older transport's first event, and for each question handed to it.
const SERVER_WAIT: Duration = Duration::from_secs(30);

/// Messages the server sends of its own accord while nobody listens. The oldest go.
const MOST_WAITING: usize = 256;

/// What the agent's request adds to the one Tervin makes, beside every `mcp-` header.
const PASSED_ON: [&str; 5] = [
    "accept",
    "accept-language",
    "content-type",
    "last-event-id",
    "user-agent",
];

/// What comes back beside every `mcp-` header. Not `WWW-Authenticate`: the sign-in is the person's
/// and the agent would begin one of its own.
const PASSED_BACK: [&str; 5] = [
    "allow",
    "cache-control",
    "content-encoding",
    "content-type",
    "retry-after",
];

/// Doors, for the ACP adapter.
pub struct Doors(pub Arc<SignIns>);

impl McpDoors for Doors {
    /// A file that cannot be read counts as one: [`Self::open`] then refuses with the reason, where
    /// handing the server over without its sign-in would say nothing.
    fn signed_in(&self, url: &str) -> bool {
        self.0.drawn().map_or(true, |all| all.contains_key(url))
    }

    fn open(&self, ask: DoorAsk) -> Result<Door, String> {
        if ask.signed_in && self.0.drawn()?.get(&ask.url).is_none_or(|one| one.again) {
            return Err(AGAIN.into());
        }
        let no = |e: std::io::Error| format!("Tervin could not open a local address: {e}.");
        let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(no)?;
        listener.set_nonblocking(true).map_err(no)?;
        let listener = TcpListener::from_std(listener).map_err(no)?;
        let port = listener.local_addr().map_err(no)?.port();
        let stand_in = format!("{STAND_IN}{}", random_hex()?);
        let room = Arc::new(Room {
            sign_ins: ask.signed_in.then(|| Arc::clone(&self.0)),
            url: Url::parse(&ask.url).map_err(|_| "its address cannot be read.".to_string())?,
            text: ask.url,
            headers: configured(ask.headers)?,
            client: to_the_server()?,
            older: AtomicBool::new(ask.older),
            sessions: Mutex::default(),
            stand_in: Sha256::digest(&stand_in).into(),
            port,
        });
        let serving = tokio::spawn(serve(listener, room)).abort_handle();
        Ok(Door {
            url: format!("http://{}:{port}{PATH}", Ipv4Addr::LOCALHOST),
            stand_in,
            open: Box::new(Open(serving)),
        })
    }
}

/// The listener goes with it, and every connection and session it holds.
struct Open(tokio::task::AbortHandle);

impl Drop for Open {
    fn drop(&mut self) {
        self.0.abort();
    }
}

struct Room {
    sign_ins: Option<Arc<SignIns>>,
    url: Url,
    /// `url` as it was checked, which a sign-in is filed under.
    text: String,
    headers: HeaderMap,
    client: Client,
    /// Known from `mcp.json`, or found out when the server refused the current transport.
    older: AtomicBool,
    sessions: Mutex<HashMap<String, Arc<Older>>>,
    stand_in: [u8; 32],
    port: u16,
}

/// A refusal in Tervin's words: a status and a sentence.
type No = (StatusCode, String);

fn no<T>(status: StatusCode, why: impl Into<String>) -> Result<T, No> {
    Err((status, why.into()))
}

async fn serve(listener: TcpListener, room: Arc<Room>) {
    let mut calls = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            caller = listener.accept(), if calls.len() < MOST_AT_ONCE => match caller {
                Ok((caller, _)) => {
                    calls.spawn(answer(Arc::clone(&room), caller));
                }
                Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
            },
            Some(_) = calls.join_next(), if !calls.is_empty() => {}
        }
    }
}

/// What a caller asked for, checked. No part of the request is copied across but these.
struct Ask {
    method: Method,
    headers: HeaderMap,
    body: Vec<u8>,
}

impl Ask {
    fn session(&self) -> Option<&str> {
        self.headers.get(SESSION)?.to_str().ok()
    }
}

const SESSION: HeaderName = HeaderName::from_static("mcp-session-id");

/// One request on one connection, so nothing that follows it can be read as another.
async fn answer(room: Arc<Room>, mut caller: TcpStream) {
    let read = tokio::time::timeout(HEAD_WAIT, read(&room, &mut caller)).await;
    let done = match read {
        Ok(Some(Ok(ask))) => pass(&room, ask, &mut caller).await,
        Ok(Some(Err(no))) => Err(no),
        Ok(None) | Err(_) => return,
    };
    if let Err((status, why)) = done {
        let said = format!("Tervin: {why}\n");
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/plain; charset=utf-8"),
        );
        let _ = whole(&mut caller, status, &headers, said.as_bytes()).await;
        // A body that was refused is still on its way, and closing over it would reset the
        // connection before the caller read why.
        let mut rest = [0u8; 4096];
        let _ = tokio::time::timeout(Duration::from_secs(1), async {
            while caller.read(&mut rest).await.is_ok_and(|n| n > 0) {}
        })
        .await;
    }
}

async fn read(room: &Room, caller: &mut TcpStream) -> Option<Result<Ask, No>> {
    let mut bytes = Vec::new();
    let end = loop {
        if caller.read_buf(&mut bytes).await.ok()? == 0 {
            return None;
        }
        match bytes.windows(4).position(|part| part == b"\r\n\r\n") {
            Some(at) if at < LONGEST_HEAD => break at + 4,
            None if bytes.len() < LONGEST_HEAD => {}
            _ => {
                return Some(no(
                    StatusCode::BAD_REQUEST,
                    "the request's head is too long.",
                ))
            }
        }
    };
    let (mut ask, length) = match head(room, &bytes[..end]) {
        Ok(read) => read,
        Err(no) => return Some(Err(no)),
    };
    let mut body = bytes.split_off(end);
    if body.len() > length {
        return Some(no(StatusCode::BAD_REQUEST, "one request to a connection."));
    }
    while body.len() < length {
        if caller.read_buf(&mut body).await.ok()? == 0 {
            return None;
        }
    }
    body.truncate(length);
    ask.body = body;
    Some(Ok(ask))
}

/// The head, and how long the body is.
fn head(room: &Room, bytes: &[u8]) -> Result<(Ask, usize), No> {
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut request = httparse::Request::new(&mut headers);
    if !matches!(request.parse(bytes), Ok(httparse::Status::Complete(_))) {
        return no(
            StatusCode::BAD_REQUEST,
            "this is not a request it can read.",
        );
    }
    let all = |name: &str| -> Vec<&[u8]> {
        request
            .headers
            .iter()
            .filter(|h| h.name.eq_ignore_ascii_case(name))
            .map(|h| h.value)
            .collect()
    };
    // First, so a caller without the right learns nothing else. By digest, so the time a wrong
    // one takes says nothing about the right one.
    let token = match all("authorization")[..] {
        [one] => one
            .split_at_checked(7)
            .filter(|(scheme, _)| scheme.eq_ignore_ascii_case(b"bearer "))
            .map(|(_, token)| token),
        _ => None,
    };
    if token.is_none_or(|token| Sha256::digest(token)[..] != room.stand_in[..]) {
        return no(
            StatusCode::FORBIDDEN,
            "this address is for the agent it was made for. Nothing was sent.",
        );
    }
    let here = format!("{}:{}", Ipv4Addr::LOCALHOST, room.port);
    // A page in a browser sends an `Origin`, and no agent does.
    if all("host")[..] != [here.as_bytes()] || !all("origin").is_empty() {
        return no(StatusCode::FORBIDDEN, "this address is not for a web page.");
    }
    if request.path != Some(PATH) {
        return no(StatusCode::NOT_FOUND, "there is nothing at this address.");
    }
    let method = match request.method {
        Some("POST") => Method::POST,
        Some("GET") => Method::GET,
        Some("DELETE") => Method::DELETE,
        _ => return no(StatusCode::METHOD_NOT_ALLOWED, "POST, GET or DELETE."),
    };
    if !all("transfer-encoding").is_empty() {
        return no(StatusCode::LENGTH_REQUIRED, "give the message's length.");
    }
    let length = match all("content-length")[..] {
        [] => Some(0),
        [one] => std::str::from_utf8(one).ok().and_then(|l| l.parse().ok()),
        _ => None,
    };
    let length = match length {
        Some(length) if length <= LONGEST_MESSAGE => length,
        Some(_) => return no(StatusCode::PAYLOAD_TOO_LARGE, "the message is over 8 MiB."),
        None => {
            return no(
                StatusCode::BAD_REQUEST,
                "the message's length is not a number.",
            )
        }
    };
    let mut passed = HeaderMap::new();
    for h in request.headers.iter() {
        let name = h.name.to_ascii_lowercase();
        if !PASSED_ON.contains(&&*name) && !name.starts_with("mcp-") {
            continue;
        }
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_bytes(h.value),
        ) {
            passed.append(name, value);
        }
    }
    let ask = Ask {
        method,
        headers: passed,
        body: Vec::new(),
    };
    Ok((ask, length))
}

async fn pass(room: &Arc<Room>, ask: Ask, caller: &mut TcpStream) -> Result<(), No> {
    let message: Option<Value> = match ask.method {
        Method::POST => match serde_json::from_slice(&ask.body) {
            Ok(message) => Some(message),
            Err(_) => return no(StatusCode::BAD_REQUEST, "the message is not JSON."),
        },
        _ => None,
    };
    let begins = message
        .as_ref()
        .is_some_and(|m| m["method"] == "initialize");
    if !room.older.load(Ordering::SeqCst) {
        let sent = room.ask(ask.method.clone(), &room.url, &ask.headers, &ask.body);
        let answer = until_gone(caller, sent).await??;
        let refused = matches!(
            answer.status(),
            StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED
        );
        // As the specification has a client find the older kind, and only for a first message.
        if begins && refused {
            if let Ok(begun) = begin(room, &ask.headers).await {
                room.older.store(true, Ordering::SeqCst);
                return first(room, begun, ask, message, caller).await;
            }
        }
        return stream(caller, answer, &room.url).await;
    }
    if begins {
        let begun = until_gone(caller, begin(room, &ask.headers)).await??;
        return first(room, begun, ask, message, caller).await;
    }
    let session = match ask.session() {
        None => {
            return no(
                StatusCode::BAD_REQUEST,
                "a session begins with `initialize`.",
            )
        }
        Some(id) => room.sessions.lock().get(id).cloned(),
    };
    // What the protocol answers for a session that is over: the agent then begins another.
    let Some(session) = session.filter(|s| !s.over()) else {
        return no(StatusCode::NOT_FOUND, "that session is over.");
    };
    match ask.method {
        Method::DELETE => {
            if let Some(id) = ask.session() {
                room.sessions.lock().remove(id);
            }
            whole(caller, StatusCode::NO_CONTENT, &HeaderMap::new(), b"").await
        }
        Method::GET => {
            let (tx, rx) = mpsc::channel(MOST_WAITING);
            session.listen(tx);
            events(caller, None, rx).await;
            Ok(())
        }
        _ => hand_on(room, &session, None, ask, message, caller)
            .await
            .map(drop),
    }
}

/// `what`, unless the caller goes first: nobody is left to answer, and what the server does with
/// a question it has is its own.
async fn until_gone<T>(
    caller: &mut TcpStream,
    what: impl std::future::Future<Output = T>,
) -> Result<T, No> {
    let mut rest = [0u8; 1];
    tokio::select! {
        done = what => Ok(done),
        _ = caller.read(&mut rest) => no(StatusCode::BAD_REQUEST, "the caller went."),
    }
}

impl Room {
    /// One request to the server, with the token where there is a sign-in, and once more with a
    /// new one where the server no longer takes it.
    async fn ask(
        &self,
        method: Method,
        url: &Url,
        passed: &HeaderMap,
        body: &[u8],
    ) -> Result<Response, No> {
        let mut token = self.token(None).await?;
        let mut again = false;
        loop {
            let mut headers = passed.clone();
            // What `mcp.json` says wins over what the agent sends.
            for name in self.headers.keys() {
                headers.remove(name);
            }
            for (name, value) in &self.headers {
                headers.append(name.clone(), value.clone());
            }
            if let Some(token) = &token {
                headers.insert(header::AUTHORIZATION, token.clone());
            }
            let mut request = self
                .client
                .request(method.clone(), url.clone())
                .headers(headers);
            if method == Method::POST {
                request = request.body(body.to_vec());
            }
            let answer = listed::send(Feature::McpDoor, request)
                .await
                .map_err(|e| (StatusCode::BAD_GATEWAY, no_answer(&e, url)))?;
            let status = answer.status();
            if status.is_redirection() {
                return no(StatusCode::BAD_GATEWAY, answered(status, url));
            }
            if status == StatusCode::UNAUTHORIZED {
                if token.is_none() {
                    return no(
                        StatusCode::FORBIDDEN,
                        format!(
                            "{} asks for a sign-in. The person can do it in Tervin: Settings, \
                             Agents, MCP servers for ACP agents.",
                            shown(url)
                        ),
                    );
                }
                if again {
                    return no(StatusCode::FORBIDDEN, AGAIN);
                }
                again = true;
                token = self.token(token.as_ref()).await?;
                continue;
            }
            if let Some(sign_ins) = &self.sign_ins {
                if status == StatusCode::FORBIDDEN && sign_ins.wants_more(&self.text, &answer) {
                    return no(
                        StatusCode::FORBIDDEN,
                        "the server asks for more than the person signed in for. They can allow it \
                         with Check in Tervin: Settings, Agents, MCP servers for ACP agents.",
                    );
                }
            }
            return Ok(answer);
        }
    }

    async fn token(&self, refused: Option<&HeaderValue>) -> Result<Option<HeaderValue>, No> {
        let Some(sign_ins) = &self.sign_ins else {
            return Ok(None);
        };
        let (sign_ins, url) = (Arc::clone(sign_ins), self.text.clone());
        let refused = refused.cloned();
        // On its own: an agent that hangs up in the middle of a renewal would otherwise lose the
        // new token after the old one was spent.
        let token = tokio::spawn(async move { sign_ins.token(&url, refused.as_ref()).await });
        let token = token
            .await
            .unwrap_or_else(|_| Err(NoToken::Said("The token could not be renewed.".into())));
        match token {
            Ok(token) => Ok(Some(token)),
            Err(NoToken::Again) => no(StatusCode::FORBIDDEN, AGAIN),
            Err(NoToken::Said(why)) => no(StatusCode::BAD_GATEWAY, why),
        }
    }
}

// ------------------------------------------------------------------ writing back

async fn whole(
    caller: &mut TcpStream,
    status: StatusCode,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(), No> {
    let mut out = started(status, headers);
    if status != StatusCode::NO_CONTENT {
        out.extend_from_slice(format!("content-length: {}\r\n", body.len()).as_bytes());
    }
    out.extend_from_slice(b"\r\n");
    out.extend_from_slice(body);
    // A caller that went is told nothing, and there is nobody else to tell.
    let _ = caller.write_all(&out).await;
    let _ = caller.shutdown().await;
    Ok(())
}

fn started(status: StatusCode, headers: &HeaderMap) -> Vec<u8> {
    let mut out = format!("HTTP/1.1 {status}\r\nconnection: close\r\n").into_bytes();
    for (name, value) in headers {
        out.extend_from_slice(name.as_str().as_bytes());
        out.extend_from_slice(b": ");
        out.extend_from_slice(value.as_bytes());
        out.extend_from_slice(b"\r\n");
    }
    out
}

/// One piece, framed so that an answer cut off is not taken for a whole one.
async fn piece(caller: &mut TcpStream, bytes: &[u8]) -> bool {
    let mut out = format!("{:x}\r\n", bytes.len()).into_bytes();
    out.extend_from_slice(bytes);
    out.extend_from_slice(b"\r\n");
    caller.write_all(&out).await.is_ok()
}

/// The server's answer as it comes, until it ends or the agent goes.
async fn stream(caller: &mut TcpStream, mut answer: Response, url: &Url) -> Result<(), No> {
    let mut headers = HeaderMap::new();
    for (name, value) in answer.headers() {
        if PASSED_BACK.contains(&name.as_str()) || name.as_str().starts_with("mcp-") {
            headers.append(name.clone(), value.clone());
        }
    }
    let status = answer.status();
    if status.is_informational() {
        return no(StatusCode::BAD_GATEWAY, answered(status, url));
    }
    if matches!(status, StatusCode::NO_CONTENT | StatusCode::ACCEPTED) {
        return whole(caller, status, &headers, b"").await;
    }
    let mut out = started(status, &headers);
    out.extend_from_slice(b"transfer-encoding: chunked\r\n\r\n");
    if caller.write_all(&out).await.is_err() {
        return Ok(());
    }
    let mut rest = [0u8; 1];
    loop {
        tokio::select! {
            chunk = listed::chunk(&mut answer) => match chunk {
                Ok(Some(chunk)) if chunk.is_empty() => {}
                Ok(Some(chunk)) => {
                    if !piece(caller, &chunk).await {
                        return Ok(());
                    }
                }
                Ok(None) => break,
                Err(_) => return Ok(()),
            },
            _ = caller.read(&mut rest) => return Ok(()),
        }
    }
    let _ = caller.write_all(b"0\r\n\r\n").await;
    let _ = caller.shutdown().await;
    Ok(())
}

/// A message, and whether it is the answer the request waits for.
type Told = (String, bool);

/// Messages as an event stream, until no more can come or the agent goes. Whether the answer was
/// among them: where one was waited for and did not come, the stream is cut off and not ended, so
/// that the agent does not take it for a whole one.
async fn events(
    caller: &mut TcpStream,
    session: Option<&str>,
    mut messages: mpsc::Receiver<Told>,
) -> bool {
    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/event-stream"),
    );
    if let Some(id) = session.and_then(|id| HeaderValue::from_str(id).ok()) {
        headers.insert(SESSION, id);
    }
    let mut out = started(StatusCode::OK, &headers);
    out.extend_from_slice(b"transfer-encoding: chunked\r\n\r\n");
    if caller.write_all(&out).await.is_err() {
        return false;
    }
    let mut rest = [0u8; 1];
    loop {
        tokio::select! {
            message = messages.recv() => match message {
                Some((message, answer)) => {
                    let event = format!("event: message\ndata: {message}\n\n");
                    if !piece(caller, event.as_bytes()).await {
                        return false;
                    }
                    if answer {
                        break;
                    }
                }
                None => return false,
            },
            _ = caller.read(&mut rest) => return false,
        }
    }
    let _ = caller.write_all(b"0\r\n\r\n").await;
    let _ = caller.shutdown().await;
    true
}

// ------------------------------------------------------------------ the older transport

/// Why there is no stream: the server's own answer, or what went wrong in Tervin's words.
pub enum Refusal {
    Answered(Box<Response>),
    Said(String),
}

/// An open stream and where its questions go.
pub struct Stream {
    endpoint: Url,
    answer: Response,
    reader: SseReader,
    /// What came with the first event.
    rest: Vec<Message>,
}

/// Open the older transport's stream at `url` and read its first event.
pub async fn open_older(
    feature: Feature,
    client: &Client,
    url: &Url,
    headers: HeaderMap,
) -> Result<Stream, Refusal> {
    let request = client
        .get(url.clone())
        .headers(headers)
        .header(header::ACCEPT, "text/event-stream");
    let answer = listed::send(feature, request)
        .await
        .map_err(|e| Refusal::Said(no_answer(&e, url)))?;
    first_event(answer, url).await
}

async fn first_event(mut answer: Response, url: &Url) -> Result<Stream, Refusal> {
    if answer.status() != StatusCode::OK {
        return Err(Refusal::Answered(Box::new(answer)));
    }
    let not_one = || {
        Refusal::Said(format!(
            "{} is not an MCP server of either kind.",
            shown(url)
        ))
    };
    let kind = answer.headers().get(header::CONTENT_TYPE);
    if !kind.is_some_and(|k| {
        k.as_bytes()
            .to_ascii_lowercase()
            .starts_with(b"text/event-stream")
    }) {
        return Err(not_one());
    }
    let mut reader = SseReader::default();
    loop {
        let chunk = listed::chunk(&mut answer)
            .await
            .map_err(|e| Refusal::Said(no_answer(&e, url)))?
            .ok_or_else(not_one)?;
        let mut messages = reader.feed(&chunk).map_err(|_| not_one())?.into_iter();
        let Some(first) = messages.next() else {
            continue;
        };
        if first.event != "endpoint" {
            return Err(not_one());
        }
        // Where every question and the token go from here, so it is the server's own origin or
        // nothing.
        let endpoint = url
            .join(first.data.trim())
            .ok()
            .filter(|to| to.origin() == url.origin())
            .filter(|to| to.username().is_empty() && to.password().is_none())
            .ok_or_else(|| {
                Refusal::Said(format!(
                    "{} sends its questions to another address, which Tervin does not follow.",
                    shown(url)
                ))
            })?;
        return Ok(Stream {
            endpoint,
            answer,
            reader,
            rest: messages.collect(),
        });
    }
}

/// One session with a server of the older kind.
struct Older {
    endpoint: Url,
    held: Mutex<Held>,
    reading: Mutex<Option<tokio::task::AbortHandle>>,
}

#[derive(Default)]
struct Held {
    /// Who waits for which answer, by the question's id as JSON.
    waiting: HashMap<String, mpsc::Sender<Told>>,
    listener: Option<mpsc::Sender<Told>>,
    /// What came of the server's own accord while nobody listened.
    unheard: VecDeque<String>,
    over: bool,
}

impl Drop for Older {
    fn drop(&mut self) {
        if let Some(reading) = self.reading.lock().take() {
            reading.abort();
        }
    }
}

impl Older {
    fn over(&self) -> bool {
        self.held.lock().over
    }

    /// The agent's own listening stream, which takes what waited. A second one takes over.
    fn listen(&self, to: mpsc::Sender<Told>) {
        let mut held = self.held.lock();
        if held.over {
            return;
        }
        while let Some(message) = held.unheard.pop_front() {
            if to.try_send((message, false)).is_err() {
                break;
            }
        }
        held.listener = Some(to);
    }

    /// Give one message to whom it is for. Never waits: one agent request that is not being read
    /// would otherwise hold up every other.
    fn give(&self, data: &str) {
        let Ok(message) = serde_json::from_str::<Value>(data) else {
            return;
        };
        // One line, whatever the server's own layout was.
        let line = message.to_string();
        let mut held = self.held.lock();
        let id = &message["id"];
        if message.get("method").is_none() && !id.is_null() {
            if let Some(to) = held.waiting.remove(&id.to_string()) {
                // Never full: see below. A caller that went is told nothing.
                let _ = to.try_send((line, true));
            }
            return;
        }
        let Held {
            waiting, listener, ..
        } = &mut *held;
        // To the stream that listens, or else beside an answer somebody waits for, which the
        // protocol allows and which is where a client that opens no stream looks.
        let mut line = line;
        for to in listener.iter().chain(waiting.values()) {
            // The last place is the answer's, whatever is told before it.
            if to.capacity() <= 1 {
                continue;
            }
            match to.try_send((line, false)) {
                Ok(()) => return,
                Err(e) => line = e.into_inner().0,
            }
        }
        if held.unheard.len() == MOST_WAITING {
            held.unheard.pop_front();
        }
        held.unheard.push_back(line);
    }

    /// The stream ended, and with it every answer still to come.
    fn end(&self) {
        *self.held.lock() = Held {
            over: true,
            ..Held::default()
        };
    }
}

/// A session that ends with this unless its first question was answered: an agent whose
/// `initialize` failed has no id to end it by.
struct Begun {
    room: Arc<Room>,
    id: String,
    session: Arc<Older>,
    stands: bool,
}

impl Drop for Begun {
    fn drop(&mut self) {
        if !self.stands {
            self.room.sessions.lock().remove(&self.id);
        }
    }
}

async fn first(
    room: &Room,
    mut begun: Begun,
    ask: Ask,
    message: Option<Value>,
    caller: &mut TcpStream,
) -> Result<(), No> {
    let answered = hand_on(room, &begun.session, Some(&begun.id), ask, message, caller).await?;
    begun.stands = answered;
    Ok(())
}

async fn begin(room: &Arc<Room>, passed: &HeaderMap) -> Result<Begun, No> {
    let mut headers = passed.clone();
    headers.remove(header::CONTENT_TYPE);
    headers.insert(
        header::ACCEPT,
        HeaderValue::from_static("text/event-stream"),
    );
    let opening = async {
        let answer = room.ask(Method::GET, &room.url, &headers, b"").await?;
        first_event(answer, &room.url).await.map_err(|e| match e {
            Refusal::Answered(answer) => (
                StatusCode::BAD_GATEWAY,
                answered(answer.status(), &room.url),
            ),
            Refusal::Said(why) => (StatusCode::BAD_GATEWAY, why),
        })
    };
    let Stream {
        endpoint,
        mut answer,
        mut reader,
        rest,
    } = tokio::time::timeout(SERVER_WAIT, opening)
        .await
        .unwrap_or_else(|_| {
            no(
                StatusCode::BAD_GATEWAY,
                "the server did not answer in time.",
            )
        })?;
    let session = Arc::new(Older {
        endpoint,
        held: Mutex::default(),
        reading: Mutex::default(),
    });
    let giving = Arc::downgrade(&session);
    let reading = tokio::spawn(async move {
        let (mut next, mut over) = (rest, false);
        loop {
            let Some(session) = giving.upgrade() else {
                return;
            };
            for message in next {
                if message.event == "message" {
                    session.give(&message.data);
                }
            }
            if over {
                break;
            }
            let chunk = listed::chunk(&mut answer);
            // Not held across the wait, or an idle session would never be let go.
            drop(session);
            let Ok(Some(chunk)) = chunk.await else { break };
            // One that was too long is dropped by the reader and may be an answer somebody waits
            // for, so the session ends there. It says so only where it has no message to hand over.
            let fed = reader.feed(&chunk);
            over = fed.is_err() || reader.feed(b"").is_err();
            next = fed.unwrap_or_default();
        }
        if let Some(session) = giving.upgrade() {
            session.end();
        }
    });
    *session.reading.lock() = Some(reading.abort_handle());
    let id = random_hex().map_err(|why| (StatusCode::BAD_GATEWAY, why))?;
    let mut sessions = room.sessions.lock();
    sessions.retain(|_, s| !s.over());
    if sessions.len() >= MOST_SESSIONS {
        return no(StatusCode::TOO_MANY_REQUESTS, "too many sessions at once.");
    }
    sessions.insert(id.clone(), Arc::clone(&session));
    drop(sessions);
    Ok(Begun {
        room: Arc::clone(room),
        id,
        session,
        stands: false,
    })
}

/// Give one message of the agent's to the server, and where it is a question stream what comes
/// back for it. `new` is the id of a session that begins with it. Whether a question was answered.
async fn hand_on(
    room: &Room,
    session: &Older,
    new: Option<&str>,
    ask: Ask,
    message: Option<Value>,
    caller: &mut TcpStream,
) -> Result<bool, No> {
    let message = message.unwrap_or_default();
    if !message.is_object() {
        return no(StatusCode::BAD_REQUEST, "one message at a time.");
    }
    let question = (message.get("method").is_some() && !message["id"].is_null())
        .then(|| message["id"].to_string());
    let (tx, rx) = mpsc::channel(MOST_WAITING);
    if let Some(id) = &question {
        let mut held = session.held.lock();
        if held.over {
            return no(StatusCode::NOT_FOUND, "that session is over.");
        }
        if held.waiting.contains_key(id) {
            return no(StatusCode::BAD_REQUEST, "that id is already waiting.");
        }
        held.waiting.insert(id.clone(), tx);
    }
    let _done = question.as_ref().map(|id| Done(session, id.clone()));
    let mut headers = ask.headers;
    // Tervin's own, which the server never gave.
    headers.remove(SESSION);
    let sending = tokio::time::timeout(
        SERVER_WAIT,
        room.ask(Method::POST, &session.endpoint, &headers, &ask.body),
    );
    let answer = until_gone(caller, sending).await?.unwrap_or_else(|_| {
        no(
            StatusCode::BAD_GATEWAY,
            "the server did not take it in time.",
        )
    })?;
    if !answer.status().is_success() {
        return no(
            StatusCode::BAD_GATEWAY,
            answered(answer.status(), &session.endpoint),
        );
    }
    drop(answer);
    match question {
        Some(_) => Ok(events(caller, new, rx).await),
        None => {
            whole(caller, StatusCode::ACCEPTED, &HeaderMap::new(), b"").await?;
            Ok(false)
        }
    }
}

/// Nobody waits for this answer any more.
struct Done<'a>(&'a Older, String);

impl Drop for Done<'_> {
    fn drop(&mut self) {
        self.0.held.lock().waiting.remove(&self.1);
    }
}
