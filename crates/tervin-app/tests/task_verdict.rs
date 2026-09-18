//! Verdicts against SQLite, real Git worktrees and a real ACP pipe.
use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
use parking_lot::RwLock;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Command,
    sync::Arc,
};
use tervin_app::{
    state::ThreadRuntime,
    work::{self, TaskDraft, VerdictHost},
};
use tervin_core::{ThreadId, Verdict};
use tervin_work::{GateAnswer, Store, Task, TaskStatus};

struct Fixture {
    dir: tempfile::TempDir,
    board: Arc<Store>,
    git: git_service::GitService,
    threads: RwLock<HashMap<ThreadId, ThreadRuntime>>,
    worktrees: RwLock<HashMap<ThreadId, tervin_app::state::ThreadWorktree>>,
    serial: tokio::sync::Mutex<()>,
}

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim().into()
}

impl Fixture {
    fn new() -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-b", "main"]);
        git(&root, &["config", "user.name", "Fixture"]);
        git(&root, &["config", "user.email", "fixture@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        std::fs::write(root.join("source"), "base\n").unwrap();
        git(&root, &["add", "source"]);
        git(&root, &["commit", "-m", "base"]);
        Some(Self {
            board: Arc::new(Store::open(&dir.path().join("board.sqlite3")).unwrap()),
            dir,
            git: git_service::GitService::new(),
            threads: RwLock::new(HashMap::new()),
            worktrees: RwLock::new(HashMap::new()),
            serial: tokio::sync::Mutex::new(()),
        })
    }
    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }
    fn host(&self) -> VerdictHost<'_> {
        VerdictHost {
            board: self.board.clone(),
            git: self.git.clone(),
            root: self.root(),
            threads: &self.threads,
            worktrees: &self.worktrees,
            serial: &self.serial,
        }
    }
    fn task(&self, launched: bool) -> Task {
        let mut task = work::create_task(
            &self.board,
            self.root().to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Review the change".into(),
                body: "not a prompt".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        if launched {
            let path = self.dir.path().join(task.id.as_str());
            let branch = format!("task/{}", task.key.to_lowercase());
            self.git
                .add_worktree_from(&self.root(), &path, &branch, "HEAD")
                .unwrap();
            std::fs::write(path.join("source"), "agent change\n").unwrap();
            git(&path, &["add", "source"]);
            git(&path, &["commit", "-m", "agent change"]);
            task.thread_id = Some(ThreadId::new());
            task.branch = Some(branch);
            task.worktree = Some(path.canonicalize().unwrap().display().to_string());
            self.board.update_task(&task).unwrap();
            self.worktrees.write().insert(
                task.thread_id.clone().unwrap(),
                tervin_app::state::ThreadWorktree {
                    path: PathBuf::from(task.worktree.as_ref().unwrap()),
                    cwd: PathBuf::from(task.worktree.as_ref().unwrap()),
                    repo: self.root(),
                    branch: task.branch.clone().unwrap(),
                },
            );
        }
        work::move_task(
            &self.board,
            self.root().to_str().unwrap(),
            &task.id,
            TaskStatus::InProgress,
            None,
        )
        .unwrap();
        work::move_task(
            &self.board,
            self.root().to_str().unwrap(),
            &task.id,
            TaskStatus::InReview,
            None,
        )
        .unwrap()
        .task
    }
    async fn decide(
        &self,
        task: &Task,
        verdict: Verdict,
        note: Option<&str>,
    ) -> Result<Task, tervin_app::commands::CommandError> {
        work::give_verdict(self.host(), &task.id, None, verdict, note).await
    }
}

#[tokio::test]
async fn send_back_with_a_stored_but_not_live_thread_returns_ready_with_the_note_attached() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    assert!(
        task.thread_id.is_some(),
        "fixture must distinguish a stored id from a live Thread"
    );
    let result = f
        .decide(&task, Verdict::SendBack, Some("Fix the edge case"))
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::ReadyForAgent);
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
    let records = f.board.verdicts(&task.id).unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].note.as_deref(), Some("Fix the edge case"));
    assert_eq!(records[0].actor, tervin_work::MoveActor::Person);
}

