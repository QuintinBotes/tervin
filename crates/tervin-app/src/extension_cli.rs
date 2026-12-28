//! `tervin extension new|check|pack`: what a person who writes an extension needs before anybody
//! installs it (spec 058, slice 8). `catalogue` is dispatched here too, and is
//! `extension_listing.rs`.
//!
//! The folder is read by `block_engine::extension::read`, which is what the app's own sheet reads
//! one with, so a refusal here is the sentence a person installing it would get. Nothing here needs
//! a running Tervin, opens its database or runs anything in the folder, and `catalogue` alone
//! connects.

use crate::extension_listing::{self, Write as WriteList};
use crate::extensions::{files_of, read_folder, same_folder};
use crate::{cli, extension_program};
use block_engine::extension::{check_id, Adds, Extension, File, API, MANIFEST};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

/// The two examples, which `new` writes under an id of the person's own. One text and not a
/// template beside it: what a new extension starts as is what the tests install and start.
const DATA: &[(&str, &str)] = &[
    (
        MANIFEST,
        include_str!("../../../examples/extensions/evening/extension.toml"),
    ),
    (
        "commands.toml",
        include_str!("../../../examples/extensions/evening/commands.toml"),
    ),
    (
        "palettes/evening.json",
        include_str!("../../../examples/extensions/evening/palettes/evening.json"),
    ),
    (
        "workflows/end-of-day.yaml",
        include_str!("../../../examples/extensions/evening/workflows/end-of-day.yaml"),
    ),
];
const PROGRAM: &[(&str, &str)] = &[
    (
        MANIFEST,
        include_str!("../../../examples/extensions/disk-space/extension.toml"),
    ),
    (
        "bin/disk-space",
        include_str!("../../../examples/extensions/disk-space/bin/disk-space"),
    ),
];

type Answer = Result<String, String>;

pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != cli::WORD_EXTENSION {
        return None;
    }
    let usage = |problem: &str| {
        if !problem.is_empty() {
            eprintln!("tervin extension: {problem}\n");
        }
        eprintln!("{}", cli::word_usage(&cli::EXTENSION));
        Some(cli::EXIT_USAGE)
    };
    let Some((verb, rest)) = rest.split_first() else {
        return usage("");
    };
    let answer = match verb.as_str() {
        cli::VERB_EXTENSION_NEW => match asked(rest) {
            Ok((folder, id, program)) => new(Path::new(folder), id, program),
            Err(problem) => return usage(&problem),
        },
        cli::VERB_EXTENSION_CHECK | cli::VERB_EXTENSION_PACK => {
            let [folder] = rest else {
                return usage(&format!("`{verb}` needs one folder, and nothing else."));
            };
            if verb == cli::VERB_EXTENSION_CHECK {
                check(Path::new(folder))
            } else {
                std::env::current_dir()
                    .map_err(|e| format!("Tervin could not tell which directory this is: {e}."))
                    .and_then(|here| pack(Path::new(folder), &here))
            }
        }
        cli::VERB_EXTENSION_CATALOGUE => match asked_of_a_catalogue(rest) {
            Ok((folder, write)) => {
                extension_listing::run(Path::new(folder), write.as_ref(), &Default::default())
            }
            Err(problem) => return usage(&problem),
        },
        _ => return usage(""),
    };
    Some(match answer {
        Ok(said) => {
            print!("{}", shown(&said));
            cli::EXIT_OK
        }
        Err(why) => {
            eprintln!("{}", shown(&why));
            cli::EXIT_FAILED
        }
    })
}

/// The folder, the id and whether it has a program, in any order.
fn asked(rest: &[String]) -> Result<(&str, &str, bool), String> {
    let (mut folders, mut id, mut program) = (Vec::new(), None, false);
    let mut words = rest.iter().map(String::as_str);
    while let Some(word) = words.next() {
        match word {
            cli::ID_FLAG => id = words.next(),
            cli::PROGRAM_FLAG => program = true,
            flag if flag.starts_with('-') => return Err(format!("`new` does not take {flag}.")),
            folder => folders.push(folder),
        }
    }
    let id = id.ok_or("`new` needs --id and an id after it, such as example-dev.colours.")?;
    let [folder] = folders[..] else {
        return Err("`new` needs one folder.".into());
    };
    Ok((folder, id, program))
}

