//! The WebDriver server must not be reachable from anything that ships.
//!
//! `tauri-plugin-wdio-webdriver` opens an HTTP server inside the running app that can
//! click, type, read the DOM, and evaluate arbitrary script in the webview. Tervin is
//! a terminal: the window it would be scripting is one that runs shell commands. If
//! that plugin ever ends up in a release build, it is remote code execution wearing a
//! test harness, and the failure is silent — the app builds, launches, and looks
//! exactly the same.
//!
//! The only thing standing between here and that is the `e2e` Cargo feature, which is
//! optional, not in `default`, and enabled by `pnpm e2e:build` alone. Three separate
//! one-line edits would undo it: making the dependency non-optional, adding `e2e` to a
//! `default` feature list, or having some other feature pull it in transitively. None
//! of them look dangerous in a diff.
//!
//! So this asks Cargo rather than reading the manifest. `cargo tree -e normal` prints
//! the graph after feature resolution, which is the same resolution `cargo build`
//! performs — a manifest check would pass on a workspace where a sibling crate enabled
//! the feature from the other side. The `--features e2e` half is asserted too, because
//! a test that only proves absence would keep passing if the plugin were removed
//! entirely and the E2E suite quietly stopped being able to run.
//!
//! The third test reads the manifest anyway, and is not the same claim restated. The
//! two above resolve to nothing when cargo cannot be run — the rule about tests that
//! need an absent binary — and cargo tree reports only that the plugin *is* reachable,
//! not which of the two edits made it so. This one always runs and names the line.
//!
//! `docs/v1/specs/23-e2e-verification.md` requires this check by name, and spec 22's
//! security sweep re-checks it against the shipped artefact rather than the source —
//! which is the stronger claim, and the one this test does not make.

use std::path::{Path, PathBuf};
use std::process::Command;

/// The crate that must never be reachable by default. Matched as a substring, so a
/// rename upstream shows up as a failure to find it *with* the feature rather than as
/// a check that quietly stopped looking.
const PLUGIN: &str = "tauri-plugin-wdio-webdriver";

fn workspace_root() -> PathBuf {
    // CARGO_MANIFEST_DIR is crates/tervin-app, so the workspace is two levels up.
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest
        .parent()
        .and_then(Path::parent)
        .unwrap_or_else(|| panic!("{} has no grandparent", manifest.display()))
        .to_path_buf()
}

