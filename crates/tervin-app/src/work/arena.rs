//! An arena: two to four agents on one Task, and the one pick (spec 031).
//!
//! Each lane goes through [`super::launch_prepared`] and the pick makes one of them the Task's
//! own launch, so the verdict on it is the one every Task gets. What is here is what a lane adds:
//! one prompt for all of them, one reservation, and what becomes of the lanes nobody picked.
//!
//! [`arena_preview`], [`arena_launch`] and [`arena_pick`] take a Task id, profile, Role and
//! branch names, and a lane's letter, never a path. Every checkout is composed below the host's
//! worktrees directory, and what a later call removes is read back from the lane's own row.

use super::{
    confirm_maker_ended, fetch_and_check_base, hold_if_free, hold_task, launch_isolation,
    launch_prepared, launch_prompt, newest_test_block, prepare_beside, project_key, refuse_handoff,
    remove_thread_worktree, stop_confirmed, task_row, verdict_host, GateReview, LaunchDraft,
    LaunchIsolation, LaunchPreview, LaunchPurpose, PreparedLaunch, TaskHold, VerdictHost,
};
use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;
use tauri::State;
use tervin_core::{Isolation, TaskId, ThreadId, Verdict};
use tervin_work::{Arena, ArenaLane, LaneOutcome, Store as Board, Task, TaskStatus};

/// Four, because the comparison is a person's: the precedent this follows (pstack's arena) seats
/// four, and a fifth model row scrolls the prompt they are consenting to out of the modal.
pub const MAX_ARENA_LANES: usize = 4;

/// Which lane of how many a prepared launch is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Seat {
    pub letter: String,
    pub of: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaneDraft {
    pub profile_id: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
}

/// Lanes differ in who runs them and in nothing else: one Role, one base, one prompt, one
/// isolation tier, and a worktree each.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaDraft {
    pub task_id: String,
    pub lanes: Vec<LaneDraft>,
    pub role_id: Option<String>,
    pub base_branch: Option<String>,
    /// Where every lane runs (T050). Absent is what the Task and the project launch in.
    #[serde(default)]
    pub isolation: Option<Isolation>,
    pub preview_id: Option<String>,
    /// Take the Task from the Thread that holds it, and send every lane that Thread's packet
    /// (T044). Absent is a Task nobody holds.
    #[serde(default)]
    pub handoff: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct LanePreview {
    pub letter: String,
    pub preview: LaunchPreview,
}

#[derive(Debug, Clone, Serialize)]
pub struct ArenaPreview {
    pub preview_id: String,
    pub max_lanes: usize,
    pub lanes: Vec<LanePreview>,
    /// The bytes every lane is sent.
    pub prompt: String,
    pub launch_unmet: Option<String>,
}

/// What was previewed, kept until its one submit. Never serialized, as a launch's is not.
#[derive(Clone)]
pub struct PreparedArena {
    pub view: ArenaPreview,
    draft: ArenaDraft,
    lanes: Vec<PreparedLaunch>,
}

#[derive(Default)]
pub struct Arenas(parking_lot::Mutex<Vec<PreparedArena>>);

impl Arenas {
    /// [`super::Launches::forget_packets`], for a handoff arena's.
    pub fn forget_packets(&self, store: &block_engine::Store) {
        self.0.lock().retain(|held| {
            held.lanes[0]
                .handoff
                .as_ref()
                .is_none_or(|packet| store.thread_exists(&packet.from).unwrap_or(false))
        });
    }

    /// The packet the newest preview of an arena that takes a Task from `from` was drawn with.
    pub(super) fn packet(&self, from: &ThreadId) -> Option<crate::commands::TaskPacket> {
        let held = self.0.lock();
        let mut packets = held
            .iter()
            .rev()
            .filter_map(|a| a.lanes[0].handoff.as_ref());
        packets.find(|packet| &packet.from == from).cloned()
    }

