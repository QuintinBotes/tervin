//! A spec-kit feature's Tasks as GitHub issues (spec 001 US3), against a recording stand-in for
//! `gh` like `pr_loop.rs`'s. **No test here runs the real `gh`**: what these hold is what Tervin
//! asks and what it does with an answer of that shape.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use block_engine::run::{Actor, Gate};
use tervin_app::commands::CommandError;
use tervin_app::issues::{Issues, IssuesShown, IssuesView};
use tervin_app::{speckit, work};
use tervin_core::binaries::Located;
use tervin_work::TaskStatus;

const SPEC: &str = "# Feature Specification: Demo\n\n\
    ### User Story 1 - Import tasks (Priority: P1)\n\n\
    Text.\n\n\
    **Independent Test**: import the fixture and count the cards.\n";

const TASKS: &str = "# Tasks\n\n\
    ## Phase 1: Setup\n\n\
    - [ ] T001 Fixtures in tests/fixtures\n\n\
    ## Phase 3: User Story 1 - Import tasks (Priority: P1)\n\n\
    - [ ] T012 [P] [US1] Parse the line in src/speckit.rs\n\
    - [ ] T014 [US1] Import it in src/work.rs (depends on T012)\n";

fn git(root: &Path, args: &[&str]) {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
}

struct Fixture {
    dir: tempfile::TempDir,
    board: Arc<tervin_work::Store>,
    store: Arc<block_engine::Store>,
    asked: Arc<Mutex<Vec<String>>>,
    denied: Arc<Mutex<bool>>,
    /// The project the window has open, which a test may switch.
    open: Arc<Mutex<Option<PathBuf>>>,
}

