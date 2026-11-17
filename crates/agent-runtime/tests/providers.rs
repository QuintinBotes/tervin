//! The one provider request (spec 009, review gate item 5), against hand-written servers.
//!
//! Every server here is a real loopback listener speaking HTTP/1.1 by hand and recording the
//! whole request it received, bytes and all, because the claims are about bytes: which header
//! carried the key, that there was no body and no query, that a redirect was not followed and
//! a proxy not used. `request_models` takes the full URL so it can be pointed here; production
//! builds the URL from the provider table and nothing else.
//!
//! No real provider is contacted in the default run. The live test at the end is behind
//! `TERVIN_LIVE_PROVIDERS=1`.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use agent_runtime::models::{request_models, ModelsReply, ModelsRoute, ProviderId, PROVIDERS};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// The process environment is read by a proxy-aware client; one test changes it. A tokio
/// mutex, because the guard is held across the request.
async fn one_at_a_time() -> tokio::sync::MutexGuard<'static, ()> {
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    LOCK.lock().await
}

/// A key-shaped value assembled at run time, so the source holds nothing a scanner stops on.
fn key(provider: &str) -> String {
    ["test", provider, "key", "SENTINEL0009"].join("-")
}

fn route(id: ProviderId) -> ModelsRoute {
    PROVIDERS
        .iter()
        .find(|p| p.id == id)
        .and_then(|p| p.route)
        .expect("a provider with a route")
}

/// How a recording server answers.
#[derive(Clone)]
enum Reply {
    /// Status line, extra headers, body.
    With(&'static str, String, String),
    /// Accept, read the request, say nothing.
    Silent,
    /// Send a success status and headers promising a body, then nothing.
    HeadersThenStall,
    /// A success whose body is far past the reply limit, written until the client hangs up.
    Endless,
}

fn ok(body: &str) -> Reply {
    Reply::With(
        "200 OK",
        "Content-Type: application/json\r\n".into(),
        body.into(),
    )
}

struct Server {
    port: u16,
    /// Every request received, whole.
    requests: Arc<Mutex<Vec<Vec<u8>>>>,
    /// Bytes of body written before the client stopped reading, for `Endless`.
    written: Arc<Mutex<usize>>,
}

impl Server {
    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}{path}", self.port)
    }
    fn received(&self) -> Vec<String> {
        self.requests
            .lock()
            .unwrap()
            .iter()
            .map(|r| String::from_utf8_lossy(r).into_owned())
            .collect()
    }
}

async fn server(reply: Reply) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let requests = Arc::new(Mutex::new(Vec::new()));
    let written = Arc::new(Mutex::new(0usize));
    let (log, count) = (requests.clone(), written.clone());
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let (log, count, reply) = (log.clone(), count.clone(), reply.clone());
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                let head_end = loop {
                    if let Some(at) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        break at + 4;
                    }
                    match socket.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                    }
                };
                // Whatever body the client declared, so "no body" is observed, not assumed.
                let head = String::from_utf8_lossy(&raw[..head_end]).to_ascii_lowercase();
                let declared = head
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length:"))
                    .and_then(|v| v.trim().parse::<usize>().ok())
                    .unwrap_or(0);
                while raw.len() < head_end + declared {
                    match socket.read(&mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                    }
                }
                log.lock().unwrap().push(raw);
                match reply {
                    Reply::With(status, headers, body) => {
                        let response = format!(
                            "HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\n\
                             Connection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = socket.write_all(response.as_bytes()).await;
                    }
                    Reply::Silent => tokio::time::sleep(Duration::from_secs(30)).await,
                    Reply::HeadersThenStall => {
                        let _ = socket
                            .write_all(
                                b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                                  Content-Length: 100\r\n\r\n{\"data\":",
                            )
                            .await;
                        tokio::time::sleep(Duration::from_secs(30)).await;
                    }
                    Reply::Endless => {
                        let total = 8 * 1024 * 1024;
                        let head = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                             Content-Length: {total}\r\n\r\n"
                        );
                        if socket.write_all(head.as_bytes()).await.is_err() {
                            return;
                        }
                        let chunk = vec![b' '; 64 * 1024];
                        while *count.lock().unwrap() < total {
                            if socket.write_all(&chunk).await.is_err() {
                                return;
                            }
                            *count.lock().unwrap() += chunk.len();
                        }
                    }
                }
            });
        }
    });
    Server {
        port,
        requests,
        written,
    }
}

