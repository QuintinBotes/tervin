# Round 1: what was done with each finding

One independent read-only review of `c7f50004` (Codex, `gpt-6.3-astra`, high). Its text is below, whole.
Each fix has a test that names it, in `crates/tervin-app/tests/scf_runner.rs` unless it says otherwise.
The tests were written with the fixes. Afterwards 13 of the host's fixes were undone one at a time, and the
test named here failed each time. The refusals of 3 and 16, 20 to 23 and the window's were not undone.

**Fixed**

| # | Fix | Test |
|---|---|---|
| 1 | The sheet shows every commit with its author, committer, message and own change; a branch with a merge is not sent | `a_commit_that_takes_back_another_is_shown_and_a_merge_is_not_sent`, `what_a_bundle_sends_is_a_straight_line_of_named_commits_or_refused` (git-service) |
| 3, 16 | Archive, delete, approve, reject, arena, Orbit and a partner's implementation are refused while the lease is held | `every_command_that_ends_or_hands_on_a_task_asks_whether_it_is_leased` (reads the source: the commands need a running app) |
| 4 | The sheet names the run, and is drawn only while the field names it too | `a_run_is_leased_only_after_it_was_shown_and_once` (UI) |
| 5 | A worktree git cannot read blocks the sending and not Give it back | `a_run_whose_worktree_git_cannot_read_can_still_be_given_back` |
| 6, 7 | A refused renewal or a changed server waits for the result's answer, and is acted on after it | `what_ends_a_lease_while_its_result_is_out_waits_for_the_results_answer` |
| 8 | Only 204 says a result or a batch arrived | `only_scfs_own_answer_says_a_result_or_a_batch_arrived` |
| 9 | A result is not sent before the events are; a batch still out is answered before the lease ends | `a_result_waits_for_the_events_before_it` |
| 10 | A repeat is the same batch | `a_batch_repeated_is_the_same_batch_whatever_came_since` |
| 11 | The lease is read again just before the agent starts | `a_lease_that_ends_while_a_launch_is_prepared_starts_no_agent` |
| 13 | What was shown is kept by server and project, and a press for another asks it nothing | `a_run_shown_on_one_server_is_asked_of_no_other` |
| 15 | A branch name that is not plain is not used | `a_lease_tervin_cannot_work_on_keeps_no_token_and_says_what_scf_will_do` |
| 17 | A name with a dot goes as "other"; a model that is not a plain name is not claimed | `an_event_says_the_tool_the_decision_and_counts_and_nothing_an_agent_wrote` |
| 18 | The lease's token is kept out of what Ask SCF says | `the_lease_token_is_in_no_store_ledger_prompt_environment_or_answer` |
| 20 | The commits are read as stored, as the bundle reads them | by construction: one `run_exact` for both |
| 21 | Submodules at any depth | not tested on its own |
| 22 | The model is the last observed or none; the worktree claims "no container" and nothing of an agent's own sandbox | the attestation tests |
| 23 | The bundle's size is read before the bundle | `a_bundle_holds_the_one_branch_it_was_asked_for_and_names_no_other` (git-service) |
| P3 | The counts, the timeout and the token in SECURITY.md; the kept fields in the plan; "Any work stays" | |

**Not a fault**

- 2: SCF's `RunnerEvent` has `gated: bool = False` and refuses only a true one (`runner.py`, `_reportable`,
  at `30de54b0f`). The brief said it loosely.

**Left, and why**

- 12: a second Tervin that starts while a request is out writes "answer not seen" for it, and the first
  one's own row is then refused. It is `scf-act-042`'s marker, for every acting request and not this
  one's; it needs a mark of which process is alive. The card still says what SCF answered.
- 14: SCF names a repository as `owner/name` and no host, in the board and in the lease. The sheet shows
  the name, and a commit the project does not have is said before a launch.
- 15, the branch a person edits in the launch sheet: their choice, and the result sheet says under which
  name the commits go.
- 19: a Task whose lease could not be kept stays as an ordinary Task, whose text says it is SCF's. The
  two are in two databases. The press says so.
