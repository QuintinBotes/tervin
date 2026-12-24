//! Arenas on a real board file (spec 031): what a lane claims, and what a pick and a verdict do.

use tervin_core::{now, GateKind, ThreadId, Verdict};
use tervin_work::{
    ArenaLane, ArenaOpinion, Filing, Isolation, LaneOutcome, MoveActor, NewCard, ShownLane, Store,
    Task, TaskStatus,
};

const PORTS: std::ops::RangeInclusive<u16> = 50000..=50009;

fn card(board: &Store) -> Task {
    let card = NewCard {
        title: "Compare two hosts".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: Isolation::Worktree,
        criteria: Vec::new(),
    };
    let filing = Filing {
        project_root: "/project",
        spec_id: None,
        plan_id: None,
        key_prefix: "ARE",
        actor: &MoveActor::Person,
        at: now(),
        cards: &[card],
    };
    board.file(&filing).unwrap().tasks.remove(0)
}

fn lanes(of: usize) -> Vec<ArenaLane> {
    ["a", "b", "c", "d"][..of]
        .iter()
        .map(|letter| ArenaLane {
            letter: (*letter).into(),
            thread_id: ThreadId::new(),
            profile_id: "peer".into(),
            profile_name: "Peer".into(),
            runtime_id: "peer".into(),
            model: Some("model".into()),
            effort: None,
            branch: format!("task/are-1-{letter}"),
            worktree: format!("/worktrees/{letter}"),
            port: None,
            prompt_sha256: "0".repeat(64),
            outcome: LaneOutcome::Claimed,
            claimed_at: now(),
            ended_at: None,
            note: None,
        })
        .collect()
}

fn reserve(board: &Store, task: &Task, lanes: &[ArenaLane]) -> Result<(), tervin_work::WorkError> {
    board.reserve_arena(task, &[], None, None, "base", lanes, None)
}

/// Every lane started, in Review.
fn in_review(board: &Store, of: usize) -> (Task, Vec<ArenaLane>) {
    let task = card(board);
    let lanes = lanes(of);
    reserve(board, &task, &lanes).unwrap();
    for lane in &lanes {
        board
            .allocate_arena_lane_port(&lane.thread_id, PORTS)
            .unwrap();
        board
            .finish_arena_lane(&lane.thread_id, &lane.worktree, None, Isolation::Worktree)
            .unwrap();
    }
    let task = board
        .move_task(
            &task.id,
            TaskStatus::InReview,
            &MoveActor::Person,
            None,
            now(),
        )
        .unwrap();
    (task, lanes)
}

fn decide(board: &Store, task: &Task, verdict: Verdict) -> Result<Task, tervin_work::WorkError> {
    board.decide_verdict(task, None, verdict, Some("why"), false, now(), |_| Ok(()))
}

#[test]
fn an_arena_and_a_single_launch_exclude_each_other_on_two_connections() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("board.sqlite3");
    let (one, two) = (Store::open(&path).unwrap(), Store::open(&path).unwrap());

    let task = card(&one);
    reserve(&one, &task, &lanes(2)).unwrap();
    let refused = two
        .claim_task_launch(&task, &[], None, &ThreadId::new(), None)
        .unwrap_err();
    assert!(refused.to_string().contains("arena"), "{refused}");
    assert!(
        reserve(&two, &task, &lanes(2)).is_err(),
        "a second arena was reserved"
    );

    let launched = card(&one);
    one.claim_task_launch(&launched, &[], None, &ThreadId::new(), None)
        .unwrap();
    assert!(reserve(&two, &launched, &lanes(2)).is_err());
    assert_eq!(two.arena(&launched.id).unwrap(), None);
}

#[test]
fn a_task_edited_after_the_preview_reserves_no_lane() {
    let board = Store::open_in_memory().unwrap();
    let mut task = card(&board);
    let shown = task.clone();
    task.title = "Something else".into();
    board.update_task(&task).unwrap();
    assert!(reserve(&board, &shown, &lanes(2)).is_err());
    assert_eq!(board.arena(&task.id).unwrap(), None);
}

#[test]
fn an_arena_is_refused_on_a_task_that_already_has_work() {
    let board = Store::open_in_memory().unwrap();
    let mut task = card(&board);
    task.branch = Some("task/are-1".into());
    board.update_task(&task).unwrap();
    let refused = reserve(&board, &task, &lanes(2)).unwrap_err();
    assert!(refused.to_string().contains("launched before"), "{refused}");
}

