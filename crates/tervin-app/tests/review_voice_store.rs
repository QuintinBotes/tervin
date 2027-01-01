//! The voice's policies, run on the real review-voice bundle against a temporary store
//! (spec 020, US6, T023).
//!
//! Everything review-voice prints here is its own: the store is made by its own `review --base`
//! in a temporary git repository, the feedback by its own `feedback`, and Tervin's
//! `review_voice::status_with` and `review_voice::policy_with` are then run against it. The one thing
//! that is not real is what review-voice's agents answer: `REVIEW_VOICE_FAKE_AGENTS` is
//! review-voice's own seam for serving each agent's answer from a file instead of calling
//! `claude` (`src/agents/runner.ts:61-63`), and the answers below are **hand-written to
//! review-voice 1.30.0's schemas** (`candidate`, `verification`, `challenge`, the editor's
//! `{text}`), not captured from a model. A branch review reads nothing from GitHub, so nothing
//! here reaches the network or spends anyone's quota.
//!
//! The bundle is `TERVIN_REVIEW_VOICE_BUNDLE`, else the newest `review-voice.mjs` of 1.30.0 or
//! later under `~/.claude*/plugins/cache/review-voice/review-voice/`. With none, or with no
//! `node` or `git`, each test returns early and prints the places it looked.

use std::path::{Path, PathBuf};
use std::process::Command;

use block_engine::run::{Actor, Gate, Outcome};
use tervin_app::review_voice::{self, Bundle, Feedback, FeedbackAction, PolicyRequest};
use tervin_app::review_voice_run::{self, Prepared, Programs, Reviewed, REVIEW_BOUND};

const DIFF_ANALYST: &str = r#"{"output":{"candidates":[{"candidate_id":"cand_001","path":"math.js","line":2,"category":"correctness","severity":"blocking","claim":"add subtracts its second argument instead of adding it.","failure_mode":"Every caller of add(a, b) gets a - b, so add(2, 3) returns -1.","evidence":["math.js:2 returns a - b where the base returned a + b."],"technical_confidence":0.95}]}}"#;
const EVIDENCE_VERIFIER: &str = r#"{"output":{"verifications":[{"candidate_id":"cand_001","verified":true,"evidence_quality":"high","technical_confidence":0.95,"impact_traced":true}],"toolCalls":1,"filesRead":["math.js"]}}"#;
const CHALLENGER: &str = r#"{"output":{"verdicts":[{"candidate_id":"cand_001","verdict":"confirmed","line_ok":true,"decisive_evidence":["math.js:2"],"decisive_quotes":["  return a - b;"],"reason":"The head returns a - b."}]}}"#;
const CONCISE_EDITOR: &str = r#"{"output":{"text":"[minor] `math.js:2` - add returns a - b, so add(2, 3) gives -1 to every caller. Restore a + b."}}"#;

/// A temporary repository, store and agent directory, and the bundle to run.
struct Voice {
    _tmp: tempfile::TempDir,
    repo: PathBuf,
    data: PathBuf,
    agents: PathBuf,
    bundle: Bundle,
    touches: u32,
}

/// The newest bundle of 1.30.0 or later, or the places looked.
fn find_bundle() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("TERVIN_REVIEW_VOICE_BUNDLE") {
        return Ok(PathBuf::from(path));
    }
    let home = dirs::home_dir().ok_or("no home directory")?;
    let mut looked = Vec::new();
    let mut found: Vec<((u32, u32, u32), PathBuf)> = Vec::new();
    for entry in std::fs::read_dir(&home)
        .map_err(|e| e.to_string())?
        .flatten()
    {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with(".claude") {
            continue;
        }
        let cache = entry.path().join("plugins/cache/review-voice/review-voice");
        looked.push(cache.display().to_string());
        for version in std::fs::read_dir(&cache).into_iter().flatten().flatten() {
            let v = version.file_name().to_string_lossy().into_owned();
            let bundle = version.path().join("dist/review-voice.mjs");
            if let Some(parsed) = review_voice::parse_version(&v) {
                if parsed >= review_voice::MIN_VERSION && bundle.is_file() {
                    found.push((parsed, bundle));
                }
            }
        }
    }
    found.sort();
    found.pop().map(|(_, path)| path).ok_or_else(|| {
        format!(
            "no review-voice 1.30.0 or later under {}",
            looked.join(", ")
        )
    })
}

fn git(repo: &Path, args: &[&str]) {
    let status = Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.invalid",
            // The person's global hooks are theirs; a test commit needs none of them.
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .current_dir(repo)
        .output()
        .expect("git runs");
    assert!(
        status.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&status.stderr)
    );
}

