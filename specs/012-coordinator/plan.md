# Implementation Plan: Coordinator and dispatch

**Branch**: `012-coordinator` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/012-coordinator/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`), and again at `9b06f82f` on `wave-4-012-coordinator` (cut from `v3-p4-models` at `74c3a12a`, waves 0, 1 and 3) on 2026-11-17.

## US3 re-planned (2026-12-17)

D17 to D19 and the tool line are re-planned in [replan-us3.md](replan-us3.md), reviewed once
(`reviews/replan-us3-review.md`) and built; it supersedes this plan for US3 (T017 to T022) where
they differ, D1's "no flag" included. Every "not enforced yet" below describes the tree before it.

## Round 3 and the cap (2026-11-17)

Round 3 ran on 2026-11-17 against `efa1f067` and is on record in
`specs/012-coordinator/reviews/<surface>-review-round3.md` (`888dd24d`). Board schema part A:
GO, no new findings. IPC B1: GO. Approvals C1, C2 and C3, and IPC B3 and B4: NO-GO, and the
reviewer says to defer each whole, carrying its open P2, with its P3s going to tasks.md rather
than to a fourth round.

**The coordinating session's decision, recorded as its own** (rule 2, the three-round cap).
What is GO is built in this pass: part A as T015 and T016, with IPC B5's `RoleDraft.tools` (GO
in round 2) and its Settings control; B1 as T005 and T006. Each part still NO-GO is deferred
whole out of 012, as D17 to D21 under "Deferred", with its open finding as its reason. Nothing
deferred is built. A re-plan starts from its part's round 3 text, which is kept below as the
reviewer read it, and from the P3s tasks.md carries under "Re-plan notes from round 3".

| Part | Round 3 | Deferred as | The open finding it carries |
|---|---|---|---|
| C1, the Role tool-set check in the arbiter, with sealed refusal recording | NO-GO | D17 | P2: "delivered" can be true before the hook client consumes the answer |
| C2, Claude's enforcement line | NO-GO | D18 | its enforced-recording promise rests on D17's P2 |
| C3, recording | NO-GO | D19 | its recording guarantee rests on D17's P2 |
| B3, the tool line on the launch preview | NO-GO | D20 | P2: Codex with `shell` still promises a person an answer |
| B4, the handoff proposal on the Task listing | NO-GO | D21 | P2: the query cannot observe unfinished Blocks |

**The consequence, said plainly.** With C1 deferred, a Role's tool set is stored and shown, and
nothing enforces it at the arbiter yet: `TervinArbiter::decide` asks Tervin Rules alone, as it
did before 012, so a Thread launched under a Role without `edit` can edit wherever Rules and
its host let it. Every surface that shows a Role's tools says they are not enforced yet, and
none implies a gate (CLAUDE.md: never present an observation as a gate). Exactly these
strings, built with part A in T016, in `ui/src/surfaces/settings/useSettings.ts` beside the
Role form's other sentences:

1. Settings, Advanced, Roles, the editor's Tools group, beneath the switches
   (`role-tools-note`): "Not enforced yet. Tervin keeps these with the Role and does not check
   an agent's calls against them in this build, so a Role without edit can still edit wherever
   Tervin Rules and the agent's own settings allow it."
2. The `read` switch, held on, its reason beside it, which claims no hold for the other
   kinds: "Always on. ACP agents and Codex read files without asking Tervin, so turning read
   off could not be held even once a Role's tools are enforced."
3. The Subagent policy note (`role-subagent-note`), replacing "Kept with the handoff rules, and
   read by the same phase.": "Kept as you wrote it and read by nothing. The subagent switch
   under Tools is what decides whether this Role's Thread may start one once Tervin enforces a
   Role's tools, which it does not yet."

Not surfaces, and worded the same way so a reader of the code is not told otherwise: the doc
comments on `Role.tools` (`crates/tervin-work/src/model.rs`), `RoleDraft.tools`
(`crates/tervin-app/src/work.rs`) and `Role.tools` and `RoleDraft.tools` (`ui/src/lib/api.ts`),
and ARCHITECTURE.md's board paragraph.

Planned for the surfaces built later, so none is drawn without it. T012's pattern sentence is
the one other reader of a Role's tools (maker-checker when the target holds no `edit`): its
maker-checker and handoff sentences gain "A Role's tools are not enforced yet." before the
existing "This build does not yet propose or launch a handoff.". A re-planned tool line (D20)
opens with "Not enforced yet" for as long as D17 stands. No other surface draws a Role's
tools: the Roles list rows, the launch picker and the Board card do not.

## Round 2 of the three reviews, and what round 3 asks (2026-11-17)

Round 2 ran on 2026-11-17 against `5aee66c7` and is on record in
`specs/012-coordinator/reviews/<surface>-review-round2.md` (`e4d4a37c`). Board schema part B was
GO and is built (T031, T032, `406345ef`, after `origin/v3-p4-models` was merged at `67a3e7d6`),
with round 2's P3 in it: each status writer returns the Task as its cascade left it. What stood
after round 2: board schema part A's P2, an already-open older window past the vocabulary
boundary; approvals' two P2s, a TypeScript reader that calls a Role refusal a Rules refusal, and a
Claude hook whose answer can be lost after the arbiter received the request; IPC B1.2, a replay
notice with no carrier, and B3.2, a capability note promising a person an answer the arbiter
removes. IPC B4 was NO-GO too, with a P2 inside B4.4: an errored test run does not withdraw an
older pass.

**Round 3 is the last** (rule 2). Each surface has a round 3 brief,
`docs/superpowers/plans/2026-11-17-012-review-brief-<surface>-round3.txt`, which asks CLOSED or OPEN
for every round 2 finding and GO or NO-GO per part. A part still NO-GO after round 3 is deferred
whole, a P2 still open after it is deferred out of 012 with its finding, and a P3 goes to
tasks.md. Board schema part B is not reviewed again.

**The coordinating session's decisions for round 3, recorded as its own**, numbered on from the
rules below and read with rule 1 (converge by narrowing):

8. *Board schema part A, an older window.* The stamp is checked in the same transaction as each
   Role read and write, so a handle opened before a later build migrated the file refuses rather
   than reading or writing past the vocabulary boundary, tested with two real connections (part
   A1, item 4).
9. *Approvals, the TypeScript reader.* The Specs view reads the Role refusal's own source; the
   plan names that reader and every other, so none maps a Role refusal to Rules (part C1, item 5).
10. *Approvals, a lost answer.* An answer to a request the arbiter received that cannot be
    delivered (the hook timed out, or the host's version fails open) is recorded as undelivered,
    never as enforced, and the preview's recording claim says only what is recorded (parts C1,
    C2 and B3).
11. *IPC B3.2.* Every runtime's note on the tool line says only what that adapter does under a
    Role; where a note promises an answer opportunity the arbiter removes, the line says so
    instead of quoting it (part B3).
12. *IPC B1.2.* The replay notice needs a carrier. If the unchanged contract has none, the notice
    is dropped and "Deferred" says a replay says nothing, rather than a field being added. It has
    one (part B1, item 2).

B4's P2 was not among these. It is met under rules 1 and 6, by narrowing the evidence to what can
see the failure (part B4, item 2), and B4's P3s with it where the narrowing settles them.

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
for a Role's handoff rule lines and `pattern(input) -> CoordinationPlan` choosing among `single`,
`plan`, `maker_checker` and `handoff`. *After review round 1*, `fan_out` is deferred (D11) and no
Rules deny rule is read as removing a kind from a Role's set (D12). The launch preview carries the
pattern sentence and the tool line; the modal draws them and chooses nothing. Around it: a proposed
plan row carries a Role into `plan_gate_approve`, and a Task under a supervised Spec cannot launch
while its Plan gate is open (US1); a Role gains `tools`, stored and shown and said to be not
enforced yet, because the arbiter's check (C1) was deferred at the cap (D17) (US3); a handoff
proposal and launch, the proposal deferred at the cap (D21) (US4); board rules that move a card
when it moves into a status, with a loop guard (US6); and the card draws ports and file overlap from
recorded facts (US7).

Much of this depends on specs that are not built: 028's `handoff.sent` event, 001's New task sheet,
013's merge queue, 005's Thread role record, 002's route line, 027's Reviewer sandbox, 003's Muse. This plan builds what stands alone, orders the rest behind its
dependency, and marks each blocked task with the spec it waits on.

Protected, each covered by one review brief (T002, section "Protected changes, exactly" below): the
board schema step for `Role.tools` and the one for `board_rules`; the IPC reshapes
(`ProposedTask.role_id`, `LaunchPreview.pattern` and `.tools`, a handoff proposal on `task_list`,
`RoleDraft.tools`) and two new commands (`board_rule_save`, `board_rule_list`); the arbiter's tool-set
check before Rules, which is also the Claude hook's denial. *(After review round 1)* Claude's
`--disallowed-tools` is not passed (D1).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the modal, the Specs view,
the Board card and Settings.

**Primary Dependencies**: none new.

**Storage**: board schema: `roles.tools` (one step) and the `board_rules` table (one step, 012's own;
*after review round 1* no longer shared with spec 030's `automations`, D7). Each takes the next free
`SCHEMA_VERSION` when it lands; spec 002's `routes` and spec 030 also want one, and a shipped step is
never edited. A handoff's Run `intent` keys are inside one JSON string, so the seal is unchanged.

**Testing**: unit tests on the pure functions; `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`
and `task_launch.rs` (real board file, real repository); a new `role_tools.rs` with the ACP fixture
peer over a real pipe; board rule tests in `crates/tervin-work` on a real board file and a new
`board_rules.rs` for the commands; a new `handoff_launch.rs` once 028 lands; `pnpm exec vitest run
--maxWorkers=4` for the surfaces.

**Constraints**: no model is called and nothing is read from disk in `pattern`; *(round 3, at the
cap)* nothing checks a call against a Role's tools in 012 (D17 to D19), and every surface that
shows them says they are not enforced yet ("Round 3 and the cap"); no
board rule launches, answers a gate, merges or does anything but move a card (D9); a handoff starts
only on a press, with the bundle bytes shown before consent equal to the bytes sent; nothing on the card says a port is
"in use".

**Scale/Scope**: one module built (`coordinator.rs`) and one new (`board_rules.rs`), edits to `work.rs`, `state.rs`, `tervin-work/src/store.rs` and
`model.rs`, `claude/normalize.rs` and `claude/hooks.rs`, the ACP adapter's permission parser and
wording, `agent-runtime/src/handoff.rs` and `tervin-core/src/events.rs` (one optional field), four
surfaces, two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | *(Round 3, at the cap)* A Role's tools are stored and shown, and every surface showing them says they are not enforced yet, because the check that would hold them is deferred (D17); "recorded" and "mentioned" for ports, never "in use"; an unreadable rule is quoted back. |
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
  Plan gate is open, in the preview and inside the claim's transaction (`9b06f82f`, T007 and T008);
  board rules' table, cascade and guard in `tervin-work` (`406345ef`, T031 and T032); *(after
  round 3)* `roles.tools` with the stamp read in every Role read and write (`f6337fb6`, T015),
  `RoleDraft.tools` and the Roles editor's switches, said to be not enforced yet (`78c5f958`,
  T016), and a Role on a proposed row, checked inside the filing (T005, T006).
- Not built: no Role check at the arbiter (D17), no pattern or tool line on the preview,
  no handoff proposal, no dispatch action, no board rule commands or Settings rows (T033), no
  overlap box. Nothing calls the coordinator yet, and nothing outside `tervin-work`'s tests saves a
  board rule.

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
   test moves to T019, where the same claim is already named. *(After review round 1)* Its
   wording changes for a Role refusal (C1.3): "Denied by Tervin Rules" would name the wrong gate.
10. **`mcp__*` is not a name the normaliser classifies** (no arm; `claude --help` documents only
    `Bash`, `Edit`, `Read`). As a `--disallowed-tools` value it is unverified. *(After review round
    1)* No `--disallowed-tools` is passed (C2, D1); C1 maps the `mcp__` prefix to `mcp`.
11. **The Ledger writes at two moments only** (`crates/tervin-app/src/ledger.rs:9-21`), so the spec's
    "`observed` with the same words" for a call the host never asks about has no slot without a
    third moment; that was review part C3, and it is deferred (D2).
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
| Role tools as switches, `read` always held; unreadable rule words | Settings, Advanced, Roles (048 T091; spec 005 T026) | 6 |
| Board rule rows with the loop guard | Settings, Advanced (048 T091) | 6 |

## Protected changes, exactly

Three decision surfaces, one brief each under `docs/superpowers/plans/`, run by the coordinating
session. Each part lists what changes and what does not; a task that touches a part is marked
`[BLOCKED: review owed, ...]` in tasks.md, naming its brief and round, until that brief comes back
GO. Round 1's findings and their resolutions are recorded under the part they belong to, here, and
each part below is the design as amended for round 2 and, where round 2 left a finding open, for
round 3, each round 3 change marked where it is made.

### A. The board schema (round 2: `2026-11-17-012-review-brief-board-schema-round2.txt`; round 3, part A only: `2026-11-17-012-review-brief-board-schema-round3.txt`)

Round 1 (`2026-11-17-012-review-brief-board-schema.txt`; `reviews/board-schema-review-round1.md`)
said NO-GO on A and B. Its findings, labelled as the round 2 brief asks about them: A.1 (P2) two
stored facts speak about subagents; A.2 (P2) a set of enums cannot keep a word a later build wrote;
B.1 (P2) a count in one process cannot hold a limit two windows share; B.2 (P2) the loop fixture is
an illegal move, and a rule's move must fire rules inside the initiating transaction; B.3 (P2) the
shared table's required columns conflict with 030's planned `NOT NULL` column; B.4 (P3) `kind`
needs an execution boundary. Round 1 accepted, and this plan keeps: JSON array text, the all-six
default, the step's shape and its same-commit documents (A); `MoveActor::Automation` read by an
older build as `Unknown`, with no surface drawing it as a person's (B).

**A1. `roles.tools`** (T015, T016). Kept from round 1: step N, the next free `SCHEMA_VERSION` when
it lands (6 if first; 002, 030, 031 and 032 also plan board steps), `Upgrade::Shaped`: repeat
`CREATE TABLE IF NOT EXISTS roles` at its schema-5 shape, then `add_column_if_missing(conn, "roles",
"tools", "TEXT NOT NULL DEFAULT '[\"read\",\"edit\",\"shell\",\"web\",\"mcp\",\"subagent\"]'")`
(`store.rs:299-325`). The batch's `roles` (`store.rs:930-960`) gains the same column. Every existing
Role holds all six, so no launch narrows on upgrade. `Role.tools: BTreeSet<ToolKind>`
(`model.rs:344-389`), read from the JSON array and written by `save_role`'s `ON CONFLICT(id) DO
UPDATE` (`store.rs:2204-2247`); the words are checked in Rust, with no CHECK, as `glyph` is. Same
commit: CLAUDE.md's "is at schema N" (`docs-consistency.test.ts:1023`) and ARCHITECTURE.md's board
paragraph. Unchanged: every other table, every other column, `INSERT OR REPLACE` still unused.
Amended:

1. *`tools` is the one authority on subagents* (A.1). The `subagent` member decides whether a
   Thread may start one. `subagent_policy` keeps its column and its text verbatim, round-trips
   through `RoleDraft`, and is read by nothing but the editor, as today (`model.rs:375-386`). A row
   `tools = ["read","shell"]` with policy "allowed" refuses subagents; a row with all six and
   policy "none" permits them, as it does today, when "none" is inert, so no launch narrows on
   upgrade. The editor's note under the field (`ui/src/surfaces/settings/roles.tsx:467-469`, "read
   by the same phase") is corrected in T016's commit: the text is kept and not enforced, and a
   Role's tools decide. Spec US3.2 and US3.3 are rewritten, and T022's two policy words are gone.
   *(Round 2's note, kept as it is)* "Verbatim" is the host's half: it stores and returns exactly
   the text it is sent. The editor trims surrounding whitespace before it sends
   (`ui/src/surfaces/settings/useSettings.ts:419`), as it does today, and T016 leaves that alone;
   T015's test drives the host.
2. *A new tool word is a board schema step* (A.2). The six words are step N's vocabulary. A build
   that adds a word takes the next free step, so an older build meets the word only in a file
   stamped above its own, and refuses that whole file before reading a Role
   (`refuse_a_future_schema`, `store.rs:606-`). A word outside the six in a file this build may open
   was therefore written by no build, and is reported as `role_from_row` reports a glyph it cannot
   read (`unwire`, `store.rs:3246-3255`): never dropped, which would narrow a set silently, and
   never read as another kind, which would widen it. A unit test pins `ToolKind`'s wire words to the
   list the step's comment names, and says on failure that a new word takes a board step. Keeping
   unknown words opaque across builds is deferred (D5). *(Round 3)* "Refuses that whole file" held
   only for a handle opened after the later build migrated; item 4 extends it to a handle already
   open.
3. *Every Role holds `read`.* `role_save` refuses a set without it (IPC B5). Two hosts read without
   asking Tervin (ACP's `fs/read_text_file`, `acp/mod.rs:2002`, never reaches the arbiter; Codex's
   app-server asks only about commands, `codex/app_server.rs:1120`), and under D2 a call a host does
   not ask about is not checked, so a Role without `read` would claim what two hosts cannot hold
   (D6). The upgrade's default holds `read`, so no existing Role is refused at its next save.
4. *The stamp is read in the transaction of every Role read and write* (round 2's A.2; round 3
   decision 8). A window opens the board once and keeps its handle (`tervin_work::Store::open`,
   `crates/tervin-app/src/state.rs:1166`), and the stamp is checked at that open alone
   (`store.rs:568-579`). So W1, a build at step N, can hold an open handle while W2, a later
   build, takes the next step, migrates the file and saves a Role whose `tools` hold a word W1
   cannot read; W1's next listing then decodes that row and fails as item 2's stray word does,
   and W1's next save of that Role writes its own set over W2's. Round 2's sequence, and it needs
   no hand edit. The answer is to make the open-time check a per-transaction one where the
   vocabulary is read: every statement on `roles` (`save_role`, `role`, `roles` and
   `delete_role`, `store.rs:2182-2330`, and B1's Role check inside `Store::file`, `:1420`) runs
   in a transaction whose first statement reads `PRAGMA user_version` and, above this build's
   `SCHEMA_VERSION`, returns `WorkError::FutureSchema` with `refuse_a_future_schema`'s sentence
   (`:609-639`) before a row is decoded or written. A read takes a deferred transaction: in WAL
   mode its first read fixes one snapshot, and the stamp is in the header page that snapshot
   holds, so the stamp and the rows come from one commit. A write takes an immediate one, so the
   stamp is read under the write lock and no migration can commit between the check and the
   write. `migrate` writes the step and the stamp in one immediate transaction (`:692-1032`), so
   a handle sees the old stamp with the old rows or the new stamp and refuses; there is no third
   state. W1's listing then ends with "This board database was written by a newer version of
   Tervin…" and decodes nothing, and W1's save and delete are refused the same way, writing
   nothing. What it does not cover, said rather than implied: a build shipped before the tools
   step has no such check and cannot be given one. It reads no `tools`; its `save_role` upsert
   names no `tools`, so it leaves the column as it found it; and a Role it inserts takes the
   step's default, all six, which is that build's own meaning of a Role. The board-rule cascade
   reads the stamp the same way, first in the change's transaction, because it too reads rows by
   this build's meaning of them (part A2, item 4). Every other table keeps the open-time check
   alone, as it does today; extending the check to every write is not 012's to decide.

*(Round 3, at the cap; built, T015 and T016)* **N keeps the development stamp until it lands**, as
A2's table does: the step number is fixed when the first of specs 012, 030 and 031 lands, 031
merged without a schema step, and the base (`d46bfe69`) is still at 5, so this step becomes 6
when it lands unless another takes 6 first. Until then the column is in the batch with no
`UPGRADES` entry, and a file an earlier build stamped 5 has none: `role_from_row` reads such a
Role as holding all six, the column's default, and `save_role` adds the column with that
default inside its own immediate transaction, after the stamp read, before it writes (each a
`shortcut:` to remove when the step is numbered). An older build at 5 meets the column as
item 4 says a pre-tools build does: it names no `tools`, so it leaves the column as it found
it, and a Role it inserts takes the six. The landing commit adds the `Upgrade::Shaped` step
above, whose `add_column_if_missing` finds the column already there on such a file. Nothing
reads the set to decide anything (D17), and every surface that shows it says it is not enforced
yet ("Round 3 and the cap").

Tests first (T015), against a real file stamped 5:
`a_board_file_before_the_tools_step_upgrades_and_every_role_keeps_all_six_kinds`,
`a_role_saved_with_three_kinds_reads_back_with_those_three`,
`a_tool_word_outside_the_six_is_reported_and_never_dropped_or_read_as_another_kind`,
`the_tool_words_are_the_vocabulary_of_the_tools_step`,
`subagent_policy_is_kept_verbatim_through_the_step_and_a_save`; *(round 3)* with two real
connections to one real file, a `Store` opened at this build's stamp and a second connection
standing in for the later build, which raises the stamp past this build's and writes a Role row
whose `tools` hold `"browser"`:
`an_open_handle_refuses_role_reads_and_writes_once_a_later_build_has_stamped_the_file` (`role`,
`roles`, `save_role` and `delete_role` each answer `FutureSchema` and the row is as the later
build left it) and `a_role_save_waits_for_a_migration_holding_the_lock_and_then_refuses` (the
second connection holds the write lock across the stamp change, the save waits, then refuses and
writes nothing).

**A2. Board rules** (T031, T032; the commands are IPC B5). Amended, and renamed from `automations`
because the table is no longer shared:

1. *Their own table* (B.3, B.4). In the batch: `CREATE TABLE IF NOT EXISTS board_rules (id TEXT
   PRIMARY KEY, project_root TEXT NOT NULL, when_status TEXT NOT NULL, move_to TEXT NOT NULL, enabled
   INTEGER NOT NULL, tripped_at TEXT, sub TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
   updated_at TEXT NOT NULL)` and an index on `project_root`. `SCHEMA_VERSION` becomes M with no
   `Upgrade` entry: the batch creates a new table whole, and a file stamped below M reaches the
   batch. *(Built, T032)* **M is fixed when the first of specs 012, 030 and 031 lands**, as 031's
   `data-model.md` sets out for its own tables. Until then this branch keeps the development
   stamp, 5: a fresh file runs the batch and gets the table stamped 5, and a file an earlier
   build stamped 5 returns before the batch and has no `board_rules`, which the store reads as a
   board with no rules (`holds_board_rules`, a `shortcut:` to remove when M is fixed;
   `a_board_file_stamped_before_board_rules_still_moves_its_cards`). The landing commit raises
   the stamp to the number free then, with CLAUDE.md's "is at schema N" in the same commit; a
   shaped repair is needed only if a kept file was given an earlier shape of this table by a
   development build. No `kind` column, and no row of another kind: 030's routines, which launch, are not in
   this table, so no runner has a kind to filter and nothing that launches reads it. `automations`
   is 030's alone and its shape is 030's to argue. 030's `plan.md:155` and `spec.md:142` call it
   "012's `automations`" and say 030 waits on 012, which no longer holds; the 030 session is told,
   and this pass edits no 030 document. Status words are checked in Rust, as `glyph` is, with no
   CHECK. Sharing one table with 030 is withdrawn (D7).
2. *One action, a move* (narrowed; D9). `move_to` is one of `backlog`, `ready`, `ready_for_agent`,
   `blocked`. Never `in_progress`, which a launch enters; never `in_review`, whose entry opens a
   verdict gate (`store.rs:2061-2075`); never `done` or `cancelled`, which end a Task by a verdict
   or a person. `when_status` is any status but `in_progress` and `in_review`, and the pair must be
   a move the transition table allows (`can_transition`, `status.rs:233`). Notify, set Role and
   propose handoff are deferred (D9), so a rule has no effect outside the board file.
3. *Which changes fire a rule* (with IPC B5). Every status change the board store writes, except a
   launch's and a creation: `move_task` (a person's drag, `work.rs:2865`; a Spec approval's
   promotion, `work.rs:2538-2552`), a verdict (`decide_verdict`, `store.rs:2482-2499`) and a
   retained Send back (`recover_ended_return`, `store.rs:2551-2568`). A launch's move into
   `in_progress` (`finish_task_launch`, `store.rs:1877-1889`) fires nothing, and no rule may name
   `in_progress`, so no rule waits on it (D10). A creation (`insert_transition` with no `from`,
   `store.rs:2860`) is not a move into a status, and a rule reads "when a Task moves into". A move
   to the status a Task is already in writes nothing and fires nothing (`store.rs:2038-2040`).
4. *The cascade runs inside the initiating transaction* (B.2). Each of those store functions, after
   writing its transition and before its commit, drains a queue of `(task, status it moved into)`,
   oldest first. For an item, the project's enabled rules whose `when_status` is that status act in
   `created_at`, then `id`, order. A rule's move goes through one transaction-scoped helper that
   `move_task` also uses, with its refusals (archived; a pending verdict, `store.rs:2719-2741`;
   `can_transition`; same status), is recorded with `MoveActor::Automation { rule_id }`, and pushes
   its own item. Once an item's Task has left that status, the item's remaining rules do not act,
   because their condition no longer holds. A refused move is not made and counts nothing. The
   public `move_task` is never re-entered (it takes the connection lock, `store.rs:2024-2025`).
   *(Round 2's P3, built)* Each of the three returns the Task as the cascade left it, read in
   the transaction after draining, not the initiating target; `decide_verdict` drains before
   `before_commit`, so every SQL write still precedes the external step. *(Round 3 decision 8,
   applied here too)* The cascade's first statement reads the stamp and refuses the change with
   `FutureSchema` when a later build has migrated the file under an open handle, before a rule
   row is read by this build's meaning of it; a verdict is refused before its external step
   (`an_open_handle_refuses_a_move_once_a_later_build_has_stamped_the_file`). A tightening only:
   on a file at this build's stamp nothing changes.
5. *The guard bounds one cascade* (B.1, narrowed under rule 5; D8). `RULE_MOVES_PER_CHANGE = 10`,
   D:1449's number. Within one initiating change's cascade, a rule's eleventh attempted move is not
   made, and in the same transaction the rule is written `enabled = 0`, `tripped_at` and `sub`
   "Turned itself off at 10:42: it moved AUTH-107 10 times after one change, and its 11th move was
   not made." The count is per rule per cascade, held in the transaction's own memory. That is
   enough because a cascade runs inside one immediate transaction in one process: a second window's
   change is a second cascade with its own count, and nothing in it can interleave with the first.
   There is no rolling per-minute count across changes. With (b) a board rule only moves cards; the
   loop the guard exists for is rules firing rules, which happens inside one cascade, and rules
   acting once each on many people's changes are not a loop and do not trip it. A count across
   changes and windows guards repeated launches, which are 030's routines' (030's `routine_fires`).
   The board rule's guard row in Settings is composed (owner answer (e)): "At most 10 moves per rule
   after one change. A rule that trips it turns itself off and says so here." D:1449's per-minute
   sentence stays with 030's routines. No `tripped_count`: at a trip the count is always the bound
   plus one.
6. *The actor*, as round 1 accepted: `MoveActor::Automation { rule_id }`, `actor_kind` `automation`,
   `actor_name` the rule's id; an older build reads it as `Unknown` with both kept.

The pure parts (a rule's words and pair checked, the order rules act in, the trip sentence) are a
new module, `crates/tervin-work/src/board_rules.rs`, named in ARCHITECTURE.md in the same commit
(`docs.cratemap.test.ts`). `tervin-work` depends on no crate that can start an agent (its
`Cargo.toml` names `tervin-core` and no other workspace crate), so nothing a rule reaches can
launch; IPC B5 holds the effect test.

Tests first (T031), in `crates/tervin-work` against a real board file:
`two_rules_moving_one_card_between_ready_and_ready_for_agent_stop_at_the_first_rules_eleventh_move`
(rule A: into `ready`, move to `ready_for_agent`; rule B: into `ready_for_agent`, move to `ready`; a
person's move into `ready` gives twenty rule moves, A off, the card in `ready`, and the person's
move and all twenty commit together); `a_tripped_rule_is_off_and_its_sub_names_the_task_the_count_and_the_minute`;
`two_changes_from_two_handles_on_one_file_each_count_their_own_cascade`;
`a_rule_move_is_recorded_with_the_rule_as_its_actor_and_never_as_a_person`;
`a_launch_and_a_creation_fire_no_rule_and_a_same_status_move_fires_none`;
`a_rule_naming_in_progress_or_in_review_or_ending_a_task_is_refused`. *(Built, T031 and T032)*
They are in `crates/tervin-work/tests/board_rule_cascade.rs`, the two-handle test with its
second handle in a second process (the test binary run again), beside
`a_cascade_writes_only_moves_and_the_rules_own_row`,
`the_rules_and_their_cascade_name_no_gate_verdict_or_launch_function` (IPC B5's supplementary
scan), `each_status_writer_returns_the_task_as_its_cascade_left_it` (round 2's P3),
`the_first_rule_to_move_a_card_ends_the_turn_of_the_rules_after_it`,
`a_board_file_stamped_before_board_rules_still_moves_its_cards` and
`a_tripped_rule_turns_on_again_only_from_a_draft_that_saw_its_trip` (the store half of IPC B5's
re-arm, in the transaction that reads the trip); `board_rules.rs` holds
`only_a_move_between_two_statuses_nothing_else_decides_may_be_a_rule` and
`rules_saved_in_one_instant_act_in_id_order`.

### B. The IPC command surface (round 2: `2026-11-17-012-review-brief-ipc-round2.txt`; round 3, parts B1, B3 and B4: `2026-11-17-012-review-brief-ipc-round3.txt`)

Round 1 (`2026-11-17-012-review-brief-ipc.txt`; `reviews/ipc-review-round1.md`) said NO-GO on B1
to B5. Its findings, labelled as the round 2 brief asks about them: B1.1 (P2) the Role scope check
must share the filing transaction; B1.2 (P3) replay before Role validation, the replay's notice, a
deleted Role and a legacy one; B2.1 (P2) sharing a plan does not establish independence; B2.2 (P3)
the sentence before tool sets exist; B2.3 (P3) the sibling count's semantics; B3.1 (P3) "covers a
whole kind" has no sound definition; B3.2 (P2) the enforcement sentences claim more than the
capabilities declare; B4.1 (P2) a run of zero tests satisfies "tests pass"; B4.2 (P2) B4's rule
selection can contradict B2's; B4.3 (P3) the reads `task_list` takes on; B4.4 (P3) old evidence
needs historical wording and supersession; B4.5 (P3) evidence without a Block, and the proposal-only
limit said; B5.1 (P3) a name scan is not a guarantee that rules cannot launch; B5.2 (P3) which
committed transitions fire a rule; B5.3 (P3) a draft distinct from the row, host-owned fields and
an explicit re-arm.

Round 2 (`reviews/ipc-review-round2.md`, `e4d4a37c`) said GO on B2 and B5 and NO-GO on B1, B3 and
B4. Open: B1.2 (P3), the replay notice had no carrier; B3.2 (P2), Codex's note promises a person an
answer C1 removes, with three P3s on B3 (ACP's terminal route, the pre-session capability source
and Claude's unreadable version, T021's order); B4.3, B4.4 and B4.5 (P3), with a P2 inside B4.4,
an errored test run that leaves an older pass proposing, and P3s on ordering, bounded reads, the
staged Launch action, the missing-target warning and panel sends. Round 3 amends B1, B3 and B4
(decisions 11 and 12; rules 1 and 6 for B4). B2 and B5 are not reviewed again.

Every reshaped command lands with its `api.ts` caller in the same commit; for a reshape of an
existing command the `api.ts` type is that caller, so none waits on a 048 surface to commit. A new
command's wrapper needs a caller outside `api.ts` (`exports.reachable.test.ts:26`), so the two new
ones land with their surface (B5). The host decides; the webview never names a project, an actor or
a gate answer.

- **B1** (T005, T006). `ProposedTask.role_id: Option<String>` (`work.rs:752-756`; `api.ts:5178`),
  which `approve_plan_gate` (`work.rs:3262-3320`) passes into each card's `NewCard.role_id`.
  Amended:
  1. `Store::file` (`store.rs:1393-`) keeps its order: titles and bodies checked, then, under the
     write lock, the replay resolved by identity, Spec and digest (`:1410-1460`). A replay returns
     the cards as they stand now, their Roles included, and validates no Role (B1.2). Only for a new
     filing, still inside that immediate transaction, each card's Role must be a row at this
     project's root or the empty root (the scope `Store::role` reads, `store.rs:2259-2268`);
     otherwise nothing is filed and the error names the row: "Row 2 names a Role that is not in
     this project: it was deleted, or it belongs to another. Nothing was filed." A Role bound to
     another project between the drawing and the press is refused, because the check and the write
     share one transaction (B1.1). A legacy Role at the empty root may be named, and filing does not
     bind it. A Role deleted between the drawing and the press meets the same refusal.
  2. The digest stays titles and bodies (`store.rs:2811`), as round 1 accepted. *(Round 3,
     B1.2; decision 12)* The host adds nothing for a replay, and `PlanGateResult.status` stays a
     `TaskStatus` (`work.rs:778`): round 2 found that putting a sentence there needs a new type and
     a new consumer. The unchanged contract already carries what the notice needs: `replayed`
     (`work.rs:784`; `api.ts:5339`), and the rows the surface itself sent. The one consumer,
     `useSpecs.ts:433-438`, already composes a fixed notice from `replayed` ("This plan was already
     filed. Its Tasks are on the Board."); when any row it sent named a Role, it adds "The Roles
     chosen on these rows were not applied; change Roles on the Board." That is T010's, with its
     test in T009, and it is true of the replay whatever happened to the cards since (round 2:
     replay returns current cards and restores no original assignment). No field is added, nothing
     is deferred, and the host's test asserts what the host decides: `replayed`, and the cards as
     they stand.
  3. Unchanged and known: a legacy Role a later `role_save` binds to one project stays on the Tasks
     of another that already hold it (`work.rs:3180`), as it does today for any Task holding one.

  Tests first (T005), in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`:
  `a_role_chosen_on_a_proposed_row_is_on_the_filed_card`, `a_row_with_no_role_files_a_card_with_none`,
  `approving_again_with_different_roles_is_replayed_and_applies_none_of_them`,
  `a_role_from_another_project_is_refused_and_nothing_is_filed`,
  `a_role_deleted_before_the_press_refuses_the_filing_and_names_the_row`,
  `a_legacy_role_may_be_named_and_filing_does_not_bind_it`,
  `a_replay_is_answered_even_when_a_role_in_the_stale_request_was_deleted`.

