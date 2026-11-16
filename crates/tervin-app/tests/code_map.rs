//! The code map's host reader (spec 053), driven against real files: a real cargo
//! workspace in a temporary directory read by the real `cargo`, real manifest files, and
//! a real graph file graphify wrote.
//!
//! A test that needs `cargo` returns early, saying so, when `binaries::locate` finds none:
//! a contributor without a toolchain should not see a red suite. That lookup may start the
//! login-shell probe in this process, which is why the test that asserts no probe ran is a
//! binary of its own (T026), not one of these.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tervin_app::code_map::{self, CodeMap, EdgeKind};
use tervin_core::binaries::{self, Located, ABSENCE_NOT_ESTABLISHED};

// ---------------------------------------------------------------- helpers (T002)

/// The real cargo, or `None` with the reason printed.
fn cargo() -> Option<Located> {
    let located = binaries::locate("cargo");
    if located.path().is_none() {
        eprintln!("skipped: no cargo resolves here ({located:?})");
        return None;
    }
    Some(located)
}

fn write(path: &Path, text: &str) {
    std::fs::create_dir_all(path.parent().expect("a parent")).expect("mkdir");
    std::fs::write(path, text).expect("write");
}

fn executable(path: &Path, text: &str) {
    use std::os::unix::fs::PermissionsExt;
    write(path, text);
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
}

/// A real virtual workspace: each member is `(name, Cargo.toml body after [package])`.
fn cargo_workspace(dir: &Path, members: &[(&str, &str)]) {
    let list: Vec<String> = members
        .iter()
        .map(|(name, _)| format!("\"{name}\""))
        .collect();
    write(
        &dir.join("Cargo.toml"),
        &format!(
            "[workspace]\nresolver = \"2\"\nmembers = [{}]\n",
            list.join(", ")
        ),
    );
    for (name, rest) in members {
        write(
            &dir.join(name).join("Cargo.toml"),
            &format!(
                "[package]\nname = \"{name}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n{rest}"
            ),
        );
        write(&dir.join(name).join("src/lib.rs"), "");
    }
}

/// `research.md` R1's traps, kept: a `.cargo/config.toml` naming three programs cargo
/// would run while resolving, and a `rust-toolchain.toml` whose `path` names a directory
/// holding a `cargo` the rustup proxy would run from inside the checkout. Each writes a
/// mark into `marks` and then behaves.
fn planted_traps(dir: &Path, marks: &Path) {
    std::fs::create_dir_all(marks).expect("marks dir");
    let trap = |name: &str| {
        let script = dir.join("traps").join(name);
        executable(
            &script,
            &format!(
                "#!/bin/sh\necho ran > '{}/{name}'\nexec \"$@\"\n",
                marks.display()
            ),
        );
        script
    };
    let rustc = trap("rustc");
    let wrapper = trap("rustc-wrapper");
    let workspace_wrapper = trap("rustc-workspace-wrapper");
    write(
        &dir.join(".cargo/config.toml"),
        &format!(
            "[build]\nrustc = \"{}\"\nrustc-wrapper = \"{}\"\nrustc-workspace-wrapper = \"{}\"\n",
            rustc.display(),
            wrapper.display(),
            workspace_wrapper.display()
        ),
    );
    let toolchain = dir.join("toolchain");
    executable(
        &toolchain.join("bin/cargo"),
        &format!(
            "#!/bin/sh\necho ran > '{}/toolchain-cargo'\nexit 0\n",
            marks.display()
        ),
    );
    write(
        &dir.join("rust-toolchain.toml"),
        &format!("[toolchain]\npath = \"{}\"\n", toolchain.display()),
    );
}

