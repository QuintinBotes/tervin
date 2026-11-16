//! The code map's host reader (spec 053): how a project's code fits together, read on a
//! press from a source that already knows it. Tervin parses no source code.
//!
//! One command, `code_map_read(source)` in `commands.rs`, reaches [`read`], with three
//! arms. **The project root is the host's, never the webview's**: the command takes no
//! path, as `role_list` takes none, and the graph file's location is fixed relative to
//! the root. The answer names the root it read, so the window can drop an answer for a
//! project it has left (`review-gate.md`, "The window holds an answer only for the request
//! that asked for it").
//!
//! **Cargo is the only process this path starts** (`review-gate.md`, "What this path may
//! start"). It is found with `binaries::locate_cached`, which never starts the login-shell
//! probe; it is started from the person's home directory with `--manifest-path`, so neither
//! the checkout's `.cargo/config.toml` nor its `rust-toolchain.toml` is discovered, and with
//! `--no-deps`, which never enters the resolver that runs `rustc` and writes `Cargo.lock`
//! (`research.md` R1, measured). It runs the cargo the person's environment selects, which
//! is a trust in their own environment and home configuration and not a sandbox
//! (`review-gate.md`, item 1). Nothing here asks git anything.
//!
//! **Nothing here writes**, and every read is bounded while it reads: cargo's output by
//! `binaries::run_bounded`, every file by [`read_bounded`]. Past a bound is an error that
//! names it, never a map built from part of an answer.
//! `only_the_cargo_arm_starts_a_process_and_nothing_here_writes` holds both rules over
//! this file's text, and `tests/code_map.rs` holds them over real workspaces.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located, RunFailure};

/// How long cargo gets. `cargo metadata --no-deps` took 0.02 s on this repository
/// (`research.md` R1); the bound is for a hung rustup proxy or a cold network filesystem,
/// not for cargo's work, and past it the answer is "Tervin stopped waiting", never a map.
pub const CARGO_TIMEOUT: Duration = Duration::from_secs(30);

/// The most of cargo's standard output Tervin holds. 63 KB for this repository's eleven
/// packages, about 5.7 KB each, so 32 MiB is about 5,000 packages, past the
/// [`MAX_PACKAGES`] a map draws. Enforced by the read, because cargo prints a member's
/// `[package.metadata]` whole and a check after collection bounds nothing.
pub const CARGO_OUTPUT_BYTES: u64 = 32 * 1024 * 1024;

/// A ceiling on a map's nodes, said when hit. Spec 010 T051 measures the canvas at 200 and
/// 500 nodes; two thousand is past any workspace this was written for.
pub const MAX_PACKAGES: usize = 2_000;

/// Which source to read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CodeMapSource {
    Cargo,
    Node,
    GraphFile,
}

/// A map of one project from one source. Structure only: names, project-relative
/// directories, dependency kinds and labels, counts. No file's text crosses in it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodeMap {
    pub source: CodeMapSource,
    /// The project root this was read under, as the host holds it.
    pub root: String,
    /// When Tervin read it, RFC 3339.
    pub read_at: String,
    pub origin: Origin,
    pub nodes: Vec<CodeNode>,
    pub edges: Vec<CodeEdge>,
    /// What this source cannot tell, in its own sentence (FR-007).
    pub cannot_tell: String,
    /// Things the source named that are not drawn, counted by what they are.
    pub not_drawn: BTreeMap<String, u64>,
    /// A bound that was hit, said in a sentence, or `None` when this is the whole answer.
    pub truncated: Option<String>,
    /// Paths the source named outside the project, named and never opened.
    pub outside: Vec<String>,
}

