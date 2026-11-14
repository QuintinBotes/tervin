# Feature Specification: Roles you can create, and that reach every surface drawing one

**Feature Branch**: `005-roles` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: `docs/superpowers/TODO.md:161` (the Roles form's four defects) and `:188-189` (what an unreachable Role cost, and the plumbing still open); design-parity finding 2, which is stale: the three `role_*` commands it said were missing landed in `bc99974` on 2026-09-19. Design lines are `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`, written `D:NNN`.

## Context

Every sentence here is true of the tree at `4a5c3a9`.

**A Role exists end to end, and is reachable.** `crates/tervin-work/src/model.rs:344-389`: `id`, `project_root`, `name`, `colour` (a free hex string, `:358-364`), `glyph: Option<RoleGlyph>` over the design's five (`:333-340`), `default_mode: ExecutionMode`, `instructions`, `handoff_rules`, `subagent_policy`, timestamps. Store: `save_role` `store.rs:2142`, `role` `:2197`, `roles` `:2224`, `tasks_using_role` `:2247`, `delete_role` `:2268`; `roles_project_name` is UNIQUE (`:232`); `tasks.role_id REFERENCES roles(id) ON DELETE SET NULL` (`:149`); schema 5. IPC: `crates/tervin-app/src/lib.rs:1186-1188` registers `work::role_list`, `role_save`, `role_delete` (`work.rs:1236-1259`), with refusals `empty_role_name`, `role_name_too_long` (60, `:2899`), `bad_colour` (hex of 3, 4, 6 or 8 digits, `:2945-2964`), `glyph_required` (`:2987-3009`), `no_such_role`, `role_name_taken` (`:3114`). TS: `ui/src/lib/api.ts:4652-4752`. Editor: `ui/src/surfaces/settings/roles.tsx`, held by sixteen claims in `settings.roles.dom.test.tsx`; host claims in `crates/tervin-app/tests/roles_and_what_a_delete_costs.rs`. A deleted Role unassigns its Tasks rather than being refused, and the editor states the prediction before and the count after (`api.ts:4690-4702`, `strings.ts:1809-1819`).

**A launch already carries a Role id.** `LaunchDraft.role_id` (`work.rs:3379`); the preview resolves it from the draft or the Task (`:3636-3640`) and fills `LaunchPreview.roles` from `board.roles(&task.project_root)` as `LaunchRole { id, name, colour, default_mode }` (`:3400-3405`, `:3645-3654`); a vanished Role is `launch_unmet` "The selected role no longer exists." (`:3694`). The modal draws a `Select` (`ui/src/components/LaunchModal.tsx:191-193`) and the absence sentence "No roles are defined in this project, so this launch records none. Settings → Advanced → Roles defines one." (`:189`).

**What is still open, located.**
1. *Instructions are stored and told to nobody.* `launch_prompt` writes "Role path: unavailable (roles are stored in the board database)" (`work.rs:3779`); `api.ts:4660-4667` and the note under the box (`roles.tsx:434-440`) say so. `.superpowers/sdd/2026-09-19-design-fidelity/review-roles-ipc.md:108-117` names the field fake parity until wired and says the Ledger's sealed prompt is then the record of what ran.
2. *The Thread's Role is window-only.* `ui/src/lib/store.ts:2630` `role?: { id; name } | null` is written by `ui/src/surfaces/board/useBoard.ts:513-536` from `roleNames` (`:380`), which holds only names this window watched a launch report (`:921-928`). `StoredThread` (`api.ts:2448-2468`) has no role, so a Thread from a previous or another window never has one. The comment at `useBoard.ts:363-365` ("the only command on this side that answers with a Role's name is `launch_preview`") predates `role_list`.
3. *The tile cannot draw even where a Role is known.* `ui/src/surfaces/terminal/useThreads.ts:485-489` and `ui/src/components/TerminalPane.tsx:4328-4335` test `role.id in ROLE_ICONS`, but a `RoleId` is minted (`work.rs:3090`, prefix `role_`, `TODO.md:183`) and is never a glyph name, and the link carries no glyph. `TerminalPane.tsx:4334` then draws `custom`, the stand-in R5 forbids (`store.ts:2621-2624`), and `useThreads.ts:489` draws `ROLE_WITHOUT_ONE` (`:137`, also `custom`) for every Thread with no Role. `ui/src/terminal/BlockHeader.tsx:171-178` draws tile and word only together; `RoleTile` (`icons.tsx:213`) is styled by `glow.css:1387-1410`, 24px, radius 7, filled in `currentColor` from `.glow-role-<glyph>` (`ui/src/design/glow/icons.tsx:152-168`).
4. *Four placeholders.* `ui/src/surfaces/agents/useAgents.ts:229` `ROLE_UNTIL_PHASE_3 = "custom"` drawn on every row (`:533`) with the profile's name as the role word (`:541`); `ui/src/surfaces/runs/RunTrace.tsx:26` "Role was not recorded on this Run; phase 5 adds role presentation."; `work.rs:924` in the trace export; `useBoard.ts:277-282` "The role avatar" absence on the Board card. `ui/src/surfaces/terminal/useFleet.ts:230` already reads `thread.role?.name`; `ui/src/surfaces/terminal/Composer.tsx:124-130` still says no `role_*` command is registered.
5. *The Run row has no Role.* `Run::canonical` seals `task_id` and `spec_hash`, each pushed name-and-count-tagged only when present so older rows keep their bytes (`crates/block-engine/src/run.rs:279-300`, `:349-431`), and block-engine's `SCHEMA_VERSION` went to 2 for those two columns because they are inside the seal (`crates/block-engine/src/store.rs:31-39`; `api.ts:1564-1598`). `attempt_launch` writes the row through `caused_by(task.id, approved_hash)` (`work.rs:3855-3859`) while `view.role_id` is in hand (`:3422`).
6. *The four form defects* (`TODO.md:161`): (a) the tile hint "was written before Tervin kept a shape" is keyed on `form.glyph === null` (`roles.tsx:376-380`), true for a new form; (b) an empty list draws the `Empty` control "New role" (`:194-211`) and the footer "New role" (`:324-338`); (c) "Roles" is the nav row (`useSettings.ts:186`) and the `Group` label (`roles.tsx:181`, `strings.ts:1804`); (d) `Field` labels (`:353-360`, `:393-401`, `:459-466`) beside `.meta` spans (`:364`, `:413`, `:423`, `:444`).

`ExecutionMode` has two arms, `single_agent` and `supervised_multi_agent` (`crates/tervin-core/src/work.rs:145-152`); the design's role modes are `plan`, `auto`, `ask` (D:477-481).

## Design authority

The design draws five fixed Roles, `ROLES` at D:476-481 (Planner `#5B8DEF` plan, Coder `#22D3EE` auto, Tester `#4ADE80` auto, Reviewer `#8B5CF6` ask, Custom `#B8BAC6` ask), with one colour and one glyph each, and no editor: the Settings page is ten panels (D:1421-1469) and none is Roles. User-defined Roles are the product's extension of that table and draw into the same slots.

| Slot | Design | When no Role is known |
|---|---|---|
| Launch modal "Agent role" | D:437-438: label 12.5/500 `--ink2`; a flex row, gap 6, of tiles `flex:1`, 44px, radius 8, column, gap 2: a 12px radius-4 swatch beside the label 12.5/500, and the mode word mono 10.5 `.06em` `--mut` under it. Selected: border `colour+"99"`, bg `colour+"14"`, ink; else `--bd`, `--mut` (D:1501). Toast on launch "Agent launched: Coder on <task>" (D:1531) | the product's absence sentence (`LaunchModal.tsx:189`) in the slot; a launch with no tile selected records none |
| Thread card | D:176: 24x24 radius 7, bg = role colour, 14px glyph ink `#0A0B0F` | no tile, no word (R5, `store.ts:2621-2624`; today `useThreads.ts:487-489` draws `custom` here, which FR-001 removes) |
| Block header | D:221-222: 18x18 radius 5 tile, role word mono 10.5 uppercase in the role colour | neither (`BlockHeader.tsx:170`) |
| Board card | D:132: 26px circle, first letter 12/600 in the role colour on `colour+"24"`, `title` = the Role's name | nothing in the slot; the absence row at `useBoard.ts:277-282` goes |
| `threadRow` icon | D:1280 `iconBg: role.color, icon: role.icon`; read by Agents (D:1309-1312), Runs (D:1337, `"run_T1  Coder"`), Overview (D:1289-1290) | no icon; the row's role word is "no role" |
| Mention row | D:716-717: tile in the role colour, detail "Coder, Running" | detail is the state word alone (`Composer.tsx:124-130`) |
| Graph node | D:1083, D:1154 fill `role.color+"26"`; inspector "Thread" row "CC Claude Code, Coder" (D:1052); Roles view (D:1141-1143) | spec 010 |
| Palette | D:1548 hint = the role label on "Open Thread, <name>" | no hint |

Reached through this spec's link and owned elsewhere: Specs proposed-task tiles (D:1325-1328, spec 012 US1), Review Changes tag and Verdict sub (D:1371-1377, spec 013), Overview Recent verdicts sub (D:1292-1294, spec 011), Ledger entries sub (spec 016 E9), the graph's Roles view and inspector "Default mode" row (D:1178, spec 010).

**Design gaps, composed here from the component sheet:** the Roles editor (no slot anywhere), a sixth or later Role (the design fixes five), a Role with no glyph, and the mode word's vocabulary.

## User Scenarios & Testing

### User Story 1 - The Role a Task launched under reaches its Thread, from the host (Priority: P1)

The host writes the Role onto the Thread row at launch, so every window and every later launch of the app draws it; the window-only link goes.

**Independent Test**: `crates/tervin-app/tests/task_launch.rs`: launch a Task with Role `tester` (glyph `tester`, colour `#4ADE80`) through `task_launch` against a real board file and a real temporary repository; read the Thread back through `threads_recent` and assert `role == { id, name: "tester", glyph: "tester", colour: "#4ADE80" }`; launch a Task with no Role and assert `role == null`.

**Acceptance Scenarios**:
1. **Given** a Role picked in the modal, **When** `thread://launched` arrives in a second window, **Then** that window's Thread card draws the tile and the word with no Board visit (`threads.card.dom.test.tsx`).
2. **Given** the Role is renamed after the launch, **When** the Thread is read again, **Then** it still carries the name it was launched under: the Thread row is a record, the Role row is what runs next (`review-roles-ipc.md:115-119`).
3. **Given** a Thread started from the composer, **Then** its row has `role: null` and no surface draws a tile, a word or `custom` for it.

### User Story 2 - The Agent role row, and the instructions are told to the agent (Priority: P1)

The modal draws the design's tile row from `LaunchPreview.roles`, and the chosen Role's `instructions` join the composed prompt the person reads before pressing Launch.

**Independent Test**: `launchmodal.dom.test.tsx`: a preview with two Roles draws two 44px tiles with swatch, name and mode word, the Task's own Role selected; pressing the other sends `roleId` in the draft; pressing the selected one clears it. `task_launch.rs`: a Role whose `instructions` are "Write tests first" produces a prompt containing `Role: tester` and that text verbatim, and the sealed row's `intent` carries the same bytes; a Task with no Role produces a prompt with the line `Role: none`.

**Acceptance Scenarios**:
1. **Given** zero Roles in the project, **Then** the slot draws the absence sentence and Launch is not blocked by it.
2. **Given** a Role deleted between preview and launch, **Then** the host answers `launch_unmet` "The selected role no longer exists." (`work.rs:3694`) and nothing starts.
3. **Given** the prompt in the modal, **Then** the Role's instructions are visible in it before consent, and `roles.tsx:434-440` says "Composed into the launch prompt you consent to; the Ledger's sealed prompt is the record of what ran."

### User Story 3 - The Run row records the Role (Priority: P1)

The sealed row gains `role_id` and `role_name`, inside the seal, for new rows only; the trace export and `RunTrace` draw them.

**Independent Test**: `crates/block-engine/src/run.rs` tests: a row with a role seals to different bytes than the same row without one; `a_row_carrying_neither_of_phase_threes_fields_seals_as_it_did_before_they_existed` (`:869`) still passes unchanged; a ledger file written before the columns verifies `intact`. `crates/tervin-app/tests/run_trace.rs`: the Markdown export of a launch under `tester` contains `Role: tester (role_…)` and an older row's export contains "No Role was recorded on this Run."

**Acceptance Scenarios**:
1. **Given** a launch under a Role, **When** the Role is later deleted, **Then** the Run row and its trace still name it.
2. **Given** a row written before this change, **Then** `RunTrace.tsx:26` reads "No Role was recorded on this Run." and nothing back-fills it.

### User Story 4 - Agents, the Board card and the well draw the Role (Priority: P2)

**Independent Test**: `agents.table.dom.test.tsx`: a Thread with `role` draws its glyph tile and name; one without draws no tile and the word "no role"; nothing in `ui/src/surfaces/agents` draws `custom` for a Thread with `role: null`. `board.dom.test.tsx`: a Task with `role_id` draws the 26px letter avatar titled with the name read from `roleList()`; one without draws nothing in the slot. `usethreads.test.ts`: a card's `role.icon` is the Thread's `role.glyph`, never derived from `role.id`.

**Acceptance Scenarios**:
1. **Given** a Role with `glyph: null` (written before schema 5), **Then** every surface draws its name and no tile, as `roles.tsx:223-233` already does.
2. **Given** a Role with the accent `#7C5CFF`, **Then** the Thread card tile, the Block header tile and word, the Board avatar and the mention tile are all drawn in `#7C5CFF`, and the row names the Role in words beside each (colour is never the only statement).

### User Story 5 - The Roles editor's four defects (Priority: P2)

**Independent Test**: `settings.roles.dom.test.tsx`: a new form's tile hint is "The shape and its colour are the design's; the accent is yours." and never mentions a shape kept before; an empty list draws exactly one "New role" control; the word "Roles" is a heading once on the section; every field label is drawn in the `Field` label register. The sixteen existing claims keep passing.

### Edge Cases
- Two Roles named alike in one project: `role_name_taken` (`store.rs:2174-2179`), unchanged.
- An accent of 3, 4 or 8 hex digits, which `bad_colour` accepts (`work.rs:2945-2964`): the design's alpha suffixes (`colour+"99"`, `"14"`, `"24"`, `"26"`, D:1501, D:805, D:1083) are applied as `color-mix(in srgb, <colour> N%, transparent)` at the byte's percentage (60, 8, 14, 15), the form `glow.css:18` already uses, never by string concatenation, which is invalid CSS for those lengths.
- A colour the swatch cannot draw: `bad_colour`, unchanged; the editor offers the glyph's design hex as the accent's default when a glyph is picked and the accent is still empty.
- A Role at the empty project root (pre-schema-5): offered in every project until saved from one (`strings.ts:1823-1824`), unchanged.
- More Roles than fit the 560px modal in one row: the tile row wraps; tiles keep 44px and `flex:1` with a 120px minimum so a name of sixty characters ellipsises rather than stacking.
- A Task whose `role_id` names a Role another project owns: `Store::role` is scoped (`store.rs:2197-2206`) and the preview says the Role no longer exists.

## Requirements

- **FR-001**: The Thread the host persists (`tervin_core::thread::Thread`, `crates/tervin-core/src/thread.rs:148`, stored as the `json` column of block-engine's `threads` table, `crates/block-engine/src/store.rs:403-411`) gains `#[serde(default)] role: Option<ThreadRole>`, `ThreadRole { id: RoleId, name, glyph: Option<RoleGlyph>, colour }`, written once by `task_launch` from the Role row at that moment and never updated. `RoleGlyph` moves from `crates/tervin-work/src/model.rs:333` to `crates/tervin-core/src/work.rs` beside `RoleId` and is re-exported from `tervin-work`, because `tervin-core` depends on no other crate and shared vocabulary lives there (CLAUDE.md, Layout). `StoredThread` (`api.ts:2448`) and `ThreadView.role` (`store.ts:2630`) take the same shape. `useBoard.ts:360-380`, `:513-536` and `:921-928` (`roleNames` and the link effect) are deleted in the same commit; `useThreads.ts:485-489` and `TerminalPane.tsx:4328-4335` read `role.glyph` and draw no tile when it or `role` is null, and `ROLE_WITHOUT_ONE` (`useThreads.ts:137`) is deleted.
- **FR-002**: The launch modal's Role control is the D:437-438 tile row over `LaunchPreview.roles`; pressing the selected tile clears `roleId`. The mode word is `default_mode` drawn as "single agent" or "supervised" (`roles.tsx:78-81`).
- **FR-003**: `launch_prompt` (`work.rs:3768-3789`) replaces the "Role path: unavailable" line with `Role: <name>` followed by the Role's `instructions` verbatim, or `Role: none`; the prompt is the one the modal shows and the sealed `intent` carries (`:3826`). `api.ts:4660-4667` and `roles.tsx:434-440` are rewritten to say so. See Decisions 1.
- **FR-004**: `Run` gains `role_id: Option<RoleId>` and `role_name: Option<String>`, each pushed into `canonical` after `spec_hash` behind its name and byte count only when present (`run.rs:375-430`'s mechanism), set by `attempt_launch` beside `caused_by`; `disclosure::run_row` withholds both as it withholds `task_id` (`api.ts:1587-1590`). The `runs` table gains the two columns and block-engine's `SCHEMA_VERSION` goes from 2 to 3 (`crates/block-engine/src/store.rs:31-39`), for the reason that comment gives: a field inside the seal makes an older binary report tampering, so it must refuse the file instead. `no_two_states_of_the_two_new_fields_seal_alike_however_the_values_are_chosen` extends to four fields. Constitution IV: a written plan and an adversarial review before the code, as the seal and the block-engine SQLite schema are changing.
- **FR-005**: `work.rs:924` and `RunTrace.tsx:26` draw the recorded Role or "No Role was recorded on this Run."; the "phase 5" sentences are deleted with their replacement.
- **FR-006**: `useAgents.ts:229` and `:533` go; `AgentRow.role` is `view.role?.glyph ?? null`, `roleWord` is `view.role?.name ?? t("agents.role.none")`, and `agents.role.why` / `agents.role.none.why` (`strings.ts:775-777`) say the Role is the one the launching Task was given, or that the Thread was not launched from a Task with one. The profile's name stays in `agent` (`:534`).
- **FR-007**: The Board card draws D:132 from `task.role_id` joined to `roleList()` read beside `taskList()`; the "The role avatar" row leaves `useBoard.ts:277-282`.
- **FR-008**: One colour per Role, the accent: `RoleTile` and `RoleIcon` take `colour` and fill the tile with it; `.glow-role-<glyph>` becomes the default the editor offers for a new Role's accent when its glyph is picked. `settings.roleForm.hint` (`strings.ts:1807-1808`) changes to say the shape is the design's and the colour is the Role's.
- **FR-009**: The four form fixes in Context item 6, one claim each in `settings.roles.dom.test.tsx`.
- **FR-010**: The Roles panel is drawn with the D:280-283 section wrapper (title "Roles", count chip = Roles listed, action "New role") and D:284-299 rows (`hasIcon` tile in the accent, `main` name, `sub` "<mode> · <first line of instructions>" or "no instructions", `meta` the held line of `strings.ts:1809`), inside whatever page shape spec 016 gives Settings. The editor is a sheet composed from `Field`, `ChoiceRow` and `Button` as today.
- **FR-011**: `Composer.tsx:124-130` is rewritten to the fact: a row draws the tile and the detail "<Role>, <state>" where the Thread has a Role.
- **FR-012**: The two `threadRow` slots this spec's table names and no FR above draws: a palette Thread row (`CommandPalette.tsx`; geometry is spec 016 A5) takes the Role's name as its hint (D:1548) where the Thread has one, and the chord or nothing otherwise; a Runs row grouped by Thread (spec 016 E10) reads `run_<id>  <Role name>` (D:1337) from the Thread record and `run_<id>` alone where there is none. Claims in `palette.ranking.dom.test.tsx` and `runs.dom.test.tsx`.

### Key Entities
- **Role** (`model.rs:344-389`): unchanged columns. `colour` is now the one colour the Role is drawn in.
- **Thread role record** (new, FR-001): `{ id, name, glyph, colour }` snapshotted at launch.
- **Run** (`run.rs:242-301`): plus `role_id`, `role_name`, sealed.
- **LaunchRole** (`work.rs:3400-3405`, `api.ts:5172-5177`): plus `glyph`, so the modal's tile can draw it.

## Success Criteria

- **SC-001**: `git grep -n 'ROLE_UNTIL_PHASE_3\|phase 5 adds role\|Role attribution is absent\|Role path: unavailable\|ROLE_WITHOUT_ONE' crates ui/src` returns nothing.
- **SC-002**: A Task launched under a Role draws that Role's tile, word and colour on the Thread card, the Block header, the Agents row, the Board card, the mention row and the graph node, in a window that did not perform the launch, with no change to `useFleet.ts:230`.
- **SC-003**: `cargo test -p block-engine` proves a pre-change ledger verifies `intact` and a role-bearing row seals differently from a bare one; `cargo test -p tervin-app --test task_launch --test run_trace --test roles_and_what_a_delete_costs` is green.
- **SC-004**: The sealed prompt of a launch under a Role contains the Role's instructions; the modal showed the same bytes before consent.
- **SC-005**: `TODO.md:161` is closed in the commit that lands FR-009, with the four claims named.

## Assumptions

- Handoff rules and subagent policy stay text that nothing reads (`model.rs:375-386`); enforcing them is spec 012 (FR-002 role tool sets, edge case on subagent policy). A per-Role default agent is not a column here: spec 002 says a Role carries no agent and leaves whether it should to spec 012 (`specs/002-agent-routing/spec.md:98`).
- The graph's Roles view, which folds Threads by this record and draws no node for a Thread without one (R5), is spec 010 US4; its four fixed nodes (D:1141) become one per project Role there.
- `role_list`'s per-Role usage query is cheap enough for the Board to read beside `task_list` (`work.rs:3019-3021`); if a board proves otherwise, a `role_names` command is the smaller change than a second cache.
- Spec 016 owns the Settings page's shape; FR-010 names the panel's rows and nothing about where the page puts it.

## Changes outside this repository

None.

## Decisions for the owner

1. **Instructions into the prompt (FR-003) overturns R14.** R14 kept the prompt to the section 7 whitelist and a role *path*. The honest choices are to compose the text into the consented prompt (this spec) or to delete the field from the editor; keeping a field that changes nothing is the fake parity `review-roles-ipc.md:108-113` named. Default here: compose.
2. **One colour (FR-008) overturns the editor's two-colour split** (`roles.tsx:12-15`, held by `draws_the_design_tile_for_a_role_that_has_one_and_the_users_accent_beside_it`). The design has one `role.color` per Role (D:476-481) and draws it on the tile, the word, the avatar and the node; two colours would put a cyan tile beside an orange word on one Block header. Default here: the accent is the colour; the glyph is the shape.
3. **The mode word.** D:477-481 and the inspector's "Default mode" (D:1178) draw `plan`, `auto`, `ask`, a permission posture; the Role stores an `ExecutionMode`. This spec draws `default_mode` and adds no posture column; a posture per Role is a Rules-engine change (spec 006) and needs its own plan. [NEEDS CLARIFICATION: is a per-Role permission posture wanted, and if so does it live on the Role or on the launch?]
4. **Design-file defects to fix in Claude Design, not deviations:** no Roles editor anywhere; `ROLES` is a fixed five, so a sixth Role has no fixture; the Roles view omits `custom` and always draws four nodes (D:1141-1143); the launch tile row has no "no role" state though a Task may launch without one.
