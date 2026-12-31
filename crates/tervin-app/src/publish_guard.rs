//! publish-guard's scan of what a publish or a commit would carry off this machine, before
//! Rules decides the action (spec 026 US1; the owner, 2026-12-10: at commit and at push).
//!
//! The plugin is a separate program, run as its Claude Code hook would be: the PreToolUse
//! JSON on standard input, its answer on standard output. Tervin only turns its refusal into
//! a refusal; a clean scan approves nothing, and the rules still decide.

use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use tervin_core::binaries;

/// The plugin's own budget for one check, and Tervin's where no hold is shorter.
pub const BUDGET: Duration = Duration::from_secs(90);

/// A refusal when the check cannot finish in the time the call can be held, in the words the
/// plugin uses past its own budget.
pub const PAST_BUDGET: &str = "publish-guard could not finish checking what this would \
     publish in the time the call can be held, so it is blocked. Push from a terminal \
     instead, where the git hooks have no time limit.";

/// A refusal when the plugin's answer could not be read: it fails closed, and so does Tervin.
pub const UNREADABLE: &str = "publish-guard did not give an answer Tervin could read while \
     checking what this would publish, so it is blocked.";

/// A refusal when the plugin is installed and `node`, which runs it, is not found.
pub const NO_NODE: &str = "publish-guard is installed, and Tervin could not find `node` to run \
     it, so what this would publish was not checked and it is blocked.";

/// The plugin, and the `node` that runs it.
pub struct Guard {
    /// Empty where it was not found, which refuses every check.
    pub node: PathBuf,
    pub script: PathBuf,
    /// Added to the child's environment; empty but in tests, which name a config with it.
    pub env: Vec<(String, String)>,
}

/// Why an action is refused, and who refused it: the plugin, or Tervin when the check did not
/// finish.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    pub reason: String,
    pub authority: String,
}

impl Guard {
    /// The plugin where its README has a person link it, on PATH; `None` when it is not there,
    /// and then nothing is scanned and nothing says it was. A PATH that could not be read is
    /// taken as no plugin, or every push would be refused on a machine without one.
    /// shortcut: PATH only; the Claude host's plugin list (spec 004 US3) would also find an
    /// install that was never linked, once that list is read.
    pub fn locate() -> Option<Self> {
        let script = binaries::locate("publish-guard").path()?.to_path_buf();
        let node = binaries::locate("node")
            .path()
            .map(Path::to_path_buf)
            .unwrap_or_default();
        Some(Self {
            node,
            script,
            env: Vec::new(),
        })
    }

    /// The audit row's `authority` for the plugin's refusal: its name and its manifest's version.
    pub fn authority(&self) -> String {
        let version = std::fs::canonicalize(&self.script).ok().and_then(|script| {
            let manifest = script
                .parent()?
                .parent()?
                .join(".claude-plugin/plugin.json");
            let manifest: serde_json::Value =
                serde_json::from_slice(&std::fs::read(manifest).ok()?).ok()?;
            manifest["version"].as_str().map(str::to_string)
        });
        match version {
            Some(version) => format!("publish-guard {version}"),
            None => "publish-guard".to_string(),
        }
    }

