//! The code map's host reader (spec 053), driven against real files: a real cargo
//! workspace in a temporary directory read by the real `cargo`, real manifest files, and
//! a real graph file graphify wrote.
//!
//! A test that needs `cargo` returns early, saying so, when `binaries::locate` finds none:
//! a contributor without a toolchain should not see a red suite. That lookup may start the
//! login-shell probe in this process, which is why the test that asserts no probe ran is a
//! binary of its own (T026), not one of these.
//!
//! **The graph-file fixture** (`tests/fixtures/graphify/`, T001) is graphify 0.9.108's own
//! output (`~/.local/bin/graphify`, the `graphifyy` package), written on 2026-11-16 in a new
//! empty directory holding `a/x.ts` (imports `y` from `../b/y`), `b/y.ts` (imports
//! `useState` from `react`) and a `package.json` declaring `react`, committed once with git
//! and then, under `env -i HOME=<that directory> PATH=/usr/bin:/bin` so no key for any
//! model was in reach:
//!
//! ```text
//! graphify update . --no-cluster
//! graphify cluster-only . --no-viz --no-label
//! ```
//!
//! `graph.json` and `.graphify_root` are copied unedited. That `.graphify_root` is `.`, the
//! relative form this version writes from `update`; the full pipeline writes an absolute
//! root, and `a_graph_built_for_another_root_is_refused_by_name` writes that form itself.
//! graphify wrote no `INFERRED` link and no `external` node for this project, so the tests
//! that need them build a second graph from this one in [`hand_edited_graph`], where the two
//! hand edits are named; nothing hand-edited is committed.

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
fn this_repository_reads_as_the_twelve_crates_the_architecture_document_draws() {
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
            "tervin-connect",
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
        ("tervin-app", "tervin-connect"),
        ("tervin-app", "tervin-core"),
        ("tervin-app", "tervin-work"),
        ("tervin-connect", "tervin-core"),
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

// ---------------------------------------------------------------- the node arm (T013)

fn read_node(root: &Path) -> CodeMap {
    code_map::read(code_map::CodeMapSource::Node, root).expect("a map")
}

fn notes(map: &CodeMap) -> String {
    map.notes.join("\n")
}

#[test]
fn an_npm_workspace_glob_finds_the_directories_that_hold_a_package_json_and_no_others() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    write(&root.join("packages/b/package.json"), r#"{ "name": "b" }"#);
    write(&root.join("packages/c/README.md"), "not a package\n");
    let map = read_node(root);
    assert_eq!(names(&map), ["a", "b"]);
    assert_eq!(node(&map, "a").dir, "packages/a");
    assert_eq!(node(&map, "a").kind, code_map::NodeKind::Package);
    assert_eq!(
        map.cannot_tell,
        "package.json knows declared dependencies, not imports; tsconfig references are build order, not imports"
    );
}

#[test]
fn a_pnpm_exclusion_removes_the_directory_it_names_and_the_root_is_always_a_member() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(&root.join("package.json"), r#"{ "name": "root" }"#);
    write(
        &root.join("pnpm-workspace.yaml"),
        "packages:\n  - 'packages/*'\n  - '!packages/legacy'\n",
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    write(
        &root.join("packages/legacy/package.json"),
        r#"{ "name": "legacy" }"#,
    );
    let map = read_node(root);
    assert_eq!(names(&map), ["root", "a"]);
}

#[test]
fn a_star_does_not_match_a_directory_whose_name_begins_with_a_dot() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    write(
        &root.join("packages/.cache/package.json"),
        r#"{ "name": "cache" }"#,
    );
    assert_eq!(names(&read_node(root)), ["a"]);
}

#[test]
fn a_declared_dependency_on_a_workspace_name_is_an_edge_labelled_with_its_range() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(
        &root.join("packages/web/package.json"),
        r#"{ "name": "web", "dependencies": { "ui": "workspace:*", "react": "^19.0.0" } }"#,
    );
    write(
        &root.join("packages/ui/package.json"),
        r#"{ "name": "ui" }"#,
    );
    let map = read_node(root);
    assert_eq!(
        edges(&map),
        [("web".to_string(), "ui".to_string(), EdgeKind::Declares)]
    );
    assert_eq!(map.edges[0].label, "declares ui workspace:*");
    assert_eq!(
        node(&map, "web").external_dependencies,
        1,
        "react is counted, not drawn"
    );
}

