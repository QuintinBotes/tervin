//! A project's own Tervin Rules: `.tervin/policy.yaml` (spec 006 US3, #101).
//!
//! The file arrives with `git clone` and is written by whoever can write the repository, an
//! agent included. So what it may do is split by effect. A rule that denies or asks can only
//! hold more back, and is in force as soon as the file is read. A rule that allows is in force
//! only while the person has approved the file's exact bytes in Settings; the approval is kept
//! against the file's digest, and a read that finds other bytes deletes it.
//!
//! Every rule is scoped to the project's canonical root ([`rules_engine::PolicyRule::within`]),
//! so one repository's rules never decide what happens in another.

use crate::commands::CommandError;
use crate::recorder::Recorder;
use crate::state::AppState;
use rules_engine::{Effect, Pattern, PolicyRule, RuleSource, RulesEngine};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::SeqCst;

/// The `kv` key a project's approval is kept under, before [`crate::state::consent_key`].
pub const APPROVAL_PREFIX: &str = "rules.project:";
/// A project rule's id, before its position in the file.
pub const ID_PREFIX: &str = "project:policy.yaml#";
/// Most rules read from one file: one screen of rows is what a person can be shown to approve.
pub const MAX_FILE_RULES: usize = 64;
/// Who the audit names for a change the file made.
const ACTOR: &str = "project";
const FILE: &str = ".tervin/policy.yaml";
const NOT_TEXT: &str = "the project's path is not UTF-8 text, so its rules are not read";

/// One process's reads and answers in order, so a read taken before an answer can never put
/// its older set in force after the answer's.
static TURN: parking_lot::Mutex<()> = parking_lot::const_mutex(());
/// Counts the times [`meet`] put a rule in force, so a reload meanwhile knows its file may be older.
static MET: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    rules: Vec<Entry>,
}

/// One rule as the file writes it. Every key is named, so a key Tervin does not read, such as
/// `enabled`, refuses the file rather than being ignored.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    name: String,
    #[serde(rename = "match")]
    kind: String,
    #[serde(default)]
    command: Option<String>,
    #[serde(default)]
    prefix: Option<String>,
    #[serde(default)]
    program: Option<String>,
    #[serde(default)]
    pattern: Option<String>,
    /// A request over the control socket, for `match: control` (spec 040 Part C).
    #[serde(default)]
    request: Option<String>,
    effect: Effect,
    #[serde(default)]
    reason: Option<String>,
}

impl Entry {
    fn pattern(&mut self) -> Result<Pattern, String> {
        let (text, pattern): (_, fn(String) -> Pattern) = match self.kind.as_str() {
            "exact" => (self.command.take(), |command| Pattern::Exact { command }),
            "prefix" => (self.prefix.take(), |prefix| Pattern::Prefix { prefix }),
            "program" => (self.program.take(), |program| Pattern::Program { program }),
            "regex" => (self.pattern.take(), |pattern| Pattern::Regex { pattern }),
            "control" => (self.request.take(), |request| Pattern::Control { request }),
            other => {
                return Err(format!(
                    "`match: {other}` is not one of exact, prefix, program, regex or control"
                ))
            }
        };
        let extra = [
            &self.command,
            &self.prefix,
            &self.program,
            &self.pattern,
            &self.request,
        ];
        if extra.iter().any(|v| v.is_some()) {
            return Err(format!("`match: {}` takes only its own key", self.kind));
        }
        text.map(pattern)
            .ok_or_else(|| format!("`match: {}` needs its text", self.kind))
    }
}

/// A rule's id: its position in the file and the project it speaks for, so two projects' rules
/// never share one.
fn rule_id(n: usize, root: &str) -> String {
    format!("{ID_PREFIX}{n}@{root}")
}

