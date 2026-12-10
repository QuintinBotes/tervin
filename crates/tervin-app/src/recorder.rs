//! The rows a permission decision leaves, written in order and out of the decision's way.
//!
//! A row can wait seconds for SQLite: another process's write lock is waited out for the
//! whole busy timeout. A denial must not wait with it, because a Claude Code older than
//! 2.1.295 runs the tool once its hook's five seconds are up. So the owner's rule of
//! 2026-12-10: **a denial may reach the agent before it is recorded; an approval may not,
//! and waits for its row to be attempted.**
//!
//! One thread and one queue, shared by the arbiter and `commands::resolve_request`, because
//! either may write a request's next row and the queue is what keeps them in the order they
//! were decided. Whoever must wait for a row waits for the job that writes it.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{mpsc, Arc};
use std::time::Duration;

use block_engine::{AuditRecord, Store};
use tervin_core::ThreadId;

type Job = Box<dyn FnOnce(&Rows) + Send>;

/// Where a job writes.
pub struct Rows {
    pub store: Arc<Store>,
}

impl Rows {
    /// Attempt one audit row, and say so if SQLite would not take it.
    ///
    /// Said rather than returned: whether a decision nobody could record should stand is the
    /// owner's question (#441), and until it is answered no caller may act on the failure.
    pub fn audit(&self, row: AuditRecord) {
        let thread_id = row.thread_id.as_ref().map(ThreadId::from_external);
        if let Err(e) = self.store.append_audit(
            thread_id.as_ref(),
            &row.actor,
            &row.action,
            &row.phase,
            row.decision.as_deref(),
            row.authority.as_deref(),
            row.scope.as_deref(),
            row.risk.as_deref(),
            row.detail.as_deref(),
        ) {
            // The verdict and not the action, which can carry whatever was typed into it.
            let verdict = row.decision.as_deref().unwrap_or(&row.phase);
            tracing::warn!("a permission decision ({verdict}) could not be recorded: {e}");
        }
    }
}

/// An audit row as both ends of this path write one. `id` and `ts` are the store's to fill.
pub fn audit_row(
    thread_id: Option<&ThreadId>,
    actor: &str,
    action: &str,
    phase: &str,
    decision: Option<&str>,
) -> AuditRecord {
    AuditRecord {
        thread_id: thread_id.map(|t| t.to_string()),
        actor: actor.to_string(),
        action: action.to_string(),
        phase: phase.to_string(),
        decision: decision.map(str::to_string),
        authority: Some("tervin".to_string()),
        ..Default::default()
    }
}

pub struct Recorder {
    jobs: mpsc::Sender<Job>,
    rows: Arc<Rows>,
}

impl Recorder {
    pub fn new(store: Arc<Store>) -> std::io::Result<Self> {
        let rows = Arc::new(Rows { store });
        let (jobs, queue) = mpsc::channel::<Job>();
        let writer = Arc::clone(&rows);
        std::thread::Builder::new()
            .name("tervin-recorder".into())
            .spawn(move || {
                for job in queue {
                    // Caught so the jobs behind it still run: an allow waits for its own.
                    // A release build aborts on a panic and never gets here.
                    if catch_unwind(AssertUnwindSafe(|| job(&writer))).is_err() {
                        tracing::error!("recording a permission decision panicked");
                    }
                }
            })?;
        Ok(Self { jobs, rows })
    }

    pub fn rows(&self) -> &Rows {
        &self.rows
    }

    /// Run `job` after everything already queued, without waiting for it.
    pub fn queue(&self, job: impl FnOnce(&Rows) + Send + 'static) {
        // Cannot fail: the thread runs for as long as this sender is there to send to it.
        let _ = self.jobs.send(Box::new(job));
    }

    /// Queue `job` and wait until it has run, holding no thread meanwhile.
    pub async fn attempted(&self, job: impl FnOnce(&Rows) + Send + 'static) {
        let (done, ran) = tokio::sync::oneshot::channel();
        self.queue(move |rows| {
            job(rows);
            let _ = done.send(());
        });
        let _ = ran.await;
    }

    /// Block until everything queued so far has run, for at most `within`. Whether it has.
    pub fn settle(&self, within: Duration) -> bool {
        let (done, ran) = mpsc::channel();
        self.queue(move |_| {
            let _ = done.send(());
        });
        ran.recv_timeout(within).is_ok()
    }
}
