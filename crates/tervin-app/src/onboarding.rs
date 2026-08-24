//! What Tervin can see of the machine it was opened on.
//!
//! One read-only survey, composed from the subsystems that already answer these
//! questions: `agent-runtime` for installs and agents, `shell-integration` for the
//! hook, `session-manager` for shells, SSH hosts and multiplexers, `file-index` for
//! the project walk. Nothing here re-implements any of them — this crate is the only
//! one allowed to depend on all four at once, which is why the composition lives here
//! rather than in one of them.
//!
//! Two rules shape the types below, and both are the honesty rule wearing different
//! clothes.
//!
//! **A source that is not there is absent from the answer, never present with zero.**
//! Every field of [`Survey`] is an `Option` that is omitted from the JSON entirely when
//! nothing was found, so there is no shape the interface could use to draw a row saying
//! "VS Code: 0 settings". A machine without VS Code produces a response with no
//! `vscode` key in it at all.
//!
//! **The items, never the counts.** Nothing here reports a quantity on its own. "Six
//! folders added" can only ever be the length of a list of six real paths that came
//! back with it, which is the only way that sentence can be checked by the person
//! reading it. The one thing this costs is the index's file count: `file-index` knows
//! it, and it is a number with no list beside it, so it stays where it already lives —
//! `path_index_status` — rather than being copied into a screen that promises
//! observations.
//!
//! **A probe that failed is not an absence.** `Discovery` reports `available: false`
//! both for an agent that is not installed and for one whose search could not reach a
//! conclusion. Only the first is an observation. The second comes back as
//! [`Presence::Unknown`] carrying the reason, because reporting it as missing would be
//! a claim about the user's machine that Tervin never made.
//!
//! Nothing in here writes, and nothing in here leaves the machine.
//!
//! **The ANSI palette is read here and refused here.** `session_manager::palette` does
//! the reading — the sixteen colours are what a prompt framework draws itself out of, so
//! carrying the font across without them moves someone's prompt onto a palette that is
//! not theirs — and this survey passes them through unchanged, refusals and all. A
//! palette that came back refused is *in* the answer with its reason: a colour space
//! Tervin cannot convert from, or Terminal.app's preferences file, which the reason
//! redirects to the theme editor's `.terminal` import instead of reading here. Nothing
//! here adopts one. The palette is offered, and the theme registry in the UI is where
//! a user's choice makes it real.
//!
//! **What this does not read, said here rather than left to be discovered.** The iTerm2
//! and Terminal.app keymaps the mockup also lists: nothing here reads them, and nothing
//! here claims to.
//!
//! # The other half: applying
//!
//! Everything above reads. [`apply`] is the only thing in this file that writes, it
//! writes only what it was handed, and it names the file for each thing it wrote. The
//! two halves are deliberately not connected: a survey does not become a plan, and
//! there is no shape in [`Choices`] meaning "everything you found". What crosses back
//! is the list the user left ticked.

use agent_runtime::profile::ProfileConfig;
use agent_runtime::{AgentProfile, Discovery, ImportCandidate};
use serde::{Deserialize, Serialize};
use shell_integration::{IntegrationStatus, Shell};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tervin_core::Tier;

/// Everything the survey needs from outside itself.
///
/// Taken as arguments rather than read from the environment because a test that had to
/// point the survey at a throwaway home would otherwise have to set `$HOME` — a
/// process-wide change every other thread in the test binary would see.
pub struct SurveyInputs<'a> {
    /// The home directory whose files are read. `None` when there is no home to read,
    /// which is a real case on a machine with no `$HOME` and costs the whole of the
    /// home-derived half of the survey rather than producing a wrong answer for it.
    pub home: Option<&'a Path>,
    /// Where Tervin's own generated shell hooks live.
    pub shell_dir: &'a Path,
    /// What the agent probe found.
    ///
    /// Passed in rather than run here for the reason `agents_discovery` is a separate
    /// command from `agents_overview`: probing costs a subprocess per adapter and is the
    /// only part of this that can be slow, so the caller decides when to pay for it.
    pub discovered: &'a [Discovery],
    /// The root the project index walked, when one has been walked.
    pub index_root: Option<&'a Path>,
    /// Whether that walk stopped at its limit, so what it holds is part of the project
    /// rather than all of it.
    pub index_truncated: bool,
}

/// What Tervin observed. Every field absent means "nothing was found", never "zero".
#[derive(Debug, Serialize)]
pub struct Survey {
    /// Agent installs found and not adopted — the two-Claude-accounts case among them,
    /// one entry each, kept apart exactly as `profile.rs` produced them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profiles: Option<Vec<ImportCandidate>>,
    /// Agents on this machine, each with the tier its own adapter declares.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agents: Option<Vec<AgentFound>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell: Option<ShellFound>,
    /// The prompt framework and theme, each naming the file that says so.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<Vec<PromptFinding>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ssh: Option<SshFound>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multiplexers: Option<Vec<session_manager::MultiplexerSession>>,
    /// The sixteen ANSI colours of every terminal on this machine that keeps them in a
    /// file Tervin can read, and the reason for each one it cannot.
    ///
    /// A refusal is an entry rather than a silence, which is the one thing this field
    /// does that the others do not: a terminal Tervin found and would not import from
    /// has to say so, or a screen that lists three terminals and skips the fourth reads
    /// as a screen that checked it and found nothing.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub palettes: Option<Vec<session_manager::PaletteImport>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<ProjectFound>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vscode: Option<VsCodeFound>,
    /// Folders an agent on this machine has already been run in, offered as directories
    /// to remember. Every one of them is a directory that exists right now — see
    /// [`decode_project_dir`] for why that is the only thing this can honestly report.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folders: Option<Vec<FolderFound>>,
}

