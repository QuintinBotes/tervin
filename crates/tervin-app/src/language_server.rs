//! Language servers for the file panel: errors, hover, go to definition (#989) and formatting (#1014).
//!
//! A server is a program from outside that can run the project's own code, so this module's first
//! job is to not start one. It starts only while the person's yes for this project names the very
//! path and arguments found now ([`Offer`]); a project can name neither, because the programs are
//! the closed table [`TABLE`] and `tervin_core::binaries` is the only thing that finds them.
//!
//! A started server is spoken to by three threads of its own: one reads, one writes and one waits
//! for its end. Nothing the window calls waits on its pipes. What it reports is kept under the
//! number of the text it is about, so an answer about older text is never shown as one about
//! newer text. Whatever it asks Tervin to do to files is refused and said.
//!
//! `specs/language-servers-989/plan.md` holds the reasons for each bound.

use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::MetadataExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicUsize, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, RecvTimeoutError, SyncSender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use rules_engine::{ActionContext, Decision};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use terminal_core::process::{self, ChildProcess};
use tervin_core::binaries;

use crate::state::AppState;

/// Tells the window that something moved. It carries nothing: the window reads [`state`].
pub const CHANGED_EVENT: &str = "lsp://changed";

/// A header is two short lines; 4 KiB of one is not this protocol.
const MAX_HEADER: u64 = 4 * 1024;
/// Twice the largest file the panel opens: no answer Tervin asks for is near it.
const MAX_BODY: usize = 8 * 1024 * 1024;
/// Messages waiting to be written, beside the files' texts. Tervin sends a few per keystroke
/// pause, so this many unread means the server has stopped.
const MAX_QUEUED: usize = 256;
/// A text joins the queue only under this, so a slow reader costs one text and not one per edit.
const TEXT_WAITS_ABOVE: usize = 1024 * 1024;
/// All that waits, answers to the server's own requests among it: each carries an id the server
/// chose, so a count bounds nothing. Above the largest text, which JSON can write six times over.
const MAX_WAITING: usize = 32 * 1024 * 1024;
/// One write of a pipe takes milliseconds; a server busy with a large project still reads.
const WRITE_FOR: Duration = Duration::from_secs(30);
/// `initialize` starts a runtime and may read a project's settings.
const START_FOR: Duration = Duration::from_secs(60);
/// Longer than a person waits for a hover box.
const ASK_FOR: Duration = Duration::from_secs(5);
/// Between SIGTERM and SIGKILL. Quitting waits for this.
const GRACE: Duration = Duration::from_secs(2);
/// A window shows one file at a time, so this is many windows.
const MAX_DOCS: usize = 32;
/// Errors kept for one file. A list longer than this is not read; the count says there are more.
const MAX_PROBLEMS: usize = 500;
const MAX_MESSAGE: usize = 4 * 1024;
const MAX_HOVER: usize = 16 * 1024;
const MAX_PLACES: usize = 50;

/// One language server Tervin knows how to speak to.
struct Spec {
    program: &'static str,
    args: &'static [&'static str],
    /// Suffix, and the protocol's name for that language.
    reads: &'static [(&'static str, &'static str)],
    /// What it does on its own, said before the person agrees.
    does: &'static str,
}

const TABLE: &[Spec] = &[
    Spec {
        program: "rust-analyzer",
        args: &[],
        reads: &[(".rs", "rust")],
        does: "rust-analyzer runs cargo, this project's build scripts and its procedural macros. With Format on save it runs rustfmt, or the program this project names for that.",
    },
    Spec {
        program: "typescript-language-server",
        args: &["--stdio"],
        reads: &[
            (".ts", "typescript"),
            (".mts", "typescript"),
            (".cts", "typescript"),
            (".tsx", "typescriptreact"),
            (".js", "javascript"),
            (".mjs", "javascript"),
            (".cjs", "javascript"),
            (".jsx", "javascriptreact"),
        ],
        does: "It loads the TypeScript in this project's node_modules and the plugins its tsconfig.json names.",
    },
    Spec {
        program: "gopls",
        args: &[],
        reads: &[(".go", "go")],
        does: "gopls runs the go command in this project, which can fetch the modules and the Go version it names.",
    },
    Spec {
        program: "pyright-langserver",
        args: &["--stdio"],
        reads: &[(".py", "python"), (".pyi", "python")],
        does: "It runs the Python interpreter it finds, which can be one inside this project.",
    },
    Spec {
        program: "clangd",
        args: &[],
        reads: &[
            (".c", "c"),
            (".h", "c"),
            (".cc", "cpp"),
            (".cpp", "cpp"),
            (".cxx", "cpp"),
            (".hpp", "cpp"),
            (".hh", "cpp"),
            (".m", "objective-c"),
            (".mm", "objective-cpp"),
        ],
        does: "clangd reads this project's compile_commands.json and .clangd, and keeps an index in a .cache folder there.",
    },
];

/// One count for every file and every server, so a number a window still holds is never another
/// text's, not after a file is opened again and not after a server is started again.
static NEXT_VERSION: AtomicI64 = AtomicI64::new(1);

fn spec_for(path: &str) -> Option<(&'static Spec, &'static str)> {
    let name = path.rsplit('/').next()?.to_ascii_lowercase();
    TABLE.iter().find_map(|spec| {
        spec.reads
            .iter()
            .find(|(suffix, _)| name.ends_with(suffix))
            .map(|(_, language)| (spec, *language))
    })
}

/// Exactly what a start would run, which is what the person is shown and says yes to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Offer {
    pub program: String,
    /// Where `program` leads when it is a link.
    pub real: Option<String>,
    pub args: Vec<String>,
    pub folder: String,
    pub does: &'static str,
}

/// The yes as it is stored. What it is about is in the key.
#[derive(Serialize, Deserialize, PartialEq, Eq)]
struct Agreed {
    program: String,
    args: Vec<String>,
}

impl Agreed {
    fn to(offer: &Offer) -> Self {
        Self {
            program: offer.program.clone(),
            args: offer.args.clone(),
        }
    }
}

/// One thing a server says is wrong, at UTF-16 positions counted from zero.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Problem {
    pub from: Position,
    pub to: Position,
    /// `error`, `warning`, `information` or `hint`.
    pub severity: &'static str,
    pub message: String,
    /// The tool that found it, as the server names it.
    pub source: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Position {
    pub line: u32,
    pub character: u32,
}

/// What the server said about one numbered text.
#[derive(Debug, Clone, Serialize)]
pub struct Report {
    pub problems: Vec<Problem>,
    /// How many more there were than are listed.
    pub more: usize,
    /// The server did not say which text this is about, so it can be about any earlier one.
    pub unnumbered: bool,
}

/// The bar under the editor, for one file.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Row {
    /// Which server reads this kind of file, or none in the table.
    pub server: Option<&'static str>,
    /// `none`, `absent`, `unproven`, `off`, `idle`, `starting`, `running` or `stopped`.
    pub state: &'static str,
    /// Why, where the state needs one.
    pub why: Option<String>,
    pub offer: Option<Offer>,
    /// The person's yes stands.
    pub on: bool,
    /// The number of the text this server was last handed for the file.
    pub version: Option<i64>,
    pub report: Option<Report>,
    /// Work the server says it is still doing.
    pub busy: Option<String>,
    /// The last warning or error it wrote for a person.
    pub said: Option<String>,
    /// The last thing it asked for that Tervin refused.
    pub refused: Option<String>,
    pub hover: bool,
    pub definition: bool,
    pub formatting: bool,
}

/// A piece of hover text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Part {
    pub markdown: bool,
    pub text: String,
}

/// Somewhere a definition is.
#[derive(Debug, Clone, Serialize)]
pub struct Place {
    pub path: String,
    pub at: Position,
    /// Why the panel will not open it, or nothing.
    pub closed: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Answer {
    pub parts: Vec<Part>,
    pub places: Vec<Place>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Ask {
    Hover,
    Definition,
}

/// One replacement in the text a format was asked about. All of them are about that text, none about
/// what another leaves.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Edit {
    pub from: Position,
    pub to: Position,
    pub text: String,
}

/// What a request to the server is for. One of a kind is out for each window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Question {
    Hover,
    Definition,
    Format,
}

struct Doc {
    /// The path the window used, which is what it closes the file by.
    asked: String,
    owner: String,
    language: &'static str,
    version: i64,
    opened: bool,
    /// The newest text, until it has joined the queue.
    text: Option<String>,
    saved: bool,
    pushed: Option<(i64, Report)>,
    pulled: Option<(i64, Report)>,
}

enum Waiting {
    Initialize,
    Ask {
        owner: String,
        what: Question,
        answer: SyncSender<Result<Value, String>>,
    },
    Pull {
        uri: String,
        version: i64,
    },
}

