//! circuit-breaker's session, asked before the rules decide (spec 022).
//!
//! circuit-breaker keeps a debugging session in a file beside the project and says which kind of
//! action the session's phase permits. Tervin asks its `cb` as a separate process and turns a
//! refusal into a refusal: a permit approves nothing, and the rules still decide. No session file
//! means no process and no change. A session file and no answer Tervin can read is refused, and
//! that refusal is Tervin's own.
//!
//! The session is read through `cb` and never parsed here, so the version `cb` speaks is checked
//! in one place, by `cb`.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rules_engine::ActionKind;
use tervin_core::binaries::{self, RunFailure};

/// The audit row's `actor` and `authority` for a refusal that is circuit-breaker's.
pub const NAME: &str = "circuit-breaker";

/// How long one `cb check` may take. It answered in 60 ms on 2026-12-22 and does no git work;
/// two seconds is a loaded machine starting `node`, and leaves a Claude Code hook that holds for
/// 3.5 s some time for the rules after it.
pub const CHECK_BOUND: Duration = Duration::from_secs(2);

/// Far past any reason `cb` prints; more is not an answer.
const CHECK_OUTPUT: u64 = 64 * 1024;

/// The session file, from the directory that holds it.
const SESSION: &str = ".claude/circuit-breaker/state.json";

/// circuit-breaker's `cb`, found and known to be it.
#[derive(Debug, Clone)]
pub struct Breaker {
    program: PathBuf,
    /// The child's PATH: `cb` starts with `env node`, which an app launched from Finder has not.
    search: OsString,
}

/// What `cb check` said of one call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// The phase permits it, which approves nothing.
    Permitted,
    /// circuit-breaker refuses it, in its words.
    Refused(String),
    /// Nothing was decided, and why. The caller refuses in Tervin's name.
    Failed(String),
}

impl Breaker {
    /// `cb` on either PATH, or why it cannot be used. Never starts the login shell: the arbiter
    /// asks this with an agent waiting.
    /// shortcut: PATH only; circuit-breaker's plugin install puts `cb` on no PATH, so a person
    /// links it. The Claude host's plugin list (spec 004 US3) would find it, once it is cached.
    pub fn find() -> Result<Self, String> {
        let located = binaries::locate_without_probe("cb");
        match located.path() {
            Some(path) => Self::at(path),
            None => Err(located
                .note("cb")
                .unwrap_or_else(|| "`cb` was not found.".to_string())),
        }
    }

    /// The `cb` at `program`, where it is circuit-breaker's. Another program of that name, and
    /// there is a clipboard tool, would exit 0 at a question it never understood.
    pub fn at(program: &Path) -> Result<Self, String> {
        let ours = std::fs::canonicalize(program).ok().and_then(|real| {
            let manifest = std::fs::read(real.parent()?.parent()?.join("package.json")).ok()?;
            let manifest: serde_json::Value = serde_json::from_slice(&manifest).ok()?;
            (manifest["name"] == NAME).then_some(())
        });
        if ours.is_none() {
            return Err(format!(
                "The `cb` at {} is not circuit-breaker's. Link circuit-breaker's own `bin/cb` \
                 where Tervin finds it first.",
                program.display()
            ));
        }
        Ok(Self {
            program: program.to_path_buf(),
            search: std::env::join_paths(binaries::search_dirs_without_probe()).unwrap_or_default(),
        })
    }

