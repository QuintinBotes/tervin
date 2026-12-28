//! A line the person wrote in the text field at a pane's foot (#1032), given to the shell there.
//!
//! In this module because it is handed over with the same key, and answered for in the same way, as
//! a submit is. **No verb of the socket reaches it**, nothing of it is logged or audited, and no
//! dispatch is filed: it is the person's own typing, and the ledger names them.

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;
use terminal_core::job::line_editor;
use terminal_core::process::ChildProcess;
use tervin_core::PaneId;

use super::{ask, clear_line, taken, too_long_for_zsh, CtlDeps, Taken, CLEARED_WITHIN};
use crate::commands::{blocking, Result, LOCAL_HOST};
use crate::state::AppState;

/// What became of the question or of the line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "said", content = "why", rename_all = "snake_case")]
pub enum Said {
    /// A line can be taken now.
    Ready,
    /// Not at this moment, or it is not certain.
    NotNow,
    /// Not in this pane as it is.
    Never(Never),
    /// The shell accepted exactly that line.
    Ran,
    /// Nothing ran.
    Refused(Refused),
    /// The shell has not said, so it may have run.
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Never {
    /// tmux draws it, and which machine it is on is not known.
    Tmux,
    /// No zsh or bash of this Mac has said it has the key a line is handed over with.
    OtherShell,
    /// It has said that something else is in that key's place.
    KeyTaken,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Refused {
    /// A character a line editor or the hand-over reads as a key.
    Control,
    /// More than one line, in bash, which reads each as a command of its own.
    Lines,
    /// More than one line, where the terminal would not pass a line break as one.
    LineBreaks,
    TooLong,
    /// The pane is not at a prompt any more.
    NotNow,
    /// The shell did not answer that its line is empty.
    NotEmptied,
    /// The shell's line was not this one, by a widget of theirs or because it did not arrive whole.
    Changed,
}

/// How long a shell has between marking its prompt and reading at it. The window can ask before
/// this process has read the mark, and bash marks its prompt before readline takes the terminal.
const READS_WITHIN: Duration = Duration::from_millis(300);

/// The key `pane`'s shell takes a line with, and the process that shell is, where it can take one
/// now: by the marks, and by the kernel, which knows of a program that started a moment ago.
fn at_prompt(state: &AppState, pane: &PaneId) -> std::result::Result<(String, ChildProcess), Said> {
    if state.tmux_cc.holds(pane.as_str()) {
        return Err(Said::Never(Never::Tmux));
    }
    let key = {
        let panes = state.panes.read();
        let held = panes.get(pane).ok_or(Said::NotNow)?;
        let key = match held.builder.line_clearing().0 {
            Some(key @ ("zsh-takes" | "bash-takes")) => key.to_string(),
            Some(_) => return Err(Said::Never(Never::KeyTaken)),
            None => return Err(Said::Never(Never::OtherShell)),
        };
        let here = |(host, _)| host == LOCAL_HOST;
        let ended = held.exited || held.supervisor_lost.is_some();
        if ended || !held.builder.standing().is_some_and(here) {
            return Err(Said::NotNow);
        }
        key
    };
    if state.is_secure_input(pane) || state.moves.is_held(pane) {
        return Err(Said::NotNow);
    }
    let child = state.terminals.pane_child(pane).ok_or(Said::NotNow)?;
    match line_editor(&child) {
        Some(editor) if editor.reading => Ok((key, child)),
        _ => Err(Said::NotNow),
    }
}

/// Whether `pane` could take a line now. Writes nothing.
pub fn could(state: &AppState, pane: &PaneId) -> Said {
    let until = Instant::now() + READS_WITHIN;
    loop {
        match at_prompt(state, pane) {
            Err(Said::NotNow) if Instant::now() < until => {
                std::thread::sleep(Duration::from_millis(10));
            }
            Ok(_) => return Said::Ready,
            Err(why) => return why,
        }
    }
}

/// Have the shell in `pane` run exactly `text`, once, and answer what it said. Waits up to twice
/// [`CLEARED_WITHIN`] for it.
pub fn give(state: &Arc<AppState>, pane: &PaneId, text: &str) -> Said {
    let refused = Said::Refused;
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return refused(Refused::Control);
    }
    let (key, child) = match at_prompt(state, pane) {
        Ok(at) => at,
        Err(Said::NotNow) => return refused(Refused::NotNow),
        Err(why) => return why,
    };
    let zsh = key == "zsh-takes";
    let several = text.contains('\n');
    if several && !zsh {
        return refused(Refused::Lines);
    }
    if zsh && too_long_for_zsh(text) {
        return refused(Refused::TooLong);
    }
    let deps = CtlDeps::for_state(state, Arc::new(|_| {}), Arc::new(|_, _| {}));
    let row = |deps: &CtlDeps| {
        let mut rows = (deps.panes)().into_iter();
        rows.find(|row| row.id == pane.as_str())
    };
    let Some(at) = row(&deps) else {
        return refused(Refused::NotNow);
    };
    let Ok(emptied) = clear_line(&deps, pane.as_str(), &at.cwd, &at.host, text) else {
        return refused(Refused::NotEmptied);
    };
    let token = {
        // Nothing else reaches the pane between this look and the write.
        let order = state.pane_order();
        let unfit = ask::line_unfit(&deps, pane.as_str(), &at.cwd, &at.host).is_some()
            || emptied.gone(&deps, pane.as_str()).is_some();
        let Some(editor) = line_editor(&child).filter(|editor| editor.reading && !unfit) else {
            return refused(Refused::NotNow);
        };
        if several && !editor.swaps_returns {
            return refused(Refused::LineBreaks);
        }
        // While zsh reads, its terminal gives a Return as a line break and a line break as a
        // Return, so this is what arrives as the text. The length stays the same.
        let (bytes, token) = emptied.running(&text.replace('\n', "\r"));
        if state.pane_write_now(&order, pane, &bytes).is_err() {
            return refused(Refused::NotNow);
        }
        token
    };
    match taken(&deps, pane.as_str(), token.as_deref(), CLEARED_WITHIN) {
        Taken::Ran => Said::Ran,
        Taken::Refused => refused(Refused::Changed),
        Taken::Unknown => Said::Unknown,
    }
}

/// Without `text`, whether the pane could take a line now; with it, have its shell run it.
#[tauri::command]
pub async fn command_line(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    text: Option<String>,
) -> Result<Said> {
    let (state, pane) = (Arc::clone(&state), PaneId::from_external(pane_id));
    blocking(move || {
        Ok(match text {
            None => could(&state, &pane),
            Some(text) => give(&state, &pane, &text),
        })
    })
    .await
}
