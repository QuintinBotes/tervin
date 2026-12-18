//! Unknot, read through its CLI (spec 021).
//!
//! Unknot maps a repository into a graph whose every fact carries its source, extractor and
//! confidence, and plans simplifications a person approves at their own terminal. Tervin reads it
//! one short-lived `unknot ... --json` process per question, with `--cwd` the project root Tervin
//! already holds, and never through its daemon or its MCP server.
//!
//! **What comes back is Unknot's.** Every answer carries the version that gave it and the commit
//! its map was built at, and a stale map is said to be stale. Nothing here is policy: no answer
//! reaches a `PermissionRequest`, a risk, the arbiter or a gate row.
//!
//! **Tervin runs only the verbs in [`VERBS`]**, each from one function below. Unknot's
//! human-only and writing verbs are never run; `diagnose` records a run in `.unknot/` and is run
//! only from [`diagnose`], on a person's press. Tervin writes nothing under `.unknot/`.

use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tervin_core::binaries;
use tervin_core::paths::CheckedDir;

use crate::commands::{CommandError, Result};

/// The longest one read may take.
///
/// Measured on T001's fixture (two files, one commit; unknot 0.5.1 under Node 26, 2026-12-17):
/// `status --json` 0.37 s, `graph neighbourhood` 0.12 s, `graph node` 0.35 s. Ten seconds leaves
/// room for a large map on a loaded machine; past it the read says it did not answer.
pub const UNKNOT_READ_BOUND: Duration = Duration::from_secs(10);

/// `diagnose` runs every detector over the whole map; 0.27 s on the fixture, minutes on a large
/// monorepo. A press, so the person is waiting for it.
const DIAGNOSE_BOUND: Duration = Duration::from_secs(300);

/// The most one answer may weigh: a `diagnose` of a large repository is a few MiB.
const MAX_ANSWER_BYTES: u64 = 32 * 1024 * 1024;

/// The most of one bundle file Tervin reads.
const MAX_BUNDLE_FILE: u64 = 4 * 1024 * 1024;

/// Every Unknot verb Tervin runs. A source scan holds this module to it (FR-005).
pub const VERBS: [&[&str]; 9] = [
    &["--version"],
    &["status"],
    &["graph", "neighbourhood"],
    &["graph", "node"],
    &["graph", "hubs"],
    &["graph", "cycles"],
    &["explain"],
    &["diagnose"],
    &["plan", "show"],
];

/// Which map an answer was read from, and by which Unknot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotMap {
    /// `unknot --version`; `status` does not carry it.
    pub version: String,
    pub mapped_commit: Option<String>,
    pub head: Option<String>,
    pub stale: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotCampaignRow {
    pub id: String,
    pub status: String,
    pub objective: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotSliceRow {
    pub id: String,
    pub campaign_id: String,
    pub state: String,
    pub risk: String,
}

/// `unknot status --json`, with the version beside it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotStatus {
    pub map: UnknotMap,
    pub mode: Option<String>,
    /// Unknot's own record of a run in progress, as it wrote it; `null` when none is.
    pub active_run: Value,
    pub campaigns: Vec<UnknotCampaignRow>,
    pub slices: Vec<UnknotSliceRow>,
}

/// One fact's source, as `graph node` printed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotProvenance {
    pub source_type: String,
    pub source_ref: String,
    pub extractor: String,
    pub confidence: String,
}

/// An importer the person opened: its provenance, or `None` where Unknot holds no such node.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotExpanded {
    pub id: String,
    pub provenance: Option<Vec<UnknotProvenance>>,
}

/// Where a path ranks in `graph hubs`' fan-in list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotHubRank {
    pub rank: usize,
    /// How many the list holds: Unknot's `--limit`, 50, or fewer in a small map.
    pub listed: usize,
    pub edge_type: String,
}

/// Who imports or calls one path, per Unknot's map.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotReach {
    pub map: UnknotMap,
    /// The path as it was asked of Unknot, relative to the project root.
    pub path: String,
    /// The map holds no node at this path (`UK_SCHEMA_INVALID` "no such node").
    pub outside_map: bool,
    /// The node ids whose `IMPORTS` or `CALLS` edge ends at the path, in Unknot's order.
    pub importers: Vec<String>,
    /// Every edge Unknot counted around the path, both directions, before its `--limit`.
    pub edge_count: u64,
    /// The list is shorter than the map holds: Unknot cut its edges at `--limit` or its nodes at
    /// its cap.
    pub cut: bool,
    pub hub: Option<UnknotHubRank>,
    pub expanded: Option<UnknotExpanded>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotHub {
    pub id: String,
    pub n: u64,
}

/// Hubs and cycles: reads, which start no Unknot run.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotArchitecture {
    pub map: UnknotMap,
    pub edge_type: String,
    pub hubs: Vec<UnknotHub>,
    /// `graph cycles --json` as Unknot wrote it: `{size, members, cycles, cycles_truncated, cut}`.
    pub cycles: Vec<Value>,
}