impl Voice {
    /// A repository with one commit on `main` and a branch that changes it, an empty store
    /// directory, and the canned agent answers. `None`, said why, when something is missing.
    fn new() -> Option<Voice> {
        let path = match find_bundle() {
            Ok(path) => path,
            Err(why) => {
                eprintln!("skipped: {why}");
                return None;
            }
        };
        let node = tervin_core::binaries::locate("node");
        let bundle = match review_voice::resolve_with(node, path.to_str()) {
            Ok(bundle) => bundle,
            Err(why) => {
                eprintln!("skipped: {why}");
                return None;
            }
        };
        if Command::new("git").arg("--version").output().is_err() {
            eprintln!("skipped: no git");
            return None;
        }
        let tmp = tempfile::tempdir().unwrap();
        let repo = tmp.path().join("repo");
        let data = tmp.path().join("data");
        let agents = tmp.path().join("agents");
        for dir in [&repo, &data, &agents] {
            std::fs::create_dir_all(dir).unwrap();
        }
        for (name, text) in [
            ("diff-analyst.json", DIFF_ANALYST),
            ("evidence-verifier.json", EVIDENCE_VERIFIER),
            ("challenger.json", CHALLENGER),
            ("concise-editor.json", CONCISE_EDITOR),
        ] {
            std::fs::write(agents.join(name), text).unwrap();
        }
        git(&repo, &["init", "-q", "-b", "main"]);
        std::fs::write(
            repo.join("math.js"),
            "export function add(a, b) {\n  return a + b;\n}\n",
        )
        .unwrap();
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-qm", "init"]);
        git(&repo, &["checkout", "-qb", "feature"]);
        std::fs::write(
            repo.join("math.js"),
            "export function add(a, b) {\n  return a - b;\n}\n",
        )
        .unwrap();
        git(&repo, &["commit", "-qam", "change"]);
        Some(Voice {
            _tmp: tmp,
            repo,
            data,
            agents,
            bundle,
            touches: 0,
        })
    }

    /// One real branch review on a new head, recorded in the store; its run id.
    fn review(&mut self) -> String {
        self.touches += 1;
        let file = self.repo.join("math.js");
        let mut text = std::fs::read_to_string(&file).unwrap();
        text.push_str(&format!("// touch {}\n", self.touches));
        std::fs::write(&file, text).unwrap();
        git(&self.repo, &["commit", "-qam", "touch"]);
        let _ = std::fs::remove_dir_all(self.agents.join(".calls"));
        let out = Command::new(&self.bundle.node)
            .arg(&self.bundle.path)
            .args([
                "review",
                "--base",
                "main",
                "--repository",
                "owner/repo",
                "--mode",
                "fast",
                "--json",
            ])
            .current_dir(&self.repo)
            .env("REVIEW_VOICE_DATA_DIR", &self.data)
            .env("REVIEW_VOICE_FAKE_AGENTS", &self.agents)
            .env("REVIEW_VOICE_NO_COMMANDS", "1")
            .output()
            .unwrap();
        let report: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|_| {
            panic!(
                "review printed no report: {}",
                String::from_utf8_lossy(&out.stderr)
            )
        });
        assert_eq!(report["exitCode"], 0, "{report:#}");
        assert_eq!(report["findings"][0]["findingId"], "rv_01", "{report:#}");
        report["runId"].as_str().unwrap().to_string()
    }

    /// review-voice's own `feedback`, as the owner would give it.
    fn dismiss(&self, run: &str) {
        let out = Command::new(&self.bundle.node)
            .arg(&self.bundle.path)
            .args([
                "feedback",
                &format!("{run}:rv_01"),
                "dismiss",
                "--reason",
                "not a defect here",
            ])
            .env("REVIEW_VOICE_DATA_DIR", &self.data)
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&out.stdout).trim(),
            "Recorded dismiss for rv_01."
        );
    }

    /// The store as the command names it: canonical, through `data_dir`.
    fn store(&self) -> Result<PathBuf, String> {
        review_voice::data_dir(Some(self.data.as_os_str()), None)
    }

    fn press(&self, request: PolicyRequest) -> review_voice::Output {
        self.try_press(request).expect("Tervin sent it")
    }

    fn try_press(&self, request: PolicyRequest) -> Result<review_voice::Output, String> {
        review_voice::policy_with(Ok(self.bundle.clone()), self.store(), &request)
    }

    fn show(&self) -> serde_json::Value {
        let answer = review_voice::status_with(Ok(self.bundle.clone()), self.store());
        let policies = answer.policies.expect("policy show ran");
        assert_eq!(policies.exit, Some(0), "{policies:?}");
        serde_json::from_str(&policies.stdout).expect("policy show prints JSON")
    }

    /// Three dismissals of one rule: the corroboration review-voice's bar asks for.
    fn three_dismissals(&mut self) {
        for _ in 0..3 {
            let run = self.review();
            self.dismiss(&run);
        }
    }
}

