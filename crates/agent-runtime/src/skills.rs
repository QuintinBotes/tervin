//! Agent Skills on this machine and in this project: found, parsed, fingerprinted, never run.
//!
//! A skill is "a directory containing, at minimum, a `SKILL.md` file" whose YAML frontmatter
//! carries a `name` and a `description` (<https://agentskills.io/specification>, read
//! 2026-11-19). Hosts load them themselves, from directories each documents. This module says
//! which folders are there, which hosts are documented to read the directory each one is in,
//! and what bytes it holds, so that a person can consent to a project's skills by their bytes
//! (spec 038). `specs/038-agent-skills/research.md` is where every claim in the table below was
//! read or observed.
//!
//! **It reads and parses, and nothing else.** No file in a skill folder is executed, copied,
//! linked or sent by this module or by anything that reads its answer: a skill's `scripts/` are
//! counted, never run. `no_route_here_writes_or_runs_anything` fails the build on a write route
//! or a process route above the tests.
//!
//! **A host with no row claims no skill.** [`HOST_SKILL_DIRS`] is one row per host and
//! directory, each citing where it was read and when. A runtime with no row answers
//! [`Loadability::NotConfirmed`], which is the honest answer for a host whose directories
//! nobody checked.
//!
//! **A project's skills follow no link; the user's own do.** A project's arrive with
//! `git clone` from whoever wrote them, and a committed link at `~/.ssh` would put a file the
//! clone never brought into the listing and the digest, which is the reason `.tervin/` is read
//! the same way (`block_engine::workspace_dir`). The user's directories are the user's, and
//! skill installers link into them as a matter of course, so a link there is followed. The walk
//! of a project checks each entry without following it and opens each file with
//! `O_NOFOLLOW`; what that does not cover is a directory swapped for a link between the check
//! and the read, by something already running on this machine.
//!
//! **What is not searched**, each named in research.md: Claude Code's enterprise, nested,
//! `--add-dir`, plugin and claude.ai-synced skills, Codex's `/etc/codex/skills` and
//! `$CODEX_HOME/skills` (observed read, undocumented, and moved by an environment variable),
//! Gemini CLI's extension skills, and every parent directory between the project and its
//! repository root.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// Where a skill directory is, relative to the home or the project root.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    /// Under the user's home directory.
    User,
    /// Under the project root, so it arrived with the project.
    Project,
}

/// One directory one host is documented, or was observed, to load skills from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct HostDir {
    /// Tervin's runtime id for the host, as the registry names it.
    pub runtime_id: &'static str,
    /// The host's name, for a sentence.
    pub host: &'static str,
    pub scope: Scope,
    /// Relative to the home or the project root.
    pub dir: &'static str,
    /// The vendor page this row was read from, or the observation it was taken from.
    pub source: &'static str,
    /// When, as a date.
    pub read: &'static str,
}

/// Which directories each host reads skills from, and where Tervin read that.
///
/// The one list: the directories [`discover`] searches are this table's, and a host's
/// loadability is read from its rows. A row is added only with a page or an observation to
/// cite, and a host with none claims nothing.
pub const HOST_SKILL_DIRS: &[HostDir] = &[
    HostDir {
        runtime_id: "claude-code",
        host: "Claude Code",
        scope: Scope::User,
        dir: ".claude/skills",
        source: CLAUDE_CODE_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "claude-code",
        host: "Claude Code",
        scope: Scope::Project,
        dir: ".claude/skills",
        source: CLAUDE_CODE_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "codex",
        host: "Codex",
        scope: Scope::User,
        dir: ".agents/skills",
        source: CODEX_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "codex",
        host: "Codex",
        scope: Scope::Project,
        dir: ".agents/skills",
        source: CODEX_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "gemini-acp",
        host: "Gemini CLI",
        scope: Scope::User,
        dir: ".gemini/skills",
        source: GEMINI_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "gemini-acp",
        host: "Gemini CLI",
        scope: Scope::User,
        dir: ".agents/skills",
        source: GEMINI_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "gemini-acp",
        host: "Gemini CLI",
        scope: Scope::Project,
        dir: ".gemini/skills",
        source: GEMINI_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "gemini-acp",
        host: "Gemini CLI",
        scope: Scope::Project,
        dir: ".agents/skills",
        source: GEMINI_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "copilot-acp",
        host: "Copilot CLI",
        scope: Scope::User,
        dir: ".copilot/skills",
        source: COPILOT_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "copilot-acp",
        host: "Copilot CLI",
        scope: Scope::User,
        dir: ".agents/skills",
        source: COPILOT_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "copilot-acp",
        host: "Copilot CLI",
        scope: Scope::Project,
        dir: ".github/skills",
        source: COPILOT_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "copilot-acp",
        host: "Copilot CLI",
        scope: Scope::Project,
        dir: ".claude/skills",
        source: COPILOT_PAGE,
        read: READ_ON,
    },
    HostDir {
        runtime_id: "copilot-acp",
        host: "Copilot CLI",
        scope: Scope::Project,
        dir: ".agents/skills",
        source: COPILOT_PAGE,
        read: READ_ON,
    },
];

const READ_ON: &str = "2026-11-19";
const CLAUDE_CODE_PAGE: &str = "https://code.claude.com/docs/en/skills";
const CODEX_PAGE: &str = "https://developers.openai.com/codex/skills";
const GEMINI_PAGE: &str = "https://geminicli.com/docs/cli/skills";
const COPILOT_PAGE: &str = "https://docs.github.com/en/copilot/concepts/agents/about-agent-skills";