    pub fn remember(&self, prepared: PreparedArena) {
        // The bound `Launches` keeps, for its reason.
        const MAX_PREVIEWS: usize = 32;
        let mut held = self.0.lock();
        if held.len() >= MAX_PREVIEWS {
            held.remove(0);
        }
        held.push(prepared);
    }

    pub fn take(&self, draft: &ArenaDraft, root: &Path) -> Result<PreparedArena> {
        let mut held = self.0.lock();
        let mut asked = draft.clone();
        asked.preview_id = None;
        let at = held
            .iter()
            .position(|entry| {
                Some(&entry.view.preview_id) == draft.preview_id.as_ref()
                    && entry.draft == asked
                    && entry.lanes[0].task.project_root == project_key(root)
            })
            .ok_or_else(|| {
                CommandError::new(
                    "stale_preview",
                    "This preview was already submitted, or the project or its fields changed. \
                     Preview again.",
                )
            })?;
        Ok(held.remove(at))
    }
}

/// Compose every lane through `prepare`, the ordinary launch's own preview, and one prompt for
/// all of them. Refused whole: a lane that cannot start is named and none can be launched.
pub fn preview_arena(
    board: &Board,
    draft: &ArenaDraft,
    prepare: impl Fn(&LaunchDraft) -> Result<PreparedLaunch>,
) -> Result<PreparedArena> {
    let of = draft.lanes.len();
    if of < 2 {
        return Err(CommandError::new(
            "arena_lanes_too_few",
            "One lane is an ordinary launch: use Start agent run.",
        ));
    }
    if of > MAX_ARENA_LANES {
        return Err(CommandError::new(
            "arena_lanes_too_many",
            format!("An arena takes at most {MAX_ARENA_LANES} lanes."),
        ));
    }
    let mut lanes = Vec::with_capacity(of);
    for (letter, lane) in ('a'..='z').zip(&draft.lanes) {
        let mut prepared = prepare(&LaunchDraft {
            task_id: draft.task_id.clone(),
            profile_id: lane.profile_id.clone(),
            model: lane.model.clone(),
            effort: lane.effort.clone(),
            role_id: draft.role_id.clone(),
            base_branch: draft.base_branch.clone(),
            isolation: draft.isolation,
            purpose: match draft.handoff {
                true => LaunchPurpose::Handoff,
                false => LaunchPurpose::Work,
            },
            ..LaunchDraft::default()
        })?;
        let mut branch = format!("task/{}-{letter}", prepared.task.key.to_lowercase());
        if prepared.taken_branches.contains(&branch) {
            branch = format!("{branch}-{}", prepared.thread_id);
        }
        prepared.view.branch = branch;
        // The two lines that would differ name where the agent finds each instead.
        prepared.view.prompt = launch_prompt(
            &prepared.task,
            &prepared.criteria,
            prepared.spec_path.as_deref(),
            &crate::knowledge::prompt_line(&prepared.notes_path, prepared.notes.len()),
            "the one checked out in your working directory",
            "the number in the PORT environment variable; this is not a listening-socket \
             observation",
            prepared.review_note.as_deref(),
            prepared
                .handoff
                .as_ref()
                .map(|packet| packet.text.as_str())
                .or(prepared.orbit_packet.as_deref()),
            &prepared.decisions,
            prepared.role.as_ref(),
            &prepared.skills.0,
        );
        if draft.handoff {
            prepared.view.purpose_note = Some(HANDED.into());
        }
        prepared.lane = Some(Seat {
            letter: letter.to_string(),
            of,
        });
        lanes.push(prepared);
    }
    let first = &lanes[0];
    let named = |lane: &PreparedLaunch, why: &str| {
        format!("Lane {}: {why}", lane.view_letter().to_uppercase())
    };
    let said = &first.view.launch_unmet;
    let unmet = if lanes.iter().all(|lane| &lane.view.launch_unmet == said) {
        said.clone()
    } else {
        lanes.iter().find_map(|lane| {
            lane.view
                .launch_unmet
                .as_deref()
                .map(|why| named(lane, why))
        })
    };
    let task = &first.task;
    let had = board.arena(&task.id)?.is_some();
    let spent = match draft.handoff {
        true => had.then_some(tervin_work::store::ARENA_SPENT),
        false => (had || task.branch.is_some() || task.worktree.is_some() || task.port.is_some())
            .then_some(tervin_work::store::ARENA_LAUNCHED),
    };
    let unmet = unmet
        .or_else(|| spent.map(String::from))
        .or_else(|| {
            // Each lane was read on its own, and the Role is what holds its agent to a permission
            // level and a tool set, neither of which the prompt has to say.
            let odd = lanes.iter().find(|lane| {
                lane.view.prompt != first.view.prompt
                    || lane.view.base_sha != first.view.base_sha
                    || lane.view.isolation != first.view.isolation
                    || lane.role != first.role
            })?;
            Some(named(
                odd,
                "its prompt, Role, base or isolation differs from lane A's, so the two would not be \
                 compared on the same work. A skill this Role names may resolve for one agent only, or the \
                 Task or Role changed while it was being read. Preview again.",
            ))
        });
    let view = ArenaPreview {
        preview_id: uuid::Uuid::new_v4().to_string(),
        max_lanes: MAX_ARENA_LANES,
        prompt: first.view.prompt.clone(),
        launch_unmet: unmet,
        lanes: lanes
            .iter()
            .map(|lane| LanePreview {
                letter: lane.view_letter().to_string(),
                preview: lane.view.clone(),
            })
            .collect(),
    };
    let mut draft = draft.clone();
    draft.preview_id = None;
    Ok(PreparedArena { view, draft, lanes })
}

