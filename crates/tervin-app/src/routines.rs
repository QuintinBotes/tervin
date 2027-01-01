//! Routines (spec 030, US2): at the time a person chose, launch the Tasks that are ready for
//! an agent, through the launch their own press makes.
//!
//! **A fire is a press with nobody there, and gets no more than a press would.** It names no
//! Role and no isolation, so each Task keeps its own; it calls
//! [`crate::work::prepare_launch`] and [`crate::work::launch_prepared`] and composes nothing
//! beside them; and nothing here can answer a request, record a verdict or merge. A request a
//! routine's Thread raises is held as any Thread's is.
//!
//! **A date fires at most once**, because the claim in the board file comes before any launch
//! and survives a power loss (`Store::claim_fire`). What could not be done is said on the
//! routine's own row: a date nothing was recorded for is *missed* with no cause given, since
//! nothing saw one, and a fire Tervin ended in the middle of stays without an end.
//!
//! **Only a person's save makes or turns on a routine.** They live in the board file and
//! nothing that reads `.tervin/` knows of them, so a clone brings none.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use jiff::ZonedDateTime;
use serde::Serialize;
use tauri::State;
use tervin_core::{Capabilities, CapabilityLevel, Isolation, Timestamp};
use tervin_work::{
    FireOutcome, FireTaskOutcome, MoveActor, Routine, RoutineDraft, RoutineFire, RoutineFireTask,
    Schedule, Store as Board, Task, TaskFilter, TaskStatus,
};

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use crate::work::{project_key, LaunchDraft, PreparedLaunch};

/// How often the schedules are looked at. A person writes a minute, so half of one is the
/// slowest look that starts inside it.
const TICK: Duration = Duration::from_secs(30);

/// The most agents one fire starts.
///
/// The design's loop guard is ten a minute. A Task refused before anything started does not
/// use one up, or ten Tasks nobody can launch would hold back every other one each night.
pub const LAUNCHES_PER_FIRE: usize = 10;

/// The error code a fire's `prepare` answers with when the window has left the project.
pub const PROJECT_LEFT: &str = "project_left";

/// A date this process took, and the routine as it stood when it was taken.
#[derive(Debug, Clone)]
pub struct Claimed {
    pub routine: Routine,
    pub fire: String,
}

/// Look at every schedule in `project` once: record the dates that were missed and claim
/// the ones that are due. A routine whose rows cannot be written does not stop the rest.
///
/// `clock` is read for each routine and again once its date is taken: a Mac that slept in
/// between wakes hours later, and what was due then is not due now.
pub fn claim_due(
    board: &Board,
    project: &str,
    clock: impl Fn() -> ZonedDateTime,
) -> Result<Vec<Claimed>> {
    let mut claimed = Vec::new();
    for routine in board
        .routines(project)
        .map_err(|e| CommandError::new("board_unreadable", e))?
    {
        // One that does not read says so on its own row, and never fires.
        let Ok(schedule) = &routine.schedule else {
            continue;
        };
        if !routine.enabled {
            continue;
        }
        let look = || -> std::result::Result<Option<String>, tervin_work::WorkError> {
            let now = &clock();
            for window in schedule.ended(routine.active_since, now) {
                // Dated when its window closed and not when the absence was found, which is
                // the day Usage counts it on.
                let (key, why) = (&window.key, window.missed_reason(now));
                board.record_missed(&routine, key, &why, window.closes)?;
            }
            let Some(window) = schedule.due(routine.active_since, now) else {
                return Ok(None);
            };
            let Some(fire) = board.claim_fire(&routine, &window.key, tervin_core::now())? else {
                return Ok(None);
            };
            if schedule.due(routine.active_since, &clock()) == Some(window) {
                return Ok(Some(fire));
            }
            let why = "Its time had passed when Tervin came to it.";
            board.end_fire(
                &fire,
                FireOutcome::Refused,
                Some(why),
                0,
                tervin_core::now(),
            )?;
            Ok(None)
        };
        match look() {
            Ok(Some(fire)) => claimed.push(Claimed {
                routine: routine.clone(),
                fire,
            }),
            Ok(None) => {}
            Err(e) => tracing::warn!("routine {} was not looked at: {e}", routine.id),
        }
    }
    Ok(claimed)
}