/// One answer of `explain`, under Unknot's own key.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotAnswer {
    pub key: String,
    pub answer: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotExplain {
    pub map: UnknotMap,
    pub id: String,
    /// `1_what` to `10_uncertainty`, in Unknot's numbering.
    pub answers: Vec<UnknotAnswer>,
    pub alternatives: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotEvidence {
    pub label: String,
    pub summary: String,
    pub source_ref: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotFinding {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub risk: String,
    pub priority: Option<f64>,
    pub evidence: Vec<UnknotEvidence>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotDiagnosis {
    pub map: UnknotMap,
    pub ran_at: chrono::DateTime<chrono::Utc>,
    pub findings: Vec<UnknotFinding>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotPlannedSlice {
    pub id: String,
    pub state: String,
    pub risk: String,
    pub objective: String,
}

/// A Task the plan gate would file for one slice.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknotProposed {
    pub title: String,
    pub body: String,
}

/// `plan show <CMP-id>`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotCampaign {
    pub map: UnknotMap,
    pub id: String,
    pub objective: String,
    pub selected: Value,
    pub alternatives: Value,
    pub rationale: Value,
    pub slices: Vec<UnknotPlannedSlice>,
    /// One per slice, in Unknot's `ORDER BY id`; filed under [`plan_id`].
    pub proposed: Vec<UnknotProposed>,
    pub plan_id: String,
}

/// One proof obligation from a bundle's `verification.json`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotObligation {
    pub id: String,
    pub kind: String,
    pub status: String,
    pub evidence: Value,
    pub human: bool,
    pub description: String,
}

/// A proof bundle Unknot's verifier wrote, read as it is on disk.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnknotBundle {
    pub run_id: String,
    pub slice_id: String,
    /// `.unknot/runs/<run-id>`, the ledger row's intent.
    pub path: String,
    pub diff: String,
    pub obligations: Vec<UnknotObligation>,
    pub uncertainties: String,
    pub recovery: String,
    /// Whether this read wrote the ledger's row for the bundle; a second read writes none.
    pub recorded: bool,
}

/// The `unknot` Tervin runs, and the PATH it runs with: it is a Node script.
struct Program {
    path: PathBuf,
    search: std::ffi::OsString,
}

fn not_installed(located: &binaries::Located) -> CommandError {
    match located {
        binaries::Located::Unproven { reason } => CommandError::new(
            "unknot_unproven",
            format!("could not tell whether unknot is installed: {reason}"),
        ),
        _ => CommandError::new(
            "unknot_not_installed",
            "unknot is not on PATH; from a terminal, run the plugin's `bin/unknot cli install`",
        ),
    }
}

impl Program {
    /// The `unknot` to ask about `root`, which must hold `.unknot/` itself: Unknot looks for one
    /// in the directories above as well, across a repository's root, and its answer would be
    /// about another project.
    fn find(root: &Path) -> Result<Self> {
        if !std::fs::symlink_metadata(root.join(".unknot")).is_ok_and(|m| m.is_dir()) {
            return Err(CommandError::new(
                "unknot_not_initialized",
                "no Unknot map for this project; `unknot map` builds one",
            ));
        }
        let located = binaries::locate("unknot");
        let path = located
            .path()
            .filter(|p| p.is_absolute())
            .ok_or_else(|| not_installed(&located))?
            .to_path_buf();
        let dirs = binaries::search_dirs();
        Ok(Self {
            path,
            search: std::env::join_paths(dirs.iter().filter(|d| d.is_absolute()))
                .unwrap_or_default(),
        })
    }

    /// `unknot <verb> <flags> --json --cwd <root> -- <values>`: every value from the window goes
    /// after `--`, so none is read as a flag.
    fn command(
        &self,
        verb: &[&str],
        flags: &[&str],
        root: &Path,
        values: &[&str],
    ) -> std::process::Command {
        let mut command = std::process::Command::new(&self.path);
        command
            .env_clear()
            .env("PATH", &self.search)
            .env("NO_COLOR", "1")
            // Unknot runs git; a partial clone must not fetch what it lacks.
            .env("GIT_ALLOW_PROTOCOL", "")
            .current_dir("/")
            .stdin(Stdio::null())
            .stderr(Stdio::null());
        // Where Unknot keeps its keys and acceptances, the person's own choice of it included.
        for name in ["HOME", "UNKNOT_HOME", "XDG_CONFIG_HOME"] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        command.args(verb);
        if verb != ["--version"] {
            command.args(flags).arg("--json").arg("--cwd").arg(root);
            if !values.is_empty() {
                command.arg("--").args(values);
            }
        }
        command
    }

    /// Run one verb and hand back its exit code and standard output.
    fn run(
        &self,
        verb: &[&str],
        flags: &[&str],
        root: &Path,
        values: &[&str],
        bound: Duration,
    ) -> Result<(i32, Vec<u8>)> {
        if !VERBS.contains(&verb) {
            return Err(CommandError::new(
                "unknot_refused",
                format!("Tervin does not run `unknot {}`", verb.join(" ")),
            ));
        }
        let mut command = self.command(verb, flags, root, values);
        let started = Instant::now();
        let ran = binaries::run_bounded(&mut command, bound, MAX_ANSWER_BYTES);
        // `run_bounded` says why there is no answer; the time is measured here so the sentence
        // is what happened, not the bound.
        let took = started.elapsed().as_secs_f32();
        match ran {
            Ok((status, out)) => Ok((status.code().unwrap_or(-1), out)),
            Err(binaries::RunFailure::TimedOut) => Err(CommandError::new(
                "unknot_timed_out",
                format!("`unknot {}` did not answer in {took:.0} s", verb.join(" ")),
            )),
            Err(binaries::RunFailure::NotStarted(why)) => Err(CommandError::new(
                "unknot_not_started",
                format!("unknot could not be started: {why}"),
            )),
            Err(binaries::RunFailure::Overflow { limit }) => Err(CommandError::new(
                "unknot_unreadable",
                format!(
                    "`unknot {}` answered more than {limit} bytes",
                    verb.join(" ")
                ),
            )),
        }
    }

