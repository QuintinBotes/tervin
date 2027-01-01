//! What each agent host says it has installed (spec 004, US3).
//!
//! The rows are the union of `claude plugin list --json`, `codex plugin list --json` and
//! `muse plugins list --json`, keyed by plugin name, and each cell says which host it came
//! from. A cell exists only because a host listed the plugin: Tervin infers nothing from a
//! marketplace or a folder.
//!
//! Nothing here writes. The verbs spawned are those lists, Claude's and Muse's `marketplace
//! list --json`, and for Muse `plugins inspect <id> --json`, the one place it says which hooks
//! and MCP servers wait for the person's review, and `skills list`. Codex prints its skills from no
//! verb, so for the open project its `app-server` is started, asked `skills/list` and ended; no
//! Codex thread is opened (spec 001 T030). Never `--available`, which reads marketplaces over the
//! network. Skills are the names a host gives, or the directory
//! names under the `skills/` of the install path it reports, read with `read_dir` and never
//! opened, as `agent_runtime::instructions` reads names and never contents.
//!
//! What a host sends while it answers is the host's own: Codex asks chatgpt.com which of its
//! plugins the account has (SECURITY.md).

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::json;
use tervin_core::binaries::{self, Located, RunFailure};

/// How long one list command may take.
///
/// Both lists read local files and answer in well under a second on the machine they were
/// captured on; a host that has not answered in ten is stuck (a lock, a prompt nobody can
/// see), and Settings would otherwise wait on it with nothing on screen.
pub const HOST_LIST_TIMEOUT: Duration = Duration::from_secs(10);

/// Far past either list on a machine with every marketplace installed; past it the answer
/// is not a plugin list.
const LIST_OUTPUT_LIMIT: u64 = 4 * 1024 * 1024;

/// `muse plugins inspect` runs at once. Each is a process of its own and answers in under a tenth
/// of a second; the list says how many there are, so the list does not get to start them all.
const INSPECT_AT_ONCE: usize = 4;

/// Enough skills for any plugin; a directory holding more is not read further.
const SKILLS_LIMIT: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Host {
    Claude,
    Codex,
    Muse,
}

impl Host {
    pub const ALL: [Host; 3] = [Host::Claude, Host::Codex, Host::Muse];

    pub fn binary(self) -> &'static str {
        match self {
            Host::Claude => "claude",
            Host::Codex => "codex",
            Host::Muse => "muse",
        }
    }

    /// The arguments of the host's plugin list.
    ///
    /// Codex's names a feature to leave off. With it on, 0.180.0 also asks OpenAI for its whole
    /// remote catalogue, and on 2026-12-26 that did not answer in two minutes, so every read
    /// here ended in "did not answer". Without it the list came in about a second and leaves out
    /// the plugins Codex keeps at OpenAI, which Settings says.
    pub fn list_args(self) -> &'static [&'static str] {
        match self {
            Host::Claude => &["plugin", "list", "--json"],
            Host::Codex => &["plugin", "list", "--disable", "remote_plugin", "--json"],
            Host::Muse => &["plugins", "list", "--json"],
        }
    }

    /// The arguments of the list that says where a marketplace came from, where the plugin
    /// list does not say it itself.
    fn marketplace_args(self) -> Option<&'static [&'static str]> {
        match self {
            Host::Claude => Some(&["plugin", "marketplace", "list", "--json"]),
            Host::Codex => None,
            Host::Muse => Some(&["plugins", "marketplace", "list", "--json"]),
        }
    }
}

/// What one host answered, as a whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HostAnswer {
    /// It answered with at least one plugin; the plugins are in the rows.
    Listed,
    /// It answered with an empty list.
    NoPlugins,
    /// The login shell answered and the binary is on neither PATH.
    NotInstalled,
    /// Whether it is installed could not be established.
    Unproven { reason: String },
    /// It ran and failed, or printed something that is not its list.
    Failed { reason: String },
    /// It did not answer within [`HOST_LIST_TIMEOUT`].
    TimedOut,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostReport {
    pub host: Host,
    pub answer: HostAnswer,
}

