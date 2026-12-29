//! Catalogues: signed lists of extensions, each added by its address (spec 058, slice 6).
//!
//! A catalogue is a Git repository with `index.json` and `index.json.sig` at its top. Tervin ships
//! no address and suggests none. One is read on the person's press and at no other time, by
//! `extension_git.rs`, which is the only thing here that connects.
//!
//! **Its key is pinned.** The fingerprint is drawn before a catalogue is added, and a read that
//! finds another key, a signature that does not hold or an older list stops there: what was read
//! before stays, and the row says why.
//!
//! **Listed is not reviewed.** An entry says where an extension's files are and what their digest
//! is. Installing one is `extensions.rs`'s sheet and its consent, over files with that digest.
//!
//! **A revocation is about exact files.** It names a digest, and turns off whichever extension has
//! it, installed now or later. The record of it is Tervin's own ([`Revocation`]), so nothing a
//! catalogue does later turns anything on.
//!
//! **Two Tervins can share the database.** A list takes the place of the one it was compared with
//! or of none (`kv_swap`), whatever the lock of one process says.

use crate::commands::{CommandError, Result};
use crate::extension_git::{self, Fetched, Scratch, Signed, Way, INDEX, SIGNATURE};
use crate::extensions;
use crate::state::{consented_digest, renew_consent, AppState};
use block_engine::extension::{is_id, is_version, plain_char};
use block_engine::Store;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;
use std::time::Duration;
use tervin_core::binaries::{self, RunFailure};

/// The `kv` prefix a catalogue is stored under, before its address.
pub const CATALOGUE_PREFIX: &str = "extension.catalogue:";

/// The `kv` prefix the revocations of an extension's files are stored under, before their digest.
pub const REVOKED_PREFIX: &str = "extension.revoked:";

/// The shape of `index.json` this Tervin reads. 0 may change, as the extensions' own contract may.
pub(crate) const FORMAT: u32 = 0;

/// What a signature is made for, so one made for a Git commit or a mail is not a catalogue's.
pub const NAMESPACE: &str = "tervin-catalogue";

/// macOS's own, by its whole path: what decides whether a signature holds is not whichever
/// program of that name comes first on the person's PATH.
const CHECKER: &str = "/usr/bin/ssh-keygen";

/// How long the check may take. It reads two small files and connects to nothing.
const CHECK_LIMIT: Duration = Duration::from_secs(10);

/// The most entries of one list, the most it revokes, and the most catalogues. Every entry goes to
/// the page, which searches them as the person types, and every revocation is a row of its own.
const MAX_ENTRIES: usize = 1000;
const MAX_CATALOGUES: usize = 8;

/// The longest name and licence, and the longest description and reason: one line and about four
/// lines of the page.
const MAX_SHORT: usize = 64;
const MAX_LONG: usize = 300;

/// What a program of a revoked extension was stopped for.
pub(crate) const STOPPED: &str = "Stopped because a catalogue you added revoked its files.";

/// One extension a catalogue lists.
///
/// A field that is not here is ignored, so a list can say more to a later Tervin and still be read
/// by this one. What must not be ignored needs another [`FORMAT`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    /// The Git address its files are at, and the commit.
    pub repository: String,
    pub commit: String,
    /// The digest `block_engine::extension::read` gives those files.
    pub sha256: String,
    pub licence: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Revoked {
    pub(crate) sha256: String,
    pub(crate) reason: String,
}

/// `index.json`. No field has a default: a misspelt `revoked` is refused and not read as none.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct Index {
    number: u32,
    entries: Vec<Entry>,
    revoked: Vec<Revoked>,
}

#[derive(Deserialize)]
struct Envelope {
    format: u32,
}

/// A list whose signature holds, from one commit. It is not parsed yet: whose it is comes first.
#[derive(Debug, Clone)]
pub struct Checked {
    signed: Signed,
    key: String,
    /// When it was read, which is what the page says however long the sheet was open.
    at: String,
}

/// What the person is shown before a catalogue is added, and sends back to add it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Sheet {
    pub address: String,
    pub commit: String,
    /// The key's fingerprint, `SHA256:…`, as `ssh-keygen -l` prints it.
    pub key: String,
    pub number: u32,
    pub entries: usize,
}

/// The last few catalogues that were looked at, waiting for an answer.
#[derive(Debug, Default)]
pub struct Looked(parking_lot::Mutex<Vec<Checked>>);

impl Looked {
    /// One for each of a few windows, at most a megabyte each.
    const MOST: usize = 4;

    fn keep(&self, checked: Checked) {
        let mut held = self.0.lock();
        held.push(checked);
        if held.len() > Self::MOST {
            held.remove(0);
        }
    }

    fn get(&self, address: &str, key: &str, commit: &str) -> Option<Checked> {
        let held = self.0.lock();
        let found = held.iter().find(|c| {
            c.key == key && c.signed.origin.address == address && c.signed.origin.commit == commit
        });
        found.cloned()
    }
}

/// Why the last read of a catalogue was stopped.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stopped {
    pub at: String,
    pub why: String,
}

/// One catalogue as it is stored: the text that was signed, and what was agreed to about it.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Kept {
    address: String,
    /// The fingerprint the person was shown and agreed to.
    key: String,
    number: u32,
    commit: String,
    /// When this list was read, RFC 3339.
    at: String,
    index: String,
    stopped: Option<Stopped>,
}

/// One catalogue, as the page draws it.
#[derive(Debug, Clone, Serialize)]
pub struct Catalogue {
    pub address: String,
    pub key: String,
    pub number: u32,
    pub commit: String,
    pub at: String,
    pub entries: Vec<Entry>,
    pub stopped: Option<Stopped>,
}

/// That a catalogue revoked the files an extension was agreed to with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Revocation {
    pub sha256: String,
    /// The catalogue's address, and its reason in its own words.
    pub by: String,
    pub reason: String,
    pub at: String,
    /// Whether the person turned the extension on again over this.
    pub on: bool,
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("extension_catalogue", why)
}

