//! The choices an argument takes from a command (#984).
//!
//! A workflow arrives with `git clone`, so the command is another person's until somebody has read
//! it. [`offer`] says what would run, where, and what Tervin Rules makes of it, and runs nothing.
//! [`run`] is the press: it is handed the command and the folder that were shown and runs neither
//! any other command nor in any other folder.
//!
//! What the command prints is untrusted text on its way into a command line. A line that is not
//! one plain line a person can see whole is left out and counted, never repaired: a repaired line
//! would be a value nothing printed.

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

use block_engine::{workflow, Document, Store, WorkflowParameter};
use rules_engine::{ActionContext, RulesEngine};
use serde::{Deserialize, Serialize};
use shell_integration::ShellAliases;
use tauri::State;
use tervin_core::binaries::{self, RunFailure};

use crate::commands::{
    blocking, line_place, preview_line, require_enabled, workflow_in, CommandError, Result,
};
use crate::state::AppState;

/// How long the command has. Somebody is looking at an empty list for all of it, and one that
/// asks a server answers well inside this or is not a list to wait for.
const LIMIT: Duration = Duration::from_secs(10);

/// How much it may print: [`workflow::MAX_CHOICES`] lines of 128 bytes. Past it nothing is
/// offered, because a list cut in the middle of a name offers a name that is not there.
const MOST_PRINTED: u64 = 64 * 1024;

/// Where the argument is written.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Source {
    /// A handle from the workflow listing.
    Workflow { path: String },
    /// A saved prompt, by its name.
    Prompt { name: String },
}

/// What a press would run, for the person to read before it.
#[derive(Debug, Serialize)]
pub struct Offer {
    pub command: String,
    pub cwd: String,
    /// Whether Tervin Rules allows it. A command it would ask about is not run from here: the
    /// approval sheet is the one place that question is answered.
    pub allowed: bool,
    pub reason: String,
}

/// The lines a command printed, as values.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Choices {
    pub choices: Vec<String>,
    /// Lines that hold a character nobody would see, or are too long to be a value.
    pub left_out: usize,
    /// True when there were more than [`workflow::MAX_CHOICES`].
    pub truncated: bool,
}

/// The command `argument` of `source` names, read again from the file, which for a project's
/// workflow has to be one its person enabled as it is now.
fn command_of(
    store: &Store,
    root: &Path,
    prompts: &Path,
    source: &Source,
    argument: &str,
) -> Result<String> {
    let parameters: Vec<WorkflowParameter> = match source {
        Source::Workflow { path } => {
            let found = block_engine::workspace_dir::discover(root);
            require_enabled(store, root, &found.digest)?;
            match &workflow_in(&found, path)?.document {
                Document::Workflow(w) => w.parameters.clone(),
                _ => Vec::new(),
            }
        }
        Source::Prompt { name } => crate::saved_prompts::parameters_of(prompts, name)?,
    };
    parameters
        .into_iter()
        .find(|p| p.name == argument)
        .and_then(|p| p.choices_command)
        .ok_or_else(|| {
            CommandError::new(
                "no_choices_command",
                format!("`{argument}` has no command that lists its choices any more."),
            )
        })
}

/// What Tervin Rules says of the line as `/bin/sh` will run it: without the person's aliases,
/// which that shell does not have, so a line one of them makes harmless is not read as harmless.
fn judge(rules: &RulesEngine, command: &str, ctx: &ActionContext) -> (bool, String) {
    // Its own guard reads what would be published, and is asked only on the way to a pane.
    if crate::publish_guard::scans(command) {
        return (
            false,
            "It commits or publishes, which listing choices never needs.".to_string(),
        );
    }
    let said = preview_line(rules, &ShellAliases::default(), command, ctx);
    (said.decision == "allow", said.reason)
}

pub fn offer(
    store: &Store,
    rules: &RulesEngine,
    ctx: &ActionContext,
    prompts: &Path,
    source: &Source,
    argument: &str,
) -> Result<Offer> {
    let command = command_of(store, Path::new(&ctx.cwd), prompts, source, argument)?;
    let (allowed, reason) = judge(rules, &command, ctx);
    Ok(Offer {
        command,
        cwd: ctx.cwd.clone(),
        allowed,
        reason,
    })
}