/// Largest `SKILL.md` read.
///
/// The bound `.tervin/` uses for a document a person typed, for its reason
/// (`block_engine::workspace_dir::MAX_MEMBER_BYTES`): the specification asks for a `SKILL.md`
/// "under 500 lines", and 256 KiB is far past that and small enough to hold.
pub const MAX_SKILL_MD_BYTES: u64 = block_engine::workspace_dir::MAX_MEMBER_BYTES;

/// Largest other file read in a skill folder.
///
/// Every other file is hashed as it is read and never held, so the bound is on time rather
/// than memory. A skill bundles scripts, references and small assets; 8 MiB is past any of
/// those and bounds what one generated or hostile file can cost a listing to a fraction of a
/// second.
pub const MAX_SKILL_FILE_BYTES: u64 = 8 * 1024 * 1024;

/// Most bytes read in one listing, per scope: once for the user's directories and once for the
/// project's.
///
/// The per-file and per-folder bounds still multiply out to gigabytes over a directory of
/// folders (spec 038 review round 1, B1). SHA-256 runs at a few hundred megabytes a second on
/// this hardware, so 64 MiB keeps a listing well under a second while holding dozens of skills
/// with their assets. Past it, each folder left is a problem saying so. Per scope, so the
/// user's own files can never push a project's out of the listing (round 2, C-5). Every byte
/// read is taken from it, including those of a read that was then refused (round 2, B-2).
pub const MAX_BYTES_PER_LISTING: u64 = 64 * 1024 * 1024;

/// Most files read in one skill folder.
///
/// The bound `.tervin/` uses, for its reason (`workspace_dir::MAX_MEMBERS`): a committed folder
/// costs a review per file, and a few hundred is past anything written by hand.
pub const MAX_FILES_PER_SKILL: usize = 512;

/// How far below a skill folder to look.
///
/// The client guide's own suggestion for a walk is "max depth of 4-6 levels"
/// (agentskills.io, "How to add skills support to your agent"); six is its upper end.
pub const MAX_SKILL_DEPTH: usize = 6;

/// Most skill folders read in one skills directory.
///
/// Codex keeps its whole skill list to "at most 2% of the model's context window, or 8,000
/// characters" (developers.openai.com/codex/skills), and the specification puts one skill's
/// listing at about 100 tokens, so no host offers a few hundred usefully. Past this the
/// directory is read as [`DirState::Partial`] and says so.
pub const MAX_SKILLS_PER_DIR: usize = 256;

/// Most entries looked at in one skills directory, skill folders or not, and in one skill
/// folder's walk, directories included.
///
/// The client guide's "max 2000 directories" for a walk. Without it a clone holding a hundred
/// thousand folders with no `SKILL.md` in any is listed, sorted and probed whole (review round
/// 1, B1), and one skill holding a hundred thousand empty directories is queued whole before a
/// file is counted (round 2, B-1). Past it a directory is [`DirState::Partial`] and a skill
/// folder is a problem.
pub const MAX_ENTRIES_PER_DIR: usize = 2000;

/// Folder names Claude Code skips in its personal and project directories, so a folder of
/// one of these names is not claimed for it: "Reserved name `synced`" and "Reserved name
/// `anthropic-skills`" (<https://code.claude.com/docs/en/skills>, read 2026-11-19). The
/// second also reserves the `anthropic-skills:` namespace, which no name Tervin offers can
/// reach, since [`name_rule`] refuses a colon (review round 2, B-4).
fn claude_code_skips(name: &str) -> bool {
    name == "synced" || name == "anthropic-skills"
}

/// A path, serialised as text. Not every path is UTF-8, and one that is not would otherwise
/// fail the whole answer's serialisation and lose every other row (review round 1, B3).
fn lossy<S: serde::Serializer>(path: &Path, to: S) -> Result<S::Ok, S::Error> {
    to.serialize_str(&path.to_string_lossy())
}

/// One skill folder that parsed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Skill {
    pub name: String,
    pub description: String,
    /// The folder, absolute.
    #[serde(serialize_with = "lossy")]
    pub folder: PathBuf,
    pub scope: Scope,
    /// The skills directory it was found in, relative to the home or the project root.
    pub dir: &'static str,
    /// The runtimes whose rows in [`HOST_SKILL_DIRS`] cover that directory.
    pub read_by: Vec<&'static str>,
    /// Every file read, by path relative to the folder, in the order they were digested.
    pub files: Vec<SkillFile>,
    /// How many of `files` are under `scripts/`. Counted; none is ever run.
    pub script_count: usize,
    /// The frontmatter as written, between its fences. Shown, never interpreted beyond
    /// `name` and `description`.
    pub frontmatter: String,
    /// SHA-256, lowercase hex, over every file in `files`, keyed by its relative path.
    pub digest: String,
}

/// A file in a skill folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkillFile {
    /// Relative to the skill folder, with `/` between components.
    pub path: String,
    pub bytes: u64,
}

/// A skill folder that could not be listed as a skill, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Problem {
    #[serde(serialize_with = "lossy")]
    pub path: PathBuf,
    pub scope: Scope,
    pub reason: String,
}

/// What one searched directory held.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum DirState {
    Absent,
    Read,
    /// [`MAX_SKILLS_PER_DIR`] or [`MAX_ENTRIES_PER_DIR`] stopped the walk, so its skills are
    /// listed in part.
    Partial,
    Unreadable {
        detail: String,
    },
    /// A user directory that resolves inside the open project, as a home opened as a project
    /// does. Read once, as the project's, by the project's rules (review round 1, B2).
    InsideProject,
}

/// One directory [`discover`] looked in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Searched {
    pub scope: Scope,
    #[serde(serialize_with = "lossy")]
    pub dir: PathBuf,
    #[serde(flatten)]
    pub state: DirState,
}