/// `text` with what would hide or turn it around taken out, or why it cannot be used.
fn clean(what: &str, text: &mut String, most: usize) -> std::result::Result<(), String> {
    let cleaned: String = text.chars().filter(|c| plain_char(*c)).collect();
    *text = cleaned.trim().to_string();
    if text.is_empty() || text.chars().count() > most {
        return Err(format!(
            "its {what} is empty or longer than {most} characters"
        ));
    }
    Ok(())
}

fn is_digest(text: &str) -> bool {
    text.len() == 64
        && text
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl Entry {
    pub(crate) fn check(&mut self) -> std::result::Result<(), String> {
        if !is_id(&self.id) {
            return Err("its id is not a publisher and a name in lowercase".into());
        }
        if !is_version(&self.version) {
            return Err("its version is not three whole numbers".into());
        }
        // As Git is given it, so what is drawn is what is fetched.
        self.repository = extension_git::address(&self.repository)
            .map_err(|_| "its repository is not a public https address")?
            .to_string();
        if !extension_git::is_commit(&self.commit) {
            return Err("its commit is not 40 hexadecimal characters".into());
        }
        if !is_digest(&self.sha256) {
            return Err("its sha256 is not 64 lowercase hexadecimal characters".into());
        }
        clean("name", &mut self.name, MAX_SHORT)?;
        clean("licence", &mut self.licence, MAX_SHORT)?;
        clean("description", &mut self.description, MAX_LONG)
    }
}

/// Read `text` as an `index.json`, or say in one sentence why it cannot be used.
pub(crate) fn parse(text: &[u8]) -> std::result::Result<Index, String> {
    let bad = |why: &dyn std::fmt::Display| format!("{INDEX} cannot be used: {why}.");
    // First and alone: another format can hold what this one has no name for.
    let Envelope { format } = serde_json::from_slice(text).map_err(|e| bad(&e))?;
    if format != FORMAT {
        return Err(bad(&format!(
            "it is written in format {format}, and this Tervin reads format {FORMAT} only"
        )));
    }
    let mut index: Index = serde_json::from_slice(text).map_err(|e| bad(&e))?;
    if index.entries.len() > MAX_ENTRIES {
        return Err(bad(&format!("it lists more than {MAX_ENTRIES} extensions")));
    }
    let mut ids = BTreeSet::new();
    for entry in &mut index.entries {
        entry
            .check()
            .map_err(|why| bad(&format!("of the entry {:?}, {why}", entry.id)))?;
        if !ids.insert(entry.id.clone()) {
            return Err(bad(&format!("it lists {} twice", entry.id)));
        }
    }
    if index.revoked.len() > MAX_ENTRIES {
        return Err(bad(&format!("it revokes more than {MAX_ENTRIES}")));
    }
    let mut digests = BTreeSet::new();
    for revoked in &mut index.revoked {
        if !is_digest(&revoked.sha256) {
            return Err(bad(&format!(
                "it revokes {:?}, which is not a sha256",
                revoked.sha256
            )));
        }
        // Two reasons for one digest would take turns, and undo what the person answered each time.
        if !digests.insert(revoked.sha256.clone()) {
            return Err(bad(&format!("it revokes {} twice", revoked.sha256)));
        }
        clean("reason", &mut revoked.reason, MAX_LONG)
            .map_err(|why| bad(&format!("it revokes {}, and {why}", revoked.sha256)))?;
        let listed = index.entries.iter().find(|e| e.sha256 == revoked.sha256);
        if let Some(entry) = listed {
            return Err(bad(&format!("it lists {} and revokes it too", entry.id)));
        }
    }
    Ok(index)
}

/// The fingerprint of the key that made `signature` over `index`, or why it does not hold.
///
/// `check-novalidate` checks the signature over these bytes with the key the signature file
/// carries, and leaves whose key it is to the caller: here, to the fingerprint that was pinned.
pub(crate) fn signer(index: &[u8], signature: &[u8]) -> Result<String> {
    let unchecked = |why: &dyn std::fmt::Display| {
        refused(format!(
            "Tervin could not check the signature, so it did not use the list: {why}."
        ))
    };
    let scratch = Scratch::new(&std::env::temp_dir()).map_err(|e| unchecked(&e))?;
    for (name, bytes) in [(INDEX, index), (SIGNATURE, signature)] {
        std::fs::write(scratch.0.join(name), bytes).map_err(|e| unchecked(&e))?;
    }
    let mut command = Command::new(CHECKER);
    command
        .args(["-Y", "check-novalidate", "-n", NAMESPACE, "-s", SIGNATURE])
        .current_dir(&scratch.0)
        .stdin(std::fs::File::open(scratch.0.join(INDEX)).map_err(|e| unchecked(&e))?)
        .env_clear();
    let (status, printed, said) =
        binaries::run_bounded_whole_within(&mut command, CHECK_LIMIT, 1024).map_err(
            |e| match e {
                RunFailure::NotStarted(e) => unchecked(&format!("{CHECKER} did not start: {e}")),
                _ => unchecked(&format!("{CHECKER} did not finish")),
            },
        )?;
    if !status.success() {
        let said = String::from_utf8_lossy(&said);
        let said: String = said
            .lines()
            .next()
            .unwrap_or("nothing")
            .chars()
            .take(200)
            .collect();
        return Err(refused(format!(
            "{SIGNATURE} is not a signature of {INDEX} for “{NAMESPACE}”. ssh-keygen said: {said}"
        )));
    }
    let printed = String::from_utf8_lossy(&printed);
    let key = printed
        .trim_end()
        .strip_prefix(&format!("Good \"{NAMESPACE}\" signature with "))
        .and_then(|rest| rest.split_once(" key "));
    match key {
        // 43 characters of base64 are a SHA-256.
        Some(("ED25519", key)) if key.len() == 50 && key.starts_with("SHA256:") => {
            Ok(key.to_string())
        }
        Some((kind, _)) => Err(refused(format!(
            "The list is signed with a key of the kind {kind}. Tervin takes ED25519 keys only."
        ))),
        None => Err(unchecked(&format!(
            "{CHECKER} answered in words it does not know"
        ))),
    }
}

fn check(signed: Signed) -> Result<Checked> {
    Ok(Checked {
        key: signer(&signed.index, &signed.signature)?,
        at: tervin_core::now().to_rfc3339(),
        signed,
    })
}

/// Every catalogue there is, in the order they were added. One whose record cannot be read is
/// left out, and logged.
fn all(store: &Store) -> Result<Vec<Kept>> {
    let rows = store.kv_under(CATALOGUE_PREFIX)?;
    let read = rows.into_iter().filter_map(|row| {
        let (key, value) = row
            .inspect_err(|key| tracing::warn!("{key} is not text"))
            .ok()?;
        serde_json::from_str::<Kept>(&value)
            .inspect_err(|e| tracing::warn!("{key} could not be read: {e}"))
            .ok()
    });
    Ok(read.collect())
}

/// The catalogue at `address`, and its record as it is written, for [`Store::kv_swap`].
fn one(store: &Store, address: &str) -> Result<(Kept, String)> {
    let stored = store.kv_get(&format!("{CATALOGUE_PREFIX}{address}"))?;
    stored
        .and_then(|text| Some((serde_json::from_str(&text).ok()?, text)))
        .ok_or_else(|| refused(format!("No catalogue at {address} is added.")))
}

/// Store `kept` in the place of `was`, or of nothing, and say whether that was still there.
fn swap(store: &Store, was: Option<&str>, kept: &Kept) -> Result<bool> {
    let key = format!("{CATALOGUE_PREFIX}{}", kept.address);
    Ok(store.kv_swap(&key, was, &serde_json::to_string(kept)?)?)
}

/// Every catalogue, with what it listed when it was last read. Connects to nothing.
///
/// Each entry has the version its catalogue lists for an id, which is what an update of an
/// installed extension can be offered from (#958).
pub fn list(store: &Store) -> Result<Vec<Catalogue>> {
    let kept = all(store)?.into_iter().map(|kept| {
        let (entries, unread) = match parse(kept.index.as_bytes()) {
            Ok(index) => (index.entries, None),
            Err(why) => (
                Vec::new(),
                Some(Stopped {
                    at: kept.at.clone(),
                    why,
                }),
            ),
        };
        Catalogue {
            address: kept.address,
            key: kept.key,
            number: kept.number,
            commit: kept.commit,
            at: kept.at,
            entries,
            stopped: unread.or(kept.stopped),
        }
    });
    Ok(kept.collect())
}

/// Fetch and check the catalogue at `address`, for the person to answer about. Adds nothing.
pub fn look(state: &AppState, address: &str) -> Result<Sheet> {
    look_at(
        &state.store,
        &state.looked_catalogues,
        extension_git::fetch_index(address, &Default::default())?,
    )
}

/// What [`look`] does with what a fetch answered.
#[doc(hidden)]
pub fn look_at(store: &Store, looked: &Looked, signed: Signed) -> Result<Sheet> {
    let checked = check(signed)?;
    let index = parse(&checked.signed.index).map_err(refused)?;
    let origin = checked.signed.origin.clone();
    if one(store, &origin.address).is_ok() {
        return Err(refused(format!(
            "The catalogue at {} is added already. To agree to another key, remove it and add it \
             again.",
            origin.address
        )));
    }
    let sheet = Sheet {
        address: origin.address,
        commit: origin.commit,
        key: checked.key.clone(),
        number: index.number,
        entries: index.entries.len(),
    };
    looked.keep(checked);
    Ok(sheet)
}

/// Add what [`look`] read, if it is still what the sheet showed. Does not connect.
pub fn add(state: &AppState, address: &str, key: &str, commit: &str) -> Result<()> {
    let _changing = crate::extension_program::CHANGING.lock();
    let looked = &state.looked_catalogues;
    add_at(
        &state.store,
        &extensions::dir(),
        looked,
        address,
        key,
        commit,
        &stop(state),
    )
}

/// What stops the program of an extension, and says whether it is gone.
type Stop<'a> = dyn Fn(&str) -> bool + 'a;

fn stop(state: &AppState) -> impl Fn(&str) -> bool + '_ {
    |id| state.programs.stop_and_wait(id, STOPPED)
}

