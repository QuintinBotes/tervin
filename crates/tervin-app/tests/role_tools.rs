//! A Role's tools, held by the arbiter before Tervin Rules (spec 012 US3, replan-us3.md).
//!
//! Real state, the real arbiter, its real audit store and Ledger, and Claude Code's hook over
//! its real socket. A Thread's set is installed by `AppState::hold_to`, as a board launch does
//! before its runtime starts. Not asserted: any runtime itself.

mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use agent_runtime::claude::hooks::{start_gate, ArbiterHandler, HookGate, REGISTERED_EVENTS};
use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
use block_engine::run::Gate;
use rules_engine::{Effect, Pattern, PolicyRule};
use tervin_app::state::{AppState, RoleHold};
use tervin_core::ToolKind::{self, Read, Shell};
use tervin_core::{PermissionLevel, TaskId, ThreadId};

struct Workspace {
    state: Arc<AppState>,
    thread: ThreadId,
    runtime: tokio::runtime::Runtime,
    _home: throwaway_home::ThrowawayHome,
    _alone: MutexGuard<'static, ()>,
}

impl Workspace {
    fn open() -> Self {
        static LOCK: Mutex<()> = Mutex::new(());
        let alone = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        Self {
            state,
            thread: ThreadId::new(),
            runtime: tokio::runtime::Builder::new_multi_thread()
                .worker_threads(1)
                .enable_all()
                .build()
                .unwrap(),
            _home: home,
            _alone: alone,
        }
    }

    /// Launch this Thread under a Role holding `tools`, as a board launch installs it.
    fn under(&self, tools: &[ToolKind]) {
        self.state
            .hold_to(
                &self.thread,
                PermissionLevel::AsRules,
                TaskId::new(),
                Some(RoleHold {
                    id: "role_rev".into(),
                    name: "Reviewer".into(),
                    tools: tools.iter().copied().collect(),
                }),
            )
            .unwrap();
    }

    /// Ask as `can_use_tool` does: no deadline, and the answer is what the host acts on.
    fn ask(&self, tool: &str, input: serde_json::Value) -> ArbiterDecision {
        let arbiter = self.state.arbiter().expect("no arbiter");
        self.runtime.block_on(async {
            arbiter
                .decide(ArbiterRequest {
                    thread_id: &self.thread,
                    runtime_id: "claude-code",
                    tool_name: tool,
                    input: &input,
                    files: &[],
                    cwd: "/tmp",
                    wait: None,
                    answering: tervin_core::Answering::Policy,
                    call_id: None,
                })
                .await
        })
    }

    fn gate(&self, fails_closed: bool) -> (HookGate, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let handler = ArbiterHandler::new(
            self.state.arbiter().expect("no arbiter"),
            self.thread.clone(),
        )
        .holding(Duration::from_secs(60));
        let gate = self
            .runtime
            .block_on(start_gate(
                dir.path(),
                &self.thread,
                std::path::Path::new("/Apps/Tervin"),
                Arc::new(handler),
                fails_closed,
                REGISTERED_EVENTS,
            ))
            .unwrap();
        (gate, dir)
    }

