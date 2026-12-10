//! Tervin Rules edited from the window (spec 006), driven through the bodies of the
//! commands the Settings page calls.
//!
//! A real `AppState` with the real SQLite database under a redirected `HOME`, the real
//! rules engine, and the real gate a workflow step and an agent's hook go through.
//!
//! A rule added here lasts as long as the process: keeping rules across a restart, and the
//! dry run ("try a command"), were deferred at review round 3 (spec 006, plan.md "After
//! round 3"). `a_rule_added_here_is_not_kept_across_a_restart` holds the sentence Settings
//! says about that, so it cannot quietly become false in either direction.
//!
//! What is not here, said plainly: nothing in this file draws Settings or presses a
//! button in it. The window's half is `settings.rules.dom.test.tsx`, against a mocked
//! host; what is asserted here is everything from the command's body inwards. The ctl
//! half of SC-001 (a real pane, a real `send-text --submit`) is in
//! `external_control.rs`, beside the fixture that serves the socket.

use std::sync::{Arc, Mutex, MutexGuard};

use block_engine::AuditRecord;
use rules_engine::{Decision, Effect, Pattern, PolicyRule, RuleSource};
use tervin_app::commands::{
    add_user_rule, evaluate_action, remove_user_rule, Asker, CommandError, RuleDraft,
};
use tervin_app::state::AppState;

/// One test at a time: `HOME` is process-wide, and it is what points
/// `tervin_core::paths` at a temporary data directory instead of the developer's own.
/// Same shape and reason as `approval_decision_path.rs`.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// A workspace with a real database, under a home of its own.
struct Workspace {
    home: tempfile::TempDir,
    state: Arc<AppState>,
    /// Where commands are classified as running: the temporary home, so a verdict never
    /// depends on where `cargo test` was started.
    cwd: String,
}

impl Workspace {
    fn open() -> Self {
        let home = tempfile::tempdir().expect("could not make a temporary home");
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        let cwd = home.path().display().to_string();
        Self { home, state, cwd }
    }

    /// A second `AppState` on the same `HOME`: what the next launch reads.
    fn relaunch(&self) -> Arc<AppState> {
        std::env::set_var("HOME", self.home.path());
        AppState::new().expect("could not build the relaunched state")
    }

    /// The line put to the gate as a `.tervin/` step, which writes the two rows a
    /// decision leaves.
    fn as_a_step(&self, command: &str) -> Decision {
        evaluate_action(
            &self.state.rules,
            &self.state.store,
            &self.state.origins,
            &shell_integration::ShellAliases::default(),
            command,
            &self.cwd,
            Asker::Step,
            self.state.ground_for(None, &self.cwd),
        )
        .decision
    }

    /// Every audit row, oldest first.
    fn audit(&self) -> Vec<AuditRecord> {
        let mut rows = self
            .state
            .store
            .recent_audit(1000)
            .expect("could not read the audit");
        rows.reverse();
        rows
    }

    /// The path of the database the state opened, for a second connection to it.
    fn database(&self) -> std::path::PathBuf {
        tervin_core::paths::workspace_db()
    }
}

fn draft(name: &str, pattern: Pattern, effect: Effect, reason: Option<&str>) -> RuleDraft {
    RuleDraft {
        name: name.to_string(),
        pattern,
        effect,
        reason: reason.map(str::to_string),
    }
}

fn no_rm_rf() -> RuleDraft {
    draft(
        "No recursive deletes",
        Pattern::Prefix {
            prefix: "rm -rf".to_string(),
        },
        Effect::Deny,
        Some("Recursive deletes are run by hand here."),
    )
}

fn phases(rows: &[AuditRecord]) -> Vec<String> {
    rows.iter()
        .map(|r| match &r.decision {
            Some(d) => format!("{}/{d}", r.phase),
            None => r.phase.clone(),
        })
        .collect()
}

fn user_rules(rules: &[PolicyRule]) -> Vec<&PolicyRule> {
    rules
        .iter()
        .filter(|r| r.source == RuleSource::User)
        .collect()
}