/// The folder, and what `--write` and `--at-once` say, in any order.
fn asked_of_a_catalogue(rest: &[String]) -> Result<(&str, Option<WriteList<'_>>), String> {
    let (mut folders, mut key, mut at_once) = (Vec::new(), None, Vec::new());
    let mut words = rest.iter().map(String::as_str);
    while let Some(word) = words.next() {
        let mut after = |what: &str| {
            let next = words.next().filter(|next| !next.starts_with('-'));
            next.ok_or_else(|| format!("{word} needs {what} after it."))
        };
        match word {
            cli::WRITE_FLAG => key = Some(after("the fingerprint of the catalogue's key")?),
            cli::AT_ONCE_FLAG => at_once.push(after("an id")?),
            flag if flag.starts_with('-') => {
                return Err(format!("`catalogue` does not take {flag}."))
            }
            folder => folders.push(folder),
        }
    }
    let [folder] = folders[..] else {
        return Err("`catalogue` needs one folder.".into());
    };
    match key {
        Some(key) => Ok((folder, Some(WriteList { key, at_once }))),
        None if at_once.is_empty() => Ok((folder, None)),
        None => Err("--at-once is for --write.".into()),
    }
}

/// Text from the folder as a terminal is safe to be given it: a file's name, a command or a
/// parser's quote of a line can hold a sequence the terminal would act on.
fn shown(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if c == '\n' || block_engine::extension::plain_char(c) {
            out.push(c);
        } else {
            out.extend(c.escape_unicode());
        }
    }
    out
}

fn new(folder: &Path, id: &str, program: bool) -> Answer {
    check_id(id).map_err(|why| format!("Nothing was written: {why}."))?;
    // It fails where there is anything, a link that leads nowhere included, so nothing is written
    // over and no file of the person's ends up among these.
    std::fs::create_dir(folder).map_err(|e| {
        format!(
            "Tervin could not make {}: {e}. Nothing was written.",
            folder.display()
        )
    })?;
    let files = if program { PROGRAM } else { DATA };
    for (path, text) in files {
        let text = match *path {
            MANIFEST => with_id(text, id),
            _ => text.to_string(),
        };
        let mode = if path.starts_with("bin/") {
            0o755
        } else {
            0o644
        };
        let to = folder.join(path);
        to.parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|()| write_new(&to, text.as_bytes(), mode))
            .map_err(|e| format!("Tervin could not write {}: {e}.", to.display()))?;
    }
    let mut said = format!("Made {}:\n", folder.display());
    for (path, _) in files {
        said.push_str(&format!("  {path}\n"));
    }
    said.push_str(
        "Read it with `tervin extension check`. To use it: Settings, Advanced, Extensions, \
         Install from a folder.\n",
    );
    Ok(said)
}

/// The example's manifest under another id: the one line that starts with `id = `.
fn with_id(manifest: &str, id: &str) -> String {
    let lines = manifest.lines().map(|line| {
        if line.starts_with("id = ") {
            format!("id = \"{id}\"\n")
        } else {
            format!("{line}\n")
        }
    });
    lines.collect()
}

/// Write a file that is not there yet, and leave none that is half written.
fn write_new(to: &Path, bytes: &[u8], mode: u32) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    let mut file = options.write(true).create_new(true).mode(mode).open(to)?;
    file.write_all(bytes).inspect_err(|_| {
        let _ = std::fs::remove_file(to);
    })
}

fn read(folder: &Path) -> Result<(std::path::PathBuf, Extension), String> {
    read_folder(folder).map_err(|e| e.message)
}

fn check(folder: &Path) -> Answer {
    let (_, read) = read(folder)?;
    let mut said = describe(&read);
    said.push_str(&format!(
        "Nothing in this folder stops Tervin from installing it. Contract {API} may change, and nobody has reviewed the \
         files.\n"
    ));
    Ok(said)
}

