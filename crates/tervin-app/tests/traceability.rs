//! Spec 023: a Spec's requirements, the criteria that name them, the Tasks that prove those,
//! and a Run's trace copied as an unsigned in-toto statement.
//!
//! A real temporary project holding `.tervin/specs/t.md`, a real board file, and a real
//! ledger store, driven through `work.rs`'s extracted bodies for the reason
//! `spec_files_and_review_state.rs` gives.

use std::path::{Path, PathBuf};

use block_engine::run::{Actor, Gate, Outcome, Run, SealedRun};
use tervin_app::work::{self, CriterionDraft, SpecDetail};
use tervin_core::{RunId, TaskId};
use tervin_work::{Criterion, SpecId, Store as Board, Task};

const KEY: &str = "ui/src/x.test.ts::name";

const SPEC: &str = "---\n\
    title: Traceability fixture\n\
    repos:\n  - tervin\n\
    ---\n\
    \n\
    ## Requirements\n\
    \n\
    - R1: A requirement names its proof.\n\
    - R2: A requirement nothing names.\n\
    \n\
    ## Acceptance criteria\n\
    \n\
    - [ ] C1: The row is drawn (for: R1) (test: ui/src/x.test.ts::name)\n";

/// A project named `tervin`, so its Task keys are `TERV-<n>`, with the board beside it.
struct Fixture {
    _dir: tempfile::TempDir,
    root: PathBuf,
    board: Board,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        let root = dir.path().join("tervin");
        std::fs::create_dir_all(root.join(".tervin/specs")).expect("the specs directory");
        let board = Board::open(&dir.path().join("board.sqlite3")).expect("a board");
        Self {
            _dir: dir,
            root,
            board,
        }
    }

    fn key(&self) -> String {
        std::fs::canonicalize(&self.root)
            .expect("the project")
            .display()
            .to_string()
    }

    fn write(&self, body: &str) {
        std::fs::write(self.root.join(".tervin/specs/t.md"), body).expect("the spec file");
    }

    /// The fixture Spec, listed so it has a row.
    fn spec(&self, body: &str) -> SpecId {
        self.write(body);
        work::list_specs(&self.board, &self.root).expect("a listing")[0]
            .id
            .clone()
    }

    fn read(&self, id: &SpecId) -> SpecDetail {
        work::read_spec(&self.board, &self.root, id).expect("the detail")
    }

    /// A Task under `spec`, or under none.
    fn task(&self, spec: Option<&SpecId>) -> Task {
        let draft = work::TaskDraft {
            spec_id: spec.map(|id| id.as_str().to_string()),
            title: "Draw the row".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        };
        work::create_task(&self.board, &self.key(), &draft)
            .expect("a card")
            .task
    }

    /// The fixture's one Task criterion, linked to C1 on the board directly.
    fn link(&self, task: &Task, spec_criterion: &str, met: bool) {
        self.board
            .set_criteria(
                &task.id,
                &[Criterion {
                    id: "crit_fixture".into(),
                    task_id: task.id.clone(),
                    text: "The row names the Task".into(),
                    test_name: Some(KEY.into()),
                    met_at: met.then(tervin_core::now),
                    spec_criterion: Some(spec_criterion.into()),
                }],
            )
            .expect("criteria");
    }

    fn set(
        &self,
        task: &Task,
        spec_criterion: &str,
    ) -> Result<work::TaskCard, tervin_app::commands::CommandError> {
        work::set_task_criteria(
            &self.board,
            &self.key(),
            &task.id,
            &[draft(spec_criterion, false)],
        )
    }
}

fn draft(spec_criterion: &str, met: bool) -> CriterionDraft {
    CriterionDraft {
        id: None,
        text: "The row names the Task".into(),
        test_name: Some(KEY.into()),
        met,
        spec_criterion: Some(spec_criterion.into()),
    }
}

fn traceability(detail: &SpecDetail) -> Vec<String> {
    detail
        .findings
        .iter()
        .filter(|f| f.kind == "traceability")
        .map(|f| f.message.clone())
        .collect()
}

