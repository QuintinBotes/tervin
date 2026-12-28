//! What iTerm2, Terminal and Alacritty are set to, read on a press and never written (#1015).
//!
//! This finds a file, reads it within bounds and answers in Tervin's words: a value for a setting
//! Tervin has, a key for an action it has, a profile, or the name of what is left out and why.
//! `ui/src/surfaces/settings/fromotherterminals.ts` compares that with what is in force and takes what is ticked.
//!
//! ## What is not handed over
//!
//! These files hold commands, trigger patterns, badge texts and what a key would type, and any of
//! them can be a password. So a text crosses only for a profile's name, folder, font and command,
//! and the command because it has to be read before it is taken. Everything else is a name.
//!
//! ## Names from the applications' own sources
//!
//! iTerm2's are `ITAddressBookMgr.h`, `iTermKeyBindingAction.h` and `iTermKeystroke.m` as they stood
//! on 2026-12-28; Alacritty's are its documented `alacritty.toml`. Terminal documents nothing, so
//! its names are the ones its own exported profiles hold.

use crate::settings_file::offered;
use plist::{Dictionary, Value};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as Json};
use std::cell::Cell;
use std::collections::{BTreeMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};

/// Terminal keeps its profiles' pictures in its file, so a real one can pass a megabyte.
const MAX_PLIST: u64 = 8 * 1024 * 1024;
/// A config with every option and a long list of keys is under 100 KB.
const MAX_TOML: u64 = 1024 * 1024;
/// A keyed archive in a profile in a list in a file is under ten levels.
const MAX_DEPTH: u32 = 32;
/// Sixty profiles of 150 colours and settings, several times over.
const MAX_VALUES: u32 = 400_000;
/// Text and data in all. A small binary file can name one long string many times.
const MAX_BYTES: usize = 4 * MAX_PLIST as usize;
/// Alacritty's own `IMPORT_RECURSION_LIMIT`.
const MAX_IMPORT_DEPTH: usize = 5;
/// Far past any split config, and an end to a wide one.
const MAX_FILES: usize = 16;
/// More rows than a person reads through, and far more than a list of profiles people keep.
const MAX_PROFILES: usize = 64;
const MAX_KEYS: usize = 300;
/// Longer than a line anybody reads before taking it.
const MAX_COMMAND: usize = 2_000;
/// iTerm2 writes about 150 names for a profile, and several hundred of its own.
const MAX_NAMES: usize = 4_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum App {
    Iterm2,
    Terminal,
    Alacritty,
}

impl App {
    fn name(self) -> &'static str {
        match self {
            App::Iterm2 => "iTerm2",
            App::Terminal => "Terminal",
            App::Alacritty => "Alacritty",
        }
    }
}

#[derive(Debug, Default, Serialize)]
pub struct Found {
    /// Every file that was there, in the order read. Empty when there is none.
    pub files: Vec<FoundFile>,
    /// For all panes, from the default profile and the application itself.
    pub settings: Vec<Setting>,
    pub keys: Vec<Key>,
    pub profiles: Vec<Profile>,
    pub left: Vec<Left>,
    #[serde(skip)]
    names: usize,
}

#[derive(Debug, Serialize)]
pub struct FoundFile {
    pub path: String,
    /// Why nothing, or not all, of it was read.
    pub problem: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Setting {
    /// Its name in the file.
    pub name: String,
    /// The appearance field it becomes. One font's name for `fontFamily`, not yet a list.
    pub field: &'static str,
    pub value: Json,
    pub note: String,
}

#[derive(Debug, Serialize)]
pub struct Key {
    /// What the application calls it.
    pub name: String,
    /// As `parseSequence` in `keymap.ts` reads it.
    pub keys: String,
    pub action: &'static str,
    pub note: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Profile {
    pub name: String,
    /// The one [`Found::settings`] and the palette for all panes are from.
    pub main: bool,
    /// Whether there is a terminal to open. A file of colours alone has none.
    pub opens: bool,
    pub font_family: Option<String>,
    pub font_size: Option<f64>,
    pub cwd: Option<String>,
    pub command: Option<Command>,
    pub colours: Option<Colours>,
}

#[derive(Debug, Serialize)]
pub struct Command {
    pub shown: String,
    pub program: Option<String>,
    pub args: Vec<String>,
    /// Why it cannot be taken. `program` is there when it can.
    pub why: Option<String>,
}

/// `#rrggbb`, or none where the file does not say.
#[derive(Debug, Default, Serialize)]
pub struct Colours {
    pub ansi: [Option<String>; 16],
    pub foreground: Option<String>,
    pub cursor: Option<String>,
    pub background: Option<String>,
    /// Whether a colour was given in another space than sRGB and is read as sRGB.
    pub other_space: bool,
}

/// Names left out for one reason, in one place.
#[derive(Debug, Serialize)]
pub struct Left {
    pub at: String,
    pub names: Vec<String>,
    pub why: String,
}

const NOT_TAKEN: &str = "Tervin does not take it.";
const TYPES: &str =
    "It would send something to the terminal, and Tervin takes no such key from a file.";
const RUNS: &str = "It can run something or holds text of yours, so only its name is shown.";
const GUARD: &str =
    "What Tervin asks first, and what a program may do, is not changed by another terminal's file.";
const NO_ACTION: &str = "Tervin has no action for it.";
const NO_KEY: &str = "Tervin cannot name that key.";
const NO_LINES: &str = "The file does not say how many lines.";
const NOT_READ: &str = "It is not a value Tervin can read.";
const ALL_PANES: &str =
    "Tervin has it for all panes at once, so it is read from the default profile only.";
const THEMES: &str = "A palette in Tervin is the sixteen colours. The others are its own theme's.";

/// A character that draws nothing or turns the text around.
fn hidden(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}')
}

/// A name as it stands in a list: nothing hidden in it, and an end to a long one.
fn plain(text: &str) -> String {
    text.chars().filter(|c| !hidden(*c)).take(80).collect()
}

impl Found {
    fn left(&mut self, at: &str, name: &str, why: &str) {
        self.names += 1;
        if self.names == MAX_NAMES + 1 {
            self.left.push(Left {
                at: String::new(),
                names: vec!["More".into()],
                why: format!("Only the first {MAX_NAMES} names are listed."),
            });
        }
        if self.names > MAX_NAMES {
            return;
        }
        match self.left.iter_mut().find(|l| l.at == at && l.why == why) {
            Some(group) => group.names.push(plain(name)),
            None => self.left.push(Left {
                at: at.into(),
                names: vec![plain(name)],
                why: why.into(),
            }),
        }
    }

    fn set(&mut self, at: &str, name: &str, field: &'static str, value: Option<Json>) {
        let Some(value) = value else {
            return self.left(at, name, NOT_READ);
        };
        match offered(field, &value) {
            Ok((value, note)) => self.settings.push(Setting {
                name: plain(name),
                field,
                value,
                note,
            }),
            Err(why) => self.left(at, name, &why),
        }
    }

    fn key(&mut self, at: &str, name: &str, keys: Option<String>, action: Result<Act, &str>) {
        let shown = match &keys {
            Some(keys) => format!("{} on {}", plain(name), keys.replace("mod", "cmd")),
            None => plain(name),
        };
        match (keys, action) {
            (_, Err(why)) => self.left(at, &shown, why),
            (None, _) => self.left(at, &shown, NO_KEY),
            _ if self.keys.len() == MAX_KEYS => {
                self.left(
                    at,
                    &shown,
                    &format!("Tervin reads at most {MAX_KEYS} keys."),
                );
            }
            (Some(keys), Ok((action, note))) => self.keys.push(Key {
                name: plain(name),
                keys,
                action,
                note: note.into(),
            }),
        }
    }

    fn profile(&mut self, profile: Profile) {
        if self.profiles.len() == MAX_PROFILES {
            let why = format!("Tervin reads at most {MAX_PROFILES} profiles.");
            return self.left("", &profile.name, &why);
        }
        self.profiles.push(profile);
    }
}

/// An action of Tervin's, and what it does otherwise.
type Act = (&'static str, &'static str);

// ------------------------------------------------------------------ the files

/// Where the applications keep their settings on this machine. A parameter of [`read`], so a test
/// never reads those of whoever runs it.
pub struct Places {
    pub home: PathBuf,
    pub config: PathBuf,
}

impl Places {
    pub fn here() -> Option<Self> {
        let home = dirs::home_dir()?;
        let config = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| home.join(".config"));
        Some(Self { home, config })
    }

    fn of(&self, app: App) -> Vec<PathBuf> {
        let preferences = self.home.join("Library/Preferences");
        match app {
            App::Iterm2 => vec![preferences.join("com.googlecode.iterm2.plist")],
            App::Terminal => vec![preferences.join("com.apple.Terminal.plist")],
            // Alacritty's own order; it reads the first that is there.
            App::Alacritty => vec![
                self.config.join("alacritty/alacritty.toml"),
                self.config.join("alacritty.toml"),
                self.home.join(".config/alacritty/alacritty.toml"),
                self.home.join(".alacritty.toml"),
                "/etc/alacritty/alacritty.toml".into(),
                self.config.join("alacritty/alacritty.yml"),
                self.home.join(".alacritty.yml"),
            ],
        }
    }
}

/// Read one application's settings: the file a person chose, or the one in its standard place.
pub fn read(app: App, chosen: Option<&Path>, places: &Places) -> Found {
    let mut found = Found::default();
    let path = match chosen {
        Some(path) => path.to_path_buf(),
        None => match places
            .of(app)
            .into_iter()
            .find(|p| p.symlink_metadata().is_ok())
        {
            Some(path) => path,
            None => return found,
        },
    };
    let problem = match app {
        App::Alacritty => alacritty(&mut found, &path, places),
        App::Iterm2 | App::Terminal => {
            found.files.push(FoundFile {
                path: tervin_core::paths::abbreviate(&path),
                problem: None,
            });
            match (settings_of(&path), app) {
                (Err(why), _) => Err(why),
                (Ok(all), App::Terminal) => terminal(&mut found, &all),
                (Ok(all), _) => iterm(&mut found, &all, &stem(&path)),
            }
        }
    };
    if let Err(why) = problem {
        match found.files.first_mut() {
            Some(file) => file.problem = Some(why),
            None => found.files.push(FoundFile {
                path: tervin_core::paths::abbreviate(&path),
                problem: Some(why),
            }),
        }
    }
    found
}

