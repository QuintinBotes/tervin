//! `settings.toml`: the preferences a person keeps in their dotfiles (#333).
//!
//! The store's `kv` rows stay what the window reads. This file is a second way to write the
//! few rows that are only preference: saving it applies it, and a change made in the window
//! is written back into it, field by field, so the person's comments and order survive.
//!
//! ## What the file cannot set
//!
//! A file in the config directory can be written by any program the person runs and by any
//! dotfiles repository they clone, so nothing that loosens what Tervin guards is read from
//! it: the rules and their switches, Touch ID, the Bridge, consent to a project, what may
//! leave the machine, agents' permissions, clipboard grants. Those stay rows only their own
//! commands write. The file reaches the store through [`SECTIONS`] and [`SCALARS`] alone, so
//! a key not listed there has no way in; [`KEPT_OUT`] only names the refusal.
//!
//! ## All or nothing
//!
//! A file with any line Tervin cannot read applies nothing, and every such line is named
//! with its number. An editor is half-typed between keystrokes, and a file that applied the
//! half it could read would leave the window in a state no version of the file described.

use block_engine::Store;
use serde_json::{Map, Value as Json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use toml_edit::{DocumentMut, Item, Table, Value};

/// The file's name in the config directory.
pub const FILE_NAME: &str = "settings.toml";

pub fn path() -> PathBuf {
    tervin_core::paths::config_dir().join(FILE_NAME)
}

/// What one field may hold.
#[derive(Clone, Copy)]
enum Kind {
    Bool,
    Str,
    /// A list of strings, written as an array.
    Strs,
    /// A CSS font-family list, which the DOM renderer puts into a stylesheet.
    Font,
    Num(f64, f64),
    Int(i64, i64),
    OneOf(&'static [&'static str]),
    /// A table of these switches, each a bool.
    Switches(&'static [&'static str]),
    /// Any action id to a chord, or `false` for unbound: the keymap is the window's to read.
    Chords,
}

/// One table of the file and the `kv` row it is stored in, as a JSON object merged field
/// by field.
struct Section {
    table: &'static str,
    key: &'static str,
    fields: &'static [(&'static str, Kind)],
    /// Fields of the same row the file does not set, each with why.
    kept_out: &'static [(&'static str, &'static str)],
}

/// The appearance record's fields, as `ui/src/lib/store.ts` declares them; the bounds are
/// the window's own controls'. `ui/src/lib/settingsfile.test.ts` holds every field of
/// `DEFAULT_APPEARANCE` to either this list or `kept_out`.
const APPEARANCE: &[(&str, Kind)] = &[
    ("ghosttyConfig", Kind::Bool),
    ("themeId", Kind::Str),
    ("fontFamily", Kind::Font),
    // To 32, the zoom chord's ceiling, so a zoomed size is written back.
    ("fontSize", Kind::Num(9.0, 32.0)),
    ("lineHeight", Kind::Num(1.0, 2.0)),
    ("fontWeight", Kind::Int(100, 900)),
    ("fontWeightBold", Kind::Int(100, 900)),
    ("letterSpacing", Kind::Int(-2, 8)),
    ("minimumContrast", Kind::Num(1.0, 21.0)),
    ("terminalImage", Kind::Bool),
    ("terminalImageStrength", Kind::Int(1, 35)),
    // At 40 above and below, the smallest quick terminal still has seven of its ten rows.
    ("terminalPaddingX", Kind::Int(0, 40)),
    ("terminalPaddingY", Kind::Int(0, 40)),
    ("fullScreenPadding", Kind::Bool),
    ("compactCommands", Kind::Bool),
    // The window is at least 900 points wide, which 1.5 leaves 600 of; the layout folds no further.
    ("interfaceZoom", Kind::Num(0.8, 1.5)),
    ("ligatures", Kind::Bool),
    ("gridLigatures", Kind::Bool),
    ("inlineSuggestions", Kind::Bool),
    ("commandColours", Kind::Bool),
    ("hideSecrets", Kind::Bool),
    ("hideSecretPatterns", Kind::Strs),
    ("dictationLanguage", Kind::Str),
    ("shellSuggestions", Kind::Bool),
    ("completions", Kind::OneOf(&["key", "tab", "typing"])),
    (
        "suggestionAcceptKey",
        Kind::OneOf(&["right", "end", "ctrl+f"]),
    ),
    ("graphemes", Kind::Bool),
    ("cursorStyle", Kind::OneOf(&["block", "underline", "bar"])),
    (
        "optionAsMeta",
        Kind::OneOf(&["both", "left", "right", "none"]),
    ),
    ("cursorBlink", Kind::Bool),
    ("copyOnSelect", Kind::Bool),
    ("focusFollowsMouse", Kind::Bool),
    ("tmuxKeys", Kind::Bool),
    ("pasteOnClick", Kind::OneOf(&["off", "middle", "right"])),
    ("visualBell", Kind::Bool),
    ("audibleBell", Kind::Bool),
    ("blocksEnabled", Kind::Bool),
    ("scrollback", Kind::Int(1_000, 100_000)),
    ("scrollOnInput", Kind::Bool),
    ("guessTyping", Kind::Bool),
    ("commandField", Kind::Bool),
    ("wordSeparators", Kind::Str),
    ("screenReaderMode", Kind::Bool),
    ("composerMode", Kind::OneOf(&["native", "emacs", "vim"])),
    ("editorVim", Kind::Bool),
    ("fileAutosave", Kind::Bool),
    ("formatOnSave", Kind::Bool),
    (
        "tabBarPosition",
        Kind::OneOf(&["top", "bottom", "left", "right"]),
    ),
    ("tabStripHidden", Kind::Bool),
    ("tabCloseSide", Kind::OneOf(&["left", "right"])),
    // `ui/src/lib/language.ts` has a file for each past the first two.
    (
        "language",
        Kind::OneOf(&[
            "system", "en", "af", "bg", "cs", "da", "de", "el", "es", "et", "fi", "fr", "ga", "hr",
            "hu", "it", "lt", "lv", "mt", "nb", "nl", "pl", "pt", "ro", "sk", "sl", "sv", "uk",
            "zh-Hans",
        ]),
    ),
    ("tabCycle", Kind::OneOf(&["recent", "position"])),
    ("sideTabFolder", Kind::Bool),
    ("sideTabBranch", Kind::Bool),
    ("sideTabChanges", Kind::Bool),
    ("sideTabAgent", Kind::Bool),
    ("explorerVisible", Kind::Bool),
    ("explorerSide", Kind::OneOf(&["left", "right"])),
    ("explorerShowHidden", Kind::Bool),
    ("explorerShowIgnored", Kind::Bool),
    ("newButtonAction", Kind::OneOf(&["tab", "pane", "window"])),
    ("newTabOpens", Kind::Str),
    ("newWindowFolder", Kind::Str),
    ("newTabFolder", Kind::Str),
    ("newPaneFolder", Kind::Str),
    ("keyHints", Kind::Bool),
    ("inactivePaneDim", Kind::Num(0.0, 0.5)),
    ("keepTerminals", Kind::Bool),
    ("attachPrefix", Kind::Str),
    // Minutes, to a day; 0 is never.
    ("pauseAgentsAfter", Kind::Int(0, 1_440)),
    ("theme", Kind::OneOf(&["system", "dark", "light"])),
    ("terminalColours", Kind::OneOf(&["follow", "dark"])),
    (
        "readouts",
        Kind::Switches(&[
            "tokens", "cost", "load", "versions", "python", "node", "kube",
        ]),
    ),
];

