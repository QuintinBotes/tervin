# Review round 1: schedule routines (#126)

One read-only Codex review (`gpt-6.3-astra`, high) of the built change, `288fa38e`. Verdict:
**NO-GO**. There was no second round, by the builder rules. What was done with each finding is
first, and the review as it was written follows. Every fix marked "test" was seen failing first.

| # | Finding | What was done |
| --- | --- | --- |
| 1 P1 | A stale edit turns a routine back on | Fixed, test. The store refuses a save that turns one on and changes it, or creates one switched on; the form saves every change switched off |
| 2 P1 | A disabled routine can still start | The off-and-on half is fixed, test: `routine_stands` compares `active_since`. The other half, a switch turned off between the last read and the spawn, is left: nothing holds the board's lock over an agent's start. SECURITY.md and docs/AGENTS.md now say an agent whose start has begun runs |
| 3 P1 | A Task moved out of Ready still launches | Fixed, test: checked on the prepared Task and again just before the agent starts |
| 4 P1 | A project switch during checkout does not stop it | Fixed for routines, test. A person's own launch is as it was |
| 5 P1 | ACP goes on after refusing the permission mode | Not changed: it was there before, and is the same for a person's launch. SECURITY.md says it. For the owner |
| 6 P1 | A disable can be lost on a power failure | Fixed: a save is flushed as a claim is. A source assertion holds it; no power was cut |
| 7 P2 | A late tick launches outside its window | Fixed, test: the clock is read per routine and again after the date is taken |
| 8 P2 | A running agent is reported as failed | Fixed, test: launched, with the reason said on the row |
| 9 P2 | Usage contradicts itself | Fixed, test: failed starts, fires with no end and unread Threads are counted apart |
| 10 P2 | Missed dates in the wrong window | Fixed, test: dated when the window closed |
| 11 P2 | The board says a person moved the card | Fixed, test: the move is filed under the routine's id, and a control-socket launch under its tool |
| 12 P2 | One unreadable Task stops the fire | Fixed, test: the rest launch and the row says how many could not be read |
| 13 P2 | Permission holding is overstated | Fixed in Settings, SECURITY.md, docs/AGENTS.md and the changelog |
| P3 | Creation switched off only by the UI | Fixed with 1 |
| P3 | The model claim exceeds ACP | Fixed in SECURITY.md |
| P3 | Unattended fetch not documented | Fixed in SECURITY.md |
| P3 | ARCHITECTURE.md says opening the modal fetches | Left: it was there before and is not about routines |
| P3 | A window over midnight is said without its second date | Left: the row names the date it is of |

---

# The review as written: NO-GO

Reviewed the change from `eb1d9726` to `288fa38e` against both plans and the eight requirements.

**The original R3.1 and R3.2 findings are addressed.** The implementation still has blocking problems around cancellation, Task eligibility and permission enforcement.

## P1 — Release blockers

### 1. Saving an edit can silently turn a routine back on

