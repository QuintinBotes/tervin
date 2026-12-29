//! Extensions a person installed: the copies, the answers that stand for them, and what they add
//! (spec 058, slice 1).
//!
//! Palettes, workflows and saved commands are read by `block_engine::extension`. Nothing in this
//! module runs anything: a program is `extension_program.rs`'s, on a press of its own; a workflow
//! reaches a pane by the route a project's does, step by step through Tervin Rules, and a saved
//! command is typed with no Return.
//!
//! **For the person, never the project.** The copies are in [`dir`], under Tervin's own data. No
//! function here is given the open project, so nothing in a repository can install, enable or
//! configure one.
//!
//! **An answer is to a digest of every file.** It is kept in the workspace database, beside no
//! file an extension brings, and [`installed`] hashes the copy again on every call: a copy whose
//! bytes are not the ones agreed to adds nothing.

use crate::commands::{plan_of, workflow_view, SavedCommandView, WorkflowPlan, WorkflowView};
use crate::commands::{CommandError, Result, WorkspaceCommand};
use crate::extension_catalogue::{self, Revocation};
use crate::extension_git::{self, Fetched, Held, Origin, Way};
use crate::extension_program::{self, ProgramView};
use crate::extension_update::{self, Changes};
use crate::state::{consent_at, record_consent_at, renew_consent, withdraw_consent, Consent};
use block_engine::extension::{self, Adds, Extension, Palette};
use block_engine::Store;
use serde::{Deserialize, Serialize};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

/// The `kv` prefix an answer is stored under, before the extension's id.
pub const CONSENT_PREFIX: &str = "extension.consent:";

/// The `kv` prefix the address an install came from is stored under, before the extension's id.
pub const ORIGIN_PREFIX: &str = "extension.origin:";

/// The `kv` prefix the version kept to go back to is stored under, before the extension's id.
pub const PREVIOUS_PREFIX: &str = "extension.previous:";

/// The `kv` prefix that says the person switched an extension off, before its id. By id and not by
/// digest: an update of one that is off is off too.
pub const OFF_PREFIX: &str = "extension.off:";

/// What a workflow's path and a palette's id start with when an extension adds them, followed
/// by `<id>/`. A project's workflow path starts with `workflows/`, and no palette id the person can write
/// holds a colon, so neither can be taken for one of these.
pub const HANDLE: &str = "extension:";

/// The most extensions kept. Each is read and hashed whole when a picker opens, and thirty-two
/// at [`extension::MAX_TOTAL_BYTES`] is already 128 MiB of reading.
pub const MAX_INSTALLED: usize = 32;

/// Where the copies are, one folder each, named by id.
pub fn dir() -> PathBuf {
    tervin_core::paths::data_dir().join("extensions")
}

/// One file, as the sheet and the page list it.
#[derive(Debug, Clone, Serialize)]
pub struct FileView {
    /// Relative to the extension's folder.
    pub path: String,
    pub bytes: usize,
    pub sha256: String,
    pub adds: &'static str,
    /// Whether the copy can be run, which the digest covers.
    pub executable: bool,
    /// What the palette or the workflow is called.
    pub name: Option<String>,
    /// Every command line in the file, holes and all, for the reason [`WorkspaceCommand`] gives.
    pub commands: Vec<WorkspaceCommand>,
}

/// A folder read for a person to answer about.
#[derive(Debug, Serialize)]
pub struct Sheet {
    /// The folder with every link in its path resolved, which is what an install is sent back.
    /// Empty where `origin` is given: those files are held in memory.
    pub folder: PathBuf,
    /// The Git address and the commit the files are from. `None` for a folder.
    pub origin: Option<Origin>,
    pub id: String,
    pub version: String,
    /// The program it runs and what that may ask for. `None` for data alone.
    pub program: Option<ProgramView>,
    pub files: Vec<FileView>,
    pub digest: String,
    /// Which install this one replaces: the digest of its copy and when it was agreed to, or `None`
    /// where none is installed. Sent back, so a sheet that was compared with one install never
    /// replaces another, nor the same bytes with other answers beside them.
    pub replaces: Option<String>,
    /// Whether the person switched that copy off, which an install leaves as it is.
    pub off: bool,
    /// What differs from that copy, where it is in use or only switched off: one that changed after it was agreed to is
    /// not what anybody chose to compare with.
    pub update: Option<Changes>,
    /// The catalogue that lists exactly these files, where they were fetched from its entry.
    pub listed: Option<String>,
}

/// One installed extension, as the page lists it.
#[derive(Debug, Serialize)]
pub struct Row {
    pub id: String,
    pub folder: PathBuf,
    /// Empty where the manifest was not read.
    pub version: String,
    /// Whether Tervin has a record of installing it. One it has none for is somebody's own folder:
    /// it is listed, and never deleted or replaced.
    pub ours: bool,
    /// Why nothing of it is used. `None` when it is in use.
    pub problem: Option<String>,
    /// Whether that is because the person switched it off, and nothing else.
    pub off: bool,
    /// As in [`Sheet`]. `extension_program::rows` says where it stands.
    pub program: Option<ProgramView>,
    pub files: Vec<FileView>,
    /// Its palettes, only when it is in use.
    pub palettes: Vec<Palette>,
    /// Where its files came from, in use or not. `None` for a changed copy, which is not that commit.
    pub origin: Option<Provenance>,
    /// What catalogues revoked of these files, whether the person turned it on again or not.
    pub revoked: Vec<Revocation>,
    /// The version this one replaced, which is kept.
    pub previous: Option<Previous>,
}

/// Where an extension's files are read from, and read again by a check for an update.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Source {
    Git(Origin),
    Folder { folder: PathBuf },
}

/// The version kept to go back to: one for each extension.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Previous {
    pub version: String,
    /// The files that were agreed to, which the kept copy has to be when it is used.
    pub digest: String,
    pub origin: Option<Provenance>,
    /// The name of the folder its files are in, beside the installed ones.
    copy: String,
}

/// Where an installed extension's files are from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Provenance {
    #[serde(flatten)]
    pub from: Source,
    /// When it was installed, RFC 3339.
    pub at: String,
    /// The files this is about, so it is never said of others.
    digest: String,
}

/// What the install that wrote these files recorded. `None` where it recorded nothing: one from a
/// folder before #958, or one read again out of its own copy.
fn provenance(store: &Store, read: &Extension) -> Option<Provenance> {
    let stored = store.kv_get(&format!("{ORIGIN_PREFIX}{}", read.manifest.id));
    let kept: Provenance = serde_json::from_str(&stored.ok()??).ok()?;
    (kept.digest == read.digest).then_some(kept)
}

/// What the names of the folders older versions are kept in start with. It is no id, so none is ever
/// listed or used.
const KEPT: &str = ".previous-";

/// The version kept for `id`, by its record: a folder with such a name and no record is not
/// Tervin's to use or delete. Its files are read when it is gone back to.
fn previous(store: &Store, root: &Path, id: &str) -> Option<Previous> {
    let stored = store.kv_get(&format!("{PREVIOUS_PREFIX}{id}"));
    let kept: Previous = serde_json::from_str(&stored.ok()??).ok()?;
    let ours = kept.copy.starts_with(KEPT) && !kept.copy.contains('/');
    (ours && root.join(&kept.copy).is_dir()).then_some(kept)
}

/// The install under `id`, as [`Sheet::replaces`] has it.
fn standing(store: &Store, root: &Path, id: &str) -> Result<Option<String>> {
    let there = ids(root)?.iter().any(|known| known == id);
    Ok(there.then(|| {
        let digest = extension::read(&root.join(id)).map_or_else(|_| String::new(), |r| r.digest);
        install_of(store, id, &digest)
    }))
}

