//! What the host does for an agent team (#1027): the verb `agent-team`, which Tervin's stand-in for
//! `tmux` ([`super::stand_in`]) sends for the calls Claude Code makes to open its team's members.
//!
//! No power of its own. A split is `split-pane`, a close `close-pane` and a title `rename-pane`, each
//! through the function that verb runs, so each meets the same rules, audit and limits. A start is
//! the submit `send-text --submit` makes, and stricter: the person approves each one in the window,
//! whatever a rule or an earlier grant allows, because the line starts an agent that takes its lead's
//! permission mode.
//!
//! The caller is the pane its process was traced to, as it is for `split-pane`, and it reaches only
//! the panes it made here. A member, whose own pane counts for its lead, reaches none.

use std::time::{Duration, Instant};

use block_engine::Store;
use rules_engine::ControlEffect;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tervin_core::{Answering, CapabilityLevel};

use super::acting::{acted, window, Act};
use super::{error, refused_unread, CtlDeps, WindowAct};

/// The row [`crate::commands::agent_teams_set`] alone writes.
pub const KEY: &str = "agent_teams.tmux";

const VERB: &str = crate::cli::VERB_AGENT_TEAM;

/// Who the rules, the audit and the approval name. Fixed here and never read from the request.
pub const TOOL: &str = "agent team";

/// How long `opened` waits for the window to start the pane's shell, and `start` for its first
/// prompt. A login shell with a heavy startup file is seconds on a busy Mac; the client adds this
/// much to how long it waits for the answer.
pub(super) const PATIENCE: Duration = Duration::from_secs(10);

/// How long a close waits for a member that is ending: the lead asks as soon as the member has
/// agreed to end, which is before its process has gone.
const ENDING: Duration = Duration::from_secs(4);

const STEP: Duration = Duration::from_millis(50);

/// What the approval adds to the sentence saying where the line runs.
const STARTS: &str =
    " This line starts a member of an agent team, which then works there by itself.";

/// Read failures answer off, as they do for external control.
pub fn is_enabled(store: &Store) -> bool {
    store.kv_get(KEY).ok().flatten().as_deref() == Some("on")
}

/// The switch, and what can honestly be said of it.
#[derive(Debug, Clone, Serialize)]
pub struct TeamsStatus {
    pub enabled: bool,
    pub level: CapabilityLevel,
}

