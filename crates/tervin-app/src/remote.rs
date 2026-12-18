//! A Task on a host the person brings (spec 045).
//!
//! The host is an alias from the person's own `~/.ssh/config`, and `ssh` resolves its name,
//! user, port and keys. The supervisor there is the host's own `tmux`: the agent's CLI runs
//! in a `remain-on-exit` pane in a worktree cut at the pinned commit, so the run outlives the
//! connection and an exit status is tmux's record, never Tervin's inference.
//!
//! A launch is one `ssh <alias> sh -s` connection. The login shell on the host reads only
//! `'sh' '-s'`; everything else, the prompt included, is a script POSIX `sh` reads from
//! standard input, so no Task text is ever parsed by a login shell that may not be POSIX.
//! The preview carries both byte for byte, and the launch sends exactly those.
//!
//! Nothing here gates the agent on the host: Tervin Rules evaluate in this process, and an
//! agent running while Tervin is not connected is outside it. The host CLI's own permission
//! prompt is the only gate there, so a launch with a flag that turns it off is refused.

use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};
use session_manager::tmux_control::{host_command, sh_quote, ssh_env};
use tervin_core::ThreadId;
use tervin_work::{RemoteRun, Store as Board, Task};

use crate::commands::{CommandError, Result};
use crate::work::PreparedLaunch;

/// What every remote run is drawn and recorded as, until a gate on the host is built.
pub const NOT_GATED: &str = "not gated by Tervin";

/// How far a launch on a host has been seen to work (FR-011). `Partial` until a launch, a
/// dropped connection and a re-attach have each been observed on a host that is not the
/// loopback fixture; the gate T035 records that.
pub fn capability() -> tervin_core::CapabilityLevel {
    tervin_core::CapabilityLevel::partial(
        "observed on the loopback fixture only; not yet on a host you brought",
    )
}

/// The host the person picked in the launch modal, and the repository's path there.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDraft {
    pub alias: String,
    pub repo: String,
}

/// Everything a launch on a host will send, shown before the press.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostPreview {
    pub alias: String,
    pub repo: String,
    pub worktree: String,
    /// The tmux session the agent runs in.
    pub session: String,
    /// The line `ssh` hands the host's login shell.
    pub command_line: String,
    /// The script the host's `sh` reads from standard input, the prompt inside it.
    pub stdin: String,
    /// What crosses, a sentence each.
    pub crosses: Vec<String>,
    /// How far a launch on a host has been seen to work, drawn beside it.
    pub capability: tervin_core::CapabilityLevel,
}

/// A Task on a host as its card draws it: where, that Tervin does not gate it, and either
/// what the host's tmux reported during this connection or how long Tervin has not heard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RemoteCard {
    pub alias: String,
    pub worktree: String,
    pub session: String,
    pub gate: String,
    pub reach: String,
}

/// What each Task's host said during this process's current connection to it, as a
/// sentence. Empty at startup: a relaunched window has heard nothing and contacts no host.
static HEARD: std::sync::LazyLock<
    parking_lot::Mutex<std::collections::HashMap<tervin_core::TaskId, String>>,
> = std::sync::LazyLock::new(Default::default);

/// The card's remote lines for `task`, or `None` for a Task on this machine.
pub fn card(board: &Board, task: &Task) -> Result<Option<RemoteCard>> {
    let Some(run) = board.remote_run(&task.id)? else {
        return Ok(None);
    };
    let reach = match HEARD.lock().get(&task.id) {
        Some(report) => report.clone(),
        None => match run.last_seen_at {
            Some(since) => tervin_core::Reach::OutOfReach { since }
                .sentence(&run.alias)
                .unwrap_or_default(),
            None => format!("Tervin has not been connected to {}", run.alias),
        },
    };
    Ok(Some(RemoteCard {
        alias: run.alias,
        worktree: run.worktree,
        session: run.session,
        gate: NOT_GATED.to_string(),
        reach,
    }))
}