/// One plugin as one host listed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PluginCell {
    pub host: Host,
    pub version: String,
    pub enabled: bool,
    pub marketplace: Option<String>,
    /// The git URL the marketplace came from, when the host names one.
    pub source_url: Option<String>,
    pub skills: Vec<String>,
    /// The manifest family Muse read the plugin as; the other hosts name none.
    pub family: Option<String>,
    /// What Muse holds back until the person reviews it.
    pub review: Vec<HeldCapability>,
    /// Where the host says the plugin is, for spec 026's stack scripts. Not sent to the window,
    /// which has no use for a path it cannot run.
    #[serde(skip)]
    pub install_path: Option<String>,
}

/// A hook or MCP server Muse will not run until it is approved.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HeldCapability {
    /// Muse's own name for it, which is what its approve verb takes.
    pub id: String,
    /// The definition `runs` was read from, so an approval can check it is still that one.
    pub hash: String,
    /// What it would run, so nobody approves a name.
    pub runs: String,
}

/// A marketplace a host has, and the git URL it came from where the host names one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Marketplace {
    pub name: String,
    pub url: Option<String>,
    /// The folder the host keeps it in, which is how Muse's plugin list points at it.
    #[serde(skip)]
    folder: Option<PathBuf>,
}

/// A host's own skills for the open project: Muse's or Codex's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostSkills {
    pub names: Vec<String>,
    /// The host's own diagnostics, or why there is no answer.
    pub said: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostPluginRow {
    pub name: String,
    pub cells: Vec<PluginCell>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostPlugins {
    pub hosts: Vec<HostReport>,
    pub rows: Vec<HostPluginRow>,
    /// Muse refuses to add a marketplace whose name it has, so an install has to know. `None`
    /// where Muse did not say.
    pub muse_marketplaces: Option<Vec<Marketplace>>,
    /// `None` where no project was asked about or Muse was not asked.
    pub muse_skills: Option<HostSkills>,
    /// `None` where no project was asked about or Codex was not asked.
    pub codex_skills: Option<HostSkills>,
    /// When the hosts were read, RFC 3339.
    pub read_at: String,
}

/// Read every host, each through `locate`, each list bounded by `limit`, and Muse's and Codex's
/// skills for `project` where one is named.
///
/// The hosts, and each host's two lists, are read side by side, so hosts that hang cost one
/// bound and not one each.
pub fn read_with(
    locate: &(dyn Fn(Host) -> Located + Sync),
    limit: Duration,
    project: Option<&Path>,
) -> HostPlugins {
    let mut read = std::thread::scope(|scope| {
        let running: Vec<_> = Host::ALL
            .into_iter()
            .map(|host| scope.spawn(move || read_host(host, locate(host), limit, project)))
            .collect();
        running
            .into_iter()
            .zip(Host::ALL)
            .map(|(thread, host)| {
                thread.join().unwrap_or_else(|_| {
                    HostRead::new(
                        host,
                        HostAnswer::Failed {
                            reason: "Tervin's reader stopped".to_string(),
                        },
                    )
                })
            })
            .collect::<Vec<_>>()
    });

    let mut rows: Vec<HostPluginRow> = Vec::new();
    for (name, cell) in read.iter().flat_map(|r| r.cells.iter().cloned()) {
        match rows.iter_mut().find(|row| row.name == name) {
            Some(row) => row.cells.push(cell),
            None => rows.push(HostPluginRow {
                name,
                cells: vec![cell],
            }),
        }
    }
    rows.sort_by(|a, b| a.name.cmp(&b.name));
    for row in &mut rows {
        row.cells
            .sort_by(|a, b| (a.host, &a.marketplace).cmp(&(b.host, &b.marketplace)));
    }
    let codex_skills = read
        .iter_mut()
        .find(|r| r.report.host == Host::Codex)
        .and_then(|r| r.skills.take());
    let muse = read.iter_mut().find(|r| r.report.host == Host::Muse);
    let (muse_marketplaces, muse_skills) = muse
        .map(|r| (std::mem::take(&mut r.marketplaces), r.skills.take()))
        .unwrap_or_default();
    HostPlugins {
        muse_marketplaces,
        muse_skills,
        codex_skills,
        hosts: read.into_iter().map(|r| r.report).collect(),
        rows,
        read_at: tervin_core::now().to_rfc3339(),
    }
}

/// Read every host on this machine.
///
/// Without the login-shell probe, which sources the person's rc files: this command starts
/// nothing but the hosts' lists. Before the probe has answered, a host off Tervin's own PATH
/// is `Unproven`, never absent.
pub fn read() -> HostPlugins {
    read_for(None)
}

/// [`read`], with Muse's and Codex's skills for the open project.
pub fn read_for(project: Option<&Path>) -> HostPlugins {
    read_with(
        &|host| binaries::locate_without_probe(host.binary()),
        HOST_LIST_TIMEOUT,
        project,
    )
}

struct HostRead {
    report: HostReport,
    cells: Vec<(String, PluginCell)>,
    marketplaces: Option<Vec<Marketplace>>,
    skills: Option<HostSkills>,
}

impl HostRead {
    fn new(host: Host, answer: HostAnswer) -> Self {
        Self {
            report: HostReport { host, answer },
            cells: Vec::new(),
            marketplaces: None,
            skills: None,
        }
    }
}

fn read_host(host: Host, located: Located, limit: Duration, project: Option<&Path>) -> HostRead {
    let deadline = Instant::now() + limit;
    let answered = |answer| HostRead::new(host, answer);
    let binary = match located {
        Located::OnPath(path) | Located::OnLoginPath(path) => path,
        Located::NotInstalled => return answered(HostAnswer::NotInstalled),
        Located::Unproven { reason } => return answered(HostAnswer::Unproven { reason }),
    };

    let (plugins, marketplaces, skills) = std::thread::scope(|scope| {
        let marketplaces = host
            .marketplace_args()
            .map(|args| scope.spawn(|| list(&binary, args, limit)));
        let skills = project.and_then(|project| {
            let ask = match host {
                Host::Claude => return None,
                Host::Codex => codex_skills,
                Host::Muse => muse_skills,
            };
            let binary = &binary;
            Some(scope.spawn(move || ask(binary, project, limit)))
        });
        let plugins = list(&binary, host.list_args(), limit);
        (
            plugins,
            marketplaces.and_then(|thread| thread.join().ok()),
            skills.and_then(|thread| thread.join().ok()),
        )
    });
    // Only where a marketplace came from; when it fails the plugins are still what the host
    // said, and no cell offers a URL.
    let marketplaces = marketplaces
        .and_then(Result::ok)
        .and_then(|doc| match host {
            Host::Muse => muse_marketplaces(&doc),
            _ => Some(claude_marketplaces(&doc)),
        });
    let known = marketplaces.as_deref().unwrap_or_default();

    let doc = match plugins {
        Ok(doc) => doc,
        Err(answer) => {
            return HostRead {
                skills,
                ..answered(answer)
            }
        }
    };
    let listed = match host {
        Host::Claude => claude_plugins(&doc, known),
        Host::Codex => codex_plugins(&doc),
        Host::Muse => muse_plugins(&doc, known),
    };
    let Some(mut cells) = listed else {
        let reason = format!(
            "`{} {}` printed a list Tervin cannot read",
            host.binary(),
            host.list_args().join(" ")
        );
        return HostRead {
            skills,
            ..answered(HostAnswer::Failed { reason })
        };
    };
    // Only for Settings, the one reader that offers an approval.
    if host == Host::Muse && project.is_some() {
        for (id, held) in waiting_for_review(&binary, &declaring(&doc), deadline) {
            for (_, cell) in cells.iter_mut().filter(|(name, _)| *name == id) {
                cell.review = held.clone();
            }
        }
    }
    let answer = if cells.is_empty() {
        HostAnswer::NoPlugins
    } else {
        HostAnswer::Listed
    };
    HostRead {
        cells,
        marketplaces,
        skills,
        ..answered(answer)
    }
}

/// The skills Codex finds in `project`, over `codex app-server`.
///
/// Its input stays open until it has answered: 0.180.0 drops a request still open when the input
/// ends, so [`list`]'s run-to-the-end does not fit it.
fn codex_skills(binary: &Path, project: &Path, limit: Duration) -> HostSkills {
    let list = codex_skills_answer(std::process::Command::new(binary), project, limit);
    let unread = || NO_SKILLS.to_string();
    list.and_then(|result| codex_skill_list(&result, project).ok_or_else(unread))
        .unwrap_or_else(|said| HostSkills {
            names: Vec::new(),
            said: vec![said],
        })
}

const NO_SKILLS: &str = "`codex app-server` gave no skill list Tervin can read";

/// Codex's answer to `skills/list`, from `command`, which is Codex and no arguments yet.
fn codex_skills_answer(
    mut command: std::process::Command,
    project: &Path,
    limit: Duration,
) -> Result<serde_json::Value, String> {
    let timed_out = || {
        Err(format!(
            "`codex app-server` did not answer in {} s",
            limit.as_secs()
        ))
    };
    let deadline = Instant::now() + limit;
    command
        .args(CODEX_APP_SERVER)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());
    let mut child = match binaries::spawn_whole(&mut command, limit) {
        Some(Ok(child)) => child,
        Some(Err(e)) => return Err(format!("`codex app-server` could not be started: {e}")),
        None => return timed_out(),
    };
    let answer = child.stdin.take().zip(child.stdout.take()).map(|pipes| {
        let (stdin, stdout) = pipes;
        ask_codex(stdin, stdout, project, deadline)
    });
    binaries::end_whole(&mut child);
    match answer {
        Some(Ok(message)) => match message["error"]["message"].as_str() {
            Some(why) => Err(format!("`codex app-server` failed: {why}")),
            None => Ok(message["result"].clone()),
        },
        Some(Err(std::sync::mpsc::RecvTimeoutError::Timeout)) => timed_out(),
        _ => Err(NO_SKILLS.into()),
    }
}