fn add_at(
    store: &Store,
    root: &Path,
    looked: &Looked,
    address: &str,
    key: &str,
    commit: &str,
    stop: &Stop,
) -> Result<()> {
    let checked = looked.get(address, key, commit).ok_or_else(|| {
        refused("Tervin no longer holds the list that was drawn. Read the address again.")
    })?;
    if all(store)?.len() >= MAX_CATALOGUES {
        return Err(refused(format!(
            "Tervin keeps at most {MAX_CATALOGUES} catalogues. Remove one to add this one."
        )));
    }
    let index = parse(&checked.signed.index).map_err(refused)?;
    let left = turn_off(store, root, address, &index, stop)?;
    if !swap(store, None, &keep(checked, &index)?)? {
        return Err(refused(format!(
            "The catalogue at {address} is added already."
        )));
    }
    all_stopped(left)
}

/// Read the catalogue at `address` again, on the person's press. A read that was stopped is on
/// its row, with what was read before.
pub fn read(state: &AppState, address: &str) -> Result<()> {
    // Only what was added is read, whatever this is asked for.
    one(&state.store, address)?;
    let got = extension_git::fetch_index(address, &Default::default());
    take(state, address, got)
}

/// What [`read`] does with what a fetch answered.
#[doc(hidden)]
pub fn take(state: &AppState, address: &str, got: Result<Signed>) -> Result<()> {
    let got = got.and_then(check);
    let _changing = crate::extension_program::CHANGING.lock();
    take_at(&state.store, &extensions::dir(), address, got, &stop(state))
}

fn take_at(
    store: &Store,
    root: &Path,
    address: &str,
    got: Result<Checked>,
    stop: &Stop,
) -> Result<()> {
    loop {
        // As it is now, not as it was when the fetch began: another read may have ended since.
        let (mut kept, was) = one(store, address)?;
        let follows = match &got {
            Ok(checked) => follows(&kept, checked).map(|index| (checked, index)),
            Err(why) => Err(refused(&why.message)),
        };
        match follows {
            Ok((checked, index)) => {
                let left = turn_off(store, root, address, &index, stop)?;
                if swap(store, Some(&was), &keep(checked.clone(), &index)?)? {
                    return all_stopped(left);
                }
            }
            Err(why) => {
                kept.stopped = Some(Stopped {
                    at: tervin_core::now().to_rfc3339(),
                    why: why.message,
                });
                if swap(store, Some(&was), &kept)? {
                    return Ok(());
                }
            }
        }
    }
}

