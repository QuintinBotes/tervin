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

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::{Block, BlockStatus, Store};
use tervin_core::{RunId, ThreadId};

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
/// A Block carrying a `thread_id` was run by an agent, and the runtime's own id names
/// which one — read from the stored Thread rather than guessed, because one arbiter
/// serves every adapter and a hardcoded name would attribute a Gemini session's command
/// to Claude Code. A Thread that cannot be read back still names an agent: the id is a
/// worse label than the runtime's name and a far better one than `human`, which would put
/// an agent's command in the user's own name.
fn actor_of(store: &Store, thread_id: Option<&ThreadId>) -> Actor {
    let Some(thread_id) = thread_id else {
        return Actor::Human;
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
pub fn record_block(
    store: &Store,
    block: &Block,
) -> Result<Option<RunId>, block_engine::StoreError> {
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
        actor: actor_of(store, block.thread_id.as_ref()),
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

    #[test]
    fn a_command_a_person_typed_is_recorded_as_theirs_and_as_ungated() {
        // No Thread, so no agent — and no rule asked about it, which is what `Ungated`
        // says. This is the ordinary row, and getting it wrong would mislabel most of the
        // ledger.
        let (store, _dir) = store();
        let block = finished("cargo test", BlockStatus::Succeeded, Some(0));
        record_block(&store, &block).unwrap().expect("a row");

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
        let mut running = finished("sleep 100", BlockStatus::Running, None);
        running.ended_at = None;
        assert_eq!(record_block(&store, &running).unwrap(), None);
        assert!(store.recent_runs(10).unwrap().is_empty());
    }

    #[test]
    fn a_command_whose_end_nobody_saw_is_unobserved_rather_than_failed() {
        // A shell killed mid-command. Calling it a failure would put a red row in the
        // ledger for work that may well have succeeded.
        let (store, _dir) = store();
        let block = finished("make", BlockStatus::Unknown, None);
        record_block(&store, &block).unwrap();
        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
        assert_eq!(rows[0].run.exit_code, None);
    }

    #[test]
    fn an_agents_command_names_the_runtime_that_ran_it_and_never_the_user() {
        let (store, _dir) = store();
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("gemini-acp", "Gemini", tervin_core::Tier::Structured),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();

        let mut block = finished("ls -la", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &block).unwrap();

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
        record_block(&store, &block).unwrap();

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
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::EnhancedCli),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();
        let mut block = finished("npm install", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &block).unwrap();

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
    fn everything_this_module_writes_leaves_the_chain_intact() {
        // The claim that matters most about the writers: whatever they put in, the seal
        // still verifies. A field that serialised one way on write and another on read
        // would break it, and would look like tampering.
        let (store, _dir) = store();
        let thread = tervin_core::ThreadId::new();
        let ground = rules_engine::Ground::default();
        record_block(&store, &finished("ls", BlockStatus::Succeeded, Some(0))).unwrap();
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
            &finished("git status", BlockStatus::Failed, Some(1)),
        )
        .unwrap();

        assert_eq!(
            store.verify_ledger().unwrap(),
            Verification::Intact { checked: 3 }
        );
    }
}