- **B2** (T011, T012). `LaunchPreview.pattern: { kind, sentence, warnings }` (`work.rs:3837-3866`;
  `api.ts:5536`), `kind` one of `single`, `plan`, `maker_checker`, `handoff`. Amended:
  1. *No `fan_out`* (B2.1, B2.3; D11). Plan membership does not establish independence and no
     dependency is recorded, so the coordinator stops returning `fan_out` and takes no sibling count
     (T047), and the preview reads none. A Task from a plan is `single` unless a rule or its Spec's
     plan gate says otherwise.
  2. *One target-selection contract* (B4.2): `coordinator::handoff_target(rules, roles)`, the first
     readable rule naming a Role in the project, which B4's proposal also reads. Maker-checker when
     that Role holds no `edit`, handoff when it does. Later readable rules are kept, and each is
     named in `warnings` as not followed by this build (D13). T047 changes the built precedence,
     which took any rule naming a Role without `edit` first (`coordinator.rs:175-178`).
  3. *The sentence describes the Role, not the outcome*: "then Reviewer, whose Role holds no edit,
     when tests pass", not "(read-only)", because on Codex's app-server and `codex exec` a Role
     without `edit` is not yet held (T023), and B3's line says how each host holds it. T012 lands
     after T016, so the sentence reads tool sets that exist, and no provisional wording is needed
     (B2.2). Until T026 a maker-checker or handoff sentence ends "This build does not yet propose or
     launch a handoff."; from T026 until T028, "This build proposes it on the card and does not yet
     launch it."
  4. *Reads*: the rows `preview_launch` already reads (`work.rs:4097-4106`) and one `plan_approvals`
     read for the Spec.

  Tests first (T011), in `crates/tervin-app/tests/task_launch.rs`:
  `the_preview_carries_the_pattern_sentence_for_its_launch`,
  `a_role_whose_rule_names_no_role_previews_single_with_the_warning`,
  `two_previews_of_one_task_carry_one_pattern`,
  `a_task_filed_with_siblings_by_one_plan_previews_single_and_is_never_called_independent`,
  `the_preview_and_the_card_follow_the_same_rule`.

