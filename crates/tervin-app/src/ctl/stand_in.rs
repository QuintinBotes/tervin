//! Tervin's stand-in for `tmux` (#1027): what Claude Code runs when it opens an agent team's members
//! from a pane, with the setting on. It is `tervin ctl agent-team <tmux's words>`.
//!
//! Three rules. A call a team is known to make, about the caller's pane or one its team opened, is
//! answered from Tervin through [`super::teams`]. A call that names one of those panes in any other
//! way is refused here, because the same words mean another pane to a real server. Every other call
//! becomes the person's own `tmux`, with the arguments, the streams and the exit status it would
//! have had without Tervin in between.
//!
//! Which calls those are, and how that is known, is in `specs/agent-teams-1027/plan.md`.
//!
//! ## Only `claude` is given it
//!
//! `TMUX` in an environment changes what editors, prompts and tmux itself do, so no shell is given
//! it. A pane's shell gets one directory on its PATH holding one program, `claude`, which runs the
//! person's own with `TMUX` set and the directory holding `tmux` in front.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};

use super::tmux_words::read;

/// What a pane's hook takes the PATH entry from, and unsets.
pub const VAR: &str = "TERVIN_AGENT_TEAMS";

/// The caller's own pane, as tmux numbers one. Its team's follow. Far past what a real server's
/// count reaches, so no pane of the person's can have the same name.
pub(super) const LEAD: u32 = 9_100_000;

/// Where these numbers stop: ninety thousand panes in one run of Tervin.
const LAST: u32 = 9_189_999;

/// The session and window the caller is told it is in.
const SESSION: &str = "tervin-agent-team";

/// The word for a version, where the person has no `tmux` to ask. 3.3 is the first with everything
/// Claude Code's documentation asks of one.
const VERSION: &str = "tmux 3.3";

/// Border and end-of-program settings a team writes on its own panes. Taken and not acted on: how a
/// pane looks is the person's, and Tervin's panes keep their shell when a program ends.
const COSMETIC: &[&str] = &[
    "remain-on-exit",
    "pane-border-status",
    "pane-border-format",
    "pane-border-style",
    "pane-active-border-style",
    "window-style",
    "window-active-style",
];

/// The words that change the pane, window or session they are in where none is named, with tmux's
/// short forms. In a call from here that is the caller's own; given to the person's server it would be
/// whichever pane of theirs was used last, and `respawn-pane -k` ends what runs there.
const ON_ITS_OWN: &[&str] = &[
    "split-window",
    "splitw",
    "respawn-pane",
    "respawnp",
    "respawn-window",
    "respawnw",
    "send-keys",
    "send",
    "kill-pane",
    "killp",
    "kill-window",
    "killw",
    "kill-session",
    "select-pane",
    "selectp",
    "select-layout",
    "selectl",
    "resize-pane",
    "resizep",
];

/// What one call comes to.
#[derive(Debug, PartialEq)]
enum Call {
    /// The person's own `tmux`.
    Theirs,
    Version,
    Print(String),
    /// Taken and not acted on.
    Nothing,
    Refused(String),
    Split {
        beside: Option<u32>,
        down: bool,
        cwd: Option<String>,
        print: Option<String>,
    },
    Start {
        pane: u32,
        command: String,
    },
    Close(u32),
    Title(u32, String),
    List(String),
}

/// `%N` where N is one of these panes.
fn pane(target: &str) -> Option<u32> {
    let number: u32 = target.strip_prefix('%')?.parse().ok()?;
    (LEAD..=LAST).contains(&number).then_some(number)
}

/// Whether `target` is the window the caller was told it is in, or a pane of it.
fn ours(target: &str) -> bool {
    let target = target.strip_prefix('=').unwrap_or(target);
    pane(target).is_some()
        || target == format!("@{LEAD}")
        || target
            .strip_prefix(SESSION)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with([':', '.']))
}

/// Whether a word that is not understood names one of these panes, wherever in it the name is.
fn mentions(word: &str) -> bool {
    let numbered = |after: &str| {
        let digits = after.len() - after.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        after[..digits]
            .parse()
            .is_ok_and(|n: u32| (LEAD..=LAST).contains(&n))
    };
    word.contains(SESSION) || word.split(['%', '@', '$']).skip(1).any(numbered)
}

