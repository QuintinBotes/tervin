//! The endpoint an external process reaches Tervin on, and what keeps it private.
//!
//! `tervin ctl` and the Claude Code hook both arrive the same way: a local endpoint
//! served by the running window, off by default, reachable only by the account that
//! created it. On Unix that endpoint is an `AF_UNIX` socket and the access control is
//! two sets of mode bits — `0700` on the directory, `0600` on the socket — and nothing
//! else. There is no second layer; the filesystem is the whole of it.
//!
//! **That is what makes the Windows arm a translation rather than a port.** The
//! equivalent is a named pipe, and a named pipe's access control is a security
//! descriptor: a different object, granted to a different set of principals, with a
//! different failure mode when it is wrong. Guessing at the translation would be guessing
//! about who can connect, and the thing on the far side of this socket can answer a
//! permission gate. `support_on` says so in the `control_socket` row and this trait is
//! the shape that row describes.
//!
//! ## Why the trait is two questions and not a server
//!
//! Binding, accepting, framing and dispatching are all portable already — the ctl server
//! is a tokio listener, a bounded line read and one task per connection, and none of that
//! changes shape between platforms. What changes is the *name* a client connects to and
//! the *mechanism* that stops another account connecting. So the trait covers exactly
//! those two, and a Windows implementation is a listener, an address and a descriptor
//! rather than a second copy of the protocol.
//!
//! [`AccessControl`] is deliberately an observation and not a promise. It reports what
//! the implementation actually did to the endpoint, so a surface reporting "only this
//! account can connect" is reading something rather than repeating the intent.

use std::path::Path;

/// Where a client connects, in the form that platform's clients use.
///
/// Not a `String`. A Unix socket is named by a path and a named pipe is named by a
/// string that is not one, and collapsing them would give a caller something it could
/// pass to `Path::exists` on a platform where the answer means nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Address<'a> {
    /// A filesystem path. The path *is* the socket, so its permissions and its
    /// directory's are what [`AccessControl`] reports.
    UnixSocket(&'a Path),
    /// A named pipe, `\\.\pipe\…`. Nothing in this build creates one; the arm exists so
    /// a caller written against this trait has somewhere for the answer to go rather
    /// than a `Path` it would have to invent.
    NamedPipe(&'a str),
}

/// What actually stops another account connecting.
///
/// Reported as the mechanism rather than as a verdict, because the two platforms are not
/// stronger and weaker versions of one thing. A reader who is told "restricted" learns
/// nothing they can check; a reader told `0600` on a socket under a `0700` directory can
/// go and look.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AccessControl {
    /// Unix mode bits, on the socket and on the directory holding it.
    ///
    /// Both, because either alone is insufficient: a `0600` socket in a world-writable
    /// directory can be unlinked and replaced by anyone who can write there, and a
    /// `0700` directory around a `0666` socket protects nothing once a path inside it is
    /// known.
    FileMode {
        /// The directory's mode, `0o700` as served.
        directory: u32,
        /// The socket's own mode, `0o600` as served.
        socket: u32,
    },
    /// A Windows security descriptor, as SDDL.
    ///
    /// Carried as the text of the descriptor rather than as a summary of it, for the
    /// reason the whole enum exists: a summary is a claim nobody can verify. Nothing in
    /// this build produces one.
    SecurityDescriptor(String),
}

/// A local control endpoint, and the two things about it that are the platform's.
///
/// Implemented by the running server rather than by a factory: the questions are about an
/// endpoint that exists, and an implementation that could answer them before binding
/// would be describing an intention.
pub trait ControlSocket {
    /// How a client names this endpoint.
    fn address(&self) -> Address<'_>;

    /// What restricts who may connect, as this implementation actually set it.
    fn access_control(&self) -> AccessControl;
}
