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
use crate::state::AppState;
use rules_engine::{Effect, Pattern, PolicyRule, RuleSource};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// The `kv` key a project's approval is kept under, before [`crate::state::consent_key`].
pub const APPROVAL_PREFIX: &str = "rules.project:";
/// A project rule's id, before its position in the file.
pub const ID_PREFIX: &str = "project:policy.yaml#";
/// Most rules read from one file: one screen of rows is what a person can be shown to approve.
pub const MAX_FILE_RULES: usize = 64;
/// Who the audit names for a change the file made.
const ACTOR: &str = "project";
const FILE: &str = ".tervin/policy.yaml";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    rules: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    name: String,
    #[serde(flatten)]
    pattern: Pattern,
    effect: Effect,
    #[serde(default)]
    reason: Option<String>,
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
        .map(|(i, entry)| {
            let mut rule = PolicyRule::new(entry.name.trim(), entry.pattern, entry.effect);
            rule.id = format!("{ID_PREFIX}{}", i + 1);
            rule.source = RuleSource::Project;
            rule.within = Some(root.to_string());
            if let Some(reason) = entry.reason.filter(|r| !r.trim().is_empty()) {
                rule.reason = reason.trim().to_string();
            }
            // The checks a rule from the window meets, whatever this one's effect.
            let mut probe = rule.clone();
            probe.effect = Effect::Deny;
            match crate::commands::rule_refusal(&probe) {
                Some(refusal) => Err(format!("rule {}: {}", i + 1, refusal.message)),
                None => Ok(rule),
            }
        })
        .collect()
}

/// What Settings shows of the file, read for this answer.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ProjectPolicy {
    Absent {
        path: PathBuf,
    },
    /// Not read or not parsed: no rule from it is in force.
    Unusable {
        path: PathBuf,
        reason: String,
    },
    Read {
        path: PathBuf,
        /// The text and its digest are one read, so approving the digest approves the text.
        text: String,
        digest: String,
        rules: Vec<PolicyRule>,
        /// Whether these bytes are approved, which is what puts an allow rule in force.
        approved: bool,
        /// Why the rules read are not the ones in force, when a record could not be written.
        problem: Option<String>,
    },
}

fn approval_key(root: &Path) -> String {
    format!("{APPROVAL_PREFIX}{}", crate::state::consent_key(root))
}

fn canonical(root: &Path) -> PathBuf {
    std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf())
}

/// Read `root`'s file and put what it may put in force, replacing what it had before.
///
/// An approval kept for other bytes is deleted first, audited. The set changes only after an
/// audit row naming it is written; a row that cannot be written leaves the set as it was.
pub fn reload(state: &AppState, root: &Path) -> ProjectPolicy {
    let root = canonical(root);
    let within = root.display().to_string();
    let path = root.join(block_engine::workspace_dir::DIR_NAME).join("policy.yaml");
    let key = approval_key(&root);
    let read = block_engine::workspace_dir::policy(&root).map(|read| {
        read.map_err(|problem| problem.sentence()).and_then(|file| {
            parse(&file.text, &within)
                .map(|rules| (file.text, file.digest, rules))
                .map_err(|why| format!("{FILE} cannot be used: {why}."))
        })
    });
    let digest = match &read {
        Some(Ok((_, digest, _))) => Some(digest.as_str()),
        _ => None,
    };
    let kept = state.store.kv_get(&key).ok().flatten();
    let approved = kept.is_some() && kept.as_deref() == digest;
    if kept.is_some() && !approved {
        // Recorded before it is deleted: an approval of other bytes is not an approval of these.
        let _ = state.store.append_audit(
            None,
            "tervin",
            FILE,
            "project_policy_approval_dropped",
            Some("deny"),
            Some("tervin"),
            None,
            None,
            Some(&format!(
                "{FILE} under {within} changed after it was approved."
            )),
        );
        let _ = state.store.kv_delete(&key);
    }
    let in_force: Vec<PolicyRule> = match &read {
        Some(Ok((_, _, rules))) => rules
            .iter()
            .filter(|r| approved || r.effect != Effect::Allow)
            .cloned()
            .collect(),
        _ => Vec::new(),
    };
    let problem = put_in_force(state, &within, in_force).err();
    match read {
        None => ProjectPolicy::Absent { path },
        Some(Err(reason)) => ProjectPolicy::Unusable { path, reason },
        Some(Ok((text, digest, rules))) => ProjectPolicy::Read {
            path,
            text,
            digest,
            rules,
            approved,
            problem,
        },
    }
}

