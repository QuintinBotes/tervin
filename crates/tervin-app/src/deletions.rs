//! Whether what a diff deletes is still used elsewhere, asked of Proofmesh (#344).
//!
//! Review draws a deleted function as a hunk like any other, and "nothing calls it" is the
//! agent's word. For each declaration a file's diff takes out whole, this asks Proofmesh's
//! `verify_claim` that nothing uses it, at the snapshot Proofmesh has, and names what does.
//!
//! **Only what was really taken out.** Proofmesh's lines are its snapshot's, and the diff's old
//! side may be another version of the file: nothing is said unless the old side's bytes hash to
//! what Proofmesh read. A declaration counts as deleted only where every line of it is a removed
//! line and no added line names it, which a change or a move in place would.
//!
//! Information, like [`crate::impact`]: nothing that accepts or rejects a hunk reads it.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use tokio::time::{timeout_at, Instant};

use crate::macos::notify::program::clean_to;
use crate::proofmesh::{Proofmesh, Unanswered};

/// How long all the questions about one file may take together.
pub const WITHIN: Duration = Duration::from_secs(15);

/// The most removed lines asked about. Proofmesh's own ceiling for one question.
const LINES: usize = 100;

/// The most declarations checked in one file.
const MOST: usize = 10;

/// The places named for one deletion. The count beside them is whole.
const SHOWN: usize = 20;

/// The longest string drawn.
const LONGEST: usize = 300;

