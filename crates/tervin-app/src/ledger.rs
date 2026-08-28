//! Turning what Tervin observed into ledger rows.
//!
//! `block_engine::run` owns what a [`Run`] *is* and how it is sealed; this module owns
//! the much narrower question of **when Tervin knows enough to write one**. The two are
//! separate because the first is a pure data structure with no opinion about Tervin, and
//! the second is entirely opinion — every function here is an argument about what can
//! honestly be claimed from what was seen.
//!
//! ## Two moments, and no others
//!
//! A row is written once, at the moment the outcome is known, and never updated — the
//! chain cannot survive a mutation. There are exactly two moments where an outcome
//! becomes known:
//!
//!  1. **A Block finishes.** Something ran and Tervin watched it end.
//!  2. **A gate refuses.** Something did not run, and Tervin is the reason.
//!
//! Nothing else writes here. In particular, an *allowed* action does not get a row when
//! it is allowed — it gets one when it finishes, as a Block, because until then there is
//! no outcome to record and a row saying "allowed" would be a row about a decision rather
//! than about a thing that happened.
//!
//! ## Under-claiming on purpose
//!
//! The gate on a command Run is read back out of the audit table, which is where the
//! arbiter already wrote it. When no audit row is found, the Run says
//! [`Gate::Ungated`] — "no rule asked about this" — which is exactly true for a command a
//! person typed at a prompt and is the *weakest* thing that can be said about anything
//! else. That direction is deliberate: over-claiming here would put "Tervin approved
//! this" beside an action nothing ever gated, in the one record the product asks to be
//! believed about. A ledger that occasionally understates its own involvement is
//! recoverable; one that overstates it is the whole product broken.
//!
//! **That safeguard is about the gate and has never covered the actor**, and the
//! difference is the reason [`crate::origin`] exists. `Gate::Ungated` on something Tervin
//! did gate says less than the truth; [`Actor::Human`] on a command a trigger dispatched
//! says something else entirely — *a person at a prompt in this window* — about work
//! nobody was present for. There is no under-claiming direction available for a name. So
//! the actor is read from the two things that are evidence: the Thread a Block carries,
//! and a dispatch an unattended route left behind *after its bytes were seen going to a
//! pane*, matched in that pane, consumed once and expiring. Where neither answers, the row
//! is still [`Actor::Human`], which is what it was for all of them before.

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::{Block, BlockStatus, Store};
use tervin_core::{RunId, ThreadId};

use crate::origin::PendingOrigins;

/// How a Block's status reads as a ledger outcome.
///
/// `Running` and `Unknown` both become [`Outcome::Unobserved`], and that is the honest
/// pair rather than a shrug. A Block still marked `Running` when its pane went away
/// ended in a way nobody saw; a shell that exited mid-command leaves `Unknown`. Neither
/// is a failure — calling them one would put a red row in the ledger for work that may
/// well have succeeded — and neither is a success.
fn outcome_of(status: BlockStatus) -> Outcome {
    match status {
        BlockStatus::Succeeded => Outcome::Ok,
        BlockStatus::Failed => Outcome::Failed,
        BlockStatus::Interrupted => Outcome::Interrupted,
        BlockStatus::Running | BlockStatus::Unknown => Outcome::Unobserved,
    }
}

/// Who ran a Block.
///
/// Three answers and an order, and the order is what makes each of them evidence rather
/// than a guess.
///
/// **A Block carrying a `thread_id` was run by an agent**, and the runtime's own id names
/// which one — read from the stored Thread rather than guessed, because one arbiter
/// serves every adapter and a hardcoded name would attribute a Gemini session's command
/// to Claude Code. A Thread that cannot be read back still names an agent: the id is a
/// worse label than the runtime's name and a far better one than `human`, which would put
/// an agent's command in the user's own name. This is asked first because it is the only
/// answer the Block itself carries, and nothing else may overrule it.
///
/// **A Block with no Thread may still be nobody's.** A trigger fires from a line of
/// output and a control-socket verb arrives from another process, and both dispatch a
/// command line into a pane with the user elsewhere. Neither leaves anything on the
/// Block, so the dispatch is matched to it by [`PendingOrigins::claim`] — in the pane its
/// bytes were seen going to, narrowly, once, and inside a window. A command the rules
/// merely *allowed* is not one of them: the third answer below is what an unsent dispatch
/// gets, because that Block is somebody typing. What the match will and will not rule out
/// is that module's header.
///
/// **Everything else is [`Actor::Human`]**, which is what a command typed at a prompt in
/// this window actually is.
fn actor_of(store: &Store, origins: &PendingOrigins, block: &Block) -> Actor {
    let Some(thread_id) = block.thread_id.as_ref() else {
        return origins.claim(block).unwrap_or(Actor::Human);
    };
    let runtime_id = store
        .get_thread(thread_id)
        .ok()
        .flatten()
        .map(|thread| thread.agent.runtime_id)
        .unwrap_or_else(|| thread_id.as_str().to_string());
    Actor::Agent { runtime_id }
}

