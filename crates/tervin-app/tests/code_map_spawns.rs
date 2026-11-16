//! The code map's whole path, executed (spec 053 T026): reading every arm starts no `git`
//! and no login shell, observed rather than read off the source.
//!
//! `only_the_cargo_arm_starts_a_process_and_nothing_here_writes` (T010) scans
//! `code_map.rs`'s own text and cannot see a helper it calls start a process. This test
//! plants a `git` and a `$SHELL` that each write a mark, and a repository whose fsmonitor
//! and clean filter each write one, reads all three arms through the function
//! `code_map_read` calls, and finds no mark and `binaries`' login-PATH cache still cold.
//!
//! **A test binary of its own, with one test**, because the environment it sets and the
//! cache it inspects are its process's: any other test here would share both.
//!
//! **Nothing in this process looks a program up through `binaries`' probing lookups**
//! (`locate`, `which`, `spawn_name`, `search_dirs`), and nothing changes its directory:
//! each starts the login-shell probe on a cold cache and stores the answer, which is the
//! cache this test asserts is cold (review round 2, finding 2). Cargo is the `CARGO`
//! variable `cargo test` sets; git is `resolve_in` over the inherited PATH, which is pure.
//!
//! **The negative control** (not committed, by the task's design): a variant of the cargo
//! arm that calls `binaries::locate("cargo")` and `GitService::status` on the root fails
//! this test on both counts. What it marked is recorded in `specs/053-code-map/tasks.md`
//! under T026.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

use tervin_app::code_map::{self, CodeMapSource};
use tervin_core::binaries;

const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/graphify");

/// Fixed so the fixture's commit reads nothing of the person's identity.
const AUTHOR: &str = "Tervin Test";
const EMAIL: &str = "test@tervin.invalid";

fn write(path: &Path, text: &str) {
    std::fs::create_dir_all(path.parent().expect("a parent")).expect("mkdir");
    std::fs::write(path, text).expect("write");
}

fn executable(path: &Path, text: &str) {
    use std::os::unix::fs::PermissionsExt;
    write(path, text);
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
}

/// A script that writes the mark `name` into `marks` and then runs `rest`.
fn marking(path: &Path, marks: &Path, name: &str, rest: &str) {
    executable(
        path,
        &format!(
            "#!/bin/sh\necho \"$*\" >> '{}/{name}'\n{rest}\n",
            marks.display()
        ),
    );
}

/// The environment every fixture git runs under, and the marking `git` forwards under:
/// nothing of the person's git configuration, templates or repository overrides reaches it
/// (review round 3, finding 2), because it is all there is.
fn git_env(real_git: &Path, home: &Path) -> Vec<(&'static str, OsString)> {
    let mut path = OsString::from(real_git.parent().expect("git's directory"));
    path.push(":/usr/bin:/bin");
    vec![
        ("PATH", path),
        ("HOME", home.into()),
        ("XDG_CONFIG_HOME", home.into()),
        ("GIT_CONFIG_NOSYSTEM", "1".into()),
        ("GIT_CONFIG_GLOBAL", "/dev/null".into()),
        ("GIT_AUTHOR_NAME", AUTHOR.into()),
        ("GIT_AUTHOR_EMAIL", EMAIL.into()),
        ("GIT_COMMITTER_NAME", AUTHOR.into()),
        ("GIT_COMMITTER_EMAIL", EMAIL.into()),
    ]
}

/// The real git, in the isolated environment, in `dir`; it must succeed.
fn git(real_git: &Path, home: &Path, dir: &Path, args: &[&str]) {
    let status = Command::new(real_git)
        .env_clear()
        .envs(git_env(real_git, home))
        .current_dir(dir)
        .args(args)
        .status()
        .expect("the real git starts");
    assert!(status.success(), "fixture git {args:?} failed: {status}");
}

/// `research.md` R1's cargo traps (T002's, repeated because a test binary shares no
/// helpers): three programs `.cargo/config.toml` names and a `rust-toolchain.toml` whose
/// `path` holds a `cargo`, each writing a mark.
fn planted_traps(dir: &Path, marks: &Path) {
    let trap = |name: &str| {
        let script = dir.join("traps").join(name);
        marking(&script, marks, name, "exec \"$@\"");
        script
    };
    let (rustc, wrapper, workspace_wrapper) = (
        trap("rustc"),
        trap("rustc-wrapper"),
        trap("rustc-workspace-wrapper"),
    );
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
    marking(
        &toolchain.join("bin/cargo"),
        marks,
        "toolchain-cargo",
        "exit 0",
    );
    write(
        &dir.join("rust-toolchain.toml"),
        &format!("[toolchain]\npath = \"{}\"\n", toolchain.display()),
    );
}

fn marks_in(marks: &Path) -> Vec<String> {
    let mut found: Vec<String> = std::fs::read_dir(marks)
        .expect("the marks directory")
        .map(|e| e.expect("entry").file_name().to_string_lossy().into_owned())
        .collect();
    found.sort();
    found
}

