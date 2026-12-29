//! The program an installed extension runs, and what it may ask Tervin for (spec 058, slice 4).
//!
//! The process is `sidecar.rs`'s: the same spawn, group, nonce, log and approval sheet, under
//! [`Owner::Person`]. This module holds what is an extension's own: the declaration its installed
//! copy makes, the switches over its asks, and [`answer`], the only thing on the control socket
//! that reads a request from one.
//!
//! **What is gated and what is not.** Tervin decides what the program asks Tervin for. What it does
//! on its own is macOS's to stop, through `confine.rs`, where this Mac was seen to do that; a
//! program whose manifest says `unconfined` runs as the person and nothing stops it.
//!
//! **A table of its own.** [`operation`] is every operation there is, looked up before `ctl.rs`
//! parses a verb, so a verb added to `tervin ctl` later is not one an extension can reach. Two
//! things are kept off it for good: answering an approval, and what a pane printed. A pane's title
//! is with the second, because the program in the pane writes it.
//!
//! **For the person, never the project.** Nothing here is given the open project. The copy is the
//! person's, a start stands in [`RUNS_IN`], where no project's rules speak, and no project change
//! reaches [`AppState::programs`].

use crate::commands::{CommandError, Result};
use crate::confine;
use crate::extensions;
use crate::sidecar::{self, FormAnswer, Group, Listing, Owner, Shared, Shown, Started};
use crate::state::{consent_at, AppState, Consent};
use block_engine::extension::{self, Ask, Confinement, Extension, Program, API};
use block_engine::sidecar_file::{quote, Restart, Sidecar};
use block_engine::Store;
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::ffi::OsString;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

/// The variable its token is in. Not a sidecar's, so `tervin ctl` run by the program does not send
/// the token to verbs an extension has no use of.
pub const TOKEN: &str = "TERVIN_EXTENSION_TOKEN";

/// The directory a program starts in. Not its own copy, where a file written by a relative path
/// would change the bytes that were agreed to, and not a place any project's rules speak for.
pub(crate) const RUNS_IN: &str = "/";

/// The `kv` prefix the asks a person withdrew are kept under, before the extension's id.
pub const WITHDRAWN_PREFIX: &str = "extension.withdrawn:";

/// The most calls one start may make in a minute. Each is two rows of the audit, and five a second
/// is more often than a person can read what changed.
pub const MOST_CALLS: u32 = 300;

pub(crate) const CONTROL_OFF: &str = "An extension's program speaks over the control socket. Turn \
     on external control under Settings, in Bridge.";
pub(crate) const NOT_AGREED: &str =
    "Its files are not the ones you agreed to, so its program does not start. Read its files again.";
pub(crate) const CHANGED: &str =
    "Stopped because a file of the extension changed since it was started. Read its files again to start it.";

/// Held over anything that starts, replaces or removes an extension's program or changes its
/// switches, or a catalogue, so none of them acts on what another is halfway through.
pub(crate) static CHANGING: Mutex<()> = Mutex::new(());

/// Who its program is in Tervin Rules and in the audit.
pub fn actor(id: &str) -> String {
    format!("extension “{id}”")
}

/// One ask, as the sheet and the page list it.
#[derive(Debug, Clone, Serialize)]
pub struct AskView {
    pub ask: &'static str,
    /// What it lets the program do, in Tervin's words.
    pub means: &'static str,
    /// Why the author says it asks.
    pub reason: String,
}

/// What macOS keeps a program from, as the manifest says it and as this Mac was seen to do it.
#[derive(Debug, Clone, Serialize)]
pub struct ConfinementView {
    /// Why the author says it needs the network.
    pub network: Option<String>,
    /// Why the author says it cannot be confined.
    pub unconfined: Option<String>,
    /// Whether the self-test has passed since Tervin was opened. The page says that macOS keeps
    /// the program from anything only when it has.
    pub checked: bool,
    /// Why no confined program starts, once that is known.
    pub failed: Option<String>,
}

/// What `now` would reach that `was` does not, for the sheet of an update. A program that is new is
/// held against one that says nothing: that it is there at all is said of it already.
pub(crate) fn wider(was: &Extension, now: &Extension) -> Option<ConfinementView> {
    let reach = |of: &Extension| match of.manifest.program.as_ref().map(|p| &p.confinement) {
        None | Some(Confinement::Full) => 0,
        Some(Confinement::Network(_)) => 1,
        Some(Confinement::Unconfined(_)) => 2,
    };
    let program = now.manifest.program.as_ref()?;
    (reach(now) > reach(was)).then(|| confinement_view(&program.confinement))
}

fn confinement_view(confinement: &Confinement) -> ConfinementView {
    let (network, unconfined) = match confinement {
        Confinement::Full => (None, None),
        Confinement::Network(why) => (Some(why.clone()), None),
        Confinement::Unconfined(why) => (None, Some(why.clone())),
    };
    ConfinementView {
        network,
        unconfined,
        checked: matches!(confine::known(), Some(Ok(()))),
        failed: unconfinable(Some(confinement)),
    }
}

/// Whether macOS is to keep it from anything.
pub(crate) fn is_confined(confinement: Option<&Confinement>) -> bool {
    matches!(
        confinement,
        Some(Confinement::Full | Confinement::Network(_))
    )
}

/// Why it does not start, if it is to be confined and this Mac is known not to do that.
pub(crate) fn unconfinable(confinement: Option<&Confinement>) -> Option<String> {
    confine::known().filter(|_| is_confined(confinement))?.err()
}

/// The same, found out now where it is not known. Not for the main thread.
pub(crate) fn confinable(confinement: Option<&Confinement>) -> std::result::Result<(), String> {
    if is_confined(confinement) {
        confine::check()
    } else {
        Ok(())
    }
}

