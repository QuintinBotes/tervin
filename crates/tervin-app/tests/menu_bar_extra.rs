//! The menu bar extra offers two answers, and both are the ones the workspace gives.
//!
//! Slice 18.3. Spec 18 asks for "a compact Deck — approve or stop a thread without
//! switching apps", and states the constraint in one sentence: *the decision path is the
//! real one, not a shortcut around Rules.* A status item that wrote its own audit row, or
//! that offered "Approve" for something Tervin could only watch, would be a second
//! opinion about the most consequential question the product asks — so the claims here
//! are about sameness rather than about a menu appearing.
//!
//! Everything below drives the real thing. A real `AppState` on a real SQLite workspace
//! database under a redirected `HOME`, real command lines through the real
//! `RulesEngine::evaluate` until it answers `RequireApproval`, a real Thread row written
//! through the real `Store`, and the real body of the `rules_resolve` command. The audit
//! rows are read back through `Store::recent_audit`, which is the call the Audit surface
//! makes: a row asserted through anything else would be a row nobody can see.
//!
//! **What none of this proves, said plainly.** No test here draws a status item and none
//! can: a menu bar extra belongs to a running application, and every binary `cargo test`
//! builds is not one. `tauri::menu::Menu` cannot even be constructed outside a running
//! main thread, which is exactly why the menu is a model first and AppKit objects second
//! — the model carries every decision and is what is asserted, and `crate::menu_bar_menu`
//! turns it into objects and decides nothing. Nothing here has seen an item appear in the
//! menu bar, and nobody has drawn one by hand, pressed it with the window hidden and
//! read the audit row back afterwards.
//!
//! Nor does anything here call `crate::handle_menu_bar_item`, which is the four lines
//! between an answer and the window hearing about it. It needs a `tauri::AppHandle`, and
//! the one thing about it that a suite could not catch anyway is the thread it runs on.
//!
//! One thing here is a placeholder rather than the real article, and it is worth naming.
//! `state.threads` maps a Thread id to the session handle Tervin would shut down to stop
//! it, and the menu never calls a single method on that handle — it reads whether there
//! *is* one, because that is the difference between a Thread Tervin can stop and one it
//! merely watched. So [`HeldSession`] stands in the map and nothing is asserted about it.
//! `thread_stop`'s own shutdown path is `tests/thread_worktrees.rs`'s.
//!
//! Named `menu_bar_extra` inside, because cargo's `--` filter matches test paths rather
//! than file names: without the module, `cargo test -p tervin-app -- menu_bar_extra`
//! reports a cheerful green run of zero tests.

mod throwaway_home;

use std::sync::{Arc, Mutex, MutexGuard};

use agent_runtime::runtime::RuntimeDiagnostic;
use agent_runtime::{AgentSession, Attachment, PermissionState, RuntimeError, SessionMetadata};
use block_engine::AuditRecord;
use block_engine::BlockBuilder;
use rules_engine::{
    ActionContext, ActionKind, ApprovalOutcome, ApprovalRequest, ApprovalScope, Decision,
};
use tervin_app::macos::keep_awake;
use tervin_app::macos::menu_bar::{self, DeckMenu, Entry, MenuAnswer};
use tervin_app::state::{AppState, PaneState, ThreadRuntime};
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{Capabilities, PaneId, RiskLevel, SessionId, ThreadId, Tier};

/// One test at a time.
///
/// `HOME` is process-wide, and it is what points `tervin_core::paths` at a temporary data
/// directory instead of the developer's own — without which building `AppState` would
/// open the real workspace database and write real audit rows into it. Same shape, and
/// the same reason, as `approval_decision_path.rs`.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it. The next test
    // sets `HOME` itself before touching anything, so there is no state to have been
    // corrupted.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// A session handle for a Thread the menu is asked about.
///
/// See the module docs: the menu reads whether Tervin holds one of these and never calls
/// it. Every method here answers the smallest true thing rather than a plausible one, so
/// that a future test which *does* call one gets an obvious answer instead of a
/// convincing lie.
struct HeldSession;

#[async_trait::async_trait]
impl AgentSession for HeldSession {
    async fn send_input(
        &self,
        _content: String,
        _attachments: Vec<Attachment>,
    ) -> std::result::Result<agent_runtime::runtime::Sent, RuntimeError> {
        Err(RuntimeError::not_sent(RuntimeError::SessionEnded))
    }

    async fn interrupt(&self) -> Result {
        Err(RuntimeError::SessionEnded)
    }

    async fn set_permission_mode(&self, _mode: &str) -> Result {
        Err(RuntimeError::SessionEnded)
    }

    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata::default()
    }

    fn permissions(&self) -> PermissionState {
        PermissionState {
            mode: "ask".to_string(),
            tervin_can_intercept: false,
            explanation: "This session exists so the menu has a Thread to be about.".to_string(),
            denials: Vec::new(),
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        Vec::new()
    }

    fn capabilities(&self) -> Capabilities {
        Capabilities::unknown(Tier::GenericTerminal)
    }

    fn is_running(&self) -> bool {
        true
    }

    async fn shutdown(&self) -> Result {
        Ok(())
    }
}

/// The runtime's own result type, spelled once.
type Result = std::result::Result<(), RuntimeError>;

/// A workspace with a real database in it, under a home of its own.
struct Workspace {
    /// Held for the test's lifetime: dropping it removes the temporary data directory,
    /// and `HOME` still names it until then.
    _home: crate::throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    /// The directory commands are classified as running in.
    ///
    /// The temporary home rather than the repository, because `classify` reads the cwd:
    /// a test whose classification depended on where `cargo test` was run from would be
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
    /// Stood in the cwd as the window's project, as `evaluate_action` stands it in the
    /// window's ground, because "this workspace" is offered only for a request placed in
    /// one.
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

