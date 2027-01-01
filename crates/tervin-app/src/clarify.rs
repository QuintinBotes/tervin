//! Clarify: an agent asked what a spec-kit feature leaves open (spec 032 US4; issue #849).
//!
//! It reads the project, writes nothing and ends with one JSON answer, whose questions a person
//! answers in Specs as they answer the file's own markers. Its words can add a question or be
//! drawn, and do nothing else.
//!
//! What it asked is stored nowhere: a feature has no row on the board for a question to hang from,
//! so the questions are read again from the Thread's last message, and one nobody answered is gone
//! when that Thread is forgotten. An answer is a `decisions` row that holds the question's words,
//! so it outlives the Thread and Save can still write it into `spec.md`.
//!
//! [`clarify_sheet`] takes a feature's id and a profile's, and [`clarify_run`] a sheet's, never a
//! path or a prompt.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchConfig, LaunchedSession};
use block_engine::Store;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::State;
use tervin_core::{PermissionLevel, TaskId, ThreadId, Tier};
use tervin_work::{DecisionSource, Store as Board};

use crate::commands::{
    blocking, execution_identity, launched_thread, register_launched_thread, resolve_launch,
    CommandError, ResolvedLaunch, Result, ThreadPlacement,
};
use crate::grill::{raw_rows, too_long, unfenced, GrillView, RawRow, MAX_MESSAGE};
use crate::orbit::{parse_reply, InquisitorQuestion, QuestionOption, Recommendation, SafeDefault};
use crate::project_extras::agents;
use crate::state::{AppState, RoleHold};
use crate::work::judge::JudgeProfile;
use crate::work::{grill_tools, launch_error, project_key, TaskCard, CODEX, PROCESS_UNCONFIRMED};

/// The Task a Clarify is launched for: none, because it asks about a whole feature and a claimed
/// Task would look started. The one place that choice is made; the launch's record and its hold
/// read it, and [`NO_TASK`] says it.
const TASK: Option<TaskId> = None;
const NO_TASK: &str = "It claims no Task, so no card on the Board moves.";

/// The most `/speckit-clarify` asks in one session. More are kept, and said to be more.
const SPECKIT_ASKS: usize = 5;

/// One question of the answer, in the shape the prompt asks for: an answer that leaves a key out is
/// drawn as written, for no question is made from a guess (`contracts/clarify-output.md`).
#[derive(Debug, Clone, Deserialize, Serialize)]
struct Asks {
    question: String,
    options: Vec<QuestionOption>,
    recommendation: Recommendation,
    changes: String,
    evidence: Vec<String>,
}

/// A question a Clarify asked about a feature.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    /// `<feature>#clarify:<digest of its words>`: asked again, it is the same question.
    pub question_ref: String,
    pub text: String,
    /// The rest of it as the agent wrote it, or `None` where its Thread is gone and only a
    /// person's answer still says it was asked.
    pub ask: Option<InquisitorQuestion>,
}

/// What the Clarifies of a project's features asked, by feature.
#[derive(Debug, Clone, Default)]
pub struct Asked {
    by: HashMap<String, Vec<Question>>,
    /// Why it could not be read, which a launch is refused for.
    pub problem: Option<String>,
}

impl Asked {
    pub fn of(&self, feature: &str) -> &[Question] {
        self.by.get(feature).map_or(&[], Vec::as_slice)
    }

    /// Count these on the cards of Tasks imported from a feature, which the board alone cannot.
    pub fn count_on(&self, project: &str, cards: &mut [TaskCard]) {
        let mut counts: HashMap<String, Option<usize>> = HashMap::new();
        for card in cards.iter_mut().filter(|card| card.task.spec_id.is_none()) {
            let Some(feature) = card.spec_slug.as_ref().filter(|f| !self.of(f).is_empty()) else {
                continue;
            };
            let count = counts
                .entry(feature.clone())
                .or_insert_with(|| crate::speckit::open_questions(project, feature, self).ok());
            card.open_questions = count.unwrap_or(card.open_questions);
        }
    }
}

