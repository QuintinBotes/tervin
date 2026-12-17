//! Fixtures for spec 026's tests: a temporary repository, `/bin/sh` stand-ins named `codex` and
//! `muse`, and the real stack checkout when this machine has one.
//!
//! Nothing here reads or writes the person's own configuration: every child is given a
//! temporary `HOME`, `XDG_STATE_HOME` and `CLAUDE_CONFIG_DIR`, so the wrapper's state and its
//! ledger land in the test's directory.

#![allow(dead_code)]

use std::ffi::OsString;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().into()
}

/// A repository named `project` under `dir`, with one commit and a clean tree.
pub fn repository(dir: &Path) -> PathBuf {
    let root = dir.join("project");
    std::fs::create_dir_all(&root).unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    git(&root, &["config", "user.name", "Fixture"]);
    git(&root, &["config", "user.email", "fixture@localhost"]);
    git(&root, &["config", "commit.gpgsign", "false"]);
    std::fs::write(root.join("source.txt"), "base\n").unwrap();
    git(&root, &["add", "source.txt"]);
    git(&root, &["commit", "-q", "-m", "base"]);
    root.canonicalize().unwrap()
}

/// `plugins/stack` of a claude-stack checkout: `TERVIN_STACK_CHECKOUT`, else
/// `~/Projects/claude-stack`. `Err` names why it is absent.
pub fn real_stack() -> Result<PathBuf, String> {
    let checkout = std::env::var_os("TERVIN_STACK_CHECKOUT")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Projects/claude-stack"))
        })
        .ok_or("no HOME and no TERVIN_STACK_CHECKOUT")?;
    let stack = checkout.join("plugins/stack");
    if stack.join("bin/stack-partner").is_file() {
        Ok(stack)
    } else {
        Err(format!(
            "no claude-stack checkout at {}",
            checkout.display()
        ))
    }
}

/// The flags the wrapper probes for in `<agent> exec --help`, read from the checkout's
/// `bin/stack-partner` when present.
pub fn probed_flags(stack: Option<&Path>, agent: &str) -> Vec<String> {
    let name = if agent == "codex" {
        "CODEX_FLAGS"
    } else {
        "MUSE_FLAGS"
    };
    if let Some(text) =
        stack.and_then(|s| std::fs::read_to_string(s.join("bin/stack-partner")).ok())
    {
        if let Some(line) = text.lines().find(|l| l.starts_with(&format!("{name}=("))) {
            return line
                .trim_start_matches(&format!("{name}=("))
                .trim_end_matches(')')
                .split_whitespace()
                .map(String::from)
                .collect();
        }
    }
    let fallback: &[&str] = if agent == "codex" {
        &[
            "--sandbox",
            "--ephemeral",
            "--ignore-user-config",
            "--output-schema",
            "--output-last-message",
            "--json",
            "--cd",
            "--skip-git-repo-check",
        ]
    } else {
        &[
            "--workspace",
            "--worktree",
            "--contributor-mode",
            "--no-foreign-personal-context",
            "--disable-web-tools",
            "--disable-approval",
            "--output-schema",
            "--json",
            "--prompt-file",
            "--max-model-steps",
            "--disable-write",
            "--disable-shell",
        ]
    };
    fallback.iter().map(|s| s.to_string()).collect()
}

/// What a stand-in does when it is run as `<agent> exec ...`.
#[derive(Clone, Default)]
pub struct Behaviour {
    /// Written to the path after `--output-last-message` (Codex), or printed as the last
    /// event (Muse).
    pub last_json: Option<String>,
    /// Lines on stdout, the event stream.
    pub events: Vec<String>,
    /// A shell fragment run in the working directory (`--cd` or `--workspace`) first.
    pub edit: Option<String>,
    pub stderr: Option<String>,
    pub exit: i32,
    /// Sleep this long before answering, in seconds.
    pub sleep: Option<u32>,
}

