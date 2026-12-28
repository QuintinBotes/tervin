//! Watching the files the panel has open, and nothing else.
//!
//! A conflict used to be found only at Save. Somebody could edit for ten minutes against
//! a file an agent rewrote in the first thirty seconds, and the first they heard of it
//! was a refusal with all of that typing behind it. The refusal is right and stays —
//! [`crate::commands::fs_write_text`] compares the whole file byte for byte before it
//! writes — but arriving at the end of the work is the worst moment it could arrive.
//!
//! ## This is not the file watching the explorer refuses, and the difference is the point
//!
//! `ui/src/components/FileExplorer.tsx` says, in the panel and in the notice its Refresh
//! control prints, that there is no file watching and no auto-reveal. That decision is
//! about the **tree**, it is right, and nothing here weakens it: a watcher on a
//! repository is a permanent background cost for something you look at occasionally, and
//! rows that move while you are reading them are worse than rows that are a few seconds
//! old. The next person to read that refusal and then find this module is owed the
//! distinction, so here it is.
//!
//! What this watches is the **set of files the panel currently has open**, which is one
//! or two paths that are on screen with an editor over them. Registration is explicit —
//! [`OpenFiles::watch`] on open, [`OpenFiles::forget`] on close — so the set is exactly
//! what is on screen and cannot grow behind anyone's back. Nothing here walks a
//! directory, nothing here is recursive, and nothing here reaches the explorer: the only
//! thing that moves on screen because of this module is a line about the file you are
//! already looking at.
//!
//! ## Why a poll, and what happens when it cannot see
//!
//! `stat` per open file per [`POLL_INTERVAL`], the same instrument
//! [`crate::config_watch`] uses on the three hand-edited configuration files and for the
//! same reason: a kernel watch (`FSEvents`, `kqueue`, `inotify`) is a new dependency and
//! a per-platform surface, bought to be woken sooner about a change a person is about to
//! look at with their eyes. One or two stats every 400 ms is below anything measurable.
//!
//! The honesty rule decides the failure behaviour rather than the cost does. **A watch
//! that could not be established is reported as not established.** [`WatchedFile`]
//! carries `watching`, and it is false with the operating system's own sentence when the
//! file could not be stat-ed or read at registration; the panel then knows the only
//! protection left is the check at Save, which is exactly as strong as it was before this
//! module existed. Nothing degrades silently, and nothing claims to be watching a file it
//! is not.
//!
//! ## What "changed" means here is what "changed" means at Save
//!
//! The comparison is a SHA-256 of the bytes, against the digest of the text the caller
//! passed at registration — the same string it will pass to `fs_write_text` as
//! `expected`. So an event means *what is on disk is no longer what you opened*, which
//! is the precise condition the save refuses on. A stamp comparison would have been
//! cheaper and would have reported a `touch`, or a formatter that rewrote a file with
//! the bytes it already had, as a conflict that Save would then accept — a false alarm
//! about somebody's work is not much better than a missed one.
//!
//! Holding a digest rather than the text is what keeps the cost flat: 32 bytes per open
//! file against up to `commands::MAX_TEXT_FILE` of it.
//!
//! The baseline is the **caller's** copy and never a fresh read. A read taken here at
//! registration would hash whatever is on disk at that instant, so a change made between
//! the panel's read and this call would quietly *become* the baseline and would never be
//! reported — the one failure this module exists to prevent, reintroduced by the
//! convenience of not passing the text.

use crate::state::AppState;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

/// The event a change to an open file arrives on.
///
/// Named here rather than spelled at the emit site, so the string the UI listens for and
/// the string the host sends have one source.
pub const CHANGED_EVENT: &str = "file://changed";

/// How often each open file is stat-ed.
///
/// [`crate::config_watch::POLL_INTERVAL`]'s number and its reasoning: a change is acted
/// on after two ticks (see the hold-still rule in `Watched::next`), so this is the
/// latency halved — under a second end to end, which is inside the window where a
/// warning still feels connected to the thing it is about. It is not a cost decision.
/// One `stat` per open file per tick is below anything measurable, and the set is the one
/// or two files a person has on screen.
pub const POLL_INTERVAL: Duration = Duration::from_millis(400);

