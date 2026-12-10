//! Settings, Model providers (spec 009): the rows the host composes, and one test per press.
//!
//! The status half is `providers::status` over plain inputs, the registry the app builds and
//! discovery rows in the shape `LocalModelRuntime::discover` returns (its own tests, in
//! `agent-runtime/tests/local_model.rs`, hold how they are produced). What is under test here
//! is the composition: which runtime lands in which row, what a variable is reported as, and
//! that nothing on the wire could hold a key.
//!
//! Tests that set a process environment variable take `one_at_a_time`, because the
//! environment is process-wide and the status reads it.

mod throwaway_home;

use std::ffi::OsString;
use std::sync::{Arc, Mutex, Mutex as StdMutex, MutexGuard};

use agent_runtime::models::{provider_of, ProviderId, OWN_CONFIGURATION};
use agent_runtime::runtime::{Discovery, EndpointObservation, Presence};
use agent_runtime::{AgentProfile, RuntimeRegistry};
use tervin_app::providers::{self, Registered};
use tervin_core::binaries::Located;

/// One test at a time where the process environment is read or written.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// What the app registers at startup: the adapters and the generic panes.
fn registered() -> Vec<Registered> {
    providers::registered(&RuntimeRegistry::new(None))
}

fn no_env(_: &str) -> Option<OsString> {
    None
}

fn on_path(binary: &str) -> Option<Located> {
    Some(Located::OnPath(format!("/usr/local/bin/{binary}").into()))
}

fn profile(id: &str, secrets: &[&str]) -> AgentProfile {
    serde_json::from_value(serde_json::json!({
        "id": id,
        "name": id,
        "runtime_id": "claude-code",
        "binary": "claude",
        "secrets_from_env": secrets,
        "sensitive": false,
    }))
    .expect("a profile in agents.toml's shape")
}

/// A discovery row in the shape `LocalModelRuntime::discover` returns.
fn endpoint_row(id: &str, name: &str, path: Option<&str>, presence: Presence) -> Discovery {
    let answered = presence == Presence::Observed;
    Discovery {
        runtime_id: id.to_string(),
        display_name: name.to_string(),
        available: answered,
        presence,
        checked_at: "2026-11-16T09:41:07Z".to_string(),
        version: None,
        path: path.map(str::to_string),
        notes: Vec::new(),
        capabilities: tervin_core::Capabilities::generic_terminal(),
        endpoint: Some(EndpointObservation {
            models: if answered { 2 } else { 0 },
            product: None,
            unset_key_variable: None,
        }),
    }
}

fn row(status: &providers::ProvidersStatus, id: ProviderId) -> &providers::ProviderRow {
    status
        .rows
        .iter()
        .find(|row| row.provider == id)
        .expect("a row per provider")
}

#[test]
fn every_registered_runtime_appears_in_exactly_one_row_or_in_the_own_configuration_line() {
    let registered = registered();
    let status = providers::status(&registered, None, &[], no_env, |_| None);

    assert_eq!(
        status.rows.iter().map(|r| r.provider).collect::<Vec<_>>(),
        [
            ProviderId::Anthropic,
            ProviderId::OpenAi,
            ProviderId::Google,
            ProviderId::Meta,
            ProviderId::Local
        ],
        "five rows, in the table's order"
    );
    for runtime in &registered {
        let rows = status
            .rows
            .iter()
            .filter(|r| r.runtimes.contains(&runtime.runtime_id))
            .count();
        let own = status.own_configuration.contains(&runtime.display_name);
        assert_eq!(
            rows + usize::from(own),
            1,
            "{} is in {rows} rows and {} the own-configuration line",
            runtime.runtime_id,
            if own { "in" } else { "not in" }
        );
        if own {
            assert_eq!(provider_of(&runtime.runtime_id), None);
        }
    }
    for id in OWN_CONFIGURATION {
        assert!(
            registered.iter().any(|r| r.runtime_id == id),
            "{id} is not registered"
        );
    }
}

#[test]
fn a_variable_is_reported_by_name_and_presence_and_by_the_profiles_that_name_it() {
    let profiles = [
        profile("work", &["ANTHROPIC_API_KEY"]),
        profile("ci", &["ANTHROPIC_API_KEY", "OTHER"]),
        profile("plain", &[]),
    ];
    let env = |name: &str| (name == "ANTHROPIC_API_KEY").then(|| OsString::from("present"));
    let status = providers::status(&registered(), None, &profiles, env, |_| None);

    let anthropic = row(&status, ProviderId::Anthropic)
        .variable
        .as_ref()
        .unwrap();
    assert_eq!(anthropic.name, "ANTHROPIC_API_KEY");
    assert!(anthropic.set);
    assert_eq!(anthropic.named_by, ["work", "ci"]);

    let openai = row(&status, ProviderId::OpenAi).variable.as_ref().unwrap();
    assert_eq!(openai.name, "OPENAI_API_KEY");
    assert!(!openai.set);
    assert!(openai.named_by.is_empty());

    // An empty value is a removal, as `LaunchConfig.env` treats one: not a key.
    let empty = |name: &str| (name == "OPENAI_API_KEY").then(OsString::new);
    let status = providers::status(&registered(), None, &[], empty, |_| None);
    assert!(
        !row(&status, ProviderId::OpenAi)
            .variable
            .as_ref()
            .unwrap()
            .set
    );
}