/// One answer, sorted into its questions and what is drawn as it was written.
fn sorted(feature: &str, text: &str) -> (Vec<Question>, Vec<RawRow>) {
    if let Some(row) = too_long(text) {
        return (Vec::new(), vec![row]);
    }
    let (asks, rest) = parse_reply::<Asks>(unfenced(text));
    let mut raw = raw_rows(rest, text, "this Clarify");
    let mut questions: Vec<Question> = Vec::new();
    let mut left = Vec::new();
    for one in asks {
        // One line, because a Clarifications bullet is one.
        let words = one
            .question
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        // As the bullet that answers it is found, so that two are never settled by one.
        let digest = block_engine::run::spec_hash(&block_engine::speckit::normalise(&words));
        let question_ref = format!("{feature}#clarify:{}", &digest[..12]);
        if words.is_empty()
            || !crate::speckit::reads_back(&words)
            || questions.iter().any(|q| q.question_ref == question_ref)
        {
            left.push(one);
            continue;
        }
        questions.push(Question {
            question_ref,
            ask: Some(InquisitorQuestion {
                question: words.clone(),
                changes: vec![one.changes],
                evidence: one.evidence,
                options: one.options,
                recommendation: one.recommendation.option,
                recommendation_reason: one.recommendation.reason,
                safe_default: SafeDefault {
                    exists: false,
                    option: None,
                    reason: String::new(),
                },
                material: true,
                affected_work: Vec::new(),
                unblocked_work: Vec::new(),
            }),
            text: words,
        });
    }
    if !left.is_empty() {
        raw.push(RawRow {
            key: "questions".to_string(),
            text: serde_json::to_string_pretty(&left).unwrap_or_default(),
            note: Some(
                "Not listed: blank, asked twice, or worded so that spec.md could not hold its \
                 answer under Clarifications."
                    .to_string(),
            ),
        });
    }
    (questions, raw)
}

/// What one Clarify answered, or `None` while its agent has finished no answer.
fn reply(
    store: &block_engine::Store,
    feature: &str,
    thread: &ThreadId,
) -> Result<Option<(Vec<Question>, Vec<RawRow>)>> {
    let stopped = agent_runtime::codex::normalize::INTERRUPTED;
    // One more than is read, so that a longer one is told from one that just fits.
    let text = store.finished_reply(thread, stopped, MAX_MESSAGE + 1)?;
    Ok(text.map(|text| sorted(feature, &text)))
}

/// Everything the Clarifies of this project asked, and what a person answered of it.
pub fn asked(board: &Board, store: &block_engine::Store, project: &str) -> Asked {
    let read = || -> Result<HashMap<String, Vec<Question>>> {
        let mut by: HashMap<String, Vec<Question>> = HashMap::new();
        let mut add = |feature: String, question: Question| {
            let held = by.entry(feature).or_default();
            if !held.iter().any(|q| q.question_ref == question.question_ref) {
                held.push(question);
            }
        };
        for (feature, thread) in store.clarifies(project)? {
            for question in reply(store, &feature, &thread)?.unwrap_or_default().0 {
                add(feature.clone(), question);
            }
        }
        // An answer whose Thread was forgotten is still to be saved.
        for decision in board
            .decisions_from(project, DecisionSource::Clarify)
            .map_err(|e| CommandError::new("board_unreadable", e))?
        {
            if let Some((feature, _)) = decision.question_ref.split_once('#') {
                let question = Question {
                    question_ref: decision.question_ref.clone(),
                    text: decision.question.clone(),
                    ask: None,
                };
                add(feature.to_string(), question);
            }
        }
        Ok(by)
    };
    match read() {
        Ok(by) => Asked { by, problem: None },
        Err(e) => Asked {
            by: HashMap::new(),
            problem: Some(e.message),
        },
    }
}