/// One agent, and what the probe actually established about it.
#[derive(Debug, Serialize)]
pub struct AgentFound {
    pub runtime_id: String,
    pub display_name: String,
    /// The tier badge, read from the runtime's own capability declaration rather than
    /// from its id, so a badge cannot outlive the capabilities it summarises.
    pub tier: Tier,
    pub presence: Presence,
    /// Whatever the probe wanted the user to know, verbatim and in its own order.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<String>,
}

/// What a probe concluded. There is deliberately no "absent" variant: an agent that
/// was established to be absent is not in the survey at all.
#[derive(Debug, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Presence {
    /// The binary answered.
    Installed {
        #[serde(skip_serializing_if = "Option::is_none")]
        version: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        path: Option<String>,
    },
    /// The probe did not answer, so absence was never established. Shown as an open
    /// question rather than as a missing agent, and never as an installed one.
    Unknown { reason: String },
}

#[derive(Debug, Serialize)]
pub struct ShellFound {
    /// The shell `$SHELL` names, when it names one Tervin can hook.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell: Option<Shell>,
    /// The value of `$SHELL` itself, which is what the version below came from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub program: Option<String>,
    /// The first line of `$SHELL --version`, verbatim. `None` when the shell did not
    /// answer, which is not the same as an old shell and is not reported as one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Tervin's hook, for the shell the user actually runs. The other four are in
    /// Settings; repeating them here would be four rows about shells nobody uses.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub integration: Option<IntegrationStatus>,
    /// Shells installed on this machine, so the picker's first choice is not its only
    /// one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub installed: Vec<session_manager::ShellProfile>,
}