/// Whether `words` change the caller's own pane by naming none, or by naming the empty one a failed
/// split left a script with.
fn on_its_own(words: &[String]) -> bool {
    let Some((word, rest)) = words.split_first() else {
        return false;
    };
    let named = rest
        .iter()
        .take_while(|each| *each != "--")
        .enumerate()
        .any(|(at, each)| {
            let value = each
                .strip_prefix('-')
                .and_then(|flags| flags.split_once('t'));
            value.is_some_and(|(_, joined)| {
                !joined.is_empty() || rest.get(at + 1).is_some_and(|next| !next.is_empty())
            })
        });
    ON_ITS_OWN.contains(&word.as_str()) && !named
}

/// tmux's `#{name}` in `format`, for `number`. A name this does not have is empty, as tmux makes it.
fn filled(format: &str, number: u32) -> String {
    let mut out = String::new();
    let mut rest = format;
    while let Some((before, after)) = rest.split_once("#{") {
        out.push_str(before);
        let Some((name, after)) = after.split_once('}') else {
            return out;
        };
        out.push_str(&match name {
            "pane_id" => format!("%{number}"),
            "window_id" => format!("@{LEAD}"),
            "session_id" => format!("${LEAD}"),
            "session_name" => SESSION.to_string(),
            "window_index" => "0".to_string(),
            "window_name" => "tervin".to_string(),
            _ => String::new(),
        });
        rest = after;
    }
    out.push_str(rest);
    out
}

/// What `words` ask for, said to a caller whose `TMUX` is this one.
fn call(words: &[String]) -> Call {
    let ours = on_its_own(words) || words.iter().any(|word| mentions(word));
    let unread = || match ours {
        true => Call::Refused(format!(
            "Tervin does not do what tmux's `{}` was asked here for a pane of an agent team, so \
             nothing was done",
            words.first().map(String::as_str).unwrap_or_default()
        )),
        false => Call::Theirs,
    };
    if words == ["-V"] {
        return Call::Version;
    }
    // A line of several commands is not one a team sends.
    if words.iter().any(|word| word == ";") {
        return unread();
    }
    understood(words).unwrap_or_else(unread)
}