#[test]
fn a_deny_rule_added_from_the_window_refuses_the_command_with_its_reason() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    let rule = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");
    assert_eq!(rule.source, RuleSource::User);

    match ws.as_a_step("rm -rf ui-dist") {
        Decision::Deny {
            reason,
            matched_rule,
        } => {
            assert_eq!(reason, "Recursive deletes are run by hand here.");
            assert_eq!(matched_rule.as_deref(), Some("No recursive deletes"));
        }
        other => panic!("the rule did not refuse the line: {other:?}"),
    }
}

#[test]
fn the_rule_is_audited_before_it_decides_anything() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    let rule = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");
    ws.as_a_step("rm -rf ui-dist");

    let rows = ws.audit();
    assert_eq!(
        phases(&rows),
        ["rule_added/deny", "requested", "decided/denied"],
        "{rows:#?}"
    );
    let added = &rows[0];
    assert_eq!(added.actor, "user");
    assert_eq!(added.action, "rm -rf");
    assert_eq!(added.authority.as_deref(), Some("tervin"));
    let recorded: PolicyRule =
        serde_json::from_str(added.detail.as_deref().expect("no rule in the row"))
            .expect("the row's detail is not the rule");
    assert_eq!(recorded, rule);
}

#[test]
fn a_rule_added_here_is_not_kept_across_a_restart() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");

    let relaunched = ws.relaunch();
    let rules = relaunched.rules.rules();
    assert!(
        user_rules(&rules).is_empty(),
        "a rule outlived its process: {rules:#?}"
    );
    let defaults: Vec<_> = rules_engine::default_rules()
        .into_iter()
        .map(|r| r.name)
        .collect();
    let in_force: Vec<_> = rules.into_iter().map(|r| r.name).collect();
    assert_eq!(in_force, defaults, "each default exactly once");
}

#[test]
fn removing_a_rule_audits_it_with_its_json_and_takes_it_out_of_force() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let rule = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");

    assert_eq!(
        remove_user_rule(&ws.state, &rule.id).map_err(|e| e.message),
        Ok(true)
    );

    let rows = ws.audit();
    let removed = rows.last().expect("no row for the removal");
    assert_eq!(removed.phase, "rule_removed");
    let recorded: PolicyRule = serde_json::from_str(removed.detail.as_deref().unwrap()).unwrap();
    assert_eq!(recorded, rule);

    // The classifier alone, which holds this line for a person rather than refusing it.
    assert!(
        !matches!(ws.as_a_step("rm -rf ui-dist"), Decision::Deny { .. }),
        "a removed rule still refused the line"
    );
}

#[test]
fn removing_a_rule_the_engine_does_not_hold_writes_nothing() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    assert_eq!(
        remove_user_rule(&ws.state, "no-such-rule").map_err(|e| e.message),
        Ok(false)
    );
    assert!(ws.audit().is_empty());
}

fn refused(result: Result<PolicyRule, CommandError>) -> CommandError {
    match result {
        Ok(rule) => panic!("the window's draft was accepted: {rule:?}"),
        Err(e) => e,
    }
}

/// Nothing in force and nothing audited.
fn nothing_changed(ws: &Workspace) {
    assert!(user_rules(&ws.state.rules.rules()).is_empty());
    assert!(ws.audit().is_empty(), "{:#?}", ws.audit());
}

#[test]
fn an_empty_name_is_refused_and_nothing_changes() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let mut blank = no_rm_rf();
    blank.name = "   ".to_string();
    let e = refused(add_user_rule(&ws.state, blank));
    assert_eq!(e.code, "rule_name");
    assert!(e.message.contains("name"), "{}", e.message);
    nothing_changed(&ws);
}

#[test]
fn an_empty_pattern_is_refused() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let e = refused(add_user_rule(
        &ws.state,
        draft(
            "Everything",
            Pattern::Prefix {
                prefix: " ".to_string(),
            },
            Effect::Deny,
            None,
        ),
    ));
    assert_eq!(e.code, "rule_pattern");
    nothing_changed(&ws);
}

#[test]
fn a_regex_that_does_not_compile_is_refused_with_the_regex_crates_message() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let source = "git (push";
    // The `regex` crate's own words for this source.
    let expected = "unclosed group";
    let e = refused(add_user_rule(
        &ws.state,
        draft(
            "Unclosed",
            Pattern::Regex {
                pattern: source.to_string(),
            },
            Effect::Deny,
            None,
        ),
    ));
    assert_eq!(e.code, "rule_regex");
    assert!(e.message.contains(expected), "{}", e.message);
    nothing_changed(&ws);
}

