//! `tervin extension catalogue`: the checks of a catalogue's repository (spec 058, slice 10).
//!
//! `catalogue/` of this repository is what one looks like. An extension is one file in `entries/`,
//! which a pull request changes. `index.json`, which Tervin reads, is written from them here and
//! signed by its maintainer, so what people read is never half a change.
//!
//! **What was signed is the only record.** Everything is compared with the `index.json` there,
//! whose signature has to hold. Two of its fields are for this module, and the reader ignores them:
//! `waiting`, with the time each version was first signed for, and `given`, with the repository
//! every id belongs to for good.
//!
//! **Nothing of an extension is started.** Its files are fetched and read by what the install sheet
//! fetches and reads them with, and the list that comes out goes through the reader's own check.
//!
//! An entry that fails is left as it was signed and the others go on, so nobody's broken entry holds
//! up a revocation.

use crate::extension_catalogue::{listed, parse, signer, Entry, Revoked, FORMAT};
use crate::extension_cli::describe;
use crate::extension_git::{self, Way, INDEX, MAX_INDEX, MAX_SIGNATURE, SIGNATURE};
use block_engine::extension::Extension;
use jiff::SignedDuration;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::Path;
use tervin_core::Timestamp;

const ENTRIES: &str = "entries";
const REVOKED: &str = "revoked.json";

/// How long a version waits between the list that first names it and the one that lists it, by when
/// each was written, which the owner signs there and then.
/// Stolen accounts published releases that were noticed within days (spec 058, "The catalogue").
const WAIT: SignedDuration = SignedDuration::from_hours(7 * 24);

/// The most bytes of one entry's file. Its longest fields together are under four kilobytes.
const MAX_ENTRY: u64 = 16 * 1024;

/// What new entries leave free of the reader's limit: over a hundred of the longest revocations.
const ROOM: u64 = 64 * 1024;

/// The shortest text of which one letter may not differ. In "git" and "gist" it is another word.
const LONG_ENOUGH: usize = 5;

type Answer<T> = Result<T, String>;

/// One file of `entries/`, and one row of the list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Listed {
    #[serde(flatten)]
    entry: Entry,
    /// GitHub's own number for the repository, which a name taken over by somebody else lacks.
    repository_id: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Waiting {
    #[serde(flatten)]
    listed: Listed,
    since: Timestamp,
}

/// Whose an id is. A row stays when its extension is removed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Given {
    /// GitHub's own numbers: a name can be given up and taken by somebody else.
    account_id: u64,
    repository_id: u64,
    /// What was last listed under it, which a removal or a revocation does not undo.
    last: Option<Last>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Last {
    version: String,
    sha256: String,
}

/// `index.json` with what the reader ignores. No field has a default: a list that lost its record
/// of who has which id is refused and not read as one where every id is free.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct List {
    format: u32,
    number: u32,
    entries: Vec<Listed>,
    revoked: Vec<Revoked>,
    waiting: Vec<Waiting>,
    given: BTreeMap<String, Given>,
}

/// What the maintainer asked for beside the check.
#[derive(Debug)]
pub(crate) struct Write<'a> {
    /// The fingerprint the list that is there has to be signed with.
    pub key: &'a str,
    /// The ids whose new version does not wait.
    pub at_once: Vec<&'a str>,
}

/// Check the catalogue in `folder` against the list that was signed, and with `write` put the next
/// list in its place. `Err` is a failed check, or a list that was not written.
pub(crate) fn run(folder: &Path, write: Option<&Write>, way: &Way) -> Answer<String> {
    run_at(folder, write, way, tervin_core::now())
}

fn run_at(folder: &Path, write: Option<&Write>, way: &Way, now: Timestamp) -> Answer<String> {
    let index = bytes_of(&folder.join(INDEX), MAX_INDEX)?;
    let signature = bytes_of(&folder.join(SIGNATURE), MAX_SIGNATURE)?;
    let key = signer(&index, &signature).map_err(|e| e.message)?;
    if let Some(write) = write.filter(|write| write.key != key) {
        return Err(format!(
            "The {INDEX} there is signed with {key}, and you named {}. Nothing was written.",
            write.key
        ));
    }
    parse(&index)?;
    let signed: List =
        serde_json::from_slice(&index).map_err(|e| format!("{INDEX} cannot be used: {e}."))?;
    let mut next = next_list(folder, &signed, write, way, now, true)?;
    let text = match text_of(&next.list, MAX_INDEX - ROOM) {
        Ok(text) => text,
        // A full list still has to say what is revoked and removed.
        Err(why) => {
            next = next_list(folder, &signed, write, way, now, false)?;
            next.problems.push(format!("Nothing new was taken: {why}"));
            text_of(&next.list, MAX_INDEX)?
        }
    };
    let mut said = format!(
        "Number {}, signed with {key}\n\n{}",
        signed.number, next.said
    );
    let changes = changes(&signed, &next.list);
    let problems = next.problems.join("\n");
    if write.is_none() {
        return if problems.is_empty() {
            said.push_str(&changes);
            said.push_str("Every check passed. Nobody has reviewed the code.\n");
            Ok(said)
        } else {
            Err(format!("{said}{problems}"))
        };
    }
    if !problems.is_empty() {
        said.push_str(&format!("Left as it was signed:\n{problems}\n\n"));
    }
    if next.list == signed {
        return Ok(format!("{said}Nothing to sign: the list is the same.\n"));
    }
    std::fs::write(folder.join(INDEX), &text)
        .map_err(|e| format!("Tervin could not write {INDEX}: {e}."))?;
    Ok(format!(
        "{said}{changes}Wrote number {} to {INDEX}. It is not signed yet.\n",
        next.list.number
    ))
}