/// The program of an extension, as its manifest declares it.
#[derive(Debug, Clone, Serialize)]
pub struct ProgramView {
    pub command: String,
    pub confinement: ConfinementView,
    pub asks: Vec<AskView>,
}

/// The program `extension` declares, if it has one.
pub(crate) fn view(extension: &Extension) -> Option<ProgramView> {
    let program = extension.manifest.program.as_ref()?;
    Some(ProgramView {
        command: line(&program.command),
        confinement: confinement_view(&program.confinement),
        asks: asks_of(program),
    })
}

pub(crate) fn asks_of(program: &Program) -> Vec<AskView> {
    let view = |(ask, reason): &(Ask, String)| AskView {
        ask: ask.name(),
        means: ask.means(),
        reason: reason.clone(),
    };
    program.asks.iter().map(view).collect()
}

fn line(words: &[String]) -> String {
    let words: Vec<_> = words.iter().map(|word| quote(word)).collect();
    words.join(" ")
}

/// One installed extension's program, as it stands now.
#[derive(Serialize)]
pub struct ProgramRow {
    pub id: String,
    /// The exact command, as Tervin Rules read it.
    pub command: String,
    /// The digest of the copy this row was read from, handed back with a Start.
    pub digest: String,
    pub running: bool,
    /// Where it stands, in Tervin's words.
    pub note: String,
    /// Each condition for a start that does not hold now.
    pub unmet: Vec<String>,
    pub confinement: Option<ConfinementView>,
    /// What this copy may ask for, read with the command and the digest.
    pub asks: Vec<AskView>,
    /// The asks of the manifest that are switched off.
    pub withdrawn: Vec<&'static str>,
    /// What it is showing.
    pub shown: Option<Group>,
}

/// What the installed copy of `id` declares now, in the shape a start reads a sidecar in.
pub(crate) fn listing(store: &Store, id: &str) -> Listing {
    let root = extensions::dir().join(id);
    let root = root.canonicalize().unwrap_or(root);
    let mut listing = Listing {
        views: Vec::new(),
        owner: Owner::Person,
        digest: String::new(),
        consent: Consent::Unasked,
        declared: Err(String::new()),
        asks: Vec::new(),
        confinement: None,
        root,
    };
    if !extension::is_id(id) {
        listing.declared = Err("No extension is installed under that name.".into());
        return listing;
    }
    let read = match extension::read(&listing.root) {
        Ok(read) => read,
        Err(why) => {
            listing.declared = Err(why);
            return listing;
        }
    };
    let key = format!("{}{id}", extensions::CONSENT_PREFIX);
    listing.consent = consent_at(store, &key, &read.digest);
    let off = crate::extension_catalogue::is_off(store, &read.digest);
    listing.digest = read.digest;
    listing.declared = match read.manifest.program {
        None => Err(format!("{id} has no program.")),
        Some(mut program) => {
            listing.views = asks_of(&program);
            listing.asks = program.asks.iter().map(|(ask, _)| *ask).collect();
            listing.confinement = Some(program.confinement);
            let file = listing.root.join(program.command.remove(0));
            Ok(vec![Sidecar {
                name: id.to_string(),
                // Whole, so a rule about it is about this extension's file and no other.
                command: file.display().to_string(),
                args: program.command,
                cwd: None,
                restart: Restart::Never,
            }])
        }
    };
    // Last, so what it asks for is still there to read beside why it does not start.
    if off && listing.declared.is_ok() {
        listing.declared = Err("A catalogue you added revoked its files".into());
    }
    if listing.declared.is_ok() && extensions::switched_off(store, id) {
        listing.declared = Err(extensions::OFF.into());
    }
    listing
}

/// Where the private folders of confined programs are, one for each extension.
fn homes() -> PathBuf {
    tervin_core::paths::data_dir().join("extension-homes")
}

/// The private folder of the program of `id`, whether or not it is there.
///
/// The folder it is in is made and resolved, because the profile goes by real paths, and the folder
/// itself is not: were a link in its place, what that leads to is refused under this name.
fn home_of(id: &str) -> std::io::Result<PathBuf> {
    tervin_core::paths::create_private_dir(&homes())?;
    Ok(homes().canonicalize()?.join(id))
}

/// Make the private folder of `run`, where it is confined and has none. Called with nothing left
/// between it and the spawn, so a Remove either stops the run first or finds the folder.
pub(crate) fn make_home(run: &Shared) -> std::result::Result<(), String> {
    if !is_confined(run.confinement.as_ref()) {
        return Ok(());
    }
    let made = || {
        let home = home_of(&run.name)?;
        match home.symlink_metadata() {
            Ok(found) if found.is_dir() => return Ok(()),
            // The program may write here, so it can leave a link or a file in the folder's place.
            Ok(_) => std::fs::remove_file(&home)?,
            Err(_) => {}
        }
        std::fs::DirBuilder::new().mode(0o700).create(&home)
    };
    made().map_err(no_home)
}

fn no_home(e: std::io::Error) -> String {
    format!("Tervin could not make its private folder, so it was not started: {e}.")
}