    /// The same, as a runtime whose actions Tervin can only watch.
    ///
    /// The other half of the `interceptable` split, and the only way to reach it: the
    /// flag comes from the `ActionContext`, so a request Tervin could merely observe has
    /// to be asked for as one.
    fn hold_observed(&self, command: &str) -> ApprovalRequest {
        let ctx = ActionContext::agent(
            "gemini-acp",
            self.cwd.clone(),
            ThreadId::from_external("thr_observed"),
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

    /// Start a Thread the way the menu needs one: a row in the Threads table, and a
    /// session in the registry `thread_stop` reaches for.
    fn start_thread(&self, title: &str) -> ThreadId {
        let mut thread = Thread::new(
            AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            self.cwd.clone(),
            title,
        );
        thread.state = tervin_core::ThreadState::Executing;
        self.state
            .store
            .upsert_thread(&thread)
            .expect("could not write a Thread row");
        self.state.threads.write().insert(
            thread.id.clone(),
            ThreadRuntime {
                session: Arc::new(HeldSession),
                profile_id: "claude-code".to_string(),
                runtime_id: "claude-code".to_string(),
                identity: tervin_core::AgentIdentity::new(
                    "fixture",
                    "Fixture",
                    tervin_core::Tier::Structured,
                ),
                placement: tervin_app::commands::ThreadPlacement::Shared {
                    path: std::path::PathBuf::from(&self.cwd),
                    reason: "fixture".into(),
                },
                task_hold: None,
            },
        );
        thread.id
    }

    /// A pane the host holds, working in `folder` under the temporary home.
    ///
    /// The record `pty_spawn` makes, with no process behind it: the menu reads the pane's
    /// working directory and whether the pane is still open, and nothing else.
    fn open_pane(&self, folder: &str) -> PaneId {
        let pane_id = PaneId::new();
        let cwd = format!("{}/{folder}", self.cwd);
        let builder = BlockBuilder::new(
            pane_id.clone(),
            SessionId::new(),
            cwd,
            self.state.spill_dir.clone(),
        );
        self.state.panes.write().insert(
            pane_id.clone(),
            PaneState {
                builder,
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
                window: "main".to_string(),
            },
        );
        pane_id
    }

    /// Every decision row the audit table holds for one action, newest first.
    fn decisions(&self, action: &str) -> Vec<AuditRecord> {
        self.state
            .store
            .recent_audit(1000)
            .expect("could not read the audit table")
            .into_iter()
            .filter(|row| row.phase == "decided" && row.action == action)
            .collect()
    }

    fn newest_decision(&self, action: &str) -> AuditRecord {
        self.decisions(action)
            .into_iter()
            .next()
            .unwrap_or_else(|| panic!("nothing was recorded as decided for `{action}`"))
    }
}

/// Recursive deletion of a build directory: `High`, destructive, and not the cwd.
const DESTRUCTIVE: &str = "rm -rf build/";

/// Privilege escalation: `Critical`.
const ELEVATED: &str = "sudo launchctl unload /Library/LaunchDaemons/com.example.plist";

/// Exactly what the sheet's Deny button sends. See `ApprovalSheet.tsx`.
const SHEET_DENY_REASON: &str = "Denied by the user.";

mod menu_bar_extra {
    use super::*;

    /// The whole menu, as a list of the items it offers.
    fn ids(menu: &DeckMenu) -> Vec<String> {
        menu.ids().into_iter().map(str::to_string).collect()
    }

    /// A window action's item id.
    fn window(action: &str) -> String {
        format!("{}{action}", menu_bar::WINDOW)
    }

    /// Every item the menu offers whatever is waiting, in the order it draws them, when no
    /// program has notified. Spec 050: the window's own actions, Keep Mac Awake, the way
    /// back, Settings. Quit is macOS's own item and has no id.
    fn footer() -> Vec<String> {
        vec![
            window("pane.focus.waiting"),
            window("search.everywhere"),
            window("surface.agents"),
            window("surface.diagnostics"),
            "tervin.menu.sleepy-mode".to_string(),
            menu_bar::KEEP_AWAKE.to_string(),
            menu_bar::OPEN.to_string(),
            window("settings.open"),
        ]
    }

    /// #976: Quit is an item of this menu too, and what it would end is read from the panes
    /// and Threads Tervin holds.
    #[test]
    fn quitting_names_the_command_and_the_agent_that_run_and_counts_the_pane_it_cannot_see() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        assert_eq!(
            tervin_app::quit::question(&tervin_app::quit::running(&ws.state)),
            None
        );

        let busy = ws.open_pane("busy");
        // No prompt was ever marked in it, so whether anything runs there is not known.
        ws.open_pane("silent");
        ws.start_thread("Fix the login");
        ws.state.pane_places.lock().insert(
            "main".to_string(),
            vec![tervin_app::macos::notify::program::Place {
                pane_id: busy.as_str().to_string(),
                tab: 2,
                pane: 1,
                at: None,
                ssh_profile: None,
                muted: false,
            }],
        );
        let mut read = terminal_core::ChunkAssembler::believing_every_mark();
        // `cargo build`, as a shell's own hook sends it.
        read.push(b"\x1b]133;A\x07\x1b]7373;cmd=Y2FyZ28gYnVpbGQ=\x07\x1b]133;C\x07");
        let events = ws
            .state
            .panes
            .write()
            .get_mut(&busy)
            .unwrap()
            .builder
            .consume(&read.take(busy.clone(), false, false));
        for event in &events {
            if let block_engine::BlockEvent::Started(block) = event {
                ws.state.blocks.started(block);
            }
        }

        let home = std::path::Path::new(&ws.cwd).file_name().unwrap();
        let agent = format!("Fixture in {}", home.to_string_lossy());
        assert_eq!(
            tervin_app::quit::running(&ws.state),
            tervin_app::quit::Running {
                ends: vec!["cargo build (tab 2)".into(), agent],
                unseen: 1,
                ..Default::default()
            }
        );
    }

    /// #1025: idle is only what a shell on this Mac said of itself.
    #[test]
    fn quitting_asks_about_a_pane_it_cannot_judge_and_an_unsaved_file_and_not_about_an_idle_one() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let running = || tervin_app::quit::running(&ws.state);
        let says = |pane: &PaneId, bytes: &[u8]| {
            let mut read = terminal_core::ChunkAssembler::believing_every_mark();
            read.push(bytes);
            let chunk = read.take(pane.clone(), false, false);
            let mut panes = ws.state.panes.write();
            panes.get_mut(pane).unwrap().builder.consume(&chunk);
        };
        let pane = ws.open_pane("idle");
        says(&pane, b"\x1b]133;A\x07\x1b]133;B\x07");
        assert_eq!(tervin_app::quit::question(&running()), None);

        says(&pane, b"\x1b]7;file://build-7/srv\x07");
        assert_eq!(running().unseen, 1, "a pane on another machine");

        let mut panes = ws.state.panes.write();
        panes.get_mut(&pane).unwrap().supervisor_lost = Some("gone".into());
        drop(panes);
        assert_eq!((running().unseen, running().lost), (0, 1));

        ws.state.forget_pane(&pane);
        ws.state.panes.write().remove(&pane);
        assert_eq!(tervin_app::quit::question(&running()), None);
        let held = tervin_app::window_files::WindowFiles {
            unsaved: vec!["/work/shop/src/lib.rs".into()],
            ..Default::default()
        };
        ws.state.window_files.told("main", held.clone());
        ws.state.window_files.told("main-2", held);
        assert_eq!(running().unsaved, ["src/lib.rs"]);
        assert!(tervin_app::quit::question(&running()).is_some());
    }

    /// The claim the exit criterion makes: what is waiting, what is running, and nothing
    /// else at all.
    ///
    /// The ids are compared whole rather than searched, because the failure this guards
    /// is an item appearing rather than one going missing — a menu bar extra that grew a
    /// "Run" item, or one that listed a Thread with a Stop that could not stop it, would
    /// pass every containment check ever written.
    #[test]
    fn the_menu_lists_every_waiting_request_and_every_thread_tervin_can_stop() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        let gated = ws.hold(DESTRUCTIVE);
        let observed = ws.hold_observed(ELEVATED);
        let thread = ws.start_thread("Fix the parser");

