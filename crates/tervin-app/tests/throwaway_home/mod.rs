//! A test's own `HOME`, and the socket directory Tervin maps it to.
//!
//! A home under `$TMPDIR` is too deep to bind a Unix socket in, so `paths::socket_dir_for`
//! moves its sockets to `$TMPDIR/tervin-<hash>`, which the product makes when it binds there,
//! or at startup where the temp directory is shared, and does not remove (#407).

// Each test binary compiles this file and none of them uses all of it.
#![allow(dead_code)]

use std::path::Path;

/// A temporary home that takes its socket directory with it.
pub struct ThrowawayHome(tempfile::TempDir);

impl ThrowawayHome {
    pub fn new() -> Self {
        Self(tempfile::tempdir().expect("could not make a temporary home"))
    }

    pub fn path(&self) -> &Path {
        self.0.path()
    }
}

impl Drop for ThrowawayHome {
    fn drop(&mut self) {
        remove_socket_dir(self.path());
    }
}

/// Remove the socket directory `home` maps to, if it is empty.
///
/// Never more than that: the path is computed, but it is a directory outside the home, and
/// one with something in it may have a process behind it.
pub fn remove_socket_dir(home: &Path) {
    // What `dirs::data_dir` answers for this `HOME`, without setting it: a test may be
    // removing one home's directory while another has the variable.
    let data = home.join(if cfg!(target_os = "macos") {
        "Library/Application Support/tervin"
    } else {
        ".local/share/tervin"
    });
    let _ = std::fs::remove_dir(tervin_core::paths::socket_dir_for(&data));
}
