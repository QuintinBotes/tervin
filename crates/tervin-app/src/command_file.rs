//! A `.command` file opened from Finder (#985): shown whole, and run only after a press.
//!
//! Opening one queues its path and starts nothing. The window reads it with
//! [`command_file_next`], and the press goes through `ui/src/lib/steprunner.ts`, which submits
//! the one line [`Shown::line`] in a new tab. Just before that write [`command_file_check`] reads
//! the file again and holds it to the seal the window was given, so what runs is what was shown.
//!
//! shortcut: a program that changes the file after that check and before the shell opens it is
//! not seen. The shell opens the file by its name, and running a private copy would change `$0`,
//! which most of these files start from; worth closing if macOS ever offers a way to run a handle.

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use rules_engine::{ActionContext, Decision};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

/// Told to the window that should ask for the next file.
pub const OPENED_EVENT: &str = "command-file://opened";

/// The largest file shown. Nobody reads more before a press, and Tervin does not offer to run
/// what it did not show.
const MOST_BYTES: u64 = 64 * 1024;

/// How many can wait. Opening a folder's worth at once is a mistake, not a request.
const MOST_WAITING: usize = 20;

struct Waiting {
    id: u64,
    path: PathBuf,
    window: String,
    /// What the rules asked the person about where the new tab stands, once they were asked.
    asked: Option<Vec<Ask>>,
}

static QUEUE: parking_lot::Mutex<Vec<Waiting>> = parking_lot::Mutex::new(Vec::new());

/// The `.command` file an opened address names, or `None` for any other address.
pub fn path_in(url: &str) -> Option<PathBuf> {
    let path = tauri::Url::parse(url).ok()?.to_file_path().ok()?;
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("command"))
        .then_some(path)
}

/// Queue `path` for the front window and bring it forward. The file is not read here.
pub fn opened(app: &AppHandle, state: &AppState, path: PathBuf) {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let window = crate::window::front_workspace(app);
    {
        let mut queue = QUEUE.lock();
        if queue.len() >= MOST_WAITING {
            state.notice(format!(
                "{MOST_WAITING} command files are waiting to be read, so no more were taken."
            ));
            return;
        }
        queue.push(Waiting {
            id: NEXT.fetch_add(1, Ordering::Relaxed),
            path,
            window: window.clone(),
            asked: None,
        });
    }
    // A window still loading hears nothing and asks when it has loaded.
    let _ = app.emit_to(window.as_str(), OPENED_EVENT, ());
    crate::hotkey::summon_window(app, &window);
}

/// The files a closed window was still to show go to the front one, so none is lost or holds a place.
pub fn window_closed(app: &AppHandle, label: &str) {
    let next = Some(crate::window::front_workspace(app))
        .filter(|next| next != label)
        .unwrap_or_else(|| crate::window::MAIN_WINDOW.to_string());
    hand_over(&mut QUEUE.lock(), label, &next);
    let _ = app.emit_to(next.as_str(), OPENED_EVENT, ());
}

fn hand_over(queue: &mut [Waiting], from: &str, to: &str) {
    for waiting in queue.iter_mut().filter(|w| w.window == from) {
        waiting.window = to.to_string();
        waiting.asked = None;
    }
}

/// What the window draws. A file that will not be run still says what it is and where.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Shown {
    pub id: u64,
    /// The path as it was opened.
    pub path: String,
    /// The file it leads to, when that is another path: this one runs.
    pub target: Option<String>,
    /// The whole text, or `None` when the file is one Tervin does not show.
    pub text: Option<String>,
    /// Why it cannot be run from here.
    pub refused: Option<String>,
    /// macOS marked it as from the internet, with the program that brought it when it says one.
    pub from_internet: Option<String>,
    /// What Tervin Rules ask about in the text, or why they could not read it. As they stand in
    /// [`Shown::cwd`]; they are put to the text again where the new tab stands.
    pub rules: Option<String>,
    /// The line that will be submitted.
    pub line: String,
    /// Where the new tab starts: the home folder, as Terminal has it.
    pub cwd: String,
    /// The path, the bytes, the mode and the mark, as one digest.
    pub seal: String,
}

