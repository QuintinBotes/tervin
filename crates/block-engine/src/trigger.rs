//! Triggers: a regular expression over output, and what a match asks for.
//!
//! This module answers one question — *which triggers matched, on which line, over
//! what span* — and performs none of the actions a match names. A [`TriggerHit`] is
//! the input to those, not the result of them: [`BlockBuilder`](crate::BlockBuilder)
//! turns one into a [`BlockEvent::TriggerFired`](crate::BlockEvent), and what happens
//! next is the caller's. Today that is the in-app notice, for a trigger that names
//! [`TriggerAction::Notify`] and no other — [`Trigger::notifies`] is what the event
//! carries it as; a note on the Block the match happened in, for a trigger that names it,
//! written by `tervin_app::trigger_capture`;
//! for a trigger that names [`TriggerAction::Run`], a command put to Tervin Rules and
//! run in the pane by `ui/src/lib/triggers.ts`, the only reader of
//! [`Trigger::run_commands`]; and for one that names [`TriggerAction::StartThread`] with
//! its opt-in, a Thread started in the same file from [`Trigger::thread_starts`], with
//! the finished Block's output attached to it.
//!
//! ## Two sets, and one of them the user did not write
//!
//! A trigger comes either from the user's own settings or from the open project's
//! `.tervin/triggers.toml` — see [`TriggerSource`] and
//! [`workspace_dir::FileTrigger`](crate::workspace_dir::FileTrigger). Both compile into
//! one set here, because matching is one pass per line and a second set would be a
//! second pass over every line of every pane.
//!
//! Nothing in this module treats the two differently, and nothing in it should: this is
//! where matching happens, and a committed pattern matches exactly as a typed one does.
//! What differs is what the surfaces above do with a match. A project trigger's
//! [`TriggerAction::Run`] and [`TriggerAction::StartThread`] wait for the answer the
//! `.tervin/` panel asks for, checked in `tervin_app::commands` as the match is handled;
//! the three that only report do not, because they run nothing and send nothing.
//!
//! It lives here rather than in `terminal-core` because a trigger is written against
//! output the way a *reader* sees it. `^error:` has to match a line that arrived as
//! `\x1b[31merror:`, which means escape sequences have to come off first, and
//! [`parse::strip_ansi`](crate::parse::strip_ansi) is already this crate's answer to
//! that for the Block preview, the search index and `block_output`. Matching raw PTY
//! bytes one crate down would need a second stripper and would still get anchoring
//! wrong.
//!
//! ## Cost, and the caps that bound it
//!
//! This runs on the hottest path in the product, so the work per line is fixed rather
//! than proportional to how many triggers the user has written: `RegexSet` answers
//! "which of the fifty matched" in a single pass, and only the ones it names pay for a
//! second pass to find their span. Measured in `benches/trigger_scan.rs`, published in
//! `docs/PERFORMANCE.md`, and capped by [`MAX_TRIGGERS`] — which is the number that
//! was measured, so the published figure describes the largest set a user can build.

use crate::parse::AnsiStrip;
use regex::{Regex, RegexBuilder, RegexSet, RegexSetBuilder};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How many enabled triggers may be compiled into one set.
///
/// Fifty because fifty is what `benches/trigger_scan.rs` measures and what
/// `PERFORMANCE.md` publishes a throughput for. A cap that is not the benchmarked
/// number turns a measured claim into an extrapolated one; raising this means
/// re-running the bench and rewriting the figure, which is the intended cost.
pub const MAX_TRIGGERS: usize = 50;

/// Longest pattern accepted, in bytes.
///
/// A regular expression someone types into a settings field is tens of characters.
/// 512 leaves room for an alternation over a dozen error formats and still refuses a
/// pasted-in pattern that is really a program.
pub const MAX_PATTERN_BYTES: usize = 512;

/// Ceiling on the compiled program for one pattern.
///
/// `regex` defaults to 10 MiB, which is right for a pattern a developer wrote into
/// their own source and far too generous for one typed at runtime — fifty of those
/// would be half a gigabyte of compiled program reachable from a text field. A
/// hand-written pattern compiles to a few kilobytes, so 128 KiB accepts anything a
/// person would write, including a bounded repetition like `a{200}`, and refuses
/// `a{1000000}`.
const MAX_PATTERN_PROGRAM_BYTES: usize = 128 * 1024;

/// Ceiling on the lazy DFA cache for one pattern.
///
/// Separate from the program: the cache grows while matching rather than while
/// compiling, so it is the bound on what a *hostile line of output* can cost as
/// opposed to a hostile pattern. Together with the program limit this puts the whole
/// engine's worst case at 50 × (128 + 256) KiB ≈ 19 MiB, and only if every trigger is
/// maximal and every one of them is exercised.
const MAX_PATTERN_DFA_BYTES: usize = 256 * 1024;

/// Longest run of output without a newline that is scanned as one line.
///
/// Output is not obliged to contain newlines. A minified bundle, a base64 blob or a
/// `cat` of single-line JSON arrives as one line of arbitrary length, and the cost of
/// a regex pass grows with it. 8 KiB is around forty times the width of a wide
/// terminal, so no line anyone reads is affected; past it the head is scanned once,
/// the hit says `truncated`, and the remainder is discarded rather than re-scanned.
const MAX_LINE_BYTES: usize = 8 * 1024;

/// How many matches one pane may report per [`FIRE_WINDOW`].
///
/// A trigger on `warning:` against a build that prints two hundred thousand of them
/// would otherwise allocate a hit per line and hand the interface a list nobody can
/// read. A thousand a second is well above what any build produces in bursts — so a
/// real run's diagnostics all get through — and far below the rate at which the list
/// stops being information. What is dropped is counted, never silently discarded; see
/// [`Fired::suppressed`].
const MAX_FIRES_PER_WINDOW: u32 = 1_000;

/// The window [`MAX_FIRES_PER_WINDOW`] is counted over.
const FIRE_WINDOW: Duration = Duration::from_secs(1);

/// How many times a minute one trigger's `run` or `start_thread` may be carried out
/// before it turns itself off.
///
/// D:1449's number, the one `tervin_work::RULE_MOVES_PER_CHANGE` also holds. Counted as each
/// command is written or Thread launched, after the renderer has already held a trigger to
/// one action per Block and a quiet time after each: what still reaches eleven in a minute
/// is a trigger whose action makes it fire again, directly or through another trigger or an
/// agent it started.
pub const LOOP_GUARD_PER_MINUTE: u32 = 10;

/// Where a trigger came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TriggerSource {
    /// The user's own settings on this machine.
    Global,
    /// `.tervin/triggers.toml` in the open project, read by
    /// [`crate::workspace_dir`] and built only there.
    ///
    /// A project trigger arrives with `git clone` from whoever wrote it, so the two
    /// actions that leave the pane wait for the answer that directory's listing asks
    /// for. The mark is carried on the trigger rather than inferred from anything,
    /// because that is what the gate turns on: `tervin_app::commands::triggers_save`
    /// refuses to store a trigger wearing this rather than relabelling it, since
    /// rewriting a provenance mark to make a save succeed is how the consent question
    /// stops meaning anything.
    Project,
}

