//! Setting up a shell inside a pane's own, with one line the person is shown and sends (#994).
//!
//! **This is the second place where a press in the window sends a Return**, after `steprunner.ts`,
//! and the argument is that one's. A picker's safeguard is reading the line at your prompt. This line is a
//! thousand characters in somebody else's shell, where nobody can read it, so the consent moves
//! earlier and covers everything that is sent: the window shows the whole line, one press sends
//! it, and what is sent is compared here with what was shown.
//!
//! It is narrower than a sequence of steps. The text is Tervin's own and never a file's or a
//! remote's; it is one line, sent once and only while a prompt is seen waiting for it; and the
//! Return is written here, so nothing in the window gained a way to press one. An offer belongs to
//! one shell and one press, and nothing about the host is kept.
//!
//! Tervin Rules are not asked. They judge a line somebody else wrote; this one is fixed.
//!
//! What the shell says afterwards is that machine's word: `block-engine/src/far.rs`.

use crate::commands::{CommandError, Result};
use crate::state::{AppState, PaneState};
use block_engine::far::{FarAnswer, FarRefusal};
use serde::Serialize;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::State;
use tervin_core::PaneId;

/// How long the shell has to answer. It draws its next prompt at once; the rest is the round trip,
/// and a slow prompt of the person's own on the other machine.
pub const ANSWER_WITHIN: Duration = Duration::from_secs(10);

/// The line, for the person to read.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FarOffer {
    /// All of it, as it will be sent, without the Return.
    pub line: String,
    /// The command that led to the shell.
    pub command: String,
    /// The shell that command names, if it names one.
    pub shell: Option<String>,
    pub wait_seconds: u64,
}

fn refused(refusal: FarRefusal) -> CommandError {
    let (code, why) = match refusal {
        FarRefusal::NotOffered => (
            "far_shell_not_offered",
            "Tervin sees no bash or zsh inside `ssh`, a container or another shell in this pane.",
        ),
        FarRefusal::AlreadySetUp => (
            "far_shell_set_up",
            "The line was already sent to this shell.",
        ),
        FarRefusal::FullScreen => ("far_shell_busy", "A full-screen program has this pane."),
        FarRefusal::NoPrompt => (
            "far_shell_busy",
            "Tervin cannot tell that a prompt is waiting. A command may be running or a password \
             asked for, or this shell never says when it is reading, as `sh`, `dash`, `ash` and \
             bash before 5.1 do not.",
        ),
        FarRefusal::HalfTyped => (
            "far_shell_busy",
            "Something is typed at the prompt. Clear it with Control-C, then try again.",
        ),
        FarRefusal::StillWriting => (
            "far_shell_busy",
            "The pane is still printing. Try again when it has stopped.",
        ),
        FarRefusal::OtherPrompt => (
            "far_shell_busy",
            "The prompt that is waiting may belong to a program and not to the shell.",
        ),
    };
    CommandError::new(code, format!("{why} Nothing was sent."))
}

/// `pane`, if a line could be put in it at all.
fn reachable<'a>(
    state: &AppState,
    id: &PaneId,
    pane: Option<&'a mut PaneState>,
) -> Result<&'a mut PaneState> {
    let pane = pane.filter(|pane| !pane.exited && pane.supervisor_lost.is_none());
    if state.is_secure_input(id) {
        return Err(refused(FarRefusal::NoPrompt));
    }
    // A tmux pane has no record here, so it is refused with these.
    pane.ok_or_else(|| refused(FarRefusal::NotOffered))
}

/// Make the line for the shell inside `id`, and remember that it was shown.
pub fn offer(state: &AppState, id: &PaneId) -> Result<FarOffer> {
    let mut panes = state.panes.write();
    let pane = reachable(state, id, panes.get_mut(id))?;
    let env = pane.builder.may_set_up().map_err(refused)?;
    let (shell, token) = (env.shell.clone(), uuid::Uuid::new_v4().simple().to_string());
    let line = shell_integration::set_up::line(&token);
    let command = pane.builder.far_command().unwrap_or_default().to_string();
    pane.builder.offer_far(token);
    Ok(FarOffer {
        line,
        command,
        shell,
        wait_seconds: ANSWER_WITHIN.as_secs(),
    })
}

