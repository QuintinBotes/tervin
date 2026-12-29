//! tmux's words for the `tervin ctl` verbs that already exist (#986): `split-window` is
//! `split-pane`, `kill-pane` is `close-pane`.
//!
//! A translation of the command line and nothing behind it. It hands back the words of a Tervin
//! verb, which are then read exactly as if they had been typed, so a tmux word can do nothing its
//! verb cannot, and meets the same rules. The socket knows none of them.
//!
//! What Tervin cannot do is refused by name, a word and a flag alike: a `-t` or a `-n` passed over
//! in silence would act on another pane than the one the script meant.

use crate::cli::{
    PANE_FLAG, SUBMIT_FLAG, VERB_CLOSE_PANE, VERB_CLOSE_TAB, VERB_FOCUS_PANE, VERB_FOCUS_TAB,
    VERB_LIST_PANES, VERB_LIST_WINDOWS, VERB_NOTIFY, VERB_OPEN_TAB, VERB_READ_SCREEN,
    VERB_RENAME_PANE, VERB_RENAME_TAB, VERB_SEND_KEY, VERB_SEND_TEXT, VERB_SPLIT_PANE,
};

/// tmux's keys that `send-key` has, under each name. `C-c` and its like are matched as written.
const KEYS: &[(&str, &str)] = &[
    ("Enter", "enter"),
    ("Tab", "tab"),
    ("Escape", "escape"),
    ("BSpace", "backspace"),
    ("DC", "delete"),
    ("Delete", "delete"),
    ("Up", "up"),
    ("Down", "down"),
    ("Left", "left"),
    ("Right", "right"),
    ("Home", "home"),
    ("End", "end"),
    ("PPage", "page-up"),
    ("PageUp", "page-up"),
    ("PgUp", "page-up"),
    ("NPage", "page-down"),
    ("PageDown", "page-down"),
    ("PgDn", "page-down"),
    ("C-c", "ctrl-c"),
    ("C-d", "ctrl-d"),
    ("C-l", "ctrl-l"),
    ("C-u", "ctrl-u"),
    ("C-z", "ctrl-z"),
];

/// Why a group of tmux's words has no verb here, with the words and their short forms.
const REFUSED: &[(&str, &[&str])] = &[
    (
        "the person arranges their tabs and panes; a tool opens one with split-pane or open-tab, \
         and focuses, names or asks to close one",
        &[
            "break-pane",
            "breakp",
            "display-panes",
            "displayp",
            "join-pane",
            "joinp",
            "last-pane",
            "lastp",
            "last-window",
            "last",
            "link-window",
            "linkw",
            "move-pane",
            "movep",
            "move-window",
            "movew",
            "new-pane",
            "newp",
            "next-layout",
            "nextl",
            "next-window",
            "next",
            "previous-layout",
            "prevl",
            "previous-window",
            "prev",
            "resize-pane",
            "resizep",
            "resize-window",
            "resizew",
            "rotate-window",
            "rotatew",
            "select-layout",
            "selectl",
            "swap-pane",
            "swapp",
            "swap-window",
            "swapw",
            "unlink-window",
            "unlinkw",
        ],
    ),
    (
        "Tervin has windows, tabs and panes and no tmux sessions or clients",
        &[
            "attach-session",
            "attach",
            "detach-client",
            "detach",
            "has-session",
            "has",
            "kill-server",
            "kill-session",
            "list-clients",
            "lsc",
            "list-sessions",
            "ls",
            "lock-client",
            "lockc",
            "lock-server",
            "lock",
            "lock-session",
            "locks",
            "new-session",
            "new",
            "refresh-client",
            "refresh",
            "rename-session",
            "rename",
            "server-access",
            "start-server",
            "start",
            "suspend-client",
            "suspendc",
            "switch-client",
            "switchc",
        ],
    ),
    (
        "list-panes names every pane with the tab it is in",
        &["lsw", "find-window", "findw"],
    ),
    (
        "Tervin has no channels to wait on; wait-block waits for a command, wait-thread for an \
         agent and wait-text for text on a screen",
        &["wait-for", "wait"],
    ),
    (
        "the clipboard and the scrollback are the person's, and no tool is given either",
        &[
            "choose-buffer",
            "clear-history",
            "clearhist",
            "copy-mode",
            "delete-buffer",
            "deleteb",
            "list-buffers",
            "lsb",
            "load-buffer",
            "loadb",
            "paste-buffer",
            "pasteb",
            "pipe-pane",
            "pipep",
            "save-buffer",
            "saveb",
            "set-buffer",
            "setb",
            "show-buffer",
            "showb",
        ],
    ),
    (
        "a tool runs a command with run-command, where Tervin Rules read it",
        &[
            "if-shell",
            "if",
            "respawn-pane",
            "respawnp",
            "respawn-window",
            "respawnw",
            "run-shell",
            "run",
        ],
    ),
    (
        "keys, menus and settings are the person's, in Tervin's Settings",
        &[
            "bind-key",
            "bind",
            "choose-client",
            "choose-tree",
            "clear-prompt-history",
            "clearphist",
            "clock-mode",
            "command-prompt",
            "confirm-before",
            "confirm",
            "customize-mode",
            "display-menu",
            "menu",
            "display-popup",
            "popup",
            "list-commands",
            "lscm",
            "list-keys",
            "lsk",
            "send-prefix",
            "set-environment",
            "setenv",
            "set-hook",
            "set-option",
            "set",
            "set-window-option",
            "setw",
            "show-environment",
            "showenv",
            "show-hooks",
            "show-messages",
            "showmsgs",
            "show-options",
            "show",
            "show-prompt-history",
            "showphist",
            "show-window-options",
            "showw",
            "source-file",
            "source",
            "switch-mode",
            "unbind-key",
            "unbind",
        ],
    ),
];

