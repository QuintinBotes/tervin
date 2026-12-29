//! Signing in to an MCP server and reaching one of the older kind (#1018), against real servers on
//! real sockets: an OAuth service, a streamable HTTP server and a 2024-11-05 HTTP+SSE one, all
//! written here and all on 127.0.0.1. No outside account is used, and the Keychain is stood in for
//! by a map, so what macOS does with an item is not tested here. The browser is a thread that does
//! what one would after the person agreed: it asks for the address it was sent back to.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_runtime::acp::AcpRuntime;
use agent_runtime::mcp::{DoorAsk, McpDoors, Takes};
use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
use agent_runtime::{McpConfig, McpServer};
use base64::Engine;
use reqwest::Url;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tervin_app::mcp_door::Doors;
use tervin_app::mcp_servers;
use tervin_app::mcp_sign_in::{Found, Revoked, Sheet, SignIns};
use tervin_app::variable_sets::Secrets;
use tervin_core::{EventPayload, ThreadId};

// ------------------------------------------------------------------ a server to talk to

#[derive(Clone, Debug)]
struct Seen {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: String,
}

impl Seen {
    fn auth(&self) -> &str {
        self.headers.get("authorization").map_or("", |a| a)
    }

    fn form(&self, key: &str) -> Option<String> {
        let url = Url::parse(&format!("http://x/?{}", self.body)).unwrap();
        let found = url.query_pairs().find(|(k, _)| k == key);
        found.map(|(_, v)| v.into_owned())
    }

    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_default()
    }
}

enum Reply {
    Whole(u16, Vec<(&'static str, String)>, String),
    /// Written as it comes, until the sender goes.
    Stream(Receiver<String>),
}

fn ok(body: Value) -> Reply {
    Reply::Whole(
        200,
        vec![("Content-Type", "application/json".into())],
        body.to_string(),
    )
}

fn status(code: u16) -> Reply {
    Reply::Whole(code, vec![], String::new())
}

struct Web {
    origin: String,
    seen: Arc<Mutex<Vec<Seen>>>,
}

impl Web {
    fn serve(answer: impl Fn(&str, &Seen) -> Reply + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let (answer, record, me) = (Arc::new(answer), Arc::clone(&seen), origin.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (answer, record, me) = (Arc::clone(&answer), Arc::clone(&record), me.clone());
                std::thread::spawn(move || {
                    let _ = one(stream, |seen| {
                        record.lock().unwrap().push(seen.clone());
                        answer(&me, seen)
                    });
                });
            }
        });
        Self { origin, seen }
    }

    fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}

fn one(mut stream: TcpStream, answer: impl Fn(&Seen) -> Reply) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut words = line.split_whitespace().map(str::to_string);
    let (Some(method), Some(path)) = (words.next(), words.next()) else {
        return Ok(());
    };
    let mut headers = HashMap::new();
    loop {
        line.clear();
        reader.read_line(&mut line)?;
        let Some((name, value)) = line.trim_end().split_once(':') else {
            break;
        };
        headers.insert(name.to_ascii_lowercase(), value.trim().to_string());
    }
    let length = headers
        .get("content-length")
        .map_or(0, |l| l.parse().unwrap());
    let mut body = vec![0; length];
    reader.read_exact(&mut body)?;
    let seen = Seen {
        method,
        path,
        headers,
        body: String::from_utf8(body).unwrap(),
    };
    match answer(&seen) {
        Reply::Whole(code, headers, body) => {
            let mut out = format!("HTTP/1.1 {code} X\r\nConnection: close\r\n");
            for (name, value) in headers {
                out += &format!("{name}: {value}\r\n");
            }
            out += &format!("Content-Length: {}\r\n\r\n{body}", body.len());
            stream.write_all(out.as_bytes())
        }
        Reply::Stream(events) => {
            stream.write_all(
                b"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: text/event-stream\r\n\r\n",
            )?;
            for event in events {
                stream.write_all(event.as_bytes())?;
            }
            Ok(())
        }
    }
}

// ------------------------------------------------------------------ the sign-in service

/// What it gave last, and how it is to behave.
#[derive(Default)]
struct Issued {
    n: u32,
    refuse_refresh: bool,
    /// Its token address is not there for now.
    away: bool,
    /// How long before the token address answers.
    slow: Duration,
    /// What `expires_in` says, where it is not an hour.
    lasts: Option<u32>,
    no_refresh: bool,
    /// It gives a client a secret, and wants it as RFC 8414 has it by default.
    basic: bool,
    challenge: String,
    back: String,
}

impl Issued {
    fn access(&self) -> String {
        format!("made-up-access-{}", self.n)
    }
    fn refresh(&self) -> String {
        format!("made-up-refresh-{}", self.n)
    }
}

type Shared = Arc<Mutex<Issued>>;

fn metadata(me: &str) -> Value {
    json!({
        "issuer": me,
        "authorization_endpoint": format!("{me}/authorize"),
        "token_endpoint": format!("{me}/token"),
        "registration_endpoint": format!("{me}/register"),
        "revocation_endpoint": format!("{me}/revoke"),
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "authorization_response_iss_parameter_supported": true,
    })
}

