//! `usage_by_work` (#914): what agents reported, by Task, branch and pull request.
//!
//! Driven through `usage_by_work::read`, the command's body, over a real history file and a real
//! board file, with events written as each adapter writes them.

use serde_json::json;
use tervin_app::usage_by_work::{read, Grouping, UsageByWork};
use tervin_core::events::CostSnapshot;
use tervin_core::thread::Thread;
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadId, Tier};
use tervin_work::{
    ExecutionMode, Isolation, MoveActor, PullRequestState, Store as Board, Task, TaskId,
    TaskPullRequest, TaskStatus,
};

const S1: &str = "6b1f7a52-0c1e-4f55-9f0e-1d2c3b4a5968";
const S2: &str = "f3a0c6de-7a44-4a0b-8b53-0e9d8c7b6a51";

struct World {
    dir: tempfile::TempDir,
    store: block_engine::Store,
    board: Board,
}

impl World {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("project")).unwrap();
        let store = block_engine::Store::open(&dir.path().join("t.sqlite3")).unwrap();
        let board = Board::open(&dir.path().join("board.sqlite3")).unwrap();
        Self { dir, store, board }
    }

    fn root(&self) -> std::path::PathBuf {
        self.dir.path().join("project")
    }

    fn read(&self) -> UsageByWork {
        read(&self.store, &self.board, &self.root(), None).unwrap()
    }

    fn thread(&self, runtime: &str, title: &str, edit: impl FnOnce(&mut Thread)) -> ThreadId {
        let agent = AgentIdentity::new(runtime, runtime, Tier::Structured);
        let mut thread = Thread::new(agent, self.root().display().to_string(), title);
        edit(&mut thread);
        self.store.upsert_thread(&thread).unwrap();
        thread.id
    }

    fn event(&self, thread: &ThreadId, payload: EventPayload) {
        let agent = AgentIdentity::new("a", "a", Tier::Structured);
        let event = TervinEvent::new(agent, "x", payload).with_thread(thread.clone());
        self.store.append_event(&event, None).unwrap();
    }

    fn started(&self, thread: &ThreadId, session: Option<&str>) {
        self.event(
            thread,
            EventPayload::ThreadStarted {
                tier: Tier::Structured,
                task_title: None,
                resume_id: session.map(String::from),
            },
        );
    }

    fn report(&self, thread: &ThreadId, snapshot: serde_json::Value) {
        let snapshot: CostSnapshot = serde_json::from_value(snapshot).unwrap();
        self.event(thread, EventPayload::CostUpdated { snapshot });
    }

    fn task(&self, key: &str, edit: impl FnOnce(&mut Task)) -> TaskId {
        let now = tervin_core::now();
        let mut task = Task {
            id: TaskId::new(),
            project_root: tervin_app::work::project_key(&self.root()),
            spec_id: None,
            key: key.into(),
            title: format!("{key} title"),
            body: String::new(),
            status: TaskStatus::Backlog,
            role_id: None,
            execution_mode: ExecutionMode::SingleAgent,
            isolation: Isolation::Worktree,
            branch: None,
            worktree: None,
            port: None,
            thread_id: None,
            created_at: now,
            updated_at: now,
            archived_at: None,
        };
        edit(&mut task);
        self.board.create_task(&task, &MoveActor::Person).unwrap();
        task.id
    }
}

fn total(input: u64, usd: Option<f64>) -> serde_json::Value {
    json!({"token_scope": "running_total", "input_tokens": input, "output_tokens": 0, "total_cost_usd": usd})
}

fn turn(input: u64) -> serde_json::Value {
    json!({"token_scope": "turn", "input_tokens": input, "output_tokens": 1})
}

fn unlinked(grouping: &Grouping) -> &tervin_app::usage_by_work::WorkUsage {
    grouping.not_linked.as_ref().expect("a not linked row")
}