/// The list in `checked`, if it can take the place of `kept`.
fn follows(kept: &Kept, checked: &Checked) -> Result<Index> {
    if checked.key != kept.key {
        return Err(refused(format!(
            "The list is signed with another key. You agreed to {}, and this one is {}. If its \
             maintainer says the key changed, remove the catalogue and add it again.",
            kept.key, checked.key
        )));
    }
    let index = parse(&checked.signed.index).map_err(refused)?;
    let number = index.number;
    if number < kept.number {
        return Err(refused(format!(
            "The list has number {number}, and number {} was read before. An older list can be \
             missing what was revoked since.",
            kept.number
        )));
    }
    if number == kept.number && checked.signed.index != kept.index.as_bytes() {
        return Err(refused(format!(
            "The list changed and its number is still {number}, so Tervin cannot tell which of \
             the two is newer."
        )));
    }
    Ok(index)
}

/// `checked`, as it is stored.
fn keep(checked: Checked, index: &Index) -> Result<Kept> {
    let Signed {
        origin,
        index: text,
        ..
    } = checked.signed;
    Ok(Kept {
        address: origin.address,
        commit: origin.commit,
        key: checked.key,
        number: index.number,
        at: checked.at,
        index: String::from_utf8(text)
            .map_err(|_| refused(format!("{INDEX} is not UTF-8 text.")))?,
        stopped: None,
    })
}

/// Record what `index` revokes, installed or not, then stop the program of everything that is off.
/// Answers with the ids of those that would not stop.
fn turn_off(
    store: &Store,
    root: &Path,
    by: &str,
    index: &Index,
    stop: &Stop,
) -> Result<Vec<String>> {
    let marked = index.revoked.iter().try_for_each(|r| mark(store, by, r));
    // Also where a later record could not be written: what is off already must not go on.
    let mut left = extensions::ids(root)?;
    left.retain(|id| {
        let key = format!("{}{id}", extensions::CONSENT_PREFIX);
        consented_digest(store, &key).is_some_and(|digest| is_off(store, &digest)) && !stop(id)
    });
    marked.map(|()| left)
}

fn all_stopped(left: Vec<String>) -> Result<()> {
    if left.is_empty() {
        return Ok(());
    }
    Err(refused(format!(
        "A catalogue revoked {}, and Tervin could not stop its program. It is off and cannot be \
         started again.",
        left.join(", ")
    )))
}

/// Forget the catalogue at `address`. What it revoked stays off.
pub fn remove(state: &AppState, address: &str) -> Result<()> {
    let _changing = crate::extension_program::CHANGING.lock();
    one(&state.store, address)?;
    Ok(state
        .store
        .kv_delete(&format!("{CATALOGUE_PREFIX}{address}"))?)
}

/// Fetch the files of the entry `id` of the catalogue at `address`, if it is still the one with
/// `sha256`, and refuse files that are not the ones it lists. Installs nothing.
pub fn fetch(store: &Store, address: &str, id: &str, sha256: &str, way: &Way) -> Result<Fetched> {
    let entry = entry(store, address, id, sha256)?;
    let got = extension_git::fetch(&entry.repository, &entry.commit, way)?;
    listed(&entry, got)
}

fn entry(store: &Store, address: &str, id: &str, sha256: &str) -> Result<Entry> {
    let index = parse(one(store, address)?.0.index.as_bytes()).map_err(refused)?;
    let mut entries = index.entries.into_iter();
    entries
        .find(|e| e.id == id && e.sha256 == sha256)
        .ok_or_else(|| {
            refused(format!(
                "The catalogue does not list those files of {id} any more. Nothing was installed."
            ))
        })
}

/// `got`, if it is what `entry` lists.
pub(crate) fn listed(entry: &Entry, got: Fetched) -> Result<Fetched> {
    let found = &got.extension;
    if found.digest != entry.sha256 {
        return Err(refused(format!(
            "The files at that commit are not the ones the catalogue lists: it says SHA-256 {}, \
             and theirs is {}. Nothing was installed.",
            entry.sha256, found.digest
        )));
    }
    if found.manifest.id != entry.id || found.manifest.version != entry.version {
        return Err(refused(format!(
            "The catalogue lists {} {}, and the files are {} {}. Nothing was installed.",
            entry.id, entry.version, found.manifest.id, found.manifest.version
        )));
    }
    Ok(got)
}

/// What catalogues revoked of the files with `digest`. A record that cannot be read is an error, and
/// [`is_off`] takes it for a revocation.
pub(crate) fn revoked(store: &Store, digest: &str) -> Result<Vec<Revocation>> {
    match store.kv_get(&format!("{REVOKED_PREFIX}{digest}"))? {
        Some(text) => Ok(serde_json::from_str(&text)?),
        None => Ok(Vec::new()),
    }
}

/// Whether the files with `digest` were revoked and the person has not turned them on again.
pub(crate) fn is_off(store: &Store, digest: &str) -> bool {
    revoked(store, digest).map_or(true, |found| found.iter().any(|r| !r.on))
}

/// Record that the catalogue at `by` revokes some files. One already recorded, with the same reason,
/// is left as the person left it.
fn mark(store: &Store, by: &str, row: &Revoked) -> Result<()> {
    let key = format!("{REVOKED_PREFIX}{}", row.sha256);
    loop {
        let was = store.kv_get(&key)?;
        let mut known: Vec<Revocation> = match was.as_deref().map(serde_json::from_str) {
            None => Vec::new(),
            Some(Ok(known)) => known,
            // Off as it is, and what it held is not written over.
            Some(Err(_)) => return Ok(()),
        };
        if known.iter().any(|r| r.by == by && r.reason == row.reason) {
            return Ok(());
        }
        known.retain(|r| r.by != by);
        known.push(Revocation {
            sha256: row.sha256.clone(),
            by: by.to_string(),
            reason: row.reason.clone(),
            at: tervin_core::now().to_rfc3339(),
            on: false,
        });
        if store.kv_swap(&key, was.as_deref(), &serde_json::to_string(&known)?)? {
            return Ok(());
        }
    }
}