#[derive(Default)]
struct Inner {
    ready: bool,
    next_id: i64,
    docs: HashMap<String, Doc>,
    waiting: HashMap<i64, Waiting>,
    hover: bool,
    definition: bool,
    formatting: bool,
    /// The provider's `identifier`, where the server answers `textDocument/diagnostic`.
    pull: Option<Option<String>>,
    pull_again: Option<Instant>,
    busy: HashMap<String, String>,
    loading: bool,
    said: Option<String>,
    refused: Option<String>,
}

struct Server {
    spec: &'static Spec,
    root: PathBuf,
    offer: Offer,
    /// Its process group, or 0. Held while it is spawned, signalled and reaped, so a signal
    /// never reaches a group id the system gave to something else.
    group: Mutex<i32>,
    stop: AtomicBool,
    /// What it started has been listed and it was sent SIGTERM, so its input may close.
    asked: AtomicBool,
    /// Why it stopped. The first reason stays.
    why: Mutex<Option<String>>,
    /// It and what it started have been ended.
    gone: AtomicBool,
    changed: AtomicBool,
    inner: Mutex<Inner>,
    out: SyncSender<Vec<u8>>,
    queued: AtomicUsize,
    writing: Mutex<Option<Instant>>,
    /// The last lines of its standard error.
    errors: Mutex<VecDeque<String>>,
}

/// The open project's language servers.
#[derive(Default)]
pub struct Servers {
    slots: Mutex<Vec<Arc<Server>>>,
    /// Told to stop, and perhaps not ended yet: quitting waits for these too.
    retiring: Mutex<Vec<Arc<Server>>>,
    quitting: AtomicBool,
    tell: Arc<Mutex<Option<crate::sidecar::Tell>>>,
}

/// Text from outside, without the characters that hide or turn round what is drawn.
fn clean(text: &str, most: usize) -> String {
    let mut kept: String = text
        .chars()
        .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
        .filter(|c| {
            !matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
        })
        .take(most + 1)
        .collect();
    if let Some((at, _)) = kept.char_indices().nth(most) {
        kept.truncate(at);
        kept.push('…');
    }
    kept
}

// ------------------------------------------------------------------ which program

struct Absent {
    state: &'static str,
    why: String,
}

/// The program `spec` names, as a start would run it. `probe` may start the login shell, so it is
/// only for a person's press.
fn find(
    spec: &'static Spec,
    root: &Path,
    worktrees: &[PathBuf],
    probe: bool,
) -> Result<Offer, Absent> {
    let absent = |why: String| Absent {
        state: "absent",
        why,
    };
    let located = if probe {
        binaries::locate(spec.program)
    } else {
        binaries::locate_without_probe(spec.program)
    };
    let mut program = match &located {
        binaries::Located::Unproven { reason } => {
            return Err(Absent {
                state: "unproven",
                why: format!(
                    "Tervin could not check whether {} is installed ({reason}).",
                    spec.program
                ),
            })
        }
        binaries::Located::NotInstalled => {
            return Err(absent(format!(
                "{} is not on Tervin's PATH or your login shell's.",
                spec.program
            )))
        }
        binaries::Located::OnPath(p) | binaries::Located::OnLoginPath(p) => p.clone(),
    };
    // Where it leads, or why Tervin runs nothing there. Asked of each file before it is run, the
    // `rustup` that is only asked a question among them: that happens before any yes.
    let trusted = |program: &Path| -> Result<PathBuf, Absent> {
        if !program.is_absolute() {
            return Err(absent(format!(
                "{} was found through a relative PATH entry ({}), so which file would run depends on the folder.",
                spec.program,
                program.display()
            )));
        }
        let real = std::fs::canonicalize(program).unwrap_or_else(|_| program.to_path_buf());
        if [program, &real]
            .iter()
            .any(|p| crate::commands::inside_project(p, root, worktrees))
        {
            return Err(absent(format!(
                "{} is inside this project, so Tervin does not start it as a language server.",
                program.display()
            )));
        }
        Ok(real)
    };
    let mut real = trusted(&program)?;
    if let Some(rustup) = rustup_behind(&program) {
        trusted(&rustup)?;
        program = rustup_which(&rustup, spec.program).map_err(absent)?;
        real = trusted(&program)?;
    }
    Ok(Offer {
        real: (real != program).then(|| real.display().to_string()),
        program: program.display().to_string(),
        args: spec.args.iter().map(|a| a.to_string()).collect(),
        folder: root.display().to_string(),
        does: spec.does,
    })
}

/// The `rustup` that `program` stands in for: the same file as the `rustup` beside it, or the
/// short script Homebrew puts there. It would read the project's `rust-toolchain.toml` to choose
/// what runs, and the project may not choose.
fn rustup_behind(program: &Path) -> Option<PathBuf> {
    let rustup = program.with_file_name("rustup");
    let (a, b) = (
        std::fs::metadata(program).ok()?,
        std::fs::metadata(&rustup).ok()?,
    );
    // Homebrew's is 166 bytes, and no language server is a script this short beside a rustup.
    let script = a.len() < 4096
        && std::fs::read(program)
            .ok()?
            .windows(b"rustup".len())
            .any(|w| w == b"rustup");
    ((a.dev(), a.ino()) == (b.dev(), b.ino()) || script).then_some(rustup)
}

/// Asked at `/`, where no project's toolchain file is read, and told to install nothing.
fn rustup_which(rustup: &Path, program: &str) -> Result<PathBuf, String> {
    let mut command = std::process::Command::new(rustup);
    command
        .args(["which", program])
        .current_dir("/")
        .env("RUSTUP_AUTO_INSTALL", "0")
        .stdin(Stdio::null());
    match binaries::run_bounded_keeping_stderr(&mut command, ASK_FOR, MAX_HEADER) {
        Ok((status, out, _)) if status.success() => {
            Ok(PathBuf::from(String::from_utf8_lossy(&out).trim()))
        }
        Ok((_, _, err)) => Err(format!(
            "{program} on your PATH is rustup's stand-in, and rustup has none to run: {}. `rustup component add {program}` installs it.",
            crate::proofmesh::tidy(&String::from_utf8_lossy(&err))
        )),
        Err(_) => Err(format!(
            "{program} on your PATH is rustup's stand-in, and rustup did not answer which one it runs."
        )),
    }
}

/// Written by [`switch`] alone: a row under it lets a program start.
pub const AGREED_PREFIX: &str = "language_server.agreed:";

fn key(spec: &Spec, root: &Path) -> String {
    format!("{AGREED_PREFIX}{}:{}", spec.program, root.display())
}

fn agreed(state: &AppState, spec: &Spec, root: &Path) -> Option<Agreed> {
    let kept = state.store.kv_get(&key(spec, root)).ok().flatten()?;
    serde_json::from_str(&kept).ok()
}

// ------------------------------------------------------------------ what the window calls

fn project(state: &AppState) -> PathBuf {
    let root = state.project_root();
    std::fs::canonicalize(&root).unwrap_or(root)
}

/// `path` resolved, and the project it is in. A Thread's checkout is not that project: a server
/// started for one folder answers about another from the wrong files.
fn place(state: &AppState, path: &str) -> Result<(PathBuf, PathBuf), String> {
    let root = project(state);
    let target = crate::commands::confined_to_project(
        Some(path.to_string()),
        &state.project_root(),
        &state.worktree_roots(),
    )
    .map_err(|e| e.message)?;
    if !target.starts_with(&root) {
        return Err(
            "This file is in a Thread's checkout, and language servers read the project's own folder."
                .into(),
        );
    }
    Ok((target, root))
}

/// The bar for `path`. Starts no server. `probe` is a person's press on Look again.
pub fn state(state: &AppState, path: &str, probe: bool) -> Result<Row, String> {
    let Some((spec, _)) = spec_for(path) else {
        return Ok(Row {
            state: "none",
            ..Row::default()
        });
    };
    let (target, root) = place(state, path)?;
    Ok(row(state, spec, &root, &target, probe))
}

fn row(state: &AppState, spec: &'static Spec, root: &Path, target: &Path, probe: bool) -> Row {
    let yes = agreed(state, spec, root);
    let running = state.language_servers.get(spec, root);
    if let (Some(server), Some(_)) = (&running, &yes) {
        return server.row(target);
    }
    let blank = Row {
        server: Some(spec.program),
        ..Row::default()
    };
    match find(spec, root, &state.worktree_roots(), probe) {
        Err(absent) => Row {
            state: absent.state,
            why: Some(absent.why),
            on: yes.is_some(),
            ..blank
        },
        Ok(offer) => {
            let same = yes.as_ref() == Some(&Agreed::to(&offer));
            Row {
                state: if same { "idle" } else { "off" },
                why: yes.filter(|_| !same).map(|old| {
                    format!(
                        "You agreed to {}, and {} is now another program.",
                        old.program, spec.program
                    )
                }),
                on: same,
                offer: Some(offer),
                ..blank
            }
        }
    }
}