/// How to reach a host. Tests point `config` at the sshd fixture's; the product leaves it
/// `None`, so `ssh` reads the person's own config.
#[derive(Debug, Clone, Default)]
pub struct Ssh {
    pub config: Option<PathBuf>,
}

impl Ssh {
    fn command(&self, alias: &str, words: &[&str]) -> Result<Command> {
        host_command(alias, self.config.as_deref(), words)
            .map_err(|e| CommandError::new("host_refused", e))
    }
}

/// Flags that turn off a host CLI's own permission prompts, which are the only gate on a
/// host (FR-008): Claude Code's and Codex's, by their documented spellings.
const UNPROMPTED: &[&str] = &[
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--dangerously-bypass-approvals-and-sandbox",
    "--yolo",
];

/// Why a launch with these arguments may not run on a host, or `None`.
pub fn unprompted(args: &[String], permission_mode: Option<&str>) -> Option<String> {
    let bypass = |mode: &str| mode == "bypassPermissions";
    let named = args
        .iter()
        .enumerate()
        .find_map(|(i, arg)| {
            let flag = arg.split('=').next().unwrap_or(arg);
            if UNPROMPTED.contains(&flag) {
                return Some(arg.clone());
            }
            match arg.strip_prefix("--permission-mode") {
                Some(rest) if rest.strip_prefix('=').is_some_and(bypass) => Some(arg.clone()),
                Some("") if args.get(i + 1).is_some_and(|next| bypass(next)) => {
                    Some(format!("{arg} {}", args[i + 1]))
                }
                _ => None,
            }
        })
        .or_else(|| {
            permission_mode
                .filter(|mode| bypass(mode))
                .map(|mode| format!("permission mode {mode}"))
        })?;
    Some(format!(
        "This profile turns off the agent's own permission prompts ({named}). On a host they \
         are the only gate while Tervin is not connected, so it cannot launch there."
    ))
}

/// The tmux session name for a launch: letters, digits and `-` only, so it means the same
/// to tmux, to `sh` and to a login shell, and never contains tmux's `.` or `:`.
fn session_name(task_key: &str, thread: &ThreadId) -> String {
    let clean = |text: &str| -> String {
        text.chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .collect::<String>()
            .to_lowercase()
    };
    let thread = clean(thread.as_str());
    let tail = &thread[thread.len().saturating_sub(8)..];
    format!("tervin-{}-{tail}", clean(task_key))
}

/// The heredoc delimiter: a line the prompt does not contain, so the prompt ends where it does.
fn delimiter(prompt: &str) -> String {
    let mut delim = "TERVIN_PROMPT_END".to_string();
    while prompt.lines().any(|line| line == delim) {
        delim.push('_');
    }
    delim
}

