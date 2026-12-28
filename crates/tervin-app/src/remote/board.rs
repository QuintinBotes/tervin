//! The Tasks of a folder on another machine (spec 057, slice 3), for a folder with no copy here.
//!
//! The board holds such a folder under an id that is no path ([`id_of`]), so every command about the
//! project open on this Mac refuses its Tasks, and nothing can open the folder here by mistake. The
//! way in is a kept shell's row: the window names the shell and never a machine or a path.
//!
//! A launch is 045's ([`super::launch`]) with three differences. It goes over a kept shell's kind of
//! connection, which forwards nothing. The commit it starts from is one the host reported for a
//! press ([`look`]), because there is no repository here to name one. And nothing of a project on
//! this Mac is read for it: no Spec, Role, notes file or routing file.

use std::collections::VecDeque;

use block_engine::Store;
use tauri::State;
use tervin_core::TaskId;
use tervin_work::status::TaskStatus;
use tervin_work::Verdict;

use super::read::{self, Ask, Found};
use super::shell::{self, kept, Kept};
use super::*;
use crate::commands::blocking;
use crate::state::AppState;
use crate::work::{
    delete_task, file_named, key_prefix, list_tasks, move_task, preview_launch, task_row,
    CriterionDraft, LaunchDraft, LaunchIsolation, LaunchPreview, LaunchPurpose, LaunchRouting,
    TaskCard, TaskDraft, TaskQuery,
};

/// What a launch starts from, in place of a repository on this Mac.
#[derive(Debug, Clone)]
pub struct There {
    pub project: String,
    pub sha: String,
    /// What the preview says about that commit.
    pub words: String,
}

/// A folder's Tasks, and which folder on which machine.
#[derive(Debug, Clone, Serialize)]
pub struct HostBoard {
    pub alias: String,
    pub folder: String,
    pub cards: Vec<TaskCard>,
}

/// What a person does with a Task there, besides launching it. None of it reaches the host.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    /// For a run nobody is going to hear the end of.
    Review,
    SendBack,
    Reject,
    Done,
    Delete,
}

/// What a host reported for one press of Launch, and the yes it was asked under. In memory only, as
/// every read there is.
#[derive(Debug, Clone)]
struct Looked {
    ticket: String,
    session: String,
    agreement: String,
    sha: String,
    branch: Option<String>,
}

/// By press and not by shell: another window's press does not move the commit of this one's.
static LOOKED: parking_lot::Mutex<VecDeque<Looked>> = parking_lot::Mutex::new(VecDeque::new());
/// More launches than anyone holds open at once. The oldest goes, and its window says to press again.
const MOST_LOOKED: usize = 32;

fn looked(session: &str, ticket: &str) -> Option<Looked> {
    let all = LOOKED.lock();
    let found = all
        .iter()
        .find(|one| one.ticket == ticket && one.session == session);
    found.cloned()
}

/// How the board holds `folder` on `alias`: the same for the same two, and no path. A NUL is in
/// neither, so no two places share an id.
pub fn id_of(alias: &str, folder: &str) -> String {
    let place = format!("{alias}\0{folder}");
    format!("host:{}", crate::handoff_snapshots::sha256_hex(&place))
}

/// Whether a Task's project is such a folder and not a path on this Mac.
pub fn is_id(project: &str) -> bool {
    project.starts_with("host:")
}

fn place(store: &Store, session: &str) -> Result<(Kept, String)> {
    let kept = kept(store, session)?;
    let id = id_of(&kept.alias, &kept.folder);
    Ok((kept, id))
}

/// The Tasks of the folder of a kept shell. Contacts no host.
pub fn list(board: &Board, store: &Store, session: &str) -> Result<HostBoard> {
    let (kept, project) = place(store, session)?;
    Ok(HostBoard {
        cards: list_tasks(board, &project, &TaskQuery::default())?,
        alias: kept.alias,
        folder: kept.folder,
    })
}

