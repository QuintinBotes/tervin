//! Tervin Rules edited from the window (spec 006), driven through the bodies of the
//! commands the Settings page calls.
//!
//! A real `AppState` with the real SQLite database under a redirected `HOME`, the real
//! rules engine, and the real gate a workflow step and an agent's hook go through.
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
    add_user_rule, evaluate_action, remove_user_rule, switch_built_in_rules, Asker, CommandError,
    RuleDraft,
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
fn a_restart_lists_each_rule_added_and_each_default_once_and_the_rule_still_denies() {
    let _lock = one_at_a_time();
    let mut ws = Workspace::open();
    let rule = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");

    ws.state = ws.relaunch();
    let rules = ws.state.rules.rules();
    assert_eq!(user_rules(&rules), [&rule]);
    let defaults: Vec<_> = rules_engine::default_rules()
        .into_iter()
        .map(|r| r.id)
        .collect();
    let built_in: Vec<_> = rules
        .iter()
        .filter(|r| r.source == RuleSource::BuiltIn)
        .map(|r| r.id.clone())
        .collect();
    assert_eq!(built_in, defaults, "each default exactly once");
    assert!(matches!(
        ws.as_a_step("rm -rf ui-dist"),
        Decision::Deny { .. }
    ));

    // And one removed is not there at the launch after.
    assert!(remove_user_rule(&ws.state, &rule.id).is_ok_and(|removed| removed));
    assert!(user_rules(&ws.relaunch().rules.rules()).is_empty());
}

#[test]
fn a_rule_switched_off_stays_off_across_a_restart_until_it_is_switched_on() {
    let _lock = one_at_a_time();
    let mut ws = Workspace::open();
    let sudo = vec!["built_in.sudo".to_string()];
    assert!(matches!(
        ws.as_a_step("sudo ls"),
        Decision::RequireApproval { .. }
    ));

    switch_built_in_rules(&ws.state, &sudo, false).expect("the switch was refused");
    assert!(matches!(ws.as_a_step("sudo ls"), Decision::Allow { .. }));
    ws.state = ws.relaunch();
    assert!(matches!(ws.as_a_step("sudo ls"), Decision::Allow { .. }));
    // Only its own: everything else that asks still does.
    assert!(matches!(
        ws.as_a_step("sudo rm -rf x"),
        Decision::RequireApproval { .. }
    ));

    switch_built_in_rules(&ws.state, &sudo, true).expect("the switch was refused");
    ws.state = ws.relaunch();
    assert!(matches!(
        ws.as_a_step("sudo ls"),
        Decision::RequireApproval { .. }
    ));

    let switched: Vec<_> = ws
        .audit()
        .into_iter()
        .filter(|r| r.phase.starts_with("rule_"))
        .collect();
    assert_eq!(
        phases(&switched),
        ["rule_switched_off/ask", "rule_switched_on/ask"]
    );
    assert!(switched.iter().all(|r| r.actor == "user"));
}

#[test]
fn switching_a_category_on_holds_over_what_another_open_tervin_stored() {
    let _lock = one_at_a_time();
    let mut ws = Workspace::open();
    let other = ws.relaunch();
    let push = "built_in.force_push".to_string();
    let reset = "built_in.hard_reset".to_string();
    switch_built_in_rules(&ws.state, std::slice::from_ref(&push), false).unwrap();
    switch_built_in_rules(&other, std::slice::from_ref(&reset), false).unwrap();
    switch_built_in_rules(&other, &[push, reset], true).unwrap();

    ws.state = ws.relaunch();
    for line in ["git push origin main", "git reset --hard"] {
        assert!(
            matches!(ws.as_a_step(line), Decision::RequireApproval { .. }),
            "{line}"
        );
    }
}

#[test]
fn a_program_is_denied_by_its_name_however_its_rule_was_typed() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let program = |text: &str| {
        draft(
            "No echo",
            Pattern::Program {
                program: text.to_string(),
            },
            Effect::Deny,
            None,
        )
    };
    for text in ["echo hi", "/bin/"] {
        let e = add_user_rule(&ws.state, program(text)).expect_err("it was added");
        assert_eq!(e.code, "rule_pattern", "{text}");
    }
    add_user_rule(&ws.state, program("/bin/echo ")).expect("the rule was refused");
    for line in ["/bin/echo ok", "echo ok"] {
        assert!(
            matches!(ws.as_a_step(line), Decision::Deny { .. }),
            "{line}"
        );
    }
}

#[test]
fn only_a_built_in_rule_that_asks_is_switched_and_one_refusal_switches_none() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let mine = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");
    let mut blocks = rules_engine::default_rules().remove(0);
    blocks.id = "built_in.always_blocks".to_string();
    blocks.effect = Effect::Deny;
    ws.state.rules.add_rule(blocks.clone());
    let before = ws.state.rules.rules();
    let audited = ws.audit().len();

    for id in [&mine.id, &blocks.id, &"no-such-rule".to_string()] {
        let ids = ["built_in.sudo".to_string(), id.clone()];
        let e = switch_built_in_rules(&ws.state, &ids, false).expect_err("it was switched");
        assert_eq!(e.code, "not_switchable", "{id}");
    }
    assert_eq!(ws.state.rules.rules(), before);
    assert_eq!(ws.audit().len(), audited);
}

/// Review round 3, findings 1 to 3: what is stored is put in force only as Settings writes it,
/// a row that cannot be read stops no other, and removing a rule removes its own row.
#[test]
fn a_stored_row_settings_could_not_have_written_is_said_and_hides_no_other() {
    let _lock = one_at_a_time();
    let mut ws = Workspace::open();
    let rule = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");
    let json = serde_json::to_string(&rule).unwrap();
    let allow = json.replace("\"deny\"", "\"allow\"");
    let built_in = json.replace("\"source\":\"user\"", "\"source\":\"built_in\"");
    let off = json.replace("\"enabled\":true", "\"enabled\":false");
    let conn = rusqlite::Connection::open(ws.database()).unwrap();
    for (key, value) in [
        ("rules.user:!", json.as_str()),
        ("rules.user:a", &allow.replace(&rule.id, "a")),
        ("rules.user:b", &built_in.replace(&rule.id, "b")),
        ("rules.user:c", &off.replace(&rule.id, "c")),
        ("rules.user:d", "{}"),
        ("rules.switch:built_in.sudo", "no"),
        ("rules.switch:built_in.gone", "off"),
    ] {
        conn.execute("INSERT INTO kv (key, value) VALUES (?1, ?2)", [key, value])
            .unwrap();
    }
    conn.execute_batch(
        "INSERT INTO kv (key, value) VALUES (CAST(x'72756C65732E757365723AFF' AS TEXT), '{}');
         INSERT INTO kv (key, value) VALUES ('rules.user:e', x'FF');",
    )
    .unwrap();
    // A key of the right bytes that removing the rule would not find.
    conn.execute(
        "INSERT INTO kv (key, value) VALUES (CAST('rules.user:f' AS BLOB), ?1)",
        [json.replace(&rule.id, "f")],
    )
    .unwrap();

    ws.state = ws.relaunch();
    assert_eq!(user_rules(&ws.state.rules.rules()), [&rule]);
    assert!(matches!(
        ws.as_a_step("sudo ls"),
        Decision::RequireApproval { .. }
    ));
    let said = ws.state.startup_notices.read().clone();
    let unread = said
        .iter()
        .filter(|n| n.starts_with("A saved rule"))
        .count();
    assert_eq!(unread, 10, "{said:#?}");

    assert!(remove_user_rule(&ws.state, &rule.id).is_ok_and(|removed| removed));
    assert!(user_rules(&ws.relaunch().rules.rules()).is_empty());
}

