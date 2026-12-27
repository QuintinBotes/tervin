//! The tmux sessions already on a host in the person's ssh config, to attach one as tabs (#967).
//!
//! One press asks one host one question and makes nothing there. The connection is a kept shell's
//! kind ([`super::shell::ssh`]): the person's own config, a host key this machine knows, and nothing
//! forwarded.

use std::time::Duration;

use serde::Serialize;

use super::shell::{named_here, quoted, unreached};
use super::Ssh;
use crate::commands::{CommandError, Result};

/// How long a host may take to list its sessions. Somebody is looking at the button, and a server
/// answers this in milliseconds: what is left is the connection, which `ssh` gives up on after 10 s.
const LIST_LIMIT: Duration = Duration::from_secs(30);

/// The most sessions read. A host's answer can hold any number, and each is a row.
const MOST: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostSession {
    pub name: String,
    pub windows: u32,
    pub attached: bool,
    /// Its name is one Tervin gives a Task's run or a kept shell: [`ours`].
    pub ours: bool,
}

/// Whether Tervin named this session, here or on another machine: `tervin-` and a kept shell's
/// twelve digits, or a Task's key and the end of its Thread's id. Those are opened from the Task's
/// card or the shell's row, where closing a tab ends nothing.
pub fn ours(name: &str) -> bool {
    let run = || {
        let (_, tail) = name.strip_prefix("tervin-")?.rsplit_once('-')?;
        let hex = |c: char| matches!(c, '0'..='9' | 'a'..='f');
        Some(tail.len() == 8 && tail.chars().all(hex))
    };
    named_here(name) || run() == Some(true)
}

/// Refuses to follow such a session on a host.
pub fn followable(name: &str) -> Result<()> {
    if !ours(name) {
        return Ok(());
    }
    Err(CommandError::new(
        "host_sessions",
        format!(
            "Tervin keeps {name} for a Task or a shell. Open it from the Task's card, or from the \
             shell's row in Connections."
        ),
    ))
}

/// Blocking.
pub fn list(alias: &str, ssh: &Ssh) -> Result<Vec<HostSession>> {
    let ssh = Ssh {
        wait: ssh.wait.or(Some(LIST_LIMIT)),
        ..ssh.clone()
    };
    // The name last, being the one field a person writes.
    let format = "#{session_windows} #{session_attached} #{session_name}";
    let answer = ssh.output(alias, &["tmux", "list-sessions", "-F", format])?;
    if answer.status.success() {
        let text = String::from_utf8_lossy(&answer.stdout);
        if text.lines().nth(MOST).is_some() {
            return Err(CommandError::new(
                "host_sessions",
                format!("tmux on {alias} listed more than {MOST} sessions, so Tervin read none."),
            ));
        }
        return text
            .lines()
            .map(|line| {
                row(line).ok_or_else(|| {
                    CommandError::new(
                        "host_sessions",
                        format!("tmux on {alias} answered with {:?}", quoted(line)),
                    )
                })
            })
            .collect();
    }
    let said = String::from_utf8_lossy(&answer.stderr);
    // A tmux with no server has no sessions; which of the two it says is by version.
    if said.contains("no server running")
        || (said.contains("error connecting to") && said.contains("(No such file or directory)"))
    {
        return Ok(Vec::new());
    }
    // What a shell answers for a program it did not find.
    if answer.status.code() == Some(127) {
        return Err(CommandError::new(
            "host_sessions",
            format!(
                "The shell ssh reaches on {alias} finds no tmux on its PATH: {}.",
                quoted(&said)
            ),
        ));
    }
    Err(unreached(alias, &said))
}

fn row(line: &str) -> Option<HostSession> {
    let mut fields = line.splitn(3, ' ');
    let windows = fields.next()?.parse().ok()?;
    let attached = fields.next()? != "0";
    let name = fields.next().filter(|n| !n.is_empty())?.to_string();
    Some(HostSession {
        windows,
        attached,
        ours: ours(&name),
        name,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tasks_run_and_a_kept_shell_are_known_by_name_and_a_persons_own_is_not() {
        for name in ["tervin-0123456789ab", "tervin-web-12-0a1b2c3d"] {
            assert!(ours(name), "{name}");
            assert!(followable(name).is_err());
        }
        for name in [
            "tervin",
            "tervin-dev",
            "tervin-my-terminal",
            "web-12-0a1b2c3d",
        ] {
            assert!(!ours(name), "{name}");
        }
    }
}