fn oauth(issued: Shared, change: impl Fn(&mut Value) + Send + Sync + 'static) -> Web {
    let shared = issued;
    Web::serve(move |me, seen| {
        let mut issued = shared.lock().unwrap();
        match seen.path.as_str() {
            "/.well-known/oauth-authorization-server" => {
                let mut about = metadata(me);
                change(&mut about);
                ok(about)
            }
            "/register" => {
                issued.back = seen.json()["redirect_uris"][0].as_str().unwrap().into();
                let mut client = json!({ "client_id": "client-1" });
                if issued.basic {
                    if seen.json()["token_endpoint_auth_method"] != "client_secret_basic" {
                        return status(400);
                    }
                    client["client_secret"] = "made-up-client-secret".into();
                }
                Reply::Whole(
                    201,
                    vec![("Content-Type", "application/json".into())],
                    client.to_string(),
                )
            }
            "/token" => {
                if issued.away {
                    return Reply::Whole(404, vec![], "<html>deploying</html>".into());
                }
                let wait = issued.slow;
                drop(issued);
                std::thread::sleep(wait);
                let mut issued = shared.lock().unwrap();
                let good = match seen.form("grant_type").as_deref() {
                    Some("authorization_code") => {
                        let verifier = seen.form("code_verifier").unwrap();
                        let digest = base64::engine::general_purpose::URL_SAFE_NO_PAD
                            .encode(Sha256::digest(verifier));
                        digest == issued.challenge
                            && seen.form("code").as_deref() == Some("the-code")
                            && seen.form("redirect_uri") == Some(issued.back.clone())
                    }
                    Some("refresh_token") => {
                        !issued.refuse_refresh
                            && seen.form("refresh_token") == Some(issued.refresh())
                    }
                    _ => false,
                };
                let known = if issued.basic {
                    let pair = "client-1:made-up-client-secret";
                    let pair = base64::engine::general_purpose::STANDARD.encode(pair);
                    seen.auth() == format!("Basic {pair}")
                } else {
                    seen.form("client_id").as_deref() == Some("client-1")
                };
                if !good || !known {
                    let why = json!({ "error": "invalid_grant", "error_description": seen.body });
                    return Reply::Whole(400, vec![], why.to_string());
                }
                issued.n += 1;
                let mut given = json!({
                    "access_token": issued.access(), "token_type": "Bearer",
                    "expires_in": issued.lasts.unwrap_or(3600), "scope": "read write",
                });
                if !issued.no_refresh {
                    given["refresh_token"] = issued.refresh().into();
                }
                ok(given)
            }
            "/revoke" => status(200),
            _ => status(404),
        }
    })
}

/// A streamable HTTP server that takes only the token given last.
fn guarded(issued: Shared, service: String) -> Web {
    Web::serve(move |me, seen| {
        if seen.path == "/about" {
            return ok(json!({
                "resource": format!("{me}/mcp"), "authorization_servers": [service],
                "scopes_supported": ["read", "write"],
            }));
        }
        let issued = issued.lock().unwrap();
        if issued.n == 0 || seen.auth() != format!("Bearer {}", issued.access()) {
            let asks = format!("Bearer resource_metadata=\"{me}/about\", scope=\"read write\"");
            return Reply::Whole(401, vec![("WWW-Authenticate", asks)], String::new());
        }
        tools(seen)
    })
}

fn tools(seen: &Seen) -> Reply {
    let ask = seen.json();
    let result = match ask["method"].as_str() {
        Some("initialize") => json!({ "protocolVersion": "2025-06-18", "capabilities": {},
                                      "serverInfo": { "name": "stub", "version": "1" } }),
        Some("tools/list") => json!({ "tools": [{ "name": "echo" }] }),
        Some("tools/call") => json!({ "content": [{ "type": "text",
            "text": format!("echo: {}", ask["params"]["arguments"]["text"].as_str().unwrap()) }] }),
        _ => return status(202),
    };
    let body = json!({ "jsonrpc": "2.0", "id": ask["id"], "result": result }).to_string();
    let headers = vec![
        ("Content-Type", "application/json".into()),
        ("Mcp-Session-Id", "stub-1".into()),
    ];
    Reply::Whole(200, headers, body)
}

// ------------------------------------------------------------------ Tervin's side

#[derive(Default)]
struct Keys(Mutex<HashMap<String, String>>, AtomicBool);

impl Secrets for Keys {
    fn put(&self, account: &str, value: &str) -> Result<(), String> {
        if self.1.load(Ordering::SeqCst) {
            return Err("The Keychain is locked.".into());
        }
        self.0.lock().unwrap().insert(account.into(), value.into());
        Ok(())
    }
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().get(account).cloned())
    }
    fn forget(&self, account: &str) -> Result<(), String> {
        self.0.lock().unwrap().remove(account);
        Ok(())
    }
}

struct Mine {
    dir: tempfile::TempDir,
    keys: Arc<Keys>,
    store: Arc<block_engine::Store>,
    sign_ins: Arc<SignIns>,
}

impl Mine {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let keys = Arc::new(Keys::default());
        let store = Arc::new(block_engine::Store::open_in_memory().unwrap());
        let sign_ins = Arc::new(SignIns::new(
            dir.path().join("mcp-sign-ins.json"),
            keys.clone(),
            store.clone(),
        ));
        Self {
            dir,
            keys,
            store,
            sign_ins,
        }
    }

    fn file(&self) -> PathBuf {
        self.dir.path().join("mcp-sign-ins.json")
    }

    /// Tervin closed and opened again.
    fn restarted(self) -> Self {
        let sign_ins = SignIns::new(self.file(), self.keys.clone(), self.store.clone());
        Self {
            sign_ins: Arc::new(sign_ins),
            ..self
        }
    }

    async fn sheet(&self, server: &McpServer) -> Result<Sheet, String> {
        match self.sign_ins.look(server).await? {
            Found::SignIn(sheet) => Ok(sheet),
            other => Err(format!("{other:?}")),
        }
    }

    async fn signed_in(&self, server: &McpServer, issued: &Shared) {
        let sheet = self.sheet(server).await.unwrap();
        self.sign_ins
            .sign_in(&sheet.ticket, None, agrees(issued.clone(), sheet.issuer))
            .await
            .unwrap();
    }

    /// What an agent that speaks only streamable HTTP is handed for `server`.
    fn door(&self, server: &McpServer) -> (Url, String, Box<dyn std::any::Any + Send + Sync>) {
        let url = server.checked_url().unwrap();
        let doors = Doors(self.sign_ins.clone());
        let door = doors
            .open(DoorAsk {
                signed_in: doors.signed_in(&url),
                older: server.is_older(),
                headers: vec![],
                url,
            })
            .unwrap();
        (door.url.parse().unwrap(), door.stand_in, door.open)
    }
}

fn server(kind: &str, url: &str) -> McpServer {
    serde_json::from_value(json!({ "type": kind, "url": url })).unwrap()
}

