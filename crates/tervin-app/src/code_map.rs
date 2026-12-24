//! The code map's host reader (spec 053): how a project's code fits together, read on a
//! press from a source that already knows it. Tervin parses no source code.
//!
//! One command, `code_map_read(source)` in `commands.rs`, reaches [`read`], with four
//! arms. **The project root is the host's, never the webview's**: the command takes no
//! path, as `role_list` takes none, and the graph file's location is fixed relative to
//! the root. The answer names the root it read, so the window can drop an answer for a
//! project it has left (`review-gate.md`, "The window holds an answer only for the request
//! that asked for it").
//!
//! **Cargo is the only process this path starts** (`review-gate.md`, "What this path may
//! start"). It is found with `binaries::locate_without_probe`, which never starts the login-shell
//! probe; it is started from the person's home directory with `--manifest-path`, so neither
//! the checkout's `.cargo/config.toml` nor its `rust-toolchain.toml` is discovered, and with
//! `--no-deps`, which never enters the resolver that runs `rustc` and writes `Cargo.lock`
//! (`research.md` R1, measured). It runs the cargo the person's environment selects, which
//! is a trust in their own environment and home configuration and not a sandbox
//! (`review-gate.md`, item 1). Nothing here asks git anything.
//!
//! **The fourth arm is Proofmesh's** (#345): `crate::proofmesh` starts the person's own
//! `proofmesh export` into a temporary directory of its own and removes it once this file has
//! read the export as data. It is the only other program, and it starts only on a press.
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
    Proofmesh,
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
    /// A graph file's links reduced to ordered pairs of repository files; empty for the
    /// other sources. The window rolls them up to the level on screen.
    pub file_pairs: Vec<FilePair>,
    /// What this source cannot tell, in its own sentence (FR-007).
    pub cannot_tell: String,
    /// Things the source named that are not drawn, counted by what they are.
    pub not_drawn: BTreeMap<String, u64>,
    /// A bound that was hit, said in a sentence, or `None` when this is the whole answer.
    pub truncated: Option<String>,
    /// Paths the source named outside the project, named and never opened.
    pub outside: Vec<String>,
    /// Sentences about the read itself: a file refused by name, a form not read, a
    /// cycle stopped, why there is only one node.
    pub notes: Vec<String>,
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

/// Two repository files and how many links of each relation graphify extracted from the
/// first to the second. Only `EXTRACTED` links are counted here; the rest are counted in
/// the map's `not_drawn` and never become a pair.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FilePair {
    pub from: String,
    pub to: String,
    pub relations: BTreeMap<String, u64>,
}

