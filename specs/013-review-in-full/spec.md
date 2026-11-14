# Feature Specification: Review in full

**Feature Branch**: `013-review-in-full` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `4a5c3a9`)
**Input**: v3 spec §10 (`docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:314-328`) and §8.5
(`:283-285`); `docs/superpowers/TODO.md:334-343` (phase 7, eight open items) and `:259` (the merge
queue has no conflict state); design Review panels D:1369-1387; `docs/research/2026-11-03-factory/best-of.md` finding 5 (the
merge queue is where four gates meet); factory plan wave 5 (`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:41-42`:
015 depends on this spec, not the reverse, so the PR and Launchpad pages must stand without the
GitHub adapter).

## Context

Every path was read in the tree at `4a5c3a9` on 2026-11-03.

- `ui/src/surfaces/review/` holds `ReviewSurface.tsx`, `VerdictBar.tsx`, `useChanges.ts`,
  `useVerdict.ts`, five dom tests and `usechanges.test.ts`. `useChanges.ts:15-24` is a `Tabs` strip of
  eight; Changes is built and the other seven draw `Empty` "The {label} tab is not built in this tree
  yet" with a route to v3 §10 (`:322-325`). "0 of 8 done" is false: one is built, seven state their absence.
- Changes draws scope chips (`useChanges.ts:25`, `strings.ts:1388-1394`), unified or side by side
  (`:365`), refresh, a checkout chooser over `thread_worktrees` (`:326-338`, `api.ts:2416-2439`),
  a leftovers band (`:372-376`), a pane-elsewhere band (`:377-378`), a file `Table` with `+N −M`
  (`:379-390`), an attribution band (`:391`, `ReviewSurface.tsx:92-98`) and the diff panel with hunk
  stage, unstage and confirmed revert (`:398-413`; `git_apply_hunks`, `commands.rs:2174`, not
  Rules-gated by design, `:2165-2172`).