/// Launch the Tasks of `project` that are ready, for a date already claimed.
///
/// `prepare` and `launch` are the app's two launch functions, handed in because the second
/// needs a window's application, which a test has none of.
pub fn fire<T>(
    board: &Board,
    claimed: &Claimed,
    prepare: impl Fn(&LaunchDraft) -> Result<PreparedLaunch>,
    launch: impl Fn(PreparedLaunch) -> Result<T>,
) -> Result<()> {
    let Claimed { routine, fire } = claimed;
    let end = |outcome, reason: Option<&str>, left: usize| {
        board
            .end_fire(
                fire,
                outcome,
                reason,
                u32::try_from(left).unwrap_or(u32::MAX),
                tervin_core::now(),
            )
            .map_err(|e| CommandError::new("board_unwritable", e))
    };
    let schedule = match &routine.schedule {
        Ok(schedule) => schedule,
        Err(why) => return end(FireOutcome::Refused, Some(why), 0),
    };
    let (mut ready, unreadable) = board.tasks_naming_unreadable(&TaskFilter {
        project_root: Some(routine.project_root.clone()),
        statuses: vec![TaskStatus::ReadyForAgent],
        ..Default::default()
    })?;
    // One that does not read is said, and does not hold back the rest.
    let unread = (!unreadable.is_empty()).then(|| {
        let (n, s) = (
            unreadable.len(),
            if unreadable.len() == 1 { "" } else { "s" },
        );
        format!("{n} Task{s} could not be read by this build.")
    });
    // Newest first, as the board's own column is.
    ready.sort_by_key(|task| std::cmp::Reverse(task.created_at));

    let mut started = 0;
    for (n, task) in ready.iter().enumerate() {
        let left = ready.len() - n;
        // The agent's fault and not this Task's, so no other Task would fare better.
        let no_agent = |why: &str| {
            let outcome = if n == 0 {
                FireOutcome::Refused
            } else {
                FireOutcome::Fired
            };
            end(outcome, Some(why), left)
        };
        if started == LAUNCHES_PER_FIRE {
            return end(FireOutcome::Fired, unread.as_deref(), left);
        }
        if !board.routine_stands(routine)? {
            let why = "The routine was turned off or changed while it was firing.";
            return end(FireOutcome::Fired, Some(why), left);
        }
        let draft = LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: Some(schedule.profile_id.clone()),
            ..Default::default()
        };
        let mut thread_id = None;
        let attempt = match prepare(&draft) {
            Ok(prepared) => {
                if let Err(why) = admit(schedule, &prepared) {
                    return no_agent(&why);
                }
                match task_refusal(board, task, &prepared)? {
                    Some(why) => Err(CommandError::new("routine_task", why)),
                    None => {
                        thread_id = Some(prepared.thread_id.to_string());
                        launch(prepared.launched_by_routine(routine))
                    }
                }
            }
            Err(e) if e.code == PROJECT_LEFT => {
                return end(FireOutcome::Fired, Some(&e.message), left)
            }
            Err(e) if e.code == "no_profile" => {
                return no_agent("The agent this routine launches is no longer in Settings.");
            }
            Err(e) => Err(e),
        };
        let (outcome, reason) = match attempt {
            Ok(_) => (FireTaskOutcome::Launched, None),
            // The agent is running, and something about it could not be written down.
            Err(e) if e.code == "launch_persistence" => {
                (FireTaskOutcome::Launched, Some(e.message))
            }
            // At the agent's own start, so one may have run.
            Err(e)
                if matches!(
                    e.code.as_str(),
                    "launch" | "container_unconfirmed" | crate::work::PROCESS_UNCONFIRMED
                ) =>
            {
                (FireTaskOutcome::Failed, Some(e.message))
            }
            Err(e) => {
                thread_id = None;
                (FireTaskOutcome::Refused, Some(e.message))
            }
        };
        started += usize::from(outcome != FireTaskOutcome::Refused);
        board
            .record_fire_task(
                fire,
                &RoutineFireTask {
                    task_id: task.id.clone(),
                    outcome,
                    reason,
                    thread_id,
                },
            )
            .map_err(|e| CommandError::new("board_unwritable", e))?;
    }
    end(FireOutcome::Fired, unread.as_deref(), 0)
}

