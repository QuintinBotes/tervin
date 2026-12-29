# Correctness review of #922

Reviewed `b8f03b1e..78f53c3c`, including the callers, both plans, the control contract and the changed tests. Read-only throughout. I ran no build or test suite. The results below are predictions from the code paths, not reproduced executions.

**I found blocking correctness defects in the restart lookup, partner placement and Task checks.** The ordinary busy-pane checks and the missing-repository refusal are substantial improvements.

Paths below are relative to `crates/tervin-app/src/` unless otherwise indicated.

## P1 — Wrong execution or a lost restriction

### 1. A recorded path gives another checkout the original project's allows

**INTRODUCED** — `state.rs:2090–2100,2108–2140`, `project_rules.rs:512–534`

The new lookup accepts a Thread's recorded path and repository without checking that the checkout there still belongs to that repository. Review's restoration deliberately makes that check in `commands.rs:7580–7583`.

- **Input:** Project A has an approved control rule allowing `send-key enter`. Tervin records a Thread checkout, that checkout is subsequently replaced by a different repository at the same path, and Tervin restarts with A open. Request `send-key enter` in the replacement checkout.
- **Actual:** `recorded_place` supplies A as the repository. The allow can be vouched for because the worktree root itself is excluded from the nested-repository check. The key can be sent without asking.
- **Expected:** A's approval must have no authority over the replacement repository.

The existing test `tests/restored_worktrees.rs:236–272` already constructs this replacement. It checks read confinement, which remains intact, but never asks Rules about it.

### 2. Deleting Thread history can give a Task the wrong project's rules

**INTRODUCED** — `state.rs:2120–2139`, `crates/git-service/src/lib.rs:779–788`

The Task lookup finds the matching row and discards it. It then treats the parent of Git's common directory as the originating checkout.

- **Input:** `/main` and `/second` are linked Git worktrees. Open `/second`, cut a Task checkout from it, and add an uncommitted policy in `/second` denying `touch marker`. Delete the Thread history and restart before Review restores the registry.
- **Actual:** The common Git directory is `/main/.git`. The new lookup maps the Task checkout to `/main`. The deny in `/second` is missed, and a workflow step can create `marker`.
- **Expected:** Use the Task's recorded `project_root` to establish the originating checkout. If that cannot be established, refuse the line.

This can also import `/main`'s approved allows. A separate Git directory or a bare repository makes the assumption about the common directory's parent still less reliable.

### 3. The restart lookup silently removes an existing approval requirement

**INTRODUCED** — `state.rs:2090–2100`, `ctl.rs:2283–2292`, `crates/rules-engine/src/writes.rs:704–722`

`ground_in` supplies the recovered worktree to every consumer of `Ground`. That changes the outside-project write check as well as policy matching.

- **Input:** Restart with project B open. A recorded checkout of A is under Tervin's normal data directory, outside B and the temporary directories. Before Review opens, submit `echo x >> out.log` in that checkout, with no other matching rules.
- **Actual before the diff:** The external actor's destination is outside the open project. `write.outside_project` asks for approval.
- **Actual after the diff:** The newly named worktree makes that destination an exempt write. The ordinary classifier allows the line.
- **Expected:** Preserve the existing approval requirement unless this expansion of authority is intentional and explicitly accepted.

The same change exempts the mapped repository's `.git` directory. This contradicts the plan's statement that what a person approves is unchanged. The effect also applies to the incorrect mappings in findings 1 and 2.

### 4. An unrelated unreadable Task can remove the project's deny

**INTRODUCED lookup defect** — `state.rs:2121–2133`, `crates/tervin-work/src/store.rs:2572–2577,2587–2629`

- **Input:** Keep a Task checkout after deleting its Thread history. Its project denies `touch marker`. An unrelated Task, even an archived one in another project, has an isolation value this build cannot read.
- **Actual:** `tasks(&every)` returns an error for the whole board. The fallback converts that to an empty list. The line is evaluated with no repository mapping, and an otherwise permitted step can run.
- **Expected:** Read the matching record independently. Distinguish an unavailable placement record from an established absence of one.

This is a supported database state. `crates/tervin-work/src/store.rs:10823–10862` explicitly tests opening a board containing an unfamiliar isolation value.

### 5. A partner confirmation can start a review in a different checkout

**PRE-EXISTING, remains unfixed** — `partner.rs:124–129,885–891,913–919,1349–1367`, `ui/src/components/PartnerSheet.tsx:165–169`

- **Input:** Open a review sheet for a Task whose checkout is `/tree`. While the sheet is open, the checkout disappears. Confirm the unchanged review command.
- **Actual:** The second `prepare` silently substitutes the open project. `Shown` carries only the draft, slug and command line. The line still matches, so the wrapper can run against the open project's diff.
- **Expected:** Refuse the confirmation and require a fresh sheet naming the changed destination.

