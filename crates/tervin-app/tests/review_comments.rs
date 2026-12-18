//! Comments on a Task's diff lines, kept on the Task until they are sent (spec 043 US1, AS4).
//!
//! A change set is named by its checkout, as Review names it; the Task is the one on this
//! project's board that holds that checkout. A checkout no Task holds keeps no comment, and the
//! window says the comments are held for the visit.
use tervin_app::work::{self, CommentDraft};
use tervin_core::{ExecutionMode, Isolation, TaskId};
use tervin_work::{findings::Side, MoveActor, Store, Task, TaskStatus};

const PROJECT: &str = "/proj";
const TREE: &str = "/data/worktrees/thr_c0ffee";

fn a_task(project: &str, key: &str, worktree: Option<&str>) -> Task {
    Task {
        id: TaskId::new(),
        project_root: project.into(),
        spec_id: None,
        key: key.into(),
        title: "Fix the parser".into(),
        body: String::new(),
        status: TaskStatus::InReview,
        role_id: None,
        execution_mode: ExecutionMode::SingleAgent,
        isolation: Isolation::Worktree,
        branch: worktree.map(|_| "tervin/c0ffee".into()),
        worktree: worktree.map(Into::into),
        port: None,
        thread_id: None,
        created_at: tervin_core::now(),
        updated_at: tervin_core::now(),
        archived_at: None,
    }
}

fn draft(line: u32, text: &str) -> CommentDraft {
    CommentDraft {
        path: "src/lib.rs".into(),
        side: Side::New,
        line,
        patch: "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n let b = 0;".into(),
        text: text.into(),
    }
}

/// The comments listed for `TREE`, checking they are said to be on the one Task holding it.
fn comments_of(board: &Store) -> Option<Vec<tervin_work::LineComment>> {
    work::list_comments(board, PROJECT, TREE)
        .unwrap()
        .map(|kept| {
            assert!(kept.comments.iter().all(|c| c.task_id == kept.task_id));
            kept.comments
        })
}

fn board() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("board.sqlite3")).unwrap();
    (dir, store)
}

#[test]
fn a_comment_on_a_tasks_checkout_is_kept_on_the_task_and_listed_again() {
    let (_dir, board) = board();
    let task = a_task(PROJECT, "T-1", Some(TREE));
    board.create_task(&task, &MoveActor::Person).unwrap();

    assert_eq!(comments_of(&board), Some(vec![]));
    let saved = work::save_comment(
        &board,
        PROJECT,
        TREE,
        &draft(1, "  Use a constant. "),
        tervin_core::now(),
    )
    .unwrap();
    assert_eq!(saved.task_id, task.id);
    assert_eq!(saved.text, "Use a constant.");
    assert_eq!((saved.side, saved.line), (Side::New, 1));
    assert!(saved.patch.starts_with("@@ -1,2 +1,2 @@"));
    assert_eq!(comments_of(&board), Some(vec![saved.clone()]));

    assert!(work::delete_comment(&board, PROJECT, TREE, &saved.id).unwrap());
    assert_eq!(comments_of(&board), Some(vec![]));
}

#[test]
fn a_checkout_no_task_holds_keeps_no_comment() {
    let (_dir, board) = board();
    // The same checkout path, on another project's board.
    board
        .create_task(&a_task("/elsewhere", "T-1", Some(TREE)), &MoveActor::Person)
        .unwrap();
    board
        .create_task(&a_task(PROJECT, "T-2", None), &MoveActor::Person)
        .unwrap();

    assert_eq!(work::list_comments(&board, PROJECT, TREE).unwrap(), None);
    let refused = work::save_comment(&board, PROJECT, TREE, &draft(1, "Why?"), tervin_core::now())
        .unwrap_err();
    assert_eq!(refused.code, "no_task");
}

#[test]
fn a_comment_of_another_checkout_cannot_be_deleted_from_this_one() {
    let (_dir, board) = board();
    board
        .create_task(&a_task(PROJECT, "T-1", Some(TREE)), &MoveActor::Person)
        .unwrap();
    board
        .create_task(
            &a_task(PROJECT, "T-2", Some("/data/worktrees/thr_other")),
            &MoveActor::Person,
        )
        .unwrap();
    let theirs = work::save_comment(
        &board,
        PROJECT,
        "/data/worktrees/thr_other",
        &draft(1, "Why?"),
        tervin_core::now(),
    )
    .unwrap();

    assert!(!work::delete_comment(&board, PROJECT, TREE, &theirs.id).unwrap());
    assert_eq!(
        work::list_comments(&board, PROJECT, "/data/worktrees/thr_other")
            .unwrap()
            .unwrap()
            .comments
            .len(),
        1
    );
}

#[test]
fn an_empty_comment_or_one_not_on_a_hunk_is_refused_and_nothing_is_kept() {
    let (_dir, board) = board();
    board
        .create_task(&a_task(PROJECT, "T-1", Some(TREE)), &MoveActor::Person)
        .unwrap();
    let now = tervin_core::now;
    let cases = [
        draft(1, "   "),
        draft(1, &"x".repeat(work::MAX_COMMENT_BYTES + 1)),
        CommentDraft {
            patch: "not a hunk".into(),
            ..draft(1, "Why?")
        },
        CommentDraft {
            patch: format!(
                "@@ -1 +1 @@\n{}",
                "+x\n".repeat(work::MAX_COMMENT_PATCH_BYTES / 3 + 1)
            ),
            ..draft(1, "Why?")
        },
        CommentDraft {
            path: String::new(),
            ..draft(1, "Why?")
        },
        CommentDraft {
            path: "a\0b".into(),
            ..draft(1, "Why?")
        },
        draft(0, "Why?"),
    ];
    for case in cases {
        let refused = work::save_comment(&board, PROJECT, TREE, &case, now()).unwrap_err();
        assert_eq!(refused.code, "comment_invalid", "{:?}", case.text.len());
    }
    assert_eq!(comments_of(&board), Some(vec![]));
}

#[test]
fn a_checkout_two_live_tasks_hold_keeps_no_comment_and_a_finished_task_does_not_count() {
    let (_dir, board) = board();
    let mut done = a_task(PROJECT, "T-OLD", Some(TREE));
    done.status = TaskStatus::Done;
    board.create_task(&done, &MoveActor::Person).unwrap();
    let live = a_task(PROJECT, "T-NOW", Some(TREE));
    board.create_task(&live, &MoveActor::Person).unwrap();
    // The finished Task's checkout path is reused: the comment is the live Task's.
    let saved =
        work::save_comment(&board, PROJECT, TREE, &draft(1, "Why?"), tervin_core::now()).unwrap();
    assert_eq!(saved.task_id, live.id);
    assert_eq!(
        work::list_comments(&board, PROJECT, TREE)
            .unwrap()
            .unwrap()
            .task_id,
        live.id
    );

    board
        .create_task(&a_task(PROJECT, "T-TWIN", Some(TREE)), &MoveActor::Person)
        .unwrap();
    assert_eq!(work::list_comments(&board, PROJECT, TREE).unwrap(), None);
    let refused = work::save_comment(&board, PROJECT, TREE, &draft(1, "Why?"), tervin_core::now())
        .unwrap_err();
    assert_eq!(refused.code, "no_task");
    assert!(!work::delete_comment(&board, PROJECT, TREE, &saved.id).unwrap());
}