/// Send `line` and one Return, if it is the line that was shown and the prompt is still waiting.
/// Gives back the token its answer carries.
pub fn send(state: &AppState, id: &PaneId, line: &str) -> Result<String> {
    // Under the order every other write to a pane takes, so a key pressed meanwhile either came
    // first and is seen as half-typed text below, or goes after the Return.
    state.origins.write_in_order(id.as_str(), None, || {
        let token = {
            let mut panes = state.panes.write();
            let pane = reachable(state, id, panes.get_mut(id))?;
            let token = pane
                .builder
                .take_far_offer()
                .filter(|token| shell_integration::set_up::line(token) == line)
                .ok_or_else(|| {
                    CommandError::new(
                        "far_shell_not_shown",
                        "This is not the line that was shown for the shell in this pane. Nothing \
                         was sent.",
                    )
                })?;
            pane.builder.may_set_up().map_err(refused)?;
            pane.builder.expect_far(&token);
            token
        };
        // Not under the lock above: the pane's output waits for it, and a shell that cannot
        // print its echo stops reading.
        state
            .pane_write(id, format!("{line}\r").as_bytes())
            .map_err(|e| {
                give_up(state, id, &token);
                CommandError::new("pty_write", e)
            })?;
        Ok(token)
    })
}

fn give_up(state: &AppState, id: &PaneId, token: &str) -> FarAnswer {
    match state.panes.write().get_mut(id) {
        Some(pane) => pane.builder.give_up_far(token),
        None => FarAnswer::Gone,
    }
}

/// Wait for the shell to print a mark with `token`. After `within`, none that comes later counts.
pub fn wait(state: &AppState, id: &PaneId, token: &str, within: Duration) -> Result<()> {
    let deadline = Instant::now() + within;
    loop {
        let answer = match state.panes.read().get(id) {
            Some(pane) => pane.builder.far_answer(token),
            None => FarAnswer::Gone,
        };
        // Asked once more as it is given up, so an answer that came just now is not thrown away.
        let answer = match answer {
            FarAnswer::Waiting if Instant::now() >= deadline => give_up(state, id, token),
            FarAnswer::Waiting => {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            }
            answer => answer,
        };
        return match answer {
            FarAnswer::Reporting => Ok(()),
            FarAnswer::Gone => Err(CommandError::new(
                "far_shell_gone",
                "The shell the line was sent to is not in this pane any more.",
            )),
            FarAnswer::Waiting => Err(CommandError::new(
                "far_shell_silent",
                format!(
                    "It did not work. The line was sent and the shell did not answer within {} \
                     seconds, so this pane draws no cards for it. It may be bash before 5.1 or \
                     another shell.",
                    within.as_secs()
                ),
            )),
        };
    }
}

/// The line that would set up the shell inside this pane's own, or why none can be sent now.
#[tauri::command]
pub fn far_shell_offer(state: State<'_, Arc<AppState>>, pane_id: String) -> Result<FarOffer> {
    offer(&state, &PaneId::from_external(pane_id))
}

/// Send the line the person was shown, and say whether the shell answered it.
#[tauri::command]
pub async fn far_shell_set_up(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    line: String,
) -> Result<()> {
    let state = Arc::clone(&state);
    let pane = PaneId::from_external(pane_id);
    tauri::async_runtime::spawn_blocking(move || {
        let token = send(&state, &pane, &line)?;
        wait(&state, &pane, &token, ANSWER_WITHIN)
    })
    .await
    .map_err(|e| CommandError::new("far_shell_set_up", e))?
}
