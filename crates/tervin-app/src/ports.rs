//! A Task's allocated port number, not a discovered server in Block output.
//!
//! Tervin does not know whether anything else on this machine holds the number and
//! will not look. It opens no socket: an agent whose server cannot bind reports its
//! own failure. Allocation means recording a number against a Task in the board
//! database. Archive keeps that claim; deleting the Task releases it.
//!
//! The store owns the transaction so choosing a number and recording it cannot race
//! another allocator on the same database. Task 12 composes this with its launch;
//! pass the result to `LaunchConfig::with_port` after applying the profile environment.

use std::ops::RangeInclusive;
use tervin_work::{Store, TaskId, WorkError};

/// The dynamic/private range: 49152 is its lower boundary, above assigned service
/// ports, and 65535 is the largest port number. Use all 16384 numbers rather than a
/// smaller arbitrary slice because archived Tasks retain theirs. This is a policy
/// bound on recorded allocations, not a reservation against the OS or other apps.
pub const TASK_PORT_RANGE: RangeInclusive<u16> = 49152..=65535;

/// Record a Task's allocation before any agent receives it. This is blocking SQLite
/// work; an async launch caller must run it on its blocking worker.
pub fn allocate(board: &Store, task_id: &TaskId) -> Result<u16, WorkError> {
    board.allocate_task_port(task_id, TASK_PORT_RANGE, tervin_core::now())
}