/// Why a routine may not launch an agent of this runtime, or `None` where it may.
///
/// Only a runtime that declares its permission requests are answered bindingly: with nobody
/// watching, a hook that gives up after a few seconds and lets the call through is no gate.
/// That is ACP's agents today (the owner's answer, 2026-11-17), and it says a request the
/// agent makes is held, not that the agent makes one for everything it does.
fn host_refusal(
    host: &str,
    capabilities: &Capabilities,
    profile: &agent_runtime::profile::AgentProfile,
) -> Option<String> {
    if profile.acp_protocol.is_some_and(|version| version != 1) {
        return Some(format!(
            "{} asks for ACP 2, under which the agent runs its own commands and nothing confirms \
             that a refusal stops one. A routine launches it under ACP 1 only: Settings, Agents, \
             Request ACP 1.",
            profile.name
        ));
    }
    let bridge = &capabilities.native_permission_bridge;
    if *bridge == CapabilityLevel::Supported {
        return None;
    }
    Some(format!(
        "A routine launches only an agent whose permission requests are held until somebody \
         answers. {host}: {}",
        bridge
            .note()
            .unwrap_or("Tervin has not seen that it holds them.")
    ))
}

/// Why the program found for a profile may not be started by a routine, or `None`.
///
/// Absolute, because the launch changes directory to the Task's checkout: a relative path
/// checked here would run whatever the checkout holds at that path (review R3.1).
fn program_refusal(
    located: Option<&tervin_core::binaries::Located>,
    profile: &agent_runtime::profile::AgentProfile,
) -> Option<String> {
    let Some(located) = located else {
        return Some(format!("{} runs no program on this Mac.", profile.name));
    };
    match located.path() {
        Some(path) if path.is_absolute() => None,
        Some(path) => Some(format!(
            "{} names its program by a relative path, {}. A routine launches only one named by \
             its whole path or found on the PATH.",
            profile.name,
            path.display()
        )),
        None => tervin_core::binaries::note_for(located, &profile.binary, &profile.resolved_env())
            .or_else(|| Some(format!("`{}` was not found.", profile.binary))),
    }
}

/// Whether `prepared` is a launch this routine may make, read from the very value that is
/// launched next: a profile replaced since the routine was saved is refused here, and one
/// replaced after this changes nothing about this launch.
fn admit(schedule: &Schedule, prepared: &PreparedLaunch) -> std::result::Result<(), String> {
    let profile = &prepared.profile;
    if profile.id != schedule.profile_id {
        return Err("The agent this routine launches is no longer in Settings.".into());
    }
    let Some(runtime) = prepared.runtime() else {
        return Err(format!("{} has no adapter in this build.", profile.name));
    };
    let identity = runtime.identity();
    if identity.runtime_id != profile.runtime_id {
        return Err(format!("{} no longer names its adapter.", profile.name));
    }
    let located = prepared
        .view
        .profiles
        .iter()
        .find(|p| p.id == profile.id)
        .and_then(|p| p.located.as_ref());
    match host_refusal(&identity.display_name, &runtime.capabilities(), profile)
        .or_else(|| program_refusal(located, profile))
    {
        Some(why) => Err(why),
        None => Ok(()),
    }
}

/// Why this one Task is not for a routine, or `None` where it is.
fn task_refusal(board: &Board, task: &Task, prepared: &PreparedLaunch) -> Result<Option<String>> {
    if prepared.view.isolation != Isolation::Worktree {
        return Ok(Some(
            "It launches in a container, and a routine launches only in a worktree.".into(),
        ));
    }
    // The column was read when the fire began, and a person may have moved the card since.
    if prepared.task().status != TaskStatus::ReadyForAgent {
        return Ok(Some("It was no longer ready for an agent.".into()));
    }
    let readied = board
        .transitions(&task.id)?
        .into_iter()
        .rfind(|moved| moved.to_status == TaskStatus::ReadyForAgent)
        .map(|moved| moved.actor);
    Ok(match readied {
        // A board rule is a person's too: they wrote it.
        Some(
            MoveActor::Person
            | MoveActor::SpecApproval { .. }
            | MoveActor::Verdict { .. }
            | MoveActor::Automation { .. },
        ) => None,
        _ => Some("No person made it ready for an agent, so a routine does not launch it.".into()),
    })
}

/// One agent profile, and why a routine may not launch it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RoutineAgent {
    pub id: String,
    pub name: String,
    pub unmet: Option<String>,
}