/// Nothing but the window's own commands can reach what takes a rule away or switches one off:
/// no verb of the control socket, no MCP tool, no trigger and no Role names either function.
#[test]
fn only_the_windows_commands_can_loosen_the_rules() {
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = vec![src];
    let mut named = Vec::new();
    while let Some(path) = files.pop() {
        if path.is_dir() {
            files.extend(std::fs::read_dir(&path).unwrap().map(|e| e.unwrap().path()));
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&path) else {
            continue;
        };
        for line in text.lines().map(str::trim) {
            if [
                "remove_user_rule(",
                "switch_built_in_rules(",
                "edit_rules(",
                "meet_rules(",
            ]
            .iter()
            .any(|f| line.contains(f))
                && !line.starts_with("//")
            {
                named.push(path.file_name().unwrap().to_string_lossy().into_owned());
            }
        }
    }
    named.sort();
    named.dedup();
    // `project_rules.rs` swaps one project's own rules: its allows only for bytes the person
    // approved through `rules_project_answer`, below.
    assert_eq!(named, ["commands.rs", "project_rules.rs"]);
    // And the commands check which window called.
    let commands = include_str!("../src/commands.rs");
    for command in ["rules_remove", "rules_switch", "rules_project_answer"] {
        let body = commands
            .split(&format!("pub async fn {command}("))
            .nth(1)
            .and_then(|rest| rest.split("\n}\n").next())
            .expect("no such command");
        assert!(body.contains("from_the_main_window(&window)?"), "{command}");
    }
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
    let mine = add_user_rule(&ws.state, no_rm_rf()).expect("the rule was refused");
    refuse_writes_to(&ws, "audit");
    let before = ws.state.rules.rules();
    assert!(remove_user_rule(&ws.state, &mine.id).is_err());
    assert!(switch_built_in_rules(&ws.state, &["built_in.sudo".to_string()], false).is_err());

    let e = refused(add_user_rule(&ws.state, no_rm_rf()));
    assert!(e.message.contains("refused for the test"), "{}", e.message);
    assert_eq!(ws.state.rules.rules(), before);
    // Nor is any of it there at the next launch: the row and its record are one write.
    assert_eq!(ws.relaunch().rules.rules(), before);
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
            files: &[],
            cwd: &ws.cwd,
            wait: Some(std::time::Duration::from_secs(1)),
            answering: tervin_core::Answering::Policy,
            call_id: None,
        }));

    match decision {
        ArbiterDecision::Deny { reason, .. } => {
            assert_eq!(reason, "Recursive deletes are run by hand here.")
        }
        other => panic!("the agent's request was not refused: {other:?}"),
    }
    // A denial reaches the agent before its row is written, by the owner's rule of 2026-12-10
    // (`recorder.rs`), so the row is read once the recorder has caught up (#575).
    assert!(ws.state.recorder.settle(std::time::Duration::from_secs(10)));
    let runs = ws.state.store.recent_runs(5).unwrap();
    let refusal = runs
        .iter()
        .find(|r| r.run.intent.contains("rm -rf ui-dist"))
        .expect("no ledger row for the refusal");
    assert_eq!(refusal.run.gate, block_engine::run::Gate::EnforcedDeny);
}

// ------------------------------------------------- trying a line, and a project's own file

/// What the gate answers for `command` standing at `cwd`, as a person asks, which writes nothing.
fn decided_at(ws: &Workspace, command: &str, cwd: &str) -> Decision {
    evaluate_action(
        &ws.state.rules,
        &ws.state.store,
        &ws.state.origins,
        &shell_integration::ShellAliases::default(),
        command,
        cwd,
        Asker::Person,
        ws.state.ground_for(None, cwd),
    )
    .decision
}

#[test]
fn trying_a_line_leaves_no_request_no_row_and_names_the_rule() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    add_user_rule(&ws.state, no_rm_rf()).unwrap();
    let rows = ws.audit().len();
    let ctx = rules_engine::ActionContext::user(ws.cwd.clone());
    let aliases = shell_integration::ShellAliases::default();

    let denied =
        tervin_app::commands::preview_line(&ws.state.rules, &aliases, "rm -rf ui-dist", &ctx);
    assert_eq!(denied.decision, "deny");
    assert_eq!(denied.reason, "Recursive deletes are run by hand here.");
    assert_eq!(denied.rule.as_deref(), Some("No recursive deletes"));

    let asked = tervin_app::commands::preview_line(&ws.state.rules, &aliases, "sudo ls", &ctx);
    assert_eq!(asked.decision, "ask");
    assert_eq!(asked.rule.as_deref(), Some("Privilege escalation"));

    assert!(
        ws.state.rules.pending_requests().is_empty(),
        "a preview held a request"
    );
    assert_eq!(ws.audit().len(), rows, "a preview wrote to the audit");
}

const PROJECT_FILE: &str = "rules:
  - name: No force push here
    match: regex
    pattern: 'git push.*--force'
    effect: deny
    reason: This repository is never force-pushed.
  - name: Clean builds
    match: exact
    command: make build
    effect: allow
";

/// The project's allow decided it. The line is one the classifier would let through as well, so
/// what is read is the rule named: a line it asks about is never an allow rule's (006 T027).
fn clean_builds_decided(decision: &Decision) -> bool {
    matches!(decision, Decision::Allow { matched_rule: Some(name), .. } if name == "Clean builds")
}

#[test]
fn a_project_file_adds_its_denies_at_once_and_its_allows_only_for_the_bytes_approved() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = ws.home.path().join("repo");
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    let project = std::fs::canonicalize(&project).unwrap();
    std::fs::write(project.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    let inside = project.display().to_string();
    let deny_reason = |d: &Decision| match d {
        Decision::Deny { reason, .. } => Some(reason.clone()),
        _ => None,
    };

    let ProjectPolicy::Read {
        digest, approved, ..
    } = reload(&ws.state, &project)
    else {
        panic!("the file was not read");
    };
    assert!(!approved);
    // The deny is in force inside the project, unapproved, and nowhere else.
    assert_eq!(
        deny_reason(&decided_at(&ws, "git push --force origin main", &inside)).as_deref(),
        Some("This repository is never force-pushed.")
    );
    assert_eq!(
        deny_reason(&decided_at(&ws, "git push --force origin main", &ws.cwd)),
        None
    );
    // The allow is not.
    assert!(!clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));
    // A project rule is the file's to change.
    assert_eq!(
        remove_user_rule(&ws.state, &format!("project:policy.yaml#1@{inside}"))
            .unwrap_err()
            .code,
        "project_rule"
    );

    // Approving other bytes than the ones on disk approves nothing.
    assert_eq!(
        answer(&ws.state, &project, Some("not-the-digest"))
            .unwrap_err()
            .code,
        "consent_stale"
    );
    let ProjectPolicy::Read { approved, .. } = answer(&ws.state, &project, Some(&digest)).unwrap()
    else {
        panic!("the file was not read");
    };
    assert!(approved);
    assert!(clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));
    // Still only inside the project.
    assert!(!clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &ws.cwd
    )));

    // An edit puts the allow out of force at once, before any read of the file (#101 review).
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        PROJECT_FILE.replace("make build", "make build # widened"),
    )
    .unwrap();
    assert!(!clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));
    std::fs::write(project.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    assert!(clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));
    // Another repository checked out inside this one does not meet this one's allow.
    let nested = project.join("vendor/other");
    std::fs::create_dir_all(nested.join(".git")).unwrap();
    assert!(!clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &nested.display().to_string()
    )));
    // Nor does a pane on another machine that names the same path.
    let mut remote = rules_engine::ActionContext::user(inside.clone());
    remote.host = "build-server".to_string();
    assert_eq!(
        tervin_app::commands::preview_line(
            &ws.state.rules,
            &shell_integration::ShellAliases::default(),
            "make build",
            &remote
        )
        .rule,
        None
    );

    // A change to the file drops the approval at the next read, and the allow with it.
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        format!("{PROJECT_FILE}# edited\n"),
    )
    .unwrap();
    let ProjectPolicy::Read { approved, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    assert!(!approved);
    assert!(!clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));
    let key = format!(
        "{}{}",
        tervin_app::project_rules::APPROVAL_PREFIX,
        tervin_app::state::consent_key(&project)
    );
    assert_eq!(ws.state.store.kv_get(&key).unwrap(), None);
    let phases = phases(&ws.audit());
    for phase in [
        "project_rules_loaded",
        "project_policy_approved",
        "project_policy_approval_dropped",
    ] {
        assert!(
            phases.iter().any(|p| p.starts_with(phase)),
            "{phase} in {phases:?}"
        );
    }

    // A file that does not parse puts nothing of its in force.
    std::fs::write(project.join(".tervin/policy.yaml"), "rules: [").unwrap();
    assert!(matches!(
        reload(&ws.state, &project),
        ProjectPolicy::Unusable { .. }
    ));
    assert!(!ws
        .state
        .rules
        .rules()
        .iter()
        .any(|r| r.source == RuleSource::Project));
}

