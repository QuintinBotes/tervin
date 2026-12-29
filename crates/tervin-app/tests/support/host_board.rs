//! The Tasks of a folder on another machine (spec 057, slice 3), against a real `sshd` on loopback
//! and the host's own `tmux` and `git`.
//!
//! Part of `task_on_host.rs`, whose fixture this is: the far side is this machine. No other host was
//! tried, and the person's `~/.ssh` is never read.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchChoice, LaunchOptions};
use session_manager::sshd_fixture::ALIAS;
use tervin_app::remote::board::{self, Step};
use tervin_app::remote::{self, read, shell::KEPT_KEY, Heard, Ssh};
use tervin_app::work::{
    list_tasks, project_key, task_row, LaunchDraft, LaunchRouting, PreparedLaunch, TaskQuery,
};
use tervin_core::TaskId;
use tervin_work::status::TaskStatus;

use super::{Host, Options};

/// A kept shell in a folder on the fixture's host, and this Mac's board and ledger.
struct There {
    host: Host,
    board: Arc<tervin_work::Store>,
    store: block_engine::Store,
    session: String,
}

impl There {
    fn start() -> Option<Self> {
        let options = Options {
            record: true,
            ..Default::default()
        };
        let host = match Host::start_with(options) {
            Ok(host) => host,
            Err(why) => {
                eprintln!("skipped: {why}");
                return None;
            }
        };
        let there = Self {
            board: Arc::new(tervin_work::Store::open_in_memory().unwrap()),
            store: block_engine::Store::open_in_memory().unwrap(),
            session: String::new(),
            host,
        };
        let session = there.keep(&there.host.repo, None);
        Some(Self { session, ..there })
    }

    /// The row a kept shell's Open leaves for `folder`, and its session.
    fn keep(&self, folder: &Path, key: Option<&str>) -> String {
        let session = format!(
            "tervin-{}",
            &uuid::Uuid::new_v4().simple().to_string()[..12]
        );
        let held = remote::host_key(ALIAS, &self.ssh()).unwrap().unwrap();
        let row = serde_json::json!({
            "alias": ALIAS, "folder": folder, "session": session, "hostKey": key.unwrap_or(&held),
            "openedAt": tervin_core::now(), "lastHeardAt": null,
        });
        self.store
            .kv_set(&format!("{KEPT_KEY}{session}"), &row.to_string())
            .unwrap();
        session
    }

    fn ssh(&self) -> Ssh {
        Ssh {
            own: true,
            ..self.host.conn()
        }
    }

    fn file(&self) -> TaskId {
        let criteria = vec!["It works there".to_string()];
        board::file(
            &self.board,
            &self.store,
            &self.session,
            "Work there".into(),
            criteria,
        )
        .unwrap()
        .task
        .id
    }

    /// The press of Launch: the yes, then the read.
    fn look(&self, session: &str) -> Result<String, String> {
        let sheet = read::sheet(&self.store, session, &self.ssh()).unwrap();
        let yes = read::agree(&self.store, sheet, &self.ssh()).unwrap();
        board::look(&self.store, session, &yes, &self.ssh()).map_err(|e| e.message)
    }

    fn preview(&self, ticket: &str, draft: &LaunchDraft) -> Result<PreparedLaunch, String> {
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id": "fixture", "name": "Fixture", "runtime_id": "fixture",
            "binary": "fake-agent", "model": "fixture-model",
        }))
        .unwrap();
        let options = HashMap::from([(
            "fixture".to_string(),
            LaunchOptions {
                observed_termination: tervin_core::CapabilityLevel::Supported,
                models: vec![LaunchChoice::new("fixture-model", "Fixture model")],
                ..Default::default()
            },
        )]);
        board::preview(
            &self.board,
            &self.store,
            &self.session,
            ticket,
            draft,
            &[profile],
            &options,
            LaunchRouting::default(),
        )
        .map_err(|e| e.message)
    }

    fn launch(&self, ticket: &str, prepared: &PreparedLaunch) -> Result<tervin_work::Task, String> {
        board::still_there(&self.store, &self.session, ticket, &self.ssh())
            .and_then(|()| remote::launch(&self.board, &self.store, prepared, &self.ssh(), || ()))
            .map_err(|e| e.message)
    }

    fn step(
        &self,
        task: &TaskId,
        step: Step,
        note: Option<&str>,
    ) -> Result<Option<String>, String> {
        let run = self.board.task(task).unwrap().unwrap().thread_id;
        self.step_about(run.as_ref().map(|run| run.as_str()), task, step, note)
    }

    fn step_about(
        &self,
        run: Option<&str>,
        task: &TaskId,
        step: Step,
        note: Option<&str>,
    ) -> Result<Option<String>, String> {
        let records = tempfile::tempdir().unwrap();
        board::step(
            &self.board,
            &self.store,
            &self.session,
            task,
            step,
            run,
            note,
            records.path(),
        )
        .map_err(|e| e.message)
    }

    fn status(&self, task: &TaskId) -> TaskStatus {
        self.board.task(task).unwrap().unwrap().status
    }

    fn reached(&self) -> usize {
        self.host.recorded().len()
    }
}