/// tmux's flags off the front of its words, as `getopt` reads them: `-dh`, `-tID` and `-t ID`.
pub(super) struct Read {
    flags: Vec<(char, String)>,
    pub(super) rest: Vec<String>,
}

impl Read {
    pub(super) fn take(&mut self, flag: char) -> Option<String> {
        let at = self.flags.iter().position(|(each, _)| *each == flag)?;
        Some(self.flags.remove(at).1)
    }

    /// The pane after `-t`, which no word here guesses: tmux's own default is the pane somebody
    /// is looking at, and a tool acting on that acts wherever the person happens to be.
    fn target(&mut self, word: &str) -> Result<String, String> {
        self.take('t').ok_or_else(|| {
            format!("`{word}` needs -t <pane-id> here; the ids come from `list-panes`")
        })
    }
}

pub(super) fn read(
    word: &str,
    words: &[String],
    alone: &str,
    valued: &str,
) -> Result<Read, String> {
    let mut read = Read {
        flags: Vec::new(),
        rest: Vec::new(),
    };
    let mut words = words.iter();
    while let Some(each) = words.next() {
        let Some(letters) = each.strip_prefix('-').filter(|rest| !rest.is_empty()) else {
            read.rest.push(each.clone());
            break;
        };
        if letters == "-" {
            break;
        }
        for (at, flag) in letters.char_indices() {
            if alone.contains(flag) {
                read.flags.push((flag, String::new()));
            } else if valued.contains(flag) {
                let joined = &letters[at + flag.len_utf8()..];
                let value = if joined.is_empty() {
                    words
                        .next()
                        .cloned()
                        .ok_or_else(|| format!("`{word}` needs a value after -{flag}"))?
                } else {
                    joined.to_string()
                };
                // tmux takes the last. Two panes named in one line is a mistake here, and either
                // one chosen in silence would act on a pane the other half did not mean.
                if read.flags.iter().any(|(each, _)| *each == flag) {
                    return Err(format!("`{word}` was given -{flag} twice"));
                }
                read.flags.push((flag, value));
                break;
            } else {
                return Err(format!(
                    "Tervin cannot do what tmux's `{word} -{flag}` does, so nothing was asked"
                ));
            }
        }
    }
    read.rest.extend(words.cloned());
    Ok(read)
}