/// Round 7 of spec 040 Part C, finding 2: another Tervin approves a revision that adds a deny
/// and keeps the allow where it was. This one has not read the revision, and its allow, approved
/// as part of a set without that deny, decides nothing until it has.
#[test]
fn an_allow_from_a_set_another_tervin_revised_decides_nothing_here() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = ws.home.path().join("repo");
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    let project = std::fs::canonicalize(&project).unwrap();
    let file = project.join(".tervin/policy.yaml");
    std::fs::write(&file, PROJECT_FILE).unwrap();
    let inside = project.display().to_string();
    let ProjectPolicy::Read { digest, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    answer(&ws.state, &project, Some(&digest)).unwrap();
    assert!(clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));

    let other = ws.relaunch();
    std::fs::write(
        &file,
        format!(
            "{PROJECT_FILE}  - name: Not now\n    match: exact\n    command: make build\n    effect: deny\n"
        ),
    )
    .unwrap();
    let ProjectPolicy::Read { digest, .. } = reload(&other, &project) else {
        panic!("the revision was not read");
    };
    answer(&other, &project, Some(&digest)).unwrap();

    assert!(
        !clean_builds_decided(&decided_at(&ws, "make build", &inside)),
        "the first Tervin's allow passed the revision's vouch"
    );
    // Read here, the revision's deny decides it.
    reload(&ws.state, &project);
    assert!(matches!(
        decided_at(&ws, "make build", &inside),
        Decision::Deny { .. }
    ));
}

/// Nor after this Tervin met the revision's added deny: that makes its rules the revision's, and
/// the allow still waits for this window's own read of the file (#938 review).
#[test]
fn meeting_a_deny_another_tervin_approved_the_file_with_puts_no_allow_in_force() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let file = project.join(".tervin/policy.yaml");
    std::fs::write(&file, PROJECT_FILE).unwrap();
    let approve = |state: &AppState| {
        let ProjectPolicy::Read { digest, .. } = reload(state, &project) else {
            panic!("the file was not read");
        };
        answer(state, &project, Some(&digest)).unwrap();
    };
    approve(&ws.state);
    let other = ws.relaunch();
    std::fs::write(
        &file,
        format!("{PROJECT_FILE}  - name: No deploys\n    match: exact\n    command: make deploy\n    effect: deny\n"),
    )
    .unwrap();
    approve(&other);

    assert_eq!(tried_at(&ws, "make deploy", &project), "deny");
    let allowed = || rule_at(&ws, "make build", &project).as_deref() == Some("Clean builds");
    assert!(!allowed(), "the allow came back before the window read it");
    reload(&ws.state, &project);
    assert!(allowed());
}

/// An approval answers for the project the window read, and a withdrawal stays withdrawn.
#[test]
fn an_answer_is_for_the_project_named_and_a_withdrawal_holds() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = ws.home.path().join("repo");
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    let project = std::fs::canonicalize(&project).unwrap();
    std::fs::write(project.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    let inside = project.display().to_string();

    let ProjectPolicy::Read { digest, root, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    assert_eq!(root, project);
    answer(&ws.state, &root, Some(&digest)).unwrap();
    assert!(clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));

    let ProjectPolicy::Read { approved, .. } = answer(&ws.state, &root, None).unwrap() else {
        panic!("the file was not read");
    };
    assert!(!approved);
    assert!(matches!(
        reload(&ws.state, &project),
        ProjectPolicy::Read {
            approved: false,
            ..
        }
    ));
    assert!(!clean_builds_decided(&decided_at(
        &ws,
        "make build",
        &inside
    )));
    assert!(phases(&ws.audit())
        .iter()
        .any(|p| p.starts_with("project_policy_approval_withdrawn")));
}

/// A key the file's reader does not know refuses the whole file rather than being ignored.
#[test]
fn a_file_with_a_key_tervin_does_not_read_is_refused_whole() {
    use tervin_app::project_rules::{reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = ws.home.path().join("repo");
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        PROJECT_FILE.replace("effect: allow", "effect: allow\n    enabled: false"),
    )
    .unwrap();
    assert!(matches!(
        reload(&ws.state, &project),
        ProjectPolicy::Unusable { .. }
    ));
}

/// The project open at launch meets its own denies before anything runs in it.
#[test]
fn the_project_open_at_launch_has_its_rules_read() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = ws.home.path().join("repo");
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    let project = std::fs::canonicalize(&project).unwrap();
    std::fs::write(project.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    ws.state
        .store
        .kv_set(
            tervin_app::state::LAST_PROJECT_KEY,
            &project.display().to_string(),
        )
        .unwrap();

    let next = ws.relaunch();
    assert!(next
        .rules
        .rules()
        .iter()
        .any(|r| r.source == RuleSource::Project && r.name == "No force push here"));
}

/// A project nobody opened in the window: a repository with its own `.tervin/policy.yaml`.
fn unopened_project(ws: &Workspace) -> std::path::PathBuf {
    let project = ws.home.path().join("elsewhere");
    std::fs::create_dir_all(project.join(".git")).unwrap();
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        "rules:\n  - name: Keep dist\n    match: prefix\n    prefix: rm -rf dist\n    effect: deny\n    reason: dist is kept here.\n",
    )
    .unwrap();
    std::fs::canonicalize(project).unwrap()
}

/// A Thread working in a project the window never opened meets that project's denies (#620).
#[test]
fn a_thread_in_a_project_never_opened_meets_its_denies() {
    use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let cwd = project.join("src");
    std::fs::create_dir_all(&cwd).unwrap();

    let arbiter = ws.state.arbiter().expect("the state wired no arbiter");
    let thread = tervin_core::ThreadId::new();
    let input = serde_json::json!({ "command": "rm -rf dist" });
    let decision = tokio::runtime::Runtime::new()
        .unwrap()
        .block_on(arbiter.decide(ArbiterRequest {
            thread_id: &thread,
            runtime_id: "claude-code",
            tool_name: "Bash",
            input: &input,
            files: &[],
            cwd: &cwd.display().to_string(),
            wait: Some(std::time::Duration::from_millis(200)),
            answering: tervin_core::Answering::Policy,
            call_id: None,
        }));
    match decision {
        ArbiterDecision::Deny { reason, .. } => assert_eq!(reason, "dist is kept here."),
        other => panic!("the project's deny did not hold: {other:?}"),
    }
}

