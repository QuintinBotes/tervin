//! A denial does not wait for the database, and an approval does.
//!
//! The owner's rule of 2026-12-10: a denial may reach the agent before it is recorded, and
//! an approval waits for its audit row to be attempted. A Claude Code older than 2.1.295
//! runs the tool once its hook's five seconds are up, so a denial that waits for SQLite is
//! one that can be too late.
//!
//! Real state, the real arbiter and resolver, the real hook gate over its real socket, and
//! a second connection holding the database's write lock the way `tervin mcp` can. One
//! Tokio worker, so anything that blocks one shows.
//!
//! Not asserted: Claude Code itself. What is, is the bytes its hook reads.

mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use agent_runtime::claude::hooks::{
    start_gate, ArbiterHandler, HookGate, DELIVERED, REGISTERED_EVENTS,
};
use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
use rules_engine::{ApprovalOutcome, ApprovalRequest, ApprovalScope, Effect, Pattern, PolicyRule};
use tervin_app::commands::resolve_request;
use tervin_app::state::AppState;
use tervin_core::ThreadId;

/// Held by the default rules: a person is asked.
const ASKED: &str = "rm -rf build/";
/// Refused by the rule each workspace here adds.
const REFUSED: &str = "make deploy";
/// Neither.
const ALLOWED: &str = "ls -la";
/// The host's id for each call the hook asks about.
const CALL: &str = "toolu_1";

/// Well short of SQLite's five-second busy timeout, so an answer inside it did not wait for
/// one, and well past anything a loaded machine does to a lock and a socket write.
const AT_ONCE: Duration = Duration::from_secs(3);

struct Workspace {
    state: Arc<AppState>,
    thread: ThreadId,
    runtime: tokio::runtime::Runtime,
    _home: throwaway_home::ThrowawayHome,
    /// `HOME` is the process's, and it is what names the database.
    _alone: MutexGuard<'static, ()>,
}