/// `list` as it is signed, if it is one that people's Tervins take, by the reader itself.
fn text_of(list: &List, most: u64) -> Answer<String> {
    let text = serde_json::to_string_pretty(list).map_err(|e| e.to_string())? + "\n";
    parse(text.as_bytes())?;
    if text.len() as u64 > most {
        return Err(format!(
            "the next {INDEX} would be {} bytes, and {most} is the most it can have",
            text.len()
        ));
    }
    Ok(text)
}

struct Next {
    list: List,
    /// What was read of each new version.
    said: String,
    problems: Vec<String>,
}

/// The list that follows `signed`, with only what is taken off it where not `with_new`.
fn next_list(
    folder: &Path,
    signed: &List,
    write: Option<&Write>,
    way: &Way,
    now: Timestamp,
    with_new: bool,
) -> Answer<Next> {
    let revoked: Vec<Revoked> = json_of(&folder.join(REVOKED), MAX_INDEX)?;
    let is_revoked = |entry: &Entry| revoked.iter().any(|r| r.sha256 == entry.sha256);
    let mut problems = Vec::new();
    let mut said = String::new();
    let files = files_in(&folder.join(ENTRIES), &mut problems)?;
    let at_once = write.map(|w| w.at_once.as_slice()).unwrap_or_default();
    if let Some(id) = at_once.iter().find(|id| !files.contains_key(**id)) {
        return Err(format!("There is no {ENTRIES}/{id}.json."));
    }

    // Each stays as it was signed until something better is known.
    let stays = |entry: &Entry| files.contains_key(&entry.id) && !is_revoked(entry);
    let mut entries: BTreeMap<&str, Listed> = BTreeMap::new();
    for row in signed.entries.iter().filter(|r| stays(&r.entry)) {
        entries.insert(&row.entry.id, row.clone());
    }
    let mut waiting: BTreeMap<&str, Waiting> = BTreeMap::new();
    for row in signed.waiting.iter().filter(|w| stays(&w.listed.entry)) {
        waiting.insert(&row.listed.entry.id, row.clone());
    }
    let mut given = signed.given.clone();
    let mut fresh = Vec::new();
    for (id, read) in &files {
        let id = id.as_str();
        let row = match read {
            Ok(row) => row,
            Err(why) => {
                problems.push(format!("{ENTRIES}/{id}.json: {why}"));
                continue;
            }
        };
        if is_revoked(&row.entry) {
            problems.push(format!(
                "{ENTRIES}/{id}.json: its files are revoked, so it is not listed"
            ));
            continue;
        }
        if entries.get(id) == Some(row) {
            // What waited to take its place was withdrawn.
            waiting.remove(id);
            continue;
        }
        let before = waiting.get(id).filter(|w| w.listed == *row);
        let due = before.is_some_and(|w| w.since + WAIT <= now) || at_once.contains(&id);
        // It was checked when its wait began, and is again when it ends.
        if before.is_none() || (due && write.is_some()) {
            fresh.push((id, row, due));
        }
    }
    if !with_new {
        fresh.clear();
    }
    for (id, row, due) in fresh {
        let same_files = entries
            .get(id)
            .is_some_and(|old| old.entry.sha256 == row.entry.sha256);
        let others = entries
            .values()
            .chain(waiting.values().map(|w| &w.listed))
            .map(|other| &other.entry);
        let last = given.get(id).and_then(|owner| owner.last.clone());
        let checked = looks_like(&row.entry, given.keys().map(String::as_str), others)
            .and_then(|()| newer(&row.entry, last.as_ref()))
            .and_then(|()| files_of(row, &given, way));
        let (account_id, extension) = match checked {
            Ok(checked) => checked,
            Err(why) => {
                problems.push(format!("{ENTRIES}/{id}.json: {why}"));
                continue;
            }
        };
        said.push_str(&format!(
            "{}\n{}\n{} at {}\n\n{}\n",
            row.entry.name,
            row.entry.description,
            row.entry.repository,
            row.entry.commit,
            describe(&extension)
        ));
        let mut owner = Given {
            account_id,
            repository_id: row.repository_id,
            last,
        };
        if due || same_files {
            owner.last = Some(Last {
                version: row.entry.version.clone(),
                sha256: row.entry.sha256.clone(),
            });
            waiting.remove(id);
            entries.insert(id, row.clone());
        } else {
            let since = now;
            let listed = row.clone();
            waiting.insert(id, Waiting { listed, since });
        }
        given.insert(id.to_string(), owner);
    }

    let mut list = List {
        format: FORMAT,
        number: signed.number,
        entries: entries.into_values().collect(),
        revoked,
        waiting: waiting.into_values().collect(),
        given,
    };
    if list != *signed {
        list.number += 1;
    }
    Ok(Next {
        list,
        said,
        problems,
    })
}

/// Every id with a file in `folder`, and what the file says. A name that is no id's is a problem.
fn files_in(folder: &Path, problems: &mut Vec<String>) -> Answer<BTreeMap<String, Answer<Listed>>> {
    let mut found = BTreeMap::new();
    let unread = |e: std::io::Error| format!("Tervin could not read {}: {e}.", folder.display());
    for file in std::fs::read_dir(folder).map_err(unread)? {
        let file = file.map_err(unread)?;
        let name = file.file_name().to_string_lossy().into_owned();
        // `.gitkeep`, and what Finder leaves behind. No id starts with a dot.
        if name.starts_with('.') {
            continue;
        }
        match name.strip_suffix(".json") {
            Some(id) if block_engine::extension::is_id(id) => {
                found.insert(id.to_string(), entry_in(&file.path(), id));
            }
            _ => problems.push(format!(
                "{ENTRIES}/{name}: a file here is named after an extension's id, with .json after it"
            )),
        }
    }
    Ok(found)
}