        let menu = menu_bar::deck_menu_for(&ws.state);

        assert_eq!(
            ids(&menu),
            vec![
                format!("{}{}", menu_bar::REQUEST, gated.id.as_str()),
                format!("{}{}", menu_bar::DENY, gated.id.as_str()),
                format!("{}{}", menu_bar::REVIEW, gated.id.as_str()),
                format!("{}{}", menu_bar::REQUEST, observed.id.as_str()),
                format!("{}{}", menu_bar::DENY, observed.id.as_str()),
                format!("{}{}", menu_bar::REVIEW, observed.id.as_str()),
                format!("{}{}", menu_bar::THREAD, thread.as_str()),
                format!("{}{}", menu_bar::STOP, thread.as_str()),
            ]
            .into_iter()
            .chain(footer())
            .collect::<Vec<_>>(),
            "the menu is not the two waiting requests, the one running Thread, and the way \
             back to the workspace"
        );

        // The requests are in the order the engine holds them, which is oldest first —
        // the same order the approval sheet works through them in. A menu that reordered
        // them would be a menu whose second item is somewhere else next time.
        assert_eq!(
            menu.label(&format!("{}{}", menu_bar::REQUEST, gated.id.as_str())),
            Some(DESTRUCTIVE),
            "the item does not name the command it is asking about"
        );
        assert_eq!(
            menu.label(&format!("{}{}", menu_bar::THREAD, thread.as_str())),
            Some("Fix the parser"),
            "the Thread item does not name the Thread"
        );