const SECTIONS: &[Section] = &[
    Section {
        table: "appearance",
        key: "appearance",
        fields: APPEARANCE,
        kept_out: &[
            (
                "clipboardWrites",
                "it decides whether a program may ask to write your clipboard",
            ),
            (
                "pasteHistory",
                "it decides whether what you copy, credentials included, is kept",
            ),
            (
                "restoreSession",
                "it decides whether pane output is saved to disk, and switching it off deletes what was",
            ),
            ("dictation", "it decides whether a press may open the microphone"),
        ],
    },
    Section {
        table: "keybindings",
        key: "keybindings",
        fields: &[("*", Kind::Chords)],
        kept_out: &[
            (
                "agent.approve",
                "a chord that answers an agent's request must be one you chose in the window",
            ),
            (
                "agent.mode",
                "a chord that changes what an agent may do must be one you chose in the window",
            ),
            (
                "dictation.toggle",
                "a chord that opens the microphone must be one you chose in the window",
            ),
        ],
    },
    Section {
        table: "notifications",
        key: crate::state::NOTIFICATIONS_KEY,
        fields: &[
            // To a day, past which no command is waited for.
            ("longCommandSecs", Kind::Int(1, 86_400)),
            (
                "sounds",
                Kind::Switches(&["approval", "password", "threadEnd", "longCommand", "program"]),
            ),
            ("dockBounce", Kind::Bool),
        ],
        kept_out: &[
            ("approval", SILENCES),
            ("password", SILENCES),
            ("threadEnd", SILENCES),
            ("longCommand", SILENCES),
            ("quietHours", SILENCES),
            ("program", "it decides whether a program may post a macOS notice"),
            ("slack", "it decides what is sent off this machine"),
        ],
    },
    Section {
        table: "notice_sound",
        key: crate::notice_sound::KEY,
        fields: &[
            ("name", Kind::Str),
            (
                "volume",
                Kind::Int(crate::notice_sound::QUIETEST as i64, 100),
            ),
        ],
        kept_out: &[],
    },
    Section {
        table: "quick_terminal",
        key: crate::quick::SETTING,
        fields: &[
            ("edge", Kind::OneOf(&["top", "bottom", "left", "right"])),
            (
                "size",
                Kind::Num(crate::quick::SIZE_BOUNDS.0, crate::quick::SIZE_BOUNDS.1),
            ),
            ("screen", Kind::OneOf(&["mouse", "main"])),
            ("hideOnBlur", Kind::Bool),
            ("keepOnTop", Kind::Bool),
        ],
        kept_out: &[],
    },
];

const SILENCES: &str = "it could keep a notice from you, an agent's waiting request among them";

/// Top-level keys stored as a bare word in their own row.
const SCALARS: &[(&str, &str, Kind)] = &[
    (
        "disclosure",
        "disclosureLevel",
        Kind::OneOf(&["guided", "standard", "expert"]),
    ),
    // Never `own`: this file can neither name a command nor turn a stored one back on.
    (
        "editor",
        crate::editor::KEY,
        Kind::OneOf(crate::editor::CHOICES),
    ),
    (
        "dock_icon",
        crate::dock_icon::KEY,
        Kind::OneOf(&[crate::dock_icon::SHOW, crate::dock_icon::HIDE]),
    ),
    (
        "app_icon",
        crate::dock_icon::PICTURE_KEY,
        Kind::OneOf(crate::dock_icon::PICTURES),
    ),
];

/// Top-level names a person may reasonably try, each refused by name rather than as a typo.
const KEPT_OUT: &[&str] = &[
    "rules",
    "approvals",
    "touch_id",
    "security",
    "bridge",
    "ctl",
    "external_control",
    "agent_teams",
    "consent",
    "projects",
    "clipboard",
    "network",
    "providers",
    "mcp",
    "mcp_server",
    "agents",
    "permissions",
    "isolation",
    "triggers",
    "editor_command",
    "web_links",
    "start_at_login",
];

/// One row the file sets: merged into the stored object, or replacing a bare word.
#[derive(Debug, PartialEq)]
enum Patch {
    Merge(Map<String, Json>),
    Word(String),
}

/// The rows a file sets, or every line it cannot be applied for.
fn read(text: &str) -> Result<Vec<(&'static str, Patch)>, Vec<String>> {
    let doc = toml_edit::Document::parse(text).map_err(|e| {
        vec![format!(
            "line {}: {}",
            line_of(text, e.span()),
            e.message().trim_end()
        )]
    })?;
    let mut problems = Vec::new();
    let mut rows = Vec::new();
    for (name, item) in doc.as_table().iter() {
        let line = line_of(text, doc.as_table().key(name).and_then(|k| k.span()));
        if let Some(section) = SECTIONS.iter().find(|s| s.table == name) {
            let Some(table) = item.as_table_like() else {
                problems.push(format!("line {line}: `{name}` must be a table"));
                continue;
            };
            let mut fields = Map::new();
            for (field, item) in table.iter() {
                let line = line_of(text, table.key(field).and_then(|k| k.span()));
                let path = format!("{name}.{field}");
                if let Some((_, why)) = section.kept_out.iter().find(|(f, _)| *f == field) {
                    problems.push(kept_out(line, &path, Some(why)));
                    continue;
                }
                let Some(kind) = kind_of(section, field) else {
                    problems.push(format!(
                        "line {line}: `{path}` is not a setting Tervin knows"
                    ));
                    continue;
                };
                match read_item(kind, item) {
                    Ok(json) => {
                        fields.insert(field.to_string(), json);
                    }
                    Err(want) => problems.push(format!("line {line}: `{path}` must be {want}")),
                }
            }
            rows.push((section.key, Patch::Merge(fields)));
        } else if let Some((_, key, kind)) = SCALARS.iter().find(|(n, _, _)| *n == name) {
            match read_item(*kind, item) {
                Ok(Json::String(word)) => rows.push((*key, Patch::Word(word))),
                _ => problems.push(format!("line {line}: `{name}` must be {}", describe(*kind))),
            }
        } else if KEPT_OUT.contains(&name) {
            problems.push(kept_out(line, name, None));
        } else {
            problems.push(format!(
                "line {line}: `{name}` is not a setting Tervin knows"
            ));
        }
    }
    if problems.is_empty() {
        Ok(rows)
    } else {
        Err(problems)
    }
}