fn understood(words: &[String]) -> Option<Call> {
    let (word, rest) = words.split_first()?;
    // The flags alone, and those with a value, that the known calls use. Any other is not read.
    let (alone, valued) = match word.as_str() {
        "split-window" => ("dhvP", "tlcF"),
        "respawn-pane" => ("k", "tc"),
        "send-keys" | "kill-pane" | "select-layout" => ("", "t"),
        "select-pane" => ("", "tTP"),
        "resize-pane" => ("", "txy"),
        "set-option" => ("pwq", "t"),
        "show-options" => ("Agpqvw", "t"),
        "list-panes" => ("", "tF"),
        "display-message" => ("p", "t"),
        _ => return None,
    };
    let mut read = read(word, rest, alone, valued).ok()?;
    let target = read.take('t');
    if target.as_deref().is_some_and(|t| !ours(t)) {
        return None;
    }
    let number = target.as_deref().and_then(pane);
    let member = number.filter(|n| *n != LEAD);
    let plain = read.rest.is_empty();
    match word.as_str() {
        "split-window" => {
            // `cat` keeps a real pane open until its command comes; a pane here has its shell.
            if target.is_none() || !(plain || read.rest == ["cat"]) {
                return None;
            }
            let format = read.take('F');
            Some(Call::Split {
                beside: member,
                down: read.take('h').is_none(),
                cwd: read.take('c'),
                print: read
                    .take('P')
                    .map(|_| format.unwrap_or_else(|| "#{pane_id}".to_string())),
            })
        }
        "respawn-pane" => {
            read.take('k')?;
            // tmux gives one word to a shell and runs several as they stand.
            let command = match &read.rest[..] {
                [] => return None,
                [line] => line.clone(),
                several => several
                    .iter()
                    .map(|each| quoted(each))
                    .collect::<Vec<_>>()
                    .join(" "),
            };
            // A pane here starts in the folder it was split in.
            if read.take('c').is_some() {
                return None;
            }
            Some(Call::Start {
                pane: member?,
                command,
            })
        }
        // How Claude Code started a member before it used `respawn-pane` (#40168 there).
        "send-keys" => match &read.rest[..] {
            [line, enter] if enter == "Enter" => Some(Call::Start {
                pane: member?,
                command: line.clone(),
            }),
            _ => None,
        },
        "kill-pane" if plain => Some(Call::Close(member?)),
        "select-pane" if plain && number.is_some() => {
            match (read.take('T'), read.take('P'), member) {
                (Some(title), _, Some(member)) => Some(Call::Title(member, title)),
                // The lead's own pane keeps the name it has.
                (Some(_), _, None) | (None, Some(_), _) => Some(Call::Nothing),
                // Moving the keyboard is the person's.
                (None, None, _) => None,
            }
        }
        "select-layout" | "resize-pane" if target.is_some() => Some(Call::Nothing),
        "set-option" if target.is_some() => {
            let known = read
                .rest
                .first()
                .is_some_and(|name| COSMETIC.contains(&name.as_str()));
            known.then_some(Call::Nothing)
        }
        "show-options" if read.rest == ["default-shell"] => {
            let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
            Some(Call::Print(match read.take('v') {
                Some(_) => shell,
                None => format!("default-shell {shell}"),
            }))
        }
        "list-panes" if plain => Some(Call::List(read.take('F')?)),
        "display-message" => {
            read.take('p')?;
            match &read.rest[..] {
                [format] => Some(Call::Print(filled(format, number.unwrap_or(LEAD)))),
                _ => None,
            }
        }
        _ => None,
    }
}

/// `word` as one word of a shell's line, in zsh, bash and fish alike.
fn quoted(word: &str) -> String {
    let safe = |b: u8| b.is_ascii_alphanumeric() || b"/._-+:@%,".contains(&b);
    if !word.is_empty() && word.bytes().all(safe) {
        return word.to_string();
    }
    // Both outside the quotes: fish reads a backslash inside them, and no shell a quote.
    let inside: String = word
        .chars()
        .map(|c| match c {
            '\'' => r"'\''".to_string(),
            '\\' => r"'\\'".to_string(),
            c => c.to_string(),
        })
        .collect();
    format!("'{inside}'")
}

/// The folder everything here is written in.
fn folder() -> PathBuf {
    tervin_core::paths::shell_dir().join("agent-teams")
}

/// Holds `claude`, and is what a pane's PATH gets.
fn claude_folder() -> PathBuf {
    folder().join("claude")
}

/// Holds `tmux`, and is what `claude`'s PATH gets.
fn tmux_folder() -> PathBuf {
    folder().join("tmux")
}

/// What `TMUX` says to `claude`. No server listens there, so a `tmux` found past the stand-in says
/// so rather than reaching the person's.
fn tmux_var() -> String {
    format!("{},0,0", tmux_folder().join("no-server").display())
}

/// Forget a `TMUX` this module set, where Tervin itself was started by a `claude` in a pane: every
/// pane it opens would hold it. Before any thread starts.
pub fn not_inherited() {
    if std::env::var("TMUX").is_ok_and(|tmux| tmux == tmux_var()) {
        std::env::remove_var("TMUX");
        std::env::remove_var("TMUX_PANE");
    }
}

fn sh(path: &Path) -> String {
    format!("'{}'", path.display().to_string().replace('\'', "'\\''"))
}

/// Write the two programs, and say what a pane's shell is to be handed. `None`, with the reason
/// logged, leaves the pane as it is with the setting off.
pub fn for_a_pane(store: &block_engine::Store) -> Option<(String, String)> {
    if !super::teams::is_enabled(store) {
        return None;
    }
    match write() {
        Ok(()) => Some((VAR.to_string(), claude_folder().display().to_string())),
        Err(e) => {
            tracing::warn!("the programs for agent teams could not be written: {e}");
            None
        }
    }
}