/// The file's rules, each scoped to `root`, or why the whole file is refused.
pub fn parse(text: &str, root: &str) -> Result<Vec<PolicyRule>, String> {
    let file: File = serde_norway::from_str(text).map_err(|e| e.to_string())?;
    if file.rules.len() > MAX_FILE_RULES {
        return Err(format!(
            "it holds {} rules, and Tervin reads at most {MAX_FILE_RULES} from one file, so none \
             were loaded",
            file.rules.len()
        ));
    }
    file.rules
        .into_iter()
        .enumerate()
        .map(|(i, mut entry)| {
            let n = i + 1;
            let pattern = entry.pattern().map_err(|why| format!("rule {n}: {why}"))?;
            // Read exactly as a rule typed in Settings is, a program by its name included; the
            // window's only refusal not taken here is that it adds denies alone.
            let draft = crate::commands::RuleDraft {
                name: entry.name,
                pattern,
                effect: Effect::Deny,
                reason: entry.reason,
            };
            let mut rule = crate::commands::rule_from_draft(draft)
                .map_err(|refusal| format!("rule {n}: {}", refusal.message))?;
            rule.effect = entry.effect;
            rule.id = rule_id(n, root);
            rule.source = RuleSource::Project;
            rule.within = Some(root.to_string());
            Ok(rule)
        })
        .collect()
}

/// What Settings shows of the file, read for this answer. `problem` is why what is in force is
/// not what was read, when a record could not be written.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ProjectPolicy {
    Absent {
        root: PathBuf,
        path: PathBuf,
        problem: Option<String>,
    },
    /// Not read or not parsed: no rule from it is in force.
    Unusable {
        root: PathBuf,
        path: PathBuf,
        reason: String,
        problem: Option<String>,
    },
    Read {
        root: PathBuf,
        path: PathBuf,
        /// The text and its digest are one read, so approving the digest approves the text.
        text: String,
        digest: String,
        rules: Vec<PolicyRule>,
        /// Whether these bytes are approved, which is what puts an allow rule in force.
        approved: bool,
        problem: Option<String>,
    },
}

fn approval_key(root: &Path) -> String {
    format!("{APPROVAL_PREFIX}{}", crate::state::consent_key(root))
}

/// The project's canonical root, and its text: a root that is not UTF-8 has no text a rule
/// can be scoped to without two roots sharing it, so it gets no rules.
fn place(root: &Path) -> (PathBuf, Option<String>) {
    let root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let text = root.to_str().map(str::to_string);
    (root, text)
}

/// The file's text, its digest and its rules, as one read.
type Reading = (String, String, Vec<PolicyRule>);

/// The file at `root` now, parsed, with its digest.
fn read_now(root: &Path, within: &str) -> Option<Result<Reading, String>> {
    block_engine::workspace_dir::policy(root).map(|read| {
        read.map_err(|problem| problem.sentence()).and_then(|file| {
            parse(&file.text, within)
                .map(|rules| (file.text, file.digest, rules))
                .map_err(|why| format!("{FILE} cannot be used: {why}."))
        })
    })
}

/// The rules in `root`'s file, or why it is refused, for a listing: nothing is put in force and
/// nothing is recorded, which is [`reload`]'s. `None` is no file.
pub fn listed(root: &Path) -> Option<Result<Vec<PolicyRule>, String>> {
    let (root, within) = place(root);
    match within {
        Some(within) => read_now(&root, &within).map(|read| read.map(|(_, _, rules)| rules)),
        None => block_engine::workspace_dir::policy(&root).map(|_| Err(NOT_TEXT.into())),
    }
}

/// Read `root`'s file and put what it may put in force, replacing what it had before.
///
/// An approval kept for other bytes is deleted first, with its audit row in one transaction.
/// The set changes only after an audit row naming it is written; a row that cannot be written
/// leaves the set as it was, and `problem` says so.
pub fn reload(state: &AppState, root: &Path) -> ProjectPolicy {
    let _turn = TURN.lock();
    reload_in_turn(state, root)
}

/// Most reads one reload makes of a file requests keep meeting anew: past any person's saves, and
/// an end for a file something rewrites without stopping.
const MAX_READS: usize = 16;

/// A request that meets the file meanwhile can have read a newer one than this did, so the file
/// is read until nothing was met during the read and the swap (#938).
fn reload_in_turn(state: &AppState, root: &Path) -> ProjectPolicy {
    let mut reads = 0;
    loop {
        let met = MET.load(SeqCst);
        let policy = reload_once(state, root, met);
        reads += 1;
        if MET.load(SeqCst) == met || reads == MAX_READS {
            return policy;
        }
    }
}

