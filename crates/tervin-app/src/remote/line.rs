//! A line Tervin types in a kept shell on a host (spec 057, slice 4).
//!
//! The person's own keys there are theirs and no part of this. Here is the line somebody asked
//! Tervin for: a tool's `submit` ([`crate::ctl`]) and one step the person ran ([`release`]). Both
//! find out where that shell is ([`place`]), are judged for that machine (FR-010), are put to the
//! person every time, and are typed by [`send`], which finds it out again and types nothing where
//! any of it changed.
//!
//! No shell hook is there, so Tervin sees neither the prompt nor the command: nothing here says
//! that a line ran.

use std::sync::Arc;
use std::time::Duration;

use block_engine::Store;
use jiff::SignedDuration;
use rules_engine::policy::Effect;
use rules_engine::{ActionContext, ActionKind, ApprovalOutcome, Decision, Ground, PolicyRule};
use tervin_core::{RequestId, Timestamp};

use super::read::{may_read, rules_there, RulesThere};
use super::shell::{kept, Busy};
use super::*;
use crate::state::{AppState, HeldAnswer};
use crate::tmux_cc::cards::{is_offered, Front, NotAlone};
use crate::tmux_cc::TmuxCc;

/// How long finding out may take, sign-in included: inside the ten seconds a `ctl` client waits
/// for its answer.
///
/// shortcut: a host that takes longer to sign in to gets no line, raise it with the client's wait.
const PLACED_WITHIN: Duration = Duration::from_secs(8);

/// How long tmux there is given to say whether it typed the line.
const TOLD_WITHIN: Duration = Duration::from_secs(5);

/// Longer than a line somebody reads on an approval.
const LONGEST: usize = 4096;

/// Where a line would run, as it was found out for one request.
#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    pub alias: String,
    pub folder: String,
    session: String,
    /// The process of the shell itself, which has its terminal.
    shell: u32,
    front: Front,
    /// [`TmuxCc::written`], from before anything else was asked.
    written: Option<u64>,
    /// The repository there the folder is in.
    root: Option<String>,
    rules: Vec<PolicyRule>,
}

/// What is known of a line once it was sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sent {
    /// tmux there typed it. Whether it ran is not known.
    Typed,
    /// tmux there did not answer.
    Unknown,
}

/// The kept shells open in this window: the pane, the alias and the session.
pub fn panes(store: &Store, cc: &TmuxCc) -> Vec<(String, String, String)> {
    let mut all = cc.on_hosts();
    all.retain(|(_, alias, session)| kept(store, session).is_ok_and(|kept| kept.alias == *alias));
    all
}

/// Whether Tervin may put `line` anywhere, before any host is asked about it.
pub fn refusal(line: &str) -> Option<&'static str> {
    if line.trim().is_empty() {
        return Some("The line is blank, and its Return would run whatever is typed there.");
    }
    if line.chars().any(char::is_control) {
        return Some(
            "The line holds a control character or a line break, which that shell would read as a \
             key and not as text.",
        );
    }
    (line.len() > LONGEST).then_some("The line is longer than Tervin types at a host.")
}

/// Where a line in `pane` would run now, or why Tervin types none there. Blocking, and one `ssh`.
pub fn place(store: &Store, cc: &TmuxCc, pane: &str, ssh: &Ssh) -> Result<Place> {
    let (_, alias, session) = panes(store, cc)
        .into_iter()
        .find(|(id, ..)| id == pane)
        .ok_or_else(|| {
            CommandError::new(
                "not_a_kept_shell",
                "This pane draws no shell kept on a host.",
            )
        })?;
    let _busy = Busy::with(&format!("line {session}")).map_err(|_| {
        CommandError::new(
            "host_line_busy",
            format!("Tervin is still finding out where another line for {alias} would run."),
        )
    })?;
    // Before tmux there is asked anything for this line.
    may_read(store, &session, ssh).map_err(|e| not_agreed(&alias, e))?;
    let written = cc.written(pane);
    let mut front = cc
        .front(pane)
        .unwrap_or(Err(NotAlone::Unknown))
        .map_err(|why| {
            let why = match why {
                NotAlone::Shared => "another window or program is attached to that session too",
                NotAlone::Synchronized => "tmux there types the same into other panes",
                NotAlone::InMode => "tmux there is in copy mode or a menu",
                NotAlone::Unknown => "tmux there did not say how the pane stands",
            };
            CommandError::new("host_line", format!("Tervin types nothing there: {why}."))
        })?;
    if !is_offered(&front.command) {
        return Err(CommandError::new(
            "host_shell_busy",
            format!(
                "No bash or zsh is in front in that pane on {alias}, so a line typed there would \
                 go to a program."
            ),
        ));
    }
    let (shell, folder) = cc.stands_in(pane, &mut front).ok_or_else(|| {
        CommandError::new(
            "host_line",
            format!(
                "Tervin cannot name the folder that shell on {alias} is in: tmux there did not \
                 say, or its name holds a line break or one of # , {{ }} '."
            ),
        )
    })?;
    let limit = ssh.wait.unwrap_or(PLACED_WITHIN);
    let found = rules_there(store, &session, &folder, shell, ssh, limit)
        .map_err(|e| not_agreed(&alias, e))?;
    let rules = rules_of(&alias, &folder, &found)?;
    Ok(Place {
        alias,
        folder,
        session,
        shell,
        front,
        written,
        root: found.root,
        rules,
    })
}

