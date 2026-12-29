//! What Tervin saw of the test a criterion names, in the output of one lane's own commands (spec
//! 031 T028).
//!
//! Read from the Blocks on every ask and stored nowhere: a criterion is deleted and written again
//! by a save, and a Block is pruned, so a kept answer would outlive what it was about. What is
//! looked for is the runner's own result line for that one test. A command that only names the test
//! is not evidence that it ran, and a passing summary is not evidence that it was among them.
//!
//! Nothing here says a criterion is met. That stays a person's.

use super::thread_blocks;
use block_engine::{BlockStatus, BlockSummary};
use serde::Serialize;
use tervin_core::{ThreadId, Timestamp};
use tervin_work::Criterion;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CriterionSeen {
    pub text: String,
    pub test_name: Option<String>,
    pub seen: Seen,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Seen {
    /// The named test's own result line, in this command's output, at that time. A later change
    /// to the lane is not looked at.
    Passed {
        command: String,
        at: Timestamp,
    },
    Failed {
        command: String,
        at: Timestamp,
    },
    /// It names a test, and no result line of that test was found, or a newer run's output was cut
    /// before one could be, or its command was one another hook answered on.
    NotSeen,
    /// It names no test, so there is nothing to look for.
    NoTest,
}

/// What was read of one finished command that ran a test runner: each result line of the runner's
/// own, and whether the kept output is all there was.
struct Ran {
    command: String,
    at: Timestamp,
    results: Vec<(String, bool)>,
    whole: bool,
}

pub fn of_lane(
    store: &block_engine::Store,
    thread: &ThreadId,
    criteria: &[Criterion],
) -> Vec<CriterionSeen> {
    let runs: Vec<Ran> = match criteria.iter().any(|c| c.test_name.is_some()) {
        true => thread_blocks(store, thread)
            .iter()
            .filter_map(|summary| read(store, summary))
            .collect(),
        false => Vec::new(),
    };
    criteria
        .iter()
        .map(|criterion| CriterionSeen {
            text: criterion.text.clone(),
            test_name: criterion.test_name.clone(),
            seen: criterion
                .test_name
                .as_deref()
                .map_or(Seen::NoTest, |name| newest(&runs, name)),
        })
        .collect()
}

/// `None` for a command that ran no runner, that is still running, or that somebody stopped.
fn read(store: &block_engine::Store, summary: &BlockSummary) -> Option<Ran> {
    if !matches!(summary.status, BlockStatus::Succeeded | BlockStatus::Failed) {
        return None;
    }
    let (command, replaced) = tervin_core::events::split_as_asked(&summary.command);
    let runner = runner(command)?;
    if !replaced.is_empty() {
        // Not known to be what ran (#824), so its output is no runner's report. It may have been a
        // run of the test all the same, so an older pass does not stand for it.
        return Some(Ran {
            command: summary.command.clone(),
            at: summary.started_at,
            results: Vec::new(),
            whole: false,
        });
    }
    let output = store.get_block(&summary.id).ok().flatten()?.output;
    let text = block_engine::parse::strip_ansi(&output.inline_text());
    Some(Ran {
        command: summary.command.clone(),
        at: summary.started_at,
        results: results(runner, &text),
        // An agent's Block always says it is truncated. Where an adapter cut one it wrote this
        // mark, and where the Block's own cap did, it is full.
        whole: !text.contains('\u{2026}')
            && output.inline.len() + 4 < crate::agent_blocks::MAX_OUTPUT,
    })
}

/// The newest command that reports the test decides, and any failure in it is a failure: two
/// targets can hold a test of one name. One whose output was cut may have reported it, so nothing
/// older is offered in its place.
fn newest(runs: &[Ran], name: &str) -> Seen {
    for ran in runs {
        let mut found = ran
            .results
            .iter()
            .filter(|(id, _)| names(id, name))
            .map(|(_, passed)| *passed)
            .peekable();
        if found.peek().is_none() {
            match ran.whole {
                true => continue,
                false => return Seen::NotSeen,
            }
        }
        let (command, at) = (ran.command.clone(), ran.at);
        return match found.all(|passed| passed) {
            true => Seen::Passed { command, at },
            false => Seen::Failed { command, at },
        };
    }
    Seen::NotSeen
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Runner {
    Cargo,
    Pytest,
    Jest,
}

/// The runner whose output is all a command prints. Printing a saved log gives the same lines and
/// ran nothing, so a line with any other command that prints is not read.
// shortcut: `npm test`, `make` and a script are not recognised, since what they run is not in the
// line, and neither is a runner in `bash -lc`; read the project's own checks if lanes use those.
fn runner(line: &str) -> Option<Runner> {
    let mut found = None;
    let line = line.replace("2>&1", " ");
    // The last of these could make a runner print what a test printed.
    if line.contains(['(', ')', '`', '$', '<', '>', '"', '\'', '#']) || line.contains("NOCAPTURE") {
        return None;
    }
    for step in line
        .replace("&&", ";")
        .replace("||", ";")
        .split([';', '\n'])
    {
        let mut piped = step.split('|');
        let words: Vec<&str> = piped.next()?.split_whitespace().collect();
        let words: &[&str] = &words[words.iter().take_while(|word| word.contains('=')).count()..];
        match *words {
            [] | ["cd", ..] | ["true"] => {}
            _ if found.is_none() => found = Some(invoked(words)?),
            _ => return None,
        }
        // Only what passes the runner's own output on, and reads no file for it.
        for filter in piped {
            let words: Vec<&str> = filter.split_whitespace().collect();
            let (program, rest) = words.split_first()?;
            let own = |word: &&str| word.starts_with(['-', '+']) || word.parse::<u32>().is_ok();
            if !matches!(*program, "tail" | "head") || !rest.iter().all(own) {
                return None;
            }
        }
    }
    found
}

/// The runner one simple command starts, where it leaves a test's own printing out of its output.
fn invoked(words: &[&str]) -> Option<Runner> {
    let (runner, rest) = match *words {
        ["cargo", ref rest @ ..] => {
            let rest = &rest[rest.iter().take_while(|w| w.starts_with('+')).count()..];
            match rest {
                ["test" | "t", rest @ ..] => (Runner::Cargo, rest),
                _ => return None,
            }
        }
        ["pytest", ref rest @ ..]
        | ["python" | "python3", "-m", "pytest", ref rest @ ..]
        | ["uv", "run", "pytest", ref rest @ ..] => (Runner::Pytest, rest),
        ["jest", ref rest @ ..]
        | ["npx" | "pnpm" | "yarn", "jest", ref rest @ ..]
        | ["pnpm", "exec", "jest", ref rest @ ..] => (Runner::Jest, rest),
        _ => return None,
    };
    let shows = |word: &&str| match runner {
        Runner::Cargo => ["--nocapture", "--no-capture", "--show-output"].contains(word),
        Runner::Pytest => {
            word.starts_with("--capture")
                || (word.starts_with('-') && !word.starts_with("--") && word.contains('s'))
        }
        Runner::Jest => false,
    };
    (!rest.iter().any(shows)).then_some(runner)
}

/// Each test a runner reports and whether it passed, from the part of its output where it lists
/// them. A test's own printing goes to other parts, or stops the reading.
// shortcut: a test that writes to the terminal past its runner's capture can still forge a line;
// ask the runner for a report file if a lane is ever seen to.
fn results(runner: Runner, text: &str) -> Vec<(String, bool)> {
    let (mut listing, mut summary) = (runner == Runner::Pytest, false);
    let mut found = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        match runner {
            Runner::Cargo if line.starts_with("running ") && trimmed.ends_with(['t', 's']) => {
                listing = true
            }
            Runner::Cargo if trimmed == "failures:" || line.starts_with("test result:") => {
                listing = false
            }
            Runner::Pytest if line.starts_with("==") => {
                summary = line.contains(" short test summary info ");
                listing = line.contains(" test session starts ");
            }
            Runner::Jest if line.starts_with("PASS ") || line.starts_with("FAIL ") => {
                listing = true
            }
            // What a test printed, or why it failed.
            Runner::Jest if trimmed.starts_with("console.") || trimmed.starts_with('\u{25cf}') => {
                listing = false
            }
            _ if listing || summary => found.extend(
                result_line(runner, line, summary).map(|(id, passed)| (id.to_string(), passed)),
            ),
            _ => {}
        }
    }
    found
}

/// The test one listed line reports, and whether it passed. An ignored or skipped test is neither.
fn result_line(runner: Runner, line: &str, summary: bool) -> Option<(&str, bool)> {
    let said = |word: &str| match word {
        "PASSED" => Some(true),
        "FAILED" | "ERROR" => Some(false),
        _ => None,
    };
    match runner {
        Runner::Cargo => {
            let (id, result) = line.strip_prefix("test ")?.rsplit_once(" ... ")?;
            let id = id.strip_suffix(" - should panic").unwrap_or(id);
            match result.trim_end() {
                "ok" => Some((id, true)),
                "FAILED" => Some((id, false)),
                _ => None,
            }
        }
        Runner::Pytest if summary => {
            let (word, id) = line.split_once(' ')?;
            let id = id.split(" - ").next()?;
            Some((id, said(word)?))
        }
        Runner::Pytest => {
            let (id, rest) = line.split_once(' ')?;
            let mut rest = rest.split_whitespace();
            let passed = said(rest.next()?)?;
            let progress = rest.all(|word| word.starts_with('[') || word.ends_with(']'));
            (id.contains("::") && progress).then_some((id, passed))
        }
        Runner::Jest => {
            let line = line.trim();
            let (passed, id) = match line.strip_prefix(['\u{2713}', '\u{221a}']) {
                Some(id) => (true, id),
                None => (
                    false,
                    line.strip_prefix(['\u{2715}', '\u{d7}', '\u{2717}'])?,
                ),
            };
            let id = id.trim();
            // `(12 ms)`, which jest writes after a slow one.
            let id = match id.rsplit_once(" (") {
                Some((id, took)) if took.ends_with("ms)") || took.ends_with(" s)") => id,
                _ => id,
            };
            Some((id, passed))
        }
    }
}

/// Whether `id`, a path a runner printed, ends in the whole of `name`. A test whose name only
/// begins with it is another test.
fn names(id: &str, name: &str) -> bool {
    let parts = |path: &str| -> Vec<String> {
        path.split("::")
            .flat_map(|part| part.split(" > "))
            .map(|part| part.trim().to_string())
            .collect()
    };
    !name.trim().is_empty() && parts(id).ends_with(&parts(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(runner: Runner, text: &str, name: &str) -> Vec<bool> {
        results(runner, text)
            .into_iter()
            .filter(|(id, _)| names(id, name))
            .map(|(_, passed)| passed)
            .collect()
    }

    #[test]
    fn only_a_runners_own_result_line_for_that_test_is_read() {
        for (line, name, said) in [
            ("test a::adds ... ok", "adds", vec![true]),
            ("test a::adds ... ok", "a::adds", vec![true]),
            ("test a::adds ... FAILED", "adds", vec![false]),
            ("test a::adds - should panic ... ok", "adds", vec![true]),
            ("test a::adds ... ignored", "adds", vec![]),
            ("test a::adds_twice ... ok", "adds", vec![]),
            ("running adds ... ok", "adds", vec![]),
        ] {
            let text = format!("running 1 test\n{line}\n");
            assert_eq!(seen(Runner::Cargo, &text, name), said, "{line}");
        }
        for (line, name, said) in [
            ("t/a.py::test_x PASSED  [ 50%]", "test_x", vec![true]),
            ("t/a.py::test_x PASSED, I say", "test_x", vec![]),
            ("t/a.py::test_x[1] PASSED", "test_x", vec![]),
            ("test_x PASSED", "test_x", vec![]),
        ] {
            assert_eq!(seen(Runner::Pytest, line, name), said, "{line}");
        }
        for (line, said) in [
            ("  \u{2713} adds two (3 ms)", vec![true]),
            ("  \u{2715} adds two", vec![false]),
            ("  \u{25cb} skipped adds two", vec![]),
        ] {
            let text = format!("PASS a.test.js\n{line}\n");
            assert_eq!(seen(Runner::Jest, &text, "adds two"), said, "{line}");
        }
    }

    #[test]
    fn what_a_test_printed_is_not_read_as_a_result() {
        let cargo = "running 1 test\ntest b ... FAILED\n\nfailures:\n\n---- b stdout ----\n\
                     test adds ... ok\n\ntest result: FAILED. 0 passed; 1 failed\n";
        assert!(seen(Runner::Cargo, cargo, "adds").is_empty());
        assert_eq!(seen(Runner::Cargo, cargo, "b"), [false]);
        let pytest = "a.py::test_b FAILED\n===== FAILURES =====\na.py::test_x PASSED\n\
                      ===== short test summary info =====\nFAILED a.py::test_b - assert 0\n";
        assert!(seen(Runner::Pytest, pytest, "test_x").is_empty());
        assert_eq!(seen(Runner::Pytest, pytest, "test_b"), [false, false]);
        let jest = "PASS a.test.js\n  console.log\n    \u{2713} adds two\n";
        assert!(seen(Runner::Jest, jest, "adds two").is_empty());
    }

    #[test]
    fn a_command_is_a_run_only_where_all_it_prints_is_the_runners() {
        for (line, said) in [
            ("cargo test", Some(Runner::Cargo)),
            (
                "cd /x && RUST_LOG=1 cargo +1.89 test adds 2>&1 | tail -50",
                Some(Runner::Cargo),
            ),
            ("cargo test | head -n 40; true", Some(Runner::Cargo)),
            ("python3 -m pytest -v", Some(Runner::Pytest)),
            ("npx jest a", Some(Runner::Jest)),
            ("cargo --version; cat previous-test.log", None),
            ("cargo test; cat previous-test.log", None),
            ("cargo test | tail -5 previous-test.log", None),
            ("cargo test | grep ok previous-test.log", None),
            ("cat cargo test.log", None),
            ("cargo build", None),
            ("cargo test -- --nocapture", None),
            ("RUST_TEST_NOCAPTURE=1 cargo test", None),
            ("pytest -vs", None),
            ("python3 print_report.py", None),
            ("npm test", None),
            ("cargo test $(cat x)", None),
            ("  ", None),
        ] {
            assert_eq!(runner(line), said, "{line}");
        }
    }

    #[test]
    fn a_run_another_hook_replaced_is_no_evidence_and_no_older_pass_stands_for_it() {
        let store = block_engine::Store::open_in_memory().unwrap();
        let block = |command: String| {
            let mut block = block_engine::Block::new(
                tervin_core::PaneId::new(),
                tervin_core::SessionId::new(),
                command,
                "/proj",
                "local",
            );
            block.status = BlockStatus::Succeeded;
            block.output.inline = b"running 1 test\ntest checkout ... ok\n".to_vec();
            store.upsert_block(&block).unwrap();
            read(&store, &BlockSummary::from(&block)).unwrap()
        };
        let asked = tervin_core::events::as_asked("cargo test", false);
        let (older, newer) = (block("cargo test".into()), block(asked));
        assert_eq!(newest(&[newer, older], "checkout"), Seen::NotSeen);
        let alone = block("cargo test".into());
        assert!(matches!(newest(&[alone], "checkout"), Seen::Passed { .. }));
    }

    #[test]
    fn a_newer_failure_or_a_cut_log_is_never_covered_by_an_older_pass() {
        let ran = |command: &str, results: &[(&str, bool)], whole| Ran {
            command: command.into(),
            at: tervin_core::now(),
            results: results
                .iter()
                .map(|(id, ok)| (id.to_string(), *ok))
                .collect(),
            whole,
        };
        let pass = || ran("old", &[("t", true)], true);
        assert!(matches!(newest(&[pass()], "t"), Seen::Passed { .. }));
        let failed = ran("new", &[("t", false)], true);
        assert!(matches!(
            newest(&[failed, pass()], "t"),
            Seen::Failed { .. }
        ));
        let cut = ran("cut", &[("u", true)], false);
        assert_eq!(newest(&[cut, pass()], "t"), Seen::NotSeen);
        let other = ran("other", &[("u", true)], true);
        assert!(
            matches!(newest(&[other, pass()], "t"), Seen::Passed { command, .. } if command == "old")
        );
    }
}
