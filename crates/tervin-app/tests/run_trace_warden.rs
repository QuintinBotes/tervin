//! A pipeline Run's trace draws the steps `scripts/warden.mjs` wrote into `run.json` (spec 019
//! US3), read from a real file beside a real block store, and from nowhere else.
use std::path::{Path, PathBuf};

use block_engine::{
    model::Block,
    run::{Actor, Gate, Outcome, Run},
    Store,
};
use jiff::SignedDuration;
use tervin_app::work::read_run_trace;
use tervin_core::{PaneId, RunId, SessionId, Timestamp};

const PIPELINE: &str = "node scripts/warden.mjs --suite convert,agent";

struct Project {
    _dir: tempfile::TempDir,
    root: PathBuf,
}

fn project() -> Project {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap().join("tervin");
    std::fs::create_dir_all(root.join("artifacts/warden")).unwrap();
    Project { _dir: dir, root }
}

fn summary(started: Timestamp) -> String {
    let at = |s: i64| (started + SignedDuration::from_secs(s)).to_rfc3339();
    serde_json::json!({
        "schema": "tervin.warden-run/1",
        "started": at(0),
        "ended": at(9),
        "exit": 1,
        "endpoint_sentence": "The agent's model: OPENAI_API_KEY is set with OPENAI_BASE_URL, so an openai run calls http://127.0.0.1:1234/v1.",
        "store": "/p/artifacts/warden/warden.sqlite",
        "execution_id": null,
        "steps": [
            { "name": "convert", "argv": null, "exit": null, "last_line": "",
              "started": at(1), "ended": at(1),
              "refused_because": "nothing to convert: none of vitest.json is there." },
            { "name": "build the window", "argv": ["pnpm", "e2e:build"], "exit": 1,
              "last_line": "fake pnpm e2e:build", "started": at(2), "ended": at(4),
              "refused_because": null }
        ]
    })
    .to_string()
}

/// A finished Block of `command` in `root`, a minute long and ended now, and its Run.
fn traced(root: &Path, command: &str) -> (Store, RunId, Block) {
    let store = Store::open_in_memory().unwrap();
    let mut block = Block::new(
        PaneId::new(),
        SessionId::new(),
        command,
        root.to_string_lossy(),
        "local",
    );
    // As a pane records it: the folder's name, not its path (review finding 1).
    block.project = root
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());
    let now = tervin_core::now();
    block.started_at = now - SignedDuration::from_secs(60);
    block.ended_at = Some(now);
    block.exit_code = Some(1);
    store.upsert_block(&block).unwrap();
    let run = Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: command.into(),
        cwd: root.to_string_lossy().into_owned(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: block.started_at,
        ended_at: now,
        exit_code: Some(1),
        outcome: Outcome::Failed,
        gate: Gate::Observed,
        thread_id: None,
        block_id: Some(block.id.clone()),
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    let sealed = store.append_run(&run).unwrap();
    (store, sealed.run.id, block)
}

fn default_file(root: &Path) -> PathBuf {
    root.join("artifacts/warden/run.json")
}

#[test]
fn a_pipeline_blocks_trace_carries_the_steps_its_run_json_wrote() {
    let p = project();
    let (store, run, block) = traced(&p.root, PIPELINE);
    let started = block.started_at + SignedDuration::from_secs(5);
    std::fs::write(default_file(&p.root), summary(started)).unwrap();

    let trace = read_run_trace(&store, &run).unwrap();
    let warden = trace
        .warden
        .expect("a pipeline Block's trace says where it looked");
    assert_eq!(
        warden.looked_at,
        default_file(&p.root).display().to_string()
    );
    let read = warden
        .run
        .expect("the summary inside the Block's span is joined");
    assert!(read
        .endpoint_sentence
        .as_deref()
        .unwrap()
        .contains("http://127.0.0.1:1234/v1"));
    assert_eq!(read.steps.len(), 2);
    let refused = &read.steps[0];
    assert_eq!(refused.name, "convert");
    assert_eq!(refused.argv, None);
    assert_eq!(refused.exit, None);
    assert!(refused
        .refused_because
        .as_deref()
        .unwrap()
        .starts_with("nothing to convert"));
    let ran = &read.steps[1];
    assert_eq!(
        ran.argv.as_deref(),
        Some(&["pnpm".to_string(), "e2e:build".to_string()][..])
    );
    assert_eq!(ran.exit, Some(1));
    assert_eq!(ran.duration_ms, Some(2000));
    assert_eq!(ran.refused_because, None);
    // The Block's exit stays the Run's: the rows are what the script wrote.
    assert_eq!(trace.block.unwrap().exit_code, Some(1));
}