- P3: an open runner panel is not told of another window's lease (the host refuses the press); a lease
  shorter than 15 seconds (SCF's default is 300); ARCHITECTURE.md's older general text on launches.

# Review of SCF runner #328

**Recommendation: request changes before merging.** I found four P1 issues involving consent, event delivery and lease recovery. The implementation has a sound foundation, particularly the separation of the lease token from the persisted lease and the use of a scratch repository for bundling.

I reviewed `scf-runner-328` at `c7f50004` against `origin/scf-act-042` at `39553430`, including the surrounding launch, agent adapter, Ledger and Git code. This was an offline, read-only review. `git diff --check` passed. I did not run the test suites, start a server or contact a network.

File references below use `scf_runner.rs`, `scf.rs` and `work.rs` for files under `crates/tervin-app/src/`, and `git-service` for `crates/git-service/src/lib.rs`.

## P1 — Fix before merging

### 1. The bundle can contain work the person never saw

**`scf_runner.rs:1394–1417, 1447–1469, 1502–1521`; `git-service:2160–2172`; `ScfResult.tsx:83–109`**

1. An agent commits a file, then removes it in a subsequent commit. Alternatively, it merges another local branch into the Task branch.
2. The sheet displays the difference between the base and the final tree.
3. The removed file is absent from that difference. A merge can similarly conceal intermediate changes.
4. The bundle includes the reachable intermediate commits and their objects, including the removed file's contents. Their commit messages and author identities also leave the machine.
5. The digest check succeeds because the head has not changed.

The scratch repository restricts the advertised ref. It does not restrict the history reachable from that ref.

**Smallest fix:** enumerate the exact commits in the outgoing range and show their identities, authors, messages and individual changes. Refuse merge histories until the sheet can account for every included parent. Explicitly identify binary additions, renames and mode changes. Bind the reviewed manifest to the send.

This is also a direct contradiction of `SECURITY.md:185`, which says the outgoing information is all on the sheet first.

### 2. The event encoder always includes `gated`, including on prohibited event types

**`scf_runner.rs:319–323, 401–412, 424–434, 851–854`; `tests/scf_runner.rs:1004–1027`**

1. A tool request or cost update enters the queue.
2. `queue_call` always serializes `"gated": gated`, including `false`.
3. Under the supplied protocol rule that `gated` is accepted only on permission events, `tool.completed` and `git.changed`, this is an invalid event.
4. A 422 drops the entire batch, including otherwise valid events alongside it.

The test explicitly requires the prohibited field on `tool.requested`. The mock server accepts it without schema validation.

**Smallest fix:** omit the field altogether on `tool.requested` and `cost.updated`. Make the test server reject its presence there, and assert absence in the serialized request. If SCF actually permits an explicit `false`, the protocol description and plan need to say that precisely.

### 3. Archiving a leased Task strands the lease

**`work.rs:2631–2635, 2657–2665, 4931–4955, 6938–6944`; `useBoard.ts:935–943`; `scf_runner.rs:601–650`**

1. Lease a run.
2. Choose Archive on the Task. The delete path checks the lease, but the archive path does not.
3. The board's ordinary listing excludes archived Tasks.
4. The only controls for sending or giving back the lease disappear.
5. Renewal continues, and the global lease lock prevents taking another run.

This can happen immediately after leasing, without launching an agent.

**Smallest fix:** apply the held-or-sending refusal to archive in the host, and explain it in the menu. Also make the held lease reachable from the runner panel independently of the board's normal filters.

### 4. A late lookup can lease the wrong run

**`ScfRunner.tsx:53–60, 84–89, 97–106`; `scf.dom.test.tsx:390–412`**

1. Enter run A and press Look.
2. While the request is pending, replace the input with run B. The input remains editable.
3. A's answer arrives and installs A's sheet.
4. The visible input says B. The sheet shows no run ID.
5. Pressing Lease takes A, using its valid digest.

SCF leases that run only once, so the mistake cannot be undone by simply looking again.

The existing DOM test even changes the input to `r-8` and asserts that the lease call uses `r-7`.

**Smallest fix:** invalidate pending lookups on every edit, discard stale replies, and display `sheet.run_id` in the confirmation. Disable Lease unless it matches the current input. Test with a deferred lookup.

## P2 — State and protocol correctness

### 5. A Git error can make Give it back inaccessible indefinitely

**`scf_runner.rs:1363–1410, 1474–1479, 1535–1543`; `ScfResult.tsx:33–39, 119–125`**

1. A leased checkout develops a Git status, submodule or diff error.
2. `compose` returns an error before creating a sheet or registering its digest.
3. The UI clears the sheet. Give it back requires that sheet.
4. The lease continues renewing, even though returning it needs no Git information.

**Smallest fix:** issue a separate confirmation for giving back, bound to the server, run and Task. It should remain available when Git inspection fails, except while a result is unresolved or in flight.

### 6. Changing servers can override the outcome of an in-flight result

**`scf_runner.rs:589–596, 613–615, 634–637, 1547–1617`; `scf.rs:733–741`**

1. Send a result and let SCF begin processing it.
2. Change the configured server before its answer arrives.
3. Renewal notices the change and calls `lose`, even when `sending` is true.
4. `end` removes the token and records Lost.
5. The original result returns 204. Its `end` does nothing because the token is already gone, while the IPC response says Sent.

There is also a smaller race between checking `sending` at line 634 and actually ending the lease. The check and transition use separate lock acquisitions.

**Smallest fix:** make the decision to enter a terminal state atomic with checking the in-flight state. Defer a server-change termination until the outstanding result settles. Let its answer determine the final state.

### 7. A refused renewal during a result can be forgotten

**`scf_runner.rs:630–637, 1596–1614`**

1. A result is in flight.
2. SCF refuses renewal with 401 or 409.
3. The runner discards that observation because `sending` is true.
4. The result receives 413 or 422, or fails locally.
5. The runner returns to Held and can offer another send despite having already observed a refused renewal.

A later renewal can correct the state, but it may be as much as 100 seconds away.

**Smallest fix:** remember a renewal refusal received during sending. A successful result wins. A recoverable result refusal must consume the pending lease refusal or immediately establish whether the lease remains live.

### 8. Success is inferred from the body without enforcing the endpoint's status

**`scf.rs:871–876, 1181–1209`; `scf_runner.rs:1165–1178, 1206–1208, 1580–1594, 840–842`**

1. An intermediary or unexpected SCF response returns an empty 200 to a result, or JSON `null`.
2. `act` accepts any 2xx, and the result predicate accepts either body.
3. Tervin announces success and destroys the token without the required 204.

Similarly, an empty lease 200 is treated as an authoritative 204, and any successful status acknowledges an event batch.

**Smallest fix:** pass the status into `Act::ours` or introduce endpoint-specific response decoders. Require the exact documented statuses. Preserve uncertainty for unexpected successes, especially for the result, which has no idempotency ID.

### 9. Final event flushing has no reliable relationship to result completion

**`scf_runner.rs:549–574, 795–858, 1491–1510, 1535–1543`**

1. Events are waiting and `/events` returns 503.
2. `flush` returns `false`. `send_result` ignores it.
3. The result reaches SCF and closes the lease.
4. `end` discards the queued events. The result summary only counted prior drops, so SCF was never told about this loss.

There is a second ordering problem. An event request can be outstanding when Give it back ends the lease. `end` counts the whole queue as unsent even if SCF has already accepted the batch. The eventual 204 is ignored.

**Smallest fix:** coordinate the final drain and terminal request with the reporting loop. Stop admitting events at a defined boundary, settle the outstanding batch, and either wait for delivery or show the person the outstanding count before sending. Count uncertain deliveries separately.

### 10. Event retries do not preserve the original batch

**`scf_runner.rs:799–819, 831–834`; `tests/scf_runner.rs:1050–1079`**

1. Send a batch of three events and receive 503.
2. Another ten events arrive.
3. The retry takes the first 100 events currently available, so it now sends thirteen.
4. A 422 caused by a newly added event drops the previously retryable three as well.

Existing event IDs are stable, which limits duplication. The plan expressly promises that the same batch is retried.

**Smallest fix:** retain the pending batch length or serialized batch until it receives a definitive answer. Test by adding events between two attempts and comparing the complete request bodies.

### 11. The launch can proceed after its lease ends

**`work.rs:10284–10296, 10326–10328, 11701–11715, 11764–11769`; `scf_runner.rs:270–286`**

1. A person submits an approved launch preview.
2. `launch_isolation` snapshots the active leases.
3. Git fetch, worktree setup or another launch preparation takes time.
4. Renewal is refused, or another window gives the run back.
5. The launch still uses the earlier snapshot and starts the agent. Its work is no longer reported.

The lease lookup also treats Sending, including an unresolved result, as launchable.

**Smallest fix:** require a live, launchable lease immediately before `runtime.launch`, alongside the existing final routing and routine checks. Distinguish Held from sending and unresolved states. Coordinate the final check with lease termination.

### 12. A second process can reconcile a request that another process is still sending

**`crates/tervin-app/src/lib.rs:1281–1285`; `scf.rs:1158–1164, 1212–1220, 2127–2142`**

1. Process A writes a `scf.sending.*` marker and starts a potentially long result upload.
2. Process B starts against the same stores.
3. `scf::reconcile` records A's request as unobserved before the runner's reconciliation checks the lease lock.
4. A receives the real answer and attempts to record the same Ledger ID.

The append-only Ledger can retain the startup inference instead of the observed answer. The corrected `marked_id()` lookup handles an existing completed row, but does not establish that the writer has died.

**Smallest fix:** associate outstanding markers with their owning process lock, or exclude runner markers from generic reconciliation until their owner is known to have exited.

## P2 — Consent, credentials and launch

### 13. A server change can send a previously displayed run ID to another server

**`scf_runner.rs:1106–1115, 1137–1159`; `scf.rs:689–705, 733–741`**

1. Look at a run on server A.
2. Another window switches Settings to an already registered server B.
3. Without a deciding token, `Desk::holds` does not necessarily invalidate the displayed digest.
4. Press Lease. The host resolves B and calls `read_run` there with A's run ID.
5. The digest comparison eventually refuses the lease, after the GET has already gone to B.

The sheet digest also omits the local project identity, allowing a different clone with the same remote to receive the Task.

**Smallest fix:** retain the reviewed server and canonical project identity with the pending sheet. Check both before any reread. Invalidate runner confirmations when the connection changes.

### 14. Repository matching discards the remote's host

**`scf_runner.rs:1089–1103`; `scf.rs:1376–1384`; `git-service:2105–2111, 2280–2297`**

1. The open project has a remote on a different Git host with the same `owner/name` as SCF's repository.
2. `repository_of` removes the host.
3. The comparison succeeds, even though these can be unrelated repositories.
4. Tervin consumes the one-use lease before establishing that the checkout belongs to the intended repository.

The later check of `base_commit` initially establishes only that it looks like an object ID.

**Smallest fix:** match against SCF's configured repository provider and canonical repository identity. If the protocol supplies only `owner/name`, define the accepted host explicitly or refuse ambiguous matches.

### 15. SCF's branch is a default, not an enforced launch condition

**`work.rs:9649–9672, 10074–10075`; `ui/src/components/LaunchModal.tsx:492`; `scf_runner.rs:1225–1233, 1373–1376, 1520–1521`**

1. Edit the Branch field, or have a local branch with SCF's requested name already present.
2. The launch uses the edited name or silently generates a suffixed one.
3. The result reads that local branch and advertises it under SCF's original branch name.

The branch is also copied verbatim into the prompt, bypassing the treatment of `@` and hidden characters applied to SCF's other text.

**Smallest fix:** validate the supplied branch before filing, lock the branch field for an initial leased launch and refuse an occupied name. Explicitly handle any permitted subsequent launch or handoff. Apply the same prompt-safety rules to every SCF-controlled string reaching the prompt.

### 16. Alternative Task actions bypass the runner's launch assumptions

**`useBoard.ts:886–906`; `crates/tervin-app/src/work/arena.rs:181–208`; `crates/tervin-app/src/partner.rs:886–895, 1236–1243, 1321–1326`; `scf_runner.rs:550–554, 1373–1376`**

1. Lease a new Task and choose Start arena run or the partner implementation action.
2. Arena creates multiple branches and agents. Partner starts from the project's HEAD and can record its own checkout on the Task.
3. The runner accepts events by Task ID and selects the result from the Task's current branch.
4. Arena can mix several agents' observations into one attestation. Partner can supply commits without the ordinary leased launch or its event stream.

The ordinary approval path can also squash and delete the leased branch before it is sent (`work.rs:3975–3988, 4823–4842`).

**Smallest fix:** refuse incompatible launch and checkout-retirement actions in the host while the lease is active, with corresponding UI explanations. Bind reporting and result selection to the particular authorized launch and checkout.

### 17. Agent-controlled strings can escape the intended event vocabulary

**`scf_runner.rs:289–298, 339–345, 401–404, 1434–1437`; `crates/agent-runtime/src/acp/protocol.rs:546–550`; `acp/normalize.rs:212–218`**

1. An adapter receives a string in a tool-name or ACP kind field.
2. `plain` accepts any string of up to 200 characters from a broad character set. A one-word command or filename passes.
3. That string is sent automatically in the event summary and payload and retained in the result's tool list.
4. The model field has only a length limit and can contain arbitrary text, although it is shown before the result is sent.

The code correctly excludes the ordinary command, message, input-summary and output-summary fields. The remaining problem is treating the contents of a nominal name field as inherently safe.

**Smallest fix:** translate known adapter tool names and ACP kinds through a closed vocabulary, with `other` for unknown values. Validate model identifiers and omit unrecognised values. Test with single-word filenames and command-like names as well as strings containing spaces.

### 18. Lease-token redaction does not cover every server-answer path

**`scf_runner.rs:1174–1214, 1632–1663`; `scf.rs:590–596, 746–756, 1193–1204`**

The ordinary successful lease path extracts the token and cleans the remaining response. That part is good.

The gap appears when a server response repeats the lease credential elsewhere.

1. An unsuccessful lease response contains a token in its error detail, or Ask SCF returns a summary containing the live lease token.
2. These requests supply only the registration/read credential to the shared cleaner.
3. `without` additionally knows the deciding token, but has no knowledge of the live lease token.
4. The resulting words can reach IPC. An Ask response for a terminal lease can also be persisted.

This finding depends on the server returning credential material in an unexpected field. I found **no ordinary direct assignment** of the lease token to a database column, Ledger intent, log, child environment, command argument or serialized lease.

**Smallest fix:** apply lease-specific redaction before formatting any runner response for persistence or IPC, including errors and reads. Remove credential-bearing response fields before constructing an error.

### 19. Persistence failures can turn SCF work into an ordinary Task

**`scf_runner.rs:133–145, 167–179, 1234–1264, 1553–1560`; `work.rs:10284–10296`**

1. The board transaction creates the Task containing SCF's text.
2. Writing its separate lease record fails, or the process exits between the two writes.
3. The Task survives without the marker used by the launch and deletion guards.
4. A subsequent launch sees an ordinary Task, including its SCF-derived title and criteria.

Additionally, lease reads silently discard storage and decoding errors. `keep` logs write errors but proceeds with the state transition, including before sending a result.

**Smallest fix:** make creation recoverable with a durable pending marker or compensate by removing the newly created Task on failure. Fail closed on unreadable lease metadata at launch and deletion. Require the Sending transition to persist successfully before starting the result request.

## P2 — Git and attestation correctness

### 20. The history checks and the bundle can read different commit graphs

**`git-service:1218–1229, 1817–1819, 2156–2172`; `scf_runner.rs:1399–1415`**

1. A repository has replacement refs or grafts affecting its history.
2. `contains` and `commits_between` use ordinary Git reads, which honor them.
3. The diff and bundle use `run_exact`, which disables them.
4. The displayed commit count, ancestry decision and 200-commit limit can therefore describe a different graph from the one exported.

**Smallest fix:** perform ancestry, counting, enumeration and bundling using the same as-stored Git semantics. Recheck the outgoing manifest in the scratch repository.

### 21. The dirty-worktree check misses nested submodules and missing checkouts

**`scf_runner.rs:1377–1393`; `git-service:478–483, 1298–1309`; `work.rs:9981–9989`**

1. Change a file inside a nested submodule.
2. The outer status deliberately ignores dirty submodule contents.
3. The runner checks each immediate submodule once, with the same ignore behavior.
4. The nested change is missed and Send remains available.

Separately, a missing worktree skips the entire cleanliness check. Comparing HEAD IDs also does not establish that the recorded branch is checked out.

**Smallest fix:** reuse the recursive approach already in `work.rs`, returning actual paths. Require the recorded worktree and branch to match Git's listing before allowing Send.

### 22. The attestation can claim facts that were not observed

**`scf_runner.rs:401–404, 1424–1445`; `work.rs:7042–7051`; `crates/agent-runtime/src/codex/app_server.rs:588–607`; `codex/normalize.rs:477–483`**

1. Codex reports usage under its configured launch model.
2. It reroutes and subsequently reports usage without a single attributable model.
3. The runner keeps the earlier model indefinitely because it only updates on `Some`.
4. The result claims that model for the run.

Isolation is similarly inferred from a mutable Task setting whenever a branch exists. A worktree also does not establish that the agent had no native sandbox.

**Smallest fix:** retain launch evidence for the particular Thread, clear ambiguous model attribution, and omit claims whose provenance cannot be established. Describe the observed placement independently of the runtime's sandbox.

### 23. The bundle size limit is applied after allocating the whole bundle

**`git-service:2172`; `scf_runner.rs:1513–1531`**

1. A Task commits a large binary.
2. Git writes the full bundle to scratch.
3. `std::fs::read` allocates and reads all of it.
4. Only then does the runner enforce its 64 MiB limit.

A sufficiently large local history can exhaust memory before the intended refusal.

**Smallest fix:** check file metadata before reading, and use a bounded reader. Apply a bound to scratch output and large diff preparation as well.

## P3 — UI and documentation

| Finding | How it happens | Smallest fix |
|---|---|---|
| **Stale controls** — `ScfRunner.tsx:25–32, 79–80`; `ScfResult.tsx:42–48, 119–125` | Another window ends a lease. The runner panel retains its initial state, and an already open result sheet can retain Send and Give it back. The host generally refuses the stale action. | Subscribe the runner panel to lease changes and require current held state before displaying result actions. |
| **Worktree wording** — `scf_runner.rs:527, 595, 747, 1592` | A lease is lost or given back before launch. The message says the work is still in the Task's worktree, although none exists. | Make the sentence conditional on an observed checkout. |
| **Short renewal interval** — `scf_runner.rs:85–88, 503–510`; `tests/scf_runner.rs:578–603` | Production waits at least five seconds. The three-second lease test passes only because it substitutes a 20 ms minimum. | Bound the minimum by remaining lifetime, or document and enforce SCF's minimum supported lifetime. Test production timing. |
| **Stored facts** — `specs/scf-runner-328/plan.md:42–43`; `scf_runner.rs:96–101, 119–130` | The plan says registration stores the name and that the lease stores counts. Neither is present in those persisted structures. | Persist the promised facts or correct the implementation description. |
| **Network documentation** — `SECURITY.md:159–162, 184–185`; `scf.rs:811–824`; `scf_runner.rs:1632–1635` | The inventory increased to 27 while its category counts still total 26. The shared request timeout now grows with the body. Ask SCF uses the configured variable's credential despite the runner row saying the remaining requests use the lease token. | Correct the inventory, timeout and per-endpoint credential descriptions. |
| **Launch documentation** — `docs/ARCHITECTURE.md:715–755` | The general launch description still excludes Task bodies and describes fetching on modal opening. Leased launches include the body, and the ordinary preview does not fetch. | Document the leased exception and the actual fetch points. |

## Test assessment

The strongest tests use real repositories and a real protocol pipe. In particular, the bundle round trip, ordinary stale-head refusal, token scanning across the database files, and preservation of local edits after lease loss provide useful evidence.

Several claims remain broader than their assertions.

| Test location | What it establishes and what is missing |
|---|---|
| `tests/scf_runner.rs:461–487` | Establishes double-press exclusion and a second runner's refusal after acquisition. Does not race two independent processes acquiring the lock. |
| `:694–744` | Establishes reconciliation of manufactured rows. Does not terminate a process during an actual lease, result upload or Ledger write. |
| `:747–793` | Checks successful-response echoes, stored files, prepared launch configuration and selected IPC values. Does not inspect real child argv, inherited child environment, captured logs or Ask/error echoes. |
| `:798–847` | Exercises an external actor and the default branch. The plan claims a routine test, but this test never constructs a routine launch. No edited branch, branch collision, arena or partner case. |
| `:924–1037` | Checks selected event payloads and synthetic permission authorities. Does not establish a positive audit-backed `tool.completed` gate, a permission-request event, or the prohibited-field rule. |
| `:1050–1108` | Compares retry IDs for a queue that does not change. The overflow test never sends a result to SCF and does not establish successful delivery of all retained events. |
| `:1134–1254` | Exercises a real ACP adapter and Git import. It manually calls `runner.observe`, bypassing the production Thread-to-Task registration and event pump. Only one simple commit is exported. |
| `:1290–1383` | Establishes changed-head refusal, duplicate-action exclusion, 413 recovery and basic unseen-result settlement. Missing renewal/result overlap, settings changes during upload, event/result overlap, 422 recovery and unexpected success statuses. |
| `:1407–1429` | A source-text scan for selected spellings. Useful as a regression check, insufficient proof of caller reachability. |
| `scf.dom.test.tsx:390–453` | The run-ID test expects the old run to be leased. The result fixture contains two commits and no displayed files. The lost-lease test starts already lost, so it never observes an open sheet losing its lease. |

The most valuable addition would be a **controllable concurrent server fixture**. `tests/support/scf_server.rs:43–65` currently processes connections serially. A fixture with independently released renewal, event and result answers would make the important races deterministic.

## What appears correct

I found no additional issue in these specific areas on the ordinary path.

- **Registration and consent:** registration requires a press, is keyed by server URL, and does not send the machine's name. Taking a lease requires a previously shown digest and a named run.
- **Credential transport:** the shared client disables redirects, proxies and automatic retries. The bearer header is marked sensitive. The lease token is separate from the serialized `Lease`.
- **Ordinary launch:** the base is resolved to a commit and the worktree is created from that SHA. The standard launch preserves the reviewed prompt apart from the allocated port. The external-actor and routine-actor guard is present.
- **Ordinary event serialization:** agent messages, raw payloads, command input and output are not directly copied into events. IDs originate in Tervin. The queue and batch bounds are present.
- **Bundle ref selection:** the scratch bare repository, disabled templates, explicit `refs/heads/` name and pinned head prevent unrelated project refs from being advertised in the ordinary case. I found no direct copying of project hooks or project configuration into scratch. Alternates provide object access, which is why the history checks matter.
- **Delivery language:** Tervin generally distinguishes sending from SCF's later processing and attributes subsequent status information to SCF.

## Verdict against the seven agreed points

| Point | Verdict | Reason |
|---|---|---|
| 1. Off until asked | **Met** | Registration and acquisition are explicit actions. Registration is retained per server. |
| 2. Never a blind lease | **Partially met** | Named reads, revalidation and locking are present. Stale lookup, server/project identity and remote matching remain problematic. |
| 3. Lease becomes a reviewed Task | **Partially met** | The ordinary path works. Branch overrides, alternative launches, persistence gaps and stale launch snapshots weaken the guarantee. |
| 4. Memory-only token and honest lease lifetime | **Partially met** | Ordinary token handling is well separated. Recovery, archive, renewal races and incomplete response redaction remain. |
| 5. Restricted, reliable events | **Partially met** | The event allowlist is a good starting point. Wire fields, string provenance, final draining and retry composition need correction. |
| 6. Reviewed, explicitly sent result | **Partially met** | Explicit send and head revalidation exist. The visible diff does not account for the complete bundle, and checkout and attestation checks are incomplete. |
| 7. SCF owns delivery | **Met in wording** | No independent delivery claim found. Exact response validation and terminal-state races still affect whether even “sent” is justified. |

**I would retain the seven design decisions.** The corrections belong in the implementation. The first merge gate should be the four P1 findings, followed by deterministic coverage of result-versus-renewal ordering and the full outgoing Git history.