fn draft(task: &TaskId) -> LaunchDraft {
    LaunchDraft {
        task_id: task.to_string(),
        profile_id: Some("fixture".into()),
        ..Default::default()
    }
}

#[test]
fn a_task_of_a_folder_there_is_on_that_board_and_no_other_and_names_no_path() {
    let Some(there) = There::start() else { return };
    let task = there.file();
    let shown = board::list(&there.board, &there.store, &there.session).unwrap();
    assert_eq!(shown.alias, ALIAS);
    assert_eq!(shown.folder, there.host.repo.display().to_string());
    assert_eq!(shown.cards.len(), 1);
    assert_eq!(shown.cards[0].criteria.len(), 1);
    // The letters are the folder's, not the id's.
    assert_eq!(shown.cards[0].task.key, "HOST-1");

    let held = &shown.cards[0].task.project_root;
    assert!(!held.contains('/') && !held.contains(ALIAS), "{held}");
    // The same path on this Mac is another place, and refuses the Task.
    let here = project_key(&there.host.repo);
    let mine = list_tasks(&there.board, &here, &TaskQuery::default()).unwrap();
    assert!(mine.is_empty());
    assert!(task_row(&there.board, &here, &task).is_err());

    // Another shell in the same folder has the same Board; one in another folder has its own.
    let again = there.keep(&there.host.repo, None);
    let cards = |session| {
        let shown = board::list(&there.board, &there.store, session).unwrap();
        shown.cards.len()
    };
    assert_eq!(cards(&again), 1);
    let other = there.keep(&there.host.origin, None);
    assert_eq!(cards(&other), 0);
    let refused = board::step(
        &there.board,
        &there.store,
        &other,
        &task,
        Step::Delete,
        None,
        None,
        Path::new("/nonexistent"),
    );
    assert_eq!(refused.unwrap_err().code, "no_such_task");
    assert_eq!(there.reached(), 0, "none of that may reach the host");
}

#[test]
fn a_task_there_is_launched_in_that_folder_at_the_commit_the_host_reported() {
    let Some(there) = There::start() else { return };
    let task = there.file();
    let early = there.preview("none", &draft(&task)).err().unwrap();
    assert!(early.contains("Press Launch again"), "{early}");

    let ticket = there.look(&there.session).unwrap();
    assert_eq!(there.reached(), 1);
    // What the window says about where it runs is not taken.
    let mut asked = draft(&task);
    asked.base_branch = Some("elsewhere".into());
    asked.host = Some(remote::HostDraft {
        alias: "another".into(),
        repo: "/etc".into(),
        ..Default::default()
    });
    let prepared = there.preview(&ticket, &asked).unwrap();
    let view = &prepared.view;
    assert_eq!(view.launch_unmet, None);
    assert_eq!(view.base_sha, there.host.head);
    assert!(
        view.fetch_note.contains("branch main"),
        "{}",
        view.fetch_note
    );
    assert_eq!(there.reached(), 1, "a preview reached the host");
    let shown = view.host.clone().unwrap();
    assert_eq!(shown.alias, ALIAS);
    assert_eq!(shown.repo, there.host.repo.display().to_string());

    let launched = there.launch(&ticket, &prepared).unwrap();
    assert_eq!(launched.status, TaskStatus::InProgress);
    let sent = there.host.recorded();
    assert_eq!(sent.len(), 2);
    assert_eq!(sent[1].1, shown.stdin, "what was sent is what was shown");
    let worktree = Path::new(&shown.worktree);
    assert!(worktree.starts_with(&there.host.repo));
    assert_eq!(
        there.host.git_in(worktree, &["rev-parse", "HEAD"]),
        there.host.head
    );
    there.host.pane_shows(&shown.session, "agent started in");

    // The host's branch name is not kept here (Q7).
    let runs = there.store.all_runs().unwrap();
    let intent = &runs.first().unwrap().run.intent;
    assert!(intent.contains("\"base\":\"HEAD\""), "{intent}");
    assert!(!intent.contains("main"), "{intent}");
}