/// What a feature's newest Clarify wrote beside its questions; none where it never had one.
pub fn view(store: &block_engine::Store, project: &str, feature: &str) -> Result<Vec<GrillView>> {
    let newest = store
        .clarifies(project)?
        .into_iter()
        .rfind(|(of, _)| of == feature);
    let Some((_, thread)) = newest else {
        return Ok(Vec::new());
    };
    let (raw, problem) = match reply(store, feature, &thread)? {
        Some((questions, raw)) => {
            let n = questions.len();
            let said = match n {
                0 if raw.is_empty() => Some("The newest Clarify found nothing to ask.".to_string()),
                _ => (n > SPECKIT_ASKS).then(|| {
                    format!(
                        "It asked {n} questions. spec-kit asks at most {SPECKIT_ASKS} at a time; \
                         all of them are listed."
                    )
                }),
            };
            (raw, said)
        }
        None => {
            let why = if store.thread_exists(&thread)? {
                "The newest Clarify has not finished an answer, so nothing was read from it."
            } else {
                "The newest Clarify's Thread was forgotten, and with it each question nobody \
                 answered."
            };
            (Vec::new(), Some(why.to_string()))
        }
    };
    if raw.is_empty() && problem.is_none() {
        return Ok(Vec::new());
    }
    Ok(vec![GrillView {
        task_id: None,
        task_key: "Clarify".to_string(),
        assumed: Vec::new(),
        raw,
        problem,
        filed: 0,
    }])
}

// ------------------------------------------------------------------ the launch

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("clarify", why)
}

/// Why `profile` cannot clarify. Only where something besides the prompt keeps it from writing.
pub fn unmet(state: &AppState, profile: &AgentProfile) -> Option<String> {
    let codex = profile.runtime_id == CODEX;
    if codex && profile.permission_mode.as_deref() == Some(agent_runtime::codex::runtime::EXEC_MODE)
    {
        return Some(format!(
            "{} runs codex exec, which asks Tervin nothing, so nothing would keep it read-only. \
             Choose another profile.",
            profile.name
        ));
    }
    // A model endpoint saved under an agent's id takes its place in the registry.
    let held = (codex || profile.runtime_id == agent_runtime::claude::RUNTIME_ID)
        && state
            .agents
            .read()
            .get(&profile.runtime_id)
            .is_some_and(|runtime| runtime.identity().tier == Tier::Structured);
    (!held).then(|| {
        format!(
            "{} cannot clarify: Tervin can keep only Claude Code and Codex from writing. Choose a \
             profile that runs one of them.",
            profile.name
        )
    })
}

/// How this launch is kept from writing, in a sentence that claims no more than is held.
fn hold_line(runtime_id: &str) -> &'static str {
    if runtime_id == CODEX {
        "Codex runs in its read-only sandbox, and Tervin refuses each command and file change it \
         asks to make outside it. Inside it a command that only reads runs without asking. MCP \
         tools and Codex's own subagents are not held."
    } else {
        "Claude Code starts without its tools to edit, run a command or start another agent. Tervin \
         refuses a call that would change something before it runs, an MCP tool's among them, and \
         asks you before it reads from the web."
    }
}

/// The skill's file where this agent reads a project's skills, if this project has it there.
fn skill(project: &Path, runtime_id: &str) -> Option<String> {
    use agent_runtime::skills::{Scope, HOST_SKILL_DIRS};
    HOST_SKILL_DIRS
        .iter()
        .filter(|row| row.runtime_id == runtime_id && row.scope == Scope::Project)
        .map(|row| format!("{}/speckit-clarify", row.dir))
        // Behind no link, as a feature is read: one could name a file outside the project.
        .find(|dir| {
            tervin_core::paths::CheckedDir::open(project, &project.join(dir))
                .and_then(|dir| dir.open_file("SKILL.md".as_ref())?.metadata())
                .is_ok_and(|file| file.is_file())
        })
        .map(|dir| format!("{dir}/SKILL.md"))
}