/// Read the file whole and say everything the window needs to ask about it.
fn read(path: &Path, rules: &dyn Fn(&str) -> Decision) -> Shown {
    let mut shown = Shown {
        path: path.display().to_string(),
        ..Shown::default()
    };
    match read_into(&mut shown, path, rules) {
        Ok(()) => {}
        Err(why) => shown.refused = Some(why),
    }
    shown
}

fn read_into(
    shown: &mut Shown,
    path: &Path,
    rules: &dyn Fn(&str) -> Decision,
) -> std::result::Result<(), String> {
    let real = path
        .canonicalize()
        .map_err(|e| format!("The file could not be found: {e}"))?;
    if real != path {
        shown.target = Some(real.display().to_string());
    }
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    // A pipe under the same name would otherwise hold this thread until something wrote to it.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, libc::O_NONBLOCK);
    let file = options
        .open(&real)
        .map_err(|e| format!("The file could not be read: {e}"))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("The file could not be read: {e}"))?;
    if !meta.is_file() {
        return Err("This is not a file.".into());
    }
    let mark = quarantine(&file)
        .map_err(|e| format!("macOS's mark on files from the internet could not be read: {e}"))?;
    shown.from_internet = mark.as_ref().map(|value| {
        // `flags;time;program;id`.
        let value = String::from_utf8_lossy(value);
        value.split(';').nth(2).unwrap_or_default().to_string()
    });
    let mut bytes = Vec::new();
    // From the handle and past the limit by one, so a file that grows is caught by what was read.
    file.take(MOST_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("The file could not be read: {e}"))?;
    if bytes.len() as u64 > MOST_BYTES {
        return Err(format!(
            "The file is larger than {} KB. Tervin runs only what it showed whole.",
            MOST_BYTES / 1024
        ));
    }
    if bytes.contains(&0) {
        return Err("The file is not text, so what it does cannot be shown.".into());
    }
    let Ok(text) = String::from_utf8(bytes) else {
        return Err("The file is not text, so what it does cannot be shown.".into());
    };
    shown.text = Some(text.clone());

    #[cfg(unix)]
    let mode = std::os::unix::fs::PermissionsExt::mode(&meta.permissions());
    #[cfg(not(unix))]
    let mode = 0o111;
    if mode & 0o111 == 0 {
        return Err(
            "The file is not marked as a program, so your shell would refuse to run it. \
             `chmod +x` marks it."
                .into(),
        );
    }
    // The line is typed at a prompt, where a control character is a key, and fish reads a
    // backslash inside quotes as the other shells do not.
    let typed = |path: &Path| {
        path.to_str()
            .filter(|name| !name.contains(|c: char| c.is_control() || c == '\\'))
            .map(str::to_string)
    };
    // The link's own name as well, because it is what the person reads.
    let Some(name) = typed(path).and(typed(&real)) else {
        return Err(
            "The file's name or folder holds a character that cannot be typed safely at a \
             prompt. Rename it first."
                .into(),
        );
    };
    // Always inside single quotes, where no shell reads anything: a name with braces or a `~` in
    // it is several words, or another one, to a shell that is given it bare.
    shown.line = format!("'{}'", name.replace('\'', "'\\''"));
    shown.cwd = dirs::home_dir()
        .map(|home| home.display().to_string())
        .unwrap_or_else(|| "/".into());

    let mut seal = Sha256::new();
    for part in [
        name.as_bytes(),
        text.as_bytes(),
        &mode.to_le_bytes(),
        &[u8::from(mark.is_some())],
        mark.as_deref().unwrap_or_default(),
    ] {
        // Each with its length, so moving a byte from one to the next is another seal.
        seal.update((part.len() as u64).to_le_bytes());
        seal.update(part);
    }
    shown.seal = seal
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();

    match other_language(&text) {
        Some(language) => {
            shown.rules = Some(format!(
                "Tervin Rules read shell commands. This file is for {language}, so they see its \
                 name and not what it does."
            ));
        }
        None => shown.rules = asks(&text, rules)?.into_iter().next().map(|ask| ask.reason),
    }
    Ok(())
}

/// One thing the rules ask about in a file.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Ask {
    /// The whole text, or the one line a rule about how a line begins holds back.
    part: String,
    reason: String,
}

/// How many lines may each be asked about by themselves before the file is refused instead.
const MOST_ASKS: usize = 8;