// ------------------------------------------------------------------ US2: findings

#[test]
fn an_orphan_requirement_is_one_traceability_finding_and_approval_is_not_refused() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let detail = f.read(&id);
    assert_eq!(traceability(&detail), ["R2 has no criterion naming it"]);
    assert!(detail
        .findings
        .iter()
        .filter(|f| f.kind == "traceability")
        .all(|f| !f.blocks_approval));
    let hash = detail.summary.hash.clone().expect("a digest");
    let approved = work::approve_spec(&f.board, &f.root, &id, hash).expect("an answer");
    assert!(
        approved.approved,
        "a traceability finding refused approval: {:?}",
        approved.refused_because
    );
}

#[test]
fn a_criterion_naming_an_unwritten_requirement_is_a_finding_naming_it() {
    let f = Fixture::new();
    let id = f.spec(&SPEC.replace("(for: R1)", "(for: R1, R9)"));
    assert!(
        traceability(&f.read(&id)).contains(&"C1 names R9, which this file does not write".into())
    );
}

#[test]
fn a_criterion_without_an_id_is_a_finding_saying_no_task_can_name_it() {
    let f = Fixture::new();
    let id = f.spec(&format!("{SPEC}- [ ] Nothing names this one\n"));
    assert!(traceability(&f.read(&id))
        .contains(&"“Nothing names this one” has no id, so no Task can name it".into()));
}

#[test]
fn two_criteria_with_one_id_are_a_finding_and_the_second_is_ignored() {
    let f = Fixture::new();
    let id = f.spec(&format!("{SPEC}- [ ] C1: A second C1 (for: R2)\n"));
    let detail = f.read(&id);
    assert!(
        traceability(&detail).contains(&"Two criteria are both C1; the second is ignored".into())
    );
    // The second C1's `(for: R2)` is ignored with it, so R2 still has no criterion.
    let r2 = detail
        .trace
        .iter()
        .find(|row| row.requirement_id == "R2")
        .expect("R2's row");
    assert!(r2.criterion_ids.is_empty());
}

#[test]
fn a_file_with_no_r_line_raises_no_traceability_finding() {
    let f = Fixture::new();
    let id = f.spec(
        "## Requirements\n\nProse only.\n\n## Acceptance criteria\n\n- [ ] Unmarked\n- [ ] C1: Marked (for: R1)\n",
    );
    let detail = f.read(&id);
    assert!(
        traceability(&detail).is_empty(),
        "{:?}",
        traceability(&detail)
    );
    assert!(detail.trace.is_empty());
}

#[test]
fn the_fixture_round_trips_through_spec_save_unchanged() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let saved = work::save_spec_text(&f.board, &f.root, &id, SPEC).expect("saved");
    assert_eq!(saved.text, SPEC);
    assert_eq!(
        std::fs::read_to_string(f.root.join(".tervin/specs/t.md")).expect("the file"),
        SPEC
    );
    assert_eq!(saved.requirement_rows.len(), 2);
    assert_eq!(saved.criteria[0].id.as_deref(), Some("C1"));
}

// ------------------------------------------------------------------ US1: the rows

#[test]
fn the_fixture_reads_two_rows_r1_open_with_the_no_store_sub_and_r2_with_every_position_empty() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let task = f.task(Some(&id));
    f.link(&task, "C1", false);
    let trace = f.read(&id).trace;
    assert_eq!(trace.len(), 2);
    assert_eq!(trace[0].requirement_id, "R1");
    assert_eq!(trace[0].criterion_ids, ["C1"]);
    assert_eq!(trace[0].task_keys, ["TERV-1"]);
    assert_eq!(trace[0].test_keys, [KEY]);
    assert_eq!(trace[0].tag, "Open");
    assert_eq!(
        trace[0].sub,
        "no Warden store; `node scripts/warden.mjs` builds one"
    );
    assert_eq!(trace[1].requirement_id, "R2");
    assert!(trace[1].criterion_ids.is_empty());
    assert!(trace[1].task_keys.is_empty());
    assert!(trace[1].test_keys.is_empty());
    assert_eq!(trace[1].tag, "Open");
}