fn json(out: &review_voice::Output) -> serde_json::Value {
    assert_eq!(out.exit, Some(0), "{out:?}");
    serde_json::from_str(&out.stdout).unwrap_or_else(|_| panic!("not JSON: {out:?}"))
}

#[test]
fn opening_reads_policy_show_and_status_and_never_runs_calibrate() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.three_dismissals();
    let answer = review_voice::status_with(Ok(voice.bundle.clone()), voice.store());
    let status = answer.status.expect("status ran");
    assert_eq!(status.exit, Some(0), "{status:?}");
    // review-voice's own lines, verbatim.
    assert!(
        status.stdout.contains("review runs      3"),
        "{}",
        status.stdout
    );
    assert!(
        status.stdout.contains("0 kept, 0 rewritten, 3 dismissed"),
        "{}",
        status.stdout
    );
    // Three dismissals are enough for a proposal, and none is stored: opening ran no calibrate.
    assert_eq!(voice.show()["policies"], serde_json::json!([]));
}

#[test]
fn calibrate_runs_once_per_press_and_each_stored_version_is_named_with_its_scope() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.three_dismissals();
    let first = json(&voice.press(PolicyRequest::Calibrate));
    assert_eq!(first["policies"][0]["version"], 1, "{first:#}");
    assert_eq!(first["policies"][0]["scope"], "global", "{first:#}");
    let second = json(&voice.press(PolicyRequest::Calibrate));
    assert_eq!(second["policies"][0]["version"], 2, "{second:#}");
    let shown = voice.show();
    assert_eq!(shown["policies"].as_array().unwrap().len(), 2, "{shown:#}");
    // Pending, both: a proposal is not a policy until the owner approves it.
    for policy in shown["policies"].as_array().unwrap() {
        assert_eq!(policy["active"], false, "{policy:#}");
        assert_eq!(policy["approvedAt"], serde_json::Value::Null, "{policy:#}");
    }
}

#[test]
fn a_rule_below_the_bar_is_listed_from_blocked_with_its_reason_and_stored_nowhere() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    let run = voice.review();
    voice.dismiss(&run);
    let answer = json(&voice.press(PolicyRequest::Calibrate));
    assert_eq!(answer["policies"], serde_json::json!([]), "{answer:#}");
    assert_eq!(
        answer["blocked"][0]["blockedBecause"], "only 1 corroborating signals; 3 are needed",
        "{answer:#}"
    );
    assert_eq!(voice.show()["policies"], serde_json::json!([]));
}

#[test]
fn an_approve_refusal_is_review_voices_own_words_and_exit() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    let id = "00000000-0000-4000-8000-000000000001";
    let out = voice.press(PolicyRequest::Approve {
        policy_id: id.into(),
    });
    assert_eq!(out.exit, Some(1), "{out:?}");
    assert_eq!(out.stderr.trim(), format!("No policy {id}."));
}

#[test]
fn approving_a_pending_version_makes_it_the_one_active_version_in_policy_show() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.three_dismissals();
    let stored = json(&voice.press(PolicyRequest::Calibrate));
    let id = stored["policies"][0]["policyId"]
        .as_str()
        .unwrap()
        .to_string();
    let out = voice.press(PolicyRequest::Approve {
        policy_id: id.clone(),
    });
    assert_eq!(out.exit, Some(0), "{out:?}");
    assert_eq!(out.stdout.trim(), "Approved policy version 1.");
    let shown = voice.show();
    let active: Vec<&str> = shown["policies"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|p| p["active"] == true)
        .map(|p| p["policyId"].as_str().unwrap())
        .collect();
    assert_eq!(active, [id.as_str()], "{shown:#}");
}

#[test]
fn a_stale_approve_on_a_superseded_version_is_refused_and_the_active_one_stays() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.three_dismissals();
    let mut ids = Vec::new();
    for _ in 0..2 {
        let stored = json(&voice.press(PolicyRequest::Calibrate));
        let id = stored["policies"][0]["policyId"]
            .as_str()
            .unwrap()
            .to_string();
        let out = voice.press(PolicyRequest::Approve {
            policy_id: id.clone(),
        });
        assert_eq!(out.exit, Some(0), "{out:?}");
        ids.push(id);
    }
    let refused = voice
        .try_press(PolicyRequest::Approve {
            policy_id: ids[0].clone(),
        })
        .unwrap_err();
    assert!(refused.contains("no longer pending"), "{refused}");
    let shown = voice.show();
    for policy in shown["policies"].as_array().unwrap() {
        assert_eq!(
            policy["active"],
            policy["policyId"] == ids[1].as_str(),
            "{shown:#}"
        );
    }
}

#[test]
fn opening_with_no_store_creates_none() {
    let Some(voice) = Voice::new() else { return };
    // The data directory exists and holds no store: the state before `/review-voice:init`.
    let answer = review_voice::status_with(Ok(voice.bundle.clone()), voice.store());
    assert!(answer
        .no_store
        .unwrap()
        .contains("/review-voice:init creates one"));
    assert!(answer.status.is_none() && answer.policies.is_none());
    assert!(
        !voice.data.join("review-voice.db").exists(),
        "a store was created"
    );
}