/// One thing found in the prompt setup, and the file that says so.
#[derive(Debug, Serialize)]
pub struct PromptFinding {
    pub kind: PromptKind,
    /// The framework's own name, or the theme exactly as the rc file spells it.
    pub name: String,
    /// The whole of the evidence: the file or directory this was read from.
    pub source: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PromptKind {
    Framework,
    Theme,
}

#[derive(Debug, Serialize)]
pub struct SshFound {
    /// Connectable hosts, in the order the config declares them. Wildcard blocks are
    /// left out: `Host *` sets defaults and is not a machine anyone can open.
    pub hosts: Vec<SshHostFound>,
    /// Includes the parser could not read, reported rather than quietly skipped.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
    pub config_path: String,
}

/// One host, as read. Nothing here was reached.
///
/// Deliberately not probed. A `~/.ssh/config` can name a hundred machines across
/// several networks, so opening a screen that tried each would be a port scan of the
/// user's infrastructure — the same argument `ssh_probe` makes for being on demand and
/// per host.
#[derive(Debug, Serialize)]
pub struct SshHostFound {
    pub alias: String,
    /// What `ssh <alias>` would connect to, rendered by the config's own resolution.
    pub target: String,
    /// Which file declared it, for "why is this here".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_file: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProjectFound {
    pub root: String,
    /// True when the walk stopped at its limit, so the index holds part of the project.
    pub truncated: bool,
}

/// One folder somebody has already worked in, and where that was learned.
#[derive(Debug, Serialize)]
pub struct FolderFound {
    /// The directory as it is on disk. This is the value a recent-directory row holds
    /// and what the jump list would open, so it is the real path rather than the
    /// display one — the two are separate fields precisely so a `~` can never be sent
    /// back as something to open.
    pub path: String,
    /// The same path with the home prefix replaced, for display only.
    pub display: String,
    /// Which agent's project list this came out of, abbreviated.
    pub source: String,
}

/// The VS Code settings Tervin can carry across, and where they were read from.
#[derive(Debug, Serialize)]
pub struct VsCodeFound {
    /// The file the three values below came from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab_size: Option<u64>,
    /// The file, and only the file.
    ///
    /// The bindings themselves were parsed and carried across here once, and nothing
    /// ever drew them: `Onboarding.tsx` names this path and says "Nothing has been mapped
    /// onto Tervin's keyboard", which is the whole of what the flow does with the file.
    /// A command id from another application does not name anything Tervin can do, so
    /// there is no row for a chord to go into and no plan to build one — and pushing
    /// every chord, command id and `when` clause across the IPC boundary for a screen
    /// that draws none of them is the shape `docs/INDICATION.md` section 6 exists to
    /// catch. The file is still read and still parsed, because a file that exists and
    /// does not parse is a `note` below rather than a silence.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keybindings_path: Option<String>,
    /// What was found and could not be read. A file that exists and does not parse is
    /// a different answer from a file that is not there, and this is where the
    /// difference is said out loud.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<String>,
}

/// Where VS Code keeps the user's own files on macOS.
///
/// macOS only, and stated rather than guessed: Linux puts these under
/// `~/.config/Code/User` and Windows under `%APPDATA%`, and neither platform is
/// exercised. Reading a path on a system nobody has run this on would be a claim about
/// a machine rather than an observation of one; spec 20 is where the second location
/// arrives with a machine to prove it.
const VSCODE_USER_DIR: &str = "Library/Application Support/Code/User";

/// The most of a configuration file this will read.
///
/// A `settings.json` is hand-edited and a large one is measured in kilobytes. The bound
/// exists so a file that is not a settings file — a log someone redirected, a corrupted
/// write — costs a rejection rather than the memory it happens to be.
const MAX_CONFIG_BYTES: u64 = 1 << 20;

/// The most folders offered on the checklist.
///
/// A bound on a screen someone has to read and tick rather than on what is on the
/// machine. A list longer than this is one nobody checks line by line, and an unchecked
/// list of paths is exactly the thing that gets accepted wholesale. What is dropped is
/// what was worked in longest ago.
const MAX_FOLDERS: usize = 20;

/// How many path components the project-name search will walk.
///
/// One level per component, so this bounds path depth. The project paths on this machine
/// run to six or seven; 32 is far past any of them and is what stops a name made of a
/// hundred dashes from listing a hundred directories.
const MAX_PATH_COMPONENTS: usize = 32;

/// How many paths the project-name search may ask the filesystem about, per entry.
///
/// Depth is bounded by [`MAX_PATH_COMPONENTS`]; this bounds *width*, which that cannot.
/// Every dash in an encoded name was a `/`, a `.` or a literal `-`, and the search tries
/// each — so the branching is exponential in the number of dashes even though almost
/// every branch dies at its first question. A real path asks a few dozen: the longest on
/// this machine, `-Users-q-repos-mews-agent-plugins`, resolves in well under a hundred.
/// A directory named with a hundred dashes is a thing someone can create, and this is
/// what stops one costing the survey an unbounded number of questions before concluding
/// the folder is not there.
const MAX_CANDIDATES: usize = 1_024;

/// How long a shell gets to print its version.
///
/// `--version` prints a compiled-in string and returns; nothing about it sources an rc
/// file, so this is a bound on a hung binary rather than a budget for real work. It is
/// deliberately far shorter than the five seconds the alias and PATH probes allow,
/// which do source them.
const VERSION_TIMEOUT: Duration = Duration::from_secs(2);

/// The most of a version line that is still a version.
///
/// The longest real one on the machines this has run on is
/// `zsh 5.9 (arm64-apple-darwin25.0)` at 32 characters, so this leaves room for several
/// times that — it is a bound on a shell that answers `--version` with a banner, not a
/// judgement about how long a version may be. What is cut is cut silently, because the
/// alternative is a paragraph on a badge.
const MAX_VERSION_CHARS: usize = 120;

/// Read the machine, and report only what was found.
pub fn survey(inputs: SurveyInputs<'_>) -> Survey {
    let SurveyInputs {
        home,
        shell_dir,
        discovered,
        index_root,
        index_truncated,
    } = inputs;

    let profiles = agent_runtime::profile::import_candidates_in(home);
    let agents = agents_from_discovery(discovered);
    let prompt = home.map(prompt_findings).unwrap_or_default();

    Survey {
        profiles: (!profiles.is_empty()).then_some(profiles),
        agents: (!agents.is_empty()).then_some(agents),
        shell: shell_found(shell_dir),
        prompt: (!prompt.is_empty()).then_some(prompt),
        ssh: home.and_then(ssh_found),
        multiplexers: {
            let sessions = session_manager::list_multiplexer_sessions();
            (!sessions.is_empty()).then_some(sessions)
        },
        palettes: home.and_then(|home| {
            let found = session_manager::palettes_in(home);
            (!found.is_empty()).then_some(found)
        }),
        project: index_root.map(|root| ProjectFound {
            root: tervin_core::paths::abbreviate(root),
            truncated: index_truncated,
        }),
        vscode: home.and_then(vscode_found),
        folders: home.and_then(|home| {
            let found = folders_found(home);
            (!found.is_empty()).then_some(found)
        }),
    }
}

/// Folders an agent on this machine has already been run in.
///
/// Read from the project list Claude Code keeps beside its own configuration — one
/// directory per folder it has been started in, named after that folder's path — and
/// from every `~/.claude-*` account beside it, so a work account's folders are found as
/// well as a personal one's. Nothing is opened: this reads directory *names* and stats
/// what they decode to.
///
/// Most recently used first, because that is the order a jump list is read in and
/// because [`MAX_FOLDERS`] has to drop something.
fn folders_found(home: &Path) -> Vec<FolderFound> {
    let mut roots = vec![home.join(".claude")];
    if let Ok(entries) = std::fs::read_dir(home) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if name.starts_with(".claude-") && entry.path().is_dir() {
                roots.push(entry.path());
            }
        }
    }
    roots.sort();

    // Keyed by resolved path so two accounts that have both been run in one folder
    // offer it once, holding the more recent of the two times.
    let mut found: Vec<(std::time::SystemTime, FolderFound)> = Vec::new();
    for root in roots {
        let projects = root.join("projects");
        let Ok(entries) = std::fs::read_dir(&projects) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            let Some(path) = decode_project_dir(name) else {
                continue;
            };
            // The directory's own modification time, which moves when the agent writes
            // a session into it. Absent on a filesystem that will not say, and then the
            // entry sorts last rather than being dropped: a folder Tervin cannot date
            // is still a folder somebody worked in.
            let used = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            let path_text = path.display().to_string();
            match found.iter_mut().find(|(_, f)| f.path == path_text) {
                Some((seen, _)) => *seen = (*seen).max(used),
                None => found.push((
                    used,
                    FolderFound {
                        display: tervin_core::paths::abbreviate(&path),
                        path: path_text,
                        source: tervin_core::paths::abbreviate(&projects),
                    },
                )),
            }
        }
    }

    found.sort_by_key(|(used, _)| std::cmp::Reverse(*used));
    found.truncate(MAX_FOLDERS);
    found.into_iter().map(|(_, f)| f).collect()
}

