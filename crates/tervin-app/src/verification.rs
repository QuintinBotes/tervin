//! A Proofmesh verification recipe an agent prepared, approved and run by the person (#344).
//!
//! An agent's `prepare_verification` pins a command, the snapshot and its limits under a `vr_`
//! id; Proofmesh runs it only after a person's `proofmesh verification approve` and `run`. Tervin
//! carries that gate: it reads the binding from the person's own Proofmesh (`get_verification`,
//! never the agent's words), draws it, and only on a press made with that binding on screen runs
//! the two commands, each put to Rules as the person's own and each written to the Ledger as the
//! person's, the eighth moment in `ledger.rs`'s header.

use std::path::Path;
use std::time::Duration;

use block_engine::run::{Actor, Gate, Outcome, Run};
use serde::Serialize;
use serde_json::{json, Value};
use tervin_core::binaries;

use crate::proofmesh::{tidy, Proofmesh, LONGEST_CALL};

/// One recipe as the person's Proofmesh holds it. Untrusted: an agent chose the command.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Recipe {
    pub id: String,
    /// Proofmesh's word: `prepared`, `approved`, `consumed`, `finished`, `failed`, `expired`.
    pub state: String,
    /// Everything an approval binds, as JSON, with every character that could reorder or hide
    /// text escaped.
    pub binding: String,
    /// The hash Proofmesh checks at approval and again at the run. A press names the one it was
    /// shown, so a recipe that changed since is refused.
    pub binding_hash: String,
    pub expires_at: String,
    /// The recipe's own time limit, which bounds the wait for its run.
    #[serde(skip)]
    pub timeout: Duration,
}

/// What the two commands printed, and how the run ended.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Ran {
    pub approved: Vec<String>,
    pub ran: Vec<String>,
    /// `proofmesh verification run`'s own exit, not the recipe's: its printed line says that.
    pub exit_code: Option<i32>,
}

/// The longest a run is waited for past its own limit, and the longest limit honoured.
const SLACK: Duration = Duration::from_secs(60);
const LONGEST_RUN: Duration = Duration::from_secs(60 * 60);
/// `approve` prints the whole binding, indented, so this is room for a long argv.
const MAX_OUTPUT: u64 = 1024 * 1024;
/// Proofmesh's own default where a recipe names no limit.
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(600);

/// The recipe `id` names, read from the person's Proofmesh for the project at `project`.
pub async fn read(proofmesh: &Proofmesh, project: &Path, id: &str) -> Result<Recipe, String> {
    if !agent_runtime::mcp::is_recipe_id(id) {
        return Err("That is not a Proofmesh verification id.".into());
    }
    let arguments = json!({ "verification_id": id });
    let answer = proofmesh
        .ask(
            project,
            "get_verification",
            arguments.as_object().cloned().unwrap_or_default(),
            LONGEST_CALL,
        )
        .await
        .map_err(|e| e.to_string())?;
    let v = &answer.envelope["data"]["verification"];
    let text = |key: &str| v[key].as_str().map(tidy);
    match (
        text("id"),
        text("state"),
        text("binding_hash"),
        text("expires_at"),
    ) {
        (Some(said), Some(state), Some(binding_hash), Some(expires_at))
            if said == id && v["binding"].is_object() =>
        {
            let timeout = v["binding"]["recipe"]["timeout_s"]
                .as_u64()
                .map_or(DEFAULT_TIMEOUT, Duration::from_secs);
            Ok(Recipe {
                id: said,
                state,
                binding: shown(&v["binding"]),
                binding_hash,
                expires_at,
                timeout,
            })
        }
        _ => Err("Proofmesh's answer was not a verification Tervin can read.".into()),
    }
}

/// The binding as indented JSON. JSON escapes control characters already; the ones that only
/// change how text is ordered or hidden on screen are escaped too, so an argv reads as it runs.
fn shown(binding: &Value) -> String {
    serde_json::to_string_pretty(binding)
        .unwrap_or_default()
        .chars()
        .map(|c| match c {
            '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2069}'
            | '\u{FEFF}' => {
                format!("\\u{:04x}", c as u32)
            }
            c => c.to_string(),
        })
        .collect()
}