/// What a trigger asks for when it matches.
///
/// Naming an action is not performing one. Nothing in this module highlights,
/// notifies, writes, runs or starts anything; the two variants that can reach outside
/// the window carry their own consent so a caller cannot forget to ask for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum TriggerAction {
    /// Decorate the matched region in the pane.
    Highlight,
    /// Raise the in-app notice.
    Notify,
    /// Write the match to a Block annotation.
    Capture,
    /// Run a command.
    ///
    /// Governed by `rules-engine` exactly as an agent's command is. A trigger is an
    /// unattended actor, so it never runs without a rule or a confirmation.
    Run { command: String },
    /// Start a Thread about the match, with the output of the command it matched in
    /// attached to the prompt.
    ///
    /// `attach_output` is the per-trigger opt-in `SECURITY.md` requires: matched
    /// output is text leaving the machine, and the only thing that makes it the
    /// user's own attachment is that they wrote this trigger and asked for it.
    ///
    /// False is therefore a refusal rather than a smaller version of the same thing:
    /// `ui/src/lib/triggers.ts` starts nothing and says why. What the action is *for*
    /// is turning a build failure into an agent task, and a Thread carrying a prompt
    /// with no failure in it is a different and much smaller claim wearing the same
    /// label. Nothing is sent anywhere for one.
    StartThread { prompt: String, attach_output: bool },
}

/// A regular expression over output and what a match asks for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Trigger {
    pub id: String,
    /// Shown wherever a hit is reported, so it is worth being a sentence rather than
    /// a slug.
    pub name: String,
    /// Matched against one line at a time, escape sequences already removed. `^` and
    /// `$` therefore mean the ends of a line without needing `(?m)`.
    pub pattern: String,
    pub enabled: bool,
    pub actions: Vec<TriggerAction>,
    pub source: TriggerSource,
    /// When the loop guard turned this trigger off, read only while it is off: a person
    /// turning it on again is the answer to it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tripped: Option<tervin_core::Timestamp>,
}

impl Trigger {
    /// A global, enabled trigger with no actions yet.
    pub fn new(name: impl Into<String>, pattern: impl Into<String>) -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            name: name.into(),
            pattern: pattern.into(),
            enabled: true,
            actions: Vec::new(),
            source: TriggerSource::Global,
            tripped: None,
        }
    }

    pub fn with_actions(mut self, actions: Vec<TriggerAction>) -> Self {
        self.actions = actions;
        self
    }

    /// Whether this trigger asked for the in-app notice.
    ///
    /// Read by `tervin_app::commands` and carried on the match, because the rail is the
    /// one surface a trigger can put an author's words on. A committed trigger arrives
    /// with `git clone`, so a notice for one that did not ask would be a repository
    /// writing into the reader's interface on a surface whose listing never mentioned it.
    pub fn notifies(&self) -> bool {
        self.actions
            .iter()
            .any(|action| matches!(action, TriggerAction::Notify))
    }

    /// The commands this trigger's [`TriggerAction::Run`] actions ask for, in the order
    /// they were written.
    ///
    /// A list rather than an `Option`, because `actions` is a list and nothing stops a
    /// trigger naming `run` twice. The caller runs them as one sequence, which is what
    /// makes the order meaningful: the second is submitted only if the first succeeded.
    ///
    /// Empty for the overwhelming majority of triggers, and empty is the answer the
    /// caller acts on — it means this match asks for nothing to be run, not that the
    /// commands could not be read.
    pub fn run_commands(&self) -> Vec<&str> {
        self.actions
            .iter()
            .filter_map(|action| match action {
                TriggerAction::Run { command } => Some(command.as_str()),
                _ => None,
            })
            .collect()
    }

    /// The Threads this trigger's [`TriggerAction::StartThread`] actions ask for, in the
    /// order they were written.
    ///
    /// A list for [`run_commands`](Self::run_commands)' reason: `actions` is a list and
    /// nothing stops a trigger naming `start_thread` twice. Unlike commands these are
    /// not a sequence — two Threads about one match are two independent tasks — so the
    /// order is only the order they were written in.
    ///
    /// The opt-in travels with each one rather than being filtered out here. A caller
    /// that saw only the actions it may perform could not say *why* the others were
    /// refused, and "nothing happened" is the one outcome this action must never have.
    pub fn thread_starts(&self) -> Vec<ThreadStart<'_>> {
        self.actions
            .iter()
            .filter_map(|action| match action {
                TriggerAction::StartThread {
                    prompt,
                    attach_output,
                } => Some(ThreadStart {
                    prompt: prompt.as_str(),
                    attach_output: *attach_output,
                }),
                _ => None,
            })
            .collect()
    }
}

/// One `start_thread` action, as the surface that performs it reads it.
///
/// A borrowed view rather than a `(&str, bool)` pair: the two fields are a prompt and a
/// consent, and a caller that got them the wrong way round would send output for a
/// trigger that did not ask to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ThreadStart<'a> {
    /// The trigger author's own words. Tervin never composes or edits this.
    pub prompt: &'a str,
    /// Whether the matched command's output may be attached to that prompt. False is a
    /// refusal — see [`TriggerAction::StartThread`].
    pub attach_output: bool,
}

/// A trigger that was not compiled, and why.
///
/// Every trigger the user wrote either ends up in the set or ends up here. A pattern
/// that is quietly ignored is a feature that appears to be on and is not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TriggerProblem {
    pub id: String,
    pub name: String,
    /// Where the trigger came from, carried so a reader can be told the one thing the
    /// sentence cannot say: whose mistake this is. A pattern the user typed belongs on
    /// their notice rail; one that arrived with a `git clone` belongs in the panel that
    /// describes the clone, because a cloned repository must not be able to put a line
    /// in front of somebody who has just opened a project.
    pub source: TriggerSource,
    pub trouble: TriggerTrouble,
}

impl TriggerProblem {
    /// One sentence, for a surface that has room for one line.
    pub fn sentence(&self) -> String {
        let name = &self.name;
        match &self.trouble {
            TriggerTrouble::Invalid { detail } => {
                format!("{name} did not compile and matches nothing: {detail}")
            }
            TriggerTrouble::TooLong { bytes, limit } => format!(
                "{name} has a {bytes}-byte pattern. Tervin compiles patterns up to {limit} bytes, so it was not loaded."
            ),
            TriggerTrouble::Empty => format!(
                "{name} has an empty pattern, which would match every line of output. Give it a pattern or turn it off."
            ),
            TriggerTrouble::RunWithoutCommand => format!(
                "{name} asks to run a command and its command line is empty, so it was not loaded. An empty command line submits a bare Return at the prompt of whichever pane matched."
            ),
            TriggerTrouble::ThreadWithoutPrompt => format!(
                "{name} asks to start a Thread and its prompt is empty, so it was not loaded. The prompt is the whole of what would be sent."
            ),
            TriggerTrouble::OverCap { limit } => format!(
                "{name} is past the {limit}-trigger limit and was not loaded. Turn off a trigger to make room."
            ),
            TriggerTrouble::SetTooLarge { detail } => {
                format!("{name} did not fit alongside the other triggers: {detail}")
            }
            TriggerTrouble::LoopGuard { at } => format!(
                "{name} turned itself off at {}: its action was carried out {LOOP_GUARD_PER_MINUTE} times within a minute, and the {}th was not. A trigger whose action makes it fire again stops here; turn it on again once it no longer does.",
                at.with_timezone(&chrono::Local).format("%H:%M"),
                LOOP_GUARD_PER_MINUTE + 1
            ),
        }
    }
}