#[test]
fn no_two_lanes_and_no_task_share_a_port() {
    let board = Store::open_in_memory().unwrap();
    let other = card(&board);
    let held = board.allocate_task_port(&other.id, PORTS, now()).unwrap();
    let (task, _) = in_review(&board, 3);
    let mut ports: Vec<u16> = board.arena(&task.id).unwrap().unwrap().lanes[..]
        .iter()
        .map(|lane| lane.port.unwrap())
        .collect();
    ports.push(held);
    ports.push(
        board
            .allocate_task_port(&card(&board).id, PORTS, now())
            .unwrap(),
    );
    ports.sort_unstable();
    ports.dedup();
    assert_eq!(ports.len(), 5, "a number was handed out twice: {ports:?}");
    assert_eq!(task.port, None, "the Task took a number before the pick");
}

#[test]
fn the_first_lane_moves_the_task_once_and_a_late_one_leaves_it_where_a_person_put_it() {
    let board = Store::open_in_memory().unwrap();
    let task = card(&board);
    let lanes = lanes(4);
    reserve(&board, &task, &lanes).unwrap();
    for lane in &lanes[..2] {
        let moved = board
            .finish_arena_lane(&lane.thread_id, &lane.worktree, None, Isolation::Worktree)
            .unwrap();
        assert_eq!(moved.status, TaskStatus::InProgress);
        assert_eq!(moved.thread_id, None, "a lane became the Task's Thread");
    }
    assert_eq!(
        board.transitions(&task.id).unwrap().len(),
        2,
        "filed, moved"
    );
    for (lane, status) in lanes[2..]
        .iter()
        .zip([TaskStatus::Blocked, TaskStatus::InReview])
    {
        for to in [TaskStatus::InProgress, status] {
            if board.task(&task.id).unwrap().unwrap().status != to {
                board
                    .move_task(&task.id, to, &MoveActor::Person, None, now())
                    .unwrap();
            }
        }
        let late = board
            .finish_arena_lane(&lane.thread_id, &lane.worktree, None, Isolation::Worktree)
            .unwrap();
        assert_eq!(late.status, status);
    }
}

/// What a project's checks read before running an agent's code on this machine.
#[test]
fn a_task_moved_to_review_before_its_first_lane_started_still_says_it_ran_in_a_container() {
    let board = Store::open_in_memory().unwrap();
    let task = card(&board);
    let lanes = lanes(2);
    reserve(&board, &task, &lanes).unwrap();
    for to in [TaskStatus::InProgress, TaskStatus::InReview] {
        board
            .move_task(&task.id, to, &MoveActor::Person, None, now())
            .unwrap();
    }
    let lane = &lanes[0];
    let ran = board
        .finish_arena_lane(&lane.thread_id, &lane.worktree, None, Isolation::Container)
        .unwrap();
    assert_eq!(ran.status, TaskStatus::InReview);
    assert_eq!(ran.isolation, Isolation::Container);
}

#[test]
fn an_arena_no_lane_started_in_closes_and_leaves_the_task_launchable() {
    let board = Store::open_in_memory().unwrap();
    let task = card(&board);
    let lanes = lanes(2);
    reserve(&board, &task, &lanes).unwrap();
    board.fail_arena_lane(&lanes[0].thread_id, "no").unwrap();
    assert!(
        board.arena(&task.id).unwrap().unwrap().closed_at.is_none(),
        "it closed with a lane still to start"
    );
    board.fail_arena_lane(&lanes[1].thread_id, "no").unwrap();
    let arena = board.arena(&task.id).unwrap().unwrap();
    assert!(arena.closed_at.is_some() && arena.verdict.is_none());
    assert_eq!(arena.lanes[0].note.as_deref(), Some("no"));
    board
        .claim_task_launch(&task, &[], None, &ThreadId::new(), None)
        .unwrap();
}

