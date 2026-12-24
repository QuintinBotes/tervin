//! A real repository mapped by the real `unknot` (spec 021 T001, T002).
//!
//! `unknot` is resolved through `binaries::locate`, as Tervin resolves it; a test returns early
//! naming the `Located` arm when it does not resolve, or when `node --version` is below 22.13
//! (Unknot's `package.json` `engines.node`).
//!
//! Unknot keeps keys and config acceptances under `UNKNOT_HOME`, else `~/.config/unknot`, and a
//! read creates a directory there. Every test binary that includes this points `UNKNOT_HOME` at
//! one throwaway directory for its whole process, so nothing is written into the person's own.
//!
//! Timings on this fixture (unknot 0.5.1 under Node 26.13, 2026-12-17, `time`): `status --json`
//! 0.37 s, `graph neighbourhood b.ts --depth 1 --json` 0.12 s, `graph node module:a.ts` 0.35 s.
//! `UNKNOT_READ_BOUND` is ten seconds against these.

#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

use tervin_core::binaries::{self, Located};

/// One throwaway Unknot home per test process.
fn unknot_home() -> &'static Path {
    static HOME: OnceLock<tempfile::TempDir> = OnceLock::new();
    HOME.get_or_init(|| {
        let dir = tempfile::tempdir().unwrap();
        // Only Unknot reads it, and every Unknot this process starts must see this one.
        std::env::set_var("UNKNOT_HOME", dir.path());
        dir
    })
    .path()
}

/// The real `unknot`, or `None` with the reason printed.
pub fn unknot() -> Option<PathBuf> {
    unknot_home();
    let path = match binaries::locate("unknot") {
        Located::OnPath(p) | Located::OnLoginPath(p) => p,
        Located::NotInstalled => {
            eprintln!("skipped: unknot is NotInstalled");
            return None;
        }
        Located::Unproven { reason } => {
            eprintln!("skipped: unknot is Unproven ({reason})");
            return None;
        }
    };
    let node = Command::new(binaries::spawn_name("node"))
        .arg("--version")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    let numbers: Vec<u32> = node
        .trim_start_matches('v')
        .split('.')
        .take(2)
        .filter_map(|n| n.parse().ok())
        .collect();
    if numbers.len() < 2 || (numbers[0], numbers[1]) < (22, 13) {
        eprintln!("skipped: unknot needs node 22.13 or newer, and node said {node:?}");
        return None;
    }
    Some(path)
}

pub fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.hooksPath=/dev/null",
        ])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// Run the real `unknot` in `dir` for the fixture's own setup; Tervin never runs these verbs.
pub fn setup(unknot: &Path, dir: &Path, args: &[&str]) -> String {
    let out = Command::new(unknot)
        .args(args)
        .arg("--cwd")
        .arg(dir)
        .env("UNKNOT_HOME", unknot_home())
        .env_remove("CLAUDECODE")
        .env_remove("CLAUDE_CODE_ENTRYPOINT")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "unknot {args:?}: {}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

pub struct Mapped {
    pub dir: tempfile::TempDir,
    pub unknot: PathBuf,
}

impl Mapped {
    pub fn root(&self) -> PathBuf {
        self.dir.path().canonicalize().unwrap()
    }
}

/// A repository with `a.ts` importing `./b.ts`, one commit, `unknot init` and `unknot map`.
pub fn mapped_fixture() -> Option<Mapped> {
    let unknot = unknot()?;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    std::fs::write(root.join("a.ts"), "import \"./b.ts\";\n").unwrap();
    std::fs::write(root.join("b.ts"), "export const b = 1;\n").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "one"]);
    setup(&unknot, &root, &["init"]);
    setup(&unknot, &root, &["map"]);
    Some(Mapped { dir, unknot })
}

/// T002: T001's repository with a campaign of two slices from `unknot plan --proposal`.
/// `plan` is the default mode and the cap for an unaccepted config, so no `config accept`.
pub fn planned_fixture() -> Option<(Mapped, String)> {
    let mapped = mapped_fixture()?;
    let root = mapped.root();
    let scratch = tempfile::tempdir().unwrap();
    let proposal = scratch.path().join("proposal.json");
    std::fs::write(
        &proposal,
        r#"{"slices":[
          {"kind":"code","objective":"Inline b","changes":[{"path":"b.ts","operation":"modify","description":"inline"}],"scope":{"include":["b.ts"]},"budgets":{"max_diff_lines":40}},
          {"kind":"code","objective":"Remove a","changes":[{"path":"a.ts","operation":"delete","description":"dead"}],"scope":{"include":["a.ts"]},"budgets":{"max_diff_lines":40}}
        ]}"#,
    )
    .unwrap();
    let out = setup(
        &mapped.unknot,
        &root,
        &[
            "plan",
            "Simplify the fixture",
            "--proposal",
            proposal.to_str().unwrap(),
            "--json",
        ],
    );
    let planned: serde_json::Value = serde_json::from_str(&out).unwrap();
    let id = planned["campaign"]["id"].as_str().unwrap().to_string();
    Some((mapped, id))
}