impl Fixture {
    fn new() -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        for (name, text) in [
            ("specs/001-demo/spec.md", SPEC),
            ("specs/001-demo/tasks.md", TASKS),
        ] {
            let path = root.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        git(&root, &["init", "-q", "-b", "main"]);
        git(
            &root,
            &["remote", "add", "origin", "git@github.com:owner/repo.git"],
        );
        let here = dir.path().display();
        std::fs::create_dir(dir.path().join("calls")).unwrap();
        std::fs::write(
            dir.path().join("gh"),
            format!(
                "#!/bin/sh\n\
                 d='{here}'\n\
                 name=\"$1-$2\"\n\
                 n=0; until /bin/mkdir \"$d/calls/$n\" 2>/dev/null; do n=$((n+1)); done\n\
                 printf '%s\\n' \"$@\" > \"$d/calls/$n.args\"\n\
                 /bin/cat > \"$d/calls/$n.stdin\"\n\
                 if [ \"$name\" = issue-create ]; then\n\
                   c=$(/bin/ls \"$d/calls\" | /usr/bin/grep -c args); echo \"https://github.com/owner/repo/issues/$((40+c))\"; exit 0\n\
                 fi\n\
                 [ -f \"$d/$name.out\" ] && /bin/cat \"$d/$name.out\"\n\
                 exit 0\n"
            ),
        )
        .unwrap();
        std::fs::set_permissions(
            dir.path().join("gh"),
            std::fs::Permissions::from_mode(0o755),
        )
        .unwrap();
        let board = Arc::new(tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let f = Self {
            dir,
            board,
            store: Arc::new(block_engine::Store::open_in_memory().unwrap()),
            asked: Arc::default(),
            denied: Arc::default(),
            open: Arc::default(),
        };
        f.answer("issue-list", "[]");
        f.answer("repo-view", r#"{"nameWithOwner":"owner/repo"}"#);
        f.answer("issue-view", r#"{"body":""}"#);
        f.answer(
            "label-list",
            r#"[{"name":"speckit"},{"name":"001-demo"},{"name":"US1"}]"#,
        );
        let key = f.key();
        speckit::import(&f.board, &f.root(), &key, "001-demo").unwrap();
        Some(f)
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }

    fn key(&self) -> String {
        self.root().display().to_string()
    }

    fn answer(&self, command: &str, out: &str) {
        std::fs::write(self.dir.path().join(format!("{command}.out")), out).unwrap();
    }

    fn issues(&self) -> Issues {
        let (asked, denied) = (self.asked.clone(), self.denied.clone());
        let (open, root) = (self.open.clone(), self.root());
        Issues {
            open_project: Arc::new(move || open.lock().unwrap().clone().unwrap_or(root.clone())),
            gh: tervin_app::pull_request::Gh::of(&Located::OnPath(self.dir.path().join("gh"))),
            board: self.board.clone(),
            store: self.store.clone(),
            git: git_service::GitService::new(),
            root: self.root(),
            permit: Arc::new(move |command| {
                asked.lock().unwrap().push(command.to_string());
                if *denied.lock().unwrap() {
                    return Err(CommandError {
                        code: "rules".into(),
                        message: "Tervin Rules stopped it: a rule".into(),
                    });
                }
                Ok(Gate::EnforcedAllow)
            }),
        }
    }

    async fn view(&self) -> IssuesView {
        self.issues().view(&self.key(), "001-demo").await.unwrap()
    }

    fn shown(view: &IssuesView) -> IssuesShown {
        IssuesShown {
            repo: view.repo.clone().unwrap(),
            drafts: view.drafts.clone(),
        }
    }

    fn created(&self) -> Vec<(Vec<String>, String)> {
        let dir = self.dir.path().join("calls");
        let read = |n: usize, what: &str| std::fs::read_to_string(dir.join(format!("{n}.{what}")));
        (0..)
            .map_while(|n| Some((read(n, "args").ok()?, read(n, "stdin").ok()?)))
            .map(|(args, stdin)| (args.lines().map(str::to_owned).collect::<Vec<_>>(), stdin))
            .filter(|(args, _)| args[..2] == ["issue", "create"])
            .collect()
    }

    fn cards(&self) -> Vec<work::TaskCard> {
        work::list_tasks(&self.board, &self.key(), &work::TaskQuery::default()).unwrap()
    }
}

fn arg_after<'a>(args: &'a [String], flag: &str) -> Vec<&'a str> {
    args.windows(2)
        .filter(|w| w[0] == flag)
        .map(|w| w[1].as_str())
        .collect()
}

#[tokio::test]
async fn the_sheet_composes_one_issue_per_task_and_sends_nothing() {
    let Some(f) = Fixture::new() else { return };
    let view = f.view().await;
    assert_eq!(view.repo.as_deref(), Some("owner/repo"));
    let titles: Vec<_> = view.drafts.iter().map(|d| d.title.as_str()).collect();
    assert_eq!(
        titles,
        [
            "[001] T001: Fixtures in tests/fixtures",
            "[001] T012: Parse the line in src/speckit.rs",
            "[001] T014: Import it in src/work.rs",
        ]
    );
    assert!(f.created().is_empty(), "reading must not create");
    assert!(
        f.asked.lock().unwrap().is_empty(),
        "reading asks Rules nothing"
    );
}

#[tokio::test]
async fn creating_files_each_shown_issue_once_with_its_body_and_records_its_number() {
    let Some(f) = Fixture::new() else { return };
    let view = f.view().await;
    let made = f
        .issues()
        .create(&f.key(), "001-demo", &Fixture::shown(&view))
        .await
        .unwrap();
    assert_eq!(made.problem, None);
    let created = f.created();
    assert_eq!(created.len(), 3);
    for ((args, stdin), draft) in created.iter().zip(&view.drafts) {
        assert_eq!(arg_after(args, "--title"), [draft.title.as_str()]);
        assert_eq!(arg_after(args, "--repo"), ["github.com/owner/repo"]);
        assert_eq!(arg_after(args, "--label"), draft.labels);
        assert_eq!(stdin, &draft.body, "the body is the one the sheet showed");
    }
    assert_eq!(
        f.asked.lock().unwrap().len(),
        3,
        "each issue is put to Rules"
    );
    let rows = f.store.list_runs(None, None, 10, None).unwrap();
    assert_eq!(rows.len(), 3, "one Ledger row per issue sent");
    assert!(rows.iter().all(|r| matches!(r.run.actor, Actor::Human)));
    let numbers: Vec<_> = made.created.iter().map(|l| l.issue.number).collect();
    for linked in &made.created {
        let id = tervin_work::TaskId::from_external(linked.task_id.clone());
        assert_eq!(f.board.issue(&id).unwrap().as_ref(), Some(&linked.issue));
    }
    assert_eq!(numbers.len(), 3);
}

#[tokio::test]
async fn a_rerun_creates_zero() {
    let Some(f) = Fixture::new() else { return };
    let view = f.view().await;
    let made = f
        .issues()
        .create(&f.key(), "001-demo", &Fixture::shown(&view))
        .await
        .unwrap();
    let listed: Vec<String> = made
        .created
        .iter()
        .zip(&view.drafts)
        .map(|(linked, d)| {
            format!(
                r#"{{"number":{},"title":{:?},"state":"OPEN","url":{:?}}}"#,
                linked.issue.number, d.title, linked.issue.url
            )
        })
        .collect();
    f.answer("issue-list", &format!("[{}]", listed.join(",")));
    let again = f.view().await;
    assert!(again.drafts.is_empty(), "{:?}", again.drafts);
    assert_eq!(again.linked.len(), 3);
}

#[tokio::test]
async fn an_issue_filed_elsewhere_is_found_by_feature_and_t_id_and_a_second_features_t001_is_not_skipped(
) {
    let Some(f) = Fixture::new() else { return };
    f.answer(
        "issue-list",
        r#"[{"number":7,"title":"[002] T001: Another feature's","state":"OPEN","url":"https://github.com/owner/repo/issues/7"},
            {"number":8,"title":"T012: spec-kit's own title","state":"OPEN","url":"https://github.com/owner/repo/issues/8"},
            {"number":9,"title":"[001] T012: Parse the line","state":"OPEN","url":"https://github.com/owner/repo/issues/9"}]"#,
    );
    let view = f.view().await;
    let drafted: Vec<_> = view.drafts.iter().map(|d| d.t_id.as_str()).collect();
    assert_eq!(drafted, ["T001", "T014"]);
    assert_eq!(view.linked.len(), 1);
    assert_eq!(
        (view.linked[0].t_id.as_str(), view.linked[0].issue.number),
        ("T012", 9)
    );
    // T014 waits on T012, whose number is now known.
    assert!(view.drafts[1].body.contains("Blocked by #9"));
}

