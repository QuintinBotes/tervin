//! A line the person wrote in the text field at a pane's foot (#1032), given to the shell there.
//!
//! In this module because it is handed over with the same key, and answered for in the same way, as
//! a submit is. **No verb of the socket reaches it**, nothing of it is logged or audited, and no
//! dispatch is filed: it is the person's own typing, and the ledger names them.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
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
    /// The shell did not accept that line. Nothing ran, but for what [`Refused::Changed`] says.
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
    /// The widget is their code and had the line, so what it did with it is not known.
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

/// The panes whose shell is being given a line, and what else was written to each meanwhile.
///
/// From the first key that empties the line to the shell's answer nothing but that line reaches the
/// pane: a byte between would be part of it, or be wiped with what stood there. What the window
/// writes is kept and goes on after, because a program's question to the terminal is answered with
/// one. What is sent only because of where the pane stands is refused, as in a move.
#[derive(Default)]
pub struct Giving(Mutex<HashMap<PaneId, Vec<Vec<u8>>>>);

impl Giving {
    pub(crate) fn holds(&self, pane: &PaneId) -> bool {
        self.0.lock().contains_key(pane)
    }

    /// Keep `data` until the pane is let go. False where it is not held.
    pub(crate) fn keep(&self, pane: &PaneId, data: &[u8]) -> bool {
        let mut held = self.0.lock();
        let kept = held.get_mut(pane);
        kept.map(|kept| kept.push(data.to_vec())).is_some()
    }
}

/// One pane held for one line. Let go when it is dropped, whatever came of the line.
struct Held<'a> {
    state: &'a AppState,
    pane: &'a PaneId,
}

impl<'a> Held<'a> {
    /// `None` where another line is on its way there.
    fn new(state: &'a AppState, pane: &'a PaneId) -> Option<Self> {
        // The order first, so a write that has looked already is over.
        let _order = state.pane_order();
        let mut held = state.giving.0.lock();
        if held.contains_key(pane) {
            return None;
        }
        held.insert(pane.clone(), Vec::new());
        Some(Self { state, pane })
    }
}

impl Drop for Held<'_> {
    fn drop(&mut self) {
        let order = self.state.pane_order();
        let kept = self.state.giving.0.lock().remove(self.pane);
        for data in kept.into_iter().flatten() {
            if let Err(e) = self.state.pane_write_in(&order, self.pane, &data) {
                tracing::warn!("what was typed at a pane while its shell took a line is lost: {e}");
            }
        }
    }
}

/// Whether zsh's key for a line is there now, asked with a frame it refuses: a length that is not
/// the text's. The prompt's own report can be older than a `zle-line-init` of theirs, and without the
/// key each line of a longer text would be a Return at the prompt. This has none in it.
fn takes_now(state: &AppState, deps: &CtlDeps, pane: &PaneId, emptied: &super::Emptied) -> bool {
    let token = uuid::Uuid::new_v4().simple().to_string();
    let Some((before, after)) = emptied.clearing.takes else {
        return false;
    };
    let ask = [before, format!("{token} 1 ").as_bytes(), after].concat();
    let asked = {
        let _order = state.pane_order();
        // Past the pane's builder, which would count the key as a Return and the prompt as spent.
        !state.moves.is_held(pane) && state.terminals.write(pane, &ask).is_ok()
    };
    if !asked {
        return false;
    }
    if taken(deps, pane.as_str(), Some(&token), CLEARED_WITHIN) == Taken::Refused {
        return true;
    }
    // Unread, it stands on the line as text.
    let _ = (deps.pane_write)(pane.as_str(), emptied.clearing.keys);
    false
}

/// Have the shell in `pane` run exactly `text`, once, and answer what it said. Waits up to three
/// times [`CLEARED_WITHIN`] for it.
pub fn give(state: &Arc<AppState>, pane: &PaneId, text: &str) -> Said {
    let refused = Said::Refused;
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return refused(Refused::Control);
    }
    let Some(_held) = Held::new(state, pane) else {
        return refused(Refused::NotNow);
    };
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
    let mut deps = CtlDeps::for_state(state, Arc::new(|_| {}), Arc::new(|_, _| {}));
    let door = Arc::clone(state);
    deps.pane_write = Arc::new(move |pane, bytes| {
        let pane = PaneId::from_external(pane);
        door.pane_write_given(&door.pane_order(), &pane, bytes)
    });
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
    if several && !takes_now(state, &deps, pane, &emptied) {
        return refused(Refused::NotEmptied);
    }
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
        if state.moves.is_held(pane) || state.pane_write_given(&order, pane, &bytes).is_err() {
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