/// The directory a project entry names, when that directory is still there.
///
/// The entry's name is the absolute path with both `/` and `.` replaced by `-`, which
/// loses the difference between them and the dashes the names already contained:
/// `/Users/q/my-app` and `/Users/q/my/app` spell the same thing, and so does
/// `/Users/q/my.app`. So the filesystem decides rather than a rule. Each directory along
/// the way is listed, and an entry whose own name — encoded the same way — begins what
/// is left is followed.
///
/// Two consequences worth stating. A name that resolves to nothing comes back as `None`:
/// what this offers is a folder to go back to, and a folder that is not there is not
/// one. And when two directories that both exist spell the same name, one of them is
/// offered — which is why the checklist draws the path it resolved to and lets it be
/// unticked, rather than reporting a count of folders it found.
fn decode_project_dir(encoded: &str) -> Option<PathBuf> {
    // Absolute paths only. A relative one would resolve against whatever directory this
    // process happens to be in, which is not where it came from.
    let tail = encoded.strip_prefix('-').filter(|t| !t.is_empty())?;
    let mut budget = MAX_CANDIDATES;
    resolve_encoded(Path::new("/"), tail, 0, &mut budget)
}

/// Resolve `tail` under `base` by asking about paths, never by listing directories.
///
/// This listed every directory along the way and compared each child's re-encoded name
/// against what was left. It found the right answer and read far too much to get there:
/// resolving one entry under the home directory listed the whole of it, and an entry
/// beginning `-Volumes-` listed every mounted share. On macOS that is a burst of
/// permission prompts — Downloads, Documents, network volumes — raised by a survey the
/// user did not connect to anything they had just done, which is the trust cost
/// `tervin_core::paths::protects` exists to avoid one directory over.
///
/// Guarding the walk was the wrong shape, because these are folders the user genuinely
/// worked in and refusing to offer one is not better than asking. Not needing to look is
/// the fix. Each `-` was a `/`, a `.`, or a literal `-`, so instead of listing a
/// directory to see what is there, each possibility is *tried* — `is_dir` on one exact
/// path — and a branch that does not exist is abandoned. Resolving
/// `-Users-ada-repos-my-app` now asks about five paths and lists nothing.
///
/// The doc comment on [`decode_project_dir`] already promised this: "Nothing is opened:
/// this reads directory *names* and stats what they decode to." It describes what the
/// code does now.
///
/// Separator first, so `~/repos/my/app` is preferred to `~/repos/my.app` and that to
/// `~/repos/my-app` when more than one exists. Which one wins was already unspecified —
/// the caller draws the path it resolved to and lets it be unticked for exactly that
/// reason — so this fixes an order rather than changing a guarantee.
fn resolve_encoded(base: &Path, tail: &str, depth: usize, budget: &mut usize) -> Option<PathBuf> {
    if depth >= MAX_PATH_COMPONENTS {
        return None;
    }
    resolve_component(base, String::new(), tail, depth, budget)
}

/// One component of the path, built up across the dashes that turned out to be inside it.
fn resolve_component(
    base: &Path,
    mut name: String,
    rest: &str,
    depth: usize,
    budget: &mut usize,
) -> Option<PathBuf> {
    let Some(dash) = rest.find('-') else {
        // The last component. Nothing follows it, so it either names a directory or the
        // whole branch was wrong.
        name.push_str(rest);
        spend(budget)?;
        let candidate = base.join(&name);
        return candidate.is_dir().then_some(candidate);
    };

    let (head, after) = (&rest[..dash], &rest[dash + 1..]);
    name.push_str(head);

    // The dash was a separator: this component ends here.
    spend(budget)?;
    let candidate = base.join(&name);
    if candidate.is_dir() {
        if let Some(found) = resolve_encoded(&candidate, after, depth + 1, budget) {
            return Some(found);
        }
    }

    // Or it was part of the name. `.` before `-` only because a dotted component is the
    // commoner of the two; both are tried and neither costs a listing.
    for inside in ['.', '-'] {
        let mut longer = name.clone();
        longer.push(inside);
        if let Some(found) = resolve_component(base, longer, after, depth, budget) {
            return Some(found);
        }
    }
    None
}

/// Spend one filesystem question, or refuse to ask any more.
///
/// Every dash multiplies the branches three ways, so a pathological name — a hundred
/// dashes, which is a thing a directory can be called — would otherwise ask an
/// unbounded number of questions before concluding the folder is not there.
/// [`MAX_PATH_COMPONENTS`] bounds depth and cannot bound width.
fn spend(budget: &mut usize) -> Option<()> {
    *budget = budget.checked_sub(1)?;
    Some(())
}

/// Read a set of discoveries as claims about this machine, dropping the ones that are
/// not claims at all.
///
/// Three outcomes per agent, and the third is the one that matters:
///
/// - the binary answered — installed, with whatever version it gave;
/// - the search *established* that it is not there — nothing, so the agent does not
///   appear in the survey and the interface has no row to draw for it;
/// - the search could not decide — [`Presence::Unknown`], carrying the probe's own
///   sentence, because "we could not check" and "you do not have it" are different
///   things to tell someone and only one of them was observed.
pub fn agents_from_discovery(discovered: &[Discovery]) -> Vec<AgentFound> {
    discovered
        .iter()
        .filter_map(|d| {
            Some(AgentFound {
                runtime_id: d.runtime_id.clone(),
                display_name: d.display_name.clone(),
                tier: d.capabilities.tier,
                presence: presence(d)?,
                notes: d.notes.clone(),
            })
        })
        .collect()
}