/// A server that answers every path with a one-model list, so a base URL whose path carries
/// a token still reaches it and is drawn as an endpoint that answered.
async fn answering_server() -> u16 {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                while !raw.windows(4).any(|w| w == b"\r\n\r\n") {
                    match socket.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                    }
                }
                let body = r#"{"data":[{"id":"m"}]}"#;
                let reply = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\
                     Connection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(reply.as_bytes()).await;
            });
        }
    });
    port
}

/// A key in the environment, or in a configured base URL, reaches no field of the status,
/// which holds names, presence and an endpoint's origin under spec 007's display rule.
#[tokio::test]
async fn the_status_wire_type_has_no_field_a_key_could_sit_in() {
    use agent_runtime::runtime::AgentRuntime;
    use agent_runtime::LocalModelRuntime;

    // Discovered for real, so each row's address is what `discover` printed. The backslash
    // URL is answered (its path is normalised to slashes); `blob:` is never sent at all.
    let port = answering_server().await;
    let backslashed = LocalModelRuntime::custom(
        "local-backslash",
        "Backslash",
        format!("http://127.0.0.1:{port}\\key\\SENTINEL0009/v1"),
    );
    let blob =
        LocalModelRuntime::custom("local-blob", "Blob", "blob:https://SENTINEL0009.invalid/v1");
    let rows = vec![backslashed.discover().await, blob.discover().await];
    let mut registry = RuntimeRegistry::new(None);
    for (id, base_url) in [
        (
            "local-backslash",
            format!("http://127.0.0.1:{port}\\key\\SENTINEL0009/v1"),
        ),
        (
            "local-blob",
            "blob:https://SENTINEL0009.invalid/v1".to_string(),
        ),
    ] {
        let saved: agent_runtime::SavedEndpoint = serde_json::from_value(serde_json::json!({
            "id": id, "name": id, "base_url": base_url,
        }))
        .unwrap();
        registry.add_saved_endpoint(&saved, None);
    }

    let sentinel = ["sk", "ant", "SENTINEL0009"].join("-");
    let status = {
        let _one = one_at_a_time();
        std::env::set_var("ANTHROPIC_API_KEY", &sentinel);
        let status = providers::status(
            &providers::registered(&registry),
            Some(("2026-11-16T09:41:07Z", &rows)),
            &[profile("work", &["ANTHROPIC_API_KEY"])],
            |name: &str| std::env::var_os(name),
            on_path,
        );
        std::env::remove_var("ANTHROPIC_API_KEY");
        status
    };
    let wire = serde_json::to_string(&status).unwrap();
    assert!(!wire.contains("SENTINEL0009"), "{wire}");
    assert!(
        row(&status, ProviderId::Anthropic)
            .variable
            .as_ref()
            .unwrap()
            .set
    );

    let local = row(&status, ProviderId::Local);
    let address = |id: &str| {
        local
            .endpoints
            .iter()
            .find(|e| e.runtime_id == id)
            .unwrap_or_else(|| panic!("{id} is not under Local"))
            .address
            .clone()
    };
    assert_eq!(
        address("local-backslash"),
        Some(format!("http://127.0.0.1:{port}"))
    );
    assert_eq!(
        address("local-blob").as_deref(),
        Some("the configured address")
    );
}

#[test]
fn a_cli_tervin_could_not_look_for_is_unproven_on_the_row_and_not_absent() {
    let unproven = |_: &str| {
        Some(Located::Unproven {
            reason: "could not check in time".to_string(),
        })
    };
    let status = providers::status(&registered(), None, &[], no_env, unproven);
    let anthropic = row(&status, ProviderId::Anthropic);
    let cli = anthropic.cli.as_ref().unwrap();
    assert_eq!(cli.binary, "claude");
    assert_eq!(
        cli.located,
        Some(Located::Unproven {
            reason: "could not check in time".to_string()
        })
    );
    let wire = serde_json::to_value(anthropic).unwrap();
    assert_eq!(wire["cli"]["located"]["kind"], "unproven");
    // Nothing to run a status verb with, so no CLI test is offered.
    assert!(anthropic
        .tests
        .iter()
        .all(|plan| !matches!(plan, providers::TestPlan::Cli { .. })));
}

#[test]
fn a_cli_not_looked_for_because_the_login_path_is_unread_says_so_and_not_absent() {
    let status = providers::status(&registered(), None, &[], no_env, |_| None);
    for provider in [ProviderId::Anthropic, ProviderId::OpenAi, ProviderId::Meta] {
        let cli = row(&status, provider).cli.as_ref().unwrap();
        assert_eq!(cli.located, None, "{provider:?}");
    }
    let wire = serde_json::to_value(row(&status, ProviderId::Anthropic)).unwrap();
    assert!(wire["cli"]["located"].is_null(), "{wire}");
}

