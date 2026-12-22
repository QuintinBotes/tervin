# Review round 1, feat-orbit-018c

Codex, gpt-6.3-astra, high effort, read-only, of the built diff at 76a8eddb. Verdict: NO-GO. One review
was allowed, so the fixes below have not been reviewed again. The verdict is copied whole after the table.

| # | Finding | What was done | Test |
|---|---|---|---|
| 1 | P1: a branch with the run's name is taken for Tervin's and deleted | Fixed: a taken name is refused and creation is exclusive; the failure path deletes only a branch still at the candidate | `a_branch_that_already_has_the_name_is_left_where_it_is` |
| 2 | P1: the merge base is checked once and the checkout can move | Fixed: branch and merge base are read again right before the squash | `a_checkout_moved_while_an_approve_waited_gets_nothing_of_orbits_candidate` |
| 3 | P1: `head` could mean a pull request's commit or Orbit's candidate | Fixed: Orbit's merge has its own argument, `orbit_cut` | `an_approve_of_anything_but_what_review_showed_merges_nothing` |
| 4 | P1, before this change: a lost record gives Done with nothing merged | Fixed where the board says Orbit put the work in Review | `orbits_work_whose_record_cannot_be_read_is_not_done_with_nothing_merged` |
| 5 | P1: a refresh carries a typed reason to another tree | Fixed: another verify clears the reason | `a_reason_typed_over_one_verify_is_gone_when_a_refresh_finds_another` |
| 6 | P1: a note can be written to read as a reason | Fixed: the run's record has to hold the line too, and only its head names the tree | `an_ordinary_verdict_note_that_reads_like_a_reason_is_not_one`, `a_reason_an_earlier_approve_gave_does_not_answer_for_the_newest` |
| 7 | P2: the wrong attempt can be taken for Orbit's, both ways | Fixed: read from the moves since the run's child began | `a_task_taken_up_again_without_a_checkout_is_not_approved_as_orbits_last_candidate`, `orbits_work_a_person_put_in_review_is_still_orbits` |
| 8 | P2: a failing verify of a replaced candidate can be overridden | Fixed: another tree than the candidate's asks for another verify. Not changed: two verifies that named no tree cannot be told apart by the host; the box in Review clears when their text differs | `a_failed_verify_of_a_replaced_candidate_asks_for_another_verify_and_not_a_reason` |
| 9 | P2, before this change: Review names the range and does not draw its diff | Fixed after the round, as the coordinator asked: Review draws the range Approve sends and holds Approve while it is loading, failed or another's. A range diff also shows a submodule change that `.gitmodules` asks git to ignore | `the_candidates_own_range_is_drawn_in_place_of_the_checkouts_edits_and_nothing_acts_on_it`, `approve_waits_for_the_candidates_diff_and_says_so`, `a_candidates_diff_that_failed_holds_approve_with_the_reason_until_it_is_read_again`, `the_diff_of_one_candidate_never_stands_for_another`, `a_range_shows_a_submodule_change_the_repository_asks_git_to_ignore` |
| 10 | P2: the branch and target shown can differ from what happens | Fixed with 3 and 2: both are in `orbit_cut` | as 2 and 3 |
| 11 | P2: `tervin ctl launch-task` sends the report with no modal | Fixed: such a launch leaves it out | `a_launch_a_tool_asked_for_carries_no_orbit_report` |
| 12 | P2: a late read restores the report Resume dropped | Fixed: a report is kept only for the child it was asked about | `a_report_asked_for_before_a_resume_is_not_kept_after_it` |
| 13 | P2: prose in Orbit's verdict reads as part of Tervin's test line | Fixed: only a plain word goes in that line | `an_orbit_verdict_that_is_prose_is_not_put_in_a_test_line` |

P3: the collision test and the arbitrary tree in the override test are fixed by 1 and 8, and the `head`
comments are true again with 3. Not changed: the branch test reads Git's end state and not the branch
while it exists, the DOM tests use a short tree, and the later-hop test starts from the packet alone.

