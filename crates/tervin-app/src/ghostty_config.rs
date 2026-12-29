//! The person's Ghostty config, read and never written (#968).
//!
//! This finds the files Ghostty reads, in the order it reads them, and hands the window their
//! lines. What a line means to Tervin is `ui/src/lib/ghostty.ts`'s.
//!
//! ## What is not handed over
//!
//! `config-file` and `theme` can name any file the person can read, and the config itself often
//! comes from a dotfiles repository. So the answer holds only what the window uses: the name of a
//! line when it is one of Ghostty's own option names ([`OPTIONS`]), and its value only for the
//! options in [`value_of`]. Any other line is a number. What a `text:` key binding would type is
//! dropped with every other parameter [`WITH_PARAMETER`] does not list.
//!
//! ## The order
//!
//! Ghostty's website lists `config.ghostty` before `config`; its released code (1.3.0, 1.3.1)
//! loads `config` first, so that `config.ghostty` wins, and this follows the code. Included files
//! are read after all of these, one queue for the lot, as `loadRecursiveFiles` does.

use serde::Serialize;
use std::collections::{HashSet, VecDeque};
use std::io::Read;
use std::path::{Path, PathBuf};

/// Every option Ghostty 1.2.3 to 1.4 documents, one a line.
const OPTIONS: &str = include_str!("ghostty_options.txt");

/// A config with every option and its documentation is about 150 KB.
const MAX_FILE: u64 = 256 * 1024;
/// Far past any split config, and an end to one that names file after file.
const MAX_FILES: usize = 32;
/// Ghostty's own `MAX_LINE_SIZE`.
const MAX_LINE: usize = 4096;
/// Setting lines in all the files together, a theme's too. Ten times the options there are, so a long list of
/// key bindings fits and the answer to the window stays small.
const MAX_LINES: usize = 2_000;

/// The key binding actions whose parameter is one of a few words or a number, which is what the
/// window needs to know which action of Tervin's it is.
const WITH_PARAMETER: &[&str] = &[
    "close_tab",
    "decrease_font_size",
    "goto_split",
    "goto_tab",
    "increase_font_size",
    "jump_to_prompt",
    "move_tab",
    "new_split",
    "resize_split",
];

#[derive(Debug, Default, Serialize)]
pub struct Config {
    /// Every file that was there, in the order read. Empty when there is no config.
    pub files: Vec<ConfigFile>,
    pub lines: Vec<Line>,
    /// The theme in force: one, or a light one and a dark one.
    pub themes: Vec<Theme>,
}

