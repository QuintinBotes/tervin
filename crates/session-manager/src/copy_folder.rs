//! A whole folder from a host (#1026): its names read first, and only those fetched.
//!
//! Two names a host tells apart can be one name on this Mac, and a copy says nothing when the second
//! replaces the first. So the names are read on the person's press, and made once, empty, on the
//! disk they will go to: what it calls one name fails there.
//!
//! The copy is `sftp` with one `get` for each name, and not `scp -r`, which reads the folder again.
//! A name added after the reading could then replace another, and no look at what arrived would show
//! it: this Mac would hold the very names that were read.

use std::collections::{HashMap, HashSet};
use std::io::{ErrorKind, Write as _};
use std::os::unix::fs::{MetadataExt as _, OpenOptionsExt as _};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, UNIX_EPOCH};

use tervin_core::binaries::{run_bounded_whole_within, RunFailure};
use tervin_core::requests::{asked, Ended, Feature, To};

use crate::copy::{new_folder, no_control, on_this_mac, CopyPlan, CopyRequest};

/// Fixed text: the path is read from standard input, so no shell quotes it. No quote of its own, no
/// backslash and no `!`, which [`crate::tmux_control::host_argv`] refuses. Three reads, each ended
/// by a `.` alone, which no name under the folder is: folders, files, and everything, last, so that
/// what changed its kind between the first two is still seen.
const READ: &str = "IFS= read -r p && CDPATH= cd -- \"$p\" && pwd -P \
    && find . -type d -print0 && find . -prune -print0 \
    && find . -type f -print0 && find . -prune -print0 \
    && find . -print0 && find . -prune -print0";

/// A folder of [`MOST_NAMES`] on a slow disk is read in seconds. The person is waiting for this.
const READ_WAIT: Duration = Duration::from_secs(60);

/// 200 bytes for each of [`MOST_NAMES`], which is a long path, and each is said twice.
const LONGEST_READ: u64 = 8 * 1024 * 1024;

/// Each is made and removed once on this Mac, some seconds in all, and fetched by a `get` of its
/// own. A larger tree is better packed into one file there.
const MOST_NAMES: usize = 20_000;

/// `PATH_MAX` here, and small enough for a pipe to take before anything reads it.
const LONGEST_PATH: usize = 1024;

/// `sftp` reads a line of its list into 2048 bytes and takes the rest for another line.
const LONGEST_LINE: usize = 2000;

/// How many names a refusal gives before it counts the rest.
const NAMED: usize = 20;

#[derive(Debug, Default, PartialEq)]
struct Names {
    /// The folder, as the host resolves it.
    root: String,
    /// Each before what is in it.
    folders: Vec<String>,
    files: Vec<String>,
    /// Links, sockets, pipes and devices, and what became a file or a folder during the reading.
    others: Vec<String>,
}

/// Read the folder on the host, check its names against the disk here, and compose the copy, or say
/// why there is none. Writes the list `sftp` reads. `leave_out` is the person's word that links and
/// the like may stay behind.
pub fn plan_folder(
    request: &CopyRequest,
    leave_out: bool,
    home: Option<&Path>,
    ssh_config: Option<&Path>,
) -> Result<CopyPlan, String> {
    let CopyRequest {
        alias,
        local,
        remote,
        name,
        ..
    } = request;
    no_control(&[local, remote, name])?;
    let into = on_this_mac(local, home)?;
    let source = remote.trim_end_matches('/');
    let folder = new_folder(&into, alias, source, name)?;
    let names = read(alias, source, ssh_config)?;
    if !names.others.is_empty() && !leave_out {
        return Err(format!(
            "{source} on {alias} holds links or other things that are not files or folders: {}. \
             Choose to leave them out, or copy what they point at by itself.",
            some(&names.others)
        ));
    }
    if names.files.is_empty() && names.folders.is_empty() {
        return Err(format!("There is nothing to copy in {source} on {alias}."));
    }
    fits(&into, &names)?;
    // Under a name of its own until all of it is here: `get` writes over a file somebody saves in
    // the new folder meanwhile, and what a copy that stopped leaves behind does not pass for whole.
    let part = into.join(unused("copying"));
    let list = write_list(&list(&names, &part)?)?;
    let part = part.display().to_string();
    Ok(CopyPlan {
        make: Some(part.clone()),
        // `-n`, and in one folder: a name that is taken by then is never replaced.
        then: vec![
            "/bin/mv".to_string(),
            "-n".to_string(),
            part.clone(),
            folder.display().to_string(),
        ],
        // The person is at the pane, so `sftp` may ask there, which `-b` alone turns off.
        argv: [
            "sftp",
            "-o",
            "BatchMode=no",
            "-b",
            &list.display().to_string(),
            alias,
        ]
        .map(String::from)
        .into(),
        notes: vec![
            format!(
                "It arrives in {part} and gets its own name once all of it is here, so nothing on \
                 this Mac is replaced. If that name is taken by then, it stays under the first \
                 one, or goes inside the folder that has it."
            ),
            "Only the names below are copied. A file added there after they were read is not, and \
             sftp stops with an error at the first one it cannot fetch. What a name leads to is \
             what the host has there then."
                .to_string(),
        ],
        names: (names.folders.iter().map(|name| format!("{name}/")))
            .chain(names.files)
            .collect(),
        left_out: names.others,
    })
}

