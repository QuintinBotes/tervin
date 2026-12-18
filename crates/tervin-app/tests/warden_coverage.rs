//! `warden_coverage` against the real Warden CLI over `fixtures/warden/` (spec 019 US1, T006).
//! No test yet: Warden 0.4.2 has no `coverage` command (T003, 2026-12-17).
#![allow(dead_code)] // the helpers wait for the first test, which waits on the CLI command

use std::path::{Path, PathBuf};

use tervin_app::warden::{resolve_cli, Cli};

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/warden");

/// The CLI by the script's rule from this checkout's root, or `None` after naming the path
/// looked at, so a machine without Warden skips rather than fails.
fn cli() -> Option<PathBuf> {
    // Canonical, because the sibling rule takes the parent and `..` has none to take.
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    match resolve_cli(std::env::var_os("WARDEN_CLI").as_deref(), &root) {
        Cli::Found(path) => Some(path),
        Cli::Absent(path) => {
            eprintln!("skipped: no Warden CLI at {}", path.display());
            None
        }
    }
}
