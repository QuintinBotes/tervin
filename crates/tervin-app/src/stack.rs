//! The stack per host, and its health as an observation (spec 026 US4).
//!
//! Two of the stack's own scripts are run, each read-only by its own description:
//! `stack-graph status`, whose lines say whether this checkout's code graph can be trusted,
//! and `stack-doctor`, only on the person's press, because it starts a login shell. What they
//! print is drawn line by line as their report. Tervin re-derives none of it: the stack's
//! meaning of a current graph has already changed once (0.5.0 to 0.6.0), and a second copy here
//! would disagree with the first.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::Serialize;
use tervin_core::binaries::{self, Located};

/// `stack-graph status` reads git and a few files.
const GRAPH_LIMIT: Duration = Duration::from_secs(10);
/// The doctor starts a login shell and two node scripts per config.
const DOCTOR_LIMIT: Duration = Duration::from_secs(60);
const OUTPUT_LIMIT: u64 = 256 * 1024;

/// The version that added `bin/stack-graph`.
const GRAPH_SINCE: &str = "0.6.0";

/// A doctor line's own word, kept as the doctor printed it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Prefix {
    Ok,
    Warn,
    Missing,
    Info,
    OverBudget,
    Heading,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DoctorLine {
    pub prefix: Prefix,
    /// The whole line, verbatim.
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DoctorView {
    pub version: Option<String>,
    pub lines: Vec<DoctorLine>,
    /// Observed; `None` when it was stopped at its bound.
    pub exit: Option<i32>,
    pub config: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GraphView {
    /// `stack-graph status`'s lines, verbatim.
    pub lines: Vec<String>,
    /// Why there are none.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ToolRow {
    pub name: String,
    /// `installed`, `not_installed` or `unproven`: absence that was not established is never
    /// drawn as absence.
    pub state: String,
    pub path: Option<String>,
    pub version: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StackStatus {
    pub install: Option<String>,
    pub version: Option<String>,
    /// Why the stack's scripts could not be found.
    pub note: Option<String>,
    pub graph: GraphView,
    pub tools: Vec<ToolRow>,
    /// `stack-partner check`'s lines, verbatim.
    pub partners: Vec<crate::partner::CheckLine>,
    /// `(partner, day)` for each partner a run Tervin started was observed to work for.
    pub observed: Vec<(String, String)>,
}

fn prefix(line: &str) -> Prefix {
    let starts = |p: &str| line.starts_with(p);
    if starts("== ") {
        Prefix::Heading
    } else if starts("ok:") {
        Prefix::Ok
    } else if starts("warn:") {
        Prefix::Warn
    } else if starts("MISSING:") {
        Prefix::Missing
    } else if starts("info:") {
        Prefix::Info
    } else if starts("OVER BUDGET") {
        Prefix::OverBudget
    } else {
        Prefix::Other
    }
}

/// The version in `<stack>/.claude-plugin/plugin.json`.
pub fn version(stack: &Path) -> Option<String> {
    let text = std::fs::read_to_string(stack.join(".claude-plugin/plugin.json")).ok()?;
    let doc: serde_json::Value = serde_json::from_str(&text).ok()?;
    doc["version"].as_str().map(str::to_string)
}

fn script(stack: &Path, name: &str, env: &[(OsString, OsString)], cwd: &Path) -> Command {
    let mut command = Command::new(stack.join("bin").join(name));
    command
        .current_dir(cwd)
        .env_clear()
        .envs(env.iter().map(|(k, v)| (k, v)))
        .stdin(std::process::Stdio::null());
    command
}

fn lines(bytes: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(bytes)
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(str::to_string)
        .collect()
}

/// `<stack>/bin/stack-doctor <config>`, its lines and its exit.
pub fn doctor(
    stack: &Path,
    config: &Path,
    env: &[(OsString, OsString)],
) -> Result<DoctorView, String> {
    let program = stack.join("bin/stack-doctor");
    if !program.is_file() {
        return Err(format!(
            "stack {} has no stack-doctor at {}",
            version(stack).unwrap_or_else(|| "of unknown version".into()),
            program.display()
        ));
    }
    let mut command = script(stack, "stack-doctor", env, stack);
    command.arg(config);
    let (exit, out) = match binaries::run_bounded(&mut command, DOCTOR_LIMIT, OUTPUT_LIMIT) {
        Ok((status, out)) => (status.code(), out),
        Err(binaries::RunFailure::NotStarted(why)) => {
            return Err(format!("stack-doctor could not be started: {why}"))
        }
        Err(binaries::RunFailure::TimedOut | binaries::RunFailure::Overflow { .. }) => {
            (None, Vec::new())
        }
    };
    Ok(DoctorView {
        version: version(stack),
        lines: lines(&out)
            .into_iter()
            .map(|text| DoctorLine {
                prefix: prefix(&text),
                text,
            })
            .collect(),
        exit,
        config: config.display().to_string(),
    })
}

/// `stack-graph status <project>`'s lines.
pub fn graph(stack: &Path, project: &Path, env: &[(OsString, OsString)]) -> GraphView {
    if !stack.join("bin/stack-graph").is_file() {
        let installed = version(stack).unwrap_or_else(|| "of unknown version".into());
        return GraphView {
            lines: Vec::new(),
            note: Some(format!(
                "stack {installed} has no stack-graph; it was added in stack {GRAPH_SINCE}"
            )),
        };
    }
    let mut command = script(stack, "stack-graph", env, project);
    command.arg("status").arg(project);
    match binaries::run_bounded(&mut command, GRAPH_LIMIT, OUTPUT_LIMIT) {
        Ok((status, out)) => {
            let lines = lines(&out);
            // A script that failed silently would otherwise draw as an empty, healthy row.
            let note = (lines.is_empty() && !status.success()).then(|| match status.code() {
                Some(code) => format!("stack-graph exited {code} and printed nothing"),
                None => "stack-graph was stopped by a signal and printed nothing".to_string(),
            });
            GraphView { lines, note }
        }
        Err(binaries::RunFailure::NotStarted(why)) => GraphView {
            lines: Vec::new(),
            note: Some(format!("stack-graph could not be started: {why}")),
        },
        Err(_) => GraphView {
            lines: Vec::new(),
            note: Some("stack-graph did not answer in time".into()),
        },
    }
}

/// A row for `rtk` or `graphify`, from where it was found and what `--version` printed.
pub fn tool_row(name: &str, located: &Located, version: Option<String>) -> ToolRow {
    let state = match located {
        Located::OnPath(_) | Located::OnLoginPath(_) => "installed",
        Located::NotInstalled => "not_installed",
        Located::Unproven { .. } => "unproven",
    };
    ToolRow {
        name: name.to_string(),
        state: state.to_string(),
        path: located.path().map(|p| p.display().to_string()),
        version,
        note: located.note(name),
    }
}

fn tool_version(path: &Path) -> Option<String> {
    let mut command = Command::new(path);
    command.arg("--version").stdin(std::process::Stdio::null());
    let (status, out) = binaries::run_briefly_for_status(&mut command, GRAPH_LIMIT)?;
    status
        .success()
        .then(|| lines(&out).into_iter().next())
        .flatten()
}

/// Everything Settings draws for the stack but the doctor's lines.
pub fn status_at(
    stack: Result<&Path, &str>,
    project: &Path,
    env: &[(OsString, OsString)],
    locate: &dyn Fn(&str) -> Located,
) -> StackStatus {
    let tools = ["rtk", "graphify"]
        .into_iter()
        .map(|name| {
            let located = locate(name);
            let version = located.path().and_then(tool_version);
            tool_row(name, &located, version)
        })
        .collect();
    match stack {
        Ok(stack) => StackStatus {
            install: Some(stack.display().to_string()),
            version: version(stack),
            note: None,
            graph: graph(stack, project, env),
            tools,
            partners: crate::partner::check_lines(stack, project, env, None),
            observed: crate::partner::observed_working(),
        },
        Err(why) => StackStatus {
            install: None,
            version: None,
            note: Some(why.to_string()),
            graph: GraphView {
                lines: Vec::new(),
                note: Some(why.to_string()),
            },
            tools,
            partners: Vec::new(),
            observed: Vec::new(),
        },
    }
}

/// The stack's install path as the Claude host lists it (spec 004's plugin list).
pub fn install_path() -> Result<PathBuf, String> {
    crate::host_plugins::read()
        .rows
        .iter()
        .filter(|row| row.name == "stack")
        .flat_map(|row| row.cells.iter())
        .find_map(|cell| cell.install_path.clone())
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or_else(|| {
            "stack-partner and stack-doctor are part of the stack plugin, which no host lists with an install path"
                .to_string()
        })
}

/// The Claude config directory a stack script is pointed at: the one the Claude host uses.
pub fn config_dir(env: &[(OsString, OsString)]) -> PathBuf {
    let get = |key: &str| {
        env.iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| PathBuf::from(v))
            .filter(|p| !p.as_os_str().is_empty())
    };
    get("CLAUDE_CONFIG_DIR")
        .or_else(|| get("HOME").map(|h| h.join(".claude")))
        .unwrap_or_else(|| PathBuf::from(".claude"))
}

/// The environment a stack script is given: Tervin's own, with the PATH a login shell would
/// build, so `node`, `jq` and `git` are found from a window opened from the Dock.
pub fn child_env() -> Vec<(OsString, OsString)> {
    let mut env: Vec<(OsString, OsString)> =
        std::env::vars_os().filter(|(k, _)| k != "PATH").collect();
    let dirs = binaries::search_dirs();
    if let Ok(path) = std::env::join_paths(dirs.iter().filter(|d| d.is_absolute())) {
        env.push(("PATH".into(), path));
    }
    env
}
