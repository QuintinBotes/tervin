//! Spec 022: what Tervin depends on in circuit-breaker's `cb`, against the real one.
//!
//! `cb` is `TERVIN_CB` (its `bin/cb`), else the owner's checkout, else the one on PATH; each test
//! that needs it returns early and says so where there is none. Every session is opened in a
//! temporary repository, which is where circuit-breaker keeps its state.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use block_engine::run::{Actor, Gate, Outcome};
use block_engine::{Block, BlockStatus, Store};
use rules_engine::ActionKind;
use tervin_app::circuit_breaker::{
    check_args, command_started_with, found, keep_session, phases, read, run_log, session_during,
    tell, Answer, Breaker, Reading, Session, Verb,
};
use tervin_core::{PaneId, SessionId, ThreadId};

/// Past any answer on a loaded machine; the arbiter's own bound is tested in `state.rs`.
const PLENTY: Duration = Duration::from_secs(20);

/// A report in circuit-breaker's format whose result says nothing was verified.
const HONEST: &str = "STATE: VERIFY\nOBSERVATIONS: a\nHYPOTHESES: none\nDISCONFIRMING TEST: a\n\
                      RESULT: not verified, no suite here\nNEXT ACTION: none\nBLOCKED BY: nothing";

fn cb() -> Option<PathBuf> {
    let found = std::env::var_os("TERVIN_CB")
        .map(PathBuf::from)
        .or_else(|| {
            let home = std::env::var_os("HOME")?;
            Some(Path::new(&home).join("projects/circuit-breaker/bin/cb"))
        })
        .filter(|cb| cb.is_file())
        .or_else(|| tervin_core::binaries::which("cb").map(PathBuf::from))
        .filter(|cb| Breaker::at(cb).is_ok());
    if found.is_none() {
        eprintln!("circuit-breaker's `cb` was not found, so this test did not run");
    }
    found
}

/// A program run by hand in `dir`: its exit and what it printed.
fn by_hand(dir: &Path, program: &Path, args: &[&str]) -> (i32, String) {
    let out = Command::new(program)
        .args(args)
        .current_dir(dir)
        .env_remove("CLAUDE_PROJECT_DIR")
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (out.status.code().unwrap(), said)
}

/// A repository with one commit.
fn repository() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(dir.path()).unwrap();
    std::fs::write(root.join("a.txt"), "a\n").unwrap();
    for args in [
        &["init", "-q"][..],
        &["add", "a.txt"],
        &[
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.invalid",
            "-c",
            "core.hooksPath=/dev/null",
            "commit",
            "-qm",
            "one",
        ],
    ] {
        assert_eq!(by_hand(&root, Path::new("git"), args).0, 0, "{args:?}");
    }
    (dir, root)
}

/// A repository with a session open in OBSERVE, and the `cb` that opened it.
fn session() -> Option<(tempfile::TempDir, PathBuf, PathBuf)> {
    let cb = cb()?;
    let (dir, root) = repository();
    assert_eq!(by_hand(&root, &cb, &["init"]).0, 0);
    Some((dir, root, cb))
}

fn edit(root: &Path) -> Vec<String> {
    let file = root.join("a.txt");
    check_args(
        "claude-code",
        ActionKind::FileWrite,
        "Edit",
        "",
        Some(&file),
    )
}