- Attribution is file-level from `patch.applied` and `file.changed` (`events.rs:414,424`):
  `review_attribution` (`commands.rs:2261`) answers `PathAttribution { path, author, also }`
  (`api.ts:2026-2047`); a `ThreadClaim` carries `thread_id`, `runtime_id`, `runtime_name`, `ts` and no
  Task or Role. Overlap is drawn for the active file only (`useChanges.ts:134-139`, "Tervin does not
  merge these." `strings.ts:1443`); a shell edit leaves no claim (`api.ts:2052-2055`). Tested on a real
  store and a real second worktree in `crates/tervin-app/tests/review_attribution.rs`.
- The verdict: `gate_list` answers `GateReview { gate, task, thread_live, merge_target }`
  (`work.rs:1148-1153`, `api.ts:4600-4617`); `merge_target` is the project checkout's branch
  (`work.rs:1280-1284`); `thread_live` covers this window only (`api.ts:4614`). `VerdictBar` draws a
  `Select` picker, six facts (`useVerdict.ts:134-147`), a note required for Send back and Reject, and
  three buttons with the design's labels (`:161`) and a `disabledReason` each (`:82-88`). Approve runs
  `squash_for_verdict` (`work.rs:1542-1592`: git must list the exact worktree and branch; the checkout
  must be on a branch, clean, outside an operation, `:1570-1577`), `merge_squash`
  (`crates/git-service/src/lib.rs:679-701`) and `cleanup_approved` (`work.rs:1594-1624`, keeps a branch
  that advanced after the squash). A conflicted squash commits nothing (`lib.rs:2222-2266`,
  `work.rs:1585`). A verdict is a `verdicts` row, never a Ledger row, and `append_run` has two call
  sites (ruling AF, `work.rs:56-57`, `TODO.md:194`); a card cannot leave Review with its Pr gate
  unanswered (ruling AG, same line).
- `git-service` (`crates/git-service/src/{lib,diff,identity,model}.rs`, tests inline on real temporary
  repositories, returning early without `git`, `lib.rs:2223`) has `status` with `--porcelain=v2 -z`
  (`:263-273`), `detect_operation` naming a rebase or merge in progress (`:356-374`),
  `StageState::Conflicted` and `ChangeKind::Unmerged` (`model.rs:16,30`), `worktrees` (`:523`),
  `add_worktree_from` (`:628`), `resolve_commit` (`:478`), `log` (`:749`), `stage` (`:793`),
  `apply_patch` through `git apply` with `GIT_TERMINAL_PROMPT=0` (`:811,824`), `remote_web_url`
  (`:861`). Zero hits for `stash`, `blame`, `GIT_SEQUENCE_EDITOR`; `rev-list` only in tests (`:2011`).
- Registered IPC (`crates/tervin-app/src/lib.rs:1102-1111`): `git_status`, `git_identity`, `git_diff`,
  `git_branches`, `git_log` (clamped at 500; `external` keyed on `Tervin-Session:`,
  `commands.rs:2123-2136`), `git_stage`, `git_unstage`, `git_apply_hunks`, `review_attribution`;
  `thread_worktrees` (`:1153`); `gate_list`, `gate_answer`, `task_verdict` (`:1182-1184`);
  `run_trace`, `run_trace_markdown` (`:1146-1147`); `role_list` (`:1186`). A root is the project or a
  worktree this process cut and still holds (`confined_to_project`, `commands.rs:9507-9531`). Absent:
  `overlap_report`, `launchpad_list`, `pr_*`, every `git_*` §8.5 names, any merge queue
  (`merge_queue|MergeQueue` has zero hits in `crates/*/src ui/src`), `crates/tervin-connect`.
- The card names the overlap badge as an absence (`ui/src/surfaces/board/useBoard.ts:283-288`);
  `ui/src/components/ThreadPanel.tsx` has no overlap line. A `Task` carries `key`, `role_id`, `branch`,
  `worktree`, `port`, `thread_id` and no issue URL (`api.ts:4570-4594`). `TestSummary` is
  `{runner, passed, failed, skipped}` (`api.ts:38-43`); `test.completed` is `events.rs:449`. A
  `SealedRun` has `task_id` and a `gate` arm `observed` (`api.ts:1553-1598`). The board is at schema 5.
- Siblings: 001 (issues to Tasks, `specs/001-factory-pipeline/spec.md:14,111-114,201-202`), 005 (the
  Role on the Changes tag and Verdict sub, `specs/005-roles/spec.md:39`), 012 (a fan-out set's conflict is resolved
  here, `specs/012-coordinator/spec.md:90`), 015 US1 (GitHub adapter), 019, 020, 022 (gates the queue
  re-runs), 026 US1 (publish-guard on the publish path), 028 (the bundle Send back composes).

## Design authority

`D:n` is a line of `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`. Review is
one stacked page (D:1369-1387) of the shared section (D:281-283: max-width 1120, radius 12, padding
14px 16px, mono 10.5px uppercase title, 20px count chip, 28px action) and row (D:286-298: radius 10,
padding 10px 12px, gap 12; tag 20px mono 10.5px; sub and note 11.5px; meta mono 11.5px tabular; pill
20px with a 6px dot; buttons 32px radius 8). Defaults D:1277 (row) and D:1472 (section): no `empty` key
means no empty sentence, a gap wherever a list can be empty; each gap's sentence is below. The design
draws no tab strip: the `Tabs` strip of eight goes, the page title is "Review" with the blurb D:1269,
and the file count moves into the Changes title (D:1373).

- **Verdict** D:1370-1372, one row per Task in Review (the picker goes): `main` = title; `sub` =
  "{Role | no role} on {runtime | runtime not recorded}, tests observed: N passed, M failed", the test
  clause only from a `TestSummary` on a Block of the Task's Thread or a `test.completed` event, else
  ", no test run observed"; amber `note` "Gate was observed, not approved. Tervin saw the write and
  could not stop it." only when a `SealedRun` with this `task_id` has `gate: "observed"` or a
  `permission.requested` had `interceptable: false`, else the note carries the consent facts (which
  worktree is deleted, the merge target, liveness, `useVerdict.ts:134-147`). Three buttons as designed,
  `disabledReason` kept, the note field beside them; toasts are the host's endings
  (`useVerdict.ts:102-110`), never "recorded in the Ledger". Empty (gap): "No Task is awaiting a
  verdict. Move an In progress card to Review and approval on the Board."
- **Changes, N files** D:1373-1378: mono `main` = path; `tag` = Role name in its colour (D:476-481),
  else the runtime name muted, else "no agent reported changing it" (`strings.ts:1418`); `meta` =
  "+N  -M" green. The diff has no design slot: a row's `go` opens the Glow `DiffView` beneath the
  section in a radius-12 panel with the hunk controls, the view choice and the scope chips; the
  checkout chooser is the section's action (D:282) opening the existing `Select`; leftovers and the
  pane-elsewhere sentence are weight-400 rows at the top. Empty: `strings.ts:1424-1429`.
- **Overlap** D:1379, amber, one row per path changed in more than one live checkout: mono `main` =
  path; `sub` = "Also changed by {Role | runtime} on {KEY}, {still running | not observed running in
  this window}. Whichever merges first, the other is rebased on it in the merge queue." (the design's
  "will make that agent rebase" is a prediction; this is US2's rule); `go` selects that Thread and
  opens Terminal, as `_open` does (D:614-617). Empty (gap): "No file is changed in more than one live
  checkout."
