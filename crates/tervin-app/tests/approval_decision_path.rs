//! One decision path for a permission, reachable without a webview.
//!
//! Slice 18.0. Spec 18 wants a permission answered from a notification banner and from a
//! menu bar extra, and its constraint is a sentence rather than a feature: an approval
//! answered from a banner must be *the same decision path* as the in-app sheet — same
//! Rules classification, same audit entry, same `enforceable` flag. Until this slice
//! there was no such path. `rules_resolve` is a `#[tauri::command]` taking a
//! `State<'_, Arc<AppState>>`, and a `State` only exists inside a webview call, so the
//! only way to answer an approval from AppKit would have been to write the decision
//! again somewhere else — a second set of audit rows and a second chance to disagree
//! with the sheet about what a denial means.
//!
//! So these drive the real thing. A real `AppState` with the real SQLite database under
//! a redirected `HOME`, the real `RulesEngine` classifying a real command line, and the
//! real body of the `rules_resolve` command. The assertion is not "a function was
//! called": it is that the rows sitting in the `audit` table afterwards are the rows the
//! sheet's own call leaves — actor, phase, verdict, authority, scope label, and the
//! serialised `RiskAssessment` — because that table is the whole of what makes a
//! decision reviewable later.
//!
//! Slice 18.1c added the first surface that uses the seam: the notification banner.
//! Everything from `answer_from_banner` down is here too, and the claim it makes is the
//! one spec 18 states as a sentence — an approval answered from a banner leaves the row
//! the sheet leaves, for the same request and the same decision. That is asserted by
//! answering one request with the sheet's own wire payload and another with the button,
//! and comparing the two rows field by field.
//!
//! What is *not* asserted here, said plainly rather than implied: nothing in this file
//! posts a notification or draws a menu bar item, and nothing here presses a button on a
//! real banner. A process with no application bundle has no notification centre, so the
//! delegate that would call [`answer_from_banner`] cannot run in a test binary at all,
//! and nobody has pressed one by hand. What is asserted is everything from the
//! action identifier inwards, which is where a decision is made.

mod throwaway_home;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use block_engine::AuditRecord;
use rules_engine::{
    ActionContext, ActionKind, ApprovalOutcome, ApprovalRequest, ApprovalScope, Decision, Effect,
    Pattern, PolicyRule, ResolveResult,
};
use tervin_app::commands::{answer_from_banner, pending_request, resolve_request, BannerAnswer};
use tervin_app::macos::notify::approval;
use tervin_app::macos::touch_id::{self, Verdict};
use tervin_app::state::AppState;
use tervin_app::work;
use tervin_core::RiskLevel;

/// One test at a time.
///
/// `HOME` is process-wide, and it is what points `tervin_core::paths` at a temporary
/// data directory instead of the developer's own — without which building `AppState`
/// would open the real workspace database and write real audit rows into it. Same
/// reason, same shape, as `system_color_scheme.rs`.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it. The next
    // test sets `HOME` itself before touching anything, so there is no state to have
    // been corrupted.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// A workspace with a real database in it, under a home of its own.
struct Workspace {
    /// Held for the test's lifetime: dropping it removes the temporary data directory,
    /// and `HOME` still names it until then.
    _home: crate::throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    /// The directory commands are classified as running in.
    ///
    /// The temporary home rather than the repository, because `classify` reads the cwd:
    /// `rm -rf` aimed at the working directory itself is the catastrophic case, and a
    /// test whose classification depended on where `cargo test` was run from would be
    /// asserting about the machine.
    cwd: String,
}

impl Workspace {
    fn open() -> Self {
        let home = crate::throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        let cwd = home.path().display().to_string();

        Self {
            _home: home,
            state,
            cwd,
        }
    }

    /// Put a command to the real rules engine and return the request it held.
    ///
    /// `ActionContext::user` is what the renderer's own route builds, so `interceptable`
    /// here is the value the sheet would draw rather than one written by the test. Stood
    /// in the cwd as the window's project, as `evaluate_action` stands it in the window's
    /// ground, because "this workspace" is offered only for a request placed in one.
    fn hold(&self, command: &str) -> ApprovalRequest {
        let ctx =
            ActionContext::user(self.cwd.clone()).standing_in(None, Some(self.cwd.clone()), None);
        match self
            .state
            .rules
            .evaluate(command, ActionKind::Command, &ctx)
        {
            Decision::RequireApproval { request } => *request,
            other => panic!("`{command}` was not held for approval: {other:?}"),
        }
    }

    /// Put a command to the engine as an agent's runtime that Tervin cannot pre-empt.
    ///
    /// The other half of the `interceptable` split, and the only way to reach it: the
    /// flag comes from the `ActionContext`, so a request Tervin could merely observe has
    /// to be asked for as one. This is what an adapter builds when the runtime decides
    /// its own permissions and tells Tervin afterwards.
    fn hold_observed(&self, command: &str) -> ApprovalRequest {
        let ctx = ActionContext::agent(
            "gemini-acp",
            self.cwd.clone(),
            tervin_core::ThreadId::from_external("thr_observed"),
            false,
            rules_engine::Terms::default(),
        );
        match self
            .state
            .rules
            .evaluate(command, ActionKind::Command, &ctx)
        {
            Decision::RequireApproval { request } => *request,
            other => panic!("`{command}` was not held for approval: {other:?}"),
        }
    }

    /// Every decision row the audit table holds for one action.
    ///
    /// Read back through `Store::recent_audit`, which is what the Audit surface reads:
    /// a row asserted through anything else would be a row nobody can see.
    fn decisions(&self, action: &str) -> Vec<block_engine::AuditRecord> {
        self.state
            .store
            .recent_audit(1000)
            .expect("could not read the audit table")
            .into_iter()
            .filter(|row| row.phase == "decided" && row.action == action)
            .collect()
    }

    /// The decision row that was written most recently for one action.
    ///
    /// `recent_audit` orders newest first, so this is the row the call just before it
    /// left behind — which is how two decisions on the same command line are told apart
    /// without inventing a second command whose classification would differ.
    fn newest_decision(&self, action: &str) -> AuditRecord {
        self.decisions(action)
            .into_iter()
            .next()
            .unwrap_or_else(|| panic!("nothing was recorded as decided for `{action}`"))
    }
}

/// Recursive deletion of a build directory: `High`, destructive, and not the cwd.
///
/// A real command line rather than a synthesised request, because the thing under test
/// includes the classifier's answer travelling intact into the audit row.
const DESTRUCTIVE: &str = "rm -rf build/";

/// Privilege escalation: `Critical`, which is the level 18.4b's Touch ID gate reads.
const ELEVATED: &str = "sudo launchctl unload /Library/LaunchDaemons/com.example.plist";

/// Exactly what the sheet's Deny button sends. See `ApprovalSheet.tsx`.
const SHEET_DENY_REASON: &str = "Denied by the user.";

/// A command an ordinary policy rule would hold, and the classifier would not.
///
/// `Moderate` at worst — it writes files under the working tree and Git can recover from
/// it — so it reaches an approval only because a rule asked, which is the case
/// slice 18.4b's gate has to stay out of.
const ORDINARY: &str = "npm install left-pad";

/// What macOS says when a prompt is answered no, in the shape a `Verdict::Refused`
/// carries it.
const SENSOR_SAID_NO: &str = "Canceled by user.";

/// What macOS says when there is nothing to ask with.
const NO_BIOMETRICS: &str = "No identities are enrolled.";

/// Named after the file so `cargo test -p tervin-app -- approval_decision_path` reaches
/// these, the way `completion_notice.rs` wraps its own test in `mod completion`.
/// Cargo's filter matches test *paths*, not file names, so without the module that
/// command filters all six out and reports a green run of nothing.
mod approval_decision_path {
    use super::*;