- **B3** (T021). *(Round 3: NO-GO, deferred whole at the cap, D20; kept as round 3 read it.)*
  `LaunchPreview.tools: { kinds, removed, enforcement, conflicts }`. Amended:
  1. *The Role's set, and nothing subtracted by Rules* (B3.1; D12). `kinds` is the Role's set, the
     one C1 installs; `removed` is the kinds the Role lacks, each sourced to the Role. No Rules deny
     rule is read as removing a kind: Rules keep refusing actions one at a time, as today.
  2. *Enforcement in the runtime's own words, where they hold under a Role* (B3.2; round 3
     decision 11). For the runtime the launch will run, its declared
     `Capabilities.native_permission_bridge` (`capability.rs:108`), level verbatim, so nothing on
     the line claims more than the declaration. *(Round 2's P3)* The declaration is the one the
     runtime makes before any session exists, chosen by the launch's path, never a session's
     `permissions()`: Claude's `static_capabilities` (`claude/mod.rs:311`), `Partial`; Codex's
     app-server, `runtime_capabilities` (`codex/app_server.rs:1365`), `Partial`; `codex exec`, the
     exec declaration chosen from the prepared profile's mode and not from
     `runtime.capabilities()`, which answers app-server first (`codex/runtime.rs:252, 375, 482`),
     `Unsupported`; ACP, `Supported`, with no note (`acp/mod.rs:263`). The note is quoted verbatim
     only where everything it says is what that adapter does under this Role:

     | Path | The note on the line |
     |---|---|
     | Claude Code | Quoted. T021 first adds the case the note leaves out today, in `static_capabilities` and in the session's refinement (`claude/mod.rs:1084-1095`): a version Tervin could not read gets the older release's settings (`claude/mod.rs:561`), so "on an older release it cannot block if Tervin becomes unreachable" becomes "on an older release, or one whose version Tervin could not read, it cannot block if Tervin becomes unreachable". The note promises no person an answer. |
     | Codex app-server, the Role holds `shell` | Quoted. |
     | Codex app-server, the Role lacks `shell` | Not quoted. `COMMAND_GATE` (`codex/app_server.rs:1349-1352`) says Tervin puts each command Codex asks about to you, to allow once or deny, and under this Role C1 refuses each one before anyone is asked (round 2's input: Reviewer `{read}`, `touch /tmp/tervin-review-probe`). The line says instead: "Codex's own note is not quoted here: it says Tervin puts each command Codex asks about to you, and under the Reviewer role, which holds no shell, Tervin refuses each one before anyone is asked. A codex that does not run as an app-server falls back to codex exec, which nothing gates." |
     | `codex exec` | Quoted: its reason says nothing can gate it, which holds under any Role. |
     | ACP | No note. |

     Then one fixed clause on how that host holds a Role, each saying only what its adapter does:

     | Runtime path | Clause |
     |---|---|
     | Claude Code | "Tervin passes no --disallowed-tools. Its PreToolUse hook intercepts every tool call, MCP tools included, and a call Claude Code also asks permission for reaches Tervin there too. A refusal is recorded as enforced when Tervin's answer reached the hook in time, and as undelivered when it did not. From Claude Code 2.1.295 a hook that cannot reach Tervin or runs out of time denies the call; below it, or when Tervin could not read the version, the call goes ahead." (approvals C1, item 5; C2) |
     | Codex app-server | "Only commands reach Tervin; file changes and network requests Codex asks about are declined, and what it does in its sandbox without asking is not checked against the Role." |
     | `codex exec` | "No Tervin gate on this path: the Role's tools are not checked." |
     | ACP | *(Round 2's P3)* "Held for requests the agent sends to session/request_permission, for its file writes and for the terminal commands it asks Tervin to run; what it does itself without asking is not checked against the Role." (`terminal/create` reaches `decide("execute", …)` with no separate permission request, `acp/mod.rs:2230`.) |

     Muse is not registered (T024). A Role holding all six says "This Role holds every kind; nothing
     is checked against it."
  3. *Conflicts* (approvals C2): a Claude profile whose `args` carry `--allowed-tools` or
     `--allowedTools` naming a tool of a kind outside the set: "This profile passes --allowed-tools
     Edit, which the Reviewer role does not hold. Tervin adds no flag of its own; the hook holds the
     Role, as it holds Tervin Rules."

  Tests first (T021), in `crates/tervin-app/tests/task_launch.rs`:
  `the_preview_lists_the_roles_kinds_and_the_kinds_it_lacks`,
  `the_enforcement_line_carries_the_runtimes_own_bridge_level_and_a_note_only_where_it_holds`,
  `a_note_promising_a_person_an_answer_is_not_quoted_under_a_role_that_refuses_first` (Codex's
  app-server under `{read}`), `codex_exec_is_described_by_the_exec_declaration_from_the_profiles_mode`,
  `the_claude_note_names_the_unreadable_version_case`,
  `a_profile_asking_for_a_tool_the_role_refuses_is_named`,
  `no_rule_is_read_as_removing_a_kind` (round 1's `no-fetch` deny rule leaves `web` in the set).

- **B4** (T025, T026). *(Round 3: NO-GO, deferred whole at the cap, D21; kept as round 3 read
  it.)* `TaskCard.handoff: { toRole, because, evidence } | null` (`work.rs:554-558`;
  `api.ts:5114`), `evidence` `{ kind: "block", blockId, at }` or `{ kind: "event", eventId,
  eventKind, at }` (B4.5). Amended:
  1. *Target*: `coordinator::handoff_target`, the one B2 reads (B4.2).
  2. *Evidence, only what can see a newer failure* (B4.1; round 2's B4.4 P2; rules 1 and 6). For
     "when tests pass", the maker's Thread's newest Block decides, and only it. It qualifies only
     as a finished Block that exited 0 with a `TestSummary` of `passed > 0` and `failed == 0`
     (B4.1). Any Block after it means no proposal, whatever it ran: a test run that errored before
     it reported a summary (round 2's input, `cargo test` exiting 101 on a compile error, which
     writes no `TestSummary` and emits no `test.completed`), a failing run, or any other command,
     because nothing here can tell which later commands could have changed the result. So does an
     unfinished Block of the Thread, whose result is not known yet. *(Round 2's ordering P3)*
     "Newest" is the Block an ordering puts first: an unfinished Block before every finished one,
     then the largest `ended_at`, then the largest `started_at`, then the largest rowid, so two
     runs at one instant still have one order. `test.completed` is no longer evidence: an event
     and a Block share no ordering, a linked event's counts cannot override its Block, and an
     unlinked one can sit beside a Block that superseded it (round 2, B4.4 and B4.5), so rule 6
     drops the event path rather than specifying one (D15). For "when the Thread ends", the
     Thread's `thread.completed`. Never a count the agent printed. This proposes less than before,
     on purpose: a passing run followed by `git status` proposes nothing until the tests run
     again.
  3. *Historical wording* (B4.4): "tests passed in Block b12 at 10:42 (23 passed)", "Coder's
     Thread ended at 10:42"; never that the worktree passes now. Old
     evidence still proposes, worded so, while the Thread is the Task's current maker (US4.3).
  4. *Reads* (B4.3; round 2's P3 on bounds). It stays in `task_list`. Roles once per listing. For
     each unarchived Task with a `thread_id` and a Role whose `handoff_target` is some, one query
     returning at most one row: that Thread's newest Block by item 2's order, with its exit
     status, its end and its summary (`blocks_thread`, block-engine `store.rs:328`), or for "when
     the Thread ends" one `thread.completed` lookup returning at most one row (`events_thread`,
     `:407`). The host materialises at most one row per applicable Task and reads no history
     whole. The database still walks that Thread's index entries to order them, so its work grows
     with the Thread's Block count; no fixed bound on that is claimed, and the Thread indexes are
     not described as giving one.
  5. *Proposal only* (B4.5): nothing starts without a press, and the launch waits on 028's
     `handoff.sent` (T027, T028). *(Round 2's P3)* Until T028 the card's line carries no Launch
     action, because the claim refuses a Task that still holds a `thread_id`, even after its maker
     ends (`Store::claim_task_launch`); T029 draws the line without it until T028 lands. A
     handoff sent from the Thread panel does not clear the proposal, because no event names the
     Thread a handoff came from (`handoff.received` names the prompt, `events.rs:559-564`); the
     line says what was seen, which stays true. Spec US4's "never proposed again for the same
     `from_thread`" holds from T028, when `handoff.sent` names it, and not for a panel send before
     then.
  6. *A rule naming no Role in the project* (round 2's P3): nothing is proposed, and the warning is
     carried on B2's `LaunchPreview.pattern.warnings`, which already names it, not on the card:
     `handoff: null` has no slot for a warning, and the card's warning is deferred (D16).

  Tests first (T025), in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`:
  `a_passing_test_block_on_the_makers_thread_proposes_the_handoff_its_rule_names`,
  `a_block_that_ran_no_tests_or_failed_proposes_nothing`,
  `a_run_that_errored_without_a_summary_after_a_pass_withdraws_the_proposal` (round 2's input),
  `any_later_block_on_the_makers_thread_withdraws_a_pass`,
  `an_unfinished_block_on_the_makers_thread_proposes_nothing`,
  `a_test_completed_event_alone_proposes_nothing`,
  `a_newer_failing_run_withdraws_an_older_passing_ones_proposal`,
  `a_thread_ending_proposes_a_when_the_thread_ends_rule_with_the_event_as_evidence`,
  `the_reason_is_worded_as_history_with_its_time`,
  `a_rule_naming_no_role_in_the_project_proposes_nothing_and_the_preview_says_so`,
  `nothing_starts_without_a_press`.

- **B5** (T016's IPC half, T033). Amended:
  1. `RoleDraft.tools: string[]` and `RoleView.tools` (`work.rs:709-741`, `:1287`; `api.ts:5039`):
     `role_save` refuses a word outside the six, naming it, and a set without `read` (part A1).
  2. *Two new commands*, `board_rule_save(draft)` and `board_rule_list()`, registered in `lib.rs`,
     with `api.ts` wrappers whose callers are the Settings rows, in one commit with that surface
     (T033). The draft is not the row (B5.3): `{ id?, whenStatus, moveTo, enabled, seenTrippedAt? }`.
     The host takes the project from `AppState`, as every board command does; an `id` must name a
     row of this project; the host owns `project_root`, `created_at`, `updated_at`, `tripped_at`
     and `sub`, and the actor of every move a rule makes. Save refuses what part A2 refuses, with "a
     rule cannot launch; In progress is entered by a launch" for an In progress target. An ordinary
     save keeps a tripped rule off. Turning it on needs `seenTrippedAt` equal to the stored
     `tripped_at`, and otherwise refuses with "This rule turned itself off at 10:42 after this
     editor opened. Read its row, then turn it on again."; turning it on clears `tripped_at` and
     `sub`. No delete command: a rule is turned off.
  3. *Which changes fire a rule* (B5.2): part A2, item 3. Every committed status change but a
     launch's and a creation; a same-status move fires nothing; the pending-verdict refusal stays. A
     rule's move never gains a verdict's authority: no rule may react to In review or move a Task
     into Done, Cancelled or In progress.
  4. *Restricted effects* (B5.1). The rules run in `tervin-work`, which depends on no crate that can
     start an agent, and a rule has one effect, a move through the transaction-scoped helper; no
     `AppState`, runtime registry or launcher callback reaches it. T031's
     `a_cascade_writes_only_moves_and_the_rules_own_row` is the test that holds this. The source
     scan stays as a supplementary check over `board_rules.rs` and the drain, failing if either
     names `request_gate`, `answer_gate`, `decide_verdict`, `record_verdict`, `claim_task_launch`
     or `finish_task_launch`.

  Tests first (T033), in `crates/tervin-app/tests/board_rules.rs`:
  `the_project_is_the_hosts_and_an_id_from_another_project_is_refused`,
  `a_draft_cannot_set_tripped_at_or_sub`, `a_stale_editor_cannot_turn_a_tripped_rule_back_on`,
  `turning_a_tripped_rule_on_from_its_row_clears_the_trip`,
  `a_rule_targeting_in_progress_is_refused_at_save`.

Unchanged: every other command's name, arguments and reply; `task_move` still takes no actor.

### C. Approvals and audit (round 2: `2026-11-17-012-review-brief-approvals-round2.txt`; round 3: `2026-11-17-012-review-brief-approvals-round3.txt`)

*(Round 3: C1, C2 and C3 NO-GO, each deferred whole at the cap, D17 to D19. What follows is kept as
round 3 read it, the starting text for a re-plan, and describes nothing this build does.)*

Round 1 (`2026-11-17-012-review-brief-approvals.txt`; `reviews/approvals-review-round1.md`) said
NO-GO on C1, C2 and C3. Its findings are labelled here as the round 2 brief asks about them: C1.1
ACP's direct write route missing from the table (P2); C1.2 the snapshot must exist before the
runtime starts (P2); C1.3 the refusal recorder cannot carry the Role, and the hook says "Tervin
Rules" (P2); C1.4 the unclassified call (P3); C1.5 subagents, one ceiling and a nested-call
fixture (from its answers); C2.1 the flag's behaviour is shown only by documentation and argv
(P3); C2.2 the enforcement sentence cannot rest on `native_permission_bridge` alone (P3); C3.1 no
Ledger Run for a non-Block write (P2); C3.2 an observed audit row reads back `Ungated` (P2); C3.3
Thread plus action text cannot tell a gated call from an ungated one (P2).

Round 2 (`reviews/approvals-review-round2.md`, `e4d4a37c`) closed C1.1, C1.2, C1.4, C1.5, C2.1,
C3.1, C3.2 and C3.3 (the last for this narrowed feature) and left two open, each NO-GO with a P2:
C1.3, because a TypeScript reader still words a Role refusal as Tervin Rules', and C2.2, because a
Claude hook that fails open can lose an answer the arbiter has already recorded as enforced, which
SC-004's first clause also claims (C3, NO-GO as worded). Its P3s: US3's test claim names the Role
in the sealed row; the hook is not literally the Role's only hold on Claude; an unreadable version
gets fail-open settings; Muse's shell subject. Round 3 amends items 1 and 5 of C1, C2 and C3 for
these (decisions 9 and 10); T024 carries the Muse P3.

**C1. The arbiter refuses a request outside the Thread's tool set, before Rules** (T018's name
table, T019, T020). Amended:

1. *The snapshot exists before the runtime starts* (C1.2). The preview reads the launched Role's
   `tools` once and the set travels with the prepared launch, so the set enforced is the set the
   person was shown. In `attempt_launch`, after `claim_task_launch` has bound the Thread id
   (`work.rs:4454-4459`) and before `runtime.launch` is called (`:5086-5089`), the host installs
   `{ role_id, role_name, tools }` in an in-memory map on `AppState` keyed by that Thread id, which
   the arbiter reads. Installed once and never replaced: a second install for one id is refused
   and refuses the launch. Removed when the session fails to start; kept after the Thread ends,
   so a late request is still checked. *(Round 2's note)* "Fails to start" is the runtime's
   `launch` returning an error, not every error `task_launch` returns: a persistence error after
   the runtime returned can leave the agent running and registered (`commands.rs:5110`,
   `work.rs:5189`), so the entry is kept then. It does not wait for `register_launched_thread`
   (`commands.rs:5229`), which runs after the runtime returns, so an ACP peer's first request
   after the prompt (`acp/mod.rs:665`) finds it. Not persisted: an agent session is the app's
   child (the daemon holds pseudo-terminals, not agents), so no Thread id is live again after a
   restart without a launch that installs its own. This replaces spec 005's `ThreadRole` as the
   snapshot's home, so T018 and T020 no longer wait on 005 T008. The only exemption is a Thread
   with no entry: one started by `thread_start`, a resumed session included, which gets a new
   Thread id (`commands.rs:5159-5161`), or a Task launched with no Role.
2. *The mapping is by what each host hands the arbiter* (C1.1). The Claude names live beside the
   normaliser (T018) and the ACP words beside its permission parser, so each host's names are
   classified in one place.

   | Host and route | Name the arbiter receives | Kind |
   |---|---|---|
   | Claude hook (`hooks.rs:498`), `can_use_tool` (`claude/mod.rs:1251`) | `Read`, `Glob`, `Grep`, `NotebookRead` / `Edit`, `Write`, `MultiEdit`, `NotebookEdit` / `Bash`, `BashOutput` / `WebFetch`, `WebSearch` / `Task`, `Agent` / any name beginning `mcp__` | read / edit / shell / web / subagent / mcp |
   | ACP `session/request_permission` (`acp/mod.rs:1771-1785`) | `execute` for any request carrying a command, whatever its `kind` (the adapter does this today and it is kept); otherwise the `kind`: `read`, `search` / `edit`, `delete`, `move` / `fetch` | shell; read / edit / web |
   | ACP `fs/write_text_file` (`acp/mod.rs:2102-2107`) | `fs/write_text_file` | edit |
   | ACP terminal (`acp/mod.rs:2230`) | `execute` | shell |
   | Codex app-server (`codex/app_server.rs:1120`) | `shell`; file changes, network and wider grants are declined before the arbiter (`:1004-1036`) | shell |
   | Muse, not registered (`muse/mod.rs:1106`) | its rated subject | file read: read; file write: edit; network: web |

   Anything else is unclassified: ACP `think`, `other` or an unknown kind with no command, a Claude
   name outside the table such as `TodoWrite` or `ExitPlanMode` (both normalised today and neither
   a kind, so a Thread under a narrower set cannot leave plan mode through `ExitPlanMode`; D3), a
   Muse subject of another kind. The table covers each registered host's fixed execution and
   write routes; it is not a list of every name a host can send, and is not offered as one. ACP's
   `fs/read_text_file` (`acp/mod.rs:2002`) never reaches the arbiter, which is one reason every
   Role holds `read` (part A1).
3. *Unclassified, under a narrower set* (C1.4). A Thread whose set holds all six kinds is not
   checked at all. One holding fewer refuses an unclassified call: "Tervin cannot classify
   `TodoWrite` under the Reviewer role's tools (read, shell), so it is refused." No exemptions
   (D3). The call's event and raw payload are kept as today: this is a permission answer, not a
   dropped event.
4. *Subagents* (C1.5). One snapshot per Thread is the ceiling for every call that Thread's
   arbiter handler receives, a subagent's included, which round 1 accepted. Every call is
   classified on its own name, so a child's `Write` is checked as `edit` whatever spawned it, and
   there is no special case for the spawning tool.
5. *The answer, the record and the attribution* (C1.3). When the kind is outside the set, or
   unclassified under a narrower set, the arbiter answers before `rules.evaluate*`
   (`state.rs:2655-2660`) and never consults Rules, so no grant, allow rule or approval re-admits
   it (round 1 found none that bypasses `decide`).
   - *Delivery decides what is recorded* (round 2's C2.2 P2; round 3 decision 10). Every route
     but one holds the call until the arbiter answers: ACP, Codex's app-server, Muse and Claude's
     `can_use_tool` pass `wait: None` (`acp/mod.rs:1232`, `codex/app_server.rs:1125`,
     `muse/mod.rs:1114`, `claude/mod.rs:1263`), so a refusal the arbiter makes there is the answer
     the host acts on, and it is recorded at once, as the three bullets below say. Claude's
     `PreToolUse` hook is the one route with a deadline (`wait: Some`, `hooks.rs:506`): Claude Code
     gives the hook `hook_timeout_secs` (`hooks.rs:95-101`), and an answer written after that, or
     not at all, reaches nothing (`serve_one` discards the write's error, `hooks.rs:702`). On that
     route the arbiter writes the `requested` row and returns the refusal without the `decided`
     row, the seal or the event, and the hook server settles it once `respond` has returned:
     **delivered** when the write completed within `hold_budget(fails_closed)` of the request's
     arrival (`hooks.rs:103-107`, whose 1.5-second margin is this code's existing bound for an
     answer that still reaches the agent before the runtime's own timeout), **undelivered**
     otherwise. Claude Code acknowledges nothing, so "delivered" is that observation and no more;
     a hook client killed after the write and before its exit is the residue, and the hook's Rules
     refusals carry the same residue today. Delivered: the decided row, the seal and the event
     below. Undelivered: a `decided` row with `decision` `undelivered`, `actor` `role-tools` and
     `detail` "Outside the Reviewer role's tools (role <id>): edit. The answer did not reach
     Claude Code before its hook gave up, so the call may have run."; no refusal Run and no
     `permission.denied`. `undelivered` reads back as no gate, as `held` does (`gate_recorded_as`,
     block-engine `store.rs:2727`), and `gate_for` takes the newest decided row for the Thread and
     action (`store.rs:2036-2047`), so a Block of the call that ran is sealed `Ungated`, which is
     what happened, and an older `denied` for the same text is not reached past it. Settings lists
     the row with its word and no tint, as it lists `held` (`settings/rules.tsx:227`). It is
     recorded so whatever the host's version then does: from 2.1.295 the host's own failure
     handling blocks the call, and below it, or when Tervin could not read the binary's version
     (`claude/mod.rs:561`), the call goes ahead. Neither is Tervin's answer holding, so neither is
     sealed as one. The settle step is one call from the hook server through `ArbiterHandler` to
     `PermissionArbiter::settle(request, refusal, delivered)`, with a no-op default for an arbiter
     that records nothing (the test arbiters); `ArbiterHandler`'s decision observer, which emits
     the event (`claude/mod.rs:408`), moves after it (today it runs before `respond`,
     `hooks.rs:540`). Rules' own refusals on the hook keep today's recording, which has the same
     weakness (round 2, C2): T049 carries it to
     `docs/superpowers/plans/2026-11-14-open-work-issues.md`, because changing it changes Rules'
     audit outside 012 (D14).
   - *Audit.* The `requested` row as today; then a `decided` row with `actor` `role-tools`,
     `decision` `denied`, `authority` `tervin` and `detail` "Outside the Reviewer role's tools
     (role <id>): edit." `actor` is the machine-readable source: a decided row's actor already
     says who decided (`tervin` for Rules, `user` for a person, `commands.rs:2990-2999`), and no
     reader branches on it (the three readers of `audit`, block-engine `store.rs:2041, 2077,
     2153`, read `decision` or list the rows). `decision` stays `denied`, so a Block's gate reads
     back as a Rules denial's does (`store.rs:2727`).
   - *Ledger.* `record_refusal` with `Gate::EnforcedDeny`, the same Run a Rules refusal writes
     (`state.rs:2689-2705`; `ledger.rs:267`): intent the rendered action, outcome refused. The
     Runs surface draws it "Refused by a gate" (`ui/src/lib/api.ts:1880`), which names no rule.
     The Role's explanation is in the audit row and is not sealed (D4). On the hook, only for a
     delivered answer (above).
   - *The host's answer.* `ArbiterDecision::Deny` gains `role: Option<String>`, the Role's name
     when its tool set refused and `None` for Rules or a person. Each adapter's wording reads it:
     the hook writes "Denied by Tervin: {reason}" for a Role refusal and keeps "Denied by Tervin
     Rules: {reason}" otherwise (`hooks.rs:511-514`), still exit 2, and nothing with exit 0 for
     an allow; ACP's "Tervin Rules declined: {reason}" (`acp/mod.rs:2118, 2234`) becomes "Tervin
     declined: {reason}" for a Role refusal; every other site that words an arbiter denial
     likewise.
   - *Events.* The `permission.denied` an adapter emits for that answer carries the Role:
     `PermissionDenied` gains `role: Option<String>`, skipped when `None`
     (`tervin-core/src/events.rs:504-510`); its authority stays `tervin`. An event an older build
     wrote decodes with `role: None`, which is the attribution it had. The hook's observer carries
     the Role from the arbiter's answer, which the hook's `HookDecision` loses today
     (`hooks.rs:511`), so the observer is handed the `ArbiterDecision` and not only the hook's.
   - *Handoff.* A Role refusal is not "stopped by Tervin Rules", whose bundle text tells the
     receiver the same wall is in front of it (`handoff.rs:1279-1285`), which is false when its
     Role holds the kind. `RefusedBy` gains `Role` (`handoff.rs:166-200`), mapped from authority
     `tervin` with a Role (`:858-863`), phrase "refused under the role it was working under", read
     back by `parse_refusal` like the other two; the receiver is told its own Role decides those
     kinds and Tervin Rules still apply. Spec 028 owns the bundle's format: this adds one
     attribution and changes none, and the 028 session is told. `parse_refusal` and
     `refusal_markers` change in one commit, so the new phrase is escaped inside action and reason
     text as the other two are.
   - *The readers in `ui/src`* (round 2's C1.3 P2; round 3 decision 9). Three readers attribute a
     refusal, and each is named so none maps a Role refusal to Rules. (1) The Specs view's
     refusal list, `ui/src/surfaces/specs/SpecsSurface.tsx`: it projects `permission.denied` into
     its `Refusal` (`:279-317`) with action, authority and reason, and words it with `gateWords`
     (`:157-168`), "Tervin Rules stopped it" for authority `tervin`. It reads the event's own
     `role` into `Refusal.role`, and `gateWords` takes it: "the Reviewer role's tools stopped it"
     for a Role refusal, "Tervin Rules stopped it" only for authority `tervin` with no Role. The
     green "stopped" stays (`:1474-1481`): a Role refusal is Tervin's gate holding. (2) and (3)
     The handoff briefing's two `REFUSED_BY` tables, `ui/src/components/ThreadPanel.tsx:2357` and
     `ui/src/surfaces/terminal/useComposer.ts:85`, both `Record<api.RefusedBy, string>`: `"role"`
     joins `RefusedBy` (`ui/src/lib/api.ts:2496`), so `pnpm typecheck` fails until each carries
     `RefusedBy::Role`'s phrase, and `threadpanel.briefing.dom.test.tsx:336` reads each phrase out
     of the Rust. No other reader in `ui/src` names a gate from these: the log feed and severity
     read the event's kind alone (`ui/src/lib/logfeed.ts:129`, `ui/src/lib/severity.ts:79`), the
     Runs surface says "Refused by a gate" (`ui/src/lib/api.ts:1880`), and the Thread timeline
     draws the adapter's own summary.

   Tests first (T019), in a new `crates/tervin-app/tests/role_tools.rs` with the ACP fixture peer
   of `crates/agent-runtime/tests/acp_session.rs` over a real pipe, in a real temporary
   repository's worktree, unless another file is named:
   `an_acp_agent_under_a_role_without_edit_is_refused_a_write_by_permission_and_by_fs_write_and_the_file_is_absent`
   (both routes; each refusal Run `enforced_deny`; each audit decided row `role-tools` naming the
   Role; an enabled allow rule matching the same action does not admit it);
   `the_first_request_after_the_prompt_is_checked` (the peer asks to edit on receiving the
   prompt, before the launch returns); `a_command_labelled_other_is_checked_as_shell`;
   `an_unclassified_call_is_refused_under_a_narrower_set_and_unchecked_under_all_six`;
   `a_thread_with_no_snapshot_is_not_checked` (a `thread_start` Thread);
   `a_claude_task_call_under_a_role_without_subagent_is_denied_by_the_hook` (the hook's real
   socket: exit 2, "Denied by Tervin: ...", never "Tervin Rules", never `allow`);
   `a_subagents_write_is_held_to_its_threads_set` (the hook's real socket, a `Write` as Claude
   sends it from inside a `Task` subagent in the same session, under read, shell and subagent;
   `Agent`, `MultiEdit` and `NotebookEdit` likewise); `a_todowrite_under_a_narrower_set_is_refused_as_unclassified`;
   and in `crates/agent-runtime/src/handoff.rs`
   `a_role_refusal_is_carried_as_the_roles_and_not_as_tervin_rules` and
   `a_role_refusal_reads_back_from_a_briefing_with_its_attribution`. *(Round 3)* On the hook's
   real socket, with the arbiter's audit store a real file:
   `a_role_refusal_the_hook_delivered_is_sealed_enforced_deny` and
   `a_role_refusal_answered_after_the_hook_gave_up_is_recorded_undelivered_and_never_sealed`
   (the server task held past the hold budget before it answers, as round 2's input does: the
   decided row says `undelivered`, no refusal Run, no `permission.denied`, and a Block of the
   same action in that Thread reads `Ungated`); in
   `ui/src/surfaces/specs/specs.document.dom.test.tsx`,
   `a_role_refusal_is_attributed_to_the_role_and_never_to_tervin_rules`.

**C2. Claude's `--disallowed-tools` is not passed** (T017 deferred; T018 narrowed). Round 1 found
the flag's behaviour shown only by documentation and argv construction, not against the CLI a
profile may select (C2.1), and the sentence unable to claim native exclusion from configuration
(C2.2). Real CLI verification is not in hand (rule 3), so Tervin fills no
`LaunchConfig.disallowed_tools` (nothing in `crates/tervin-app/src` fills it today, and that stays
so) and infers nothing from argument order. On Claude the PreToolUse hook is the route that
intercepts every tool call, every kind, MCP tools included, and asks C1's arbiter on the terms it
asks Tervin Rules. It is not the only route *(round 2's P3)*: `can_use_tool` reaches the same
arbiter for a call Claude Code asks permission for, and waits for the answer
(`claude/mod.rs:1251-1263`), so a hook that failed does not establish that no later Tervin
decision binds the call. A delivered exit 2 blocks. From Claude Code 2.1.295 a hook that cannot
reach Tervin or runs out of time denies the call (`hooks.rs:41-47, 115-124`); below it, *(round
2's P3)* or when Tervin could not read the launched binary's version, which gets the older
release's settings (`claude/mod.rs:561`; `fails_closed`, `hooks.rs:126`), the call goes ahead. A
Role refusal whose answer did not reach the hook in time is recorded `undelivered` and never
sealed as enforced (C1, item 5); a call the hook never put to Tervin is not recorded against the
Role (C3). The preview says each of these (IPC B3), including that the hook is unproven until it
first calls in (`claude/mod.rs:1084-1095`). A profile's `--allowed-tools Edit` under a Role without
`edit` is named on the preview and Tervin appends nothing after it. T018 keeps only the Claude name
table, which C1 reads. Deferred: D1.

**C3. A call the host never asks about is deferred** (T019's second test). Round 1's three P2s
are met by not building what they are about (rule 4): no third Ledger moment (C3.1), no `observed`
decision value or parser mapping (C3.2), no per-call identity (C3.3). SC-004 now says what is
recorded *(round 3: its first clause follows C1's delivery contract)*: a refusal at the arbiter
whose answer the host received, or, on every route but Claude's hook, waited for, is sealed
`enforced_deny` with the Role in its audit row; on the hook, an answer that did not arrive in time
is recorded `undelivered` and not sealed; a call a host makes without asking is not checked or
recorded against the Role, and the preview says so per host. Such a call is in the event stream and its Block as it is today, and a Block's Run reads its
gate from the audit and says `Ungated` when nothing decided it (`ledger.rs:154-175`). Deferred:
D2, with C3.3's finding in today's code.

Unchanged: `PolicyRule` (no scope added), `evaluate`, the hook's two answers, the seal, `Gate`'s
five arms, the audit table's columns, `record_refusal`'s signature, `LaunchConfig`, Rules' own
recording on every route. Changed vocabulary, in one commit with every adapter and reader that
reads it (T020): `ArbiterDecision::Deny.role`, `PermissionDenied.role`, `RefusedBy::Role` (and
`"role"` in TypeScript's `RefusedBy`), `PermissionArbiter::settle`, and one audit `decision` word,
`undelivered`, written only by the hook's settle step and read back as no gate.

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

## Deferred (2026-11-17, after review rounds 1, 2 and 3)

Each entry is a piece of 012 taken out under the coordinating session's rules ("Round 1 of the
three reviews"), with the round 1 finding that took it out. A deferred task in tasks.md names its
entry. Nothing here is closed: each is a known gap, and where the finding is about today's code
rather than a design, a task carries it into `docs/superpowers/plans/2026-11-14-open-work-issues.md`.
Numbered by surface: D1 to D4 are approvals, D5 to D10 the board schema and the rules it stores,
D11 to D13 the IPC surface; after round 2, D14 is approvals and D15 and D16 the IPC surface;
after round 3, D17 to D21 are the parts deferred whole at the cap ("Round 3 and the cap"), D17 to
D19 approvals and D20 and D21 the IPC surface, each with the round 3 finding that kept it NO-GO.

- **D1. Claude's `--disallowed-tools`** (T017; T018's flag half). Approvals round 1, C2.1 (P3): the
  documentation now shows deny-before-allow precedence and `mcp__*`, but the repository holds no
  observation of the flag against the CLI a profile may select, wildcard handling or a conflicting
  `--allowed-tools`, and argv order proves nothing. C2.2 (P3): native MCP exclusion cannot be claimed
  from configuration. Rule 3: no flag without real CLI verification. Kept instead: the hook asks
  C1's arbiter for every kind (part C2), and the preview says the hook is the route that
  intercepts every call on Claude, with its proof state, its failure mode and what is recorded
  when its answer is not delivered. A revisit verifies the flag against each version a
  profile may select and adds it as a second hold with evidence of its own.
- **D2. Recording a call the host never asks about** (T019's second test; spec US3's "`observed`
  with the same words"). Approvals round 1, C3.1, C3.2 and C3.3 (P2 each): an audit row and a
  diagnostic leave a non-Block write with no Ledger Run; an `observed` decision reads back `Ungated`
  (`store.rs:2727`); and only a stable call id carried through the arbiter, the audit, the
  normalised events and Block association can tell a gated call from an ungated one (Claude's hook
  receives `tool_use_id` and drops it at the arbiter, `hooks.rs:199`; ACP's permission parser omits
  the call id, `acp/protocol.rs:411`). Rule 4 defers it rather than add a Ledger moment. SC-004 says
  what is recorded instead. **Found in today's code** (C3.3): `gate_recorded_as`'s lookup by Thread
  and action text (block-engine `store.rs:2037`) can seal an unasked call with an earlier identical
  call's decision: a command that ran can be sealed `enforced_deny`, or inherit an allowance it was
  never given. It predates 012 and holds for Rules decisions; C1 adds denials for it to find. Not
  fixed here, because it changes the Ledger's gate read, which needs its own plan and review; T048
  carries it.
- **D3. Exemptions from the unclassified refusal** (part C1, item 3). Approvals round 1, C1.4 (P3): an
  exemption such as Claude's `TodoWrite` needs explicit semantics. Under a set narrower than all six,
  every unclassified call is refused, `TodoWrite` and `ExitPlanMode` included (round 2): a Claude
  Thread under such a Role cannot leave plan mode through `ExitPlanMode`. A revisit names each exempt tool and why
  it changes nothing outside the agent's own session.
- **D4. A sealed Role explanation** (part C1, item 5). Approvals round 1, C1.3 (P2): `record_refusal`
  seals only the rendered action (`ledger.rs:267-300`). A structured `intent` would give the field a
  second meaning beside the one the Runs surface reads, "the command line, or the prompt that opened
  the turn" (`ui/src/lib/api.ts:1756-1757`). Kept instead: the Run every refusal writes, gate
  `enforced_deny`, drawn "Refused by a gate", and the Role and kind in the audit's decided row,
  which is not sealed.

- **D5. Tool words a later build wrote, kept opaque** (part A1, item 2). Board schema round 1,
  A.2 (P2): a set of `ToolKind` cannot keep `"browser"` from a later build that added it without a
  schema step; dropping it narrows silently and the reader's error fails the whole listing. The
  remedy round 1 gave (lossless storage, a projection, an editor row for an unknown word, explicit
  removal) is more mechanism; rule 1 takes out instead the case it serves, a vocabulary change
  without a schema step. A revisit, should a later build need to add a word without a step, builds
  that remedy.
- **D6. A Role without `read`** (part A1, item 3). Not a round 1 finding of its own: it follows from
  D2. ACP's `fs/read_text_file` is served without the arbiter (`acp/mod.rs:2002`) and Codex's
  app-server asks only about commands (`codex/app_server.rs:1120`), so on two hosts a read is a call
  Tervin is not asked about, which D2 leaves unchecked. A `read` switch would claim a hold two hosts
  cannot give. A revisit needs D2 first, or a check in ACP's read route.
- **D7. One table shared with 030** (part A2, item 1). Board schema round 1, B.3 (P2): 030's planned
  `config_json TEXT NOT NULL` cannot be added to a populated shared table, and 012's board columns
  would be required of every routine row; B.4 (P3): a stored `kind` does not keep a launching runner
  from a board row without an allowlist on every entry point and a test across both runners, one of
  which does not exist. Rule 1: two tables need neither. 030 owns `automations`; nothing that
  launches reads `board_rules`.
- **D8. A count of a rule's actions across changes and windows** (part A2, item 5). Board schema
  round 1, B.1 (P2): a count held in one process lets two windows each act ten times a minute, so a
  machine-wide limit needs `automation_fires` rows counted in one immediate transaction. Rule 5:
  with (b) a board rule never launches, and what a non-launching rule needs is a bound on rules
  firing rules, which happens inside one cascade and one transaction. D:1449's per-minute guard
  stays 030's, for routines that launch.
- **D9. Rule actions other than a move** (part A2, item 2). Notify: board schema round 1, B.1 (P2),
  "external notifications need a committed delivery record". Set Role: IPC round 1, B5.3 (P3), a
  referenced Role must pass B1's scope rules, and B1.1 (P2) shows that check must share the
  transaction that uses the Role, which for a rule is a cascade long after its save. Propose
  handoff: IPC round 1, B5.1 (P3), the evaluator's effects would include proposal storage, which B4's
  computed proposal does not have. Rule 1 keeps the one action that touches nothing but the board.
- **D10. A rule that reacts to a launch** (part A2, item 3). IPC round 1, B5.2 (P3): a launch's
  move must fire rules after the launch metadata commits, not at the claim. Rule 1: no rule may name
  `in_progress`, and a launch fires nothing, so there is no launch timing to get right. With D9, a
  rule could only have moved a running Task out of `in_progress`.

- **D11. Fan-out** (part B2, item 1; T036; spec FR-011). IPC round 1, B2.1 (P2): three Tasks from
  one plan whose bodies say each needs the one before are "3 independent Tasks" to a count of plan
  siblings; B2.3 (P3): the count needs semantics of its own. Rule 6 drops evidence round 1 does not
  accept, and no dependency is recorded until spec 001 US2. The coordinator stops returning
  `fan_out` and takes no sibling count (T047), and handing a set to 013's queue (T036) goes with it.
  *(2026-12-26, #829)* Still so: a set is now a person's choice in Review, and never the coordinator's.
- **D12. A Rules deny rule read as removing a whole kind** (part B3, item 1). IPC round 1, B3.1 (P3):
  patterns match rendered action text, so `Prefix { prefix: "WebFetch " }` covers part of `web` and
  `^[\s\S]*$` covers every kind, and only a documented set of provable forms checked against the
  real renderer and evaluator could say which rule covers a kind. Rule 1: a Thread's set is its
  Role's, and Rules refuse actions one at a time as they do today.
- **D13. Following more than one handoff rule per Role** (part B2, item 2). IPC round 1, B4.2 (P2):
  "to Fixer when the Thread ends" then "to Reviewer when tests pass" gave the preview one target and
  the card another. One contract, the first readable rule naming a Role in the project, serves
  both; later rules are kept and named as not followed. A revisit defines an order across
  conditions that both the preview and the card can read.

- **D14. Rules' own refusals on Claude's hook, recorded before delivery** (found in today's code;
  approvals round 2, C2.2). The arbiter records a Rules denial, decided row and sealed
  `enforced_deny`, before the hook writes it (`state.rs:2689-2705`; `hooks.rs:702`), so an answer
  that reaches Claude Code after its hook gave up leaves an enforced refusal for a call that ran.
  C1's settle step was designed for the Role refusal 012 would add, and is deferred with C1
  (D17), whose own P2 shows a completed write does not establish delivery either; giving Rules'
  denials an `undelivered` record changes Rules' audit outside 012 and needs its own plan and
  review. T049 carries it into `docs/superpowers/plans/2026-11-14-open-work-issues.md`.

- **D15. `test.completed` as handoff evidence** (part B4, item 2). IPC round 2, B4.4 and B4.5
  (P3, and the P2 inside B4.4): an event and a Block have no shared ordering contract, a linked
  event's counts cannot override its Block, and a newer run that errored before it reported a
  summary leaves no event to supersede an older pass. Rule 6 takes the event out; the Thread's
  newest Block decides. A revisit gives events and Blocks one ordering and a supersession rule.
- **D16. The card's missing-target warning** (part B4, item 6). IPC round 2, B4 (P3): `handoff:
  null` carries no warning, and `TaskCard` has no field for the selected rule or its failure. The
  launch preview's `pattern.warnings` already names a rule that names no Role in the project.

- **D17. C1, the Role tool-set check in the arbiter, with sealed refusal recording** (T018, T019,
  T020; T044's refused write). Approvals round 3, finding 1 (P2), open: on Claude's hook a write
  that completes within the hold budget is not Claude receiving the answer. Claude Code 2.1.294,
  a Reviewer `{read}` Thread, `Bash` with `printf x > out.txt`: the hook client sends its request
  and is suspended before it reads the reply; Tervin's `Deny` enters the socket buffer and
  `respond` returns at 0.10 s, so settlement would record `denied`, seal `enforced_deny` and emit
  the Role's denial, while at Claude's five-second deadline the hook fails open and the command
  runs. Runs would say "Never ran · Refused by a gate". `respond` observes `write_all` and
  `flush`, Claude Code acknowledges nothing, and no margin closes it. What a revisit needs:
  evidence of receipt beyond the transport, or hook recording narrowed to an attempted answer
  with unconfirmed receipt and no sealed Role refusal. Its P3s are in tasks.md ("Re-plan notes
  from round 3"). **The consequence**: nothing in 012 checks a call against a Role's tools; the
  tools are stored and shown and said to be not enforced yet ("Round 3 and the cap").
- **D18. C2, Claude's enforcement line** (part C2). Approvals round 3: NO-GO because its promise
  that a refusal is recorded as enforced once delivered rests on D17's P2, with finding 4 (P3) on
  its "the call goes ahead". With C1 deferred there is no Role refusal on Claude to describe.
  `--disallowed-tools` stays unpassed (D1).
- **D19. C3, recording** (part C3; SC-004's first clause). Approvals round 3: NO-GO as specified,
  its recording guarantee resting on D17's P2, with findings 5 and 6 (P3) on unconditional
  sealing sentences and an agent Block-to-Run wiring that does not exist. D2 stands as it was.
- **D20. B3, the tool line on the launch preview** (T021; T022's modal half; T023's sentence).
  IPC round 3, B3.2 (P2), open: holding `shell` does not make Codex's "each one to you" true.
  Codex's app-server under Reviewer `{read, shell}`, an enabled Rules deny with
  `Pattern::Exact` matching `touch /tmp/tervin-review-probe`, Codex asking about that command:
  the note B3 quotes says Tervin puts each command to the person to allow once or deny, and
  Rules refuse it at once (`HumanOnce` keeps automatic deny rules, `policy.rs:573, 618`), so no
  person is asked. A revisit suppresses or qualifies the note for shell-holding Roles as well
  (only commands neither the Role nor Rules refused are put to a person), keeping `Partial`, the
  confirmation caveat and the fallback warning, and opens with "Not enforced yet" while D17
  stands.
- **D21. B4, the handoff proposal on the Task listing** (T025, T026; T029's line). IPC round 3,
  B4.4 (P2), open: the query cannot observe the unfinished Blocks the design says withdraw a pass.
  An ACP maker under a Role with "to Reviewer when tests pass" finishes a passing test Block b12,
  then starts `/bin/sleep 60` through `terminal/create`; `task_list` while it runs still proposes
  from b12, because a started Block is emitted to the window and only a finished one is persisted
  (`acp/mod.rs:2314`; `agent_blocks.rs:128, 287`). A revisit, under rules 1 and 6, scopes the
  evidence to persisted completed Blocks, drops the unfinished-Block withdrawal and its test, and
  says that limit; a test inserting an unfinished row would not verify the real producer path.
  Until then nothing proposes a handoff, and T012's sentence keeps "This build does not yet
  propose or launch a handoff." throughout. *(2026-12-22)* Revisited that way and built, T025 to
  T029: `specs/feat-remainders-d-protected/plan.md`. T012's sentence now ends "The Task's card says
  when it is due, and you launch it."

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
crates/tervin-work/src/{lib,model,store}.rs   # Role.tools, MoveActor::Automation, board_rules and the cascade
crates/tervin-work/src/board_rules.rs   # NEW: a rule's words and pair, the order rules act in, the trip sentence
crates/tervin-app/src/work.rs           # ProposedTask.role_id, plan-gate refusal, LaunchPreview.pattern/tools, handoff proposal
crates/tervin-app/src/state.rs          # arbiter: tool-set check before Rules
crates/agent-runtime/src/claude/{normalize,hooks}.rs   # the name table; the hook's wording for a Role refusal
crates/agent-runtime/src/{acp/mod,handoff,runtime}.rs  # ACP words and wording; RefusedBy::Role; ArbiterDecision::Deny.role
crates/tervin-core/src/events.rs        # PermissionDenied.role
crates/tervin-app/tests/{board_tasks_and_the_plan_gate,task_launch,role_tools,board_rules,handoff_launch}.rs
ui/src/surfaces/{specs,board,settings}/, ui/src/components/LaunchModal.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Most of the 45 tasks wait on another spec, a review or the owner (tasks.md, 2026-11-17) | The spec composes 001, 002, 003, 005, 013, 027, 028 and 030 | Building their pieces here would be a second copy of each, which `CLAUDE.md`'s one-list rule forbids |