pub fn status(store: &Store) -> TeamsStatus {
    TeamsStatus {
        enabled: is_enabled(store),
        level: CapabilityLevel::partial(
            "Tested with a program that makes the calls Claude Code is known to make. No real \
             team has been seen opening its members here.",
        ),
    }
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case", deny_unknown_fields)]
enum Op {
    /// A pane beside the caller's, or beside one it made.
    Split {
        beside: Option<u32>,
        down: bool,
        cwd: String,
    },
    /// The number of the pane a split's `token` was handed for, once its shell has started.
    Opened {
        token: String,
    },
    Start {
        pane: u32,
        command: String,
    },
    Close {
        pane: u32,
    },
    Title {
        pane: u32,
        title: String,
    },
    List,
}

pub(super) fn answer(deps: &CtlDeps, mut fields: Map<String, Value>) -> Value {
    // So a start waiting for the person ends with this switch as well as with external control's.
    let deps = &CtlDeps {
        team: true,
        ..deps.clone()
    };
    // The client's own, for how long it waits.
    fields.remove("timeout_s");
    let refuse = |why: String| refused_unread(deps, TOOL, VERB, why);
    if !is_enabled(&deps.store) {
        return refuse(
            "Opening agent teams as splits is off. The person turns it on in Settings, Bridge."
                .to_string(),
        );
    }
    let op = match serde_json::from_value::<Op>(Value::Object(fields)) {
        Ok(op) => op,
        Err(e) => {
            return refuse(format!(
                "`{VERB}` could not be read: {e}. Nothing was done."
            ))
        }
    };
    let Some(caller) = deps.caller_pane.clone() else {
        return refuse(format!(
            "`{VERB}` is answered only to a program in one of Tervin's panes, and Tervin could \
             not trace this one to a pane it started. Nothing was done."
        ));
    };
    let mine = |number: u32| {
        deps.splits.member(&caller, number).ok_or_else(|| {
            refuse(format!(
                "can't find pane: %{number}. A team reaches only the panes it opened itself. \
                 Nothing was done."
            ))
        })
    };
    match op {
        Op::Split { beside, down, cwd } => {
            let beside = match beside.map(mine).transpose() {
                Ok(pane) => pane.unwrap_or(caller),
                Err(refused) => return refused,
            };
            split(deps, &beside, down, &cwd)
        }
        Op::Opened { token } => {
            let until = Instant::now() + PATIENCE;
            loop {
                if let Some(number) = deps.splits.member_opened(&caller, &token) {
                    return json!({ "ok": true, "pane": number });
                }
                if Instant::now() >= until || deps.off().is_some() {
                    return error("The window opened no pane for it.");
                }
                std::thread::sleep(STEP);
            }
        }
        Op::Start { pane, command } => match mine(pane) {
            Ok(id) => start(deps, &caller, pane, &id, &command),
            Err(refused) => refused,
        },
        Op::Close { pane } => match mine(pane) {
            Ok(id) => {
                let until = Instant::now() + ENDING;
                while (deps.occupied)(&id).is_some() && Instant::now() < until {
                    std::thread::sleep(STEP);
                }
                window(deps, &id, WindowAct::ClosePane { ending: false }, TOOL)
            }
            Err(refused) => refused,
        },
        Op::Title { pane, title } => match mine(pane) {
            Ok(id) => window(deps, &id, WindowAct::RenamePane(super::clean(&title)), TOOL),
            Err(refused) => refused,
        },
        Op::List => {
            let open = super::splits::open_panes(deps);
            json!({ "ok": true, "panes": deps.splits.members(&caller, &open) })
        }
    }
}

/// `split-pane`, with a token the caller learns its pane's number by. Read back with `opened`
/// rather than waited for here, because a rule can put the split itself to the person.
fn split(deps: &CtlDeps, beside: &str, down: bool, cwd: &str) -> Value {
    let verb = crate::cli::VERB_SPLIT_PANE;
    let direction = if down { "down" } else { "right" };
    let folder = match super::open_folder(deps, cwd, "pane") {
        Ok(folder) => folder,
        Err(why) => {
            let asked = format!("{verb} {direction} {}", super::clean(cwd));
            return refused_unread(deps, TOOL, &asked, why);
        }
    };
    let action = format!("{verb} {direction} {}", folder.display());
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == beside) else {
        let why = format!("Pane {beside} is no longer open.");
        return refused_unread(deps, TOOL, &action, why);
    };
    // In tmux's words first, which are what Claude Code tells a full window by.
    let open = || super::splits::open_panes(deps);
    if let Some(why) = deps.splits.full(beside, open) {
        return refused_unread(deps, TOOL, &action, format!("no space for new pane: {why}"));
    }
    let token = tervin_core::PaneId::new().to_string();
    let act = Act::Window {
        act: WindowAct::SplitPane {
            down,
            cwd: folder,
            token: token.clone(),
        },
        rated_idle: false,
    };
    let said = format!("Handed a pane {direction} of pane {beside} to the window.");
    let mut reply = acted(deps, TOOL, &pane, &action, ControlEffect::Opens, act, &said);
    if reply["ok"] == true {
        reply["token"] = json!(token);
    }
    reply
}

/// Run a member's command in the pane opened for it, once the person approves it.
fn start(deps: &CtlDeps, caller: &str, number: u32, pane_id: &str, command: &str) -> Value {
    // Taken before the wait, so two starts of one pane cannot both reach its prompt.
    if !deps.splits.claim_start(caller, number) {
        return refused_unread(
            deps,
            TOOL,
            command,
            format!("Pane %{number} was started already, and is started once. Nothing was sent."),
        );
    }
    // The shell was started a moment ago. One that never says it is at a prompt is refused by the
    // submit, in its own words.
    let until = Instant::now() + PATIENCE;
    let waiting = || {
        (deps.panes)()
            .iter()
            .any(|p| p.id == pane_id && p.unplaced.is_some())
    };
    while waiting() && Instant::now() < until {
        std::thread::sleep(STEP);
    }
    if let Some(why) = deps.off() {
        deps.splits.release_start(caller, number);
        return refused_unread(deps, TOOL, command, format!("{why}. Nothing was sent."));
    }
    let reply = super::submit_as(deps, pane_id, command, TOOL, Answering::HumanOnce, STARTS);
    // `submitted: null` is a line that may have run, and is not sent a second time.
    if reply["ok"] != true && reply.get("submitted") != Some(&Value::Null) {
        deps.splits.release_start(caller, number);
    }
    reply
}
