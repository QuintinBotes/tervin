//! `last.json`, read against stack-partner's two schemas and drawn as self-reported (spec 026
//! US7).

#[path = "support/stack.rs"]
mod support;

use std::path::Path;

use support::real_stack;
use tervin_app::partner::{self, Mode, PartnerAnswer};

fn finding(n: usize) -> String {
    format!(
        r#"{{"severity":"high","file":"src/a{n}.rs","line":{n},"failing_case":"input {n} gives the wrong total","evidence":"line {n} adds twice"}}"#
    )
}

fn findings(n: usize) -> String {
    let rows: Vec<String> = (1..=n).map(finding).collect();
    format!(r#"{{"findings":[{}]}}"#, rows.join(","))
}

fn answer(text: &str, mode: Mode) -> PartnerAnswer {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("last.json"), text).unwrap();
    partner::read_answer(dir.path(), mode)
}

#[test]
fn a_findings_file_within_the_schema_is_read_without_losing_a_field() {
    let PartnerAnswer::Findings(read) = answer(&findings(3), Mode::Review) else {
        panic!("not read");
    };
    assert_eq!(read.findings.len(), 3);
    let first = &read.findings[0];
    assert_eq!(first.severity, partner::Severity::High);
    assert_eq!(first.file, "src/a1.rs");
    assert_eq!(first.line, 1);
    assert_eq!(first.failing_case, "input 1 gives the wrong total");
    assert_eq!(first.evidence, "line 1 adds twice");
}

#[test]
fn an_eleventh_finding_an_unknown_key_or_an_unknown_severity_is_one_raw_row_and_no_finding() {
    let unknown_key = r#"{"findings":[{"severity":"high","file":"a","line":1,"failing_case":"x","evidence":"y","fix":"z"}]}"#;
    let unknown_severity = r#"{"findings":[{"severity":"blocker","file":"a","line":1,"failing_case":"x","evidence":"y"}]}"#;
    let long_case = format!(
        r#"{{"findings":[{{"severity":"low","file":"a","line":1,"failing_case":"{}","evidence":"y"}}]}}"#,
        "x".repeat(401)
    );
    for text in [
        findings(11),
        unknown_key.to_string(),
        unknown_severity.to_string(),
        long_case,
    ] {
        match answer(&text, Mode::Review) {
            PartnerAnswer::Invalid { schema, violation } => {
                assert_eq!(schema, "findings");
                assert!(!violation.is_empty());
                assert!(partner::invalid_row(&schema, &violation)
                    .starts_with("last.json does not match stack-partner's findings schema: "),);
            }
            other => panic!("{text}: {other:?}"),
        }
    }
}

#[test]
fn a_result_file_is_read_into_five_self_reported_rows() {
    let text = r#"{"status":"partial","summary":"cached the reader","files_changed":["src/a.rs"],"checks_run":[{"command":"cargo test","passed":true},{"command":"cargo clippy","passed":false}],"open_questions":["is the bound right?"]}"#;
    let PartnerAnswer::Result(result) = answer(text, Mode::Implement) else {
        panic!("not read");
    };
    let rows = partner::result_rows(partner::Agent::Codex, &result);
    assert_eq!(rows.len(), 5);
    for row in &rows {
        assert!(
            row.starts_with("codex, through stack-partner (self-reported): "),
            "{row}"
        );
    }
    assert!(rows
        .iter()
        .any(|r| r.contains("cargo test: reported passed")));
    assert!(rows
        .iter()
        .any(|r| r.contains("cargo clippy: reported failed")));
}

#[test]
fn a_reported_passing_check_never_marks_a_criterion_met() {
    // What a partner says it ran is its report: no field of the answer reaches the board.
    let text = r#"{"status":"done","summary":"s","files_changed":[],"checks_run":[{"command":"cargo test","passed":true}],"open_questions":[]}"#;
    let PartnerAnswer::Result(result) = answer(text, Mode::Implement) else {
        panic!("not read");
    };
    let rows = partner::result_rows(partner::Agent::Codex, &result);
    let check = rows.iter().find(|r| r.contains("cargo test")).unwrap();
    assert!(!check.contains(" passed:"), "{check}");
    assert!(check.ends_with("cargo test: reported passed"), "{check}");
}

#[test]
fn files_the_partner_did_not_report_but_git_shows_changed_are_named_as_observed() {
    let reported = vec!["src/a.rs".to_string(), "src/b.rs".to_string()];
    let observed = vec!["src/a.rs".to_string(), "src/c.rs".to_string()];
    let differ = partner::paths_differ(&reported, &observed).unwrap();
    assert_eq!(
        differ,
        "observed but not reported: src/c.rs; reported but not observed: src/b.rs"
    );
    assert!(partner::paths_differ(&observed, &observed).is_none());
}

