# Feature Specification: Arena, best-of-N across hosts

**Feature Branch**: `031-arena` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: the owner's 2026-11-03 request (goal.md items 2 and 3: three equal hosts, and a factory loop
whose gates are observed); the owner's own `pstack:arena` skill as precedent
(`~/.claude/plugins/marketplaces/pstack-claude/plugins/pstack/skills/arena/SKILL.md`); Cursor 3.0's
`/best-of-n`, "runs the same task in parallel across multiple models, each in its own isolated
worktree" (docs/research/2026-11-03-factory/landscape.md:109-113, cursor.com/changelog/3-0), as the landscape reference;
specs 002:99 and 012:129, which already hand arena launches to this number. New spec: nothing in
`crates/*/src` or `ui/src` names an arena, a candidate or a lane (grep, 2026-11-03).

## Context

Every sentence is true of the tree at `4a5c3a9`; `D:n` is a line of
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`.

- **A Task holds one launch.** `tasks.thread_id`, `branch`, `worktree` and `port` are single columns
  (`crates/tervin-work/src/store.rs:152-155`; `model.rs:158, 165, 169, 171`); `claim_task_launch`
  refuses a second claim, "This Task already has a launch claim" (`store.rs:1707-1709`);
  `finish_task_launch` writes the one branch, worktree and Role (`:1815-1816`); `squash_for_verdict`
  merges that one worktree (`crates/tervin-app/src/work.rs:1549, 1564-1566`) and `cleanup_approved`
  removes it non-force and force-deletes its branch (`:1594-1624`).
- **One launch is one composed, consented attempt.** `LaunchDraft { task_id, profile_id, model,
  role_id, isolation, branch, base_branch, preview_id }` (`work.rs:3375-3384`); `LaunchPreview`
  carries `prompt`, `cost_basis`, `launch_unmet`, `approval_note` (`:3413-3436`); the branch is
  `task/<key>`, suffixed with the Thread id when taken (`:3703-3716`), the worktree
  `<worktrees>/<thread_id>` (`:3717`); `launch_prompt` is a pure function of its arguments
  (`:3768-3789`). `attempt_launch` (`:3806`) refuses any tier but Worktree (`:3821-3823`), writes
  one `Run` whose `intent` is `{kind:"task_launch", prompt, base, base_sha, mounts, error}` with
  `cost_json: None` and `caused_by(task.id, approved_hash)` (`:3826, 3851-3859, 3950`), cuts the
  worktree with `add_worktree_from` (`:3876`; `crates/git-service/src/lib.rs:628`) and builds one
  `LaunchConfig` (`:3918-3946`). Tested on a real repository, in-memory stores and an ACP peer
  over a real pipe (`crates/tervin-app/tests/task_launch.rs:1-27`).
- **A port is one number per Task.** `allocate_task_port_for_claim` returns the Task's existing
  number (`store.rs:1665-1667`), else the lowest not in `tasks.port` (`:1668-1676`); N agents on
  one Task would be told one port.
- **Cost exists per Thread and is partial.** `cost.updated` carries `CostSnapshot { input_tokens,
  output_tokens, cache_read_tokens, cache_write_tokens, total_cost_usd, context_window,
  context_used, model }` (`crates/tervin-core/src/events.rs:218-239, 512-513`; `thread.completed`
  `:515-523`), stored per `thread_id` (011 Context 5). `cost_reporting` is per adapter
  (`crates/tervin-core/src/capability.rs:125`): Claude money, Codex tokens only, ACP nothing. The
  window keeps per-Thread deltas (`ui/src/lib/store.ts:2293, 4430`). `COST_BASIS` is "Phase 4 adds
  pricing sources and cost estimates; this build has no pricing table." (`work.rs:3361-3362`), in
  the modal's `dl` (`ui/src/components/LaunchModal.tsx:221`).
- **The verdict is one Task's.** `give_verdict` requires `in_review` (`work.rs:1366-1371`), a note
  for Send back and Reject (`:1360-1365`), stops the Thread on Approve (`:1383-1393`), sends the
  note to a live Thread on Send back (`:1426-1429`). `Verdict { Approve, SendBack, Reject }`
  (`crates/tervin-core/src/work.rs:205-209`); Reject keeps the worktree until archive (`:200-201`).
  `VerdictRecord` (`model.rs:399-408`) lives in `verdicts` outside the seal (`store.rs:909-920`);
  `decide_verdict` runs the squash inside its transaction (`:2309-2318`).
- **Tests, criteria, tool sets.** Tests are observed only from `TestSummary` on a Block
  (`crates/block-engine/src/model.rs:152-157`) or `test.completed` (`events.rs:449`); `Criterion {
  text, test_name, met_at }` names the proving test (`model.rs:187-194`) and criteria written is
  the one denominator (`:181-185`). `Role` has no tool set today (`model.rs:344-389`); 012 US3 adds
  `tools`, a subset of `read, edit, shell, web, mcp, subagent`, enforced per host (Claude
  `--disallowed-tools`, `crates/agent-runtime/src/runtime.rs:182-183`, plus the hook; Codex
  `decline`, 027; Muse per stage, 003; ACP at `session/request_permission`). A read-only judge is a
  Role whose set is `{read}`. 012 US1 and FR-003 make `task_launch` refuse under an open Plan gate
  with 012 US1's sentence "Approve the plan for this Spec first" in D:151's slot (D:823-824); this spec launches through that path and inherits the refusal.
- **Siblings.** 002 FR-007 records one `routes` row per launch and 002:99 says an arena routes each
  candidate separately. 005 FR-001 writes the Role on the Thread row. 028 owns the bundle
  (`crates/agent-runtime/src/handoff.rs:73, 78, 87, 113`). 010 FR-006 clusters the Trace view by
  Task through `Task.thread_id`. 013 US2 is the merge queue, its own schema step (013 FR-002); none exists
  today. `SCHEMA_VERSION` is 5 (`store.rs:53`); a shipped step is never edited (`:82`).
- **The precedent, read not copied.** `pstack:arena`: the prompt is the contract and candidates see
  only the task (SKILL.md:27-30); each candidate writes in its own worktree (:32); a dropout leaves
  N-1 (:40); the cross-judge is read-only and recommends (:44); the pick is on the rubric, criterion
  by criterion (:50), and is recorded with its reason (:54); convergence is noted (:64). Its graft
  step (:56-64) is a person editing and is out of scope: Tervin records the pick; the person edits
  in the winner's worktree.

## Design authority

The design draws no arena: no N control, no lane on a card, no judge row (grep `lane|arena|
candidate|judge` over the file hits only `laneW` at D:882 and "Graph, three agent lanes" at D:1386).
Everything below is composed from the slots that exist (ruling 4) and named for the owner to draw.

| Slot | Design | What this spec draws there, and the empty form |
|---|---|---|
| Launch modal, candidates | none; the modal is one Model select (D:424-435), one role row (D:437-438), Isolation and Branch (D:441-443), the switch (D:446), the cost row (D:447), the error box (D:448), the reason (D:450), Launch (D:452) | A 36px segmented row at D:441-442's geometry labelled "Candidates" with 1, 2, 3, 4; at 2 or more the Model block (D:424-435) repeats once per lane, headed "Model, lane A" and so on, each with its D:433 runtime line and 002's route line; Role, Isolation and the switch stay single; the Branch row (D:443) reads `task/<key>-a` per lane with "from <base> at <sha>" once. Reason (D:450): "Pick a model for every lane" |
| Launch modal, cost | D:447 label, mono value, basis in `title` (D:1511-1516: "Estimated cost" / "No run history yet in this role") | Label "Estimated cost, N lanes"; value empty and label "No cost basis in this build" while `cost_basis` is the phase 4 sentence; when 009 lands a basis the value is the sum and the `title` lists each lane's figure and basis |
| Board card | D:130-154: avatar D:132, key D:133, criteria bar D:138-140, one pill D:142, meta D:143, deadline D:145, overlap D:146, ports D:147; fixtures D:571, meta composed D:802-803 | Between the criteria bar and the status row, one row per lane in the D:286-298 row shape at 11.5px: `tag` the lane letter, `main` "<runtime display name>, <model>", `sub` the newest event's summary or "no action observed yet", `meta` `fmtDur · $cost` with "tokens only" or "not reported" (US2), `pill` the lane's `ST` word (D:483-491) with the dot pulsing only while running. The card's own pill (D:142) reads "running" while any lane runs, "waiting on you" once every lane ended and no pick exists, then the Task word. Ports line (D:147): "Ports 49152, 49153, 49154". Click (D:130, D:817-818) opens the picked lane's Thread, or before a pick the first running lane, `title` "Open lane A's Thread in the Terminal" |
| Card menu | D:149-152, D:826 "Start agent run ⌘⏎" | A second row "Start arena run" opening the modal with Candidates at 2; dimmed with 012 US1's reason in D:151's slot under an open Plan gate, exactly as the first row |
| Review, Arena | none; Verdict is one row per Task (D:1370-1372) with three buttons; sections D:281-283, rows D:286-298 | A section "Arena, N lanes" above Verdict: one row per lane, `tag` the letter, `main` "<Role or runtime> on <runtime>, <model>", `sub` "tests observed: N passed, M failed" or "no test run observed" (013's rule), `note` the per-criterion states of US3 ("C1 observed passing, C2 reported met by Reviewer on Codex, C3 open"), `meta` the cost, `pill` the lane state, one 32px button "Pick lane A". A judge Thread's recommendation is a weight-400 row under the lanes: "Reviewer on Codex recommends lane B: <its last message, verbatim>", `meta` "reported, run <id>". Empty (gap): "No lane has ended. The judge runs once every lane has." The Verdict row's "Approve and merge" carries `disabledReason` "Pick a lane first" until a pick exists |
| Merge queue | D:1380-1385, 013 US2's rows | The winner's row prefixes 013 US2's `sub` with "Arena lane B, picked by you." or "Arena lane B, picked by you on Reviewer's recommendation."; the rest of the sub is 013's |
| Graph, Trace view | D:884-892 groups Threads by `t.task` and the fixture already draws two Threads under `k1` (D:563, D:565) | N agent nodes in one Task cluster, from `arena_lanes` (US4); the inspector's Cost row (D:914) per lane |
| Runs trace | D:1346-1354 tags | Each lane launch is a `ran` row "lane A launched: <runtime>" (D:1350's shape). A person's pick is not a Run (ruling AF, `TODO.md:194`): it is an `arena_picks` row drawn in Review, never a Ledger row |
| Toasts | D:636-640; launch toast D:1531 "Agent launched: <Role> on <task>" with View | "Arena launched: 3 lanes on <task>" with View; "Lane B picked on <task>" with Review |

## User Scenarios & Testing

### User Story 1 - One card, N lanes, the same bytes to each (Priority: P1)

From a Task in `ready_for_agent` the user opens Start arena run, chooses 2 to 4 lanes, a profile
and model per lane (the same model twice is allowed, SKILL.md:31), one Role, one Isolation, and
reads one prompt. `arena_preview` composes N `LaunchPreview`s through `preview_launch` with one
`prompt`, branches `task/<key>-a` to `-d` and worktrees `<worktrees>/<thread_id>`; it is refused
whole, the lane named, when any lane's profile is `NotInstalled`, `Unproven` or `lifecycle_unmet`.
`arena_launch` runs `attempt_launch` per lane in letter order: one Run per lane with `task_id` set
and `intent.prompt` byte-identical, one `routes` row per lane (002 FR-007), one port per lane
(FR-004), the Role on every Thread (005 FR-001). The Task moves to `in_progress` once; a lane that
fails to start leaves a `failed` row with the host's sentence and the others continue
(SKILL.md:40). Under an open Plan gate the preview answers 012 US1's sentence and no worktree
exists.

**Independent Test** (`crates/tervin-app/tests/arena_launch.rs`, the `task_launch.rs` fixture):
three ACP peers over real pipes; after `arena_launch` with three lanes the repository lists three
worktrees on `task/<key>-a|b|c` cut from one `base_sha`, three Ledger rows carry the Task and equal
`sha256(intent.prompt)`, `arena_lanes` has three rows with three distinct ports, `tasks.port` is
null, the Task is `in_progress`; a fourth run against a Spec with an open Plan gate creates zero
worktrees and answers the sentence; a preview naming a profile with `Located::NotInstalled` on lane
B starts nothing on lanes A and C.

1. **Given** Candidates at 1, **When** Launch is pressed, **Then** the host answers
   `arena_lanes_too_few` "One lane is an ordinary launch: use Start agent run" and nothing starts.
2. **Given** lane B's peer exits before its first event, **Then** lane B's row reads `failed` with
   the adapter's sentence, lanes A and C run, and the card's pill reads "running".
3. **Given** the draft names a Role, **Then** every lane's Thread row carries it and the prompt
   holds its instructions once (005 FR-003); lanes may not differ in Role (decision 4).
4. **Given** `.tervin/` content naming a lane count, **Then** it is data until consented to and can
   never raise the count above `MAX_ARENA_LANES`.

### User Story 2 - The card shows every lane, with cost where reported (Priority: P1)

`task_list` returns `TaskCard.lanes` (FR-005) and the card draws one row per lane from the window's
Thread state joined on `thread_id`. `meta` carries elapsed from the lane's `launched_at`, then
`$x.xx` only from that Thread's `cost.updated` deltas where `total_cost_usd` is reported, "tokens
only, N tok" where tokens are and money is not, "not reported" where the adapter declares
`cost_reporting` below `Supported`. A lane whose Thread this window never saw reads "not observed
running in this window", never "stopped" (CLAUDE.md, a lost connection is not an exit).

**Independent Test** (`ui/src/surfaces/board/board.dom.test.tsx`, `useboard.test.ts`): a card with
three lanes, one Claude Thread reporting `total_cost_usd` 0.41, one Codex Thread reporting tokens
only, one ACP Thread reporting nothing, draws three rows with "$0.41", "tokens only, 3,902 tok" and
"not reported"; a lane with no Thread in the store draws the absence sentence; the card's pill is
"running" while one lane's state is working and "waiting on you" when all three ended with no pick.

1. **Given** every lane ended, **Then** the card's border is the waiting amber (D:815) and the
   Agents bell counts one decision for the Task, not three.
2. **Given** the window is relaunched while lanes ran, **Then** each lane whose Thread this window has
   not seen reads "not observed running in this window" and no lane says it exited or stopped (a lane
   is a child of the window, `crates/tervin-app/src/work.rs:3946`, not a pane under the daemon, so
   `pane://supervisor-lost` never reaches it).