    /// The refusal of `tool_name` called with `tool_input` in `cwd`, or the plugin's own notice
    /// where it refused nothing and gave one: that it has no config, and so checked nothing. `None`
    /// does not say the text is clean: the plugin is as silent about an owner it does not protect.
    /// Past `budget`, or with no answer it can read, Tervin refuses.
    pub fn check(
        &self,
        tool_name: &str,
        tool_input: &serde_json::Value,
        cwd: &str,
        budget: Duration,
    ) -> Result<Option<String>, Refusal> {
        let unfinished = |reason: &str| {
            Err(Refusal {
                reason: reason.to_string(),
                authority: "tervin".to_string(),
            })
        };
        if self.node.as_os_str().is_empty() {
            return unfinished(NO_NODE);
        }
        // Half the budget each for the run and for a pipe a descendant may hold after it
        // (`run_bounded`'s second wait), and the plugin stops in its own words before either.
        let limit = budget / 2;
        let own = limit.saturating_sub(Duration::from_millis(500));
        if own < Duration::from_millis(250) {
            return unfinished(PAST_BUDGET);
        }
        let payload = serde_json::json!({
            "hook_event_name": "PreToolUse",
            "tool_name": tool_name,
            "tool_input": tool_input,
            "cwd": cwd,
        })
        .to_string();
        let Ok((reader, mut writer)) = std::io::pipe() else {
            return unfinished(UNREADABLE);
        };
        let mut command = std::process::Command::new(&self.node);
        command
            .arg(&self.script)
            .args(["hook", "claude"])
            .env("PUBLISH_GUARD_HOOK_BUDGET_MS", own.as_millis().to_string())
            .envs(self.env.iter().map(|(k, v)| (k, v)))
            .stdin(reader);
        // Not joined: a descendant holding the pipe unread would hold the caller past its budget.
        std::thread::spawn(move || {
            let _ = writer.write_all(payload.as_bytes());
        });
        let ran = binaries::run_bounded(&mut command, limit, 1 << 20);
        match ran {
            Err(binaries::RunFailure::TimedOut) => unfinished(PAST_BUDGET),
            Err(_) => unfinished(UNREADABLE),
            Ok((status, stdout)) => match answer(status.success(), &stdout) {
                Answer::Denied(reason) => Err(Refusal {
                    reason,
                    authority: self.authority(),
                }),
                Answer::Unreadable => unfinished(UNREADABLE),
                Answer::Passed(notice) => Ok(notice),
            },
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Answer {
    Denied(String),
    Unreadable,
    /// Nothing refused, with the plugin's `systemMessage` where it gave one.
    Passed(Option<String>),
}

/// The plugin's answer: a deny with its reason; a notice or nothing, from a run that exited 0,
/// is no refusal. Its exit code is not its verdict, but a run that failed and denied nothing
/// checked nothing.
fn answer(succeeded: bool, stdout: &[u8]) -> Answer {
    let text = String::from_utf8_lossy(stdout);
    let parsed: Option<serde_json::Value> = serde_json::from_str(text.trim()).ok();
    if let Some(output) = parsed.as_ref().map(|a| &a["hookSpecificOutput"]) {
        if output["permissionDecision"] == "deny" {
            return match output["permissionDecisionReason"].as_str() {
                Some(reason) => Answer::Denied(reason.to_string()),
                None => Answer::Unreadable,
            };
        }
    }
    let notice = parsed.as_ref().and_then(|a| a.get("systemMessage"));
    if succeeded && (text.trim().is_empty() || notice.is_some()) {
        let said = notice.and_then(|n| n.as_str()).map(str::trim);
        Answer::Passed(said.filter(|n| !n.is_empty()).map(str::to_string))
    } else {
        Answer::Unreadable
    }
}

/// Whether `line` is scanned: what some reading of it publishes or commits with git. Text that
/// only names `git push`, as `grep 'git push'` does, is neither.
pub fn scans(line: &str) -> bool {
    rules_engine::publishes_or_commits(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_deny_is_refused_with_its_reason_and_a_notice_or_nothing_is_not() {
        let deny = br#"{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"private term #1: \u2588\u2588\u2588"}}"#;
        let denied = Answer::Denied("private term #1: \u{2588}\u{2588}\u{2588}".to_string());
        assert_eq!(answer(true, deny), denied);
        assert_eq!(answer(false, deny), denied);
        assert_eq!(answer(true, b""), Answer::Passed(None));
        assert_eq!(
            answer(true, b"{\"systemMessage\":\"no config\"}\n"),
            Answer::Passed(Some("no config".to_string()))
        );
        for (ok, out) in [(false, &b""[..]), (true, b"allow"), (true, b"{}")] {
            assert_eq!(answer(ok, out), Answer::Unreadable, "{out:?}");
        }
    }

    #[test]
    fn a_check_that_did_not_finish_is_tervins_refusal_and_not_the_plugins() {
        // Review of this change, finding 11.
        let guard = |node: &str| Guard {
            node: node.into(),
            script: "/nonexistent/publish-guard".into(),
            env: Vec::new(),
        };
        let input = serde_json::json!({ "command": "git push" });
        let short = guard("/bin/sh").check("Bash", &input, "/tmp", Duration::from_millis(1400));
        let no_node = guard("").check("Bash", &input, "/tmp", BUDGET);
        for (refused, reason) in [(short, PAST_BUDGET), (no_node, NO_NODE)] {
            let refused = refused.expect_err("refused");
            assert_eq!(refused.reason, reason);
            assert_eq!(refused.authority, "tervin");
        }
    }
}