/// Every word a Clarify is sent.
fn compose(store: &Store, project: &Path, feature: &str, runtime_id: &str) -> String {
    // Switched off, it is not to be read from its file either (#1070).
    let off = runtime_id == CODEX && agents::is_off(store, project, "skill:codex:speckit-clarify");
    let rules = skill(project, runtime_id)
        .filter(|_| !off)
        .map_or_else(String::new, |path| {
            format!(
            "Take what to look for, and what makes a question worth asking, from {path}. Leave out \
             its steps that ask one question at a time, wait for an answer or write to a file.\n"
        )
        });
    let prompt = format!(
        "Clarify the feature specified in specs/{feature}/spec.md. Read that file, and as much of \
         this repository as you need. Change nothing.\n\n\
         Find what the spec leaves open and an implementer would have to guess: scope, behaviour, \
         data, limits, failure, acceptance. Ask at most {SPECKIT_ASKS} questions, the ones whose \
         answers change the most first. Ask nothing the spec, its Clarifications or the code \
         already answers.\n\
         {rules}\
         Each question has two to five options that exclude each other, or none where a short \
         answer is better. Recommend one option and say why. Write each question on one line, and \
         where it is about a [NEEDS CLARIFICATION] marker, use the marker's own words in it.\n\n\
         Ask all of them at once, and do not wait: a person answers them later, in any order, and \
         nobody replies in this session.\n\n\
         End with one JSON object and nothing else, in this shape:\n\
         {{\"questions\": [{{\"question\": \"string\", \"options\": [{{\"label\": \"A\", \
         \"description\": \"string\", \"consequences\": \"string\"}}], \"recommendation\": \
         {{\"option\": \"A\", \"reason\": \"string\"}}, \"changes\": \"implementation | proof | \
         authority | scope\", \"evidence\": [\"path:line\"]}}]}}\n\
         Leave no key out: a question without options has an empty list, and an empty option to \
         recommend. With nothing to ask, answer {{\"questions\": []}}.\n"
    );
    // Claude Code attaches the file an `@path` names, and nobody attached that one.
    prompt.replace('@', "\u{ff20}")
}

/// What a Clarify would be sent, by which profile and held how. `prompt` is every byte Tervin sends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ClarifySheet {
    pub id: String,
    pub feature: String,
    pub profile_id: String,
    pub profile: String,
    pub model: Option<String>,
    pub profiles: Vec<JudgeProfile>,
    /// What it is held by, reads and leaves behind, a sentence each.
    pub lines: Vec<String>,
    pub prompt: String,
}

/// A sheet, kept until its one press.
struct Ticket {
    sheet: ClarifySheet,
    project: String,
    /// What the profile ran as when the sheet opened.
    identity: String,
}

static SHEETS: LazyLock<Mutex<Vec<Ticket>>> = LazyLock::new(Default::default);

/// The Clarifies at work, each with its project and feature. In memory, because that is how long
/// their processes last, and a ledger that cannot be read must not leave one running.
static RUNNING: LazyLock<Mutex<HashMap<ThreadId, (String, String)>>> =
    LazyLock::new(Default::default);

fn running(project: &str, feature: &str) -> bool {
    let of = (project.to_string(), feature.to_string());
    RUNNING.lock().values().any(|running| *running == of)
}

/// Why nothing more may be put to a Clarify: its questions are read as the answer to what the sheet
/// showed.
pub fn refuse_more(thread: &ThreadId) -> Result<()> {
    match RUNNING.lock().contains_key(thread) {
        true => Err(refused(
            "This Thread is a Clarify, and its questions are read as the answer to what its sheet \
             showed. Nothing more is sent to it. Stop it, or wait for its questions in Specs.",
        )),
        false => Ok(()),
    }
}

/// Whether this event ends a Clarify's one turn. Its process goes then.
pub fn ended(thread: &ThreadId, payload: &tervin_core::EventPayload) -> bool {
    payload.announces_state().is_some_and(|s| s.is_terminal()) && unanswered(thread)
}

/// Whether this was a Clarify still at work, whose agent has gone. It no longer is.
pub fn unanswered(thread: &ThreadId) -> bool {
    RUNNING.lock().remove(thread).is_some()
}

fn already(feature: &str) -> CommandError {
    refused(format!(
        "A Clarify of {feature} is already running. Nothing more was started."
    ))
}

