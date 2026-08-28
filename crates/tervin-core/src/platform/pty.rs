//! What a pane needs from the operating system, written down as one trait.
//!
//! A pane is the product, and everything a pane is rests on one primitive: a file
//! descriptor pair with a process on the far side of it, a window size the kernel
//! delivers as `SIGWINCH`, and a job control group that can be signalled. On any Unix
//! that is `openpty(3)` and `portable-pty` wraps it. On Windows it is ConPTY, which is a
//! console pseudo-device driven through `CreatePseudoConsole` and a pair of pipes — the
//! same idea reached by a different route, with different lifetimes and a different
//! answer to what killing it means.
//!
//! **The trait exists so that difference has one place to live.** Until now the only
//! implementation was concrete, so a second one would have meant either a `#[cfg]` fork
//! inside `terminal-core::pty` or a parallel module nothing held to the same shape. Both
//! are how a platform arm rots: the arm that is not built is the arm nobody reads.
//!
//! ## What is deliberately not on it
//!
//! **There is no `read`.** Output does not come back through a call. `PtySession::spawn`
//! starts a dedicated OS thread whose blocking read pushes into a sink, because the read
//! must never be able to stall the thread drawing the window — and a trait method
//! returning bytes would be an open invitation to poll it from one that does. The read
//! side is a constructor argument, not a method, and that is the load-bearing half of the
//! design rather than an omission.
//!
//! **There is no `spawn`.** Opening the device and launching the program need a
//! platform's own configuration — a `CommandBuilder` and a `PtySize` here, a
//! `STARTUPINFOEX` with an attribute list there — and a constructor forced through one
//! signature would either lose what one platform needs or carry fields the other must
//! ignore. Construction is each implementation's own; what this trait covers is the
//! session once it exists, which is the part every caller shares.

use crate::ids::PaneId;

/// A live pseudo-terminal and the process group inside it.
///
/// `&self` throughout rather than `&mut self`, and that is a fact about how a pane is
/// used rather than a style choice: the registry holds one session, the IPC commands
/// that write to it run on whatever thread Tauri gave them, and the readiness watcher
/// touches the same session from a third. An implementation is expected to be internally
/// synchronised — `PtySession` puts its master, its writer and its size behind mutexes
/// for exactly this — and `Send + Sync` is required rather than hoped for.
///
/// The error is an associated type and not a boxed `dyn Error`. There is one
/// implementation today, so nothing needs `dyn Pty` and paying for a box at every call
/// site would be paying for a dispatch nobody performs; a caller that is generic over
/// this trait keeps the concrete error and can still match on it. If a second
/// implementation lands and something genuinely has to hold both at once, that is the
/// moment to decide whether the boxing is worth it — not now, on a guess.
pub trait Pty: Send + Sync {
    /// What went wrong, in the implementation's own vocabulary.
    type Error: std::error::Error + Send + Sync + 'static;

    /// Which pane this session is.
    fn pane(&self) -> &PaneId;

    /// Columns and rows, as last set.
    ///
    /// The terminal's own idea of its size rather than the kernel's. They agree unless a
    /// resize failed, and a caller wanting the kernel's answer has to ask the kernel.
    fn size(&self) -> (u16, u16);

    /// Whether the child is still running.
    ///
    /// False here is an observation — something watched the process end — and not the
    /// same claim as a lost supervisor connection, which is a separate event precisely
    /// because nothing observed an exit. See `pane://supervisor-lost`.
    fn is_alive(&self) -> bool;

    /// Send input to the child.
    ///
    /// Bytes, not text. What a terminal carries is a byte stream, and a signature taking
    /// a `&str` would have quietly promised every write is valid UTF-8 — which a paste,
    /// a key in an alternate encoding, and every byte an agent writes are not.
    fn write(&self, bytes: &[u8]) -> Result<(), Self::Error>;

    /// Tell the child the window changed size.
    ///
    /// Both platforms deliver this out of band — `SIGWINCH` on Unix, a resize on the
    /// pseudo-console on Windows — so it is not a write, and a full-screen program
    /// reflows because of it rather than because anything was sent to its input.
    fn resize(&self, cols: u16, rows: u16) -> Result<(), Self::Error>;

    /// Ask the child to end.
    ///
    /// "Ask" is the whole of what this promises. On Unix it is a signal to a process
    /// group, which a process is free to catch; on Windows the equivalent ends a Job
    /// Object, which is a different guarantee. Neither is "the process has exited", and
    /// [`Pty::is_alive`] is the only thing that answers that.
    fn kill(&self) -> Result<(), Self::Error>;
}