#[test]
fn a_pick_makes_one_lanes_work_the_tasks_and_its_pending_reviews() {
    let board = Store::open_in_memory().unwrap();
    let (task, lanes) = in_review(&board, 3);
    let picked = board.pick_arena_lane(&task.id, "b", now()).unwrap();
    let arena = board.arena(&task.id).unwrap().unwrap();
    assert_eq!(picked.thread_id.as_ref(), Some(&lanes[1].thread_id));
    assert_eq!(picked.branch.as_deref(), Some("task/are-1-b"));
    assert_eq!(picked.worktree.as_deref(), Some("/worktrees/b"));
    assert_eq!(picked.port, arena.lanes[1].port);
    assert_eq!(arena.picked.as_deref(), Some("b"));
    assert_eq!(arena.unpicked().count(), 2);
    let gate = board
        .open_gates()
        .unwrap()
        .into_iter()
        .find(|gate| gate.kind == GateKind::Pr)
        .unwrap();
    assert_eq!(gate.thread_id.as_ref(), Some(&lanes[1].thread_id));

    let again = board.pick_arena_lane(&task.id, "a", now()).unwrap_err();
    assert!(again.to_string().contains("Lane B is already"), "{again}");
}

#[test]
fn a_pick_is_refused_before_review_and_of_a_lane_that_never_started() {
    let board = Store::open_in_memory().unwrap();
    let task = card(&board);
    let lanes = lanes(2);
    reserve(&board, &task, &lanes).unwrap();
    board.fail_arena_lane(&lanes[0].thread_id, "no").unwrap();
    board
        .finish_arena_lane(
            &lanes[1].thread_id,
            "/worktrees/b",
            None,
            Isolation::Worktree,
        )
        .unwrap();
    assert!(board.pick_arena_lane(&task.id, "b", now()).is_err());
    board
        .move_task(
            &task.id,
            TaskStatus::InReview,
            &MoveActor::Person,
            None,
            now(),
        )
        .unwrap();
    for letter in ["a", "z"] {
        assert!(board.pick_arena_lane(&task.id, letter, now()).is_err());
    }
    board.pick_arena_lane(&task.id, "b", now()).unwrap();
}

#[test]
fn approve_and_send_back_need_a_pick_and_reject_does_not() {
    let board = Store::open_in_memory().unwrap();
    let (task, _) = in_review(&board, 2);
    for verdict in [Verdict::Approve, Verdict::SendBack] {
        let refused = decide(&board, &task, verdict).unwrap_err();
        assert!(refused.to_string().contains("Pick a lane"), "{refused}");
    }
    assert!(board.verdicts(&task.id).unwrap().is_empty());
    decide(&board, &task, Verdict::Reject).unwrap();
    let arena = board.arena(&task.id).unwrap().unwrap();
    assert_eq!(arena.verdict, Some(Verdict::Reject));
    assert_eq!(arena.picked, None);
}

/// Round 3's attribution input: X's Reject is recorded and Y's Approve is refused. What closed
/// the arena is read from the row, so no caller can take the refused Approve for the recorded one.
#[test]
fn the_verdict_that_closed_an_arena_is_the_one_recorded_and_no_later_one_replaces_it() {
    let board = Store::open_in_memory().unwrap();
    let (task, _) = in_review(&board, 2);
    let task = board.pick_arena_lane(&task.id, "a", now()).unwrap();
    let rejected = decide(&board, &task, Verdict::Reject).unwrap();
    assert!(decide(&board, &task, Verdict::Approve).is_err());
    for to in [
        TaskStatus::Backlog,
        TaskStatus::InProgress,
        TaskStatus::InReview,
    ] {
        board
            .move_task(&rejected.id, to, &MoveActor::Person, None, now())
            .unwrap();
    }
    let reopened = board.task(&task.id).unwrap().unwrap();
    decide(&board, &reopened, Verdict::Approve).unwrap();
    let arena = board.arena(&task.id).unwrap().unwrap();
    assert_eq!(arena.verdict, Some(Verdict::Reject));
}

#[test]
fn a_verdict_whose_merge_is_refused_leaves_the_arena_open() {
    let board = Store::open_in_memory().unwrap();
    let (task, _) = in_review(&board, 2);
    let task = board.pick_arena_lane(&task.id, "a", now()).unwrap();
    let refused = board.decide_verdict(&task, None, Verdict::Approve, None, false, now(), |_| {
        Err(tervin_work::WorkError::Invalid("dirty".into()))
    });
    assert!(refused.is_err());
    assert_eq!(board.arena(&task.id).unwrap().unwrap().closed_at, None);
}

#[test]
fn a_sent_back_arena_leaves_the_task_ready_for_an_ordinary_launch() {
    let board = Store::open_in_memory().unwrap();
    let (task, _) = in_review(&board, 2);
    let task = board.pick_arena_lane(&task.id, "a", now()).unwrap();
    let back = decide(&board, &task, Verdict::SendBack).unwrap();
    assert_eq!(back.status, TaskStatus::ReadyForAgent);
    board
        .claim_task_launch(&back, &[], None, &ThreadId::new(), None)
        .unwrap();
}

