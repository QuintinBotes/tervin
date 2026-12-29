//! A partner run (spec 026 US5, US6 and US8): a process Tervin starts from a sheet, behind
//! Tervin Rules, and what Tervin observes when it ends.
//!
//! The real `stack-partner` runs when a claude-stack checkout is present (`TERVIN_STACK_CHECKOUT`
//! or `~/Projects/claude-stack`), with `/bin/sh` stand-ins named `codex` and `muse` on a
//! temporary PATH; each test that needs it returns early, naming the absence, otherwise. No
//! partner CLI is ever run: the stand-ins answer the wrapper's probe and write a chosen answer.

#[path = "support/stack.rs"]
mod support;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use block_engine::run::{Actor, Gate, Outcome};
use support::{
    child_env, git, probed_flags, real_stack, recorded_env, repository, stand_in, Behaviour,
};
use tervin_app::commands::CommandError;
use tervin_app::partner::{self, Agent, Draft, Host, Mode, Shown};
use tervin_app::work::{self, TaskDraft};
use tervin_core::TaskId;

const WAIT: Duration = Duration::from_secs(60);

struct Fixture {
    dir: tempfile::TempDir,
    host: Arc<Host>,
    task: TaskId,
    asked: Arc<Mutex<Vec<String>>>,
    /// What a Rules preview of the sheet's line answers: a deny's reason, or nothing.
    previewed: Arc<Mutex<Option<String>>>,
    record: PathBuf,
}

impl Fixture {
    /// A repository, a Task, and the stand-ins. `None`, with the reason printed, when the
    /// checkout is absent.
    fn new(partners: Option<&str>, deny: bool, behaviour: Behaviour) -> Option<Self> {
        let stack = match real_stack() {
            Ok(stack) => stack,
            Err(why) => {
                eprintln!("skipped: {why}");
                return None;
            }
        };
        Some(Self::with_stack(Ok(stack), partners, deny, behaviour))
    }

    fn with_stack(
        stack: Result<PathBuf, String>,
        partners: Option<&str>,
        deny: bool,
        behaviour: Behaviour,
    ) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = repository(dir.path());
        let bin = dir.path().join("bin");
        let record = dir.path().join("record");
        for agent in ["codex", "muse"] {
            let flags = probed_flags(stack.as_deref().ok(), agent);
            stand_in(&bin, agent, &flags, &record, &behaviour);
        }
        let board = Arc::new(tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let task = work::create_task(
            &board,
            &root.display().to_string(),
            &TaskDraft {
                spec_id: None,
                title: "Cache the reader".into(),
                body: String::new(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        let asked = Arc::new(Mutex::new(Vec::new()));
        let previewed = Arc::new(Mutex::new(None::<String>));
        let host = Arc::new(Host {
            stack,
            board,
            store: Arc::new(block_engine::Store::open_in_memory().unwrap()),
            root,
            env: child_env(dir.path(), &bin, partners),
            partners_from: "STACK_PARTNERS is read from your login shell.".into(),
            permit: Arc::new({
                let asked = asked.clone();
                move |command: &str, _| {
                    asked.lock().unwrap().push(command.to_string());
                    if deny {
                        Err(CommandError::from(
                            "Tervin Rules stopped it: no partners here",
                        ))
                    } else {
                        Ok(Gate::EnforcedAllow)
                    }
                }
            }),
            preview: Arc::new({
                let previewed = previewed.clone();
                move |_, _| previewed.lock().unwrap().clone()
            }),
            changed: Arc::new(|| {}),
        });
        Self {
            dir,
            host,
            task: task.id,
            asked,
            previewed,
            record,
        }
    }

    fn state(&self) -> PathBuf {
        self.dir.path().join("home/state/stack/partner")
    }

    fn spec(&self) -> String {
        let spec = self.dir.path().join("brief.md");
        std::fs::write(&spec, "Make source.txt say changed.\n").unwrap();
        spec.display().to_string()
    }

    fn review(&self) -> Draft {
        Draft {
            mode: Mode::Review,
            agent: Agent::Codex,
            spec: None,
            scopes: Vec::new(),
            base: Some("main".into()),
            model: None,
            effort: None,
            timeout: None,
        }
    }

    fn implement(&self) -> Draft {
        Draft {
            mode: Mode::Implement,
            agent: Agent::Codex,
            spec: Some(self.spec()),
            scopes: vec!["source.txt".into()],
            base: None,
            model: None,
            effort: None,
            timeout: None,
        }
    }

    /// A commit on a branch the review can compare with `main`.
    fn something_to_review(&self) {
        let root = &self.host.root;
        git(root, &["checkout", "-q", "-b", "feature"]);
        std::fs::write(root.join("source.txt"), "changed\n").unwrap();
        git(root, &["commit", "-q", "-am", "change"]);
    }

    async fn launch(&self, draft: Draft) -> Result<partner::Sheet, CommandError> {
        let sheet = partner::sheet(&self.host, &self.task, &draft).await?;
        let shown = shown(draft, &sheet);
        partner::launch(&self.host, &self.task, &shown).await?;
        Ok(sheet)
    }

    fn finished(&self) -> partner::RunView {
        partner::finished(&self.host, &self.task, WAIT).expect("the run did not end in time")
    }
}

/// What the press sends back for the sheet it was drawn on.
fn shown(draft: Draft, sheet: &partner::Sheet) -> Shown {
    Shown {
        draft,
        slug: sheet.slug.clone(),
        line: sheet.line.clone(),
        mark: sheet.mark.clone(),
    }
}

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
}

#[test]
fn a_denied_partner_launch_spawns_nothing_and_writes_no_state_directory() {
    let Some(f) = Fixture::new(Some("codex"), true, Behaviour::default()) else {
        return;
    };
    f.something_to_review();
    let refused = runtime().block_on(f.launch(f.review())).unwrap_err();
    assert!(
        refused.message.contains("no partners here"),
        "{}",
        refused.message
    );
    assert_eq!(f.asked.lock().unwrap().len(), 1, "Rules were asked once");
    assert!(!f.record.join("argv").exists(), "the partner was started");
    assert!(
        !f.state().exists(),
        "a state directory was written: {}",
        f.state().display()
    );
    assert!(partner::view(&f.host, &f.task).is_none());
}

#[test]
fn a_line_the_rules_would_deny_opens_no_sheet_and_names_the_rule() {
    let Some(f) = Fixture::new(Some("codex"), false, Behaviour::default()) else {
        return;
    };
    f.something_to_review();
    *f.previewed.lock().unwrap() = Some("rule no-partners denies it".into());
    let refused = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.review()))
        .unwrap_err();
    assert!(
        refused.message.contains("rule no-partners denies it"),
        "{}",
        refused.message
    );
    assert!(
        f.asked.lock().unwrap().is_empty(),
        "the press was put to Rules"
    );
    assert!(!f.record.join("argv").exists(), "the partner was started");
}

