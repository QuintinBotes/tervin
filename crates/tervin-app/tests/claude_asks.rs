//! A call Claude Code wants approved comes to the person, and only they allow it (#201).
//!
//! The real adapter over a real pipe, with the application's own arbiter and the one path
//! every surface answers by. The peer is a stand-in, never the real `claude`: it sends the
//! `can_use_tool` recorded from 2.1.325 (`tool-deferred.jsonl`, spec 029 R14) and runs the
//! command only when it is answered `allow`.
//!
//! The last tests are what the timeline says of a call meanwhile (#945): there the peer also
//! runs the hook Tervin gave it, with the shipped binary as its client.
#![cfg(unix)]

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_runtime::claude::ClaudeCodeRuntime;
use agent_runtime::runtime::{AgentRuntime, LaunchConfig, LaunchedSession};
use block_engine::run::{Gate, Outcome, Run};
use rules_engine::{ApprovalOutcome, ApprovalRequest, ApprovalScope, Effect, Pattern, PolicyRule};
use serde_json::{json, Value};
use tervin_app::agent_blocks::{persist, AgentBlocks};
use tervin_app::commands::resolve_request;
use tervin_app::state::AppState;
use tervin_core::events::DecisionAuthority;
use tervin_core::thread::Thread;
use tervin_core::{
    AgentIdentity, CapabilityLevel, EventPayload, TervinEvent, ThreadId, ThreadState, Tier,
};

const LINE: &str = "touch probe-b.txt";
const RECORDED: &str =
    include_str!("../../agent-runtime/tests/fixtures/claude-stream/tool-deferred.jsonl");

/// `FAKE_ASK` is the recorded request it sends once prompted. An interrupt is acknowledged and
/// withdraws the request, as the runtime does. `FAKE_HELPER` leaves a child behind that holds
/// stdout open after it exits; `FAKE_DEAF` asks once more and then reads nothing; `FAKE_TWICE`
/// sends its request two times; `FAKE_HOOK` announces the call and asks the hook first, as the
/// runtime does.
const STAND_IN: &str = r#"import json,os,subprocess,sys
if '--version' in sys.argv:
 print('2.1.325 (Claude Code)'); sys.exit()
json.dump(sys.argv[1:],open('argv','w'))
def say(message): print(json.dumps(message),flush=True)
def opened():
    # What Claude Code's own SessionStart hook would say, straight to Tervin's socket.
    import socket
    if "--settings" not in sys.argv: return
    hooks = json.load(open(sys.argv[sys.argv.index("--settings") + 1]))["hooks"]
    with socket.socket(socket.AF_UNIX) as tervin:
        tervin.connect(hooks["SessionStart"][0]["hooks"][0]["args"][1])
        tervin.sendall(b'{"hook_event_name": "SessionStart"}\n')
        tervin.recv(4096)
opened()
ask=json.loads(os.environ['FAKE_ASK'])
for line in sys.stdin:
 with open('heard','a') as f: f.write(line)
 m=json.loads(line)
 if m['type']=='user':
  if os.environ.get('FAKE_HOOK'):
   call={'id':ask['request']['tool_use_id'],'name':'Bash','input':ask['request']['input']}
   say({'type':'assistant','message':{'id':'m','role':'assistant','content':[dict(call,type='tool_use')]}})
   hook=json.load(open(sys.argv[sys.argv.index('--settings')+1]))['hooks']['PreToolUse'][0]['hooks'][0]
   asked={'hook_event_name':'PreToolUse','cwd':os.getcwd(),'tool_name':'Bash','tool_input':call['input'],'tool_use_id':call['id']}
   assert subprocess.run([hook['command'],*hook['args']],input=json.dumps(asked),text=True).returncode==0
  if os.environ.get('FAKE_HELPER'): subprocess.Popen(['/bin/sleep','20'],stdin=subprocess.DEVNULL)
  say(ask)
  if os.environ.get('FAKE_TWICE'): say(ask)
 elif m['type']=='control_request':
  say({'type':'control_response','response':{'subtype':'success','request_id':m['request_id'],'response':{}}})
  if m['request']['subtype']=='interrupt':
   say({'type':'control_cancel_request','request_id':ask['request_id']})
 elif m['type']=='control_response':
  answer=m['response']['response']
  ran=answer['behavior']=='allow'
  if ran: subprocess.run(answer['updatedInput']['command'],shell=True)
  result={'type':'tool_result','tool_use_id':ask['request']['tool_use_id'],'is_error':not ran,'content':answer.get('message','')}
  say({'type':'user','message':{'role':'user','content':[result]}})
  open('done','w').write('answered')
  if os.environ.get('FAKE_DEAF'):
   say(dict(ask,request_id='second')); import time; time.sleep(60)