        // And what the menu *says*, as opposed to what it offers. The headings are the
        // Deck's own, so the two surfaces name one thing one way.
        let statements = menu.statements();
        assert!(
            statements.contains(&"Waiting on you"),
            "the requests are listed under no heading: {statements:?}"
        );
        assert!(
            statements.contains(&"Threads"),
            "the Threads are listed under no heading: {statements:?}"
        );
        assert!(
            statements.iter().any(|s| s.contains("Claude Code")
                && s.contains(tervin_core::ThreadState::Executing.label())),
            "the Thread item does not say what it is doing: {statements:?}"
        );
    }

    /// A Thread Tervin merely watched is not offered a Stop that would not stop it.
    ///
    /// This is the honesty rule at its narrowest on this surface. `thread_stop` shuts a
    /// session down, and there is no session for an agent somebody started by hand in a
    /// pane — so a "Stop" item there would end the Thread's *row* and leave the process
    /// running, which is worse than not offering it. It is in the Deck, and the
    /// capability row says so.
    #[test]
    fn a_thread_tervin_never_started_is_not_offered_a_stop_that_would_not_stop_it() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        // The same row the pane-agent detector writes, and deliberately nothing in
        // `state.threads`: that map is where the session handle lives.
        let mut observed = Thread::new(
            AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            ws.cwd.clone(),
            "Started in a pane",
        );
        observed.state = tervin_core::ThreadState::Executing;
        ws.state
            .store
            .upsert_thread(&observed)
            .expect("could not write a Thread row");

        let menu = menu_bar::deck_menu_for(&ws.state);
        assert_eq!(
            ids(&menu),
            footer(),
            "a Thread Tervin holds no session for reached the menu"
        );

        // And the answer path refuses it too, so a stale menu cannot get one through.
        let answered = menu_bar::answer(
            &ws.state,
            &format!("{}{}", menu_bar::STOP, observed.id.as_str()),
        );
        let MenuAnswer::Stale { request, why } = answered else {
            panic!("a Thread with no session was accepted for stopping: {answered:?}");
        };
        assert!(
            request.is_none(),
            "a Thread item was reported as a permission"
        );
        assert!(
            why.contains("stopped"),
            "the reason does not say what happened: {why}"
        );
    }

    /// The other half of 18.3's exit: pressing Stop on a Thread the menu offers reaches
    /// `thread_stop`.
    ///
    /// Its negative is the test above, and for a while that was the only half asserted —
    /// which left a prefix typo in [`menu_bar::STOP`], or an `answer` that returned
    /// `Stale` unconditionally, passing every test in the file while shipping a Stop item
    /// that silently did nothing. On the one surface whose whole purpose is answering
    /// without the window in front of you.
    ///
    /// `MenuAnswer::Stop` is the claim rather than a stopped session, and that is
    /// deliberate: `answer` returns the intention because `thread_stop` is `async` and
    /// this function is called from a blocking worker. What that call then does — the
    /// session shut down, the grants dropped, the worktree decided — is
    /// `tests/thread_worktrees.rs`'s, and `crate::handle_menu_bar_item` is the four lines
    /// between them.
    #[test]
    fn a_running_thread_the_menu_offers_a_stop_for_is_handed_to_thread_stop() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let thread = ws.start_thread("Rewrite the parser");

        // The item the menu actually drew, taken from the menu rather than assembled, so
        // a prefix that changed on one side of the pair is a failure here.
        let item = menu_bar::deck_menu_for(&ws.state)
            .ids()
            .into_iter()
            .find(|id| id.starts_with(menu_bar::STOP))
            .expect("the menu offered no Stop for a Thread Tervin holds a session for")
            .to_string();

        let answered = menu_bar::answer(&ws.state, &item);
        let MenuAnswer::Stop(named) = answered else {
            panic!("`{item}` did not ask for the Thread to be stopped: {answered:?}");
        };
        assert_eq!(
            named,
            thread.as_str(),
            "the answer names a different Thread than the item did"
        );
        // And the id is one `thread_stop` can find. A `Stop` carrying something the
        // registry does not hold would reach that command and return `Unknown`, which is
        // the same silence this test exists to rule out.
        assert!(
            ws.state
                .threads
                .read()
                .contains_key(&ThreadId::from_external(named)),
            "the menu asked to stop a Thread Tervin holds no session for"
        );
    }

    /// #427, and here because the registry's fixture is: a window that reloaded is told where
    /// a Thread was put, and nothing about one that no session is held for.
    #[test]
    fn a_running_thread_is_asked_about_with_where_tervin_put_it() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let thread = ws.start_thread("Rewrite the parser");
        let asked =
            |id: &str| tervin_app::commands::info_of_running_thread(&ws.state, id.to_string());

        let info = asked(thread.as_str()).expect("the session is held");
        assert_eq!(
            serde_json::to_value(&info).unwrap()["placement"],
            serde_json::json!({ "kind": "shared", "path": ws.cwd, "reason": "fixture" }),
        );
        assert!(asked("thr_gone").is_none());
    }

    /// #358: a finished Thread whose session Tervin still holds is listed with its Stop,
    /// which is what ends that session. Leaving it out left nothing here to end it with.
    #[test]
    fn a_finished_thread_whose_session_is_still_held_is_offered_its_stop() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let thread = ws.start_thread("Rewrite the parser");
        let mut row = ws.state.store.get_thread(&thread).unwrap().unwrap();
        row.state = tervin_core::ThreadState::Completed;
        ws.state.store.upsert_thread(&row).unwrap();

        let ids = ids(&menu_bar::deck_menu_for(&ws.state));
        assert!(
            ids.contains(&format!("{}{}", menu_bar::STOP, thread.as_str())),
            "a held, finished Thread has no Stop in the menu: {ids:?}"
        );
    }

    /// No request is approved from the menu (#260), and an observed one says so too.
    ///
    /// An item shows one line of the action, and a tool request's action is a summary, so
    /// the answers here are Deny, which releases nothing, and "Open Tervin", where it is
    /// approved. Because a menu item has no room for the sheet's disclosure block, the line
    /// under an observed request says outright that answering changes nothing.
    #[test]
    fn no_request_is_approved_from_the_menu_and_an_observed_one_says_answering_changes_nothing() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        let gated = ws.hold(DESTRUCTIVE);
        assert!(gated.interceptable, "{gated:?}");
        let observed = ws.hold_observed(ELEVATED);
        assert!(
            !observed.interceptable,
            "the fixture stopped being the case this test is about: {observed:?}"
        );

        let menu = menu_bar::deck_menu_for(&ws.state);

        for request in [&gated, &observed] {
            assert_eq!(
                menu.label(&format!("{}{}", menu_bar::DENY, request.id.as_str())),
                Some("Deny")
            );
            let review = format!("{}{}", menu_bar::REVIEW, request.id.as_str());
            assert_eq!(menu.label(&review), Some("Open Tervin"));
            // And it decides nothing: it is the window's own Open.
            assert!(matches!(
                menu_bar::answer(&ws.state, &review),
                MenuAnswer::Open
            ));
            assert!(tervin_app::commands::pending_request(&ws.state, &request.id).is_some());
        }
        assert!(
            !ids(&menu).iter().any(|id| id.contains("approve")),
            "the menu offers an approval: {:?}",
            ids(&menu)
        );

        let statements = menu.statements();
        assert!(
            statements.iter().any(|s| s.contains("does not undo it")),
            "the menu does not say that answering an observed action changes nothing: \
             {statements:?}"
        );
        // Exactly one of them carries it. A disclosure on every item is a disclosure
        // nobody reads, and it would be a lie about the gated request besides.
        assert_eq!(
            statements
                .iter()
                .filter(|s| s.contains("does not undo it"))
                .count(),
            1,
            "a request Tervin genuinely gates was disclosed as one it does not: \
             {statements:?}"
        );
    }

    /// Every field of an audit row that makes a decision reviewable.
    ///
    /// `id` and `ts` are left out and that is the whole of what is left out: one is a
    /// row's identity and the other is when it was written.
    fn assert_same_row(menu: &AuditRecord, sheet: &AuditRecord, item: &str) {
        assert_eq!(
            menu.actor, sheet.actor,
            "`{item}` attributed the decision to somebody else: {menu:?} vs {sheet:?}"
        );
        assert_eq!(menu.action, sheet.action, "{menu:?} vs {sheet:?}");
        assert_eq!(menu.phase, sheet.phase, "{menu:?} vs {sheet:?}");
        assert_eq!(
            menu.decision, sheet.decision,
            "`{item}` recorded a different verdict: {menu:?} vs {sheet:?}"
        );
        assert_eq!(
            menu.authority, sheet.authority,
            "`{item}` recorded a different authority: {menu:?} vs {sheet:?}"
        );
        assert_eq!(
            menu.scope, sheet.scope,
            "`{item}` recorded a different reach: {menu:?} vs {sheet:?}"
        );
        assert_eq!(
            menu.detail, sheet.detail,
            "`{item}` recorded a different reason: {menu:?} vs {sheet:?}"
        );
        assert_eq!(menu.thread_id, sheet.thread_id, "{menu:?} vs {sheet:?}");
        // The classification, verbatim. It carries `enforceable`, so a surface that had
        // re-derived the honesty flag rather than carrying the request's own would part
        // company here.
        assert_eq!(
            menu.risk, sheet.risk,
            "`{item}` recorded a different assessment: {menu:?} vs {sheet:?}"
        );
    }

    /// The claim spec 18 states as a sentence, for this surface.
    ///
    /// One request is answered the way the approval sheet answers it and another through
    /// the menu item, and the two audit rows are compared field by field. The sheet's
    /// half is its **wire payload**, parsed by the same serde impl `rules_resolve` parses
    /// it with: `ApprovalSheet.tsx` sends exactly those objects, so a test built from a
    /// hand-made `ApprovalOutcome` would be comparing the menu against a second opinion
    /// about what the sheet sends rather than against the sheet.
    #[test]
    fn an_approval_answered_from_the_menu_writes_the_sheets_audit_row() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        // Deny is the one decision the menu takes since #260.
        let (prefix, sheet_payload, verdict) = (
            menu_bar::DENY,
            r#"{"outcome":"deny","reason":"Denied by the user."}"#,
            "denied",
        );
        {
            // Both held before either is answered. A grant left behind by the first
            // decision cannot reach the second this way, which is what makes the two rows
            // comparable rather than merely similar.
            let for_sheet = ws.hold(DESTRUCTIVE);
            let for_menu = ws.hold(DESTRUCTIVE);

            let outcome: ApprovalOutcome = serde_json::from_str(sheet_payload)
                .expect("the sheet's own payload no longer parses as an outcome");
            tervin_app::commands::resolve_request(
                &ws.state,
                for_sheet.id.as_str(),
                outcome,
                "user",
            );
            let sheet_row = ws.newest_decision(DESTRUCTIVE);

            let item = format!("{prefix}{}", for_menu.id.as_str());
            let answered = menu_bar::answer(&ws.state, &item);
            let MenuAnswer::Decided { request, answer } = answered else {
                panic!("`{item}` did not decide anything: {answered:?}");
            };
            assert_eq!(
                request,
                for_menu.id.as_str(),
                "the answer names a different request than the item did"
            );
            assert_eq!(answer["result"], verdict, "{answer}");

            assert_same_row(&ws.newest_decision(DESTRUCTIVE), &sheet_row, &item);

            // The pending set moved exactly as the sheet's answer moved it.
            assert!(
                tervin_app::commands::pending_request(&ws.state, &for_menu.id).is_none(),
                "`{item}` was answered and the request is still being offered"
            );
        }
    }

    /// A refusal from the menu leaves the audit row the sheet leaves, and nothing else.
    ///
    /// Split out from the comparison above because a denial has a second half that only
    /// the engine can answer: nothing was granted. A surface that recorded "denied" and
    /// left a grant behind would look identical in the audit table and let the command
    /// through the next time it was asked about.
    #[test]
    fn denying_from_the_menu_records_the_sheets_reason_and_grants_nothing() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(ELEVATED);
        assert_eq!(
            request.risk.level,
            RiskLevel::Critical,
            "the fixture stopped being the case this test is about: {:?}",
            request.risk
        );

        let answered = menu_bar::answer(
            &ws.state,
            &format!("{}{}", menu_bar::DENY, request.id.as_str()),
        );
        let MenuAnswer::Decided { answer, .. } = answered else {
            panic!("the Deny item did not decide anything: {answered:?}");
        };
        assert_eq!(answer["result"], "denied", "{answer}");
        // Nothing to run, and the field is null rather than absent: a caller that read a
        // command out of a denial would run what was just refused.
        assert!(answer["command"].is_null(), "{answer}");

        let rows = ws.decisions(ELEVATED);
        assert_eq!(rows.len(), 1, "one decision, {} rows: {rows:?}", rows.len());
        assert_eq!(
            rows[0].detail.as_deref(),
            Some(SHEET_DENY_REASON),
            "the menu wrote its own words for a refusal the sheet already has words for: \
             {:?}",
            rows[0]
        );
        // No scope on a denial, deliberately: a scope is the reach of an approval, and a
        // row carrying one for a refusal would read as a standing grant.
        assert_eq!(rows[0].scope, None, "{:?}", rows[0]);

        let ctx = ActionContext::user(ws.cwd.clone());
        assert!(
            matches!(
                ws.state.rules.evaluate(ELEVATED, ActionKind::Command, &ctx),
                Decision::RequireApproval { .. }
            ),
            "a command denied from the menu bar was allowed the next time it was asked about"
        );
    }

    /// #260's input: a two-line action was listed as its first line with nothing to say a
    /// second existed.
    #[test]
    fn a_multi_line_action_is_listed_as_continuing() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold("sudo -l\nprintf '%s\\n' second");

        let menu = menu_bar::deck_menu_for(&ws.state);

        assert_eq!(
            menu.label(&format!("{}{}", menu_bar::REQUEST, request.id.as_str())),
            Some("sudo -l (+1 more line)")
        );
    }

    /// A menu built before the decision was taken does not take it a second time.
    ///
    /// This surface is the one most likely to be out of date: a menu is built when the
    /// pointer reaches the icon and answered some seconds later, and in between the
    /// question can be answered in the window. Putting the late press through would reach
    /// `ResolveResult::Unknown` and be harmless, and the user would have no way to tell a
    /// decision that was taken from one that was not.
    #[test]
    fn a_request_answered_in_the_window_is_reported_rather_than_answered_again() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        tervin_app::commands::resolve_request(
            &ws.state,
            request.id.as_str(),
            ApprovalOutcome::Approve {
                scope: ApprovalScope::Once,
            },
            "user",
        );

        let answered = menu_bar::answer(
            &ws.state,
            &format!("{}{}", menu_bar::DENY, request.id.as_str()),
        );
        let MenuAnswer::Stale {
            request: named,
            why,
        } = answered
        else {
            panic!("a late press was treated as a decision: {answered:?}");
        };
        assert_eq!(
            named.as_deref(),
            Some(request.id.as_str()),
            "the report does not name the request it was about"
        );
        assert!(
            why.contains("Tervin"),
            "the reason does not say where the question was answered: {why}"
        );

        let rows = ws.decisions(DESTRUCTIVE);
        assert_eq!(
            rows.len(),
            1,
            "a late press left {} decision rows: {rows:?}",
            rows.len()
        );
        assert_eq!(
            rows[0].decision.as_deref(),
            Some("approved"),
            "the late answer overwrote the decision that was actually taken: {:?}",
            rows[0]
        );
    }

    /// One handler is called for every menu in the application, and it answers for one.
    ///
    /// Tauri's menu event listener is global: a Window menu item, or a menu another slice
    /// adds later, arrives at the same closure. Nothing outside this menu's own ids may
    /// reach the rules engine, and the shape of the module makes that one missing `if`
    /// away — so the worst-case string is asserted rather than a plausible one.
    #[test]
    fn an_item_from_another_menu_never_reaches_the_rules_engine() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let request = ws.hold(DESTRUCTIVE);

        for item in [
            "quit",
            "tauri://window/close",
            // A request id on its own, with none of this menu's prefixes. The closest a
            // foreign item could get to being one of ours.
            request.id.as_str(),
            // And the submenu that *contains* the answers, which macOS never sends
            // because a submenu is not a control.
            &format!("{}{}", menu_bar::REQUEST, request.id.as_str()),
        ] {
            let answered = menu_bar::answer(&ws.state, item);
            assert!(
                matches!(answered, MenuAnswer::Elsewhere),
                "`{item}` was read as one of this menu's own: {answered:?}"
            );
        }

        assert!(
            ws.decisions(DESTRUCTIVE).is_empty(),
            "an item from another menu wrote a decision row"
        );
        assert!(
            tervin_app::commands::pending_request(&ws.state, &request.id).is_some(),
            "an item from another menu answered a real request"
        );
    }

    /// An empty workspace gets a sentence, not an empty menu.
    ///
    /// "Nothing is waiting" is the answer to the question somebody opened the menu to
    /// ask. A menu with one item in it and no explanation looks like a menu that failed
    /// to load.
    #[test]
    fn an_empty_deck_says_nothing_is_waiting_rather_than_showing_an_empty_menu() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        let menu = menu_bar::deck_menu_for(&ws.state);
        assert_eq!(
            ids(&menu),
            footer(),
            "an idle workspace offered something to decide"
        );
        assert!(
            menu.statements()
                .iter()
                .any(|s| s.contains("Nothing is waiting")),
            "an empty menu says nothing about being empty: {:?}",
            menu.statements()
        );
    }

    /// Past the bound, the menu says how many it is not showing.
    ///
    /// A menu that runs off the bottom of the screen is worse than one that stops, and a
    /// menu that stops silently is worse than both: the ninth request would simply not
    /// exist as far as this surface is concerned.
    #[test]
    fn more_requests_than_the_menu_draws_are_counted_rather_than_dropped() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();

        let held: Vec<ApprovalRequest> = (0..menu_bar::MOST_SHOWN + 2)
            .map(|_| ws.hold(DESTRUCTIVE))
            .collect();
        let menu = menu_bar::deck_menu_for(&ws.state);

        // One submenu and two answers each, for the first eight, plus the fixed part.
        assert_eq!(
            menu.ids().len(),
            menu_bar::MOST_SHOWN * 3 + footer().len(),
            "the menu drew {} items for {} requests",
            menu.ids().len(),
            held.len()
        );
        assert!(
            menu.statements()
                .iter()
                .any(|s| s.starts_with("2 more waiting")),
            "the two requests the menu left out are not accounted for: {:?}",
            menu.statements()
        );
    }

    /// The icon is a template image: alpha only, no colour, no count drawn into it.
    ///
    /// macOS paints a template image in whatever colour the menu bar is using, which is
    /// the only way one icon is legible in a light bar, a dark one, and under a desktop
    /// tint. A single non-zero colour channel switches that off — the icon stops
    /// inverting and stays black on a dark menu bar, where it disappears.
    #[test]
    fn the_menu_bar_icon_is_a_template_image_with_no_colour_in_it() {
        let rgba = menu_bar::mark_rgba();
        assert_eq!(
            rgba.len() as u32,
            menu_bar::MARK_WIDTH * menu_bar::MARK_HEIGHT * 4,
            "the bitmap is not the size it says it is"
        );
        let (pixels, _) = rgba.as_chunks::<4>();

        let coloured = pixels
            .iter()
            .filter(|px| px[0] != 0 || px[1] != 0 || px[2] != 0)
            .count();
        assert_eq!(
            coloured, 0,
            "{coloured} pixels carry a colour, so macOS will not tint the icon with the \
             menu bar"
        );

        // And it is a shape rather than a blank or a solid block: some of it is drawn and
        // some of it is not. A rasteriser that silently produced nothing would otherwise
        // pass every assertion above.
        let opaque = pixels.iter().filter(|px| px[3] == 255).count();
        let clear = pixels.iter().filter(|px| px[3] == 0).count();
        assert!(
            opaque > 0 && clear > 0,
            "the icon is not a shape: {opaque} pixels drawn, {clear} left clear"
        );
        // The bars' corners are arcs, so anti-aliasing is what stops them reading as a
        // staircase at 18 points.
        assert!(
            pixels.iter().any(|px| px[3] > 0 && px[3] < 255),
            "no pixel is partly covered, so the corners were drawn without anti-aliasing"
        );
    }

    /// The menu bar draws the logo's T: upright, and two bars that do not touch.
    ///
    /// The mark before it was the same two bars tilted, the crossbar by -7 degrees and the
    /// stem by 19, and crossing where they met. Both differences are visible in the alpha
    /// alone, which is all a template image has: an upright T is its own mirror image, and
    /// there are rows between the crossbar and the stem with nothing drawn in them. The
    /// tilted mark fails both, so this is the claim that the menu bar left the old brand.
    #[test]
    fn the_menu_bar_mark_is_an_upright_t_of_two_bars_that_do_not_touch() {
        let rgba = menu_bar::mark_rgba();
        let (width, height) = (
            menu_bar::MARK_WIDTH as usize,
            menu_bar::MARK_HEIGHT as usize,
        );
        let alpha = |x: usize, y: usize| i32::from(rgba[(y * width + x) * 4 + 3]);

        // One sub-sample of sixteen is the most that rounding at an edge can move a pixel.
        let lopsided = (0..height)
            .flat_map(|y| (0..width / 2).map(move |x| (x, y)))
            .filter(|&(x, y)| (alpha(x, y) - alpha(width - 1 - x, y)).abs() > 16)
            .count();
        assert_eq!(
            lopsided, 0,
            "{lopsided} pixels differ from their mirror image, so the mark is tilted"
        );

        let drawn: Vec<usize> = (0..height)
            .map(|y| (0..width).filter(|&x| alpha(x, y) > 0).count())
            .collect();
        let first = drawn.iter().position(|&n| n > 0).expect("nothing is drawn");
        let gap = first
            + drawn[first..]
                .iter()
                .position(|&n| n == 0)
                .expect("the mark runs off the bottom of the bitmap");
        let below = &drawn[gap..];
        let clear = below.iter().take_while(|&&n| n == 0).count();
        assert!(
            below[clear..].iter().any(|&n| n > 0),
            "nothing is drawn under the crossbar, so there is no stem"
        );
        // Counted on any ink at all, so an anti-aliased edge is part of its bar and a row
        // counted clear has nothing in it.
        assert!(
            clear >= 2,
            "{clear} clear rows between the bars, so they touch as the old mark's did"
        );
        let stem = below[clear..].iter().copied().max().unwrap_or(0);
        assert!(
            drawn[first..gap].iter().copied().max().unwrap_or(0) > 2 * stem,
            "the upper bar is not the wide one, so this is not a T"
        );
    }

    /// A command with a shell operator in it is drawn as the command, not as a mnemonic.
    ///
    /// muda reads `&` in a macOS menu title as an access-key marker and removes it, so
    /// `git commit && git push` would appear in the menu as `git commit  git push` —
    /// the surface whose whole purpose is that a person can see what they are approving,
    /// quietly showing them something else. Nothing else in the suite would notice: the
    /// model is right, the menu builds, and only the drawn string is wrong.
    #[test]
    fn a_command_with_a_shell_operator_is_drawn_as_the_command_it_is() {
        // What muda does to a title, from its own `strip_mnemonic`: `&&` becomes `&`,
        // and a lone `&` becomes nothing.
        fn as_drawn(title: &str) -> String {
            title
                .replace("&&", "\u{0}")
                .replace('&', "")
                .replace('\u{0}', "&")
        }

        for command in [
            "git commit && git push",
            "make build & tail -f log",
            "grep -r 'a && b' src/",
            "cargo test",
        ] {
            assert_eq!(
                as_drawn(&tervin_app::menu_label(command)),
                command,
                "the menu would misquote `{command}`"
            );
        }

        // And the check is not vacuous: an unescaped title really is mangled, which is
        // the whole reason `menu_label` exists.
        assert_ne!(as_drawn("git commit && git push"), "git commit && git push");
    }

    /// The signal the menu follows is one the application actually emits.
    ///
    /// `thread://state` is a string literal in `commands.rs` beside the payload it
    /// carries, and a second literal in `lib.rs` that listens for it. There is nothing to
    /// import and nothing that would fail to compile if one of them were renamed — the
    /// menu bar extra would simply stop keeping up, silently, which is the failure this
    /// whole surface can least afford.
    #[test]
    fn the_signal_the_menu_follows_is_one_the_app_actually_emits() {
        let src = concat!(env!("CARGO_MANIFEST_DIR"), "/src/");
        let emitted = std::fs::read_to_string(format!("{src}commands.rs"))
            .expect("this crate has a commands.rs");
        let listened =
            std::fs::read_to_string(format!("{src}lib.rs")).expect("this crate has a lib.rs");

        assert!(
            emitted.contains("\"thread://state\""),
            "`commands.rs` no longer emits `thread://state`, and the menu bar extra is \
             still listening for it"
        );
        assert!(
            listened.contains("const THREAD_STATE_EVENT: &str = \"thread://state\""),
            "`lib.rs` no longer listens for `thread://state`"
        );
        // Spec 050's third signal, the same arrangement.
        assert!(
            emitted.contains("\"pane://notification\""),
            "`commands.rs` no longer emits `pane://notification`"
        );
        assert!(
            listened.contains("const PANE_NOTIFICATION_EVENT: &str = \"pane://notification\""),
            "`lib.rs` no longer listens for `pane://notification`"
        );
        // The other half of the same claim, and the one that does not need a grep: the
        // banner's event is a constant, and this is it.
        assert_eq!(
            tervin_app::commands::APPROVAL_RESOLVED_EVENT,
            "rules://resolved"
        );
    }

    /// Spec 050 US1: a program's notification is listed, under a heading that says whose
    /// words they are, with the folder its pane is working in.
    #[test]
    fn a_program_notification_is_listed_under_its_own_heading_with_its_folder() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let pane = ws.open_pane("parser");

        menu_bar::note_program_notification(
            &ws.state,
            &pane,
            "Claude Code",
            "Claude needs your permission",
        );
        let menu = menu_bar::deck_menu_for(&ws.state);

        let row = format!("{}{}", menu_bar::NOTIFICATION, pane.as_str());
        assert_eq!(
            ids(&menu),
            [
                row.clone(),
                window("pane.focus.waiting"),
                menu_bar::MARK_READ.to_string()
            ]
            .into_iter()
            .chain(footer().into_iter().skip(1))
            .collect::<Vec<_>>(),
            "the menu is not the one notification, the way to it, marking it read, and the \
             fixed part"
        );
        let label = menu.label(&row).expect("the row has a label");
        assert!(
            label.starts_with("Claude Code: Claude needs your permission · parser · "),
            "the row does not say what the program said and where: {label}"
        );
        assert!(
            menu.statements().contains(&"From programs in your panes"),
            "a program's words are listed under no heading naming them as a program's: {:?}",
            menu.statements()
        );
        // The program's row only goes to its pane. It is not a request and offers no
        // answer, so nothing a program prints can look like a permission here.
        assert!(
            !ids(&menu)
                .iter()
                .any(|id| id.starts_with(menu_bar::REVIEW) || id.starts_with(menu_bar::DENY)),
            "a program's notification was offered an answer"
        );
    }

    /// One row per pane, the latest; the pane that notified last is first.
    #[test]
    fn one_pane_is_one_row_and_the_newest_pane_is_first() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let older = ws.open_pane("older");
        let newer = ws.open_pane("newer");

        menu_bar::note_program_notification(&ws.state, &older, "", "first");
        std::thread::sleep(std::time::Duration::from_millis(5));
        menu_bar::note_program_notification(&ws.state, &newer, "", "second");
        std::thread::sleep(std::time::Duration::from_millis(5));
        menu_bar::note_program_notification(&ws.state, &older, "", "third");

        let menu = menu_bar::deck_menu_for(&ws.state);
        let rows: Vec<String> = ids(&menu)
            .into_iter()
            .filter(|id| id.starts_with(menu_bar::NOTIFICATION))
            .collect();
        assert_eq!(
            rows,
            vec![
                format!("{}{}", menu_bar::NOTIFICATION, older.as_str()),
                format!("{}{}", menu_bar::NOTIFICATION, newer.as_str()),
            ],
            "the rows are not one per pane, newest first"
        );
        let label = menu.label(&rows[0]).expect("the row has a label");
        assert!(
            label.starts_with("third · older · "),
            "the pane's row is not its latest notification: {label}"
        );
    }

    /// What a program wrote is cleaned the way its banner is before the menu shows it.
    #[test]
    fn a_programs_text_reaches_the_menu_cleaned_and_capped() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let pane = ws.open_pane("work");

        let long = "x".repeat(200);
        menu_bar::note_program_notification(&ws.state, &pane, "Bu\u{202E}ild\u{7}", &long);
        let menu = menu_bar::deck_menu_for(&ws.state);
        let label = menu
            .label(&format!("{}{}", menu_bar::NOTIFICATION, pane.as_str()))
            .expect("the row has a label");

        assert!(
            label.starts_with("Build: xxx"),
            "a control or text-direction character reached the menu: {label:?}"
        );
        assert!(
            label.chars().count() < 120,
            "a program's text was not capped: {} characters",
            label.chars().count()
        );
    }

    /// Pressing a row goes to its pane, through the event a banner click already uses,
    /// and the row is gone.
    #[test]
    fn pressing_a_notification_goes_to_its_pane_and_marks_it_read() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let pane = ws.open_pane("work");
        menu_bar::note_program_notification(&ws.state, &pane, "Build", "done");
        let row = format!("{}{}", menu_bar::NOTIFICATION, pane.as_str());

        let answered = menu_bar::answer(&ws.state, &row);

        let MenuAnswer::FocusPane(focused) = answered else {
            panic!("pressing a notification did not go to its pane: {answered:?}");
        };
        assert_eq!(focused, pane.as_str());
        assert!(
            !ids(&menu_bar::deck_menu_for(&ws.state)).contains(&row),
            "a notification that was opened is still listed"
        );
    }

    /// A closed pane takes its row with it.
    #[test]
    fn closing_a_pane_drops_its_notification() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let pane = ws.open_pane("work");
        menu_bar::note_program_notification(&ws.state, &pane, "Build", "done");

        // What `pty_close` does to the registry.
        ws.state.panes.write().remove(&pane);

        assert_eq!(
            ids(&menu_bar::deck_menu_for(&ws.state)),
            footer(),
            "a notification from a closed pane is still listed"
        );
    }

    /// Mark read empties the list, and is offered only when there is a list.
    #[test]
    fn marking_read_empties_the_list_and_is_offered_only_when_there_is_something_to_mark() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let idle = menu_bar::deck_menu_for(&ws.state);
        assert!(
            !ids(&idle).contains(&menu_bar::MARK_READ.to_string()),
            "mark read is offered with nothing to mark"
        );
        assert!(
            idle.statements().contains(&"No program has notified you."),
            "an empty list says nothing about being empty: {:?}",
            idle.statements()
        );

        for folder in ["a", "b"] {
            let pane = ws.open_pane(folder);
            menu_bar::note_program_notification(&ws.state, &pane, "Build", "done");
        }
        let answered = menu_bar::answer(&ws.state, menu_bar::MARK_READ);

        assert!(
            matches!(answered, MenuAnswer::MarkedRead),
            "mark read did not report marking: {answered:?}"
        );
        assert_eq!(
            ids(&menu_bar::deck_menu_for(&ws.state)),
            footer(),
            "notifications marked read are still listed"
        );
    }

    /// The window actions are keymap ids the window already runs, and the menu sends no
    /// other.
    ///
    /// `menu://action` reaches `runAction`, the function a keystroke reaches, so what it
    /// can do is bounded by what the host lets through. An id outside the list is not one
    /// of this menu's items at all.
    #[test]
    fn the_window_actions_are_the_keymaps_own_ids_and_nothing_else_is_sent() {
        let keymap = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../ui/src/lib/keymap.ts"
        ))
        .expect("the window has a keymap");

        for (action, _label) in menu_bar::WINDOW_ACTIONS {
            assert!(
                keymap.contains(&format!("id: \"{action}\"")),
                "`{action}` is not an action the window's keymap defines"
            );
            let menu_bar::MenuAction::Window(sent) = menu_bar::action_for(&window(action)) else {
                panic!("`{action}` is not read as a window action");
            };
            assert_eq!(sent, *action);
        }
        for refused in ["terminal.sendText", "pane.close", "agent.approve", ""] {
            assert!(
                matches!(
                    menu_bar::action_for(&window(refused)),
                    menu_bar::MenuAction::Elsewhere
                ),
                "`{refused}` would be sent to the window"
            );
        }
    }

    /// The events the menu emits are ones the window listens for.
    #[test]
    fn the_window_listens_for_the_events_the_menu_emits() {
        let ui = concat!(env!("CARGO_MANIFEST_DIR"), "/../../ui/src/");
        let api = std::fs::read_to_string(format!("{ui}lib/api.ts")).expect("api.ts");
        let app = std::fs::read_to_string(format!("{ui}App.tsx")).expect("App.tsx");
        for (event, name) in [
            (menu_bar::MENU_ACTION_EVENT, "MENU_ACTION_EVENT"),
            (menu_bar::ATTENTION_CLEARED_EVENT, "ATTENTION_CLEARED_EVENT"),
            // #358: a Stop from here re-reads the registry in the window.
            (menu_bar::THREAD_STOPPED_EVENT, "THREAD_STOPPED_EVENT"),
        ] {
            assert!(
                api.contains(&format!("export const {name} = \"{event}\"")),
                "`api.ts` does not name `{event}` as `{name}`"
            );
            assert!(
                app.contains(&format!("api.{name}")),
                "`App.tsx` does not listen for `{event}`"
            );
        }
    }

    /// Settings, then macOS's own Quit, are the last two lines.
    #[test]
    fn the_menu_ends_with_settings_and_quit() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let menu = menu_bar::deck_menu_for(&ws.state);

        let tail = &menu.entries[menu.entries.len() - 2..];
        let [Entry::Item(settings), Entry::Quit] = tail else {
            panic!("the menu does not end with Settings and Quit: {tail:?}");
        };
        assert_eq!(settings.id, window("settings.open"));
        assert_eq!(settings.label, "Settings…");
    }

    #[test]
    fn sleepy_mode_is_next_to_keep_awake_and_starts_the_saver() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let menu = menu_bar::deck_menu_for(&ws.state);
        let id = "tervin.menu.sleepy-mode";
        assert_eq!(menu.label(id), Some("Sleepy Mode"));
        assert!(menu
            .ids()
            .windows(2)
            .any(|pair| pair == [id, menu_bar::KEEP_AWAKE]));
        assert!(matches!(
            menu_bar::answer(&ws.state, id),
            MenuAnswer::SleepyMode
        ));
    }

    #[test]
    fn keep_awake_sleepy_mode_releases_the_display_without_changing_the_idle_sleep_choice() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        keep_awake::set(&ws.state, true).unwrap();
        let listed = |kind: &str, name: &str| {
            let out = std::process::Command::new("/usr/bin/pmset")
                .args(["-g", "assertions"])
                .output()
                .unwrap();
            assert!(out.status.success());
            let pid = format!("pid {}(", std::process::id());
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .any(|line| line.contains(&pid) && line.contains(kind) && line.contains(name))
        };
        let display = || listed("PreventUserIdleDisplaySleep", "Tervin Sleepy Mode");
        let system = || listed("PreventUserIdleSystemSleep", keep_awake::NAME);
        assert!(system());
        assert!(!display());

        let sleepy = keep_awake::Assertion::take_display().unwrap();
        assert!(display());
        drop(sleepy);

        assert!(!display());
        assert!(system());
        assert_eq!(
            ws.state
                .store
                .kv_get(keep_awake::SETTING)
                .unwrap()
                .as_deref(),
            Some("on")
        );
        assert_eq!(
            menu_bar::deck_menu_for(&ws.state).toggled(menu_bar::KEEP_AWAKE),
            Some(true)
        );
    }

    /// The line under the checkmark says what an idle-sleep assertion does not hold.
    #[test]
    fn keep_awake_says_what_it_does_not_hold() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let menu = menu_bar::deck_menu_for(&ws.state);

        assert_eq!(menu.label(menu_bar::KEEP_AWAKE), Some("Keep Mac Awake"));
        assert!(
            menu.statements()
                .iter()
                .any(|s| s.contains("display can still sleep") && s.contains("lid")),
            "nothing says the display and the lid are outside it: {:?}",
            menu.statements()
        );
    }

    /// The checkmark is whether Tervin holds the assertion, and the choice survives a
    /// relaunch.
    #[test]
    fn keep_awake_is_remembered_and_the_checkmark_reads_what_is_held() {
        let _guard = one_at_a_time();
        let ws = Workspace::open();
        let checked = || menu_bar::deck_menu_for(&ws.state).toggled(menu_bar::KEEP_AWAKE);
        assert_eq!(checked(), Some(false));

        let answered = menu_bar::answer(&ws.state, menu_bar::KEEP_AWAKE);
        assert!(
            matches!(answered, MenuAnswer::KeepAwake(Ok(()))),
            "switching it on did not take the assertion: {answered:?}"
        );
        assert_eq!(checked(), Some(true));

        // What quitting does: the assertion goes with the process. The checkmark follows
        // what is held, not what was chosen.
        drop(ws.state.keep_awake.lock().take());
        assert_eq!(
            checked(),
            Some(false),
            "the checkmark says the Mac is held awake when nothing holds it"
        );
        // And the next launch takes it again.
        keep_awake::restore(&ws.state);
        assert_eq!(checked(), Some(true), "the choice was not remembered");

        menu_bar::answer(&ws.state, menu_bar::KEEP_AWAKE);
        keep_awake::restore(&ws.state);
        assert_eq!(
            checked(),
            Some(false),
            "switched off, it came back at the next launch"
        );
    }

    /// Against the real power manager: while held, `pmset` lists Tervin's assertion from
    /// this process; released, it is gone.
    #[test]
    fn keep_awake_holds_a_real_assertion_and_releasing_it_removes_it() {
        let _guard = one_at_a_time();
        fn listed() -> Option<bool> {
            let out = std::process::Command::new("/usr/bin/pmset")
                .args(["-g", "assertions"])
                .output()
                .ok()?;
            let text = String::from_utf8_lossy(&out.stdout);
            let pid = format!("pid {}(", std::process::id());
            Some(text.lines().any(|line| {
                line.contains(&pid)
                    && line.contains("PreventUserIdleSystemSleep")
                    && line.contains(keep_awake::NAME)
            }))
        }
        // No `pmset` means no power manager to ask, which is not a failure of this code.
        let Some(before) = listed() else { return };
        assert!(!before, "an assertion was held before one was taken");

        let held = keep_awake::Assertion::take().expect("macOS refused the assertion");
        assert_eq!(listed(), Some(true), "pmset does not list the assertion");

        drop(held);
        assert_eq!(listed(), Some(false), "the assertion outlived its release");
    }
}