#[test]
fn an_allowed_launch_still_waits_for_the_sheet_and_spawns_exactly_the_command_the_sheet_showed() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    let rt = runtime();
    // Reading the sheet asks nobody and starts nothing.
    let sheet = rt
        .block_on(partner::sheet(&f.host, &f.task, &f.review()))
        .unwrap();
    assert!(
        f.asked.lock().unwrap().is_empty(),
        "the sheet put the line to Rules"
    );
    assert!(!f.record.join("argv").exists());
    assert!(sheet.confirm, "{:?}", sheet.allowed_by);
    // A line that is not the one the sheet drew is refused.
    let wrong = Shown {
        draft: f.review(),
        slug: sheet.slug.clone(),
        line: format!("{} --retry", sheet.line),
        mark: sheet.mark.clone(),
    };
    assert!(rt
        .block_on(partner::launch(&f.host, &f.task, &wrong))
        .is_err());
    assert!(f.asked.lock().unwrap().is_empty());

    let shown = shown(f.review(), &sheet);
    rt.block_on(partner::launch(&f.host, &f.task, &shown))
        .unwrap();
    assert_eq!(*f.asked.lock().unwrap(), vec![sheet.line.clone()]);
    let view = f.finished();
    assert_eq!(view.line, sheet.line);
    assert_eq!(view.exit, Some(0), "{view:?}");
    let program = sheet.argv[0].clone();
    assert!(Path::new(&program).is_absolute(), "{program}");
    assert!(program.ends_with("bin/stack-partner"));
    assert_eq!(&sheet.argv[1..3], ["review", "codex"]);
    assert!(sheet
        .argv
        .windows(2)
        .any(|w| w == ["--slug", sheet.slug.as_str()]));
    assert!(sheet.argv.windows(2).any(|w| w == ["--base", "main"]));
    for never in ["--retry", "--planted", "--model", "--effort", "--timeout"] {
        assert!(
            !sheet.argv.iter().any(|a| a == never),
            "{never} in {:?}",
            sheet.argv
        );
    }
}

#[test]
fn a_partner_the_wrapper_reports_off_or_skipped_cannot_be_confirmed_and_the_wrappers_line_is_what_is_shown(
) {
    let Some(f) = Fixture::new(None, false, Behaviour::default()) else {
        return;
    };
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.review()))
        .unwrap();
    assert!(!sheet.confirm);
    assert_eq!(sheet.allowed_by.prefix, "off");
    assert_eq!(
        sheet.allowed_by.line,
        "off: codex not allowed in this config (STACK_PARTNERS=unset)"
    );
    // And a launch from such a sheet is refused by Tervin before Rules are asked.
    let shown = shown(f.review(), &sheet);
    assert!(runtime()
        .block_on(partner::launch(&f.host, &f.task, &shown))
        .is_err());
    assert!(f.asked.lock().unwrap().is_empty());
    assert!(!f.record.join("argv").exists());
}

#[test]
fn tervin_never_sets_stack_partners_for_the_child() {
    for partners in [Some("codex"), Some("codex,muse")] {
        let Some(f) = Fixture::new(
            partners,
            false,
            Behaviour {
                last_json: Some(r#"{"findings":[]}"#.into()),
                ..Behaviour::default()
            },
        ) else {
            return;
        };
        f.something_to_review();
        runtime().block_on(f.launch(f.review())).unwrap();
        f.finished();
        let env = recorded_env(&f.record);
        let seen: Vec<_> = env
            .iter()
            .filter(|l| l.starts_with("STACK_PARTNERS="))
            .collect();
        assert_eq!(seen, vec![&format!("STACK_PARTNERS={}", partners.unwrap())]);
    }
}

#[test]
fn no_stack_or_claude_config_variable_is_added_to_the_childs_environment() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    runtime().block_on(f.launch(f.review())).unwrap();
    f.finished();
    let given: Vec<String> = f
        .host
        .env
        .iter()
        .map(|(k, _)| k.to_string_lossy().into_owned())
        .collect();
    for line in recorded_env(&f.record) {
        let key = line.split('=').next().unwrap();
        if key.starts_with("STACK_") || key.starts_with("CLAUDE_") {
            assert!(
                given.iter().any(|g| g == key),
                "{key} was added for the child"
            );
        }
    }
}