    /// `cb` with `args` in `dir`: its exit, what it printed, and its first line of complaint.
    fn run(
        &self,
        dir: &Path,
        args: &[String],
        limit: Duration,
        most: u64,
    ) -> Result<(i32, String, String), String> {
        let mut command = std::process::Command::new(&self.program);
        command
            .args(args)
            .current_dir(dir)
            .env("PATH", &self.search)
            // It would name another project's session than the one `dir` is in.
            .env_remove("CLAUDE_PROJECT_DIR")
            .stdin(std::process::Stdio::null());
        match binaries::run_bounded_keeping_stderr(&mut command, limit, most) {
            Ok((status, out, err)) => {
                let err = String::from_utf8_lossy(&err);
                // An uncaught error in node prints its source line first and names itself after.
                let said = err
                    .lines()
                    .find(|line| line.starts_with("Error:") || line.starts_with("cb:"))
                    .or_else(|| err.lines().find(|line| !line.trim().is_empty()))
                    .unwrap_or_default();
                match status.code() {
                    Some(code) => Ok((
                        code,
                        String::from_utf8_lossy(&out).trim().to_string(),
                        said.trim().to_string(),
                    )),
                    None => Err("`cb` was killed before it answered.".to_string()),
                }
            }
            Err(RunFailure::NotStarted(why)) => Err(format!("`cb` could not be started: {why}.")),
            Err(RunFailure::TimedOut) => Err(format!(
                "`cb` did not answer within {} ms.",
                limit.as_millis()
            )),
            Err(RunFailure::Overflow { .. }) => {
                Err("`cb` printed more than Tervin reads.".to_string())
            }
        }
    }

    /// Whether the session `dir` is in permits the call `args` describe ([`check_args`]).
    pub fn check(&self, dir: &Path, args: &[String], limit: Duration) -> Answer {
        match self.run(dir, args, limit, CHECK_OUTPUT) {
            Ok((0, ..)) => Answer::Permitted,
            Ok((2, said, _)) if !said.is_empty() => Answer::Refused(said),
            Ok((code, _, complaint)) => Answer::Failed(format!(
                "`cb check` exited {code}{}{complaint}",
                if complaint.is_empty() {
                    " and said nothing."
                } else {
                    ": "
                }
            )),
            Err(why) => Answer::Failed(why),
        }
    }
}

/// The session file at or above `dir`, as `cb` looks for one. One that cannot be looked at is
/// taken as there, so `cb` is asked. A linked worktree inside another checkout finds that
/// checkout's here, and it is `cb` that says whether the session is the worktree's.
pub fn session_file(dir: &Path) -> Option<PathBuf> {
    dir.ancestors()
        .map(|dir| dir.join(SESSION))
        .find(|file| file.try_exists().unwrap_or(true))
}

/// Ask about one call in every session `dirs` stand in, the strictest answer first found.
/// `None` where there is no session, and then nothing was run.
///
/// Two directories because an agent can `cd` out of the project its Thread was started in, and
/// that must not leave the project's session behind.
pub fn consult(
    dirs: &[PathBuf],
    args: &[String],
    limit: Duration,
    find: &dyn Fn() -> Result<Breaker, String>,
) -> Option<Answer> {
    let mut sessions: Vec<(&PathBuf, PathBuf)> = Vec::new();
    for dir in dirs {
        if let Some(file) = session_file(dir) {
            if !sessions.iter().any(|(_, seen)| *seen == file) {
                sessions.push((dir, file));
            }
        }
    }
    let (_, first) = sessions.first()?;
    let failed = |file: &Path, why: &str| {
        Answer::Failed(format!(
            "a session is open at {} and Tervin could not ask it, so this is refused. {why} A \
             person can fix that, or close the session with `cb end`.",
            file.display()
        ))
    };
    let breaker = match find() {
        Ok(breaker) => breaker,
        Err(why) => return Some(failed(first, &why)),
    };
    for (dir, file) in &sessions {
        match breaker.check(dir, args, limit / sessions.len() as u32) {
            Answer::Permitted => {}
            Answer::Failed(why) => return Some(failed(file, &why)),
            refused => return Some(refused),
        }
    }
    Some(Answer::Permitted)
}