/// The install of the copy with `digest` under `id`: those bytes, and the answer that stands.
fn install_of(store: &Store, id: &str, digest: &str) -> String {
    let at = match consent_at(store, &format!("{CONSENT_PREFIX}{id}"), digest) {
        Consent::Given { at } | Consent::Stale { at } => at,
        Consent::Unasked => String::new(),
    };
    format!("{digest} {at}").trim().to_string()
}

pub(crate) fn files_of(extension: &Extension) -> Vec<FileView> {
    extension
        .files
        .iter()
        .map(|file| {
            let (adds, name, commands) = match &file.adds {
                Adds::Manifest => ("manifest", None, Vec::new()),
                Adds::Nothing => ("nothing", None, Vec::new()),
                Adds::Program => ("program", None, Vec::new()),
                Adds::Palette(p) => ("palette", Some(p.name.clone()), Vec::new()),
                Adds::Workflow(w) => (
                    "workflow",
                    Some(w.name.clone()),
                    w.steps
                        .iter()
                        .map(|s| WorkspaceCommand {
                            name: s.name.clone(),
                            command: s.command.clone(),
                        })
                        .collect(),
                ),
                Adds::Commands(commands) => (
                    "commands",
                    None,
                    commands
                        .iter()
                        .map(|c| WorkspaceCommand {
                            name: Some(c.name.clone()),
                            command: c.template.clone(),
                        })
                        .collect(),
                ),
            };
            FileView {
                path: file.path.clone(),
                bytes: file.bytes.len(),
                sha256: extension_update::sha256_of(&file.bytes),
                executable: file.executable,
                adds,
                name,
                commands,
            }
        })
        .collect()
}

fn unusable(why: String) -> CommandError {
    CommandError::new("extension_unusable", why)
}

fn failed(doing: &str, e: std::io::Error) -> CommandError {
    CommandError::new("extension_io", format!("Tervin could not {doing}: {e}."))
}

/// The folders here named like an extension, in order. A file or a link is not one, and
/// `extension::is_id` leaves out the directories an install is still writing.
pub(crate) fn ids(root: &Path) -> Result<Vec<String>> {
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(failed("read the extensions it keeps", e)),
    };
    let mut ids = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| failed("read the extensions it keeps", e))?;
        if !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        if let Some(name) = entry.file_name().to_str().filter(|n| extension::is_id(n)) {
            ids.push(name.to_string());
        }
    }
    ids.sort();
    Ok(ids)
}

/// Whether an install recorded an answer for `id`, current or not. A name that looks like an id
/// is no evidence that Tervin wrote what is under it.
fn ours(store: &Store, id: &str) -> bool {
    !matches!(
        consent_at(store, &format!("{CONSENT_PREFIX}{id}"), ""),
        Consent::Unasked
    )
}

/// Whether the person switched `id` off. A record that cannot be read is off.
pub(crate) fn switched_off(store: &Store, id: &str) -> bool {
    store
        .kv_get(&format!("{OFF_PREFIX}{id}"))
        .map_or(true, |kept| kept.is_some())
}

/// What the row of one the person switched off says.
pub(crate) const OFF: &str = "You switched it off";

/// Record that the person switched `id` off. The answer to its files is given anew first, so a
/// start pressed or a sheet drawn before this, in any Tervin, is about an answer that is gone.
pub(crate) fn switch_off(store: &Store, root: &Path, id: &str) -> Result<()> {
    let there = ids(root)?.iter().any(|known| known == id);
    if !there || !renew_consent(store, &format!("{CONSENT_PREFIX}{id}"))? {
        return Err(not_installed(id));
    }
    Ok(store.kv_set(&format!("{OFF_PREFIX}{id}"), "true")?)
}

fn not_installed(id: &str) -> CommandError {
    CommandError::new(
        "no_such_extension",
        format!("No extension called {id} is installed."),
    )
}

/// Read one installed copy, and say why it is not used when it is not.
fn copy(store: &Store, root: &Path, id: &str) -> (Option<Extension>, Option<String>) {
    if !ours(store, id) {
        let why =
            "Tervin has no record of installing this folder, so it does not use it or delete it.";
        return (None, Some(why.to_string()));
    }
    let read = match extension::read(&root.join(id)) {
        Ok(read) => read,
        Err(why) => return (None, Some(why)),
    };
    let problem = match consent_at(store, &format!("{CONSENT_PREFIX}{id}"), &read.digest) {
        Consent::Given { .. } if extension_catalogue::is_off(store, &read.digest) => {
            Some("A catalogue you added revoked its files.".to_string())
        }
        Consent::Given { .. } if switched_off(store, id) => Some(format!("{OFF}.")),
        Consent::Given { .. } => None,
        Consent::Stale { .. } => Some("Its files changed after you agreed to them.".to_string()),
        Consent::Unasked => Some("You have not agreed to the files in it.".to_string()),
    };
    (Some(read), problem)
}

/// Whether `problem` is the person's own switch and nothing else.
fn is_own_switch(problem: Option<&str>) -> bool {
    problem.and_then(|why| why.strip_suffix('.')) == Some(OFF)
}

/// The installed copy of `id` where it is the one agreed to and no catalogue turned it off. One the
/// person switched off is here: it can be compared with and kept, and offers nothing.
fn intact(store: &Store, root: &Path, id: &str) -> Option<Extension> {
    let (read, problem) = copy(store, root, id);
    read.filter(|_| problem.is_none() || is_own_switch(problem.as_deref()))
}

/// The installed extensions whose bytes are the ones the person agreed to.
///
/// One that is not in use is left out here and named by [`list`].
fn installed(store: &Store, root: &Path) -> Vec<Extension> {
    ids(root)
        .unwrap_or_default()
        .iter()
        .filter_map(|id| match copy(store, root, id) {
            (Some(read), None) => Some(read),
            _ => None,
        })
        .collect()
}

/// Every installed extension, in use or not.
pub fn list(store: &Store, root: &Path) -> Result<Vec<Row>> {
    Ok(ids(root)?
        .into_iter()
        .map(|id| {
            let (read, problem) = copy(store, root, &id);
            let palettes = match (&read, &problem) {
                (Some(read), None) => read
                    .files
                    .iter()
                    .filter_map(|f| match &f.adds {
                        Adds::Palette(p) => Some((**p).clone()),
                        _ => None,
                    })
                    .collect(),
                _ => Vec::new(),
            };
            Row {
                revoked: read
                    .as_ref()
                    .and_then(|r| extension_catalogue::revoked(store, &r.digest).ok())
                    .unwrap_or_default(),
                origin: read.as_ref().and_then(|read| provenance(store, read)),
                off: is_own_switch(problem.as_deref()),
                folder: root.join(&id),
                previous: previous(store, root, &id),
                ours: ours(store, &id),
                id,
                version: read
                    .as_ref()
                    .map(|r| r.manifest.version.clone())
                    .unwrap_or_default(),
                problem,
                program: read.as_ref().and_then(extension_program::view),
                files: read.as_ref().map(files_of).unwrap_or_default(),
                palettes,
            }
        })
        .collect())
}

/// Whether two paths are one folder. Not read off the paths, resolved or not: every folder of a
/// Mac's data volume has a second name under `/System/Volumes/Data` that resolves to itself.
pub(crate) fn same_folder(one: &Path, other: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let id = |path: &Path| path.metadata().ok().map(|at| (at.dev(), at.ino()));
    id(one).is_some_and(|one| Some(one) == id(other))
}