#[test]
fn a_row_offers_a_request_plan_a_cli_plan_or_both_as_the_table_allows() {
    let status = providers::status(&registered(), None, &[], no_env, on_path);
    let plans = |id| serde_json::to_value(&row(&status, id).tests).unwrap();
    assert_eq!(
        plans(ProviderId::Anthropic),
        serde_json::json!([
            {"kind": "request", "host": "api.anthropic.com", "path": "/v1/models", "variable": "ANTHROPIC_API_KEY"},
            {"kind": "cli", "command": "claude auth status --json"},
        ])
    );
    assert_eq!(
        plans(ProviderId::OpenAi),
        serde_json::json!([
            {"kind": "request", "host": "api.openai.com", "path": "/v1/models", "variable": "OPENAI_API_KEY"},
            {"kind": "cli", "command": "codex login status"},
        ])
    );
    // Gemini CLI has no status verb that has been read.
    assert_eq!(
        plans(ProviderId::Google),
        serde_json::json!([
            {"kind": "request", "host": "generativelanguage.googleapis.com", "path": "/v1beta/models", "variable": "GEMINI_API_KEY"},
        ])
    );
    // Meta has no route; Local has neither.
    assert_eq!(
        plans(ProviderId::Meta),
        serde_json::json!([{"kind": "cli", "command": "muse usage --json"}])
    );
    assert_eq!(plans(ProviderId::Local), serde_json::json!([]));

    // A CLI that is not installed offers no CLI test.
    let absent = providers::status(&registered(), None, &[], no_env, |_| {
        Some(Located::NotInstalled)
    });
    assert!(row(&absent, ProviderId::Meta).tests.is_empty());
}

#[test]
fn a_saved_endpoint_at_a_remote_address_is_its_own_entry_under_local() {
    let mut registry = RuntimeRegistry::new(None);
    let saved: agent_runtime::profile::SavedEndpoint = serde_json::from_value(serde_json::json!({
        "id": "corp-model",
        "name": "Corp models",
        "base_url": "https://models.corp.example/v1",
    }))
    .unwrap();
    registry.add_saved_endpoint(&saved, None);
    let registered = providers::registered(&registry);

    let rows = [
        endpoint_row(
            "local-1234",
            "LM Studio",
            Some("http://127.0.0.1:1234"),
            Presence::Observed,
        ),
        endpoint_row(
            "corp-model",
            "Corp models",
            Some("https://models.corp.example"),
            Presence::Unproven {
                reason: "operation timed out".to_string(),
            },
        ),
    ];
    let status = providers::status(
        &registered,
        Some(("2026-11-16T09:41:07Z", &rows)),
        &[],
        no_env,
        |_| None,
    );
    let local = row(&status, ProviderId::Local);
    assert!(local.runtimes.contains(&"corp-model".to_string()));
    let corp = local
        .endpoints
        .iter()
        .find(|e| e.runtime_id == "corp-model")
        .expect("the saved endpoint is its own entry");
    assert_eq!(corp.name, "Corp models");
    assert_eq!(corp.address.as_deref(), Some("https://models.corp.example"));
    assert_eq!(
        status.discovered_at.as_deref(),
        Some("2026-11-16T09:41:07Z")
    );
    // Only endpoints are listed under Local, and no other row lists one.
    for other in status
        .rows
        .iter()
        .filter(|r| r.provider != ProviderId::Local)
    {
        assert!(other.endpoints.is_empty());
    }
}

#[test]
fn before_any_discovery_the_local_row_says_so_and_lists_no_endpoint() {
    let status = providers::status(&registered(), None, &[], no_env, |_| None);
    assert_eq!(status.discovered_at, None);
    assert!(row(&status, ProviderId::Local).endpoints.is_empty());
}

/// A model endpoint whose first `/v1/models` reply the test releases, answering every other
/// request (identification's) with a 404 at once. Returns its base URL, a signal that the
/// held request has arrived, and the release.
async fn held_endpoint(
    models: &'static str,
) -> (
    String,
    tokio::sync::oneshot::Receiver<()>,
    tokio::sync::oneshot::Sender<()>,
) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (arrived_tx, arrived) = tokio::sync::oneshot::channel();
    let (release, released) = tokio::sync::oneshot::channel::<()>();
    tokio::spawn(async move {
        let mut arrived_tx = Some(arrived_tx);
        let mut released = Some(released);
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut raw = Vec::new();
            let mut buf = [0u8; 4096];
            while !raw.windows(4).any(|w| w == b"\r\n\r\n") {
                match socket.read(&mut buf).await {
                    Ok(0) | Err(_) => break,
                    Ok(n) => raw.extend_from_slice(&buf[..n]),
                }
            }
            let reply = if raw.starts_with(b"GET /v1/models ") && released.is_some() {
                if let Some(tx) = arrived_tx.take() {
                    let _ = tx.send(());
                }
                let _ = released.take().unwrap().await;
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\
                     Connection: close\r\n\r\n{models}",
                    models.len()
                )
            } else {
                "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into()
            };
            let _ = socket.write_all(reply.as_bytes()).await;
        }
    });
    (format!("http://127.0.0.1:{port}/v1"), arrived, release)
}