#[derive(Debug, Serialize)]
pub struct ConfigFile {
    pub path: String,
    /// Why nothing, or not all, of it was read.
    pub problem: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct Line {
    /// Which of [`Config::files`] it is in.
    pub file: usize,
    /// Counted from 1.
    pub line: usize,
    /// None when it does not name an option of Ghostty's.
    pub key: Option<String>,
    /// Only for the options the window reads. A key binding's is its trigger.
    pub value: Option<String>,
    /// A key binding's action, with its parameter when [`WITH_PARAMETER`] lists it.
    pub action: Option<String>,
    /// Why the line cannot be used, when that is known here.
    pub problem: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Theme {
    pub name: String,
    pub light: bool,
    pub dark: bool,
    /// Its file's lines. A theme is a config file to Ghostty, so it can hold any option.
    pub lines: Vec<Line>,
    pub problem: Option<String>,
}

/// Where Ghostty looks on this machine. A parameter of [`read`], so a test never reads the
/// config of whoever runs it.
pub struct Places {
    pub home: PathBuf,
    /// The folders holding `config` and `config.ghostty`, in the order read.
    pub config: Vec<PathBuf>,
    pub themes: Vec<PathBuf>,
}

impl Places {
    pub fn here() -> Option<Self> {
        let home = dirs::home_dir()?;
        let xdg = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| home.join(".config"))
            .join("ghostty");
        let mut themes = vec![xdg.join("themes")];
        let mut config = vec![xdg];
        if cfg!(target_os = "macos") {
            config.push(home.join("Library/Application Support/com.mitchellh.ghostty"));
            for applications in [PathBuf::from("/Applications"), home.join("Applications")] {
                themes.push(applications.join("Ghostty.app/Contents/Resources/ghostty/themes"));
            }
        }
        Some(Self {
            home,
            config,
            themes,
        })
    }
}

struct Include {
    path: PathBuf,
    /// The `config-file` line naming it, and whether its `?` said a missing file is fine. None
    /// for one of the default files.
    named_by: Option<(usize, bool)>,
}

pub fn read(places: &Places) -> Config {
    let mut out = Config::default();
    let mut queue: VecDeque<Include> = places
        .config
        .iter()
        .flat_map(|dir| [dir.join("config"), dir.join("config.ghostty")])
        .map(|path| Include {
            path,
            named_by: None,
        })
        .collect();
    let mut included: VecDeque<Include> = VecDeque::new();
    let mut seen: HashSet<PathBuf> = HashSet::new();

    while let Some(next) = queue.pop_front().or_else(|| included.pop_front()) {
        let mut refuse = |why: &str| {
            if let Some((line, _)) = next.named_by {
                out.lines[line].problem = Some(why.to_string());
            }
        };
        if out.files.len() == MAX_FILES {
            refuse(&format!("Tervin reads at most {MAX_FILES} config files"));
            continue;
        }
        let real = next.path.canonicalize().unwrap_or(next.path.clone());
        if seen.contains(&real) {
            refuse("that file has been read already, so it is not read again");
            continue;
        }
        let text = match read_text(&next.path) {
            Ok(Some(text)) => {
                seen.insert(real);
                text
            }
            // Not in `seen`: naming a missing file twice is not reading it twice.
            Ok(None) => {
                if !matches!(next.named_by, Some((_, true))) {
                    refuse("that file does not exist");
                }
                continue;
            }
            Err(why) => {
                seen.insert(real);
                refuse(&why);
                out.files.push(ConfigFile {
                    path: tervin_core::paths::abbreviate(&next.path),
                    problem: Some(why),
                });
                continue;
            }
        };
        let file = out.files.len();
        out.files.push(ConfigFile {
            path: tervin_core::paths::abbreviate(&next.path),
            problem: None,
        });
        for (line, key, value) in settings(&text) {
            if out.lines.len() == MAX_LINES {
                out.files[file].problem = Some(past_the_bound(line));
                resolve_theme(&mut out, places);
                return out;
            }
            let read = line_of(key, value);
            if read.key.as_deref() == Some("config-file") && read.problem.is_none() {
                match include(value.unwrap_or_default(), &next.path, &places.home) {
                    Some((path, optional)) => included.push_back(Include {
                        path,
                        named_by: Some((out.lines.len(), optional)),
                    }),
                    // An empty value clears what was named so far.
                    None if value == Some("") => {
                        for (line, _) in included.drain(..).filter_map(|i| i.named_by) {
                            out.lines[line].problem = Some("a later line clears it".into());
                        }
                    }
                    None => {}
                }
            }
            out.lines.push(Line { file, line, ..read });
        }
    }
    resolve_theme(&mut out, places);
    out
}

/// A regular file's text, or None when there is none. The reason never quotes the file.
fn read_text(path: &Path) -> Result<Option<String>, String> {
    let file = match crate::partner::open_regular(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("it could not be opened: {e}")),
    };
    let mut bytes = Vec::new();
    file.take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("it could not be read: {e}"))?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(format!("it is larger than {} KB", MAX_FILE / 1024));
    }
    let text = String::from_utf8(bytes).map_err(|_| "it is not a text file".to_string())?;
    // An editor's byte order mark, which Ghostty skips too.
    Ok(Some(match text.strip_prefix('\u{feff}') {
        Some(rest) => rest.to_string(),
        None => text,
    }))
}

/// The lines that are neither blank nor a comment: the number, the key, and the value when there
/// is an `=`. One pair of quotes around a value is Ghostty's to take off.
fn settings(text: &str) -> impl Iterator<Item = (usize, &str, Option<&str>)> {
    text.lines().enumerate().filter_map(|(at, raw)| {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            return None;
        }
        Some(match line.split_once('=') {
            _ if line.len() > MAX_LINE => (at + 1, "", None),
            Some((key, value)) => (at + 1, key.trim(), Some(unquoted(value.trim()))),
            None => (at + 1, line, None),
        })
    })
}