/// One profile's host, as a launch in `cwd` would find it: its program, its accounts' folders.
pub struct Installed<'a> {
    pub host: Host,
    pub program: &'a str,
    pub env: &'a [(String, String)],
    /// The profile's own. What they turn on for Codex is there at the launch, so the list needs it.
    pub args: &'a [String],
    pub cwd: &'a Path,
    pub limit: Duration,
}

impl Installed<'_> {
    fn command(&self) -> std::process::Command {
        let mut command = std::process::Command::new(self.program);
        command.current_dir(self.cwd);
        if self.host == Host::Codex {
            command.args(codex_settings(self.args));
        }
        for (key, value) in self.env {
            // Empty is removed, as `agent_runtime::runtime::apply_env` has it.
            match value.is_empty() {
                true => command.env_remove(key),
                false => command.env(key, value),
            };
        }
        command
    }

    /// The plugins it has on, each as `name@marketplace`, or why there is no list. Starts no server.
    pub fn plugins(&self) -> Result<Vec<String>, String> {
        let doc =
            run_list(self.command(), self.host.list_args(), self.limit).map_err(|answer| {
                match answer {
                    HostAnswer::Failed { reason } | HostAnswer::Unproven { reason } => reason,
                    _ => format!("it did not answer in {} s", self.limit.as_secs()),
                }
            })?;
        let listed = match self.host {
            Host::Claude => claude_plugins(&doc, &[]),
            Host::Codex => codex_plugins(&doc),
            Host::Muse => muse_plugins(&doc, &[]),
        };
        let listed = listed.ok_or("it printed a list Tervin cannot read")?;
        Ok((listed.into_iter())
            .filter(|(_, cell)| cell.enabled)
            .filter_map(|(name, cell)| Some(format!("{name}@{}", cell.marketplace?)))
            .collect())
    }

    /// Codex's skills that are on, by name. Not a plugin's, which goes with its plugin.
    pub fn skills(&self) -> Result<Vec<String>, String> {
        let result = codex_skills_answer(self.command(), self.cwd, self.limit)?;
        let here = self.cwd.to_string_lossy();
        let mut all = result["data"].as_array().into_iter().flatten();
        let skills = all
            .find(|entry| entry["cwd"].as_str() == Some(&*here))
            .and_then(|entry| entry["skills"].as_array())
            .ok_or(NO_SKILLS)?;
        let mut names = Vec::new();
        for skill in skills {
            let name = skill["name"].as_str().ok_or(NO_SKILLS)?;
            if skill["enabled"].as_bool() == Some(true) && !name.contains(':') {
                names.push(name.to_string());
            }
        }
        names.sort();
        names.dedup();
        Ok(names)
    }
}