/// Everything [`discover`] found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Discovered {
    pub skills: Vec<Skill>,
    pub problems: Vec<Problem>,
    pub searched: Vec<Searched>,
    /// SHA-256, lowercase hex, over every project directory's state, every project skill's
    /// digest and every project problem, keyed by path relative to the project root. What a
    /// consent to this project's skills is recorded against.
    pub project_digest: String,
    /// Whether every project skill folder was read whole and parsed: no project directory
    /// partial or unreadable, and no project problem. Only then does `project_digest` cover
    /// every byte of every skill folder in the project, so only then can consent be asked.
    pub project_whole: bool,
}

/// Whether a host can load a skill, as far as Tervin can say.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Loadability {
    /// In a directory this host is documented to read.
    FoundInDocumentedDir,
    /// This host has rows, and none of them covers this skill.
    NotInDirThisHostReads,
    /// No row says where this host loads skills from.
    NotConfirmed,
}

/// Search every directory [`HOST_SKILL_DIRS`] names, under `home` and `project_root`.
///
/// `home` is an argument, as it is for `instructions::discover`, so the walk is tested against
/// temporary directories rather than the machine it runs on.
pub fn discover(project_root: &Path, home: &Path) -> Discovered {
    // Absolute, so every path in the answer is, whatever the caller was handed: a relative
    // `HOME` is accepted by the platform's own lookup (review round 3, B-5).
    let project_root = &std::path::absolute(project_root).unwrap_or_else(|_| project_root.into());
    let home = &std::path::absolute(home).unwrap_or_else(|_| home.into());
    let mut out = Discovered {
        skills: Vec::new(),
        problems: Vec::new(),
        searched: Vec::new(),
        project_digest: String::new(),
        project_whole: true,
    };
    let root = std::fs::canonicalize(project_root).ok();
    let home_at = std::fs::canonicalize(home).ok();
    let mut user_budget = MAX_BYTES_PER_LISTING;
    let mut project_budget = MAX_BYTES_PER_LISTING;
    // Every field is length-prefixed, as `workspace_dir`'s fingerprint is, so `ab` beside `c`
    // and `a` beside `bc` are two different digests.
    let mut project = Sha256::new();
    field(&mut project, b"tervin.skills.project:v1");
    for (scope, dir) in searched_dirs() {
        let base = match scope {
            Scope::User => home,
            Scope::Project => project_root,
        };
        let path = base.join(dir);
        // A user directory that lies inside the project, by its path before any link is
        // followed (a home opened as a project) or by where it resolves (a home link into a
        // clone), holds the project's files: it is read by the project's rules and listed as
        // the project's, so no link in it is followed and nothing in it reads as the user's
        // own. One that *is* one of the project's own directories is not read a second time
        // (round 1, B2; round 2, B-3; round 3, B-3 and the home link).
        let (lexical, resolved, twin) = match (scope, &root, &home_at) {
            (Scope::User, Some(root), Some(home_at)) => (
                home_at.join(dir).starts_with(root),
                std::fs::canonicalize(&path).is_ok_and(|at| at.starts_with(root)),
                home_at.join(dir) == root.join(dir)
                    && searched_dirs().contains(&(Scope::Project, dir)),
            ),
            _ => (false, false, false),
        };
        let label = if lexical || resolved {
            Scope::Project
        } else {
            scope
        };
        let (state, read) = if twin {
            (DirState::InsideProject, Vec::new())
        } else {
            let budget = match label {
                Scope::User => &mut user_budget,
                Scope::Project => &mut project_budget,
            };
            read_skills_dir(base, dir, label, label == Scope::User, budget)
        };
        // What lies in the project's tree is the project's, for its digest too; a user link
        // that only resolves there leaves the project's own bytes to the project's pass.
        let folds = scope == Scope::Project || lexical;
        if folds {
            field(&mut project, dir.as_bytes());
            field(&mut project, state_word(&state).as_bytes());
            if matches!(state, DirState::Partial | DirState::Unreadable { .. }) {
                out.project_whole = false;
            }
        }
        for each in read {
            if folds {
                let (at, kind, what) = match &each {
                    Ok(skill) => (&skill.folder, "skill", skill.digest.as_str()),
                    Err(problem) => (&problem.path, "problem", problem.reason.as_str()),
                };
                if each.is_err() {
                    out.project_whole = false;
                }
                // Relative, so the digest is of what the project holds rather than of where it
                // happens to be checked out.
                field(
                    &mut project,
                    at.strip_prefix(project_root)
                        .unwrap_or(at)
                        .to_string_lossy()
                        .as_bytes(),
                );
                field(&mut project, kind.as_bytes());
                field(&mut project, what.as_bytes());
            }
            match each {
                Ok(mut skill) => {
                    // Ownership and readership are two facts: a user directory inside the
                    // project is the project's and still the one its hosts document (B-2).
                    skill.read_by = readers(scope, dir, &skill.name);
                    if skill.scope == Scope::User
                        && root.as_ref().is_some_and(|root| reaches_into(&skill, root))
                    {
                        skill.scope = Scope::Project;
                    }
                    out.skills.push(skill)
                }
                Err(problem) => out.problems.push(problem),
            }
        }
        out.searched.push(Searched {
            scope,
            dir: path,
            state,
        });
    }
    out.project_digest = hex(&project.finalize());
    out
}