/// `cargo tree -p tervin-app -e normal [--features e2e]`, or `None` when cargo could
/// not be run at all.
///
/// `-e normal` drops build and dev dependencies: a dev-dependency on the plugin would
/// not reach a release binary, and failing on one would be a false alarm.
///
/// Returning `None` rather than failing follows the same rule as the tests that need
/// `vim` — a contributor whose environment has no usable cargo on PATH should not see
/// a red suite. `cargo test` supplies `CARGO`, so in practice this is the toolchain
/// that is already running.
fn dependency_tree(with_e2e: bool) -> Option<String> {
    let cargo = std::env::var("CARGO").unwrap_or_else(|_| "cargo".to_string());
    let mut cmd = Command::new(cargo);
    cmd.current_dir(workspace_root())
        .args(["tree", "-p", "tervin-app", "-e", "normal"]);
    if with_e2e {
        cmd.args(["--features", "e2e"]);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[test]
fn a_default_build_cannot_reach_the_webdriver_plugin() {
    let Some(tree) = dependency_tree(false) else {
        return;
    };

    // Prove the tree is the real one before trusting what is missing from it. Without
    // this the test would pass just as happily on empty output.
    assert!(
        tree.contains("tauri v2"),
        "`cargo tree -p tervin-app -e normal` did not print the app's own dependencies, \
         so its silence about {PLUGIN} means nothing:\n{tree}"
    );

    assert!(
        !tree.contains(PLUGIN),
        "{PLUGIN} is reachable from a default build of tervin-app. It serves WebDriver \
         from inside the running app, so a release carrying it can be driven by anything \
         that can reach the port. Keep it `optional = true` and behind the `e2e` feature, \
         and keep `e2e` out of `default`."
    );
}

#[test]
fn the_e2e_feature_is_what_pulls_the_webdriver_plugin_in() {
    let Some(tree) = dependency_tree(true) else {
        return;
    };

    assert!(
        tree.contains(PLUGIN),
        "`--features e2e` did not pull {PLUGIN} into tervin-app. The desktop suite in \
         tests/e2e drives the app through that plugin's embedded server, so without it \
         `pnpm e2e` builds a binary with no way in and every selector times out."
    );
}

/// The raw text of `key` inside the `[table]` section of a manifest, with a bracketed
/// or braced value collected across the lines it spans.
///
/// Hand-rolled rather than pulled from `toml`, which is not otherwise a dependency of
/// this crate — and a security check whose failure mode is a parser upgrade is worse
/// than one that reads the bytes. It handles the two shapes the manifest actually
/// uses, an inline table and an array; anything else here would be untested code.
fn manifest_value(manifest: &str, table: &str, key: &str) -> Option<String> {
    let header = format!("[{table}]");
    let mut in_table = false;
    let mut lines = manifest.lines();

    while let Some(line) = lines.next() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_table = trimmed == header;
            continue;
        }
        if !in_table {
            continue;
        }
        let Some(rest) = trimmed.strip_prefix(key) else {
            continue;
        };
        let Some(mut value) = rest.trim_start().strip_prefix('=').map(str::to_string) else {
            // `key` was a prefix of some other key, e.g. `default-run` for `default`.
            continue;
        };
        // A value that opens a bracket or brace continues until it closes again, so
        // `default = [\n "e2e",\n]` is read as one value rather than as an empty one.
        while depth(&value) > 0 {
            match lines.next() {
                Some(next) => {
                    value.push('\n');
                    value.push_str(next);
                }
                None => break,
            }
        }
        return Some(value);
    }
    None
}

/// How many brackets and braces in `text` are still open.
fn depth(text: &str) -> usize {
    let opened = text.chars().filter(|&c| c == '[' || c == '{').count();
    let closed = text.chars().filter(|&c| c == ']' || c == '}').count();
    opened.saturating_sub(closed)
}

#[test]
fn the_manifest_keeps_the_webdriver_plugin_optional_and_out_of_default() {
    let manifest_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
    let manifest = std::fs::read_to_string(&manifest_path)
        .unwrap_or_else(|e| panic!("cannot read {}: {e}", manifest_path.display()));

    let declaration = manifest_value(&manifest, "dependencies", PLUGIN).unwrap_or_else(|| {
        panic!(
            "{PLUGIN} is not in the [dependencies] table of {}. Either it was removed, \
             in which case delete this file and the E2E suite together, or it moved to \
             a `[target.'cfg(…)'.dependencies]` table — which is the arrangement the \
             comment beside it warns about, because Cargo does not evaluate \
             `debug_assertions` there and links the crate into the release build \
             anyway. A feature is the only condition that holds.",
            manifest_path.display()
        )
    });

    assert!(
        declaration.contains("optional = true"),
        "{PLUGIN} is no longer `optional = true` in {}, so every build of tervin-app \
         now links an HTTP server that can script the window of a terminal. Restore \
         `optional = true` and let the `e2e` feature pull it in.\n  found: {}",
        manifest_path.display(),
        declaration.trim()
    );

    // No `default` key at all is the current state and the correct one. The assertion
    // is about what a `default` list may say, not about it existing.
    if let Some(default) = manifest_value(&manifest, "features", "default") {
        assert!(
            !default.contains("e2e") && !default.contains(PLUGIN),
            "the `default` feature of tervin-app enables e2e, which pulls in {PLUGIN} \
             — a WebDriver server inside a terminal that runs shell commands. Every \
             `cargo build`, `tauri dev` and `tauri build` would carry it. Take it out \
             of `default`; `pnpm e2e:build` passes `--features e2e` explicitly.\n  \
             found: default ={}",
            default.trim_end()
        );
    }
}
