//! The editor a file is opened in, at its line and column (#985).
//!
//! The program is started with an argument vector and never through a shell. The file is always
//! the canonical absolute path [`decide_and_open`] resolved, so it begins with `/` and cannot be
//! read as an option, and it stays one argument whatever its name holds.

use crate::commands::{blocking, decide_and_open, CommandError, OpenOutcome, Result};
use crate::state::AppState;
use serde::Serialize;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::State;
use tervin_core::binaries::{self, Located};

/// The `kv` row holding the choice: [`PANEL`], an [`Editor`]'s id, or [`OWN`].
pub const KEY: &str = "editor";

/// The `kv` row holding the person's own command. Not mirrored in `settings.toml`: a file a
/// program can write must not name a program Tervin starts.
pub const COMMAND_KEY: &str = "editor.command";

/// Tervin's own file panel, which is what a fresh profile opens a file in.
pub const PANEL: &str = "tervin";
/// The person's own command.
pub const OWN: &str = "own";

/// Every choice `settings_file` may read. [`OWN`] is not one: a file a program can write must not
/// put back a command the person had turned away from.
/// `every_choice_is_one_the_settings_file_reads` holds it to [`EDITORS`].
pub const CHOICES: &[&str] = &[
    PANEL,
    "vscode",
    "cursor",
    "windsurf",
    "vscodium",
    "zed",
    "sublime",
    "textmate",
    "bbedit",
    "xcode",
    "idea",
    "webstorm",
    "pycharm",
    "rustrover",
    "goland",
];

struct Editor {
    id: &'static str,
    name: &'static str,
    /// What its command line tool is called on PATH. Empty where a program of that name can be
    /// there without the editor: macOS ships an `xed` that only offers to install Xcode.
    program: &'static str,
    /// Where the same tool is inside the application, for one that was never put on PATH.
    bundled: Option<&'static str>,
    args: &'static [&'static str],
}

const GOTO: &[&str] = &["--goto", "{file}:{line}:{column}"];
const SUFFIX: &[&str] = &["{file}:{line}:{column}"];
const JETBRAINS: &[&str] = &["--line", "{line}", "--column", "{column}", "{file}"];

const fn editor(
    id: &'static str,
    name: &'static str,
    program: &'static str,
    bundled: Option<&'static str>,
    args: &'static [&'static str],
) -> Editor {
    Editor {
        id,
        name,
        program,
        bundled,
        args,
    }
}

const EDITORS: &[Editor] = &[
    editor(
        "vscode",
        "Visual Studio Code",
        "code",
        Some("Visual Studio Code.app/Contents/Resources/app/bin/code"),
        GOTO,
    ),
    editor(
        "cursor",
        "Cursor",
        "cursor",
        Some("Cursor.app/Contents/Resources/app/bin/cursor"),
        GOTO,
    ),
    editor(
        "windsurf",
        "Windsurf",
        "windsurf",
        Some("Windsurf.app/Contents/Resources/app/bin/windsurf"),
        GOTO,
    ),
    editor(
        "vscodium",
        "VSCodium",
        "codium",
        Some("VSCodium.app/Contents/Resources/app/bin/codium"),
        GOTO,
    ),
    editor(
        "zed",
        "Zed",
        "zed",
        Some("Zed.app/Contents/MacOS/cli"),
        SUFFIX,
    ),
    editor(
        "sublime",
        "Sublime Text",
        "subl",
        Some("Sublime Text.app/Contents/SharedSupport/bin/subl"),
        SUFFIX,
    ),
    editor(
        "textmate",
        "TextMate",
        "mate",
        Some("TextMate.app/Contents/MacOS/mate"),
        &["--line", "{line}:{column}", "{file}"],
    ),
    // Neither takes a column.
    editor(
        "bbedit",
        "BBEdit",
        "bbedit",
        Some("BBEdit.app/Contents/Helpers/bbedit_tool"),
        &["+{line}", "{file}"],
    ),
    editor(
        "xcode",
        "Xcode",
        "",
        Some("Xcode.app/Contents/Developer/usr/bin/xed"),
        &["--line", "{line}", "{file}"],
    ),
    editor("idea", "IntelliJ IDEA", "idea", None, JETBRAINS),
    editor("webstorm", "WebStorm", "webstorm", None, JETBRAINS),
    editor("pycharm", "PyCharm", "pycharm", None, JETBRAINS),
    editor("rustrover", "RustRover", "rustrover", None, JETBRAINS),
    editor("goland", "GoLand", "goland", None, JETBRAINS),
];