/// Record a Block that has finished.
///
/// Returns without writing for a Block that has not ended. `ended_at` is the field that
/// decides, rather than `status`: a Block can be marked `Unknown` and still have an end
/// stamp, and one with no end stamp has not finished however it is labelled. Writing a
/// row for work still in flight would mean updating it later, and the chain cannot
/// survive that.
///
/// A failure to write is returned rather than swallowed, so the caller can say so. The
/// caller is on a background thread with a Block already persisted, so it logs — but the
/// decision about how loud to be belongs there and not here.
///
/// `origins` is spent by this call and only by it, which is why it is a parameter rather
/// than something read from a global: a dispatch attributes one row, and the one function
/// that writes rows is the one that may take it.
pub fn record_block(
    store: &Store,
    origins: &PendingOrigins,
    block: &Block,
) -> Result<Option<RunId>, block_engine::StoreError> {
    // Ahead of the claim, deliberately. A Block still in flight gets no row, and a claim
    // taken here would be spent on a Block that nothing was written for — the dispatch
    // would then be gone by the time the same Block finished, and the row it eventually
    // got would say `human`.
    let Some(ended_at) = block.ended_at else {
        return Ok(None);
    };

    // Looked up by the command line, which is what the arbiter classified and what it
    // wrote into the audit row. An agent's command reaching a pane unchanged is the
    // ordinary case; where it does not match, no gate is found and the row under-claims,
    // which is the direction this module is documented to fail in.
    let gate = block
        .thread_id
        .as_ref()
        .and_then(|thread_id| store.gate_for(thread_id, &block.command).ok().flatten())
        .unwrap_or(Gate::Ungated);

    let run = Run {
        id: RunId::new(),
        // Not yet linked. An agent turn is not a durable object in this build — there is
        // no id for the turn a command belonged to — so this is `None` rather than
        // pointed at the Thread, which is a conversation and not a run. Filling it with
        // the nearest available id would make the ledger claim a parent relationship it
        // does not have.
        parent_id: None,
        actor: actor_of(store, origins, block),
        intent: block.command.clone(),
        cwd: block.cwd.clone(),
        repo_root: block.git.repo_root.clone(),
        // A Block does not record which worktree it was confined to; the Thread does.
        // Left absent rather than filled from the repo root, which is a different place.
        worktree: None,
        branch: block.git.branch.clone(),
        started_at: block.started_at,
        ended_at,
        exit_code: block.exit_code,
        outcome: outcome_of(block.status),
        gate,
        thread_id: block.thread_id.clone(),
        block_id: Some(block.id.clone()),
        cost_json: None,
    };
    let sealed = store.append_run(&run)?;
    Ok(Some(sealed.run.id))
}

