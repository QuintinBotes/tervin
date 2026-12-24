//! Links the static libghostty-vt the daemon keeps a pane's screen in (#336).
//!
//! Nothing here reaches the network, runs Zig or generates bindings: the library is
//! upstream's own prebuilt one, put in place by `scripts/libghostty-vt.sh`, and a build
//! without it stops with that script's name rather than with the linker's.

use std::path::{Path, PathBuf};

fn main() {
    println!("cargo::rerun-if-env-changed=GHOSTTY_VT_LIB_DIR");
    // The target rather than this machine: `cfg!` in a build script describes the host.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }

    let dir = std::env::var_os("GHOSTTY_VT_LIB_DIR").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/libghostty-vt/1.1.0"),
        PathBuf::from,
    );
    let lib = dir.join("libghostty-vt.a");
    println!("cargo::rerun-if-changed={}", lib.display());
    if !lib.is_file() {
        println!(
            "cargo::error={} is not there. Run `sh scripts/libghostty-vt.sh` from the repository \
             root, which downloads the pinned library, or name the directory that holds it in \
             GHOSTTY_VT_LIB_DIR.",
            lib.display()
        );
        return;
    }
    println!("cargo::rustc-link-search=native={}", dir.display());
    println!("cargo::rustc-link-lib=static=ghostty-vt");
}
