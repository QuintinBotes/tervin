//! Typing that tmux's message log does not keep (#1046).
//!
//! tmux keeps every command it is sent, `send-keys` and its bytes among them, for any program that
//! can reach its socket to read later. So while a pane's program reads a line it does not show, as
//! `sudo` does, what is typed goes to a `tmux` of its own on standard input, and from a buffer that
//! lasts for that one paste into the pane. The log then holds the buffer's name.
//!
//! Only on this Mac. The terminal of a host's pane cannot be read from here, and what a program
//! asks behind an `ssh` in the pane looks the same as an editor.

use std::collections::HashMap;
use std::io::Write;
use std::net::Shutdown;
use std::os::fd::OwnedFd;
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use session_manager::tmux_control::{tmux_id, ControlError};
use tervin_core::binaries::{self, RunFailure};

use super::{lock, CcEvent, Connection};

/// How long one `tmux` may take. As long as a command on the control connection may.
const TYPED_WITHIN: Duration = Duration::from_secs(10);

/// Most that may wait for one pane when more is added. As for the control connection, one larger
/// paste is still taken when nothing waits.
const MOST: usize = 1024 * 1024;

/// What `tmux` may print. It is asked for nothing but errors.
const MOST_SAID: u64 = 64 * 1024;

/// By tmux's name for the pane. A pane is in it while a thread is typing into it.
pub(super) type Waiting = Mutex<HashMap<String, Typed>>;

#[derive(Default)]
pub(super) struct Typed {
    bytes: Vec<u8>,
    /// Some was refused, so all is until the rest has gone: a Return would send half a line.
    refusing: bool,
}

/// Type `data` into `pane`, past the log where its program reads a line it does not show. Never
/// blocks: what goes past the log is queued, and a failure is said as [`CcEvent::NotTyped`].
pub(super) fn write(conn: &Arc<Connection>, pane: &str, data: &[u8]) -> Result<(), ControlError> {
    let hidden = conn.via.is_none() && {
        let tty = lock(&conn.panes).get(pane).map(|b| b.tty.clone());
        // One that cannot be told may be reading a password.
        tty.is_some_and(|tty| {
            terminal_core::pty::reads_unechoed_line(Path::new(&tty)) != Some(false)
        })
    };
    let mut waiting = lock(&conn.unlogged);
    if let Some(typed) = waiting.get_mut(pane) {
        // Behind what is on its way, whatever the pane reads now, or it would overtake it.
        let full = !typed.bytes.is_empty() && typed.bytes.len() + data.len() > MOST;
        if typed.refusing || full {
            typed.refusing = true;
            return Err(ControlError::NotSent);
        }
        typed.bytes.extend_from_slice(data);
        return Ok(());
    }
    if !hidden {
        return conn.control.send_bytes(pane, data);
    }
    let typed = Typed {
        bytes: data.to_vec(),
        refusing: false,
    };
    waiting.insert(pane.to_string(), typed);
    let (conn, pane) = (Arc::clone(conn), pane.to_string());
    std::thread::spawn(move || type_all(&conn, &pane));
    Ok(())
}

/// Type what waits for `pane`, until nothing does or some of it failed.
fn type_all(conn: &Connection, pane: &str) {
    loop {
        let bytes = {
            let mut waiting = lock(&conn.unlogged);
            match waiting.get_mut(pane) {
                Some(typed) if !typed.bytes.is_empty() => std::mem::take(&mut typed.bytes),
                _ => {
                    waiting.remove(pane);
                    return;
                }
            }
        };
        let Err(reason) = paste(conn, pane, bytes) else {
            continue;
        };
        // What waits behind it goes too: the end of a password, and its Return, are not one.
        lock(&conn.unlogged).remove(pane);
        let id = (lock(&conn.panes).get(pane)).map(|b| b.tervin.as_str().to_string());
        // A pane that is gone has nobody at its prompt.
        if let Some(pane_id) = id {
            (conn.events)(CcEvent::NotTyped {
                connection_id: conn.id.clone(),
                pane_id,
                reason,
            });
        }
        return;
    }
}