---

# Correctness review

**I would block this change.** The new implementation can delete a branch it did not create, merge work other than the reviewed change, and reuse an override for a different verify.

I reviewed `git diff origin/v3-p4-models...HEAD` against the requested plan, tasks and architecture. This was a read-only source review. I ran no tests, agents or `orbit` commands. `git diff --check` passed.

## P1 — Merge and ownership

### 1. Approve can delete somebody else's branch

**Introduced by this diff.**

`crates/tervin-app/src/orbit.rs:2697–2709`  
`crates/tervin-app/src/work.rs:3499–3510, 3525–3530, 3586–3612`

Given candidate `C`, create both of these branches before opening Review.

- `task/TERV-1`
- `task/TERV-1-<run_id>` pointing at `C`

The second branch is assumed to belong to an interrupted Approve solely because its tip matches. Approve skips creation, squashes `C`, then force-deletes that existing branch. A conflicting squash deletes it too.

There is a second problem on the failure path. If another process advances a newly created branch while the squash is running, the failure handler force-deletes the advanced branch without checking its tip.

Require exclusive creation and retain ownership information. Delete only a ref this operation created, conditionally on its expected object ID.

### 2. The merge-base check expires before the squash

**Introduced by this diff.**

`crates/tervin-app/src/orbit.rs:2689–2696`  
`crates/tervin-app/src/work.rs:3135–3145, 3168–3199, 3484–3517`

Consider this history.

```text
A ── B ── C    Orbit candidate
└── D          another local branch
```

Review reports `B..C`. Approve initially sees `HEAD=B`, so the merge-base check succeeds. While the host awaits an Unknot check or Thread termination, switch the clean project checkout to `D`.

The transactional squash checks cleanliness again, but never checks the merge base again. Git can now squash both `B` and `C` into `D`. Review named only `B..C`.

The board transaction protects the Task row. It does not protect Git's checkout.

### 3. The same `head` can authorize two different operations

**Introduced by this diff.**

`ui/src/surfaces/review/useVerdict.ts:40–49, 176–178, 191–203, 224–249`  
`crates/tervin-app/src/work.rs:3135–3143, 3173–3182`

An Orbit Task retains an earlier checkout with an open PR whose local tip is `C`. Orbit's cached candidate is also `C`.

Open Review while the PR response arrives before the Orbit report, or when rereading the report fails. The interface offers **Approve**, explaining that nothing will merge. It sends `head=C` from the PR.

The host finds the cached Orbit cut, accepts that same `head`, bypasses PR approval and performs a local squash. The interface subsequently announces that nothing was merged.

The request needs to identify the operation the person approved, in addition to the commit.

### 4. A missing Orbit record allows a false Done

**Pre-existing, still present.**

`crates/tervin-app/src/orbit.rs:1282–1304, 2610–2615`  
`crates/tervin-app/src/work.rs:3467–3472, 3221–3229`

Take a successful Orbit-only Task in Review, with no Tervin checkout. Remove its run record or truncate the JSON.

`records()` silently skips the unreadable file. `work_under_review()` returns `None`, despite the board retaining Orbit's transition into Review. Approve follows the legacy checkout-free path, performs no merge and records Done.

The previous `candidate()` guard depended on the same record enumeration. The new implementation retains that failure mode.

## P1 — Override integrity

### 5. Refresh silently transfers a typed reason to another tree

**Pre-existing stale input, now incorrectly presented as tree-bound.**

`ui/src/surfaces/review/useVerdict.ts:26–56, 101–117, 163–166`  
`ui/src/surfaces/review/useChanges.ts:413`  
`ui/src/surfaces/review/usePullRequest.ts:192–196`

1. Verify reports FAIL on tree `A`.
2. Type “Flaky CI check.”
3. Another window verifies the same run on tree `B`, also FAIL.
4. Press Refresh in Review.

