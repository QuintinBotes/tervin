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
use crate::state::AppState;
use crate::tmux_cc::cards::{is_offered, Front, NotAlone};
use block_engine::far::{FarAnswer, FarRefusal};
use block_engine::BlockBuilder;
use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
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
            "The prompt that is waiting may belong to a program and not to the shell. Tervin knows \
             a shell's by a $, # or % at its end, or by a symbol such as \u{276f} or \u{279c}.",
        ),
        FarRefusal::Unfinished => (
            "far_shell_busy",
            "Tervin cannot tell whether the shell is waiting for the rest of a line. Press \
             Control-C at the prompt, then try again.",
        ),
    };
    CommandError::new(code, format!("{why} Nothing was sent."))
}

/// Do `act` with what reads `id`, if a line could be put in that pane at all.
fn reachable<T>(
    state: &AppState,
    id: &PaneId,
    act: impl FnOnce(&mut BlockBuilder) -> Result<T>,
) -> Result<T> {
    if state.is_secure_input(id) {
        return Err(refused(FarRefusal::NoPrompt));
    }
    if let Some(pane) = state.tmux_panes.write().get_mut(id) {
        return act(&mut pane.builder);
    }
    let mut panes = state.panes.write();
    match panes.get_mut(id) {
        Some(pane) if !pane.exited && pane.supervisor_lost.is_none() => act(&mut pane.builder),
        _ => Err(refused(FarRefusal::NotOffered)),
    }
}

/// Refuse a line for a pane of the person's tmux (#991) that might not go to its shell alone. tmux
/// is asked, since what other clients do in it is not seen here. Any other pane is let through, with
/// nothing to say.
fn alone_in_tmux(state: &AppState, id: &PaneId) -> Result<Option<Front>> {
    let Some(ours) = (state.tmux_panes.read().get(id)).map(|pane| pane.is_ours()) else {
        return Ok(None);
    };
    let why = match state.tmux_cc.front(id.as_str()) {
        // A shell Tervin gave the hook says itself what runs in it.
        Some(Ok(front)) if ours || is_offered(&front.command) => return Ok(Some(front)),
        Some(Ok(_)) => return Err(refused(FarRefusal::NotOffered)),
        Some(Err(NotAlone::Shared)) => {
            "Something else is attached to this tmux session, or another session has this window, \
             and Tervin cannot see what is typed there. Detach it, then try again."
        }
        Some(Err(NotAlone::Synchronized)) => {
            "tmux types the same into every pane of this window (synchronize-panes)."
        }
        Some(Err(NotAlone::InMode)) => "tmux has this pane in copy mode or another of its own.",
        Some(Err(NotAlone::Unknown)) | None => "tmux did not say what is in this pane.",
    };
    Err(CommandError::new(
        "far_shell_busy",
        format!("{why} Nothing was sent."),
    ))
}

/// Make the line for the shell inside `id`, and remember that it was shown.
pub fn offer(state: &AppState, id: &PaneId) -> Result<FarOffer> {
    alone_in_tmux(state, id)?;
    reachable(state, id, |builder| {
        let env = builder.may_set_up().map_err(refused)?;
        let (shell, token) = (env.shell.clone(), uuid::Uuid::new_v4().simple().to_string());
        let line = shell_integration::set_up::line(&token);
        let command = builder.far_command().unwrap_or_default().to_string();
        builder.offer_far(token);
        Ok(FarOffer {
            line,
            command,
            shell,
            wait_seconds: ANSWER_WITHIN.as_secs(),
        })
    })
}

/// Send `line` and one Return, if it is the line that was shown and the prompt is still waiting.
/// Gives back the token its answer carries, which counts for `within` this.
pub fn send(state: &AppState, id: &PaneId, line: &str, within: Duration) -> Result<String> {
    let front = alone_in_tmux(state, id)?;
    let (token, typed) = state.origins.write_in_order(id.as_str(), None, || {
        // A key pressed or a line filled in meanwhile, by whoever, either came first and is seen
        // as half-typed text below, or goes after the Return.
        let order = state.pane_order();
        let token = reachable(state, id, |builder| {
            let token = builder
                .take_far_offer()
                .filter(|token| shell_integration::set_up::line(token) == line)
                .ok_or_else(|| {
                    CommandError::new(
                        "far_shell_not_shown",
                        "This is not the line that was shown for the shell in this pane. Nothing \
                         was sent.",
                    )
                })?;
            builder.may_set_up().map_err(refused)?;
            builder.expect_far(&token, within);
            Ok(token)
        })?;
        // Not under the lock above: the pane's output waits for it, and a shell that cannot
        // print its echo stops reading.
        let keys = format!("{line}\r");
        let typed = match &front {
            Some(front) => state
                .tmux_write_if(&order, id, front, keys.as_bytes())
                .map(Some),
            None => (state.pane_write_now(&order, id, keys.as_bytes())).map(|()| None),
        };
        Ok::<_, CommandError>((token, typed.map_err(|e| CommandError::new("pty_write", e))?))
    })?;
    // Not while the order is held, which every pane's typing waits for.
    let why = match typed.map(|typed| typed.recv_timeout(within)) {
        None | Some(Ok(true)) => return Ok(token),
        Some(Ok(false)) => "The pane changed just before the line was typed. Nothing was sent.",
        Some(Err(_)) => "tmux did not say whether the line was typed.",
    };
    // No answer to it is waited for, so another line can be asked for.
    let _ = reachable(state, id, |builder| {
        builder.expect_far(&token, Duration::ZERO);
        Ok(())
    });
    Err(CommandError::new("far_shell_busy", why))
}

/// Wait for the shell to print a mark with `token`, or for the time [`send`] gave it to be over.
pub fn wait(state: &AppState, id: &PaneId, token: &str) -> Result<()> {
    loop {
        let of = |builder: &BlockBuilder| builder.far_answer(token);
        let in_tmux = (state.tmux_panes.read().get(id)).map(|pane| of(&pane.builder));
        let answer = in_tmux
            .or_else(|| (state.panes.read().get(id)).map(|pane| of(&pane.builder)))
            .unwrap_or(FarAnswer::Gone);
        let (code, why) = match answer {
            FarAnswer::Waiting => {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            }
            FarAnswer::Reporting => return Ok(()),
            FarAnswer::Gone => (
                "far_shell_gone",
                "The shell the line was sent to is not in this pane any more.",
            ),
            FarAnswer::Silent => (
                "far_shell_silent",
                "It did not work. The line was sent and the shell did not answer in time, so this \
                 pane draws no cards for it. It may be bash before 5.1 or another shell, or its \
                 settings may rule the line out.",
            ),
        };
        return Err(CommandError::new(code, why));
    }
}

/// The line that would set up the shell inside this pane's own, or why none can be sent now.
///
/// Off the main thread, because a pane of a tmux is asked about there.
#[tauri::command]
pub async fn far_shell_offer(state: State<'_, Arc<AppState>>, pane_id: String) -> Result<FarOffer> {
    let state = Arc::clone(&state);
    let pane = PaneId::from_external(pane_id);
    tauri::async_runtime::spawn_blocking(move || offer(&state, &pane))
        .await
        .map_err(|e| CommandError::new("far_shell_offer", e))?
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
        let token = send(&state, &pane, &line, ANSWER_WITHIN)?;
        wait(&state, &pane, &token)
    })
    .await
    .map_err(|e| CommandError::new("far_shell_set_up", e))?
}