[settings/routines.tsx:70](ui/src/surfaces/settings/routines.tsx#L70), [settings/routines.tsx:101–110](ui/src/surfaces/settings/routines.tsx#L101), [store.rs:3900–3904](crates/tervin-work/src/store.rs#L3900)

1. Select **Change** on an enabled routine. The editor captures `enabled: true`.
2. Turn the routine off using its switch.
3. Edit its name and press **Save change**.
4. The editor submits its old `enabled: true`. The store turns the routine back on.

The same problem exists across two windows. An old edit can overwrite a subsequent disable or schedule change.

The switch needs an independent update, or saves need a version check that rejects stale drafts.

### 2. A disabled routine can still start an agent

[work.rs:9097–9099](crates/tervin-app/src/work.rs#L9097), [store.rs:3936–3945](crates/tervin-work/src/store.rs#L3936), [acp/mod.rs:356–392](crates/agent-runtime/src/acp/mod.rs#L356)

The final switch check releases its database transaction before entering the runtime.

1. Process A reads the routine as enabled.
2. Process B disables it and commits.
3. Process A enters ACP's launch implementation and spawns the agent.

There is no synchronization between the final check and the spawn. The extra check narrows the race but leaves requirement 2 unfulfilled.

There is a second problem. Turning the routine off and back on with the same configuration during checkout makes the old fire valid again. `routine_stands` ignores `active_since`, although the date claim checks it. I confirmed this using the implementation's SQL in memory.

### 3. A Task moved to Held or Blocked can still launch

[routines.rs:118–160](crates/tervin-app/src/routines.rs#L118), [routines.rs:279–299](crates/tervin-app/src/routines.rs#L279), [store.rs:2644–2654](crates/tervin-work/src/store.rs#L2644)

1. Two Tasks are ready when the fire reads the column.
2. While the first launches, move the second to Held.
3. Preparation reads the second Task in its new status.
4. `task_refusal` finds its earlier transition into `ReadyForAgent`.
5. The shared launch accepts Held → In progress and starts it.

Blocked has the same problem. Both transitions are legal for a person's launch under [status.rs:144–149](crates/tervin-work/src/status.rs#L144) and [status.rs:198–204](crates/tervin-work/src/status.rs#L198).

The routine needs to require current `ReadyForAgent` status on the prepared Task and enforce that condition in its Task claim.

### 4. A project switch during checkout does not stop the launch

[work.rs:9017–9025](crates/tervin-app/src/work.rs#L9017), [work.rs:7965](crates/tervin-app/src/work.rs#L7965), [work.rs:9094–9099](crates/tervin-app/src/work.rs#L9094)

**Pre-existing shared launch gap, inherited by routines.**

Start a fire in project A. While its fetch or checkout is running, open project B. The initial project comparison has already passed. The final checks cover routing consent and the routine switch, but neither checks the open project.

The agent starts in A after A has ceased to be the open project.

### 5. ACP can continue after refusing the configured permission mode

[acp/mod.rs:741–755](crates/agent-runtime/src/acp/mod.rs#L741), [acp/mod.rs:1597–1609](crates/agent-runtime/src/acp/mod.rs#L1597)

**Pre-existing shared launch gap.**

Configure an ACP profile with a restrictive permission mode. Have the agent report a more permissive default and reject the configured mode, or omit it from its available modes.

The adapter emits an informational note and proceeds to send the prompt under the remaining mode.

A person's launch has the same weakness. The routine inherits it unattended, so the claimed permission mode is not guaranteed. A failed selection of an explicitly configured mode must stop an unattended launch.

### 6. A confirmed disable can be lost on power failure

[store.rs:1170–1176](crates/tervin-work/src/store.rs#L1170), [store.rs:3895–3918](crates/tervin-work/src/store.rs#L3895)

**Existing board durability policy applied to a new authorization decision.**

1. An enabled routine is already durable.
2. At 01:59, switch it off. Settings reports success.
3. Power fails before the ordinary WAL commit is durable.
4. Reopen at 02:00. Recovery can restore the enabled row, and the routine fires.

The date claim receives stronger durability, but revoking authorization still commits under `NORMAL`. Acknowledged disables and restrictive schedule changes need equivalent protection.

## P2 — Incorrect behaviour

### 7. A late tick can launch outside its two-minute window

[routines.rs:57–76](crates/tervin-app/src/routines.rs#L57), [routines.rs:616–631](crates/tervin-app/src/routines.rs#L616)

Capture `now` at 02:01:59, then suspend the machine before the date is claimed. Resume at 09:00.

The scheduler continues using the earlier instant and can claim and launch the 02:00 routine. Waiting on the board or processing earlier routines introduces the same problem.

Re-evaluate the actual time when taking the claim. The claim timestamp should also describe when it was taken.

### 8. A running agent can be reported as a failed launch

[routines.rs:172–189](crates/tervin-app/src/routines.rs#L172), [work.rs:9146–9153](crates/tervin-app/src/work.rs#L9146), [routines.rs:589–600](crates/tervin-app/src/routines.rs#L589)

Let ACP start successfully, then fail the Ledger write while the board remains writable.

The shared launch returns `launch_persistence` and retains the running agent. The routine records `Failed`. Settings can say **0 launched, 1 failed**, and Usage never checks whether that agent is waiting for permission.

This is a known successful start with incomplete persistence. It needs a distinct representation. An uncertain start also needs to remain distinguishable from a confirmed failure.

### 9. Usage contradicts its own description and hides incomplete observations

[routines.rs:529–547](crates/tervin-app/src/routines.rs#L529), [routines.rs:584–599](crates/tervin-app/src/routines.rs#L584), [strings.ts:3406–3412](ui/src/lib/strings.ts#L3406)

Three concrete cases:

- A failed ACP handshake produces `0 launched, 1 failed`, although Usage explicitly says every failed launch is counted as launched.
- Kill Tervin immediately after the durable claim. Usage counts that unfinished claim as fired, with no indication that its end was never observed.
- Fail the Thread lookup. `thread_now` converts the error into `Other`, allowing Usage to present zero failures without disclosing the missing observation.

The aggregation needs separate attempt failures, observed Thread failures and incomplete records.

### 10. Usage places missed dates in the wrong reporting window

[routines.rs:72–73](crates/tervin-app/src/routines.rs#L72), [store.rs:4061–4069](crates/tervin-work/src/store.rs#L4061)

Leave Tervin closed for a week and reopen it today. Every recovered miss receives today's `claimed_at`.

A query starting today counts all those earlier missed dates. A query covering their actual scheduled dates can exclude them. The UI describes dates in the window, while the implementation filters the time the absence was discovered.

### 11. The board attributes unattended launches to a person

[store.rs:2808–2816](crates/tervin-work/src/store.rs#L2808), [work.rs:8372–8379](crates/tervin-app/src/work.rs#L8372)

**Pre-existing shared launch gap.**

Run any successful routine and inspect the Task's transition history. The Ledger correctly names `Actor::Trigger`, but the transition into In progress is recorded as `MoveActor::Person`.

The shared completion function hardcodes that attribution. It needs the actual launch actor.

### 12. One unreadable Task prevents every other ready Task from launching

[routines.rs:118–122](crates/tervin-app/src/routines.rs#L118), [store.rs:2466–2479](crates/tervin-work/src/store.rs#L2466)

Put one ready Task with an unreadable isolation value beside a valid ready Task. The fire takes its date, `board.tasks()` returns an error, and the entire fire stops. The valid Task remains untouched and the date cannot be retried.

Settings can only report that no end was recorded, although the scheduler observed the error.

The existing `tasks_naming_unreadable` API provides a way to continue with readable Tasks and report the exclusion.

### 13. Settings and documentation overstate permission holding

[strings.ts:2513–2514](ui/src/lib/strings.ts#L2513), [SECURITY.md:1053–1057](SECURITY.md#L1053), [docs/AGENTS.md:292–295](docs/AGENTS.md#L292), [CHANGELOG.md:20](CHANGELOG.md#L20)

Give an ACP agent an ordinary executable command request covered by an allow rule. The adapter selects `Answering::Policy` at [acp/mod.rs:2214–2215](crates/agent-runtime/src/acp/mod.rs#L2214), and the arbiter can answer automatically at [state.rs:4611–4617](crates/tervin-app/src/state.rs#L4611).

Yet Settings promises that permission requests wait for the person.

The earlier plan explicitly resolved this distinction in part B, item 6. The routine itself answers nothing. Existing Rules can still allow or refuse requests, and only requests requiring human intervention wait.

## P3 — Remaining discrepancies

- **Creation is only switched off by the UI.** [routines.rs:467–479](crates/tervin-app/src/routines.rs#L467) and [store.rs:3887](crates/tervin-work/src/store.rs#L3887) accept a new draft with `enabled: true`. The host does not enforce the two-step creation described in SECURITY.md.
- **The model claim exceeds ACP's capability.** [SECURITY.md:1049–1052](SECURITY.md#L1049) promises the profile's model. [acp/mod.rs:317–319](crates/agent-runtime/src/acp/mod.rs#L317) declares model selection unsupported. Requiring a model string does not establish which model the agent uses. This limitation predates routines.
- **Unattended network activity is incompletely documented.** [SECURITY.md:179](SECURITY.md#L179) describes fetching on a person's board launch. Routines also fetch before the Task claim, including attempts that subsequently refuse launch. The standing authorization and prompt contents described in the earlier plan's edge item 6 are missing.
- **The architecture still describes the old fetch point.** [docs/ARCHITECTURE.md:549](docs/ARCHITECTURE.md#L549) says opening the modal fetches remotes. [work.rs:7361](crates/tervin-app/src/work.rs#L7361) and [work.rs:7965](crates/tervin-app/src/work.rs#L7965) establish otherwise. This predates the change.
- **The missed-date test coverage omits potentially misleading overnight descriptions.** [routines.rs:79–90](crates/tervin-work/src/routines.rs#L79) renders only hours and minutes. A 23:59 schedule produces “between 23:59 and 00:01” without identifying the following date.

## What held up

| Area | Assessment |
|---|---|
| R3.1 — relative executable | Closed. Admission checks the prepared profile's located absolute path. |
| R3.2 — checkpoint durability | Closed for the reviewed board connections. Both opening paths configure `checkpoint_fullfsync`, and the date claim uses FULL synchronization. |
| Competing date claims | The immediate transaction and unique key correctly serialize claims. |
| Role and isolation selection | The routine supplies neither override. The effective non-worktree tier is refused. |
| Repository configuration | No routine creation or enablement path found through `.tervin/` parsing. |
| Answers, verdicts and merges | No direct routine path found. Existing Rules retain their own authority. |
| Schema 18 | Additive, shared between migration and fresh creation. No destructive step found. |

## Verification

I reviewed the diff and relevant existing launch, ACP, board and policy implementations. I also ran read-only SQL checks against in-memory copies of the fixtures.

- All 23 existing schema 17 tables retained their rows after applying step 18 twice.
- The resulting schema matched the v18 fixture. Fresh-schema column definitions also matched.
- Integrity and foreign-key checks passed.
- Duplicate date inserts returned one successful claim and one no-op.
- The old fire becoming valid again after an off/on cycle was reproduced using the actual SQL.

No repository files changed. I did not run the Rust or UI suites, launch agents, or simulate a physical power failure. The concurrency and power-loss sequences are code-review deductions.

**NO-GO**
