//! `tervin agent`: a Codex Thread started, listed and stopped with Tervin closed (#1034).
//!
//! `start` is the composer's own launch ([`crate::commands::launch_thread`]) told to nobody, then
//! the hand-over a quit makes ([`crate::holds::quit`]). What is started is a kept agent like any
//! other: the same holder, the same record, and Tervin takes it back when it opens. So it is
//! offered for what a holder can keep, and refused for the rest before anything runs.
//!
//! Nobody is there to ask. The request is put to Tervin Rules as `launch-task` is, and only a rule
//! the person wrote starts anything.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::hold::{self, Now};
use agent_runtime::AgentProfile;
use block_engine::Store;
use rules_engine::{ActionContext, ActionKind, ControlEffect, Decision, Subject};
use tervin_core::{CapabilityLevel, ThreadId};

use crate::cli;
use crate::commands::{launch_thread, resolve_launch, ThreadStartRequest};
use crate::holds;
use crate::state::AppState;

/// Who the audit names, and the rules are asked for.
const TOOL: &str = "tervin agent start";

/// What a rule's `request:` says, before the profile's id.
pub const REQUEST: &str = "start-agent";

const ORIGIN: &str = "origin: a command line, with Tervin closed; Tervin does not know which \
                      program ran it";

/// How long the hand-over may take. A quit gives five seconds because a person waits for a window
/// to go; here only a prompt waits, and running out of it ends the agent.
const LETS_GO: Duration = Duration::from_secs(20);

pub struct Asked {
    pub profile: String,
    /// Where the agent is to work, as the person named it or where the command was run.
    pub dir: PathBuf,
    pub prompt: String,
}

#[derive(Debug)]
pub struct Started {
    pub thread: ThreadId,
    pub worktree: Option<PathBuf>,
    pub notices: Vec<String>,
}

pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != cli::WORD_AGENT {
        return None;
    }
    let usage = |problem: &str| {
        if !problem.is_empty() {
            eprintln!("tervin agent: {problem}");
        }
        eprint!("{}", cli::word_usage(&cli::AGENT));
        cli::EXIT_USAGE
    };
    let words: Vec<&str> = rest.iter().map(String::as_str).collect();
    Some(match words.as_slice() {
        [cli::VERB_AGENT_LIST] => done(list()),
        [cli::VERB_AGENT_STOP] => usage("there is no Thread to stop: name its id."),
        [cli::VERB_AGENT_STOP, thread] => done(stop(thread)),
        [cli::VERB_AGENT_START, rest @ ..] => match asked(rest) {
            Ok(asked) => done(start_here(&asked)),
            Err(problem) => usage(&problem),
        },
        _ => usage(""),
    })
}

fn done(what: Result<(), String>) -> i32 {
    match what {
        Ok(()) => cli::EXIT_OK,
        Err(why) => {
            eprintln!("tervin agent: {why}");
            cli::EXIT_FAILED
        }
    }
}

fn asked(rest: &[&str]) -> Result<Asked, String> {
    let (mut profile, mut dir, mut words) = (None, None, Vec::new());
    let mut it = rest.iter();
    while let Some(&word) = it.next() {
        let slot = match word {
            cli::PROFILE_FLAG => &mut profile,
            cli::IN_FLAG => &mut dir,
            _ => {
                words.push(word);
                continue;
            }
        };
        *slot = Some(*it.next().ok_or_else(|| format!("{word} needs a value."))?);
    }
    let prompt = match words.as_slice() {
        [prompt] if !prompt.trim().is_empty() => *prompt,
        [] | [_] => return Err("there is no prompt to start the agent with.".into()),
        _ => return Err("the prompt is one argument; quote it.".into()),
    };
    // A mistyped flag would otherwise be sent to the agent.
    if prompt.starts_with('-') {
        return Err("a prompt cannot begin with '-'.".into());
    }
    let profile = profile.ok_or_else(|| {
        format!(
            "{} is needed: the id of a profile in agents.toml.",
            cli::PROFILE_FLAG
        )
    })?;
    Ok(Asked {
        profile: profile.into(),
        dir: dir.map_or_else(|| PathBuf::from("."), PathBuf::from),
        prompt: prompt.into(),
    })
}

fn start_here(asked: &Asked) -> Result<(), String> {
    // Until this process ends: a Tervin opening meanwhile waits for it before it looks for agents.
    let _closed = holds::closed()?;
    let (state, dir) = open(&asked.dir)?;
    let started = tauri::async_runtime::block_on(start(&state, asked, &dir))?;
    println!("{}", started.thread);
    for notice in &started.notices {
        eprintln!("tervin agent: {notice}");
    }
    if let Some(worktree) = &started.worktree {
        eprintln!("It works in {}.", worktree.display());
    }
    eprintln!(
        "It goes on with Tervin closed. What it asks waits, unanswered, until you open Tervin. \
         If nobody does, it is ended after {} hours, busy or not, and a restart of this Mac ends \
         it sooner. `tervin agent list` shows it and `tervin agent stop {}` ends it.",
        hold::UNATTENDED.as_secs() / 3600,
        started.thread,
    );
    Ok(())
}

