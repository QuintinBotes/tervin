## Findings

Reviewed `da4ab66e..cf5d5eb2`, including both commits, against the revised plan and its earlier review. This was a static, read-only review. No builds, tests or agents were run.

### 1. P1 — A second resume route drops the Role entirely

`crates/tervin-app/src/commands.rs:6836,6880–6909,6974–7000`

**Input:** A stored Codex Task session under Reviewer `{read}`. Invoke `thread_start` with its existing `resume_id`, its original worktree as `cwd`, `share_worktree: true`, and `permission_mode: "workspace-write"`.

**Expected:** Continuing that runtime session in its original checkout preserves its restrictions or is refused.

**Actual:** `start_thread_agent` creates a new Tervin Thread ID, constructs a configuration without `role_tools`, installs no hold and calls `runtime.resume`. Codex selects `thread/resume` for the same directory (`codex/app_server.rs:751`). The original conversation can continue with workspace-write privileges outside the Role.

**Origin:** Pre-existing IPC route, unaddressed by this diff. The plan exempts new composer Threads, but this case continues the same runtime session. The ordinary UI does not currently populate this field.

### 2. P1 — The briefing still claims an unconfirmed Role refusal stopped an action

`ui/src/components/ThreadPanel.tsx:2512`, `ui/src/lib/strings.ts:1211–1212`

**Input:** Claude Code 2.1.294, Reviewer `{read}`, an independently permitted MCP call. The hook receives the request but its client never acknowledges the refusal. Generate a handoff briefing.

**Expected:** The briefing reports one refusal, with no assertion that the action was prevented.

**Actual:** The Ledger correctly avoids sealing an enforced denial, but the briefing heading says **“One action was stopped”**. It counts every refusal indiscriminately, including `RefusedBy::Role`.

**Origin:** Pre-existing wording, newly exposed to Role refusals. The earlier review explicitly identified this reader. The diff changes the individual attribution but leaves the aggregate claim intact.

### 3. P2 — Codex rejects a legitimate read-only resume

`crates/tervin-app/src/work.rs:6908–6912,6946–6952`, `crates/tervin-app/src/commands.rs:7429–7449`, `crates/agent-runtime/src/codex/app_server.rs:1603–1610`

**Input:** Reviewer `{read}`, `AsRules`, Codex profile explicitly configured with `workspace-write`. Launch a Task, restart Tervin and resume it while it remains assigned.

**Expected:** Resume succeeds in the original effective read-only sandbox.

**Actual:** Launch stores the requested `workspace-write` mode. Resume correctly restores the tools and starts read-only, then `resumed_as_launched` attempts to restore `workspace-write`. The adapter rejects that widening and the host shuts the resumed session down.

The new resume test uses ACP and cannot catch this interaction.

**Origin:** Introduced for narrowed `AsRules` Roles by this diff. The same mismatch already existed for strict permission levels.

### 4. P2 — Ambiguous ACP options are checked after Rules can record an allowance

`crates/agent-runtime/src/acp/mod.rs:2178–2201,2227–2238,2303–2308`, `crates/tervin-app/src/state.rs:4291–4297`

**Input:** Reviewer `{read, shell}`, `AsRules`, an explicit allow rule for `printf`, and an ACP `execute` request for `printf x` offering `allow_once` and `reject_once` with the same option ID.

**Expected:** Cancel the ambiguous request before an allowance or human approval can be recorded, as specified by the revised plan.

**Actual:** The arbiter records `allowed` before the adapter discovers the shared ID. The adapter then cancels the request and emits `PermissionDenied`. Its `Unheard` report does not reverse an automatic Rules allowance. A human-answerable request can also unnecessarily open an approval sheet.

The adapter additionally checks only the selected ID, so duplicate IDs elsewhere in the options do not necessarily cause cancellation.

**Origin:** Introduced inconsistency in the new duplicate-ID handling. The original ambiguity was pre-existing.

### 5. P2 — ACP command arrays can be classified as reads