/// A tool is told `e` too, so where the yes is missing it names who can give it, and how.
fn not_agreed(alias: &str, e: CommandError) -> CommandError {
    if e.code != "read_not_agreed" {
        return e;
    }
    CommandError::new(
        "read_not_agreed",
        format!(
            "Before a line is typed at a host, Tervin reads the rules of that folder there, and \
             nobody has agreed to that for {alias} since Tervin started. The person does it once, \
             with \"Read files on {alias}\" in the Files column beside that shell."
        ),
    )
}

/// The deny and ask rules of the files found there, in Tervin's own words: neither the audit nor a
/// tool is given a word of the host's. A file that cannot be read as rules refuses the line, since
/// one of them may have denied it.
fn rules_of(alias: &str, folder: &str, found: &RulesThere) -> Result<Vec<PolicyRule>> {
    let mut rules = Vec::new();
    for (dir, text) in &found.files {
        let parts = |path: &str| path.split('/').filter(|part| !part.is_empty()).count();
        let place = match parts(folder).saturating_sub(parts(dir)) {
            0 => "in that folder".to_string(),
            1 => "one folder above it".to_string(),
            n => format!("{n} folders above it"),
        };
        let read = crate::project_rules::parse(text, dir).map_err(|_| {
            CommandError::new(
                "host_rules",
                format!(
                    "Tervin cannot read the .tervin/policy.yaml {place} on {alias} as rules, and \
                     one in it may deny this line."
                ),
            )
        })?;
        for (at, rule) in read.into_iter().enumerate() {
            let says = match rule.effect {
                Effect::Deny => "refuses",
                Effect::RequireApproval => "asks about",
                Effect::Allow => continue,
            };
            let name = format!(
                "Rule {} of the .tervin/policy.yaml {place} on {alias}",
                at + 1
            );
            rules.push(PolicyRule {
                id: name.clone(),
                reason: format!("{name} {says} this line."),
                name,
                // It speaks for that folder there, which nothing on this disk is.
                within: None,
                ..rule
            });
        }
    }
    Ok(rules)
}

impl Place {
    /// `ctx`, standing there: that machine, that folder, and its paths as text.
    pub fn context(&self, ctx: ActionContext) -> ActionContext {
        ActionContext {
            cwd: self.folder.clone(),
            // An alias may be `local`, which is this Mac's name to the rules.
            host: block_engine::remote_name(&self.alias),
            ground: Ground {
                cwd: self.folder.clone(),
                project_root: self.root.clone(),
                ..Ground::default()
            },
            there: self.rules.clone(),
            ..ctx
        }
    }

    /// What the approval says will happen, and what Tervin does not know about it. Shown and not
    /// kept: the folder is text read there.
    pub fn where_it_runs(&self, pane: &str) -> String {
        let alias = &self.alias;
        format!(
            "{}on approval Tervin types it into pane {pane}, at the shell on {alias}, in {} there, \
             after clearing its line with Ctrl-E and Ctrl-U, and presses Return. This Mac's aliases \
             are not put in, and the aliases and functions of that shell were not read. A rule there \
             that allows something is not used. Tervin cannot see a line begun above the one it \
             clears, nor that the shell waits for an answer and not a command, so look at the pane \
             first. It will not see whether this ran or what came of it.",
            crate::ctl::SHOWN_NOT_KEPT,
            self.folder
        )
    }
}