#[tokio::test]
async fn a_returned_task_can_be_launched_again_with_its_review_note_in_the_consent_preview() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    f.decide(&task, Verdict::SendBack, Some("Keep the error visible"))
        .await
        .unwrap();
    let preview = preview_for(&f, &task);
    assert!(
        preview.view.launch_unmet.is_none(),
        "returned Task still cannot launch: {:?}",
        preview.view.launch_unmet
    );
    assert!(
        preview.view.prompt.contains("Keep the error visible"),
        "the review note is absent from the next launch prompt"
    );
    assert!(
        !preview.view.prompt.contains("not a prompt"),
        "Task body leaked into the prompt"
    );
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let started = work::attempt_launch(&f.board, &ledger, &f.git, &preview, |config| {
        assert!(config
            .prompt
            .as_deref()
            .unwrap()
            .contains("Keep the error visible"));
        Ok(())
    })
    .expect("Ready for agent must launch despite the retained first branch");
    assert_ne!(
        started.task.branch, task.branch,
        "the old branch must remain available"
    );
    assert!(
        Path::new(task.worktree.as_ref().unwrap()).exists(),
        "Send back lost the old worktree"
    );
}

#[tokio::test]
async fn reject_cancels_and_keeps_the_worktree_and_branch() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let result = f
        .decide(&task, Verdict::Reject, Some("Different direction"))
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::Cancelled);
    assert!(
        Path::new(task.worktree.as_ref().unwrap()).exists(),
        "Reject removed the checkout"
    );
    assert!(f
        .git
        .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
        .is_ok());
    assert_eq!(
        f.board.verdicts(&task.id).unwrap()[0].verdict,
        Verdict::Reject
    );
}

#[tokio::test]
async fn stopping_a_rejected_tasks_thread_keeps_its_clean_worktree_until_archive() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    f.decide(&task, Verdict::Reject, Some("Keep for reference"))
        .await
        .unwrap();
    let path = PathBuf::from(task.worktree.as_ref().unwrap());
    let checkout = tervin_app::state::ThreadWorktree {
        path: path.clone(),
        cwd: path.clone(),
        repo: f.root(),
        branch: task.branch.clone().unwrap(),
    };
    let outcome = work::retire_unowned_worktree(&f.board, &f.git, &checkout, None).unwrap();
    assert!(matches!(
        outcome,
        tervin_app::commands::WorktreeOutcome::Kept { .. }
    ));
    assert!(
        path.exists(),
        "Stop Thread removed a rejected Task's checkout before archive"
    );
    work::archive_with_cleanup(f.host(), &task.id)
        .await
        .unwrap();
    assert!(!path.exists(), "archive kept a clean rejected checkout");
    assert!(f
        .board
        .task(&task.id)
        .unwrap()
        .unwrap()
        .archived_at
        .is_some());
    assert!(
        f.git
            .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
            .is_ok(),
        "archive discarded rejected commits"
    );
}

#[tokio::test]
async fn approve_squashes_before_removing_the_worktree_and_its_nonancestor_branch() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let tip = f
        .git
        .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
        .unwrap();
    // Git itself checks ordering while the squash commit is being made. Final
    // absence alone cannot prove the checkout existed until the merge landed.
    hook(
        &f,
        "pre-commit",
        &format!(
            "test -d '{}' || {{ echo 'checkout removed before squash commit' >&2; exit 1; }}\ngit show-ref --verify 'refs/heads/{}'",
            task.worktree.as_ref().unwrap(),
            task.branch.as_ref().unwrap()
        ),
    );
    let result = f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert_eq!(result.status, TaskStatus::Done);
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "agent change\n"
    );
    assert_ne!(
        git(&f.root(), &["rev-parse", "HEAD"]),
        tip,
        "must be a squash, not fast-forward"
    );
    assert!(
        !Path::new(task.worktree.as_ref().unwrap()).exists(),
        "approved checkout remains"
    );
    assert!(
        f.git
            .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
            .is_err(),
        "squashed branch remains"
    );
    assert!(
        !f.worktrees
            .read()
            .contains_key(task.thread_id.as_ref().unwrap()),
        "deleted checkout remains in the access registry"
    );
    assert!(
        f.decide(&task, Verdict::Approve, None).await.is_err(),
        "duplicate approval accepted"
    );
    assert_eq!(f.board.verdicts(&task.id).unwrap().len(), 1);
}

#[tokio::test]
async fn blank_notes_are_refused_before_any_decision_or_cleanup() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    for verdict in [Verdict::SendBack, Verdict::Reject] {
        for note in [None, Some(" \n\t")] {
            let error = f.decide(&task, verdict, note).await.unwrap_err();
            assert!(error.message.contains("note"), "{}", error.message);
        }
    }
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::InReview
    );
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