#[test]
fn a_tsconfig_reference_is_an_edge_and_comments_and_a_slash_star_in_a_string_do_not_break_the_read()
{
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(
        &root.join("packages/web/package.json"),
        r#"{ "name": "web" }"#,
    );
    write(
        &root.join("packages/ui/package.json"),
        r#"{ "name": "ui" }"#,
    );
    // This repository's own files, verbatim: the root one has `"@/*"` in a string, and
    // the end-to-end one opens with eight `//` lines that `tsc` accepts.
    let copy = |from: &str, to: &str| {
        let text = std::fs::read_to_string(repo.join(from)).expect("this repository's file");
        write(&root.join(to), &text);
    };
    copy("tsconfig.json", "tsconfig.json");
    copy("tests/e2e/tsconfig.json", "packages/ui/tsconfig.json");
    write(
        &root.join("packages/web/tsconfig.json"),
        "// web's build reads ui's output\n{\n  \"compilerOptions\": { \"paths\": { \"@/*\": [\"./src/*\"] } }, /* then */\n  \"references\": [{ \"path\": \"../ui\" },],\n}\n",
    );
    let map = read_node(root);
    assert_eq!(
        edges(&map),
        [("web".to_string(), "ui".to_string(), EdgeKind::References)]
    );
    assert_eq!(map.edges[0].label, "references (tsc --build)");
}

#[test]
fn extends_is_not_an_edge() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(
        &root.join("packages/web/package.json"),
        r#"{ "name": "web" }"#,
    );
    write(
        &root.join("packages/web/tsconfig.json"),
        r#"{ "extends": "../base/tsconfig.json" }"#,
    );
    write(
        &root.join("packages/base/tsconfig.json"),
        r#"{ "compilerOptions": {} }"#,
    );
    let map = read_node(root);
    assert_eq!(names(&map), ["web"]);
    assert!(map.edges.is_empty(), "{:?}", map.edges);
}

#[test]
fn a_reference_outside_the_project_is_named_and_not_read() {
    let parent = tempfile::tempdir().expect("temp dir");
    let root = parent.path().join("project");
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(
        &root.join("packages/web/package.json"),
        r#"{ "name": "web" }"#,
    );
    write(
        &root.join("packages/web/tsconfig.json"),
        r#"{ "references": [{ "path": "../../../elsewhere" }] }"#,
    );
    // Not JSON: a read of it would fail the map, which is how this test sees no read.
    write(
        &parent.path().join("elsewhere/tsconfig.json"),
        "not json at all",
    );
    let map = read_node(&root);
    assert!(map.edges.is_empty(), "{:?}", map.edges);
    assert!(
        map.outside.iter().any(|p| p.contains("elsewhere")),
        "named as outside: {:?}",
        map.outside
    );
}

#[test]
fn a_reference_cycle_stops_and_says_where() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    write(&root.join("packages/b/package.json"), r#"{ "name": "b" }"#);
    write(
        &root.join("packages/a/tsconfig.json"),
        r#"{ "references": [{ "path": "../b" }] }"#,
    );
    write(
        &root.join("packages/b/tsconfig.json"),
        r#"{ "references": [{ "path": "../a" }] }"#,
    );
    let map = read_node(root);
    assert_eq!(
        edges(&map),
        [
            ("a".to_string(), "b".to_string(), EdgeKind::References),
            ("b".to_string(), "a".to_string(), EdgeKind::References),
        ]
    );
    let said = notes(&map);
    assert!(
        said.contains("cycle") && said.contains("packages/a/tsconfig.json"),
        "{said}"
    );
}

#[test]
fn a_symlinked_workspace_directory_is_not_followed() {
    let dir = tempfile::tempdir().expect("temp dir");
    let elsewhere = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    write(
        &elsewhere.path().join("package.json"),
        r#"{ "name": "elsewhere" }"#,
    );
    std::os::unix::fs::symlink(elsewhere.path(), root.join("packages/link")).expect("symlink");
    let map = read_node(root);
    assert_eq!(names(&map), ["a"]);
    assert!(notes(&map).contains("packages/link"), "{}", notes(&map));
}

