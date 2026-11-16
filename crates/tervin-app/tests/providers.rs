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

use std::ffi::OsString;
use std::sync::{Mutex, MutexGuard};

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