"#;

struct Fixture {
    _home: throwaway_home::ThrowawayHome,
    dir: tempfile::TempDir,
    state: Arc<AppState>,
    thread: ThreadId,
    python: PathBuf,
}

/// The recorded request for [`LINE`].
fn recorded() -> Value {
    RECORDED
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .find(|m| m["type"] == "control_request" && m["request"]["input"]["command"] == LINE)
        .expect("the recording asks about the line")
}

async fn until(what: &str, mut met: impl FnMut() -> bool) {
    for _ in 0..800 {
        if met() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("{what} never happened")
}

impl Fixture {
    async fn launch(&self, ask: Value, mode: &str) -> LaunchedSession {
        self.launch_as(STAND_IN, "go", ask, mode).await
    }

    /// The stand-in the window tests use, told to run `command`: the call, the hook, the result.
    async fn launch_running(&self, command: &str) -> LaunchedSession {
        self.launch_told(command, json!({})).await
    }

    /// The same, with what the stand-in is to do with the call besides.
    async fn launch_told(&self, command: &str, told: Value) -> LaunchedSession {
        let peer = include_str!("../../../tests/e2e/fixtures/claude-code.py");
        self.launch_as(peer, &format!("run: {command}"), told, "")
            .await
    }

    /// Every event of a turn, each kept as the application keeps it, and the Runs that made.
    async fn turn(&self, command: &str, told: Value) -> (Vec<TervinEvent>, Vec<Run>) {
        let runtime = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
        let mut thread = Thread::new(runtime, self.dir.path().to_string_lossy(), "a task");
        thread.id = self.thread.clone();
        self.state.store.upsert_thread(&thread).unwrap();
        let mut launched = self.launch_told(command, told).await;
        let mut events = Vec::new();
        until("the turn's end", || {
            read(&mut launched, &mut events);
            kinds(&events).contains(&"thread.completed")
        })
        .await;
        launched.session.shutdown_and_wait().await.unwrap();
        read(&mut launched, &mut events);
        assert!(self.state.recorder.settle(Duration::from_secs(10)));
        let blocks = AgentBlocks::new();
        for event in &events {
            persist(
                self.state.recorder.rows(),
                &blocks.observe(&self.thread, event),
            );
        }
        let runs = self.state.store.recent_runs(10).unwrap();
        (events, runs.into_iter().map(|r| r.run).collect())
    }

    async fn launch_as(&self, peer: &str, prompt: &str, ask: Value, mode: &str) -> LaunchedSession {
        let script = self.dir.path().join("stand-in.py");
        std::fs::write(&script, peer).unwrap();
        // A discovered Python may be a shell shim, which a kernel shebang cannot run.
        let binary = self.dir.path().join("claude");
        let quoted = |path: &std::path::Path| format!("'{}'", path.display());
        let shim = format!(
            "#!/bin/sh\nexec {} {} \"$@\"\n",
            quoted(&self.python),
            quoted(&script)
        );
        std::fs::write(&binary, shim).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700)).unwrap();

        let mut config = LaunchConfig::new(self.thread.clone(), self.dir.path().to_string_lossy())
            .with_prompt(prompt);
        config.binary = Some(binary.to_string_lossy().into_owned());
        config.permission_mode = Some("manual".into());
        config.env = vec![("FAKE_ASK".into(), ask.to_string())];
        if !mode.is_empty() {
            config.env.push((mode.into(), "1".into()));
        }
        ClaudeCodeRuntime::new()
            .with_arbiter(self.state.arbiter().expect("an arbiter"))
            .with_executable(env!("CARGO_BIN_EXE_tervin").into())
            .launch(config)
            .await
            .unwrap()
    }

    /// The one request held for a person.
    async fn held(&self) -> ApprovalRequest {
        until("a request held for a person", || {
            self.state.rules.pending_requests().len() == 1
        })
        .await;
        self.state.rules.pending_requests().remove(0)
    }

    fn answer(&self, request: &ApprovalRequest, outcome: ApprovalOutcome) -> Value {
        resolve_request(&self.state, request.id.as_str(), outcome, "user")
    }

    fn ran(&self) -> bool {
        self.dir.path().join("probe-b.txt").exists()
    }

    /// The answer the stand-in was sent, once it has acted on it.
    async fn told(&self) -> Value {
        until("an answer", || self.dir.path().join("done").exists()).await;
        self.answers_heard().remove(0)
    }

    fn answers_heard(&self) -> Vec<Value> {
        std::fs::read_to_string(self.dir.path().join("heard"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str::<Value>(line).unwrap())
            .filter(|m| m["type"] == "control_response")
            .map(|m| m["response"]["response"].clone())
            .collect()
    }

    /// Every decision recorded about the line, newest first.
    fn decisions(&self) -> Vec<String> {
        assert!(self.state.recorder.settle(Duration::from_secs(10)));
        self.state
            .store
            .recent_audit(100)
            .unwrap()
            .into_iter()
            .filter(|row| row.phase == "decided" && row.action == LINE)
            .filter_map(|row| row.decision)
            .collect()
    }
}