fn stem(path: &Path) -> String {
    plain(&path.file_stem().unwrap_or_default().to_string_lossy())
}

fn not_theirs(app: App) -> String {
    format!("it does not hold settings of {}", app.name())
}

/// A regular file's bytes. The reason never quotes the file.
fn bytes_of(path: &Path, most: u64) -> Result<Vec<u8>, String> {
    let file =
        crate::partner::open_regular(path).map_err(|e| format!("it could not be opened: {e}"))?;
    let mut bytes = Vec::new();
    file.take(most + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("it could not be read: {e}"))?;
    if bytes.len() as u64 > most {
        return Err(format!("it is larger than {} MB", most / 1024 / 1024));
    }
    Ok(bytes)
}

/// A property list or an iTerm2 profile exported as JSON, as one dictionary.
fn settings_of(path: &Path) -> Result<Dictionary, String> {
    let bytes = bytes_of(path, MAX_PLIST)?;
    let json = path.extension().is_some_and(|e| e == "json");
    let value = if json {
        // serde_json ends at 128 levels, and a JSON text names nothing twice.
        serde_json::from_slice::<Json>(&bytes)
            .ok()
            .and_then(from_json)
    } else {
        tame(&bytes)
    };
    value
        .and_then(Value::into_dictionary)
        .ok_or_else(|| "it is not a list of settings Tervin can read".into())
}

fn from_json(json: Json) -> Option<Value> {
    Some(match json {
        Json::Null => return None,
        Json::Bool(b) => Value::Boolean(b),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Value::from(i),
            None => Value::Real(n.as_f64()?),
        },
        Json::String(s) => Value::String(s),
        Json::Array(list) => Value::Array(list.into_iter().filter_map(from_json).collect()),
        Json::Object(map) => Value::Dictionary(
            map.into_iter()
                .filter_map(|(k, v)| Some((k, from_json(v)?)))
                .collect(),
        ),
    })
}

// ------------------------------------------------------ a property list, within bounds

thread_local! {
    /// What the list being read on this thread may still hold: levels, values, bytes.
    static LEFT: Cell<(u32, u32, usize)> = const { Cell::new((0, 0, 0)) };
}

/// Read a property list inside [`MAX_DEPTH`], [`MAX_VALUES`] and [`MAX_BYTES`].
///
/// `plist::Value` alone would not do: in a binary list an array can name the same array twice, so
/// forty objects are a trillion values, and a value nested past the stack ends the process when it
/// is dropped. An archive's reference to another object is read as its number.
fn tame(bytes: &[u8]) -> Option<Value> {
    LEFT.set((MAX_DEPTH, MAX_VALUES, MAX_BYTES));
    plist::from_bytes::<Tame>(bytes).ok().map(|t| t.0)
}

struct Tame(Value);

fn spend(bytes: usize) -> bool {
    let (depth, values, left) = LEFT.get();
    LEFT.set((depth, values, left.saturating_sub(bytes)));
    bytes <= left
}

impl<'de> Deserialize<'de> for Tame {
    fn deserialize<D: serde::Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let (depth, values, bytes) = LEFT.get();
        if depth == 0 || values == 0 {
            return Err(serde::de::Error::custom("too large"));
        }
        LEFT.set((depth - 1, values - 1, bytes));
        let read = from.deserialize_any(Visitor);
        let (_, values, bytes) = LEFT.get();
        LEFT.set((depth, values, bytes));
        read
    }
}

struct Visitor;

impl<'de> serde::de::Visitor<'de> for Visitor {
    type Value = Tame;

    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("a property list")
    }
    fn visit_bool<E>(self, v: bool) -> Result<Tame, E> {
        Ok(Tame(Value::Boolean(v)))
    }
    fn visit_i64<E>(self, v: i64) -> Result<Tame, E> {
        Ok(Tame(Value::from(v)))
    }
    fn visit_u64<E>(self, v: u64) -> Result<Tame, E> {
        Ok(Tame(Value::from(v)))
    }
    fn visit_f64<E>(self, v: f64) -> Result<Tame, E> {
        Ok(Tame(Value::Real(v)))
    }
    fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Tame, E> {
        self.visit_string(v.into())
    }
    fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Tame, E> {
        if !spend(v.len()) {
            return Err(E::custom("too large"));
        }
        Ok(Tame(Value::String(v)))
    }
    fn visit_bytes<E: serde::de::Error>(self, v: &[u8]) -> Result<Tame, E> {
        self.visit_byte_buf(v.into())
    }
    fn visit_byte_buf<E: serde::de::Error>(self, v: Vec<u8>) -> Result<Tame, E> {
        if !spend(v.len()) {
            return Err(E::custom("too large"));
        }
        Ok(Tame(Value::Data(v)))
    }
    fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut from: A) -> Result<Tame, A::Error> {
        let mut list = Vec::new();
        while let Some(Tame(value)) = from.next_element()? {
            list.push(value);
        }
        Ok(Tame(Value::Array(list)))
    }
    fn visit_map<A: serde::de::MapAccess<'de>>(self, mut from: A) -> Result<Tame, A::Error> {
        let mut map = Dictionary::new();
        while let Some(Tame(key)) = from.next_key()? {
            let Tame(value) = from.next_value()?;
            if let Value::String(key) = key {
                map.insert(key, value);
            }
        }
        Ok(Tame(Value::Dictionary(map)))
    }
}

/// A switch, which these files write as a boolean or as 0 and 1.
fn flag(value: &Value) -> Option<bool> {
    value.as_boolean().or_else(|| match int(value)? {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    })
}

fn int(value: &Value) -> Option<i64> {
    value.as_signed_integer().or_else(|| {
        value
            .as_real()
            .filter(|r| r.fract() == 0.0)
            .map(|r| r as i64)
    })
}

/// To two decimals: these files hold 32-bit numbers, and 1.03 comes out of one as 1.02999997.
fn number(value: &Value) -> Option<f64> {
    let number = value
        .as_real()
        .or_else(|| value.as_signed_integer().map(|i| i as f64))?;
    number.is_finite().then(|| (number * 100.0).round() / 100.0)
}

fn hex(parts: [f64; 3]) -> Option<String> {
    let [r, g, b] = parts.map(|c| (c.clamp(0.0, 1.0) * 255.0).round() as u8);
    parts
        .iter()
        .all(|c| c.is_finite())
        .then(|| format!("#{r:02x}{g:02x}{b:02x}"))
}

/// One font's name as it may stand in a list of fonts, which the DOM renderer writes in a stylesheet.
fn font(name: &str) -> Option<String> {
    let name = name.trim();
    let fits = !name.is_empty()
        && name.len() <= 128
        && !name.contains('"')
        && plain(name).len() == name.len()
        && offered("fontFamily", &json!(name)).is_ok();
    fits.then(|| name.to_string())
}

/// A folder a profile starts in: whole, or from the home folder.
fn folder(path: &str) -> Option<String> {
    let whole = path.starts_with('/') || path == "~" || path.starts_with("~/");
    (whole && !path.chars().any(char::is_control)).then(|| path.to_string())
}

const NOT_WHOLE: &str = "It is too long, or holds a character that is not drawn.";

/// Whether [`shown`] is the line itself. What is taken is what was read in the list, all of it.
fn shows_whole(line: &str) -> bool {
    line.chars().count() <= MAX_COMMAND && !line.chars().any(hidden)
}

/// A command line for the list, with a box where a character would not be drawn.
fn shown(line: &str) -> String {
    let drawn = |c| if hidden(c) { '\u{25a1}' } else { c };
    line.chars().map(drawn).take(MAX_COMMAND).collect()
}

/// A command line as a program and its arguments. One written for a shell is shown and not taken,
/// because a terminal profile starts its program with no shell between.
fn command(line: &str) -> Command {
    let shell = line.contains([
        '$', '`', '\\', '|', '&', ';', '<', '>', '*', '?', '(', ')', '{', '}', '[', ']', '#', '\n',
        '\r',
    ]);
    let words = if shell || line.chars().any(char::is_control) {
        Err("It is written for a shell, and a terminal profile starts its program without one.")
    } else if !shows_whole(line) {
        Err(NOT_WHOLE)
    } else {
        shell_words::split(line).map_err(|_| "Its quotes do not close.")
    };
    let mut command = Command {
        shown: shown(line),
        program: None,
        args: Vec::new(),
        why: None,
    };
    match words {
        Ok(words) if words.first().is_some_and(|w| !w.trim().is_empty()) => {
            let mut words = words.into_iter();
            command.program = words.next();
            command.args = words.collect();
        }
        Ok(_) => command.why = Some("It names no program.".into()),
        Err(why) => command.why = Some(why.into()),
    }
    command
}

/// Whether a name is about a question asked first or about what a program may do.
fn guards(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    [
        "clipboard",
        "paste",
        "warn",
        "prompt before",
        "promptonquit",
        "secure",
        "password",
        "title reporting",
        "osc52",
        "confirm",
    ]
    .iter()
    .any(|word| name.contains(word))
}

// ------------------------------------------------------------------ iTerm2

fn iterm(found: &mut Found, all: &Dictionary, stem: &str) -> Result<(), String> {
    if !all.is_empty() && all.keys().all(|k| colour_key(k)) {
        // An `.itermcolors` file: colours and nothing else.
        let colours = iterm_colours(found, all, stem);
        found.profile(Profile {
            name: stem.into(),
            main: true,
            colours,
            ..Profile::default()
        });
        return Ok(());
    }
    let list = |key: &str| all.get(key).and_then(Value::as_array);
    let one = [Value::Dictionary(all.clone())];
    let whole = list("New Bookmarks");
    let profiles: Vec<&Dictionary> = match whole.or_else(|| list("Profiles")) {
        Some(list) => list.iter().filter_map(Value::as_dictionary).collect(),
        None if all.contains_key("Name") && all.contains_key("Guid") => {
            one.iter().filter_map(Value::as_dictionary).collect()
        }
        None => Vec::new(),
    };
    if profiles.is_empty() {
        return Err(not_theirs(App::Iterm2));
    }
    for _ in profiles.len()..whole.or_else(|| list("Profiles")).map_or(0, |l| l.len()) {
        found.left("iTerm2", "A profile", NOT_READ);
    }
    let id = |p: &Dictionary| p.get("Guid").and_then(Value::as_string).map(str::to_string);
    let default = all
        .get("Default Bookmark Guid")
        .and_then(Value::as_string)
        .map(str::to_string);
    let main = profiles
        .iter()
        .position(|p| default.is_some() && id(p) == default)
        .unwrap_or(0);
    // First, because its keys win over the ones for every profile.
    iterm_profile(found, profiles[main], true);
    if whole.is_some() {
        iterm_app(found, all);
    }
    for (at, profile) in profiles.iter().enumerate() {
        if at != main {
            iterm_profile(found, profile, false);
        }
    }
    if all
        .get("LoadPrefsFromCustomFolder")
        .and_then(flag)
        .unwrap_or(false)
    {
        return Err(
            "iTerm2 is set to keep its settings in a folder you chose, so this copy can be older. \
             Choose the file in that folder"
                .into(),
        );
    }
    Ok(())
}

