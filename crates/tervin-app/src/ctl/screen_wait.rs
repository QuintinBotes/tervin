//! `wait-text` (#986): wait until a pattern is on a pane's screen, and say only whether it was.
//!
//! It spends the same attach `read-screen` does ([`super::screen`]), so one attach is one read or
//! one wait. The screen the person attached was still; the text waited for is on a later one. So
//! the window sends the pane's screen as it changes while a wait runs, and one yes or no about
//! those later screens is all that leaves this module: never a line, a match or a position.
//!
//! A wait ends with the attach. It never outlasts [`ATTACH_LASTS`], and it ends at once when the
//! person takes the screen back, the pane starts to read a password, the pane goes, or external
//! control is switched off.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::{Condvar, Mutex};
use regex::{Regex, RegexBuilder};
use serde_json::{json, Value};

use super::ask::News;
use super::screen::{judge, Screen, ATTACH_LASTS, NOT_ATTACHED};
use super::{audit, audit_pair, error, CtlDeps, DEFAULT_WAIT_S, SECURE_INPUT_REFUSAL};

/// The longest pattern, in characters. A prompt, an error or a summary line is well inside it.
pub const MOST_PATTERN: usize = 256;

/// The largest compiled pattern, in bytes. `regex` never backtracks, so a match costs at most the
/// screen times this; without it `(\w{99}){99}` is 256 characters or less and tens of megabytes.
/// Room for a dozen Unicode classes, which is more than a line of text needs.
const MOST_COMPILED: usize = 256 * 1024;

/// How long the window has to send the pane's screen once a wait begins. It answers in one turn
/// of its loop; a window that does not has no terminal drawing this pane.
const FIRST_SCREEN: Duration = Duration::from_secs(5);

/// How often a wait looks at what sends it no word: the pane's echo and whether the pane is there.
const LOOK_AGAIN: Duration = Duration::from_millis(250);

/// Why a wait ended without a match.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    TimedOut,
    Withdrawn,
    SecureInput,
    PaneClosed,
    NoScreen,
}

impl End {
    /// The word an answer carries, which a script branches on.
    fn word(self) -> &'static str {
        match self {
            Self::TimedOut => "timed_out",
            Self::Withdrawn => "withdrawn",
            Self::SecureInput => "secure_input",
            Self::PaneClosed => "pane_closed",
            Self::NoScreen => "no_screen",
        }
    }

    fn sentence(self) -> &'static str {
        match self {
            Self::TimedOut => "The text was not on the screen before the wait ran out.",
            Self::Withdrawn => "The person took the screen back, or turned external control off.",
            Self::SecureInput => SECURE_INPUT_REFUSAL,
            Self::PaneClosed => "The pane is no longer in this window.",
            Self::NoScreen => {
                "Tervin's window sent no screen for this pane, so nothing was looked at."
            }
        }
    }
}

#[derive(Default)]
struct Seen {
    /// The newest screen not looked at yet.
    screen: Option<Screen>,
    ended: Option<End>,
}

#[derive(Default)]
struct Watch {
    seen: Mutex<Seen>,
    changed: Condvar,
}

impl Watch {
    fn end(&self, why: End) {
        self.seen.lock().ended.get_or_insert(why);
        self.changed.notify_all();
    }
}

/// The waits running, one per pane.
#[derive(Default)]
pub struct Watches {
    running: Mutex<HashMap<String, Arc<Watch>>>,
}

impl Watches {
    /// Whether a wait is looking at this pane's screen.
    pub fn watching(&self, pane_id: &str) -> bool {
        self.running.lock().contains_key(pane_id)
    }

    /// The window sending the pane's screen as it is now. False when no wait is looking, which
    /// tells the window to send no more.
    pub fn show(&self, pane_id: &str, screen: Screen) -> bool {
        let Some(watch) = self.running.lock().get(pane_id).cloned() else {
            return false;
        };
        watch.seen.lock().screen = Some(screen);
        watch.changed.notify_all();
        true
    }

    /// End the wait on this pane, if one is running.
    pub fn end(&self, pane_id: &str, why: End) -> bool {
        let watch = self.running.lock().get(pane_id).cloned();
        if let Some(watch) = &watch {
            watch.end(why);
        }
        watch.is_some()
    }

    pub fn end_all(&self) {
        for watch in self.running.lock().values() {
            watch.end(End::Withdrawn);
        }
    }

    /// Begin a wait on this pane, or `None` where one is running already.
    fn begin(&self, pane_id: &str) -> Option<Arc<Watch>> {
        let mut running = self.running.lock();
        if running.contains_key(pane_id) {
            return None;
        }
        let watch = Arc::new(Watch::default());
        running.insert(pane_id.to_string(), Arc::clone(&watch));
        Some(watch)
    }
}

/// Takes the wait off the table and tells the window to stop, however the wait ends.
struct Running<'a> {
    deps: &'a CtlDeps,
    pane_id: &'a str,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.deps
            .screens
            .watches
            .running
            .lock()
            .remove(self.pane_id);
        (self.deps.notify)(News::Watching {
            pane_id: self.pane_id,
            watching: false,
        });
    }
}

/// The pattern, or why it is not one this will look for.
fn compiled(pattern: &str) -> Result<Regex, String> {
    if pattern.is_empty() || pattern.chars().count() > MOST_PATTERN {
        return Err(format!(
            "A pattern is 1 to {MOST_PATTERN} characters, so nothing was waited for."
        ));
    }
    RegexBuilder::new(pattern)
        .size_limit(MOST_COMPILED)
        .build()
        .map_err(|e| match e {
            regex::Error::CompiledTooBig(_) => "The pattern repeats too much to be looked for \
                 on every screen, so nothing was waited for. Use fewer or smaller counts."
                .to_string(),
            e => format!("The pattern is not a regular expression Tervin reads: {e}"),
        })
}