#[test]
fn running_totals_are_not_added_up_and_turns_are() {
    let w = World::new();
    let claude = w.thread("claude-code", "totals", |_| {});
    w.started(&claude, Some(S1));
    for (count, usd) in [(100, 0.1), (250, 0.3), (400, 0.5)] {
        w.report(&claude, total(count, Some(usd)));
    }
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(400), 0));
    assert_eq!((row.cost_usd.total, row.cost_usd.partial), (Some(0.5), 0));

    let local = w.thread("ollama", "turns", |_| {});
    w.started(&local, None);
    w.report(&local, turn(10));
    w.report(&local, turn(20));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(432), 0));
}

#[test]
fn reports_with_no_scope_are_never_added_up_and_say_they_are_incomplete() {
    let w = World::new();
    let codex = w.thread("codex", "exec", |_| {});
    w.started(&codex, Some(S1));
    w.report(&codex, json!({"input_tokens": 30, "output_tokens": 1}));
    let one = w.read().tasks.not_linked.unwrap().tokens;
    // One report of what may have been several turns.
    assert_eq!((one.total, one.partial), (Some(31), 1));
    w.report(&codex, json!({"input_tokens": 50, "output_tokens": 1}));
    let two = w.read().tasks.not_linked.unwrap().tokens;
    assert_eq!((two.total, two.partial), (Some(51), 1));
}

#[test]
fn a_figure_nobody_reported_is_missing_and_makes_the_total_incomplete() {
    let w = World::new();
    let task = w.task("TERV-1", |_| {});
    let launch = |thread: &mut Thread| {
        thread.launch = Some(
            serde_json::from_value(json!({"profile_id": "p", "task_id": task.as_str()})).unwrap(),
        );
    };
    let codex = w.thread("codex", "no money", launch);
    w.started(&codex, Some(S1));
    w.report(&codex, total(10, None));
    let rows = w.read().tasks;
    assert!(rows.not_linked.is_none());
    let row = &rows.linked[0];
    assert_eq!((row.name.as_str(), row.conversations), ("TERV-1", 1));
    assert_eq!((row.cost_usd.total, row.cost_usd.reported), (None, 0));

    let claude = w.thread("claude-code", "money", launch);
    w.started(&claude, Some(S2));
    w.report(&claude, total(5, Some(0.25)));
    w.thread("acp", "says nothing", launch);
    let row = &w.read().tasks.linked[0];
    assert_eq!(row.conversations, 3);
    assert_eq!((row.tokens.total, row.tokens.reported), (Some(15), 2));
    assert_eq!((row.cost_usd.total, row.cost_usd.reported), (Some(0.25), 1));
}

#[test]
fn a_report_without_its_input_count_and_a_turn_without_any_are_incomplete() {
    let w = World::new();
    let muse = w.thread("muse", "no input", |_| {});
    w.started(&muse, Some(S1));
    w.report(&muse, json!({"output_tokens": 40, "total_cost_usd": 0.1}));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(40), 1));
    assert_eq!(row.cost_usd.partial, 0);

    for last in [
        EventPayload::CostUpdated {
            snapshot: serde_json::from_value(json!({"token_scope": "turn"})).unwrap(),
        },
        EventPayload::ThreadFailed {
            reason: "Stopped from Tervin.".into(),
            recoverable: Some(true),
        },
    ] {
        let w = World::new();
        let local = w.thread("ollama", "a turn short", |_| {});
        w.started(&local, None);
        w.report(&local, turn(10));
        w.event(&local, last);
        let row = w.read().tasks.not_linked.unwrap();
        assert_eq!((row.tokens.total, row.tokens.partial), (Some(11), 1));
    }
}

#[test]
fn turns_retention_may_have_removed_make_a_sum_incomplete() {
    let w = World::new();
    let local = w.thread("ollama", "pruned", |_| {});
    w.report(&local, turn(10));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(11), 1));
}