fn paste(conn: &Connection, pane: &str, bytes: Vec<u8>) -> Result<(), String> {
    // Asked on the control connection, so the answer comes after all that was typed there before.
    // `send-keys` types into every synchronized pane tmux shows and that has its keys.
    let listed = conn
        .control
        .command(&format!(
            "list-panes -t {pane} -F '#{{pane_id}} #{{pane_synchronized}}#{{pane_in_mode}}\
             #{{pane_input_off}}#{{window_zoomed_flag}} #{{socket_path}}'"
        ))
        .map_err(|e| e.to_string())?;
    let listed = listed.text();
    let rows: Vec<(String, &str, &str)> = listed
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(3, ' ');
            let id = tmux_id('%', fields.next()?)?;
            Some((id, fields.next()?, fields.next()?))
        })
        .collect();
    let (_, stands, socket) = (rows.iter().find(|(id, ..)| id == pane))
        .ok_or_else(|| "tmux no longer lists this pane".to_string())?;
    let mut into = vec![pane];
    if stands.starts_with('1') {
        let others = rows
            .iter()
            .filter(|(id, stands, _)| id != pane && *stands == "1000");
        into.extend(others.map(|(id, ..)| id.as_str()));
    }
    // tmux 3.8 rewrites control characters in a paste, Backspace among them, unless told not to.
    let raw = match conn.control.command("list-commands paste-buffer") {
        Ok(usage) => {
            let usage = usage.text();
            let flags = usage.split(['[', ']']).nth(1);
            flags.is_some_and(|flags| flags.starts_with('-') && flags.contains('S'))
        }
        // A tmux that cannot be asked about one command is older than the flag.
        Err(ControlError::Refused(_)) => false,
        Err(e) => return Err(e.to_string()),
    };

    // Nobody can ask for a buffer whose name they cannot guess, short of listing them all.
    let name = format!("tervin-{}", uuid::Uuid::new_v4().simple());
    let mut words = vec!["load-buffer", "-b", &name, "-"];
    for pane in into {
        words.extend([";", "paste-buffer", "-r", "-b", &name, "-t", pane]);
        words.extend(raw.then_some("-S"));
    }
    words.extend([";", "delete-buffer", "-b", &name]);
    let done = tmux(conn, socket, &words, bytes);
    if done.is_err() {
        // It may have stopped between the two.
        let _ = tmux(conn, socket, &["delete-buffer", "-b", &name], Vec::new());
    }
    done
}

/// Run the person's `tmux` with `input` on its standard input. The error holds none of that.
fn tmux(conn: &Connection, socket: &str, words: &[&str], input: Vec<u8>) -> Result<(), String> {
    let binary = match &conn.binary {
        Some(binary) => binary.clone(),
        None => (binaries::locate("tmux").path())
            .ok_or("tmux was not found")?
            .to_path_buf(),
    };
    // Not a pipe: its end is told by closing it, and a program another thread starts meanwhile can
    // hold a copy open (#423).
    let (mut ours, theirs) = UnixStream::pair().map_err(|e| e.to_string())?;
    let mut command = Command::new(binary);
    command
        .args(["-S", socket])
        .args(words)
        .env_remove("TMUX")
        .stdin(OwnedFd::from(theirs));
    // A paste can be longer than the socket holds.
    std::thread::spawn(move || {
        let _ = ours.set_write_timeout(Some(TYPED_WITHIN));
        let _ = ours.write_all(&input);
        let _ = ours.shutdown(Shutdown::Write);
    });
    match binaries::run_bounded_keeping_stderr(&mut command, TYPED_WITHIN, MOST_SAID) {
        Ok((status, ..)) if status.success() => Ok(()),
        Ok((status, _, said)) => match String::from_utf8_lossy(&said).lines().next() {
            Some(line) => Err(format!("tmux said: {line}")),
            None => Err(format!("tmux ended with {status}")),
        },
        Err(RunFailure::NotStarted(why)) => Err(format!("tmux could not be started: {why}")),
        Err(_) => Err(ControlError::TimedOut.to_string()),
    }
}