/// File a Task there. No Spec and no Role: both belong to a project on this Mac.
pub fn file(
    board: &Board,
    store: &Store,
    session: &str,
    title: String,
    criteria: Vec<String>,
) -> Result<TaskCard> {
    let (kept, project) = place(store, session)?;
    let draft = TaskDraft {
        spec_id: None,
        title,
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let criteria: Vec<_> = criteria
        .into_iter()
        .map(|text| CriterionDraft {
            id: None,
            text,
            test_name: None,
            met: false,
            spec_criterion: None,
        })
        .collect();
    file_named(
        board,
        &project,
        &key_prefix(&kept.folder),
        &draft,
        &criteria,
    )
}

/// Take a Task there on, or away. `run` is the Thread its card named when the person answered: an
/// answer about one run is not given to the next, which another window may have launched since. What is said back is that its run was not stopped, where that is
/// not known to be over.
#[allow(
    clippy::too_many_arguments,
    reason = "Which Board, which Task and run, and the answer: each is one thing the press names."
)]
pub fn step(
    board: &Board,
    store: &Store,
    session: &str,
    task: &TaskId,
    step: Step,
    run: Option<&str>,
    note: Option<&str>,
    records: &Path,
) -> Result<Option<String>> {
    let (_, project) = place(store, session)?;
    let was = task_row(board, &project, task)?;
    if was.thread_id.as_ref().map(ThreadId::as_str) != run {
        return Err(CommandError::new(
            "another_run",
            "This Task was launched again since its card was drawn, so your answer was not taken. \
             Read the card as it is now.",
        ));
    }
    let verdict = match step {
        Step::Review => {
            move_task(board, &project, task, TaskStatus::InReview, None)?;
            return not_stopped(board, task);
        }
        // No Thread of this window works on it: its agent is the host's tmux's.
        Step::Delete => {
            return delete_task(board, &project, task, &Default::default(), records);
        }
        Step::SendBack => Verdict::SendBack,
        Step::Reject => Verdict::Reject,
        Step::Done => Verdict::Approve,
    };
    // An approval of a Task here merges. This one cannot, and its row says so.
    let note = match step {
        Step::Done => Some("Marked done. Tervin merged nothing: the work is on its branch there."),
        _ => note,
    };
    board.decide_verdict(&was, None, verdict, note, false, tervin_core::now(), |_| {
        Ok(())
    })?;
    not_stopped(board, task)
}

/// Ask the host which commit the folder of a kept shell is on, for the launch the person pressed.
/// One read, under the yes slice 2's reads are given. The answer is a ticket for this press.
pub fn look(store: &Store, session: &str, agreement: &str, ssh: &Ssh) -> Result<String> {
    let Kept { alias, folder, .. } = place(store, session)?.0;
    let refused = |why: String| Err(CommandError::new("host_commit", why));
    // 045 trims the path it is typed, and a folder with the shorter name can be there as well.
    if folder.trim() != folder {
        return refused(
            "This folder's name ends in a space, and Tervin does not launch an agent in such a \
             folder."
                .into(),
        );
    }
    let answer = read::read(store, session, agreement, &Ask::Status, ssh)?;
    let Found::Status { status, prefix } = answer.found else {
        return refused(format!("{alias} did not answer about Git."));
    };
    // The worktree is made in `.git` under the folder, and there is none here.
    if !prefix.is_empty() {
        return refused(format!(
            "This folder is inside a repository on {alias} and not its top, and an agent is \
             launched only from the top. Open a shell that stays in the top folder, and launch \
             from its Board."
        ));
    }
    let Some(sha) = status.head_sha.filter(|sha| git_service::is_object_id(sha)) else {
        return refused(format!(
            "The repository on {alias} has no commit yet, so there is nothing to start from."
        ));
    };
    let ticket = uuid::Uuid::new_v4().simple().to_string();
    let mut all = LOOKED.lock();
    if all.len() == MOST_LOOKED {
        all.pop_front();
    }
    all.push_back(Looked {
        ticket: ticket.clone(),
        session: session.to_string(),
        agreement: agreement.to_string(),
        sha,
        // Drawn beside Tervin's own words, so a name that could rearrange them is left out.
        branch: status
            .branch
            .filter(|name| !status.detached && name.chars().all(|c| c.is_ascii_graphic())),
    });
    Ok(ticket)
}