/// The allocation's ownership is observed with its write, so a refused runtime
/// can release a new number without discarding an earlier launch's allocation.
pub fn allocate_for_launch(
    board: &Store,
    task_id: &TaskId,
    thread_id: &tervin_core::ThreadId,
) -> Result<(u16, bool), WorkError> {
    board.allocate_task_launch_port(task_id, thread_id, TASK_PORT_RANGE, tervin_core::now())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_work::{Filing, Isolation, MoveActor, NewCard, Task};

    fn card(board: &Store, project: &str) -> Task {
        board
            .file(&Filing {
                project_root: project,
                spec_id: None,
                plan_id: None,
                key_prefix: "PORT",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards: &[NewCard {
                    title: "Run a server".into(),
                    body: "Use the allocated port".into(),
                    role_id: None,
                    execution_mode: None,
                    isolation: Isolation::Worktree,
                    criteria: Vec::new(),
                }],
            })
            .unwrap()
            .tasks
            .remove(0)
    }

    #[test]
    fn a_lost_launch_claim_cannot_allocate_a_port_or_borrow_its_replacements_number() {
        let board = Store::open_in_memory().unwrap();
        let mut task = card(&board, "/project");
        let original = tervin_core::ThreadId::new();
        board
            .claim_task_launch(&task, &[], None, &original, None)
            .unwrap();
        task.thread_id = Some(tervin_core::ThreadId::new());
        board.update_task(&task).unwrap();
        for port in [None, Some(allocate(&board, &task.id).unwrap())] {
            task.port = port;
            board.update_task(&task).unwrap();
            let refused = allocate_for_launch(&board, &task.id, &original)
                .expect_err("a replaced launch claim must not receive a port");
            assert!(refused.to_string().contains("no longer owns"));
            assert_eq!(
                board.task(&task.id).unwrap().unwrap(),
                task,
                "a replaced claim changed its new owner's allocation"
            );
        }
    }

    #[test]
    fn an_allocation_is_recorded_before_it_is_returned() {
        let board = Store::open_in_memory().unwrap();
        let task = card(&board, "/project");
        let port = allocate(&board, &task.id).unwrap();
        assert_eq!(
            board.task(&task.id).unwrap().unwrap().port,
            Some(port),
            "the returned number was not recorded on its Task"
        );
    }

    #[test]
    fn two_allocations_are_distinct_and_recorded_on_their_tasks() {
        let board = Store::open_in_memory().unwrap();
        let first = card(&board, "/project");
        let second = card(&board, "/project");
        let a = allocate(&board, &first.id).unwrap();
        let b = allocate(&board, &second.id).unwrap();
        assert_ne!(a, b, "two Tasks were allocated the same number");
        for (task, port) in [(first, a), (second, b)] {
            assert!((49152..=65535).contains(&port), "outside the private range");
            assert_eq!(
                board.task(&task.id).unwrap().unwrap().port,
                Some(port),
                "the returned number must already be recorded on its Task"
            );
        }
    }

    #[test]
    fn retrying_an_allocation_keeps_its_number_and_does_not_edit_the_task() {
        let board = Store::open_in_memory().unwrap();
        let task = card(&board, "/project");
        let port = allocate(&board, &task.id).unwrap();
        let recorded = board.task(&task.id).unwrap().unwrap();
        assert_eq!(
            allocate(&board, &task.id).unwrap(),
            port,
            "retry allocated a different number"
        );
        assert_eq!(
            board.task(&task.id).unwrap().unwrap(),
            recorded,
            "retry rewrote a Task that already held its allocation"
        );
    }

    #[test]
    fn archived_tasks_keep_their_number_and_other_projects_cannot_take_it() {
        let board = Store::open_in_memory().unwrap();
        let owner = card(&board, "/first-project");
        let port = allocate(&board, &owner.id).unwrap();
        board.archive_task(&owner.id, tervin_core::now()).unwrap();
        let archived = board.task(&owner.id).unwrap().unwrap();
        assert!(archived.archived_at.is_some(), "fixture must be archived");
        assert_eq!(archived.port, Some(port), "archive released its number");
        assert!(
            board
                .tasks(&tervin_work::TaskFilter::default())
                .unwrap()
                .is_empty(),
            "fixture must be hidden by the default board filter"
        );

        let other = card(&board, "/second-project");
        assert_ne!(
            owner.project_root, other.project_root,
            "fixture must place the two Tasks in different projects"
        );
        assert_ne!(
            allocate(&board, &other.id).unwrap(),
            port,
            "another project's Task took an archived Task's number"
        );
        assert_eq!(allocate(&board, &owner.id).unwrap(), port);
    }

    #[test]
    fn deleting_a_task_makes_its_number_available_again() {
        let board = Store::open_in_memory().unwrap();
        let owner = card(&board, "/project");
        let port = allocate(&board, &owner.id).unwrap();
        board.delete_task(&owner.id).unwrap();
        assert!(
            board.task(&owner.id).unwrap().is_none(),
            "fixture must be deleted"
        );
        let next = card(&board, "/project");
        assert_eq!(
            allocate(&board, &next.id).unwrap(),
            port,
            "deletion did not make the released number available"
        );
    }

    #[test]
    fn an_exhausted_range_refuses_without_changing_any_task() {
        let board = Store::open_in_memory().unwrap();
        let first = card(&board, "/project");
        let second = card(&board, "/project");
        let refused = card(&board, "/project");
        // Two numbers exercise both inclusive endpoints, then exhaustion on a third
        // Task, without filing the entire production range merely to fill it.
        let range = 60000..=60001;
        let a = board
            .allocate_task_port(&first.id, range.clone(), tervin_core::now())
            .unwrap();
        let b = board
            .allocate_task_port(&second.id, range.clone(), tervin_core::now())
            .unwrap();
        assert_eq!((a, b), (60000, 60001), "fixture must fill both endpoints");
        let before = board.tasks(&tervin_work::TaskFilter::default()).unwrap();
        let error = board
            .allocate_task_port(&refused.id, range.clone(), tervin_core::now())
            .unwrap_err();
        assert!(
            matches!(
                error,
                WorkError::PortRangeExhausted {
                    start: 60000,
                    end: 60001
                }
            ),
            "exhaustion must name the refused range: {error}"
        );
        assert_eq!(
            board.tasks(&tervin_work::TaskFilter::default()).unwrap(),
            before,
            "exhaustion changed a Task"
        );
        assert_eq!(
            board
                .allocate_task_port(&first.id, range.clone(), tervin_core::now())
                .unwrap(),
            a,
            "an existing owner must still be able to retry a full range"
        );
        board.delete_task(&first.id).unwrap();
        assert_eq!(
            board
                .allocate_task_port(&refused.id, range, tervin_core::now())
                .unwrap(),
            a,
            "a released number in a formerly full range must be reusable"
        );
    }

    #[test]
    fn a_missing_task_and_an_invalid_range_are_typed_refusals() {
        let board = Store::open_in_memory().unwrap();
        let missing = TaskId::new();
        assert!(
            matches!(allocate(&board, &missing), Err(WorkError::TaskNotFound(id)) if id == missing)
        );
        let task = card(&board, "/project");
        // Zero means let the OS choose, and a reversed range has no candidate.
        for range in [0..=1, RangeInclusive::new(60001, 60000)] {
            assert!(matches!(
                board.allocate_task_port(&task.id, range, tervin_core::now()),
                Err(WorkError::Invalid(_))
            ));
        }
        assert_eq!(
            board.task(&task.id).unwrap().unwrap(),
            task,
            "refusal edited the Task"
        );
    }

    #[test]
    fn allocating_after_an_edit_and_archive_keeps_every_other_field() {
        let board = Store::open_in_memory().unwrap();
        let task = card(&board, "/project");
        board
            .patch_task(
                &task.id,
                &tervin_work::TaskEdit {
                    title: Some("Changed title".into()),
                    body: Some("Changed body".into()),
                    ..Default::default()
                },
                tervin_core::now(),
            )
            .unwrap();
        board.archive_task(&task.id, tervin_core::now()).unwrap();
        let mut expected = board.task(&task.id).unwrap().unwrap();
        assert_ne!(
            expected.body, task.body,
            "fixture must carry the newer edit"
        );
        assert!(
            expected.archived_at.is_some(),
            "fixture must carry the archive"
        );
        let port = allocate(&board, &task.id).unwrap();
        let actual = board.task(&task.id).unwrap().unwrap();
        expected.port = Some(port);
        expected.updated_at = actual.updated_at;
        assert_eq!(
            actual, expected,
            "allocation overwrote fields it does not own"
        );
    }

    #[test]
    fn reopening_the_board_keeps_live_and_archived_allocations() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("board.sqlite3");
        let board = Store::open(&path).unwrap();
        let first = card(&board, "/project");
        let second = card(&board, "/project");
        let a = allocate(&board, &first.id).unwrap();
        let b = allocate(&board, &second.id).unwrap();
        board.archive_task(&first.id, tervin_core::now()).unwrap();
        drop(board);
        let reopened = Store::open(&path).unwrap();
        assert_eq!(
            (
                reopened.task(&first.id).unwrap().unwrap().port,
                reopened.task(&second.id).unwrap().unwrap().port,
            ),
            (Some(a), Some(b)),
            "reopening lost a recorded port before any reallocation"
        );
        assert_eq!(allocate(&reopened, &first.id).unwrap(), a);
        assert_eq!(allocate(&reopened, &second.id).unwrap(), b);
        let next = card(&reopened, "/project");
        let c = allocate(&reopened, &next.id).unwrap();
        assert!(
            ![a, b].contains(&c),
            "reopening forgot a recorded allocation"
        );
    }

    #[test]
    fn competing_connections_allocate_distinct_numbers_and_record_each_one() {
        use std::sync::Barrier;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("board.sqlite3");
        // Four independent connections expose a database race a shared Store's
        // mutex would hide. Eight rounds put each participant back into contention.
        let participants: Vec<_> = (0..4)
            .map(|_| {
                let board = Store::open(&path).unwrap();
                let tasks: Vec<_> = (0..8).map(|_| card(&board, "/project")).collect();
                (board, tasks)
            })
            .collect();
        let barrier = Barrier::new(participants.len());
        let results = std::thread::scope(|scope| {
            let workers: Vec<_> = participants
                .iter()
                .map(|(board, tasks)| {
                    let barrier = &barrier;
                    scope.spawn(move || {
                        tasks
                            .iter()
                            .map(|task| {
                                barrier.wait();
                                (task.id.clone(), allocate(board, &task.id))
                            })
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            workers
                .into_iter()
                .flat_map(|worker| worker.join().unwrap())
                .collect::<Vec<_>>()
        });
        let mut ports = std::collections::BTreeSet::new();
        let observer = Store::open(&path).unwrap();
        assert_eq!(
            results.len(),
            32,
            "every fixture Task must have attempted allocation"
        );
        for (id, result) in results {
            let port = result.expect("competing allocator lost the write transaction");
            assert!(
                ports.insert(port),
                "competing allocators returned the same number"
            );
            assert_eq!(
                observer.task(&id).unwrap().unwrap().port,
                Some(port),
                "allocation was not durably recorded"
            );
        }
    }

    #[tokio::test]
    async fn the_allocated_number_reaches_a_real_acp_agent_under_both_names() {
        use agent_runtime::{AcpRuntime, AgentRuntime, LaunchConfig};
        use std::time::Duration;
        use tervin_core::ThreadId;

        let python = "/usr/bin/python3";
        if !std::path::Path::new(python).is_file() {
            eprintln!("skipped: the ACP environment fixture needs /usr/bin/python3");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let board = Store::open_in_memory().unwrap();
        let task = card(&board, "/project");
        let port = allocate(&board, &task.id).unwrap();
        // This agent speaks the real handshake over pipes and records only the two
        // fixture variables, from its own environment, before answering session/new.
        let script = r#"
import json, os, sys
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {}, 'authMethods': []}
    elif method == 'session/new':
        with open('observed.json', 'w') as record:
            json.dump([os.environ.get('PORT'), os.environ.get('TERVIN_PORT')], record)
        result = {'sessionId': 'port-fixture'}
    else:
        continue
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;
        let runtime = AcpRuntime::custom(
            "port-fixture",
            "Port fixture",
            python,
            vec!["-c".into(), script.into()],
        );
        let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
        config.env = vec![
            ("PORT".into(), "old-port".into()),
            ("TERVIN_PORT".into(), "old-tervin-port".into()),
        ];
        let config = config.with_port(Some(port));
        // The same thirty seconds the adapter's other real Python fixtures allow
        // for interpreter startup on a loaded machine, not a product launch timeout.
        let launched = tokio::time::timeout(Duration::from_secs(30), runtime.launch(config))
            .await
            .unwrap()
            .unwrap();
        launched.session.shutdown().await.unwrap();
        let observed: Vec<Option<String>> =
            serde_json::from_slice(&std::fs::read(dir.path().join("observed.json")).unwrap())
                .unwrap();
        assert_eq!(
            observed,
            vec![Some(port.to_string()), Some(port.to_string())],
            "the agent did not receive its Task's number under both names"
        );
    }
}