fn kept_out(line: usize, path: &str, why: Option<&str>) -> String {
    let why = why.map(|w| format!(", because {w}")).unwrap_or_default();
    format!(
        "line {line}: `{path}` is not read from {FILE_NAME}{why}; a file a program can write \
         must not loosen what Tervin guards. Set it in Settings"
    )
}

/// A value another terminal's file gives an appearance field (#1015): moved inside the field's
/// bounds, with what is said when it moved. `Err` for one a `settings.toml` could not set either.
pub(crate) fn offered(field: &str, value: &Json) -> Result<(Json, String), String> {
    let section = &SECTIONS[0];
    if let Some((_, why)) = section.kept_out.iter().find(|(f, _)| *f == field) {
        return Err(format!("Not taken from a file, because {why}."));
    }
    let kind = kind_of(section, field).ok_or("Tervin has no setting for it.")?;
    let bounds = match kind {
        Kind::Num(lo, hi) => Some((lo, hi)),
        Kind::Int(lo, hi) => Some((lo as f64, hi as f64)),
        _ => None,
    };
    let (mut value, mut note) = (value.clone(), String::new());
    if let (Some((lo, hi)), Some(asked)) = (bounds, value.as_f64()) {
        let within = asked.clamp(lo, hi);
        if within != asked {
            let end = if asked < lo { "least" } else { "most" };
            note = format!("Used as {within}, the {end} Tervin allows.");
        }
        value = match kind {
            Kind::Int(..) => Json::from(within.round() as i64),
            _ => Json::from(within),
        };
    }
    to_toml(kind, &value)
        .map(|_| (value, note))
        .map_err(|()| format!("It is not {}.", describe(kind)))
}

fn kind_of(section: &Section, field: &str) -> Option<Kind> {
    section
        .fields
        .iter()
        .find(|(f, _)| *f == field || *f == "*")
        .map(|(_, k)| *k)
}

fn line_of(text: &str, span: Option<std::ops::Range<usize>>) -> usize {
    let at = span.map_or(0, |s| s.start.min(text.len()));
    text[..at].matches('\n').count() + 1
}

fn describe(kind: Kind) -> String {
    match kind {
        Kind::Bool => "true or false".into(),
        Kind::Str => "a string".into(),
        Kind::Strs => "a list of strings".into(),
        Kind::Font => "a list of font names, without `;`, `{`, `}`, `<`, `>` or `\\`".into(),
        Kind::Num(lo, hi) => format!("a number from {lo} to {hi}"),
        Kind::Int(lo, hi) => format!("a whole number from {lo} to {hi}"),
        Kind::OneOf(words) => format!("one of {}", quoted(words)),
        Kind::Switches(names) => format!("a table of true or false for {}", quoted(names)),
        Kind::Chords => "a chord such as \"Cmd+K\", or false to unbind it".into(),
    }
}

fn quoted(words: &[&str]) -> String {
    words
        .iter()
        .map(|w| format!("\"{w}\""))
        .collect::<Vec<_>>()
        .join(", ")
}

/// A field as the row stores it; a set of switches may be written inline or as its own
/// `[a.b]` table.
fn read_item(kind: Kind, item: &Item) -> Result<Json, String> {
    match (kind, item.as_table_like()) {
        (Kind::Switches(names), Some(table)) => {
            switches(names, table).ok_or_else(|| describe(kind))
        }
        _ => item
            .as_value()
            .ok_or_else(|| describe(kind))
            .and_then(|v| check(kind, v)),
    }
}

/// A value as the row stores it, or what it should have been.
fn check(kind: Kind, value: &Value) -> Result<Json, String> {
    let fits = match (kind, value) {
        (Kind::Bool, Value::Boolean(b)) => Some(Json::Bool(*b.value())),
        (Kind::Str, Value::String(s)) => Some(Json::String(s.value().clone())),
        (Kind::Strs, Value::Array(list)) => list
            .iter()
            .map(|v| v.as_str().map(Json::from))
            .collect::<Option<Vec<_>>>()
            .map(Json::Array),
        (Kind::Font, Value::String(s))
            if !s
                .value()
                .contains([';', '{', '}', '<', '>', '\\', '\n', '\r']) =>
        {
            Some(Json::String(s.value().clone()))
        }
        (Kind::OneOf(words), Value::String(s)) if words.contains(&s.value().as_str()) => {
            Some(Json::String(s.value().clone()))
        }
        (Kind::Int(lo, hi), Value::Integer(i)) if (lo..=hi).contains(i.value()) => {
            Some(Json::from(*i.value()))
        }
        (Kind::Num(lo, hi), Value::Integer(i)) if (lo..=hi).contains(&(*i.value() as f64)) => {
            Some(Json::from(*i.value()))
        }
        (Kind::Num(lo, hi), Value::Float(f)) if (lo..=hi).contains(f.value()) => {
            serde_json::Number::from_f64(*f.value()).map(Json::Number)
        }
        (Kind::Chords, Value::String(s)) => Some(Json::String(s.value().clone())),
        (Kind::Chords, Value::Boolean(b)) if !*b.value() => Some(Json::Null),
        (Kind::Switches(names), Value::InlineTable(t)) => switches(names, t),
        _ => None,
    };
    fits.ok_or_else(|| describe(kind))
}

fn switches(names: &[&str], table: &dyn toml_edit::TableLike) -> Option<Json> {
    let mut out = Map::new();
    for (name, item) in table.iter() {
        let on = item.as_value()?.as_bool()?;
        names.contains(&name).then_some(())?;
        out.insert(name.to_string(), Json::Bool(on));
    }
    Some(Json::Object(out))
}

/// Apply the file's text to the store. `Ok(true)` when a row changed; `Err` names every
/// line that stopped it, and then nothing was written. The caller holds [`lock`].
pub fn apply(store: &Store, text: &str) -> Result<bool, Vec<String>> {
    let rows = read(text)?;
    let mut changed = false;
    for (key, patch) in rows {
        let stored = store.kv_get(key).map_err(|e| vec![e.to_string()])?;
        let next = match patch {
            Patch::Word(word) => word,
            Patch::Merge(fields) => {
                let before: Json = stored
                    .as_deref()
                    .and_then(|s| serde_json::from_str(s).ok())
                    .filter(Json::is_object)
                    .unwrap_or_else(|| Json::Object(Map::new()));
                let mut after = before.clone();
                merge(&mut after, Json::Object(fields));
                if after == before {
                    continue;
                }
                after.to_string()
            }
        };
        if stored.as_deref() != Some(next.as_str()) {
            store.kv_set(key, &next).map_err(|e| vec![e.to_string()])?;
            changed = true;
        }
    }
    Ok(changed)
}

/// Apply the file as it is now. Read under the lock, so that a key a window has just reset in the
/// row and in the file does not come back from a text read before that (#1024).
pub fn reload(store: &Store, path: &Path) -> Result<bool, Vec<String>> {
    let _guard = lock();
    let text = std::fs::read_to_string(path).map_err(|e| vec![e.to_string()])?;
    apply(store, &text)
}