/// The shells an own command may not name anywhere: one would read the file's name as more of a
/// command line.
const SHELLS: &[&str] = &[
    "sh",
    "bash",
    "zsh",
    "dash",
    "ksh",
    "csh",
    "tcsh",
    "fish",
    "pwsh",
    "nu",
    "xonsh",
    "elvish",
    "eval",
    "osascript",
];

fn is_shell(program: &Path) -> bool {
    program
        .file_name()
        .is_some_and(|name| SHELLS.iter().any(|shell| name.eq_ignore_ascii_case(shell)))
}

/// Whether a part of the name after a colon is a number, which an editor that reads `file:12:3`
/// takes for a line: `a:12` at line 7 would open a file called `a`.
fn reads_as_a_line(file: &str) -> bool {
    file.split(':')
        .skip(1)
        .any(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
}

/// Where a person's applications are.
fn application_dirs() -> Vec<PathBuf> {
    let home = dirs::home_dir().map(|home| home.join("Applications"));
    [Some(PathBuf::from("/Applications")), home]
        .into_iter()
        .flatten()
        .collect()
}

fn locate(editor: &Editor, apps: &[PathBuf], on_path: &dyn Fn(&str) -> Located) -> Located {
    let named = (!editor.program.is_empty()).then(|| on_path(editor.program));
    if let Some(found) = named.as_ref().filter(|l| l.path().is_some()) {
        return found.clone();
    }
    let bundled = editor.bundled.and_then(|inside| {
        apps.iter().find_map(|dir| {
            binaries::resolve_in(&dir.join(inside).display().to_string(), OsStr::new(""))
        })
    });
    match (bundled, named) {
        (Some(path), _) => Located::OnPath(path),
        (None, Some(answer)) => answer,
        (None, None) => Located::NotInstalled,
    }
}

/// One editor, as the choice in Settings draws it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EditorRow {
    pub id: &'static str,
    pub name: &'static str,
    /// The program that would be started, when one was found.
    pub path: Option<String>,
    /// Why it could not be looked for. Absent beside no `path` is an observed absence.
    pub unproven: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Editors {
    pub choice: String,
    /// The person's own command as they typed it, or empty.
    pub command: String,
    pub editors: Vec<EditorRow>,
}

fn rows(apps: &[PathBuf], on_path: &dyn Fn(&str) -> Located) -> Vec<EditorRow> {
    EDITORS
        .iter()
        .map(|editor| {
            let found = locate(editor, apps, on_path);
            EditorRow {
                id: editor.id,
                name: editor.name,
                path: found.path().map(|p| p.display().to_string()),
                unproven: match &found {
                    Located::Unproven { reason } => Some(reason.clone()),
                    _ => None,
                },
            }
        })
        .collect()
}

fn read(store: &block_engine::Store) -> Result<(String, String)> {
    let choice = store.kv_get(KEY).map_err(CommandError::from)?;
    let command = store.kv_get(COMMAND_KEY).map_err(CommandError::from)?;
    Ok((
        choice.unwrap_or_else(|| PANEL.to_string()),
        command.unwrap_or_default(),
    ))
}

/// Which editors this Mac has, and which one files open in.
#[tauri::command]
pub async fn editors_list(state: State<'_, Arc<AppState>>) -> Result<Editors> {
    let store = state.store.clone();
    blocking(move || {
        let (choice, command) = read(&store)?;
        Ok(Editors {
            choice,
            command,
            editors: rows(&application_dirs(), &binaries::locate),
        })
    })
    .await
}

/// Choose the editor. `command` is the person's own, checked before it is stored.
#[tauri::command]
pub async fn editor_choose(
    state: State<'_, Arc<AppState>>,
    choice: String,
    command: Option<String>,
) -> Result<()> {
    let store = state.store.clone();
    blocking(move || choose(&store, &choice, command.as_deref())).await
}

fn choose(store: &block_engine::Store, choice: &str, command: Option<&str>) -> Result<()> {
    if choice != OWN && !CHOICES.contains(&choice) {
        return Err(CommandError::new(
            "unknown_editor",
            format!("Tervin knows no editor called {choice}. Nothing was changed."),
        ));
    }
    if let Some(command) = command {
        own_argv(command)?;
        store
            .kv_set(COMMAND_KEY, command)
            .map_err(CommandError::from)?;
    }
    if choice == OWN {
        own_argv(&read(store)?.1)?;
    }
    crate::settings_file::set(store, KEY, choice).map_err(CommandError::from)
}

/// The person's own command as words, or why a file cannot safely be put in it.
fn own_argv(command: &str) -> Result<Vec<String>> {
    let refuse = |why: &str| Err(CommandError::new("editor_command", why));
    let mut words = match shell_words::split(command) {
        Ok(words) => words,
        Err(_) => return refuse("The command has a quote that is not closed."),
    };
    let Some(program) = words.first() else {
        return refuse("Type the command that opens a file, such as `code --goto {file}:{line}`.");
    };
    if program.contains('{') {
        return refuse("The command must start with a program, not with the file.");
    }
    // Any word, because `env sh -c` and `nohup bash` start one too.
    if let Some(shell) = words.iter().find(|word| is_shell(Path::new(word))) {
        return Err(CommandError::new(
            "editor_command",
            format!(
                "`{shell}` would read the file's name as part of a command. Name the editor \
                 itself, or a script of your own."
            ),
        ));
    }
    let placeholder = |word: &String| {
        ["{file}", "{line}", "{column}"]
            .iter()
            .any(|p| word.contains(p))
    };
    if words
        .iter()
        .any(|word| placeholder(word) && word.contains(char::is_whitespace))
    {
        return refuse(
            "{file}, {line} and {column} must stand in a word without spaces: a quoted command \
             line is read again by the program that takes it.",
        );
    }
    match words.iter().filter(|word| word.contains("{file}")).count() {
        0 => words.push("{file}".to_string()),
        1 => {}
        _ => return refuse("Write {file} once: it is the one file that was pressed."),
    }
    // First in its word, or the value of a long option, so that the word begins with the file's
    // own `/` or with an option the person wrote in full.
    let stands_first = |word: &String| {
        word.split_once("{file}").is_none_or(|(before, after)| {
            !after.contains("{file}")
                && (before.is_empty() || (before.starts_with("--") && before.ends_with('=')))
        })
    };
    if !words.iter().all(stands_first) {
        return refuse("{file} must begin its word, or follow a long option such as `--file=`.");
    }
    Ok(words)
}

/// One word with its placeholders filled. In one pass, so a file called `{line}` is left alone.
fn filled(word: &str, file: &str, line: u32, column: u32) -> String {
    let mut out = String::new();
    let mut rest = word;
    while let Some(at) = rest.find('{') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let taken = [
            ("{file}", file.to_string()),
            ("{line}", line.to_string()),
            ("{column}", column.to_string()),
        ]
        .into_iter()
        .find(|(name, _)| rest.starts_with(name));
        match taken {
            Some((name, value)) => {
                out.push_str(&value);
                rest = &rest[name.len()..];
            }
            None => {
                out.push('{');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// The program and its arguments for `file`, or a sentence saying why there is none.
fn argv(
    choice: &str,
    own: &str,
    apps: &[PathBuf],
    on_path: &dyn Fn(&str) -> Located,
    file: &Path,
    line: u32,
    column: u32,
) -> Result<(PathBuf, Vec<String>)> {
    let Some(file) = file.to_str() else {
        return Err(CommandError::new(
            "editor_path",
            "The file's name is not valid text, so it cannot be handed to an editor.",
        ));
    };
    let (name, located, words) = if choice == OWN {
        let mut words = own_argv(own)?;
        let program = words.remove(0);
        // A `~` is the shell's to read, and no shell reads this.
        let program = crate::commands::shellexpand_tilde(&program);
        (program.clone(), on_path(&program), words)
    } else {
        let editor = EDITORS
            .iter()
            .find(|e| e.id == choice)
            .ok_or_else(no_editor)?;
        if reads_as_a_line(file) && editor.args.iter().any(|w| w.starts_with("{file}:")) {
            return Err(CommandError::new(
                "editor_path",
                format!(
                    "{} would read the number after a colon in this file's name as a line, so it \
                     was not opened there.",
                    editor.name
                ),
            ));
        }
        (
            editor.name.to_string(),
            locate(editor, apps, on_path),
            editor.args.iter().map(|w| w.to_string()).collect(),
        )
    };
    let program = match &located {
        Located::OnPath(path) | Located::OnLoginPath(path) => path.clone(),
        Located::NotInstalled => {
            return Err(CommandError::new(
                "editor_not_found",
                format!(
                    "No program to open files with was found for {name}. Choose another editor \
                     in Settings."
                ),
            ))
        }
        Located::Unproven { reason } => {
            return Err(CommandError::new(
                "editor_unproven",
                format!("Tervin could not check whether {name} is installed: {reason}"),
            ))
        }
    };
    // A link called `edit` can lead to one, and what starts is what it leads to.
    if program.canonicalize().is_ok_and(|real| is_shell(&real)) {
        return Err(CommandError::new(
            "editor_command",
            format!("{name} is a shell, which would run the file. Choose an editor in Settings."),
        ));
    }
    let words = words
        .iter()
        .map(|word| filled(word, file, line, column))
        .collect();
    Ok((program, words))
}

fn no_editor() -> CommandError {
    CommandError::new("no_editor", "No editor is chosen in Settings, Advanced.")
}

/// How long a start is watched for an immediate failure. An editor's command line tool hands the
/// file over and ends well inside it, and one that stays open is left running.
const WATCHED: Duration = Duration::from_millis(1500);

fn start(program: &Path, args: &[String]) -> Result<()> {
    let failed =
        |why: String| CommandError::new("editor_failed", format!("{} {why}", program.display()));
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // An editor's tool is often a script that looks for `node` or `python` by name.
    if let Ok(path) = std::env::join_paths(binaries::search_dirs()) {
        command.env("PATH", path);
    }
    let mut child = command
        .spawn()
        .map_err(|e| failed(format!("could not be started: {e}")))?;
    let until = Instant::now() + WATCHED;
    while Instant::now() < until {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => {
                return Err(failed(format!(
                    "ended at once ({status}). An editor that draws in a terminal cannot be \
                     started from here."
                )))
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(25)),
            Err(e) => return Err(failed(format!("could not be watched: {e}"))),
        }
    }
    // Reaped when it ends, so it does not stay behind as a zombie.
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// Open a file in the chosen editor, by the decision `open_path` takes about where it is.
#[tauri::command]
pub async fn open_in_editor(
    state: State<'_, Arc<AppState>>,
    path: String,
    line: Option<u32>,
    column: Option<u32>,
    confirmed: bool,
) -> Result<OpenOutcome> {
    let state = state.inner().clone();
    blocking(move || {
        let (choice, own) = read(&state.store)?;
        // Before the place is judged: a question about an editor nobody chose has no answer.
        if choice == PANEL {
            return Err(no_editor());
        }
        decide_and_open(
            &path,
            &state.project_root(),
            dirs::home_dir().as_deref(),
            confirmed,
            |file| {
                let (program, args) = argv(
                    &choice,
                    &own,
                    &application_dirs(),
                    &binaries::locate,
                    file,
                    line.unwrap_or(1).max(1),
                    column.unwrap_or(1).max(1),
                )?;
                start(&program, &args)
            },
        )
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nowhere(_: &str) -> Located {
        Located::NotInstalled
    }

    #[test]
    fn every_choice_is_one_the_settings_file_reads() {
        let known: Vec<&str> = EDITORS.iter().map(|e| e.id).collect();
        assert_eq!(&CHOICES[1..], known);
    }

    /// The real start, with a script that writes down what it was given.
    #[test]
    fn a_hostile_file_name_reaches_the_editor_as_one_argument() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let said = dir.path().join("said");
        let script = dir.path().join("record");
        std::fs::write(
            &script,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$#\" \"$@\" > '{}'\n",
                said.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let file = dir.path().join("--wait $(touch pwned); {line} 'x'.rs");
        std::fs::write(&file, "").unwrap();
        let file = file.canonicalize().unwrap();

        for own in ["{} --at={line}:{column} {file}", "{}"] {
            let own = own.replacen("{}", script.to_str().unwrap(), 1);
            let (program, args) = argv(OWN, &own, &[], &binaries::locate, &file, 12, 3).unwrap();
            start(&program, &args).unwrap();
            let got = std::fs::read_to_string(&said).unwrap();
            assert_eq!(got.lines().next().unwrap(), args.len().to_string());
            assert_eq!(got.lines().last().unwrap(), file.to_str().unwrap());
        }
        assert!(!dir.path().join("pwned").exists());
    }

    #[test]
    fn a_command_that_would_read_the_file_name_as_a_command_is_refused() {
        for own in [
            "sh -c 'vim {file}'",
            "/bin/zsh -c {file}",
            "env bash -c {file}",
            "tmux new-window 'vim {file}'",
            "{file}",
            "nu -c {file}",
            "code -{file}",
            "code +{line}{file}",
            "code {file} {file}",
            "code 'unclosed",
            "  ",
        ] {
            assert!(own_argv(own).is_err(), "{own}");
        }
        assert_eq!(
            own_argv("mvim --remote").unwrap(),
            ["mvim", "--remote", "{file}"]
        );
        assert!(own_argv("edit --file={file}").is_ok());
        assert!(own_argv("edit {file}:{line}").is_ok());

        let dir = tempfile::tempdir().unwrap();
        let link = dir.path().join("edit");
        std::os::unix::fs::symlink("/bin/sh", &link).unwrap();
        let refused = argv(
            OWN,
            link.to_str().unwrap(),
            &[],
            &binaries::locate,
            &link,
            1,
            1,
        );
        assert_eq!(refused.unwrap_err().code, "editor_command");
    }

    #[test]
    fn a_known_editor_is_given_the_line_and_the_column() {
        let found = |name: &str| Located::OnPath(PathBuf::from(format!("/bin/{name}")));
        let of = |id: &str| {
            argv(id, "", &[], &found, Path::new("/w/a b.rs"), 7, 2)
                .unwrap()
                .1
        };
        assert_eq!(of("vscode"), ["--goto", "/w/a b.rs:7:2"]);
        // `/w/a:12` at line 7 would be read as line 12 of `/w/a`.
        let numbered = |id: &str| argv(id, "", &[], &found, Path::new("/w/a:12"), 7, 1);
        assert!(numbered("vscode").is_err() && numbered("zed").is_err());
        assert!(numbered("idea").is_ok());
        assert_eq!(of("bbedit"), ["+7", "/w/a b.rs"]);
        assert_eq!(of("idea"), ["--line", "7", "--column", "2", "/w/a b.rs"]);
    }

    #[test]
    fn not_found_is_said_only_when_it_was_observed() {
        let unasked = |_: &str| Located::Unproven {
            reason: "the login shell did not answer".into(),
        };
        let seen = rows(&[], &unasked);
        assert!(seen[0].unproven.is_some() && seen[0].path.is_none());
        let file = Path::new("/w/a.rs");
        let code = |on_path: &dyn Fn(&str) -> Located| {
            argv("cursor", "", &[], on_path, file, 1, 1)
                .unwrap_err()
                .code
        };
        assert_eq!(code(&unasked), "editor_unproven");
        assert_eq!(code(&nowhere), "editor_not_found");
    }

    #[test]
    fn an_editor_that_was_never_put_on_path_is_found_inside_its_application() {
        use std::os::unix::fs::PermissionsExt;
        let apps = tempfile::tempdir().unwrap();
        let tool = apps
            .path()
            .join("Cursor.app/Contents/Resources/app/bin/cursor");
        std::fs::create_dir_all(tool.parent().unwrap()).unwrap();
        std::fs::write(&tool, "").unwrap();
        std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o755)).unwrap();
        let seen = rows(&[apps.path().to_path_buf()], &nowhere);
        let cursor = seen.iter().find(|row| row.id == "cursor").unwrap();
        assert_eq!(cursor.path.as_deref(), tool.to_str());
        assert!(seen.iter().filter(|row| row.path.is_some()).count() == 1);
    }

    #[test]
    fn the_persons_command_is_stored_only_after_it_was_checked() {
        let store = block_engine::Store::open_in_memory().unwrap();
        assert!(choose(&store, OWN, None).is_err());
        assert!(choose(&store, OWN, Some("sh -c {file}")).is_err());
        assert_eq!(store.kv_get(COMMAND_KEY).unwrap(), None);
        assert!(choose(&store, "emacs", None).is_err());
        assert!(!CHOICES.contains(&OWN));
    }
}
