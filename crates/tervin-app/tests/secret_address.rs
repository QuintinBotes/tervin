//! A secret an agent uses and is never given (#916), against a real agent process, real `curl` and
//! a real HTTPS host on loopback.
//!
//! The host's certificate is made for the run and trusted by the test's own client alone, which is
//! otherwise the client the app uses. Every value is made up. The login shell is stood in for, so
//! no test reads the person's own. No Keychain is touched: the feature uses none.
//!
//! **Not proved here**: that a real agent works with it, or that an agent's own command sandbox
//! lets a tool reach loopback. Both need a run a person starts.

use std::io::Write as _;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use agent_runtime::profile::{AgentProfile, SecretAddress};
use agent_runtime::runtime::AgentSession;
use tervin_app::commands::{
    launched_thread, resolve_launch, resolve_launch_by_hand, resume_thread_agent,
    start_thread_agent, CommandError, StartedThread, ThreadStartRequest,
};
use tervin_app::secret_address::{
    client, put_in_force, remove, set, with_route, Pasted, SecretAddressState, LONGEST_ANSWER,
    STAND_IN,
};
use tervin_app::state::AppState;
use tervin_core::binaries::LoginVar;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::rustls::pki_types::pem::PemObject;
use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer};

mod throwaway_home;

/// `HOME` belongs to one test at a time.
static HOME: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

const PYTHON: &str = "/usr/bin/python3";
const HOST: &str = "api.example.test";
/// The profile every launch here uses.
const ID: &str = "fixture-acp";
const ELSEWHERE: &str = "other.example.test";
/// Made up, and shaped like nothing a scanner or a service knows.
const VALUE: &str = "made-up-value-number-one";

const SECOND_VALUE: &str = "made-up-value-number-two";

/// Writes the environment a shell of its own sees, as a tool the agent runs would see it.
const AGENT: &str = r#"
import json, subprocess, sys
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {'loadSession': True}, 'authMethods': []}
    elif method in ('session/new', 'session/load'):
        with open('agent-env.txt', 'w') as record:
            subprocess.run(['/bin/sh', '-c', 'env'], stdout=record, check=True)
        with open('agent-argv.txt', 'w') as record:
            subprocess.run(['/bin/sh', '-c', 'ps -o command= -p $PPID'], stdout=record, check=True)
        result = {'sessionId': 'sess-fixture'} if method == 'session/new' else {}
    elif method == 'session/prompt':
        sys.exit(3)
    else:
        continue
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;

// ------------------------------------------------------------------ a real HTTPS host

/// One certificate for both names, made by the system's own `openssl` for this run.
fn certificate() -> &'static (Vec<u8>, Vec<u8>) {
    static MADE: OnceLock<(Vec<u8>, Vec<u8>)> = OnceLock::new();
    MADE.get_or_init(|| {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("made.cnf");
        std::fs::write(
            &config,
            format!(
                "[req]\nprompt=no\ndistinguished_name=who\nx509_extensions=ext\n[who]\nCN={HOST}\n\
                 [ext]\nbasicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:{HOST},DNS:{ELSEWHERE}\n"
            ),
        )
        .unwrap();
        let (cert, key) = (dir.path().join("cert"), dir.path().join("key"));
        let made = Command::new("/usr/bin/openssl")
            .args(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-config"])
            .arg(&config)
            .arg("-keyout")
            .arg(&key)
            .arg("-out")
            .arg(&cert)
            .output()
            .unwrap();
        assert!(made.status.success(), "{}", String::from_utf8_lossy(&made.stderr));
        (std::fs::read(cert).unwrap(), std::fs::read(key).unwrap())
    })
}

struct Host {
    at: SocketAddr,
    /// Connections, so a request that was refused is seen to have dialled nobody.
    dialled: Arc<AtomicUsize>,
    /// Each request's first lines, as they came.
    heads: Arc<Mutex<Vec<String>>>,
    /// How long it thinks before it answers.
    slow: Arc<Mutex<Duration>>,
}

impl Host {
    async fn start() -> Self {
        let (cert, key) = certificate();
        let tls = tokio_rustls::rustls::ServerConfig::builder_with_provider(Arc::new(
            #[allow(
                deprecated,
                reason = "this server only has to be one reqwest can speak to"
            )]
            tokio_rustls::rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![CertificateDer::from_pem_slice(cert).unwrap()],
            PrivateKeyDer::from_pem_slice(key).unwrap(),
        )
        .unwrap();
        let tls = tokio_rustls::TlsAcceptor::from(Arc::new(tls));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = Self {
            at: listener.local_addr().unwrap(),
            dialled: Arc::default(),
            heads: Arc::default(),
            slow: Arc::default(),
        };
        let (dialled, heads) = (host.dialled.clone(), host.heads.clone());
        let slow = host.slow.clone();
        tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                dialled.fetch_add(1, Ordering::SeqCst);
                let (tls, heads, slow) = (tls.clone(), heads.clone(), slow.clone());
                tokio::spawn(async move {
                    let Ok(mut socket) = tls.accept(socket).await else {
                        return;
                    };
                    let mut head = Vec::new();
                    while !head.ends_with(b"\r\n\r\n") {
                        match socket.read_u8().await {
                            Ok(byte) => head.push(byte),
                            Err(_) => return,
                        }
                    }
                    let head = String::from_utf8(head).unwrap();
                    let path = head.split(' ').nth(1).unwrap().to_string();
                    heads.lock().unwrap().push(head);
                    let wait = *slow.lock().unwrap();
                    tokio::time::sleep(wait).await;
                    for part in said(&path) {
                        let _ = socket.write_all(&part).await;
                        let _ = socket.flush().await;
                        tokio::time::sleep(Duration::from_millis(20)).await;
                    }
                    let _ = socket.shutdown().await;
                });
            }
        });
        host
    }

    fn dialled(&self) -> usize {
        self.dialled.load(Ordering::SeqCst)
    }

    fn heads(&self) -> Vec<String> {
        self.heads.lock().unwrap().clone()
    }
}