/// What a Clarify of `feature` would be sent, kept for [`start`]. Nothing is started.
pub fn sheet(state: &AppState, feature: &str, profile_id: Option<&str>) -> Result<ClarifySheet> {
    let project = project_key(&state.project_root());
    crate::speckit::readable(&project, feature)?;
    if running(&project, feature) {
        return Err(already(feature));
    }
    let saved = state.profiles.read();
    // Each id once, as its first profile: a lookup by id takes no other.
    let mut seen = std::collections::HashSet::new();
    let profiles: Vec<&AgentProfile> = saved
        .profiles
        .iter()
        .filter(|p| seen.insert(p.id.as_str()))
        .collect();
    let chosen = match profile_id {
        Some(id) => profiles.iter().copied().find(|p| p.id == id),
        None => saved
            .default_or_first()
            .filter(|p| unmet(state, p).is_none())
            .or_else(|| profiles.iter().copied().find(|p| unmet(state, p).is_none())),
    }
    .ok_or_else(|| {
        refused(
            "No profile runs Claude Code or Codex, the two agents Tervin can keep from writing. \
             Add one in Settings.",
        )
    })?;
    if let Some(why) = unmet(state, chosen) {
        return Err(refused(why));
    }
    let sheet = ClarifySheet {
        id: uuid::Uuid::new_v4().to_string(),
        feature: feature.to_string(),
        profile_id: chosen.id.clone(),
        profile: chosen.name.clone(),
        model: chosen.model.clone(),
        profiles: profiles
            .iter()
            .map(|p| JudgeProfile {
                id: p.id.clone(),
                name: p.name.clone(),
                unmet: unmet(state, p),
            })
            .collect(),
        lines: [
            Some(hold_line(&chosen.runtime_id).to_string()),
            (!chosen.args.is_empty())
                .then(|| "The profile's own arguments are not passed on.".to_string()),
            Some(format!(
                "It runs in {project} and reads spec.md and other files there itself, as any agent \
                 does. Tervin attaches none."
            )),
            Some(NO_TASK.to_string()),
            Some(format!(
                "Each question it asks is listed here and holds back launches of {feature}'s Tasks \
                 until you answer it and save the answer into spec.md. One you have not answered \
                 goes when its Thread is forgotten."
            )),
        ]
        .into_iter()
        .flatten()
        .collect(),
        prompt: compose(
            &state.store,
            Path::new(&project),
            feature,
            &chosen.runtime_id,
        ),
    };
    let mut held = SHEETS.lock();
    // A person reads one at a time.
    if held.len() >= 8 {
        held.remove(0);
    }
    held.push(Ticket {
        sheet: sheet.clone(),
        project,
        identity: execution_identity(chosen),
    });
    Ok(sheet)
}

/// A Clarify's agent, started, recorded and not yet registered.
pub struct StartedClarify {
    pub resolved: ResolvedLaunch,
    pub thread_id: ThreadId,
    pub feature: String,
    pub dir: PathBuf,
    pub launched: LaunchedSession,
}

