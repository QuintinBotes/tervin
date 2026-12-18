# Spec 030 design review: routines, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-030-review-brief-routines-round2.txt` (codex-cli 0.169.0; 148,838 tokens) against 051b60ab on wave-4-030-steer. The final answer is recorded below unedited.

```

Two P2 design gaps remain: admission checks can validate a different profile from the one launched, and the board’s current SQLite settings do not make a committed claim durable across every interruption. No P1 found.

This was read-only. No files changed, tests run, or agents started. The execution traces below are deductions from the proposed sequence and existing code, not reproduced failures.

1. **Round 1’s findings**

“CLOSED” here means the particular round 1 requirement is now specified; the additional cases below still need resolution.

| Finding | Answer | Evidence |
|---|---|---|
| B1.1 | **CLOSED** | Three new tables and an index; no existing table is altered or copied. [plan.md:247](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:247) |
| B1.2 | **CLOSED** | Reservation, empty fires, process interruption and competing windows are explicit. System-crash durability is a separate gap below. [plan.md:289](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:289) |
| B2.1 | **CLOSED** | Preparation includes runtime attachment; production fires use `launch_prepared`, including registration and draining. [plan.md:327](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:327) |
| B2.2 | **CLOSED** | Fires never touch the window’s ticket cache; actor travels on the private ticket. [plan.md:340](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:340) |
| B3.1 | **CLOSED** | Rules policy may allow; the routine itself answers nothing. [plan.md:374](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:374), [spec.md:316](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/spec.md:316) |
| B4.1 | **CLOSED** | Adapter-level `Supported` is explicitly an admission rule, without claiming every action asks permission or upgrading capabilities. [plan.md:363](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:363) |
| B5.1 | **CLOSED** | Fire-now removed. [plan.md:513](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:513) |
| B5.2 | **CLOSED** | Save and fire checks are explicit. Their binding to the actual launch remains the P2 in answer 6. [routines-ipc.md:15](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/contracts/routines-ipc.md:15) |
| B5.3 | **CLOSED** | Delete removed; retained fires have no routine foreign key and snapshot the name. [plan.md:258](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:258), [plan.md:516](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:516) |
| B6.1 | **CLOSED** | Both `launched_by` and the presence sentence removed. [plan.md:520](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:520) |
| B7.1 | **CLOSED** | Standing authorization, future Tasks, prompt fields and fetch before the **Task** claim are disclosed. The new **fire** claim precedes them. [plan.md:438](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:438) |
| B7.2 | **CLOSED** | Event routines removed. [plan.md:507](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:507) |
| B7.3 | **CLOSED** | No routine reader or writer is added to `.tervin/`; that boundary remains explicit. [data-model.md:67](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/data-model.md:67), [workspace_dir.rs:19](/Users/quintinbotes/Projects/tervin-w4-030/crates/block-engine/src/workspace_dir.rs:19) |

2. **Requirement 1: existing rows**

**Yes.** For a board at the immediately previous version, the specified SQL does not modify any existing application row, including `board_rules` if 012 landed first. It adds schema objects and changes the version stamp. Migration takes an immediate transaction, rechecks the version under its lock, runs the upgrade and commits the stamp together. [store.rs:721](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:721), [store.rs:763](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:763), [store.rs:1004](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:1004)

**Yes, the named test can detect a changed row as specified.** It compares complete before/after rows in every pre-existing table, rather than merely checking counts or integrity. Its implementation does not exist yet, so that comparison cannot presently be verified. [plan.md:277](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:277)

**P3 — explicitly cover fresh boards too.** T019 names the upgrade step, but fresh databases skip numbered upgrades: version zero maps to the current version. The new tables also need to appear in the current-schema creation batch. This does not undermine previous-row preservation. [tasks.md:58](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/tasks.md:58), [store.rs:655](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:655), [store.rs:755](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:755)

3. **Requirement 2: claims and clocks**

For application crashes and retained database state, the specified contract works:

- Only the caller whose insert succeeds **and commits** proceeds.
- Competing windows serialize their writes; `UNIQUE(routine_id, fire_key)` survives different clocks and tick timings.
- Empty and interrupted fires retain their keys; interrupted fires are never resumed.
- A tick beyond `DUE_GRACE` records a miss rather than launching late.
- Misses use the same unique key and conflict handling, so a miss and a fire cannot both own it.

Those properties follow from [plan.md:290](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:290). I found no specified route that launches before a successful claim commit.

**P2 — a system crash can erase that committed claim and permit a second fire.**

Concrete input and sequence:

1. Durable initial rows: enabled routine `r`, Tuesday at `02:00`, valid ACP profile; Task `t` is `ready_for_agent`, with no Thread claim. There is no `(r, 2026-11-17)` fire.
2. At `02:00:00`, the fire commits its claim, launches `t`, and the provider receives the prompt.
3. Before the recent WAL transactions are synchronized, a system crash or power loss occurs. Recovery loses the fire claim and subsequent Task updates, restoring those initial rows.
4. The app reopens at `02:01:00`, within the two-minute grace. It claims `(r, 2026-11-17)` again and launches again.

The board explicitly uses WAL with `synchronous=NORMAL`. [store.rs:664](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:664) SQLite documents that this combination can roll back committed transactions after power loss or a system crash, while preserving them across application crashes. [SQLite synchronous documentation](https://www.sqlite.org/pragma.html#pragma_synchronous)

Thus the first launch had a committed claim, but the claim need not survive the interruption. The plan needs to state and enforce the durability boundary before launch; a synchronized claim commit, such as WAL `FULL` for that commit, addresses this case under SQLite’s documented guarantees.

**P3 — the missed reason overstates its evidence.** An awake window whose clock jumps from `01:59` to `02:05` records “the window was closed or the Mac was asleep.” The plan explicitly supports that clock jump, but neither asserted cause occurred. Use a reason describing the expired fire window. [plan.md:315](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:315)

4. **Requirement 3: moved launch functions**

The identified bodies contain the required work. `launch_preview` attaches the runtime at [work.rs:4764](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4764). The post-`take` launch body calls `attempt_launch`, handles container ownership, and calls `register_launched_thread`. [work.rs:5054](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:5054), [work.rs:5100](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:5100)

Registration owns the session before publishing it and drains the event stream. Therefore a fire using the specified helpers gets the same attachment, registration and draining as a press. [commands.rs:5274](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:5274), [commands.rs:5305](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:5305)

The planned attribution has no crossover: fresh tickets are Human; only fires apply `by_routine`; routine tickets never enter `state.launches`; `LaunchDraft` has no actor input. [plan.md:340](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:340), [work.rs:3695](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:3695)

**P3 — exact equivalence during project switching needs one detail preserved.** Currently the preview captures `project_root` before entering `blocking`. The proposed helper signature omits that captured root. Moving its read inside the helper changes which project a queued preview sees if the project switches meanwhile. Preserve the snapshot point or explicitly define that changed behavior. [work.rs:4735](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4735), [plan.md:329](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:329)

Actual equivalence remains unverified until the extraction exists. The planned integration seam uses `attempt_launch`, so it does not itself exercise Tauri registration. [plan.md:349](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:349)

5. **The narrowing**

I found no operative dependency on D3–D7 in part B, the three routine entities or the two commands. Their removal leaves schedules, save/list, enable/disable, owner information and fire history intact. [data-model.md:34](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/data-model.md:34), [routines-ipc.md:10](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/contracts/routines-ipc.md:10)

Once 016 E4 draws the rows, a person can create a nightly routine, turn it on or off, and inspect launches, refusals, misses and interrupted fires. Immediate work uses the Task’s Launch control. That is a usable US2. [tasks.md:63](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/tasks.md:63)

012’s historical D7 separates board rules from launching routines; D8 leaves the launch guard to 030. Nothing requires retaining that guard after 030 explicitly defers it. I read these at commit `5411fc16`, `specs/012-coordinator/plan.md:584` and `:590`; 030 records that narrowing at [plan.md:524](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:524).

6. **Gates, merges and excluded hosts**

No planned routine call answers an approval or invokes a verdict/merge. Existing ACP requests go through Rules with `Answering::Policy`; policy allowances therefore remain possible without becoming routine answers. [plan.md:374](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:374), [acp/mod.rs:1223](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/acp/mod.rs:1223)

**P2 — fire-time admission is not bound to the prepared runtime.**

Concrete input and sequence:

1. Routine `r` is enabled for Tuesday `02:00`, with `profile_id=p`, `role_id=null`, `isolation=worktree`. Task `t` is valid and `ready_for_agent`; `/p` has a stable `main` branch and no remotes.
2. Profile `p` initially selects a valid registered ACP adapter and binary.
3. At `02:00`, the fire commits its claim and passes the prescribed profile/capability/binary revalidation.
4. Before `prepare_launch`, `agents_save_profiles` replaces profile `p` with the same id, `runtime_id="claude-code"`, an installed Claude binary and valid model `"sonnet"`.
5. `prepare_launch` reads the profiles again and attaches Claude’s runtime. `by_routine` changes the actor; unchanged `launch_prepared` launches Claude.

The plan checks once before reading Tasks, then prepares each launch separately. [plan.md:300](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:300), [plan.md:340](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:340) Profile replacement is allowed, and preparation selects from its fresh snapshot. [commands.rs:3989](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:3989), [work.rs:4738](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4738), [work.rs:4012](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4012)

The shared launch body contains no routine admission check, and Claude satisfies its termination requirement. [work.rs:5054](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:5054), [claude/mod.rs:912](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:912)

Bind admission to the **exact retained profile and attached adapter used by each prepared launch**. A fire-wide lookup of a mutable profile id is insufficient.

**NO-GO for starting part B (T017–T024) until the two P2 contracts above are resolved.**
```