/// One header's value from a recorded request, by lower-case name.
fn header(request: &str, name: &str) -> Option<String> {
    request
        .split("\r\n\r\n")
        .next()?
        .lines()
        .skip(1)
        .find_map(|line| {
            let (n, v) = line.split_once(':')?;
            (n.trim().eq_ignore_ascii_case(name)).then(|| v.trim().to_string())
        })
}

fn body(request: &str) -> &str {
    request.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("")
}

fn undecided(reply: &ModelsReply) -> &str {
    match reply {
        ModelsReply::Undecided(reason) => reason,
        other => panic!("expected undecided, got {other:?}"),
    }
}

#[tokio::test]
async fn a_test_connection_sends_the_key_as_a_header_and_nothing_else() {
    // Anthropic: `x-api-key` with `anthropic-version`, and no bearer.
    let anthropic = server(ok(
        r#"{"data":[{"id":"claude-a"},{"id":"claude-b"}],"has_more":false}"#,
    ))
    .await;
    let reply = request_models(
        &anthropic.url("/v1/models"),
        &route(ProviderId::Anthropic),
        &key("anthropic"),
    )
    .await;
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 2,
            more: false
        }
    );
    let sent = anthropic.received();
    assert_eq!(sent.len(), 1, "one press is one request");
    let request = &sent[0];
    assert!(
        request.starts_with("GET /v1/models HTTP/1.1\r\n"),
        "{request}"
    );
    assert_eq!(header(request, "x-api-key"), Some(key("anthropic")));
    assert_eq!(
        header(request, "anthropic-version").as_deref(),
        Some("2023-06-01")
    );
    assert_eq!(header(request, "authorization"), None);
    assert_eq!(body(request), "");
    assert!(header(request, "content-length").is_none_or(|v| v == "0"));
    assert_eq!(
        request.matches(&key("anthropic")).count(),
        1,
        "the key once, in its header"
    );

    // OpenAI: the bearer and nothing beside it.
    let openai = server(ok(r#"{"object":"list","data":[{"id":"gpt-a"}]}"#)).await;
    let reply = request_models(
        &openai.url("/v1/models"),
        &route(ProviderId::OpenAi),
        &key("openai"),
    )
    .await;
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 1,
            more: false
        }
    );
    let request = &openai.received()[0];
    assert!(
        request.starts_with("GET /v1/models HTTP/1.1\r\n"),
        "{request}"
    );
    assert_eq!(
        header(request, "authorization"),
        Some(format!("Bearer {}", key("openai")))
    );
    assert_eq!(header(request, "x-api-key"), None);
    assert_eq!(header(request, "anthropic-version"), None);
    assert_eq!(body(request), "");
}

#[tokio::test]
async fn the_google_request_carries_its_key_in_the_header_the_table_names() {
    let google = server(ok(r#"{"models":[{"name":"models/gemini-example"}]}"#)).await;
    let reply = request_models(
        &google.url("/v1beta/models"),
        &route(ProviderId::Google),
        &key("google"),
    )
    .await;
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 1,
            more: false
        }
    );
    let request = &google.received()[0];
    assert!(
        request.starts_with("GET /v1beta/models HTTP/1.1\r\n"),
        "{request}"
    );
    assert_eq!(header(request, "x-goog-api-key"), Some(key("google")));
    assert_eq!(header(request, "authorization"), None);
    assert!(
        !request.lines().next().unwrap().contains("key="),
        "the key is never a query"
    );
}