#[test]
fn stopping_a_run_ends_its_process_group_and_records_no_exit_status() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            sleep: Some(60),
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    runtime().block_on(f.launch(f.review())).unwrap();
    // The stand-in is the wrapper's grandchild: wait until it is running.
    for _ in 0..200 {
        if f.record.join("argv").exists() {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    assert!(f.record.join("argv").exists(), "the stand-in never started");
    let running = partner::view(&f.host, &f.task).unwrap();
    assert!(running.running);
    partner::stop(&f.host, &f.task, &running.slug).unwrap();
    let view = f.finished();
    assert!(!view.running);
    assert!(view.stopped);
    assert_eq!(view.exit, None);
    assert_eq!(
        view.sentence.as_deref(),
        Some("stopped by you; no exit status was observed")
    );
    // The stand-in, in the same group, is gone too.
    let ps = std::process::Command::new("/bin/ps")
        .args(["-axo", "command"])
        .output()
        .unwrap();
    let ps = String::from_utf8_lossy(&ps.stdout);
    assert!(
        !ps.lines()
            .any(|l| l.contains(&f.record.display().to_string())
                || l.contains(f.dir.path().join("bin/codex").to_str().unwrap())),
        "the partner outlived Stop"
    );
}

#[test]
fn the_slug_is_the_task_key_and_the_launch_time_so_the_branch_is_known_before_the_run() {
    let Some(f) = Fixture::new(Some("codex"), false, Behaviour::default()) else {
        return;
    };
    let key = f
        .host
        .board
        .task(&f.task)
        .unwrap()
        .unwrap()
        .key
        .to_lowercase();
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.implement()))
        .unwrap();
    let (head, time) = sheet.slug.rsplit_once('-').unwrap();
    let (key_part, date) = head.rsplit_once('-').unwrap();
    assert_eq!(key_part, key);
    assert_eq!(date.len(), 8, "{}", sheet.slug);
    assert_eq!(time.len(), 6, "{}", sheet.slug);
    assert_eq!(
        sheet.branch.as_deref(),
        Some(format!("partner/codex/{}", sheet.slug).as_str())
    );
}

#[test]
fn the_slug_stamp_is_the_text_chrono_wrote() {
    // #386: the stamp names a branch and a state directory, so its text may not move.
    let at = "2025-09-04T15:33:30.924544Z"
        .parse::<jiff::Timestamp>()
        .unwrap()
        .to_zoned_datetime(jiff::tz::TimeZone::UTC);
    assert!(partner::slug("T-1", at).ends_with("-20250904-153330"));
}

#[test]
fn a_partner_process_seals_one_run_with_the_command_as_intent_and_the_exit_as_observed() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    let sheet = runtime().block_on(f.launch(f.review())).unwrap();
    f.finished();
    let runs = f
        .host
        .store
        .list_runs(Some(&f.task), None, 10, None)
        .unwrap();
    assert_eq!(runs.len(), 1, "{runs:?}");
    let run = &runs[0].run;
    assert_eq!(run.actor, Actor::Human);
    // `Run::intent` is the command verbatim; what Tervin did not gate is the window's to say.
    assert_eq!(run.intent, sheet.line);
    assert_eq!(run.exit_code, Some(0));
    assert_eq!(run.outcome, Outcome::Ok);
    assert_eq!(run.gate, Gate::EnforcedAllow);
}

// --------------------------------------------------------------------- US6, the branch

#[test]
fn a_finished_implement_run_sets_the_tasks_branch_and_worktree_from_git_and_not_from_stdout() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            edit: Some("echo changed > source.txt".into()),
            last_json: Some(
                r#"{"status":"done","summary":"s","files_changed":["source.txt"],"checks_run":[],"open_questions":[]}"#
                    .into(),
            ),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    let sheet = runtime().block_on(f.launch(f.implement())).unwrap();
    let view = f.finished();
    assert_eq!(view.exit, Some(0), "{view:?}");
    let task = f.host.board.task(&f.task).unwrap().unwrap();
    let branch = sheet.branch.clone().unwrap();
    assert_eq!(task.branch.as_deref(), Some(branch.as_str()));
    let listed = git_service::GitService::new()
        .worktrees(&f.host.root)
        .unwrap();
    let on_branch = listed
        .iter()
        .find(|w| w.branch.as_deref() == Some(branch.as_str()))
        .unwrap();
    assert_eq!(task.worktree.as_deref(), Some(on_branch.path.as_str()));
    // What Approve needs: Review can read the checkout the real wrapper made (#857).
    let git = git_service::GitService::new();
    let read = tervin_app::work::change_of(&git, &f.host.board, &f.host.root, &[], &f.task, None);
    let read = read.unwrap();
    assert!(read.outside);
    assert_eq!(read.files[0].path, "source.txt");
    let observed = view.observed.unwrap();
    assert!(
        observed.sentence.contains("1 commit ahead of main"),
        "{}",
        observed.sentence
    );
    assert!(
        observed
            .cut_by
            .starts_with("branch cut by stack-partner from "),
        "{}",
        observed.cut_by
    );
    assert!(observed.cut_by.ends_with(", not by a Tervin launch"));
}