#[tokio::test]
async fn a_discovery_that_started_first_and_finished_last_does_not_replace_the_cached_one() {
    use agent_runtime::runtime::AgentRuntime;
    use agent_runtime::LocalModelRuntime;
    use std::sync::Arc;

    let cache = Arc::new(providers::DiscoveryCache::default());
    let (first_url, first_arrived, release_first) =
        held_endpoint(r#"{"data":[{"id":"old"}]}"#).await;
    let (second_url, second_arrived, release_second) =
        held_endpoint(r#"{"data":[{"id":"new"}]}"#).await;

    let first = LocalModelRuntime::custom("local-first", "first", first_url);
    let older = tokio::spawn({
        let cache = cache.clone();
        async move { cache.discover(async { vec![first.discover().await] }).await }
    });
    first_arrived.await.unwrap();

    let second = LocalModelRuntime::custom("local-second", "second", second_url);
    let newer = tokio::spawn({
        let cache = cache.clone();
        async move {
            cache
                .discover(async { vec![second.discover().await] })
                .await
        }
    });
    second_arrived.await.unwrap();

    // The one started last finishes first, and is what the panel is drawn from.
    release_second.send(()).unwrap();
    newer.await.unwrap();
    release_first.send(()).unwrap();
    older.await.unwrap();

    let (_, rows) = cache.read().expect("a discovery is cached");
    assert_eq!(
        rows.iter()
            .map(|d| d.runtime_id.as_str())
            .collect::<Vec<_>>(),
        ["local-second"]
    );
}

// ------------------------------------------------------------------ one press (T011, T012)

use agent_runtime::models::{Provider, PROVIDERS};
use std::cell::Cell;
use std::time::{Duration, Instant};
use tervin_app::providers::{TestAction, TestOutcome};
use tervin_core::binaries::LoginVar;

fn provider(id: ProviderId) -> &'static Provider {
    PROVIDERS.iter().find(|p| p.id == id).unwrap()
}

fn sentinel_key() -> String {
    ["test", "key", "SENTINEL0011"].join("-")
}

/// A loopback server that records every request and answers each with `status` and `body`
/// after `delay`.
struct Recorder {
    port: u16,
    requests: Arc<StdMutex<Vec<String>>>,
}

impl Recorder {
    fn url(&self) -> String {
        format!("http://127.0.0.1:{}/v1/models", self.port)
    }
    fn received(&self) -> Vec<String> {
        self.requests.lock().unwrap().clone()
    }
}

async fn recorder(status: &'static str, body: String, delay: Duration) -> Recorder {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let requests = Arc::new(StdMutex::new(Vec::new()));
    let log = requests.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let (log, body) = (log.clone(), body.clone());
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                while !raw.windows(4).any(|w| w == b"\r\n\r\n") {
                    match socket.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                    }
                }
                log.lock()
                    .unwrap()
                    .push(String::from_utf8_lossy(&raw).into_owned());
                tokio::time::sleep(delay).await;
                let reply = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\
                     Connection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(reply.as_bytes()).await;
            });
        }
    });
    Recorder { port, requests }
}

fn never_located(_: &str, _: Instant) -> Option<Located> {
    panic!("a CLI was looked up for a request test")
}

fn never_asked(_: &str) -> Result<LoginVar, String> {
    panic!("the login shell was asked")
}

#[tokio::test]
async fn an_unset_variable_is_reported_by_name_and_the_request_is_not_sent() {
    let server = recorder("200 OK", r#"{"data":[]}"#.into(), Duration::ZERO).await;
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::Request,
        &server.url(),
        no_env,
        |_| Ok(LoginVar::Unset),
        never_located,
    )
    .await
    .unwrap();
    assert_eq!(result.outcome, TestOutcome::VariableUnset);
    assert!(server.received().is_empty());
}

#[tokio::test]
async fn a_variable_in_tervins_environment_is_used_and_the_login_shell_is_not_asked() {
    let server = recorder("200 OK", r#"{"data":[{"id":"m"}]}"#.into(), Duration::ZERO).await;
    let key = sentinel_key();
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::Request,
        &server.url(),
        |name: &str| (name == "ANTHROPIC_API_KEY").then(|| OsString::from(&key)),
        never_asked,
        never_located,
    )
    .await
    .unwrap();
    assert_eq!(result.outcome, TestOutcome::Answered);
    assert_eq!(result.models, 1);
    let wire = serde_json::to_value(&result).unwrap();
    assert_eq!(wire["from"], "tervin");
    assert!(server.received()[0].contains(&format!("x-api-key: {key}")));
}

/// The real login shell (`/bin/sh` with `HOME` at a temporary directory whose `.profile`
/// exports the key), and every file under the redirected config and data directories
/// scanned for the value afterwards.
// The guard covers `HOME` and `SHELL` for the whole press. Every other holder is a synchronous
// test on its own thread, and this one waits on none of them while holding it.
#[allow(clippy::await_holding_lock)]
#[tokio::test]
async fn a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere() {
    let _one = one_at_a_time();
    let home = tempfile::tempdir().unwrap();
    let key = sentinel_key();
    std::fs::write(
        home.path().join(".profile"),
        format!("export ANTHROPIC_API_KEY='{key}'\n"),
    )
    .unwrap();
    let (old_home, old_shell) = (std::env::var_os("HOME"), std::env::var_os("SHELL"));
    std::env::set_var("HOME", home.path());
    std::env::set_var("SHELL", "/bin/sh");
    std::fs::create_dir_all(tervin_core::paths::config_dir()).unwrap();

    let server = recorder("200 OK", r#"{"data":[{"id":"m"}]}"#.into(), Duration::ZERO).await;
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::Request,
        &server.url(),
        no_env,
        tervin_core::binaries::login_env_var,
        never_located,
    )
    .await
    .unwrap();
    let dirs = [
        tervin_core::paths::config_dir(),
        tervin_core::paths::data_dir(),
    ];
    for (var, old) in [("HOME", old_home), ("SHELL", old_shell)] {
        match old {
            Some(value) => std::env::set_var(var, value),
            None => std::env::remove_var(var),
        }
    }

    assert_eq!(result.outcome, TestOutcome::Answered);
    assert_eq!(
        serde_json::to_value(&result).unwrap()["from"],
        "login_shell"
    );
    assert_eq!(server.received().len(), 1, "one request");
    assert!(server.received()[0].contains(&format!("x-api-key: {key}")));
    for dir in dirs {
        for file in walk(&dir) {
            let bytes = std::fs::read(&file).unwrap_or_default();
            assert!(
                !String::from_utf8_lossy(&bytes).contains("SENTINEL0011"),
                "{} holds the key",
                file.display()
            );
        }
    }
}