/// Why a trigger was not compiled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TriggerTrouble {
    /// Not a regular expression `regex` can compile, or one that compiles to a
    /// program past [`MAX_PATTERN_PROGRAM_BYTES`].
    ///
    /// `detail` is the crate's own message rather than a rewritten one, because it
    /// already names the offending position or the limit that was passed, and a
    /// second wording of "unclosed group" would only be a worse first one.
    Invalid { detail: String },
    /// Longer than [`MAX_PATTERN_BYTES`]. Both numbers are reported, because the
    /// question the author will have is "by how much".
    TooLong { bytes: usize, limit: usize },
    /// Empty. `regex` compiles an empty pattern happily and it matches every line
    /// including blank ones, which is a trigger that fires on all output — almost
    /// never what was meant, and expensive enough to be worth refusing rather than
    /// discovering.
    Empty,
    /// Names [`TriggerAction::Run`] with nothing to run.
    ///
    /// Refused here rather than at the surface that submits it, because both surfaces
    /// that can produce one are outside this crate — a box ticked in Settings before the
    /// field beside it is filled in, and `run = ""` in a committed `.tervin/triggers.toml`
    /// — and the failure is the same either way: the dispatcher counts one command, puts
    /// an empty string to Tervin Rules, which matches no deny rule and is low risk, and
    /// writes a bare carriage return at the prompt of whatever pane matched. Not compiled
    /// at all rather than compiled-and-skipped, so the trigger is reported by name
    /// wherever problems are listed instead of matching and quietly doing nothing.
    RunWithoutCommand,
    /// Names [`TriggerAction::StartThread`] with no prompt.
    ///
    /// [`RunWithoutCommand`](Self::RunWithoutCommand)'s argument, one action along: the
    /// prompt is the whole of what the trigger's author wrote, and a Thread carrying an
    /// empty one asks the agent nothing while still sending the attached output.
    ThreadWithoutPrompt,
    /// Past [`MAX_TRIGGERS`]. Named rather than dropped, so a set that is one over
    /// says which one is not running.
    OverCap { limit: usize },
    /// Compiled on its own and did not fit alongside the rest of the set.
    SetTooLarge { detail: String },
    /// Turned off by the loop guard at `at`; see [`LOOP_GUARD_PER_MINUTE`].
    LoopGuard { at: tervin_core::Timestamp },
}

/// A compiled trigger set: what `RegexSet` scans, and the individual patterns that
/// locate a span once it says which ones matched.
pub struct CompiledTriggers {
    /// One pass per line regardless of how many triggers there are. This is the
    /// entire reason the cap can be stated as a measured number rather than guessed:
    /// without it, "fifty triggers" would mean fifty passes over every line.
    set: RegexSet,
    /// Parallel to `set`'s pattern indices. `RegexSet` reports which pattern matched
    /// but not where, so the span comes from running that one pattern alone — paid
    /// only by the triggers that actually matched.
    entries: Vec<Compiled>,
    /// The read of the project its own triggers in here came from, if any did.
    pub project: Option<ProjectRead>,
}

/// One reading of a project's `.tervin/`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectRead {
    /// Where the answer about this project is stored, worked out as it was read: a path
    /// resolved again later can lead to another project (#491).
    pub key: String,
    /// [`Workspace::digest`](crate::Workspace::digest) of what was read, which is what
    /// consent is given to.
    pub digest: String,
}

struct Compiled {
    /// Shared with every match's event, which a prompt is too long to be copied into.
    trigger: Arc<Trigger>,
    regex: Regex,
}

impl CompiledTriggers {
    /// Compile every enabled trigger, and name every one that could not be.
    ///
    /// Never fails. A set with a bad pattern in it is the normal case while someone
    /// is typing one, and the right outcome is the rest of the set running and the
    /// bad one reported — not an error that takes the working triggers down with it.
    pub fn compile(triggers: &[Trigger]) -> (Self, Vec<TriggerProblem>) {
        let mut problems: Vec<TriggerProblem> = Vec::new();
        let mut accepted: Vec<Compiled> = Vec::new();

        for trigger in triggers {
            // A trigger switched off is not a problem, it is a trigger switched off,
            // unless the loop guard is what switched it off.
            if !trigger.enabled {
                if let Some(at) = trigger.tripped {
                    problems.push(problem(trigger, TriggerTrouble::LoopGuard { at }));
                }
                continue;
            }
            if accepted.len() >= MAX_TRIGGERS {
                problems.push(problem(
                    trigger,
                    TriggerTrouble::OverCap {
                        limit: MAX_TRIGGERS,
                    },
                ));
                continue;
            }
            if trigger.pattern.is_empty() {
                problems.push(problem(trigger, TriggerTrouble::Empty));
                continue;
            }
            if trigger.pattern.len() > MAX_PATTERN_BYTES {
                problems.push(problem(
                    trigger,
                    TriggerTrouble::TooLong {
                        bytes: trigger.pattern.len(),
                        limit: MAX_PATTERN_BYTES,
                    },
                ));
                continue;
            }
            // A half-written action, checked here rather than where it would be carried
            // out: the surfaces that perform these are in the renderer and the failure
            // is silent there — an empty command line is one line of shell input, and
            // one line of shell input is what the dispatcher submits. Trimmed, because
            // a command line of spaces is the same bare Return with a longer field.
            if let Some(trouble) = half_written(trigger) {
                problems.push(problem(trigger, trouble));
                continue;
            }
            match build_one(&trigger.pattern) {
                Ok(regex) => accepted.push(Compiled {
                    trigger: Arc::new(trigger.clone()),
                    regex,
                }),
                // An invalid pattern matches nothing rather than everything, the same
                // rule `rules_engine::policy::Pattern::Regex` states for the same
                // reason: a typo must never silently widen what a rule covers, and
                // here it must never silently turn a trigger into "fires on
                // everything, including the action that runs a command".
                Err(e) => problems.push(problem(
                    trigger,
                    TriggerTrouble::Invalid {
                        detail: e.to_string(),
                    },
                )),
            }
        }

        let patterns: Vec<&str> = accepted
            .iter()
            .map(|c| c.trigger.pattern.as_str())
            .collect();
        match build_set(&patterns) {
            Ok(set) => (
                Self {
                    set,
                    entries: accepted,
                    project: None,
                },
                problems,
            ),
            // Every pattern here compiled inside its own limit, so reaching this means
            // the alternation of all of them passed the set's limit — which is fifty
            // times the per-pattern one, so it takes fifty near-maximal patterns at
            // once. Refusing the whole set and naming every member of it keeps the two
            // halves of this struct in step: a set and an `entries` list that index
            // differently would report hits against the wrong trigger, which is worse
            // than reporting none.
            Err(e) => {
                for compiled in &accepted {
                    problems.push(problem(
                        &compiled.trigger,
                        TriggerTrouble::SetTooLarge {
                            detail: e.to_string(),
                        },
                    ));
                }
                (Self::empty(), problems)
            }
        }
    }