fn get(url: &str) -> String {
    let at = Url::parse(url).unwrap();
    let mut stream = TcpStream::connect(("127.0.0.1", at.port().unwrap())).unwrap();
    let target = &url[at.origin().ascii_serialization().len()..];
    let head = format!(
        "GET {target} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n\r\n",
        at.port().unwrap()
    );
    stream.write_all(head.as_bytes()).unwrap();
    let mut said = String::new();
    let _ = stream.read_to_string(&mut said);
    said
}

fn part(url: &Url, key: &str) -> String {
    let all: Vec<_> = url.query_pairs().filter(|(k, _)| k == key).collect();
    assert_eq!(all.len(), 1, "{key} in {url}");
    all[0].1.to_string()
}

/// The person agrees in the browser.
fn agrees(issued: Shared, issuer: String) -> impl FnOnce(&Url) -> Result<(), String> {
    move |url| {
        issued.lock().unwrap().challenge = part(url, "code_challenge");
        let (back, state) = (part(url, "redirect_uri"), part(url, "state"));
        std::thread::spawn(move || {
            get(&format!("{back}?code=the-code&state={state}&iss={issuer}"));
        });
        Ok(())
    }
}

async fn ask(url: &Url, token: &str, session: Option<&str>, body: Value) -> reqwest::Response {
    let mut request = reqwest::Client::new()
        .post(url.clone())
        .bearer_auth(token)
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json")
        .timeout(Duration::from_secs(10))
        .body(body.to_string());
    if let Some(session) = session {
        request = request.header("Mcp-Session-Id", session);
    }
    request.send().await.unwrap()
}

fn call(id: u32, method: &str, params: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })
}

// ------------------------------------------------------------------ signing in