/// Swap `root`'s project rules for `next`, after the audit row that names them.
fn put_in_force(state: &AppState, root: &str, next: Vec<PolicyRule>) -> Result<(), String> {
    let ours = |r: &PolicyRule| r.source == RuleSource::Project && r.within.as_deref() == Some(root);
    state.rules.edit_rules(|set| {
        let now: Vec<&PolicyRule> = set.iter().filter(|r| ours(r)).collect();
        if now.len() == next.len() && now.iter().zip(&next).all(|(a, b)| *a == b) {
            return Ok(());
        }
        let detail = serde_json::to_string(&next).map_err(|e| e.to_string())?;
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
        Ok(())
    })
}

/// Approve the file's bytes the window showed (`Some(digest)`), or withdraw an approval
/// (`None`), recorded with an audit row before the rules change.
pub fn answer(
    state: &AppState,
    root: &Path,
    digest: Option<&str>,
) -> Result<ProjectPolicy, CommandError> {
    let root = canonical(root);
    let key = approval_key(&root);
    let change = match digest {
        Some(shown) => {
            let now = block_engine::workspace_dir::policy(&root).and_then(|read| read.ok());
            let Some(file) = now.filter(|file| file.digest == shown) else {
                return Err(CommandError::new(
                    "consent_stale",
                    format!("{FILE} changed after you read it; read it again. Nothing was approved."),
                ));
            };
            parse(&file.text, &root.display().to_string()).map_err(|why| {
                CommandError::new("policy_unusable", format!("{FILE} cannot be used: {why}."))
            })?;
            crate::commands::confirm_loosening(state, "let this project's rules allow commands")?;
            block_engine::RecordedSetting {
                key,
                value: Some(file.digest),
                action: format!("{FILE} under {}", root.display()),
                phase: "project_policy_approved",
                decision: "allow",
                detail: file.text,
            }
        }
        None => block_engine::RecordedSetting {
            key,
            value: None,
            action: format!("{FILE} under {}", root.display()),
            phase: "project_policy_approval_withdrawn",
            decision: "deny",
            detail: String::new(),
        },
    };
    state.store.record_settings(&[change])?;
    Ok(reload(state, &root))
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
        assert_eq!(rules[0].id, "project:policy.yaml#1");
        assert_eq!(rules[0].reason, "Not here.");
        assert_eq!(rules[1].effect, Effect::Allow);
        assert!(rules.iter().all(|r| r.within.as_deref() == Some("/p")
            && r.source == RuleSource::Project));

        let bad = parse(
            "rules:\n  - name: ok\n    match: program\n    program: rm\n    effect: deny\n  - name: broken\n    match: regex\n    pattern: '('\n    effect: deny\n",
            "/p",
        )
        .unwrap_err();
        assert!(bad.starts_with("rule 2:"), "{bad}");

        let many: String = (0..=MAX_FILE_RULES)
            .map(|i| format!("  - name: r{i}\n    match: program\n    program: p{i}\n    effect: deny\n"))
            .collect();
        assert!(parse(&format!("rules:\n{many}"), "/p").is_err());
        assert!(parse("rules:\n  - name: x\n    match: classified\n    effect: deny\n", "/p").is_err());
    }
}