/// What a launch of `cli` with `args` on the host will send, composed before anything is.
#[allow(
    clippy::too_many_arguments,
    reason = "Each is a value the preview shows and the launch sends unchanged."
)]
pub fn preview(
    draft: &HostDraft,
    task_key: &str,
    thread: &ThreadId,
    branch: &str,
    sha: &str,
    binary: &str,
    args: &[String],
    model: Option<&str>,
    prompt: &str,
) -> Result<HostPreview> {
    let alias = draft.alias.trim();
    // The alias is refused here as `ssh` would be refused at the press, so the preview never
    // shows a launch that cannot be sent.
    session_manager::tmux_control::host_argv(alias, None, &[])
        .map_err(|e| CommandError::new("host_refused", e))?;
    let repo = draft.repo.trim().trim_end_matches('/');
    if !repo.starts_with('/') || repo.chars().any(char::is_control) {
        return Err(CommandError::new(
            "host_repo",
            "Give the repository's absolute path on the host, such as /home/you/project.",
        ));
    }
    let cli = Path::new(binary)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| CommandError::new("host_cli", "This profile names no agent binary."))?;
    let session = session_name(task_key, thread);
    let worktree = format!("{repo}/.git/tervin-worktrees/{session}");
    let mut argv = vec![cli.to_string()];
    argv.extend(args.iter().cloned());
    if let Some(model) = model {
        argv.extend(["--model".to_string(), model.to_string()]);
    }
    let quoted_argv: Vec<String> = argv.iter().map(|w| sh_quote(w)).collect();
    let delim = delimiter(prompt);
    let stdin = format!(
        "set -u\n\
         repo={repo}\n\
         sha={sha}\n\
         worktree={worktree}\n\
         branch={branch}\n\
         session={session}\n\
         missing=\n\
         for b in git tmux {cli}; do command -v \"$b\" >/dev/null 2>&1 || missing=\"$missing $b\"; done\n\
         if [ -n \"$missing\" ]; then echo \"tervin: missing$missing\"; exit 0; fi\n\
         if ! git -C \"$repo\" cat-file -e \"$sha^{{commit}}\" 2>/dev/null; then echo 'tervin: no commit'; exit 0; fi\n\
         if ! git -C \"$repo\" worktree add -q -b \"$branch\" \"$worktree\" \"$sha\"; then echo 'tervin: no worktree'; exit 0; fi\n\
         prompt=\"$(git -C \"$worktree\" rev-parse --absolute-git-dir)/tervin-prompt\"\n\
         cat > \"$prompt\" <<'{delim}'\n\
         {prompt}\n\
         {delim}\n\
         if ! tmux new-session -d -s \"$session\" -c \"$worktree\" sh -c 'p=$1; shift; exec \"$@\" \"$(cat \"$p\")\"' sh \"$prompt\" {argv} \\; set-option -w -t \"=$session:\" remain-on-exit on; then echo 'tervin: no session'; exit 0; fi\n\
         echo 'tervin: launched'\n",
        repo = sh_quote(repo),
        sha = sh_quote(sha),
        worktree = sh_quote(&worktree),
        branch = sh_quote(branch),
        session = sh_quote(&session),
        cli = sh_quote(cli),
        argv = quoted_argv.join(" "),
    );
    let crosses = vec![
        format!("To your login shell on {alias}, through your own ssh: 'sh' '-s'."),
        format!(
            "To sh on {alias}, on its standard input, the script below: the repository path, \
             the commit, the branch, the worktree path, the tmux session name, the agent's \
             command line ({}), and the prompt ({} bytes), which carries the Task's title, \
             body, criteria and Spec path.",
            argv.join(" "),
            prompt.len()
        ),
        format!(
            "Nothing else: no key, no environment variable, no file from this machine. The run \
             there is {NOT_GATED}; the agent's own permission prompt waits in its pane."
        ),
    ];
    Ok(HostPreview {
        alias: alias.to_string(),
        repo: repo.to_string(),
        worktree,
        session,
        command_line: "'sh' '-s'".to_string(),
        stdin,
        crosses,
        capability: capability(),
    })
}

/// The host key `ssh` would check for `alias`, as this machine's known-hosts files hold it:
/// `ssh -G` and `ssh-keygen -F`, both local reads. `None` where neither answers.
pub fn host_key(alias: &str, ssh: &Ssh) -> Option<String> {
    let program = tervin_core::binaries::locate("ssh").path()?.to_path_buf();
    let mut resolve = Command::new(&program);
    resolve
        .env_clear()
        .envs(ssh_env(std::env::vars_os()))
        .arg("-G");
    if let Some(config) = &ssh.config {
        resolve.arg("-F").arg(config);
    }
    let resolved = resolve.arg(alias).output().ok()?;
    let resolved = String::from_utf8_lossy(&resolved.stdout);
    let value = |key: &str| {
        resolved.lines().find_map(|line| {
            line.strip_prefix(key)
                .and_then(|rest| rest.strip_prefix(' '))
                .map(str::to_string)
        })
    };
    let name = value("hostname")?;
    let name = match value("port").as_deref() {
        Some("22") | None => name,
        Some(port) => format!("[{name}]:{port}"),
    };
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let keygen = program.with_file_name("ssh-keygen");
    let mut keys = Vec::new();
    for file in value("userknownhostsfile")?.split_whitespace() {
        let file = match (file.strip_prefix("~/"), &home) {
            (Some(rest), Some(home)) => home.join(rest),
            _ => PathBuf::from(file),
        };
        let Ok(out) = Command::new(&keygen)
            .args(["-l", "-F", &name, "-f"])
            .arg(&file)
            .output()
        else {
            continue;
        };
        keys.extend(
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .filter(|line| !line.starts_with('#'))
                .filter_map(|line| line.split_whitespace().nth(2).map(str::to_string)),
        );
    }
    keys.sort();
    keys.dedup();
    (!keys.is_empty()).then(|| keys.join(" "))
}