#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_is_asked_for_kept_renewed_and_ended_and_its_token_is_drawn_nowhere() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));

    let sheet = mine.sheet(&far).await.unwrap();
    assert_eq!(sheet.server, format!("{}/mcp", mcp.origin));
    assert_eq!(sheet.issuer, service.origin);
    assert_eq!(sheet.opens, format!("{}/authorize", service.origin));
    assert_eq!(sheet.scopes, ["read", "write"]);
    // Read and drawn, and nothing registered, opened or exchanged yet.
    assert!(service.seen().iter().all(|s| s.method == "GET"));

    let opened = Arc::new(Mutex::new(None));
    let (keep, browser) = (opened.clone(), agrees(issued.clone(), sheet.issuer.clone()));
    let open = move |url: &Url| {
        *keep.lock().unwrap() = Some(url.clone());
        browser(url)
    };
    mine.sign_ins
        .sign_in(&sheet.ticket, None, open)
        .await
        .unwrap();
    let opened = opened.lock().unwrap().clone().unwrap();
    assert_eq!(part(&opened, "code_challenge_method"), "S256");
    assert_eq!(part(&opened, "resource"), format!("{}/mcp", mcp.origin));
    assert_eq!(part(&opened, "scope"), "read write");
    let back = part(&opened, "redirect_uri");
    assert!(back.starts_with("http://127.0.0.1:"));
    // The address it came back to is closed.
    let port = Url::parse(&back).unwrap().port().unwrap();
    assert!(TcpStream::connect(("127.0.0.1", port)).is_err());
    let exchanged = service
        .seen()
        .into_iter()
        .find(|s| s.path == "/token")
        .unwrap();
    assert_eq!(
        exchanged.form("resource"),
        Some(format!("{}/mcp", mcp.origin))
    );
    // A sheet is for one press.
    let again = mine.sign_ins.sign_in(&sheet.ticket, None, |_| Ok(())).await;
    assert!(again.is_err());

    // Through the door, with the stand-in and never the token.
    let (door, stand_in, open) = mine.door(&far);
    let list = call(1, "tools/list", json!({}));
    let answer = ask(&door, &stand_in, None, list.clone()).await;
    assert_eq!(answer.headers()["mcp-session-id"], "stub-1");
    assert!(answer.text().await.unwrap().contains("echo"));

    // It runs out at the server: renewed, and the request answered. Twice, with Tervin closed in
    // between, so that the second needs what the first one was given and kept.
    let first = issued.lock().unwrap().access();
    drop(open);
    let mut mine = mine;
    for n in [2, 3] {
        mine.keys.0.lock().unwrap().iter_mut().for_each(|(_, v)| {
            *v = v.replace(&format!("made-up-access-{}", n - 1), "made-up-access-old");
        });
        mine = mine.restarted();
        let (door, stand_in, _open) = mine.door(&far);
        let answer = ask(&door, &stand_in, None, list.clone()).await;
        assert!(answer.status().is_success(), "{answer:?}");
        assert_eq!(issued.lock().unwrap().n, n);
        let held = mine.keys.0.lock().unwrap().clone();
        assert_eq!(held.len(), 1);
        assert!(held
            .values()
            .all(|v| v.contains(&format!("made-up-refresh-{n}"))));
    }
    let second = issued.lock().unwrap().access();
    let (door, stand_in, _open) = mine.door(&far);

    // In the Keychain and at the two services, and nowhere Tervin writes or answers.
    let mut drawn = std::fs::read_to_string(mine.file()).unwrap();
    let view = mcp_servers::view(&mine.dir.path().join("mcp.json"), &mine.sign_ins);
    drawn += &serde_json::to_string(&(view, &sheet)).unwrap();
    drawn += &format!("{:?}", mine.store.recent_audit(50).unwrap());
    assert!(drawn.contains("signed in"));
    for secret in [
        &first,
        &second,
        "made-up-refresh",
        "the-code",
        &part(&opened, "state"),
    ] {
        assert!(!drawn.contains(secret), "{secret} in {drawn}");
    }

    let url = far.checked_url().unwrap();
    assert_eq!(mine.sign_ins.sign_out(&url).await.unwrap(), Revoked::Yes);
    let ended: Vec<_> = service
        .seen()
        .iter()
        .filter_map(|s| s.form("token"))
        .collect();
    assert_eq!(ended, ["made-up-refresh-3", "made-up-access-3"]);
    assert!(mine.keys.0.lock().unwrap().is_empty());
    assert!(mine.sign_ins.drawn().unwrap().is_empty());
    // The open door has nothing to send, and says what to do.
    let before = mcp.seen().len();
    let answer = ask(&door, &stand_in, None, list).await;
    assert_eq!(answer.status(), 403);
    assert!(answer.text().await.unwrap().contains("Sign in again"));
    assert_eq!(mcp.seen().len(), before);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_renewal_deletes_the_sign_in_and_asks_the_person_again() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));
    mine.signed_in(&far, &issued).await;
    let (door, stand_in, _open) = mine.door(&far);
    {
        let mut issued = issued.lock().unwrap();
        issued.n = 9;
        issued.refuse_refresh = true;
    }
    let answer = ask(&door, &stand_in, None, call(1, "tools/list", json!({}))).await;
    assert_eq!(answer.status(), 403);
    assert!(!answer.headers().contains_key("www-authenticate"));
    let said = answer.text().await.unwrap();
    assert!(
        said.contains("Sign in again") && !said.contains("made-up"),
        "{said}"
    );
    assert!(mine.keys.0.lock().unwrap().is_empty());
    let drawn = mine.sign_ins.drawn().unwrap();
    assert!(drawn.values().all(|one| one.again) && drawn.len() == 1);
    // A later session is told, and is not handed the server without the sign-in.
    let config = McpConfig {
        servers: [("far".to_string(), far)].into(),
    };
    let takes = Takes {
        http: true,
        ..Takes::default()
    };
    let handed = config.to_acp(takes, |_| None, Some(&Doors(mine.sign_ins.clone())));
    assert_eq!(handed.servers, json!([]));
    assert!(
        handed.left_out[0].contains("Sign in again"),
        "{:?}",
        handed.left_out
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn only_the_answer_with_the_right_state_from_the_right_service_ends_the_wait() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));

    // Others ask first: a guess, another path, a page under another name.
    let sheet = mine.sheet(&far).await.unwrap();
    let issuer = sheet.issuer.clone();
    let shared = issued.clone();
    let open = move |url: &Url| {
        shared.lock().unwrap().challenge = part(url, "code_challenge");
        let (back, state) = (part(url, "redirect_uri"), part(url, "state"));
        std::thread::spawn(move || {
            assert!(get(&format!("{back}?code=evil&state=guess")).starts_with("HTTP/1.1 404"));
            assert!(get(&format!("{back}/x?code=evil&state={state}")).contains("404"));
            let port = Url::parse(&back).unwrap().port().unwrap();
            let mut other = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let head = format!(
                "GET /callback?code=evil&state={state} HTTP/1.1\r\nHost: evil.example\r\n\r\n"
            );
            other.write_all(head.as_bytes()).unwrap();
            let mut said = String::new();
            let _ = other.read_to_string(&mut said);
            assert!(said.contains("404"));
            get(&format!("{back}?code=the-code&state={state}&iss={issuer}"));
        });
        Ok(())
    };
    mine.sign_ins
        .sign_in(&sheet.ticket, None, open)
        .await
        .unwrap();

    // An answer from a service that says it is another, or does not say who it is.
    for tail in ["&iss=http://127.0.0.1:1", ""] {
        let url = far.checked_url().unwrap();
        mine.sign_ins.sign_out(&url).await.unwrap();
        let sheet = mine.sheet(&far).await.unwrap();
        let before = service.seen().iter().filter(|s| s.path == "/token").count();
        let open = |url: &Url| {
            let (back, state) = (part(url, "redirect_uri"), part(url, "state"));
            std::thread::spawn(move || get(&format!("{back}?code=c&state={state}{tail}")));
            Ok(())
        };
        let why = mine.sign_ins.sign_in(&sheet.ticket, None, open).await;
        assert!(why.unwrap_err().contains("another sign-in service"));
        let after = service.seen().iter().filter(|s| s.path == "/token").count();
        assert_eq!(before, after, "the code went on");
    }

    // Cancel ends the wait and closes the address.
    let sheet = mine.sheet(&far).await.unwrap();
    let port = Arc::new(Mutex::new(0));
    let (keep, sign_ins) = (port.clone(), mine.sign_ins.clone());
    let open = move |url: &Url| {
        *keep.lock().unwrap() = Url::parse(&part(url, "redirect_uri"))
            .unwrap()
            .port()
            .unwrap();
        sign_ins.cancel();
        Ok(())
    };
    let why = mine.sign_ins.sign_in(&sheet.ticket, None, open).await;
    assert!(why.unwrap_err().contains("cancelled"));
    assert!(TcpStream::connect(("127.0.0.1", *port.lock().unwrap())).is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_server_says_about_itself_is_not_followed_anywhere() {
    let mine = Mine::new();
    let said = |about: fn(&str) -> Value| {
        Web::serve(move |me, seen| match seen.path.as_str() {
            "/about" => ok(about(me)),
            _ => Reply::Whole(
                401,
                vec![(
                    "WWW-Authenticate",
                    format!("Bearer resource_metadata=\"{me}/about\""),
                )],
                String::new(),
            ),
        })
    };
    for (web, why) in [
        // A token asked for here would be one for somebody else.
        (
            said(
                |_| json!({ "resource": "https://bank.example/mcp", "authorization_servers": ["https://a.example"] }),
            ),
            "about another server",
        ),
        (
            said(|me| json!({ "resource": me, "authorization_servers": ["http://10.0.0.8/"] })),
            "not https",
        ),
        (
            said(
                |me| json!({ "resource": me, "authorization_servers": ["https://169.254.169.254/"] }),
            ),
            "not a public address",
        ),
        (said(|me| json!({ "resource": me })), "does not say where"),
    ] {
        let far = server("http", &format!("{}/mcp", web.origin));
        let refused = mine.sheet(&far).await.unwrap_err();
        assert!(refused.contains(why), "{refused}");
    }

    let issued = Shared::default();
    // An answer that is JSON and no MCP server's is not called one.
    let other = Web::serve(|_, _| ok(json!({ "status": "ok" })));
    let why = mine.sign_ins.look(&server("http", &other.origin)).await;
    assert!(why.unwrap_err().contains("not as an MCP server does"));

    type Change = fn(&mut Value);
    let changes: [(Change, &str); 4] = [
        (
            |a| a["code_challenge_methods_supported"] = json!(["plain"]),
            "PKCE",
        ),
        (
            |a| a["issuer"] = "https://other.example".into(),
            "another service's",
        ),
        (
            |a| a["token_endpoint"] = "http://192.168.1.1/token".into(),
            "not https",
        ),
        (
            |a| a["authorization_endpoint"] = "https://a.example/?state=mine".into(),
            "already carries",
        ),
    ];
    for (change, why) in changes {
        let service = oauth(issued.clone(), change);
        let mcp = guarded(issued.clone(), service.origin.clone());
        let far = server("http", &format!("{}/mcp", mcp.origin));
        let refused = mine.sheet(&far).await.unwrap_err();
        assert!(refused.contains(why), "{refused}");
        assert!(service.seen().iter().all(|s| s.method == "GET"));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_that_can_still_work_is_not_thrown_away() {
    let list = call(1, "tools/list", json!({}));
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let far = server("http", &format!("{}/mcp", mcp.origin));

    // A minute, and no way to renew it: it is used for that minute.
    let mine = Mine::new();
    {
        let mut issued = issued.lock().unwrap();
        (issued.lasts, issued.no_refresh) = (Some(60), true);
    }
    mine.signed_in(&far, &issued).await;
    let (door, stand_in, _open) = mine.door(&far);
    let answer = ask(&door, &stand_in, None, list.clone()).await;
    assert!(answer.status().is_success(), "{answer:?}");

    // The service is not there for a moment, which says nothing about the grant.
    *issued.lock().unwrap() = Issued::default();
    let mine = Mine::new();
    mine.signed_in(&far, &issued).await;
    let (door, stand_in, _open) = mine.door(&far);
    mine.keys.0.lock().unwrap().iter_mut().for_each(|(_, v)| {
        *v = v.replace("made-up-access-1", "made-up-access-old");
    });
    let mine = mine.restarted();
    drop((door, stand_in, _open));
    let (door, stand_in, _open) = mine.door(&far);
    issued.lock().unwrap().away = true;
    let answer = ask(&door, &stand_in, None, list.clone()).await;
    assert_eq!(answer.status(), 502);
    assert!(answer.text().await.unwrap().contains("404"));
    issued.lock().unwrap().away = false;
    // The Keychain does not take the renewed one: it works, and the row says it is not kept.
    mine.keys.1.store(true, Ordering::SeqCst);
    assert!(ask(&door, &stand_in, None, list.clone())
        .await
        .status()
        .is_success());
    let url = far.checked_url().unwrap();
    assert!(mine.sign_ins.unsaved(&url));
    // It does later, without another exchange, and then a restart finds it.
    mine.keys.1.store(false, Ordering::SeqCst);
    assert!(ask(&door, &stand_in, None, list)
        .await
        .status()
        .is_success());
    assert!(!mine.sign_ins.unsaved(&url));
    assert_eq!(issued.lock().unwrap().n, 2);
    let held = mine
        .keys
        .0
        .lock()
        .unwrap()
        .values()
        .next()
        .cloned()
        .unwrap();
    assert!(held.contains("made-up-refresh-2"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_answered_after_a_sign_out_is_not_kept() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));
    mine.signed_in(&far, &issued).await;
    let url = far.checked_url().unwrap();
    // Asked for again, which the server's refusal of the old one brings about.
    issued.lock().unwrap().n = 5;
    issued.lock().unwrap().refuse_refresh = true;
    let sheet = mine.sheet(&far).await.unwrap();
    issued.lock().unwrap().slow = Duration::from_millis(700);
    let begun = {
        let (sign_ins, issued) = (mine.sign_ins.clone(), issued.clone());
        tokio::spawn(async move {
            let open = agrees(issued, sheet.issuer);
            sign_ins.sign_in(&sheet.ticket, None, open).await
        })
    };
    let exchanges = || {
        service
            .seen()
            .iter()
            .filter(|s| s.form("code").is_some())
            .count()
    };
    while exchanges() == 1 {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    mine.sign_ins.sign_out(&url).await.unwrap();
    let why = begun.await.unwrap().unwrap_err();
    assert!(why.contains("not kept"), "{why}");
    assert!(mine.keys.0.lock().unwrap().is_empty());
    assert!(mine.sign_ins.drawn().unwrap().is_empty());
    // What it was given is ended too, since nothing here holds it.
    assert!(service
        .seen()
        .iter()
        .any(|s| s.form("token").as_deref() == Some("made-up-access-6")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_service_that_does_not_say_how_a_client_shows_itself_is_shown_the_default() {
    let issued = Shared::default();
    issued.lock().unwrap().basic = true;
    let service = oauth(issued.clone(), |a| {
        a.as_object_mut()
            .unwrap()
            .remove("token_endpoint_auth_methods_supported");
    });
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));
    mine.signed_in(&far, &issued).await;
    assert_eq!(mine.keys.0.lock().unwrap().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_that_needs_more_than_was_allowed_is_asked_for_by_name_at_the_next_check() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let (shared, at) = (issued.clone(), service.origin.clone());
    let mcp = Web::serve(move |me, seen| {
        let about = format!("resource_metadata=\"{me}/about\"");
        if seen.path == "/about" {
            return ok(json!({ "resource": me, "authorization_servers": [at],
                              "scopes_supported": ["read"] }));
        }
        if seen.auth() != format!("Bearer {}", shared.lock().unwrap().access()) {
            let asks = format!("Bearer {about}");
            return Reply::Whole(401, vec![("WWW-Authenticate", asks)], String::new());
        }
        if seen.json()["method"] == "tools/call" {
            let asks = format!("Bearer error=\"insufficient_scope\", scope=\"admin\", {about}");
            return Reply::Whole(403, vec![("WWW-Authenticate", asks)], String::new());
        }
        tools(seen)
    });
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));
    mine.signed_in(&far, &issued).await;
    assert!(matches!(
        mine.sign_ins.look(&far).await.unwrap(),
        Found::Answers {
            signed_in: true,
            ..
        }
    ));
    let (door, stand_in, _open) = mine.door(&far);
    let answer = ask(&door, &stand_in, None, call(1, "tools/call", json!({}))).await;
    assert_eq!(answer.status(), 403);
    assert!(answer.text().await.unwrap().contains("asks for more"));
    // Beside what it has, or the next sign-in would take that back.
    assert_eq!(
        mine.sheet(&far).await.unwrap().scopes,
        ["read", "write", "admin"]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_redirect_takes_the_token_nowhere() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let elsewhere = Web::serve(|_, _| ok(json!({})));
    let (to, moved) = (elsewhere.origin.clone(), Arc::new(Mutex::new(false)));
    let (gate, shared, at) = (moved.clone(), issued.clone(), service.origin.clone());
    let mcp = Web::serve(move |me, seen| {
        if *gate.lock().unwrap() {
            return Reply::Whole(307, vec![("Location", format!("{to}/mcp"))], String::new());
        }
        if seen.path == "/about" {
            return ok(json!({ "resource": me, "authorization_servers": [at] }));
        }
        if seen.auth() == format!("Bearer {}", shared.lock().unwrap().access()) {
            return tools(seen);
        }
        let asks = format!("Bearer resource_metadata=\"{me}/about\"");
        Reply::Whole(401, vec![("WWW-Authenticate", asks)], String::new())
    });
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));
    issued.lock().unwrap().n = 1;
    mine.signed_in(&far, &issued).await;
    *moved.lock().unwrap() = true;
    let (door, stand_in, _open) = mine.door(&far);
    let answer = ask(&door, &stand_in, None, call(1, "tools/list", json!({}))).await;
    assert_eq!(answer.status(), 502);
    assert!(!answer.headers().contains_key("location"));
    assert!(elsewhere.seen().is_empty());
}

// ------------------------------------------------------------------ the door itself

#[tokio::test(flavor = "multi_thread")]
async fn a_door_answers_only_the_stand_in_it_was_made_with() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let far = server("http", &format!("{}/mcp", mcp.origin));
    mine.signed_in(&far, &issued).await;
    let (door, stand_in, open) = mine.door(&far);
    let before = mcp.seen().len();

    let port = door.port().unwrap();
    let raw = |head: String| {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(head.as_bytes()).unwrap();
        let mut said = String::new();
        let _ = stream.read_to_string(&mut said);
        said
    };
    let here = format!("Host: 127.0.0.1:{port}\r\n");
    let with = format!("Authorization: Bearer {stand_in}\r\n");
    for (head, code) in [
        (format!("POST /mcp HTTP/1.1\r\n{here}\r\n"), "403"),
        (
            format!("POST /mcp HTTP/1.1\r\n{here}Authorization: Bearer x\r\n\r\n"),
            "403",
        ),
        (
            format!("POST /mcp HTTP/1.1\r\n{here}{with}{with}\r\n"),
            "403",
        ),
        (
            format!("POST /mcp HTTP/1.1\r\nHost: evil.example\r\n{with}\r\n"),
            "403",
        ),
        (
            format!("POST /mcp HTTP/1.1\r\n{here}{with}Origin: null\r\n\r\n"),
            "403",
        ),
        (format!("POST /other HTTP/1.1\r\n{here}{with}\r\n"), "404"),
        (
            format!("POST http://evil.example/mcp HTTP/1.1\r\n{here}{with}\r\n"),
            "404",
        ),
        (format!("PUT /mcp HTTP/1.1\r\n{here}{with}\r\n"), "405"),
        (
            format!("POST /mcp HTTP/1.1\r\n{here}{with}Transfer-Encoding: chunked\r\n\r\n"),
            "411",
        ),
        (
            format!("POST /mcp HTTP/1.1\r\n{here}{with}Content-Length: 99999999\r\n\r\n"),
            "413",
        ),
        (
            format!("POST /mcp HTTP/1.1\r\n{here}{with}Content-Length: 2\r\n\r\n{{}}GET /mcp"),
            "400",
        ),
    ] {
        let said = raw(head.clone());
        assert!(
            said.starts_with(&format!("HTTP/1.1 {code}")),
            "{head} -> {said}"
        );
    }
    assert_eq!(mcp.seen().len(), before, "a refused request went on");

    drop(open);
    for _ in 0..100 {
        if TcpStream::connect(("127.0.0.1", port)).is_err() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the door is still open");
}

// ------------------------------------------------------------------ the older transport

/// A 2024-11-05 server: `/sse` streams, `/messages` takes. A call of `slow` is answered after the
/// next one, and `tell` sends a message nobody asked for.
fn older(endpoint: impl Fn(&str) -> String + Send + Sync + 'static) -> Web {
    let to: Arc<Mutex<Option<Sender<String>>>> = Arc::default();
    let held: Arc<Mutex<Vec<Value>>> = Arc::default();
    Web::serve(move |me, seen| match (&*seen.method, &*seen.path) {
        ("GET", "/sse") => {
            let (tx, rx) = channel();
            tx.send(format!(
                ": hello\n\nevent: endpoint\ndata: {}\n\n",
                endpoint(me)
            ))
            .unwrap();
            *to.lock().unwrap() = Some(tx);
            Reply::Stream(rx)
        }
        ("POST", "/sse") => status(405),
        ("POST", "/messages?s=1") => {
            let ask = seen.json();
            let to = to.lock().unwrap();
            let to = to.as_ref().unwrap();
            let send = |v: &Value| to.send(format!("event: message\ndata: {v}\n\n")).unwrap();
            if ask["id"].is_null() {
                return status(202);
            }
            let answer = json!({ "jsonrpc": "2.0", "id": ask["id"],
                "result": { "said": ask["params"]["name"], "tools": [{ "name": "echo" }],
                            "protocolVersion": "2024-11-05" } });
            let mut held = held.lock().unwrap();
            match ask["params"]["name"].as_str() {
                Some("slow") => held.push(answer),
                Some("huge") => send(&json!({ "jsonrpc": "2.0", "id": ask["id"],
                    "result": "x".repeat(5 << 20) })),
                Some("noisy") => {
                    for n in 0..600 {
                        send(
                            &json!({ "jsonrpc": "2.0", "method": "notifications/progress",
                                      "params": { "progress": n } }),
                        );
                    }
                    send(&answer);
                }
                Some("tell") => {
                    send(&json!({ "jsonrpc": "2.0", "method": "notifications/message" }));
                    send(&answer);
                }
                _ => {
                    send(&answer);
                    held.drain(..).for_each(|v| send(&v));
                }
            }
            status(202)
        }
        _ => status(404),
    })
}

fn events(text: &str) -> Vec<Value> {
    text.lines()
        .filter_map(|l| l.strip_prefix("data: "))
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_of_the_older_kind_is_spoken_to_through_the_door() {
    let mine = Mine::new();
    // Written down as `sse`, and found out where it says `http`.
    for kind in ["sse", "http"] {
        let web = older(|_| "/messages?s=1".into());
        let far = server(kind, &format!("{}/sse", web.origin));
        assert_eq!(
            mine.sign_ins.look(&far).await.unwrap(),
            Found::Answers {
                older: true,
                signed_in: false
            }
        );
        let (door, stand_in, _open) = mine.door(&far);
        let begun = ask(&door, &stand_in, None, call(0, "initialize", json!({}))).await;
        assert_eq!(begun.status(), 200);
        let session = begun.headers()["mcp-session-id"]
            .to_str()
            .unwrap()
            .to_string();
        assert_eq!(events(&begun.text().await.unwrap())[0]["id"], 0);
        let session = Some(session.as_str());

        // Two at once, answered the other way round: each caller has its own answer.
        let named = |id, name: &str| call(id, "tools/call", json!({ "name": name }));
        let slow = ask(&door, &stand_in, session, named(1, "slow"));
        let quick = async {
            tokio::time::sleep(Duration::from_millis(200)).await;
            ask(&door, &stand_in, session, named(2, "quick")).await
        };
        let (slow, quick) = tokio::join!(slow, quick);
        for (answer, id, name) in [(slow, 1, "slow"), (quick, 2, "quick")] {
            let got = events(&answer.text().await.unwrap());
            assert_eq!(got.len(), 1);
            assert_eq!(
                (&got[0]["id"], &got[0]["result"]["said"]),
                (&json!(id), &json!(name))
            );
        }
        // What nobody asked for comes beside an answer, as the protocol allows.
        let told = ask(&door, &stand_in, session, named(3, "tell")).await;
        let told = events(&told.text().await.unwrap());
        assert_eq!(told.len(), 2, "{told:?}");
        let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
        assert_eq!(ask(&door, &stand_in, session, note).await.status(), 202);
        // The older server is never shown a session it did not give.
        assert!(web
            .seen()
            .iter()
            .all(|s| !s.headers.contains_key("mcp-session-id")));
        assert!(web.seen().iter().all(|s| s.auth().is_empty()));

        let none = ask(&door, &stand_in, Some("another"), named(4, "x")).await;
        assert_eq!(none.status(), 404);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_older_servers_answer_comes_or_its_absence_does() {
    let web = older(|_| "/messages?s=1".into());
    let mine = Mine::new();
    let far = server("sse", &format!("{}/sse", web.origin));
    let (door, stand_in, _open) = mine.door(&far);
    let begin = || async {
        let begun = ask(&door, &stand_in, None, call(0, "initialize", json!({}))).await;
        let id = begun.headers()["mcp-session-id"]
            .to_str()
            .unwrap()
            .to_string();
        begun.text().await.unwrap();
        id
    };
    let session = begin().await;
    // More is told than waits for a caller that does not read: the answer still has its place.
    let noisy = call(1, "tools/call", json!({ "name": "noisy" }));
    let answer = ask(&door, &stand_in, Some(&session), noisy).await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    let told = events(&answer.text().await.unwrap());
    assert_eq!(told.last().unwrap()["id"], 1);
    // One longer than Tervin reads is lost, and the agent is not left waiting or told it is whole.
    let huge = call(2, "tools/call", json!({ "name": "huge" }));
    let answer = ask(&door, &stand_in, Some(&session), huge).await;
    let read = tokio::time::timeout(Duration::from_secs(8), answer.text()).await;
    assert!(read.expect("the agent was left waiting").is_err());
    let after = ask(
        &door,
        &stand_in,
        Some(&session),
        call(3, "tools/list", json!({})),
    )
    .await;
    assert_eq!(after.status(), 404);
    begin().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_whose_first_question_failed_takes_no_place() {
    let kept: Arc<Mutex<Vec<Sender<String>>>> = Arc::default();
    let web = Web::serve(move |_, seen| {
        if seen.method != "GET" {
            return status(503);
        }
        let (tx, rx) = channel();
        tx.send("event: endpoint\ndata: /messages\n\n".into())
            .unwrap();
        kept.lock().unwrap().push(tx);
        Reply::Stream(rx)
    });
    let mine = Mine::new();
    let (door, stand_in, _open) = mine.door(&server("sse", &format!("{}/sse", web.origin)));
    for n in 0..12 {
        let answer = ask(&door, &stand_in, None, call(n, "initialize", json!({}))).await;
        assert_eq!(answer.status(), 502, "the session limit was reached at {n}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_older_server_cannot_send_the_questions_to_another_origin() {
    let elsewhere = Web::serve(|_, _| status(202));
    let to = format!("{}/messages?s=1", elsewhere.origin);
    let web = older(move |_| to.clone());
    let mine = Mine::new();
    let far = server("sse", &format!("{}/sse", web.origin));
    let why = mine.sign_ins.look(&far).await.unwrap_err();
    assert!(why.contains("another address"), "{why}");
    let (door, stand_in, _open) = mine.door(&far);
    let answer = ask(&door, &stand_in, None, call(0, "initialize", json!({}))).await;
    assert_eq!(answer.status(), 502);
    assert!(elsewhere.seen().is_empty());
}

// ------------------------------------------------------------------ a real agent, and the list

/// `acp_mcp_http.rs`'s agent, which lists each server's tools and calls the first, and says what it
/// was handed.
const AGENT: &str = r#"
import json, sys, urllib.request
servers = []
def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n"); sys.stdout.flush()
def say(text):
    send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "s1",
          "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": text + "\n"}}}})
def mcp(server, session, method, rid):
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    for h in server["headers"]:
        headers[h["name"]] = h["value"]
    if session: headers["Mcp-Session-Id"] = session
    body = {"jsonrpc": "2.0", "method": method, "params": {"arguments": {"text": "hello"}}, "id": rid}
    with urllib.request.urlopen(urllib.request.Request(server["url"], json.dumps(body).encode(), headers), timeout=10) as reply:
        return reply.headers.get("Mcp-Session-Id"), reply.read().decode()
while True:
    line = sys.stdin.readline()
    if not line: break
    msg = json.loads(line); method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": 1,
              "agentCapabilities": {"mcpCapabilities": {"http": True}}, "authMethods": []}})
    elif method == "session/new":
        servers = msg["params"]["mcpServers"]
        send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        for server in servers:
            try:
                session, _ = mcp(server, None, "initialize", 1)
                _, text = mcp(server, session, "tools/list", 2)
                say("HANDED " + json.dumps(server))
                say("LISTED " + server["name"] + " " + " ".join(text.split()))
            except Exception as e:
                say("FAILED %s %r" % (server["name"], e))
        send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
"#;

#[tokio::test(flavor = "multi_thread")]
async fn an_acp_agent_uses_both_kinds_and_is_never_given_the_token() {
    let Some(python) = ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
    else {
        return; // No Python; nothing to prove here.
    };
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let old = older(|_| "/messages?s=1".into());
    let mine = Mine::new();
    let far = format!("{}/mcp", mcp.origin);
    mine.signed_in(&server("http", &far), &issued).await;

    let home = tempfile::tempdir().unwrap();
    // Only this test of the binary reads it.
    std::env::set_var("HOME", home.path());
    std::env::remove_var("XDG_CONFIG_HOME");
    std::env::set_var("SHELL", "/bin/sh");
    let path = McpConfig::path();
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let form = |name: &str, transport: &str, url: String| mcp_servers::Form {
        name: name.into(),
        transport: transport.into(),
        url,
        ..Default::default()
    };
    mcp_servers::add(&path, &form("signed", "http", far)).unwrap();
    mcp_servers::add(&path, &form("old", "sse", format!("{}/sse", old.origin))).unwrap();

    let script = home.path().join("agent.py");
    std::fs::write(&script, AGENT).unwrap();
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![script.display().to_string()],
    )
    .with_doors(Arc::new(Doors(mine.sign_ins.clone())));
    let config = LaunchConfig::new(ThreadId::new(), home.path().display().to_string())
        .with_prompt("use them");
    let limit = Duration::from_secs(30);
    let mut launched = tokio::time::timeout(limit, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    let mut said = String::new();
    tokio::time::timeout(limit, async {
        while let Some(event) = launched.events.recv().await {
            match event.payload {
                EventPayload::AgentMessage { text, .. } => said += &text,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. } => break,
                _ => {}
            }
        }
    })
    .await
    .expect("the turn never ended");

    for name in ["signed", "old"] {
        let listed = said
            .lines()
            .find(|l| l.starts_with(&format!("LISTED {name} ")));
        assert!(listed.is_some_and(|l| l.contains("echo")), "{said}");
    }
    let secret = issued.lock().unwrap().access();
    assert!(mcp.seen().iter().any(|s| s.auth().contains(&secret)));
    assert!(!said.contains(&secret), "the agent held the token: {said}");
    let port = said
        .lines()
        .find(|l| l.starts_with("HANDED") && l.contains("signed"))
        .and_then(|l| {
            l.split("127.0.0.1:")
                .nth(1)?
                .split('/')
                .next()?
                .parse::<u16>()
                .ok()
        })
        .unwrap();
    assert!(TcpStream::connect(("127.0.0.1", port)).is_ok());
    // The agent goes, and its addresses with it.
    drop(launched);
    for _ in 0..250 {
        if TcpStream::connect(("127.0.0.1", port)).is_err() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the door outlived its agent");
}

#[tokio::test(flavor = "multi_thread")]
async fn removing_a_server_ends_its_sign_in_unless_another_entry_shares_it() {
    let issued = Shared::default();
    let service = oauth(issued.clone(), |_| {});
    let mcp = guarded(issued.clone(), service.origin.clone());
    let mine = Mine::new();
    let url = format!("{}/mcp", mcp.origin);
    mine.signed_in(&server("http", &url), &issued).await;
    let path = mine.dir.path().join("mcp.json");
    for name in ["one", "two"] {
        let form = mcp_servers::Form {
            name: name.into(),
            transport: "http".into(),
            url: url.clone(),
            ..Default::default()
        };
        mcp_servers::add(&path, &form).unwrap();
    }
    let rows = mcp_servers::view(&path, &mine.sign_ins).servers;
    let (one, two) = (&rows[0].rev, &rows[1].rev);
    let first = mcp_servers::take_out(&path, &mine.sign_ins, "one", one).await;
    assert_eq!(first.unwrap(), None);
    assert_eq!(mine.keys.0.lock().unwrap().len(), 1);
    let last = mcp_servers::take_out(&path, &mine.sign_ins, "two", two).await;
    assert_eq!(last.unwrap(), Some(Revoked::Yes));
    assert!(mine.keys.0.lock().unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_registry_is_sent_the_request_and_the_words_and_nothing_else() {
    let web = Web::serve(|_, _| {
        ok(
            json!({ "servers": [{ "server": { "name": "x/far", "version": "1", "remotes": [
            { "type": "streamable-http", "url": "https://far.example/mcp" }] } }] }),
        )
    });
    let mine = Mine::new();
    let reach = mine.sign_ins.reach();
    let (asked, answer) = reach.registry(&web.origin, "git hub").await.unwrap();
    let page = mcp_servers::read_page(&asked, &answer).unwrap();
    assert_eq!(page.servers[0].ways[0].form.url, "https://far.example/mcp");
    let seen = web.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(
        seen[0].path,
        "/v0.1/servers?limit=100&version=latest&search=git+hub"
    );
    let mut names: Vec<_> = seen[0].headers.keys().map(String::as_str).collect();
    names.sort_unstable();
    assert_eq!(names, ["accept", "host"]);
    for bad in [
        "http://far.example",
        "ftp://x",
        "https://u:p@far.example",
        "nonsense",
    ] {
        assert!(reach.registry(bad, "").await.is_err(), "{bad}");
    }
}