impl PreparedLaunch {
    fn view_letter(&self) -> &str {
        self.lane.as_ref().map_or("", |seat| &seat.letter)
    }

    /// The Thread title: three lanes of one Task are told apart by their letter.
    pub(super) fn thread_title(&self) -> String {
        match &self.lane {
            Some(seat) => format!("{} (lane {})", self.task.title, seat.letter.to_uppercase()),
            None => self.task.title.clone(),
        }
    }
}

/// What a handoff arena's preview says it is.
const HANDED: &str =
    "Handoff: this Task is taken from the Thread that holds it, and no Thread holds \
     it until you pick a lane. The prompt below carries what Tervin recorded of that Thread, and \
     every lane is sent the same one. Its worktree and branch are kept. Where no lane starts, that \
     Thread holds the Task again.";

/// Fetch once, check the base every lane was shown, and claim all of them in one write. The hold
/// is the caller's to keep until every lane has started: a Task has one arena, so one whose lanes
/// another Tervin then refused would have spent it (#786). It is also what says to
/// [`settle_abandoned`] that this launch is not over.
///
/// A handoff's caller holds the verdict lock, and has confirmed that its maker ended.
pub fn reserve(
    board: &Board,
    git: &git_service::GitService,
    docker: &LaunchIsolation,
    prepared: PreparedArena,
) -> Result<(TaskHold, Vec<PreparedLaunch>)> {
    if let Some(why) = prepared.view.launch_unmet {
        return Err(CommandError::new("launch_unmet", why));
    }
    let first = &prepared.lanes[0];
    fetch_and_check_base(git, first)?;
    refuse_handoff(board, git, first, docker)?;
    let held = hold_task(board, &first.task.id)?;
    let now = tervin_core::now();
    let rows: Vec<ArenaLane> = prepared
        .lanes
        .iter()
        .map(|lane| ArenaLane {
            letter: lane.view_letter().to_string(),
            thread_id: lane.thread_id.clone(),
            profile_id: lane.profile.id.clone(),
            profile_name: lane.profile.name.clone(),
            runtime_id: lane.profile.runtime_id.clone(),
            model: lane.view.model.clone(),
            effort: lane.view.effort.clone(),
            branch: lane.view.branch.clone(),
            worktree: lane.view.worktree.clone(),
            port: None,
            prompt_sha256: block_engine::run::spec_hash(&lane.view.prompt),
            outcome: LaneOutcome::Claimed,
            claimed_at: now,
            ended_at: None,
            note: None,
        })
        .collect();
    board
        .reserve_arena(
            &first.task,
            &first.criteria,
            first.approved_hash.as_deref(),
            first.role.as_ref(),
            &first.view.base_sha,
            &rows,
            first.handoff.as_ref().map(|packet| &packet.from),
        )
        .map_err(|e| match e {
            tervin_work::WorkError::RoleChanged => CommandError::new(
                "stale_preview",
                "The Role changed since this preview. Preview again.",
            ),
            other => other.into(),
        })?;
    Ok((held, prepared.lanes))
}