/// How many files may be watched at once.
///
/// The panel shows one file at a time today, so this is not a limit anybody will reach by
/// using Tervin — it is the bound that turns a UI that forgets to unregister into a
/// refusal somebody can read rather than a set that grows for the life of the process.
/// Thirty-two is far above any plausible on-screen set and small enough that the leak is
/// caught while it is still a bug rather than a memory problem.
const MAX_WATCHED: usize = 32;

/// What a file on disk is now, relative to what the caller opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OpenFileState {
    /// Byte for byte what was opened. Reported only on the way *back* — a file that has
    /// never moved says nothing at all.
    AsOpened,
    /// On disk and no longer the bytes that were opened.
    Differs,
    /// Not there any more, and absent for long enough that a rename in flight has been
    /// ruled out — see the hold-still rule in `Watched::next`.
    Gone,
}

/// One watched file moved.
#[derive(Debug, Clone, Serialize)]
pub struct OpenFileChanged {
    /// The window whose copy it is about, and the only one it is sent to.
    #[serde(skip)]
    pub window: String,
    /// The resolved path — the file the bytes are in, after symlinks, which is the same
    /// string `fs_read_text` reported.
    pub path: String,
    pub state: OpenFileState,
    /// What is on disk now. `None` for [`OpenFileState::Gone`], because there is nothing
    /// to have a length.
    pub bytes: Option<u64>,
    /// RFC3339, when Tervin noticed. Not when the change was made: a poll can only say
    /// when it looked.
    pub ts: String,
    pub attribution: ChangeAttribution,
}

/// How much can honestly be said about who changed a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Attribution {
    /// The file is inside a checkout Tervin cut for one Thread. Tervin created that
    /// directory for that Thread and no other Thread works in it, so naming it is a
    /// statement about the tree rather than a guess about the writer.
    Worktree,
    /// A running Thread shares the directory the file is in. Several writers have that
    /// directory — the Thread, another Thread, the user's own pane — so this names who
    /// is nearby and says no more.
    Shared,
    /// Nothing is known. The file changed; who changed it is not a question this can
    /// answer, and an unattributed change is as likely to be a `git checkout` in a pane
    /// as anything an agent did.
    Unattributed,
}

/// One Thread named in an attribution.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AttributedThread {
    pub thread_id: String,
    pub runtime_id: String,
    /// The runtime's own name where this build knows it, and the runtime id where it does
    /// not — [`crate::commands::runtime_display_names`]'s rule, so Review and this say
    /// the same word about the same adapter.
    pub runtime_name: String,
    /// The branch of the checkout Tervin cut, when this is that kind of claim.
    pub branch: Option<String>,
    /// Whether the Thread is still running in this process.
    ///
    /// A worktree kept because it held uncommitted work outlives its Thread, so the
    /// checkout can still be named after nothing is writing to it. That is a different
    /// claim and it is worded as one.
    pub running: bool,
}

/// Who changed a file, as far as it can be told.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChangeAttribution {
    pub confidence: Attribution,
    /// The Threads this names. Empty for [`Attribution::Unattributed`].
    pub threads: Vec<AttributedThread>,
    /// The whole claim as one sentence, weakened to fit `confidence`.
    ///
    /// Composed here rather than in the interface because the calibration *is* the
    /// honesty decision — "is the only Thread working in it" and "may have changed it"
    /// are the same facts at two strengths, and a caller assembling that sentence from
    /// the fields above would be re-taking a decision that has already been taken. The
    /// panel prints it verbatim, as it prints a refusal.
    pub sentence: String,
}

/// Where one Thread's edits land, as the host knows it.
///
/// A snapshot rather than a lock, and flat rather than two registries, so
/// [`attribute`] is a pure function over real data that a test can build by hand.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThreadLocation {
    pub thread_id: String,
    pub runtime_id: String,
    pub runtime_name: String,
    /// The directory this Thread's edits go into.
    pub dir: PathBuf,
    /// The branch, when `dir` is a checkout Tervin cut for this Thread alone. `None`
    /// means the Thread shares a directory with whoever else is in it, and it is exactly
    /// what separates the two strengths of claim below.
    pub branch: Option<String>,
    pub running: bool,
}