#[test]
fn a_bundle_older_than_the_contract_is_refused_and_this_one_says_its_version() {
    let Some(voice) = Voice::new() else { return };
    assert!(
        review_voice::parse_version(&voice.bundle.version).unwrap() >= review_voice::MIN_VERSION
    );
    // A stand-in that only says 1.25.0: no older install is kept on this machine.
    let dir = tempfile::tempdir().unwrap();
    let older = dir.path().join("review-voice.mjs");
    std::fs::write(&older, "console.log('1.25.0');\n").unwrap();
    let refused = review_voice::resolve_with(
        tervin_core::binaries::Located::OnPath(voice.bundle.node.clone()),
        older.to_str(),
    )
    .unwrap_err();
    assert!(
        refused.contains("review-voice 1.25.0 is older than 1.30.0"),
        "{refused}"
    );
}

// ------------------------------------------------------------------ US1: a review

/// What the IPC command finds on the person's machine, with `claude` given and review-voice's
/// canned agents served where `agents` names them.
fn programs(voice: &Voice, claude: &Path, agents: bool) -> Programs {
    let git = tervin_core::binaries::locate("git");
    let mut env: Vec<(String, std::ffi::OsString)> = vec![
        ("HOME".into(), voice.data.clone().into()),
        ("TMPDIR".into(), std::env::temp_dir().into()),
        ("PATH".into(), std::env::var_os("PATH").unwrap()),
    ];
    if agents {
        env.push((
            "REVIEW_VOICE_FAKE_AGENTS".into(),
            voice.agents.clone().into(),
        ));
    }
    Programs {
        git: git.path().unwrap().to_path_buf(),
        claude: claude.to_path_buf(),
        env,
    }
}

impl Voice {
    fn sheet(&self, root: &Path, base: &str) -> Result<Prepared, String> {
        let programs = programs(self, Path::new("/nonexistent/claude"), true);
        review_voice_run::prepare(self.bundle.clone(), programs, self.store()?, root, base)
    }

    fn head(&self) -> String {
        let out = Command::new("git")
            .args(["rev-parse", "HEAD"])
            .current_dir(&self.repo)
            .output()
            .unwrap();
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }

    fn commit(&self, file: &str, text: &str) {
        let path = self.repo.join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
        git(&self.repo, &["add", "."]);
        git(&self.repo, &["commit", "-qm", file]);
    }
}

fn run_to_end(prepared: Prepared, ledger: &block_engine::Store) -> Reviewed {
    let stop = std::sync::atomic::AtomicBool::new(false);
    review_voice_run::review(prepared, ledger, None, &stop, REVIEW_BOUND).expect("it started")
}

#[test]
fn a_review_is_of_the_commit_on_its_sheet_when_the_checkout_has_moved_on() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    let head = voice.head();
    let _ = std::fs::remove_dir_all(voice.agents.join(".calls"));
    let prepared = voice.sheet(&voice.repo, "main").unwrap();
    assert_eq!(prepared.sheet.head, head);
    assert!(
        prepared.sheet.diff.contains("+  return a - b;"),
        "{}",
        prepared.sheet.diff
    );
    assert_eq!(prepared.sheet.reviewed, ["math.js"]);
    // An agent commits, and edits, between the sheet and the press.
    voice.commit("secret.js", "export const later = 1;\n");
    std::fs::write(voice.repo.join("math.js"), "uncommitted").unwrap();

    let ledger = block_engine::Store::open_in_memory().unwrap();
    let command = prepared.sheet.command.clone();
    let done = run_to_end(prepared, &ledger);
    let report = json(&done.output);
    assert_eq!(report["head"], head.as_str(), "{report:#}");
    assert_eq!(report["findings"][0]["findingId"], "rv_01", "{report:#}");
    assert_eq!(report["reviewUrl"], serde_json::Value::Null);
    assert_eq!(done.as_shown, Some(true), "the diff sent is the diff shown");
    assert_eq!(done.ledger, None);

    let rows = ledger.list_runs(None, None, 10, None).unwrap();
    assert_eq!(rows.len(), 1);
    let run = &rows[0].run;
    assert_eq!((&run.actor, run.gate), (&Actor::Human, Gate::Ungated));
    assert_eq!((run.outcome, run.exit_code), (Outcome::Ok, Some(0)));
    assert_eq!(run.intent, command);
    assert_eq!(run.branch.as_deref(), Some("feature"));
    // Its marker went with it, so the next start adds no second row.
    review_voice_run::reconcile(&ledger);
    assert_eq!(ledger.list_runs(None, None, 10, None).unwrap().len(), 1);
}