#[test]
fn a_lane_does_not_start_once_a_verdict_closed_its_arena() {
    let board = Store::open_in_memory().unwrap();
    let task = card(&board);
    let lanes = lanes(2);
    reserve(&board, &task, &lanes).unwrap();
    board
        .finish_arena_lane(
            &lanes[0].thread_id,
            "/worktrees/a",
            None,
            Isolation::Worktree,
        )
        .unwrap();
    let task = board
        .move_task(
            &task.id,
            TaskStatus::InReview,
            &MoveActor::Person,
            None,
            now(),
        )
        .unwrap();
    decide(&board, &task, Verdict::Reject).unwrap();
    assert!(board.arena_lane_may_start(&lanes[1].thread_id).is_err());
    assert!(board
        .allocate_arena_lane_port(&lanes[1].thread_id, PORTS)
        .is_err());
}

#[test]
fn deleting_a_task_takes_its_arena_and_releases_its_lanes_numbers() {
    let board = Store::open_in_memory().unwrap();
    let (task, lanes) = in_review(&board, 2);
    board.delete_task(&task.id).unwrap();
    assert_eq!(board.arena(&task.id).unwrap(), None);
    assert_eq!(
        board
            .arena_lane_of(Some(&lanes[0].thread_id), None)
            .unwrap(),
        None
    );
}

#[test]
fn a_resumed_lane_reads_as_running_again_while_its_arena_is_open_and_not_after() {
    let board = Store::open_in_memory().unwrap();
    let (task, lanes) = in_review(&board, 2);
    let thread = &lanes[0].thread_id;
    board.end_arena_lane(thread).unwrap();
    assert!(board.resume_arena_lane(thread).unwrap());
    let lane = board.arena(&task.id).unwrap().unwrap().lanes.remove(0);
    assert_eq!((lane.outcome, lane.ended_at), (LaneOutcome::Running, None));
    assert!(!board.resume_arena_lane(&ThreadId::new()).unwrap());
    board.end_arena_lane(thread).unwrap();
    decide(&board, &task, Verdict::Reject).unwrap();
    assert!(!board.resume_arena_lane(thread).unwrap());
}

/// A person approved the Spec's plan once; a lane that proposes one asks for that as a Task's
/// own Thread does, before anybody picks.
#[test]
fn a_plan_a_lane_proposes_opens_the_plan_gate_of_a_supervised_spec() {
    let board = Store::open_in_memory().unwrap();
    let mut task = card(&board);
    let at = now();
    let spec = tervin_work::Spec {
        id: tervin_core::SpecId::new(),
        project_root: "/project".into(),
        slug: "supervised".into(),
        declared_id: None,
        title: "Supervised".into(),
        status: tervin_work::SpecStatus::Approved,
        repos: vec![],
        execution_mode: tervin_work::ExecutionMode::SupervisedMultiAgent,
        skill_profile: None,
        spec_hash: Some("hash".into()),
        created_at: at,
        updated_at: at,
        approved_at: Some(at),
    };
    board.save_spec(&spec).unwrap();
    task.spec_id = Some(spec.id.clone());
    board.update_task(&task).unwrap();
    let task = board.task(&task.id).unwrap().unwrap();
    let lanes = lanes(2);
    board
        .reserve_arena(&task, &[], Some("hash"), None, "base", &lanes, None)
        .unwrap();
    assert!(board
        .open_plan_gate(&ThreadId::new(), at)
        .unwrap()
        .is_none());
    let gate = board
        .open_plan_gate(&lanes[1].thread_id, at)
        .unwrap()
        .expect("a gate");
    assert_eq!(gate.task_id, Some(task.id));
    assert_eq!(gate.spec_id, Some(spec.id));
}

/// Tervin was killed after the reservation and before any lane started: nothing will ever
/// close this arena but a person.
#[test]
fn an_arena_interrupted_before_any_lane_started_can_be_rejected_and_launched_again() {
    let board = Store::open_in_memory().unwrap();
    let task = card(&board);
    reserve(&board, &task, &lanes(2)).unwrap();
    let step = |to| {
        board
            .move_task(&task.id, to, &MoveActor::Person, None, now())
            .unwrap()
    };
    step(TaskStatus::InProgress);
    let review = step(TaskStatus::InReview);
    decide(&board, &review, Verdict::Reject).unwrap();
    let again = step(TaskStatus::Backlog);
    board
        .claim_task_launch(&again, &[], None, &ThreadId::new(), None)
        .unwrap();
}