fn reload_once(state: &AppState, root: &Path, met: u64) -> ProjectPolicy {
    let (root, within) = place(root);
    let path = root
        .join(block_engine::workspace_dir::DIR_NAME)
        .join("policy.yaml");
    let Some(within) = within else {
        return ProjectPolicy::Unusable {
            reason: NOT_TEXT.into(),
            root,
            path,
            problem: None,
        };
    };
    let key = approval_key(&root);
    let read = read_now(&root, &within);
    let digest = match &read {
        Some(Ok((_, digest, _))) => Some(digest.as_str()),
        _ => None,
    };
    let kept = state.store.kv_get(&key).ok().flatten();
    let approved = kept.is_some() && kept.as_deref() == digest;
    let mut problems = Vec::new();
    // The app's to delete: one that opens beside `tervin agent start` can have saved a new approval
    // since this was read (#1034). It decides nothing either way, by the comment below.
    if kept.is_some() && !approved && !state.held.is_only_kept() {
        let dropped = block_engine::RecordedSetting {
            key: key.clone(),
            value: None,
            action: format!("{FILE} under {within}"),
            phase: "project_policy_approval_dropped",
            decision: "deny",
            detail: format!("{FILE} under {within} changed after it was approved."),
        };
        // Its allows are out of force whether or not this is written: an allow is vouched for
        // against the bytes on disk each time it would decide.
        if let Err(e) = state.store.record_settings_as("tervin", &[dropped]) {
            problems.push(format!(
                "The approval of {FILE} no longer matches the file, and could not be deleted: {e}."
            ));
        }
    }
    let in_force: Vec<PolicyRule> = match &read {
        Some(Ok((_, _, rules))) => rules
            .iter()
            .filter(|r| approved || r.effect != Effect::Allow)
            .cloned()
            .collect(),
        _ => Vec::new(),
    };
    if let Err(problem) = put_in_force(state, &within, in_force, met) {
        problems.push(problem);
    }
    let problem = (!problems.is_empty()).then(|| problems.join(" "));
    match read {
        None => ProjectPolicy::Absent {
            root,
            path,
            problem,
        },
        Some(Err(reason)) => ProjectPolicy::Unusable {
            root,
            path,
            reason,
            problem,
        },
        Some(Ok((text, digest, rules))) => ProjectPolicy::Read {
            root,
            path,
            text,
            digest,
            rules,
            approved,
            problem,
        },
    }
}

/// Swap `root`'s project rules for `next`, after the audit row that names them, unless a request
/// met a project since `met`, before the file `next` is from was read.
fn put_in_force(
    state: &AppState,
    root: &str,
    next: Vec<PolicyRule>,
    met: u64,
) -> Result<(), String> {
    let ours =
        |r: &PolicyRule| r.source == RuleSource::Project && r.within.as_deref() == Some(root);
    // A row a request queued can still be written after ours.
    let behind = !state.recorder.settle(std::time::Duration::ZERO);
    let detail = serde_json::to_string(&next).map_err(|e| e.to_string())?;
    let changed = state.rules.edit_rules(|set| {
        let now: Vec<&PolicyRule> = set.iter().filter(|r| ours(r)).collect();
        if now.len() == next.len() && now.iter().zip(&next).all(|(a, b)| *a == b) {
            return Ok::<_, String>(false);
        }
        if MET.load(SeqCst) != met {
            return Err(format!(
                "{FILE} kept changing while it was read, so the rules in force are unchanged."
            ));
        }
        state
            .store
            .append_audit(
                None,
                ACTOR,
                &format!("{FILE} under {root}"),
                "project_rules_loaded",
                None,
                Some("tervin"),
                None,
                None,
                Some(&detail),
            )
            .map_err(|e| {
                format!("The rules in {FILE} could not be recorded, so the ones in force are unchanged: {e}.")
            })?;
        set.retain(|r| !ours(r));
        set.extend(next);
        Ok(true)
    })?;
    // A request may have met this project meanwhile and queued its row, which the recorder can
    // write after ours although the swap put ours in force; said again behind it (#629).
    if changed && (behind || MET.load(SeqCst) != met) {
        let mut row = crate::recorder::audit_row(
            None,
            ACTOR,
            &format!("{FILE} under {root}"),
            "project_rules_loaded",
            None,
        );
        row.detail = Some(detail);
        state.recorder.queue(move |rows| rows.audit(row));
    }
    Ok(())
}

