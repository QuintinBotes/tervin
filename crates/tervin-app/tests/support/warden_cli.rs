//! The real Warden CLI, for the tests that drive it (spec 019).

use std::path::{Path, PathBuf};

use tervin_app::warden::{node, resolve_cli, Cli};

/// The CLI by `scripts/warden.mjs`'s rule from this checkout's root, or `None` after naming the
/// path looked at, so a machine without Warden skips rather than fails. A release from before
/// `ingest`, `coverage` and `gate` is skipped too: Warden 0.4.2 has none of them.
pub fn cli() -> Option<PathBuf> {
    // Canonical, because the sibling rule takes the parent and `..` has none to take.
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let path = match resolve_cli(std::env::var_os("WARDEN_CLI").as_deref(), &root) {
        Cli::Found(path) => path,
        Cli::Absent(path) => {
            eprintln!("skipped: no Warden CLI at {}", path.display());
            return None;
        }
    };
    let help = std::process::Command::new(node()?)
        .arg(&path)
        .arg("--help")
        .output()
        .unwrap();
    let help = String::from_utf8_lossy(&help.stdout).into_owned();
    // An older one is named; one that answers nothing at all is broken, and the test says how.
    if help.contains("Usage:") && !help.contains("  coverage ") {
        eprintln!("skipped: {} has no `coverage` command", path.display());
        return None;
    }
    Some(path)
}