fn read(alias: &str, source: &str, ssh_config: Option<&Path>) -> Result<Names, String> {
    // From the home folder there, as `sftp` reads a path, and never an option or `cd -`.
    let path = match source {
        "~" => ".".to_string(),
        path if path.starts_with('/') => path.to_string(),
        path => format!("./{}", path.strip_prefix("~/").unwrap_or(path)),
    };
    if path.len() >= LONGEST_PATH {
        return Err("That path is too long.".to_string());
    }
    let mut command =
        crate::tmux_control::host_command(alias, ssh_config, &["sh", "-c", READ], true)
            .map_err(|why| why.to_string())?;
    let (reads, mut writes) = std::io::pipe().map_err(|e| e.to_string())?;
    writeln!(writes, "{path}").map_err(|e| e.to_string())?;
    drop(writes);
    command.stdin(Stdio::from(reads));
    let listed = asked(Feature::HostNames, "ssh", To::Alias(alias));
    let (status, stdout, stderr) = run_bounded_whole_within(&mut command, READ_WAIT, LONGEST_READ)
        .map_err(|e| match e {
            RunFailure::NotStarted(why) => {
                listed.ended(Ended::NoConnection);
                format!("ssh could not be started: {why}")
            }
            RunFailure::TimedOut => format!(
                "The names in {source} on {alias} were not all read in {} seconds, so nothing is \
                 copied.",
                READ_WAIT.as_secs()
            ),
            RunFailure::Overflow { .. } => too_many(source, alias),
        })?;
    if !status.success() {
        let said = String::from_utf8_lossy(&stderr);
        let said: Vec<&str> = said.lines().map(str::trim).collect();
        let said = said[said.len().saturating_sub(3)..].join(" ");
        return Err(format!(
            "The names in {source} on {alias} were not all read, so nothing is copied: {}. Tervin's \
             own connection cannot ask for a password or a new host's key.",
            said.replace(char::is_control, " ")
                .trim()
                .trim_end_matches('.')
        ));
    }
    parsed(&stdout, source, alias)
}

fn too_many(source: &str, alias: &str) -> String {
    format!(
        "{source} on {alias} holds more than {MOST_NAMES} names, or 8 MiB of them, so nothing is \
         copied. Pack it into one file there, or copy a folder inside it."
    )
}