/// Approve the bytes of `root`'s file the window showed (`Some(digest)`), or withdraw an
/// approval (`None`), recorded with an audit row before the rules change. `root` is the project
/// the window read, not whichever is open when the answer arrives.
pub fn answer(
    state: &AppState,
    root: &Path,
    digest: Option<&str>,
) -> Result<ProjectPolicy, CommandError> {
    if digest.is_some() {
        // Before the turn: a fingerprint can take as long as the person does.
        crate::commands::confirm_loosening(state, "let this project's rules allow commands")?;
    }
    let _turn = TURN.lock();
    let (root, within) = place(root);
    let within = within.ok_or_else(|| {
        CommandError::new("policy_unusable", "The project's path is not UTF-8 text.")
    })?;
    let key = approval_key(&root);
    let change = match digest {
        Some(shown) => {
            let Some(Ok((text, digest, _))) = read_now(&root, &within)
                .filter(|read| matches!(read, Ok((_, now, _)) if now == shown))
            else {
                return Err(CommandError::new(
                    "consent_stale",
                    format!(
                        "{FILE} changed after you read it; read it again. Nothing was approved."
                    ),
                ));
            };
            block_engine::RecordedSetting {
                key,
                value: Some(digest),
                action: format!("{FILE} under {within}"),
                phase: "project_policy_approved",
                decision: "allow",
                detail: text,
            }
        }
        None => block_engine::RecordedSetting {
            key,
            value: None,
            action: format!("{FILE} under {within}"),
            phase: "project_policy_approval_withdrawn",
            decision: "deny",
            detail: String::new(),
        },
    };
    state.store.record_settings(&[change])?;
    Ok(reload_in_turn(state, &root))
}

/// Put in force the denies and asks of every project `ground` stands in, up to its repository's
/// root and below the home directory, as each file says them now: a Thread started in a project
/// the window never opened meets that project's (#620), and one added by hand to a file already
/// in force is met by the next line (#938).
///
/// The file is read each time rather than when its stamp moves: an edit can leave the stamp and
/// the size as they were, and the read is a small part of placing an action.
///
/// Called while a request is placed, so nothing here may wait on the database or on an edit
/// recording itself (`denial_first.rs`, #629): the approval is not read, and the audit row
/// naming the rules is queued on the recorder, ahead of the row of the decision they serve.
/// Nothing is taken out here, whether the file dropped a rule, went away or can no longer be
/// used: that is [`reload`]'s, which the window shows.
pub fn meet(rules: &RulesEngine, recorder: &Recorder, ground: &rules_engine::Ground) {
    for root in &roots(rules, ground) {
        if let Some(within) = root.to_str() {
            let _ = put_in_force_first(rules, recorder, root, within);
        }
    }
}

/// [`meet`], or why a file it would have read cannot be: a rule in it may deny the action, and
/// nobody can say (#911).
pub fn meet_all(
    rules: &RulesEngine,
    recorder: &Recorder,
    ground: &rules_engine::Ground,
) -> Result<(), String> {
    // Where the action stands decides which files speak for it, so a place that cannot be read is
    // not one with no file.
    let stands = [&ground.repository, &ground.worktree_root];
    let stands = (stands.into_iter().flatten().map(Path::new))
        .chain(ground.held_to.as_deref())
        .chain([Path::new(&ground.cwd)]);
    for place in stands {
        match std::fs::canonicalize(place) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                return Err(format!("{}: {e}", place.display()));
            }
            _ => {}
        }
    }
    for root in &roots(rules, ground) {
        let read = match root.to_str() {
            Some(within) => put_in_force_first(rules, recorder, root, within),
            None => listed(root).map_or(Ok(()), |read| read.map(drop)),
        };
        read.map_err(|why| format!("{}: {why}", root.display()))?;
    }
    Ok(())
}

