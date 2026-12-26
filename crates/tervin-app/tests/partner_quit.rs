//! Quitting Tervin while a partner runs (spec 026 US5): the process is stopped and its one Run
//! sealed. A file of its own because `partner::stop_all` stops every run in the process, and the
//! tests in `partner_run.rs` share one.

#[path = "support/stack.rs"]
mod support;

use std::sync::Arc;
use std::time::Duration;

use block_engine::run::{Gate, Outcome};
use support::{child_env, git, probed_flags, real_stack, repository, stand_in, Behaviour};
use tervin_app::partner::{self, Agent, Draft, Host, Mode, Shown};
use tervin_app::work::{self, TaskDraft};

#[test]
fn quitting_tervin_stops_a_running_partner_and_seals_its_run() {
    let stack = match real_stack() {
        Ok(stack) => stack,
        Err(why) => return eprintln!("skipped: {why}"),
    };
    let dir = tempfile::tempdir().unwrap();
    let root = repository(dir.path());
    let (bin, record) = (dir.path().join("bin"), dir.path().join("record"));
    let behaviour = Behaviour {
        sleep: Some(60),
        last_json: Some(r#"{"findings":[]}"#.into()),
        ..Behaviour::default()
    };
    stand_in(
        &bin,
        "codex",
        &probed_flags(Some(&stack), "codex"),
        &record,
        &behaviour,
    );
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
    .task
    .id;
    git(&root, &["checkout", "-q", "-b", "feature"]);
    std::fs::write(root.join("source.txt"), "changed\n").unwrap();
    git(&root, &["commit", "-q", "-am", "change"]);
    let host = Arc::new(Host {
        stack: Ok(stack),
        board,
        store: Arc::new(block_engine::Store::open_in_memory().unwrap()),
        root,
        env: child_env(dir.path(), &bin, Some("codex")),
        partners_from: "STACK_PARTNERS is read from your login shell.".into(),
        permit: Arc::new(|_, _| Ok(Gate::EnforcedAllow)),
        preview: Arc::new(|_, _| None),
        changed: Arc::new(|| {}),
    });
    let draft = Draft {
        mode: Mode::Review,
        agent: Agent::Codex,
        spec: None,
        scopes: Vec::new(),
        base: Some("main".into()),
        model: None,
        effort: None,
        timeout: None,
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let sheet = runtime
        .block_on(partner::sheet(&host, &task, &draft))
        .unwrap();
    let shown = Shown {
        draft,
        slug: sheet.slug,
        line: sheet.line,
        mark: sheet.mark,
    };
    runtime
        .block_on(partner::launch(&host, &task, &shown))
        .unwrap();
    for _ in 0..200 {
        if record.join("argv").exists() {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    assert!(record.join("argv").exists(), "the stand-in never started");

    partner::stop_all(Duration::from_secs(20));

    assert!(
        !partner::view(&host, &task).unwrap().running,
        "still running after the quit"
    );
    let runs = host.store.list_runs(Some(&task), None, 10, None).unwrap();
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].run.outcome, Outcome::Interrupted);
    assert_eq!(runs[0].run.exit_code, None);
}