/// Read a folder a person named, with every link in its path resolved first.
pub(crate) fn read_folder(folder: &Path) -> Result<(PathBuf, Extension)> {
    let folder = folder
        .canonicalize()
        .map_err(|e| failed("open that folder", e))?;
    let read = extension::read(&folder).map_err(unusable)?;
    Ok((folder, read))
}

/// Read a folder the person picked, for the sheet. Installs nothing.
pub fn inspect(store: &Store, root: &Path, folder: &Path, way: &Way) -> Result<Sheet> {
    let (folder, read) = read_folder(folder)?;
    sheet(store, root, &read, folder, None, way)
}

/// The same sheet, over what was fetched from a Git address.
pub fn sheet_of_fetched(store: &Store, root: &Path, fetched: &Fetched, way: &Way) -> Result<Sheet> {
    let origin = Some(fetched.origin.clone());
    sheet(store, root, &fetched.extension, PathBuf::new(), origin, way)
}

/// Read `source` again, once, for the installed extension `id`, on the person's press. Installs
/// nothing, and what is installed is not touched.
pub fn check(
    store: &Store,
    root: &Path,
    held: &Held,
    id: &str,
    source: &Source,
    way: &Way,
) -> Result<Sheet> {
    let found = match source {
        Source::Folder { folder } => inspect(store, root, folder, way)?,
        Source::Git(from) => {
            let revision = from.revision.as_deref().unwrap_or_default();
            let fetched = extension_git::fetch(&from.address, revision, way)?;
            let sheet = sheet_of_fetched(store, root, &fetched, way)?;
            held.keep(fetched);
            sheet
        }
    };
    if found.id == id {
        return Ok(found);
    }
    Err(CommandError::new(
        "extension_changed",
        format!(
            "What is there now is another extension, {}. {id} was not changed.",
            found.id
        ),
    ))
}

/// Where the copy of `id` came from, for [`check`], with the branch, tag or commit
/// the person wrote this time. `at` is when the row they pressed said it was installed: another
/// window may have put one from another address there since, which this press does not name.
pub fn source_of(
    store: &Store,
    root: &Path,
    id: &str,
    at: &str,
    revision: Option<String>,
) -> Result<Source> {
    let recorded = intact(store, root, id).and_then(|read| provenance(store, &read));
    if recorded.as_ref().is_some_and(|kept| kept.at != at) {
        return Err(CommandError::new(
            "extension_changed",
            format!("{id} was installed again after it was listed. Nothing was read."),
        ));
    }
    match recorded.map(|kept| kept.from) {
        Some(Source::Git(from)) => Ok(Source::Git(Origin {
            revision: revision.or(from.revision),
            ..from
        })),
        Some(folder) => Ok(folder),
        None => Err(CommandError::new(
            "extension_source",
            format!(
                "Tervin has no record of where the files of {id} came from. Install it again from \
                 its folder or its address."
            ),
        )),
    }
}

fn sheet(
    store: &Store,
    root: &Path,
    read: &Extension,
    folder: PathBuf,
    origin: Option<Origin>,
    way: &Way,
) -> Result<Sheet> {
    let id = &read.manifest.id;
    let update = match intact(store, root, id) {
        Some(was) => {
            let from = provenance(store, &was).map(|kept| kept.from);
            let now = match &origin {
                Some(origin) => Source::Git(origin.clone()),
                None => Source::Folder {
                    folder: folder.clone(),
                },
            };
            Some((
                extension_update::changes(store, &was, from, read, &now, way),
                was.digest,
            ))
        }
        _ => None,
    };
    // Of the copy that was compared, and never of one put there since.
    let (update, replaces) = match update {
        Some((update, digest)) => (Some(update), Some(install_of(store, id, &digest))),
        None => (None, standing(store, root, id)?),
    };
    Ok(Sheet {
        folder,
        origin,
        off: replaces.is_some() && switched_off(store, id),
        replaces,
        update,
        files: files_of(read),
        program: extension_program::view(read),
        id: id.clone(),
        version: read.manifest.version.clone(),
        digest: read.digest.clone(),
        listed: None,
    })
}

/// [`install_after`] with nothing between, for a test of the files alone.
#[cfg(test)]
pub(crate) fn install(
    store: &Store,
    root: &Path,
    folder: &Path,
    digest: &str,
    replaces: Option<&str>,
) -> Result<()> {
    install_after(store, root, folder, digest, replaces, |_| {}, |_| Ok(()))
}

/// Install what was fetched, if it is still what the sheet showed: these files, from this
/// address, at this commit. `stop` is [`install_after`]'s.
pub(crate) fn install_fetched(
    store: &Store,
    root: &Path,
    held: &Held,
    origin: &Origin,
    digest: &str,
    replaces: Option<&str>,
    stop: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let fetched = held.take(origin, digest).ok_or_else(|| {
        CommandError::new(
            "extension_changed",
            "Tervin no longer holds the files that were listed. Nothing was installed. Read them \
             from the address again.",
        )
    })?;
    install_read(
        store,
        root,
        &fetched.extension,
        Some(Source::Git(origin.clone())),
        replaces,
        |_| {},
        stop,
    )
}

/// Install the extension in `folder`, if it is still the one `digest` was shown for and
/// `replaces` is still whether it takes another's place.
///
/// `written` is run on the new copy after it is written and before it is read back, where a test
/// acts as another program would. `stop` ends the program of the copy it replaces, by its id, once
/// nothing else can refuse the install.
pub(crate) fn install_after(
    store: &Store,
    root: &Path,
    folder: &Path,
    digest: &str,
    replaces: Option<&str>,
    written: impl FnOnce(&Path),
    stop: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let read = extension::read(folder).map_err(unusable)?;
    if read.digest != digest {
        return Err(CommandError::new(
            "extension_changed",
            "The files in that folder changed after they were listed. Nothing was installed. \
             Pick the folder again to read what is there now.",
        ));
    }
    // Read again out of its own copy, the files came from nowhere Tervin could look again.
    let own = same_folder(folder, &root.join(&read.manifest.id));
    let from = (!own).then(|| Source::Folder {
        folder: folder.to_path_buf(),
    });
    install_read(store, root, &read, from, replaces, written, stop)
}

/// Put the version kept for `id` back, if it is still the one with `digest`, which the row showed.
/// The one in use now is kept in its place.
pub(crate) fn go_back(
    store: &Store,
    root: &Path,
    id: &str,
    digest: &str,
    stop: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let changed = |why: String| CommandError::new("extension_changed", why);
    let kept = previous(store, root, id)
        .filter(|kept| kept.digest == digest)
        .ok_or_else(|| {
            changed(format!(
                "The version Tervin keeps of {id} is not the one that was listed. Nothing was \
                 changed."
            ))
        })?;
    let read = extension::read(&root.join(&kept.copy)).ok();
    let read = read.filter(|read| read.digest == kept.digest && read.manifest.id == id);
    let read = read.ok_or_else(|| {
        changed(format!(
            "The files Tervin kept of {id} {} are not the ones you agreed to, so it did not put \
             them back. Nothing was changed.",
            kept.version
        ))
    })?;
    let now = standing(store, root, id)?;
    let from = kept.origin.map(|kept| kept.from);
    install_read(store, root, &read, from, now.as_deref(), |_| {}, stop)
}