/// `cb check`'s arguments for a call, from the [`ActionKind`] the arbiter picked and the host's
/// own word for it. `cb` lets a tool it has not heard of through, so a host's name for a shell or
/// a file write must reach it as `Bash` or `Edit`.
pub fn check_args(
    runtime_id: &str,
    kind: ActionKind,
    tool_name: &str,
    command: &str,
    path: Option<&Path>,
) -> Vec<String> {
    use tervin_core::ToolKind;
    let known = agent_runtime::runtime::tool_kind(runtime_id, tool_name);
    let bash = |line: &str| {
        // The space keeps a line that starts with `--` a value: 0.2.0 at `97f63ab` reads
        // `--command "--x; rm -rf src"` as an empty command and permits it.
        vec![
            "--tool".into(),
            "Bash".into(),
            "--command".into(),
            format!(" {line}"),
        ]
    };
    let mut args = match (kind, known, tool_name) {
        (ActionKind::Command, ..) | (_, _, "Monitor") => bash(command),
        // PowerShell is not read as a write by every `cb`, and none can read its lines.
        (ActionKind::FileWrite | ActionKind::FileDelete, ..)
        | (_, Some(ToolKind::Edit), _)
        | (_, _, "apply_patch" | "PowerShell") => {
            let mut args = vec!["--tool".into(), "Edit".into()];
            if let Some(path) = path {
                args.extend(["--path".into(), path.display().to_string()]);
            }
            args
        }
        (_, Some(ToolKind::Read), _) => vec!["--tool".into(), "Read".into()],
        _ => vec!["--tool".into(), tool_name.to_string()],
    };
    args.insert(0, "check".into());
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_tool_names_reach_cb_as_bash_or_edit() {
        let (claude, acp) = ("claude-code", "gemini-acp");
        let command = &["--tool", "Bash", "--command", " npm test"][..];
        let edit = &["--tool", "Edit", "--path", "/p/a.rs"][..];
        for (runtime, kind, name, expected) in [
            (claude, ActionKind::Command, "Bash", command),
            (acp, ActionKind::Command, "execute", command),
            ("codex", ActionKind::Command, "shell", command),
            (claude, ActionKind::ToolCall, "Monitor", command),
            (claude, ActionKind::FileWrite, "Edit", edit),
            (claude, ActionKind::FileWrite, "Write", edit),
            (claude, ActionKind::FileWrite, "MultiEdit", edit),
            (claude, ActionKind::FileWrite, "NotebookEdit", edit),
            (claude, ActionKind::ToolCall, "PowerShell", edit),
            ("codex", ActionKind::ToolCall, "apply_patch", edit),
            ("muse", ActionKind::FileWrite, "fileAccess", edit),
            // An ACP agent's own word, where the arbiter had no file to rate.
            (acp, ActionKind::ToolCall, "edit", edit),
            (acp, ActionKind::ToolCall, "delete", edit),
            (acp, ActionKind::ToolCall, "move", edit),
            (acp, ActionKind::ToolCall, "fs/write_text_file", edit),
            (acp, ActionKind::ToolCall, "read", &["--tool", "Read"]),
            (claude, ActionKind::ToolCall, "Read", &["--tool", "Read"]),
            (
                claude,
                ActionKind::ToolCall,
                "mcp__github__create_issue",
                &["--tool", "mcp__github__create_issue"],
            ),
            (
                claude,
                ActionKind::NetworkRequest,
                "WebFetch",
                &["--tool", "WebFetch"],
            ),
        ] {
            let args = check_args(runtime, kind, name, "npm test", Some(Path::new("/p/a.rs")));
            assert_eq!(args[0], "check");
            assert_eq!(args[1..], *expected, "{runtime} {name}");
        }
    }

    #[test]
    fn every_shell_and_file_write_name_a_host_has_reaches_cb_as_bash_or_edit() {
        use agent_runtime::claude::tool_names;
        for name in tool_names(tervin_core::ToolKind::Edit) {
            let args = check_args("claude-code", ActionKind::ToolCall, name, "", None);
            assert_eq!(args, ["check", "--tool", "Edit"], "{name}");
        }
    }

    #[test]
    fn another_program_called_cb_is_not_asked() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("bin")).unwrap();
        let cb = dir.path().join("bin/cb");
        std::fs::write(&cb, "#!/bin/sh\nexit 0\n").unwrap();
        let why = Breaker::at(&cb).unwrap_err();
        assert!(why.contains("is not circuit-breaker's"), "{why}");
    }
}