/// What iTerm2 has once, for every profile.
fn iterm_app(found: &mut Found, all: &Dictionary) {
    let at = "iTerm2";
    for (name, value) in all {
        match name.as_str() {
            "New Bookmarks" | "Default Bookmark Guid" | "LoadPrefsFromCustomFolder" => {}
            "CopySelection" => found.set(at, name, "copyOnSelect", flag(value).map(Json::from)),
            "FocusFollowsMouse" => {
                found.set(at, name, "focusFollowsMouse", flag(value).map(Json::from));
            }
            "GlobalKeyMap" => iterm_keys(found, at, value),
            _ if guards(name) => found.left(at, name, GUARD),
            _ => found.left(at, name, NOT_TAKEN),
        }
    }
}

fn iterm_profile(found: &mut Found, all: &Dictionary, main: bool) {
    let text = |key: &str| all.get(key).and_then(Value::as_string).unwrap_or_default();
    let mut profile = Profile {
        name: match plain(text("Name")) {
            name if name.trim().is_empty() => "Without a name".into(),
            name => name,
        },
        main,
        opens: true,
        ..Profile::default()
    };
    let at = format!("Profile {}", profile.name);
    let at = at.as_str();
    for (name, value) in all {
        let field = match name.as_str() {
            "Name" | "Guid" => continue,
            "Normal Font" => {
                let read = value.as_string().and_then(font_and_size);
                match read {
                    Some((family, size)) => {
                        if main {
                            found.set(at, name, "fontFamily", Some(json!(family)));
                            found.set(at, name, "fontSize", Some(json!(size)));
                        }
                        profile.font_family = Some(family);
                        profile.font_size = Some(size);
                    }
                    None => found.left(at, name, NOT_READ),
                }
                continue;
            }
            "Vertical Spacing" => ("lineHeight", number(value).map(Json::from)),
            "Cursor Type" => (
                "cursorStyle",
                int(value).and_then(|i| {
                    let styles = ["underline", "bar", "block"];
                    styles.get(usize::try_from(i).ok()?).map(|s| json!(s))
                }),
            ),
            "Blinking Cursor" => ("cursorBlink", flag(value).map(Json::from)),
            "Visual Bell" => ("visualBell", flag(value).map(Json::from)),
            "Silence Bell" => ("audibleBell", flag(value).map(|silent| json!(!silent))),
            "ASCII Ligatures" => ("gridLigatures", flag(value).map(Json::from)),
            "Scrollback Lines" if all.get("Unlimited Scrollback").and_then(flag) == Some(true) => {
                found.left(
                    at,
                    name,
                    "The profile keeps everything, so it is not in force.",
                );
                continue;
            }
            "Scrollback Lines" => ("scrollback", int(value).map(Json::from)),
            "Unlimited Scrollback" if flag(value) == Some(true) => {
                ("scrollback", Some(json!(i64::from(u32::MAX))))
            }
            // The number of lines is in force, and its own line says what becomes of it.
            "Unlimited Scrollback" if all.contains_key("Scrollback Lines") => continue,
            "Unlimited Scrollback" => {
                found.left(at, name, NO_LINES);
                continue;
            }
            "Option Key Sends" => {
                // 0 types a character; 1 is Meta by the high bit and 2 is Escape first.
                let sends = |key: &str| match all.get(key).map(int) {
                    None | Some(Some(0)) => Some(false),
                    Some(Some(1 | 2)) => Some(true),
                    _ => None,
                };
                let both = sends(name).zip(sends("Right Option Key Sends"));
                let value = both.map(|(left, right)| match (left, right) {
                    (true, true) => json!("both"),
                    (true, false) => json!("left"),
                    (false, true) => json!("right"),
                    (false, false) => json!("none"),
                });
                ("optionAsMeta", value)
            }
            "Right Option Key Sends" if all.contains_key("Option Key Sends") => continue,
            "Keyboard Map" if main => {
                iterm_keys(found, at, value);
                continue;
            }
            "Keyboard Map" => {
                found.left(at, name, "Tervin's keys are the same in every pane.");
                continue;
            }
            "Custom Directory" => {
                match value.as_string() {
                    Some("Yes") => match folder(text("Working Directory")) {
                        Some(cwd) => profile.cwd = Some(cwd),
                        None => found.left(at, "Working Directory", NOT_READ),
                    },
                    Some("No") => {}
                    _ => found.left(at, name, "Settings, Appearance, New tabs has that choice."),
                }
                continue;
            }
            "Working Directory" if text("Custom Directory") == "Yes" => continue,
            "Custom Command" => {
                match value.as_string() {
                    // iTerm2 fills in `\(…)` and `$$…$$` itself; `command` refuses both.
                    Some("Yes") => profile.command = Some(command(text("Command"))),
                    Some("Custom Shell") => {
                        let mut read = command(text("Command"));
                        read.program = None;
                        read.args.clear();
                        read.why = Some(
                            "iTerm2 starts it as a login shell, and a terminal profile starts a program as it stands."
                                .into(),
                        );
                        profile.command = Some(read);
                    }
                    Some("No") | None => {}
                    _ => found.left(at, name, NOT_TAKEN),
                }
                continue;
            }
            "Command" if matches!(text("Custom Command"), "Yes" | "Custom Shell") => continue,
            "Command" | "Working Directory" => {
                // iTerm2 writes the last text here also for a profile that does not use it.
                if value.as_string() != Some("") {
                    found.left(at, name, "The profile does not use it.");
                }
                continue;
            }
            "Initial Text" => {
                if value.as_string() != Some("") {
                    let why = "iTerm2 types it at every start, and Tervin types nothing by itself.";
                    found.left(at, name, why);
                }
                continue;
            }
            "Triggers"
            | "Smart Selection Rules"
            | "Semantic History"
            | "Badge Text"
            | "Answerback String"
            | "Touch Bar Map"
            | "Idle Code"
            | "SSH"
            | "Bindings" => {
                found.left(at, name, RUNS);
                continue;
            }
            _ if colour_key(name) => continue,
            _ if guards(name) => {
                found.left(at, name, GUARD);
                continue;
            }
            _ => {
                found.left(at, name, NOT_TAKEN);
                continue;
            }
        };
        if main {
            found.set(at, name, field.0, field.1);
            let meta = |key: &str| all.get(key).and_then(int) == Some(1);
            if name == "Option Key Sends" && (meta(name) || meta("Right Option Key Sends")) {
                if let Some(row) = found.settings.last_mut().filter(|s| s.name == *name) {
                    row.note = "iTerm2 sets the high bit of the character here. Tervin sends Escape before it.".into();
                }
            }
        } else {
            found.left(at, name, ALL_PANES);
        }
    }
    profile.colours = iterm_colours(found, all, at);
    found.profile(profile);
}

/// `MesloLGS-NF-Regular 13`, with whatever iTerm2 adds after the size.
fn font_and_size(text: &str) -> Option<(String, f64)> {
    let mut words: Vec<&str> = text.split(' ').collect();
    loop {
        let size: f64 = match words.pop()?.parse() {
            Ok(size) => size,
            Err(_) => continue,
        };
        if size.is_finite() && size > 0.0 {
            return Some((font(&words.join(" "))?, size));
        }
    }
}

const MODES: [&str; 2] = [" (Light)", " (Dark)"];

fn colour_key(key: &str) -> bool {
    MODES
        .iter()
        .find_map(|m| key.strip_suffix(m))
        .unwrap_or(key)
        .ends_with(" Color")
}

fn iterm_colours(found: &mut Found, all: &Dictionary, at: &str) -> Option<Colours> {
    let separate = all
        .get("Use Separate Colors for Light and Dark Mode")
        .and_then(flag)
        .unwrap_or(false);
    let mut colours = Colours::default();
    for (key, value) in all.iter().filter(|(k, _)| colour_key(k)) {
        let mode = MODES.iter().find(|m| key.ends_with(**m)).copied();
        let base = key.strip_suffix(mode.unwrap_or_default()).unwrap_or(key);
        let used = if separate {
            mode == Some(MODES[1])
                || mode.is_none() && !all.contains_key(&format!("{key}{}", MODES[1]))
        } else {
            mode.is_none()
        };
        if !used {
            let why = if separate {
                "Tervin has one palette for light and dark, and the dark one is read."
            } else {
                "The profile does not use it."
            };
            found.left(at, key, why);
            continue;
        }
        let ansi = base
            .strip_prefix("Ansi ")
            .and_then(|rest| rest.strip_suffix(" Color")?.parse::<usize>().ok())
            .filter(|n| *n < 16);
        let slot = match (ansi, base) {
            (Some(n), _) => &mut colours.ansi[n],
            (_, "Foreground Color") => &mut colours.foreground,
            (_, "Cursor Color") => &mut colours.cursor,
            (_, "Background Color") => &mut colours.background,
            _ => {
                found.left(at, key, THEMES);
                continue;
            }
        };
        let read = value.as_dictionary().and_then(|parts| {
            let part = |name: &str| {
                let value = parts.get(&format!("{name} Component"))?;
                value
                    .as_real()
                    .or_else(|| value.as_signed_integer().map(|i| i as f64))
            };
            hex([part("Red")?, part("Green")?, part("Blue")?])
        });
        *slot = read;
        if slot.is_none() {
            found.left(at, key, NOT_READ);
        } else {
            // One that names no space is Calibrated to iTerm2.
            let space = value
                .as_dictionary()
                .and_then(|p| p.get("Color Space")?.as_string());
            colours.other_space |= space != Some("sRGB");
            if ansi.is_none() {
                found.left(at, key, THEMES);
            }
        }
    }
    colours.ansi.iter().any(Option::is_some).then_some(colours)
}