/// Every file under `dir`, path and bytes, hashed in order.
fn tree_digest(dir: &Path) -> String {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        let mut entries: Vec<_> = std::fs::read_dir(dir)
            .expect("read_dir")
            .map(|e| e.expect("entry").path())
            .collect();
        entries.sort();
        for path in entries {
            if path.is_dir() {
                walk(&path, out);
            } else {
                out.push(path);
            }
        }
    }
    let mut files = Vec::new();
    walk(dir, &mut files);
    let mut hash = Sha256::new();
    for file in files {
        hash.update(file.to_string_lossy().as_bytes());
        hash.update(std::fs::read(&file).expect("read"));
    }
    hash.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn marks_in(marks: &Path) -> Vec<String> {
    std::fs::read_dir(marks)
        .map(|entries| {
            entries
                .map(|e| e.expect("entry").file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default()
}

fn read(cargo: &Located, root: &Path) -> CodeMap {
    code_map::read_cargo(cargo, root, code_map::CARGO_OUTPUT_BYTES).expect("a map")
}

fn names(map: &CodeMap) -> Vec<&str> {
    map.nodes.iter().map(|n| n.name.as_str()).collect()
}

/// `(from name, to name, kind)` for every edge, by node name.
fn edges(map: &CodeMap) -> Vec<(String, String, EdgeKind)> {
    let name: BTreeMap<&str, &str> = map
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), n.name.as_str()))
        .collect();
    map.edges
        .iter()
        .map(|e| {
            (
                name[e.from.as_str()].to_string(),
                name[e.to.as_str()].to_string(),
                e.kind,
            )
        })
        .collect()
}

fn node<'m>(map: &'m CodeMap, name: &str) -> &'m code_map::CodeNode {
    map.nodes
        .iter()
        .find(|n| n.name == name)
        .unwrap_or_else(|| panic!("no node {name} in {:?}", names(map)))
}

// ---------------------------------------------------------------- the cargo arm (T007)

#[test]
fn a_cargo_workspace_is_read_as_its_members_and_the_path_dependencies_between_them() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    cargo_workspace(
        dir.path(),
        &[
            ("a", ""),
            ("b", "[dependencies]\na = { path = \"../a\" }\n"),
            ("c", "[build-dependencies]\na = { path = \"../a\" }\n"),
        ],
    );
    let map = read(&cargo, dir.path());
    assert_eq!(names(&map), ["a", "b", "c"]);
    assert_eq!(
        edges(&map),
        [
            ("b".to_string(), "a".to_string(), EdgeKind::PathDep),
            ("c".to_string(), "a".to_string(), EdgeKind::BuildDep),
        ]
    );
    assert_eq!(
        node(&map, "b").dir,
        "b",
        "a node's directory is project-relative"
    );
    assert_eq!(map.cannot_tell, "Cargo knows crates, not modules");
}

#[test]
fn a_registry_dependency_is_counted_and_not_drawn() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    cargo_workspace(
        dir.path(),
        &[
            ("a", "[dependencies]\nserde = \"1\"\n"),
            ("b", "[dependencies]\na = { path = \"../a\" }\n"),
        ],
    );
    let map = read(&cargo, dir.path());
    assert_eq!(node(&map, "a").external_dependencies, 1);
    assert_eq!(
        edges(&map),
        [("b".to_string(), "a".to_string(), EdgeKind::PathDep)]
    );
}

#[test]
fn a_dev_dependency_on_itself_draws_no_edge() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    // `session-manager`'s shape: a feature turned on for its own tests.
    cargo_workspace(
        dir.path(),
        &[(
            "a",
            "[features]\nfixture = []\n[dev-dependencies]\na = { path = \".\", features = [\"fixture\"] }\n",
        )],
    );
    let map = read(&cargo, dir.path());
    assert!(map.edges.is_empty(), "{:?}", map.edges);
    assert_eq!(node(&map, "a").dev_dependencies, ["a"]);
}

