# Implementation Plan: Coordinator and dispatch

**Branch**: `012-coordinator` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/012-coordinator/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`).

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

Protected, each covered by one `review-gate.md` (T002): the board schema step for `Role.tools` and the
one for `automations`; the IPC reshapes (`ProposedTask.role_id`, `LaunchPreview.pattern` and `.tools`,
a handoff proposal on `task_list`) and two new commands (`automation_save`, `automation_list`); the
arbiter's tool-set check before Rules and the Claude hook's denial of a Role's excluded kinds.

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
| IV Gate integrity | Pass with required review | Arbiter tool-set check, hook denial, two schema steps, IPC reshapes and two commands: T002 before every `[REVIEW]` task. Claude's hook still answers only `deny` or `defer`. |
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
- None of US1 to US7's own work is built: no `coordinator.rs`, no `roleId` on a proposed row, no launch
  refusal under an open Plan gate, no `Role.tools`, no handoff proposal, no dispatch action, no
  `automations`, no overlap box.

### Where the spec is wrong or stale

1. **"No event names a handoff" is now false.** `handoff.received` exists (spec 028). `handoff.sent` does
   not: `HandoffSent` is only the reply struct of `thread_handoff_send`; 028 T033 adds the event and is
   open. US4's launch half waits on it.
2. **`CARRIED_BRIEFING 4000` is now `MAX_CARRIED_BRIEFING = 8_000`** in `agent-runtime/src/handoff.rs`.
3. **"Make a Task is an action in the Block header's existing row" contradicts the header's own rule.**
   `BlockHeader.tsx` holds no control and draws under `pointer-events: none` (R17); there is no row to
   add an action to. Owner question Q5.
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

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Proposed rows with a Role Select, "Approve task list" | Specs view inside Board (048 T061) | 4 |
| Pattern line, tool line, handoff prefill, plan-gate refusal reason | `LaunchModal` (048 T067) | 4 |
| "Handoff ready" line, port line, overlap and port warnings | Board card (048 T060) | 4 |
| Role tools as six switches; unreadable rule words | Settings, Advanced, Roles (048 T091; spec 005 T026) | 6 |
| Board rule rows with the loop guard | Settings, Advanced (048 T091) | 6 |

## Open questions

Spec decisions, each with this plan's default:

- **Q1 (Decision 1)** May an automation rule launch a proposed handoff unattended? Default: no. T037.
- **Q2 (Decision 3)** Tools on the Role, checked before Rules, or a per-Role Rules policy (spec 006's
  shape)? Default: on the Role. T038.
- **Q3 (Decision 4)** May a handoff stop a live maker? Default: no; the press is refused until the
  maker's Thread ends. T039.
- **Q4 (Decision 2)** The pattern and tool lines, "Handoff ready" and the board rule row are composed,
  not drawn. Default: composed, listed in 048's `seen.md`. T040.
- **Q5 (new)** Where "Make a Task" lives, since the Block header holds no control. Default: a palette
  row acting on the focused pane's last finished Block, and the action on a trigger's notice. T041.

## Project Structure

### Documentation (this feature)

```text
specs/012-coordinator/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-work/src/coordinator.rs   # NEW: pattern, rule parser, ToolKind, intersection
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
| Six of 44 tasks blocked on other specs | The spec composes 001, 002, 003, 005, 013, 027, 028 and 030 | Building their pieces here would be a second copy of each, which `CLAUDE.md`'s one-list rule forbids |