/// iTerm2's `KEY_ACTION`, in its order, with its own words for each.
const ITERM_ACTIONS: &[(&str, Result<Act, &str>)] = &[
    ("Next tab", Ok(("tab.next", ""))),
    ("Next window", Err(NO_ACTION)),
    ("Previous tab", Ok(("tab.prev", ""))),
    ("Previous window", Err(NO_ACTION)),
    ("Scroll to end", Err(NO_ACTION)),
    ("Scroll to top", Err(NO_ACTION)),
    ("Scroll one line down", Err(NO_ACTION)),
    ("Scroll one line up", Err(NO_ACTION)),
    ("Scroll one page down", Err(NO_ACTION)),
    ("Scroll one page up", Err(NO_ACTION)),
    ("Send escape sequence", Err(TYPES)),
    ("Send hex codes", Err(TYPES)),
    ("Send text", Err(TYPES)),
    ("Ignore", Err("Tervin has no action that does nothing.")),
    ("Instant replay forward", Err(NO_ACTION)),
    ("Instant replay", Err(NO_ACTION)),
    ("Send ^H Backspace", Err(TYPES)),
    ("Send ^? Backspace", Err(TYPES)),
    ("Select pane on the left", Ok(("pane.focus.left", ""))),
    ("Select pane on the right", Ok(("pane.focus.right", ""))),
    ("Select pane above", Ok(("pane.focus.up", ""))),
    ("Select pane below", Ok(("pane.focus.down", ""))),
    ("Do not remap modifiers", Err(NO_ACTION)),
    ("Toggle full screen", Err(NO_ACTION)),
    ("Remap modifiers here only", Err(NO_ACTION)),
    ("Select a menu item", Err("Tervin's menu is another one.")),
    ("New window with a profile", Ok(("window.new", OWN_DEFAULT))),
    ("New tab with a profile", Ok(("tab.new", OWN_DEFAULT))),
    (
        "Split horizontally with a profile",
        Ok(("pane.split.down", OWN_DEFAULT)),
    ),
    (
        "Split vertically with a profile",
        Ok(("pane.split.right", OWN_DEFAULT)),
    ),
    ("Next pane", Ok(("pane.focus.next", ""))),
    ("Previous pane", Ok(("pane.focus.prev", ""))),
    ("Cycle tabs forward", Ok(("tab.cycle.next", CYCLE))),
    ("Move tab left", Ok(("tab.move.prev", ""))),
    ("Move tab right", Ok(("tab.move.next", ""))),
    ("Run a coprocess", Err(RUNS)),
    ("Find a regular expression", Err(NO_ACTION)),
    ("Change profile", Err(NO_ACTION)),
    ("Send text with vim characters", Err(TYPES)),
    ("Cycle tabs backward", Ok(("tab.cycle.prev", CYCLE))),
];

const CYCLE: &str =
    "iTerm2 goes to the tab used last. Tervin does unless its own setting says tabs in order.";
const OWN_DEFAULT: &str = "Tervin opens its own default and not the profile this key names.";

/// The ones after those that Tervin has or refuses for a reason of their own.
fn iterm_action(number: i64) -> (String, Result<Act, &'static str>) {
    if let Some((name, action)) = usize::try_from(number)
        .ok()
        .and_then(|n| ITERM_ACTIONS.get(n))
    {
        return ((*name).into(), *action);
    }
    let (name, action) = match number {
        41 | 42 | 70 => ("Paste", Err(TYPES)),
        59 => ("Toggle mouse reporting", Ok(("terminal.mouse", ""))),
        60 => ("Run a script function", Err(RUNS)),
        63 | 65 | 69 | 76 => ("Send text", Err(TYPES)),
        66 => (
            "Several actions",
            Err("Tervin takes one action for a key from iTerm2."),
        ),
        73 => ("Copy mode", Ok(("scrollback.vi", "Its keys are vi's."))),
        75 => ("Change a setting", Err(NO_ACTION)),
        _ => return (format!("Action {number}"), Err(NO_ACTION)),
    };
    (name.into(), action)
}

fn iterm_keys(found: &mut Found, at: &str, map: &Value) {
    let Some(map) = map.as_dictionary() else {
        return found.left(at, "Keys", NOT_READ);
    };
    for (stroke, binding) in map {
        let number = binding
            .as_dictionary()
            .and_then(|b| int(b.get("Action")?))
            .unwrap_or(-1);
        let (name, action) = iterm_action(number);
        found.key(at, &name, iterm_chord(stroke), action);
    }
}

/// `0xf702-0x320000`, a character and AppKit's modifier flags, with a key code after them or not.
fn iterm_chord(stroke: &str) -> Option<String> {
    let mut parts = stroke.split('-').map(|part| {
        let digits = part.strip_prefix("0x")?;
        u32::from_str_radix(digits, 16).ok()
    });
    let (character, flags) = (parts.next()??, parts.next()??);
    const SHIFT: u32 = 1 << 17;
    const CTRL: u32 = 1 << 18;
    const ALT: u32 = 1 << 19;
    const COMMAND: u32 = 1 << 20;
    const PAD: u32 = 1 << 21;
    const FUNCTION: u32 = 1 << 23;
    // The low half is about the device. Any other flag is a key Tervin does not tell apart.
    if flags & 0xffff_0000 & !(SHIFT | CTRL | ALT | COMMAND | PAD | FUNCTION) != 0 {
        return None;
    }
    let named = match character {
        0xf700 => "up".into(),
        0xf701 => "down".into(),
        0xf702 => "left".into(),
        0xf703 => "right".into(),
        // Arrows carry the number pad's flag too. Anything else with it is on the pad.
        _ if flags & PAD != 0 => return None,
        0xf704..=0xf71b => format!("f{}", character - 0xf703),
        0xf727 => "insert".into(),
        0xf728 => "delete".into(),
        0xf729 => "home".into(),
        0xf72b => "end".into(),
        0xf72c => "pageup".into(),
        0xf72d => "pagedown".into(),
        0x7f => "backspace".into(),
        0x09 | 0x19 => "tab".into(),
        0x03 | 0x0d => "enter".into(),
        0x1b => "escape".into(),
        _ => key_of(char::from_u32(character)?)?,
    };
    let held = |flag| flags & flag != 0;
    Some(chord(
        [held(COMMAND), held(CTRL), held(ALT), held(SHIFT)],
        &named,
    ))
}

/// The key a character is on, on a US keyboard, as `parseChord` names it.
fn key_of(c: char) -> Option<String> {
    const SHIFTED: &str = "!@#$%^&*()_+{}|:\"<>?~";
    const PLAIN: &str = "1234567890-=[]\\;',./`";
    let c = match SHIFTED.find(c) {
        Some(at) => char::from(PLAIN.as_bytes()[at]),
        None => c.to_ascii_lowercase(),
    };
    match c {
        ' ' => Some("space".into()),
        c if c.is_ascii_graphic() => Some(c.into()),
        _ => None,
    }
}

/// Command, Control, Option and Shift, in the order `keymap.ts` writes them.
fn chord(held: [bool; 4], key: &str) -> String {
    let names = ["mod", "ctrl", "alt", "shift"];
    let mut parts: Vec<&str> = names
        .iter()
        .zip(held)
        .filter_map(|(name, held)| held.then_some(*name))
        .collect();
    parts.push(key);
    parts.join("+")
}

// ------------------------------------------------------------------ Terminal

const TERMINAL_ANSI: [&str; 16] = [
    "ANSIBlackColor",
    "ANSIRedColor",
    "ANSIGreenColor",
    "ANSIYellowColor",
    "ANSIBlueColor",
    "ANSIMagentaColor",
    "ANSICyanColor",
    "ANSIWhiteColor",
    "ANSIBrightBlackColor",
    "ANSIBrightRedColor",
    "ANSIBrightGreenColor",
    "ANSIBrightYellowColor",
    "ANSIBrightBlueColor",
    "ANSIBrightMagentaColor",
    "ANSIBrightCyanColor",
    "ANSIBrightWhiteColor",
];

fn terminal(found: &mut Found, all: &Dictionary) -> Result<(), String> {
    if all.get("type").and_then(Value::as_string) == Some("Window Settings") {
        // One exported `.terminal` file.
        let name = all.get("name").and_then(Value::as_string);
        terminal_profile(found, name.unwrap_or("Terminal"), all, true);
        return Ok(());
    }
    let Some(profiles) = all.get("Window Settings").and_then(Value::as_dictionary) else {
        return Err(not_theirs(App::Terminal));
    };
    let named = all
        .get("Default Window Settings")
        .and_then(Value::as_string)
        .unwrap_or_default();
    let main = if profiles.contains_key(named) {
        Some(named)
    } else {
        profiles.keys().next().map(String::as_str)
    };
    for name in all.keys() {
        match name.as_str() {
            "Window Settings" | "Default Window Settings" => {}
            _ if guards(name) => found.left("Terminal", name, GUARD),
            _ => found.left("Terminal", name, NOT_TAKEN),
        }
    }
    for wanted in [true, false] {
        for (name, value) in profiles {
            if (main == Some(name)) != wanted {
                continue;
            }
            match value.as_dictionary() {
                Some(all) => terminal_profile(found, name, all, wanted),
                None => found.left("Terminal", name, NOT_READ),
            }
        }
    }
    Ok(())
}