/// The words of the Tervin verb that a tmux command line asks for; `None` where its first word is
/// not one of tmux's, and `Err` where it is one Tervin cannot honour as written.
pub(super) fn translated(words: &[String]) -> Result<Option<Vec<String>>, String> {
    let Some((word, rest)) = words.split_first() else {
        return Ok(None);
    };
    let word = word.as_str();
    let on = |verb: &str, pane: String| vec![verb.to_string(), PANE_FLAG.to_string(), pane];
    let nothing_after = |read: &Read| match read.rest.first() {
        None => Ok(()),
        Some(extra) => Err(format!("`{word}` takes no `{extra}` here")),
    };
    let one = |read: &mut Read, what: &str| match read.rest.len() {
        1 => Ok(read.rest.remove(0)),
        _ => Err(format!("`{word}` takes {what}; quote it if it has spaces")),
    };
    let asked = match word {
        // Tervin's split never takes the keyboard, so `-d` is what it does anyway.
        // Tervin has the word itself, and answers in JSON: tmux's flags for it say how to print.
        "list-panes" | "lsp" if word == "lsp" || rest.iter().any(|w| !w.starts_with("--")) => {
            nothing_after(&read(word, rest, "", "")?)?;
            vec![VERB_LIST_PANES.to_string()]
        }
        // Tervin's own as well, and of its windows: tmux's are tabs here.
        "list-windows" if rest.iter().any(|w| !w.starts_with("--")) => {
            nothing_after(&read(word, rest, "", "")?)?;
            vec![VERB_LIST_WINDOWS.to_string()]
        }
        "split-window" | "splitw" => {
            let mut read = read(word, rest, "dhv", "c")?;
            nothing_after(&read)?;
            // tmux's `-h` puts the new pane beside this one; without it, below.
            let direction = if read.take('h').is_some() {
                "right"
            } else {
                "down"
            };
            let mut asked = vec![VERB_SPLIT_PANE.to_string(), direction.to_string()];
            asked.extend(read.take('c'));
            asked
        }
        "new-window" | "neww" => {
            let mut read = read(word, rest, "", "c")?;
            nothing_after(&read)?;
            let mut asked = vec![VERB_OPEN_TAB.to_string()];
            asked.extend(read.take('c'));
            asked
        }
        "select-pane" | "selectp" => {
            let mut read = read(word, rest, "", "tT")?;
            nothing_after(&read)?;
            let pane = read.target(word)?;
            match read.take('T') {
                Some(title) => {
                    let mut asked = on(VERB_RENAME_PANE, pane);
                    asked.push(title);
                    asked
                }
                None => on(VERB_FOCUS_PANE, pane),
            }
        }
        "select-window" | "selectw" | "kill-pane" | "killp" | "kill-window" | "killw" => {
            let mut read = read(word, rest, "", "t")?;
            nothing_after(&read)?;
            let verb = match word {
                "select-window" | "selectw" => VERB_FOCUS_TAB,
                "kill-pane" | "killp" => VERB_CLOSE_PANE,
                _ => VERB_CLOSE_TAB,
            };
            on(verb, read.target(word)?)
        }
        "rename-window" | "renamew" => {
            let mut read = read(word, rest, "", "t")?;
            let mut asked = on(VERB_RENAME_TAB, read.target(word)?);
            asked.push(one(&mut read, "one name")?);
            asked
        }
        "display-message" | "display" => {
            let mut read = read(word, rest, "", "t")?;
            let mut asked = on(VERB_NOTIFY, read.target(word)?);
            asked.push(one(&mut read, "one message")?);
            asked
        }
        "capture-pane" | "capturep" => {
            let mut read = read(word, rest, "p", "t")?;
            nothing_after(&read)?;
            if read.take('p').is_none() {
                return Err(format!(
                    "`{word}` is honoured only with -p, which prints the screen: Tervin has no \
                     paste buffer to put one in"
                ));
            }
            on(VERB_READ_SCREEN, read.target(word)?)
        }
        "send-keys" | "send" => {
            let mut read = read(word, rest, "l", "t")?;
            let pane = read.target(word)?;
            let literal = read.take('l').is_some();
            keys(word, pane, literal, &read.rest)?
        }
        _ => {
            return match REFUSED.iter().find(|(_, words)| words.contains(&word)) {
                Some((why, _)) => Err(format!(
                    "`{word}` is tmux's word and `tervin ctl` has no verb for it: {why}"
                )),
                None => Ok(None),
            }
        }
    };
    Ok(Some(asked))
}