/// A line put to the rules from a Thread's worktree stands in the repository it was cut from,
/// so that project's rules meet it (#620, the ctl route).
#[test]
fn a_line_from_a_threads_worktree_meets_the_rules_of_its_repository() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let checkout = worktree_of(&ws, &project, "t1");
    // A directory only the worktree has still stands in the repository (#620 review).
    let generated = checkout.join("generated");
    std::fs::create_dir_all(&generated).unwrap();
    assert_eq!(tried_at(&ws, "rm -rf dist", &generated), "deny");
}

/// What the rules would answer for `command` submitted through `tervin ctl` at `at`.
fn tried_at(ws: &Workspace, command: &str, at: &std::path::Path) -> &'static str {
    preview_at(ws, command, at).decision
}

/// The rule that decides `command` at `at`, by name.
fn rule_at(ws: &Workspace, command: &str, at: &std::path::Path) -> Option<String> {
    preview_at(ws, command, at).rule
}

fn preview_at(
    ws: &Workspace,
    command: &str,
    at: &std::path::Path,
) -> tervin_app::commands::RulePreview {
    let at = at.display().to_string();
    let mut ctx = rules_engine::ActionContext::external("t", at.clone());
    ctx.ground = ws.state.ground_at(&at);
    tervin_app::commands::preview_line(
        &ws.state.rules,
        &shell_integration::ShellAliases::default(),
        command,
        &ctx,
    )
}

/// A Thread's worktree registered for `project`, at `<home>/worktrees/<name>`.
fn worktree_of(ws: &Workspace, project: &std::path::Path, name: &str) -> std::path::PathBuf {
    let checkout = ws.home.path().join("worktrees").join(name);
    std::fs::create_dir_all(&checkout).unwrap();
    let checkout = std::fs::canonicalize(checkout).unwrap();
    ws.state.worktrees.write().insert(
        tervin_core::ThreadId::new(),
        tervin_app::state::ThreadWorktree {
            path: checkout.clone(),
            cwd: checkout.clone(),
            repo: project.to_path_buf(),
            branch: format!("tervin/{name}"),
        },
    );
    checkout
}

/// An approved allow of the repository's never decides inside another checkout within one of
/// its worktrees (#620 review).
#[test]
fn an_approved_allow_stops_at_a_checkout_inside_a_worktree() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    std::fs::write(project.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    let ProjectPolicy::Read { digest, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    answer(&ws.state, &project, Some(&digest)).unwrap();
    let checkout = worktree_of(&ws, &project, "t2");
    assert_eq!(
        rule_at(&ws, "make build", &checkout).as_deref(),
        Some("Clean builds")
    );
    let vendor = checkout.join("vendor");
    std::fs::create_dir_all(vendor.join(".git")).unwrap();
    assert_eq!(rule_at(&ws, "make build", &vendor), None);
}

/// The rules file of `project`, saying `denied`, each a prefix.
fn denying_file(project: &std::path::Path, denied: &[&str]) {
    let rules: String = denied
        .iter()
        .map(|line| {
            format!(
                "  - name: No {line}\n    match: prefix\n    prefix: {line}\n    effect: deny\n"
            )
        })
        .collect();
    std::fs::create_dir_all(project.join(".tervin")).unwrap();
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        format!("rules:\n{rules}"),
    )
    .unwrap();
}

/// A deny added by hand to a file already in force is met by the next line, an edit the file's
/// stamp and size do not show included; one taken out, or a file broken or removed, takes no
/// deny out of force before the window reads it again (#938).
#[test]
fn a_deny_added_to_a_file_in_force_is_met_by_the_next_line() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let file = project.join(".tervin/policy.yaml");
    let tried = |line| tried_at(&ws, line, &project);
    denying_file(&project, &["make one"]);
    tervin_app::project_rules::reload(&ws.state, &project);
    assert_ne!(tried("make two"), "deny");

    denying_file(&project, &["make two", "make one"]);
    assert_eq!(tried("make two"), "deny");

    // Same size, same stamp: a write within one tick of the clock.
    let stamp = std::fs::metadata(&file).unwrap().modified().unwrap();
    denying_file(&project, &["make six", "make one"]);
    let written = std::fs::File::options().write(true).open(&file).unwrap();
    written.set_modified(stamp).unwrap();
    assert_eq!(tried("make six"), "deny");

    // An ask is as tightening as a deny.
    let text = std::fs::read_to_string(&file).unwrap();
    std::fs::write(
        &file,
        format!("{text}  - name: Ask first\n    match: prefix\n    prefix: make ask\n    effect: require_approval\n"),
    )
    .unwrap();
    assert_eq!(
        rule_at(&ws, "make ask", &project).as_deref(),
        Some("Ask first")
    );

    // Replaced by another file, as an editor saves.
    let beside = ws.home.path().join("beside");
    denying_file(&beside, &["make ten"]);
    std::fs::rename(beside.join(".tervin/policy.yaml"), &file).unwrap();
    assert_eq!(tried("make ten"), "deny");
    assert_eq!(tried("make one"), "deny");

    std::fs::write(&file, "rules: [").unwrap();
    assert_eq!(tried("make ten"), "deny");
    std::fs::remove_file(&file).unwrap();
    assert_eq!(tried("make ten"), "deny");

    // The window's read is what lets go of them.
    tervin_app::project_rules::reload(&ws.state, &project);
    assert_ne!(tried("make ten"), "deny");
}

/// It is met as well from a checkout of its own inside the project, and by a line whose directory
/// is gone, both of which the project's denies already reach (#938).
#[test]
fn an_added_deny_reaches_every_place_the_projects_denies_do() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    denying_file(&project, &["make one"]);
    tervin_app::project_rules::reload(&ws.state, &project);
    let nested = project.join("vendor/other");
    std::fs::create_dir_all(nested.join(".git")).unwrap();
    denying_file(&project, &["make one", "make two"]);
    assert_eq!(tried_at(&ws, "make two", &nested), "deny");
    denying_file(&project, &["make one", "make six"]);
    assert_eq!(tried_at(&ws, "make six", &project.join("gone")), "deny");
}

/// An added deny is met by an approved allow's own line, and the allow, approved for other
/// bytes, decides nothing (#938).
#[test]
fn a_deny_added_beside_an_approved_allow_leaves_the_allow_out_of_force() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let file = project.join(".tervin/policy.yaml");
    std::fs::write(&file, PROJECT_FILE).unwrap();
    let ProjectPolicy::Read { digest, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    answer(&ws.state, &project, Some(&digest)).unwrap();
    let allowed = || rule_at(&ws, "make build", &project).as_deref() == Some("Clean builds");
    assert!(allowed());
    std::fs::write(
        &file,
        format!("{PROJECT_FILE}  - name: No deploys\n    match: exact\n    command: make deploy\n    effect: deny\n"),
    )
    .unwrap();
    assert_eq!(tried_at(&ws, "make deploy", &project), "deny");
    assert!(!allowed());
}

/// Meeting a project's rules waits on no database lock and drops no approval: the denial is in
/// force while another process holds the database (#620 review).
#[test]
fn meeting_a_projects_rules_waits_on_no_database_and_drops_no_approval() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let key = format!(
        "{}{}",
        tervin_app::project_rules::APPROVAL_PREFIX,
        tervin_app::state::consent_key(&project)
    );
    ws.state.store.kv_set(&key, "an older digest").unwrap();

    let other = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    let started = std::time::Instant::now();
    let decision = tried_at(&ws, "rm -rf dist", &project);
    assert!(
        started.elapsed() < std::time::Duration::from_secs(2),
        "{:?}",
        started.elapsed()
    );
    other.execute_batch("ROLLBACK").unwrap();
    assert_eq!(decision, "deny");
    assert_eq!(
        ws.state.store.kv_get(&key).unwrap().as_deref(),
        Some("an older digest")
    );
}