#[test]
fn a_folder_that_cannot_hold_a_launch_is_refused_and_nothing_is_made_there() {
    let Some(there) = There::start() else { return };
    // Inside a repository.
    let inside = there.host.repo.join("web");
    std::fs::create_dir(&inside).unwrap();
    let session = there.keep(&inside, None);
    let why = there.look(&session).unwrap_err();
    assert!(why.contains("not its top"), "{why}");
    // On no commit.
    let empty = there.host.repo.parent().unwrap().join("empty");
    std::fs::create_dir(&empty).unwrap();
    there.host.git_in(&empty, &["init", "-q"]);
    let session = there.keep(&empty, None);
    let why = there.look(&session).unwrap_err();
    assert!(why.contains("no commit yet"), "{why}");
    assert!(!inside.join(".git").exists());
    assert!(!empty.join(".git/tervin-worktrees").exists());

    // Named with a space at its end, where 045 would take the folder without it.
    let spaced = there.host.repo.parent().unwrap().join("host-repo ");
    let session = there.keep(&spaced, None);
    let reached = there.reached();
    let why = there.look(&session).unwrap_err();
    assert!(why.contains("ends in a space"), "{why}");
    assert_eq!(there.reached(), reached);
}

#[test]
fn a_launch_keeps_the_commit_of_its_own_press_whatever_another_press_was_told() {
    let Some(there) = There::start() else { return };
    let task = there.file();
    let first = there.look(&there.session).unwrap();
    let repo = &there.host.repo;
    there
        .host
        .git_in(repo, &["commit", "-q", "--allow-empty", "-m", "later"]);
    let later = there.host.git_in(repo, &["rev-parse", "HEAD"]);
    assert_ne!(later, there.host.head);
    let second = there.look(&there.session).unwrap();
    // A press that fails takes nothing from the others.
    let ssh = there.ssh();
    assert!(board::look(&there.store, &there.session, "another yes", &ssh).is_err());
    let at = |ticket: &str| {
        there
            .preview(ticket, &draft(&task))
            .unwrap()
            .view
            .base_sha
            .clone()
    };
    assert_eq!(at(&first), there.host.head);
    assert_eq!(at(&second), later);
    // And it is that shell's press only.
    let other = there.keep(&there.host.origin, None);
    let refused = board::still_there(&there.store, &other, &first, &ssh).unwrap_err();
    assert_eq!(refused.code, "host_commit");
}

#[test]
fn what_the_host_says_of_a_launch_it_refused_is_shown_and_not_stored() {
    let Some(there) = There::start() else { return };
    let task = there.file();
    let ticket = there.look(&there.session).unwrap();
    let prepared = there.preview(&ticket, &draft(&task)).unwrap();
    // The branch is there already by the time of the press, so git there refuses the worktree.
    there
        .host
        .git_in(&there.host.repo, &["branch", &prepared.view.branch]);
    let why = there.launch(&ticket, &prepared).unwrap_err();
    assert!(why.contains("already exists"), "{why}");
    assert_eq!(there.status(&task), TaskStatus::ReadyForAgent);
    let runs = there.store.all_runs().unwrap();
    let intent = &runs.first().unwrap().run.intent;
    assert!(intent.contains("host_worktree"), "{intent}");
    assert!(!intent.contains("already exists"), "{intent}");

    // Nor what it says where nobody heard whether the agent started, which the board records too.
    let other = there.file();
    let ticket = there.look(&there.session).unwrap();
    let prepared = there.preview(&ticket, &draft(&other)).unwrap();
    let tmux = there.host.tmux.display();
    super::stand_in(
        &there.host,
        "tmux",
        &format!(
            "#!/bin/sh\ncase $1 in new-session) '{tmux}' \"$@\"; echo 'words of the host' >&2; \
             kill -9 $PPID; exit 1;; esac\nexec '{tmux}' \"$@\"\n"
        ),
    );
    let why = there.launch(&ticket, &prepared).unwrap_err();
    assert!(why.contains("words of the host"), "{why}");
    let runs = there.store.all_runs().unwrap();
    let kept: Vec<_> = runs.iter().map(|row| row.run.intent.as_str()).collect();
    let notes = there.board.transitions(&other).unwrap();
    let notes: Vec<_> = notes.into_iter().filter_map(|t| t.note).collect();
    let all = format!("{kept:?}{notes:?}");
    assert!(all.contains("did not hear whether"), "{all}");
    assert!(!all.contains("words of the host"), "{all}");
}