/// What each file of an extension adds, what its program may ask for, its digest and the warnings.
pub(crate) fn describe(read: &Extension) -> String {
    let manifest = &read.manifest;
    let mut said = format!("{} {}\n\n", manifest.id, manifest.version);
    for file in files_of(read) {
        let adds = match (file.adds, &file.name) {
            ("manifest", _) => "names the extension".to_string(),
            ("program", _) => "the program it runs".to_string(),
            ("nothing", _) => "adds nothing; it is copied with the rest".to_string(),
            (adds, Some(name)) => format!("{adds} “{name}”"),
            (_, None) => "saved commands".to_string(),
        };
        let run = if file.executable { ", can be run" } else { "" };
        said.push_str(&format!(
            "{} ({} bytes{run}): {adds}\n",
            file.path, file.bytes
        ));
        for command in file.commands {
            let name = command.name.map(|n| format!("{n}: ")).unwrap_or_default();
            said.push_str(&format!("    {name}{}\n", command.command));
        }
    }
    if let Some(program) = extension_program::view(read) {
        said.push_str(&format!(
            "\nIt runs a program on the press of the person who installs it: {}\n",
            program.command
        ));
        said.push_str(
            &match (program.confinement.unconfined, program.confinement.network) {
                (Some(why), _) => {
                    format!(
                        "Nothing keeps it from their files or the network. Your reason: {why}\n"
                    )
                }
                (None, Some(why)) => format!(
                "macOS is to keep it from their files. It can use the network. Your reason: {why}\n"
            ),
                (None, None) => {
                    "macOS is to keep it from their files and the network.\n".to_string()
                }
            },
        );
        for ask in program.asks {
            said.push_str(&format!(
                "It may ask Tervin to “{}”. {} Your reason: {}\n",
                ask.ask, ask.means, ask.reason
            ));
        }
    }
    said.push_str(&format!(
        "\nSHA-256 over every name, every byte and which files can be run:\n{}\n\n",
        read.digest
    ));
    for warning in warnings(read) {
        said.push_str(&format!("Warning: {warning}\n"));
    }
    said
}

/// What an author most likely did not mean, and only where it is certain.
fn warnings(read: &Extension) -> Vec<String> {
    let mut out = Vec::new();
    for File { path, adds, .. } in &read.files {
        if path.split('/').any(|part| part.starts_with('.')) {
            out.push(format!(
                "{path} is hidden. It is listed to the person and copied, and a change to it \
                 changes the digest."
            ));
        }
        for (folder, taken) in [("palettes/", ".json"), ("workflows/", ".yaml or .yml")] {
            if *adds == Adds::Nothing && path.starts_with(folder) {
                out.push(format!(
                    "{path} adds nothing: a file in {folder} is read only when its name ends in \
                     {taken}."
                ));
            }
        }
    }
    if let Some(program) = &read.manifest.program {
        if program.asks.is_empty() {
            out.push(
                "Its program asks Tervin for nothing, so nothing from it is shown but its log."
                    .into(),
            );
        }
    }
    out
}