The same problem exists if the Task acquires a different checkout between preview and confirmation. Recomputing Rules for the new checkout does not establish that the person consented to reviewing that checkout.

### 6. A partner review can still miss a deny at the checkout root

**PRE-EXISTING execution defect, retained by the new placement** — `partner.rs:951–968`, `project_rules.rs:410–423`

The plan's argument that every rule speaking at the checkout top also speaks below it overlooks where policy discovery stops.

- **Input:** The project is `/repo/app`. Its Task checkout `/tree` contains a checkout-only deny for the partner command at `/tree/.tervin/policy.yaml`. `/tree/app` contains a nested `.git` directory or file. Neither checkout policy has previously been loaded.
- **Actual:** The wrapper starts at `/tree`, but discovery begins at `/tree/app` and stops at its `.git`. The mapped walk reads `/repo/app` and its ancestors. Neither walk reads `/tree`'s policy. The review can start.
- **Expected:** The wrapper's actual working directory must independently meet its restrictions, in addition to those of the originating project.

### 7. A link replacing the original project can redirect a Task's check

**INTRODUCED** — `gates.rs:691–704,712–720`

The new helper canonicalizes the recorded project before computing its relative position. The link check subsequently protects only the destination inside the Task checkout.

- **Input:** The Task was created for `/repo/app`. Its worktree contains real directories `/tree/app` and `/tree/other`. While the Task exists, `/repo/app` is replaced by a link to `/repo/other`. Run the check `touch marker`.
- **Actual:** The new helper computes `below = other`. Both placement checks accept `/tree/other`, and the check can run there. The base revision computed `app` from the recorded project path.
- **Expected:** Refuse the changed project identity as unverified. A Task recorded for `app` must not silently become a Task whose checks run in `other`.

The canonicalization also affects partner placement through the shared helper.

### 8. An immediate submit can execute more than the line Rules evaluated

**PRE-EXISTING** — `ctl.rs:179–191,2494–2502`, `ctl/ask.rs:42–44,717–720`

- **Input:** At a default Bash readline prompt, leave `; echo other` to the right of the cursor. Submit the immediately allowed command `pwd`.
- **Actual:** The immediate path sends Ctrl-U followed by `pwd` and Return. Readline retains the text to the right of the cursor, so the resulting line is `pwd; echo other`.
- **Expected:** Only `pwd` runs, as the CLI help and guide claim.

The held path already sends end-of-line before Ctrl-U. The immediate path's own comment documents the difference.

## P2 — Reliability, refusal and audit defects

### 9. A legitimate review of a deleted project directory is newly refused

**INTRODUCED** — `partner.rs:962–964`, `gates.rs:701–705`

- **Input:** A Task removes or renames the entire `app` subdirectory of a monorepo. The original project still exists and the Task checkout contains the resulting Git diff. Request a partner review of the deletion.
- **Actual:** `working_directory` fails because `/tree/app` no longer exists. No review sheet is available.
- **Expected:** Allow review of the checkout's diff while retaining the originating project's restrictions, or explicitly specify and explain this additional limitation.

A check that must run inside `app` needs that directory. The review wrapper runs at the top and can review its deletion.

### 10. The five-second placement wait does not fit reliably inside the client deadline

**INTRODUCED** — `ctl.rs:2391–2403,2454–2471,2508,2780`, `state.rs:2114–2139`, `crates/git-service/src/lib.rs:270,652–665`

- **Input:** Submit in a retained Task checkout after Thread history was deleted. Git takes six seconds to answer each common-directory lookup.
- **Actual:** `send_text` constructs the full context twice, including the board scan and Git invocation, even when the pane is already placed. The ten-second client deadline can expire before evaluation finishes. The blocking handler can subsequently send the line.
- **Expected:** Avoid duplicate placement work and keep the control request within a bounded execution budget, refusing before dispatch when that budget is exhausted.

Git's configured limit is five minutes. The Task fallback also reads and decodes every Task under the board connection mutex. The plan's claim of one indexed read is false for this path.

The first context construction also delays busy-pane refusals and plain `send-text`, which was meant to remain unchanged.

### 11. A newly refused submit can lose its refusal answer and audit row

**INTRODUCED** — `ctl.rs:2465–2469,2232–2266`, `crates/block-engine/src/store.rs:333,2738–2742`

- **Input:** Submit to an alive pane with no directory report while another process holds SQLite's writer lock through the prompt wait and audit attempt.
- **Actual:** The five-second prompt wait is followed by a potentially five-second SQLite wait. The client can time out and report unknown submission. Failure of `audit` is ignored, so there may be no `denied` row either.
- **Expected:** A refusal before dispatch should reach the caller as definitely unsent within the reply deadline. An unsuccessful recording must not be presented as a recorded refusal.

### 12. An approved line can be recorded as delivered before it is refused