#[test]
fn a_manifest_over_the_bound_is_named_without_being_read() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    let long = "x".repeat(300 * 1024);
    write(
        &root.join("packages/big/package.json"),
        &format!(r#"{{ "name": "big", "description": "{long}" }}"#),
    );
    let map = read_node(root);
    assert_eq!(names(&map), ["a"]);
    assert!(
        notes(&map).contains("packages/big/package.json"),
        "{}",
        notes(&map)
    );
}

#[test]
fn a_yarn_object_form_is_named_as_a_form_tervin_does_not_read() {
    let dir = tempfile::tempdir().expect("temp dir");
    let root = dir.path();
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": { "packages": ["packages/*"] } }"#,
    );
    write(&root.join("packages/a/package.json"), r#"{ "name": "a" }"#);
    let map = read_node(root);
    assert_eq!(names(&map), ["root"]);
    assert!(
        notes(&map).contains("a form Tervin does not read"),
        "{}",
        notes(&map)
    );
}

#[test]
fn this_repository_reads_as_one_typescript_package_and_says_why() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let map = read_node(&root.canonicalize().expect("the repository root"));
    assert_eq!(names(&map), ["tervin"]);
    assert!(map.edges.is_empty(), "{:?}", map.edges);
    assert!(
        notes(&map).contains("declares no workspaces"),
        "{}",
        notes(&map)
    );
}

#[test]
fn a_workspace_pattern_that_leaves_the_project_is_named_and_not_walked() {
    let parent = tempfile::tempdir().expect("temp dir");
    let root = parent.path().join("project");
    write(
        &root.join("package.json"),
        r#"{ "name": "root", "workspaces": ["../neighbour/*", "linked/inner/*"] }"#,
    );
    write(
        &parent.path().join("neighbour/x/package.json"),
        r#"{ "name": "x" }"#,
    );
    // A directory link partway along a pattern's literal prefix.
    write(
        &parent.path().join("away/inner/y/package.json"),
        r#"{ "name": "y" }"#,
    );
    std::os::unix::fs::symlink(parent.path().join("away"), root.join("linked")).expect("symlink");
    let map = read_node(&root);
    assert!(map.nodes.is_empty(), "{:?}", names(&map));
    assert!(
        map.outside.iter().any(|p| p.contains("neighbour")),
        "{:?}",
        map.outside
    );
    assert!(
        map.outside.iter().any(|p| p.contains("linked/inner")),
        "{:?}",
        map.outside
    );
}

// ---------------------------------------------------------------- the graph-file arm (T015)

const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/graphify");

/// A project whose `graphify-out/` holds `graph`, with graphify's own `.graphify_root`.
fn graph_project(graph: &str) -> tempfile::TempDir {
    let dir = tempfile::tempdir().expect("temp dir");
    write(&dir.path().join("graphify-out/graph.json"), graph);
    let root_marker = std::fs::read_to_string(Path::new(FIXTURE).join(".graphify_root"))
        .expect("the fixture's root marker");
    write(
        &dir.path().join("graphify-out/.graphify_root"),
        &root_marker,
    );
    dir
}

fn fixture_graph() -> String {
    std::fs::read_to_string(Path::new(FIXTURE).join("graph.json")).expect("the fixture")
}

/// The fixture with two hand edits, because graphify wrote neither for this project: an
/// `external` node with an empty `source_file` (the shape the real 20 MB file has 348 of,
/// `research.md` R4) and a link from `a/x.ts` to it; and one link marked `INFERRED`, from
/// `b/y.ts`'s `y()` to `a/x.ts`'s `x()`.
fn hand_edited_graph() -> String {
    let mut graph: serde_json::Value = serde_json::from_str(&fixture_graph()).expect("json");
    graph["nodes"].as_array_mut().expect("nodes").push(serde_json::json!({
        "id": "ref_lodash", "label": "lodash", "source_file": "", "external": true, "type": "external"
    }));
    let links = graph["links"].as_array_mut().expect("links");
    links.push(serde_json::json!({
        "source": "a_x", "target": "ref_lodash", "relation": "imports_from", "confidence": "EXTRACTED"
    }));
    links.push(serde_json::json!({
        "source": "b_y_y", "target": "a_x_x", "relation": "calls", "confidence": "INFERRED"
    }));
    graph.to_string()
}

fn read_graph(root: &Path) -> CodeMap {
    code_map::read(code_map::CodeMapSource::GraphFile, root).expect("a map")
}

fn pairs(map: &CodeMap) -> Vec<(String, String, BTreeMap<String, u64>)> {
    map.file_pairs
        .iter()
        .map(|p| (p.from.clone(), p.to.clone(), p.relations.clone()))
        .collect()
}

#[test]
fn a_graphify_file_is_read_as_file_pairs_with_their_relations_and_confidence() {
    let project = graph_project(&fixture_graph());
    let map = read_graph(project.path());
    assert_eq!(
        pairs(&map),
        [(
            "a/x.ts".to_string(),
            "b/y.ts".to_string(),
            BTreeMap::from([
                ("calls".to_string(), 1),
                ("imports".to_string(), 1),
                ("imports_from".to_string(), 1),
            ])
        )],
        "only EXTRACTED links between two repository files are pairs"
    );
    assert!(
        map.nodes.is_empty() && map.edges.is_empty(),
        "the window rolls pairs up"
    );
    assert!(
        map.cannot_tell
            .starts_with("graphify's picture as of 2dc3e80"),
        "{}",
        map.cannot_tell
    );
}

#[test]
fn a_link_inside_one_file_is_no_pair() {
    let project = graph_project(&fixture_graph());
    let map = read_graph(project.path());
    // `a/x.ts` contains `x()`: a link the fixture has, inside one file.
    assert!(
        map.file_pairs.iter().all(|p| p.from != p.to),
        "{:?}",
        pairs(&map)
    );
}

#[test]
fn an_external_node_places_nothing() {
    let project = graph_project(&hand_edited_graph());
    let map = read_graph(project.path());
    assert!(
        map.file_pairs
            .iter()
            .all(|p| !p.to.is_empty() && !p.from.is_empty()),
        "{:?}",
        pairs(&map)
    );
    assert_eq!(
        map.not_drawn.get("links with an end in no repository file"),
        Some(&1)
    );
}

#[test]
fn a_link_to_a_manifest_is_counted_as_a_declared_package_and_is_no_pair() {
    let project = graph_project(&fixture_graph());
    let map = read_graph(project.path());
    // `b/y.ts` imports from `react`, which graphify placed in package.json.
    assert!(
        map.file_pairs.iter().all(|p| p.to != "package.json"),
        "{:?}",
        pairs(&map)
    );
    assert_eq!(
        map.not_drawn.get("imports a declared third-party package"),
        Some(&1)
    );
}

#[test]
fn an_inferred_link_is_counted_and_never_a_pair() {
    let project = graph_project(&hand_edited_graph());
    let map = read_graph(project.path());
    assert!(
        !map.file_pairs
            .iter()
            .any(|p| p.from == "b/y.ts" && p.to == "a/x.ts"),
        "{:?}",
        pairs(&map)
    );
    assert_eq!(
        map.not_drawn.get("links graphify marked INFERRED"),
        Some(&1)
    );
}

#[test]
fn the_answer_carries_graphifys_version_its_commit_and_the_files_time_and_no_head() {
    let project = graph_project(&fixture_graph());
    let map = read_graph(project.path());
    assert_eq!(map.origin.file.as_deref(), Some("graphify-out/graph.json"));
    assert_eq!(map.origin.version.as_deref(), Some("0.9.108"));
    assert_eq!(
        map.origin.built_at_commit.as_deref(),
        Some("2dc3e807b896c907c36a557671f006b624287a06")
    );
    assert!(map.origin.modified_at.is_some());
    // HEAD is the window's last observation, never this read's: no git is asked.
    let answer = serde_json::to_string(&map).expect("serialise");
    assert!(!answer.to_lowercase().contains("head"), "{answer}");
}

#[test]
fn a_graphify_out_without_a_graph_file_is_said_by_the_read() {
    let dir = tempfile::tempdir().expect("temp dir");
    std::fs::create_dir_all(dir.path().join("graphify-out")).expect("mkdir");
    let said = code_map::read(code_map::CodeMapSource::GraphFile, dir.path())
        .expect_err("no file, no map");
    assert_eq!(said, "graphify-out/graph.json is not there.");
}

#[test]
fn a_graph_built_for_another_root_is_refused_by_name() {
    let project = graph_project(&fixture_graph());
    write(
        &project.path().join("graphify-out/.graphify_root"),
        "/Users/someone/Projects/tervin",
    );
    let said = code_map::read(code_map::CodeMapSource::GraphFile, project.path())
        .expect_err("another project's graph");
    assert_eq!(
        said,
        "This graph describes /Users/someone/Projects/tervin, not this project."
    );

    // graphify's absolute form, naming this project, is accepted.
    write(
        &project.path().join("graphify-out/.graphify_root"),
        &project.path().display().to_string(),
    );
    read_graph(project.path());
}

#[test]
fn a_graph_file_over_the_bound_is_named_without_being_read() {
    // Not JSON: a read of it would be a parse error, which is how this sees no read.
    let project = graph_project(&"x".repeat(4096));
    let said = code_map::read_graph_file(project.path(), 1024).expect_err("over the bound");
    assert_eq!(
        said,
        "graphify-out/graph.json is 4096 bytes, over the 1024 bytes Tervin reads, and was not read."
    );
}

#[test]
fn a_graph_file_without_source_files_or_relations_is_refused_rather_than_half_drawn() {
    let mut graph: serde_json::Value = serde_json::from_str(&fixture_graph()).expect("json");
    for node in graph["nodes"].as_array_mut().expect("nodes") {
        node.as_object_mut().expect("node").remove("source_file");
    }
    let project = graph_project(&graph.to_string());
    let said = code_map::read(code_map::CodeMapSource::GraphFile, project.path())
        .expect_err("no source files");
    assert!(
        said.starts_with("graphify-out/graph.json is not a graph Tervin can read"),
        "{said}"
    );

    let mut graph: serde_json::Value = serde_json::from_str(&fixture_graph()).expect("json");
    for link in graph["links"].as_array_mut().expect("links") {
        link.as_object_mut().expect("link").remove("relation");
    }
    let project = graph_project(&graph.to_string());
    let said = code_map::read(code_map::CodeMapSource::GraphFile, project.path())
        .expect_err("no relations");
    assert!(
        said.starts_with("graphify-out/graph.json is not a graph Tervin can read"),
        "{said}"
    );
}

#[test]
fn no_label_or_source_text_crosses_in_the_answer() {
    let project = graph_project(&hand_edited_graph());
    let answer = serde_json::to_string(&read_graph(project.path())).expect("serialise");
    let graph: serde_json::Value = serde_json::from_str(&hand_edited_graph()).expect("json");
    let paths: Vec<&str> = graph["nodes"]
        .as_array()
        .expect("nodes")
        .iter()
        .filter_map(|n| n["source_file"].as_str())
        .collect();
    for node in graph["nodes"].as_array().expect("nodes") {
        for field in ["label", "norm_label", "community_name"] {
            let Some(text) = node[field].as_str() else {
                continue;
            };
            // A file's label is its own name, which its path carries anyway.
            if paths.iter().any(|p| p.contains(text)) {
                continue;
            }
            assert!(!answer.contains(text), "{field} {text:?} crossed: {answer}");
        }
    }
}

/// Proofmesh's CSV export, as 0.1.0 wrote it for a two-file TypeScript repository (#345):
/// the import it resolved between two files is a pair, and everything else is counted.
#[test]
fn a_proofmesh_export_draws_its_resolved_file_imports_and_counts_the_rest() {
    let project = tempfile::tempdir().expect("temp dir");
    let export = tempfile::tempdir().expect("temp dir");
    std::fs::write(
        export.path().join("metadata.json"),
        r#"{"snapshot":"snap_ee76","commit":"179420110f9a8d413de44cf60cfb7df11895d0b7"}"#,
    )
    .unwrap();
    std::fs::write(
        export.path().join("edges.csv"),
        "id,source,target,type,basis,resolution,reason,path,line,candidate_keys,snapshot,commit\n\
         \"as_1\",\"file:src/b.ts\",\"file:src/a.ts\",\"imports\",\"observed\",\"resolved\",\"\",\"src/b.ts\",\"1\",\"[]\",\"snap_ee76\",\"1794\"\n\
         \"as_2\",\"file:src/b.ts\",\"file:src/a.ts\",\"imports\",\"observed\",\"resolved\",\"\",\"src/b.ts\",\"2\",\"[\"\"a,b\"\"]\",\"snap_ee76\",\"1794\"\n\
         \"as_3\",\"file:src/c.ts\",\"boundary:as_3\",\"imports\",\"\",\"unresolved\",\"unknown_name\",\"src/c.ts\",\"1\",\"[]\",\"snap_ee76\",\"1794\"\n\
         \"as_4\",\"file:../out.ts\",\"file:src/a.ts\",\"imports\",\"observed\",\"resolved\",\"\",\"\",\"1\",\"[]\",\"snap_ee76\",\"1794\"\n\
         \"as_5\",\"symbol:src/b.ts#caller\",\"symbol:src/a.ts#core\",\"calls\",\"observed\",\"resolved\",\"\",\"src/b.ts\",\"2\",\"[]\",\"snap_ee76\",\"1794\"\n",
    )
    .unwrap();
    let map =
        code_map::read_proofmesh_export(project.path(), export.path(), 1 << 20).expect("a map");
    assert_eq!(map.source, code_map::CodeMapSource::Proofmesh);
    assert_eq!(
        map.cannot_tell,
        "Proofmesh snapshot snap_ee76 at 1794201; only the imports it resolved between files are drawn"
    );
    assert_eq!(map.origin.program.as_deref(), Some("proofmesh"));
    assert_eq!(map.file_pairs.len(), 1);
    assert_eq!(
        (
            map.file_pairs[0].from.as_str(),
            map.file_pairs[0].to.as_str()
        ),
        ("src/b.ts", "src/a.ts")
    );
    assert_eq!(map.file_pairs[0].relations["imports"], 2);
    assert_eq!(map.not_drawn["imports Proofmesh did not resolve"], 1);
    assert_eq!(
        map.not_drawn["imports with an end in no repository file"],
        1
    );
    assert_eq!(map.not_drawn["calls links between symbols"], 1);

    // A file name with a line break in it is one field, not a broken record.
    std::fs::write(
        export.path().join("edges.csv"),
        "source,target,type,resolution\n\"file:src/a\nb.ts\",\"file:src/a.ts\",imports,resolved\n",
    )
    .unwrap();
    let map =
        code_map::read_proofmesh_export(project.path(), export.path(), 1 << 20).expect("a map");
    assert_eq!(map.file_pairs[0].from, "src/a\nb.ts");

    // A link out of the export, or a pipe, is not read.
    let outside = export.path().join("outside.csv");
    std::fs::rename(export.path().join("edges.csv"), &outside).unwrap();
    std::os::unix::fs::symlink(&outside, export.path().join("edges.csv")).unwrap();
    assert_eq!(
        code_map::read_proofmesh_export(project.path(), export.path(), 1 << 20).unwrap_err(),
        "Proofmesh's export has no edges.csv Tervin can read."
    );
    std::fs::remove_file(export.path().join("edges.csv")).unwrap();
    assert!(std::process::Command::new("mkfifo")
        .arg(export.path().join("edges.csv"))
        .status()
        .unwrap()
        .success());
    assert!(code_map::read_proofmesh_export(project.path(), export.path(), 1 << 20).is_err());

    std::fs::remove_file(export.path().join("edges.csv")).unwrap();
    std::fs::write(export.path().join("edges.csv"), "a,b\n").unwrap();
    assert!(code_map::read_proofmesh_export(project.path(), export.path(), 1 << 20).is_err());
}