fn merge(into: &mut Json, from: Json) {
    match (into, from) {
        (Json::Object(into), Json::Object(from)) => {
            for (k, v) in from {
                merge(into.entry(k).or_insert(Json::Null), v);
            }
        }
        (into, from) => *into = from,
    }
}

/// What one window changed of a row that several windows keep a copy of (#1022). A window sends
/// this and never the row, so what another one changed since stays as it is.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RowChange {
    Fields {
        /// Put into the row, field by field, inner objects too.
        #[serde(default)]
        set: Map<String, Json>,
        #[serde(default)]
        drop: Vec<String>,
        /// Taken out only while the row still holds this value, so that what a window took for a
        /// default is kept when another one has set it since.
        #[serde(default)]
        drop_if: Map<String, Json>,
        /// Written only where the row has no such field.
        #[serde(default)]
        absent: Map<String, Json>,
    },
    List {
        /// The field that says two entries are the same one; none means the whole entry does.
        by: Option<String>,
        /// In place of the same entry. A new one goes where the first dropped one was, or last.
        #[serde(default)]
        put: Vec<Json>,
        #[serde(default)]
        drop: Vec<Json>,
        /// New entries go first instead.
        #[serde(default)]
        front: bool,
    },
}

impl RowChange {
    /// The row with only what [`Self::Fields`] adds where there is nothing, which nobody chose.
    pub fn filled(&self, stored: Option<&str>) -> Option<String> {
        match self {
            Self::Fields { absent, .. } if !absent.is_empty() => {
                let fill = Self::Fields {
                    set: Map::new(),
                    drop: Vec::new(),
                    drop_if: Map::new(),
                    absent: absent.clone(),
                };
                Some(fill.onto(stored))
            }
            _ => stored.map(str::to_string),
        }
    }

    /// Whether this switches paste history off, which empties every window's list. Said as an act
    /// of its own: a window that only read the row again would miss one that was undone at once.
    pub fn empties_paste_history(&self, key: &str) -> bool {
        matches!(self, Self::Fields { set, .. }
            if key == "appearance" && set.get("pasteHistory") == Some(&Json::Bool(false)))
    }

    /// The row with the change in it. One that is not what the change is for holds nothing to
    /// keep, as every reader has it.
    pub fn onto(self, stored: Option<&str>) -> String {
        let stored: Option<Json> = stored.and_then(|s| serde_json::from_str(s).ok());
        match self {
            Self::Fields {
                set,
                drop,
                drop_if,
                absent,
            } => {
                let mut row = stored
                    .filter(Json::is_object)
                    .unwrap_or_else(|| Json::Object(Map::new()));
                if let Json::Object(fields) = &mut row {
                    for (field, value) in absent {
                        fields.entry(field).or_insert(value);
                    }
                    for field in &drop {
                        fields.remove(field);
                    }
                    fields.retain(|field, value| {
                        // A number read from `settings.toml` is 13.0 where a window says 13.
                        !drop_if.get(field).is_some_and(|was| {
                            was == value || (was.is_number() && was.as_f64() == value.as_f64())
                        })
                    });
                }
                merge(&mut row, Json::Object(set));
                row.to_string()
            }
            Self::List {
                by,
                put,
                drop,
                front,
            } => {
                let same = |a: &Json, b: &Json| match &by {
                    Some(field) => a.get(field) == b.get(field),
                    None => a == b,
                };
                let mut rows = match stored {
                    Some(Json::Array(rows)) => rows,
                    _ => Vec::new(),
                };
                let mut new = Vec::new();
                for entry in put {
                    match rows.iter_mut().find(|row| same(row, &entry)) {
                        Some(row) => *row = entry,
                        None => new.push(entry),
                    }
                }
                let dropped = |row: &Json| drop.iter().any(|gone| same(row, gone));
                let at = if front {
                    0
                } else {
                    rows.iter().position(dropped).unwrap_or(rows.len())
                };
                rows.splice(at..at, new);
                rows.retain(|row| !dropped(row));
                Json::Array(rows).to_string()
            }
        }
    }
}

/// Said to every window but the one that changed a row.
pub const CHANGED_EVENT: &str = "settings://changed";

/// What [`CHANGED_EVENT`] carries: the row to read again, and never its value.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changed {
    pub key: String,
    pub empties_paste_history: bool,
}

/// Serialises every read-modify-write of the rows this file mirrors and of the file itself.
static WRITING: Mutex<()> = Mutex::new(());

/// Taken by `settings_set` around storing a row this file mirrors and writing it back, so
/// the row's order in the store and in the file is the same order.
pub fn lock() -> std::sync::MutexGuard<'static, ()> {
    WRITING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether a `kv` row is one this file holds.
pub fn mirrors(key: &str) -> bool {
    SECTIONS.iter().any(|s| s.key == key) || SCALARS.iter().any(|(_, k, _)| *k == key)
}

/// Store a row this file mirrors, and write it into the file: what `settings_set` does, for a
/// key whose own command checked the value first.
pub fn set(store: &Store, key: &str, value: &str) -> anyhow::Result<()> {
    let _guard = lock();
    let before = store.kv_get(key)?;
    store.kv_set(key, value)?;
    write_back(store, &path(), key, before.as_deref(), value);
    Ok(())
}

const HEADER: &str = "\
# Tervin's settings. Saving this file applies it; a line Tervin cannot read is named in
# the window, and then nothing in the file is applied until it is fixed.
# A change made in Settings is written back here, keeping your comments and order.
# This file may be a link into your dotfiles; it stays a link.
#
# Not read from here, because a file a program can write must not loosen what Tervin
# guards: the rules and their switches, Touch ID, the Bridge, consent to a project, what
# may leave the machine, agents' permissions, clipboard grants, quiet hours, which
# notices are posted, starting at login and an editor command of your own. Set those in Settings.
";

/// Change a row and, where this file mirrors it, the file, under the lock: true when the row moved.
///
/// `to` gives, for the stored row, the one before the change and the one after it. Only what differs
/// between those two goes into the file, so that a default the host filled in does not replace what
/// somebody has just saved there.
pub fn change_row<E: From<block_engine::StoreError>>(
    store: &Store,
    path: &Path,
    key: &str,
    to: impl FnOnce(Option<&str>) -> Result<(Option<String>, String), E>,
) -> Result<bool, E> {
    let _guard = lock();
    let stored = store.kv_get(key)?;
    let (before, after) = to(stored.as_deref())?;
    if stored.as_deref() == Some(after.as_str()) {
        return Ok(false);
    }
    store.kv_set(key, &after)?;
    write_back(store, path, key, before.as_deref(), &after);
    Ok(true)
}

/// After the window stored `after` under `key`, put the change into the file: only the
/// fields that moved, each in place. A file that does not exist is written whole from the
/// store; one that does not parse is left alone, because rewriting it would lose the
/// person's text. The caller holds [`lock`].
pub fn write_back(store: &Store, path: &Path, key: &str, before: Option<&str>, after: &str) {
    // Twice at most: an editor that saved between the read and the write is read again and
    // the change put into what it saved, rather than renamed over.
    let mut outcome = write_back_once(store, path, key, before, after);
    if matches!(outcome, Ok(false)) {
        outcome = write_back_once(store, path, key, before, after).map(|_| true);
    }
    if let Err(e) = outcome {
        tracing::warn!(
            "{} was not updated: {e}",
            tervin_core::paths::abbreviate(path)
        );
    }
}