#[tokio::test]
async fn an_unlaunched_task_can_receive_each_verdict_without_claiming_a_merge() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let before = git(&f.root(), &["rev-parse", "HEAD"]);
    for (verdict, status) in [
        (Verdict::Approve, TaskStatus::Done),
        (Verdict::SendBack, TaskStatus::ReadyForAgent),
        (Verdict::Reject, TaskStatus::Cancelled),
    ] {
        let task = f.task(false);
        let rows =
            work::list_review_gates(&f.board, &f.git, &f.root(), &Default::default()).unwrap();
        let row = rows.iter().find(|row| row.task.id == task.id).unwrap();
        assert!(!row.thread_live);
        assert!(row.task.worktree.is_none());
        assert_eq!(
            f.decide(&task, verdict, Some("Reviewed"))
                .await
                .unwrap()
                .status,
            status
        );
    }
    assert_eq!(
        git(&f.root(), &["rev-parse", "HEAD"]),
        before,
        "unlaunched approval wrote a commit"
    );
}

#[tokio::test]
async fn dirty_checkout_is_kept_after_a_recorded_merge_and_never_force_removed() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let sentinel = Path::new(task.worktree.as_ref().unwrap()).join("unfinished");
    std::fs::write(&sentinel, "agent's uncommitted work").unwrap();
    let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(error.message.contains("merge landed"), "{}", error.message);
    assert_eq!(
        std::fs::read_to_string(sentinel).unwrap(),
        "agent's uncommitted work"
    );
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::Done
    );
    assert!(f
        .git
        .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
        .is_ok());
    assert_eq!(f.board.verdicts(&task.id).unwrap().len(), 1);
    assert!(
        f.worktrees
            .read()
            .contains_key(task.thread_id.as_ref().unwrap()),
        "kept checkout lost its registry entry"
    );
}

#[tokio::test]
async fn a_dirty_destination_cannot_bundle_unreviewed_staged_work_into_the_squash() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    std::fs::write(f.root().join("unrelated"), "mine").unwrap();
    git(&f.root(), &["add", "unrelated"]);
    let before = git(&f.root(), &["rev-parse", "HEAD"]);
    assert!(f.decide(&task, Verdict::Approve, None).await.is_err());
    assert_eq!(git(&f.root(), &["rev-parse", "HEAD"]), before);
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::InReview
    );
}

#[tokio::test]
async fn gate_answers_are_project_scoped_and_approved_is_not_approve() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    let gate = f
        .board
        .open_gates()
        .unwrap()
        .into_iter()
        .find(|g| g.task_id.as_ref() == Some(&task.id))
        .unwrap();
    let error = work::answer_review_gate(f.host(), &gate.id, GateAnswer::Approved, None)
        .await
        .unwrap_err();
    assert!(error.message.contains("Pr"), "{}", error.message);
    let mut other = f.host();
    other.root = f.dir.path().to_path_buf();
    assert!(
        work::answer_review_gate(other, &gate.id, GateAnswer::Reject, Some("no"))
            .await
            .is_err()
    );
    assert!(f.board.gate(&gate.id).unwrap().unwrap().is_open());
}

#[tokio::test]
async fn an_old_gate_answer_cannot_answer_the_next_review_cycle() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    let gate = f.board.open_gates().unwrap().pop().unwrap();
    work::answer_review_gate(f.host(), &gate.id, GateAnswer::SendBack, Some("revise"))
        .await
        .unwrap();
    work::move_task(
        &f.board,
        f.root().to_str().unwrap(),
        &task.id,
        TaskStatus::InProgress,
        None,
    )
    .unwrap();
    work::move_task(
        &f.board,
        f.root().to_str().unwrap(),
        &task.id,
        TaskStatus::InReview,
        None,
    )
    .unwrap();
    assert!(
        work::answer_review_gate(f.host(), &gate.id, GateAnswer::Reject, Some("stale"))
            .await
            .is_err()
    );
    let next = f.board.open_gates().unwrap();
    assert_eq!(next.len(), 1);
    assert_ne!(next[0].id, gate.id);
}

#[tokio::test]
async fn a_pending_verdict_cannot_be_hidden_by_archiving_its_task() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    let error = work::archive_with_cleanup(f.host(), &task.id)
        .await
        .unwrap_err();
    assert!(error.message.contains("verdict"), "{}", error.message);
    assert!(f
        .board
        .task(&task.id)
        .unwrap()
        .unwrap()
        .archived_at
        .is_none());
    assert_eq!(f.board.open_gates().unwrap().len(), 1);
}