/// Spec 020 T011, the one test here in which a model answers: every stage on Haiku, on the account
/// this machine is signed in to. `TERVIN_LIVE_REVIEW_VOICE=1 cargo test -p tervin-app --test
/// review_voice_store -- --nocapture a_real_claude`.
#[test]
fn a_real_claude_reviews_a_branch_and_the_store_holds_what_its_report_says() {
    if std::env::var_os("TERVIN_LIVE_REVIEW_VOICE").is_none() {
        return;
    }
    let mut voice = Voice::new().expect("review-voice, which this is about");
    // A canned one first, because it is what makes the store.
    voice.review();
    git(&voice.repo, &["checkout", "-q", "main"]);
    let stages = [
        "intent",
        "analyst",
        "lanes",
        "verify",
        "tie-break",
        "challenge",
        "edit",
    ];
    let models: String = stages.map(|s| format!("    {s}: haiku\n")).concat();
    // Read from the base commit, which is the only place a reviewed branch cannot write.
    voice.commit(
        ".review-voice/config.yaml",
        &format!("version: 1\nreview:\n  mode: fast\n  models:\n{models}"),
    );
    git(&voice.repo, &["checkout", "-qb", "live"]);
    voice.commit(
        "math.js",
        "// Returns the sum of a and b.\nexport function add(a, b) {\n  return a - b;\n}\n",
    );
    let claude = tervin_core::binaries::locate("claude");
    let mut programs = programs(&voice, claude.path().expect("claude"), false);
    // Where Claude Code finds its sign-in, as `Programs::found` hands it on.
    programs.env.retain(|(name, _)| name != "HOME");
    for name in ["HOME", "USER", "LOGNAME", "CLAUDE_CONFIG_DIR"] {
        if let Some(value) = std::env::var_os(name) {
            programs.env.push((name.into(), value));
        }
    }
    let store = voice.store().unwrap();
    let prepared =
        review_voice_run::prepare(voice.bundle.clone(), programs, store, &voice.repo, "main")
            .unwrap();
    let head = prepared.sheet.head.clone();
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let started = std::time::Instant::now();
    let done = run_to_end(prepared, &ledger);
    let report = json(&done.output);
    eprintln!("{:?}\n{report:#}", started.elapsed());

    assert_eq!(report["exitCode"], 0);
    assert_eq!(report["head"], head.as_str());
    assert_eq!(done.as_shown, Some(true), "the diff sent is the diff shown");
    let findings = report["findings"].as_array().unwrap();
    assert!(!findings.is_empty(), "the planted mistake was not found");
    let run = report["runId"].as_str().unwrap();
    let argv = review_voice::explain_argv(run).unwrap();
    let why = review_voice::on_finding(Ok(voice.bundle.clone()), voice.store(), &argv).unwrap();
    eprintln!("{}", why.stdout);
    for finding in findings {
        let id = finding["findingId"].as_str().unwrap();
        assert!(why.stdout.contains(id), "{id} is not in the store");
    }
    let rows = ledger.list_runs(None, None, 10, None).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].run.outcome, Outcome::Ok);
}

#[test]
fn building_a_sheet_runs_none_of_the_repositorys_programs_and_leaves_the_store_alone() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    let ran = voice.data.join("ran");
    let helper = format!("touch '{}'; cat", ran.display());
    voice.commit(".gitattributes", "*.js diff=mine filter=mine\n");
    for key in [
        "diff.mine.textconv",
        "diff.external",
        "filter.mine.smudge",
        "core.fsmonitor",
    ] {
        git(&voice.repo, &["config", key, &helper]);
    }
    let store = std::fs::read(voice.data.join("review-voice.db")).unwrap();
    let prepared = voice.sheet(&voice.repo, "main").unwrap();
    let ledger = block_engine::Store::open_in_memory().unwrap();
    assert_eq!(
        std::fs::read(voice.data.join("review-voice.db")).unwrap(),
        store
    );
    assert!(
        !ran.exists(),
        "building the sheet ran a program the repository names"
    );
    assert_eq!(run_to_end(prepared, &ledger).output.exit, Some(0));
    assert!(
        !ran.exists(),
        "the review ran a program the repository names"
    );
}

#[test]
fn a_sheet_lists_the_rules_a_touched_folder_holds_and_the_files_left_out() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    git(&voice.repo, &["checkout", "-q", "main"]);
    voice.commit("AGENTS.md", "# Top\n");
    voice.commit("lib/AGENTS.md", "# Lib rules\n");
    voice.commit("lib/CLAUDE.md", "@gone.md\n");
    git(&voice.repo, &["checkout", "-qb", "more"]);
    voice.commit("lib/a.js", "export const a = 1;\n");
    voice.commit("package-lock.json", "{}\n");
    let sheet = voice.sheet(&voice.repo, "main").unwrap().sheet;
    let documents: Vec<(&str, &str)> = sheet
        .conventions
        .iter()
        .map(|d| (d.path.as_str(), d.content.as_str()))
        .collect();
    assert!(
        documents.contains(&("AGENTS.md", "# Top\n")),
        "{documents:?}"
    );
    assert!(
        documents.contains(&("lib/AGENTS.md", "# Lib rules\n")),
        "{documents:?}"
    );
    assert!(
        sheet.unread.iter().any(|line| line.contains("gone.md")),
        "{:?}",
        sheet.unread
    );
    assert_eq!(sheet.reviewed, ["lib/a.js"]);
    assert_eq!(sheet.left_out, ["package-lock.json"]);
}