/// Run the command that was shown, in the folder that was shown, and answer with its lines.
#[allow(
    clippy::too_many_arguments,
    reason = "what an offer reads, and the two things it showed"
)]
pub fn run(
    store: &Store,
    rules: &RulesEngine,
    ctx: &ActionContext,
    prompts: &Path,
    source: &Source,
    argument: &str,
    command: &str,
    cwd: &str,
) -> Result<Choices> {
    let now = offer(store, rules, ctx, prompts, source, argument)?;
    if now.command != command || now.cwd != cwd {
        return Err(CommandError::new(
            "choices_changed",
            "The command or its folder is not the one that was shown any more, so nothing ran. \
             Read it again.",
        ));
    }
    store
        .append_audit(
            None,
            &ctx.actor,
            command,
            "decided",
            Some(if now.allowed { "allowed" } else { "denied" }),
            Some("tervin"),
            None,
            None,
            Some(&format!("lists choices for {argument}: {}", now.reason)),
        )
        .map_err(|e| {
            CommandError::new(
                "not_recorded",
                format!("Nothing ran, because the audit log could not be written: {e}"),
            )
        })?;
    if !now.allowed {
        return Err(CommandError::new(
            "choices_refused",
            format!(
                "Tervin Rules did not allow it, so nothing ran. {}",
                now.reason
            ),
        ));
    }
    lines_of(command, Path::new(cwd), LIMIT, MOST_PRINTED)
}

fn lines_of(command: &str, cwd: &Path, limit: Duration, most: u64) -> Result<Choices> {
    let failed = |why: String| CommandError::new("choices_failed", why);
    let mut child = Command::new("/bin/sh");
    child
        .arg("-c")
        .arg(command)
        .current_dir(cwd)
        .stdin(Stdio::null());
    // Absolute ones only: a relative entry is a directory of the checkout's own here.
    let dirs = binaries::search_dirs();
    if let Ok(path) = std::env::join_paths(dirs.iter().filter(|dir| dir.is_absolute())) {
        child.env("PATH", path);
    }
    let (status, out, err) =
        binaries::run_bounded_whole_within(&mut child, limit, most).map_err(|failure| {
            failed(match failure {
                RunFailure::NotStarted(why) => format!("The command could not be started: {why}"),
                RunFailure::TimedOut => format!(
                    "The command was stopped: it had not finished after {} seconds.",
                    limit.as_secs()
                ),
                RunFailure::Overflow { limit } => format!(
                    "The command was stopped: it printed more than {} KiB, so none of it is \
                     offered.",
                    limit / 1024
                ),
            })
        })?;
    if !status.success() {
        let ended = match status.code() {
            Some(code) => format!("The command ended with exit {code}"),
            None => "The command was ended by a signal".to_string(),
        };
        // Its own words only where they are one plain line, as a choice is.
        let said = String::from_utf8_lossy(&err);
        return Err(failed(match said.lines().find_map(workflow::choice) {
            Some(line) => format!("{ended}: {line}"),
            None => format!("{ended}."),
        }));
    }
    Ok(choices_in(&String::from_utf8_lossy(&out)))
}

fn choices_in(printed: &str) -> Choices {
    let mut found = Choices {
        choices: Vec::new(),
        left_out: 0,
        truncated: false,
    };
    // At `\n`, or the `\r\n` some programs end a line with. A `\r` anywhere else leaves the line out.
    for line in printed
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line).trim_matches(' '))
    {
        if line.is_empty() || found.choices.iter().any(|c| c == line) {
            continue;
        }
        // What was not UTF-8 is not the name that was printed.
        match workflow::choice(line).filter(|l| !l.contains('\u{FFFD}')) {
            None => found.left_out += 1,
            Some(_) if found.choices.len() == workflow::MAX_CHOICES => {
                found.truncated = true;
                break;
            }
            Some(line) => found.choices.push(line.to_string()),
        }
    }
    found
}