fn parsed(answer: &[u8], source: &str, alias: &str) -> Result<Names, String> {
    let unread = || {
        format!("What {alias} answered about {source} was not a whole list, so nothing is copied.")
    };
    let cannot = |name: &[u8]| {
        format!(
            "A name there holds a line break or another character that cannot be copied this way: \
             {:?}. Nothing is copied.",
            String::from_utf8_lossy(name)
        )
    };
    let text = |name: &[u8]| -> Result<String, String> {
        let text = std::str::from_utf8(name).map_err(|_| cannot(name))?;
        match text.chars().any(char::is_control) {
            true => Err(cannot(name)),
            false => Ok(text.to_string()),
        }
    };
    let end = answer.iter().position(|b| *b == b'\n').ok_or_else(unread)?;
    let (root, rest) = (&answer[..end], &answer[end + 1..]);
    let entries = rest.strip_suffix(b"\0").ok_or_else(unread)?;
    if !root.starts_with(b"/") {
        return Err(unread());
    }
    let mut names = Names {
        root: text(root)?.trim_end_matches('/').to_string(),
        ..Names::default()
    };
    let mut all: Vec<&[u8]> = Vec::new();
    // The folder itself is first in the first read and in the last, and each ends in a marker.
    let mut markers = 0;
    let mut count = 0;
    for entry in entries.split(|b| *b == 0) {
        if entry == b"." {
            markers += 1;
            continue;
        }
        let name = entry.strip_prefix(b"./").ok_or_else(unread)?;
        match markers {
            1 => names.folders.push(text(name)?),
            2 => names.files.push(text(name)?),
            4 => all.push(name),
            _ => return Err(unread()),
        }
        count += 1;
        if count > 2 * MOST_NAMES || all.len() > MOST_NAMES {
            return Err(too_many(source, alias));
        }
    }
    if markers != 5 {
        return Err(unread());
    }
    let mut known: HashSet<&str> = HashSet::new();
    let told = names.folders.iter().chain(&names.files);
    let twice = told.map(|name| known.insert(name)).any(|new| !new);
    let before = known.len();
    let mut others = Vec::new();
    for name in all {
        match std::str::from_utf8(name).is_ok_and(|name| known.remove(name)) {
            true => {}
            false => others.push(text(name)?),
        }
    }
    // Said to be there by an earlier read and not by the last.
    if twice || !known.is_empty() {
        return Err(format!(
            "{source} on {alias} changed while its {before} names were read, so nothing is copied. \
             Try again."
        ));
    }
    names.others = others;
    Ok(names)
}

/// Refuse names the disk under `into` calls the same, or cannot hold, by making each of them there.
fn fits(into: &Path, names: &Names) -> Result<(), String> {
    let mut trial = Trial::new(into)
        .map_err(|e| format!("Tervin could not try the names in {}: {e}", into.display()))?;
    let mut made: HashMap<u64, &str> = HashMap::new();
    let (mut same, mut refused) = (Vec::new(), Vec::new());
    let folders = names.folders.iter().map(|name| (name, true));
    for (name, folder) in folders.chain(names.files.iter().map(|name| (name, false))) {
        let path = trial.at.join(name);
        let tried = match folder {
            true => std::fs::create_dir(&path),
            false => std::fs::File::create_new(&path).map(drop),
        };
        let there = || std::fs::symlink_metadata(&path).map(|at| at.ino());
        match tried {
            Ok(()) => {
                let ino = there().map_err(|e| e.to_string())?;
                made.insert(ino, name);
                trial.made.push((path, ino));
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                match there().ok().and_then(|ino| made.get(&ino)) {
                    Some(other) if other != name => same.push(format!("{other} and {name}")),
                    _ => refused.push(format!("{name} (it changed while it was read)")),
                }
            }
            // Inside a folder that was refused above.
            Err(e) if e.kind() == ErrorKind::NotFound && !refused.is_empty() => {}
            Err(e) => refused.push(format!("{name} ({e})")),
        }
    }
    if !same.is_empty() {
        return Err(format!(
            "The disk {} is on would make one of these pairs, and one of the two would be lost: {}. \
             Nothing is copied. Rename one of each on the host, or copy them one at a time.",
            into.display(),
            some(&same)
        ));
    }
    if !refused.is_empty() {
        return Err(format!(
            "These cannot be made in {}: {}. Nothing is copied.",
            into.display(),
            some(&refused)
        ));
    }
    Ok(())
}

/// A folder of empty files, for as long as the names are tried.
struct Trial {
    at: PathBuf,
    /// Each before what is in it.
    made: Vec<(PathBuf, u64)>,
}

