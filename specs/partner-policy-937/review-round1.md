**NO-GO.** Both fixes improve the ordinary case, but neither establishes its full correctness guarantee. The most serious regression is that an unrelated rules edit can silently discard a newly enforced deny.

I reviewed the specified two-commit diff, its Rust and React callers, the repository guidance, and the local `stack-partner` implementation. This was a static, read-only review. I changed nothing and ran no build or tests.

## P1 — Wrong execution or lost restriction

### 1. #938 — An unrelated edit can discard a newly enforced deny — INTRODUCED

[policy.rs:1137–1150](crates/rules-engine/src/policy.rs#L1137) · [commands.rs:4082](crates/tervin-app/src/commands.rs#L4082)

- **Input:** Project P already denies `make one`. A Settings edit adding an unrelated user rule takes its copy of the rules and waits on SQLite. Meanwhile, P gains a deny for `make two`. A request meets that deny. The Settings edit then finishes before the request evaluates.
- **Actual:** `edit_rules` preserves concurrent additions only for project roots absent from its original and edited sets. P was already present, so the swap discards its new deny. The request can allow `make two`. No audit row records its removal.
- **Expected:** The unrelated edit preserves both project denies.

The existing merge logic assumed `meet_rules` could only introduce previously absent projects. This diff invalidates that assumption.

### 2. #938 — An older window reload can overwrite a newer restriction — PRE-EXISTING, extended by this diff

[project_rules.rs:226–259](crates/tervin-app/src/project_rules.rs#L226) · [policy.rs:1141–1150](crates/rules-engine/src/policy.rs#L1141)

- **Input:** A window reload reads policy A and pauses while recording it. The file changes to A+B, where B denies `make deploy`. A request meets B, then the reload completes before evaluation.
- **Actual:** The older reload replaces the set with A. `make deploy` can proceed despite B having been read and put in force. `MET` can record the older set again without recovering B.
- **Expected:** A reload must not erase a restriction discovered from a newer file revision.

The original race existed for previously unloaded projects. The new incremental loading makes it relevant to established projects too.

### 3. #937 — The final check does not reread the Task — PRE-EXISTING

[partner.rs:951–973](crates/tervin-app/src/partner.rs#L951) · [partner.rs:1425–1458](crates/tervin-app/src/partner.rs#L1425)

- **Input:** Confirm a review for checkout A. While Rules is waiting for confirmation, the Task acquires checkout B. A remains present and unchanged.
- **Actual:** The supervisor fingerprints the saved `sheet.checkout` A, which still matches, and starts there. The same problem occurs when a Task initially without a checkout acquires one during the prompt. The project can still be reviewed instead.
- **Expected:** Refuse the launch and request a fresh sheet reflecting the Task's current checkout.

The new prompt-duration test changes a commit in A. It does not exercise reassignment of the Task itself.

### 4. #937 — An existing directory need not be the Task's checkout — PRE-EXISTING

[partner.rs:961–973](crates/tervin-app/src/partner.rs#L961) · [git-service/lib.rs:748–754](crates/git-service/src/lib.rs#L748)

- **Input:** The recorded Task worktree is inside the project. Its checkout is removed, but a normal directory remains or is recreated at that path. The enclosing project has a reviewable diff.
- **Actual:** `is_dir()` succeeds. Git discovers the enclosing repository, and the sheet can confirm a review of the project's commits under the Task's directory name. The wrapper subsequently uses Git's repository top level.
- **Expected:** Refuse the missing Task checkout, including when its directory survives.

The directory identity in the mark does not establish that the directory is a Git checkout root.

### 5. #937 — The final reading is not a consistent snapshot — PRE-EXISTING, incompletely fixed

[partner.rs:831–845](crates/tervin-app/src/partner.rs#L831) · [partner.rs:1450–1458](crates/tervin-app/src/partner.rs#L1450)

- **Input:** The final reading obtains HEAD H. A new commit H2 lands before `merge_base` finishes, leaving the merge base unchanged. Alternatively, the brief changes after its digest is read while the Git commands run.
- **Actual:** The mark can still equal the confirmed mark. The wrapper starts and consumes H2 or the changed brief.
- **Expected:** Refuse changed inputs.

This window begins **before `command.spawn()`**. The documented residual window covers only the wrapper's later diff read. The local wrapper also reads the brief after probing the CLI and creates an implementation worktree from live HEAD. Both modes remain exposed.

### 6. #937 — Tervin and the wrapper can select different repositories or bases — PRE-EXISTING execution defect, new incomplete validation

[partner.rs:822–829](crates/tervin-app/src/partner.rs#L822) · [stack.rs:341–356](crates/tervin-app/src/stack.rs#L341) · [git-service/lib.rs:232–258](crates/git-service/src/lib.rs#L232)

Two concrete inputs demonstrate the mismatch.

- **Inherited Git environment:** Start Tervin with `GIT_DIR` and `GIT_WORK_TREE` pointing at repository B, then review a Task in A. `GitService` removes those variables and validates A. The wrapper inherits them and can review B. It should use the same repository as the confirmation.
- **Default base:** Leave the review base empty, with `refs/remotes/origin/HEAD` containing a direct commit reference instead of a symbolic reference. Tervin resolves that commit. The local wrapper uses `symbolic-ref` and falls back to `main`. Moving `main` can therefore change the actual diff without changing the mark. Both sides should resolve the same base.

The latter matters because the Review surface supplies no initial base.

### 7. #938 — An existing allow can become effective earlier than before — INTRODUCED

[project_rules.rs:480–497](crates/tervin-app/src/project_rules.rs#L480) · [project_rules.rs:558–566](crates/tervin-app/src/project_rules.rs#L558) · [ctl/acting.rs:478–509](crates/tervin-app/src/ctl/acting.rs#L478)

- **Input:** Tervin A holds an approved `match: control` allow for `launch-task task_1`. Another Tervin approves a revision that keeps this allow in its original position and appends an unrelated deny. Invoke `launch-task task_1` through A before A reloads.
- **Actual:** A's `meet` adds the missing deny. Its old allow now passes `vouches`, because the complete rules and approved digest match. The launch can proceed. Before this diff, A's incomplete set failed the vouch until reload.
- **Expected:** Under the requested “no allow gets looser anywhere” requirement, A should retain its previous refusal until its own reload.

This does **not** admit an unapproved file. It is a real behavioral relaxation for an independently approved revision, which the plan's “never looser” claim overlooks.

### 8. #938 — `read-screen` skips the new policy refresh — PRE-EXISTING

[ctl/screen.rs:94–130](crates/tervin-app/src/ctl/screen.rs#L94)

- **Input:** A local project already has a policy in force. Add a control deny for `read-screen`, attach a screen, then request that read before another action refreshes the project.
- **Actual:** This caller constructs `deps.context` directly and evaluates the existing rules. The low-risk read can return the attached screen.
- **Expected:** The new deny refuses the read.

Other control-action paths use `submit_context`, which performs placement and reaches `meet`.

## P2 — Reliability, refusal and audit defects

### 9. #938 — A stale request can resurrect a removed deny — INTRODUCED

[project_rules.rs:474–498](crates/tervin-app/src/project_rules.rs#L474)

- **Input:** P has A+B in force. A request reads A+B and pauses before insertion. Remove B and reload Settings successfully. Resume the request.
- **Actual:** The request adds B back. Subsequent requests continue to meet B even though the window already reloaded the policy without it.
- **Expected:** The completed reload retires B. An older request must not restore it.

### 10. #938 — The newest audit row can describe the wrong set — PRE-EXISTING, extended by this diff

[project_rules.rs:291–329](crates/tervin-app/src/project_rules.rs#L291) · [project_rules.rs:487–497](crates/tervin-app/src/project_rules.rs#L487)

- **Input:** A request queues the A+B row while the recorder is backlogged. Settings subsequently reloads A, taking its `MET` snapshot after that insertion, and writes its row directly to SQLite. The recorder then drains.
- **Actual:** The newest `project_rules_loaded` row says A+B while only A is in force. The counter did not change during the reload, so no corrective row is queued.
- **Expected:** The newest row describes the final set.

There is also an ordering gap for triggered and sequence commands, whose decision rows go directly to SQLite in [commands.rs:4766](crates/tervin-app/src/commands.rs#L4766). They can overtake the queued policy row.

### 11. #938 — Distinct retained rules can share an ID — INTRODUCED

[policy.rs:1104–1120](crates/rules-engine/src/policy.rs#L1104) · [Settings.tsx:207–210](ui/src/design/tervin/Settings.tsx#L207)

- **Input:** A is rule number 1. Insert B above A by hand.
- **Actual:** A retains its old ID. B is appended with that same ID. The audit contains two distinct rules with identical IDs, and Settings uses those IDs as React keys.
- **Expected:** Every simultaneously retained rule has a distinct identity.

Both restrictions still participate in evaluation. The defect affects their representation and traceability.

### 12. #937 — Brief hashing consumes unbounded memory — INTRODUCED

[partner.rs:831–835](crates/tervin-app/src/partner.rs#L831)

- **Input:** Select a very large regular file as the brief, including through a symlink.
- **Actual:** `read_to_end` allocates the entire file before hashing, during sheet preparation and again during launch verification. A sufficiently large file can exhaust application memory before confirmation.
- **Expected:** Hash incrementally with bounded memory, or refuse oversized briefs with an explicit explanation.

## P3 — Tests and documentation

- The engine concurrency tests start with an empty project set. Add an already-populated project, an unrelated concurrent edit, and deterministic interleavings on both sides of a reload.
- The existing [reload audit test](crates/tervin-app/tests/rules_edited_from_the_window.rs#L1298) checks agreement with the final in-memory set. It can pass after losing the newer deny. Assert the restriction itself survives.
- Add a next-line test for `effect: require_approval`, and a two-process control-allow test with an unrelated appended deny.
- Partner tests should cover Task reassignment during `permit`, a surviving directory without its checkout, default-base resolution, and changes during the final reading.
- [SECURITY.md:182](SECURITY.md#L182) understates the remaining launch window. [SECURITY.md:628–630](SECURITY.md#L628) still describes `try-command` loading only previously unread policies.

## What checked out

- I found **one actual partner launch route**. Board and Review converge on `PartnerSheet` → `partner_launch` → `partner::launch` → `start`. The other wrapper invocations are checks.
- Two ordinary concurrent `meet_rules` calls preserve each other's restrictions under the write lock. I found no new lock-order inversion in that path.
- `meet` filters out allows. `vouches` still checks the approved digest and the complete decision-time project set. I found no direct acceptance of an unapproved allow.
- The explicit fallback for a genuinely absent recorded worktree directory is fixed.

The concurrent edit loss alone blocks release. The remaining partner execution mismatches independently block the stated confirmation guarantee.

**NO-GO.**