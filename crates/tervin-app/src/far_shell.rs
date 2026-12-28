//! Setting up a shell inside a pane's own, with one line the person is shown and sends (#994).
//!
//! **This is the second place where a press in the window sends a Return**, after `steprunner.ts`,
//! and the argument is that one's. A picker's safeguard is reading the line at your prompt. This line is
//! four thousand characters in somebody else's shell, where nobody can read it, so the consent moves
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
//!
//! **The line also binds one key, which asks that shell what completes the line at its prompt**
//! (#1033). [`ask`] sends it, on ⌘E and only while that shell's prompt has the keys, and [`fill`]
//! types the rest of a word it offered, with no Return and only while nothing was written since.

use crate::commands::{CommandError, Result};
use crate::state::AppState;
use crate::tmux_cc::cards::{is_offered, Front, NotAlone};
use block_engine::far::{FarAnswer, FarOffered, FarOffers, FarRefusal, ASK_KEY};
use block_engine::BlockBuilder;
use parking_lot::MutexGuard;
use serde::Serialize;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::State;
use tervin_core::PaneId;

/// How long the shell has to answer. It draws its next prompt at once; the rest is the round trip,
/// and a slow prompt of the person's own on the other machine.
pub const ANSWER_WITHIN: Duration = Duration::from_secs(10);

/// How long a question may take: the four seconds the line gives it at most, and the way there and
/// back.
const OFFERS_WITHIN: Duration = Duration::from_secs(8);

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
        FarRefusal::NotSetUp => (
            "far_shell_not_set_up",
            "No shell in this pane was set up to answer.",
        ),
        FarRefusal::NoKey => (
            "far_shell_no_key",
            "The shell in here did not say that it can be asked for completions. Its own Tab still \
             works.",
        ),
        FarRefusal::StillAsked => (
            "far_shell_busy",
            "The shell in here has not answered the last question. Press Control-C at its prompt, \
             then try again.",
        ),
        FarRefusal::LineChanged => (
            "far_shell_changed",
            "The line at that prompt changed since the shell was asked. Ask again.",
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
        let typed = write(state, &order, id, front.as_ref(), keys.as_bytes())?;
        Ok::<_, CommandError>((token, typed))
    })?;
    was_typed(typed, within)
        .map(|()| token.clone())
        .inspect_err(|_| {
            // No answer to it is waited for, so another line can be asked for.
            let _ = reachable(state, id, |builder| {
                builder.expect_far(&token, Duration::ZERO);
                Ok(())
            });
        })
}

/// Whether tmux typed it, for a pane of the person's tmux.
type Typed = Option<std::sync::mpsc::Receiver<bool>>;

/// Write `data` to the pane, in a tmux only while it stands as `front` says.
fn write(
    state: &AppState,
    order: &MutexGuard<'_, ()>,
    id: &PaneId,
    front: Option<&Front>,
    data: &[u8],
) -> Result<Typed> {
    let typed = match front {
        Some(front) => state.tmux_write_if(order, id, front, data).map(Some),
        None => state.pane_write_now(order, id, data).map(|()| None),
    };
    typed.map_err(|e| CommandError::new("pty_write", e))
}

/// Not while the order is held, which every pane's typing waits for.
fn was_typed(typed: Typed, within: Duration) -> Result<()> {
    let why = match typed.map(|typed| typed.recv_timeout(within)) {
        None | Some(Ok(true)) => return Ok(()),
        Some(Ok(false)) => "The pane changed just before the line was typed. Nothing was sent.",
        Some(Err(_)) => "tmux did not say whether the line was typed.",
    };
    Err(CommandError::new("far_shell_busy", why))
}

/// Ask the set-up shell in `id` what completes the line at its prompt, and wait for its answer.
pub fn ask(state: &AppState, id: &PaneId, within: Duration) -> Result<FarOffers> {
    let front = alone_in_tmux(state, id)?;
    let typed = state.origins.write_in_order(id.as_str(), None, || {
        let order = state.pane_order();
        reachable(state, id, |builder| builder.ask_far().map_err(refused))?;
        Ok::<_, CommandError>(write(state, &order, id, front.as_ref(), ASK_KEY))
    })?;
    typed
        .and_then(|typed| was_typed(typed, within))
        .inspect_err(|_| {
            let _ = reachable(state, id, |builder| {
                builder.far_not_asked();
                Ok(())
            });
        })?;
    if let Some(pane) = state.tmux_panes.write().get_mut(id) {
        pane.asked = front;
    }
    let until = Instant::now() + within;
    loop {
        let answer = reachable(state, id, |builder| {
            builder.far_offered().map(|o| o.cloned()).map_err(refused)
        })?;
        let why = match answer {
            Some(FarOffered::Offers(offers)) => return Ok(offers),
            Some(FarOffered::TooSlow) => {
                "What completes this line there took more than three seconds, and was stopped."
            }
            Some(FarOffered::NotAsked) => {
                "Tervin does not ask that shell about a line that holds a `(`, a backquote or `${`, \
                 or more than one row, nor in vi's command mode. Its own Tab still works."
            }
            None if Instant::now() >= until => {
                "The shell in here did not answer in time. Press Control-C at its prompt if it does \
                 not take keys."
            }
            None => {
                std::thread::sleep(Duration::from_millis(20));
                continue;
            }
        };
        return Err(CommandError::new("far_shell_no_answer", why));
    }
}

/// Type `rest`, the rest of a word that shell offered, with no Return. Refused where anything was
/// written to the pane since it was asked.
pub fn fill(state: &AppState, id: &PaneId, rest: &str) -> Result<()> {
    // As the pane stood then, which tmux compares: another client's keys are not seen here.
    let front = alone_in_tmux(state, id)?
        .map(|_| {
            let mut panes = state.tmux_panes.write();
            panes.get_mut(id).and_then(|pane| pane.asked.take())
        })
        .map(|asked| asked.ok_or_else(|| refused(FarRefusal::LineChanged)))
        .transpose()?;
    let typed = state.origins.write_in_order(id.as_str(), None, || {
        let order = state.pane_order();
        reachable(state, id, |builder| {
            builder.may_fill_far(rest).map_err(refused)
        })?;
        write(state, &order, id, front.as_ref(), rest.as_bytes())
    })?;
    was_typed(typed, OFFERS_WITHIN)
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

/// What the set-up shell in this pane offers for the line at its prompt.
#[tauri::command]
pub async fn far_shell_complete(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
) -> Result<FarOffers> {
    let state = Arc::clone(&state);
    let pane = PaneId::from_external(pane_id);
    tauri::async_runtime::spawn_blocking(move || ask(&state, &pane, OFFERS_WITHIN))
        .await
        .map_err(|e| CommandError::new("far_shell_complete", e))?
}

/// Type the rest of a word it offered.
#[tauri::command]
pub async fn far_shell_fill(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    rest: String,
) -> Result<()> {
    let state = Arc::clone(&state);
    let pane = PaneId::from_external(pane_id);
    tauri::async_runtime::spawn_blocking(move || fill(&state, &pane, &rest))
        .await
        .map_err(|e| CommandError::new("far_shell_fill", e))?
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
