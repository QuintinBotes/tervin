//! What Tervin saw of the test a criterion names, in the output of one lane's own commands (spec
//! 031 T028).
//!
//! Read from the Blocks on every ask and stored nowhere: a criterion is deleted and written again
//! by a save, and a Block is pruned, so a kept answer would outlive what it was about. What is
//! looked for is the runner's own result line for that one test. A command that only names the test
//! is not evidence that it ran, and a passing summary is not evidence that it was among them.
//!
//! Nothing here says a criterion is met. That stays a person's.

use super::test_blocks;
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
    /// It names a test, and no result line of that test was found.
    NotSeen,
    /// It names no test, so there is nothing to look for.
    NoTest,
}

/// `text` is the output of one of the Blocks, read only for a criterion that names a test.
pub fn of_lane(
    store: &block_engine::Store,
    thread: &ThreadId,
    criteria: &[Criterion],
) -> Vec<CriterionSeen> {
    let runs: Vec<(BlockSummary, String)> = match criteria.iter().any(|c| c.test_name.is_some()) {
        true => test_blocks(store, thread)
            .into_iter()
            .filter(is_a_run)
            .filter_map(|summary| {
                let block = store.get_block(&summary.id).ok().flatten()?;
                let text = block_engine::parse::strip_ansi(&block.output.inline_text());
                Some((summary, text))
            })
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

/// The newest Block that reports the test decides, and any failure in it is a failure: two
/// targets can hold a test of one name.
fn newest(runs: &[(BlockSummary, String)], name: &str) -> Seen {
    for (block, text) in runs {
        let Some(runner) = block.tests.as_ref().map(|tests| tests.runner.as_str()) else {
            continue;
        };
        let mut results = text
            .lines()
            .filter_map(|line| result_line(runner, line))
            .filter(|(id, _)| names(id, name))
            .map(|(_, passed)| passed)
            .peekable();
        if results.peek().is_none() {
            continue;
        }
        let (command, at) = (block.command.clone(), block.started_at);
        return match results.all(|passed| passed) {
            true => Seen::Passed { command, at },
            false => Seen::Failed { command, at },
        };
    }
    Seen::NotSeen
}

/// Whether the command ran the runner whose summary it printed, and ended by itself. Printing a
/// saved log gives the same lines and ran nothing.
// shortcut: a runner behind `make` or a script of the project's is not recognised, so its tests
// are "not seen"; read the project's own check commands if that is what lanes are seen to use.
fn is_a_run(block: &BlockSummary) -> bool {
    let programs: &[&str] = match block.tests.as_ref().map(|tests| tests.runner.as_str()) {
        Some("cargo") => &["cargo"],
        Some("jest") => &["jest", "npm", "pnpm", "yarn", "npx", "bun"],
        Some("pytest") => &["pytest", "python", "python3", "tox", "uv"],
        _ => return false,
    };
    matches!(block.status, BlockStatus::Succeeded | BlockStatus::Failed)
        && block
            .command
            .split(['&', '|', ';', '\n', '(', ')'])
            .filter_map(program)
            .any(|word| programs.contains(&word))
}

/// The program one simple command runs, past the variables set for it.
fn program(command: &str) -> Option<&str> {
    let word = command
        .split_whitespace()
        .find(|word| !word.contains('=') && *word != "env")?;
    word.rsplit('/').next()
}

/// The test a runner's line reports, and whether it passed. An ignored or skipped test is neither.
fn result_line<'a>(runner: &str, line: &'a str) -> Option<(&'a str, bool)> {
    match runner {
        "cargo" => {
            let (id, result) = line.trim().strip_prefix("test ")?.rsplit_once(" ... ")?;
            let id = id.strip_suffix(" - should panic").unwrap_or(id);
            match result {
                "ok" => Some((id, true)),
                "FAILED" => Some((id, false)),
                _ => None,
            }
        }
        "pytest" => {
            let mut words = line.split_whitespace();
            match (words.next()?, words.next()?) {
                ("FAILED" | "ERROR", id) => Some((id, false)),
                (id, "PASSED") => Some((id, true)),
                (id, "FAILED" | "ERROR") => Some((id, false)),
                _ => None,
            }
        }
        "jest" => {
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
        _ => None,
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

    #[test]
    fn only_a_runners_own_result_line_for_that_test_is_read() {
        for (runner, line, name, said) in [
            ("cargo", "test a::adds ... ok", "adds", Some(true)),
            ("cargo", "test a::adds ... ok", "a::adds", Some(true)),
            ("cargo", "test a::adds ... FAILED", "adds", Some(false)),
            (
                "cargo",
                "test a::adds - should panic ... ok",
                "adds",
                Some(true),
            ),
            ("cargo", "test a::adds ... ignored", "adds", None),
            ("cargo", "test a::adds_twice ... ok", "adds", None),
            ("cargo", "running adds ... ok", "adds", None),
            (
                "pytest",
                "t/test_a.py::test_x PASSED  [ 50%]",
                "test_x",
                Some(true),
            ),
            (
                "pytest",
                "FAILED t/test_a.py::test_x - assert 1",
                "test_x",
                Some(false),
            ),
            ("pytest", "t/test_a.py::test_x[1] PASSED", "test_x", None),
            ("jest", "  \u{2713} adds two (3 ms)", "adds two", Some(true)),
            ("jest", "  \u{2715} adds two", "adds two", Some(false)),
            ("jest", "  \u{25cb} skipped adds two", "adds two", None),
        ] {
            let read = result_line(runner, line)
                .filter(|(id, _)| names(id, name))
                .map(|(_, passed)| passed);
            assert_eq!(read, said, "{line}");
        }
    }

    #[test]
    fn the_program_is_what_a_command_runs_and_not_a_word_in_it() {
        assert_eq!(program(" RUST_LOG=1 /x/cargo test"), Some("cargo"));
        assert_eq!(program("cat cargo test.log"), Some("cat"));
        assert_eq!(program("  "), None);
    }
}
