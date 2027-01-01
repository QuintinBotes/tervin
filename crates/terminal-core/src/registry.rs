//! The set of live terminal sessions.

use crate::pty::{PtyConfig, PtyError, PtyEvent, PtySession};
use parking_lot::RwLock;
use std::collections::HashMap;
use std::sync::Arc;
use tervin_core::PaneId;

/// Owns every live PTY, keyed by pane.
///
/// Sessions outlive the pane that created them only until explicitly closed, so
/// a detached or backgrounded task keeps running while its pane is hidden.
#[derive(Default)]
pub struct TerminalRegistry {
    sessions: RwLock<HashMap<PaneId, Arc<PtySession>>>,
}

impl TerminalRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Hold every insert and reap back, so a test can choose which comes first.
    #[cfg(test)]
    pub(crate) fn hold_back(
        &self,
    ) -> parking_lot::RwLockReadGuard<'_, HashMap<PaneId, Arc<PtySession>>> {
        self.sessions.read()
    }

    pub fn spawn(
        &self,
        config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Result<Arc<PtySession>, PtyError> {
        let pane_id = config.pane_id.clone();
        let session = Arc::new(PtySession::spawn(config, sink)?);
        self.sessions.write().insert(pane_id, session.clone());
        Ok(session)
    }

    pub fn get(&self, pane_id: &PaneId) -> Option<Arc<PtySession>> {
        self.sessions.read().get(pane_id).cloned()
    }

    pub fn write(&self, pane_id: &PaneId, data: &[u8]) -> Result<(), PtyError> {
        self.get(pane_id)
            .ok_or_else(|| PtyError::NotRunning(pane_id.clone()))?
            .write(data)
    }

    pub fn resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> Result<(), PtyError> {
        self.get(pane_id)
            .ok_or_else(|| PtyError::NotRunning(pane_id.clone()))?
            .resize(cols, rows)
    }

    /// Hold a pane's output for `who`, or let it go. False where there is no such pane.
    pub fn hold(&self, pane_id: &PaneId, who: u64, on: bool) -> bool {
        let session = self.get(pane_id);
        if let Some(session) = &session {
            session.hold().set(who, on);
        }
        session.is_some()
    }

    /// Terminate and forget a session.
    pub fn close(&self, pane_id: &PaneId) -> Result<(), PtyError> {
        // Apart, so the lock is let go before the kill, which can take a while: every pane's
        // output looks its session up here.
        let session = self.sessions.write().remove(pane_id);
        if let Some(session) = session {
            session.kill()?;
        }
        Ok(())
    }

    pub fn pane_ids(&self) -> Vec<PaneId> {
        self.sessions.read().keys().cloned().collect()
    }

    pub fn len(&self) -> usize {
        self.sessions.read().len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Drop one pane's session if its child has exited, returning whether it did. Dropped
    /// after the lock is let go, so another pane's attach does not wait on the drop.
    pub fn reap_pane(&self, pane_id: &PaneId) -> bool {
        let mut sessions = self.sessions.write();
        let ended = sessions
            .get(pane_id)
            .is_some_and(|session| !session.is_alive());
        let session = if ended {
            sessions.remove(pane_id)
        } else {
            None
        };
        drop(sessions);
        session.is_some()
    }

    /// Drop sessions whose child has exited, returning the panes reaped.
    pub fn reap(&self) -> Vec<PaneId> {
        let mut dead = Vec::new();
        self.sessions.write().retain(|pane_id, session| {
            if session.is_alive() {
                true
            } else {
                dead.push(pane_id.clone());
                false
            }
        });
        dead
    }
}