#[tokio::test]
async fn a_live_thread_receives_only_the_return_note_and_stop_observes_its_exit() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let Some((_session, received)) = live_agent(&f, &task).await else {
        return;
    };
    let id = task.thread_id.clone().unwrap();
    let result = f
        .decide(&task, Verdict::SendBack, Some("Fix precisely this"))
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::InProgress);
    // ACP accepts a prompt before the agent receives its pipe frame. Wait on the
    // agent's evidence, bounded generously for an interpreter on a loaded machine.
    let message = tokio::time::timeout(std::time::Duration::from_secs(10), async {
        loop {
            if let Ok(bytes) = std::fs::read(&received) {
                if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    break value;
                }
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("agent did not receive the note");
    assert_eq!(
        message["prompt"],
        serde_json::json!([{"type":"text","text":"Fix precisely this"}])
    );
    assert_eq!(
        f.board.verdicts(&task.id).unwrap()[0].note.as_deref(),
        Some("Fix precisely this")
    );
    work::stop_before_retirement(f.host(), &id).await.unwrap();
    let pid = message["pid"].as_str().unwrap();
    let remains = Command::new("/bin/kill")
        .args(["-0", pid])
        .output()
        .unwrap()
        .status
        .success();
    if remains {
        let _ = Command::new("/bin/kill").args(["-KILL", pid]).output();
    }
    assert!(!remains, "Stop Thread removed the live registration before its process stopped, so Approve could bypass the termination barrier");
    assert!(!f.threads.read().contains_key(&id));
}

fn hook(f: &Fixture, name: &str, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    let path = f.root().join(".git/hooks").join(name);
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

#[tokio::test]
async fn a_failed_squash_commit_leaves_the_verdict_unanswered_and_the_checkout_present() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    hook(&f, "pre-commit", "exit 1");
    let before = git(&f.root(), &["rev-parse", "HEAD"]);
    let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(
        error.message.contains("squash did not complete"),
        "{}",
        error.message
    );
    assert_eq!(git(&f.root(), &["rev-parse", "HEAD"]), before);
    assert!(
        f.board.verdicts(&task.id).unwrap().is_empty(),
        "failed merge recorded an approval"
    );
    assert!(f
        .board
        .open_gates()
        .unwrap()
        .iter()
        .any(|g| g.task_id.as_ref() == Some(&task.id)));
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::InReview
    );
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

#[tokio::test]
async fn a_branch_advanced_during_the_squash_keeps_its_new_tip_and_checkout() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    // A post-commit hook is an external writer under the real merge, not a fake
    // Git result. Pointing the task branch at the new squash changes its identity.
    hook(
        &f,
        "post-commit",
        &format!(
            "git update-ref 'refs/heads/{}' HEAD",
            task.branch.as_ref().unwrap()
        ),
    );
    let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(
        error.message.contains("advanced after the squash"),
        "{}",
        error.message
    );
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::Done
    );
    assert!(
        Path::new(task.worktree.as_ref().unwrap()).exists(),
        "a changed branch lost its checkout"
    );
    assert_eq!(
        git(&f.root(), &["rev-parse", task.branch.as_ref().unwrap()]),
        git(&f.root(), &["rev-parse", "HEAD"])
    );
}

async fn live_agent(
    f: &Fixture,
    task: &Task,
) -> Option<(Arc<dyn agent_runtime::runtime::AgentSession>, PathBuf)> {
    let python = tervin_core::binaries::locate("python3")
        .path()
        .map(Path::to_path_buf)?;
    let script = f.dir.path().join("agent.py");
    let received = f.dir.path().join("received.json");
    std::fs::write(
        &script,
        r#"import sys,json,os,time
open(sys.argv[1]+'.pid','w').write(str(os.getpid()))
for line in sys.stdin:
 r=json.loads(line)
 method=r.get('method')
 if method=='initialize': result={'protocolVersion':1,'agentCapabilities':{}}
 elif method=='session/new': result={'sessionId':'fixture'}
 elif method=='session/prompt':
  params=r['params']; params['pid']=str(os.getpid())
  open(sys.argv[1],'w').write(json.dumps(params))
  result={'stopReason':'end_turn'}
 else: result={}
 if 'id' in r: print(json.dumps({'jsonrpc':'2.0','id':r['id'],'result':result}),flush=True)
while True: time.sleep(1)
"#,
    )
    .unwrap();
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![script.display().to_string(), received.display().to_string()],
    );
    let id = task.thread_id.clone().unwrap();
    let launched = runtime
        .launch(LaunchConfig::new(
            id.clone(),
            task.worktree.clone().unwrap(),
        ))
        .await
        .unwrap();
    let session: Arc<dyn agent_runtime::runtime::AgentSession> = launched.session.into();
    f.threads.write().insert(
        id.clone(),
        ThreadRuntime {
            session: session.clone(),
            profile_id: "fixture".into(),
            runtime_id: "fixture".into(),
            cwd: PathBuf::from(task.worktree.as_ref().unwrap()),
        },
    );
    Some((session, received))
}