/// One routine as Settings draws it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RoutineRow {
    pub id: String,
    pub name: String,
    /// `None` where the stored one does not read, which `unreadable` says.
    pub schedule: Option<Schedule>,
    pub unreadable: Option<String>,
    pub enabled: bool,
    /// Who saved it and what its newest date came to.
    pub sub: String,
}

/// What `routine_list` answers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RoutineList {
    /// The project these are of, which a save sends back.
    pub project: String,
    pub routines: Vec<RoutineRow>,
    pub agents: Vec<RoutineAgent>,
}

/// Every agent profile once, as the Launch modal lists them, with what a save would say.
fn agents(state: &AppState) -> Vec<RoutineAgent> {
    let profiles = state.profiles.read().profiles.clone();
    let mut seen = std::collections::HashSet::new();
    profiles
        .iter()
        .filter(|p| seen.insert(p.id.as_str()))
        .map(|profile| {
            let runtime = state.agents.read().get(&profile.runtime_id);
            let unmet = match runtime {
                None => Some(format!("{} has no adapter in this build.", profile.name)),
                Some(runtime) => {
                    host_refusal(
                        &runtime.identity().display_name,
                        &runtime.capabilities(),
                        profile,
                    )
                    .or_else(|| {
                        let env = profile.resolved_env();
                        let found = tervin_core::binaries::locate_for(&profile.binary, &env);
                        program_refusal(Some(&found), profile)
                    })
                    .or_else(|| {
                        // The Launch modal asks a person for one; here nobody is asked.
                        let named = profile.model.as_deref().unwrap_or_default();
                        named.trim().is_empty().then(|| {
                            format!("{} names no model, and a routine picks none.", profile.name)
                        })
                    })
                }
            };
            RoutineAgent {
                id: profile.id.clone(),
                name: profile.name.clone(),
                unmet,
            }
        })
        .collect()
}