/// The person's yes for exactly `shown`, or their no. A yes also takes away a server that
/// stopped, so the next text starts a new one.
pub fn switch(
    state: &AppState,
    path: &str,
    shown: Option<(String, Vec<String>, String)>,
) -> Result<Row, String> {
    let (spec, _) =
        spec_for(path).ok_or("No language server in Tervin's table reads this file.")?;
    let root = project(state);
    let named = Path::new(path);
    let target = match place(state, path) {
        Ok((target, _)) => target,
        // A no does not need the file: it can have gone while its editor was open.
        Err(_)
            if shown.is_none()
                && (named.starts_with(&root) || named.starts_with(state.project_root())) =>
        {
            named.to_path_buf()
        }
        Err(why) => return Err(why),
    };
    match shown {
        Some((program, args, folder)) => {
            if root.display().to_string() != folder {
                return Err(
                    "The project changed since this was drawn, so nothing was turned on.".into(),
                );
            }
            let offer = find(spec, &root, &state.worktree_roots(), true).map_err(|a| a.why)?;
            if (&offer.program, &offer.args) != (&program, &args) {
                return Err(format!(
                    "{} is now {}, which is not what you were shown, so nothing was turned on.",
                    spec.program, offer.program
                ));
            }
            let yes = serde_json::to_string(&Agreed::to(&offer)).map_err(|e| e.to_string())?;
            state.store.kv_set(&key(spec, &root), &yes).map_err(|e| {
                format!("Your answer could not be stored ({e}), so nothing was turned on.")
            })?;
            state.language_servers.retire(
                |s| std::ptr::eq(s.spec, spec) && s.stop.load(Ordering::SeqCst),
                "",
            );
        }
        None => {
            let forgotten = state
                .language_servers
                .between_starts(|| state.store.kv_delete(&key(spec, &root)));
            state
                .language_servers
                .retire(|s| std::ptr::eq(s.spec, spec), "you turned it off");
            forgotten.map_err(|e| {
                format!("It was stopped, but your answer could not be removed ({e}), so it can start again.")
            })?;
        }
    }
    Ok(row(state, spec, &root, &target, false))
}

/// Hand `path`'s text over, starting the server the person agreed to, or say with no text that
/// the panel left the file. `owner` is the window.
pub fn sync(
    state: &AppState,
    owner: &str,
    path: &str,
    text: Option<String>,
    saved: bool,
) -> Result<Row, String> {
    let Some(text) = text else {
        // By the name it was opened under, since the file may be gone.
        for server in state.language_servers.slots.lock().iter() {
            server.close(|d| d.owner == owner && d.asked == path);
        }
        return Ok(Row::default());
    };
    if text.len() as u64 > crate::commands::MAX_TEXT_FILE {
        return Err(
            "This text is larger than the panel's limit, so no language server was given it."
                .into(),
        );
    }
    let Some((spec, language)) = spec_for(path) else {
        return Ok(Row {
            state: "none",
            ..Row::default()
        });
    };
    let (target, root) = place(state, path)?;
    let uri = uri(&target)?;
    if state.language_servers.get(spec, &root).is_none() {
        let before = row(state, spec, &root, &target, false);
        let Some(offer) = before.offer.clone().filter(|_| before.state == "idle") else {
            return Ok(before);
        };
        if let Err(why) = state.language_servers.start(state, spec, &root, offer) {
            return Ok(Row {
                state: "stopped",
                why: Some(why),
                ..before
            });
        }
    }
    // Asked again here: the switch may have gone off since it started.
    let mut mine = None;
    if agreed(state, spec, &root).is_some() {
        if let Some(server) = state.language_servers.get(spec, &root) {
            mine = Some(server.open(owner, path, uri, language, text, saved)?);
        }
    }
    let mut row = row(state, spec, &root, &target, false);
    // The number of this very text. Another window can have handed over the same file since, and
    // its number beside this window's text would put its errors there.
    if row.version.is_some() && row.version != mine {
        row.version = mine;
        row.report = None;
    }
    Ok(row)
}

/// Ask about one place in the text numbered `version`. Blocks for [`ASK_FOR`] at most.
pub fn ask(
    state: &AppState,
    owner: &str,
    path: &str,
    version: i64,
    what: Ask,
    at: Position,
) -> Result<Answer, String> {
    let (server, target, root) = running(state, path)?;
    let question = match what {
        Ask::Hover => Question::Hover,
        Ask::Definition => Question::Definition,
    };
    let uri = uri(&target)?;
    let params = json!({"textDocument": {"uri": uri}, "position": at});
    let said = server.ask(owner, &uri, version, question, params)?;
    Ok(match what {
        Ask::Hover => Answer {
            parts: hover_parts(&said["contents"]),
            ..Answer::default()
        },
        Ask::Definition => Answer {
            places: places(state, &root, &said),
            ..Answer::default()
        },
    })
}

/// The server that reads `path` and runs now, the file, and the project. Starts nothing.
fn running(state: &AppState, path: &str) -> Result<(Arc<Server>, PathBuf, PathBuf), String> {
    let (spec, _) =
        spec_for(path).ok_or("No language server in Tervin's table reads this file.")?;
    let (target, root) = place(state, path)?;
    let server = state
        .language_servers
        .get(spec, &root)
        .filter(|s| !s.stop.load(Ordering::SeqCst))
        .ok_or_else(|| format!("{} is not running.", spec.program))?;
    Ok((server, target, root))
}

/// What the server would change to format the text numbered `version`, in the order of the text.
/// Changes nothing and starts nothing. Blocks for [`ASK_FOR`] at most.
pub fn format(
    state: &AppState,
    owner: &str,
    path: &str,
    version: i64,
    tab_size: u32,
    insert_spaces: bool,
) -> Result<Vec<Edit>, String> {
    let (server, target, _) = running(state, path)?;
    let uri = uri(&target)?;
    let params = json!({"textDocument": {"uri": uri},
        "options": {"tabSize": tab_size, "insertSpaces": insert_spaces}});
    let said = server.ask(owner, &uri, version, Question::Format, params)?;
    edits(&said).ok_or_else(|| {
        format!(
            "{} answered with changes Tervin cannot apply.",
            server.spec.program
        )
    })
}