    #[test]
    fn a_once_only_request_refuses_a_wider_answer_and_stays_waiting() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let ctx = ActionContext::user(ws.cwd.clone());
        let request = match ws.state.rules.evaluate_with(
            ORDINARY,
            ActionKind::Command,
            &ctx,
            tervin_core::Answering::HumanOnce,
        ) {
            Decision::RequireApproval { request } => *request,
            other => panic!("a person was demanded and not asked: {other:?}"),
        };

        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Workspace,
            },
            "user",
        );
        assert_eq!(answer["result"], "once_only", "{answer}");
        assert!(answer["command"].is_null(), "nothing may run: {answer}");
        assert!(ws.decisions(ORDINARY).is_empty(), "no decision was taken");
        assert!(
            pending_request(&ws.state, &request.id).is_some(),
            "the request must still be waiting"
        );
        assert_eq!(
            tervin_app::commands::not_decided(&answer),
            Some(tervin_app::commands::ONCE_ONLY_NOTICE)
        );

        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            "user",
        );
        assert_eq!(answer["result"], "approved", "{answer}");
        assert_eq!(ws.decisions(ORDINARY).len(), 1);
    }

    #[test]
    fn an_approval_answered_without_a_webview_writes_the_row_the_sheet_writes() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        // The call a notification action handler would make: an id, an outcome, and no
        // window anywhere in the signature.
        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            "user",
        );

        assert_eq!(answer["result"], "approved", "{answer}");
        // The command comes back so the caller can run it — the same field the renderer
        // reads to decide what to put at the prompt.
        assert_eq!(answer["command"], DESTRUCTIVE, "{answer}");

        let rows = ws.decisions(DESTRUCTIVE);
        assert_eq!(rows.len(), 1, "one decision, {} rows: {rows:?}", rows.len());
        let row = &rows[0];

        // The whole row, field by field. Anything less would let a caller outside the sheet
        // write a decision that is present but not reviewable — an entry with no verdict, or
        // one attributed to Tervin rather than to the person who made it.
        assert_eq!(
            row.actor, "user",
            "a decision the user took was attributed elsewhere: {row:?}"
        );
        assert_eq!(row.decision.as_deref(), Some("approved"), "{row:?}");
        assert_eq!(row.authority.as_deref(), Some("tervin"), "{row:?}");
        assert_eq!(
            row.scope.as_deref(),
            Some(ApprovalScope::Once.label()),
            "the scope of an approval is how far it reaches; a row without it says the user \
             agreed to something but not to how much of it: {row:?}"
        );
        assert!(
            row.thread_id.is_none(),
            "a command typed by the user was recorded against a Thread: {row:?}"
        );

        // The classification, verbatim rather than summarised. This is the field that makes
        // the row answerable a week later: without it the entry says a command was approved
        // and not what Tervin had said about it at the time.
        let risk = row
            .risk
            .as_deref()
            .expect("the assessment was not recorded");
        assert_eq!(
            risk,
            serde_json::to_string(&request.risk).expect("the assessment did not serialise"),
            "the recorded assessment is not the one the user was shown"
        );
        let recorded: tervin_core::RiskAssessment =
            serde_json::from_str(risk).expect("the recorded assessment does not parse");
        assert_eq!(recorded.level, RiskLevel::High, "{recorded:?}");
        assert!(
            !recorded.reasons.is_empty(),
            "a High assessment recorded with nothing said about why: {recorded:?}"
        );
        // The honesty flag, carried into the record rather than re-derived by the caller. A
        // banner offering "Approve" for something Tervin could only observe is exactly the
        // failure the spec names, and this is where a divergence would first show.
        assert_eq!(
            recorded.enforceable, request.interceptable,
            "the row disagrees with the request about whether the gate was real: {recorded:?}"
        );
    }

    #[test]
    fn a_denial_answered_without_a_webview_records_the_reason_and_grants_nothing() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(ELEVATED);
        assert_eq!(
            request.risk.level,
            RiskLevel::Critical,
            "the fixture stopped being the case this test is about: {:?}",
            request.risk
        );

        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Deny {
                reason: Some(SHEET_DENY_REASON.to_string()),
            },
            "user",
        );

        assert_eq!(answer["result"], "denied", "{answer}");
        // Nothing to run, and the field is null rather than absent: a caller that read a
        // command out of a denial would run what was just refused.
        assert!(answer["command"].is_null(), "{answer}");

        let rows = ws.decisions(ELEVATED);
        assert_eq!(rows.len(), 1, "one decision, {} rows: {rows:?}", rows.len());
        let row = &rows[0];
        assert_eq!(row.actor, "user", "{row:?}");
        assert_eq!(row.decision.as_deref(), Some("denied"), "{row:?}");
        assert_eq!(row.authority.as_deref(), Some("tervin"), "{row:?}");
        assert_eq!(
            row.detail.as_deref(),
            Some(SHEET_DENY_REASON),
            "a refusal with no reason recorded: {row:?}"
        );
        // No scope on a denial, deliberately: a scope is the reach of an approval, and a
        // row carrying one for a refusal would read as a standing grant.
        assert_eq!(row.scope, None, "{row:?}");

        // And the denial left nothing behind that would let the same command through next
        // time. Re-evaluated through the real engine, because a grant is only observable in
        // what the engine decides afterwards.
        let ctx = ActionContext::user(ws.cwd.clone());
        assert!(
            matches!(
                ws.state.rules.evaluate(ELEVATED, ActionKind::Command, &ctx),
                Decision::RequireApproval { .. }
            ),
            "a denied command was allowed the second time it was asked about"
        );
    }

    #[test]
    fn a_decision_records_the_actor_that_took_it_in_both_audit_rows() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        // The actor a socket answer is filed under, built by the frame the socket uses, so
        // the typographic quotes are the ones `ActionContext::external` writes.
        let actor = ActionContext::external("telegram-bridge", ws.cwd.clone()).actor;
        assert_eq!(actor, "external tool \u{201c}telegram-bridge\u{201d}");

        let approved = ws.hold(DESTRUCTIVE);
        let answer = resolve_request(
            &ws.state,
            approved.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            &actor,
        );
        assert_eq!(answer["result"], "approved", "{answer}");
        let row = ws.newest_decision(DESTRUCTIVE);
        assert_eq!(row.decision.as_deref(), Some("approved"), "{row:?}");
        assert_eq!(row.actor, actor, "{row:?}");

        let denied = ws.hold(ELEVATED);
        let answer = resolve_request(
            &ws.state,
            denied.id.as_str(),
            ApprovalOutcome::Deny {
                reason: Some("Refused from outside.".to_string()),
            },
            &actor,
        );
        assert_eq!(answer["result"], "denied", "{answer}");
        let row = ws.newest_decision(ELEVATED);
        assert_eq!(row.decision.as_deref(), Some("denied"), "{row:?}");
        assert_eq!(row.actor, actor, "{row:?}");
    }

    #[test]
    fn a_request_can_be_read_before_it_is_answered_and_is_gone_once_it_has_been() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        // What a banner or a menu bar row needs before it can draw anything: whether the
        // gate is real, which decides "Approve" against "Acknowledge", and how bad the
        // action is, which is what 18.4b would put behind a biometric prompt.
        let seen =
            pending_request(&ws.state, &request.id).expect("a held request was not readable");
        assert_eq!(seen.action, DESTRUCTIVE, "{seen:?}");
        assert_eq!(seen.interceptable, request.interceptable, "{seen:?}");
        assert_eq!(seen.risk.level, RiskLevel::High, "{seen:?}");
        assert!(
            !seen.available_scopes.is_empty(),
            "a request offering no scope cannot be answered at all: {seen:?}"
        );

        resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            "user",
        );

        // The case a banner sitting on a lock screen actually hits: the decision was taken
        // in the app while the notification was still on screen. `None` is how it finds out,
        // and it is the difference between a stale banner and a second decision.
        assert!(
            pending_request(&ws.state, &request.id).is_none(),
            "a resolved request is still being offered for decision"
        );
    }

    #[test]
    fn a_decision_taken_twice_is_recorded_once() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        // Two surfaces, one request: the sheet is open and the banner is on screen, and both
        // are answerable. Whichever loses the race must not add a second row — an audit that
        // says a command was approved twice describes something that never happened.
        resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            "user",
        );
        let second = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Deny {
                reason: Some(SHEET_DENY_REASON.to_string()),
            },
            "user",
        );

        // `unknown`, which is the engine saying it has no such request rather than an error:
        // the second surface was late, not wrong.
        assert_eq!(second["result"], "unknown", "{second}");
        assert!(second["command"].is_null(), "{second}");

        let rows = ws.decisions(DESTRUCTIVE);
        assert_eq!(
            rows.len(),
            1,
            "answering the same request twice left {} rows: {rows:?}",
            rows.len()
        );
        assert_eq!(
            rows[0].decision.as_deref(),
            Some("approved"),
            "the late answer overwrote the decision that was actually taken: {:?}",
            rows[0]
        );
    }

    #[test]
    fn an_edit_denies_the_original_on_record_and_lends_the_edited_text_nothing() {
        // Spec 037 US4.2. The original leaves the pending set, so what became of it is written
        // down before anyone is handed the edited text to put to Tervin Rules.
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::EditAndRun {
                command: ELEVATED.to_string(),
            },
            "user",
        );

        assert_eq!(answer["result"], "re_evaluate", "{answer}");
        assert_eq!(answer["command"], ELEVATED, "{answer}");
        // Read straight after the answer: the row is there by then, not on its way.
        let rows = ws.decisions(DESTRUCTIVE);
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0].decision.as_deref(), Some("denied"), "{rows:?}");
        assert_eq!(rows[0].actor, "user");
        assert_eq!(
            rows[0].detail.as_deref(),
            Some("Original request denied because the user edited the command.")
        );
        assert!(
            ws.decisions(ELEVATED).is_empty(),
            "an edit recorded a decision on text nobody has been asked about yet"
        );
        assert!(ws.state.rules.pending_requests().is_empty());

        // And the edited text goes through the real engine on its own rather than inheriting
        // anything: `sudo` is held, exactly as it would be if it had been typed.
        let ctx = ActionContext::user(ws.cwd.clone());
        let again = ws.state.rules.evaluate(ELEVATED, ActionKind::Command, &ctx);
        assert!(
            matches!(again, Decision::RequireApproval { .. }),
            "edited text inherited the original approval: {again:?}"
        );
    }

    #[test]
    fn an_edit_whose_denial_cannot_be_recorded_hands_back_nothing_to_judge() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);
        rusqlite::Connection::open(tervin_core::paths::workspace_db())
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER refuse_audit BEFORE INSERT ON audit
                 BEGIN SELECT RAISE(ABORT, 'the disk is full'); END;",
            )
            .unwrap();

        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::EditAndRun {
                command: ELEVATED.to_string(),
            },
            "user",
        );

        // The original is denied all the same, and the person is told why the edit went nowhere.
        assert_eq!(answer["result"], "denied", "{answer}");
        assert_eq!(answer["recorded"], false, "{answer}");
        assert!(answer["command"].is_null(), "{answer}");
        assert!(
            answer["notice"]
                .as_str()
                .is_some_and(|said| said.contains("the disk is full")),
            "{answer}"
        );
        assert!(ws.state.rules.pending_requests().is_empty());
    }

    #[test]
    fn an_edit_to_an_agents_request_is_refused_and_leaves_it_answerable() {
        // #153. An agent runs its own command; an edit to its request used to take the
        // request out of the pending set and release nothing, so the agent stayed held on a
        // question nobody could see any more. Now the edit decides nothing and the request
        // is still there to allow or deny.
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let ctx = ActionContext::agent(
            "gemini-acp",
            ws.cwd.clone(),
            tervin_core::ThreadId::from_external("thr_edit"),
            true,
            rules_engine::Terms::default(),
        );
        let request = match ws
            .state
            .rules
            .evaluate(DESTRUCTIVE, ActionKind::Command, &ctx)
        {
            Decision::RequireApproval { request } => *request,
            other => panic!("`{DESTRUCTIVE}` was not held for approval: {other:?}"),
        };

        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::EditAndRun {
                command: ELEVATED.to_string(),
            },
            "user",
        );

        assert_eq!(answer["result"], "once_only", "{answer}");
        assert!(answer["command"].is_null(), "{answer}");
        assert!(
            ws.decisions(DESTRUCTIVE).is_empty(),
            "an edit that was refused recorded a decision"
        );
        assert!(
            ws.state
                .rules
                .pending_requests()
                .iter()
                .any(|r| r.id == request.id),
            "the agent's request left the pending set, so nobody can answer it"
        );

        let denied = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Deny { reason: None },
            "user",
        );
        assert_eq!(denied["result"], "denied", "{denied}");
    }

    /// The seam itself, asserted rather than assumed.
    ///
    /// `resolve_request` is what 18.1 and 18.3 will call, and the reason it is worth a test
    /// of its own is that nothing in the type system stops a later change from making the
    /// command's body diverge from it — a line added to `rules_resolve` above the call would
    /// compile, and the banner would quietly stop writing what the sheet writes. This holds
    /// the shape the command depends on: the engine is consulted, and the answer is a
    /// `ResolveResult` carrying the request the user was shown.
    #[test]
    fn the_decision_path_is_the_engines_own_and_not_a_copy_of_it() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        let direct = ws.state.rules.resolve(
            &request.id,
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Workspace,
            },
        );
        let ResolveResult::Approved {
            request: decided,
            scope,
            ..
        } = direct
        else {
            panic!("the engine did not approve a request it was holding: {direct:?}");
        };
        assert_eq!(decided.id, request.id);
        assert_eq!(scope.label(), "this workspace");

        // Having taken the request out of the engine by hand, the path has nothing left to
        // resolve — which is the proof that it reads the engine's pending set rather than
        // keeping one of its own. A second store would have answered `approved` here and
        // written a row for a decision the engine knew nothing about.
        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            "user",
        );
        assert_eq!(answer["result"], "unknown", "{answer}");
        assert!(
            ws.decisions(DESTRUCTIVE).is_empty(),
            "a row was written for a request the engine was not holding"
        );
    }

    // ------------------------------------------------------ 18.1c: from the banner

    /// The response macOS delivers when a button on a banner is pressed.
    ///
    /// Built from the banner Tervin itself composed rather than from strings written
    /// here, so the category the test answers under is the one that was posted. A test
    /// that hand-wrote `"tervin.approval.gate"` would go on passing after the composer
    /// started posting under something else, and the guard in `answer_from_banner` that
    /// keeps a finished Thread's banner out of the rules engine would be untested.
    fn press(request: &ApprovalRequest, button: &str) -> approval::Response {
        let banner = approval::banner(request);
        approval::Response {
            category: banner
                .category
                .expect("an approval banner is posted under a category")
                .to_string(),
            notification: banner
                .id
                .expect("an approval banner is identified by its request"),
            action: button.to_string(),
        }
    }

    /// Every field of an audit row that makes a decision reviewable.
    ///
    /// `id` and `ts` are left out and that is the whole of what is left out: one is a
    /// row's identity and the other is when it was written, and two decisions taken a
    /// millisecond apart differ in both by construction. Everything else is the record.
    fn assert_same_row(banner: &AuditRecord, sheet: &AuditRecord, button: &str) {
        assert_eq!(
            banner.actor, sheet.actor,
            "`{button}` attributed the decision to somebody else: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.action, sheet.action,
            "`{button}` recorded a different action: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.phase, sheet.phase,
            "`{button}` recorded a different phase: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.decision, sheet.decision,
            "`{button}` recorded a different verdict: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.authority, sheet.authority,
            "`{button}` recorded a different authority: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.scope, sheet.scope,
            "`{button}` recorded a different reach: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.detail, sheet.detail,
            "`{button}` recorded a different reason: {banner:?} vs {sheet:?}"
        );
        assert_eq!(
            banner.thread_id, sheet.thread_id,
            "`{button}` recorded the decision against a different Thread: {banner:?} vs \
             {sheet:?}"
        );
        // The classification, verbatim. This is the field that makes a row answerable a
        // week later, and it carries `enforceable` — so a banner that had re-derived the
        // honesty flag instead of carrying the request's own would part company here.
        assert_eq!(
            banner.risk, sheet.risk,
            "`{button}` recorded a different assessment: {banner:?} vs {sheet:?}"
        );
    }

    /// The claim slice 18.1c exists to make.
    ///
    /// Spec 18 puts it as a sentence: an approval answered from a banner must be *the
    /// same decision path* as the in-app sheet — same Rules classification, same audit
    /// entry, same `enforceable` flag. So this answers one request the way the sheet
    /// does and another the way the banner does, and compares what the audit table
    /// holds afterwards.
    ///
    /// The sheet's half is its **wire payload**, parsed by the same serde impl
    /// `rules_resolve` parses it with. That is deliberate and it is the strongest form
    /// available from Rust: `ApprovalSheet.tsx` sends those two objects and nothing
    /// else, so a test built from a hand-made `ApprovalOutcome` would be comparing the
    /// banner against a second opinion about what the sheet sends rather than against
    /// the sheet.
    #[test]
    fn an_approval_answered_outside_the_sheet_writes_the_sheets_audit_row() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        // Deny is the one decision a banner takes since #260; Approve is given in the window.
        let (button, sheet_payload) = (
            approval::DENY,
            r#"{"outcome":"deny","reason":"Denied by the user."}"#,
        );
        {
            // Both held before either is answered. A grant left behind by the first
            // decision cannot reach the second this way, which is what makes the two
            // rows comparable rather than merely similar.
            let for_sheet = ws.hold(DESTRUCTIVE);
            let for_banner = ws.hold(DESTRUCTIVE);

            let outcome: ApprovalOutcome = serde_json::from_str(sheet_payload)
                .expect("the sheet's own payload no longer parses as an outcome");
            resolve_request(&ws.state, for_sheet.id.as_str(), outcome, "user");
            let sheet_row = ws.newest_decision(DESTRUCTIVE);

            let answered = answer_from_banner(&ws.state, &press(&for_banner, button));
            let BannerAnswer::Decided(answer) = answered else {
                panic!("`{button}` did not decide anything: {answered:?}");
            };
            let banner_row = ws.newest_decision(DESTRUCTIVE);

            assert_same_row(&banner_row, &sheet_row, button);

            // And the answer handed back is the sheet's too, which is what a caller runs
            // the approved command from — or, for a refusal, does not.
            assert_eq!(answer["result"], "denied", "{answer}");

            // The request is gone from the pending set either way. A banner that
            // answered without clearing the question would leave the sheet asking it
            // again the moment the user came back.
            assert!(
                pending_request(&ws.state, &for_banner.id).is_none(),
                "`{button}` was answered and the request is still being offered"
            );

            if button == approval::DENY {
                // Nothing to run, and the field is null rather than absent: a caller
                // that read a command out of a denial would run what was just refused.
                assert!(answer["command"].is_null(), "{answer}");
                // And nothing was left behind that lets the same command through next
                // time. Re-evaluated through the real engine, because a grant is only
                // observable in what the engine decides afterwards.
                let ctx = ActionContext::user(ws.cwd.clone());
                assert!(
                    matches!(
                        ws.state
                            .rules
                            .evaluate(DESTRUCTIVE, ActionKind::Command, &ctx),
                        Decision::RequireApproval { .. }
                    ),
                    "a command denied from the banner was allowed the next time it was \
                     asked about"
                );
            }
        }
    }

    /// The arm that matters most: putting a question down is not answering it.
    ///
    /// macOS delivers a dismissal as a response like any other, and the shape of this
    /// module makes it one line to map it onto `Deny` — which would put a decision in
    /// the audit log that nobody took, on the surface whose entire purpose is that the
    /// log says what happened. Swiping a banner away leaves the request exactly where it
    /// was, and so does an identifier from a build that is not this one.
    #[test]
    fn dismissing_a_banner_decides_nothing_and_leaves_the_request_waiting() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        for button in [
            approval::SYSTEM_DISMISS,
            // A notification left in Notification Center across an upgrade, or any
            // other identifier this build has never heard of. Not classified, so not
            // acted on — the same rule the runtime event vocabulary follows.
            "tervin.approval.approve-everything-forever",
        ] {
            let request = ws.hold(ELEVATED);
            let answered = answer_from_banner(&ws.state, &press(&request, button));
            let BannerAnswer::Ignored(why) = answered else {
                panic!("`{button}` was treated as an answer: {answered:?}");
            };
            // Said, not swallowed, and said in a sentence that tells the user where the
            // question still is. A silent non-decision on this surface is a user who
            // believes they answered.
            assert!(
                why.contains("Tervin"),
                "the reason does not say where the request still is: {why}"
            );

            assert!(
                ws.decisions(ELEVATED).is_empty(),
                "`{button}` wrote a decision row: {:?}",
                ws.decisions(ELEVATED)
            );
            assert!(
                pending_request(&ws.state, &request.id).is_some(),
                "`{button}` took the request out of the pending set without deciding it"
            );
        }
    }

    /// "Open thread" is the sheet's "Answer in the inspector", one surface further out.
    ///
    /// It moves the question to where it can be read properly and decides nothing on the
    /// way. Tapping the body of a banner is the same request in a different keystroke,
    /// and both have to leave the request pending — a notification that approved
    /// something because it was clicked would be the worst button in the product.
    #[test]
    fn opening_the_thread_from_a_banner_is_not_a_decision() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        for button in [approval::OPEN, approval::SYSTEM_DEFAULT] {
            let request = ws.hold(ELEVATED);
            let answered = answer_from_banner(&ws.state, &press(&request, button));
            assert!(
                matches!(answered, BannerAnswer::Foreground),
                "`{button}` did something other than bring the window forward: {answered:?}"
            );
            assert!(
                ws.decisions(ELEVATED).is_empty(),
                "`{button}` wrote a decision row"
            );
            assert!(
                pending_request(&ws.state, &request.id).is_some(),
                "`{button}` cleared the request it was only supposed to show"
            );
        }
    }

    /// One delegate serves every banner, and only one kind of banner is a question.
    ///
    /// A finished Thread's notification carries no category and a fresh UUID for an
    /// identifier. Nothing stops that UUID from being handed to the rules engine except
    /// the check that the category is one of Tervin's two approval categories — and
    /// without it, a build that ever posted an approval's id under a reporting banner
    /// would have a route into `resolve` from a notification nobody meant as an answer.
    #[test]
    fn a_banner_that_is_not_an_approval_never_reaches_the_rules_engine() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        // The worst-case shape on purpose: the identifier of a real pending request, and
        // the identifier of the Approve button, arriving under the category a finished
        // Thread's banner carries — which is none.
        let answered = answer_from_banner(
            &ws.state,
            &approval::Response {
                category: String::new(),
                notification: request.id.as_str().to_string(),
                action: approval::APPROVE.to_string(),
            },
        );

        assert!(
            matches!(answered, BannerAnswer::Foreground),
            "a report was read as an answer: {answered:?}"
        );
        assert!(
            ws.decisions(DESTRUCTIVE).is_empty(),
            "a notification carrying no approval category wrote a decision row"
        );
        assert!(
            pending_request(&ws.state, &request.id).is_some(),
            "a notification carrying no approval category answered a real request"
        );
    }

    /// A banner for something Tervin could not have stopped says so on the banner.
    ///
    /// The sheet has a paragraph for this — the disclosure block that says Tervin
    /// classified and recorded the action but did not gate it — and a banner has three
    /// lines. So the heading is the sheet's "Action observed" rather than "Approval
    /// required", and the body carries the sentence outright.
    #[test]
    fn a_banner_for_an_action_tervin_could_not_stop_never_offers_to_approve_it() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        let gated = ws.hold(ELEVATED);
        assert!(gated.interceptable, "{gated:?}");
        let gate_banner = approval::banner(&gated);
        assert_eq!(gate_banner.title, "Approval required");
        assert_eq!(gate_banner.category, Some(approval::CATEGORY_GATE));

        let observed = ws.hold_observed(ELEVATED);
        assert!(
            !observed.interceptable,
            "the fixture stopped being the case this test is about: {observed:?}"
        );
        let observed_banner = approval::banner(&observed);
        assert_eq!(
            observed_banner.title, "Action observed",
            "the banner claims a gate Tervin does not have"
        );
        assert_eq!(
            observed_banner.category,
            Some(approval::CATEGORY_OBSERVED),
            "an unenforceable request was posted under the gate's category"
        );
        assert!(
            observed_banner.body.contains("does not undo it"),
            "the banner does not say that answering changes nothing: {}",
            observed_banner.body
        );
        // And the gated one does not carry that sentence, which is the other half of the
        // same claim: a disclosure on every banner is a disclosure nobody reads.
        assert!(
            !gate_banner.body.contains("does not undo it"),
            "a request Tervin genuinely gates was disclosed as one it does not: {}",
            gate_banner.body
        );
    }

    /// #260: a banner showed one line of the action and its Approve released all of it.
    ///
    /// No banner is posted with an affirmative any more, so the press this answers is one on
    /// a banner an earlier build posted, still in Notification Center after an upgrade. It
    /// approves nothing, under either category, and says so about the press rather than
    /// about the request, which may be answered in the window while the sentence is shown.
    #[test]
    fn an_approve_pressed_on_a_banner_approves_nothing() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Confirmed);

        for request in [
            ws.hold("sudo -l\nprintf '%s\\n' second"),
            ws.hold(DESTRUCTIVE),
            ws.hold_observed(ELEVATED),
        ] {
            let answered = answer_from_banner(&ws.state, &press(&request, approval::APPROVE));
            let BannerAnswer::Ignored(why) = answered else {
                panic!("a banner's Approve decided {request:?}: {answered:?}");
            };
            assert!(why.starts_with("Nothing was approved"), "{why}");
            assert!(
                pending_request(&ws.state, &request.id).is_some(),
                "a banner's Approve took the request out of the pending set"
            );
        }
        assert!(ws.decisions(DESTRUCTIVE).is_empty());
        assert!(ws.decisions(ELEVATED).is_empty());
        // Not even put to the sensor: the press never reaches `resolve_request`.
        assert_eq!(sensor.asked(), 0);
    }

    // ------------------------------------------------- 18.4b: the Touch ID gate

    /// A sensor that answers on command, and counts how often it was asked.
    ///
    /// This is the one place in the slice where the real thing cannot be driven, and it
    /// is worth saying exactly why rather than leaving it as a convention: a fingerprint
    /// needs a finger. No `cargo test` binary can produce one, and macOS will not put a
    /// biometric prompt on screen for a process that nobody is looking at — so a suite
    /// that called the real sensor would be asserting that nothing happened.
    ///
    /// What is not stubbed is everything the slice actually decides. The `AppState` is
    /// real, the database is real, the classification comes from the real `RulesEngine`
    /// over a real command line, the setting is read out of the real settings table, and
    /// the decision path is the same `resolve_request` the sheet, the banner and the menu
    /// bar extra run. The counter is what makes "with the setting off, nothing is asked"
    /// a claim rather than an absence of evidence.
    ///
    /// The real `LAContext` binding is not left unexercised either — see
    /// `this_machines_own_answer_about_touch_id_comes_from_the_framework`, which calls it.
    struct ScriptedSensor {
        answer: Verdict,
        asked: AtomicUsize,
        /// Every sentence the prompt was given, so the one the user would have read is
        /// checkable rather than assumed.
        reasons: Mutex<Vec<String>>,
    }

    impl ScriptedSensor {
        fn answering(answer: Verdict) -> Arc<Self> {
            Arc::new(Self {
                answer,
                asked: AtomicUsize::new(0),
                reasons: Mutex::new(Vec::new()),
            })
        }

        fn asked(&self) -> usize {
            self.asked.load(Ordering::SeqCst)
        }

        fn reasons(&self) -> Vec<String> {
            self.reasons
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone()
        }
    }

    impl touch_id::Sensor for ScriptedSensor {
        fn confirm(&self, reason: &str) -> Verdict {
            self.asked.fetch_add(1, Ordering::SeqCst);
            self.reasons
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .push(reason.to_string());
            self.answer.clone()
        }
    }

    /// Put a sensor in place and hand back the handle the test reads its counter from.
    fn scripted(answer: Verdict) -> Arc<ScriptedSensor> {
        let sensor = ScriptedSensor::answering(answer);
        touch_id::install(Arc::clone(&sensor) as Arc<dyn touch_id::Sensor>);
        sensor
    }

    /// Approve for this one execution: the payload every surface in spec 18 sends.
    fn approve_once() -> ApprovalOutcome {
        ApprovalOutcome::Approve {
            scope: ApprovalScope::Once,
        }
    }

    impl Workspace {
        /// Turn the setting on the way Settings does — through the settings table, with
        /// the string the panel writes.
        fn require_touch_id(&self) {
            self.state
                .store
                .kv_set(touch_id::SETTING_KEY, "true")
                .expect("could not store the Touch ID setting");
        }
    }

    /// Spec 043 US3: pressing Create or Merge is the answer to a rule that asks, and takes
    /// the same route as the sheet's own answer, fingerprint included.
    #[test]
    fn a_press_that_rules_asks_about_is_recorded_and_one_it_stops_leaves_nothing_waiting() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        const MERGE: &str = "gh pr merge 7 --repo github.com/owner/repo --squash";

        assert_eq!(
            work::permit(&ws.state, MERGE).expect("the press approves it"),
            block_engine::run::Gate::EnforcedAllow
        );
        assert_eq!(ws.newest_decision(MERGE).actor, "user");
        assert_eq!(ws.state.rules.pending_count(), 0);

        ws.require_touch_id();
        let sensor = scripted(Verdict::Refused(SENSOR_SAID_NO.into()));
        let why = work::permit(&ws.state, MERGE).expect_err("the fingerprint was refused");
        assert_eq!(sensor.asked(), 1);
        assert!(why.message.contains(SENSOR_SAID_NO), "{}", why.message);
        assert_eq!(
            ws.state.rules.pending_count(),
            0,
            "nobody is left to answer it"
        );
    }

    /// The key the panel writes and the key the host reads are one key.
    ///
    /// There is no shared source for a settings key across Rust and TypeScript, so the
    /// pair is pinned to the same literal on each side — this, and
    /// `settings.touchid.dom.test.tsx`'s assertion about what the switch saves. A rename
    /// on one side alone leaves a switch that writes a row nothing reads, which behaves
    /// exactly like a gate that was never turned on.
    #[test]
    fn a_once_only_answer_it_cannot_take_asks_for_no_fingerprint() {
        // Confirming an answer that will be refused would ask for a touch and then say no.
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Confirmed);
        let ctx = ActionContext::user(ws.cwd.clone());
        let request = match ws.state.rules.evaluate_with(
            ELEVATED,
            ActionKind::Command,
            &ctx,
            tervin_core::Answering::HumanOnce,
        ) {
            Decision::RequireApproval { request } => *request,
            other => panic!("a person was demanded and not asked: {other:?}"),
        };
        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Workspace,
            },
            "user",
        );
        assert_eq!(answer["result"], "once_only", "{answer}");
        assert_eq!(
            sensor.asked(),
            0,
            "a fingerprint was asked for a refused answer"
        );
        // The answer it takes is still confirmed as any High approval is.
        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");
        assert_eq!(answer["result"], "approved", "{answer}");
        assert_eq!(sensor.asked(), 1);
    }

    #[test]
    fn the_setting_the_panel_writes_is_the_setting_the_gate_reads() {
        assert_eq!(touch_id::SETTING_KEY, "security.touch_id_high_risk");
    }

    /// The exit criterion's first half: off means nothing is asked, on the very level
    /// that would be asked about.
    ///
    /// A `Critical` request and a sensor that would have confirmed, so the assertion
    /// cannot pass by the decision failing for some other reason: it approves, it writes
    /// its row, and the sensor was never consulted. The counter is the claim. Without it
    /// this test would pass just as happily against a build that prompted and was
    /// answered.
    #[test]
    fn with_touch_id_off_a_critical_approval_never_reaches_the_sensor() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let sensor = scripted(Verdict::Confirmed);

        let request = ws.hold(ELEVATED);
        assert_eq!(
            request.risk.level,
            RiskLevel::Critical,
            "the fixture is no longer the level this gate is about: {:?}",
            request.risk
        );

        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_eq!(answer["result"], "approved", "{answer}");
        assert_eq!(answer["command"], ELEVATED, "{answer}");
        assert_eq!(
            sensor.asked(),
            0,
            "a build with the setting off asked for a fingerprint anyway: {:?}",
            sensor.reasons()
        );
        assert_eq!(
            ws.decisions(ELEVATED).len(),
            1,
            "the ordinary approval stopped writing its audit row"
        );
    }

    /// The exit criterion's second half, and the failure mode that matters.
    ///
    /// A cancelled prompt must leave the world exactly as it was: the action unrun, no
    /// audit row claiming a decision nobody took, and the request still in the engine's
    /// pending set so the sheet is still asking. A gate that refused *and* dropped the
    /// request would be worse than no gate — the agent would wait forever on a question
    /// that had disappeared.
    #[test]
    fn a_refused_fingerprint_leaves_the_action_unrun_and_the_request_still_waiting() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Refused(SENSOR_SAID_NO.to_string()));

        let request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_eq!(answer["result"], "unconfirmed", "{answer}");
        assert!(
            answer["command"].is_null(),
            "a decision that was not confirmed handed back something to run: {answer}"
        );
        assert!(
            answer["reason"]
                .as_str()
                .is_some_and(|r| r.contains(SENSOR_SAID_NO)),
            "the sensor's own sentence did not reach the caller: {answer}"
        );

        assert_eq!(sensor.asked(), 1, "the sensor was not asked exactly once");
        assert!(
            ws.decisions(ELEVATED).is_empty(),
            "an unconfirmed approval wrote an audit row for a decision nobody took: {:?}",
            ws.decisions(ELEVATED)
        );
        assert!(
            pending_request(&ws.state, &request.id).is_some(),
            "an unconfirmed approval dropped the request, so nothing is left to answer"
        );
    }

    /// What the sensor is asked about is the action, not just its level.
    ///
    /// macOS puts this sentence in its own prompt, prefixed with the application's name.
    /// A prompt reading only "Tervin is trying to approve a Critical action" would be
    /// asking for consent to something it had not described — the last thing between a
    /// person and `sudo` should say what the command is.
    #[test]
    fn the_prompt_names_the_command_it_is_asking_about() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Confirmed);

        let request = ws.hold(ELEVATED);
        resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        let asked = sensor.reasons();
        assert_eq!(asked.len(), 1, "{asked:?}");
        let reason = &asked[0];
        assert!(
            reason.contains("Critical"),
            "the prompt did not say how serious the action is: {reason}"
        );
        assert!(
            reason.contains("sudo launchctl unload"),
            "the prompt did not name the command it was asking about: {reason}"
        );
    }

    /// A confirmed fingerprint changes nothing about the decision itself, and its row says so.
    ///
    /// The gate is a check in front of the path, not a second path: once the sensor says
    /// yes, the row that lands in the audit table has to be the row the same decision
    /// leaves with the setting off. Both halves are answered here, in one workspace, on
    /// the same command line — so the comparison is between two audit rows rather than
    /// between a row and somebody's description of one.
    #[test]
    fn a_confirmed_fingerprint_writes_the_row_the_ungated_decision_writes() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        // Off: the ordinary path, and the row it leaves.
        let _sensor = scripted(Verdict::Confirmed);
        let plain = ws.hold(ELEVATED);
        resolve_request(&ws.state, plain.id.as_str(), approve_once(), "user");
        let ungated = ws.newest_decision(ELEVATED);

        // On, and confirmed.
        ws.require_touch_id();
        let gated_request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, gated_request.id.as_str(), approve_once(), "user");
        assert_eq!(answer["result"], "approved", "{answer}");
        let gated = ws.newest_decision(ELEVATED);

        // The one difference is the fact itself (spec 016 E9), in the detail an approval
        // otherwise leaves empty.
        assert_eq!(
            gated.detail.as_deref(),
            Some(tervin_app::commands::TOUCH_ID_CONFIRMED)
        );
        let gated = AuditRecord {
            detail: None,
            ..gated
        };
        assert_same_row(&gated, &ungated, "a confirmed fingerprint");
        assert_eq!(
            ws.decisions(ELEVATED).len(),
            2,
            "the gate wrote a row of its own beside the decision's"
        );
    }

    /// A machine that cannot ask refuses, and says which of the two things went wrong.
    ///
    /// The alternative is the one the honesty rule rules out by name: approving anyway
    /// would make the setting a claim Tervin does not honour, on exactly the actions the
    /// claim was made about. Refusing costs an approval; approving costs the gate.
    ///
    /// It is a different word from a cancelled prompt on purpose. "You did not confirm
    /// this" and "this Mac has no enrolled fingerprint" need different things from the
    /// reader, and only the second is worth sending anybody to System Settings for.
    #[test]
    fn a_machine_that_cannot_ask_refuses_the_approval_rather_than_granting_it() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Unavailable(NO_BIOMETRICS.to_string()));

        let request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_eq!(answer["result"], "unavailable", "{answer}");
        assert_ne!(
            answer["result"], "approved",
            "a Mac that could not ask approved a Critical action anyway: {answer}"
        );
        assert!(
            answer["reason"]
                .as_str()
                .is_some_and(|r| r.contains(NO_BIOMETRICS)),
            "the reason the machine gave did not reach the caller: {answer}"
        );
        assert_eq!(sensor.asked(), 1);
        assert!(
            ws.decisions(ELEVATED).is_empty(),
            "a refusal for want of a sensor was recorded as a decision"
        );
        assert!(
            pending_request(&ws.state, &request.id).is_some(),
            "the request was dropped, so there is nothing left to answer"
        );
    }

    fn no_sudo() -> PolicyRule {
        let mut rule = PolicyRule::new(
            "No sudo",
            Pattern::Program {
                program: "sudo".into(),
            },
            Effect::Deny,
        );
        rule.reason = "Nothing runs as root here.".into();
        rule
    }

    /// The one row a rule's refusal of an approval leaves, and the answer every surface gets.
    fn assert_refused_by_the_rule(ws: &Workspace, answer: &serde_json::Value) {
        assert_eq!(answer["result"], "denied", "{answer}");
        assert!(answer["command"].is_null(), "nothing may run: {answer}");
        let said = answer["notice"].as_str().unwrap_or_default();
        assert!(said.contains("“No sudo”"), "{answer}");
        assert!(said.contains("Nothing runs as root here."), "{answer}");
        let rows = ws.decisions(ELEVATED);
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0].actor, "tervin", "the person did not refuse it");
        assert_eq!(rows[0].decision.as_deref(), Some("denied"));
        assert_eq!(rows[0].detail.as_deref(), Some(said));
        assert!(ws.state.rules.pending_requests().is_empty());
    }

    /// #918: the rule refuses it, the audit says so, the agent hears it, and nobody is asked for
    /// a fingerprint for an answer that will not be put through.
    #[test]
    fn approving_what_a_rule_denies_by_now_is_the_rules_refusal_and_asks_no_fingerprint() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Confirmed);
        let request = ws.hold(ELEVATED);
        let mut agent = ws.state.holds.hold(request.id.clone(), None);
        ws.state.rules.add_rule(no_sudo());

        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_refused_by_the_rule(&ws, &answer);
        assert_eq!(sensor.asked(), 0, "a fingerprint was asked for a refusal");
        let Ok(tervin_app::state::HeldAnswer::Refused { reason, .. }) = agent.try_recv() else {
            panic!("the agent was not told it was denied");
        };
        assert!(reason.contains("“No sudo”"), "{reason}");
    }

    /// A sensor during whose prompt the person's other window adds a rule.
    struct RuleArrives(Arc<AppState>);

    impl touch_id::Sensor for RuleArrives {
        fn confirm(&self, _: &str) -> Verdict {
            self.0.rules.add_rule(no_sudo());
            Verdict::Confirmed
        }
    }

    #[test]
    fn a_rule_added_while_the_fingerprint_is_asked_for_still_refuses() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        touch_id::install(Arc::new(RuleArrives(Arc::clone(&ws.state))));
        let request = ws.hold(ELEVATED);

        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        // Let go of the state before the next test installs its own.
        scripted(Verdict::Confirmed);
        assert_refused_by_the_rule(&ws, &answer);
    }

    /// A project whose rules file appears while the request waits: a new request would meet it.
    #[test]
    fn a_projects_rules_file_written_while_a_request_waits_refuses_it() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let project = std::path::Path::new(&ws.cwd).join("project");
        std::fs::create_dir_all(project.join(".tervin")).unwrap();
        let cwd = project.display().to_string();
        let ctx = ActionContext::user(cwd.clone()).standing_in(
            None,
            Some(cwd.clone()),
            Some(ws.cwd.clone()),
        );
        let Decision::RequireApproval { request } =
            ws.state.rules.evaluate(ELEVATED, ActionKind::Command, &ctx)
        else {
            panic!("`{ELEVATED}` was not held");
        };
        std::fs::write(
            project.join(".tervin/policy.yaml"),
            "rules:\n  - name: No sudo\n    match: program\n    program: sudo\n    \
             effect: deny\n    reason: Nothing runs as root here.\n",
        )
        .unwrap();

        // The same file says nothing of the same path on another host, when it is asked about or
        // when it is approved.
        let remote = ActionContext {
            host: "buildbox".into(),
            ..ctx
        };
        let Decision::RequireApproval { request: elsewhere } =
            ws.state
                .rules
                .evaluate(DESTRUCTIVE, ActionKind::Command, &remote)
        else {
            panic!("`{DESTRUCTIVE}` was not held");
        };
        let answer = resolve_request(&ws.state, elsewhere.id.as_str(), approve_once(), "user");
        assert_eq!(answer["result"], "approved", "{answer}");
        assert!(
            !ws.state.rules.rules().iter().any(|r| r.name == "No sudo"),
            "approving a remote line read this machine's rules file"
        );

        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_refused_by_the_rule(&ws, &answer);
    }

    /// A refusal is not the end of the request.
    ///
    /// The whole reason nothing is written and nothing is resolved is so that the same
    /// decision can be taken again — a mistouched sensor must not cost the answer. This
    /// drives that: refused once, confirmed on the second attempt, and the row that
    /// lands is a single ordinary approval.
    #[test]
    fn a_request_refused_at_the_sensor_can_be_answered_again() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        scripted(Verdict::Refused(SENSOR_SAID_NO.to_string()));

        let request = ws.hold(ELEVATED);
        resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        let sensor = scripted(Verdict::Confirmed);
        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_eq!(answer["result"], "approved", "{answer}");
        assert_eq!(sensor.asked(), 1);
        assert_eq!(
            ws.decisions(ELEVATED).len(),
            1,
            "the second attempt did not write exactly one decision: {:?}",
            ws.decisions(ELEVATED)
        );
        assert!(
            pending_request(&ws.state, &request.id).is_none(),
            "the request is still pending after being approved"
        );
    }

    /// Saying no never needs a fingerprint.
    ///
    /// Denying runs nothing and grants nothing, so a confirmation in front of it would
    /// buy nothing and cost something real: a sensor that would not confirm would leave
    /// somebody unable to *refuse* a Critical action at all, which turns a security
    /// setting into a way of forcing an agent's request to stay open.
    #[test]
    fn denying_a_critical_action_is_never_put_to_the_sensor() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Refused(SENSOR_SAID_NO.to_string()));

        let request = ws.hold(ELEVATED);
        let answer = resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Deny {
                reason: Some(SHEET_DENY_REASON.to_string()),
            },
            "user",
        );

        assert_eq!(answer["result"], "denied", "{answer}");
        assert_eq!(
            sensor.asked(),
            0,
            "refusing an action was made to depend on a fingerprint"
        );
        let row = ws.newest_decision(ELEVATED);
        assert_eq!(row.decision.as_deref(), Some("denied"), "{row:?}");
    }

    /// The gate is about risk, not about the fact of being asked.
    ///
    /// A user's own `RequireApproval` rule holds ordinary actions for review, and those
    /// are the approvals somebody answers all day. Prompting for a fingerprint on each of
    /// them is the hostile behaviour this slice's default exists to avoid, and it would
    /// also train people to touch the sensor without reading — which is worth more to an
    /// attacker than the gate is worth to anyone.
    #[test]
    fn an_ordinary_action_held_by_a_rule_is_not_put_to_the_sensor() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let sensor = scripted(Verdict::Confirmed);

        ws.state.rules.add_rule(PolicyRule::new(
            "Ask about installs",
            Pattern::Prefix {
                prefix: ORDINARY.to_string(),
            },
            Effect::RequireApproval,
        ));

        let request = ws.hold(ORDINARY);
        assert!(
            !touch_id::is_high_risk(request.risk.level),
            "the fixture became a high-risk command, so this test no longer says \
             anything: {:?}",
            request.risk
        );

        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");

        assert_eq!(answer["result"], "approved", "{answer}");
        assert_eq!(
            sensor.asked(),
            0,
            "an ordinary approval asked for a fingerprint: {:?}",
            sensor.reasons()
        );
    }

    /// A setting that cannot be read is not read as "off".
    ///
    /// The two are different things and only one of them is safe to act on. A missing row
    /// is somebody not having asked for this; a table that will not answer is Tervin not
    /// knowing what it promised — and putting a Critical approval through on that basis
    /// would break the promise silently, on exactly the actions the promise was about.
    ///
    /// Driven through the pure function rather than by breaking the database, because a
    /// database that cannot be read is a state a test can describe far more precisely
    /// than it can produce.
    #[test]
    fn a_setting_that_cannot_be_read_refuses_rather_than_assuming_no_gate() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(ELEVATED);

        let refused = touch_id::gate(
            &touch_id::Requirement::Unreadable("disk I/O error".to_string()),
            &request,
            &approve_once(),
        );

        let touch_id::Gate::Refuse(why) = refused else {
            panic!("an unreadable setting did not refuse a Critical approval: {refused:?}");
        };
        assert!(
            why.contains("disk I/O error"),
            "the refusal did not say what went wrong: {why}"
        );
        assert!(
            why.contains("Critical"),
            "the refusal did not say what it was about: {why}"
        );

        // And it does not spill onto the ordinary case: a Low action is nothing to do
        // with a setting about High and Critical ones.
        let mut ordinary = request.clone();
        ordinary.risk.level = RiskLevel::Low;
        assert_eq!(
            touch_id::gate(
                &touch_id::Requirement::Unreadable("disk I/O error".to_string()),
                &ordinary,
                &approve_once(),
            ),
            touch_id::Gate::Proceed,
            "an unreadable setting refused an approval it has no bearing on"
        );
    }

    /// Only `"true"` turns it on.
    ///
    /// A value this build does not recognise was written by a build that is not this one,
    /// and the direction to guess in is off: turning a biometric gate on because a string
    /// was unfamiliar would prompt somebody for something they never asked for.
    #[test]
    fn the_gate_is_off_for_every_stored_value_but_true() {
        for stored in [
            None,
            Some(""),
            Some("false"),
            Some("1"),
            Some("yes"),
            Some("TRUE"),
        ] {
            assert_eq!(
                touch_id::requirement(stored),
                touch_id::Requirement::Off,
                "{stored:?} turned the gate on"
            );
        }
        assert_eq!(
            touch_id::requirement(Some("true")),
            touch_id::Requirement::On
        );
    }

    /// The one part of the sensor a machine without a finger can drive: the framework
    /// itself.
    ///
    /// `canEvaluatePolicy` takes no user interaction and puts nothing on screen, so this
    /// is a real call into the real `LocalAuthentication` framework through the
    /// hand-written `LAContext` binding — which is the part a wrong selector or a missing
    /// `#[link]` would break. It deliberately asserts nothing about *which* answer comes
    /// back: this machine may or may not have an enrolled fingerprint, and a test that
    /// demanded one would be asserting about the hardware it happened to run on. What it
    /// does assert is that an answer arrives, and that a negative one carries a sentence
    /// — because that sentence is the whole of what Settings has to show somebody whose
    /// Mac cannot do this.
    #[cfg(target_os = "macos")]
    #[test]
    fn this_machines_own_answer_about_touch_id_comes_from_the_framework() {
        let _guard = one_at_a_time();
        // Installed and then ignored: `availability` goes to the platform, not to
        // whatever a test put in place, because the Settings row is about the machine.
        scripted(Verdict::Confirmed);

        match touch_id::availability() {
            touch_id::Availability::Ready => {}
            touch_id::Availability::Unavailable(why) => assert!(
                !why.trim().is_empty(),
                "the framework said no and gave nothing to show for it"
            ),
        }
    }

    // ------------------------------------------------- spec 016 E9: what the row says

    #[test]
    fn a_decision_confirmed_by_touch_id_records_it_on_the_decided_row() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        ws.require_touch_id();
        let _sensor = scripted(Verdict::Confirmed);
        let request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");
        assert_eq!(answer["result"], "approved", "{answer}");
        let row = ws.newest_decision(ELEVATED);
        assert_eq!(row.decision.as_deref(), Some("approved"), "{row:?}");
        assert_eq!(
            row.detail.as_deref(),
            Some(tervin_app::commands::TOUCH_ID_CONFIRMED),
            "{row:?}"
        );
    }

    #[test]
    fn a_decision_without_confirmation_records_no_such_fact() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        // Off: an approval nobody was asked to confirm.
        let _sensor = scripted(Verdict::Confirmed);
        let request = ws.hold(ELEVATED);
        resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");
        assert_eq!(ws.newest_decision(ELEVATED).detail, None);
        // On: a denial is never put to the sensor, so it never carries the fact.
        ws.require_touch_id();
        let request = ws.hold(ELEVATED);
        resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Deny {
                reason: Some(SHEET_DENY_REASON.to_string()),
            },
            "user",
        );
        assert_eq!(
            ws.newest_decision(ELEVATED).detail.as_deref(),
            Some(SHEET_DENY_REASON)
        );
    }

    #[test]
    fn a_denial_says_whether_its_row_was_written() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let deny = || ApprovalOutcome::Deny {
            reason: Some(SHEET_DENY_REASON.to_string()),
        };
        let request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, request.id.as_str(), deny(), "user");
        assert_eq!(answer["result"], "denied", "{answer}");
        assert_eq!(answer["recorded"], true, "{answer}");

        rusqlite::Connection::open(tervin_core::paths::workspace_db())
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER full BEFORE INSERT ON audit WHEN NEW.phase = 'decided'
                 BEGIN SELECT RAISE(ABORT, 'no room'); END",
            )
            .unwrap();
        let request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, request.id.as_str(), deny(), "user");
        // Still a denial: the refusal never waits on its row.
        assert_eq!(answer["result"], "denied", "{answer}");
        assert_eq!(answer["recorded"], false, "{answer}");

        // A trigger that skips the row without an error has not recorded it either.
        rusqlite::Connection::open(tervin_core::paths::workspace_db())
            .unwrap()
            .execute_batch(
                "DROP TRIGGER full;
                 CREATE TRIGGER skip BEFORE INSERT ON audit WHEN NEW.phase = 'decided'
                 BEGIN SELECT RAISE(IGNORE); END",
            )
            .unwrap();
        let request = ws.hold(ELEVATED);
        let answer = resolve_request(&ws.state, request.id.as_str(), deny(), "user");
        assert_eq!(answer["recorded"], false, "{answer}");
    }
}