    /// One verb's JSON object, or Unknot's error envelope said in its own words.
    fn json(
        &self,
        verb: &[&str],
        flags: &[&str],
        root: &Path,
        values: &[&str],
        bound: Duration,
    ) -> Result<Value> {
        let (code, out) = self.run(verb, flags, root, values, bound)?;
        read_answer(verb, code, &out)
    }

    fn version(&self, root: &Path) -> Result<String> {
        let (code, out) = self.run(&["--version"], &[], root, &[], UNKNOT_READ_BOUND)?;
        let text = String::from_utf8_lossy(&out).trim().to_string();
        if code != 0 || text.is_empty() || text.contains('\n') {
            return Err(CommandError::new(
                "unknot_unreadable",
                "`unknot --version` did not print a version",
            ));
        }
        Ok(text)
    }

    fn status(&self, root: &Path) -> Result<(UnknotMap, Value)> {
        let version = self.version(root)?;
        // `--read-only`: a plain `status` ends a run whose owner has exited, which is a write.
        let status = self.json(&["status"], &["--read-only"], root, &[], UNKNOT_READ_BOUND)?;
        let graph = &status["graph"];
        let map = UnknotMap {
            version,
            mapped_commit: graph["mapped_commit"].as_str().map(str::to_string),
            head: graph["head"].as_str().map(str::to_string),
            stale: graph["stale"].as_bool().unwrap_or(false),
        };
        Ok((map, status))
    }
}

/// Unknot's exit codes: 0 an answer, 1 a refusal or a failure, 2 an unknown verb, 3 a policy
/// denial or an approval required. Each is its own code here.
fn read_answer(verb: &[&str], exit: i32, out: &[u8]) -> Result<Value> {
    let said = || verb.join(" ");
    let parsed: Option<Value> = serde_json::from_slice(out).ok();
    if let Some(error) = parsed
        .as_ref()
        .and_then(|v| v.get("error"))
        .filter(|e| e.is_object())
    {
        let code = error["code"].as_str().unwrap_or("UK_UNKNOWN");
        let message = error["message"].as_str().unwrap_or_default();
        if code == "UK_NOT_INITIALIZED" {
            return Err(CommandError::new(
                "unknot_not_initialized",
                "no Unknot map for this project; `unknot map` builds one",
            ));
        }
        let ours = match exit {
            2 => "unknot_usage",
            3 => "unknot_denied",
            _ => "unknot_refused",
        };
        return Err(CommandError::new(
            ours,
            format!("`unknot {}` exited {exit}: {code}: {message}", said()),
        ));
    }
    match (exit, parsed) {
        (0, Some(value)) => Ok(value),
        _ => Err(CommandError::new(
            "unknot_unreadable",
            format!(
                "`unknot {}` exited {exit} with no answer Tervin could read",
                said()
            ),
        )),
    }
}

fn text(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// A path from the window, as Unknot is asked it: relative to the project root, inside it. An
/// absolute path may also be inside one of `checkouts`, the project's place in a worktree Tervin
/// made for a Thread, which holds the same relative path; Unknot is still asked at `root`.
fn project_path(root: &Path, checkouts: &[PathBuf], path: &str) -> Result<String> {
    let refuse = || {
        CommandError::new(
            "unknot_bad_path",
            format!("{path:?} is not a path inside this project"),
        )
    };
    if path.is_empty() || path.contains('\0') {
        return Err(refuse());
    }
    let given = Path::new(path);
    let relative = if given.is_absolute() {
        std::iter::once(root)
            .chain(checkouts.iter().map(PathBuf::as_path))
            .find_map(|base| given.strip_prefix(base).ok())
            .ok_or_else(refuse)?
    } else {
        given
    };
    let mut parts = Vec::new();
    for part in relative.components() {
        match part {
            Component::CurDir => {}
            Component::Normal(name) => parts.push(name.to_str().ok_or_else(refuse)?),
            _ => return Err(refuse()),
        }
    }
    if parts.is_empty() {
        return Err(refuse());
    }
    Ok(parts.join("/"))
}

fn checked_id(id: &str, prefix: &str, what: &str) -> Result<()> {
    let digits = id.strip_prefix(prefix).unwrap_or_default();
    if digits.is_empty() || digits.len() > 12 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(CommandError::new(
            "unknot_bad_id",
            format!("{id:?} is not {what}"),
        ));
    }
    Ok(())
}

/// A node id Unknot printed, handed back by the window to open it.
fn checked_node(id: &str) -> Result<()> {
    if id.is_empty() || id.len() > 4096 || id.contains('\0') || id.starts_with('-') {
        return Err(CommandError::new(
            "unknot_bad_id",
            format!("{id:?} is not an Unknot node id"),
        ));
    }
    Ok(())
}

