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
use tervin_core::binaries::{self, Located, LoginVar};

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
    /// Which bound stopped it, when one did.
    pub note: Option<String>,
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
    /// Where the `STACK_PARTNERS` those lines were printed under came from.
    pub partners_from: String,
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
    let (exit, out, note) = match binaries::run_bounded(&mut command, DOCTOR_LIMIT, OUTPUT_LIMIT) {
        Ok((status, out)) => (status.code(), out, None),
        Err(binaries::RunFailure::NotStarted(why)) => {
            return Err(format!("stack-doctor could not be started: {why}"))
        }
        Err(binaries::RunFailure::TimedOut) => (
            None,
            Vec::new(),
            Some(format!(
                "stack-doctor ran past {} seconds and was stopped",
                DOCTOR_LIMIT.as_secs()
            )),
        ),
        Err(binaries::RunFailure::Overflow { .. }) => (
            None,
            Vec::new(),
            Some(format!(
                "stack-doctor printed more than {} KiB and was stopped",
                OUTPUT_LIMIT / 1024
            )),
        ),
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
        note,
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
    (env, partners_from): (&[(OsString, OsString)], String),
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
            partners_from,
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
            partners_from,
            observed: Vec::new(),
        },
    }
}

/// The stack's install path as the Claude host lists it (spec 004's plugin list).
pub fn install_path() -> Result<PathBuf, String> {
    install_path_in(&crate::host_plugins::read().rows)
}

/// The one enabled stack install: a disabled one is not what the person turned on, and with two
/// enabled Tervin cannot tell which they meant, so neither is run.
pub fn install_path_in(rows: &[crate::host_plugins::HostPluginRow]) -> Result<PathBuf, String> {
    let mut paths = enabled_installs(rows, "stack");
    match paths.len() {
        1 => Ok(paths.remove(0)),
        0 => Err("stack-partner and stack-doctor are part of the stack plugin, which no host lists enabled with an install path".to_string()),
        _ => Err(format!(
            "{} stack plugins are enabled; disable all but one so Tervin knows which one's scripts to run",
            paths.len()
        )),
    }
}

/// Every distinct install path the hosts list for an enabled `plugin`.
pub fn enabled_installs(rows: &[crate::host_plugins::HostPluginRow], plugin: &str) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = rows
        .iter()
        .filter(|row| row.name == plugin)
        .flat_map(|row| row.cells.iter())
        .filter(|cell| cell.enabled)
        .filter_map(|cell| cell.install_path.as_deref().map(PathBuf::from))
        .filter(|p| p.is_absolute())
        .collect();
    paths.sort();
    paths.dedup();
    paths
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

const PARTNERS: &str = "STACK_PARTNERS";

/// [`child_env`] with `STACK_PARTNERS` as the login shell has it, and where the value came from.
/// Starts a login shell on every call.
pub fn partner_env() -> (Vec<(OsString, OsString)>, String) {
    partner_env_from(child_env(), binaries::login_env_var(PARTNERS))
}

/// The login shell's value unchanged where it has one; Tervin's own only where the login shell
/// has none or did not say, which the sentence tells apart. Tervin writes no value of its own.
pub fn partner_env_from(
    mut env: Vec<(OsString, OsString)>,
    login: Result<LoginVar, String>,
) -> (Vec<(OsString, OsString)>, String) {
    let own = match env.iter().any(|(k, _)| k == PARTNERS) {
        true => "the value is from Tervin's own environment",
        false => "it is not set in Tervin's own environment either",
    };
    let from = match login {
        Ok(LoginVar::Set(value)) => {
            env.retain(|(k, _)| k != PARTNERS);
            env.push((PARTNERS.into(), value.into()));
            format!("{PARTNERS} is read from your login shell.")
        }
        Ok(LoginVar::Unset) => format!("{PARTNERS} is not set in your login shell; {own}."),
        Ok(LoginVar::Unusable(why)) => {
            format!("{PARTNERS} in your login shell could not be used ({why}); {own}.")
        }
        Err(why) => format!("{PARTNERS} could not be read from your login shell ({why}); {own}."),
    };
    (env, from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host_plugins::{Host, HostPluginRow, PluginCell};

    fn cell(enabled: bool, path: &str) -> PluginCell {
        PluginCell {
            host: Host::Claude,
            version: "0.6.3".into(),
            enabled,
            marketplace: None,
            source_url: None,
            skills: Vec::new(),
            family: None,
            review: Vec::new(),
            install_path: Some(path.into()),
        }
    }

    fn rows(cells: Vec<PluginCell>) -> Vec<HostPluginRow> {
        vec![HostPluginRow {
            name: "stack".into(),
            cells,
        }]
    }

    #[test]
    fn a_disabled_stack_install_is_never_the_one_run() {
        let found = install_path_in(&rows(vec![cell(false, "/a/stack"), cell(true, "/b/stack")]));
        assert_eq!(found, Ok(PathBuf::from("/b/stack")));
        assert!(install_path_in(&rows(vec![cell(false, "/a/stack")])).is_err());
    }

    #[test]
    fn two_enabled_stack_installs_run_neither() {
        let found = install_path_in(&rows(vec![cell(true, "/a/stack"), cell(true, "/b/stack")]));
        assert!(found.unwrap_err().contains("2 stack plugins are enabled"));
    }
}