/// What registering a watch established.
#[derive(Debug, Clone, Serialize)]
pub struct WatchedFile {
    /// The resolved path, which is the key the events will name.
    pub path: String,
    /// Whether anything is watching this file.
    ///
    /// False is not an error and is not a reason to close the panel: the check at Save
    /// still compares the whole file and still refuses a write over somebody else's, so
    /// what is lost is the early warning and nothing else. The caller must not draw a
    /// "watching" state from a false.
    pub watching: bool,
    /// Why not, in the words of whoever refused — the operating system's sentence where
    /// the operating system refused, and Tervin's where Tervin did. `None` when
    /// `watching`.
    pub not_watching: Option<String>,
    /// What the file on disk already was, relative to the text passed in.
    ///
    /// `Some(Differs)` here is the file having changed between the panel's read and this
    /// registration, which is a real race and is reported at once rather than waited for.
    /// `None` when nothing could be read, because then nothing is known.
    pub state: Option<OpenFileState>,
}

/// One watched file moving, before anything has been attributed to it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub path: PathBuf,
    pub state: OpenFileState,
    pub bytes: Option<u64>,
}

/// Enough of a file's metadata to notice it moved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Stamp {
    mtime: SystemTime,
    len: u64,
}

fn stamp(path: &Path) -> Option<Stamp> {
    let meta = std::fs::metadata(path).ok()?;
    Some(Stamp {
        mtime: meta.modified().ok()?,
        len: meta.len(),
    })
}