#[test]
fn the_cb_contract_tervin_depends_on_still_holds() {
    let Some((_dir, root, cb)) = session() else {
        return;
    };
    let run = |args: &[&str]| by_hand(&root, &cb, args);
    assert_eq!(run(&["check", "--tool", "Edit"]).0, 2);
    assert_eq!(run(&["check", "--tool", "Read"]).0, 0);
    // A name it has not heard of passes, which is why no host's own word may reach it.
    assert_eq!(run(&["check", "--tool", "fileAccess"]).0, 0);

    // Nothing changed and nothing claimed is not a verification, and does not say it is one.
    let (exit, said) = run(&["check-stop"]);
    assert_eq!(
        (exit, said.as_str()),
        (0, "no change was made in this session")
    );
    std::fs::write(root.join("a.txt"), "b\n").unwrap();
    let (exit, said) = run(&["check-stop"]);
    assert_eq!(exit, 2);
    assert!(
        said.starts_with("verification is incomplete:\n  - no verification"),
        "{said}"
    );

    assert_eq!(run(&["transition", "verify"]).0, 0);
    for gate in ["unit", "reproduction"] {
        let recorded = run(&[
            "gate",
            gate,
            "--result",
            "unknown",
            "--evidence",
            "no suite",
        ]);
        assert_eq!(recorded.0, 0);
    }
    assert_eq!(run(&["check-stop"]).0, 3);
    let (exit, said) = run(&["check-stop", "--message", HONEST]);
    assert_eq!(
        (exit, said.as_str()),
        (0, "unverified, and the report says so")
    );

    let (exit, said) = run(&["status", "--json"]);
    assert_eq!(exit, 0);
    let status: serde_json::Value = serde_json::from_str(&said).unwrap();
    assert_eq!(status["state"], "VERIFY");
    for field in ["since", "treeNow"] {
        assert!(status[field].is_string(), "{field}: {status}");
    }
    for field in ["hypotheses", "experiments", "log"] {
        assert!(status[field].is_array(), "{field}: {status}");
    }
    let gate = &status["verification"]["gates"]["unit"];
    assert_eq!(gate["result"], "unknown");
    assert_eq!(gate["evidence"], "no suite");
    assert!(status["verification"]["diffHash"].is_string());

    assert_eq!(run(&["end"]).0, 0);
    assert!(!root.join(".claude/circuit-breaker/state.json").exists());
    assert_eq!(
        run(&["check", "--tool", "Edit"]).0,
        0,
        "no session holds nothing"
    );
}

#[test]
fn cb_is_asked_about_the_directory_and_never_through_claude_project_dir() {
    let Some((_dir, held, cb)) = session() else {
        return;
    };
    let (_free_dir, free) = repository();
    // Only this test sets it, and every other here takes it out of the child's environment.
    std::env::set_var("CLAUDE_PROJECT_DIR", &free);
    let breaker = Breaker::at(&cb).unwrap();
    let answer = breaker.check(&held, &edit(&held), PLENTY);
    assert!(matches!(answer, Answer::Refused(_)), "{answer:?}");
}

fn store() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
    (dir, store)
}

fn never() -> Result<Breaker, String> {
    panic!("`cb` was looked for where nothing asks for it")
}

