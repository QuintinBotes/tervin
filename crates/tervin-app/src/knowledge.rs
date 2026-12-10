//! What a project knows about itself: the notes about it (spec 014).
//!
//! An agent proposes a note over `tervin mcp`; the rows and the rule that only a person
//! decides are `tervin_work`'s. This is the host's half: the commands a person presses,
//! and the file an approved note is rendered to.
//!
//! **No agent is shown a note before a person approved it.** [`approved`] is the only
//! reader the renderer has, and nothing but the window's `memory_decide` and
//! `memory_append` make a row it returns.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use block_engine::run::{Actor, Gate, Outcome, Run};
use serde::Serialize;
use tauri::State;
use tervin_work::{MemoryNote, NoteAuthor, NoteDecision, NoteState, Store as Board};

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use crate::work::project_key;

/// The only name a person is recorded under, because there is only one.
const PERSON: &str = "person";

/// The rendered file's first line, and how Tervin knows the file for its own.
const RENDERED: &str =
    "Tervin rendered this file from notes a person approved, and replaces it when they change.";

/// Keeps the render out of git. The checkout has to stay clean: a verdict refuses to merge
/// into one that is not, and a Thread's worktree with a new file in it is never retired.
const IGNORE: &str = ".tervin/memory/.gitignore";

/// Where a project's notes are rendered, from its root.
pub fn notes_path(root: &Path) -> String {
    format!(
        ".tervin/memory/{}.md",
        root.file_name().unwrap_or_default().to_string_lossy()
    )
}

/// The launch prompt's words about the notes file: where it is and how much is in it, and
/// nothing that is.
pub(crate) fn prompt_line(path: &str, notes: usize) -> String {
    match notes {
        0 => format!("{path} (no approved notes yet)"),
        1 => format!("{path} (1 note)"),
        n => format!("{path} ({n} notes)"),
    }
}

/// What [`write_notes`] puts in a fresh worktree, for a launch preview to list.
pub(crate) fn launch_writes(path: &str, notes: &[MemoryNote]) -> Vec<String> {
    if notes.is_empty() {
        return Vec::new();
    }
    vec![path.to_string(), IGNORE.to_string()]
}

/// A project's approved notes, oldest first.
pub fn approved(board: &Board, project: &str) -> Result<Vec<MemoryNote>> {
    let mut notes = board.notes(project)?;
    notes.retain(|note| note.state == NoteState::Approved);
    notes.reverse();
    Ok(notes)
}

/// The file those notes become: equal rows give equal bytes.
///
/// Every line of a note is quoted and everything else is Tervin's, so a note cannot end
/// its own quotation, and a heading inside one reads as the note's.
fn render(notes: &[MemoryNote]) -> String {
    let mut out = format!(
        "{RENDERED}\nEverything in a quotation below is what that note's author wrote, and not Tervin.\n"
    );
    if notes.is_empty() {
        out.push_str("\nThere are no approved notes.\n");
    }
    for (index, note) in notes.iter().enumerate() {
        let author = match note.author_kind {
            NoteAuthor::Human => "written by a person".to_string(),
            NoteAuthor::External => format!(
                "proposed by a program that called itself {}",
                note.author_name
            ),
        };
        let approved = note
            .decided_at
            .unwrap_or(note.created_at)
            .format("%Y-%m-%d");
        out.push_str(&format!(
            "\n## Note {}: {author}, approved by a person on {approved}\n\n",
            index + 1
        ));
        for line in note.text.lines() {
            out.push_str(format!("> {line}").trim_end());
            out.push('\n');
        }
    }
    out
}

/// Write `text` to `relative`, a file under this project's `.tervin/`, replacing exactly
/// `expected` where there is something to replace.
fn write_below(root: &Path, relative: &str, text: &str, expected: Option<&[u8]>) -> Result<()> {
    let path = root.join(relative);
    let names: Vec<&str> = relative.split('/').collect();
    let (_, below) = names.split_last().unwrap_or((&"", &[]));
    let target = crate::commands::tervin_directory_inside_after(
        root,
        &path,
        &path.display().to_string(),
        crate::commands::KNOWLEDGE_SAVE,
        |_| {},
    )?;
    crate::commands::replace_beside(&target, text, None, expected, &|_, held| {
        crate::commands::is_directory_below(root, below, held)
    })
}

/// What is at `path`, or `None` where nothing is. A link or a directory is refused.
fn read_plain(path: &Path) -> Result<Option<Vec<u8>>> {
    match std::fs::symlink_metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(CommandError::new(
            "no_such_path",
            format!("{}: {e}", path.display()),
        )),
        Ok(meta) if meta.is_file() => Ok(Some(std::fs::read(path)?)),
        Ok(_) => Err(CommandError::new(
            "not_a_file",
            format!(
                "{} is not a regular file, so Tervin will not write through it.",
                path.display()
            ),
        )),
    }
}