#[test]
fn setting_met_at_through_task_criteria_set_turns_row_one_met() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let task = f.task(Some(&id));
    work::set_task_criteria(&f.board, &f.key(), &task.id, &[draft("C1", true)]).expect("criteria");
    let row = &f.read(&id).trace[0];
    assert_eq!(row.tag, "Met");
    assert!(
        row.sub.ends_with("recorded through `task_criteria_set`"),
        "{}",
        row.sub
    );
}

#[test]
fn a_test_completed_event_never_sets_a_tag() {
    // `test.completed` carries a suite and counts and no test name, so nothing it says can
    // be joined to a key. The rows are built from the board and the file alone: the inputs
    // `read_spec` hands `traceability::rows` hold no event, which this asserts by the
    // module's own source.
    let source = include_str!("../src/work.rs");
    let start = source
        .find("fn trace_rows(")
        .expect("work.rs builds the rows in `trace_rows`");
    let body = &source[start..start + source[start..].find("\n}\n").expect("its end")];
    for word in ["TestCompleted", "test.completed", "thread_events", "events"] {
        assert!(!body.contains(word), "the rows read {word}");
    }
}

// ------------------------------------------------------------------ US3: the link

#[test]
fn naming_c1_on_a_task_under_a_spec_writing_c1_links_and_the_row_names_the_task() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let task = f.task(Some(&id));
    let card = f.set(&task, "C1").expect("linked");
    assert_eq!(card.criteria[0].spec_criterion.as_deref(), Some("C1"));
    assert_eq!(f.read(&id).trace[0].task_keys, [task.key]);
}

#[test]
fn naming_c9_is_refused_with_this_spec_writes_no_c9_and_writes_nothing() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let task = f.task(Some(&id));
    f.link(&task, "C1", false);
    let refused = f.set(&task, "C9").expect_err("refused");
    assert_eq!(refused.message, "This Spec writes no C9");
    let kept = f.board.criteria(&task.id).expect("a read");
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].spec_criterion.as_deref(), Some("C1"));
}

#[test]
fn a_spec_criterion_on_a_task_with_no_spec_is_refused() {
    let f = Fixture::new();
    f.spec(SPEC);
    let task = f.task(None);
    let refused = f.set(&task, "C1").expect_err("refused");
    assert!(refused.message.contains("no Spec"), "{}", refused.message);
    assert!(f.board.criteria(&task.id).expect("a read").is_empty());
}

#[test]
fn a_task_naming_a_removed_c2_is_on_no_row_and_validation_names_the_task_key() {
    let f = Fixture::new();
    let id = f.spec(&format!("{SPEC}- [ ] C2: Removed later (for: R2)\n"));
    let task = f.task(Some(&id));
    f.set(&task, "C2").expect("linked while the file writes C2");
    f.write(SPEC);
    let detail = f.read(&id);
    assert!(detail.trace.iter().all(|row| row.task_keys.is_empty()));
    assert!(traceability(&detail)
        .contains(&"Task TERV-1 names C2, which this file no longer writes".into()));
}

// ------------------------------------------------------------------ US4: the statement

/// One sealed Run in a real ledger store, with or without a Spec hash.
fn sealed(spec_hash: Option<&str>) -> (block_engine::Store, SealedRun) {
    let store = block_engine::Store::open_in_memory().expect("a ledger");
    let run = Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: "cargo test".into(),
        cwd: "/fixture".into(),
        repo_root: Some("/fixture".into()),
        worktree: None,
        branch: None,
        started_at: tervin_core::now(),
        ended_at: tervin_core::now(),
        exit_code: Some(0),
        outcome: Outcome::Ok,
        gate: Gate::EnforcedAllow,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: Some(TaskId::from_external("task_fixture")),
        spec_hash: spec_hash.map(str::to_string),
        role_id: None,
        role_name: None,
    };
    let sealed = store.append_run(&run).expect("a sealed row");
    (store, sealed)
}