#[tokio::test]
async fn an_issue_closed_on_github_draws_closed_on_github_and_the_card_does_not_move() {
    let Some(f) = Fixture::new() else { return };
    f.answer(
        "issue-list",
        r#"[{"number":9,"title":"[001] T012: Parse the line","state":"OPEN","url":"https://github.com/owner/repo/issues/9"}]"#,
    );
    f.view().await;
    let before: Vec<_> = f
        .cards()
        .into_iter()
        .map(|c| (c.task.id.clone(), c.task.status))
        .collect();
    f.answer(
        "issue-list",
        r#"[{"number":9,"title":"[001] T012: Parse the line","state":"CLOSED","url":"https://github.com/owner/repo/issues/9"}]"#,
    );
    f.view().await;
    let cards = f.cards();
    let closed: Vec<_> = cards
        .iter()
        .filter_map(|c| c.issue.as_ref())
        .map(|i| (i.number, i.closed))
        .collect();
    assert_eq!(closed, [(9, true)]);
    let after: Vec<_> = cards
        .into_iter()
        .map(|c| (c.task.id.clone(), c.task.status))
        .collect();
    assert_eq!(before, after, "a closed issue moves no card");
    assert!(after.iter().all(|(_, s)| *s != TaskStatus::Done));
}

#[tokio::test]
async fn issues_not_as_shown_are_refused_and_nothing_is_sent() {
    let Some(f) = Fixture::new() else { return };
    let view = f.view().await;
    let mut shown = Fixture::shown(&view);
    shown.drafts[0].body.push_str("\nand one more line");
    let refused = f.issues().create(&f.key(), "001-demo", &shown).await;
    assert_eq!(refused.unwrap_err().code, "issues_moved");
    let mut elsewhere = Fixture::shown(&view);
    elsewhere.repo = "someone/else".into();
    let refused = f.issues().create(&f.key(), "001-demo", &elsewhere).await;
    assert_eq!(refused.unwrap_err().code, "issues_moved");
    let refused = f
        .issues()
        .create("/another/project", "001-demo", &Fixture::shown(&view))
        .await;
    assert!(refused.is_err());
    assert!(f.created().is_empty());
}