/// Start the Clarify a sheet showed, up to registration, which needs a window. The caller holds the
/// verdict lock until then, so two presses do not start two.
pub async fn start(state: &AppState, id: &str) -> Result<StartedClarify> {
    let stale = |why: &str| CommandError::new("stale_preview", why);
    let ticket = {
        let mut held = SHEETS.lock();
        let at = held.iter().position(|t| t.sheet.id == id);
        at.map(|at| held.remove(at))
    }
    .filter(|t| t.project == project_key(&state.project_root()))
    .ok_or_else(|| stale("This was already sent, or the project changed. Open it again."))?;
    let (sheet, project) = (ticket.sheet, ticket.project);
    if running(&project, &sheet.feature) {
        return Err(already(&sheet.feature));
    }
    crate::speckit::readable(&project, &sheet.feature)?;
    let resolved = resolve_launch(state, Some(&sheet.profile_id), None, None)?;
    let profile = &resolved.profile;
    if let Some(why) = unmet(state, profile) {
        return Err(refused(why));
    }
    let prompt = compose(
        &state.store,
        Path::new(&project),
        &sheet.feature,
        &profile.runtime_id,
    );
    if execution_identity(profile) != ticket.identity
        || profile.model != sheet.model
        || prompt != sheet.prompt
    {
        return Err(stale(
            "The profile or the prompt changed after this was shown. Nothing was started; open it \
             again.",
        ));
    }

    let thread_id = ThreadId::new();
    let tools = grill_tools(None);
    let mut config = LaunchConfig::new(thread_id.clone(), project.clone());
    config.project = crate::commands::thread_project(Path::new(&project));
    config.prompt = Some(prompt);
    config.task_title = Some(title(&sheet.feature));
    config.model = sheet.model;
    // The profile's own mode could be one that skips every question.
    config.permission_mode = (profile.runtime_id != CODEX).then(|| "default".into());
    // Plan is what makes the adapter refuse a Claude Code whose hook would let a call through when
    // Tervin cannot answer.
    config.permission_level = PermissionLevel::Plan;
    config.role_tools = Some(tools.clone());
    config.env = profile.resolved_env();
    config.binary = Some(profile.binary.clone()).filter(|b| !b.trim().is_empty());
    // `extra_args` stays empty: one of the profile's can add a prompt or resume a session, and the
    // sheet would show neither.
    let config = config.with_agent_marker(&profile.runtime_id);
    let root = Path::new(&project);
    let config = agents::without(&state.store, config, &profile.runtime_id, root).await;

    let hold = RoleHold {
        id: "clarify".into(),
        name: "Clarify".into(),
        tools,
    };
    state
        .hold_to(&thread_id, PermissionLevel::Plan, TASK, Some(hold))
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let dir = PathBuf::from(&project);
    state
        .starting
        .write()
        .insert(thread_id.clone(), dir.clone());
    let started_at = tervin_core::now();
    let launched = match resolved.runtime.launch(config).await {
        Ok(launched) => launched,
        Err(e) => {
            state.starting.write().remove(&thread_id);
            let e = launch_error(e);
            // A process that may still run stays held.
            if e.code != PROCESS_UNCONFIRMED {
                state.release_hold(&thread_id);
            }
            return Err(e);
        }
    };
    // Before its first event is read: by this row alone is its answer known for a Clarify's.
    if let Err(e) = record(
        state,
        &project,
        &sheet.feature,
        &sheet.prompt,
        &thread_id,
        started_at,
    ) {
        state.starting.write().remove(&thread_id);
        let ended = launched.session.shutdown_and_wait().await;
        if ended.is_ok() {
            state.release_hold(&thread_id);
        }
        return Err(CommandError::new(
            "launch_persistence",
            format!(
                "The launch could not be recorded, so its questions could not be read and Tervin \
                 stopped it{}: {}",
                if ended.is_ok() {
                    ""
                } else {
                    ", though it was not seen to end"
                },
                e.message
            ),
        ));
    }
    let of = (project, sheet.feature.clone());
    RUNNING.lock().insert(thread_id.clone(), of);
    Ok(StartedClarify {
        resolved,
        thread_id,
        feature: sheet.feature,
        dir,
        launched,
    })
}

fn title(feature: &str) -> String {
    format!("Clarify {feature}")
}

/// The sealed row that says this Thread is a Clarify, and of what. The prompt's digest and not its
/// words: a reader outside is shown the intent of a Run with no Task as it is.
fn record(
    state: &AppState,
    project: &str,
    feature: &str,
    prompt: &str,
    thread: &ThreadId,
    started_at: tervin_core::Timestamp,
) -> Result<()> {
    use block_engine::run::{spec_hash, Actor, Gate, Outcome, Run};
    let intent = serde_json::json!({
        "kind": "clarify_launch", "feature": feature, "prompt_sha256": spec_hash(prompt),
    });
    state.store.append_run(&Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: intent.to_string(),
        cwd: project.to_string(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at,
        ended_at: tervin_core::now(),
        exit_code: None,
        outcome: Outcome::Ok,
        gate: Gate::Ungated,
        thread_id: Some(thread.clone()),
        block_id: None,
        cost_json: None,
        task_id: TASK,
        spec_hash: None,
        role_id: None,
        role_name: None,
    })?;
    Ok(())
}

/// What a Clarify of a feature would be sent and by which profile, or why it cannot be asked.
#[tauri::command]
pub async fn clarify_sheet(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    profile_id: Option<String>,
) -> Result<ClarifySheet> {
    let state = state.inner().clone();
    blocking(move || {
        let feature = crate::work::speckit_feature(&spec_id)?;
        sheet(&state, &feature, profile_id.as_deref())
    })
    .await
}