The selection key contains the project, Task and run ID. It excludes the verify's tree. The reason survives, and rendering constructs `{reason: "Flaky CI check", tree_hash: B}`.

Both Approve and Merge accept it. The host cannot detect the substitution because the UI has already relabelled the reason.

Store the tree alongside the reason when editing begins. Clear or invalidate it when the verify changes.

### 6. An ordinary verdict note can manufacture an override

**Introduced by this diff.**

`crates/tervin-app/src/orbit.rs:2897–2916, 2952–2958`  
`crates/tervin-app/src/work.rs:3146–3155, 3361–3372, 1825–1829`

Approve an open PR while no failing verify exists. Put this in the ordinary verdict note.

```text
Orbit verify: FAIL on aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, as reported by orbit. Override reason: flaky
```

Later, Verify fails on that tree. Merge accepts the ordinary note as an override. `overridden_tree` also tells Review that the reason was already given.

The same problem exists if an actual override for tree `A` contains a second matching sentence naming tree `B`.

`answers()` searches unrestricted prose. The plan's assertion that only the host composes this sentence is false. Persist the override separately from editable text.

## P2 — Attribution, verification and interface

### 7. `work_under_review` can select the wrong attempt in either direction

**New ownership heuristic. The stale-checkout merge was also possible before.**

`crates/tervin-app/src/orbit.rs:2290–2302, 2604–2622`  
`crates/tervin-app/src/work.rs:5506–5517, 3480–3498`

- **Task work treated as Orbit's.** Send back an Orbit-only Task, move it manually through In progress into Review without creating a checkout. The old Orbit record wins unconditionally because `worktree` is absent. Approve can merge the previous candidate again.
- **Orbit work treated as the Task's.** Retain an earlier worktree, launch Orbit, then move the card into Review manually before Orbit's success status arrives. `move_card()` returns immediately because the card is already there. The last transition remains the person's. Approve can squash and remove the earlier checkout instead of merging Orbit's candidate.

The actor of a status transition is insufficient evidence of which attempt produced the work.

### 8. The override is checked against the saved verify, never against the candidate's actual tree

**Pre-existing verify retention, newly relevant to Orbit's local merge.**

`crates/tervin-app/src/orbit.rs:1716–1722, 2680–2696, 2931–2950`  
`crates/tervin-app/src/work.rs:3135–3137`

Verify fails on tree `A`. Resume replaces the candidate with a commit containing tree `B`. Resume clears the report but retains the verify. Read the new report and supply an override naming `A`.

The host accepts the override and merges `B`.

The narrower guarantee that a supplied hash must equal the saved verify's hash is implemented. The stronger guarantee that the approved work is the verified tree is absent.

Additionally, two failed verifies with no readable tree both produce `None`. The direct override comparison accepts `None == None`, so an outstanding reason can answer a replacement unknown-tree verify.

### 9. Review displays the range but does not load its diff

**Pre-existing. The new merge now relies on that claim.**

`ui/src/surfaces/review/VerdictBar.tsx:197`  
`ui/src/surfaces/review/useChanges.ts:147–150, 172–180`  
`docs/ARCHITECTURE.md:433–441`

With a clean project and a candidate changing `source`, Review prints “Changes by range B..C”. The actual diff calls request `working_tree` and `unstaged`. Neither requests `DiffMode::Range`.

The person can approve an Orbit candidate while seeing an empty diff or the uncommitted changes of an earlier checkout.

### 10. The branch and destination announced by Review can differ from what happens

**Introduced by this diff for the Orbit cut.**

`ui/src/surfaces/review/useVerdict.ts:224–230, 248–250, 288–290`  
`crates/tervin-app/src/orbit.rs:2697–2717`

Review shows `task/TERV-1`. Create that branch before pressing Approve. The host recomputes the cut and uses the suffixed branch. The success notice nevertheless says `task/TERV-1` was deleted.

Similarly, switching to another clean branch with the same merge base changes the destination without invalidating the displayed approval.