fn walk(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.extend(walk(&path));
        } else {
            out.push(path);
        }
    }
    out
}

#[tokio::test]
async fn a_login_shell_that_did_not_answer_is_could_not_check_and_never_variable_unset() {
    let server = recorder("200 OK", r#"{"data":[]}"#.into(), Duration::ZERO).await;
    let result = providers::test_with(
        provider(ProviderId::OpenAi),
        TestAction::Request,
        &server.url(),
        no_env,
        |_| Err("`/bin/zsh` did not answer within 10s".to_string()),
        never_located,
    )
    .await
    .unwrap();
    assert_eq!(result.outcome, TestOutcome::CouldNotCheck);
    assert_eq!(
        result.reason.as_deref(),
        Some("`/bin/zsh` did not answer within 10s")
    );
    assert!(server.received().is_empty());
}

#[test]
fn a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent() {
    // The two arguments are closed enums: anything else fails deserialisation, before any
    // body runs. No test drives Tauri's IPC layer itself; the signature is what holds it.
    for id in ["mistral", "OpenAi", "open_ai", "", "local-1234"] {
        assert!(
            serde_json::from_value::<ProviderId>(id.into()).is_err(),
            "{id}"
        );
    }
    for action in ["shell", "cli", "request ", "CliStatus"] {
        assert!(
            serde_json::from_value::<TestAction>(action.into()).is_err(),
            "{action}"
        );
    }
    assert_eq!(
        serde_json::from_value::<TestAction>("cli_status".into()).unwrap(),
        TestAction::CliStatus
    );
}

#[tokio::test]
async fn the_test_result_wire_type_has_no_field_a_key_could_sit_in() {
    let key = sentinel_key();
    for (status, body) in [
        ("200 OK", format!(r#"{{"data":[{{"id":"{key}"}}]}}"#)),
        (
            "401 Unauthorized",
            format!(r#"{{"error":"bad key {key}"}}"#),
        ),
        ("200 OK", format!("not json {key}")),
    ] {
        let server = recorder(status, body, Duration::ZERO).await;
        let result = providers::test_with(
            provider(ProviderId::Anthropic),
            TestAction::Request,
            &server.url(),
            |_: &str| Some(OsString::from(&key)),
            never_asked,
            never_located,
        )
        .await
        .unwrap();
        let wire = serde_json::to_value(&result).unwrap();
        // serde_json's map is ordered by key, so this is the set of fields, sorted.
        let fields: Vec<&str> = wire
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(
            fields,
            [
                "checked_at",
                "from",
                "kind",
                "models",
                "more",
                "outcome",
                "reason"
            ]
        );
        assert!(!wire.to_string().contains("SENTINEL0011"), "{wire}");
    }
}

#[tokio::test]
async fn the_time_on_a_result_is_when_the_reply_arrived() {
    let server = recorder(
        "200 OK",
        r#"{"data":[]}"#.into(),
        Duration::from_millis(400),
    )
    .await;
    let sent = chrono::Utc::now();
    let result = providers::test_with(
        provider(ProviderId::OpenAi),
        TestAction::Request,
        &server.url(),
        |_: &str| Some(OsString::from("a-key")),
        never_asked,
        never_located,
    )
    .await
    .unwrap();
    let arrived = chrono::DateTime::parse_from_rfc3339(&result.checked_at)
        .expect("RFC 3339")
        .with_timezone(&chrono::Utc);
    assert!(
        arrived - sent >= chrono::Duration::milliseconds(400),
        "{} is not after the reply",
        result.checked_at
    );
}

#[tokio::test]
async fn an_unusable_value_in_tervins_environment_is_reported_and_the_login_shell_is_not_asked() {
    let server = recorder("200 OK", r#"{"data":[]}"#.into(), Duration::ZERO).await;
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::Request,
        &server.url(),
        |_: &str| Some(OsString::from("abc\nDEF")),
        never_asked,
        never_located,
    )
    .await
    .unwrap();
    assert_eq!(result.outcome, TestOutcome::VariableUnusable);
    assert_eq!(result.reason.as_deref(), Some("holds more than one line"));
    assert_eq!(serde_json::to_value(&result).unwrap()["from"], "tervin");
    assert!(server.received().is_empty());
}

#[tokio::test]
async fn an_empty_value_in_tervins_environment_is_a_removal_and_the_login_shell_is_asked() {
    let server = recorder("200 OK", r#"{"data":[]}"#.into(), Duration::ZERO).await;
    let asked = Cell::new(false);
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::Request,
        &server.url(),
        |_: &str| Some(OsString::new()),
        |_| {
            asked.set(true);
            Ok(LoginVar::Set("from-login".into()))
        },
        never_located,
    )
    .await
    .unwrap();
    assert!(asked.get());
    assert_eq!(result.outcome, TestOutcome::Answered);
    assert_eq!(
        serde_json::to_value(&result).unwrap()["from"],
        "login_shell"
    );
}

#[tokio::test]
async fn an_action_the_row_does_not_offer_is_refused_and_nothing_runs() {
    let server = recorder("200 OK", r#"{"data":[]}"#.into(), Duration::ZERO).await;
    for (id, action) in [
        (ProviderId::Meta, TestAction::Request),
        (ProviderId::Local, TestAction::CliStatus),
        (ProviderId::Local, TestAction::Request),
        (ProviderId::Google, TestAction::CliStatus),
    ] {
        let refused = providers::test_with(
            provider(id),
            action,
            &server.url(),
            |_: &str| Some(OsString::from("a-key")),
            never_asked,
            never_located,
        )
        .await;
        assert!(refused.is_err(), "{id:?} {action:?} was not refused");
    }
    assert!(server.received().is_empty());
}

// ------------------------------------------------------------------ the CLI form (T012)

/// A stand-in for a provider's CLI: a script on a temporary directory that prints and exits
/// as told, and touches `ran` when it starts. The CLI is external; the runner is under test.
struct StandIn {
    dir: tempfile::TempDir,
}

impl StandIn {
    fn new(script: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cli");
        std::fs::write(
            &path,
            format!(
                "#!/bin/sh\ntouch '{}'\n{script}\n",
                dir.path().join("ran").display()
            ),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        Self { dir }
    }
    fn path(&self) -> std::path::PathBuf {
        self.dir.path().join("cli")
    }
    fn ran(&self) -> bool {
        self.dir.path().join("ran").exists()
    }
    fn locate(&self) -> impl Fn(&str, Instant) -> Option<Located> + '_ {
        move |_, _| Some(Located::OnPath(self.path()))
    }
}

#[test]
fn a_cli_status_answer_is_attributed_to_the_command_and_is_signed_in_never_answered() {
    let cases = [
        (
            ProviderId::Anthropic,
            r#"echo '{"loggedIn":true,"authMethod":"x"}'"#,
            TestOutcome::SignedIn,
        ),
        (
            ProviderId::Anthropic,
            r#"echo '{"loggedIn":false}'; exit 1"#,
            TestOutcome::NotSignedIn,
        ),
        (
            ProviderId::OpenAi,
            "echo 'Logged in' >&2",
            TestOutcome::SignedIn,
        ),
        (
            ProviderId::Meta,
            r#"echo '{"schemaVersion":1,"allowance":{"tier":"x"},"reason":null}'"#,
            TestOutcome::SignedIn,
        ),
    ];
    for (id, script, expected) in cases {
        let cli = StandIn::new(script);
        let result = providers::cli_status(provider(id), cli.locate());
        assert_eq!(result.outcome, expected, "{id:?}: {script}");
        let wire = serde_json::to_value(&result).unwrap();
        assert_eq!(wire["kind"], "cli");
        assert_ne!(wire["outcome"], "answered");
        assert!(wire["from"].is_null());
    }
}

#[test]
fn a_cli_that_does_not_answer_in_time_could_not_be_checked() {
    let cli = StandIn::new("sleep 5");
    let started = Instant::now();
    let result = providers::cli_status(provider(ProviderId::Anthropic), cli.locate());
    assert_eq!(result.outcome, TestOutcome::CouldNotCheck);
    assert!(
        started.elapsed() < providers::CLI_DEADLINE + Duration::from_millis(500),
        "{:?}",
        started.elapsed()
    );
}

#[test]
fn a_cli_that_exits_in_a_way_tervin_does_not_recognise_could_not_be_checked() {
    for (id, script) in [
        (ProviderId::Anthropic, r#"echo '{"unexpected":true}'"#),
        (ProviderId::Anthropic, r#"echo '{"loggedIn":true}'; exit 2"#),
        (ProviderId::Anthropic, "echo 'signed in'"),
        // Codex says "Not logged in" on stderr with exit 1, and exit 1 is also any other
        // failure: an exit status alone is not a sign-in verdict.
        (ProviderId::OpenAi, "echo 'Not logged in' >&2; exit 1"),
        (ProviderId::OpenAi, "echo 'something on stdout'"),
        (ProviderId::Meta, "exit 1"),
        (ProviderId::Meta, r#"echo '{"allowance":null}'"#),
    ] {
        let cli = StandIn::new(script);
        let result = providers::cli_status(provider(id), cli.locate());
        assert_eq!(
            result.outcome,
            TestOutcome::CouldNotCheck,
            "{id:?}: {script}"
        );
    }
}

#[test]
fn the_cli_is_run_with_stdin_closed() {
    // Signed in only if standard input is `/dev/null`: a CLI that waited for input would
    // otherwise hold the press until its deadline. The harness's own stdin may also be
    // `/dev/null`, so this holds the setting rather than proving it could be anything else.
    let cli = StandIn::new(
        r#"if [ "$(stat -L -f %r /dev/stdin)" = "$(stat -L -f %r /dev/null)" ]; then echo '{"loggedIn":true}'; else echo '{"loggedIn":false}'; exit 1; fi"#,
    );
    let result = providers::cli_status(provider(ProviderId::Anthropic), cli.locate());
    assert_eq!(result.outcome, TestOutcome::SignedIn);
}

#[test]
fn the_cli_s_own_output_is_not_forwarded_to_the_window() {
    let cli = StandIn::new(
        r#"echo '{"loggedIn":true,"email":"person@example.invalid","apiKey":"SENTINEL0012"}'"#,
    );
    let result = providers::cli_status(provider(ProviderId::Anthropic), cli.locate());
    assert_eq!(result.outcome, TestOutcome::SignedIn);
    let wire = serde_json::to_string(&result).unwrap();
    assert!(
        !wire.contains("SENTINEL0012") && !wire.contains("example.invalid"),
        "{wire}"
    );
}

#[test]
fn a_cli_that_prints_without_end_could_not_be_checked_and_is_stopped() {
    let cli = StandIn::new("yes 'more output'");
    let started = Instant::now();
    let result = providers::cli_status(provider(ProviderId::Meta), cli.locate());
    assert_eq!(result.outcome, TestOutcome::CouldNotCheck);
    assert!(
        result
            .reason
            .as_deref()
            .is_some_and(|r| r.contains("64 KiB")),
        "{:?}",
        result.reason
    );
    assert!(started.elapsed() < Duration::from_millis(2000));
}

#[tokio::test]
async fn with_the_variable_unset_the_cli_status_action_runs_the_verb_and_sends_no_request() {
    let server = recorder("200 OK", r#"{"data":[]}"#.into(), Duration::ZERO).await;
    let cli = StandIn::new(r#"echo '{"loggedIn":true}'"#);
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::CliStatus,
        &server.url(),
        no_env,
        never_asked,
        cli.locate(),
    )
    .await
    .unwrap();
    assert_eq!(result.outcome, TestOutcome::SignedIn);
    assert!(cli.ran());
    assert!(server.received().is_empty());
}

#[test]
fn a_cli_whose_lookup_cannot_answer_in_time_could_not_be_checked_and_nothing_ran() {
    let cli = StandIn::new(r#"echo '{"loggedIn":true}'"#);
    for (answer, reason) in [
        (
            Some(Located::Unproven {
                reason: "could not check in time".into(),
            }),
            "could not check in time",
        ),
        (
            None,
            "Tervin has not read your login shell's PATH yet, so it did not look for claude.",
        ),
        (Some(Located::NotInstalled), "claude is on neither PATH."),
    ] {
        let result = providers::cli_status(provider(ProviderId::Anthropic), |_, _| answer.clone());
        assert_eq!(result.outcome, TestOutcome::CouldNotCheck);
        assert_eq!(result.reason.as_deref(), Some(reason));
    }
    assert!(!cli.ran());
}

#[test]
fn a_lookup_that_answers_after_the_deadline_starts_no_cli() {
    // `locate_cached_over` runs its resolver only over an answered cache. A failure is
    // primed, without starting a shell, so the late resolver below is the one that runs.
    {
        let _one = one_at_a_time();
        if !tervin_core::binaries::login_path_is_resolved() {
            let shell = std::env::var_os("SHELL");
            std::env::remove_var("SHELL");
            tervin_core::binaries::prime_login_search_path();
            if let Some(shell) = shell {
                std::env::set_var("SHELL", shell);
            }
        }
    }
    let cli = StandIn::new(r#"echo '{"loggedIn":true}'"#);
    let path = cli.path();
    let (answered, resolver_done) = std::sync::mpsc::channel();
    let result = providers::cli_status(provider(ProviderId::Anthropic), move |binary, deadline| {
        let (path, answered) = (path.clone(), answered.clone());
        tervin_core::binaries::locate_cached_over(binary, deadline, move |_, _, _| {
            std::thread::sleep(providers::CLI_DEADLINE + Duration::from_millis(300));
            let _ = answered.send(());
            Located::OnPath(path)
        })
    });
    assert_eq!(result.outcome, TestOutcome::CouldNotCheck);
    assert_eq!(result.reason.as_deref(), Some("could not check in time"));
    resolver_done
        .recv_timeout(providers::CLI_DEADLINE * 3)
        .expect("the late resolver answered");
    std::thread::sleep(Duration::from_millis(200));
    assert!(!cli.ran(), "a CLI started from a lookup that answered late");
}

// ------------------------------------------------------------ the secret, whole (T013)

/// The production text of a file: everything before its `#[cfg(test)]` module.
fn production(path: &str) -> String {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let text = std::fs::read_to_string(root.join(path)).unwrap();
    match text.find("#[cfg(test)]") {
        Some(at) => text[..at].to_string(),
        None => text,
    }
}

const PROVIDER_PATH: [&str; 2] = [
    "crates/agent-runtime/src/models.rs",
    "crates/tervin-app/src/providers.rs",
];

#[test]
fn nothing_in_the_provider_path_can_print_a_key() {
    for path in PROVIDER_PATH {
        let text = production(path);
        for printer in [
            "tracing::",
            "log::",
            "println!",
            "eprintln!",
            "print!",
            "dbg!",
        ] {
            assert!(!text.contains(printer), "{path} contains {printer}");
        }
    }
}

#[test]
fn nothing_in_the_provider_path_can_start_a_shell_to_find_a_binary() {
    for path in PROVIDER_PATH {
        let text = production(path);
        for starts_a_shell in [
            "spawn_name",
            "spawn_name_for",
            "which(",
            "locate(",
            "run_briefly(",
            "run_briefly_for_status",
        ] {
            assert!(
                !text.contains(starts_a_shell),
                "{path} contains {starts_a_shell}"
            );
        }
    }
}

/// A type that holds a key's value derives nothing a value could leave through: not `Debug`
/// (a log line, a test failure), not `Serialize` (the window), not `Clone` (a copy kept).
#[test]
fn no_provider_type_that_holds_a_value_derives_debug_or_serialize() {
    for (path, declaration) in [
        ("crates/tervin-core/src/binaries.rs", "pub enum LoginVar"),
        (
            "crates/agent-runtime/src/local/mod.rs",
            "pub struct LocalModelRuntime",
        ),
    ] {
        let text = production(path);
        let at = text
            .find(declaration)
            .unwrap_or_else(|| panic!("{declaration} is not in {path}"));
        // The attributes directly above the declaration, up to the item before it.
        let above: Vec<&str> = text[..at]
            .lines()
            .rev()
            .take_while(|line| {
                let line = line.trim();
                line.starts_with("#[") || line.starts_with("///") || line.is_empty()
            })
            .filter(|line| line.trim().starts_with("#["))
            .collect();
        for attribute in above {
            for derive in ["Debug", "Serialize", "Clone"] {
                assert!(
                    !(attribute.contains("derive") && attribute.contains(derive)),
                    "{declaration} in {path} derives {derive}: {attribute}"
                );
            }
        }
    }
}

/// A key typed into Add a model endpoint, then the panel's status and a press: no file under
/// the config or data directories holds it, nor the key a press read.
#[tokio::test]
#[allow(clippy::await_holding_lock)] // As above: the guard covers `HOME` for the whole run.
async fn a_key_typed_into_the_app_is_in_no_file_under_the_config_dir() {
    let _one = one_at_a_time();
    let home = crate::throwaway_home::ThrowawayHome::new();
    let (old_home, old_shell) = (std::env::var_os("HOME"), std::env::var_os("SHELL"));
    std::env::set_var("HOME", home.path());
    std::env::remove_var("SHELL");

    let typed = ["typed", "key", "SENTINEL0013"].join("-");
    let pressed = ["pressed", "key", "SENTINEL0013"].join("-");
    let endpoint = recorder("200 OK", r#"{"data":[{"id":"m"}]}"#.into(), Duration::ZERO).await;
    let state = tervin_app::state::AppState::new().expect("state under a temporary HOME");
    tervin_app::commands::add_local_model(
        &state,
        "Typed".to_string(),
        format!("http://127.0.0.1:{}", endpoint.port),
        Some(typed.clone()),
        None,
    )
    .await
    .expect("the endpoint is added");
    let status = providers::status_from_state(&state);
    let result = providers::test_with(
        provider(ProviderId::Anthropic),
        TestAction::Request,
        &endpoint.url(),
        |_: &str| Some(OsString::from(&pressed)),
        never_asked,
        never_located,
    )
    .await
    .unwrap();
    let dirs = [
        tervin_core::paths::config_dir(),
        tervin_core::paths::data_dir(),
    ];
    drop(state);
    for (var, old) in [("HOME", old_home), ("SHELL", old_shell)] {
        match old {
            Some(value) => std::env::set_var(var, value),
            None => std::env::remove_var(var),
        }
    }

    // The typed key did reach the endpoint, so the scan below is not of a key never used.
    assert!(endpoint
        .received()
        .iter()
        .any(|r| r.contains(&format!("Bearer {typed}"))));
    assert_eq!(result.outcome, TestOutcome::Answered);
    assert!(!serde_json::to_string(&status)
        .unwrap()
        .contains("SENTINEL0013"));
    let mut scanned = 0;
    for dir in dirs {
        for file in walk(&dir) {
            scanned += 1;
            let bytes = std::fs::read(&file).unwrap_or_default();
            assert!(
                !String::from_utf8_lossy(&bytes).contains("SENTINEL0013"),
                "{} holds a key",
                file.display()
            );
        }
    }
    assert!(
        scanned > 0,
        "nothing was written at all, so the scan saw nothing"
    );
}

// ------------------------------------------------------------------ live (T015)

/// The installed CLIs, through the same `cli_status` a press runs. Skipped by default: it
/// needs `TERVIN_LIVE_PROVIDERS=1`, and a CLI that is not installed is skipped by name. It
/// asserts only that each answered with a verdict research.md R4.1 recorded, because which
/// verdict depends on the machine's sign-in.
#[test]
fn the_installed_clis_answer_their_status_verb_without_a_model_turn() {
    if std::env::var("TERVIN_LIVE_PROVIDERS").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_PROVIDERS=1 to run the installed CLIs' status verbs");
        return;
    }
    for id in [ProviderId::Anthropic, ProviderId::OpenAi, ProviderId::Meta] {
        let provider = provider(id);
        let cli = provider.cli.unwrap();
        let located = tervin_core::binaries::locate(cli);
        if located.path().is_none() {
            eprintln!("skipped {cli}: {located:?}");
            continue;
        }
        let started = Instant::now();
        let result = providers::cli_status(provider, |_, _| Some(located.clone()));
        eprintln!(
            "{cli}: {:?} {:?} in {:?}",
            result.outcome,
            result.reason,
            started.elapsed()
        );
        assert!(
            matches!(
                result.outcome,
                TestOutcome::SignedIn | TestOutcome::NotSignedIn | TestOutcome::CouldNotCheck
            ),
            "{cli}: {:?}",
            result.outcome
        );
    }
}
