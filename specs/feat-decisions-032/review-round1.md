## Review verdict

**No P1 findings. Four P2 findings and four P3 findings.** I would address the P2s before merging. All four concern the new Orbit decision path.

### P2 — Decisions can be lost when a Task is deleted

[crates/tervin-app/src/orbit.rs:2193–2208](crates/tervin-app/src/orbit.rs#L2193)

1. Launch an Orbit run that becomes BLOCKED on a question.
2. Delete its Task. The Orbit record survives on disk, and `orbit_runs` still returns it.
3. Answer the question from Agents. Orbit accepts it and exits 0.
4. `record_decision` inserts the deleted Task's ID, violating the foreign key. Retrying fails because Orbit no longer lists the question as open.

`ON DELETE SET NULL` only protects decisions inserted before deletion. It cannot protect this sequence.

Check Task ownership before invoking Orbit and handle deletion during the invocation by recording the accepted decision with a null Task link.

### P2 — Existing blocked runs cannot be answered after upgrading

[crates/tervin-app/src/orbit.rs:1027–1049](crates/tervin-app/src/orbit.rs#L1027), [2156–2160](crates/tervin-app/src/orbit.rs#L2156)

Open a run saved by the previous build with an ended child, state `BLOCKED`, and this question:

```json
{"id":"q-1","question":"Which cache?","asked_at":null}
```

The missing `text_sha256` defaults to `""`. Agents submits that empty digest. The fresh Orbit read computes a real SHA-256, so every Resolve returns `question_changed` even when the question is unchanged.

Reopening Agents reads the same cached record. Startup reconciliation skips ended BLOCKED runs at line 2384.

Compute the digest from the stored question text when loading legacy records. ID-only records need a fresh read before enabling Resolve.

### P2 — A successful answer can leave the question permanently open in Tervin

[crates/tervin-app/src/orbit.rs:2212–2215](crates/tervin-app/src/orbit.rs#L2212)

1. Orbit lists one pending question.
2. `orbit decide` succeeds, returning `open_questions: []`. The board insert succeeds.
3. The subsequent `orbit questions` invocation fails temporarily.
4. Its error is discarded. The cached record still contains the answered question.

Agents continues offering Resolve, which now returns `already_decided`. The Board withholds Resume because `resume_offered` requires an empty cached question list. Reopening either surface reads the same stale record.

Persist the successful reply's remaining-question information, or remove the confirmed answered question from the cache before attempting the optional refresh.

### P2 — Orbit's successful reply is not checked against the requested question

[crates/tervin-app/src/orbit.rs:2100–2107](crates/tervin-app/src/orbit.rs#L2100), [2176–2195](crates/tervin-app/src/orbit.rs#L2176)

Using the existing fake Orbit fixture, request `r1#q-1` with answer `disk`. Have `decide` exit 0 with:

```json
{
  "run_id": "r1",
  "question_id": "q-2",
  "answer": "memory",
  "decision_id": "dec-answer-q-2",
  "chosen_option": "memory",
  "unblocks": ["AC-2"]
}
```

Tervin records a decision for `q-1`, with answer `disk`, foreign ID `dec-answer-q-2`, and chosen option `memory`. The unique key subsequently prevents correcting it.

Deserialize and verify the returned run and question IDs before inserting. Also use Orbit's authoritative option information. The current `.or(chosen_option)` permits a caller-supplied option to be recorded even when Orbit explicitly returned null.

### P3 — Spend decisions leave an incorrect run state

[crates/tervin-app/src/orbit.rs:2100–2107](crates/tervin-app/src/orbit.rs#L2100), [2213](crates/tervin-app/src/orbit.rs#L2213)

Answer `refuse` to a BLOCKED run's last spend request. Orbit 0.5.0 can transition the run to `EXHAUSTED` and return that `run_state` in the successful reply.

Tervin discards `run_state` and refreshes only the questions. Its cached state remains BLOCKED with zero questions, so it offers Resume for an exhausted run.

I checked this against the adjacent Orbit checkout at `76b34cf`, `src/cli/commands/decide.ts:133–171`.

### P3 — Question IDs can be interpreted as CLI options

[crates/tervin-app/src/orbit.rs:2162](crates/tervin-app/src/orbit.rs#L2162)

Have the fake `orbit questions` return an open question with ID `--help`. The ID passes the exact-match check and produces:

```text
orbit decide r1 --help - --repo /project --json
```

Orbit's argument parser interprets `--help` as an option. The positional question ID is lost.

Normal Orbit-generated IDs are safe. This is argument confusion on malformed producer data. Reject leading-hyphen question IDs before invoking the CLI or terminate option parsing before the positional arguments.

### P3 — Writing stdin is outside the subprocess timeout

[crates/tervin-app/src/orbit.rs:634–650](crates/tervin-app/src/orbit.rs#L634)

Submit a 1 MiB answer to a fake Orbit process that sleeps indefinitely without reading stdin. Once the pipe fills, `write_all` waits indefinitely. The 30-second timeout has not started yet.

Run stdin writing, output draining and child waiting concurrently under the same timeout.

### P3 — The store's uniqueness guarantee can be bypassed with another project root

[crates/tervin-work/src/store.rs:1843–1858](crates/tervin-work/src/store.rs#L1843)

Create Spec `S` under `/a`, with question `Q`. Call `record_decision` twice with distinct decision IDs, the same `S` and `Q`, and project roots `/a` and `/b`.

Both pass the ownership check and unique index. `decisions_for_spec(S)` returns both, and the second insert invalidates the approval again.

The current IPC caller derives the correct root, which limits exposure. The store should nevertheless verify the owning Spec's project root inside its transaction.

## Other checks

- **Approval integrity:** Both Spec resolution and approval acquire `spec_operation`. The decision insert and approval invalidation share an immediate transaction. I found no introduced race between those command paths.
- **Migration:** I executed step 15's SQL twice against in-memory copies of every checked-in schema fixture, including both historical variant fixtures. All passed the `decisions` foreign-key check.
- **IPC:** The Rust and TypeScript request nesting, camel-case input fields, source words and serialized reply fields agree.
- **Counts:** The three Tervin Spec counting paths use the same resolution predicate. I found no new counting discrepancy for ordinary readable Specs.

This was a read-only diff review with targeted SQLite and argument-parser checks. I did not run the full Rust or UI test suites.
## What was done (2026-12-18)

The one review of the built diff (`git diff origin/v3-p4-models...HEAD` at `515b5b87`), Codex
gpt-6.3-astra, read-only. Each P2 is fixed with a test in `crates/tervin-app/tests/orbit_run.rs`
that failed before the fix:

| Finding | Fix | Test |
| --- | --- | --- |
| P2 a deleted Task loses the answer | the decision is recorded with no Task when the Task is gone | `an_orbit_answer_to_a_deleted_tasks_run_is_still_recorded` |
| P2 an older record's question can never be answered | a question saved without its digest gets the digest of its saved words on load | `a_question_saved_by_an_older_build_can_be_answered_as_shown` |
| P2 a failed re-read leaves the answered question open | the answered question leaves the record before the re-read | `an_answered_question_leaves_the_card_though_orbit_cannot_be_read_again` |
| P2 a reply for another question is recorded | the reply's run and question must be the ones asked (`orbit_reply_mismatch`), and the chosen option is Orbit's alone | `an_orbit_reply_for_another_question_records_nothing` |

The P3s are not fixed: Orbit's `run_state` after a spend refusal, a question id starting with a
hyphen, the stdin write outside the timeout, and `record_decision` trusting its caller's project
root. They are reported to the coordinator.