fn entry_in(path: &Path, id: &str) -> Answer<Listed> {
    let mut row: Listed = json_of(path, MAX_ENTRY)?;
    row.entry.check()?;
    if row.entry.id != id {
        return Err(format!("it is the entry of {}", row.entry.id));
    }
    // A letter of another alphabet can be drawn exactly as one of these is.
    if !row.entry.name.is_ascii() || bare(&row.entry.name).is_empty() {
        return Err("its name needs the letters A to Z, digits and plain punctuation only".into());
    }
    Ok(row)
}

fn json_of<T: DeserializeOwned>(path: &Path, most: u64) -> Answer<T> {
    serde_json::from_slice(&bytes_of(path, most)?)
        .map_err(|e| format!("{} cannot be used: {e}", name_of(path)))
}

/// The bytes of the file at `path`, which may not be a link: a pull request can add one that leads
/// to a file of whoever checks it.
fn bytes_of(path: &Path, most: u64) -> Answer<Vec<u8>> {
    let unread = |e: std::io::Error| format!("{} could not be read: {e}", name_of(path));
    if !path.symlink_metadata().map_err(unread)?.is_file() {
        return Err(format!("{} is not a file", name_of(path)));
    }
    let mut bytes = Vec::new();
    let file = std::fs::File::open(path).map_err(unread)?;
    file.take(most + 1)
        .read_to_end(&mut bytes)
        .map_err(unread)?;
    if bytes.len() as u64 > most {
        return Err(format!("{} is more than {most} bytes", name_of(path)));
    }
    Ok(bytes)
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn publisher(id: &str) -> &str {
    id.split_once('.').map_or(id, |(publisher, _)| publisher)
}

/// Refuse an id or a name that reads like another publisher's.
fn looks_like<'a>(
    entry: &Entry,
    mut ids: impl Iterator<Item = &'a str>,
    mut others: impl Iterator<Item = &'a Entry>,
) -> Answer<()> {
    let ours = publisher(&entry.id);
    let id = ids.find(|id| {
        let theirs = publisher(id);
        theirs != ours && (near(theirs, ours) || near(id, &entry.id))
    });
    if let Some(id) = id {
        return Err(format!("its id is too close to {id}"));
    }
    match others.find(|other| publisher(&other.id) != ours && near(&other.name, &entry.name)) {
        Some(other) => Err(format!(
            "its name is too close to “{}”, which is {}",
            other.name, other.id
        )),
        None => Ok(()),
    }
}

/// `text` without what a reader's eye passes over.
fn bare(text: &str) -> Vec<char> {
    let letters = text.chars().filter(char::is_ascii_alphanumeric);
    letters
        .map(|c| match c.to_ascii_lowercase() {
            '0' => 'o',
            '1' | 'i' => 'l',
            c => c,
        })
        .collect()
}