#[test]
fn exit_zero_with_no_commit_is_drawn_as_uncommitted_changes_and_not_as_a_commit() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            edit: Some("echo changed > source.txt".into()),
            last_json: Some(
                r#"{"status":"done","summary":"s","files_changed":["source.txt"],"checks_run":[],"open_questions":[]}"#
                    .into(),
            ),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    // A pre-commit hook that refuses: the wrapper's own commit fails, and it still exits 0.
    let hooks = f.host.root.join(".git/hooks");
    std::fs::write(hooks.join("pre-commit"), "#!/bin/sh\nexit 1\n").unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(
        hooks.join("pre-commit"),
        std::fs::Permissions::from_mode(0o755),
    )
    .unwrap();
    runtime().block_on(f.launch(f.implement())).unwrap();
    let view = f.finished();
    let observed = view.observed.expect("no branch was observed");
    assert!(
        observed
            .sentence
            .starts_with("no commit; 1 path changed and uncommitted in "),
        "{}",
        observed.sentence
    );
    assert!(!observed.sentence.contains("ahead"));
}

#[test]
fn a_task_that_has_a_branch_is_told_why_it_cannot_be_handed_off() {
    let f = Fixture::with_stack(
        Err("no stack".into()),
        Some("codex"),
        false,
        Behaviour::default(),
    );
    f.host
        .board
        .set_task_branch(&f.task, "tervin/feature", tervin_core::now())
        .unwrap();
    let sheet = runtime().block_on(partner::sheet(&f.host, &f.task, &f.implement()));
    let refusal = match sheet {
        Ok(sheet) => {
            assert!(!sheet.confirm);
            sheet.refusal.unwrap()
        }
        Err(e) => e.message,
    };
    assert!(
        refusal.contains("This Task already has branch tervin/feature. A partner run cuts its own branch from HEAD; hand off before launching, or file a new Task."),
        "{refusal}"
    );
}

#[test]
fn an_unknot_slice_is_not_handed_to_a_partner_to_implement() {
    let Some(f) = Fixture::new(Some("codex"), false, Behaviour::default()) else {
        return;
    };
    let mut task = f.host.board.task(&f.task).unwrap().unwrap();
    task.body = "From Unknot slice UK-0001 of CMP-1\n".into();
    f.host.board.update_task(&task).unwrap();
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.implement()))
        .unwrap();
    assert!(!sheet.confirm);
    assert_eq!(
        sheet.refusal.as_deref(),
        Some("Unknot's slice confinement runs in Claude Code hooks only.")
    );
}

#[test]
fn a_task_whose_feature_has_an_open_question_is_not_handed_off_to_be_implemented() {
    let Some(mut f) = Fixture::new(Some("codex"), false, Behaviour::default()) else {
        return;
    };
    let feature = f.host.root.join("specs/001-x");
    std::fs::create_dir_all(&feature).unwrap();
    std::fs::write(
        feature.join("spec.md"),
        "# Feature Specification: X\n\n[NEEDS CLARIFICATION: which cache?]\n",
    )
    .unwrap();
    std::fs::write(feature.join("tasks.md"), "- [ ] T001 Cache it\n").unwrap();
    let key = f.host.root.display().to_string();
    tervin_app::speckit::import(&f.host.board, &f.host.root, &key, "001-x").unwrap();
    f.task = f.host.board.speckit_tasks(&key).unwrap()[0].task_id.clone();
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.implement()))
        .unwrap();
    assert!(!sheet.confirm);
    assert!(sheet
        .refusal
        .unwrap()
        .starts_with("1 open question on 001-x."));
}

#[test]
fn a_dirty_tree_is_refused_by_tervin_with_the_wrappers_reason_before_anything_is_spawned() {
    let Some(f) = Fixture::new(Some("codex"), false, Behaviour::default()) else {
        return;
    };
    std::fs::write(f.host.root.join("source.txt"), "dirty\n").unwrap();
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.implement()))
        .unwrap();
    assert!(!sheet.confirm);
    assert_eq!(
        sheet.refusal.as_deref(),
        Some("The working tree has uncommitted changes; stack-partner refuses to start on one")
    );
    let shown = shown(f.implement(), &sheet);
    assert!(runtime()
        .block_on(partner::launch(&f.host, &f.task, &shown))
        .is_err());
    assert!(f.asked.lock().unwrap().is_empty());
    assert!(!f.record.join("argv").exists());
}

#[test]
fn tervin_removes_no_partner_worktree_or_branch() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            edit: Some("echo changed > source.txt".into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    let sheet = runtime().block_on(f.launch(f.implement())).unwrap();
    f.finished();
    let branch = sheet.branch.unwrap();
    let listed = git_service::GitService::new()
        .worktrees(&f.host.root)
        .unwrap();
    assert!(listed
        .iter()
        .any(|w| w.branch.as_deref() == Some(branch.as_str())));
    assert!(!git(&f.host.root, &["branch", "--list", &branch]).is_empty());
}