/// Every edit or none: half of a format is not one. Two that overlap have no one meaning.
fn edits(said: &Value) -> Option<Vec<Edit>> {
    if said.is_null() {
        return Some(Vec::new());
    }
    let place = |v: &Value| serde_json::from_value::<Position>(v.clone()).ok();
    let mut all = said
        .as_array()?
        .iter()
        .map(|v| {
            Some(Edit {
                from: place(&v["range"]["start"])?,
                to: place(&v["range"]["end"])?,
                text: v["newText"].as_str()?.to_string(),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let at = |p: &Position| (p.line, p.character);
    // Stable, so several insertions at one place stay in the order the server gave.
    all.sort_by_key(|e| (at(&e.from), at(&e.to)));
    let sound = all.iter().all(|e| at(&e.from) <= at(&e.to))
        && all.windows(2).all(|w| at(&w[0].to) <= at(&w[1].from));
    sound.then_some(all)
}

fn uri(path: &Path) -> Result<String, String> {
    tauri::Url::from_file_path(path)
        .map(String::from)
        .map_err(|()| format!("{} has no file address.", path.display()))
}

/// `MarkupContent`, or the older `MarkedString` and a list of them.
fn hover_parts(contents: &Value) -> Vec<Part> {
    let one = |v: &Value| -> Option<Part> {
        let text = v.as_str().or_else(|| v["value"].as_str())?;
        let text = clean(text, MAX_HOVER);
        (!text.trim().is_empty()).then(|| Part {
            // A `MarkedString` with a language is code, and plain text is not markdown.
            markdown: v.is_string() || v["kind"] == "markdown",
            text,
        })
    };
    match contents {
        Value::Array(all) => all.iter().take(MAX_PLACES).filter_map(one).collect(),
        other => one(other).into_iter().collect(),
    }
}

fn places(state: &AppState, root: &Path, said: &Value) -> Vec<Place> {
    let all: Vec<&Value> = match said {
        Value::Array(all) => all.iter().take(MAX_PLACES).collect(),
        Value::Object(_) => vec![said],
        _ => Vec::new(),
    };
    let shown_root = state.project_root();
    all.into_iter()
        .filter_map(|v| {
            // `Location`, or `LocationLink`.
            let uri = v["uri"].as_str().or_else(|| v["targetUri"].as_str())?;
            let range = if v["range"].is_object() {
                &v["range"]
            } else {
                &v["targetSelectionRange"]
            };
            let at = serde_json::from_value(range["start"].clone()).unwrap_or_default();
            let file = tauri::Url::parse(uri)
                .ok()
                .filter(|u| u.scheme() == "file")
                .and_then(|u| u.to_file_path().ok());
            let Some(file) = file else {
                return Some(Place {
                    path: clean(uri, 300),
                    at,
                    closed: Some("It is not a file on this machine.".into()),
                });
            };
            let name = file.display().to_string();
            Some(
                match crate::commands::confined_to_project(
                    Some(name.clone()),
                    &shown_root,
                    &state.worktree_roots(),
                ) {
                    // Under the name the explorer gives it, so it is the tab and the unsaved edit
                    // the person already has.
                    Ok(real) => Place {
                        path: real
                            .strip_prefix(root)
                            .map(|rest| shown_root.join(rest))
                            .unwrap_or(real)
                            .display()
                            .to_string(),
                        at,
                        closed: None,
                    },
                    Err(e) => Place {
                        path: clean(&name, 1000),
                        at,
                        closed: Some(clean(&e.message, 1000)),
                    },
                },
            )
        })
        .collect()
}

// ------------------------------------------------------------------ the servers

impl Servers {
    pub fn set_tell(&self, tell: crate::sidecar::Tell) {
        *self.tell.lock() = Some(tell);
    }

    fn get(&self, spec: &Spec, root: &Path) -> Option<Arc<Server>> {
        self.slots
            .lock()
            .iter()
            .find(|s| std::ptr::eq(s.spec, spec) && s.root == root)
            .cloned()
    }

    /// Do `change` while no start is between its last check and its spawn, so what a start reads
    /// there still holds when the program runs.
    pub fn between_starts<T>(&self, change: impl FnOnce() -> T) -> T {
        let _slots = self.slots.lock();
        change()
    }

    /// The window `owner` has gone, and with it the file it showed.
    pub fn left(&self, owner: &str) {
        for server in self.slots.lock().iter() {
            server.close(|d| d.owner == owner);
        }
    }

    /// Take the servers `which` names out of the table and end them.
    fn retire(&self, which: impl Fn(&Server) -> bool, why: &str) {
        let mut slots = self.slots.lock();
        let mut retiring = self.retiring.lock();
        retiring.retain(|s| !s.gone.load(Ordering::SeqCst));
        let before = slots.len();
        slots.retain(|server| {
            let going = which(server);
            if going {
                server.end(why);
                retiring.push(Arc::clone(server));
            }
            !going
        });
        let went = slots.len() < before;
        drop(retiring);
        drop(slots);
        // The bar reads the table, and a server that is out of it tells nobody.
        if let Some(tell) = self.tell.lock().clone().filter(|_| went) {
            tell(CHANGED_EVENT, Value::Null);
        }
    }

    /// End every server that is not for `root`: the project it was started for has closed.
    pub fn keep_only(&self, root: &Path) {
        let root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        self.retire(|s| s.root != root, "another project was opened");
    }

    /// End every server and what it started, for the way out.
    pub fn stop_all(&self) {
        let mut all = {
            let slots = self.slots.lock();
            // Under the lock a start holds, so none begins after this.
            self.quitting.store(true, Ordering::SeqCst);
            slots.clone()
        };
        all.extend(self.retiring.lock().iter().cloned());
        for server in &all {
            server.end("Tervin quit");
        }
        // Past the SIGKILL, with a second for what it started.
        let until = Instant::now() + GRACE + Duration::from_secs(1);
        while Instant::now() < until && all.iter().any(|s| !s.gone.load(Ordering::SeqCst)) {
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn start(
        &self,
        state: &AppState,
        spec: &'static Spec,
        root: &Path,
        offer: Offer,
    ) -> Result<(), String> {
        let mut slots = self.slots.lock();
        if self.quitting.load(Ordering::SeqCst) {
            return Err("Tervin is quitting.".into());
        }
        // Read again under the lock that the switch and a change of project take to end one.
        if agreed(state, spec, root) != Some(Agreed::to(&offer)) || project(state) != root {
            return Err("The project or your answer changed, so nothing was started.".into());
        }
        if slots
            .iter()
            .any(|s| std::ptr::eq(s.spec, spec) && s.root == root)
        {
            return Ok(());
        }
        let line = shell_words::join(std::iter::once(&offer.program).chain(&offer.args));
        let actor = format!("language server “{}”", spec.program);
        let mut ctx = ActionContext::external(spec.program, offer.folder.clone());
        ctx.actor = actor.clone();
        ctx.by_agent = false;
        ctx.ground = state.ground_at(&offer.folder);
        let decision = state
            .rules
            .preview(&line, &ctx, tervin_core::Answering::Policy)
            .decision;
        if let Decision::Deny { reason, .. } = decision {
            crate::sidecar::audit(state, &actor, &line, "denied", &reason);
            return Err(format!("Tervin Rules refused it: {reason}"));
        }
        crate::sidecar::audit(
            state,
            &actor,
            &line,
            "allowed",
            "You agreed to this program for this project.",
        )
        .ok_or_else(|| crate::recorder::NOT_RECORDED.to_string())?;

        let mut command = std::process::Command::new(&offer.program);
        command
            .args(&offer.args)
            .current_dir(root)
            // The toolchain a project names is not fetched for it.
            .env("RUSTUP_AUTO_INSTALL", "0")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0);
        let dirs = binaries::search_dirs_without_probe();
        if let Ok(path) = std::env::join_paths(dirs.iter().filter(|d| d.is_absolute())) {
            command.env("PATH", path);
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("{} could not be started ({e}).", offer.program))?;
        let (out, queue) = sync_channel(MAX_QUEUED);
        let server = Arc::new(Server {
            spec,
            root: root.to_path_buf(),
            offer,
            group: Mutex::new(child.id() as i32),
            stop: AtomicBool::new(false),
            asked: AtomicBool::new(false),
            why: Mutex::new(None),
            gone: AtomicBool::new(false),
            changed: AtomicBool::new(true),
            inner: Mutex::new(Inner::default()),
            out,
            queued: AtomicUsize::new(0),
            writing: Mutex::new(None),
            errors: Mutex::new(VecDeque::new()),
        });
        let (stdin, stdout, stderr) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take());
        let tell = Arc::clone(&self.tell);
        let mine = Arc::clone(&server);
        let watching = std::thread::Builder::new()
            .name("language-server".into())
            .spawn(move || mine.watch(child, &tell));
        if let Err(e) = watching {
            // The thread that would reap it does not exist, so it is ended here; its id is not
            // reused before this process ends, because nothing reaps it.
            server.signal(libc::SIGKILL);
            // SAFETY: reaps this module's own child, which was just killed.
            unsafe { libc::waitpid(*server.group.lock(), std::ptr::null_mut(), 0) };
            return Err(format!("Tervin could not start a thread for it ({e})."));
        }
        let mut begun = Vec::new();
        let thread = || std::thread::Builder::new().name("language-server-io".into());
        if let (Some(stdin), Some(stdout), Some(stderr)) = (stdin, stdout, stderr) {
            let (a, b, c) = (
                Arc::clone(&server),
                Arc::clone(&server),
                Arc::clone(&server),
            );
            begun.push(thread().spawn(move || a.feed(stdin, &queue)));
            begun.push(thread().spawn(move || b.read(Pipe::new(stdout, &b.gone))));
            begun.push(thread().spawn(move || c.read_errors(Pipe::new(stderr, &c.gone))));
        }
        if begun.len() != 3 || begun.iter().any(|t| t.is_err()) {
            server.end("Tervin could not start the threads that speak to it");
        }
        server.initialize();
        slots.push(server);
        Ok(())
    }
}

impl Server {
    /// Say it stopped and let [`Self::watch`] end it. Takes no lock another caller could hold, so
    /// it can be called with `inner` held.
    fn end(&self, why: &str) {
        self.why.lock().get_or_insert_with(|| why.to_string());
        self.stop.store(true, Ordering::SeqCst);
        self.changed.store(true, Ordering::SeqCst);
    }

    fn signal(&self, signal: i32) {
        let group = self.group.lock();
        if *group > 0 {
            // SAFETY: kill(2) of the group whose leader this module spawned and, while the lock
            // is held, has not reaped, so the id is still that group's.
            unsafe { libc::kill(-*group, signal) };
        }
    }

    fn row(&self, target: &Path) -> Row {
        let inner = self.inner.lock();
        let doc = uri(target).ok().and_then(|uri| inner.docs.get(&uri));
        let why = self.why.lock().clone();
        let mut busy: Vec<&str> = inner.busy.values().map(String::as_str).collect();
        busy.sort_unstable();
        if inner.loading && busy.is_empty() {
            busy.push("loading the project");
        }
        Row {
            server: Some(self.spec.program),
            state: match (&why, inner.ready) {
                (Some(_), _) => "stopped",
                (None, false) => "starting",
                (None, true) => "running",
            },
            report: doc.filter(|_| why.is_none()).and_then(Doc::report),
            why,
            offer: Some(self.offer.clone()),
            on: true,
            version: doc.map(|d| d.version),
            busy: (!busy.is_empty()).then(|| clean(&busy.join(", "), 200)),
            said: inner.said.clone(),
            refused: inner.refused.clone(),
            hover: inner.hover,
            definition: inner.definition,
            formatting: inner.formatting,
        }
    }

    // -------------------------------------------------------------- sending

    /// Queue one message. Never waits: a full queue means it stopped reading, and it is ended.
    fn send(&self, message: &Value) {
        let body = message.to_string();
        let frame = format!("Content-Length: {}\r\n\r\n{body}", body.len()).into_bytes();
        let size = frame.len();
        let before = self.queued.fetch_add(size, Ordering::SeqCst);
        if before > MAX_WAITING || self.out.try_send(frame).is_err() {
            self.queued.fetch_sub(size, Ordering::SeqCst);
            self.end("it stopped reading what Tervin sends");
        }
    }

    fn request(&self, inner: &mut Inner, method: &str, params: Value, waiting: Waiting) -> i64 {
        inner.next_id += 1;
        let id = inner.next_id;
        inner.waiting.insert(id, waiting);
        self.send(&json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}));
        id
    }

    fn notify(&self, method: &str, params: Value) {
        self.send(&json!({"jsonrpc": "2.0", "method": method, "params": params}));
    }

    fn cancel(&self, inner: &mut Inner, which: impl Fn(&Waiting) -> bool) {
        let ids: Vec<i64> = inner
            .waiting
            .iter()
            .filter(|(_, w)| which(w))
            .map(|(id, _)| *id)
            .collect();
        for id in ids {
            inner.waiting.remove(&id);
            self.notify("$/cancelRequest", json!({ "id": id }));
        }
    }

    fn initialize(&self) {
        let folder = uri(&self.root).unwrap_or_default();
        let name = self.root.file_name().unwrap_or_default().to_string_lossy();
        let params = json!({
            "processId": std::process::id(),
            "rootUri": folder,
            "workspaceFolders": [{"uri": folder, "name": name}],
            // The TypeScript server otherwise runs npm to fetch type packages by itself.
            "initializationOptions": {"disableAutomaticTypingAcquisition": true},
            "capabilities": {
                "general": {"positionEncodings": ["utf-16"]},
                "window": {"workDoneProgress": true},
                "workspace": {"workspaceFolders": true, "configuration": true, "applyEdit": false,
                    "diagnostics": {"refreshSupport": true}},
                "textDocument": {
                    "synchronization": {"didSave": true},
                    "publishDiagnostics": {"versionSupport": true},
                    "diagnostic": {},
                    "hover": {"contentFormat": ["markdown", "plaintext"]},
                    "definition": {"linkSupport": true},
                    "formatting": {},
                },
                // rust-analyzer's own way to say it has finished loading.
                "experimental": {"serverStatusNotification": true},
            },
        });
        self.request(
            &mut self.inner.lock(),
            "initialize",
            params,
            Waiting::Initialize,
        );
    }

    fn open(
        &self,
        owner: &str,
        asked: &str,
        uri: String,
        language: &'static str,
        text: String,
        saved: bool,
    ) -> Result<i64, String> {
        let mut inner = self.inner.lock();
        let version = NEXT_VERSION.fetch_add(1, Ordering::SeqCst);
        // A window shows one file, so another of its own is one it left without saying so.
        self.close_each(&mut inner, |other, d| d.owner == owner && other != uri);
        // Refused, not traded for another window's file: that window would take it back.
        if !inner.docs.contains_key(&uri) && inner.docs.len() >= MAX_DOCS {
            return Err(format!(
                "{} already reads {MAX_DOCS} open files, so it was not given this one.",
                self.spec.program
            ));
        }
        let doc = inner.docs.entry(uri).or_insert_with(|| Doc {
            asked: String::new(),
            owner: String::new(),
            language,
            version,
            opened: false,
            text: None,
            saved: false,
            pushed: None,
            pulled: None,
        });
        doc.asked = asked.to_string();
        doc.owner = owner.to_string();
        doc.version = version;
        doc.text = Some(text);
        doc.saved |= saved;
        self.flush(&mut inner);
        Ok(version)
    }

    fn close(&self, which: impl Fn(&Doc) -> bool) {
        self.close_each(&mut self.inner.lock(), |_, d| which(d));
    }

    fn close_each(&self, inner: &mut Inner, which: impl Fn(&str, &Doc) -> bool) {
        let uris: Vec<String> = inner
            .docs
            .iter()
            .filter(|(uri, d)| which(uri, d))
            .map(|(uri, _)| uri.clone())
            .collect();
        for uri in uris {
            self.forget(inner, &uri);
        }
    }

    fn forget(&self, inner: &mut Inner, uri: &str) {
        self.cancel(
            inner,
            |w| matches!(w, Waiting::Pull { uri: u, .. } if u == uri),
        );
        if inner.docs.remove(uri).is_some_and(|d| d.opened) {
            self.notify(
                "textDocument/didClose",
                json!({"textDocument": {"uri": uri}}),
            );
        }
    }

    /// Queue each file's newest text, while little is waiting. The writer calls this again when
    /// the queue is empty, so a text held here is sent then, and only the newest one.
    fn flush(&self, inner: &mut Inner) {
        if !inner.ready {
            return;
        }
        let waiting: Vec<String> = inner
            .docs
            .iter()
            .filter(|(_, d)| d.text.is_some())
            .map(|(uri, _)| uri.clone())
            .collect();
        for uri in waiting {
            if self.queued.load(Ordering::SeqCst) > TEXT_WAITS_ABOVE {
                return;
            }
            let Some(doc) = inner.docs.get_mut(&uri) else {
                continue;
            };
            let Some(text) = doc.text.take() else {
                continue;
            };
            if std::mem::replace(&mut doc.opened, true) {
                self.notify(
                    "textDocument/didChange",
                    json!({"textDocument": {"uri": uri, "version": doc.version},
                        "contentChanges": [{"text": text}]}),
                );
            } else {
                self.notify(
                    "textDocument/didOpen",
                    json!({"textDocument": {"uri": uri, "languageId": doc.language,
                        "version": doc.version, "text": text}}),
                );
            }
            if std::mem::take(&mut doc.saved) {
                self.notify(
                    "textDocument/didSave",
                    json!({"textDocument": {"uri": uri}}),
                );
            }
            self.pull(inner, &uri);
        }
    }

    /// Ask for the errors of the text just sent, where the server answers that. Some servers do
    /// not repeat a set that did not change, and a report about older text is not used here. Not
    /// while a newer text waits: the answer would be about the older one, under the newer number.
    fn pull(&self, inner: &mut Inner, uri: &str) {
        let Some(identifier) = inner.pull.clone() else {
            return;
        };
        let Some(version) = inner
            .docs
            .get(uri)
            .filter(|d| d.opened && d.text.is_none())
            .map(|d| d.version)
        else {
            return;
        };
        self.cancel(
            inner,
            |w| matches!(w, Waiting::Pull { uri: u, .. } if u == uri),
        );
        let mut params = json!({"textDocument": {"uri": uri}});
        if let Some(identifier) = identifier {
            params["identifier"] = json!(identifier);
        }
        let waiting = Waiting::Pull {
            uri: uri.to_string(),
            version,
        };
        self.request(inner, "textDocument/diagnostic", params, waiting);
    }

    fn pull_all(&self, inner: &mut Inner) {
        inner.pull_again = None;
        let uris: Vec<String> = inner.docs.keys().cloned().collect();
        for uri in uris {
            self.pull(inner, &uri);
        }
    }

    fn ask(
        &self,
        owner: &str,
        uri: &str,
        version: i64,
        what: Question,
        params: Value,
    ) -> Result<Value, String> {
        let name = self.spec.program;
        let (answer, answered) = sync_channel(1);
        let id = {
            let mut inner = self.inner.lock();
            let (able, method) = match what {
                Question::Hover => (inner.hover, "textDocument/hover"),
                Question::Definition => (inner.definition, "textDocument/definition"),
                Question::Format => (inner.formatting, "textDocument/formatting"),
            };
            if !inner.ready {
                return Err(format!("{name} is still starting."));
            }
            if !able {
                return Err(format!("{name} says it does not answer this."));
            }
            if !inner
                .docs
                .get(uri)
                .is_some_and(|d| d.version == version && d.text.is_none())
            {
                return Err(format!("{name} has not read this text yet."));
            }
            self.cancel(
                &mut inner,
                |w| matches!(w, Waiting::Ask { owner: o, what: a, .. } if o == owner && *a == what),
            );
            self.request(
                &mut inner,
                method,
                params,
                Waiting::Ask {
                    owner: owner.to_string(),
                    what,
                    answer,
                },
            )
        };
        match answered.recv_timeout(ASK_FOR) {
            Ok(answer) => answer,
            Err(RecvTimeoutError::Disconnected) => Err(
                "The question was dropped: a newer one was asked, or the server stopped.".into(),
            ),
            Err(RecvTimeoutError::Timeout) => {
                let mut inner = self.inner.lock();
                if inner.waiting.remove(&id).is_some() {
                    self.notify("$/cancelRequest", json!({ "id": id }));
                }
                Err(format!(
                    "{name} did not answer in {} seconds.",
                    ASK_FOR.as_secs()
                ))
            }
        }
    }

    // -------------------------------------------------------------- its threads

    /// [`Self::write`], and then its input held open until [`Self::watch`] has listed what it
    /// started: a server that ends when its input closes would be gone before that look, and
    /// what it started in the last second would be left running.
    fn feed(&self, stdin: impl AsRawFd + Write, queue: &Receiver<Vec<u8>>) {
        let mut pipe = Pipe::new(stdin, &self.stop);
        self.write(&mut pipe, queue);
        while !self.asked.load(Ordering::SeqCst) && !self.gone.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn write(&self, mut pipe: impl Write, queue: &Receiver<Vec<u8>>) {
        while !self.stop.load(Ordering::SeqCst) {
            // Woken now and then to see a stop.
            let Ok(frame) = queue.recv_timeout(Duration::from_millis(200)) else {
                continue;
            };
            *self.writing.lock() = Some(Instant::now());
            let wrote = pipe.write_all(&frame).and_then(|()| pipe.flush());
            *self.writing.lock() = None;
            if wrote.is_err() {
                // It closed its input, which it does by ending, and `watch` says how; this is for
                // one that went on without it, and would be called running for good.
                std::thread::sleep(Duration::from_millis(500));
                return self.end("it closed its input");
            }
            if self.queued.fetch_sub(frame.len(), Ordering::SeqCst) == frame.len() {
                self.flush(&mut self.inner.lock());
            }
        }
    }

    fn read(&self, pipe: impl Read) {
        let mut reader = BufReader::new(pipe);
        loop {
            match read_message(&mut reader) {
                Ok(Some(message)) => self.receive(&message),
                Ok(None) => {
                    // Its end comes with its output's, and `watch` says how; this is for one that
                    // closed its output and went on.
                    std::thread::sleep(Duration::from_millis(500));
                    return self.end("it closed its output");
                }
                Err(why) => return self.end(&why),
            }
        }
    }

    fn read_errors(&self, pipe: impl Read) {
        let mut reader = BufReader::new(pipe);
        let mut line = Vec::new();
        while (&mut reader)
            .take(MAX_HEADER)
            .read_until(b'\n', &mut line)
            .is_ok_and(|n| n > 0)
        {
            let text = crate::proofmesh::tidy(&String::from_utf8_lossy(&line));
            line.clear();
            if text.is_empty() {
                continue;
            }
            let mut kept = self.errors.lock();
            kept.push_back(text);
            // Enough for a program's own "what went wrong" and not its log.
            while kept.len() > 4 {
                kept.pop_front();
            }
        }
    }

    /// Wait for its end, keep its bounds, and end it with everything it started.
    fn watch(&self, mut child: std::process::Child, tell: &Mutex<Option<crate::sidecar::Tell>>) {
        let pid = child.id() as i32;
        let born = Instant::now();
        let nudge = || {
            if self.changed.swap(false, Ordering::SeqCst) {
                if let Some(tell) = tell.lock().clone() {
                    tell(CHANGED_EVENT, Value::Null);
                }
            }
        };
        let mut started: Vec<ChildProcess> = Vec::new();
        let mut looked: Option<Instant> = None;
        let mut stopping: Option<Instant> = None;
        while !crate::sidecar::exited(pid) {
            let stop = self.stop.load(Ordering::SeqCst);
            // rust-analyzer gives cargo a group of its own, which the group's signal does not
            // reach, and once the server is gone nothing says whose child it was.
            if stop || looked.is_none_or(|at| at.elapsed() > Duration::from_secs(1)) {
                looked = Some(Instant::now());
                started.retain(still_there);
                for found in descendants(pid) {
                    if !started.contains(&found) {
                        started.push(found);
                    }
                }
            }
            if stop {
                match stopping {
                    None => {
                        stopping = Some(Instant::now());
                        // Whoever is waiting for an answer is told now.
                        self.inner.lock().waiting.clear();
                        self.signal(libc::SIGTERM);
                        self.asked.store(true, Ordering::SeqCst);
                    }
                    Some(since) if since.elapsed() > GRACE => self.signal(libc::SIGKILL),
                    Some(_) => {}
                }
            } else {
                self.keep_bounds(born);
            }
            nudge();
            std::thread::sleep(Duration::from_millis(50));
        }
        {
            let mut group = self.group.lock();
            if *group > 0 {
                // SAFETY: the leader has exited and is not reaped, so the id is still this group's.
                unsafe { libc::kill(-*group, libc::SIGKILL) };
            }
            *group = 0;
        }
        while let Some(one) = started.pop() {
            let under = descendants(one.pid as i32);
            // After the look and right before the signal. macOS has no way to signal a process
            // by more than its id, so the moment between these two lines is not closed.
            if still_there(&one) {
                // SAFETY: only sends a signal, to a process whose start time was just read as the
                // one this server started.
                unsafe { libc::kill(one.pid as i32, libc::SIGKILL) };
                started.extend(under);
            }
        }
        let status = child.wait();
        // Its last words may still be in the pipe.
        std::thread::sleep(Duration::from_millis(50));
        let words = Vec::from(std::mem::take(&mut *self.errors.lock())).join(" / ");
        let how = match status.ok().and_then(|s| s.code()) {
            Some(code) => format!("it exited with status {code}"),
            None => "a signal ended it".to_string(),
        };
        self.end(&if words.is_empty() {
            how
        } else {
            format!("{how}; it wrote: {words}")
        });
        self.inner.lock().waiting.clear();
        self.gone.store(true, Ordering::SeqCst);
        nudge();
    }

    fn keep_bounds(&self, born: Instant) {
        if self
            .writing
            .lock()
            .is_some_and(|at| at.elapsed() > WRITE_FOR)
        {
            self.end("it stopped reading what Tervin sends");
        }
        let mut inner = self.inner.lock();
        if !inner.ready && born.elapsed() > START_FOR {
            self.end("it did not answer within a minute of starting");
        }
        if inner.pull_again.is_some_and(|at| at <= Instant::now()) {
            self.pull_all(&mut inner);
        }
    }

    // -------------------------------------------------------------- receiving

    fn receive(&self, message: &Value) {
        let mut inner = self.inner.lock();
        let params = &message["params"];
        match (message["method"].as_str(), message.get("id")) {
            (Some(method), Some(id)) => self.requested(&mut inner, method, id, params),
            (Some(method), None) => self.told(&mut inner, method, params),
            (None, Some(id)) => {
                let waiting = id.as_i64().and_then(|id| inner.waiting.remove(&id));
                if let Some(waiting) = waiting {
                    self.answered(&mut inner, waiting, message);
                }
            }
            (None, None) => {}
        }
        self.changed.store(true, Ordering::SeqCst);
    }

    /// The server asks Tervin for something. It is always answered, so it does not wait, and
    /// nothing it asks for changes a file, opens anything or runs anything.
    fn requested(&self, inner: &mut Inner, method: &str, id: &Value, params: &Value) {
        let result = match method {
            "workspace/applyEdit" => {
                inner.refused = Some("change files".into());
                json!({"applied": false, "failureReason": "Tervin does not let a language server change files."})
            }
            "window/showDocument" => {
                inner.refused = Some("open a file or an address".into());
                json!({"success": false})
            }
            // One per item asked for: no setting, so the server uses its own.
            "workspace/configuration" => {
                let asked = params["items"].as_array().map_or(0, Vec::len);
                Value::Array(vec![Value::Null; asked.min(1000)])
            }
            "workspace/diagnostic/refresh" => {
                self.pull_all(inner);
                Value::Null
            }
            "window/workDoneProgress/create" | "window/showMessageRequest" => {
                if method == "window/showMessageRequest" {
                    inner.said = params["message"].as_str().map(|m| clean(m, 600));
                }
                Value::Null
            }
            _ => {
                self.send(&json!({"jsonrpc": "2.0", "id": id, "error":
                    {"code": -32601, "message": "Tervin does not do this for a language server."}}));
                return;
            }
        };
        self.send(&json!({"jsonrpc": "2.0", "id": id, "result": result}));
    }

    fn told(&self, inner: &mut Inner, method: &str, params: &Value) {
        match method {
            "textDocument/publishDiagnostics" => {
                let Some(doc) = params["uri"].as_str().and_then(|u| {
                    // Servers spell an address in more than one way (`%2B` and `+`).
                    let same = tauri::Url::parse(u).ok()?.to_file_path().ok()?;
                    inner.docs.get_mut(&uri(&same).ok()?)
                }) else {
                    return;
                };
                if !params["diagnostics"].is_array() {
                    return;
                }
                let numbered = params["version"].as_i64();
                // Late, about older text: it must not take the place of what is known of this one.
                if numbered.is_some_and(|n| n != doc.version) {
                    return;
                }
                // A text still waiting to be sent cannot be what this is about.
                if numbered.is_none() && doc.text.is_some() {
                    return;
                }
                let version = numbered.unwrap_or(doc.version);
                doc.pushed = Some((
                    version,
                    problems(&params["diagnostics"], numbered.is_none()),
                ));
            }
            "$/progress" => {
                let token = params["token"].to_string();
                match params["value"]["kind"].as_str() {
                    // A server names a handful at once; past this it is not keeping count.
                    Some("begin") if inner.busy.len() < 64 => {
                        let title = params["value"]["title"].as_str().unwrap_or("working");
                        inner.busy.insert(token, clean(title, 80));
                    }
                    Some("end") => {
                        inner.busy.remove(&token);
                    }
                    _ => {}
                }
            }
            "experimental/serverStatus" => {
                inner.loading = params["quiescent"] == false;
                inner.said = params["message"]
                    .as_str()
                    .filter(|_| params["health"] != "ok")
                    .map(|m| clean(m, 600));
            }
            // 1 is an error and 2 a warning; the rest is chatter.
            "window/showMessage" if matches!(params["type"].as_i64(), Some(1 | 2)) => {
                inner.said = params["message"].as_str().map(|m| clean(m, 600));
            }
            _ => {}
        }
    }

    fn answered(&self, inner: &mut Inner, waiting: Waiting, message: &Value) {
        let error = message.get("error").filter(|e| !e.is_null());
        match waiting {
            Waiting::Initialize => {
                if let Some(error) = error {
                    let words = clean(error["message"].as_str().unwrap_or("no reason"), 300);
                    return self.end(&format!("it refused to start: {words}"));
                }
                let can = &message["result"]["capabilities"];
                let encoding = can["positionEncoding"].as_str().unwrap_or("utf-16");
                if encoding != "utf-16" {
                    return self.end("it counts positions in a way Tervin does not read");
                }
                // A number, or an object that holds it; 0 is "I do not follow edits".
                let sync = &can["textDocumentSync"];
                let follows = sync.as_i64().or_else(|| sync["change"].as_i64());
                if !matches!(follows, Some(1 | 2)) {
                    return self.end(
                        "it does not follow a file's edits, so its errors would be about old text",
                    );
                }
                let has = |v: &Value| v.is_object() || v == &Value::Bool(true);
                inner.hover = has(&can["hoverProvider"]);
                inner.definition = has(&can["definitionProvider"]);
                inner.formatting = has(&can["documentFormattingProvider"]);
                inner.pull = has(&can["diagnosticProvider"]).then(|| {
                    can["diagnosticProvider"]["identifier"]
                        .as_str()
                        .map(str::to_string)
                });
                self.notify("initialized", json!({}));
                inner.ready = true;
                self.flush(inner);
            }
            Waiting::Ask { answer, .. } => {
                // The channel holds one, and this is the one: it never waits.
                let _ = answer.try_send(match error {
                    Some(error) => Err(format!(
                        "{} answered with an error: {}",
                        self.spec.program,
                        clean(error["message"].as_str().unwrap_or("no reason"), 300)
                    )),
                    // `null` is an answer; no `result` at all is not one.
                    None => message
                        .get("result")
                        .cloned()
                        .ok_or_else(|| format!("{} answered without a result.", self.spec.program)),
                });
            }
            Waiting::Pull { uri, version } => {
                if let Some(error) = error {
                    // The server dropped it because its own picture of the project moved.
                    if matches!(error["code"].as_i64(), Some(-32802 | -32801)) {
                        inner.pull_again = Some(Instant::now() + Duration::from_secs(1));
                    }
                } else if let Some(doc) = inner.docs.get_mut(&uri) {
                    if message["result"]["items"].is_array() {
                        doc.pulled = Some((version, problems(&message["result"]["items"], false)));
                    }
                }
            }
        }
    }
}

impl Doc {
    /// What was said about the newest text, or nothing when nothing was.
    fn report(&self) -> Option<Report> {
        let mut now = [&self.pulled, &self.pushed]
            .into_iter()
            .flatten()
            .filter(|(version, _)| *version == self.version)
            .map(|(_, report)| report.clone());
        let mut whole = now.next()?;
        for also in now {
            // Some servers both answer and publish, and one error is not two.
            for problem in also.problems {
                if !whole.problems.contains(&problem) {
                    whole.problems.push(problem);
                }
            }
            whole.more += also.more;
            whole.unnumbered |= also.unnumbered;
        }
        Some(whole)
    }
}

fn problems(items: &Value, unnumbered: bool) -> Report {
    let all = items.as_array().map(Vec::as_slice).unwrap_or_default();
    let at = |v: &Value| serde_json::from_value::<Position>(v.clone()).unwrap_or_default();
    Report {
        problems: all
            .iter()
            .take(MAX_PROBLEMS)
            .map(|item| Problem {
                from: at(&item["range"]["start"]),
                to: at(&item["range"]["end"]),
                severity: match item["severity"].as_i64() {
                    Some(2) => "warning",
                    Some(3) => "information",
                    Some(4) => "hint",
                    _ => "error",
                },
                message: clean(item["message"].as_str().unwrap_or_default(), MAX_MESSAGE),
                source: item["source"].as_str().map(|s| clean(s, 60)),
            })
            .collect(),
        more: all.len().saturating_sub(MAX_PROBLEMS),
        unnumbered,
    }
}

/// One message, `None` at the end of the pipe, or why what came is not one.
fn read_message(reader: &mut impl BufRead) -> Result<Option<Value>, String> {
    let not_it = || "what it writes is not the language server protocol".to_string();
    let mut header = reader.by_ref().take(MAX_HEADER);
    let mut length = None;
    loop {
        let mut line = Vec::new();
        match header.read_until(b'\n', &mut line) {
            Ok(0) if header.limit() == 0 => return Err(not_it()),
            Ok(0) | Err(_) => return Ok(None),
            Ok(_) => {}
        }
        let line = String::from_utf8_lossy(&line);
        let line = line.trim_end();
        if line.is_empty() {
            break;
        }
        let (name, value) = line.split_once(':').ok_or_else(not_it)?;
        if name.eq_ignore_ascii_case("content-length") {
            length = Some(value.trim().parse::<usize>().map_err(|_| not_it())?);
        }
    }
    let length = length.ok_or_else(not_it)?;
    if length > MAX_BODY {
        return Err(format!(
            "it sent a message of {length} bytes, and Tervin reads at most {MAX_BODY}"
        ));
    }
    let mut body = vec![0; length];
    if reader.read_exact(&mut body).is_err() {
        return Ok(None);
    }
    serde_json::from_slice(&body)
        .map(Some)
        .map_err(|_| not_it())
}

/// Tervin's end of a pipe, given up when `over` is set. A process the server left behind can hold
/// the other end open for good, and a plain read or write would keep its thread with it.
struct Pipe<'a, T> {
    end: T,
    over: &'a AtomicBool,
}

impl<'a, T: AsRawFd> Pipe<'a, T> {
    fn new(end: T, over: &'a AtomicBool) -> Self {
        let fd = end.as_raw_fd();
        // SAFETY: fcntl on a descriptor `end` owns. The flag is this end's alone. If it is not
        // taken, a read or a write waits as it otherwise would.
        unsafe {
            let flags = libc::fcntl(fd, libc::F_GETFL);
            if flags >= 0 {
                libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK);
            }
        }
        Self { end, over }
    }

    /// `work`, tried again each time the pipe is ready for `events`.
    fn when_ready(
        &mut self,
        events: i16,
        mut work: impl FnMut(&mut T) -> std::io::Result<usize>,
    ) -> std::io::Result<usize> {
        loop {
            if self.over.load(Ordering::SeqCst) {
                return Err(std::io::ErrorKind::BrokenPipe.into());
            }
            match work(&mut self.end) {
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    let mut one = libc::pollfd {
                        fd: self.end.as_raw_fd(),
                        events,
                        revents: 0,
                    };
                    // SAFETY: one valid pollfd, and a wait that ends to look at `over` again.
                    unsafe { libc::poll(&mut one, 1, 200) };
                }
                done => return done,
            }
        }
    }
}

