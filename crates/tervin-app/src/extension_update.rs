//! What an update to an installed extension changes, for the sheet that asks about it (spec 058,
//! slice 7).
//!
//! Nothing here connects, installs or decides: `extensions.rs` hands over the copy that is in use
//! and the files that were read, and draws what comes back before the person takes or leaves them.
//! What is newly asked for is said first, because a long diff is where one more ask goes unread.

use crate::extension_git::{self, Way};
use crate::extension_program::{self, AskView, ConfinementView};
use crate::extensions::Source;
use block_engine::extension::{Adds, Ask, Extension, File};
use block_engine::Store;
use git_service::Hunk;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

/// The most bytes of both sides that are compared. Four files at the most one may hold, which is
/// already more than a person reads before a press.
const MAX_COMPARED: usize = 1024 * 1024;

/// The most lines drawn for one sheet, context included. Each is five elements of the page, and
/// past this a person is scrolling and not reading.
const MAX_LINES: usize = 4000;

/// The most characters drawn by their name, each an element of its own: five for every line at
/// [`MAX_LINES`], which is a deeply indented file of tabs.
const MAX_NAMED: usize = 5 * MAX_LINES;

/// Whether the files are still from whom the installed ones are from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Publisher {
    /// The same folder on this Mac.
    SameFolder,
    /// GitHub's number for the repository is the one Tervin last read for it.
    SameRepository,
    /// GitHub's number is another one: the name is somebody else's now, or was made again.
    AnotherRepository,
    /// The installed files are from another address or folder than these.
    Elsewhere,
    /// The same address, and no number on one side or the other to say whose it is.
    NotKnown,
}

#[derive(Debug, Serialize)]
pub struct Changes {
    /// The version in use.
    pub version: String,
    pub publisher: Publisher,
    /// Where the installed files are from, where that is recorded.
    pub from: Option<Source>,
    /// What it asks for and the installed version does not.
    pub asks: Vec<NewAsk>,
    /// What the installed version asks for and this one does not.
    pub dropped: Vec<&'static str>,
    /// What it would reach that the installed version does not: the network, or everything.
    pub wider: Option<ConfinementView>,
    /// Its command, where that is another one, came or went.
    pub command: Option<Command>,
    /// Every file that differs, the manifest and the program first.
    pub files: Vec<FileChange>,
    /// Why no text was compared, where Git could not do it.
    pub not_compared: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NewAsk {
    #[serde(flatten)]
    pub ask: AskView,
    /// Whether the person switched this one off before, which an update does not undo.
    pub off: bool,
}

#[derive(Debug, Serialize)]
pub struct Command {
    pub was: Option<String>,
    pub now: Option<String>,
}

/// One side of a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Side {
    pub bytes: usize,
    pub sha256: String,
    pub executable: bool,
}

#[derive(Debug, Serialize)]
pub struct FileChange {
    pub path: String,
    /// `None` for a file that is new.
    pub was: Option<Side>,
    /// `None` for one that is gone.
    pub now: Option<Side>,
    pub shown: Shown,
    pub hunks: Vec<Hunk>,
}

/// What is drawn of a file besides its name and hashes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Shown {
    /// All of its difference is in `hunks`.
    Text,
    /// The same bytes: only whether it can be run is different.
    SameBytes,
    /// One side is not text.
    NotText,
    /// Past a bound of this module.
    TooLong,
    /// Git could not compare it, for the reason beside the list.
    NotCompared,
}

fn publisher(from: Option<&Source>, now: &Source) -> Publisher {
    match (from, now) {
        // Only where the files installed are from is missing, so there is nothing to compare.
        (None, _) => Publisher::NotKnown,
        (Some(Source::Git(was)), Source::Git(now)) => match (was.repository, now.repository) {
            (Some(was), Some(now)) if was == now => Publisher::SameRepository,
            (Some(_), Some(_)) => Publisher::AnotherRepository,
            _ if was.address == now.address => Publisher::NotKnown,
            _ => Publisher::Elsewhere,
        },
        (Some(was), now) if was == now => Publisher::SameFolder,
        _ => Publisher::Elsewhere,
    }
}

/// `now`, with the number last known for that address where this read has none: forgetting it would
/// make the next change of owner one nobody can see.
pub(crate) fn with_the_number_known_before(mut now: Source, before: Option<&Source>) -> Source {
    if let (Source::Git(now), Some(Source::Git(before))) = (&mut now, before) {
        if now.repository.is_none() && now.address == before.address {
            now.repository = before.repository;
        }
    }
    now
}

