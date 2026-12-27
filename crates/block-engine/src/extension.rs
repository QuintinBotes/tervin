//! An extension's folder: a manifest and files Tervin already parses (spec 058, slice 1).
//!
//! ```text
//! extension.toml       [extension] id, version, api
//! palettes/*.json      terminal palettes, as Settings exports one     ui/src/design/theme-file.ts
//! workflows/*.yaml     named sequences of commands                    workflow.rs
//! commands.toml        single commands with holes in them             workspace_dir.rs
//! ```
//!
//! It is read whole or not at all: a person agrees to a digest of every file, so a listing that
//! left out the one Tervin could not use would ask about a folder it did not describe. A file of
//! no kind above is listed as adding nothing.
//!
//! This module reads and returns values. It copies, writes and starts nothing, and
//! `no_route_here_writes_or_runs_anything` in `workspace_dir.rs` scans it to keep that true.
//! `tervin-app`'s `extensions.rs` is what installs one.

use crate::sidecar_file::is_bidi;
use crate::workflow::{self, Workflow};
use crate::workspace_dir::{
    hex, open_read_only, parse_commands, read_bounded, FileCommand, Kind, Link, Trouble,
    MAX_MEMBER_DEPTH,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::os::fd::{AsFd, OwnedFd};
use std::path::Path;

/// The manifest's name, at the top of the folder.
pub const MANIFEST: &str = "extension.toml";

/// The contract this Tervin speaks. 0 is "may change": 1 is a promise to authors, and the owner has
/// not made it (spec 058, "The owner's to decide", 2).
pub const API: i64 = 0;

/// The most files one extension may hold. The sheet lists every one for a person to read, and
/// past a couple of hundred rows nobody does; it is also what a repository's `.git` runs into.
pub const MAX_FILES: usize = 256;

/// The most bytes all the files may hold. Every installed extension is hashed again each time a
/// picker opens, so this bounds that read; it is a hundred times a large set of palettes.
pub const MAX_TOTAL_BYTES: usize = 4 * 1024 * 1024;

/// The longest id. It becomes a folder's name, and is drawn beside everything the extension adds.
pub const MAX_ID_CHARS: usize = 64;

/// The longest name of a palette or a saved command. The extension's id is drawn after it on
/// one line, and a longer name would push that out of sight.
pub const MAX_NAME_CHARS: usize = 64;

/// `[extension]`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    /// `publisher.name`, lowercase. See [`is_id`].
    pub id: String,
    /// Three whole numbers.
    pub version: String,
    /// The contract it was written for.
    pub api: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ManifestFile {
    extension: Manifest,
    /// Read only to be refused by name: an unknown-key error would tell its author that a key
    /// the plan describes is a misspelling.
    program: Option<toml::Value>,
    asks: Option<toml::Value>,
}

/// A terminal palette, field for field as `ui/src/design/theme-file.ts` writes one.
///
/// Read here as well as there because the sheet says what a file adds before anything is
/// installed. `an_exported_palette_is_one_an_extension_can_carry` binds the two.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Palette {
    pub id: String,
    pub name: String,
    pub note: String,
    pub drawn_for: DrawnFor,
    pub foreground: Colour,
    pub cursor: Colour,
    pub ansi: Ansi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DrawnFor {
    Dark,
    Light,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Ansi {
    pub black: Colour,
    pub red: Colour,
    pub green: Colour,
    pub yellow: Colour,
    pub blue: Colour,
    pub magenta: Colour,
    pub cyan: Colour,
    pub white: Colour,
    pub bright_black: Colour,
    pub bright_red: Colour,
    pub bright_green: Colour,
    pub bright_yellow: Colour,
    pub bright_blue: Colour,
    pub bright_magenta: Colour,
    pub bright_cyan: Colour,
    pub bright_white: Colour,
}

/// `#rgb` or `#rrggbb`, the two spellings `isHexColor` in `contrast.ts` takes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Colour(String);

impl TryFrom<String> for Colour {
    type Error = String;
    fn try_from(text: String) -> Result<Self, String> {
        let hex = text.strip_prefix('#').is_some_and(|digits| {
            matches!(digits.len(), 3 | 6) && digits.bytes().all(|b| b.is_ascii_hexdigit())
        });
        if hex {
            Ok(Self(text))
        } else {
            Err(format!("{text:?} is not a colour. Write it as #rrggbb"))
        }
    }
}

/// What one file adds.
#[derive(Debug, Clone, PartialEq)]
pub enum Adds {
    Manifest,
    Palette(Box<Palette>),
    Workflow(Box<Workflow>),
    Commands(Vec<FileCommand>),
    /// Copied with the rest and read by nothing: a licence, a readme, a kind this Tervin does
    /// not take from an extension.
    Nothing,
}

/// One file of the folder.
#[derive(Debug, Clone, PartialEq)]
pub struct File {
    /// Relative to the folder, `/` between its parts.
    pub path: String,
    pub bytes: Vec<u8>,
    pub adds: Adds,
}

/// A folder read whole.
#[derive(Debug, Clone, PartialEq)]
pub struct Extension {
    pub manifest: Manifest,
    /// Every file, in the order the digest was taken in.
    pub files: Vec<File>,
    /// SHA-256 over every path and every byte, as lowercase hex.
    pub digest: String,
}

/// Whether `text` can be an extension's id: `publisher.name`, in lowercase letters, digits and
/// hyphens. It is used as a folder's name, and nothing this accepts holds a separator, starts
/// with a dot or has two spellings on a case-insensitive disk.
pub fn is_id(text: &str) -> bool {
    text.len() <= MAX_ID_CHARS
        && text.contains('.')
        && text.split('.').all(|part| {
            !part.is_empty()
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

/// Read `text` as an `extension.toml`, or say in one sentence why it cannot be used.
pub fn parse_manifest(text: &str) -> Result<Manifest, String> {
    let file: ManifestFile = toml::from_str(text).map_err(|e| e.to_string())?;
    if file.program.is_some() || file.asks.is_some() {
        return Err(
            "it has a [program] or [asks] section, and this Tervin runs no extension programs \
             yet. Only an extension made of palettes, workflows and saved commands can be \
             installed"
                .into(),
        );
    }
    let manifest = file.extension;
    if !is_id(&manifest.id) {
        return Err(format!(
            "its id is {:?}. An id is a publisher and a name with a dot between them, in \
             lowercase letters, digits and hyphens, at most {MAX_ID_CHARS} characters, such as \
             example-dev.colours",
            manifest.id
        ));
    }
    let parts: Vec<&str> = manifest.version.split('.').collect();
    let number =
        |part: &&str| (1..=9).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_digit());
    if parts.len() != 3 || !parts.iter().all(number) {
        return Err(format!(
            "its version is {:?}. A version is three whole numbers, such as 1.0.0",
            manifest.version
        ));
    }
    if manifest.api != API {
        return Err(format!(
            "it was written for contract {}, and this Tervin speaks contract {API} only. Look \
             for a version of the extension written for {API}, or a Tervin that speaks {}",
            manifest.api, manifest.api
        ));
    }
    Ok(manifest)
}

/// Read the extension in `folder`, following no link, or say why it cannot be used.
///
/// `folder` itself may not be a link either; a caller handed a path a person picked resolves it
/// first.
pub fn read(folder: &Path) -> Result<Extension, String> {
    let root = open_read_only(None, folder, Kind::Directory, Link::Refuse)
        .map_err(|e| format!("The folder could not be opened: {e}."))?;
    let mut found = Vec::new();
    collect(&root, "", 0, &mut found, &mut 0)?;
    // Before anything else is parsed, so a folder that is no extension is refused as that
    // rather than for some file in it.
    let manifest = match found.iter().find(|(path, _)| path == MANIFEST) {
        Some((_, bytes)) => text(bytes)
            .and_then(parse_manifest)
            .map_err(|why| format!("{MANIFEST} cannot be used: {why}."))?,
        None => return Err(format!("That folder has no {MANIFEST} at its top.")),
    };
    found.sort();

    let mut digest = Sha256::new();
    digest.update(b"tervin.extension:1");
    let mut files = Vec::with_capacity(found.len());
    for (path, bytes) in found {
        // Each length first, so no two folders feed the hasher the same bytes.
        for field in [path.as_bytes(), &bytes] {
            digest.update((field.len() as u64).to_le_bytes());
            digest.update(field);
        }
        let adds = adds(&path, &bytes).map_err(|why| format!("{path} cannot be used: {why}."))?;
        files.push(File { path, bytes, adds });
    }

    let mut palettes: Vec<&str> = files
        .iter()
        .filter_map(|f| match &f.adds {
            Adds::Palette(p) => Some(p.id.as_str()),
            _ => None,
        })
        .collect();
    palettes.sort_unstable();
    if let Some(twice) = palettes.windows(2).find(|pair| pair[0] == pair[1]) {
        return Err(format!("Two of its palettes have the id {}.", twice[0]));
    }
    let contributes = |f: &File| match &f.adds {
        Adds::Palette(_) | Adds::Workflow(_) => true,
        Adds::Commands(commands) => !commands.is_empty(),
        Adds::Manifest | Adds::Nothing => false,
    };
    if !files.iter().any(contributes) {
        return Err(
            "It adds nothing: it has no palettes/*.json, no workflows/*.yaml and no command in \
             commands.toml."
                .into(),
        );
    }
    Ok(Extension {
        manifest,
        files,
        digest: hex(digest.finalize()),
    })
}

/// Read every file under `dir`, each reached from the handle of the directory that holds it.
fn collect(
    dir: &OwnedFd,
    prefix: &str,
    depth: usize,
    out: &mut Vec<(String, Vec<u8>)>,
    total: &mut usize,
) -> Result<(), String> {
    use rustix::fs::{statat, AtFlags, Dir, FileType};
    if depth >= MAX_MEMBER_DEPTH {
        return Err(format!(
            "{prefix} is more than {MAX_MEMBER_DEPTH} folders deep, which is as far as Tervin reads."
        ));
    }
    let unread = |name: &str, e: std::io::Error| format!("{name} could not be read: {e}.");
    for entry in Dir::read_from(dir).map_err(|e| unread(prefix, e.into()))? {
        let entry = entry.map_err(|e| unread(prefix, e.into()))?;
        let name = entry
            .file_name()
            .to_str()
            .map_err(|_| format!("A file in {prefix:?} has a name that is not text."))?;
        if name == "." || name == ".." {
            continue;
        }
        let path = format!("{prefix}{name}");
        if !plain(&path) {
            return Err(format!(
                "{path:?} has a control or direction character in its name."
            ));
        }
        let stat =
            statat(dir, name, AtFlags::SYMLINK_NOFOLLOW).map_err(|e| unread(&path, e.into()))?;
        match FileType::from_raw_mode(stat.st_mode) {
            FileType::Directory => {
                let sub = open_read_only(
                    Some(dir.as_fd()),
                    Path::new(name),
                    Kind::Directory,
                    Link::Refuse,
                )
                .map_err(|e| unread(&path, e))?;
                collect(&sub, &format!("{path}/"), depth + 1, out, total)?;
            }
            FileType::RegularFile => {
                if out.len() >= MAX_FILES {
                    return Err(format!(
                        "It holds more than {MAX_FILES} files, a .git folder's included. Pick a \
                         folder with only the extension's own files in it."
                    ));
                }
                let file =
                    open_read_only(Some(dir.as_fd()), Path::new(name), Kind::File, Link::Refuse)
                        .map_err(|e| unread(&path, e))?;
                let bytes = read_bounded(file).map_err(|trouble| match trouble {
                    Trouble::TooLarge { bytes, limit } => {
                        format!(
                            "{path} is {bytes} bytes. Tervin takes at most {limit} in one file."
                        )
                    }
                    Trouble::Unreadable { detail } => {
                        format!("{path} could not be read: {detail}.")
                    }
                    other => format!("{path} could not be read: {other:?}."),
                })?;
                *total += bytes.len();
                if *total > MAX_TOTAL_BYTES {
                    return Err(format!(
                        "Its files are more than {MAX_TOTAL_BYTES} bytes together, which is as much \
                         as Tervin takes."
                    ));
                }
                out.push((path, bytes));
            }
            FileType::Symlink => {
                return Err(format!(
                    "{path} is a link. An extension holds files only, so that what you agree to is \
                     what is in the folder."
                ))
            }
            _ => return Err(format!("{path} is not a file or a folder.")),
        }
    }
    Ok(())
}

/// What the file at `path` adds, or why it cannot be used.
fn adds(path: &str, bytes: &[u8]) -> Result<Adds, String> {
    let ends = |wanted: &[&str]| {
        Path::new(path)
            .extension()
            .is_some_and(|e| wanted.iter().any(|w| e.eq_ignore_ascii_case(w)))
    };
    if path == MANIFEST {
        return Ok(Adds::Manifest);
    }
    if path == "commands.toml" {
        known_command_keys(text(bytes)?)?;
        let commands = parse_commands(text(bytes)?)?;
        for command in &commands {
            named("a command", &command.name)?;
            if !plain(&command.template) {
                return Err(format!(
                    "the command of {:?} is more than one line, or has a control or direction \
                     character in it",
                    command.name
                ));
            }
        }
        no_direction_marks(&commands)?;
        return Ok(Adds::Commands(commands));
    }
    if path.starts_with("workflows/") && ends(&["yaml", "yml"]) {
        let workflow = workflow::parse(text(bytes)?).map_err(|e| e.to_string())?;
        if !workflow.unrecognised.is_empty() {
            return Err(format!(
                "Tervin does not know {}, so what the sheet lists would not be all the file asks for",
                workflow.unrecognised.join(", ")
            ));
        }
        if !plain(&workflow.name) {
            return Err("its name has a control or direction character in it".into());
        }
        no_direction_marks(&workflow)?;
        return Ok(Adds::Workflow(Box::new(workflow)));
    }
    if path.starts_with("palettes/") && ends(&["json"]) {
        let palette: Palette = serde_json::from_str(text(bytes)?).map_err(|e| e.to_string())?;
        // `isThemeId` in `theme-file.ts`: the palette can be exported under its id.
        let id = palette.id.as_bytes();
        let usable = id.len() <= MAX_NAME_CHARS
            && id.first().is_some_and(u8::is_ascii_alphanumeric)
            && id
                .iter()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"-_".contains(b));
        if !usable {
            return Err(format!(
                "its id is {:?}. An id is lowercase letters, digits, - and _, at most \
                 {MAX_NAME_CHARS} characters",
                palette.id
            ));
        }
        named("the palette", &palette.name)?;
        if palette.note.trim().is_empty() || !plain(&palette.note) {
            return Err("its note is empty, or has a control or direction character in it".into());
        }
        return Ok(Adds::Palette(Box::new(palette)));
    }
    Ok(Adds::Nothing)
}

/// Refuse a key a project's `commands.toml` may carry and Tervin ignores: here a person agrees to
/// the file, and `working_directory = "backend"` dropped without a word is not what they read.
fn known_command_keys(text: &str) -> Result<(), String> {
    let file: toml::Table = toml::from_str(text).map_err(|e| e.to_string())?;
    let rows = file.get("command").and_then(toml::Value::as_array);
    let unknown = file.keys().find(|k| *k != "command").or_else(|| {
        rows.into_iter()
            .flatten()
            .filter_map(toml::Value::as_table)
            .flat_map(toml::Table::keys)
            .find(|k| !["name", "command", "description"].contains(&k.as_str()))
    });
    match unknown {
        Some(key) => Err(format!("Tervin does not know its key {key:?}")),
        None => Ok(()),
    }
}

fn text(bytes: &[u8]) -> Result<&str, String> {
    std::str::from_utf8(bytes).map_err(|_| "it is not UTF-8 text".into())
}

/// No control character, no line separator and nothing that reorders text as it is drawn: what
/// a committed layout's command is refused for (`COMMITTED_REFUSED` in `layouts.ts`).
fn plain(text: &str) -> bool {
    !text
        .chars()
        .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}') || is_bidi(c))
}

fn named(what: &str, name: &str) -> Result<(), String> {
    if name.trim().is_empty() || name.chars().count() > MAX_NAME_CHARS || !plain(name) {
        return Err(format!(
            "{what} is named {name:?}. A name is 1 to {MAX_NAME_CHARS} characters, with no \
             control or direction character"
        ));
    }
    Ok(())
}

/// Refuse a direction character in any string of a parsed document: its descriptions, step names
/// and defaults are all drawn beside the extension's id. JSON writes one as it is.
fn no_direction_marks(document: &impl Serialize) -> Result<(), String> {
    let all = serde_json::to_string(document).map_err(|e| e.to_string())?;
    if all.chars().any(is_bidi) {
        return Err("it has a character in it that reverses the direction text is drawn in".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = "[extension]\nid = \"example-dev.colours\"\nversion = \"0.3.0\"\napi = 0\n";
    const EXPORTED: &str = include_str!("../../../ui/src/design/exported-palette.fixture.json");
    const WORKFLOW: &str = "name: Cut a release\nsteps:\n  - command: git tag {{version}}\n  - command: git push --tags\n";
    const COMMANDS: &str = "[[command]]\nname = \"Logs\"\ncommand = \"tail -f {{file}}\"\n";

    fn folder(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, contents) in files {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, contents).unwrap();
        }
        dir
    }

    fn whole() -> tempfile::TempDir {
        folder(&[
            (MANIFEST, GOOD),
            ("palettes/one.json", EXPORTED),
            ("workflows/release.yaml", WORKFLOW),
            ("commands.toml", COMMANDS),
            ("README.md", "read me"),
        ])
    }

    fn refusal(dir: &tempfile::TempDir) -> String {
        read(&dir.path().canonicalize().unwrap()).unwrap_err()
    }

    #[test]
    fn a_manifest_tervin_does_not_understand_is_refused_in_words_that_say_what_to_change() {
        assert_eq!(parse_manifest(GOOD).unwrap().id, "example-dev.colours");
        for (from, to, says) in [
            ("api = 0", "api = 0\nlicence = \"MIT\"", "licence"),
            ("[extension]", "[other]\n[extension]", "other"),
            ("api = 0", "api = 1", "contract 1"),
            ("api = 0", "api = -1", "contract -1"),
            ("api = 0", "", "api"),
            ("0.3.0", "0.3", "three whole numbers"),
            ("0.3.0", "0.3.+1", "three whole numbers"),
            ("0.3.0", "0.3.0-beta", "three whole numbers"),
            ("example-dev.colours", "colours", "publisher"),
            ("example-dev.colours", "../colours", "publisher"),
            ("example-dev.colours", ".colours", "publisher"),
            ("example-dev.colours", "Example.colours", "publisher"),
            ("example-dev.colours", "example/dev.colours", "publisher"),
        ] {
            let said = parse_manifest(&GOOD.replace(from, to)).unwrap_err();
            assert!(said.contains(says), "{to:?} was refused with {said:?}");
        }
    }

    #[test]
    fn a_manifest_with_a_program_or_asks_is_refused_and_says_programs_are_not_run_yet() {
        for section in [
            "[program]\ncommand = [\"x\"]\n",
            "[asks]\n\"read pane.cwd\" = \"why\"\n",
        ] {
            let said = parse_manifest(&format!("{GOOD}{section}")).unwrap_err();
            assert!(said.contains("runs no extension programs yet"), "{said}");
        }
    }

    #[test]
    fn every_file_is_listed_with_what_it_adds() {
        let dir = whole();
        let read = read(&dir.path().canonicalize().unwrap()).unwrap();
        let listed: Vec<_> = read
            .files
            .iter()
            .map(|f| {
                let adds = match &f.adds {
                    Adds::Manifest => "manifest",
                    Adds::Palette(_) => "palette",
                    Adds::Workflow(_) => "workflow",
                    Adds::Commands(_) => "commands",
                    Adds::Nothing => "nothing",
                };
                (f.path.as_str(), adds)
            })
            .collect();
        assert_eq!(
            listed,
            [
                ("README.md", "nothing"),
                ("commands.toml", "commands"),
                (MANIFEST, "manifest"),
                ("palettes/one.json", "palette"),
                ("workflows/release.yaml", "workflow"),
            ]
        );
    }

    #[test]
    fn an_exported_palette_is_one_an_extension_can_carry() {
        let Adds::Palette(palette) = adds("palettes/a.json", EXPORTED.as_bytes()).unwrap() else {
            panic!("not read as a palette");
        };
        // The same document back, so the window's reader takes it as it takes an import.
        assert_eq!(
            serde_json::to_value(&palette).unwrap(),
            serde_json::from_str::<serde_json::Value>(EXPORTED).unwrap()
        );
        for (from, to) in [
            ("#E66B73", "red"),
            ("#E66B73", "#E66B7"),
            ("#E66B73", "url(x)"),
            ("\"cursor\"", "\"curser\""),
            ("\"dark\"", "\"dim\""),
            ("\"tervin-dark\"", "\"../dark\""),
            ("\"Tervin Dark\"", "\"\""),
        ] {
            let edited = EXPORTED.replacen(from, to, 1);
            assert!(adds("palettes/a.json", edited.as_bytes()).is_err(), "{to}");
        }
    }

    #[test]
    fn the_digest_moves_with_any_byte_any_name_and_any_split_between_them() {
        let digest = |files: &[(&str, &str)]| {
            let dir = folder(&[&[(MANIFEST, GOOD), ("commands.toml", COMMANDS)], files].concat());
            read(&dir.path().canonicalize().unwrap()).unwrap().digest
        };
        let all = [
            digest(&[]),
            digest(&[("a", "bc")]),
            digest(&[("ab", "c")]),
            digest(&[("a", "b"), ("c", "")]),
            digest(&[("a", ""), ("b", "c")]),
            digest(&[("a", "bd")]),
        ];
        let distinct: std::collections::BTreeSet<_> = all.iter().collect();
        assert_eq!(distinct.len(), all.len());
        assert_eq!(digest(&[("a", "bc")]), digest(&[("a", "bc")]));
    }

    #[test]
    fn a_link_or_a_special_file_anywhere_refuses_the_folder() {
        use std::os::unix::fs::symlink;
        let outside = folder(&[("secret", "s"), ("dir/x.yaml", WORKFLOW)]);
        for (at, to) in [
            ("notes.md", "secret"),
            ("workflows/out", "dir"),
            ("dangling", "nothing-there"),
        ] {
            let dir = whole();
            symlink(outside.path().join(to), dir.path().join(at)).unwrap();
            assert!(refusal(&dir).contains("is a link"), "{at}");
        }
        let dir = whole();
        let made = std::process::Command::new("/usr/bin/mkfifo")
            .arg(dir.path().join("pipe"))
            .status();
        if made.is_ok_and(|s| s.success()) {
            assert!(refusal(&dir).contains("not a file or a folder"));
        }
        // The folder itself, which a caller resolves before it asks.
        let link = outside.path().join("link");
        let target = whole();
        symlink(target.path(), &link).unwrap();
        assert!(read(&link).is_err());
    }

    #[test]
    fn a_folder_past_a_bound_is_refused_and_not_read_in_part() {
        let dir = whole();
        for i in 0..MAX_FILES {
            std::fs::write(dir.path().join(format!("f{i}")), "").unwrap();
        }
        assert!(refusal(&dir).contains("more than 256 files"));

        let dir = whole();
        std::fs::write(dir.path().join("big"), vec![b'x'; 256 * 1024 + 1]).unwrap();
        assert!(refusal(&dir).starts_with("big is 262145 bytes"));

        let dir = whole();
        for i in 0..16 {
            std::fs::write(dir.path().join(format!("f{i}")), vec![b'x'; 256 * 1024]).unwrap();
        }
        assert!(refusal(&dir).contains("bytes together"));

        let dir = folder(&[(MANIFEST, GOOD), ("a/b/c/d/e.txt", "")]);
        assert!(refusal(&dir).contains("folders deep"));
    }

    #[test]
    fn a_folder_that_adds_nothing_or_holds_a_file_tervin_cannot_use_is_refused_by_name() {
        assert!(refusal(&folder(&[("README.md", "x")])).contains("no extension.toml"));
        assert!(refusal(&folder(&[(MANIFEST, GOOD), ("README.md", "x")])).contains("adds nothing"));
        assert!(
            refusal(&folder(&[(MANIFEST, GOOD), ("commands.toml", "")])).contains("adds nothing")
        );
        let one = [(MANIFEST, GOOD), ("workflows/a.yaml", "name: x")];
        assert!(refusal(&folder(&one)).starts_with("workflows/a.yaml cannot be used"));
        let twice = [
            (MANIFEST, GOOD),
            ("palettes/a.json", EXPORTED),
            ("palettes/b.json", EXPORTED),
        ];
        assert!(refusal(&folder(&twice)).contains("have the id tervin-dark"));
    }

    #[test]
    fn a_key_tervin_would_ignore_refuses_the_file_and_is_named() {
        let row = "[[command]]\nname = \"Build\"\ncommand = \"cargo build\"\n";
        assert!(adds("commands.toml", row.as_bytes()).is_ok());
        for extra in [
            "working_directory = \"backend\"\n",
            "[shell]\nis = \"zsh\"\n",
        ] {
            let why = adds("commands.toml", format!("{row}{extra}").as_bytes()).unwrap_err();
            assert!(why.contains("does not know"), "{why}");
        }
        let workflow = "name: x\ncommand: ls\nenvironment: prod\n";
        let why = adds("workflows/x.yaml", workflow.as_bytes()).unwrap_err();
        assert!(why.contains("environment"), "{why}");
        // A project's file keeps the reading it had.
        assert_eq!(
            parse_commands(&format!("{row}cwd = \"x\"\n"))
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn a_line_that_hides_part_of_itself_is_refused() {
        for template in ["ls\\nrm -rf ~", "ls \\u202Egnp.exe", "ls \\u001b[2K"] {
            let file = format!("[[command]]\nname = \"x\"\ncommand = \"{template}\"\n");
            assert!(
                adds("commands.toml", file.as_bytes()).is_err(),
                "{template}"
            );
        }
        let step =
            "name: x\ncommand: ls {{a}}\narguments:\n  - name: a\n    default_value: \"\\u202Ex\"\n";
        assert!(adds("workflows/x.yaml", step.as_bytes()).is_err());
    }
}