/// Give each Task a handoff arena took back to its maker, where the Tervin that reserved it ended
/// before any lane was started. One that is still launching holds the Task, and is left alone.
///
/// A failure is logged and tried again at the next preview: it is not a reason to refuse one.
pub fn settle_abandoned(board: &Board) {
    let settled = board.unstarted_handoffs().and_then(|tasks| {
        for task in tasks {
            // Read first and held second: whoever wrote the row held the Task before it did.
            if let Some(_alone) = hold_if_free(board, &task) {
                board.abandon_unstarted_lanes(
                    &task,
                    "Tervin ended before this lane's agent was started.",
                )?;
            }
        }
        Ok(())
    });
    if let Err(e) = settled {
        tracing::warn!("a Task whose handoff was cut short could not be given back: {e}");
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LaneLaunched {
    pub letter: String,
    pub started: bool,
    /// Why it did not start, or what went wrong after it did.
    pub said: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ArenaLaunched {
    pub task: Task,
    pub lanes: Vec<LaneLaunched>,
}

/// Start each reserved lane in turn. One that does not start leaves the others be.
///
/// `serial` is held for one lane at a time, over its start and its registration: a verdict that
/// lands between two lanes closes the arena and the rest refuse, and one that waits finds every
/// started lane registered, so it can stop them.
pub async fn launch_lanes<F>(
    board: &Arc<Board>,
    serial: &tokio::sync::Mutex<()>,
    lanes: Vec<PreparedLaunch>,
    held: impl Fn(&ThreadId) -> bool,
    launch: impl Fn(PreparedLaunch) -> F,
) -> Result<ArenaLaunched>
where
    F: std::future::Future<Output = Result<()>>,
{
    let Some(task) = lanes.first().map(|lane| lane.task.id.clone()) else {
        return Err(CommandError::new(
            "arena_lanes_too_few",
            "No lane was prepared.",
        ));
    };
    let mut answers = Vec::with_capacity(lanes.len());
    let mut unsure = false;
    for lane in lanes {
        let (letter, thread) = (lane.view_letter().to_string(), lane.thread_id.clone());
        let _serial = serial.lock().await;
        let failed = launch(lane).await.err();
        // Its process or its container may still work in the lane, so the lane stays claimed and
        // the Task is not given back beside it. The reaper ends the lane of a container it then
        // confirms removed.
        let unseen = failed.as_ref().is_some_and(|e| {
            e.code == super::PROCESS_UNCONFIRMED || e.code == "container_unconfirmed"
        });
        unsure |= unseen;
        let mut said = failed.map(|e| e.message);
        // An agent this window holds did start, whatever failed after it.
        let started = said.is_none() || held(&thread);
        if let (false, false, Some(why)) = (started, unseen, &mut said) {
            let (board, note) = (board.clone(), why.clone());
            let recorded = blocking(move || Ok(board.fail_arena_lane(&thread, &note)?)).await;
            if let Err(e) = recorded {
                why.push_str(&format!(" The lane still holds the Task: {}", e.message));
            }
        }
        answers.push(LaneLaunched {
            letter,
            started,
            said,
        });
    }
    if !answers.iter().any(|lane| lane.started) {
        let each: Vec<String> = answers
            .iter()
            .map(|lane| {
                format!(
                    "Lane {}: {}",
                    lane.letter.to_uppercase(),
                    lane.said.as_deref().unwrap_or_default()
                )
            })
            .collect();
        return Err(CommandError::new(
            "arena_not_started",
            format!(
                "{} {}",
                if unsure {
                    "No lane is known to be running, and one may be."
                } else {
                    "No lane started."
                },
                each.join(" ")
            ),
        ));
    }
    let board = board.clone();
    let task = blocking(move || {
        board
            .task(&task)?
            .ok_or_else(|| CommandError::new("no_such_task", "This Task was deleted."))
    })
    .await?;
    Ok(ArenaLaunched {
        task,
        lanes: answers,
    })
}

/// Make one lane's work the Task's, for the verdict to be about. A person's, once.
pub async fn pick_lane(host: VerdictHost<'_>, id: &TaskId, letter: &str) -> Result<Task> {
    let _serial = host.serial.lock().await;
    let (board, project) = (host.board.clone(), project_key(&host.root));
    let records = host.containers.dir.clone();
    let (id, letter) = (id.clone(), letter.to_string());
    blocking(move || {
        let task = task_row(&board, &project, &id)?;
        if let Some(lane) = open_arena(&board, &task.id)?
            .and_then(|arena| arena.lanes.into_iter().find(|lane| lane.letter == letter))
        {
            if matches!(Path::new(&lane.worktree).try_exists(), Ok(false)) {
                return Err(CommandError::new(
                    "arena_pick",
                    format!(
                        "Lane {} has no checkout at {}, so there is nothing to approve.",
                        letter.to_uppercase(),
                        lane.worktree
                    ),
                ));
            }
            // Its launch may yet be found to have failed, which ends the lane.
            if lane.outcome == LaneOutcome::Claimed {
                crate::containers::lane_quarantine(&records, &task.id, &lane.thread_id)?;
            }
        }
        board
            .pick_arena_lane(&task.id, &letter, tervin_core::now())
            .map_err(|e| CommandError::new("arena_pick", e))
    })
    .await
}

pub(super) fn open_arena(board: &Board, task: &TaskId) -> Result<Option<Arena>> {
    Ok(board
        .arena(task)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .filter(|arena| arena.closed_at.is_none()))
}

pub(super) fn refuse_unpicked(board: &Board, task: &TaskId) -> Result<()> {
    if open_arena(board, task)?.is_some_and(|arena| arena.picked.is_none()) {
        return Err(CommandError::new(
            "arena_unpicked",
            tervin_work::store::ARENA_UNPICKED,
        ));
    }
    Ok(())
}

/// Stop every lane this window holds that nobody picked, before the verdict that ends them. One
/// that cannot be confirmed stopped refuses the verdict: its checkout is about to be removed.
pub(super) async fn stop_losers(host: &VerdictHost<'_>, task: &Task) -> Result<()> {
    super::judge::stop(host.threads, &task.id);
    let Some(arena) = open_arena(&host.board, &task.id)? else {
        return Ok(());
    };
    for lane in arena.unpicked() {
        let session = host
            .threads
            .read()
            .get(&lane.thread_id)
            .map(|runtime| runtime.session.clone());
        let Some(session) = session else { continue };
        stop_confirmed(host, &session, &task.id, &lane.thread_id)
            .await
            .map_err(|e| {
                CommandError::new(
                    "verdict_stop",
                    format!(
                        "Lane {} could not be confirmed stopped, so no verdict was recorded: {e}",
                        lane.letter.to_uppercase()
                    ),
                )
            })?;
        host.threads.write().remove(&lane.thread_id);
    }
    // A Send back to a live agent asks nothing of the Task's containers, and ends these lanes too.
    let records = host.containers.dir.clone();
    blocking(move || {
        for lane in arena.unpicked() {
            crate::containers::lane_quarantine(&records, &arena.task_id, &lane.thread_id)?;
        }
        Ok(())
    })
    .await
}

/// Remove the checkouts nobody picked, once an Approve closed the arena, and keep every branch.
///
/// The board is asked which verdict that was, so a refused one removes nothing. What happens to
/// each lane is said on its row: the verdict is recorded and nothing here undoes it.
pub(super) async fn retire_losers(host: &VerdictHost<'_>, task: &TaskId) {
    let arena = match host.board.arena(task) {
        Ok(Some(arena)) if arena.verdict == Some(Verdict::Approve) => arena,
        Ok(_) => return,
        Err(e) => {
            tracing::warn!("an arena's lanes could not be read, so none was removed: {e}");
            return;
        }
    };
    for lane in arena.unpicked() {
        if matches!(lane.outcome, LaneOutcome::Stopped | LaneOutcome::Failed) {
            retire_lane(host, lane).await;
        } else {
            note(
                host,
                lane,
                "This window did not see its agent stop, so its worktree is kept until the Task \
                 is archived.",
            );
        }
    }
}

/// Take an archived Task's unpicked checkouts away, as archiving takes a cancelled Task's own.
pub(super) async fn retire_on_archive(host: &VerdictHost<'_>, task: &Task) -> Result<()> {
    let Some(arena) = host.board.arena(&task.id)? else {
        return Ok(());
    };
    if arena.closed_at.is_none() && task.status != TaskStatus::Cancelled {
        return Ok(());
    }
    let mut kept = Vec::new();
    for lane in arena.unpicked() {
        let why = if host.threads.read().contains_key(&lane.thread_id) {
            Some("its agent is still held by this window. Stop it first.".to_string())
        } else {
            retire_lane(host, lane).await
        };
        if let Some(why) = why {
            kept.push(format!(
                "lane {} at {}: {why}",
                lane.letter.to_uppercase(),
                lane.worktree
            ));
        }
    }
    if kept.is_empty() {
        return Ok(());
    }
    Err(CommandError::new(
        "archive_cleanup",
        format!("Task archived; kept {}", kept.join(" ")),
    ))
}

/// Remove one lane's checkout, never forced. Git's words when it is kept, which is how work
/// nobody committed survives a verdict on another lane.
async fn retire_lane(host: &VerdictHost<'_>, lane: &ArenaLane) -> Option<String> {
    let path = Path::new(&lane.worktree).to_path_buf();
    // Unreadable is not absent, and git answers for that one below.
    if matches!(path.try_exists(), Ok(false)) {
        return None;
    }
    let (git, root) = (host.git.clone(), host.root.clone());
    let records = host.containers.dir.clone();
    let removed = blocking(move || {
        let repo = git.repo_root(&root).ok_or_else(|| {
            CommandError::new("git", "The project is no longer a Git repository.")
        })?;
        remove_thread_worktree(&git, &repo, &path, &records)
            .map_err(|e| CommandError::new("git", e))
    })
    .await;
    match removed {
        Ok(()) => {
            host.worktrees.write().remove(&lane.thread_id);
            let said = format!("Its worktree was removed. Branch {} is kept.", lane.branch);
            note(host, lane, &said);
            None
        }
        Err(e) => {
            note(host, lane, &format!("Its worktree is kept: {}", e.message));
            Some(e.message)
        }
    }
}

/// Add a sentence to a lane's row, after what it already says.
fn note(host: &VerdictHost<'_>, lane: &ArenaLane, said: &str) {
    let whole = match &lane.note {
        Some(before) if before.contains(said) => return,
        Some(before) => format!("{before} {said}"),
        None => said.to_string(),
    };
    if let Err(e) = host.board.note_arena_lane(&lane.thread_id, &whole) {
        tracing::warn!("a lane's row does not say what became of it ({said}): {e}");
    }
}

pub(super) fn refuse_a_live_lane(
    board: &Board,
    task: &Task,
    live: &HashSet<ThreadId>,
) -> Result<()> {
    let arena = board
        .arena(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let lanes = arena.map(|arena| arena.lanes).unwrap_or_default();
    match lanes.iter().find(|lane| live.contains(&lane.thread_id)) {
        Some(lane) => Err(CommandError::new(
            "thread_running",
            format!(
                "Stop the agent first. Lane {} is working on {}, and deleting the Task would \
                 leave it running with nothing to report back to.",
                lane.letter.to_uppercase(),
                task.key
            ),
        )),
        None => Ok(()),
    }
}

/// What Review reads of an open arena, for the pick.
#[derive(Debug, Clone, Serialize)]
pub struct ArenaReview {
    pub arena: Arena,
    pub lanes: Vec<LaneReview>,
    /// Two or more lanes committed the same content, and it is not the base's.
    pub converged: bool,
    /// What each judge said, newest first (T033 to T035). Nothing here reads one.
    pub opinions: Vec<tervin_work::ArenaOpinion>,
    pub judging: bool,
}

/// One lane as git and its own Blocks report it now. `None` is "could not be read".
#[derive(Debug, Clone, Serialize)]
pub struct LaneReview {
    pub letter: String,
    /// The commit its branch is at, which the committed diff is read to.
    pub tip: Option<String>,
    /// Files changed since the base, committed or not.
    pub files: Option<usize>,
    /// Of those, files outside the open project's directory, which an approval merges too.
    pub outside: Option<usize>,
    /// Of those, files whose change is not committed, which an approval would not merge.
    pub uncommitted: Option<usize>,
    pub tests: Option<block_engine::model::TestSummary>,
    pub tests_command: Option<String>,
    /// What was seen of the test each of the Task's criteria names, on this lane alone.
    pub criteria: Vec<super::evidence::CriterionSeen>,
}

/// The branch and nothing else of its name: a tag spelled the same would answer first.
pub(super) fn branch_ref(lane: &ArenaLane) -> String {
    format!("refs/heads/{}", lane.branch)
}

/// How many of a repository's `paths` are not under `project`, which can be one directory of it.
pub fn outside(git: &git_service::GitService, project: &Path, paths: &[String]) -> usize {
    let within = git
        .repo_root(project)
        .and_then(|repo| repo.canonicalize().ok())
        .and_then(|repo| {
            let project = project.canonicalize().ok()?;
            Some(project.strip_prefix(repo).ok()?.to_owned())
        })
        .unwrap_or_default();
    paths
        .iter()
        .filter(|path| !Path::new(path).starts_with(&within))
        .count()
}

pub fn describe(
    rows: &mut [GateReview],
    board: &Board,
    git: &git_service::GitService,
    store: &block_engine::Store,
) -> Result<()> {
    for row in rows {
        let Some(arena) = open_arena(board, &row.task.id)? else {
            continue;
        };
        // Read again after the arena: a pick made since the listing would otherwise draw the
        // Task of before it beside the lane of after it, and offer an Approve about neither.
        if let Some(task) = board.task(&row.task.id)? {
            row.task = task;
        }
        let root = Path::new(&row.task.project_root);
        let criteria = board.criteria(&row.task.id)?;
        let lanes = arena
            .lanes
            .iter()
            .map(|lane| {
                let checkout = Path::new(&lane.worktree);
                let block = newest_test_block(store, &lane.thread_id);
                let changed = git.changed_paths(checkout, Some(&arena.base_sha)).ok();
                LaneReview {
                    letter: lane.letter.clone(),
                    tip: git.resolve_commit(root, &branch_ref(lane)).ok(),
                    files: changed.as_ref().map(Vec::len),
                    outside: changed.map(|paths| outside(git, root, &paths)),
                    uncommitted: git.status(checkout).ok().map(|status| status.files.len()),
                    tests_command: block.as_ref().map(|block| block.command.clone()),
                    tests: block.and_then(|block| block.tests),
                    criteria: super::evidence::of_lane(store, &lane.thread_id, &criteria),
                }
            })
            .collect();
        let ran: Vec<_> = arena
            .lanes
            .iter()
            .filter(|lane| lane.outcome != LaneOutcome::Failed)
            .map(|lane| git.resolve_tree(root, &branch_ref(lane)).ok())
            .collect();
        let base = git.resolve_tree(root, &arena.base_sha).ok();
        let converged = ran.len() > 1
            && base.is_some()
            && ran[0].is_some()
            && ran[0] != base
            && ran.iter().all(|tree| tree == &ran[0]);
        row.arena = Some(ArenaReview {
            opinions: board.arena_opinions(&row.task.id)?,
            judging: super::judge::running(&row.task.id),
            arena,
            lanes,
            converged,
        });
    }
    Ok(())
}

/// The lane and count a Run's intent names, for its trace. Read back from a sealed row, so what
/// does not have the shape this module writes is not printed.
pub(super) fn seat_in(intent: &str) -> Option<(char, u64)> {
    let row: serde_json::Value = serde_json::from_str(intent).ok()?;
    let mut letters = row["arena"]["lane"].as_str()?.chars();
    let letter = letters.next().filter(char::is_ascii_lowercase)?;
    let of = row["arena"]["of"].as_u64()?;
    letters
        .next()
        .is_none()
        .then_some((letter.to_ascii_uppercase(), of))
}

/// Every lane as this window would launch it, all of a handoff's from the one packet.
pub fn compose(state: &Arc<AppState>, root: &Path, draft: &ArenaDraft) -> Result<PreparedArena> {
    let task = TaskId::from_external(draft.task_id.clone());
    crate::work::not_leased(&state.store, &state.work, &task)?;
    let packet = std::cell::RefCell::new(None);
    preview_arena(&state.work, draft, |lane| {
        let prepared = prepare_beside(state, root, lane, packet.borrow().clone())?;
        *packet.borrow_mut() = prepared.handoff.clone();
        Ok(prepared)
    })
}

/// Reserve every lane, and for a handoff first see that its maker can no longer be prompted: a
/// resume of it takes the lock this holds, and finds the Task is not its own any more after.
pub async fn claim(
    state: &Arc<AppState>,
    prepared: PreparedArena,
) -> Result<(TaskHold, Vec<PreparedLaunch>)> {
    let mut ordered = None;
    if prepared.lanes[0].handoff.is_some() {
        ordered = Some(state.verdicts.lock().await);
    }
    let docker = launch_isolation(state, &state.project_root());
    confirm_maker_ended(state, &prepared.lanes[0]).await?;
    let host = state.clone();
    let reserved = blocking(move || reserve(&host.work, &host.git, &docker, prepared)).await;
    drop(ordered);
    reserved
}

#[tauri::command]
pub async fn arena_preview(
    state: State<'_, Arc<AppState>>,
    draft: ArenaDraft,
) -> Result<ArenaPreview> {
    let state = state.inner().clone();
    blocking(move || {
        let root = state.project_root();
        let prepared = compose(&state, &root, &draft)?;
        let view = prepared.view.clone();
        let from = prepared.lanes[0].handoff.as_ref().map(|p| p.from.clone());
        state.arenas.remember(prepared);
        // Asked once it is kept, as `launch_preview` asks it.
        if let Some(from) = from {
            if !state.store.thread_exists(&from)? {
                state.arenas.forget_packets(&state.store);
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

#[tauri::command]
pub async fn arena_launch(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    draft: ArenaDraft,
) -> Result<ArenaLaunched> {
    let state = state.inner().clone();
    let prepared = state.arenas.take(&draft, &state.project_root())?;
    let (_held, lanes) = claim(&state, prepared).await?;
    launch_lanes(
        &state.work,
        &state.verdicts,
        lanes,
        |thread| state.threads.read().contains_key(thread),
        |lane| {
            let (state, app) = (state.clone(), app.clone());
            async move { launch_prepared(state, app, lane).await.map(drop) }
        },
    )
    .await
}

#[tauri::command]
pub async fn arena_pick(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    task_id: String,
    lane: String,
) -> Result<Task> {
    let task = pick_lane(verdict_host(&state), &TaskId::from_external(task_id), &lane).await?;
    // A lane's turns ended while the Task had no checkout to check, so the project's checks
    // run on the one it has now.
    if let Some(thread) = &task.thread_id {
        crate::gates::thread_finished(state.inner(), &app, thread);
    }
    Ok(task)
}