fn presence(d: &Discovery) -> Option<Presence> {
    if d.available {
        return Some(Presence::Installed {
            version: d.version.clone(),
            path: d.path.clone(),
        });
    }

    // The note `Located` writes when the login shell would not say what is on its PATH.
    // Matched through the constant that produces it, so the two spellings cannot drift
    // apart and turn "could not check" back into "not installed".
    if let Some(note) = d
        .notes
        .iter()
        .find(|n| n.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED))
    {
        return Some(Presence::Unknown {
            reason: note.clone(),
        });
    }

    // A binary that was found and then did not answer is present and not working, which
    // is also not an absence. The probe's own notes are the reason — an adapter that
    // says "`claude --version` failed; the install may be broken" has said it better
    // than a sentence written here could.
    if d.path.is_some() {
        return Some(Presence::Unknown {
            reason: reason_from(&d.notes)
                .unwrap_or_else(|| format!("{} did not answer.", d.display_name)),
        });
    }

    None
}

fn reason_from(notes: &[String]) -> Option<String> {
    let joined = notes.join(" ");
    (!joined.trim().is_empty()).then_some(joined)
}

fn shell_found(shell_dir: &Path) -> Option<ShellFound> {
    let shell = Shell::from_env();
    let program = std::env::var("SHELL").ok().filter(|s| !s.is_empty());
    let installed = session_manager::discover_shells();

    // A machine with no `$SHELL` and no shell on disk has nothing to say here, and a
    // row headed "Shell" with nothing under it is the shape this rule exists to avoid.
    if shell.is_none() && program.is_none() && installed.is_empty() {
        return None;
    }

    Some(ShellFound {
        version: program.as_deref().and_then(shell_version),
        integration: shell.map(|s| shell_integration::status(s, shell_dir)),
        shell,
        program,
        installed,
    })
}

/// The first line of `<shell> --version`, when the shell prints one.
///
/// Verbatim rather than parsed: every shell spells this differently — `zsh 5.9`, `GNU
/// bash, version 5.2.37`, `fish, version 3.7.1` — and a parser that extracted "5.9"
/// from each would be guessing at the next shell's format. A shell that answers with
/// nothing usable yields `None`, which the interface shows as no version rather than as
/// an old one.
fn shell_version(program: &str) -> Option<String> {
    let mut command = std::process::Command::new(program);
    command
        .arg("--version")
        // Some shells treat an unknown flag as a reason to read a script from stdin.
        .stdin(std::process::Stdio::null());
    let out = tervin_core::binaries::run_briefly(&mut command, VERSION_TIMEOUT)?;
    let text = String::from_utf8_lossy(&out);
    let line = text.lines().next()?.trim();
    (!line.is_empty()).then(|| line.chars().take(MAX_VERSION_CHARS).collect())
}

/// The prompt framework and theme, each naming the file it was read from.
///
/// Read-only, and each finding is one file's existence or one line's contents.
/// `themes.ts` explains why this is worth knowing at all: oh-my-zsh, powerlevel10k and
/// starship all draw themselves out of the ANSI palette, so what is running here
/// decides whether the user's prompt survives the move.
///
/// One gap, stated rather than left to be found: the zsh rc file is read at
/// `<home>/.zshrc`, and `ZDOTDIR` moves it. A user who has moved it gets no theme row
/// rather than a wrong one, which is the direction this is allowed to fail in.
fn prompt_findings(home: &Path) -> Vec<PromptFinding> {
    let mut out: Vec<PromptFinding> = Vec::new();

    let mut add = |kind: PromptKind, name: String, source: &Path| {
        // One row per thing found. Powerlevel10k in particular leaves three marks on a
        // machine, and three rows naming the same framework would read as three
        // frameworks.
        if out.iter().any(|f| f.name == name) {
            return;
        }
        out.push(PromptFinding {
            kind,
            name,
            source: tervin_core::paths::abbreviate(source),
        });
    };

    let oh_my_zsh = home.join(".oh-my-zsh");
    if oh_my_zsh.is_dir() {
        add(PromptKind::Framework, "Oh My Zsh".to_string(), &oh_my_zsh);
    }

    let starship = home.join(".config").join("starship.toml");
    if starship.is_file() {
        add(PromptKind::Framework, "Starship".to_string(), &starship);
    }

    // Powerlevel10k's own configuration, written by its configuration wizard. Its
    // presence says the theme is set up even when the theme line lives somewhere this
    // does not read.
    let p10k = home.join(".p10k.zsh");
    if p10k.is_file() {
        add(PromptKind::Framework, "Powerlevel10k".to_string(), &p10k);
    }
    let p10k_theme = oh_my_zsh
        .join("custom")
        .join("themes")
        .join("powerlevel10k");
    if p10k_theme.is_dir() {
        add(
            PromptKind::Framework,
            "Powerlevel10k".to_string(),
            &p10k_theme,
        );
    }

    let zshrc = home.join(".zshrc");
    if let Some(theme) = read_capped(&zshrc).as_deref().and_then(zsh_theme) {
        add(PromptKind::Theme, theme, &zshrc);
    }

    out
}