#[test]
fn an_allow_or_ask_rule_is_refused_because_the_window_only_denies() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let e = refused(add_user_rule(
        &ws.state,
        draft(
            "Let ls through",
            Pattern::Program {
                program: "ls".to_string(),
            },
            Effect::Allow,
            None,
        ),
    ));
    assert_eq!(e.code, "deny_only");
    nothing_changed(&ws);

    // Nor an ask rule: a Workspace approval of a line only it held would outlive it as a
    // grant (review round 1).
    let e = refused(add_user_rule(
        &ws.state,
        draft(
            "Ask about ls",
            Pattern::Program {
                program: "ls".to_string(),
            },
            Effect::RequireApproval,
            None,
        ),
    ));
    assert_eq!(e.code, "deny_only");
    nothing_changed(&ws);
}

#[test]
fn a_draft_carrying_an_id_or_a_source_does_not_parse() {
    for extra in [r#""id": "x""#, r#""source": "built_in""#] {
        let wire = format!(
            r#"{{"name": "n", "pattern": {{"match": "program", "program": "rm"}}, "effect": "deny", {extra}}}"#
        );
        assert!(
            serde_json::from_str::<RuleDraft>(&wire).is_err(),
            "a draft with {extra} was read"
        );
    }
}

#[test]
fn a_built_in_rule_cannot_be_removed() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let built_in = ws
        .state
        .rules
        .rules()
        .into_iter()
        .find(|r| r.source == RuleSource::BuiltIn)
        .expect("no built-in rule in force");
    let e = remove_user_rule(&ws.state, &built_in.id).expect_err("a built-in rule was removed");
    assert_eq!(e.code, "built_in_rule");
    assert!(ws.state.rules.rules().contains(&built_in));
    assert!(ws.audit().is_empty());
}

/// A second connection to the workspace database that makes one table refuse writes.
fn refuse_writes_to(ws: &Workspace, table: &str) {
    let conn = rusqlite::Connection::open(ws.database()).unwrap();
    conn.execute_batch(&format!(
        "CREATE TRIGGER refuse_{table} BEFORE INSERT ON {table} \
         BEGIN SELECT RAISE(ABORT, 'refused for the test'); END;"
    ))
    .unwrap();
}

#[test]
fn a_failed_audit_write_refuses_the_change_and_the_engine_is_unchanged() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    refuse_writes_to(&ws, "audit");
    let before = ws.state.rules.rules();

    let e = refused(add_user_rule(&ws.state, no_rm_rf()));
    assert!(e.message.contains("refused for the test"), "{}", e.message);
    assert_eq!(ws.state.rules.rules(), before);
}

// ---------------------------------------------------------------- the agent's gate

#[test]
fn a_claude_code_request_matching_a_user_deny_rule_is_denied_with_its_reason_and_ledgered_enforced_deny(
) {
    use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};

    let _lock = one_at_a_time();
    let ws = Workspace::open();
    add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");

    let arbiter = ws.state.arbiter().expect("the state wired no arbiter");
    let thread = tervin_core::ThreadId::new();
    let input = serde_json::json!({ "command": "rm -rf ui-dist" });
    let decision = tokio::runtime::Runtime::new()
        .unwrap()
        .block_on(arbiter.decide(ArbiterRequest {
            thread_id: &thread,
            runtime_id: "claude-code",
            tool_name: "Bash",
            input: &input,
            cwd: &ws.cwd,
            wait: Some(std::time::Duration::from_secs(1)),
            answering: tervin_core::Answering::Policy,
        }));

    match decision {
        ArbiterDecision::Deny { reason } => {
            assert_eq!(reason, "Recursive deletes are run by hand here.")
        }
        other => panic!("the agent's request was not refused: {other:?}"),
    }
    let runs = ws.state.store.recent_runs(5).unwrap();
    let refusal = runs
        .iter()
        .find(|r| r.run.intent.contains("rm -rf ui-dist"))
        .expect("no ledger row for the refusal");
    assert_eq!(refusal.run.gate, block_engine::run::Gate::EnforcedDeny);
}
