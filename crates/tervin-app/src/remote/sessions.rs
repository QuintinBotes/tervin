//! The tmux sessions already on a host in the person's ssh config, to attach one as tabs (#967).
//!
//! One press asks one host one question and makes nothing there. The connection is a kept shell's
//! kind ([`super::shell::ssh`]): the person's own config, a host key this machine knows, and nothing
//! forwarded.

use std::time::Duration;

use serde::Serialize;

use super::shell::{quoted, unreached};
use super::Ssh;
use crate::commands::{CommandError, Result};

/// How long a host may take to list its sessions. Somebody is looking at the button, and a server
/// answers this in milliseconds: what is left is the connection, which `ssh` gives up on after 10 s.
const LIST_LIMIT: Duration = Duration::from_secs(30);

/// The most sessions named. A host's answer can hold any number, and each is a row.
const MOST: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostSession {
    pub name: String,
    pub windows: u32,
    pub attached: bool,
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
        return String::from_utf8_lossy(&answer.stdout)
            .lines()
            .take(MOST)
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
    if said.contains("no server running") || said.contains("error connecting to") {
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
    Some(HostSession {
        windows: fields.next()?.parse().ok()?,
        attached: fields.next()? != "0",
        name: fields.next().filter(|n| !n.is_empty())?.to_string(),
    })
}