/// The theme an rc file assigns, exactly as it spells it.
///
/// The last assignment wins, because that is what the shell does with the file.
/// Commented-out lines are skipped, which matters more here than it sounds: a
/// `.zshrc` that has been through two frameworks usually carries several dead
/// `ZSH_THEME` lines above the live one.
fn zsh_theme(rc: &str) -> Option<String> {
    let mut found = None;
    for line in rc.lines() {
        let line = line.trim();
        if line.starts_with('#') {
            continue;
        }
        let line = line.strip_prefix("export ").unwrap_or(line).trim_start();
        let Some(value) = line.strip_prefix("ZSH_THEME=") else {
            continue;
        };
        let value = value
            .trim()
            .trim_matches('"')
            .trim_matches('\'')
            .trim()
            .to_string();
        if !value.is_empty() {
            found = Some(value);
        }
    }
    found
}

fn ssh_found(home: &Path) -> Option<SshFound> {
    let path = home.join(".ssh").join("config");
    let config = session_manager::SshConfig::load_from(&path);

    // A config that names no host and reported no problem is not a source to offer.
    // `SshConfig` says nothing about a file that is not there, so this is also the
    // machine with no SSH config at all.
    if config.hosts.is_empty() && config.warnings.is_empty() {
        return None;
    }

    Some(SshFound {
        hosts: config
            .hosts
            .iter()
            .map(|h| SshHostFound {
                alias: h.alias.clone(),
                target: h.target(),
                // Abbreviated the way `config_path` beside it is. A screen listing
                // `~/.ssh/config` and `/Users/someone/.ssh/extra.conf` reads as two
                // different kinds of place rather than as two files in one directory,
                // and the row exists to answer "why is this here".
                source_file: h
                    .source_file
                    .as_deref()
                    .map(|f| tervin_core::paths::abbreviate(Path::new(f))),
            })
            .collect(),
        warnings: config.warnings,
        config_path: tervin_core::paths::abbreviate(&path),
    })
}

fn vscode_found(home: &Path) -> Option<VsCodeFound> {
    let dir = home.join(VSCODE_USER_DIR);
    let settings_file = dir.join("settings.json");
    let keybindings_file = dir.join("keybindings.json");

    let settings = read_capped(&settings_file);
    let keybindings = read_capped(&keybindings_file);

    // Neither file present is a machine without VS Code, and it gets no VS Code row.
    if settings.is_none() && keybindings.is_none() {
        return None;
    }

    let mut found = VsCodeFound {
        settings_path: settings
            .is_some()
            .then(|| tervin_core::paths::abbreviate(&settings_file)),
        font_family: None,
        font_size: None,
        tab_size: None,
        keybindings_path: keybindings
            .is_some()
            .then(|| tervin_core::paths::abbreviate(&keybindings_file)),
        notes: Vec::new(),
    };

    if let Some(text) = settings {
        match parse_jsonc(&text) {
            Ok(serde_json::Value::Object(map)) => {
                found.font_family = map
                    .get("editor.fontFamily")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                found.font_size = map
                    .get("editor.fontSize")
                    .and_then(serde_json::Value::as_f64);
                found.tab_size = map
                    .get("editor.tabSize")
                    .and_then(serde_json::Value::as_u64);
            }
            Ok(_) => found.notes.push(format!(
                "{} is valid JSON but not an object, so no setting was read from it.",
                tervin_core::paths::abbreviate(&settings_file)
            )),
            Err(e) => found.notes.push(format!(
                "{} could not be read: {e}. Nothing was taken from it.",
                tervin_core::paths::abbreviate(&settings_file)
            )),
        }
    }

    // Parsed and then discarded, which is the whole of the point: what the screen says
    // is that this file was read and nothing in it was mapped, and that first half is a
    // claim about a file rather than about its path. A `keybindings.json` that will not
    // parse gets a note instead, because "read" would then be untrue.
    if let Some(text) = keybindings {
        match parse_jsonc(&text) {
            Ok(serde_json::Value::Array(_)) => {}
            // VS Code's own default file is a comment and an empty array, so an array is
            // the only shape worth reading; anything else is said rather than ignored.
            Ok(_) => found.notes.push(format!(
                "{} is valid JSON but not a list of bindings, so it was not read as one.",
                tervin_core::paths::abbreviate(&keybindings_file)
            )),
            Err(e) => found.notes.push(format!(
                "{} could not be read: {e}.",
                tervin_core::paths::abbreviate(&keybindings_file)
            )),
        }
    }

    Some(found)
}