    /// A set that matches nothing.
    pub fn empty() -> Self {
        Self {
            set: RegexSet::empty(),
            entries: Vec::new(),
            project: None,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// The trigger behind [`TriggerHit::trigger_index`], for a caller that wants its
    /// actions. `actions` is deliberately not copied onto every hit.
    pub fn trigger(&self, index: usize) -> Option<&Arc<Trigger>> {
        self.entries.get(index).map(|c| &c.trigger)
    }

    /// The trigger with this id, for a caller holding something that outlived the set.
    ///
    /// [`BlockEvent::TriggerFired`](crate::BlockEvent) carries the id and not the index,
    /// for the reason [`TriggerHit::trigger_id`] gives: it crosses a boundary and the
    /// user may have saved a different set by the time anyone reads it. An index into
    /// *this* set would then name a different trigger, where an id that is no longer
    /// here answers `None` — which is the honest answer to "what did the trigger that
    /// matched ask for" when the trigger has since been deleted.
    ///
    /// Linear over at most [`MAX_TRIGGERS`] entries, which is cheaper than the map that
    /// would have to be kept in step with them, and is paid only by a match.
    pub fn trigger_by_id(&self, id: &str) -> Option<&Trigger> {
        self.entries
            .iter()
            .map(|c| &*c.trigger)
            .find(|t| t.id == id)
    }
}

/// The first action this trigger names with nothing in it, or `None`.
///
/// Only the two that act on the text they carry. `highlight`, `notify` and `capture` have
/// no text to be missing — what they do is decided by their presence.
fn half_written(trigger: &Trigger) -> Option<TriggerTrouble> {
    trigger.actions.iter().find_map(|action| match action {
        TriggerAction::Run { command } if command.trim().is_empty() => {
            Some(TriggerTrouble::RunWithoutCommand)
        }
        TriggerAction::StartThread { prompt, .. } if prompt.trim().is_empty() => {
            Some(TriggerTrouble::ThreadWithoutPrompt)
        }
        _ => None,
    })
}

fn problem(trigger: &Trigger, trouble: TriggerTrouble) -> TriggerProblem {
    TriggerProblem {
        id: trigger.id.clone(),
        name: trigger.name.clone(),
        source: trigger.source,
        trouble,
    }
}

fn build_one(pattern: &str) -> Result<Regex, regex::Error> {
    RegexBuilder::new(pattern)
        .size_limit(MAX_PATTERN_PROGRAM_BYTES)
        .dfa_size_limit(MAX_PATTERN_DFA_BYTES)
        .build()
}

fn build_set(patterns: &[&str]) -> Result<RegexSet, regex::Error> {
    RegexSetBuilder::new(patterns)
        .size_limit(MAX_TRIGGERS * MAX_PATTERN_PROGRAM_BYTES)
        .dfa_size_limit(MAX_TRIGGERS * MAX_PATTERN_DFA_BYTES)
        .build()
}

/// One match: which trigger, where, and what it matched.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TriggerHit {
    /// The id rather than a borrow, because a hit outlives the set it came from: it
    /// crosses to the interface, and the user may have edited their triggers by the
    /// time anyone looks at it.
    pub trigger_id: String,
    pub trigger_name: String,
    /// Index into the [`CompiledTriggers`] that produced this hit, for the caller
    /// that still holds it and wants the trigger's actions in O(1).
    pub trigger_index: usize,
    /// 1-based, counted over the same text `block_output` returns — `strip_ansi` of
    /// the whole output, split on `\n`. That equality is the whole value of the
    /// number: it is what the gutter in `BlocksPanel` draws against, so a hit that
    /// counted differently would point at the wrong row.
    ///
    /// Counted from the first byte this scanner was fed, so one scanner per Block.
    pub line: u32,
    /// The line the match was on, escape sequences already off and a single trailing
    /// carriage return already dropped — exactly the text the panel draws.
    pub text: String,
    /// Byte offsets of the match within `text`.
    pub start: usize,
    pub end: usize,
    /// The line was longer than the scanner reads and `text` is only its head.
    ///
    /// Said rather than implied: a highlight over a span of a line that is mostly not
    /// there is a different thing from a highlight over a whole line, and the caller
    /// cannot tell from the text.
    pub truncated: bool,
}

/// What one feed produced.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fired {
    pub hits: Vec<TriggerHit>,
    /// Matches found and not reported, because this pane had already reported
    /// [`MAX_FIRES_PER_WINDOW`] within the last second.
    ///
    /// Counted rather than dropped quietly. A number is the honest form of "there
    /// were more of these than anyone can read"; silence is the form that makes a
    /// timeline look complete when it is not.
    pub suppressed: u32,
}

impl Fired {
    pub fn is_empty(&self) -> bool {
        self.hits.is_empty() && self.suppressed == 0
    }
}

/// Per-pane state: the partial line, the partial escape sequence, and the fire rate.
///
/// The assembler is the part the spec calls "evaluated per line" and the byte stream
/// does not have. A PTY read splits anywhere — mid-line, mid-escape, mid-character —
/// so the line a trigger is evaluated against has to be rebuilt across reads, and the
/// line *number* has to survive that too.
pub struct TriggerScanner {
    strip: AnsiStrip,
    /// Displayed bytes of the line being assembled. Bytes rather than a `String`
    /// because a multi-byte character can straddle two reads; it becomes text at the
    /// newline, where the boundary is known to be safe.
    line: Vec<u8>,
    /// Reused across feeds so a chunk of output does not allocate.
    stripped: Vec<u8>,
    /// The line number the buffer will be reported as, 1-based.
    next_line: u32,
    /// This line passed [`MAX_LINE_BYTES`]: its head has already been evaluated and
    /// the rest is being discarded until the newline.
    overflowed: bool,
    fired_in_window: u32,
    window_started: Instant,
}

impl Default for TriggerScanner {
    fn default() -> Self {
        Self::new()
    }
}

impl TriggerScanner {
    pub fn new() -> Self {
        Self {
            strip: AnsiStrip::new(),
            line: Vec::new(),
            stripped: Vec::new(),
            next_line: 1,
            overflowed: false,
            fired_in_window: 0,
            window_started: Instant::now(),
        }
    }

    /// Feed one read of raw PTY bytes.
    ///
    /// `triggers` is an argument rather than a field so a user editing their triggers
    /// mid-command changes what fires next without restarting the line count. An empty
    /// set still costs the assembler: the alternative is line numbers that skip the
    /// output that arrived while nothing was watching. A caller that would rather pay
    /// nothing can check [`CompiledTriggers::is_empty`] and not call this at all,
    /// knowing the numbering restarts when it resumes.
    pub fn feed(&mut self, triggers: &CompiledTriggers, chunk: &[u8]) -> Fired {
        let mut fired = Fired::default();

        // Taken out and put back so the stripper can borrow it mutably while `self`
        // is borrowed for the line state.
        let mut stripped = std::mem::take(&mut self.stripped);
        stripped.clear();
        self.strip.feed(chunk, &mut stripped);

        let mut rest: &[u8] = &stripped;
        while let Some(nl) = memchr::memchr(b'\n', rest) {
            let (head, tail) = rest.split_at(nl);
            rest = &tail[1..];

            if self.overflowed {
                // The head of this line was evaluated when it passed the cap. The rest
                // is discarded rather than buffered, so one line without a newline
                // cannot grow the scanner without bound.
            } else if self.line.is_empty() && head.len() <= MAX_LINE_BYTES {
                // The whole line is already contiguous in `stripped`, so it is matched
                // where it lies. This is the case almost every line takes — a read
                // usually contains many complete lines — and it is what keeps the
                // assembler from copying every displayed byte a second time.
                self.evaluate(triggers, head, &mut fired, false);
            } else {
                // Either this line began in an earlier read, or it is longer than the
                // scanner reads. Both need a buffer.
                let mut line = std::mem::take(&mut self.line);
                let room = MAX_LINE_BYTES - line.len();
                let take = char_floor(head, head.len().min(room));
                line.extend_from_slice(&head[..take]);
                self.evaluate(triggers, &line, &mut fired, take < head.len());
                self.line = line;
            }

            self.line.clear();
            self.overflowed = false;
            // Saturating rather than wrapping: a pane left open long enough to
            // overflow a u32 of lines should report the last number forever rather
            // than start again at one, which would point every later hit at the top.
            self.next_line = self.next_line.saturating_add(1);
        }

        // What is left has no newline yet and belongs to the next read.
        if !self.overflowed {
            let room = MAX_LINE_BYTES - self.line.len();
            if rest.len() >= room {
                let take = char_floor(rest, room);
                let mut line = std::mem::take(&mut self.line);
                line.extend_from_slice(&rest[..take]);
                self.evaluate(triggers, &line, &mut fired, true);
                self.line = line;
                self.overflowed = true;
            } else {
                self.line.extend_from_slice(rest);
            }
        }

        self.stripped = stripped;
        fired
    }

    /// Start counting lines from 1 again, keeping everything else.
    ///
    /// A line number is only worth reporting if it points at a row someone can find,
    /// and the only numbering anyone can find is `block_output`'s: line 1 is the first
    /// line of one Block's output. A scanner lives as long as its pane and outlives
    /// every Block in it, so the count has to be restarted where a Block starts —
    /// [`BlockBuilder::start_command`](crate::BlockBuilder) is the caller.
    ///
    /// The partial line goes with it, because bytes buffered before a command started
    /// are the prompt it was typed at rather than its output. The fire budget and the
    /// escape-sequence state deliberately stay: the budget is a rate for the whole
    /// pane, which a burst of short commands must not be able to reset, and the
    /// stripper has nothing pending at a marker boundary anyway.
    pub fn restart_lines(&mut self) {
        self.line.clear();
        self.overflowed = false;
        self.next_line = 1;
    }

