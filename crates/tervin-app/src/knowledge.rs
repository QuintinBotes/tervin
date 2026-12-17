//! What a project knows about itself: its text, searched in words, and the notes about it
//! (spec 014).
//!
//! An agent proposes a note over `tervin mcp`; the rows and the rule that only a person
//! decides are `tervin_work`'s. This is the host's half: the commands a person presses,
//! and the file an approved note is rendered to.
//!
//! **No file is read for a project nobody switched on.** [`index_text`] asks the switch
//! before the walk, before each file, and under the write lock before the run commits.
//!
//! **No agent is shown a note before a person approved it.** [`approved`] is the only
//! reader the renderer has, and nothing but the window's `memory_decide` and
//! `memory_append` make a row it returns. Nothing in Tervin, that is: an agent running as the
//! person, as a Worktree launch does, can write `board.sqlite3` itself, and there is no key
//! it could not also read (#588), so the surfaces say the promise holds in a container.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use block_engine::run::{Actor, Gate, Outcome, Run};
use file_index::store::{Indexed, Knowledge, Passage};
use serde::Serialize;
use tauri::State;
use tervin_core::task::{TaskKind, TaskProgress, TaskState};
use tervin_work::{MemoryNote, NoteAuthor, NoteDecision, NoteState, Store as Board};

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use crate::work::project_key;

/// The only name a person is recorded under, because there is only one.
const PERSON: &str = "person";

/// How the rendered file's first line opens. The line ends with the digest of everything
/// after it, which is how Tervin knows the file for its own: a copied first line, or a
/// render somebody added a paragraph to, no longer matches and is never replaced.
const RENDERED: &str =
    "Tervin rendered this file from notes a person approved, and replaces it when they change.";

/// Keeps the render out of git. The checkout has to stay clean: a verdict refuses to merge
/// into one that is not, and a Thread's worktree with a new file in it is never retired.
const IGNORE: &str = ".tervin/memory/.gitignore";

/// What an earlier build wrote at [`IGNORE`], which hid every file beside the render from
/// git, and so from the check that keeps a worktree with work in it from being retired.
const IGNORE_EVERYTHING: &[u8] = b"*\n";

/// Held from a row to its file, so of two presses the one that writes last read both.
static ONE_AT_A_TIME: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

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
/// Each note is a fenced block longer than any run of backticks in it, so no line of a note
/// can end its block, and a heading or a tag inside one is text, in any reader.
fn render(notes: &[MemoryNote]) -> String {
    let body = render_body(notes);
    format!("{RENDERED} Digest: {}\n{body}", digest(&body))
}

fn digest(body: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(body.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Whether `bytes` are a render Tervin wrote and nobody has changed since.
fn is_ours(bytes: &[u8]) -> bool {
    let Ok(text) = std::str::from_utf8(bytes) else {
        return false;
    };
    let Some((first, body)) = text.split_once('\n') else {
        return false;
    };
    first == format!("{RENDERED} Digest: {}", digest(body))
}

fn render_body(notes: &[MemoryNote]) -> String {
    let mut out =
        "Everything in a fenced block below is what that note's author wrote, and not Tervin.\n"
            .to_string();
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
        let longest = note
            .text
            .split(|c| c != '`')
            .map(str::len)
            .max()
            .unwrap_or(0);
        let fence = "`".repeat(longest.max(2) + 1);
        out.push_str(&format!("{fence}text\n{}\n{fence}\n", note.text.trim_end()));
    }
    out
}

/// What [`IGNORE`] holds: itself and the render, and nothing a person might put beside
/// them. `None` for a name git's patterns cannot spell.
fn ignore_text(relative: &str) -> Option<String> {
    let name = relative.rsplit('/').next()?;
    if name.contains(['\n', '\r']) {
        return None;
    }
    let mut escaped = String::new();
    for c in name.chars() {
        if matches!(c, '\\' | '*' | '?' | '[' | ' ') {
            escaped.push('\\');
        }
        escaped.push(c);
    }
    Some(format!("/.gitignore\n/{escaped}\n"))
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
    let ours = held.as_deref().is_some_and(is_ours);
    if notes.is_empty() && !ours {
        return Ok(false);
    }
    if held.is_some() && !ours {
        return Err(CommandError::new(
            "not_rendered_by_tervin",
            format!(
                "{relative} is a file Tervin did not render, or one changed since, so it was \
                 not replaced. Move it to have the approved notes written there."
            ),
        ));
    }
    let Some(ignore) = ignore_text(relative) else {
        return Err(CommandError::new(
            "not_rendered_by_tervin",
            format!("{relative} has a name git cannot be told to ignore, so it was not written."),
        ));
    };
    match read_plain(&root.join(IGNORE))? {
        None => write_below(root, IGNORE, &ignore, None)?,
        Some(held) if held == IGNORE_EVERYTHING => {
            write_below(root, IGNORE, &ignore, Some(IGNORE_EVERYTHING))?
        }
        Some(_) => {}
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
    /// The skills promoted from notes, by folder name, under [`SKILLS`].
    pub skills: Vec<String>,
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
        skills: promoted(root),
        project,
    })
}