fn pack(folder: &Path, into: &Path) -> Answer {
    let (folder, read) = read(folder)?;
    let into = into
        .canonicalize()
        .map_err(|e| format!("Tervin could not open {}: {e}.", into.display()))?;
    if into.ancestors().any(|above| same_folder(above, &folder)) {
        return Err(
            "This directory is in the extension's own folder, where the archive would become one \
             of its files and change its digest. Run this from somewhere else."
                .into(),
        );
    }
    // To `tar` on a Mac such a file is metadata of the one beside it, and never comes back out.
    let apart = |file: &&File| file.path.split('/').any(|part| part.starts_with("._"));
    if let Some(file) = read.files.iter().find(apart) {
        return Err(format!(
            "{} has a name that tar on a Mac does not unpack as a file, so the archive would not \
             give back what the digest covers. Delete it or give it another name. Nothing was \
             written.",
            file.path
        ));
    }
    let bytes = archive(&read.files)?;
    let to = into.join(format!(
        "{}-{}.tar",
        read.manifest.id, read.manifest.version
    ));
    write_new(&to, &bytes, 0o644).map_err(|e| {
        format!(
            "Tervin could not write {}: {e}. It writes over nothing.",
            to.display()
        )
    })?;
    let hash: String = Sha256::digest(&bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    Ok(format!(
        "Wrote {} ({} files, {} bytes).\n\
         SHA-256 of the archive: {hash}\n\
         SHA-256 the install sheet shows: {}\n\
         Tervin does not install from an archive yet. Somebody unpacks it and installs the folder.\n",
        to.display(),
        read.files.len(),
        bytes.len(),
        read.digest
    ))
}

/// The files as an uncompressed ustar archive, which `tar` reads on every Mac.
///
/// The same files give the same bytes: they come in the digest's order, the only mode told is the
/// executable bit the digest covers, and the owner, the group and the time are 0. Written here
/// because it is one header for each file, and not compressed because a compressor's output changes
/// with its version.
fn archive(files: &[File]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for file in files {
        let (prefix, name) = split_name(&file.path).ok_or_else(|| {
            format!(
                "{} is too long a name for the archive, which holds 100 bytes, or 155 for the \
                 folders and 100 for the rest. Nothing was written.",
                file.path
            )
        })?;
        let mode = if file.executable {
            "0000755"
        } else {
            "0000644"
        };
        let size = format!("{:011o}", file.bytes.len());
        let mut header = [0u8; 512];
        for (at, text) in [
            (0, name),
            (100, mode),
            (108, "0000000"),
            (116, "0000000"),
            (124, &size),
            (136, "00000000000"),
            // The sum is taken with its own field as spaces.
            (148, "        "),
            (156, "0"),
            (257, "ustar\u{0}00"),
            (345, prefix),
        ] {
            header[at..at + text.len()].copy_from_slice(text.as_bytes());
        }
        let sum: u32 = header.iter().map(|b| u32::from(*b)).sum();
        header[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
        out.extend(header);
        out.extend(&file.bytes);
        out.resize(out.len().next_multiple_of(512), 0);
    }
    // Two empty blocks end it.
    out.resize(out.len() + 1024, 0);
    Ok(out)
}

/// A path as ustar holds it: whole in 100 bytes, or cut at a `/` with at most 155 before it.
fn split_name(path: &str) -> Option<(&str, &str)> {
    if path.len() <= 100 {
        return Some(("", path));
    }
    path.match_indices('/')
        .map(|(at, _)| (&path[..at], &path[at + 1..]))
        .find(|(prefix, name)| prefix.len() <= 155 && name.len() <= 100)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::process::Command;

    fn example(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../examples/extensions")
            .join(name)
    }

    /// What the window's sheet says of `folder`, with nothing installed.
    fn inspected(root: &Path, folder: &Path) -> crate::commands::Result<crate::extensions::Sheet> {
        let store = block_engine::Store::open_in_memory().unwrap();
        crate::extensions::inspect(&store, root, folder, &Default::default())
    }

    #[test]
    fn both_examples_are_ones_tervin_installs_and_draw_no_warning() {
        for (name, kinds) in [
            (
                "evening",
                &["commands", "manifest", "palette", "workflow"][..],
            ),
            ("disk-space", &["manifest", "program"]),
        ] {
            let (_, read) = read(&example(name)).unwrap();
            assert_eq!(read.manifest.id, format!("tervin-examples.{name}"));
            assert_eq!(warnings(&read), Vec::<String>::new());
            let mut adds: Vec<_> = files_of(&read).iter().map(|f| f.adds).collect();
            adds.sort_unstable();
            assert_eq!(adds, kinds);
        }
    }

    #[test]
    fn new_writes_the_example_under_the_persons_id_and_never_over_anything() {
        let held = tempfile::tempdir().unwrap();
        for (name, program) in [("evening", false), ("disk-space", true)] {
            let folder = held.path().join(name);
            new(&folder, "example-dev.mine", program).unwrap();
            let (_, made) = read(&folder).unwrap();
            let (_, example) = read(&example(name)).unwrap();
            assert_eq!(made.manifest.id, "example-dev.mine");
            // Every file of the example but the one line with the id.
            for (made, from) in made.files.iter().zip(&example.files) {
                assert_eq!((&made.path, made.executable), (&from.path, from.executable));
                assert!(made.bytes == from.bytes || made.path == MANIFEST);
            }
            assert_eq!(made.files.len(), example.files.len());

            std::fs::write(folder.join(MANIFEST), "mine").unwrap();
            assert!(new(&folder, "example-dev.mine", program).is_err());
            let kept = std::fs::read_to_string(folder.join(MANIFEST)).unwrap();
            assert_eq!(kept, "mine");
        }
        // An empty folder is somebody's too, and so is a link that leads nowhere.
        let (empty, link) = (held.path().join("empty"), held.path().join("link"));
        std::fs::create_dir(&empty).unwrap();
        std::os::unix::fs::symlink(held.path().join("nowhere"), &link).unwrap();
        for at in [&empty, &link] {
            assert!(new(at, "example-dev.mine", false).is_err());
        }
        assert_eq!(std::fs::read_dir(&empty).unwrap().count(), 0);
        assert!(!held.path().join("nowhere").exists());

        let bad = held.path().join("bad");
        for id in ["colours", "x.y\"\nversion = \"9.9.9", "../x.y"] {
            assert!(new(&bad, id, false).unwrap_err().contains("publisher"));
        }
        assert!(!bad.exists());
    }

    #[test]
    fn check_refuses_in_the_sentence_the_install_sheet_would_use() {
        let held = tempfile::tempdir().unwrap();
        let folder = held.path().join("x");
        new(&folder, "example-dev.mine", true).unwrap();
        for (path, text) in [
            (MANIFEST, "[extension]\nid = \"a.b\"\n"),
            ("palettes/a.json", "{}"),
            ("workflows/a.yaml", "name: x"),
        ] {
            let kept = std::fs::read(folder.join(path)).ok();
            std::fs::create_dir_all(folder.join(path).parent().unwrap()).unwrap();
            std::fs::write(folder.join(path), text).unwrap();
            let sheet = inspected(held.path(), &folder).unwrap_err();
            assert_eq!(check(&folder).unwrap_err(), sheet.message, "{path}");
            match kept {
                Some(kept) => std::fs::write(folder.join(path), kept).unwrap(),
                None => std::fs::remove_file(folder.join(path)).unwrap(),
            }
        }
    }

    #[test]
    fn check_says_what_the_sheet_says_and_warns_only_of_what_is_so() {
        let held = tempfile::tempdir().unwrap();
        let folder = held.path().join("x");
        new(&folder, "example-dev.mine", false).unwrap();
        std::fs::write(folder.join("workflows/notes.txt"), "x").unwrap();
        std::fs::write(folder.join(".DS_Store"), "x").unwrap();
        let said = check(&folder).unwrap();
        let sheet = inspected(held.path(), &folder).unwrap();
        assert!(said.contains(&sheet.digest), "{said}");
        for file in &sheet.files {
            assert!(said.contains(&file.path), "{said}");
            for line in &file.commands {
                assert!(said.contains(&line.command), "{said}");
            }
        }
        assert!(said.contains("Warning: workflows/notes.txt adds nothing"));
        assert!(said.contains("Warning: .DS_Store is hidden"));
        assert_eq!(said.matches("Warning:").count(), 2, "{said}");
        // One that is used is hidden too.
        let hidden = folder.join("palettes/.evening.json");
        std::fs::rename(folder.join("palettes/evening.json"), hidden).unwrap();
        assert!(check(&folder)
            .unwrap()
            .contains("Warning: palettes/.evening.json is hidden"));

        let quiet = held.path().join("quiet");
        new(&quiet, "example-dev.mine", true).unwrap();
        let manifest = std::fs::read_to_string(quiet.join(MANIFEST)).unwrap();
        let (kept, _) = manifest.split_once("[asks]").unwrap();
        std::fs::write(quiet.join(MANIFEST), kept).unwrap();
        assert!(check(&quiet).unwrap().contains("asks Tervin for nothing"));
        // What it can touch, by each key that changes it.
        assert!(check(&quiet)
            .unwrap()
            .contains("keep it from their files and the network"));
        for (key, says) in [
            ("network", "It can use the network. Your reason: Mine"),
            (
                "unconfined",
                "Nothing keeps it from their files or the network. Your reason: Mine",
            ),
        ] {
            std::fs::write(quiet.join(MANIFEST), format!("{kept}{key} = \"Mine\"\n")).unwrap();
            assert!(check(&quiet).unwrap().contains(says), "{key}");
        }
    }

    #[test]
    fn a_name_or_a_line_that_would_drive_the_terminal_is_printed_and_not_acted_on() {
        assert_eq!(shown("a\u{1b}[2Jb\nc\u{202e}"), "a\\u{1b}[2Jb\nc\\u{202e}");
    }

    #[test]
    fn a_pack_is_the_same_bytes_each_time_and_tar_gives_back_what_the_digest_covers() {
        let held = tempfile::tempdir().unwrap();
        let folder = held.path().join("x");
        new(&folder, "example-dev.mine", true).unwrap();
        let long = format!("{}/{}", "d".repeat(120), "f".repeat(90));
        std::fs::create_dir_all(folder.join("d".repeat(120))).unwrap();
        std::fs::write(folder.join(long), "x".repeat(513)).unwrap();
        std::fs::write(folder.join("empty"), "").unwrap();
        let packed = |into: &str| {
            let into = held.path().join(into);
            std::fs::create_dir(&into).unwrap();
            let said = pack(&folder, &into).unwrap();
            let bytes = std::fs::read(into.join("example-dev.mine-0.1.0.tar")).unwrap();
            (said.lines().skip(1).collect::<Vec<_>>().join("\n"), bytes)
        };
        let one = packed("one");
        // Another time on every file, and another mode the digest does not cover.
        for file in ["empty", MANIFEST] {
            use std::os::unix::fs::PermissionsExt;
            let bytes = std::fs::read(folder.join(file)).unwrap();
            std::fs::remove_file(folder.join(file)).unwrap();
            std::fs::write(folder.join(file), bytes).unwrap();
            let mode = std::fs::Permissions::from_mode(0o600);
            std::fs::set_permissions(folder.join(file), mode).unwrap();
        }
        assert_eq!(one, packed("two"));
        assert!(one.0.contains("does not install from an archive yet"));

        let out = held.path().join("out");
        std::fs::create_dir(&out).unwrap();
        let tar = Command::new("tar")
            .arg("-xf")
            .arg(held.path().join("one/example-dev.mine-0.1.0.tar"))
            .arg("-C")
            .arg(&out)
            .output();
        let Ok(tar) = tar else { return };
        assert!(tar.status.success() && tar.stderr.is_empty(), "{tar:?}");
        let digest = read(&folder).unwrap().1.digest;
        assert_eq!(read(&out).unwrap().1.digest, digest);
        assert!(one.0.contains(&digest));

        // Never over one that is there, and never among the files it is of.
        assert!(pack(&folder, &held.path().join("one")).is_err());
        assert!(pack(&folder, &folder.join("bin")).is_err());
        assert_eq!(read(&folder).unwrap().1.digest, digest);
        // Nor by the second name every folder of a Mac has.
        let again = Path::new("/System/Volumes/Data")
            .join(folder.canonicalize().unwrap().strip_prefix("/").unwrap());
        if again.exists() {
            let said = pack(&again, &folder).unwrap_err();
            assert!(said.contains("own folder"), "{said}");
            assert_eq!(read(&folder).unwrap().1.digest, digest);
        }
        for (name, says) in [
            ("n".repeat(101), "too long"),
            ("._empty".into(), "tar on a Mac"),
        ] {
            std::fs::write(folder.join(&name), "").unwrap();
            assert!(pack(&folder, &out).unwrap_err().contains(says));
            std::fs::remove_file(folder.join(&name)).unwrap();
        }
    }
}