/// The status line the launch script printed last, if it printed one.
fn reported(stdout: &str) -> Option<&str> {
    stdout
        .lines()
        .rev()
        .find_map(|line| line.strip_prefix("tervin: "))
}

/// Launch what the preview showed on its host: one `ssh` connection carrying exactly the
/// preview's bytes, then the Task's claim, its host fields and one Ledger Run marked
/// [`NOT_GATED`]. Blocking.
pub fn launch(
    board: &Board,
    ledger: &block_engine::Store,
    prepared: &PreparedLaunch,
    ssh: &Ssh,
) -> Result<Task> {
    use block_engine::run::{Gate, Outcome, Run};
    let view = &prepared.view;
    let shown = view
        .host
        .as_ref()
        .ok_or_else(|| CommandError::new("no_host", "This preview names no host."))?;
    if let Some(reason) = &view.launch_unmet {
        return Err(CommandError::new("launch_unmet", reason));
    }
    let alias = &shown.alias;
    let now = chrono::Utc::now();
    let intent = |error: Option<&str>| {
        serde_json::json!({
            "kind": "task_launch", "remote": alias, "gate": NOT_GATED,
            "prompt": view.prompt, "base": view.base_branch, "base_sha": view.base_sha,
            "worktree": shown.worktree, "session": shown.session, "error": error,
        })
        .to_string()
    };
    let mut run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: prepared.launched_by().clone(),
        intent: intent(None),
        cwd: format!("{alias}:{}", shown.worktree),
        // Paths on the host, so none is written where this machine's paths are read.
        repo_root: None,
        worktree: None,
        branch: Some(view.branch.clone()),
        started_at: now,
        ended_at: now,
        exit_code: None,
        outcome: Outcome::Failed,
        // Tervin saw the launch and holds nothing the agent does there.
        gate: Gate::Observed,
        thread_id: Some(prepared.thread_id.clone()),
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
    .caused_by(
        Some(prepared.task.id.clone()),
        prepared.approved_hash.clone(),
    )
    .and_then(|run| {
        run.launched_as(
            prepared.role.as_ref().map(|role| role.id.clone()),
            prepared.role.as_ref().map(|role| role.name.clone()),
        )
    })
    .map_err(|refused| CommandError::new("refused_cause", refused))?;
    board.claim_task_launch(
        &prepared.task,
        &prepared.criteria,
        prepared.approved_hash.as_deref(),
        &prepared.thread_id,
        prepared.role.as_ref(),
    )?;
    let sent = send(alias, shown, ssh);
    run.ended_at = chrono::Utc::now();
    if let Err(error) = sent {
        let mut message = error.message;
        run.intent = intent(Some(&message));
        if let Err(e) = ledger.append_run(&run) {
            message.push_str(&format!(" Launch ledger row could not be written: {e}"));
        }
        if let Err(e) = board.release_task_launch(&prepared.task.id, &prepared.thread_id, None) {
            message.push_str(&format!(" Launch claim could not be released: {e}"));
        }
        return Err(CommandError::new(&error.code, message));
    }
    run.outcome = Outcome::Ok;
    let mut problems = Vec::new();
    if let Err(e) = ledger.append_run(&run) {
        problems.push(format!("the launch ledger row could not be written: {e}"));
    }
    let finished = board.finish_task_launch(
        &prepared.task.id,
        &prepared.thread_id,
        &view.branch,
        "",
        view.role_id.as_ref(),
        tervin_core::Isolation::Worktree,
    );
    let recorded = RemoteRun {
        alias: alias.clone(),
        repo: shown.repo.clone(),
        worktree: shown.worktree.clone(),
        session: shown.session.clone(),
        host_key_fingerprint: host_key(alias, ssh),
        last_seen_at: Some(run.ended_at),
    };
    if let Err(e) = board.set_task_remote(&prepared.task.id, &recorded) {
        problems.push(format!("the host fields could not be recorded: {e}"));
    }
    match (finished, problems.is_empty()) {
        (Ok(task), true) => Ok(task),
        (finished, _) => {
            if let Err(e) = finished {
                problems.push(format!("the Task could not be moved: {e}"));
            }
            Err(CommandError::new(
                "launch_persistence",
                format!(
                    "The agent started on {alias} in tmux session {}, but {}. Do not launch it \
                     again; reconnect to that session instead.",
                    shown.session,
                    problems.join("; ")
                ),
            ))
        }
    }
}