fn statement(store: &block_engine::Store, run: &SealedRun) -> serde_json::Value {
    let trace = work::read_run_trace(store, &run.run.id).expect("a trace");
    let text = work::render_run_trace_statement(&trace).expect("a statement");
    serde_json::from_str(&text).expect("the statement parses")
}

#[test]
fn the_statement_parses_and_its_first_subject_digest_is_the_rows_hash() {
    let (store, run) = sealed(Some("abc123"));
    let json = statement(&store, &run);
    assert_eq!(json["_type"], "https://in-toto.io/Statement/v1");
    assert_eq!(
        json["subject"][0]["name"],
        format!("tervin:run:{}", run.run.id)
    );
    assert_eq!(json["subject"][0]["digest"]["sha256"], run.hash);
}

#[test]
fn a_row_with_a_spec_hash_has_a_second_subject() {
    let (store, run) = sealed(Some("abc123"));
    let json = statement(&store, &run);
    assert_eq!(json["subject"].as_array().map(Vec::len), Some(2));
    assert_eq!(json["subject"][1]["name"], "tervin:spec");
    assert_eq!(json["subject"][1]["digest"]["sha256"], "abc123");
}

#[test]
fn a_row_without_one_has_one_subject_and_a_null_spec_hash() {
    let (store, run) = sealed(None);
    let json = statement(&store, &run);
    assert_eq!(json["subject"].as_array().map(Vec::len), Some(1));
    assert_eq!(
        json["predicate"]["run"].get("spec_hash"),
        Some(&serde_json::Value::Null)
    );
}

#[test]
fn the_statement_has_no_signatures_key_and_no_word_signed() {
    let (store, run) = sealed(Some("abc123"));
    let trace = work::read_run_trace(&store, &run.run.id).expect("a trace");
    let text = work::render_run_trace_statement(&trace).expect("a statement");
    assert!(!text.contains("signatures"), "{text}");
    assert!(!text.to_lowercase().contains("signed"), "{text}");
}

#[test]
fn the_predicate_type_is_urn_tervin_run_trace_1() {
    let (store, run) = sealed(None);
    assert_eq!(
        statement(&store, &run)["predicateType"],
        "urn:tervin:run-trace:1"
    );
}

#[test]
fn a_markdown_copy_and_a_statement_copy_of_one_run_name_the_same_gate_outcome_and_event_count() {
    let (store, run) = sealed(None);
    let trace = work::read_run_trace(&store, &run.run.id).expect("a trace");
    let markdown = work::render_run_trace_markdown(&trace).expect("markdown");
    let json = statement(&store, &run);
    let gate = json["predicate"]["run"]["gate"].as_str().expect("a gate");
    let outcome = json["predicate"]["run"]["outcome"]
        .as_str()
        .expect("an outcome");
    let events = json["predicate"]["events"]
        .as_array()
        .expect("events")
        .len();
    assert!(markdown.contains(&format!("Gate: {gate}.")), "{markdown}");
    assert!(
        markdown.contains(&format!("Outcome: {outcome}.")),
        "{markdown}"
    );
    assert!(
        markdown.contains(&format!("{events} events decoded")),
        "{markdown}"
    );
}

// ------------------------------------------------------------------ cross-cutting scans

fn repo(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(path)
}

fn sources_under(dir: &Path, out: &mut Vec<(PathBuf, String)>) {
    for entry in std::fs::read_dir(dir).expect("a directory").flatten() {
        let path = entry.path();
        if path.is_dir() {
            sources_under(&path, out);
        } else if path
            .extension()
            .is_some_and(|e| e == "rs" || e == "ts" || e == "tsx")
        {
            out.push((
                path.clone(),
                std::fs::read_to_string(&path).expect("a file"),
            ));
        }
    }
}