/// Where a map came from.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Origin {
    /// The program that answered, for a source that is a program.
    pub program: Option<String>,
    /// The file read, project-relative, for a source that is a file.
    pub file: Option<String>,
    /// The writing tool's own version, when the file carries one.
    pub version: Option<String>,
    /// The commit the file says it was built at, when it says.
    pub built_at_commit: Option<String>,
    /// The file's modification time, RFC 3339.
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    Crate,
    Package,
    Tsproject,
    Directory,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CodeNode {
    /// Unique within the map: the project-relative directory, with a suffix for a second
    /// project in one directory.
    pub id: String,
    pub name: String,
    /// Project-relative; `""` is the root.
    pub dir: String,
    pub kind: NodeKind,
    /// Dependencies on something that is not a member of the map: counted, never drawn.
    pub external_dependencies: u32,
    /// Dev-dependencies on members, listed and not drawn (D9). The node's own name here is
    /// a dependency on itself, which turns a feature on for its own tests.
    pub dev_dependencies: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKind {
    PathDep,
    BuildDep,
    Declares,
    References,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct CodeEdge {
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
    pub label: String,
}

/// Read one source for the project at `root`.
pub fn read(source: CodeMapSource, root: &Path) -> Result<CodeMap, String> {
    match source {
        CodeMapSource::Cargo => {
            read_cargo(&binaries::locate_cached("cargo"), root, CARGO_OUTPUT_BYTES)
        }
        CodeMapSource::Node | CodeMapSource::GraphFile => {
            Err("This source is not read yet.".to_string())
        }
    }
}

// ============================================================ cargo

/// The one process this module starts, built in one place so a test can read its
/// directory, arguments and environment without running it.
///
/// Every part is load-bearing (`research.md` R1): `--no-deps` keeps cargo out of the
/// resolver, which runs `rustc` and writes `Cargo.lock`; starting in `$HOME` with
/// `--manifest-path` keeps the checkout's `.cargo/config.toml` and `rust-toolchain.toml`
/// from being discovered; `RUSTUP_AUTO_INSTALL=0` makes an absent default toolchain fail
/// rather than download; `--offline` and `CARGO_NET_OFFLINE` keep a later cargo from
/// fetching for metadata. The environment is otherwise inherited, because `HOME`, `PATH`,
/// `CARGO_HOME` and `RUSTUP_HOME` are what make the person's cargo theirs.
pub fn cargo_command(cargo: &Path, root: &Path) -> Result<std::process::Command, String> {
    let home =
        dirs::home_dir().ok_or("Tervin could not find your home directory to start cargo from.")?;
    let mut command = std::process::Command::new(cargo);
    command
        .current_dir(home)
        .args([
            "metadata",
            "--format-version",
            "1",
            "--offline",
            "--no-deps",
        ])
        .arg("--manifest-path")
        .arg(root.join("Cargo.toml"))
        .env("RUSTUP_AUTO_INSTALL", "0")
        .env("CARGO_NET_OFFLINE", "true");
    Ok(command)
}

/// The cargo arm, over a lookup given rather than made, so a test can hand it an
/// absent cargo and a small bound.
pub fn read_cargo(cargo: &Located, root: &Path, max_bytes: u64) -> Result<CodeMap, String> {
    let program = match cargo.path() {
        Some(path) => path.to_path_buf(),
        // The binaries sentence, verbatim: `Unproven` says Tervin could not check and is
        // never worded as not installed.
        None => {
            return Err(cargo
                .note("cargo")
                .unwrap_or_else(|| "cargo was not found.".to_string()))
        }
    };
    let read_at = chrono::Utc::now().to_rfc3339();
    let (status, stdout) = match binaries::run_bounded(
        &mut cargo_command(&program, root)?,
        CARGO_TIMEOUT,
        max_bytes,
    ) {
        Ok(answer) => answer,
        Err(RunFailure::NotStarted(why)) => {
            return Err(format!(
                "{} could not be started ({why}).",
                program.display()
            ))
        }
        Err(RunFailure::TimedOut) => {
            return Err(format!(
                "cargo metadata did not answer within {} s; Tervin stopped waiting.",
                CARGO_TIMEOUT.as_secs()
            ))
        }
        Err(RunFailure::Overflow { limit }) => {
            return Err(format!(
                "cargo metadata printed more than {limit} bytes; Tervin stopped reading."
            ))
        }
    };
    if !status.success() {
        // Cargo's own message is on standard error, which is not read: a stated limit.
        let code = status.code().map_or_else(
            || "none (killed by a signal)".to_string(),
            |c| c.to_string(),
        );
        return Err(format!("cargo metadata exited with status {code}."));
    }
    let metadata: Metadata = serde_json::from_slice(&stdout)
        .map_err(|e| format!("cargo metadata printed something Tervin could not read ({e})."))?;
    let mut map = cargo_map(metadata, root);
    map.read_at = read_at;
    map.origin.program = Some(program.display().to_string());
    Ok(map)
}

/// What `cargo metadata --format-version 1 --no-deps` prints, as far as the map reads it
/// (`research.md` R1). Packages are joined on directories, which cargo gives absolute,
/// and never on `id`, whose shape cargo does not promise.
#[derive(Deserialize)]
struct Metadata {
    packages: Vec<Package>,
}

#[derive(Deserialize)]
struct Package {
    name: String,
    manifest_path: PathBuf,
    dependencies: Vec<Dependency>,
}

#[derive(Deserialize)]
struct Dependency {
    name: String,
    /// `None` for a normal dependency, `"dev"` or `"build"`.
    kind: Option<String>,
    /// The directory of a path dependency; absent for one from a registry.
    path: Option<PathBuf>,
}

fn cargo_map(metadata: Metadata, root: &Path) -> CodeMap {
    let mut map = empty_map(
        CodeMapSource::Cargo,
        root,
        "Cargo knows crates, not modules",
    );
    // A member's directory, by the path cargo printed, to its node id.
    let mut members: BTreeMap<PathBuf, String> = BTreeMap::new();
    let mut packages = Vec::new();
    for package in metadata.packages {
        let dir = package
            .manifest_path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_default();
        match relative(&dir, root) {
            Some(rel) => {
                if members.len() == MAX_PACKAGES {
                    map.truncated = Some(format!(
                        "Stopped at {MAX_PACKAGES} packages; the rest are not drawn."
                    ));
                    break;
                }
                members.insert(dir.clone(), rel.clone());
                map.nodes.push(CodeNode {
                    id: rel.clone(),
                    name: package.name.clone(),
                    dir: rel,
                    kind: NodeKind::Crate,
                    external_dependencies: 0,
                    dev_dependencies: Vec::new(),
                });
                packages.push((dir, package));
            }
            // A workspace member outside the project: cargo read its manifest, and Tervin
            // names it without opening anything.
            None => map.outside.push(dir.display().to_string()),
        }
    }

    let mut edges = BTreeSet::new();
    for (index, (dir, package)) in packages.iter().enumerate() {
        let from = map.nodes[index].id.clone();
        for dependency in &package.dependencies {
            let Some(path) = &dependency.path else {
                map.nodes[index].external_dependencies += 1;
                continue;
            };
            let Some(to) = members.get(path) else {
                if relative(path, root).is_none() {
                    map.outside.push(path.display().to_string());
                } else {
                    *map.not_drawn
                        .entry("path dependencies on crates outside the workspace".to_string())
                        .or_default() += 1;
                }
                continue;
            };
            match dependency.kind.as_deref() {
                Some("dev") => map.nodes[index]
                    .dev_dependencies
                    .push(dependency.name.clone()),
                // A crate is never drawn depending on itself.
                _ if path == dir => {}
                Some("build") => {
                    edges.insert((from.clone(), to.clone(), EdgeKind::BuildDep));
                }
                _ => {
                    edges.insert((from.clone(), to.clone(), EdgeKind::PathDep));
                }
            }
        }
    }
    map.edges = edges
        .into_iter()
        .map(|(from, to, kind)| CodeEdge {
            label: match kind {
                EdgeKind::BuildDep => "build dependency (path)".to_string(),
                _ => "path dependency".to_string(),
            },
            from,
            to,
            kind,
        })
        .collect();
    // By directory, so two reads of one tree are one picture whatever order cargo printed.
    map.nodes.sort_by(|a, b| a.id.cmp(&b.id));
    map.outside.sort();
    map.outside.dedup();
    map
}

// ============================================================ shared

fn empty_map(source: CodeMapSource, root: &Path, cannot_tell: &str) -> CodeMap {
    CodeMap {
        source,
        root: root.display().to_string(),
        read_at: chrono::Utc::now().to_rfc3339(),
        origin: Origin::default(),
        nodes: Vec::new(),
        edges: Vec::new(),
        cannot_tell: cannot_tell.to_string(),
        not_drawn: BTreeMap::new(),
        truncated: None,
        outside: Vec::new(),
    }
}

/// `path` relative to `root` by whole components, `""` for the root itself, or `None`
/// when it is outside. Tried against the root as held and as resolved, because cargo
/// prints resolved paths and a macOS temporary directory is `/var`, a link to
/// `/private/var`.
fn relative(path: &Path, root: &Path) -> Option<String> {
    let resolved = root.canonicalize().ok();
    let rel = path
        .strip_prefix(root)
        .ok()
        .or_else(|| resolved.as_deref().and_then(|r| path.strip_prefix(r).ok()))?;
    Some(rel.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    /// This file's shipped text, before its tests, with `cargo_command`'s body taken out:
    /// the one place a process is built.
    fn shipped_outside_cargo_command() -> (String, usize) {
        let source = include_str!("code_map.rs");
        let shipped = source
            .split("#[cfg(test)]")
            .next()
            .expect("split always yields a first part");
        let start = shipped
            .find("pub fn cargo_command(")
            .expect("cargo_command is the one process route");
        let end = start + shipped[start..].find("\n}\n").expect("cargo_command ends");
        let builds = shipped.matches("Command::new").count();
        (format!("{}{}", &shipped[..start], &shipped[end..]), builds)
    }

    #[test]
    fn only_the_cargo_arm_starts_a_process_and_nothing_here_writes() {
        let (rest, builds) = shipped_outside_cargo_command();
        assert_eq!(builds, 1, "a second Command::new is a second process route");
        // A tripwire for this file only, after `no_route_here_writes_or_runs_anything` in
        // block-engine's workspace_dir.rs: a helper can start a process this text does
        // not name, which is what spec 053's T026 runs the whole path to show.
        let forbidden = [
            // Writes.
            "fs::write",
            "fs::create",
            "File::create",
            "OpenOptions",
            "create_dir",
            "remove_",
            "fs::rename",
            "fs::copy",
            "set_permissions",
            "fs::symlink",
            // Processes, outside the one route above.
            "Command::new",
            "std::process",
            "spawn",
            "unsafe",
            // Helpers that start one (review round 1, finding 1): `git status` with a
            // checkout's fsmonitor and filters, git itself, and the login-shell probe.
            "thread_worktrees",
            "git_service",
            "binaries::locate(",
            "binaries::which",
            "spawn_name",
            "search_dirs",
            "run_briefly",
        ];
        for needle in forbidden {
            assert!(
                !rest.contains(needle),
                "code_map.rs contains `{needle}` outside cargo_command; the code map may \
                 start cargo and nothing else, and may write nothing"
            );
        }
    }
}
