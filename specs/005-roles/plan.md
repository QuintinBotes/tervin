# Implementation Plan: Roles you can create, and that reach every surface drawing one

**Branch**: `005-roles` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/005-roles/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`).

## Summary

A Role is stored, edited and picked at launch today, and then it goes nowhere: the agent is not told
its instructions, the Thread row does not carry it, the sealed Run does not record it, and the
surfaces that would draw it either draw a placeholder or the wrong glyph. This plan closes the path
from the Role row to everything downstream, in this order: the Role's instructions go into the
composed prompt (owner decision of 2026-11-14), the Role is snapshotted onto the persisted Thread at
launch, the sealed Run gains `role_id` and `role_name` inside the seal, and then each surface reads
those records instead of a window-only map.

Three of those changes touch protected areas: the ledger's seal and block-engine's SQLite schema
(US3), and two reshaped IPC payloads (`threads_recent` and `thread://launched` gain `role`;
`launch_preview`'s `LaunchRole` gains `glyph`). One `review-gate.md` covers all three, written and
reviewed before any of that code (T003).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript 6 and React 19.2 for the UI.

**Primary Dependencies**: none new.

**Storage**: block-engine `SCHEMA_VERSION` 2 to 3 for two new `runs` columns inside the seal
(`crates/block-engine/src/store.rs`, the comment above `SCHEMA_VERSION` gives the reason a sealed
field forces a bump). The Thread's role rides in the existing `json` column of block-engine's
`threads` table with `#[serde(default)]`, so no column is added for it. The board schema (tervin-work,
5) is unchanged.

**Testing**: `cargo test --workspace --no-fail-fast` (real board file, real temporary Git repository
in `crates/tervin-app/tests/task_launch.rs`; real SQLite in `run_trace.rs` and `run.rs` tests);
`pnpm exec vitest run --maxWorkers=4` for the surfaces.

**Target Platform**: macOS.

**Constraints**: the honesty rule (no `custom` glyph drawn for a Thread that has no Role, R5); the
consent rule (the instructions reach the agent only inside the prompt the person reads before
Launch); colour is never the only statement of a Role (a word beside every tile).

**Scale/Scope**: about 6 Rust files, 14 UI files, 3 documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Placeholders that draw `custom` or the profile name as the role word are deleted; a Thread with no Role draws nothing and says "no role" in words where a row needs one. |
| II Real-thing testing | Pass | Host claims run `task_launch` against a real board file and a real repository; the seal claims run against real SQLite and a ledger file written before the change. |
| III Consent | Pass | The Role's instructions are composed into the prompt the modal already shows in full (`LaunchModal.tsx`, "Prompt sent to the agent"), so the bytes consented to are the bytes sent and sealed. |
| IV Gate integrity | Pass with required review | Seal, block-engine schema and two IPC payloads change: T003 writes `review-gate.md` and runs the adversarial review before T007, T008, T010, T011, T014 and T015. |
| VII One list | Pass | `RoleGlyph` moves to `tervin-core` beside `RoleId`, so the Thread record and the Role row share one vocabulary. |
| VIII Smallest change | Pass | No new command. The Board reads `role_list`, which exists, beside `task_list`. |

## Spec claims checked against the tree

Verified (by symbol, at `baa2418`): the Role model and store functions (`crates/tervin-work/src/model.rs`
`Role`, `RoleGlyph`; `store.rs` `save_role`, `role`, `roles`, `tasks_using_role`, `delete_role`, index
`roles_project_name`, `ON DELETE SET NULL`); the refusal codes in `crates/tervin-app/src/work.rs`
(`empty_role_name`, `role_name_too_long`, `bad_colour`, `glyph_required`, `no_such_role`,
`role_name_taken`); `role_list`, `role_save`, `role_delete` registered in `lib.rs`; `LaunchDraft.role_id`;
"The selected role no longer exists."; `ExecutionMode` in `crates/tervin-core/src/work.rs`; both seal
tests named in the spec exist in `crates/block-engine/src/run.rs`
(`a_row_carrying_neither_of_phase_threes_fields_seals_as_it_did_before_they_existed` and the
`no_two_states_of_the_two_new_fields_seal_alike...` test); every test file the spec names exists.