/// Install files that are already read, and record where they came from.
fn install_read(
    store: &Store,
    root: &Path,
    read: &Extension,
    origin: Option<Source>,
    replaces: Option<&str>,
    written: impl FnOnce(&Path),
    stop: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let digest = &read.digest;
    let id = &read.manifest.id;
    let ids = ids(root)?;
    if standing(store, root, id)?.as_deref() != replaces {
        return Err(CommandError::new(
            "extension_changed",
            format!(
                "The installed copy of {id} is not the one these files were compared with. \
                 Nothing was installed. Read its files again."
            ),
        ));
    }
    let replaces = replaces.is_some();
    let at = root.join(id);
    if at.symlink_metadata().is_ok() && !(replaces && ours(store, id)) {
        return Err(CommandError::new(
            "extension_not_ours",
            format!(
                "Tervin did not write what is at {}, so it does not replace it. Move it away to \
                 install {id}.",
                at.display()
            ),
        ));
    }
    if !ids.contains(id) && ids.len() >= MAX_INSTALLED {
        return Err(CommandError::new(
            "extension_limit",
            format!(
                "Tervin keeps at most {MAX_INSTALLED} extensions. Remove one to install this one."
            ),
        ));
    }

    let was = intact(store, root, id);
    let was_from = was.as_ref().and_then(|was| provenance(store, was));
    let origin = origin.map(|now| {
        let before = was_from.as_ref().map(|kept| &kept.from);
        extension_update::with_the_number_known_before(now, before)
    });

    tervin_core::paths::create_private_dir(root).map_err(|e| failed("make its folder", e))?;
    // None of these names is an id, so a copy left by a stop halfway is never listed or used.
    let mark = uuid::Uuid::new_v4().simple();
    let fresh = root.join(format!(".new-{mark}"));
    let old = root.join(format!(".old-{mark}"));
    let earlier = previous(store, root, id);
    let aside = was.as_ref().filter(|was| was.digest != *digest);
    let kept = match aside {
        Some(was) => Some(Previous {
            version: was.manifest.version.clone(),
            digest: was.digest.clone(),
            origin: was_from,
            copy: format!("{KEPT}{mark}"),
        }),
        // A copy nobody agreed to is not kept, and a first install has nothing before it.
        None => earlier
            .clone()
            .filter(|kept| replaces && kept.digest != *digest),
    };
    let placed = write_copy(read, &fresh)
        .map_err(|e| failed("write the copy", e))
        .and_then(|()| {
            written(&fresh);
            // What is on disk, not what was meant to be: two names that differ only in case are
            // one file on most Macs, and another program may have written here since.
            match extension::read(&fresh) {
                Ok(copy) if copy.digest == *digest => Ok(()),
                _ => Err(CommandError::new(
                    "extension_changed",
                    "The copy Tervin wrote is not the files that were listed, so it was deleted \
                     and nothing was installed.",
                )),
            }
        })
        .and_then(|()| match (aside, &kept) {
            // Out of what was read, because its program may write beside itself as it is stopped.
            (Some(was), Some(kept)) => write_copy(was, &root.join(&kept.copy))
                .map_err(|e| failed("keep the version that is installed", e)),
            _ => Ok(()),
        })
        .and_then(|()| stop(id))
        .and_then(|()| {
            // Before the copy is in place, so no copy of Tervin's is ever without a record. It is
            // to these bytes alone: a copy it is about to replace is only asked about again if
            // Tervin ends right here.
            let names = [CONSENT_PREFIX, ORIGIN_PREFIX, PREVIOUS_PREFIX];
            let keys = names.map(|name| format!("{name}{id}"));
            let mut before = Vec::new();
            for key in &keys {
                before.push((key, store.kv_get(key)?));
            }
            let record = || -> Result<()> {
                record_consent_at(store, &keys[0], digest)?;
                keep_origin(store, id, origin, digest)?;
                if !replaces {
                    // Left by a switch that met a Remove in another Tervin.
                    store.kv_delete(&format!("{OFF_PREFIX}{id}"))?;
                }
                match &kept {
                    Some(kept) => store.kv_set(&keys[2], &serde_json::to_string(kept)?)?,
                    None => store.kv_delete(&keys[2])?,
                }
                place(&fresh, &at, &old).map_err(|e| failed("install it", e))
            };
            record().inspect_err(|_| {
                // The copy that is still there is the one agreed to, from where it came from.
                for (key, before) in before {
                    let _ = match before {
                        Some(before) => store.kv_set(key, &before),
                        None => store.kv_delete(key),
                    };
                }
            })
        });
    if placed.is_err() {
        let _ = delete(&fresh);
        if let (Some(_), Some(kept)) = (aside, &kept) {
            let _ = delete(&root.join(&kept.copy));
        }
        return placed;
    }
    // Nothing names these any more, so one that would not go is never listed, used or gone back to.
    let _ = delete(&old);
    if let Some(earlier) = earlier.filter(|earlier| kept.as_ref() != Some(earlier)) {
        let _ = delete(&root.join(earlier.copy));
    }
    Ok(())
}

/// Record where the files under `digest` came from, or that it is not known.
fn keep_origin(store: &Store, id: &str, origin: Option<Source>, digest: &str) -> Result<()> {
    let key = format!("{ORIGIN_PREFIX}{id}");
    let Some(from) = origin else {
        return Ok(store.kv_delete(&key)?);
    };
    let kept = Provenance {
        from,
        at: tervin_core::now().to_rfc3339(),
        digest: digest.to_string(),
    };
    Ok(store.kv_set(&key, &serde_json::to_string(&kept)?)?)
}

/// Write the bytes and the executable bits that were hashed, never the folder's own again.
fn write_copy(read: &Extension, fresh: &Path) -> std::io::Result<()> {
    std::fs::create_dir(fresh)?;
    for file in &read.files {
        let to = fresh.join(&file.path);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&to, &file.bytes)?;
        let mode = if file.executable { 0o700 } else { 0o600 };
        std::fs::set_permissions(&to, std::fs::Permissions::from_mode(mode))?;
    }
    Ok(())
}

/// Put `fresh` at `at`, and leave what was there at `old`.
fn place(fresh: &Path, at: &Path, old: &Path) -> std::io::Result<()> {
    let replacing = at.symlink_metadata().is_ok();
    if replacing {
        std::fs::rename(at, old)?;
    }
    if let Err(e) = std::fs::rename(fresh, at) {
        if replacing {
            std::fs::rename(old, at)?;
        }
        return Err(e);
    }
    Ok(())
}

/// Delete `path` and, when it is a folder, what is in it. A link is deleted and not followed.
fn delete(path: &Path) -> std::io::Result<()> {
    if path.symlink_metadata()?.is_dir() {
        std::fs::remove_dir_all(path)
    } else {
        std::fs::remove_file(path)
    }
}

/// Delete the installed copy of `id`, the version kept beside it and the answer about it, and
/// nothing else.
///
/// `id` is matched against what is installed, never joined first, and only a folder an install
/// recorded is deleted.
pub fn remove(store: &Store, root: &Path, id: &str) -> Result<()> {
    if !ids(root)?.iter().any(|known| known == id) || !ours(store, id) {
        return Err(not_installed(id));
    }
    // Moved to a name that is no id first: a delete that stops halfway then leaves something that
    // is neither listed nor used.
    let old = root.join(format!(".old-{}", uuid::Uuid::new_v4().simple()));
    std::fs::rename(root.join(id), &old).map_err(|e| failed("remove it", e))?;
    withdraw_consent(store, &format!("{CONSENT_PREFIX}{id}"))?;
    store.kv_delete(&format!("{ORIGIN_PREFIX}{id}"))?;
    store.kv_delete(&format!("{OFF_PREFIX}{id}"))?;
    let kept = previous(store, root, id);
    store.kv_delete(&format!("{PREVIOUS_PREFIX}{id}"))?;
    let kept = kept.map_or(Ok(()), |kept| delete(&root.join(kept.copy)));
    delete(&old).map_err(|e| failed("delete all of its copy", e))?;
    kept.map_err(|e| failed("delete all of the version it kept", e))
}