/// The arguments among `args` that set something in Codex's configuration, which each of its
/// commands takes. Any other could start something.
fn codex_settings(args: &[String]) -> Vec<&String> {
    let mut kept = Vec::new();
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "-c" | "--config" | "--enable" | "--disable" => {
                kept.extend([Some(arg), args.next()].into_iter().flatten());
            }
            one if ["--config=", "--enable=", "--disable=", "-c"]
                .iter()
                .any(|f| one.starts_with(f)) =>
            {
                kept.push(arg);
            }
            _ => {}
        }
    }
    kept
}

/// Without the remote catalogue, for the reason [`Host::list_args`] gives.
const CODEX_APP_SERVER: [&str; 3] = ["--disable", "remote_plugin", "app-server"];

/// The handshake and one `skills/list`, answering with Codex's whole message.
fn ask_codex(
    mut stdin: std::process::ChildStdin,
    stdout: std::process::ChildStdout,
    project: &Path,
    deadline: Instant,
) -> Result<serde_json::Value, std::sync::mpsc::RecvTimeoutError> {
    // A few lines, so one that prints without end waits for the reader below and is not held.
    let (send, lines) = std::sync::mpsc::sync_channel(16);
    let reader = std::thread::Builder::new().spawn(move || {
        for line in BufReader::new(stdout.take(LIST_OUTPUT_LIMIT)).lines() {
            if !line.is_ok_and(|line| send.send(line).is_ok()) {
                break;
            }
        }
    });
    if reader.is_err() {
        return Err(std::sync::mpsc::RecvTimeoutError::Disconnected);
    }
    // A write that fails is a Codex that ended, which the wait below then sees.
    let mut say = |message: serde_json::Value| {
        let _ = writeln!(stdin, "{message}");
    };
    let answered = |id: u64| loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            // `recv_timeout` still hands over a line that is already there.
            return Err(std::sync::mpsc::RecvTimeoutError::Timeout);
        }
        let line = lines.recv_timeout(left)?;
        // Codex also announces things nobody asked for, and may ask with ids of its own.
        let message = serde_json::from_str::<serde_json::Value>(&line).unwrap_or_default();
        if message["id"] == json!(id) && message.get("method").is_none() {
            return Ok(message);
        }
    };
    say(json!({
        "jsonrpc": "2.0",
        "id": 0,
        "method": "initialize",
        "params": { "clientInfo": {
            "name": "tervin",
            "title": "Tervin",
            "version": env!("CARGO_PKG_VERSION"),
        }, "capabilities": {} },
    }));
    let ready = answered(0)?;
    if ready.get("error").is_some() {
        return Ok(ready);
    }
    say(json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} }));
    say(json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "skills/list",
        "params": { "cwds": [project.to_string_lossy()] },
    }));
    answered(1)
}