impl Workspace {
    fn open() -> Self {
        static LOCK: Mutex<()> = Mutex::new(());
        let alone = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        state.rules.add_rule(PolicyRule::new(
            "No deploys",
            Pattern::Exact {
                command: REFUSED.into(),
            },
            Effect::Deny,
        ));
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

    /// Take the database's write lock, as another process does. Dropping it lets go.
    fn hold_the_database(&self) -> rusqlite::Connection {
        let other = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
        other.busy_timeout(Duration::from_secs(5)).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        other
    }

    /// Ask the arbiter on the runtime's one worker, held for `wait`.
    fn ask(
        &self,
        command: &str,
        wait: Option<Duration>,
    ) -> tokio::task::JoinHandle<ArbiterDecision> {
        let arbiter = self.state.arbiter().expect("no arbiter");
        let thread = self.thread.clone();
        let input = serde_json::json!({ "command": command });
        self.runtime.spawn(async move {
            arbiter
                .decide(ArbiterRequest {
                    thread_id: &thread,
                    runtime_id: "claude-code",
                    tool_name: "Bash",
                    input: &input,
                    files: &[],
                    cwd: "/tmp",
                    wait,
                    answering: tervin_core::Answering::Policy,
                    call_id: Some(CALL),
                })
                .await
        })
    }

    /// The answer, if it comes within `within`.
    fn answer(
        &self,
        asked: &mut tokio::task::JoinHandle<ArbiterDecision>,
        within: Duration,
    ) -> Option<ArbiterDecision> {
        self.runtime
            .block_on(async { tokio::time::timeout(within, asked).await })
            .ok()
            .map(|decision| decision.unwrap())
    }

    fn gate(&self, hold: Duration) -> (HookGate, tempfile::TempDir) {
        self.gate_on(hold, false)
    }

    /// The gate on a runtime that blocks a hook that fails, or on one that lets the call run.
    fn gate_on(&self, hold: Duration, fails_closed: bool) -> (HookGate, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let handler = ArbiterHandler::new(
            self.state.arbiter().expect("no arbiter"),
            self.thread.clone(),
        )
        .holding(hold);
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

    fn held(&self) -> ApprovalRequest {
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(request) = self.state.rules.pending_requests().pop() {
                return request;
            }
            assert!(Instant::now() < until, "nothing was held");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// Press a button on another thread, as the window's own call is made.
    fn press(
        &self,
        request: &ApprovalRequest,
        outcome: ApprovalOutcome,
    ) -> std::thread::JoinHandle<serde_json::Value> {
        let (state, id) = (Arc::clone(&self.state), request.id.clone());
        std::thread::spawn(move || resolve_request(&state, id.as_str(), outcome, "user"))
    }

    /// The Ledger's runs once there are `count`, newest first: a refusal's is written once its
    /// hook has said whether it passed the answer on.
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

    /// The Audit log once it ends on `last`, oldest first.
    fn recorded_to(&self, last: &str) -> Vec<String> {
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            let rows = self.recorded();
            if rows.last().map(String::as_str) == Some(last) || Instant::now() > until {
                return rows;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// The Audit log, oldest first.
    fn recorded(&self) -> Vec<String> {
        assert!(self.state.recorder.settle(Duration::from_secs(60)));
        let mut rows: Vec<String> = self
            .state
            .store
            .recent_audit(100)
            .unwrap()
            .into_iter()
            .map(|row| row.decision.unwrap_or(row.phase))
            .collect();
        rows.reverse();
        rows
    }
}

fn deny() -> ApprovalOutcome {
    ApprovalOutcome::Deny {
        reason: Some("Not on this machine.".into()),
    }
}

fn approve() -> ApprovalOutcome {
    ApprovalOutcome::Approve {
        scope: ApprovalScope::Once,
    }
}

/// What the hook's own process does: one line in, one line out, and then the line that says
/// its answer was passed on to the runtime.
fn call_the_hook(gate: &HookGate, command: &str) -> serde_json::Value {
    let (reply, mut stream) = ask_the_hook(gate, command);
    // A server that asks nothing more has closed its end already.
    let _ = writeln!(stream, "{DELIVERED}");
    reply
}

/// A hook process the runtime stopped once it had read Tervin's answer, before it could pass
/// the answer on: the late answer of #236.
fn ask_the_hook(gate: &HookGate, command: &str) -> (serde_json::Value, UnixStream) {
    let mut stream = UnixStream::connect(gate.socket_path()).unwrap();
    stream.set_read_timeout(Some(AT_ONCE)).unwrap();
    let call = serde_json::json!({
        "hook_event_name": "PreToolUse",
        "tool_name": "Bash",
        "tool_input": { "command": command },
        "cwd": "/tmp",
        "tool_use_id": CALL,
    });
    writeln!(stream, "{call}").unwrap();
    let mut reply = String::new();
    BufReader::new(&stream)
        .read_line(&mut reply)
        .expect("the hook was not answered in time");
    (serde_json::from_str(&reply).unwrap(), stream)
}

mod denial_first {
    use super::*;

    #[test]
    fn a_rules_denial_reaches_its_hook_while_another_process_holds_the_database() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));
        let held = ws.hold_the_database();

        let reply = call_the_hook(&gate, REFUSED);

        assert_eq!(reply["exit_code"], 2, "{reply}");
        drop(held);
        assert_eq!(
            ws.recorded_to("delivered"),
            ["requested", "denied", "delivered"]
        );
    }

    #[test]
    fn a_rules_denial_an_older_runtime_was_told_is_delivered_and_not_sealed_as_enforced() {
        // #651: its client said `delivered` and can still be killed before it exits 2, and
        // Tervin does not see which.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        assert_eq!(call_the_hook(&gate, REFUSED)["exit_code"], 2);

        assert_eq!(
            ws.recorded_to("delivered"),
            ["requested", "denied", "delivered"]
        );
        let runs = ws.state.store.recent_runs(10).unwrap();
        assert!(runs.is_empty(), "sealed as enforced: {runs:?}");
        // So a call that ran after all is recorded as one Tervin saw, not one it refused.
        assert_eq!(
            ws.state.store.gate_of_call(&ws.thread, CALL).unwrap(),
            Some(block_engine::run::Gate::Observed)
        );
    }

    #[test]
    fn a_rules_denial_its_hook_did_not_pass_on_is_not_sealed_as_enforced() {
        // #236: on a release that lets the call run once its hook gives up, a refusal the hook
        // never passed on stopped nothing.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (reply, stopped) = ask_the_hook(&gate, REFUSED);
        drop(stopped);

        assert_eq!(reply["exit_code"], 2, "{reply}");
        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "denied", "undelivered"]
        );
        let runs = ws.state.store.recent_runs(10).unwrap();
        assert!(
            runs.is_empty(),
            "an enforced refusal for a call that ran: {runs:?}"
        );
    }