/// Whether two texts are one to a reader in a hurry: the same letters, or in longer ones a single
/// letter more, less, other, or swapped with the next.
fn near(one: &str, two: &str) -> bool {
    let (one, two) = (bare(one), bare(two));
    if one == two {
        return true;
    }
    if one.len().min(two.len()) < LONG_ENOUGH {
        return false;
    }
    let head = one.iter().zip(&two).take_while(|(a, b)| a == b).count();
    let (one, two) = (&one[head..], &two[head..]);
    let tail = one
        .iter()
        .rev()
        .zip(two.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let (one, two) = (&one[..one.len() - tail], &two[..two.len() - tail]);
    (one.len() <= 1 && two.len() <= 1) || matches!((one, two), ([a, b], [c, d]) if a == d && b == c)
}

/// Refuse other files under the version that was last listed, or under a lower one.
fn newer(entry: &Entry, last: Option<&Last>) -> Answer<()> {
    let numbers = |version: &str| -> Vec<u32> {
        let parts = version.split('.');
        parts.filter_map(|part| part.parse().ok()).collect()
    };
    match last {
        Some(old)
            if old.sha256 != entry.sha256 && numbers(&entry.version) <= numbers(&old.version) =>
        {
            Err(format!(
                "its files changed, and its version {} is not higher than {}",
                entry.version, old.version
            ))
        }
        _ => Ok(()),
    }
}

/// The number of the account `row` is under and its files, if they are what it says and the id is
/// that account's and that repository's to have.
fn files_of(row: &Listed, given: &BTreeMap<String, Given>, way: &Way) -> Answer<(u64, Extension)> {
    let entry = &row.entry;
    let ours = row.repository_id;
    if let Some(owner) = given.get(&entry.id).filter(|o| o.repository_id != ours) {
        return Err(format!(
            "that id belongs to the repository with number {}, also after a removal, and this one \
             has number {ours}",
            owner.repository_id
        ));
    }
    if !extension_git::is_at_github(&entry.repository, way) {
        return Err("its repository is not https://github.com/<account>/<name>".into());
    }
    let got = extension_git::fetch(&entry.repository, &entry.commit, way)
        .and_then(|got| listed(entry, got))
        .map_err(|e| e.message)?;
    let (Some(number), Some(account)) = (got.origin.repository, got.account) else {
        return Err(
            "GitHub did not say which number that repository has. It limits how often it is asked, \
             so try again in an hour"
                .into(),
        );
    };
    if number != ours {
        return Err(format!(
            "GitHub says that repository has number {number}, and the entry says {ours}"
        ));
    }
    let publisher_of = publisher(&entry.id);
    let theirs = given
        .iter()
        .find(|(id, owner)| publisher(id) == publisher_of && owner.account_id != account);
    match theirs {
        Some((id, owner)) => Err(format!(
            "{publisher_of} is the publisher of {id}, which is the GitHub account with number {}, \
             and this repository is under number {account}",
            owner.account_id
        )),
        None => Ok((account, got.extension)),
    }
}

/// What the next list changes, for whoever signs it to read.
fn changes(signed: &List, next: &List) -> String {
    let mut out = String::new();
    let mut say = |line: String| {
        out.push_str(&line);
        out.push('\n');
    };
    let of = |list: &List, id: &str| list.entries.iter().find(|r| r.entry.id == id).cloned();
    for row in &next.entries {
        let entry = &row.entry;
        match of(signed, &entry.id) {
            Some(old) if old == *row => {}
            Some(old) => say(format!(
                "Changes: {} {} to {}",
                entry.id, old.entry.version, entry.version
            )),
            None => say(format!("Lists: {} {}", entry.id, entry.version)),
        }
    }
    for old in &signed.entries {
        if of(next, &old.entry.id).is_none() {
            say(format!(
                "No longer lists: {}. Its id stays with repository {}",
                old.entry.id, old.repository_id
            ));
        }
    }
    for row in &next.waiting {
        say(format!(
            "Waits: {} {}, until {}",
            row.listed.entry.id,
            row.listed.entry.version,
            (row.since + WAIT).to_rfc3339_opts(tervin_core::SecondsFormat::Secs, true)
        ));
    }
    for row in &signed.waiting {
        let id = &row.listed.entry.id;
        let still = next.waiting.iter().any(|w| w.listed.entry.id == *id);
        if !still && of(next, id).as_ref() != Some(&row.listed) {
            say(format!(
                "No longer waits: {id} {}",
                row.listed.entry.version
            ));
        }
    }
    for row in next.revoked.iter().filter(|r| !signed.revoked.contains(r)) {
        say(format!("Revokes: {}, because: {}", row.sha256, row.reason));
    }
    for row in &signed.revoked {
        if !next.revoked.iter().any(|r| r.sha256 == row.sha256) {
            say(format!(
                "NO LONGER REVOKES: {}. Put it back in {REVOKED} if you did not mean that",
                row.sha256
            ));
        }
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

/// The folder the owner copies, real repositories over the transport `extension_git.rs`'s tests
/// stand up, and signatures made by the command the owner's page shows. Nothing leaves this machine.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::extension_catalogue::{look_at, Looked};
    use crate::extension_git::tests::{Api, Bench, HOST};
    use serde_json::{json, Value};
    use std::path::PathBuf;
    use std::process::{Command, Output};

    const ID: &str = "example-dev.release";
    const OWNER: &str = include_str!("../../../catalogue/OWNER.md");
    const WORKFLOW: &str = include_str!("../../../catalogue/.github/workflows/check.yml");

    /// A copy of `catalogue/`, a key, and one author's repository.
    struct Desk {
        held: tempfile::TempDir,
        author: Bench,
        api: Api,
    }

    impl Desk {
        fn new() -> Self {
            let desk = Self {
                held: tempfile::tempdir().unwrap(),
                author: Bench::new(),
                api: Api::new(),
            };
            for account in ["dev", "someone"] {
                let at = desk.author.at("served").join(account);
                std::fs::create_dir(&at).unwrap();
                std::os::unix::fs::symlink("../ext.git", at.join("ext.git")).unwrap();
            }
            let shipped = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../catalogue");
            let mut copy = Command::new("cp");
            copy.arg("-R").arg(shipped).arg(desk.at("list"));
            assert!(copy.status().unwrap().success());
            for key in ["key", "other"] {
                desk.sh(&format!("ssh-keygen -q -t ed25519 -N '' -C '' -f {key}"));
            }
            desk.sign("key");
            desk
        }

        fn at(&self, path: &str) -> PathBuf {
            self.held.path().join(path)
        }

        fn sh(&self, line: &str) -> String {
            let out = shell(self.held.path(), line, &[]);
            assert!(out.status.success(), "{line}: {out:?}");
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        }

        /// By the line the owner is told to type, whatever it is.
        fn sign(&self, key: &str) {
            let line = OWNER.lines().find(|l| l.starts_with("ssh-keygen -Y sign"));
            let key = self.at(key).display().to_string();
            let out = shell(&self.at("list"), line.unwrap(), &[("KEY", &key)]);
            assert!(out.status.success(), "{out:?}");
        }

        fn fingerprint(&self, key: &str) -> String {
            self.sh(&format!("ssh-keygen -l -f {key}.pub | cut -d ' ' -f 2"))
        }

        fn way(&self) -> Way {
            self.author.way_to(&self.api)
        }

        /// Commit the author's files as `id` at `version`, and answer with a true entry for them.
        fn made(&self, id: &str, version: &str) -> Value {
            let manifest =
                format!("[extension]\nid = \"{id}\"\nversion = \"{version}\"\napi = 0\n");
            self.author.put("extension.toml", manifest);
            // The first version is otherwise what is served already, and no commit.
            self.author.put("CHANGES", version);
            let commit = self.author.commit(version);
            let address = format!("https://{HOST}/dev/ext.git");
            self.number(7);
            let got = extension_git::fetch(&address, &commit, &self.way()).unwrap();
            json!({
                "id": id, "name": "Release", "description": "Cuts a release", "version": version,
                "repository": address, "repository_id": 7, "commit": commit,
                "sha256": got.extension.digest, "licence": "MIT",
            })
        }

        /// What GitHub says next, once.
        fn number(&self, number: u64) {
            self.under(70, number);
        }

        fn under(&self, account: u64, number: u64) {
            let said = json!({ "id": number, "owner": { "id": account } });
            self.api.next("200 OK", &said.to_string());
        }

        fn put(&self, entry: &Value) {
            let name = format!("list/entries/{}.json", entry["id"].as_str().unwrap());
            std::fs::write(self.at(&name), entry.to_string()).unwrap();
        }

        fn remove(&self, id: &str) {
            std::fs::remove_file(self.at(&format!("list/entries/{id}.json"))).unwrap();
        }

        fn check(&self, day: i64) -> Answer<String> {
            run_at(&self.at("list"), None, &self.way(), on(day))
        }

        fn write_at_once(&self, day: i64, at_once: &[&str]) -> Answer<String> {
            let key = self.fingerprint("key");
            let write = Write {
                key: &key,
                at_once: at_once.to_vec(),
            };
            let said = run_at(&self.at("list"), Some(&write), &self.way(), on(day))?;
            self.sign("key");
            Ok(said)
        }

        fn write(&self, day: i64) -> String {
            self.write_at_once(day, &[]).unwrap()
        }

        fn list(&self) -> List {
            serde_json::from_slice(&std::fs::read(self.at("list/index.json")).unwrap()).unwrap()
        }

        /// The ids and versions that are listed.
        fn offers(&self) -> Vec<String> {
            let rows = self.list().entries.into_iter();
            rows.map(|r| format!("{} {}", r.entry.id, r.entry.version))
                .collect()
        }
    }

    fn shell(at: &Path, line: &str, env: &[(&str, &str)]) -> Output {
        Command::new("bash")
            .args(["-e", "-c", line])
            .current_dir(at)
            .envs(env.iter().copied())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .unwrap()
    }

    fn on(day: i64) -> Timestamp {
        Timestamp::parse_rfc3339("2027-01-01T00:00:00Z").unwrap()
            + SignedDuration::from_hours(24 * day)
    }

    #[test]
    fn a_list_signed_as_the_owners_page_says_is_one_tervin_takes_and_a_changed_byte_is_not() {
        let desk = Desk::new();
        // As it is copied, before anybody listed anything.
        assert!(desk.check(0).unwrap().starts_with("Number 1, signed with"));
        desk.put(&desk.made(ID, "1.0.0"));
        desk.number(7);
        desk.write(0);
        desk.number(7);
        desk.write(7);

        // By the shipped reader, from a served repository.
        let served = Bench::new();
        let address = format!("https://{HOST}/ext.git");
        let publish = |tampered: bool| {
            let mut index = std::fs::read(desk.at("list/index.json")).unwrap();
            if tampered {
                let at = index.windows(5).position(|w| w == b"1.0.0").unwrap();
                index[at] = b'2';
            }
            served.put(INDEX, index);
            served.put(
                SIGNATURE,
                std::fs::read(desk.at("list/index.json.sig")).unwrap(),
            );
            served.commit("list");
            extension_git::fetch_index(&address, &served.way()).unwrap()
        };
        let store = block_engine::Store::open_in_memory().unwrap();
        let sheet = look_at(&store, &Looked::default(), publish(false)).unwrap();
        assert_eq!(sheet.key, desk.fingerprint("key"));
        assert_eq!((sheet.number, sheet.entries), (3, 1));
        let why = look_at(&store, &Looked::default(), publish(true)).unwrap_err();
        assert!(
            why.message.contains("is not a signature of index.json"),
            "{why:?}"
        );
    }

    #[test]
    fn each_bad_entry_fails_for_its_own_reason_and_a_good_one_passes() {
        let desk = Desk::new();
        let good = desk.made(ID, "1.0.0");
        desk.put(&good);
        desk.number(7);
        let said = desk.check(0).unwrap();
        // What the owner reads before a merge.
        for part in [
            "Cuts a release",
            "commands.toml",
            "Every check passed",
            "Waits: ",
        ] {
            assert!(said.contains(part), "{part}: {said}");
        }
        // A check writes nothing.
        assert_eq!(desk.list().number, 1);

        let with = |key: &str, value: Value| {
            let mut entry = good.clone();
            entry[key] = value;
            entry
        };
        let mut unnumbered = good.clone();
        unnumbered.as_object_mut().unwrap().remove("repository_id");
        // Refused before anything is fetched: nothing is queued for GitHub to say.
        for (entry, says) in [
            (unnumbered, "missing field `repository_id`"),
            (with("commit", json!("main")), "its commit is not 40"),
            (with("sha256", json!("A")), "its sha256 is not 64"),
            (with("version", json!("1")), "its version is not three"),
            (
                with("name", json!("Rel\u{0435}ase")),
                "its name needs the letters A to Z",
            ),
            (
                with("repository", json!("https://example.com/dev/ext.git")),
                "its repository is not https://github.com/",
            ),
        ] {
            desk.put(&entry);
            let why = desk.check(0).unwrap_err();
            assert!(why.contains(says), "{says}: {why}");
        }
        // Refused by its files, or by GitHub.
        for (entry, number, says) in [
            (
                with("sha256", json!("a".repeat(64))),
                7,
                "are not the ones the catalogue lists",
            ),
            (
                with("version", json!("1.0.1")),
                7,
                "the files are example-dev.release 1.0.0",
            ),
            (good.clone(), 8, "has number 8, and the entry says 7"),
        ] {
            desk.put(&entry);
            desk.number(number);
            let why = desk.check(0).unwrap_err();
            assert!(why.contains(says), "{says}: {why}");
        }
        desk.put(&good);
        for (status, said) in [("403 Forbidden", "{}"), ("200 OK", "{\"id\":7}")] {
            desk.api.next(status, said);
            assert!(desk.check(0).unwrap_err().contains("GitHub did not say"));
        }

        // Paths and size, of what the author committed.
        let (file, big) = (desk.author.at("work/more"), "x".repeat(4 * 1024 * 1024));
        std::os::unix::fs::symlink("/etc/passwd", &file).unwrap();
        for says in ["more is a link", "more than 4194304 bytes"] {
            desk.put(&with("commit", json!(desk.author.commit("more"))));
            let why = desk.check(0).unwrap_err();
            assert!(why.contains(says), "{says}: {why}");
            std::fs::remove_file(&file).unwrap();
            std::fs::write(&file, &big).unwrap();
        }

        // The file itself.
        desk.remove(ID);
        for (name, says) in [
            ("readme.txt", "named after an extension's id"),
            (
                "example-dev.other.json",
                "it is the entry of example-dev.release",
            ),
        ] {
            let at = desk.at("list/entries").join(name);
            std::fs::write(&at, good.to_string()).unwrap();
            let why = desk.check(0).unwrap_err();
            assert!(why.contains(says), "{says}: {why}");
            std::fs::remove_file(at).unwrap();
        }
        let link = desk.at("list/entries").join(format!("{ID}.json"));
        std::os::unix::fs::symlink("/etc/passwd", link).unwrap();
        assert!(desk.check(0).unwrap_err().contains("is not a file"));
    }

    #[test]
    fn a_version_waits_seven_signed_days_and_a_change_starts_them_again() {
        let desk = Desk::new();
        let first = desk.made(ID, "1.0.0");
        desk.put(&first);
        desk.number(7);
        assert!(desk.write(0).contains("until 2027-01-08T00:00:00Z"));
        assert!(desk.offers().is_empty());
        // Nothing is fetched for one that waits.
        let said = desk.write(6);
        assert!(said.contains("Nothing to sign"), "{said}");
        // Its files are checked again when it ends, and it goes on waiting if they fail.
        desk.number(8);
        assert!(desk.write(7).contains("has number 8"));
        assert!(desk.offers().is_empty());
        desk.number(7);
        assert!(desk.write(7).contains("Lists: example-dev.release 1.0.0"));
        assert_eq!(desk.offers(), ["example-dev.release 1.0.0"]);

        // What waits is left as it was by a file that is broken, and goes when it is withdrawn.
        let waits = desk.made(ID, "1.0.5");
        desk.put(&waits);
        desk.number(7);
        desk.write(8);
        std::fs::write(desk.at(&format!("list/entries/{ID}.json")), "{").unwrap();
        assert!(desk.write(9).contains("Nothing to sign"));
        assert_eq!(desk.list().waiting[0].since, on(8));
        desk.put(&first);
        assert!(desk
            .write(9)
            .contains("No longer waits: example-dev.release 1.0.5"));

        // The version before stays while the next one waits.
        desk.put(&desk.made(ID, "1.1.0"));
        desk.number(7);
        desk.write(10);
        let mut second = desk.made(ID, "1.2.0");
        desk.put(&second);
        desk.number(7);
        desk.write(16);
        let said = desk.write(17);
        assert!(said.contains("Nothing to sign"), "{said}");
        assert_eq!(desk.offers(), ["example-dev.release 1.0.0"]);
        desk.number(7);
        desk.write(23);
        assert_eq!(desk.offers(), ["example-dev.release 1.2.0"]);

        // Other words about the same files do not wait. Other files under the same version never pass.
        second["description"] = json!("Cuts a release, quickly");
        desk.put(&second);
        desk.number(7);
        assert!(desk.write(23).contains("Changes: "));
        desk.author.put("more", "x");
        desk.put(&desk.made(ID, "1.2.0"));
        assert!(desk
            .check(23)
            .unwrap_err()
            .contains("is not higher than 1.2.0"));

        // The owner's exception, by an id that is there.
        desk.put(&desk.made(ID, "1.2.1"));
        assert!(desk.write_at_once(23, &["example-dev.releas"]).is_err());
        desk.number(7);
        desk.write_at_once(23, &[ID]).unwrap();
        assert_eq!(desk.offers(), ["example-dev.release 1.2.1"]);
    }

    #[test]
    fn an_id_is_never_given_to_somebody_else_also_after_it_was_removed() {
        let desk = Desk::new();
        let entry = desk.made(ID, "1.0.0");
        desk.put(&entry);
        desk.number(7);
        desk.write_at_once(0, &[ID]).unwrap();
        let another = |key: &str, value: Value| {
            let mut entry = entry.clone();
            entry[key] = value;
            desk.put(&entry);
            desk.check(1).unwrap_err()
        };
        let elsewhere = json!(format!("https://{HOST}/someone/ext.git"));
        for removed in [false, true] {
            if removed {
                desk.remove(ID);
                assert!(desk.write(1).contains("Its id stays with repository 7"));
                assert!(desk.offers().is_empty());
            }
            let why = another("repository_id", json!(9));
            assert!(
                why.contains("belongs to the repository with number 7"),
                "{why}"
            );
            // The same number under another account: the repository was handed over.
            desk.under(71, 7);
            let why = another("repository", elsewhere.clone());
            assert!(why.contains("the GitHub account with number 70"), "{why}");
            desk.put(&entry);
        }
        // Not under the same publisher, nor under one that reads like it.
        desk.remove(ID);
        let new = desk.made("example-dev.new", "1.0.0");
        for (id, says) in [
            ("example-dev.new", "is the publisher of example-dev.release"),
            ("examp1e-dev.new", "too close to example-dev.release"),
            ("exampledev.new", "too close to example-dev.release"),
            ("exmaple-dev.new", "too close to example-dev.release"),
        ] {
            let mut entry = entry.clone();
            (entry["id"], entry["repository"]) = (json!(id), elsewhere.clone());
            if id == "example-dev.new" {
                (entry["name"], entry["sha256"]) = (json!("New"), json!(new["sha256"]));
                (entry["commit"], entry["version"]) = (new["commit"].clone(), json!("1.0.0"));
                // The account's old name, taken by somebody else, would be no different.
                desk.under(71, 7);
            }
            desk.put(&entry);
            let why = desk.check(1).unwrap_err();
            assert!(why.contains(says), "{id}: {why}");
            desk.remove(id);
        }
        // Back to whose it was, but not with other files under a version people have.
        let mut other = desk.made(ID, "0.9.0");
        for (version, passes) in [("0.9.0", false), ("1.0.0", false), ("1.0.1", true)] {
            desk.author.put("more", version);
            other = desk.made(ID, version);
            desk.put(&other);
            if passes {
                desk.number(7);
            }
            let said = desk.check(2);
            assert_eq!(said.is_ok(), passes, "{version}: {said:?}");
        }
        assert_eq!(other["version"], "1.0.1");
        // Also after the account took another name, which its number does not change.
        let mut entry = entry.clone();
        entry["repository"] = elsewhere;
        desk.put(&entry);
        desk.number(7);
        desk.write_at_once(2, &[ID]).unwrap();
        assert_eq!(desk.offers(), ["example-dev.release 1.0.0"]);
        // A name that reads like another's, from a publisher that does not.
        let mut copy = entry.clone();
        (copy["id"], copy["name"]) = (json!("somebody.tool"), json!("Re1ease"));
        desk.put(&copy);
        let why = desk.check(2).unwrap_err();
        assert!(why.contains("its name is too close to “Release”"), "{why}");
    }

    #[test]
    fn names_are_near_by_one_letter_only_where_they_are_long() {
        for (one, two, is) in [
            ("Git tools", "git-tools", true),
            ("Git tools", "Git tool", true),
            ("cluster", "clsuter", true),
            ("cluster", "bluster", true),
            ("cluster", "flutter", false),
            ("git", "gist", false),
            ("g1t", "git", true),
        ] {
            assert_eq!(near(one, two), is, "{one} {two}");
            assert_eq!(near(two, one), is, "{two} {one}");
        }
    }

    #[test]
    fn a_revocation_goes_out_at_once_whatever_else_is_broken() {
        let desk = Desk::new();
        let bad = desk.made(ID, "1.0.0");
        desk.put(&bad);
        desk.number(7);
        desk.write_at_once(0, &[ID]).unwrap();
        // The owner forgot the entry's file, and somebody else's is broken.
        let rows = json!([{ "sha256": bad["sha256"], "reason": "It sends your keys away" }]);
        std::fs::write(desk.at("list/revoked.json"), rows.to_string()).unwrap();
        std::fs::write(desk.at("list/entries/some-body.else.json"), "{").unwrap();
        let said = desk.write(1);
        for part in [
            "Revokes: ",
            "its files are revoked",
            "some-body.else.json: ",
        ] {
            assert!(said.contains(part), "{part}: {said}");
        }
        assert!(desk.offers().is_empty());
        // What people's Tervins do with it is `extension_catalogue.rs`'s; this is that they take it.
        parse(&std::fs::read(desk.at("list/index.json")).unwrap()).unwrap();
        assert_eq!(desk.list().revoked.len(), 1);
        // Listing those files again is refused, and a repaired version is not.
        std::fs::remove_file(desk.at("list/entries/some-body.else.json")).unwrap();
        assert!(desk.check(1).unwrap_err().contains("are revoked"));
        desk.put(&desk.made(ID, "1.0.1"));
        desk.number(7);
        desk.write_at_once(1, &[ID]).unwrap();
        assert_eq!(desk.offers(), ["example-dev.release 1.0.1"]);
        // A row that is gone is said, loudly.
        std::fs::write(desk.at("list/revoked.json"), "[]").unwrap();
        assert!(desk.check(1).unwrap().contains("NO LONGER REVOKES: "));
    }

    #[test]
    fn a_full_list_takes_nothing_new_and_still_revokes() {
        let desk = Desk::new();
        let mut list = desk.list();
        for n in 0..1000 {
            let id = format!("p{n}.x");
            let row = json!({
                "id": id, "name": format!("n{n}"), "description": "x", "version": "1.0.0",
                "repository": "https://github.com/a/b", "repository_id": n,
                "commit": "a".repeat(40), "sha256": format!("{n:064}"), "licence": "MIT",
            });
            desk.put(&row);
            list.entries.push(serde_json::from_value(row).unwrap());
        }
        std::fs::write(
            desk.at("list/index.json"),
            serde_json::to_string(&list).unwrap(),
        )
        .unwrap();
        desk.sign("key");
        for id in ["somebody.tool", "another.thing"] {
            let mut entry = desk.made(id, "1.0.0");
            entry["name"] = json!(id);
            desk.put(&entry);
            desk.number(7);
        }
        let rows = json!([{ "sha256": format!("{:064}", 5), "reason": "Bad" }]);
        std::fs::write(desk.at("list/revoked.json"), rows.to_string()).unwrap();
        let said = desk
            .write_at_once(0, &["somebody.tool", "another.thing"])
            .unwrap();
        assert!(said.contains("Nothing new was taken: "), "{said}");
        let list = desk.list();
        assert_eq!((list.entries.len(), list.revoked.len()), (999, 1));
    }

    #[test]
    fn a_list_somebody_else_changed_or_signed_is_not_written_over() {
        let desk = Desk::new();
        let index = desk.at("list/index.json");
        let shipped = std::fs::read_to_string(&index).unwrap();
        let key = desk.fingerprint("key");
        let write = Write {
            key: &key,
            at_once: vec![],
        };
        let refused = |says: &str| {
            let why = run_at(&desk.at("list"), Some(&write), &desk.way(), on(0)).unwrap_err();
            assert!(why.contains(says), "{says}: {why}");
        };
        desk.sign("other");
        refused(&format!("signed with {}", desk.fingerprint("other")));
        desk.sign("key");
        std::fs::write(&index, shipped.replace("\"number\": 1", "\"number\": 2")).unwrap();
        refused("is not a signature of index.json");
        // One that lost the record of whose the ids are is not read as one where all are free.
        std::fs::write(&index, shipped.replace("\"given\"", "\"givn\"")).unwrap();
        desk.sign("key");
        refused("missing field `given`");
    }

    /// The text of `name`'s `run`, as it would be handed to a shell.
    fn step(name: &str) -> String {
        let (_, after) = WORKFLOW.split_once(&format!("- name: {name}\n")).unwrap();
        let (_, after) = after.split_once("run: |\n").unwrap();
        let lines = after.lines().map(|l| l.strip_prefix("          "));
        lines.map_while(|l| l).collect::<Vec<_>>().join("\n")
    }

    #[test]
    fn a_pull_request_that_changes_anything_but_one_entry_fails_that_step() {
        let held = tempfile::tempdir().unwrap();
        let at = held.path();
        let git = |line: &str| {
            let line = format!("git() {{ command git -c user.name=t -c user.email=t@example.com \"$@\"; }}\n{line}");
            let out = shell(at, &line, &[]);
            assert!(out.status.success(), "{line}: {out:?}");
        };
        git("git init -q -b main; mkdir -p entries .github; echo a > entries/a.b.json; echo a > index.json; git add -A; git commit -qm 1");
        for (change, passes) in [
            ("echo b > entries/c.d.json", true),
            ("echo b > entries/a.b.json", true),
            ("rm entries/a.b.json", true),
            (
                "echo b > entries/a.b.json; echo b > entries/c.d.json",
                false,
            ),
            ("mv entries/a.b.json entries/c.d.json", false),
            ("echo b > index.json", false),
            ("echo b > .github/check.yml", false),
            ("echo b > entries/a.b.json; echo b > README.md", false),
            ("mkdir entries/x; echo b > entries/x/a.b.json", false),
            (
                "mkdir $'entries/a.json\\nentries'; echo b > $'entries/a.json\\nentries/b.json'",
                false,
            ),
        ] {
            // What the runner checks out: GitHub's merge, whose first parent is `main`.
            git(&format!(
                "git switch -qc change main; {change}; git add -A; git commit -qm 2
                 git switch -q --detach main; git merge -q --no-ff -m merge change"
            ));
            let out = shell(at, &step("One entry, and nothing else"), &[]);
            assert_eq!(out.status.success(), passes, "{change}: {out:?}");
            git("git switch -q main; git branch -qD change");
        }
    }

    #[test]
    fn the_workflow_holds_no_secret_and_puts_nothing_submitted_in_a_shell_line() {
        let code: Vec<&str> = WORKFLOW
            .lines()
            .filter(|l| !l.trim_start().starts_with('#'))
            .collect();
        let text = code.join("\n");
        for never in [
            "pull_request_target",
            "workflow_run",
            "secrets",
            "token",
            ": write",
            "github.event.",
        ] {
            assert!(!text.contains(never), "{never}");
        }
        assert!(text.contains("\npermissions: {}\n"));
        assert_eq!(text.matches("permissions:").count(), 2);
        assert!(text.contains("    permissions:\n      contents: read\n    steps:"));
        // The one expression there is names the commit of Tervin, and is in no `run`.
        let expressions: Vec<&str> = code.iter().copied().filter(|l| l.contains("${{")).collect();
        assert_eq!(expressions, ["          ref: ${{ env.TERVIN }}"]);
        let mut uses = 0;
        for line in code
            .iter()
            .filter_map(|l| l.trim().strip_prefix("- uses: "))
        {
            let (_, pin) = line.split_once("actions/checkout@").expect(line);
            assert!(
                extension_git::is_commit(pin.split(' ').next().unwrap()),
                "{line}"
            );
            uses += 1;
        }
        assert_eq!((uses, text.matches("uses:").count()), (2, 2));
        assert_eq!(text.matches("persist-credentials: false").count(), 2);
        for step in ["One entry, and nothing else", "Check the entries"] {
            assert!(self::step(step).contains("::stop-commands::$(uuidgen)"));
        }
    }
}