fn terminal_profile(found: &mut Found, name: &str, all: &Dictionary, main: bool) {
    let mut profile = Profile {
        name: plain(name),
        main,
        opens: true,
        ..Profile::default()
    };
    let at = format!("Profile {}", profile.name);
    let at = at.as_str();
    let mut colours = Colours::default();
    for (name, value) in all {
        let field = match name.as_str() {
            "name" | "type" | "ProfileCurrentVersion" => continue,
            "Font" => {
                match value.as_data().and_then(archived_font) {
                    Some((family, size)) => {
                        if main {
                            found.set(at, name, "fontFamily", Some(json!(family)));
                            found.set(at, name, "fontSize", Some(json!(size)));
                        }
                        profile.font_family = Some(family);
                        profile.font_size = Some(size);
                    }
                    None => found.left(at, name, NOT_READ),
                }
                continue;
            }
            "FontHeightSpacing" => ("lineHeight", number(value).map(Json::from)),
            "CursorType" => (
                "cursorStyle",
                int(value).and_then(|i| {
                    let styles = ["block", "underline", "bar"];
                    styles.get(usize::try_from(i).ok()?).map(|s| json!(s))
                }),
            ),
            "CursorBlink" => ("cursorBlink", flag(value).map(Json::from)),
            "Bell" => ("audibleBell", flag(value).map(Json::from)),
            "VisualBell" => ("visualBell", flag(value).map(Json::from)),
            "useOptionAsMetaKey" => (
                "optionAsMeta",
                flag(value).map(|meta| json!(if meta { "both" } else { "none" })),
            ),
            "ScrollbackLines" if all.get("ShouldLimitScrollback").and_then(flag) == Some(false) => {
                found.left(
                    at,
                    name,
                    "The profile keeps everything, so it is not in force.",
                );
                continue;
            }
            "ScrollbackLines" => ("scrollback", int(value).map(Json::from)),
            "ShouldLimitScrollback" if flag(value) == Some(false) => {
                ("scrollback", Some(json!(i64::from(u32::MAX))))
            }
            "ShouldLimitScrollback" if all.contains_key("ScrollbackLines") => continue,
            "ShouldLimitScrollback" => {
                found.left(at, name, NO_LINES);
                continue;
            }
            "CommandString" => {
                let line = value.as_string().unwrap_or_default();
                if !line.is_empty() {
                    let mut read = command(line);
                    if all.get("RunCommandAsShell").and_then(flag) != Some(true) {
                        // Starting it as the pane's program would end the pane where Terminal
                        // leaves a shell behind it.
                        read.program = None;
                        read.args.clear();
                        read.why = Some(
                            "Terminal runs it inside your shell, and Tervin runs nothing there by itself."
                                .into(),
                        );
                    }
                    profile.command = Some(read);
                }
                continue;
            }
            "RunCommandAsShell" if all.contains_key("CommandString") => continue,
            "keyMapBoundKeys" => {
                found.left(at, name, "Terminal's keys send text to the terminal, and Tervin takes no such key from a file.");
                continue;
            }
            _ if name.ends_with("Color") => {
                let slot = match name.as_str() {
                    "TextColor" => Some(&mut colours.foreground),
                    "CursorColor" => Some(&mut colours.cursor),
                    "BackgroundColor" => Some(&mut colours.background),
                    _ => TERMINAL_ANSI
                        .iter()
                        .position(|n| n == name)
                        .map(|n| &mut colours.ansi[n]),
                };
                let palette = TERMINAL_ANSI.contains(&name.as_str());
                let why = match (slot, value.as_data().and_then(archived_colour)) {
                    (Some(slot), Some(read)) => {
                        *slot = Some(read);
                        (!palette).then_some(THEMES)
                    }
                    (Some(_), None) => Some(NOT_READ),
                    (None, _) => Some(THEMES),
                };
                if let Some(why) = why {
                    found.left(at, name, why);
                }
                continue;
            }
            _ if guards(name) => {
                found.left(at, name, GUARD);
                continue;
            }
            _ => {
                found.left(at, name, NOT_TAKEN);
                continue;
            }
        };
        if main {
            found.set(at, name, field.0, field.1);
        } else {
            found.left(at, name, ALL_PANES);
        }
    }
    // An archived colour names AppKit's calibrated or device space and never sRGB.
    colours.other_space = true;
    if colours.ansi.iter().any(Option::is_some) {
        profile.colours = Some(colours);
    }
    found.profile(profile);
}

/// The root of a keyed archive, and every object in it, which refer to each other by number.
fn archive(data: &[u8]) -> Option<(Dictionary, Vec<Value>)> {
    let mut all = tame(data)?.into_dictionary()?;
    let objects = all.remove("$objects")?.into_array()?;
    let root = int(all.get("$top")?.as_dictionary()?.get("root")?)?;
    let root = objects.get(usize::try_from(root).ok()?)?.as_dictionary()?;
    Some((root.clone(), objects))
}

fn archived_font(data: &[u8]) -> Option<(String, f64)> {
    let (root, objects) = archive(data)?;
    let name = usize::try_from(int(root.get("NSName")?)?).ok()?;
    let size = number(root.get("NSSize")?)?;
    Some((font(objects.get(name)?.as_string()?)?, size))
}

/// `NSRGB` and `NSWhite` are the numbers as text, ending in a NUL.
fn archived_colour(data: &[u8]) -> Option<String> {
    let (root, _) = archive(data)?;
    let numbers = |key: &str| -> Option<Vec<f64>> {
        let text = std::str::from_utf8(root.get(key)?.as_data()?).ok()?;
        text.trim_end_matches('\0')
            .split_whitespace()
            .map(|n| n.parse().ok())
            .collect()
    };
    match int(root.get("NSColorSpace")?)? {
        1 | 2 => match numbers("NSRGB")?[..] {
            [r, g, b] | [r, g, b, _] => hex([r, g, b]),
            _ => None,
        },
        3 | 4 => numbers("NSWhite")?.first().and_then(|w| hex([*w; 3])),
        _ => None,
    }
}

// ------------------------------------------------------------------ Alacritty

fn alacritty(found: &mut Found, path: &Path, places: &Places) -> Result<(), String> {
    if path.extension().is_some_and(|e| e == "yml" || e == "yaml") {
        return Err(
            "it is Alacritty's older YAML form, which Tervin does not read. Alacritty turns it \
             into a TOML file with `alacritty migrate`"
                .into(),
        );
    }
    let parent = |p: &Path| p.parent().map(Path::to_path_buf);
    let mut reader = Imports {
        // The folder it is in, and the one its file is in when it is a link into dotfiles.
        within: [
            parent(path).and_then(|p| p.canonicalize().ok()),
            path.canonicalize().ok().and_then(|p| parent(&p)),
        ]
        .into_iter()
        .flatten()
        .collect(),
        home: &places.home,
        seen: HashSet::new(),
    };
    let all = reader.read(found, path, 0)?;
    let mut leaves = Vec::new();
    flatten("", &all, &mut leaves);
    alacritty_values(found, &leaves);
    Ok(())
}

/// What an `alacritty.toml` has at its top, the older names among them.
const ALACRITTY_TABLES: [&str; 19] = [
    "general",
    "import",
    "font",
    "colors",
    "window",
    "cursor",
    "scrolling",
    "selection",
    "bell",
    "terminal",
    "shell",
    "keyboard",
    "mouse",
    "hints",
    "env",
    "working_directory",
    "debug",
    "ipc_socket",
    "live_config_reload",
];

struct Imports<'a> {
    within: Vec<PathBuf>,
    home: &'a Path,
    seen: HashSet<PathBuf>,
}

impl Imports<'_> {
    /// A file with what it imports laid under it, as Alacritty does.
    fn read(
        &mut self,
        found: &mut Found,
        path: &Path,
        depth: usize,
    ) -> Result<toml::Table, String> {
        let real = path
            .canonicalize()
            .map_err(|e| format!("it could not be opened: {e}"))?;
        self.seen.insert(real.clone());
        let bytes = bytes_of(&real, MAX_TOML)?;
        let text = String::from_utf8(bytes).map_err(|_| "it is not a text file")?;
        // The parser's own sentence can repeat the line, so only its number is said.
        let mut table: toml::Table = toml::from_str(&text).map_err(|e| {
            let at = e.span().map_or(0, |s| s.start).min(text.len());
            let line = text.as_bytes()[..at]
                .iter()
                .filter(|b| **b == b'\n')
                .count()
                + 1;
            format!("line {line} is not TOML Tervin can read")
        })?;
        // Before anything it names is opened.
        let known = |k: &String| ALACRITTY_TABLES.contains(&k.as_str());
        if !table.is_empty() && !table.keys().any(known) {
            return Err(not_theirs(App::Alacritty));
        }
        found.files.push(FoundFile {
            path: tervin_core::paths::abbreviate(path),
            problem: None,
        });
        let list = table.remove("import").or_else(|| {
            table
                .get_mut("general")
                .and_then(toml::Value::as_table_mut)
                .and_then(|g| g.remove("import"))
        });
        let mut under = toml::Table::new();
        let named = list.as_ref().map(toml::Value::as_array);
        if named == Some(None) {
            found.left("Alacritty", "import", NOT_READ);
        }
        for named in named.flatten().into_iter().flatten() {
            let Some(named) = named.as_str() else {
                found.left("Alacritty", "import", NOT_READ);
                continue;
            };
            let file = match named.strip_prefix("~/") {
                Some(rest) => self.home.join(rest),
                None => path.parent().unwrap_or(Path::new("/")).join(named),
            };
            match self.import(found, &file, depth) {
                Ok(table) => merge(&mut under, table),
                Err(why) => found.left("Files it imports", named, &why),
            }
        }
        merge(&mut under, table);
        Ok(under)
    }

    fn import(
        &mut self,
        found: &mut Found,
        file: &Path,
        depth: usize,
    ) -> Result<toml::Table, String> {
        if depth == MAX_IMPORT_DEPTH || self.seen.len() >= MAX_FILES {
            return Err(format!(
                "Not read: Tervin follows {MAX_IMPORT_DEPTH} levels and {MAX_FILES} files."
            ));
        }
        let real = file
            .canonicalize()
            .map_err(|_| "Not read: that file could not be found.")?;
        if !self.within.iter().any(|folder| real.starts_with(folder)) {
            return Err(
                "Not read: it is outside the folder of the config. Choose that file by itself."
                    .into(),
            );
        }
        if self.seen.contains(&real) {
            return Err("Not read again: it has been read already.".into());
        }
        self.read(found, file, depth + 1)
            .map_err(|why| format!("Not read: {why}."))
    }
}

/// Alacritty's own merge: tables by key, lists end to end, and anything else replaced.
fn merge(into: &mut toml::Table, from: toml::Table) {
    use toml::Value::{Array, Table};
    for (key, value) in from {
        match (into.get_mut(&key), value) {
            (Some(Table(old)), Table(new)) => merge(old, new),
            (Some(Array(old)), Array(new)) => old.extend(new),
            (_, value) => {
                into.insert(key, value);
            }
        }
    }
}

