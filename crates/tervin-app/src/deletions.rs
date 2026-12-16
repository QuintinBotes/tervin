//! Whether what a diff deletes is still used elsewhere, asked of Proofmesh (#344).
//!
//! Review draws a deleted function as a hunk like any other, and "nothing calls it" is the
//! agent's word. For each declaration a file's diff takes out whole, this asks Proofmesh's
//! `verify_claim` that nothing uses it, at the snapshot Proofmesh has, and names what does.
//!
//! **Only what was really taken out.** Proofmesh's lines are its snapshot's, and the diff's old
//! side is the tree's last commit, which may be another. A declaration counts as deleted only
//! where every line of it is a removed line and the text Proofmesh read for it is in those lines.
//!
//! Information, like [`crate::impact`]: nothing that accepts or rejects a hunk reads it.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};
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
    /// How many places use it, of which the first [`SHOWN`] are in `users`.
    pub used: usize,
    pub users: Vec<Use>,
    pub limitations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Use {
    pub path: String,
    pub line: Option<u64>,
}

/// What `removed` (each removed line's number on the old side, and its text) of `path` deletes,
/// asked of Proofmesh about `project`.
pub async fn of(
    proofmesh: &Proofmesh,
    project: &Path,
    path: &str,
    removed: BTreeMap<u32, String>,
    within: Duration,
) -> Checked {
    let deadline = Instant::now() + within;
    let checked = timeout_at(
        deadline,
        check(proofmesh, project, path, &removed, deadline),
    )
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
    removed: &BTreeMap<u32, String>,
    deadline: Instant,
) -> Result<Option<(String, Vec<Deletion>)>, Unanswered> {
    // Proofmesh reads a backslash as a slash, which is another file here.
    if removed.is_empty() || path.contains('\\') {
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
    // shortcut: the first hundred removed lines only; ask in pages if a deletion past them matters.
    let locations: Vec<_> = removed
        .keys()
        .take(LINES)
        .map(|line| format!("{path}:{line}"))
        .collect();
    let at = ask("get_symbols_at", None, json!({ "locations": locations })).await?;
    let snapshot = at.envelope["snapshot"]["id"]
        .as_str()
        .ok_or_else(unreadable)?
        .to_string();
    let commit = at
        .commit
        .clone()
        .filter(|c| c.len() == 40 || c.len() == 64)
        .ok_or_else(|| Unanswered::Failed("it did not say which commit it read".into()))?;
    let same =
        |answer: &crate::proofmesh::Answer| match answer.envelope["snapshot"]["id"] == *snapshot {
            true => Ok(()),
            false => Err(unreadable()),
        };

    // Each declaration every line of which was taken out, once, in the order of the file.
    let mut whole: Vec<(String, String, u32)> = Vec::new();
    for row in at.envelope["data"]["results"]
        .as_array()
        .into_iter()
        .flatten()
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
        let gone = (start..=end).all(|line| removed.contains_key(&line));
        let known = whole.iter().any(|(known, ..)| known == id);
        if symbol["kind"] != "module" && symbol["path"] == path && gone && !known {
            whole.push((id.to_string(), name.to_string(), start));
        }
    }
    whole.truncate(MOST);

    let mut deleted = Vec::new();
    for (id, name, start) in whole {
        // The text Proofmesh read for it, which must be what was taken out.
        let symbol = ask("get_symbol", Some(&snapshot), json!({ "symbol_id": id })).await?;
        same(&symbol)?;
        let Some(evidence) = symbol.envelope["data"]["symbol"]["evidence_id"].as_str() else {
            continue;
        };
        let read = ask(
            "read_evidence",
            Some(&snapshot),
            json!({ "evidence_ids": [evidence] }),
        )
        .await?;
        same(&read)?;
        let end = symbol.envelope["data"]["symbol"]["end_line"].as_u64();
        let taken: Vec<&str> = removed
            .range(start..)
            .take_while(|(line, _)| end.is_some_and(|end| u64::from(**line) <= end))
            .map(|(_, text)| text.as_str())
            .collect();
        let theirs = read.envelope["data"]["evidence"][0]["text"].as_str();
        if !theirs.is_some_and(|theirs| {
            !theirs.trim().is_empty() && taken.join("\n").contains(theirs.trim_end())
        }) {
            continue;
        }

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
                .filter_map(|site| {
                    Some(Use {
                        path: clean_to(site["path"].as_str()?, LONGEST),
                        line: site["start_line"].as_u64(),
                    })
                })
                .collect();
        }
        deleted.push(Deletion {
            name: clean_to(&name, LONGEST),
            line: start,
            verdict: clean_to(verdict, 20),
            used: sites.len(),
            users,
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

    /// The old side of `src/v.ts`: `parse_v1` on lines 3 to 5, taken out.
    fn removed() -> BTreeMap<u32, String> {
        BTreeMap::from([
            (3, "export function parse_v1(s) {".to_string()),
            (4, "  return s".to_string()),
            (5, "}".to_string()),
        ])
    }

    /// A Proofmesh that read `parse_v1` as `read` and answers `verdict` with two using sites.
    fn answering(read: &str, verdict: &str) -> String {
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
            "path": "src/v.ts", "start_line": 3, "end_line": 5, "evidence_id": "ev_p" });
        let at = json!({ "results": [{ "symbol": symbol }, { "symbol": symbol }] });
        let decl = json!({ "evidence": [{ "id": "ev_p", "text": read }] });
        let sites = json!({ "evidence": [
            { "id": "ev_1", "path": "api/routes.ts", "start_line": 41 },
            { "id": "ev_2", "path": "cli.ts", "start_line": 7 },
        ] });
        let claim = json!({ "verdict": verdict,
            "dependencies": { "evidence": ["ev_1", "ev_2"] } });
        format!(
            r#"case "$line" in
  *get_symbols_at*) said='{}' ;;
  *get_symbol*) said='{}' ;;
  *ev_p*) said='{}' ;;
  *read_evidence*) said='{}' ;;
  *verify_claim*) said='{}' ;;