/// The map's status and the Unknot that gave it.
pub fn status(root: &Path) -> Result<UnknotStatus> {
    let program = Program::find(root)?;
    let (map, status) = program.status(root)?;
    let rows = |key: &str| status[key].as_array().cloned().unwrap_or_default();
    Ok(UnknotStatus {
        map,
        mode: status["mode"].as_str().map(str::to_string),
        active_run: status["active_run"].clone(),
        campaigns: rows("campaigns")
            .iter()
            .map(|c| UnknotCampaignRow {
                id: text(&c["id"]),
                status: text(&c["status"]),
                objective: text(&c["objective"]),
            })
            .collect(),
        slices: rows("slices")
            .iter()
            .map(|s| UnknotSliceRow {
                id: text(&s["id"]),
                campaign_id: text(&s["campaign_id"]),
                state: text(&s["state"]),
                risk: text(&s["risk"]),
            })
            .collect(),
    })
}

/// Who imports or calls `path`, and, where `expand` names one of them, that importer's
/// provenance (one `graph node`, on the person's click).
pub fn reach(
    root: &Path,
    checkouts: &[PathBuf],
    path: &str,
    expand: Option<&str>,
) -> Result<UnknotReach> {
    let path = project_path(root, checkouts, path)?;
    if let Some(id) = expand {
        checked_node(id)?;
    }
    let program = Program::find(root)?;
    let (map, _) = program.status(root)?;
    let neighbourhood = match program.json(
        &["graph", "neighbourhood"],
        &["--depth", "1", "--type", "IMPORTS,CALLS"],
        root,
        &[&path],
        UNKNOT_READ_BOUND,
    ) {
        Ok(value) => value,
        Err(e)
            if e.code == "unknot_refused"
                && e.message.contains("UK_SCHEMA_INVALID: no such node") =>
        {
            return Ok(UnknotReach {
                map,
                path,
                outside_map: true,
                importers: Vec::new(),
                edge_count: 0,
                cut: false,
                hub: None,
                expanded: None,
            })
        }
        Err(e) => return Err(e),
    };
    let (roots, importers, edge_count, cut) = read_neighbourhood(&neighbourhood);
    // Unknot answers a path it does not hold with the nearest module of that name, `src/b.ts` for
    // `b.ts`; those importers are another file's.
    if roots != [format!("module:{path}")] {
        return Ok(UnknotReach {
            map,
            path,
            outside_map: true,
            importers: Vec::new(),
            edge_count: 0,
            cut: false,
            hub: None,
            expanded: None,
        });
    }
    let hubs = program.json(&["graph", "hubs"], &[], root, &[], UNKNOT_READ_BOUND)?;
    let fan_in = hubs["fan_in"].as_array().cloned().unwrap_or_default();
    let hub = fan_in
        .iter()
        .position(|h| roots.contains(&text(&h["id"])))
        .map(|at| UnknotHubRank {
            rank: at + 1,
            listed: fan_in.len(),
            edge_type: text(&hubs["edge_type"]),
        });
    let expanded = match expand {
        None => None,
        Some(id) if !importers.iter().any(|i| i == id) => {
            return Err(CommandError::new(
                "unknot_bad_id",
                format!("{id:?} is not among the importers Unknot listed for {path}"),
            ))
        }
        Some(id) => Some(UnknotExpanded {
            id: id.to_string(),
            provenance: node_provenance(&program, root, id)?,
        }),
    };
    Ok(UnknotReach {
        map,
        path,
        outside_map: false,
        importers,
        edge_count,
        cut,
        hub,
        expanded,
    })
}