**PRE-EXISTING, extended to the new busy refusal** — `ctl/ask.rs:721–740`

- **Input:** Approve a held line while its pane is ready. Hold up dispatch order with another write, then start a command in the target pane before the approved line obtains the order lock.
- **Actual:** The first `decided` row says “Approved in Tervin, then handed to pane …”. The final check then refuses the write and appends a row saying nothing was sent. No handover occurred.
- **Expected:** The durable pre-write row should describe approval and intended delivery. Record the observed delivery outcome separately.

The second row does not make the first sentence true.

### 13. Rechecking an unavailable repository gives the wrong reason

**INTRODUCED** — `gates.rs:514–523`

- **Input:** A check awaits approval with its Task checkout still present. The original repository becomes unavailable before the person approves.
- **Actual:** The check is correctly unverified and does not run. Its explanation says the checkout directory changed, although that directory can remain unchanged. The actual Git lookup error was discarded.
- **Expected:** Preserve the repository failure reason. Compare both components of the placement on successful revalidation, too. The current comparison discards the second repository result.

### 14. `send-text --submit` loses the machine-readable distinction between refusal and uncertainty

**PRE-EXISTING** — `ctl.rs:3031–3035,3616–3627,3647–3657`

- **Input:** Compare a busy-pane refusal with a submitted command whose socket disconnects before the reply.
- **Actual:** Both CLI calls can exit 1 with empty stdout. Their stderr differs, but the contract explicitly excludes sentence wording from compatibility guarantees.
- **Expected:** A caller needing to decide whether retrying is safe should have a stable distinction. `run-command` already preserves the uncertain case with `"submitted": null` at `ctl.rs:3141–3152`.

The new refusal itself does not remove a JSON field. This is a remaining limitation of the two CLI paths.

## P3 — Tests and documentation

| Classification | Location | Finding |
|---|---|---|
| INTRODUCED | `tests/rules_edited_from_the_window.rs:1610–1623` | The partner press test would still pass if `permit` used the old project context. `start` reruns `prepare`, whose preview catches the newly written deny before `permit` is reached. Test the actual permit context independently. |
| INTRODUCED | `tests/rules_edited_from_the_window.rs:1820–1828,1893–1897` | The post-`cd` assertion proves where `touch made` executed. The unconditional `touch` allow means it does not prove which directory Rules evaluated. Use a destination-specific deny. |
| INTRODUCED | `tests/rules_edited_from_the_window.rs:1686–1699,1881–1927` | The new socket test already has a busy pane before initial evaluation or approval. It does not exercise a pane becoming busy while an immediate submit waits for dispatch order. Its event pump also never forwards Blocks to `state.blocks`, so successful submits take the no-Block timeout path. |
| INTRODUCED | `docs/AGENT-GUIDE.md:40–42`, `CHANGELOG.md:37–39` | “Your own pane is always refused” overstates the observation. PowerShell's retrospective marks and the acknowledged reporting gap prevent that guarantee. |
| INTRODUCED | `ctl.rs:2426–2428`, `docs/AGENT-GUIDE.md:67–68` | `send-key enter` is not invariably put to the person. An approved `match: control` rule can allow it, as `docs/AGENTS.md:2032–2043` explains. A deny can also refuse it. |
| INTRODUCED | `specs/rules-place-922/plan.md:39–44` | The restart lookup is described as one indexed read. The Task fallback performs a whole-board query and Git invocation, potentially twice per submit. |
| PRE-EXISTING | `project_rules.rs:394–424,458–469` | A previously loaded policy containing restrictions is skipped by `meet`. Adding a deny to that file between preview and confirmation does not necessarily refresh it. The new partner test starts with no policy in force at that root. |

## Locks and contract

I found **no demonstrated new lock inversion** involving dispatch order, panes and SQLite.

- The polling sleep occurs outside the panes guard. Both the socket handler and held delivery use blocking workers.
- The immediate refusal explicitly drops dispatch order before recording its final denial. The held path does likewise.
- There is still contention. `ctl.rs:2522–2526` takes global dispatch order before reading all panes. `commands.rs:656–659` holds the panes write lock during Block consumption, which can include a spill-file write at `crates/block-engine/src/builder.rs:1088–1099`. A slow spill can therefore stall unrelated keyboard input. This is the contention trade-off already identified in the earlier review, now also reached by immediate socket submissions.
- `PaneRow.unplaced` is skipped during serialization. I found no removed or retyped answer field against `tests/fixtures/contract-1.json`, including the nullable `sent` and `submitted` cases.
- `recorded_place` does not register a checkout. I found no widening of `worktree_roots()` or the file-reading confinement through this change. Its effect on Rules and write approvals is nevertheless broader than the plan states.

I have excluded the acknowledged Return/reporting race, prompt functions moving the shell after reporting, and PowerShell's retrospective execution reporting from the blocking findings.

**NO-GO.**