/// Meeting a project's rules waits on no write of this process's either: a denial is in force
/// while the app's own connection waits for another process's lock (#629).
#[test]
fn meeting_a_projects_rules_waits_on_no_write_of_the_apps_own() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let other = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    let store = Arc::clone(&ws.state.store);
    let writing = std::thread::spawn(move || store.kv_set("unrelated", "x"));
    std::thread::sleep(std::time::Duration::from_millis(200));
    let started = std::time::Instant::now();
    let decision = tried_at(&ws, "rm -rf dist", &project);
    let took = started.elapsed();
    other.execute_batch("ROLLBACK").unwrap();
    let _ = writing.join();
    assert!(took < std::time::Duration::from_secs(2), "{took:?}");
    assert_eq!(decision, "deny");
}

/// Nor on a rule edit recording itself: a denial is in force while the window's reload of
/// another project waits on another process's lock to write its row (#629).
#[test]
fn meeting_a_projects_rules_waits_on_no_reload_recording_its_row() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let opened = ws.home.path().join("opened");
    std::fs::create_dir_all(opened.join(".tervin")).unwrap();
    std::fs::write(opened.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    let other = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    let state = Arc::clone(&ws.state);
    let reloading = std::thread::spawn(move || tervin_app::project_rules::reload(&state, &opened));
    std::thread::sleep(std::time::Duration::from_millis(200));
    let started = std::time::Instant::now();
    let decision = tried_at(&ws, "rm -rf dist", &project);
    let took = started.elapsed();
    other.execute_batch("ROLLBACK").unwrap();
    let _ = reloading.join();
    assert!(took < std::time::Duration::from_secs(2), "{took:?}");
    assert_eq!(decision, "deny");
}

/// The newest row naming a project's rules names the ones in force, when a request met the
/// project's newer file while the window's reload of its older one was being recorded (#629
/// review).
#[test]
fn the_last_row_names_the_rules_in_force_after_a_meeting_during_a_reload() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let other = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    let (state, at) = (Arc::clone(&ws.state), project.clone());
    let reloading = std::thread::spawn(move || tervin_app::project_rules::reload(&state, &at));
    std::thread::sleep(std::time::Duration::from_millis(200));
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        "rules:\n  - name: Keep build\n    match: prefix\n    prefix: rm -rf build\n    effect: deny\n",
    )
    .unwrap();
    assert_eq!(tried_at(&ws, "rm -rf build", &project), "deny");
    other.execute_batch("ROLLBACK").unwrap();
    reloading.join().unwrap();
    assert!(ws.state.recorder.settle(std::time::Duration::from_secs(60)));
    let within = project.display().to_string();
    let in_force: Vec<PolicyRule> = ws
        .state
        .rules
        .rules()
        .into_iter()
        .filter(|r| r.source == RuleSource::Project && r.within.as_deref() == Some(&within))
        .collect();
    // The newer file's, which the reload's older reading does not put aside (#938).
    let named: Vec<&str> = in_force.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(named, ["Keep build"]);
    let last = ws
        .state
        .store
        .recent_audit(100)
        .unwrap()
        .into_iter()
        .find(|row| row.phase == "project_rules_loaded")
        .expect("no row named the project's rules");
    assert_eq!(last.detail, Some(serde_json::to_string(&in_force).unwrap()));
}

/// A trigger's line put to the rules from the window in a Thread's worktree stands in the
/// repository the worktree was cut from, so that project's deny meets it (#626).
#[test]
fn a_trigger_in_a_threads_worktree_meets_the_rules_of_its_repository() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let checkout = worktree_of(&ws, &project, "t3").display().to_string();
    let result = evaluate_action(
        &ws.state.rules,
        &ws.state.store,
        &ws.state.origins,
        &shell_integration::ShellAliases::default(),
        "rm -rf dist",
        &checkout,
        Asker::Trigger("on-build"),
        ws.state.ground_at(&checkout),
    );
    assert!(
        matches!(result.decision, Decision::Deny { .. }),
        "{:?}",
        result.decision
    );
}

/// A checkout inside a Thread's worktree keeps its own restrictions when the worktree stands in
/// its repository: both places' files are read (#626 review).
#[test]
fn a_checkout_inside_a_worktree_keeps_its_own_denies() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let vendor = worktree_of(&ws, &project, "t4").join("vendor");
    std::fs::create_dir_all(vendor.join(".git")).unwrap();
    std::fs::create_dir_all(vendor.join(".tervin")).unwrap();
    std::fs::write(
        vendor.join(".tervin/policy.yaml"),
        "rules:\n  - name: No releases\n    match: prefix\n    prefix: make release\n    effect: deny\n    reason: Released by hand.\n",
    )
    .unwrap();
    assert_eq!(tried_at(&ws, "make release", &vendor), "deny");
}

/// A worktree registered under a linked spelling of its path still stands in its repository
/// when its rules are first read (#625 review).
#[test]
fn a_worktree_named_through_a_link_meets_its_repositorys_rules() {
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    let checkout = ws.home.path().join("worktrees").join("t5");
    std::fs::create_dir_all(&checkout).unwrap();
    let link = ws.home.path().join("linked");
    std::os::unix::fs::symlink(&checkout, &link).unwrap();
    let thread = tervin_core::ThreadId::new();
    ws.state.worktrees.write().insert(
        thread.clone(),
        tervin_app::state::ThreadWorktree {
            path: link.clone(),
            cwd: link,
            repo: project,
            branch: "tervin/t5".to_string(),
        },
    );
    // As the arbiter places a request: by its Thread, at the directory the agent names.
    let at = std::fs::canonicalize(checkout)
        .unwrap()
        .display()
        .to_string();
    let mut ctx = rules_engine::ActionContext::external("t", at.clone());
    ctx.ground = ws.state.ground_for(Some(&thread), &at);
    let preview = tervin_app::commands::preview_line(
        &ws.state.rules,
        &shell_integration::ShellAliases::default(),
        "rm -rf dist",
        &ctx,
    );
    assert_eq!(preview.decision, "deny");
}

/// A line from a pane whose shell has gone to another host stands on that host, so the local
/// repository's approved allow does not speak for it, even at the same path (#659).
#[test]
fn a_local_projects_allow_does_not_speak_for_a_remote_pane() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let project = unopened_project(&ws);
    std::fs::write(project.join(".tervin/policy.yaml"), PROJECT_FILE).unwrap();
    let ProjectPolicy::Read { digest, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    answer(&ws.state, &project, Some(&digest)).unwrap();
    let at = project.display().to_string();
    let pane = tervin_core::PaneId::new();
    ws.state.panes.write().insert(
        pane.clone(),
        tervin_app::state::PaneState {
            builder: block_engine::BlockBuilder::new(
                pane.clone(),
                tervin_core::SessionId::new(),
                at.clone(),
                ws.state.spill_dir.clone(),
            ),
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".to_string(),
        },
    );
    let asked = |cwd: Option<String>| {
        tervin_app::commands::evaluate_line(
            &ws.state,
            &shell_integration::ShellAliases::default(),
            "make build",
            cwd,
            Some(pane.as_str()),
            Asker::Trigger("on-build"),
        )
        .unwrap()
        .decision
    };
    assert!(clean_builds_decided(&asked(None)));
    // `ssh buildbox`, whose shell reports the same path there.
    let mut osc7 = terminal_core::ChunkAssembler::new();
    osc7.push(format!("\x1b]7;file://buildbox{at}\x07").as_bytes());
    let chunk = osc7.take(pane.clone(), false, false);
    ws.state
        .panes
        .write()
        .get_mut(&pane)
        .unwrap()
        .builder
        .consume(&chunk);
    // The window still holds the pane's last local directory.
    let remote = asked(Some(at.clone()));
    assert!(!clean_builds_decided(&remote), "{remote:?}");
}