/// Turn `id` on again, on the person's press: over the revocations its row showed, where it was
/// revoked, and over the person's own off. Starts nothing.
pub fn turn_on(state: &AppState, id: &str, shown: &[Revocation]) -> Result<()> {
    let _changing = crate::extension_program::CHANGING.lock();
    turn_on_at(&state.store, id, shown)
}

pub(crate) fn turn_on_at(store: &Store, id: &str, shown: &[Revocation]) -> Result<()> {
    let changed = || {
        refused(format!(
            "What was revoked of {id} is not what its row showed. Read the row again."
        ))
    };
    let consent = format!("{}{id}", extensions::CONSENT_PREFIX);
    let digest = consented_digest(store, &consent).ok_or_else(changed)?;
    let key = format!("{REVOKED_PREFIX}{digest}");
    let was = store.kv_get(&key)?;
    let mut now = revoked(store, &digest)?;
    let off = extensions::switched_off(store, id);
    if now != shown || (now.is_empty() && !off) {
        return Err(changed());
    }
    // An answer of its own, and first: a start that was pressed or approved before it, in any
    // Tervin, is held to the answer it was pressed under and ends.
    if !renew_consent(store, &consent)? {
        return Err(changed());
    }
    now.iter_mut().for_each(|r| r.on = true);
    if !now.is_empty() && !store.kv_swap(&key, was.as_deref(), &serde_json::to_string(&now)?)? {
        return Err(changed());
    }
    Ok(store.kv_delete(&format!("{}{id}", extensions::OFF_PREFIX))?)
}