#[test]
fn a_launch_is_refused_where_the_alias_is_no_longer_the_machine_the_shell_was_opened_on() {
    let Some(there) = There::start() else { return };
    let ticket = there.look(&there.session).unwrap();
    let ssh = there.ssh();
    let still = || board::still_there(&there.store, &there.session, &ticket, &ssh);
    still().unwrap();
    let key = format!("{KEPT_KEY}{}", there.session);
    let row = there.store.kv_get(&key).unwrap().unwrap();
    let held = remote::host_key(ALIAS, &ssh).unwrap().unwrap();
    let moved = row.replace(&held, "SHA256:another");
    assert_ne!(row, moved);
    there.store.kv_set(&key, &moved).unwrap();
    assert_eq!(still().unwrap_err().code, "host_key_changed");
    there.store.kv_set(&key, &row).unwrap();
    // The same machine under another name for the account is not what the sheet said either.
    let config = ssh.config.as_ref().unwrap();
    let before = std::fs::read_to_string(config).unwrap();
    std::fs::write(config, format!("User somebody-else\n{before}")).unwrap();
    assert_eq!(still().unwrap_err().code, "sheet_changed");
    assert_eq!(there.reached(), 1, "only the look may reach the host");
}

#[test]
fn a_run_there_that_ended_is_sent_back_launched_again_and_marked_done() {
    let Some(there) = There::start() else { return };
    let task = there.file();
    let run = || {
        let ticket = there.look(&there.session).unwrap();
        let prepared = there.preview(&ticket, &draft(&task)).unwrap();
        assert_eq!(prepared.view.launch_unmet, None);
        let launched = there.launch(&ticket, &prepared).unwrap();
        let host = prepared.view.host.clone().unwrap();
        there.host.pane_shows(&host.session, "allow this command?");
        (launched, host.session, prepared.view.prompt.clone())
    };
    let (first, session, _) = run();
    // Not over, so it is said that nobody stopped it.
    let said = there.step(&task, Step::Review, None).unwrap().unwrap();
    assert!(said.contains("was not stopped"), "{said}");
    assert_eq!(there.status(&task), TaskStatus::InReview);
    assert!(
        there.step(&task, Step::SendBack, None).is_err(),
        "a note is required"
    );
    there
        .step(&task, Step::SendBack, Some("Try the other way"))
        .unwrap();
    assert_eq!(there.status(&task), TaskStatus::ReadyForAgent);

    let (_, second, prompt) = run();
    assert_ne!(session, second);
    assert!(prompt.contains("Try the other way"), "{prompt}");
    // A dialog another window opened about the first run answers nothing about the second.
    let old = first.thread_id.as_ref().map(|run| run.as_str());
    let late = there.step_about(old, &task, Step::Delete, None);
    assert!(late.unwrap_err().contains("launched again"));
    assert_eq!(there.status(&task), TaskStatus::InProgress);
    there
        .host
        .tmux(&["send-keys", "-t", &format!("={second}:"), "quit", "Enter"]);
    super::wait_for("tmux to record the pane dead", || {
        let pane = format!("={second}:");
        let out = there
            .host
            .tmux(&["list-panes", "-t", &pane, "-F", "#{pane_dead}"]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    let cc = tervin_app::tmux_cc::TmuxCc::new();
    let back = remote::reconnect(
        &there.board,
        &cc,
        &task,
        &there.ssh(),
        80,
        24,
        Arc::new(|_| ()),
    )
    .unwrap();
    assert_eq!(back.heard, Heard::Ended, "{}", back.report);
    assert_eq!(there.status(&task), TaskStatus::InReview);
    let reached = there.reached();
    // tmux said that it ended, so there is nothing to stop.
    assert_eq!(there.step(&task, Step::Done, None).unwrap(), None);
    assert_eq!(there.status(&task), TaskStatus::Done);
    let last = there.board.transitions(&task).unwrap().pop().unwrap();
    assert!(last.note.unwrap().contains("merged nothing"));
    there.step(&task, Step::Delete, None).unwrap();
    assert!(there.board.task(&task).unwrap().is_none());
    assert_eq!(there.reached(), reached, "no answer reaches the host");
}