/// The state one launch at `dir` needs, and `dir` resolved.
pub fn open(dir: &Path) -> Result<(Arc<AppState>, PathBuf), String> {
    let dir = (dir.canonicalize()).map_err(|e| format!("{}: {e}", dir.display()))?;
    let root = git_service::GitService::new()
        .repo_root(&dir)
        .and_then(|root| root.canonicalize().ok())
        .ok_or_else(|| {
            format!(
                "{} is not in a Git repository. An agent started with Tervin closed works in a \
                 worktree of its own, so it needs one. Nothing was started.",
                dir.display()
            )
        })?;
    let state = AppState::for_one_launch(root.clone())
        .map_err(|e| format!("{e:#} Nothing was started."))?;
    // A project can be a folder of its repository, with rules approved for it alone.
    for project in dir.ancestors().take_while(|at| *at != root) {
        crate::project_rules::reload(&state, project);
    }
    Ok((state, dir))
}

/// Start the agent, let go of it, and say which Thread it is: `Ok` only for one that goes on.
pub async fn start(state: &Arc<AppState>, asked: &Asked, dir: &Path) -> Result<Started, String> {
    let nothing = |why: String| format!("{why} Nothing was started.");
    let profile = state.profile(Some(&asked.profile)).ok_or_else(|| {
        nothing(format!(
            "There is no profile `{}` in agents.toml.",
            asked.profile
        ))
    })?;
    // First, because what `resolve_launch` asks for would not make one of these run here.
    let runtime = state.agents.read().get(&profile.runtime_id);
    if let Some(runtime) = runtime {
        can_go_on(&profile, runtime.capabilities().hold).map_err(nothing)?;
    }
    let resolved =
        resolve_launch(state, Some(&asked.profile), None, None).map_err(|e| nothing(e.message))?;

    let place = dir.display().to_string();
    let action = format!("{REQUEST} {}", resolved.profile.id);
    let mut ctx = ActionContext::external(TOOL, &place);
    ctx.ground = state.ground_at(&place);
    let audit = |verdict: &str, why: &str| {
        crate::ctl::audit_rows(
            &state.store,
            &ctx.actor,
            &action,
            verdict,
            why,
            Some(ORIGIN),
        )
    };
    let refuse = |recorded: &str, said: String| match audit("denied", recorded) {
        Some(_) => said,
        None => format!("{said} This refusal could not be written to the audit log."),
    };
    let reason = may(state, &action, &ctx).map_err(|why| refuse(&why, nothing(why.clone())))?;
    // Recorded before it is done, and not done unrecorded (#587).
    if audit("allowed", &reason).is_none() {
        return Err(nothing(crate::recorder::NOT_RECORDED.into()));
    }

    let request = ThreadStartRequest {
        profile_id: Some(asked.profile.clone()),
        cwd: Some(place),
        prompt: asked.prompt.clone(),
        attachments: Vec::new(),
        model: None,
        effort: None,
        permission_mode: None,
        task_title: None,
        resume_id: None,
        share_worktree: false,
        trigger_match: None,
        read_only: false,
        fork_of: None,
        // What `holds::wanted` keeps. A secret by a local address, the other thing it opens, was
        // refused by `resolve_launch`.
        by_hand: true,
    };
    let launched = launch_thread(
        state,
        &crate::window::Nobody,
        resolved,
        request,
        Some(asked.prompt.clone()),
        false,
    )
    .await;
    // Of a launch that failed late too: what is held and not on record is ended here.
    let held = state.held.threads();
    let left = holds::quit(state, LETS_GO).await;
    let recorded = state.close_recorder(crate::recorder::QUIT_WAIT);
    let launched = launched.map_err(|e| match e.code.as_str() {
        // None of these three is recorded as refused, because the agent ran.
        crate::work::PROCESS_UNCONFIRMED => format!(
            "{} It may still be running, and `tervin agent list` may not show it: look for \
             `codex app-server` in Activity Monitor.",
            e.message
        ),
        "launch_persistence" => {
            let ended = held.first().map(holds::not_left).unwrap_or_default();
            format!("{} {ended}", e.message)
        }
        crate::commands::FIRST_PROMPT => format!(
            "The agent was started, was sent your prompt and was ended, because: {} It may have \
             done some of the work.",
            e.message
        ),
        // The message can quote what the agent's program said, so the log has the code alone.
        code => refuse(
            &format!("Tervin Rules allowed it, but the agent was not started ({code})."),
            format!(
                "Tervin Rules allowed it, but the agent was not started: {}",
                e.message
            ),
        ),
    })?;
    let thread = ThreadId::from_external(launched.thread_id);
    if left == 0 {
        return Err(holds::not_left(&thread));
    }
    holds::goes_on(&thread).await?;
    let mut notices = launched.attachment_notices;
    if !recorded {
        notices.push("Not every permission decision made meanwhile was recorded.".into());
    }
    Ok(Started {
        thread,
        worktree: launched.placement.worktree().map(|w| w.path.clone()),
        notices,
    })
}

