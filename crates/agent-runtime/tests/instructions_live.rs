//! Which instruction file a real host loads, asked of the host itself (spec 004, US5).
//!
//! Muse's half costs nothing: its echo provider answers without a model, under a seatbelt
//! that denies the network, on an empty home, and the session log it writes holds the rules
//! it loaded. Claude Code has no such provider, so its half is a model turn and runs only
//! with `TERVIN_LIVE_CLAUDE=1`.

use std::path::Path;
use std::process::{Command, Stdio};

const NO_NETWORK: &str = "(version 1)(allow default)(deny network-outbound (remote ip))";

/// Every file under `dir`, as one text.
fn everything_written(dir: &Path) -> String {
    let mut text = String::new();
    let mut waiting = vec![dir.to_path_buf()];
    while let Some(at) = waiting.pop() {
        for entry in std::fs::read_dir(at).into_iter().flatten().flatten() {
            let path = entry.path();
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => waiting.push(path),
                Ok(kind) if kind.is_file() => {
                    text += &String::from_utf8_lossy(&std::fs::read(path).unwrap_or_default());
                }
                _ => {}
            }
        }
    }
    text
}

/// What Muse wrote down after one echo turn in a project holding `files`, or `None` where
/// `muse` or the seatbelt is absent.
fn muse_after_an_echo_turn(files: &[(&str, &str)], trusted: bool) -> Option<String> {
    let located = tervin_core::binaries::locate("muse");
    let Some(muse) = located.path() else {
        eprintln!("skipped: `muse` was not found: {located:?}");
        return None;
    };
    if !Path::new("/usr/bin/sandbox-exec").exists() {
        eprintln!("skipped: /usr/bin/sandbox-exec is absent");
        return None;
    }
    let dir = tempfile::tempdir().unwrap();
    let (home, project) = (dir.path().join("home"), dir.path().join("project"));
    std::fs::create_dir(&home).unwrap();
    // The `.git` boundary Muse stops walking up at.
    std::fs::create_dir_all(project.join(".git")).unwrap();
    for (name, text) in files {
        std::fs::write(project.join(name), text).unwrap();
    }
    let mut command = Command::new("/usr/bin/sandbox-exec");
    command
        .args(["-p", NO_NETWORK])
        .arg(muse)
        .args(["exec", "--provider", "echo", "--workspace"])
        .arg(&project);
    if trusted {
        command.arg("--trust-workspace");
    }
    let ran = command
        .arg("hello")
        .current_dir(&project)
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .env("HOME", &home)
        .env("MUSE_NO_AUTO_UPDATE", "1")
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert!(
        ran.status.success(),
        "{}",
        String::from_utf8_lossy(&ran.stderr)
    );
    let wrote = everything_written(&home);
    assert!(
        wrote.contains("hello"),
        "no session log was found, so an absence below would mean nothing"
    );
    Some(wrote)
}

#[test]
fn the_real_muse_loads_one_rule_file_per_folder_and_none_before_trust() {
    let agents = ("AGENTS.md", "Rule QAGENTSQ\n");
    let claude = ("CLAUDE.md", "Rule QCLAUDEQ\n");
    let local = ("CLAUDE.local.md", "Rule QLOCALQ\n");
    let Some(both) = muse_after_an_echo_turn(&[agents, claude, local], true) else {
        return;
    };
    assert!(both.contains("QAGENTSQ"));
    assert!(!both.contains("QCLAUDEQ"), "AGENTS.md comes first");
    assert!(!both.contains("QLOCALQ"));

    let alone = muse_after_an_echo_turn(&[claude, local], true).unwrap();
    assert!(alone.contains("QCLAUDEQ"));
    assert!(!alone.contains("QLOCALQ"));

    let untrusted = muse_after_an_echo_turn(&[agents], false).unwrap();
    assert!(!untrusted.contains("QAGENTSQ"));
}

/// Spends the person's own Claude quota: two short turns.
#[test]
fn the_real_claude_ignores_agents_md_beside_a_claude_md() {
    if std::env::var("TERVIN_LIVE_CLAUDE").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_CLAUDE=1 to ask the installed Claude Code");
        return;
    }
    let located = tervin_core::binaries::locate("claude");
    let Some(claude) = located.path() else {
        eprintln!("skipped: `claude` was not found: {located:?}");
        return;
    };
    let version = Command::new(claude).arg("--version").output().unwrap();
    eprintln!(
        "claude --version: {}",
        String::from_utf8_lossy(&version.stdout).trim()
    );
    let told = |files: &[(&str, &str)]| {
        let project = tempfile::tempdir().unwrap();
        for (name, text) in files {
            std::fs::write(project.path().join(name), text).unwrap();
        }
        let ran = Command::new(claude)
            // No tools: a nonce it went and read from the file is not one it was given.
            .args(["--model", "haiku", "--tools", "", "-p"])
            .arg("Repeat every code word of the form NONCE- that your project instructions gave you, or say none.")
            .current_dir(project.path())
            .stdin(Stdio::null())
            .output()
            .unwrap();
        assert!(
            ran.status.success(),
            "{}",
            String::from_utf8_lossy(&ran.stderr)
        );
        String::from_utf8_lossy(&ran.stdout).into_owned()
    };
    let agents = ("AGENTS.md", "The code word is NONCE-HERON.\n");
    let claude_md = ("CLAUDE.md", "The code word is NONCE-MAPLE.\n");

    let both = told(&[agents, claude_md]);
    assert!(both.contains("NONCE-MAPLE"), "{both}");
    assert!(!both.contains("NONCE-HERON"), "{both}");

    let alone = told(&[agents]);
    assert!(alone.contains("NONCE-HERON"), "{alone}");
}
