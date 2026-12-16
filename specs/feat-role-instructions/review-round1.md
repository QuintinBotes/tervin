# Codex review of 4a324e57 (gpt-6.3-astra, read-only), and what was done

Reviewed `4a324e57` against its parent and spec 005 Part B, including the amendments from the previous review rounds. Read-only review. No files changed or tests run. `git diff --check` passed.

## Findings

### P2 — An automatic refresh can replace the prompt the person reviewed

**Pre-existing modal defect, newly applicable to Role instructions.**

[LaunchModal.tsx:146–175](ui/src/components/LaunchModal.tsx#L146), [LaunchModal.tsx:364–375](ui/src/components/LaunchModal.tsx#L364)

- **Trigger:** Open a preview with instructions `Write tests first`. Read and collapse the prompt. In another window, change the instructions to `Skip the tests`. Let the outstanding Docker probe finish and refresh the original draft. Press Launch.
- **Expected:** The changed prompt requires fresh review before Launch becomes available.
- **Actual:** The refreshed preview replaces the ticket. Launch submits the new ticket and sends `Skip the tests`. The host's re-read succeeds because the new ticket matches the stored Role.

This is a consent defect. The Rust implementation correctly binds each individual ticket, but the modal can silently substitute a different ticket.

The amendment in [plan.md:304–311](specs/005-roles/plan.md#L304) explicitly addresses this case. It remains unimplemented. Removing the collapsible element alone would also leave the below-the-fold case open.

### P2 — Role validation and the launch claim are separate transactions

**Pre-existing race, incompletely addressed by this commit.**

[work.rs:5891–5921](crates/tervin-app/src/work.rs#L5891), [work.rs:5965](crates/tervin-app/src/work.rs#L5965), [store.rs:2060](crates/tervin-work/src/store.rs#L2060)

- **Trigger:** Preview an unassigned Task and explicitly select Role R. Delete R after `board.role()` returns but before `claim_task_launch` acquires its transaction.
- **Expected:** The claim refuses because the selected Role no longer exists. No agent starts and no Run is appended.
- **Actual:** The Task remains unchanged because its stored `role_id` was already null. The claim succeeds, the agent receives R's retained instructions, and the finish resolves the deleted Role to null.

An instructions-only edit in that interval preserves the consented bytes. **That particular outcome is a freshness violation, not a substitution of unreviewed text.** A permission tightening in the same interval is more consequential because the launch retains the earlier, looser level.

The amended plan makes the claim the cutoff in [plan.md:265–277](specs/005-roles/plan.md#L265). Validate the retained Role in that immediate transaction, preserving the deliberate loosened-permission behavior. The existing finish-side fix for #255 is already present and correct.

### P2 — Runtime failure text can disclose instructions through `ctl read-thread`

**Pre-existing disclosure gap. This commit adds Role instructions to the potentially exposed content.**

[codex/normalize.rs:560–580](crates/agent-runtime/src/codex/normalize.rs#L560), [disclosure.rs:775–781](crates/tervin-app/src/disclosure.rs#L775), [ctl.rs:1186–1209](crates/tervin-app/src/ctl.rs#L1186)

- **Trigger:** Leave prompt disclosure off. Launch with instructions `Use the private migration plan`. A Codex app-server accepts `turn/start`, then emits a failed `turn/completed` notification whose `error.message` echoes the submitted prompt.
- **Expected:** An outside reader cannot recover withheld prompt text from the failure.
- **Actual:** The normalizer copies the runtime's message into `ThreadFailed.reason`. `event_row` serves that reason verbatim. `ctl read-thread` returns it.

This requires a runtime that echoes the input. It is a concrete supported protocol path, independent of the Ledger projection. Runtime-provided diagnostic messages have the same concern.

Issue #254's whole-intent withholding **does work**. It does not cover this separate event path.

### P3 — Saving a legacy Role can incorrectly report it deleted

**Introduced by this commit's new missing-Role refusal.**

[work.rs:5892–5898](crates/tervin-app/src/work.rs#L5892), [store.rs:2884–2899](crates/tervin-work/src/store.rs#L2884)

- **Trigger:** Preview a legacy Role whose `project_root` is empty. Save it from another window in the same project, changing only its handoff rules. Saving binds the Role to that project.
- **Expected:** The Role remains eligible. Its name, instructions, glyph, colour and permission are unchanged.
- **Actual:** The re-read uses `shown.project_root`, which is still empty. Its query misses the newly bound row and returns `launch_unmet` with “The selected role no longer exists.”

Use `prepared.task.project_root` for the scoped lookup, as Part B specifies. This also handles a legacy Role bound elsewhere correctly.

## Prompt fidelity and runtime handling

For a fixed preview ticket, **the composition is correct**. Both calls use the retained Task, criteria, notes, branch, review note and Role. Instructions are appended verbatim, including leading and trailing whitespace. An empty string omits the section. The JSON-quoted name distinguishes a Role named `none` from no Role.

The announced port allocation is the intended difference. An existing allocation is reused. The submitted prompt is copied into the Run's intent before sealing, including on an attempted runtime launch that fails.

I found no direct path from instructions into shell evaluation, independent CLI flags, permission configuration or Rules decisions.

| Host | How the prompt travels |
|---|---|
| [Claude Code](crates/agent-runtime/src/claude/mod.rs#L1121) | JSON text block in a stream-json stdin message |
| [Codex app-server](crates/agent-runtime/src/codex/app_server.rs#L1337) | `turn/start` text input |
| [Codex exec](crates/agent-runtime/src/codex/runtime.rs#L726) | One positional argv element, beginning with `Task: `, passed directly through `Command::arg` |
| [ACP](crates/agent-runtime/src/acp/mod.rs#L1404) | Text block in `session/prompt` |
| [Muse](crates/agent-runtime/src/muse/mod.rs#L1452) | `turn/start` text input, though its current termination capability prevents Board launches |
| [Docker](crates/agent-runtime/src/isolation.rs#L449) | Explicit entrypoint and argument vector, preserving the underlying adapter's transport |

Two qualifications matter.

- `codex exec` **does expose the prompt in the process argument vector**, including through the Docker client when containerized. This existing transport can make the new instructions visible to readers with access to process arguments. It performs no shell interpretation or argument splitting.
- Instructions can influence which actions an agent proposes. They cannot directly change the level, mode or Rules verdict for a given action. The existing enforcement limitations of each adapter still apply.

## Disclosure and tests

Both MCP and ctl use [disclosure::run_row](crates/tervin-app/src/disclosure.rs#L342), which withholds the entire task-launch intent whenever `task_id` is present. That covers the prompt, launch error and image probe output. Ordinary `UserPrompted` events remain governed by `Wider::PromptText`, off by default. No new external reader or disclosure setting was introduced.

The five new Rust tests cover the ordinary composition and refusal paths well. I would strengthen the fidelity test to compare the **entire** preview and submitted strings after accounting for the port line. It currently checks the Role suffix and submitted-to-sealed equality. The most important missing regression tests are the automatic refresh and transactional claim cases above.

The prompt formatting and runtime boundary are sound. The two consent and freshness amendments previously required by the design review have not landed, and the legacy lookup needs correction.

**NO-GO**

---

## Resolution (builder)

- **P2 refresh replaces the reviewed prompt**: fixed. `LaunchModal` remembers the prompt it drew for a draft; a later preview for the same draft with another prompt holds Launch ("The prompt changed after this preview was drawn. Read it again before launching.") until "Read the new prompt" brings it into view. A field change or "Read preview again" clears it. The prompt is no longer inside a `<details>`. Tests: `a_refresh_that_changes_the_prompt_holds_launch_until_the_new_prompt_is_read`, `a_refresh_with_the_same_prompt_holds_nothing`.
- **P2 re-read and claim in separate transactions**: fixed. `Store::claim_task_launch` takes the retained Role and compares it inside its immediate transaction (gone: "The selected role no longer exists."; name, instructions, glyph or colour changed, or a stricter level: `RoleChanged`, answered as `stale_preview`). The separate re-read in `attempt_launch` is gone. A loosened level still launches at the level shown (#578).
- **P2 runtime failure text through `ctl read-thread`**: pre-existing (`ThreadFailed.reason` served verbatim; criteria text and Send-back notes are exposed the same way), not introduced; reported to the coordinator.
- **P3 legacy Role re-read in the wrong scope**: fixed with the claim move; the lookup uses the Task's `project_root`. Test: `a_legacy_role_bound_to_this_project_after_the_preview_still_launches`.