#[test]
fn an_unlinked_thread_is_shown_and_a_matching_name_links_nothing() {
    let w = World::new();
    w.task("TERV-1", |t| {
        t.title = "Fix the parser".into();
        t.branch = Some("fix-parser".into());
    });
    // The Task's own title and branch, on a Thread nothing records as its.
    let thread = w.thread("claude-code", "Fix the parser", |t| {
        t.git_branch = Some("fix-parser".into());
    });
    w.report(&thread, total(10, Some(0.1)));
    let usage = w.read();
    assert!(usage.tasks.linked.is_empty() && usage.pull_requests.linked.is_empty());
    assert_eq!(unlinked(&usage.tasks).titles, ["Fix the parser"]);
    assert_eq!(unlinked(&usage.pull_requests).tokens.total, Some(10));
    assert_eq!(usage.branches.linked[0].name, "fix-parser");
}

#[test]
fn a_resumed_conversation_is_counted_once() {
    let w = World::new();
    let first = w.thread("claude-code", "first", |_| {});
    w.started(&first, Some(S1));
    w.report(&first, total(100, Some(1.0)));
    let again = w.thread("claude-code", "again", |_| {});
    w.started(&again, Some(S1));
    w.report(&again, total(150, Some(1.5)));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!(row.conversations, 1);
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(150), 0));
    assert_eq!((row.cost_usd.total, row.cost_usd.partial), (Some(1.5), 0));

    // A total that started over is said to be incomplete, and is still not added.
    w.report(&again, total(20, Some(0.2)));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(150), 1));
    assert_eq!((row.cost_usd.total, row.cost_usd.partial), (Some(1.5), 1));
}

#[test]
fn a_forked_conversation_is_counted_once_and_says_it_may_be_incomplete() {
    let w = World::new();
    let first = w.thread("codex", "first", |_| {});
    w.started(&first, Some(S1));
    w.report(&first, total(100, None));
    let fork = w.thread("codex", "fork", |t| t.lineage.parent = Some(first.clone()));
    w.started(&fork, Some(S2));
    w.report(&fork, total(130, None));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!(row.conversations, 1);
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(130), 1));
    assert_eq!(w.read().forked, 1);

    // One that started from zero is not known to have, so the two are still not added up.
    let w0 = World::new();
    let parent = w0.thread("codex", "parent", |_| {});
    w0.report(&parent, total(100, None));
    let fork = w0.thread("codex", "fork", |t| t.lineage.parent = Some(parent.clone()));
    w0.report(&fork, total(30, None));
    let row = w0.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(100), 1));

    // So is a session gone on with, which Codex may give a new id.
    let w1 = World::new();
    let before = w1.thread("codex", "before", |_| {});
    w1.started(&before, Some(S1));
    w1.report(&before, total(100, None));
    let after = w1.thread("codex", "after", |t| {
        t.lineage.continued_from = Some(before.clone());
    });
    w1.started(&after, Some(S2));
    w1.report(&after, total(120, None));
    let row = w1.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(120), 1));

    // Both forks carry what the first reached, also once the first is deleted.
    let other = w.thread("codex", "other", |t| t.lineage.parent = Some(first.clone()));
    w.started(&other, Some("0d5b7a10-93a5-4f0e-8c57-2f6a1b0c9d8e"));
    w.report(&other, total(140, None));
    w.store.forget_thread(&first).unwrap();
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!(row.conversations, 1);
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(140), 1));
}

