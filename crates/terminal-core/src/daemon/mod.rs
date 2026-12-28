//! The PTY daemon: the supervisor that owns the pseudo-terminals, and the client
//! side that talks to it.
//!
//! A Tervin pane used to die with the app. The point of moving the PTYs out of the
//! process that draws them is that a long build survives a reload, a crash and a
//! quit — which is the whole of tmux's value and the largest functional gap Tervin
//! had.
//!
//! What this module may claim is bounded by what has been observed working. The
//! wire protocol exists, the supervisor serves it over a real socket, and
//! [`DaemonClient`] drives that socket with the same four calls the app makes on
//! the in-process registry — so a pane survives the client that opened it going
//! away, and [`DaemonClient::attach`] takes one back. Both endings have been driven
//! end to end against a real daemon and a real window: a crash or a reload in
//! `tests/e2e/reattach.e2e.ts`, a clean quit in `tests/e2e/persistence.e2e.ts`,
//! where one pane comes back live and another comes back replayed in the same
//! restore.
//!
//! What is still not claimed is a second window. The socket does fan out —
//! `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither`
//! holds two connections on one live pane and shows both are fed it — but that test
//! is also the record of what fanning out does not settle: the daemon treats the two
//! identically and takes no view on which of them should assemble the Blocks. Tervin
//! builds one window, nothing drives two against one pane, and the ownership rule
//! that would have to come first is unwritten. Stopping here was the decision, not
//! an omission.
//!
//! Tervin starts a daemon itself, unless a switch in Settings says not to (#992,
//! `tervin-app`'s `kept` module), and `tervin daemon start` starts the same one. A
//! session restored where there was none has nothing to attach to and comes back
//! replayed, saying so: the session-restore banner says plainly that processes are
//! not revived for every pane that was not observed attaching.

pub mod client;
pub mod inquiry;
pub mod protocol;
mod screen;
pub mod server;
#[cfg(target_os = "macos")]
pub mod view;
#[cfg(target_os = "macos")]
mod vt;

pub use client::{ClientError, DaemonClient, Disconnect, Replay};
pub use inquiry::{Held, Inquiry};
pub use protocol::{
    control_name, encode_chunk, encode_control, encode_input, ControlMessage, Decoder, Message,
    PaneStatus, ProtocolError, Request, SpawnConfig, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
pub use server::{Supervisor, SupervisorError};