- **Merge queue** D:1380-1385, action "Merge next" enabled only when the head is `queued` and nothing
  is merging; rows: `tag` = position, `main` = "KEY  Title", `sub` per US2, `pill` `queued`
  (`#7C7E8C`), `merging` (`#4ADE80`, pulsing: a live state, `ui/src/design/glow/Pill.tsx:16-21`),
  `stopped` (`#F0716B`, still: the conflict and failed-gate state the design lacks, a gap) or `merged`
  (green, still, gone at the next refresh); the third row verbatim ("Branches merge one at a time
  ..."). The design's `merging` pulses with `pillGlow "none"` while `threadRow` pulses only with a glow
  (D:1284): recorded, not copied. Empty (gap): "Nothing is queued. Approve and merge on a Task in
  Review adds it here."
- **Other tabs** D:1386, seven weight-400 rows whose `go` opens the page; `sub` (gap) is observed or
  absent: Conflicts "N conflicted files in {checkout}" or "no conflict in any open checkout"; Rebase the
  `operation_in_progress` word or "no rebase in progress"; Stashes "N stashes"; Pull requests "sends to
  github.com {owner/repo}" from `remote_web_url` (local config, not a probe) plus ", needs the GitHub
  adapter from spec 015" until one is observed; Launchpad the same absence. The design's live words
  ("one squash pending", "mid resolution") are drawn only when true.
- **Card badge** D:146, amber, "N files also changed by {Role} on {KEY}" (D:571, D:812).
- **No pixel authority** (ruling 4; composed from the section, the row, `DiffView` and `Table`, named
  for the owner to draw): the Graph, Conflicts, Rebase, Blame, Stashes, Pull requests and Launchpad pages.

## User Scenarios & Testing

Every git claim is tested in Rust on a real temporary repository with real worktrees, as
`thread_worktrees.rs`, `review_attribution.rs` and `task_verdict.rs` do; a test needing `git` returns
early without it.

### User Story 1 - Overlap and conflicts (Priority: P1)

Two agents touch one file and the user learns it before anyone merges; when a merge or rebase does
conflict, the resolution happens in Tervin.

`overlap_report` runs `status` (`lib.rs:263`) on the project checkout and every registry worktree,
intersects the changed paths pairwise, and answers `{ path, in: [{ task_key, role, thread_id, checkout,
live }] }` resolved through `Task.worktree`; it is drawn on the card (D:146), in Overlap (D:1379) and as
one line in the Thread panel. It sees edits the events miss, so each row names its observer: "per git
status at 10:42" beside attribution's "per recorded events". Conflicts lists, per checkout, every
`Conflicted` path (`model.rs:16`) with its `<<<<<<<`, `=======`, `>>>>>>>` blocks (and the `|||||||`
base under `diff3`); each block offers ours, theirs, both or an edited text; a choice writes a patch
through `apply_patch` (`lib.rs:811`) then `stage` (`:793`), never by Tervin editing the file; Continue
and Abort run `rebase` or `merge` `--continue | --abort` per `detect_operation` (`:356-374`), each a
confirm-in-place control like Revert hunk (`useChanges.ts:409-410`).

**Independent Test**: `main` and two worktrees whose branches both edit `a.txt`; `overlap_report` names
`a.txt` once with both Tasks; merging the second onto the first conflicts; choosing "theirs" for the one
block leaves `a.txt` equal to the second branch's bytes and `status` (`lib.rs:263`) listing no `Conflicted` path; Abort instead
restores HEAD and the other worktree is unchanged.

- Given two live worktrees changing one path, When Review opens, Then Overlap has one row naming both
  Tasks and each card carries the badge.
- Given a conflicted checkout, When the user picks a side per block and presses Continue, Then the file
  holds exactly the chosen sides and the operation ends; a refusal is git's own words.
- Given no conflict anywhere, When Conflicts opens, Then it says so and offers nothing to resolve.

### User Story 2 - Merge queue (Priority: P1)

Approved Tasks merge one at a time, each rebased on the one before it with the gates re-run, and a
failure stops the queue naming what failed.

Approve and merge records the verdict and appends the Task; when nothing is ahead and nothing is
merging it runs at once, so the design's "Approved and merged" is true in the common case, else the
toast says "Approved; queued at N behind {KEY}". A step, under the verdict mutex (`work.rs:1162`):
(1) `git rebase <merge_target>` in the Task's worktree; a conflict sets `stopped` with git's stdout and
stderr in the sub and opens Conflicts; (2) the configured gates, each a row under the queue row: tests
from a Block with a `TestSummary` or a `test.completed` event (else "no test run observed"), Warden's
`evaluateGate` (019 US2), review-voice `review --base <merge_target> --mode auto --json` in the rebased worktree (020 US3,
which needs 020 US5; before it lands the row is an absence, never a pass), `cb check-stop` read from its
exit and first line together as verified, honestly unverified or unsupported (022 US3; an exit 0 is not a pass by itself);
each row says "reported by {tool}, run {id}" beside what Tervin observed (exit code, diff hash); a
`blocking` finding, a BLOCK or `unsupported` sets `stopped` with the gate named; (3) `squash_for_verdict`
with the rebased tip as `source_tip`, then `cleanup_approved`. The sub "Queued behind {KEY} because both
touch {path}" is drawn only when `overlap_report` names a shared path, else "Queued behind {KEY}". Order
is approval order, except a fan-out set (012 FR-011: the Tasks one plan filed, sharing `tasks.plan_id`, `crates/tervin-work/src/store.rs:271`, launched as 012's `fan_out`), which is one entry: each sibling's Approve records its verdict and the entry's sub reads "Waiting on N of M sibling verdicts" until the last; then, before the first sibling lands, the queue trial-merges every sibling in filing order in a scratch worktree cut by `add_worktree_from` from `merge_target`; one conflict sets the entry `stopped` naming both siblings with git's words, merges nothing from the set ("Nothing merged; the conflict is open in Review › Conflicts.", Forge `merger.py:1-7`'s all-or-nothing rule), aborts the trial and removes the scratch worktree, and the person resolves it by rebasing the later sibling in its own worktree (US1) and pressing Merge next, which runs the trial again; a clean trial lands the siblings one at a time through steps 1 to 3; a Reject of any sibling stops the entry with that sibling named. Every step is a Run with `task_id` set (001 SC-002).

**Independent Test**: two Tasks approved in order on branches that both change `b.txt`; the first
merges, the second's rebase conflicts; the queue reads `merged` then `stopped` with "CONFLICT" in the
sub; `main` has exactly one new commit; resolving in US1 and pressing Merge next merges the second. A fan-out set of two siblings filed by one plan that both change `c.txt`: the first Approve merges nothing and the entry reads "Waiting on 1 of 2 sibling verdicts"; the second Approve runs the trial, which conflicts; the entry is `stopped` naming both, `main` has no new commit, and no scratch worktree remains.

- Given an empty queue, When Approve and merge is pressed, Then the squash happens as today and the row
  reads `merged`.
- Given a `queued` head, When Merge next is pressed, Then the pill reads `merging` and pulses until the
  step ends.
- Given a gate that blocks, When the step reaches it, Then nothing merges, the row is `stopped` and the
  gate's own text is drawn as that tool's.

### User Story 3 - Graph and blame naming the agent (Priority: P2)

`git_graph`: `rev-list --parents --topo-order --max-count=500` over `merge_target` and every
`Task.branch` with a live worktree, rows with a lane per branch labelled "{KEY} {Role} on {runtime}";
attribution from the `Tervin-Session:` marker (`commands.rs:2123`) and the `Co-Authored-By:
{runtime}@tervin.invalid` trailer `merge_squash` writes (`lib.rs:689-692`), else "external"
(`model.rs:291-295`). `git_blame_with_agent`: `blame --porcelain` per file, each commit joined by sha to
a `SealedRun` where one exists (`api.ts:1592`), drawn "{Role} on {KEY}, run {id}" with `go` to
`run_trace`; else "no Tervin record for this commit".

**Independent Test**: one squash made through `merge_squash` and one external commit; the graph marks
the first attributed and the second external; blame on the squashed file names the Task and a run id. **Given** a line from the external commit, **When** Blame opens on it, **Then** it reads "no Tervin record for this commit".

### User Story 4 - Rebase and stashes (Priority: P2)

Rebase shows the full plan (`log` rows of `merge_target..branch`, `lib.rs:749`) with pick, squash,
reword and drop per row and the exact command line; Run writes the todo under the data dir and runs
`rebase -i` with `GIT_SEQUENCE_EDITOR` pointed at a script that replaces the todo and `GIT_EDITOR=true`;
a conflict lands in Conflicts. Stashes: list, show (as a `DiffView`), apply, pop and drop per checkout;
drop is confirmed like Revert hunk.

**Independent Test**: three commits rebased with the middle one dropped leave two commits and no trace
of the dropped subject; a stash of one change is listed, shown, popped and gone. **Given** a plan with the middle commit dropped, **When** Run is pressed, **Then** the command line shown is the one run and, if git stops on a conflict, it opens in Conflicts.

### User Story 5 - Pull requests and Launchpad (Priority: P2)

`pr_compose` answers title "{KEY}: {title}", a body from the Spec (`spec_read`) and the trace
(`run_trace_markdown`, `lib.rs:1147`), and the destination from `remote_web_url` (`lib.rs:861`). The
sheet shows all of it and "Sends to github.com {owner/repo}" before Create; the send is 015 US1's
adapter, the publish path runs 026 US1's publish-guard scan because the classifier says the action
publishes, and nothing else leaves the machine (`SECURITY.md:109-112`). Launchpad lists issues and PRs
across the repositories 015 knows; Dispatch files a Task through 001's import (`task_create` plus
criteria, keyed and titled per ruling 12) and sends nothing. Until 015 lands both pages draw the absence
in Design authority; `pr_compose` works offline.

**Independent Test**: offline, `pr_compose` for a Task under a Spec yields a body holding the Spec's
title and the trace's first row and a destination parsed from a `file://` remote; Create is absent,
with the sentence naming spec 015. **Given** no GitHub adapter, **When** Pull requests opens, **Then** the draft is shown in full and nothing is sent.

### Edge Cases

- A worktree the registry does not hold is never read (`confined_to_project`); Overlap repeats the
  leftovers sentence Changes draws today (`useChanges.ts:372-376`).
- A Thread this window did not start (`thread_live` covers this window only, `api.ts:4614`) is "not observed
  running in this window", never "stopped".
- `cleanup_approved` refuses a branch that advanced after the squash, so a queue step records the
  rebased tip before squashing (US2 step 3).
- A binary file in Conflicts is listed as "binary: choose ours or theirs for the whole file"; no block
  is parsed.

## Requirements

- **FR-001**: IPC added, each with an `invoke()` caller in the same commit
  (`ui/src/lib/ipc.registered.test.ts`): `overlap_report`, `merge_queue_list`, `merge_queue_next`,
  `git_conflicts`, `git_resolve_block`, `git_operation_continue`, `git_operation_abort`, `git_graph`,
  `git_blame_with_agent`, `git_rebase_plan`, `git_rebase_run`, `git_stash_list`, `git_stash_show`,
  `git_stash_apply`, `git_stash_pop`, `git_stash_drop`, `pr_compose`. `pr_create`, `pr_read` and
  `launchpad_list` are 015 US1's, built against the shapes here. Every one takes a root confined by
  `confined_to_project` and no other path. The IPC change gets a plan and an adversarial review first.
- **FR-002**: `tervin-work` gains `merge_queue` (in this spec's own board schema step, the next free `SCHEMA_VERSION` when it lands, per 012 FR-002's rule: `task_id`, `position`, `state`,
  `reason`, `rebased_tip`, `plan_id` (a fan-out set's entry), `enqueued_at`, `started_at`, `ended_at`) and `merge_gate_results`
  (`queue_id`, `tool`, `run_id`, `verdict`, `observed_exit`, `diff_hash`): plan and adversarial review.
  Queue steps append Runs with `task_id`, a third `append_run` call site, reviewed as a Ledger change.
- **FR-003**: `ThreadClaim` and `GateReview` gain `task_key`, `role_name`, `role_colour`, `runtime_name`
  and `tests: TestSummary | null`, resolved host-side through `Task.thread_id` and `Task.role_id`;
  nothing in `ui/src` guesses a Role.
- **FR-004**: Every git write goes through `git-service` on a real subprocess and returns git's own
  stdout and stderr on failure; nothing passes `--force`; Tervin never commits, pushes or resolves on
  its own.
- **FR-005**: The card badge, Overlap and the Thread panel read one `overlap_report` and cannot disagree.
- **FR-006**: Each unbuilt page states its absence naming this spec; no dim control stands for an
  unbuilt one.
- **FR-007**: `docs/ARCHITECTURE.md` names every new module under `crates/*/src`
  (`docs.cratemap.test.ts`); `docs/superpowers/TODO.md:334-343` moves in the same commits.

**Key Entities**: `OverlapRow { path, in[] }`; `QueueRow { task_key, title, position, state: queued |
merging | stopped | merged, reason, plan_id?, gates[] }`; `GateRow { tool, run_id, reported, observed_exit,
diff_hash }`; `ConflictBlock { path, index, ours, theirs, base?, choice }`; `GraphRow { sha, lane,
subject, attribution }`; `BlameRow { sha, lines, attribution, run_id? }`; `RebasePlan { rows[{ sha,
verb, message }], command_line }`; `PrDraft { title, body, destination }`.

## Success Criteria

- **SC-001**: Eight of eight Review pages built; until each lands it states its absence and names this spec.
- **SC-002**: A conflict produced by two agents in two worktrees is resolved without leaving Tervin and
  the resulting bytes equal the chosen sides, by test.
- **SC-003**: Two approved Tasks touching one file never merge in parallel; the second is rebased on the
  first and its gates re-run before its squash, by test on a real repository.
- **SC-004**: No Review row claims a test count, a liveness, a Role or a gate result nothing observed.
- **SC-005**: Nothing on the PR or Launchpad path sends a byte before the sheet names the destination
  and the user presses Create (`nothing_leaves_this_machine.rs` enumerates the call site).

## Assumptions

- The strategy stays squash (`useVerdict.ts:144`); the queue rebases the Task branch onto the target.
- A gate runs only where its tool is installed and configured; an absent tool is an absence row, never a pass.
- `git` honours `GIT_SEQUENCE_EDITOR` for `rebase -i`; tests return early without `git`.
- Roles reach Review through 005's link; until a Task has a Role the tag draws the runtime name.

## Changes outside this repository

None here. 015 (GitHub adapter), 019 (`warden gate`), 020 (`review --base`) and 026 (publish-guard
inputs) list their own.

## Decisions for the owner

- The design draws no conflict or failed state in the merge queue (`TODO.md:259`) and no page for Graph,
  Conflicts, Rebase, Blame, Stashes, Pull requests or Launchpad; this spec composes them from the
  section and row, and drawing them in Claude Design is the owner's.
- The tab strip of eight goes for the design's stacked page with the Other tabs rows as navigation
  (ruling 3); the product's chrome keeps its function as rows and the section action.
- Approve and merge merges at once when the queue is empty (as written); the alternative is that every
  merge waits for Merge next.