/// Delete the private folder of `id` and what is in it, or the file or link a program left there.
fn delete_home(id: &str) -> Result<()> {
    let absent = |e: &std::io::Error| e.kind() == std::io::ErrorKind::NotFound;
    // Asked first, so an extension with no such folder does not make the one they are in.
    if homes()
        .join(id)
        .symlink_metadata()
        .is_err_and(|e| absent(&e))
    {
        return Ok(());
    }
    let home = home_of(id).map_err(failed)?;
    let delete = || match home.symlink_metadata() {
        Ok(found) if found.is_dir() => std::fs::remove_dir_all(&home),
        Ok(_) => std::fs::remove_file(&home),
        Err(e) if absent(&e) => Ok(()),
        Err(e) => Err(e),
    };
    if delete().is_ok() {
        return Ok(());
    }
    // A program can leave folders nobody may write to, as Go's module cache is, or mark a file as not
    // to be changed. Undone under the program's own confinement: another of its processes could be
    // here still, turning a path into a link to a file of the person's.
    let open = confine::Open {
        copy: &home,
        home: &home,
        socket: &home,
        network: false,
    };
    if let Ok(mut loosen) = confine::command(&open, Path::new("/bin/sh")) {
        let undo = r#"chmod -R u+rwx "$0"; chflags -R nouchg,nouappnd "$0"; chmod -RN "$0"
            chmod -R u+rwx "$0""#;
        loosen
            .args(["-c", undo])
            .arg(&home)
            .env_clear()
            .env("PATH", CONFINED_PATH)
            .current_dir("/");
        // A minute: a cache can be tens of thousands of files, and four passes are made over it.
        let _ = tervin_core::binaries::run_briefly(&mut loosen, Duration::from_secs(60));
    }
    delete().map_err(|e| {
        failed(format!(
            "Tervin could not delete all of the private folder of the program of {id}, {}: {e}.",
            home.display()
        ))
    })
}

/// The PATH of a confined program: the directories `extension.sb` lets it run programs from. The
/// person's own list names folders it may not read.
const CONFINED_PATH: &str = "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin";

/// The process `run` is started as, with everything but its arguments: confined, unless its
/// manifest says it cannot be, and never unconfined because confining it failed.
pub(crate) fn command(
    run: &Shared,
    program: &Path,
    token: &str,
) -> std::result::Result<Command, String> {
    let mut socket = crate::ctl::socket_path();
    let (mut command, own) = if let Some(Confinement::Unconfined(_)) = run.confinement {
        (Command::new(program), environment())
    } else {
        let home = home_of(&run.name).map_err(no_home)?;
        // Its folder's real name and not the socket's own: were that a link, the profile would open
        // what it leads to.
        if let Some(folder) = socket.parent().and_then(|p| p.canonicalize().ok()) {
            socket = folder.join(crate::ctl::SOCKET_NAME);
        }
        // Bound under a shorter name, through a link the program may not follow.
        if socket.as_os_str().len() > tervin_core::paths::MAX_SOCKET_PATH {
            return Err(format!(
                "Tervin's control socket is at {}, which is longer than macOS takes for one, so a \
                 confined program could not speak to Tervin. It was not started.",
                socket.display()
            ));
        }
        let open = confine::Open {
            copy: &run.root,
            home: &home,
            socket: &socket,
            network: matches!(run.confinement, Some(Confinement::Network(_))),
        };
        let mut own = environment();
        own.extend([
            ("HOME", home.clone().into()),
            ("TMPDIR", home.clone().into()),
            ("PATH", CONFINED_PATH.into()),
        ]);
        (confine::command(&open, program)?, own)
    };
    command
        .env_clear()
        .envs(own)
        .env(TOKEN, token)
        .env("TERVIN_CTL_SOCKET", socket);
    Ok(command)
}

/// What a program is started with, besides its token and the socket's path. A confined one has a
/// `HOME`, a `TMPDIR` and a `PATH` of its own in place of these.
///
/// A list of what it gets and not of what is kept from it: Tervin can have been started from a
/// shell with anybody's key in its environment.
fn environment() -> Vec<(&'static str, OsString)> {
    let mut out: Vec<_> = [
        "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE",
    ]
    .into_iter()
    .filter_map(|name| Some((name, std::env::var_os(name)?)))
    .collect();
    // For `#!/usr/bin/env` and what the program runs in its turn: the directories Tervin finds
    // programs in, since the PATH of an app opened from Finder has none of the person's.
    let dirs = tervin_core::binaries::search_dirs();
    if let Ok(path) = std::env::join_paths(dirs.into_iter().filter(|dir| dir.is_absolute())) {
        out.push(("PATH", path));
    }
    out
}

/// Every installed extension that has a program, with where it stands.
pub fn rows(state: &AppState) -> Result<Vec<ProgramRow>> {
    let mut rows = Vec::new();
    for id in extensions::ids(&extensions::dir())? {
        let listing = listing(&state.store, &id);
        let run = state.programs.named(&id);
        let (command, mut unmet) = match (&listing.declared, &run) {
            (Ok(declared), _) => (declared[0].command_line(), sidecar::unmet(state, &listing)),
            // Its copy cannot be read any more: what was started is still there to stop and read.
            (Err(why), Some(run)) => (run.declared.command_line(), vec![format!("{why}.")]),
            (Err(_), None) => continue,
        };
        let (running, note, waiting) = match &run {
            Some(run) => run.stands(),
            None => (false, "Not started.".to_string(), false),
        };
        // Held on the sheet: a second Start would only ask the same question again.
        if waiting {
            unmet.push(note.clone());
        }
        rows.push(ProgramRow {
            command,
            digest: listing.digest.clone(),
            running,
            note,
            unmet,
            withdrawn: listing
                .asks
                .iter()
                .filter(|ask| !allowed(&state.store, &id, **ask))
                .map(|ask| ask.name())
                .collect(),
            // What runs is what was started, also where the copy says something else by now.
            confinement: match &run {
                Some(run) if running || listing.confinement.is_none() => run.confinement.as_ref(),
                _ => listing.confinement.as_ref(),
            }
            .map(confinement_view),
            asks: listing.views,
            shown: run.and_then(|run| run.session.lock().shown()),
            id,
        });
    }
    Ok(rows)
}

fn failed(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("extension_program", why)
}

/// Start the program of `id`, on the person's press, for the copy whose digest the row showed.
pub fn start(state: &Arc<AppState>, id: &str, digest: &str) -> Result<Started> {
    let _changing = CHANGING.lock();
    let shown = Shown {
        project: listing(&state.store, id).root.display().to_string(),
        digest: digest.to_string(),
        files: Vec::new(),
    };
    sidecar::start_for(state, Owner::Person, id, &shown).map_err(failed)
}