/// `true` for each approval the Thread's timeline was told of, `false` for each refusal.
fn verdicts(launched: &mut LaunchedSession) -> Vec<bool> {
    std::iter::from_fn(|| launched.events.try_recv().ok())
        .filter_map(|event| match event.payload {
            EventPayload::PermissionGranted { .. } => Some(true),
            EventPayload::PermissionDenied { .. } => Some(false),
            _ => None,
        })
        .collect()
}

const ONCE: ApprovalOutcome = ApprovalOutcome::Approve {
    scope: ApprovalScope::Once,
};

fn case<F: std::future::Future<Output = ()>>(body: impl FnOnce(Fixture) -> F) {
    static LOCK: Mutex<()> = Mutex::new(());
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Some(python) = tervin_core::binaries::locate("python3")
        .path()
        .map(|p| p.to_path_buf())
    else {
        return;
    };
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        body(Fixture {
            state: AppState::new().expect("the application state"),
            dir: tempfile::tempdir().unwrap(),
            thread: ThreadId::new(),
            _home: home,
            python,
        })
        .await
    });
}

#[test]
fn a_held_request_names_the_call_it_holds_so_the_timeline_can_draw_that_one_waiting() {
    case(|f| async move {
        let _launched = f.launch(recorded(), "").await;
        let request = f.held().await;
        let named = recorded()["request"]["tool_use_id"].clone();
        assert!(named.is_string(), "the recording names its call");
        assert_eq!(json!(request)["call_id"], named);
        f.answer(&request, ONCE);
        f.told().await;
    });
}