#[tokio::test]
async fn a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named() {
    let elsewhere = server(ok(r#"{"data":[]}"#)).await;
    let named = server(Reply::With(
        "302 Found",
        format!("Location: {}\r\n", elsewhere.url("/v1/models")),
        String::new(),
    ))
    .await;
    for (provider, path) in [
        (ProviderId::Anthropic, "/v1/models"),
        (ProviderId::OpenAi, "/v1/models"),
        (ProviderId::Google, "/v1beta/models"),
    ] {
        let reply = request_models(&named.url(path), &route(provider), &key("any")).await;
        assert!(undecided(&reply).contains("302"), "{reply:?}");
    }
    assert!(
        elsewhere.received().is_empty(),
        "the redirect target was contacted"
    );
}

#[tokio::test]
async fn the_key_of_one_provider_is_not_sent_to_another_provider_s_host() {
    let anthropic = server(ok(r#"{"data":[]}"#)).await;
    let openai = server(ok(r#"{"data":[]}"#)).await;
    request_models(
        &anthropic.url("/v1/models"),
        &route(ProviderId::Anthropic),
        &key("anthropic"),
    )
    .await;
    request_models(
        &openai.url("/v1/models"),
        &route(ProviderId::OpenAi),
        &key("openai"),
    )
    .await;
    let at_anthropic = anthropic.received().concat();
    let at_openai = openai.received().concat();
    assert!(at_anthropic.contains(&key("anthropic")) && !at_anthropic.contains(&key("openai")));
    assert!(at_openai.contains(&key("openai")) && !at_openai.contains(&key("anthropic")));
}

#[tokio::test]
async fn a_401_is_undecided_with_the_status_in_the_reason() {
    // The body quotes the key back, which some providers do; it is never read.
    let refusing = server(Reply::With(
        "401 Unauthorized",
        "Content-Type: application/json\r\n".into(),
        format!(r#"{{"error":"invalid key {}"}}"#, key("anthropic")),
    ))
    .await;
    let reply = request_models(
        &refusing.url("/v1/models"),
        &route(ProviderId::Anthropic),
        &key("anthropic"),
    )
    .await;
    let reason = undecided(&reply);
    assert!(reason.contains("401"), "{reason}");
    assert!(!reason.contains("SENTINEL0009"), "{reason}");
}

#[tokio::test]
async fn a_refused_connection_is_the_only_outcome_reported_as_an_absence() {
    let port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let reply = request_models(
        &format!("http://127.0.0.1:{port}/v1/models"),
        &route(ProviderId::OpenAi),
        &key("openai"),
    )
    .await;
    assert_eq!(reply, ModelsReply::Refused);

    // Every other failure is a reason, never an absence.
    for failing in [
        Reply::With("500 Internal Server Error", String::new(), String::new()),
        Reply::With("404 Not Found", String::new(), String::new()),
        ok("<html>not json</html>"),
    ] {
        let s = server(failing).await;
        let reply = request_models(
            &s.url("/v1/models"),
            &route(ProviderId::OpenAi),
            &key("openai"),
        )
        .await;
        assert!(matches!(reply, ModelsReply::Undecided(_)), "{reply:?}");
    }
}

#[tokio::test]
async fn a_200_that_is_not_a_model_list_is_undecided_and_counts_no_models() {
    for provider in [ProviderId::Anthropic, ProviderId::OpenAi] {
        for not_a_list in [
            "{}",
            r#"{"error":"bad"}"#,
            r#"{"data":[{}]}"#,
            r#"{"data":{}}"#,
            r#"{"data":[{"id":""}]}"#,
            r#"[{"id":"a"}]"#,
            "<html><body>a login page</body></html>",
        ] {
            let s = server(ok(not_a_list)).await;
            let reply = request_models(&s.url("/v1/models"), &route(provider), &key("any")).await;
            assert_eq!(
                undecided(&reply),
                "the reply was not a model list",
                "{provider:?} {not_a_list}"
            );
        }
    }
}

#[tokio::test]
async fn an_empty_list_is_listed_with_zero_and_is_not_undecided() {
    for (provider, path, empty) in [
        (
            ProviderId::Anthropic,
            "/v1/models",
            r#"{"data":[],"has_more":false}"#,
        ),
        (
            ProviderId::OpenAi,
            "/v1/models",
            r#"{"object":"list","data":[]}"#,
        ),
        (ProviderId::Google, "/v1beta/models", r#"{"models":[]}"#),
    ] {
        let s = server(ok(empty)).await;
        let reply = request_models(&s.url(path), &route(provider), &key("any")).await;
        assert_eq!(
            reply,
            ModelsReply::Listed {
                models: 0,
                more: false
            },
            "{provider:?}"
        );
    }
}

#[tokio::test]
async fn a_google_reply_is_read_from_models_and_names() {
    let s = server(ok(
        r#"{"models":[{"name":"models/gemini-a","displayName":"A"},{"name":"models/gemini-b"}]}"#,
    ))
    .await;
    let reply = request_models(
        &s.url("/v1beta/models"),
        &route(ProviderId::Google),
        &key("google"),
    )
    .await;
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 2,
            more: false
        }
    );

    // A `data` array is another vendor's shape, not Google's.
    let s = server(ok(r#"{"data":[{"id":"gemini-a"}]}"#)).await;
    let reply = request_models(
        &s.url("/v1beta/models"),
        &route(ProviderId::Google),
        &key("google"),
    )
    .await;
    assert_eq!(undecided(&reply), "the reply was not a model list");
}

#[tokio::test]
async fn a_reply_that_says_there_are_more_is_counted_as_this_reply_only() {
    let s = server(ok(
        r#"{"data":[{"id":"a"},{"id":"b"}],"has_more":true,"last_id":"b"}"#,
    ))
    .await;
    let reply = request_models(
        &s.url("/v1/models"),
        &route(ProviderId::Anthropic),
        &key("any"),
    )
    .await;
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 2,
            more: true
        }
    );
    let s = server(ok(
        r#"{"models":[{"name":"models/a"}],"nextPageToken":"page-2"}"#,
    ))
    .await;
    let reply = request_models(
        &s.url("/v1beta/models"),
        &route(ProviderId::Google),
        &key("any"),
    )
    .await;
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 1,
            more: true
        }
    );
    // One press sends one request: the continuation is not followed.
    assert_eq!(s.received().len(), 1);
}

#[tokio::test]
async fn a_google_entry_with_nothing_after_models_is_not_a_model() {
    for entry in [
        r#"{"models":[{"name":"models/"}]}"#,
        r#"{"models":[{"name":"gemini-example"}]}"#,
        r#"{"models":[{"name":"models/a/b"}]}"#,
        r#"{"models":[{}]}"#,
    ] {
        let s = server(ok(entry)).await;
        let reply = request_models(
            &s.url("/v1beta/models"),
            &route(ProviderId::Google),
            &key("any"),
        )
        .await;
        assert_eq!(
            undecided(&reply),
            "the reply was not a model list",
            "{entry}"
        );
    }
}

#[tokio::test]
async fn a_google_reply_with_only_a_continuation_is_an_empty_page_that_says_there_are_more() {
    for (page, more) in [(r#"{"nextPageToken":"next"}"#, true), ("{}", false)] {
        let s = server(ok(page)).await;
        let reply = request_models(
            &s.url("/v1beta/models"),
            &route(ProviderId::Google),
            &key("any"),
        )
        .await;
        assert_eq!(reply, ModelsReply::Listed { models: 0, more }, "{page}");
    }
}

#[tokio::test]
async fn a_google_error_object_is_never_an_empty_page() {
    for error in [
        r#"{"error":{"code":400,"message":"x"}}"#,
        r#"{"nextPageToken":"next","error":{}}"#,
        r#"{"nextPageToken":5}"#,
    ] {
        let s = server(ok(error)).await;
        let reply = request_models(
            &s.url("/v1beta/models"),
            &route(ProviderId::Google),
            &key("any"),
        )
        .await;
        assert_eq!(
            undecided(&reply),
            "the reply was not a model list",
            "{error}"
        );
    }
}

#[tokio::test]
async fn a_reply_larger_than_the_limit_is_undecided_and_reading_stops() {
    let s = server(Reply::Endless).await;
    let reply = request_models(
        &s.url("/v1/models"),
        &route(ProviderId::OpenAi),
        &key("any"),
    )
    .await;
    assert_eq!(undecided(&reply), "the reply was larger than 1 MiB");
    // The server is still trying to write eight; it got rid of far fewer before the client
    // hung up. Socket buffers on both ends account for the slack over one.
    tokio::time::sleep(Duration::from_millis(200)).await;
    let written = *s.written.lock().unwrap();
    assert!(written < 8 * 1024 * 1024, "{written} bytes were written");
}

#[tokio::test]
async fn a_host_that_accepts_and_never_answers_is_undecided_inside_the_probe_timeout() {
    let s = server(Reply::Silent).await;
    let started = Instant::now();
    let reply = request_models(
        &s.url("/v1/models"),
        &route(ProviderId::Anthropic),
        &key("any"),
    )
    .await;
    assert!(undecided(&reply).contains("timed out"), "{reply:?}");
    assert!(
        started.elapsed() < Duration::from_millis(2500),
        "{:?}",
        started.elapsed()
    );
}

#[tokio::test]
async fn a_host_that_sends_headers_and_then_stalls_the_body_is_undecided_inside_the_probe_timeout()
{
    let s = server(Reply::HeadersThenStall).await;
    let started = Instant::now();
    let reply = request_models(
        &s.url("/v1/models"),
        &route(ProviderId::OpenAi),
        &key("any"),
    )
    .await;
    assert!(matches!(reply, ModelsReply::Undecided(_)), "{reply:?}");
    assert!(
        started.elapsed() < Duration::from_millis(2500),
        "{:?}",
        started.elapsed()
    );
}

#[tokio::test]
async fn the_reason_a_test_failed_never_contains_the_key() {
    let secret = key("anthropic");
    let refused_port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let mut urls = vec![format!("http://127.0.0.1:{refused_port}/v1/models")];
    for failing in [
        Reply::With(
            "401 Unauthorized",
            String::new(),
            format!("bad key {secret}"),
        ),
        Reply::With("500 Internal Server Error", String::new(), secret.clone()),
        ok(&format!("not json {secret}")),
        ok(&format!(r#"{{"error":"{secret}"}}"#)),
        Reply::HeadersThenStall,
    ] {
        urls.push(server(failing).await.url("/v1/models"));
    }
    for url in urls {
        let reply = request_models(&url, &route(ProviderId::Anthropic), &secret).await;
        assert!(!format!("{reply:?}").contains("SENTINEL0009"), "{reply:?}");
    }
    // A key that cannot be a header value is refused before anything is sent.
    let s = server(ok(r#"{"data":[]}"#)).await;
    let reply = request_models(
        &s.url("/v1/models"),
        &route(ProviderId::Anthropic),
        "line\nbreak",
    )
    .await;
    assert_eq!(undecided(&reply), "the key cannot be sent as a header");
    assert!(s.received().is_empty());
}

#[tokio::test]
async fn a_proxy_in_the_environment_is_not_used() {
    let _one = one_at_a_time().await;
    let proxy = server(ok(r#"{"data":[]}"#)).await;
    let target = server(ok(r#"{"data":[{"id":"direct"}]}"#)).await;
    let proxy_url = format!("http://127.0.0.1:{}", proxy.port);
    for var in ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
        std::env::set_var(var, &proxy_url);
    }
    std::env::remove_var("NO_PROXY");
    std::env::remove_var("no_proxy");
    let reply = request_models(
        &target.url("/v1/models"),
        &route(ProviderId::OpenAi),
        &key("openai"),
    )
    .await;
    for var in ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
        std::env::remove_var(var);
    }
    assert_eq!(
        reply,
        ModelsReply::Listed {
            models: 1,
            more: false
        }
    );
    assert_eq!(
        target.received().len(),
        1,
        "the target was not reached directly"
    );
    assert!(
        proxy.received().is_empty(),
        "the request went through the proxy"
    );
}

/// Against the real hosts, with the keys in this environment. Skipped by default: it needs
/// `TERVIN_LIVE_PROVIDERS=1`, and each half returns early, saying so, without its variable.
#[tokio::test]
async fn the_real_anthropic_and_openai_hosts_answer_a_models_request_with_the_header_the_table_names(
) {
    if std::env::var("TERVIN_LIVE_PROVIDERS").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_PROVIDERS=1 to send a request to the real hosts");
        return;
    }
    for id in [
        ProviderId::Anthropic,
        ProviderId::OpenAi,
        ProviderId::Google,
    ] {
        let provider = PROVIDERS.iter().find(|p| p.id == id).unwrap();
        let (Some(variable), Some(route)) = (provider.variable, provider.route) else {
            continue;
        };
        let Ok(value) = std::env::var(variable) else {
            eprintln!("skipped {}: {variable} is not set", provider.name);
            continue;
        };
        let url = format!("https://{}{}", route.host, route.path);
        let reply = request_models(&url, &route, &value).await;
        assert!(
            matches!(reply, ModelsReply::Listed { .. }),
            "{}: {reply:?}",
            provider.name
        );
        eprintln!("{}: {reply:?}", provider.name);
    }
}