    /// Evaluate whatever is left in the buffer as a final line.
    ///
    /// Output does not have to end with a newline — `printf 'error: no'` does not —
    /// and a trigger that missed the last line of a command because of that would be
    /// wrong in exactly the case people notice.
    pub fn finish(&mut self, triggers: &CompiledTriggers) -> Fired {
        let mut fired = Fired::default();
        if !self.line.is_empty() && !self.overflowed {
            let line = std::mem::take(&mut self.line);
            self.evaluate(triggers, &line, &mut fired, false);
            self.line = line;
        }
        self.line.clear();
        self.overflowed = false;
        fired
    }

    /// Match one assembled line. `line` is displayed bytes with no newline on it.
    fn evaluate(
        &mut self,
        triggers: &CompiledTriggers,
        line: &[u8],
        fired: &mut Fired,
        truncated: bool,
    ) {
        if triggers.is_empty() {
            return;
        }

        // A trailing carriage return is the terminal's line ending, not a character of
        // the line. `BlocksPanel` drops it before drawing, and `error:$` has to mean
        // what the reader sees rather than what the byte stream contains.
        let mut bytes: &[u8] = line;
        if bytes.last() == Some(&b'\r') {
            bytes = &bytes[..bytes.len() - 1];
        }
        // Borrowed while it is valid UTF-8, which nearly every line is. Owning it
        // before knowing whether anything matched would be an allocation per line of
        // every pane.
        let text = String::from_utf8_lossy(bytes);

        let matches = triggers.set.matches(&text);
        for index in matches.iter() {
            let Some(entry) = triggers.entries.get(index) else {
                continue;
            };
            // `RegexSet` and `Regex` agree on what matches, so this always finds
            // something; `let else` rather than an unwrap because a hit is not worth a
            // panic that would take the window with it.
            let Some(m) = entry.regex.find(&text) else {
                continue;
            };
            if !self.allow_fire() {
                fired.suppressed += 1;
                continue;
            }
            fired.hits.push(TriggerHit {
                trigger_id: entry.trigger.id.clone(),
                trigger_name: entry.trigger.name.clone(),
                trigger_index: index,
                line: self.next_line,
                text: text.to_string(),
                start: m.start(),
                end: m.end(),
                truncated,
            });
        }
    }

    /// Whether this pane may report one more match right now.
    fn allow_fire(&mut self) -> bool {
        let now = Instant::now();
        if now.duration_since(self.window_started) >= FIRE_WINDOW {
            self.window_started = now;
            self.fired_in_window = 0;
        }
        if self.fired_in_window >= MAX_FIRES_PER_WINDOW {
            return false;
        }
        self.fired_in_window += 1;
        true
    }
}