#[test]
fn a_missing_last_json_is_said_to_be_missing_with_the_partners_own_last_error_line() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("stderr.log"),
        "starting\nerror: quota exceeded for this account\nbye\n",
    )
    .unwrap();
    match partner::read_answer(dir.path(), Mode::Review) {
        PartnerAnswer::Missing { last_error_line } => {
            assert_eq!(
                last_error_line.as_deref(),
                Some("error: quota exceeded for this account")
            );
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_last_json_over_one_mebibyte_is_not_read() {
    let big = format!(
        r#"{{"findings":[{}]}}{}"#,
        finding(1),
        " ".repeat(1024 * 1024)
    );
    match answer(&big, Mode::Review) {
        PartnerAnswer::Invalid { violation, .. } => {
            assert!(violation.contains("1 MiB"), "{violation}")
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn the_state_directory_is_found_from_the_run_line_and_a_0_5_layout_is_still_found() {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("xdg/stack/partner");
    let env = vec![
        ("HOME".into(), dir.path().join("home").into_os_string()),
        (
            "XDG_STATE_HOME".into(),
            dir.path().join("xdg").into_os_string(),
        ),
    ];
    let six = state.join("project-codex-tsk-1-20261217-101500-a1b2c3d4");
    std::fs::create_dir_all(&six).unwrap();
    let stdout = "partner: codex review of main..HEAD\nrun: 20261217T101500Z-a1b2c3d4 (once you have verified)\n";
    assert_eq!(
        partner::state_dir(&env, "project", "codex", "tsk-1-20261217-101500", stdout),
        Ok(six.clone())
    );
    // 0.5.0 had no random part.
    let five = state.join("project-muse-tsk-2-20261217-101500");
    std::fs::create_dir_all(&five).unwrap();
    assert_eq!(
        partner::state_dir(&env, "project", "muse", "tsk-2-20261217-101500", ""),
        Ok(five)
    );
    // STACK_PARTNER_STATE wins, as in the wrapper; absent, it says where it looked.
    let elsewhere = [(
        "STACK_PARTNER_STATE".into(),
        dir.path().join("own").into_os_string(),
    )];
    let looked = partner::state_dir(&elsewhere, "project", "codex", "tsk-3-x", stdout).unwrap_err();
    assert!(
        looked.starts_with(dir.path().join("own")),
        "{}",
        looked.display()
    );
}

#[test]
fn the_mirrored_types_agree_with_the_plugins_schema_files() {
    let stack = match real_stack() {
        Ok(stack) => stack,
        Err(why) => {
            eprintln!("skipped: {why}");
            return;
        }
    };
    let read = |name: &str| -> serde_json::Value {
        serde_json::from_str(
            &std::fs::read_to_string(Path::new(&stack).join("partner").join(name)).unwrap(),
        )
        .unwrap()
    };
    assert_eq!(read("findings.schema.json"), partner::findings_schema());
    assert_eq!(read("result.schema.json"), partner::result_schema());
}

/// `read_answer` on a thread, so a read that blocks fails the test instead of hanging it.
fn read_within(dir: &Path, mode: Mode) -> PartnerAnswer {
    let (dir, (tx, rx)) = (dir.to_path_buf(), std::sync::mpsc::channel());
    std::thread::spawn(move || tx.send(partner::read_answer(&dir, mode)));
    rx.recv_timeout(std::time::Duration::from_secs(5))
        .expect("reading the answer blocked")
}

#[test]
fn a_last_json_that_is_not_a_regular_file_is_refused_without_blocking() {
    let dir = tempfile::tempdir().unwrap();
    let fifo = dir.path().join("last.json");
    let made = std::process::Command::new("mkfifo")
        .arg(&fifo)
        .status()
        .unwrap();
    assert!(made.success());
    match read_within(dir.path(), Mode::Review) {
        PartnerAnswer::Invalid { violation, .. } => {
            assert!(violation.contains("not a regular file"), "{violation}")
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_huge_stderr_log_is_read_from_its_end_and_each_line_is_cut() {
    let dir = tempfile::tempdir().unwrap();
    let mut log = vec![b'x'; 8 * 1024 * 1024];
    log.extend_from_slice(b"\nerror: quota reached\n");
    log.extend_from_slice(b"done\n");
    std::fs::write(dir.path().join("stderr.log"), &log).unwrap();
    match read_within(dir.path(), Mode::Review) {
        PartnerAnswer::Missing { last_error_line } => {
            assert_eq!(last_error_line.as_deref(), Some("error: quota reached"))
        }
        other => panic!("{other:?}"),
    }
}