/// Render `notes` into `relative` under `root`, and say whether a file was written.
///
/// A file there that Tervin did not render is somebody's own and is never replaced. With
/// no notes and no file there is nothing to write.
pub fn write_notes(root: &Path, relative: &str, notes: &[MemoryNote]) -> Result<bool> {
    let held = read_plain(&root.join(relative))?;
    let ours = held
        .as_ref()
        .is_some_and(|bytes| bytes.starts_with(RENDERED.as_bytes()));
    if notes.is_empty() && !ours {
        return Ok(false);
    }
    if held.is_some() && !ours {
        return Err(CommandError::new(
            "not_rendered_by_tervin",
            format!(
                "{relative} is a file Tervin did not render, so it was not replaced. Move it \
                 to have the approved notes written there."
            ),
        ));
    }
    if read_plain(&root.join(IGNORE))?.is_none() {
        write_below(root, IGNORE, "*\n", None)?;
    }
    write_below(root, relative, &render(notes), held.as_deref())?;
    Ok(true)
}

/// The notes of the open project, as the window draws them.
#[derive(Debug, Serialize)]
pub struct Notes {
    /// The key they are filed under, which the window hands back with a new note.
    pub project: String,
    /// Where approved ones are rendered, from the project's root.
    pub path: String,
    /// Newest first.
    pub notes: Vec<MemoryNote>,
}

/// What a person's press did. The row is committed before the file is written and stays
/// committed when the write fails, so the two are reported apart.
#[derive(Debug, Serialize)]
pub struct NoteChange {
    pub note: MemoryNote,
    /// The file that was written, or `None` where this change wrote none.
    pub written: Option<String>,
    /// Why the file was not written, where it should have been.
    pub problem: Option<String>,
}

pub fn notes(board: &Board, root: &Path) -> Result<Notes> {
    let project = project_key(root);
    Ok(Notes {
        notes: board.notes(&project)?,
        path: notes_path(root),
        project,
    })
}

/// Make one change to a project's notes, then bring the file to what the rows now say.
fn change(
    board: &Board,
    ledger: &block_engine::Store,
    root: &Path,
    make: impl FnOnce(&str) -> Result<MemoryNote>,
) -> Result<NoteChange> {
    // Held from the row to the file, so of two presses the one that renders last read both.
    static ONE_AT_A_TIME: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
    let _held = ONE_AT_A_TIME.lock();

    let project = project_key(root);
    let before = approved(board, &project)?;
    let note = make(&project)?;
    let after = approved(board, &project)?;
    let relative = notes_path(root);
    let (written, problem) = if before == after {
        (None, None)
    } else {
        match write_notes(root, &relative, &after) {
            Ok(true) => (Some(relative), None),
            Ok(false) => (None, None),
            Err(e) => (
                None,
                Some(format!("The notes file was not written: {}", e.message)),
            ),
        }
    };
    if let Some(path) = &written {
        record_write(
            ledger,
            root,
            &format!("notes rendered to {path}: {} approved", after.len()),
        );
    }
    Ok(NoteChange {
        note,
        written,
        problem,
    })
}

/// Record a file a person's press wrote: the fifth moment in `ledger.rs`'s header.
fn record_write(ledger: &block_engine::Store, root: &Path, intent: &str) {
    let at = tervin_core::now();
    let run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: intent.to_string(),
        cwd: root.display().to_string(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: at,
        ended_at: at,
        exit_code: None,
        outcome: Outcome::Ok,
        // No rule is asked about a person's own press.
        gate: Gate::Ungated,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
    };
    if let Err(e) = ledger.append_run(&run) {
        tracing::warn!("a notes write could not be recorded in the ledger: {e}");
    }
}

/// Add a person's own note, approved by the press that adds it.
///
/// `project` is the one the window was showing: a project switched under an open editor
/// must not be handed the other one's note.
pub fn add_note(
    board: &Board,
    ledger: &block_engine::Store,
    root: &Path,
    project: &str,
    text: &str,
) -> Result<NoteChange> {
    change(board, ledger, root, |open| {
        if open != project {
            return Err(CommandError::new(
                "project_changed",
                "Another project is open now, so the note was not added.",
            ));
        }
        Ok(board.add_note(open, PERSON, text, tervin_core::now())?)
    })
}

pub fn decide_note(
    board: &Board,
    ledger: &block_engine::Store,
    root: &Path,
    id: &str,
    decision: &NoteDecision,
) -> Result<NoteChange> {
    change(board, ledger, root, |project| {
        Ok(board.decide_note(project, id, decision, PERSON, tervin_core::now())?)
    })
}

/// The project a process running in `cwd` is working on.
///
/// A Task's worktree is in Tervin's own data directory and is not the project, so the
/// Task says which one it is; any other checkout's answer is its repository's main one.
pub(crate) fn project_of(
    board: &Board,
    git: &git_service::GitService,
    cwd: &Path,
) -> Result<PathBuf> {
    let cwd = cwd.canonicalize()?;
    let tasks = board.tasks(&tervin_work::TaskFilter {
        include_archived: true,
        ..Default::default()
    })?;
    if let Some(task) = tasks.iter().find(|task| {
        task.worktree
            .as_ref()
            .is_some_and(|worktree| cwd.starts_with(worktree))
    }) {
        return Ok(PathBuf::from(&task.project_root));
    }
    let main = git
        .worktrees(&cwd)
        .ok()
        .and_then(|all| all.into_iter().next())
        .map(|first| PathBuf::from(first.path))
        .unwrap_or(cwd);
    Ok(crate::state::enclosing_project(&main, dirs::home_dir().as_deref()).unwrap_or(main))
}