### Already built

- **The launch preview shows the whole composed prompt.** `LaunchPreview.prompt` is drawn in full
  under "Prompt sent to the agent" (`ui/src/components/LaunchModal.tsx`). The owner's decision that
  "the launch preview shows the whole composed prompt" needs no new work; only the Role's text is
  missing from that prompt.
- Nothing else in the spec is built. US1 to US5 and FR-001 to FR-012 are unbuilt.

### Where the spec is wrong or stale

1. `Composer.tsx` (the comment the spec cites at `:124-130`) says no `role_*` command is registered.
   That is false since `bc99974`: `role_list`, `role_save` and `role_delete` are registered. FR-011's
   rewrite is still right; its premise is older than the spec says.
2. FR-001 names two sites that test `role.id in ROLE_ICONS` (`useThreads.ts`, `TerminalPane.tsx`).
   There is a third, `ui/src/surfaces/terminal/useComposer.ts`, which the mention row reads. T009
   covers all three.
3. `ui/src/surfaces/terminal/useFleet.ts` reads `thread.role?.name` as SC-002 says, but its comment
   above that read is stale (it still describes the window-only link). T009 corrects it.
4. The "phase 5" sentence in `RunTrace.tsx` is asserted by `ui/src/surfaces/runs/runs.dom.test.tsx`;
   FR-005 must change that test, which the spec does not say.
5. `docs/superpowers/TODO.md` line numbers moved: the four form defects are now the entry near `:222`,
   the cost note near `:250`. SC-005 means those entries.
6. FR-010 places the editor "inside whatever page shape spec 016 gives Settings". Spec 048 has since
   decided that shape: Settings is one page of seven sections and Roles sits in **Advanced**
   (048 T091). FR-010's section wrapper (D:280-283) is drawn in 048's row form instead.
7. FR-012's Runs row "grouped by Thread (spec 016 E10)": spec 048 puts Runs in History as a tab with
   no grouping. Once US3 lands, a Run row carries `role_name` itself, so the row can read
   `run_<id>  <Role>` from the Run and needs no Thread grouping (T028).
8. The design's surfaces the spec maps (top-bar chip, `threadRow` on Overview, the graph node) move
   under 048: Overview is removed, the graph dock opens from the palette (048 T054, T098). The graph
   node remains spec 010's.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Launch modal Agent role tile row | `LaunchModal` on Dialog (048 T067) | 4 |
| Thread card, pane header, Block header tile and word | Terminal, pane header and card restyle (048 T041, T045) | 3 |
| Mention row in the composer | Composer (048 T052) | 3 |
| Palette Thread row hint | Palette on Command (048 T031) | 2 |
| Agents rows | Agents redraw (048 T063) | 4 |
| Board card avatar | Board redraw (048 T060) | 4 |
| Runs row and `RunTrace` | History, Runs tab (048 T080) | 6 |
| Roles editor | Settings, Advanced (048 T091) | 6 |