/// One `ssh <alias> sh -s` carrying the preview's script, and what the host said.
fn send(alias: &str, shown: &HostPreview, ssh: &Ssh) -> Result<()> {
    let mut command = ssh.command(alias, &["sh", "-s"])?;
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            CommandError::new(
                "host_unreached",
                format!("Tervin could not check {alias}: ssh did not start: {e}"),
            )
        })?;
    if let Some(mut stdin) = child.stdin.take() {
        // A write that fails is a connection that ended; the answer below says so.
        let _ = stdin.write_all(shown.stdin.as_bytes());
    }
    let out = child.wait_with_output().map_err(|e| {
        CommandError::new(
            "host_unreached",
            format!("Tervin could not check {alias}: {e}"),
        )
    })?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let stderr = String::from_utf8_lossy(&out.stderr);
    let stderr = stderr.trim();
    match reported(&stdout) {
        Some("launched") => Ok(()),
        Some("no commit") => Err(CommandError::new(
            "host_no_commit",
            format!("that commit is not on {alias}; push the branch or fetch it there"),
        )),
        Some(line) if line.starts_with("missing") => {
            let names = line.trim_start_matches("missing").trim();
            Err(CommandError::new(
                "host_missing",
                format!(
                    "{alias} has no {names} on the PATH a non-interactive ssh command sees \
                     there. Install {names} on {alias}, or put it on that PATH, and launch again."
                ),
            ))
        }
        Some("no worktree") => Err(CommandError::new(
            "host_worktree",
            format!(
                "git on {alias} could not cut the worktree {}: {stderr}",
                shown.worktree
            ),
        )),
        Some("no session") => Err(CommandError::new(
            "host_session",
            format!(
                "tmux on {alias} could not start the session {}: {stderr}. The worktree {} is \
                 left there.",
                shown.session, shown.worktree
            ),
        )),
        _ => Err(CommandError::new(
            "host_unreached",
            format!(
                "Tervin could not check {alias}: {}",
                if stderr.is_empty() {
                    "the connection ended without an answer"
                } else {
                    stderr
                }
            ),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_prompt_holding_the_delimiter_line_does_not_end_the_heredoc_early() {
        let prompt = "first\nTERVIN_PROMPT_END\nlast";
        let delim = delimiter(prompt);
        assert!(!prompt.lines().any(|line| line == delim), "{delim}");
    }

    #[test]
    fn a_session_name_holds_nothing_tmux_or_a_shell_reads_specially() {
        let name = session_name("WEB-12", &ThreadId::from_external("thr_AB.c:9'x"));
        assert!(
            name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "{name}"
        );
        assert!(name.starts_with("tervin-web-12-"), "{name}");
    }
}