/// What the host answers for a path, in the parts it is written in.
fn said(path: &str) -> Vec<Vec<u8>> {
    let whole = |head: &str, body: &[u8]| {
        let mut out = format!(
            "HTTP/1.1 {head}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
            body.len()
        )
        .into_bytes();
        out.extend_from_slice(body);
        vec![out]
    };
    let (first, second) = VALUE.split_at(9);
    match path.split('?').next().unwrap() {
        "/home" => whole("302 Found\r\nlocation: /v1/items", b""),
        "/away" => whole(
            &format!("302 Found\r\nlocation: https://{ELSEWHERE}/signed"),
            b"",
        ),
        "/echo-header" => whole(&format!("200 OK\r\nx-you-sent: Bearer {VALUE}"), b"fine"),
        "/echo-body" => {
            let head = "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n";
            vec![
                format!("{head}{:x}\r\n{first}\r\n", first.len()).into_bytes(),
                format!("{:x}\r\n{second}\r\n0\r\n\r\n", second.len()).into_bytes(),
            ]
        }
        "/echo-trailer" => vec![format!(
            "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\ntrailer: x-late\r\n\r\n\
             2\r\nok\r\n0\r\nx-late: {VALUE}\r\n\r\n"
        )
        .into_bytes()],
        "/packed" => whole("200 OK\r\ncontent-encoding: gzip", b"\x1f\x8b"),
        "/cookie" => whole("200 OK\r\nset-cookie: session=made-up", b"fine"),
        "/full" => whole("200 OK", &vec![b'a'; LONGEST_ANSWER]),
        "/over" => whole("200 OK", &vec![b'a'; LONGEST_ANSWER + 1]),
        "/echo-second" => whole("200 OK", format!("x{SECOND_VALUE}x").as_bytes()),
        "/hangs-up" => vec![],
        "/denied" => whole("401 Unauthorized", b"no"),
        _ => whole("200 OK\r\ncontent-type: application/json", b"{\"items\":3}"),
    }
}

// ------------------------------------------------------------------ Tervin, and a Thread

struct World {
    _turn: tokio::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
    state: Arc<AppState>,
    host: Host,
}

/// Everything this process logs, at every level, whichever test is running.
fn log() -> &'static Arc<Mutex<Vec<u8>>> {
    static LOG: OnceLock<Arc<Mutex<Vec<u8>>>> = OnceLock::new();
    LOG.get_or_init(|| {
        #[derive(Clone)]
        struct Kept(Arc<Mutex<Vec<u8>>>);
        impl std::io::Write for Kept {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(bytes);
                Ok(bytes.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let kept = Arc::new(Mutex::new(Vec::new()));
        let writer = Kept(kept.clone());
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::TRACE)
            .with_writer(move || writer.clone())
            .init();
        kept
    })
}

fn route() -> SecretAddress {
    SecretAddress {
        name: "MADE_UP_TOKEN".into(),
        host: HOST.into(),
        address_env: "MADE_UP_URL".into(),
    }
}

impl World {
    async fn start() -> Option<Self> {
        Self::start_with(|_| Ok(LoginVar::Unset)).await
    }

    async fn start_with(login: fn(&str) -> Result<LoginVar, String>) -> Option<Self> {
        for needed in [PYTHON, "/usr/bin/openssl", "/usr/bin/curl"] {
            if !Path::new(needed).is_file() {
                eprintln!("skipped: this needs {needed}");
                return None;
            }
        }
        log();
        let turn = HOME.lock().await;
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let project = home.path().join("project");
        std::fs::create_dir_all(&project).unwrap();
        let script = home.path().join("agent.py");
        std::fs::write(&script, AGENT).unwrap();
        let config = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(
            config.join("agents.toml"),
            format!(
                "default_profile = \"fixture-acp\"\n[[profile]]\nid = \"fixture-acp\"\n\
                 name = \"Fixture\"\nruntime_id = \"fixture-acp\"\nbinary = \"{PYTHON}\"\n\
                 args = [\"{}\"]\n",
                script.display()
            ),
        )
        .unwrap();
        let state = AppState::new().expect("could not build application state");
        let host = Host::start().await;
        state.secret_address.through(
            client()
                .add_root_certificate(reqwest::Certificate::from_pem(&certificate().0).unwrap())
                .resolve(HOST, host.at)
                .resolve(ELSEWHERE, host.at)
                .build()
                .unwrap(),
            login,
        );
        let world = Self {
            _turn: turn,
            home,
            project,
            state,
            host,
        };
        world.set(&[route()]);
        world.paste();
        Some(world)
    }

    /// As an edit of the file does: whatever was held for before stays held.
    fn set(&self, routes: &[SecretAddress]) {
        let mut next = self.state.profiles.read().clone();
        next.profiles[0].secret_addresses = routes.to_vec();
        next.save().unwrap();
        *self.state.profiles.write() = next;
    }

    fn profile(&self) -> AgentProfile {
        self.state.profile(Some("fixture-acp")).unwrap()
    }

    fn paste(&self) {
        let value = Pasted::new(VALUE)
            .usable()
            .unwrap_or_else(|e| panic!("{e:?}"));
        (self.state.secret_address).hold(&self.profile(), &route(), value);
    }

    fn request(&self, prompt: &str) -> ThreadStartRequest {
        ThreadStartRequest {
            profile_id: Some("fixture-acp".into()),
            cwd: Some(self.project.display().to_string()),
            prompt: prompt.into(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: None,
            task_title: None,
            resume_id: None,
            share_worktree: true,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: true,
        }
    }

    async fn launch_with(
        &self,
        mut request: ThreadStartRequest,
    ) -> Result<StartedThread, CommandError> {
        let resolved = resolve_launch_by_hand(&self.state, Some("fixture-acp"), None, None)?;
        let prompt = Some(request.prompt.clone()).filter(|p| !p.is_empty());
        start_thread_agent(
            &self.state,
            &resolved.profile,
            resolved.runtime.as_ref(),
            &mut request,
            prompt,
        )
        .await
    }

    async fn launched(&self) -> Agent {
        let started = self.launch_with(self.request("")).await;
        self.registered(started.unwrap_or_else(|e| panic!("{}", e.message)))
    }

    /// What registration does with the session, which itself needs a window.
    fn registered(&self, started: StartedThread) -> Agent {
        let session: Arc<dyn AgentSession> = Arc::from(started.launched.session);
        self.state
            .secret_address
            .attach(&started.thread_id, &session);
        let env = std::fs::read_to_string(self.project.join("agent-env.txt")).unwrap();
        let var = |name: &str| {
            let line = env
                .lines()
                .find_map(|l| l.strip_prefix(&format!("{name}=")));
            line.unwrap_or_default().to_string()
        };
        Agent {
            thread: started.thread_id,
            session,
            stand_in: var("MADE_UP_TOKEN"),
            url: var("MADE_UP_URL"),
            env,
        }
    }

    fn is_held(&self) -> bool {
        let state = self.state.secret_address.state();
        state.iter().any(|s| s.host == HOST && s.held)
    }

    fn usable_by(&self) -> usize {
        let of = |s: &SecretAddressState| s.host == HOST;
        let state = self.state.secret_address.state();
        state.into_iter().find(of).map_or(0, |s| s.threads)
    }
}

/// A Thread's agent, and what a tool of it reads from its environment.
struct Agent {
    thread: tervin_core::ThreadId,
    session: Arc<dyn AgentSession>,
    stand_in: String,
    url: String,
    env: String,
}

impl Agent {
    fn at(&self) -> &str {
        self.url.strip_prefix("http://").unwrap()
    }

