//! The stack per host, and its health as an observation (spec 026 US4).
//!
//! `stack-doctor` and `stack-graph` are the stack's own; what they print is drawn as their
//! report, line by line. Against `/bin/sh` stand-ins, and against the real scripts when a
//! claude-stack checkout is present.

#[path = "support/stack.rs"]
mod support;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use support::{child_env, real_stack, repository};
use tervin_app::stack::{self, Prefix};
use tervin_core::binaries::Located;

/// A fake `plugins/stack` holding `bin/<name>` with `body`.
fn fake_stack(dir: &Path, version: &str, scripts: &[(&str, &str)]) -> PathBuf {
    let stack = dir.join("fake/plugins/stack");
    std::fs::create_dir_all(stack.join("bin")).unwrap();
    std::fs::create_dir_all(stack.join(".claude-plugin")).unwrap();
    std::fs::write(
        stack.join(".claude-plugin/plugin.json"),
        format!(r#"{{"name":"stack","version":"{version}"}}"#),
    )
    .unwrap();
    for (name, body) in scripts {
        let path = stack.join("bin").join(name);
        std::fs::write(&path, body).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    stack
}

const DOCTOR: &str = "#!/bin/sh\n\
echo '== doctor: this machine'\n\
echo 'ok: jq'\n\
echo 'warn: graphify CLI: the session hook cannot keep graphs current'\n\
echo 'MISSING: rtk: run stack-setup'\n\
echo 'info: sandbox off (stack-setup --sandbox turns it on)'\n\
echo 'OVER BUDGET: the stack loads 16000 tokens'\n\
echo 'doctor: something is missing or over budget (above)'\n\
exit 1\n";

#[test]
fn doctor_lines_are_drawn_verbatim_with_their_own_prefix_and_the_observed_exit() {
    let dir = tempfile::tempdir().unwrap();
    let stack = fake_stack(dir.path(), "0.6.3", &[("stack-doctor", DOCTOR)]);
    let env = child_env(dir.path(), &dir.path().join("bin"), None);
    let config = dir.path().join("home/claude");
    let view = stack::doctor(&stack, &config, &env).unwrap();
    assert_eq!(view.exit, Some(1));
    assert_eq!(view.version.as_deref(), Some("0.6.3"));
    let prefixes: Vec<Prefix> = view.lines.iter().map(|l| l.prefix).collect();
    assert_eq!(
        prefixes,
        vec![
            Prefix::Heading,
            Prefix::Ok,
            Prefix::Warn,
            Prefix::Missing,
            Prefix::Info,
            Prefix::OverBudget,
            Prefix::Other,
        ]
    );
    let texts: Vec<&str> = view.lines.iter().map(|l| l.text.as_str()).collect();
    let printed: Vec<&str> = DOCTOR
        .lines()
        .filter_map(|l| l.strip_prefix("echo '").and_then(|l| l.strip_suffix('\'')))
        .collect();
    assert_eq!(texts, printed, "every line verbatim");

    match real_stack() {
        Ok(real) => {
            let view = stack::doctor(&real, &config, &env).unwrap();
            assert!(view.exit.is_some(), "{view:?}");
            assert!(view.lines.iter().any(|l| l.prefix == Prefix::Heading));
            assert!(view.lines.last().unwrap().text.starts_with("doctor: "));
        }
        Err(why) => eprintln!("the real stack-doctor was skipped: {why}"),
    }
}

#[test]
fn the_doctor_is_not_run_until_asked() {
    // Reading the stack's status runs stack-graph and the tools' --version, never the doctor.
    let dir = tempfile::tempdir().unwrap();
    let ran = dir.path().join("doctor-ran");
    let doctor = format!("#!/bin/sh\ntouch '{}'\n", ran.display());
    let stack = fake_stack(
        dir.path(),
        "0.6.3",
        &[
            ("stack-doctor", &doctor),
            ("stack-graph", "#!/bin/sh\necho 'graph: missing'\n"),
        ],
    );
    let root = repository(dir.path());
    let env = child_env(dir.path(), &dir.path().join("bin"), None);
    let _ = stack::status_at(Ok(stack.as_path()), &root, (&env, String::new()), &|_| {
        Located::NotInstalled
    });
    assert!(!ran.exists(), "the doctor ran on a status read");
}

#[test]
fn nothing_in_the_tree_spawns_the_stacks_other_scripts() {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let words = [
        "graphify update",
        "stack-setup",
        "stack-privacy",
        "stack-git-hooks",
        "stack-session",
        "rtk init",
        "stack-eval",
        "stack-goal-issues",
        "stack-spec-issues",
        "stack-spec-lint",
        "stack-retro",
        "stack-memory",
        "stack-tokens",
    ];
    let partner_verbs = [
        "\"accept\"",
        "\"reject\"",
        "\"stats\"",
        "\"route\"",
        "\"--planted\"",
        "\"--retry\"",
    ];
    let mut found = Vec::new();
    for top in ["crates", "ui/src"] {
        walk(&repo.join(top), &mut |path, text| {
            if path.components().any(|c| c.as_os_str() == "tests")
                || path.to_string_lossy().contains(".test.")
            {
                return;
            }
            for word in words {
                // A picker fill names a command for the person to run; nothing here runs it.
                if text.contains(word) && !text.contains("picker fill") {
                    found.push(format!("{}: {word}", path.display()));
                }
            }
            if path.ends_with("partner.rs") {
                for verb in partner_verbs {
                    if text.contains(verb) {
                        found.push(format!("{}: {verb}", path.display()));
                    }
                }
            }
        });
    }
    assert!(found.is_empty(), "{found:#?}");
}

fn walk(dir: &Path, each: &mut dyn FnMut(&Path, &str)) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if path
                .file_name()
                .is_some_and(|n| n == "target" || n == "node_modules")
            {
                continue;
            }
            walk(&path, each);
        } else if path
            .extension()
            .is_some_and(|e| e == "rs" || e == "ts" || e == "tsx")
        {
            if let Ok(text) = std::fs::read_to_string(&path) {
                each(&path, &text);
            }
        }
    }
}

