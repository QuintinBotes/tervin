# Implementation Plan: Coordinator and dispatch

**Branch**: `012-coordinator` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/012-coordinator/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`), and again at `9b06f82f` on `wave-4-012-coordinator` (cut from `v3-p4-models` at `74c3a12a`, waves 0, 1 and 3) on 2026-11-17.

## Round 1 of the three reviews, and what round 2 asks (2026-11-17)

Round 1 ran on 2026-11-17 against `20a01240` and is on record in
`specs/012-coordinator/reviews/<surface>-review-round1.md` (`5d4c6c84`): approvals C1, C2 and C3,
board schema parts A and B, and IPC B1 to B5, every part NO-GO. What the owner and the coordinating
session decided before round 2 is below. Each surface's amended design is its part of "Protected
changes, exactly", documents only, with a round 2 brief,
`docs/superpowers/plans/2026-11-17-012-review-brief-<surface>-round2.txt`, which asks CLOSED or OPEN
for every round 1 finding and GO or NO-GO per part. Where a part, or a piece of one, was taken out,
the finding that took it out is its reason under "Deferred".

**The owner's answers, 2026-11-17**, in the owner's words "Accept all six": each was this plan's
default for Q1 to Q6 (section "Open questions", now answered).

- (a) Q6, T045. A Plan gate opens when a Planner Thread under a supervised Spec with no filed plan
  emits `plan.proposed`. The Planner's own Task is not held by it, and a later plan reopens the gate
  over Tasks already filed. "Planner Thread" is the default's "a Thread launched for a Task under a
  supervised Spec": no Role name is required. Built by T046.
- (b) Q1, T037. An automation rule may not launch a proposed handoff unattended.
- (c) Q2, T038. Tools live on the Role and are checked before Rules; `PolicyRule` is unchanged.
- (d) Q3, T039. A handoff press may not stop a live maker; it is refused until the maker's Thread
  ends.
- (e) Q4, T040. The pattern, tool and "Handoff ready" lines are composed in the existing style,
  listed in 048's `seen.md`. The board rule row, which the same question named, is composed the
  same way.
- (f) Q5, T041. "Make a Task" is a palette row, acting on the focused pane's last finished Block,
  plus an action on the trigger notice.
- On spec 027 T036, which T023 waits on: a read-only Reviewer stays read-only, reports its notes in
  its final message, and Tervin saves them to the notes file. The owner chose this; 027's session
  builds it.

**The coordinating session's rules, recorded as its own.** An agent's instruction does not make an
architecture decision; these were made by the session that holds them, and are written here so a
reader can tell them from this plan's own reasoning.

1. **Converge by narrowing.** Where a finding can be met either by more mechanism or by taking a
   feature out of 012, it is taken out, unless that leaves a story with nothing. Each removal is in
   "Deferred" with the finding as its reason, and nothing kept claims more than round 1 accepts.
2. **At most three review rounds per surface**, agreed by the owner and the coordinating session on
   2026-11-17. This plan is written for round 2 to close each surface. A part still NO-GO after
   round 3 is deferred whole.
3. **Approvals C2.** Real CLI verification of `--disallowed-tools` is not in hand, so the flag is not
   passed. C1's arbiter check before Rules is the Role restriction on every host, Claude included,
   and the plan says so plainly. Tools on the Role stay the one authority (board schema part A).
4. **Approvals C3.** Recording a call the host never asks about is deferred rather than given a new
   Ledger moment: the Ledger is the seal's surface. SC-004 is changed to say what is recorded.
5. **Board schema part B.** With (b), a board rule never launches. Fire accounting that exists only
   to guard launches is narrowed to what a non-launching rule needs.
6. **IPC B2 and B4.** Fan-out and handoff evidence are taken only from what the reviews accept, and
   what they do not accept is dropped.
7. Every other finding is met as its review states it.

## Summary

The coordinator is a set of pure functions in a new `crates/tervin-work/src/coordinator.rs`: a parser
for a Role's handoff rule lines, `pattern(input) -> CoordinationPlan` choosing among `single`, `plan`,
`fan_out`, `maker_checker` and `handoff`, and the intersection of a Role's tool set with Rules. The
launch preview carries the pattern sentence and the tool line; the modal draws them and chooses
nothing. Around it: a proposed plan row carries a Role into `plan_gate_approve`, and a Task under a
supervised Spec cannot launch while its Plan gate is open (US1); a Role gains `tools`, enforced per
host where the host has a gate and said "observed" where it has not (US3); a handoff is proposed from
an observed condition and launched only by a person's press (US4); board automation rules with the
design's loop guard (US6); and the card draws ports and file overlap from recorded facts (US7).

Much of this depends on specs that are not built: 028's `handoff.sent` event, 030's `automations`
table, 001's New task sheet, 013's merge queue, 005's Thread role record, 002's route line, 027's
Reviewer sandbox, 003's Muse. This plan builds what stands alone, orders the rest behind its
dependency, and marks each blocked task with the spec it waits on.

Protected, each covered by one review brief (T002, section "Protected changes, exactly" below): the
board schema step for `Role.tools` and the one for `automations`; the IPC reshapes
(`ProposedTask.role_id`, `LaunchPreview.pattern` and `.tools`, a handoff proposal on `task_list`,
`RoleDraft.tools`) and two new commands (`automation_save`, `automation_list`); the arbiter's tool-set
check before Rules, which is also the Claude hook's denial, and Claude's `--disallowed-tools`.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the modal, the Specs view,
the Board card and Settings.

**Primary Dependencies**: none new.

**Storage**: board schema: `roles.tools` (one step) and the `automations` table (one step, shared with
spec 030, whichever lands first creates it with the `kind` column). Each takes the next free
`SCHEMA_VERSION` when it lands; spec 002's `routes` and spec 030 also want one, and a shipped step is
never edited. A handoff's Run `intent` keys are inside one JSON string, so the seal is unchanged.

**Testing**: unit tests on the pure functions; `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`
and `task_launch.rs` (real board file, real repository); a new `role_tools.rs` with the ACP fixture
peer over a real pipe; a new `board_automation.rs`; a new `handoff_launch.rs` once 028 lands;
`pnpm exec vitest run --maxWorkers=4` for the surfaces.

**Constraints**: no model is called and nothing is read from disk in `pattern`; a Thread never gains a
tool kind its Role lacks; a denial is `enforced_deny` only where the host's gate held, otherwise
`observed`; no board rule launches, answers a gate or merges; a handoff starts only on a press, with
the bundle bytes shown before consent equal to the bytes sent; nothing on the card says a port is
"in use".

**Scale/Scope**: one new module, edits to `work.rs`, `state.rs`, `tervin-work/src/store.rs` and
`model.rs`, `claude/mod.rs` and `claude/hooks.rs`, four surfaces, two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every tool subtraction names its source; enforcement is named per host and "observed" where none exists; "recorded" and "mentioned" for ports, never "in use"; an unreadable rule is quoted back. |
| II Real-thing testing | Pass | ACP fixture peer over a real pipe for a refused write; real worktrees and repository for the plan gate and the handoff; a real board file for the loop guard. |
| III Consent | Pass | A handoff's bundle is shown in full before the press; a `.tervin/` file naming a Role or tools is data until consented and can only subtract. |
| IV Gate integrity | Pass with required review | Arbiter tool-set check, hook denial, two schema steps, IPC reshapes and two commands: three briefs (T002) before every task they name. Claude's hook answers only `deny` or nothing (`hooks.rs:24-37`). |
| VII One list | Pass | `ToolKind` is one enum; each adapter holds its own name table beside its normaliser. |
| VIII Smallest change | Pass | The plan gate, ports, handoff bundle, `claim_task_launch` and `review_attribution` are reused as they are. |

## Spec claims checked against the tree

Verified by symbol at `baa2418`: `EventPayload::PlanProposed`; `ProposedTask { title, body }` with no
Role; `plan_gate_approve`, `PlanGateResult` and replay; `plan_approvals`; ports (`TASK_PORT_RANGE`,
`allocate_for_launch`, `allocate_task_launch_port`, `with_port` setting `PORT` and `TERVIN_PORT`, the
prompt naming the port); the card drawing the port only as the meta item `Port N`; the overlap badge
only in the absence list; `review_attribution` read by Review alone; `Role` with no `tools`;
`handoff_rules` and `subagent_policy` stored and read by nothing; `LaunchConfig.allowed_tools` and
`disallowed_tools` read only by the Claude adapter and filled by nothing; `claim_task_launch` refusing
a second launch; `TriggerAction::StartThread`; `SHELL_TOOLS` and the arbiter's `ActionKind` mapping in
`crates/tervin-app/src/state.rs` with no Role check; `Gate`'s five arms; board `SCHEMA_VERSION` 5.

### Already built

- **The plan gate** (filing, the plan's identity, replay) is built and tested, as the spec says.
- **Ports** are allocated, set in the environment, named in the prompt and drawn as card meta.
- **A handoff's packet and send** exist in part from spec 028: `thread_handoff`, `thread_handoff_send`
  with a `HandoffTarget` of `Launch` or `Thread`, and `EventPayload::HandoffReceived` on the receiving
  Thread.
- **Built on this branch, 2026-11-17**: `crates/tervin-work/src/coordinator.rs` (`ad3326a4`, T003 and
  T004), with `ToolKind` in `tervin-core`; the refusal of a launch under a supervised Spec while its
  Plan gate is open, in the preview and inside the claim's transaction (`9b06f82f`, T007 and T008).
- Not built: no `roleId` on a proposed row, no `Role.tools`, no pattern or tool line on the preview,
  no handoff proposal, no dispatch action, no `automations`, no overlap box. Nothing calls the
  coordinator yet.

### Where the spec is wrong or stale

1. **"No event names a handoff" is now false.** `handoff.received` exists (spec 028). `handoff.sent` does
   not: `HandoffSent` is only the reply struct of `thread_handoff_send`; 028 T033 adds the event and is
   open. US4's launch half waits on it.
2. **`CARRIED_BRIEFING 4000` is now `MAX_CARRIED_BRIEFING = 8_000`** in `agent-runtime/src/handoff.rs`.
3. **"Make a Task is an action in the Block header's existing row" contradicts the header's own rule.**
   `BlockHeader.tsx` holds no control and draws under `pointer-events: none` (R17); there is no row to
   add an action to. Owner question Q5, answered on 2026-11-17 (f): a palette row and the trigger
   notice's action.
4. **The approval note grew**: "Merge requires a separate approval. This launch does not merge; a
   configurable merge-approval policy is not built yet." The handoff modal reuses it as it is.
5. **`MoveActor` has no rule arm**; it is `Person | SpecApproval | Verdict | Agent | <unknown kind>`.
   US6 adds `Automation { rule_id }`, written as the existing `actor_kind` and `actor_name` columns, so
   no column changes.
6. **The dependencies are less built than the spec assumes**: 001, 002, 003, 005 and 013 have a spec
   only; 030 has 0 of 50 tasks done; 028 has its US1 and US3 open; 027's Reviewer sandbox (T036,
   T038) is blocked on the owner.
7. **Under spec 048**, the Specs surface is a view inside Board (048 T023, redrawn in T061), the dock is
   in the Terminal and opened from the palette, and Settings is one page; the design's "Unattended
   runs" panel (D:1444) is not in 048's seven sections, so the board rule row is composed in Advanced.

Found at `74c3a12a` on 2026-11-17 (spec.md is corrected in place, each marked *(2026-11-17)*):

8. **Claude's hook no longer answers `defer`.** It denies with exit 2 or says nothing with exit 0
   (`claude/hooks.rs:24-37, 724-740`), and from Claude Code 2.1.295 a failed hook is a denial
   (`"onFailure": "block"`, `:41-47, 115-124`).
9. **The hook needs no change for US3.** It asks the same `PermissionArbiter` as ACP, Codex's
   app-server and Muse (`hooks.rs:498`; `acp/mod.rs:1219`; `codex/app_server.rs:1117`;
   `muse/mod.rs:1106`), so the arbiter's tool-set check (T020) is the hook's denial. T017's hook
   test moves to T019, where the same claim is already named.
10. **`mcp__*` is not a name the normaliser classifies** (no arm; `claude --help` documents only
    `Bash`, `Edit`, `Read`). As a `--disallowed-tools` value it is unverified.
11. **The Ledger writes at two moments only** (`crates/tervin-app/src/ledger.rs:9-21`), so the spec's
    "`observed` with the same words" for a call the host never asks about has no slot without a
    third moment; that is review part C3.
12. **Nothing requests a Plan gate.** Only `Pr` rows are written (`store.rs:2065`); `request_gate`
    has no caller in `crates/tervin-app/src`. T008's refusal holds once something requests one; when
    that is was owner question Q6, answered on 2026-11-17 (a) and built by T046.
13. **A trigger's Thread already has a rate guard**, `TRIGGER_THREAD_COOLDOWN_MS` (`triggers.ts:681`);
    the spec said none existed.
14. **`ToolKind` is in `tervin-core`**, not in the coordinator: the Claude name table (T018) is in
    `agent-runtime`, which cannot see `tervin-work`. `CoordinationPlan` has no `steps` (no reader).
15. **`ui/src/surfaces/settings/settings.dom.test.tsx` does not exist**; Settings tests are per topic
    (`settings.roles.dom.test.tsx`). T033's test goes in a new per-topic file.
16. **Muse is built and not registered** (spec 003 T012 waits on 003 T002, a session on the owner's
    own Muse configuration).

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Proposed rows with a Role Select, "Approve task list" | Specs view inside Board (048 T061) | 4 |
| Pattern line, tool line, handoff prefill, plan-gate refusal reason | `LaunchModal` (048 T067) | 4 |
| "Handoff ready" line, port line, overlap and port warnings | Board card (048 T060) | 4 |
| Role tools as six switches; unreadable rule words | Settings, Advanced, Roles (048 T091; spec 005 T026) | 6 |
| Board rule rows with the loop guard | Settings, Advanced (048 T091) | 6 |

## Protected changes, exactly

Three decision surfaces, one brief each under `docs/superpowers/plans/`, run by the coordinating
session. Each part lists what changes and what does not; a task that touches a part is marked
`[BLOCKED: review owed, ...]` in tasks.md until its brief comes back GO. Findings and their
resolutions are recorded under the part they belong to, here.

### A. The board schema (`2026-11-17-012-review-brief-board-schema.txt`)

**A1. `roles.tools`** (T015, T016). Step N, the next free `SCHEMA_VERSION` when it lands (6 if
first; 002, 030, 031 and 032 also plan board steps), `Upgrade::Shaped`: repeat `CREATE TABLE IF NOT
EXISTS roles` at its schema-5 shape, then `add_column_if_missing(conn, "roles", "tools", "TEXT NOT
NULL DEFAULT '[\"read\",\"edit\",\"shell\",\"web\",\"mcp\",\"subagent\"]'")` (`store.rs:299-325`). The
batch's `roles` (`store.rs:930-960`) gains the same column. Every existing Role holds all six, so no
launch narrows on upgrade. `Role.tools: BTreeSet<ToolKind>` (`model.rs:344-389`), read from the JSON
array and written by `save_role`'s `ON CONFLICT(id) DO UPDATE` (`store.rs:2204-2247`); the words are
checked in Rust, with no CHECK, as `glyph` is. `subagent_policy` keeps its column and its text. Same
commit: CLAUDE.md's "is at schema N" (`docs-consistency.test.ts:1023`) and ARCHITECTURE.md's board
paragraph. Unchanged: every other table, every other column, `INSERT OR REPLACE` still unused.

**A2. `automations`** (T031, T032; shared with 030). The batch gains `automations (id, project_root,
kind, when_status, action, enabled, sub, tripped_at, tripped_count, created_at, updated_at)` and an
index on `project_root`; `SCHEMA_VERSION` becomes M with no `Upgrade` entry. `kind` is `board` here;
030 adds its kinds and columns in its own step. `action` is JSON, one of move, set Role, notify,
propose handoff. A rule's move is a transition with `actor_kind` `automation` and `actor_name` the
rule's id (`MoveActor::Automation`), through the unchanged transition table; no `task_transitions`
column changes. Open in the brief: where the loop guard's count lives when two windows share the
file.

### B. The IPC command surface (`2026-11-17-012-review-brief-ipc.txt`)

Every reshaped command lands with its `api.ts` caller in the same commit; for a reshape of an
existing command the `api.ts` type is that caller, so none waits on a 048 surface to commit.

- **B1** (T005, T006). `ProposedTask.role_id: Option<String>` (`work.rs:752-756`; `api.ts:5178`);
  `approve_plan_gate` (`work.rs:3262-3320`) refuses the whole filing when a row names a Role not in
  the project, and passes the rest into `NewCard.role_id`, which `Store::file` already writes
  (`store.rs:1534`). The digest stays titles and bodies (`store.rs:2811`), so a replay keeps the
  first Roles.
- **B2** (T011, T012). `LaunchPreview.pattern: { kind, sentence, warnings }` (`work.rs:3837-3866`;
  `api.ts:5536`) from `coordinator::pattern`, fed by `preview_launch`'s existing reads plus one
  `plan_approvals` read and one count of Tasks sharing `plan_id`. Until T026 and T028 exist, a
  maker-checker or handoff sentence ends "This build does not yet propose or launch a handoff."
- **B3** (T021). `LaunchPreview.tools: { kinds, removed: [{ kind, source }], enforcement }` from
  `coordinator::thread_tools` and the enabled deny rules judged to cover a whole kind; one
  enforcement sentence per runtime, read from its declared capabilities.
- **B4** (T025, T026). `TaskCard.handoff: { toRole, because, blockId } | null` (`work.rs:554-558`;
  `api.ts:5114`), computed in `task_list` from the Task's Thread, its Role's first readable rule,
  and the newest Block with `TestSummary.failed == 0`, `test.completed` or `thread.completed`.
  `task_list` then reads the workspace database as well as the board.
- **B5** (T016's IPC half, T032). `RoleDraft.tools` and `RoleView.tools` (`work.rs:709-741`,
  `:1287`; `api.ts:5039`); new `automation_save` and `automation_list`, registered in `lib.rs` with
  `api.ts` callers; `automation_save` refuses a move to `in_progress`; the evaluator is
  `crates/tervin-app/src/automation.rs`, named in ARCHITECTURE.md, and a source scan fails if it
  names `task_launch`, `gate_answer`, `task_verdict` or `attempt_launch`.

Unchanged: every other command's name, arguments and reply; `task_move` still takes no actor.

### C. Approvals and audit (`2026-11-17-012-review-brief-approvals.txt`)

- **C1** (T019, T020). In `TervinArbiter::decide` (`state.rs:2602-`), before `rules.evaluate*`: map
  the request to a `ToolKind` (Claude names, `mcp__` prefix, `SHELL_TOOLS` at `state.rs:2368`, Muse's
  subject, an ACP tool call's `kind`); if the Thread's recorded set lacks it, write the audit pair
  with "outside the Reviewer role's tools: edit", `record_refusal` with `Gate::EnforcedDeny`
  (`ledger.rs:267`), and answer `Deny` without consulting Rules. The set is snapshotted at launch on
  spec 005's `ThreadRole` (005 T008), extended with `tools`. A Thread with no recorded set is not
  checked. The hook needs no change (finding 9 above).
- **C2** (T017, T018). `task_launch` fills `LaunchConfig.disallowed_tools` with the Claude names of
  every kind outside the set, after the profile's own arguments (`claude/mod.rs:447-449, 488-495`).
- **C3** (T019's second test). A call the host never asks about: default is no third Ledger moment;
  an audit row "observed: outside ..." that a Block of the call reads back as `Gate::Observed`
  through `gate_of` (`ledger.rs:161-175`), and a `diagnostic.detected` on the Thread for a call that
  makes no Block.

Unchanged: `PolicyRule` (no scope added), `evaluate`, the hook's two answers, the seal, `Gate`'s
five arms.

Not in any brief: T028's claim transfer (the receiver takes `tasks.thread_id`, `branch` and
`worktree` in the claim's transaction). It waits on 028's `handoff.sent`, whose shape decides the
Run's `intent`, and gets its own brief when 028 T033 lands.

## Open questions

None open. Each was answered by the owner on 2026-11-17, "Accept all six", taking this plan's
default (section "Round 1 of the three reviews", answers (a) to (f)):

- **Q1 (Decision 1)** May an automation rule launch a proposed handoff unattended? **No** (b). T037.
- **Q2 (Decision 3)** Tools on the Role, checked before Rules, or a per-Role Rules policy (spec 006's
  shape)? **On the Role, before Rules** (c). T038.
- **Q3 (Decision 4)** May a handoff stop a live maker? **No**; the press is refused until the
  maker's Thread ends (d). T039.
- **Q4 (Decision 2)** The pattern and tool lines, "Handoff ready" and the board rule row: **composed
  in the existing style**, listed in 048's `seen.md` (e). T040.
- **Q5 (new)** Where "Make a Task" lives, since the Block header holds no control: **a palette row
  acting on the focused pane's last finished Block, and the action on a trigger's notice** (f).
  T041.
- **Q6 (new)** When is a Plan gate requested? **When a Thread launched for a Task under a supervised
  Spec with no filed plan emits `plan.proposed`**, the host requests one Plan gate for that Spec if
  none is open; `plan_gate_approve` already answers it (`store.rs:1566-1581`). The Planner's own
  Task is not held by the gate it opened, and a later plan reopens the gate over Tasks already filed
  (a). T045, built by T046.

## Project Structure

### Documentation (this feature)

```text
specs/012-coordinator/
├── spec.md
├── plan.md          # this file
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-work/src/coordinator.rs   # built (ad3326a4): pattern, rule parser, intersection
crates/tervin-core/src/work.rs          # built (ad3326a4): ToolKind
crates/tervin-work/src/{lib,model,store}.rs   # Role.tools, MoveActor::Automation, automations
crates/tervin-app/src/work.rs           # ProposedTask.role_id, plan-gate refusal, LaunchPreview.pattern/tools, handoff proposal
crates/tervin-app/src/state.rs          # arbiter: tool-set check before Rules
crates/tervin-app/src/automation.rs     # NEW: board rule evaluator and guard (no launch path)
crates/agent-runtime/src/claude/{mod,hooks}.rs   # --disallowed-tools; hook denies excluded kinds
crates/tervin-app/tests/{board_tasks_and_the_plan_gate,task_launch,role_tools,board_automation,handoff_launch}.rs
ui/src/surfaces/{specs,board,settings}/, ui/src/components/LaunchModal.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Most of the 45 tasks wait on another spec, a review or the owner (tasks.md, 2026-11-17) | The spec composes 001, 002, 003, 005, 013, 027, 028 and 030 | Building their pieces here would be a second copy of each, which `CLAUDE.md`'s one-list rule forbids |