/// `root`'s routines, oldest first, and the agents one may launch.
pub fn list(state: &AppState, root: &Path) -> Result<RoutineList> {
    let board = &state.work;
    let project = project_key(root);
    let unreadable = |e| CommandError::new("board_unreadable", e);
    let routines = board
        .routines(&project)
        .map_err(unreadable)?
        .into_iter()
        .map(|routine| {
            let fire = board.newest_fire(&routine.id).map_err(unreadable)?;
            let sub = format!(
                "Owner: {}. {}",
                routine.owner_name.as_deref().unwrap_or("no git user.name"),
                match &fire {
                    Some(fire) => said(board, fire)?,
                    None => "It has not fired.".into(),
                }
            );
            let (schedule, unreadable) = match routine.schedule {
                Ok(schedule) => (Some(schedule), None),
                Err(why) => (None, Some(why)),
            };
            Ok(RoutineRow {
                id: routine.id,
                name: routine.name,
                schedule,
                unreadable,
                enabled: routine.enabled,
                sub,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(RoutineList {
        project,
        routines,
        agents: agents(state),
    })
}

/// What one fire came to, in the words the routine's row shows.
fn said(board: &Board, fire: &RoutineFire) -> Result<String> {
    let when = fire.claimed_at.local().strftime("%Y-%m-%d %H:%M");
    let count = |outcome| fire.tasks.iter().filter(|t| t.outcome == outcome).count();
    // "failed" first: it is the one that may have left an agent running.
    let first = |outcome| -> Result<String> {
        let of = |t: &&RoutineFireTask| t.outcome == outcome;
        // A launch has a reason only where something about it was not recorded.
        let told =
            |t: &&RoutineFireTask| outcome != FireTaskOutcome::Launched || t.reason.is_some();
        let Some(task) = fire.tasks.iter().filter(of).find(told) else {
            return Ok(String::new());
        };
        let key = board
            .task(&task.task_id)?
            .map_or_else(|| "a deleted Task".into(), |t| t.key);
        Ok(format!(
            ", {key} first: {}",
            task.reason.as_deref().unwrap_or("no reason was recorded.")
        ))
    };
    let mut counts = format!(
        "{} launched{}",
        count(FireTaskOutcome::Launched),
        first(FireTaskOutcome::Launched)?
    );
    for (outcome, word) in [
        (FireTaskOutcome::Failed, "failed to start"),
        (FireTaskOutcome::Refused, "refused"),
    ] {
        if count(outcome) > 0 {
            counts.push_str(&format!("; {} {word}{}", count(outcome), first(outcome)?));
        }
    }
    let counts = counts.trim_end_matches('.');
    let reason = fire.reason.as_deref().unwrap_or_default();
    let mut text = match fire.outcome {
        FireOutcome::Missed => format!("Missed {}. {reason}", fire.fire_key),
        FireOutcome::Refused => format!("Not fired at {when}: {reason}"),
        FireOutcome::Claimed => {
            format!("Started at {when}, and no end is recorded. Recorded so far: {counts}.")
        }
        FireOutcome::Fired => format!("Last fired {when}: {counts}. {reason}"),
    };
    text.truncate(text.trim_end().len());
    if let Some(left) = fire.left_over.filter(|left| *left > 0) {
        text.push_str(&format!(" {left} left for the next fire."));
    }
    Ok(text)
}

/// Save a routine from a person's draft, or say why not. The project the window drew is
/// compared with the open one, so a form left open over a switch saves into neither.
///
/// Its agent is checked only where the save leaves it on: turning a routine off is never
/// refused for an agent that has gone.
pub fn save(
    state: &AppState,
    root: &Path,
    expected: &str,
    draft: &RoutineDraft,
    at: Timestamp,
) -> Result<()> {
    let project = crate::work::expected_project(root, expected)?;
    if draft.enabled {
        let unmet = match agents(state).into_iter().find(|a| a.id == draft.profile_id) {
            Some(agent) => agent.unmet,
            None => Some("That agent is not in Settings.".into()),
        };
        if let Some(why) = unmet {
            return Err(CommandError::new("routine_refused", why));
        }
    }
    let owner = git_service::identity::identity(root);
    state
        .work
        .save_routine(&project, draft, (owner.name, owner.email), at)
        .map(|_| ())
        .map_err(|e| match e {
            tervin_work::WorkError::Invalid(why) => CommandError::new("routine_refused", why),
            tervin_work::WorkError::NotFound { .. } => CommandError::new(
                "no_such_routine",
                "There is no such routine in this project.",
            ),
            other => CommandError::new("board_unwritable", other),
        })
}

/// This project's routines. The project is read here, never sent.
#[tauri::command]
pub async fn routine_list(state: State<'_, Arc<AppState>>) -> Result<RoutineList> {
    let state = state.inner().clone();
    blocking(move || list(&state, &state.project_root())).await
}

/// Create a routine, or change or turn one of this project's on or off.
#[tauri::command]
pub async fn routine_save(
    state: State<'_, Arc<AppState>>,
    project: String,
    draft: RoutineDraft,
) -> Result<()> {
    let state = state.inner().clone();
    blocking(move || {
        save(
            &state,
            &state.project_root(),
            &project,
            &draft,
            tervin_core::now(),
        )
    })
    .await
}

/// What a launched Thread is doing now, as far as the outcomes count it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThreadNow {
    /// A request of its waits for an answer.
    Held,
    Failed,
    Other,
    /// No Thread of that id could be read.
    Unread,
}

/// Whether a request of `thread` waits, or it failed. Requests are not kept over a restart,
/// so neither is a count of them.
pub fn thread_now(state: &AppState, thread: &str) -> ThreadNow {
    let waits = state.rules.pending_requests().iter().any(|request| {
        request
            .thread_id
            .as_ref()
            .is_some_and(|id| id.as_str() == thread)
    });
    if waits {
        return ThreadNow::Held;
    }
    match state
        .store
        .get_thread(&tervin_core::ThreadId::from_external(thread))
    {
        Ok(Some(thread)) if thread.state == tervin_core::thread::ThreadState::Failed => {
            ThreadNow::Failed
        }
        Ok(Some(_)) => ThreadNow::Other,
        Ok(None) | Err(_) => ThreadNow::Unread,
    }
}

/// What one routine came to over a window. Counts, and no total: `held`, `failed` and
/// `unread` are some of the `launched`, read now.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct RoutineOutcomes {
    pub routine_id: String,
    /// The name it last fired under.
    pub name: String,
    pub fired: u32,
    pub missed: u32,
    /// Fires with no recorded end: Tervin went away in the middle of one, or one is under way.
    pub unfinished: u32,
    pub launched: u32,
    pub held: u32,
    pub failed: u32,
    /// Launches whose Thread could not be read, so neither held nor failed is known of them.
    pub unread: u32,
    pub refused: u32,
    /// Launches that failed at the agent's start, which are not among `launched`.
    pub not_started: u32,
}

/// `fires`, oldest first, counted per routine in the order each first appears.
pub fn outcomes(
    fires: &[RoutineFire],
    thread_now: impl Fn(&str) -> ThreadNow,
) -> Vec<RoutineOutcomes> {
    let mut all: Vec<RoutineOutcomes> = Vec::new();
    for fire in fires {
        let n = match all.iter().position(|o| o.routine_id == fire.routine_id) {
            Some(n) => n,
            None => {
                all.push(RoutineOutcomes {
                    routine_id: fire.routine_id.clone(),
                    ..Default::default()
                });
                all.len() - 1
            }
        };
        let one = &mut all[n];
        one.name.clone_from(&fire.routine_name);
        match fire.outcome {
            FireOutcome::Missed => one.missed += 1,
            FireOutcome::Refused => one.refused += 1,
            FireOutcome::Claimed => one.unfinished += 1,
            FireOutcome::Fired => one.fired += 1,
        }
        for task in &fire.tasks {
            match task.outcome {
                FireTaskOutcome::Refused => one.refused += 1,
                FireTaskOutcome::Failed => one.not_started += 1,
                FireTaskOutcome::Launched => {
                    one.launched += 1;
                    match task.thread_id.as_deref().map(&thread_now) {
                        Some(ThreadNow::Held) => one.held += 1,
                        Some(ThreadNow::Failed) => one.failed += 1,
                        Some(ThreadNow::Unread) => one.unread += 1,
                        Some(ThreadNow::Other) | None => {}
                    }
                }
            }
        }
    }
    all
}

/// Watch the schedules for as long as Tervin runs. Each fire is a thread of its own, so a
/// long one does not cost another routine its minute.
pub fn watch(state: Arc<AppState>, app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        tick(&state, &app);
        std::thread::sleep(TICK);
    });
}