/// `skills/list`: `{ data: [{ cwd, skills: [{ name, scope, enabled }], errors: [{ path, message }] }] }`,
/// as 0.180.0 answers. Codex adds the person's and its own skills to a project's; `repo` is its
/// word for the project's. `None` for anything else, since a gap here would read as no skills.
fn codex_skill_list(result: &serde_json::Value, project: &Path) -> Option<HostSkills> {
    let entry = result["data"]
        .as_array()?
        .iter()
        .find(|entry| entry["cwd"].as_str() == Some(&*project.to_string_lossy()))?;
    let mut read = HostSkills {
        names: Vec::new(),
        said: Vec::new(),
    };
    let mut found = 0;
    for skill in entry["skills"].as_array()? {
        let (name, enabled) = (skill["name"].as_str()?, skill["enabled"].as_bool()?);
        if skill["scope"].as_str()? != "repo" {
            continue;
        }
        found += 1;
        if found > SKILLS_LIMIT {
            read.said
                .push(format!("only the first {SKILLS_LIMIT} are read"));
            break;
        }
        if enabled {
            read.names.push(name.to_string());
        } else {
            read.said.push(format!("{name} is turned off"));
        }
    }
    for error in entry["errors"].as_array()? {
        let path = Path::new(error["path"].as_str()?);
        let path = path.strip_prefix(project).unwrap_or(path).display();
        read.said
            .push(format!("{path}: {}", error["message"].as_str()?));
    }
    Some(read)
}

/// Run one list command and parse its JSON, or say why there is no list.
fn list(binary: &Path, args: &[&str], limit: Duration) -> Result<serde_json::Value, HostAnswer> {
    run_list(std::process::Command::new(binary), args, limit)
}