    /// Real `curl`, as an agent runs it.
    async fn curl(&self, path: &str, more: &[&str]) -> (String, String) {
        let out = tokio::process::Command::new("/usr/bin/curl")
            .args([
                "-q",
                "-sS",
                "-i",
                "--noproxy",
                "*",
                "--max-time",
                "20",
                "-H",
            ])
            .arg(format!("Authorization: Bearer {}", self.stand_in))
            .args(more)
            .arg(format!("{}{path}", self.url))
            .output()
            .await
            .unwrap();
        (
            String::from_utf8_lossy(&out.stdout).into_owned(),
            String::from_utf8_lossy(&out.stderr).into_owned(),
        )
    }

    /// `bytes` exactly, for what `curl` would tidy away.
    async fn raw(&self, bytes: &str) -> String {
        let mut socket = TcpStream::connect(self.at()).await.unwrap();
        socket.write_all(bytes.as_bytes()).await.unwrap();
        read_all(&mut socket).await
    }

    fn get(&self, target: &str) -> String {
        format!(
            "GET {target} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\n\r\n",
            self.at(),
            self.stand_in
        )
    }
}

async fn read_all(socket: &mut TcpStream) -> String {
    let mut said = Vec::new();
    let read = tokio::time::timeout(Duration::from_secs(20), socket.read_to_end(&mut said)).await;
    read.expect("the address did not close the connection").ok();
    String::from_utf8_lossy(&said).into_owned()
}

fn status(said: &str) -> &str {
    said.split(' ').nth(1).unwrap_or(said)
}

// ------------------------------------------------------------------ the claims

#[tokio::test(flavor = "multi_thread")]
async fn a_child_of_the_agent_sees_a_stand_in_and_never_the_value() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    assert!(agent.stand_in.starts_with(STAND_IN), "{}", agent.env);
    assert_eq!(agent.stand_in.len(), STAND_IN.len() + 64);
    assert!(agent.url.starts_with("http://127.0.0.1:"), "{}", agent.url);
    assert!(!agent.env.contains(VALUE));
    let argv = std::fs::read_to_string(world.project.join("agent-argv.txt")).unwrap();
    assert!(argv.contains("agent.py") && !argv.contains(VALUE), "{argv}");
    // Another launch is given another.
    let second = world.launched().await;
    assert_ne!(second.stand_in, agent.stand_in);
    assert_eq!(world.usable_by(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_read_reaches_the_one_host_with_the_value_and_nothing_of_the_callers_but_the_list() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    let (said, err) = agent
        .curl(
            "/v1/items?page=2",
            &["-H", "Cookie: a=b", "-H", "X-Original-URL: /admin"],
        )
        .await;
    assert_eq!(status(&said), "200", "{said}{err}");
    assert!(said.contains("{\"items\":3}"), "{said}");
    let (said, _) = agent.curl("/v1/items", &["--head"]).await;
    assert_eq!(status(&said), "200", "{said}");
    assert!(said.contains("content-length: 11"), "{said}");

    let heads = world.host.heads();
    assert_eq!(heads.len(), 2, "{heads:?}");
    let first = heads[0].to_ascii_lowercase();
    assert!(
        first.starts_with("get /v1/items?page=2 http/1.1"),
        "{first}"
    );
    assert!(first.contains(&format!("host: {HOST}\r\n")), "{first}");
    assert!(first.contains(&format!("authorization: bearer {VALUE}\r\n")));
    assert!(first.contains("accept-encoding: identity"), "{first}");
    for left_out in ["cookie", "x-original-url", STAND_IN] {
        assert!(!first.contains(left_out), "{left_out}: {first}");
    }
    assert!(heads[1].starts_with("HEAD /v1/items "), "{heads:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_is_not_a_plain_read_of_the_one_host_sends_nothing() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    let ok = agent.get("/v1/items");
    let with = |more: &str| ok.replacen("\r\n\r\n", &format!("\r\n{more}\r\n\r\n"), 1);
    let here = agent.at();
    let refused = [
        // Another address.
        ("400", agent.get(&format!("https://{ELSEWHERE}/x"))),
        ("400", agent.get(&format!("http://{here}/x"))),
        ("400", agent.get(&format!("//{ELSEWHERE}/x"))),
        ("400", agent.get(&format!("/\\{ELSEWHERE}/x"))),
        ("400", agent.get(&format!("@{ELSEWHERE}/x"))),
        ("400", ok.replace(here, ELSEWHERE)),
        ("400", with(&format!("Host: {ELSEWHERE}"))),
        (
            "405",
            ok.replacen("GET /v1/items", &format!("CONNECT {ELSEWHERE}:443"), 1),
        ),
        // Another method, or one hidden in a header.
        ("405", ok.replacen("GET", "POST", 1)),
        ("405", ok.replacen("GET", "DELETE", 1)),
        ("405", ok.replacen("GET", "get", 1)),
        ("405", ok.replacen("GET", "OPTIONS", 1)),
        ("400", with("X-HTTP-Method-Override: DELETE")),
        ("400", with("X-Method-Override: PUT")),
        ("400", with("Connection: upgrade\r\nUpgrade: h2c")),
        // A body, or framing that could hide one.
        ("400", format!("{}hello", with("Content-Length: 5"))),
        (
            "400",
            format!("{}0\r\n\r\n", with("Transfer-Encoding: chunked")),
        ),
        ("400", format!("{}{}", ok, agent.get("/v1/second"))),
        ("400", with("Content-Length: 0\r\nContent-Length: 7")),
        ("400", with("Expect: 100-continue")),
        ("400", with(&format!("X-Long: {}", "a".repeat(20_000)))),
        ("400", ok.replace("HTTP/1.1", "HTTP/1.0")),
        // No right to it, or two claims to one.
        (
            "401",
            ok.replace(&agent.stand_in, &format!("{STAND_IN}{}", "0".repeat(64))),
        ),
        ("401", ok.replace("Bearer ", "Basic ")),
        ("401", format!("GET / HTTP/1.1\r\nHost: {here}\r\n\r\n")),
        (
            "400",
            with(&format!("Authorization: Bearer {}", agent.stand_in)),
        ),
    ];
    for (expected, bytes) in refused {
        let said = agent.raw(&bytes).await;
        assert_eq!(status(&said), expected, "{bytes}\n{said}");
        assert!(!said.contains(VALUE) && !said.contains(STAND_IN), "{said}");
    }
    assert_eq!(world.host.dialled(), 0, "{:?}", world.host.heads());
    // And the same words, unchanged, do go: the table above refuses for the reason it names.
    assert_eq!(status(&agent.raw(&ok).await), "200");
    assert_eq!(world.host.dialled(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn one_threads_stand_in_is_worth_nothing_at_anothers_address() {
    let Some(world) = World::start().await else {
        return;
    };
    let (one, two) = (world.launched().await, world.launched().await);
    let bytes = two.get("/v1/items").replace(&two.stand_in, &one.stand_in);
    assert_eq!(status(&two.raw(&bytes).await), "401");
    assert_eq!(world.host.dialled(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_redirect_elsewhere_is_refused_and_one_at_home_is_asked_for_again() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    for follow in [&[][..], &["-L"][..]] {
        let before = world.host.dialled();
        let (said, err) = agent.curl("/away", follow).await;
        assert_eq!(status(&said), "502", "{said}{err}");
        assert!(!said.contains(ELSEWHERE), "{said}");
        assert_eq!(world.host.dialled(), before + 1, "Tervin followed it");
    }
    let (said, _) = agent.curl("/home", &[]).await;
    assert_eq!(status(&said), "302", "{said}");
    let before = world.host.dialled();
    let (said, _) = agent.curl("/home", &["-L"]).await;
    assert!(said.contains("{\"items\":3}"), "{said}");
    // The second is the tool's own, checked like any other.
    assert_eq!(world.host.dialled(), before + 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_that_holds_the_value_or_cannot_be_read_whole_is_withheld() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    for path in ["/echo-header", "/echo-body", "/packed", "/over"] {
        let (said, _) = agent.curl(path, &[]).await;
        assert_eq!(
            status(&said),
            "502",
            "{path}: {}",
            &said[..said.len().min(300)]
        );
        assert!(!said.contains(VALUE), "{path}");
        assert!(said.len() < 600, "{path} was passed on in part");
    }
    let (said, _) = agent.curl("/echo-trailer", &[]).await;
    assert!(said.ends_with("ok") && !said.contains("x-late"), "{said}");
    let (said, _) = agent.curl("/cookie", &[]).await;
    assert!(
        said.ends_with("fine") && !said.contains("set-cookie"),
        "{said}"
    );
    let (said, _) = agent.curl("/full", &[]).await;
    assert_eq!(status(&said), "200");
    assert!(said.ends_with(&"a".repeat(LONGEST_ANSWER)));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_request_is_sent_once_and_by_no_proxy() {
    // Nothing listens there, so a client that read it when it was made would send nothing at all.
    std::env::set_var("HTTPS_PROXY", "http://127.0.0.1:9");
    let world = World::start().await;
    std::env::remove_var("HTTPS_PROXY");
    let Some(world) = world else {
        return;
    };
    let agent = world.launched().await;
    let (said, _) = agent.curl("/hangs-up", &[]).await;
    assert_eq!(status(&said), "502", "{said}");
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(world.host.heads().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_certificate_the_client_does_not_trust_is_never_sent_the_value() {
    // The app's own client, which trusts no certificate a test makes.
    let strange = Host::start().await;
    let client = client().resolve(HOST, strange.at).build().unwrap();
    let sent = client.get(format!("https://{HOST}/")).send().await;
    assert!(sent.unwrap_err().is_connect());
    assert_eq!((strange.dialled(), strange.heads().len()), (1, 0));
    // Nor does it speak anything but HTTPS.
    let plain = client.get(format!("http://{HOST}/")).send().await;
    assert!(plain.is_err());
    assert_eq!(strange.dialled(), 1);
}

/// Open and written to, with the last line still to come.
async fn half_asked(agent: &Agent) -> (TcpStream, &'static str) {
    let mut socket = TcpStream::connect(agent.at()).await.unwrap();
    let bytes = agent.get("/v1/items");
    let sent = &bytes[..bytes.len() - 2];
    socket.write_all(sent.as_bytes()).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    (socket, "\r\n")
}

/// The right is over: nothing goes on the connection already open, nor on a new one.
async fn is_over(world: &World, agent: &Agent, open: (TcpStream, &str)) {
    let before = world.host.dialled();
    let (mut socket, rest) = open;
    let _ = socket.write_all(rest.as_bytes()).await;
    let said = read_all(&mut socket).await;
    assert!(said.is_empty() || status(&said) == "401", "{said}");
    if let Ok(mut socket) = TcpStream::connect(agent.at()).await {
        let _ = socket.write_all(agent.get("/v1/items").as_bytes()).await;
        let said = read_all(&mut socket).await;
        assert!(said.is_empty() || status(&said) == "401", "{said}");
    }
    assert_eq!(world.host.dialled(), before);
    assert_eq!(world.usable_by(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn forget_stop_and_the_agents_own_exit_each_end_the_right_at_once() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    let open = half_asked(&agent).await;
    world.state.secret_address.forget(ID, HOST);
    is_over(&world, &agent, open).await;

    // What Stop does before it waits for anything.
    world.paste();
    let agent = world.launched().await;
    let open = half_asked(&agent).await;
    world.state.secret_address.end(&agent.thread);
    is_over(&world, &agent, open).await;

    // The agent leaves by itself: this one does at its first prompt.
    let agent = world.launched().await;
    let open = half_asked(&agent).await;
    let _ = agent.session.send_input("go".into(), Vec::new()).await;
    for _ in 0..200 {
        if !agent.session.is_running() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    is_over(&world, &agent, open).await;

    // Its Thread is taken out of the window.
    let mut agent = world.launched().await;
    let open = half_asked(&agent).await;
    let other = world.launched().await;
    agent.session = other.session.clone();
    world.state.secret_address.end(&other.thread);
    is_over(&world, &agent, open).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_that_arrives_after_forget_is_not_passed_on() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    *world.host.slow.lock().unwrap() = Duration::from_millis(1500);
    let mut socket = TcpStream::connect(agent.at()).await.unwrap();
    let bytes = agent.get("/v1/items");
    socket.write_all(bytes.as_bytes()).await.unwrap();
    while world.host.heads().is_empty() {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    world.state.secret_address.forget(ID, HOST);
    let said = read_all(&mut socket).await;
    assert!(!said.contains("items"), "{said}");

    // Sent, so it has both its rows, and the second says it was not passed on.
    let mut last = None;
    for _ in 0..100 {
        last = world.state.store.recent_audit(1).unwrap().pop();
        if last.as_ref().is_some_and(|row| row.phase == "completed") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let detail = last.and_then(|row| row.detail).unwrap_or_default();
    assert!(detail.contains("ended while the site"), "{detail}");
}

#[tokio::test(flavor = "multi_thread")]
async fn nothing_is_sent_before_the_launch_has_finished() {
    let Some(world) = World::start().await else {
        return;
    };
    // Started, and not yet registered: a launch can still fail here.
    let asks_early = |started: StartedThread| {
        let env = std::fs::read_to_string(world.project.join("agent-env.txt")).unwrap();
        let var = |name: &str| {
            let line = env
                .lines()
                .find_map(|l| l.strip_prefix(&format!("{name}=")));
            line.unwrap().to_string()
        };
        let agent = Agent {
            thread: started.thread_id,
            session: Arc::from(started.launched.session),
            stand_in: var("MADE_UP_TOKEN"),
            url: var("MADE_UP_URL"),
            env: String::new(),
        };
        async {
            let mut socket = TcpStream::connect(agent.at()).await.unwrap();
            let asked = agent.get("/v1/items");
            socket.write_all(asked.as_bytes()).await.unwrap();
            tokio::time::sleep(Duration::from_millis(400)).await;
            (agent, socket)
        }
    };

    let (agent, mut socket) = asks_early(world.launch_with(world.request("")).await.unwrap()).await;
    assert_eq!((world.usable_by(), world.host.dialled()), (0, 0));
    world.state.secret_address.end(&agent.thread);
    let said = read_all(&mut socket).await;
    assert!(said.is_empty() || status(&said) == "401", "{said}");
    assert_eq!(world.host.dialled(), 0);

    // One whose launch does finish is answered then.
    let (agent, mut socket) = asks_early(world.launch_with(world.request("")).await.unwrap()).await;
    assert_eq!(world.host.dialled(), 0);
    let desk = &world.state.secret_address;
    desk.attach(&agent.thread, &agent.session);
    assert_eq!(status(&read_all(&mut socket).await), "200");
}

/// The Thread a Stop is pressed for while the login shell is being asked.
static STOPPED: Mutex<Option<(Arc<AppState>, tervin_core::ThreadId)>> = Mutex::new(None);

#[tokio::test(flavor = "multi_thread")]
async fn a_stop_pressed_while_a_launch_is_on_its_way_leaves_it_no_right() {
    let stops = |_: &str| {
        if let Some((state, thread)) = &*STOPPED.lock().unwrap() {
            state.secret_address.end(thread);
        }
        Ok(LoginVar::Unset)
    };
    let Some(world) = World::start_with(stops).await else {
        return;
    };
    let thread = tervin_core::ThreadId::new();
    let mut config: agent_runtime::LaunchConfig = serde_json::from_value(serde_json::json!({
        "thread_id": thread, "cwd": "/", "extra_args": [], "attachments": [], "env": [],
        "allowed_tools": [], "disallowed_tools": [],
    }))
    .unwrap();
    let desk = &world.state.secret_address;
    desk.expect(&thread);
    *STOPPED.lock().unwrap() = Some((world.state.clone(), thread));
    let refused = desk.issue(&world.profile(), &mut config).await;
    *STOPPED.lock().unwrap() = None;
    let said = refused.unwrap_err().message;
    assert!(said.contains("was stopped while"), "{said}");
    assert!(config.env.is_empty());

    // And one that was never asked for is given nothing, rather than the benefit of the doubt.
    config.thread_id = tervin_core::ThreadId::new();
    assert!(desk.issue(&world.profile(), &mut config).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn every_change_to_the_profile_forgets_the_value() {
    let Some(world) = World::start().await else {
        return;
    };
    let held = || world.is_held();
    let paste = || set(&world.state, &world.profile(), route(), Pasted::new(VALUE)).unwrap();
    let kept = world.state.profiles.read().clone();

    // Saved again as it was, it is the profile that was approved.
    paste();
    put_in_force(&world.state, kept.clone()).unwrap();
    assert!(held());

    let mut moded = kept.clone();
    moded.profiles[0].permission_mode = Some("plan".into());
    let mut modelled = kept.clone();
    modelled.profiles[0].model = Some("another".into());
    // A model endpoint takes the place of a profile that has its id.
    let endpoint = kept.adding_endpoint(agent_runtime::SavedEndpoint {
        id: "fixture-acp".into(),
        name: "Fixture".into(),
        base_url: "http://127.0.0.1:9".into(),
        api_key_env: None,
    });
    for changed in [moded, modelled, endpoint] {
        put_in_force(&world.state, kept.clone()).unwrap();
        paste();
        let agent = world.launched().await;
        put_in_force(&world.state, changed).unwrap();
        assert_eq!((held(), world.usable_by()), (false, 0));
        drop(agent);
    }

    put_in_force(&world.state, kept).unwrap();
    paste();
    remove(&world.state, ID, HOST).unwrap();
    assert!(!held());
    assert_eq!(world.profile().secret_addresses, []);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_value_pasted_in_the_wrong_field_too_is_not_saved_as_a_name() {
    let Some(world) = World::start().await else {
        return;
    };
    const NAME_AND_VALUE: &str = "MADE_UP_TOKEN_0001";
    let route = SecretAddress {
        name: NAME_AND_VALUE.into(),
        ..route()
    };
    let refused = set(
        &world.state,
        &world.profile(),
        route,
        Pasted::new(NAME_AND_VALUE),
    );
    assert!(!refused.unwrap_err().message.contains(NAME_AND_VALUE));
    let mut found = Vec::new();
    holding(world.home.path(), NAME_AND_VALUE.as_bytes(), &mut found);
    assert!(found.is_empty(), "{found:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_prompt_that_holds_the_value_is_refused_before_a_checkpoint_is_named_after_it() {
    let Some(world) = World::start().await else {
        return;
    };
    let git = |args: &[&str]| {
        let done = Command::new("git")
            .current_dir(&world.project)
            .args(["-c", "user.name=t", "-c", "user.email=t@example.test"])
            .args(args)
            .output()
            .unwrap();
        assert!(done.status.success(), "git {args:?}");
    };
    git(&["init", "-q"]);
    git(&["commit", "-q", "--allow-empty", "-m", "one"]);
    let request = |prompt: &str| ThreadStartRequest {
        share_worktree: false,
        ..world.request(prompt)
    };
    let trees = tervin_core::paths::worktrees_dir();
    let cut = || std::fs::read_dir(&trees).map_or(0, |all| all.count());
    let said = why(world
        .launch_with(request(&format!("use {VALUE} to read")))
        .await);
    assert!(said.contains("the prompt"), "{said}");
    // Nothing was made for it at all, which is what comes before the checkpoint.
    assert_eq!(cut(), 0);
    // The same request without the value does get as far as one.
    let _ = world.launch_with(request("read the items")).await;
    assert!(cut() > 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_launch_leaves_no_right_and_a_resume_makes_a_new_one() {
    let Some(world) = World::start().await else {
        return;
    };
    // This agent leaves at its first prompt, so a launch with one fails or ends.
    if let Ok(started) = world.launch_with(world.request("go")).await {
        let agent = world.registered(started);
        for _ in 0..200 {
            if world.usable_by() == 0 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        drop(agent);
    }
    assert_eq!(world.usable_by(), 0);

    let mut started = world.launch_with(world.request("")).await.unwrap();
    let mut thread = launched_thread(
        world
            .state
            .agents
            .read()
            .get("fixture-acp")
            .unwrap()
            .identity(),
        started.thread_id.clone(),
        started.placement.cwd().display().to_string(),
        "Read the items".into(),
        None,
    );
    thread.launch = Some(started.launch.clone());
    world.state.store.upsert_thread(&thread).unwrap();
    loop {
        let event = started.launched.events.recv().await.unwrap();
        if matches!(
            event.payload,
            tervin_core::EventPayload::ThreadStarted { .. }
        ) {
            tervin_app::commands::keep_session_id(&world.state.store, &started.thread_id, &event)
                .unwrap();
            break;
        }
    }
    let first = world.registered(started);
    first.session.shutdown_and_wait().await.unwrap();
    world.state.starting.write().remove(&first.thread);

    // As the command does when the person asks.
    world.state.secret_address.expect(&first.thread);
    let resumed = resume_thread_agent(&world.state, &first.thread).await;
    let resumed = resumed.unwrap_or_else(|e| panic!("{}", e.message));
    let session: Arc<dyn AgentSession> = Arc::from(resumed.launched.session);
    world.state.secret_address.attach(&first.thread, &session);
    let env = std::fs::read_to_string(world.project.join("agent-env.txt")).unwrap();
    assert!(
        env.contains(STAND_IN) && !env.contains(&first.stand_in),
        "{env}"
    );
    let dead = TcpStream::connect(first.at()).await.is_err();
    assert!(dead || status(&first.raw(&first.get("/")).await) == "401");
    assert_eq!((world.usable_by(), world.host.dialled()), (1, 0));
}

fn why(launch: Result<StartedThread, CommandError>) -> String {
    match launch {
        Ok(_) => panic!("the Thread was started"),
        Err(e) => {
            assert!(!e.message.contains(VALUE), "{}", e.message);
            e.message
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_profile_that_is_not_the_one_approved_is_refused_until_it_is_pasted_again() {
    let Some(world) = World::start().await else {
        return;
    };
    // Between the look at the profile and the start of its agent.
    world.set(&[SecretAddress {
        host: ELSEWHERE.into(),
        ..route()
    }]);
    let said = why(world.launch_with(world.request("")).await);
    assert!(said.contains("holds no value for it"), "{said}");
    world.set(&[SecretAddress {
        address_env: "ANOTHER_URL".into(),
        ..route()
    }]);
    let said = why(world.launch_with(world.request("")).await);
    assert!(said.contains("changed after"), "{said}");
    world.set(&[route()]);
    {
        let mut live = world.state.profiles.write();
        live.profiles[0].env.insert("EXTRA".into(), "1".into());
    }
    let said = why(world.launch_with(world.request("")).await);
    assert!(said.contains("changed after"), "{said}");
    // What the file's watcher and Settings do when they put a changed profile in force.
    world
        .state
        .secret_address
        .keep_if_unchanged(&world.state.profiles.read());
    assert!(!world.is_held());
    let said = why(world.launch_with(world.request("")).await);
    assert!(said.contains("holds no value"), "{said}");
    assert!(
        !world.project.join("agent-env.txt").exists(),
        "it was started"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_launch_nobody_started_by_hand_is_refused_and_not_started_without_the_secret() {
    let Some(world) = World::start().await else {
        return;
    };
    // The door a fork, a handoff, a check, a Clarify, a judge and a trigger go through.
    let door = resolve_launch(&world.state, Some("fixture-acp"), None, None);
    let Err(refused) = door else {
        panic!("it was let through")
    };
    assert!(refused.message.contains("only a Thread you start yourself"));
    let request = ThreadStartRequest {
        by_hand: false,
        ..world.request("")
    };
    let said = why(world.launch_with(request).await);
    assert!(said.contains("only a Thread you start yourself"), "{said}");
    // The window cannot say it is by hand: the field is not read from it.
    let sent: ThreadStartRequest =
        serde_json::from_str(r#"{"prompt":"x","by_hand":true}"#).unwrap();
    assert!(!sent.by_hand);
    assert!(
        !world.project.join("agent-env.txt").exists(),
        "it was started"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_second_copy_the_agent_would_be_given_refuses_the_launch() {
    let Some(world) = World::start().await else {
        return;
    };
    let refused = |said: String, about: &str| assert!(said.contains(about), "{about}: {said}");

    std::env::set_var("MADE_UP_TOKEN", "anything");
    let said = why(world.launch_with(world.request("")).await);
    std::env::remove_var("MADE_UP_TOKEN");
    refused(said, "the environment Tervin was started in");

    std::env::set_var("ANOTHER_NAME", format!("x{VALUE}x"));
    let said = why(world.launch_with(world.request("")).await);
    std::env::remove_var("ANOTHER_NAME");
    refused(said, "ANOTHER_NAME holds the value");

    let said = why(world
        .launch_with(world.request(&format!("use {VALUE}")))
        .await);
    refused(said, "the prompt");

    // In the profile itself, approved with the paste and still refused.
    for in_args in [true, false] {
        let kept = world.state.profiles.read().clone();
        {
            let mut live = world.state.profiles.write();
            if in_args {
                live.profiles[0].args.push(VALUE.into());
            } else {
                live.profiles[0].env.insert("ALSO".into(), VALUE.into());
            }
        }
        world.paste();
        let said = why(world.launch_with(world.request("")).await);
        refused(said, if in_args { "arguments" } else { "ALSO holds" });
        *world.state.profiles.write() = kept;
    }
    assert!(
        !world.project.join("agent-env.txt").exists(),
        "it was started"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_login_shell_that_sets_the_name_or_does_not_answer_refuses_the_launch() {
    for (login, about) in [
        (
            (|_: &str| Ok(LoginVar::Set("anything".into()))) as fn(&str) -> _,
            "your login shell",
        ),
        (|_| Err("did not answer in time".into()), "could not check"),
    ] {
        let Some(world) = World::start_with(login).await else {
            return;
        };
        let said = why(world.launch_with(world.request("")).await);
        assert!(said.contains(about), "{said}");
    }
}

#[test]
fn a_route_is_one_named_host_and_two_plain_names_on_one_profile() {
    let profile = AgentProfile::default_claude();
    let mut profiles = agent_runtime::ProfileConfig {
        profiles: vec![
            profile.clone(),
            AgentProfile {
                id: "second".into(),
                ..profile
            },
        ],
        ..Default::default()
    };
    let refused = |route: SecretAddress| match with_route(&profiles, "claude", &route) {
        Ok(_) => panic!("it was taken"),
        Err(e) => e.message,
    };
    for host in [
        "https://api.example.test",
        "api.example.test:8443",
        "api.example.test/v1",
        "someone@api.example.test",
        "API.example.test",
        "127.0.0.1",
        "0x7f.1",
        "[::1]",
        "localhost",
        ".example.test",
        "example.test.",
        "",
    ] {
        let said = refused(SecretAddress {
            host: host.into(),
            ..route()
        });
        assert!(said.contains("one host"), "{host}: {said}");
    }
    for name in [VALUE, "", "9TOKEN", "MADE_UP_URL", "OPENAI_API_KEY"] {
        let said = refused(SecretAddress {
            name: name.into(),
            ..route()
        });
        assert!(!said.contains(VALUE), "{said}");
    }
    let (next, _) = with_route(&profiles, "claude", &route()).unwrap();
    profiles = next;
    // One for a site in a profile. Another profile's is another row, under that profile's name.
    for (route, about) in [
        (
            SecretAddress {
                name: "SECOND_TOKEN".into(),
                address_env: "SECOND_URL".into(),
                ..route()
            },
            "already has a secret for api.example.test",
        ),
        (
            SecretAddress {
                host: ELSEWHERE.into(),
                address_env: "SECOND_URL".into(),
                ..route()
            },
            "same variable name",
        ),
        (
            SecretAddress {
                host: ELSEWHERE.into(),
                name: "MADE_UP_URL".into(),
                address_env: "SECOND_URL".into(),
            },
            "same variable name",
        ),
    ] {
        let said = with_route(&profiles, "claude", &route).err().unwrap();
        assert!(said.message.contains(about), "{}", said.message);
    }
    with_route(&profiles, "second", &route()).unwrap();
    for n in 0..8 {
        let route = SecretAddress {
            name: format!("T{n}"),
            host: format!("h{n}.example.test"),
            address_env: format!("U{n}"),
        };
        match with_route(&profiles, "claude", &route) {
            Ok((next, _)) => profiles = next,
            Err(e) => assert!(n == 7 && e.message.contains("at most 8"), "{}", e.message),
        }
    }
    assert_eq!(profiles.profiles[0].secret_addresses.len(), 8);

    for pasted in [
        "ab12cd",
        "two words here",
        "caf\u{e9}-value-here",
        "a\nb-value-here",
    ] {
        let Err(e) = Pasted::new(pasted).usable() else {
            panic!("{pasted:?} was taken")
        };
        assert!(!e.message.contains(pasted), "{}", e.message);
    }
}

/// Every file under `dir` that holds `needle`.
fn holding(dir: &Path, needle: &[u8], found: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let kind = entry.file_type().unwrap();
        if kind.is_dir() {
            holding(&entry.path(), needle, found);
        } else if kind.is_file() {
            let bytes = std::fs::read(entry.path()).unwrap_or_default();
            if bytes.windows(needle.len()).any(|w| w == needle) {
                found.push(entry.path());
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_value_is_in_no_file_audit_row_log_or_answer_to_the_window() {
    let Some(world) = World::start().await else {
        return;
    };
    let agent = world.launched().await;
    for path in [
        "/v1/items?key=private-query",
        "/denied",
        "/echo-header",
        "/echo-body",
        "/hangs-up",
        "/away",
    ] {
        let (said, err) = agent.curl(path, &[]).await;
        assert!(!said.contains(VALUE) && !err.contains(VALUE), "{path}");
    }
    let _ = agent
        .raw(&agent.get("/v1/items").replacen("GET", "POST", 1))
        .await;

    // What an agent does with what it has: says it, in an event and in a command's Block.
    let (store, runtime) = (
        &world.state.store,
        world.state.agents.read().get("fixture-acp"),
    );
    let event = tervin_core::TervinEvent::new(
        runtime.unwrap().identity(),
        format!("env printed {}", agent.env),
        tervin_core::EventPayload::UserPrompted {
            text: agent.env.clone(),
            attached: None,
        },
    );
    store.append_event(&event, Some(&agent.env)).unwrap();

    let rows = store.recent_audit(100).unwrap();
    let ours: Vec<_> = rows
        .iter()
        .filter(|r| r.action.starts_with("secret address"))
        .collect();
    assert_eq!(ours.len(), 12, "{ours:?}");
    let newest_first: Vec<_> = ours.iter().rev().take(4).collect();
    assert_eq!(
        newest_first[0].action,
        format!("secret address: GET {HOST} with MADE_UP_TOKEN")
    );
    assert_eq!(newest_first[0].phase, "requested");
    assert_eq!(newest_first[1].detail.as_deref(), Some("HTTP 200"));
    assert_eq!(newest_first[3].detail.as_deref(), Some("HTTP 401"));
    let audit = serde_json::to_string(&rows).unwrap();
    for never in [VALUE, "private-query", "/v1/items", STAND_IN] {
        assert!(!audit.contains(never), "{never} is in the audit: {audit}");
    }

    let state = world.state.secret_address.state();
    let window = serde_json::to_string(&state).unwrap();
    assert!(window.contains(HOST) && window.contains("\"threads\":1"));
    for never in [VALUE, "private-query", "/v1/items", "/away", STAND_IN] {
        assert!(!window.contains(never), "{never}: {window}");
    }
    let last = state[0].last.as_ref().unwrap();
    assert_eq!((&last.thread, last.method.as_str()), (&agent.thread, "GET"));
    let outcome = last.outcome.as_deref().unwrap();
    assert!(outcome.contains("sent the request on"), "{outcome}");
    let profiles = serde_json::to_string(&*world.state.profiles.read()).unwrap();
    assert!(profiles.contains(HOST) && !profiles.contains(VALUE));

    world.state.recorder.settle(Duration::from_secs(5));
    std::io::stdout().flush().unwrap();
    let mut found = Vec::new();
    holding(world.home.path(), VALUE.as_bytes(), &mut found);
    assert!(found.is_empty(), "{found:?}");
    // The search does see these files: the stand-in the agent was given is in some.
    holding(world.home.path(), agent.stand_in.as_bytes(), &mut found);
    assert!(!found.is_empty());

    let log = String::from_utf8_lossy(&log().lock().unwrap()).into_owned();
    assert!(
        log.contains(HOST),
        "nothing was logged, so this proves nothing"
    );
    assert!(!log.contains(VALUE), "the value was logged");
}

fn second_route() -> SecretAddress {
    SecretAddress {
        name: "SECOND_TOKEN".into(),
        host: ELSEWHERE.into(),
        address_env: "SECOND_URL".into(),
    }
}

/// The same agent, seen through its second secret.
fn second(agent: &Agent) -> Agent {
    let var = |name: &str| {
        let named = format!("{name}=");
        let line = agent.env.lines().find_map(|l| l.strip_prefix(&named));
        line.unwrap().to_string()
    };
    Agent {
        thread: agent.thread.clone(),
        session: agent.session.clone(),
        stand_in: var("SECOND_TOKEN"),
        url: var("SECOND_URL"),
        env: agent.env.clone(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_of_two_secrets_goes_to_its_own_site_and_never_to_the_others() {
    let Some(world) = World::start().await else {
        return;
    };
    // The second leaves the first held.
    set(
        &world.state,
        &world.profile(),
        second_route(),
        Pasted::new(SECOND_VALUE),
    )
    .unwrap();
    assert!(world.is_held());
    let one = world.launched().await;
    let two = second(&one);
    assert!(!one.env.contains(VALUE) && !one.env.contains(SECOND_VALUE));
    assert_ne!(one.stand_in, two.stand_in);

    for (agent, host, value, not) in [
        (&one, HOST, VALUE, SECOND_VALUE),
        (&two, ELSEWHERE, SECOND_VALUE, VALUE),
    ] {
        let (said, err) = agent.curl("/v1/items", &[]).await;
        assert_eq!(status(&said), "200", "{said}{err}");
        let head = world.host.heads().pop().unwrap().to_ascii_lowercase();
        assert!(head.contains(&format!("host: {host}\r\n")), "{head}");
        assert!(head.contains(&format!("bearer {value}\r\n")), "{head}");
        assert!(!head.contains(not), "{head}");
    }

    // One stand-in at the other's address, and one address told to be the other.
    let before = world.host.dialled();
    let crossed = one.get("/v1/items").replace(&one.stand_in, &two.stand_in);
    assert_eq!(status(&one.raw(&crossed).await), "401");
    let named = one.get(&format!("https://{ELSEWHERE}/v1/items"));
    assert_eq!(status(&one.raw(&named).await), "400");
    assert_eq!(world.host.dialled(), before);
    // Sent on from the first site to the second, which has a secret here too.
    let (said, _) = one.curl("/away", &["-L"]).await;
    assert_eq!(status(&said), "502", "{said}");
    assert_eq!(world.host.dialled(), before + 1);
    // The first site's answer holds the second's value.
    let (said, _) = one.curl("/echo-second", &[]).await;
    assert_eq!(status(&said), "502", "{said}");
    assert!(!said.contains(SECOND_VALUE));

    // Forgetting one ends that one, in the Thread that has both.
    let open = half_asked(&one).await;
    world.state.secret_address.forget(ID, HOST);
    is_over(&world, &one, open).await;
    assert_eq!(status(&two.curl("/v1/items", &[]).await.0), "200");
    let said = why(world.launch_with(world.request("")).await);
    assert!(said.contains(HOST) && !said.contains(ELSEWHERE), "{said}");
    // Another secret for that site has not been used, whatever the one before it was.
    let used = || {
        let state = world.state.secret_address.state();
        let last = |host: &str| state.iter().any(|s| s.host == host && s.last.is_some());
        (last(HOST), last(ELSEWHERE))
    };
    assert_eq!(used(), (true, true));
    remove(&world.state, ID, HOST).unwrap();
    assert_eq!(used(), (false, true));
    assert_eq!(world.profile().secret_addresses, [second_route()]);
    assert_eq!(status(&two.curl("/v1/items", &[]).await.0), "200");
    // Stop ends all of them.
    let open = half_asked(&two).await;
    world.state.secret_address.end(&two.thread);
    is_over(&world, &two, open).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn one_sites_value_is_not_taken_for_another_nor_handed_to_a_thread_with_a_third() {
    let Some(world) = World::start().await else {
        return;
    };
    let refused = set(
        &world.state,
        &world.profile(),
        second_route(),
        Pasted::new(VALUE),
    )
    .unwrap_err();
    assert!(refused.message.contains(HOST), "{}", refused.message);
    assert!(!refused.message.contains(VALUE), "{}", refused.message);
    assert_eq!(world.profile().secret_addresses, [route()]);

    // Another profile's secret, written in this one's prompt.
    let other = AgentProfile {
        id: "other".into(),
        secret_addresses: Vec::new(),
        ..world.profile()
    };
    let mut both = world.state.profiles.read().clone();
    both.profiles.push(other.clone());
    put_in_force(&world.state, both).unwrap();
    let pasted = Pasted::new(SECOND_VALUE);
    set(&world.state, &other, second_route(), pasted).unwrap();
    let asked = world.request(&format!("use {SECOND_VALUE}"));
    let said = why(world.launch_with(asked).await);
    assert!(said.contains("the prompt"), "{said}");
    let third = || Pasted::new("made-up-value-number-three");
    // As it was before the secret above, which is not what is there now.
    let stale = set(&world.state, &other, route(), third()).unwrap_err();
    assert!(stale.message.contains("changed after"), "{}", stale.message);
    // Two profiles, one site: each its own row, and forgetting one leaves the other.
    let other = world.state.profile(Some("other")).unwrap();
    set(&world.state, &other, route(), third()).unwrap();
    world.state.secret_address.forget("other", HOST);
    let state = world.state.secret_address.state();
    let held: Vec<_> = (state.iter().filter(|s| s.held))
        .map(|s| (s.profile.as_str(), s.host.as_str()))
        .collect();
    assert_eq!(held, [(ID, HOST), ("other", ELSEWHERE)]);
}

#[test]
fn a_thread_recorded_with_one_secret_before_there_could_be_several_is_still_the_same_run() {
    use sha2::{Digest, Sha256};
    let mut profile = AgentProfile::default_claude();
    profile.secret_addresses = vec![route()];
    // As #916 wrote it into the record.
    let facts = serde_json::json!([[
        "claude-code", "claude", null, [], {}, []
    ], {
        "name": "MADE_UP_TOKEN", "host": HOST, "address_env": "MADE_UP_URL"
    }]);
    let recorded: String = Sha256::digest(facts.to_string().as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    assert_eq!(tervin_app::commands::execution_identity(&profile), recorded);
}
