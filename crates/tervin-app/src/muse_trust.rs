//! What a person agreed to let Muse Code load from a project, and the sheet's reading of it
//! (spec 003 T030).
//!
//! `agent_runtime::muse::project_files` lists and hashes the files. Here is the answer: kept per
//! folder against the listing's digest, under a key of its own, so agreeing to a `.tervin/` says
//! nothing about it and it says nothing about a `.tervin/`. [`agreed`] is what the adapter asks
//! before every spawn, and an `Ok` from it is the only thing that passes `--trust-workspace`.

use crate::commands::CommandError;
use crate::state::AppState;
use agent_runtime::muse::project_files::{self, ProjectFiles};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Before [`crate::state::consent_key`]. It starts `workspace_dir.consent` because the database
/// counts the answers under every such key, and it is neither of the two prefixes a `.tervin/`
/// answer is kept under, so `is_consent_key` never takes one for the other.
pub const PREFIX: &str = "workspace_dir.consent_muse:";

/// One answer. Each file's digest is kept as well, to say which one a stale answer is about.
#[derive(Serialize, Deserialize)]
struct Agreed {
    digest: String,
    at: String,
    files: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Standing {
    /// Nobody agreed to anything here, or took it back.
    Unasked,
    /// The person agreed to these exact files.
    Given,
    /// They agreed, and the files are not those any more.
    Stale,
}

/// What the sheet shows.
#[derive(Debug, Clone, Serialize)]
pub struct MuseTrust {
    /// The folder Muse starts in.
    pub root: String,
    #[serde(flatten)]
    pub read: ProjectFiles,
    pub agreeable: bool,
    pub standing: Standing,
    pub at: Option<String>,
    /// The project whose answer stands here, for a checkout Tervin cut from it.
    pub through: Option<String>,
    pub changed: Vec<String>,
    pub added: Vec<String>,
    pub removed: Vec<String>,
    /// Handed back with an answer, so one given or taken back since in another window stands.
    pub revision: i64,
}

fn key(folder: &Path) -> String {
    format!("{PREFIX}{}", crate::state::consent_key(folder))
}

/// `folder`, resolved, and the same place in the project Tervin cut its checkout from. Git says
/// that it still is one: the record names a path, and another repository can stand there since.
fn places(state: &AppState, folder: &Path) -> (PathBuf, Option<PathBuf>) {
    let folder = std::fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
    let project = state
        .project_place(&folder)
        .and_then(|at| std::fs::canonicalize(at).ok())
        .filter(|at| *at != folder)
        .filter(|at| {
            let top = state.git.repo_root(&folder);
            top.is_some_and(|top| state.git.is_checkout_of(&top, at))
        });
    (folder, project)
}

/// The answer kept for `folder`. One that cannot be read back is none, which asks again.
fn kept(state: &AppState, folder: &Path) -> Option<Agreed> {
    serde_json::from_str(&state.store.kv_get(&key(folder)).ok().flatten()?).ok()
}

/// How the answer for `folder`, or for the project its checkout is of, stands on `digest`: a
/// match in either, else the nearer one there is.
fn standing(
    state: &AppState,
    folder: &Path,
    project: Option<&Path>,
    digest: &str,
) -> Option<(Agreed, Option<PathBuf>)> {
    let own = kept(state, folder).map(|a| (a, None));
    let theirs = project.and_then(|at| Some((kept(state, at)?, Some(at.to_path_buf()))));
    let mut both = own.into_iter().chain(theirs);
    let first = both.next()?;
    if first.0.digest == digest {
        return Some(first);
    }
    Some(
        both.next()
            .filter(|a| a.0.digest == digest)
            .unwrap_or(first),
    )
}

/// How often an answer that decides here was given or taken back. Each count only rises, so the
/// sum says whether either has moved.
fn revision(state: &AppState, folder: &Path, project: Option<&Path>) -> Result<i64, CommandError> {
    let mut sum = 0;
    for at in std::iter::once(folder).chain(project) {
        sum += state.store.consent_read(&key(at))?.1;
    }
    Ok(sum)
}

/// Read what Muse may load in `folder` and how the person's answer stands on it.
pub fn look(state: &AppState, folder: &Path) -> Result<MuseTrust, CommandError> {
    let (folder, project) = places(state, folder);
    // Before the files: an answer given while they are read is then newer than this revision.
    let revision = revision(state, &folder, project.as_deref())?;
    let read = project_files::read(&folder);
    let mut view = MuseTrust {
        root: folder.display().to_string(),
        agreeable: read.agreeable(),
        standing: Standing::Unasked,
        at: None,
        through: None,
        changed: Vec::new(),
        added: Vec::new(),
        removed: Vec::new(),
        revision,
        read,
    };
    let Some((agreed, through)) = standing(state, &folder, project.as_deref(), &view.read.digest)
    else {
        return Ok(view);
    };
    let stands = agreed.digest == view.read.digest && view.agreeable;
    view.standing = if stands {
        Standing::Given
    } else {
        Standing::Stale
    };
    view.at = Some(agreed.at);
    view.through = through.map(|at| at.display().to_string());
    if !stands {
        let mut before = agreed.files;
        for file in &view.read.files {
            match before.remove(&file.path) {
                None => view.added.push(file.path.clone()),
                Some(was) if was != fingerprint(file) => view.changed.push(file.path.clone()),
                Some(_) => {}
            }
        }
        view.removed = before.into_keys().collect();
    }
    Ok(view)
}

/// One file as the answer keeps it: its bytes, and where it leads if it is a link.
fn fingerprint(file: &project_files::ProjectFile) -> String {
    match &file.link {
        Some(to) => format!("{} {to}", file.digest),
        None => file.digest.clone(),
    }
}

/// Agree to exactly the files the sheet showed (`Some(digest)`), or take the answer it showed back.
///
/// `folder` is the sheet's `root`, already resolved. One that now leads elsewhere is refused: the
/// answer would be kept for a folder the sheet did not name.
pub fn answer(
    state: &AppState,
    folder: &Path,
    digest: Option<&str>,
    revision: i64,
) -> Result<MuseTrust, CommandError> {
    if std::fs::canonicalize(folder).ok().as_deref() != Some(folder) {
        return Err(CommandError::new(
            "folder_moved",
            "This folder is not where it was when you read the list. Nothing was changed. Look at \
             the list again.",
        ));
    }
    let Some(shown) = digest else {
        let (folder, project) = places(state, folder);
        let digest = project_files::read(&folder).digest;
        let stood = standing(state, &folder, project.as_deref(), &digest);
        let stood = stood.map(|(agreed, _)| agreed.digest);
        // The answer the sheet showed, wherever it was given, or the checkout would start trusted
        // on the other one of the same files. An answer to other files is another answer. The
        // folder's own is counted where there is none, so a sheet still open cannot give one.
        for at in std::iter::once(&folder).chain(&project) {
            let this = kept(state, at).map(|agreed| agreed.digest);
            if this == stood && (this.is_some() || *at == folder) {
                state.store.consent_withdraw(&key(at))?;
            }
        }
        return look(state, &folder);
    };
    // Before the files are read again: a fingerprint can take as long as the person does.
    crate::commands::confirm_loosening(
        state,
        "let Muse Code run this project's hooks and MCP servers",
    )?;
    let moved = || {
        CommandError::new(
            "consent_withdrawn",
            "This was answered here or in another window after you read the list. Nothing was \
             agreed to. Look at the list again.",
        )
    };
    let now = look(state, folder)?;
    if now.root != folder.display().to_string() || now.read.digest != shown {
        return Err(CommandError::new(
            "consent_stale",
            "The files changed after you read the list. Nothing was agreed to. Look at the list again.",
        ));
    }
    if !now.agreeable {
        return Err(CommandError::new(
            "not_agreeable",
            "There is nothing here that can be agreed to. Nothing was changed.",
        ));
    }
    let agreed = Agreed {
        digest: now.read.digest,
        at: tervin_core::now().to_rfc3339(),
        files: (now.read.files.iter())
            .map(|f| (f.path.clone(), fingerprint(f)))
            .collect(),
    };
    let key = key(folder);
    let own = state.store.consent_read(&key)?.1;
    // Both counts here, and the folder's own again inside the write.
    if self::revision(state, folder, places(state, folder).1.as_deref())? != revision {
        return Err(moved());
    }
    let json =
        serde_json::to_string(&agreed).map_err(|e| CommandError::new("store", e.to_string()))?;
    if !state.store.consent_grant(&key, own, &json)? {
        return Err(moved());
    }
    look(state, folder)
}

/// The digest a session in `folder` may be trusted on, or why it starts untrusted, as a sentence
/// that follows a colon.
pub fn agreed(state: &AppState, folder: &Path, resume: Option<&str>) -> Result<String, String> {
    if let Some(session) = resume {
        ran_here(state, folder, session)?;
    }
    let view = look(state, folder)
        .map_err(|e| format!("your answer could not be read ({}).", e.message))?;
    match view.standing {
        Standing::Given => Ok(view.read.digest),
        Standing::Stale => {
            Err("the files are not, or cannot be read as, the ones you agreed to.".into())
        }
        Standing::Unasked if view.read.files.is_empty() && view.read.problems.is_empty() => {
            Err("Tervin found none in this folder.".into())
        }
        Standing::Unasked => Err("you have not agreed to them.".into()),
    }
}

/// Whether every Thread Tervin has of `session` ran in `folder`. `session/resume` names no
/// folder: Muse opens the session's own, which could be one nobody agreed to anything about.
fn ran_here(state: &AppState, folder: &Path, session: &str) -> Result<(), String> {
    let here = std::fs::canonicalize(folder).ok();
    let ran = state
        .store
        .threads_of_session(session)
        .map_err(|e| format!("the record of this session could not be read ({e})."))?;
    let same = |cwd: &str| here.is_some() && std::fs::canonicalize(cwd).ok() == here;
    if !ran.is_empty() && ran.iter().all(|thread| same(&thread.cwd)) {
        return Ok(());
    }
    Err("Tervin has no record that this session ran in this folder.".into())
}
