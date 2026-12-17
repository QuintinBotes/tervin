# Review round 1: spec 005 T010-T017, T023, T028, T029 (the one review)

One read-only Codex review (`gpt-6.3-astra`, reasoning high) of the built diff, before commit:
the ledger seal and block-engine schema (Run.role_id, Run.role_name, schema 4) and the IPC
change (`role_id: ""` in a launch draft reads as no Role). Verdict: NO-GO. The brief it was given
asked about seal collisions, old rows verifying, positional reads, adoption, the launch binding, the "" draft and disclosure; its answer follows the resolution table.

## Resolution

| # | Finding | Rating | Introduced? | What was done |
|---|---|---|---|---|
| 1 | A same-draft preview refresh can carry a Role's loosened permission level (plan to as_rules, edited in another window) without holding Launch, because `LaunchModal` compares only the prompt | P1 | Pre-existing (the modal's comparison and the claim's check are older than this change) | Not fixed here; listed for the coordinator with its input |
| 2 | A Role name holding a NUL is saved and previewed, then the launch is refused by `launched_as` | P2 | Introduced | Fixed: `role_save` refuses it (`role_name_unrecordable`); test in `roles_and_what_a_delete_costs.rs` |
| 3 | A schema-3 Tervin already holding the file open when this build upgrades it verifies a Role row without the two fields and reports the ledger broken at that row (a false alarm; no corruption) | P2 | Introduced for Role rows, by the design the brief chose (sealed columns); the same class phase 3's `task_id` took at schema 2 | Kept: a version stamp cannot reach a process that already opened the file, and the only way round it is plan.md part C's key in the sealed intent, which the brief replaced with columns. Listed for the coordinator. The weak test was renamed to say what it asserts |
| 4 | The palette's Open Thread did not load a stored Thread's events or clear a Role filter that hides it | P2 | Introduced | Fixed: opens as the Agents row does and clears that filter; asserted in `a_thread_row_names_its_role_as_its_hint` |
| 5 | Role tiles lost the mode and level words as the accessible description the picker gave | P2 | Introduced | Fixed: `aria-describedby` to the tile's mode line; asserted in `two_roles_draw_two_tiles_with_a_swatch_a_name_and_a_mode_word` |
| 6 | Long-name truncation ineffective (`items-start`) | P3 | Introduced | Fixed: the column stretches; `text-ellipsis` (the old system's `truncate` is refused by `tailwind-usage.test.ts`) |
| note | Clearing the Role persists `tasks.role_id = NULL` | n/a | Behaviour of the existing write-back, which the slot's caption "Role recorded on the Task" states | Comments now say so |
| note | The PR draft embeds the trace Markdown, so a launch's `role_id` and `role_name` reach a PR body the person reviews before Create | n/a | Introduced, user-reviewed | Kept; listed under small |

## The review's answer

## Findings

**P1 — An automatic preview refresh can weaken a Role's permission level without renewed consent. Already present.**

[LaunchModal.tsx:157–163](ui/src/components/LaunchModal.tsx#L157) compares only the prompt when replacing a preview for the same draft. The permission level is outside that prompt.

Concrete input:

1. Preview a worktree launch under `Reviewer`, with permission `plan` and instructions `Review the patch`.
2. While the opening Docker probe is outstanding, another window changes that Role's permission to `as_rules`, leaving its name and instructions unchanged.
3. The probe completes and refreshes the preview. The prompt is identical, so Launch remains enabled.
4. Launch using the replacement ticket. The agent receives `as_rules`.

The claim-time check accepts this because the replacement preview already contains the weaker permission. The original ticket would have retained `plan`. Include the resolved Role identity and effective permission in the same-draft consent comparison.

**P2 — A valid saved Role can produce a launchable preview that submission refuses. Introduced.**

[work.rs:4226–4245](crates/tervin-app/src/work.rs#L4226) accepts a Role name containing a NUL. For example, submit an otherwise valid `role_save` draft with JSON name `"te\u0000ster"`.

The board stores it, and the preview safely escapes it into the prompt. Submission then fails with `refused_cause` at [work.rs:5942–5947](crates/tervin-app/src/work.rs#L5942), because `launched_as` receives the original string.

This happens after the Git fetch, before the claim, checkout, agent start and ledger append. There is no partially recorded launch. Reject NUL at Role save and surface an unmet preview for existing invalid Roles.

**P2 — An already-running schema-3 build falsely reports ledger tampering. Introduced for Role rows.**

[store.rs:47](crates/block-engine/src/store.rs#L47) and [run.rs:479–486](crates/block-engine/src/run.rs#L479).

Concrete input: keep schema 3 open on the supplied three-row fixture, upgrade it through a second process, then append sequence 4 with `role_id = "role_t"` and `role_name = "tester"`.

The old verifier omits both columns and reports `Broken` at sequence 4. The version guard runs on opening and migration, so it cannot protect an existing handle.

The old writer can still append sequence 5 correctly. Its omitted columns become NULL, it chains from the stored hash, and the database trigger advances the head. Schema 4 verifies the resulting chain. This is a false integrity alarm, with no demonstrated corruption.

A schema-3 build opening the upgraded file later correctly refuses it. The new test named `a_schema_four_file_is_refused_by_a_binary_that_knows_three` only asserts constants. It does not exercise that interaction.

**P2 — The palette's Open Thread action can display an empty or unrelated view. Introduced.**

[CommandPalette.tsx:715–725](ui/src/components/CommandPalette.tsx#L715) calls `setActiveThread` and `setSurface` directly.

Concrete inputs:

- Restart with a completed Thread containing recorded events. Open it through the palette before visiting Graph. The stored row has no loaded events, and `setActiveThread` never loads them.
- Filter Agents to Tester through Graph, then open a Coder Thread through the palette. The existing filter excludes the selected Thread, so its timeline stays hidden.

The ordinary Agents action loads stored Threads and reopens closed timelines at [useAgents.ts:512–526](ui/src/surfaces/agents/useAgents.ts#L512). Share that behaviour with the palette and clear incompatible filters.

**P2 — The new Role tiles lose accessible permission descriptions. Introduced.**

[LaunchModal.tsx:301–312](ui/src/components/LaunchModal.tsx#L301) sets `aria-label` to the name alone. The mode and permission text has no accessible description. The former Picker explicitly associated its note through `aria-describedby`.

For `Reviewer`, `single_agent`, `plan`, a screen-reader user navigating the toggle receives the name and pressed state without the `plan only` description. Associate the visible mode and permission line with the toggle.

**P3 — The tile's long-name truncation is ineffective. Introduced.**

[LaunchModal.tsx:309–311](ui/src/components/LaunchModal.tsx#L309) uses `items-start` on the inner column, leaving the non-wrapping text spans at their intrinsic width. A sixty-character unbroken Role name can overflow its tile. Give the text spans `max-w-full` or stretch them. The new DOM test checks for the class, without exercising layout.

## Protected paths that hold

| Check | Result |
|---|---|
| Existing seals | No regression found. Both absent Role fields contribute zero bytes. |
| Canonical substitution | No new accepted collision found. Distinct names and byte counts preserve field boundaries. Verification rejects NUL even in the preceding `cost_json` field. |
| #382 marks | Unchanged seven-bit presence encoding. The new counted fields need no presence bits. |
| SQLite positions | Correct. INSERT parameters 23 and 24 correspond to reader indices 22 and 23. |
| Adoption and upgrades | Matching schema shapes, including column order and nullable Role columns. |
| Launch attribution | Both success and failure use `prepared.role`. Renaming or deleting the Role after the claim preserves the launch snapshot. |
| Explicit empty Role | No ticket substitution found. Changing an absent `roleId` to `""` requires a matching fresh preview. The claim still checks the Task snapshot. |
| MCP and ctl | Both use the explicit `run_row` projection. Neither new field escapes, and task-launch intent remains withheld. |
| Graph | No correctness defect found in the colour propagation. |

Two qualifications matter.

**Legacy integrity limitation, already present.** An unmarked schema-1 row still cannot distinguish NULL from an empty string in the original optional positional fields. For example, `run_fixture_01` has `cost = NULL`. Substituting `cost = ''` preserves its canonical bytes. Marked rows detect this through #382. The new fields do not extend that ambiguity.

**Clearing a Role persists beyond this launch.** A successful launch with `roleId: ""` also clears `tasks.role_id` through `finish_task_launch`. The new test explicitly asserts this at [task_launch.rs:3772](crates/tervin-app/tests/task_launch.rs#L3772). A later launch therefore inherits no Role and no Role-level restriction. This follows the existing launch writeback behaviour, but the new clear action makes it reachable. The description “for this launch” understates the effect.

## Disclosure outside the window

There **is** an additional outbound route for the Role ID.

[work.rs:1154](crates/tervin-app/src/work.rs#L1154) includes the complete trace Markdown in the pull-request draft. [usePullRequest.ts:184](ui/src/surfaces/review/usePullRequest.ts#L184) passes that body to `pr_create`, and [pull_request.rs:1189](crates/tervin-app/src/pull_request.rs#L1189) supplies it to `gh`.

A Task launched under `role_t`, `tester` will consequently publish both fields when the person creates the proposed PR. The name was already present in the composed prompt. The structured Role ID is newly disclosed.

The draft is shown before an explicit Create press, so I would classify this as an expansion of the user-reviewed export, not an automatic disclosure vulnerability. The JSON fence protects Markdown rendering, but provides no confidentiality.

## Verification performed

Read-only review of the working-tree diff and relevant callers. I independently checked both SQLite fixtures in memory, recomputed all nine legacy row hashes and the schema-3 presence marks, compared the 58 schema objects and their column definitions across fresh, adopted, schema-1, simulated schema-2 and schema-3 databases, and reproduced the mixed-version hash behaviour. `git diff --check` passed.

I did not run Cargo, Vitest or the application under the read-only restriction.

NO-GO