/// A name nothing else has made: this process, the time and a count.
fn unused(kind: &str) -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let next = NEXT.fetch_add(1, Ordering::Relaxed);
    let now = UNIX_EPOCH.elapsed().unwrap_or_default().as_nanos();
    format!("tervin-{kind}-{}-{now}-{next}", std::process::id())
}

impl Trial {
    fn new(into: &Path) -> std::io::Result<Self> {
        let at = into.join(format!(".{}", unused("names")));
        std::fs::create_dir(&at)?;
        Ok(Self {
            at,
            made: Vec::new(),
        })
    }
}

impl Drop for Trial {
    /// Only what was made here, and only while it is still that and empty: a program that watches
    /// the folder may have put something of its own in it.
    fn drop(&mut self) {
        for (path, ino) in self.made.iter().rev() {
            match std::fs::symlink_metadata(path) {
                Ok(at) if at.ino() != *ino => {}
                Ok(at) if at.is_dir() => drop(std::fs::remove_dir(path)),
                Ok(at) if at.len() == 0 => drop(std::fs::remove_file(path)),
                _ => {}
            }
        }
        if let Err(e) = std::fs::remove_dir(&self.at) {
            tracing::warn!("{} was left behind: {e}", self.at.display());
        }
    }
}

/// What `sftp -b` reads: each folder made and each file fetched to its own path.
fn list(names: &Names, folder: &Path) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let here = |name: &str| sftp_word(&format!("{}/{name}", folder.display()));
    let there = |name: &str| sftp_word(&format!("{}/{name}", names.root));
    let mut add = |name: &str, words: &[&[u8]]| {
        let mut line = words.join(&b' ');
        line.push(b'\n');
        if line.len() > LONGEST_LINE {
            return Err(format!(
                "The path of {name} is too long for sftp. Nothing is copied."
            ));
        }
        out.append(&mut line);
        Ok(())
    };
    for name in &names.folders {
        add(name, &[b"lmkdir", &here(name)])?;
    }
    for name in &names.files {
        add(name, &[b"get", &there(name), &here(name)])?;
    }
    Ok(out)
}

/// `path` as one word of an `sftp` command. It undoes one backslash before anything but a pattern's
/// own characters, whose backslash it keeps for the pattern it reads next. Byte by byte: it splits
/// words at what the locale calls a space, which on a Mac is also a byte inside a letter of
/// Chinese, and the list is then no text.
fn sftp_word(path: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for byte in path.bytes() {
        if !byte.is_ascii_alphanumeric() && !b"/._-".contains(&byte) {
            out.push(b'\\');
        }
        out.push(byte);
    }
    out
}

/// In the system's own folder for such files, which it clears by itself, readable by this account.
fn write_list(lines: &[u8]) -> Result<PathBuf, String> {
    let path = std::env::temp_dir().join(format!("{}.sftp", unused("copy")));
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)
        .and_then(|mut file| file.write_all(lines))
        .map_err(|e| format!("{} could not be written: {e}", path.display()))?;
    Ok(path)
}