// ------------------------------------------------------------------ US8, the sentences

#[test]
fn every_documented_exit_has_its_own_sentence_and_an_undocumented_one_says_so() {
    use partner::exit_sentence as s;
    let codex = Agent::Codex;
    let line = "the last line";
    let cases: Vec<(Mode, Option<i32>, &str)> = vec![
        (Mode::Review, Some(1), "stack-partner could not start the run: the last line. Nothing was sent."),
        (Mode::Review, Some(2), "stack-partner refused the request before any partner ran: the last line. Nothing was sent."),
        (Mode::Review, Some(3), "codex is not allowed here: the last line. Nothing was sent."),
        (Mode::Review, Some(4), "codex is not installed, or no longer takes a flag stack-partner uses: the last line. Nothing was sent."),
        (Mode::Review, Some(5), "The review produced no usable findings: the last line. This is not a clean review."),
        (Mode::Implement, Some(6), "codex changed paths outside the scope. stack-partner committed nothing; the changes are in /wt."),
        (Mode::Implement, Some(7), "codex changed nothing."),
        (Mode::Review, Some(42), "stack-partner ended with exit 42, which it does not document."),
        (Mode::Review, None, "The run ended without an exit status."),
    ];
    let mut seen = std::collections::BTreeSet::new();
    for (mode, exit, want) in cases {
        let got = s(mode, codex, exit, "", line, false, Some("/wt"));
        assert_eq!(got, want, "{exit:?}");
        assert!(seen.insert(got));
    }
    let review = s(
        Mode::Review,
        codex,
        Some(0),
        "findings: 3 (candidates: verify each before it counts)\n",
        line,
        true,
        None,
    );
    assert_eq!(
        review,
        "codex returned 3 candidate findings. None counts until it is verified."
    );
    let one = s(
        Mode::Review,
        codex,
        Some(0),
        "findings: 1 (candidates)\n",
        line,
        true,
        None,
    );
    assert_eq!(
        one,
        "codex returned 1 candidate finding. It does not count until it is verified."
    );
    let implement = s(Mode::Implement, codex, Some(0), "", line, true, Some("/wt"));
    assert_eq!(implement, "stack-partner exited 0.");
}

#[test]
fn exit_eight_and_nine_from_stack_0_6_have_their_own_sentences() {
    use partner::exit_sentence as s;
    assert_eq!(
        s(Mode::Review, Agent::Muse, Some(8), "", "quota", false, None),
        "muse was unavailable earlier in this session, so stack-partner skipped it: quota. Nothing was sent."
    );
    assert_eq!(
        s(
            Mode::Review,
            Agent::Codex,
            Some(9),
            "",
            "cannot write",
            false,
            None
        ),
        "stack-partner could not read or write its run ledger: cannot write. Nothing was sent."
    );
}

#[test]
fn nothing_was_sent_is_said_only_when_no_events_file_was_ever_opened() {
    use partner::exit_sentence as s;
    for exit in [1, 2, 3, 4, 8, 9] {
        let none = s(Mode::Review, Agent::Codex, Some(exit), "", "x", false, None);
        assert!(none.ends_with("Nothing was sent."), "{none}");
        let opened = s(Mode::Review, Agent::Codex, Some(exit), "", "x", true, None);
        assert!(!opened.contains("Nothing was sent"), "{opened}");
        assert!(opened.ends_with("The partner was started."), "{opened}");
    }
    for exit in [0, 5, 6, 7] {
        let got = s(
            Mode::Implement,
            Agent::Codex,
            Some(exit),
            "",
            "x",
            false,
            Some("/wt"),
        );
        assert!(!got.contains("Nothing was sent"), "{exit}: {got}");
    }
}

#[test]
fn a_review_that_exits_five_is_not_drawn_as_a_clean_review() {
    let got = partner::exit_sentence(
        Mode::Review,
        Agent::Codex,
        Some(5),
        "findings: 0\n",
        "x",
        true,
        None,
    );
    assert!(got.contains("This is not a clean review."), "{got}");
    assert!(!got.contains("0 candidate"), "{got}");
}

#[test]
fn an_implement_timeout_is_said_beside_whichever_exit_it_ended_on() {
    let stdout = "partner: codex timed out after 1800s; keeping what it changed\n";
    for exit in [0, 6, 7] {
        let got = partner::exit_sentence(
            Mode::Implement,
            Agent::Codex,
            Some(exit),
            stdout,
            "x",
            true,
            Some("/wt"),
        );
        assert!(
            got.ends_with(" The partner hit its time limit; what it had changed was kept."),
            "{exit}: {got}"
        );
    }
    let quiet = partner::exit_sentence(
        Mode::Implement,
        Agent::Codex,
        Some(0),
        "",
        "x",
        true,
        Some("/wt"),
    );
    assert!(!quiet.contains("time limit"));
}

#[test]
fn the_run_line_is_drawn_verbatim_among_what_stack_partner_printed() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    runtime().block_on(f.launch(f.review())).unwrap();
    let view = f.finished();
    let run = view
        .printed
        .iter()
        .find(|l| l.starts_with("run: "))
        .expect("no run: line");
    assert!(run.contains("stack-partner accept"), "{run}");
    assert_eq!(
        view.sentence.as_deref(),
        Some("codex returned 0 candidate findings. None counts until it is verified.")
    );
}