`crates/agent-runtime/src/acp/mod.rs:84–91,2107,2178–2190`

**Input:** Reviewer `{read}`, `AsRules`, an ACP permission request carrying `kind: "search"` and `rawInput.command: ["rg", "needle", "."]`, with distinct valid once-only options.

**Expected:** Under the advertised mapping, a request carrying a command is classified as `shell`, or refused as unclassifiable when its command representation cannot be interpreted.

**Actual:** `Value::as_str` discards the array as a command. The adapter submits `search`, which maps to `Read`. A person can approve the request through `HumanOnce` despite the Role lacking `shell`.

**Origin:** Pre-existing extraction limitation, newly consequential for Role enforcement. The earlier review identified the string-only assumption.

### 6. P2 — A tightened tool set does not invalidate an outstanding launch ticket

`crates/tervin-work/src/store.rs:2111–2130`, `crates/tervin-app/src/work.rs:6261,6873–6883`

**Input:** Preview Reviewer `{read, edit}`. Another window removes `edit` before submission. Submit the original ticket without another preview refresh.

**Expected:** A newly tightened restriction invalidates the ticket, consistent with the existing check for a tightened permission level. A later widening can safely retain the original narrower snapshot.

**Actual:** `claim_task_launch` compares permission level, name, instructions, glyph and colour, but never compares tools. The launch installs `{read, edit}` and can subsequently admit `Edit`.

**Origin:** Newly consequential design gap. The implementation faithfully retains the preview snapshot, but the plan and test cover later widening without addressing intervening tightening.

### 7. P2 — The Codex read-only tool line omits the unchecked paths

`crates/tervin-app/src/work.rs:5287–5299,5726–5730`

**Input:** Reviewer `{read}`, `AsRules`, Codex app-server with an independently configured MCP server.

**Expected:** The line discloses that sandbox-permitted activity and external MCP tools remain unchecked against the Role.

**Actual:** The read-only branch mentions only the sandbox and commands requested outside it. The adjacent branch contains the missing qualification, but the read-only branch never reaches it. The separate permission note is suppressed under `AsRules`.

**Origin:** Introduced by this diff. The revised plan explicitly promises this disclosure following the earlier P2 finding.

### 8. P2 — An automatic refresh can still silently weaken the effective restrictions

`ui/src/components/LaunchModal.tsx:161–165`, `crates/tervin-app/src/work.rs:5295–5300,5726–5730`

**Input:** Codex `workspace-write`, Reviewer `{read, shell}`, permission level `Plan`. While Docker discovery is outstanding, another window changes the level to `AsRules`, leaving the name, instructions and tools unchanged.

**Expected:** Launch requires renewed review because the effective sandbox changes from read-only to workspace-write.

**Actual:** The prompt and tool line remain identical. The permission note disappears, neither change flag is set, and Launch submits the refreshed ticket with the weaker restrictions.

**Origin:** Pre-existing consent gap left open by the new refresh protection.

### 9. P2 — Claude can attribute the same Role refusal to the runtime as well

`crates/agent-runtime/src/claude/normalize.rs:1674–1687,2147–2153`, `crates/agent-runtime/src/claude/mod.rs:1681–1695`

**Input:** A Claude `Write` call refused by Reviewer, followed by its stream `tool_result` with `is_error: true` and content containing `Denied by Tervin: Outside the Reviewer role's tools (edit).`

**Expected:** One Role-attributed refusal, or a correlated result that preserves the original authority.

**Actual:** The hook observer emits the Role refusal. The normalizer independently recognizes the word `denied` and emits another `PermissionDenied` with `ProviderNative` and `role: None`. Specs and handoff consume both, attributing the second refusal to the runtime.

**Origin:** Pre-existing normalization heuristic, newly exposed to structured Role attribution.

### 10. P3 — Claude profile conflicts containing `=` disappear from the preview

`crates/tervin-app/src/work.rs:5335–5349`

