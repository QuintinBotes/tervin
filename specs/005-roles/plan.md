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

## Complexity Tracking

No violations to justify. The schema bump is the mechanism the seal already requires for a sealed
field, not a new one.