#[test]
fn reading_every_arm_starts_no_git_and_no_login_shell() {
    // 1. Find the programs without probing, before anything changes the cwd or PATH.
    let Ok(original_cwd) = std::env::current_dir() else {
        eprintln!("skipped: this process's working directory could not be read");
        return;
    };
    let inherited = std::env::var_os("PATH").unwrap_or_default();
    let Some(cargo) = std::env::var_os("CARGO").map(PathBuf::from) else {
        eprintln!("skipped: CARGO is not set; this test is run by `cargo test`");
        return;
    };
    if !cargo.is_absolute() {
        eprintln!("skipped: CARGO is not absolute ({})", cargo.display());
        return;
    }
    let Some(found) = binaries::resolve_in("git", &inherited) else {
        eprintln!("skipped: no git on the inherited PATH");
        return;
    };
    // `resolve_in` answers a relative path for a relative PATH entry (review round 3,
    // finding 4): it is joined to the original cwd at once, and must still be a program.
    let real_git = original_cwd.join(found);
    if binaries::resolve_in(&real_git.display().to_string(), &inherited).is_none() {
        eprintln!("skipped: {} is not an executable file", real_git.display());
        return;
    }

    // 2. The fixture, built with the real git in an isolated environment, before any mark
    //    can be written: no marking script is on any search path yet.
    let temp = tempfile::tempdir().expect("temp dir");
    let home = temp.path().join("home");
    let marks = temp.path().join("marks");
    let scripts = temp.path().join("scripts");
    let project = temp.path().join("project");
    for dir in [&home, &marks, &project] {
        std::fs::create_dir_all(dir).expect("mkdir");
    }
    write(&project.join("tracked.txt"), "one\n");
    write(&project.join(".gitattributes"), "tracked.txt filter=mark\n");
    git(
        &real_git,
        &home,
        &project,
        &["init", "--quiet", "--template="],
    );
    git(
        &real_git,
        &home,
        &project,
        &["add", "tracked.txt", ".gitattributes"],
    );
    git(
        &real_git,
        &home,
        &project,
        &["commit", "--quiet", "-m", "fixture"],
    );
    let fsmonitor = scripts.join("fsmonitor");
    let clean = scripts.join("clean");
    marking(&fsmonitor, &marks, "fsmonitor", "exit 1");
    marking(&clean, &marks, "filter-clean", "exec cat");
    git(
        &real_git,
        &home,
        &project,
        &["config", "core.fsmonitor", &fsmonitor.display().to_string()],
    );
    git(
        &real_git,
        &home,
        &project,
        &["config", "filter.mark.clean", &clean.display().to_string()],
    );
    // The same length, so a status read has to hash it, through the clean filter, to know.
    write(&project.join("tracked.txt"), "two\n");

    write(
        &project.join("Cargo.toml"),
        "[workspace]\nresolver = \"2\"\nmembers = [\"a\"]\n",
    );
    write(
        &project.join("a/Cargo.toml"),
        "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
    );
    write(&project.join("a/src/lib.rs"), "");
    planted_traps(&project, &marks);
    write(
        &project.join("package.json"),
        r#"{ "name": "root", "workspaces": ["packages/*"] }"#,
    );
    write(
        &project.join("packages/web/package.json"),
        r#"{ "name": "web" }"#,
    );
    for name in ["graph.json", ".graphify_root"] {
        let text = std::fs::read_to_string(Path::new(FIXTURE).join(name)).expect("the fixture");
        write(&project.join("graphify-out").join(name), &text);
    }

    // 3. Arm the marks. The marking `git` marks and then forwards to the real one, under
    //    step 2's environment, so the repository's own fsmonitor and filter can mark too.
    let armed = temp.path().join("armed");
    let forward: Vec<String> = git_env(&real_git, &home)
        .into_iter()
        .map(|(key, value)| format!("{key}='{}'", value.to_string_lossy()))
        .collect();
    marking(
        &armed.join("git"),
        &marks,
        "git",
        &format!(
            "exec /usr/bin/env -i {} '{}' \"$@\"",
            forward.join(" "),
            real_git.display()
        ),
    );
    let shell = scripts.join("shell");
    marking(&shell, &marks, "login-shell", "exit 1");
    let mut path = OsString::from(&armed);
    path.push(":");
    path.push(cargo.parent().expect("cargo's directory"));
    std::env::set_var("PATH", &path);
    std::env::set_var("SHELL", &shell);

    // 4. The starting state, immediately before the readers. A failure here is this
    //    test's own setup, never the path.
    assert_eq!(marks_in(&marks), Vec::<String>::new(), "setup marked");
    assert!(
        !binaries::login_path_is_resolved(),
        "setup warmed the login-PATH cache"
    );

    // 5. Every arm, through the function `code_map_read` calls.
    for source in [
        CodeMapSource::Cargo,
        CodeMapSource::Node,
        CodeMapSource::GraphFile,
    ] {
        let answer = code_map::read(source, &project);
        assert!(answer.is_ok(), "{source:?} did not read: {answer:?}");
    }
    assert_eq!(
        marks_in(&marks),
        Vec::<String>::new(),
        "reading the code map started a program it must not"
    );
    assert!(
        !binaries::login_path_is_resolved(),
        "reading the code map asked the login shell"
    );
}
