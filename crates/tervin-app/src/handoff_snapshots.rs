//! Packets Tervin prepared and has not sent yet (spec 028, redesign R2.2).
//!
//! Where a packet came from is Tervin's record, never the webview's: `thread_handoff` keeps
//! the exact bytes it built here under an id nobody can guess, and the send (stage 2) takes
//! them back out by that id. So the webview never names a source Thread, a hash or whether the
//! text was edited; it holds an id, and an id it was not given matches nothing.
//!
//! Three rules, each held by one lock rather than by care at the call sites:
//!
//! - **Single use.** [`HandoffSnapshots::take`] removes the snapshot; a second send of one
//!   preparation finds nothing and a second send needs a second preparation.
//! - **Bounded.** At most [`MAX_SNAPSHOTS`]; the oldest goes first.
//! - **It dies with its Thread.** Every path that deletes a Thread's record (forget, forget
//!   all, the retention prune) runs inside [`HandoffSnapshots::guard`], and so does preparing a
//!   packet, from its read of the Thread to its insert. A forget therefore finishes before the
//!   read, which then finds no Thread and inserts nothing, or starts after the insert and
//!   removes it. There is no window between the two.

use block_engine::{Store, StoreError};
use parking_lot::{Mutex, MutexGuard};
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use tervin_core::{ThreadId, Timestamp};

/// How many prepared packets are kept.
///
/// One per Thread a person might have prepared and not yet sent in one sitting, bounded so a
/// window left open for a week cannot grow it. The oldest goes first; a send of an evicted
/// packet is refused with a sentence saying it expired.
pub const MAX_SNAPSHOTS: usize = 8;

/// One packet as Tervin built it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Snapshot {
    /// 128 bits from the operating system's generator, as lowercase hex.
    pub id: String,
    pub from_thread: ThreadId,
    pub built_at: Timestamp,
    /// The prompt exactly as rendered, which is what "unedited" is measured against.
    pub text: String,
    /// SHA-256 of `text`'s UTF-8 bytes, lowercase hex.
    pub sha256: String,
}

impl Snapshot {
    /// Fails only when the operating system's generator does, which is answered by keeping
    /// nothing rather than by a weaker id.
    pub fn new(from_thread: ThreadId, text: String) -> Result<Self, getrandom::Error> {
        Ok(Self {
            id: new_id()?,
            from_thread,
            built_at: tervin_core::now(),
            sha256: sha256_hex(&text),
            text,
        })
    }
}

/// The prepared packets, behind the one lock every Thread deletion also takes.
#[derive(Debug, Default)]
pub struct HandoffSnapshots(Mutex<VecDeque<Snapshot>>);

/// The snapshots, held. Everything that reads a Thread to prepare a packet, or deletes one,
/// does so while holding this.
pub struct Held<'a>(MutexGuard<'a, VecDeque<Snapshot>>);

impl HandoffSnapshots {
    pub fn guard(&self) -> Held<'_> {
        Held(self.0.lock())
    }

    /// Remove and return a snapshot. `None` for an id never issued, already sent, evicted, or
    /// whose Thread was deleted.
    pub fn take(&self, id: &str) -> Option<Snapshot> {
        self.guard().take(id)
    }

    /// Forget one Thread's record and its snapshots, as one step.
    pub fn forget_thread(&self, store: &Store, id: &ThreadId) -> Result<usize, StoreError> {
        let mut held = self.guard();
        let removed = store.forget_thread(id)?;
        held.0.retain(|s| &s.from_thread != id);
        Ok(removed)
    }

    /// Forget every Thread and every snapshot, as one step.
    pub fn forget_all(&self, store: &Store) -> Result<usize, StoreError> {
        let mut held = self.guard();
        let removed = store.forget_all_threads()?;
        held.0.clear();
        Ok(removed)
    }

    /// The retention prune, dropping the snapshots of every Thread whose record it deleted.
    ///
    /// By the ids the prune reports from inside its own transaction, not by which rows are
    /// missing afterwards: a still-running Thread's pump can write its row back between the
    /// two, and the packet built from the deleted record would then survive it.
    pub fn prune(&self, store: &Store, days: u32) -> Result<usize, StoreError> {
        let mut held = self.guard();
        let (removed, threads) = store.prune_events_reporting(days)?;
        held.0.retain(|s| !threads.contains(&s.from_thread));
        Ok(removed)
    }
}

impl Held<'_> {
    /// Keep a snapshot, evicting the oldest past [`MAX_SNAPSHOTS`].
    pub fn insert(&mut self, snapshot: Snapshot) {
        self.0.push_back(snapshot);
        while self.0.len() > MAX_SNAPSHOTS {
            self.0.pop_front();
        }
    }

    pub fn take(&mut self, id: &str) -> Option<Snapshot> {
        let at = self.0.iter().position(|s| s.id == id)?;
        self.0.remove(at)
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

/// SHA-256 of a text's UTF-8 bytes, lowercase hex: the encoding `block_engine::run` uses.
pub fn sha256_hex(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// 16 bytes from the operating system's generator.
///
/// Not `uuid::new_v4`, which carries 122 random bits: the id is the only thing standing
/// between a webview and a packet it was not shown, so it is the full 128.
fn new_id() -> Result<String, getrandom::Error> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
