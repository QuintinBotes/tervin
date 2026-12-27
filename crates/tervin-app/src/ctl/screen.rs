//! `read-screen` (spec 040 T028): a pane's screen, served only when the person attaches that
//! pane, once each time, by the owner's decision of 2026-12-10.
//!
//! The person attaches from the pane's own menu, and the window hands the screen it is drawing
//! to [`crate::commands::attach_screen`], which keeps it here. The next `read-screen` of that
//! pane takes it, whatever the answer, so one attach is one read. What is kept is what the
//! person saw when they attached, never the scrollback above it, and it is not kept past
//! [`ATTACH_LASTS`]: an attach nobody read is not a standing grant.
//!
//! `wait-text` spends the same attach ([`super::screen_wait`]), and the person can take one back.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use rules_engine::{ActionContext, ActionKind, ApprovalOutcome, ControlEffect, Decision, Subject};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::screen_wait::{End, Watches};
use super::{audit, audit_pair, error, CtlDeps, SECURE_INPUT_REFUSAL};

/// How long an attach waits for its read.
pub const ATTACH_LASTS: Duration = Duration::from_secs(5 * 60);

/// Most lines and characters one attach may carry: a screen is a few thousand cells, and the
/// bound keeps a confused window from parking megabytes in the host.
pub const MOST_LINES: usize = 1_000;
pub const MOST_CHARS: usize = 256 * 1024;

/// A screen as the window drew it: the active buffer's rows, a wrapped row joined to the one it
/// continues, wide characters once, trailing blanks trimmed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Screen {
    pub lines: Vec<String>,
    pub cols: u16,
    pub rows: u16,
    /// The alternate screen, which a full-screen program draws on.
    pub alternate: bool,
}

struct Attached {
    screen: Screen,
    at: Instant,
    at_wall: tervin_core::Timestamp,
}

/// The attaches waiting for their read, one per pane.
#[derive(Default)]
pub struct Screens {
    waiting: Mutex<HashMap<String, Attached>>,
    /// The `wait-text` requests looking at a pane now.
    pub watches: Watches,
}

impl Screens {
    /// Keep `screen` for the next read of `pane_id`, in place of any earlier attach.
    pub fn attach(&self, pane_id: &str, screen: Screen) {
        let mut waiting = self.waiting.lock();
        waiting.retain(|_, a| a.at.elapsed() < ATTACH_LASTS);
        waiting.insert(
            pane_id.to_string(),
            Attached {
                screen,
                at: Instant::now(),
                at_wall: tervin_core::now(),
            },
        );
    }

    /// Take the attach for `pane_id`, if one is still waiting.
    fn take(&self, pane_id: &str) -> Option<Attached> {
        let mut waiting = self.waiting.lock();
        let taken = waiting.remove(pane_id);
        // shortcut: an expired attach is dropped at the next attach or read, not on a timer;
        // it is never served, and only this process holds it.
        waiting.retain(|_, a| a.at.elapsed() < ATTACH_LASTS);
        taken.filter(|a| a.at.elapsed() < ATTACH_LASTS)
    }

    /// Spend the attach on a wait, which looks at later screens and never at the one attached:
    /// when it was given is all it needs.
    pub(super) fn take_attach(&self, pane_id: &str) -> Option<Instant> {
        self.take(pane_id).map(|attached| attached.at)
    }

    /// The person taking the screen back: the attach waiting to be used, and the wait using one.
    /// False when there was neither.
    pub fn take_back(&self, pane_id: &str) -> bool {
        let attached = self.take(pane_id).is_some();
        self.watches.end(pane_id, End::Withdrawn) || attached
    }

    /// The pane's program has ended, or the pane has: a wait on it is over. The window can start
    /// another shell where this one was, which nobody attached.
    pub fn pane_gone(&self, pane_id: &str) {
        self.watches.end(pane_id, End::PaneClosed);
    }

    /// External control going off: nothing given while it was on outlives it.
    pub fn take_all_back(&self) {
        self.waiting.lock().clear();
        self.watches.end_all();
    }
}

/// Why the window may not attach `screen`, or `None` when it may.
pub fn unfit(screen: &Screen) -> Option<String> {
    let chars: usize = screen.lines.iter().map(|l| l.chars().count()).sum();
    (screen.lines.len() > MOST_LINES || chars > MOST_CHARS).then(|| {
        format!(
            "A screen is at most {MOST_LINES} lines and {MOST_CHARS} characters, so this one \
             was not attached."
        )
    })
}

/// What a read of a pane nobody attached is told: how the person does it.
pub const NOT_ATTACHED: &str = "The person has not attached this pane's screen, so nothing was \
     read. Ask them to right-click the pane and choose \"Let an agent read or watch this screen \
     once\" in its menu, then ask within five minutes. Each attach serves one read-screen or one \
     wait-text.";

/// `read-screen`: the attached screen of `pane_id`, rated and audited as itself.
pub(super) fn read(deps: &CtlDeps, pane_id: &str, tool: &str) -> Value {
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return error(format!("No pane {pane_id} in this window."));
    };
    let action = crate::cli::VERB_READ_SCREEN;
    // Placed as every other verb is, so it meets the project's file as it is now (#938).
    let ctx = super::submit_context(deps, tool, &pane.cwd, &pane.host);
    // Spent whatever the answer: one attach is one request.
    let attached = deps.screens.take(pane_id);
    let refuse = |why: &str| {
        audit(
            deps,
            &ctx.actor,
            action,
            "denied",
            &format!("{why} At pane {pane_id}."),
        );
        error(why)
    };
    if (deps.secure_input)(pane_id) {
        return refuse(SECURE_INPUT_REFUSAL);
    }
    let Some(attached) = attached else {
        return refuse(NOT_ATTACHED);
    };
    match judge(deps, &ctx, action) {
        Ok(reason) => {
            let at = format!("{} At pane {pane_id}.", reason.trim_end());
            if audit_pair(deps, &ctx.actor, action, "allowed", &at).is_none() {
                return error(crate::recorder::NOT_RECORDED);
            }
            json!({
                "ok": true,
                "pane_id": pane_id,
                "screen": crate::disclosure::screen_row(
                    &attached.screen,
                    attached.at_wall,
                ),
            })
        }
        Err(why) => refuse(&why),
    }
}

/// What Tervin Rules answer a look at an attached screen: the reason it is allowed, or why not.
pub(super) fn judge(
    deps: &CtlDeps,
    ctx: &ActionContext,
    action: &'static str,
) -> Result<String, String> {
    let subject = Subject::Control {
        kind: action,
        effect: ControlEffect::Reads,
    };
    match deps.rules.evaluate_waiting(
        action,
        ActionKind::ToolCall,
        Some(&subject),
        ctx,
        tervin_core::Answering::Policy,
        |_| {},
    ) {
        Decision::Allow { reason, .. } => Ok(reason),
        Decision::Deny { reason, .. } => Err(reason),
        // The attach is the person's yes to a read, and the only one: a rule that asks is not
        // put to them a second time, and its request leaves the pending set unanswered.
        Decision::RequireApproval { request } => {
            let why = format!(
                "Tervin Rules hold {action} for the person, and a screen is looked at only on \
                 their attach, not on an approval. Nothing was read."
            );
            let _ = deps.rules.resolve(
                &request.id,
                ApprovalOutcome::Deny {
                    reason: Some(why.clone()),
                },
            );
            Err(why)
        }
    }
}