#[test]
fn the_graph_line_is_stack_graphs_own_lines_under_its_name() {
    let dir = tempfile::tempdir().unwrap();
    let root = repository(dir.path());
    let env = child_env(dir.path(), &dir.path().join("bin"), None);
    let fake = fake_stack(
        dir.path(),
        "0.6.3",
        &[("stack-graph", "#!/bin/sh\n[ \"$1\" = status ] || exit 2\necho \"graph: missing\"\necho \"checkout: $(basename \"$2\")\"\n")],
    );
    let graph = stack::graph(&fake, &root, &env);
    assert_eq!(
        graph.lines,
        vec![
            "graph: missing".to_string(),
            "checkout: project".to_string()
        ]
    );
    assert_eq!(graph.note, None);

    match real_stack() {
        Ok(real) => {
            // The real script runs under `node`: the one this test was started with, first,
            // since the fixed PATH may hold another that does not start.
            let mut env = env.clone();
            if let Some(node) = std::env::var_os("PATH")
                .and_then(|p| std::env::split_paths(&p).find(|d| d.join("node").is_file()))
            {
                for (key, value) in env.iter_mut() {
                    if key == "PATH" {
                        let mut joined = node.clone().into_os_string();
                        joined.push(":");
                        joined.push(&*value);
                        *value = joined;
                    }
                }
            }
            let graph = stack::graph(&real, &root, &env);
            assert!(
                graph.lines.iter().any(|l| l.starts_with("graph: ")),
                "{graph:?}"
            );
            assert!(
                graph.lines.iter().any(|l| l.starts_with("use: ")),
                "{graph:?}"
            );
        }
        Err(why) => eprintln!("the real stack-graph was skipped: {why}"),
    }
}

