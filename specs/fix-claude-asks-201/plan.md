# fix-claude-asks-201: a call Claude Code wants approved comes to the person (#201)

`build_args` passes no `--permission-prompt-tool`, so Claude Code refuses a call it wants approved
and nobody is asked. Recorded live in `specs/029-host-hooks/research.md` R14 (2.1.325) and in
`specs/fix-adapter-approvals/research.md` R1 on branch `fix-adapter-approvals` (2.1.340, Tervin's
own arguments). No live run was made for this branch.

## Change (`crates/agent-runtime/src/claude/mod.rs` unless named)

1. `build_args` adds `--permission-prompt-tool stdio` when an arbiter is wired and the profile's
   own arguments name no prompt tool. Without an arbiter Tervin could only refuse; a profile's own
   prompt tool is not displaced.
2. `can_use_tool` is asked under `Answering::HumanOnce`, not `Policy`: a deny rule refuses, and
   otherwise only a person's Allow once allows. No grant, allow rule or rating answers it. The
   reply echoes the input and never carries `updatedPermissions`.
3. Each request is answered in a task of its own, kept in `Shared::asks` by request id, so a held
   one does not stop the only stdout reader.
4. A held request ends with what it belongs to: `control_cancel_request` ends that one;
   `shutdown`, the child being reaped and the stream ending end them all, and none starts after.
   Ending one drops the arbiter's future, which `TervinArbiter` already records as unanswered, and
   a later answer as undelivered (#500, #610).
5. A decision is claimed from `asks` with stdin in hand before "approved" or "denied" is published,
   so nothing is published that could not be sent. The arbiter is asked through `decide_reporting`
   and told once the reply is written.
6. `AskUserQuestion` is refused without asking anyone, telling the agent to ask in its reply. R14's
   two recorded tool lists show the flag adds `AskUserQuestion`, `EnterPlanMode` and `ExitPlanMode`.
   An Allow once would send the question back with no answer, which reads as the person giving one.
7. `permissions()` stops saying "Tervin Rules decide" of this route, and keeps the hook's own
   sentence, with its fail-open warning, where the hook is live too. The plan-mode note and
   `docs/AGENTS.md` say what 6 changes about `ExitPlanMode`.

Unchanged: the `PreToolUse` hook answers `deny` or nothing; the `PermissionRequest` hook answers
nothing; the bridge is Supported only once a `can_use_tool` or a hook was observed.

## The earlier reviews' findings

| finding | answer |
|---|---|
| R1 P1: flag displaces a profile's prompt tool | 1 |
| R1 P2: a held prompt blocks Interrupt | 3 |
| R1 P2: a runtime cancel cannot retire the prompt | 4 |
| R2/R3 P2: a question outlives shutdown, also where a helper holds stdout open | 4: tied to shutdown and the reap, not to EOF |
| R2/R3 P2: `Holds` loses an answer given before the waiter registers | already fixed on the base (#305): `hold` runs from the engine's `before_held` |
| R1/R2 P1: a person's own slow, refusing `PermissionRequest` hook can lose to their Allow once | not changed: the runtime takes the first answer and Tervin cannot order the two. It needs the person's press. Said in AGENTS.md |
| R3 P3: a deny can also come over the control socket | said in AGENTS.md |

## Tests

`crates/tervin-app/tests/claude_asks.rs`: the real adapter over a real pipe to a stand-in that
replays R14's recorded `can_use_tool` and runs the command only on `allow`, with the real arbiter
and `resolve_request`. `launch_args_…` in `claude/mod.rs` for 1.

## Known limits

- A call Tervin Rules hold at the hook and the person allows may be asked a second time by Claude.
- An unattended Thread now waits where Claude Code used to refuse and move on.

## After the review

`review-round1.md` has the findings and answers. It added: a refusal is sealed in the Ledger only once
the call's result carries it, and is then not repeated as the runtime's; `RulesEngine::let_go` marks a
request whose wait was dropped as past its deadline; `shutdown` tells the reaper before it takes stdin.