/// A real repository over the transport `extension_git.rs`'s tests stand up, and signatures the
/// real `ssh-keygen` makes. Nothing leaves this machine.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::extension_git::tests::{Bench, HOST};
    use crate::extension_git::Held;
    use serde_json::{json, Value};
    use std::path::PathBuf;

    const ID: &str = "example-dev.release";

    /// A catalogue's repository, and what Tervin keeps.
    struct Desk {
        served: Bench,
        store: Store,
        looked: Looked,
        address: String,
    }

    impl Desk {
        fn new() -> Self {
            let desk = Self {
                served: Bench::new(),
                store: Store::open_in_memory().unwrap(),
                looked: Looked::default(),
                address: format!("https://{HOST}/ext.git"),
            };
            desk.make_key("key");
            desk
        }

        fn root(&self) -> PathBuf {
            self.served.at("extensions")
        }

        fn ssh_keygen(&self, args: &[&str]) -> String {
            let out = Command::new("ssh-keygen")
                .args(args)
                .current_dir(self.served.at("work"))
                .output()
                .unwrap();
            assert!(out.status.success(), "{args:?}: {out:?}");
            String::from_utf8(out.stdout).unwrap()
        }

        fn make_key(&self, name: &str) {
            let at = self.served.at(name).display().to_string();
            self.ssh_keygen(&["-q", "-t", "ed25519", "-N", "", "-C", "", "-f", &at]);
        }

        fn fingerprint(&self, name: &str) -> String {
            let at = self.served.at(name).display().to_string();
            let said = self.ssh_keygen(&["-l", "-f", &at]);
            said.split(' ').nth(1).unwrap().to_string()
        }

        /// Sign what `index.json` is now, as a maintainer does, and serve the commit.
        fn sign(&self, key: &str, namespace: &str) {
            let _ = std::fs::remove_file(self.served.at("work").join(SIGNATURE));
            let key = self.served.at(key).display().to_string();
            self.ssh_keygen(&["-q", "-Y", "sign", "-f", &key, "-n", namespace, INDEX]);
            self.served.commit("list");
        }

        fn publish(&self, number: u32, entries: Value, revoked: Value) {
            self.served.put(INDEX, list_of(number, entries, revoked));
            self.sign("key", NAMESPACE);
        }

        fn fetched(&self) -> Result<Signed> {
            extension_git::fetch_index(&self.address, &self.served.way())
        }

        fn add(&self) {
            let sheet = look_at(&self.store, &self.looked, self.fetched().unwrap()).unwrap();
            self.agree(&sheet.key, &sheet.commit).unwrap();
        }

        fn agree(&self, key: &str, commit: &str) -> Result<()> {
            let (store, looked) = (&self.store, &self.looked);
            add_at(
                store,
                &self.root(),
                looked,
                &self.address,
                key,
                commit,
                &|_| true,
            )
        }

        /// Read it again, and answer with its row.
        fn read(&self) -> Catalogue {
            let got = self.fetched().and_then(check);
            take_at(&self.store, &self.root(), &self.address, got, &|_| true).unwrap();
            list(&self.store).unwrap().remove(0)
        }

        /// Install the folder of `from`, and answer with its digest.
        fn install(&self, from: &Bench) -> String {
            let _ = std::fs::remove_dir_all(from.at("work/.git"));
            let folder = from.at("work").canonicalize().unwrap();
            let sheet = {
                let way = Way::default();
                extensions::inspect(&self.store, &self.root(), &folder, &way).unwrap()
            };
            let (store, root) = (&self.store, self.root());
            extensions::install(
                store,
                &root,
                &folder,
                &sheet.digest,
                sheet.replaces.as_deref(),
            )
            .unwrap();
            sheet.digest
        }

        fn row(&self) -> extensions::Row {
            extensions::list(&self.store, &self.root())
                .unwrap()
                .remove(0)
        }

        /// Whether the row says it is in use, and the picker agrees.
        fn in_use(&self) -> bool {
            let row = self.row();
            let offered = !extensions::saved_commands(&self.store, &self.root()).is_empty();
            assert_eq!(row.problem.is_none(), offered, "{:?}", row.problem);
            offered
        }
    }

    fn list_of(number: u32, entries: Value, revoked: Value) -> String {
        let index = json!({
            "format": 0, "number": number, "entries": entries, "revoked": revoked,
        });
        serde_json::to_string_pretty(&index).unwrap()
    }

    fn listed_as(sha256: &str, commit: &str) -> Value {
        json!({
            "id": ID, "name": "Release", "description": "Cuts a release", "version": "1.0.0",
            "repository": format!("https://{HOST}/ext.git"), "commit": commit, "sha256": sha256,
            "licence": "MIT",
        })
    }

    fn any() -> Value {
        listed_as(&"a".repeat(64), &"b".repeat(40))
    }

    #[test]
    fn its_fingerprint_is_shown_first_and_only_what_was_shown_is_added() {
        let desk = Desk::new();
        desk.publish(3, json!([any()]), json!([]));
        let sheet = look_at(&desk.store, &desk.looked, desk.fetched().unwrap()).unwrap();
        // What the maintainer's own tool prints for the key.
        assert_eq!(sheet.key, desk.fingerprint("key"));
        assert_eq!((sheet.number, sheet.entries), (3, 1));
        assert!(list(&desk.store).unwrap().is_empty(), "looking added it");

        let looked = tervin_core::now().to_rfc3339();
        let connections = desk.served.asked().len();
        desk.make_key("other");
        assert!(desk
            .agree(&desk.fingerprint("other"), &sheet.commit)
            .is_err());
        assert!(desk.agree(&sheet.key, &"0".repeat(40)).is_err());
        assert!(list(&desk.store).unwrap().is_empty());
        desk.agree(&sheet.key, &sheet.commit).unwrap();
        let row = list(&desk.store).unwrap().remove(0);
        assert_eq!((row.key, row.number), (sheet.key, 3));
        assert_eq!(row.entries[0].id, ID);
        assert!(row.stopped.is_none());
        // When it was read, not when it was agreed to.
        let at = |text: &str| text.parse::<jiff::Timestamp>().unwrap();
        assert!(at(&row.at) <= at(&looked));
        assert_eq!(desk.served.asked().len(), connections, "adding connected");
        // Adding again is not a way to another key.
        let again = look_at(&desk.store, &desk.looked, desk.fetched().unwrap());
        assert!(again.unwrap_err().message.contains("added already"));
        // Nor is the window's plain settings write.
        let key = format!("{CATALOGUE_PREFIX}{}", desk.address);
        let refused = crate::commands::write_setting(&desk.store, &key, "{}").unwrap_err();
        assert_eq!(refused.code, "reserved_setting");
    }

    #[test]
    fn another_key_a_bad_signature_and_an_older_list_each_stop_the_read_and_keep_what_was_there() {
        let desk = Desk::new();
        desk.publish(7, json!([any()]), json!([]));
        desk.add();
        let first = list(&desk.store).unwrap().remove(0);
        let kept = |says: &str| {
            let row = desk.read();
            let why = row.stopped.expect("the read went through").why;
            assert!(why.contains(says), "{says}: {why}");
            assert_eq!(
                (row.number, &row.at, &row.commit),
                (7, &first.at, &first.commit)
            );
            assert_eq!((&row.key, &row.entries), (&first.key, &first.entries));
        };

        // The list changed after it was signed.
        let list = |number| list_of(number, json!([]), json!([]));
        desk.served.put(INDEX, list(8));
        desk.served.commit("tampered");
        kept("is not a signature of index.json");
        // Signed for something else.
        desk.sign("key", "git");
        kept("namespace does not match");
        // Signed, and by somebody else.
        desk.make_key("other");
        desk.sign("other", NAMESPACE);
        kept(&format!("this one is {}", desk.fingerprint("other")));
        // Whose it is comes before what is wrong with it.
        desk.served.put(INDEX, "{\"format\":0,\"number\":8}");
        desk.sign("other", NAMESPACE);
        kept("signed with another key");
        // The right key over an older list, over another one of the same number, and over no list.
        desk.publish(6, json!([]), json!([]));
        kept("number 6, and number 7 was read before");
        desk.publish(7, json!([]), json!([]));
        kept("its number is still 7");
        desk.served.put(INDEX, "{\"format\":0,\"number\":8}");
        desk.sign("key", NAMESPACE);
        kept("index.json cannot be used");
        // Neither file, one too large, and no server.
        desk.served.put(SIGNATURE, vec![b'x'; 5000]);
        desk.served.commit("large");
        kept("5000 bytes");
        desk.served.git(&["rm", "-q", "-f", SIGNATURE], None);
        desk.served.commit("unsigned");
        kept("could not read index.json.sig");
        let mut nobody = desk.served.way();
        nobody.look_up_nothing();
        let got = extension_git::fetch_index(&desk.address, &nobody).and_then(check);
        take_at(&desk.store, &desk.root(), &desk.address, got, &|_| true).unwrap();
        let row = super::list(&desk.store).unwrap().remove(0);
        assert!(row.stopped.unwrap().why.contains("was not found"));
        assert_eq!(row.at, first.at);

        // The next good one takes its place, and the same one twice is no fault.
        desk.publish(9, json!([]), json!([]));
        for _ in 0..2 {
            let row = desk.read();
            assert_eq!((row.number, row.stopped), (9, None));
            assert!(row.entries.is_empty());
        }
    }

    #[test]
    fn a_key_of_another_kind_is_refused_by_name() {
        let desk = Desk::new();
        let at = desk.served.at("ecdsa").display().to_string();
        desk.ssh_keygen(&["-q", "-t", "ecdsa", "-N", "", "-f", &at]);
        desk.served.put(INDEX, list_of(1, json!([]), json!([])));
        desk.sign("ecdsa", NAMESPACE);
        let why = check(desk.fetched().unwrap())
            .map(|_| ())
            .unwrap_err()
            .message;
        assert!(why.contains("ED25519 keys only"), "{why}");
    }

    #[test]
    fn files_that_are_not_the_ones_listed_are_refused_and_the_ones_that_are_go_to_the_sheet() {
        let desk = Desk::new();
        let theirs = Bench::new();
        let commit = theirs.git(&["rev-parse", "HEAD"], None);
        let address = format!("https://{HOST}/ext.git");
        let digest = extension_git::fetch(&address, &commit, &theirs.way())
            .unwrap()
            .extension
            .digest;
        theirs.put("LICENSE", "MIT");
        let later = theirs.commit("one more file");
        let mut renamed = listed_as(&digest, &commit);
        renamed["version"] = json!("1.0.1");
        let get = |sha256: &str| fetch(&desk.store, &desk.address, ID, sha256, &theirs.way());
        for (number, entry, says) in [
            (
                1,
                listed_as(&digest, &later),
                "are not the ones the catalogue lists",
            ),
            (2, renamed, "lists example-dev.release 1.0.1"),
        ] {
            desk.publish(number, json!([entry]), json!([]));
            if number == 1 {
                desk.add();
            }
            desk.read();
            let why = get(&digest).unwrap_err().message;
            assert!(
                why.contains(says) && why.contains("Nothing was installed"),
                "{why}"
            );
        }
        desk.publish(3, json!([listed_as(&digest, &commit)]), json!([]));
        desk.read();
        // The row that was drawn is not listed any more.
        assert!(get(&"a".repeat(64)).is_err());
        let got = get(&digest).unwrap();
        assert_eq!(got.origin.commit, commit);
        // And what is installed is pinned to it, by the installer every other one goes through.
        let held = Held::default();
        let origin = got.origin.clone();
        held.keep(got);
        let (store, root) = (&desk.store, desk.root());
        extensions::install_fetched(store, &root, &held, &origin, &digest, None, |_| Ok(()))
            .unwrap();
        assert_eq!(
            desk.row().origin.unwrap().from,
            extensions::Source::Git(origin)
        );
    }

    #[test]
    fn what_is_revoked_is_off_until_the_person_turns_it_on_and_nothing_else_does() {
        let desk = Desk::new();
        let theirs = Bench::new();
        let digest = desk.install(&theirs);
        assert!(desk.in_use());
        let revoke = |reason: &str| json!([{ "sha256": digest, "reason": reason }]);
        desk.publish(1, json!([]), revoke("It sends\u{202e} your keys away"));
        // Adding is a read too.
        desk.add();
        assert!(!desk.in_use());
        let row = desk.row();
        assert_eq!(row.revoked.len(), 1);
        assert_eq!(row.revoked[0].reason, "It sends your keys away");
        assert_eq!(row.revoked[0].by, desk.address);
        // Still there to see and to remove.
        assert!(row.ours && !row.files.is_empty());

        // On again over what was drawn, and only over that.
        let mut other = row.revoked.clone();
        other[0].reason = "something else".into();
        for shown in [&other[..], &[]] {
            assert!(turn_on_at(&desk.store, ID, shown).is_err());
        }
        // Switched off and on by the person, a revoked one is still revoked.
        extensions::switch_off(&desk.store, &desk.root(), ID).unwrap();
        assert!(turn_on_at(&desk.store, ID, &[]).is_err());
        assert!(!desk.in_use());
        turn_on_at(&desk.store, ID, &row.revoked).unwrap();
        assert!(desk.in_use());
        // What was said of these files says nothing of others that were put there switched off.
        extensions::switch_off(&desk.store, &desk.root(), ID).unwrap();
        let other = Bench::new();
        other.put("LICENSE", "other");
        desk.install(&other);
        assert!(turn_on_at(&desk.store, ID, &row.revoked).is_err());
        assert!(!desk.in_use());
        desk.install(&theirs);
        turn_on_at(&desk.store, ID, &desk.row().revoked).unwrap();
        assert!(desk.in_use());
        assert!(desk.row().revoked[0].on, "the row says it no more");
        desk.publish(2, json!([]), revoke("It sends your keys away"));
        desk.read();
        assert!(desk.in_use(), "the same reason was asked about twice");
        desk.publish(3, json!([]), revoke("It deletes files"));
        desk.read();
        assert!(!desk.in_use(), "a new reason was not said");

        // A list without it, and no list at all, turn nothing on.
        desk.publish(4, json!([]), json!([]));
        desk.read();
        assert!(!desk.in_use());
        // Nor does installing the same files again.
        desk.install(&theirs);
        assert!(!desk.in_use());
        desk.store
            .kv_delete(&format!("{CATALOGUE_PREFIX}{}", desk.address))
            .unwrap();
        assert!(!desk.in_use());
        // Nor does removing it and installing the same files from scratch. Others are another matter.
        extensions::remove(&desk.store, &desk.root(), ID).unwrap();
        desk.install(&theirs);
        assert!(!desk.in_use());
        assert_eq!(desk.row().revoked[0].reason, "It deletes files");
        theirs.put("LICENSE", "MIT");
        desk.install(&theirs);
        assert!(desk.in_use());
    }

    #[test]
    fn files_revoked_while_a_copy_is_away_or_differs_or_before_it_is_installed_are_off_too() {
        // The whole folder moved aside during the read, and put back.
        let desk = Desk::new();
        let digest = desk.install(&Bench::new());
        std::fs::rename(desk.root(), desk.served.at("aside")).unwrap();
        desk.publish(1, json!([]), json!([{ "sha256": digest, "reason": "Bad" }]));
        desk.add();
        std::fs::rename(desk.served.at("aside"), desk.root()).unwrap();
        assert!(!desk.in_use());

        let desk = Desk::new();
        let theirs = Bench::new();
        let digest = desk.install(&theirs);
        let file = desk.root().join(ID).join("commands.toml");
        let before = std::fs::read(&file).unwrap();
        std::fs::write(&file, "").unwrap();
        desk.publish(1, json!([]), json!([{ "sha256": digest, "reason": "Bad" }]));
        desk.add();
        std::fs::write(&file, before).unwrap();
        assert!(!desk.in_use());

        extensions::remove(&desk.store, &desk.root(), ID).unwrap();
        desk.install(&theirs);
        assert!(!desk.in_use());
        assert_eq!(desk.row().revoked[0].reason, "Bad");
        // A record that cannot be read is not taken for none, nor written over.
        let key = format!("{REVOKED_PREFIX}{digest}");
        desk.store.kv_set(&key, "[").unwrap();
        assert!(!desk.in_use());
        desk.read();
        assert_eq!(desk.store.kv_get(&key).unwrap().as_deref(), Some("["));
    }

    /// Two Tervins with one database: the second reads number 9 while the first is taking 8.
    #[test]
    fn an_older_list_does_not_take_the_place_of_a_newer_one_another_tervin_read_meanwhile() {
        let mut desk = Desk::new();
        let database = desk.served.at("tervin.db");
        desk.store = Store::open(&database).unwrap();
        let other = Store::open(&database).unwrap();
        let digest = desk.install(&Bench::new());
        desk.publish(7, json!([]), json!([]));
        desk.add();
        let bad = json!([{ "sha256": digest, "reason": "Bad" }]);
        desk.publish(8, json!([]), bad.clone());
        let eight = desk.fetched().and_then(check);
        desk.publish(9, json!([]), bad);
        let nine = std::cell::Cell::new(Some(desk.fetched().and_then(check)));
        let (root, address) = (desk.root(), desk.address.as_str());
        // Run between the comparison and the write, which is where the other one gets in.
        let meanwhile = |_: &str| {
            if let Some(nine) = nine.take() {
                take_at(&other, &root, address, nine, &|_| true).unwrap();
            }
            true
        };
        take_at(&desk.store, &root, address, eight, &meanwhile).unwrap();
        let row = list(&desk.store).unwrap().remove(0);
        assert_eq!(row.number, 9);
        assert!(row.stopped.unwrap().why.contains("number 8, and number 9"));
    }

    #[test]
    fn what_was_revoked_is_stopped_where_the_list_itself_cannot_be_stored() {
        let mut desk = Desk::new();
        let database = desk.served.at("tervin.db");
        desk.store = Store::open(&database).unwrap();
        let digest = desk.install(&Bench::new());
        desk.publish(1, json!([]), json!([]));
        desk.add();
        desk.publish(2, json!([]), json!([{ "sha256": digest, "reason": "Bad" }]));
        let got = desk.fetched().and_then(check);
        rusqlite::Connection::open(&database)
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER full BEFORE UPDATE ON kv WHEN NEW.key LIKE 'extension.catalogue:%'
                 BEGIN SELECT RAISE(ABORT, 'the disk is full'); END",
            )
            .unwrap();
        let stopped = std::cell::Cell::new(false);
        let stop = |_: &str| {
            stopped.set(true);
            true
        };
        assert!(take_at(&desk.store, &desk.root(), &desk.address, got, &stop).is_err());
        assert!(stopped.get() && !desk.in_use());
    }

    #[test]
    fn a_stop_that_answers_no_is_said_and_the_extension_stays_off() {
        let desk = Desk::new();
        let digest = desk.install(&Bench::new());
        desk.publish(1, json!([]), json!([]));
        desk.add();
        desk.publish(2, json!([]), json!([{ "sha256": digest, "reason": "Bad" }]));
        let got = desk.fetched().and_then(check);
        let asked = std::cell::RefCell::new(Vec::new());
        let stop = |id: &str| {
            asked.borrow_mut().push(id.to_string());
            false
        };
        let why = take_at(&desk.store, &desk.root(), &desk.address, got, &stop).unwrap_err();
        assert!(why.message.contains("could not stop its program"));
        assert_eq!(asked.into_inner(), [ID]);
        assert!(!desk.in_use());
        assert_eq!(list(&desk.store).unwrap()[0].number, 2);
    }

    #[test]
    fn a_field_tervin_does_not_know_is_ignored_and_everything_it_does_is_bounded() {
        let read = |index: Value| parse(index.to_string().as_bytes());
        let mut entry = any();
        entry["repository_id"] = json!(17);
        entry["name"] = json!("  Re\u{202e}lease\n ");
        entry["repository"] = json!("https://code.example.com/first/../second.git");
        let index = json!({
            "format": 0, "number": 1, "entries": [entry], "revoked": [], "mirrors": ["x"],
        });
        let entry = read(index).unwrap().entries.remove(0);
        assert_eq!(entry.name, "Release");
        // Drawn as it is fetched.
        assert_eq!(entry.repository, "https://code.example.com/second.git");

        let with = |field: &str, value: Value| {
            let mut entry = any();
            entry[field] = value;
            json!({ "format": 0, "number": 1, "entries": [entry], "revoked": [] })
        };
        let hash = "a".repeat(64);
        let twice = json!([{ "sha256": hash, "reason": "x" }, { "sha256": hash, "reason": "y" }]);
        let many: Vec<Value> = (0..=MAX_ENTRIES)
            .map(|n| {
                let mut entry = any();
                entry["id"] = json!(format!("example-dev.n{n}"));
                entry
            })
            .collect();
        for (index, says) in [
            (json!({ "format": 1, "lists": [] }), "written in format 1"),
            (
                json!({ "format": 0, "number": 1, "entries": [] }),
                "missing field `revoked`",
            ),
            (
                json!({ "format": 0, "number": -1, "entries": [], "revoked": [] }),
                "-1",
            ),
            (with("id", json!("../x")), "its id"),
            (with("name", json!("\u{202e}")), "its name is empty"),
            (with("name", json!("x".repeat(65))), "longer than 64"),
            (
                with("description", json!("x".repeat(301))),
                "longer than 300",
            ),
            (with("licence", json!("")), "its licence"),
            (with("version", json!("1.0")), "its version"),
            (
                with("repository", json!("https://127.0.0.1/x")),
                "its repository",
            ),
            (with("commit", json!("main")), "its commit"),
            (with("sha256", json!("A".repeat(64))), "its sha256"),
            (
                json!({ "format": 0, "number": 1, "entries": [any(), any()], "revoked": [] }),
                "twice",
            ),
            (
                json!({ "format": 0, "number": 1, "entries": many, "revoked": [] }),
                "more than 1000",
            ),
            (
                json!({ "format": 0, "number": 1, "entries": [], "revoked": twice }),
                "twice",
            ),
            (
                json!({ "format": 0, "number": 1, "entries": [any()],
                        "revoked": [{ "sha256": hash, "reason": "x" }] }),
                "revokes it too",
            ),
        ] {
            let why = read(index).unwrap_err();
            assert!(why.contains(says), "{says}: {why}");
        }
    }
}