// --------------------------------------------------------------------- review round 1

/// Wait until the stand-in, the wrapper's grandchild, is running.
fn wait_for_the_partner(f: &Fixture) {
    for _ in 0..200 {
        if f.record.join("argv").exists() {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("the stand-in never started");
}

#[test]
fn a_confirmed_sheet_launches_once_and_pressing_it_again_is_refused() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    let draft = f.review();
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &draft))
        .unwrap();
    let shown = shown(draft, &sheet);
    runtime()
        .block_on(partner::launch(&f.host, &f.task, &shown))
        .unwrap();
    f.finished();
    // The same slug again would name the first run's state directory and its answer.
    let again = runtime()
        .block_on(partner::launch(&f.host, &f.task, &shown))
        .unwrap_err();
    assert_eq!(again.code, "partner_line_changed", "{}", again.message);
    assert_eq!(f.asked.lock().unwrap().len(), 1, "Rules were asked again");
}

#[test]
fn a_stop_for_another_run_leaves_the_running_one_alone() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            sleep: Some(60),
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    f.something_to_review();
    runtime().block_on(f.launch(f.review())).unwrap();
    wait_for_the_partner(&f);
    let running = partner::view(&f.host, &f.task).unwrap();
    let stale = partner::stop(&f.host, &f.task, "terv-1-20000101-000000").unwrap_err();
    assert_eq!(stale.code, "partner_not_running");
    assert!(partner::view(&f.host, &f.task).unwrap().running);
    assert!(!partner::view(&f.host, &f.task).unwrap().stopped);
    partner::stop(&f.host, &f.task, &running.slug).unwrap();
    f.finished();
}

#[test]
fn a_review_of_a_task_with_its_own_checkout_runs_in_that_checkout() {
    let Some(f) = Fixture::new(
        Some("codex"),
        false,
        Behaviour {
            last_json: Some(r#"{"findings":[]}"#.into()),
            ..Behaviour::default()
        },
    ) else {
        return;
    };
    // The project root stays on main, with nothing to review; the Task's change is elsewhere.
    let tree = f.dir.path().join("task-tree");
    git(
        &f.host.root,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "feature",
            tree.to_str().unwrap(),
        ],
    );
    std::fs::write(tree.join("source.txt"), "changed\n").unwrap();
    git(&tree, &["commit", "-q", "-am", "change"]);
    f.host
        .board
        .set_task_checkout(
            &f.task,
            "feature",
            tree.to_str().unwrap(),
            tervin_core::now(),
        )
        .unwrap();
    let sheet = runtime().block_on(f.launch(f.review())).unwrap();
    assert!(
        sheet
            .sends
            .iter()
            .any(|line| line.contains(tree.to_str().unwrap())),
        "the sheet does not name the checkout: {:?}",
        sheet.sends
    );
    let view = f.finished();
    assert_eq!(view.exit, Some(0), "{view:?}");
    assert!(view.state_dir.is_some(), "{view:?}");
}

#[test]
fn a_brief_that_links_outside_the_repository_is_named_by_where_it_leads() {
    let f = Fixture::with_stack(
        Err("no stack".into()),
        Some("codex"),
        false,
        Behaviour::default(),
    );
    let private = f.dir.path().join("private.md");
    std::fs::write(&private, "not for a partner\n").unwrap();
    std::os::unix::fs::symlink(&private, f.host.root.join("brief.md")).unwrap();
    let mut draft = f.review();
    draft.spec = Some("brief.md".into());
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &draft))
        .unwrap();
    let target = std::fs::canonicalize(&private).unwrap();
    assert!(
        sheet
            .sends
            .iter()
            .any(|line| line.contains(target.to_str().unwrap())),
        "{:?}",
        sheet.sends
    );
}

#[test]
fn a_brief_named_like_an_option_or_stdin_is_refused() {
    let f = Fixture::with_stack(
        Err("no stack".into()),
        Some("codex"),
        false,
        Behaviour::default(),
    );
    for spec in ["-", "--retry"] {
        let mut draft = f.review();
        draft.spec = Some(spec.into());
        let refused = runtime()
            .block_on(partner::sheet(&f.host, &f.task, &draft))
            .unwrap_err();
        assert_eq!(refused.code, "partner_draft", "{spec}: {}", refused.message);
    }
}

#[test]
fn a_task_that_took_a_checkout_while_the_partner_ran_keeps_it() {
    let f = Fixture::with_stack(
        Err("no stack".into()),
        Some("codex"),
        false,
        Behaviour::default(),
    );
    f.host
        .board
        .set_task_branch(&f.task, "tervin/own", tervin_core::now())
        .unwrap();
    let refused = f.host.board.set_task_checkout(
        &f.task,
        "partner/codex/x",
        "/elsewhere",
        tervin_core::now(),
    );
    assert!(
        refused.is_err(),
        "the partner's checkout replaced the Task's own"
    );
    let task = f.host.board.task(&f.task).unwrap().unwrap();
    assert_eq!(task.branch.as_deref(), Some("tervin/own"));
}