#[test]
fn a_run_json_started_outside_the_blocks_span_is_not_joined() {
    let p = project();
    let (store, run, block) = traced(&p.root, PIPELINE);
    for started in [
        block.started_at - SignedDuration::from_secs(1),
        block.ended_at.unwrap() + SignedDuration::from_secs(1),
    ] {
        std::fs::write(default_file(&p.root), summary(started)).unwrap();
        let warden = read_run_trace(&store, &run).unwrap().warden.unwrap();
        assert!(
            warden.run.is_none(),
            "joined a summary started at {started:?}"
        );
    }
    // Started inside the span and still running after this Block ended: another Block's run
    // that overwrote this one's file (review finding 3).
    let mut overlapping: serde_json::Value =
        serde_json::from_str(&summary(block.started_at + SignedDuration::from_secs(5))).unwrap();
    overlapping["ended"] = (block.ended_at.unwrap() + SignedDuration::from_secs(1))
        .to_rfc3339()
        .into();
    std::fs::write(default_file(&p.root), overlapping.to_string()).unwrap();
    assert!(read_run_trace(&store, &run)
        .unwrap()
        .warden
        .unwrap()
        .run
        .is_none());
}

#[test]
fn a_block_whose_command_is_not_the_pipeline_reads_no_file() {
    let p = project();
    // Naming the script is not running it (review finding 11).
    for command in [
        "pnpm exec vitest run",
        "cat scripts/warden.mjs",
        "echo node scripts/warden.mjs",
    ] {
        let (store, run, block) = traced(&p.root, command);
        std::fs::write(
            default_file(&p.root),
            summary(block.started_at + SignedDuration::from_secs(5)),
        )
        .unwrap();
        assert!(
            read_run_trace(&store, &run).unwrap().warden.is_none(),
            "{command}"
        );
    }
}

#[test]
fn a_run_json_that_is_a_link_or_over_the_bound_is_not_read() {
    let p = project();
    let (store, run, block) = traced(&p.root, PIPELINE);
    let good = summary(block.started_at + SignedDuration::from_secs(5));
    let elsewhere = p.root.parent().unwrap().join("elsewhere.json");
    std::fs::write(&elsewhere, &good).unwrap();

    std::os::unix::fs::symlink(&elsewhere, default_file(&p.root)).unwrap();
    let linked = read_run_trace(&store, &run).unwrap().warden.unwrap();
    assert!(linked.run.is_none(), "followed a linked run.json");
    std::fs::remove_file(default_file(&p.root)).unwrap();

    // A linked directory on the way is the same escape one level up.
    let outside = p.root.parent().unwrap().join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("run.json"), &good).unwrap();
    std::fs::remove_dir(p.root.join("artifacts/warden")).unwrap();
    std::os::unix::fs::symlink(&outside, p.root.join("artifacts/warden")).unwrap();
    let through = read_run_trace(&store, &run).unwrap().warden.unwrap();
    assert!(through.run.is_none(), "followed a linked directory");
    std::fs::remove_file(p.root.join("artifacts/warden")).unwrap();
    std::fs::create_dir_all(p.root.join("artifacts/warden")).unwrap();

    // Valid JSON, padded past the bound.
    let big = format!("{good}{}", " ".repeat(1 << 20));
    std::fs::write(default_file(&p.root), big).unwrap();
    let over = read_run_trace(&store, &run).unwrap().warden.unwrap();
    assert!(over.run.is_none(), "read a summary over the bound");

    std::fs::write(default_file(&p.root), &good).unwrap();
    let fine = read_run_trace(&store, &run).unwrap().warden.unwrap();
    assert!(
        fine.run.is_some(),
        "the same summary, as a plain file, is read"
    );
}

#[test]
fn a_run_json_under_another_artifacts_dir_is_not_found_and_the_trace_says_so() {
    let p = project();
    let other = p.root.join("elsewhere");
    std::fs::create_dir_all(&other).unwrap();
    let command = format!("{PIPELINE} --artifacts-dir {}", other.display());
    let (store, run, block) = traced(&p.root, &command);
    let good = summary(block.started_at + SignedDuration::from_secs(5));
    std::fs::write(other.join("run.json"), &good).unwrap();
    // A summary at the default path inside the span is still another run's.
    std::fs::write(default_file(&p.root), &good).unwrap();

    let warden = read_run_trace(&store, &run).unwrap().warden.unwrap();
    assert!(warden.run.is_none());
    assert_eq!(
        warden.looked_at,
        default_file(&p.root).display().to_string()
    );
}

#[test]
fn an_execution_is_named_with_the_run_that_ingested_it_and_with_no_other() {
    let p = project();
    let (store, run, block) = traced(&p.root, PIPELINE);
    let started = block.started_at + SignedDuration::from_secs(5);
    let text = summary(started).replace("\"execution_id\":null", "\"execution_id\":\"EXEC-7\"");
    std::fs::write(default_file(&p.root), text).unwrap();
    assert_eq!(
        tervin_app::warden::pipeline_run(&store, &p.root, "EXEC-7"),
        Some(run)
    );
    let none = |root: &Path, id| tervin_app::warden::pipeline_run(&store, root, id).is_none();
    assert!(none(&p.root, "EXEC-8"));
    // Another checkout of the commit can hold an execution of the same name.
    assert!(none(p.root.parent().unwrap(), "EXEC-7"));
}
