//! publish-guard's scan of what a publish or a commit would carry off this machine, before
//! Rules decides the action (spec 026 US1; the owner, 2026-12-10: at commit and at push).
//!
//! The plugin is a separate program, run as its Claude Code hook would be: the PreToolUse
//! JSON on standard input, its answer on standard output. Tervin only turns its refusal into
//! a refusal; a clean scan approves nothing, and the rules still decide.

use std::io::Write as _;
use std::path::PathBuf;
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

/// The plugin, and the `node` that runs it.
pub struct Guard {
    pub node: PathBuf,
    pub script: PathBuf,
    /// Added to the child's environment; empty but in tests, which name a config with it.
    pub env: Vec<(String, String)>,
}

impl Guard {
    /// The plugin where its README has a person link it, on PATH; `None` when it is not there,
    /// and then nothing is scanned and nothing says it was.
    /// shortcut: PATH only; the Claude host's plugin list (spec 004 US3) would also find an
    /// install that was never linked, once that list is read.
    pub fn locate() -> Option<Self> {
        let script = binaries::locate("publish-guard").path()?.to_path_buf();
        let node = binaries::locate("node").path()?.to_path_buf();
        Some(Self {
            node,
            script,
            env: Vec::new(),
        })
    }

    /// The audit row's `authority` for a refusal: the plugin and the version its manifest says.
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

    /// The plugin's refusal of `tool_name` called with `tool_input` in `cwd`, or `None` where it
    /// has none. Past `budget`, or with no answer it can read, it refuses.
    pub fn check(
        &self,
        tool_name: &str,
        tool_input: &serde_json::Value,
        cwd: &str,
        budget: Duration,
    ) -> Option<String> {
        // Under a second, the plugin could not load before the hold ends (spec 026, edge cases).
        let Some(own) = budget.checked_sub(Duration::from_secs(1)) else {
            return Some(PAST_BUDGET.to_string());
        };
        let payload = serde_json::json!({
            "hook_event_name": "PreToolUse",
            "tool_name": tool_name,
            "tool_input": tool_input,
            "cwd": cwd,
        })
        .to_string();
        let Ok((reader, mut writer)) = std::io::pipe() else {
            return Some(UNREADABLE.to_string());
        };
        let mut command = std::process::Command::new(&self.node);
        command
            .arg(&self.script)
            .args(["hook", "claude"])
            // The plugin stops and refuses in its own words a second before Tervin kills it.
            .env("PUBLISH_GUARD_HOOK_BUDGET_MS", own.as_millis().to_string())
            .envs(self.env.iter().map(|(k, v)| (k, v)))
            .stdin(reader);
        let feed = std::thread::spawn(move || {
            let _ = writer.write_all(payload.as_bytes());
        });
        let ran = binaries::run_bounded(&mut command, budget, 1 << 20);
        // The last reader goes with the command, so a write the child never read ends.
        drop(command);
        let _ = feed.join();
        match ran {
            Err(binaries::RunFailure::TimedOut) => Some(PAST_BUDGET.to_string()),
            Err(_) => Some(UNREADABLE.to_string()),
            Ok((status, stdout)) => refusal(status.success(), &stdout),
        }
    }
}

/// The plugin's answer: a deny is a refusal with its reason; a notice or nothing, from a run
/// that exited 0, is none. Its exit code is not its verdict, but a run that failed and denied
/// nothing is no scan.
fn refusal(succeeded: bool, stdout: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(stdout);
    let answer: Option<serde_json::Value> = serde_json::from_str(text.trim()).ok();
    if let Some(answer) = &answer {
        let output = &answer["hookSpecificOutput"];
        if output["permissionDecision"] == "deny" {
            let reason = output["permissionDecisionReason"].as_str();
            return Some(reason.unwrap_or(UNREADABLE).to_string());
        }
    }
    let notice = answer.is_some_and(|a| a.get("systemMessage").is_some());
    (!succeeded || !(text.trim().is_empty() || notice)).then(|| UNREADABLE.to_string())
}

/// Whether `line` is scanned: what the classifier says publishes, and a `git` command that
/// commits. Text that only names `git push`, as `grep 'git push'` does, is neither.
/// shortcut: a commit is a `git` command with the word `commit`, so `git log --grep commit` is
/// scanned too, which costs a check and refuses nothing; an alias for commit is not seen.
pub fn scans(line: &str, cwd: &str) -> bool {
    let parse = rules_engine::inspect(line, cwd);
    parse
        .line
        .categories
        .contains(&tervin_core::RiskCategory::Publishing)
        || parse
            .commands
            .iter()
            .any(|c| c.program == "git" && c.arguments.iter().any(|a| a.text == "commit"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_deny_is_refused_with_its_reason_and_a_notice_or_nothing_is_not() {
        let deny = br#"{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"private term #1: \u2588\u2588\u2588"}}"#;
        assert_eq!(
            refusal(true, deny).as_deref(),
            Some("private term #1: \u{2588}\u{2588}\u{2588}")
        );
        assert_eq!(
            refusal(false, deny).as_deref(),
            refusal(true, deny).as_deref()
        );
        assert_eq!(refusal(true, b""), None);
        assert_eq!(refusal(true, b"{\"systemMessage\":\"no config\"}\n"), None);
        for (ok, out) in [(false, &b""[..]), (true, b"allow"), (true, b"{}")] {
            assert_eq!(refusal(ok, out).as_deref(), Some(UNREADABLE), "{out:?}");
        }
    }

    #[test]
    fn a_push_a_pr_and_a_commit_are_scanned_and_text_about_them_is_not() {
        for line in [
            "git push origin main",
            "gh pr create --fill",
            "git commit -m 'x'",
            "git -C repo commit -am x",
            "mcp__github__create_issue {}",
        ] {
            assert!(scans(line, "/tmp"), "`{line}`");
        }
        for line in [
            "grep -rn 'git push' docs",
            "echo git commit",
            "git status",
            "git push --dry-run",
        ] {
            assert!(!scans(line, "/tmp"), "`{line}`");
        }
    }
}
