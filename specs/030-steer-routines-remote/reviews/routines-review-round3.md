# Spec 030 design review: routines, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-030-review-brief-routines-round3.txt` (codex-cli 0.169.0; 158,522 tokens) against ec716b7a on wave-4-030-steer. The final answer is recorded below unedited.

```

**NO-GO. Two P2 gaps remain: executable selection can differ from admission, and later checkpoints can undo the claim’s power-loss protection. No P1 found.**

This was read-only. No files changed, tests run, or agents started. The sequences below are deductions from the proposed design and existing code, not reproduced failures.

**1. Round 2’s findings**

| Finding | Status | Evidence |
|---|---|---|
| R2.6 P2 — admission not bound to prepared runtime | **CLOSED** | Admission checks the retained profile and attached adapter on the exact value subsequently launched. [plan.md:451](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:451) The executable issue below is separate. |
| R2.3a P2 — system crash can erase a committed claim | **OPEN** | The claim’s own commit is synchronized, but subsequent checkpoints lose `fullfsync` protection. The lifetime durability guarantee remains incomplete; see answer 3. [plan.md:325](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:325) |
| R2.2 P3 — fresh boards skip upgrades | **CLOSED** | Both the numbered step and current-schema batch must contain the tables and index, with a fresh-board test. [plan.md:300](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:300), [tasks.md:58](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/tasks.md:58) |
| R2.3b P3 — missed reason invents a cause | **CLOSED** | The sentence now reports only that no fire was recorded during the window. [plan.md:376](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:376) |
| R2.4 P3 — preserve captured preview root | **CLOSED** | `prepare_launch` takes the caller’s captured root; fires capture once and compare the project before each launch. [plan.md:393](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:393), [plan.md:407](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:407) |

**2. Admission**

I found no profile-save or adapter-registration interleaving that substitutes a different retained profile or adapter after `admit`:

- Preparation clones `state.profiles`, builds a retained runtime map, derives options from that map, and attaches an adapter from that same map. Registry `get` clones the `Arc`. [work.rs:4819](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4819), [work.rs:4845](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4845), [registry.rs:229](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/registry.rs:229)
- The launch body clones `prepared.runtime`, obtains its options, and calls that adapter’s `launch`. It does not look up the adapter again. [work.rs:5136](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:5136), [work.rs:5160](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:5160)
- `launch_isolation` reads `state.profiles` during preparation and again during launch. That read collects configuration directories for container mount checks; the worktree path has no container plan and does not use those directories to select an agent. Thus the plan’s “nothing reads the profiles … again” sentence is literally inaccurate, but its following qualification describes the harmless read correctly. [work.rs:3892](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:3892), [work.rs:5143](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:5143), [work.rs:4579](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4579)

A replacement before preparation is examined by admission; one after preparation does not replace the retained values. ACP’s adapter capability is static `Supported`. I found no sequence here that launches a different adapter lacking that declaration. [plan.md:464](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:464), [acp/mod.rs:243](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/acp/mod.rs:243)

**P2 — R3.1: a successful `Located` can contain a relative executable path.**

The binary-binding argument assumes an absolute path, but `resolve_in` returns any executable spelling containing `/` unchanged. It also accepts relative PATH directories. `Located::path` merely returns that stored value. [binaries.rs:159](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-core/src/binaries.rs:159), [binaries.rs:115](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-core/src/binaries.rs:115)

Concrete input and sequence:

1. Tervin’s process working directory is `/launch`. Install executable ACP peer **A** at `/launch/bin/peer`.
2. Save profile `p`, runtime `peer-acp`, binary `bin/peer`, model `configured`, no extra environment or arguments. Register its custom ACP adapter. Relative binary spellings are accepted; profile normalization trims them without making them absolute. [commands.rs:3756](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:3756), [profile.rs:451](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/profile.rs:451)
3. Durable board rows contain enabled routine `r`, Tuesday `02:00`, profile `p`, worktree isolation; Task `t` is ready, unarchived, unclaimed, with no Spec. Project `/p` has stable `main`, no remotes, and a committed executable `bin/peer` containing different ACP peer **B**.
4. At `2026-11-17 02:00`, claim succeeds. Preparation checks `bin/peer` relative to `/launch`, recording `OnPath("bin/peer")`. `admit` accepts it.
5. `attempt_launch` creates the worktree and copies the relative spelling into `config.binary`. ACP resolves that spelling again in Tervin’s directory, then spawns it with `current_dir` set to the worktree. The Unix child executes the worktree’s **B**, not checked executable **A**. [work.rs:4544](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4544), [work.rs:4661](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4661), [acp/mod.rs:339](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/acp/mod.rs:339)

Rust explicitly warns that relative executable paths combined with `current_dir` are unstable across platforms; its Unix implementation changes directory before execution and uses that path for relative programs on macOS. [Command documentation](https://doc.rust-lang.org/std/process/struct.Command.html#method.current_dir), [Unix implementation](https://doc.rust-lang.org/src/std/sys/process/unix/unix.rs.html#657-674)

No concurrent save or install is required. This contradicts the binary-binding claim at [plan.md:469](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:469).

Separately, an absolute path retains no executable identity: replacing its file or retargeting its symlink after admission changes what runs. Removing it without replacement ordinarily produces a spawn failure rather than selecting another absolute location. The text specifies path retention, not file-content retention; whether protection against installed-file replacement is intended cannot be settled from it.

**3. Durability**

**The connection bracketing itself is sound as specified.** With the connection mutex held throughout setting, transaction completion and restoration, the claim cannot commit under NORMAL, and another transaction on that connection cannot commit under FULL. Other connections retain their settings. The existing Store has one mutex-protected connection. [store.rs:539](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:539), [plan.md:325](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:325)

That depends on implementation terminating a failed transaction before restoring `synchronous`; the implementation is absent. **P3:** the proposed “failure” test uses a taken key, which exercises a successful no-op transaction, not a failed insert or commit. [plan.md:354](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:354)

**P2 — R3.2 / remaining R2.3a: later checkpoints can discard the durable WAL copy without a durable database copy.**

WAL/FULL synchronizes the claim commit. Later checkpointing must safely transfer that protection to the database before WAL reuse. SQLite’s checkpoint-specific `checkpoint_fullfsync` defaults off; temporary `fullfsync=ON` does not protect checkpoints after it is restored to off, including checkpoints from other connections. [SQLite synchronization settings](https://www.sqlite.org/pragma.html#pragma_synchronous), [checkpoint_fullfsync](https://www.sqlite.org/pragma.html#pragma_checkpoint_fullfsync), [WAL checkpoint ordering](https://www.sqlite.org/wal.html#concurrency)

Concrete input and sequence:

1. Initially durable rows: enabled routine `r`, Tuesday `02:00`, valid absolute-path ACP profile; Task `t` ready and unclaimed; no fire for `2026-11-17`. Routine tables and their empty indexes already exist.
2. At `02:00:00`, `claim_fire` commits under FULL with `fullfsync=ON`. Its WAL record reaches permanent storage. Settings return to NORMAL/off, and `t` launches.
3. Before `02:01`, ordinary board writes—repeated `patch_task` calls on unrelated Task `u`—cross the automatic-checkpoint threshold. The checkpoint copies the fire and Task changes into the database using plain `fsync`; a subsequent NORMAL write resets/reuses the checkpointed WAL. Board mutations currently commit under NORMAL. [store.rs:664](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:664), [store.rs:1948](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-work/src/store.rs:1948)
4. The drive persists the WAL reuse while the copied database pages remain in volatile drive cache. Power fails. Recovery can therefore retain the older valid database pages—no fire and `t` ready—without the overwritten WAL copy.
5. Reopening at `02:01:00` claims the same date and launches again. If the old branch survives, the existing launch code chooses a fresh branch suffix. [work.rs:4263](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/work.rs:4263)

The persistence ordering in step 4 is an inference from the documented behavior, not an observed hardware failure. Apple documents that plain `fsync` permits volatile drive caching and reordered persistence; `F_FULLFSYNC` requests the stronger flush. The claim’s original full flush can be honored completely in this sequence. This is consequently additional to the plan’s exception for storage that dishonors a requested flush. [Apple fsync documentation](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/fsync.2.html)

The stated loss of later fire details, `ended_at`, and Task claims is otherwise accurate. The claim that the date necessarily remains taken is incomplete because of this checkpoint path. [plan.md:343](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:343)

**P3:** “one `F_FULLFSYNC` per claim” is not an exact cost bound: a claim commit can also trigger automatic checkpoint syncs while those flags remain enabled. [plan.md:338](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:338), [SQLite automatic checkpoints](https://www.sqlite.org/wal.html#automatic_checkpoint)

**4. Gates, merges and a person’s Launch press**

I found no additional specified routine route to answer a gate or invoke a merge/verdict. ACP requests still use `Answering::Policy`; policy can allow, while requests requiring a person remain held. Admission’s adapter declaration does not prove that every action asks permission, which the plan now states accurately. [plan.md:438](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:438), [plan.md:485](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:485), [acp/mod.rs:1223](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/acp/mod.rs:1223)

The executable-selection gap above remains relevant to which program actually runs despite that declaration.

The extraction preserves the preview snapshot point, ticket-cache separation, Human attribution for presses, retained launch inputs, registration and event draining. I found no specified change to a person’s Launch semantics. Actual equivalence cannot be verified before implementation. [plan.md:391](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:391), [commands.rs:5311](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:5311)

Under the agreed final-round cap, record these reasons for deferral:

- **R3.1:** “Routines leave spec 030 because admission accepts relative executable locations that can launch a different program after the shared launch changes directory to the worktree.”
- **R3.2 / R2.3a:** “Routines leave spec 030 because synchronizing only the claim transaction leaves later macOS checkpoints and WAL reuse able to erase that claim after power loss, permitting another launch for the same local date.”

**NO-GO for T017–T024. Defer all routines work out of spec 030; no round 4.**
```