/// Type `line` where it was approved for, if that is still so: everything [`place`] found is found
/// again and has to be the same, and tmux there types only at the cursor it was found with.
/// `off` is asked last, for whatever else may have ended the request. `Err` is a sentence, and
/// nothing was typed.
pub fn send(
    state: &AppState,
    pane: &str,
    then: &Place,
    line: &str,
    ssh: &Ssh,
    off: &dyn Fn() -> Option<String>,
) -> std::result::Result<Sent, String> {
    let now = place(&state.store, &state.tmux_cc, pane, ssh).map_err(|e| e.message)?;
    if now != *then {
        return Err(format!(
            "The folder, the rules or the line of that shell on {} changed while it waited.",
            then.alias
        ));
    }
    let just_then = || {
        format!(
            "Somebody typed at that shell on {} just then, or it moved.",
            then.alias
        )
    };
    let bytes = [b"\x05\x15", line.as_bytes(), b"\r"].concat();
    let told = {
        let order = state.pane_order();
        // Under the lock every write to a pane takes, so neither is older than the line.
        if let Some(why) = off() {
            return Err(why);
        }
        if state.tmux_cc.written(pane) != then.written {
            return Err(just_then());
        }
        let pane = tervin_core::PaneId::from_external(pane);
        (state.tmux_write_if(&order, &pane, &now.front, &bytes))
            .map_err(|e| format!("The pane could not be written: {e}."))?
    };
    match told.recv_timeout(TOLD_WITHIN) {
        Ok(true) => Ok(Sent::Typed),
        Ok(false) => Err(just_then()),
        Err(_) => Ok(Sent::Unknown),
    }
}

/// How a line the person asked for ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Released {
    /// Typed there. Whether it ran is not known, and nothing here says so.
    Typed { host: String },
    /// Handed to tmux there, which did not say whether it typed it.
    Unknown { host: String },
    /// Refused by a rule or by the person.
    Denied { reason: String },
    /// Nothing was typed, for a reason that is no answer.
    NotTyped { reason: String },
}

const EXPIRED: &str = "Nobody answered it within ten minutes, so it expired.";

/// One line the person asked for in `pane`, from the question to the typing. `held` is told the
/// request's id once it waits, so that whoever asked can take it back by denying it.
pub async fn release(
    state: Arc<AppState>,
    pane: String,
    line: String,
    ssh: Ssh,
    held: impl FnOnce(&str),
) -> Result<Released> {
    if let Some(why) = refusal(&line) {
        return Ok(Released::NotTyped { reason: why.into() });
    }
    let found = {
        let (state, pane, ssh) = (Arc::clone(&state), pane.clone(), ssh.clone());
        crate::commands::blocking(move || place(&state.store, &state.tmux_cc, &pane, &ssh)).await
    };
    let there = match found {
        Ok(there) => there,
        Err(e) => return Ok(Released::NotTyped { reason: e.message }),
    };
    let ctx = there.context(ActionContext::user(there.folder.clone()));
    let record = |verdict: &str, why: &str| {
        crate::ctl::audit_rows(&state.store, &ctx.actor, &line, verdict, why, None).is_some()
    };
    let lifetime = crate::ctl::ask::LIFETIME;
    let until = tokio::time::Instant::now() + lifetime;
    let expires_at =
        tervin_core::now() + SignedDuration::try_from(lifetime).unwrap_or(SignedDuration::MAX);
    let mut waiting = None;
    let decision = state.rules.evaluate_waiting(
        &line,
        ActionKind::Command,
        None,
        &ctx,
        tervin_core::Answering::HumanOnce,
        |request| {
            request.holds_until = Some(expires_at);
            request.risk.reasons.push(there.where_it_runs(&pane));
            let recorded = record("held", &format!("Held for a person: {}", request.reason));
            let answer = state.holds.hold(request.id.clone(), Some(until));
            waiting = Some((request.id.clone(), answer, recorded));
        },
    );
    let (id, mut answer, recorded) = match (decision, waiting) {
        (Decision::Deny { reason, .. }, _) => {
            record("denied", &reason);
            return Ok(Released::Denied { reason });
        }
        (Decision::RequireApproval { .. }, Some(waiting)) => waiting,
        // The engine lets nothing through for another machine, and this would type nothing if it did.
        _ => {
            return Ok(Released::NotTyped {
                reason: "Tervin could not put the line to you.".to_string(),
            })
        }
    };
    if !recorded {
        take_back(&state, &id, crate::recorder::NOT_RECORDED);
        return Ok(Released::NotTyped {
            reason: crate::recorder::NOT_RECORDED.to_string(),
        });
    }
    held(id.as_str());
    let answer = match tokio::time::timeout_at(until, &mut answer).await {
        Ok(answer) => answer.ok(),
        Err(_) if state.holds.stop_waiting(&id) => None,
        Err(_) => answer.try_recv().ok(),
    };
    let approved = matches!(answer, Some(HeldAnswer::Approved));
    if let Some(end) = ended(answer, expires_at) {
        if approved {
            crate::ctl::ask::decided(&state.store, &line, "denied", EXPIRED);
        } else if matches!(end, Released::NotTyped { .. }) {
            take_back(&state, &id, EXPIRED);
        }
        return Ok(end);
    }
    let host = there.alias.clone();
    let sent = {
        let (state, line) = (Arc::clone(&state), line.clone());
        crate::commands::blocking(move || Ok(send(&state, &pane, &there, &line, &ssh, &|| None)))
            .await?
    };
    Ok(match sent {
        Ok(Sent::Typed) => Released::Typed { host },
        Ok(Sent::Unknown) => Released::Unknown { host },
        Err(why) => {
            let said = format!("Approved. {why} Nothing was typed.");
            crate::ctl::ask::decided(&state.store, &line, "denied", &said);
            Released::NotTyped { reason: why }
        }
    })
}