    #[test]
    fn a_rules_denial_its_hook_passed_on_late_is_still_delivered() {
        // A client descheduled past a second still passes the refusal on in time.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (_, mut stream) = ask_the_hook(&gate, REFUSED);
        std::thread::sleep(Duration::from_millis(1500));
        writeln!(stream, "{DELIVERED}").unwrap();

        assert_eq!(
            ws.recorded_to("delivered"),
            ["requested", "denied", "delivered"]
        );
    }

    #[test]
    fn a_rules_denial_on_a_runtime_that_blocks_a_failed_hook_is_enforced_however_it_ended() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate_on(Duration::from_secs(60), true);

        drop(ask_the_hook(&gate, REFUSED));

        let runs = ws.runs(1);
        assert_eq!(runs.len(), 1, "{runs:?}");
        assert_eq!(runs[0].run.gate, block_engine::run::Gate::EnforcedDeny);
        assert_eq!(ws.recorded(), ["requested", "denied"]);
    }

    #[test]
    fn a_persons_denial_a_blocking_runtime_was_sent_writes_a_refusal_run() {
        // #210.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate_on(Duration::from_secs(60), true);

        std::thread::scope(|scope| {
            let hook = scope.spawn(|| call_the_hook(&gate, ASKED));
            let pressed = ws.press(&ws.held(), deny());
            assert_eq!(hook.join().unwrap()["exit_code"], 2);
            assert_eq!(pressed.join().unwrap()["result"], "denied");
        });

        let runs = ws.runs(1);
        assert_eq!(runs.len(), 1, "the ledger's half of the refusal: {runs:?}");
        assert_eq!(runs[0].run.gate, block_engine::run::Gate::EnforcedDeny);
        assert_eq!(runs[0].run.intent, ASKED);
        assert_eq!(ws.recorded(), ["requested", "held", "denied"]);
    }

    /// #918: a rule's refusal is in the ledger with who refused and why, whether or not the
    /// agent's adapter reports delivery, as it is when the rule came before the question.
    #[test]
    fn an_approval_a_rule_refuses_is_sealed_as_the_rules_refusal() {
        let no_rm = || {
            let program = "rm".into();
            PolicyRule::new("No deletions", Pattern::Program { program }, Effect::Deny)
        };
        let sealed = |ws: &Workspace| {
            ws.runs(1);
            let runs = tervin_app::ledger::recent(&ws.state.store, 10).unwrap();
            assert_eq!(runs.len(), 1, "{runs:?}");
            assert_eq!(runs[0].run.run.gate, block_engine::run::Gate::EnforcedDeny);
            let said = runs[0].refusal.as_ref().expect("who refused it, and why");
            assert!(said.detail.contains("“No deletions”"), "{said:?}");
            assert_eq!(ws.recorded(), ["requested", "held", "denied"]);
        };

        let ws = Workspace::open();
        let mut asked = ws.ask(ASKED, None);
        let request = ws.held();
        ws.state.rules.add_rule(no_rm());
        let pressed = ws.press(&request, approve());
        let told = ws.answer(&mut asked, AT_ONCE);
        assert!(
            matches!(&told, Some(ArbiterDecision::Deny { reason, .. }) if reason.contains("“No deletions”")),
            "{told:?}"
        );
        assert_eq!(pressed.join().unwrap()["result"], "denied");
        sealed(&ws);
        drop(ws);

        let ws = Workspace::open();
        let (gate, _dir) = ws.gate_on(Duration::from_secs(60), true);
        std::thread::scope(|scope| {
            let hook = scope.spawn(|| call_the_hook(&gate, ASKED));
            let request = ws.held();
            ws.state.rules.add_rule(no_rm());
            let pressed = ws.press(&request, approve());
            assert_eq!(hook.join().unwrap()["exit_code"], 2);
            assert_eq!(pressed.join().unwrap()["result"], "denied");
        });
        sealed(&ws);
    }

    #[test]
    fn a_persons_denial_its_hook_did_not_pass_on_writes_no_refusal_run() {
        // #210, and #236's question for it.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        std::thread::scope(|scope| {
            let hook = scope.spawn(|| ask_the_hook(&gate, ASKED));
            let pressed = ws.press(&ws.held(), deny());
            drop(hook.join().unwrap());
            assert_eq!(pressed.join().unwrap()["result"], "denied");
        });

        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "denied", "undelivered"]
        );
        assert!(ws.state.store.recent_runs(10).unwrap().is_empty());
    }

    /// Hold `ASKED` for a hook that reports what became of a refusal, press `pressed` if given,
    /// then drop the wait as a hook's hang-up does. The report is the caller's to send or drop.
    fn hang_up_while_held(
        ws: &Workspace,
        pressed: Option<(ApprovalOutcome, &str)>,
    ) -> tokio::sync::oneshot::Sender<agent_runtime::runtime::Delivery> {
        hang_up_while_held_reporting(ws, pressed, true)
    }

    /// [`hang_up_while_held`], for an adapter that reports delivery or one that does not.
    fn hang_up_while_held_reporting(
        ws: &Workspace,
        pressed: Option<(ApprovalOutcome, &str)>,
        reporting: bool,
    ) -> tokio::sync::oneshot::Sender<agent_runtime::runtime::Delivery> {
        let arbiter = ws.state.arbiter().expect("no arbiter");
        let (thread, input) = (ws.thread.clone(), serde_json::json!({ "command": ASKED }));
        let (report, delivered) = tokio::sync::oneshot::channel();
        ws.runtime.block_on(async {
            let request = ArbiterRequest {
                thread_id: &thread,
                runtime_id: "claude-code",
                tool_name: "Bash",
                input: &input,
                files: &[],
                cwd: "/tmp",
                wait: Some(Duration::from_secs(60)),
                answering: tervin_core::Answering::Policy,
                call_id: None,
            };
            let mut asked = if reporting {
                arbiter.decide_reporting(request, delivered)
            } else {
                arbiter.decide(request)
            };
            // Driven until it is held: it first looks for a circuit-breaker session elsewhere.
            let holding = async {
                while ws.state.rules.pending_requests().is_empty() {
                    tokio::time::sleep(Duration::from_millis(5)).await;
                }
            };
            tokio::select! {
                _ = asked.as_mut() => panic!("answered with nobody asked"),
                () = holding => {}
                () = tokio::time::sleep(Duration::from_secs(10)) => panic!("nothing was held"),
            }
            let held = ws.held();
            if let Some((outcome, result)) = pressed {
                assert_eq!(ws.press(&held, outcome).join().unwrap()["result"], result);
            }
            drop(asked);
        });
        report
    }

    #[test]
    fn a_persons_denial_sent_as_its_hook_hung_up_is_kept_with_its_delivery() {
        // #650: the denial is in the hold's receiver when the hook's hang-up drops the wait.
        let ws = Workspace::open();
        drop(hang_up_while_held(&ws, Some((deny(), "denied"))));

        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "denied", "undelivered"]
        );
        assert!(ws.state.store.recent_runs(10).unwrap().is_empty());
    }

    #[test]
    fn an_approval_sent_as_a_wait_that_reports_nothing_was_dropped_is_not_heard() {
        // Review of #687: an adapter that does not report delivery owes nothing to settle, and
        // its dropped wait is still the only word that the agent did not hear the approval.
        let ws = Workspace::open();
        drop(hang_up_while_held_reporting(
            &ws,
            Some((approve(), "approved")),
            false,
        ));

        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "approved", "undelivered"]
        );
    }

    #[test]
    fn a_persons_approval_sent_as_its_hook_hung_up_is_kept_and_not_heard() {
        // #660: the person was told `approved`, so nothing says nobody answered; and #500: the
        // hook had gone before it wrote the answer, so the agent did not hear it.
        let ws = Workspace::open();
        drop(hang_up_while_held(&ws, Some((approve(), "approved"))));

        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "approved", "undelivered"]
        );
        assert!(ws.state.store.recent_runs(10).unwrap().is_empty());
    }

    /// Hold `ASKED` through the hook, approve it, and hand back the hook's reply and socket.
    fn approved_through_the_hook(
        ws: &Workspace,
        gate: &HookGate,
    ) -> (serde_json::Value, UnixStream) {
        approved_through_the_hook_as(ws, gate, approve())
    }

    fn approved_through_the_hook_as(
        ws: &Workspace,
        gate: &HookGate,
        approval: ApprovalOutcome,
    ) -> (serde_json::Value, UnixStream) {
        std::thread::scope(|scope| {
            let asking = scope.spawn(|| ask_the_hook(gate, ASKED));
            let held = ws.held();
            assert_eq!(
                ws.press(&held, approval).join().unwrap()["result"],
                "approved"
            );
            asking.join().unwrap()
        })
    }

    fn approve_for_the_task(ws: &Workspace) -> ApprovalOutcome {
        ApprovalOutcome::Approve {
            scope: ApprovalScope::Task {
                thread_id: ws.thread.clone(),
            },
        }
    }

    /// `ASKED` again, held briefly: what the rules then say of it.
    fn asked_again(ws: &Workspace) -> Option<ArbiterDecision> {
        let mut again = ws.ask(ASKED, Some(Duration::from_millis(300)));
        ws.answer(&mut again, AT_ONCE)
    }

    #[test]
    fn a_task_grant_its_hook_did_not_pass_on_is_not_in_force() {
        // #687: the agent never heard the approval, so it granted nothing standing.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (_, gone) = approved_through_the_hook_as(&ws, &gate, approve_for_the_task(&ws));
        drop(gone);
        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "approved", "undelivered"]
        );

        let again = asked_again(&ws);
        assert!(
            matches!(again, Some(ArbiterDecision::Unanswered { .. })),
            "{again:?}"
        );
    }

    #[test]
    fn a_task_grant_its_hook_passed_on_is_in_force() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (_, mut stream) = approved_through_the_hook_as(&ws, &gate, approve_for_the_task(&ws));
        writeln!(stream, "{DELIVERED}").unwrap();
        drop(stream);
        std::thread::sleep(Duration::from_millis(300));

        let again = asked_again(&ws);
        assert!(matches!(again, Some(ArbiterDecision::Allow)), "{again:?}");
    }

    #[test]
    fn an_approval_still_being_recorded_as_tervin_quits_is_recorded_undelivered() {
        // Review of #688: the quit found nothing owed, and the approval's job then woke a hook
        // that said nothing before Tervin was gone.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));
        let held = ws.hold_the_database();

        std::thread::scope(|scope| {
            let asking = scope.spawn(|| ask_the_hook(&gate, ASKED));
            let pressed = ws.press(&ws.held(), approve());
            std::thread::sleep(Duration::from_millis(300));
            let quitting = scope.spawn(|| ws.state.close_recorder(Duration::from_secs(20)));
            std::thread::sleep(Duration::from_millis(300));
            drop(held);
            let (_, _quiet) = asking.join().unwrap();
            assert_eq!(pressed.join().unwrap()["result"], "approved");
            assert!(quitting.join().unwrap());
        });

        let mut rows: Vec<String> = ws
            .state
            .store
            .recent_audit(100)
            .unwrap()
            .into_iter()
            .map(|row| row.decision.unwrap_or(row.phase))
            .collect();
        rows.reverse();
        assert_eq!(rows, ["requested", "held", "approved", "undelivered"]);
    }

    #[test]
    fn an_approval_its_hook_had_not_passed_on_at_quit_is_recorded_undelivered() {
        // #688: the hook read the approval and had neither said so nor hung up.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (_, _quiet) = approved_through_the_hook(&ws, &gate);
        assert!(ws.state.close_recorder(Duration::from_secs(10)));

        let mut rows: Vec<String> = ws
            .state
            .store
            .recent_audit(100)
            .unwrap()
            .into_iter()
            .map(|row| row.decision.unwrap_or(row.phase))
            .collect();
        rows.reverse();
        assert_eq!(rows, ["requested", "held", "approved", "undelivered"]);
    }

    #[test]
    fn a_persons_approval_its_hook_did_not_pass_on_is_recorded_undelivered() {
        // #500: the answer was sent in-process, and the hook's client went before taking it on.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (reply, gone) = approved_through_the_hook(&ws, &gate);
        drop(gone);

        assert_eq!(reply["exit_code"], 0, "{reply}");
        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "approved", "undelivered"]
        );
    }

    #[test]
    fn a_hook_slow_to_say_it_took_an_approval_on_holds_up_no_other_record() {
        // A Block that ends meanwhile waits for the recorder to settle before it files its Run.
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (_, _quiet) = approved_through_the_hook(&ws, &gate);

        assert!(ws.state.recorder.settle(Duration::from_secs(1)));
    }

    #[test]
    fn a_persons_approval_its_hook_passed_on_is_the_last_word() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let (_, mut stream) = approved_through_the_hook(&ws, &gate);
        writeln!(stream, "{DELIVERED}").unwrap();
        drop(stream);

        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(ws.recorded(), ["requested", "held", "approved"]);
    }

    #[test]
    fn a_hold_its_hook_hung_up_on_is_not_sealed_as_a_refusal() {
        // #660: a runtime that lets the call run once its hook gives up was stopped by nothing.
        let ws = Workspace::open();
        drop(hang_up_while_held(&ws, None));

        assert_eq!(
            ws.recorded_to("undelivered"),
            ["requested", "held", "unanswered", "undelivered"]
        );
        assert!(ws.state.store.recent_runs(10).unwrap().is_empty());
    }

    #[test]
    fn a_hold_its_hook_hung_up_on_is_sealed_where_the_runtime_blocks_a_failed_hook() {
        let ws = Workspace::open();
        let report = hang_up_while_held(&ws, None);
        report
            .send(agent_runtime::runtime::Delivery::Stopped)
            .unwrap();

        let runs = ws.runs(1);
        assert_eq!(runs.len(), 1, "{runs:?}");
        assert_eq!(
            runs[0].run.gate,
            block_engine::run::Gate::EnforcedUnanswered
        );
        assert_eq!(ws.recorded(), ["requested", "held", "unanswered"]);
    }

    #[test]
    fn an_expired_hold_reaches_its_hook_while_another_process_holds_the_database() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_millis(300));
        let held = ws.hold_the_database();

        let reply = call_the_hook(&gate, ASKED);

        assert_eq!(reply["exit_code"], 2, "{reply}");
        drop(held);
        // #660: passed on to a runtime that does not say what it did with it.
        assert_eq!(
            ws.recorded_to("delivered"),
            ["requested", "held", "unanswered", "delivered"]
        );
        assert!(ws.state.store.recent_runs(10).unwrap().is_empty());
    }

    #[test]
    fn a_persons_denial_reaches_its_hook_while_another_process_holds_the_database() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));
        let held = ws.hold_the_database();

        let reply = std::thread::scope(|scope| {
            let hook = scope.spawn(|| call_the_hook(&gate, ASKED));
            let pressed = ws.press(&ws.held(), deny());
            let reply = hook.join().unwrap();
            drop(held);
            assert_eq!(pressed.join().unwrap()["result"], "denied");
            reply
        });

        assert_eq!(reply["exit_code"], 2, "{reply}");
        assert!(
            reply.to_string().contains("Not on this machine."),
            "{reply}"
        );
        assert_eq!(
            ws.recorded_to("delivered"),
            ["requested", "held", "denied", "delivered"]
        );
    }

    #[test]
    fn calls_waiting_to_record_an_allow_do_not_keep_a_denial_from_its_hook() {
        let ws = Workspace::open();
        let (gate, _dir) = ws.gate(Duration::from_secs(60));

        let reply = std::thread::scope(|scope| {
            let hook = scope.spawn(|| call_the_hook(&gate, ASKED));
            let request = ws.held();
            let held = ws.hold_the_database();
            // More than the runtime has workers.
            let allowed: Vec<_> = (0..3).map(|_| ws.ask(ALLOWED, None)).collect();
            std::thread::sleep(Duration::from_millis(200));
            let pressed = ws.press(&request, deny());
            let reply = hook.join().unwrap();
            drop(held);
            pressed.join().unwrap();
            for call in allowed {
                assert!(matches!(
                    ws.runtime.block_on(call).unwrap(),
                    ArbiterDecision::Allow
                ));
            }
            reply
        });

        assert_eq!(reply["exit_code"], 2, "{reply}");
    }

    #[test]
    fn an_approval_reaches_its_agent_only_after_its_row_was_attempted() {
        let ws = Workspace::open();
        let held = ws.hold_the_database();
        let mut asked = ws.ask(ASKED, None);
        let pressed = ws.press(&ws.held(), approve());

        let early = ws.answer(&mut asked, Duration::from_secs(1));
        assert!(
            early.is_none(),
            "answered before it was recorded: {early:?}"
        );

        drop(held);
        let answer = ws.answer(&mut asked, Duration::from_secs(30));
        assert!(matches!(answer, Some(ArbiterDecision::Allow)), "{answer:?}");
        assert_eq!(pressed.join().unwrap()["result"], "approved");
        assert_eq!(ws.recorded(), ["requested", "held", "approved"]);
    }

    #[test]
    fn a_rules_allow_reaches_its_agent_only_after_its_row_was_attempted() {
        let ws = Workspace::open();
        let held = ws.hold_the_database();
        let mut asked = ws.ask(ALLOWED, None);

        let early = ws.answer(&mut asked, Duration::from_secs(1));
        assert!(
            early.is_none(),
            "answered before it was recorded: {early:?}"
        );

        drop(held);
        let answer = ws.answer(&mut asked, Duration::from_secs(30));
        assert!(matches!(answer, Some(ArbiterDecision::Allow)), "{answer:?}");
        assert_eq!(ws.recorded(), ["requested", "allowed"]);
    }

    #[test]
    fn an_approval_that_lost_to_the_end_of_its_hold_is_not_the_last_word() {
        // #439: the agent was told nobody answered, so that is what the log ends on.
        let ws = Workspace::open();
        let mut asked = ws.ask(ASKED, Some(Duration::from_secs(1)));
        let request = ws.held();
        assert!(ws.state.recorder.settle(Duration::from_secs(10)));
        let held = ws.hold_the_database();
        let pressed = ws.press(&request, approve());

        let answer = ws.answer(&mut asked, AT_ONCE);
        let Some(ArbiterDecision::Unanswered { reason }) = answer else {
            panic!("{answer:?}")
        };
        // #501: the answer took the request, so the agent is not sent to answer it again.
        assert!(!reason.contains("still waiting"), "{reason}");
        drop(held);
        assert_eq!(pressed.join().unwrap()["result"], "undelivered");
        // And that the approval was not heard (#500), in its own job, which a quit waits for (#688).
        assert_eq!(
            ws.recorded(),
            ["requested", "held", "approved", "undelivered", "unanswered"]
        );
        // #688: the late approval's `undelivered` is about the approval, not the refusal.
        assert_eq!(
            ws.state.store.gate_of_call(&ws.thread, CALL).unwrap(),
            Some(block_engine::run::Gate::EnforcedUnanswered)
        );
    }

    /// Make every `decided` row fail at once, as a full disk does.
    fn refuse_decided_rows() {
        rusqlite::Connection::open(tervin_core::paths::workspace_db())
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER full BEFORE INSERT ON audit WHEN NEW.phase = 'decided'
                 BEGIN SELECT RAISE(ABORT, 'no room'); END",
            )
            .unwrap();
    }

    #[test]
    fn an_allow_sqlite_will_not_take_is_kept_to_be_shown_and_refused() {
        // #441 kept it to be shown; #587: Tervin does not let an agent act on its own allow
        // when the Ledger cannot show it.
        let ws = Workspace::open();
        refuse_decided_rows();
        let mut asked = ws.ask(ALLOWED, None);

        let answer = ws.answer(&mut asked, Duration::from_secs(10));
        match answer {
            Some(ArbiterDecision::Deny { reason, .. }) => {
                assert!(
                    reason.contains("audit log") && reason.contains("no room"),
                    "{reason}"
                )
            }
            other => panic!("an unrecorded allow went ahead: {other:?}"),
        }
        assert_eq!(ws.recorded(), ["requested"]);
        let unrecorded = ws.state.recorder.rows().unrecorded();
        assert_eq!(unrecorded.len(), 1, "{unrecorded:?}");
        assert_eq!(unrecorded[0].decision.as_deref(), Some("allowed"));
        assert_eq!(unrecorded[0].action, ALLOWED);
        let why = unrecorded[0].unrecorded.as_deref().unwrap();
        assert!(why.contains("no room"), "{why}");
    }

    #[test]
    fn a_persons_approval_sqlite_will_not_take_stands_and_says_so() {
        // #587: the person decided, so it stands, and the answer they read tells them.
        let ws = Workspace::open();
        let mut asked = ws.ask(ASKED, Some(Duration::from_secs(30)));
        let request = ws.held();
        assert!(ws.state.recorder.settle(Duration::from_secs(10)));
        refuse_decided_rows();

        let pressed = ws.press(&request, approve()).join().unwrap();
        assert_eq!(pressed["result"], "approved", "{pressed}");
        let notice = pressed["notice"].as_str().expect("the person was not told");
        assert!(
            notice.contains("audit log") && notice.contains("no room"),
            "{notice}"
        );
        let answer = ws.answer(&mut asked, AT_ONCE);
        assert!(matches!(answer, Some(ArbiterDecision::Allow)), "{answer:?}");
    }

    #[test]
    fn an_approval_the_agent_did_not_hear_is_not_said_to_stand_when_sqlite_will_not_take_it() {
        // #500, #501: it put nothing in force and reached nobody, so nothing of it stood.
        let ws = Workspace::open();
        let mut asked = ws.ask(ASKED, Some(Duration::from_millis(300)));
        let request = ws.held();
        let answer = ws.answer(&mut asked, AT_ONCE);
        assert!(
            matches!(answer, Some(ArbiterDecision::Unanswered { .. })),
            "{answer:?}"
        );
        assert!(ws.state.recorder.settle(Duration::from_secs(10)));
        refuse_decided_rows();

        let pressed = ws.press(&request, approve()).join().unwrap();
        assert_eq!(pressed["result"], "undelivered", "{pressed}");
        assert!(pressed["notice"].is_null(), "{pressed}");
    }
}

mod a_worker_held_elsewhere {
    use super::*;

    #[test]
    fn a_denial_is_heard_in_time_while_a_settings_write_waits_for_the_database() {
        // #499, part 1.
        let ws = Workspace::open();
        let held = ws.hold_the_database();
        let retention = ws
            .runtime
            .spawn(tervin_app::commands::set_history_retention(
                Arc::clone(&ws.state),
                30,
            ));
        std::thread::sleep(Duration::from_millis(100));
        let mut asked = ws.ask(REFUSED, None);
        // By the clock on the wall: the runtime's own timer is driven by the worker in question.
        let asked_at = Instant::now();
        let answer = ws.answer(&mut asked, AT_ONCE);
        assert!(
            matches!(answer, Some(ArbiterDecision::Deny { .. })),
            "{answer:?}"
        );
        assert!(
            asked_at.elapsed() < AT_ONCE,
            "heard after {:?}",
            asked_at.elapsed()
        );
        drop(held);
        let _ = ws.runtime.block_on(retention);
    }
}