fn unquoted(value: &str) -> &str {
    value
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .unwrap_or(value)
}

fn line_of(key: &str, value: Option<&str>) -> Line {
    if !OPTIONS.lines().any(|o| o == key) {
        return Line {
            problem: Some("it is not a setting of Ghostty's that Tervin knows".into()),
            ..Line::default()
        };
    }
    let mut line = Line {
        key: Some(key.to_string()),
        ..Line::default()
    };
    let Some(value) = value else {
        line.problem = Some("it has no value".into());
        return line;
    };
    if key == "keybind" {
        return keybind(line, value);
    }
    match value_of(key, value) {
        Ok(value) => line.value = value,
        Err(why) => line.problem = Some(why),
    }
    line
}

/// The value as the window may have it, for the options it reads.
fn value_of(key: &str, value: &str) -> Result<Option<String>, String> {
    if value.chars().any(char::is_control) {
        return Err("its value holds a control character".into());
    }
    Ok(match key {
        "font-family"
        | "font-size"
        | "cursor-style"
        | "cursor-style-blink"
        | "scrollback-limit-lines"
        | "minimum-contrast"
        | "focus-follows-mouse"
        | "window-padding-x"
        | "window-padding-y"
        | "font-style"
        | "font-style-bold"
        | "font-variation"
        | "font-variation-bold"
        | "copy-on-select"
        | "right-click-action"
        | "macos-option-as-alt"
        | "unfocused-split-opacity"
        | "theme" => Some(value.to_string()),
        // Empty puts Ghostty's default back, for these as for any option.
        "palette" | "background" | "foreground" | "cursor-color" if value.is_empty() => {
            Some(String::new())
        }
        "palette" => Some(
            palette(value)
                .ok_or("it is not a colour number and a colour written as #rrggbb".to_string())?,
        ),
        "background" | "foreground" | "cursor-color" => hex(value),
        _ => None,
    })
}

/// `#rrggbb`, from the forms Ghostty takes: with or without the `#`, three digits or six. A
/// colour's name is not looked up.
fn hex(value: &str) -> Option<String> {
    let digits = value.strip_prefix('#').unwrap_or(value);
    if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let six: String = match digits.len() {
        6 => digits.into(),
        3 => digits.chars().flat_map(|c| [c, c]).collect(),
        _ => return None,
    };
    Some(format!("#{}", six.to_ascii_lowercase()))
}

/// `N=COLOR` as `N=#rrggbb`, with N in decimal.
fn palette(value: &str) -> Option<String> {
    let (index, colour) = value.split_once('=')?;
    let index = index.trim();
    let index = match index.get(..2) {
        Some("0x") => u8::from_str_radix(&index[2..], 16),
        Some("0o") => u8::from_str_radix(&index[2..], 8),
        Some("0b") => u8::from_str_radix(&index[2..], 2),
        _ => index.parse(),
    }
    .ok()?;
    Some(format!("{index}={}", hex(colour.trim())?))
}

fn keybind(mut line: Line, value: &str) -> Line {
    if value.is_empty() || value == "clear" {
        line.value = Some(value.to_string());
        return line;
    }
    // The `=` that ends the trigger is the first one not followed by `=` or `+`: `ctrl+==x`
    // binds the equals key. Ghostty's own rule.
    let split = value
        .match_indices('=')
        .find(|(at, _)| !value[at + 1..].starts_with(['=', '+']));
    let Some((at, _)) = split else {
        line.problem = Some("it is not a key and an action".into());
        return line;
    };
    let (trigger, action) = (&value[..at], &value[at + 1..]);
    let (name, parameter) = match action.split_once(':') {
        Some((name, parameter)) => (name, Some(parameter)),
        None => (action, None),
    };
    // An action's name is letters and `_`. Anything else is text nobody meant to hand over.
    if name.is_empty()
        || !name.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
        || trigger.chars().any(char::is_control)
    {
        line.problem = Some("it is not a key and an action".into());
        return line;
    }
    line.value = Some(trigger.to_string());
    line.action = Some(match parameter {
        Some(p) if WITH_PARAMETER.contains(&name) => format!("{name}:{p}"),
        // The `:` stays, because an action that takes no parameter is refused with one.
        Some(_) => format!("{name}:"),
        None => name.to_string(),
    });
    line
}

