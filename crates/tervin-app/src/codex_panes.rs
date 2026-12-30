//! Which Codex session a pane has open, so that it can be offered again after a restart (#1006).
//!
//! Codex does not say its session on the terminal, as Claude Code does. The process that has a
//! session open holds `thread-writer-locks/<uuid>.lock` in its Codex home, seen with 0.180.0 on
//! 2026-12-30 (`specs/pane-agents-1006/plan.md`), and that name is all that is read. After `/new`
//! it holds the old one and the new one, and nothing tells which is on screen, so then the
//! session is not known.
//!
//! The process is gone after a crash, so it is looked at while it runs and each window saves the
//! answer with its layout, where the session Claude Code named already is.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use terminal_core::job;
use terminal_core::process::{self, ChildProcess};
use tervin_core::PaneId;

use crate::agent_pause::LOOK_EVERY;
use crate::state::AppState;

/// Told to every window: for each pane that was looked at, the session it has open or null.
pub const SESSIONS_EVENT: &str = "pane://codex-sessions";

/// The one session the Codex in front of `child`'s terminal has open in `home`.
///
/// `None` for no Codex, for none or several sessions, for one in another home, where a plain
/// `codex resume` would not find it, and where the kernel would not say.
///
/// shortcut: only a program named `codex` that the pane's shell started, or that is the pane's own.
/// Codex from npm runs under `node`, which was not looked at; add it once somebody has.
pub fn open_session(child: &ChildProcess, home: &Path) -> Option<String> {
    let leader = job::leader(child)?;
    if process::doing(&leader).program.as_deref() != Some("codex") {
        return None;
    }
    let locks: HashSet<PathBuf> = process::open_files(&leader)?
        .into_iter()
        .filter(|path| {
            path.extension().is_some_and(|end| end == "lock")
                && (path.parent()).is_some_and(|dir| dir.ends_with("thread-writer-locks"))
        })
        .collect();
    let mut locks = locks.into_iter();
    let (Some(lock), None) = (locks.next(), locks.next()) else {
        return None;
    };
    if lock.parent() != Some(&home.join("thread-writer-locks")) {
        return None;
    }
    let id = lock.file_stem()?.to_str()?;
    // The length too: `try_parse` also takes a uuid in braces or without its hyphens.
    (id.len() == 36 && uuid::Uuid::try_parse(id).is_ok()).then(|| id.to_string())
}

/// The Codex home of a shell started from here, as the kernel names it: with no link in it.
fn home() -> Option<PathBuf> {
    let set = std::env::var_os("CODEX_HOME").filter(|home| !home.is_empty());
    let home = match set {
        Some(home) => PathBuf::from(home),
        None => dirs::home_dir()?.join(".codex"),
    };
    home.canonicalize().ok()
}

/// Look at every pane each [`LOOK_EVERY`] for as long as Tervin runs, and give `tell` what was
/// found. Nothing is looked at while the session is not saved, because nothing could be offered.
pub fn start(
    state: Arc<AppState>,
    tell: impl Fn(&BTreeMap<PaneId, Option<String>>) + Send + 'static,
) -> io::Result<()> {
    let run = move || {
        let mut children = HashMap::new();
        let mut told = false;
        loop {
            std::thread::sleep(LOOK_EVERY);
            if !crate::window::restore_enabled(&state.store) {
                continue;
            }
            let Some(home) = home() else {
                continue;
            };
            let found = look(&state, &mut children, &home);
            // Told each time and not on a change: a window that reloaded has forgotten it. Once
            // more after the last, to take that back.
            let any = found.values().any(Option::is_some);
            if any || told {
                tell(&found);
            }
            told = any;
        }
    };
    std::thread::Builder::new()
        .name("tervin-codex-panes".to_string())
        .spawn(run)
        .map(drop)
}

/// The session in `home` that each pane has open. A pane that ended or is out of reach is left out:
/// what was last seen of it stands. `children` is kept between two looks.
pub fn look(
    state: &AppState,
    children: &mut HashMap<PaneId, ChildProcess>,
    home: &Path,
) -> BTreeMap<PaneId, Option<String>> {
    let live: Vec<PaneId> = (state.panes.read().iter())
        .filter(|(_, pane)| !pane.exited && pane.supervisor_lost.is_none())
        .map(|(id, _)| id.clone())
        .collect();
    children.retain(|id, child| live.contains(id) && process::read(child.pid) == Some(*child));
    // The daemon is asked only about a pane that is new here.
    if live.iter().any(|id| !children.contains_key(id)) {
        for (id, child) in state.terminals.pane_children().unwrap_or_default() {
            children.extend(child.map(|child| (PaneId::from_external(&id), child)));
        }
    }
    live.into_iter()
        .filter_map(|id| {
            let found = open_session(children.get(&id)?, home);
            Some((id, found))
        })
        .collect()
}