/// Approve and run `current`, the recipe as just read again, where it is still the one the
/// person was shown (`shown_hash`) and nobody has approved it yet.
///
/// `permit` puts each command to Rules as the person's own press, and `record` writes each command
/// that ran as one Ledger row, the person's. A run is not started after an approval nobody could
/// record.
pub fn approve_and_run(
    proofmesh: &Proofmesh,
    project: &Path,
    current: &Recipe,
    shown_hash: &str,
    permit: impl Fn(&str) -> crate::commands::Result<Gate>,
    record: impl Fn(&Run) -> Result<(), String>,
) -> Result<Ran, String> {
    if current.binding_hash != shown_hash {
        return Err("The recipe is not the one shown, so nothing was approved or run.".into());
    }
    if current.state != "prepared" {
        return Err(format!(
            "Proofmesh says this recipe is {}, so it was not approved or run.",
            current.state
        ));
    }
    // Past this Tervin stops waiting while the recipe may still run, so it is never started.
    if current.timeout > LONGEST_RUN {
        return Err(format!(
            "The recipe allows {} s, longer than Tervin waits for a run ({} s), so it was not approved or run.",
            current.timeout.as_secs(),
            LONGEST_RUN.as_secs()
        ));
    }
    let (program, root, _) = proofmesh
        .resolve(project, true)
        .map_err(|e| e.to_string())?;
    let one = |verb: &str, within: Duration| -> Result<(Vec<String>, Option<i32>), String> {
        let command = format!("proofmesh verification {verb} {}", current.id);
        let gate = permit(&command).map_err(|e| e.message)?;
        let mut child = program.command();
        child.args(["verification", verb, &current.id]);
        let started_at = tervin_core::now();
        let (outcome, code, out, stopped) =
            match binaries::run_bounded(&mut child, within, MAX_OUTPUT) {
                Ok((status, out)) if status.success() => (Outcome::Ok, status.code(), out, None),
                Ok((status, out)) => (Outcome::Failed, status.code(), out, None),
                Err(binaries::RunFailure::NotStarted(why)) => {
                    return Err(format!(
                        "Proofmesh could not be started ({why}), so nothing ran."
                    ))
                }
                // Stopped by Tervin either way: what it did meanwhile is not known.
                Err(binaries::RunFailure::Overflow { .. }) => (
                    Outcome::Unobserved,
                    None,
                    Vec::new(),
                    Some(format!(
                        "`proofmesh verification {verb}` printed more than {} KiB and was stopped.",
                        MAX_OUTPUT / 1024
                    )),
                ),
                Err(binaries::RunFailure::TimedOut) => (
                    Outcome::Unobserved,
                    None,
                    Vec::new(),
                    Some(format!(
                        "`proofmesh verification {verb}` did not finish in {} s and was stopped.",
                        within.as_secs()
                    )),
                ),
            };
        let run = Run {
            id: tervin_core::RunId::new(),
            parent_id: None,
            actor: Actor::Human,
            intent: command,
            cwd: root.display().to_string(),
            repo_root: Some(crate::work::project_key(&root)),
            worktree: None,
            branch: None,
            started_at,
            ended_at: tervin_core::now(),
            exit_code: code,
            outcome,
            gate,
            thread_id: None,
            block_id: None,
            cost_json: None,
            task_id: None,
            spec_hash: None,
            role_id: None,
            role_name: None,
        };
        let unrecorded = record(&run)
            .err()
            .map(|e| format!(" The Ledger row for it could not be written: {e}"));
        if let Some(why) = stopped {
            return Err(format!("{why}{}", unrecorded.unwrap_or_default()));
        }
        if let Some(why) = unrecorded {
            return Err(format!("`proofmesh verification {verb}` ended.{why}"));
        }
        let lines = String::from_utf8_lossy(&out)
            .lines()
            .map(tidy)
            .filter(|l| !l.is_empty())
            .take(80)
            .collect();
        Ok((lines, code))
    };
    let (approved, code) = one("approve", LONGEST_CALL)?;
    if code != Some(0) {
        return Err("Proofmesh did not approve it, so nothing ran.".into());
    }
    let (ran, exit_code) = one("run", current.timeout + SLACK)?;
    Ok(Ran {
        approved,
        ran,
        exit_code,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proofmesh::tests::Scripted;

    const ID: &str = "vr_0a1b2c3d4e5f60718293a4b5";

    /// `get_verification`'s answer about `repo_a`, in `state`.
    fn holding(state: &str) -> String {
        format!(
            r#"printf '{{"jsonrpc":"2.0","id":%s,"result":{{"structuredContent":{{"snapshot":{{"repository_id":"repo_a","commit":"0123abc"}},"freshness":{{"status":"as_of_snapshot"}},"data":{{"verification":{{"id":"{ID}","state":"{state}","binding_hash":"h1","expires_at":"2026-12-16T15:00:00Z","binding":{{"snapshot_id":"snap_1","recipe":{{"command":["pnpm","test","\\u202eevil","a\\u2060b\\ufeffc"],"timeout_s":5}}}}}}}}}}}}}}\n' "$id""#
        )
    }

    fn into(ledger: &block_engine::Store) -> impl Fn(&Run) -> Result<(), String> + '_ {
        |run| {
            ledger
                .append_run(run)
                .map(|_| ())
                .map_err(|e| e.to_string())
        }
    }

    fn permit_all(
        asked: &parking_lot::Mutex<Vec<String>>,
    ) -> impl Fn(&str) -> crate::commands::Result<Gate> + '_ {
        move |command| {
            asked.lock().push(command.to_string());
            Ok(Gate::EnforcedAllow)
        }
    }

    #[tokio::test]
    async fn a_recipe_is_read_from_proofmesh_with_its_binding_and_nothing_runs() {
        let proofmesh = Scripted::answering(&holding("prepared"));
        let recipe = read(&proofmesh.client, proofmesh.project.path(), ID)
            .await
            .expect("a recipe");
        assert_eq!(recipe.state, "prepared");
        assert_eq!(recipe.binding_hash, "h1");
        assert_eq!(recipe.timeout, Duration::from_secs(5));
        assert!(recipe.binding.contains("\"pnpm\""), "{}", recipe.binding);
        // A character that reverses what follows it on screen is shown as its escape.
        assert!(recipe.binding.contains("\\u202eevil"), "{}", recipe.binding);
        assert!(
            recipe.binding.contains("a\\u2060b\\ufeffc"),
            "{}",
            recipe.binding
        );
        assert!(!proofmesh.left("ran").contains("verification"));
        // An id outside Proofmesh's grammar is never sent.
        assert!(read(&proofmesh.client, proofmesh.project.path(), "vr_x;rm")
            .await
            .is_err());
    }

    #[tokio::test]
    async fn an_approved_run_is_two_rows_of_the_persons_each_put_to_rules() {
        let proofmesh = Scripted::answering(&holding("prepared"));
        proofmesh.write("verification-approve.out", "approved vr_0a1b by me\n{\n}\n");
        proofmesh.write("verification-approve.code", "0");
        proofmesh.write(
            "verification-run.out",
            "verification vr_0a1b finished: exit 0\n",
        );
        proofmesh.write("verification-run.code", "0");
        let recipe = read(&proofmesh.client, proofmesh.project.path(), ID)
            .await
            .unwrap();
        let ledger = block_engine::Store::open_in_memory().unwrap();
        let asked = parking_lot::Mutex::new(Vec::new());
        let ran = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &recipe,
            "h1",
            permit_all(&asked),
            into(&ledger),
        )
        .expect("it ran");
        assert_eq!(ran.exit_code, Some(0));
        assert_eq!(ran.ran, ["verification vr_0a1b finished: exit 0"]);
        assert_eq!(
            *asked.lock(),
            [
                format!("proofmesh verification approve {ID}"),
                format!("proofmesh verification run {ID}")
            ]
        );
        let rows = ledger.recent_runs(10).unwrap();
        let mut intents: Vec<_> = rows
            .iter()
            .map(|r| (r.run.intent.clone(), r.run.actor.clone(), r.run.gate))
            .collect();
        intents.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            intents,
            [
                (
                    format!("proofmesh verification approve {ID}"),
                    Actor::Human,
                    Gate::EnforcedAllow
                ),
                (
                    format!("proofmesh verification run {ID}"),
                    Actor::Human,
                    Gate::EnforcedAllow
                ),
            ]
        );
    }

    #[tokio::test]
    async fn a_recipe_not_as_shown_or_already_approved_runs_nothing() {
        let proofmesh = Scripted::answering(&holding("prepared"));
        let ledger = block_engine::Store::open_in_memory().unwrap();
        let asked = parking_lot::Mutex::new(Vec::new());
        let recipe = read(&proofmesh.client, proofmesh.project.path(), ID)
            .await
            .unwrap();
        let other = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &recipe,
            "h0",
            permit_all(&asked),
            into(&ledger),
        );
        assert!(other.is_err());
        let approved = Recipe {
            state: "approved".into(),
            ..recipe
        };
        let again = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &approved,
            "h1",
            permit_all(&asked),
            into(&ledger),
        );
        assert!(again.unwrap_err().contains("approved"));
        assert!(asked.lock().is_empty());
        assert!(ledger.recent_runs(10).unwrap().is_empty());
        assert!(!proofmesh.left("ran").contains("verification"));
    }

    #[tokio::test]
    async fn a_refused_approval_runs_nothing_and_a_rules_refusal_starts_nothing() {
        let proofmesh = Scripted::answering(&holding("prepared"));
        proofmesh.write("verification-approve.out", "");
        proofmesh.write("verification-approve.code", "1");
        let recipe = read(&proofmesh.client, proofmesh.project.path(), ID)
            .await
            .unwrap();
        let ledger = block_engine::Store::open_in_memory().unwrap();
        let asked = parking_lot::Mutex::new(Vec::new());
        let refused = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &recipe,
            "h1",
            permit_all(&asked),
            into(&ledger),
        );
        assert!(refused.is_err());
        assert!(!proofmesh.left("ran").contains("verification run"));
        // The approval that failed is still the person's row; the run never started.
        assert_eq!(ledger.recent_runs(10).unwrap().len(), 1);

        let stopped = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &recipe,
            "h1",
            |_| {
                Err(crate::commands::CommandError::new(
                    "rules",
                    "Tervin Rules stopped it.",
                ))
            },
            into(&ledger),
        );
        assert_eq!(stopped.unwrap_err(), "Tervin Rules stopped it.");
        assert_eq!(proofmesh.left("ran").matches("verification").count(), 1);
    }

    #[tokio::test]
    async fn a_recipe_longer_than_tervin_waits_or_an_unrecorded_approval_runs_nothing() {
        let proofmesh = Scripted::answering(
            &holding("prepared").replace(r#""timeout_s":5"#, r#""timeout_s":7200"#),
        );
        proofmesh.write("verification-approve.out", "approved\n");
        proofmesh.write("verification-approve.code", "0");
        proofmesh.write("verification-run.out", "finished\n");
        proofmesh.write("verification-run.code", "0");
        let asked = parking_lot::Mutex::new(Vec::new());
        let long = read(&proofmesh.client, proofmesh.project.path(), ID)
            .await
            .unwrap();
        let refused = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &long,
            "h1",
            permit_all(&asked),
            |_| Ok(()),
        );
        assert!(refused.unwrap_err().contains("7200 s"));
        assert!(asked.lock().is_empty());

        let short = Recipe {
            timeout: Duration::from_secs(5),
            ..long
        };
        let unrecorded = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &short,
            "h1",
            permit_all(&asked),
            |_| Err("disk full".into()),
        );
        assert!(unrecorded.unwrap_err().contains("disk full"));
        assert!(proofmesh.left("ran").contains("verification approve"));
        assert!(!proofmesh.left("ran").contains("verification run"));
    }

    #[tokio::test]
    async fn an_approval_that_prints_too_much_is_said_as_that_and_not_as_a_timeout() {
        let proofmesh = Scripted::answering(&holding("prepared"));
        proofmesh.write(
            "verification-approve.out",
            &"x".repeat(MAX_OUTPUT as usize + 10),
        );
        proofmesh.write("verification-approve.code", "0");
        let recipe = read(&proofmesh.client, proofmesh.project.path(), ID)
            .await
            .unwrap();
        let asked = parking_lot::Mutex::new(Vec::new());
        let said = approve_and_run(
            &proofmesh.client,
            proofmesh.project.path(),
            &recipe,
            "h1",
            permit_all(&asked),
            |_| Ok(()),
        )
        .unwrap_err();
        assert!(said.contains("printed more than"), "{said}");
    }
}
