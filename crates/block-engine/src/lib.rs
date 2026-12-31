//! Tervin Blocks: grouping, metadata, persistence, and search.
//!
//! A Block is one submitted command and everything Tervin learned about it. The
//! crate has three layers that stay separate on purpose:
//!
//! - [`builder`] turns a live byte stream plus shell signals into Blocks.
//! - [`parse`] recovers best-effort structure — paths, ports, diagnostics — from
//!   output, without ever replacing the raw text.
//! - [`store`] persists Blocks locally and makes them searchable.
//!
//! [`nested`] sits beside them: it reads a submitted command line and says
//! whether the pane has just been handed to somewhere Tervin's hook does not
//! reach — an SSH host, a container, a second shell. What the pane does with that
//! is [`PaneIntegration`], which the builder announces as it changes: a pane that
//! has stopped being able to see anything says so instead of going quiet.

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod builder;
pub mod extension;
pub mod far;
pub mod model;
pub mod nested;
pub mod notebook;
pub mod parse;
pub mod query;
pub mod routing_file;
pub mod run;
pub mod saved;
pub mod sidecar_file;
pub mod spec_file;
pub mod speckit;
pub mod store;
pub mod trigger;
pub mod workflow;
pub mod workspace_dir;

pub use builder::{
    remote_name, sweep_spills, BlockBuilder, BlockEvent, ExpandAliases, MissingMark,
    PaneIntegration,
};
pub use model::{
    Annotation, Block, BlockOutput, BlockStatus, CommandHit, GitContext, ParsedDiagnostic,
    ParsedOutput, PathHit, RecentDir, TestSummary,
};
pub use nested::{NestedEnvironment, NestedKind};
// Only the document itself: `Cell`, `Segment` and `RunRef` are words with other meanings
// in a terminal, and `notebook::Cell` at a call site says which one is meant.
pub use notebook::Notebook;
pub use query::{BlockFact, BlockFilter, BlockSummary, SortOrder};
pub use run::{verify, Actor, Gate, Outcome, Run, SealedRun, Verification, GENESIS};
pub use saved::{Parameter, SavedCommand};
pub use spec_file::{Frontmatter, ParsedSpec, Question, Requirement, SpecCriterion};
pub use store::{
    AuditRecord, FileAttribution, OutputPage, PromptFilter, PromptHit, RecordedSetting, Store,
    StoreError, ThreadPage, ThreadUsage, UnclassifiedRuntime, UsageEntry, AUDIT_BATCH,
};
pub use trigger::{
    CompiledTriggers, Fired, ProjectRead, Trigger, TriggerAction, TriggerHit, TriggerProblem,
    TriggerScanner, TriggerSource, TriggerTrouble,
};
pub use workflow::{Step, Workflow, WorkflowError, WorkflowParameter};
pub use workspace_dir::{
    Dockerfile, Document, FileCommand, FileThreadStart, FileTrigger, Found, Member, Problem,
    Trouble, Workspace,
};

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_core::{PaneId, SessionId};

    fn sample(command: &str, status: BlockStatus, output: &str) -> Block {
        let mut b = Block::new(
            PaneId::new(),
            SessionId::new(),
            command,
            "/Users/dev/proj",
            "local",
        );
        b.status = status;
        b.exit_code = Some(match status {
            BlockStatus::Succeeded => 0,
            BlockStatus::Failed => 1,
            _ => 0,
        });
        b.output.inline = output.as_bytes().to_vec();
        b.output.total_bytes = output.len() as u64;
        b.parsed = parse::extract(output, "/Users/dev/proj");
        b
    }

    #[test]
    fn round_trips_a_block_through_the_store() {
        let store = Store::open_in_memory().unwrap();
        let mut block = sample("cargo build", BlockStatus::Failed, "error[E0308]: nope\n");
        block.tags = vec!["build".to_string()];
        block.note = Some("investigating".to_string());
        store.upsert_block(&block).unwrap();

        let loaded = store.get_block(&block.id).unwrap().unwrap();
        assert_eq!(loaded.command, "cargo build");
        assert_eq!(loaded.status, BlockStatus::Failed);
        assert_eq!(loaded.tags, vec!["build".to_string()]);
        assert_eq!(loaded.note.as_deref(), Some("investigating"));
        assert_eq!(loaded.parsed.error_count, 1);
    }

    #[test]
    fn finds_blocks_by_output_text() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&sample(
                "npm run dev",
                BlockStatus::Succeeded,
                "ready on 5173",
            ))
            .unwrap();
        store
            .upsert_block(&sample("cargo test", BlockStatus::Succeeded, "all green"))
            .unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("ready".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].command, "npm run dev");
    }

    #[test]
    fn search_input_with_fts_operators_does_not_error() {
        // Users type mid-thought. Quotes and operators must not raise a parse
        // error and break the search box.
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&sample("echo hi", BlockStatus::Succeeded, "hi there"))
            .unwrap();

        for probe in ["\"unclosed", "AND", "a OR", "* *", "NEAR(", ""] {
            let res = store.query_blocks(&BlockFilter {
                text: Some(probe.to_string()),
                ..Default::default()
            });
            assert!(res.is_ok(), "query {probe:?} errored: {:?}", res.err());
        }
    }

    #[test]
    fn search_is_incremental_on_prefixes() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&sample(
                "kubectl get pods",
                BlockStatus::Succeeded,
                "running",
            ))
            .unwrap();
        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("kubec".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(
            hits.len(),
            1,
            "prefix search should match as the user types"
        );
    }

    #[test]
    fn filters_by_status_and_bookmark() {
        let store = Store::open_in_memory().unwrap();
        let ok = sample("true", BlockStatus::Succeeded, "");
        let mut bad = sample("false", BlockStatus::Failed, "");
        bad.bookmarked = true;
        store.upsert_block(&ok).unwrap();
        store.upsert_block(&bad).unwrap();

        let failures = store.query_blocks(&BlockFilter::failures()).unwrap();
        assert_eq!(failures.len(), 1);
        assert_eq!(failures[0].command, "false");

        let marked = store
            .query_blocks(&BlockFilter {
                bookmarked_only: true,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(marked.len(), 1);
    }

    #[test]
    fn tag_filter_does_not_match_a_longer_tag() {
        // Filtering by `api` must not pull in `api-tests`.
        let store = Store::open_in_memory().unwrap();
        let mut a = sample("one", BlockStatus::Succeeded, "");
        a.tags = vec!["api".to_string()];
        let mut b = sample("two", BlockStatus::Succeeded, "");
        b.tags = vec!["api-tests".to_string()];
        store.upsert_block(&a).unwrap();
        store.upsert_block(&b).unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                tags: vec!["api".to_string()],
                ..Default::default()
            })
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].command, "one");
    }

    #[test]
    fn cwd_filter_matches_subdirectories() {
        let store = Store::open_in_memory().unwrap();
        let mut nested = sample("ls", BlockStatus::Succeeded, "");
        nested.cwd = "/Users/dev/proj/src/api".to_string();
        store.upsert_block(&nested).unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                cwd_prefix: Some("/Users/dev/proj".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(hits.len(), 1);
    }

    #[test]
    fn summaries_are_bounded_even_for_huge_output() {
        // A history list must not drag a quarter-megabyte per row across IPC.
        let store = Store::open_in_memory().unwrap();
        let big = "x".repeat(200_000);
        store
            .upsert_block(&sample("cat big.log", BlockStatus::Succeeded, &big))
            .unwrap();

        let hits = store.query_blocks(&BlockFilter::recent(10)).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(
            hits[0].preview.len() <= 2100,
            "preview was {} chars",
            hits[0].preview.len()
        );
        // The true size is still reported, so the UI can say what it is hiding.
        assert_eq!(hits[0].output_total, 200_000);
    }

    #[test]
    fn updating_tags_updates_the_search_index() {
        let store = Store::open_in_memory().unwrap();
        let block = sample("deploy", BlockStatus::Succeeded, "");
        store.upsert_block(&block).unwrap();
        store.set_tags(&block.id, &["release".to_string()]).unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("release".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(hits.len(), 1, "tag change should be searchable");
        assert_eq!(store.all_tags().unwrap(), vec!["release".to_string()]);
    }

    #[test]
    fn a_note_makes_a_block_findable_by_a_word_it_never_printed() {
        // The whole point of annotating scrollback: the command and the output are fixed
        // and neither says why the run mattered. A note is the only searchable text on a
        // Block that the machine did not produce.
        let store = Store::open_in_memory().unwrap();
        let block = sample("cargo build --release", BlockStatus::Failed, "error[E0308]");
        store.upsert_block(&block).unwrap();
        store
            .set_note(&block.id, Some("the linker flag Marta suggested"))
            .unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("Marta".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(
            hits.len(),
            1,
            "a note has to be searchable to be worth writing"
        );
        assert_eq!(hits[0].command, "cargo build --release");
        // And the note comes back on the row, so the list can draw what was written
        // without a second fetch per Block.
        assert_eq!(
            hits[0].note.as_deref(),
            Some("the linker flag Marta suggested")
        );
    }

    #[test]
    fn clearing_a_note_takes_its_words_out_of_the_search_index() {
        // A note removed from the row but left in the index is worse than no annotation
        // at all: History keeps returning a Block for a word that is nowhere on it, and
        // there is nothing on screen to delete to make it stop.
        let store = Store::open_in_memory().unwrap();
        let block = sample("terraform apply", BlockStatus::Succeeded, "12 added");
        store.upsert_block(&block).unwrap();
        store.set_note(&block.id, Some("staging teardown")).unwrap();
        store.set_note(&block.id, None).unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("teardown".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert!(hits.is_empty(), "cleared note still indexed: {hits:?}");
        assert_eq!(store.get_block(&block.id).unwrap().unwrap().note, None);
    }

    #[test]
    fn an_annotation_makes_its_block_findable_by_a_word_the_command_never_printed() {
        // The half of "survives a relaunch, and is findable in History" that the Block's
        // own `note` column was standing in for. An annotation is anchored to lines, so
        // reaching it by expanding the Block means already knowing which Block it is on —
        // which is the question History exists to answer. Three weeks later "flaky" is all
        // that is left of the memory.
        let store = Store::open_in_memory().unwrap();
        let block = sample(
            "cargo test -p rules-engine",
            BlockStatus::Failed,
            "1 failed",
        );
        store.upsert_block(&block).unwrap();
        store
            .add_annotation(&block.id, 40, 42, "flaky, rerun passed")
            .unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("flaky".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(
            hits.len(),
            1,
            "an annotation nobody can search for is a note in a drawer"
        );
        assert_eq!(hits[0].command, "cargo test -p rules-engine");

        // And the two indexes do not shadow one another: what the command printed is
        // still findable on the same Block.
        let printed = store
            .query_blocks(&BlockFilter {
                text: Some("failed".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(
            printed.len(),
            1,
            "output search broke when annotations joined it"
        );
    }

    #[test]
    fn removing_an_annotation_takes_its_words_out_of_the_search_index() {
        // The same failure `clearing_a_note_takes_its_words_out_of_the_search_index`
        // guards against, one table over: a Block returned for a word that is no longer
        // written anywhere on it, with nothing on screen to delete to make it stop.
        let store = Store::open_in_memory().unwrap();
        let block = sample("terraform plan", BlockStatus::Succeeded, "no changes");
        store.upsert_block(&block).unwrap();
        let annotation = store
            .add_annotation(&block.id, 1, 1, "zebraphant marker word")
            .unwrap();
        store.remove_annotation(&annotation.id).unwrap();

        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("zebraphant".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert!(
            hits.is_empty(),
            "removed annotation still indexed: {hits:?}"
        );
    }

    #[test]
    fn an_annotation_written_before_the_index_existed_is_findable_after_a_reopen() {
        // What an upgrade looks like. The rows are already in `block_annotations`; the
        // index is not, because it did not exist when they were written. A feature that
        // only worked for notes written after the update would be a search box that
        // answers differently depending on when you wrote the thing you are looking for.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");

        let block_id = {
            let store = Store::open(&path).unwrap();
            let block = sample("pytest -k auth", BlockStatus::Failed, "AssertionError");
            store.upsert_block(&block).unwrap();
            store
                .add_annotation(&block.id, 3, 5, "quarantined until the fixture lands")
                .unwrap();
            block.id
        };

        // The state a database written before this change is in: the note is stored and
        // nothing indexed it. Emptied through SQLite directly rather than through a
        // method added for the test, because a production API for un-indexing is a way to
        // reach the broken state from the running app.
        {
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute("DELETE FROM annotations_fts", []).unwrap();
        }

        let store = Store::open(&path).unwrap();
        let hits = store
            .query_blocks(&BlockFilter {
                text: Some("quarantined".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(
            hits.len(),
            1,
            "opening the database did not backfill the index"
        );
        assert_eq!(hits[0].id, block_id);
    }

    #[test]
    fn full_output_reads_back_from_the_spill_file() {
        let store = Store::open_in_memory().unwrap();
        let dir = std::env::temp_dir().join(format!("tervin-spill-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let spill = dir.join("out.raw");
        let whole = "COMPLETE OUTPUT ON DISK".repeat(100);
        std::fs::write(&spill, &whole).unwrap();

        let mut block = sample("big", BlockStatus::Succeeded, "only the head");
        block.output.spill_path = Some(spill.clone());
        block.output.total_bytes = whole.len() as u64;
        store.upsert_block(&block).unwrap();

        // "The raw terminal output is always available" — including the part
        // that never fit in the row.
        let full = store.read_full_output(&block.id).unwrap();
        assert_eq!(full.len(), whole.len());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn appends_and_reads_a_thread_timeline_in_order() {
        use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadId, Tier};
        let store = Store::open_in_memory().unwrap();
        let thread = ThreadId::new();
        let agent = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);

        for text in ["first", "second", "third"] {
            let ev = TervinEvent::new(
                agent.clone(),
                text,
                EventPayload::AgentMessage {
                    text: text.to_string(),
                    is_reasoning: false,
                    parent_tool_use_id: None,
                },
            )
            .with_thread(thread.clone());
            store.append_event(&ev, None).unwrap();
        }

        let events = store.thread_events(&thread, 50).unwrap();
        assert_eq!(events.len(), 3);
        // Insertion order, not timestamp order: events inside one millisecond
        // must not shuffle.
        assert_eq!(events[0].summary, "first");
        assert_eq!(events[2].summary, "third");
    }

    #[test]
    fn audit_log_is_append_only_and_ordered_newest_first() {
        let store = Store::open_in_memory().unwrap();
        store
            .append_audit(
                None,
                "tervin",
                "rm -rf build",
                "requested",
                None,
                None,
                None,
                None,
                None,
            )
            .unwrap();
        store
            .append_audit(
                None,
                "user",
                "rm -rf build",
                "decided",
                Some("denied"),
                Some("tervin"),
                Some("once"),
                None,
                None,
            )
            .unwrap();

        let records = store.recent_audit(10).unwrap();
        assert_eq!(records.len(), 2);
        assert_eq!(records[0].phase, "decided");
        assert_eq!(records[0].decision.as_deref(), Some("denied"));
    }

    #[test]
    fn a_decision_names_when_it_was_asked_only_where_one_request_has_its_call() {
        // How long a person took to answer (spec 016 T025): the decided row's time minus its
        // request's, and nothing where the request cannot be told apart.
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let thread = tervin_core::ThreadId::new();
        let write = |thread: Option<&tervin_core::ThreadId>, phase, call| {
            store
                .append_call_audit(
                    thread,
                    "agent",
                    "ls",
                    phase,
                    (phase == "decided").then_some("approved"),
                    None,
                    None,
                    None,
                    None,
                    call,
                )
                .unwrap()
        };
        let asked = write(Some(&thread), "requested", Some("once"));
        write(Some(&thread), "decided", Some("once"));
        // Asked again with the same call, as a raised token limit does.
        write(Some(&thread), "requested", Some("twice"));
        write(Some(&thread), "requested", Some("twice"));
        write(Some(&thread), "decided", Some("twice"));
        // No Thread, or no call id: nothing to pair by.
        write(None, "requested", Some("loose"));
        write(None, "decided", Some("loose"));
        write(Some(&thread), "requested", None);
        write(Some(&thread), "decided", None);

        let records = store.recent_audit(20).unwrap();
        let asked_ts = records.iter().find(|r| r.id == asked).unwrap().ts.clone();
        let answers: Vec<_> = records
            .iter()
            .filter(|r| r.phase == "decided")
            .map(|r| r.asked_at.clone())
            .collect();
        assert_eq!(answers, vec![None, None, None, Some(asked_ts)]);
        assert!(records
            .iter()
            .filter(|r| r.phase == "requested")
            .all(|r| r.asked_at.is_none()));
    }

    #[test]
    fn a_clock_set_back_does_not_list_a_decision_below_the_one_it_followed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.sqlite3");
        let store = Store::open(&path).unwrap();
        let decide = |verdict| {
            store
                .append_audit(
                    None,
                    "tervin",
                    "rm -rf build",
                    "decided",
                    Some(verdict),
                    None,
                    None,
                    None,
                    None,
                )
                .unwrap()
        };
        decide("held");
        // The same as the clock having been set back between the two.
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute("UPDATE audit SET ts = '2999-01-01T00:00:00.000Z'", [])
            .unwrap();
        decide("denied");

        let records = store.recent_audit(10).unwrap();
        assert_eq!(records[0].decision.as_deref(), Some("denied"));
    }

    #[test]
    fn a_decision_with_no_thread_is_reachable_by_the_id_of_the_row_it_was_written_to() {
        // A trigger's command and a `send-text --submit` are gated by the same arbiter and
        // write the same pair with `thread_id` NULL. The id is what the dispatcher keeps
        // and what reaches the decision.
        let store = Store::open_in_memory().unwrap();
        let allowed = store
            .append_audit(
                None,
                "tervin",
                "cargo fmt",
                "decided",
                Some("allowed"),
                Some("tervin"),
                None,
                None,
                Some("a rule allowed it"),
            )
            .unwrap();

        assert_eq!(
            store.gate_of_decision(&allowed).unwrap(),
            Some(crate::run::Gate::EnforcedAllow)
        );
    }

    #[test]
    fn one_decision_about_a_command_does_not_answer_for_another_decision_about_it() {
        // Why the key is the row and not the action text. Two decisions about one command
        // line are ordinary — two panes, two directories, two rules — and the pair a
        // looser key would confuse is an `allowed` and a `denied`. Either way round, the
        // ledger would report a verdict nothing gave about the command it names.
        let store = Store::open_in_memory().unwrap();
        let mut written = Vec::new();
        for verdict in ["allowed", "denied"] {
            written.push(
                store
                    .append_audit(
                        None,
                        "tervin",
                        "cargo fmt",
                        "decided",
                        Some(verdict),
                        Some("tervin"),
                        None,
                        None,
                        None,
                    )
                    .unwrap(),
            );
        }

        assert_eq!(
            store.gate_of_decision(&written[0]).unwrap(),
            Some(crate::run::Gate::EnforcedAllow),
            "the older decision answered with the newer one's verdict"
        );
        assert_eq!(
            store.gate_of_decision(&written[1]).unwrap(),
            Some(crate::run::Gate::EnforcedDeny)
        );
    }

    #[test]
    fn a_request_and_a_row_this_database_never_held_are_both_no_decision_at_all() {
        // A `requested` row's decision column is empty, and reading that emptiness as
        // anything would report a verdict nobody gave. An id from a database restored
        // from a partial copy is the same answer for the same reason: `None` is "there is
        // no record of a gate here", which the ledger writes down as `ungated`.
        let store = Store::open_in_memory().unwrap();
        let requested = store
            .append_audit(
                None,
                "trigger “Rust error”",
                "cargo fmt",
                "requested",
                None,
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();

        assert_eq!(store.gate_of_decision(&requested).unwrap(), None);
        assert_eq!(store.gate_of_decision("no-such-row").unwrap(), None);
    }

    #[test]
    fn a_held_row_is_not_a_decision() {
        // `held` is written on the way *into* a wait and the wait's outcome is a later
        // row, so reading it as one would report a decision that had not been taken.
        let store = Store::open_in_memory().unwrap();
        let thread = tervin_core::ThreadId::new();
        let held = store
            .append_audit(
                Some(&thread),
                "tervin",
                "rm -rf /",
                "decided",
                Some("held"),
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();

        assert_eq!(store.gate_of_decision(&held).unwrap(), None);
    }

    #[test]
    fn workspaces_round_trip() {
        let store = Store::open_in_memory().unwrap();
        store
            .save_workspace("api", "API service", r#"{"panes":2}"#)
            .unwrap();
        assert_eq!(
            store.load_workspace("api").unwrap().as_deref(),
            Some(r#"{"panes":2}"#)
        );
        assert_eq!(store.list_workspaces().unwrap().len(), 1);
    }

    #[test]
    fn a_forgotten_workspace_leaves_the_listing_and_its_neighbours_alone() {
        // The listing is the only way the UI finds a saved arrangement, so a delete that
        // missed would leave a row that can be opened and never removed, and a delete
        // that over-matched would take the saved session with it.
        let store = Store::open_in_memory().unwrap();
        store
            .save_workspace("layout:api", "API service", r#"{"version":1}"#)
            .unwrap();
        store
            .save_workspace("last-session", "Last session", r#"{"version":1}"#)
            .unwrap();

        store.delete_workspace("layout:api").unwrap();

        let remaining = store.list_workspaces().unwrap();
        assert_eq!(remaining.len(), 1, "{remaining:?}");
        assert_eq!(remaining[0].0, "last-session");
        assert!(store.load_workspace("layout:api").unwrap().is_none());
    }
}