/// Whether `runtime_id` can load `skill`, from the table alone.
pub fn loadability(skill: &Skill, runtime_id: &str) -> Loadability {
    if skill.read_by.contains(&runtime_id) {
        Loadability::FoundInDocumentedDir
    } else if HOST_SKILL_DIRS
        .iter()
        .any(|row| row.runtime_id == runtime_id)
    {
        Loadability::NotInDirThisHostReads
    } else {
        Loadability::NotConfirmed
    }
}

/// What a runtime declares about skills, from the table alone (spec 038, FR-006).
///
/// Every adapter's `skills` comes from here, so the capability panel and the table cannot
/// disagree. **`Partial` where the table cites the host**: Settings lists the skills found in
/// the directories its rows name, which is "found where this host is documented to look", not
/// "loaded". A host with no row claims none. `Supported` waits on a host's own report of a
/// skill it used, which no adapter reads.
pub fn capability(runtime_id: &str) -> tervin_core::CapabilityLevel {
    let dirs: Vec<String> = HOST_SKILL_DIRS
        .iter()
        .filter(|row| row.runtime_id == runtime_id)
        .map(|row| match row.scope {
            Scope::User => format!("~/{}", row.dir),
            Scope::Project => format!("the project's {}", row.dir),
        })
        .collect();
    if dirs.is_empty() {
        tervin_core::CapabilityLevel::unsupported(
            "Tervin has not confirmed where this host loads skills from, so it claims none. The \
             host's own documentation names the directories it reads.",
        )
    } else {
        tervin_core::CapabilityLevel::partial(format!(
            "Settings, Agent tools, Skills lists what is in {}, the directories this host is \
             documented to read. Found there, not reported loaded: ask the host which it used.",
            dirs.join(", ")
        ))
    }
}

/// What is wrong with a skill name by the rule Tervin holds names to, if anything.
///
/// **Narrower than the specification, on purpose.** The specification allows "unicode
/// lowercase alphanumeric characters"; Tervin offers only `a-z`, `0-9` and single hyphens
/// inside, because a name is what a launch writes into a prompt line, and a line is no place
/// for whatever characters a stranger typed. A folder outside the rule is a problem that says
/// it is Tervin's rule, and a host may still load it.
pub fn name_rule(name: &str) -> Option<&'static str> {
    if name.is_empty() || name.len() > 64 {
        Some("is not 1 to 64 characters long")
    } else if !name
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        Some("holds a character other than a-z, 0-9 and a hyphen")
    } else if name.starts_with('-') || name.ends_with('-') {
        Some("starts or ends with a hyphen")
    } else if name.contains("--") {
        Some("holds two hyphens in a row")
    } else {
        None
    }
}

/// The table's directories, each once, in the table's order.
fn searched_dirs() -> Vec<(Scope, &'static str)> {
    let mut out: Vec<(Scope, &'static str)> = Vec::new();
    for row in HOST_SKILL_DIRS {
        if !out.contains(&(row.scope, row.dir)) {
            out.push((row.scope, row.dir));
        }
    }
    out
}

fn state_word(state: &DirState) -> String {
    match state {
        DirState::Absent => "absent".into(),
        DirState::Read => "read".into(),
        DirState::Partial => "partial".into(),
        DirState::Unreadable { detail } => format!("unreadable: {detail}"),
        DirState::InsideProject => "inside the project".into(),
    }
}

/// Read every skill folder directly under `base/dir`, in name order, following links only
/// where `follow` says the directory is the user's own.
fn read_skills_dir(
    base: &Path,
    dir: &'static str,
    scope: Scope,
    follow: bool,
    budget: &mut u64,
) -> (DirState, Vec<Result<Skill, Problem>>) {
    let path = base.join(dir);
    if !follow {
        // `.claude` and `.claude/skills` are a project's own entries too, and a committed link
        // at either would turn the walk into a read of wherever it points. Named relative to
        // the project, so the digest does not depend on where it is checked out (round 1, C4).
        let mut at = base.to_path_buf();
        for component in Path::new(dir).components() {
            at.push(component);
            let shown = at.strip_prefix(base).unwrap_or(&at).display().to_string();
            match std::fs::symlink_metadata(&at) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    return (DirState::Absent, Vec::new())
                }
                Err(e) => {
                    return (
                        DirState::Unreadable {
                            detail: format!("{shown}: {}", e.kind()),
                        },
                        Vec::new(),
                    )
                }
                Ok(meta) if meta.file_type().is_symlink() => {
                    return (
                        DirState::Unreadable {
                            detail: format!("{shown} {NO_LINK}"),
                        },
                        Vec::new(),
                    )
                }
                Ok(_) => {}
            }
        }
    }
    let entries = match std::fs::read_dir(&path) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return (DirState::Absent, Vec::new())
        }
        Err(e) => {
            return (
                DirState::Unreadable {
                    detail: e.kind().to_string(),
                },
                Vec::new(),
            )
        }
    };
    let mut state = DirState::Read;
    // An entry the iteration could not read has no name to report, so the directory is read in
    // part rather than whole (038 revisit review, B-3).
    let mut names = Vec::new();
    for entry in entries.take(MAX_ENTRIES_PER_DIR + 1) {
        match entry {
            Ok(entry) => names.push(entry.file_name()),
            Err(_) => state = DirState::Partial,
        }
    }
    if names.len() > MAX_ENTRIES_PER_DIR {
        names.truncate(MAX_ENTRIES_PER_DIR);
        state = DirState::Partial;
    }
    names.sort();

    let mut out = Vec::new();
    for name in names {
        let folder = path.join(&name);
        let problem = |reason: String| Problem {
            path: folder.clone(),
            scope,
            reason,
        };
        // A hidden entry in the user's own directory is a host's: Codex keeps its bundled
        // skills in `.system`, Claude Code moves synced ones it stopped loading to `.trash`.
        // In a project it is the project's like any other, and a link there is named.
        if follow && name.to_string_lossy().starts_with('.') {
            continue;
        }
        let meta = match std::fs::symlink_metadata(&folder) {
            Ok(meta) => meta,
            Err(e) => {
                if out.len() == MAX_SKILLS_PER_DIR {
                    state = DirState::Partial;
                    break;
                }
                out.push(Err(problem(format!(
                    "could not be looked at: {}",
                    e.kind()
                ))));
                continue;
            }
        };
        let is_dir = if meta.file_type().is_symlink() {
            if !follow {
                if out.len() == MAX_SKILLS_PER_DIR {
                    state = DirState::Partial;
                    break;
                }
                out.push(Err(problem(format!("the folder {NO_LINK}"))));
                continue;
            }
            std::fs::metadata(&folder).is_ok_and(|m| m.is_dir())
        } else {
            meta.is_dir()
        };
        // Only a folder holding a `SKILL.md` is a skill folder; anything else beside them, a
        // README explaining the directory, is not one and is not a problem either. A
        // `SKILL.md` lying in the directory itself is one a host may load (Gemini CLI does,
        // round 2, C-3), and Tervin lists only folders, so it is named rather than passed over.
        let read = if name == SKILL_MD {
            Err(format!(
                "a {SKILL_MD} directly in {dir}, not in a folder of its own; Tervin lists only \
                 skill folders"
            ))
        } else if !is_dir {
            continue;
        } else {
            match std::fs::symlink_metadata(folder.join(SKILL_MD)) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                // Not absence: a folder Tervin cannot look into is named, so a listing never
                // reads as whole while it holds one (round 2, C-2).
                Err(e) => Err(format!("{SKILL_MD} could not be looked at: {}", e.kind())),
                // Checked before the read, so the folder past the bound is never read.
                Ok(_) if out.len() == MAX_SKILLS_PER_DIR => {
                    state = DirState::Partial;
                    break;
                }
                Ok(_) => match name.to_str() {
                    Some(_) => read_skill(&folder, dir, scope, follow, budget),
                    None => Err(NOT_UTF8.to_string()),
                },
            }
        };
        if out.len() == MAX_SKILLS_PER_DIR {
            state = DirState::Partial;
            break;
        }
        out.push(read.map_err(problem));
    }
    (state, out)
}