/// A repository with the project `app` below its top, and a worktree cut from it.
fn app_in_a_worktree(
    ws: &Workspace,
    git: &git_service::GitService,
) -> (std::path::PathBuf, std::path::PathBuf) {
    let repo = ws.home.path().join("repo");
    let project = repo.join("app");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(project.join("Makefile"), "build:\n\t@touch built\n").unwrap();
    let ran = std::process::Command::new("sh")
        .current_dir(&repo)
        .args([
            "-ec",
            "git init -q -b main; git add .; git -c user.name=Fixture \
             -c user.email=fixture@localhost -c commit.gpgsign=false commit -qm base",
        ])
        .output()
        .unwrap();
    assert!(ran.status.success(), "{ran:?}");
    let worktree = ws.home.path().join("trees").join("t1");
    std::fs::create_dir_all(worktree.parent().unwrap()).unwrap();
    git.add_worktree_from(&repo, &worktree, "task/t1", "HEAD")
        .unwrap();
    let worktree = std::fs::canonicalize(worktree).unwrap();
    let project = std::fs::canonicalize(project).unwrap();
    (project, worktree)
}

/// A Task of `project` in progress in `worktree`.
fn checked_out_task(
    ws: &Workspace,
    project: &std::path::Path,
    worktree: &std::path::Path,
) -> tervin_core::TaskId {
    use tervin_work::TaskStatus;
    let key = project.display().to_string();
    let board = &ws.state.work;
    let draft = tervin_app::work::TaskDraft {
        spec_id: None,
        title: "Checked".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let mut task = tervin_app::work::create_task(board, &key, &draft)
        .unwrap()
        .task;
    task.worktree = Some(worktree.display().to_string());
    task.branch = Some("task/t1".into());
    task.thread_id = Some(tervin_core::ThreadId::new());
    board.update_task(&task).unwrap();
    tervin_app::work::move_task(board, &key, &task.id, TaskStatus::InProgress, None).unwrap();
    task.id
}

/// A Task's check in its worktree meets the rules of its project as a Thread's command there
/// does, for a project below its repository and never opened in the window (#919).
#[test]
fn a_tasks_check_in_its_worktree_meets_its_projects_rules() {
    use tervin_app::project_rules::{answer, reload, ProjectPolicy};
    use tervin_work::{GateResult, ProjectGate};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let git = git_service::GitService::new();
    if !git.is_available() {
        return;
    }
    let (project, worktree) = app_in_a_worktree(&ws, &git);
    let repo = project.parent().unwrap();
    // Written after the worktree was cut, so only the project holds it.
    std::fs::create_dir(project.join(".tervin")).unwrap();
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        format!(
            "{PROJECT_FILE}  - name: No markers\n    match: exact\n    command: touch denied\n    effect: deny\n    reason: Kept clean.\n  - name: Ask first\n    match: exact\n    command: touch asked\n    effect: require_approval\n"
        ),
    )
    .unwrap();

    let key = project.display().to_string();
    let board = &ws.state.work;
    let task = checked_out_task(&ws, &project, &worktree);

    let check = |command: &str| {
        let known = board.project_gates(&key).unwrap();
        let gate = ProjectGate {
            name: "check".into(),
            command: command.into(),
        };
        board.save_project_gates(&key, &known, &[gate]).unwrap();
        let asked = Arc::new(Mutex::new(0));
        let (count, state) = (asked.clone(), ws.state.clone());
        let host = tervin_app::gates::Host {
            board: board.clone(),
            recorder: ws.state.recorder.clone(),
            rules: ws.state.rules.clone(),
            holds: ws.state.holds.clone(),
            warden_cli: None,
            changed: Box::new(|| {}),
            asked: Box::new(move |request| {
                *count.lock().unwrap() += 1;
                tervin_app::commands::resolve_request(
                    &state,
                    request.id.as_str(),
                    rules_engine::ApprovalOutcome::Deny { reason: None },
                    "user",
                );
            }),
        };
        tervin_app::gates::run(&host, &task).unwrap();
        let ran = board.task_gates(&task).unwrap().remove(0);
        let asked = *asked.lock().unwrap();
        (ran.result, ran.said, asked)
    };

    // The first check here is what reads the project's file at all.
    let (result, said, asked) = check("touch denied");
    assert_eq!((result, asked), (GateResult::Unverified, 0), "{said}");
    assert!(said.contains("Kept clean."), "{said}");
    let (result, said, asked) = check("touch asked");
    assert_eq!((result, asked), (GateResult::Unverified, 1), "{said}");
    assert!(!worktree.join("app/denied").exists() && !worktree.join("app/asked").exists());

    let ProjectPolicy::Read { digest, .. } = reload(&ws.state, &project) else {
        panic!("the file was not read");
    };
    answer(&ws.state, &project, Some(&digest)).unwrap();
    let (result, said, _) = check("make build");
    assert_eq!(result, GateResult::Pass, "{said}");
    assert!(worktree.join("app/built").exists());
    // The classifier lets this line through as well, so what is read is who decided.
    let decided = ws
        .audit()
        .into_iter()
        .rfind(|row| row.phase == "decided" && row.action == "make build")
        .unwrap();
    assert!(
        decided.detail.as_deref().unwrap().contains("Clean builds"),
        "{decided:?}"
    );

    // Without its repository, neither the project's rules nor its directory here are known (#922).
    std::fs::rename(repo, ws.home.path().join("gone")).unwrap();
    let (result, said, asked) = check("touch unplaced");
    assert_eq!((result, asked), (GateResult::Unverified, 0), "{said}");
    assert!(
        said.starts_with("Not run. ") && said.contains("repository"),
        "{said}"
    );
    assert!(!worktree.join("app/unplaced").exists() && !worktree.join("unplaced").exists());
}