/// `Ok(false)` when the file changed under it and nothing was written.
fn write_back_once(
    store: &Store,
    path: &Path,
    key: &str,
    before: Option<&str>,
    after: &str,
) -> anyhow::Result<bool> {
    let section = SECTIONS.iter().find(|s| s.key == key);
    let scalar = SCALARS.iter().find(|(_, k, _)| *k == key);
    if section.is_none() && scalar.is_none() {
        return Ok(true);
    }
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return write_whole(store, path).map(|()| true);
        }
        Err(e) => return Err(e.into()),
    };
    let mut doc: DocumentMut = text.parse()?;
    if let Some((name, _, kind)) = scalar {
        if before == Some(after) {
            return Ok(true);
        }
        if let Ok(value) = to_toml(*kind, &Json::String(after.to_string())) {
            put(doc.as_table_mut(), name, value);
        } else {
            // A value the file may not hold: the old one left there would undo it at the next save.
            doc.as_table_mut().remove(name);
        }
    } else if let Some(section) = section {
        // A row that is not an object says nothing about which fields moved; reading it as
        // empty would delete every field from the file.
        let (Some(before), Some(after)) = (object(before.or(Some("{}"))), object(Some(after)))
        else {
            return Ok(true);
        };
        let table = doc
            .entry(section.table)
            .or_insert_with(|| Item::Table(Table::new()))
            .as_table_like_mut()
            .ok_or_else(|| anyhow::anyhow!("`{}` is not a table", section.table))?;
        for (field, value) in &after {
            let was = before.get(field);
            if was == Some(value) {
                continue;
            }
            // Of a table only the switches that moved: another may have been changed in the file
            // since, and not be applied yet.
            let value = &match (was, value) {
                (Some(Json::Object(was)), Json::Object(now)) => now
                    .iter()
                    .filter(|(name, on)| was.get(*name) != Some(*on))
                    .map(|(name, on)| (name.clone(), on.clone()))
                    .collect(),
                _ => value.clone(),
            };
            // A field the file may not hold, or a value it would refuse, stays out of it.
            let Some(kind) = kind_of(section, field) else {
                continue;
            };
            if section.kept_out.iter().any(|(f, _)| f == field) {
                continue;
            }
            if let Ok(value) = to_toml(kind, value) {
                put_like(table, field, value);
            }
        }
        for field in before.keys().filter(|f| !after.contains_key(*f)) {
            table.remove(field);
        }
    }
    let new = doc.to_string();
    if new == text {
        return Ok(true);
    }
    // shortcut: an editor saving between this read and the rename is still overwritten,
    // a window of microseconds; a lock the editor honours does not exist.
    if std::fs::read_to_string(path).ok().as_deref() != Some(text.as_str()) {
        return Ok(false);
    }
    tervin_core::paths::write_private(path, new)?;
    Ok(true)
}

fn object(raw: Option<&str>) -> Option<Map<String, Json>> {
    match serde_json::from_str(raw?).ok()? {
        Json::Object(map) => Some(map),
        _ => None,
    }
}

/// The value as the file writes it, once it is one the file would read back.
fn to_toml(kind: Kind, json: &Json) -> Result<Value, ()> {
    let value = match json {
        Json::Bool(b) => Value::from(*b),
        Json::String(s) => Value::from(s.as_str()),
        Json::Null => Value::from(false),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Value::from(i),
            None => Value::from(n.as_f64().ok_or(())?),
        },
        Json::Object(map) => {
            let mut table = toml_edit::InlineTable::new();
            for (k, v) in map {
                table.insert(k, to_toml(Kind::Bool, v)?);
            }
            Value::InlineTable(table)
        }
        Json::Array(list) => Value::Array(
            list.iter()
                .map(|v| v.as_str().ok_or(()))
                .collect::<Result<_, _>>()?,
        ),
    };
    check(kind, &value).map(|_| value).map_err(|_| ())
}

fn put(table: &mut Table, field: &str, value: Value) {
    put_like(table, field, value)
}

/// Replace a field's value in place, keeping its key, its position and the comment after
/// it; a sub-table, `[a.b]` or inline, is updated field by field.
fn put_like(table: &mut dyn toml_edit::TableLike, field: &str, mut value: Value) {
    let fields = match &value {
        Value::InlineTable(inline) => Some(inline.clone()),
        _ => None,
    };
    match (table.get_mut(field), fields) {
        (Some(Item::Table(sub)), Some(fields)) => {
            for (k, v) in fields.iter() {
                put_like(sub, k, v.clone());
            }
        }
        (Some(Item::Value(Value::InlineTable(sub))), Some(fields)) => {
            for (k, v) in fields.iter() {
                put_like(sub, k, v.clone());
            }
        }
        (Some(Item::Value(old)), _) => {
            *value.decor_mut() = old.decor().clone();
            *old = value;
        }
        _ => {
            table.insert(field, Item::Value(value));
        }
    }
}