### User Story 3 - A judge scores on evidence, a person picks, the winner merges (Priority: P1)

The judge is a person in Review, or a Role whose `tools` is `{read}` launched by the person as a
judge Thread in its own worktree from the same `base_sha`, its prompt naming the N lane worktree
paths and the Task's criteria and nothing else; its tool set is enforced per host (012 FR-005) and
drawn `observed` where the host has no gate. Per lane and criterion the state is `observed passing`
only from a Block of that lane's Thread with `TestSummary.failed == 0` naming `Criterion.test_name`,
or a `test.completed` event; `reported` when the judge's final message names the criterion met;
`open` otherwise. The recommendation is drawn verbatim as that Role's on that runtime and never
picks. `arena_pick(task_id, lane)` records `{ lane, actor: Person, judge_thread_id? }` and copies
the lane's `thread_id`, `branch`, `worktree` and `port` onto the Task, so `give_verdict`,
`squash_for_verdict` and `cleanup_approved` run unchanged on the winner. Approve hands the winner to
013 US2's queue (the squash as today until it lands); the losers' worktrees stay until that verdict,
then are removed with `remove_worktree(force: false)` (`lib.rs:712-720`), a refusal kept as git's
words on the lane row, branches kept (decision 1). Reject keeps all N until the Task is archived.
Send back needs a pick and sends the note to that lane's Thread when live, stopping the others.