const SKILL_MD: &str = "SKILL.md";

/// The clause every refused link is reported with.
const NO_LINK: &str = "is a symbolic link, and Tervin follows no link in a project's skills";

/// Why a name that is not UTF-8 is refused: two such names can read as one, and a digest keyed
/// by the one they read as would not tell their files apart (review round 1, C1).
const NOT_UTF8: &str = "its name is not UTF-8, so Tervin cannot tell it from another name";

/// Read one skill folder whole, or say why it is not listed.
fn read_skill(
    folder: &Path,
    dir: &'static str,
    scope: Scope,
    follow: bool,
    budget: &mut u64,
) -> Result<Skill, String> {
    let mut digest = Sha256::new();
    field(&mut digest, b"tervin.skill:v1");
    let mut files = Vec::new();
    let mut skill_md = None;
    for path in walk(folder, follow)? {
        let is_skill_md = path == SKILL_MD;
        let limit = if is_skill_md {
            MAX_SKILL_MD_BYTES
        } else {
            MAX_SKILL_FILE_BYTES
        };
        let (bytes, sha, kept) = read_file(&folder.join(&path), limit, follow, is_skill_md, budget)
            .map_err(|why| format!("{path} {why}"))?;
        field(&mut digest, path.as_bytes());
        field(&mut digest, &sha);
        if is_skill_md {
            skill_md = kept;
        }
        files.push(SkillFile { path, bytes });
    }
    let text = String::from_utf8(skill_md.unwrap_or_default())
        .map_err(|_| format!("{SKILL_MD} is not UTF-8 text"))?;
    let (block, head) = frontmatter(&text)?;
    let folder_name = folder
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let name = head.name.ok_or_else(|| {
        "its frontmatter has no `name`, which the Agent Skills specification requires".to_string()
    })?;
    if let Some(rule) = name_rule(&name) {
        return Err(format!(
            "its `name`, {name:?}, {rule}; Tervin offers only names of a-z, 0-9 and single \
             hyphens, narrower than the Agent Skills specification"
        ));
    }
    if name != folder_name {
        return Err(format!(
            "its `name`, {name:?}, is not its folder's name, {folder_name:?}, which the Agent \
             Skills specification requires"
        ));
    }
    let description = head.description.unwrap_or_default();
    // Counted as written, since it is shown as written (round 1, B5).
    let length = description.chars().count();
    if description.trim().is_empty() || length > 1024 {
        return Err(format!(
            "its `description` is {length} characters{}, and the Agent Skills specification \
             requires 1 to 1024 that are not all blank",
            if description.trim().is_empty() && length > 0 {
                ", all blank"
            } else {
                ""
            }
        ));
    }
    Ok(Skill {
        read_by: readers(scope, dir, &name),
        name,
        description,
        folder: folder.to_path_buf(),
        scope,
        dir,
        script_count: files
            .iter()
            .filter(|f| f.path.starts_with("scripts/"))
            .count(),
        files,
        frontmatter: block.to_string(),
        digest: hex(&digest.finalize()),
    })
}

/// The runtimes whose rows cover `dir` under `scope`, the directory's documented readers.
fn readers(scope: Scope, dir: &str, name: &str) -> Vec<&'static str> {
    HOST_SKILL_DIRS
        .iter()
        .filter(|row| row.scope == scope && row.dir == dir)
        .filter(|row| !(row.runtime_id == "claude-code" && claude_code_skips(name)))
        .map(|row| row.runtime_id)
        .collect()
}