/// A trigger's or step's command a person approved is the dispatch that follows (#306, item 3).
mod an_approved_dispatch {
    use super::*;
    use block_engine::run::{Actor, Gate};
    use tervin_app::commands::{evaluate_action, Asker};

    fn ask(ws: &Workspace, asker: Asker<'_>) -> (ApprovalRequest, Option<u64>) {
        let aliases = shell_integration::ShellAliases {
            enumerated: true,
            ..Default::default()
        };
        let result = evaluate_action(
            &ws.state.rules,
            &ws.state.store,
            &ws.state.origins,
            &aliases,
            ELEVATED,
            &ws.cwd,
            asker,
            rules_engine::Ground::default(),
        );
        match result.decision {
            Decision::RequireApproval { request } => (*request, result.origin),
            other => panic!("`{ELEVATED}` was not held for approval: {other:?}"),
        }
    }

    fn finished(ws: &Workspace, pane: &tervin_core::PaneId) -> block_engine::Block {
        let mut block = block_engine::Block::new(
            pane.clone(),
            tervin_core::SessionId::new(),
            ELEVATED,
            &ws.cwd,
            "local",
        );
        block.ended_at = Some(block.started_at + jiff::SignedDuration::from_secs(1));
        block
    }

    #[test]
    fn an_approved_triggers_command_is_the_triggers_under_its_approval() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let (request, gated) = ask(&ws, Asker::Trigger("Rust error"));
        assert_eq!(
            gated, None,
            "nothing is a dispatch before anyone has answered"
        );