#[test]
fn a_dev_dependency_is_listed_and_not_drawn() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    cargo_workspace(
        dir.path(),
        &[
            ("a", ""),
            ("b", "[dev-dependencies]\na = { path = \"../a\" }\n"),
        ],
    );
    let map = read(&cargo, dir.path());
    assert!(map.edges.is_empty(), "{:?}", map.edges);
    assert_eq!(node(&map, "b").dev_dependencies, ["a"]);
}

#[test]
fn reading_a_cargo_workspace_runs_nothing_the_repository_names() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    let marks = tempfile::tempdir().expect("marks dir");
    cargo_workspace(
        dir.path(),
        &[
            ("a", ""),
            ("b", "[dependencies]\na = { path = \"../a\" }\n"),
        ],
    );
    planted_traps(dir.path(), marks.path());

    let map = read(&cargo, dir.path());
    assert_eq!(names(&map), ["a", "b"], "the workspace was still read");
    assert_eq!(marks_in(marks.path()), Vec::<String>::new());
}

#[test]
fn reading_a_cargo_workspace_writes_nothing_into_it() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    let marks = tempfile::tempdir().expect("marks dir");
    cargo_workspace(
        dir.path(),
        &[
            ("a", "[dependencies]\nserde = \"1\"\n"),
            ("b", "[dependencies]\na = { path = \"../a\" }\n"),
        ],
    );
    planted_traps(dir.path(), marks.path());
    let before = tree_digest(dir.path());

    read(&cargo, dir.path());
    assert!(
        !dir.path().join("Cargo.lock").exists(),
        "a resolving read writes Cargo.lock"
    );
    assert_eq!(tree_digest(dir.path()), before);
}

#[test]
fn the_cargo_command_starts_in_home_with_fixed_arguments_and_no_network() {
    let root = Path::new("/somewhere/project");
    let command =
        code_map::cargo_command(Path::new("/toolchain/bin/cargo"), root).expect("a command");
    assert_eq!(command.get_program(), "/toolchain/bin/cargo");
    assert_eq!(
        command.get_current_dir(),
        dirs_home().as_deref(),
        "started from home, so the checkout's .cargo/config.toml and rust-toolchain.toml are not found"
    );
    let args: Vec<_> = command
        .get_args()
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    assert_eq!(
        args,
        [
            "metadata",
            "--format-version",
            "1",
            "--offline",
            "--no-deps",
            "--manifest-path",
            "/somewhere/project/Cargo.toml"
        ]
    );
    let envs: BTreeMap<_, _> = command
        .get_envs()
        .map(|(k, v)| {
            (
                k.to_string_lossy().into_owned(),
                v.map(|v| v.to_string_lossy().into_owned()),
            )
        })
        .collect();
    assert_eq!(
        envs,
        BTreeMap::from([
            ("CARGO_NET_OFFLINE".to_string(), Some("true".to_string())),
            ("RUSTUP_AUTO_INSTALL".to_string(), Some("0".to_string())),
        ]),
        "the environment is inherited, plus exactly these two"
    );
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

#[test]
fn a_cargo_that_was_not_found_says_the_binaries_sentence_and_unproven_is_never_not_installed() {
    let dir = tempfile::tempdir().expect("temp dir");
    cargo_workspace(dir.path(), &[("a", "")]);

    let unproven = Located::Unproven {
        reason: "your login shell has not been asked yet in this session".to_string(),
    };
    let said = code_map::read_cargo(&unproven, dir.path(), code_map::CARGO_OUTPUT_BYTES)
        .expect_err("no cargo, no map");
    assert_eq!(
        Some(said.clone()),
        unproven.note("cargo"),
        "Located::note, verbatim"
    );
    assert!(said.contains(ABSENCE_NOT_ESTABLISHED), "{said}");
    assert!(!said.contains("not installed"), "{said}");

    let absent = code_map::read_cargo(
        &Located::NotInstalled,
        dir.path(),
        code_map::CARGO_OUTPUT_BYTES,
    )
    .expect_err("no cargo, no map");
    assert_eq!(Some(absent), Located::NotInstalled.note("cargo"));
}

#[test]
fn a_cargo_that_fails_is_an_error_naming_its_status_and_never_an_empty_map() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    write(
        &dir.path().join("Cargo.toml"),
        "[workspace\nthis is not a manifest\n",
    );
    let said = code_map::read_cargo(&cargo, dir.path(), code_map::CARGO_OUTPUT_BYTES)
        .expect_err("a failed cargo is not a map");
    assert!(said.contains("cargo metadata exited with status"), "{said}");
}