/// Whether the folder, or any file read in it, resolves inside the project: a user's own link
/// into a clone lists the clone's bytes, which are never the user's (038 revisit review, B-1).
pub fn reaches_into(skill: &Skill, root: &Path) -> bool {
    std::iter::once(skill.folder.clone())
        .chain(skill.files.iter().map(|f| skill.folder.join(&f.path)))
        .any(|at| std::fs::canonicalize(at).is_ok_and(|at| at.starts_with(root)))
}

/// Every file under `root`, relative, `/`-separated and sorted, within the bounds.
fn walk(root: &Path, follow: bool) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    // Every entry, directories too: a folder holding a hundred thousand empty directories has
    // no file to count and is still a walk to bound (round 2, B-1).
    let mut seen = 0usize;
    let mut stack = vec![(PathBuf::new(), 0usize)];
    while let Some((at, depth)) = stack.pop() {
        if depth > MAX_SKILL_DEPTH {
            return Err(format!(
                "it is nested more than {MAX_SKILL_DEPTH} directories deep, past what Tervin reads"
            ));
        }
        let entries = std::fs::read_dir(root.join(&at)).map_err(|e| e.kind().to_string())?;
        for entry in entries {
            seen += 1;
            if seen > MAX_ENTRIES_PER_DIR {
                return Err(format!(
                    "it holds more than {MAX_ENTRIES_PER_DIR} entries, past what Tervin reads"
                ));
            }
            let entry = entry.map_err(|e| e.kind().to_string())?;
            let path = at.join(entry.file_name());
            let shown = slashed(&path);
            if entry.file_name().to_str().is_none() {
                return Err(format!("{shown}: {NOT_UTF8}"));
            }
            let kind = entry
                .file_type()
                .map_err(|e| format!("{shown}: {}", e.kind()))?;
            let (is_dir, is_file) = if kind.is_symlink() {
                if !follow {
                    return Err(format!("{shown} {NO_LINK}"));
                }
                let meta = std::fs::metadata(root.join(&path))
                    .map_err(|e| format!("{shown}: {}", e.kind()))?;
                (meta.is_dir(), meta.is_file())
            } else {
                (kind.is_dir(), kind.is_file())
            };
            if is_dir {
                stack.push((path, depth + 1));
            } else if is_file {
                out.push(shown);
                if out.len() > MAX_FILES_PER_SKILL {
                    return Err(format!(
                        "it holds more than {MAX_FILES_PER_SKILL} files, past what Tervin reads"
                    ));
                }
            } else {
                return Err(format!("{shown} is not a regular file"));
            }
        }
    }
    out.sort();
    Ok(out)
}

fn slashed(path: &Path) -> String {
    path.components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

/// What [`read_file`] answers: the bytes read, their SHA-256, and the bytes themselves when
/// they were kept.
pub(crate) type FileRead = (u64, Vec<u8>, Option<Vec<u8>>);

/// Read one file, never more than one byte past its bound, hashing as it goes.
///
/// Opened read-only and non-blocking, so a FIFO answers rather than waits; in a project, with
/// `O_NOFOLLOW`, so a link put in place of a file after the walk saw it is refused. The type is
/// read from the handle, so it is the type of what was opened. Only `SKILL.md` is kept. What
/// is read is taken from `budget`, the listing's [`MAX_BYTES_PER_LISTING`].
pub(crate) fn read_file(
    path: &Path,
    limit: u64,
    follow: bool,
    keep: bool,
    budget: &mut u64,
) -> Result<FileRead, String> {
    use rustix::fs::{openat, Mode, OFlags, CWD};
    use std::io::Read;
    let mut flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NONBLOCK;
    if !follow {
        flags |= OFlags::NOFOLLOW;
    }
    let handle = openat(CWD, path, flags, Mode::empty())
        .map_err(|e| format!("could not be opened: {}", std::io::Error::from(e).kind()))?;
    let file = std::fs::File::from(handle);
    let meta = file
        .metadata()
        .map_err(|e| format!("could not be read: {}", e.kind()))?;
    if !meta.is_file() {
        return Err("is not a regular file".into());
    }
    if meta.len() > limit {
        return Err(format!(
            "is {} bytes, over the {limit} Tervin reads",
            meta.len()
        ));
    }
    if meta.len() > *budget || *budget == 0 {
        return Err(format!(
            "is past the {MAX_BYTES_PER_LISTING} bytes Tervin reads in one listing"
        ));
    }
    let limit = limit.min(*budget);
    let mut sha = Sha256::new();
    let mut kept = Vec::new();
    let mut total = 0u64;
    let mut reader = file.take(limit + 1);
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buffer)
            .map_err(|e| format!("could not be read: {}", e.kind()))?;
        if n == 0 {
            break;
        }
        // Taken as it is read, so a read that then fails has still paid for what it read
        // (round 3, B-2).
        *budget = budget.saturating_sub(n as u64);
        sha.update(&buffer[..n]);
        if keep {
            kept.extend_from_slice(&buffer[..n]);
        }
        total += n as u64;
    }
    if total > limit {
        return Err(format!("grew past {limit} bytes while it was read"));
    }
    Ok((total, sha.finalize().to_vec(), keep.then_some(kept)))
}