/// Stop it, on the person's press.
pub fn stop(state: &AppState, id: &str) {
    if let Some(run) = state.programs.named(id) {
        run.stop_by_person();
    }
}

/// What it printed, or `None` when Tervin has not started it.
pub fn log(state: &AppState, id: &str) -> Option<String> {
    Some(state.programs.named(id)?.printed())
}

/// Give `form_id` the person's answer, for the program that asked and no other.
pub fn answer_form(state: &AppState, id: &str, form_id: &str, answer: FormAnswer) -> Result<()> {
    let run = state
        .programs
        .named(id)
        .ok_or_else(|| failed(format!("The program of {id} is not running.")))?;
    let answered = run.session.lock().answer(form_id, answer);
    answered.map_err(failed)
}

/// Install the folder, with the program of the copy it replaces stopped first. Starts nothing.
pub fn install(
    state: &AppState,
    root: &Path,
    folder: &Path,
    digest: &str,
    replaces: Option<&str>,
) -> Result<()> {
    replacing(state, replaces.is_some(), |stop| {
        extensions::install_after(&state.store, root, folder, digest, replaces, |_| {}, stop)
    })
}

/// [`install`], for files that were read from a Git address and are held.
pub(crate) fn install_fetched(
    state: &AppState,
    root: &Path,
    origin: &crate::extension_git::Origin,
    digest: &str,
    replaces: Option<&str>,
) -> Result<()> {
    let held = &state.fetched_extensions;
    replacing(state, replaces.is_some(), |stop| {
        extensions::install_fetched(&state.store, root, held, origin, digest, replaces, stop)
    })
}

/// Put back the version kept for `id`, with the program of the one in use stopped first. Starts
/// nothing.
pub fn go_back(state: &AppState, root: &Path, id: &str, digest: &str) -> Result<()> {
    replacing(state, true, |stop| {
        extensions::go_back(&state.store, root, id, digest, stop)
    })
}

/// Run `install`, which calls what it is given with the id of the program to stop, once nothing
/// else can refuse it. `folder` is where the files were read, unless they came from Git.
fn replacing(
    state: &AppState,
    replaces: bool,
    install: impl FnOnce(&dyn Fn(&str) -> Result<()>) -> Result<()>,
) -> Result<()> {
    let _changing = CHANGING.lock();
    let replaced = std::cell::RefCell::new(String::new());
    install(&|id| {
        *replaced.borrow_mut() = id.to_string();
        stopped(
            state,
            id,
            "Stopped because the extension was installed again.",
        )?;
        if replaces {
            return Ok(());
        }
        // What a Remove could not delete is not the new one's to read.
        delete_home(id)
    })?;
    state.programs.forget(&replaced.into_inner());
    Ok(())
}

/// Stop the program of `id`, then delete the extension, which asks were withdrawn from it and its
/// private folder.
pub fn remove(state: &AppState, root: &Path, id: &str) -> Result<()> {
    let _changing = CHANGING.lock();
    stopped(state, id, "Stopped because the extension was removed.")?;
    extensions::remove(&state.store, root, id)?;
    state.programs.forget(id);
    state
        .store
        .kv_delete(&format!("{WITHDRAWN_PREFIX}{id}"))
        .map_err(CommandError::from)?;
    // Last, so an extension whose program made its folder hard to delete is removed all the same.
    delete_home(id)
}

/// Switch the extension off, on the person's press, and stop its program. Nothing of it is offered
/// and nothing starts it until [`crate::extension_catalogue::turn_on`].
pub fn switch_off(state: &AppState, root: &Path, id: &str) -> Result<()> {
    let _changing = CHANGING.lock();
    // Off first: a program that will not stop is at least not started again.
    extensions::switch_off(&state.store, root, id)?;
    if state
        .programs
        .stop_and_wait(id, "Stopped because you switched the extension off.")
    {
        return Ok(());
    }
    Err(failed(format!(
        "{id} is off and cannot be started again, and Tervin could not stop its program."
    )))
}

fn stopped(state: &AppState, id: &str, why: &str) -> Result<()> {
    if state.programs.stop_and_wait(id, why) {
        return Ok(());
    }
    Err(failed(format!(
        "Tervin could not stop the program of {id}, so nothing else was done."
    )))
}

/// The names switched off for `id`, or `None` where what is stored cannot be read.
fn withdrawn(store: &Store, id: &str) -> Option<Vec<String>> {
    match store.kv_get(&format!("{WITHDRAWN_PREFIX}{id}")) {
        Ok(None) => Some(Vec::new()),
        Ok(Some(text)) => serde_json::from_str(&text).ok(),
        Err(_) => None,
    }
}

/// Whether the person has left `ask` on. A list that cannot be read withdraws every one.
pub(crate) fn allowed(store: &Store, id: &str, ask: Ask) -> bool {
    withdrawn(store, id).is_some_and(|names| !names.iter().any(|name| name == ask.name()))
}

/// Whether a call for `ask` is answered now: another Tervin's switch is seen here before this one's
/// check stops the program.
fn may(store: &Store, id: &str, ask: Ask) -> bool {
    !extensions::switched_off(store, id) && allowed(store, id, ask)
}