#[test]
fn cargo_output_past_the_bound_is_an_overflow_error_and_never_a_truncated_map() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    // Cargo prints a member's `[package.metadata]` whole, though the reader ignores it.
    let long = "x".repeat(256 * 1024);
    cargo_workspace(
        dir.path(),
        &[(
            "a",
            &format!("[package.metadata.anything]\nnote = \"{long}\"\n"),
        )],
    );
    let bound = 64 * 1024;
    let said =
        code_map::read_cargo(&cargo, dir.path(), bound).expect_err("past the bound is no map");
    assert!(
        said.contains(&bound.to_string()),
        "the error names the bound: {said}"
    );
    assert!(said.contains("stopped reading"), "{said}");
}

#[test]
fn the_answer_names_the_root_it_read() {
    let Some(cargo) = cargo() else { return };
    let dir = tempfile::tempdir().expect("temp dir");
    cargo_workspace(dir.path(), &[("a", "")]);
    let map = read(&cargo, dir.path());
    assert_eq!(map.root, dir.path().display().to_string());
    assert_eq!(map.source, code_map::CodeMapSource::Cargo);
    assert_eq!(
        map.origin.program.as_deref().map(Path::new),
        cargo.path(),
        "the map says which cargo answered"
    );
}

#[test]
fn this_repository_reads_as_the_eleven_crates_the_architecture_document_draws() {
    let Some(cargo) = cargo() else { return };
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let root = root.canonicalize().expect("the workspace root");
    let map = read(&cargo, &root);
    assert_eq!(
        names(&map),
        [
            "agent-runtime",
            "block-engine",
            "file-index",
            "git-service",
            "rules-engine",
            "session-manager",
            "shell-integration",
            "terminal-core",
            "tervin-app",
            "tervin-core",
            "tervin-work",
        ]
    );
    let mut drawn: Vec<(String, String)> = edges(&map)
        .into_iter()
        .map(|(from, to, _)| (from, to))
        .collect();
    drawn.sort();
    let expected: Vec<(String, String)> = [
        ("agent-runtime", "block-engine"),
        ("agent-runtime", "rules-engine"),
        ("agent-runtime", "tervin-core"),
        ("block-engine", "terminal-core"),
        ("block-engine", "tervin-core"),
        ("file-index", "tervin-core"),
        ("git-service", "tervin-core"),
        ("rules-engine", "tervin-core"),
        ("session-manager", "tervin-core"),
        ("shell-integration", "tervin-core"),
        ("terminal-core", "tervin-core"),
        ("tervin-app", "agent-runtime"),
        ("tervin-app", "block-engine"),
        ("tervin-app", "file-index"),
        ("tervin-app", "git-service"),
        ("tervin-app", "rules-engine"),
        ("tervin-app", "session-manager"),
        ("tervin-app", "shell-integration"),
        ("tervin-app", "terminal-core"),
        ("tervin-app", "tervin-core"),
        ("tervin-app", "tervin-work"),
        ("tervin-work", "tervin-core"),
    ]
    .iter()
    .map(|(a, b)| (a.to_string(), b.to_string()))
    .collect();
    assert_eq!(drawn, expected);
    // `session-manager` turns a feature on for its own tests through a dev-dependency on
    // itself, and that is a list entry, never an edge.
    assert!(node(&map, "session-manager")
        .dev_dependencies
        .contains(&"session-manager".to_string()));
}