/// A handoff arena of a Task whose maker is `maker`, reserved and nothing more.
fn handed(board: &Store, maker: &ThreadId) -> (Task, Vec<ArenaLane>) {
    let task = card(board);
    board
        .claim_task_launch(&task, &[], None, maker, None)
        .unwrap();
    let held = board
        .finish_task_launch(
            &task.id,
            maker,
            "task/made",
            "/w/made",
            None,
            tervin_core::Isolation::Worktree,
            &MoveActor::Person,
        )
        .unwrap();
    let lanes = lanes(2);
    board
        .reserve_arena(&held, &[], None, None, "base", &lanes, Some(maker))
        .unwrap();
    (held, lanes)
}

#[test]
fn a_reservation_takes_a_task_only_from_the_thread_the_preview_named() {
    let board = Store::open_in_memory().unwrap();
    let maker = ThreadId::new();
    let (held, _) = handed(&board, &maker);
    let now = board.task(&held.id).unwrap().unwrap();
    assert_eq!(
        (now.thread_id, now.branch, now.worktree),
        (None, None, None)
    );

    let other = Store::open_in_memory().unwrap();
    let task = card(&other);
    let refused = other.reserve_arena(
        &task,
        &[],
        None,
        None,
        "base",
        &lanes(2),
        Some(&ThreadId::new()),
    );
    assert!(refused.unwrap_err().to_string().contains("Another Thread"));
    assert!(other.arena(&task.id).unwrap().is_none());
}

#[test]
fn a_lane_picked_before_it_started_never_keeps_the_task_from_its_maker() {
    let board = Store::open_in_memory().unwrap();
    let maker = ThreadId::new();
    let (held, lanes) = handed(&board, &maker);
    board
        .move_task(
            &held.id,
            TaskStatus::InReview,
            &MoveActor::Person,
            None,
            now(),
        )
        .unwrap();
    // Reserved and no more: there is no agent whose work it could be.
    assert!(board.pick_arena_lane(&held.id, "a", now()).is_err());
    // About to be started, so somebody can pick it, and then it is not.
    board
        .allocate_arena_lane_port(&lanes[0].thread_id, 49152..=65535)
        .unwrap();
    board.pick_arena_lane(&held.id, "a", now()).unwrap();
    for lane in &lanes {
        board.fail_arena_lane(&lane.thread_id, "no").unwrap();
    }
    let back = board.task(&held.id).unwrap().unwrap();
    assert_eq!(
        (
            back.thread_id,
            back.branch.as_deref(),
            back.worktree.as_deref()
        ),
        (Some(maker), Some("task/made"), Some("/w/made"))
    );
}

#[test]
fn a_judges_opinion_is_kept_once_and_changes_neither_the_pick_nor_the_verdict() {
    let board = Store::open_in_memory().unwrap();
    let (task, _) = in_review(&board, 2);
    let mut opinion = ArenaOpinion {
        thread_id: ThreadId::new(),
        profile_name: "Claude".into(),
        runtime_id: "claude-code".into(),
        model: None,
        shown: vec![ShownLane {
            letter: "a".into(),
            tip: "1".repeat(40),
        }],
        prompt_sha256: "0".repeat(64),
        answer: Some("Approve lane a".into()),
        problem: None,
        at: now(),
    };
    let before = board.arena(&task.id).unwrap();
    board.add_arena_opinion(&task.id, &opinion).unwrap();
    assert_eq!(board.arena(&task.id).unwrap(), before);
    assert!(decide(&board, &task, Verdict::Approve).is_err());
    let kept = opinion.clone();
    opinion.answer = Some("Approve lane b".into());
    assert!(board.add_arena_opinion(&task.id, &opinion).is_err());
    assert_eq!(board.arena_opinions(&task.id).unwrap(), [kept]);

    let other = card(&board);
    assert!(
        board.add_arena_opinion(&other.id, &opinion).is_err(),
        "a Task with no arena took one"
    );
    board.delete_task(&task.id).unwrap();
    assert!(board.arena_opinions(&task.id).unwrap().is_empty());
}