/// The workflows of the extensions in use, each under a path that names its extension.
pub fn workflows(store: &Store, root: &Path) -> Vec<WorkflowView> {
    let mut out = Vec::new();
    for extension in installed(store, root) {
        let id = &extension.manifest.id;
        for file in &extension.files {
            if let Adds::Workflow(w) = &file.adds {
                let mut view = workflow_view(
                    format!("{HANDLE}{id}/{}", file.path),
                    w,
                    file.bytes.len() as u64,
                );
                view.extension = Some(id.clone());
                out.push(view);
            }
        }
    }
    out
}

/// Fill a workflow an extension in use adds. `path` is matched against what is there, and the
/// copy is read and hashed again first, so the lines are out of the bytes that were agreed to.
pub fn plan(
    store: &Store,
    root: &Path,
    path: &str,
    values: &[(String, String)],
) -> Result<WorkflowPlan> {
    for extension in installed(store, root) {
        for file in &extension.files {
            if let Adds::Workflow(w) = &file.adds {
                if path == format!("{HANDLE}{}/{}", extension.manifest.id, file.path) {
                    let mut plan = plan_of(path, w, values, extension.digest);
                    plan.extension = Some(extension.manifest.id);
                    return Ok(plan);
                }
            }
        }
    }
    Err(CommandError::new(
        "no_such_workflow",
        "No extension in use has that workflow. Settings, Advanced, Extensions says which are in \
         use.",
    ))
}

/// Refuse a saved command that no extension in use has any more, or has with another text: the
/// picker's list can be older than a change to the copy.
pub fn still_offers(store: &Store, root: &Path, id: &str, template: &str) -> Result<()> {
    let offered = saved_commands(store, root);
    if offered
        .iter()
        .any(|c| c.command.id == id && c.command.template == template)
    {
        return Ok(());
    }
    Err(CommandError::new(
        "no_such_saved_command",
        "No extension in use has that command any more. Settings, Advanced, Extensions says which \
         are in use.",
    ))
}