/// What Proofmesh said of one file's deletions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Checked {
    /// Nothing to draw: nothing taken out whole, no Proofmesh, or a project it was never given.
    Nothing,
    /// Proofmesh knows the project and there is no answer. `why` is a whole sentence.
    Unanswered { why: String },
    Deleted {
        /// The commit Proofmesh read.
        commit: String,
        deleted: Vec<Deletion>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Deletion {
    pub name: String,
    /// Its first line on the diff's old side.
    pub line: u32,
    /// Proofmesh's verdict on "nothing uses it": `supported`, `refuted`, `inconclusive` or
    /// `invalid`.
    pub verdict: String,
    /// How many places Proofmesh named as using it, of which the first [`SHOWN`] are in `users`.
    /// A refuted claim can name none, and `why` then says what uses it.
    pub used: usize,
    pub users: Vec<Use>,
    /// Proofmesh's own sentence for its verdict.
    pub why: Option<String>,
    pub limitations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Use {
    pub path: String,
    pub line: Option<u64>,
}

/// One file's change as the host read it: the old side's bytes, each removed line's number there
/// and text, and the added lines.
pub struct Change {
    pub old: Vec<u8>,
    pub removed: BTreeMap<u32, String>,
    pub added: Vec<String>,
}

/// The most removed lines a file's change is checked with. Past it, nothing is said.
pub const MOST_REMOVED: usize = 10_000;

/// What `change` of `path` deletes, asked of Proofmesh about `project`.
pub async fn of(
    proofmesh: &Proofmesh,
    project: &Path,
    path: &str,
    change: Change,
    within: Duration,
) -> Checked {
    let deadline = Instant::now() + within;
    let checked = timeout_at(deadline, check(proofmesh, project, path, &change, deadline))
        .await
        .unwrap_or(Err(Unanswered::TimedOut));
    match checked {
        Ok(Some((commit, deleted))) if !deleted.is_empty() => Checked::Deleted { commit, deleted },
        Ok(_) | Err(Unanswered::NotFound(_) | Unanswered::NotRegistered) => Checked::Nothing,
        Err(why) => Checked::Unanswered {
            why: why.to_string(),
        },
    }
}

async fn check(
    proofmesh: &Proofmesh,
    project: &Path,
    path: &str,
    change: &Change,
    deadline: Instant,
) -> Result<Option<(String, Vec<Deletion>)>, Unanswered> {
    let removed = &change.removed;
    // Proofmesh reads a backslash as a slash, which is another file here.
    if removed.is_empty() || removed.len() > MOST_REMOVED || path.contains('\\') {
        return Ok(None);
    }
    let ask = |tool: &'static str, snapshot: Option<&str>, mut arguments: Value| {
        if let Some(snapshot) = snapshot {
            arguments["snapshot_id"] = snapshot.into();
        }
        let arguments: Map<_, _> = arguments.as_object().cloned().unwrap_or_default();
        let left = deadline.saturating_duration_since(Instant::now());
        proofmesh.ask(project, tool, arguments, left)
    };

    // The file as Proofmesh has it, and the bytes it read, which must be the old side's: its
    // lines are then the diff's.
    let module = ask("get_symbol", None, json!({ "path": path })).await?;
    let snapshot = module.envelope["snapshot"]["id"]
        .as_str()
        .ok_or_else(unreadable)?
        .to_string();
    let commit = module
        .commit
        .clone()
        .filter(|c| c.len() == 40 || c.len() == 64)
        .ok_or_else(|| Unanswered::Failed("it did not say which commit it read".into()))?;
    let same =
        |answer: &crate::proofmesh::Answer| match answer.envelope["snapshot"]["id"] == *snapshot {
            true => Ok(()),
            false => Err(unreadable()),
        };
    let evidence = module.envelope["data"]["symbol"]["evidence_id"]
        .as_str()
        .ok_or_else(unreadable)?;
    let read = ask(
        "read_evidence",
        Some(&snapshot),
        json!({ "evidence_ids": [evidence] }),
    )
    .await?;
    same(&read)?;
    let theirs = read.envelope["data"]["evidence"][0]["object_hash"].as_str();
    let ours: String = Sha256::digest(&change.old)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if theirs != Some(ours.as_str()) {
        return Err(Unanswered::Refused(
            "it read another version of this file than the one this change was made to".into(),
        ));
    }

    // shortcut: the first hundred removed lines only; ask in pages if a deletion past them matters.
    let locations: Vec<_> = removed
        .keys()
        .take(LINES)
        .map(|line| format!("{path}:{line}"))
        .collect();
    let at = ask(
        "get_symbols_at",
        Some(&snapshot),
        json!({ "locations": locations }),
    )
    .await?;
    same(&at)?;

    // Each declaration every line of which was taken out and whose name nothing put in has, once,
    // in the order of the file. What comes back is bounded before it is looped over.
    let mut whole: Vec<(String, String, u32)> = Vec::new();
    for row in at.envelope["data"]["results"]
        .as_array()
        .into_iter()
        .flatten()
        .take(LINES)
    {
        let symbol = &row["symbol"];
        let (Some(id), Some(name)) = (symbol["id"].as_str(), symbol["name"].as_str()) else {
            continue;
        };
        let lines = (symbol["start_line"].as_u64(), symbol["end_line"].as_u64());
        let (Some(start), Some(end)) = lines else {
            continue;
        };
        let (Ok(start), Ok(end)) = (u32::try_from(start), u32::try_from(end)) else {
            continue;
        };
        let fits = end >= start && (end - start) as usize <= removed.len();
        let gone = fits && (start..=end).all(|line| removed.contains_key(&line));
        // Changed or moved in place is not deleted.
        let kept = change.added.iter().any(|line| names(line, name));
        let known = whole.iter().any(|(known, ..)| known == id);
        if symbol["kind"] != "module" && symbol["path"] == path && gone && !kept && !known {
            whole.push((id.to_string(), name.to_string(), start));
        }
        if whole.len() == MOST {
            break;
        }
    }

    let mut deleted = Vec::new();
    for (id, name, start) in whole {
        let claim = json!({ "claim": {
            "statement": format!("nothing uses {name}"),
            "proposition": { "type": "unused", "target": id },
        } });
        let verified = ask("verify_claim", Some(&snapshot), claim).await?;
        same(&verified)?;
        let data = &verified.envelope["data"];
        let verdict = data["verdict"].as_str().ok_or_else(unreadable)?;
        let sites: Vec<_> = data["dependencies"]["evidence"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let mut users = Vec::new();
        if verdict == "refuted" && !sites.is_empty() {
            let shown = &sites[..sites.len().min(SHOWN)];
            let read = ask(
                "read_evidence",
                Some(&snapshot),
                json!({ "evidence_ids": shown }),
            )
            .await?;
            same(&read)?;
            users = read.envelope["data"]["evidence"]
                .as_array()
                .into_iter()
                .flatten()
                .take(SHOWN)
                .filter_map(|site| {
                    Some(Use {
                        path: clean_to(site["path"].as_str()?, LONGEST),
                        line: site["start_line"].as_u64(),
                    })
                })
                .collect();
        }
        let why = data["layers"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|layer| layer["name"] == "semantic")
            .and_then(|layer| layer["detail"].as_str())
            .map(|said| clean_to(said, LONGEST));
        deleted.push(Deletion {
            name: clean_to(&name, LONGEST),
            line: start,
            verdict: clean_to(verdict, 20),
            used: sites.len(),
            users,
            why,
            limitations: verified.envelope["limitations"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .take(8)
                .map(|said| clean_to(said, LONGEST))
                .collect(),
        });
    }
    Ok(Some((commit, deleted)))
}

/// Whether `line` has `name` as a word of its own.
fn names(line: &str, name: &str) -> bool {
    let word = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
    line.match_indices(name).any(|(at, _)| {
        let before = line[..at].chars().next_back();
        let after = line[at + name.len()..].chars().next();
        !before.is_some_and(word) && !after.is_some_and(word)
    })
}

fn unreadable() -> Unanswered {
    Unanswered::Failed("its answer could not be read".into())
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::*;
    use crate::proofmesh::tests::Scripted;

    const PLENTY: Duration = Duration::from_secs(60);
    const COMMIT: &str = "0123456789abcdef0123456789abcdef01234567";
    const OLD: &str = "import x\n\nexport function parse_v1(s) {\n  return s\n}\n";

    /// `parse_v1`, on lines 3 to 5 of `OLD`, taken out.
    fn change() -> Change {
        Change {
            old: OLD.as_bytes().to_vec(),
            removed: BTreeMap::from([
                (3, "export function parse_v1(s) {".to_string()),
                (4, "  return s".to_string()),
                (5, "}".to_string()),
            ]),
            added: vec![],
        }
    }

    fn hash(text: &str) -> String {
        Sha256::digest(text.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    /// A Proofmesh that read `read` and answers `claim` about `parse_v1`, two sites using it.
    fn answering(read: &str, claim: Value) -> String {
        let said = |data: Value| {
            json!({
                "snapshot": { "repository_id": "repo_a", "commit": COMMIT, "id": "snap_1" },
                "data": data,
                "limitations": ["Not a safety proof."],
            })
            .to_string()
            .replace('\'', "")
        };
        let symbol = json!({ "id": "sym_p", "kind": "function", "name": "parse_v1",
            "path": "src/v.ts", "start_line": 3, "end_line": 5 });
        let at = json!({ "results": [{ "symbol": symbol }, { "symbol": symbol }] });
        let module = json!({ "symbol": { "id": "sym_m", "kind": "module", "path": "src/v.ts",
            "evidence_id": "ev_m" } });
        let file = json!({ "evidence": [{ "id": "ev_m", "object_hash": hash(read) }] });
        let sites = json!({ "evidence": [
            { "id": "ev_1", "path": "api/routes.ts", "start_line": 41 },
            { "id": "ev_2", "path": "cli.ts", "start_line": 7 },
        ] });
        format!(
            r#"case "$line" in
  *get_symbols_at*) said='{}' ;;
  *get_symbol*) said='{}' ;;
  *ev_m*) said='{}' ;;
  *read_evidence*) said='{}' ;;
  *verify_claim*) said='{}' ;;
esac
printf '{{"jsonrpc":"2.0","id":%s,"result":{{"structuredContent":%s}}}}\n' "$id" "$said""#,
            said(at),
            said(module),
            said(file),
            said(sites),
            said(claim),
        )
    }

    fn refuted() -> Value {
        json!({ "verdict": "refuted", "dependencies": { "evidence": ["ev_1", "ev_2"] },
            "layers": [{ "name": "semantic", "detail": "A resolved relationship from another symbol uses it." }] })
    }

    async fn checked(proofmesh: &Scripted, change: Change) -> Checked {
        of(
            &proofmesh.client,
            proofmesh.project.path(),
            "src/v.ts",
            change,
            PLENTY,
        )
        .await
    }

    #[tokio::test]
    async fn a_deleted_function_still_called_names_its_callers_with_the_commit() {
        let proofmesh = Scripted::answering(&answering(OLD, refuted()));
        let Checked::Deleted { commit, deleted } = checked(&proofmesh, change()).await else {
            panic!("nothing checked");
        };
        assert_eq!(commit, COMMIT);
        assert_eq!(deleted.len(), 1, "one declaration, asked about once");
        let parse = &deleted[0];
        assert_eq!((parse.name.as_str(), parse.line), ("parse_v1", 3));
        assert_eq!((parse.verdict.as_str(), parse.used), ("refuted", 2));
        assert_eq!(parse.users[0].path, "api/routes.ts");
        assert_eq!(parse.users[0].line, Some(41));
        assert_eq!(parse.limitations, ["Not a safety proof."]);
        let received = proofmesh.left("received");
        assert!(
            received.contains(r#""target":"sym_p","type":"unused""#),
            "{received}"
        );
    }

    /// Round 1: a refuted claim naming no site was drawn as "0 places use it".
    #[tokio::test]
    async fn a_use_proofmesh_found_and_named_no_site_for_still_says_why() {
        let claim = json!({ "verdict": "refuted", "dependencies": { "evidence": [] },
            "layers": [{ "name": "semantic", "detail": "Only test code uses it." }] });
        let proofmesh = Scripted::answering(&answering(OLD, claim));
        let Checked::Deleted { deleted, .. } = checked(&proofmesh, change()).await else {
            panic!("nothing checked");
        };
        assert_eq!(
            (deleted[0].used, deleted[0].why.as_deref()),
            (0, Some("Only test code uses it."))
        );
    }

    /// Round 1: the old side was taken for Proofmesh's file on the strength of a substring.
    #[tokio::test]
    async fn another_version_of_the_file_is_said_and_nothing_is_called_deleted() {
        let proofmesh = Scripted::answering(&answering("// another\n", refuted()));
        let said = checked(&proofmesh, change()).await;
        assert!(
            matches!(&said, Checked::Unanswered { why } if why.contains("another version")),
            "{said:?}"
        );
        assert!(!proofmesh.left("received").contains("verify_claim"));
    }

    /// Round 1: a function changed in place was called deleted.
    #[tokio::test]
    async fn a_declaration_put_back_by_the_change_is_not_deleted() {
        let proofmesh = Scripted::answering(&answering(OLD, refuted()));
        let mut changed = change();
        changed.added = vec!["export function parse_v1(s) { return s.trim() }".into()];
        assert_eq!(checked(&proofmesh, changed).await, Checked::Nothing);
        // A longer name that has it inside is another name.
        let mut other = change();
        other.added = vec!["export function parse_v1_strict(s) {".into()];
        assert!(matches!(
            checked(&proofmesh, other).await,
            Checked::Deleted { .. }
        ));
    }

    #[tokio::test]
    async fn a_declaration_not_wholly_taken_out_is_not_asked_about() {
        let proofmesh = Scripted::answering(&answering(OLD, refuted()));
        let mut part = change();
        part.removed.remove(&5);
        assert_eq!(checked(&proofmesh, part).await, Checked::Nothing);
        assert!(!proofmesh.left("received").contains("verify_claim"));
    }

    #[tokio::test]
    async fn a_project_proofmesh_was_never_given_draws_nothing() {
        let proofmesh = Scripted::answering(&answering(OLD, refuted()));
        proofmesh.register(&[]);
        assert_eq!(checked(&proofmesh, change()).await, Checked::Nothing);
        assert_eq!(proofmesh.left("pids"), "", "a server was started");
    }
}