/// The launch of a Task there as the window may ask for it: who runs it and on what branch. Where
/// it runs is the shell's row, and the rest is not a choice there.
fn asked(store: &Store, kept: &Kept, draft: &LaunchDraft) -> LaunchDraft {
    LaunchDraft {
        task_id: draft.task_id.clone(),
        profile_id: draft.profile_id.clone(),
        model: draft.model.clone(),
        effort: draft.effort.clone(),
        branch: draft.branch.clone(),
        preview_id: draft.preview_id.clone(),
        role_id: Some(String::new()),
        isolation: Some(tervin_core::Isolation::Worktree),
        base_branch: None,
        proofmesh: false,
        purpose: LaunchPurpose::Work,
        host: Some(HostDraft {
            alias: kept.alias.clone(),
            repo: kept.folder.clone(),
            disconnect: disconnect(store, &kept.alias),
        }),
    }
}

fn press_again(alias: &str) -> CommandError {
    CommandError::new(
        "host_commit",
        format!("{alias} has not said which commit this folder is on. Press Launch again."),
    )
}

/// What a launch of a Task there would send, from the commit [`look`] was told. Contacts no host.
#[allow(
    clippy::too_many_arguments,
    reason = "Each is one thing the preview is composed from, and the last three are the profiles file's."
)]
pub fn preview(
    board: &Board,
    store: &Store,
    session: &str,
    ticket: &str,
    draft: &LaunchDraft,
    profiles: &[agent_runtime::profile::AgentProfile],
    options: &std::collections::HashMap<String, agent_runtime::runtime::LaunchOptions>,
    routing: LaunchRouting,
) -> Result<PreparedLaunch> {
    let (kept, project) = place(store, session)?;
    let alias = &kept.alias;
    let Some(Looked { sha, branch, .. }) = looked(session, ticket) else {
        return Err(press_again(alias));
    };
    let on = branch.map_or_else(|| "that folder".into(), |name| format!("branch {name}"));
    let words = format!(
        "{alias} reported this commit for {on} when you pressed Launch. What is not committed there \
         is not in it."
    );
    let docker = LaunchIsolation {
        routing,
        there: Some(There {
            project,
            sha,
            words,
        }),
        ..Default::default()
    };
    // Neither path is opened: `there` stands in for the project here, and the worktree is the host's.
    let none = Path::new("");
    let mut prepared = preview_launch(
        board,
        &git_service::GitService::new(),
        none,
        none,
        profiles,
        options,
        &asked(store, &kept, draft),
        &docker,
    )?;
    prepared.view.approval_note =
        format!("Tervin merges nothing on {alias}. The work stays on its branch there.");
    Ok(prepared)
}

/// Refuse a launch where the alias no longer leads to the machine and account the person agreed to
/// when the commit was asked for.
pub fn still_there(store: &Store, session: &str, ticket: &str, ssh: &Ssh) -> Result<()> {
    let (kept, _) = place(store, session)?;
    let looked = looked(session, ticket).ok_or_else(|| press_again(&kept.alias))?;
    read::still_agreed(store, session, &looked.agreement, ssh).map(|_| ())
}

// ---------------------------------------------------------------- commands

/// The Tasks of a kept shell's folder. Contacts no host.
#[tauri::command]
pub async fn remote_board(state: State<'_, Arc<AppState>>, session: String) -> Result<HostBoard> {
    let state = state.inner().clone();
    blocking(move || list(&state.work, &state.store, &session)).await
}