#[test]
fn a_stack_without_stack_graph_names_the_version_that_added_it() {
    let dir = tempfile::tempdir().unwrap();
    let root = repository(dir.path());
    let env = child_env(dir.path(), &dir.path().join("bin"), None);
    let old = fake_stack(dir.path(), "0.5.0", &[]);
    let graph = stack::graph(&old, &root, &env);
    assert!(graph.lines.is_empty());
    assert_eq!(
        graph.note.as_deref(),
        Some("stack 0.5.0 has no stack-graph; it was added in stack 0.6.0")
    );
}

#[test]
fn rtk_and_graphify_rows_keep_unproven_apart_from_not_installed() {
    let unproven = stack::tool_row(
        "rtk",
        &Located::Unproven {
            reason: "the login shell timed out".into(),
        },
        None,
    );
    let absent = stack::tool_row("graphify", &Located::NotInstalled, None);
    assert_eq!(unproven.state, "unproven");
    assert_eq!(absent.state, "not_installed");
    assert_ne!(unproven.note, absent.note);
    assert!(unproven
        .note
        .as_deref()
        .unwrap()
        .contains("cannot tell whether it is installed"));
    let found = stack::tool_row(
        "rtk",
        &Located::OnPath("/opt/homebrew/bin/rtk".into()),
        Some("rtk 1.2.0".into()),
    );
    assert_eq!(found.state, "installed");
    assert_eq!(found.version.as_deref(), Some("rtk 1.2.0"));
}

#[test]
fn a_doctor_stopped_at_its_output_bound_says_so_instead_of_drawing_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let doctor = "#!/bin/sh\nhead -c 400000 /dev/zero | tr '\\0' 'x'\nexit 1\n";
    let stack = fake_stack(dir.path(), "0.6.3", &[("stack-doctor", doctor)]);
    let env = child_env(dir.path(), &dir.path().join("bin"), None);
    let view = stack::doctor(&stack, &dir.path().join("home/claude"), &env).unwrap();
    assert_eq!(view.exit, None);
    assert!(
        view.note.as_deref().is_some_and(|n| n.contains("256 KiB")),
        "{:?}",
        view.note
    );
}

/// Spec 026 T018: the owner's decision is the login shell's value, unchanged, with its source said.
#[test]
fn stack_partners_is_the_login_shells_value_and_its_source_is_named() {
    use tervin_core::binaries::LoginVar;
    let own = |value: &str| vec![("STACK_PARTNERS".into(), value.into())];
    let value = |env: &[(std::ffi::OsString, std::ffi::OsString)]| -> Vec<String> {
        env.iter()
            .filter(|(k, _)| k == "STACK_PARTNERS")
            .map(|(_, v)| v.to_string_lossy().into_owned())
            .collect()
    };
    // The login shell's wins over what Tervin was started with, and is passed as it stands.
    let login = || Ok(LoginVar::Set(" codex, muse".into()));
    let (env, from) = stack::partner_env_from(own("codex"), login());
    assert_eq!(value(&env), [" codex, muse"]);
    assert_eq!(from, "STACK_PARTNERS is read from your login shell.");

    // Set in neither, nothing is added: the wrapper reads unset as no partner allowed.
    let (env, from) = stack::partner_env_from(Vec::new(), Ok(LoginVar::Unset));
    assert!(value(&env).is_empty());
    assert!(from.contains("not set in your login shell"), "{from}");
    assert!(from.contains("not set in Tervin's own"), "{from}");

    // A shell that did not answer is never reported as one that has no value.
    let (env, from) = stack::partner_env_from(own("codex"), Err("timed out".into()));
    assert_eq!(value(&env), ["codex"]);
    assert!(from.contains("could not be read"), "{from}");
    assert!(from.contains("(timed out)"), "{from}");
    assert!(from.contains("from Tervin's own environment"), "{from}");
}