        let answer = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");
        assert_eq!(answer["result"], "approved", "{answer}");
        let origin = answer["origin"]
            .as_u64()
            .unwrap_or_else(|| panic!("the approval carried no dispatch: {answer}"));
        // A second answer to the same request takes nothing, and leaves the first's dispatch.
        let again = resolve_request(&ws.state, request.id.as_str(), approve_once(), "user");
        assert_eq!(again["result"], "unknown", "{again}");
        assert_eq!(again["origin"], serde_json::Value::Null, "{again}");

        let pane = tervin_core::PaneId::new();
        ws.state
            .origins
            .write_in_order(pane.as_str(), Some(origin), || Ok::<(), ()>(()))
            .unwrap();
        let claimed = ws
            .state
            .origins
            .claim(&finished(&ws, &pane))
            .expect("the approved command was not claimed");
        assert_eq!(
            claimed.actor,
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );
        let decision = claimed.decision.expect("no decision carried");
        assert_eq!(
            ws.state.store.gate_of_decision(&decision).unwrap(),
            Some(Gate::EnforcedAllow)
        );
        let approved = ws.decisions(ELEVATED);
        assert!(
            approved
                .iter()
                .any(|row| row.id == decision && row.decision.as_deref() == Some("approved")),
            "the dispatch points at a row that is not this approval: {approved:?}"
        );
    }

    #[test]
    fn an_approval_nobody_submitted_and_a_denial_dispatch_nothing() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let (approved, _) = ask(&ws, Asker::Step);
        let answer = resolve_request(&ws.state, approved.id.as_str(), approve_once(), "user");
        assert!(answer["origin"].is_u64(), "{answer}");
        // Never written: the approved step is not claimable by the person's identical line.
        let pane = tervin_core::PaneId::new();
        assert_eq!(ws.state.origins.claim(&finished(&ws, &pane)), None);

        let (denied, _) = ask(&ws, Asker::Trigger("Rust error"));
        let answer = resolve_request(
            &ws.state,
            denied.id.as_str(),
            ApprovalOutcome::Deny {
                reason: Some(SHEET_DENY_REASON.to_string()),
            },
            "user",
        );
        assert_eq!(answer["result"], "denied", "{answer}");
        assert_eq!(answer["origin"], serde_json::Value::Null, "{answer}");
    }

    fn approve_once() -> ApprovalOutcome {
        ApprovalOutcome::Approve {
            scope: ApprovalScope::Once,
        }
    }
}