/// Spec 026 T026: the wrapper's findings through spec 043's reader, onto the Task's own rows.
#[test]
fn a_partner_reviews_findings_are_kept_on_the_task_each_a_candidate() {
    let findings = r#"{"findings":[{"severity":"high","file":"source.txt","line":1,"failing_case":"an empty list returns 1","evidence":"line 1 reads xs[0]"}]}"#;
    for own_checkout in [true, false] {
        let Some(f) = Fixture::new(
            Some("codex"),
            false,
            Behaviour {
                last_json: Some(findings.into()),
                ..Behaviour::default()
            },
        ) else {
            return;
        };
        f.something_to_review();
        if own_checkout {
            let root = f.host.root.display().to_string();
            let at = tervin_core::now();
            f.host
                .board
                .set_task_checkout(&f.task, "feature", &root, at)
                .unwrap();
        }
        runtime().block_on(f.launch(f.review())).unwrap();
        if !own_checkout {
            // The answer is still drawn, and why nothing was kept is said beside it.
            wait_for_the_partner(&f);
            let view = settled(&f);
            let said = view.sentence.unwrap();
            assert!(said.contains("not kept on the Task"), "{said}");
            assert!(matches!(
                view.answer,
                Some(partner::PartnerAnswer::Findings(_))
            ));
            assert!(f.host.board.findings(&f.task).unwrap().is_empty());
            continue;
        }
        let view = f.finished();
        let kept = f.host.board.findings(&f.task).unwrap();
        assert_eq!(kept.len(), 1, "{view:?}");
        assert_eq!(kept[0].reviewer, "stack-partner:codex");
        assert_eq!(kept[0].run_id, view.slug);
        assert_eq!(kept[0].state, tervin_work::FindingState::Candidate);
        assert_eq!(kept[0].judged_by, None);
        let finding = &kept[0].finding;
        assert_eq!((finding.path.as_str(), finding.line), ("source.txt", 1));
        assert_eq!(finding.text, "an empty list returns 1");
        assert_eq!(
            finding.failing_case.as_deref(),
            Some("an empty list returns 1")
        );
        assert_eq!(finding.severity.as_deref(), Some("high"));
        assert_eq!(finding.evidence.as_deref(), Some("line 1 reads xs[0]"));
    }
}