/// The neighbourhood's roots, the ids whose `IMPORTS` or `CALLS` edge ends at a root, the full
/// edge count, and whether Unknot cut the list (edges at `--limit`, nodes at its cap).
fn read_neighbourhood(neighbourhood: &Value) -> (Vec<String>, Vec<String>, u64, bool) {
    let roots: Vec<String> = neighbourhood["roots"]
        .as_array()
        .map(|r| r.iter().map(text).collect())
        .unwrap_or_default();
    let edges = neighbourhood["edges"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut importers: Vec<String> = Vec::new();
    for edge in &edges {
        let kind = text(&edge["type"]);
        let (from, to) = (text(&edge["from"]), text(&edge["to"]));
        if (kind == "IMPORTS" || kind == "CALLS")
            && roots.contains(&to)
            && !importers.contains(&from)
        {
            importers.push(from);
        }
    }
    let edge_count = neighbourhood["edge_count"]
        .as_u64()
        .unwrap_or(edges.len() as u64);
    let cut = neighbourhood["capped"].as_bool().unwrap_or(false) || edge_count > edges.len() as u64;
    (roots, importers, edge_count, cut)
}

#[doc(hidden)]
pub fn reach_from_answer_for_tests(answer: &str) -> UnknotReach {
    let (_, importers, edge_count, cut) =
        read_neighbourhood(&serde_json::from_str(answer).unwrap_or_default());
    UnknotReach {
        map: UnknotMap {
            version: String::new(),
            mapped_commit: None,
            head: None,
            stale: false,
        },
        path: String::new(),
        outside_map: false,
        importers,
        edge_count,
        cut,
        hub: None,
        expanded: None,
    }
}

#[doc(hidden)]
pub fn node_provenance_for_tests(root: &Path, id: &str) -> Result<Option<Vec<UnknotProvenance>>> {
    node_provenance(&Program::find(root)?, root, id)
}

#[doc(hidden)]
pub fn status_with_for_tests(program: &Path, root: &Path, bound: Duration) -> Result<()> {
    let program = Program {
        path: program.to_path_buf(),
        search: Default::default(),
    };
    program.json(&["status"], &[], root, &[], bound).map(drop)
}

/// `graph node <id>`'s provenance, or `None` for a node Unknot does not hold: 0.3.3 printed
/// `no node <id>` as text with exit 0, 0.5.1 answers `UK_NOT_FOUND` with exit 1.
fn node_provenance(
    program: &Program,
    root: &Path,
    id: &str,
) -> Result<Option<Vec<UnknotProvenance>>> {
    let (code, out) = program.run(&["graph", "node"], &[], root, &[id], UNKNOT_READ_BOUND)?;
    if code == 0
        && String::from_utf8_lossy(&out)
            .trim_start()
            .starts_with("no node ")
    {
        return Ok(None);
    }
    let node = match read_answer(&["graph", "node"], code, &out) {
        Ok(node) => node,
        Err(e) if e.message.contains("UK_NOT_FOUND") => return Ok(None),
        Err(e) => return Err(e),
    };
    Ok(Some(
        node["provenance"]
            .as_array()
            .map(|rows| {
                rows.iter()
                    .map(|p| UnknotProvenance {
                        source_type: text(&p["source_type"]),
                        source_ref: text(&p["source_ref"]),
                        extractor: text(&p["extractor"]),
                        confidence: text(&p["confidence"]),
                    })
                    .collect()
            })
            .unwrap_or_default(),
    ))
}

/// Hubs and cycles: reads, which start no Unknot run.
pub fn architecture(root: &Path) -> Result<UnknotArchitecture> {
    let program = Program::find(root)?;
    let (map, _) = program.status(root)?;
    let hubs = program.json(&["graph", "hubs"], &[], root, &[], UNKNOT_READ_BOUND)?;
    let (code, out) = program.run(&["graph", "cycles"], &[], root, &[], UNKNOT_READ_BOUND)?;
    // An array, which `read_answer` would refuse as no object; its envelope is still an object.
    let cycles: Vec<Value> = match serde_json::from_slice::<Value>(&out) {
        Ok(Value::Array(cycles)) if code == 0 => cycles,
        _ => {
            read_answer(&["graph", "cycles"], code, &out)?;
            return Err(CommandError::new(
                "unknot_unreadable",
                "`unknot graph cycles` did not answer a list",
            ));
        }
    };
    Ok(UnknotArchitecture {
        map,
        edge_type: text(&hubs["edge_type"]),
        hubs: hubs["fan_in"]
            .as_array()
            .map(|rows| {
                rows.iter()
                    .map(|h| UnknotHub {
                        id: text(&h["id"]),
                        n: h["n"].as_u64().unwrap_or(0),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        cycles,
    })
}

/// `explain <F-id>`: Unknot's ten answers in its numbering, and its alternatives.
pub fn explain(root: &Path, finding: &str) -> Result<UnknotExplain> {
    checked_id(finding, "F-", "an Unknot finding id")?;
    let program = Program::find(root)?;
    let (map, _) = program.status(root)?;
    let explained = program.json(&["explain"], &[], root, &[finding], UNKNOT_READ_BOUND)?;
    let mut answers: Vec<(u32, UnknotAnswer)> = explained
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(key, answer)| {
            let (number, _) = key.split_once('_')?;
            let number: u32 = number.parse().ok()?;
            Some((
                number,
                UnknotAnswer {
                    key: key.clone(),
                    answer: answer.clone(),
                },
            ))
        })
        .collect();
    // The JSON object's own order is not kept by the parse: Unknot's numbering is the order.
    answers.sort_by_key(|(number, _)| *number);
    Ok(UnknotExplain {
        map,
        id: finding.to_string(),
        answers: answers.into_iter().map(|(_, a)| a).collect(),
        alternatives: explained["alternatives"].clone(),
    })
}

/// `diagnose`, which starts and ends an Unknot run and records its findings in `.unknot/`: only
/// ever from the person's press.
pub fn diagnose(root: &Path) -> Result<UnknotDiagnosis> {
    let program = Program::find(root)?;
    let (map, _) = program.status(root)?;
    let diagnosed = program.json(&["diagnose"], &[], root, &[], DIAGNOSE_BOUND)?;
    let findings = diagnosed["findings"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|f| UnknotFinding {
            id: text(&f["id"]),
            title: text(&f["title"]),
            kind: text(&f["kind"]),
            risk: text(&f["risk"]),
            priority: f["priority"]["score"].as_f64(),
            evidence: f["evidence"]
                .as_array()
                .map(|rows| {
                    rows.iter()
                        .map(|e| UnknotEvidence {
                            label: text(&e["label"]),
                            summary: text(&e["summary"]),
                            source_ref: e["source_ref"].as_str().map(str::to_string),
                        })
                        .collect()
                })
                .unwrap_or_default(),
        })
        .collect();
    Ok(UnknotDiagnosis {
        map,
        ran_at: chrono::Utc::now(),
        findings,
    })
}

/// The body line a slice's Task carries, which is how a Task is known to be a slice's.
pub fn slice_line(slice: &str, campaign: &str) -> String {
    format!("From Unknot slice {slice} of {campaign}")
}

/// The slice a Task's body names in its first line, with its campaign.
pub fn slice_of(body: &str) -> Option<(String, String)> {
    let rest = body.lines().next()?.strip_prefix("From Unknot slice ")?;
    let (slice, campaign) = rest.split_once(" of ")?;
    let campaign = campaign.trim_end();
    checked_slice(slice).ok()?;
    checked_id(campaign, "CMP-", "").ok()?;
    Some((slice.to_string(), campaign.to_string()))
}

/// Why Approve and merge on `slice` of `campaign` waits, from Unknot's status, or `None` where
/// Unknot says the slice is `ACCEPTED`. A slice of the same id in another campaign is not it.
pub fn approval_hold(status: Result<UnknotStatus>, slice: &str, campaign: &str) -> Option<String> {
    match status {
        Ok(status) => match status
            .slices
            .iter()
            .find(|s| s.id == slice && s.campaign_id == campaign)
        {
            Some(s) if s.state == "ACCEPTED" => None,
            Some(s) => Some(format!(
                "Unknot says {slice} of {campaign} is {}, not ACCEPTED.",
                s.state
            )),
            None => Some(format!("Unknot lists no slice {slice} of {campaign}.")),
        },
        Err(e) => Some(format!(
            "Unknot could not say whether {slice} of {campaign} is ACCEPTED: {}",
            e.message
        )),
    }
}

/// What a verdict's note says when the person approved a slice Unknot had not accepted.
pub fn override_marker(slice: &str, campaign: &str) -> String {
    format!("Approved over Unknot ({slice} of {campaign})")
}

/// `plan show <CMP-id>`, with the Tasks the plan gate would file for its slices.
pub fn campaign(root: &Path, id: &str) -> Result<UnknotCampaign> {
    checked_id(id, "CMP-", "an Unknot campaign id")?;
    let program = Program::find(root)?;
    let (map, _) = program.status(root)?;
    let shown = program.json(&["plan", "show"], &[], root, &[id], UNKNOT_READ_BOUND)?;
    let body = &shown["campaign"];
    let slices: Vec<UnknotPlannedSlice> = shown["slices"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|s| UnknotPlannedSlice {
            id: text(&s["id"]),
            state: text(&s["state"]),
            risk: text(&s["risk"]),
            objective: text(&s["objective"]),
        })
        .collect();
    let proposed = slices
        .iter()
        .map(|s| UnknotProposed {
            title: format!("{}: {}", s.id, s.objective),
            body: slice_line(&s.id, id),
        })
        .collect();
    Ok(UnknotCampaign {
        map,
        id: id.to_string(),
        objective: text(&body["objective"]),
        selected: body["selected"].clone(),
        alternatives: body["alternatives"].clone(),
        rationale: body["rationale"].clone(),
        slices,
        proposed,
        plan_id: format!("unknot:{id}"),
    })
}

/// The Spec file a campaign becomes: its objective, what Unknot selected, the alternatives and
/// the rationale, each as Unknot wrote it.
pub fn campaign_spec_text(campaign: &UnknotCampaign) -> String {
    let line = |value: &Value| match value {
        Value::Null => "none".to_string(),
        other => text(other),
    };
    let alternatives = match &campaign.alternatives {
        Value::Array(items) if !items.is_empty() => items
            .iter()
            .map(|a| format!("- {}", text(a)))
            .collect::<Vec<_>>()
            .join("\n"),
        other => format!("- {}", line(other)),
    };
    let slices = campaign
        .slices
        .iter()
        .map(|s| format!("- {} ({}, {}): {}", s.id, s.state, s.risk, s.objective))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "---\ntitle: {title:?}\n---\n\n# {objective}\n\nUnknot campaign {id}, per unknot {version} at \
         {commit}. Each slice is approved in Unknot, at a terminal: `unknot approve <slice>`.\n\n\
         ## Selected\n\n{selected}\n\n## Alternatives\n\n{alternatives}\n\n## Rationale\n\n\
         {rationale}\n\n## Slices\n\n{slices}\n",
        title = campaign.objective,
        objective = campaign.objective,
        id = campaign.id,
        version = campaign.map.version,
        commit = campaign.map.mapped_commit.as_deref().unwrap_or("an unknown commit"),
        selected = line(&campaign.selected),
        rationale = line(&campaign.rationale),
    )
}

/// A regular file in a held directory, refused when it is a link or anything else, and read to
/// [`MAX_BUNDLE_FILE`]. Opened relative to the directory's descriptor and checked on the open
/// file, so a directory or file swapped after it was chosen is not what is read.
fn bundle_file(dir: &CheckedDir, name: &str) -> Result<String> {
    let path = dir.path().join(name);
    let refuse = |why: &str| {
        CommandError::new(
            "unknot_bundle_refused",
            format!(
                "{}: {why}; Tervin reads only regular files in a bundle",
                path.display()
            ),
        )
    };
    let opened = dir
        .open_file(std::ffi::OsStr::new(name))
        .map_err(|e| refuse(&e.to_string()))?;
    let meta = opened.metadata().map_err(|e| refuse(&e.to_string()))?;
    if !meta.is_file() {
        return Err(refuse("not a regular file"));
    }
    if meta.len() > MAX_BUNDLE_FILE {
        return Err(refuse("larger than Tervin reads"));
    }
    let mut bytes = Vec::new();
    use std::io::Read;
    opened
        .take(MAX_BUNDLE_FILE)
        .read_to_end(&mut bytes)
        .map_err(|e| refuse(&e.to_string()))?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// The newest bundle Unknot's verifier wrote for `slice`: the run whose `manifest.json` names
/// it, in `<root>/.unknot/runs/<run-id>/`, where the directory's name is the manifest's run id.
/// Each directory is opened below `root` refusing a link at any step, and held.
pub fn find_bundle(root: &Path, slice: &str) -> Result<(String, CheckedDir)> {
    checked_slice(slice)?;
    let runs_path = root.join(".unknot").join("runs");
    let runs = CheckedDir::open(root, &runs_path).map_err(|e| {
        CommandError::new("unknot_no_bundle", format!("{}: {e}", runs_path.display()))
    })?;
    let names = runs.names().map_err(|e| {
        CommandError::new("unknot_no_bundle", format!("{}: {e}", runs_path.display()))
    })?;
    let mut newest: Option<(String, String, CheckedDir)> = None;
    for name in names {
        let Some(name) = name.to_str().map(str::to_string) else {
            continue;
        };
        // A link here is refused by the open, and skipped.
        let Ok(dir) = CheckedDir::open(root, &runs_path.join(&name)) else {
            continue;
        };
        let Ok(manifest) = bundle_file(&dir, "manifest.json") else {
            continue;
        };
        let Ok(manifest) = serde_json::from_str::<Value>(&manifest) else {
            continue;
        };
        if manifest["run_id"].as_str() != Some(name.as_str())
            || manifest["slice_id"].as_str() != Some(slice)
        {
            continue;
        }
        let created = text(&manifest["created_at"]);
        if newest.as_ref().is_none_or(|(at, _, _)| created > *at) {
            newest = Some((created, name, dir));
        }
    }
    newest.map(|(_, name, dir)| (name, dir)).ok_or_else(|| {
        CommandError::new(
            "unknot_no_bundle",
            format!("Unknot has written no proof bundle for {slice}"),
        )
    })
}

fn checked_slice(slice: &str) -> Result<()> {
    let digits = ["UK-", "UK-DB-", "UK-INFRA-"]
        .iter()
        .filter_map(|p| slice.strip_prefix(p))
        .find(|rest| {
            !rest.is_empty() && rest.len() <= 12 && rest.bytes().all(|b| b.is_ascii_digit())
        });
    if digits.is_none() {
        return Err(CommandError::new(
            "unknot_bad_id",
            format!("{slice:?} is not an Unknot slice id"),
        ));
    }
    Ok(())
}

/// Read a bundle's four files.
pub fn read_bundle(run_id: &str, dir: &CheckedDir, slice: &str) -> Result<UnknotBundle> {
    let verification: Value = serde_json::from_str(&bundle_file(dir, "verification.json")?)
        .map_err(|e| {
            CommandError::new(
                "unknot_unreadable",
                format!("{}: {e}", dir.path().join("verification.json").display()),
            )
        })?;
    let obligations = verification["obligations"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|o| UnknotObligation {
            id: text(&o["id"]),
            kind: text(&o["kind"]),
            status: text(&o["status"]),
            evidence: o["evidence"].clone(),
            human: o["human"].as_bool().unwrap_or(false),
            description: text(&o["description"]),
        })
        .collect();
    Ok(UnknotBundle {
        run_id: run_id.to_string(),
        slice_id: slice.to_string(),
        path: format!(".unknot/runs/{run_id}"),
        diff: bundle_file(dir, "diff.patch")?,
        obligations,
        uncertainties: bundle_file(dir, "uncertainties.md")?,
        recovery: bundle_file(dir, "recovery.md")?,
        recorded: false,
    })
}

/// One writer at a time, so two reads of one bundle cannot both find no row and both write one.
static RECORDING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Read the newest bundle for `slice` and record it once in the ledger: a sealed Run whose actor
/// is `External { tool: "unknot" }`, drawn self-reported, with the bundle's path as its intent.
pub fn bundle(root: &Path, ledger: &block_engine::Store, slice: &str) -> Result<UnknotBundle> {
    let (run_id, dir) = find_bundle(root, slice)?;
    let mut read = read_bundle(&run_id, &dir, slice)?;
    let _one = RECORDING.lock().unwrap_or_else(|p| p.into_inner());
    let unknot = block_engine::run::Actor::External {
        tool: "unknot".to_string(),
    };
    // Canonical, so two spellings of one project are one bundle and one row.
    let root_text = crate::work::project_key(root);
    // shortcut: walks the whole ledger, once per bundle read on a press; a query by intent in
    // block-engine when a ledger is large enough for this to be felt.
    let seen = ledger
        .all_runs()
        .map_err(|e| CommandError::new("ledger_unreadable", e))?
        .iter()
        .any(|sealed| {
            sealed.run.actor == unknot
                && sealed.run.intent == read.path
                && sealed.run.repo_root.as_deref() == Some(root_text.as_str())
        });
    if !seen {
        let now = chrono::Utc::now();
        let passed = !read.obligations.is_empty()
            && read
                .obligations
                .iter()
                // Unknot's verifier writes `pass`; `passed` is the word in spec 021's plan.
                .all(|o| o.status == "pass" || o.status == "passed");
        ledger
            .append_run(&block_engine::run::Run {
                id: tervin_core::RunId::new(),
                parent_id: None,
                actor: unknot,
                intent: read.path.clone(),
                cwd: root_text.clone(),
                repo_root: Some(root_text),
                worktree: None,
                branch: None,
                started_at: now,
                ended_at: now,
                exit_code: None,
                outcome: if passed {
                    block_engine::run::Outcome::Ok
                } else {
                    block_engine::run::Outcome::Unobserved
                },
                gate: block_engine::run::Gate::Observed,
                thread_id: None,
                block_id: None,
                cost_json: None,
                task_id: None,
                spec_hash: None,
                role_id: None,
                role_name: None,
            })
            .map_err(|e| CommandError::new("ledger_unwritable", e))?;
        read.recorded = true;
    }
    Ok(read)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_from_the_window_is_asked_relative_to_the_root_and_never_outside_it() {
        let root = Path::new("/p/proj");
        let trees = [PathBuf::from("/w/t1/proj")];
        assert_eq!(project_path(root, &trees, "./b.ts").unwrap(), "b.ts");
        assert_eq!(
            project_path(root, &trees, "/p/proj/src/b.ts").unwrap(),
            "src/b.ts"
        );
        assert_eq!(
            project_path(root, &trees, "/w/t1/proj/b.ts").unwrap(),
            "b.ts"
        );
        for bad in [
            "",
            "../x",
            "/etc/passwd",
            "/p/proj",
            "/w/t1/b.ts",
            "a/../../x",
            "a\0b",
        ] {
            assert!(
                project_path(root, &trees, bad).is_err(),
                "{bad:?} was asked of Unknot"
            );
        }
    }

    #[test]
    fn ids_from_the_window_are_checked_before_they_reach_argv() {
        assert!(checked_id("F-0001", "F-", "x").is_ok());
        assert!(checked_id("CMP-12", "CMP-", "x").is_ok());
        for bad in ["F-", "F-1x", "--help", "F-1 --json", "CMP-1"] {
            assert!(checked_id(bad, "F-", "x").is_err(), "{bad:?}");
        }
        assert!(checked_slice("UK-0001").is_ok());
        assert!(checked_slice("UK-DB-3").is_ok());
        assert!(checked_slice("UK-../x").is_err());
        assert!(checked_node("--help").is_err());
    }

    #[test]
    fn a_value_from_the_window_goes_after_the_double_dash() {
        let program = Program {
            path: "/bin/unknot".into(),
            search: Default::default(),
        };
        let command = program.command(&["graph", "node"], &[], Path::new("/p"), &["--help"]);
        let args: Vec<_> = command
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            ["graph", "node", "--json", "--cwd", "/p", "--", "--help"]
        );
    }

    #[test]
    fn exit_codes_one_two_and_three_are_kept_apart() {
        let envelope =
            |code: &str| format!(r#"{{"error":{{"code":"{code}","message":"m"}}}}"#).into_bytes();
        let code = |exit, uk: &str| {
            read_answer(&["status"], exit, &envelope(uk))
                .unwrap_err()
                .code
        };
        assert_eq!(code(1, "UK_SCHEMA_INVALID"), "unknot_refused");
        assert_eq!(code(2, "UK_USAGE"), "unknot_usage");
        assert_eq!(code(3, "UK_POLICY_DENIED"), "unknot_denied");
        assert_eq!(code(1, "UK_NOT_INITIALIZED"), "unknot_not_initialized");
        assert_eq!(
            read_answer(&["status"], 0, b"not json").unwrap_err().code,
            "unknot_unreadable"
        );
    }

    #[test]
    fn an_accepted_slice_of_another_campaign_does_not_release_the_approve() {
        let status = |campaign: &str, state: &str| {
            Ok(UnknotStatus {
                map: UnknotMap {
                    version: "0.5.1".into(),
                    mapped_commit: None,
                    head: None,
                    stale: false,
                },
                mode: None,
                active_run: Value::Null,
                campaigns: Vec::new(),
                slices: vec![UnknotSliceRow {
                    id: "UK-0001".into(),
                    campaign_id: campaign.into(),
                    state: state.into(),
                    risk: "low".into(),
                }],
            })
        };
        assert_eq!(
            approval_hold(status("CMP-1", "ACCEPTED"), "UK-0001", "CMP-1"),
            None
        );
        assert!(approval_hold(status("CMP-2", "ACCEPTED"), "UK-0001", "CMP-1").is_some());
        assert!(approval_hold(status("CMP-1", "VERIFIED"), "UK-0001", "CMP-1").is_some());
        let unread = approval_hold(
            Err(CommandError::new("unknot_not_initialized", "no map")),
            "UK-0001",
            "CMP-1",
        );
        assert!(unread.is_some_and(|why| why.contains("could not say")));
    }

    #[test]
    fn a_slice_tasks_body_line_names_its_slice_and_campaign() {
        let line = slice_line("UK-0002", "CMP-1");
        assert_eq!(
            slice_of(&format!("{line}\nmore")),
            Some(("UK-0002".into(), "CMP-1".into()))
        );
        assert_eq!(slice_of("Something else"), None);
        assert_eq!(slice_of("From Unknot slice notes of yesterday"), None);
    }
}