/// The file written whole from what the store holds, for a person who has none yet.
fn write_whole(store: &Store, path: &Path) -> anyhow::Result<()> {
    // A link whose file is not there yet: writing would put a plain file where the link was.
    if std::fs::symlink_metadata(path).is_ok() {
        anyhow::bail!("it is a link to a file that does not exist, so nothing was written to it");
    }
    let mut doc: DocumentMut = HEADER.parse()?;
    for (name, key, kind) in SCALARS {
        if let Some(word) = store.kv_get(key)? {
            if let Ok(value) = to_toml(*kind, &Json::String(word)) {
                put(doc.as_table_mut(), name, value);
            }
        }
    }
    for section in SECTIONS {
        let stored = object(store.kv_get(section.key)?.as_deref()).unwrap_or_default();
        let mut table = Table::new();
        for (field, value) in &stored {
            let allowed = !section.kept_out.iter().any(|(f, _)| f == field);
            if let (true, Some(kind)) = (allowed, kind_of(section, field)) {
                if let Ok(value) = to_toml(kind, value) {
                    table.insert(field, Item::Value(value));
                }
            }
        }
        doc.insert(section.table, Item::Table(table));
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    tervin_core::paths::write_private(path, doc.to_string())?;
    Ok(())
}

/// At launch: apply the file, or write one from the store when there is none, so there is
/// something to edit. What went wrong is a sentence for the notice rail.
pub fn load(store: &Store, path: &Path) -> Option<String> {
    let _guard = lock();
    match std::fs::read_to_string(path) {
        Ok(text) => apply(store, &text).err().map(|p| refused(path, &p)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            write_whole(store, path).err().map(|e| {
                format!(
                    "Could not write {}: {e}",
                    tervin_core::paths::abbreviate(path)
                )
            })
        }
        Err(e) => Some(format!(
            "Could not read {}: {e}. The settings in use are unchanged.",
            tervin_core::paths::abbreviate(path)
        )),
    }
}

/// The sentence for a file that was not applied.
pub fn refused(path: &Path, problems: &[String]) -> String {
    format!(
        "{} was not applied: {}. The settings in use are unchanged.",
        tervin_core::paths::abbreviate(path),
        problems.join("; ")
    )
}

// ------------------------------------------- read from outside (`tervin ctl`, #1020)
//
// The two lists above are what may be read as well as what may be written: a setting this file
// refuses says how Tervin is guarded, or what leaves the machine, and is refused here for that
// reason by the same name. Nothing below writes.

/// A setting the file may hold whose value is not told: settings history keeps it out as well.
const UNTOLD: &str = "appearance.hideSecretPatterns";

/// Whether the file could hold `value` as it stands. [`to_toml`] writes every null as `false`, which
/// is right of an unbound chord alone.
fn may_hold(kind: Kind, value: &Json) -> bool {
    let null = value.is_null()
        || value
            .as_object()
            .is_some_and(|fields| fields.values().any(Json::is_null));
    (matches!(kind, Kind::Chords) || !null) && to_toml(kind, value).is_ok()
}

/// One setting as `tervin ctl` answers it, under the name this file has for it.
///
/// A stored value the file could not hold, such as an editor command of the person's own, is said
/// to be there and not shown.
fn told(name: String, kind: Kind, stored: Option<&Json>) -> Json {
    let withheld = |why: String| serde_json::json!({ "name": name, "set": true, "value": null, "withheld": why });
    match stored {
        None => serde_json::json!({ "name": name, "set": false, "value": null }),
        Some(_) if name == UNTOLD => {
            withheld("A pattern can hold the value it is there to cover.".to_string())
        }
        Some(value) if !may_hold(kind, value) => withheld(format!(
            "What is stored is not something {FILE_NAME} may hold."
        )),
        // An unbound chord is `false` in the file.
        Some(Json::Null) => {
            serde_json::json!({ "name": name, "set": true, "value": false })
        }
        Some(value) => serde_json::json!({ "name": name, "set": true, "value": value }),
    }
}

fn word(store: &Store, key: &str) -> anyhow::Result<Option<Json>> {
    Ok(store.kv_get(key)?.map(Json::String))
}

/// Every setting this file may hold, with what is stored for it. A chord is listed only once
/// changed, because the keymap is the window's.
pub fn list(store: &Store) -> anyhow::Result<Vec<Json>> {
    let mut rows = Vec::new();
    for (name, key, kind) in SCALARS {
        rows.push(told(name.to_string(), *kind, word(store, key)?.as_ref()));
    }
    for section in SECTIONS {
        let stored = object(store.kv_get(section.key)?.as_deref()).unwrap_or_default();
        for (field, kind) in section.fields {
            if *field != "*" {
                let name = format!("{}.{field}", section.table);
                rows.push(told(name, *kind, stored.get(*field)));
                continue;
            }
            let kept_out = |f: &str| section.kept_out.iter().any(|(k, _)| *k == f);
            for (field, value) in stored.iter().filter(|(f, _)| !kept_out(f)) {
                rows.push(told(
                    format!("{}.{field}", section.table),
                    *kind,
                    Some(value),
                ));
            }
        }
    }
    Ok(rows)
}

/// One setting by its name in this file, or why it is not read.
pub fn get(store: &Store, name: &str) -> Result<Json, String> {
    let failed = |e: anyhow::Error| format!("The setting could not be read: {e}");
    if let Some((_, key, kind)) = SCALARS.iter().find(|(n, _, _)| *n == name) {
        let stored = word(store, key).map_err(failed)?;
        return Ok(told(name.to_string(), *kind, stored.as_ref()));
    }
    let (table, field) = name.split_once('.').unwrap_or((name, ""));
    if let Some(section) = SECTIONS.iter().find(|s| s.table == table) {
        if let Some((_, why)) = section.kept_out.iter().find(|(f, _)| *f == field) {
            return Err(format!(
                "`{name}` is not read from outside Tervin, because {why}. It is in Settings."
            ));
        }
        if let Some(kind) = kind_of(section, field).filter(|_| !field.is_empty()) {
            let row = store.kv_get(section.key).map_err(|e| failed(e.into()))?;
            let stored = object(row.as_deref()).unwrap_or_default();
            return Ok(told(name.to_string(), kind, stored.get(field)));
        }
    }
    if KEPT_OUT.contains(&table) {
        return Err(format!(
            "`{table}` is not read from outside Tervin, because it is part of what Tervin guards \
             and {FILE_NAME} does not hold it. It is in Settings."
        ));
    }
    let shown: String = name.chars().filter(|c| !c.is_control()).take(80).collect();
    Err(format!(
        "`{shown}` is not a setting in {FILE_NAME}. `{}` names every one there is.",
        crate::cli::VERB_LIST_SETTINGS
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::open_in_memory().expect("store")
    }

    fn appearance(store: &Store) -> Json {
        serde_json::from_str(&store.kv_get("appearance").unwrap().unwrap()).unwrap()
    }

    #[test]
    fn a_saved_font_size_is_merged_into_the_stored_appearance() {
        let store = store();
        store
            .kv_set("appearance", r#"{"fontSize":13,"clipboardWrites":"deny"}"#)
            .unwrap();
        assert_eq!(apply(&store, "[appearance]\nfontSize = 16\n"), Ok(true));
        assert_eq!(
            appearance(&store),
            serde_json::json!({"fontSize":16,"clipboardWrites":"deny"})
        );
        assert_eq!(apply(&store, "[appearance]\nfontSize = 16\n"), Ok(false));
    }

    #[test]
    fn only_switching_paste_history_off_empties_the_lists() {
        let change = |json| serde_json::from_value::<RowChange>(json).unwrap();
        let off = change(serde_json::json!({"fields": {"set": {"pasteHistory": false}}}));
        assert!(off.empties_paste_history("appearance"));
        assert!(!off.empties_paste_history("keybindings"));
        let on = change(serde_json::json!({"fields": {"set": {"pasteHistory": true}}}));
        assert!(!on.empties_paste_history("appearance"));
    }

    #[test]
    fn a_change_from_a_window_gives_what_the_window_tests_stand_in_host_gives() {
        // `ui/src/lib/settingsrows.test.ts` reads the same cases, so its stand-in is this.
        let cases: Vec<Json> =
            serde_json::from_str(include_str!("../../../ui/src/lib/settingsrows.cases.json"))
                .unwrap();
        assert!(cases.len() > 5);
        for case in cases {
            let change: RowChange = serde_json::from_value(case["change"].clone()).unwrap();
            let after: Json = serde_json::from_str(&change.onto(case["row"].as_str())).unwrap();
            assert_eq!(after, case["after"], "{}", case["says"]);
        }
    }

    #[test]
    fn a_typo_is_named_with_its_line_and_nothing_is_applied() {
        let store = store();
        let err = apply(
            &store,
            "disclosure = \"expert\"\n[appearance]\nfontSise = 14\n",
        )
        .unwrap_err();
        assert_eq!(
            err,
            vec!["line 3: `appearance.fontSise` is not a setting Tervin knows"]
        );
        assert_eq!(store.kv_get("disclosureLevel").unwrap(), None);
    }

    #[test]
    fn a_value_out_of_range_or_of_the_wrong_kind_is_named() {
        let err = read("[appearance]\nfontSize = 99\ncursorStyle = \"blob\"\n").unwrap_err();
        assert_eq!(
            err,
            vec![
                "line 2: `appearance.fontSize` must be a number from 9 to 32",
                "line 3: `appearance.cursorStyle` must be one of \"block\", \"underline\", \"bar\"",
            ]
        );
        let err = read("[appearance\n").unwrap_err();
        assert!(err[0].starts_with("line 1: "), "{err:?}");
    }

    #[test]
    fn a_consent_or_grant_key_in_the_file_is_ignored_and_said_to_be() {
        let store = store();
        store
            .kv_set(
                "appearance",
                r#"{"clipboardWrites":"deny","pasteHistory":false}"#,
            )
            .unwrap();
        let text = "consent = true\ntouch_id = false\n[appearance]\nclipboardWrites = \"ask\"\n\
                    [notifications]\nprogram = true\n";
        let err = apply(&store, text).unwrap_err();
        assert_eq!(err.len(), 4, "{err:?}");
        assert!(err[0].starts_with("line 1: `consent` is not read from settings.toml"));
        assert!(err[1].starts_with("line 2: `touch_id` is not read from settings.toml"));
        assert!(err[2].starts_with("line 4: `appearance.clipboardWrites` is not read"));
        assert!(err[3].starts_with("line 6: `notifications.program` is not read"));
        assert!(read("[notifications.quietHours]\non = true\n").is_err());
        assert!(read("[notifications]\napproval = false\n").is_err());
        assert!(read("[appearance]\nrestoreSession = true\n").is_err());
        // What lets a side tab ask GitHub is a row of its own, which no line here reaches (#974).
        assert!(read(&format!(
            "\"{}\" = true\n",
            crate::pull_request::TAB_PULLS_KEY
        ))
        .is_err());
        assert!(!mirrors(crate::pull_request::TAB_PULLS_KEY));
        assert!(read("[keybindings]\n\"agent.approve\" = \"a\"\n").is_err());
        assert_eq!(
            appearance(&store),
            serde_json::json!({"clipboardWrites":"deny","pasteHistory":false})
        );
        assert_eq!(store.kv_get(crate::state::NOTIFICATIONS_KEY).unwrap(), None);
        // No key the file could name reaches a row outside its own sections.
        for key in [
            "security.touch_id_high_risk",
            crate::state::CTL_KEY,
            crate::state::USER_RULE_PREFIX,
        ] {
            assert!(read(&format!("\"{key}\" = true\n")).is_err());
        }
    }

    /// A dotfiles repository can write this file, so it may choose and never name a program (#985).
    #[test]
    fn the_file_chooses_a_known_editor_and_cannot_name_a_command_or_start_at_login() {
        let store = store();
        assert_eq!(
            apply(&store, "editor = \"zed\"\ndock_icon = \"hide\"\n"),
            Ok(true)
        );
        let at = |key: &str| store.kv_get(key).unwrap().unwrap();
        assert_eq!(at(crate::editor::KEY), "zed");
        assert_eq!(at(crate::dock_icon::KEY), crate::dock_icon::HIDE);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(&path, "disclosure = \"expert\"\neditor = \"zed\"\n").unwrap();
        write_back(
            &store,
            &path,
            crate::editor::KEY,
            Some("zed"),
            crate::editor::OWN,
        );
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "disclosure = \"expert\"\n"
        );
        for refused in [
            "editor = \"own\"\n",
            "editor = \"sh -c {file}\"\n",
            "editor_command = \"vim\"\n",
            "start_at_login = true\n",
        ] {
            assert!(read(refused).is_err(), "{refused}");
        }
        assert_eq!(store.kv_get(crate::editor::COMMAND_KEY).unwrap(), None);
    }

    #[test]
    fn the_length_sounds_and_dock_bounce_are_read_and_written_back() {
        let store = store();
        let key = crate::state::NOTIFICATIONS_KEY;
        store.kv_set(key, r#"{"approval":false}"#).unwrap();
        let text = "[notifications]\nlongCommandSecs = 90 # a build\ndockBounce = true\n\
                    sounds = { password = true }\n";
        assert_eq!(apply(&store, text), Ok(true));
        let prefs = crate::state::notification_prefs_in(&store);
        assert_eq!(prefs.long_command_secs, 90);
        assert!(prefs.dock_bounce && prefs.sounds.password && !prefs.sounds.approval);
        // What the file does not hold is as it was.
        assert!(!prefs.approval && prefs.thread_end);
        assert!(read("[notifications]\nlongCommandSecs = 0\n").is_err());

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(&path, text).unwrap();
        let mut next = prefs;
        next.long_command_secs = 300;
        next.quiet_hours.on = true;
        let json = |prefs| serde_json::to_string(&prefs).unwrap();
        write_back(&store, &path, key, Some(&json(prefs)), &json(next));
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            text.replace("90", "300")
        );
    }

    #[test]
    fn the_notice_sound_is_read_and_no_mute_or_silence_is() {
        let store = store();
        let text = "[notice_sound]\nname = 'Ping'\nvolume = 40\n";
        assert_eq!(apply(&store, text), Ok(true));
        let sound = crate::notice_sound::chosen(&store);
        assert_eq!((sound.name.as_str(), sound.volume), ("Ping", 40));
        for refused in [
            "[notice_sound]\nvolume = 0\n",
            "[notice_sound]\nfile = '/tmp/x'\n",
            "[notifications]\nmutedProjects = ['/']\n",
            "muted_projects = ['/']\n",
        ] {
            assert!(read(refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn the_patterns_that_cover_a_value_are_read_and_written_back_as_a_list() {
        let store = store();
        let text = "[appearance]\nhideSecrets = true\nhideSecretPatterns = ['corp-\\d+'] # ours\n";
        assert_eq!(apply(&store, text), Ok(true));
        let after = store.kv_get("appearance").unwrap().unwrap();
        let row: Json = serde_json::from_str(&after).unwrap();
        assert_eq!(row["hideSecretPatterns"], serde_json::json!([r"corp-\d+"]));
        assert!(read("[appearance]\nhideSecretPatterns = [1]\n").is_err());
        assert!(read("[appearance]\nhideSecretPatterns = 'one'\n").is_err());

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(&path, text).unwrap();
        let mut next = row;
        next["hideSecretPatterns"] = serde_json::json!([r"corp-\d+", "two"]);
        write_back(&store, &path, "appearance", Some(&after), &next.to_string());
        let written = std::fs::read_to_string(&path).unwrap();
        assert!(
            written.contains("two") && written.contains("# ours"),
            "{written}"
        );
        assert_eq!(apply(&store, &written), Ok(true));
        assert_eq!(
            serde_json::from_str::<Json>(&store.kv_get("appearance").unwrap().unwrap()).unwrap(),
            next
        );
    }

    #[test]
    fn the_quick_terminals_place_is_read_and_a_wrong_one_is_named() {
        let store = store();
        let text = "[quick_terminal]\nedge = \"left\"\nsize = 0.5\nhideOnBlur = false\n";
        assert_eq!(apply(&store, text), Ok(true));
        assert_eq!(
            store.kv_get(crate::quick::SETTING).unwrap().unwrap(),
            r#"{"edge":"left","hideOnBlur":false,"size":0.5}"#
        );
        assert!(read("[quick_terminal]\nsize = 1.5\n").is_err());
        assert!(read("[quick_terminal]\nscreen = \"left\"\n").is_err());
    }

    #[test]
    fn keybindings_and_readouts_read_in_either_table_form() {
        let store = store();
        let text = "[keybindings]\n\"palette.open\" = \"Cmd+P\"\n\"tab.close\" = false\n\
                    [appearance.readouts]\ntokens = true\n";
        assert_eq!(apply(&store, text), Ok(true));
        assert_eq!(
            store.kv_get("keybindings").unwrap().unwrap(),
            r#"{"palette.open":"Cmd+P","tab.close":null}"#
        );
        assert_eq!(
            appearance(&store),
            serde_json::json!({"readouts":{"tokens":true}})
        );
    }

    #[test]
    fn a_change_in_the_window_keeps_the_files_comments_and_order() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let text =
            "# mine\n[appearance]\n# big\nfontSize = 14 # for the laptop\ntheme = \"dark\"\n";
        std::fs::write(&path, text).unwrap();
        let store = store();
        write_back(
            &store,
            &path,
            "appearance",
            Some(r#"{"fontSize":14,"theme":"dark","clipboardWrites":"deny"}"#),
            r#"{"fontSize":16,"theme":"dark","clipboardWrites":"ask","cursorBlink":false}"#,
        );
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "# mine\n[appearance]\n# big\nfontSize = 16 # for the laptop\ntheme = \"dark\"\ncursorBlink = false\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_is_a_link_into_dotfiles_stays_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("dotfiles.toml");
        std::fs::write(&real, "disclosure = \"standard\"\n").unwrap();
        let path = dir.path().join(FILE_NAME);
        std::os::unix::fs::symlink(&real, &path).unwrap();
        write_back(&store(), &path, "disclosureLevel", None, "expert");
        assert!(std::fs::symlink_metadata(&path)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(
            std::fs::read_to_string(&real).unwrap(),
            "disclosure = \"expert\"\n"
        );
    }

    #[test]
    fn a_first_launch_writes_the_file_from_the_store_and_it_reads_back_the_same() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let first = store();
        first
            .kv_set(
                "appearance",
                r#"{"fontSize":15,"lineHeight":1.2,"pasteHistory":false,"readouts":{"tokens":true,"cost":false,"load":false,"versions":false}}"#,
            )
            .unwrap();
        first
            .kv_set("keybindings", r#"{"palette.open":"Cmd+P"}"#)
            .unwrap();
        first.kv_set("disclosureLevel", "guided").unwrap();
        assert_eq!(load(&first, &path), None);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("pasteHistory"), "{text}");

        let fresh = store();
        assert_eq!(load(&fresh, &path), None);
        assert_eq!(
            appearance(&fresh),
            serde_json::json!({"fontSize":15,"lineHeight":1.2,"readouts":{"tokens":true,"cost":false,"load":false,"versions":false}})
        );
        assert_eq!(
            fresh.kv_get("keybindings").unwrap().unwrap(),
            r#"{"palette.open":"Cmd+P"}"#
        );
        assert_eq!(fresh.kv_get("disclosureLevel").unwrap().unwrap(), "guided");
    }

    #[test]
    fn a_file_that_does_not_parse_is_not_rewritten_by_the_window() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(&path, "[appearance\nfontSize = 14\n").unwrap();
        write_back(&store(), &path, "appearance", None, r#"{"fontSize":16}"#);
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "[appearance\nfontSize = 14\n"
        );
    }

    #[test]
    fn a_font_family_that_could_close_the_stylesheet_is_refused() {
        assert!(read("[appearance]\nfontFamily = \"Menlo; } body { display: none\"\n").is_err());
        assert!(read("[appearance]\nfontFamily = \"'JetBrains Mono', Menlo\"\n").is_ok());
    }

    #[test]
    fn a_row_that_is_not_an_object_does_not_empty_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let text = "[appearance]\nfontSize = 14 # mine\n";
        std::fs::write(&path, text).unwrap();
        for after in ["null", "not json"] {
            write_back(
                &store(),
                &path,
                "appearance",
                Some(r#"{"fontSize":14}"#),
                after,
            );
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
    }

    #[test]
    fn an_inline_table_keeps_its_order_and_a_zoomed_size_is_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(
            &path,
            "[appearance]\nfontSize = 24\nreadouts = { versions = false, tokens = true }\n",
        )
        .unwrap();
        write_back(
            &store(),
            &path,
            "appearance",
            Some(r#"{"fontSize":24,"readouts":{"tokens":true,"versions":false}}"#),
            r#"{"fontSize":25,"readouts":{"tokens":true,"versions":true}}"#,
        );
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "[appearance]\nfontSize = 25\nreadouts = { versions = true, tokens = true }\n"
        );
    }

    #[test]
    fn a_key_reset_in_a_window_does_not_come_back_from_a_reload_that_waited_for_it() {
        let store = store();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::fs::write(&path, "[keybindings]\n\"tab.new\" = \"mod+9\"\n").unwrap();
        assert_eq!(reload(&store, &path), Ok(true));
        std::thread::scope(|threads| {
            let guard = lock();
            let watcher = threads.spawn(|| reload(&store, &path));
            // Long enough for the watcher to have read the file, were it not to wait.
            std::thread::sleep(std::time::Duration::from_millis(100));
            let before = store.kv_get("keybindings").unwrap();
            store.kv_set("keybindings", "{}").unwrap();
            write_back(&store, &path, "keybindings", before.as_deref(), "{}");
            drop(guard);
            assert_eq!(watcher.join().unwrap(), Ok(false));
        });
        assert_eq!(store.kv_get("keybindings").unwrap().as_deref(), Some("{}"));
        assert!(!std::fs::read_to_string(&path).unwrap().contains("tab.new"));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_file_not_there_yet_stays_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        std::os::unix::fs::symlink(dir.path().join("missing.toml"), &path).unwrap();
        let notice = load(&store(), &path).expect("said");
        assert!(notice.contains("link"), "{notice}");
        assert!(std::fs::symlink_metadata(&path)
            .unwrap()
            .file_type()
            .is_symlink());
    }
}