#[test]
fn no_string_satisfied_exists_in_tervin_work_or_the_specs_view() {
    let mut files = Vec::new();
    sources_under(&repo("crates/tervin-work/src"), &mut files);
    sources_under(&repo("ui/src/surfaces/specs"), &mut files);
    for (path, text) in files {
        for line in text.lines() {
            // SCF's word is named where the module says it is not ported, in a comment.
            let code = line.split("//").next().unwrap_or("");
            assert!(
                !code.contains("\"Satisfied\"") && !code.contains("'Satisfied'"),
                "{}: {line}",
                path.display()
            );
        }
    }
}

#[test]
fn no_text_this_spec_writes_beside_the_statement_says_signed() {
    let source = std::fs::read_to_string(repo("crates/tervin-app/src/work.rs")).expect("work.rs");
    let start = source
        .find("pub fn render_run_trace_statement")
        .expect("the renderer");
    let body = &source[start..start + source[start..].find("\n}\n").expect("its end")];
    assert!(!body.contains("signed"), "{body}");
    let mut files = Vec::new();
    sources_under(&repo("ui/src/surfaces/runs"), &mut files);
    let strings = std::fs::read_to_string(repo("ui/src/lib/strings.ts")).expect("strings.ts");
    files.push((repo("ui/src/lib/strings.ts"), strings));
    for (path, text) in files {
        for line in text.lines().filter(|l| l.contains("statement")) {
            assert!(
                !line.contains(" signed") || line.contains("unsigned"),
                "{}: {line}",
                path.display()
            );
        }
    }
}

#[test]
fn nothing_this_spec_adds_names_forge_cli_scf_cli_or_a_token_variable() {
    let mut texts = vec![
        std::fs::read_to_string(repo("crates/block-engine/src/spec_file.rs")).expect("spec_file"),
        std::fs::read_to_string(repo("crates/tervin-work/src/traceability.rs"))
            .expect("traceability"),
    ];
    let work = std::fs::read_to_string(repo("crates/tervin-app/src/work.rs")).expect("work.rs");
    for name in [
        "pub fn render_run_trace_statement",
        "pub async fn run_trace_statement",
    ] {
        let start = work.find(name).expect("the statement functions");
        texts.push(work[start..start + work[start..].find("\n}\n").expect("its end")].to_string());
    }
    for text in texts {
        for word in ["forge-cli", "scf-cli", "FORGE_", "SCF_", "Command::new"] {
            assert!(!text.contains(word), "names {word}");
        }
    }
}

#[test]
fn an_unreadable_file_claims_no_link_was_removed() {
    use std::os::unix::fs::PermissionsExt;
    let f = Fixture::new();
    let id = f.spec(SPEC);
    let task = f.task(Some(&id));
    f.link(&task, "C1", false);
    let path = f.root.join(".tervin/specs/t.md");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o000)).expect("chmod");
    if std::fs::read(&path).is_ok() {
        // Running as a user who reads past the mode, which this claim cannot be tested as.
        return;
    }
    let detail = f.read(&id);
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).expect("chmod");
    assert!(detail.read_problem.is_some());
    assert!(
        traceability(&detail).is_empty(),
        "{:?}",
        traceability(&detail)
    );
}

// ------------------------------------------------------- Warden's answers (spec 019, T013)