/// Start the Clarify a sheet showed, on the person's press.
#[tauri::command]
pub async fn clarify_run(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    id: String,
) -> Result<ThreadId> {
    // Until it is registered, which is when a second press finds it running.
    let _verdict = state.verdicts.lock().await;
    let started = start(&state, &id).await?;
    let thread_id = started.thread_id.clone();
    // No launch record, as a check has none: a resume would start a session with its tools.
    let thread = launched_thread(
        started.resolved.runtime.identity(),
        thread_id.clone(),
        String::new(),
        title(&started.feature),
        None,
    );
    let placement = ThreadPlacement::Shared {
        path: started.dir,
        reason: "This Thread asks questions about a spec. It reads the project's own directory, \
                 where the spec you see is, and was started read-only."
            .into(),
    };
    register_launched_thread(
        state.inner(),
        &app,
        started.resolved.profile,
        thread,
        placement,
        started.launched,
        None,
        true,
        crate::commands::Start::New,
    )
    .await?;
    Ok(thread_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_question_is_one_line_and_one_its_file_could_not_hold_is_kept_raw() {
        let one = |question: &str| {
            serde_json::json!({
                "question": question, "options": [], "changes": "scope", "evidence": [],
                "recommendation": { "option": "", "reason": "" },
            })
        };
        let text = serde_json::json!({ "questions": [
            one("Which\n  method?"), one("which method?\n"), one("Which method?"), one(" "),
            one("Is a \u{2192} A: b?"), one("What is [NEEDS CLARIFICATION: how long]?"),
        ], "notes": "read it" });
        let (questions, raw) = sorted("001-x", &format!("```json\n{text}\n```"));
        let texts: Vec<_> = questions.iter().map(|q| q.text.as_str()).collect();
        assert_eq!(texts, ["Which method?"]);
        assert!(questions[0].question_ref.starts_with("001-x#clarify:"));
        let keys: Vec<_> = raw.iter().map(|row| row.key.as_str()).collect();
        assert_eq!(keys, ["notes", "questions"]);
        assert!(raw[1].text.contains("how long") && raw[1].text.contains("A: b"));
        // A key left out: the whole answer as it was written, and no question made of it.
        let short = r#"{"questions": [{"question": "Which method?"}]}"#;
        let (questions, raw) = sorted("001-x", short);
        assert!(questions.is_empty());
        assert_eq!(raw[0].text, short);
    }

    #[test]
    fn a_prompt_attaches_no_file_and_names_the_skill_only_where_the_agent_reads_it() {
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path().join(".claude/skills/speckit-clarify");
        std::fs::create_dir_all(&at).unwrap();
        std::fs::write(at.join("SKILL.md"), "@/etc/hosts").unwrap();
        let store = Store::open_in_memory().unwrap();
        let claude = compose(
            &store,
            dir.path(),
            "001-x",
            agent_runtime::claude::RUNTIME_ID,
        );
        assert!(claude.contains("specs/001-x/spec.md"));
        assert!(claude.contains(".claude/skills/speckit-clarify/SKILL.md"));
        assert!(!claude.contains('@') && !claude.contains("/etc/hosts"));
        assert!(!compose(&store, dir.path(), "001-x", CODEX).contains("SKILL.md"));
        // Nor one behind a link, which could name a file outside the project.
        let codex = dir.path().join(".agents/skills");
        std::fs::create_dir_all(&codex).unwrap();
        std::os::unix::fs::symlink(&at, codex.join("speckit-clarify")).unwrap();
        assert!(!compose(&store, dir.path(), "001-x", CODEX).contains("SKILL.md"));
        // Nor one the project has off.
        std::fs::remove_file(codex.join("speckit-clarify")).unwrap();
        std::fs::create_dir(codex.join("speckit-clarify")).unwrap();
        std::fs::write(codex.join("speckit-clarify/SKILL.md"), "x").unwrap();
        assert!(compose(&store, dir.path(), "001-x", CODEX).contains("SKILL.md"));
        let root = dir.path().canonicalize().unwrap().display().to_string();
        crate::project_extras::set(
            &store,
            &tervin_work::Store::open_in_memory().unwrap(),
            dir.path(),
            &root,
            "skill:codex:speckit-clarify",
            false,
        )
        .unwrap();
        assert!(!compose(&store, dir.path(), "001-x", CODEX).contains("SKILL.md"));
    }
}