`RoleTile` and `RoleIcon` live in `ui/src/design/glow/icons.tsx`, which 048 retires in phase 8. The
tile this spec needs is written once in `ui/src/design/tervin/` (048's home for custom components)
and every slot above reads it.

## Open questions

Decision 1 of the spec (instructions into the prompt) was decided by the owner on 2026-11-14:
compose, and the preview shows the whole prompt. The rest:

- **Q1 (spec Decision 2)** One colour per Role, the accent, overturning the editor's two-colour
  split held by `draws_the_design_tile_for_a_role_that_has_one_and_the_users_accent_beside_it`.
  Default: one colour; the glyph is the shape. T024.
- **Q2 (spec Decision 3)** A per-Role permission posture (`plan`, `auto`, `ask`). Default: none; the
  mode word draws `default_mode` as "single agent" or "supervised". A posture would be a Rules-engine
  change and its own plan. T027.
- **Q3** Whether the 048 design draws a Role anywhere at all. The pack (`specs/048-redesign-shadcn/design/`)
  was not read for Role slots while planning. Default: every slot in the table above is composed in
  048's vocabulary from the D: lines the spec cites, and each one is listed in 048's `seen.md` as
  composed rather than drawn.

## Project Structure

### Documentation (this feature)

```text
specs/005-roles/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-core/src/work.rs          # RoleGlyph moves here; ThreadRole
crates/tervin-core/src/thread.rs        # Thread.role
crates/tervin-work/src/model.rs         # re-export RoleGlyph
crates/block-engine/src/run.rs          # Run.role_id, role_name, canonical
crates/block-engine/src/store.rs        # SCHEMA_VERSION 3, runs columns
crates/tervin-app/src/work.rs           # launch_prompt(role), LaunchRole.glyph, attempt_launch, trace export
crates/tervin-app/src/disclosure.rs     # run_row withholds role fields
crates/tervin-app/tests/{task_launch,run_trace}.rs
ui/src/lib/{api,store,strings}.ts
ui/src/design/tervin/RoleTile.tsx       # new, one colour
ui/src/surfaces/{board,agents,terminal,runs,settings}/...
ui/src/components/{LaunchModal,CommandPalette,TerminalPane}.tsx
ui/src/terminal/BlockHeader.tsx
docs/ARCHITECTURE.md, docs/superpowers/TODO.md
```

## Protected changes, exactly (2026-11-19, against `42145c00`)

Re-read on the tree that holds specs 012, 030 and 048 (phases 1 to 8). What moved since this plan
was written: 048 deleted `ui/src/design/glow/`, so the Role glyphs are `ui/src/design/tervin/roles.tsx`
and its header says "The theme has no role hues, so a role is told apart by its glyph and by the
name a caller draws beside it, never by colour"; `RunTrace` is `ui/src/design/tervin/Runs.tsx`; the
launch modal's Role control is a `Picker` (`LaunchModal.tsx`, "Role recorded on the Task"). Spec 012
added `Role.tools` (stored, not enforced) and a Role on a proposed row. The owner's carried
decision 13 is settled: instructions go into the prompt and the preview shows the whole of it.

**Narrowed from the spec, to touch fewer protected surfaces.** No board schema change: nothing here
needs one. **No block-engine schema change and no change to the seal**: FR-004's two sealed columns
and `SCHEMA_VERSION` 2 to 3 are replaced by one key inside the `intent` the row already seals (part
C), the precedent `isolation_detail` set for 008. That keeps every older build able to open and
verify the ledger, and keeps this spec off the step other specs in flight may take. What it gives
up: a Run cannot be filtered by Role in SQL, and nothing asks to. The two IPC changes the spec
named stay, and one is added (`Trace.role`).

### Part A. `Thread.role`, on `threads_recent` and `thread://launched`

1. `tervin-core`: `RoleGlyph` moves from `crates/tervin-work/src/model.rs` to
   `crates/tervin-core/src/work.rs` beside `RoleId` and `ToolKind`, same five snake_case words,
   re-exported from `tervin-work` so every import compiles unchanged (T001). New
   `ThreadRole { id: RoleId, name: String, glyph: Option<RoleGlyph>, colour: String }` (T002).
2. `tervin_core::thread::Thread` gains `#[serde(default)] pub role: Option<ThreadRole>`, `None` from
   `Thread::new`. It rides in block-engine's existing `threads.json` column; no column, no step.
   `set_thread_state` writes with `json_set` on two paths and leaves it alone. A row written before
   the field reads back `None`.
3. Written once, by `task_launch` only: `attempt_launch` returns the `ThreadRole` it launched under
   (from the Role it re-read, part B item 3) on `LaunchAttempt`; `register_launched_thread` takes
   `role: Option<ThreadRole>`, sets it on the `Thread` it persists, and adds `"role"` to the
   `thread://launched` payload. `thread_start` (the composer) passes `None`. Nothing updates it
   afterwards: a Role renamed or deleted later leaves the Thread's record as launched (spec US1
   scenario 2).