/// `wait-text`: whether `pattern` came on the pane's screen before the wait ended.
pub(super) fn wait(
    deps: &CtlDeps,
    pane_id: &str,
    pattern: &str,
    timeout_s: Option<u64>,
    tool: &str,
) -> Value {
    let action = crate::cli::VERB_WAIT_TEXT;
    let timeout_s = timeout_s.unwrap_or(DEFAULT_WAIT_S);
    // The three below spend no attach: they are the caller's mistake or Tervin's own limit.
    if timeout_s > ATTACH_LASTS.as_secs() {
        return error(format!(
            "`{action}` waits at most {} seconds, which is as long as an attach lasts.",
            ATTACH_LASTS.as_secs()
        ));
    }
    let pattern = match compiled(pattern) {
        Ok(pattern) => pattern,
        Err(why) => return error(why),
    };
    let Some(_slot) = deps.blocks.wait_slot() else {
        return error(format!(
            "Tervin is already answering {} waits; ask again when one ends.",
            crate::block_watch::MOST_WAITS
        ));
    };
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return error(format!("No pane {pane_id} in this window."));
    };
    let judged = || {
        let ctx = super::submit_context(deps, tool, &pane.cwd, &pane.host);
        // A rule against reading a screen is one against asking what is on it.
        let answer =
            judge(deps, &ctx, crate::cli::VERB_READ_SCREEN).and_then(|_| judge(deps, &ctx, action));
        (ctx, answer)
    };
    let (ctx, answer) = judged();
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
    let Some(watch) = deps.screens.watches.begin(pane_id) else {
        return refuse("Another wait is already looking at this pane's screen.");
    };
    let _running = Running { deps, pane_id };
    // Spent whatever the answer below: one attach is one request.
    let attached = deps.screens.take_attach(pane_id);
    if (deps.secure_input)(pane_id) {
        return refuse(SECURE_INPUT_REFUSAL);
    }
    let Some(attached_at) = attached else {
        return refuse(NOT_ATTACHED);
    };
    let reason = match answer {
        Ok(reason) => reason,
        Err(why) => return refuse(&why),
    };
    let at = format!("{} At pane {pane_id}.", reason.trim_end());
    if audit_pair(deps, &ctx.actor, action, "allowed", &at).is_none() {
        return error(crate::recorder::NOT_RECORDED);
    }
    (deps.notify)(News::Watching {
        pane_id,
        watching: true,
    });
    let began = Instant::now();
    let until = (began + Duration::from_secs(timeout_s)).min(attached_at + ATTACH_LASTS);
    let end = look(deps, pane_id, &watch, &pattern, began, until);
    // As they are when it answers: a rule written while it waited is met, and so is a launch
    // whose token has ended.
    if end.is_none() {
        if let Err(why) = judged().1 {
            return refuse(&why);
        }
        if let Some(why) = deps.nonces.retired() {
            return refuse(&why);
        }
        return json!({ "ok": true, "pane_id": pane_id, "matched": true });
    }
    let end = end.unwrap_or(End::TimedOut);
    json!({
        "ok": true,
        "pane_id": pane_id,
        "matched": false,
        "ended": end.word(),
        "why": end.sentence(),
    })
}

/// Look at each screen the window sends until one has the pattern (`None`) or the wait ends.
fn look(
    deps: &CtlDeps,
    pane_id: &str,
    watch: &Watch,
    pattern: &Regex,
    began: Instant,
    until: Instant,
) -> Option<End> {
    let mut any = false;
    loop {
        let screen = {
            let mut seen = watch.seen.lock();
            let now = Instant::now();
            if seen.ended.is_none() && seen.screen.is_none() && now < until {
                watch
                    .changed
                    .wait_for(&mut seen, LOOK_AGAIN.min(until - now));
            }
            if seen.ended.is_some() {
                return seen.ended;
            }
            seen.screen.take()
        };
        // Before the screen is looked at: what is typed at such a prompt is never asked about.
        if (deps.secure_input)(pane_id) {
            return Some(End::SecureInput);
        }
        if let Some(screen) = screen {
            any = true;
            if screen.lines.iter().any(|line| pattern.is_match(line)) {
                // Taken back while it was being read is taken back.
                return watch.seen.lock().ended;
            }
        }
        if !(deps.panes)().iter().any(|p| p.id == pane_id) {
            return Some(End::PaneClosed);
        }
        if !any && began.elapsed() >= FIRST_SCREEN {
            return Some(End::NoScreen);
        }
        if Instant::now() >= until {
            return Some(if any { End::TimedOut } else { End::NoScreen });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pattern_whose_cost_is_not_bounded_is_refused_and_an_ordinary_one_is_not() {
        for costly in [
            r"(\w{99}){99}",
            r"((a{50}){50}){50}",
            &"a".repeat(MOST_PATTERN + 1),
            "",
        ] {
            assert!(compiled(costly).is_err(), "{costly} was accepted");
        }
        for ordinary in [
            r"\$ $",
            r"(?i)error: \w+",
            r"^test result: ok\. \d+ passed",
            "漢字",
        ] {
            assert!(compiled(ordinary).is_ok(), "{ordinary} was refused");
        }
        // The shape that is exponential where a matcher backtracks, over the longest line.
        let screen = "a".repeat(super::super::screen::MOST_CHARS) + "b";
        let began = Instant::now();
        assert!(!compiled("^(a+)+$").unwrap().is_match(&screen));
        // Generous for a loaded machine: backtracking would not end at all.
        assert!(began.elapsed() < Duration::from_secs(20));
    }
}