#[test]
fn a_total_followed_by_use_nobody_reported_is_incomplete() {
    let w = World::new();
    let muse = w.thread("muse", "money left out", |_| {});
    w.started(&muse, Some(S1));
    w.report(&muse, json!({"output_tokens": 4, "total_cost_usd": 0.25}));
    // How full the context is says nothing about use.
    w.report(&muse, json!({"context_used": 9, "context_window": 10}));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.cost_usd.total, row.cost_usd.partial), (Some(0.25), 0));
    // The adapter leaves money out where Muse says it is only part.
    w.report(&muse, json!({"output_tokens": 9}));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.cost_usd.total, row.cost_usd.partial), (Some(0.25), 1));

    let w = World::new();
    let claude = w.thread("claude-code", "failed since", |_| {});
    w.started(&claude, Some(S1));
    w.report(&claude, total(10, Some(0.1)));
    let failed = EventPayload::ThreadFailed {
        reason: "Interrupted from Tervin.".into(),
        recoverable: Some(true),
    };
    w.event(&claude, failed);
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.partial, row.cost_usd.partial), (1, 1));
    // The next report is of the whole conversation again.
    w.report(&claude, total(30, Some(0.3)));
    let row = w.read().tasks.not_linked.unwrap();
    assert_eq!((row.tokens.total, row.tokens.partial), (Some(30), 0));
    assert_eq!((row.cost_usd.total, row.cost_usd.partial), (Some(0.3), 0));
}

#[test]
fn a_conversation_that_also_ran_elsewhere_is_in_no_total_and_shows_no_title() {
    let w = World::new();
    let elsewhere = w.dir.path().join("other");
    std::fs::create_dir(&elsewhere).unwrap();
    let here = w.thread("claude-code", "here", |_| {});
    let there = w.thread("claude-code", "the other project's prompt", |t| {
        t.cwd = elsewhere.display().to_string();
    });
    for (thread, count) in [(&here, 100), (&there, 150)] {
        w.started(thread, Some(S1));
        w.report(thread, total(count, Some(1.0)));
    }
    let usage = w.read();
    assert_eq!((&usage.tasks, usage.shared), (&Grouping::default(), 1));
    // A Task here holds its own Thread, and not the one in the other project.
    w.task("TERV-1", |t| t.thread_id = Some(here.clone()));
    let usage = w.read();
    assert_eq!((&usage.tasks, usage.shared), (&Grouping::default(), 1));
}

#[test]
fn a_link_out_of_the_project_leads_where_it_leads_also_when_the_folder_is_gone() {
    let w = World::new();
    let other = w.dir.path().join("other");
    std::fs::create_dir(&other).unwrap();
    std::os::unix::fs::symlink(&other, w.root().join("link")).unwrap();
    for inside in ["link", "link/gone"] {
        w.thread("claude-code", "elsewhere", |t| {
            t.cwd = w.root().join(inside).display().to_string();
        });
    }
    assert_eq!(w.read().tasks, Grouping::default());
    w.thread("claude-code", "here once", |t| {
        t.cwd = w.root().join("gone").display().to_string();
    });
    assert_eq!(unlinked(&w.read().tasks).conversations, 1);
}

#[test]
fn an_unreadable_pull_request_links_nothing_hides_nothing_and_is_not_quoted() {
    let w = World::new();
    let thread = w.thread("claude-code", "healthy", |_| {});
    w.report(&thread, total(100, None));
    w.task("TERV-1", |t| t.thread_id = Some(thread.clone()));
    let bad = w.task("TERV-2", |_| {});
    w.board.note_pull_request(&bad, Some(&pr_7())).unwrap();
    let file = w.dir.path().join("board.sqlite3");
    let sql = "UPDATE pull_requests SET state = 'PRIVATE_SENTINEL'";
    rusqlite::Connection::open(file)
        .unwrap()
        .execute(sql, [])
        .unwrap();
    let usage = w.read();
    assert_eq!(usage.tasks.linked[0].tokens.total, Some(100));
    assert_eq!(usage.unreadable_links, 1);

    // A history that cannot be read at all fails with a fixed sentence.
    let file = w.dir.path().join("t.sqlite3");
    rusqlite::Connection::open(file)
        .unwrap()
        .execute_batch("ALTER TABLE threads RENAME TO private_sentinel")
        .unwrap();
    let failed = read(&w.store, &w.board, &w.root(), None).unwrap_err();
    assert_eq!(failed.message, "The agent history could not be read.");
}

fn pr_7() -> TaskPullRequest {
    TaskPullRequest {
        number: 7,
        url: "https://example.com/pull/7".into(),
        state: PullRequestState::Open,
    }
}