#[tokio::test]
async fn labels_the_repository_lacks_are_left_off_and_named() {
    let Some(f) = Fixture::new() else { return };
    f.answer("label-list", r#"[{"name":"speckit"}]"#);
    let view = f.view().await;
    assert_eq!(view.labels_left_off, ["001-demo", "US1"]);
    assert!(view.drafts.iter().all(|d| d.labels == ["speckit"]));
}

#[tokio::test]
async fn a_rule_that_stops_an_issue_stops_the_rest_and_sends_nothing_more() {
    let Some(f) = Fixture::new() else { return };
    *f.denied.lock().unwrap() = true;
    let view = f.view().await;
    let made = f
        .issues()
        .create(&f.key(), "001-demo", &Fixture::shown(&view))
        .await
        .unwrap();
    assert!(made.created.is_empty());
    assert!(made.problem.unwrap().contains("Tervin Rules stopped it"));
    assert!(f.created().is_empty());
}

#[tokio::test]
async fn a_repository_not_on_github_has_nowhere_to_file_and_says_so() {
    let Some(f) = Fixture::new() else { return };
    git(
        &f.root(),
        &["remote", "set-url", "origin", "/somewhere/else"],
    );
    let view = f.view().await;
    assert!(view
        .absent
        .unwrap()
        .contains("not a repository on github.com"));
    assert!(view.drafts.is_empty());
}

/// Filing issues is a person's press in the Specs view, and nothing else in the process may
/// reach it.
#[test]
fn filing_issues_is_reached_only_from_the_window() {
    fn files(dir: &Path, found: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                if path.file_name().is_none_or(|n| n != "node_modules") {
                    files(&path, found);
                }
            } else if path
                .extension()
                .is_some_and(|e| e == "rs" || e == "ts" || e == "tsx")
            {
                found.push(path);
            }
        }
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .unwrap();
    let mut sources = Vec::new();
    for entry in std::fs::read_dir(root.join("crates")).unwrap() {
        let src = entry.unwrap().path().join("src");
        if src.is_dir() {
            files(&src, &mut sources);
        }
    }
    files(&root.join("ui/src"), &mut sources);
    let mut reaching: Vec<String> = sources
        .iter()
        .filter(|path| !path.to_string_lossy().contains(".test."))
        .filter(|path| {
            let text = std::fs::read_to_string(path).unwrap_or_default();
            [
                "speckit_issues_create",
                "speckitIssuesCreate",
                "issues::Issues",
            ]
            .iter()
            .any(|word| text.contains(word))
        })
        .map(|path| path.strip_prefix(root).unwrap().display().to_string())
        .collect();
    reaching.sort();
    assert_eq!(
        reaching,
        [
            "crates/tervin-app/src/lib.rs",
            "crates/tervin-app/src/work.rs",
            "ui/src/lib/api.ts",
            "ui/src/surfaces/specs/IssuesSheet.tsx",
        ],
        "issues are filed by a person's press in the Specs view, and nowhere else"
    );
}

fn listed(issues: &[(u32, &str, &str)]) -> String {
    let rows: Vec<String> = issues
        .iter()
        .map(|(n, title, state)| {
            format!(
                r#"{{"number":{n},"title":{title:?},"state":"{state}","url":"https://github.com/owner/repo/issues/{n}"}}"#
            )
        })
        .collect();
    format!("[{}]", rows.join(","))
}

fn drafted(view: &IssuesView) -> Vec<&str> {
    view.drafts.iter().map(|d| d.t_id.as_str()).collect()
}