/// Read one source for the project at `root`.
pub fn read(source: CodeMapSource, root: &Path) -> Result<CodeMap, String> {
    match source {
        CodeMapSource::Cargo => read_cargo(
            &binaries::locate_without_probe("cargo"),
            root,
            CARGO_OUTPUT_BYTES,
        ),
        CodeMapSource::Node => read_node(root),
        CodeMapSource::GraphFile => read_graph_file(root, MAX_GRAPH_FILE_BYTES),
        CodeMapSource::Proofmesh => crate::proofmesh::Proofmesh::default().export(root, |dir| {
            read_proofmesh_export(root, dir, MAX_GRAPH_FILE_BYTES)
        }),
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
    let read_at = tervin_core::now().to_rfc3339();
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
                members.insert(dir.clone(), node_id(&rel));
                map.nodes.push(CodeNode {
                    id: node_id(&rel),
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
        read_at: tervin_core::now().to_rfc3339(),
        origin: Origin::default(),
        nodes: Vec::new(),
        edges: Vec::new(),
        file_pairs: Vec::new(),
        cannot_tell: cannot_tell.to_string(),
        not_drawn: BTreeMap::new(),
        truncated: None,
        outside: Vec::new(),
        notes: Vec::new(),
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

// ============================================================ proofmesh

/// A Proofmesh CSV export of the project's current snapshot, read as data (#345): the
/// imports Proofmesh resolved from one repository file to another, as file pairs the window
/// rolls up as it does a graph file's. Everything else it exported is counted, not drawn.
pub fn read_proofmesh_export(root: &Path, dir: &Path, max_bytes: u64) -> Result<CodeMap, String> {
    let meta: serde_json::Value =
        serde_json::from_slice(&read_export_file(dir, "metadata.json", 64 * 1024)?)
            .map_err(|_| "Proofmesh's export has no metadata Tervin can read.".to_string())?;
    let said = |key: &str| {
        meta[key]
            .as_str()
            .filter(|v| v.len() <= 64 && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'))
            .map(str::to_string)
    };
    let (snapshot, commit) = (said("snapshot"), said("commit"));
    let short = commit
        .as_deref()
        .map_or("an unnamed commit", |c| &c[..c.len().min(7)]);
    let mut map = empty_map(
        CodeMapSource::Proofmesh,
        root,
        &format!(
            "Proofmesh snapshot {} at {short}; only the imports it resolved between files are drawn",
            snapshot.as_deref().unwrap_or("unnamed")
        ),
    );
    map.origin = Origin {
        program: Some("proofmesh".into()),
        built_at_commit: commit,
        ..Origin::default()
    };

    let bytes = read_export_file(dir, "edges.csv", max_bytes)?;
    let mut records = csv_records(&String::from_utf8_lossy(&bytes)).into_iter();
    let header = records.next().unwrap_or_default();
    let column = |name: &str| header.iter().position(|h| h == name);
    let (Some(source), Some(target), Some(kind), Some(resolution)) = (
        column("source"),
        column("target"),
        column("type"),
        column("resolution"),
    ) else {
        return Err("Proofmesh's export is not one Tervin can read.".into());
    };
    let mut pairs: BTreeMap<(String, String), u64> = BTreeMap::new();
    for row in records {
        let field = |i: usize| row.get(i).map_or("", String::as_str);
        let file = |i: usize| {
            field(i)
                .strip_prefix("file:")
                .filter(|p| is_repository_path(p))
        };
        let not_drawn = match (field(kind), field(resolution), file(source), file(target)) {
            ("imports", "resolved", Some(from), Some(to)) => {
                if from != to {
                    *pairs.entry((from.into(), to.into())).or_default() += 1;
                }
                continue;
            }
            ("imports", "resolved", _, _) => "imports with an end in no repository file".into(),
            ("imports", _, _, _) => "imports Proofmesh did not resolve".into(),
            (other, _, _, _) => format!("{other} links between symbols"),
        };
        *map.not_drawn.entry(not_drawn).or_default() += 1;
    }
    if pairs.len() > MAX_FILE_PAIRS {
        map.truncated = Some(format!(
            "Stopped at {MAX_FILE_PAIRS} file pairs of {}; the rest are not drawn.",
            pairs.len()
        ));
    }
    map.file_pairs = pairs
        .into_iter()
        .take(MAX_FILE_PAIRS)
        .map(|((from, to), n)| FilePair {
            from,
            to,
            relations: BTreeMap::from([("imports".to_string(), n)]),
        })
        .collect();
    Ok(map)
}

/// One file of the export, read only where it is a regular file: a link out of the directory
/// or a pipe that would never answer is refused by name.
fn read_export_file(dir: &Path, name: &str, max: u64) -> Result<Vec<u8>, String> {
    let path = dir.join(name);
    match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => read_bounded(&path, max),
        _ => Err(format!("Proofmesh's export has no {name} Tervin can read.")),
    }
}

/// CSV records, quotes taken off, `""` read as one quote, and a line break inside quotes kept
/// in its field: a file name may hold one.
fn csv_records(text: &str) -> Vec<Vec<String>> {
    let (mut records, mut record, mut field) = (Vec::new(), Vec::new(), String::new());
    let (mut quoted, mut chars) = (false, text.chars().peekable());
    while let Some(c) = chars.next() {
        match (c, quoted) {
            ('"', true) if chars.peek() == Some(&'"') => {
                chars.next();
                field.push('"');
            }
            ('"', _) => quoted = !quoted,
            (',', false) => record.push(std::mem::take(&mut field)),
            ('\r', false) => {}
            ('\n', false) => {
                record.push(std::mem::take(&mut field));
                records.push(std::mem::take(&mut record));
            }
            (c, _) => field.push(c),
        }
    }
    if !field.is_empty() || !record.is_empty() {
        record.push(field);
        records.push(record);
    }
    records
}

// ============================================================ graph file

/// The largest graph file read. The real one for this 1,087-file repository is 20.2 MB
/// (`research.md` R4), and it is parsed whole, so this is a bound on memory: about six
/// times that, and a quarter of the 512 MiB graphify allows itself.
pub const MAX_GRAPH_FILE_BYTES: u64 = 128 * 1024 * 1024;

/// A ceiling on the pairs returned. The real file reduces to 3,022, and fifty thousand
/// keeps the answer crossing IPC to a few MB.
pub const MAX_FILE_PAIRS: usize = 50_000;

/// Where graphify writes, and the only graph file read (D3). Fixed relative to the root,
/// so the window cannot point this command at any other file.
const GRAPH_FILE: &str = "graphify-out/graph.json";

/// File names whose links are a declaration, not a module. graphify links `import … from
/// "react"` to the dependency entry in `package.json` (758 such links from `ui/src` in the
/// real file), and drawn as an edge that would say the interface depends on a manifest.
/// `package.json` for that reason, `Cargo.toml` for the same shape in a Rust crate.
const MANIFESTS: [&str; 2] = ["package.json", "Cargo.toml"];

/// What the reduction reads of graphify's node-link JSON, and nothing else: no label, no
/// community, no source location crosses. `source_file` and `relation` are required, so a
/// file without them is refused rather than half drawn.
#[derive(Deserialize)]
struct GraphFile {
    #[serde(default)]
    graph: GraphMeta,
    built_at_commit: Option<String>,
    nodes: Vec<GraphNode>,
    links: Vec<GraphLink>,
}

#[derive(Default, Deserialize)]
struct GraphMeta {
    graphify_version: Option<String>,
}

#[derive(Deserialize)]
struct GraphNode {
    id: String,
    source_file: String,
    #[serde(default)]
    external: bool,
}

#[derive(Deserialize)]
struct GraphLink {
    source: String,
    target: String,
    relation: String,
    confidence: String,
}

/// The graph-file arm, with the bound given so a test can reach it with a small file.
pub fn read_graph_file(root: &Path, max_bytes: u64) -> Result<CodeMap, String> {
    let path = root.join(GRAPH_FILE);
    let meta = match path.symlink_metadata() {
        Ok(meta) => meta,
        Err(_) => return Err(format!("{GRAPH_FILE} is not there.")),
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(format!(
            "{GRAPH_FILE} is not a regular file and was not read."
        ));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "{GRAPH_FILE} is {} bytes, over the {max_bytes} bytes Tervin reads, and was not read.",
            meta.len()
        ));
    }
    built_for_this_root(root)?;
    let bytes = read_bounded(&path, max_bytes)?;
    let graph: GraphFile = serde_json::from_slice(&bytes)
        .map_err(|e| format!("{GRAPH_FILE} is not a graph Tervin can read ({e})."))?;

    let short = graph
        .built_at_commit
        .as_deref()
        .map_or("an unrecorded commit".to_string(), |c| {
            c.chars().take(7).collect()
        });
    let mut map = empty_map(
        CodeMapSource::GraphFile,
        root,
        &format!("graphify's picture as of {short}; links it inferred are not drawn"),
    );
    map.origin = Origin {
        program: None,
        file: Some(GRAPH_FILE.to_string()),
        version: graph.graph.graphify_version,
        built_at_commit: graph.built_at_commit,
        modified_at: meta
            .modified()
            .ok()
            .and_then(|t| jiff::Timestamp::try_from(t).ok())
            .map(|t| tervin_core::Timestamp::from(t).to_rfc3339()),
    };

    // A node's file, or `None` for a node in no repository file.
    let files: BTreeMap<&str, Option<&str>> = graph
        .nodes
        .iter()
        .map(|n| {
            let placed = !n.external && is_repository_path(&n.source_file);
            (n.id.as_str(), placed.then_some(n.source_file.as_str()))
        })
        .collect();
    let mut pairs: BTreeMap<(&str, &str), BTreeMap<String, u64>> = BTreeMap::new();
    for link in &graph.links {
        let ends = (
            files.get(link.source.as_str()).copied().flatten(),
            files.get(link.target.as_str()).copied().flatten(),
        );
        let not_drawn = if link.confidence != "EXTRACTED" {
            format!("links graphify marked {}", link.confidence)
        } else {
            match ends {
                (Some(from), Some(to)) if from == to => continue,
                (Some(_), Some(to)) if MANIFESTS.iter().any(|m| file_name(to) == *m) => {
                    "imports a declared third-party package".to_string()
                }
                (Some(from), Some(to)) => {
                    *pairs
                        .entry((from, to))
                        .or_default()
                        .entry(link.relation.clone())
                        .or_default() += 1;
                    continue;
                }
                _ => "links with an end in no repository file".to_string(),
            }
        };
        *map.not_drawn.entry(not_drawn).or_default() += 1;
    }
    if pairs.len() > MAX_FILE_PAIRS {
        map.truncated = Some(format!(
            "Stopped at {MAX_FILE_PAIRS} file pairs of {}; the rest are not drawn.",
            pairs.len()
        ));
    }
    map.file_pairs = pairs
        .into_iter()
        .take(MAX_FILE_PAIRS)
        .map(|((from, to), relations)| FilePair {
            from: from.to_string(),
            to: to.to_string(),
            relations,
        })
        .collect();
    Ok(map)
}

/// Refuse a graph whose `.graphify_root` names another tree. graphify writes the scan root
/// absolute from its full pipeline and relative (`.`, or a subfolder it was scoped to)
/// from `update`; a relative one that climbs out with `..` describes somewhere else too.
/// The marker is compared, never opened as a path to read.
fn built_for_this_root(root: &Path) -> Result<(), String> {
    let marker = root.join("graphify-out/.graphify_root");
    let Ok(meta) = marker.symlink_metadata() else {
        return Ok(());
    };
    if meta.file_type().is_symlink() {
        return Err("graphify-out/.graphify_root is a symbolic link and was not read.".to_string());
    }
    // A path, so a few kilobytes is generous; past it, the read refuses by name.
    let text = String::from_utf8_lossy(&read_bounded(&marker, 4096)?)
        .trim()
        .to_string();
    let named = Path::new(&text);
    let same = if named.is_absolute() {
        named == root || named.canonicalize().ok() == root.canonicalize().ok()
    } else {
        !named
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    };
    if same {
        Ok(())
    } else {
        Err(format!("This graph describes {text}, not this project."))
    }
}

/// A repository-relative path graphify recorded: not empty, not absolute, never climbing.
fn is_repository_path(path: &str) -> bool {
    !path.is_empty()
        && Path::new(path).components().all(|c| {
            matches!(
                c,
                std::path::Component::Normal(_) | std::path::Component::CurDir
            )
        })
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

// ============================================================ node

/// The workspace-pattern walk's ceiling, said when hit. Each pattern is walked from its
/// literal prefix (`packages/` for `packages/*`), not from the root, and never into
/// `node_modules` or a directory whose name begins with a dot; this bounds what is left.
pub const MAX_WALK_DIRS: usize = 20_000;

/// How deep `references` are followed. They are transitive, and a chain this long is a
/// cycle the walk did not recognise or a tree nobody draws by hand; it stops and says so.
pub const MAX_REFERENCE_DEPTH: usize = 16;

/// The dependency fields a package declares another in. All four make an edge: each is a
/// declaration, and the edge is worded as one ("declares"), never as a use.
const DEPENDENCY_FIELDS: [&str; 4] = [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
];

#[derive(Deserialize)]
struct PnpmWorkspace {
    #[serde(default)]
    packages: Vec<String>,
}

/// The node arm: `package.json` workspaces or `pnpm-workspace.yaml`, then every
/// `tsconfig.json` at the root and in each member and the files their `references`
/// name. Read as data; nothing here names a program.
fn read_node(root: &Path) -> Result<CodeMap, String> {
    let mut map = empty_map(
        CodeMapSource::Node,
        root,
        "package.json knows declared dependencies, not imports; tsconfig references are build order, not imports",
    );
    let package = manifest(root, "package.json", false, &mut map.notes);
    let pnpm = workspace_yaml(root, &mut map.notes)?;
    if package.is_none() && pnpm.is_none() {
        return Err(match map.notes.pop() {
            Some(said) => said,
            None => {
                "There is no package.json or pnpm-workspace.yaml at the project root.".to_string()
            }
        });
    }

    let (patterns, root_is_member) = match (&pnpm, package.as_ref().map(|p| &p["workspaces"])) {
        // pnpm: "The root package is always included".
        (Some(pnpm), _) => (pnpm.packages.clone(), true),
        (None, Some(serde_json::Value::Array(entries))) => (
            entries
                .iter()
                .filter_map(|e| e.as_str().map(str::to_string))
                .collect(),
            false,
        ),
        (None, Some(serde_json::Value::Object(_))) => {
            map.notes.push(
                "package.json's workspaces is an object, Yarn's form, a form Tervin does not \
                 read; only the root package is drawn."
                    .to_string(),
            );
            (Vec::new(), true)
        }
        _ => {
            map.notes.push(
                "package.json declares no workspaces, so this project is one package.".to_string(),
            );
            (Vec::new(), true)
        }
    };

    let mut members: Vec<(String, serde_json::Value)> = Vec::new();
    if root_is_member {
        if let Some(package) = &package {
            members.push((String::new(), package.clone()));
        }
    }
    for dir in workspace_dirs(root, &patterns, &mut map)? {
        if let Some(value) = manifest(root, &format!("{dir}/package.json"), false, &mut map.notes) {
            members.push((dir, value));
        }
    }

    let by_name: BTreeMap<String, String> = members
        .iter()
        .filter_map(|(dir, v)| v["name"].as_str().map(|n| (n.to_string(), node_id(dir))))
        .collect();
    let mut edges: BTreeMap<(String, String, EdgeKind), String> = BTreeMap::new();
    for (dir, value) in &members {
        let id = node_id(dir);
        let mut external = 0;
        for field in DEPENDENCY_FIELDS {
            let Some(declared) = value[field].as_object() else {
                continue;
            };
            for (name, range) in declared {
                match by_name.get(name) {
                    Some(to) if *to == id => {}
                    Some(to) => {
                        let range = range.as_str().unwrap_or("");
                        edges
                            .entry((id.clone(), to.clone(), EdgeKind::Declares))
                            .or_insert_with(|| format!("declares {name} {range}"));
                    }
                    None => external += 1,
                }
            }
        }
        map.nodes.push(CodeNode {
            id,
            name: value["name"].as_str().unwrap_or(dir).to_string(),
            dir: dir.clone(),
            kind: NodeKind::Package,
            external_dependencies: external,
            dev_dependencies: Vec::new(),
        });
    }

    let mut visited = BTreeSet::new();
    let starts: Vec<String> = std::iter::once(String::new())
        .chain(members.iter().map(|(dir, _)| dir.clone()))
        .collect();
    for dir in starts {
        let config = join_rel(&dir, "tsconfig.json");
        follow_references(
            root,
            &config,
            0,
            &mut Vec::new(),
            &mut visited,
            &mut map,
            &mut edges,
        );
    }
    map.edges = edges
        .into_iter()
        .map(|((from, to, kind), label)| CodeEdge {
            from,
            to,
            kind,
            label,
        })
        .collect();
    map.nodes.sort_by(|a, b| a.id.cmp(&b.id));
    map.outside.sort();
    map.outside.dedup();
    Ok(map)
}

/// `pnpm-workspace.yaml`, when the root has one.
fn workspace_yaml(root: &Path, notes: &mut Vec<String>) -> Result<Option<PnpmWorkspace>, String> {
    let Some(bytes) = bounded_file(root, "pnpm-workspace.yaml", notes) else {
        return Ok(None);
    };
    serde_norway::from_slice(&bytes)
        .map(Some)
        .map_err(|e| format!("pnpm-workspace.yaml could not be read ({e})."))
}

/// The directories the workspace patterns name, project-relative, sorted. Patterns are
/// matched with `*` inside one path component; a `!` pattern excludes.
fn workspace_dirs(
    root: &Path,
    patterns: &[String],
    map: &mut CodeMap,
) -> Result<Vec<String>, String> {
    let clean = |p: &str| p.trim_start_matches("./").trim_end_matches('/').to_string();
    let (excluded, included): (Vec<String>, Vec<String>) = patterns
        .iter()
        .map(|p| p.trim().to_string())
        .partition(|p| p.starts_with('!'));
    let set = |list: Vec<String>| {
        let mut builder = globset::GlobSetBuilder::new();
        for pattern in list {
            let glob = globset::GlobBuilder::new(&clean(pattern.trim_start_matches('!')))
                .literal_separator(true)
                .build()
                .map_err(|e| format!("the workspace pattern {pattern} could not be read ({e})."))?;
            builder.add(glob);
        }
        builder
            .build()
            .map_err(|e| format!("the workspace patterns could not be read ({e})."))
    };
    let includes = set(included.clone())?;
    let excludes = set(excluded)?;

    let mut found = BTreeSet::new();
    let mut walked = 0;
    for pattern in included {
        let pattern = clean(&pattern);
        let literal: Vec<&str> = pattern
            .split('/')
            .take_while(|c| !c.contains(['*', '?', '[', '{']))
            .collect();
        let depth = if pattern.contains("**") {
            usize::MAX
        } else {
            pattern.split('/').count()
        };
        // The walk below never enters a link, but the literal prefix is joined whole: `..`
        // or a linked directory partway along it is resolved here and refused by name.
        let Ok(start) = root.join(literal.join("/")).canonicalize() else {
            continue;
        };
        if !crate::commands::contained_by(&start, root, None) {
            map.outside.push(format!("{pattern} ({})", start.display()));
            continue;
        }
        let mut queue = vec![(literal.join("/"), literal.len())];
        while let Some((dir, level)) = queue.pop() {
            let path = root.join(&dir);
            match path.symlink_metadata() {
                Ok(meta) if meta.file_type().is_symlink() => {
                    if includes.is_match(&dir) {
                        map.notes
                            .push(format!("{dir} is a symbolic link and was not followed."));
                    }
                    continue;
                }
                Ok(meta) if meta.is_dir() => {}
                _ => continue,
            }
            walked += 1;
            if walked > MAX_WALK_DIRS {
                map.truncated = Some(format!(
                    "Stopped after {MAX_WALK_DIRS} directories looking for workspace packages; \
                     the rest are not drawn."
                ));
                return Ok(found.into_iter().collect());
            }
            if !dir.is_empty()
                && includes.is_match(&dir)
                && !excludes.is_match(&dir)
                && path.join("package.json").exists()
            {
                found.insert(dir.clone());
            }
            if level >= depth {
                continue;
            }
            let Ok(entries) = std::fs::read_dir(&path) else {
                continue;
            };
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                // pnpm: "A `*` never matches a name beginning with a dot". node_modules is
                // where a workspace's own packages are linked, not where they live.
                if name.starts_with('.') || name == "node_modules" {
                    continue;
                }
                queue.push((join_rel(&dir, &name), level + 1));
            }
        }
    }
    Ok(found.into_iter().collect())
}

/// Follow one `tsconfig.json`'s `references`, depth first, drawing an edge per reference
/// between the nodes whose directories hold the two files.
fn follow_references(
    root: &Path,
    config: &str,
    depth: usize,
    stack: &mut Vec<String>,
    visited: &mut BTreeSet<String>,
    map: &mut CodeMap,
    edges: &mut BTreeMap<(String, String, EdgeKind), String>,
) {
    if !visited.insert(config.to_string()) {
        return;
    }
    let Some(value) = manifest(root, config, true, &mut map.notes) else {
        return;
    };
    let Some(references) = value["references"].as_array() else {
        return;
    };
    stack.push(config.to_string());
    let here = parent_rel(config);
    for reference in references {
        let Some(named) = reference["path"].as_str() else {
            continue;
        };
        let mut target = root.join(&here).join(named);
        if target.is_dir() {
            target.push("tsconfig.json");
        }
        let Ok(real) = target.canonicalize() else {
            map.notes
                .push(format!("{config} references {named}, which is not there."));
            continue;
        };
        // The confinement `fs_read_text` uses: resolved first, so `..` and a link out of
        // the tree are one case. Outside is named and never opened.
        if !crate::commands::contained_by(&real, root, None) {
            map.outside.push(real.display().to_string());
            continue;
        }
        let Some(target) = relative(&real, root) else {
            continue;
        };
        let from = node_for(map, &here);
        let to = node_for(map, &parent_rel(&target));
        if from != to {
            edges
                .entry((from, to, EdgeKind::References))
                .or_insert_with(|| "references (tsc --build)".to_string());
        }
        if stack.contains(&target) {
            map.notes.push(format!(
                "tsconfig references form a cycle at {target}; Tervin followed each file once."
            ));
        } else if depth + 1 >= MAX_REFERENCE_DEPTH {
            map.truncated = Some(format!(
                "Stopped following tsconfig references {MAX_REFERENCE_DEPTH} deep, at {target}."
            ));
        } else {
            follow_references(root, &target, depth + 1, stack, visited, map, edges);
        }
    }
    stack.pop();
}

/// The node whose directory is `dir`, or a new TypeScript-project node for it.
fn node_for(map: &mut CodeMap, dir: &str) -> String {
    let id = node_id(dir);
    if !map.nodes.iter().any(|n| n.id == id) {
        map.nodes.push(CodeNode {
            id: id.clone(),
            name: if dir.is_empty() {
                "tsconfig.json".to_string()
            } else {
                dir.to_string()
            },
            dir: dir.to_string(),
            kind: NodeKind::Tsproject,
            external_dependencies: 0,
            dev_dependencies: Vec::new(),
        });
    }
    id
}

/// A JSON manifest under the root, or `None`: absent says nothing, and a file refused
/// (a symbolic link, over the bound, not JSON) is named in `notes`.
fn manifest(
    root: &Path,
    rel: &str,
    jsonc: bool,
    notes: &mut Vec<String>,
) -> Option<serde_json::Value> {
    let bytes = bounded_file(root, rel, notes)?;
    let text = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(_) => {
            notes.push(format!("{rel} is not UTF-8 text and was not read."));
            return None;
        }
    };
    let text = if jsonc {
        match jsonc_to_json(&text) {
            Ok(text) => text,
            Err(e) => {
                notes.push(format!("{rel} could not be read ({e})."));
                return None;
            }
        }
    } else {
        text
    };
    match serde_json::from_str(&text) {
        Ok(value) => Some(value),
        Err(e) => {
            notes.push(format!("{rel} could not be read as JSON ({e})."));
            None
        }
    }
}

/// A file under the root, checked before it is opened and bounded while it is read.
fn bounded_file(root: &Path, rel: &str, notes: &mut Vec<String>) -> Option<Vec<u8>> {
    use block_engine::workspace_dir::MAX_MEMBER_BYTES;
    let path = root.join(rel);
    let meta = path.symlink_metadata().ok()?;
    if meta.file_type().is_symlink() {
        notes.push(format!("{rel} is a symbolic link and was not read."));
        return None;
    }
    if !meta.is_file() {
        return None;
    }
    if meta.len() > MAX_MEMBER_BYTES {
        notes.push(format!(
            "{rel} is {} bytes, over the {} KiB a manifest may be, and was not read.",
            meta.len(),
            MAX_MEMBER_BYTES / 1024
        ));
        return None;
    }
    match read_bounded(&path, MAX_MEMBER_BYTES) {
        Ok(bytes) => Some(bytes),
        Err(said) => {
            notes.push(said);
            None
        }
    }
}

/// Read a file through `take(max + 1)`: a byte past `max` refuses it by name, so a file
/// that grew after its size was checked is refused by the read rather than returned cut.
pub fn read_bounded(path: &Path, max: u64) -> Result<Vec<u8>, String> {
    let unreadable = |e: std::io::Error| format!("{} could not be read ({e}).", path.display());
    let file = std::fs::File::open(path).map_err(unreadable)?;
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(
        &mut std::io::Read::take(file, max.saturating_add(1)),
        &mut bytes,
    )
    .map_err(unreadable)?;
    if bytes.len() as u64 > max {
        return Err(format!(
            "{} is larger than {max} bytes; Tervin stopped reading it.",
            path.display()
        ));
    }
    Ok(bytes)
}

/// JSON with comments and trailing commas, as `tsc` accepts it, to JSON. Strings are
/// tracked, so `"@/*"` and `"http://x"` are text; an unterminated `/*` is refused.
fn jsonc_to_json(text: &str) -> Result<String, String> {
    let without_comments = outside_strings(text, |rest, out| {
        if rest.starts_with("//") {
            Ok(rest.find('\n').unwrap_or(rest.len()))
        } else if let Some(body) = rest.strip_prefix("/*") {
            let end = body.find("*/").ok_or("an unterminated /* comment")?;
            out.push(' ');
            Ok(end + 4)
        } else {
            Ok(0)
        }
    })?;
    outside_strings(&without_comments, |rest, _| {
        let after = rest[1..].trim_start();
        Ok(usize::from(
            rest.starts_with(',') && (after.starts_with('}') || after.starts_with(']')),
        ))
    })
}

/// Copy `text`, handing every position outside a string to `skip`, which answers how many
/// bytes to drop there (`0` keeps the character).
fn outside_strings(
    text: &str,
    mut skip: impl FnMut(&str, &mut String) -> Result<usize, String>,
) -> Result<String, String> {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.char_indices().peekable();
    while let Some((at, c)) = chars.next() {
        if c == '"' {
            out.push(c);
            while let Some((_, d)) = chars.next() {
                out.push(d);
                match d {
                    '\\' => {
                        if let Some((_, escaped)) = chars.next() {
                            out.push(escaped);
                        }
                    }
                    '"' => break,
                    _ => {}
                }
            }
            continue;
        }
        let drop = skip(&text[at..], &mut out)?;
        if drop == 0 {
            out.push(c);
            continue;
        }
        while chars.peek().is_some_and(|(next, _)| *next < at + drop) {
            chars.next();
        }
    }
    Ok(out)
}

/// A node's id: its project-relative directory, and `.` for the root, so no id is empty.
fn node_id(dir: &str) -> String {
    if dir.is_empty() {
        ".".to_string()
    } else {
        dir.to_string()
    }
}

fn join_rel(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_string()
    } else {
        format!("{dir}/{name}")
    }
}