/// Read a file, refusing one that is too large to be the file it claims to be.
///
/// `None` covers "not there", "not readable" and "not text" alike, because every caller
/// here treats all three the same way: the source is not offered.
fn read_capped(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_CONFIG_BYTES {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// Parse VS Code's JSON-with-comments.
///
/// `settings.json` and `keybindings.json` are JSONC. VS Code's own editor writes `//`
/// comments into them — the default `keybindings.json` it creates is nothing but a
/// comment and an empty array — and it accepts the trailing comma before a closing
/// brace that its users leave behind. `serde_json` refuses all three, so the text is
/// reduced to strict JSON first and then parsed by the real parser.
///
/// The reduction is deliberately literal: it tracks string state and escapes and knows
/// nothing else about JSON. Anything cleverer would be a second JSON parser, and two
/// parsers that disagree about a file is worse than one that refuses it.
fn parse_jsonc(text: &str) -> serde_json::Result<serde_json::Value> {
    serde_json::from_str(&strip_trailing_commas(&strip_comments(text)))
}

/// Remove `//` and `/* */` outside strings.
///
/// A line comment leaves its newline behind and a block comment leaves a space, so the
/// tokens on either side stay apart and a parse error still points at the right line.
fn strip_comments(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    let mut in_string = false;

    while i < chars.len() {
        let c = chars[i];
        if in_string {
            out.push(c);
            if c == '\\' {
                // Whatever follows a backslash cannot close the string, `\"` above all.
                if let Some(&escaped) = chars.get(i + 1) {
                    out.push(escaped);
                    i += 2;
                    continue;
                }
            } else if c == '"' {
                in_string = false;
            }
            i += 1;
            continue;
        }

        match c {
            '"' => {
                in_string = true;
                out.push(c);
                i += 1;
            }
            '/' if chars.get(i + 1) == Some(&'/') => {
                while i < chars.len() && chars[i] != '\n' {
                    i += 1;
                }
            }
            '/' if chars.get(i + 1) == Some(&'*') => {
                i += 2;
                while i < chars.len() && !(chars[i] == '*' && chars.get(i + 1) == Some(&'/')) {
                    i += 1;
                }
                i = (i + 2).min(chars.len());
                out.push(' ');
            }
            _ => {
                out.push(c);
                i += 1;
            }
        }
    }
    out
}

/// Remove a comma whose next non-whitespace character closes the object or the array.
///
/// A second pass rather than part of the first, because a comment can sit between the
/// comma and the brace — `[1, /* note */ ]` — and the lookahead has to be over text the
/// comments are already gone from.
fn strip_trailing_commas(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    let mut in_string = false;

    while i < chars.len() {
        let c = chars[i];
        if in_string {
            out.push(c);
            if c == '\\' {
                if let Some(&escaped) = chars.get(i + 1) {
                    out.push(escaped);
                    i += 2;
                    continue;
                }
            } else if c == '"' {
                in_string = false;
            }
            i += 1;
            continue;
        }

        if c == '"' {
            in_string = true;
        } else if c == ',' {
            let next = chars[i + 1..].iter().find(|c| !c.is_whitespace());
            if matches!(next, Some('}') | Some(']')) {
                i += 1;
                continue;
            }
        }
        out.push(c);
        i += 1;
    }
    out
}

// ------------------------------------------------------------------- applying

/// What the user left ticked on the second step.
///
/// The screen that asked the question sends back the answer, item by item. Nothing here
/// is a diff against the survey and nothing here is a flag meaning "all of it": an
/// import that re-read the machine and applied whatever it found the second time would
/// be applying something nobody was shown.
///
/// Both lists default to empty, which is the shape of the case that matters most —
/// a request that accepted nothing reaches no writer at all.
#[derive(Debug, Default, Deserialize)]
pub struct Choices {
    /// Agent installs to carry across, as the survey offered them.
    ///
    /// The profile comes back exactly as `import_candidates_in` produced it, and that is
    /// what keeps [`AgentProfile::secrets_from_env`] doing its job: an alias that read
    /// `ANTHROPIC_API_KEY=sk-… claude` arrived on the screen as a *name*, so there is no
    /// point on this path where the value existed to be written down.
    #[serde(default)]
    pub profiles: Vec<AgentProfile>,
    /// Folders to remember, as absolute paths — [`FolderFound::path`] and never
    /// [`FolderFound::display`], which has a `~` in it and opens nothing.
    #[serde(default)]
    pub folders: Vec<String>,
}

/// What [`apply`] did, and what the caller has to put in force.
#[derive(Debug)]
pub struct Applied {
    pub items: Vec<AppliedItem>,
    /// The profile set as it now stands, when profiles were accepted and the file was
    /// written. `None` when nothing was accepted *or* when the write failed: in both
    /// cases what is in force must stay exactly what it was, because the file on disk
    /// still says that.
    pub profiles: Option<ProfileConfig>,
}

/// One accepted item and what became of it.
#[derive(Debug, Serialize)]
pub struct AppliedItem {
    /// The checklist row this answers, echoed back so a summary line can be tied to the
    /// box that was ticked.
    pub id: String,
    /// What was applied, in the words the checklist used for it.
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub outcome: ApplyOutcome,
}

/// Where an accepted item went, or why it did not go anywhere.
///
/// There is deliberately no "applied" without a destination. A summary line that said
/// only "done" would be the exact shape of claim this product refuses: the user has to
/// be able to open the thing that changed.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ApplyOutcome {
    /// Written to this file, abbreviated for display.
    ///
    /// Resolved through [`tervin_core::paths::abbreviate`] rather than spelled out
    /// anywhere: the location differs by platform, and a summary that said
    /// `~/.config/tervin` would be naming a directory that does not exist on macOS.
    Wrote { path: String },
    /// The write was attempted and refused, with whatever refused it saying so.
    Failed { reason: String },
}

/// Everything [`apply`] needs from outside itself.
///
/// The two destinations are parameters rather than resolved here for the reason
/// `ProfileConfig::save_to` takes a path: a test that asserted what lands on disk would
/// otherwise have to write over the developer's own configuration to do it.
pub struct ApplyInputs<'a> {
    pub choices: &'a Choices,
    /// The profile set as it stands. Accepted installs are merged into a clone.
    pub profiles: &'a ProfileConfig,
    pub profiles_path: &'a Path,
    /// Where a folder becomes a recent directory: the real table the jump list reads.
    pub store: &'a block_engine::Store,
    /// That table's database, for the summary. Nothing is opened from it here.
    pub store_path: &'a Path,
}