pub(crate) fn sha256_of(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn side(file: &File) -> Side {
    Side {
        bytes: file.bytes.len(),
        sha256: sha256_of(&file.bytes),
        executable: file.executable,
    }
}

/// A NUL is valid UTF-8 and in no text file, which is how Git tells them apart too.
fn is_text(file: &File) -> bool {
    !file.bytes.contains(&0) && std::str::from_utf8(&file.bytes).is_ok()
}

/// What `now` changes about `was`, the copy in use, which came `from` there.
pub(crate) fn changes(
    store: &Store,
    was: &Extension,
    from: Option<Source>,
    now: &Extension,
    source: &Source,
    way: &Way,
) -> Changes {
    let id = &was.manifest.id;
    let asks = |of: &Extension| {
        let program = of.manifest.program.as_ref();
        program.map_or_else(Vec::new, extension_program::asks_of)
    };
    let (old_asks, new_asks) = (asks(was), asks(now));
    let has = |asks: &[AskView], name: &str| asks.iter().any(|ask| ask.ask == name);
    let command = |of: &Extension| extension_program::view(of).map(|program| program.command);
    let (old_command, new_command) = (command(was), command(now));
    let mut changed = Changes {
        version: was.manifest.version.clone(),
        publisher: publisher(from.as_ref(), source),
        from,
        dropped: old_asks
            .iter()
            .map(|ask| ask.ask)
            .filter(|name| !has(&new_asks, name))
            .collect(),
        asks: new_asks
            .into_iter()
            .filter(|ask| !has(&old_asks, ask.ask))
            .map(|ask| NewAsk {
                off: Ask::named(ask.ask)
                    .is_some_and(|known| !extension_program::allowed(store, id, known)),
                ask,
            })
            .collect(),
        wider: extension_program::wider(was, now),
        command: (old_command != new_command).then_some(Command {
            was: old_command,
            now: new_command,
        }),
        files: Vec::new(),
        not_compared: None,
    };
    files(&mut changed, was, now, way);
    changed
}

/// Fill in which files differ and how.
fn files(changed: &mut Changes, was: &Extension, now: &Extension, way: &Way) {
    let mut paths: BTreeMap<(bool, &str), extension_git::Sides<'_, File>> = BTreeMap::new();
    // The bounds are spent in this order, so what they leave out is never the manifest or the
    // program for the sake of a readme.
    let key = |file: &File| !matches!(file.adds, Adds::Manifest | Adds::Program);
    let last = |path: &str| {
        let both = was.files.iter().chain(&now.files);
        both.filter(|file| file.path == path).all(key)
    };
    for file in &was.files {
        paths.entry((last(&file.path), &file.path)).or_default().0 = Some(file);
    }
    for file in &now.files {
        paths.entry((last(&file.path), &file.path)).or_default().1 = Some(file);
    }
    let bytes = |file: &Option<&File>| file.map_or(0, |file| file.bytes.len());
    let mut compared = 0;
    let (mut pairs, mut places) = (Vec::new(), Vec::new());
    for ((_, path), (old, new)) in paths {
        let same_bytes = old.map(|f| &f.bytes) == new.map(|f| &f.bytes);
        if same_bytes && old.map(|f| f.executable) == new.map(|f| f.executable) {
            continue;
        }
        let size = bytes(&old) + bytes(&new);
        let shown = if same_bytes {
            Shown::SameBytes
        } else if ![old, new].into_iter().flatten().all(is_text) {
            Shown::NotText
        } else if compared + size > MAX_COMPARED {
            Shown::TooLong
        } else {
            compared += size;
            pairs.push((old.map(|f| &f.bytes[..]), new.map(|f| &f.bytes[..])));
            places.push(changed.files.len());
            Shown::Text
        };
        changed.files.push(FileChange {
            path: path.to_string(),
            was: old.map(side),
            now: new.map(side),
            shown,
            hunks: Vec::new(),
        });
    }
    let mut found = match extension_git::diffs(&pairs, way) {
        Ok(found) => found,
        Err(why) => {
            for at in places {
                changed.files[at].shown = Shown::NotCompared;
            }
            changed.not_compared = Some(why.message);
            return;
        }
    };
    let (mut drawn, mut named) = (0, 0);
    for (pair, at) in places.into_iter().enumerate() {
        let file = &mut changed.files[at];
        let Some(hunks) = found.remove(&pair) else {
            // These bytes differ, so an empty comparison would be a false one.
            file.shown = Shown::NotCompared;
            continue;
        };
        let lines: usize = hunks.iter().map(|hunk| hunk.lines.len()).sum();
        // At least the ones `visibleRuns` names: controls, tabs among them, and what is neither
        // ASCII nor a letter or digit.
        let names = |c: char| c.is_control() || !(c.is_ascii() || c.is_alphanumeric());
        let text = hunks.iter().flat_map(|hunk| &hunk.lines);
        let marks: usize = text
            .map(|line| line.content.chars().filter(|c| names(*c)).count())
            .sum();
        if drawn + lines > MAX_LINES || named + marks > MAX_NAMED {
            file.shown = Shown::TooLong;
            continue;
        }
        drawn += lines;
        named += marks;
        file.hunks = hunks;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::extension;
    use std::os::unix::fs::PermissionsExt;

    const HEAD: &str = "[extension]\nid = \"example-dev.x\"\nversion = \"1.0.0\"\napi = 0\n";
    const DATA: (&str, &[u8]) = (
        "commands.toml",
        b"[[command]]\nname = \"L\"\ncommand = \"ls\"\n",
    );

    /// A real folder of `files`, read as an install reads one. A name under `bin/` can be run.
    fn made(manifest: &str, files: &[(&str, &[u8])]) -> Extension {
        let held = tempfile::tempdir().unwrap();
        let root = held.path().canonicalize().unwrap();
        let manifest = ("extension.toml", manifest.as_bytes());
        for (path, bytes) in files.iter().chain([&manifest, &DATA]) {
            let to = root.join(path);
            std::fs::create_dir_all(to.parent().unwrap()).unwrap();
            std::fs::write(&to, bytes).unwrap();
            let mode = if path.starts_with("bin/") {
                0o755
            } else {
                0o644
            };
            std::fs::set_permissions(&to, std::fs::Permissions::from_mode(mode)).unwrap();
        }
        extension::read(&root).unwrap()
    }

    fn compared(store: &Store, was: &Extension, now: &Extension) -> Changes {
        let folder = Source::Folder {
            folder: "/x".into(),
        };
        let way = Way::default();
        changes(store, was, Some(folder.clone()), now, &folder, &way)
    }

    fn program(command: &str, asks: &[&str]) -> String {
        let asks: String = asks.iter().map(|a| format!("{a:?} = \"why\"\n")).collect();
        format!("{HEAD}[program]\ncommand = {command}\n[asks]\n{asks}")
    }

    #[test]
    fn a_new_ask_a_first_program_and_a_changed_command_are_each_named_and_a_switched_off_one_is_off(
    ) {
        let store = Store::open_in_memory().unwrap();
        let run: (&str, &[u8]) = ("bin/run", b"#!/bin/sh\n");
        let data = made(HEAD, &[]);
        let one = made(
            &program("[\"bin/run\"]", &["show row", "show form"]),
            &[run],
        );
        let two = made(
            &program("[\"bin/run\", \"--all\"]", &["show row", "read pane.cwd"]),
            &[run],
        );
        let first = compared(&store, &data, &one);
        let command = first.command.unwrap();
        assert_eq!(
            (command.was, command.now.as_deref()),
            (None, Some("bin/run"))
        );
        assert_eq!(first.asks.len(), 2);

        let names = |changes: &Changes| -> Vec<(&str, bool)> {
            changes
                .asks
                .iter()
                .map(|new| (new.ask.ask, new.off))
                .collect()
        };
        let next = compared(&store, &one, &two);
        assert_eq!(names(&next), [("read pane.cwd", false)]);
        assert_eq!(next.dropped, ["show form"]);
        let command = next.command.as_ref().unwrap();
        assert_eq!(command.now.as_deref(), Some("bin/run --all"));
        let key = format!("{}example-dev.x", extension_program::WITHDRAWN_PREFIX);
        store.kv_set(&key, "[\"read pane.cwd\"]").unwrap();
        assert_eq!(
            names(&compared(&store, &one, &two)),
            [("read pane.cwd", true)]
        );
        assert!(compared(&store, &one, &one).command.is_none());
    }

    #[test]
    fn what_would_reach_more_than_the_version_in_use_is_said_and_less_is_not() {
        let store = Store::open_in_memory().unwrap();
        let of = |key: &str| {
            let manifest = format!("{HEAD}[program]\ncommand = [\"bin/run\"]\n{key}");
            made(&manifest, &[("bin/run", b"#!/bin/sh\n")])
        };
        let (data, full) = (made(HEAD, &[]), of(""));
        let network = of("network = \"Asks the cluster\"");
        let free = of("unconfined = \"Reads your files\"");
        let says = |was: &Extension, now: &Extension| {
            let wider = compared(&store, was, now).wider?;
            Some((wider.network, wider.unconfined))
        };
        let network_said = Some((Some("Asks the cluster".to_string()), None));
        let free_said = Some((None, Some("Reads your files".to_string())));
        for was in [&data, &full] {
            assert_eq!(says(was, &network), network_said);
            assert_eq!(says(was, &free), free_said);
        }
        assert_eq!(says(&network, &free), free_said);
        for (was, now) in [
            (&data, &full),
            (&network, &full),
            (&free, &network),
            (&free, &free),
            (&free, &data),
        ] {
            assert_eq!(says(was, now), None);
        }
    }

    #[test]
    fn what_is_not_text_and_what_can_now_be_run_are_said_and_a_line_ending_is_a_difference() {
        let store = Store::open_in_memory().unwrap();
        let was = made(
            HEAD,
            &[
                ("logo.png", b"\x89PNG\0one"),
                ("notes", b"a\r\nb\r\n"),
                (".gitattributes", b"* -diff\n"),
                ("latin", b"caf\xe9"),
            ],
        );
        let now = made(
            HEAD,
            &[
                ("logo.png", b"\x89PNG\0two"),
                ("notes", b"a\nb\r\n"),
                (".gitattributes", b"* binary\n"),
                ("latin", b"cafe"),
            ],
        );
        let changes = compared(&store, &was, &now);
        let shown: Vec<_> = changes
            .files
            .iter()
            .map(|f| (&f.path[..], f.shown))
            .collect();
        assert_eq!(
            shown,
            [
                (".gitattributes", Shown::Text),
                ("latin", Shown::NotText),
                ("logo.png", Shown::NotText),
                ("notes", Shown::Text)
            ]
        );
        let logo = &changes.files[2];
        let hash = |side: &Option<Side>| side.as_ref().unwrap().sha256.clone();
        assert_ne!(hash(&logo.was), hash(&logo.now));
        assert_eq!(hash(&logo.was).len(), 64);
        assert!(logo.hunks.is_empty());
        let notes = &changes.files[3].hunks[0].lines;
        assert_eq!((&notes[0].content[..], &notes[1].content[..]), ("a\r", "a"));

        let can = made(HEAD, &[("bin/tool", b"x")]);
        let mut cannot = can.clone();
        cannot.files.iter_mut().for_each(|f| f.executable = false);
        let bit = compared(&store, &cannot, &can);
        assert_eq!(bit.files.len(), 1);
        assert_eq!(bit.files[0].shown, Shown::SameBytes);
        let sides = [&bit.files[0].was, &bit.files[0].now];
        assert_eq!(sides.map(|s| s.as_ref().unwrap().executable), [false, true]);
    }

    #[test]
    fn past_a_bound_a_file_is_named_and_said_not_to_be_shown_and_the_manifest_is_first() {
        let store = Store::open_in_memory().unwrap();
        let long = "x\n".repeat(MAX_LINES);
        let tabs = "\t".repeat(MAX_NAMED + 1);
        let wide = vec![b'y'; 250 * 1024];
        let files: Vec<(String, &[u8])> = (0..5)
            .map(|n| (format!("wide{n}"), &wide[..]))
            .chain([
                ("a-long".to_string(), long.as_bytes()),
                ("b-tabs".to_string(), tabs.as_bytes()),
            ])
            .collect();
        let files: Vec<(&str, &[u8])> = files.iter().map(|(p, b)| (&p[..], *b)).collect();
        let was = made(HEAD, &[]);
        let now = made(&HEAD.replace("1.0.0", "2.0.0"), &files);
        let changes = compared(&store, &was, &now);
        let shown: Vec<_> = changes
            .files
            .iter()
            .map(|f| (&f.path[..], f.shown))
            .collect();
        assert_eq!(shown[0], ("extension.toml", Shown::Text));
        // It is one line over what is left once the manifest is drawn.
        assert_eq!(shown[1], ("a-long", Shown::TooLong));
        assert_eq!(shown[2], ("b-tabs", Shown::TooLong));
        // And over what is handed to Git.
        assert_eq!(shown[5], ("wide2", Shown::Text));
        assert_eq!(shown[7], ("wide4", Shown::TooLong));
        assert!(changes.files[7].hunks.is_empty() && changes.files[7].now.is_some());
    }

    #[test]
    fn a_text_git_could_not_compare_is_never_said_to_be_the_same() {
        let was = made(HEAD, &[("a", b"1")]);
        let now = made(HEAD, &[("a", b"2")]);
        let folder = Source::Folder {
            folder: "/x".into(),
        };
        let way = Way::nowhere();
        let store = Store::open_in_memory().unwrap();
        let changes = changes(&store, &was, None, &now, &folder, &way);
        assert_eq!(changes.publisher, Publisher::NotKnown);
        assert_eq!(changes.files[0].shown, Shown::NotCompared);
        assert!(changes.not_compared.is_some());
    }
}