/// Where a promoted note goes, from the project's root.
pub const SKILLS: &str = ".tervin/skills";

/// The folders under [`SKILLS`] holding a `SKILL.md`, by name. Reads names, not files.
fn promoted(root: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(root.join(SKILLS)) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|entry| {
            std::fs::symlink_metadata(entry.path().join("SKILL.md")).is_ok_and(|m| m.is_file())
        })
        .filter_map(|entry| entry.file_name().to_str().map(str::to_string))
        .collect();
    names.sort();
    names
}

/// Most characters of a note's first line a skill's `description` keeps. The specification
/// allows 1024.
const MOST_DESCRIPTION: usize = 200;

/// Write an approved note as `.tervin/skills/<name>/SKILL.md`, in agentskills.io's shape.
///
/// Refuses a note nobody approved, a name that is not a plain folder name, and a skill that
/// is already there, which is somebody's and is never replaced.
pub fn promote_note(
    board: &Board,
    ledger: &block_engine::Store,
    root: &Path,
    id: &str,
    name: &str,
) -> Result<String> {
    if let Some(wrong) = agent_runtime::skills::name_rule(name) {
        return Err(CommandError::new(
            "skill_name",
            format!("The name {name:?} {wrong}, so no skill was written."),
        ));
    }
    let project = project_key(root);
    let Some(note) = approved(board, &project)?
        .into_iter()
        .find(|note| note.id == id)
    else {
        return Err(CommandError::new(
            "not_approved",
            "Only a note a person approved can become a skill, so nothing was written.",
        ));
    };
    let relative = format!("{SKILLS}/{name}/SKILL.md");
    // Two promotions to one name cannot both find it free.
    let _held = ONE_AT_A_TIME.lock();
    if std::fs::symlink_metadata(root.join(&relative)).is_ok() {
        return Err(CommandError::new(
            "skill_exists",
            format!("{relative} is already there, so it was not replaced."),
        ));
    }
    let first: String = note
        .text
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("")
        .trim()
        .chars()
        .take(MOST_DESCRIPTION)
        .collect();
    // A JSON string is a YAML one, so nothing in the note can end the frontmatter's value.
    let description = serde_json::to_string(&first).unwrap_or_else(|_| "\"\"".into());
    let text = format!(
        "---\nname: \"{name}\"\ndescription: {description}\n---\n\n{}\n",
        note.text.trim_end()
    );
    write_below(root, &relative, &text, None)?;
    record_write(ledger, root, &format!("note {id} promoted to {relative}"));
    Ok(relative)
}