/// `send-keys`: named keys, or a text, or a text and the Return that runs it. That last is
/// `send-text --submit`, one command put to Tervin Rules, so it is no way round them.
fn keys(word: &str, pane: String, literal: bool, given: &[String]) -> Result<Vec<String>, String> {
    let named = |each: &String| {
        KEYS.iter()
            .find(|(theirs, _)| !literal && theirs == each)
            .map(|(_, ours)| ours.to_string())
    };
    if given.is_empty() {
        return Err(format!("`{word}` needs a key or a text"));
    }
    for each in given.iter().filter(|_| !literal) {
        // Typed as text, a key Tervin has no name for would put its name at the prompt.
        let modified = each.len() > 2
            && ["C-", "M-", "S-", "^"]
                .iter()
                .any(|start| each.starts_with(start));
        let function = each
            .strip_prefix('F')
            .is_some_and(|n| n.parse::<u8>().is_ok());
        let other = matches!(each.as_str(), "Space" | "BTab" | "IC" | "Insert");
        if named(each).is_none()
            && (modified || function || other || (each.len() == 2 && each.starts_with('^')))
        {
            return Err(format!(
                "Tervin does not send the key `{each}`; `{VERB_SEND_KEY}` lists the ones it does"
            ));
        }
    }
    let on = |verb: &str| vec![verb.to_string(), PANE_FLAG.to_string(), pane.clone()];
    if let Some(keys) = given.iter().map(named).collect::<Option<Vec<_>>>() {
        let mut asked = on(VERB_SEND_KEY);
        asked.extend(keys);
        return Ok(asked);
    }
    let submit = given.last().and_then(named).as_deref() == Some("enter");
    let text = &given[..given.len() - usize::from(submit)];
    if text.iter().any(|each| named(each).is_some()) {
        return Err(format!(
            "`{word}` with text and keys mixed is honoured only as a text and one Enter after it, \
             which submits it; send the rest one at a time"
        ));
    }
    let mut asked = on(VERB_SEND_TEXT);
    if submit {
        asked.push(SUBMIT_FLAG.to_string());
    }
    // tmux types its words one after another, with nothing between them.
    asked.push(text.concat());
    Ok(asked)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(line: &[&str]) -> Result<Option<Vec<String>>, String> {
        translated(&line.iter().map(|w| w.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn a_tmux_word_is_the_tervin_verb_it_means_with_the_arguments_that_verb_takes() {
        for (theirs, ours) in [
            (&["split-window", "-h"][..], &["split-pane", "right"][..]),
            (
                &["splitw", "-dv", "-c", "/a b"],
                &["split-pane", "down", "/a b"],
            ),
            (&["split-window"], &["split-pane", "down"]),
            (&["lsp"], &["list-panes"]),
            (&["new-window", "-c/work"], &["open-tab", "/work"]),
            (
                &["select-pane", "-t", "p1"],
                &["focus-pane", "--pane", "p1"],
            ),
            (
                &["selectp", "-t", "p1", "-T", "x"],
                &["rename-pane", "--pane", "p1", "x"],
            ),
            (&["select-window", "-tp1"], &["focus-tab", "--pane", "p1"]),
            (&["kill-pane", "-t", "p1"], &["close-pane", "--pane", "p1"]),
            (&["kill-window", "-t", "p1"], &["close-tab", "--pane", "p1"]),
            (
                &["rename-window", "-t", "p1", "api"],
                &["rename-tab", "--pane", "p1", "api"],
            ),
            (
                &["display-message", "-t", "p1", "hi"],
                &["notify", "--pane", "p1", "hi"],
            ),
            (
                &["capture-pane", "-pt", "p1"],
                &["read-screen", "--pane", "p1"],
            ),
            (
                &["send-keys", "-t", "p1", "C-c", "Up"],
                &["send-key", "--pane", "p1", "ctrl-c", "up"],
            ),
            (
                &["send-keys", "-t", "p1", "ls ", "-la"],
                &["send-text", "--pane", "p1", "ls -la"],
            ),
            (
                &["send", "-lt", "p1", "Enter"],
                &["send-text", "--pane", "p1", "Enter"],
            ),
            (
                &["send-keys", "-t", "p1", "make", "Enter"],
                &["send-text", "--pane", "p1", "--submit", "make"],
            ),
        ] {
            assert_eq!(asked(theirs).unwrap().unwrap(), ours, "{theirs:?}");
        }
        // Tervin's own words are read as they always were, list-panes among them.
        for verb in crate::cli::CTL.verbs {
            assert_eq!(asked(&[verb.verb]), Ok(None), "{}", verb.verb);
        }
    }

    #[test]
    fn a_word_or_a_flag_tervin_cannot_honour_is_refused_by_name() {
        for (line, named) in [
            (&["resize-pane", "-t", "p1", "-L", "5"][..], "`resize-pane`"),
            (&["wait-for", "done"], "`wait-for`"),
            (&["paste-buffer"], "`paste-buffer`"),
            (&["split-window", "-t", "p1"], "-t"),
            (&["split-window", "vim"], "`vim`"),
            (&["new-window", "-n", "api"], "-n"),
            (&["kill-pane"], "-t <pane-id>"),
            (&["kill-pane", "-t", "p1", "-t", "p2"], "-t twice"),
            (&["send-keys", "-tp1", "-tp2", "x"], "-t twice"),
            (&["split-window", "-c", "/a", "-c", "/b"], "-c twice"),
            (&["select-pane", "-t", "p1", "-Ta", "-Tb"], "-T twice"),
            (&["list-panes", "-F", "#{pane_id}"], "-F"),
            (&["lsp", "-a"], "-a"),
            (&["list-windows", "-F", "x"], "-F"),
            (&["kill-pane", "-a", "-t", "p1"], "-a"),
            (&["select-pane", "-L"], "-L"),
            (&["capture-pane", "-t", "p1"], "-p"),
            (&["capture-pane", "-p", "-S", "-100", "-t", "p1"], "-S"),
            (&["send-keys", "-t", "p1", "C-x"], "`C-x`"),
            (&["send-keys", "-t", "p1", "F5"], "`F5`"),
            (&["send-keys", "-t", "p1", "a", "Tab", "b"], "mixed"),
            (&["send-keys", "-t"], "-t"),
        ] {
            let why = asked(line).expect_err("a word Tervin cannot honour was taken");
            assert!(why.contains(named), "{line:?}: {why}");
        }
    }

    /// Against the tmux on this machine, so a word it adds is refused by name and not as unknown.
    #[test]
    fn every_command_of_the_tmux_installed_here_is_translated_or_refused_by_name() {
        let Ok(listed) = std::process::Command::new("tmux")
            .args([
                "-L",
                "tervin-tmux-words",
                "-f",
                "/dev/null",
                "list-commands",
                "-F",
            ])
            .arg("#{command_list_name} #{command_list_alias}")
            .output()
        else {
            return;
        };
        for word in String::from_utf8_lossy(&listed.stdout).split_whitespace() {
            if ![VERB_LIST_PANES, VERB_LIST_WINDOWS].contains(&word) {
                assert_ne!(asked(&[word]), Ok(None), "{word} is not known to be tmux's");
            }
        }
    }
}