/// The run's view once it has ended, whether or not everything it left could be kept.
fn settled(f: &Fixture) -> partner::RunView {
    let until = std::time::Instant::now() + std::time::Duration::from_secs(30);
    loop {
        let view = partner::view(&f.host, &f.task).unwrap();
        if !view.running {
            return view;
        }
        assert!(std::time::Instant::now() < until, "{view:?}");
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
}

/// A Task with its own checkout beside a project that has work of its own, and a stand-in for the
/// wrapper that says where it was started: no code goes anywhere, and no claude-stack is needed.
fn checked_out() -> (Fixture, PathBuf) {
    let mut f = Fixture::with_stack(
        Err("set below".into()),
        Some("codex"),
        false,
        Behaviour::default(),
    );
    let stack = f.dir.path().join("stack");
    let program = stack.join("bin/stack-partner");
    std::fs::create_dir_all(program.parent().unwrap()).unwrap();
    std::fs::write(
        &program,
        "#!/bin/sh\n[ \"$1\" = check ] && { echo 'ok: codex'; exit; }\nprintf '%s%s' \"$PWD\" \"$GIT_DIR\" > \"$HOME/started\"\n",
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    Arc::get_mut(&mut f.host).unwrap().stack = Ok(stack);
    let tree = f.dir.path().join("task-tree");
    let at = tree.to_str().unwrap();
    git(&f.host.root, &["worktree", "add", "-q", "-b", "task", at]);
    commit(&tree, "task");
    f.host
        .board
        .set_task_checkout(&f.task, "task", at, tervin_core::now())
        .unwrap();
    f.something_to_review();
    (f, tree)
}

/// Record `at` as the Task's checkout, in place of any it has.
fn moved_to(board: &tervin_work::Store, task: &TaskId, at: Option<&Path>) {
    let mut task = board.task(task).unwrap().unwrap();
    task.branch = at.map(|_| "other".into());
    task.worktree = at.map(|at| at.display().to_string());
    board.update_task(&task).unwrap();
}

/// Another checkout of the same commit.
fn another_checkout(f: &Fixture) -> PathBuf {
    let other = f.dir.path().join("other");
    let at = other.to_str().unwrap();
    let args = ["worktree", "add", "-q", "-b", "other", at, "task"];
    git(&f.host.root, &args);
    other
}

fn commit(at: &Path, text: &str) {
    std::fs::write(at.join("source.txt"), format!("{text}\n")).unwrap();
    git(at, &["commit", "-q", "-am", text]);
}

fn started(f: &Fixture) -> Option<String> {
    std::fs::read_to_string(f.dir.path().join("home/started")).ok()
}

/// What the person confirmed is the checkout and the commits the sheet named. Either one changed
/// is refused, and nothing is started: not there, and not in the open project (#937).
#[test]
fn a_review_whose_checkout_or_commits_changed_since_the_sheet_starts_nothing() {
    type Change = fn(&Fixture, &Path);
    let changes: [(&str, Change); 6] = [
        ("the checkout is gone", |_, tree| {
            std::fs::remove_dir_all(tree).unwrap()
        }),
        ("the Task has another checkout", |f, _| {
            moved_to(&f.host.board, &f.task, Some(&another_checkout(f)));
        }),
        ("another directory is at its path", |f, tree| {
            std::fs::remove_dir_all(tree).unwrap();
            let (root, at) = (f.host.root.to_str().unwrap(), tree.to_str().unwrap());
            git(f.dir.path(), &["clone", "-q", "-b", "task", root, at]);
            git(tree, &["branch", "-q", "main", "origin/main"]);
        }),
        ("a commit was added", |_, tree| commit(tree, "more")),
        ("the base moved past the change", |f, _| {
            git(&f.host.root, &["branch", "-f", "main", "task"]);
        }),
        ("the brief was edited", |f, _| {
            std::fs::write(f.dir.path().join("brief.md"), "Something else.\n").unwrap()
        }),
    ];
    for (what, change) in changes {
        let (f, tree) = checked_out();
        let mut draft = f.review();
        draft.spec = Some(f.spec());
        let sheet = runtime()
            .block_on(partner::sheet(&f.host, &f.task, &draft))
            .unwrap();
        assert!(sheet.confirm, "{sheet:?}");
        change(&f, &tree);
        let refused = runtime().block_on(partner::launch(&f.host, &f.task, &shown(draft, &sheet)));
        if refused.is_ok() {
            f.finished();
        }
        assert_eq!(started(&f), None, "{what}: a review was started");
        assert!(refused.is_err(), "{what}");
        assert!(
            f.asked.lock().unwrap().is_empty(),
            "{what}: put to the rules"
        );
    }
}

/// Tervin Rules can hold a press for as long as a fingerprint takes, so what the sheet showed is
/// looked at again once they have answered (#937).
#[test]
fn a_checkout_that_changes_while_the_rules_answer_starts_nothing() {
    for committed in [true, false] {
        let (mut f, tree) = checked_out();
        let other = another_checkout(&f);
        let (board, task) = (f.host.board.clone(), f.task.clone());
        Arc::get_mut(&mut f.host).unwrap().permit = Arc::new(move |_, _| {
            match committed {
                true => commit(&tree, "while the prompt was up"),
                false => moved_to(&board, &task, Some(&other)),
            }
            Ok(Gate::EnforcedAllow)
        });
        let sheet = runtime()
            .block_on(partner::sheet(&f.host, &f.task, &f.review()))
            .unwrap();
        let press = shown(f.review(), &sheet);
        let refused = runtime().block_on(partner::launch(&f.host, &f.task, &press));
        if refused.is_ok() {
            f.finished();
        }
        assert_eq!(started(&f), None, "committed {committed}: it was started");
        assert_eq!(refused.unwrap_err().code, "partner_line_changed");
        assert!(partner::view(&f.host, &f.task).is_none());
    }
}

/// A Task whose checkout is gone has no review to draw: the open project is not its change (#937),
/// nor is it through a directory left inside it, which Git reads as the project.
#[test]
fn a_task_whose_checkout_is_gone_draws_no_sheet_for_the_open_project() {
    let (f, tree) = checked_out();
    std::fs::remove_dir_all(&tree).unwrap();
    let left = f.host.root.join("left");
    std::fs::create_dir(&left).unwrap();
    for gone in [tree, left] {
        moved_to(&f.host.board, &f.task, Some(&gone));
        let refused = runtime()
            .block_on(partner::sheet(&f.host, &f.task, &f.review()))
            .unwrap_err();
        assert_eq!(refused.code, "partner_checkout_gone");
        assert!(
            refused.message.contains(gone.to_str().unwrap()),
            "{}",
            refused.message
        );
    }
}

/// The partner's branch is cut from HEAD, so a hand-off is held to the commit the sheet read (#937).
#[test]
fn a_hand_off_whose_head_moved_since_the_sheet_starts_nothing() {
    let (f, _) = checked_out();
    moved_to(&f.host.board, &f.task, None);
    let draft = f.implement();
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &draft))
        .unwrap();
    assert!(sheet.confirm, "{sheet:?}");
    commit(&f.host.root, "moved");
    let refused = runtime().block_on(partner::launch(&f.host, &f.task, &shown(draft, &sheet)));
    if refused.is_ok() {
        f.finished();
    }
    assert_eq!(started(&f), None, "a hand-off was started");
    assert!(refused.is_err());
}

/// Work landing on the base that leaves the reviewed diff as it was asks for no fresh sheet, and
/// the run starts in the Task's checkout, whatever repository Tervin's own environment names (#937).
#[test]
fn a_review_whose_diff_is_unchanged_starts_in_the_checkout_the_sheet_named() {
    let (mut f, tree) = checked_out();
    let project = f.host.root.join(".git").into_os_string();
    let host = Arc::get_mut(&mut f.host).unwrap();
    host.env.push(("GIT_DIR".into(), project));
    let sheet = runtime()
        .block_on(partner::sheet(&f.host, &f.task, &f.review()))
        .unwrap();
    git(&f.host.root, &["checkout", "-q", "main"]);
    commit(&f.host.root, "landed meanwhile");
    runtime()
        .block_on(partner::launch(
            &f.host,
            &f.task,
            &shown(f.review(), &sheet),
        ))
        .unwrap();
    f.finished();
    let tree = tree.canonicalize().unwrap();
    assert_eq!(started(&f).unwrap().trim(), tree.to_str().unwrap());
}