/// The largest offset no greater than `n` that is not inside a UTF-8 character.
///
/// A line cut at [`MAX_LINE_BYTES`] can land in the middle of one, and
/// `from_utf8_lossy` would turn its remains into a replacement character sitting at
/// the end of the text a highlight is measured against.
fn char_floor(bytes: &[u8], n: usize) -> usize {
    // A continuation byte is `0b10xxxxxx`, and at most three of them precede a
    // leading byte, so this steps back at most three times.
    let mut i = n;
    while i > 0 && i < bytes.len() && (bytes[i] & 0xC0) == 0x80 {
        i -= 1;
    }
    // Reaching zero means the bytes were not valid UTF-8 to begin with. Cutting where
    // asked and letting `from_utf8_lossy` mark it is more honest than taking nothing.
    if i == 0 {
        n
    } else {
        i
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::strip_ansi;

    fn set(patterns: &[&str]) -> CompiledTriggers {
        let triggers: Vec<Trigger> = patterns
            .iter()
            .enumerate()
            .map(|(i, p)| Trigger::new(format!("trigger {i}"), *p))
            .collect();
        let (compiled, problems) = CompiledTriggers::compile(&triggers);
        assert!(problems.is_empty(), "unexpected problems: {problems:?}");
        compiled
    }

    /// Feed a whole output in one read and collect everything that fired.
    fn scan_all(compiled: &CompiledTriggers, output: &[u8]) -> Fired {
        let mut scanner = TriggerScanner::new();
        let mut fired = scanner.feed(compiled, output);
        let tail = scanner.finish(compiled);
        fired.hits.extend(tail.hits);
        fired.suppressed += tail.suppressed;
        fired
    }

    #[test]
    fn an_invalid_pattern_matches_nothing_and_is_reported_by_name() {
        // The alternative — an uncompilable pattern quietly becoming "matches
        // everything" — would make a typo in a trigger that runs a command fire on
        // every line of every build.
        let triggers = vec![
            Trigger::new("Unclosed group", "error:("),
            Trigger::new("Fine", "warning:"),
        ];
        let (compiled, problems) = CompiledTriggers::compile(&triggers);

        assert_eq!(compiled.len(), 1, "the good trigger should still be loaded");
        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].name, "Unclosed group");
        assert!(
            matches!(problems[0].trouble, TriggerTrouble::Invalid { .. }),
            "{:?}",
            problems[0].trouble
        );
        assert!(problems[0].sentence().contains("Unclosed group"));

        // And it matches nothing, including the text it was written against.
        let fired = scan_all(&compiled, b"error: something\nwarning: else\n");
        assert_eq!(fired.hits.len(), 1);
        assert_eq!(fired.hits[0].trigger_name, "Fine");
    }

    #[test]
    fn a_hits_line_number_is_the_line_the_panel_would_number() {
        // `block_output` returns `strip_ansi(output)` and `BlocksPanel` numbers its
        // `split("\n")` from 1. A hit that counted anything else — raw lines, lines
        // before stripping, 0-based — would draw its highlight on the wrong row.
        let raw = "\x1b[1mCompiling\x1b[0m thing v0.1.0\n\
                   \x1b]0;cargo build\x07   Compiling other v0.2.0\n\
                   \x1b[1m\x1b[31merror[E0308]\x1b[0m: mismatched types\n\
                   \x1b[1m\x1b[34m  -->\x1b[0m src/lib.rs:9:5\n";
        let compiled = set(&[r"^error\[E\d+\]:"]);
        let fired = scan_all(&compiled, raw.as_bytes());

        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits);
        let hit = &fired.hits[0];

        let stripped = strip_ansi(raw);
        let panel: Vec<&str> = stripped.split('\n').collect();
        let expected = panel
            .iter()
            .position(|l| l.starts_with("error[E0308]"))
            .expect("the stripped output should contain the error line")
            + 1;
        assert_eq!(hit.line as usize, expected);
        assert_eq!(hit.text, panel[expected - 1]);
        assert_eq!(&hit.text[hit.start..hit.end], "error[E0308]:");
    }

    #[test]
    fn a_line_delivered_across_three_feeds_fires_once() {
        // The PTY splits where the kernel filled the buffer, not where the output has
        // meaning. A scanner that evaluated each read would both miss this match and,
        // for a pattern that matched a prefix, report it once per read.
        let compiled = set(&["error: disk full"]);
        let mut scanner = TriggerScanner::new();

        let mut hits = Vec::new();
        for part in ["fine\nerr", "or: disk f", "ull\ndone\n"] {
            hits.extend(scanner.feed(&compiled, part.as_bytes()).hits);
        }
        hits.extend(scanner.finish(&compiled).hits);

        assert_eq!(hits.len(), 1, "{hits:?}");
        assert_eq!(hits[0].line, 2);
        assert_eq!(hits[0].text, "error: disk full");
    }

    #[test]
    fn an_escape_sequence_split_across_feeds_does_not_shift_the_line_number() {
        // The failure this guards: a CSI split across two reads, the second half
        // treated as text, and every line number after it off by however many
        // newlines the machine misread. Split inside the sequence *and* inside its
        // parameters, which is where a one-shot stripper has no state to keep.
        let raw = "first\n\x1b[1;31msecond\x1b[0m\nerror: third\n";
        let compiled = set(&["^error:"]);

        // Every possible split point, so this cannot pass by luck of one boundary.
        let bytes = raw.as_bytes();
        for cut in 1..bytes.len() {
            let mut scanner = TriggerScanner::new();
            let mut hits = scanner.feed(&compiled, &bytes[..cut]).hits;
            hits.extend(scanner.feed(&compiled, &bytes[cut..]).hits);
            hits.extend(scanner.finish(&compiled).hits);

            assert_eq!(hits.len(), 1, "split at {cut}: {hits:?}");
            assert_eq!(hits[0].line, 3, "split at {cut} shifted the line number");
            assert_eq!(hits[0].text, "error: third", "split at {cut}");
        }
    }

    #[test]
    fn a_line_past_the_scan_limit_fires_once_and_says_it_was_truncated() {
        // A minified bundle or a `cat` of one-line JSON is a single line of arbitrary
        // length. The head is scanned once; the tail is discarded rather than
        // re-scanned, so a matching line cannot fire per kilobyte.
        let compiled = set(&["MARKER"]);
        let mut line = String::from("MARKER ");
        line.push_str(&"x".repeat(MAX_LINE_BYTES * 3));
        line.push_str(" MARKER\n");

        let fired = scan_all(&compiled, line.as_bytes());
        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits.len());
        assert!(fired.hits[0].truncated, "a partial line must say so");
        assert_eq!(fired.hits[0].line, 1);
        assert!(fired.hits[0].text.len() <= MAX_LINE_BYTES);

        // And the next line is still numbered 2, not "however many kilobytes later".
        let mut with_next = line.clone();
        with_next.push_str("MARKER again\n");
        let after = scan_all(&compiled, with_next.as_bytes());
        assert_eq!(after.hits.len(), 2);
        assert_eq!(after.hits[1].line, 2);
        assert!(!after.hits[1].truncated);
    }

    #[test]
    fn an_over_long_line_arriving_in_small_reads_is_still_only_evaluated_once() {
        // The other half of the cap: a line does not have to be over-long in one read
        // to be over-long. Fed 512 bytes at a time, the buffer crosses the limit
        // part-way through a read, and the tail of it must be dropped rather than
        // pushing the head out and re-matching.
        let compiled = set(&["MARKER"]);
        let mut line = String::from("MARKER ");
        line.push_str(&"x".repeat(MAX_LINE_BYTES * 3));
        line.push_str(" MARKER\nafter\n");

        let mut scanner = TriggerScanner::new();
        let mut hits = Vec::new();
        for slice in line.as_bytes().chunks(512) {
            hits.extend(scanner.feed(&compiled, slice).hits);
        }
        hits.extend(scanner.finish(&compiled).hits);

        assert_eq!(hits.len(), 1, "{hits:?}");
        assert!(hits[0].truncated);
        assert_eq!(hits[0].line, 1);
        assert!(hits[0].text.len() <= MAX_LINE_BYTES);
    }

    #[test]
    fn cutting_an_over_long_line_does_not_cut_a_character_in_half() {
        // The text a highlight is measured against must not end in a replacement
        // character the output never contained.
        let compiled = set(&["^日本"]);
        let mut line = String::from("日本語");
        // Three-byte characters, so a cut at a power-of-two limit lands inside one.
        while line.len() < MAX_LINE_BYTES * 2 {
            line.push('あ');
        }
        line.push('\n');

        let fired = scan_all(&compiled, line.as_bytes());
        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits.len());
        assert!(fired.hits[0].truncated);
        assert!(
            !fired.hits[0].text.contains('\u{FFFD}'),
            "the cut produced a replacement character"
        );
    }

    #[test]
    fn a_pattern_anchored_to_the_start_of_a_line_matches_through_colour() {
        // The reason this engine is in `block-engine` and not one crate down. `cargo`
        // writes `\x1b[1m\x1b[31merror` and a user writing `^error` means the word
        // they can see.
        let compiled = set(&["^error"]);
        let fired = scan_all(&compiled, b"\x1b[1m\x1b[31merror\x1b[0m: bad\n");
        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits);
        assert_eq!(fired.hits[0].text, "error: bad");
    }

    #[test]
    fn a_line_ending_in_crlf_still_matches_an_end_anchor() {
        // `BlocksPanel` drops a trailing carriage return before drawing, so `done$`
        // has to mean the end of the line as read rather than the byte before the
        // line feed.
        let compiled = set(&["done$"]);
        let fired = scan_all(&compiled, b"build done\r\nnext\r\n");
        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits);
        assert_eq!(fired.hits[0].text, "build done");
    }

    #[test]
    fn the_last_line_of_output_without_a_newline_still_fires() {
        // `printf 'error: no newline'` is output. A trigger that only ever saw
        // completed lines would miss the final line of a great many commands.
        let compiled = set(&["^error:"]);
        let mut scanner = TriggerScanner::new();
        assert!(scanner
            .feed(&compiled, b"ok\nerror: no newline")
            .hits
            .is_empty());
        let tail = scanner.finish(&compiled);
        assert_eq!(tail.hits.len(), 1);
        assert_eq!(tail.hits[0].line, 2);
        assert_eq!(tail.hits[0].text, "error: no newline");
    }

    #[test]
    fn a_trigger_matching_every_line_is_capped_and_says_how_many_it_dropped() {
        // The cliff the spec asks not to leave unstated: a trigger on a word every
        // line contains, against a build log, would otherwise allocate a hit per line
        // and hand the interface a list nobody can read.
        let compiled = set(&["line"]);
        let flood: String = (0..MAX_FIRES_PER_WINDOW as usize + 500)
            .map(|i| format!("line {i}\n"))
            .collect();

        let fired = scan_all(&compiled, flood.as_bytes());
        assert_eq!(fired.hits.len(), MAX_FIRES_PER_WINDOW as usize);
        assert_eq!(fired.suppressed, 500);
        // What got through is the *start* of the flood, so the first thing that went
        // wrong is what is reported rather than the last.
        assert_eq!(fired.hits[0].line, 1);
    }

    #[test]
    fn a_hit_finds_the_trigger_it_names_and_not_the_one_beside_it() {
        // What a caller holding a hit does with it — whether it asked to capture, to run
        // something, to start a Thread — is read off the trigger this returns, so the
        // wrong one is the wrong action performed on somebody's behalf. Disabled
        // triggers are not in the set at all, which is what makes the index and the id
        // disagree in the first place.
        let mut off = Trigger::new("Off", "warning:");
        off.enabled = false;
        let wanted =
            Trigger::new("Rust error", "^error:").with_actions(vec![TriggerAction::Capture]);
        let other = Trigger::new("Port in use", "EADDRINUSE");
        let (compiled, problems) =
            CompiledTriggers::compile(&[off.clone(), wanted.clone(), other.clone()]);
        assert!(problems.is_empty());

        let found = compiled
            .trigger_by_id(&wanted.id)
            .expect("it is in the set");
        assert_eq!(found.name, "Rust error");
        assert_eq!(found.actions, vec![TriggerAction::Capture]);
        // A trigger the user switched off is not in the set, and answering with the one
        // that happens to sit at its index would be worse than answering nothing.
        assert!(compiled.trigger_by_id(&off.id).is_none());
        assert!(compiled.trigger_by_id("no such id").is_none());
    }

    #[test]
    fn only_the_run_actions_become_commands_and_they_keep_their_order() {
        // The list this returns is submitted at a prompt, so anything that got into it
        // by mistake is a command somebody's shell runs. Order matters because the
        // caller runs them as a sequence that stops at the first failure.
        let trigger = Trigger::new("Rust error", "^error:").with_actions(vec![
            TriggerAction::Notify,
            TriggerAction::Run {
                command: "cargo fmt".to_string(),
            },
            TriggerAction::Capture,
            TriggerAction::Run {
                command: "cargo check".to_string(),
            },
            TriggerAction::StartThread {
                prompt: "look at this".to_string(),
                attach_output: false,
            },
        ]);
        assert_eq!(trigger.run_commands(), vec!["cargo fmt", "cargo check"]);

        // Empty means "this match asks for nothing to be run" — the answer every
        // notify-only trigger gives, and the one the caller acts on.
        assert!(Trigger::new("Quiet", "warning:")
            .with_actions(vec![TriggerAction::Notify])
            .run_commands()
            .is_empty());
    }

    #[test]
    fn a_thread_start_carries_its_own_consent_rather_than_being_filtered_out() {
        // The one action that can send text off the machine, so the caller has to be
        // able to tell "this trigger asked and said no" from "this trigger did not ask".
        // Reading only the opted-in ones here would collapse the two into silence.
        let trigger = Trigger::new("Rust error", "^error:").with_actions(vec![
            TriggerAction::Notify,
            TriggerAction::StartThread {
                prompt: "This build failed. Find the cause.".to_string(),
                attach_output: true,
            },
            TriggerAction::Run {
                command: "cargo check".to_string(),
            },
            TriggerAction::StartThread {
                prompt: "And say nothing else.".to_string(),
                attach_output: false,
            },
        ]);

        assert_eq!(
            trigger.thread_starts(),
            vec![
                ThreadStart {
                    prompt: "This build failed. Find the cause.",
                    attach_output: true,
                },
                ThreadStart {
                    prompt: "And say nothing else.",
                    attach_output: false,
                },
            ]
        );
        // And the two lists do not leak into each other: a prompt is not a command.
        assert_eq!(trigger.run_commands(), vec!["cargo check"]);
        assert!(Trigger::new("Quiet", "warning:")
            .with_actions(vec![TriggerAction::Notify])
            .thread_starts()
            .is_empty());
    }

    #[test]
    fn a_disabled_trigger_never_fires_and_is_not_a_problem() {
        let mut off = Trigger::new("Off", "error:");
        off.enabled = false;
        let (compiled, problems) = CompiledTriggers::compile(&[off]);
        assert!(compiled.is_empty());
        assert!(problems.is_empty(), "switched off is not a fault");
        assert!(scan_all(&compiled, b"error: x\n").hits.is_empty());
    }

    #[test]
    fn an_empty_pattern_is_refused_rather_than_matching_every_line() {
        let (compiled, problems) = CompiledTriggers::compile(&[Trigger::new("Blank", "")]);
        assert!(compiled.is_empty());
        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].trouble, TriggerTrouble::Empty);
        assert!(problems[0].sentence().contains("every line"));
    }

    #[test]
    fn a_run_with_no_command_line_is_refused_rather_than_pressing_return() {
        // A box ticked in Settings before the field beside it was filled in, or `run = ""`
        // in a committed file. Nothing downstream can tell this from a real command: it is
        // one line of shell input, so it counts as one command, matches no deny rule, is
        // low risk, and arrives at the prompt of whichever pane matched as a bare Return.
        // Then the run waits ten minutes for a Block whose command is the empty string.
        let half = Trigger::new("Half written", "^error:").with_actions(vec![TriggerAction::Run {
            command: "   ".to_string(),
        }]);
        let (compiled, problems) = CompiledTriggers::compile(&[half]);

        assert!(
            compiled.is_empty(),
            "a trigger with nothing to run compiled"
        );
        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].trouble, TriggerTrouble::RunWithoutCommand);
        // Named, so it reads as a trigger that is stored and not running rather than as
        // one that silently does nothing.
        assert!(problems[0].sentence().contains("Half written"));
        assert!(problems[0].sentence().contains("bare Return"));
    }

    #[test]
    fn a_thread_with_no_prompt_is_refused_for_the_same_reason() {
        let half = Trigger::new("Half written", "^error:").with_actions(vec![
            TriggerAction::StartThread {
                prompt: String::new(),
                attach_output: true,
            },
        ]);
        let (compiled, problems) = CompiledTriggers::compile(&[half]);

        assert!(compiled.is_empty());
        assert_eq!(problems[0].trouble, TriggerTrouble::ThreadWithoutPrompt);
        assert!(problems[0]
            .sentence()
            .contains("whole of what would be sent"));
    }

    #[test]
    fn an_action_with_no_text_takes_only_its_own_trigger_down() {
        // The rest of the set goes on matching, which is the rule every other per-trigger
        // fault here follows: one half-written row must not switch off the four beside it.
        let half = Trigger::new("Half written", "^error:").with_actions(vec![TriggerAction::Run {
            command: String::new(),
        }]);
        let fine = Trigger::new("Fine", "warning:").with_actions(vec![TriggerAction::Capture]);
        let (compiled, problems) = CompiledTriggers::compile(&[half, fine]);

        assert_eq!(compiled.len(), 1);
        assert_eq!(problems.len(), 1);
        assert_eq!(scan_all(&compiled, b"warning: unused\n").hits.len(), 1);
        assert!(scan_all(&compiled, b"error: gone\n").hits.is_empty());
    }

    #[test]
    fn a_pattern_past_the_length_cap_is_refused_by_name() {
        let long = "a".repeat(MAX_PATTERN_BYTES + 1);
        let (compiled, problems) = CompiledTriggers::compile(&[Trigger::new("Pasted", long)]);
        assert!(compiled.is_empty());
        assert_eq!(
            problems[0].trouble,
            TriggerTrouble::TooLong {
                bytes: MAX_PATTERN_BYTES + 1,
                limit: MAX_PATTERN_BYTES,
            }
        );
    }

    #[test]
    fn a_pattern_that_would_compile_into_an_enormous_program_is_refused_by_name() {
        // Eleven bytes of pattern, and without a size limit an arbitrarily large
        // compiled program. This is the case the byte-length cap cannot catch, and
        // the reason `build_one` sets one.
        let (compiled, problems) =
            CompiledTriggers::compile(&[Trigger::new("Greedy", "a{4000000}")]);
        assert!(compiled.is_empty(), "the greedy pattern compiled anyway");
        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].name, "Greedy");
        assert!(
            matches!(problems[0].trouble, TriggerTrouble::Invalid { .. }),
            "{:?}",
            problems[0].trouble
        );
    }

    #[test]
    fn a_pattern_that_would_hang_a_backtracking_engine_finishes_on_the_hottest_path() {
        // `(a+)+!$` is the textbook catastrophic pattern: the number of ways a run of
        // `a`s can be divided between the two quantifiers is exponential in its length,
        // and a backtracking engine tries them all before it can report a run with no
        // `!` after it as a non-match. Over the 8 KiB this scanner evaluates that is
        // 2^8192 attempts — which is not "slow", it is a pane that never delivers
        // another byte, on a path that runs unattended. The cap is no defence either:
        // 8 KiB is already past any number that finishes.
        //
        // Rust's `regex` compiles to an automaton and has no backtracking to do. The
        // claim here is not that the pattern is refused — a user may write it and it
        // compiles, as `CompiledTriggers` accepting it below shows — but that it is
        // *run*, on the path every byte of every pane takes, and answers.
        let compiled = set(&[r"(a+)+!$"]);

        // The non-match, on a line far past MAX_LINE_BYTES: a minified bundle or a
        // `cat` of one-line JSON already has this shape, so it is not a line a trigger
        // author can decline to be handed.
        let mut miss = "a".repeat(100_000);
        miss.push('\n');
        // And the match, where the engine has to cross the whole run rather than
        // reject it on the last byte. Sized to end one byte inside the cap so the `!`
        // is within the part the scanner evaluates.
        let mut hit = "a".repeat(MAX_LINE_BYTES - 2);
        hit.push_str("!\n");

        let started = Instant::now();
        let missed = scan_all(&compiled, miss.as_bytes());
        let matched = scan_all(&compiled, hit.as_bytes());
        let elapsed = started.elapsed();

        // The answers, not merely that they arrived: a test that only timed the calls
        // would pass just as happily against a scanner that had stopped looking.
        assert!(missed.hits.is_empty(), "{:?}", missed.hits);
        assert_eq!(missed.suppressed, 0);
        assert_eq!(matched.hits.len(), 1, "{:?}", matched.hits);
        assert_eq!(matched.hits[0].start, 0);
        assert_eq!(matched.hits[0].end, MAX_LINE_BYTES - 1);

        // Two seconds for both. Together they measure around 0.3 ms on a debug build
        // here, so the bound carries three orders of magnitude of headroom — enough
        // that a loaded machine cannot fail it, and still a finite number, which is
        // the only property a backtracking engine would miss.
        const NO_HANG: Duration = Duration::from_secs(2);
        assert!(
            elapsed < NO_HANG,
            "the scanner took {elapsed:?} on a catastrophic pattern"
        );
    }

    #[test]
    fn only_the_first_fifty_triggers_compile_and_the_rest_are_named() {
        // The cap is what makes the published throughput a description of the worst
        // set a user can build rather than of a set they might exceed.
        let triggers: Vec<Trigger> = (0..MAX_TRIGGERS + 3)
            .map(|i| Trigger::new(format!("t{i}"), format!("marker-{i}")))
            .collect();
        let (compiled, problems) = CompiledTriggers::compile(&triggers);

        assert_eq!(compiled.len(), MAX_TRIGGERS);
        assert_eq!(problems.len(), 3);
        assert_eq!(problems[0].name, format!("t{MAX_TRIGGERS}"));
        assert!(problems.iter().all(|p| p.trouble
            == TriggerTrouble::OverCap {
                limit: MAX_TRIGGERS
            }));
    }

    #[test]
    fn fifty_triggers_are_all_reachable_on_the_line_that_matches_them() {
        // `RegexSet` reports which patterns matched; the hit has to name the right
        // one. An off-by-one between the set's indices and `entries` would attach
        // every hit to a trigger the user did not write.
        let patterns: Vec<String> = (0..MAX_TRIGGERS)
            .map(|i| format!("marker-{i}\\b"))
            .collect();
        let refs: Vec<&str> = patterns.iter().map(|s| s.as_str()).collect();
        let compiled = set(&refs);

        for i in 0..MAX_TRIGGERS {
            let line = format!("noise marker-{i} noise\n");
            let fired = scan_all(&compiled, line.as_bytes());
            assert_eq!(fired.hits.len(), 1, "marker-{i}: {:?}", fired.hits);
            assert_eq!(fired.hits[0].trigger_name, format!("trigger {i}"));
            assert_eq!(fired.hits[0].trigger_index, i);
            assert_eq!(
                compiled.trigger(fired.hits[0].trigger_index).map(|t| &t.id),
                Some(&fired.hits[0].trigger_id)
            );
        }
    }

    #[test]
    fn a_multibyte_character_split_across_feeds_is_not_mangled() {
        // The line buffer holds bytes rather than text precisely so this works: a
        // three-byte character cut in half by a read must arrive whole in the hit.
        let compiled = set(&["日本語"]);
        let raw = "start\n日本語 テスト\ndone\n".as_bytes();
        for cut in 1..raw.len() {
            let mut scanner = TriggerScanner::new();
            let mut hits = scanner.feed(&compiled, &raw[..cut]).hits;
            hits.extend(scanner.feed(&compiled, &raw[cut..]).hits);
            hits.extend(scanner.finish(&compiled).hits);
            assert_eq!(hits.len(), 1, "split at {cut}: {hits:?}");
            assert_eq!(hits[0].text, "日本語 テスト", "split at {cut}");
            assert_eq!(hits[0].line, 2, "split at {cut}");
        }
    }

    #[test]
    fn an_action_a_trigger_did_not_ask_for_is_not_on_the_hits_trigger() {
        // A hit carries no actions of its own; the caller reads them off the trigger.
        // The opt-in that lets output leave the machine lives there, on the variant
        // that needs it, so there is one place to look and one place to forget.
        let trigger = Trigger::new("Build failed", "^error:").with_actions(vec![
            TriggerAction::Highlight,
            TriggerAction::StartThread {
                prompt: "Look at this build failure".to_string(),
                attach_output: false,
            },
        ]);
        let (compiled, problems) = CompiledTriggers::compile(&[trigger]);
        assert!(problems.is_empty());

        let fired = scan_all(&compiled, b"error: nope\n");
        assert_eq!(fired.hits.len(), 1);
        let actions = &compiled
            .trigger(fired.hits[0].trigger_index)
            .expect("the hit should name a trigger in the set")
            .actions;
        assert!(actions.contains(&TriggerAction::Highlight));
        assert!(
            actions.iter().any(|a| matches!(
                a,
                TriggerAction::StartThread {
                    attach_output: false,
                    ..
                }
            )),
            "the opt-in must survive compilation unchanged: {actions:?}"
        );
    }

    #[test]
    fn restarting_the_count_numbers_the_next_line_as_the_first_of_its_block() {
        // A scanner belongs to a pane and a line number belongs to a Block, and the two
        // only agree if the count starts again where the Block does. Without this, a hit
        // on the first line a command printed would be numbered "however many lines this
        // pane has produced since it opened", which points at no row anyone can find.
        let compiled = set(&["^error:"]);
        let mut scanner = TriggerScanner::new();
        assert!(scanner
            .feed(&compiled, b"dev@mac ~ % cargo build\n")
            .hits
            .is_empty());

        scanner.restart_lines();
        let fired = scanner.feed(&compiled, b"error: mismatched types\n");
        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits);
        assert_eq!(fired.hits[0].line, 1);
    }

    #[test]
    fn restarting_the_count_drops_the_prompt_line_rather_than_prepending_it() {
        // The buffered half-line at the moment a command starts is the prompt it was
        // typed at. Carried into the Block it would join the command's first line of
        // output, and a hit's text would show the user their own prompt.
        let compiled = set(&["^error:"]);
        let mut scanner = TriggerScanner::new();
        assert!(scanner.feed(&compiled, b"dev@mac ~ % ").hits.is_empty());

        scanner.restart_lines();
        let fired = scanner.feed(&compiled, b"error: mismatched types\n");
        assert_eq!(fired.hits.len(), 1, "{:?}", fired.hits);
        assert_eq!(fired.hits[0].text, "error: mismatched types");
    }

    #[test]
    fn a_scanner_with_no_triggers_still_counts_lines() {
        // The reason `feed` does not return early on an empty set. A user who turns a
        // trigger on part-way through a build would otherwise get line numbers counted
        // from the moment they did it, pointing every hit at the wrong row.
        let none = CompiledTriggers::empty();
        let some = set(&["^error:"]);
        let mut scanner = TriggerScanner::new();

        assert!(scanner.feed(&none, b"one\ntwo\nthree\n").hits.is_empty());
        let fired = scanner.feed(&some, b"error: fourth\n");
        assert_eq!(fired.hits.len(), 1);
        assert_eq!(fired.hits[0].line, 4);
    }
}