/// How it ends without typing, or `None` for an approval that came in time. Read on the wall clock:
/// the waiter's own stops while the Mac sleeps.
fn ended(answer: Option<HeldAnswer>, expires_at: Timestamp) -> Option<Released> {
    match answer {
        Some(HeldAnswer::Approved) if tervin_core::now() <= expires_at => None,
        Some(HeldAnswer::Denied { reason } | HeldAnswer::Refused { reason, .. }) => {
            Some(Released::Denied { reason })
        }
        Some(HeldAnswer::Approved | HeldAnswer::AskAgain) | None => Some(Released::NotTyped {
            reason: EXPIRED.to_string(),
        }),
    }
}

fn take_back(state: &Arc<AppState>, id: &RequestId, why: &str) {
    let deny = ApprovalOutcome::Deny {
        reason: Some(why.to_string()),
    };
    crate::commands::resolve_request(state, id.as_str(), deny, "tervin");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rule_there_is_told_in_tervins_words_and_one_that_allows_is_dropped() {
        let text = "rules:\n  - name: secret plan\n    match: program\n    program: make\n    \
                    effect: deny\n    reason: secret reason\n  - name: ok\n    match: program\n    \
                    program: ls\n    effect: allow\n  - name: ask\n    match: program\n    \
                    program: git\n    effect: require_approval\n";
        let found = RulesThere {
            root: None,
            files: vec![("/srv/app".into(), text.into()), ("/".into(), text.into())],
        };
        let rules = rules_of("build", "/srv/app", &found).unwrap();
        let said: Vec<&str> = rules.iter().map(|r| r.reason.as_str()).collect();
        assert_eq!(
            said,
            [
                "Rule 1 of the .tervin/policy.yaml in that folder on build refuses this line.",
                "Rule 3 of the .tervin/policy.yaml in that folder on build asks about this line.",
                "Rule 1 of the .tervin/policy.yaml 2 folders above it on build refuses this line.",
                "Rule 3 of the .tervin/policy.yaml 2 folders above it on build asks about this line.",
            ]
        );
        assert!(!format!("{rules:?}").contains("secret"));
        let bad = RulesThere {
            root: None,
            files: vec![("/srv/app".into(), "rules: secret".into())],
        };
        let why = rules_of("build", "/srv/app", &bad).unwrap_err().message;
        assert!(!why.contains("secret"), "{why}");
    }

    #[test]
    fn a_line_that_is_blank_or_holds_a_key_is_refused_before_any_host_is_asked() {
        for line in ["", "  ", "a\nb", "a\rb", "a\tb", "\u{1b}x", "a\u{7f}"] {
            assert!(refusal(line).is_some(), "{line:?}");
        }
        assert!(refusal(&"x".repeat(LONGEST + 1)).is_some());
        assert_eq!(refusal("printf '%s' é"), None);
    }

    #[test]
    fn an_approval_from_after_the_deadline_types_nothing() {
        let now = tervin_core::now();
        let minute = SignedDuration::from_mins(1);
        assert_eq!(ended(Some(HeldAnswer::Approved), now + minute), None);
        assert!(matches!(
            ended(Some(HeldAnswer::Approved), now - minute),
            Some(Released::NotTyped { .. })
        ));
    }

    #[test]
    fn a_host_whose_alias_is_this_macs_name_to_the_rules_is_still_another_machine() {
        assert!(place_on("local").elsewhere());
        assert_eq!(place_on("build").host, "build");
    }

    fn place_on(alias: &str) -> ActionContext {
        let place = Place {
            alias: alias.into(),
            folder: "/srv/app".into(),
            session: String::new(),
            shell: 1,
            front: Front::default(),
            written: None,
            root: None,
            rules: Vec::new(),
        };
        place.context(ActionContext::user("/srv/app"))
    }
}
