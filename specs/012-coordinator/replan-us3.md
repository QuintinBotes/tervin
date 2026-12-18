# Re-plan of US3 (T017 to T022) from round 3

Written 2026-12-17 on `feat-coordinator`, cut from `v3-p4-models` at `da4ab66e`. Round 3
(`reviews/approvals-review-round3.md`, `reviews/ipc-review-round3.md`) left C1, C2, C3 (approvals)
and B3 (IPC) NO-GO at the cap, deferred whole as D17 to D20. The owner's rule of 2026-12-10 is one
independent review of this re-plan and one of the built diff, with no further rounds. This file
answers each round 3 finding, says what is built, and says what is not.

## What changed in the tree since round 3, and why it matters

Round 3's one P2 on approvals (finding 1) was that a completed socket write on Claude's hook is not
Claude receiving the answer, so a Role refusal settled on it could be sealed `enforced_deny` for a
call that ran. Since then, Rules' own refusals were given a delivery contract that does not make
that claim (#236, #610, #650, #651, #660; D14 is no longer open in the code):

- `PermissionArbiter::decide_reporting(request, delivered)` (`crates/agent-runtime/src/runtime.rs`)
  takes a `Delivery` report from the adapter: `Stopped`, `PassedOn` or `Unheard`.
- `TervinArbiter::decide_with` (`crates/tervin-app/src/state.rs`) records a refusal from an adapter
  that reports delivery through `refuse_once_delivered`: **only `Stopped` writes the Ledger Run
  sealed `enforced_deny`**. `PassedOn` writes a decided audit row `delivered` with "This refusal was
  passed on to the agent's runtime, which does not report what it did with it, so the Ledger does
  not record that it stopped anything."; `Unheard` writes `undelivered`. A refusal from an adapter
  that does not report (Codex's app-server, ACP's `fs/write_text_file`, Claude's `can_use_tool`)
  is sealed at once, because there the arbiter's answer is what the host acts on (`wait: None`).
- Claude's hook (`crates/agent-runtime/src/claude/hooks.rs`, `serve_one`) reports `Stopped` only
  when the launched Claude Code blocks a failed hook (`fails_closed`, 2.1.295 and later); below that
  it reports `PassedOn` only when the hook client acknowledged the answer (`passed_on`, the
  `delivered` line), and `Unheard` otherwise.

So a Role refusal needs **no settle step of its own**. It is a `Decision::Deny` made before Rules,
recorded by the same code as a Rules denial, under the same delivery contract. That is what this
re-plan builds, and it drops round 3's `PermissionArbiter::settle`, the moved decision observer and
the `undelivered` word written by 012 (the word now exists, written by the existing path).

## The answer to each round 3 finding

### Approvals round 3

1. **P2, "delivered" can be true before the hook client consumes the answer.** Answered by the tree:
   a Role refusal on the hook is sealed `enforced_deny` only on `Delivery::Stopped`, which the hook
   reports only for a Claude Code that blocks a failed hook. Round 3's input (Claude Code 2.1.294,
   Reviewer `{read}`, `Bash printf x > out.txt`, client suspended after sending): below 2.1.295 the
   hook is not `fails_closed`, so the report is `PassedOn` at best (the suspended client never sends
   `delivered`, so `Unheard`), the audit row says `undelivered`, no Run is sealed, and Runs never
   says "Never ran · Refused by a gate" for it. From 2.1.295 a hook that never answers blocks the
   call, so `Stopped` is the truth. Test: `a_role_refusal_on_the_hook_is_sealed_only_when_claude_blocks_a_failed_hook`.
2. **P3, the hook's denial collector.** `serve_one` pushes every denial's action into
   `HookGate.denials`, read into the session's `PermissionState.denials`. Kept as it is for both
   Rules and Role refusals: that list is "what Tervin answered no to", not a claim of enforcement,
   and the Ledger and audit carry delivery. Excluding Role refusals alone would make one list mean
   two things. Its doc comment says so (one line in `hooks.rs`).
3. **P3, `disclosure::payload_row` drops the Role.** `PermissionDenied` gains `role`, and
   `payload_row` carries it as a `role` field beside `authority` (`crates/tervin-app/src/disclosure.rs`),
   so the external read surface keeps the attribution. Test in `disclosure.rs`'s module tests.
4. **P3, "the call goes ahead" and "a refusal is recorded as undelivered".** The preview's Claude
   clause (B3 below) says "a hook that fails does not block the call; Claude Code's own checks still
   apply", and its recording sentence says "a refusal by the Role is recorded as enforced only where
   Claude Code is known to block it", which is true of Rules' refusals as well under the contract
   above.
5. **P3, unconditional sealing sentences.** plan.md's Constraints line, D4 ("the Run every refusal
   writes") and spec.md US3 acceptance case 2 are amended to the delivery contract in the build
   commit: sealed `enforced_deny` where the host is known to have stopped the call or acts on the
   arbiter's answer itself; otherwise an audit row `delivered` or `undelivered` and no Run.
6. **P3, the agent Block-to-Run wiring.** The claim is withdrawn: nothing here says an executed
   call's Block is sealed. What is claimed is the audit row and the refusal Run under the contract
   above. No Ledger wiring is added.
- **Round 3's observer note** (an `Unanswered` hold keeps its event). Nothing moves: the hook's
  decision observer stays where it is and keeps converting `Unanswered` to `HookDecision::Deny` as
  today. The observer is handed the Role through `HookDecision::Deny`'s reason text only, and the
  event's `role` field comes from the `ArbiterDecision` (below), read in `ArbiterHandler` before it
  is converted.
- **Round 2's Muse `shell` subject**: stays on T024, with Muse's registration.

### IPC round 3, B3

- **P2, holding `shell` does not make Codex's "each one to you" true.** The tool line quotes **no
  runtime's note at all**. It states the Role's set, the kinds it lacks, and one fixed clause per
  host path that says only what Tervin does there (below). Rule 1: the quoted notes were the source
  of every B3 finding, and the clause carries what the person needs. So no sentence on the line
  promises a person an answer, under any Role, and an automatic Rules deny contradicts nothing.

## What is built (T017 to T022)

### T018, the name table

`agent_runtime::tool_kind(runtime_id, tool_name) -> Option<ToolKind>` in a new
`crates/agent-runtime/src/tool_kind.rs`, each host's words in one place:

| Host and route | Name the arbiter receives | Kind |
|---|---|---|
| Claude hook and `can_use_tool` | `Read`, `Glob`, `Grep`, `LS`, `NotebookRead` / `Edit`, `Write`, `MultiEdit`, `NotebookEdit` / `Bash`, `BashOutput`, `KillShell` / `WebFetch`, `WebSearch` / `Task`, `Agent` / any `mcp__` name | read / edit / shell / web / subagent / mcp |
| ACP `session/request_permission` | `execute` (any request carrying a command); otherwise its `kind`: `read`, `search` / `edit`, `delete`, `move` / `fetch` | shell; read / edit / web |
| ACP `fs/write_text_file` | `fs/write_text_file` | edit |
| ACP terminal | `execute` | shell |
| Codex app-server | `shell` | shell |

Anything else is unclassified (`TodoWrite`, `ExitPlanMode`, ACP `think` and `other`, any Muse
subject while Muse is unregistered). Test: `every_name_the_table_holds_maps_to_one_kind_and_mcp_names_to_mcp`.

### T020, the check in the arbiter

1. **Snapshot.** `Launched` in `AppState.launch_terms.threads` (`state.rs`), which `hold_to`
   installs in the launch callback before the runtime starts and `release_hold` removes when it
   fails to start, gains `role: Option<RoleHold { id, name, tools }>`, taken from the prepared
   launch, which is the Role the preview read (T023's `a_launch_hands_the_agent_the_roles_tools_as_the_preview_read_them`).
   A Thread with no entry (a `thread_start` Thread, a resumed one) or with no Role is not checked.
2. **The check**, first in `decide_with`, after the action is rendered and before the publish
   guard and `rules.evaluate*`: a Role holding all six is not checked; otherwise the call's kind
   from T018, and a kind outside the set, or an unclassified call, is `Decision::Deny` with the
   reason "Outside the Reviewer role's tools (edit). Its tools are read, shell." or "Tervin cannot
   classify `TodoWrite` under the Reviewer role's tools (read, shell), so it is refused." Rules are
   never consulted, so no allow rule, grant or approval re-admits it.
3. **The record.** The same `Decision::Deny` arm as a Rules denial, with the decided row's `actor`
   `role-tools` and its `detail` the reason with the Role's id, under the delivery contract above.
4. **The answer.** `ArbiterDecision::Deny` gains `role: Option<String>`, the Role's name for this
   refusal and `None` for every other. The hook words it "Denied by Tervin: {reason}" and keeps
   "Denied by Tervin Rules: {reason}" otherwise; ACP "Tervin declined: {reason}" against "Tervin
   Rules declined: {reason}"; every other site that words an arbiter denial likewise.
5. **The event.** `PermissionDenied` gains `role: Option<String>`, skipped when `None`, set by each
   adapter that emits one for an arbiter denial. An older event decodes with `None`.
6. **The handoff.** `RefusedBy::Role` in `crates/agent-runtime/src/handoff.rs`, mapped from a
   `permission.denied` with a `role`, phrase "refused under the role it was working under", read
   back by `parse_refusal` and escaped by `refusal_markers` like the other two.
7. **The readers in `ui/src`.** `"role"` joins `RefusedBy` in `api.ts`, both `REFUSED_BY` tables
   carry its phrase, and the Specs view's refusal projection reads the event's `role` so
   `gateWords` says "the Reviewer role's tools stopped it" for it and "Tervin Rules stopped it" only
   for authority `tervin` with no Role.

Tests (T019), in `crates/tervin-app/tests/role_tools.rs` against the real arbiter with a real
audit store and Ledger, the delivery reported as each adapter reports it:
`a_call_outside_the_roles_tools_is_refused_before_rules_and_recorded_against_the_role`,
`an_allow_rule_does_not_admit_a_kind_the_role_lacks`,
`an_unclassified_call_is_refused_under_a_narrower_set_and_unchecked_under_all_six`,
`a_thread_with_no_role_is_not_checked`,
`a_role_refusal_on_the_hook_is_sealed_only_when_claude_blocks_a_failed_hook`,
`a_role_refusal_an_adapter_acts_on_itself_is_sealed_at_once`;
in `hooks.rs`, `a_role_refusal_is_worded_as_tervins_and_never_as_tervin_rules`; in `acp/mod.rs`'s
tests, the same for ACP; in `handoff.rs`,
`a_role_refusal_is_carried_as_the_roles_and_not_as_tervin_rules` and
`a_role_refusal_reads_back_from_a_briefing_with_its_attribution`; in
`specs.document.dom.test.tsx`, `a_role_refusal_is_attributed_to_the_role_and_never_to_tervin_rules`.

### T017, Claude's `--disallowed-tools`

Verified against the installed CLI's `--help` (Claude Code 2.1.350): "`--disallowedTools,
--disallowed-tools <tools...>` Comma or space-separated list of tool names to deny". Not observed in
a run (no live or paid run, owner's rule). The Claude adapter appends the built-in names of each
kind the Role lacks, from T018's table, to `LaunchConfig.disallowed_tools`. `mcp` is not passed: the
help names no wildcard, so `mcp__` calls stay held by the hook alone. A second hold, not the record:
a call Claude Code never makes is not recorded. Test: `a_role_without_a_kind_passes_its_tool_names_as_disallowed`
in `claude/mod.rs`.

### T021 and T022, the tool line

`LaunchPreview.tools: { kinds, lacks, line }`, `null` for a launch with no Role. `line` is one
sentence the host composes: "Reviewer: read, shell. Not in the Reviewer role: edit, web, mcp,
subagent." followed by the clause for the launch's path:

| Path | Clause |
|---|---|
| Claude Code | "Tervin passes --disallowed-tools for the built-in tools of each kind the Role lacks, and its PreToolUse hook refuses any call outside the Role, MCP tools included. A hook that fails does not block the call below Claude Code 2.1.295; Claude Code's own checks still apply. A refusal by the Role is recorded as enforced only where Claude Code is known to block it." |
| Codex app-server, the Role holds `edit` or `shell` | "Codex asks Tervin only about commands its sandbox would block, and Tervin refuses those outside the Role; what the sandbox allows runs without asking and is not checked against the Role." |
| Codex app-server, the Role holds neither | "Codex runs in its read-only sandbox for this Role (T023), and Tervin refuses each command it asks to run outside it." |
| `codex exec` | "No Tervin gate on this path: the Role's tools are not checked." |
| ACP | "Held for requests the agent sends to session/request_permission, for its file writes and for the terminal commands it asks Tervin to run; what it does itself without asking is not checked against the Role." |
| A Role holding all six | "This Role holds every kind; nothing is checked against it." |

A Claude profile whose `args` carry `--allowed-tools`/`--allowedTools` naming a tool of a kind the
Role lacks adds "This profile passes --allowed-tools Edit, which the Reviewer role does not hold;
Tervin also passes it as disallowed, and its hook refuses it." No runtime note is quoted (B3's P2).
The modal draws `line` under the pattern line, in its style (T022). Tests:
`the_preview_names_the_roles_kinds_and_what_it_lacks_and_how_this_host_holds_them`,
`no_runtimes_note_is_quoted_on_the_tool_line`,
`a_profile_asking_for_a_tool_the_role_refuses_is_named` in `task_launch.rs`;
`the_tool_line_lists_the_set_and_every_subtraction_with_its_source` in `launchmodal.dom.test.tsx`.

### What stops saying "not enforced yet"

The pattern sentence's "A Role's tools are not enforced yet." (`coordinator.rs`), the Roles
editor's tools note (`useSettings.ts`), the `Role.tools` doc in `api.ts` and ARCHITECTURE.md's
board paragraph, each in the build commit, to say the set is held where the host asks Tervin and
the launch preview says how.

## Not built, and why

- T024 (Muse): waits on Muse's registration (003 T012).
- Recording a call a host makes without asking (D2) stays deferred, as does any exemption from the
  unclassified refusal (D3): `TodoWrite` and `ExitPlanMode` are refused under a narrower set.
- A sealed Role explanation (D4): the Role is in the audit row, not the Run.

## Protected surfaces touched

Approvals and audit (the arbiter's check and its audit row), the IPC surface (`LaunchPreview.tools`,
the `PermissionDenied.role` event field read by the webview), and the shell-integration hook's
wording. No SQLite schema, no Ledger seal change, no new IPC command.

## The review of this re-plan, and what changed (2026-12-17)

One read-only review with `gpt-6.3-astra` (`reviews/replan-us3-review.md`): NO-GO, with the arbiter
placement and the reuse of the delivery contract accepted. Each finding and what this re-plan now
says; everything below supersedes the sections above where they differ.

- **P1, a resume drops the tool set.** True: a Task's Thread is resumed under the same id and
  re-held to its level only. `ThreadRole` (the Thread's stored record of its launch Role) gains
  `tools`, written at launch from the prepared Role; a resume restores it into both the arbiter's
  hold and `LaunchConfig.role_tools` (so Codex is resumed read-only too), never from the board's
  Role as it is now. A Thread stored before this has no `tools` and is resumed unchecked, as it
  ran. Test: `a_resumed_task_thread_keeps_the_tools_it_was_launched_with`.
- **P1, an automatic preview refresh can widen the set.** The modal already holds Launch when a
  refresh changes the prompt; it now holds it too when the tool line changes, including between
  no Role and a Role. Test: `a_refresh_that_changes_the_tools_holds_launch_until_they_are_read`.
- **P1, readers say "stopped" for a refusal that may not have stopped anything.** The Specs view
  words a Role refusal "the Reviewer role's tools refused it" and does not draw it as stopped; the
  handoff phrase is "refused under the role it was working under". Rules' own wording is
  unchanged: it predates this change and is listed for the coordinator.
- **P1, ACP's ambiguous option ids.** Pre-existing in the adapter and true of a Rules denial
  today. A request whose options share an id is answered `cancelled` and nobody is asked, so no
  refusal is sent under an id the peer may read as an allowance. Test in `acp/mod.rs`.
- **P1, Claude launched without its hook under a narrow Role.** A Role narrower than all six now
  joins the strict level and the token limit in refusing a Claude launch whose hook could not be
  installed. The clause names the unreadable-version case.
- **P1, Codex's fallback to `codex exec`.** A Role narrower than all six is refused on `exec`,
  chosen or fallen back to, as a strict level and a Role holding neither edit nor shell already
  are: `exec` asks nothing, so nothing would hold the Role there.
- **P2, the hook observer has no structured Role.** `DecisionObserver` is handed the arbiter's
  Role beside the hook's decision; `HookDecision` and the wire are unchanged.
- **P2, the conflict sentence for MCP.** Composed from what is passed: a tool name Tervin passes as
  disallowed is said to be; an `mcp__` name is said to be refused by the hook when Claude Code
  asks, and not passed.
- **P2, the Codex clause.** Reworded: only commands Codex asks to run outside its sandbox reach the
  Role check; file changes, network and wider grants it asks about are declined before it; what the
  sandbox allows, and MCP tools configured outside it, are not checked.
- **P2, a mixed handoff briefing.** The briefing's closing paragraphs group a Role refusal with
  neither Rules' nor the runtime's. Test: `a_briefing_with_a_role_and_a_runtime_refusal_attributes_each_to_its_own`.
- **P3s.** The decided `denied` row carries `role-tools` and the Role's id; the later
  `delivered`/`undelivered` row is the existing one. "No refusal Run", not "no Run": an agent
  Block of a call that ran may be sealed `Observed`. T017's flag supersedes D1's rule 3 on the
  owner's instruction of 2026-12-16 (`--help` verification); it is requested protection whose
  runtime behaviour is not observed, and the enforcement argument does not rest on it. A launch
  with no Role says "No Role: nothing is checked against a tool set." The three Roles editor
  notes and spec.md US3 move with the build. A failed board launch's level hold is left in memory
  for a Thread id that never ran: harmless, and unchanged.

## Built (2026-12-17), and where the build differs

- `LaunchPreview.tools` is never null: a launch with no Role carries empty `kinds` and `lacks`
  and the no-Role sentence, so the modal and the refresh check read one shape.
- The tool-line tests are unit tests of the pure `tool_line` in `work.rs`, not `task_launch.rs`.
  `no_runtimes_note_is_quoted_on_the_tool_line` is a guard: it passed on the empty stub too.
- Muse has its own clause: its tools are not classified yet (T024), so under a narrower Role each
  call it asks about is refused.
- The Codex `exec` refusal's third case (`mute` with `[read, shell]`) was added with the fallback
  fix and not seen failing on its own; the case before it was.