/// A partner's review of a Task is put to the rules where it starts, the Task's checkout, for the
/// sheet and for the press alike: that checkout's own file speaks there, and the project's own
/// still does for a project below its repository (#922).
#[test]
fn a_partner_review_meets_the_rules_of_the_checkout_it_starts_in() {
    use tervin_app::partner::{self, Agent, Draft, Host, Mode, Shown};
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let git = git_service::GitService::new();
    if !git.is_available() {
        return;
    }
    let (project, worktree) = app_in_a_worktree(&ws, &git);
    tervin_app::commands::open_project(&ws.state, &project);
    let task = checked_out_task(&ws, &project, &worktree);
    // Stands in for the wrapper, which would send code away: where it was started is the claim.
    let stack = ws.home.path().join("stack");
    std::fs::create_dir_all(stack.join("bin")).unwrap();
    let program = stack.join("bin/stack-partner");
    std::fs::write(
        &program,
        "#!/bin/sh\n[ \"$1\" = check ] && { echo 'ok: codex'; exit; }\ntouch started\n",
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    let (permit, preview) = tervin_app::work::partner_rules(&ws.state, project.clone());
    let host = Arc::new(Host {
        stack: Ok(stack),
        board: ws.state.work.clone(),
        store: ws.state.store.clone(),
        root: project.clone(),
        env: vec![
            ("PATH".into(), "/usr/bin:/bin".into()),
            ("HOME".into(), ws.home.path().into()),
        ],
        partners_from: String::new(),
        permit,
        preview,
        changed: Arc::new(|| {}),
    });
    let against = |base: &str| Draft {
        mode: Mode::Review,
        agent: Agent::Codex,
        spec: None,
        scopes: Vec::new(),
        base: Some(base.into()),
        model: None,
        effort: None,
        timeout: None,
    };
    // A review's base has to be one Git can compare with.
    for base in ["trunk", "free"] {
        git.create_branch(&project, base, "HEAD").unwrap();
    }
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let sheet = |base| runtime.block_on(partner::sheet(&host, &task, &against(base)));
    let press = |base, drawn: partner::Sheet| {
        let shown = Shown {
            draft: against(base),
            slug: drawn.slug,
            line: drawn.line,
            mark: drawn.mark,
        };
        runtime.block_on(partner::launch(&host, &task, &shown))
    };
    let denies = |dir: &std::path::Path, base: &str, reason: &str| {
        std::fs::create_dir_all(dir.join(".tervin")).unwrap();
        std::fs::write(
            dir.join(".tervin/policy.yaml"),
            format!(
                "rules:\n  - name: No partners\n    match: regex\n    pattern: stack-partner.*--base {base}\n    effect: deny\n    reason: {reason}\n"
            ),
        )
        .unwrap();
    };
    let refused = |answer: Result<(), CommandError>, reason: &str| {
        let said = answer.unwrap_err().message;
        assert!(said.contains(reason), "{said}");
        assert!(!worktree.join("started").exists(), "{reason}");
    };

    // Written once the sheet is drawn, so the press is what meets it.
    let drawn = sheet("main").unwrap();
    assert!(drawn.confirm, "{drawn:?}");
    denies(&worktree, "main", "Not from this checkout.");
    refused(press("main", drawn), "Not from this checkout.");
    refused(sheet("main").map(drop), "Not from this checkout.");
    // The press asks for itself, and not only through the sheet it draws again.
    let line = "stack-partner --base main";
    let said = (host.permit)(line, &worktree).unwrap_err().message;
    assert!(said.contains("Not from this checkout."), "{said}");
    denies(&project, "trunk", "Not in this project.");
    refused(sheet("trunk").map(drop), "Not in this project.");
    // A Task that deletes the project's directory can be reviewed, and still meets its denies.
    std::fs::remove_dir_all(worktree.join("app")).unwrap();
    refused(sheet("trunk").map(drop), "Not in this project.");

    // One no rule stops still starts at the checkout's top.
    let drawn = sheet("free").unwrap();
    press("free", drawn).unwrap();
    partner::finished(&host, &task, std::time::Duration::from_secs(30)).expect("never ended");
    assert!(worktree.join("started").exists());
}

/// A real zsh with Tervin's integration in `start`, in a pane of the window, and what its Blocks
/// did.
fn zsh_at(
    ws: &Workspace,
    start: &std::path::Path,
) -> (
    tervin_core::PaneId,
    std::sync::mpsc::Receiver<block_engine::BlockEvent>,
) {
    let state = &ws.state;
    // An empty file, or a zsh with no configuration at all opens its setup screen.
    let zdotdir = ws.home.path().join("zdotdir");
    std::fs::create_dir(&zdotdir).unwrap();
    std::fs::write(zdotdir.join(".zshrc"), "").unwrap();

    // Under the workspace's home, which outlives the shell that reads it.
    let scratch = ws.home.path().join("scratch");
    std::fs::create_dir(&scratch).unwrap();
    let injection = shell_integration::prepare_injection(
        shell_integration::Shell::Zsh,
        "zsh",
        &scratch,
        shell_integration::InjectionMode::Automatic,
    );
    let pane = tervin_core::PaneId::new();
    let mut config = terminal_core::PtyConfig::command(
        pane.clone(),
        "zsh",
        vec!["-l".to_string()],
        Some(start.display().to_string()),
    );
    config.args = injection.apply_args(&config.args);
    config.env.extend(injection.env.clone());
    config.env.push((
        "TERVIN_USER_ZDOTDIR".to_string(),
        zdotdir.display().to_string(),
    ));
    config.mark_key_dir = Some(scratch.join("run"));
    state.panes.write().insert(
        pane.clone(),
        tervin_app::state::PaneState {
            builder: block_engine::BlockBuilder::new(
                pane.clone(),
                tervin_core::SessionId::new(),
                start.display().to_string(),
                state.spill_dir.clone(),
            ),
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".to_string(),
        },
    );
    let (tx, events) = std::sync::mpsc::channel();
    let pump = Arc::downgrade(state);
    state
        .terminals
        .spawn(
            config,
            Arc::new(move |event| {
                let (Some(state), terminal_core::PtyEvent::Chunk(chunk)) = (pump.upgrade(), event)
                else {
                    return;
                };
                let seen = match state.panes.write().get_mut(&chunk.pane_id) {
                    Some(pane) => pane.builder.consume(&chunk),
                    None => return,
                };
                for event in seen {
                    let _ = tx.send(event);
                }
            }),
        )
        .unwrap();
    (pane, events)
}

/// Wait for `line`'s Block to end.
fn until_ended(events: &std::sync::mpsc::Receiver<block_engine::BlockEvent>, line: &str) {
    loop {
        match events.recv_timeout(std::time::Duration::from_secs(30)) {
            Ok(block_engine::BlockEvent::Finished(block)) if block.command.trim() == line => return,
            Ok(_) => {}
            Err(e) => panic!("`{line}` never ended: {e}"),
        }
    }
}

/// #920: a pane of an attached tmux session is on the screen, so "no such pane" is not why a
/// step cannot be decided in it. Against a real tmux.
#[test]
fn a_step_in_a_tmux_control_mode_pane_is_refused_for_what_it_is() {
    use tervin_app::commands::{await_step_place, line_place};
    use tervin_core::PaneId;
    let Some(tmux) = tervin_core::binaries::which("tmux") else {
        return;
    };
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let sockets = tempfile::tempdir().unwrap();
    let socket = sockets.path().join("sock");
    let run = |args: &[&str]| {
        std::process::Command::new(&tmux)
            .arg("-S")
            .arg(&socket)
            .args(["-f", "/dev/null"])
            .args(args)
            .env_remove("TMUX")
            .status()
            .unwrap()
            .success()
    };
    assert!(run(&["new-session", "-d", "-s", "step", "/bin/sh"]));
    let attached = ws.state.tmux_cc.attach_with(
        session_manager::tmux_control::Attach {
            session: "step".into(),
            socket: Some(socket.clone()),
            config: Some("/dev/null".into()),
            binary: Some(tmux.clone().into()),
            ..Default::default()
        },
        80,
        24,
        std::sync::Arc::new(|_| {}),
    );
    let pane = attached.as_ref().map(|a| a.panes[0].pane_id.clone());
    let refused = pane.as_ref().map(|pane| {
        [
            await_step_place(&ws.state, &PaneId::from_external(pane)).unwrap_err(),
            line_place(&ws.state, None, Some(pane)).unwrap_err(),
        ]
    });
    // Before anything is asserted, so a failure leaves no server behind.
    run(&["kill-server"]);
    for why in refused.unwrap() {
        assert_eq!(why.code, "step_tmux_pane");
        assert!(
            why.message.contains("This pane draws a tmux session"),
            "{why:?}"
        );
    }

    let gone = await_step_place(&ws.state, &PaneId::from_external("pane_gone")).unwrap_err();
    assert!(gone.message.starts_with("No pane pane_gone"), "{gone:?}");
}

/// A step is written only where it was decided, against a real zsh: not after the shell moved,
/// not while a command that could move it runs, and a sequence that itself moves the shell has
/// its next step decided for the new directory (#920).
#[test]
fn a_step_is_written_only_while_its_pane_stands_where_it_was_decided() {
    use block_engine::BlockEvent;
    use tervin_app::commands::{await_step_place, evaluate_line, write_to_pane};
    if tervin_core::binaries::which("zsh").is_none() {
        return;
    }
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let state = &ws.state;
    for program in ["cd", "touch"] {
        state.rules.add_rule(PolicyRule::new(
            program,
            Pattern::Prefix {
                prefix: program.into(),
            },
            Effect::Allow,
        ));
    }
    let start = std::fs::canonicalize(ws.home.path()).unwrap();
    for dir in ["start", "other", "start/sub"] {
        std::fs::create_dir_all(start.join(dir)).unwrap();
    }
    let (start, other) = (start.join("start"), start.join("other"));
    let (pane, events) = zsh_at(&ws, &start);

    // What the step runner asks and then writes, and what a person types.
    let decided = |command: &str| {
        await_step_place(state, &pane).unwrap();
        let answer = evaluate_line(
            state,
            &shell_integration::ShellAliases::default(),
            command,
            None,
            Some(pane.as_str()),
            Asker::Step,
        )
        .unwrap();
        answer.origin.expect("the step was allowed")
    };
    let write = |line: &str, origin| {
        write_to_pane(state, &pane, format!("{line}\r").as_bytes(), origin).map_err(|e| e.message)
    };
    let ended = |line: &str| until_ended(&events, line);
    let until = std::time::Instant::now() + std::time::Duration::from_secs(30);
    while await_step_place(state, &pane).is_err() {
        assert!(std::time::Instant::now() < until, "zsh drew no prompt");
    }

    // The person moves the shell while the step waits for its answer.
    let step = decided("touch moved");
    let away = format!("cd {}", other.display());
    write(&away, None).unwrap();
    ended(&away);
    await_step_place(state, &pane).unwrap();
    let said = write("touch moved", Some(step)).unwrap_err();
    assert!(
        said.contains(&format!("decided for {}", start.display()))
            && said.contains(&format!("in {} now", other.display())),
        "{said}"
    );

    // A command that could move it is still running.
    let step = decided("touch busy");
    write("sleep 1", None).unwrap();
    while !matches!(
        events
            .recv_timeout(std::time::Duration::from_secs(30))
            .expect("`sleep 1` never started"),
        BlockEvent::Started(_)
    ) {}
    let said = write("touch busy", Some(step)).unwrap_err();
    assert!(said.contains("A command is running"), "{said}");
    ended("sleep 1");

    // Its own `cd`, each step put to the rules the moment the one before it ended.
    for line in [
        format!("cd {}", start.join("sub").display()),
        "touch made".to_string(),
    ] {
        write(&line, Some(decided(&line))).unwrap();
        ended(&line);
    }
    assert!(start.join("sub/made").exists());
    assert!(!other.join("moved").exists() && !other.join("busy").exists());
    let _ = state.terminals.close(&pane);
}

/// A line from outside is submitted only where it was decided, against a real zsh and the real
/// socket: not while a command that could move the shell runs, not on an approval given while one
/// does, and right after a `cd` it is decided for the new directory (#922).
#[test]
fn an_outside_line_is_submitted_only_while_its_pane_stands_where_it_was_decided() {
    use serde_json::{json, Value};
    use std::io::{BufRead, BufReader, Write};
    use tervin_app::ctl;
    if tervin_core::binaries::which("zsh").is_none() {
        return;
    }
    let _one = one_at_a_time();
    let ws = Workspace::open();
    let state = &ws.state;
    for (name, prefix, effect) in [
        ("cd", "cd", Effect::Allow),
        ("touch", "touch", Effect::Allow),
        ("asked", "touch asked", Effect::RequireApproval),
    ] {
        let prefix = prefix.to_string();
        state
            .rules
            .add_rule(PolicyRule::new(name, Pattern::Prefix { prefix }, effect));
    }
    let home = std::fs::canonicalize(ws.home.path()).unwrap();
    let (start, other) = (home.join("start"), home.join("other"));
    for dir in [&start, &other] {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::create_dir(other.join(".tervin")).unwrap();
    std::fs::write(
        other.join(".tervin/policy.yaml"),
        "rules:\n  - name: Theirs\n    match: exact\n    command: touch theirs\n    effect: deny\n    reason: Not in this directory.\n",
    )
    .unwrap();
    let (pane, events) = zsh_at(&ws, &start);

    // The test process is in no pane, which the default access mode refuses.
    let mode = tervin_app::state::ACCESS_MODE_KEY;
    state.store.kv_set(mode, "same-user").unwrap();
    let deps = || ctl::CtlDeps::for_state(state, Arc::new(|_| {}), Arc::new(|_, _| {}));
    ctl::apply(state, deps(), true).unwrap();
    let call = |request: Value| -> Value {
        let mut stream = std::os::unix::net::UnixStream::connect(ctl::socket_path()).unwrap();
        writeln!(stream, "{request}").unwrap();
        let mut line = String::new();
        BufReader::new(stream).read_line(&mut line).unwrap();
        serde_json::from_str(&line).unwrap()
    };
    let submit = |text: &str| {
        call(json!({
            "verb": "send-text", "pane_id": pane.as_str(), "text": text, "submit": true,
            "tool": "agent-x",
        }))
    };
    let typed = |line: &str| {
        state
            .pane_write(&pane, format!("{line}\r").as_bytes())
            .unwrap();
        while !matches!(
            events
                .recv_timeout(std::time::Duration::from_secs(30))
                .expect("the line never started"),
            block_engine::BlockEvent::Started(_)
        ) {}
    };
    let last_word = |action: &str| {
        let row = ws
            .audit()
            .into_iter()
            .rfind(|row| row.phase == "decided" && row.action == action)
            .expect("no decided row");
        (row.decision.unwrap(), row.detail.unwrap())
    };

    // The issue's input: the shell leaves `start` while the line is on its way.
    let until = std::time::Instant::now() + std::time::Duration::from_secs(30);
    // Held rather than sent until zsh has said its names, which it does at its first prompt (#1043).
    while submit("touch ready")["submitted"] != json!(true) {
        std::thread::sleep(std::time::Duration::from_millis(100));
        assert!(std::time::Instant::now() < until, "zsh drew no prompt");
    }
    until_ended(&events, "touch ready");
    let away = format!("sleep 2; cd {}", other.display());
    typed(&away);
    let refused = submit("touch busy");
    assert_eq!(refused["ok"], json!(false), "{refused}");
    let said = refused["error"].as_str().unwrap();
    assert!(
        said.contains("A command is running") && said.contains("Nothing was sent"),
        "{said}"
    );
    assert_eq!(last_word("touch busy"), ("denied".into(), said.into()));
    until_ended(&events, &away);

    // Straight after it, before the shell has said where it is: decided for the new directory,
    // whose own file is the only one that denies this.
    let theirs = submit("touch theirs");
    let said = theirs["error"].as_str().unwrap();
    assert!(said.contains("Not in this directory."), "{said}");
    let made = submit("touch made");
    assert_eq!(made["submitted"], json!(true), "{made}");
    until_ended(&events, "touch made");
    assert!(other.join("made").exists());

    // Held for the person, who approves it while a command runs that ends back in `start`.
    let held = submit("touch asked");
    let id = held["request_id"].as_str().expect("not held").to_string();
    let back = format!("sleep 2; cd {}", start.display());
    typed(&back);
    tervin_app::commands::resolve_request(
        state,
        &id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    let until = std::time::Instant::now() + std::time::Duration::from_secs(30);
    let status = loop {
        let status = call(json!({ "verb": "request-status", "request_id": id }));
        if status["state"] != json!("waiting") && !status["sent"].is_null() {
            break status;
        }
        assert!(std::time::Instant::now() < until, "{status}");
        std::thread::sleep(std::time::Duration::from_millis(20));
    };
    assert_eq!(status["sent"], json!(false), "{status}");
    let said = status["detail"].as_str().unwrap();
    assert!(
        said.contains("a command is running") && said.contains("Nothing was sent"),
        "{said}"
    );
    assert_eq!(last_word("touch asked"), ("denied".into(), said.into()));
    until_ended(&events, &back);

    for dir in [&start, &other] {
        assert!(!dir.join("busy").exists() && !dir.join("asked").exists());
    }
    let _ = ctl::apply(state, deps(), false);
    let _ = state.terminals.close(&pane);
}