/// The two fields Tervin reads. Every other key is kept as text in [`Skill::frontmatter`].
#[derive(Deserialize, Default)]
struct Head {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

/// The frontmatter's text, exactly as written between its fences, and its two fields.
///
/// A block exists only when the very first line is the fence, which is also where Claude Code
/// looks for one ("only when the opening `---` is the file's first line"). The text is parsed
/// and shown as written, trailing lines included, since YAML gives them meaning (round 1, B5).
fn frontmatter(text: &str) -> Result<(&str, Head), String> {
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
        .ok_or_else(|| format!("{SKILL_MD} has no frontmatter: its first line is not `---`"))?;
    let mut offset = 0;
    let mut close = None;
    for line in rest.split_inclusive('\n') {
        if line.trim_end() == "---" {
            close = Some(offset);
            break;
        }
        offset += line.len();
    }
    let close = close
        .ok_or_else(|| format!("{SKILL_MD}'s frontmatter opens with `---` and never closes"))?;
    let block = &rest[..close];
    if block.trim().is_empty() {
        return Ok((block, Head::default()));
    }
    // The parser's own message, with its line and column, because its reader wrote the file.
    let head = serde_norway::from_str::<Head>(block)
        .map_err(|e| format!("{SKILL_MD}'s frontmatter could not be read: {e}"))?;
    Ok((block, head))
}

pub(crate) fn field(hasher: &mut Sha256, bytes: &[u8]) {
    hasher.update((bytes.len() as u64).to_le_bytes());
    hasher.update(bytes);
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().expect("a parent")).expect("mkdir");
        fs::write(path, text).expect("write");
    }

    fn skill_md(name: &str, description: &str) -> String {
        format!("---\nname: {name}\ndescription: {description}\n---\nDo the thing.\n")
    }

    /// A project holding one folder under `.claude/skills`, and an empty home.
    fn one_project_skill(folder: &str, text: &str) -> (tempfile::TempDir, tempfile::TempDir) {
        let project = tempfile::tempdir().expect("project");
        let home = tempfile::tempdir().expect("home");
        write(
            &project
                .path()
                .join(".claude/skills")
                .join(folder)
                .join("SKILL.md"),
            text,
        );
        (project, home)
    }

    #[test]
    fn a_skill_md_with_name_and_description_parses() {
        let (project, home) = one_project_skill("pdf", &skill_md("pdf", "Reads PDFs."));
        let found = discover(project.path(), home.path());
        assert_eq!(found.problems, vec![]);
        let [skill] = found.skills.as_slice() else {
            panic!("one skill, found {:?}", found.skills);
        };
        assert_eq!(skill.name, "pdf");
        assert_eq!(skill.description, "Reads PDFs.");
        assert_eq!(skill.scope, Scope::Project);
        assert_eq!(skill.dir, ".claude/skills");
    }

    #[test]
    fn a_skill_md_without_frontmatter_is_a_problem_naming_the_file() {
        let (project, home) = one_project_skill("pdf", "# PDF\n\nDo the thing.\n");
        let found = discover(project.path(), home.path());
        assert_eq!(found.skills, vec![]);
        let [problem] = found.problems.as_slice() else {
            panic!("one problem, found {:?}", found.problems);
        };
        assert!(problem.path.ends_with(".claude/skills/pdf"), "{problem:?}");
        assert!(
            problem.reason.contains("SKILL.md") && problem.reason.contains("frontmatter"),
            "{problem:?}"
        );
    }

    #[test]
    fn a_skill_md_without_a_name_is_a_problem_naming_the_field() {
        let (project, home) = one_project_skill("pdf", "---\ndescription: Reads PDFs.\n---\n");
        let found = discover(project.path(), home.path());
        assert_eq!(found.skills, vec![]);
        assert!(
            found.problems.iter().any(|p| p.reason.contains("`name`")),
            "{:?}",
            found.problems
        );
    }

    #[test]
    fn a_name_outside_the_specifications_characters_is_a_problem() {
        // A name is what a launch would write into a prompt line, so one the specification
        // does not allow is offered nowhere.
        for (folder, name) in [
            ("PDF", "PDF"),
            ("-pdf", "-pdf"),
            ("pdf--x", "pdf--x"),
            ("pdf", "other"),
        ] {
            let (project, home) = one_project_skill(folder, &skill_md(name, "Reads PDFs."));
            let found = discover(project.path(), home.path());
            assert_eq!(found.skills, vec![], "{name:?} was offered");
            assert_eq!(found.problems.len(), 1, "{name:?}: {:?}", found.problems);
        }
    }

    #[test]
    fn unknown_frontmatter_fields_are_kept_as_text_and_not_interpreted() {
        let text = "---\nname: pdf\ndescription: Reads PDFs.\nallowed-tools: Bash(git:*) Read\nmetadata:\n  author: someone\n---\nbody\n";
        let (project, home) = one_project_skill("pdf", text);
        let found = discover(project.path(), home.path());
        let [skill] = found.skills.as_slice() else {
            panic!("one skill, found {:?}", found.problems);
        };
        assert_eq!(
            skill.frontmatter,
            "name: pdf\ndescription: Reads PDFs.\nallowed-tools: Bash(git:*) Read\nmetadata:\n  author: someone\n"
        );
    }

    #[test]
    fn the_frontmatter_is_parsed_and_shown_as_written_trailing_lines_included() {
        // `|+` keeps the block's trailing newlines; trimming the block before the parser saw
        // it changed the value (review round 1, B5).
        let text = "---\nname: pdf\ndescription: |+\n  Reads PDFs.\n\n\n---\nbody\n";
        let (project, home) = one_project_skill("pdf", text);
        let found = discover(project.path(), home.path());
        let [skill] = found.skills.as_slice() else {
            panic!("one skill, found {:?}", found.problems);
        };
        assert_eq!(skill.description, "Reads PDFs.\n\n\n");
        assert_eq!(
            skill.frontmatter,
            "name: pdf\ndescription: |+\n  Reads PDFs.\n\n\n"
        );
    }

    #[test]
    fn a_description_is_counted_as_written() {
        let padded = format!(" {} ", "x".repeat(1024));
        let (project, home) = one_project_skill(
            "pdf",
            &format!("---\nname: pdf\ndescription: \"{padded}\"\n---\n"),
        );
        let found = discover(project.path(), home.path());
        assert_eq!(found.skills, vec![]);
        assert!(
            found.problems[0].reason.contains("1026 characters"),
            "{:?}",
            found.problems
        );
    }

    #[test]
    fn a_name_outside_tervins_rule_says_the_rule_is_tervins() {
        // The specification allows Unicode lowercase letters; Tervin offers fewer, and says so
        // rather than calling its own rule the format's (review round 1, A2).
        let (project, home) = one_project_skill("café", &skill_md("café", "Reads PDFs."));
        let found = discover(project.path(), home.path());
        assert_eq!(found.skills, vec![]);
        assert!(
            found.problems[0]
                .reason
                .contains("narrower than the Agent Skills specification"),
            "{:?}",
            found.problems
        );
        assert_eq!(
            name_rule("café"),
            Some("holds a character other than a-z, 0-9 and a hyphen")
        );
        assert_eq!(name_rule("pdf-tools"), None);
    }

    #[test]
    fn the_digest_covers_every_file_read_keyed_by_relative_path() {
        let digest = |extra: &[(&str, &str)]| {
            let (project, home) = one_project_skill("pdf", &skill_md("pdf", "Reads PDFs."));
            for (path, text) in extra {
                write(&project.path().join(".claude/skills/pdf").join(path), text);
            }
            let found = discover(project.path(), home.path());
            assert_eq!(found.problems, vec![]);
            found.skills[0].digest.clone()
        };
        let base = digest(&[("scripts/run.sh", "echo hi\n")]);
        assert_eq!(base.len(), 64);
        assert_eq!(base, digest(&[("scripts/run.sh", "echo hi\n")]));
        assert_ne!(base, digest(&[("scripts/run.sh", "echo ho\n")]), "a byte");
        assert_ne!(base, digest(&[("scripts/go.sh", "echo hi\n")]), "a name");
        assert_ne!(base, digest(&[]), "a file removed");
    }

    #[test]
    fn a_folder_over_a_bound_is_a_problem_the_project_digest_covers() {
        let (project, home) = one_project_skill("pdf", &skill_md("pdf", "Reads PDFs."));
        let before = discover(project.path(), home.path()).project_digest;
        let big = vec![b'x'; usize::try_from(MAX_SKILL_FILE_BYTES).expect("fits") + 1];
        fs::write(project.path().join(".claude/skills/pdf/big.bin"), big).expect("write");
        let after = discover(project.path(), home.path());
        assert_eq!(after.skills, vec![]);
        let [problem] = after.problems.as_slice() else {
            panic!("one problem, found {:?}", after.problems);
        };
        assert!(problem.reason.contains("big.bin"), "{problem:?}");
        assert_ne!(before, after.project_digest);
    }

    #[test]
    fn a_host_without_a_row_in_the_table_claims_no_skill() {
        let (project, home) = one_project_skill("pdf", &skill_md("pdf", "Reads PDFs."));
        let found = discover(project.path(), home.path());
        let skill = &found.skills[0];
        assert_eq!(
            loadability(skill, "claude-code"),
            Loadability::FoundInDocumentedDir
        );
        for unconfirmed in ["muse", "aider", "a-runtime-nobody-registered"] {
            assert_eq!(loadability(skill, unconfirmed), Loadability::NotConfirmed);
        }
    }

    #[test]
    fn every_host_row_cites_a_page_and_a_date() {
        for row in HOST_SKILL_DIRS {
            assert!(
                row.source.starts_with("https://") || row.source.starts_with("observed: "),
                "{row:?} cites nothing"
            );
            assert!(
                jiff::civil::Date::strptime("%Y-%m-%d", row.read).is_ok(),
                "{row:?} has no date"
            );
        }
    }

    #[test]
    fn no_route_here_writes_or_runs_anything() {
        // Everything above the tests, which write fixtures and do not ship.
        let shipped = include_str!("skills.rs")
            .split("#[cfg(test)]")
            .next()
            .expect("split always yields a first part");
        for needle in [
            "fs::write",
            "fs::create",
            "create_dir",
            "File::create",
            "OpenOptions",
            "remove_file",
            "remove_dir",
            "fs::rename",
            "fs::copy",
            "fs::hard_link",
            "set_permissions",
            // The creating forms. `symlink_metadata` is a read, and is how the walk decides
            // not to follow one, so the bare word cannot be the needle.
            "fs::symlink(",
            "soft_link",
            "Command::new",
            "std::process",
            "spawn",
            "unsafe",
            "OFlags::WRONLY",
            "OFlags::RDWR",
            "OFlags::CREATE",
            "OFlags::TRUNC",
            "OFlags::APPEND",
            "unlinkat",
            "renameat",
            "mkdirat",
            "symlinkat",
            "linkat",
            "ftruncate",
            "fchmod",
            "fchown",
            "io::write",
            "pwrite",
            "reqwest",
            "TcpStream",
            "UnixStream",
        ] {
            assert!(
                !shipped.contains(needle),
                "skills.rs contains `{needle}`; it reads skill folders and must not be able to \
                 alter one, start anything from one or send one anywhere"
            );
        }
    }
}