/// The person, in the open project: where a workflow's own lines are read from.
fn asking(state: &AppState) -> Result<ActionContext> {
    let (_, ground) = line_place(state, None, None)?;
    let mut ctx = ActionContext::user(ground.cwd.clone());
    ctx.ground = ground;
    Ok(ctx)
}

/// What a press would run to fill `argument`'s list. Runs nothing.
#[tauri::command]
pub async fn argument_choices_offer(
    state: State<'_, std::sync::Arc<AppState>>,
    source: Source,
    argument: String,
) -> Result<Offer> {
    let state = state.inner().clone();
    blocking(move || {
        offer(
            &state.store,
            &state.rules,
            &asking(&state)?,
            &crate::saved_prompts::path(),
            &source,
            &argument,
        )
    })
    .await
}

/// The press: run what [`argument_choices_offer`] showed, and only that.
#[tauri::command]
pub async fn argument_choices_run(
    state: State<'_, std::sync::Arc<AppState>>,
    source: Source,
    argument: String,
    command: String,
    cwd: String,
) -> Result<Choices> {
    let state = state.inner().clone();
    blocking(move || {
        run(
            &state.store,
            &state.rules,
            &asking(&state)?,
            &crate::saved_prompts::path(),
            &source,
            &argument,
            &command,
            &cwd,
        )
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use rules_engine::{Effect, Pattern, PolicyRule};

    struct Bench {
        dir: tempfile::TempDir,
        store: Store,
        rules: RulesEngine,
    }

    impl Bench {
        /// A project whose one workflow fills `b` from `command`.
        fn new(command: &str) -> Self {
            let bench = Self {
                dir: tempfile::tempdir().unwrap(),
                store: Store::open_in_memory().unwrap(),
                rules: RulesEngine::new(),
            };
            bench.write(command);
            bench
        }

        fn root(&self) -> std::path::PathBuf {
            self.dir.path().canonicalize().unwrap()
        }

        fn write(&self, command: &str) {
            let dir = self.root().join(".tervin/workflows");
            std::fs::create_dir_all(&dir).unwrap();
            let file = format!(
                "name: Switch\ncommand: git switch {{{{b}}}}\narguments:\n  - name: b\n    choices_command: {}\n",
                serde_json::to_string(command).unwrap()
            );
            std::fs::write(dir.join("switch.yaml"), file).unwrap();
        }

        fn enable(&self) {
            let digest = block_engine::workspace_dir::discover(&self.root()).digest;
            crate::state::record_consent(&self.store, &self.root(), &digest).unwrap();
        }

        fn offer(&self) -> Result<Offer> {
            offer(
                &self.store,
                &self.rules,
                &self.ctx(),
                Path::new("/none"),
                &source(),
                "b",
            )
        }

        fn run(&self, command: &str, cwd: &str) -> Result<Choices> {
            let ctx = self.ctx();
            run(
                &self.store,
                &self.rules,
                &ctx,
                Path::new("/none"),
                &source(),
                "b",
                command,
                cwd,
            )
        }

        fn ctx(&self) -> ActionContext {
            ActionContext::user(self.root().display().to_string())
        }
    }

    fn source() -> Source {
        Source::Workflow {
            path: "workflows/switch.yaml".into(),
        }
    }

    #[test]
    fn a_command_from_a_clone_runs_only_once_enabled_shown_and_pressed() {
        let bench = Bench::new("touch ran; printf 'main\\nfeature\\n'");
        assert_eq!(bench.offer().unwrap_err().code, "workspace_not_enabled");
        bench.enable();
        // One the rules would allow: `touch` is not what is under test.
        bench.rules.add_rule(PolicyRule::new(
            "lists",
            Pattern::Regex {
                pattern: "^(touch|printf)".into(),
            },
            Effect::Allow,
        ));
        let shown = bench.offer().unwrap();
        assert!(shown.allowed, "{}", shown.reason);
        assert_eq!(shown.cwd, bench.root().display().to_string());
        assert!(!bench.root().join("ran").exists(), "the offer ran it");

        let filled = bench.run(&shown.command, &shown.cwd).unwrap();
        assert_eq!(filled.choices, ["main", "feature"]);
        assert!(bench.root().join("ran").exists());
        let row = &bench.store.recent_audit(10).unwrap()[0];
        assert_eq!(row.action, shown.command);
        assert_eq!(row.decision.as_deref(), Some("allowed"));
    }

    #[test]
    fn a_press_runs_nothing_but_the_command_and_folder_it_was_shown() {
        let bench = Bench::new("echo one");
        bench.enable();
        let shown = bench.offer().unwrap();
        assert_eq!(
            bench.run("touch ran", &shown.cwd).unwrap_err().code,
            "choices_changed"
        );
        assert_eq!(
            bench.run(&shown.command, "/").unwrap_err().code,
            "choices_changed"
        );
        // Rewritten by a pull since it was shown: the project's answer is stale.
        bench.write("touch ran");
        let refused = bench.run(&shown.command, &shown.cwd).unwrap_err();
        assert_eq!(refused.code, "workspace_not_enabled");
        bench.enable();
        let refused = bench.run(&shown.command, &shown.cwd).unwrap_err();
        assert_eq!(refused.code, "choices_changed");
        assert!(!bench.root().join("ran").exists());
    }

    #[test]
    fn what_the_rules_hold_back_is_not_run_by_this_press() {
        for command in ["rm -rf build", "git push origin main", "sudo ls"] {
            let bench = Bench::new(command);
            std::fs::create_dir(bench.root().join("build")).unwrap();
            bench.enable();
            let shown = bench.offer().unwrap();
            assert!(!shown.allowed, "{command}");
            assert_eq!(
                bench.run(&shown.command, &shown.cwd).unwrap_err().code,
                "choices_refused",
                "{command}"
            );
            assert!(bench.root().join("build").exists());
        }
        // The ones people write lists with are not held.
        for command in [
            "git branch --list | cut -c3-",
            "jq -r '.scripts | keys[]' package.json",
            "ls environments",
            "kubectl get namespaces -o name",
            "docker ps --format '{{.Names}}' | sort",
        ] {
            let (allowed, why) = judge(&RulesEngine::new(), command, &ActionContext::user("/tmp"));
            assert!(allowed, "{command}: {why}");
        }
    }

    #[test]
    fn a_line_that_hides_something_is_left_out_and_counted() {
        let found = choices_in(
            "main\n\n  main\r\na\rb\n\u{1b}[31mred\n\u{202e}x\n\u{2028}y\nz\t\ny z\n-rf\nx; rm y\nb\u{FFFD}\n",
        );
        // What can be seen is offered as it is: the window names a flag and a shell character.
        assert_eq!(found.choices, ["main", "y z", "-rf", "x; rm y"]);
        assert_eq!(found.left_out, 6);
        let many: String = (0..600).map(|n| format!("{n}\n")).collect();
        let found = choices_in(&many);
        assert_eq!((found.choices.len(), found.truncated), (500, true));
    }

    #[test]
    fn a_command_without_end_is_stopped_with_what_it_started() {
        let dir = tempfile::tempdir().unwrap();
        let short = Duration::from_millis(700);
        let slow = "(sleep 2; touch late) & sleep 30";
        let why = lines_of(slow, dir.path(), short, 1024).unwrap_err().message;
        assert!(why.contains("not finished"), "{why}");
        let why = lines_of("yes", dir.path(), LIMIT, 1024)
            .unwrap_err()
            .message;
        assert!(why.contains("printed more"), "{why}");
        // The shell has gone and what it left behind holds the pipe, or holds nothing.
        let left = "(sleep 2; touch late) & echo main";
        assert!(lines_of(left, dir.path(), short, 1024).is_err());
        let quiet = "(sleep 2; touch late) >/dev/null 2>&1 & echo main";
        let found = lines_of(quiet, dir.path(), LIMIT, 1024).unwrap();
        assert_eq!(found.choices, ["main"]);
        std::thread::sleep(Duration::from_secs(3));
        assert!(!dir.path().join("late").exists());
        let why = lines_of("echo no such >&2; exit 3", dir.path(), LIMIT, 1024)
            .unwrap_err()
            .message;
        assert_eq!(why, "The command ended with exit 3: no such");
    }
}