/// Switch one ask of `id` on or off. It holds from the program's next call, and what was shown
/// under one switched off is taken away.
pub fn set_ask(state: &AppState, id: &str, ask: &str, on: bool) -> Result<()> {
    let _changing = CHANGING.lock();
    let ask = Ask::named(ask)
        .filter(|ask| listing(&state.store, id).asks.contains(ask))
        .ok_or_else(|| {
            failed(format!(
                "{id} does not ask for that now. Read its files again."
            ))
        })?;
    let every = || Ask::ALL.iter().map(|a| a.name().to_string()).collect();
    let mut names: Vec<String> = withdrawn(&state.store, id).unwrap_or_else(every);
    names.retain(|name| name != ask.name());
    if !on {
        names.push(ask.name().to_string());
    }
    let key = format!("{WITHDRAWN_PREFIX}{id}");
    state
        .store
        .kv_set(&key, &json!(names).to_string())
        .map_err(CommandError::from)?;
    if let Some(run) = state.programs.named(id).filter(|_| !on) {
        run.session.lock().take_back(ask);
        state.programs.publish(|| state.project_root());
    }
    Ok(())
}

/// Every operation there is in this contract beside `hello`: its verb, the `kind` that goes with
/// it, the ask it needs and the fields it takes. `docs/EXTENSION-API.md` is held to it.
const OPERATIONS: &[(&str, Option<&str>, Ask, &[&str])] = &[
    (
        "contribute",
        Some("status"),
        Ask::ShowStatus,
        sidecar::STATUS_FIELDS,
    ),
    ("contribute", Some("row"), Ask::ShowRow, sidecar::ROW_FIELDS),
    (
        "contribute",
        Some("form"),
        Ask::ShowForm,
        sidecar::FORM_FIELDS,
    ),
    ("read-form", None, Ask::ShowForm, sidecar::READ_FORM_FIELDS),
    (
        "contribute",
        Some("badge"),
        Ask::ShowPaneStatus,
        sidecar::BADGE_FIELDS,
    ),
    ("list-panes", None, Ask::ReadPaneCwd, &[]),
];

/// The ask `verb` needs, where it is an operation of this contract.
fn operation(verb: &str, fields: &Map<String, Value>) -> Option<Ask> {
    let said = fields.get("kind").and_then(Value::as_str);
    let is = |of: &str, kind: Option<&str>| of == verb && (kind.is_none() || kind == said);
    let found = OPERATIONS.iter().find(|(of, kind, ..)| is(of, *kind));
    found.map(|(_, _, ask, _)| *ask)
}

/// Write down that `id` asked for `action` and what was decided. False where either row could not
/// be written.
fn record(state: &AppState, id: &str, action: &str, verdict: &str, reason: &str) -> bool {
    // Two programs can ask for one thing at one moment: the pair has an id of its own, and the
    // decision names the extension too.
    let call = uuid::Uuid::new_v4().to_string();
    let who = actor(id);
    let row = |by: &str, phase: &str, verdict: Option<&str>, detail: Option<&str>| {
        let store = &state.store;
        let tervin = Some("tervin");
        store
            .append_call_audit(
                None,
                by,
                action,
                phase,
                verdict,
                tervin,
                None,
                None,
                detail,
                Some(&call),
            )
            .is_ok()
    };
    row(&who, "requested", None, None)
        && row(
            "tervin",
            "decided",
            Some(verdict),
            Some(&format!("{who}: {reason}")),
        )
}

/// The words a program is refused with. The macro writes the enum and the list of all of them from
/// one table, so no word can be sent that `docs/EXTENSION-API.md` is not held to.
macro_rules! refusals {
    ($($name:ident = $word:literal,)*) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        enum Refusal { $($name),* }
        impl Refusal {
            #[cfg(test)]
            const ALL: &[Refusal] = &[$(Refusal::$name),*];
            fn word(self) -> &'static str {
                match self { $(Refusal::$name => $word),* }
            }
        }
    };
}

refusals! {
    NoToken = "no_token",
    NotItsProcess = "not_its_process",
    TooOften = "too_often",
    Contract = "contract",
    UnknownOperation = "unknown_operation",
    NotAsked = "not_asked",
    Withdrawn = "withdrawn",
    Request = "request",
    NotRecorded = "not_recorded",
}

/// A refusal a program can tell apart without reading the sentence.
fn refusal(refused: Refusal, why: &str) -> Value {
    json!({ "ok": false, "refused": refused.word(), "error": why })
}

/// What an operation Tervin does not know is called in the audit: the program's own word is not
/// stored unread.
const UNKNOWN: &str = "an operation Tervin does not know";

/// Why a caller that names no running program's token is not answered: it is one, was started by
/// one, or has gone before it could be looked at. `None` for every other caller, and at once where no
/// extension's program was started since Tervin was.
///
/// Without this the program would only have to leave its token out to be judged as any other
/// program, which the wide access mode answers every verb of.
pub(crate) fn unnamed(
    state: &AppState,
    peer: &dyn Fn() -> std::result::Result<u32, String>,
) -> Option<String> {
    let running = state.programs.processes()?;
    // Its group first: a process whose parent has gone is in it still.
    let group = peer().ok().map(|pid| {
        // SAFETY: getpgid(2) of an id; one that has gone answers -1, which is no group here.
        unsafe { libc::getpgid(pid as libc::pid_t) }
    });
    let grouped = running.iter().find(|(_, _, of)| Some(*of) == group);
    let read = terminal_core::process::read_lineage;
    let judge = || {
        crate::peer::judge(peer, &read, &|| {
            let leaders = running.iter().map(|(id, leader, _)| (id.clone(), *leader));
            Ok(leaders.collect())
        })
    };
    use crate::peer::Origin;
    let judged = match judge() {
        // A chain that moved while it was walked is walked once more.
        Origin::CouldNotEstablish { .. } => judge(),
        judged => judged,
    };
    let id = match (grouped, judged) {
        (Some((id, ..)), _) => id.clone(),
        (None, Origin::Descended { pane_id: id }) => id,
        // Still there, with a parent Tervin may not read: `login`, which is root's, is one for
        // every shell of Terminal's, so this is not a reason to refuse.
        (None, Origin::CouldNotEstablish { .. }) if peer().ok().and_then(read).is_some() => {
            return None
        }
        (None, Origin::NotTraced { .. }) => return None,
        (None, Origin::CouldNotEstablish { reason }) => {
            return Some(format!(
                "Tervin could not tell whether an extension's program sent this: {reason}. It did \
                 nothing."
            ))
        }
    };
    let why = format!(
        "This program was started by the extension {id}, and the request did not carry the token in \
         {TOKEN}. It is answered only as that extension, for what the extension may ask for."
    );
    let run = state.programs.named(&id)?;
    let calls = run.session.lock().called();
    if calls <= MOST_CALLS + 1 {
        record(state, &id, "a request without its token", "denied", &why);
    }
    Some(why)
}

