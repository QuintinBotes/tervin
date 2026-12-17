//! What each agent host says it has installed (spec 004, US3).
//!
//! The rows are the union of `claude plugin list --json` and `codex plugin list --json`,
//! keyed by plugin name, and each cell says which host it came from. A cell exists only
//! because a host listed the plugin: Tervin infers nothing from a marketplace or a folder.
//! Muse's half waits until the owner installs Muse (spec decision 003).
//!
//! Nothing here writes. The only verbs spawned are those lists and `claude plugin marketplace
//! list --json`, never `--available`, which reads marketplaces over the network. Skills are the
//! directory names under the `skills/` of the install path a host reports, read with
//! `read_dir` and never opened, as `agent_runtime::instructions` reads names and never
//! contents.

use std::path::Path;
use std::time::Duration;

use serde::Serialize;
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

/// Enough skills for any plugin; a directory holding more is not read further.
const SKILLS_LIMIT: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Host {
    Claude,
    Codex,
}

impl Host {
    pub const ALL: [Host; 2] = [Host::Claude, Host::Codex];

    pub fn binary(self) -> &'static str {
        match self {
            Host::Claude => "claude",
            Host::Codex => "codex",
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
    /// Where the host says the plugin is, for spec 026's stack scripts. Not sent to the window,
    /// which has no use for a path it cannot run.
    #[serde(skip)]
    pub install_path: Option<String>,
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
    /// When the hosts were read, RFC 3339.
    pub read_at: String,
}

/// Read every host, each through `locate`, each list bounded by `limit`.
///
/// The hosts, and each host's two lists, are read side by side, so hosts that hang cost one
/// bound and not one each.
pub fn read_with(locate: &(dyn Fn(Host) -> Located + Sync), limit: Duration) -> HostPlugins {
    let read = std::thread::scope(|scope| {
        let running: Vec<_> = Host::ALL
            .into_iter()
            .map(|host| scope.spawn(move || read_host(host, locate(host), limit)))
            .collect();
        running
            .into_iter()
            .zip(Host::ALL)
            .map(|(thread, host)| {
                thread.join().unwrap_or_else(|_| HostRead {
                    report: HostReport {
                        host,
                        answer: HostAnswer::Failed {
                            reason: "Tervin's reader stopped".to_string(),
                        },
                    },
                    cells: Vec::new(),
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
    HostPlugins {
        hosts: read.into_iter().map(|r| r.report).collect(),
        rows,
        read_at: chrono::Utc::now().to_rfc3339(),
    }
}

/// Read every host on this machine.
///
/// Without the login-shell probe, which sources the person's rc files: this command starts
/// nothing but the hosts' lists. Before the probe has answered, a host off Tervin's own PATH
/// is `Unproven`, never absent.
pub fn read() -> HostPlugins {
    read_with(
        &|host| binaries::locate_without_probe(host.binary()),
        HOST_LIST_TIMEOUT,
    )
}

struct HostRead {
    report: HostReport,
    cells: Vec<(String, PluginCell)>,
}

fn read_host(host: Host, located: Located, limit: Duration) -> HostRead {
    let answered = |answer| HostRead {
        report: HostReport { host, answer },
        cells: Vec::new(),
    };
    let binary = match located {
        Located::OnPath(path) | Located::OnLoginPath(path) => path,
        Located::NotInstalled => return answered(HostAnswer::NotInstalled),
        Located::Unproven { reason } => return answered(HostAnswer::Unproven { reason }),
    };

    // Claude's plugin list does not say where a marketplace came from; its marketplace list
    // does. Codex's plugin list says it itself.
    let (plugins, marketplaces) = std::thread::scope(|scope| {
        let marketplaces = (host == Host::Claude).then(|| {
            scope.spawn(|| list(&binary, &["plugin", "marketplace", "list", "--json"], limit))
        });
        let plugins = list(&binary, &["plugin", "list", "--json"], limit);
        let marketplaces = marketplaces.and_then(|thread| thread.join().ok());
        (plugins, marketplaces)
    });
    // Only where a marketplace came from; when it fails the plugins are still what the host
    // said, and no cell offers a URL.
    let marketplaces = marketplaces
        .and_then(Result::ok)
        .map(|doc| claude_marketplaces(&doc))
        .unwrap_or_default();

    let doc = match plugins {
        Ok(doc) => doc,
        Err(answer) => return answered(answer),
    };
    let listed = match host {
        Host::Claude => claude_plugins(&doc, &marketplaces),
        Host::Codex => codex_plugins(&doc),
    };
    let Some(cells) = listed else {
        return answered(HostAnswer::Failed {
            reason: format!(
                "`{} plugin list --json` printed a list Tervin cannot read",
                host.binary()
            ),
        });
    };
    HostRead {
        report: HostReport {
            host,
            answer: if cells.is_empty() {
                HostAnswer::NoPlugins
            } else {
                HostAnswer::Listed
            },
        },
        cells,
    }
}

/// Run one list command and parse its JSON, or say why there is no list.
fn list(binary: &Path, args: &[&str], limit: Duration) -> Result<serde_json::Value, HostAnswer> {
    let mut command = std::process::Command::new(binary);
    command.args(args).stdin(std::process::Stdio::null());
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
fn claude_marketplaces(doc: &serde_json::Value) -> Vec<(String, Option<String>)> {
    doc.as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let name = m["name"].as_str()?.to_string();
            let url = (m["source"].as_str() == Some("github"))
                .then(|| m["repo"].as_str())
                .flatten()
                .map(|repo| format!("https://github.com/{repo}.git"));
            Some((name, url))
        })
        .collect()
}

/// `claude plugin list --json`: `[{ id: "<name>@<marketplace>", version, enabled,
/// installPath? }]`, as 2.1.351 prints it.
fn claude_plugins(
    doc: &serde_json::Value,
    marketplaces: &[(String, Option<String>)],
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
                .find(|(m, _)| Some(m) == marketplace.as_ref())
                .and_then(|(_, url)| url.clone());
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
                    install_path: None,
                },
            ))
        })
        .collect()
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