#[test]
fn a_pull_request_holds_its_tasks_branch_and_nothing_once_the_task_ran_on_two() {
    let w = World::new();
    let on = |branch: &str| {
        let branch = branch.to_string();
        move |t: &mut Thread| t.git_branch = Some(branch)
    };
    let held = w.thread("claude-code", "kept", on("tervin/b"));
    let task = w.task("TERV-1", |t| {
        t.thread_id = Some(held.clone());
        t.branch = Some("tervin/b".into());
    });
    w.board.note_pull_request(&task, Some(&pr_7())).unwrap();
    w.report(&held, total(10, None));
    let usage = w.read();
    let pull = &usage.pull_requests.linked[0];
    assert_eq!((pull.name.as_str(), pull.tokens.total), ("#7", Some(10)));
    assert!(pull.titles.is_empty(), "a linked row has a name");
    assert!(usage.pull_requests.not_linked.is_none());

    // The board does not say which of the two branches #7 was noted for.
    let earlier = w.thread("claude-code", "earlier", on("tervin/a"));
    let mut thread = w.store.get_thread(&earlier).unwrap().unwrap();
    thread.launch =
        Some(serde_json::from_value(json!({"profile_id": "p", "task_id": task.as_str()})).unwrap());
    w.store.upsert_thread(&thread).unwrap();
    w.report(&earlier, total(5, None));

    let usage = w.read();
    assert_eq!(usage.tasks.linked[0].tokens.total, Some(15));
    assert_eq!(usage.branches.linked.len(), 2);
    assert!(usage.pull_requests.linked.is_empty());
    assert_eq!(unlinked(&usage.pull_requests).tokens.total, Some(15));
}

#[test]
fn a_conversation_for_two_tasks_is_in_neither() {
    let w = World::new();
    let one = w.thread("claude-code", "both", |_| {});
    let two = w.thread("claude-code", "both again", |_| {});
    for thread in [&one, &two] {
        w.started(thread, Some(S1));
        w.report(thread, total(10, None));
    }
    w.task("TERV-1", |t| t.thread_id = Some(one.clone()));
    w.task("TERV-2", |t| t.thread_id = Some(two.clone()));
    let usage = w.read();
    assert!(usage.tasks.linked.is_empty());
    assert_eq!(unlinked(&usage.tasks).tokens.total, Some(10));
}

#[test]
fn another_projects_threads_are_not_here_and_one_that_cannot_be_placed_is_counted() {
    let w = World::new();
    let elsewhere = w.dir.path().join("other").join("project");
    std::fs::create_dir_all(&elsewhere).unwrap();
    // The same folder name, which is all `Thread.project` records.
    w.thread("claude-code", "elsewhere", |t| {
        t.cwd = elsewhere.display().to_string();
        t.project = Some("project".into());
    });
    w.thread("claude-code", "old", |t| {
        t.cwd = "/gone/worktrees/x".into();
        t.worktree = Some("/gone/worktrees/x".into());
    });
    let usage = w.read();
    assert_eq!(usage.tasks, Grouping::default());
    assert_eq!(usage.unplaced, 1);
}

#[test]
fn a_launchs_own_run_links_a_thread_whose_launch_record_is_gone() {
    let w = World::new();
    let task = w.task("TERV-1", |_| {});
    let thread = w.thread("claude-code", "stopped since", |_| {});
    w.report(&thread, total(10, None));
    let now = tervin_core::now();
    let run = block_engine::run::Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: block_engine::run::Actor::Human,
        intent: "launch".into(),
        cwd: "/".into(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: now,
        ended_at: now,
        exit_code: None,
        outcome: block_engine::run::Outcome::Failed,
        gate: block_engine::run::Gate::Ungated,
        thread_id: Some(thread),
        block_id: None,
        cost_json: None,
        task_id: Some(task),
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    w.store.append_run(&run).unwrap();
    assert_eq!(w.read().tasks.linked[0].name, "TERV-1");
}