fn some(names: &[String]) -> String {
    let shown = names[..names.len().min(NAMED)].join(", ");
    match names.len().saturating_sub(NAMED) {
        0 => shown,
        more => format!("{shown}, and {more} more"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(folders: &[&str], files: &[&str]) -> Names {
        let owned = |all: &[&str]| all.iter().map(|name| name.to_string()).collect();
        Names {
            root: "/srv/site".to_string(),
            folders: owned(folders),
            files: owned(files),
            others: Vec::new(),
        }
    }

    #[test]
    fn names_this_disk_calls_one_are_refused_and_named_and_nothing_is_left_behind() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("Probe"), "").unwrap();
        let folds = dir.path().join("pROBE").exists();
        std::fs::remove_file(dir.path().join("Probe")).unwrap();
        let fits = |folders: &[&str], files: &[&str]| fits(dir.path(), &names(folders, files));

        fits(&["a", "a/b"], &["a/b/c", "a/c", "C", "caf\u{e9}"]).unwrap();
        for (folders, files, pair) in [
            (&["d"][..], &["d/Read", "d/rEAD"][..], "d/Read and d/rEAD"),
            (&["Lib", "lib"], &["Lib/x", "lib/y"], "Lib and lib"),
            (&["Bin"], &["bin"], "Bin and bin"),
            (
                &[],
                &["caf\u{e9}", "cafe\u{301}"],
                "caf\u{e9} and cafe\u{301}",
            ),
            (&[], &["stra\u{df}e", "STRASSE"], "stra\u{df}e and STRASSE"),
        ] {
            let tried = fits(folders, files);
            if folds {
                let why = tried.unwrap_err();
                assert!(why.contains(pair), "{why}");
            } else {
                tried.unwrap();
            }
        }
        // A name of more bytes than a Mac's disk takes, which another system may hold.
        let long = "x".repeat(300);
        let why = fits(&[&long], &[&format!("{long}/in")]).unwrap_err();
        assert!(why.contains("cannot be made"), "{why}");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn what_another_program_puts_among_the_tried_names_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let mut trial = Trial::new(dir.path()).unwrap();
        let at = trial.at.clone();
        for name in ["ours", "filled", "replaced"] {
            std::fs::write(at.join(name), "").unwrap();
            let ino = std::fs::metadata(at.join(name)).unwrap().ino();
            trial.made.push((at.join(name), ino));
        }
        std::fs::write(at.join("filled"), "theirs").unwrap();
        std::fs::write(at.join("other"), "theirs").unwrap();
        std::fs::write(at.join("new"), "").unwrap();
        std::fs::rename(at.join("new"), at.join("replaced")).unwrap();
        drop(trial);
        let mut left: Vec<_> = (std::fs::read_dir(&at).unwrap())
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(left, ["filled", "other", "replaced"]);
    }

    #[test]
    fn an_answer_that_is_not_a_whole_list_is_refused() {
        let whole = b"/srv/site\n.\0./a\0.\0./a/f\0.\0.\0./a\0./a/f\0./link\0.\0";
        let read = parsed(whole, "site", "prod").unwrap();
        assert_eq!(read.folders, ["a"]);
        assert_eq!(read.files, ["a/f"]);
        assert_eq!(read.others, ["link"]);
        for cut in 0..whole.len() {
            assert!(parsed(&whole[..cut], "site", "prod").is_err(), "{cut}");
        }
        for odd in [
            &b"welcome\n/srv/site\n.\0.\0.\0.\0.\0"[..],
            b"/srv\n.\0.\0./two\nlines\0.\0.\0./two\nlines\0.\0",
            b"/srv\n.\0.\0./not-\xff-text\0.\0.\0./not-\xff-text\0.\0",
            b"/srv\n.\0.\0.\0.\0./not-\xff-text\0.\0",
            b"/srv\n.\0.\0/etc/passwd\0.\0.\0/etc/passwd\0.\0",
            // There, then gone; and a file that was a folder a moment before.
            b"/srv\n.\0.\0./f\0.\0.\0.\0",
            b"/srv\n.\0./f\0.\0./f\0.\0.\0./f\0.\0",
        ] {
            assert!(parsed(odd, "site", "prod").is_err());
        }
        // A link that became a file after the files were read is in neither of the first two.
        let odd = parsed(
            b"/srv\n.\0.\0./keep\0.\0.\0./current\0./keep\0.\0",
            "s",
            "prod",
        );
        assert_eq!(odd.unwrap().others, ["current"]);
        let mut many = b"/srv\n.\0.\0".to_vec();
        for at in 0..=MOST_NAMES {
            many.extend(format!("./{at}\0").bytes());
        }
        many.extend(b".\0.\0");
        for at in 0..=MOST_NAMES {
            many.extend(format!("./{at}\0").bytes());
        }
        many.extend(b".\0");
        let why = parsed(&many, "site", "prod").unwrap_err();
        assert!(why.contains("more than 20000"), "{why}");
    }

    #[test]
    fn a_line_too_long_for_sftp_is_refused_and_never_cut_in_two() {
        let deep = vec!["d".repeat(200); 6].join("/");
        let why = list(&names(&[], &[&deep]), Path::new("/tmp/x")).unwrap_err();
        assert!(why.contains("too long"), "{why}");
    }
}