/// What the rules ask about in `text`, or why they refuse it.
///
/// The whole is read, which is how a command over several lines reads, and then each line: a rule
/// written as a prefix or an exact command is held to the start of what it is given, and would
/// see only the first line of a file. Where the whole is asked about, that one question covers it.
fn asks(text: &str, rules: &dyn Fn(&str) -> Decision) -> std::result::Result<Vec<Ask>, String> {
    let mut whole = false;
    let mut found: Vec<Ask> = Vec::new();
    for (at, part) in std::iter::once(text)
        .chain(text.lines().map(str::trim))
        .enumerate()
    {
        match rules(part) {
            Decision::Deny { reason, .. } => {
                return Err(format!(
                    "Tervin Rules refuse a command in this file: {reason}"
                ))
            }
            Decision::RequireApproval { request }
                if !whole && found.iter().all(|ask| ask.part != part) =>
            {
                whole = at == 0;
                found.push(Ask {
                    part: part.to_string(),
                    reason: request.reason,
                });
            }
            _ => {}
        }
    }
    if found.len() > MOST_ASKS {
        return Err(format!(
            "Tervin Rules ask about {} lines of this file one by one. Run it yourself in a pane.",
            found.len()
        ));
    }
    Ok(found)
}

/// The program a first line names when it is not a shell the rules can read.
fn other_language(text: &str) -> Option<String> {
    let mut words = text.lines().next()?.strip_prefix("#!")?.split_whitespace();
    let name = |word: &str| word.rsplit('/').next().unwrap_or(word).to_string();
    let mut program = name(words.next()?);
    if program == "env" {
        program = name(words.find(|word| !word.starts_with('-') && !word.contains('='))?);
    }
    (!["sh", "bash", "zsh", "dash", "ksh"].contains(&program.as_str())).then_some(program)
}

/// macOS's whole mark on a file that came from the internet, or `None` where there is none.
#[cfg(target_os = "macos")]
fn quarantine(file: &std::fs::File) -> std::io::Result<Option<Vec<u8>>> {
    use std::os::fd::AsRawFd;
    let mut value = vec![0u8; 4096];
    // SAFETY: the name is a C string and the buffer's own length is what is passed.
    let read = unsafe {
        libc::fgetxattr(
            file.as_raw_fd(),
            c"com.apple.quarantine".as_ptr(),
            value.as_mut_ptr().cast(),
            value.len(),
            0,
            0,
        )
    };
    if read < 0 {
        let why = std::io::Error::last_os_error();
        return match why.raw_os_error() {
            // No such mark, or a disk that keeps none.
            Some(libc::ENOATTR | libc::ENOTSUP) => Ok(None),
            _ => Err(why),
        };
    }
    value.truncate(read as usize);
    Ok(Some(value))
}

#[cfg(not(target_os = "macos"))]
fn quarantine(_: &std::fs::File) -> std::io::Result<Option<Vec<u8>>> {
    Ok(None)
}

fn shown(state: &AppState, id: u64, path: &Path) -> Shown {
    let cwd = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    let cwd = cwd.display().to_string();
    let mut ctx = ActionContext::user(cwd.clone());
    ctx.ground = state.ground_at(&cwd);
    let answer = |text: &str| {
        state
            .rules
            .preview(text, &ctx, tervin_core::Answering::Policy)
            .decision
    };
    Shown {
        id,
        ..read(path, &answer)
    }
}

/// The file this window should show now, or `None`.
#[tauri::command]
pub async fn command_file_next(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
) -> Result<Option<Shown>> {
    let next = QUEUE
        .lock()
        .iter()
        .find(|w| w.window == window.label())
        .map(|w| (w.id, w.path.clone()));
    let Some((id, path)) = next else {
        return Ok(None);
    };
    let state = state.inner().clone();
    blocking(move || Ok(Some(shown(&state, id, &path)))).await
}

fn gone() -> CommandError {
    CommandError::new(
        "command_file_gone",
        "This file is no longer waiting to be run.",
    )
}

/// The file read again and held to `seal`: its text, for the rules, or `None` where it is in a
/// language they do not read.
fn still(path: &Path, seal: &str) -> Result<Option<String>> {
    // The rules are put to it by the caller, for the pane it will run in.
    let allow = |_: &str| Decision::Allow {
        reason: String::new(),
        matched_rule: None,
    };
    let now = read(path, &allow);
    if let Some(why) = now.refused {
        return Err(CommandError::new("command_file_refused", why));
    }
    if now.seal != seal {
        return Err(CommandError::new(
            "command_file_changed",
            "The file changed after you read it, so it was not run. Open it again to read it.",
        ));
    }
    Ok(now.text.filter(|text| other_language(text).is_none()))
}