impl<T: AsRawFd + Read> Read for Pipe<'_, T> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.when_ready(libc::POLLIN, |end| end.read(buf))
    }
}

impl<T: AsRawFd + Write> Write for Pipe<'_, T> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.when_ready(libc::POLLOUT, |end| end.write(buf))
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.end.flush()
    }
}

// ------------------------------------------------------------------ what it started

pub(crate) fn still_there(one: &ChildProcess) -> bool {
    process::read(one.pid).as_ref() == Some(one)
}

/// Every process under `pid` now, which the caller knows to be the one it means. A child counts
/// only while it still names its parent and that parent is still the same process, since either id
/// can be given away between two questions. Bounded, because the kernel's answer is a moving thing.
#[cfg(target_os = "macos")]
pub(crate) fn descendants(pid: i32) -> Vec<ChildProcess> {
    let mut found: Vec<ChildProcess> = Vec::new();
    let mut parents = vec![(pid, None)];
    while let Some((parent, known)) = parents.pop() {
        let mut children = [0i32; 512];
        // SAFETY: the kernel is given the buffer's own size in bytes and fills whole ids.
        let count = unsafe {
            libc::proc_listchildpids(
                parent,
                children.as_mut_ptr().cast(),
                std::mem::size_of_val(&children) as i32,
            )
        };
        for child in children.into_iter().take(count.max(0) as usize) {
            if found.len() >= 1024 {
                return found;
            }
            let Some(one) = (child > 1)
                .then(|| process::read_lineage(child as u32))
                .flatten()
                .filter(|l| l.parent == parent as u32)
                .map(|l| l.process)
            else {
                continue;
            };
            if known.as_ref().is_none_or(still_there) && !found.contains(&one) {
                found.push(one);
                parents.push((child, Some(one)));
            }
        }
    }
    found
}

