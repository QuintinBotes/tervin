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
use parking_lot::{Mutex, MutexGuard, RwLock};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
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
    /// nothing rather than by a weaker id. `built_at` is the time the text's own `## Packet`
    /// line names, taken once by the caller, so the receipt and the text say the same time.
    pub fn new(
        from_thread: ThreadId,
        text: String,
        built_at: tervin_core::Timestamp,
    ) -> Result<Self, getrandom::Error> {
        Ok(Self {
            id: new_id()?,
            from_thread,
            built_at,
            sha256: sha256_hex(&text),
            text,
        })
    }
}

/// The prepared packets, behind the one lock every Thread deletion also takes.
#[derive(Debug, Default)]
pub struct HandoffSnapshots(Mutex<Prepared>);

/// Packets waiting to be sent, and the ones a send has taken and not yet finished with.
///
/// A taken packet is tracked rather than inferred: whether it may go back when its send does
/// not leave is decided by whether its Thread was deleted *while it was out*, which a check of
/// the Thread's row cannot answer, since a rename can write a forgotten Thread's row back.
#[derive(Debug, Default)]
pub struct Prepared {
    ready: VecDeque<Snapshot>,
    /// Snapshot id to the Thread it was built from, for every packet a send holds.
    in_flight: HashMap<String, ThreadId>,
}

impl Prepared {
    fn forget(&mut self, thread: &ThreadId) {
        self.ready.retain(|s| &s.from_thread != thread);
        self.in_flight.retain(|_, from| from != thread);
    }
}

/// The snapshots, held. Everything that reads a Thread to prepare a packet, or deletes one,
/// does so while holding this.
pub struct Held<'a>(MutexGuard<'a, Prepared>);

/// A packet a send has taken. It goes back only through [`Taken::put_back`], and only if its
/// Thread was not deleted while it was out; any other way it ends, dropped by a cancelled send
/// included, spends it.
#[derive(Debug)]
pub struct Taken<'a> {
    snapshots: &'a HandoffSnapshots,
    snapshot: Snapshot,
    /// Set once `put_back` has settled it, so dropping the token does nothing more.
    settled: bool,
}

impl Taken<'_> {
    pub fn snapshot(&self) -> &Snapshot {
        &self.snapshot
    }

    /// Whether its Thread was deleted since the send took it.
    pub fn forgotten(&self) -> bool {
        !(self.snapshots.0.lock().in_flight).contains_key(&self.snapshot.id)
    }

    /// Return the packet to the prepared set, as its newest member. `false` when its Thread
    /// was deleted while the send held it, in which case it is gone.
    pub fn put_back(mut self) -> bool {
        self.settled = true;
        let mut held = self.snapshots.guard();
        if held.0.in_flight.remove(&self.snapshot.id).is_none() {
            return false;
        }
        held.insert(self.snapshot.clone());
        true
    }

    /// The send went, or may have: the packet is used up.
    pub fn spend(self) {}
}

impl Drop for Taken<'_> {
    fn drop(&mut self) {
        if !self.settled {
            self.snapshots.0.lock().in_flight.remove(&self.snapshot.id);
        }
    }
}

impl HandoffSnapshots {
    pub fn guard(&self) -> Held<'_> {
        Held(self.0.lock())
    }

    /// Take a snapshot out for a send. `None` for an id never issued, already taken, evicted,
    /// or whose Thread was deleted.
    pub fn take(&self, id: &str) -> Option<Taken<'_>> {
        let mut held = self.guard();
        let at = held.0.ready.iter().position(|s| s.id == id)?;
        let snapshot = held.0.ready.remove(at)?;
        held.0
            .in_flight
            .insert(snapshot.id.clone(), snapshot.from_thread.clone());
        Some(Taken {
            snapshots: self,
            snapshot,
            settled: false,
        })
    }

    /// Forget one Thread's record and its snapshots, as one step.
    pub fn forget_thread(&self, store: &Store, id: &ThreadId) -> Result<usize, StoreError> {
        let mut held = self.guard();
        let removed = store.forget_thread(id)?;
        held.0.forget(id);
        Ok(removed)
    }

    /// Forget every Thread and every snapshot, as one step.
    pub fn forget_all(&self, store: &Store) -> Result<usize, StoreError> {
        let mut held = self.guard();
        let removed = store.forget_all_threads()?;
        held.0.ready.clear();
        held.0.in_flight.clear();
        Ok(removed)
    }

    /// The retention prune, sparing every Thread whose session `sessions` (the host's
    /// registry) holds, and dropping the snapshots of every Thread whose record it deleted.
    ///
    /// The registry is read and kept until the prune commits, so no session registers in
    /// between: one could bring events queued before its registration that are already older
    /// than the window, and lose them and its row to a held set read before it (#355).
    ///
    /// By the ids the prune reports from inside its own transaction, not by which rows are
    /// missing afterwards: a still-running Thread's pump can write its row back between the
    /// two, and the packet built from the deleted record would then survive it.
    pub fn prune<R>(
        &self,
        store: &Store,
        days: u32,
        sessions: &RwLock<HashMap<ThreadId, R>>,
        also: &[ThreadId],
    ) -> Result<usize, StoreError> {
        let mut held = self.guard();
        let sessions = sessions.read();
        let ids: Vec<ThreadId> = sessions.keys().chain(also).cloned().collect();
        let (removed, threads) = store.prune_events_reporting(days, &ids)?;
        for thread in &threads {
            held.0.forget(thread);
        }
        Ok(removed)
    }
}

impl Held<'_> {
    /// Keep a snapshot, evicting the oldest past [`MAX_SNAPSHOTS`].
    pub fn insert(&mut self, snapshot: Snapshot) {
        self.0.ready.push_back(snapshot);
        while self.0.ready.len() > MAX_SNAPSHOTS {
            self.0.ready.pop_front();
        }
    }

    /// How many packets are waiting to be sent.
    pub fn len(&self) -> usize {
        self.0.ready.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.ready.is_empty()
    }

    /// How many packets a send holds right now.
    pub fn in_flight(&self) -> usize {
        self.0.in_flight.len()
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