/// The file a `config-file` value names, and whether it may be missing.
fn include(value: &str, from: &Path, home: &Path) -> Option<(PathBuf, bool)> {
    let (rest, optional) = match value.strip_prefix('?') {
        Some(rest) => (unquoted(rest), true),
        None => (value, false),
    };
    if rest.is_empty() {
        return None;
    }
    Some((resolve(rest, from.parent()?, home), optional))
}

fn resolve(path: &str, base: &Path, home: &Path) -> PathBuf {
    match path.strip_prefix("~/") {
        Some(rest) => home.join(rest),
        // An absolute path replaces the base.
        None => base.join(path),
    }
}

/// Read the theme the last `theme` line names. The lines before it were replaced by it.
fn resolve_theme(out: &mut Config, places: &Places) {
    let Some(value) = out
        .lines
        .iter()
        .rev()
        .find(|l| l.key.as_deref() == Some("theme"))
        .and_then(|l| l.value.clone())
    else {
        return;
    };
    let value = value.trim();
    if value.is_empty() {
        return;
    }
    if !value.contains([',', ':', '=']) {
        let one = theme(out, value, true, true, places);
        out.themes.push(one);
        return;
    }
    let half = |which: &str| {
        value.split(',').find_map(|part| {
            let (mode, name) = part.split_once(':')?;
            (mode.trim() == which).then(|| name.trim())
        })
    };
    match (half("light"), half("dark")) {
        (Some(light), Some(dark)) => {
            let first = theme(out, light, true, false, places);
            out.themes.push(first);
            let second = theme(out, dark, false, true, places);
            out.themes.push(second);
        }
        _ => out.themes.push(Theme {
            name: value.to_string(),
            light: true,
            dark: true,
            lines: Vec::new(),
            problem: Some("it does not name both a light and a dark theme".into()),
        }),
    }
}

fn theme(out: &mut Config, name: &str, light: bool, dark: bool, places: &Places) -> Theme {
    let mut lines = Vec::new();
    let problem = theme_lines(out, name, places, &mut lines).err();
    Theme {
        // A theme named by its path is called by its file.
        name: name.rsplit('/').next().unwrap_or(name).to_string(),
        light,
        dark,
        lines,
        problem,
    }
}

/// Read a theme's file into `lines`, out of what the config's own files left of the bounds.
fn theme_lines(
    out: &mut Config,
    name: &str,
    places: &Places,
    lines: &mut Vec<Line>,
) -> Result<(), String> {
    let named = resolve(name, Path::new(""), &places.home);
    let candidates: Vec<PathBuf> = if named.is_absolute() {
        vec![named]
    } else if name.contains('/') || name == ".." {
        return Err("a theme's name cannot hold a slash unless it is a whole path".into());
    } else {
        places.themes.iter().map(|dir| dir.join(name)).collect()
    };
    if out.files.len() == MAX_FILES {
        return Err(format!("Tervin reads at most {MAX_FILES} config files"));
    }
    for path in candidates {
        let Some(text) = read_text(&path)? else {
            continue;
        };
        let file = out.files.len();
        let used = out.lines.len() + out.themes.iter().map(|t| t.lines.len()).sum::<usize>();
        out.files.push(ConfigFile {
            path: tervin_core::paths::abbreviate(&path),
            problem: None,
        });
        for (line, key, value) in settings(&text) {
            if used + lines.len() == MAX_LINES {
                out.files[file].problem = Some(past_the_bound(line));
                break;
            }
            let read = line_of(key, value);
            lines.push(Line { file, line, ..read });
        }
        let colours = lines
            .iter()
            .any(|l| l.key.as_deref() == Some("palette") && l.problem.is_none());
        return match colours {
            true => Ok(()),
            false => Err("it sets none of the terminal's sixteen colours".into()),
        };
    }
    Err("no theme of that name was found".into())
}