fn flatten<'a>(under: &str, table: &'a toml::Table, out: &mut Vec<(String, &'a toml::Value)>) {
    for (key, value) in table {
        let name = if under.is_empty() {
            key.clone()
        } else {
            format!("{under}.{key}")
        };
        match value {
            toml::Value::Table(inner) => flatten(&name, inner, out),
            _ => out.push((name, value)),
        }
    }
}

const ALACRITTY_ANSI: [&str; 8] = [
    "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
];

fn alacritty_values(found: &mut Found, leaves: &[(String, &toml::Value)]) {
    let at = "Alacritty";
    let mut profile = Profile {
        name: at.into(),
        main: true,
        opens: true,
        ..Profile::default()
    };
    let mut colours = Colours::default();
    let mut shell: BTreeMap<&str, &toml::Value> = BTreeMap::new();
    // Alacritty takes the newer setting whole and looks at the older one only without it.
    let newer = leaves.iter().any(|(n, _)| n.starts_with("terminal.shell"));
    for (name, value) in leaves {
        let name = name.as_str();
        let text = value.as_str();
        let on = value.as_bool().map(Json::from);
        let float = || value.as_float().or(value.as_integer().map(|i| i as f64));
        match name {
            "font.normal.family" => match text.and_then(font) {
                Some(family) => {
                    found.set(at, name, "fontFamily", Some(json!(family)));
                    profile.font_family = Some(family);
                }
                None => found.left(at, name, NOT_READ),
            },
            "font.size" => {
                profile.font_size = float();
                found.set(at, name, "fontSize", float().map(Json::from));
            }
            "cursor.style" | "cursor.style.shape" => {
                let shape = text.map(str::to_ascii_lowercase);
                let shape = shape.map(|s| if s == "beam" { "bar".into() } else { s });
                found.set(at, name, "cursorStyle", shape.map(Json::from));
            }
            "cursor.style.blinking" => {
                let blinks = match text.map(str::to_ascii_lowercase).as_deref() {
                    Some("on" | "always") => Some(json!(true)),
                    Some("off" | "never") => Some(json!(false)),
                    _ => None,
                };
                found.set(at, name, "cursorBlink", blinks);
            }
            "scrolling.history" => {
                found.set(at, name, "scrollback", value.as_integer().map(Json::from));
            }
            "selection.save_to_clipboard" => found.set(at, name, "copyOnSelect", on),
            "window.padding.x" => {
                found.set(at, name, "terminalPaddingX", value.as_integer().map(Json::from));
            }
            "window.padding.y" => {
                found.set(at, name, "terminalPaddingY", value.as_integer().map(Json::from));
            }
            "window.option_as_alt" => {
                let side = match text.map(str::to_ascii_lowercase).as_deref() {
                    Some("both") => Some(json!("both")),
                    Some("onlyleft") => Some(json!("left")),
                    Some("onlyright") => Some(json!("right")),
                    Some("none") => Some(json!("none")),
                    _ => None,
                };
                found.set(at, name, "optionAsMeta", side);
            }
            "bell.duration" => {
                found.set(at, name, "visualBell", value.as_integer().map(|ms| json!(ms > 0)));
            }
            "shell" | "shell.program" | "shell.args" if newer => {
                found.left(at, name, "terminal.shell is in force in its place.");
            }
            "terminal.shell" | "shell" | "terminal.shell.program" | "shell.program" => {
                shell.insert("program", value);
            }
            "terminal.shell.args" | "shell.args" => {
                shell.insert("args", value);
            }
            "general.working_directory" | "working_directory" => match text {
                Some("None") => {}
                _ => match text.and_then(folder) {
                    Some(cwd) => profile.cwd = Some(cwd),
                    None => found.left(at, name, NOT_READ),
                },
            },
            "keyboard.bindings" => match value.as_array() {
                Some(list) => list.iter().for_each(|key| alacritty_key(found, key)),
                None => found.left(at, name, NOT_READ),
            },
            _ if name.starts_with("colors.") => {
                let parts: Vec<&str> = name.split('.').skip(1).collect();
                let slot = |c: &str| ALACRITTY_ANSI.iter().position(|a| *a == c);
                let (into, palette) = match parts[..] {
                    ["normal", c] => (slot(c).map(|n| &mut colours.ansi[n]), true),
                    ["bright", c] => (slot(c).map(|n| &mut colours.ansi[n + 8]), true),
                    ["primary", "foreground"] => (Some(&mut colours.foreground), false),
                    ["primary", "background"] => (Some(&mut colours.background), false),
                    ["cursor", "cursor"] => (Some(&mut colours.cursor), false),
                    _ => (None, false),
                };
                let why = match (into, text.and_then(alacritty_colour)) {
                    (Some(into), Some(read)) => {
                        *into = Some(read);
                        (!palette).then_some(THEMES)
                    }
                    (Some(_), None) if palette => Some(NOT_READ),
                    _ => Some(THEMES),
                };
                if let Some(why) = why {
                    found.left(at, name, why);
                }
            }
            _ if name.starts_with("env.") => found.left(
                at,
                name,
                "Its value is not shown, because it can be a secret. A terminal profile has variables of its own.",
            ),
            "hints.enabled" | "mouse.bindings" => found.left(at, name, RUNS),
            _ if guards(name) => found.left(at, name, GUARD),
            _ => found.left(at, name, NOT_TAKEN),
        }
    }
    if let Some(program) = shell.get("program") {
        let args: Option<Vec<String>> = match shell.get("args") {
            None => Some(Vec::new()),
            Some(list) => list
                .as_array()
                .and_then(|l| l.iter().map(|a| a.as_str().map(str::to_string)).collect()),
        };
        // Alacritty starts it as it stands, with no shell between, and so does a profile.
        match (program.as_str().filter(|p| !p.trim().is_empty()), args) {
            (Some(program), Some(args)) => {
                let words = std::iter::once(program).chain(args.iter().map(String::as_str));
                let line = shell_words::join(words);
                let whole = shows_whole(&line);
                profile.command = Some(Command {
                    shown: shown(&line),
                    program: whole.then(|| program.into()),
                    args: if whole { args } else { Vec::new() },
                    why: (!whole).then(|| NOT_WHOLE.into()),
                });
            }
            _ => found.left(at, "terminal.shell", NOT_READ),
        }
    } else if shell.contains_key("args") {
        found.left(at, "terminal.shell.args", "It names no program.");
    }
    if colours.ansi.iter().any(Option::is_some) {
        profile.colours = Some(colours);
    }
    found.profile(profile);
}

/// `#rrggbb` or `0xrrggbb`, the two forms Alacritty takes.
fn alacritty_colour(text: &str) -> Option<String> {
    let digits = text.strip_prefix('#').or_else(|| text.strip_prefix("0x"))?;
    (digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| format!("#{}", digits.to_ascii_lowercase()))
}

fn alacritty_key(found: &mut Found, binding: &toml::Value) {
    let at = "Alacritty";
    let text = |key: &str| binding.get(key).and_then(toml::Value::as_str);
    let keys = text("key").and_then(|key| alacritty_chord(key, text("mods").unwrap_or_default()));
    let (name, action) = match text("action") {
        _ if binding.get("chars").is_some() => ("Send text", Err(TYPES)),
        _ if binding.get("command").is_some() => ("Run a command", Err(RUNS)),
        None => ("Key", Err(NOT_READ)),
        Some(name) => (
            name,
            match name {
                "CreateNewWindow" | "SpawnNewInstance" => Ok(("window.new", "")),
                "CreateNewTab" => Ok(("tab.new", "")),
                "SelectNextTab" => Ok(("tab.next", "")),
                "SelectPreviousTab" => Ok(("tab.prev", "")),
                "SearchForward" => Ok(("search.open", "")),
                "IncreaseFontSize" => Ok(("terminal.zoomIn", "")),
                "DecreaseFontSize" => Ok(("terminal.zoomOut", "")),
                "ResetFontSize" => Ok(("terminal.zoomReset", "")),
                "ToggleViMode" => Ok(("scrollback.vi", "")),
                "Copy" | "CopySelection" => Err("Copy is macOS's own ⌘C in Tervin."),
                "Paste" | "PasteSelection" => Err(TYPES),
                "None" | "ReceiveChar" => Err("Tervin has no action that does nothing."),
                _ => Err(NO_ACTION),
            },
        ),
    };
    let action = match text("mode") {
        Some(mode) if !mode.trim().is_empty() && action.is_ok() => {
            Err("It works only in one of Alacritty's modes.")
        }
        _ => action,
    };
    found.key(at, name, keys, action);
}