    /// The Ledger's runs once there are `count`, or after a while.
    fn runs(&self, count: usize) -> Vec<block_engine::run::SealedRun> {
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            let runs = self.state.store.recent_runs(10).unwrap();
            if runs.len() >= count || Instant::now() > until {
                return runs;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// The audit's rows, oldest first, once the last says `last` or after a while.
    fn audit_to(&self, last: &str) -> Vec<block_engine::store::AuditRecord> {
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            assert!(self.state.recorder.settle(Duration::from_secs(60)));
            let mut rows = self.state.store.recent_audit(100).unwrap();
            rows.reverse();
            let word = |row: &block_engine::store::AuditRecord| {
                row.decision.clone().unwrap_or(row.phase.clone())
            };
            if rows.last().map(word).as_deref() == Some(last) || Instant::now() > until {
                return rows;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

fn write() -> serde_json::Value {
    serde_json::json!({ "file_path": "/tmp/notes.md", "content": "x" })
}

/// The Role's name when the Role refused, `None` for any other answer.
fn refused_by_role(decision: &ArbiterDecision) -> Option<&str> {
    match decision {
        ArbiterDecision::Deny { role, .. } => role.as_deref(),
        _ => None,
    }
}

/// Claude Code's hook process: one line in, one line out, and it goes without saying it
/// passed the answer on.
fn call_the_hook(gate: &HookGate, tool: &str, input: serde_json::Value) -> serde_json::Value {
    let mut stream = UnixStream::connect(gate.socket_path()).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let call = serde_json::json!({
        "hook_event_name": "PreToolUse",
        "tool_name": tool,
        "tool_input": input,
        "cwd": "/tmp",
        "tool_use_id": "toolu_1",
    });
    writeln!(stream, "{call}").unwrap();
    let mut reply = String::new();
    BufReader::new(&stream)
        .read_line(&mut reply)
        .expect("the hook was not answered in time");
    serde_json::from_str(&reply).unwrap()
}

#[test]
fn a_call_outside_the_roles_tools_is_refused_before_rules_and_recorded_against_the_role() {
    let ws = Workspace::open();
    ws.under(&[Read, Shell]);

    let decision = ws.ask("Write", write());

    assert_eq!(refused_by_role(&decision), Some("Reviewer"), "{decision:?}");
    let ArbiterDecision::Deny { reason, .. } = &decision else {
        unreachable!()
    };
    assert!(
        reason.contains("Outside the Reviewer role's tools (edit)"),
        "{reason}"
    );
    let rows = ws.audit_to("denied");
    let decided = rows.last().unwrap();
    assert_eq!(decided.actor, "role-tools");
    assert!(
        decided.detail.as_deref().unwrap_or("").contains("role_rev"),
        "{decided:?}"
    );
    // `can_use_tool` acts on the arbiter's answer itself, so the refusal is sealed at once.
    let runs = ws.runs(1);
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].run.gate, Gate::EnforcedDeny);
}

#[test]
fn an_allow_rule_does_not_admit_a_kind_the_role_lacks() {
    let printf = serde_json::json!({ "command": "printf x" });
    let asked_under = |tools: &[ToolKind]| {
        let ws = Workspace::open();
        ws.state.rules.add_rule(PolicyRule::new(
            "printf",
            Pattern::Program {
                program: "printf".into(),
            },
            Effect::Allow,
        ));
        ws.under(tools);
        ws.ask("Bash", printf.clone())
    };
    // The rule admits it under a Role that holds the kind, and not under one that does not.
    assert!(matches!(
        asked_under(&ToolKind::ALL),
        ArbiterDecision::Allow
    ));
    assert_eq!(refused_by_role(&asked_under(&[Read])), Some("Reviewer"));
}

#[test]
fn an_unclassified_call_is_refused_under_a_narrower_set_and_unchecked_under_all_six() {
    let todo = serde_json::json!({ "todos": [] });
    {
        let ws = Workspace::open();
        ws.under(&[Read, Shell]);
        let decision = ws.ask("TodoWrite", todo.clone());
        assert_eq!(refused_by_role(&decision), Some("Reviewer"), "{decision:?}");
        let ArbiterDecision::Deny { reason, .. } = &decision else {
            unreachable!()
        };
        assert!(reason.contains("cannot classify `TodoWrite`"), "{reason}");
    }

    let ws = Workspace::open();
    ws.under(&ToolKind::ALL);
    assert_eq!(refused_by_role(&ws.ask("TodoWrite", todo)), None);
}

#[test]
fn a_thread_with_no_role_is_not_checked() {
    let ws = Workspace::open();
    // No hold at all: a `thread_start` Thread.
    assert_eq!(refused_by_role(&ws.ask("Write", write())), None);
    // A board launch with no Role.
    ws.state
        .hold_to(&ws.thread, PermissionLevel::AsRules, TaskId::new(), None)
        .unwrap();
    assert_eq!(refused_by_role(&ws.ask("Write", write())), None);
}

#[test]
fn a_role_refusal_on_the_hook_is_sealed_only_when_claude_blocks_a_failed_hook() {
    // Round 3's input: a Claude Code that lets the call run once its hook gives up, and a
    // hook client that never says it passed the answer on.
    {
        let ws = Workspace::open();
        ws.under(&[Read]);
        let (gate, _dir) = ws.gate(false);
        let reply = call_the_hook(
            &gate,
            "Bash",
            serde_json::json!({ "command": "printf x > out.txt" }),
        );
        assert_eq!(reply["exit_code"], 2, "{reply}");
        let said = reply.to_string();
        assert!(said.contains("Denied by Tervin: "), "{said}");
        assert!(!said.contains("Tervin Rules"), "{said}");
        let rows = ws.audit_to("undelivered");
        assert_eq!(
            rows.last().unwrap().decision.as_deref(),
            Some("undelivered")
        );
        assert!(ws.state.store.recent_runs(10).unwrap().is_empty());
    }

    // A Claude Code that blocks a failed hook stops the call whatever became of the answer.
    let ws = Workspace::open();
    ws.under(&[Read]);
    let (gate, _dir) = ws.gate(true);
    let reply = call_the_hook(
        &gate,
        "Bash",
        serde_json::json!({ "command": "printf x > out.txt" }),
    );
    assert_eq!(reply["exit_code"], 2, "{reply}");
    let runs = ws.runs(1);
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].run.gate, Gate::EnforcedDeny);
}