fn run_list(
    mut command: std::process::Command,
    args: &[&str],
    limit: Duration,
) -> Result<serde_json::Value, HostAnswer> {
    let (no_update, on) = agent_runtime::muse::NO_AUTO_UPDATE;
    command
        .args(args)
        // Muse's launcher otherwise looks for an update on any invocation; the others ignore it.
        .env(no_update, on)
        .stdin(std::process::Stdio::null());
    let (status, stdout, stderr) =
        match binaries::run_bounded_keeping_stderr(&mut command, limit, LIST_OUTPUT_LIMIT) {
            Ok(ran) => ran,
            Err(RunFailure::TimedOut) => return Err(HostAnswer::TimedOut),
            Err(RunFailure::NotStarted(reason)) => {
                return Err(HostAnswer::Failed {
                    reason: format!("could not be started: {reason}"),
                })
            }
            Err(RunFailure::Overflow { limit }) => {
                return Err(HostAnswer::Failed {
                    reason: format!("printed more than {} MiB", limit / (1024 * 1024)),
                })
            }
        };
    if !status.success() {
        let first = String::from_utf8_lossy(&stderr)
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(str::to_string);
        return Err(HostAnswer::Failed {
            reason: first.unwrap_or_else(|| format!("exited with {status}")),
        });
    }
    serde_json::from_slice(&stdout).map_err(|_| HostAnswer::Failed {
        reason: "printed something that is not JSON".to_string(),
    })
}

/// `claude plugin marketplace list --json`: `[{ name, source, repo? }]`. Only a `github`
/// source is turned into a URL; it is the only kind observed (2.1.351).
fn claude_marketplaces(doc: &serde_json::Value) -> Vec<Marketplace> {
    doc.as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let name = m["name"].as_str()?.to_string();
            let url = (m["source"].as_str() == Some("github"))
                .then(|| m["repo"].as_str())
                .flatten()
                .map(|repo| format!("https://github.com/{repo}.git"));
            Some(Marketplace {
                name,
                url,
                folder: None,
            })
        })
        .collect()
}

/// `claude plugin list --json`: `[{ id: "<name>@<marketplace>", version, enabled,
/// installPath? }]`, as 2.1.351 prints it.
fn claude_plugins(
    doc: &serde_json::Value,
    marketplaces: &[Marketplace],
) -> Option<Vec<(String, PluginCell)>> {
    doc.as_array()?
        .iter()
        .map(|p| {
            let id = p["id"].as_str()?;
            let (name, marketplace) = match id.rsplit_once('@') {
                Some((name, marketplace)) => (name, Some(marketplace.to_string())),
                None => (id, None),
            };
            let source_url = marketplaces
                .iter()
                .find(|m| Some(&m.name) == marketplace.as_ref())
                .and_then(|m| m.url.clone());
            let skills = p["installPath"]
                .as_str()
                .map(|path| skill_names(Path::new(path)))
                .unwrap_or_default();
            Some((
                name.to_string(),
                PluginCell {
                    host: Host::Claude,
                    version: p["version"].as_str().unwrap_or("").to_string(),
                    enabled: p["enabled"].as_bool()?,
                    marketplace,
                    source_url,
                    skills,
                    family: None,
                    review: Vec::new(),
                    install_path: p["installPath"].as_str().map(str::to_string),
                },
            ))
        })
        .collect()
}

/// `codex plugin list --json`: `{ installed: [{ name, marketplaceName, version, enabled,
/// marketplaceSource?: { sourceType, source } }] }`, as 0.178.0 prints it. Codex reports no
/// install path, so a Codex cell names no skills.
fn codex_plugins(doc: &serde_json::Value) -> Option<Vec<(String, PluginCell)>> {
    doc["installed"]
        .as_array()?
        .iter()
        .map(|p| {
            // Only a source Codex itself calls git; an https address alone could be a catalog
            // file. `"git"` is the word Codex 0.178.0's marketplace help uses, not yet
            // seen in a list on this machine (fixtures/host-plugins/VERSIONS).
            let source = &p["marketplaceSource"];
            let source_url = (source["sourceType"].as_str() == Some("git"))
                .then(|| source["source"].as_str())
                .flatten()
                .filter(|s| s.starts_with("https://"))
                .map(str::to_string);
            Some((
                p["name"].as_str()?.to_string(),
                PluginCell {
                    host: Host::Codex,
                    version: p["version"].as_str().unwrap_or("").to_string(),
                    enabled: p["enabled"].as_bool()?,
                    marketplace: p["marketplaceName"].as_str().map(str::to_string),
                    source_url,
                    skills: Vec::new(),
                    family: None,
                    review: Vec::new(),
                    install_path: None,
                },
            ))
        })
        .collect()
}