/// SHA-256, because a collision here is a change that is never reported.
///
/// A cheap checksum would be faster and would trade "two different files hash the same"
/// against a cost nobody can measure on a file this module already caps. Two different
/// files hashing the same is precisely the silently-lost edit this exists to prevent.
fn digest(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

/// What the watcher has established about one open file.
struct Watched {
    /// The digest of the text the caller opened. Moved by [`OpenFiles::note_written`]
    /// when Tervin's own save replaces the file.
    opened: [u8; 32],
    /// The state last reported for this file, so a change is announced once rather than
    /// on every tick until somebody acts on it.
    known: OpenFileState,
    /// The stamp seen on the previous tick, whatever it was.
    seen: Option<Stamp>,
    /// The stamp whose bytes have already been hashed.
    read: Option<Stamp>,
    /// Consecutive ticks the path has not been there.
    absent: u8,
}

impl Watched {
    /// One tick over this file, and what it is worth saying.
    ///
    /// **A change has to hold still for a tick before it is read.** Editors do not all
    /// write a file in one `write`, and a tick landing in the middle of a save reads a
    /// half-written file and hashes it — which would be reported as a change and then
    /// reported again a tick later when the writer finished. Waiting for the stamp to
    /// stop moving costs one interval and removes the class.
    ///
    /// **An absence has to hold still too, and for a sharper reason.** An editor that
    /// saves by writing a temporary file and renaming it over the original — which is
    /// what `fs_write_text` itself does — passes through an instant where the path does
    /// not exist. Calling that "the file is gone" would be a claim about somebody's file
    /// that the next tick would retract.
    ///
    /// The length comes back with the state and is the length of the bytes that were
    /// actually hashed, not a second `stat` afterwards: two reads a moment apart can
    /// disagree, and a notice whose number and whose claim came from different reads is a
    /// notice about no particular version of the file.
    fn next(&mut self, path: &Path) -> Option<(OpenFileState, Option<u64>)> {
        let Some(now) = stamp(path) else {
            self.seen = None;
            // Cleared, not kept: whatever comes back at this path is a new file as far as
            // this is concerned, and the bytes must be read again before anything is said
            // about them.
            self.read = None;
            self.absent = self.absent.saturating_add(1);
            if self.absent < 2 || self.known == OpenFileState::Gone {
                return None;
            }
            self.known = OpenFileState::Gone;
            return Some((OpenFileState::Gone, None));
        };
        self.absent = 0;

        let held_still = self.seen == Some(now);
        self.seen = Some(now);
        if !held_still || self.read == Some(now) {
            return None;
        }
        // Recorded before the read rather than after it. The read is what can fail, and
        // the arm below puts this back — recording after would re-read the same unchanged
        // file on every tick from here on.
        self.read = Some(now);

        let Ok(bytes) = std::fs::read(path) else {
            // Not an event. A file that cannot be read right now is not a file that
            // changed, and the next tick asks again.
            self.read = None;
            return None;
        };
        let state = if digest(&bytes) == self.opened {
            OpenFileState::AsOpened
        } else {
            OpenFileState::Differs
        };
        if state == self.known {
            return None;
        }
        self.known = state;
        Some((state, Some(bytes.len() as u64)))
    }
}

/// The files the panel has open, and what is known about each.
#[derive(Default)]
pub struct OpenFiles {
    /// Keyed on the resolved path, which is what the commands confine and what the events
    /// name. Two spellings of one file are one entry.
    watched: parking_lot::Mutex<HashMap<PathBuf, Watched>>,
}

impl OpenFiles {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start watching one already-resolved path, against the text the caller holds.
    ///
    /// The stat is taken *before* the read on purpose. Taken after, a write landing
    /// during the read would pair the old bytes with the new stamp, and the change would
    /// never be looked at again; taken before, the same write pairs the new bytes with
    /// the old stamp, and the worst that costs is one redundant re-read on a later tick.
    /// The two orderings fail in opposite directions and only one of them loses an edit.
    pub fn watch(&self, path: PathBuf, expected: &str) -> WatchedFile {
        let refused = |reason: String| WatchedFile {
            path: path.display().to_string(),
            watching: false,
            not_watching: Some(reason),
            state: None,
        };

        let mut watched = self.watched.lock();
        if !watched.contains_key(&path) && watched.len() >= MAX_WATCHED {
            return refused(format!(
                "Tervin watches at most {MAX_WATCHED} open files and is already watching that \
                 many. Close one; this file is still checked against the disk when you save it."
            ));
        }

        let Some(stamped) = stamp(&path) else {
            return refused(format!("{} could not be read.", path.display()));
        };
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(e) => return refused(format!("{} cannot be watched: {e}", path.display())),
        };

        let opened = digest(expected.as_bytes());
        let state = if digest(&bytes) == opened {
            OpenFileState::AsOpened
        } else {
            OpenFileState::Differs
        };
        watched.insert(
            path.clone(),
            Watched {
                opened,
                known: state,
                seen: Some(stamped),
                read: Some(stamped),
                absent: 0,
            },
        );
        WatchedFile {
            path: path.display().to_string(),
            watching: true,
            not_watching: None,
            state: Some(state),
        }
    }

    /// Stop watching, and say whether anything was.
    ///
    /// The bool is the honest half: a close that names a path nothing was watching is not
    /// an error, and a caller that believed otherwise should be able to find out.
    pub fn forget(&self, path: &Path) -> bool {
        self.watched.lock().remove(path).is_some()
    }

    /// Move the baseline to what Tervin itself just wrote.
    ///
    /// Without this the panel's own save is the next thing the watcher reports, and
    /// "this file changed on disk" about a change the user made in that panel thirty
    /// milliseconds ago is the fastest way to teach somebody to ignore the warning.
    ///
    /// The stamps are cleared rather than re-taken. Re-taking them would record whatever
    /// is on disk *now* as already read, so a write that landed between the rename and
    /// this call would be skipped forever; clearing them costs one extra read a tick
    /// later and cannot miss one.
    pub fn note_written(&self, path: &Path, text: &str) {
        if let Some(entry) = self.watched.lock().get_mut(path) {
            entry.opened = digest(text.as_bytes());
            entry.known = OpenFileState::AsOpened;
            entry.seen = None;
            entry.read = None;
            entry.absent = 0;
        }
    }

    /// One pass over every open file. Empty unless something moved.
    ///
    /// The lock is held across the reads a moved file needs, so a `watch` or a `forget`
    /// arriving mid-tick waits for them. That is a few milliseconds on a file this module
    /// caps, both sides are already on the blocking pool, and the alternative — copying
    /// the set out and acting on it after the lock is dropped — would act on entries the
    /// panel had closed in between.
    pub fn poll(&self) -> Vec<Change> {
        let mut watched = self.watched.lock();
        let mut changes = Vec::new();
        for (path, entry) in watched.iter_mut() {
            let Some((state, bytes)) = entry.next(path) else {
                continue;
            };
            changes.push(Change {
                path: path.clone(),
                state,
                bytes,
            });
        }
        changes
    }

    /// How many files are being watched. For the tests and for a caller that wants to
    /// assert the set is what it registered.
    pub fn len(&self) -> usize {
        self.watched.lock().len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Whether `path` is `root` or is inside it.
///
/// Canonicalised on both sides, because a Thread's directory is git's answer — on macOS
/// a temporary directory handed out under `/var` comes back as `/private/var` — and two
/// spellings of one directory would read as two directories. A path that cannot be
/// resolved, which is what a deleted file is, falls back to itself: the stored paths are
/// already canonical, so the comparison still holds.
///
/// `starts_with` rather than a string prefix, because it matches whole components: a
/// worktree at `/w/tervin` must not swallow `/w/tervin-app`.
fn within(path: &Path, root: &Path) -> bool {
    fn real(p: &Path) -> PathBuf {
        p.canonicalize().unwrap_or_else(|_| p.to_path_buf())
    }
    real(path).starts_with(real(root))
}

/// Who changed a file, as far as it can honestly be told.
///
/// Three answers and they are deliberately not one scale with a number on it:
///
/// **A checkout Tervin cut.** `place_thread` creates that directory for one Thread, and
/// no other Thread is given it, so saying which Thread's tree a file is in is a fact
/// about the tree. It is still not a fact about the writer — a person can `cd` into a
/// worktree and edit it — so the sentence names the checkout rather than asserting the
/// Thread typed it. When the Thread has stopped, which a worktree kept for its
/// uncommitted work outlives, the sentence says so and claims nothing else.
///
/// **A directory a running Thread shares.** A Thread started with `share_worktree` edits
/// the project tree itself, beside the user's own panes and any other shared Thread.
/// That is a weaker claim and is worded as one: *may have*, not *did*.
///
/// **Nothing.** No Thread works in this directory, so the change is as likely to be a
/// `git checkout` in a pane as anything Tervin started. Guessing here would be the
/// honesty rule broken in the place it costs most — an accusation is not a good default.
pub fn attribute(path: &Path, locations: &[ThreadLocation]) -> ChangeAttribution {
    let named = |p: &ThreadLocation| AttributedThread {
        thread_id: p.thread_id.clone(),
        runtime_id: p.runtime_id.clone(),
        runtime_name: p.runtime_name.clone(),
        branch: p.branch.clone(),
        running: p.running,
    };

    // A Thread's own checkout first, running or not: it is the more specific containment
    // and the only one that names a directory Tervin created for one Thread.
    if let Some(owner) = locations
        .iter()
        .find(|p| p.branch.is_some() && within(path, &p.dir))
    {
        let branch = owner.branch.clone().unwrap_or_default();
        let sentence = if owner.running {
            format!(
                "This file is in the checkout Tervin cut for the {} Thread on {branch}, which is \
                 the only Thread working in it.",
                owner.runtime_name
            )
        } else {
            format!(
                "This file is in the checkout Tervin kept from the {} Thread on {branch}; that \
                 Thread is no longer running, so what changed the file is not known.",
                owner.runtime_name
            )
        };
        return ChangeAttribution {
            confidence: Attribution::Worktree,
            threads: vec![named(owner)],
            sentence,
        };
    }

    let sharing: Vec<&ThreadLocation> = locations
        .iter()
        .filter(|p| p.branch.is_none() && p.running && within(path, &p.dir))
        .collect();
    if let Some(first) = sharing.first() {
        let sentence = if sharing.len() == 1 {
            format!(
                "The {} Thread is running in this directory and may have changed the file; \
                 Tervin did not record the edit.",
                first.runtime_name
            )
        } else {
            format!(
                "{} Threads are running in this directory ({}) and any of them may have changed \
                 the file; Tervin did not record the edit.",
                sharing.len(),
                sharing
                    .iter()
                    .map(|p| p.runtime_name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        };
        return ChangeAttribution {
            confidence: Attribution::Shared,
            threads: sharing.into_iter().map(named).collect(),
            sentence,
        };
    }

    ChangeAttribution {
        confidence: Attribution::Unattributed,
        threads: Vec::new(),
        sentence: "No Thread Tervin is running works in this directory, so what changed the file \
                   is not known."
            .to_string(),
    }
}

/// Start polling, on a thread of its own.
///
/// Detached and unbounded, like the config watcher it sits beside: it sleeps, takes one
/// lock, and does nothing else while no file is open. A stop handle would be a handle
/// nobody holds.
///
/// `emit` is a closure rather than a `tauri::AppHandle` because an `AppHandle` cannot
/// exist without a running app, and a watch path that could only be exercised inside one
/// would be exercised by nothing.
pub fn spawn(
    state: Arc<AppState>,
    interval: Duration,
    emit: impl Fn(OpenFileChanged) + Send + 'static,
) {
    std::thread::spawn(move || loop {
        std::thread::sleep(interval);
        let windows: Vec<_> = state
            .open_files
            .lock()
            .iter()
            .map(|(window, files)| (window.clone(), Arc::clone(files)))
            .collect();
        let changes: Vec<_> = windows
            .into_iter()
            .flat_map(|(window, files)| files.poll().into_iter().map(move |c| (window.clone(), c)))
            .collect();
        if changes.is_empty() {
            continue;
        }
        // Read once per tick that has something to say, rather than once per change: it
        // takes two registry locks, and a tick with three changes in it is three files
        // moving at the same instant, which is one answer about where Threads are.
        let locations = state.thread_locations();
        for (window, change) in changes {
            emit(OpenFileChanged {
                window,
                attribution: attribute(&change.path, &locations),
                path: change.path.display().to_string(),
                state: change.state,
                bytes: change.bytes,
                ts: tervin_core::now().to_rfc3339(),
            });
        }
    });
}

#[cfg(test)]
mod tests {
    //! The tick-by-tick decisions, driven against real files.
    //!
    //! Real writes, real renames, real deletions; only the clock is replaced, by calling
    //! [`OpenFiles::poll`] directly instead of waiting for a thread to. That is
    //! deliberate rather than convenient — every claim here is about what happens
    //! *between* two ticks, and a test racing a real interval against a real write would
    //! assert them only on the runs where the timing lined up.
    //!
    //! The end-to-end claims, including attribution against real worktrees and a real
    //! save through `fs_write_text`, are in `tests/open_file_watch.rs`.

    use super::*;

    fn scratch() -> tempfile::TempDir {
        tempfile::tempdir().expect("could not make a scratch directory")
    }

    /// Two ticks, which is what it takes for a change to be acted on.
    fn settle(files: &OpenFiles) -> Vec<Change> {
        let first = files.poll();
        let second = files.poll();
        [first, second].concat()
    }

    #[test]
    fn a_write_that_lands_between_the_read_and_the_watch_is_reported_at_registration() {
        // The window this module would otherwise open: the panel reads a file, an agent
        // rewrites it, and the watch registers against the new bytes as though they were
        // what the user is looking at. Passing the caller's own copy is what closes it.
        let dir = scratch();
        let path = dir.path().join("main.rs");
        std::fs::write(&path, "fn main() {}\n").expect("write");

        let files = OpenFiles::new();
        let outcome = files.watch(path, "fn main() { /* what the panel holds */ }\n");

        assert!(outcome.watching);
        assert_eq!(outcome.state, Some(OpenFileState::Differs));
    }

    #[test]
    fn a_file_still_being_written_is_not_read_until_it_stops_moving() {
        let dir = scratch();
        let path = dir.path().join("notes.md");
        std::fs::write(&path, "one").expect("write");

        let files = OpenFiles::new();
        assert!(files.watch(path.clone(), "one").watching);

        // A different length as well as different bytes. A filesystem that rounds
        // modification times to the second — which is not APFS and is not nothing —
        // hands back the same mtime for two writes a millisecond apart, and the length
        // is the half of the stamp that still moves.
        std::fs::write(&path, "one more").expect("write");
        assert!(
            files.poll().is_empty(),
            "it moved since the registration; nothing has held still yet"
        );

        let settled = files.poll();
        assert_eq!(settled.len(), 1, "unchanged for a full interval: read it");
        assert_eq!(settled[0].state, OpenFileState::Differs);
        assert_eq!(settled[0].bytes, Some(8));

        assert!(
            files.poll().is_empty(),
            "and the same change is not reported twice"
        );
    }

    #[test]
    fn a_change_that_is_undone_says_the_file_is_what_it_was_opened_as() {
        // The revert case, which is what a `git checkout` of an agent's work looks like
        // from here. A warning that could only ever be raised would leave the panel
        // claiming a conflict that no longer exists.
        let dir = scratch();
        let path = dir.path().join("lib.rs");
        std::fs::write(&path, "original").expect("write");

        let files = OpenFiles::new();
        assert!(files.watch(path.clone(), "original").watching);

        std::fs::write(&path, "somebody else's").expect("write");
        assert_eq!(
            settle(&files).first().map(|c| c.state),
            Some(OpenFileState::Differs)
        );

        std::fs::write(&path, "original").expect("write");
        assert_eq!(
            settle(&files).first().map(|c| c.state),
            Some(OpenFileState::AsOpened)
        );
    }

    #[test]
    fn a_path_that_vanishes_for_one_tick_is_a_rename_in_flight_and_not_a_deletion() {
        // `fs_write_text` writes a temporary file and renames it over the original, so
        // the path genuinely does not exist for an instant during Tervin's own save.
        let dir = scratch();
        let path = dir.path().join("Cargo.toml");
        std::fs::write(&path, "[package]").expect("write");

        let files = OpenFiles::new();
        assert!(files.watch(path.clone(), "[package]").watching);

        std::fs::remove_file(&path).expect("remove");
        assert!(files.poll().is_empty(), "one tick of absence says nothing");

        std::fs::write(&path, "[package]").expect("write");
        assert!(
            settle(&files).is_empty(),
            "the file came back holding what was opened, so there is nothing to say"
        );

        std::fs::remove_file(&path).expect("remove");
        assert!(files.poll().is_empty());
        let gone = files.poll();
        assert_eq!(gone.len(), 1, "absent for two ticks is a file that is gone");
        assert_eq!(gone[0].state, OpenFileState::Gone);
        assert_eq!(gone[0].bytes, None);
        assert!(
            files.poll().is_empty(),
            "and it does not go on saying so every tick"
        );
    }

    #[test]
    fn a_file_that_cannot_be_stat_ed_is_refused_rather_than_watched() {
        // The degrade this module promises: nothing is registered, `watching` is false
        // with a sentence, and the caller is left with the check at Save — which is
        // exactly the protection it had before any of this existed.
        let dir = scratch();
        let outcome = OpenFiles::new().watch(dir.path().join("never-existed.rs"), "");

        assert!(!outcome.watching);
        assert_eq!(outcome.state, None);
        assert!(outcome
            .not_watching
            .unwrap_or_default()
            .contains("never-existed.rs"));
    }

    #[test]
    fn the_watch_set_is_bounded_so_a_caller_that_forgets_to_close_is_told() {
        let dir = scratch();
        let files = OpenFiles::new();
        for n in 0..MAX_WATCHED {
            let path = dir.path().join(format!("{n}.rs"));
            std::fs::write(&path, "x").expect("write");
            assert!(files.watch(path, "x").watching);
        }

        let one_too_many = dir.path().join("last.rs");
        std::fs::write(&one_too_many, "x").expect("write");
        let outcome = files.watch(one_too_many, "x");

        assert!(!outcome.watching);
        assert!(outcome
            .not_watching
            .unwrap_or_default()
            .contains("when you save it"));
        assert_eq!(files.len(), MAX_WATCHED);
    }
}