/// Record an action a gate stopped, or let go of before anybody answered.
///
/// The half of the ledger that a record of executions cannot contain. "An agent asked to
/// do this and was refused" is exactly what somebody opens the ledger to find, and a
/// table holding only what ran would be one with the refusals edited out.
///
/// `started_at` and `ended_at` are the same instant, and that is not a placeholder: the
/// thing being recorded is a decision, which took no time that Tervin measured, and
/// nothing ran between them. `exit_code` is `None` for the same reason — there was no
/// process to exit.
#[allow(
    clippy::too_many_arguments,
    reason = "the arguments are the row's own columns, and a struct here would be a \
              second shape for `Run` that every caller would have to fill in twice"
)]
pub fn record_refusal(
    store: &Store,
    thread_id: &ThreadId,
    runtime_id: &str,
    action: &str,
    cwd: &str,
    ground: &rules_engine::Ground,
    gate: Gate,
) -> Result<RunId, block_engine::StoreError> {
    let at = tervin_core::now();
    let run = Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Agent {
            runtime_id: runtime_id.to_string(),
        },
        intent: action.to_string(),
        cwd: cwd.to_string(),
        repo_root: ground.project_root.clone(),
        worktree: ground.worktree_root.clone(),
        // Not known here. The arbiter is handed a working directory and a set of roots,
        // not a branch, and reading one would mean running `git` inside the agent's
        // blocking path.
        branch: None,
        started_at: at,
        ended_at: at,
        exit_code: None,
        outcome: Outcome::Refused,
        gate,
        thread_id: Some(thread_id.clone()),
        block_id: None,
        cost_json: None,
    };
    Ok(store.append_run(&run)?.run.id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::run::Verification;

    fn store() -> (Store, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        (store, dir)
    }

    fn finished(command: &str, status: BlockStatus, exit: Option<i32>) -> Block {
        let mut block = Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            command,
            "/tmp/project",
            "local",
        );
        block.ended_at = Some(tervin_core::now());
        block.status = status;
        block.exit_code = exit;
        block.git.repo_root = Some("/tmp/project".to_string());
        block.git.branch = Some("main".to_string());
        block
    }

    /// The same Block in a named pane, which is what an attribution turns on.
    fn finished_in(pane: &tervin_core::PaneId, command: &str) -> Block {
        let mut block = finished(command, BlockStatus::Succeeded, Some(0));
        block.pane_id = pane.clone();
        block
    }

    /// Who the ledger says ran the most recent thing it recorded.
    fn newest_actor(store: &Store) -> Actor {
        store.recent_runs(1).unwrap()[0].run.actor.clone()
    }

    /// A trigger's whole dispatch, both halves of it: Tervin Rules allowed the command,
    /// and then `lib/steprunner.ts` wrote the line and its return to a pane. Spelled out
    /// in the tests rather than wrapped in one call because the second half is the half
    /// that makes any of it claimable — see [`crate::origin`].
    fn dispatched_by_trigger(
        origins: &PendingOrigins,
        name: &str,
        command: &str,
        pane: &tervin_core::PaneId,
        at: tervin_core::Timestamp,
    ) {
        origins.gated_for_trigger(name, command, "/tmp/project", at);
        origins.written_to_a_pane(pane.as_str(), format!("{command}\r").as_bytes());
    }

    #[test]
    fn a_command_a_person_typed_is_recorded_as_theirs_and_as_ungated() {
        // No Thread, so no agent — and no rule asked about it, which is what `Ungated`
        // says. This is the ordinary row, and getting it wrong would mislabel most of the
        // ledger.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let block = finished("cargo test", BlockStatus::Succeeded, Some(0));
        record_block(&store, &origins, &block)
            .unwrap()
            .expect("a row");

        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.actor, Actor::Human);
        assert_eq!(rows[0].run.gate, Gate::Ungated);
        assert_eq!(rows[0].run.outcome, Outcome::Ok);
        assert_eq!(rows[0].run.block_id.as_ref(), Some(&block.id));
    }

    #[test]
    fn a_block_that_has_not_ended_is_not_in_the_ledger_at_all() {
        // Writing it would mean updating it when it finishes, and the chain cannot
        // survive an update. `ended_at` decides rather than `status`, because a Block can
        // be labelled `Unknown` and still have an end stamp.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let mut running = finished("sleep 100", BlockStatus::Running, None);
        running.ended_at = None;
        assert_eq!(record_block(&store, &origins, &running).unwrap(), None);
        assert!(store.recent_runs(10).unwrap().is_empty());
    }

    #[test]
    fn a_command_whose_end_nobody_saw_is_unobserved_rather_than_failed() {
        // A shell killed mid-command. Calling it a failure would put a red row in the
        // ledger for work that may well have succeeded.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let block = finished("make", BlockStatus::Unknown, None);
        record_block(&store, &origins, &block).unwrap();
        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
        assert_eq!(rows[0].run.exit_code, None);
    }

    #[test]
    fn an_agents_command_names_the_runtime_that_ran_it_and_never_the_user() {
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("gemini-acp", "Gemini", tervin_core::Tier::Structured),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();

        let mut block = finished("ls -la", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &origins, &block).unwrap();

        let rows = store.recent_runs(1).unwrap();
        assert_eq!(
            rows[0].run.actor,
            Actor::Agent {
                runtime_id: "gemini-acp".to_string()
            }
        );
    }

    #[test]
    fn a_gate_that_was_recorded_is_the_gate_the_run_reports() {
        // The ledger and the audit trail must not disagree about whether a gate was real,
        // which is why the gate is read back out of the audit table rather than kept in a
        // second place.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new(
                "claude-code",
                "Claude Code",
                tervin_core::Tier::Structured,
            ),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();
        store
            .append_audit(
                Some(&thread.id),
                "tervin",
                "rm -rf ./build",
                "decided",
                Some("allowed"),
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();

        let mut block = finished("rm -rf ./build", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &origins, &block).unwrap();

        assert_eq!(
            store.recent_runs(1).unwrap()[0].run.gate,
            Gate::EnforcedAllow
        );
    }

    #[test]
    fn an_action_with_no_recorded_gate_under_claims_rather_than_over_claims() {
        // The direction this module is documented to fail in. Over-claiming would put
        // "Tervin approved this" beside an action nothing ever gated.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::EnhancedCli),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();
        let mut block = finished("npm install", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &origins, &block).unwrap();

        let gate = store.recent_runs(1).unwrap()[0].run.gate;
        assert_eq!(gate, Gate::Ungated);
        assert!(
            !gate.was_enforceable(),
            "an ungated run must never read as gated"
        );
    }

    #[test]
    fn a_held_request_that_was_still_being_decided_is_not_read_as_a_decision() {
        // `held` is the row written on the way *into* a wait. Reading it as a gate
        // outcome would report a decision that had not been taken.
        let (store, _dir) = store();
        let thread = tervin_core::ThreadId::new();
        store
            .append_audit(
                Some(&thread),
                "tervin",
                "rm -rf /",
                "decided",
                Some("held"),
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();
        assert_eq!(store.gate_for(&thread, "rm -rf /").unwrap(), None);
    }

    #[test]
    fn a_refusal_is_written_with_nothing_having_run() {
        // The half a record of executions cannot contain.
        let (store, _dir) = store();
        let thread = tervin_core::ThreadId::new();
        let ground = rules_engine::Ground {
            cwd: "/tmp/project".to_string(),
            worktree_root: Some("/tmp/project/wt/thr1".to_string()),
            project_root: Some("/tmp/project".to_string()),
            home: None,
        };
        record_refusal(
            &store,
            &thread,
            "claude-code",
            "rm -rf /",
            "/tmp/project",
            &ground,
            Gate::EnforcedDeny,
        )
        .unwrap();

        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.outcome, Outcome::Refused);
        assert_eq!(rows[0].run.gate, Gate::EnforcedDeny);
        assert_eq!(
            rows[0].run.exit_code, None,
            "nothing ran, so nothing exited"
        );
        assert_eq!(
            rows[0].run.block_id, None,
            "nothing ran, so there is no Block"
        );
        assert_eq!(
            rows[0].run.worktree.as_deref(),
            Some("/tmp/project/wt/thr1")
        );
    }

    #[test]
    fn a_command_a_trigger_dispatched_is_filed_under_the_triggers_name() {
        // The defect this module had: a trigger fires from a line of output with nobody
        // present, and every command it ran was recorded as a person at a prompt in this
        // window. `Actor::Trigger` had no producer in the workspace at all.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );
    }

    #[test]
    fn a_command_the_control_socket_submitted_names_the_tool_that_said_it_sent_it() {
        // A self-report, and the row frames it as one: a socket cannot prove who connected
        // to it, only that the connecting process runs as this user. What it must not say
        // is that the person at the keyboard typed it.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            pane.as_str(),
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "make release")).unwrap();

        assert_eq!(
            newest_actor(&store),
            Actor::External {
                tool: "deploy.sh".to_string()
            }
        );
    }

    #[test]
    fn a_person_running_the_same_command_in_the_same_pane_afterwards_is_still_the_person() {
        // **The test that matters most.** A trigger ran `pnpm build`; a moment later the
        // user runs `pnpm build` themselves at that same prompt, which is the ordinary
        // thing to do after watching one fail. Filing the second row under the trigger's
        // name is a worse defect than the one being fixed — the first is a wrong default,
        // this would be Tervin putting a person's command in something else's name. What
        // stops it is that a dispatch attributes one Block and is then spent.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "pnpm build",
            &pane,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "pnpm build")).unwrap();
        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );

        record_block(&store, &origins, &finished_in(&pane, "pnpm build")).unwrap();
        assert_eq!(
            newest_actor(&store),
            Actor::Human,
            "a second identical command took a name that had already been spent"
        );
    }

    #[test]
    fn a_dispatch_nobody_claimed_does_not_put_its_name_on_a_later_command() {
        // A trigger whose command reached the pty and never reached a prompt leaves a
        // dispatch behind. It has to stop being claimable, or it sits there waiting to
        // attribute whatever the user types next that happens to read the same.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            tervin_core::now() - chrono::Duration::minutes(5),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt")).unwrap();

        assert_eq!(newest_actor(&store), Actor::Human);
    }

    #[test]
    fn a_command_the_rules_allowed_a_trigger_to_run_and_nobody_sent_is_the_users() {
        // The one this route has to get right and could not before. A trigger's step was
        // allowed and then not submitted — `lib/steprunner.ts` re-checks the line, the
        // pane and the cancellation flag after the gate answers, and any of those ends the
        // run with nothing written. The user runs the command themselves a moment later,
        // which is the ordinary thing to do after watching a trigger propose one. Filing
        // *their* row under the trigger's name is worse than the wrong default this
        // module replaces: the first is a bad guess about an unattended command, this is
        // Tervin saying a person did not do something they did.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger(
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(
            newest_actor(&store),
            Actor::Human,
            "a command nothing was written for was filed under a trigger's name"
        );
    }

    #[test]
    fn a_dispatch_does_not_name_a_command_that_ran_at_another_prompt() {
        // The same command line, in the same directory, in a pane the dispatch never
        // touched — two windows open on one project is the ordinary way to have that.
        // Before the pane was known this took the trigger's name, and the trigger's own
        // Block, finishing second, was then filed as the user's: two rows wrong, and the
        // one that mattered was the person's.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let (theirs, mine) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &theirs,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&mine, "cargo fmt")).unwrap();
        assert_eq!(newest_actor(&store), Actor::Human);

        record_block(&store, &origins, &finished_in(&theirs, "cargo fmt")).unwrap();
        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            },
            "the dispatch's own block was left as the user's"
        );
    }

    #[test]
    fn a_command_no_dispatch_accounts_for_is_recorded_exactly_as_it_was_before() {
        // The behaviour this change must not move. A queue with something in it that does
        // not describe this Block leaves the row where it was: the user's.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo clippy")).unwrap();

        let row = &store.recent_runs(1).unwrap()[0].run;
        assert_eq!(row.actor, Actor::Human);
        assert_eq!(
            row.gate,
            Gate::Ungated,
            "nothing about the actor may move what the row says about the gate"
        );
    }

    #[test]
    fn everything_this_module_writes_leaves_the_chain_intact() {
        // The claim that matters most about the writers: whatever they put in, the seal
        // still verifies. A field that serialised one way on write and another on read
        // would break it, and would look like tampering.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::ThreadId::new();
        let ground = rules_engine::Ground::default();
        let now = tervin_core::now();
        record_block(
            &store,
            &origins,
            &finished("ls", BlockStatus::Succeeded, Some(0)),
        )
        .unwrap();
        record_refusal(
            &store,
            &thread,
            "claude-code",
            "rm -rf /",
            "/tmp",
            &ground,
            Gate::EnforcedUnanswered,
        )
        .unwrap();
        record_block(
            &store,
            &origins,
            &finished("git status", BlockStatus::Failed, Some(1)),
        )
        .unwrap();

        // The two arms this module only started producing here, and the reason they are in
        // this test rather than only in their own: an actor is stored as two columns and
        // rebuilt from them by `Actor::from_columns`, so a name that did not survive the
        // round trip would change the hash the verification recomputes and would surface
        // as the ledger reporting itself tampered with.
        let trigger_pane = tervin_core::PaneId::new();
        let tool_pane = tervin_core::PaneId::new();
        dispatched_by_trigger(&origins, "Rust error", "cargo fmt", &trigger_pane, now);
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            tool_pane.as_str(),
            now,
        );
        record_block(&store, &origins, &finished_in(&trigger_pane, "cargo fmt")).unwrap();
        record_block(&store, &origins, &finished_in(&tool_pane, "make release")).unwrap();

        let rows = store.recent_runs(2).unwrap();
        assert_eq!(
            rows[0].run.actor,
            Actor::External {
                tool: "deploy.sh".to_string()
            }
        );
        assert_eq!(
            rows[1].run.actor,
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );
        assert_eq!(
            store.verify_ledger().unwrap(),
            Verification::Intact { checked: 5 }
        );
    }
}