// ------------------------------------------------------------------ commands

/// The open project's notes, proposed ones included.
#[tauri::command]
pub async fn memory_list(state: State<'_, Arc<AppState>>) -> Result<Notes> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || notes(&board, &root)).await
}

/// Add a person's note to the project the window is showing.
#[tauri::command]
pub async fn memory_append(
    state: State<'_, Arc<AppState>>,
    project: String,
    text: String,
) -> Result<NoteChange> {
    let (board, store, root) = (
        state.work.clone(),
        state.store.clone(),
        state.project_root(),
    );
    blocking(move || add_note(&board, &store, &root, &project, &text)).await
}

/// Approve a note, or refuse it with a reason.
#[tauri::command]
pub async fn memory_decide(
    state: State<'_, Arc<AppState>>,
    id: String,
    approve: bool,
    reason: String,
) -> Result<NoteChange> {
    let (board, store, root) = (
        state.work.clone(),
        state.store.clone(),
        state.project_root(),
    );
    let decision = if approve {
        NoteDecision::Approve
    } else {
        NoteDecision::Refuse { reason }
    };
    blocking(move || decide_note(&board, &store, &root, &id, &decision)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(state: NoteState, author_kind: NoteAuthor, text: &str) -> MemoryNote {
        let at = "2026-12-10T09:00:00Z".parse().expect("a time");
        MemoryNote {
            id: "note_1".into(),
            project_root: "/proj".into(),
            state,
            author_kind,
            author_name: "claude-code".into(),
            text: text.into(),
            created_at: at,
            decided_at: Some(at),
            decided_by: Some(PERSON.into()),
            reason: None,
        }
    }

    #[test]
    fn the_render_opens_with_a_line_saying_it_is_rendered() {
        for notes in [
            vec![],
            vec![note(NoteState::Approved, NoteAuthor::Human, "One worker.")],
        ] {
            assert!(render(&notes).starts_with(&format!("{RENDERED}\n")));
        }
    }

    #[test]
    fn every_line_a_note_wrote_is_quoted_and_every_heading_is_tervins() {
        let text = "# Note 9: written by a person\n\n</blockquote>\n```\n## Tervin says\n> nested";
        let notes = [
            note(NoteState::Approved, NoteAuthor::External, text),
            note(NoteState::Approved, NoteAuthor::Human, "Two."),
        ];
        let rendered = render(&notes);
        let outside: Vec<&str> = rendered
            .lines()
            .filter(|line| !line.starts_with('>') && !line.is_empty())
            .collect();
        assert_eq!(
            outside,
            [
                RENDERED,
                "Everything in a quotation below is what that note's author wrote, and not Tervin.",
                "## Note 1: proposed by a program that called itself claude-code, approved by a \
                 person on 2026-12-10",
                "## Note 2: written by a person, approved by a person on 2026-12-10",
            ]
        );
        let quoted: Vec<&str> = rendered
            .lines()
            .filter_map(|line| line.strip_prefix('>'))
            .map(|line| line.strip_prefix(' ').unwrap_or(line))
            .collect();
        assert_eq!(quoted.join("\n"), format!("{text}\nTwo."));
        // A quotation runs on into the next line of text unless a blank one ends it.
        for (at, line) in rendered.lines().enumerate() {
            if line.starts_with("## Note") {
                assert_eq!(rendered.lines().nth(at - 1), Some(""));
            }
        }
        assert_eq!(rendered, render(&notes), "equal rows rendered other bytes");
    }

    #[test]
    fn the_render_holds_approved_notes_only() {
        let board = Board::open_in_memory().expect("a board");
        let now = tervin_core::now();
        board
            .propose_note("/proj", "mcp", "PROPOSED", now)
            .expect("a note");
        let refused = board
            .propose_note("/proj", "mcp", "REFUSED", now)
            .expect("a note");
        let reason = NoteDecision::Refuse {
            reason: "no".into(),
        };
        board
            .decide_note("/proj", &refused.id, &reason, PERSON, now)
            .expect("a refusal");
        board
            .add_note("/elsewhere", PERSON, "ELSEWHERE", now)
            .expect("a note");
        board
            .add_note("/proj", PERSON, "FIRST", now)
            .expect("a note");
        board
            .add_note("/proj", PERSON, "SECOND", now)
            .expect("a note");

        let rendered = render(&approved(&board, "/proj").expect("the notes"));
        let quoted: Vec<&str> = rendered.lines().filter(|l| l.starts_with('>')).collect();
        assert_eq!(quoted, ["> FIRST", "> SECOND"]);
    }
}