/// The person asking, where the shell in `pane` stands.
fn standing_in(state: &AppState, pane: &str) -> Result<ActionContext> {
    let (host, ground) = crate::commands::line_place(state, None, Some(pane))?;
    if !crate::commands::may_be_here(&host) {
        return Err(CommandError::new(
            "command_file_elsewhere",
            "The new tab's shell is on another machine, and the file is on this one.",
        ));
    }
    let mut ctx = ActionContext::user(ground.cwd.clone());
    ctx.ground = ground;
    ctx.host = host;
    Ok(ctx)
}

fn asked_in(state: &AppState, ctx: &ActionContext, text: Option<&str>) -> Result<Vec<Ask>> {
    let answer = |part: &str| {
        state
            .rules
            .preview(part, ctx, tervin_core::Answering::Policy)
            .decision
    };
    text.map_or(Ok(Vec::new()), |text| asks(text, &answer))
        .map_err(|why| CommandError::new("command_file_refused", why))
}

/// Put what the rules ask about in the file to the person, as requests like any other: answered
/// on the approval sheet, by Touch ID where that is on, and recorded there. The ids to wait for.
#[tauri::command]
pub async fn command_file_ask(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    id: u64,
    seal: String,
    pane: String,
) -> Result<Vec<String>> {
    let path = waiting(id, window.label(), |w| w.path.clone())?;
    let state = state.inner().clone();
    let label = window.label().to_string();
    blocking(move || {
        let text = still(&path, &seal)?;
        crate::commands::await_step_place(&state, &tervin_core::PaneId::from_external(&pane))?;
        let ctx = standing_in(&state, &pane)?;
        let asked = asked_in(&state, &ctx, text.as_deref())?;
        waiting(id, &label, |w| w.asked = Some(asked.clone()))?;
        let mut held = Vec::new();
        for ask in &asked {
            match state
                .rules
                .evaluate(&ask.part, rules_engine::ActionKind::Command, &ctx)
            {
                Decision::RequireApproval { request } => held.push(request.id.to_string()),
                Decision::Allow { .. } => {}
                Decision::Deny { reason, .. } => {
                    return Err(CommandError::new("command_file_refused", reason))
                }
            }
        }
        Ok(held)
    })
    .await
}

/// Read the file again, just before its line is submitted, and refuse unless it is what `seal`
/// was shown for and the rules ask about nothing the person was not asked.
#[tauri::command]
pub async fn command_file_check(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    id: u64,
    seal: String,
    pane: String,
) -> Result<()> {
    let (path, asked) = waiting(id, window.label(), |w| (w.path.clone(), w.asked.clone()))?;
    let state = state.inner().clone();
    blocking(move || {
        let text = still(&path, &seal)?;
        let now = asked_in(&state, &standing_in(&state, &pane)?, text.as_deref())?;
        if now
            .iter()
            .any(|ask| !asked.as_ref().is_some_and(|asked| asked.contains(ask)))
        {
            return Err(CommandError::new(
                "command_file_rules",
                "Tervin Rules changed while the file waited, so it was not run. Open it again.",
            ));
        }
        Ok(())
    })
    .await
}

/// One waiting file of `window`'s.
fn waiting<T>(id: u64, window: &str, of: impl FnOnce(&mut Waiting) -> T) -> Result<T> {
    QUEUE
        .lock()
        .iter_mut()
        .find(|w| w.id == id && w.window == window)
        .map(of)
        .ok_or_else(gone)
}