#[test]
fn a_checkout_tervin_cannot_show_honestly_has_no_sheet_and_says_why() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    assert!(voice
        .sheet(&voice.repo, "main")
        .err()
        .unwrap()
        .contains("/review-voice:init"));
    voice.review();
    let why = |root: &Path, base: &str| voice.sheet(root, base).err().expect("no sheet");
    let inside = voice.repo.join("lib");
    std::fs::create_dir(&inside).unwrap();
    assert!(why(&inside, "main").contains("above the open project"));
    assert!(why(&voice.repo, "feature").contains("HEAD has no commit that feature does not"));
    assert!(why(&voice.repo, "--upload-pack=x").contains("does not name a commit"));
    assert!(why(&voice.repo, " ").contains("Name the branch"));
    git(&voice.repo, &["checkout", "-q", "main"]);
    let huge = format!("# {}\n", "x".repeat(1024 * 1024));
    voice.commit(".review-voice/config.yaml", &huge);
    git(&voice.repo, &["checkout", "-qb", "configured"]);
    voice.commit("b.js", "export const b = 1;\n");
    assert!(why(&voice.repo, "main").contains("is larger than"));
    git(&voice.repo, &["config", "remote.origin.promisor", "true"]);
    assert!(why(&voice.repo, "main").contains("partial clone"));
}

#[test]
fn a_program_or_a_store_changed_since_the_sheet_runs_nothing() {
    use std::os::unix::fs::PermissionsExt;
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    let tools = tempfile::tempdir().unwrap();
    let claude = tools.path().join("claude");
    std::fs::write(&claude, "#!/bin/sh\n").unwrap();
    std::fs::set_permissions(&claude, std::fs::Permissions::from_mode(0o755)).unwrap();
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let sheet = || {
        review_voice_run::prepare(
            voice.bundle.clone(),
            programs(&voice, &claude, true),
            voice.store().unwrap(),
            &voice.repo,
            "main",
        )
        .unwrap()
    };
    let refused = |prepared| {
        let stop = std::sync::atomic::AtomicBool::new(false);
        review_voice_run::review(prepared, &ledger, None, &stop, REVIEW_BOUND).unwrap_err()
    };
    let prepared = sheet();
    std::fs::write(&claude, "#!/bin/sh\necho another\n").unwrap();
    assert!(refused(prepared).contains("not the file the sheet named"));
    let prepared = sheet();
    let store = voice.data.join("review-voice.db");
    std::fs::rename(&store, voice.data.join("moved.db")).unwrap();
    assert!(refused(prepared).contains("/review-voice:init"));
    assert!(!store.exists(), "a store was created");
    assert!(ledger.list_runs(None, None, 10, None).unwrap().is_empty());
}

