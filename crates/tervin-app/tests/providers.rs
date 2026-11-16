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

/// A key in the environment reaches no field of the status, which holds names and presence.
#[test]
fn the_status_wire_type_has_no_field_a_key_could_sit_in() {
    let _one = one_at_a_time();
    let sentinel = ["sk", "ant", "SENTINEL0009"].join("-");
    std::env::set_var("ANTHROPIC_API_KEY", &sentinel);
    let status = providers::status(
        &registered(),
        None,
        &[profile("work", &["ANTHROPIC_API_KEY"])],
        |name: &str| std::env::var_os(name),
        on_path,
    );
    std::env::remove_var("ANTHROPIC_API_KEY");
    let wire = serde_json::to_string(&status).unwrap();
    assert!(!wire.contains("SENTINEL0009"), "{wire}");
    assert!(
        row(&status, ProviderId::Anthropic)
            .variable
            .as_ref()
            .unwrap()
            .set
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