/// Forget a file, run or not.
#[tauri::command]
pub fn command_file_close(window: tauri::Window, id: u64) {
    QUEUE
        .lock()
        .retain(|w| w.id != id || w.window != window.label());
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::*;
    use rules_engine::{Effect, Pattern, PolicyRule, RulesEngine};
    use std::os::unix::fs::{symlink, PermissionsExt};

    fn rules(text: &str) -> Decision {
        let engine = RulesEngine::new();
        engine.add_rule(PolicyRule::new(
            "no deploys",
            Pattern::Prefix {
                prefix: "deploy".into(),
            },
            Effect::Deny,
        ));
        engine
            .preview(
                text,
                &ActionContext::user("/tmp"),
                tervin_core::Answering::Policy,
            )
            .decision
    }

    fn file(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
        let path = dir.canonicalize().unwrap().join(name);
        std::fs::write(&path, bytes).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn only_a_command_file_is_taken() {
        assert_eq!(
            path_in("file:///w/a%20b.command"),
            Some(PathBuf::from("/w/a b.command"))
        );
        for other in [
            "file:///w/a.sh",
            "tervin://project/w",
            "https://x/a.command",
        ] {
            assert_eq!(path_in(other), None, "{other}");
        }
    }

    #[test]
    fn a_plain_file_is_shown_whole_with_the_one_line_that_runs_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = file(dir.path(), "it's a $(x).command", b"#!/bin/sh\necho hi\n");
        let got = read(&path, &rules);
        assert_eq!((got.refused, got.target), (None, None));
        assert_eq!(got.text.as_deref(), Some("#!/bin/sh\necho hi\n"));
        assert_eq!(
            shell_words::split(&got.line).unwrap(),
            [path.to_str().unwrap()]
        );
    }

    #[test]
    fn a_shell_runs_the_file_that_was_shown_and_no_other_its_name_could_mean() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["one", "two", "$HOME", "it"] {
            file(
                dir.path(),
                &format!("{name}.command"),
                b"#!/bin/sh\necho wrong\n",
            );
        }
        for shell in ["zsh", "bash", "sh"] {
            let located = tervin_core::binaries::locate(shell);
            let Some(shell) = located.path() else {
                continue;
            };
            for name in ["{one,two}", "it's", "`one`", "$HOME", "*", "~", "a b"] {
                let shown = file(
                    dir.path(),
                    &format!("{name}.command"),
                    b"#!/bin/sh\necho \"right $#\"\n",
                );
                let line = read(&shown, &rules).line;
                let ran = std::process::Command::new(shell)
                    .args(["-c", &line])
                    .output()
                    .unwrap();
                assert_eq!(String::from_utf8_lossy(&ran.stdout), "right 0\n", "{line}");
            }
        }
    }

    #[test]
    fn each_thing_the_rules_ask_about_is_put_to_the_person_once() {
        let ask = |text: &str| asks(text, &rules).unwrap();
        assert_eq!(ask("echo hi\nls\n"), []);
        // Asked about as a whole, so not a second time for the line that is the reason.
        let whole = ask("cd /tmp\nsudo rm -rf /var/x\n");
        assert_eq!(whole.len(), 1);
        assert_eq!(whole[0].part, "cd /tmp\nsudo rm -rf /var/x\n");

        // A rule about how a line begins: every line it holds back, and no more than a person reads.
        let engine = RulesEngine::new();
        engine.add_rule(PolicyRule::new(
            "ask",
            Pattern::Prefix {
                prefix: "make".into(),
            },
            Effect::RequireApproval,
        ));
        let prefix = |text: &str| {
            let ctx = ActionContext::user("/tmp");
            engine
                .preview(text, &ctx, tervin_core::Answering::Policy)
                .decision
        };
        let parts: Vec<_> = asks("echo\nmake a\n make a\nmake b\n", &prefix)
            .unwrap()
            .into_iter()
            .map(|ask| ask.part)
            .collect();
        assert_eq!(parts, ["make a", "make b"]);
        let many: String = (0..=MOST_ASKS).map(|n| format!("make {n}\n")).collect();
        assert!(asks(&format!("echo\n{many}"), &prefix).is_err());
    }

    #[test]
    fn a_closed_window_leaves_its_files_to_another_and_a_window_answers_for_its_own() {
        let waiting = |id, window: &str| Waiting {
            id,
            path: PathBuf::new(),
            window: window.into(),
            asked: Some(Vec::new()),
        };
        let mut queue = [waiting(1, "main-2"), waiting(2, "main")];
        hand_over(&mut queue, "main-2", "main");
        assert!(queue.iter().all(|w| w.window == "main"));
        assert!(queue[0].asked.is_none() && queue[1].asked.is_some());
        assert!(super::waiting(u64::MAX, "main", |_| ()).is_err());
    }

    #[test]
    fn a_file_that_changed_after_it_was_read_has_another_seal() {
        let dir = tempfile::tempdir().unwrap();
        let path = file(dir.path(), "a.command", b"echo one\n");
        let link = dir.path().join("link.command");
        symlink(&path, &link).unwrap();
        let first = read(&link, &rules);
        assert_eq!(first.target.as_deref(), path.to_str());
        assert_eq!(read(&link, &rules).seal, first.seal);

        std::fs::write(&path, "echo two\n").unwrap();
        assert_ne!(read(&link, &rules).seal, first.seal);

        // The mode, though it may still be run.
        let words = read(&link, &rules).seal;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert_ne!(read(&link, &rules).seal, words);

        // The same words behind a link that was turned to another file.
        let other = file(dir.path(), "b.command", b"echo one\n");
        std::fs::remove_file(&link).unwrap();
        symlink(&other, &link).unwrap();
        assert_ne!(read(&link, &rules).seal, first.seal);
    }

    #[test]
    fn what_cannot_be_shown_whole_is_not_offered_to_run() {
        let dir = tempfile::tempdir().unwrap();
        let huge = vec![b'a'; MOST_BYTES as usize + 1];
        for (name, bytes) in [
            ("huge.command", huge.as_slice()),
            ("nul.command", b"echo\0hi"),
            ("latin.command", b"echo \xff"),
        ] {
            let got = read(&file(dir.path(), name, bytes), &rules);
            assert!(got.refused.is_some() && got.text.is_none(), "{name}");
        }
        let folder = dir.path().join("folder.command");
        std::fs::create_dir(&folder).unwrap();
        assert!(read(&folder, &rules).refused.is_some());
        assert!(read(&dir.path().join("gone.command"), &rules)
            .refused
            .is_some());
        // Would hold a blocking open until somebody wrote to it.
        let pipe = dir.path().join("pipe.command");
        let name = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o755) }, 0);
        assert!(read(&pipe, &rules).refused.is_some());
    }

    #[test]
    fn a_name_that_would_act_as_a_key_is_refused_with_the_text_still_shown() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["a\nrm x.command", "a\u{1b}[A.command", "a\\.command"] {
            let got = read(&file(dir.path(), name, b"echo hi\n"), &rules);
            assert!(got.refused.is_some() && got.text.is_some(), "{name:?}");
            assert_eq!(got.line, "");
        }
        let plain = file(dir.path(), "plain.command", b"echo hi\n");
        let link = dir.path().join("a\tb.command");
        symlink(&plain, &link).unwrap();
        assert!(read(&link, &rules).refused.is_some());
        std::fs::set_permissions(&plain, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(read(&plain, &rules).refused.unwrap().contains("chmod"));
    }

    #[test]
    fn the_rules_read_every_line_of_a_shell_file_and_say_when_they_cannot() {
        let dir = tempfile::tempdir().unwrap();
        let of = |bytes: &[u8]| read(&file(dir.path(), "r.command", bytes), &rules);
        let denied = of(b"#!/bin/zsh\n# a comment\ncd /tmp\ndeploy prod\n");
        assert!(denied.refused.unwrap().contains("Tervin Rules"));
        let asked = of(b"#!/bin/sh\ncd /tmp\nsudo rm -rf /var/x\n");
        assert_eq!(asked.refused, None);
        assert!(asked.rules.is_some());
        let python = of(b"#!/usr/bin/env python3\nprint(1)\n");
        assert!(python.rules.unwrap().contains("python3"));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn a_file_from_the_internet_says_which_program_brought_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = file(dir.path(), "q.command", b"echo hi\n");
        let before = read(&path, &rules);
        assert_eq!(before.from_internet, None);
        let name = std::ffi::CString::new(path.to_str().unwrap()).unwrap();
        let mark = |value: &[u8]| {
            let set = unsafe {
                libc::setxattr(
                    name.as_ptr(),
                    c"com.apple.quarantine".as_ptr(),
                    value.as_ptr().cast(),
                    value.len(),
                    0,
                    0,
                )
            };
            assert_eq!(set, 0);
        };
        mark(b"0083;00000000;Safari;");
        let after = read(&path, &rules);
        assert_eq!(after.from_internet.as_deref(), Some("Safari"));
        assert_ne!(after.seal, before.seal);
        // The same program, and another mark.
        mark(b"0081;00000001;Safari;");
        assert_ne!(read(&path, &rules).seal, after.seal);
    }
}