**Independent Test** (`crates/tervin-app/tests/arena_verdict.rs`): three lanes on ACP peers; lane
B's peer emits `test.completed` passing for C1's `test_name` and commits; the judge peer under a
Role `{read}` asks to write a file and is denied, the file is absent; its last message names lane B
and Review draws it as reported; `arena_pick(B)` by a person; `task_verdict` Approve merges exactly
lane B's tip into `main` as one commit; lanes A and C's worktrees exist when the verdict is recorded
and are gone after, their branches still listed; `task_verdict` before any pick answers
`arena_unpicked`.

1. **Given** all N diffs hash equal, **Then** the section's first row reads "3 lanes converged:
   identical diffs" (SKILL.md:64) and the pick is still a person's press.
2. **Given** a criterion with no `test_name`, **Then** its state is `reported` or `open`, never
   `observed passing`; **Given** the judge Role's provider equals a lane's, **Then** the modal says
   so (012 US4's sentence, under 023 FR-002's opt-in rule) and does not refuse.
3. **Given** a loser worktree with uncommitted work, **Then** it is kept with git's refusal on its
   row; nothing is force-removed.

### User Story 4 - The graph, the trace and routing see N siblings (Priority: P2)

010's Trace cluster join reads `arena_lanes` beside `Task.thread_id`, so N agent nodes sit in one
cluster labelled `Task.key` (D:884-892's grouping; fixture D:563 and D:565 share `k1`); the judge
Thread is one more node tagged by its Role; no edge joins lanes (010 FR-004). Runs draws one `ran`
row per lane launch (D:1350's shape); `run_trace_markdown` names the lane letter; each lane's
`routes` row carries its own rule (002 FR-007).

**Independent Test** (`ui/src/surfaces/terminal/usefleet.test.ts`): three lanes draw one cluster
of three agent nodes and zero edges; `run_trace.rs`: a lane Run's export contains "Arena lane B of 3". **Given** three lanes and a judge Thread, **When** the
Trace view draws the Task, **Then** it holds four agent nodes in one cluster and no edge between lanes.

### Edge Cases

- A lane ends with `thread.failed`: its row is `failed` in `ST.failed`'s red (D:487); the arena
  continues; a pick may still choose it, the row saying it failed.
- The window closes mid-arena: on relaunch the card reads the lanes from the store and each row
  says what this window observed.
- A second arena after Send back continues the letters (`-e`, `-f`); old lanes stay listed as
  ended; a Task never holds two open arenas (guarded in `claim_task_launch`'s transaction).
- Automation (012 US6) never launches or picks: both commands take a person, held by 012 SC-005.

## Requirements

- **FR-001**: `arena_preview`, `arena_launch` and `arena_pick` IPC in `crates/tervin-app/src/work.rs`
  with `invoke()` callers (`ipc.registered.test.ts`); `ArenaDraft { task_id, lanes: [{ profile_id,
  model }], role_id, isolation, base_branch, preview_id }`; the preview is N `LaunchPreview`s and
  one `prompt`, refused whole on any lane's `launch_unmet`. Plan and adversarial review first.
- **FR-002**: this spec's own board schema step, the next free `SCHEMA_VERSION` when it lands (012 FR-002's rule): `arena_lanes`
  (`id, task_id, letter, thread_id, profile_id, runtime_id, model, branch, worktree, port,
  prompt_sha256, launched_at, ended_at, outcome`), `arena_picks` (`id, task_id, lane_id, actor_kind,
  actor_name, judge_thread_id, picked_at`), `arena_lane_criteria` (`lane_id, criterion_id, state,
  evidence, observer`); `claim_task_launch` treats an open lane as a claim.
- **FR-003**: Every lane's `intent.prompt` is byte-identical and its SHA-256 is on the lane row; a
  handoff arena (lanes launched from 012 US4's Handoff ready) sends 028's packet byte-identically to
  every lane: the person reads and confirms it once, the press binds to its digest (028 FR-006), every
  lane's Run `intent` carries `kind: "handoff"` and that `bundle_sha256`, and one 028 `handoff.sent`
  is written per lane from the maker's Thread; the modal shows the prompt once and sends exactly it.
- **FR-004**: Ports are allocated per lane from `TASK_PORT_RANGE` with `taken` the union of
  `tasks.port` and `arena_lanes.port`, in the store's immediate transaction (`store.rs:1646`);
  `tasks.port` stays null until the pick copies the winner's.
- **FR-005**: `TaskCard` gains `lanes: Lane[]`; the card draws the rows of Design authority; every
  cost word is from `CostSnapshot` fields that are present, with the three absence forms of US2.
- **FR-006**: A judge is a person or a Role with `tools == {read}`; a Role with any other set is
  refused as judge with "A judge reads and does not edit: give the Role the read tool only"; its
  recommendation is drawn as reported and `arena_pick` takes only `MoveActor::Person`.
- **FR-007**: Per-lane criterion states as US3; no score, no rank, no percentage beyond criteria
  met over criteria written; the row names the observer per state.
- **FR-008**: `arena_pick` copies the winner's four columns onto the Task inside one transaction;
  the verdict path is unchanged; losers are removed non-force after Approve, kept after Reject,
  and their branches are never deleted by this spec.
- **FR-009**: Trace clusters, trace rows and `routes` rows per US4; no `handoff.sent` joins two
  lanes (nothing passes between lanes); a handoff arena writes one per lane from the maker (FR-003).
- **FR-010**: `MAX_ARENA_LANES = 4`, its comment giving the reason: the precedent names four seats
  (SKILL.md:80) and a fifth Model block scrolls the prompt out of the 560px modal (D:416).
- **FR-011**: Every absence is a sentence in its slot: no lane ended, no judge run, cost not
  reported, lane not observed; no dim control stands for one.
- **FR-012**: `docs/ARCHITECTURE.md` names any new module (`docs.cratemap.test.ts`);
  `docs/superpowers/TODO.md` moves in the same commit (Constitution, workflow 5).

### Key Entities

- **Lane**: `{ letter, thread_id, profile_id, runtime_id, model, branch, worktree, port,
  prompt_sha256, state, cost: { usd?, tokens? } | null, criteria: [{ id, state, observer }] }`.
- **ArenaPick**: `{ lane_id, actor, judge_thread_id?, picked_at }`.
- **Judge**: a person, or a Thread launched under a Role whose `tools` is `{read}`.

## Success Criteria

- **SC-001**: `arena_launch.rs` proves three real worktrees from one base, three Ledger rows with
  one prompt hash and the Task's id, three distinct ports, and zero worktrees under an open Plan
  gate or a missing lane profile.
- **SC-002**: `arena_verdict.rs` proves the judge's write was denied on a real pipe, the pick is a
  person's row, exactly one lane's tip merged, and the losers' worktrees existed when the verdict
  was recorded.
- **SC-003**: No lane row on any surface draws a dollar figure its adapter did not report, a test
  count without a `TestSummary` or `test.completed`, or `observed passing` without a named test.
- **SC-004**: `give_verdict`, `squash_for_verdict` and `cleanup_approved` are untouched by the
  landing commit: the pick is what makes the winner an ordinary Task.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint`, `pnpm typecheck` green; `ipc.registered.test.ts`, `docs.cratemap.test.ts` and
  `board.dom.test.tsx` named in the commits that bind each pair.

## Assumptions

- 012 lands `Role.tools`; until then a judge Thread is drawn `observed` on every host and the Review
  row says so. 013 US2 lands the queue; before it, Approve squashes the winner as today. 028 fixes
  the bundle; 002 routes each lane; 005 puts the Role on the Thread; 010 draws the cluster; 011 sums
  lane costs with no change; 027 and 003 declare the gates a lane runs under; 008 adds the tiers.
- Grafting the losers' best parts into the winner (SKILL.md:56-64) is a person's edit in the
  winner's worktree, which is why the losers stay until the verdict.

## Changes outside this repository

None. `pstack:arena` is read, not modified; Cursor's `/best-of-n` is a reference.

## Taken out by the plan after design review round 1 (2026-11-17)

Each is in plan.md, "Deferred", with the review finding that took it out. **D1, D2 and D5 were built on
2026-12-23 (#850)**, in the smaller form `specs/feat-arena-judge/plan.md` describes: no state is stored
for a criterion, a judge has no tools, and one tier holds every lane. D3 and D4 stand.

- Per-lane criterion states, `observed passing` and `reported` (US3, FR-007), and the
  `arena_lane_criteria` table of FR-002: D1. Review draws each lane without a criterion state.
- The judge Thread and its recommendation (US3, FR-006's judge half, SC-002's denied write): D2.
  The pick is a person's.
- A second arena on one Task, an arena on a Task launched before, a second pick, and continuing
  letters (Edge Cases): D3. One arena per Task, on a Task never launched, with one pick.
- Releasing a lane claim no window holds: D4.
- Container and gVisor lanes: D5. Every lane is a worktree.

## Decisions for the owner

The owner answered all four on 2026-11-17: "Accept all four" (plan.md, "Open questions", Q1 to Q4).

1. Loser branches are kept (FR-008): `delete_branch` refuses unmerged commits by design
   (`lib.rs:722-733`). Force-deleting them on Approve loses the graft material. **Decided
   2026-11-17: on Approve, the losing lanes' branches are kept.**
2. Three design gaps to draw in Claude Design or accept as composed: the Candidates control and
   per-lane Model blocks in the modal, the lane rows on the card, the Arena section in Review.
   **Decided 2026-11-17: built as the Design authority table composes them, adjusting to the
   redesign as it lands.**
3. The card's one pill (D:142) reads the arena's state while lanes run; the alternative, one pill
   per lane and no card pill, has no design slot. **Decided 2026-11-17: the card's one pill shows
   the arena's state while lanes run.**
4. One Role for every lane, because the packet is the contract (SKILL.md:27). Per-lane Roles would
   make the comparison one of Roles, not of hosts or models; say if that is wanted. **Decided
   2026-11-17: every lane uses one Role.**