/// Every directory whose rules file speaks for an action standing at `ground`.
fn roots(
    rules: &RulesEngine,
    ground: &rules_engine::Ground,
) -> std::collections::BTreeSet<PathBuf> {
    let here = std::fs::canonicalize(&ground.cwd).ok();
    let mapped = here.as_deref().and_then(|here| mapped_place(ground, here));
    // Never the home directory or above it: a project lives below them.
    let home = ground
        .home
        .as_deref()
        .and_then(|h| std::fs::canonicalize(h).ok());
    // The checkout's own files as well as its repository's: a restriction either holds is one
    // the action meets (#626 review).
    let places: Vec<&Path> = [&here, &mapped, &ground.held_to]
        .into_iter()
        .flatten()
        .map(PathBuf::as_path)
        .collect();
    // The open project and those in force speak wherever they contain the action, past where the
    // walk below stops, and to one that stands nowhere.
    let open = ground.project_root.as_deref();
    let mut roots: std::collections::BTreeSet<PathBuf> = rules
        .rules()
        .into_iter()
        .filter(|r| r.source == RuleSource::Project)
        .filter_map(|r| r.within.map(PathBuf::from))
        .chain(open.and_then(|root| std::fs::canonicalize(root).ok()))
        .filter(|root| here.is_none() || places.iter().any(|place| place.starts_with(root)))
        .collect();
    for place in places {
        for dir in place.ancestors() {
            if home.as_deref().is_some_and(|home| home.starts_with(dir)) {
                break;
            }
            roots.insert(dir.to_path_buf());
            if dir.join(".git").exists() {
                break;
            }
        }
    }
    roots
}

/// Where `here`, canonical, stands in the repository a Thread's worktree holding it was cut
/// from, whether or not that subdirectory exists there. The worktree is canonicalised as the
/// engine places it, so a linked spelling of it still maps.
fn mapped_place(ground: &rules_engine::Ground, here: &Path) -> Option<PathBuf> {
    let worktree = std::fs::canonicalize(ground.worktree_root.as_deref()?).ok()?;
    let inside = here.strip_prefix(worktree).ok()?;
    Some(
        std::fs::canonicalize(ground.repository.as_deref()?)
            .ok()?
            .join(inside),
    )
}

/// Whether `cwd`, inside the checkout `theirs`, meets the same rules files as the same place in
/// `ours`. A Thread's own worktree can hold a rule nobody committed, which it is held to and a
/// checkout cut from its last commit is not (#915).
pub fn same_files(theirs: &Path, cwd: &Path, ours: &Path) -> bool {
    let (Ok(theirs), Ok(cwd)) = (std::fs::canonicalize(theirs), std::fs::canonicalize(cwd)) else {
        return false;
    };
    let Ok(inside) = cwd.strip_prefix(&theirs) else {
        return false;
    };
    let read = |root: &Path, dir: &Path| std::fs::read(root.join(dir).join(FILE)).ok();
    inside
        .ancestors()
        .all(|dir| read(&theirs, dir) == read(ours, dir))
}

/// [`meet`]'s half for one root: its denies and asks. Nothing is deleted here; a stale approval
/// is [`reload`]'s to drop. An error is a file that is there and cannot be used.
fn put_in_force_first(
    engine: &RulesEngine,
    recorder: &Recorder,
    root: &Path,
    within: &str,
) -> Result<(), String> {
    let queue_row = |all: &[&PolicyRule]| {
        MET.fetch_add(1, SeqCst);
        let mut row = crate::recorder::audit_row(
            None,
            ACTOR,
            &format!("{FILE} under {within}"),
            "project_rules_loaded",
            None,
        );
        row.detail = serde_json::to_string(all).ok();
        recorder.queue(move |rows| rows.audit(row));
    };
    loop {
        let edits = engine.edits();
        let Some(read) = read_now(root, within) else {
            return Ok(());
        };
        let (_, _, rules) = read?;
        // An approval is the database's to say, and a copy of it here could be one another Tervin
        // withdrew; its allows wait for the window's reload, which reads it (#629).
        let next: Vec<PolicyRule> = rules
            .into_iter()
            .filter(|r| r.effect != Effect::Allow)
            .collect();
        // Read again only when an edit was put in force meanwhile, and each is a person's.
        if next.is_empty() || engine.meet_rules(within, next, edits, queue_row) {
            return Ok(());
        }
    }
}