fn parent_rel(rel: &str) -> String {
    rel.rsplit_once('/')
        .map_or(String::new(), |(dir, _)| dir.to_string())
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
    fn a_file_that_grew_past_its_bound_after_the_check_is_refused_by_the_read() {
        // No metadata check before it: the read itself is what has to refuse.
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("package.json");
        std::fs::write(&path, vec![b'x'; 100]).expect("write");
        let said = super::read_bounded(&path, 50).expect_err("past the bound");
        assert!(
            said.contains("package.json") && said.contains("50"),
            "{said}"
        );
    }

    #[test]
    fn a_file_within_the_bound_is_read_whole() {
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("package.json");
        std::fs::write(&path, vec![b'x'; 50]).expect("write");
        assert_eq!(
            super::read_bounded(&path, 50).expect("within"),
            vec![b'x'; 50]
        );
    }

    fn jsonc(text: &str) -> serde_json::Value {
        serde_json::from_str(&super::jsonc_to_json(text).expect("jsonc")).expect("json")
    }

    #[test]
    fn a_comment_marker_inside_a_string_is_text() {
        let value = jsonc(
            "// head\n{ \"paths\": { \"@/*\": [\"./src/*\"] }, \"url\": \"http://x\", \"q\": \"a\\\"//b\" } /* tail */",
        );
        assert_eq!(value["paths"]["@/*"][0], "./src/*");
        assert_eq!(value["url"], "http://x");
        assert_eq!(value["q"], "a\"//b");
    }

    #[test]
    fn a_trailing_comma_before_a_closing_brace_or_bracket_is_dropped() {
        let value = jsonc("{ \"a\": [1, 2,], \"b\": { \"c\": 3, }, }");
        assert_eq!(value["a"][1], 2);
        assert_eq!(value["b"]["c"], 3);
        // A comma inside a string is text.
        assert_eq!(jsonc("{ \"a\": \",]\" }")["a"], ",]");
    }

    #[test]
    fn an_unterminated_comment_is_refused() {
        assert!(super::jsonc_to_json("{ \"a\": 1 } /* open").is_err());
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