/// With the setting off, a `claude` started in a pane opened before finds no stand-in to add.
pub fn take_away() -> std::io::Result<()> {
    match std::fs::remove_file(tmux_folder().join("tmux")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

pub fn write() -> std::io::Result<()> {
    write_for(&std::env::current_exe()?)
}

/// [`write`] naming another `tervin`, for a test, whose own program is not one.
pub fn write_for(tervin: &Path) -> std::io::Result<()> {
    let claude = format!(
        r#"#!/bin/sh
# Generated by Tervin; it is rewritten when a pane opens. Settings, Bridge, turns it off.
#
# Runs your own `claude`, found further along your PATH, so that the members of an agent team open
# as Tervin's splits. Inside a tmux of your own, or while Tervin is not listening, it adds nothing.
here={here}
IFS=:
set -f
real= rest=
for dir in $PATH; do
  [ "$dir" = "$here" ] && continue
  rest="$rest:$dir"
  if [ -z "$real" ] && [ -f "$dir/claude" ] && [ -x "$dir/claude" ]; then real="$dir/claude"; fi
done
set +f
unset IFS
if [ -z "$real" ]; then
  echo "claude: command not found" >&2
  exit 127
fi
PATH="${{rest#:}}"
if [ -z "${{TMUX:-}}" ] && [ -x {tmux}/tmux ] && [ -S {socket} ]; then
  PATH={tmux}:"$PATH"
  TMUX={var}
  TMUX_PANE=%{LEAD}
  # Inside tmux Claude Code keeps to 256 colours unless this is set. Tervin draws them all.
  CLAUDE_CODE_TMUX_TRUECOLOR="${{CLAUDE_CODE_TMUX_TRUECOLOR:-1}}"
  export TMUX TMUX_PANE CLAUDE_CODE_TMUX_TRUECOLOR
fi
export PATH
exec "$real" "$@"
"#,
        here = sh(&claude_folder()),
        tmux = sh(&tmux_folder()),
        socket = sh(&super::socket_path()),
        var = sh(Path::new(&tmux_var())),
    );
    let tmux = format!(
        "#!/bin/sh\n# Generated by Tervin; it is rewritten when a pane opens.\nexec {} {} {} \"$@\"\n",
        sh(tervin),
        crate::cli::WORD_CTL,
        crate::cli::VERB_AGENT_TEAM,
    );
    program(&claude_folder().join("claude"), &claude)?;
    program(&tmux_folder().join("tmux"), &tmux)
}

/// `body` at `path`, runnable by the person alone. Moved into place, since a `claude` starting now
/// may be reading the one that is there.
fn program(path: &Path, body: &str) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    if std::fs::read_to_string(path).is_ok_and(|there| there == body) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
        tervin_core::paths::create_private_dir(dir)?;
    }
    let new = path.with_extension(tervin_core::PaneId::new().to_string());
    std::fs::write(&new, body)?;
    std::fs::set_permissions(&new, std::fs::Permissions::from_mode(0o700))?;
    std::fs::rename(&new, path)
}

/// Answer one call, as the program named `tmux`.
pub(super) fn run(words: &[String]) -> i32 {
    // Called by its verb, or by a program that has a real tmux's `TMUX`.
    if !std::env::var("TMUX").is_ok_and(|tmux| tmux == tmux_var()) {
        return theirs(words);
    }
    let done = |answer: Result<Value, i32>| answer.map_or_else(|code| code, |_| 0);
    match call(words) {
        Call::Theirs => theirs(words),
        Call::Version => match real_tmux() {
            Some(_) => theirs(words),
            None => {
                println!("{VERSION}");
                0
            }
        },
        Call::Print(line) => {
            println!("{line}");
            0
        }
        Call::Nothing => 0,
        Call::Refused(why) => {
            eprintln!("tervin: {why}");
            crate::cli::EXIT_FAILED
        }
        Call::Split {
            beside,
            down,
            cwd,
            print,
        } => match opened(beside, down, cwd) {
            Ok(number) => {
                if let Some(format) = print {
                    println!("{}", filled(&format, number));
                }
                0
            }
            Err(code) => code,
        },
        Call::Start { pane, command } => done(asked(
            json!({ "op": "start", "pane": pane, "command": command }),
        )),
        Call::Close(pane) => done(asked(json!({ "op": "close", "pane": pane }))),
        Call::Title(pane, title) => done(asked(
            json!({ "op": "title", "pane": pane, "title": title }),
        )),
        Call::List(format) => match asked(json!({ "op": "list" })) {
            Ok(answer) => {
                println!("{}", filled(&format, LEAD));
                let members = answer["panes"].as_array().into_iter().flatten();
                for number in members.filter_map(|n| u32::try_from(n.as_u64()?).ok()) {
                    println!("{}", filled(&format, number));
                }
                0
            }
            Err(code) => code,
        },
    }
}