esac
printf '{{"jsonrpc":"2.0","id":%s,"result":{{"structuredContent":%s}}}}\n' "$id" "$said""#,
            said(at),
            said(json!({ "symbol": symbol })),
            said(decl),
            said(sites),
            said(claim),
        )
    }

    const DECLARED: &str = "function parse_v1(s) {\n  return s\n}";

    async fn checked(proofmesh: &Scripted, removed: BTreeMap<u32, String>) -> Checked {
        of(
            &proofmesh.client,
            proofmesh.project.path(),
            "src/v.ts",
            removed,
            PLENTY,
        )
        .await
    }

    #[tokio::test]
    async fn a_deleted_function_still_called_names_its_callers_with_the_commit() {
        let proofmesh = Scripted::answering(&answering(DECLARED, "refuted"));
        let Checked::Deleted { commit, deleted } = checked(&proofmesh, removed()).await else {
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

    #[tokio::test]
    async fn nothing_using_it_is_said_and_no_site_is_read() {
        let proofmesh = Scripted::answering(&answering(DECLARED, "supported"));
        let Checked::Deleted { deleted, .. } = checked(&proofmesh, removed()).await else {
            panic!("nothing checked");
        };
        assert_eq!(deleted[0].verdict, "supported");
        assert_eq!(deleted[0].users, []);
    }

    /// Proofmesh's lines are another commit's: the text it read there is not what was taken out.
    #[tokio::test]
    async fn a_declaration_proofmesh_read_as_other_text_is_not_said_to_be_deleted() {
        let proofmesh = Scripted::answering(&answering("function charge() {}", "refuted"));
        assert_eq!(checked(&proofmesh, removed()).await, Checked::Nothing);
        assert!(!proofmesh.left("received").contains("verify_claim"));
    }

    #[tokio::test]
    async fn a_declaration_not_wholly_taken_out_is_not_asked_about() {
        let proofmesh = Scripted::answering(&answering(DECLARED, "refuted"));
        let mut part = removed();
        part.remove(&5);
        assert_eq!(checked(&proofmesh, part).await, Checked::Nothing);
        assert!(!proofmesh.left("received").contains("get_symbol\""));
    }

    #[tokio::test]
    async fn a_project_proofmesh_was_never_given_draws_nothing() {
        let proofmesh = Scripted::answering(&answering(DECLARED, "refuted"));
        proofmesh.register(&[]);
        assert_eq!(checked(&proofmesh, removed()).await, Checked::Nothing);
        assert_eq!(proofmesh.left("pids"), "", "a server was started");
    }
}