/// `muse plugins marketplace list --json`: `{ marketplaces: [{ name, source: { kind, path },
/// snapshot_path }] }`, as 1.5.5 prints it. A git source's `path` is the address it was added
/// from. An entry Tervin cannot read makes the whole answer unknown: an install would meet it.
fn muse_marketplaces(doc: &serde_json::Value) -> Option<Vec<Marketplace>> {
    doc["marketplaces"]
        .as_array()?
        .iter()
        .map(|m| {
            Some(Marketplace {
                name: m["name"].as_str()?.to_string(),
                url: (m["source"]["kind"].as_str() == Some("git"))
                    .then(|| m["source"]["path"].as_str())
                    .flatten()
                    .filter(|path| path.starts_with("https://"))
                    .map(str::to_string),
                folder: m["snapshot_path"]
                    .as_str()
                    .and_then(|path| Path::new(path).parent())
                    .map(Path::to_path_buf),
            })
        })
        .collect()
}

/// `muse plugins list --json`: `{ plugins: [{ record: { id, version, manifest_family, enabled,
/// source: { path } }, plugin: { capabilities } }] }`, as 1.5.5 prints it.
///
/// Muse's plugin list does not name the marketplace. Its `source.path` is inside the folder
/// its marketplace list gives for one, and only that match names it.
fn muse_plugins(
    doc: &serde_json::Value,
    marketplaces: &[Marketplace],
) -> Option<Vec<(String, PluginCell)>> {
    doc["plugins"]
        .as_array()?
        .iter()
        .map(|p| {
            let record = &p["record"];
            let capabilities = &p["plugin"]["capabilities"];
            let marketplace = record["source"]["path"].as_str().and_then(|path| {
                marketplaces.iter().find(|m| {
                    m.folder
                        .as_ref()
                        .is_some_and(|folder| Path::new(path).starts_with(folder))
                })
            });
            let ids = |kind: &str| {
                capabilities[kind]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|c| c["id"].as_str().map(str::to_string))
            };
            let mut skills: Vec<String> = ids("skills").take(SKILLS_LIMIT).collect();
            skills.sort();
            let id = record["id"].as_str()?;
            Some((
                id.to_string(),
                PluginCell {
                    host: Host::Muse,
                    version: record["version"].as_str().unwrap_or("").to_string(),
                    enabled: record["enabled"].as_bool()?,
                    marketplace: marketplace.map(|m| m.name.clone()),
                    source_url: marketplace.and_then(|m| m.url.clone()),
                    skills,
                    family: record["manifest_family"].as_str().map(str::to_string),
                    review: Vec::new(),
                    // Not `cache_path`: the readers of an install path run what Claude has
                    // installed, and a second copy would make each of them ask which.
                    install_path: None,
                },
            ))
        })
        .collect()
}

/// The plugins in Muse's list that declare a hook or an MCP server.
///
/// An id that Muse would read as an option is left out: it goes to `inspect` as an argument.
fn declaring(doc: &serde_json::Value) -> Vec<String> {
    let any = |p: &serde_json::Value, kind: &str| {
        p["plugin"]["capabilities"][kind]
            .as_array()
            .is_some_and(|c| !c.is_empty())
    };
    doc["plugins"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| any(p, "hooks") || any(p, "mcp_servers"))
        .filter_map(|p| p["record"]["id"].as_str())
        .filter(|id| !id.starts_with('-'))
        .map(str::to_string)
        .collect()
}

/// Ask Muse what waits for the person's review in each of `plugins`, until `deadline`.
///
/// The list prints the same hooks before and after they are approved; `plugins inspect` is what
/// carries a status. A plugin whose answer did not come in time has no entry, so nothing is
/// offered for approval on a guess.
fn waiting_for_review(
    binary: &Path,
    plugins: &[String],
    deadline: Instant,
) -> Vec<(String, Vec<HeldCapability>)> {
    let mut found = Vec::new();
    for some in plugins.chunks(INSPECT_AT_ONCE) {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        std::thread::scope(|scope| {
            let running: Vec<_> = some
                .iter()
                .map(|id| {
                    scope.spawn(move || {
                        let doc = list(binary, &["plugins", "inspect", id, "--json"], left).ok()?;
                        Some((id.clone(), held(&doc)))
                    })
                })
                .collect();
            found.extend(running.into_iter().filter_map(|t| t.join().ok().flatten()));
        });
    }
    found
}