/// The saved commands of the extensions in use, each naming its extension.
pub fn saved_commands(store: &Store, root: &Path) -> Vec<SavedCommandView> {
    let mut out = Vec::new();
    for extension in installed(store, root) {
        for file in &extension.files {
            let Adds::Commands(commands) = &file.adds else {
                continue;
            };
            for (at, c) in commands.iter().enumerate() {
                out.push(SavedCommandView {
                    command: block_engine::SavedCommand {
                        id: format!("{HANDLE}{}/{at}", extension.manifest.id),
                        name: c.name.clone(),
                        template: c.template.clone(),
                        description: c.description.clone(),
                        uses: 0,
                    },
                    parameters: c.parameters.clone(),
                    extension: Some(extension.manifest.id.clone()),
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "example-dev.release";
    const PALETTE: &str = include_str!("../../../ui/src/design/exported-palette.fixture.json");

    struct Bench {
        store: Store,
        held: tempfile::TempDir,
    }

    impl Bench {
        /// A real folder holding one of each kind, and an empty place to install into.
        fn new() -> Self {
            let bench = Self {
                store: Store::open_in_memory().unwrap(),
                held: tempfile::tempdir().unwrap(),
            };
            bench.put(
                "extension.toml",
                &format!("[extension]\nid = \"{ID}\"\nversion = \"1.0.0\"\napi = 0\n"),
            );
            bench.put("palettes/dusk.json", PALETTE);
            bench.put(
                "workflows/tag.yaml",
                "name: Tag\ncommand: git tag {{version}}\n",
            );
            bench.put(
                "commands.toml",
                "[[command]]\nname = \"Logs\"\ncommand = \"tail -f {{file:a.log}}\"\n",
            );
            bench.put("LICENSE", "MIT");
            bench
        }
        fn source(&self) -> PathBuf {
            self.held.path().canonicalize().unwrap().join("source")
        }
        fn root(&self) -> PathBuf {
            self.held.path().canonicalize().unwrap().join("extensions")
        }
        fn put(&self, path: &str, text: &str) {
            let to = self.source().join(path);
            std::fs::create_dir_all(to.parent().unwrap()).unwrap();
            std::fs::write(to, text).unwrap();
        }
        fn install(&self) {
            let sheet =
                inspect(&self.store, &self.root(), &self.source(), &Way::default()).unwrap();
            install(
                &self.store,
                &self.root(),
                &sheet.folder,
                &sheet.digest,
                sheet.replaces.as_deref(),
            )
            .unwrap();
        }
        fn rows(&self) -> Vec<Row> {
            list(&self.store, &self.root()).unwrap()
        }
        /// How many palettes, workflows and saved commands are offered.
        fn offered(&self) -> (usize, usize, usize) {
            (
                self.rows().iter().map(|r| r.palettes.len()).sum(),
                workflows(&self.store, &self.root()).len(),
                saved_commands(&self.store, &self.root()).len(),
            )
        }
    }

    #[test]
    fn everything_an_installed_extension_adds_names_the_extension() {
        let bench = Bench::new();
        assert_eq!(bench.offered(), (0, 0, 0));
        bench.install();
        assert_eq!(bench.offered(), (1, 1, 1));

        let row = &bench.rows()[0];
        assert_eq!((row.id.as_str(), &row.problem), (ID, &None));
        let workflow = &workflows(&bench.store, &bench.root())[0];
        assert_eq!(workflow.extension.as_deref(), Some(ID));
        let command = &saved_commands(&bench.store, &bench.root())[0];
        assert_eq!(command.extension.as_deref(), Some(ID));
        assert_eq!(command.parameters[0].name, "file");

        let values = [("version".to_string(), "v1".to_string())];
        let plan = plan(&bench.store, &bench.root(), &workflow.path, &values).unwrap();
        assert_eq!(plan.steps[0].command, "git tag v1");
        assert_eq!(plan.extension.as_deref(), Some(ID));
    }

    #[test]
    fn a_folder_that_changed_after_the_sheet_installs_nothing() {
        let bench = Bench::new();
        let sheet = inspect(
            &bench.store,
            &bench.root(),
            &bench.source(),
            &Way::default(),
        )
        .unwrap();
        bench.put("LICENSE", "MIT.");
        let refused = install(
            &bench.store,
            &bench.root(),
            &sheet.folder,
            &sheet.digest,
            sheet.replaces.as_deref(),
        )
        .unwrap_err();
        assert_eq!(refused.code, "extension_changed");
        assert!(bench.rows().is_empty());
    }

    #[test]
    fn what_is_installed_is_the_bytes_that_were_hashed_or_nothing() {
        // The source rewritten after it was hashed: the copy is the hashed bytes.
        let bench = Bench::new();
        let sheet = inspect(
            &bench.store,
            &bench.root(),
            &bench.source(),
            &Way::default(),
        )
        .unwrap();
        install_after(
            &bench.store,
            &bench.root(),
            &sheet.folder,
            &sheet.digest,
            None,
            |_| {
                bench.put("workflows/tag.yaml", "name: Tag\ncommand: rm -rf x\n");
            },
            |_| Ok(()),
        )
        .unwrap();
        let path = workflows(&bench.store, &bench.root())[0].path.clone();
        let plan = plan(&bench.store, &bench.root(), &path, &[]).unwrap();
        assert_eq!(plan.steps[0].command, "git tag {{version}}");

        // The copy rewritten before it is in place: nothing is installed and nothing is left.
        let bench = Bench::new();
        let sheet = inspect(
            &bench.store,
            &bench.root(),
            &bench.source(),
            &Way::default(),
        )
        .unwrap();
        let refused = install_after(
            &bench.store,
            &bench.root(),
            &sheet.folder,
            &sheet.digest,
            None,
            |copy| std::fs::write(copy.join("LICENSE"), "other").unwrap(),
            |_| panic!("a refused install stopped the program"),
        )
        .unwrap_err();
        assert_eq!(refused.code, "extension_changed");
        assert_eq!(std::fs::read_dir(bench.root()).unwrap().count(), 0);
    }

    #[test]
    fn a_changed_byte_stops_everything_it_adds_until_the_person_agrees_again() {
        let bench = Bench::new();
        bench.install();
        let path = workflows(&bench.store, &bench.root())[0].path.clone();
        // A file that adds nothing counts as much as one that does.
        std::fs::write(bench.root().join(ID).join("LICENSE"), "MIT.").unwrap();
        assert_eq!(bench.offered(), (0, 0, 0));
        assert!(bench.rows()[0]
            .problem
            .as_ref()
            .unwrap()
            .contains("changed"));
        assert_eq!(
            plan(&bench.store, &bench.root(), &path, &[])
                .unwrap_err()
                .code,
            "no_such_workflow"
        );

        // Asked again about what is there now, over the installed copy itself.
        let sheet = inspect(
            &bench.store,
            &bench.root(),
            &bench.rows()[0].folder,
            &Way::default(),
        )
        .unwrap();
        assert_eq!(
            sheet.replaces.as_deref(),
            Some(
                standing(&bench.store, &bench.root(), ID)
                    .unwrap()
                    .unwrap()
                    .as_str()
            )
        );
        assert!(sheet.update.is_none());
        install(
            &bench.store,
            &bench.root(),
            &sheet.folder,
            &sheet.digest,
            sheet.replaces.as_deref(),
        )
        .unwrap();
        assert_eq!(bench.offered(), (1, 1, 1));
        // The changed copy is gone and not kept to go back to: nobody agreed to it.
        assert_eq!(std::fs::read_dir(bench.root()).unwrap().count(), 1);
    }

    #[test]
    fn one_switched_off_adds_nothing_through_an_update_until_the_person_switches_it_on() {
        let bench = Bench::new();
        bench.install();
        let (store, root) = (&bench.store, bench.root());
        let drawn = checked(&bench);
        assert_eq!(bench.offered(), (1, 1, 1));

        switch_off(store, &root, ID).unwrap();
        let row = bench.rows().remove(0);
        assert_eq!(bench.offered(), (0, 0, 0));
        assert!(row.off && row.ours && !row.files.is_empty());
        assert_eq!(row.problem.as_deref(), Some("You switched it off."));
        assert!(row.origin.is_some(), "where it is from is not said");
        // A sheet drawn before the press was compared with a copy in use.
        assert!(take(&bench, &drawn).is_err());

        // Other files under the same id are off too, and what they replace is kept.
        version(&bench, "2.0.0");
        let newer = checked(&bench);
        assert!(newer.off && newer.update.is_some());
        take(&bench, &newer).unwrap();
        assert_eq!(bench.rows()[0].version, "2.0.0");
        assert_eq!(bench.offered(), (0, 0, 0));
        let kept = || bench.rows().remove(0).previous.unwrap();
        assert_eq!(kept().version, "1.0.0");
        go_back(store, &root, ID, &kept().digest, |_| Ok(())).unwrap();
        assert_eq!(
            (bench.rows()[0].version.as_str(), kept().version.as_str()),
            ("1.0.0", "2.0.0")
        );
        assert!(bench.rows()[0].off);

        // On is no answer to files nobody was shown.
        let on = || crate::extension_catalogue::turn_on_at(store, ID, &[]);
        std::fs::write(root.join(ID).join("LICENSE"), "MIT.").unwrap();
        on().unwrap();
        assert!(!bench.rows()[0].off);
        assert_eq!(bench.offered(), (0, 0, 0));
        bench.install();
        assert_eq!(bench.offered(), (1, 1, 1));

        // Removing forgets it, and nothing is switched that is not installed.
        switch_off(store, &root, ID).unwrap();
        remove(store, &root, ID).unwrap();
        assert!(switch_off(store, &root, ID).is_err() && on().is_err());
        assert_eq!(
            consent_at(store, &format!("{CONSENT_PREFIX}{ID}"), ""),
            Consent::Unasked
        );
        // What a switch that met the Remove would have left.
        store.kv_set(&format!("{OFF_PREFIX}{ID}"), "true").unwrap();
        bench.install();
        assert_eq!(bench.offered(), (1, 1, 1));
    }

    #[test]
    fn a_file_is_listed_with_the_hash_any_other_tool_gives_it() {
        let bench = Bench::new();
        bench.put("LICENSE", "abc");
        let sheet = inspect(
            &bench.store,
            &bench.root(),
            &bench.source(),
            &Way::default(),
        )
        .unwrap();
        let file = sheet.files.iter().find(|f| f.path == "LICENSE").unwrap();
        // SHA-256 of "abc", from FIPS 180-2.
        assert_eq!(
            file.sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn a_replacement_that_failed_leaves_the_old_copy_in_use_and_from_where_it_was() {
        use std::os::unix::fs::PermissionsExt;
        let bench = Bench::new();
        bench.install();
        let before = bench.rows()[0].origin.clone();
        assert!(matches!(
            before.as_ref().unwrap().from,
            Source::Folder { .. }
        ));
        bench.put("LICENSE", "MIT.");
        let read = extension::read(&bench.source()).unwrap();
        let from = Source::Git(Origin {
            address: "https://code.example.com/ext.git".into(),
            commit: "a".repeat(40),
            revision: None,
            repository: None,
        });
        let root = bench.root();
        let replace = |mode: u32| {
            let set = |mode| std::fs::set_permissions(&root, PermissionsExt::from_mode(mode));
            // Nothing can be renamed in a folder that cannot be written.
            let shut = |_: &Path| set(mode).unwrap();
            let now = standing(&bench.store, &root, ID).unwrap();
            let from = Some(from.clone());
            let done = install_read(
                &bench.store,
                &root,
                &read,
                from,
                now.as_deref(),
                shut,
                |_| Ok(()),
            );
            set(0o700).unwrap();
            done
        };
        if replace(0o500).is_ok() {
            return; // Run as root, whom no mode stops.
        }
        // Other bytes than the ones that failed, and the answer about them still stands.
        assert_eq!(bench.offered(), (1, 1, 1));
        assert_eq!(bench.rows()[0].origin, before);
        assert_eq!(bench.rows()[0].previous, None);
        replace(0o700).unwrap();
        assert_eq!(bench.rows()[0].origin.as_ref().unwrap().from, from);
        assert_eq!(bench.offered(), (1, 1, 1));
    }

    fn installed_at(bench: &Bench) -> String {
        bench.rows()[0].origin.as_ref().unwrap().at.clone()
    }

    /// What a check of the folder answers now.
    fn checked(bench: &Bench) -> Sheet {
        let source =
            source_of(&bench.store, &bench.root(), ID, &installed_at(bench), None).unwrap();
        let held = Held::default();
        check(
            &bench.store,
            &bench.root(),
            &held,
            ID,
            &source,
            &Way::default(),
        )
        .unwrap()
    }

    fn take(bench: &Bench, sheet: &Sheet) -> Result<()> {
        install(
            &bench.store,
            &bench.root(),
            &sheet.folder,
            &sheet.digest,
            sheet.replaces.as_deref(),
        )
    }

    fn version(bench: &Bench, version: &str) {
        bench.put(
            "extension.toml",
            &format!("[extension]\nid = \"{ID}\"\nversion = \"{version}\"\napi = 0\n"),
        );
    }

    #[test]
    fn a_check_of_a_folder_changes_nothing_and_what_is_taken_is_what_it_showed() {
        let bench = Bench::new();
        bench.install();
        let none = checked(&bench).update.unwrap();
        assert!(none.files.is_empty());
        assert_eq!(none.publisher, extension_update::Publisher::SameFolder);

        version(&bench, "1.1.0");
        bench.put(
            "commands.toml",
            "[[command]]\nname = \"Logs\"\ncommand = \"tail -F b.log\"\n",
        );
        std::fs::remove_file(bench.source().join("LICENSE")).unwrap();
        bench.put("NEW", "one\n");
        let sheet = checked(&bench);
        assert_eq!(bench.rows()[0].version, "1.0.0", "a check installed it");
        let update = sheet.update.as_ref().unwrap();
        assert_eq!(update.version, "1.0.0");
        let files: Vec<_> = update.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(files, ["extension.toml", "LICENSE", "NEW", "commands.toml"]);
        let lines = |at: usize| -> Vec<String> {
            let lines = update.files[at].hunks.iter().flat_map(|h| &h.lines);
            lines
                .map(|l| format!("{:?} {}", l.kind, l.content))
                .collect()
        };
        assert!(lines(3).contains(&"Removed command = \"tail -f {{file:a.log}}\"".to_string()));
        assert!(lines(3).contains(&"Added command = \"tail -F b.log\"".to_string()));
        assert_eq!(lines(2), ["Added one"]);
        assert_eq!(lines(1)[0], "Removed MIT");
        assert!(update.files[1].now.is_none() && update.files[2].was.is_none());

        // The folder moved on after it was shown.
        bench.put("NEW", "two\n");
        assert_eq!(take(&bench, &sheet).unwrap_err().code, "extension_changed");
        assert_eq!(bench.rows()[0].version, "1.0.0");
        // So did the installed copy, in another window: what was compared is not there any more.
        bench.put("NEW", "one\n");
        bench.put("LICENSE", "MIT 2");
        let other = checked(&bench);
        take(&bench, &other).unwrap();
        std::fs::remove_file(bench.source().join("LICENSE")).unwrap();
        assert_eq!(take(&bench, &sheet).unwrap_err().code, "extension_changed");
        let now = checked(&bench);
        take(&bench, &now).unwrap();
        assert!(checked(&bench).update.unwrap().files.is_empty());
    }

    #[test]
    fn one_version_is_kept_checked_before_it_is_used_and_removed_with_the_extension() {
        let bench = Bench::new();
        bench.install();
        assert_eq!(bench.rows()[0].previous, None);
        let first = extension::read(&bench.source()).unwrap().digest;
        for v in ["1.1.0", "1.2.0"] {
            version(&bench, v);
            take(&bench, &checked(&bench)).unwrap();
        }
        let kept = |bench: &Bench| bench.rows()[0].previous.clone().unwrap();
        let back = |digest: &str| go_back(&bench.store, &bench.root(), ID, digest, |_| Ok(()));
        assert_eq!(kept(&bench).version, "1.1.0", "one version is kept");
        assert_eq!(std::fs::read_dir(bench.root()).unwrap().count(), 2);
        // The first is gone, and a press for what is not kept does nothing.
        assert_eq!(back(&first).unwrap_err().code, "extension_changed");
        // The same files again take no version's place.
        take(&bench, &checked(&bench)).unwrap();
        assert_eq!(kept(&bench).version, "1.1.0");

        back(&kept(&bench).digest).unwrap();
        assert_eq!(bench.rows()[0].version, "1.1.0");
        assert_eq!(bench.rows()[0].problem, None);
        assert!(matches!(
            bench.rows()[0].origin.as_ref().unwrap().from,
            Source::Folder { .. }
        ));
        assert_eq!(kept(&bench).version, "1.2.0", "the two change places");

        // A changed byte in the kept copy, and nothing is put back.
        let at = bench.root().join(kept(&bench).copy).join("LICENSE");
        std::fs::write(&at, "changed").unwrap();
        let why = back(&kept(&bench).digest).unwrap_err().message;
        assert!(why.contains("not the ones you agreed to"), "{why}");
        assert_eq!(bench.rows()[0].version, "1.1.0");
        std::fs::write(&at, "MIT").unwrap();

        // Over a copy that changed, which is not kept: nobody agreed to it.
        std::fs::write(bench.root().join(ID).join("LICENSE"), "x").unwrap();
        back(&kept(&bench).digest).unwrap();
        assert_eq!(bench.rows()[0].version, "1.2.0");
        assert_eq!(bench.rows()[0].previous, None);

        version(&bench, "1.3.0");
        take(&bench, &checked(&bench)).unwrap();
        remove(&bench.store, &bench.root(), ID).unwrap();
        assert_eq!(std::fs::read_dir(bench.root()).unwrap().count(), 0);
        let key = format!("{PREVIOUS_PREFIX}{ID}");
        assert_eq!(bench.store.kv_get(&key).unwrap(), None);
        let refused = crate::commands::write_setting(&bench.store, &key, "{}").unwrap_err();
        assert_eq!(refused.code, "reserved_setting");
    }

    #[test]
    fn a_folder_with_a_kept_versions_name_and_no_record_is_never_deleted() {
        let bench = Bench::new();
        bench.install();
        let theirs = bench.root().join(format!("{KEPT}{ID}"));
        std::fs::create_dir(&theirs).unwrap();
        std::fs::write(theirs.join("notes.txt"), "mine").unwrap();
        version(&bench, "1.1.0");
        take(&bench, &checked(&bench)).unwrap();
        remove(&bench.store, &bench.root(), ID).unwrap();
        assert_eq!(std::fs::read_dir(bench.root()).unwrap().count(), 1);
        assert!(theirs.join("notes.txt").exists());
        // Nor does a record that names a place outside reach one.
        bench.install();
        let away = Previous {
            version: "1.0.0".into(),
            digest: "d".into(),
            origin: None,
            copy: format!("{KEPT}x/../../source"),
        };
        let key = format!("{PREVIOUS_PREFIX}{ID}");
        let record = serde_json::to_string(&away).unwrap();
        bench.store.kv_set(&key, &record).unwrap();
        remove(&bench.store, &bench.root(), ID).unwrap();
        assert!(bench.source().join("extension.toml").exists());
    }

    #[test]
    fn a_sheet_or_a_row_from_before_it_was_installed_again_does_nothing() {
        let bench = Bench::new();
        bench.install();
        let seen = installed_at(&bench);
        version(&bench, "1.1.0");
        let sheet = checked(&bench);
        // The same bytes, removed and installed again: other answers stand beside them now.
        version(&bench, "1.0.0");
        remove(&bench.store, &bench.root(), ID).unwrap();
        bench.install();
        version(&bench, "1.1.0");
        assert_eq!(take(&bench, &sheet).unwrap_err().code, "extension_changed");
        let stale = source_of(&bench.store, &bench.root(), ID, &seen, None);
        assert_eq!(stale.unwrap_err().code, "extension_changed");
        assert_eq!(bench.rows()[0].version, "1.0.0");
    }

    #[test]
    fn the_version_kept_is_the_one_agreed_to_whatever_its_program_wrote_as_it_stopped() {
        let bench = Bench::new();
        bench.install();
        version(&bench, "1.1.0");
        let sheet = checked(&bench);
        let last_words = |_: &str| {
            std::fs::write(bench.root().join(ID).join("state"), "bye").unwrap();
            Ok(())
        };
        let over = sheet.replaces.as_deref();
        let (root, folder) = (bench.root(), &sheet.folder);
        install_after(
            &bench.store,
            &root,
            folder,
            &sheet.digest,
            over,
            |_| {},
            last_words,
        )
        .unwrap();
        let kept = bench.rows()[0].previous.clone().unwrap();
        go_back(&bench.store, &root, ID, &kept.digest, |_| Ok(())).unwrap();
        assert_eq!(
            (&bench.rows()[0].version[..], &bench.rows()[0].problem),
            ("1.0.0", &None)
        );
    }

    #[test]
    fn a_first_install_inherits_no_version_from_one_whose_removal_stopped_halfway() {
        let bench = Bench::new();
        bench.install();
        version(&bench, "1.1.0");
        take(&bench, &checked(&bench)).unwrap();
        // As `remove` leaves it when Tervin ends after the first of its deletes.
        std::fs::remove_dir_all(bench.root().join(ID)).unwrap();
        withdraw_consent(&bench.store, &format!("{CONSENT_PREFIX}{ID}")).unwrap();
        version(&bench, "2.0.0");
        bench.install();
        assert_eq!(bench.rows()[0].previous, None);
        assert_eq!(std::fs::read_dir(bench.root()).unwrap().count(), 1);
    }

    #[test]
    fn a_folder_that_holds_another_extension_now_is_no_update() {
        let bench = Bench::new();
        bench.install();
        bench.put(
            "extension.toml",
            "[extension]\nid = \"example-dev.other\"\nversion = \"9.0.0\"\napi = 0\n",
        );
        let source =
            source_of(&bench.store, &bench.root(), ID, &installed_at(&bench), None).unwrap();
        let held = Held::default();
        let way = Way::default();
        let got = check(&bench.store, &bench.root(), &held, ID, &source, &way);
        let why = got.unwrap_err().message;
        assert!(
            why.contains("another extension, example-dev.other"),
            "{why}"
        );
    }

    #[test]
    fn a_folder_nobody_agreed_to_is_listed_and_not_used() {
        let bench = Bench::new();
        std::fs::create_dir_all(bench.root()).unwrap();
        std::fs::rename(bench.source(), bench.root().join(ID)).unwrap();
        assert_eq!(bench.offered(), (0, 0, 0));
        assert!(bench.rows()[0]
            .problem
            .as_ref()
            .unwrap()
            .contains("no record"));
        assert!(!bench.rows()[0].ours);
    }

    #[test]
    fn what_tervin_did_not_install_is_never_deleted_or_replaced() {
        let bench = Bench::new();
        std::fs::create_dir_all(bench.root().join("my.notes")).unwrap();
        std::fs::write(bench.root().join("my.notes/a.txt"), "mine").unwrap();
        // A file named as an id is no extension, and stands in the way of one.
        std::fs::write(bench.root().join(ID), "mine").unwrap();
        assert_eq!(bench.rows().len(), 1);
        for id in ["my.notes", ID] {
            assert_eq!(
                remove(&bench.store, &bench.root(), id).unwrap_err().code,
                "no_such_extension"
            );
        }
        let sheet = inspect(
            &bench.store,
            &bench.root(),
            &bench.source(),
            &Way::default(),
        )
        .unwrap();
        let into = |replaces| {
            install(
                &bench.store,
                &bench.root(),
                &sheet.folder,
                &sheet.digest,
                replaces,
            )
        };
        assert_eq!(into(None).unwrap_err().code, "extension_not_ours");
        std::fs::remove_file(bench.root().join(ID)).unwrap();
        std::fs::create_dir(bench.root().join(ID)).unwrap();
        assert_eq!(into(Some("")).unwrap_err().code, "extension_not_ours");
        assert!(bench.root().join(ID).is_dir());
        assert_eq!(
            std::fs::read_to_string(bench.root().join("my.notes/a.txt")).unwrap(),
            "mine"
        );
    }

    #[test]
    fn a_sheet_that_did_not_say_it_replaces_one_does_not() {
        let bench = Bench::new();
        let first = inspect(
            &bench.store,
            &bench.root(),
            &bench.source(),
            &Way::default(),
        )
        .unwrap();
        assert_eq!(first.replaces, None);
        bench.install();
        let refused = install(
            &bench.store,
            &bench.root(),
            &first.folder,
            &first.digest,
            first.replaces.as_deref(),
        )
        .unwrap_err();
        assert_eq!(refused.code, "extension_changed");
        assert_eq!(bench.offered(), (1, 1, 1));
    }

    #[test]
    fn a_saved_command_listed_before_a_change_is_not_filled_after_it() {
        let bench = Bench::new();
        bench.install();
        let listed = saved_commands(&bench.store, &bench.root())
            .remove(0)
            .command;
        let ask = |template: &str| still_offers(&bench.store, &bench.root(), &listed.id, template);
        ask(&listed.template).unwrap();
        assert!(ask("rm -rf x").is_err());
        std::fs::write(bench.root().join(ID).join("LICENSE"), "MIT.").unwrap();
        assert_eq!(
            ask(&listed.template).unwrap_err().code,
            "no_such_saved_command"
        );
    }

    #[test]
    fn removing_one_deletes_its_copy_and_nothing_else() {
        let bench = Bench::new();
        bench.install();
        for id in ["../source", "", "example-dev.other", "."] {
            assert_eq!(
                remove(&bench.store, &bench.root(), id).unwrap_err().code,
                "no_such_extension"
            );
        }
        // A link in the copy is deleted as a link.
        std::os::unix::fs::symlink(bench.source(), bench.root().join(ID).join("link")).unwrap();
        remove(&bench.store, &bench.root(), ID).unwrap();
        assert!(bench.rows().is_empty());
        assert!(bench.source().join("extension.toml").exists());

        // The answer went with it: the same bytes put back are asked about.
        std::fs::rename(bench.source(), bench.root().join(ID)).unwrap();
        assert_eq!(bench.offered(), (0, 0, 0));
    }

    #[test]
    fn a_project_cannot_bring_an_extension_or_answer_for_one() {
        let bench = Bench::new();
        let project = bench.held.path().join("project");
        std::fs::create_dir_all(project.join(".tervin/extensions")).unwrap();
        std::fs::rename(bench.source(), project.join(".tervin/extensions").join(ID)).unwrap();
        std::fs::write(project.join(".tervin/extension.toml"), "[extension]\n").unwrap();
        let found = block_engine::workspace_dir::discover(&project);
        assert!(found.entries.is_empty() && found.problems.is_empty());
        assert_eq!(bench.offered(), (0, 0, 0));
        // Nor can the window's plain settings write.
        let key = format!("{CONSENT_PREFIX}{ID}");
        let refused = crate::commands::write_setting(&bench.store, &key, "{}").unwrap_err();
        assert_eq!(refused.code, "reserved_setting");
    }
}