fn open(reading: Reading) -> Session {
    match reading {
        Reading::Open(session) => *session,
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_session_is_read_as_cb_prints_it_and_no_session_starts_nothing() {
    let (_at, store) = store();
    let (_plain, plain) = repository();
    assert!(matches!(read(&plain, None, &store, &never), Reading::None));

    let Some((_dir, root, cb)) = session() else {
        return;
    };
    let find = || Breaker::at(&cb);
    let session = open(read(&root, None, &store, &find));
    let (_, said) = by_hand(&root, &cb, &["status", "--json"]);
    let said: serde_json::Value = serde_json::from_str(&said).unwrap();
    assert_eq!(session.status, said);
    assert_eq!(session.version.as_deref(), Some("0.2.0"));

    let missing = || Err("`cb` is not installed".to_string());
    match read(&root, None, &store, &missing) {
        Reading::Unread { reason } => assert_eq!(reason, "`cb` is not installed"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn check_stop_is_the_exit_and_the_words_and_takes_the_last_message_where_there_is_one() {
    let (Some((_dir, root, cb)), (_at, store)) = (session(), store()) else {
        return;
    };
    let find = || Breaker::at(&cb);
    let stop = |message| {
        open(read(&root, message, &store, &find))
            .check_stop
            .unwrap()
    };
    std::fs::write(root.join("a.txt"), "b\n").unwrap();
    let unsupported = stop(None);
    assert_eq!(unsupported.exit, 2);
    assert_eq!(unsupported.line, "verification is incomplete");
    assert!(unsupported.missing[0].starts_with("no verification"));

    by_hand(&root, &cb, &["transition", "verify"]);
    for gate in ["unit", "reproduction"] {
        by_hand(
            &root,
            &cb,
            &["gate", gate, "--result", "unknown", "--evidence", "none"],
        );
    }
    assert_eq!(stop(None).exit, 3);
    let honest = stop(Some(HONEST));
    assert_eq!(
        (honest.exit, honest.line.as_str()),
        (0, "unverified, and the report says so")
    );
}

/// What `command` left behind in `dir`, `ago` seconds before now: its Block, and the Ledger's row
/// for who ran it, where there is one.
fn ran(store: &Store, dir: &Path, command: &str, exit: i32, ago: i64, by: Option<Actor>) -> String {
    let mut block = Block::new(
        PaneId::new(),
        SessionId::new(),
        command,
        dir.display().to_string(),
        "local",
    );
    block.thread_id = Some(ThreadId::new());
    block.started_at = tervin_core::now() - jiff::SignedDuration::from_secs(ago);
    block.exit_code = Some(exit);
    block.status = if exit == 0 {
        BlockStatus::Succeeded
    } else {
        BlockStatus::Failed
    };
    store.upsert_block(&block).unwrap();
    if let Some(actor) = by {
        let run = tervin_app::ledger::block_run(&block, block.started_at, actor, Gate::Observed);
        store.append_run(&run).unwrap();
    }
    block.id.to_string()
}

fn agent() -> Option<Actor> {
    Some(Actor::Agent {
        runtime_id: "codex".into(),
    })
}

/// The session file with an experiment and a gate as `cb` at `97f63ab` writes them, 10 seconds
/// ago, in a phase that began 60 seconds ago. Written here because reaching them through a newer
/// `cb` needs its hooks; `cb status` still has to accept the file.
fn with_records(root: &Path) {
    let file = root.join(".claude/circuit-breaker/state.json");
    let mut state: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    let ago = |s: i64| serde_json::json!(tervin_core::now() - jiff::SignedDuration::from_secs(s));
    state["state"] = "VERIFY".into();
    // The phase the session is in now began after both: `since` bounds neither.
    state["since"] = ago(1);
    state["log"] = serde_json::json!([
        { "at": ago(60), "event": "transition", "from": "OBSERVE", "to": "EXPERIMENT" }
    ]);
    state["experiments"] = serde_json::json!([
        { "id": "E1", "hypothesis": "H1", "command": "cargo bench", "exit": 1,
          "artifact": null, "classification": "supports", "at": ago(10), "diffHash": "x" }
    ]);
    state["verification"] = serde_json::json!({
        "at": ago(20), "diffHash": "elsewhere", "scratch": [],
        "gates": { "unit": { "result": "pass", "evidence": "cargo test -p a", "at": ago(10) } }
    });
    std::fs::write(&file, state.to_string()).unwrap();
}

#[test]
fn a_record_is_the_agents_word_unless_a_block_with_its_command_and_exit_sits_in_its_phase() {
    let Some((_dir, root, cb)) = session() else {
        return;
    };
    with_records(&root);
    let find = || Breaker::at(&cb);
    let (_at, store) = store();
    let (_other, elsewhere) = repository();
    let nested = root.join("copies/task-a");
    std::fs::create_dir_all(&nested).unwrap();
    std::fs::write(nested.join(".git"), "gitdir: elsewhere\n").unwrap();
    let test = "cargo test -p a";
    // Each of these is one thing away from the record.
    ran(&store, &root, test, 1, 30, agent());
    ran(&store, &root, "cargo test -p ab", 0, 30, agent());
    ran(&store, &root, test, 0, 90, agent());
    ran(&store, &root, test, 0, 5, agent());
    ran(&store, &elsewhere, test, 0, 30, agent());
    ran(&store, &nested, test, 0, 30, agent());
    // A person can run a line in the agent's session, and some Blocks nobody is named for.
    ran(&store, &root, test, 0, 30, Some(Actor::Human));
    ran(&store, &root, test, 0, 30, None);
    ran(&store, &root, "cargo bench", 0, 30, agent());
    let session = open(read(&root, None, &store, &find));
    assert!(session.gates_seen.is_empty(), "{:?}", session.gates_seen);
    assert!(session.experiments_seen.is_empty());

    let gate = ran(&store, &root, test, 0, 30, agent());
    let experiment = ran(&store, &root, "cargo bench", 1, 30, agent());
    let session = open(read(&root, None, &store, &find));
    assert_eq!(session.gates_seen.get("unit"), Some(&gate));
    assert_eq!(session.experiments_seen.get("E1"), Some(&experiment));
}

#[test]
fn a_phase_is_what_the_file_holds_and_cb_is_started_only_when_it_moves() {
    let Some((_dir, root, cb)) = session() else {
        return;
    };
    let (_plain, plain) = repository();
    let threads = [
        ("t1".to_string(), root.clone()),
        ("t2".to_string(), plain.clone()),
    ];
    let looked = std::cell::Cell::new(0);
    let find = || {
        looked.set(looked.get() + 1);
        Breaker::at(&cb)
    };
    let first = phases(&threads, &find);
    assert_eq!(first.len(), 1, "no session, no clause: {first:?}");
    assert_eq!(first[0].thread_id, "t1");
    assert_eq!(first[0].state.as_deref(), Some("OBSERVE"));
    assert!(first[0].since.is_some());
    assert_eq!(phases(&threads, &find), first);
    assert_eq!(looked.get(), 1);

    assert_eq!(by_hand(&root, &cb, &["transition", "verify"]).0, 0);
    assert_eq!(phases(&threads, &find)[0].state.as_deref(), Some("VERIFY"));

    std::fs::write(root.join(".claude/circuit-breaker/state.json"), "{}").unwrap();
    let missing = || Err("`cb` is not installed".to_string());
    let unread = &phases(&threads, &missing)[0];
    assert_eq!(unread.state, None);
    assert_eq!(unread.problem.as_deref(), Some("`cb` is not installed"));
}

#[test]
fn a_press_on_end_runs_cb_end_in_the_checkout_and_leaves_one_row_that_is_the_persons() {
    let Some((_dir, root, cb)) = session() else {
        return;
    };
    let (_at, store) = store();
    let find = || Breaker::at(&cb);
    // A refusal of `cb`'s own is a run too, and says how it ended.
    let acknowledge = Verb::parse("acknowledge", Some("H1")).unwrap();
    let why = tell(&root, &acknowledge, &store, &find).unwrap_err();
    assert!(why.contains("no hypothesis H1"), "{why}");

    let end = Verb::parse("end", None).unwrap();
    let said = tell(&root, &end, &store, &find).unwrap();
    assert!(said.contains("session closed"), "{said}");
    assert!(!root.join(".claude/circuit-breaker/state.json").exists());

    let runs = store.recent_runs(10).unwrap();
    assert_eq!(runs.len(), 2);
    let ended = runs
        .iter()
        .map(|sealed| &sealed.run)
        .find(|run| run.outcome == Outcome::Ok)
        .unwrap();
    assert_eq!(ended.actor, Actor::Human);
    assert_eq!(ended.gate, Gate::Ungated);
    assert_eq!(ended.intent, format!("{} end", cb.display()));
    assert_eq!(ended.cwd, root.display().to_string());
    assert_eq!(ended.exit_code, Some(0));

    // Closed already: nothing starts and nothing is recorded.
    assert!(tell(&root, &end, &store, &never).is_err());
    assert_eq!(store.recent_runs(10).unwrap().len(), 2);
}

#[test]
fn settings_names_the_cb_that_would_be_asked_or_says_why_there_is_none() {
    let other = std::env::current_exe().unwrap();
    let none = found(&|| Breaker::at(&other));
    assert_eq!((none.path, none.version), (None, None));
    assert!(none.problem.unwrap().contains("is not circuit-breaker's"));

    let Some(cb) = cb() else {
        return;
    };
    let one = found(&|| Breaker::at(&cb));
    assert_eq!(one.path, Some(cb));
    assert_eq!(one.version.as_deref(), Some("0.2.0"));
    assert_eq!(one.problem, None);
}

#[test]
fn a_verb_outside_the_three_is_refused_before_anything_starts() {
    for (verb, hypothesis) in [
        ("init", None),
        ("transition", Some("H1")),
        ("confirm", Some("H1")),
        ("acknowledge", None),
        ("acknowledge", Some("--json")),
        ("acknowledge", Some("H1 end")),
        ("end", Some("H1")),
    ] {
        assert!(
            Verb::parse(verb, hypothesis).is_err(),
            "{verb} {hypothesis:?}"
        );
    }
}

/// `tervin ctl` and `tervin mcp` are how an agent reaches Tervin, so neither may name the verbs
/// `cb` refuses to an agent (FR-006).
#[test]
fn the_person_only_verbs_are_absent_from_ctl_and_the_mcp_server() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    for file in ["ctl.rs", "mcp_server.rs", "cli.rs", "peer.rs"] {
        let text = std::fs::read_to_string(src.join(file)).unwrap();
        assert!(!text.contains("circuit_breaker"), "{file}");
    }
}

/// Held by every test that has a session read, as the bound on readings is the whole process's.
fn alone() -> std::sync::MutexGuard<'static, ()> {
    static ALONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    ALONE.lock().unwrap_or_else(|e| e.into_inner())
}

/// A Block that started now in `root`.
fn command_in(root: &Path) -> Block {
    let mut block = Block::new(
        PaneId::new(),
        SessionId::new(),
        "npm test".to_string(),
        root.display().to_string(),
        "local".to_string(),
    );
    block.started_at = tervin_core::now();
    block
}

/// End `block` and record its Run as the pane's path does, with what was seen while it ran.
fn end_and_record(store: &Store, block: &mut Block) -> tervin_core::RunId {
    block.ended_at = Some(tervin_core::now());
    block.status = BlockStatus::Succeeded;
    let session = session_during(block);
    let run = tervin_app::ledger::record_claimed_block(store, None, block)
        .unwrap()
        .unwrap();
    keep_session(store, Some(run.clone()), session);
    run
}

#[test]
fn a_runs_session_log_is_drawn_only_while_the_session_seen_during_it_is_the_open_one() {
    // Spec 022 T025.
    let _alone = alone();
    let Some((_dir, root, cb)) = session() else {
        return;
    };
    let (_, said) = by_hand(&root, &cb, &["status", "--json"]);
    let status: serde_json::Value = serde_json::from_str(&said).unwrap();
    if status["id"].as_str().is_none() {
        eprintln!("this `cb` gives a session no id (circuit-breaker's 63), so this did not run");
        return;
    }
    let store = Store::open_in_memory().unwrap();
    let at = cb.clone();
    let find = move || Breaker::at(&at);
    let log = |run| run_log(&store, run, &find).unwrap();

    // Seen while the command ran.
    let mut seen = command_in(&root);
    let reading = command_started_with(&seen, find.clone()).unwrap();
    reading.join().unwrap();
    let seen = end_and_record(&store, &mut seen);
    assert_eq!(by_hand(&root, &cb, &["transition", "hypothesize"]).0, 0);
    let drawn = log(&seen).expect("the same session is open");
    assert!(
        drawn.iter().any(|entry| entry["event"] == "transition"),
        "{drawn:?}"
    );

    // Over before `cb` answered: the session read then may have opened since.
    let mut quick = command_in(&root);
    quick.ended_at = Some(tervin_core::now());
    let reading = command_started_with(&quick, find.clone()).unwrap();
    reading.join().unwrap();
    assert_eq!(session_during(&quick), None);

    // Nor where its end was told late, as when a child it left behind held its output.
    let mut held = command_in(&root);
    held.duration_ms = Some(0);
    let reading = command_started_with(&held, find.clone()).unwrap();
    reading.join().unwrap();
    held.ended_at = Some(tervin_core::now());
    assert_eq!(session_during(&held), None);

    // Never looked at.
    let unseen = end_and_record(&store, &mut command_in(&root));
    assert_eq!(log(&unseen), None);

    // Ended, and then another one opened in the same place.
    assert_eq!(by_hand(&root, &cb, &["end"]).0, 0);
    assert_eq!(log(&seen), None);
    assert_eq!(by_hand(&root, &cb, &["init"]).0, 0);
    assert_eq!(log(&seen), None, "another session's log is not this Run's");
}

/// A repository with a session file, and a program in it that passes for `cb` and does `body`.
fn stand_in(body: &str) -> (tempfile::TempDir, PathBuf, PathBuf) {
    use std::os::unix::fs::PermissionsExt as _;
    let dir = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(dir.path()).unwrap();
    std::fs::create_dir_all(root.join(".claude/circuit-breaker")).unwrap();
    std::fs::write(root.join(".claude/circuit-breaker/state.json"), "{}").unwrap();
    std::fs::create_dir_all(root.join("tool/bin")).unwrap();
    let name = r#"{"name":"circuit-breaker"}"#;
    std::fs::write(root.join("tool/package.json"), name).unwrap();
    let cb = root.join("tool/bin/cb");
    std::fs::write(&cb, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&cb, std::fs::Permissions::from_mode(0o755)).unwrap();
    (dir, root, cb)
}

#[test]
fn a_burst_of_commands_starts_four_readings_and_an_old_command_is_forgotten() {
    let _alone = alone();
    let (_dir, root, slow) = stand_in("sleep 1");
    let blocks: Vec<_> = (0..6).map(|_| command_in(&root)).collect();
    let started = |block| {
        let at = slow.clone();
        command_started_with(block, move || Breaker::at(&at))
    };
    let under_way: Vec<_> = blocks.iter().filter_map(started).collect();
    assert_eq!(under_way.len(), 4);
    for reading in under_way {
        reading.join().unwrap();
    }

    // Commands whose end never comes, as in a pane that was closed: 256 later ones are enough.
    let (_dir, root, cb) = stand_in(r#"echo '{ "id": "s-1", "state": "OBSERVE", "log": [] }'"#);
    for (later, kept) in [(255, true), (256, false)] {
        let mut first = command_in(&root);
        let at = cb.clone();
        let reading = command_started_with(&first, move || Breaker::at(&at)).unwrap();
        reading.join().unwrap();
        for _ in 0..later {
            let none = || Err("no cb".to_string());
            let reading = command_started_with(&command_in(&root), none).unwrap();
            reading.join().unwrap();
        }
        first.ended_at = Some(tervin_core::now());
        assert_eq!(session_during(&first).is_some(), kept, "{later} later");
    }
}

#[test]
fn a_log_that_cannot_be_read_is_an_error_and_never_an_empty_one() {
    for (log, read) in [
        (r#""log": []"#, true),
        (r#""log": [null]"#, false),
        (r#""log": "x""#, false),
        (r#""phase": "x""#, false),
    ] {
        let said = format!(r#"{{ "id": "s-1", "state": "OBSERVE", {log} }}"#);
        let (_dir, root, cb) = stand_in(&format!("echo '{said}'"));
        let store = Store::open_in_memory().unwrap();
        let run = end_and_record(&store, &mut command_in(&root));
        keep_session(&store, Some(run.clone()), Some("s-1".to_string()));
        let drawn = run_log(&store, &run, &move || Breaker::at(&cb));
        assert_eq!(drawn.is_ok(), read, "{said}: {drawn:?}");
    }
}

#[test]
fn a_session_with_no_id_is_claimed_for_no_run() {
    let _alone = alone();
    // What a `cb` from before the id prints, and what one prints of a session such a `cb` opened.
    // The last one has an id, so that what the others are missing is known to be the id.
    for (id, drawn) in [
        (r#""state": "OBSERVE""#, false),
        (r#""id": null, "state": "OBSERVE""#, false),
        (r#""id": "s-1", "state": "INACTIVE""#, false),
        (r#""id": "s-1", "state": "OBSERVE""#, true),
    ] {
        let said = format!(r#"{{ {id}, "log": [{{ "event": "x" }}] }}"#);
        let (_dir, root, cb) = stand_in(&format!("echo '{said}'"));
        let find = move || Breaker::at(&cb);
        let store = Store::open_in_memory().unwrap();

        let mut block = command_in(&root);
        let reading = command_started_with(&block, find.clone()).unwrap();
        reading.join().unwrap();
        let run = end_and_record(&store, &mut block);
        let log = run_log(&store, &run, &find).unwrap();
        assert_eq!(log.is_some(), drawn, "{said}");
        if drawn {
            continue;
        }
        // Nor where an id was kept and the one printed now is missing.
        keep_session(&store, Some(run.clone()), Some("a-session".to_string()));
        assert_eq!(run_log(&store, &run, &find).unwrap(), None, "{said}");
    }
}