#[test]
fn a_call_claude_wants_approved_waits_for_a_person_whatever_the_rules_allow_and_then_runs() {
    case(|f| async move {
        // An allow rule and a low rating would each answer this under Tervin's own policy.
        f.state.rules.add_rule(PolicyRule::new(
            "touch",
            Pattern::Program {
                program: "touch".into(),
            },
            Effect::Allow,
        ));
        let mut launched = f.launch(recorded(), "").await;
        let request = f.held().await;
        assert_eq!((request.action.as_str(), request.once_only), (LINE, true));
        assert!(!f.ran() && f.answers_heard().is_empty());
        let argv = std::fs::read_to_string(f.dir.path().join("argv")).unwrap();
        assert!(
            argv.contains(r#""--permission-prompt-tool", "stdio""#),
            "{argv}"
        );
        // The hook was never called here, so this is the request's own evidence.
        assert_eq!(
            launched.session.capabilities().native_permission_bridge,
            CapabilityLevel::Supported
        );
        let says = launched.session.permissions().explanation;
        assert!(says.contains("only your answer allows it"), "{says}");

        assert_eq!(f.answer(&request, ONCE)["result"], "approved");
        // The input as it came, and none of the standing permissions the runtime suggested.
        assert_eq!(
            f.told().await,
            json!({ "behavior": "allow", "updatedInput": recorded()["request"]["input"] })
        );
        assert!(f.ran());
        assert_eq!(verdicts(&mut launched), [true]);
        assert_eq!(f.decisions(), ["approved", "held"]);
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn the_bridge_is_not_claimed_before_claude_asks() {
    case(|f| async move {
        let launched = f.launch(json!({ "type": "nothing" }), "").await;
        assert!(matches!(
            launched.session.capabilities().native_permission_bridge,
            CapabilityLevel::Partial { .. }
        ));
        assert!(!launched.session.permissions().tervin_can_intercept);
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn a_call_the_person_refuses_does_not_run_and_the_agent_is_told_why() {
    case(|f| async move {
        let mut launched = f.launch(recorded(), "").await;
        let request = f.held().await;
        let reason = Some("Not in this directory.".to_string());
        f.answer(&request, ApprovalOutcome::Deny { reason });
        let told = f.told().await;
        assert_eq!(told["behavior"], "deny");
        let why = told["message"].as_str().unwrap();
        assert!(why.contains("Not in this directory."), "{why}");
        assert!(!f.ran());
        assert_eq!(verdicts(&mut launched), [false]);
        launched.session.shutdown_and_wait().await.unwrap();
        assert!(f.state.recorder.settle(Duration::from_secs(10)));
        let runs = f.state.store.recent_runs(10).unwrap();
        assert_eq!(runs.len(), 1, "{runs:?}");
        assert_eq!(runs[0].run.gate, Gate::EnforcedDeny);
    });
}

#[test]
fn a_deny_rule_refuses_the_call_and_nobody_is_asked() {
    case(|f| async move {
        f.state.rules.add_rule(PolicyRule::new(
            "no touch",
            Pattern::Program {
                program: "touch".into(),
            },
            Effect::Deny,
        ));
        let launched = f.launch(recorded(), "").await;
        assert_eq!(f.told().await["behavior"], "deny");
        assert!(f.state.rules.pending_requests().is_empty());
        assert!(!f.ran());
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn a_question_nobody_answered_ends_with_its_session_though_a_helper_holds_stdout_open() {
    case(|f| async move {
        let mut launched = f.launch(recorded(), "FAKE_HELPER").await;
        let request = f.held().await;
        launched.session.shutdown_and_wait().await.unwrap();
        until("the wait ended", || f.state.holds.blocked() == 0).await;
        let recorded = f.decisions();
        assert!(recorded.contains(&"unanswered".into()), "{recorded:?}");

        // Pressed too late: it says so, and nothing anywhere calls the command approved.
        assert_eq!(f.answer(&request, ONCE)["result"], "undelivered");
        assert_eq!(f.decisions()[0], "undelivered");
        assert!(verdicts(&mut launched).is_empty());
        assert!(f.answers_heard().is_empty());
        assert!(!f.ran());
    });
}

#[test]
fn an_interrupt_is_answered_while_a_question_waits_and_the_withdrawn_question_ends() {
    case(|f| async move {
        let mut launched = f.launch(recorded(), "").await;
        let request = f.held().await;
        // The adapter gives an interrupt ten seconds, and returns an error after.
        launched.session.interrupt().await.unwrap();
        until("the wait ended", || f.state.holds.blocked() == 0).await;
        // The window stops saying the agent waits for as long as they take.
        let drawn = f.state.rules.pending_requests().remove(0);
        assert!(drawn.holds_until.unwrap() <= tervin_core::now());
        assert_eq!(f.answer(&request, ONCE)["result"], "undelivered");
        assert!(verdicts(&mut launched).is_empty());
        // Whatever was sent before this answer has been read once it comes.
        launched.session.interrupt().await.unwrap();
        assert!(f.answers_heard().is_empty());
        assert!(!f.ran());
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn a_question_tervin_cannot_show_is_refused_rather_than_answered_empty() {
    case(|f| async move {
        // Not recorded: the tool's name is, in the recording's tool list, and the envelope is.
        let mut ask = recorded();
        ask["request"]["tool_name"] = json!("AskUserQuestion");
        ask["request"]["input"] = json!({ "questions": [{ "question": "Which one?" }] });
        let launched = f.launch(ask, "").await;
        let told = f.told().await;
        assert_eq!(told["behavior"], "deny");
        assert!(told["message"].as_str().unwrap().contains("in your reply"));
        assert!(f.state.rules.pending_requests().is_empty());
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn a_second_request_under_an_open_id_is_never_answered_and_leaves_no_question_behind() {
    case(|f| async move {
        let launched = f.launch(recorded(), "FAKE_TWICE").await;
        let request = f.held().await;
        until("the second was noticed", || {
            let said = launched.session.diagnostics();
            said.iter().any(|d| d.message.contains("second request"))
        })
        .await;
        assert_eq!(f.state.rules.pending_requests().len(), 1);
        assert_eq!(f.answer(&request, ONCE)["result"], "approved");
        f.told().await;
        launched.session.shutdown_and_wait().await.unwrap();
        assert_eq!(f.answers_heard().len(), 1);
        assert_eq!(f.state.holds.blocked(), 0);
    });
}

#[test]
fn a_session_whose_agent_stopped_reading_still_shuts_down() {
    case(|f| async move {
        // Longer than a pipe holds and short enough for the environment, so the answer that carries it back cannot be written whole.
        let mut ask = recorded();
        ask["request"]["input"]["description"] = json!("x".repeat(200_000));
        let mut launched = f.launch(ask, "FAKE_DEAF").await;
        let first = f.held().await;
        f.answer(&first, ONCE);
        f.told().await;
        let second = f.held().await;
        f.answer(&second, ONCE);
        // Said with stdin in hand and before the write, so from here the write holds it.
        let mut approved = 0;
        until("the second answer being written", || {
            approved += verdicts(&mut launched).len();
            approved == 2
        })
        .await;
        tokio::time::timeout(
            Duration::from_secs(20),
            launched.session.shutdown_and_wait(),
        )
        .await
        .expect("the shutdown never ended")
        .unwrap();
    });
}

/// Every event so far, on to `events`.
fn read(launched: &mut LaunchedSession, events: &mut Vec<TervinEvent>) {
    events.extend(std::iter::from_fn(|| launched.events.try_recv().ok()));
}

fn kinds(events: &[TervinEvent]) -> Vec<&'static str> {
    events.iter().map(|e| e.kind()).collect()
}

/// Whether each `command.proposed` said Tervin could stop it.
fn stoppable(events: &[TervinEvent]) -> Vec<bool> {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::CommandProposed { risk, .. } => Some(risk.enforceable),
            _ => None,
        })
        .collect()
}

/// The last state the timeline was given.
fn state_of(events: &[TervinEvent]) -> Option<ThreadState> {
    events.iter().rev().find_map(|e| match e.payload {
        EventPayload::ThreadState { state } => Some(state),
        _ => None,
    })
}

/// Longer than Tervin waits for a second question before it says a call started.
const PAST_THE_GRACE: Duration = Duration::from_millis(1500);

/// The events of `rm -rf ./docs` once it has been held for longer than a start would take, and
/// the request that holds it.
async fn held_removal(f: &Fixture) -> (LaunchedSession, Vec<TervinEvent>, ApprovalRequest) {
    std::fs::create_dir(f.dir.path().join("docs")).unwrap();
    let mut launched = f.launch_running("rm -rf ./docs").await;
    let request = f.held().await;
    tokio::time::sleep(PAST_THE_GRACE).await;
    let mut events = Vec::new();
    read(&mut launched, &mut events);
    assert!(f.dir.path().join("docs").exists());
    (launched, events, request)
}

#[test]
fn a_held_call_reads_as_waiting_and_starts_only_once_it_is_allowed() {
    case(|f| async move {
        let (mut launched, mut events, request) = held_removal(&f).await;
        let held = kinds(&events);
        assert!(held.contains(&"tool.requested"), "{held:?}");
        assert!(!held.contains(&"command.started"), "{held:?}");
        assert_eq!(stoppable(&events), [true]);
        assert_eq!(state_of(&events), Some(ThreadState::WaitingForPermission));

        let answered = tervin_core::now();
        f.answer(&request, ONCE);
        until("the turn's end", || {
            read(&mut launched, &mut events);
            kinds(&events).contains(&"thread.completed")
        })
        .await;
        assert!(!f.dir.path().join("docs").exists());
        let told: Vec<_> = kinds(&events)
            .into_iter()
            .filter(|k| k.starts_with("command."))
            .collect();
        assert_eq!(
            told,
            ["command.proposed", "command.started", "command.completed"]
        );
        // Its Block runs from the answer, without the wait before it.
        let blocks = tervin_app::agent_blocks::AgentBlocks::new();
        let block = events
            .iter()
            .find_map(|e| blocks.observe(&f.thread, e).finished)
            .expect("a Block");
        assert_eq!(block.command, "rm -rf ./docs");
        assert!(block.started_at >= answered, "{block:?}");
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn a_refused_call_is_never_said_to_have_started_or_run() {
    case(|f| async move {
        let (mut launched, mut events, request) = held_removal(&f).await;
        f.answer(&request, ApprovalOutcome::Deny { reason: None });
        until("the turn's end", || {
            read(&mut launched, &mut events);
            kinds(&events).contains(&"thread.completed")
        })
        .await;
        tokio::time::sleep(PAST_THE_GRACE).await;
        launched.session.shutdown_and_wait().await.unwrap();
        read(&mut launched, &mut events);
        assert!(f.dir.path().join("docs").exists());
        let told = kinds(&events);
        for ran in ["command.started", "command.output", "command.completed"] {
            assert!(!told.contains(&ran), "{ran} in {told:?}");
        }
        // The call, its result and the refusal are all still there.
        for said in ["command.proposed", "tool.completed", "permission.denied"] {
            assert!(told.contains(&said), "no {said} in {told:?}");
        }
        // By Tervin, once: the refusal its own hook gave is not the runtime's as well (#950).
        assert_eq!(refusers(&events), [DecisionAuthority::Tervin]);
        assert!(f.state.recorder.settle(Duration::from_secs(10)));
        let runs = f.state.store.recent_runs(10).unwrap();
        assert_eq!(runs.len(), 1, "{runs:?}");
        assert_eq!(runs[0].run.gate, Gate::EnforcedDeny);
    });
}

/// Who each refusal on the timeline is said to be by.
fn refusers(events: &[TervinEvent]) -> Vec<DecisionAuthority> {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::PermissionDenied { authority, .. } => Some(*authority),
            _ => None,
        })
        .collect()
}

#[test]
fn a_command_that_ran_and_failed_is_in_the_ledger_as_failed_with_the_status_claude_gave() {
    // #950: its result is an error with no streams, as a refusal's is.
    for (command, code) in [
        ("echo '2 failed'; exit 101", 101),
        // What it failed for is not a refusal of the call.
        ("echo 'x: Permission denied' >&2; exit 1", 1),
    ] {
        case(|f| async move {
            let (events, runs) = f.turn(command, json!({})).await;
            let ends: Vec<_> = events
                .iter()
                .filter_map(|e| match &e.payload {
                    EventPayload::CommandCompleted {
                        exit_code,
                        exit_code_reported,
                        exit_observed,
                        refused,
                        ..
                    } => Some((*exit_code, *exit_code_reported, *exit_observed, *refused)),
                    _ => None,
                })
                .collect();
            assert_eq!(ends, [(code, true, false, false)]);
            assert!(refusers(&events).is_empty(), "{:?}", kinds(&events));
            assert_eq!(runs.len(), 1, "{runs:?}");
            assert_eq!(runs[0].intent, command);
            assert_eq!(runs[0].outcome, Outcome::Failed);
            assert_eq!(runs[0].exit_code, Some(code));
        });
    }
}

#[test]
fn a_call_claude_stops_itself_at_once_is_said_to_be_refused_and_never_to_have_run() {
    // Tervin's hook let each go on. The marks are those of `subagent-with-hooks.jsonl`.
    let hook = json!({ "non_execution_kind": "permission-rule",
        "permission_decision": { "decision": "reject", "source": "hook", "reason_type": "hook" } });
    let rule = json!({ "non_execution_kind": "permission-rule",
        "permission_decision": { "decision": "reject", "source": "config" } });
    for refused in [
        json!({ "content": "recorder refused probe-a", "meta": hook }),
        json!({ "content": "touch in 'probe-b.txt' needs approval.", "meta": rule }),
        // A hook's words are its own, and can be a status.
        json!({ "content": "Exit code 2 is what this one gives", "meta": hook }),
        // From a version that does not mark it.
        json!({ "content": "recorder refused probe-a" }),
        json!({ "content": "Exit code 2 is what this one gives" }),
    ] {
        case(|f| async move {
            let (events, runs) = f.turn(LINE, json!({ "refuses": refused })).await;
            let told = kinds(&events);
            for ran in ["command.started", "command.output", "command.completed"] {
                assert!(!told.contains(&ran), "{ran} for {refused} in {told:?}");
            }
            assert!(told.contains(&"tool.completed"), "{told:?}");
            assert_eq!(refusers(&events), [DecisionAuthority::ProviderNative]);
            assert!(runs.is_empty(), "{refused}: {runs:?}");
            assert!(!f.ran());
        });
    }
}

#[test]
fn a_call_the_rules_allow_is_said_to_have_started_while_it_still_runs() {
    case(|f| async move {
        let mut launched = f.launch_running("sleep 30").await;
        let mut events = Vec::new();
        until("a start", || {
            read(&mut launched, &mut events);
            state_of(&events) == Some(ThreadState::Executing)
        })
        .await;
        let told = kinds(&events);
        assert!(told.contains(&"command.started"), "{told:?}");
        assert!(!told.contains(&"command.completed"), "{told:?}");
        launched.session.shutdown_and_wait().await.unwrap();
    });
}

#[test]
fn a_call_the_hook_let_go_on_and_claude_asks_about_is_not_started_until_the_person_allows_it() {
    case(|f| async move {
        let mut launched = f.launch(recorded(), "FAKE_HOOK").await;
        let request = f.held().await;
        tokio::time::sleep(PAST_THE_GRACE).await;
        let mut events = Vec::new();
        read(&mut launched, &mut events);
        let held = kinds(&events);
        assert!(held.contains(&"command.proposed"), "{held:?}");
        assert!(!held.contains(&"command.started"), "{held:?}");
        assert_eq!(state_of(&events), Some(ThreadState::WaitingForPermission));

        f.answer(&request, ONCE);
        until("a start", || {
            read(&mut launched, &mut events);
            kinds(&events).contains(&"command.started")
        })
        .await;
        launched.session.shutdown_and_wait().await.unwrap();
    });
}