fn alacritty_chord(key: &str, mods: &str) -> Option<String> {
    let mut held = [false; 4];
    for name in mods.split('|').map(str::trim) {
        match name.to_ascii_lowercase().as_str() {
            "" | "none" => {}
            "command" | "super" => held[0] = true,
            "control" => held[1] = true,
            "alt" | "option" => held[2] = true,
            "shift" => held[3] = true,
            _ => return None,
        }
    }
    let mut characters = key.chars();
    let named = match (characters.next(), characters.next()) {
        (Some(c), None) => key_of(c)?,
        _ => match key.to_ascii_lowercase().as_str() {
            "up" | "arrowup" => "up".into(),
            "down" | "arrowdown" => "down".into(),
            "left" | "arrowleft" => "left".into(),
            "right" | "arrowright" => "right".into(),
            "return" | "enter" => "enter".into(),
            "back" | "backspace" => "backspace".into(),
            name @ ("tab" | "escape" | "space" | "home" | "end" | "pageup" | "pagedown"
            | "insert" | "delete") => name.into(),
            "plus" | "equals" => "=".into(),
            "minus" => "-".into(),
            "comma" => ",".into(),
            "period" => ".".into(),
            "slash" => "/".into(),
            "backslash" => "\\".into(),
            "semicolon" => ";".into(),
            "apostrophe" => "'".into(),
            "grave" => "`".into(),
            "lbracket" => "[".into(),
            "rbracket" => "]".into(),
            name => {
                let digits = |prefix: &str| name.strip_prefix(prefix)?.parse::<u8>().ok();
                match (digits("key"), digits("f")) {
                    (Some(n @ 0..=9), _) => n.to_string(),
                    (_, Some(n @ 1..=24)) => format!("f{n}"),
                    _ => return None,
                }
            }
        },
    };
    Some(chord(held, &named))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn places(home: &Path) -> Places {
        Places {
            home: home.to_path_buf(),
            config: home.join(".config"),
        }
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn setting(found: &Found, field: &str) -> Option<Json> {
        let row = found.settings.iter().find(|s| s.field == field)?;
        Some(row.value.clone())
    }

    fn why<'a>(found: &'a Found, name: &str) -> &'a str {
        let left = |l: &&Left| l.names.iter().any(|n| n == name);
        &found
            .left
            .iter()
            .find(left)
            .unwrap_or_else(|| panic!("{name} is not named: {:?}", found.left))
            .why
    }

    fn xml(body: &str) -> String {
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\">{body}</plist>")
    }

    const RED: &str = "<dict><key>Color Space</key><string>sRGB</string><key>Red Component</key><real>1</real>\
        <key>Green Component</key><real>0.5</real><key>Blue Component</key><integer>0</integer></dict>";

    fn iterm_file() -> String {
        xml(&format!(
            "<dict><key>Default Bookmark Guid</key><string>B</string>\
             <key>CopySelection</key><true/><key>AllowClipboardAccess</key><true/>\
             <key>GlobalKeyMap</key><dict>\
               <key>0xf702-0x300000</key><dict><key>Action</key><integer>2</integer><key>Text</key><string></string></dict>\
               <key>0x44-0x120000-0x2</key><dict><key>Action</key><integer>28</integer><key>Text</key><string>guid</string></dict>\
               <key>0x6b-0x100000</key><dict><key>Action</key><integer>12</integer><key>Text</key><string>hunter2-key</string></dict>\
             </dict>\
             <key>New Bookmarks</key><array>\
               <dict><key>Name</key><string>Work</string><key>Guid</key><string>A</string>\
                 <key>Normal Font</key><string>Monaco 11</string><key>Cursor Type</key><integer>1</integer>\
                 <key>Custom Command</key><string>Yes</string><key>Command</key><string>ssh -p 22 build.example</string>\
                 <key>Custom Directory</key><string>Yes</string><key>Working Directory</key><string>/srv/work</string></dict>\
               <dict><key>Name</key><string>Default</string><key>Guid</key><string>B</string>\
                 <key>Normal Font</key><string>MesloLGS-NF-Regular 40</string><key>Cursor Type</key><integer>1</integer>\
                 <key>Silence Bell</key><true/><key>Unlimited Scrollback</key><true/><key>Scrollback Lines</key><integer>1000</integer>\
                 <key>Option Key Sends</key><integer>2</integer><key>Right Option Key Sends</key><integer>0</integer>\
                 <key>Badge Text</key><string>hunter2-badge</string><key>Initial Text</key><string>hunter2-text</string>\
                 <key>Custom Command</key><string>No</string><key>Command</key><string>hunter2-old</string>\
                 <key>Triggers</key><array><dict><key>parameter</key><string>hunter2-trigger</string></dict></array>\
                 <key>Ansi 1 Color</key>{RED}<key>Background Color</key>{RED}</dict>\
             </array></dict>"
        ))
    }

    /// A binary file, as macOS keeps it, made by macOS's own tool.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_binary_iterm2_file_is_read_and_nothing_it_would_type_or_run_comes_out_of_it() {
        let home = tempfile::tempdir().unwrap();
        let path = home
            .path()
            .join("Library/Preferences/com.googlecode.iterm2.plist");
        write(&path, &iterm_file());
        let done = std::process::Command::new("/usr/bin/plutil")
            .args(["-convert", "binary1"])
            .arg(&path)
            .status()
            .unwrap();
        assert!(done.success());
        let before = std::fs::read(&path).unwrap();
        assert!(before.starts_with(b"bplist00"));

        let found = read(App::Iterm2, None, &places(home.path()));
        assert_eq!(found.files[0].problem, None);
        // From the default profile, which is the second in the file.
        assert_eq!(
            setting(&found, "fontFamily"),
            Some(json!("MesloLGS-NF-Regular"))
        );
        assert_eq!(setting(&found, "fontSize"), Some(json!(32.0)));
        assert_eq!(
            found
                .settings
                .iter()
                .find(|s| s.field == "fontSize")
                .unwrap()
                .note,
            "Used as 32, the most Tervin allows."
        );
        assert_eq!(setting(&found, "cursorStyle"), Some(json!("bar")));
        assert_eq!(setting(&found, "audibleBell"), Some(json!(false)));
        assert_eq!(setting(&found, "scrollback"), Some(json!(100_000)));
        assert_eq!(setting(&found, "optionAsMeta"), Some(json!("left")));
        assert_eq!(setting(&found, "copyOnSelect"), Some(json!(true)));
        assert_eq!(why(&found, "AllowClipboardAccess"), GUARD);

        let mut keys: Vec<_> = found
            .keys
            .iter()
            .map(|k| (k.keys.as_str(), k.action))
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [("mod+left", "tab.prev"), ("mod+shift+d", "pane.split.down")]
        );
        assert_eq!(why(&found, "Send text on cmd+k"), TYPES);

        let default = &found.profiles[0];
        assert!(default.main && default.command.is_none());
        let colours = default.colours.as_ref().unwrap();
        assert_eq!(colours.ansi[1].as_deref(), Some("#ff8000"));
        assert_eq!(colours.ansi[0], None);
        let work = &found.profiles[1];
        assert_eq!(
            (work.name.as_str(), work.cwd.as_deref()),
            ("Work", Some("/srv/work"))
        );
        let command = work.command.as_ref().unwrap();
        assert_eq!(command.program.as_deref(), Some("ssh"));
        assert_eq!(command.args, ["-p", "22", "build.example"]);

        for name in ["Badge Text", "Initial Text", "Triggers", "Command"] {
            why(&found, name);
        }
        let answer = serde_json::to_string(&found).unwrap();
        assert!(!answer.contains("hunter2"), "{answer}");
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }

    #[test]
    fn iterm2s_own_folder_for_its_settings_is_named_and_not_followed() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("one.plist");
        let text = iterm_file().replacen(
            "<dict>",
            "<dict><key>LoadPrefsFromCustomFolder</key><true/><key>PrefsCustomFolder</key><string>/elsewhere</string>",
            1,
        );
        write(&path, &text);
        let found = read(App::Iterm2, Some(&path), &places(home.path()));
        assert_eq!(found.files.len(), 1);
        assert!(found.files[0]
            .problem
            .as_deref()
            .unwrap()
            .contains("Choose the file"));
        assert!(!found.settings.is_empty());
    }

    #[test]
    fn a_profile_exported_as_json_and_a_colour_scheme_are_read() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("profile.json");
        write(
            &path,
            r#"{"Profiles":[{"Name":"P","Guid":"g","Normal Font":"Menlo-Regular 12","Blinking Cursor":false}]}"#,
        );
        let found = read(App::Iterm2, Some(&path), &places(home.path()));
        assert_eq!(setting(&found, "cursorBlink"), Some(json!(false)));
        assert_eq!(found.profiles[0].font_size, Some(12.0));

        let path = home.path().join("Mine.itermcolors");
        write(
            &path,
            &xml(&format!("<dict><key>Ansi 0 Color</key>{RED}</dict>")),
        );
        let found = read(App::Iterm2, Some(&path), &places(home.path()));
        assert_eq!(found.profiles[0].name, "Mine");
        assert!(!found.profiles[0].opens && found.profiles[0].colours.is_some());
    }

    /// The archives are AppKit's own, made here, because their form is written down nowhere.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_font_and_colours_archived_by_appkit_are_read_from_a_terminal_profile() {
        let script = r#"ObjC.import('AppKit');
            const data = (o) => $.NSKeyedArchiver.archivedDataWithRootObject(o).base64EncodedStringWithOptions(0).js;
            JSON.stringify([
              data($.NSFont.fontWithNameSize('Menlo-Regular', 14)),
              data($.NSColor.colorWithCalibratedRedGreenBlueAlpha(1, 0.5, 0, 1)),
              data($.NSColor.colorWithDeviceWhiteAlpha(0.2, 1)),
            ]);"#;
        let out = std::process::Command::new("/usr/bin/osascript")
            .args(["-l", "JavaScript", "-e", script])
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        let [font, red, white]: [String; 3] = serde_json::from_slice(&out.stdout).unwrap();

        let home = tempfile::tempdir().unwrap();
        let path = home
            .path()
            .join("Library/Preferences/com.apple.Terminal.plist");
        let text = xml(&format!(
            "<dict><key>Default Window Settings</key><string>Mine</string><key>SecureKeyboardEntry</key><true/>\
             <key>Window Settings</key><dict><key>Mine</key><dict>\
               <key>Font</key><data>{font}</data><key>ANSIRedColor</key><data>{red}</data>\
               <key>ANSIBlackColor</key><data>{white}</data><key>ANSIBlueColor</key><data>AAAA</data>\
               <key>CursorType</key><integer>1</integer><key>useOptionAsMetaKey</key><true/>\
               <key>keyMapBoundKeys</key><dict><key>F704</key><string>hunter2</string></dict>\
               <key>CommandString</key><string>tmux attach</string></dict></dict></dict>"
        ));
        write(&path, &text);
        let found = read(App::Terminal, None, &places(home.path()));
        assert_eq!(found.files[0].problem, None);
        assert_eq!(setting(&found, "fontFamily"), Some(json!("Menlo-Regular")));
        assert_eq!(setting(&found, "fontSize"), Some(json!(14.0)));
        assert_eq!(setting(&found, "cursorStyle"), Some(json!("underline")));
        assert_eq!(setting(&found, "optionAsMeta"), Some(json!("both")));
        let mine = &found.profiles[0];
        let colours = mine.colours.as_ref().unwrap();
        assert_eq!(colours.ansi[1].as_deref(), Some("#ff8000"));
        assert_eq!(colours.ansi[0].as_deref(), Some("#333333"));
        assert_eq!(why(&found, "ANSIBlueColor"), NOT_READ);
        assert_eq!(why(&found, "SecureKeyboardEntry"), GUARD);
        // Terminal runs it in a shell it leaves behind, which a profile cannot do.
        let command = mine.command.as_ref().unwrap();
        assert!(
            command.shown == "tmux attach" && command.program.is_none() && command.why.is_some()
        );
        assert!(!serde_json::to_string(&found).unwrap().contains("hunter2"));

        // The same profile, exported.
        let one = text
            .split("<key>Mine</key>")
            .nth(1)
            .unwrap()
            .split("</dict></dict></dict>")
            .next()
            .unwrap()
            .replacen("<dict>", "<dict><key>type</key><string>Window Settings</string><key>name</key><string>Mine</string>", 1);
        let path = home.path().join("Mine.terminal");
        write(&path, &xml(&format!("{one}</dict>")));
        let found = read(App::Terminal, Some(&path), &places(home.path()));
        assert_eq!(setting(&found, "fontSize"), Some(json!(14.0)));
    }

    /// A binary property list of arrays: object `n` holds these others.
    fn arrays(objects: &[Vec<u16>]) -> Vec<u8> {
        let mut out = b"bplist00".to_vec();
        let mut offsets = Vec::new();
        for refs in objects {
            offsets.push(out.len() as u32);
            out.push(0xa0 | refs.len() as u8);
            for r in refs {
                out.extend(r.to_be_bytes());
            }
        }
        let table = out.len() as u64;
        for offset in &offsets {
            out.extend(offset.to_be_bytes());
        }
        out.extend([0, 0, 0, 0, 0, 0, 4, 2]);
        for n in [objects.len() as u64, 0, table] {
            out.extend(n.to_be_bytes());
        }
        out
    }

    #[test]
    fn a_small_list_that_unfolds_without_end_or_nests_past_the_stack_is_refused() {
        assert!(tame(&arrays(&[vec![1, 1], vec![]])).is_some());
        // Forty objects, each naming the next one twice, are a trillion values.
        let mut wide: Vec<Vec<u16>> = (1..30).map(|n| vec![n, n]).collect();
        wide.push(vec![]);
        assert!(tame(&arrays(&wide)).is_none());
        let mut deep: Vec<Vec<u16>> = (1..60_000).map(|n| vec![n]).collect();
        deep.push(vec![]);
        assert!(tame(&arrays(&deep)).is_none());
    }

    #[test]
    fn a_wrong_file_is_refused_and_nothing_of_it_is_repeated() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("secrets.txt");
        for (app, text) in [
            (
                App::Iterm2,
                xml("<dict><key>hunter2</key><string>hunter2</string></dict>"),
            ),
            (
                App::Terminal,
                xml("<dict><key>hunter2</key><string>hunter2</string></dict>"),
            ),
            (App::Alacritty, "hunter2 = \"hunter2\"\n".into()),
            (App::Alacritty, "[font]\nhunter2 hunter2\n".into()),
            (App::Iterm2, "-----BEGIN KEY hunter2".into()),
        ] {
            write(&path, &text);
            let answer =
                serde_json::to_string(&read(app, Some(&path), &places(home.path()))).unwrap();
            assert!(
                answer.contains("\"problem\":\"") && !answer.contains("hunter2"),
                "{answer}"
            );
        }
        assert!(read(App::Iterm2, None, &places(home.path()))
            .files
            .is_empty());
    }

    #[test]
    fn an_alacritty_config_is_read_with_the_files_it_imports_beside_it_and_no_others() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join(".config/alacritty");
        write(
            &folder.join("alacritty.toml"),
            r##"
            [general]
            import = ["themes/one.toml", "~/.ssh/config", "missing.toml"]
            working_directory = "~/src"
            [font]
            size = 15.5
            normal = { family = "Iosevka Term", style = "Regular" }
            [cursor]
            style = { shape = "Beam", blinking = "Always" }
            [window]
            padding = { x = 4, y = 90 }
            [terminal]
            osc52 = "CopyPaste"
            shell = { program = "/bin/zsh", args = ["-l"] }
            [env]
            TOKEN = "hunter2"
            [colors.bright]
            red = "0xFF0000"
            [[keyboard.bindings]]
            key = "D"
            mods = "Command|Shift"
            action = "CreateNewTab"
            [[keyboard.bindings]]
            key = "K"
            mods = "Command"
            chars = "hunter2"
            [[keyboard.bindings]]
            key = "Space"
            mods = "Command"
            mode = "Vi"
            action = "ToggleViMode"
            "##,
        );
        // A circle ends at its second mention.
        write(
            &folder.join("themes/one.toml"),
            "import = [\"../alacritty.toml\"]\n[font]\nsize = 9\n[colors.normal]\nblack = \"#010203\"\n",
        );
        write(&home.path().join(".ssh/config"), "hunter2");
        let found = read(App::Alacritty, None, &places(home.path()));
        assert_eq!(found.files.len(), 2, "{:?}", found.files);
        assert!(found.files.iter().all(|f| f.problem.is_none()));
        // The config's own value stands over the one it imports.
        assert_eq!(setting(&found, "fontSize"), Some(json!(15.5)));
        assert_eq!(setting(&found, "fontFamily"), Some(json!("Iosevka Term")));
        assert_eq!(setting(&found, "cursorStyle"), Some(json!("bar")));
        assert_eq!(setting(&found, "cursorBlink"), Some(json!(true)));
        assert_eq!(setting(&found, "terminalPaddingY"), Some(json!(40)));
        assert!(why(&found, "~/.ssh/config").contains("outside the folder"));
        assert!(why(&found, "missing.toml").contains("could not be found"));
        assert!(why(&found, "../alacritty.toml").contains("already"));
        assert_eq!(why(&found, "terminal.osc52"), GUARD);
        assert!(why(&found, "env.TOKEN").contains("secret"));
        assert_eq!(why(&found, "Send text on cmd+k"), TYPES);
        assert!(why(&found, "ToggleViMode on cmd+space").contains("modes"));
        assert_eq!(found.keys.len(), 1);
        assert_eq!(
            (found.keys[0].keys.as_str(), found.keys[0].action),
            ("mod+shift+d", "tab.new")
        );
        let profile = &found.profiles[0];
        assert_eq!(profile.cwd.as_deref(), Some("~/src"));
        assert_eq!(profile.command.as_ref().unwrap().args, ["-l"]);
        let colours = profile.colours.as_ref().unwrap();
        assert_eq!(colours.ansi[0].as_deref(), Some("#010203"));
        assert_eq!(colours.ansi[9].as_deref(), Some("#ff0000"));
        assert!(!serde_json::to_string(&found).unwrap().contains("hunter2"));
    }

    #[test]
    fn a_command_that_cannot_be_shown_whole_is_not_taken() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("a.toml");
        for arg in [
            "a\\u202Eb".to_string(),
            "a\\nb".into(),
            "x".repeat(MAX_COMMAND),
        ] {
            write(
                &path,
                &format!("[terminal.shell]\nprogram = \"zsh\"\nargs = [\"{arg}\"]\n"),
            );
            let found = read(App::Alacritty, Some(&path), &places(home.path()));
            let read = found.profiles[0].command.as_ref().unwrap();
            assert!(read.program.is_none() && read.args.is_empty() && read.why.is_some());
        }
    }

    #[test]
    fn alacrittys_newer_shell_stands_whole_and_a_setting_that_cannot_be_read_is_named() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("a.toml");
        write(
            &path,
            "import = \"x\"\nshell = { program = \"/bin/bash\", args = [\"-l\"] }\n\
             [terminal]\nshell = \"/bin/zsh\"\n[keyboard]\nbindings = \"x\"\n",
        );
        let found = read(App::Alacritty, Some(&path), &places(home.path()));
        assert_eq!(
            found.profiles[0].command.as_ref().unwrap().shown,
            "/bin/zsh"
        );
        assert!(why(&found, "shell.args").contains("terminal.shell"));
        assert_eq!(why(&found, "import"), NOT_READ);
        assert_eq!(why(&found, "keyboard.bindings"), NOT_READ);
    }

    #[test]
    fn what_iterm2_does_otherwise_is_said() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("p.json");
        write(
            &path,
            r#"{"Profiles":[{"Name":"P","Guid":"g","Option Key Sends":1,"Unlimited Scrollback":false,
               "Custom Command":"Custom Shell","Command":"/bin/zsh"}, 3]}"#,
        );
        let found = read(App::Iterm2, Some(&path), &places(home.path()));
        assert!(found.settings[0].note.contains("Escape"));
        assert!(found.profiles[0]
            .command
            .as_ref()
            .unwrap()
            .program
            .is_none());
        assert_eq!(why(&found, "Unlimited Scrollback"), NO_LINES);
        assert_eq!(why(&found, "A profile"), NOT_READ);
    }

    #[test]
    fn the_older_yaml_form_is_named_as_not_read() {
        let home = tempfile::tempdir().unwrap();
        write(&home.path().join(".alacritty.yml"), "font:\n  size: 12\n");
        let found = read(App::Alacritty, None, &places(home.path()));
        assert!(found.files[0]
            .problem
            .as_deref()
            .unwrap()
            .contains("alacritty migrate"));
    }

    #[test]
    fn a_font_that_could_close_the_stylesheet_and_a_command_for_a_shell_are_not_taken() {
        for name in ["x\"; } body {", "x}", "a\\b", "\u{202e}x", ""] {
            assert_eq!(font(name), None, "{name}");
        }
        for line in [
            "rm -rf $HOME",
            "a | b",
            "\\(user.x)",
            "a; b",
            "'open",
            "a\u{202e}b",
        ] {
            let read = command(line);
            assert!(read.program.is_none() && read.why.is_some(), "{line}");
        }
        assert!(offered("clipboardWrites", &json!("ask")).is_err());
        assert!(offered("cursorStyle", &json!("blob")).is_err());
    }

    #[test]
    fn iterm2s_keys_become_chords_and_ones_tervin_cannot_name_do_not() {
        let chord = |s: &str| iterm_chord(s);
        assert_eq!(
            chord("0xf700-0x3a0000").as_deref(),
            Some("mod+alt+shift+up")
        );
        assert_eq!(
            chord("0x7b-0x120000-0x21-0x1").as_deref(),
            Some("mod+shift+[")
        );
        assert_eq!(chord("0x19-0x60000").as_deref(), Some("ctrl+shift+tab"));
        assert_eq!(chord("0xf704-0x100000").as_deref(), Some("mod+f1"));
        // On the number pad, with another flag, a tmux form, and no key at all.
        for none in ["0x31-0x300000", "0x61-0x1100000", ":0x21:0x20000", "", "0x"] {
            assert_eq!(chord(none), None, "{none}");
        }
    }
}