/// Answer one line of the control socket if an extension's program sent it, and `None` if none
/// did. `agreed` is whether this connection has said which contract it speaks.
pub(crate) fn answer(
    state: &AppState,
    fields: &Map<String, Value>,
    agreed: &mut bool,
    peer: &dyn Fn() -> std::result::Result<u32, String>,
) -> Option<Value> {
    let nonce = fields.get("nonce").and_then(Value::as_str);
    let found = nonce.and_then(|nonce| Some((nonce, state.programs.holding(nonce)?)));
    let Some((nonce, run)) = found else {
        return unnamed(state, peer).map(|why| refusal(Refusal::NoToken, &why));
    };
    Some(match call(state, &run, nonce, fields, agreed, peer) {
        Ok(reply) => reply,
        Err((refused, why)) => refusal(refused, &why),
    })
}

type Refused = (Refusal, String);

fn call(
    state: &AppState,
    run: &Shared,
    nonce: &str,
    fields: &Map<String, Value>,
    agreed: &mut bool,
    peer: &dyn Fn() -> std::result::Result<u32, String>,
) -> std::result::Result<Value, Refused> {
    let id = run.name.as_str();
    let verb = fields
        .get("verb")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let known = operation(verb, fields);
    let action = match known {
        Some(ask) => ask.name(),
        None if verb == "hello" => "hello",
        None => UNKNOWN,
    };
    let calls = run.session.lock().called();
    let deny = |refused: Refusal, why: String| -> Refused {
        // Past the bound nothing is written: the bound is there for the table's sake.
        if calls <= MOST_CALLS + 1 {
            record(state, id, action, "denied", &why);
        }
        (refused, why)
    };
    if calls > MOST_CALLS {
        return Err(deny(
            Refusal::TooOften,
            format!(
                "The program of {id} made more than {MOST_CALLS} calls in a minute. Tervin writes \
                 each one down, and refuses the rest of this minute's without doing that."
            ),
        ));
    }

    // Its token is in its environment, which any program running as the person can read.
    let process = state
        .programs
        .launch(nonce)
        .and_then(|(_, process)| process);
    let judged = crate::peer::judge(peer, &terminal_core::process::read_lineage, &|| {
        Ok(vec![(id.to_string(), process)])
    });
    if !matches!(judged, crate::peer::Origin::Descended { .. }) {
        return Err(deny(
            Refusal::NotItsProcess,
            format!(
                "Tervin could not see that the program that sent the token of {id} is the one it \
                 started, or was started by it, so it did nothing."
            ),
        ));
    }

    let mut rest = fields.clone();
    rest.remove("nonce");
    rest.remove("verb");
    if verb == "hello" {
        let api = rest.remove("api").and_then(|api| api.as_i64());
        if api != Some(API) || !rest.is_empty() {
            return Err(deny(
                Refusal::Contract,
                format!(
                    "This Tervin speaks contract {API}. Send {{\"verb\":\"hello\",\"api\":{API}}} \
                     with your token and nothing else."
                ),
            ));
        }
        if !record(state, id, action, "allowed", "The contract was agreed.") {
            return Err((
                Refusal::NotRecorded,
                crate::recorder::NOT_RECORDED.to_string(),
            ));
        }
        *agreed = true;
        let may: Vec<_> = run
            .asks
            .iter()
            .filter(|ask| may(&state.store, id, **ask))
            .map(|ask| ask.name())
            .collect();
        return Ok(json!({ "ok": true, "api": API, "asks": may }));
    }
    if !*agreed {
        return Err(deny(
            Refusal::Contract,
            format!(
                "Say which contract this connection speaks first: {{\"verb\":\"hello\",\"api\":{API}}} \
                 with your token."
            ),
        ));
    }
    let Some(ask) = known else {
        let said = crate::macos::notify::program::clean_to(verb, 80);
        return Err(deny(
            Refusal::UnknownOperation,
            format!(
                "Contract {API} has no operation “{said}” of that kind, so Tervin did nothing."
            ),
        ));
    };
    if !run.asks.contains(&ask) {
        return Err(deny(
            Refusal::NotAsked,
            format!(
                "The manifest of {id} does not ask for “{}”, so Tervin did nothing.",
                ask.name()
            ),
        ));
    }
    let withdrawn = || format!("“{}” is switched off for {id}.", ask.name());
    if !may(&state.store, id, ask) {
        return Err(deny(Refusal::Withdrawn, withdrawn()));
    }
    // What refused it, where that was not the request itself.
    let word = std::cell::Cell::new(Refusal::Request);
    let commit = || {
        if !may(&state.store, id, ask) {
            word.set(Refusal::Withdrawn);
            return Err(withdrawn());
        }
        let why = "Its manifest asks for it, and it is not switched off.";
        if !record(state, id, action, "allowed", why) {
            word.set(Refusal::NotRecorded);
            return Err(crate::recorder::NOT_RECORDED.to_string());
        }
        Ok(())
    };
    sidecar::serve(state, run, nonce, verb, &rest, &commit).map_err(|why| match word.get() {
        Refusal::NotRecorded => (Refusal::NotRecorded, why),
        word => deny(word, why),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_ask_has_an_operation_and_no_verb_that_acts_or_reads_a_pane_has_one() {
        let kinds = [
            None,
            Some("status"),
            Some("row"),
            Some("form"),
            Some("badge"),
        ];
        let mut reached = std::collections::BTreeSet::new();
        for verb in crate::cli::CTL.verbs {
            for kind in kinds {
                let mut fields = Map::new();
                if let Some(kind) = kind {
                    fields.insert("kind".into(), json!(kind));
                }
                if let Some(ask) = operation(verb.verb, &fields) {
                    assert!(
                        ["contribute", "read-form", "list-panes"].contains(&verb.verb),
                        "{} is an extension's to call",
                        verb.verb
                    );
                    reached.insert(ask);
                }
            }
        }
        assert_eq!(reached.len(), Ask::ALL.len());
        assert!(OPERATIONS
            .iter()
            .all(|(_, _, ask, _)| reached.contains(ask)));
        let finding = json!({ "kind": "finding" });
        assert_eq!(operation("contribute", finding.as_object().unwrap()), None);
    }

    #[test]
    fn a_program_is_started_with_a_short_list_and_nothing_else_of_tervins() {
        let names: Vec<_> = environment().into_iter().map(|(name, _)| name).collect();
        let known = [
            "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "PATH",
        ];
        assert!(names.iter().all(|name| known.contains(name)), "{names:?}");
        assert!(names.contains(&"PATH"));
    }

    const DOCUMENT: &str = include_str!("../../../docs/EXTENSION-API.md");

    /// The part of the document between two markers.
    fn part(name: &str) -> &'static str {
        let (_, rest) = DOCUMENT
            .split_once(&format!("<!-- {name}:start -->\n"))
            .unwrap_or_else(|| panic!("no part called {name}"));
        rest.split_once(&format!("<!-- {name}:end -->")).unwrap().0
    }

    /// The first two cells of every row of the tables in `text`, without their headings.
    fn rows_of(text: &'static str) -> Vec<(&'static str, &'static str)> {
        let cells = |line: &'static str| {
            let (first, rest) = line.strip_prefix("| ")?.split_once(" | ")?;
            Some((first, rest.split(" | ").next()?.trim_end_matches(" |")))
        };
        let lines: Vec<_> = text.lines().collect();
        lines
            .iter()
            .enumerate()
            .filter(|(at, _)| {
                !lines[*at].starts_with("| ---")
                    && !lines
                        .get(at + 1)
                        .is_some_and(|next| next.starts_with("| ---"))
            })
            .filter_map(|(_, line)| cells(line))
            .collect()
    }

    /// Every limit an author can meet: the constant that holds it, its value, and the document's
    /// words for it.
    const LIMITS: &[(&str, u64, &str)] = {
        use agent_runtime::runtime as form;
        use block_engine::workspace_dir as dir;
        &[
            ("MAX_FILES", extension::MAX_FILES as u64, "Files in the folder"),
            (
                "MAX_TOTAL_BYTES",
                extension::MAX_TOTAL_BYTES as u64,
                "Bytes in all of them together, and so in any one",
            ),
            (
                "MAX_MEMBER_BYTES",
                dir::MAX_MEMBER_BYTES,
                "Bytes in a file Tervin parses: the manifest, a palette, a workflow, `commands.toml`",
            ),
            ("MAX_MEMBER_DEPTH", dir::MAX_MEMBER_DEPTH as u64, "Folders deep, with the extension's own as the first"),
            ("MAX_ID_CHARS", extension::MAX_ID_CHARS as u64, "Characters in an id"),
            (
                "MAX_NAME_CHARS",
                extension::MAX_NAME_CHARS as u64,
                "Characters in the name of a palette or a saved command",
            ),
            (
                "MAX_REASON_CHARS",
                extension::MAX_REASON_CHARS as u64,
                "Characters in a reason under `[asks]`",
            ),
            (
                "MAX_STEPS",
                block_engine::workflow::MAX_STEPS as u64,
                "Steps in a workflow",
            ),
            (
                "MAX_NAME",
                block_engine::workflow::MAX_NAME as u64,
                "Characters in the name of a workflow or of one of its steps",
            ),
            (
                "MAX_TEMPLATE",
                block_engine::saved::MAX_TEMPLATE as u64,
                "Bytes in one command of a workflow",
            ),
            (
                "MAX_INSTALLED",
                extensions::MAX_INSTALLED as u64,
                "Extensions Tervin keeps",
            ),
            ("MOST_CALLS", MOST_CALLS as u64, "Calls in a minute, for one start"),
            (
                "ctl::MAX_LINE_BYTES",
                crate::ctl::MAX_LINE_BYTES as u64,
                "Bytes in one request",
            ),
            (
                "LOG_RING_BYTES",
                sidecar::LOG_RING_BYTES as u64,
                "Bytes of its log that are kept",
            ),
            (
                "STATUS_CHARS",
                sidecar::STATUS_CHARS as u64,
                "Characters in a status, and in its unit",
            ),
            ("BADGE_CHARS", sidecar::BADGE_CHARS as u64, "Characters in a badge"),
            (
                "ROW_CHARS",
                sidecar::ROW_CHARS as u64,
                "Characters in any text of a row",
            ),
            (
                "LABEL_CHARS",
                sidecar::LABEL_CHARS as u64,
                "Characters in a form's title, and in a field's name and label",
            ),
            (
                "OPTION_CHARS",
                form::OPTION_CHARS as u64,
                "Characters in one choice of a field",
            ),
            ("MOST_OPTIONS", form::MOST_OPTIONS as u64, "Choices of a field"),
            (
                "MOST_ANSWER_CHARS",
                form::MOST_ANSWER_CHARS as u64,
                "Characters in one answer the person types",
            ),
            ("MOST_BADGES", sidecar::MOST_BADGES as u64, "Badges at once"),
            ("MOST_ROWS", sidecar::MOST_ROWS as u64, "Rows at once"),
            ("MOST_FIELDS", sidecar::MOST_FIELDS as u64, "Fields in a form"),
            ("OPEN_FORMS", sidecar::OPEN_FORMS as u64, "Forms open at once"),
            (
                "KEPT_ANSWERS",
                sidecar::KEPT_ANSWERS as u64,
                "Answers kept for the program to read",
            ),
        ]
    };

    /// The bounds in those files that no extension meets.
    const NOT_ITS_LIMITS: &[&str] = &[
        // A restart, a project's command line and a finding: a project's sidecar has them alone.
        "FAILURE_LIMIT",
        "MOST_BOUND_BYTES",
        "PATH_CHARS",
        // How Tervin cuts what it reads and says, with nothing refused.
        "MAX_LINE_BYTES",
        "REFUSAL_CHARS",
    ];

    /// The names a manifest's reader answers with when it is given a key it does not know.
    fn keys(section: &str) -> Vec<String> {
        let manifest = "[extension]\nid = \"a.b\"\nversion = \"1.0.0\"\napi = 0\n[program]\ncommand = [\"a\"]\n";
        let from = format!("{section}\n");
        let said = extension::parse_manifest(&if section.is_empty() {
            format!("zz = 1\n{manifest}")
        } else {
            manifest.replace(&from, &format!("{from}zz = 1\n"))
        })
        .unwrap_err();
        let (_, expected) = said.rsplit_once("expected ").expect("the keys it knows");
        expected
            .split('`')
            .skip(1)
            .step_by(2)
            .map(str::to_string)
            .collect()
    }

    // #959: the document is the contract an author writes against, so either side moving alone fails.
    #[test]
    fn the_contract_document_is_what_the_code_does() {
        assert!(DOCUMENT.contains(&format!("**The contract is number {API},")));

        // The keys, as the parser itself lists them.
        assert_eq!(keys(""), ["extension", "program", "asks"]);
        let mut known: Vec<_> = ["[extension]", "[program]"]
            .into_iter()
            .flat_map(|section| {
                keys(section)
                    .into_iter()
                    .map(move |k| format!("`{section} {k}`"))
            })
            .collect();
        known.push("`[asks] \"<ask>\"`".into());
        let said: Vec<_> = rows_of(part("keys")).iter().map(|(key, _)| *key).collect();
        assert_eq!(said, known);

        let asks = Ask::ALL.map(|ask| (format!("`{}`", ask.name()), ask.means()));
        let said = rows_of(part("asks"));
        let known: Vec<_> = asks
            .iter()
            .map(|(ask, means)| (ask.as_str(), *means))
            .collect();
        assert_eq!(said, known);

        // Each operation under its own heading, with the ask it needs and its fields.
        let sections: Vec<_> = part("operations").split("### ").skip(1).collect();
        assert_eq!(sections.len(), OPERATIONS.len());
        for (section, (verb, kind, ask, fields)) in sections.into_iter().zip(OPERATIONS) {
            let (heading, body) = section.split_once('\n').unwrap();
            let kind = kind.map(|kind| format!(", `{kind}`")).unwrap_or_default();
            assert_eq!(heading, format!("`{verb}`{kind}"));
            assert!(
                body.contains(&format!("Needs `{}`.", ask.name())),
                "{heading}"
            );
            let mut known: Vec<_> = fields.to_vec();
            if *ask == Ask::ShowForm && *verb == "contribute" {
                known.extend(sidecar::FORM_ENTRY_FIELDS);
            }
            let known: Vec<_> = known.iter().map(|field| format!("`{field}`")).collect();
            let said: Vec<_> = rows_of(body).iter().map(|(field, _)| *field).collect();
            assert_eq!(said, known, "{heading}");
        }

        let known: Vec<_> = Refusal::ALL
            .iter()
            .map(|r| format!("`{}`", r.word()))
            .collect();
        let said: Vec<_> = rows_of(part("refusals"))
            .iter()
            .map(|(word, _)| *word)
            .collect();
        assert_eq!(said, known);

        for name in environment()
            .iter()
            .map(|(name, _)| *name)
            .chain([TOKEN, "TERVIN_CTL_SOCKET"])
        {
            assert!(DOCUMENT.contains(&format!("`{name}`")), "{name}");
        }
    }

    #[test]
    fn every_limit_in_the_code_is_in_the_contract_document_with_its_value() {
        let known: Vec<_> = LIMITS
            .iter()
            .map(|(_, n, says)| (*says, n.to_string()))
            .collect();
        let known: Vec<_> = known.iter().map(|(says, n)| (*says, n.as_str())).collect();
        assert_eq!(rows_of(part("limits")), known);

        // A bound somebody adds to one of these files is named above, one way or the other.
        for source in [
            include_str!("../../block-engine/src/extension.rs"),
            include_str!("extension_program.rs"),
            include_str!("extensions.rs"),
            include_str!("sidecar.rs"),
        ] {
            let (code, _) = source
                .split_once("\n#[cfg(test)]\nmod ")
                .expect("its tests");
            for line in code.lines() {
                let line = line
                    .trim_start_matches("pub(crate) ")
                    .trim_start_matches("pub ");
                let Some((name, kind)) =
                    line.strip_prefix("const ").and_then(|l| l.split_once(": "))
                else {
                    continue;
                };
                if ["usize ", "u32 ", "u64 "]
                    .iter()
                    .any(|t| kind.starts_with(t))
                {
                    let named = LIMITS.iter().any(|(limit, ..)| *limit == name);
                    assert!(
                        named || NOT_ITS_LIMITS.contains(&name),
                        "{name} is in no list"
                    );
                }
            }
        }
    }
}