**Input:** Reviewer `{read}` with profile arguments `["--allowed-tools", "Bash(echo MODE=test)", "Edit"]`.

**Expected:** The preview names both conflicting allowances.

**Actual:** The parser treats the embedded `=` as a flag assignment, clears `taking`, and skips both values.

**Origin:** Introduced by this diff.

### 11. P3 — Filed Spec rows can display Roles that were never applied

`ui/src/surfaces/specs/SpecFiles.tsx:521–551`, `ui/src/surfaces/specs/useSpecs.ts:453–479`

**Input:** One window files a plan under Coder. A second window selects Reviewer for the same plan and receives a replay response.

**Expected:** The filed row reflects the actual card assignment or clears the unapplied selection.

**Actual:** The notice correctly explains that the selection was ignored, but the row retains Reviewer's tile and name after its picker disappears. The same inconsistency can occur when changing a selection while filing is in flight.

**Origin:** Introduced by this diff.

## Checks that passed

- The Role denial precedes the publish guard, Rules evaluation, grants and approval holds. I found no re-admission through that decision branch.
- The Claude hook retains the existing delivery distinction. I found no new path sealing an unheard older-hook refusal as `enforced_deny`.
- Explicit and fallback Codex `exec` launches are refused under narrowed Roles. Claude refuses a narrowed launch when gate installation returns no gate.
- `PermissionDenied.role` and `ThreadRole.tools` are backward-compatible with older stored JSON through their serde defaults and omission rules.
- The handoff parser, structured observer attribution and disclosure projection preserve the new Role vocabulary.

**Verdict: NO-GO.**
## What was done (2026-12-17)

One read-only review with `gpt-6.3-astra` of `da4ab66e..cf5d5eb2`, as the owner's rule of
2026-12-10 asks; no second review. Each finding and its disposition:

1. P1, `thread_start` with a `resume_id` drops the Role. Pre-existing IPC route, which the
   ordinary UI does not populate. Not fixed: refusing it is a new refusal in an existing IPC
   command (protected). Left for the owner.
2. P1, the briefing heading says "stopped" over a Role refusal. Fixed:
   `a_role_refusal_is_counted_as_refused_and_never_as_stopped` (`threadpanel.briefing.dom.test.tsx`).
3. P2, a Codex Thread held read-only fails to resume when its record asks for workspace-write.
   Fixed in `resumed_as_launched`: `a_codex_thread_held_read_only_resumes_read_only_though_it_asked_for_workspace_write`
   (`commands.rs`); covers the strict-level case, which was pre-existing.
4. P2, ACP shared option ids found after Rules could record an allowance. Fixed: any two
   options sharing an id make the request refuse-only before the arbiter, then `cancelled`:
   `options_sharing_an_id_are_answered_only_by_a_refusal_and_never_held_for_a_person` (`acp_session.rs`).
5. P2, an ACP command given as an array is classified by its `kind`. Pre-existing command
   extraction (string only). Not fixed; listed.
6. P2, a Role whose tools narrowed after the preview still launches with the shown set. Fixed in
   `claim_task_launch`: `a_role_whose_tools_narrowed_after_the_preview_is_a_stale_preview` (`task_launch.rs`).
7. P2, the Codex read-only clause omits the unchecked paths. Fixed, with an assertion added to
   `the_preview_names_the_roles_kinds_and_what_it_lacks_and_how_this_host_holds_them`.
8. P2, a refresh that changes only the permission level is not held. Pre-existing consent gap
   (the level, not the tools). Not fixed; listed.
9. P2, Claude's normaliser also reports a hook refusal from the tool result as the runtime's.
   Pre-existing for Rules' refusals too (`mentions_permission`). Not fixed; listed.
10. P3, an `=` inside an `--allowed-tools` value hid the conflict. Fixed, with a case added to
    `a_profile_asking_for_a_tool_the_role_refuses_is_named`.
11. P3, a filed Spec row keeps a Role that a replay did not apply. Not fixed; listed.