#[tokio::test]
async fn live_approval_and_rejection_wait_for_the_process_before_finishing() {
    for verdict in [Verdict::Approve, Verdict::Reject] {
        let Some(f) = Fixture::new() else {
            return;
        };
        let task = f.task(true);
        let Some((_session, received)) = live_agent(&f, &task).await else {
            return;
        };
        let pid = std::fs::read_to_string(format!("{}.pid", received.display())).unwrap();
        if verdict == Verdict::Approve {
            hook(
                &f,
                "pre-commit",
                &format!("! /bin/kill -0 {pid} 2>/dev/null"),
            );
        }
        let result = f.decide(&task, verdict, Some("Reviewed")).await.unwrap();
        let remains = Command::new("/bin/kill")
            .args(["-0", &pid])
            .output()
            .unwrap()
            .status
            .success();
        if remains {
            let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
        }
        assert!(
            !remains,
            "{verdict:?} returned while its agent could still write"
        );
        assert!(!f
            .threads
            .read()
            .contains_key(task.thread_id.as_ref().unwrap()));
        assert_eq!(
            result.status,
            if verdict == Verdict::Approve {
                TaskStatus::Done
            } else {
                TaskStatus::Cancelled
            }
        );
        assert_eq!(
            Path::new(task.worktree.as_ref().unwrap()).exists(),
            verdict == Verdict::Reject
        );
    }
}

#[tokio::test]
async fn a_rejected_partial_launch_keeps_the_checkout_its_thread_still_owns() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    f.decide(&task, Verdict::SendBack, Some("Launch this attempt"))
        .await
        .unwrap();
    let preview = preview_for(&f, &task);
    let ledger = block_engine::Store::open_in_memory().unwrap();
    // Completion sees the real gate created while the runtime is starting. The
    // started process survives that refusal, and registration still gets its
    // checkout although the Task only carries the earlier Thread claim.
    let attempt = work::attempt_launch(&f.board, &ledger, &f.git, &preview, |_| {
        work::move_task(
            &f.board,
            f.root().to_str().unwrap(),
            &task.id,
            TaskStatus::InProgress,
            None,
        )?;
        work::move_task(
            &f.board,
            f.root().to_str().unwrap(),
            &task.id,
            TaskStatus::InReview,
            None,
        )?;
        Ok(())
    })
    .unwrap();
    assert!(attempt.problem.is_some());
    let task = attempt.task;
    let checkout = attempt.worktree;
    assert!(task.worktree.is_none() && task.branch.is_none() && task.thread_id.is_some());
    f.decide(&task, Verdict::Reject, Some("Keep this attempt"))
        .await
        .unwrap();
    let outcome =
        work::retire_unowned_worktree(&f.board, &f.git, &checkout, task.thread_id.as_ref())
            .unwrap();
    assert!(
        matches!(outcome, tervin_app::commands::WorktreeOutcome::Kept { .. }),
        "Stop Thread retired a rejected partial launch before archive: {outcome:?}"
    );
    assert!(checkout.path.exists());
    assert!(f.git.resolve_commit(&f.root(), &checkout.branch).is_ok());
}

fn preview_for(f: &Fixture, task: &Task) -> work::PreparedLaunch {
    let profile: agent_runtime::profile::AgentProfile = serde_json::from_value(serde_json::json!({
        "id":"fixture", "name":"Fixture", "runtime_id":"fixture", "binary":"/bin/sh", "model":"fixture"
    })).unwrap();
    let options = HashMap::from([(
        "fixture".into(),
        agent_runtime::runtime::LaunchOptions {
            models: vec![agent_runtime::runtime::LaunchChoice::new(
                "fixture", "Fixture",
            )],
            ..Default::default()
        },
    )]);
    work::preview_launch(
        &f.board,
        &f.git,
        &f.root(),
        &f.dir.path().join("trees"),
        &[profile],
        &options,
        &work::LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: Some("fixture".into()),
            ..Default::default()
        },
    )
    .unwrap()
}