4. Not disclosed: `disclosure::thread_row` is field by field and gains nothing, for `run_row`'s
   reason (a Role id is this machine's board bookkeeping).
5. Webview: `StoredThread.role?` and `ThreadLaunched.role?` in `ui/src/lib/api.ts`, both
   `ThreadRole | null`; `ThreadView.role` takes that shape; `loadRecentThreads` and the
   `thread://launched` handler in `App.tsx` copy it. The board's window-only link (`roleNames` and
   its effect in `useBoard.ts`) is deleted in the same commit, and `LaunchModal.onLaunched` stops
   reporting a Role.
6. An older build that rewrites a whole Thread row (`upsert_thread`) drops the key; this build's
   only whole-row writers are the launch and the composer's start, both before any older build
   could hold the row. What that loses is a word on a card, drawn as "no role", never a wrong one.

### Part B. The Role in the composed prompt, bound to the preview

1. `launch_prompt` (`work.rs`) takes `Option<&Role>`: the line "Role path: unavailable (roles are
   stored in the board database)" becomes `Role: <name>`, then, where the Role's `instructions`
   are not empty, a line `Role instructions:` and the text verbatim; with no Role, `Role: none`.
   Nothing else in the prompt moves.
2. `preview_launch` resolves the Role it already resolves (`role_id`, from the draft or the Task,
   checked against `board.roles(&task.project_root)`), passes it to `launch_prompt`, and retains a
   copy in `PreparedLaunch` (private, never serialized). The modal draws `LaunchPreview.prompt` in
   full under "Prompt sent to the agent", so the instructions are read before consent.
3. `attempt_launch`, before the Ledger row and before the claim, where the retained preview named a
   Role: re-reads it with `board.role(&task.project_root, id)`. Gone: `launch_unmet` "The selected
   role no longer exists." and nothing starts. Present but its name, instructions, glyph or colour
   differ from the retained copy: `stale_preview` "The Role <name> changed since this preview.
   Preview again." and nothing starts. Otherwise the prompt is composed from the retained copy, so
   the bytes sent and sealed are the bytes the person read (the port line excepted, which already
   differs where the preview says "allocated at launch").
4. Consent argument: the text is the person's own, written in Settings, stored in the board file,
   and shown in full in the modal before Launch; it is sent only inside that prompt, only to the
   agent the person launches, and sealed as the Run's `intent`. No new path sends anything.

### Part C. The Role on the Run, inside the sealed `intent`

1. `attempt_launch`'s `intent` JSON gains `"role": "<name>"` where the launch had a Role, and no
   key otherwise, so a launch with none writes the shape it wrote before. The name only: the id is
   board bookkeeping, and `disclosure::run_row` serves `intent` verbatim while it withholds
   `task_id` for that reason. The name is already in the sealed prompt (part B), so the key adds
   nothing a reader of the row could not already see.
2. `Trace` (`run_trace`) gains `role: Option<String>`, read from the sealed intent's `role` key by
   `read_run_trace`, one parser for the two readers. `render_run_trace_markdown` writes
   `Role: <name>.` or "No Role was recorded on this Run.", replacing "Role attribution is absent from
   Run records; roles belong to phase 5."; `RunTrace` draws the same. A deleted Role is still named,
   because the row is the record.
3. Unchanged: `Run`, `Run::canonical`, `runs` columns, block-engine `SCHEMA_VERSION` (2). The
   pre-change ledger tests (`a_ledger_written_before_these_columns_existed_still_verifies`) are
   untouched by construction.

### Part D. `LaunchRole.glyph` on `launch_preview`

`LaunchRole` gains `glyph: Option<RoleGlyph>` (null for a Role written before schema 5), so the
modal can draw a Role's glyph beside its name. Additive; `api.ts`'s `LaunchRole` gains `glyph`.

### Round 1 (`reviews/ipc-round1.md`) and what round 2 asks

Round 1 said GO on part D and NO-GO on A, B and C. Each finding, and the amendment:

- **A2 (P2), the Graph draws the live Role's glyph beside the launched name.** `deriveFleet`
  (`ui/src/surfaces/graph/fleet.ts`) joins `thread.role.id` to the live `roles` list. Amended: the
  node's glyph is `thread.role.glyph`, the snapshot, in the same commit as the `ThreadView.role`
  type; the live list is no longer read for it, so a renamed, re-glyphed or deleted Role leaves the
  node as it was launched.
- **A3 (P3), two whole-`Thread` window payloads.** `threads_list` (registered, no `invoke()` caller
  that draws it) and `thread://observed` serialize `Thread` directly. Both go to the window only,
  inside the trust boundary; an observed Thread is built by `Thread::new` and carries `role: null`.
  Nothing outside the window is served the field.
- **B1 (P2), a delete between the re-read and the claim; B2 (P2), a delete between the claim and
  the finish.** Amended: no separate re-read. The claim is the cutoff and the binding, as it already
  is for the Task and its criteria: `Store::claim_task_launch` takes the retained `Option<&Role>`
  and, inside its immediate transaction, after `refuse_a_later_stamp` (012's rule for every Role
  read), refuses when that Role is no longer a row in the Task's project ("The selected role no
  longer exists.") or differs from the retained copy in name, instructions, glyph or colour ("The
  Role changed after preview. Open a fresh launch preview."), with the code its sibling refusals
  already answer. Nothing is claimed, checked out or started. `finish_task_launch` writes
  `role_id = (SELECT id FROM roles WHERE id = ?)`, so a Role deleted after the claim leaves the Task
  with none, the state `ON DELETE SET NULL` gives a Role deleted a moment later, instead of failing
  the finish under a running agent (a defect today: a Role deleted between preview and finish fails
  it now). The Thread and the Run keep the name it was launched under; the agent was told the text
  the person read.
- **B1 (P2), a collapsed prompt replaced by an automatic refresh.** Amended: `LaunchModal` draws the
  prompt in full with no `<details>`, so it cannot be collapsed; a preview that refreshes redraws
  it, and the text Launch sends is the text on screen.
- **B3 (P2), the prompt reaches an MCP or ctl reader.** True before this spec: `disclosure::run_row`
  serves `intent` verbatim, and a task launch's intent carries its whole prompt (criteria text, a
  Send-back note) while `Wider::PromptText` is off. Amended, in its own commit before the prompt
  change: `run_row` takes `&Disclosure`; a row with a `task_id` whose intent parses as an object
  with `kind` `task_launch` is served with `prompt` replaced by `withheld(prompt,
  Wider::PromptText)` unless that setting is on. `ctl` already holds a `Disclosure`; the MCP server
  reads `Disclosure::from_store(store)`. Every other row is served as before.
- **B3 (P2), the format.** Amended: `Role: "<name>"`, the name as a JSON string (quoted, escaped,
  one line), or `Role: none` bare, which no quoted name can equal. The instructions go last in the
  prompt, after the Send-back note, under the line `Role instructions (verbatim, to the end of this
  prompt):`, where nothing follows them that their text could imitate. The trace export writes the
  name the same way: `Role: "<name>" (recorded at launch).`.
- **C2 (P3)** accepted as stated: the key names the Role a reader of the row could already read in
  the prompt; with the prompt withheld (B3) it is the label, as `task_title` is for a Thread.
- **C3 (P2), an old Block Run whose intent is that JSON as text.** Amended: `Trace.role` is read only
  from a row carrying a `task_id` (in this build only `attempt_launch` attaches one, through
  `caused_by`) whose intent parses as an object with `kind` `task_launch` and a string `role`.

### Round 2 (`reviews/ipc-round2.md`) and what round 3 asks

Round 2 said GO on parts A and D, and NO-GO on B and C. Closed there: A2, A3, B1 (the delete before
the claim), B2, C2, C3; N1 and N3 held. Open, and the amendment for each:

- **B1 (P2), a refresh that changes the prompt under a person who read the earlier one.** Amended
  in `LaunchModal`: it remembers the prompt of the preview it is showing for a draft. When a preview
  arrives for the *same* draft (a refresh nobody asked for, such as the one after the opening docker
  read) and its prompt differs, that preview is not launchable: Launch says "The prompt changed
  after this preview was drawn. Read it again before launching.", and a "Read the new prompt" button
  beside the sentence brings the prompt into view and clears the hold. A preview for a draft the
  person changed is drawn as today; a change of field also clears a hold. This covers every part of
  the prompt, so the same race with criteria or a title edited in another window closes with it.
- **B3 (P2), the launch error echoing the prompt.** Amended: for an eligible task-launch row,
  `run_row` withholds `error` as it withholds `prompt`, with `withheld`'s length-and-setting shape:
  `prompt` under `Wider::PromptText`, and `error` served only when both `PromptText` and
  `AgentMessages` are on (an adapter's message can carry either), otherwise withheld naming the
  first of the two that is off. `kind`, `base`, `base_sha`, `mounts`, `isolation_detail` and `role`
  are served as before; other rows keep their bytes.
- **N2 (P2), a legacy Role bound to another project between claim and finish.** Amended: the finish
  writes `role_id = (SELECT id FROM roles WHERE id = ?1 AND project_root IN (?2, ''))` with the
  Task's own `project_root`, the scope `Store::role` uses, so a Role no longer this project's
  resolves to none.
- **N4 (P2), Markdown in a Role's name.** Amended by narrowing: the trace export's prose never prints
  the name. It says "A Role was recorded at launch; its name is `role` in the record below." or "No
  Role was recorded on this Run.", and the name appears only inside the fenced JSON record, where
  serde escapes it as data. The window's `RunTrace` draws it as React text. In the prompt, the tail
  after `Role instructions (verbatim, to the end of this prompt):` is the instructions, whatever
  they say, which is what that line states.

### Round 3 and the cap (`reviews/ipc-round3.md`)

Round 3 said GO on parts A and D and NO-GO on B and C, on one shared finding (R2, P2): an image
agent's `--version` line, sealed as `isolation_detail.agent_in_image` in a task launch's intent, is
served to MCP and ctl readers, so a disclosure fix that withholds `prompt` and `error` still leaves
a route for text equal to a Role's instructions. Every other round 2 finding closed. At the cap, by
the rule that a review that does not converge takes the feature out rather than adding mechanism:

- **Built: parts A and D.** One change to A, because the re-read it named is part B's: the Thread's
  record is the Role the preview resolved and the person consented to, retained in
  `PreparedLaunch`, as part A item 3 otherwise says.
- **D1, deferred: part B** (the Role's instructions in the prompt, the claim's binding of the Role,
  the modal's hold on a changed prompt, `run_row` withholding a launch's prompt and error). Owner
  decision 13 stands and is not built. What unblocks it: issue #254 (`run_row` serves a task
  launch's whole intent, prompt, error and image probe output, to outside readers while prompt text
  is withheld; pre-existing), closed first, then a re-plan from round 3 with the amendments above.
  The prompt keeps saying "Role path: unavailable", and the Roles editor keeps saying the text is
  read by nothing, which stays true.
- **D2, deferred: part C** (the Role's name in the sealed intent, `Trace.role`, the trace export
  and `RunTrace`), for the same blocker. The trace export and `RunTrace` keep their sentences that
  no Role is recorded on a Run.
- **D3, filed: issue #255**, the finish's foreign-key failure on a Role deleted between preview and
  finish (pre-existing; round 1 B2), whose fix is part B's.

### Not built here, and why

- FR-008 and T024 (one colour per Role, the tile filled in the accent): 048 removed role hues from
  the theme, and the owner question (spec Decision 2) is open. Tiles stay neutral; every Role is
  named in words beside its glyph.
- FR-002's D:437 tile row with swatches: the same colour question, and 048 drew a `Picker` there.
  The Picker rows gain the glyph (part D).
- T027 (a per-Role permission posture): owner, and a Rules-engine change.
- T029 (graph node): spec 010.

## Complexity Tracking

No violations to justify. The schema bump is the mechanism the seal already requires for a sealed
field, not a new one.
