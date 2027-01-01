//! The work model's IPC: Specs, board Tasks, launch previews, verdicts, and Runs.
//!
//! **A Spec is a file and a row, and the split is decision 6.** The text lives at
//! `.tervin/specs/<slug>.md`, versioned with the code it describes and arriving with
//! `git clone`; `block-engine`'s `spec_file.rs` reads it and may never write it. The
//! review state, which is not in the file, lives in `tervin-work`'s SQLite board:
//! where the Spec is in its lifecycle, what text was approved, and the resolution
//! written against each open question. Neither half is moved into the other. This
//! module is the only place the two meet, which is why it is here rather than in
//! either crate: `block-engine` does not know the board exists and `tervin-work`
//! cannot reach a file.
//!
//! **Spec editing classifies no risk and runs nothing.** Its six reads and three
//! writes over a directory and a database. The one write that leaves the database is
//! [`save_spec_text`], and it is the user editing a document in front of them and
//! pressing Save, which is the same argument `plan_save` makes for not going through
//! Tervin Rules: the destructive actions the rules engine exists for are the ones an
//! *agent* takes on a user's files.
//!
//! ## Every path, and what bounds it
//!
//! The audit `commands.rs` opens with covers the commands in that file, and this
//! module is a second file with commands in it, so it carries its own. The rule is the
//! same: which of them check anything is not a question a reader should have to answer
//! by reading every function body.
//! `every_command_here_is_named_in_the_path_argument_above` fails when a command is
//! added without a line here.
//!
//! **The rule is applied to the paths beside the one in question, and the first round of
//! this module got that wrong three times.** A save checked its destination and not the
//! temporary file next to it; a listing declined to read an oversized file and the read
//! path then read it; a slug could not escape the specs directory and the specs
//! directory itself could be a link out of the project. A rule applied to one path and
//! not to the path next to it is not a rule, so the list below is by *path* rather than
//! by command.
//!
//! *No command takes a path from the webview.* Every one of the six names a `SpecId`
//! and nothing else, so there is no path parameter to traverse with:
//!
//! - [`spec_list`] takes nothing. It reads `<project>/.tervin/specs/`, composed here
//!   from `AppState::project_root` and two constants, and is the only route in this
//!   module that discovers anything.
//! - [`spec_read`], [`spec_approve`], [`question_resolve`] and [`spec_validate`]
//!   take an id, look the row up in the board, and read the file its stored slug names.
//! - [`spec_trace_warden`] takes an id and the path of the Warden CLI the panel drew. That
//!   path is only compared with the one resolved here, and never opened.
//! - [`spec_save`] takes an id and the text.
//!
//! [`launch_preview`] fetches Git remotes and records a host-owned preview.
//! [`task_launch`] consumes it, checks out its pinned SHA below the host worktrees
//! directory, and starts the selected runtime. Neither takes a filesystem path
//! from the webview; both scope the Task through [`task_row`].
//!
//! [`route_show`] and [`route_rate`] (spec 002) take a Thread id and, for the second, one
//! of three rating words, never a path; each reads or changes that Thread's one route row
//! in the board.
//!
//! [`orbit_doctor`], [`orbit_init`], [`orbit_preview`], [`orbit_launch`], [`orbit_resume`],
//! [`orbit_refresh`], [`orbit_runs`], [`orbit_report`] and [`orbit_verify`] (spec 018) take a
//! Task id, a mode word, a digest or the sheet's line and goal, never a path. Each runs
//! `orbit` with `--repo` set to the root `AppState` holds, read in `orbit.rs`; Orbit's
//! records and captured timelines live under `data_dir()/orbit`, named by a run id
//! `orbit.rs` checks before it is ever a file name or an argument.
//!
//! [`partner_check`], [`partner_launch`], [`partner_stop`] and [`partner_answer`] (spec 026)
//! take a Task id and, for the first two, the sheet's draft, slug and line, never a path the
//! program is found at: `stack-partner` sits in the `bin` folder under the install path the
//! Claude host's plugin list reports, run in the root `AppState` holds. The draft's `--spec`
//! and `--scope` values are handed to the wrapper as arguments, never opened here.
//! [`stack_status`] and [`stack_doctor`] take nothing; they run `stack-graph status` on that
//! root and `stack-doctor` on the Claude config directory of Tervin's own environment.
//!
//! [`remote_reconnect`], [`remote_fetch`] and [`remote_resume`] (spec 045) take a Task id of
//! the open project's board, never a path or a host: the alias, the host's repository,
//! worktree and session are the ones the launch recorded on that Task, and the local
//! worktree [`remote_fetch`] cuts goes under `worktrees_dir()`. [`remote_disconnect_settings`]
//! takes nothing, and [`remote_disconnect_setting_save`] an alias `ssh` would accept and one
//! of the two choices that are built. `agent_move_check`, `agent_move` and `agent_move_give_up`
//! in `remote/moving.rs` (spec 063) take a Task id of that board too; the first an alias and an
//! absolute path on that host, which only its own shell reads, and the second the sheet the first
//! answered, which is composed again and has to be the same.
//!
//! [`insights_series`] takes one RFC 3339 instant, never a path, and reads counts from the
//! board's `verdicts`, `gate_requests` and `task_transitions`, scoped to the open project's key
//! as the `task_*` commands are; it returns no text read from a row. [`verdict_recent`] takes
//! nothing and returns that project's verdicts with their notes and their Tasks' titles.
//! [`isolation_probe`] asks docker what it has (spec 008): `Read` starts no container,
//! and `CheckImage` names a profile by id, which must be one of the loaded profiles, and
//! starts the short version read and observation containers, each bounded and removed.
//! [`isolation_defaults_save`] writes this project's table in `config_dir()/isolation.toml`
//! and nothing else. Each takes extra mounts as data and runs nothing on them; the project is
//! `project_key` of the root `AppState` holds, never one the webview names.
//!
//! [`gate_list`] reads this project's review Tasks and their Pr gates, and [`task_change`] what one
//! of them would merge, from the checkout that Task records, where
//! `crate::commands::review_read_root` lets Review read it. [`gate_answer`]
//! and [`task_verdict`] scope that same identity before deciding anything. An approval
//! squashes into the project's current checkout, validates the stored worktree against
//! Git's own listing, and cleans up only after the merge and decision have landed.
//! They accept no filesystem path. The verdict table records the human decision;
//! ruling AF deliberately adds nothing to the sealed command ledger.
//!
//! [`merge_queue::merge_queue_list`] and [`merge_queue::merge_queue_next`] (spec 013 US2) take
//! nothing. The second puts the first approved Task that waits on the project's branch in the
//! worktree its row names, runs the project's checks there under `crate::gates`' rules, and
//! squashes it as an approval does.
//!
//! [`run_list`], [`run_trace`], [`run_trace_markdown`] and [`run_trace_statement`] read the
//! machine's ledger,
//! like `ledger_recent`; their ids and optional Task/Spec filters are SQL values, never
//! paths. Pages contain at most 200 Runs and a trace reads at most 1000 Thread event
//! rows, stating the bound and undecodable count. No spill file, raw payload pointer,
//! parent Run or mutable board row is followed. Markdown, and the same trace as an unsigned
//! in-toto statement, are returned to the window for an explicit clipboard copy, not sent to
//! MCP or ctl.
//!
//! [`pr_compose`] takes a Task id, never a path. It reads that Task's row, its Spec through
//! [`spec_file`] as the Spec reads do, its newest Run's trace under the bounds above and the
//! project's remote URL, and returns a draft to the window. Nothing is sent anywhere.
//!
//! [`pr_status`], [`pr_create`], [`pr_check_log`] and [`pr_merge`] take a Task id, never a
//! path, and run the person's own `gh` through `pull_request.rs`, which opens the audit of
//! what each sends and what it refuses.
//!
//! *The other `task_*` commands and [`plan_gate_approve`] take no path and open no file.*
//! [`task_list`], [`task_create`], [`task_update`], [`task_token_limit`] and [`task_move`],
//! [`task_delete`], [`task_criteria_set`] and [`plan_gate_approve`] are reads and writes
//! over the board's database and nothing else, which is why they are one line here rather
//! than eight. What bounds them instead is the project scope below: the id they take
//! names a row, and a row on another project's board is not found. The one exception is spec
//! 023's link: when a criterion names a `spec_criterion`, [`task_create`], [`task_criteria_set`]
//! and [`plan_gate_approve`] read the Task's Spec file through [`open_spec`], the route and
//! bounds the Spec reads use, under the Spec operation lock, to refuse an id it does not write.
//! [`speckit_import`] reads one `specs/NNN-*/tasks.md` under `crate::speckit`'s rules, files a
//! Task for each line the board holds none for, and writes no file. [`speckit_save_ticks`] ticks
//! that file's lines for the Tasks that are done, and [`clarifications_write`] adds the answers a
//! person gave to that feature's questions to its `spec.md`; [`question_resolve`] writes neither.
//! [`speckit_issues`] and [`speckit_issues_create`] read that file the same way and take no
//! other path; what they reach is GitHub, through the person's own `gh` in the open project,
//! under `crate::issues`' rules: each create passes Rules as the person's command.
//! [`launchpad_list`] and [`launchpad_take`] take no path either and only read GitHub, the same
//! way; the second files a Task.
//! [`project_gates_list`], [`project_gates_save`] and [`task_gates_run`] take no path: a check
//! runs where its Task's row says the launch cut a worktree, under `crate::gates`' rules.
//! [`task_archive`] also retires a rejected Task's registered Git checkout without
//! forcing worktree removal or branch deletion; uncommitted work remains on disk.
//!
//! *The three `role_*` commands take no path and open no file either.* [`role_list`],
//! [`role_save`] and [`role_delete`] are reads and writes over the board's `roles` table.
//! What bounds them is the same project scope: [`role_save`] reads the row it is about to
//! overwrite through `Store::role`, which is scoped, so a Role belonging to another
//! project is not found rather than adopted, and [`role_delete`] is scoped inside the
//! store's own `DELETE`. What they check beyond that is input the form can get wrong: a
//! name, a colour and a glyph. See the Role section below.
//!
//! *The two `board_rule_*` commands take no path and open no file.* [`board_rule_list`]
//! and [`board_rule_save`] read and write the board's `board_rules` table, scoped to the
//! project key of the root `AppState` holds, never one the webview names; the draft
//! refuses any field it does not name, so a window cannot set a trip, a time or a project.
//!
//! *The three `comment_*` commands take a checkout path and open no file.* [`comment_list`],
//! [`comment_save`] and [`comment_delete`] compare `worktree` as a string with the `worktree`
//! of this project's unfinished Tasks, and use it for nothing else (`finding_list` and
//! `finding_judge` in `reviewers.rs` do the same for `findings`): it names which Task's
//! `line_comments` rows they read or write, scoped to the project key `AppState` holds, and a
//! path no one Task holds reaches no row.
//!
//! *The slug*, on every route including the read ones, goes through [`spec_file`],
//! which checks it component by component rather than by canonicalising: a Spec saved
//! for the first time names a file that does not exist, and `confined_to_project`
//! needs one that does. The check is on the read routes as well as the write one,
//! because a row written by something other than a listing is the case it exists for.
//!
//! *The directory*, on every route that reads, goes through [`held_specs`], which opens
//! the resolved project root and then `.tervin` and `specs` below it, each by descriptor
//! with no link followed, and holds the last. A cloned repository can make either a link
//! to anywhere on the disk, and a slug that cannot escape a directory buys nothing if the
//! directory is the escape; held, a name swapped afterwards moves a name and not the
//! directory read from (#245). Missing is not a failure: a project with no
//! `.tervin/specs` has no Specs. The save
//! does not use it: it reaches and makes the directory through the notebook's walk,
//! `commands::tervin_directory_inside_after`, one name at a time below a directory it
//! holds, because a check by path and a `mkdir` by path are two looks at a name that a
//! rename can change between them.
//!
//! *The file itself*, on every route, goes through [`read_snapshot`], which is ruling
//! R19: opened relative to the held directory refusing a link and without blocking, a
//! regular-file check and the `MAX_MEMBER_BYTES` bound on the opened file's own `fstat`,
//! and then **one** read, itself stopped one byte past the bound so a file that grows is
//! refused rather than read to its end (#245). Every field a caller gets is derived from that one snapshot, the
//! parsed sections and the editor's text alike, because two reads of a file somebody is
//! editing are two documents and an approval bound to one of them is bound to nothing.
//!
//! *The temporary file* a save writes through has two defences and they are separated
//! so that each can be exercised. [`temp_path`] mints a name carrying a fresh uuid, so a
//! planted link is never the path a save touches and two windows never race on one name;
//! `commands::replace_beside` creates it with `O_CREAT | O_EXCL | O_NOFOLLOW` relative to
//! the directory it holds, which refuses an existing name, a symlink included, whatever
//! chose it. The second is the guarantee and the first is a convenience, because a
//! property of a *name* holds only while the name stays unguessable. They were one
//! function until fix round 2, and the cost of that was measured: the exclusive create
//! could be removed and the whole crate stayed green, because the only test aimed at the
//! hole aims at a name the uuid means the save never touches. The Spec save had its own
//! `replace_file` until spec 037's T034, which checked and wrote by path; it writes the
//! way the other three saves of project text do now. The destination is checked whether
//! or not it exists, which the first round did not: the check was an `if let Ok(meta)`,
//! so a missing path skipped it entirely, and a missing path is exactly what a first save
//! is aimed at.
//!
//! *Bounds on a directory somebody else wrote.* `.tervin/` arrives with `git clone`, so
//! the specs directory is untrusted input in exactly the sense ARCHITECTURE.md's
//! `.tervin/` section means. [`spec_list`] reuses `workspace_dir`'s own two numbers
//! rather than inventing a second pair: at most `MAX_MEMBERS` files, and
//! `MAX_MEMBER_BYTES` per file.
//!
//! **The listing says when it was cut short.** A file left out of a list looks exactly
//! like a file that is not there, and a Spec silently missing from the surface is the
//! honesty rule broken in the quietest available way. So a file too large to read is
//! listed with the reason, and a directory holding more than the cap sets
//! [`SpecSummary::listing_truncated`] on every row it did return. The flag is the same
//! fact repeated rather than a field on a wrapper, because `spec_list` answers with a
//! list; the surface reads it off the first row and draws one sentence.
//!
//! *Consent is not asked here, and the `.tervin/` section says why.* The gate is on
//! submission: `workflow_plan` and `notebook_plan` refuse until consent is on record
//! because they turn a committed file into command lines a shell will run. Reading a
//! document is not that, and neither is saving one, which is the same line
//! `notebook_save` sits on.
//!
//! ## What identifies a Spec, which is ruling R16
//!
//! **The project root and the slug together, and never the id in the frontmatter.**
//! `paths::board_db()` is one file for the whole machine. A row found by slug alone made
//! two projects that each hold a `design.md` into one Spec: reviewing one gave the other
//! its identity and its approval, approving one promoted the other's Tasks, and saving
//! one wrote the other's row. Every Spec file operation is scoped by the project root,
//! and `tervin-work`'s Spec listing requires that root as well.
//!
//! The frontmatter id is not the key either, and that is the same ruling from the other
//! side: it is the file's claim about itself, so a file a stranger wrote would otherwise
//! name a row in your database, and a copy of a spec file keeping its frontmatter took
//! over the original's review state on the next listing. It is stored as `declared_id`
//! and reported: two files in one project claiming one id is a fact about the repository,
//! and the honest answer is to say so on both rows rather than to pick a winner.
//!
//! Host operations by id compare the row's root with the canonical current root before
//! any file or question access. Spec operations also hold the board's persistent lock
//! sidecar across reads, invalidation, replacement, approval and promotion. Separate
//! hosts share it; SQLite commits remain separate so a crash cannot restore an approval
//! after file replacement. The lock lives beside the board, not in the project, and is
//! never unlinked. See [`spec_operation`].
//!
//! ## A Task is scoped the same way, and by its own column
//!
//! **Every `task_*` command is scoped by the project root, and the scope is read off the
//! Task rather than off its Spec.** `Task::project_root` is a column in `tervin-work` for
//! that reason, added in phase 3 task 7, and the alternative was considered and does not
//! work: a Task's Spec cannot carry the scope, because the two kinds of Task that have no
//! Spec are the one a person files directly (decision 25 gives it a status of its own) and
//! the one a deleted Spec leaves behind, since `tasks.spec_id` is `ON DELETE SET NULL`
//! precisely so that deleting a Spec keeps the work done under it. A board scoped through
//! the Spec draws neither, which is rows kept and unreachable. The column also makes the
//! key usable: `<PREFIX>-<n>` takes its prefix from the repository's own name, so two
//! checkouts whose directories start alike both want `TERV-1`.
//!
//! [`task_row`] is the one door. It reads the row, compares its `project_root` to the
//! open project's key, and answers "there is no Task <id> on this project's board" for a
//! row belonging to another project as well as for one that does not exist. One sentence
//! for both, because both are true and because the difference is a fact about somebody
//! else's board.
//!
//! ## A Role is scoped the same way, and three of its columns are the host's
//!
//! **A Role belongs to one project**, which is ruling R11 reaching the third board noun
//! and is what `roles.project_root` was added for at schema 5: the board's file is one
//! per machine, so without the column a `TESTER` written for one repository is offered at
//! every launch in every other, and two projects cannot each have a `Reviewer`. The
//! webview never names the root. It is read from `AppState` here exactly as the `task_*`
//! commands read it, so the only project a window can write a Role into is the one it is
//! open on.
//!
//! **A Role written before that column carries the empty root**, is listed in every
//! project, and is bound to one by being saved. That is the store's decision and this
//! module is the route that acts on it: [`role_save`] always writes the open project's
//! root, so editing such a Role in this window is what adopts it. Until somebody does,
//! it is offered everywhere, which is exactly the reach it had before the column existed.
//!
//! **`project_root`, `created_at` and `updated_at` are not on [`RoleDraft`]** and each is
//! absent for its own reason. The root is half of what identifies the row. `created_at`
//! is when the Role was created, and a form that rebuilt a `Role` with a fresh timestamp
//! would move it forward on every edit — the store's upsert no longer overwrites it, and
//! this is the other half of that fix: the value written back is the one read out.
//! `updated_at` is now, and a caller able to name it could record an edit as having
//! happened yesterday. All three ride in `opened`, the Role as the editor read it, which is
//! compared with the row and never written.
//!
//! **A glyph is required of a new Role and never removed from one that has one.**
//! [`checked_glyph`] is the whole of that rule and carries the argument.
//!
//! ## What decides a new Task's status, which is R5 and decision 25
//!
//! Never the caller. [`status_for`] is the one place it is decided and it reads the Spec:
//! `ready_for_agent` under a Spec somebody approved, `backlog` under one nobody has, and
//! `ready_for_agent` for a Task with no Spec at all, which is a Task nobody is waiting on
//! a review for. A `status` field on [`TaskDraft`] would let the webview file a card
//! straight into `in_progress` under an unapproved Spec, which is the thing the gate
//! exists to stop.
//!
//! ## A file with no row is adopted, and that is a write on a read
//!
//! [`spec_list`] files a `Draft` row for a spec file the board has never seen. It is
//! worth stating plainly because a listing that writes is surprising. The alternative is
//! a summary with no `SpecStatus` at all, and then every command that names a Spec would
//! have to carry a second arm for a Spec that has no identity yet. `Draft` is not a
//! guess: it is "being written, not yet asked to be reviewed", which is the true state of
//! a file nobody in this database has reviewed.
//!
//! **Adoption creates and never overwrites.** `Store::adopt_spec` is one transaction
//! that inserts or does nothing and then reads back whichever row is there, so two
//! windows opening one project cannot both decide the row is absent, and a listing can
//! never write `Draft` over an approval. The one field a listing does keep in step with
//! the file is `declared_id`, which decides nothing and is the input to the duplicate
//! report; the status, the approval and the approved digest are what somebody decided
//! and a listing does not touch them.
//!
//! The row's id is minted here and is **not** written back into the file: section 8.2
//! says the file is written only by `spec_save` on an explicit Save, and a listing that
//! edited somebody's committed document would be exactly the write this module's other
//! half refuses.
//!
//! ## An approval names a document, which is ruling R17
//!
//! [`spec_approve`] takes the digest of the text the surface displayed. The host reads
//! one bounded snapshot, hashes it, and refuses a mismatch with a sentence saying the
//! file changed since it was read. Without that, an edit landing between the surface
//! drawing the Spec and the reader pressing Approve was approved unseen and every Task
//! under the Spec was promoted on it, which is the honesty rule in its plainest form:
//! approving a document you were not shown is the interface claiming a certainty the
//! user never gave it.
//!
//! The digest is `block_engine::run::spec_hash`, which is the function `runs.spec_hash`
//! is computed with, so a Run and an approval can be said to be about one document
//! rather than about one row. Two hash functions for one concept is the drift the
//! one-list rule exists to prevent.
//!
//! ## A save invalidates before it replaces, which is ruling R18
//!
//! The rename that replaces a spec file commits before any database write could, so a
//! database error or a process killed between the two left a replacement document on
//! disk under a row still reading `Approved` with the previous text's digest in it, and
//! the error neither restored the file nor invalidated the approval.
//!
//! So the order is: take the approval off durably, replace the file, then record the
//! metadata the new text implies. A process that dies at any point leaves a Spec that is
//! not approved beside a file that is either the old one or the new one, and no
//! combination of those is a claim about a document nobody agreed to. A retry tells the
//! interrupted state from a save that never happened by the pair `status` and
//! `spec_hash`: a save that never started leaves `Approved` with a digest, and one that
//! was interrupted leaves `Clarifying` with none.
pub mod arena;
pub mod evidence;
pub mod judge;
pub mod merge_queue;

use crate::commands::{blocking, CommandError, Expected, Result};
use crate::orbit;
use crate::pull_request::{
    CreateDraft, Created, Gh, MergeShown, Merged, PullRequestView, PullRequests,
};
use crate::state::AppState;
use crate::warden::Warden;
use block_engine::run::Gate;
use block_engine::workspace_dir::{MAX_MEMBERS, MAX_MEMBER_BYTES};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::State;
use tervin_core::{PermissionLevel, ThreadId, Timestamp, ToolKind, Verdict};
use tervin_work::traceability::TestAnswer;
use tervin_work::{
    Criterion, CycleTimes, Decision, DecisionSource, ExecutionMode, Filing, GateAnswer, GateKind,
    GateRequest, GateWaits, Isolation, MoveActor, NewCard, ProjectGate, PullRequestState, Role,
    RoleGlyph, RoleId, Spec, SpecId, SpecQuestion, SpecStatus, Store as Board, Task, TaskEdit,
    TaskFilter, TaskId, TaskStatus, VerdictCounts, VerdictList,
};

/// The directory a Spec's file lives in, under the project's `.tervin/`.
///
/// Beside `workspace_dir::Member`'s five locations rather than one of them, for the
/// reason `spec_file.rs` opens with: a Spec is board vocabulary and not a workflow, a
/// notebook, saved commands or a layout.
const SPECS_DIR: &str = "specs";

/// The extension a spec file has, and the only one this module lists.
///
/// A directory under somebody else's control holds whatever they put there, and a
/// `.png` read as markdown would be a screenful of bytes in a surface. The parser
/// itself has no opinion on the name; the discovery is where the question belongs.
const SPEC_EXTENSION: &str = "md";

/// What a save's temporary file is called, after the slug and a fresh uuid.
///
/// Deliberately not `md`, so a temporary file that survived a crash is not listed as a
/// Spec by the next launch.
const TEMP_EXTENSION: &str = "tervin-tmp";

/// How long a slug may be.
///
/// A slug is a file name a person types, and this is far past any of them and far
/// short of a path a filesystem would refuse outright. The bound exists because "it is
/// checked character by character" is not a bound on length.
const MAX_SLUG: usize = 100;

/// A board-wide gate also covers adoption, before a Spec has an id. Its file lives
/// beside the canonical database, never in a cloned project. Never unlink it: a
/// replacement inode would let two hosts each believe they held the same lock.
/// SQLite writes still commit separately so a crash cannot undo invalidation after
/// a file replacement. External editors do not participate in this host protocol.
pub(crate) struct SpecOperation {
    _file: Option<std::fs::File>,
    _memory: Option<parking_lot::MutexGuard<'static, ()>>,
}

pub(crate) fn spec_operation(board: &Board) -> Result<SpecOperation> {
    let Some(path) = board.path() else {
        // In-memory boards cannot be shared across processes. This conservative
        // gate also avoids retaining one registry entry for every temporary board.
        static MEMORY: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
        return Ok(SpecOperation {
            _file: None,
            _memory: Some(MEMORY.lock()),
        });
    };
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        use std::os::unix::fs::OpenOptionsExt;
        let mut name = path.canonicalize()?.into_os_string();
        name.push(".spec-lock");
        let file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            // The sidecar contains no data, but must never follow a planted link.
            .custom_flags(libc::O_NOFOLLOW)
            .mode(0o600)
            .open(PathBuf::from(name))?;
        if !file.metadata()?.is_file() {
            return Err(CommandError::new(
                "spec_lock",
                "The board's Spec lock is not a regular file.",
            ));
        }
        #[cfg(test)]
        {
            // Report actual contention so race regressions need no sleeps or guesses
            // about whether the other worker has reached its lock yet.
            // SAFETY: the live file owns the fd for the duration of this probe.
            let result = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) };
            if result != 0
                && std::io::Error::last_os_error().kind() == std::io::ErrorKind::WouldBlock
            {
                tests::spec_checkpoint(tests::SpecPoint::Contended);
            }
        }
        loop {
            // SAFETY: the open file owns this fd until the guard is dropped. flock
            // releases on close, including when the host process is killed.
            if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) } == 0 {
                return Ok(SpecOperation {
                    _file: Some(file),
                    _memory: None,
                });
            }
            let error = std::io::Error::last_os_error();
            if error.kind() != std::io::ErrorKind::Interrupted {
                return Err(CommandError::new("spec_lock", error));
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Err(CommandError::new(
            "spec_lock",
            "Spec file operations need the Unix host's process lock on this build.",
        ))
    }
}

/// Every Task this process holds, by lock file.
static TASK_HOLDS: parking_lot::Mutex<std::collections::BTreeMap<PathBuf, Held>> =
    parking_lot::Mutex::new(std::collections::BTreeMap::new());

struct Held {
    file: std::fs::File,
    /// How many holds are on it.
    count: usize,
    /// What the one hold is for, where it lets no other beside it ([`hold_task_alone`]).
    alone: Option<String>,
}

/// This process's hold on a Task: while one exists no other Tervin on the same board can launch,
/// delete, or give a verdict on it (#786). The kernel ends it with the process, however that dies.
///
/// No file for a board in memory, which no other process can open.
pub struct TaskHold {
    file: Option<PathBuf>,
    pub(crate) task: TaskId,
}

impl Drop for TaskHold {
    fn drop(&mut self) {
        let Some(path) = &self.file else { return };
        let mut holds = TASK_HOLDS.lock();
        let Some(Held { file, count, .. }) = holds.get_mut(path) else {
            return;
        };
        *count -= 1;
        if *count == 0 {
            // Said rather than left to the close: a child between its fork and its exec still
            // has the file open.
            let _ = file.unlock();
            holds.remove(path);
        }
    }
}

/// Hold `task` for this process, or refuse because another Tervin does. A process refuses itself
/// only while it has a [`hold_task_alone`], so what a window may do to its own agents is decided
/// where it always was.
///
/// The lock file is never unlinked, for [`SpecOperation`]'s reason.
pub fn hold_task(board: &Board, task: &TaskId) -> Result<TaskHold> {
    hold_task_for(board, task, None)
}

/// [`hold_task`] for one act that a verdict, a launch or a second act of its kind must not come
/// between: until it is dropped this process refuses itself too, saying that Tervin is `doing` it,
/// and it is itself refused while anything here holds the Task. Nobody waits for it, so an act as
/// long as a connection to a host keeps no other action waiting.
pub(crate) fn hold_task_alone(board: &Board, task: &TaskId, doing: &str) -> Result<TaskHold> {
    hold_task_for(board, task, Some(doing))
}

fn hold_task_for(board: &Board, task: &TaskId, alone: Option<&str>) -> Result<TaskHold> {
    use std::os::unix::fs::OpenOptionsExt;
    let held = |file| TaskHold {
        file,
        task: task.clone(),
    };
    let Some(board) = board.path() else {
        return Ok(held(None));
    };
    let failed = |e: std::io::Error| {
        CommandError::new(
            "task_lock",
            format!("Whether another Tervin runs this Task's agent could not be checked: {e}"),
        )
    };
    let mut dir = board.canonicalize().map_err(failed)?.into_os_string();
    dir.push(".task-locks");
    let path = PathBuf::from(dir).join(task.as_str());
    let mut holds = TASK_HOLDS.lock();
    if let Some(here) = holds.get_mut(&path) {
        if let Some(doing) = &here.alone {
            return Err(CommandError::new(
                "task_busy",
                format!("Tervin is {doing} now. Try again when that has finished."),
            ));
        }
        if alone.is_some() {
            return Err(CommandError::new(
                "task_busy",
                "Tervin is changing this Task or running an agent on it now. Try again when that \
                 has finished.",
            ));
        }
        here.count += 1;
        return Ok(held(Some(path)));
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(failed)?;
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .custom_flags(libc::O_NOFOLLOW)
        .mode(0o600)
        .open(&path)
        .map_err(failed)?;
    match file.try_lock() {
        Ok(()) => {}
        Err(std::fs::TryLockError::WouldBlock) => {
            return Err(CommandError::new(
                "agent_elsewhere",
                "Another Tervin on this Mac holds this Task: it is running the Task's agent, or \
                 changing the Task now. Stop the agent there or quit that Tervin, then try again.",
            ));
        }
        // Only a file system with no flock goes on without one, as a file write does (#463).
        Err(std::fs::TryLockError::Error(e))
            if matches!(e.raw_os_error(), Some(libc::ENOTSUP | libc::EOPNOTSUPP)) => {}
        Err(std::fs::TryLockError::Error(e)) => return Err(failed(e)),
    }
    let alone = alone.map(str::to_owned);
    let count = 1;
    holds.insert(path.clone(), Held { file, count, alone });
    Ok(held(Some(path)))
}

/// [`hold_task`] where nothing holds the Task, this process included, which that never says no to.
pub(crate) fn hold_if_free(board: &Board, task: &TaskId) -> Option<TaskHold> {
    let hold = hold_task(board, task).ok()?;
    let path = hold.file.as_ref()?;
    // Asked of the file again: a file system with no flock lets `hold_task` through, and there
    // nothing says that another Tervin is not at work on it.
    let alone = TASK_HOLDS
        .lock()
        .get(path)
        .is_some_and(|here| here.count == 1 && here.file.try_lock().is_ok());
    alone.then_some(hold)
}

/// One Spec, as a row in the list.
///
/// Every count here is a count of something read from the file rather than of
/// something the board decided: the open questions are the ones with no resolution,
/// the criteria are the checklist items, and `unparsed_lines` is how many lines this
/// build could not classify. `criteria_met` has a denominator and it is the only one
/// in this module, because the criteria somebody wrote are the criteria.
#[derive(Debug, Clone, Serialize)]
pub struct SpecSummary {
    /// The board's own id for this Spec, minted when the row was filed.
    ///
    /// Not the id in the file's frontmatter, which is [`SpecSummary::declared_id`] and
    /// is the file's claim about itself: ruling R16.
    pub id: SpecId,
    /// The project this Spec belongs to, as the key the board is scoped by.
    pub project_root: String,
    /// The `<slug>` of the file, which is how the Spec is found on disk.
    pub slug: String,
    /// The id the file's frontmatter claims, where it claims one. Reported, never used
    /// to find anything.
    pub declared_id: Option<SpecId>,
    pub title: String,
    pub status: SpecStatus,
    /// The file's path as text, for the provenance line. Absolute, because that is
    /// what a reader copies and pastes into an editor.
    pub path: String,
    pub repos: Vec<String>,
    pub execution_mode: ExecutionMode,
    pub skill_profile: Option<String>,
    pub open_questions: usize,
    pub criteria_total: usize,
    pub criteria_met: usize,
    /// How many lines of the file this build could not place in a section.
    pub unparsed_lines: usize,
    /// Why this file could not be read or its header could not be parsed, where
    /// either is true. `None` is "nothing went wrong", never "nothing was checked".
    pub problem: Option<String>,
    /// Whether the directory held more spec files than [`MAX_MEMBERS`].
    ///
    /// The same value on every row, deliberately: see the note in the module header.
    pub listing_truncated: bool,
    /// The digest of the snapshot this summary was built from, or `None` where there
    /// was no snapshot to hash.
    ///
    /// What [`spec_approve`] is given back: an approval names the text that was shown,
    /// and this is how the surface says which text that was. `block_engine::run::spec_hash`,
    /// which is the function `runs.spec_hash` is computed with.
    pub hash: Option<String>,
    /// The digest that was approved, where an approval is current.
    ///
    /// Beside `hash` rather than instead of it, because the interesting case is the two
    /// differing: a Spec approved and then edited on disk is still `Approved` and is no
    /// longer the document anybody approved, and only a surface holding both can say so.
    pub approved_hash: Option<String>,
    pub updated_at: Timestamp,
    pub approved_at: Option<Timestamp>,
    /// What spec-kit's directory holds, for a Spec that is one of its features and not a
    /// file under `.tervin/specs/`. Such a Spec has no board row and nothing writes it.
    pub speckit: Option<crate::speckit::Facts>,
}

/// One acceptance criterion, as the checklist item the file holds.
pub use tervin_core::work::SpecCriterion;

/// One open question, joined to the resolution the board holds for it.
///
/// `id` is the question's key within its source, the board's row id for a `.tervin/specs`
/// question, and not an index into the file, because [`question_resolve`] names one
/// question and an index moves when somebody adds a question above it.
#[derive(Debug, Clone, Serialize)]
pub struct SpecQuestionView {
    pub id: String,
    pub text: String,
    /// The person's decision where there is one, then the board's older answer, then the
    /// file's own `resolution:` line, a blank one from any of them counting as none: every
    /// answer an earlier build drew is drawn the same (spec 032).
    pub resolution: Option<String>,
    pub resolved_at: Option<Timestamp>,
    /// Who asked it, which is the row's tag (spec 032 FR-008).
    pub source: DecisionSource,
    /// The answer a person gave here, where one was.
    pub decision: Option<DecisionView>,
    /// What an agent wrote beside the question, on a row a Grill or a Clarify raised.
    pub asked: Option<GrillAsk>,
}

/// A Grill's question as its agent asked it, and the Task it grilled. An agent's words: drawn,
/// never acted on.
#[derive(Debug, Clone, Serialize)]
pub struct GrillAsk {
    /// `None` where the Task was deleted since.
    pub task_key: Option<String>,
    /// `None` where the stored question is not one this build reads.
    pub question: Option<orbit::InquisitorQuestion>,
}

/// A recorded answer, as a row draws it.
#[derive(Debug, Clone, Serialize)]
pub struct DecisionView {
    pub answer: String,
    pub chosen_option: Option<String>,
    pub decided_at: Timestamp,
    /// The producer's own id for it, as Orbit's `dec-answer-<q>`.
    pub foreign_id: Option<String>,
    pub unblocks: Vec<String>,
    /// Whether Save has written it into the file (a spec-kit answer).
    pub written_to_file: bool,
}

impl From<&Decision> for DecisionView {
    fn from(decision: &Decision) -> Self {
        Self {
            answer: decision.answer.clone(),
            chosen_option: decision.chosen_option.clone(),
            decided_at: decision.created_at,
            foreign_id: decision.foreign_id.clone(),
            unblocks: decision.unblocks.clone(),
            written_to_file: decision.written_to_file_at.is_some(),
        }
    }
}

/// Whether a question still waits on an answer. The one rule the Specs row, the Board card
/// and the blocking finding all count by (spec 032 FR-004). A spec-kit question's `resolution`
/// is its file's alone, so an answer given here and not saved yet leaves it open.
pub fn is_open(question: &SpecQuestionView) -> bool {
    question.resolution.is_none()
}

/// A Spec in full: the row, the file, and what the two say together.
#[derive(Debug, Clone, Serialize)]
pub struct SpecDetail {
    pub summary: SpecSummary,
    /// The file exactly as it is on disk, which is what the editor edits. Empty where
    /// the file could not be read, with `read_problem` saying why.
    pub text: String,
    pub requirements: String,
    /// The same section a line at a time, with the ids `R1:` gives (spec 023).
    pub requirement_rows: Vec<tervin_core::work::Requirement>,
    pub criteria: Vec<SpecCriterion>,
    pub questions: Vec<SpecQuestionView>,
    pub constraints: String,
    pub decisions: String,
    /// Every line this build could not classify, verbatim and in the file's order.
    ///
    /// Section 6's clause for this surface: unparsed lines are shown raw. Dropping
    /// them would make the surface quietly incomplete about somebody's own document.
    pub raw: Vec<String>,
    pub read_problem: Option<String>,
    pub frontmatter_problem: Option<String>,
    pub findings: Vec<Finding>,
    /// How many Tasks the board holds under this Spec.
    ///
    /// A count and not the rows. A card is drawn on the Board, and a second rendering
    /// of one here would be a second list: the surface says how many there are and
    /// names where they are. Zero is the ordinary answer in this phase, because nothing
    /// in task 6 creates a Task at all, and the surface draws that as an absence with
    /// the sentence naming what fills it rather than as a control that does nothing.
    pub task_count: usize,
    /// The `tasks.md` of a spec-kit feature that has one. `None` for Tervin's own Specs.
    pub tasks_md: Option<crate::speckit::TasksMd>,
    /// One row per requirement with an id: the criterion, Task and test hops that exist
    /// (spec 023 US1), from the same read as `findings`.
    pub trace: Vec<tervin_work::traceability::TraceRow>,
    /// Every answer on record that this Spec's questions, and its Tasks' runs, were given, in the
    /// order they were given (spec 032's "Decided on").
    pub decided: Vec<DecidedRow>,
}

/// One answer on record, by the question as it was asked.
#[derive(Debug, Clone, Serialize)]
pub struct DecidedRow {
    pub question: String,
    pub source: DecisionSource,
    pub decision: DecisionView,
    /// The Task whose run asked it.
    pub task_key: Option<String>,
    /// Whether the file still asks it. `None` for a question that was never in a file, and where
    /// the file could not be read.
    pub asked: Option<bool>,
}

/// `of_spec`, each with whether the file still asks it, and what each of `tasks` was answered.
pub(crate) fn decided_rows(
    board: &Board,
    of_spec: Vec<(Decision, Option<bool>)>,
    tasks: &[(TaskId, String)],
) -> Result<Vec<DecidedRow>> {
    let mut held: Vec<(Decision, Option<String>, Option<bool>)> = of_spec
        .into_iter()
        .map(|(decision, asked)| (decision, None, asked))
        .collect();
    for (id, key) in tasks {
        let given = board
            .decisions_for_task(id)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        for decision in given {
            // One answer can be both the Spec's and its Task's.
            match held.iter_mut().find(|(had, ..)| had.id == decision.id) {
                Some((_, of, _)) => *of = Some(key.clone()),
                None => held.push((decision, Some(key.clone()), None)),
            }
        }
    }
    held.sort_by_key(|(decision, ..)| decision.created_at);
    Ok(held
        .into_iter()
        .map(|(decision, task_key, asked)| DecidedRow {
            decision: DecisionView::from(&decision),
            question: decision.question,
            source: decision.source,
            task_key,
            asked,
        })
        .collect())
}

/// Something validation found, and whether it stands between this Spec and approval.
///
/// `blocks_approval` is a field rather than a severity word with a rule attached,
/// because the two questions have different answers: a Spec with no acceptance
/// criteria is worth saying out loud and does not stop anybody approving it, and an
/// unresolved question does stop them. A reader of one field cannot mistake which is
/// which.
#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    /// A short stable word the surface can group on: `frontmatter`, `section`,
    /// `question`, `file`, `identity`, `template`, and `traceability` (spec 023), which
    /// never blocks approval.
    pub kind: String,
    pub message: String,
    pub blocks_approval: bool,
}

/// What `spec_approve` did, or why it did nothing.
///
/// Not an error for the refusal, because "this Spec has an open question" is an answer
/// the surface draws rather than a failure it reports: the reader is looking at the
/// question and can resolve it without leaving the screen.
#[derive(Debug, Clone, Serialize)]
pub struct ApprovalResult {
    pub approved: bool,
    /// Why not, in the words the surface shows. `None` when it was approved.
    pub refused_because: Option<String>,
    /// How many Tasks moved out of `backlog` into `ready_for_agent`, per decision 25.
    pub promoted: usize,
    /// The Spec as it stands after the attempt, approved or not.
    pub spec: SpecDetail,
}

/// A card: the Task, and what it is judged by.
///
/// **A departure from the plan's `task_list(filter) -> Vec<Task>`, and the reason is the
/// bar.** Decision 8 draws a card's progress as criteria met over criteria written, and
/// no criteria means no bar, so a board that had only the Tasks would have to ask for
/// every card's criteria one at a time: a hundred cards is a hundred IPC calls on every
/// open of the surface that opens at launch. The criteria come with the card instead.
///
/// The rows themselves rather than a fraction, because the card shows the bar and the
/// expansion shows the criteria, and two counts and a list would be three renderings of
/// one thing. `met_at` is the timestamp the model keeps, so "how many are met" is a
/// filter on this and never a number this struct decided.
///
/// **Nothing here says which moves are legal**, and that is the point of task 7 rather
/// than an omission: the transition table is mirrored in `ui/src/lib/board.ts`, so a drag
/// decides what it may do without asking the host, and a `legal_targets` field would be a
/// third copy of the table that the mirror's own test does not read.
#[derive(Debug, Clone, Serialize)]
pub struct TaskCard {
    pub task: Task,
    /// Every criterion, in the order they were written.
    pub criteria: Vec<Criterion>,
    /// Its token limit and what its agents have reported using.
    pub tokens: tervin_work::TokenUse,
    /// What it waits on, as a sentence, where it was imported from a `tasks.md` whose
    /// earlier Tasks are not done. A launch of it is refused with the same sentence.
    pub waits_on: Option<String>,
    /// What its last run of the project's checks said, to the first that did not pass.
    pub gates: Vec<tervin_work::TaskGate>,
    /// Whether this process is running them now.
    pub gates_running: bool,
    /// The GitHub issue it was filed as, as GitHub was last read.
    pub issue: Option<tervin_work::TaskIssue>,
    /// Where it runs when that is a host from the person's ssh config (spec 045).
    pub remote: Option<crate::remote::RemoteCard>,
    /// How many of its Spec's questions are open, by [`is_open`]; 0 with no Spec, and where
    /// the Spec's file could not be read, which its Spec row says. An imported Task's Spec is
    /// the spec-kit feature it came from.
    pub open_questions: usize,
    /// Whether an open one was raised by this Task's own Grill, which has the card In progress.
    pub grill_open: bool,
    /// Its Spec's file name, or its feature's directory, for the card's "N open questions on <slug>".
    pub spec_slug: Option<String>,
    /// Its arena with every lane, open or closed (spec 031). What a lane's agent is doing is the
    /// window's to say: a row records what this process did, not what a process is doing now.
    pub arena: Option<tervin_work::Arena>,
    /// The handoff its Role's rule asks for, once what the rule waits for was recorded (spec 012
    /// US4). Filled by `task_list` alone, which can read the Thread's record.
    pub handoff: Option<HandoffReady>,
    /// The run SCF was asked for from it (spec 042 US4). Filled by `task_list` alone, whose
    /// store has it. SCF's, so no state here follows it.
    pub scf: Option<crate::scf::Link>,
    /// The SCF run this Task is the work of (#328), filled as `scf` is. No state here follows it.
    pub lease: Option<crate::scf_runner::Lease>,
}

/// A handoff a person may launch. Nothing launches one by itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HandoffReady {
    /// The receiving Role's name, from the first rule that names a Role in the project.
    pub to_role: String,
    pub because: HandoffBecause,
}

/// What was recorded, and when. History, never a claim about the work now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HandoffBecause {
    /// The Thread's recorded Block that ended last exited 0 with tests passed and none failed. A command
    /// still running is not recorded, so it withdraws nothing until it ends.
    TestsPassed {
        block_id: tervin_core::BlockId,
        passed: u32,
        at: tervin_core::Timestamp,
    },
    /// The Thread reported it was done, and nothing was asked of it since.
    ThreadCompleted { at: tervin_core::Timestamp },
}

/// Fill in [`TaskCard::handoff`]. A Thread whose record cannot be read proposes nothing and costs
/// no card.
pub fn propose_handoffs(
    cards: &mut [TaskCard],
    board: &Board,
    store: &block_engine::Store,
    project: &str,
) -> Result<()> {
    let roles = board.roles(project)?;
    let tools = coordinator_roles(&roles);
    for card in cards {
        let task = &card.task;
        let (Some(thread), Some(role)) = (&task.thread_id, &task.role_id) else {
            continue;
        };
        if task.status != TaskStatus::InProgress || task.archived_at.is_some() {
            continue;
        }
        let Some((target, when)) = roles
            .iter()
            .find(|r| &r.id == role)
            .and_then(|role| tervin_work::coordinator::handoff_target(&role.handoff_rules, &tools))
        else {
            continue;
        };
        match handoff_because(store, thread, when) {
            Ok(because) => {
                card.handoff = because.map(|because| HandoffReady {
                    to_role: target.name.clone(),
                    because,
                })
            }
            Err(e) => tracing::warn!("a Task's handoff could not be read: {e}"),
        }
    }
    Ok(())
}

fn handoff_because(
    store: &block_engine::Store,
    thread: &ThreadId,
    when: tervin_work::coordinator::When,
) -> std::result::Result<Option<HandoffBecause>, block_engine::StoreError> {
    match when {
        tervin_work::coordinator::When::TestsPass => {
            let last = store.last_ended_block(thread)?;
            Ok(last.and_then(|b| {
                let tests = b.parsed.tests.as_ref()?;
                (b.exit_code == Some(0) && tests.passed > 0 && tests.failed == 0).then(|| {
                    HandoffBecause::TestsPassed {
                        passed: tests.passed,
                        at: b.ended_at.unwrap_or(b.started_at),
                        block_id: b.id.clone(),
                    }
                })
            }))
        }
        tervin_work::coordinator::When::ThreadEnds => {
            let kinds = ["thread.completed", "user.prompted", "thread.failed"];
            let last = store.newest_thread_event(thread, &kinds)?;
            Ok(last
                .filter(|e| matches!(e.payload, tervin_core::EventPayload::ThreadCompleted { .. }))
                .map(|done| HandoffBecause::ThreadCompleted { at: done.ts }))
        }
    }
}

/// The project's Roles as the coordinator reads them.
fn coordinator_roles(roles: &[Role]) -> Vec<tervin_work::coordinator::RoleTools> {
    roles
        .iter()
        .map(|r| tervin_work::coordinator::RoleTools {
            name: r.name.clone(),
            tools: r.tools.clone(),
        })
        .collect()
}

/// Which cards a listing is asking for.
///
/// The project is **not** a field. It is the open project, read from `AppState`, and a
/// webview that could name one would be a webview that could read another project's
/// board: see the scope section of this module's header.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskQuery {
    /// Only cards filed under this Spec.
    #[serde(default)]
    pub spec_id: Option<String>,
    /// Only cards in one of these statuses. Empty is every status.
    #[serde(default)]
    pub statuses: Vec<TaskStatus>,
    /// Whether archived cards are included. `false` is what the board wants.
    #[serde(default)]
    pub include_archived: bool,
}

/// What a new card is filed with.
///
/// **No `status` and no `key`.** The status is decided by [`status_for`] from the Spec,
/// which is ruling R5 and decision 25; the key is minted by [`next_key`] from the project.
/// Both were fields on the first draft of this struct and both are the same mistake: a
/// caller that can choose either can put a card into `in_progress` under a Spec nobody
/// approved, or give two cards on one board the same name.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDraft {
    /// The Spec this Task is filed under, where it has one.
    #[serde(default)]
    pub spec_id: Option<String>,
    pub title: String,
    /// What the Task asks for, in full. The launch prompt is composed from it.
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub role_id: Option<String>,
    /// How many agents a launch under this Task runs with. The Spec's own mode where the
    /// draft names none and the Spec is known, and `single_agent` otherwise.
    #[serde(default)]
    pub execution_mode: Option<ExecutionMode>,
    #[serde(default)]
    pub isolation: Option<Isolation>,
}

/// What an edit may change about a card.
///
/// Every field is `None` for "leave it alone". Four things a Task carries are deliberately
/// absent and each for its own reason: `status` belongs to [`task_move`], which is what
/// writes a transition row; `project_root` is half of what identifies the row;
/// `branch`, `worktree`, `port` and `thread_id` are written by a launch and are a record
/// of what happened rather than a setting; and `spec_id` is absent because moving a Task
/// between Specs can move it between projects, and the two roots would then disagree.
///
/// **A Role can be set here and not cleared**, which is a real limitation rather than an
/// oversight. `Some(None)` and absent are the same value to `serde` without a
/// `deserialize_with` of their own, and nothing in this phase draws a control that
/// removes a Role, so the second spelling would be a field with no caller.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskPatch {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub role_id: Option<String>,
    #[serde(default)]
    pub execution_mode: Option<ExecutionMode>,
    #[serde(default)]
    pub isolation: Option<Isolation>,
}

/// One acceptance criterion as the caller states it.
///
/// `id` is carried so a re-parse of the Spec's checklist keeps what has already been met:
/// [`Store::set_criteria`](tervin_work::Store::set_criteria) replaces the list wholesale,
/// and a criterion whose id comes back keeps the moment it was met rather than being met
/// again now.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CriterionDraft {
    #[serde(default)]
    pub id: Option<String>,
    pub text: String,
    /// The test that proves it, where the checklist item named one.
    #[serde(default)]
    pub test_name: Option<String>,
    /// Whether it is met. The *moment* is the board's and is never taken from the caller:
    /// a criterion already met keeps the timestamp it was met at.
    #[serde(default)]
    pub met: bool,
    /// The id of the Spec criterion it proves (spec 023). Refused unless the Task's Spec
    /// writes that id.
    #[serde(default)]
    pub spec_criterion: Option<String>,
}

/// One of this project's Roles, and what deleting it would cost.
///
/// **The count is a prediction and is labelled as one everywhere it is drawn.** It is
/// `Store::tasks_using_role` read at the moment of the listing, which is the question the
/// confirmation sentence has to answer *before* anything happens; what a delete actually
/// unassigned comes back from [`role_delete`], counted inside the transaction that did it.
/// The store split those two methods for exactly this reason and this view keeps the
/// split: reporting the first as the second is a prediction dressed as an observation, and
/// a board that changed in between would make it a wrong one.
#[derive(Debug, Clone, Serialize)]
pub struct RoleView {
    pub role: Role,
    /// How many Tasks held this Role when the listing was read.
    pub usage: RoleUsageView,
    /// Each handoff rule line the coordinator cannot read, in the words it quotes back, so
    /// the editor says what the launch preview says without a grammar of its own (spec 012
    /// T014).
    pub unreadable_rules: Vec<String>,
}

/// How many Tasks hold one Role, split by whether they are still on the board.
///
/// `tervin_work::RoleUsage` with `Serialize` on it. The store's own type deliberately
/// derives none — it is a count, not a wire shape — and adding a `serde` attribute to
/// another crate's struct to save nine lines here would make this module's wire format
/// that crate's problem.
///
/// **The split survives the crossing**, which is the whole of why it is two numbers:
/// `task_archive` leaves `role_id` intact and the board's listing hides archived cards, so
/// one total would let this interface say "51 Tasks" about a board showing one, and send
/// somebody looking for fifty cards that are not there.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct RoleUsageView {
    /// Tasks still on the board.
    pub live: u32,
    /// Tasks that have been archived and keep their Role.
    pub archived: u32,
}

impl From<tervin_work::RoleUsage> for RoleUsageView {
    fn from(usage: tervin_work::RoleUsage) -> Self {
        Self {
            live: usage.live,
            archived: usage.archived,
        }
    }
}

/// What the webview may say about a Role.
///
/// **No `id` means a Role that does not exist yet**, and the host mints one. An `id` is an
/// edit, and the row it names is read before it is written: that read is the project scope
/// check, and it is also where `created_at` comes from.
///
/// See this module's header for the three columns that are absent and why each is the
/// host's rather than the caller's.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleDraft {
    /// The Role being edited, or absent for one that does not exist yet.
    #[serde(default)]
    pub id: Option<String>,
    /// That Role as the editor read it. Compared with the row and never written: a field
    /// left as it was read keeps whatever another save put there since, and a field both
    /// changed refuses the save (#292). Absent, the edit is written whole, as before.
    #[serde(default)]
    pub opened: Option<Role>,
    pub name: String,
    /// The accent, as a hex colour. Checked here: see [`checked_colour`].
    pub colour: String,
    /// Which of the design's five tiles this Role is drawn with.
    ///
    /// `Option` because a Role written before schema 5 has none and must stay saveable
    /// without one being invented for it. What may arrive here is [`checked_glyph`]'s
    /// decision, not this type's.
    #[serde(default)]
    pub glyph: Option<RoleGlyph>,
    pub default_mode: ExecutionMode,
    /// What the Role is told at launch, stored verbatim: `launch_prompt` ends with it, so
    /// the preview shows it before consent and the Ledger seals it.
    #[serde(default)]
    pub instructions: String,
    /// When this Role hands off, and to whom. Read by the launch preview's pattern
    /// sentence and by nothing that acts: no handoff is proposed or launched from them.
    #[serde(default)]
    pub handoff_rules: Vec<String>,
    /// What this Role's Thread may spawn beneath it. Text, for the model's reason.
    #[serde(default)]
    pub subagent_policy: String,
    /// The kinds of action this Role's Thread may take, as the six words (spec 012, IPC B5).
    /// Words rather than `ToolKind`, so a word outside the six is refused by name rather
    /// than as a payload that did not parse. Held where the agent asks Tervin (spec 012 T019).
    pub tools: Vec<String>,
    /// How much stricter than the rules this Role's Threads are held. Required, so a caller
    /// that forgot it is refused rather than loosening the Role.
    pub permission: PermissionLevel,
    /// Required for the same reason as `tools`. An empty list clears the Role's skills,
    /// while an omitted list says nothing about them.
    pub skills: Vec<String>,
}

/// One Task a plan proposed.
///
/// A title, a body, the Role the person chose for the row, and the criteria it is judged by
/// (spec 023 US3), filed with the card in one transaction.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProposedTask {
    pub title: String,
    #[serde(default)]
    pub body: String,
    /// The Role chosen on this row in the Specs view (spec 012, IPC B1), or none. Checked
    /// inside the filing's transaction, and applied only by a new filing: a replay hands
    /// back the cards as they stand and applies no Role.
    #[serde(default)]
    pub role_id: Option<String>,
    /// Written unmet with the card; each `spec_criterion` is checked against the Spec's file
    /// first, and one it does not write refuses the whole filing.
    #[serde(default)]
    pub criteria: Vec<CriterionDraft>,
}

/// What approving a plan filed.
#[derive(Debug, Clone, Serialize)]
pub struct PlanGateResult {
    /// The cards that were filed, in the order they were proposed.
    pub created: Vec<TaskCard>,
    /// The status every one of them was created in.
    ///
    /// A field rather than something read off the first card, because it is the answer
    /// the surface says out loud and it is an answer about the Spec: `ready_for_agent`
    /// under one somebody approved, `backlog` under one nobody has.
    pub status: TaskStatus,
    /// Whether this plan had already been approved, and these are the cards it filed.
    ///
    /// **An answer rather than an error**, which is the honest reading of a double click:
    /// the plan is filed, these are its cards, and nothing was filed twice. The surface
    /// says so rather than reporting a failure for an action that had already succeeded.
    pub replayed: bool,
}

/// The Runs list is over the machine's ledger, like `ledger_recent`, not the current
/// project's mutable board. Task and Spec attribution are sealed values, never joins.
#[derive(Debug, Clone, Deserialize)]
pub struct RunFilter {
    pub task_id: Option<TaskId>,
    pub spec_hash: Option<String>,
    pub limit: u32,
    /// Exclusive ledger sequence, encoded as decimal text so it is not a JS float.
    pub cursor: Option<String>,
}

/// Observations assembled by identity. Neither the Block nor the Thread events are
/// sealed by the Run's hash; only the Run row is. No parent or time-window inference.
#[derive(Debug, Clone, Serialize)]
pub struct Trace {
    pub run: block_engine::run::SealedRun,
    pub block: Option<block_engine::model::Block>,
    pub events: Vec<tervin_core::TervinEvent>,
    /// SQL rows inspected, including rows this build could not decode.
    pub event_rows_read: usize,
    pub event_limit: usize,
    pub event_limit_reached: bool,
    /// Row existence, not whether this build can decode the Thread's metadata.
    pub thread_present: bool,
    /// Present only for a Block that ran `scripts/warden.mjs` (spec 019 US3): the steps its
    /// `run.json` wrote, or where it was looked for when it was not joined.
    pub warden: Option<crate::warden::PipelineTrace>,
    /// The seal covers the name in the intent. The file is Orbit's own report.
    pub reported: Option<Vec<orbit::TimelineLine>>,
    /// What a sidecar's own Run kept on a Task (#829), from the board and so outside the seal:
    /// the first 200.
    /// Absent for any other actor's Run, and where the board was not asked.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub findings: Option<Vec<tervin_work::KeptFinding>>,
    /// What another hook did to the Run's command (#824), from the audit log and so outside the
    /// seal, which covers only the intent's words that one answered.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rewritten: Option<String>,
}

// One history-sized page bounds assembly and rendering. This is a read ceiling, never
// a claim that the Thread ended here; both renderings state when it is reached.
const TRACE_EVENT_LIMIT: usize = 1000;

pub fn list_runs(
    store: &block_engine::Store,
    filter: &RunFilter,
) -> Result<Vec<block_engine::run::SealedRun>> {
    // The list fits one ledger-sized page. Rejecting a bad bound keeps an accidental
    // zero or enormous value from quietly changing the caller's intended query.
    if !(1..=200).contains(&filter.limit) {
        return Err(CommandError::new(
            "invalid_run_filter",
            "A Runs page must request between 1 and 200 rows.",
        ));
    }
    let before = filter
        .cursor
        .as_deref()
        .map(|cursor| {
            cursor
                .parse::<i64>()
                .ok()
                .filter(|value| *value > 0 && value.to_string() == cursor)
                .ok_or_else(|| {
                    CommandError::new(
                        "invalid_run_filter",
                        "A Runs cursor must be a positive ledger sequence in decimal text.",
                    )
                })
        })
        .transpose()?;
    store
        .list_runs(
            filter.task_id.as_ref(),
            filter.spec_hash.as_deref(),
            filter.limit,
            before,
        )
        .map_err(CommandError::from)
}

pub fn read_run_trace(store: &block_engine::Store, id: &tervin_core::RunId) -> Result<Trace> {
    read_run_trace_in(store, id, &tervin_core::paths::data_dir().join("orbit"))
}

/// [`read_run_trace`], with the findings a sidecar's Run left on the board.
pub fn read_run_trace_on(
    store: &block_engine::Store,
    board: &Board,
    id: &tervin_core::RunId,
) -> Result<Trace> {
    let mut trace = read_run_trace(store, id)?;
    let run = &trace.run.run;
    if let block_engine::run::Actor::Sidecar { name } = &run.actor {
        let found = board.findings_of_run(&crate::sidecar::actor(name), run.unmarked_id());
        trace.findings = Some(found.map_err(|e| {
            CommandError::new(
                "run_findings",
                format!("The findings this Run left on the board could not be read: {e}"),
            )
        })?);
    }
    Ok(trace)
}

fn reported_timeline(run: &block_engine::run::Run, dir: &Path) -> Option<Vec<orbit::TimelineLine>> {
    use std::io::Read;
    // Two full CLI answers fit in a trace. A run can last hours and the same
    // assembly crosses IPC and is rendered as Markdown.
    const LIMIT: u64 = 8 * 1024 * 1024;
    if !matches!(&run.actor, block_engine::run::Actor::External { tool } if tool == "orbit") {
        return None;
    }
    let name = run.intent.lines().last()?.strip_prefix("Timeline: ")?;
    if !orbit::is_run_id(name.strip_suffix(".ndjson")?) {
        return None;
    }
    let file = tervin_core::paths::CheckedDir::open(dir.parent().unwrap_or(dir), dir)
        .ok()?
        .open_file(name.as_ref())
        .ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(LIMIT).read_to_end(&mut bytes).ok()?;
    Some(
        String::from_utf8_lossy(&bytes)
            .lines()
            .map(orbit::parse_timeline_line)
            .collect(),
    )
}

pub fn read_run_trace_in(
    store: &block_engine::Store,
    id: &tervin_core::RunId,
    orbit_dir: &Path,
) -> Result<Trace> {
    let run = store.get_run(id)?.ok_or_else(|| {
        CommandError::new("no_such_run", format!("There is no recorded Run {id}."))
    })?;
    // `run_from_row` is the ledger's one reader. Normalizing even an empty optional
    // field here changes the canonical bytes while retaining the old seal.
    let block = run
        .run
        .block_id
        .as_ref()
        .map(|id| store.get_block(id))
        .transpose()?
        .flatten();
    let (events, event_rows_read, thread_present) = match run.run.thread_id.as_ref() {
        Some(thread) => {
            let (events, read) = store.thread_events_read(thread, TRACE_EVENT_LIMIT)?;
            (events, read, store.thread_exists(thread)?)
        }
        None => (Vec::new(), 0, false),
    };
    let warden = block.as_ref().and_then(crate::warden::pipeline_trace);
    Ok(Trace {
        reported: reported_timeline(&run.run, orbit_dir),
        findings: None,
        rewritten: crate::ledger::rewrites_of(store, [&run.run]).remove(0),
        run,
        block,
        events,
        event_rows_read,
        event_limit: TRACE_EVENT_LIMIT,
        event_limit_reached: event_rows_read == TRACE_EVENT_LIMIT,
        thread_present,
        warden,
    })
}

/// A local copy of this assembly only. The JSON fence keeps untrusted command and
/// event text as data: serde escapes line breaks, so payloads cannot close the fence.
/// Spill files and raw payload pointers are never followed by this read.
pub fn render_run_trace_markdown(trace: &Trace) -> Result<String> {
    let run = &trace.run.run;
    let mut text = format!(
        "# Run trace\n\nGate: {}. Enforceable: {}.\nOutcome: {}.\n\n\
         These are the Thread's events, not events attributed to this Run.\n\
         Read {} Thread event rows (limit {}); {} events decoded.\n",
        run.gate.as_str(),
        // Unknown for a gate this build cannot read, rather than "false" (#195).
        if run.gate == block_engine::run::Gate::Unreadable {
            "unknown".to_string()
        } else {
            run.gate.was_enforceable().to_string()
        },
        run.outcome.as_str(),
        trace.event_rows_read,
        trace.event_limit,
        trace.events.len(),
    );
    if trace.event_limit_reached {
        text.push_str("The read reached its limit; more Thread events may exist.\n");
    }
    if trace.event_rows_read > trace.events.len() {
        text.push_str("Some stored event rows could not be decoded by this build.\n");
    }
    for (index, event) in trace.events.iter().enumerate() {
        let observed = match &event.payload {
            tervin_core::EventPayload::CommandProposed { risk, .. } => !risk.enforceable,
            tervin_core::EventPayload::PermissionRequested {
                risk,
                interceptable,
                ..
            } => !risk.enforceable || !interceptable,
            _ => false,
        };
        if observed {
            let gate = block_engine::run::Gate::Observed;
            text.push_str(&format!(
                "Thread event {}: {}. Enforceable: {}.\n",
                index + 1,
                gate.as_str(),
                gate.was_enforceable(),
            ));
        }
    }
    match (&run.block_id, &trace.block) {
        (None, _) => text.push_str("No Block was recorded for this Run.\n"),
        (Some(_), None) => text.push_str("The Block this Run names is unavailable.\n"),
        (Some(_), Some(_)) => text.push_str("The Block is the one this Run names; its inline output is base64 in the record below. Spill files were not read.\n"),
    }
    if run.thread_id.is_none() {
        text.push_str("No Thread was recorded for this Run.\n");
    } else {
        if !trace.thread_present {
            text.push_str("The Thread row this Run names is unavailable.\n");
        }
        text.push_str("Retention can remove Thread events while Runs and Blocks remain; absent events do not establish that nothing happened.\n");
    }
    // The name is never printed in this prose: it is the person's own text, and only the
    // fenced record below, where serde escapes it, carries it (spec 005 review, N4).
    text.push_str(if run.role_name.is_some() {
        "\nA Role was recorded at launch; its name is `role_name` in the record below.\n"
    } else {
        "\nNo Role was recorded on this Run.\n"
    });
    if let Some((lane, of)) = arena::seat_in(&run.intent) {
        text.push_str(&format!("Arena lane {lane} of {of}.\n"));
    }
    text.push_str("Tervin records no link from one Run to another, so none is followed here.\n");
    if run.task_id.is_none() {
        text.push_str("No Task was recorded on this Run. A launch from the Board records one.\n");
    }
    if run.spec_hash.is_none() {
        text.push_str("No Spec was recorded on this Run. A launch from the Board records one where the Task has an approved Spec.\n");
    }
    if run.cost_json.is_none() {
        text.push_str("No cost was recorded on this Run.\n");
    }
    if run.outcome == block_engine::run::Outcome::Ok && run.exit_code.is_none() {
        text.push_str("No exit status was recorded, so `ok` is what was reported and not a success Tervin saw.\n");
    }
    if trace.reported.is_some() {
        text.push_str("The timeline lines are Orbit's report, outside the seal. This read includes at most the first 8 MiB.\n");
    }
    if trace
        .findings
        .as_ref()
        .is_some_and(|found| !found.is_empty())
    {
        text.push_str(
            "The findings are the sidecar's claims, kept on a Task's board outside the seal. This read includes at most the first 200.\n",
        );
    }
    text.push_str("\nSeals are included, not verified by this read. They cover the Run row, not the attached Block or events.\n\
        The ledger is tamper-evident, not signed; someone who can write the database can reseal it.\n\
        This copy contains the local trace records and does not export the ledger as a whole.\n\n```json\n");
    text.push_str(&serde_json::to_string_pretty(trace)?);
    text.push_str("\n```\n");
    Ok(text)
}

/// The same trace as an in-toto v1 Statement (spec 023 US4): the sealed row's hash, and the
/// Spec's where the row carries one, as subjects, and the trace the Markdown copy fences as
/// the predicate. No envelope and no key: the ledger is tamper-evident and nothing here
/// vouches for it, which is what the Runs view says beside the copy.
pub fn render_run_trace_statement(trace: &Trace) -> Result<String> {
    let mut subject = vec![serde_json::json!({
        "name": format!("tervin:run:{}", trace.run.run.id),
        "digest": { "sha256": trace.run.hash },
    })];
    if let Some(spec_hash) = &trace.run.run.spec_hash {
        subject.push(serde_json::json!({
            "name": "tervin:spec",
            "digest": { "sha256": spec_hash },
        }));
    }
    Ok(serde_json::to_string_pretty(&serde_json::json!({
        "_type": "https://in-toto.io/Statement/v1",
        "subject": subject,
        "predicateType": "urn:tervin:run-trace:1",
        "predicate": trace,
    }))?)
}

// ===================================================================== commands

/// Read one bounded page of the machine's ledger, newest sequence first.
#[tauri::command]
pub async fn run_list(
    state: State<'_, Arc<AppState>>,
    filter: RunFilter,
) -> Result<Vec<block_engine::run::SealedRun>> {
    let store = state.store.clone();
    blocking(move || list_runs(&store, &filter)).await
}

/// Read one Run, its named Block and a bounded page of its Thread's events.
#[tauri::command]
pub async fn run_trace(state: State<'_, Arc<AppState>>, id: String) -> Result<Trace> {
    let (store, board) = (state.store.clone(), state.work.clone());
    blocking(move || read_run_trace_on(&store, &board, &tervin_core::RunId::from_external(id)))
        .await
}

/// Copy one trace locally; no external disclosure or filesystem route is added.
#[tauri::command]
pub async fn run_trace_markdown(state: State<'_, Arc<AppState>>, id: String) -> Result<String> {
    let (store, board) = (state.store.clone(), state.work.clone());
    blocking(move || {
        let trace = read_run_trace_on(&store, &board, &tervin_core::RunId::from_external(id))?;
        render_run_trace_markdown(&trace)
    })
    .await
}

/// Copy one trace as an in-toto statement, locally, beside `run_trace_markdown`.
#[tauri::command]
pub async fn run_trace_statement(state: State<'_, Arc<AppState>>, id: String) -> Result<String> {
    let (store, board) = (state.store.clone(), state.work.clone());
    blocking(move || {
        let trace = read_run_trace_on(&store, &board, &tervin_core::RunId::from_external(id))?;
        render_run_trace_statement(&trace)
    })
    .await
}

/// Where a pull request drafted for a Task would go, read from `origin`'s configured URL.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PrDestination {
    /// `owner/repo` on github.com.
    Github { repo: String },
    /// A path on this machine: a `file://` URL or a bare path.
    Local { path: String },
    /// Any other host, with any user and password taken out of the URL.
    Other { url: String },
    /// No `origin` remote.
    None,
}

/// A pull request composed from the board and the ledger, for a person to read. Composing
/// sends nothing: [`pr_create`] does, on a press.
#[derive(Debug, Clone, Serialize)]
pub struct PrDraft {
    pub title: String,
    pub body: String,
    pub destination: PrDestination,
}

/// Name `origin`'s URL as a destination, never contacting it.
pub fn pr_destination(url: Option<&str>) -> PrDestination {
    let Some(url) = url.map(str::trim).filter(|u| !u.is_empty()) else {
        return PrDestination::None;
    };
    if let Some(path) = url.strip_prefix("file://") {
        return PrDestination::Local { path: path.into() };
    }
    if url.starts_with('/') || url.starts_with('.') || url.starts_with('~') {
        return PrDestination::Local { path: url.into() };
    }
    let github = |rest: &str| -> Option<String> {
        let repo = rest.trim_end_matches('/').trim_end_matches(".git");
        let (owner, name) = repo.split_once('/')?;
        (!owner.is_empty() && !name.is_empty() && !name.contains('/')).then(|| repo.to_string())
    };
    let scheme_less = url.split_once("://").map(|(_, rest)| rest).unwrap_or(url);
    // `user:password@` is configuration a person may have typed, and never belongs on
    // a sheet someone else might be looking at.
    let (userinfo, host_and_path) = match scheme_less.split_once('/') {
        Some((authority, path)) => match authority.rsplit_once('@') {
            Some((user, host)) => (Some(user), format!("{host}/{path}")),
            None => (None, scheme_less.to_string()),
        },
        None => (None, scheme_less.to_string()),
    };
    if let Some(rest) = url.strip_prefix("git@github.com:") {
        if let Some(repo) = github(rest) {
            return PrDestination::Github { repo };
        }
    }
    // With no scheme it is a path on this machine that happens to be named like the host.
    let host_and_github_path = host_and_path
        .strip_prefix("github.com/")
        .or_else(|| host_and_path.strip_prefix("www.github.com/"))
        .filter(|_| url.contains("://"));
    if let Some(rest) = host_and_github_path {
        if let Some(repo) = github(rest) {
            return PrDestination::Github { repo };
        }
    }
    let url = match (userinfo, url.split_once("://")) {
        (Some(_), Some((scheme, _))) => format!("{scheme}://{host_and_path}"),
        _ => url.to_string(),
    };
    PrDestination::Other { url }
}

/// The newest Run of an agent on a Task, and its newest of any kind where no agent's is among
/// its last 200: a check or a merge of the work is not the work.
pub(crate) fn newest_work(
    store: &block_engine::Store,
    task: &TaskId,
) -> Result<Option<block_engine::run::SealedRun>> {
    let mut runs = store
        .list_runs(Some(task), None, 200, None)
        .map_err(|e| CommandError::new("ledger_unreadable", e))?;
    let at = runs
        .iter()
        .position(|run| matches!(run.run.actor, block_engine::run::Actor::Agent { .. }));
    Ok((!runs.is_empty()).then(|| runs.swap_remove(at.unwrap_or(0))))
}

/// Compose the draft for one Task from its Spec, its newest Run's trace and `origin`.
pub fn compose_pr(
    board: &Board,
    store: &block_engine::Store,
    git: &git_service::GitService,
    root: &Path,
    task_id: &TaskId,
) -> Result<PrDraft> {
    let task = task_row(board, &project_key(root), task_id)?;
    let mut body = String::new();
    if !task.body.trim().is_empty() {
        body.push_str(task.body.trim());
        body.push_str("\n\n");
    }
    match &task.spec_id {
        Some(id) => {
            let spec = read_spec(board, root, id)?;
            body.push_str(&format!(
                "Spec: {} (`.tervin/specs/{}.md`)\n\n",
                spec.summary.title, spec.summary.slug
            ));
        }
        None => body.push_str("No Spec: this Task was filed on the board directly.\n\n"),
    }
    match newest_work(store, &task.id)? {
        Some(run) => body.push_str(&render_run_trace_markdown(&read_run_trace(
            store,
            &run.run.id,
        )?)?),
        None => body.push_str("No Run is recorded for this Task.\n"),
    }
    let repo = git.repo_root(root).unwrap_or_else(|| root.to_path_buf());
    Ok(PrDraft {
        title: format!("{}: {}", task.key, task.title),
        body,
        destination: pr_destination(git.remote_url(&repo).as_deref()),
    })
}

/// A pull-request draft for a Task, composed on this machine and sent nowhere.
#[tauri::command]
pub async fn pr_compose(state: State<'_, Arc<AppState>>, task_id: String) -> Result<PrDraft> {
    let board = state.work.clone();
    let store = state.store.clone();
    let git = state.git.clone();
    let root = state.project_root();
    let id = TaskId::from_external(task_id);
    blocking(move || compose_pr(&board, &store, &git, &root, &id)).await
}

/// Everything a pull request command touches. `permit` runs once, on the press, and puts the
/// exact command to Rules as the person's own, in the checkout `at` or else in the project.
pub(crate) async fn pull_requests(
    state: &Arc<AppState>,
    at: Option<crate::review_git::Checkout>,
) -> Result<PullRequests> {
    let (app, root) = (state.clone(), state.project_root());
    // The checkout's own project: another can have come in front while it was worked out.
    let of = at
        .as_ref()
        .map_or_else(|| root.clone(), |at| at.path.clone());
    let store = state.store.clone();
    let gh = blocking(move || Ok(Gh::for_project(&store, &of, Gh::find))).await?;
    Ok(PullRequests {
        gh,
        board: state.work.clone(),
        store: state.store.clone(),
        git: state.git.clone(),
        root: root.clone(),
        permit: Arc::new(move |command| {
            // `permit` reads the open project's policy, and publish-guard's read before it is
            // time enough to open another.
            if project_key(&app.project_root()) != project_key(&root) {
                return Err(CommandError::new(
                    "rules",
                    "The open project changed, so nothing was sent.",
                ));
            }
            match &at {
                None => permit(&app, command),
                Some(at) => {
                    let thread = at.thread_id.clone().map(ThreadId::from_external);
                    let cwd = at.path.display().to_string();
                    permit_at(&app, command, app.ground_for(thread.as_ref(), &cwd))
                }
            }
        }),
        publish_guard: Arc::new(crate::publish_guard::Guard::locate),
    })
}

/// What Rules says about a command the person has just pressed for. The press is the answer to
/// a rule that asks, and goes through the same route as any other, so a rule that wants a
/// fingerprint still gets one.
pub fn permit(state: &Arc<AppState>, command: &str) -> Result<Gate> {
    let cwd = state.project_root().display().to_string();
    permit_at(state, command, state.ground_for(None, &cwd))
}

/// The person's own line, standing at `ground`.
fn as_user(ground: rules_engine::Ground) -> rules_engine::ActionContext {
    let mut context = rules_engine::ActionContext::user(&ground.cwd);
    context.ground = ground;
    context
}

/// [`permit`] for a line that runs somewhere other than the open project.
pub(crate) fn permit_at(
    state: &Arc<AppState>,
    command: &str,
    ground: rules_engine::Ground,
) -> Result<Gate> {
    let context = as_user(ground);
    let refused =
        |reason: &str| CommandError::new("rules", format!("Tervin Rules stopped it: {reason}"));
    match state
        .rules
        .evaluate(command, rules_engine::ActionKind::Command, &context)
    {
        rules_engine::Decision::Allow { .. } => Ok(Gate::Ungated),
        rules_engine::Decision::Deny { reason, .. } => Err(refused(&reason)),
        rules_engine::Decision::RequireApproval { request } => {
            let answer = crate::commands::resolve_request(
                state,
                request.id.as_str(),
                rules_engine::ApprovalOutcome::Approve {
                    scope: rules_engine::ApprovalScope::Once,
                },
                "user",
            );
            if answer["result"] == "approved" {
                // Approved, and nowhere written down: the press is refused rather than run
                // unrecorded (#587).
                if answer["notice"].is_string() {
                    return Err(refused(crate::recorder::NOT_RECORDED));
                }
                return Ok(Gate::EnforcedAllow);
            }
            // Nobody is going to answer it: the press that asked is being refused here.
            state.rules.resolve(
                &request.id,
                rules_engine::ApprovalOutcome::Deny { reason: None },
            );
            Err(refused(
                answer["reason"].as_str().unwrap_or("it was not approved."),
            ))
        }
    }
}

pub(crate) fn orbit_host(state: Arc<AppState>, app: tauri::AppHandle) -> Arc<orbit::Host> {
    use tauri::Emitter;
    let root = state.project_root();
    let project = root.clone();
    Arc::new(orbit::Host {
        orbit: orbit::Orbit::find(),
        root,
        dir: tervin_core::paths::data_dir().join("orbit"),
        board: state.work.clone(),
        store: state.store.clone(),
        permit: Arc::new(move |line| {
            if project != state.project_root() {
                return Err(CommandError::new(
                    "orbit_project_changed",
                    "The project changed. Open the Orbit sheet again.",
                ));
            }
            permit(&state, line)
        }),
        changed: Arc::new(move || {
            let _ = app.emit("board://orbit", ());
        }),
    })
}

/// The window's handle, for reconciling Orbit runs off a command (set once at start-up).
pub(crate) static ORBIT_APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// Reconcile the open project's Orbit runs, once per project and process, off this thread.
/// Looking Orbit up can start a login shell, so a project with nothing to reconcile skips it.
pub(crate) fn orbit_opened(state: &Arc<AppState>) {
    let (state, root) = (state.clone(), state.project_root());
    let Some(app) = ORBIT_APP.get().cloned() else {
        return;
    };
    std::thread::spawn(move || {
        if orbit::needs_reconcile(&root) {
            let host = orbit_host(state, app);
            // The window can have moved on while Orbit was looked up.
            if host.root == root {
                orbit::opened(&host);
            }
        }
    });
}

async fn orbit_for(state: &Arc<AppState>, app: tauri::AppHandle) -> Result<Arc<orbit::Host>> {
    let state = state.clone();
    blocking(move || Ok(orbit_host(state, app))).await
}

#[tauri::command]
pub async fn orbit_doctor(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    digest: Option<String>,
) -> Result<orbit::DoctorView> {
    let host = orbit_for(&state, app).await?;
    Ok(orbit::doctor(&host, digest.as_deref()).await)
}

#[tauri::command]
pub async fn orbit_init(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
) -> Result<orbit::InitView> {
    let host = orbit_for(&state, app).await?;
    orbit::init(&host).await
}

#[tauri::command]
pub async fn orbit_preview(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    mode: String,
    detach: bool,
) -> Result<orbit::Sheet> {
    let host = orbit_for(&state, app).await?;
    orbit::preview(&host, &TaskId::from_external(task_id), &mode, detach).await
}

#[tauri::command]
pub async fn orbit_launch(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    shown: orbit::Shown,
) -> Result<orbit::Launched> {
    let id = TaskId::from_external(task_id);
    not_leased(&state.store, &state.work, &id)?;
    let host = orbit_for(&state, app).await?;
    orbit::launch(&host, &id, &shown).await
}

#[tauri::command]
pub async fn orbit_resume(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
) -> Result<()> {
    let host = orbit_for(&state, app).await?;
    orbit::resume(&host, &TaskId::from_external(task_id)).await
}

#[tauri::command]
pub async fn orbit_refresh(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
) -> Result<orbit::RunView> {
    let host = orbit_for(&state, app).await?;
    orbit::refresh(&host, &TaskId::from_external(task_id)).await
}

#[tauri::command]
pub async fn orbit_runs(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
) -> Result<Vec<orbit::RunView>> {
    let host = orbit_for(&state, app).await?;
    blocking(move || orbit::runs(&host)).await
}

#[tauri::command]
pub async fn orbit_report(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
) -> Result<orbit::ReportView> {
    let host = orbit_for(&state, app).await?;
    orbit::report(&host, &TaskId::from_external(task_id)).await
}

#[tauri::command]
pub async fn orbit_verify(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
) -> Result<orbit::VerifyView> {
    let host = orbit_for(&state, app).await?;
    // Approve reads the verdict this writes; one must not land between the other's
    // read and its record.
    let _serial = state.verdicts.lock().await;
    orbit::verify(&host, &TaskId::from_external(task_id)).await
}

/// How a partner run of the project at `root` is put to Tervin Rules: where it starts, which for
/// a review of a Task is that Task's checkout and not the open project (#922).
///
/// The wrapper works on the whole checkout from its top. A project below its repository has its
/// own denies and asks there as well, which speak nowhere above it.
pub fn partner_rules(
    state: &Arc<AppState>,
    root: PathBuf,
) -> (crate::partner::Permit, crate::partner::Preview) {
    let project = root.clone();
    let ground = move |state: &AppState, checkout: &Path| {
        let cwd = checkout.display().to_string();
        if checkout == project {
            return state.ground_for(None, &cwd);
        }
        let repo = state.git.repo_root(&project);
        let worktree = repo.map(|repo| (checkout.to_path_buf(), repo));
        let held_to = project.canonicalize().unwrap_or_else(|_| project.clone());
        state.ground_in(worktree, Some(held_to), &cwd)
    };
    let grounded = ground.clone();
    let (permitting, previewing) = (state.clone(), state.clone());
    (
        Arc::new(move |line, checkout| {
            if root != permitting.project_root() {
                return Err(CommandError::new(
                    "partner_project_changed",
                    "The project changed. Open the partner sheet again.",
                ));
            }
            permit_at(&permitting, line, ground(&permitting, checkout))
        }),
        Arc::new(move |line, checkout| {
            let context = as_user(grounded(&previewing, checkout));
            let answered = previewing
                .rules
                .preview(line, &context, tervin_core::Answering::Policy);
            match answered.decision {
                rules_engine::Decision::Deny { reason, .. } => Some(reason),
                _ => None,
            }
        }),
    )
}

/// The partner host for the open project. `stack` is looked up only for a sheet or a launch,
/// because the plugin list takes a host's own time.
fn partner_host(
    state: Arc<AppState>,
    app: tauri::AppHandle,
    stack: bool,
) -> Arc<crate::partner::Host> {
    use tauri::Emitter;
    let root = state.project_root();
    let (permit, preview) = partner_rules(&state, root.clone());
    // Only the sheet and the launch run the wrapper; a stop or a poll starts no login shell.
    let (env, partners_from) = if stack {
        crate::stack::partner_env()
    } else {
        (crate::stack::child_env(), String::new())
    };
    Arc::new(crate::partner::Host {
        stack: if stack {
            crate::stack::install_path()
        } else {
            Err("not looked up".into())
        },
        board: state.work.clone(),
        store: state.store.clone(),
        root,
        env,
        partners_from,
        permit,
        preview,
        changed: Arc::new(move || {
            let _ = app.emit("partner://changed", ());
        }),
    })
}

async fn partner_for(
    state: &Arc<AppState>,
    app: tauri::AppHandle,
    stack: bool,
) -> Result<Arc<crate::partner::Host>> {
    let state = state.clone();
    blocking(move || Ok(partner_host(state, app, stack))).await
}

/// The partner sheet: the command line, where the code goes, and `stack-partner check`'s line.
#[tauri::command]
pub async fn partner_check(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    draft: crate::partner::Draft,
) -> Result<crate::partner::Sheet> {
    let host = partner_for(&state, app, true).await?;
    crate::partner::sheet(&host, &TaskId::from_external(task_id), &draft).await
}

/// Start the run the sheet drew, after Tervin Rules. Only a workspace window's press reaches
/// here (spec 026 FR-007): no trigger, step, `tervin ctl` verb or agent route calls it.
#[tauri::command]
pub async fn partner_launch(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    shown: crate::partner::Shown,
) -> Result<()> {
    if !crate::window::is_workspace(window.label()) {
        return Err(CommandError::new(
            "not_the_main_window",
            "A partner run starts from the sheet in Tervin's main window.",
        ));
    }
    let id = TaskId::from_external(task_id);
    // A review writes nothing, and its brief is on its own sheet.
    if shown.draft.mode == crate::partner::Mode::Implement {
        not_leased(&state.store, &state.work, &id)?;
    }
    let host = partner_for(&state, app, true).await?;
    crate::partner::launch(&host, &id, &shown).await
}

#[tauri::command]
pub async fn partner_stop(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    slug: String,
) -> Result<()> {
    let host = partner_for(&state, app, false).await?;
    crate::partner::stop(&host, &TaskId::from_external(task_id), &slug)
}

/// The Task's newest partner run in this session: running, or what was observed at its end.
#[tauri::command]
pub async fn partner_answer(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
) -> Result<Option<crate::partner::RunView>> {
    let host = partner_for(&state, app, false).await?;
    Ok(crate::partner::view(&host, &TaskId::from_external(task_id)))
}

#[tauri::command]
pub async fn stack_status(state: State<'_, Arc<AppState>>) -> Result<crate::stack::StackStatus> {
    let root = state.project_root();
    blocking(move || {
        let stack = crate::stack::install_path();
        // A login shell is started only where there is a wrapper to run under its value.
        let (env, partners_from) = match &stack {
            Ok(_) => crate::stack::partner_env(),
            Err(_) => (crate::stack::child_env(), String::new()),
        };
        Ok(crate::stack::status_at(
            stack.as_deref().map_err(String::as_str),
            &root,
            (&env, partners_from),
            &tervin_core::binaries::locate_without_probe,
        ))
    })
    .await
}

/// `stack-doctor`, on the person's press only: it starts a login shell.
#[tauri::command]
pub async fn stack_doctor() -> Result<crate::stack::DoctorView> {
    blocking(|| {
        let stack = crate::stack::install_path().map_err(|e| CommandError::new("stack", e))?;
        let env = crate::stack::child_env();
        let config = crate::stack::config_dir(&env);
        crate::stack::doctor(&stack, &config, &env).map_err(|e| CommandError::new("stack", e))
    })
    .await
}

/// Read a Task's pull request through `gh`.
#[tauri::command]
pub async fn pr_status(
    state: State<'_, Arc<AppState>>,
    task_id: String,
) -> Result<PullRequestView> {
    let requests = pull_requests(&state, None).await?;
    read_pull_request(
        &requests,
        verdict_host(&state),
        &TaskId::from_external(task_id),
    )
    .await
}

/// The body of [`pr_status`]. One that GitHub merged at the commit the newest Approve is of,
/// after a press that could not see it land or on GitHub itself, finishes its Task: the person
/// has already said yes to that commit.
pub async fn read_pull_request(
    requests: &PullRequests,
    host: VerdictHost<'_>,
    id: &TaskId,
) -> Result<PullRequestView> {
    let mut view = requests.status(id).await?;
    let Some((head, base)) = view
        .pull_request
        .as_ref()
        .filter(|pr| pr.state == PullRequestState::Merged)
        .map(|pr| (pr.head.clone(), pr.base.clone()))
    else {
        return Ok(view);
    };
    let _serial = host.serial.lock().await;
    let (board, project, of) = (host.board.clone(), project_key(&host.root), id.clone());
    let approved = blocking(move || {
        let task = task_row(&board, &project, &of)?;
        let newest = board
            .verdicts(&of)
            .map_err(|e| CommandError::new("board_unreadable", e))?
            .pop();
        Ok(task.status == TaskStatus::InReview
            && task.archived_at.is_none()
            && newest.is_some_and(|v| {
                v.verdict == Verdict::Approve && v.head == Some(head) && v.base == Some(base)
            }))
    })
    .await?;
    if approved {
        match finish_merged(&host, id).await {
            Ok(()) => view.finished = true,
            Err(e) => view.problem = Some(not_finished(&e)),
        }
    }
    Ok(view)
}

fn not_finished(e: &CommandError) -> String {
    format!(
        "GitHub merged it, and the Task is still in Review: {} Approve finishes it.",
        e.message
    )
}

/// Open a Task's pull request, as it was shown.
#[tauri::command]
pub async fn pr_create(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    draft: CreateDraft,
) -> Result<Created> {
    pull_requests(&state, None)
        .await?
        .create(&TaskId::from_external(task_id), &draft, &state.verdicts)
        .await
}

/// The end of a failed check's log, read through `gh`.
#[tauri::command]
pub async fn pr_check_log(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    link: String,
) -> Result<String> {
    pull_requests(&state, None)
        .await?
        .check_log(&TaskId::from_external(task_id), &link)
        .await
}

/// Merge a Task's pull request at the commit that was approved, and finish the Task.
#[tauri::command]
pub async fn pr_merge(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    shown: MergeShown,
) -> Result<Merged> {
    let requests = pull_requests(&state, None).await?;
    merge_pull_request(
        &requests,
        verdict_host(&state),
        &TaskId::from_external(task_id),
        &shown,
    )
    .await
}

/// The body of [`pr_merge`]. One hold of the verdict lock to the end, so no verdict lands
/// between GitHub merging and the Task finishing.
pub async fn merge_pull_request(
    requests: &PullRequests,
    host: VerdictHost<'_>,
    id: &TaskId,
    shown: &MergeShown,
) -> Result<Merged> {
    let _serial = host.serial.lock().await;
    // Orbit can verify again after the Approve; a merge asks what Approve would.
    let (board, project, of) = (host.board.clone(), project_key(&host.root), id.clone());
    let (dir, reason) = (host.orbit.clone(), shown.orbit_override.clone());
    blocking(move || {
        let task = task_row(&board, &project, &of)?;
        let root = Path::new(&task.project_root);
        let approved = orbit::approve_note(&board, &of)?;
        if let Some(line) = orbit::approval(&dir, root, &of, reason.as_ref(), approved.as_deref())?
        {
            orbit::note_override(&dir, root, &of, &line)?;
        }
        Ok(())
    })
    .await?;
    unknot_allows_merge(&host, id).await?;
    let mut merged = requests.merge(id, shown).await?;
    if merged.merged {
        if let Err(e) = finish_merged(&host, id).await {
            merged.problem = Some(not_finished(&e));
        }
    }
    Ok(merged)
}

/// Move a Task whose pull request GitHub merged to Done. Its worktree and branch stay: GitHub
/// has the work, and nothing here has checked that it has all of it. The caller holds the
/// verdict lock.
async fn finish_merged(host: &VerdictHost<'_>, id: &TaskId) -> Result<()> {
    let (board, project, of) = (host.board.clone(), project_key(&host.root), id.clone());
    let (task, _held) = blocking(move || {
        let task = task_row(&board, &project, &of)?;
        let held = hold_task(&board, &task.id)?;
        Ok((task, held))
    })
    .await?;
    arena::stop_losers(host, &task).await?;
    stop_task_thread(host, &task, live_thread(host, &task).as_ref()).await?;
    crate::containers::quarantine(&host.containers.dir, &task.id, task.thread_id.is_some())?;
    let board = host.board.clone();
    blocking(move || {
        board
            .finish_merged(&task, tervin_core::now())
            .map(drop)
            .map_err(|e| CommandError::new("verdict_failed", e))
    })
    .await?;
    arena::retire_losers(host, id).await;
    Ok(())
}

/// Every Spec in the open project, newest file first.
#[tauri::command]
pub async fn spec_list(state: State<'_, Arc<AppState>>) -> Result<Vec<SpecSummary>> {
    let board = state.work.clone();
    let store = state.store.clone();
    let root = state.project_root();
    blocking(move || {
        let mut specs = list_specs(&board, &root)?;
        let asked = crate::clarify::asked(&board, &store, &project_key(&root));
        specs.extend(crate::speckit::list(&root, &asked));
        Ok(specs)
    })
    .await
}

/// One Spec in full: its row, its file, and everything validation has to say.
#[tauri::command]
pub async fn spec_read(state: State<'_, Arc<AppState>>, spec_id: String) -> Result<SpecDetail> {
    let board = state.work.clone();
    let store = state.store.clone();
    let root = state.project_root();
    blocking(move || match crate::speckit::feature_of(&spec_id) {
        Some(feature) => {
            let asked = crate::clarify::asked(&board, &store, &project_key(&root));
            crate::speckit::read(&board, &root, &feature, &asked)
        }
        None => read_spec(&board, &root, &SpecId::from_external(spec_id)),
    })
    .await
}

/// A Spec's traceability rows with Warden's answers for the tests its criteria name.
#[derive(Debug, Clone, Serialize)]
pub struct WardenTrace {
    pub rows: Vec<tervin_work::traceability::TraceRow>,
    /// The Run that ingested an execution a row names, where it is still known: execution to Run.
    pub runs: std::collections::BTreeMap<String, tervin_core::RunId>,
}

/// [`read_spec`]'s rows once more, with what `ask` answers for the tests the file names (spec 019
/// US1). A spec-kit feature names none, so it is never asked about.
pub fn read_warden_trace(
    board: &Board,
    store: &block_engine::Store,
    root: &Path,
    id: &SpecId,
    ask: impl FnOnce(&[String]) -> std::result::Result<Vec<TestAnswer>, String>,
) -> Result<WardenTrace> {
    let (spec, parsed) = {
        let _operation = spec_operation(board)?;
        let (spec, snapshot) = open_spec(board, root, id)?;
        (spec, snapshot.parsed())
    };
    let mut keys: Vec<String> = Vec::new();
    for key in parsed.criteria.iter().filter_map(|c| c.test_name.as_ref()) {
        if !keys.contains(key) {
            keys.push(key.clone());
        }
    }
    let answers = ask(&keys).map_err(|why| CommandError::new("warden", why))?;
    let tasks = board
        .tasks(&TaskFilter {
            project_root: Some(spec.project_root.clone()),
            spec_id: Some(spec.id.clone()),
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let (rows, _) = trace_rows(board, &tasks, &parsed, &answers, "")?;
    let runs = rows
        .iter()
        .filter_map(|row| row.execution_id.as_ref())
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .filter_map(|id| Some((id.clone(), crate::warden::pipeline_run(store, root, id)?)))
        .collect();
    Ok(WardenTrace { rows, runs })
}

/// One Spec's rows with Warden's answers, on a press: `shown` is the CLI the panel drew, and
/// another one now is not run. The window names a Spec and never a test key or a path.
#[tauri::command]
pub async fn spec_trace_warden(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    shown: String,
) -> Result<WardenTrace> {
    let (board, store) = (state.work.clone(), state.store.clone());
    let root = state.project_root();
    blocking(move || {
        let env = std::env::var_os("WARDEN_CLI");
        let id = SpecId::from_external(spec_id);
        read_warden_trace(&board, &store, &root, &id, |keys| {
            Warden::found(env.as_deref(), &root, Some(&shown), crate::warden::node)?.answers(keys)
        })
    })
    .await
}

/// File a Task for every line of a spec-kit feature's `tasks.md` the board holds none for.
///
/// `expected_project` is checked as [`task_create`] checks it. Nothing is started: each Task
/// says what it waits on, and a launch of one that waits is refused.
#[tauri::command]
pub async fn speckit_import(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    spec_id: String,
) -> Result<crate::speckit::Imported> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || {
        let feature = crate::speckit::feature_of(&spec_id)
            .ok_or_else(|| CommandError::new("no_such_spec", "That is not a spec-kit feature."))?;
        crate::speckit::import(&board, &root, &expected_project, &feature)
    })
    .await
}

/// Tick the lines of a spec-kit feature's `tasks.md` whose Tasks are done on the board, and
/// answer how many. `expected_project` is checked as [`task_create`] checks it.
#[tauri::command]
pub async fn speckit_save_ticks(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    spec_id: String,
) -> Result<usize> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || {
        let feature = crate::speckit::feature_of(&spec_id)
            .ok_or_else(|| CommandError::new("no_such_spec", "That is not a spec-kit feature."))?;
        crate::speckit::save_ticks(&board, &root, &expected_project, &feature)
    })
    .await
}

/// Write the answers a person gave to a spec-kit feature's questions into its `spec.md`, and say
/// how many (spec 032 US2). `shown_sha256` is the digest of the file they were looking at, and
/// `expected_project` is checked as [`task_create`] checks it.
#[tauri::command]
pub async fn clarifications_write(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    spec_id: String,
    shown_sha256: String,
) -> Result<usize> {
    let feature = speckit_feature(&spec_id)?;
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || {
        crate::speckit::save_answers(&board, &root, &expected_project, &feature, &shown_sha256)
    })
    .await
}

/// Everything an issue command touches. `permit` runs once per issue, on the press, and puts
/// the exact command to Rules as the person's own.
async fn issues(state: &Arc<AppState>) -> Result<crate::issues::Issues> {
    let app = state.clone();
    let open = state.clone();
    let root = state.project_root();
    let (store, of) = (state.store.clone(), root.clone());
    let gh = blocking(move || Ok(Gh::for_project(&store, &of, Gh::find))).await?;
    Ok(crate::issues::Issues {
        gh,
        board: state.work.clone(),
        store: state.store.clone(),
        git: state.git.clone(),
        root,
        permit: Arc::new(move |command| permit(&app, command)),
        open_project: Arc::new(move || open.project_root()),
    })
}

pub(crate) fn speckit_feature(spec_id: &str) -> Result<String> {
    crate::speckit::feature_of(spec_id)
        .ok_or_else(|| CommandError::new("no_such_spec", "That is not a spec-kit feature."))
}

/// Read, through `gh`, which of a spec-kit feature's Tasks are already GitHub issues and in what
/// state, record that on the board, and compose an issue for each of the rest. Sends nothing.
/// `expected_project` is checked as [`task_create`] checks it, before GitHub is asked.
#[tauri::command]
pub async fn speckit_issues(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    spec_id: String,
) -> Result<crate::issues::IssuesView> {
    let feature = speckit_feature(&spec_id)?;
    issues(&state)
        .await?
        .view(&expected_project, &feature)
        .await
}

/// The open issues and pull requests of the one repository `origin` names, read through `gh`
/// when the person opens Launchpad or refreshes it. `expected_project` is checked as
/// [`task_create`] checks it, before GitHub is asked.
#[tauri::command]
pub async fn launchpad_list(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
) -> Result<crate::issues::Launchpad> {
    issues(&state).await?.launchpad(&expected_project).await
}

/// File one issue of `repo`, the repository the list was of, as a Task, and answer with its key.
/// It reads that issue from GitHub and changes nothing there.
#[tauri::command]
pub async fn launchpad_take(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    repo: String,
    number: u32,
) -> Result<String> {
    issues(&state)
        .await?
        .take(&expected_project, &repo, number)
        .await
}

/// File the issues the person was shown, through `gh`, and record each one's number on its
/// Task. `expected_project` is checked as [`task_create`] checks it.
#[tauri::command]
pub async fn speckit_issues_create(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    spec_id: String,
    shown: crate::issues::IssuesShown,
) -> Result<crate::issues::IssuesCreated> {
    let feature = speckit_feature(&spec_id)?;
    issues(&state)
        .await?
        .create(&expected_project, &feature, &shown)
        .await
}

/// Write a Spec's file back, and send it for review again.
///
/// `expected` is the file as the editor read it, and a file that no longer holds it is
/// refused as `changed_on_disk` rather than replaced (#246). Null where the editor had no
/// text to compare, because the file could not be read: that save only creates, and a file
/// that is there is refused as `already_exists` (#673).
#[tauri::command]
pub async fn spec_save(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    text: String,
    expected: Option<String>,
) -> Result<SpecDetail> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || save_spec_text_over(&board, &root, &id, &text, expected.as_deref())).await
}

/// Approve a Spec, naming the text that was reviewed, and promote every Task under it.
#[tauri::command]
pub async fn spec_approve(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    reviewed: String,
) -> Result<ApprovalResult> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || approve_spec(&board, &root, &id, reviewed)).await
}

/// Answer one question, whatever asked it, as a person's decision (spec 032).
#[tauri::command]
pub async fn question_resolve(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    answer: QuestionAnswer,
) -> Result<QuestionResolved> {
    // A Grill has no Orbit run to `decide`, so its question is answered as a Spec's own is.
    if answer.source == DecisionSource::Orbit
        && !answer.question_ref.starts_with(crate::grill::ID_PREFIX)
    {
        answered(&answer)?;
        let host = orbit_for(&state, app).await?;
        let decision = orbit::decide(
            &host,
            &answer.question_ref,
            &answer.shown_sha256,
            &answer.answer,
        )
        .await?;
        return Ok(QuestionResolved {
            decision: Some(DecisionView::from(&decision)),
            spec: None,
            reread_problem: None,
        });
    }
    if answer.source == DecisionSource::Agent {
        return crate::agent_questions::answer(state.inner(), &answer).await;
    }
    let (board, store) = (state.work.clone(), state.store.clone());
    let root = state.project_root();
    blocking(move || {
        let asked = crate::clarify::asked(&board, &store, &project_key(&root));
        resolve_question(&board, &root, &answer, &asked)
    })
    .await
}

/// What is missing from a Spec, and which of it stops an approval.
#[tauri::command]
pub async fn spec_validate(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
) -> Result<Vec<Finding>> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || validate_spec(&board, &root, &id)).await
}

/// Every card on this project's board, oldest first.
#[tauri::command]
pub async fn task_list(
    state: State<'_, Arc<AppState>>,
    filter: Option<TaskQuery>,
) -> Result<Vec<TaskCard>> {
    let (board, store) = (state.work.clone(), state.store.clone());
    let project = project_key(&state.project_root());
    let filter = filter.unwrap_or_default();
    blocking(move || {
        let mut cards = list_tasks(&board, &project, &filter)?;
        crate::clarify::asked(&board, &store, &project).count_on(&project, &mut cards);
        // The proposal is extra: Roles this build cannot read cost the line and never the board.
        if let Err(e) = propose_handoffs(&mut cards, &board, &store, &project) {
            tracing::warn!("no handoff could be proposed: {}", e.message);
        }
        let mut links = crate::scf::links(&store);
        let mut leases = crate::scf_runner::leases(&store);
        for card in &mut cards {
            card.scf = links.remove(card.task.id.as_str());
            card.lease = leases.remove(card.task.id.as_str());
        }
        Ok(cards)
    })
    .await
}

/// File a new card and its criteria on this project's board.
///
/// `expected_project` is the key the window was drawn with, and a card is filed only while
/// that is still the open project: a draft carries content rather than an id, so a filing
/// on the wrong side of a switch would succeed on somebody else's board.
#[tauri::command]
pub async fn task_create(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    draft: TaskDraft,
    criteria: Vec<CriterionDraft>,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || {
        let project = self::expected_project(&root, &expected_project)?;
        file_task(&board, &project, &draft, &criteria)
    })
    .await
}

/// Edit a card, without moving it.
#[tauri::command]
pub async fn task_update(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    patch: TaskPatch,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || update_task(&board, &project, &id, &patch)).await
}

/// Set a Task's token limit, or take it off with no number (#111).
///
/// Every request the old limit held is decided again, so a raise lets its agent go on.
#[tauri::command]
pub async fn task_token_limit(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    limit: Option<u64>,
) -> Result<TaskCard> {
    let id = TaskId::from_external(task_id);
    let app = state.inner().clone();
    let card = blocking(move || set_token_limit(&app, &id, limit)).await?;
    // The agents just woken ask the rules again at once, and the window reads what is waiting
    // when this returns.
    // shortcut: a moment, not a signal; wait on the decisions themselves if one is ever missed.
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    Ok(card)
}

/// Move a card, or refuse the move.
///
/// **No actor parameter, which is a departure from the plan's `task_move(id, status,
/// actor)`.** Every mover that reaches this command is a person: a drag on the board, or
/// the palette doing the same thing. The actors that are not a person are written from
/// inside the host, by `spec_approve` and by the verdict, and a webview that could name
/// one could record its own drag as somebody else's approval.
#[tauri::command]
pub async fn task_move(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    status: TaskStatus,
    note: Option<String>,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || move_task(&board, &project, &id, status, note.as_deref())).await
}

/// Refuse what would take a Task's branch from under a leased SCF run, or give it to an agent
/// SCF would not hear of (#328), and what would take a Task from an agent that is on its way to
/// another machine, or may be there (spec 063).
pub(crate) fn not_leased(store: &block_engine::Store, board: &Board, task: &TaskId) -> Result<()> {
    crate::scf_runner::reconcile(store, board);
    crate::scf_runner::refusal(store, task)
        .map_or(Ok(()), |why| Err(CommandError::new("scf_lease", why)))?;
    crate::remote::moving::refuse_unsettled(task)
}

/// Take a card off the board, keeping everything it recorded.
#[tauri::command]
pub async fn task_archive(
    state: State<'_, Arc<AppState>>,
    task_id: String,
) -> Result<Answered<TaskCard>> {
    let id = TaskId::from_external(task_id);
    not_leased(&state.store, &state.work, &id)?;
    archive_answer(verdict_host(&state), &id).await
}

/// Remove a card and everything that hangs off it.
#[tauri::command]
pub async fn task_delete(
    state: State<'_, Arc<AppState>>,
    task_id: String,
) -> Result<Option<String>> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    // Ordered against a resume, which checks the Task and registers its Thread under this lock:
    // a delete between the two would leave a resumed agent registered to a Task that is gone.
    let _verdict = state.verdicts.lock().await;
    // Read before crossing `blocking`, because the map is this window's and the closure
    // is not. A snapshot rather than a lock held across the write, which is the honest
    // shape anyway: what it answers is "was a Thread running when you asked", and a
    // Thread that starts in the millisecond after is a race no lock here would settle.
    let live: HashSet<ThreadId> = state.threads.read().keys().cloned().collect();
    let records = state.containers.dir.clone();
    let store = state.store.clone();
    let app = Arc::clone(&state);
    blocking(move || {
        not_leased(&store, &board, &id)?;
        let went = delete_task(&board, &project, &id, &live, &records)?;
        crate::scf::unlink(&store, &id);
        crate::scf_runner::unlink(&store, &id);
        crate::sidecar::target_gone(&app, id.as_str());
        Ok(went)
    })
    .await
}

/// Replace a card's acceptance criteria with the list given.
#[tauri::command]
pub async fn task_criteria_set(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    criteria: Vec<CriterionDraft>,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || set_task_criteria(&board, &project, &id, &criteria)).await
}

/// Approve a proposed plan, filing every Task in it.
///
/// `plan_id` names the plan being approved and is what makes a second approval file
/// nothing: see [`approve_plan_gate`].
#[tauri::command]
pub async fn plan_gate_approve(
    state: State<'_, Arc<AppState>>,
    plan_id: String,
    spec_id: Option<String>,
    tasks: Vec<ProposedTask>,
) -> Result<PlanGateResult> {
    let board = state.work.clone();
    let root = state.project_root();
    let project = project_key(&root);
    let id = spec_id.map(SpecId::from_external);
    blocking(move || approve_plan_gate(&board, &project, &plan_id, id.as_ref(), &tasks)).await
}

/// Task identity travels with the request, never inferred from a branch spelling.
#[derive(Debug, Clone, Serialize)]
pub struct GateReview {
    pub gate: Option<GateRequest>,
    pub task: Task,
    pub thread_live: bool,
    pub merge_target: Option<String>,
    /// The Role the Task holds now: its current assignment, not proof of who did the work.
    pub role_name: Option<String>,
    pub role_colour: Option<String>,
    /// The runtime of the Task's Thread, and where that name was read.
    pub runtime_name: Option<String>,
    pub runtime_source: Option<RuntimeSource>,
    /// The newest test summary a Block of the Task's Thread reported, parsed from that
    /// Block's output, with the command it came from. `None` when no Block reported one,
    /// which is never the same as zero tests.
    pub tests: Option<block_engine::model::TestSummary>,
    pub tests_command: Option<String>,
    /// The Ledger holds an action of the Task or its Thread that Tervin saw and could not stop.
    pub gate_observed: bool,
    /// Where its approval is in the merge queue, once it has one.
    pub queued: Option<tervin_work::MergeState>,
    /// The host the work is still on, until its branch is fetched (spec 045).
    pub on_host: Option<String>,
    /// The Task's arena while no verdict has closed it, for the pick (spec 031).
    pub arena: Option<arena::ArenaReview>,
}

/// Where a Gate review's runtime name came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeSource {
    /// A Thread this window holds.
    Thread,
    /// The newest Run in the ledger for the Task: the runtime last recorded.
    Run,
}

/// How many of a Thread's newest Blocks are read for a test summary. The same bound
/// Review's own test line uses (`TEST_LOOKBACK` in `useChanges.ts`): a test run older than
/// an agent's last fifty commands is not found, and the field is absent, never zero.
const TEST_LOOKBACK: usize = 50;

/// The newest of a Thread's last [`TEST_LOOKBACK`] Blocks that reported a test summary.
fn newest_test_block(
    store: &block_engine::Store,
    thread: &ThreadId,
) -> Option<block_engine::BlockSummary> {
    thread_blocks(store, thread)
        .into_iter()
        .find(|block| block.tests.is_some())
}

/// A Thread's last [`TEST_LOOKBACK`] Blocks, newest first.
fn thread_blocks(
    store: &block_engine::Store,
    thread: &ThreadId,
) -> Vec<block_engine::BlockSummary> {
    store
        .query_blocks(&block_engine::BlockFilter {
            thread_id: Some(thread.clone()),
            limit: TEST_LOOKBACK,
            ..Default::default()
        })
        .unwrap_or_default()
}

/// Fill each row's Role, runtime and tests from the board, this window's Threads and the
/// stores, so nothing in `ui/src` guesses them (spec 013 FR-003).
pub fn describe_review_gates(
    rows: &mut [GateReview],
    board: &Board,
    store: &block_engine::Store,
    root: &Path,
    running: &HashMap<ThreadId, String>,
    names: &HashMap<String, String>,
) {
    let roles = board.roles(&project_key(root)).unwrap_or_default();
    let named = |id: &str| names.get(id).cloned().unwrap_or_else(|| id.to_string());
    for row in rows {
        row.on_host = crate::remote::unfetched(board, &row.task).unwrap_or_default();
        row.gate_observed = store
            .ran_ungateable(&row.task.id, row.task.thread_id.as_ref())
            .unwrap_or_default();
        if let Some(role) = row
            .task
            .role_id
            .as_ref()
            .and_then(|id| roles.iter().find(|role| &role.id == id))
        {
            row.role_name = Some(role.name.clone());
            row.role_colour = Some(role.colour.clone());
        }
        let live = row.task.thread_id.as_ref().and_then(|id| running.get(id));
        if let Some(name) = live {
            row.runtime_name = Some(name.clone());
            row.runtime_source = Some(RuntimeSource::Thread);
        } else if let Some(runtime) = store
            // A page, because its checks and its merges are Runs too, newer than the launch.
            .list_runs(Some(&row.task.id), None, 200, None)
            .ok()
            .and_then(|runs| {
                let mut launches = runs
                    .into_iter()
                    .filter_map(|sealed| match sealed.run.actor {
                        block_engine::run::Actor::Agent { runtime_id } => {
                            Some((sealed.run.thread_id, runtime_id))
                        }
                        _ => None,
                    });
                let newest = launches.next()?;
                // An arena's Task has a Run per lane, and the newest is only its last to start.
                let own =
                    |thread: &Option<ThreadId>| thread.is_some() && *thread == row.task.thread_id;
                Some(match own(&newest.0) {
                    true => newest.1,
                    false => launches.find(|(thread, _)| own(thread)).unwrap_or(newest).1,
                })
            })
        {
            row.runtime_name = Some(named(&runtime));
            row.runtime_source = Some(RuntimeSource::Run);
        }
        if let Some(thread) = &row.task.thread_id {
            let found = newest_test_block(store, thread);
            if let Some(block) = found {
                row.tests = block.tests;
                row.tests_command = Some(block.command);
            }
        }
    }
}

/// Dependencies shared by the IPC route and tests against real Git and agent pipes.
pub struct VerdictHost<'a> {
    pub board: Arc<Board>,
    pub git: git_service::GitService,
    pub root: PathBuf,
    pub threads: &'a parking_lot::RwLock<HashMap<ThreadId, crate::state::ThreadRuntime>>,
    pub worktrees: &'a parking_lot::RwLock<HashMap<ThreadId, crate::state::ThreadWorktree>>,
    pub serial: &'a tokio::sync::Mutex<()>,
    /// The reaper whose directory holds the container records a releasing verdict reads
    /// first (008, A1 part 7), and which takes a removal a stop could not confirm.
    pub containers: &'a crate::containers::Reaper,
    /// Where Orbit's run records are, whose last `orbit verify` an Approve reads (018 T032).
    pub orbit: PathBuf,
}

pub(crate) fn verdict_host(state: &AppState) -> VerdictHost<'_> {
    VerdictHost {
        board: state.work.clone(),
        git: state.git.clone(),
        root: state.project_root(),
        threads: &state.threads,
        worktrees: &state.worktrees,
        serial: &state.verdicts,
        containers: &state.containers,
        orbit: tervin_core::paths::data_dir().join("orbit"),
    }
}

/// Stop a Task's Thread and see its container launch's cleanup to the end (wave 1 code
/// review, finding 5). `Ok` once the client was reaped and the container confirmed removed,
/// by the session or since by the reaper, with the record of that cleanup removed. A removal
/// that failed after the client was reaped is handed to the reaper, which retries it while
/// Tervin runs, and the error says so; the record stays, and so does the quarantine it holds.
async fn stop_confirmed(
    host: &VerdictHost<'_>,
    session: &Arc<dyn agent_runtime::runtime::AgentSession>,
    task: &TaskId,
    thread: &ThreadId,
) -> std::result::Result<(), String> {
    if let Err(e) = session.shutdown_and_wait().await {
        // The session keeps answering with the removal it saw fail; the reaper's later
        // confirmation is what ends it.
        if !host.containers.confirmed(thread) {
            return Err(match host.containers.take_after_failed_stop(task, thread) {
                true => format!(
                    "{e} Tervin retries the removal every {} s while it runs.",
                    crate::containers::REMOVE_RETRY.as_secs()
                ),
                false => e.to_string(),
            });
        }
    }
    // Losing this row's end costs a checkout kept longer, never one removed early.
    if let Err(e) = host.board.end_arena_lane(thread) {
        tracing::warn!("an arena lane's end was not recorded: {e}");
    }
    crate::containers::forget(&host.containers.dir, task, thread).map_err(|e| {
        // Cleaned up and still on disk: the reaper removes it, as for a launch it was handed.
        host.containers.hand(thread);
        e.message
    })
}

#[tauri::command]
pub async fn gate_list(state: State<'_, Arc<AppState>>) -> Result<Vec<GateReview>> {
    let board = state.work.clone();
    let git = state.git.clone();
    let root = state.project_root();
    let live = live_review_threads(&state.threads);
    let store = state.store.clone();
    let names = crate::commands::runtime_display_names(&state.agents.read());
    let runtimes = running_names(&state.threads);
    blocking(move || {
        let mut rows = list_review_gates(&board, &git, &root, &live)?;
        describe_review_gates(&mut rows, &board, &store, &root, &runtimes, &names);
        merge_queue::describe(&mut rows, &board, &git, &root)?;
        arena::describe(&mut rows, &board, &git, &store)?;
        Ok(rows)
    })
    .await
}

/// What each Thread this window holds was started as, by the name it calls itself. Not the
/// registry's entry for its runtime id, which another agent can have taken since (#133).
pub fn running_names(
    threads: &parking_lot::RwLock<HashMap<ThreadId, crate::state::ThreadRuntime>>,
) -> HashMap<ThreadId, String> {
    let threads = threads.read();
    let named = threads
        .iter()
        .map(|(id, runtime)| (id.clone(), runtime.identity.display_name.clone()));
    named.collect()
}

/// A retained registry entry proves ownership, while the adapter observes whether
/// another prompt can continue this session, including Codex between turns.
pub fn live_review_threads(
    threads: &parking_lot::RwLock<HashMap<ThreadId, crate::state::ThreadRuntime>>,
) -> HashSet<ThreadId> {
    threads
        .read()
        .iter()
        .filter(|(_, runtime)| session_can_continue(runtime.session.as_ref()))
        .map(|(id, _)| id.clone())
        .collect()
}

fn session_can_continue(session: &dyn agent_runtime::runtime::AgentSession) -> bool {
    session.is_running() || session.accepts_input()
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "each is a separate field of what the person pressed"
)]
pub async fn task_verdict(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    verdict: Verdict,
    note: Option<String>,
    head: Option<String>,
    orbit_override: Option<orbit::Override>,
    unknot_override: Option<String>,
    orbit_cut: Option<orbit::Cut>,
    shown: Option<Shown>,
) -> Result<Answered<Task>> {
    let approved = verdict == Verdict::Approve;
    let id = TaskId::from_external(task_id);
    if verdict != Verdict::SendBack {
        not_leased(&state.store, &state.work, &id)?;
    }
    let decided = decide_verdict(
        verdict_host(&state),
        &id,
        None,
        verdict,
        note.as_deref(),
        head.as_deref(),
        orbit_override.as_ref(),
        unknot_override.as_deref(),
        orbit_cut.as_ref(),
        shown.as_ref(),
    )
    .await?;
    merge_queue::start_if_first(state.inner(), &app, &decided);
    Ok(verdict_answer(&state.work, decided, approved).await)
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "each is a separate field of what the person pressed"
)]
pub async fn gate_answer(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    id: String,
    outcome: GateAnswer,
    note: Option<String>,
    head: Option<String>,
    orbit_override: Option<orbit::Override>,
    unknot_override: Option<String>,
    orbit_cut: Option<orbit::Cut>,
    shown: Option<Shown>,
) -> Result<Answered<Task>> {
    let approved = outcome.verdict() == Some(Verdict::Approve);
    if outcome.verdict() != Some(Verdict::SendBack) {
        let gate = state.work.gate(&id);
        let gate = gate.map_err(|e| CommandError::new("board_unreadable", e))?;
        if let Some(task) = gate.and_then(|gate| gate.task_id) {
            not_leased(&state.store, &state.work, &task)?;
        }
    }
    let decided = decide_gate(
        verdict_host(&state),
        &id,
        outcome,
        note.as_deref(),
        head.as_deref(),
        orbit_override.as_ref(),
        unknot_override.as_deref(),
        orbit_cut.as_ref(),
        shown.as_ref(),
    )
    .await?;
    merge_queue::start_if_first(state.inner(), &app, &decided);
    Ok(verdict_answer(&state.work, decided, approved).await)
}

/// An answer that lets go of a Task, and what to say about its run on a host.
#[derive(Debug, Serialize)]
pub struct Answered<T> {
    #[serde(flatten)]
    pub answer: T,
    /// That the host's run was not stopped, and how to stop it ([`crate::remote::not_stopped`]).
    pub host_run: Option<String>,
}

/// `decided` with what Send back or Reject leaves running on a host.
pub async fn verdict_answer(board: &Arc<Board>, decided: Task, approved: bool) -> Answered<Task> {
    // Fetching asks for a run that ended, so an Approve has none to name.
    let host_run = if approved {
        None
    } else {
        left_on_host(board, &decided.id).await
    };
    Answered {
        answer: decided,
        host_run,
    }
}

/// [`crate::remote::not_stopped`] for an answer already recorded, so a read that fails is said
/// beside it and is not its failure.
async fn left_on_host(board: &Arc<Board>, id: &TaskId) -> Option<String> {
    let (board, id) = (Arc::clone(board), id.clone());
    blocking(move || crate::remote::not_stopped(&board, &id))
        .await
        .unwrap_or_else(|e| {
            Some(format!(
                "Tervin could not read whether a run on a host was left: {}",
                e.message
            ))
        })
}

/// [`archive_with_cleanup`], with what it leaves running on a host.
pub async fn archive_answer(host: VerdictHost<'_>, id: &TaskId) -> Result<Answered<TaskCard>> {
    let board = host.board.clone();
    match archive_with_cleanup(host, id).await {
        Ok(answer) => Ok(Answered {
            answer,
            host_run: left_on_host(&board, id).await,
        }),
        // Archived all the same, with a checkout kept.
        Err(mut e) if e.code == "archive_cleanup" => {
            if let Some(left) = left_on_host(&board, id).await {
                e.message = format!("{} {left}", e.message);
            }
            Err(e)
        }
        Err(e) => Err(e),
    }
}

/// A comment's text is cut off nowhere: past this it is refused, and the person shortens it.
pub const MAX_COMMENT_BYTES: usize = 4 * 1024;
/// The hunk a comment is kept with. Far past any hunk a person comments on in Review.
pub const MAX_COMMENT_PATCH_BYTES: usize = 64 * 1024;

/// A comment as the window sends it: the line it is on, and the hunk drawn there.
#[derive(Debug, Clone, Deserialize)]
pub struct CommentDraft {
    pub path: String,
    pub side: tervin_work::findings::Side,
    pub line: u32,
    pub patch: String,
    pub text: String,
}

/// The one unfinished Task of this project holding `worktree`. A finished Task's checkout path
/// can be reused, and where two live Tasks name one checkout neither is guessed at.
pub(crate) fn task_holding(board: &Board, project: &str, worktree: &str) -> Result<Option<Task>> {
    let tasks = board
        .tasks(&TaskFilter {
            project_root: Some(project.to_string()),
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let mut holding = tasks.into_iter().filter(|task| {
        task.worktree.as_deref() == Some(worktree)
            && !matches!(task.status, TaskStatus::Done | TaskStatus::Cancelled)
    });
    Ok(match (holding.next(), holding.next()) {
        (Some(task), None) => Some(task),
        _ => None,
    })
}

/// A Task's comments, with the Task they are on, so the window sends them only with its verdict.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TaskComments {
    pub task_id: TaskId,
    pub comments: Vec<tervin_work::LineComment>,
}

/// The comments kept on the Task holding `worktree`, or `None` where no Task of this project
/// holds it: the window then holds its comments for the visit.
pub fn list_comments(board: &Board, project: &str, worktree: &str) -> Result<Option<TaskComments>> {
    let Some(task) = task_holding(board, project, worktree)? else {
        return Ok(None);
    };
    let comments = board
        .line_comments(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok(Some(TaskComments {
        task_id: task.id,
        comments,
    }))
}

/// Keep a comment on the Task holding `worktree`.
pub fn save_comment(
    board: &Board,
    project: &str,
    worktree: &str,
    draft: &CommentDraft,
    now: Timestamp,
) -> Result<tervin_work::LineComment> {
    let text = draft.text.trim();
    let invalid = |why: &str| Err(CommandError::new("comment_invalid", why.to_string()));
    if text.is_empty() {
        return invalid("A comment needs some text.");
    }
    if text.len() > MAX_COMMENT_BYTES {
        return invalid(&format!(
            "A comment holds at most {MAX_COMMENT_BYTES} bytes and this one is {}.",
            text.len()
        ));
    }
    if draft.path.is_empty() || draft.path.contains('\0') || draft.line == 0 {
        return invalid("A comment is on a line of a file in the diff.");
    }
    if !draft.patch.starts_with("@@ -") || draft.patch.len() > MAX_COMMENT_PATCH_BYTES {
        return invalid("A comment is kept with the hunk it was written on, and this is not one.");
    }
    let Some(task) = task_holding(board, project, worktree)? else {
        return Err(CommandError::new(
            "no_task",
            "No one unfinished Task on this project's board holds this change set, so nothing keeps its comments.",
        ));
    };
    let comment = tervin_work::LineComment {
        id: tervin_work::mint_id("cmt"),
        task_id: task.id,
        path: draft.path.clone(),
        side: draft.side,
        line: draft.line,
        patch: draft.patch.clone(),
        text: text.to_string(),
        created_at: now,
    };
    board
        .save_line_comment(&comment)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok(comment)
}

/// Forget one comment of the Task holding `worktree`, answering whether it was there.
pub fn delete_comment(board: &Board, project: &str, worktree: &str, id: &str) -> Result<bool> {
    let Some(task) = task_holding(board, project, worktree)? else {
        return Ok(false);
    };
    board
        .delete_line_comment(&task.id, id)
        .map_err(|e| CommandError::new("board_unreadable", e))
}

/// Spec 043 US1: the comments kept on the Task holding a checkout. The project is read here,
/// never sent, as `role_list` reads it.
#[tauri::command]
pub async fn comment_list(
    state: State<'_, Arc<AppState>>,
    worktree: String,
) -> Result<Option<TaskComments>> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || list_comments(&board, &project, &worktree)).await
}

#[tauri::command]
pub async fn comment_save(
    state: State<'_, Arc<AppState>>,
    worktree: String,
    draft: CommentDraft,
) -> Result<tervin_work::LineComment> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || save_comment(&board, &project, &worktree, &draft, tervin_core::now())).await
}

#[tauri::command]
pub async fn comment_delete(
    state: State<'_, Arc<AppState>>,
    worktree: String,
    id: String,
) -> Result<bool> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || delete_comment(&board, &project, &worktree, &id)).await
}

/// Every Role in the open project, by name, each with what deleting it would cost.
///
/// The project is read here and is never a parameter, for the reason the `task_*` commands
/// give: a webview that could name a project root could fill this window's launch picker
/// with another project's Roles, and the user would then consent to a launch against a row
/// they misread.
#[tauri::command]
pub async fn role_list(state: State<'_, Arc<AppState>>) -> Result<Vec<RoleView>> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || list_roles(&board, &project)).await
}

/// Create or edit one of this project's Roles.
#[tauri::command]
pub async fn role_save(state: State<'_, Arc<AppState>>, draft: RoleDraft) -> Result<RoleView> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || save_role(&board, &project, &draft, tervin_core::now())).await
}

/// Delete one of this project's Roles, answering with what it actually unassigned.
#[tauri::command]
pub async fn role_delete(
    state: State<'_, Arc<AppState>>,
    role_id: String,
) -> Result<RoleUsageView> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = RoleId::from_external(role_id);
    blocking(move || delete_role(&board, &project, &id)).await
}

/// This project's board rules. The project is read here, never sent, as `role_list` reads it.
#[tauri::command]
pub async fn board_rule_list(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<tervin_work::BoardRule>> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || list_board_rules(&board, &project)).await
}

/// Create a board rule, or change or turn one of this project's on or off.
#[tauri::command]
pub async fn board_rule_save(
    state: State<'_, Arc<AppState>>,
    draft: tervin_work::BoardRuleDraft,
) -> Result<tervin_work::BoardRule> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || save_board_rule(&board, &project, &draft, tervin_core::now())).await
}

// ============================================================ checks (spec 001)

/// One of a project's checks, and whether the program it starts with was found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProjectGateRow {
    #[serde(flatten)]
    pub gate: ProjectGate,
    /// Why the program was not found where Tervin looks, or `None` where it was, or where
    /// the line does not start with a program's name.
    pub note: Option<String>,
}

/// This project's checks, in the order they run. `expected_project` is compared as
/// [`task_create`] does.
#[tauri::command]
pub async fn project_gates_list(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
) -> Result<Vec<ProjectGateRow>> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || list_gates(&board, &self::expected_project(&root, &expected_project)?)).await
}

/// Replace this project's checks, where they are still `was`, which the form was drawn from.
#[tauri::command]
pub async fn project_gates_save(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    was: Vec<ProjectGate>,
    gates: Vec<ProjectGate>,
) -> Result<Vec<ProjectGateRow>> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || save_gates(&board, &root, &expected_project, &was, gates)).await
}

/// Run a Task's checks now. It answers once they are started; `board://checks` says when
/// the card has something new.
#[tauri::command]
pub async fn task_gates_run(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
) -> Result<()> {
    let state = state.inner().clone();
    blocking(move || {
        let project = project_key(&state.project_root());
        let task = task_row(&state.work, &project, &TaskId::from_external(task_id))?;
        if list_gates(&state.work, &project)?.is_empty() {
            return Err(CommandError::new(
                "no_checks",
                "This project has no checks. Settings, Advanced, Checks is where they are written.",
            ));
        }
        crate::gates::start(&state, &app, task.id);
        Ok(())
    })
    .await
}

pub fn list_gates(board: &Board, project: &str) -> Result<Vec<ProjectGateRow>> {
    Ok(board
        .project_gates(project)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .map(|gate| ProjectGateRow {
            note: missing_program(&gate.command),
            gate,
        })
        .collect())
}

/// Why the program a check starts with was not found, where its first word is one's name. A
/// word the shell itself runs is not looked for, and neither is anything quoted or assigned.
fn missing_program(command: &str) -> Option<String> {
    const THE_SHELLS_OWN: [&str; 24] = [
        "cd", "test", "echo", "export", "set", "unset", "exec", "eval", "exit", "if", "for",
        "while", "case", "command", "read", "printf", "true", "false", ".", "until", "trap",
        "ulimit", "umask", "wait",
    ];
    let program = command.split_whitespace().next()?;
    let a_name = program
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "-_.+".contains(c));
    if !a_name || THE_SHELLS_OWN.contains(&program) {
        return None;
    }
    tervin_core::binaries::locate_without_probe(program).note(program)
}

pub fn save_gates(
    board: &Board,
    root: &Path,
    expected: &str,
    was: &[ProjectGate],
    gates: Vec<ProjectGate>,
) -> Result<Vec<ProjectGateRow>> {
    let project = expected_project(root, expected)?;
    let gates: Vec<ProjectGate> = gates
        .into_iter()
        .map(|gate| ProjectGate {
            name: gate.name.trim().to_string(),
            command: gate.command.trim().to_string(),
        })
        .collect();
    for gate in &gates {
        // One line, because one line is what Rules reads and what the approval sheet draws.
        let one_line = |text: &str| !text.is_empty() && !text.contains(['\n', '\r', '\0']);
        if !one_line(&gate.name) || !one_line(&gate.command) {
            return Err(CommandError::new(
                "bad_check",
                "A check needs a name and a command, each on one line. Nothing was saved.",
            ));
        }
    }
    board
        .save_project_gates(&project, was, &gates)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    list_gates(board, &project)
}

// ============================================================ insights (spec 011)

/// The longest window [`read_insights`] answers for, in hours: 31 days.
///
/// Usage asks for the last 30 local days, today included so far. Where a zone moves by one
/// hour that is at most 721 hours: 29 whole days, up to 24 hours of today, and the one hour an
/// autumn change adds, which 30 days hold at most once. 744 leaves a day to spare for a zone
/// whose rules move by more, and refuses a span no surface here asks for.
const MAX_SPAN_HOURS: i64 = 744;

/// Everything a refused window is told. The request's text is not in it: a sentence that
/// echoed it would hand the window text it did not write as the host's own.
pub const REFUSED_WINDOW: &str = "The start of the window must be an RFC 3339 instant before \
     now and no more than 31 days before it.";
pub const VERDICTS_UNREAD: &str = "The board's verdicts could not be read.";
pub const GATES_UNREAD: &str = "The board's gates could not be read.";
pub const CYCLES_UNREAD: &str = "The board's Task moves could not be read.";
pub const ROUTINES_UNREAD: &str = "The routines' fires could not be read.";
pub const VERDICT_LIST_UNREAD: &str = "The board's verdicts could not be read.";

/// One figure of [`InsightsSeries`], or the fixed sentence for why it is missing.
///
/// A `&'static str` and not the error, because `WorkError::Unreadable` formats a stored value
/// into its message and that value must not reach the window (review round 1, finding 8). The
/// error is not logged either: a log is a file that gets attached to an issue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Member<T> {
    Ok(T),
    Failed(&'static str),
}

/// Verdict outcomes, how long board gates waited and how long Tasks took, for the open project
/// over one window.
///
/// Four members, each read by itself and answered or failed in place: a board write landing
/// between them can be in one and not the other, which is acceptable because no figure is
/// derived from another. Built from counts alone; the only text read from a row is the name a
/// person gave a routine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InsightsSeries {
    pub verdicts: Member<VerdictCounts>,
    pub gate_waits: Member<GateWaits>,
    /// First start to first finish of the Tasks first done in the window (T006).
    pub cycle_times: Member<CycleTimes>,
    /// What each routine that fired or missed in the window came to (spec 030 US4).
    pub routine_outcomes: Member<Vec<crate::routines::RoutineOutcomes>>,
}

/// Verdict outcomes and how long board gates waited, for this project from `since` to now.
///
/// The project and `now` are taken here, once, and both reads use them. Window-only: `ctl`,
/// the MCP server and the disclosure path each list what they serve, and this is on none.
#[tauri::command]
pub async fn insights_series(
    state: State<'_, Arc<AppState>>,
    since: String,
) -> Result<InsightsSeries> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let now = tervin_core::now();
    let state = state.inner().clone();
    blocking(move || {
        read_insights(&board, &project, &since, now, |thread| {
            crate::routines::thread_now(&state, thread)
        })
    })
    .await
    // A join error formats the panic's own message, and nothing from here may carry text
    // this module did not write (review round 2).
    .map_err(|error| match error.code.as_str() {
        "panic" => CommandError::new("panic", "The board's figures could not be read."),
        _ => error,
    })
}

/// The body of `insights_series`, with `now` handed in so a test can stand on a boundary.
///
/// `since` is parsed and converted to UTC, so two spellings of one instant are one request,
/// and refused whole, in one fixed sentence, unless it is before `now` and at most
/// [`MAX_SPAN_HOURS`] before it. Both reads take the same `project` and `now`.
pub fn read_insights(
    board: &Board,
    project: &str,
    since: &str,
    now: Timestamp,
    thread_now: impl Fn(&str) -> crate::routines::ThreadNow,
) -> Result<InsightsSeries> {
    let since = Timestamp::parse_rfc3339(since)
        .ok()
        .filter(|since| {
            *since < now && now - *since <= jiff::SignedDuration::from_hours(MAX_SPAN_HOURS)
        })
        .ok_or_else(|| CommandError::new("invalid_request", REFUSED_WINDOW))?;
    Ok(InsightsSeries {
        verdicts: board
            .verdict_counts(project, since, now)
            .map_or(Member::Failed(VERDICTS_UNREAD), Member::Ok),
        gate_waits: board
            .gate_waits(project, since, now)
            .map_or(Member::Failed(GATES_UNREAD), Member::Ok),
        cycle_times: board
            .cycle_times(project, since, now)
            .map_or(Member::Failed(CYCLES_UNREAD), Member::Ok),
        routine_outcomes: board
            .fires_between(project, since, now)
            .map_or(Member::Failed(ROUTINES_UNREAD), |fires| {
                Member::Ok(crate::routines::outcomes(&fires, thread_now))
            }),
    })
}

/// The open project's verdicts, newest first, for History's Decisions view (spec 011 T005).
///
/// Unlike [`insights_series`] this is the record itself, so each verdict's note and its Task's
/// key and title are in it: a list a person searches is no use without them. Window-only, like
/// `insights_series`; `ctl`, the MCP server and the disclosure path do not offer it.
#[tauri::command]
pub async fn verdict_recent(state: State<'_, Arc<AppState>>) -> Result<VerdictList> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || read_verdicts(&board, &project))
        .await
        .map_err(|error| match error.code.as_str() {
            "panic" => CommandError::new("panic", VERDICT_LIST_UNREAD),
            _ => error,
        })
}

/// The body of `verdict_recent`. A failed read says one fixed sentence: the store's error
/// names a stored value, which a failure has no reason to hand the window.
pub fn read_verdicts(board: &Board, project: &str) -> Result<VerdictList> {
    board
        .verdict_list(project)
        .map_err(|_| CommandError::new("board_unreadable", VERDICT_LIST_UNREAD))
}

/// The Review surface's pending Pr requests, including cards predating gate creation.
/// Spec and Plan approval keep their own reviewed-document and proposal interfaces.
pub fn list_review_gates(
    board: &Board,
    git: &git_service::GitService,
    root: &Path,
    live: &HashSet<ThreadId>,
) -> Result<Vec<GateReview>> {
    let tasks = board
        .tasks(&TaskFilter {
            project_root: Some(project_key(root)),
            statuses: vec![TaskStatus::InReview],
            ..Default::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let gates = board
        .open_gates()
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let merge_target = git
        .status(root)
        .ok()
        .filter(|s| !s.detached)
        .and_then(|s| s.branch);
    Ok(tasks
        .into_iter()
        .map(|task| GateReview {
            gate: gates
                .iter()
                .find(|gate| gate.kind == GateKind::Pr && gate.task_id.as_ref() == Some(&task.id))
                .cloned(),
            thread_live: task.thread_id.as_ref().is_some_and(|id| live.contains(id)),
            task,
            merge_target: merge_target.clone(),
            role_name: None,
            role_colour: None,
            runtime_name: None,
            runtime_source: None,
            tests: None,
            tests_command: None,
            gate_observed: false,
            queued: None,
            on_host: None,
            arena: None,
        })
        .collect())
}

pub async fn answer_review_gate(
    host: VerdictHost<'_>,
    id: &str,
    outcome: GateAnswer,
    note: Option<&str>,
) -> Result<Task> {
    answer_review_gate_on(host, id, outcome, note, None, None, None).await
}

/// [`answer_review_gate`], with the commit the person was shown. See [`give_verdict_on`].
pub async fn answer_review_gate_on(
    host: VerdictHost<'_>,
    id: &str,
    outcome: GateAnswer,
    note: Option<&str>,
    head: Option<&str>,
    over_unknot: Option<&str>,
    shown: Option<&Shown>,
) -> Result<Task> {
    decide_gate(
        host,
        id,
        outcome,
        note,
        head,
        None,
        over_unknot,
        None,
        shown,
    )
    .await
}

#[expect(
    clippy::too_many_arguments,
    reason = "each is a separate field of what the person pressed"
)]
async fn decide_gate(
    host: VerdictHost<'_>,
    id: &str,
    outcome: GateAnswer,
    note: Option<&str>,
    head: Option<&str>,
    orbit_override: Option<&orbit::Override>,
    over_unknot: Option<&str>,
    orbit_cut: Option<&orbit::Cut>,
    shown: Option<&Shown>,
) -> Result<Task> {
    let board = host.board.clone();
    let project = project_key(&host.root);
    let gate_id = id.to_owned();
    let (task, verdict) = blocking(move || {
        let gate = board.gate(&gate_id).map_err(|e| CommandError::new("board_unreadable", e))?
            .ok_or_else(|| CommandError::new("gate_not_found", "There is no Pr gate with that identity on this project's board."))?;
        let task = gate.task_id.as_ref().ok_or_else(|| CommandError::new("gate_kind", "Use the Spec or Plan review to answer that gate; this command answers Pr gates."))?;
        task_row(&board, &project, task)?;
        let verdict = outcome.verdict().filter(|_| gate.kind == GateKind::Pr)
            .ok_or_else(|| CommandError::new("gate_kind", "A Pr gate takes approve, send_back or reject. Approved belongs to a Spec or Plan review."))?;
        Ok((task.clone(), verdict))
    }).await?;
    decide_verdict(
        host,
        &task,
        Some(id),
        verdict,
        note,
        head,
        orbit_override,
        over_unknot,
        orbit_cut,
        shown,
    )
    .await
}

/// Apply the decision once, then perform the effects that cannot be in SQLite.
///
/// The adapter observes liveness and resumability; a retained registration is only
/// ownership. No claim about other processes follows from its absence. Only the
/// supplied note reaches an agent.
pub async fn give_verdict(
    host: VerdictHost<'_>,
    id: &TaskId,
    gate_id: Option<&str>,
    verdict: Verdict,
    note: Option<&str>,
) -> Result<Task> {
    give_verdict_on(host, id, gate_id, verdict, note, None, None).await
}

/// [`give_verdict`], with the commit the person was shown.
///
/// `head` is sent where Review drew an open pull request, and only there: an Approve then
/// records that commit, leaves the branch and the Task where they are, and leaves the merge to
/// [`pr_merge`]. A `head` that disagrees with what the board holds is refused, so a person who
/// pressed one of the two never gets the other.
pub async fn give_verdict_on(
    host: VerdictHost<'_>,
    id: &TaskId,
    gate_id: Option<&str>,
    verdict: Verdict,
    note: Option<&str>,
    head: Option<&str>,
    shown: Option<&Shown>,
) -> Result<Task> {
    decide_verdict(
        host, id, gate_id, verdict, note, head, None, None, None, shown,
    )
    .await
}

/// Approve and merge on a slice Task waits for Unknot to say `ACCEPTED` (spec 021 T038, the
/// owner, 2026-12-10), unless the person gives a reason, which the verdict's note records beside
/// what Unknot said. A Task whose body names no slice never asks Unknot.
async fn unknot_approval_note(
    root: &Path,
    task: &Task,
    note: Option<String>,
    over_unknot: Option<&str>,
) -> Result<Option<String>> {
    let Some((slice, campaign)) = crate::unknot::slice_of(&task.body) else {
        return Ok(note);
    };
    let Some(held) = unknot_hold(root, &slice, &campaign).await? else {
        return Ok(note);
    };
    let Some(reason) = over_unknot.map(str::trim).filter(|r| !r.is_empty()) else {
        return Err(held_by_unknot(&held, &slice));
    };
    let over = format!(
        "{}: {held} Reason: {reason}",
        crate::unknot::override_marker(&slice, &campaign)
    );
    Ok(Some(match note {
        Some(note) => format!("{note}\n{over}"),
        None => over,
    }))
}

/// Why a slice's Approve and merge waits, per Unknot's status, or `None` where Unknot says it is
/// `ACCEPTED`.
async fn unknot_hold(root: &Path, slice: &str, campaign: &str) -> Result<Option<String>> {
    let (root, slice, campaign) = (root.to_path_buf(), slice.to_string(), campaign.to_string());
    blocking(move || {
        Ok(crate::unknot::approval_hold(
            crate::unknot::status(&root),
            &slice,
            &campaign,
        ))
    })
    .await
}

fn held_by_unknot(held: &str, slice: &str) -> CommandError {
    CommandError::new(
        "unknot_not_accepted",
        format!(
            "{held} Approve and merge waits for Unknot's approval of {slice}, given at a \
             terminal: `unknot approve {slice} --role <role> --as <you>`. To approve anyway, \
             give your reason."
        ),
    )
}

/// A slice Task's pull request merges only while Unknot says `ACCEPTED`, or where the newest
/// verdict is an Approve over Unknot for this same slice: the body that names the slice can be
/// edited after the Approve was given.
async fn unknot_allows_merge(host: &VerdictHost<'_>, id: &TaskId) -> Result<()> {
    let (board, project, of) = (host.board.clone(), project_key(&host.root), id.clone());
    let (task, approved) = blocking(move || {
        let task = task_row(&board, &project, &of)?;
        let approved = orbit::approve_note(&board, &task.id)?;
        Ok((task, approved))
    })
    .await?;
    unknot_stands(&host.root, &task, approved.as_deref()).await
}

/// What a slice Task's merge asks of Unknot, given the note its Approve carried.
async fn unknot_stands(root: &Path, task: &Task, approved: Option<&str>) -> Result<()> {
    let Some((slice, campaign)) = crate::unknot::slice_of(&task.body) else {
        return Ok(());
    };
    let marker = crate::unknot::override_marker(&slice, &campaign);
    if approved.is_some_and(|note| note.contains(&marker)) {
        return Ok(());
    }
    match unknot_hold(root, &slice, &campaign).await? {
        None => Ok(()),
        Some(held) => Err(held_by_unknot(&held, &slice)),
    }
}

/// [`give_verdict_on`], with the reason a person gave to Approve over Orbit's last
/// `orbit verify` FAIL or INCOMPLETE (018 T032), and the reason for approving a slice Task
/// Unknot has not accepted (spec 021 T038). Each reason is recorded in the note.
#[expect(
    clippy::too_many_arguments,
    reason = "Orbit's and Unknot's reasons are separate answers to separate holds"
)]
pub async fn decide_verdict(
    host: VerdictHost<'_>,
    id: &TaskId,
    gate_id: Option<&str>,
    verdict: Verdict,
    note: Option<&str>,
    head: Option<&str>,
    orbit_override: Option<&orbit::Override>,
    over_unknot: Option<&str>,
    orbit_cut: Option<&orbit::Cut>,
    shown: Option<&Shown>,
) -> Result<Task> {
    let _serial = host.serial.lock().await;
    let board = host.board.clone();
    let project = project_key(&host.root);
    let task_id = id.clone();
    let requested_gate = gate_id.map(str::to_owned);
    let reason = orbit_override.cloned();
    let orbit_dir = host.orbit.clone();
    let (checkout, drawn_cut) = (host.git.clone(), orbit_cut.cloned());
    let (named, drawn) = (head.map(str::to_owned), shown.cloned());
    let (task, override_line, cut, _noting) = blocking(move || {
        let task = task_row(&board, &project, &task_id)?;
        // A verdict takes the Task from its Thread, which a settled move gives it back to.
        crate::remote::moving::refuse_unsettled(&task_id)?;
        merge_queue::refuse_landed(&board, &checkout, Path::new(&task.project_root), &task)?;
        // An old gate must not stop the Thread of the next review cycle.
        if let Some(id) = requested_gate {
            let gate = board
                .gate(&id)
                .map_err(|e| CommandError::new("board_unreadable", e))?;
            if !gate.is_some_and(|g| {
                g.kind == GateKind::Pr && g.task_id.as_ref() == Some(&task.id) && g.is_open()
            }) {
                return Err(CommandError::new(
                    "gate_answered",
                    "That Pr gate is absent or has already been answered. Refresh Review.",
                ));
            }
        }
        // Asked before a lane is stopped; the store asks again inside the decision.
        if verdict != Verdict::Reject {
            arena::refuse_unpicked(&board, &task_id)?;
        }
        // Both ways of answering a Pr gate must ask before even a commit-only
        // Approve can be recorded. A general verdict note is never an override.
        if verdict != Verdict::Approve {
            return Ok((task, None, None, None));
        }
        let root = Path::new(&task.project_root);
        let cut = orbit::cut(&checkout, &board, &orbit_dir, root, &task)?;
        // The whole of it, so a branch checked out or created since Review drew this is a
        // refusal, and so is an Approve meant for a pull request of the Task's own branch.
        if cut != drawn_cut {
            return Err(CommandError::new(
                "orbit_candidate_moved",
                "What this Approve would merge is not what Review showed. Refresh Review and read it again.",
            ));
        }
        if let Some(cut) = &cut {
            orbit::verified_this(&checkout, &orbit_dir, root, &task_id, cut)?;
        }
        let line = orbit::approval(&orbit_dir, root, &task_id, reason.as_ref(), None)?;
        // Held before the reason is noted, so a verdict refused below leaves no note of one.
        let mut held = None;
        if let Some(line) = &line {
            if cut.is_none() {
                route(&board, &checkout, root, &task, named.as_deref(), drawn.as_ref())?;
            }
            held = Some(hold_task(&board, &task_id)?);
            orbit::note_override(&orbit_dir, root, &task_id, line)?;
        }
        Ok((task, line, cut, held))
    })
    .await?;
    let mut note = note
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    if let Some(line) = override_line {
        note = Some(match note {
            Some(body) => format!("{body}\n{line}"),
            None => line,
        });
    }
    if verdict != Verdict::Approve && note.is_none() {
        return Err(CommandError::new(
            "verdict_note",
            "Send back and Reject require a note explaining the decision.",
        ));
    }
    if task.status != TaskStatus::InReview || task.archived_at.is_some() {
        return Err(CommandError::new(
            "verdict_state",
            "Only an unarchived Task in Review can receive a verdict.",
        ));
    }
    let note = if verdict == Verdict::Approve {
        unknot_approval_note(&host.root, &task, note, over_unknot).await?
    } else {
        note
    };
    // Before what Review showed is compared: it had nothing to show, and a refresh brings nothing.
    if verdict == Verdict::Approve && cut.is_none() && !matches!(shown, Some(Shown::Merged { .. }))
    {
        let (board, of) = (host.board.clone(), task.clone());
        if let Some(alias) = blocking(move || crate::remote::unfetched(&board, &of)).await? {
            return Err(CommandError::new(
                "verdict_checkout",
                format!(
                    "This Task's work is still on {alias}, so there is nothing here to merge. \
                     Press Fetch branch on its card, read it in Review, then approve."
                ),
            ));
        }
    }
    // A pull request of the Task's own branch is about other work than Orbit's candidate.
    let merged_on_github = if verdict == Verdict::Approve && cut.is_none() {
        match approve_commit(&host, &task, head, note.as_deref(), shown).await? {
            OnGithub::Open => return Ok(task),
            OnGithub::Merged => true,
            OnGithub::No => false,
        }
    } else {
        false
    };
    // Before anything is stopped or removed, and until the answer is given. An Approve recorded on
    // an open pull request has returned above: it touches neither.
    let (board, held) = (host.board.clone(), task.id.clone());
    let _held = blocking(move || hold_task(&board, &held)).await?;
    let live = live_thread(&host, &task);
    let thread_live = live
        .as_ref()
        .is_some_and(|(session, _)| session_can_continue(session.as_ref()));
    // A closed protocol stream can make an adapter unable to continue before its
    // process exits. Ready for agent must not release that process's launch claim.
    // Reject stops here too, so its cleanup is confirmed before the check below and
    // before anything is recorded; one that cannot be confirmed records nothing.
    arena::stop_losers(&host, &task).await?;
    if matches!(verdict, Verdict::Approve | Verdict::Reject)
        || (verdict == Verdict::SendBack && !thread_live)
    {
        stop_task_thread(&host, &task, live.as_ref()).await?;
    }
    // A verdict that releases the Task's claim or checkout refuses while a container
    // started for it is not confirmed removed (008, A1 part 7).
    if verdict != Verdict::SendBack || !thread_live {
        crate::containers::quarantine(&host.containers.dir, &task.id, task.thread_id.is_some())?;
    }
    let board = host.board.clone();
    let git = host.git.clone();
    let root = host.root.clone();
    let records = host.containers.dir.clone();
    let expected = task.clone();
    let gate_id = gate_id.map(str::to_owned);
    let submitted_note = note.clone();
    let shown = shown.cloned();
    // A stopped Thread need not still have a runtime record. Naming that absence is
    // preferable to attributing its commit to whichever profile is now selected.
    let runtime_id = match &cut {
        Some(_) => merge_queue::ORBIT.into(),
        None => live
            .as_ref()
            .map(|(_, runtime)| runtime.clone())
            .unwrap_or_else(|| tervin_work::UNKNOWN_RUNTIME.into()),
    };
    // Held until this returns: the squash below is inside it.
    let mut onto = None;
    let mut _merging = None;
    if verdict == Verdict::Approve && !merged_on_github {
        let note = note.as_deref();
        match merge_queue::admit(
            &host,
            &task,
            note,
            &runtime_id,
            cut.as_ref(),
            shown.as_ref(),
        )
        .await?
        {
            merge_queue::Admitted::Queued => return Ok(task),
            merge_queue::Admitted::Now { target, held } => (onto, _merging) = (target, held),
        }
    }
    let (rows, whose) = (host.board.clone(), task.clone());
    let queued = blocking(move || merge_queue::row_of(&rows, &whose)).await?;
    let decided = blocking(move || {
        let spec_slug = expected.spec_id.as_ref().map(|id| board.spec(id)).transpose()
            .map_err(|e| CommandError::new("board_unreadable", e))?.flatten().map(|s| s.slug);
        let mut merged = None;
        let result = board.decide_verdict(&expected, gate_id.as_deref(), verdict, submitted_note.as_deref(), thread_live, tervin_core::now(), |current| {
            if verdict == Verdict::Approve && !merged_on_github {
                if onto.is_some() && git.head_commit(&root) != onto {
                    return Err(tervin_work::WorkError::Invalid("The project's checkout has moved since this was asked. Nothing was merged. Refresh Review and read it again.".into()));
                }
                if cut.is_none() {
                    still_shown(&git, &root, current, shown.as_ref())
                        .map_err(|e| tervin_work::WorkError::Invalid(e.message))?;
                }
                merged = squash_for_verdict(&git, &root, current, cut.as_ref(), spec_slug.as_deref(), &runtime_id, shown.as_ref())
                    .map_err(|e| tervin_work::WorkError::Invalid(e.message))?;
            }
            Ok(())
        }).map_err(|e| CommandError::new("verdict_failed", match onto.is_some() && git.head_commit(&root) == onto {
            // The target is where it was, so there is no commit to look for.
            true => e.to_string(),
            false => format!("{e}. If Git already committed before the board write failed, reconcile that commit before retrying."),
        }))?;
        // What landed, or the branch GitHub merged.
        let tip = merged.as_ref().map(|merged| merged.source_tip.clone())
            .or_else(|| git.resolve_commit(&root, expected.branch.as_deref()?).ok());
        if let Some(merged) = merged {
            cleanup_approved(&git, &merged, &records).map_err(|e| CommandError::new("verdict_cleanup", format!("The merge landed and the approval is recorded; cleanup is incomplete. {e}")))?;
        }
        // A run on a host leaves its worktree there until the merge has landed here (spec 045).
        if verdict == Verdict::Approve {
            crate::remote::after_merge(&board, &expected.id, &crate::remote::Ssh::default(), |commit| tip.as_ref().is_some_and(|tip| git.contains(&root, tip, commit)))
                .map_err(|e| CommandError::new("verdict_cleanup", format!("The merge landed and the approval is recorded; cleanup is incomplete. {}", e.message)))?;
        }
        Ok(result)
    }).await;
    forget_removed_checkout(&host, &task);
    // Whatever the answer: an approval whose own cleanup failed is still recorded.
    arena::retire_losers(&host, &task.id).await;
    let decided = decided?;
    let released = match verdict {
        Verdict::Approve => Ok(()),
        Verdict::SendBack | Verdict::Reject => {
            let (git, root) = (host.git.clone(), host.root.clone());
            let (orbit, records) = (host.orbit.clone(), host.containers.dir.clone());
            let id = task.id.clone();
            blocking(move || {
                merge_queue::release(&git, &orbit, &records, &root, &id, queued.as_ref()).map_err(
                    |e| {
                        CommandError::new(
                            "verdict_cleanup",
                            format!("The verdict is recorded. {e}"),
                        )
                    },
                )
            })
            .await
        }
    };
    if let (Some((session, _)), Some(thread)) = (live, &task.thread_id) {
        match verdict {
            Verdict::SendBack if thread_live => {
                // The note is a prompt: checkpointed first, and held until it is sent.
                let worktree = host.worktrees.read().get(thread).map(|w| w.path.clone());
                let (_gate, said) = crate::checkpoints::before_prompt_in_data(
                    host.git.clone(),
                    worktree,
                    thread.as_str().to_string(),
                    note.clone().unwrap_or_default(),
                )
                .await;
                if let Some(said) = said {
                    crate::checkpoints::refused(&said);
                }
                let delivered = session
                    .send_input(note.clone().unwrap_or_default(), Vec::new())
                    .await;
                // A broken pipe can precede the adapter's reaper observation. Even
                // a successful write can finish after the process's observed exit.
                // Read through `Dispatch`, which a send now wraps its failures in, so the
                // disconnection underneath is still what decides.
                let cause = delivered.as_ref().err().map(|e| e.cause());
                let disconnected = matches!(
                    cause,
                    Some(agent_runtime::runtime::RuntimeError::SessionEnded)
                ) || matches!(cause, Some(agent_runtime::runtime::RuntimeError::Io(e)) if matches!(e.kind(), std::io::ErrorKind::BrokenPipe | std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::NotConnected));
                if disconnected || !session_can_continue(session.as_ref()) {
                    let delivery_note = delivered
                        .as_ref()
                        .err()
                        .map(ToString::to_string)
                        .unwrap_or_else(|| "The session ended during delivery".into());
                    // Observe termination, and a container's removal, before releasing the
                    // claim that prevents a second agent from sharing this Task's work.
                    stop_confirmed(&host, &session, &task.id, thread).await.map_err(|stop| CommandError::new("verdict_stop", format!("Send back is recorded, but {delivery_note} and the Thread could not be confirmed stopped: {stop}. Its launch claim is kept.")))?;
                    let board = host.board.clone();
                    let expected = decided.clone();
                    let recovered = blocking(move || {
                        board
                            .recover_ended_return(&expected, tervin_core::now())
                            .map_err(|e| CommandError::new("verdict_recovery", e))
                    })
                    .await?;
                    remove_verdict_thread(&host, &task, &session);
                    return Ok(recovered);
                }
                if let Err(error) = delivered {
                    return Err(CommandError::new("verdict_prompt", format!("Send back is recorded and the Task is in progress, but the Thread did not accept the note as its next prompt: {error}. Open the Thread to send it explicitly; do not repeat the verdict.")));
                }
            }
            // Each stopped before the decision; a Send back without a live Thread delivers
            // nothing.
            Verdict::SendBack | Verdict::Reject | Verdict::Approve => {}
        }
    }
    // Last, so a note that was to be delivered was.
    released.map(|()| decided)
}

/// The registered Threads whose agent was started for `task`, whichever Thread the Task names.
fn started_for(
    threads: &parking_lot::RwLock<HashMap<ThreadId, crate::state::ThreadRuntime>>,
    task: &TaskId,
) -> Vec<(ThreadId, Arc<dyn agent_runtime::runtime::AgentSession>)> {
    let threads = threads.read();
    let on =
        |t: &crate::state::ThreadRuntime| t.task_hold.as_ref().is_some_and(|h| h.task == *task);
    let mine = threads.iter().filter(|(_, runtime)| on(runtime));
    mine.map(|(id, runtime)| (id.clone(), runtime.session.clone()))
        .collect()
}

/// Refuse to start a session of `task` beside an agent already started for it, once each whose
/// stream closed was seen to end. `own` are the session's Threads, so that another lane of an
/// open arena, which is beside it by design, is told from the session's own. The caller holds
/// `AppState::verdicts`.
pub(crate) async fn refuse_beside(state: &AppState, task: &TaskId, own: &[ThreadId]) -> Result<()> {
    if state.unseen.lock().iter().any(|hold| hold.task == *task) {
        return Err(CommandError::new(PROCESS_UNCONFIRMED, UNSEEN));
    }
    let arena = state
        .work
        .arena(task)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .filter(|arena| arena.closed_at.is_none());
    for (id, session) in started_for(&state.threads, task) {
        let went_on = state
            .store
            .get_thread(&id)?
            .and_then(|t| t.launch?.continues);
        let first = went_on.as_ref().unwrap_or(&id);
        let lane = |a: &tervin_work::Arena| a.lanes.iter().any(|l| l.thread_id == *first);
        if !own.contains(first) && arena.as_ref().is_some_and(lane) {
            continue;
        }
        if session_can_continue(session.as_ref()) {
            return Err(CommandError::new("resume_task_busy", ANOTHER_RUNS));
        }
        stop_before_retirement(verdict_host(state), &id).await?;
    }
    Ok(())
}

const ANOTHER_RUNS: &str =
    "Another Thread is still running on this Task. Stop it or wait for it to end.";

/// A continued session whose process was not seen to end, for as long as this Tervin runs.
const UNSEEN: &str = "An agent started on this Task could not be confirmed ended, so no other is \
     started on it. Once you have seen that it ended, quit Tervin and open it again.";

/// A Task's Thread and the id of its runtime, where one is registered.
fn live_thread(host: &VerdictHost<'_>, task: &Task) -> Option<LiveThread> {
    host.threads
        .read()
        .get(task.thread_id.as_ref()?)
        .map(|runtime| (runtime.session.clone(), runtime.runtime_id.clone()))
}

type LiveThread = (Arc<dyn agent_runtime::runtime::AgentSession>, String);

/// Stop a Task's Thread before its claim is released, or refuse.
async fn stop_task_thread(
    host: &VerdictHost<'_>,
    task: &Task,
    live: Option<&LiveThread>,
) -> Result<()> {
    if let (Some((session, _)), Some(thread)) = (live, &task.thread_id) {
        // Stopped with its cleanup confirmed, so its record, if a container launch
        // left one, goes before the check below reads the records.
        stop_confirmed(host, session, &task.id, thread)
            .await
            .map_err(|e| {
                CommandError::new(
                    "verdict_stop",
                    format!("The Thread could not be confirmed stopped, so no verdict was recorded: {e}"),
                )
            })?;
        remove_verdict_thread(host, task, session);
    }
    // Its session can go on as a Thread the Task does not name (#844).
    for (thread, session) in started_for(host.threads, &task.id) {
        stop_confirmed(host, &session, &task.id, &thread)
            .await
            .map_err(|e| {
                CommandError::new(
                    "verdict_stop",
                    format!("Another Thread of this Task could not be confirmed stopped, so no verdict was recorded: {e}"),
                )
            })?;
        host.threads.write().remove(&thread);
    }
    // A check reads the same checkout under a Thread the Task does not name.
    crate::lane_findings::stop_checks(host.threads, &task.id)
        .await
        .map_err(|e| {
            CommandError::new(
                "verdict_stop",
                format!("The Task's check could not be confirmed stopped, so no verdict was recorded: {e}"),
            )
        })
}

/// What Review showed of a Task's own work, which an Approve sends back (#853). Orbit's candidate
/// has [`orbit::Cut`] instead.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Shown {
    /// The Task has no checkout, so there is nothing to merge.
    Nothing,
    /// `base..head` is what a merge of the Task's `branch` takes, and `work` names what no commit
    /// in its checkout at `path` holds ([`git_service::GitService::work_id`]).
    Checkout {
        path: String,
        branch: String,
        base: String,
        head: String,
        /// The project's branch a squash lands on, where the merge is made here.
        into: Option<String>,
        /// The branch on origin an open pull request merges into, where GitHub makes it. The two
        /// Approves do different things, so one is never taken as the other.
        pull_request: Option<String>,
        work: String,
    },
    /// GitHub has merged this pull request, so nothing is merged here.
    Merged { number: u32 },
}

/// [`Shown`] and the change it names, for Review to draw.
#[derive(Debug, Clone, Serialize)]
pub struct TaskChange {
    pub shown: Shown,
    /// What the Task's branch committed since `base`, over the whole repository: a squash takes
    /// what is outside the open project's directory too.
    pub files: Vec<git_service::FileDiff>,
    /// Its checkout is one Tervin did not cut, which Review reads and changes nothing in.
    pub outside: bool,
}

/// What an Approve of a Task's own work would merge, here or into `pull_request`, the branch an
/// open one is for. Reads git and writes nothing.
#[tauri::command]
pub async fn task_change(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    pull_request: Option<String>,
) -> Result<TaskChange> {
    let (board, git, root) = (state.work.clone(), state.git.clone(), state.project_root());
    let threads = state.thread_worktrees();
    blocking(move || {
        let id = TaskId::from_external(task_id);
        change_of(&git, &board, &root, &threads, &id, pull_request.as_deref())
    })
    .await
}

/// All of [`task_change`] but the state lookup, with the confinement a test has to reach.
pub fn change_of(
    git: &git_service::GitService,
    board: &Board,
    root: &Path,
    threads: &[crate::state::ThreadWorktree],
    id: &TaskId,
    pull_request: Option<&str>,
) -> Result<TaskChange> {
    let task = task_row(board, &project_key(root), id)?;
    let mut outside = false;
    if let Some(path) = &task.worktree {
        crate::commands::review_read_root(git, board, Some(path.clone()), root, threads)?;
        outside = crate::commands::review_root(Some(path.clone()), root, threads).is_err();
    }
    Ok(TaskChange {
        outside,
        ..read_change(git, root, &task, pull_request)?
    })
}

/// The body of [`task_change`], for a checkout Review may read.
pub fn read_change(
    git: &git_service::GitService,
    root: &Path,
    task: &Task,
    pull_request: Option<&str>,
) -> Result<TaskChange> {
    let shown = shown_now(git, root, task, pull_request)?;
    let files = match &shown {
        Shown::Checkout { base, head, .. } => {
            let range = git_service::DiffMode::Range {
                base: base.clone(),
                candidate: head.clone(),
            };
            git.diff(&project_repo(git, root)?, range, "")
                .map_err(|e| CommandError::new("git", e))?
        }
        _ => Vec::new(),
    };
    Ok(TaskChange {
        shown,
        files,
        outside: false,
    })
}

/// What Review would show of `task`'s own work now. With `pull_request` it is compared with that
/// branch on origin, as this clone last saw it: the project may be on another, or ahead of it with
/// commits GitHub would merge too.
pub fn shown_now(
    git: &git_service::GitService,
    root: &Path,
    task: &Task,
    pull_request: Option<&str>,
) -> Result<Shown> {
    let Some((recorded, branch)) = own_checkout(task)? else {
        return Ok(Shown::Nothing);
    };
    let unread = |e: git_service::GitError| CommandError::new("git", e);
    let repo = project_repo(git, root)?;
    let (path, _, head) = task_checkout(git, &repo, recorded, branch)?;
    let (target, into) = match pull_request {
        None => ("HEAD".into(), git.status(&repo).map_err(unread)?.branch),
        Some(base) => {
            let seen = git.resolve_commit(&repo, &format!("refs/remotes/origin/{base}"));
            let target = seen.map_err(|_| CommandError::new(
                "verdict_base",
                format!("This clone has not seen {base} on origin, which the pull request merges into. Run git fetch origin, then refresh Review."),
            ))?;
            (target, None)
        }
    };
    Ok(Shown::Checkout {
        path: recorded.into(),
        branch: branch.into(),
        base: git.merge_base(&repo, &target, &head).map_err(unread)?,
        head,
        into,
        pull_request: pull_request.map(str::to_owned),
        work: git.work_id(&path).map_err(unread)?,
    })
}

/// Refuse an Approve of a Task's own work that is no longer what Review showed, or that does not
/// say what that was. Asked before anything is stopped, and again once it has been.
fn still_shown(
    git: &git_service::GitService,
    root: &Path,
    task: &Task,
    shown: Option<&Shown>,
) -> Result<()> {
    let Some(shown) = shown else {
        return Err(CommandError::new(
            "verdict_unseen",
            "This Approve does not say what Review showed, so nothing was merged. Refresh Review and read it again.",
        ));
    };
    let pull_request = match shown {
        Shown::Checkout { pull_request, .. } => pull_request.as_deref(),
        _ => None,
    };
    let now = shown_now(git, root, task, pull_request)?;
    if *shown == now {
        return Ok(());
    }
    let short = |commit: &str| commit.chars().take(8).collect::<String>();
    let on = |branch: &Option<String>| branch.clone().unwrap_or_else(|| "no branch".into());
    let moved = match (shown, &now) {
        (
            Shown::Checkout {
                path,
                branch,
                head,
                into,
                work,
                ..
            },
            Shown::Checkout {
                path: path_now,
                branch: branch_now,
                head: head_now,
                into: into_now,
                work: work_now,
                ..
            },
        ) => {
            if (path, branch) != (path_now, branch_now) {
                "The Task has another checkout than the one Review showed".into()
            } else if head != head_now {
                format!(
                    "The Task's branch has moved from {} to {} since Review was read",
                    short(head),
                    short(head_now)
                )
            } else if into != into_now {
                format!(
                    "The project's checkout has moved from {} to {} since Review was read",
                    on(into),
                    on(into_now)
                )
            } else if work != work_now {
                "The uncommitted changes in the Task's checkout have changed since Review was read"
                    .into()
            } else {
                "The commit the Task's branch is compared with has moved since Review was read"
                    .into()
            }
        }
        (Shown::Merged { number }, _) => {
            format!("Pull request #{number} is not recorded as merged")
        }
        (_, Shown::Nothing) => "The Task no longer has the checkout Review showed".into(),
        _ => "The Task has a checkout that Review did not show".into(),
    };
    Err(CommandError::new(
        "verdict_moved",
        format!("{moved}. Nothing was merged. Refresh Review and read it again."),
    ))
}

/// What an Approve finds on GitHub, as of the last read of it.
enum OnGithub {
    /// Open, and this recorded the commit.
    Open,
    /// Merged, so there is nothing to squash.
    Merged,
    No,
}

/// Which Approve this is, or why it is not the one Review drew.
fn route(
    board: &Board,
    git: &git_service::GitService,
    root: &Path,
    task: &Task,
    head: Option<&str>,
    shown: Option<&Shown>,
) -> Result<OnGithub> {
    let pr = board
        .pull_request(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let refused = |why: String| {
        Err(CommandError::new(
            "pull_request_moved",
            format!("{why} Refresh Review and read it again."),
        ))
    };
    let state = pr.as_ref().map(|pr| pr.state);
    let is_open = state == Some(PullRequestState::Open);
    match (&pr, shown) {
        (Some(pr), Some(Shown::Merged { number })) if state == Some(PullRequestState::Merged) => {
            if pr.number != *number {
                return refused(format!(
                    "Review showed pull request #{number}, and this Task's is #{}.",
                    pr.number
                ));
            }
        }
        (Some(pr), Some(_)) if state == Some(PullRequestState::Merged) => {
            return refused(format!(
                "GitHub has merged pull request #{}, which Review did not show.",
                pr.number
            ))
        }
        (_, Some(Shown::Checkout { pull_request, .. })) if pull_request.is_some() != is_open => {
            return refused(if is_open {
                "This Task has an open pull request that Review did not show.".into()
            } else {
                "The pull request is no longer open.".into()
            })
        }
        // The commit a pull request's or an arena's Approve names is the one that was drawn.
        (_, Some(Shown::Checkout { head: drawn, .. }))
            if head.is_some_and(|named| named != drawn) =>
        {
            return refused("This Approve names another commit than the one Review showed.".into())
        }
        _ => still_shown(git, root, task, shown)?,
    }
    match (state, head) {
        (Some(PullRequestState::Open), None) => refused(
            "This Task has an open pull request, so an Approve names the commit it is of.".into(),
        ),
        (Some(PullRequestState::Open), Some(_)) => Ok(OnGithub::Open),
        // An arena's Approve names the commit too: the lane was compared with others at it.
        (Some(PullRequestState::Closed) | None, head)
            if arena::open_arena(board, &task.id)?.is_some() =>
        {
            match head {
                Some(_) => Ok(OnGithub::No),
                None => refused("An arena's Approve names the commit it is of.".into()),
            }
        }
        (_, Some(_)) => refused("The pull request is no longer open.".into()),
        (Some(PullRequestState::Merged), None) => Ok(OnGithub::Merged),
        (Some(PullRequestState::Closed) | None, None) => Ok(OnGithub::No),
    }
}

async fn approve_commit(
    host: &VerdictHost<'_>,
    task: &Task,
    head: Option<&str>,
    note: Option<&str>,
    shown: Option<&Shown>,
) -> Result<OnGithub> {
    let (board, git, root) = (host.board.clone(), host.git.clone(), host.root.clone());
    let (task, head, note, shown) = (
        task.clone(),
        head.map(str::to_owned),
        note.map(str::to_owned),
        shown.cloned(),
    );
    blocking(move || {
        let found = route(&board, &git, &root, &task, head.as_deref(), shown.as_ref())?;
        if matches!(found, OnGithub::Open) {
            board
                .record_verdict(&tervin_work::VerdictRecord {
                    id: tervin_work::mint_id("vd"),
                    task_id: task.id.clone(),
                    verdict: Verdict::Approve,
                    note,
                    head,
                    base: match shown {
                        Some(Shown::Checkout { pull_request, .. }) => pull_request,
                        _ => None,
                    },
                    actor: MoveActor::Person,
                    created_at: tervin_core::now(),
                })
                .map_err(|e| CommandError::new("verdict_failed", e))?;
        }
        Ok(found)
    })
    .await
}

fn remove_verdict_thread(
    host: &VerdictHost<'_>,
    task: &Task,
    session: &Arc<dyn agent_runtime::runtime::AgentSession>,
) {
    if let Some(id) = &task.thread_id {
        let mut threads = host.threads.write();
        if threads
            .get(id)
            .is_some_and(|runtime| Arc::ptr_eq(&runtime.session, session))
        {
            threads.remove(id);
        }
    }
}

/// The Stop Thread body, shared with lifecycle tests. The command serializes this
/// with verdicts through the same mutex before it retires any checkout.
pub async fn stop_before_retirement(host: VerdictHost<'_>, id: &ThreadId) -> Result<()> {
    let session = host
        .threads
        .read()
        .get(id)
        .map(|runtime| runtime.session.clone());
    if let Some(session) = session {
        let board = host.board.clone();
        let thread = id.clone();
        let path = host.worktrees.read().get(id).map(|w| w.path.clone());
        let owner = blocking(move || {
            let lane = board
                .arena_lane_of(Some(&thread), path.as_deref())
                .map_err(|e| CommandError::new("board_unreadable", e))?;
            let tasks = board
                .tasks(&TaskFilter {
                    include_archived: true,
                    ..Default::default()
                })
                .map_err(|e| CommandError::new("board_unreadable", e))?;
            Ok(tasks
                .into_iter()
                .find(|task| {
                    task.thread_id.as_ref() == Some(&thread)
                        || path.as_ref().is_some_and(|path| {
                            task.worktree.as_deref().map(Path::new) == Some(path.as_path())
                        })
                })
                .map(|task| task.id)
                .or(lane.map(|(task, _)| task)))
        })
        .await?;
        // One the Task does not name, as a session continued as a new Thread is not (#844).
        let owner = owner.or_else(|| {
            let threads = host.threads.read();
            Some(threads.get(id)?.task_hold.as_ref()?.task.clone())
        });
        // A stopped Task Thread becomes eligible for a later approval. Removing its
        // registration before it exits would let that approval race its final writes.
        if let Some(task) = owner {
            stop_confirmed(&host, &session, &task, id).await.map_err(|e| CommandError::new("thread_stop", format!("The Task's Thread could not be confirmed stopped; its registration and worktree are kept: {e}")))?;
        } else {
            // A checkout no Task owns goes as soon as this returns, so its agent's last writes
            // must be over. A runtime with no process to wait for has none.
            let own = host.worktrees.read().contains_key(id);
            let waited = match own {
                true => session.shutdown_and_wait().await,
                false => session.shutdown().await,
            };
            match waited {
                Err(agent_runtime::runtime::RuntimeError::Unsupported { .. }) => {
                    session.shutdown().await.map_err(|e| CommandError::new("thread_stop", e))?
                }
                Err(e) if own => return Err(CommandError::new("thread_stop", format!("The Thread could not be confirmed stopped; its registration and worktree are kept: {e}"))),
                Err(e) => return Err(CommandError::new("thread_stop", e)),
                Ok(()) => {}
            }
        }
        let mut threads = host.threads.write();
        if threads
            .get(id)
            .is_some_and(|runtime| Arc::ptr_eq(&runtime.session, &session))
        {
            threads.remove(id);
        }
    }
    Ok(())
}

struct VerdictMerge {
    repo: PathBuf,
    /// Absent where the branch was cut for this merge and has no checkout.
    path: Option<PathBuf>,
    branch: String,
    source_tip: String,
}

/// The checkout and branch the Task records, or `None` where it was never given one.
fn own_checkout(task: &Task) -> Result<Option<(&str, &str)>> {
    match (&task.worktree, &task.branch, &task.thread_id) {
        (Some(path), Some(branch), _) => Ok(Some((path, branch))),
        (None, None, None) => Ok(None),
        _ => Err(CommandError::new("verdict_checkout", "This Task has incomplete checkout metadata. Reconcile its worktree and branch before approving.")),
    }
}

fn project_repo(git: &git_service::GitService, root: &Path) -> Result<PathBuf> {
    git.repo_root(root).ok_or_else(|| {
        CommandError::new(
            "verdict_checkout",
            "The Task's project is no longer a Git repository.",
        )
    })
}

fn squash_for_verdict(
    git: &git_service::GitService,
    root: &Path,
    task: &Task,
    cut: Option<&orbit::Cut>,
    spec_slug: Option<&str>,
    runtime_id: &str,
    shown: Option<&Shown>,
) -> Result<Option<VerdictMerge>> {
    let own = match cut {
        Some(_) => None,
        None => match own_checkout(task)? {
            None => return Ok(None),
            own => own,
        },
    };
    let repo = project_repo(git, root)?;
    let source = match own {
        Some((path, branch)) => Some(task_checkout(git, &repo, path, branch)?),
        None => None,
    };
    // Compared once more with what is handed to git, which the last look was a moment before.
    if let (Some((_, _, tip)), Some(Shown::Checkout { head, .. })) = (&source, shown) {
        if head != tip {
            return Err(CommandError::new(
                "verdict_checkout",
                "The branch has moved since it was shown, so nothing was merged. Refresh Review and read it again.",
            ));
        }
    }
    let target = destination(git, &repo)?;
    // Stopping a Thread and asking Unknot take time, and a checkout can be switched in it.
    lands_where_shown(&target, cut, shown)?;
    if cut.is_some_and(|c| !orbit::meets_at_base(git, &repo, &c.base, &c.candidate)) {
        return Err(CommandError::new("verdict_destination", "The project's checkout has moved since Review was read. Nothing was merged. Refresh Review and read it again."));
    }
    let merged = match (source, cut) {
        (Some((path, branch, source_tip)), _) => VerdictMerge {
            repo,
            path: Some(path),
            branch,
            source_tip,
        },
        (None, Some(cut)) => {
            // Git refuses a name that is taken, so what is deleted later is this branch.
            git.create_branch(&repo, &cut.branch, &cut.candidate)
                .map_err(|e| CommandError::new("verdict_merge", format!("Branch {} could not be cut at Orbit's candidate: {e}. Nothing was merged.", cut.branch)))?;
            VerdictMerge {
                repo,
                path: None,
                branch: cut.branch.clone(),
                source_tip: cut.candidate.clone(),
            }
        }
        (None, None) => return Ok(None),
    };
    if let Err(e) = git.merge_squash(
        &merged.repo,
        &merged.source_tip,
        &git_service::SquashMessage {
            task_key: &task.key,
            task_title: &task.title,
            spec_slug,
            runtime_id,
        },
    ) {
        // The candidate is Orbit's to keep, so a branch cut for a merge that did not land goes.
        if merged.path.is_none() {
            let gone = branch_unmoved(git, &merged).and_then(|()| {
                git.delete_branch_force(&merged.repo, &merged.branch)
                    .map_err(|e| e.to_string())
            });
            if let Err(e) = gone {
                tracing::warn!("Branch {} was left behind: {e}", merged.branch);
            }
        }
        if let Some(why) = hook_changed(&e, cut.is_some()) {
            return Err(CommandError::new("verdict_merge", why));
        }
        return Err(CommandError::new("verdict_merge", format!("The squash did not complete: {e}. Git's conflict or staged result is kept for repair; the verdict is not recorded.")));
    }
    Ok(Some(merged))
}

/// What a person reads where a hook of the project changed the files of a merge (#825).
fn hook_changed(e: &git_service::GitError, candidate: bool) -> Option<String> {
    let git_service::GitError::HookChanged {
        files,
        commit,
        restored,
    } = e
    else {
        return None;
    };
    let then = match candidate {
        // Its checkout is Tervin's, and what is approved is the commit Orbit made.
        true => {
            "Send it back with a note that names them, so that Orbit's next candidate holds them."
        }
        false => "Run the hook on the Task's branch, commit what it changes, and approve it again.",
    };
    let left = match restored {
        true => "",
        false => " The files on disk could not be put back, and are as the hook left them.",
    };
    Some(format!(
        "A commit hook changed {files}, which is not what Review showed. Nothing was merged. {then}{left} What the hook wrote is in commit {commit}."
    ))
}

/// Refuse a merge into another branch than the one Review named.
fn lands_where_shown(target: &str, cut: Option<&orbit::Cut>, shown: Option<&Shown>) -> Result<()> {
    let named = match (cut, shown) {
        (Some(cut), _) => Some(cut.into.as_str()),
        (None, Some(Shown::Checkout { into, .. })) => into.as_deref(),
        _ => None,
    };
    if named == Some(target) {
        return Ok(());
    }
    Err(CommandError::new(
        "verdict_destination",
        format!(
            "Review named {}, and the project's checkout is on {target}. Nothing was merged. Refresh Review and read it again.",
            named.unwrap_or("no branch")
        ),
    ))
}

/// The branch a squash lands on, where the project's checkout is ready to take one.
fn destination(git: &git_service::GitService, repo: &Path) -> Result<String> {
    if git
        .replaces_commits(repo)
        .map_err(|e| CommandError::new("git", e))?
    {
        return Err(CommandError::new("verdict_destination", "This repository replaces or grafts commits, so what git merges can differ from what Review showed. Remove the replacements, or merge it in a terminal."));
    }
    let status = git.status(repo).map_err(|e| CommandError::new("git", e))?;
    status
        .branch
        .filter(|_| {
            !status.detached && status.files.is_empty() && status.operation_in_progress.is_none()
        })
        .ok_or_else(|| CommandError::new("verdict_destination", "The project's current checkout must be on a branch, clean, and outside a Git operation before a squash. Commit or set aside its changes, then refresh Review."))
}

/// The Task's own worktree as Git lists it: its path, its branch and the commit it is at.
fn task_checkout(
    git: &git_service::GitService,
    repo: &Path,
    path: &str,
    branch: &str,
) -> Result<(PathBuf, String, String)> {
    let path = Path::new(path)
        .canonicalize()
        .map_err(|e| CommandError::new("verdict_checkout", e))?;
    let checkout = git.worktrees(repo).map_err(|e| CommandError::new("git", e))?.into_iter()
        .find(|w| Path::new(&w.path) == path && w.branch.as_deref() == Some(branch) && !w.is_current && !w.locked && !w.unborn)
        .ok_or_else(|| CommandError::new("verdict_checkout", "Git does not list the Task's exact worktree and branch as a removable checkout. Nothing was merged."))?;
    if path == repo {
        return Err(CommandError::new("verdict_checkout", "The Task names the project checkout rather than an isolated worktree. Nothing was merged."));
    }
    let tip = checkout.head_sha.ok_or_else(|| {
        CommandError::new(
            "verdict_checkout",
            "The Task's branch has no commit to merge.",
        )
    })?;
    Ok((path, branch.into(), tip))
}

/// The one way a Thread's worktree is removed: the quarantine check, then
/// `git worktree remove` without `--force`. Callers delete the branch afterwards, if
/// they do.
pub(crate) fn remove_thread_worktree(
    git: &git_service::GitService,
    repo: &Path,
    path: &Path,
    records: &Path,
) -> std::result::Result<(), String> {
    // A checkout a container may still be writing is never retired (008, A1 part 7).
    crate::containers::worktree_quarantine(records, path)?;
    // Nor one an agent that is kept running may still be writing (#911).
    let thread = path.file_name().and_then(|n| n.to_str());
    if let Some(why) = thread.and_then(|t| crate::holds::holding(&ThreadId::from_external(t))) {
        return Err(why);
    }
    git.remove_worktree(repo, path, false)
        .map_err(|e| e.to_string())?;
    // The directory is named by its Thread, by `place_thread` and by a Task's launch alike.
    if let Some(thread) = path.file_name().and_then(|n| n.to_str()) {
        crate::checkpoints::forget(&tervin_core::paths::data_dir(), thread);
    }
    Ok(())
}

fn branch_unmoved(
    git: &git_service::GitService,
    merged: &VerdictMerge,
) -> std::result::Result<(), String> {
    let tip = git
        .resolve_commit(&merged.repo, &format!("refs/heads/{}", merged.branch))
        .map_err(|e| e.to_string())?;
    if tip != merged.source_tip {
        return Err(format!(
            "Branch {} advanced after the squash and has been kept.",
            merged.branch
        ));
    }
    Ok(())
}

fn cleanup_approved(
    git: &git_service::GitService,
    merged: &VerdictMerge,
    records: &Path,
) -> std::result::Result<(), String> {
    branch_unmoved(git, merged)?;
    // Non-force removal is the defence for an agent's uncommitted work. A successful
    // squash proves nothing about edits made after its source commit.
    if let Some(path) = &merged.path {
        remove_thread_worktree(git, &merged.repo, path, records).map_err(|e| {
            format!(
                "Worktree {} and branch {} were kept: {e}",
                path.display(),
                merged.branch
            )
        })?;
        branch_unmoved(git, merged)?;
    }
    git.delete_branch_force(&merged.repo, &merged.branch)
        .map_err(|e| e.to_string())
}

fn forget_removed_checkout(host: &VerdictHost<'_>, task: &Task) {
    if let (Some(thread), Some(path)) = (&task.thread_id, &task.worktree) {
        let mut worktrees = host.worktrees.write();
        if worktrees
            .get(thread)
            .is_some_and(|w| w.path == Path::new(path) && matches!(w.path.try_exists(), Ok(false)))
        {
            worktrees.remove(thread);
        }
    }
}

/// Stopping a Thread is not archiving its Task. Keep the checkout available for its
/// verdict even when Git would happily remove it because every edit was committed.
pub fn retire_unowned_worktree(
    board: &Board,
    git: &git_service::GitService,
    worktree: &crate::state::ThreadWorktree,
    thread: Option<&ThreadId>,
) -> Result<crate::commands::WorktreeOutcome> {
    let tasks = board
        .tasks(&TaskFilter {
            include_archived: true,
            ..Default::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let (archived, tasks): (Vec<_>, Vec<_>) = tasks
        .into_iter()
        .partition(|task| task.archived_at.is_some());
    let owns = |task: &&Task| {
        // A launched process can outlive a refused launch-completion write.
        // Its Thread claim then owns the checkout before its path is stored.
        thread.is_some_and(|id| task.thread_id.as_ref() == Some(id))
            || task.worktree.as_deref().map(Path::new) == Some(worktree.path.as_path())
    };
    if let Some(task) = tasks.iter().find(owns) {
        return Ok(crate::commands::WorktreeOutcome::Kept {
            path: worktree.path.display().to_string(), branch: worktree.branch.clone(),
            uncommitted: git.status(&worktree.path).ok().map(|s| s.files.len()),
            reason: format!("{} still owns this worktree. Its verdict or archive decides when it can be removed.", task.key),
        });
    }
    // Its arena can still give the Task back, to this branch and this checkout.
    let taken = board
        .arena_took_from(thread, &worktree.path)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    if let Some(task) = taken.and_then(|id| tasks.iter().find(|task| task.id == id)) {
        return Ok(crate::commands::WorktreeOutcome::Kept {
            path: worktree.path.display().to_string(), branch: worktree.branch.clone(),
            uncommitted: git.status(&worktree.path).ok().map(|s| s.files.len()),
            reason: format!("{} was handed from here to an arena that is still open. That arena's verdict or the Task's archive decides when it can be removed.", task.key),
        });
    }
    // Only while its Task is on the board: archiving retires a lane's checkout itself.
    let lane = board
        .arena_lane_of(thread, Some(&worktree.path))
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    if let Some((_, letter)) = lane
        .as_ref()
        .filter(|(id, _)| tasks.iter().any(|task| &task.id == id))
    {
        return Ok(crate::commands::WorktreeOutcome::Kept {
            path: worktree.path.display().to_string(), branch: worktree.branch.clone(),
            uncommitted: git.status(&worktree.path).ok().map(|s| s.files.len()),
            reason: format!("It is arena lane {}. Its Task's verdict or archive decides when it can be removed.", letter.to_uppercase()),
        });
    }
    // Another Tervin can have resumed an archived Task's Thread here before it was archived.
    let owner = archived.iter().find(owns).map(|task| &task.id);
    let _held = match owner.or(lane.as_ref().map(|(id, _)| id)) {
        None => None,
        Some(id) => match hold_task(board, id) {
            Ok(held) => Some(held),
            Err(e) => {
                return Ok(crate::commands::WorktreeOutcome::Kept {
                    path: worktree.path.display().to_string(),
                    branch: worktree.branch.clone(),
                    uncommitted: git.status(&worktree.path).ok().map(|s| s.files.len()),
                    reason: e.message,
                })
            }
        },
    };
    Ok(crate::commands::retire_worktree(git, worktree))
}

pub async fn archive_with_cleanup(host: VerdictHost<'_>, id: &TaskId) -> Result<TaskCard> {
    let _serial = host.serial.lock().await;
    let task = task_row(&host.board, &project_key(&host.root), id)?;
    if task.status == TaskStatus::InReview {
        return Err(CommandError::new(
            "verdict_pending",
            "A verdict is pending. Answer it in the Review verdict bar before archiving this Task.",
        ));
    }
    // Only where a checkout may go: any other archive leaves an agent all it had.
    let _held = if task.status == TaskStatus::Cancelled || host.board.arena(&task.id)?.is_some() {
        Some(hold_task(&host.board, &task.id)?)
    } else {
        None
    };
    let live = task
        .thread_id
        .as_ref()
        .is_some_and(|id| host.threads.read().contains_key(id));
    let board = host.board.clone();
    let git = host.git.clone();
    let root = host.root.clone();
    let expected = task.clone();
    let result = blocking(move || {
        let card = archive_task(&board, &project_key(&root), &expected.id)?;
        if expected.status == TaskStatus::Cancelled && !live {
            if let (Some(path), Some(branch)) = (&expected.worktree, &expected.branch) {
                let repo = git.repo_root(&root).ok_or_else(|| CommandError::new("archive_cleanup", "Task archived, but its project is no longer a Git repository. Its checkout is kept."))?;
                let listed = git.worktrees(&repo).map_err(|e| CommandError::new("archive_cleanup", e))?;
                if let Some(checkout) = listed.iter().find(|w| w.path == *path && w.branch.as_ref() == Some(branch) && !w.is_current) {
                    let worktree = crate::state::ThreadWorktree {path:PathBuf::from(&checkout.path), cwd:PathBuf::from(&checkout.path), repo, branch:branch.clone()};
                    if let crate::commands::WorktreeOutcome::Kept {reason, ..} = retire_unowned_worktree(&board, &git, &worktree, expected.thread_id.as_ref())? {
                        return Err(CommandError::new("archive_cleanup", format!("Task archived; its worktree and branch are kept: {reason}")));
                    }
                }
            }
        }
        Ok(card)
    }).await;
    forget_removed_checkout(&host, &task);
    let card = result?;
    arena::retire_on_archive(&host, &task).await?;
    Ok(card)
}

// ======================================================================= bodies
//
// Each command's body is `pub` and reachable without a webview, for the reason
// `plan_file_text` and `save_scrollback` are: a `#[tauri::command]` takes a `State`, a
// `State` exists only inside a webview call, and a rule only a command could reach is
// a rule no test can drive. Every refusal in this module is in one of these.

/// Where a project's spec files are, whether or not the directory exists.
///
/// The path alone. [`held_specs`] is what opens it.
fn specs_path(root: &Path) -> PathBuf {
    root.join(block_engine::workspace_dir::DIR_NAME)
        .join(SPECS_DIR)
}

/// The specs directory of the project keyed `project`, held open, for a route that reads.
///
/// A cloned repository can make `.tervin` or `.tervin/specs` a symlink to anywhere on
/// the disk, and a slug that cannot escape a directory buys nothing when the directory
/// is the escape. The resolved project root is opened, then `.tervin` and `specs` below
/// it each by descriptor with `O_NOFOLLOW`, and the last is held: every file a route then
/// reads is opened relative to it, so a name swapped for a link after this moves a name
/// and not the directory read from. It used to check each level by path and then use the
/// path, which is two looks at a name (#245).
///
/// `project` is the row's key, the root resolved once for the operation, so the directory
/// read is under the root the row was matched against rather than a second resolution.
///
/// `Ok(None)` for a directory that is simply not there, which is the ordinary case:
/// most repositories have no `.tervin/specs`, and a project with none has no Specs
/// rather than a failure. Nothing is made here. A save makes what it needs through
/// `commands::tervin_directory_inside_after`, below a directory it holds.
fn held_specs(project: &str) -> Result<Option<tervin_core::paths::CheckedDir>> {
    let base = Path::new(project);
    let dir = base
        .join(block_engine::workspace_dir::DIR_NAME)
        .join(SPECS_DIR);
    match tervin_core::paths::CheckedDir::open(base, &dir) {
        Ok(held) => Ok(Some(held)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(CommandError::new(
            "not_a_directory",
            format!(
                "{} could not be opened as a directory ({e}). Tervin will not follow a link \
                 out of the project to find a Spec, because a cloned repository chooses \
                 where that link points.",
                dir.display()
            ),
        )),
    }
}

/// One spec file, read once, under every bound this module has.
///
/// **Ruling R19: every read path is bounded, or none of them is.** The listing declined
/// to read an oversized file and named it instead, which is right, and the read path
/// then parsed the same file in full on selection with no check at all. So the check
/// lives here and every route goes through it: a link is not followed, a path that is
/// not a regular file is reported, a file past `MAX_MEMBER_BYTES` is named and not read,
/// and what comes back is exactly one snapshot.
///
/// One snapshot and not two, which is the other half. The editor's text and the parsed
/// sections are derived from the same bytes, so a file being edited cannot be shown as
/// one document and parsed as another, and an approval can be bound to the thing that
/// was displayed.
pub(crate) struct Snapshot {
    /// The bytes, where there were bytes this module was willing to read.
    pub(crate) text: Option<String>,
    /// Why there were not, in a sentence. `None` is "nothing went wrong".
    pub(crate) problem: Option<String>,
}

impl Snapshot {
    /// The digest of the text, or `None` where there is none to hash.
    fn hash(&self) -> Option<String> {
        self.text.as_deref().map(block_engine::run::spec_hash)
    }

    /// The file parsed, or the empty document where it could not be read.
    fn parsed(&self) -> block_engine::ParsedSpec {
        match &self.text {
            Some(text) => block_engine::spec_file::parse_str(text),
            None => block_engine::ParsedSpec {
                read_problem: self.problem.clone(),
                ..block_engine::ParsedSpec::default()
            },
        }
    }
}

/// Read `path`'s file from `dir`, where it lives, never by `path`: `path` is what the
/// sentences name. `dir` is `None` when there is no `.tervin/specs` at all.
pub(crate) fn read_snapshot(dir: Option<&tervin_core::paths::CheckedDir>, path: &Path) -> Snapshot {
    use std::io::Read;
    let refused = |problem: String| Snapshot {
        text: None,
        problem: Some(problem),
    };
    let not_a_file = || {
        refused(format!(
            "{} is not a regular file, so Tervin did not read it. A link here points \
             wherever the repository that carried it chose.",
            path.display()
        ))
    };
    let Some(dir) = dir else {
        return refused(std::io::Error::from_raw_os_error(libc::ENOENT).to_string());
    };
    // `O_NOFOLLOW` refuses a link at the name, and the descriptor is what every check below
    // asks, so they are about the file read and not about whatever has the name later.
    let file = match dir.open_file(path.file_name().unwrap_or_default()) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return refused(e.to_string()),
        Err(e) if e.raw_os_error() == Some(libc::ELOOP) => return not_a_file(),
        // `open_file` answers a link with a sentence of its own; asked by name, which is a
        // second look, and decides only which sentence this one says.
        Err(e) => {
            return if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
                not_a_file()
            } else {
                refused(e.to_string())
            }
        }
    };
    let meta = match file.metadata() {
        Ok(meta) => meta,
        Err(e) => return refused(e.to_string()),
    };
    if !meta.is_file() {
        return not_a_file();
    }
    if meta.len() > MAX_MEMBER_BYTES {
        return refused(format!(
            "This file is {} bytes, which is too large to read: the bound on anything \
             under .tervin/ is {MAX_MEMBER_BYTES} bytes per file.",
            meta.len()
        ));
    }
    #[cfg(test)]
    tests::spec_checkpoint(tests::SpecPoint::Checked);
    // One byte past the bound, so a file that grew after the `fstat` is told from one that
    // ends there, and is refused rather than read to whatever its end now is.
    let mut bytes = Vec::new();
    if let Err(e) = file.take(MAX_MEMBER_BYTES + 1).read_to_end(&mut bytes) {
        return refused(e.to_string());
    }
    if bytes.len() as u64 > MAX_MEMBER_BYTES {
        return refused(format!(
            "This file grew past {MAX_MEMBER_BYTES} bytes while it was being read, which \
             is the bound on anything under .tervin/, so it was not used."
        ));
    }
    match String::from_utf8(bytes) {
        Ok(text) => Snapshot {
            text: Some(text),
            problem: None,
        },
        Err(_) => refused("stream did not contain valid UTF-8".to_string()),
    }
}

/// The key a Spec's rows are scoped by, which is ruling R16.
///
/// Canonical where the directory is there to canonicalise, so two spellings of one
/// project are one key; the path as given otherwise, because a project whose directory
/// has gone still needs its Specs to be findable rather than to silently become a
/// second set. The path a summary *shows* is built from the root as the user named it,
/// which is what they would paste into an editor.
pub fn project_key(root: &Path) -> String {
    std::fs::canonicalize(root)
        .unwrap_or_else(|_| root.to_path_buf())
        .display()
        .to_string()
}

/// Write the Spec file an Unknot campaign becomes (spec 021 US4), `.tervin/specs/<CMP-id>.md`,
/// and hand back its row as the listing adopts it. It only creates: a file that is there is
/// refused, named, and nothing is written. Nothing is written under `.unknot/`.
pub fn write_campaign_spec(
    board: &Board,
    root: &Path,
    campaign: &crate::unknot::UnknotCampaign,
) -> Result<SpecSummary> {
    let text = crate::unknot::campaign_spec_text(campaign);
    {
        let _operation = spec_operation(board)?;
        let path = spec_file(root, &campaign.id)?;
        // A row the board still holds for this name, its file gone (another branch, a delete),
        // would be adopted with its review state and approval: a new document under an
        // approval nobody gave it.
        if board
            .spec_by_slug(&project_key(root), &campaign.id)
            .map_err(|e| CommandError::new("board_unreadable", e))?
            .is_some()
        {
            return Err(CommandError::new(
                "already_exists",
                format!(
                    "The board already holds a Spec at {}, so this campaign's Spec would take \
                     over its review. Nothing was written.",
                    path.display()
                ),
            ));
        }
        let target = crate::commands::tervin_directory_inside_after(
            root,
            &path,
            &path.display().to_string(),
            crate::commands::SPEC_SAVE,
            |_| {},
        )?;
        if std::fs::symlink_metadata(&target).is_ok() {
            return Err(CommandError::new(
                "already_exists",
                format!(
                    "{} is already on disk, so this campaign's Spec would replace it. Nothing \
                     was written.",
                    path.display()
                ),
            ));
        }
        crate::commands::write_beside(
            &target,
            &text,
            crate::commands::Expected::Absent,
            &|_, held| {
                crate::commands::is_directory_below(
                    root,
                    &[block_engine::workspace_dir::DIR_NAME, SPECS_DIR],
                    held,
                )
            },
        )?;
    }
    list_specs(board, root)?
        .into_iter()
        .find(|spec| spec.slug == campaign.id)
        .ok_or_else(|| {
            CommandError::new(
                "no_such_spec",
                format!(
                    "The Spec for {} was written and is not listed.",
                    campaign.id
                ),
            )
        })
}

/// Where a Spec's file is, for a slug that is allowed to name one.
///
/// Checked component by component rather than by canonicalising, for
/// `notebook_file`'s reason: a Spec saved for the first time names a file that does
/// not exist yet, and `confined_to_project` canonicalises and therefore needs one that
/// does. `..` is not a case to catch under this rule, because it starts with a dot.
fn spec_file(root: &Path, slug: &str) -> Result<PathBuf> {
    let refuse = |detail: &str| {
        Err(CommandError::new(
            "bad_spec_slug",
            format!(
                "{slug:?} is not the name of a spec file. {detail} A Spec lives at \
                 .tervin/specs/<slug>.md: letters, digits, dots, dashes and underscores."
            ),
        ))
    };

    if slug.is_empty() || slug.starts_with('.') {
        return refuse("It is empty or begins with a dot.");
    }
    if slug.len() > MAX_SLUG {
        return refuse("It is longer than a file name this reads.");
    }
    if !slug
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
    {
        return refuse("It has a character a file name may not have.");
    }

    Ok(specs_path(root).join(format!("{slug}.{SPEC_EXTENSION}")))
}

/// Every Spec in the project, each file joined to the board's row for it.
///
/// The listing is the authority on which Specs exist: a row whose file has gone is not
/// returned, because the file is the Spec and the row is the review state for one. The
/// row is not deleted either, for the same reason a Thread's worktree outlives its
/// Thread: a branch somebody has not checked out yet is not a Spec that never was.
///
/// One exception: a Spec a Grill's question is open on is listed whatever its file does. The
/// question stops every launch under it, so it is always somewhere a person can answer it.
pub fn list_specs(board: &Board, root: &Path) -> Result<Vec<SpecSummary>> {
    let _operation = spec_operation(board)?;
    let project = project_key(root);
    let now = tervin_core::now();
    let mut out = Vec::new();
    let dir = held_specs(&project)?;
    if let Some(dir) = &dir {
        list_spec_files(board, root, &project, dir, now, &mut out)?;
    }
    for spec in board
        .specs(&project)
        .map_err(|e| CommandError::new("board_unreadable", e))?
    {
        if out.iter().any(|listed| listed.id == spec.id)
            || board
                .open_grill_questions(&spec.id)
                .map_err(|e| CommandError::new("board_unreadable", e))?
                .is_empty()
        {
            continue;
        }
        let path = specs_path(root).join(format!("{}.{SPEC_EXTENSION}", spec.slug));
        let snapshot = read_snapshot(dir.as_ref(), &path);
        let parsed = snapshot.parsed();
        let questions = questions_of(board, &spec, &parsed, now, false)?;
        out.push(summarise(
            &spec, &parsed, &snapshot, &path, &questions, false,
        ));
    }
    Ok(out)
}

/// The Specs that are files under `dir`, adopted where the board has not seen them.
fn list_spec_files(
    board: &Board,
    root: &Path,
    project: &str,
    dir: &tervin_core::paths::CheckedDir,
    now: Timestamp,
    out: &mut Vec<SpecSummary>,
) -> Result<()> {
    // Named from the held directory, so a `.tervin/specs` swapped after it was opened
    // cannot put another directory's names in the listing.
    let names = dir.names().map_err(|e| {
        CommandError::new(
            "no_such_path",
            format!("{}: {e}", specs_path(root).display()),
        )
    })?;

    let mut found: Vec<(String, PathBuf)> = Vec::new();
    let mut truncated = false;
    for name in names {
        if found.len() >= MAX_MEMBERS {
            truncated = true;
            break;
        }
        let path = specs_path(root).join(name);
        if path.extension().and_then(|e| e.to_str()) != Some(SPEC_EXTENSION) {
            continue;
        }
        let Some(slug) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        // The same check the write route uses. A file whose name this module could not
        // hand back to `spec_file` is one no command could then act on, and listing it
        // would be offering a row every control on it refuses.
        if spec_file(root, slug).is_err() {
            continue;
        }
        // Whether it is a regular file is `read_snapshot`'s question now, not a second
        // answer here: a link is skipped by the listing and reported by the read, and
        // one rule with one wording is what stops those two disagreeing.
        found.push((slug.to_string(), path));
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));

    for (slug, path) in found {
        let snapshot = read_snapshot(Some(dir), &path);
        // A link is not listed at all, which is the one place the listing is narrower
        // than the read: a Spec drawn from outside the project would be this project
        // claiming somebody else's document, where selecting one is a reader asking
        // about a row that is already there.
        if snapshot
            .problem
            .as_deref()
            .is_some_and(|p| p.contains("not a regular file"))
        {
            continue;
        }
        let parsed = snapshot.parsed();
        let spec = board
            .adopt_spec(&adopt(project, &slug, &parsed, now))
            .map_err(|e| CommandError::new("board_unwritable", e))?;
        // The one field a listing keeps in step with the file, because it decides
        // nothing and is the input to the duplicate report. The status, the approval and
        // the approved digest are what somebody decided, and a listing does not touch
        // them: writing `Draft` over an approval is what made a copy of a spec file take
        // over the original's review state.
        let declared = parsed.frontmatter.id.clone();
        if declared != spec.declared_id {
            board
                .set_declared_id(&spec.id, declared.as_ref().map(SpecId::as_str))
                .map_err(|e| CommandError::new("board_unwritable", e))?;
        }
        let questions = questions_for(board, &spec, &parsed, now)?;
        out.push(summarise(
            &spec, &parsed, &snapshot, &path, &questions, truncated,
        ));
    }
    Ok(())
}

/// The row a file with no review state is adopted under.
///
/// The id is minted here and is never the one in the frontmatter, which is ruling R16:
/// that id is the file's claim about itself, so a file a stranger wrote would otherwise
/// name a row in this database, and a copy of a spec file keeping its frontmatter took
/// over the original's review state on the next listing.
fn adopt(project: &str, slug: &str, parsed: &block_engine::ParsedSpec, now: Timestamp) -> Spec {
    Spec {
        id: SpecId::new(),
        project_root: project.to_string(),
        slug: slug.to_string(),
        declared_id: parsed.frontmatter.id.clone(),
        // The slug where the file names no title, because a row drawn with no name at
        // all is a Spec the reader cannot tell from the one beside it.
        title: parsed
            .frontmatter
            .title
            .clone()
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| slug.to_string()),
        status: SpecStatus::Draft,
        repos: parsed.frontmatter.repos.clone(),
        execution_mode: parsed
            .frontmatter
            .execution_mode
            .unwrap_or(ExecutionMode::SingleAgent),
        skill_profile: parsed.frontmatter.skill_profile.clone(),
        spec_hash: None,
        created_at: now,
        updated_at: now,
        approved_at: None,
    }
}

/// A Spec's questions: the file's, with the board's answers written over them, then those a Grill
/// of one of its Tasks raised.
///
/// The file decides which questions exist, because the file is the Spec. The board
/// decides which are answered, because an answer is review state. A question in the
/// board whose text is no longer in the file is dropped from the view and left in the
/// database, which is the same rule the listing follows about a Spec whose file is
/// gone.
fn questions_for(
    board: &Board,
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    now: Timestamp,
) -> Result<Vec<SpecQuestionView>> {
    questions_of(board, spec, parsed, now, true)
}

/// [`questions_for`], and with `mint` false a read that writes nothing: a question the board
/// has no row for is drawn with its file's answer and no id, which is enough to count it.
fn questions_of(
    board: &Board,
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    now: Timestamp,
    mint: bool,
) -> Result<Vec<SpecQuestionView>> {
    let stored = board
        .questions(&spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let decided = board
        .decisions_for_spec(&spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let (raised, stored): (Vec<_>, Vec<_>) = stored
        .into_iter()
        .partition(|row| row.source == DecisionSource::Orbit);
    let mut out = Vec::with_capacity(parsed.questions.len() + raised.len());
    for question in &parsed.questions {
        let row = match stored.iter().find(|row| row.text == question.text) {
            Some(row) => row.clone(),
            None if !mint => SpecQuestion {
                id: String::new(),
                spec_id: spec.id.clone(),
                text: question.text.clone(),
                resolution: None,
                created_at: now,
                resolved_at: None,
                source: DecisionSource::TervinSpec,
                detail: None,
                task_id: None,
            },
            None => {
                // A question the board has never seen gets a row now, so
                // `question_resolve` has an id to name. Minted here for the same
                // reason the Spec's row is: the alternative is a question the surface
                // can draw and no command can act on.
                let row = SpecQuestion {
                    id: tervin_work::mint_id("specq"),
                    spec_id: spec.id.clone(),
                    text: question.text.clone(),
                    resolution: question.resolution.clone(),
                    created_at: now,
                    resolved_at: question.resolution.as_ref().map(|_| now),
                    source: DecisionSource::TervinSpec,
                    detail: None,
                    task_id: None,
                };
                board
                    .save_question(&row)
                    .map_err(|e| CommandError::new("board_unwritable", e))?;
                row
            }
        };
        let decision = (!row.id.is_empty())
            .then(|| {
                decided
                    .iter()
                    .find(|d| d.source == DecisionSource::TervinSpec && d.question_ref == row.id)
            })
            .flatten();
        out.push(SpecQuestionView {
            // A person's decision first, then the board's older answer, then the file's
            // own `resolution:` line. A question answered in the document is answered; a
            // question answered here is not written back into somebody's committed file.
            // A blank answer is none: a parser before #251 stored `resolution:` with
            // nothing after it as "", and those rows are still in boards.
            resolution: decision
                .map(|d| d.answer.clone())
                .or_else(|| row.resolution.clone())
                .filter(|answer| !answer.trim().is_empty())
                .or_else(|| {
                    question
                        .resolution
                        .clone()
                        .filter(|answer| !answer.trim().is_empty())
                }),
            resolved_at: decision.map(|d| d.created_at).or(row.resolved_at),
            source: DecisionSource::TervinSpec,
            decision: decision.map(DecisionView::from),
            id: row.id,
            text: question.text.clone(),
            asked: None,
        });
    }
    // After the file's, which `differing_answers` pairs with the file by position.
    for row in raised {
        let decision = decided
            .iter()
            .find(|d| d.source == DecisionSource::Orbit && d.question_ref == row.id);
        let task = match &row.task_id {
            Some(task) => board
                .task(task)
                .map_err(|e| CommandError::new("board_unreadable", e))?,
            None => None,
        };
        out.push(SpecQuestionView {
            resolution: decision.map(|d| d.answer.clone()),
            resolved_at: decision.map(|d| d.created_at),
            source: DecisionSource::Orbit,
            decision: decision.map(DecisionView::from),
            asked: Some(GrillAsk {
                task_key: task.map(|task| task.key),
                question: grill_detail(&row),
            }),
            id: row.id,
            text: row.text,
        });
    }
    Ok(out)
}

/// A Grill question as its agent asked it, where its row still reads as one.
fn grill_detail(row: &SpecQuestion) -> Option<orbit::InquisitorQuestion> {
    serde_json::from_str(row.detail.as_deref()?).ok()
}

/// The answers the board holds to a question in this file that no row drawn shows.
///
/// A file that held one text twice was minted a row for each, and every later read joins both
/// to the first (#250), so an answer given to the second is stored and drawn nowhere. It is
/// said rather than drawn as the question's answer: nobody gave it to the bullet that is left.
fn undrawn_answers(
    board: &Board,
    spec: &Spec,
    questions: &[SpecQuestionView],
) -> Result<Vec<Finding>> {
    let stored = board
        .questions(&spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok(stored
        .into_iter()
        .filter_map(|row| {
            let answer = row.resolution.filter(|answer| !answer.trim().is_empty())?;
            let mut asked = questions
                .iter()
                .filter(|q| q.source == row.source && q.text == row.text)
                .peekable();
            asked.peek()?;
            let drawn = asked.any(|q| q.id == row.id || q.resolution.as_ref() == Some(&answer));
            (!drawn).then(|| Finding {
                kind: "question".to_string(),
                message: format!(
                    "Tervin also holds this answer to “{}”, which no question here shows: {answer}",
                    row.text
                ),
                blocks_approval: false,
            })
        })
        .collect())
}

/// Each question the file's own `resolution:` line answers otherwise than the answer drawn.
///
/// The board's answer is drawn over the file's, so a line written or edited after it would
/// otherwise say nothing anywhere but in the document (#451).
fn differing_answers(
    parsed: &block_engine::ParsedSpec,
    questions: &[SpecQuestionView],
) -> Vec<Finding> {
    parsed
        .questions
        .iter()
        .zip(questions)
        .filter_map(|(asked, drawn)| {
            let file = asked.resolution.as_deref()?.trim();
            let board = drawn.resolution.as_deref()?.trim();
            (file != board).then(|| Finding {
                kind: "question".to_string(),
                message: format!(
                    "Tervin reads the file's answer to “{}” as: {file}. It holds another, and \
                     shows that one: {board}",
                    asked.text
                ),
                blocks_approval: false,
            })
        })
        .collect()
}

/// Each question the file holds more than once, by the text [`questions_for`] joins it to its
/// row with, in the order the file repeats them.
fn doubled_questions(parsed: &block_engine::ParsedSpec) -> Vec<&str> {
    let mut seen = HashSet::new();
    let mut doubled = Vec::new();
    for question in &parsed.questions {
        let text = question.text.as_str();
        if !seen.insert(text) && !doubled.contains(&text) {
            doubled.push(text);
        }
    }
    doubled
}

/// The row of the list, from the row, the snapshot and the file's own path.
fn summarise(
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    snapshot: &Snapshot,
    path: &Path,
    questions: &[SpecQuestionView],
    listing_truncated: bool,
) -> SpecSummary {
    // The file first for everything the file decides. The row's copy of the title and
    // the frontmatter is written when the Spec is adopted and when it is saved, and a
    // listing does not refresh it, so reading it here would draw a title the file
    // stopped having. What the row decides is the review state, and that is read from
    // the row exactly because the file has no opinion about it.
    let title = parsed
        .frontmatter
        .title
        .clone()
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| spec.title.clone());
    SpecSummary {
        id: spec.id.clone(),
        project_root: spec.project_root.clone(),
        slug: spec.slug.clone(),
        declared_id: parsed
            .frontmatter
            .id
            .clone()
            .or_else(|| spec.declared_id.clone()),
        title,
        status: spec.status,
        path: path.display().to_string(),
        repos: if parsed.frontmatter.repos.is_empty() {
            spec.repos.clone()
        } else {
            parsed.frontmatter.repos.clone()
        },
        execution_mode: parsed
            .frontmatter
            .execution_mode
            .unwrap_or(spec.execution_mode),
        skill_profile: parsed
            .frontmatter
            .skill_profile
            .clone()
            .or_else(|| spec.skill_profile.clone()),
        open_questions: questions.iter().filter(|q| is_open(q)).count(),
        criteria_total: parsed.criteria.len(),
        criteria_met: parsed.criteria.iter().filter(|c| c.met).count(),
        unparsed_lines: parsed.raw.len(),
        problem: snapshot
            .problem
            .clone()
            .or_else(|| parsed.frontmatter_problem.clone()),
        listing_truncated,
        hash: snapshot.hash(),
        approved_hash: spec.spec_hash.clone(),
        updated_at: spec.updated_at,
        approved_at: spec.approved_at,
        speckit: None,
    }
}

/// The row for one id, or the error naming it.
fn row(board: &Board, root: &Path, id: &SpecId) -> Result<Spec> {
    if id.as_str().starts_with(crate::speckit::ID_PREFIX) {
        return Err(CommandError::new(
            "speckit_spec",
            "This is spec-kit's file under specs/. Tervin adds the answers given here to it, and \
             does not edit or approve it.",
        ));
    }
    board
        .spec(id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .filter(|spec| spec.project_root == project_key(root))
        .ok_or_else(|| {
            CommandError::new(
                "no_such_spec",
                format!("There is no Spec {id} in this project's board."),
            )
        })
}

/// A Spec's row, its one snapshot, and that snapshot parsed.
///
/// Every route that names a Spec goes through this, so the slug check, the directory
/// check and the bound are asked once each rather than once per command, and the text
/// a caller shows is the text a caller parsed.
fn open_spec(board: &Board, root: &Path, id: &SpecId) -> Result<(Spec, Snapshot)> {
    let spec = row(board, root, id)?;
    let path = spec_file(root, &spec.slug)?;
    // The directory is held even on a read: a `.tervin/specs` that has become a link
    // would otherwise be followed by every route but the save.
    let dir = held_specs(&spec.project_root)?;
    let snapshot = read_snapshot(dir.as_ref(), &path);
    Ok((spec, snapshot))
}

/// One Spec in full.
pub fn read_spec(board: &Board, root: &Path, id: &SpecId) -> Result<SpecDetail> {
    let _operation = spec_operation(board)?;
    read_spec_locked(board, root, id)
}

fn read_spec_locked(board: &Board, root: &Path, id: &SpecId) -> Result<SpecDetail> {
    let (spec, snapshot) = open_spec(board, root, id)?;
    let path = spec_file(root, &spec.slug)?;
    let parsed = snapshot.parsed();
    let now = tervin_core::now();
    let questions = questions_for(board, &spec, &parsed, now)?;
    let tasks = board
        .tasks(&TaskFilter {
            project_root: Some(spec.project_root.clone()),
            spec_id: Some(spec.id.clone()),
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let task_count = tasks.len();
    let unasked = crate::warden::unasked(std::env::var_os("WARDEN_CLI").as_deref(), root);
    let (trace, traced) = trace_rows(board, &tasks, &parsed, &[], &unasked)?;

    let clashing = clashing_slugs(board, &spec, &parsed)?;
    let mut findings = findings_for(&parsed, &snapshot, &questions, &clashing);
    findings.extend(undrawn_answers(board, &spec, &questions)?);
    findings.extend(differing_answers(&parsed, &questions));
    // A file nobody could read says nothing about which criteria it writes.
    if snapshot.problem.is_none() {
        findings.extend(traced);
    }
    let of_spec = board
        .decisions_for_spec(&spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .map(|decision| {
            let asked = questions.iter().any(|q| q.id == decision.question_ref);
            // A file nobody could read has not stopped asking anything.
            (decision, snapshot.problem.is_none().then_some(asked))
        })
        .collect();
    // Archiving a Task files it away and takes back no answer given on its run.
    let of_tasks: Vec<_> = board
        .tasks(&TaskFilter {
            project_root: Some(spec.project_root.clone()),
            spec_id: Some(spec.id.clone()),
            include_archived: true,
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .map(|t| (t.id, t.key))
        .collect();
    Ok(SpecDetail {
        decided: decided_rows(board, of_spec, &of_tasks)?,
        summary: summarise(&spec, &parsed, &snapshot, &path, &questions, false),
        // The snapshot's own text, never a second read: what the editor shows and what
        // was parsed and hashed have to be one document.
        text: snapshot.text.clone().unwrap_or_default(),
        requirements: parsed.requirements.clone(),
        criteria: parsed.criteria.clone(),
        questions,
        constraints: parsed.constraints.clone(),
        decisions: parsed.decisions.clone(),
        raw: parsed.raw.clone(),
        read_problem: snapshot.problem.clone(),
        frontmatter_problem: parsed.frontmatter_problem.clone(),
        findings,
        task_count,
        tasks_md: None,
        requirement_rows: parsed.requirement_rows.clone(),
        trace,
    })
}

/// A Spec's traceability rows, and the findings read from the same inputs, so a row's `no
/// criterion` and the finding naming it cannot disagree (spec 023 FR-005). `answers` are Warden's,
/// and there are none until a person asks ([`read_warden_trace`]); `unasked` says why.
fn trace_rows(
    board: &Board,
    tasks: &[Task],
    parsed: &block_engine::ParsedSpec,
    answers: &[tervin_work::traceability::TestAnswer],
    unasked: &str,
) -> Result<(Vec<tervin_work::traceability::TraceRow>, Vec<Finding>)> {
    let mut linked = Vec::new();
    for task in tasks {
        let criteria = board
            .criteria(&task.id)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        linked.extend(
            criteria
                .into_iter()
                .filter(|criterion| criterion.spec_criterion.is_some())
                .map(|criterion| (task.key.clone(), criterion)),
        );
    }
    let rows = tervin_work::traceability::rows(
        &parsed.requirement_rows,
        &parsed.criteria,
        &linked,
        answers,
        unasked,
    );
    Ok((
        rows,
        traceability_findings(&parsed.requirement_rows, &parsed.criteria, &linked),
    ))
}

/// One finding per traceability fact, none of which blocks approval. Only a file that writes
/// an `R1:` is held to the convention; a Task link to a criterion the file no longer writes is
/// reported whatever the file holds, because the board kept it.
pub(crate) fn traceability_findings(
    requirements: &[tervin_core::work::Requirement],
    criteria: &[SpecCriterion],
    linked: &[(String, Criterion)],
) -> Vec<Finding> {
    let finding = |message: String| Finding {
        kind: "traceability".to_string(),
        message,
        blocks_approval: false,
    };
    let mut out = Vec::new();
    let written: Vec<&str> = requirements
        .iter()
        .filter_map(|row| row.id.as_deref())
        .collect();
    let mut ids = HashSet::new();
    let mut counted = Vec::new();
    for criterion in criteria {
        match &criterion.id {
            None if !written.is_empty() => out.push(finding(format!(
                "“{}” has no id, so no Task can name it",
                criterion.text
            ))),
            None => {}
            Some(id) if !ids.insert(id.as_str()) => {
                if !written.is_empty() {
                    out.push(finding(format!(
                        "Two criteria are both {id}; the second is ignored"
                    )));
                }
            }
            Some(id) => {
                counted.push(criterion);
                if written.is_empty() {
                    continue;
                }
                for named in criterion
                    .req_refs
                    .iter()
                    .filter(|r| !written.contains(&r.as_str()))
                {
                    out.push(finding(format!(
                        "{id} names {named}, which this file does not write"
                    )));
                }
            }
        }
    }
    for requirement in &written {
        if !counted
            .iter()
            .any(|criterion| criterion.req_refs.iter().any(|r| r == requirement))
        {
            out.push(finding(format!("{requirement} has no criterion naming it")));
        }
    }
    for (key, criterion) in linked {
        if let Some(id) = criterion
            .spec_criterion
            .as_deref()
            .filter(|id| !ids.contains(id))
        {
            out.push(finding(format!(
                "Task {key} names {id}, which this file no longer writes"
            )));
        }
    }
    out
}

/// The other files in this project whose frontmatter claims this one's id.
fn clashing_slugs(
    board: &Board,
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
) -> Result<Vec<String>> {
    let Some(declared) = parsed
        .frontmatter
        .id
        .clone()
        .or_else(|| spec.declared_id.clone())
    else {
        return Ok(Vec::new());
    };
    Ok(board
        .specs_declaring(&spec.project_root, declared.as_str(), &spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .map(|other| other.slug)
        .collect())
}

/// Write a Spec's file back, and send it for review again.
///
/// **Ruling R18, and the order is the whole of it.** The approval comes off durably
/// before anything replaces the file, so there is no moment where a replacement
/// document sits on disk under a row still saying `Approved` with the previous text's
/// digest in it. A process that dies at any point leaves a Spec that is not approved
/// beside a file that is either the old one or the new one.
///
/// Atomic, for `plan_save`'s reason: a half-written Spec is worse than an unchanged one,
/// and this is a committed document somebody else may be reading. Unlike `plan_save` it
/// *creates*: a Spec listed from a file that has since been deleted is restored by
/// saving it, which is what the editor in front of the reader implies.
///
/// **The fourth save of project text, and it writes the way the other three do.**
/// `.tervin` and `.tervin/specs` are reached by the notebook's walk, one name at a time
/// below the held project directory and made there if missing, never by path; the file
/// is then written by `replace_beside`, relative to the directory it holds and has asked
/// the kernel the location of, which must be this project's `.tervin/specs` and no other.
/// A refusal from the walk comes before the approval is touched; a refusal from the
/// write comes after it, and leaves the Spec `Clarifying` with no digest, which claims
/// nothing about the text on disk and is not undone.
///
/// The status goes to `Clarifying` and not back to `Draft`. `SpecStatus`'s own doc
/// comment puts `spec_save` there, and the distinction is real: `Draft` is a Spec nobody
/// has asked anyone to look at, and an edited one has been asked about and now has a
/// change in it.
pub fn save_spec_text(board: &Board, root: &Path, id: &SpecId, text: &str) -> Result<SpecDetail> {
    save_spec_text_expecting(board, root, id, text, Expected::Anything)
}

/// [`save_spec_text`], refused as `changed_on_disk` where `expected` is given and the file
/// no longer holds it (#246). Where it is not, the editor read no text, and the save only
/// creates: a file that is there, too large to read or made since, is refused as
/// `already_exists` rather than replaced unseen (#673).
pub fn save_spec_text_over(
    board: &Board,
    root: &Path,
    id: &SpecId,
    text: &str,
    expected: Option<&str>,
) -> Result<SpecDetail> {
    let expected = expected.map_or(Expected::Absent, |text| Expected::Text(text.as_bytes()));
    save_spec_text_expecting(board, root, id, text, expected)
}

fn save_spec_text_expecting(
    board: &Board,
    root: &Path,
    id: &SpecId,
    text: &str,
    expected: Expected<'_>,
) -> Result<SpecDetail> {
    let _operation = spec_operation(board)?;
    let spec = row(board, root, id)?;
    let path = spec_file(root, &spec.slug)?;
    let target = crate::commands::tervin_directory_inside_after(
        root,
        &path,
        &path.display().to_string(),
        crate::commands::SPEC_SAVE,
        |_moment| {
            #[cfg(test)]
            if matches!(_moment, crate::commands::WalkMoment::TervinHeld) {
                tests::spec_checkpoint(tests::SpecPoint::TervinHeld);
            }
        },
    )?;
    #[cfg(test)]
    tests::spec_checkpoint(tests::SpecPoint::Walked);

    // Checked whether or not it is there. The first form of this was `if let Ok(meta)`,
    // so a path that does not exist skipped the check entirely, which is exactly the
    // case a first save is in. The walk has refused a link already; this is the sentence
    // for a directory or anything else that is not a file.
    match std::fs::symlink_metadata(&target) {
        Ok(meta) if meta.is_file() => {}
        Ok(_) => {
            return Err(CommandError::new(
                "not_a_file",
                format!(
                    "{} is not a regular file, so Tervin will not write through it.",
                    path.display()
                ),
            ))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => {
            return Err(CommandError::new(
                "no_such_path",
                format!("{}: {e}", path.display()),
            ))
        }
    }

    // Before the approval is touched, so a stale save that writes nothing does not withdraw
    // another window's approval of what is there. `replace_beside` compares again at the
    // rename, which is the check that holds; this one only orders the refusal first.
    match expected {
        Expected::Text(expected) if std::fs::read(&target).ok().as_deref() != Some(expected) => {
            return Err(CommandError::new(
                "changed_on_disk",
                format!(
                    "{} changed on disk after it was opened here. Nothing was written.",
                    path.display()
                ),
            ));
        }
        Expected::Absent if std::fs::symlink_metadata(&target).is_ok() => {
            return Err(CommandError::new(
                "already_exists",
                format!(
                    "{} is on disk but could not be read here, so this save would replace \
                     it unseen. Nothing was written.",
                    path.display()
                ),
            ));
        }
        _ => {}
    }

    let now = tervin_core::now();
    // **First, and durably.** See the ruling above: the alternative order leaves a
    // replacement document under an approval nobody gave it, and an error on this line
    // neither restores the file nor invalidates the approval because neither has
    // happened yet.
    board
        .invalidate_approval(id, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    // This project's `.tervin/specs`, reached from the project's resolved name through the
    // two fixed names below it, neither a link, and compared by device and inode with the
    // directory the write holds, so a directory anywhere else, inside the project or not, is
    // not where the file goes, and the one it is goes under whatever spelling the volume
    // gives it. The kernel's name for the held directory is not read: it is a name.
    crate::commands::write_beside(&target, text, expected, &|_, held| {
        crate::commands::is_directory_below(
            root,
            &[block_engine::workspace_dir::DIR_NAME, SPECS_DIR],
            held,
        )
    })?;
    #[cfg(test)]
    tests::spec_checkpoint(tests::SpecPoint::Written);

    // The text this save wrote, parsed, and not the file read back by path: a
    // `.tervin/specs` swapped for a link after the write would have handed the row another
    // file's frontmatter (#216). The read below is held to the directory, refuses that
    // link and reports the save refused.
    let parsed = block_engine::spec_file::parse_str(text);
    // The header may have been edited too, so the row follows the file rather than
    // keeping what it was adopted with. The slug does not: renaming a Spec's file is not
    // something a text edit may do from inside the document. Neither does the project
    // root, which is what identifies the row.
    board
        .save_spec(&Spec {
            title: parsed
                .frontmatter
                .title
                .clone()
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| spec.slug.clone()),
            declared_id: parsed.frontmatter.id.clone(),
            status: SpecStatus::Clarifying,
            repos: parsed.frontmatter.repos.clone(),
            execution_mode: parsed
                .frontmatter
                .execution_mode
                .unwrap_or(spec.execution_mode),
            skill_profile: parsed.frontmatter.skill_profile.clone(),
            spec_hash: None,
            updated_at: now,
            ..spec
        })
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    read_spec_locked(board, root, id)
}

/// Where one save's temporary file goes: the slug, a fresh uuid, and the extension.
///
/// **The first of the two defences the write path carries, and it is the weaker one.**
/// An unguessable name means a planted link is never the path a save touches. What makes
/// that a convenience rather than the guarantee is that it is a property of a *name*: it
/// holds only for as long as the name stays unguessable, and a later reason to make it
/// predictable again would be a reason that sounded good at the time. The guarantee is
/// the exclusive, no-follow create in `commands::replace_beside`, which does not care how
/// the name was chosen.
///
/// Separated from the write for exactly that reason. With the name minted where nothing
/// could see it there was no way to put a link at it first, so the exclusive create could
/// be deleted and every test still passed: the planted-link test aims at a name the uuid
/// means the save never touches, and it passes whether or not the second defence is
/// there. `replace_beside`'s test seam is handed this name for that reason, and one test
/// each is what stops one claiming the other's coverage.
///
/// `pub` for the same reason the bodies below are: a rule only a private function could
/// reach is a rule no test can drive.
pub fn temp_path(dir: &Path, slug: &str) -> PathBuf {
    dir.join(format!(
        "{slug}.{}.{TEMP_EXTENSION}",
        uuid::Uuid::new_v4().simple()
    ))
}

/// Approve a Spec, and promote every Task filed under it.
///
/// **Ruling R17: the approval names the text that was reviewed.** `reviewed` is the
/// digest of the snapshot the surface displayed, and this reads one bounded snapshot of
/// its own and refuses a mismatch. Without it an edit landing between the surface
/// drawing the Spec and the reader pressing Approve was approved unseen.
///
/// Two writes and they are deliberately in this order: the Spec's status first, then the
/// Tasks. Decision 25 makes the promotion a consequence of the approval, so a process
/// that died between them leaves a Spec that is approved and Tasks that are not yet
/// promoted, which the next approval fixes. The other order would leave Tasks promoted
/// under a Spec nobody approved.
pub fn approve_spec(
    board: &Board,
    root: &Path,
    id: &SpecId,
    reviewed: String,
) -> Result<ApprovalResult> {
    let _operation = spec_operation(board)?;
    let (spec, snapshot) = open_spec(board, root, id)?;
    let parsed = snapshot.parsed();
    let now = tervin_core::now();
    let questions = questions_for(board, &spec, &parsed, now)?;
    let clashing = clashing_slugs(board, &spec, &parsed)?;

    let refuse = |because: String| -> Result<ApprovalResult> {
        Ok(ApprovalResult {
            approved: false,
            refused_because: Some(because),
            promoted: 0,
            spec: read_spec_locked(board, root, id)?,
        })
    };

    let Some(hash) = snapshot.hash() else {
        return refuse(
            snapshot
                .problem
                .clone()
                .unwrap_or_else(|| "This Spec's file could not be read.".to_string()),
        );
    };
    if hash != reviewed {
        return refuse(
            "This file changed since it was read, so nothing was approved. Read it \
             again, and approve what it says now."
                .to_string(),
        );
    }

    let blocking: Vec<String> = findings_for(&parsed, &snapshot, &questions, &clashing)
        .into_iter()
        .filter(|finding| finding.blocks_approval)
        .map(|finding| finding.message)
        .collect();
    if !blocking.is_empty() {
        return refuse(blocking.join(" "));
    }

    #[cfg(test)]
    tests::spec_checkpoint(tests::SpecPoint::Validated);
    board
        .record_approval(id, &hash, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    #[cfg(test)]
    tests::spec_checkpoint(tests::SpecPoint::Approved);

    let actor = MoveActor::SpecApproval {
        spec_id: id.clone(),
    };
    let mut promoted = 0usize;
    let backlog = board
        .tasks(&TaskFilter {
            project_root: Some(spec.project_root.clone()),
            spec_id: Some(id.clone()),
            statuses: vec![TaskStatus::Backlog],
            include_archived: false,
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    for task in backlog {
        board
            .move_task(&task.id, TaskStatus::ReadyForAgent, &actor, None, now)
            .map_err(|e| CommandError::new("board_unwritable", e))?;
        promoted += 1;
    }

    // An open Spec gate is answered by the approval that answers it. A row left open
    // beside an approved Spec would sit in the inbox for ever asking a question somebody
    // has already answered.
    for gate in board
        .open_gates()
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .filter(|gate| {
            matches!(gate.kind, tervin_work::GateKind::Spec) && gate.spec_id.as_ref() == Some(id)
        })
    {
        board
            .answer_gate(&gate.id, GateAnswer::Approved, now)
            .map_err(|e| CommandError::new("board_unwritable", e))?;
    }

    Ok(ApprovalResult {
        approved: true,
        refused_because: None,
        promoted,
        spec: read_spec_locked(board, root, id)?,
    })
}

/// What a Resolve press sends (spec 032 FR-003).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionAnswer {
    pub source: DecisionSource,
    /// The question's key within its source, as the row was drawn with it.
    pub question_ref: String,
    /// The project the row was drawn for, as [`task_create`] takes it. Required for a spec-kit
    /// question, whose key names a directory and no project.
    #[serde(default)]
    pub expected_project: Option<String>,
    /// The digest of what was shown: the Spec file's for a question read from one, so an
    /// answer cannot land on another bullet that has the words now (#476).
    pub shown_sha256: String,
    #[serde(default)]
    pub chosen_option: Option<String>,
    pub answer: String,
    /// The labels picked, exactly as offered, for an agent's question, which can take several.
    /// Read for that source alone, and `answer` is not.
    #[serde(default)]
    pub labels: Vec<String>,
}

/// What a Resolve recorded, and the Spec read again after it.
///
/// The read is separate from the answer: a read that fails after the commit is never
/// reported as a Resolve that failed, because the answer is recorded either way.
#[derive(Debug, Clone, Serialize)]
pub struct QuestionResolved {
    /// `None` only for an agent's question asked together with others: the answer is held until
    /// each has one, nothing was sent, and so nothing is recorded.
    pub decision: Option<DecisionView>,
    pub spec: Option<SpecDetail>,
    pub reread_problem: Option<String>,
}

/// The answer trimmed, or the refusal of a blank one, which writes nothing anywhere.
fn answered(request: &QuestionAnswer) -> Result<&str> {
    let answer = request.answer.trim();
    if answer.is_empty() {
        return Err(CommandError::new(
            "empty_resolution",
            "A resolution cannot be blank. Leave the question open rather than \
             answering it with nothing.",
        ));
    }
    Ok(answer)
}

/// The sentence a second answer to a decided question is refused with.
pub(crate) fn decided_at(at: Timestamp) -> CommandError {
    CommandError::new(
        "already_decided",
        format!(
            "Decided at {}. To change it, write the question again in the spec in different \
             words.",
            at.local().strftime("%H:%M")
        ),
    )
}

/// Answer one question as a person's decision.
///
/// The answer is the board's and the file is not touched, which is section 8.2's rule: a
/// resolution written into somebody's committed markdown is an edit nobody asked for, and
/// Save is the control that edits the file. Recording it takes the Spec's approval off in
/// the same write, because an answer changes what the Spec says. Every refusal writes
/// nothing, and a decided question is never answered twice (owner decision 4).
pub fn resolve_question(
    board: &Board,
    root: &Path,
    request: &QuestionAnswer,
    asked: &crate::clarify::Asked,
) -> Result<QuestionResolved> {
    let answer = answered(request)?;
    match request.source {
        DecisionSource::TervinSpec => resolve_spec_question(board, root, request, answer),
        DecisionSource::SpeckitMarker | DecisionSource::Clarify => {
            crate::speckit::resolve(board, root, request, answer, asked)
        }
        DecisionSource::Orbit if request.question_ref.starts_with(crate::grill::ID_PREFIX) => {
            resolve_grill_question(board, root, request, answer)
        }
        // Both need the running program that asked, which `question_resolve` has and this has not.
        other @ (DecisionSource::Orbit | DecisionSource::Agent) => Err(CommandError::new(
            "source_not_built",
            format!(
                "Answering a {} question here is not built in this build.",
                other.as_str()
            ),
        )),
    }
}

fn resolve_spec_question(
    board: &Board,
    root: &Path,
    request: &QuestionAnswer,
    answer: &str,
) -> Result<QuestionResolved> {
    let _operation = spec_operation(board)?;
    let not_this_spec = || {
        CommandError::new(
            "no_such_question",
            "That question does not belong to this Spec. Read the Spec again.",
        )
    };
    let row_of = board
        .question(&request.question_ref)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .ok_or_else(not_this_spec)?;
    let id = row_of.spec_id.clone();
    let (spec, snapshot) = open_spec(board, root, &id)?;
    if let Some(problem) = &snapshot.problem {
        return Err(CommandError::new("spec_unreadable", problem.clone()));
    }
    if snapshot.hash().as_deref() != Some(request.shown_sha256.as_str()) {
        return Err(CommandError::new(
            "spec_changed",
            "This file changed since it was read, so the question was not answered. Check the \
             file again, and answer what it asks now.",
        ));
    }
    let parsed = snapshot.parsed();
    // A question the file asks, and not any it ever asked. Read without minting: a refusal
    // writes nothing.
    let asked = questions_of(board, &spec, &parsed, tervin_core::now(), false)?;
    let Some(question) = asked
        .iter()
        .find(|q| q.source == DecisionSource::TervinSpec && q.id == row_of.id)
    else {
        return Err(not_this_spec());
    };
    // The owner's #250: two bullets of one text cannot be told apart, so neither is answered
    // here until one is reworded.
    if parsed
        .questions
        .iter()
        .filter(|q| q.text == question.text)
        .count()
        > 1
    {
        return Err(CommandError::new(
            "question_ambiguous",
            "This question is written more than once in this Spec, so an answer here could \
             not say which one it settles. Make each question's text different in the file, \
             then answer it.",
        ));
    }
    if let Some(decision) = &question.decision {
        return Err(decided_at(decision.decided_at));
    }
    if question.resolution.is_some() {
        return Err(CommandError::new(
            "already_decided",
            "Already answered. To change it, write the question again in the spec in \
             different words.",
        ));
    }
    let decision = Decision {
        id: tervin_work::mint_id("dec"),
        project_root: spec.project_root.clone(),
        source: DecisionSource::TervinSpec,
        question_ref: row_of.id.clone(),
        question: question.text.clone(),
        question_sha256: block_engine::run::spec_hash(&question.text),
        chosen_option: request.chosen_option.clone(),
        answer: answer.to_string(),
        spec_id: Some(spec.id.clone()),
        task_id: None,
        unblocks: Vec::new(),
        foreign_id: None,
        written_to_file_at: None,
        actor: MoveActor::Person,
        created_at: tervin_core::now(),
    };
    board.record_decision(&decision).map_err(|e| match e {
        tervin_work::WorkError::AlreadyDecided { at } => decided_at(at),
        other => CommandError::new("board_unwritable", other),
    })?;
    let (spec, reread_problem) = match read_spec_locked(board, root, &id) {
        Ok(detail) => (Some(detail), None),
        Err(e) => (None, Some(e.message)),
    };
    Ok(QuestionResolved {
        decision: Some(DecisionView::from(&decision)),
        spec,
        reread_problem,
    })
}

/// Answer a question a Grill raised (spec 018 T009): one decision, on the Spec and on the Task,
/// which the Task's next launch prompt carries. Where the question changes the proof, the answer
/// is also an unmet criterion of the Task, written with it.
///
/// `shown_sha256` is not compared: the question is not read from the file, its row is never
/// written again, and its id is the digest of its own words.
fn resolve_grill_question(
    board: &Board,
    root: &Path,
    request: &QuestionAnswer,
    answer: &str,
) -> Result<QuestionResolved> {
    let _operation = spec_operation(board)?;
    let asked = board
        .question(&request.question_ref)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .filter(|asked| asked.source == DecisionSource::Orbit)
        .ok_or_else(|| {
            CommandError::new(
                "no_such_question",
                "There is no such question of a Grill here. Read the Spec again.",
            )
        })?;
    // The Spec of the open project, or a refusal.
    let spec = row(board, root, &asked.spec_id)?;
    let detail = grill_detail(&asked);
    if let Some(chosen) = &request.chosen_option {
        let offered = detail
            .as_ref()
            .is_some_and(|q| q.options.iter().any(|option| &option.label == chosen));
        if !offered {
            return Err(CommandError::new(
                "no_such_option",
                "That question does not offer this option. Read the Spec again.",
            ));
        }
    }
    let now = tervin_core::now();
    let decision = Decision {
        id: tervin_work::mint_id("dec"),
        project_root: spec.project_root.clone(),
        source: DecisionSource::Orbit,
        question_ref: asked.id.clone(),
        question_sha256: block_engine::run::spec_hash(&asked.text),
        question: asked.text,
        chosen_option: request.chosen_option.clone(),
        answer: answer.to_string(),
        spec_id: Some(spec.id.clone()),
        task_id: asked.task_id.clone(),
        unblocks: Vec::new(),
        foreign_id: None,
        written_to_file_at: None,
        actor: MoveActor::Person,
        created_at: now,
    };
    let proves = detail.is_some_and(|q| q.changes.iter().any(|change| change == "proof"));
    let criterion = asked.task_id.filter(|_| proves).map(|task_id| Criterion {
        id: tervin_work::mint_id("crit"),
        task_id,
        // One line: a prompt lists each criterion as one.
        text: answer.split_whitespace().collect::<Vec<_>>().join(" "),
        test_name: None,
        met_at: None,
        spec_criterion: None,
    });
    board
        .record_decision_proving(&decision, criterion.as_ref())
        .map_err(|e| match e {
            tervin_work::WorkError::AlreadyDecided { at } => decided_at(at),
            other => CommandError::new("board_unwritable", other),
        })?;
    let (spec, reread_problem) = match read_spec_locked(board, root, &spec.id) {
        Ok(detail) => (Some(detail), None),
        Err(e) => (None, Some(e.message)),
    };
    Ok(QuestionResolved {
        decision: Some(DecisionView::from(&decision)),
        spec,
        reread_problem,
    })
}

/// What is missing from a Spec, and which of it stops an approval.
pub fn validate_spec(board: &Board, root: &Path, id: &SpecId) -> Result<Vec<Finding>> {
    Ok(read_spec(board, root, id)?.findings)
}

// ========================================================================= tasks

/// One Task on this project's board, or the error naming it.
///
/// **The one door, and the scope is checked here rather than in each command.** The
/// sentence is the same for a Task that does not exist and for one on another project's
/// board, because both are true of this board and the difference is a fact about somebody
/// else's.
///
/// Reading the scope outside the transaction that then acts is safe here and only here:
/// `project_root` is half of what identifies a row and nothing in the product writes it
/// after the insert, so there is no window for it to change in. Every *other* field this
/// module used to read and write across two locks now moves inside one, which is
/// `Store::patch_task` and `Store::file`.
pub fn task_row(board: &Board, project: &str, id: &TaskId) -> Result<Task> {
    let found = board
        .task(id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    match found {
        Some(task) if task.project_root == project => Ok(task),
        _ => Err(CommandError::new(
            "no_such_task",
            format!("There is no Task {id} on this project's board."),
        )),
    }
}

/// A Spec of this project, or the error naming it. `None` for a caller that named none.
///
/// Used where a *reader* needs to tell "this Spec has no Tasks" from "that Spec is not in
/// this project". It is deliberately **not** what a filing uses to decide a status: the
/// status is read from the Spec inside `Store::file`'s own transaction.
fn spec_in_project(board: &Board, project: &str, spec_id: Option<&str>) -> Result<Option<Spec>> {
    let Some(spec_id) = spec_id else {
        return Ok(None);
    };
    let id = SpecId::from_external(spec_id);
    let found = board
        .spec(&id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    match found {
        Some(spec) if spec.project_root == project => Ok(Some(spec)),
        _ => Err(CommandError::new(
            "no_such_spec",
            format!("There is no Spec {id} in this project's board."),
        )),
    }
}

/// The row plus what it is judged by.
fn card(board: &Board, task: Task) -> Result<TaskCard> {
    card_counting(board, task, &mut SpecCounts::default())
}

/// How many of a Spec's questions are open, and its file name, read without writing.
///
/// No Spec lock: a card's count is a reading, and a board listing that waited behind a slow
/// Spec save would stall the surface the window opens on. A file that cannot be read counts only
/// what the board itself holds, a Grill's questions, and the Spec's own row says why.
fn spec_questions_open(board: &Board, spec_id: &SpecId) -> Result<(usize, Option<String>)> {
    let Some(spec) = board
        .spec(spec_id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
    else {
        return Ok((0, None));
    };
    let raised = board
        .open_grill_questions(spec_id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .len();
    let Ok(path) = spec_file(Path::new(&spec.project_root), &spec.slug) else {
        return Ok((raised, Some(spec.slug)));
    };
    let Ok(dir) = held_specs(&spec.project_root) else {
        return Ok((raised, Some(spec.slug)));
    };
    let snapshot = read_snapshot(dir.as_ref(), &path);
    if snapshot.problem.is_some() {
        return Ok((raised, Some(spec.slug)));
    }
    let questions = questions_of(board, &spec, &snapshot.parsed(), tervin_core::now(), false)?;
    Ok((
        questions.iter().filter(|q| is_open(q)).count(),
        Some(spec.slug),
    ))
}

/// What a listing has read of its cards' Specs, each once rather than once per card.
#[derive(Default)]
struct SpecCounts {
    read: HashMap<SpecId, (usize, Option<String>)>,
    /// The spec-kit feature each imported Task came from.
    features: Option<HashMap<TaskId, String>>,
}

/// A card's Spec: how many of its questions are open, and its name. An imported Task's Spec is
/// the spec-kit feature it came from, where nobody has filed it under another.
fn spec_count(
    board: &Board,
    task: &Task,
    counts: &mut SpecCounts,
) -> Result<(usize, Option<String>)> {
    if let Some(spec) = &task.spec_id {
        if let Some(known) = counts.read.get(spec) {
            return Ok(known.clone());
        }
        let read = spec_questions_open(board, spec)?;
        counts.read.insert(spec.clone(), read.clone());
        return Ok(read);
    }
    if counts.features.is_none() {
        let held = board
            .speckit_tasks(&task.project_root)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        counts.features = Some(held.into_iter().map(|t| (t.task_id, t.feature)).collect());
    }
    let feature = counts.features.as_ref().and_then(|held| held.get(&task.id));
    let Some(feature) = feature else {
        return Ok((0, None));
    };
    let id = SpecId::from_external(format!("{}{feature}", crate::speckit::ID_PREFIX));
    let read = counts.read.entry(id).or_insert_with(|| {
        (
            // An unreadable file counts none here, and the feature's own row says why. What a
            // Clarify asked is not the board's, and `task_list` adds it.
            crate::speckit::open_questions(&task.project_root, feature, &Default::default())
                .unwrap_or(0),
            Some(feature.clone()),
        )
    });
    Ok(read.clone())
}

/// The spec-kit feature a Task was imported from, where it was.
fn feature_of_task(board: &Board, task: &Task) -> Result<Option<String>> {
    let held = board
        .speckit_tasks(&task.project_root)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok(held
        .into_iter()
        .find(|held| held.task_id == task.id)
        .map(|held| held.feature))
}

/// Why a Task may not start, where its spec-kit feature has a question open, or a Grill raised one
/// on its Spec.
///
/// A question of a `.tervin/specs` file needs no such check: with one open the Spec cannot be
/// approved, and a launch under it needs the approval. A feature is approved by nobody here.
pub(crate) fn feature_questions_open(
    board: &Board,
    task: &Task,
    asked: &crate::clarify::Asked,
) -> Result<Option<String>> {
    if task.spec_id.is_some() {
        return grill_questions_open(board, task);
    }
    let Some(feature) = feature_of_task(board, task)? else {
        return Ok(None);
    };
    if let Some(why) = &asked.problem {
        return Ok(Some(format!(
            "Tervin could not read what a Clarify asked about {feature}, so it cannot say whether \
             a question of it is open: {why}"
        )));
    }
    let open = match crate::speckit::open_questions(&task.project_root, &feature, asked) {
        Ok(open) => open,
        Err(why) => {
            return Ok(Some(format!(
                "Tervin could not read the spec.md of {feature}, so it cannot say whether a \
                 question in it is open: {why}"
            )))
        }
    };
    let questions = if open == 1 { "question" } else { "questions" };
    Ok((open > 0).then(|| {
        format!(
            "{open} open {questions} on {feature}. Answer in Specs and save into spec.md before \
             launching this Task."
        )
    }))
}

/// Why no Task under a Spec may start: a Grill raised a question on it that nobody has answered
/// (spec 018 T009). A question of the Spec's own file needs no such check, for the reason
/// [`feature_questions_open`] gives; this one was raised after the approval.
fn grill_questions_open(board: &Board, task: &Task) -> Result<Option<String>> {
    let Some(spec) = &task.spec_id else {
        return Ok(None);
    };
    let open = board
        .open_grill_questions(spec)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok((!open.is_empty()).then(|| tervin_work::store::QUESTIONS_OPEN.to_string()))
}

/// [`card`], with each Spec's count read once per listing rather than once per card.
fn card_counting(board: &Board, task: Task, counts: &mut SpecCounts) -> Result<TaskCard> {
    let count = spec_count(board, &task, counts)?;
    read_card(board, task, count).map_err(|e| CommandError::new("board_unreadable", e))
}

/// The card's own rows read onto it, with the store's error kept, so a list can tell one
/// unreadable card from a board it cannot read (#763).
fn read_card(
    board: &Board,
    task: Task,
    (open_questions, spec_slug): (usize, Option<String>),
) -> std::result::Result<TaskCard, tervin_work::WorkError> {
    let criteria = board.criteria(&task.id)?;
    let tokens = board.token_use(&task.id)?.unwrap_or_default();
    let waits_on = board.waits_on(&task.id)?;
    let gates = board.task_gates(&task.id)?;
    let issue = board.issue(&task.id)?;
    let arena = board.arena(&task.id)?;
    let grill_open = match &task.spec_id {
        Some(spec) if open_questions > 0 => {
            let raised = board.open_grill_questions(spec)?;
            raised.contains(&Some(task.id.clone()))
        }
        _ => false,
    };
    Ok(TaskCard {
        grill_open,
        remote: crate::remote::card(board, &task)?,
        handoff: None,
        scf: None,
        lease: None,
        arena,
        issue,
        open_questions,
        spec_slug,
        gates_running: crate::gates::is_running(&task.id),
        task,
        criteria,
        waits_on,
        gates,
        tokens,
    })
}

/// The prefix this project's Task keys carry.
///
/// The accepted default: `<PREFIX>-<n>` with the prefix per project, defaulting to the
/// first four letters of the repository name in capitals. Letters and digits only,
/// because the key is read aloud and quoted into a branch name.
///
/// `TASK` where the directory's name offers none, which is a directory named `.` or one
/// made entirely of punctuation. A prefix is better than an empty one: `-1` is not a name.
///
/// This is the one half of the key that is the command layer's, because it is derived from
/// a path. The *number* is `tervin-work`'s and is minted inside the write.
pub fn key_prefix(project: &str) -> String {
    let name = Path::new(project)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    let letters: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(4)
        .collect();
    if letters.is_empty() {
        "TASK".to_string()
    } else {
        letters.to_ascii_uppercase()
    }
}

/// The title a draft names, or the refusal.
fn checked_title(title: &str) -> Result<String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "empty_title",
            "A Task needs a title. A card with no name is one nobody can find again.",
        ));
    }
    Ok(trimmed.to_string())
}

/// A draft's `spec_criterion`, normalised: ids are upper-case in the file.
fn link_of(draft: &CriterionDraft) -> Option<String> {
    draft
        .spec_criterion
        .as_deref()
        .map(|id| id.trim().to_ascii_uppercase())
        .filter(|id| !id.is_empty())
}

/// The criterion ids a Spec's file writes, read once, and the Spec operation lock, which the
/// caller holds until its write commits so a save cannot remove a criterion between the check
/// and the link (spec 023 US3). Nothing is read or held when no draft names a link.
fn spec_links(
    board: &Board,
    project: &str,
    spec: Option<&SpecId>,
    linking: bool,
) -> Result<(Option<SpecOperation>, HashSet<String>)> {
    if !linking {
        return Ok((None, HashSet::new()));
    }
    let Some(spec) = spec else {
        return Err(CommandError::new(
            "no_spec_for_criterion",
            "This Task is under no Spec, so none of its criteria can name a Spec criterion.",
        ));
    };
    let operation = spec_operation(board)?;
    let (_, snapshot) = open_spec(board, Path::new(project), spec)?;
    let written = snapshot
        .parsed()
        .criteria
        .into_iter()
        .filter_map(|criterion| criterion.id)
        .collect();
    Ok((Some(operation), written))
}

/// Each draft's link, or the refusal naming the first the file does not write. The file is
/// the authority when the link is made; one removed later is a finding, not a refusal.
fn checked_links(
    drafts: &[CriterionDraft],
    written: &HashSet<String>,
) -> Result<Vec<Option<String>>> {
    let links: Vec<Option<String>> = drafts.iter().map(link_of).collect();
    if let Some(missing) = links.iter().flatten().find(|id| !written.contains(*id)) {
        return Err(CommandError::new(
            "no_such_spec_criterion",
            format!("This Spec writes no {missing}"),
        ));
    }
    Ok(links)
}

/// Drafts as the unmet criteria a filing writes, their links already read from `written`.
fn new_criteria(
    drafts: &[CriterionDraft],
    written: &HashSet<String>,
) -> Result<Vec<tervin_work::NewCriterion>> {
    drafts
        .iter()
        .zip(checked_links(drafts, written)?)
        .map(|(criterion, spec_criterion)| {
            Ok(tervin_work::NewCriterion {
                text: checked_criterion(&criterion.text)?,
                test_name: criterion.test_name.clone(),
                spec_criterion,
            })
        })
        .collect()
}

/// The card a draft describes, before it has a key or a status.
///
/// Neither is here and neither is on [`TaskDraft`]: `Store::file` mints the key and
/// `status_for` decides the status, both inside the transaction that writes the row.
fn new_card(title: String, body: &str, draft: &TaskDraft) -> NewCard {
    NewCard {
        title,
        body: body.trim().to_string(),
        role_id: draft.role_id.clone().map(RoleId::from_external),
        execution_mode: draft.execution_mode,
        // The worktree tier is the default the morning brief names, and it is the only
        // tier task 12 cuts. `Container` and `Gvisor` are refused at the launch, per R10,
        // and not here.
        isolation: draft.isolation.unwrap_or(Isolation::Worktree),
        criteria: Vec::new(),
    }
}

/// A criterion's words, or the refusal.
fn checked_criterion(text: &str) -> Result<String> {
    let text = text.trim();
    if text.is_empty() {
        return Err(CommandError::new(
            "empty_criterion",
            "A criterion cannot be blank. Delete it rather than leaving a line that \
             counts towards the bar and says nothing.",
        ));
    }
    Ok(text.to_string())
}

/// The open project's key, or a refusal where it is not the one a window drew its form for.
///
/// `expected` is compared and never written. The whole key rather than the root it came
/// from, because a root that is a link can be pointed at another project while its own
/// spelling stays the same.
pub fn expected_project(root: &Path, expected: &str) -> Result<String> {
    let open = project_key(root);
    if open == expected {
        return Ok(open);
    }
    Err(CommandError::new(
        "project_moved",
        format!(
            "This was drawn for {expected}, and the open project is now {open}. Nothing \
             was done."
        ),
    ))
}

/// Turn a filing's `WorkError` into the sentence and the code the surface reads.
///
/// `plan_conflict` is its own code because the surface has a use for the difference: it is
/// not a write that failed, it is an identity that has already been used for a different
/// list or under a different Spec, and the host's own sentence says which. Drawing that as
/// "could not write to the board" would send a reader looking for a disk.
fn filing_failed(e: tervin_work::WorkError) -> CommandError {
    match e {
        tervin_work::WorkError::SpecNotFound(id) => CommandError::new(
            "no_such_spec",
            format!("There is no Spec {id} in this project's board."),
        ),
        tervin_work::WorkError::Invalid(message) => CommandError::new("plan_conflict", message),
        // A Role to change on the row rather than a write that failed; the sentence names it.
        e @ tervin_work::WorkError::RoleNotInProject { .. } => {
            CommandError::new("role_not_in_project", e)
        }
        other => CommandError::new("board_unwritable", other),
    }
}

/// Every card on this project's board, oldest first.
pub fn list_tasks(board: &Board, project: &str, query: &TaskQuery) -> Result<Vec<TaskCard>> {
    // Asked even though the project filter below would answer "none" on its own: "this
    // Spec has no Tasks" and "that Spec is not in this project" are different sentences,
    // and the second is the one a caller passing a stale id needs.
    let spec = spec_in_project(board, project, query.spec_id.as_deref())?;
    let (tasks, unreadable) = board
        .tasks_naming_unreadable(&TaskFilter {
            project_root: Some(project.to_string()),
            spec_id: spec.map(|spec| spec.id),
            statuses: query.statuses.clone(),
            include_archived: query.include_archived,
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    // A card a newer build wrote is left out of the drawing and as stored, rather than
    // taking the board with it (spec 046, T014).
    for err in &unreadable {
        tracing::warn!("a card on this board was not drawn: {err}");
    }
    // One criteria query per card. In-process SQLite over an indexed column, which is the
    // cost this shape was chosen to pay: the round trip worth avoiding is the IPC one,
    // and a board that asked the *host* per card would make one call per card on every
    // open of the surface the window opens on.
    let mut out = Vec::with_capacity(tasks.len());
    let mut counts = SpecCounts::default();
    let mut skipped = unreadable.into_iter().next();
    for task in tasks {
        let count = spec_count(board, &task, &mut counts)?;
        match read_card(board, task, count) {
            Ok(card) => out.push(card),
            // A value a newer build or a hand wrote in a card's own rows costs that card,
            // left as stored, and not the whole board (#763).
            Err(err @ tervin_work::WorkError::Unreadable { .. }) => {
                tracing::warn!("a card on this board was not drawn: {err}");
                skipped.get_or_insert(err);
            }
            Err(err) => return Err(CommandError::new("board_unreadable", err)),
        }
    }
    // Nothing drawn because nothing could be read is not an empty board, and drawing it as
    // one would tell the person they have no work.
    match skipped {
        Some(err) if out.is_empty() => Err(CommandError::new("board_unreadable", err)),
        _ => Ok(out),
    }
}

/// File a new card on this project's board.
///
/// The Spec is named and never read here: `Store::file` reads its status inside the write,
/// so no approval can be granted or withdrawn between the decision and the row.
pub fn create_task(board: &Board, project: &str, draft: &TaskDraft) -> Result<TaskCard> {
    file_task(board, project, draft, &[])
}

/// File a new card with the criteria it is judged by, in one write.
///
/// A draft criterion's `id` and `met` are not read: the card is new, so the store mints
/// each id and nothing has been met yet.
pub fn file_task(
    board: &Board,
    project: &str,
    draft: &TaskDraft,
    criteria: &[CriterionDraft],
) -> Result<TaskCard> {
    file_named(board, project, &key_prefix(project), draft, criteria)
}

/// [`file_task`], with the letters its key starts with.
pub(crate) fn file_named(
    board: &Board,
    project: &str,
    key_prefix: &str,
    draft: &TaskDraft,
    criteria: &[CriterionDraft],
) -> Result<TaskCard> {
    let title = checked_title(&draft.title)?;
    let spec = draft.spec_id.as_deref().map(SpecId::from_external);
    let linking = criteria.iter().any(|c| link_of(c).is_some());
    let (_operation, written) = spec_links(board, project, spec.as_ref(), linking)?;
    let criteria = new_criteria(criteria, &written)?;
    let cards = [NewCard {
        criteria,
        ..new_card(title, &draft.body, draft)
    }];
    let filed = board
        .file(&Filing {
            project_root: project,
            spec_id: spec.as_ref(),
            // A card filed by hand has no plan to be idempotent about: two presses of New
            // task are two cards, which is what the person asked for both times.
            plan_id: None,
            key_prefix,
            actor: &MoveActor::Person,
            at: tervin_core::now(),
            cards: &cards,
        })
        .map_err(filing_failed)?;
    let task = filed
        .tasks
        .into_iter()
        .next()
        .ok_or_else(|| CommandError::new("board_unwritable", "the filing wrote no card"))?;
    card(board, task)
}

/// Edit a card, without moving it.
///
/// Every absent field is left as it is, and that is now enforced by the `UPDATE` rather
/// than reconstructed from a snapshot: `Store::patch_task` names the columns the patch
/// named and no others, so a body edit or an archive that commits while somebody is
/// renaming a card is not quietly reverted, and the row that comes back is the row as it
/// now stands.
pub fn update_task(
    board: &Board,
    project: &str,
    id: &TaskId,
    patch: &TaskPatch,
) -> Result<TaskCard> {
    task_row(board, project, id)?;
    let title = patch.title.as_deref().map(checked_title).transpose()?;
    let edited = board
        .patch_task(
            id,
            &TaskEdit {
                title,
                body: patch.body.as_ref().map(|body| body.trim().to_string()),
                role_id: patch.role_id.clone().map(RoleId::from_external),
                execution_mode: patch.execution_mode,
                isolation: patch.isolation,
            },
            tervin_core::now(),
        )
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(board, edited)
}

/// Set a card's token limit, and put what its old one held to the rules again.
pub fn set_token_limit(state: &AppState, id: &TaskId, limit: Option<u64>) -> Result<TaskCard> {
    if limit == Some(0) {
        return Err(CommandError::new(
            "token_limit",
            "A token limit is a number above zero. Leave it empty to take the limit off.",
        ));
    }
    // A request waiting in this window is answered whichever project is open, so its Task's
    // limit can be raised from there too.
    let waiting = state.rules.pending_requests().iter().any(|request| {
        request
            .limit
            .as_ref()
            .is_some_and(|l| l.task_id == id.as_str())
    });
    let task = match state.work.task(id) {
        Ok(Some(task)) if waiting => task,
        _ => task_row(&state.work, &project_key(&state.project_root()), id)?,
    };
    state
        .set_token_limit(id, limit)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(&state.work, task)
}

/// Move a card, or refuse the move.
///
/// The refusal carries its own code, because the interface has a use for the difference:
/// `illegal_move` is a drop the board should not have offered, and the mirror in
/// `ui/src/lib/board.ts` is what stops it being offered. This is the second line of that
/// defence rather than the first, which is why it is an error and not a sentence beside a
/// control: nobody should be able to reach it through the board.
pub fn move_task(
    board: &Board,
    project: &str,
    id: &TaskId,
    to: TaskStatus,
    note: Option<&str>,
) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    crate::remote::moving::refuse_unsettled(&task.id)?;
    let moved = board
        // `MoveActor::Person` and not a parameter: see the command above.
        .move_task(&task.id, to, &MoveActor::Person, note, tervin_core::now())
        .map_err(|e| match e {
            tervin_work::WorkError::IllegalTransition { .. } => {
                CommandError::new("illegal_move", e)
            }
            other => CommandError::new("board_unwritable", other),
        })?;
    card(board, moved)
}

/// Take a card off the board, keeping everything it recorded.
pub fn archive_task(board: &Board, project: &str, id: &TaskId) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    let now = tervin_core::now();
    board
        .archive_task(&task.id, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(
        board,
        Task {
            archived_at: Some(now),
            updated_at: now,
            ..task
        },
    )
}

/// Remove a card and everything that hangs off it.
///
/// **Refused while an agent is working on it**, which is the accepted default's own
/// sentence. `live` is the set of Threads this window is running, so what the refusal
/// rests on is an observation rather than a guess. A Thread another Tervin runs is not in
/// it, and [`hold_task`] refuses that one.
///
/// Nothing outside the database is removed either way. A worktree the Task launched is on
/// disk and is the launch flow's to clean up, and the Ledger rows it caused are sealed. A run
/// on a host is not stopped either, which is what the sentence returned says.
pub fn delete_task(
    board: &Board,
    project: &str,
    id: &TaskId,
    live: &HashSet<ThreadId>,
    records: &Path,
) -> Result<Option<String>> {
    let _held = hold_task(board, &task_row(board, project, id)?.id)?;
    // Read under the hold, so a launch another Tervin finished claiming before it is seen.
    let task = task_row(board, project, id)?;
    crate::remote::moving::refuse_unsettled(&task.id)?;
    let claimed = task.thread_id.is_some() || arena::open_arena(board, &task.id)?.is_some();
    crate::containers::quarantine(records, &task.id, claimed)?;
    if let Some(thread) = task.thread_id.as_ref().filter(|id| live.contains(id)) {
        return Err(CommandError::new(
            "thread_running",
            format!(
                "Stop the agent first. Thread {thread} is working on {}, and deleting the \
                 Task would leave it running with nothing to report back to.",
                task.key
            ),
        ));
    }
    arena::refuse_a_live_lane(board, &task, live)?;
    // Read first: where the run is goes with the Task.
    let host_run = crate::remote::not_stopped(board, &task.id)?;
    board
        .delete_task(&task.id)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    Ok(host_run)
}

/// Replace a card's acceptance criteria with the list given.
///
/// **The moment a criterion was met is the board's and never the caller's.** `met` is a
/// boolean on the way in; a criterion that was already met keeps the timestamp it was met
/// at, and one that has just been met takes now. Letting a caller send the moment would
/// let a re-parse of a Spec file rewrite when something happened.
pub fn set_task_criteria(
    board: &Board,
    project: &str,
    id: &TaskId,
    drafts: &[CriterionDraft],
) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    let linking = drafts.iter().any(|d| link_of(d).is_some());
    // An imported Task is under no Spec of Tervin's: its criteria name its feature's `spec.md`,
    // which Tervin never saves a criterion out of, so there is no operation to hold.
    let feature = match linking && task.spec_id.is_none() {
        true => crate::speckit::criterion_ids(board, &task)?,
        false => None,
    };
    let (_operation, written) = match feature {
        Some(written) => (None, written),
        None => spec_links(board, project, task.spec_id.as_ref(), linking)?,
    };
    let links = checked_links(drafts, &written)?;
    let existing = board
        .criteria(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let now = tervin_core::now();

    let mut rows = Vec::with_capacity(drafts.len());
    for (draft, spec_criterion) in drafts.iter().zip(links) {
        let text = checked_criterion(&draft.text)?;
        let row_id = draft
            .id
            .clone()
            .unwrap_or_else(|| tervin_work::mint_id("crit"));
        let met_at = draft.met.then(|| {
            existing
                .iter()
                .find(|row| row.id == row_id)
                .and_then(|row| row.met_at)
                .unwrap_or(now)
        });
        rows.push(Criterion {
            id: row_id,
            task_id: task.id.clone(),
            text,
            test_name: draft.test_name.clone(),
            met_at,
            spec_criterion,
        });
    }

    board
        .set_criteria(&task.id, &rows)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(board, task)
}

/// The longest a Role's name may be.
///
/// Sixty because a name is drawn on one line in three places — the launch picker's row,
/// the Settings list, and the Block header the design labels `TESTER` — and none of them
/// is a paragraph. It is a bound on the *field* and not a claim about layout: what keeps a
/// long name from breaking a row is the row's own truncation, and what this stops is a
/// document being stored where a label goes. The design's own five are at most eight
/// characters, so the bound is seven times the longest thing anyone has asked for.
const MAX_ROLE_NAME: usize = 60;

/// The name a draft gives a Role, or the refusal.
///
/// Trimmed, because the unique key is `(project_root, name)` and `"Tester "` and `"Tester"`
/// are one name to a reader and two to SQLite: a person who typed a trailing space would
/// otherwise get a second Role they cannot tell from the first.
fn checked_role_name(name: &str) -> Result<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "empty_role_name",
            "A Role needs a name. The name is what a launch picker offers and what the \
             Block header shows, so a Role with none is one nobody can choose.",
        ));
    }
    if trimmed.chars().count() > MAX_ROLE_NAME {
        return Err(CommandError::new(
            "role_name_too_long",
            format!(
                "A Role's name is at most {MAX_ROLE_NAME} characters. It is drawn on one \
                 line beside a tile; what belongs in a longer text is the instructions."
            ),
        ));
    }
    // A launch seals the name into the Ledger, which refuses the byte it separates fields
    // with; refused here so no preview offers a launch the Ledger would then refuse.
    if trimmed.contains('\0') {
        return Err(CommandError::new(
            "role_name_unrecordable",
            "A Role's name cannot hold a NUL character: the Ledger records the name a Task \
             was launched under, and cannot record that one.",
        ));
    }
    Ok(trimmed.to_string())
}

/// The colour a draft gives a Role, or the refusal.
///
/// **Refused on write rather than stored and drawn as nothing.** `Role.colour` is a free
/// string in the model on the argument that a Role's accent is the user's where the chrome
/// tokens are the design system's, and it has exactly one reader: `ui/src/design/glow/
/// Select.tsx` sets it as an inline `background` beside the name. A value CSS cannot parse
/// yields no background at all — an invisible swatch, with nothing said about why — which
/// is a silent disabled control in miniature. So the form the editor offers is the form
/// the host accepts, and the refusal says which.
///
/// **A hex colour and not a `var(--tervin-…)` token name**, though the one reader would
/// expand either. Two reasons and the second is the load-bearing one: the model says a
/// Role's colour is the user's and the tokens are the design system's, and a token this
/// build does not define expands to nothing, which is the invisible swatch again wearing a
/// name that looks deliberate. Hex is also what a colour control produces.
///
/// Stored as it was typed, less the surrounding space. Case is not normalised: `#7C5CFF`
/// is what somebody pasted out of the design and it is not this module's to rewrite.
fn checked_colour(colour: &str) -> Result<String> {
    let trimmed = colour.trim();
    let digits = trimmed.strip_prefix('#').unwrap_or_default();
    // 3, 4, 6 and 8: the four lengths CSS hex notation has. The four-digit forms carry
    // alpha, which a swatch over a panel is entitled to want.
    let readable =
        matches!(digits.len(), 3 | 4 | 6 | 8) && digits.chars().all(|c| c.is_ascii_hexdigit());
    if !readable {
        return Err(CommandError::new(
            "bad_colour",
            format!(
                "{trimmed:?} is not a colour this build can draw. A Role's accent is a hex \
                 colour — #7C5CFF, #7c5cffcc or #abc — because the one place it is drawn \
                 sets it directly, and a value the drawing cannot read is a swatch that is \
                 simply not there."
            ),
        ));
    }
    Ok(trimmed.to_string())
}

/// A draft's tool words as kinds: a word outside the six is refused by name, and so is a
/// set without `read` (spec 012, plan.md A1, items 2 and 3). Nothing enforces the set yet
/// (plan.md D17); this decides only what is stored.
fn checked_tools(words: &[String]) -> Result<BTreeSet<ToolKind>> {
    let tools = words
        .iter()
        .map(|word| {
            serde_json::from_value(serde_json::Value::String(word.clone())).map_err(|_| {
                CommandError::new(
                    "unknown_tool_kind",
                    format!(
                        "{word:?} is not a tool kind this build knows. A Role's tools are \
                         read, edit, shell, web, mcp and subagent."
                    ),
                )
            })
        })
        .collect::<Result<BTreeSet<ToolKind>>>()?;
    if !tools.contains(&ToolKind::Read) {
        return Err(CommandError::new(
            "read_required",
            "Every Role holds read. ACP agents and Codex read files without asking Tervin, \
             so turning read off could not be held even once a Role's tools are enforced.",
        ));
    }
    Ok(tools)
}

/// A Role naming more skills than a host's whole catalogue budget holds is a list nobody
/// chose by hand. Codex keeps its list to 8,000 characters and a listing is about 100 tokens.
pub const MAX_ROLE_SKILLS: usize = 32;

fn checked_skills(names: &[String]) -> Result<Vec<String>> {
    let mut seen = HashSet::new();
    for name in names {
        if let Some(rule) = agent_runtime::skills::name_rule(name) {
            return Err(CommandError::new(
                "role_skills_refused",
                format!(
                    "The skill name {name:?} {rule}. Tervin's name rule is narrower than \
                     the Agent Skills specification."
                ),
            ));
        }
        if !seen.insert(name) {
            return Err(CommandError::new(
                "role_skills_refused",
                format!("This Role names the skill {name:?} twice."),
            ));
        }
        if seen.len() > MAX_ROLE_SKILLS {
            return Err(CommandError::new(
                "role_skills_refused",
                format!(
                    "Adding {name:?} would take this Role over its limit of {MAX_ROLE_SKILLS} skills."
                ),
            ));
        }
    }
    Ok(names.to_vec())
}

/// The glyph a save may write, or the refusal.
///
/// **A new Role must name one of the five, and a Role that has one never loses it.** The
/// store stays total either way — it has to, because it must be able to write a row from
/// schema 4 back unchanged — so which of the two rules binds is the command layer's, and
/// this is it.
///
/// The argument is what `None` *means*. It is the record that a row was written before the
/// column existed, which is a fact about this database's history; minting one for a Role
/// somebody is creating in front of a picker of five would manufacture that record for a
/// row whose author was present and could have answered. There is always an answer
/// available, too: `Custom` is the design's own escape hatch and choosing it is a choice,
/// which is the one thing `None` is not. `ui/src/lib/store.ts` refuses "a fifth role
/// meaning we could not say" in those words, and this is the same refusal one layer down
/// — the difference being that here it is `None` rather than `Custom` that would be the
/// lie, because a reader that cannot draw a tile draws none and says nothing at all.
///
/// So the third case is the one that matters: a Role that already has no glyph may be
/// saved again without one. Renaming, recolouring or binding a pre-schema-5 Role must not
/// force somebody to invent a shape for a row they did not write, and the editor draws
/// that option only for a Role that already has none, so nothing can newly acquire it.
fn checked_glyph(draft: Option<RoleGlyph>, existing: Option<&Role>) -> Result<Option<RoleGlyph>> {
    if draft.is_some() {
        return Ok(draft);
    }
    match existing {
        // Saving a row written before schema 5 back as it is: permitted, and the only way
        // such a Role is ever renamed or bound to a project.
        Some(role) if role.glyph.is_none() => Ok(None),
        Some(_) => Err(CommandError::new(
            "glyph_required",
            "This Role has a tile and cannot be saved without one. Removing it would leave \
             a Role that looks like one written before Tervin recorded a shape, which is a \
             claim about when the row was made rather than about what the Role is.",
        )),
        None => Err(CommandError::new(
            "glyph_required",
            "Pick a tile for this Role. The five are the shapes the interface can draw, \
             and Custom is the one for a Role none of the other four describes — a Role \
             with no tile at all is how this build records a Role written before it kept \
             one, and nothing new is allowed to look like that.",
        )),
    }
}

/// Every Role in this project, by name, with what deleting each would cost.
///
/// **A Role at the empty project root is in this list**, which is the store's decision and
/// is worth knowing here: such a Role was written before Roles were per project and was
/// offered at every launch on the machine, so listing it in every project is the reach it
/// had rather than a new claim. The row carries its empty root, so the editor can mark it
/// and say what saving it does.
///
/// One usage query per Role, for [`list_tasks`]'s reason: this is in-process SQLite over
/// an indexed column, and the round trip worth avoiding is the IPC one. A board with
/// enough Roles for this to matter is a board with more Roles than a picker can offer.
pub fn list_roles(board: &Board, project: &str) -> Result<Vec<RoleView>> {
    let roles = board
        .roles(project)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let mut out = Vec::with_capacity(roles.len());
    for role in roles {
        let usage = board
            .tasks_using_role(&role.id)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        out.push(RoleView {
            unreadable_rules: unreadable_rules(&role),
            role,
            usage: usage.into(),
        });
    }
    Ok(out)
}

/// Create or edit one of this project's Roles.
///
/// **One command rather than a create and an update**, which is ruling R15 and is
/// `spec_save`'s precedent. The store's write is a single upsert over every column, so two
/// commands would be two spellings of one write and the second would be free to omit a
/// column — which is the defect that was found in the plan's own first draft, where a
/// four-field payload silently emptied `handoff_rules` and `subagent_policy` on every
/// edit. A draft carries every column a person can set, so there is no partial form of
/// this call to get wrong.
///
/// **The row is read before it is written and that read is the scope check.**
/// `Store::role` is scoped by project, so an id belonging to another project's board is
/// not found, and the refusal does not say whether it exists elsewhere — the same sentence
/// [`task_row`] gives, for the same reason. Without the read this command would be a way
/// to *take* another project's Role: the store's upsert writes `project_root` from the row
/// it is given, deliberately, because that is the one route by which a pre-schema-5 Role
/// is bound to a project, and an unscoped edit would use it to rebind somebody else's.
///
/// The read is also where `created_at` comes from, which is the second half of the store's
/// own fix: the conflict clause no longer overwrites it, and the value written back here
/// is the value read out rather than a fresh one from the form.
pub fn save_role(
    board: &Board,
    project: &str,
    draft: &RoleDraft,
    now: Timestamp,
) -> Result<RoleView> {
    let name = checked_role_name(&draft.name)?;
    let colour = checked_colour(&draft.colour)?;

    let existing = match draft.id.as_deref() {
        None => None,
        Some(id) => {
            let id = RoleId::from_external(id);
            let found = board
                .role(project, &id)
                .map_err(|e| CommandError::new("board_unreadable", e))?;
            Some(found.ok_or_else(|| {
                CommandError::new(
                    "no_such_role",
                    format!("There is no Role {id} on this project's board."),
                )
            })?)
        }
    };
    let glyph = checked_glyph(draft.glyph, existing.as_ref())?;
    let tools = checked_tools(&draft.tools)?;
    let skills = checked_skills(&draft.skills)?;

    let role = Role {
        id: existing
            .as_ref()
            .map(|role| role.id.clone())
            .unwrap_or_else(RoleId::new),
        // The open project, on every save including an edit. A Role at the empty root is
        // bound to this project by being saved here, which is the only route to it.
        project_root: project.to_string(),
        name,
        colour,
        glyph,
        default_mode: draft.default_mode,
        // Verbatim, and bounded by nothing. These three are a document somebody typed
        // into their own board, not a label with a row to fit in, and a cap on any of
        // them would be a refusal at a length nobody can predict. What bounds the write
        // is that the only writer is this window.
        instructions: draft.instructions.clone(),
        handoff_rules: draft.handoff_rules.clone(),
        subagent_policy: draft.subagent_policy.clone(),
        tools,
        permission: draft.permission,
        skills,
        created_at: existing.as_ref().map_or(now, |role| role.created_at),
        updated_at: now,
    };

    let saved = match (&existing, &draft.opened) {
        (Some(_), Some(opened)) => board.save_role_over(&role, opened),
        _ => board.save_role(&role).map(|()| role),
    };
    let role = saved.map_err(|e| match e {
        // The one `Invalid` this write produces: `roles_project_name` is UNIQUE, and the
        // store's sentence already names the key it reports. A code of its own because
        // the editor has a use for the difference — it is a name to change, not a disk to
        // go looking at.
        tervin_work::WorkError::Invalid(message) => CommandError::new("role_name_taken", message),
        tervin_work::WorkError::RoleChanged => CommandError::new(
            "role_changed",
            "This Role was changed in another window after you opened it, in a field you \
             changed too, so nothing was saved. Copy what you want to keep, then open the \
             Role again to start from what is there now.",
        ),
        other => CommandError::new("board_unwritable", other),
    })?;

    let usage = board
        .tasks_using_role(&role.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok(RoleView {
        unreadable_rules: unreadable_rules(&role),
        role,
        usage: usage.into(),
    })
}

/// The rule lines [`tervin_work::coordinator::parse_rule`] cannot read, as it quotes them.
fn unreadable_rules(role: &Role) -> Vec<String> {
    role.handoff_rules
        .iter()
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| match tervin_work::coordinator::parse_rule(line) {
            tervin_work::coordinator::HandoffRule::Unreadable { text } => Some(text),
            tervin_work::coordinator::HandoffRule::To { .. } => None,
        })
        .collect()
}

/// Delete one of this project's Roles, and answer with what that cost.
///
/// **It does not refuse while Tasks hold the Role**, and that is the schema's decision
/// rather than this command's: `tasks.role_id` is `REFERENCES roles(id) ON DELETE SET
/// NULL` with `foreign_keys` on, so the Tasks keep everything except the Role. A stricter
/// policy here would also be inescapable in practice, because an archived Task keeps its
/// `role_id` and is off the board, so a refusal naming a count would often name cards the
/// person cannot open to change.
///
/// Consent moves in front of it instead: [`list_roles`] carries the prediction, the
/// interface states it in the confirmation, and the [`RoleUsageView`] returned here is
/// what the delete actually unassigned, counted inside the transaction that did it. The
/// caller reports *this* number afterwards, never the one it showed beforehand.
/// One project's board rules, in the order they act (spec 012, US6).
pub fn list_board_rules(board: &Board, project: &str) -> Result<Vec<tervin_work::BoardRule>> {
    board
        .board_rules(project)
        .map_err(|e| CommandError::new("board_unreadable", e))
}

/// Save a board rule from a person's draft, or say why not (IPC B5). The project, the
/// times and the trip are the host's; the store's refusals are sentences the row shows.
pub fn save_board_rule(
    board: &Board,
    project: &str,
    draft: &tervin_work::BoardRuleDraft,
    at: Timestamp,
) -> Result<tervin_work::BoardRule> {
    board
        .save_board_rule(project, draft, at)
        .map_err(|e| match e {
            tervin_work::WorkError::Invalid(why) => CommandError::new("board_rule_refused", why),
            tervin_work::WorkError::NotFound { .. } => CommandError::new(
                "no_such_rule",
                "There is no such rule on this project's board.",
            ),
            other => CommandError::new("board_unwritable", other),
        })
}

pub fn delete_role(board: &Board, project: &str, id: &RoleId) -> Result<RoleUsageView> {
    board
        .delete_role(project, id)
        .map(RoleUsageView::from)
        .map_err(|e| match e {
            // Either there is no such Role or it is another project's, and which one is a
            // fact about somebody else's board.
            tervin_work::WorkError::NotFound { .. } => CommandError::new(
                "no_such_role",
                format!("There is no Role {id} on this project's board."),
            ),
            other => CommandError::new("board_unwritable", other),
        })
}

/// Approve a proposed plan, filing every Task in it.
///
/// **The gate decides that the cards exist and the Spec decides where they land**, which
/// is ruling R5 read together with decision 25. `status_for` is the whole of that decision,
/// it lives in `tervin-work`, and it is asked inside the transaction that writes the rows.
///
/// Every title is checked before anything is written, so a plan with a blank line in it is
/// refused whole rather than filing the cards above it and stopping.
///
/// **`plan_id` is what makes approving twice file once.** The caller names the plan it is
/// approving, the first approval records that name, and every later one hands back the
/// cards the first made with [`PlanGateResult::replayed`] set. Without it a double click
/// files the whole plan twice and a retry after a partial failure files the prefix that
/// committed a second time. It is a parameter rather than something derived here because
/// the identity is a fact about the proposal, not about its text: the same plan proposed
/// again after an edit is a new plan, and two Threads proposing identical lists are two
/// plans. `ui/src/surfaces/specs` builds it from the Thread and the moment of the
/// `plan.proposed` event, which is append-only and so cannot be rewritten under it.
pub fn approve_plan_gate(
    board: &Board,
    project: &str,
    plan_id: &str,
    spec_id: Option<&SpecId>,
    tasks: &[ProposedTask],
) -> Result<PlanGateResult> {
    if plan_id.trim().is_empty() {
        return Err(CommandError::new(
            "no_plan_id",
            "This plan has no identity, so approving it twice would file it twice. The \
             caller names the plan it is approving.",
        ));
    }
    if tasks.is_empty() {
        return Err(CommandError::new(
            "empty_plan",
            "There is nothing in this plan to file. Approving an empty list would create \
             no Tasks and say it had.",
        ));
    }

    let blank = TaskDraft {
        spec_id: None,
        title: String::new(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    // A replay files nothing and hands back the first filing's cards, so its links are not
    // checked against a file that may have moved on since.
    let replay = board
        .plan_recorded(project, plan_id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let linking = !replay
        && tasks
            .iter()
            .flat_map(|proposed| &proposed.criteria)
            .any(|c| link_of(c).is_some());
    let (_operation, written) = spec_links(board, project, spec_id, linking)?;
    let cards = tasks
        .iter()
        .map(|proposed| {
            let title = checked_title(&proposed.title)?;
            Ok(NewCard {
                // Checked by the store inside the filing, and applied only by a new one.
                role_id: proposed.role_id.clone().map(RoleId::from_external),
                criteria: if replay {
                    Vec::new()
                } else {
                    new_criteria(&proposed.criteria, &written)?
                },
                ..new_card(title, &proposed.body, &blank)
            })
        })
        .collect::<Result<Vec<_>>>()?;

    let filed = board
        .file(&Filing {
            project_root: project,
            spec_id,
            plan_id: Some(plan_id),
            key_prefix: &key_prefix(project),
            actor: &MoveActor::Person,
            at: tervin_core::now(),
            cards: &cards,
        })
        .map_err(filing_failed)?;

    let mut created = Vec::with_capacity(filed.tasks.len());
    for task in filed.tasks {
        created.push(card(board, task)?);
    }
    Ok(PlanGateResult {
        created,
        status: filed.status,
        replayed: filed.replayed,
    })
}

/// The findings for a Spec, from the file and the joined questions.
///
/// Nothing here is inferred from the board's own state except the clash, which the
/// board is the only thing that can see: a Spec that is already approved reports the
/// same list as one that is not, because the list is about the document.
fn findings_for(
    parsed: &block_engine::ParsedSpec,
    snapshot: &Snapshot,
    questions: &[SpecQuestionView],
    clashing: &[String],
) -> Vec<Finding> {
    let mut out = Vec::new();

    if let Some(problem) = &snapshot.problem {
        out.push(Finding {
            kind: "file".to_string(),
            message: format!("This Spec's file could not be read: {problem}"),
            blocks_approval: true,
        });
        // Nothing below this line is knowable without the bytes, and reporting the
        // absence of every section of a file nobody read would be a list of guesses.
        return out;
    }

    if let Some(problem) = &parsed.frontmatter_problem {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: format!("The frontmatter did not parse: {problem}"),
            blocks_approval: true,
        });
    }

    if parsed.frontmatter.id.is_none() {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no id, so nothing in the file says which \
                      Spec it is; Tervin finds it by its path and its file name."
                .to_string(),
            blocks_approval: false,
        });
    }
    if !clashing.is_empty() {
        // Reported and not resolved, which is ruling R16's other half: two files
        // claiming one id is a fact about the repository, and picking a winner would
        // hand one Spec's review state to a copy nobody has read.
        out.push(Finding {
            kind: "identity".to_string(),
            message: format!(
                "Another file in this project claims the same frontmatter id: {}. \
                 Tervin keeps them apart by their file names and has changed neither.",
                clashing.join(", ")
            ),
            blocks_approval: false,
        });
    }

    if parsed.frontmatter.title.is_none() {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no title, so the board shows the file name."
                .to_string(),
            blocks_approval: false,
        });
    }
    if parsed.frontmatter.repos.is_empty() {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no repos, so a launch under this Spec has \
                      nowhere named to run."
                .to_string(),
            blocks_approval: false,
        });
    }
    if parsed.requirements.trim().is_empty() {
        out.push(Finding {
            kind: "section".to_string(),
            message: "There is no Requirements section, so this Spec says what to \
                      build nowhere."
                .to_string(),
            blocks_approval: false,
        });
    }
    if parsed.criteria.is_empty() {
        out.push(Finding {
            kind: "section".to_string(),
            message: "There are no acceptance criteria, so no card under this Spec can \
                      draw a progress bar: the criteria somebody writes are the only \
                      denominator there is."
                .to_string(),
            blocks_approval: false,
        });
    }
    if !parsed.raw.is_empty() {
        out.push(Finding {
            kind: "section".to_string(),
            message: format!(
                "{} line(s) of this file are under a heading Tervin does not read \
                 structurally. They are shown below exactly as written.",
                parsed.raw.len()
            ),
            blocks_approval: false,
        });
    }

    // The owner's decision of 2026-12-10 (#250): a question carries no id in the file, so its
    // text is all that joins it to its answer, and two of one text cannot be told apart.
    for text in doubled_questions(parsed) {
        out.push(Finding {
            kind: "question".to_string(),
            message: format!(
                "The question “{text}” is in the file more than once, so an answer to one \
                 cannot be told from an answer to the other. Reword one in the file."
            ),
            blocks_approval: true,
        });
    }
    for question in questions.iter().filter(|q| is_open(q)) {
        out.push(Finding {
            kind: "question".to_string(),
            // An agent's words are said to be its own (spec 032 FR-008).
            message: match question.source {
                DecisionSource::Orbit => {
                    format!("A question a Grill asked has no answer: {}", question.text)
                }
                _ => format!("One open question has no resolution: {}", question.text),
            },
            blocks_approval: true,
        });
    }

    out
}

// ------------------------------------------------------ the composed launch

/// T004's default, said in every container preview: nothing is mounted for git, and a
/// worktree's `.git` names a directory outside its checkout.
const GIT_IN_CONTAINER: &str =
    "git: not available inside the container; the repository's git directory is not mounted";
const COST_BASIS: &str =
    "Tervin does not estimate what a launch will cost. Usage shows what the agent reports.";

/// Why a container launch cannot take this profile's environment, or `None` (008 T048).
///
/// Each variable crosses into the container by name, `-e NAME`, so a name has to be one;
/// the refusal does not repeat it, because a malformed entry can hold a value. A `DOCKER_`
/// name is the docker client's own setting, which could move it off the pinned socket,
/// and is never the agent's.
fn container_env_refusal(profile: &agent_runtime::profile::AgentProfile) -> Option<String> {
    let is_variable = |name: &str| {
        let mut chars = name.chars();
        chars
            .next()
            .is_some_and(|c| c == '_' || c.is_ascii_alphabetic())
            && chars.all(|c| c == '_' || c.is_ascii_alphanumeric())
    };
    let names = profile.env.keys().chain(&profile.secrets_from_env);
    for name in names {
        if !is_variable(name) {
            return Some(format!(
                "Profile {} sets an environment entry whose name is not a variable name, \
                 which a container launch cannot pass by name. Fix it in Settings, or launch \
                 in a worktree.",
                profile.name
            ));
        }
        if name.starts_with("DOCKER_") {
            return Some(format!(
                "Profile {} sets {name}, a setting of the docker client rather than of the \
                 agent; a container launch reaches docker only through the socket Tervin \
                 pinned. Remove it from the profile, or launch in a worktree.",
                profile.name
            ));
        }
    }
    None
}

/// The one `Plan` a container launch of `tier` would run, or why there is none (008 T019).
///
/// Composed at preview, before the worktree exists: the mount is the checkout path with
/// its longest existing ancestor made canonical, so docker is told the path that will
/// exist, and the `uid:gid` is the repository's, which `attempt_launch` checks the new
/// checkout against. The image is the saved one's pinned id while its tag still names it
/// (T037), and each saved extra mount's source is made canonical, refused when it does not
/// resolve or reaches `git_dir`, and every one refused when that could not be found. Nothing
/// here runs docker.
#[allow(
    clippy::too_many_arguments,
    reason = "Each is a separate fact the Plan is composed from, and the preview holds them apart."
)]
fn container_plan(
    tier: Isolation,
    docker: &LaunchIsolation,
    profile: &agent_runtime::profile::AgentProfile,
    root: &Path,
    repo: &Path,
    git_dir: Option<&Path>,
    worktree: &Path,
    project_subdir: &Path,
    thread: &ThreadId,
) -> std::result::Result<agent_runtime::isolation::Plan, String> {
    use agent_runtime::isolation as iso;
    use std::os::unix::fs::MetadataExt;
    if let Some(hold) = iso::container_hold(&profile.runtime_id, &profile.binary) {
        return Err(hold.into());
    }
    let saved = crate::isolation_defaults::image(&docker.defaults, &docker.probe, root);
    if let Some(Err(why)) = saved {
        return Err(why);
    }
    if let Some(why) = iso::unmet(&docker.probe, tier) {
        return Err(why);
    }
    // Only this project's own saved selection names the image. The probe on `AppState`
    // answered for whichever project's saved tag it was last read with, so its image alone
    // is never this project's.
    let Some(Ok(image)) = saved else {
        return Err(iso::NO_IMAGE.into());
    };
    let Some(pinned) = docker.probe.pinned() else {
        return Err(iso::COULD_NOT_CHECK.into());
    };
    let agent = Path::new(&profile.binary)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| {
            format!(
                "Profile {} names no agent to run in the image",
                profile.name
            )
        })?;
    let owner = std::fs::metadata(repo)
        .map_err(|e| format!("the repository {} could not be read: {e}", repo.display()))?;
    let mount = iso::canonical_through_ancestor(worktree);
    let mut plan = iso::Plan {
        tier,
        docker: pinned,
        image,
        mounts: Vec::new(),
        network: iso::Network::Bridge,
        agent: agent.to_string(),
        uid: owner.uid(),
        gid: owner.gid(),
        name: None,
        labels: Vec::new(),
        // `join("")` would add a trailing separator the checkout's own path does not have.
        workdir: if project_subdir.as_os_str().is_empty() {
            mount.clone()
        } else {
            mount.join(project_subdir)
        },
    }
    .named("launch", thread.as_str());
    plan.add_mount(iso::Mount::same_path(mount, iso::Mode::Rw))?;
    let unfound = "Tervin could not find the repository's git directory, so it cannot tell \
                   whether an extra mount reaches it";
    for written in extra_mounts(docker) {
        let git_dir = git_dir.ok_or(unfound)?;
        if let Some(why) = iso::reaches_a_config_location(written, &docker.config_locations)
            .or_else(|| iso::reaches_the_git_directory(written, git_dir))
        {
            return Err(why);
        }
        let host = std::fs::canonicalize(&written.host)
            .map_err(|_| format!("the mount source {} does not exist", written.host.display()))?;
        plan.add_mount(iso::Mount {
            host,
            ..written.clone()
        })?;
    }
    for mount in &plan.mounts {
        if let Some(why) = iso::reaches_a_config_location(mount, &docker.config_locations)
            .or_else(|| git_dir.and_then(|g| iso::reaches_the_git_directory(mount, g)))
        {
            return Err(why);
        }
    }
    Ok(plan)
}

/// The saved extra mounts as the person wrote them, in the order the Plan mounts them.
fn extra_mounts(docker: &LaunchIsolation) -> &[agent_runtime::isolation::Mount] {
    docker
        .defaults
        .defaults()
        .map_or(&[], |d| d.extra_mounts.as_slice())
}

/// What the preview and the Ledger row say about `plan`, from it and from what the probe
/// and the observations said about the same destination, tier, image and agent.
fn isolation_detail(
    plan: &agent_runtime::isolation::Plan,
    docker: &LaunchIsolation,
    runtime_id: &str,
) -> IsolationDetail {
    // Each mount as the Plan holds it and, for an extra one, as it was written, so a link
    // cannot carry `~/.ssh` past the sentence.
    let spellings = plan.mounts.iter().chain(extra_mounts(docker));
    let probe = &docker.probe;
    let observed = docker.observations.iter().rev().find(|o| {
        o.destination == plan.docker.destination
            && o.tier == plan.tier
            && o.image_id == plan.image.digest
            && o.agent == plan.agent
    });
    let configured = match plan.tier {
        Isolation::Gvisor => probe.gvisor.clone(),
        _ => probe.container.clone(),
    };
    let read_for_this_agent = probe.agent.as_deref() == Some(plan.agent.as_str())
        && probe.image.as_ref().map(|i| &i.digest) == Some(&plan.image.digest);
    IsolationDetail {
        image: plan.image.tag.clone(),
        digest: plan.image.digest.clone(),
        destination: plan.docker.destination.sentence(),
        network: plan.network.sentence().into(),
        agent: plan.agent.clone(),
        agent_in_image: probe.agent_in_image.clone().filter(|_| read_for_this_agent),
        git: GIT_IN_CONTAINER.into(),
        gate_note: agent_runtime::isolation::gate_note(runtime_id).map(String::from),
        widened: {
            let mut widened: Vec<String> = spellings
                .filter_map(|m| {
                    agent_runtime::isolation::widens_reach(m)
                        .map(|why| format!("{}: {why}", m.host.display()))
                })
                .collect();
            widened.dedup();
            widened
        },
        level: match observed {
            Some(o) => o.level.clone(),
            // A Plan exists only where the probe found nothing in the way, so what is left to
            // say is which observation is missing: one made for this agent and image here.
            None if docker.observations.iter().any(|o| {
                o.tier == plan.tier && o.image_id == plan.image.digest && o.agent == plan.agent
            }) =>
            {
                tervin_core::CapabilityLevel::partial(
                    "observed earlier on another docker daemon, not through this socket",
                )
            }
            None => tervin_core::CapabilityLevel::partial(format!(
                "{}, which is configuration: not yet checked for {} in this image",
                configured
                    .note()
                    .unwrap_or("docker answered and the image is present"),
                plan.agent
            )),
        },
        evidence: observed.map(|o| Evidence {
            check: o.check.clone(),
            observed_at: o.observed_at.to_rfc3339(),
            destination: o.destination.sentence(),
        }),
    }
}

/// The submit-time check (008 T019): the retained Plan may be refused, never replaced. The
/// tier must still be offered by the probe as it is now, the daemon behind the pinned
/// socket must be the one the Plan names, and the image id must still be in its store.
fn plan_refusal(
    plan: &agent_runtime::isolation::Plan,
    profile: &agent_runtime::profile::AgentProfile,
    probe: &agent_runtime::isolation::Probe,
) -> Option<String> {
    use agent_runtime::isolation as iso;
    if let Some(hold) = iso::container_hold(&profile.runtime_id, &profile.binary) {
        return Some(hold.into());
    }
    if let Some(why) = iso::unmet(probe, plan.tier) {
        return Some(why);
    }
    let deadline = std::time::Instant::now() + iso::READ_DEADLINE;
    if let Err(why) = iso::check_destination(&plan.docker, deadline) {
        return Some(why);
    }
    let digest = &plan.image.digest;
    match iso::inspect_image(&plan.docker, digest, deadline) {
        Some(image) if &image.digest == digest => None,
        _ => Some(format!(
            "image {} ({digest}) is no longer in docker's local store",
            plan.image.tag
        )),
    }
}

/// Why a slice Task launches only on Claude Code (spec 021 US4).
pub(crate) const SLICE_HOST: &str = "Unknot's slice confinement runs in Claude Code hooks only.";

fn lifecycle_refusal(options: &agent_runtime::runtime::LaunchOptions) -> Option<String> {
    match &options.observed_termination {
        tervin_core::CapabilityLevel::Supported => None,
        capability => Some(capability.note().unwrap_or(
            "This runtime has not demonstrated termination for Board Stop, Approve and Reject. Use it in Threads instead.",
        ).to_owned()),
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchDraft {
    pub task_id: String,
    pub profile_id: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub role_id: Option<String>,
    pub isolation: Option<Isolation>,
    pub branch: Option<String>,
    pub base_branch: Option<String>,
    pub preview_id: Option<String>,
    /// Whether the person turned on Proofmesh's row (#339). Off unless they did.
    #[serde(default)]
    pub proofmesh: bool,
    /// A host from the person's ssh config to run on instead of this machine (spec 045).
    #[serde(default)]
    pub host: Option<crate::remote::HostDraft>,
    /// What the launch is for (spec 018 FR-004). Absent is a work launch.
    #[serde(default)]
    pub purpose: LaunchPurpose,
}

/// A work launch; a Grill: a read-only Thread asked Orbit's inquisition over the Task and its
/// Spec (spec 018 US1); or a handoff: the Task moves from the Thread that holds it to a new one
/// (spec 012 US4). A Clarify (spec 032 US4) has no Task and is `clarify::start`'s.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LaunchPurpose {
    #[default]
    Work,
    Grill,
    Handoff,
}

/// Whether a launched Thread keeps a record to resume from after a restart.
///
/// A container's Thread is not resumed on the host, where its checkout may still be written by
/// a container whose removal nothing has confirmed (055 review I1). A Grill's is not either: a
/// resume builds its config from the record, which carries no Grill refusals.
fn resumable(tier: Isolation, grill: bool) -> bool {
    tier == Isolation::Worktree && !grill
}

/// Orbit's inquisition, vendored because the schema is not in Orbit's plugin (spec 018).
const GRILL_PROCEDURE: &str = include_str!("../assets/orbit/inquisition-procedure.md");
const GRILL_SCHEMA: &str = include_str!("../assets/orbit/inquisitor-output.schema.json");
const GRILL_NO_SPEC: &str = "Grill needs a Spec to hang its questions on.";

/// The Grill's prompt: the Task as filed, the Spec's file as read, and Orbit's procedure and
/// schema. Unlike a work launch it carries the body, because the body is what is grilled; the
/// person reads all of it in the modal before anything is sent.
fn grill_prompt(task: &Task, criteria: &[Criterion], spec_path: &str, spec_text: &str) -> String {
    format!(
        "Grill this Task before it is launched. Read the repository; change nothing.\n\
         Task: {}: {}\nBody:\n{}\nCriteria:\n{}\n\
         Spec file {spec_path}, as read:\n{spec_text}\n\
         Procedure:\n{GRILL_PROCEDURE}\nSchema:\n{GRILL_SCHEMA}\n\
         When you are done, answer with one JSON object matching this schema.",
        task.key,
        task.title,
        task.body,
        criteria
            .iter()
            .map(|c| format!("- {}", c.text))
            .collect::<Vec<_>>()
            .join("\n"),
    )
}

/// What a Grill on `runtime_id` is held by, said on the preview. Claude Code refuses its own
/// tools by flag and Codex runs in its read-only sandbox; on any other host nothing Tervin holds
/// keeps the Thread read-only: what such an agent does without asking reaches no check (T011).
fn grill_note(runtime_id: &str) -> String {
    match runtime_id {
        agent_runtime::claude::RUNTIME_ID => {
            "Grill: Claude Code refuses its edit, shell and subagent tools for this Thread \
             (--disallowed-tools). MCP tools are not refused, and the Thread is not resumed \
             after Tervin restarts."
        }
        CODEX => {
            "Grill: Codex runs in its read-only sandbox for this Thread, and Tervin refuses each \
             command and file change it asks to make outside it. Inside it a command that only \
             reads runs without asking. MCP tools and Codex's own subagents are not held, and the \
             Thread is not resumed after Tervin restarts. If the app-server cannot start, the \
             Thread is not launched."
        }
        _ => {
            "Grill: observed, and read-only by prompt only. Tervin cannot refuse this host's \
             write tools yet."
        }
    }
    .into()
}

/// The Codex adapter's runtime id, which it exports no name for.
pub(crate) const CODEX: &str = "codex";

/// What a Grill on Codex may use: its Role's tools, or every kind, less the three that change
/// something or start another agent. Edit and shell both gone is what keeps Codex in its
/// read-only sandbox (`LaunchConfig::role_writes_nothing`).
pub(crate) fn grill_tools(
    role: Option<&Role>,
) -> std::collections::BTreeSet<tervin_core::ToolKind> {
    use tervin_core::ToolKind::{self, Edit, Shell, Subagent};
    let mut tools = role.map_or_else(|| ToolKind::ALL.into_iter().collect(), |r| r.tools.clone());
    tools.retain(|kind| !matches!(kind, Edit | Shell | Subagent));
    tools
}

/// What the arbiter holds a launched Thread's calls to: its Role, and for a Grill on Codex the
/// Grill's own narrower set.
pub fn role_hold(prepared: &PreparedLaunch) -> Option<crate::state::RoleHold> {
    let role = prepared.role.as_ref();
    if prepared.grill_spec.is_some() && prepared.profile.runtime_id == CODEX {
        return Some(crate::state::RoleHold {
            id: "grill".into(),
            name: "Grill".into(),
            tools: grill_tools(role),
        });
    }
    role.map(|role| crate::state::RoleHold {
        id: role.id.as_str().to_string(),
        name: role.name.clone(),
        tools: role.tools.clone(),
    })
}

/// Sanitized profile metadata: env and secret values never cross this command.
#[derive(Debug, Clone, Serialize)]
pub struct LaunchProfile {
    pub id: String,
    pub name: String,
    pub runtime_id: String,
    pub models: Vec<agent_runtime::runtime::LaunchChoice>,
    /// The runtime-wide list, for a model row that carries none of its own.
    pub efforts: Vec<agent_runtime::runtime::LaunchChoice>,
    /// The adapter's own sentence for an empty `models`, drawn where the picker would be.
    pub models_absent: Option<String>,
    pub default_model: Option<String>,
    pub located: Option<tervin_core::binaries::Located>,
    pub note: Option<String>,
    pub conversational: bool,
    pub lifecycle_unmet: Option<String>,
    /// The configured mode, which sets the runtime's own sandbox: a refresh that changes it
    /// holds Launch (#720).
    pub permission_mode: Option<String>,
}
#[derive(Debug, Clone, Serialize)]
pub struct LaunchRole {
    pub id: RoleId,
    pub name: String,
    pub colour: String,
    /// `None` for a Role written before glyphs were kept: the picker draws its name alone.
    pub glyph: Option<RoleGlyph>,
    pub default_mode: ExecutionMode,
    pub permission: PermissionLevel,
}
#[derive(Debug, Clone, Serialize)]
pub struct IsolationOption {
    pub value: Isolation,
    pub label: String,
    pub unmet: Option<String>,
}

/// What a container preview shows beside the mounts, derived from the retained `Plan` as
/// the argv is, and written into the Ledger row as the same value (008 T019, SC-002).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct IsolationDetail {
    /// The tag the image was chosen by.
    pub image: String,
    /// The image id the container starts from.
    pub digest: String,
    /// The pinned socket and the daemon's `ID`; never a place.
    pub destination: String,
    pub network: String,
    /// The executable the entrypoint names.
    pub agent: String,
    /// What the image printed for that agent's version, bounded; never a claim.
    pub agent_in_image: Option<String>,
    pub git: String,
    pub gate_note: Option<String>,
    /// One sentence per mount that reaches past a worktree.
    pub widened: Vec<String>,
    /// Observed or configured, never "approved".
    pub level: tervin_core::CapabilityLevel,
    /// What `level` rests on, and when.
    pub evidence: Option<Evidence>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Evidence {
    /// The check that produced the level.
    pub check: String,
    /// RFC 3339, when that check returned; not the preview's time.
    pub observed_at: String,
    /// The docker it ran against.
    pub destination: String,
}

/// What a launch reads about docker (008 T019): the probe and the observations `AppState`
/// holds, never a fresh probe, so a preview starts no container; where a container
/// launch's record is written; and the Claude configuration locations no mount may reach.
#[derive(Debug, Clone)]
pub struct LaunchIsolation {
    pub probe: agent_runtime::isolation::Probe,
    pub observations: Vec<agent_runtime::isolation::Observation>,
    pub records: PathBuf,
    pub config_locations: Vec<PathBuf>,
    /// This project's saved defaults as `isolation.toml` was read for this preview (T037).
    pub defaults: crate::isolation_defaults::Saved,
    /// Where the user's skills are read from for a Role that names some (spec 038). `None`
    /// reads none, so every name is unresolved: a test, or a machine with no home.
    pub skills_home: Option<PathBuf>,
    /// What picks the agent when the draft names no profile (spec 002).
    pub routing: LaunchRouting,
    /// Where Orbit's run records are, whose report a launch after a Send back carries (spec
    /// 028 T043). `None` reads none.
    pub orbit: Option<PathBuf>,
    /// The Threads whose session can still take a prompt, and where each works: a handoff waits
    /// for its maker's to end, for any other in the maker's checkout, and for any other started for
    /// the Task, which each is beside.
    pub live: Vec<(ThreadId, PathBuf, Option<TaskId>)>,
    /// The Tasks of [`AppState::unseen`].
    pub unseen: Vec<TaskId>,
    /// The packet of the Thread that holds the Task, for a handoff.
    pub packet: Option<crate::commands::TaskPacket>,
    /// What Clarifies asked about this project's spec-kit features (spec 032 US4): one left open
    /// refuses a launch of that feature's Tasks.
    pub clarify: crate::clarify::Asked,
    /// The Tasks that are the work of a leased SCF run (#328), each with where it starts.
    pub leased: Vec<crate::scf_runner::Leased>,
    /// The folder on another machine the Task belongs to, which has no copy here (spec 057). What
    /// a launch of any other Task reads of the project on this Mac is then not read.
    pub there: Option<crate::remote::board::There>,
}

/// What a launch in `root` routes by (spec 002): a consented `.tervin/routing.toml`'s rules
/// first (T029 as decided), then the person's `rules`. The repository's rules and the digest
/// retained beside them are from one read of the directory; `Unasked` and `Stale` pass none.
pub fn launch_routing(
    store: &block_engine::Store,
    root: &Path,
    rules: &[agent_runtime::routing::RoutingRule],
    default_profile: Option<&str>,
) -> LaunchRouting {
    let listing = block_engine::workspace_dir::discover(root);
    let proposed: Vec<_> = listing
        .entries
        .iter()
        .filter_map(|e| match &e.document {
            block_engine::Document::Routing(rules) => Some(rules),
            _ => None,
        })
        .flatten()
        .cloned()
        .collect();
    let consented = (!proposed.is_empty()
        && matches!(
            crate::state::read_consent(store, root, &listing.digest),
            crate::state::Consent::Given { .. }
        ))
    .then_some(listing.digest);
    let mut all = match consented {
        Some(_) => agent_runtime::routing::from_repository(&proposed),
        None => Vec::new(),
    };
    all.extend_from_slice(rules);
    LaunchRouting {
        rules: all,
        default_profile: default_profile.map(str::to_string),
        consented,
    }
}

/// The inputs `routing::route` reads beyond the Task and the profiles (spec 002).
#[derive(Debug, Clone, Default)]
pub struct LaunchRouting {
    /// In precedence order: a consented repository's rules, then the person's.
    pub rules: Vec<agent_runtime::routing::RoutingRule>,
    /// `agents.toml`'s `default_profile`.
    pub default_profile: Option<String>,
    /// The `.tervin/` digest the repository's rules were consented under, when any are in
    /// `rules`: the launch checks it again immediately before the agent starts.
    pub consented: Option<String>,
}

impl Default for LaunchIsolation {
    fn default() -> Self {
        Self {
            probe: agent_runtime::isolation::Probe::from_parts(
                tervin_core::binaries::Located::Unproven {
                    reason: NOT_PROBED.into(),
                },
                None,
                Vec::new(),
                None,
                None,
                None,
            ),
            observations: Vec::new(),
            records: agent_runtime::isolation::records_dir(),
            config_locations: config_locations(&[]),
            defaults: Default::default(),
            skills_home: None,
            routing: Default::default(),
            orbit: None,
            live: Vec::new(),
            unseen: Vec::new(),
            packet: None,
            clarify: Default::default(),
            leased: Vec::new(),
            there: None,
        }
    }
}

/// What a launch in the project at `root` reads about docker: the probe and observations
/// `AppState` holds, the Claude configuration locations its profiles name, and `root`'s
/// saved defaults as `isolation.toml` holds them now. The one place a preview and a submit
/// assemble it, so neither can launch without the project's own defaults.
pub fn launch_isolation(state: &AppState, root: &Path) -> LaunchIsolation {
    let mut docker = state.isolation.read().clone();
    docker.config_locations = config_locations(&state.profiles.read().profiles);
    docker.defaults = crate::isolation_defaults::read(&crate::isolation_defaults::path(), root);
    docker.skills_home = dirs::home_dir();
    docker.clarify = crate::clarify::asked(&state.work, &state.store, &project_key(root));
    docker.orbit = Some(tervin_core::paths::data_dir().join("orbit"));
    docker.leased = crate::scf_runner::leased(&state.store, crate::scf_runner::runner());
    docker.live = state
        .threads
        .read()
        .iter()
        .filter(|(_, runtime)| session_can_continue(runtime.session.as_ref()))
        .map(|(id, runtime)| {
            let cwd = runtime.placement.cwd().to_path_buf();
            (
                id.clone(),
                cwd,
                runtime.task_hold.as_ref().map(|h| h.task.clone()),
            )
        })
        .collect();
    let unseen = state.unseen.lock();
    docker.unseen = unseen.iter().map(|hold| hold.task.clone()).collect();
    docker
}

/// Docker before anything asked it: a preview runs no docker, so this is what both tiers
/// say until the probe has been read.
const NOT_PROBED: &str = "docker has not been checked since Tervin started";

/// `~/.claude`, `~/.claude.json`, and each directory a profile names by `CLAUDE_CONFIG_DIR`
/// (T003 as decided, "Every mount").
pub fn config_locations(profiles: &[agent_runtime::profile::AgentProfile]) -> Vec<PathBuf> {
    let named = profiles.iter().filter_map(|p| {
        p.env
            .get("CLAUDE_CONFIG_DIR")
            .filter(|dir| !dir.is_empty())
            .map(PathBuf::from)
    });
    match dirs::home_dir() {
        Some(home) => agent_runtime::isolation::claude_config_locations(&home, named),
        None => named.collect(),
    }
}
#[derive(Debug, Clone, Serialize)]
pub struct LaunchPreview {
    pub preview_id: String,
    pub task_id: TaskId,
    pub task_title: String,
    pub task_key: String,
    pub profiles: Vec<LaunchProfile>,
    pub roles: Vec<LaunchRole>,
    pub profile_id: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub role_id: Option<RoleId>,
    pub isolation: Isolation,
    pub branch: String,
    pub base_branch: String,
    pub base_sha: String,
    pub base_choices: Vec<String>,
    pub fetch_note: String,
    pub worktree: String,
    pub mounts: Vec<String>,
    /// Files the launch writes into the worktree before the agent starts, by path from the
    /// project's directory there. Empty when it writes none.
    pub writes: Vec<String>,
    /// `None` for the worktree tier. Derived from the retained `Plan`, as the argv is.
    pub isolation_detail: Option<IsolationDetail>,
    /// What set the tier, when anything but the Task did: the saved default, a consented
    /// `.tervin/Dockerfile`, the modal lowering it, or saved defaults that could not be read.
    pub isolation_note: Option<String>,
    pub cost_basis: String,
    pub isolation_options: Vec<IsolationOption>,
    pub prompt: String,
    pub launch_unmet: Option<String>,
    /// What the Role's permission level does not cover on this runtime, in the adapter's own
    /// words. `None` where the Role is held as the rules say, or the level covers everything.
    pub permission_note: Option<String>,
    /// How far the Task's token limit holds this launch, where it has one and it is not all
    /// of it.
    pub limit_note: Option<String>,
    pub approval_note: String,
    /// The pattern this launch runs under, as the coordinator reads the launched Role's
    /// rules (spec 012, IPC B2). A sentence to draw; nothing is chosen from it.
    pub pattern: tervin_work::coordinator::CoordinationPlan,
    /// The launched Role's tools and how this runtime holds them (spec 012 T021): drawn
    /// beside the pattern, and part of what a refresh must not change unread.
    pub tools: ToolLine,
    pub proofmesh: ProofmeshRow,
    /// Each skill the launched Role names, in its order, and whether the prompt names it.
    pub skills: Vec<LaunchSkill>,
    /// What a launch on a host sends, byte for byte; `None` for this machine (spec 045).
    pub host: Option<crate::remote::HostPreview>,
    /// Which agent and why (spec 002): drawn under the runtime line, never chosen from.
    pub route: Option<agent_runtime::routing::RouteDecision>,
    /// A Grill's hold on this host, in a sentence; `None` for a work launch.
    pub purpose_note: Option<String>,
}

/// One skill a launched Role names, and what became of it (spec 038, part D).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LaunchSkill {
    pub name: String,
    /// Named in the prompt: one of the user's own skills in a directory this host is
    /// documented to read, with no project folder of that name the host could load instead.
    pub resolved: bool,
    /// Why it is not, in a sentence.
    pub reason: Option<String>,
}

/// What resolving a Role's skills read: the answer drawn, and each resolved name's folder and
/// digest, kept off the wire so a folder replaced after the preview is a stale preview.
type SkillsSeen = (Vec<LaunchSkill>, Vec<String>);

/// Variables that move where a host reads the user's skills from, so that a profile setting
/// one makes the home Tervin read the wrong one to vouch for.
const MOVES_SKILLS_HOME: &[&str] = &["HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME"];

/// The variable that moves the host's home in the environment the agent will get: `env` is the
/// profile's resolved environment, an empty value a removal, and a variable it does not name
/// is inherited from `ambient` (diff review 4: a pass-through secret moves it too).
fn moved_home_var(
    env: &[(String, String)],
    ambient: impl Fn(&str) -> Option<std::ffi::OsString>,
) -> Option<&'static str> {
    MOVES_SKILLS_HOME.iter().copied().find(|var| {
        match env.iter().rev().find(|(name, _)| name == var) {
            Some((_, value)) => !value.is_empty(),
            // HOME as inherited is the home Tervin read.
            None => *var != "HOME" && ambient(var).is_some_and(|value| !value.is_empty()),
        }
    })
}

/// Resolve the skills a Role names for one host, from discovery under `home` and `project`.
///
/// A name resolves only to the user's own skill in a directory the host is documented to read.
/// Any folder of that name in a project directory the host reads, from `project` up to `top`,
/// leaves it unresolved, because a host may prefer the project's (Gemini CLI does) and a
/// project's skills are not named until consent to their bytes is built (review D-2). A
/// container or a profile that moves the host's home leaves every name unresolved, because the
/// host would not read the home Tervin read (review D-3).
fn resolve_skills(
    names: &[String],
    runtime_id: &str,
    home: Option<&Path>,
    project: &Path,
    top: &Path,
    contained: bool,
    env: &[(String, String)],
) -> SkillsSeen {
    use agent_runtime::skills::{discover, reaches_into, Scope, HOST_SKILL_DIRS};
    if names.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let rows: Vec<_> = HOST_SKILL_DIRS
        .iter()
        .filter(|row| row.runtime_id == runtime_id)
        .collect();
    let host = rows.first().map_or(runtime_id, |row| row.host);
    let blanket = if rows.is_empty() {
        Some(format!(
            "Tervin has not confirmed where {runtime_id} loads skills from."
        ))
    } else if contained {
        Some(
            "A container launch does not see your home directory, so Tervin cannot say the \
             host will find it."
                .to_string(),
        )
    } else if let Some(var) = moved_home_var(env, |var: &str| std::env::var_os(var)) {
        Some(format!(
            "This profile sets {var}, so {host} may read skills from somewhere other than the \
             directories Tervin read."
        ))
    } else if home.is_none() {
        Some("Tervin could not find your home directory, so it read none of your skills.".into())
    } else {
        None
    };
    let found = match (&blanket, home) {
        (None, Some(home)) => Some(discover(project, home)),
        _ => None,
    };
    let project_dirs: Vec<&str> = rows
        .iter()
        .filter(|row| row.scope == Scope::Project)
        .map(|row| row.dir)
        .collect();
    let mut digests = Vec::new();
    let said = names
        .iter()
        .map(|name| {
            let unresolved = |reason: String| LaunchSkill {
                name: name.clone(),
                resolved: false,
                reason: Some(reason),
            };
            let (Some(found), None) = (&found, &blanket) else {
                return unresolved(blanket.clone().unwrap_or_default());
            };
            // Only what this host reads (diff review 5), and a `SKILL.md` loose in such a
            // directory under any name, since the host loads it under the name it declares
            // (diff review 1).
            let in_project = found.skills.iter().any(|s| {
                s.scope == Scope::Project && s.name == *name && s.read_by.contains(&runtime_id)
            }) || found.problems.iter().any(|p| {
                p.scope == Scope::Project
                    && p.path.file_name() == Some(std::ffi::OsStr::new(name))
                    && p.path
                        .parent()
                        .is_some_and(|at| project_dirs.iter().any(|dir| at.ends_with(dir)))
            }) || project
                .ancestors()
                .take_while(|at| at.starts_with(top))
                .any(|at| {
                    project_dirs.iter().any(|dir| {
                        [name.as_str(), "SKILL.md"].iter().any(|entry| {
                            std::fs::symlink_metadata(at.join(dir).join(entry)).is_ok()
                        })
                    })
                });
            if in_project {
                return unresolved(format!(
                    "This project holds a skill folder named {name:?}, which {host} may load in \
                     place of yours, and a project's skills are not named until consent to their \
                     bytes is built."
                ));
            }
            let mine: Vec<_> = found
                .skills
                .iter()
                .filter(|s| s.scope == Scope::User && s.name == *name)
                .collect();
            let loadable: Vec<_> = mine
                .iter()
                .filter(|s| s.read_by.contains(&runtime_id))
                .collect();
            // Discovery judges against the opened project; a link into the clone above a nested
            // one is the clone's file all the same (diff review 2).
            if loadable.iter().any(|s| reaches_into(s, top)) {
                return unresolved(format!(
                    "Your {name:?} links into this repository, and a repository's files are \
                     not named as yours."
                ));
            }
            if loadable.is_empty() {
                return unresolved(match mine.first() {
                    Some(s) => format!(
                        "Found in ~/{}, which is not a directory {host} reads.",
                        s.dir
                    ),
                    None => format!("It was not found in a directory {host} reads."),
                });
            }
            digests.extend(
                loadable
                    .iter()
                    .map(|s| format!("{}:{}", s.folder.display(), s.digest)),
            );
            LaunchSkill {
                name: name.clone(),
                resolved: true,
                reason: None,
            }
        })
        .collect();
    (said, digests)
}

/// A Role's tools on the launch preview: the set, the kinds it lacks, and one sentence the
/// modal draws. No runtime's own note is quoted: each says more than holds under a Role
/// (replan-us3.md, IPC B3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ToolLine {
    pub kinds: Vec<tervin_core::ToolKind>,
    pub lacks: Vec<tervin_core::ToolKind>,
    pub line: String,
}

/// The tool line for `role` launched on `profile`.
pub fn tool_line(
    role: Option<&tervin_work::Role>,
    profile: &agent_runtime::profile::AgentProfile,
) -> ToolLine {
    use agent_runtime::{claude, codex, muse};
    use tervin_core::ToolKind;
    let Some(role) = role else {
        return ToolLine {
            kinds: Vec::new(),
            lacks: Vec::new(),
            line: "No Role: nothing is checked against a tool set.".into(),
        };
    };
    let kinds: Vec<ToolKind> = role.tools.iter().copied().collect();
    let lacks: Vec<ToolKind> = ToolKind::ALL
        .into_iter()
        .filter(|k| !role.tools.contains(k))
        .collect();
    let name = &role.name;
    let words = |set: &[ToolKind]| set.iter().map(|k| k.word()).collect::<Vec<_>>().join(", ");
    let held = if kinds.is_empty() {
        "no tools".to_string()
    } else {
        words(&kinds)
    };
    let mut line = format!("{name}: {held}.");
    if lacks.is_empty() {
        line.push_str(" This Role holds every kind; nothing is checked against it.");
        return ToolLine { kinds, lacks, line };
    }
    line.push_str(&format!(" Not in the {name} role: {}. ", words(&lacks)));
    // One fixed clause per path, never a runtime's own note: each of those says more than
    // holds under a Role (replan-us3.md, B3).
    let not_launched =
        "If the app-server cannot start, the Thread is not launched under this Role.";
    let runtime = profile.runtime_id.as_str();
    let clause = match runtime {
        claude::RUNTIME_ID => {
            "Tervin passes --disallowed-tools for the built-in tools of each kind \
            the Role lacks, and its PreToolUse hook refuses any call outside the Role, MCP tools \
            included; a launch whose hook cannot be installed is refused. Below Claude Code \
            2.1.295, or when Tervin could not read its version, a hook that fails does not block \
            the call; Claude Code's own checks still apply. A refusal by the Role is recorded as \
            enforced only where Claude Code is known to block it."
                .to_string()
        }
        "codex" if profile.permission_mode.as_deref() == Some(codex::runtime::EXEC_MODE) => {
            "This profile runs codex exec, which asks Tervin nothing, so it is not launched under \
             this Role."
                .to_string()
        }
        "codex"
            if !role.tools.contains(&ToolKind::Edit) && !role.tools.contains(&ToolKind::Shell) =>
        {
            format!(
                "Codex runs in its read-only sandbox for this Role, and Tervin refuses each \
                 command it asks to run outside it. What the sandbox allows, and MCP tools \
                 configured outside it, are not checked against the Role. {not_launched}"
            )
        }
        "codex" => format!(
            "Only commands Codex asks to run outside its sandbox reach the Role check, and Tervin \
             refuses those outside the Role; file changes, network and wider grants it asks about \
             are declined before it. What the sandbox allows, and MCP tools configured outside \
             it, are not checked against the Role. {not_launched}"
        ),
        muse::RUNTIME_ID => "Tervin cannot classify Muse's tools yet, so each call it asks Tervin \
            about is refused under this Role."
            .to_string(),
        _ => "Held for requests the agent sends to session/request_permission, for its file \
            writes and for the terminal commands it asks Tervin to run; what it does itself \
            without asking is not checked against the Role."
            .to_string(),
    };
    line.push_str(&clause);
    if runtime == claude::RUNTIME_ID {
        for tool in allowed_tools(&profile.args) {
            let base = tool.split('(').next().unwrap_or(&tool);
            let kind = agent_runtime::runtime::tool_kind(runtime, base);
            if kind.is_some_and(|k| role.tools.contains(&k)) {
                continue;
            }
            let how = match kind {
                Some(ToolKind::Mcp) => "Tervin's hook refuses it when Claude Code calls it.",
                Some(_) => "Tervin also passes it as disallowed, and its hook refuses it.",
                None => "Tervin cannot classify it, and its hook refuses it.",
            };
            line.push_str(&format!(
                " This profile passes --allowed-tools {tool}, which the {name} role does not hold; {how}"
            ));
        }
    }
    ToolLine { kinds, lacks, line }
}

/// The tool names a Claude profile's `args` allow, in either spelling of the flag: each
/// value up to the next flag, split on commas and spaces as Claude Code reads them.
fn allowed_tools(args: &[String]) -> Vec<String> {
    let mut tools = Vec::new();
    let mut taking = false;
    for arg in args {
        // Only a flag's own `=`: a value such as `Bash(echo MODE=test)` carries one too.
        let joined = arg
            .strip_prefix("--allowed-tools=")
            .or_else(|| arg.strip_prefix("--allowedTools="));
        let value = if let Some(value) = joined {
            taking = false;
            value
        } else if arg == "--allowed-tools" || arg == "--allowedTools" {
            taking = true;
            continue;
        } else if arg.starts_with('-') {
            taking = false;
            continue;
        } else if taking {
            arg.as_str()
        } else {
            continue;
        };
        tools.extend(split_tools(value));
    }
    tools
}

/// Splits on commas and on spaces outside parentheses, so `Bash(git *)` stays whole.
fn split_tools(value: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut depth = 0usize;
    let mut word = String::new();
    for c in value.chars() {
        match c {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            ',' | ' ' if depth == 0 => {
                if !word.is_empty() {
                    out.push(std::mem::take(&mut word));
                }
                continue;
            }
            _ => {}
        }
        word.push(c);
    }
    if !word.is_empty() {
        out.push(word);
    }
    out
}

/// Proofmesh's row in the launch modal (#339). Never on unless the person turns it on, and
/// what it adds is a flag or a session entry for this launch, never a line in the agent's
/// own configuration: silently changing an agent's tools is not something Tervin does.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ProofmeshRow {
    /// Whether the row can be turned on; `note` says why not where it cannot.
    pub available: bool,
    pub note: String,
    /// What turning it on adds to this launch, word for word; `None` while it is off.
    pub adds: Option<String>,
}

/// The opaque ticket retains what was reviewed, including the effective profile.
/// It is never serialized: profile env may contain secrets. Only `view` crosses IPC.
#[derive(Clone)]
pub struct PreparedLaunch {
    pub view: LaunchPreview,
    /// Every local branch there was, where the view offers a handoff only its maker's.
    taken_branches: HashSet<String>,
    pub profile: agent_runtime::profile::AgentProfile,
    draft: LaunchDraft,
    pub(crate) task: Task,
    pub(crate) criteria: Vec<Criterion>,
    pub(crate) approved_hash: Option<String>,
    spec_path: Option<String>,
    notes_path: String,
    /// The approved notes the preview counted, which the launch renders or refuses.
    notes: Vec<tervin_work::MemoryNote>,
    review_note: Option<String>,
    /// Orbit's report on the work that came back, as the preview rendered it.
    orbit_packet: Option<String>,
    /// The person's answers on the Task and its Spec, read once at preview so the prompt
    /// sent is the prompt shown (spec 032).
    decisions: Vec<(String, String)>,
    /// The Role the preview resolved, as it read it; `None` where the launch has none.
    pub(crate) role: Option<Role>,
    /// The Role's skills as the preview resolved them.
    skills: SkillsSeen,
    repo: PathBuf,
    /// The ref `view.base_sha` was read from, so the launch can read it again.
    base_ref: String,
    project_subdir: PathBuf,
    pub thread_id: ThreadId,
    env: Vec<(String, String)>,
    runtime: Option<Arc<dyn agent_runtime::runtime::AgentRuntime>>,
    /// The server the person chose to give this launch, as the preview showed it.
    offered_mcp: Option<agent_runtime::mcp::OfferedServer>,
    lifecycle_unmet: Option<String>,
    /// The one value a container launch is composed from: the argv, the Task's and the
    /// placement's tier and the Ledger's detail are derived from it, and the submit never
    /// composes another. `None` for a worktree launch.
    pub plan: Option<agent_runtime::isolation::Plan>,
    /// Each saved extra mount's source as written, in the Plan's order after the worktree's,
    /// so the submit can resolve it again and refuse one that moved.
    mount_sources: Vec<PathBuf>,
    /// Who the launch Run names: the person, unless the control socket asked (spec 040 T020)
    /// or a routine fired (spec 030).
    launched_by: block_engine::run::Actor,
    /// The routine this launch is a fire of, as it was read when it fired. The launch is
    /// refused where it no longer stands.
    routine: Option<tervin_work::Routine>,
    /// The project and the `.tervin/` digest a repository's routing rules were consented
    /// under, when the route rests on them (spec 002, B2).
    routing_consented: Option<(PathBuf, String)>,
    /// A Grill's Spec file as the preview read it, so the prompt sent is the one shown.
    grill_spec: Option<String>,
    /// Which lane of an arena this is; `None` for an ordinary launch (spec 031).
    lane: Option<arena::Seat>,
    /// What a handoff hands on, and from which Thread; `None` for every other launch.
    handoff: Option<crate::commands::TaskPacket>,
    /// The SCF lease the preview read, whose commit it starts from and whose text it sends.
    leased: Option<crate::scf_runner::Leased>,
}

impl PreparedLaunch {
    /// Who the launch Run will name.
    pub fn launched_by(&self) -> &block_engine::run::Actor {
        &self.launched_by
    }

    /// The same launch, asked by a tool over the control socket: `tool` is its self-report.
    #[must_use]
    pub fn launched_by_external(mut self, tool: &str) -> Self {
        self.launched_by = block_engine::run::Actor::External {
            tool: tool.to_string(),
        };
        // Nobody was shown this prompt, and Orbit's report goes only where a person read it.
        self.orbit_packet = None;
        self
    }

    /// The same launch, made by a routine with nobody pressing (spec 030).
    #[must_use]
    pub fn launched_by_routine(mut self, routine: &tervin_work::Routine) -> Self {
        self.launched_by = block_engine::run::Actor::Trigger {
            name: routine.name.clone(),
        };
        self.routine = Some(routine.clone());
        // As for a tool's: nobody was shown it.
        self.orbit_packet = None;
        self
    }

    /// The Task as the preparation read it, which is the row the launch claims.
    pub fn task(&self) -> &Task {
        &self.task
    }

    /// Who a handoff takes the Task from, as the preview read it.
    fn handed_from(&self) -> Option<tervin_core::work::Holder> {
        self.handoff
            .as_ref()
            .map(|packet| tervin_core::work::Holder {
                thread: packet.from.clone(),
                branch: self.task.branch.clone(),
                worktree: self.task.worktree.clone(),
            })
    }

    /// The Role the Task was held under as the preview read it.
    fn maker_name(&self, board: &Board) -> Result<Option<String>> {
        let Some(id) = &self.task.role_id else {
            return Ok(None);
        };
        Ok(board
            .roles(&self.task.project_root)?
            .into_iter()
            .find(|role| &role.id == id)
            .map(|role| role.name))
    }

    /// Who the card's move into In progress is recorded as.
    pub(crate) fn mover(&self) -> MoveActor {
        match (&self.routine, &self.launched_by) {
            (Some(routine), _) => MoveActor::Automation {
                rule_id: routine.id.clone(),
            },
            (None, block_engine::run::Actor::External { tool }) => {
                MoveActor::External { tool: tool.clone() }
            }
            _ => MoveActor::Person,
        }
    }

    /// The adapter [`launch_prepared`] will launch, once [`prepare_launch`] attached one.
    pub fn runtime(&self) -> Option<&dyn agent_runtime::runtime::AgentRuntime> {
        self.runtime.as_deref()
    }
}

/// Whether a routine's launch may still go ahead: the routine is on and is the one that was
/// read, and its Task is still in Ready for agent. Asked with [`routing_still_consented`] just
/// before the agent starts, because the fetch and the checkout before it take long enough for a
/// person to turn the switch off or take the card out. A person's own launch asks neither.
pub fn routine_still_stands(board: &Board, prepared: &PreparedLaunch) -> Result<()> {
    let Some(routine) = &prepared.routine else {
        return Ok(());
    };
    if !board.routine_stands(routine)? {
        return Err(CommandError::new(
            "routine_off",
            "The routine was turned off or changed while it was firing. Nothing was started.",
        ));
    }
    let status = board.task(&prepared.task.id)?.map(|task| task.status);
    if status != Some(TaskStatus::ReadyForAgent) {
        return Err(CommandError::new(
            "routine_task",
            "It was taken out of Ready for agent while it was being launched. Nothing was started.",
        ));
    }
    Ok(())
}

/// [`routine_still_stands`], and the project it is of is still the open one: nobody pressed
/// here, so nobody chose to have it start behind the project they moved to.
pub fn routine_may_start(state: &AppState, prepared: &PreparedLaunch) -> Result<()> {
    if prepared.routine.is_some()
        && prepared.task.project_root != project_key(&state.project_root())
    {
        return Err(CommandError::new(
            "stale_preview",
            "Another project was opened while this was being launched. Nothing was started.",
        ));
    }
    routine_still_stands(&state.work, prepared)
}

/// Tickets survive out-of-order completion of previews for the same Task. The
/// bound prevents abandoned requests retaining profile snapshots forever. Thirty-two exceeds simultaneous visible
/// dialogs (one), allowing independent in-flight previews without unbounded growth.
#[derive(Default)]
pub struct Launches(parking_lot::Mutex<Vec<PreparedLaunch>>);
impl Launches {
    pub fn remember(&self, prepared: PreparedLaunch) {
        const MAX_PREVIEWS: usize = 32;
        let mut held = self.0.lock();
        if held.len() >= MAX_PREVIEWS {
            held.remove(0);
        }
        held.push(prepared);
    }
    /// Drop the previews holding a packet of a Thread whose record is gone, however it went.
    pub fn forget_packets(&self, store: &block_engine::Store) {
        self.0.lock().retain(|held| {
            held.handoff
                .as_ref()
                .is_none_or(|packet| store.thread_exists(&packet.from).unwrap_or(false))
        });
    }
    /// The packet the newest preview of a handoff from `from` was drawn with.
    fn packet(&self, from: &ThreadId) -> Option<crate::commands::TaskPacket> {
        let held = self.0.lock();
        let mut packets = held.iter().rev().filter_map(|held| held.handoff.as_ref());
        packets.find(|packet| &packet.from == from).cloned()
    }
    pub fn take(&self, draft: &LaunchDraft, root: &Path) -> Result<PreparedLaunch> {
        self.take_of(draft, &project_key(root))
    }
    /// [`Self::take`], by the id the board holds the project under.
    pub(crate) fn take_of(&self, draft: &LaunchDraft, project: &str) -> Result<PreparedLaunch> {
        let mut held = self.0.lock();
        let at = held
            .iter()
            .position(|entry| Some(&entry.view.preview_id) == draft.preview_id.as_ref())
            .ok_or_else(|| {
                CommandError::new(
                    "stale_preview",
                    "This launch preview expired or was already submitted. Preview again.",
                )
            })?;
        let mut asked = draft.clone();
        asked.preview_id = None;
        // The disconnect setting is the app's, put into the held draft from the store; the
        // window's never carries it.
        if let (Some(asked), Some(held)) = (asked.host.as_mut(), held[at].draft.host.as_ref()) {
            asked.disconnect = held.disconnect;
        }
        if held[at].draft != asked || held[at].task.project_root != project {
            return Err(CommandError::new(
                "stale_preview",
                "The project or launch fields changed. Preview again.",
            ));
        }
        Ok(held.remove(at))
    }
}

/// A Planner's plan opens its Spec's Plan gate (spec 012, T045's answer).
///
/// The event pump hands every event a launched Thread emits here; anything but a
/// `plan.proposed` asks nothing. A Thread no Task under a supervised Spec holds opens
/// nothing, and neither does a plan while that Spec's gate is already open.
pub fn observe_planner(
    board: &Board,
    thread: &ThreadId,
    event: &tervin_core::TervinEvent,
) -> Result<Option<tervin_work::GateRequest>> {
    let tervin_core::EventPayload::PlanProposed { steps, .. } = &event.payload else {
        return Ok(None);
    };
    // A list with something done is the agent keeping its place, not asking for a yes.
    if steps
        .iter()
        .any(|step| step.status == Some(tervin_core::events::StepStatus::Completed))
    {
        return Ok(None);
    }
    board
        .open_plan_gate(thread, tervin_core::now())
        .map_err(|e| CommandError::new("board_unwritable", e))
}

/// Name the exact commit the launch will check out, from what is already on disk. A
/// preview reaches no remote: it runs on every change to the form, and a fetch is an
/// outbound call nobody pressed a button for. `attempt_launch` fetches, and refuses a
/// base that is no longer this commit. The tracking ref is named explicitly: a fetch
/// does not advance the local branch.
/// Nothing here reads Spec contents; the approval's snapshot digest is the cause.
#[allow(
    clippy::too_many_arguments,
    reason = "Explicit stores and roots let tests use real temporary Git and SQLite without opening the user's application state."
)]
pub fn preview_launch(
    board: &Board,
    git: &git_service::GitService,
    root: &Path,
    worktrees: &Path,
    profiles: &[agent_runtime::profile::AgentProfile],
    options: &std::collections::HashMap<String, agent_runtime::runtime::LaunchOptions>,
    draft: &LaunchDraft,
    docker: &LaunchIsolation,
) -> Result<PreparedLaunch> {
    let there = docker.there.as_ref();
    let task = task_row(
        board,
        &there.map_or_else(|| project_key(root), |there| there.project.clone()),
        &TaskId::from_external(&draft.task_id),
    )?;
    let spec = spec_in_project(
        board,
        &task.project_root,
        task.spec_id.as_ref().map(SpecId::as_str),
    )?;
    let criteria = board.criteria(&task.id)?;
    let (project, repo, project_subdir) = if there.is_some() {
        Default::default()
    } else {
        let project = root.canonicalize()?;
        let repo = git
            .repo_root(&project)
            .ok_or_else(|| {
                CommandError::new(
                    "not_a_repository",
                    "This project has no Git repository to launch from.",
                )
            })?
            .canonicalize()?;
        let project_subdir = project
            .strip_prefix(&repo)
            .map_err(|_| {
                CommandError::new(
                    "project_escape",
                    "The selected project is not inside its Git repository.",
                )
            })?
            .to_path_buf();
        (project, repo, project_subdir)
    };
    let handing = draft.purpose == LaunchPurpose::Handoff;
    if handing {
        // Its maker is no Thread of this window: Tervin has no record of what it did to pass on,
        // and cannot see it stop.
        if let Some(on) = board.remote_run(&task.id)? {
            return Err(CommandError::new(
                "no_handoff",
                format!(
                    "This Task's agent ran on {}, and only a Thread on this Mac is handed on. \
                     Fetch its branch and decide it in Review.",
                    on.alias
                ),
            ));
        }
    }
    let mut branches = match there {
        Some(_) => Vec::new(),
        None => git.branches(root)?,
    };
    let branch_names: HashSet<String> = branches.iter().map(|b| b.name.clone()).collect();
    if handing {
        // The maker's branch is the one base a handoff has, so it is the one choice drawn.
        branches.retain(|b| Some(&b.name) == task.branch.as_ref());
        if branches.is_empty() {
            return Err(CommandError::new(
                "no_handoff",
                "This Task has no branch of its own yet, so there is no work to hand off.",
            ));
        }
    }
    let leased = docker.leased.iter().find(|l| l.task == task.id).cloned();
    // SCF chose the commit a leased run starts from, and refuses work that does not hold it. A
    // handoff goes on from the maker's branch, which does.
    let start = leased.as_ref().filter(|_| !handing);
    let (base_name, reference, base_sha, fetch_note) = if let Some(there) = there {
        // Not the branch's name there: the Run records this, and that is text read on a host (Q7).
        let head = "HEAD".to_string();
        (head.clone(), head, there.sha.clone(), there.words.clone())
    } else if let Some(run) = start {
        let sha = git.resolve_commit(root, &run.base_commit).map_err(|_| {
            CommandError::new(
                "base_required",
                format!(
                    "SCF starts this run from {}, and this project does not have that commit. \
                     Fetch it, then launch.",
                    run.base_commit
                ),
            )
        })?;
        let note = format!(
            "SCF run {} starts from this commit of {}, whatever that branch is at now.",
            run.run_id, run.base_branch
        );
        (run.base_branch.clone(), run.base_commit.clone(), sha, note)
    } else {
        let chosen_base = draft
            .base_branch
            .as_deref()
            .filter(|s| !handing && !s.trim().is_empty())
            .or_else(|| task.branch.as_deref().filter(|_| handing))
            .or_else(|| {
                ["main", "master"]
                    .into_iter()
                    .find(|name| branches.iter().any(|b| b.name == *name))
            })
            .ok_or_else(|| {
                CommandError::new(
                    "base_required",
                    "No main or master base exists. Choose a base branch before launching.",
                )
            })?;
        let base = branches
            .iter()
            .find(|b| b.name == chosen_base)
            .ok_or_else(|| {
                CommandError::new("base_required", "Choose an existing local base branch.")
            })?;
        let reference = if handing {
            // What the maker committed here, not what a remote of the same name was last seen at.
            None
        } else {
            git.upstream_ref(root, &base.name)?
        }
        .unwrap_or_else(|| format!("refs/heads/{}", base.name));
        let base_sha = git.resolve_commit(root, &reference)?;
        let fetch_note = if handing {
            format!("Cut from the last commit on {}, this Task's own branch. Nothing is fetched. The launch stops if that branch has moved.", base.name)
        } else {
            format!("A preview does not fetch. Using {reference} as last fetched; the launch fetches the configured remotes first and stops if this base has moved.")
        };
        (base.name.clone(), reference, base_sha, fetch_note)
    };
    let base_choices = match start {
        _ if there.is_some() => vec![base_name.clone()],
        Some(run) => vec![run.base_branch.clone()],
        None => branches.iter().map(|b| b.name.clone()).collect(),
    };
    // Each id once, as its first profile in file order: every lookup by id, this one's
    // included, takes the first, so a second row sharing the id is a control that never
    // takes effect (#258). Settings still lists it, marked shadowed.
    let mut seen = std::collections::HashSet::new();
    let profiles: Vec<_> = profiles
        .iter()
        .filter(|p| seen.insert(p.id.as_str()))
        .collect();
    // Unknot holds an agent to its slice through Claude Code's hooks and no other agent's.
    let slice = crate::unknot::slice_of(&task.body).is_some();
    let claude = |runtime: &str| runtime == agent_runtime::claude::RUNTIME_ID;
    if slice && !profiles.iter().any(|p| claude(&p.runtime_id)) {
        return Err(CommandError::new("no_profile", SLICE_HOST));
    }
    let profile_views: Vec<_> = profiles
        .iter()
        .map(|p| {
            let conversational = p.endpoint.is_some();
            // In the profile's own environment, as the adapter's spawn resolves it: the Task's
            // assembly starts the path found here (#221).
            let env = p.resolved_env();
            let located =
                (!conversational).then(|| tervin_core::binaries::locate_for(&p.binary, &env));
            let lifecycle_unmet = (slice && !claude(&p.runtime_id))
                .then(|| SLICE_HOST.to_string())
                .or_else(|| options.get(&p.runtime_id).and_then(lifecycle_refusal));
            let note = lifecycle_unmet.clone().or_else(|| {
                located
                    .as_ref()
                    .and_then(|found| tervin_core::binaries::note_for(found, &p.binary, &env))
            });
            let mut models = options
                .get(&p.runtime_id)
                .map(|o| o.models.clone())
                .unwrap_or_default();
            // A configured model is a real profile value even when an adapter has no
            // catalogue. Naming it adds no claim that a provider reported a model list.
            if let Some(model) = p.model.as_ref().filter(|s| !s.trim().is_empty()) {
                if !models.iter().any(|m| &m.value == model) {
                    models.push(
                        agent_runtime::runtime::LaunchChoice::new(model, model)
                            .with_note("Configured in this profile"),
                    );
                }
            }
            LaunchProfile {
                id: p.id.clone(),
                name: p.name.clone(),
                runtime_id: p.runtime_id.clone(),
                models,
                efforts: options
                    .get(&p.runtime_id)
                    .map(|o| o.efforts.clone())
                    .unwrap_or_default(),
                models_absent: options
                    .get(&p.runtime_id)
                    .and_then(|o| o.models_absent.clone()),
                default_model: p.model.clone(),
                located,
                note,
                conversational,
                lifecycle_unmet,
                permission_mode: p.permission_mode.clone(),
            }
        })
        .collect();
    // The same decision `tervin route` makes, from the candidates the picker offers: the
    // person's pick when there is one, else the rules, else `default_profile` (spec 002).
    // A slice Task is routed among Claude Code's alone; a pick of another is shown why not.
    let candidates: Vec<_> = profile_views
        .iter()
        .filter(|p| !slice || claude(&p.runtime_id) || draft.profile_id.as_ref() == Some(&p.id))
        .map(|p| agent_runtime::routing::Candidate {
            profile_id: p.id.clone(),
            runtime_id: p.runtime_id.clone(),
            name: p.name.clone(),
            binary: profiles
                .iter()
                .find(|q| q.id == p.id)
                .map_or_else(String::new, |q| q.binary.clone()),
            located: p.located.clone(),
        })
        .collect();
    let mut route = agent_runtime::routing::route(&agent_runtime::routing::RouteInput {
        title: &task.title,
        body: &task.body,
        category: None,
        explicit: draft
            .profile_id
            .as_deref()
            .map(agent_runtime::routing::Explicit::Profile),
        rules: &docker.routing.rules,
        default_profile: docker.routing.default_profile.as_deref(),
        candidates: &candidates,
    })
    .ok_or_else(|| {
        CommandError::new(
            "no_profile",
            "Choose an agent profile in Settings before launching.",
        )
    })?;
    let profile = profiles
        .iter()
        .find(|p| p.id == route.profile_id)
        .map(|p| (*p).clone())
        .ok_or_else(|| CommandError::new("no_profile", "The selected profile disappeared."))?;
    let selected = profile_views
        .iter()
        .find(|p| p.id == profile.id)
        .ok_or_else(|| CommandError::new("no_profile", "The selected profile disappeared."))?;
    if slice && !route.warnings.is_empty() {
        // Its own words say no profile runs the rule's agent, and one may: it was not offered.
        route.warnings = vec![format!(
            "A routing rule for another agent matched and was skipped. {SLICE_HOST}"
        )];
    }
    // Said on the PATH the profile's own environment sets, as the picker says it.
    route.unavailable = selected
        .located
        .as_ref()
        .filter(|found| found.path().is_none())
        .and_then(|found| {
            tervin_core::binaries::note_for(found, &profile.binary, &profile.resolved_env())
        });
    let model = draft
        .model
        .clone()
        .or_else(|| profile.model.clone())
        .filter(|s| !s.trim().is_empty());
    // Not trimmed or case-folded: `" high "` and `"HIGH"` are in no list, so both are refused.
    let effort = draft.effort.clone().filter(|s| !s.trim().is_empty());
    // The precedence rule (T037): the modal's choice, else the highest of the Task's tier,
    // the saved default and a consented `.tervin/Dockerfile`'s proposal.
    let decided =
        crate::isolation_defaults::tier(draft.isolation, task.isolation, &docker.defaults, root);
    let isolation = decided.tier;
    let role_id = match draft.role_id.as_deref() {
        // The modal's selected Role tile pressed off: no Role, and the launch records none on
        // the Task, as picking another Role records that one. Absent still means the Task's
        // own (spec 005 T016).
        Some("") => None,
        Some(id) => Some(RoleId::from_external(id)),
        None if handing => None,
        None => task.role_id.clone(),
    };
    // The Task's own project and not `project_key(root)`, though `task_row` above looked
    // the card up by that and the two are the same string here. It is the value the Spec
    // was fetched with two statements up, and reading the scope off the row the picker is
    // being built for is what keeps the two from drifting if the lookup ever changes.
    let project_roles = board.roles(&task.project_root)?;
    let maker = task
        .role_id
        .as_ref()
        .and_then(|id| project_roles.iter().find(|r| &r.id == id));
    let role_id = if handing && draft.role_id.is_none() {
        // The rule's receiver, unless the person chose another tile or none.
        maker
            .and_then(|maker| {
                let tools = coordinator_roles(&project_roles);
                tervin_work::coordinator::handoff_target(&maker.handoff_rules, &tools)
                    .map(|(target, _)| target.name.clone())
            })
            .and_then(|name| project_roles.iter().find(|r| r.name == name))
            .map(|r| r.id.clone())
    } else {
        role_id
    };
    let maker_name = maker.map(|r| r.name.clone());
    // The row this preview is composed from, kept so the launch sends what was shown.
    let role = role_id
        .as_ref()
        .and_then(|id| project_roles.iter().find(|r| &r.id == id).cloned());
    let launched = role.as_ref();
    let supervised = spec
        .as_ref()
        .is_some_and(|s| s.execution_mode == ExecutionMode::SupervisedMultiAgent);
    let pattern = tervin_work::coordinator::pattern(&tervin_work::coordinator::Launch {
        // The profile's name, which is what the modal's picker names the runtime by.
        runtime: profile.name.clone(),
        role: launched.map(|r| r.name.clone()),
        rules: launched
            .map(|r| r.handoff_rules.clone())
            .unwrap_or_default(),
        supervised,
        plan_filed: match &spec {
            Some(s) if supervised => board.plan_filed(&s.id)?,
            _ => false,
        },
        roles: coordinator_roles(&project_roles),
    });
    let roles: Vec<_> = project_roles
        .into_iter()
        .map(|role| LaunchRole {
            id: role.id,
            name: role.name,
            colour: role.colour,
            glyph: role.glyph,
            default_mode: role.default_mode,
            permission: role.permission,
        })
        .collect();
    let thread_id = ThreadId::new();
    let worktree = worktrees.join(thread_id.as_str()).display().to_string();
    let git_dir = match there {
        Some(_) => None,
        None => git.common_dir(&repo),
    };
    let plan_for = |tier| {
        container_plan(
            tier,
            docker,
            &profile,
            root,
            &repo,
            git_dir.as_deref(),
            Path::new(&worktree),
            &project_subdir,
            &thread_id,
        )
    };
    let plan = (isolation != Isolation::Worktree).then(|| plan_for(isolation));
    let plan_unanswered = match &spec {
        Some(s) if s.execution_mode == ExecutionMode::SupervisedMultiAgent => {
            board.plan_gate_open(&s.id, &task.id)?
        }
        _ => false,
    };
    let strict = launched.is_some_and(|role| role.permission != PermissionLevel::AsRules);
    let permission_note = options
        .get(&profile.runtime_id)
        // A host launch under one is refused below: none of these gates is there.
        .filter(|_| strict && draft.host.is_none())
        .and_then(|o| o.permission_level.note().map(str::to_string));
    let ungated_claude =
        isolation != Isolation::Worktree && profile.runtime_id == agent_runtime::claude::RUNTIME_ID;
    let limited = board
        .token_use(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .is_some_and(|tokens| tokens.limit.is_some());
    let limit_note = match options.get(&profile.runtime_id) {
        // Refused below, which says why.
        Some(_) if limited && (ungated_claude || draft.host.is_some()) => None,
        Some(o) if limited => o
            .token_limit
            .note()
            .map(|note| format!("This Task has a token limit. {note}")),
        _ => None,
    };
    // A Grill reads the Spec's file now, so what is sent is the text the modal shows.
    let grill = (draft.purpose == LaunchPurpose::Grill).then(|| match &spec {
        None => Err(GRILL_NO_SPEC.to_string()),
        Some(s) => {
            let (_, snapshot) = open_spec(board, root, &s.id).map_err(|e| e.message)?;
            // The Run seals the approved hash, so the text sent must be the text approved.
            if s.spec_hash.is_some() && snapshot.hash() != s.spec_hash {
                return Err(
                    "The Spec file changed since it was approved. Approve it again before \
                     grilling this Task."
                        .to_string(),
                );
            }
            snapshot.text.ok_or_else(|| {
                format!(
                    "Tervin could not read this Task's Spec file, so there is nothing to grill: {}",
                    snapshot.problem.unwrap_or_default()
                )
            })
        }
    });
    let handoff_unmet = handing
        .then(|| handoff_refusal(git, &repo, &task, maker_name.as_deref(), docker))
        .flatten()
        .or_else(|| beside_refusal(&task, docker).filter(|_| task.thread_id.is_none()));
    let mut unmet = None;
    if let Some(Err(why)) = &grill {
        unmet = Some(why.clone());
    } else if task.archived_at.is_some() {
        unmet = Some("Restore this archived Task before launching.".into());
    } else if let Some(said) = grill_questions_open(board, &task)? {
        // Before the claim: a grilled Task is still claimed, and this is what a person can do.
        unmet = Some(said);
    } else if let Some(why) = handoff_unmet {
        unmet = Some(why);
    } else if !handing && task.thread_id.is_some() {
        unmet = Some("This Task already has a launch claim. Stop or reconcile its Thread before launching again.".into());
    } else if board
        .arena(&task.id)?
        .is_some_and(|arena| arena.closed_at.is_none())
    {
        unmet = Some(tervin_work::store::ARENA_OPEN.into());
    } else if !handing && !tervin_work::status::can_transition(task.status, TaskStatus::InProgress)
    {
        unmet = Some("This Task cannot move to In progress from its current status.".into());
    } else if let Some(said) = board.waits_on(&task.id)? {
        unmet = Some(said);
    } else if leased.as_ref().is_some_and(|run| !run.here) {
        unmet = Some(
            "Another Tervin window holds this Task's SCF lease, and only a launch there is \
             reported to SCF. Launch it in that window."
                .into(),
        );
    } else if leased.is_some() && draft.host.is_some() {
        unmet = Some(
            "This Task is an SCF run leased to this Mac, and Tervin cannot report to SCF what an \
             agent does on a host. Launch it on this machine."
                .into(),
        );
    } else if let Some(said) = feature_questions_open(board, &task, &docker.clarify)? {
        unmet = Some(said);
    } else if spec.as_ref().is_some_and(|s| {
        s.approved_at.is_none()
            || s.spec_hash.is_none()
            || !matches!(s.status, SpecStatus::Approved | SpecStatus::Executing)
    }) {
        unmet = Some("Approve the Spec before launching this Task.".into());
    } else if plan_unanswered {
        unmet = Some(tervin_work::store::PLAN_GATE_OPEN.into());
    } else if let Some(why) = decided.unmet.clone() {
        unmet = Some(why);
    } else if let Some(why) = plan
        .as_ref()
        .and_then(|plan| container_env_refusal(&profile).or_else(|| plan.as_ref().err().cloned()))
    {
        unmet = Some(why);
    } else if strict && ungated_claude {
        unmet = Some(
            "This Role asks or only plans, and Tervin has no gate on Claude Code inside a \
             container to hold it there. Launch it in a worktree, or choose another Role."
                .into(),
        );
    } else if limited && ungated_claude {
        unmet = Some(
            "This Task has a token limit, and Tervin has no gate on Claude Code inside a \
             container to hold it there. Launch it in a worktree, or take the limit off."
                .into(),
        );
    } else if grill.is_some()
        && profile.runtime_id == CODEX
        && profile.permission_mode.as_deref() == Some(agent_runtime::codex::runtime::EXEC_MODE)
    {
        unmet = Some(
            "This profile runs codex exec, which asks Tervin nothing, so nothing would keep a \
             Grill read-only there. Choose another profile."
                .into(),
        );
    } else if !options.contains_key(&profile.runtime_id) {
        unmet = Some(
            "This profile has no structured adapter. Run it in a managed pane instead.".into(),
        );
    } else if selected.lifecycle_unmet.is_some() {
        unmet = selected.lifecycle_unmet.clone();
    } else if draft.host.is_none()
        && selected
            .located
            .as_ref()
            .is_some_and(|l| l.path().is_none())
    {
        // On a host the binary is the host's, which the launch checks there.
        unmet = selected.note.clone();
    } else if model.is_none() {
        unmet = Some("Pick a model to launch.".into());
    } else if let Some(refusal) = options[&profile.runtime_id].choice_refusal(
        profile.model.as_deref(),
        model.as_deref(),
        effort.as_deref(),
    ) {
        unmet = Some(refusal.into());
    } else if role_id
        .as_ref()
        .is_some_and(|id| !roles.iter().any(|r| &r.id == id))
    {
        unmet = Some("The selected role no longer exists.".into());
    } else if !profile.missing_secrets().is_empty() {
        unmet = Some(format!(
            "Profile {} needs environment variables: {}.",
            profile.name,
            profile.missing_secrets().join(", ")
        ));
    } else if let Err(why) = crate::secret_address::refuse_elsewhere(&profile) {
        unmet = Some(why.message);
    }
    let branch = draft
        .branch
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            let mut first = match start {
                Some(run) => run.branch.clone(),
                None => format!("task/{}", task.key.to_lowercase()),
            };
            if handing {
                let slug = role
                    .as_ref()
                    .map_or_else(String::new, |r| role_slug(&r.name));
                first.push_str(if slug.is_empty() { "-handoff" } else { "-" });
                first.push_str(&slug);
            }
            // Send back keeps the previous checkout. Each later attempt needs its
            // own branch, named in the preview before anything is created.
            if (task.branch.is_some() && !handing) || branch_names.contains(&first) {
                format!("{first}-{}", thread_id.as_str())
            } else {
                first
            }
        });
    let working_directory = if project_subdir.as_os_str().is_empty() {
        PathBuf::from(&worktree)
    } else {
        Path::new(&worktree).join(&project_subdir)
    };
    let spec_path = spec
        .as_ref()
        .map(|s| format!(".tervin/specs/{}.md", s.slug));
    let notes_path = crate::knowledge::notes_path(root);
    let notes = crate::knowledge::approved(board, &task.project_root)?;
    let skills = resolve_skills(
        role.as_ref().map_or(&[][..], |role| &role.skills),
        &profile.runtime_id,
        docker.skills_home.as_deref(),
        &project,
        &repo,
        plan.is_some(),
        &profile.resolved_env(),
    );
    let review_note = board
        .verdicts(&task.id)?
        .last()
        .filter(|record| record.verdict == Verdict::SendBack)
        .and_then(|record| record.note.clone());
    let handoff = docker.packet.clone().filter(|_| handing);
    let orbit_packet = match (&review_note, &docker.orbit) {
        // Orbit's report is for the agent the work came back to; the next one reads what that
        // agent did with it.
        (Some(_), Some(dir)) if !handing => orbit::packet(board, dir, root, &task)?,
        _ => None,
    };
    // A leased run's own text is what SCF asked for, so this Task's body is sent: the sheet shows
    // it, and only the person's own launch carries it.
    let orbit_packet = match (&leased, orbit_packet) {
        (Some(_), Some(report)) => Some(format!("{}\n\n{report}", task.body)),
        (Some(_), None) => Some(task.body.clone()),
        (None, report) => report,
    };
    let decisions = launch_decisions(board, &task)?;
    let prompt = match (&grill, &spec_path) {
        (Some(Ok(text)), Some(path)) => grill_prompt(&task, &criteria, path, text),
        // A refused Grill shows no prompt: nothing would be sent.
        (Some(_), _) => String::new(),
        (None, _) => launch_prompt(
            &task,
            &criteria,
            spec_path.as_deref(),
            // On a host no notes file is written and no port is allocated, so the prompt names
            // neither.
            &if draft.host.is_some() {
                String::new()
            } else {
                crate::knowledge::prompt_line(&notes_path, notes.len())
            },
            &branch,
            &match (&draft.host, task.port) {
                (Some(_), _) => "none".into(),
                (None, Some(port)) => port.to_string(),
                (None, None) => PORT_LATER.into(),
            },
            review_note.as_deref(),
            handoff
                .as_ref()
                .map(|packet| packet.text.as_str())
                .or(orbit_packet.as_deref()),
            &decisions,
            role.as_ref(),
            &skills.0,
        ),
    };
    let purpose_note = if handing {
        Some(handoff_note(maker_name.as_deref()))
    } else {
        grill.is_some().then(|| grill_note(&profile.runtime_id))
    };
    let grill_spec = grill.and_then(|read| read.ok());
    let host = match &draft.host {
        Some(on) => {
            let effort_words = effort.as_deref().map_or(Ok(Vec::new()), |effort| {
                crate::remote::effort_words(&profile.runtime_id, effort)
            });
            let mode_words =
                crate::remote::mode_words(&profile.runtime_id, profile.permission_mode.as_deref());
            if let Some(why) =
                crate::remote::unprompted(&profile.args, profile.permission_mode.as_deref())
            {
                unmet = Some(why);
            } else if agent_runtime::known_acp_agents()
                .iter()
                .any(|acp| acp.runtime_id == profile.runtime_id)
            {
                unmet = Some(
                    "This profile speaks ACP over its standard input, which a pane on a host does \
                     not carry; a Task on a host runs a CLI with a terminal interface of its own."
                        .into(),
                );
            } else if agent_runtime::muse::runs(&profile.runtime_id, &profile.binary) {
                unmet = Some(crate::remote::MUSE_ANSWERS_ITSELF.into());
            } else if let Some(why) = match draft.purpose {
                LaunchPurpose::Grill => Some("A Grill is a Thread on this Mac whose write tools Tervin refuses, and on a host Tervin refuses none. Launch the Grill on this machine."),
                LaunchPurpose::Handoff => Some("A handoff goes from one Thread on this Mac to another. Launch it on this machine."),
                LaunchPurpose::Work => None,
            } {
                unmet = Some(why.into());
            } else if slice {
                unmet = Some(format!(
                    "{SLICE_HOST} Tervin runs none on a host, so nothing would hold the agent to \
                     this Task's slice there. Launch it on this machine."
                ));
            } else if let Some(why) = crate::remote::unheld(launched, limited) {
                unmet = Some(why.into());
            } else if let Err(why) = &mode_words {
                unmet = Some(why.clone());
            } else if let Err(why) = &effort_words {
                unmet = Some(why.clone());
            } else if isolation != Isolation::Worktree && unmet.is_none() {
                unmet = Some(NO_CONTAINER_THERE.into());
            }
            let shown = crate::remote::preview(
                on,
                &task.key,
                &thread_id,
                &branch,
                &base_sha,
                &profile.binary,
                &profile.args,
                model.as_deref(),
                &[
                    mode_words.unwrap_or_default(),
                    effort_words.unwrap_or_default(),
                ]
                .concat(),
                &prompt,
            )?;
            if let Some(why) = crate::remote::unsendable(&shown) {
                unmet = Some(why.into());
            }
            Some(shown)
        }
        None => None,
    };
    let mut tools = tool_line(launched, &profile);
    if draft.purpose == LaunchPurpose::Grill && profile.runtime_id == CODEX {
        let kinds: Vec<_> = grill_tools(launched).into_iter().collect();
        let lacks: Vec<_> = tervin_core::ToolKind::ALL
            .into_iter()
            .filter(|kind| !kinds.contains(kind))
            .collect();
        let words: Vec<_> = lacks.iter().map(|kind| kind.word()).collect();
        let line = format!(
            "A Grill on Codex is refused these when it asks: {}. Its read-only sandbox runs a \
             command that only reads without asking.",
            words.join(", ")
        );
        tools = ToolLine { kinds, lacks, line };
    }
    if let Some(role) = launched.filter(|_| host.is_some() && !tools.lacks.is_empty()) {
        // The refusal says why; the line for this machine names gates that are not there.
        let lacks: Vec<_> = tools.lacks.iter().map(|kind| kind.word()).collect();
        tools.line = format!(
            "Not in the {} role: {}. Nothing on a host holds the agent to that.",
            role.name,
            lacks.join(", ")
        );
    }
    let mut normalized_draft = draft.clone();
    normalized_draft.preview_id = None;
    let env = profile.resolved_env();
    let lifecycle_unmet = selected.lifecycle_unmet.clone();
    // A refused preview retains no Plan: nothing can be launched from it.
    let plan = plan.and_then(|plan| plan.ok()).filter(|_| unmet.is_none());
    let isolation_detail = plan
        .as_ref()
        .map(|plan| isolation_detail(plan, docker, &profile.runtime_id));
    let isolation_options = [
        (Isolation::Worktree, "Worktree"),
        (Isolation::Container, "Container"),
        (Isolation::Gvisor, "gVisor"),
    ]
    .into_iter()
    .map(|(value, label)| IsolationOption {
        value,
        label: label.into(),
        unmet: match (value, there) {
            (Isolation::Worktree, _) => None,
            (_, Some(_)) => Some(NO_CONTAINER_THERE.into()),
            (_, None) => plan_for(value).err(),
        },
    })
    .collect();
    Ok(PreparedLaunch { taken_branches: branch_names, view: LaunchPreview {
        preview_id: uuid::Uuid::new_v4().to_string(), task_id:task.id.clone(), task_title:task.title.clone(), task_key:task.key.clone(),
        profile_id:Some(profile.id.clone()), profiles:profile_views, roles, model, effort, role_id, isolation, branch,
        base_branch:base_name, base_sha, base_choices, fetch_note,
        writes: if host.is_some() || draft.purpose == LaunchPurpose::Grill { Vec::new() } else { crate::knowledge::launch_writes(&notes_path, &notes) },
        mounts: if let Some(on) = &host {
            vec![format!("Worktree on {}: {}", on.alias, on.worktree), format!("Direct access on {}; no container.", on.alias)]
        } else if let Some(plan) = &plan {
            plan.mounts
                .iter()
                .map(|m| {
                    let mode = match m.mode {
                        agent_runtime::isolation::Mode::Rw => "read-write",
                        agent_runtime::isolation::Mode::Ro => "read-only",
                    };
                    if m.host == m.guest {
                        format!("Mounted at its own path: {} ({mode})", m.host.display())
                    } else {
                        format!("Mounted: {} at {} ({mode})", m.host.display(), m.guest.display())
                    }
                })
                .chain([format!("Working directory in the container: {}", plan.workdir.display())])
                .collect()
        } else {
            // The working directory is the worktree in every launch this build makes, so
            // naming the path twice in one breath was one fact wearing two labels and a
            // paragraph nobody could scan. Say it once, and say so when they differ.
            let wd = working_directory.display().to_string();
            if wd == worktree {
                vec![format!("Worktree, and the working directory: {worktree}"), "Direct host access; no container mounts or container sandbox.".into()]
            } else {
                vec![format!("Worktree: {worktree}"), format!("Working directory: {wd}"), "Direct host access; no container mounts or container sandbox.".into()]
            }
        }, isolation_detail, isolation_note: decided.line,
        worktree: host.as_ref().map_or(worktree, |on| on.worktree.clone()), host,
        cost_basis:COST_BASIS.into(), isolation_options,
        tools, pattern, proofmesh: ProofmeshRow::default(), skills: if grill_spec.is_some() || draft.purpose == LaunchPurpose::Grill { Vec::new() } else { skills.0.clone() }, route: Some(route), purpose_note,
        prompt, launch_unmet:unmet, permission_note, limit_note, approval_note:"Merge requires a separate approval. This launch does not merge; a configurable merge-approval policy is not built yet.".into(),
    }, profile, draft:normalized_draft, task, criteria, approved_hash:spec.and_then(|s| s.spec_hash), spec_path, notes_path, notes, review_note, orbit_packet, decisions, role, skills, repo, base_ref: reference, project_subdir, thread_id, env, runtime: None, offered_mcp: None, lifecycle_unmet, mount_sources: plan.as_ref().map_or_else(Vec::new, |_| extra_mounts(docker).iter().map(|m| m.host.clone()).collect()), plan, launched_by: block_engine::run::Actor::Human, routine: None, routing_consented: docker.routing.consented.clone().map(|digest| (root.to_path_buf(), digest)), grill_spec, lane: None, handoff, leased })
}

const NO_CONTAINER_THERE: &str =
    "A Task on a host runs in a worktree there; a container is not offered on a host.";

/// Why no agent is started on a Task beside one that may still work on it, though the Task does not
/// name its Thread.
fn beside_refusal(task: &Task, now: &LaunchIsolation) -> Option<String> {
    let on = |id: Option<&TaskId>| id == Some(&task.id);
    if now.unseen.iter().any(|id| on(Some(id))) {
        return Some(UNSEEN.into());
    }
    let live = now.live.iter().any(|(.., id)| on(id.as_ref()));
    live.then(|| ANOTHER_RUNS.into())
}

/// Why the Task cannot be handed on from the Thread that holds it, asked at the preview and again
/// at the press.
fn handoff_refusal(
    git: &git_service::GitService,
    repo: &Path,
    task: &Task,
    maker: Option<&str>,
    now: &LaunchIsolation,
) -> Option<String> {
    let whose = maker.map_or_else(|| "The earlier".to_string(), |name| format!("{name}'s"));
    let Some(from) = &task.thread_id else {
        return Some("No Thread holds this Task, so there is no work to hand off.".into());
    };
    if task.status != TaskStatus::InProgress {
        return Some("Only a Task In progress is handed from one agent to the next.".into());
    }
    // A press never stops a live maker (spec 012 T039).
    if now.live.iter().any(|(id, ..)| id == from) {
        return Some(format!(
            "{whose} Thread is still running on this Task. Stop it or wait for it to end."
        ));
    }
    // The maker's session can have been continued as another Thread, in the same checkout.
    if now.live.iter().any(|(_, cwd, _)| works_in(cwd, task)) {
        return Some(format!(
            "Another Thread is running in {whose} worktree. Stop it or wait for it to end."
        ));
    }
    // Or as one with a worktree of its own (#844).
    if let Some(why) = beside_refusal(task, now) {
        return Some(why);
    }
    let branch = task.branch.as_deref().unwrap_or_default();
    let recorded = task.worktree.as_deref().unwrap_or_default();
    // Where the branch is checked out now: a worktree a person moved keeps its work.
    let listed = match git.worktrees(repo) {
        Ok(all) => all
            .into_iter()
            .find(|w| w.branch.as_deref() == Some(branch) && Path::new(&w.path).exists()),
        Err(e) => return Some(format!("{whose} worktree could not be found: {e}.")),
    };
    let Some(path) = listed.map(|w| w.path) else {
        // Gone from disk, there is nothing in it to leave behind.
        return Path::new(recorded).exists().then(|| {
            format!(
                "{whose} worktree at {recorded} is not on {branch} as Git lists it, so Tervin \
                 cannot say that branch holds its work."
            )
        });
    };
    match uncommitted(git, Path::new(&path)) {
        Err(e) => Some(format!(
            "{whose} worktree at {path} could not be read: {e}."
        )),
        Ok(0) => None,
        Ok(n) => {
            let files = if n == 1 { "file" } else { "files" };
            Some(format!(
                "{whose} worktree has uncommitted changes in {n} {files}, and the next agent \
                 starts from the last commit on {branch}, without them. Commit them in {path} \
                 first, or discard them."
            ))
        }
    }
}

/// How many files a checkout holds uncommitted, its submodules' own included.
fn uncommitted(
    git: &git_service::GitService,
    path: &Path,
) -> std::result::Result<usize, git_service::GitError> {
    let mut files = git.status(path)?.files.len();
    for submodule in git.submodules(path)? {
        files += uncommitted(git, &submodule)?;
    }
    Ok(files)
}

/// Whether `cwd` is in the checkout `task` records.
fn works_in(cwd: &Path, task: &Task) -> bool {
    let real = |path: &Path| path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    task.worktree
        .as_deref()
        .is_some_and(|worktree| real(cwd).starts_with(real(Path::new(worktree))))
}

/// Confirm that every ended session of the Task, or in a handoff's old checkout, has let its process
/// go, before the Task moves. A closed protocol stream can make an adapter unable to continue before its process
/// exits, and that process could still write. A live one is left alone: the launch refuses, by a
/// [`launch_isolation`] read before this, so that one which ends in between is not missed by both.
pub async fn confirm_maker_ended(state: &AppState, prepared: &PreparedLaunch) -> Result<()> {
    let from = prepared.handoff.as_ref().map(|packet| &packet.from);
    if from.is_none() && prepared.task.thread_id.is_some() {
        // Refused as launched already, so nothing of its Thread is let go of.
        return Ok(());
    }
    let ended: Vec<ThreadId> = state
        .threads
        .read()
        .iter()
        .filter(|(id, runtime)| {
            let on = runtime.task_hold.as_ref().map(|hold| &hold.task);
            (Some(*id) == from
                || works_in(runtime.placement.cwd(), &prepared.task)
                || on == Some(&prepared.task.id))
                && !session_can_continue(runtime.session.as_ref())
        })
        .map(|(id, _)| id.clone())
        .collect();
    for thread in ended {
        stop_before_retirement(verdict_host(state), &thread).await?;
    }
    Ok(())
}

/// What the preview says a handoff is.
fn handoff_note(maker: Option<&str>) -> String {
    let whose = maker.map_or_else(|| "the earlier".to_string(), |name| format!("{name}'s"));
    format!(
        "Handoff: this Task moves from {whose} Thread to the new one. The prompt below carries what \
         Tervin recorded of that Thread. Its worktree and branch are kept."
    )
}

/// A Role's name as the end of a branch name: lower-case letters and digits, words joined by `-`.
fn role_slug(name: &str) -> String {
    name.to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

/// The prompt's Port line before the launch has allocated one.
const PORT_LATER: &str =
    "allocated at launch in 49152..65535; this is not a listening-socket observation";

#[allow(
    clippy::too_many_arguments,
    reason = "Each is one line of the prompt, and the preview and the launch pass their own."
)]
fn launch_prompt(
    task: &Task,
    criteria: &[Criterion],
    spec_path: Option<&str>,
    notes: &str,
    branch: &str,
    port: &str,
    review_note: Option<&str>,
    orbit_packet: Option<&str>,
    decisions: &[(String, String)],
    role: Option<&Role>,
    skills: &[LaunchSkill],
) -> String {
    // The accepted default is a whitelist, not the Task body or a Spec attachment.
    // The name as a JSON string, so no Role's name can read as `none` or as another line.
    let role_line = role.map_or_else(
        || "none".to_string(),
        |role| serde_json::Value::from(role.name.as_str()).to_string(),
    );
    let mut prompt = format!("Task: {}: {}\nSpec path: {}\nRole: {role_line}\nCriteria:\n{}\nNotes file path: {}\nBranch: {}\nPort: {}", task.key, task.title, spec_path.unwrap_or("none"),
        criteria.iter().map(|c| format!("- {}", c.text)).collect::<Vec<_>>().join("\n"), notes, branch, port);
    // This is the person's explicit Send back note, displayed again in launch
    // consent. Neither the Task body nor implicit file contents are attached.
    if let Some(note) = review_note {
        prompt.push_str("\nReview note: ");
        prompt.push_str(note);
    }
    // Each side a JSON string, so an answer's own line breaks cannot read as another line.
    if !decisions.is_empty() {
        prompt.push_str("\nDecisions:");
        for (question, answer) in decisions {
            let line = format!(
                "\n- {} -> {}",
                serde_json::Value::from(question.as_str()),
                serde_json::Value::from(answer.as_str())
            );
            // An agent can have written the question, and Claude Code attaches the file an `@path`
            // names.
            prompt.push_str(&line.replace('@', "\u{ff20}"));
        }
    }
    // Only names that resolved, each a JSON string: a name passed Tervin's rule at the Role's
    // save and matched a folder that parsed, so it cannot be read as another line.
    let named: Vec<&str> = skills
        .iter()
        .filter(|s| s.resolved)
        .map(|s| s.name.as_str())
        .collect();
    if !named.is_empty() {
        prompt.push_str("\nSkills: ");
        prompt.push_str(&serde_json::Value::from(named).to_string());
    }
    if let Some(packet) = orbit_packet {
        prompt.push_str("\n\n");
        prompt.push_str(packet);
    }
    // Last, so nothing after the person's text can be imitated by it.
    if let Some(role) = role.filter(|role| !role.instructions.is_empty()) {
        prompt.push_str("\nRole instructions (verbatim, to the end of this prompt):\n");
        prompt.push_str(&role.instructions);
    }
    prompt
}

/// The person's answers on a Task and on its Spec, oldest first, each once. An imported Task's
/// are its spec-kit feature's, those the file holds: a launch's checkout is cut from a commit,
/// which a `spec.md` saved a moment ago is not in yet.
fn launch_decisions(board: &Board, task: &Task) -> Result<Vec<(String, String)>> {
    let read = |e| CommandError::new("board_unreadable", e);
    let mut decisions = board.decisions_for_task(&task.id).map_err(read)?;
    if let Some(spec) = &task.spec_id {
        decisions.extend(board.decisions_for_spec(spec).map_err(read)?);
    } else if let Some(feature) = feature_of_task(board, task)? {
        decisions.extend(crate::speckit::saved(board, &task.project_root, &feature)?);
    }
    decisions.sort_by_key(|d| d.created_at);
    let mut seen = HashSet::new();
    Ok(decisions
        .into_iter()
        .filter(|d| seen.insert(d.id.clone()))
        .map(|d| (d.question, d.answer))
        .collect())
}

/// The code of a launch that failed and whose process was not seen to end: it may still write, so
/// nothing it was given is given to another (#844).
pub const PROCESS_UNCONFIRMED: &str = "process_unconfirmed";

/// A runtime's launch failure as the command reports it. A container that could not be
/// confirmed removed has its own code, because what may be released differs (008, A1 part 2).
pub fn launch_error(error: agent_runtime::runtime::RuntimeError) -> CommandError {
    // Read under a failed send too: a container left unconfirmed there is still in use.
    let code = match error.cause() {
        agent_runtime::runtime::RuntimeError::ContainerUnconfirmed { .. } => {
            "container_unconfirmed"
        }
        agent_runtime::runtime::RuntimeError::ProcessUnconfirmed { .. } => PROCESS_UNCONFIRMED,
        _ => "launch",
    };
    CommandError::new(code, error)
}

/// Write the launch's outcome into its record (A1 part 9).
fn record_outcome(
    path: &Path,
    outcome: agent_runtime::isolation::Outcome,
    code: Option<&str>,
) -> std::result::Result<(), String> {
    let mut record = agent_runtime::isolation::read_record(path).map_err(|e| {
        format!(
            "the container record {} could not be read: {e}",
            path.display()
        )
    })?;
    record.outcome = Some(outcome);
    record.error_code = code.map(String::from);
    agent_runtime::isolation::write_record(path, &record)
}

pub struct LaunchAttempt<T> {
    pub task: Task,
    /// The Role this launch ran under, as the preview showed it: the Thread's record.
    pub role: Option<tervin_core::ThreadRole>,
    pub worktree: crate::state::ThreadWorktree,
    /// The number the agent was given. A lane's is not on the Task until it is picked.
    pub port: u16,
    /// The retained Plan's tier, or `Worktree` when there is none: what the placement says.
    pub tier: Isolation,
    pub launched: T,
    /// A process did start. Keep it registered even if persistence then failed.
    pub problem: Option<String>,
    /// Kept with the registered Thread, for as long as it is registered.
    pub task_hold: TaskHold,
    /// A handoff's packet and its whole prompt, which the agent was started without and which is
    /// still to be sent.
    pub handoff: Option<(crate::commands::TaskPacket, String)>,
}

/// Fetch, and refuse a base that is no longer the commit the preview showed.
fn fetch_and_check_base(git: &git_service::GitService, prepared: &PreparedLaunch) -> Result<()> {
    if prepared.handoff.is_none() {
        git.fetch_if_remote(&prepared.repo)?;
    }
    if git.resolve_commit(&prepared.repo, &prepared.base_ref)? != prepared.view.base_sha {
        return Err(CommandError::new(
            "stale_preview",
            format!(
                "{} is no longer the commit this preview showed. Preview again.",
                prepared.base_ref
            ),
        ));
    }
    Ok(())
}

/// Refuse a launch whose questions were reopened, or whose answers are no longer the ones its
/// prompt was shown with.
pub(crate) fn answers_still_shown(
    board: &Board,
    ledger: &block_engine::Store,
    prepared: &PreparedLaunch,
) -> Result<()> {
    let asked = crate::clarify::asked(board, ledger, &prepared.task.project_root);
    // Asked of the file again: a preview can stand open while its spec.md is edited.
    if let Some(reason) = feature_questions_open(board, &prepared.task, &asked)? {
        return Err(CommandError::new("launch_unmet", reason));
    }
    if launch_decisions(board, &prepared.task)? != prepared.decisions {
        return Err(CommandError::new(
            "stale_preview",
            "The answers this launch would send changed since the preview. Preview again.",
        ));
    }
    Ok(())
}

/// Refuse a handoff its maker still works on, or whose last commit is not all of its work, and any
/// launch beside an agent that went on with an earlier session of the Task.
fn refuse_handoff(
    board: &Board,
    git: &git_service::GitService,
    prepared: &PreparedLaunch,
    docker: &LaunchIsolation,
) -> Result<()> {
    let task = &prepared.task;
    if prepared.handoff.is_none() {
        let beside = beside_refusal(task, docker).filter(|_| task.thread_id.is_none());
        return beside.map_or(Ok(()), |why| Err(CommandError::new("launch_unmet", why)));
    }
    let maker = prepared.maker_name(board)?;
    if let Some(why) = handoff_refusal(git, &prepared.repo, task, maker.as_deref(), docker) {
        return Err(CommandError::new("launch_unmet", why));
    }
    crate::containers::quarantine(&docker.records, &task.id, true)
        .map_err(|e| CommandError::new("launch_unmet", e.message))
}

/// Blocking composition, independent of Tauri, with only the external runtime as
/// a seam. The command runs the ENTIRE function on `blocking`, including SQLite,
/// Git and the callback's async runtime bridge.
///
/// The row describes the launch attempt, not the future agent turn. A process killed
/// during the attempt itself leaves no row: the honest cost of an append-only seal.
/// The approved digest is carried from the Spec row, never from a second file read.
#[allow(
    clippy::too_many_arguments,
    reason = "Explicit stores, the current options and the current probe let tests use real Git, SQLite and docker without opening the user's application state."
)]
pub fn attempt_launch<T>(
    board: &Board,
    ledger: &block_engine::Store,
    git: &git_service::GitService,
    prepared: &PreparedLaunch,
    current: &agent_runtime::runtime::LaunchOptions,
    docker: &LaunchIsolation,
    start: impl FnOnce(agent_runtime::runtime::LaunchConfig) -> Result<T>,
) -> Result<LaunchAttempt<T>> {
    use block_engine::run::{Actor, Gate, Outcome, Run};
    // The runtime as it is now, read once by the caller, so the lifecycle and the choices
    // are checked against one snapshot and before any claim, checkout, fetch or Ledger row.
    if let Some(reason) = lifecycle_refusal(current) {
        return Err(CommandError::new("launch_unmet", reason));
    }
    if let Some(reason) = &prepared.lifecycle_unmet {
        return Err(CommandError::new("launch_unmet", reason));
    }
    if let Some(reason) = &prepared.view.launch_unmet {
        return Err(CommandError::new("launch_unmet", reason));
    }
    if prepared.leased.is_some() && prepared.launched_by != Actor::Human {
        return Err(CommandError::new(
            "launch_unmet",
            "This Task's text is SCF's, and nobody was shown it. Launch it from the board.",
        ));
    }
    let leased = docker.leased.iter().find(|l| l.task == prepared.task.id);
    if leased != prepared.leased.as_ref() {
        return Err(CommandError::new(
            "stale_preview",
            "This Task's SCF lease changed since the preview. Preview again.",
        ));
    }
    let view = &prepared.view;
    // A catalogue refreshed since the preview can withdraw what it showed. The retained
    // choices are sent exactly or not at all: never substituted, never checked against the
    // draft, and the profile that authorises a configured model is the one retained.
    if let Some(refusal) = current.choice_refusal(
        prepared.profile.model.as_deref(),
        view.model.as_deref(),
        view.effort.as_deref(),
    ) {
        return Err(CommandError::new(
            "stale_preview",
            format!("The runtime's model list changed since the preview: {refusal} Preview again."),
        ));
    }
    // Second, and before anything is claimed: the retained Plan, refused or run exactly.
    let plan = prepared.plan.as_ref();
    if let Some(why) = plan.and_then(|plan| plan_refusal(plan, &prepared.profile, &docker.probe)) {
        return Err(CommandError::new(
            "stale_preview",
            format!("The container this preview showed cannot run as shown: {why}. Preview again."),
        ));
    }
    let tier = plan.map_or(Isolation::Worktree, |plan| plan.tier);
    // Before the claim and before the Ledger row: a base that moved is a preview to
    // redo, not a launch that was attempted. The person was shown `base_sha`, so a
    // newer tip is never checked out in its place and an older one is never started on
    // knowingly.
    // An arena did both once, before it reserved its lanes: a base that moves between two of
    // them is not checked out by either.
    if prepared.lane.is_none() {
        fetch_and_check_base(git, prepared)?;
    }
    // An arena asked the rest once, as it took the Task from its maker.
    if prepared.lane.is_none() {
        refuse_handoff(board, git, prepared, docker)?;
    }
    if let Some(packet) = &prepared.handoff {
        if !ledger.thread_exists(&packet.from)? {
            return Err(CommandError::new(
                "stale_preview",
                "The Thread this handoff was built from was forgotten. Preview again.",
            ));
        }
    }
    answers_still_shown(board, ledger, prepared)?;
    if crate::knowledge::approved(board, &prepared.task.project_root)? != prepared.notes {
        return Err(CommandError::new(
            "stale_preview",
            "The approved notes about this project changed since the preview. Preview again.",
        ));
    }
    let skills_now = |project: &Path, top: &Path| {
        resolve_skills(
            prepared.role.as_ref().map_or(&[][..], |role| &role.skills),
            &prepared.profile.runtime_id,
            docker.skills_home.as_deref(),
            project,
            top,
            prepared.plan.is_some(),
            &prepared.profile.resolved_env(),
        )
    };
    if skills_now(
        &prepared.repo.join(&prepared.project_subdir),
        &prepared.repo,
    ) != prepared.skills
    {
        return Err(CommandError::new(
            "stale_preview",
            "A skill this Role names changed since the preview. Preview again.",
        ));
    }
    let now = tervin_core::now();
    // One nested value beside `mounts`, the same the preview carried, and no key at all
    // for a worktree launch, so its row is the string it always was (review-gate item 7).
    let intent = |prompt: &str, error: Option<&str>| {
        // A Run is sealed and outlives its Threads, so it keeps no copy of what was handed over:
        // the maker's words go when the maker is forgotten. The digest is of the whole prompt.
        let kept = match &prepared.handoff {
            Some(packet) => prompt.replace(
                &packet.text,
                &format!("(The packet of Thread {}, not copied here.)", packet.from),
            ),
            None => prompt.to_string(),
        };
        let mut row = serde_json::json!({"kind":"task_launch", "prompt":kept, "base":view.base_branch, "base_sha":view.base_sha, "mounts":view.mounts, "error":error});
        if let Some(detail) = &view.isolation_detail {
            row["isolation_detail"] = serde_json::json!(detail);
        }
        // Launched anyway: the names the prompt left out, which only the record keeps.
        let unresolved: Vec<&str> = view
            .skills
            .iter()
            .filter(|s| !s.resolved)
            .map(|s| s.name.as_str())
            .collect();
        if !unresolved.is_empty() {
            row["unresolved_skills"] = serde_json::json!(unresolved);
        }
        // No key for a work launch, so its row is the string it always was.
        if prepared.grill_spec.is_some() {
            row["purpose"] = serde_json::json!(LaunchPurpose::Grill);
        }
        // The Run `record_handoff_run` writes once the prompt is sent has both Threads; this one
        // says what the agent was started for.
        if let Some(packet) = &prepared.handoff {
            row["purpose"] = serde_json::json!(LaunchPurpose::Handoff);
            row["from_thread"] = serde_json::json!(packet.from);
            row["bundle_sha256"] = serde_json::json!(crate::handoff_snapshots::sha256_hex(prompt));
        }
        if let Some(seat) = &prepared.lane {
            row["arena"] = serde_json::json!({"lane": seat.letter, "of": seat.of});
        }
        // Nobody pressed, so the row says whose routine it was.
        if let Some(routine) = &prepared.routine {
            row["routine"] = serde_json::json!({"id": routine.id, "owner": routine.owner_name, "owner_email": routine.owner_email});
        }
        row.to_string()
    };
    let mut run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: prepared.launched_by.clone(),
        intent: intent(&view.prompt, None),
        cwd: if prepared.project_subdir.as_os_str().is_empty() {
            view.worktree.clone()
        } else {
            Path::new(&view.worktree)
                .join(&prepared.project_subdir)
                .display()
                .to_string()
        },
        repo_root: Some(prepared.repo.display().to_string()),
        worktree: Some(view.worktree.clone()),
        branch: Some(view.branch.clone()),
        started_at: now,
        ended_at: now,
        exit_code: None,
        outcome: Outcome::Failed,
        // A launch from outside happens only on a rule the person wrote (spec 040 T029), so the
        // Run says a decision let it through; the person's own press is no gate.
        gate: match prepared.launched_by {
            Actor::External { .. } => Gate::EnforcedAllow,
            _ => Gate::Ungated,
        },
        thread_id: Some(prepared.thread_id.clone()),
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
    .caused_by(
        Some(prepared.task.id.clone()),
        prepared.approved_hash.clone(),
    )
    // The Role the preview resolved and the person consented to, sealed as it was named
    // then: a rename or a delete afterwards leaves the record as launched (spec 005 US3).
    .and_then(|run| {
        run.launched_as(
            prepared.role.as_ref().map(|role| role.id.clone()),
            prepared.role.as_ref().map(|role| role.name.clone()),
        )
    })
    .map_err(|refused| CommandError::new("refused_cause", refused))?;
    // Before the claim: a Task another Tervin sees claimed is one it already cannot hold.
    let task_hold = hold_task(board, &prepared.task.id)?;
    if prepared.lane.is_some() {
        // The arena reserved every lane together, against the row the preview read.
        board.arena_lane_may_start(&prepared.thread_id)?;
    } else {
        let (task, criteria) = (&prepared.task, &prepared.criteria);
        let (hash, role) = (prepared.approved_hash.as_deref(), prepared.role.as_ref());
        let thread = &prepared.thread_id;
        match &prepared.handoff {
            Some(packet) => {
                let to = tervin_core::work::Holder {
                    thread: thread.clone(),
                    branch: Some(view.branch.clone()),
                    worktree: Some(view.worktree.clone()),
                };
                board.claim_task_handoff(task, criteria, hash, &packet.from, &to, role)
            }
            None => board.claim_task_launch(task, criteria, hash, thread, role),
        }
        .map_err(|e| match (e, &prepared.role) {
            (tervin_work::WorkError::RoleChanged, Some(shown)) => CommandError::new(
                "stale_preview",
                format!(
                    "The Role {} changed since this preview. Preview again.",
                    shown.name
                ),
            ),
            (other, _) => other.into(),
        })?;
    }
    let mut created = None;
    let mut recorded = None;
    let mut allocated_port = None;
    let mut submitted_prompt = view.prompt.clone();
    let attempt = (|| {
        let path = Path::new(&view.worktree);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // No shared fallback: the preview promised an isolated checkout. The SHA is
        // the one shown, and a ref that moves after the check above does not change it.
        let checkout = git.add_worktree_from(&prepared.repo, path, &view.branch, &view.base_sha)?;
        let mut worktree = crate::state::ThreadWorktree {
            path: PathBuf::from(&checkout.path),
            cwd: if prepared.project_subdir.as_os_str().is_empty() {
                PathBuf::from(&checkout.path)
            } else {
                Path::new(&checkout.path).join(&prepared.project_subdir)
            },
            repo: prepared.repo.clone(),
            branch: view.branch.clone(),
        };
        // Retain ownership before validation: a base missing the project directory
        // must retire this checkout as well as refusing to start at the repo root.
        created = Some(worktree.clone());
        let checkout_root = worktree.path.canonicalize()?;
        let cwd = worktree.cwd.canonicalize().map_err(|error| {
            CommandError::new(
                "missing_project_directory",
                format!(
                    "The project directory {} could not be resolved in the reviewed base: {error}",
                    worktree.cwd.display()
                ),
            )
        })?;
        // A different base can replace a real project directory with a symlink.
        // Existence is not confinement; only a directory within this checkout is.
        if !cwd.starts_with(&checkout_root) {
            return Err(CommandError::new("project_escape", "The project directory in the reviewed base resolves outside its checkout. Nothing was started."));
        }
        if !cwd.metadata()?.is_dir() {
            return Err(CommandError::new(
                "missing_project_directory",
                "The project path in the reviewed base is not a directory. Nothing was started.",
            ));
        }
        if let Some(plan) = plan {
            // The checkout must be where the preview mounted it: nothing is derived anew.
            // The worktree's mount is the Plan's first, by construction.
            let mounted = &plan.mounts[0].host;
            if &checkout_root != mounted || cwd != plan.workdir {
                return Err(CommandError::new(
                    "stale_preview",
                    format!(
                        "The worktree resolves to {}, not the {} the preview mounted. Nothing was started; preview again.",
                        cwd.display(),
                        plan.workdir.display()
                    ),
                ));
            }
            // Each extra mount's source, resolved again from its written spelling, must be the
            // one the preview mounted, and still reach no Claude configuration location.
            for (written, mounted) in prepared.mount_sources.iter().zip(&plan.mounts[1..]) {
                let now = std::fs::canonicalize(written).ok();
                if now.as_ref() != Some(&mounted.host) {
                    return Err(CommandError::new(
                        "stale_preview",
                        format!(
                            "The mount source {} no longer resolves to the {} the preview mounted. Nothing was started; preview again.",
                            written.display(),
                            mounted.host.display()
                        ),
                    ));
                }
            }
            for mount in &plan.mounts {
                if let Some(why) = agent_runtime::isolation::reaches_a_config_location(
                    mount,
                    &docker.config_locations,
                ) {
                    return Err(CommandError::new(
                        "stale_preview",
                        format!("{why}. Nothing was started; preview again."),
                    ));
                }
            }
            use std::os::unix::fs::MetadataExt;
            let owner = checkout_root.metadata()?;
            if (owner.uid(), owner.gid()) != (plan.uid, plan.gid) {
                return Err(CommandError::new(
                    "worktree_owner",
                    format!(
                        "The worktree is owned by {}:{}, not the {}:{} the container would run as. Nothing was started.",
                        owner.uid(),
                        owner.gid(),
                        plan.uid,
                        plan.gid
                    ),
                ));
            }
        }
        worktree.path = checkout_root;
        worktree.cwd = cwd;
        run.cwd = worktree.cwd.display().to_string();
        run.worktree = Some(worktree.path.display().to_string());
        // A Grill's prompt names no notes file, and a Grill changes nothing (018 T008).
        if prepared.grill_spec.is_none() {
            crate::knowledge::write_notes(&worktree.cwd, &prepared.notes_path, &prepared.notes)?;
        }
        let (port, newly_allocated) = if prepared.lane.is_some() {
            let range = crate::ports::TASK_PORT_RANGE;
            // A lane keeps its number whatever becomes of it, so there is none to release.
            (
                board.allocate_arena_lane_port(&prepared.thread_id, range)?,
                false,
            )
        } else {
            crate::ports::allocate_for_launch(board, &prepared.task.id, &prepared.thread_id)?
        };
        allocated_port = newly_allocated.then_some(port);
        let mut config = agent_runtime::runtime::LaunchConfig::new(
            prepared.thread_id.clone(),
            worktree.cwd.display().to_string(),
        );
        config.project = crate::commands::thread_project(Path::new(&prepared.task.project_root));
        config.prompt = Some(match (&prepared.grill_spec, &prepared.spec_path) {
            // Every lane is sent the bytes the person read, so nothing is composed again.
            _ if prepared.lane.is_some() => view.prompt.clone(),
            (Some(text), Some(path)) => {
                // The runtime's own refusal, not a hook: the Grill only reads (spec 018 US1).
                if prepared.profile.runtime_id == agent_runtime::claude::RUNTIME_ID {
                    config.disallowed_tools = agent_runtime::claude::read_only_disallowed();
                }
                grill_prompt(&prepared.task, &prepared.criteria, path, text)
            }
            _ => launch_prompt(
                &prepared.task,
                &prepared.criteria,
                prepared.spec_path.as_deref(),
                &crate::knowledge::prompt_line(&prepared.notes_path, prepared.notes.len()),
                &view.branch,
                &port.to_string(),
                prepared.review_note.as_deref(),
                prepared
                    .handoff
                    .as_ref()
                    .map(|packet| packet.text.as_str())
                    .or(prepared.orbit_packet.as_deref()),
                &prepared.decisions,
                prepared.role.as_ref(),
                &prepared.skills.0,
            ),
        });
        submitted_prompt = config.prompt.clone().unwrap_or_default();
        if prepared.handoff.is_some() {
            // Sent once the Thread is registered, by the one path that records a handoff.
            config.prompt = None;
        }
        config.task_title = Some(prepared.task.title.clone());
        config.model = view.model.clone();
        config.effort = view.effort.clone();
        config.permission_mode = prepared.profile.permission_mode.clone();
        config.permission_level = prepared
            .role
            .as_ref()
            .map(|role| role.permission)
            .unwrap_or_default();
        config.role_tools = role_hold(prepared).map(|role| role.tools);
        config.token_limited = board
            .token_use(&prepared.task.id)
            .map_err(|e| CommandError::new("board_unreadable", e))?
            .is_some_and(|tokens| tokens.limit.is_some());
        config.env = prepared.env.clone();
        config
            .env
            .extend(crate::drive::thread_env(prepared.thread_id.as_str()));
        // Not into a container, whose agent sees the checkout at another path; and not where
        // the profile names a feature itself (`SPECIFY_FEATURE` or either of ours), which is the
        // person's own choice and would otherwise be a second feature for spec-kit to report.
        if plan.is_none()
            && !config
                .env
                .iter()
                .any(|(name, _)| name.starts_with("SPECIFY_FEATURE"))
        {
            config.env.extend(crate::speckit::launch_env(
                board,
                &prepared.task,
                &worktree.cwd,
            )?);
        }
        config.binary = view
            .profiles
            .iter()
            .find(|p| p.id == prepared.profile.id)
            .and_then(|p| p.located.as_ref())
            .and_then(|l| l.path())
            .map(|p| p.display().to_string())
            .or_else(|| Some(prepared.profile.binary.clone()).filter(|p| !p.is_empty()));
        config.extra_args = prepared.profile.args.clone();
        config.acp_protocol = prepared.profile.acp_protocol;
        config.offered_mcp = prepared.offered_mcp.clone();
        let mut config = config
            .with_port(Some(port))
            .with_agent_marker(&prepared.profile.runtime_id);
        if let Some(plan) = plan {
            // On disk before the client is spawned, so a crash after the spawn leaves the
            // container findable (A1 part 7). Written or nothing is started.
            use agent_runtime::isolation as iso;
            let name = plan.name.clone().unwrap_or_default();
            let path = iso::record_path(
                &docker.records,
                prepared.task.id.as_str(),
                prepared.thread_id.as_str(),
            );
            iso::write_record(
                &path,
                &iso::ContainerRecord {
                    container: name.clone(),
                    docker: plan.docker.path.clone(),
                    socket: plan.docker.destination.socket.clone(),
                    daemon_id: plan.docker.destination.daemon_id.clone(),
                    task: prepared.task.id.to_string(),
                    thread: prepared.thread_id.to_string(),
                    worktree: worktree.path.clone(),
                    branch: view.branch.clone(),
                    port: allocated_port,
                    owner_pid: std::process::id(),
                    written_at: tervin_core::now(),
                    outcome: None,
                    error_code: None,
                    cleaned_at: None,
                    client: None,
                    handed_from: prepared.handed_from(),
                },
            )
            .map_err(|e| CommandError::new("container_record", e))?;
            recorded = Some(path.clone());
            config.container = Some(iso::ContainerIdentity {
                name,
                thread: prepared.thread_id.clone(),
                docker: plan.docker.clone(),
                record: path,
            });
            config = iso::wrap(config, plan);
        }
        let config = crate::project_extras::agents::without_now(
            ledger,
            config,
            &prepared.profile.runtime_id,
            &worktree.cwd,
        );
        // The checkout is the base commit, not the tree the preview read, and the last read
        // before the agent starts: a project folder of a named skill there, or a folder gone
        // since, is refused here rather than named (review D-2, D-4).
        // Only a name the prompt carries must still resolve; one the preview left out may
        // resolve here and stays out (diff review 3).
        let (here, digests) = skills_now(&worktree.cwd, &worktree.path);
        let lost: Vec<String> = prepared
            .skills
            .0
            .iter()
            .filter(|shown| shown.resolved)
            .filter_map(|shown| here.iter().find(|s| s.name == shown.name && !s.resolved))
            .map(|s| format!("{}: {}", s.name, s.reason.as_deref().unwrap_or_default()))
            .collect();
        if !lost.is_empty() {
            // The working tree the preview reads differs from the base, so a preview again
            // shows the same: say what the base holds.
            return Err(CommandError::new(
                "stale_preview",
                format!(
                    "In the launch checkout, {} Nothing was started. Take the name off the \
                     Role or launch from another base.",
                    lost.join(" ")
                ),
            ));
        }
        if !prepared.skills.1.iter().all(|seen| digests.contains(seen)) {
            return Err(CommandError::new(
                "stale_preview",
                "A skill this Role names changed since the preview. Nothing was started; \
                 preview again.",
            ));
        }
        // The last read before the agent starts, as the skills' is: a route a repository's
        // rules picked holds only while consent still covers the bytes they were read from.
        // The answer first and the bytes second, so a file replaced between the two reads
        // differs from the digest rather than passing under an answer read before it.
        routing_still_consented(ledger, prepared)?;
        routine_still_stands(board, prepared)?;
        if let Some(run) = &prepared.leased {
            crate::scf_runner::still_held(ledger, run)
                .map_err(|why| CommandError::new("stale_preview", why))?;
        }
        let launched = start(config)?;
        Ok((worktree, port, launched))
    })();
    run.ended_at = tervin_core::now();
    run.intent = intent(&submitted_prompt, None);
    match attempt {
        Ok((worktree, port, launched)) => {
            run.outcome = Outcome::Ok;
            let mut problems = Vec::new();
            if let Err(e) = ledger.append_run(&run) {
                problems.push(format!("launch ledger row could not be written: {e}"));
            }
            let path = worktree.path.display().to_string();
            let role_id = view.role_id.as_ref();
            let finished = if prepared.lane.is_some() {
                board.finish_arena_lane(&prepared.thread_id, &path, role_id, tier)
            } else {
                board.finish_task_launch(
                    &prepared.task.id,
                    &prepared.thread_id,
                    &worktree.branch,
                    &path,
                    role_id,
                    tier,
                    &prepared.mover(),
                )
            };
            let task = match finished {
                Ok(task) => task,
                Err(e) => {
                    problems.push(format!("Task launch metadata could not be completed: {e}"));
                    board
                        .task(&prepared.task.id)
                        .ok()
                        .flatten()
                        .unwrap_or_else(|| prepared.task.clone())
                }
            };
            if let Some(path) = &recorded {
                if let Err(e) =
                    record_outcome(path, agent_runtime::isolation::Outcome::Launched, None)
                {
                    problems.push(e);
                }
            }
            // Once the agent exists, so a start that failed leaves no row (spec 002 US4). A
            // record is evidence for the person and decides nothing, so losing one is logged
            // rather than told as a launch that half failed.
            if let Some(route) = &view.route {
                let row = tervin_work::RouteRecord {
                    id: tervin_work::mint_id("route"),
                    project_root: prepared.task.project_root.clone(),
                    source: tervin_work::RouteSource::Window,
                    thread_id: Some(prepared.thread_id.to_string()),
                    task_id: Some(prepared.task.id.clone()),
                    runtime_id: route.runtime_id.clone(),
                    profile_id: route.profile_id.clone(),
                    rule: route.rule.clone(),
                    overridden_rule: route.overridden_rule.clone(),
                    cwd: run.cwd.clone(),
                    dirty_at_start: None,
                    started_at: run.started_at,
                    ended_at: None,
                    exit_code: None,
                    signal: None,
                    rating: None,
                    rated_at: None,
                };
                if let Err(e) = board.record_route(&row) {
                    tracing::warn!(error = %e, "the launch's route was not recorded");
                }
            }
            let role = prepared.role.as_ref().map(|role| tervin_core::ThreadRole {
                id: role.id.clone(),
                name: role.name.clone(),
                glyph: role.glyph,
                colour: role.colour.clone(),
                permission: role.permission,
                tools: Some(role.tools.clone()),
            });
            let handoff = prepared
                .handoff
                .clone()
                .map(|packet| (packet, submitted_prompt));
            Ok(LaunchAttempt {task, role, worktree, port, tier, launched, task_hold, handoff, problem:(!problems.is_empty()).then(|| format!("Agent started, but {}. Do not retry it as a new launch; the started agent still needs to be stopped or completed.", problems.join("; ")))})
        }
        Err(error) => {
            let error: CommandError = error;
            let code = error.code;
            let mut message = error.message;
            // Before the Ledger row and before anything is released (A1 part 9). A write
            // that fails leaves no outcome, which recovery reads as uncertain.
            if let Some(path) = &recorded {
                if let Err(e) =
                    record_outcome(path, agent_runtime::isolation::Outcome::Failed, Some(&code))
                {
                    message.push_str(&format!(" {e}."));
                }
            }
            let unconfirmed = code == "container_unconfirmed";
            if unconfirmed {
                if let Some(worktree) = &created {
                    message.push_str(&format!(
                        " It may still be running with {} mounted, so the worktree, its branch and the Task's launch claim are kept until it is.",
                        worktree.path.display()
                    ));
                }
            }
            // Nothing watches for this one to end, so the sentence says how the claim is let go.
            let unseen = code == PROCESS_UNCONFIRMED;
            if unseen {
                message.push_str(&format!(
                    ". It may still be working in {}, so that worktree, its branch and the Task's \
                     launch claim are kept. Once you have seen that it ended, move the Task to \
                     Review, through In progress if it is not there yet, and {}.",
                    view.worktree,
                    if prepared.lane.is_some() {
                        "pick another lane or reject it"
                    } else {
                        "send it back"
                    }
                ));
            }
            run.intent = intent(&submitted_prompt, Some(&message));
            if let Err(e) = ledger.append_run(&run) {
                message.push_str(&format!(" Launch ledger row could not be written: {e}"));
            }
            if unconfirmed || unseen {
                return Err(CommandError::new(&code, message));
            }
            // An adapter's ordinary error comes only after it saw the container gone, so the
            // record goes first and then the checkout; a record that stays is the reaper's.
            if let Some(path) = &recorded {
                if let Err(e) = agent_runtime::isolation::remove_record(path) {
                    message.push_str(&format!(" {e}, so the worktree, its branch and the Task's launch claim are kept until Tervin removes it."));
                    return Err(CommandError::new("container_unconfirmed", message));
                }
            }
            if let Some(worktree) = created {
                // Git owns the dirty-work refusal. A failed runtime may have written
                // before refusing, so never force-delete this checkout or its branch.
                if let Err(e) =
                    remove_thread_worktree(git, &worktree.repo, &worktree.path, &docker.records)
                {
                    message.push_str(&format!(
                        " Worktree kept at {}: {e}",
                        worktree.path.display()
                    ));
                } else if let Err(e) = git.delete_branch(&worktree.repo, &worktree.branch) {
                    message.push_str(&format!(" Branch kept: {e}"));
                }
            }
            // A lane's claim is ended by the arena, with this whole sentence on its row.
            if prepared.lane.is_none() {
                if let Err(e) = board.release_task_launch(
                    &prepared.task.id,
                    &prepared.thread_id,
                    allocated_port,
                    prepared.handed_from().as_ref(),
                ) {
                    message.push_str(&format!(" Launch claim could not be released: {e}"));
                }
            }
            Err(CommandError::new(&code, message))
        }
    }
}

/// Rate the route `thread_id` was launched on (spec 002 B4): that row's rating and when, and
/// nothing else. No code path reads a rating to change a rule.
pub fn rate_route(
    board: &Board,
    thread_id: &str,
    rating: tervin_work::RouteRating,
) -> Result<tervin_work::RouteRecord> {
    board
        .rate_thread_route(thread_id, rating)
        .map_err(|e| match e {
            tervin_work::WorkError::NotFound { .. } => CommandError::new(
                "no_route",
                "This Thread was not launched on a recorded route, so there is nothing to rate.",
            ),
            e => CommandError::new("board_unwritable", e),
        })
}

#[tauri::command]
pub async fn route_rate(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    rating: tervin_work::RouteRating,
) -> Result<tervin_work::RouteRecord> {
    let state = state.inner().clone();
    blocking(move || rate_route(&state.work, &thread_id, rating)).await
}

/// The route `thread_id` was launched on, or `None` where none was recorded (spec 002 B5).
#[tauri::command]
pub async fn route_show(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
) -> Result<Option<tervin_work::RouteRecord>> {
    let state = state.inner().clone();
    blocking(move || {
        state
            .work
            .thread_route(&thread_id)
            .map_err(|e| CommandError::new("board_unreadable", e))
    })
    .await
}

#[tauri::command]
pub async fn launch_preview(
    state: State<'_, Arc<AppState>>,
    draft: LaunchDraft,
) -> Result<LaunchPreview> {
    let state = state.inner().clone();
    blocking(move || {
        let prepared = prepare_launch(&state, &state.project_root(), &draft)?;
        let view = prepared.view.clone();
        let from = prepared.handoff.as_ref().map(|packet| packet.from.clone());
        state.launches.remember(prepared);
        // Asked once it is kept: a Thread forgotten while this was composed is found gone here,
        // and one forgotten later takes the kept preview with it.
        if let Some(from) = from {
            if !state.store.thread_exists(&from)? {
                state.launches.forget_packets(&state.store);
                return Err(CommandError::new(
                    "stale_preview",
                    "The Thread this handoff was built from was forgotten.",
                ));
            }
        }
        Ok(view)
    })
    .await
}

/// The launch `draft` composes in project `root`, as the Launch modal's preview shows it: what
/// [`launch_preview`] remembers for the person's submit, and what `tervin ctl launch-task`
/// Whether the repository routing rules a preview used are still the ones on disk and still
/// consented to: checked at submit and again just before the agent starts. Consent is read on
/// both sides of the directory's read, so neither a file changed nor consent withdrawn while
/// it was read passes.
pub fn routing_still_consented(
    ledger: &block_engine::Store,
    prepared: &PreparedLaunch,
) -> Result<()> {
    let Some((root, digest)) = &prepared.routing_consented else {
        return Ok(());
    };
    let given = || {
        matches!(
            crate::state::read_consent(ledger, root, digest),
            crate::state::Consent::Given { .. }
        )
    };
    if !given() || &block_engine::workspace_dir::discover(root).digest != digest || !given() {
        return Err(CommandError::new(
            "stale_preview",
            "The repository's routing rules or your consent to them changed since the \
             preview. Nothing was started; preview again.",
        ));
    }
    Ok(())
}

/// launches at once (spec 040 T020), in the project whose rules allowed it. Blocking.
pub fn prepare_launch(
    state: &Arc<AppState>,
    root: &Path,
    draft: &LaunchDraft,
) -> Result<PreparedLaunch> {
    prepare_beside(state, root, draft, None)
}

/// [`prepare_launch`], with the packet of the lane before it in an arena: its text says when it was
/// built, so two lanes that built their own would never be sent the same bytes.
pub(crate) fn prepare_beside(
    state: &Arc<AppState>,
    root: &Path,
    draft: &LaunchDraft,
    beside: Option<crate::commands::TaskPacket>,
) -> Result<PreparedLaunch> {
    arena::settle_abandoned(&state.work);
    crate::remote::settle_cut_short(&state.work, &state.store);
    // A host's disconnect setting is the person's, from the store, never the draft's.
    let mut draft = draft.clone();
    if let Some(host) = draft.host.as_mut() {
        host.disconnect = crate::remote::disconnect(&state.store, host.alias.trim());
    }
    let draft = &draft;
    {
        // One read, so the profiles, the rules and the default all come from the same file.
        let config = state.profiles.read().clone();
        let profiles = &config.profiles;
        let runtimes: std::collections::HashMap<_, _> = profiles
            .iter()
            .filter_map(|p| {
                state
                    .agents
                    .read()
                    .get(&p.runtime_id)
                    .map(|r| (p.runtime_id.clone(), r))
            })
            .collect();
        let options = runtimes
            .iter()
            .map(|(id, runtime)| (id.clone(), runtime.launch_options()))
            .collect();
        let mut docker = launch_isolation(state, root);
        docker.routing = launch_routing(
            &state.store,
            root,
            &config.routing.rules,
            config.default_profile.as_deref(),
        );
        if draft.purpose == LaunchPurpose::Handoff {
            let id = TaskId::from_external(&draft.task_id);
            let holder = task_row(&state.work, &project_key(root), &id)?.thread_id;
            if let Some(from) = holder {
                let earlier = beside
                    .or_else(|| state.launches.packet(&from))
                    .or_else(|| state.arenas.packet(&from));
                docker.packet = Some(crate::commands::task_packet(
                    &state.store,
                    &state.handoff_snapshots,
                    &from,
                    &crate::commands::runtime_display_names(&state.agents.read()),
                    earlier,
                )?);
            }
        }
        let mut prepared = preview_launch(
            &state.work,
            &state.git,
            root,
            &tervin_core::paths::worktrees_dir(),
            profiles,
            &options,
            draft,
            &docker,
        )?;
        prepared.runtime = runtimes.get(&prepared.profile.runtime_id).cloned();
        let (row, offered) = proofmesh_row(
            &state.proofmesh,
            root,
            prepared.view.isolation,
            prepared.runtime.as_deref(),
            draft.proofmesh,
        );
        prepared.view.proofmesh = row;
        prepared.offered_mcp = offered;
        Ok(prepared)
    }
}

/// Proofmesh's row for one launch (#339), and the server it gives the launch when chosen.
///
/// Offered only where the installed `proofmesh` knows this project and the agent can be given
/// a server for one launch. A container launch is not offered it: the program is on this Mac.
pub fn proofmesh_row(
    proofmesh: &crate::proofmesh::Proofmesh,
    root: &Path,
    isolation: Isolation,
    runtime: Option<&dyn agent_runtime::runtime::AgentRuntime>,
    chosen: bool,
) -> (ProofmeshRow, Option<agent_runtime::mcp::OfferedServer>) {
    let unavailable = |note: String| {
        (
            ProofmeshRow {
                available: false,
                note,
                adds: None,
            },
            None,
        )
    };
    if isolation != Isolation::Worktree {
        return unavailable(
            "Proofmesh is not offered to a container launch: it is installed on this Mac, outside the container.".into(),
        );
    }
    let Some(runtime) = runtime else {
        return unavailable("Proofmesh is not offered: this agent is not available.".into());
    };
    let path = match proofmesh.offer(root) {
        Ok(path) => path,
        Err(why) => return unavailable(format!("Proofmesh is not offered. {why}")),
    };
    let server = agent_runtime::mcp::OfferedServer::new(
        "proofmesh",
        path.display().to_string(),
        vec!["mcp".into()],
    );
    let Some((server, adds)) = server.and_then(|s| runtime.mcp_offer(&s).map(|adds| (s, adds)))
    else {
        return unavailable(format!(
            "Proofmesh is not offered: Tervin cannot give {} a server for one launch.",
            runtime.identity().display_name
        ));
    };
    (
        ProofmeshRow {
            available: true,
            // What `proofmesh mcp` is, not what Tervin would like it to be: its core tools answer
            // about every repository it knows, and a strict-freshness question starts an index.
            note: "Gives this agent `proofmesh mcp` for this launch only: Proofmesh's core code-graph tools, local, with no network. They answer about every project Proofmesh knows, not only this one, and can start an index when asked for a current answer. Answers come from the last index, not this copy's uncommitted edits.".into(),
            adds: chosen.then_some(adds),
        },
        chosen.then_some(server),
    )
}

/// What `isolation_probe` may do: a closed choice, so nothing else selects a container.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProbeAction {
    /// `docker info` and `image inspect` of the saved image. Starts no container; what
    /// Settings and the launch modal send when they open.
    Read,
    /// The above, then the version read and an observation for one profile's agent, each a
    /// container under the launch's own flags. Sent only by a press.
    CheckImage { profile_id: String },
}

/// A container whose cleanup the reaper has not confirmed, as it last found it.
#[derive(Debug, Clone, Serialize)]
pub struct UnconfirmedContainer {
    pub record: PathBuf,
    pub said: String,
}

/// What Settings and the launch modal read about docker (008 T036).
#[derive(Debug, Clone, Serialize)]
pub struct IsolationStatus {
    pub probe: agent_runtime::isolation::Probe,
    /// Every observation kept, each with what it was about and when it was taken.
    pub observed: Vec<agent_runtime::isolation::Observation>,
    pub defaults: crate::isolation_defaults::Saved,
    pub unconfirmed: Vec<UnconfirmedContainer>,
    /// `.tervin/Dockerfile` as it was read for this answer, or `None` when there is none.
    pub dockerfile: Option<DockerfileShown>,
}

/// What Settings shows of `.tervin/Dockerfile`, for a person deciding whether to consent to it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum DockerfileShown {
    /// The text and its digest are one read, so consent to the digest is consent to the text.
    Read {
        text: String,
        digest: String,
    },
    Unusable {
        reason: String,
    },
}

/// Read `.tervin/Dockerfile` at `root` for Settings. Builds nothing and records nothing.
pub fn dockerfile_shown(root: &Path) -> Option<DockerfileShown> {
    Some(match block_engine::workspace_dir::dockerfile(root)? {
        Ok(file) => DockerfileShown::Read {
            text: file.text,
            digest: file.digest,
        },
        Err(problem) => DockerfileShown::Unusable {
            reason: problem.sentence(),
        },
    })
}

/// What `probe` answered for `action`, and the observations a check made. `probe` is
/// `isolation::probe` in the app and a stand-in docker in a test. The saved image is the one
/// asked about, so the preview can compare its pinned id with what the tag names now.
pub fn read_docker(
    action: &ProbeAction,
    profiles: &[agent_runtime::profile::AgentProfile],
    saved: &crate::isolation_defaults::Saved,
    probe: impl FnOnce(
        Option<&str>,
        Option<&str>,
        std::time::Instant,
    ) -> agent_runtime::isolation::Probe,
) -> Result<(
    agent_runtime::isolation::Probe,
    Vec<agent_runtime::isolation::Observation>,
)> {
    use agent_runtime::isolation as iso;
    let image = saved.defaults().and_then(|d| d.image.as_deref());
    let ProbeAction::CheckImage { profile_id } = action else {
        return Ok((
            probe(image, None, std::time::Instant::now() + iso::READ_DEADLINE),
            Vec::new(),
        ));
    };
    let profile = profiles
        .iter()
        .find(|p| &p.id == profile_id)
        .ok_or_else(|| CommandError::new("no_profile", "No profile has that id."))?;
    if let Some(hold) = iso::container_hold(&profile.runtime_id, &profile.binary) {
        return Err(CommandError::new("held_back", hold));
    }
    let agent = Path::new(&profile.binary)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| {
            CommandError::new(
                "no_agent",
                format!(
                    "Profile {} names no agent to run in the image.",
                    profile.name
                ),
            )
        })?;
    let deadline = std::time::Instant::now() + iso::CHECK_DEADLINE;
    let found = probe(image, Some(agent), deadline);
    let (Some(docker), Some(image)) = (found.pinned(), found.image.clone()) else {
        return Ok((found, Vec::new()));
    };
    // A directory of this process's own, mounted in place of a worktree: what is observed
    // is the flags and the image, and nobody's checkout is a place to write a probe.
    let scratch =
        std::env::temp_dir().join(format!("tervin-observe-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir(&scratch)?;
    let scratch_real = scratch.canonicalize()?;
    let mut observed = Vec::new();
    for tier in [Isolation::Container, Isolation::Gvisor] {
        if iso::unmet(&found, tier).is_none() {
            let mut plan = iso::Plan::for_probe(docker.clone(), image.clone(), agent);
            plan.tier = tier;
            observed.push(iso::observe(&plan, &scratch_real, deadline));
        }
    }
    let _ = std::fs::remove_dir_all(&scratch);
    Ok((found, observed))
}

/// Keep `observed`, each replacing an earlier one about the same destination, tier, image
/// and agent, so the list is bounded by what was asked about rather than by presses.
pub fn keep_observations(
    held: &mut Vec<agent_runtime::isolation::Observation>,
    observed: Vec<agent_runtime::isolation::Observation>,
) {
    for o in observed {
        held.retain(|k| {
            !(k.destination == o.destination
                && k.tier == o.tier
                && k.image_id == o.image_id
                && k.agent == o.agent)
        });
        held.push(o);
    }
}

#[tauri::command]
pub async fn isolation_probe(
    state: State<'_, Arc<AppState>>,
    action: ProbeAction,
) -> Result<IsolationStatus> {
    let state = state.inner().clone();
    let root = state.project_root();
    blocking(move || {
        let saved = crate::isolation_defaults::read(&crate::isolation_defaults::path(), &root);
        let profiles = state.profiles.read().profiles.clone();
        let (probe, observed) =
            read_docker(&action, &profiles, &saved, agent_runtime::isolation::probe)?;
        let mut held = state.isolation.write();
        held.probe = probe;
        keep_observations(&mut held.observations, observed);
        Ok(IsolationStatus {
            probe: held.probe.clone(),
            observed: held.observations.clone(),
            defaults: saved,
            unconfirmed: crate::containers::notes()
                .into_iter()
                .map(|(record, said)| UnconfirmedContainer { record, said })
                .collect(),
            dockerfile: dockerfile_shown(&root),
        })
    })
    .await
}

/// What Settings saves for this project (008 T036).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IsolationDefaultsDraft {
    pub default_tier: Isolation,
    pub image: Option<String>,
    pub image_source: Option<crate::isolation_defaults::ImageSource>,
    #[serde(default)]
    pub extra_mounts: Vec<agent_runtime::isolation::Mount>,
    /// The `.tervin/Dockerfile` digest the window showed when the person consented.
    pub consented_digest: Option<String>,
}

/// Save `draft` as the project's defaults at `root`, in `path`. Consent is to the bytes the
/// window showed, so the file is read again and a different digest stores nothing. The image
/// is pinned by the id docker prints for it now, through the socket `probe` pinned.
pub fn save_defaults(
    path: &Path,
    root: &Path,
    draft: &IsolationDefaultsDraft,
    probe: &agent_runtime::isolation::Probe,
) -> Result<crate::isolation_defaults::ProjectIsolation> {
    use crate::isolation_defaults::ImageSource;
    use agent_runtime::isolation as iso;
    if let Some(shown) = &draft.consented_digest {
        let now = block_engine::workspace_dir::dockerfile(root).and_then(|read| read.ok());
        if now.map(|file| file.digest).as_ref() != Some(shown) {
            return Err(CommandError::new(
                "consent_stale",
                "`.tervin/Dockerfile` changed after you read it; read it again. Nothing was saved.",
            ));
        }
    } else if draft.image_source == Some(ImageSource::Dockerfile) {
        return Err(CommandError::new(
            "consent_required",
            "An image built from `.tervin/Dockerfile` is used only after you consent to the file's bytes. Nothing was saved.",
        ));
    }
    for mount in &draft.extra_mounts {
        if !mount.host.is_absolute() || !mount.guest.is_absolute() {
            return Err(CommandError::new(
                "mount_relative",
                format!(
                    "A mount is written as two absolute paths; {} at {} is not.",
                    mount.host.display(),
                    mount.guest.display()
                ),
            ));
        }
    }
    let image = draft
        .image
        .as_deref()
        .map(str::trim)
        .filter(|tag| !tag.is_empty());
    let image_id = match image {
        None => None,
        // Passed to `docker image inspect` as an argument, so it may not read as a flag.
        Some(tag)
            if tag.starts_with('-') || tag.chars().any(|c| c.is_whitespace() || c.is_control()) =>
        {
            return Err(CommandError::new(
                "image_name",
                format!("{tag:?} is not an image name."),
            ));
        }
        Some(tag) => {
            let docker = probe.pinned().ok_or_else(|| {
                CommandError::new(
                    "docker_unchecked",
                    format!(
                        "The image's id could not be read, so it was not saved: {}.",
                        iso::unmet(probe, Isolation::Container)
                            .unwrap_or_else(|| iso::COULD_NOT_CHECK.into())
                    ),
                )
            })?;
            let found = iso::inspect_image(&docker, tag, std::time::Instant::now() + iso::READ_DEADLINE)
                .ok_or_else(|| {
                    CommandError::new(
                        "no_image",
                        format!("Docker did not report image {tag} in its local store, so it was not saved: build it with `docker build -t {tag} .tervin`. Tervin never pulls an image."),
                    )
                })?;
            Some(found.digest)
        }
    };
    let defaults = crate::isolation_defaults::ProjectIsolation {
        default_tier: draft.default_tier,
        image: image.map(String::from),
        image_id,
        image_source: image.and(draft.image_source),
        consented_digest: draft.consented_digest.clone(),
        extra_mounts: draft.extra_mounts.clone(),
    };
    crate::isolation_defaults::save(path, root, &defaults)
        .map_err(|why| CommandError::new("defaults_unsaved", why))?;
    Ok(defaults)
}

/// Save `draft` as the open project's defaults, only while the open project is still
/// `expected_project`, the root Settings read the draft's fields for. The value is compared
/// and never written to: the destination is the host's own root.
pub fn save_project_defaults(
    state: &AppState,
    expected_project: &str,
    draft: &IsolationDefaultsDraft,
) -> Result<crate::isolation_defaults::ProjectIsolation> {
    let root = state.project_root();
    if Path::new(expected_project) != root {
        return Err(CommandError::new(
            "project_moved",
            format!(
                "These defaults were read for {expected_project}, and the open project is now \
                 {}. Nothing was saved.",
                root.display()
            ),
        ));
    }
    let probe = state.isolation.read().probe.clone();
    save_defaults(&crate::isolation_defaults::path(), &root, draft, &probe)
}

#[tauri::command]
pub async fn isolation_defaults_save(
    state: State<'_, Arc<AppState>>,
    expected_project: String,
    draft: IsolationDefaultsDraft,
) -> Result<crate::isolation_defaults::ProjectIsolation> {
    let state = state.inner().clone();
    blocking(move || save_project_defaults(&state, &expected_project, &draft)).await
}

/// What each host's run does while no one is attached, for the hosts with a saved choice;
/// every other host waits (spec 045, `remote.rs`).
#[tauri::command]
pub async fn remote_disconnect_settings(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
) -> Result<std::collections::BTreeMap<String, crate::remote::Disconnect>> {
    let state = state.inner().clone();
    blocking(move || Ok(crate::remote::disconnect_settings(&state.store))).await
}

/// Save what `alias`'s runs do while no one is attached. Deny-only is refused with its reason;
/// a launch already on the host keeps the setting it was launched with.
#[tauri::command]
pub async fn remote_disconnect_setting_save(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    alias: String,
    setting: crate::remote::Disconnect,
) -> Result<()> {
    let state = state.inner().clone();
    blocking(move || crate::remote::save_disconnect(&state.store, &alias, setting)).await
}

/// Fetch a run's branch from its host into a worktree here (spec 045, `remote.rs`), and list
/// that worktree as Review lists a local launch's.
#[tauri::command]
pub async fn remote_fetch(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    task_id: String,
) -> Result<crate::remote::Fetched> {
    let state = state.inner().clone();
    blocking(move || {
        let root = state.project_root();
        let task = task_row(
            &state.work,
            &project_key(&root),
            &tervin_core::TaskId::from_external(&task_id),
        )?;
        let fetched = crate::remote::fetch(
            &state.work,
            &state.git,
            &root,
            &tervin_core::paths::worktrees_dir(),
            &task.id,
            &crate::remote::Ssh::default(),
        )?;
        if let (Some(thread), Some(path), Some(branch), Some(repo)) = (
            &fetched.task.thread_id,
            &fetched.task.worktree,
            &fetched.task.branch,
            state.git.repo_root(&root),
        ) {
            state.worktrees.write().insert(
                thread.clone(),
                crate::state::ThreadWorktree {
                    path: PathBuf::from(path),
                    cwd: PathBuf::from(path),
                    repo,
                    branch: branch.clone(),
                },
            );
        }
        Ok(fetched)
    })
    .await
}

/// Reconnect one card's run on its host (spec 045, `remote.rs`), and draw its session as
/// tabs where tmux listed one.
#[tauri::command]
pub async fn remote_reconnect(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    cols: u16,
    rows: u16,
) -> Result<crate::remote::Reconnected> {
    use tauri::Emitter as _;
    let state = state.inner().clone();
    blocking(move || {
        // A card of the open project's board, as every Task command reads one.
        let task = task_row(
            &state.work,
            &project_key(&state.project_root()),
            &tervin_core::TaskId::from_external(&task_id),
        )?;
        // One that may not have started there is not reached as a run that did (spec 063).
        if let Some(report) =
            crate::remote::moving::settle(&state, &task.id, &crate::remote::shell::ssh())?
        {
            return Ok(crate::remote::Reconnected {
                heard: crate::remote::Heard::Missing,
                report,
                attached: None,
            });
        }
        let events: crate::tmux_cc::CcEventSink = std::sync::Arc::new(move |event| {
            let _ = app.emit("tmuxcc://event", &event);
        });
        let ssh = crate::remote::moving::way_back(&state.work, &task.id)?;
        let back = crate::remote::reconnect(
            &state.work,
            &state.tmux_cc,
            &task.id,
            &ssh,
            cols,
            rows,
            events,
        )?;
        crate::remote::offer_resume(&state.store, &task.id, |runtime| {
            state
                .agents
                .read()
                .get(runtime)
                .map(|r| r.capabilities().resume)
        });
        Ok(back)
    })
    .await
}

/// Start the host CLI's own resume of a run tmux listed as ended or gone (spec 045 US5).
#[tauri::command]
pub async fn remote_resume(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    task_id: String,
) -> Result<Task> {
    let state = state.inner().clone();
    blocking(move || {
        let task = task_row(
            &state.work,
            &project_key(&state.project_root()),
            &tervin_core::TaskId::from_external(&task_id),
        )?;
        crate::remote::resume(
            &state.work,
            &state.store,
            &task.id,
            &crate::remote::Ssh::default(),
        )
    })
    .await
}

#[tauri::command]
pub async fn task_launch(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    draft: LaunchDraft,
) -> Result<Task> {
    let state = state.inner().clone();
    let prepared = state.launches.take(&draft, &state.project_root())?;
    launch_prepared(state, app, prepared).await
}

/// [`launch_prepared`] for a launch on a host. Not a child of this window: the host's tmux holds it,
/// and no Thread is registered.
pub async fn launch_on_host(
    state: Arc<AppState>,
    prepared: PreparedLaunch,
    ssh: crate::remote::Ssh,
) -> Result<Task> {
    // As for a launch here: a session of this Task that went on in this window holds no claim, so
    // the board alone would start a second agent beside it (#844).
    let bridge = tokio::runtime::Handle::current();
    blocking(move || {
        let ordered = match state.store.ran_for(&prepared.task.id)? {
            true => Some(state.verdicts.blocking_lock()),
            false => None,
        };
        bridge.block_on(refuse_beside(&state, &prepared.task.id, &[]))?;
        // Let go once the board names this launch, which refuses such a session from then on: a
        // host that hangs would otherwise hold up every Stop and verdict in this window.
        let claimed = move || drop(ordered);
        crate::remote::launch(&state.work, &state.store, &prepared, &ssh, claimed)
    })
    .await
}

/// Launch what [`prepare_launch`] composed: the one launch path, for the person's submit and for
/// `tervin ctl launch-task` and a routine's fire alike, the Run naming [`PreparedLaunch::launched_by`].
pub async fn launch_prepared(
    state: Arc<AppState>,
    app: tauri::AppHandle,
    prepared: PreparedLaunch,
) -> Result<Task> {
    // A launch prepared in one project is not carried out in another the window has switched to:
    // the socket's was allowed by that project's rule, the person's was shown that project.
    if prepared.task.project_root != project_key(&state.project_root()) {
        return Err(CommandError::new(
            "stale_preview",
            "The open project changed after this launch was prepared. Nothing was launched.",
        ));
    }
    crate::remote::moving::refuse_unsettled(&prepared.task.id)?;
    crate::remote::moving::refuse_profile(&prepared.profile.args, Path::new(""))?;
    if prepared.view.host.is_some() {
        return launch_on_host(state, prepared, crate::remote::Ssh::default()).await;
    }
    crate::commands::refuse_another_program_on_a_built_in(&prepared.profile)?;
    let runtime = prepared.runtime.clone().ok_or_else(|| {
        CommandError::new(
            "no_adapter",
            "The selected runtime is no longer registered.",
        )
    })?;
    let current = runtime.launch_options();
    // A handoff is refused while its maker can still take a prompt, so no resume of the maker may
    // run between that reading and the claim, and a maker forgotten before the send is never sent.
    // A person's resume, stop and forget take the same lock. For a lane, whoever starts it holds
    // that lock, and its maker was confirmed ended when the arena took the Task.
    // An earlier session of the Task can go on as a new Thread, which takes that lock too (#844).
    let mut ordered = None;
    if prepared.lane.is_none()
        && (prepared.handoff.is_some() || state.store.ran_for(&prepared.task.id)?)
    {
        ordered = Some(state.verdicts.lock().await);
    }
    let docker = launch_isolation(&state, &state.project_root());
    if prepared.lane.is_none() {
        confirm_maker_ended(&state, &prepared).await?;
    }
    let host = state.clone();
    let bridge = tokio::runtime::Handle::current();
    let identity = runtime.identity();
    let profile = prepared.profile.clone();
    let thread_id = prepared.thread_id.clone();
    let title = prepared.thread_title();
    let handed = thread_id.clone();
    let task_id = prepared.task.id.clone();
    let grill = prepared.grill_spec.is_some();
    let attempt = blocking(move || {
        attempt_launch(
            &host.work,
            &host.store,
            &host.git,
            &prepared,
            &current,
            &docker,
            |config| {
                // Before the agent exists, so there is no action it can ask about unheld.
                let role = role_hold(&prepared);
                host.hold_to(
                    &config.thread_id,
                    config.permission_level,
                    task_id.clone(),
                    role,
                )
                .map_err(|e| CommandError::new("board_unreadable", e))?;
                let checkout = PathBuf::from(&prepared.view.worktree);
                host.placing.write().insert(
                    config.thread_id.clone(),
                    crate::state::ThreadWorktree {
                        cwd: checkout.join(&prepared.project_subdir),
                        path: checkout,
                        repo: prepared.repo.clone(),
                        branch: prepared.view.branch.clone(),
                    },
                );
                // Held until the agent has started, so no restore runs between the two.
                let _gate = bridge
                    .block_on(crate::checkpoints::held(config.thread_id.as_str()).lock_owned());
                // A handoff's prompt is sent after the start, and its checkpoint is taken there.
                let refused = config.prompt.as_deref().and_then(|prompt| {
                    crate::checkpoints::before_prompt(
                        &host.git,
                        &tervin_core::paths::data_dir(),
                        Path::new(&prepared.view.worktree),
                        config.thread_id.as_str(),
                        prompt,
                    )
                });
                if let Some(refused) = refused {
                    crate::checkpoints::refused(&refused);
                }
                let chosen = (
                    config.model.clone(),
                    config.effort.clone(),
                    config.permission_mode.clone(),
                    config.project.clone(),
                );
                // Again at the last moment: the hold and the checkpoint above take time, and
                // a repository's route is only ever a proposal the person consented to.
                routing_still_consented(&host.store, &prepared)?;
                routine_may_start(&host, &prepared)?;
                // A preview outlives a person taking version 2 back.
                let mut config = config;
                config.acp_protocol = crate::acp_version::still_confirmed(
                    &host.profiles.read().profiles,
                    &prepared.profile,
                );
                bridge
                    .block_on(runtime.launch(config))
                    .map(|launched| (launched, chosen))
                    .map_err(launch_error)
            },
        )
    })
    .await;
    // The reaper now owns the container's cleanup and what the record's outcome says
    // happens to the Task after it (A1 parts 3 and 9).
    if attempt
        .as_ref()
        .is_err_and(|e| e.code == "container_unconfirmed")
    {
        state.containers.hand(&handed);
    }
    if attempt.is_err() {
        state.placing.write().remove(&thread_id);
    }
    let attempt = attempt?;
    let mut problem = attempt.problem.clone();
    let role = attempt.role.clone();
    let port = attempt.port;
    let (launched, (model, effort, permission_mode, project)) = attempt.launched;
    let placement = crate::commands::ThreadPlacement::Isolated {
        worktree: attempt.worktree,
        tier: attempt.tier,
    };
    let mut thread =
        crate::commands::launched_thread(identity, thread_id.clone(), String::new(), title, role);
    if resumable(attempt.tier, grill) {
        thread.launch = Some(tervin_core::thread::LaunchRecord {
            profile_id: profile.id.clone(),
            identity: crate::commands::execution_identity(&profile),
            model,
            effort,
            permission_mode,
            reported_mode: launched.session.session_metadata().reported_mode,
            project,
            repo: placement.worktree().map(|w| w.repo.display().to_string()),
            commit: None,
            tier: attempt.tier,
            task_id: Some(attempt.task.id.clone()),
            port: Some(port),
            continues: None,
            can_fork: false,
        });
    }
    let registration = crate::commands::register_launched_thread(
        &state,
        &app,
        profile,
        thread,
        placement,
        launched,
        Some(attempt.task_hold),
        true,
        crate::commands::Start::New,
    )
    .await;
    if let (Some((packet, text)), true) = (attempt.handoff, registration.is_ok()) {
        let emit = |receipt: &tervin_core::TervinEvent| {
            use tauri::Emitter;
            let _ = app.emit("thread://event", receipt);
        };
        let sent =
            crate::commands::send_task_handoff(&state, &packet, text, &thread_id, emit).await;
        let unsaid = match sent {
            Ok(sent) => sent.receipt_problem,
            Err(e) => Some(e.message),
        };
        problem = match (problem, unsaid) {
            (Some(first), Some(then)) => Some(format!("{first} {then}")),
            (first, then) => first.or(then),
        };
    }
    drop(ordered);
    if let Some(problem) = problem {
        let problem = match registration {
            Ok(_) => problem,
            Err(error) => format!("{problem} {}", error.message),
        };
        return Err(CommandError::new("launch_persistence", problem));
    }
    registration?;
    Ok(attempt.task)
}

#[cfg(test)]
mod tests {
    /// Review of feat-orbit-018c, P1: the checkout is switched after Review was read, while the
    /// Approve waits on a Thread or on Unknot.
    #[test]
    fn a_checkout_moved_while_an_approve_waited_gets_nothing_of_orbits_candidate() {
        let git = git_service::GitService::new();
        if !git.is_available() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let run = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .current_dir(&root)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success(), "git {args:?}: {out:?}");
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        };
        run(&["init", "-q", "-b", "main"]);
        run(&["config", "user.name", "Fixture"]);
        run(&["config", "user.email", "fixture@localhost"]);
        run(&["config", "commit.gpgsign", "false"]);
        run(&["commit", "-q", "--allow-empty", "-m", "a"]);
        let first = run(&["rev-parse", "HEAD"]);
        let commit = |name: &str| {
            std::fs::write(root.join(name), name).unwrap();
            run(&["add", name]);
            run(&["commit", "-q", "-m", name]);
            run(&["rev-parse", "HEAD"])
        };
        let base = commit("unseen");
        run(&["switch", "-q", "--detach"]);
        let candidate = commit("shown");
        let board = Board::open(&dir.path().join(".git/board.sqlite3")).unwrap();
        let draft = TaskDraft {
            spec_id: None,
            title: "Cache".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        };
        let task = create_task(&board, &root.display().to_string(), &draft)
            .unwrap()
            .task;
        let cut = orbit::Cut {
            candidate,
            base,
            branch: "task/x".into(),
            into: "main".into(),
            delivered: None,
        };
        let squash = || squash_for_verdict(&git, &root, &task, Some(&cut), None, "orbit", None);
        // Another branch with the same merge base, then `main` itself moved back.
        run(&["switch", "-q", "-c", "other", &cut.base]);
        let refused = squash().err().unwrap();
        assert_eq!(refused.code, "verdict_destination", "{}", refused.message);
        run(&["switch", "-q", "main"]);
        run(&["reset", "-q", "--hard", &first]);
        let refused = squash().err().unwrap();
        assert!(refused.message.contains("has moved"), "{}", refused.message);
        assert_eq!(run(&["rev-parse", "HEAD"]), first);
        assert!(!run(&["branch"]).contains("task/x"));
        run(&["reset", "-q", "--hard", &cut.base]);
        assert!(squash().is_ok());
    }

    /// Review of feat-orbit-018b, P1: a resumed Thread is built from its record, which carries
    /// none of a Grill's refusals, so a Grill keeps no record to resume from.
    #[test]
    fn a_grill_thread_keeps_no_record_to_resume_from() {
        use super::{resumable, Isolation};
        assert!(resumable(Isolation::Worktree, false));
        assert!(!resumable(Isolation::Worktree, true));
        assert!(!resumable(Isolation::Container, false));
    }

    /// Round 7 of spec 040 Part C, finding 6: a container left unconfirmed under a failed send
    /// is still a container left unconfirmed, so nothing it has mounted is released.
    #[test]
    fn a_container_unconfirmed_inside_a_failed_send_is_reported_as_unconfirmed() {
        use agent_runtime::isolation::{ContainerIdentity, Destination, Docker};
        use agent_runtime::runtime::RuntimeError;
        let unconfirmed = RuntimeError::ContainerUnconfirmed {
            container: Box::new(ContainerIdentity {
                name: "tervin-launch-thr_1".into(),
                thread: tervin_core::ThreadId::from_external("thr_1"),
                docker: Docker {
                    path: "/usr/local/bin/docker".into(),
                    destination: Destination {
                        socket: "/var/run/docker.sock".into(),
                        daemon_id: "daemon-a".into(),
                    },
                },
                record: "/r/task_1.thr_1.toml".into(),
            }),
            cause: "the client record could not be written".into(),
            removal: "no answer within 10s".into(),
        };
        assert_eq!(
            super::launch_error(RuntimeError::possibly_sent(unconfirmed)).code,
            "container_unconfirmed"
        );
    }

    #[test]
    fn a_home_moving_variable_passed_through_from_tervins_environment_moves_the_home() {
        let ambient = |var: &str| (var == "CLAUDE_CONFIG_DIR").then(|| "/other".into());
        let passed = [("CLAUDE_CONFIG_DIR".to_string(), "/other".to_string())];
        assert_eq!(
            super::moved_home_var(&passed, ambient),
            Some("CLAUDE_CONFIG_DIR")
        );
        // The scrub's empty value is a removal.
        let scrubbed = [("CLAUDE_CONFIG_DIR".to_string(), String::new())];
        assert_eq!(super::moved_home_var(&scrubbed, ambient), None);
        // Not named at all, it is inherited; HOME inherited is the home Tervin read.
        let codex = |var: &str| matches!(var, "CODEX_HOME" | "HOME").then(|| "/other".into());
        assert_eq!(super::moved_home_var(&[], codex), Some("CODEX_HOME"));
        let home = |var: &str| (var == "HOME").then(|| "/home".into());
        assert_eq!(super::moved_home_var(&[], home), None);
    }

    use super::*;

    fn tool_role(tools: &[tervin_core::ToolKind]) -> tervin_work::Role {
        let now = tervin_core::now();
        tervin_work::Role {
            id: tervin_core::RoleId::new(),
            project_root: String::new(),
            name: "Reviewer".into(),
            colour: "#7C5CFF".into(),
            glyph: None,
            default_mode: ExecutionMode::SingleAgent,
            instructions: String::new(),
            handoff_rules: Vec::new(),
            subagent_policy: String::new(),
            tools: tools.iter().copied().collect(),
            permission: tervin_core::PermissionLevel::AsRules,
            skills: Vec::new(),
            created_at: now,
            updated_at: now,
        }
    }

    fn tool_profile(
        runtime: &str,
        mode: Option<&str>,
        args: &[&str],
    ) -> agent_runtime::profile::AgentProfile {
        let mut profile: agent_runtime::profile::AgentProfile =
            serde_json::from_value(serde_json::json!({
                "id": "p", "name": "P", "runtime_id": runtime, "binary": runtime,
            }))
            .unwrap();
        profile.permission_mode = mode.map(String::from);
        profile.args = args.iter().map(|a| a.to_string()).collect();
        profile
    }

    #[test]
    fn the_preview_names_the_roles_kinds_and_what_it_lacks_and_how_this_host_holds_them() {
        use tervin_core::ToolKind::*;
        let reviewer = tool_role(&[Read, Shell]);
        let claude = tool_line(Some(&reviewer), &tool_profile("claude-code", None, &[]));
        assert_eq!(claude.kinds, [Read, Shell]);
        assert_eq!(claude.lacks, [Edit, Web, Mcp, Subagent]);
        assert!(
            claude.line.starts_with(
                "Reviewer: read, shell. Not in the Reviewer role: edit, web, mcp, subagent. "
            ),
            "{}",
            claude.line
        );
        assert!(
            claude.line.contains("--disallowed-tools"),
            "{}",
            claude.line
        );
        assert!(
            claude.line.contains("hook cannot be installed is refused"),
            "{}",
            claude.line
        );
        assert!(
            claude.line.contains("could not read its version"),
            "{}",
            claude.line
        );

        let codex = tool_line(Some(&reviewer), &tool_profile("codex", None, &[]));
        assert!(
            codex.line.contains(
                "Only commands Codex asks to run outside its sandbox reach the Role check"
            ),
            "{}",
            codex.line
        );
        assert!(
            codex.line.contains("not launched under this Role"),
            "{}",
            codex.line
        );
        let read_only = tool_line(Some(&tool_role(&[Read])), &tool_profile("codex", None, &[]));
        assert!(
            read_only.line.contains("read-only sandbox"),
            "{}",
            read_only.line
        );
        // Build review P2: the paths the Role does not reach are said on this branch too.
        assert!(
            read_only
                .line
                .contains("MCP tools configured outside it, are not checked"),
            "{}",
            read_only.line
        );
        let exec = tool_line(Some(&reviewer), &tool_profile("codex", Some("exec"), &[]));
        assert!(
            exec.line.contains(
                "codex exec, which asks Tervin nothing, so it is not launched under this Role"
            ),
            "{}",
            exec.line
        );
        let acp = tool_line(Some(&reviewer), &tool_profile("gemini", None, &[]));
        assert!(
            acp.line.contains("session/request_permission"),
            "{}",
            acp.line
        );

        let all = tool_line(
            Some(&tool_role(&tervin_core::ToolKind::ALL)),
            &tool_profile("claude-code", None, &[]),
        );
        assert!(all.lacks.is_empty());
        assert!(
            all.line
                .ends_with("This Role holds every kind; nothing is checked against it."),
            "{}",
            all.line
        );
        let none = tool_line(None, &tool_profile("claude-code", None, &[]));
        assert_eq!(none.line, "No Role: nothing is checked against a tool set.");
    }

    #[test]
    fn no_runtimes_note_is_quoted_on_the_tool_line() {
        use tervin_core::ToolKind::*;
        let line = tool_line(
            Some(&tool_role(&[Read, Shell])),
            &tool_profile("codex", None, &[]),
        )
        .line;
        assert!(
            !line.contains(agent_runtime::codex::app_server::COMMAND_GATE),
            "{line}"
        );
        assert!(!line.contains("to you"), "{line}");
    }

    #[test]
    fn a_profile_asking_for_a_tool_the_role_refuses_is_named() {
        use tervin_core::ToolKind::*;
        let reviewer = tool_role(&[Read, Shell, Web, Subagent]);
        let line = tool_line(
            Some(&reviewer),
            &tool_profile(
                "claude-code",
                None,
                &[
                    "--allowed-tools",
                    "Edit,Bash(git *)",
                    "--allowedTools=mcp__x__write",
                ],
            ),
        )
        .line;
        assert!(line.contains("This profile passes --allowed-tools Edit, which the Reviewer role does not hold; Tervin also passes it as disallowed, and its hook refuses it."), "{line}");
        assert!(line.contains("This profile passes --allowed-tools mcp__x__write, which the Reviewer role does not hold; Tervin's hook refuses it when Claude Code calls it."), "{line}");
        assert!(!line.contains("Bash(git *), which"), "{line}");
        // Build review P3: an `=` inside a value is not the flag's own `=`.
        let line = tool_line(
            Some(&reviewer),
            &tool_profile(
                "claude-code",
                None,
                &["--allowed-tools", "Bash(echo MODE=test)", "Edit"],
            ),
        )
        .line;
        assert!(
            line.contains("passes --allowed-tools Edit, which"),
            "{line}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn proofmesh_is_offered_off_and_adds_only_what_the_person_turned_on() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let program = dir.path().join("proofmesh");
        let root = project.path().canonicalize().unwrap();
        crate::proofmesh::tests::listing(dir.path(), &[("repo_a", "p", &root, false)]);
        let script = format!(
            "#!/bin/sh\ncd \"$(dirname \"$0\")\"\n{}\ncat repos\n",
            crate::proofmesh::tests::LISTS
        );
        std::fs::write(&program, script).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let proofmesh = crate::proofmesh::Proofmesh::scripted(program.clone());
        let claude = agent_runtime::claude::ClaudeCodeRuntime::new();
        let muse = agent_runtime::muse::MuseRuntime::new();

        let (off, none) = proofmesh_row(
            &proofmesh,
            project.path(),
            Isolation::Worktree,
            Some(&claude),
            false,
        );
        assert!(off.available, "{}", off.note);
        assert_eq!((off.adds, none), (None, None));

        let (on, offered) = proofmesh_row(
            &proofmesh,
            project.path(),
            Isolation::Worktree,
            Some(&claude),
            true,
        );
        let offered = offered.expect("offered");
        assert_eq!(offered.command, program.display().to_string());
        assert_eq!(offered.args, ["mcp"]);
        assert_eq!(
            on.adds,
            agent_runtime::runtime::AgentRuntime::mcp_offer(&claude, &offered)
        );
        assert!(on.adds.unwrap().starts_with("--mcp-config "));

        for (row, given) in [
            proofmesh_row(
                &proofmesh,
                project.path(),
                Isolation::Container,
                Some(&claude),
                true,
            ),
            proofmesh_row(
                &proofmesh,
                project.path(),
                Isolation::Worktree,
                Some(&muse),
                true,
            ),
            proofmesh_row(&proofmesh, project.path(), Isolation::Worktree, None, true),
            proofmesh_row(
                &proofmesh,
                dir.path(),
                Isolation::Worktree,
                Some(&claude),
                true,
            ),
        ] {
            assert!(
                !row.available && row.adds.is_none() && given.is_none(),
                "{row:?}"
            );
            assert!(
                row.note.starts_with("Proofmesh is not offered"),
                "{}",
                row.note
            );
        }
        let (unknown, _) = proofmesh_row(
            &proofmesh,
            dir.path(),
            Isolation::Worktree,
            Some(&claude),
            true,
        );
        assert_eq!(
            unknown.note,
            "Proofmesh is not offered. Proofmesh does not know this project."
        );
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    pub(super) enum SpecPoint {
        Validated,
        Approved,
        Contended,
        /// A save holds `.tervin` and has found it inside the project, and has made
        /// nothing below it.
        TervinHeld,
        /// A save has reached `.tervin/specs` and has not yet checked the file, taken the
        /// approval off or written anything.
        Walked,
        /// A read has made every check it makes on a spec file and has not read its bytes.
        Checked,
        /// A save's write has returned, both location samples taken, and nothing has been
        /// read back.
        Written,
    }

    type SpecHook = Box<dyn Fn(SpecPoint)>;
    thread_local! {
        static SPEC_HOOK: std::cell::RefCell<Option<SpecHook>> = const { std::cell::RefCell::new(None) };
    }

    pub(super) fn spec_checkpoint(point: SpecPoint) {
        SPEC_HOOK.with(|hook| {
            if let Some(hook) = hook.borrow().as_ref() {
                hook(point);
            }
        });
    }

    fn approval_interleaving(pause: SpecPoint, resolve: bool) {
        use std::sync::mpsc;
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        std::fs::create_dir_all(root.join(".tervin/specs")).unwrap();
        let text = "## Requirements\n\nReviewed.\n\n## Open questions\n\n- Which option?\n";
        let replacement = "## Requirements\n\nNobody reviewed this replacement.\n";
        std::fs::write(root.join(".tervin/specs/test.md"), text).unwrap();
        let path = root.join("board.sqlite3");
        let board = Board::open(&path).unwrap();
        let id = list_specs(&board, root).unwrap()[0].id.clone();
        let question = read_spec(&board, root, &id).unwrap().questions[0]
            .id
            .clone();
        let hash = block_engine::run::spec_hash(text);
        let answer = |text: &str| QuestionAnswer {
            labels: Vec::new(),
            expected_project: None,
            source: DecisionSource::TervinSpec,
            question_ref: question.clone(),
            shown_sha256: hash.clone(),
            chosen_option: None,
            answer: text.to_string(),
        };
        resolve_question(&board, root, &answer("Initial answer"), &Default::default()).unwrap();
        let task = board
            .file(&tervin_work::Filing {
                project_root: &project_key(root),
                spec_id: Some(&id),
                plan_id: None,
                key_prefix: "RACE",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards: &[tervin_work::NewCard {
                    title: "Implement reviewed requirements".into(),
                    body: String::new(),
                    role_id: None,
                    execution_mode: None,
                    isolation: Isolation::Worktree,
                    criteria: Vec::new(),
                }],
            })
            .unwrap()
            .tasks
            .remove(0);
        let approving = Board::open(&path).unwrap();
        let editing = Board::open(&path).unwrap();
        let (paused_tx, paused_rx) = mpsc::channel();
        let (resume_tx, resume_rx) = mpsc::channel();
        let (progress_tx, progress_rx) = mpsc::channel();
        let blocked = std::thread::scope(|scope| {
            let id = &id;
            let approval = scope.spawn(move || {
                SPEC_HOOK.with(|hook| {
                    *hook.borrow_mut() = Some(Box::new(move |point| {
                        if point == pause {
                            paused_tx.send(()).unwrap();
                            resume_rx.recv().unwrap();
                        }
                    }))
                });
                let answer = approve_spec(&approving, root, id, block_engine::run::spec_hash(text));
                SPEC_HOOK.with(|hook| *hook.borrow_mut() = None);
                answer.unwrap()
            });
            paused_rx.recv().unwrap();
            let edit = scope.spawn(move || {
                let contended = progress_tx.clone();
                SPEC_HOOK.with(|hook| {
                    *hook.borrow_mut() = Some(Box::new(move |point| {
                        if point == SpecPoint::Contended {
                            contended.send(true).unwrap();
                        }
                    }))
                });
                let refused = if resolve {
                    // A decided question is never answered twice: the second waits for the
                    // approval and is then refused.
                    let second = resolve_question(
                        &editing,
                        root,
                        &answer("Revised answer"),
                        &Default::default(),
                    );
                    Some(second.expect_err("a second answer").code)
                } else {
                    save_spec_text(&editing, root, id, replacement).unwrap();
                    None
                };
                SPEC_HOOK.with(|hook| *hook.borrow_mut() = None);
                progress_tx.send(false).unwrap();
                refused
            });
            // No sleep or scheduling race: either the real file lock reports contention,
            // or the edit finishes while approval is paused at the chosen boundary.
            let blocked = progress_rx.recv().unwrap();
            resume_tx.send(()).unwrap();
            let approval = approval.join().unwrap();
            let refused = edit.join().unwrap();
            assert!(approval.approved);
            assert_eq!(refused.as_deref(), resolve.then_some("already_decided"));
            blocked
        });
        let current = board.spec(&id).unwrap().unwrap();
        if resolve {
            assert_eq!(
                current.status,
                SpecStatus::Approved,
                "a refused answer took it off"
            );
            assert_eq!(current.spec_hash, Some(block_engine::run::spec_hash(text)));
        } else {
            assert_eq!(
                current.spec_hash, None,
                "in-flight approval restored the invalidated digest"
            );
            assert_eq!(current.status, SpecStatus::Clarifying);
        }
        assert!(
            blocked,
            "invalidation finished between approval validation and task promotion"
        );
        assert_eq!(
            board.task(&task.id).unwrap().unwrap().status,
            TaskStatus::ReadyForAgent
        );
        assert_eq!(
            std::fs::read_to_string(root.join(".tervin/specs/test.md")).unwrap(),
            if resolve { text } else { replacement }
        );
    }

    #[test]
    fn a_save_cannot_finish_inside_an_in_flight_spec_approval() {
        approval_interleaving(SpecPoint::Validated, false);
    }

    #[test]
    fn a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused() {
        approval_interleaving(SpecPoint::Validated, true);
    }

    #[test]
    fn a_save_cannot_invalidate_the_approval_between_recording_and_promoting_tasks() {
        approval_interleaving(SpecPoint::Approved, false);
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_operation_waits_for_another_host_even_through_a_database_symlink() {
        use std::io::{BufRead, Write};
        use std::process::{Command, Stdio};
        use std::sync::mpsc;
        let python = "/usr/bin/python3";
        if !Path::new(python).is_file() {
            eprintln!("skipped: independent lock owner needs /usr/bin/python3");
            return;
        }
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        std::fs::create_dir_all(root.join(".tervin/specs")).unwrap();
        std::fs::write(
            root.join(".tervin/specs/test.md"),
            "## Requirements\n\nOriginal.",
        )
        .unwrap();
        let path = root.join("board.sqlite3");
        let board = Board::open(&path).unwrap();
        let id = list_specs(&board, root).unwrap()[0].id.clone();
        let alias = root.join("alias.sqlite3");
        std::os::unix::fs::symlink(&path, &alias).unwrap();
        let editing = Board::open(&alias).unwrap();
        let mut owner = Command::new(python)
            .args([
                "-c",
                r#"
import fcntl, sys
with open(sys.argv[1], 'a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    print('locked', flush=True)
    sys.stdin.buffer.read(1)
"#,
            ])
            .arg(root.join("board.sqlite3.spec-lock"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut ready = String::new();
        std::io::BufReader::new(owner.stdout.take().unwrap())
            .read_line(&mut ready)
            .unwrap();
        assert_eq!(ready.trim(), "locked");
        let (progress_tx, progress_rx) = mpsc::channel();
        let blocked = std::thread::scope(|scope| {
            let edit = scope.spawn(move || {
                let contended = progress_tx.clone();
                SPEC_HOOK.with(|hook| {
                    *hook.borrow_mut() = Some(Box::new(move |point| {
                        if point == SpecPoint::Contended {
                            contended.send(true).unwrap();
                        }
                    }))
                });
                let answer = save_spec_text(&editing, root, &id, "## Requirements\n\nChanged.");
                SPEC_HOOK.with(|hook| *hook.borrow_mut() = None);
                progress_tx.send(false).unwrap();
                answer.unwrap();
            });
            let blocked = progress_rx.recv().unwrap();
            owner.stdin.take().unwrap().write_all(b"x").unwrap();
            assert!(owner.wait().unwrap().success());
            edit.join().unwrap();
            blocked
        });
        assert!(
            blocked,
            "a different host's Spec lock was bypassed through a database alias"
        );
    }

    #[test]
    fn no_thread_worktree_is_removed_except_through_the_function_that_checks_its_quarantine() {
        // Split so this test's own text is not a call it finds.
        let needle = concat!(".remove_", "worktree(");
        fn walk(dir: &Path, found: &mut Vec<(PathBuf, usize)>, needle: &str) {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    walk(&path, found, needle);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    let calls = text.matches(needle).count();
                    if calls > 0 {
                        found.push((path, calls));
                    }
                }
            }
        }
        let mut found = Vec::new();
        walk(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut found,
            needle,
        );
        found.sort();
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        // The queue's own scratch checkout, which no Thread and no container is ever given.
        let scratch = src.join("work/merge_queue/set.rs");
        assert_eq!(
            found,
            [(scratch, 1), (src.join("work.rs"), 1)],
            "a Thread worktree removed anywhere but `remove_thread_worktree` skips the \
             check that a container is not still writing it; call that function instead"
        );
    }

    /// This module's own source, for the audit check below.
    fn source_of_this_module() -> (PathBuf, String) {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/work.rs");
        let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
        (path, text)
    }

    #[test]
    fn every_command_here_is_named_in_the_path_argument_above() {
        // The audit in `commands.rs` reads `commands.rs`. This is a second file with
        // commands in it, so the same rule needs a second reader or the argument stops
        // covering the half that moved.
        let (path, source) = source_of_this_module();
        let header: String = source
            .lines()
            .take_while(|line| line.starts_with("//!") || line.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(
            header.contains("Every path, and what bounds it"),
            "the module header scan is broken in {}",
            path.display()
        );

        // The signature is found at the start of a line, which is `commands.rs`'s own
        // fix one level along: this file's scanner writes the same words inside a string
        // literal, and a search that ignored the line start found itself.
        let opening = "\npub async fn ";
        let mut commands = Vec::new();
        for (index, _) in source.match_indices("\n#[tauri::command]\n") {
            let rest = &source[index..];
            let Some(at) = rest.find(opening) else {
                continue;
            };
            let after = &rest[at + opening.len()..];
            let Some(paren) = after.find('(') else {
                continue;
            };
            commands.push(after[..paren].trim().to_string());
        }
        assert_eq!(
            commands.len(),
            75,
            "the command scan found {commands:?}, which is not the seven Spec commands, the \
             five spec-kit commands, the two Launchpad commands, the three check commands, the three comment commands, the eight board Task \
             commands, the plan gate, two launch commands, two route commands, two isolation commands, four \
             verdict commands, three Role commands, two board rule commands, four Run read \
             commands, insights_series, verdict_recent, pr_compose, four pull request commands, the nine \
             Orbit commands, the six partner and stack commands and the five remote \
             commands"
        );

        let missing: Vec<&String> = commands
            .iter()
            .filter(|name| !header.contains(&format!("[`{name}`]")))
            .collect();
        assert!(
            missing.is_empty(),
            "these commands are not named in the path argument at the top of {}: {missing:?}",
            path.display()
        );
    }

    #[test]
    fn a_slug_that_is_not_a_file_name_is_refused_before_anything_is_opened() {
        let root = Path::new("/tmp/tervin-test-project");
        for bad in ["", ".", "..", "../escape", "a/b", "spec name", "~"] {
            assert!(
                spec_file(root, bad).is_err(),
                "{bad:?} was accepted as a spec slug"
            );
        }
        let good = spec_file(root, "work-model").expect("an ordinary slug");
        assert!(good.ends_with(".tervin/specs/work-model.md"), "{good:?}");
    }

    /// Run `save` with `act` called once, on this thread, at `point`.
    fn at_spec_point<T>(point: SpecPoint, act: impl Fn() + 'static, save: impl FnOnce() -> T) -> T {
        SPEC_HOOK.with(|hook| {
            *hook.borrow_mut() = Some(Box::new(move |reached| {
                if reached == point {
                    act();
                }
            }))
        });
        let answer = save();
        SPEC_HOOK.with(|hook| *hook.borrow_mut() = None);
        answer
    }

    /// The names in a directory, for "nothing was put here".
    fn names_in(dir: &Path) -> Vec<std::ffi::OsString> {
        let mut names: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        names.sort();
        names
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_save_does_not_write_through_a_specs_directory_swapped_for_a_link() {
        // File-writes review round 1: every check the save made was by path and so was
        // every write, so `.tervin/specs` renamed away after its check, and a link to a
        // directory outside left at its name, took the create and the rename with it.
        let project = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let root = project.path();
        let specs = root.join(".tervin/specs");
        std::fs::create_dir_all(&specs).unwrap();
        std::fs::write(specs.join("demo.md"), "## Requirements\n\nOriginal.\n").unwrap();
        let board = Board::open(&root.join("board.sqlite3")).unwrap();
        let id = list_specs(&board, root).unwrap()[0].id.clone();
        let outside = elsewhere.path().to_path_buf();
        let moved = root.join(".tervin/specs.old");

        let saved = at_spec_point(
            SpecPoint::Walked,
            {
                let (specs, moved, outside) = (specs.clone(), moved.clone(), outside.clone());
                move || {
                    std::fs::rename(&specs, &moved).unwrap();
                    std::os::unix::fs::symlink(&outside, &specs).unwrap();
                }
            },
            || save_spec_text(&board, root, &id, "## Requirements\n\nChanged.\n"),
        );

        assert!(
            names_in(&outside).is_empty(),
            "the save wrote into a directory outside the project: {:?}",
            names_in(&outside)
        );
        saved.expect_err("a save through a swapped specs directory was reported done");
        assert_eq!(
            std::fs::read_to_string(moved.join("demo.md")).unwrap(),
            "## Requirements\n\nOriginal.\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_save_never_makes_a_directory_outside_the_project() {
        // File-writes review round 1, finding 1, as it gave it: `.tervin` is real and has
        // no `specs`, and the repository commits `escape -> /outside`. After `.tervin` is
        // checked it is renamed to `.tervin.old` and `escape` is moved to its name, so a
        // `mkdir` by path made `/outside/specs`, and nothing refused afterwards could undo
        // that.
        let project = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let root = project.path();
        let tervin = root.join(".tervin");
        std::fs::create_dir_all(&tervin).unwrap();
        let outside = elsewhere.path().to_path_buf();
        let escape = root.join("escape");
        std::os::unix::fs::symlink(&outside, &escape).unwrap();
        let board = Board::open(&root.join("board.sqlite3")).unwrap();
        // A row whose file and directory are gone, which a save restores.
        let id = SpecId::from("spec_restored");
        let now = tervin_core::now();
        board
            .save_spec(&Spec {
                id: id.clone(),
                project_root: project_key(root),
                declared_id: None,
                slug: "restored".to_string(),
                title: "Restored".to_string(),
                status: SpecStatus::Draft,
                repos: Vec::new(),
                execution_mode: tervin_work::ExecutionMode::SingleAgent,
                skill_profile: None,
                spec_hash: None,
                created_at: now,
                updated_at: now,
                approved_at: None,
            })
            .unwrap();

        let saved = at_spec_point(
            SpecPoint::TervinHeld,
            {
                let (tervin, escape) = (tervin.clone(), escape.clone());
                move || {
                    std::fs::rename(&tervin, tervin.with_extension("old")).unwrap();
                    std::fs::rename(&escape, &tervin).unwrap();
                }
            },
            || save_spec_text(&board, root, &id, "## Requirements\n\nRestored.\n"),
        );

        assert!(
            names_in(&outside).is_empty(),
            "the save made something outside the project: {:?}",
            names_in(&outside)
        );
        saved.expect_err("a save whose .tervin left the project was reported done");
    }

    /// A project in a temporary directory whose specs directory is `.tervin/<spelled>`,
    /// holding `demo.md`, and its one Spec listed; `None` on a case-sensitive volume, where
    /// `.tervin/specs` does not open a directory spelled any other way.
    fn spelled_specs(spelled: &str) -> Option<(tempfile::TempDir, Board, SpecId)> {
        let project = tempfile::tempdir().unwrap();
        let specs = project.path().join(".tervin").join(spelled);
        std::fs::create_dir_all(&specs).unwrap();
        std::fs::write(specs.join("demo.md"), "## Requirements\n\nOriginal.\n").unwrap();
        if !project.path().join(".tervin/SPECS").is_dir() {
            eprintln!("this volume is case-sensitive, so no other spelling opens .tervin/{spelled}; not exercised");
            return None;
        }
        let board = Board::open(&project.path().join("board.sqlite3")).unwrap();
        let id = list_specs(&board, project.path()).unwrap()[0].id.clone();
        Some((project, board, id))
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_save_writes_into_a_committed_specs_directory_spelled_in_another_case() {
        // T034's code review, item 2, as it gave it: a case-insensitive volume, macOS's
        // default, and a committed `.tervin/Specs` with no link anywhere. `.tervin/specs`
        // opens it and the kernel names it `Specs`, so a comparison by spelling refused the
        // save after the approval had been taken off, and wrote nothing.
        let Some((project, board, id)) = spelled_specs("Specs") else {
            return;
        };
        let root = project.path();

        save_spec_text(&board, root, &id, "## Requirements\n\nChanged.\n")
            .expect("a save into the project's own specs directory was refused");

        assert_eq!(
            std::fs::read_to_string(root.join(".tervin/Specs/demo.md")).unwrap(),
            "## Requirements\n\nChanged.\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_save_writes_through_a_case_only_rename_of_its_specs_directory() {
        // The review's second input: a lowercase layout, renamed `specs` to `Specs` once the
        // walk has reached it. The same directory, and the save still goes into it.
        let Some((project, board, id)) = spelled_specs("specs") else {
            return;
        };
        let root = project.path();
        let (lower, upper) = (root.join(".tervin/specs"), root.join(".tervin/Specs"));

        at_spec_point(
            SpecPoint::Walked,
            move || std::fs::rename(&lower, &upper).unwrap(),
            || save_spec_text(&board, root, &id, "## Requirements\n\nRenamed.\n"),
        )
        .expect("a save into the project's own specs directory, renamed by case, was refused");

        assert_eq!(names_in(&root.join(".tervin")), ["Specs"]);
        assert_eq!(
            std::fs::read_to_string(root.join(".tervin/Specs/demo.md")).unwrap(),
            "## Requirements\n\nRenamed.\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_save_does_not_write_through_a_tervin_directory_swapped_for_a_link_after_the_walk() {
        // What comparing by identity must keep: the anchor and the refusal of a link. After
        // the walk, `.tervin` is renamed away and a link to a directory outside holding its
        // own `specs` is left at its name. The specs directory a write by path then reaches
        // is that one, and the directory at `.tervin/specs` read through the link is the
        // same one, so an identity taken by path would match it.
        let project = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let root = project.path();
        let tervin = root.join(".tervin");
        std::fs::create_dir_all(tervin.join("specs")).unwrap();
        std::fs::write(
            tervin.join("specs/demo.md"),
            "## Requirements\n\nOriginal.\n",
        )
        .unwrap();
        let board = Board::open(&root.join("board.sqlite3")).unwrap();
        let id = list_specs(&board, root).unwrap()[0].id.clone();
        let outside = elsewhere.path().join("specs");
        std::fs::create_dir(&outside).unwrap();

        let saved = at_spec_point(
            SpecPoint::Walked,
            {
                let (tervin, elsewhere) = (tervin.clone(), elsewhere.path().to_path_buf());
                move || {
                    std::fs::rename(&tervin, tervin.with_extension("old")).unwrap();
                    std::os::unix::fs::symlink(&elsewhere, &tervin).unwrap();
                }
            },
            || save_spec_text(&board, root, &id, "## Requirements\n\nChanged.\n"),
        );

        assert!(
            names_in(&outside).is_empty(),
            "the save wrote into a directory outside the project: {:?}",
            names_in(&outside)
        );
        saved.expect_err("a save through a .tervin swapped for a link was reported done");
        assert_eq!(
            std::fs::read_to_string(root.join(".tervin.old/specs/demo.md")).unwrap(),
            "## Requirements\n\nOriginal.\n"
        );
    }

    /// A project with `.tervin/specs/demo.md` reading "Inside.", a directory outside it
    /// holding a `demo.md` with a title of its own, and the Spec listed.
    fn inside_and_outside() -> (tempfile::TempDir, tempfile::TempDir, Board, SpecId) {
        let project = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let specs = project.path().join(".tervin/specs");
        std::fs::create_dir_all(&specs).unwrap();
        std::fs::write(specs.join("demo.md"), "## Requirements\n\nInside.\n").unwrap();
        std::fs::write(
            elsewhere.path().join("demo.md"),
            "---\ntitle: Outside title\n---\n## Requirements\n\nOutside secret.\n",
        )
        .unwrap();
        let board = Board::open(&project.path().join("board.sqlite3")).unwrap();
        let id = list_specs(&board, project.path()).unwrap()[0].id.clone();
        (project, elsewhere, board, id)
    }

    /// `act`, run the first time `point` is reached and never again.
    fn once(act: impl Fn() + 'static) -> impl Fn() + 'static {
        let done = std::cell::Cell::new(false);
        move || {
            if !done.replace(true) {
                act();
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_read_does_not_follow_a_link_swapped_in_for_its_file_after_the_check() {
        // #245: the file was checked by name and then read by name, so a link put at the
        // name between the two was followed.
        let (project, elsewhere, board, id) = inside_and_outside();
        let root = project.path();
        let file = root.join(".tervin/specs/demo.md");
        let outside = elsewhere.path().join("demo.md");

        let read = at_spec_point(
            SpecPoint::Checked,
            once(move || {
                std::fs::remove_file(&file).unwrap();
                std::os::unix::fs::symlink(&outside, &file).unwrap();
            }),
            || read_spec(&board, root, &id),
        );

        if let Ok(detail) = read {
            assert!(
                !detail.text.contains("Outside secret"),
                "a spec read followed a link swapped in after its check: {:?}",
                detail.text
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_read_does_not_follow_a_specs_directory_swapped_for_a_link_after_the_check() {
        // #245, the ancestor half: `.tervin/specs` checked by path and then used by path.
        let (project, elsewhere, board, id) = inside_and_outside();
        let root = project.path();
        let specs = root.join(".tervin/specs");
        let outside = elsewhere.path().to_path_buf();

        let read = at_spec_point(
            SpecPoint::Checked,
            once(move || {
                std::fs::rename(&specs, specs.with_extension("old")).unwrap();
                std::os::unix::fs::symlink(&outside, &specs).unwrap();
            }),
            || read_spec(&board, root, &id),
        );

        if let Ok(detail) = read {
            assert!(
                !detail.text.contains("Outside secret"),
                "a spec read followed a specs directory swapped for a link: {:?}",
                detail.text
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_read_stops_at_the_bound_when_the_file_grows_after_the_check() {
        // #245: the bound was on the size the name had when it was checked, and the read
        // went on to the end of whatever the file had become.
        let (project, _elsewhere, board, id) = inside_and_outside();
        let root = project.path();
        let file = root.join(".tervin/specs/demo.md");

        let detail = at_spec_point(
            SpecPoint::Checked,
            once(move || {
                use std::io::Write;
                let mut grown = std::fs::OpenOptions::new()
                    .append(true)
                    .open(&file)
                    .unwrap();
                grown
                    .write_all(&vec![b'x'; MAX_MEMBER_BYTES as usize + 4096])
                    .unwrap();
            }),
            || read_spec(&board, root, &id),
        )
        .unwrap();

        assert!(
            detail.text.len() as u64 <= MAX_MEMBER_BYTES,
            "a spec read took {} bytes, past the bound of {MAX_MEMBER_BYTES}",
            detail.text.len()
        );
        assert!(detail.read_problem.is_some(), "the growth was not reported");
    }

    #[cfg(unix)]
    #[test]
    fn a_spec_save_keeps_no_frontmatter_from_outside_when_its_directory_is_swapped_after_the_write()
    {
        // #216, the review's sequence: the write lands in the held directory and its second
        // sample passes; then `.tervin/specs` is renamed away and the committed
        // `escape -> /outside` moved to its name. The read-back by path followed it and the
        // outside file's title reached the board.
        let (project, elsewhere, board, id) = inside_and_outside();
        let root = project.path();
        let specs = root.join(".tervin/specs");
        let escape = root.join("escape");
        std::os::unix::fs::symlink(elsewhere.path(), &escape).unwrap();

        let saved = at_spec_point(
            SpecPoint::Written,
            once(move || {
                std::fs::rename(&specs, specs.with_extension("old")).unwrap();
                std::fs::rename(&escape, &specs).unwrap();
            }),
            || {
                save_spec_text(
                    &board,
                    root,
                    &id,
                    "---\ntitle: Edited here\n---\n## Requirements\n\nChanged.\n",
                )
            },
        );

        let row = board.spec(&id).unwrap().unwrap();
        assert_ne!(
            row.title, "Outside title",
            "a save stored a title read from outside the project"
        );
        saved.expect_err("a save whose read-back met a link was reported done");
        assert_eq!(
            std::fs::read_to_string(root.join(".tervin/specs.old/demo.md")).unwrap(),
            "---\ntitle: Edited here\n---\n## Requirements\n\nChanged.\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_fifo_at_a_spec_name_is_refused_rather_than_waited_on() {
        // The descriptor-bound read opens before it can ask what it opened, so the open must
        // not block: a FIFO's read end otherwise waits for a writer that never comes.
        let (project, _elsewhere, board, id) = inside_and_outside();
        let file = project.path().join(".tervin/specs/demo.md");
        std::fs::remove_file(&file).unwrap();
        let made = std::process::Command::new("mkfifo").arg(&file).status();
        if !made.is_ok_and(|status| status.success()) {
            eprintln!("mkfifo is not available here; not exercised");
            return;
        }
        let root = project.path().to_path_buf();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(read_spec(&board, &root, &id).map(|detail| detail.read_problem));
        });
        let problem = rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .expect("the read waited on the FIFO for a writer")
            .unwrap();
        assert!(
            problem
                .as_deref()
                .is_some_and(|p| p.contains("not a regular file")),
            "{problem:?}"
        );
    }
}