fn past_the_bound(line: usize) -> String {
    format!("Tervin reads at most {MAX_LINES} settings, so nothing from line {line} on is read")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Machine {
        dir: tempfile::TempDir,
        places: Places,
    }

    /// A home of its own, with Ghostty's two config folders in it.
    fn machine() -> Machine {
        let dir = tempfile::tempdir().unwrap();
        let xdg = dir.path().join("xdg/ghostty");
        let support = dir.path().join("support");
        fs::create_dir_all(xdg.join("themes")).unwrap();
        fs::create_dir_all(&support).unwrap();
        let places = Places {
            home: dir.path().to_path_buf(),
            themes: vec![xdg.join("themes"), dir.path().join("app-themes")],
            config: vec![xdg, support],
        };
        Machine { dir, places }
    }

    impl Machine {
        fn write(&self, name: &str, text: &str) {
            let path = self.dir.path().join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }

        /// Every value of an option, in the order read.
        fn values(&self, key: &str) -> Vec<String> {
            read(&self.places)
                .lines
                .iter()
                .filter(|l| l.key.as_deref() == Some(key))
                .filter_map(|l| l.value.clone())
                .collect()
        }
    }

    #[test]
    fn both_places_are_read_in_the_order_ghostty_reads_them() {
        let m = machine();
        m.write("xdg/ghostty/config", "font-size = 10\n");
        m.write("xdg/ghostty/config.ghostty", "font-size = 11\n");
        m.write("support/config", "font-size = 12\n");
        m.write("support/config.ghostty", "font-size = 13\n");
        assert_eq!(m.values("font-size"), ["10", "11", "12", "13"]);
    }

    #[test]
    fn contrast_and_the_pane_under_the_pointer_reach_the_window_with_their_values() {
        let m = machine();
        m.write(
            "xdg/ghostty/config",
            "minimum-contrast = 3\nfocus-follows-mouse = true\n",
        );
        assert_eq!(m.values("minimum-contrast"), ["3"]);
        assert_eq!(m.values("focus-follows-mouse"), ["true"]);
    }

    #[test]
    fn the_space_around_the_text_reaches_the_window_as_a_number_or_a_pair() {
        let m = machine();
        m.write(
            "xdg/ghostty/config",
            "window-padding-x = 8\nwindow-padding-y = 4,10\nwindow-padding-balance = true\n",
        );
        assert_eq!(m.values("window-padding-x"), ["8"]);
        assert_eq!(m.values("window-padding-y"), ["4,10"]);
        assert!(m.values("window-padding-balance").is_empty());
    }

    /// #1004. What a program may do with the clipboard and the mouse is not among them.
    #[test]
    fn weights_copying_option_right_click_and_dimming_reach_the_window() {
        let m = machine();
        let used = [
            ("font-style", "Light"),
            ("font-style-bold", "SemiBold"),
            ("font-variation", "wght=350"),
            ("font-variation-bold", "wght=650"),
            ("copy-on-select", "clipboard"),
            ("right-click-action", "paste"),
            ("macos-option-as-alt", "left"),
            ("unfocused-split-opacity", "0.7"),
        ];
        let withheld = [
            "clipboard-write",
            "clipboard-paste-protection",
            "mouse-reporting",
        ];
        let text: String = used
            .iter()
            .map(|(key, value)| format!("{key} = {value}\n"))
            .chain(withheld.iter().map(|key| format!("{key} = false\n")))
            .collect();
        m.write("xdg/ghostty/config", &text);
        for (key, value) in used {
            assert_eq!(m.values(key), [value], "{key}");
        }
        for key in withheld {
            assert!(m.values(key).is_empty(), "{key}");
        }
    }

    #[test]
    fn no_config_is_no_files_and_no_lines() {
        let read = read(&machine().places);
        assert!(read.files.is_empty() && read.lines.is_empty() && read.themes.is_empty());
    }

    #[test]
    fn an_included_file_is_read_after_every_default_file_and_relative_to_the_one_naming_it() {
        let m = machine();
        m.write(
            "xdg/ghostty/config",
            "config-file = parts/one\nfont-size = 10\nconfig-file = ~/two\n",
        );
        m.write(
            "xdg/ghostty/parts/one",
            "font-size = 21\nconfig-file = nested\n",
        );
        m.write("xdg/ghostty/parts/nested", "font-size = 23\n");
        m.write("two", "font-size = 22\n");
        m.write("support/config", "font-size = 12\n");
        assert_eq!(m.values("font-size"), ["10", "12", "21", "22", "23"]);
    }

    #[test]
    fn a_missing_include_is_said_unless_its_question_mark_allows_it() {
        let m = machine();
        m.write(
            "xdg/ghostty/config",
            "config-file = gone\nconfig-file = ?gone\nconfig-file = \"?gone\"\nconfig-file = gone\n",
        );
        let said: Vec<bool> = read(&m.places)
            .lines
            .iter()
            .map(|l| l.problem.is_some())
            .collect();
        // Ghostty takes a line's quotes off before it looks for the `?`, so in a file the third is
        // the second. Its documentation says otherwise, which holds on its command line only.
        assert_eq!(said, [true, false, false, true]);
    }

    #[test]
    fn files_that_include_each_other_are_each_read_once() {
        let m = machine();
        m.write("xdg/ghostty/config", "config-file = a\n");
        m.write("xdg/ghostty/a", "font-size = 20\nconfig-file = b\n");
        m.write("xdg/ghostty/b", "config-file = a\n");
        let read = read(&m.places);
        assert_eq!(read.files.len(), 3);
        let last = read.lines.last().unwrap();
        assert!(last.problem.as_deref().unwrap().contains("already"));
    }

    #[test]
    fn a_config_naming_file_after_file_stops_at_the_bound() {
        let m = machine();
        for n in 0..60 {
            m.write(
                &format!("xdg/ghostty/f{n}"),
                &format!("config-file = f{}\n", n + 1),
            );
        }
        m.write("xdg/ghostty/config", "config-file = f0\n");
        let read = read(&m.places);
        assert_eq!(read.files.len(), MAX_FILES);
        assert!(read
            .lines
            .last()
            .unwrap()
            .problem
            .as_deref()
            .unwrap()
            .contains("32"));
    }

    #[test]
    fn a_file_of_settings_without_end_stops_at_the_bound_and_says_where() {
        let m = machine();
        m.write("xdg/ghostty/config", &"font-size = 1\n".repeat(3_000));
        let read = read(&m.places);
        assert_eq!(read.lines.len(), MAX_LINES);
        assert!(read.files[0]
            .problem
            .as_deref()
            .unwrap()
            .contains("line 2001"));
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_a_pipe_and_a_file_too_large_are_refused_without_waiting() {
        let m = machine();
        m.write("big", &"#".repeat(MAX_FILE as usize + 1));
        fs::create_dir(m.dir.path().join("folder")).unwrap();
        let pipe = std::ffi::CString::new(m.dir.path().join("pipe").to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(pipe.as_ptr(), 0o600) }, 0);
        m.write(
            "support/config",
            "config-file = ~/big\nconfig-file = ~/folder\nconfig-file = ~/pipe\n",
        );
        let read = read(&m.places);
        let why: Vec<_> = read
            .lines
            .iter()
            .map(|l| l.problem.clone().unwrap())
            .collect();
        assert!(why[0].contains("larger than 256 KB"), "{why:?}");
        assert!(why[1].contains("not a regular file"), "{why:?}");
        assert!(why[2].contains("not a regular file"), "{why:?}");
    }

    /// `config-file` can name a file that is no config at all, so nothing of one may come back.
    #[test]
    fn nothing_of_a_file_that_is_not_a_config_reaches_the_window() {
        let m = machine();
        m.write(
            "support/config",
            "config-file = ~/secrets\ntheme = ~/secrets\n",
        );
        m.write(
            "secrets",
            "API_KEY=marker1\nmarker2-token = x\n-----BEGIN marker3-----\ncommand = marker4\n\
             env = A=marker5\nkeybind = cmd+x=text:marker6\nkeybind = cmd+y=Marker7\n\
             background = marker8\npalette = 1=marker9\n",
        );
        let text = serde_json::to_string(&read(&m.places)).unwrap();
        assert!(!text.to_lowercase().contains("marker"), "{text}");
    }

    #[test]
    fn a_key_binding_keeps_its_trigger_and_loses_what_it_would_type() {
        let m = machine();
        m.write(
            "support/config",
            "keybind = cmd+d=new_split:right\nkeybind = ctrl+==increase_font_size:1\n\
             keybind = \"cmd+k=text:rm -rf\"\nkeybind = clear\n\
             keybind = cmd+u=close_surface:typo\n",
        );
        let read: Vec<_> = read(&m.places)
            .lines
            .into_iter()
            .map(|l| (l.value.unwrap(), l.action.unwrap_or_default()))
            .collect();
        let pair = |a: &str, b: &str| (a.to_string(), b.to_string());
        assert_eq!(
            read,
            [
                pair("cmd+d", "new_split:right"),
                pair("ctrl+=", "increase_font_size:1"),
                pair("cmd+k", "text:"),
                pair("clear", ""),
                // Not `close_surface`: Ghostty refuses the line, and only the `:` says why.
                pair("cmd+u", "close_surface:"),
            ]
        );
    }

    #[test]
    fn the_last_theme_line_is_read_from_the_persons_folder_before_the_apps() {
        let m = machine();
        m.write("support/config", "theme = Other\ntheme = Mine\n");
        m.write(
            "xdg/ghostty/themes/Mine",
            "palette = 0=1D1F21\npalette=0x1=#abc\npalette = 2=red\nfont-size = 17\n",
        );
        m.write("app-themes/Mine", "palette = 0=#ffffff\n");
        let read = read(&m.places);
        assert_eq!(read.themes.len(), 1);
        // Every line, so what of a theme is not used can be said, as for any other file.
        let lines: Vec<_> = read.themes[0]
            .lines
            .iter()
            .map(|l| (l.line, l.value.as_deref(), l.problem.is_some()))
            .collect();
        assert_eq!(
            lines,
            [
                (1, Some("0=#1d1f21"), false),
                (2, Some("1=#aabbcc"), false),
                (3, None, true),
                (4, Some("17"), false),
            ]
        );
        assert!(read.files[read.themes[0].lines[0].file]
            .path
            .ends_with("themes/Mine"));
    }

    #[test]
    fn a_theme_is_read_out_of_the_same_bounds_as_the_config() {
        let m = machine();
        m.write(
            "support/config",
            &format!("theme = light:A,dark:B\n{}", "font-size = 1\n".repeat(997)),
        );
        let theme = "palette = 0=#000\n".repeat(700);
        m.write("app-themes/A", &theme);
        m.write("app-themes/B", &theme);
        let out = read(&m.places);
        assert_eq!(out.themes[0].lines.len(), 700);
        assert_eq!(out.themes[1].lines.len(), 302);
        assert!(out.files[2]
            .problem
            .as_deref()
            .unwrap()
            .contains("line 303"));

        for n in 0..MAX_FILES {
            m.write(&format!("support/f{n}"), "font-size = 1\n");
            let more = format!("config-file = f{n}\n");
            let path = m.dir.path().join("support/config");
            let text = std::fs::read_to_string(&path).unwrap();
            fs::write(&path, format!("{more}{text}")).unwrap();
        }
        let out = read(&m.places);
        assert_eq!(out.files.len(), MAX_FILES);
        assert!(out.themes[0].problem.as_deref().unwrap().contains("32"));
    }

    #[test]
    fn a_byte_order_mark_is_skipped_and_a_cleared_include_says_so() {
        let m = machine();
        m.write(
            "support/config",
            "\u{feff}font-size = 18\nconfig-file = extra\nconfig-file =\n",
        );
        m.write("support/extra", "font-size = 20\n");
        assert_eq!(m.values("font-size"), ["18"]);
        let read = read(&m.places);
        assert!(read.lines[1].problem.as_deref().unwrap().contains("clears"));
    }

    #[test]
    fn a_light_and_a_dark_theme_are_read_apart_and_a_path_in_a_name_is_refused() {
        let m = machine();
        m.write("support/config", "theme = dark: Night , light:../Day\n");
        m.write("app-themes/Night", "palette = 0=#000\n");
        let themes = read(&m.places).themes;
        assert!(themes[0].light && !themes[0].dark);
        assert!(themes[0].problem.as_deref().unwrap().contains("slash"));
        assert!(themes[1].dark && themes[1].problem.is_none());
    }
}