/// Whether `rule`, a project's allow, may decide `ctx`'s action now: on this machine, in that
/// project and not in another checkout inside it, and while the person's approval is of the
/// file's bytes on disk and those bytes' rules are exactly the project's rules in `read`, the set
/// the decision read. Asked by the engine each time.
pub fn vouches(
    store: &block_engine::Store,
    rule: &PolicyRule,
    read: &[PolicyRule],
    ctx: &rules_engine::ActionContext,
) -> bool {
    let Some(within) = rule.within.as_deref() else {
        return false;
    };
    if ctx.host != "local" {
        return false;
    }
    let root = Path::new(within);
    let Some(here) = std::fs::canonicalize(&ctx.cwd)
        .ok()
        .filter(|_| Path::new(&ctx.cwd).is_absolute())
    else {
        return false;
    };
    // A checkout of its own inside a Thread's worktree is not the repository either.
    if let Some(worktree) = ctx.ground.worktree_root.as_deref() {
        if let Ok(inside) = here.strip_prefix(worktree) {
            let mut at = PathBuf::from(worktree);
            for part in inside.components() {
                at.push(part);
                if at.join(".git").exists() {
                    return false;
                }
            }
        }
    }
    // A Thread's worktree stands for the same place in its repository.
    let here = ctx
        .ground
        .worktree_root
        .as_deref()
        .zip(ctx.ground.repository.as_deref())
        .and_then(|(worktree, repo)| {
            let inside = here.strip_prefix(worktree).ok()?;
            Some(std::fs::canonicalize(repo).ok()?.join(inside))
        })
        .unwrap_or(here);
    let Ok(inside) = here.strip_prefix(root) else {
        return false;
    };
    // Another repository checked out inside this one is not this one.
    let mut at = root.to_path_buf();
    for part in inside.components() {
        at.push(part);
        if at.join(".git").exists() {
            return false;
        }
    }
    let Some(Ok((_, digest, rules))) = read_now(root, within) else {
        return false;
    };
    // Another Tervin can approve a revision this one has not read: an allow it keeps is not
    // approved as part of a set missing the revision's denies (spec 040 round 7, finding 2).
    let decided_with: Vec<&PolicyRule> = read.iter().filter(|r| r.within == rule.within).collect();
    store.kv_get(&approval_key(root)).ok().flatten().as_deref() == Some(digest.as_str())
        && decided_with.len() == rules.len()
        && rules.iter().all(|r| decided_with.contains(&r))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_read_whole_or_refused_whole() {
        let rules = parse(
            "rules:\n  - name: No force\n    match: regex\n    pattern: 'git push.*--force'\n    effect: deny\n    reason: Not here.\n  - name: Tests\n    match: prefix\n    prefix: cargo test\n    effect: allow\n",
            "/p",
        )
        .unwrap();
        assert_eq!(rules[0].id, "project:policy.yaml#1@/p");
        assert_eq!(rules[0].reason, "Not here.");
        assert_eq!(rules[1].effect, Effect::Allow);
        assert!(rules
            .iter()
            .all(|r| r.within.as_deref() == Some("/p") && r.source == RuleSource::Project));

        let bad = parse(
            "rules:\n  - name: ok\n    match: program\n    program: rm\n    effect: deny\n  - name: broken\n    match: regex\n    pattern: '('\n    effect: deny\n",
            "/p",
        )
        .unwrap_err();
        assert!(bad.starts_with("rule 2:"), "{bad}");

        let many: String = (0..=MAX_FILE_RULES)
            .map(|i| {
                format!("  - name: r{i}\n    match: program\n    program: p{i}\n    effect: deny\n")
            })
            .collect();
        assert!(parse(&format!("rules:\n{many}"), "/p").is_err());
        assert!(parse(
            "rules:\n  - name: x\n    match: classified\n    effect: deny\n",
            "/p"
        )
        .is_err());
    }

    #[test]
    fn a_control_rule_reads_its_request_and_takes_no_other_key() {
        let rules = parse(
            "rules:\n  - name: Launch\n    match: control\n    request: launch-task task_1\n    effect: allow\n",
            "/p",
        )
        .unwrap();
        assert_eq!(
            rules[0].pattern,
            Pattern::Control {
                request: "launch-task task_1".to_string()
            }
        );
        assert_eq!(rules[0].effect, Effect::Allow);
        assert!(parse(
            "rules:\n  - name: x\n    match: control\n    command: launch-task task_1\n    effect: allow\n",
            "/p"
        )
        .is_err());
        assert!(parse(
            "rules:\n  - name: x\n    match: exact\n    command: ls\n    request: ls\n    effect: allow\n",
            "/p"
        )
        .is_err());
    }
}