fn tick(state: &Arc<AppState>, app: &tauri::AppHandle) {
    let root = state.project_root();
    let due = match claim_due(&state.work, &project_key(&root), || {
        tervin_core::now().local()
    }) {
        Ok(due) => due,
        Err(e) => {
            tracing::warn!("the routines were not read: {}", e.message);
            return;
        }
    };
    for claimed in due {
        let (state, app, root) = (Arc::clone(state), app.clone(), root.clone());
        std::thread::spawn(move || {
            let prepare = |draft: &LaunchDraft| {
                if state.project_root() != root {
                    return Err(CommandError::new(
                        PROJECT_LEFT,
                        "Another project was opened.",
                    ));
                }
                crate::work::prepare_launch(&state, &root, draft)
            };
            let launch = |prepared| {
                tauri::async_runtime::block_on(crate::work::launch_prepared(
                    Arc::clone(&state),
                    app.clone(),
                    prepared,
                ))
            };
            if let Err(e) = fire(&state.work, &claimed, prepare, launch) {
                tracing::warn!(
                    "routine {} stopped in the middle of a fire: {}",
                    claimed.routine.id,
                    e.message
                );
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{host_refusal, Capabilities, CapabilityLevel};

    #[test]
    fn a_routine_does_not_start_an_agent_whose_refusals_nothing_confirms() {
        let mut profile = agent_runtime::profile::AgentProfile::default_claude();
        let mut caps = Capabilities::unknown(tervin_core::Tier::Structured);
        caps.native_permission_bridge = CapabilityLevel::Supported;
        assert_eq!(host_refusal("Agent", &caps, &profile), None);
        profile.acp_protocol = Some(2);
        let why = host_refusal("Agent", &caps, &profile).expect("version 2 is refused");
        assert!(why.contains("Request ACP 1"), "{why}");
    }

    #[test]
    fn a_routine_can_answer_nothing_and_has_one_way_to_launch() {
        let code = include_str!("routines.rs")
            .split_once("#[cfg(test)]")
            .expect("this module")
            .0;
        for never in [
            "resolve_request",
            "gate_answer",
            "record_verdict",
            "task_verdict",
            "move_task",
            "attempt_launch",
            "preview_launch",
            ".launch(",
        ] {
            assert!(!code.contains(never), "a routine reaches {never}");
        }
        assert!(code.contains("launched_by_routine("));
        assert_eq!(code.matches("work::launch_prepared(").count(), 1);
    }
}