#[test]
fn a_stopped_review_ends_its_agents_and_its_row_says_interrupted() {
    use std::os::unix::fs::PermissionsExt;
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    // A stand-in for `claude` that records what it was given and then never answers.
    let tools = tempfile::tempdir().unwrap();
    let claude = tools.path().join("claude");
    let seen = tools.path().join("seen");
    std::fs::write(
        &claude,
        format!(
            "#!/bin/sh\n[ \"$1\" = --version ] && echo '2.0.0 (Claude Code)' && exit 0\n\
             /usr/bin/env > '{0}.new'; echo \"PID=$$\" >> '{0}.new'; /bin/mv '{0}.new' '{0}'\n\
             exec /bin/sleep 300\n",
            seen.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&claude, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::env::set_var("ANTHROPIC_API_KEY", "leak-probe");
    let prepared = review_voice_run::prepare(
        voice.bundle.clone(),
        programs(&voice, &claude, false),
        voice.store().unwrap(),
        &voice.repo,
        "main",
    )
    .unwrap();
    let ledger = std::sync::Arc::new(block_engine::Store::open_in_memory().unwrap());
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let running = {
        let (ledger, stop) = (ledger.clone(), stop.clone());
        std::thread::spawn(move || {
            review_voice_run::review(prepared, &ledger, None, &stop, REVIEW_BOUND).unwrap()
        })
    };
    let until = std::time::Instant::now() + std::time::Duration::from_secs(60);
    while !seen.exists() {
        assert!(std::time::Instant::now() < until, "no agent was started");
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    stop.store(true, std::sync::atomic::Ordering::SeqCst);
    let done = running.join().unwrap();
    assert!(done.output.stopped_after_secs.is_some(), "{done:?}");
    let run = &ledger.list_runs(None, None, 10, None).unwrap()[0].run;
    assert_eq!(run.outcome, Outcome::Interrupted);

    let seen = std::fs::read_to_string(&seen).unwrap();
    assert!(!seen.contains("ANTHROPIC_API_KEY"), "{seen}");
    let pid: i32 = seen
        .lines()
        .find_map(|l| l.strip_prefix("PID="))
        .unwrap()
        .parse()
        .unwrap();
    // review-voice's own agents are in groups of their own; they end within its two seconds.
    let until = std::time::Instant::now() + std::time::Duration::from_secs(15);
    while unsafe { libc::kill(pid, 0) } == 0 {
        assert!(
            std::time::Instant::now() < until,
            "the agent outlived the stop"
        );
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

#[test]
fn a_review_whose_end_was_missed_is_unobserved_at_the_next_start() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    let _ = std::fs::remove_dir_all(voice.agents.join(".calls"));
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let prepared = voice.sheet(&voice.repo, "main").unwrap();
    let key = format!("review_voice.running.{}", prepared.sheet.id);
    // The marker as a running review leaves it, kept after the row is gone with its window.
    let taken = std::sync::Mutex::new(None);
    std::thread::scope(|scope| {
        let review = scope.spawn(|| run_to_end(prepared, &ledger));
        while !review.is_finished() {
            if let Ok(Some(json)) = ledger.kv_get(&key) {
                *taken.lock().unwrap() = Some(json);
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
    });
    let marker = taken
        .into_inner()
        .unwrap()
        .expect("a running review has a marker");
    let next = block_engine::Store::open_in_memory().unwrap();
    next.kv_set(&key, &marker).unwrap();
    review_voice_run::reconcile(&next);
    review_voice_run::reconcile(&next);
    let rows = next.list_runs(None, None, 10, None).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
    assert_eq!(rows[0].run.exit_code, None);
}

// ------------------------------------------------------------------ US2: a finding's row

impl Voice {
    fn say(
        &self,
        run: &str,
        finding: &str,
        action: FeedbackAction,
        words: &str,
    ) -> review_voice::Output {
        let rewrite = action == FeedbackAction::Rewrite;
        let argv = review_voice::feedback_argv(&Feedback {
            run_id: run.into(),
            finding_id: finding.into(),
            action,
            reason: (!rewrite).then(|| words.into()),
            replacement: rewrite.then(|| words.into()),
        })
        .unwrap();
        review_voice::on_finding(Ok(self.bundle.clone()), self.store(), &argv).unwrap()
    }

    /// Rows per table of the store, read as another process would.
    fn counts(&self) -> std::collections::BTreeMap<String, i64> {
        let db = rusqlite::Connection::open(self.data.join("review-voice.db")).unwrap();
        let mut names = db
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
            .unwrap();
        let names: Vec<String> = names
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        names
            .into_iter()
            .map(|name| {
                let sql = format!("SELECT count(*) FROM \"{name}\"");
                let n = db.query_row(&sql, [], |r| r.get(0)).unwrap();
                (name, n)
            })
            .collect()
    }
}

#[test]
fn each_press_is_one_feedback_record_and_the_same_press_again_updates_it() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    let run = voice.review();
    let before = voice.counts();
    for (n, action) in FeedbackAction::ALL.into_iter().enumerate() {
        for words in ["first; $(touch x)", "second"] {
            let out = voice.say(&run, "rv_01", action, words);
            assert_eq!(out.exit, Some(0), "{out:?}");
            assert_eq!(
                out.stdout.trim(),
                format!("Recorded {} for rv_01.", action.word())
            );
        }
        let after = voice.counts();
        assert_eq!(after["feedback"], before["feedback"] + n as i64 + 1);
    }
    let db = rusqlite::Connection::open(voice.data.join("review-voice.db")).unwrap();
    let kept: String = db
        .query_row(
            "SELECT replacement_text FROM feedback WHERE replacement_text IS NOT NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(kept, "second");
}

#[test]
fn an_unknown_finding_is_review_voices_refusal_and_records_nothing() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    let run = voice.review();
    let before = voice.counts();
    let out = voice.say(&run, "rv_09", FeedbackAction::Keep, "");
    assert_eq!(out.exit, Some(1));
    assert!(out.stderr.contains("Available: rv_01."), "{out:?}");
    assert_eq!(voice.counts()["feedback"], before["feedback"]);
}

#[test]
fn why_is_review_voices_own_account_of_the_run_with_its_finding_named() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    let run = voice.review();
    // A later one, which `explain` with no run would answer about.
    voice.review();
    let argv = review_voice::explain_argv(&run).unwrap();
    let out = review_voice::on_finding(Ok(voice.bundle.clone()), voice.store(), &argv).unwrap();
    assert_eq!(out.exit, Some(0), "{out:?}");
    assert!(out.stdout.starts_with(&format!("Review {run}")), "{out:?}");
    assert!(out.stdout.contains("rv_01  [minor] math.js:2"), "{out:?}");
    assert!(out.stdout.contains("final score"), "{out:?}");
}

#[test]
fn a_queue_with_no_allowlist_is_refused_in_review_voices_words_and_reads_nothing_of_github() {
    let Some(mut voice) = Voice::new() else {
        return;
    };
    voice.review();
    // review-voice refuses before it makes its GitHub client, so this reaches no host.
    let refused =
        review_voice::queue_with(Ok(voice.bundle.clone()), voice.store(), &voice.repo, || {
            Ok(())
        })
        .unwrap_err();
    assert!(refused.contains("(exit 2)"), "{refused}");
    assert!(refused.contains("allowlisted"), "{refused}");
}

/// A stand-in printing what 1.30.0's `queue --json` prints (`src/queue/queue.ts`): the real one
/// would ask GitHub.
#[test]
fn a_queue_is_read_in_the_project_with_no_token_of_tervins_and_partial_output_is_not_an_answer() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().canonicalize().unwrap();
    let (project, data) = (dir.join("project"), dir.join("data"));
    std::fs::create_dir_all(&project).unwrap();
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join(review_voice::STORE_FILE), "").unwrap();
    let path = dir.join("review-voice.mjs");
    std::fs::write(
        &path,
        r#"import { readFileSync, writeFileSync } from "node:fs";
if (process.argv[2] === "--version") { console.log("1.30.0"); process.exit(0); }
const here = new URL(".", import.meta.url).pathname;
writeFileSync(`${here}seen.json`, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env: process.env }));
console.log(readFileSync(`${here}answer.json`, "utf8"));
"#,
    )
    .unwrap();
    let node = tervin_core::binaries::locate("node");
    let Ok(bundle) = review_voice::resolve_with(node, path.to_str()) else {
        eprintln!("skipped: no node");
        return;
    };
    let ask = |answer: &str| {
        std::fs::write(dir.join("answer.json"), answer).unwrap();
        review_voice::queue_with(Ok(bundle.clone()), Ok(data.clone()), &project, || Ok(()))
    };
    // Its configuration would be read at a top this project is not.
    assert!(ask("{}").unwrap_err().contains("not the top of a Git"));
    std::fs::create_dir(project.join(".git")).unwrap();
    // Switched off while its version was asked (#1070).
    let off = || Err("GitHub is off".to_string());
    let refused = review_voice::queue_with(Ok(bundle.clone()), Ok(data.clone()), &project, off);
    assert_eq!(refused.unwrap_err(), "GitHub is off");
    assert!(!dir.join("seen.json").exists(), "the queue was asked for");
    std::env::set_var("GITHUB_TOKEN", "not-a-token");
    std::env::set_var("GH_CONFIG_DIR", "bin");
    let read = ask(
        r#"{"entries":[
            {"repository":"o/r","pull":12,"head":"abc","author":"ann","sources":["requested"],"action":{"kind":"verdict-only"},"createdAt":"x"},
            {"repository":"o/r","pull":13,"head":"abc","author":"bot","sources":["team"],"action":{"kind":"skip","rule":"drafts"},"createdAt":"x"}],
           "notReached":[{"any":1}],"outsideAllowlist":3,"truncated":true}"#,
    )
    .unwrap();
    std::env::remove_var("GITHUB_TOKEN");
    std::env::remove_var("GH_CONFIG_DIR");
    assert_eq!(read.entries[0].word, "VERDICT-ONLY");
    assert_eq!(read.entries[1].rule.as_deref(), Some("drafts"));
    assert_eq!(
        (read.not_reached, read.outside_allowlist, read.truncated),
        (1, 3, true)
    );
    let seen: serde_json::Value =
        serde_json::from_slice(&std::fs::read(dir.join("seen.json")).unwrap()).unwrap();
    assert_eq!(seen["argv"], serde_json::json!(["queue", "--json"]));
    assert_eq!(seen["cwd"], project.display().to_string());
    assert!(seen["env"].get("GITHUB_TOKEN").is_none(), "{seen}");
    // It runs in the checkout, so a relative directory would be one of the checkout's.
    assert!(seen["env"].get("GH_CONFIG_DIR").is_none(), "{seen}");
    let path = seen["env"]["PATH"].as_str().unwrap();
    assert!(path.split(':').all(|dir| dir.starts_with('/')), "{path}");
    for partial in ["", r#"{"entries":[]}"#, "[]"] {
        assert!(ask(partial).unwrap_err().contains("was not read"));
    }
}