/// Only its own group is ended here, and no other platform is claimed.
#[cfg(not(target_os = "macos"))]
pub(crate) fn descendants(_pid: i32) -> Vec<ChildProcess> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_header_without_a_length_or_with_an_oversized_one_is_refused_before_its_body_is_read() {
        let read = |bytes: &[u8]| read_message(&mut std::io::BufReader::new(bytes));
        assert_eq!(
            read(b"content-length: 4\r\nX: y\r\n\r\nnull").unwrap(),
            Some(Value::Null)
        );
        assert!(read(b"").unwrap().is_none());
        assert!(read(b"running 1 test\n").is_err());
        assert!(read(b"X: y\r\n\r\n{}").is_err());
        assert!(read(b"Content-Length: 99999999\r\n\r\n")
            .unwrap_err()
            .contains("99999999"));
        assert!(read(&vec![b'a'; 5000]).is_err());
    }

    #[test]
    fn hover_text_in_every_shape_the_protocol_has_loses_what_would_turn_it_round() {
        let md = |text: &str| Part {
            markdown: true,
            text: text.into(),
        };
        assert_eq!(
            hover_parts(&json!({"kind": "markdown", "value": "a\u{202E}b\u{7}\nc"})),
            [md("ab\nc")]
        );
        assert_eq!(
            hover_parts(&json!(["x", {"language": "c", "value": "int *p"}, ""])),
            [
                md("x"),
                Part {
                    markdown: false,
                    text: "int *p".into()
                }
            ]
        );
        assert!(hover_parts(&Value::Null).is_empty());
        assert_eq!(clean("åäö", 2), "åä…");
    }

    #[test]
    fn a_pipe_a_stray_process_holds_open_does_not_keep_a_thread() {
        for writes in [false, true] {
            // Both ends stay open and nobody serves the other one.
            let (reader, writer) = std::io::pipe().unwrap();
            let over = &AtomicBool::new(false);
            std::thread::scope(|scope| {
                let (r, w) = (reader.try_clone().unwrap(), writer.try_clone().unwrap());
                let stuck = scope.spawn(move || match writes {
                    true => Pipe::new(w, over).write_all(&[0; 1 << 20]),
                    false => Pipe::new(r, over).read_exact(&mut [0]),
                });
                std::thread::sleep(Duration::from_millis(100));
                assert!(!stuck.is_finished());
                over.store(true, Ordering::SeqCst);
                assert!(stuck.join().unwrap().is_err());
            });
        }
    }

    fn unstarted(inner: Inner) -> (Server, Receiver<Vec<u8>>) {
        let (out, sent) = sync_channel(8);
        let server = Server {
            spec: &TABLE[0],
            root: "/".into(),
            offer: Offer {
                program: String::new(),
                real: None,
                args: Vec::new(),
                folder: String::new(),
                does: "",
            },
            group: Mutex::new(0),
            stop: AtomicBool::new(false),
            asked: AtomicBool::new(false),
            why: Mutex::new(None),
            gone: AtomicBool::new(false),
            changed: AtomicBool::new(false),
            inner: Mutex::new(inner),
            out,
            queued: AtomicUsize::new(0),
            writing: Mutex::new(None),
            errors: Mutex::new(VecDeque::new()),
        };
        (server, sent)
    }

    #[test]
    fn a_servers_input_stays_open_until_what_it_started_has_been_listed() {
        use std::os::unix::net::UnixStream;
        let (server, queue) = unstarted(Inner::default());
        let (mut theirs, ours) = UnixStream::pair().unwrap();
        theirs
            .set_read_timeout(Some(Duration::from_millis(600)))
            .unwrap();
        server.stop.store(true, Ordering::SeqCst);
        std::thread::scope(|scope| {
            scope.spawn({
                let server = &server;
                move || server.feed(ours, &queue)
            });
            let early = theirs.read(&mut [0]);
            server.asked.store(true, Ordering::SeqCst);
            assert!(early.is_err(), "closed before the look: {early:?}");
            assert_eq!(theirs.read(&mut [0]).unwrap(), 0, "and closed after it");
        });
    }

    #[test]
    fn errors_are_not_asked_for_under_the_number_of_a_text_still_waiting_to_be_sent() {
        let (server, sent) = unstarted(Inner {
            ready: true,
            pull: Some(None),
            ..Inner::default()
        });
        // More than a text joins behind.
        server.queued.store(TEXT_WAITS_ABOVE + 1, Ordering::SeqCst);
        let open = |text: &str| {
            server
                .open(
                    "w",
                    "/a.rs",
                    "file:///a.rs".into(),
                    "rust",
                    text.into(),
                    false,
                )
                .unwrap()
        };
        open("one");
        server
            .inner
            .lock()
            .docs
            .get_mut("file:///a.rs")
            .unwrap()
            .opened = true;
        let version = open("two");
        let refresh = || {
            let id = json!("r");
            server.requested(
                &mut server.inner.lock(),
                "workspace/diagnostic/refresh",
                &id,
                &json!({}),
            );
            let mut asked = 0;
            while let Ok(frame) = sent.try_recv() {
                asked += usize::from(
                    String::from_utf8_lossy(&frame).contains("textDocument/diagnostic"),
                );
            }
            asked
        };
        assert_eq!(refresh(), 0, "asked about the text before {version}");
        server.queued.store(0, Ordering::SeqCst);
        server.flush(&mut server.inner.lock());
        assert_eq!(
            refresh(),
            2,
            "once for the text sent and once for the refresh"
        );
    }

    #[test]
    fn the_table_reads_a_file_by_its_suffix_and_nothing_else() {
        let server = |p| spec_for(p).map(|(s, l)| (s.program, l));
        assert_eq!(server("/p/a.rs"), Some(("rust-analyzer", "rust")));
        assert_eq!(server("/p/A.H"), Some(("clangd", "c")));
        assert_eq!(server("/p/x.tsx").unwrap().1, "typescriptreact");
        assert_eq!(server("/p.rs/README"), None);
    }

    #[test]
    fn rustups_stand_in_is_asked_which_program_it_runs_outside_the_project() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        std::fs::write(at("rustup"), "#!/bin/sh\n[ \"$RUSTUP_AUTO_INSTALL$(pwd)\" = 0/ ] && [ \"$1 $2\" = 'which rust-analyzer' ] && echo /real/ra\n").unwrap();
        std::fs::set_permissions(at("rustup"), std::fs::Permissions::from_mode(0o755)).unwrap();
        // As ~/.cargo/bin has it, as Homebrew has it, and a server of its own beside a rustup.
        std::fs::hard_link(at("rustup"), at("linked")).unwrap();
        std::fs::write(
            at("script"),
            "#!/bin/bash\nexec /x/rustup/bin/rust-analyzer",
        )
        .unwrap();
        std::fs::write(at("own"), vec![0u8; 8192]).unwrap();
        assert_eq!(rustup_behind(&at("linked")), Some(at("rustup")));
        assert_eq!(rustup_behind(&at("script")), Some(at("rustup")));
        assert_eq!(rustup_behind(&at("own")), None);
        assert_eq!(
            rustup_which(&at("rustup"), "rust-analyzer"),
            Ok(PathBuf::from("/real/ra"))
        );
    }
}