/// File a Task for that folder. Contacts no host.
#[tauri::command]
pub async fn remote_board_file(
    state: State<'_, Arc<AppState>>,
    session: String,
    title: String,
    criteria: Vec<String>,
) -> Result<TaskCard> {
    let state = state.inner().clone();
    blocking(move || file(&state.work, &state.store, &session, title, criteria)).await
}

/// Move, answer or delete one. Contacts no host.
#[tauri::command]
pub async fn remote_board_step(
    state: State<'_, Arc<AppState>>,
    session: String,
    task_id: String,
    step: Step,
    run: Option<String>,
    note: Option<String>,
) -> Result<Option<String>> {
    let state = state.inner().clone();
    let id = TaskId::from_external(task_id);
    blocking(move || {
        self::step(
            &state.work,
            &state.store,
            &session,
            &id,
            step,
            run.as_deref(),
            note.as_deref(),
            &state.containers.dir,
        )
    })
    .await
}

/// The read a press of Launch starts with: one connection.
#[tauri::command]
pub async fn remote_board_look(
    state: State<'_, Arc<AppState>>,
    session: String,
    agreement: String,
) -> Result<String> {
    let state = state.inner().clone();
    blocking(move || look(&state.store, &session, &agreement, &shell::ssh())).await
}

/// What the launch would send. Contacts no host.
#[tauri::command]
pub async fn remote_board_preview(
    state: State<'_, Arc<AppState>>,
    session: String,
    ticket: String,
    draft: LaunchDraft,
) -> Result<LaunchPreview> {
    let state = state.inner().clone();
    blocking(move || {
        settle_cut_short(&state.work, &state.store);
        // One read, so the profiles and the person's rules come from the same file.
        let config = state.profiles.read().clone();
        let options = config
            .profiles
            .iter()
            .filter_map(|p| {
                let runtime = state.agents.read().get(&p.runtime_id)?;
                Some((p.runtime_id.clone(), runtime.launch_options()))
            })
            .collect();
        let routing = LaunchRouting {
            rules: config.routing.rules.clone(),
            default_profile: config.default_profile.clone(),
            consented: None,
        };
        let prepared = preview(
            &state.work,
            &state.store,
            &session,
            &ticket,
            &draft,
            &config.profiles,
            &options,
            routing,
        )?;
        let view = prepared.view.clone();
        state.launches.remember(prepared);
        Ok(view)
    })
    .await
}

/// Send what was shown: one connection, and the launch is 045's.
#[tauri::command]
pub async fn remote_board_launch(
    state: State<'_, Arc<AppState>>,
    session: String,
    ticket: String,
    draft: LaunchDraft,
) -> Result<Task> {
    let state = state.inner().clone();
    let of = state.clone();
    let prepared = blocking(move || {
        let (kept, project) = place(&of.store, &session)?;
        let prepared = of
            .launches
            .take_of(&asked(&of.store, &kept, &draft), &project)?;
        moving::refuse_unsettled(&prepared.task.id)?;
        moving::refuse_profile(&prepared.profile.args, Path::new(""))?;
        still_there(&of.store, &session, &ticket, &shell::ssh())?;
        Ok(prepared)
    })
    .await?;
    crate::work::launch_on_host(state, prepared, shell::ssh()).await
}

/// Reconnect to a run of that folder: one press, one machine.
#[tauri::command]
pub async fn remote_board_reconnect(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    session: String,
    task_id: String,
    cols: u16,
    rows: u16,
) -> Result<Reconnected> {
    let state = state.inner().clone();
    blocking(move || {
        let (_, project) = place(&state.store, &session)?;
        let task = task_row(&state.work, &project, &TaskId::from_external(task_id))?;
        let events = crate::commands::tmux_cc_events(app);
        reconnect(
            &state.work,
            &state.tmux_cc,
            &task.id,
            &shell::ssh(),
            cols,
            rows,
            events,
        )
    })
    .await
}