#[tokio::test]
async fn a_renamed_repository_is_shown_and_sent_under_the_name_github_gives_it() {
    let Some(f) = Fixture::new() else { return };
    f.answer("repo-view", r#"{"nameWithOwner":"new-org/project"}"#);
    let view = f.view().await;
    assert_eq!(view.repo.as_deref(), Some("new-org/project"));
    let made = f
        .issues()
        .create(&f.key(), "001-demo", &Fixture::shown(&view))
        .await
        .unwrap();
    let created = f.created();
    assert_eq!(
        arg_after(&created[0].0, "--repo"),
        ["github.com/new-org/project"]
    );
    // The stand-in answers with an address on owner/repo, which is not where it was sent.
    assert!(made.created.is_empty());
    assert!(made.problem.unwrap().contains("new-org/project"));
    assert_eq!(
        created.len(),
        1,
        "a send that landed elsewhere stops the rest"
    );
}

#[tokio::test]
async fn an_issue_recorded_on_another_repository_or_retitled_is_not_this_tasks() {
    let Some(f) = Fixture::new() else { return };
    f.answer(
        "issue-list",
        &listed(&[(9, "[001] T012: Parse the line", "OPEN")]),
    );
    let first = f.view().await;
    let t012 = tervin_work::TaskId::from_external(first.linked[0].task_id.clone());
    // Another repository's #9 is another issue.
    f.answer("repo-view", r#"{"nameWithOwner":"other/repo"}"#);
    f.answer("issue-list", &listed(&[]));
    let elsewhere = f.view().await;
    assert_eq!(drafted(&elsewhere), ["T001", "T012", "T014"]);
    assert!(!elsewhere.drafts[2].body.contains("Blocked by #9"));
    // Back home, #9 retitled to name other work.
    f.answer("repo-view", r#"{"nameWithOwner":"owner/repo"}"#);
    f.answer(
        "issue-list",
        &listed(&[(9, "[002] T099: Unrelated", "OPEN")]),
    );
    let retitled = f.view().await;
    assert_eq!(drafted(&retitled), ["T001", "T012", "T014"]);
    assert_eq!(
        f.board.issue(&t012).unwrap().unwrap().number,
        9,
        "nothing overwrote it"
    );
}

#[tokio::test]
async fn a_send_refused_as_moved_leaves_the_board_as_it_was() {
    let Some(f) = Fixture::new() else { return };
    let view = f.view().await;
    f.answer(
        "issue-list",
        &listed(&[(9, "[001] T012: Parse the line", "OPEN")]),
    );
    let refused = f
        .issues()
        .create(&f.key(), "001-demo", &Fixture::shown(&view))
        .await;
    assert_eq!(refused.unwrap_err().code, "issues_moved");
    let t012 = tervin_work::TaskId::from_external(view.drafts[1].task_id.clone());
    assert_eq!(f.board.issue(&t012).unwrap(), None);
}

#[tokio::test]
async fn one_issue_is_never_two_tasks_and_a_trailer_naming_another_feature_is_not_this_ones() {
    let Some(f) = Fixture::new() else { return };
    f.answer(
        "issue-list",
        &listed(&[(9, "[001] T014: Replace what T012 did", "OPEN")]),
    );
    let view = f.view().await;
    assert_eq!(drafted(&view), ["T001", "T012"]);
    assert_eq!(view.linked.len(), 1);
    assert_eq!(view.linked[0].t_id, "T014");

    let Some(f) = Fixture::new() else { return };
    f.answer("issue-list", &listed(&[(9, "[001] T012: Parse", "OPEN")]));
    f.answer(
        "issue-view",
        r#"{"body":"- [ ] T012 x\n\nspeckit: specs/001-other/tasks.md#T012"}"#,
    );
    assert_eq!(drafted(&f.view().await), ["T001", "T012", "T014"]);
}

#[tokio::test]
async fn a_repository_with_more_issues_than_tervin_reads_offers_nothing_to_send() {
    let Some(f) = Fixture::new() else { return };
    let many: Vec<(u32, String)> = (1..=10_000).map(|n| (n, format!("Issue {n}"))).collect();
    let rows: Vec<(u32, &str, &str)> = many.iter().map(|(n, t)| (*n, t.as_str(), "OPEN")).collect();
    f.answer("issue-list", &listed(&rows));
    let view = f.view().await;
    assert!(view.drafts.is_empty());
    assert!(view.problem.unwrap().contains("10000 issues or more"));
}

#[tokio::test]
async fn a_read_for_another_project_is_refused_before_github_is_asked() {
    let Some(f) = Fixture::new() else { return };
    let refused = f.issues().view("/another/project", "001-demo").await;
    assert!(refused.is_err());
    assert!(!f.dir.path().join("calls/0.args").exists(), "gh was run");
}

#[tokio::test]
async fn a_switch_of_the_open_project_mid_send_sends_nothing_more() {
    let Some(f) = Fixture::new() else { return };
    let view = f.view().await;
    *f.open.lock().unwrap() = Some(PathBuf::from("/another/project"));
    let made = f
        .issues()
        .create(&f.key(), "001-demo", &Fixture::shown(&view))
        .await
        .unwrap();
    assert!(made.created.is_empty());
    assert!(made.problem.unwrap().contains("open project changed"));
    assert!(f.created().is_empty());
    assert!(
        f.asked.lock().unwrap().is_empty(),
        "Rules was not asked about it"
    );
}

#[tokio::test]
async fn a_repository_with_no_labels_leaves_every_label_off() {
    let Some(f) = Fixture::new() else { return };
    f.answer("label-list", "");
    let view = f.view().await;
    assert_eq!(view.problem, None);
    assert_eq!(view.labels_left_off, ["speckit", "001-demo", "US1"]);
    assert_eq!(view.drafts.len(), 3);
}

// ------------------------------------------------------------- Launchpad (spec 013 US5)

const OPEN: &str = r#"[{"number":9,"title":"Retry the charge","state":"OPEN","url":"https://github.com/owner/repo/issues/9"}]"#;

fn launchpad() -> Option<Fixture> {
    let f = Fixture::new()?;
    f.answer("issue-list", OPEN);
    f.answer(
        "pr-list",
        r#"[{"number":12,"title":"Add a retry","state":"OPEN","url":"https://github.com/owner/repo/pull/12"}]"#,
    );
    f.answer(
        "issue-view",
        r#"{"number":9,"title":"Retry the charge","state":"OPEN","url":"https://github.com/owner/repo/issues/9","body":"It fails once an hour."}"#,
    );
    Some(f)
}

#[tokio::test]
async fn an_open_issue_becomes_one_task_that_names_it_and_nothing_is_sent() {
    let Some(f) = launchpad() else { return };
    let before = f.cards().len();
    let pad = f.issues().launchpad(&f.key()).await.unwrap();
    assert_eq!(pad.repo.as_deref(), Some("owner/repo"));
    assert_eq!((pad.issues[0].number, pad.pull_requests[0].number), (9, 12));
    assert_eq!(pad.issues[0].task_key, None);
    assert_eq!(f.cards().len(), before, "listing files nothing");

    let key = f.issues().take(&f.key(), "owner/repo", 9).await.unwrap();
    let cards = f.cards();
    let card = cards.iter().find(|card| card.task.key == key).unwrap();
    assert_eq!(card.task.title, "Retry the charge");
    assert_eq!(
        card.task.body,
        "From https://github.com/owner/repo/issues/9, as it was written there:\n\nIt fails once an hour."
    );
    assert_eq!(card.issue.as_ref().unwrap().number, 9);
    assert!(card.task.thread_id.is_none(), "no agent was started");

    let again = f
        .issues()
        .take(&f.key(), "owner/repo", 9)
        .await
        .unwrap_err();
    assert!(again.message.contains(&key), "{again:?}");
    assert_eq!(f.cards().len(), before + 1);
    let pad = f.issues().launchpad(&f.key()).await.unwrap();
    assert_eq!(pad.issues[0].task_key.as_ref(), Some(&key));
    assert!(f.created().is_empty() && f.asked.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_list_of_one_repository_files_nothing_from_the_one_origin_names_now() {
    let Some(f) = launchpad() else { return };
    let before = f.cards().len();
    let refused = f.issues().take(&f.key(), "owner/other", 9).await;
    let refused = refused.unwrap_err().message;
    assert!(refused.contains("origin names owner/repo now"), "{refused}");
    assert_eq!(f.cards().len(), before);
}

#[tokio::test]
async fn a_task_made_just_before_tervin_ended_is_not_made_again() {
    let Some(f) = launchpad() else { return };
    // The Task was filed and its issue not yet recorded: only its body names it.
    let draft = tervin_app::work::TaskDraft {
        spec_id: None,
        title: "Retry the charge".into(),
        body: "From https://github.com/owner/repo/issues/9, as it was written there:\n\nIt".into(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let made = tervin_app::work::create_task(&f.board, &f.key(), &draft).unwrap();
    let again = f.issues().take(&f.key(), "owner/repo", 9).await;
    let again = again.unwrap_err().message;
    assert!(again.contains(&made.task.key), "{again}");
}

#[tokio::test]
async fn an_issue_closed_since_it_was_listed_is_not_filed() {
    let Some(f) = launchpad() else { return };
    let before = f.cards().len();
    f.answer(
        "issue-view",
        r#"{"number":9,"title":"Retry the charge","state":"CLOSED","url":"https://github.com/owner/repo/issues/9","body":""}"#,
    );
    let refused = f
        .issues()
        .take(&f.key(), "owner/repo", 9)
        .await
        .unwrap_err();
    assert!(refused.message.contains("no longer open"), "{refused:?}");
    assert_eq!(f.cards().len(), before);
}

#[tokio::test]
async fn a_project_with_no_github_origin_lists_nothing_and_asks_github_nothing() {
    let Some(f) = launchpad() else { return };
    git(&f.root(), &["remote", "remove", "origin"]);
    let pad = f.issues().launchpad(&f.key()).await.unwrap();
    assert!(pad.absent.is_some() && pad.issues.is_empty());
    assert!(!f.dir.path().join("calls/0.args").exists());
}