fn opened(beside: Option<u32>, down: bool, cwd: Option<String>) -> Result<u32, i32> {
    let cwd = match cwd {
        Some(cwd) => cwd,
        None => std::env::current_dir()
            .map_err(|e| {
                eprintln!("tervin: the folder this runs in could not be read: {e}");
                crate::cli::EXIT_FAILED
            })?
            .display()
            .to_string(),
    };
    let split = asked(json!({ "op": "split", "beside": beside, "down": down, "cwd": cwd }))?;
    let answer = asked(json!({ "op": "opened", "token": split["token"] }))?;
    answer["pane"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .ok_or(crate::cli::EXIT_FAILED)
}

/// Send one act, and wait for the person where it is put to them: the program that asked is told
/// what became of it, as it would be by a tmux that had simply done it.
fn asked(mut request: Value) -> Result<Value, i32> {
    request["verb"] = json!(crate::cli::VERB_AGENT_TEAM);
    request["timeout_s"] = json!(super::teams::PATIENCE.as_secs());
    let (_, answer) = super::exchange(&request)?;
    if answer["held"] != true {
        return Ok(answer);
    }
    let status = json!({
        "verb": crate::cli::VERB_REQUEST_STATUS, "request_id": answer["request_id"],
    });
    // Bounded by the request's own ten minutes, after which its state is `expired`.
    loop {
        std::thread::sleep(Duration::from_millis(250));
        let (_, now) = super::exchange(&status)?;
        if now["state"] == "waiting" || now["sent"].is_null() {
            continue;
        }
        if now["sent"] == true {
            return Ok(answer);
        }
        let why = now["detail"].as_str().unwrap_or("it was not approved");
        eprintln!("tervin: {why}");
        return Err(crate::cli::EXIT_FAILED);
    }
}

/// The caller's PATH without the two folders written here.
fn their_path() -> OsString {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let (claude, tmux) = (claude_folder(), tmux_folder());
    let kept = std::env::split_paths(&path).filter(|dir| *dir != claude && *dir != tmux);
    std::env::join_paths(kept).unwrap_or_default()
}

fn real_tmux() -> Option<PathBuf> {
    tervin_core::binaries::resolve_in("tmux", &their_path())
}

/// Become the person's own `tmux`.
fn theirs(words: &[String]) -> i32 {
    use std::os::unix::process::CommandExt;
    let Some(tmux) = real_tmux() else {
        eprintln!("tmux: command not found");
        return 127;
    };
    let mut command = std::process::Command::new(&tmux);
    // A server it starts hands its environment to every shell in it, `_`, which a shell sets to the
    // program it ran, included.
    command
        .args(words)
        .env("PATH", their_path())
        .env("_", &tmux);
    if std::env::var("TMUX").is_ok_and(|tmux| tmux == tmux_var()) {
        command.env_remove("TMUX").env_remove("TMUX_PANE");
    }
    let failed = command.exec();
    eprintln!("tmux: {}: {failed}", tmux.display());
    126
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(line: &str) -> Call {
        call(&line.split(' ').map(String::from).collect::<Vec<_>>())
    }

    /// The calls written down by a wrapper round the real tmux (#69808 and #93624 of
    /// anthropics/claude-code), with this lead's number.
    #[test]
    fn the_calls_a_team_was_seen_making_are_answered() {
        assert_eq!(
            asked("split-window -d -t %9100000 -h -l 70% -P -F #{pane_id} -- cat"),
            Call::Split {
                beside: None,
                down: false,
                cwd: None,
                print: Some("#{pane_id}".into())
            }
        );
        assert_eq!(
            asked("split-window -d -t %9100001 -v -P -F #{pane_id} -- cat"),
            Call::Split {
                beside: Some(9_100_001),
                down: true,
                cwd: None,
                print: Some("#{pane_id}".into())
            }
        );
        assert_eq!(
            asked("set-option -p -t %9100001 remain-on-exit failed"),
            Call::Nothing
        );
        let words = ["respawn-pane", "-k", "-t", "%9100001", "--", "cd /a && b"];
        assert_eq!(
            call(&words.map(String::from)),
            Call::Start {
                pane: 9_100_001,
                command: "cd /a && b".into()
            }
        );
        assert_eq!(
            asked("select-layout -t tervin-agent-team:0 main-vertical"),
            Call::Nothing
        );
        assert_eq!(asked("resize-pane -t %9100000 -x 30%"), Call::Nothing);
        assert_eq!(asked("kill-pane -t %9100001"), Call::Close(9_100_001));
        assert_eq!(
            asked("list-panes -t @9100000 -F #{pane_id}"),
            Call::List("#{pane_id}".into())
        );
        assert_eq!(
            asked("display-message -p #{session_name}:#{window_id}.#{pane_id}"),
            Call::Print("tervin-agent-team:@9100000.%9100000".into())
        );
    }

    #[test]
    fn a_call_about_anything_else_is_the_persons_own_tmux() {
        for line in [
            "ls",
            "new-session -d -s work",
            "kill-pane -t %1",
            "kill-pane -at %1",
            "respawn-pane -k -tdev:1 make",
            "-L other kill-pane",
            "kill-server",
            "send-keys -t work make Enter",
            "split-window -h -t work",
            "set-option -g mouse on",
            "-L other kill-pane -t %3",
            "show-options -g prefix",
            "list-panes -a",
            "load-buffer -w -",
        ] {
            assert_eq!(asked(line), Call::Theirs, "{line}");
        }
    }

    /// The words that would mean another pane to a real server never reach one.
    #[test]
    fn a_call_naming_a_teams_pane_that_is_not_understood_is_refused_and_not_passed_on() {
        for line in [
            "capture-pane -p -t %9100001",
            "pipe-pane -t%9100001 cat",
            "kill-pane -at %9100001",
            "kill-pane -t %9100000",
            "select-pane -t %9100001",
            "send-keys -t %9100001 C-c",
            "respawn-pane -t %9100001 -- ls",
            "split-window -t %9100001 -- vim",
            "set-option -p -t %9100001 synchronize-panes on",
            "kill-session -t tervin-agent-team",
            "select-layout -t %9100001 tiled ; kill-server",
            "-L other kill-pane -t %9100001",
            // None named is the caller's own, never the one the person used last.
            "respawn-pane -k -t  -- claude",
            "kill-pane -t ",
            "kill-pane",
            "killp -a",
            "kill-session",
            "split-window -h",
            "send-keys ls Enter",
        ] {
            assert!(
                matches!(asked(line), Call::Refused(_)),
                "{line}: {:?}",
                asked(line)
            );
        }
    }

    #[test]
    fn a_command_in_several_words_is_the_same_words_to_a_shell() {
        let words = ["a b", "it's", r"back\slash", "$HOME", "plain", "", "!x"];
        let line = words.map(quoted).join(" ");
        for shell in ["/bin/sh", "/bin/zsh", "/bin/bash", "fish"] {
            let Ok(ran) = std::process::Command::new(shell)
                .args(["-c", &format!("printf '<%s>' {line}")])
                .output()
            else {
                continue;
            };
            assert_eq!(
                String::from_utf8_lossy(&ran.stdout),
                words.map(|w| format!("<{w}>")).concat(),
                "{shell}: {line}"
            );
        }
    }
}