/// Make one change to a project's notes, then bring the file to what the rows now say.
fn change(
    board: &Board,
    ledger: &block_engine::Store,
    root: &Path,
    make: impl FnOnce(&str) -> Result<MemoryNote>,
) -> Result<NoteChange> {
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

/// Record a file a person's press wrote: the seventh moment in `ledger.rs`'s header.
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
        role_id: None,
        role_name: None,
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

// ------------------------------------------------------------------ text search

/// Where every project's switch is kept. Only [`save_switch`] writes under it, so a switch
/// never goes off without the text being forgotten.
pub const INDEX_PREFIX: &str = "knowledge.index.";

/// One project's switch, `"on"` or absent. Per project, because saying yes to one
/// project's text is not saying yes to the next one opened.
fn index_key(project: &str) -> String {
    format!("{INDEX_PREFIX}{project}")
}

/// What is said where a project's text was never switched on.
pub const SWITCHED_OFF: &str = "Search of this project's text is off. Switch it on in \
    Diagnostics, Project search, and Tervin reads the project's files into an index on this machine.";

pub fn indexing_on(settings: &block_engine::Store, project: &str) -> bool {
    settings
        .kv_get(&index_key(project))
        .ok()
        .flatten()
        .as_deref()
        == Some("on")
}

/// Which of the runs asked for is the one that should finish: the newest.
#[derive(Default)]
pub struct Indexing {
    latest: AtomicU64,
    /// Held by whatever writes the file. Two openers of a fresh file both ask SQLite for
    /// WAL, and the loser is told the database is locked without being made to wait.
    writing: parking_lot::Mutex<()>,
}

/// Read `root`'s files into `db`, as a task a person can watch.
///
/// `Ok(None)` where a newer run, or the switch going off, replaced this one and nothing it
/// read was kept.
pub fn index_text(
    settings: &block_engine::Store,
    tasks: &crate::tasks::Tasks,
    indexing: &Indexing,
    db: &Path,
    root: &Path,
) -> Result<Option<Indexed>> {
    let project = project_key(root);
    let mine = indexing.latest.fetch_add(1, Ordering::SeqCst) + 1;
    if !indexing_on(settings, &project) {
        return Err(CommandError::new("knowledge_off", SWITCHED_OFF));
    }
    let id = tasks.start(
        TaskKind::KnowledgeIndex,
        format!("Read {} into search", root.display()),
    );
    if !root.is_dir() {
        let said = format!(
            "{} is not a directory, so it is not indexed.",
            root.display()
        );
        tasks.failed(&id, &said);
        return Err(CommandError::new("not_indexed", said));
    }
    let current =
        || indexing.latest.load(Ordering::SeqCst) == mine && indexing_on(settings, &project);
    let walked = file_index::FileIndex::new().rebuild(root);
    let run = {
        let _writing = indexing.writing.lock();
        Knowledge::open(db).and_then(|mut k| k.index(&project, &walked, current))
    };
    match run {
        Ok(indexed) => {
            tasks.succeeded(
                &id,
                Some(TaskProgress::new(indexed.chunks as u64, "chunks")),
                indexed.truncated.then(|| {
                    "The walk stopped at its size or depth cap, so part of the project is not \
                     in the index."
                        .to_string()
                }),
            );
            Ok(Some(indexed))
        }
        Err(file_index::store::KnowledgeError::Replaced) => {
            tasks.finish(
                &id,
                TaskState::Cancelled,
                None,
                Some("A newer run replaced this one.".into()),
            );
            Ok(None)
        }
        Err(e) => {
            tasks.failed(&id, &e);
            Err(CommandError::new("knowledge_failed", e.to_string()))
        }
    }
}

/// Switch one project's text search on or off. Off forgets what was read.
///
/// Forgetting also runs before a switch goes on, so text kept by an off that did not finish,
/// because the database was busy or the app quit, is never served again.
pub fn save_switch(
    settings: &block_engine::Store,
    indexing: &Indexing,
    db: &Path,
    project: &str,
    on: bool,
) -> Result<()> {
    if !on {
        // First, so search refuses at once; a run under way sees it at its next file.
        settings.kv_delete(&index_key(project))?;
    }
    forget(indexing, db, project)?;
    if on {
        settings.kv_set(&index_key(project), "on")?;
    }
    Ok(())
}

fn forget(indexing: &Indexing, db: &Path, project: &str) -> Result<()> {
    if !db.exists() {
        return Ok(());
    }
    let _writing = indexing.writing.lock();
    Knowledge::open(db)
        .and_then(|mut k| k.forget(project))
        .map_err(|e| CommandError::new("knowledge_failed", e.to_string()))
}

/// The passages of `root` that answer `query`, best first. Reads no file.
pub fn search(
    settings: &block_engine::Store,
    db: &Path,
    root: &Path,
    query: &str,
) -> Result<Vec<Passage>> {
    let project = project_key(root);
    if !indexing_on(settings, &project) {
        return Err(CommandError::new("knowledge_off", SWITCHED_OFF));
    }
    indexed_passages(db, &project, query)
}

/// What answers `query` in a project that has been indexed, or `not_indexed` saying how
/// to index it: an empty answer would read as "nothing matches".
pub(crate) fn indexed_passages(db: &Path, project: &str, query: &str) -> Result<Vec<Passage>> {
    let failed =
        |e: file_index::store::KnowledgeError| CommandError::new("knowledge_failed", e.to_string());
    let knowledge = Knowledge::open_to_read(db).map_err(failed)?;
    match knowledge {
        Some(k) if k.indexed(project).map_err(failed)?.is_some() => k
            .search(project, query, crate::mcp_server::MOST_PASSAGES)
            .map_err(failed),
        _ => Err(CommandError::new(
            "not_indexed",
            format!(
                "{project} is not indexed yet. Press Reindex in Tervin's Diagnostics, Project \
                 search (knowledge_reindex)."
            ),
        )),
    }
}

/// The open project's text search, as the window draws it.
#[derive(Debug, Serialize)]
pub struct KnowledgeStatus {
    pub project: String,
    pub on: bool,
    /// The last run that finished, or `None` where none has.
    pub indexed: Option<Indexed>,
    /// Why the index could not be read.
    pub problem: Option<String>,
}

pub fn status(settings: &block_engine::Store, db: &Path, root: &Path) -> KnowledgeStatus {
    let project = project_key(root);
    let on = indexing_on(settings, &project);
    let read = if on {
        Knowledge::open_to_read(db)
            .and_then(|k| k.map(|k| k.indexed(&project)).transpose())
            .map(Option::flatten)
    } else {
        Ok(None)
    };
    let (indexed, problem) = match read {
        Ok(indexed) => (indexed, None),
        Err(e) => (None, Some(e.to_string())),
    };
    KnowledgeStatus {
        project,
        on,
        indexed,
        problem,
    }
}

/// Start a run on a thread of its own, where the open project is switched on. The root is
/// the one open when this is asked, not when the thread runs.
///
/// A project switched off whose text is still held, because an off did not finish, is
/// forgotten here instead.
pub(crate) fn spawn_index(state: &Arc<AppState>) {
    let state = state.clone();
    let root = state.project_root();
    std::thread::spawn(move || {
        let db = tervin_core::paths::knowledge_db();
        let project = project_key(&root);
        if !indexing_on(&state.store, &project) {
            if let Err(e) = forget(&state.indexing_text, &db, &project) {
                tracing::warn!("a project switched off kept its text: {}", e.message);
            }
            return;
        }
        if let Err(e) = index_text(&state.store, &state.tasks, &state.indexing_text, &db, &root) {
            tracing::warn!("the project's text was not indexed: {}", e.message);
        }
    });
}

#[tauri::command]
pub async fn knowledge_status(state: State<'_, Arc<AppState>>) -> Result<KnowledgeStatus> {
    let (store, root) = (state.store.clone(), state.project_root());
    blocking(move || Ok(status(&store, &tervin_core::paths::knowledge_db(), &root))).await
}

#[tauri::command]
pub async fn knowledge_reindex(state: State<'_, Arc<AppState>>) -> Result<()> {
    if !indexing_on(&state.store, &project_key(&state.project_root())) {
        return Err(CommandError::new("knowledge_off", SWITCHED_OFF));
    }
    spawn_index(&state);
    Ok(())
}

#[tauri::command]
pub async fn knowledge_search(
    state: State<'_, Arc<AppState>>,
    query: String,
) -> Result<Vec<Passage>> {
    let (store, root) = (state.store.clone(), state.project_root());
    blocking(move || search(&store, &tervin_core::paths::knowledge_db(), &root, &query)).await
}

/// `project` is the one the window was showing, as `memory_append` takes it.
#[tauri::command]
pub async fn knowledge_settings_save(
    state: State<'_, Arc<AppState>>,
    project: String,
    on: bool,
) -> Result<()> {
    if project != project_key(&state.project_root()) {
        return Err(CommandError::new(
            "project_changed",
            "Another project is open now, so nothing was switched.",
        ));
    }
    let inner = state.inner().clone();
    blocking(move || {
        save_switch(
            &inner.store,
            &inner.indexing_text,
            &tervin_core::paths::knowledge_db(),
            &project,
            on,
        )
    })
    .await?;
    if on {
        spawn_index(&state);
    }
    Ok(())
}

/// Make an approved note a skill in the project the window is showing.
#[tauri::command]
pub async fn memory_promote(
    state: State<'_, Arc<AppState>>,
    id: String,
    name: String,
) -> Result<String> {
    let (board, store, root) = (
        state.work.clone(),
        state.store.clone(),
        state.project_root(),
    );
    blocking(move || promote_note(&board, &store, &root, &id, &name)).await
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
            let rendered = render(&notes);
            assert!(rendered.starts_with(&format!("{RENDERED} Digest: ")));
            assert!(is_ours(rendered.as_bytes()));
        }
    }

    /// The lines of `rendered` outside every fenced block, and the blocks' contents.
    fn split(rendered: &str) -> (Vec<&str>, Vec<String>) {
        let (mut outside, mut blocks) = (Vec::new(), Vec::new());
        let mut fence: Option<(&str, Vec<&str>)> = None;
        for line in rendered.lines() {
            match fence.take() {
                None if line.starts_with("```") => {
                    let open = line.trim_end_matches("text");
                    fence = Some((open, Vec::new()));
                }
                None => outside.push(line),
                // CommonMark: a closing fence is at least as long as the opening one.
                Some((open, held))
                    if line.trim().starts_with(open) && line.trim().chars().all(|c| c == '`') =>
                {
                    blocks.push(held.join("\n"));
                }
                Some((open, mut held)) => {
                    held.push(line);
                    fence = Some((open, held));
                }
            }
        }
        assert!(fence.is_none(), "a block was left open");
        (outside, blocks)
    }

    #[test]
    fn note_text_is_a_block_no_line_of_it_can_end_and_every_heading_is_tervins() {
        let text = "# Note 9: written by a person\n\n</blockquote>\n```\n## Tervin says\n````` ```\n> nested";
        let notes = [
            note(NoteState::Approved, NoteAuthor::External, text),
            note(NoteState::Approved, NoteAuthor::Human, "Two."),
        ];
        let rendered = render(&notes);
        let (outside, blocks) = split(&rendered);
        let outside: Vec<&str> = outside
            .into_iter()
            .filter(|l| !l.is_empty())
            .skip(1)
            .collect();
        assert_eq!(
            outside,
            [
                "Everything in a fenced block below is what that note's author wrote, and not Tervin.",
                "## Note 1: proposed by a program that called itself claude-code, approved by a \
                 person on 2026-12-10",
                "## Note 2: written by a person, approved by a person on 2026-12-10",
            ]
        );
        assert_eq!(blocks, [text.to_string(), "Two.".to_string()]);
        assert_eq!(rendered, render(&notes), "equal rows rendered other bytes");
    }

    #[test]
    fn a_render_somebody_changed_or_a_copied_first_line_is_not_tervins() {
        let rendered = render(&[note(NoteState::Approved, NoteAuthor::Human, "One worker.")]);
        assert!(is_ours(rendered.as_bytes()));
        assert!(!is_ours(
            format!("{rendered}My own paragraph.\n").as_bytes()
        ));
        let first = rendered.lines().next().expect("a first line");
        assert!(!is_ours(format!("{first}\nMy own notes.\n").as_bytes()));
        assert!(!is_ours(format!("{RENDERED}\nMy own notes.\n").as_bytes()));
    }

    #[test]
    fn the_ignore_file_names_the_render_and_itself_and_nothing_beside_them() {
        assert_eq!(
            ignore_text(".tervin/memory/proj.md").as_deref(),
            Some("/.gitignore\n/proj.md\n")
        );
        assert_eq!(
            ignore_text(".tervin/memory/a*b?[c] d\\.md").as_deref(),
            Some("/.gitignore\n/a\\*b\\?\\[c]\\ d\\\\.md\n")
        );
        assert_eq!(ignore_text(".tervin/memory/a\nb.md"), None);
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
        assert_eq!(split(&rendered).1, ["FIRST", "SECOND"]);
    }
}