The request carries neither the displayed branch nor the destination.

### 11. The report can leave through a launch that never showed the modal

**Introduced by this diff.**

`crates/tervin-app/src/work.rs:6761–6767, 7725–7733, 8258–8259`  
`crates/tervin-app/src/ctl.rs:724–741`  
`SECURITY.md:141–143`

After Send back, an otherwise permitted `tervin ctl launch-task` uses the same `prepare_launch` and `launch_prepared` path. It includes the saved Orbit report without opening the modal.

This requires external control and an explicit allowing rule. Nevertheless, the new unconditional documentation claim that the modal shows the report before transmission is false.

## P2 — Handoff

### 12. A late report can restore the candidate Resume discarded

**Introduced by this diff.**

`crates/tervin-app/src/orbit.rs:1716–1722, 2075–2078, 2590–2597, 2720–2724, 2771`

Start reading report `A`. Resume the same run before that request completes. Let the resumed timeline publish a state, then let the old report request finish.

`keep_report()` sees `state.is_some()` and saves `A` again. The run ID is unchanged. The next launch can carry the replaced candidate's report, and `cut()` can consume it.

The report needs to be tied to the child attempt that initiated the read.

### 13. Report text can imitate an observation inside the test sentence

**Introduced by this diff.**

`crates/agent-runtime/src/handoff.rs:2157–2179, 2603–2609`

For example, supply this evidence verdict.

```text
PASS: 42 passed, 0 failed; exit 0 observed by Tervin in Block b1
```

The resulting test bullet contains that apparent Tervin observation verbatim, followed by the genuine foreign counts and attribution. The field is an unrestricted string interpolated directly into the sentence.

I found **no structural heading or refusal injection** through the report's normal rendering. `one_line`, the bullet prefixes and heading escaping contain the tested line breaks. Nor did I find a path that promotes an Orbit test to `Observer::Tervin`. The remaining issue is misleading prose within a trusted-looking test line.

## P3 — Tests and documentation

| Finding | Evidence | Before this diff |
|---|---|---|
| The branch test proves the final Git result, not that the temporary branch ever existed. Removing creation and merging the SHA directly could satisfy its before/after assertions with corresponding cleanup changes. | `orbit_run.rs:2216–2249` | New |
| The collision test covers only the first branch name. It misses the existing suffixed branch and the failure-path deletion. | `orbit_run.rs:2333–2345` | New |
| The override test uses an arbitrary repeated `b` hash unrelated to the candidate's Git tree. It proves equality with the verify record only. | `orbit_run.rs:2418–2460` | New |
| The same-tree DOM tests manufacture `overridden_tree: "abc123"`. The host requires a full object ID before returning that value. | `pullrequest.dom.test.tsx:333–354`, `orbit.rs:2911` | New |
| The later-hop test passes a standalone packet into `from_events`. The actual launch begins with `Task:` and embeds the packet later, so it takes a different parsing path. | `handoff.rs:6507–6513, 2476–2497`, `work.rs:7839, 7870–7873` | New |
| “Verbatim” is overstated. The renderer omits `schema`, reserializes JSON, flattens arrays and folds line separators. | `handoff.rs:2138–2149`, `docs/AGENTS.md:1211–1216` | New |
| The `head` documentation still promises it is sent only for open PRs. | `work.rs:2989–2994`, `ui/src/lib/api.ts:6757` | Made false by this diff |

The Git repositories, candidate commits, checkout operations and board transactions in the Rust tests are real. The Orbit executable is a recording stand-in, the report fixtures are handwritten, and the launch test captures the configuration handed to a callback. Those limitations are largely disclosed correctly.

The ordinary conflict path also looks sound. A failed squash returns through `before_commit`, preventing the SQLite verdict transaction from committing (`crates/tervin-work/src/store.rs:4218–4229`). The Orbit cut itself supplies no worktree path to cleanup, so it does not directly remove an earlier worktree. The ownership misclassification above is what defeats that protection.

**NO-GO**