/// Apply exactly what was accepted, and name the file each write landed in.
///
/// **Nothing that was not accepted is opened, created or touched.** That is a property
/// of this function rather than of its caller: an empty [`Choices`] reaches no writer,
/// so "declining everything changes nothing on disk" holds even for the files an import
/// would otherwise have created — there is no first-run write, no directory made ready,
/// no empty `agents.toml`.
///
/// **Two Claude installs stay two accounts.** Each accepted profile is written with its
/// own `CLAUDE_CONFIG_DIR` in its own `env`, which is what
/// [`AgentProfile::resolved_env`] scrubs the ambient one for. Nothing here merges them,
/// picks a winner, or promotes one to the default: `default_profile` is left exactly as
/// it was, because adopting a work account is not the same as choosing to run as it.
pub fn apply(inputs: ApplyInputs<'_>) -> Applied {
    let ApplyInputs {
        choices,
        profiles,
        profiles_path,
        store,
        store_path,
    } = inputs;

    let mut items = Vec::new();
    let mut written_profiles = None;

    if !choices.profiles.is_empty() {
        let mut merged = profiles.clone();
        for profile in &choices.profiles {
            // Replaced by id rather than appended, so accepting an install twice — the
            // flow is re-runnable from Settings — leaves one profile and not two with
            // the same name.
            merged.profiles.retain(|p| p.id != profile.id);
            merged.profiles.push(profile.clone());
        }

        // One file for all of them, so a summary that named a file per profile would be
        // naming the same file several times — which is exactly what it does, because
        // each row has to say where *that* profile went and the answer is the same file.
        let outcome = match merged.save_to(profiles_path) {
            Ok(path) => {
                written_profiles = Some(merged);
                ApplyOutcome::Wrote {
                    path: tervin_core::paths::abbreviate(&path),
                }
            }
            Err(e) => ApplyOutcome::Failed {
                reason: format!("{} could not be written: {e}", profiles_path.display()),
            },
        };

        for profile in &choices.profiles {
            items.push(AppliedItem {
                id: format!("profile:{}", profile.id),
                label: profile.name.clone(),
                // The profile's own one-line description of what makes it distinct,
                // which for two Claude installs is the config directory each runs
                // under. That is the thing a reader has to be able to check.
                detail: Some(profile.describe()),
                outcome: outcome.clone(),
            });
        }
    }

    for folder in &choices.folders {
        items.push(folder_item(folder, store, store_path));
    }

    Applied {
        items,
        profiles: written_profiles,
    }
}

fn folder_item(path: &str, store: &block_engine::Store, store_path: &Path) -> AppliedItem {
    let id = format!("folder:{path}");
    let label = tervin_core::paths::abbreviate(Path::new(path));

    // Re-checked here rather than trusted from the survey. What is being written is a
    // list of places to go back to, and a folder can be moved between reading the
    // machine and pressing Continue — a row in the jump list that opens nothing is
    // worse than one that was never offered.
    if !Path::new(path).is_dir() {
        return AppliedItem {
            id,
            label: label.clone(),
            detail: None,
            outcome: ApplyOutcome::Failed {
                reason: format!("{label} is not a directory now, so it was not added."),
            },
        };
    }

    let outcome = match store.record_directory(path) {
        Ok(()) => ApplyOutcome::Wrote {
            path: tervin_core::paths::abbreviate(store_path),
        },
        Err(e) => ApplyOutcome::Failed {
            reason: format!("{label} could not be remembered: {e}"),
        },
    };
    AppliedItem {
        id,
        label,
        detail: None,
        outcome,
    }
}

/// What was applied, and where a settings row lives.
#[derive(Debug, Serialize)]
pub struct ApplyReport {
    pub items: Vec<AppliedItem>,
    /// The workspace database, abbreviated.
    ///
    /// Here because the other half of the import — the terminal font and an imported
    /// palette — is applied on the interface's side, into settings rows the running
    /// workspace owns, and those rows have to name where they went in the same summary.
    /// Resolved here rather than there for the reason [`ApplyOutcome::Wrote`] gives: the
    /// path differs by platform and the interface must not spell one out.
    pub settings_path: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_comment_inside_a_string_is_part_of_the_string() {
        // The case a naive stripper gets wrong, and it is not hypothetical: a font
        // family or a `when` clause can contain both slashes and quotes.
        let value = parse_jsonc(r#"{"editor.fontFamily": "Go // Mono", "a": 1}"#)
            .expect("this is valid JSONC");
        assert_eq!(value["editor.fontFamily"], "Go // Mono");
    }

    #[test]
    fn an_escaped_quote_does_not_end_a_string() {
        let value =
            parse_jsonc(r#"{"when": "x == \"y\" // not a comment"}"#).expect("this is valid JSONC");
        assert_eq!(value["when"], r#"x == "y" // not a comment"#);
    }

    #[test]
    fn a_theme_line_that_was_commented_out_is_not_the_theme() {
        let rc = "# ZSH_THEME=\"agnoster\"\nZSH_THEME=\"powerlevel10k/powerlevel10k\"\n";
        assert_eq!(
            zsh_theme(rc).as_deref(),
            Some("powerlevel10k/powerlevel10k"),
            "the live assignment is the one the shell would use"
        );
        assert_eq!(zsh_theme("# ZSH_THEME=\"agnoster\"\n"), None);
    }

    #[test]
    fn the_last_theme_assignment_is_the_one_reported() {
        // What the shell does with the file, and what a `.zshrc` that has been through
        // two frameworks looks like.
        let rc = "ZSH_THEME=robbyrussell\nexport ZSH_THEME='agnoster'\n";
        assert_eq!(zsh_theme(rc).as_deref(), Some("agnoster"));
    }
}