/// Whether what `profile` starts can be left running with no window, or why not and what to do.
fn can_go_on(profile: &AgentProfile, level: CapabilityLevel) -> Result<(), String> {
    let name = &profile.name;
    if profile.runtime_id == agent_runtime::claude::RUNTIME_ID {
        return Err(format!(
            "`{name}` runs Claude Code, and Tervin lets one go on only after it has asked Tervin \
             about a tool call, which shows that its next one would wait. Open Tervin and start \
             it there."
        ));
    }
    if !level.is_usable() {
        return Err(format!(
            "`{name}` cannot run with Tervin closed: {} Open Tervin and start it there.",
            level.note().unwrap_or_default()
        ));
    }
    if !profile.keep_on_quit {
        return Err(format!(
            "`{name}` is not to run with Tervin closed. Turn on \"Keep running when Tervin \
             closes\" for it in Settings, Agent tools, and read what that means there, or open \
             Tervin and start it."
        ));
    }
    Ok(())
}

/// The reason of the person's rule that allows `action`, or why it is refused: a rule's no, or
/// that there is nobody to ask.
fn may(state: &AppState, action: &str, ctx: &ActionContext) -> Result<String, String> {
    holds::rules_now(state, Some(&ctx.ground))
        .map_err(|why| format!("The rules it would be held to could not be read: {why}"))?;
    let subject = Subject::Control {
        kind: REQUEST,
        effect: ControlEffect::Starts,
    };
    let decided = state
        .rules
        .preview_subject(action, ActionKind::ToolCall, &subject, ctx);
    match decided.decision {
        Decision::Allow {
            reason,
            matched_rule: Some(_),
        } => Ok(reason),
        Decision::Deny { reason, .. } => Err(reason),
        _ => Err(format!(
            "With Tervin closed there is nobody to ask, so only a rule you wrote starts an agent: \
             `match: control` with `request: {action}` and `effect: allow` in this project's \
             .tervin/policy.yaml, approved in Settings."
        )),
    }
}

// ------------------------------------------------------------------ list and stop

/// Each agent kept running, with or without a Tervin open.
fn list() -> Result<(), String> {
    let records = holds::records()?;
    if records.is_empty() {
        println!("No agent is kept running.");
        return Ok(());
    }
    // Only for the titles, so a database that cannot be read costs those and nothing else.
    let store = Store::open_current(&tervin_core::paths::workspace_db()).ok();
    for (id, record) in records {
        println!("{id}");
        let title = (store.as_ref())
            .and_then(|store| store.get_thread(&id).ok().flatten())
            .map(|thread| crate::ctl::clean(&thread.task_title));
        if let Some(title) = title {
            println!("  title      {title}");
        }
        let record = match record {
            Ok(record) => record,
            Err(why) => {
                println!("  state      unknown: its record could not be read ({why})");
                continue;
            }
        };
        println!("  profile    {}", crate::ctl::clean(&record.profile_id));
        println!("  worktree   {}", record.worktree.display());
        println!("  process    {}", record.agent.pid);
        println!(
            "  state      {}",
            tauri::async_runtime::block_on(standing(&record))
        );
    }
    println!("Whether one waits for an answer is seen when Tervin is opened, not here.");
    Ok(())
}

async fn standing(record: &holds::Record) -> String {
    let at = record.holder.now();
    if let Now::Unknown(why) = at {
        return format!("unknown: {why}.");
    }
    if let Now::Running = at {
        if let Some(why) = record.elsewhere() {
            return why;
        }
        return match hold::look(&record.hold()).await {
            Ok((_, welcome)) => match (welcome.ended, welcome.owned_by) {
                (Some(_), _) => "ended. Open Tervin to read what it did.".into(),
                (None, Some(owner)) => {
                    format!("running, in the Tervin of process {owner}")
                }
                (None, None) => "running with no Tervin".into(),
            },
            Err(why) => format!("unknown: {why}"),
        };
    }
    record.without_a_holder()
}

fn stop(thread: &str) -> Result<(), String> {
    println!(
        "{}",
        tauri::async_runtime::block_on(holds::stop_closed(thread))?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_prompt_is_one_argument_and_a_mistyped_flag_is_not_sent_to_the_agent() {
        let refused = |words: &[&str]| asked(words).err().unwrap();
        assert!(refused(&["--profile", "p"]).contains("no prompt"));
        assert!(refused(&["--profile", "p", " "]).contains("no prompt"));
        assert!(refused(&["--profile", "p", "fix", "it"]).contains("one argument"));
        assert!(refused(&["--profile", "p", "--share"]).contains("begin with"));
        assert!(refused(&["fix it"]).contains("--profile"));
        assert!(refused(&["fix it", "--profile"]).contains("needs a value"));
        let good = asked(&["--profile", "p", "--in", "/x", "fix it"])
            .ok()
            .unwrap();
        assert_eq!(
            (good.profile.as_str(), good.prompt.as_str()),
            ("p", "fix it")
        );
        assert_eq!(good.dir, Path::new("/x"));
    }
}