/// Write `<bin>/<agent>`: `--version` and `exec --help` answer as the wrapper's probe needs;
/// `exec` records its argv to `<record>/argv` and its environment to `<record>/env`, then
/// behaves as told.
pub fn stand_in(bin: &Path, agent: &str, flags: &[String], record: &Path, behaviour: &Behaviour) {
    std::fs::create_dir_all(bin).unwrap();
    std::fs::create_dir_all(record).unwrap();
    let help = flags.join("\n");
    let quote = |s: &str| format!("'{}'", s.replace('\'', "'\\''"));
    let mut script = format!(
        "#!/bin/sh\n\
         if [ \"$1\" = --version ]; then echo '{agent}-stand-in 0.0.0'; exit 0; fi\n\
         if [ \"$1\" = exec ] && [ \"$2\" = --help ]; then printf '%s\\n' {help}; exit 0; fi\n\
         printf '%s\\n' \"$@\" > {argv}\n\
         /usr/bin/env > {env}\n\
         last=''; wd=''; prev=''\n\
         for a in \"$@\"; do\n\
           [ \"$prev\" = --output-last-message ] && last=\"$a\"\n\
           [ \"$prev\" = --cd ] && wd=\"$a\"\n\
           [ \"$prev\" = --workspace ] && wd=\"$a\"\n\
           prev=\"$a\"\n\
         done\n\
         [ -t 0 ] || /bin/cat > /dev/null\n",
        help = quote(&help),
        argv = quote(&record.join("argv").display().to_string()),
        env = quote(&record.join("env").display().to_string()),
    );
    if let Some(seconds) = behaviour.sleep {
        script.push_str(&format!("/bin/sleep {seconds}\n"));
    }
    if let Some(edit) = &behaviour.edit {
        script.push_str(&format!("( cd \"$wd\" && {edit} )\n"));
    }
    for line in &behaviour.events {
        script.push_str(&format!("printf '%s\\n' {}\n", quote(line)));
    }
    if let Some(json) = &behaviour.last_json {
        script.push_str(&format!(
            "if [ -n \"$last\" ]; then printf '%s' {j} > \"$last\"; else printf '%s\\n' {j}; fi\n",
            j = quote(json)
        ));
    }
    if let Some(stderr) = &behaviour.stderr {
        script.push_str(&format!("printf '%s\\n' {} >&2\n", quote(stderr)));
    }
    script.push_str(&format!("exit {}\n", behaviour.exit));
    let path = bin.join(agent);
    std::fs::write(&path, script).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// The environment a child gets in these tests: `PATH` with `bin` first, then the system
/// directories the wrapper needs (`bash`, `git`, `jq`); a temporary `HOME`, `XDG_STATE_HOME`
/// and `CLAUDE_CONFIG_DIR`; and `STACK_PARTNERS` only when given.
pub fn child_env(dir: &Path, bin: &Path, partners: Option<&str>) -> Vec<(OsString, OsString)> {
    let home = dir.join("home");
    std::fs::create_dir_all(&home).unwrap();
    let path = format!(
        "{}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        bin.display()
    );
    let mut env = vec![
        ("PATH".into(), path.into()),
        ("HOME".into(), home.clone().into_os_string()),
        ("XDG_STATE_HOME".into(), home.join("state").into_os_string()),
        (
            "CLAUDE_CONFIG_DIR".into(),
            home.join("claude").into_os_string(),
        ),
        ("GIT_CONFIG_GLOBAL".into(), "/dev/null".into()),
        ("GIT_CONFIG_SYSTEM".into(), "/dev/null".into()),
        ("GIT_AUTHOR_NAME".into(), "Fixture".into()),
        ("GIT_AUTHOR_EMAIL".into(), "fixture@localhost".into()),
        ("GIT_COMMITTER_NAME".into(), "Fixture".into()),
        ("GIT_COMMITTER_EMAIL".into(), "fixture@localhost".into()),
    ];
    if let Some(partners) = partners {
        env.push(("STACK_PARTNERS".into(), partners.into()));
    }
    env
}

/// The environment the stand-in recorded, as `KEY=value` lines.
pub fn recorded_env(record: &Path) -> Vec<String> {
    std::fs::read_to_string(record.join("env"))
        .map(|t| t.lines().map(String::from).collect())
        .unwrap_or_default()
}