/// The hooks and MCP servers one `muse plugins inspect` answer says wait for review, each with
/// what it runs and the hash of that definition, all from the one answer.
fn held(doc: &serde_json::Value) -> Vec<HeldCapability> {
    let declared = |kind: &str, id: &str| {
        doc["plugin"]["capabilities"][kind]
            .as_array()
            .into_iter()
            .flatten()
            .find(|c| c["id"].as_str() == Some(id))
    };
    // The arguments as JSON: joined with spaces, `a b` and `a`, `b` would read the same.
    let argv = |c: &serde_json::Value| c["command"].is_array().then(|| c["command"].to_string());
    doc["runtime_capabilities"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["status"].as_str() == Some("review_needed"))
        .filter_map(|c| {
            let candidate = &c["candidate"];
            let id = candidate["capability_id"].as_str()?;
            let runs = match candidate["kind"].as_str()? {
                "hook" => {
                    let hook = declared("hooks", id)?;
                    let command = hook["shell_command"].as_str().map(str::to_string);
                    let event = hook["event"].as_str().unwrap_or("hook");
                    format!("{event}: {}", command.or_else(|| argv(hook))?)
                }
                "mcp_server" => {
                    let server = declared("mcp_servers", id)?;
                    let url = server["url"].as_str().map(str::to_string);
                    format!("MCP server: {}", url.or_else(|| argv(server))?)
                }
                _ => return None,
            };
            Some(HeldCapability {
                id: candidate["stable_id"].as_str()?.to_string(),
                hash: candidate["definition_hash"].as_str()?.to_string(),
                runs,
            })
        })
        .collect()
}

/// `muse skills list --workspace <project> --json`: the project's skills by name, and Muse's
/// own sentence where it skipped them. Never `--trust-workspace`: trusting is the person's.
fn muse_skills(binary: &Path, project: &Path, limit: Duration) -> HostSkills {
    let project = project.to_string_lossy();
    let args = [
        "skills",
        "list",
        "--source",
        "project",
        "--workspace",
        &project,
        "--json",
    ];
    match list(binary, &args, limit) {
        Ok(doc) if !doc["skills"].is_array() => HostSkills {
            names: Vec::new(),
            said: vec!["`muse skills list` printed a list Tervin cannot read".to_string()],
        },
        Ok(doc) => {
            let texts = |list: &str, field: &str| -> Vec<String> {
                doc[list]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|v| v[field].as_str().map(str::to_string))
                    .take(SKILLS_LIMIT)
                    .collect()
            };
            HostSkills {
                names: texts("skills", "name"),
                said: texts("diagnostics", "message"),
            }
        }
        Err(answer) => HostSkills {
            names: Vec::new(),
            said: vec![match answer {
                HostAnswer::Failed { reason } => format!("`muse skills list` failed: {reason}"),
                _ => format!("`muse skills list` did not answer in {} s", limit.as_secs()),
            }],
        },
    }
}

/// The directory names under `<install>/skills`, sorted. Nothing under them is opened.
fn skill_names(install: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(install.join("skills")) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .take(SKILLS_LIMIT)
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| entry.file_name().to_str().map(str::to_string))
        .collect();
    names.sort();
    names
}

#[cfg(test)]
mod tests {
    use super::codex_settings;

    /// What a profile turns on for Codex is on at the launch, and a list without it would miss it.
    #[test]
    fn a_list_is_asked_with_what_the_profile_sets_and_nothing_else_of_it() {
        let args = [
            "-c",
            "plugins.x@m.enabled=true",
            "--model",
            "m",
            "resume",
            "--enable=plugins",
            "-cmodel=\"o\"",
            "--disable",
            "apps",
            "a prompt",
        ]
        .map(String::from);
        assert_eq!(
            codex_settings(&args),
            [
                "-c",
                "plugins.x@m.enabled=true",
                "--enable=plugins",
                "-cmodel=\"o\"",
                "--disable",
                "apps",
            ]
        );
    }
}