/// The project's store, written by the real CLI from `fixtures/warden/`, and the rows of a Spec
/// whose one criterion names `key`. `None` after naming the path looked at, where there is no CLI.
fn asked(key: &str, met: bool) -> Option<work::WardenTrace> {
    use tervin_app::warden::{node, resolve_cli, store_path, Cli, Warden};
    let here = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let cli = match resolve_cli(std::env::var_os("WARDEN_CLI").as_deref(), &here) {
        Cli::Found(cli) => cli,
        Cli::Absent(path) => {
            eprintln!("skipped: no Warden CLI at {}", path.display());
            return None;
        }
    };
    let f = Fixture::new();
    let fixtures = here.join("crates/tervin-app/tests/fixtures/warden");
    std::fs::create_dir_all(store_path(&f.root).parent().unwrap()).unwrap();
    let ran = std::process::Command::new(node().expect("node"))
        .arg(&cli)
        .args(["ingest", "--db"])
        .arg(store_path(&f.root))
        .arg("--reports")
        .arg(fixtures.join("ctrf"))
        .arg("--requirements")
        .arg(fixtures.join("requirements.yaml"))
        .output()
        .unwrap();
    assert!(
        ran.status.success(),
        "{}",
        String::from_utf8_lossy(&ran.stderr)
    );
    let id = f.spec(&SPEC.replace(KEY, key));
    let task = f.task(Some(&id));
    f.link(&task, "C1", met);
    let store = block_engine::Store::open_in_memory().unwrap();
    let trace = work::read_warden_trace(&f.board, &store, &f.root, &id, |keys| {
        assert_eq!(keys, [key], "one key, and only what the file names");
        Warden::found(Some(cli.as_os_str()), &f.root, None, node)?.answers(keys)
    });
    Some(trace.expect("the rows"))
}

#[test]
fn a_store_whose_latest_execution_passed_turns_the_row_observed_passing_with_its_exec_id() {
    let Some(trace) = asked("ui/src/fixture.test.ts::a fixture that passes", true) else {
        return;
    };
    let row = &trace.rows[0];
    assert_eq!(row.tag, "Observed passing");
    let execution = row.execution_id.as_deref().expect("an execution");
    assert!(
        row.sub
            .starts_with(&format!("per warden ingest {execution} on ")),
        "{}",
        row.sub
    );
    assert!(row.sub.contains("; recorded met "), "{}", row.sub);
    // No Run here made it, so the row offers none.
    assert!(trace.runs.is_empty());
    assert_eq!(trace.rows[1].tag, "Open");
}

#[test]
fn a_failed_execution_turns_the_row_failed_naming_the_test() {
    let key = "ui/src/fixture.test.ts::a fixture that fails";
    let Some(trace) = asked(key, true) else {
        return;
    };
    let row = &trace.rows[0];
    assert_eq!(row.tag, "Failed", "a person's tick does not soften it");
    assert!(
        row.sub.contains(&format!("{key}: expected 2 to be 3")),
        "{}",
        row.sub
    );
}

#[test]
fn with_no_cli_every_row_reads_warden_not_found_with_the_path() {
    let f = Fixture::new();
    let id = f.spec(SPEC);
    f.link(&f.task(Some(&id)), "C1", false);
    let store = tervin_app::warden::store_path(&f.root);
    std::fs::create_dir_all(store.parent().unwrap()).unwrap();
    std::fs::write(&store, "").unwrap();
    let absent = f.root.join("no/warden.js");
    let why = tervin_app::warden::unasked(Some(absent.as_os_str()), &f.root);
    assert!(why.contains(&absent.display().to_string()), "{why}");
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let refused = work::read_warden_trace(&f.board, &ledger, &f.root, &id, |_| Err(why.clone()));
    assert_eq!(refused.unwrap_err().message, why);
    // And nothing Warden did not say is on a row.
    assert!(f.read(&id).trace.iter().all(|row| row.tag == "Open"));
}

#[test]
fn a_criterion_with_no_test_name_is_never_sent_to_warden() {
    let f = Fixture::new();
    let id = f.spec(&format!("{SPEC}- [ ] C2: Nothing tests this (for: R2)\n"));
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let mut sent = Vec::new();
    let trace = work::read_warden_trace(&f.board, &ledger, &f.root, &id, |keys| {
        sent = keys.to_vec();
        Ok(Vec::new())
    })
    .unwrap();
    assert_eq!(sent, [KEY]);
    assert!(trace.rows[1].test_keys.is_empty());
    assert_eq!(trace.rows[1].tag, "Open");
}
