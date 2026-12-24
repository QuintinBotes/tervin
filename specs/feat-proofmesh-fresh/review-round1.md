Reviewed `7e4deb0b..36ccddc9`, including the existing Git service, process supervision, IPC handlers, React consumers, and the locally installed Proofmesh 0.1.0 implementation. Static review only. I ran no app, tests, or network commands.

**I found five P1 issues.** The most consequential are outside the assumptions made by the scripted fixtures. Real Proofmesh detaches ordinary adapters, and its trusted-build mode can fetch dependencies.

## P1 — Security or data loss

### 1. Quitting can leave detached Proofmesh adapters running

`crates/tervin-app/src/proofmesh_watch.rs:283–287,378–385,425–428`  
Proofmesh `src/indexer/adapter-host.ts:85–93,188–193`

Proofmesh starts **cold adapters in their own process groups**, even without `--warm`. Its SIGTERM handler explicitly kills those groups. Tervin's quit path sends SIGKILL directly to the watch group, preventing that handler from running.

**Trigger:** Start watching a large TypeScript or C# project. Quit while an adapter is analysing files, or while the C# adapter is waiting for a build subprocess.

The adapter and its descendants are outside the group Tervin kills. They can survive the watch, potentially consuming substantial memory or continuing a build.

**Expected:** Give Proofmesh an opportunity to terminate its adapters on quit, with bounded escalation and supervision that also accounts for detached descendants. Verify this against the real process topology. The fixture at `proofmesh_watch.rs:470` starts an ordinary background `sleep`, which cannot expose this defect.

### 2. The offline guarantee fails for trusted C# repositories

`crates/tervin-app/src/proofmesh.rs:604–619,694–709`  
`crates/tervin-app/src/proofmesh_watch.rs:238–239,379–385`

The cleared environment and empty `GIT_ALLOW_PROTOCOL` are present. However, Proofmesh's repository listing can explicitly report `trusted: build evaluation`, and Tervin accepts that registration without retaining the trust information.

The installed implementation confirms the consequence.

- Proofmesh `src/indexer/coordinator.ts:290,407–410` selects and passes `trusted_build`.
- `adapters/csharp/Program.cs:66–68` selects the trusted loader.
- `adapters/csharp/Loader.cs:359–370` starts `dotnet restore` for the solution or project.

**Trigger:** Watch a registered C# project with an existing build-evaluation grant. Change its project file to require a package absent from the local cache.

NuGet can contact its configured package source. Git's protocol allowlist has no authority over that request. Trusted build evaluation can also execute repository-controlled build logic.

**Expected:** Require an enforceable offline, no-build-execution indexing mode, or refuse watches that cannot meet those guarantees. Check the effective mode throughout the watch's lifetime because Proofmesh reads the grant again for each index.

### 3. Group signalling can kill an unrelated process group after PID reuse

`crates/tervin-app/src/proofmesh_watch.rs:318–323,412–428`

`Child::try_wait()` reaps an exited child when it returns `Ok(Some(_))`. The code subsequently issues `kill(-group, SIGKILL)` and only then clears the published group number.

There is also a separate race between a stopping thread loading `shared.group` and the supervisor reaping the leader.

**Trigger:** The watch exits without surviving group members. The supervising thread is descheduled after `try_wait()` succeeds, or a stopping thread is descheduled after loading the group number. Under sufficient process churn, the OS reuses that ID for another group before `kill()` executes.

**Expected:** Preserve ownership of the group identifier through the final signal. Serialize signalling and reaping, observe exit without reaping where necessary, and withdraw the identifier before releasing ownership. `SeqCst` does not protect the lifetime of an OS identifier.

The safety comment at line 321 is incorrect under the current implementation.

### 4. A delayed Start can create an invisible watch for a closed project

`crates/tervin-app/src/commands.rs:2616–2620,10424–10427`  
`crates/tervin-app/src/proofmesh_watch.rs:195–204,238–259`

**Trigger:**

1. Press Start for project A.
2. While `repo list` or the Git configuration check is running, switch to B.
3. `open_project` installs B and `keep_only(B)` finds no running watch.
4. A's original Start completes its checks, acquires the slot and starts watching A.

B's row filters out A's watch and reports **Off**. A can continue indexing indefinitely without a visible Stop button. A delayed request can also replace a newer watch for B.

The reverse ordering is dangerous too. The IPC handler reads the project inside the queued blocking closure, so a press made while A is displayed can start B if the host moves first.

**Expected:** Bind Start to the project and command the person reviewed, using a host-issued generation or equivalent identity. Invalidate pending starts on project change and serialize the final validation and publication with project changes. Keep paths out of the Start arguments.

### 5. Repository identity can redirect the watch and bypass the checked checkout

`crates/tervin-app/src/proofmesh.rs:623–643,694–709`  
`crates/tervin-app/src/proofmesh_watch.rs:238–259,338–345`

There are two concrete routes.

- **Moved registration.** Start A, let the watch exit, then use Proofmesh's supported `repo move` to move its registration to checkout B during backoff. The next attempt checks A's Git configuration but executes the retained repository ID, which now names B. Proofmesh `src/cli/main.ts:591–604` explicitly preserves that ID.
- **Ambiguous listing.** Proofmesh `src/cli/main.ts:533–535` prints repository names and roots without escaping. `src/meshstore/catalog.ts:134–143` accepts a supplied name containing a newline. A registration for B with a name such as `project  /code/A\nother` produces a first line that `repository_at` accepts as a registration for `/code/A`.

**Expected:** Use an unambiguous, machine-readable registration lookup and validate the repository-to-canonical-root mapping before every spawn, including restarts. Stop and require a new press if the mapping changes. The existing comment at `proofmesh.rs:625–628` already explains why retaining an ID is unsafe.

## P2 — User-visible incorrect behaviour

### 6. Stop and quit can race a spawn that has not published its group

`crates/tervin-app/src/proofmesh_watch.rs:283–287,304–307,338–345,385–393,417–423`

**Trigger:** Stop while the supervisor is inside its second configuration check, or quit between `command.spawn()` and `shared.group.store(...)`.

The stop path observes group zero and sends nothing. The supervisor can still spawn after cancellation. For an ordinary Stop, the child can run for three seconds before receiving SIGKILL, without receiving SIGTERM. On quit, the app can disappear before that escalation happens.

**Expected:** Make cancellation, spawn and group publication one coordinated lifecycle operation. Quit must prevent future starts and account for every in-flight spawn before returning.

### 7. Closing a project loses ownership of a group still shutting down

`crates/tervin-app/src/proofmesh_watch.rs:246–254,272–287,304–307`

**Trigger:** A watch ignores SIGTERM or takes time to finish. Switch projects and immediately quit.

`keep_only` removes the old slot before shutdown finishes. `stop_all` subsequently has no reference to that group. The detached supervisor dies with Tervin before its three-second escalation.

Similarly, pressing Stop followed immediately by Start permits two watch processes for the same project during the grace period.

**Expected:** Track stopping groups until confirmed termination. Report a stopping state, prevent overlapping replacements, and include retiring groups in quit cleanup.

### 8. Background freshness processes can outlive Tervin

`crates/tervin-app/src/proofmesh_watch.rs:106–119`  
`crates/tervin-app/src/proofmesh.rs:225–229,492–500,629–653`  
`crates/tervin-app/src/lib.rs:1505–1506`

**Trigger:** Quit during a slow automatic `proofmesh status --fresh` or `repo list`.

These synchronous CLI children are owned by `run_bounded`, outside both the MCP registry and watch registry. Its deadline and kill logic run in Tervin threads that disappear on quit. Proofmesh's discovery can itself wait on Git for up to ten minutes.

**Expected:** Register and cancel in-flight freshness children on shutdown, including their subprocesses. Prevent a queued freshness operation from starting another child after shutdown begins.

### 9. The graph's automatic freshness read reintroduces the login-shell probe

`ui/src/design/tervin/CodeMap.tsx:54`  
`crates/tervin-app/src/proofmesh.rs:416–417,483–487,569–581`  
`crates/tervin-core/src/binaries.rs:233–239,419–436,638–648`

**Trigger:** Open the Proofmesh graph with a cold login-PATH cache, Proofmesh already available on inherited PATH, and a shell startup file that performs a network-backed plugin update.

Export deliberately uses `find_without_probe`. Mounting the new freshness component immediately calls `resolve`, which uses `Program::find` and starts the login shell.

**Expected:** Preserve the graph's non-probing lookup boundary for automatic freshness reads. This is a regression of the issue previously recorded in `specs/feat-proofmesh-views/review-round1.md:147–156`.

### 10. Repository diff-program protection is incomplete

`crates/tervin-app/src/proofmesh_watch.rs:291–301,338–345`  
`crates/git-service/src/lib.rs:1055–1067`

**Trigger:** Set repository-local `diff.external` before starting, or add `diff.conv.textconv` while an existing watch is running.

The helper's expression matches only `diff.<driver>.textconv` and `diff.<driver>.command`. It misses `diff.external`. Configuration is checked at process startup and restart, while one watch can perform many indexes without another check.

**Expected:** Refuse all applicable repository-owned diff-program settings and enforce the restriction on the Git operations performed throughout indexing.

This commit does reuse Reach's helper as planned. I did not establish an actual invocation of `diff.external` by the installed watch implementation, so this is a protection gap rather than a demonstrated execution exploit.

### 11. The freshness line can describe a different snapshot from the answer

`ui/src/design/tervin/ReviewGit.tsx:66–67`  
`ui/src/design/tervin/CodeMap.tsx:54`  
`ui/src/components/ProofmeshFresh.tsx:34–40`  
`crates/tervin-app/src/proofmesh.rs:380–383`

**Trigger:** Read a graph at snapshot S1, change the project, and let watch publish S2. Leave the graph open for the next poll.

The graph still contains S1's edges, but the adjacent line now says `Proofmesh: current at <S2 commit>`. The indexing and failure messages explicitly claim that answers come from the snapshot named by the status call.

Reach has the same problem even without a race. Its answer can concern an agent branch's head snapshot while freshness concerns the main checkout's current snapshot.

**Expected:** Carry the displayed answer's snapshot identity into the freshness presentation. Distinguish the cached answer from the latest project index and identify when the displayed answer needs refreshing.

### 12. Inconsistent status results can produce false freshness claims

`crates/tervin-app/src/proofmesh.rs:492–525`  
`crates/tervin-app/src/proofmesh_watch.rs:145–161,645–653`

**Trigger:** `status --fresh` reports snapshot S1 as current. An index publishes S2 before the second status call. Both responses name the same repository.

The implementation drops the commit when snapshot IDs differ but retains S1's `current` flag. It can therefore report S1 as current after observing a different published snapshot.

There are two related cases:

- A missing or malformed `changed_count` becomes zero, producing `0 files differ` for an explicitly stale snapshot.
- A positive Git commit distance is discarded whenever `current` is true. An empty commit or a revert can produce this legitimately because Proofmesh compares manifests. The new test at lines 645–653 explicitly expects the old commit to be called current.

**Expected:** Retry or report unknown on inconsistent snapshot identities. Preserve missing counts as unknown. Report working-tree agreement and commit distance separately when they disagree.

### 13. Watch indexing and failures are not reliably represented by the status JSON

`crates/tervin-app/src/proofmesh.rs:511–536`  
`crates/tervin-app/src/proofmesh_watch.rs:134–147`

Proofmesh `src/indexer/watch.ts:49–64` calls `indexRepository` directly and catches failures by logging them. The normal CLI index path creates a job at `src/cli/main.ts:629–632`. Watch does not use that path.

**Trigger:** A manual index fails. Later the watch successfully publishes a replacement snapshot.

Proofmesh's `lastIndexFailure` reads the last **job** (`src/meshstore/catalog.ts:896–901`). The successful watch index may have created no replacement job. Tervin consequently keeps reporting the historical failure even when the new snapshot matches the tree. Watch's own running index can likewise be absent from `data.jobs`.

**Expected:** Distinguish job history from the watch's actual activity and the published snapshot. Verify the presentation against a real watch-generated index.

### 14. A slow poll can indefinitely suppress results and the Stop control

`ui/src/components/ProofmeshFresh.tsx:26–45,53–55`  
`crates/tervin-app/src/commands.rs:2621–2637`  
`crates/git-service/src/lib.rs:232,1092–1094`

**Trigger:** A large or stalled repository takes 40 seconds to answer each freshness request.

The fixed 30-second interval increments `latest` before the preceding read resolves. Every reply can be discarded indefinitely. Start and Stop compete with those same polls, and both mutation responses wait for another full freshness calculation. Git alone has a five-minute deadline.

A running watch can therefore have no usable Stop button, and a refused Start can lose its error to a background read.

**Expected:** Allow one freshness read at a time, schedule the next after completion, give mutations precedence, and expose watch state and Stop independently of expensive snapshot reads.

### 15. Detached output-reader threads can leak and overwrite newer output

`crates/tervin-app/src/proofmesh_watch.rs:394–410,429–449`

**Trigger:** A process outside the watch group inherits stdout or stderr and holds the descriptor open. The watch exits and restarts.

Dropping the reader handles detaches the threads. A reader blocked in `read_until` has no cancellation mechanism. Each restart can leave two more threads and descriptors behind. An old writer can also overwrite the new run's `last` field.

Additionally, `std::thread::spawn` panics on thread creation failure. The release profile uses `panic = "abort"` (`Cargo.toml:65`).

**Expected:** Use cancellable reads with bounded shutdown, join the readers, isolate output by run, and handle reader creation failures by terminating the child and reporting the failure.

### 16. The displayed memory figure is not the effective budget

`crates/tervin-app/src/proofmesh_watch.rs:170–184`

**Trigger:** On a 32 GB Mac, configure the TypeScript adapter for 24 GB and start watching a sufficiently large TypeScript project.

The row calculates 16 GB from physical memory, accompanied by a configuration caveat. Proofmesh reads the actual repository setting at `src/indexer/coordinator.ts:325–332`. It can also start multiple processes for one language, each with its own budget (`:139–147,415–420`).

**Expected:** Display the effective configured limits where available, explicitly identify the default when overrides are unknown, and explain that concurrent workers can multiply the memory used.

## P3 — Minor

### 17. Supervisor creation failure leaves a phantom running watch

`crates/tervin-app/src/proofmesh_watch.rs:249–260`

**Trigger:** The OS refuses to create the supervisor thread because resources are exhausted.

The slot is installed as `Starting` before thread creation. The error returns without clearing it. Subsequent Start calls can return success for a watch that has no supervisor.

**Expected:** Roll back the slot or transition it to `Stopped` with the creation error.

### 18. Some untrusted strings bypass the output cleaning and limits

`crates/tervin-app/src/proofmesh.rs:694–709`  
`crates/tervin-app/src/proofmesh_watch.rs:166–168,298–301`  
`crates/git-service/src/lib.rs:244–248,1080–1088`

**Trigger:** Return a `repo_` identifier containing bidi controls or an excessively long string, or configure many diff-driver keys containing unusual characters.

The command preview interpolates the identifier directly. The refusal message joins raw Git keys, and Git's output collector uses unbounded `read_to_end`.

**Expected:** Validate repository IDs against their actual grammar, cap and clean displayed configuration keys, and bound the configuration read while collecting it. Reject overflow without starting the watch.

## What passed inspection

- The three IPC names are registered and their TypeScript interfaces match the Rust serialization.
- Start accepts no path or executable argument directly from the window.
- `Program::command` clears the environment, supplies `GIT_ALLOW_PROTOCOL=""`, uses an absolute executable and starts from `/`.
- Proofmesh JSON reads have a 1 MiB collection limit. Watch output reads use a 64 KiB chunk limit and cleaned, capped display text.
- The restart loop implements a one-second initial delay, doubling with a 60-second ceiling, and a rolling five-exit cutoff with an explanatory state.
- The ordinary pre-start and restart paths both check repository diff drivers and refuse configuration-read errors.

The existing tests cover the straightforward lifecycle but miss the process topology, cancellation ordering, registration changes, and snapshot transitions that determine whether the protected requirements hold.

**NO-GO**
---

## Resolution (builder, 2026-12-16)

One review, per the owner's rule of 2026-12-10. Each finding, and what was done:

1. P1 detached adapters on quit: fixed. `stop_all` sends SIGTERM to every watch (current and
   retiring), waits up to 3 s for each group, then SIGKILLs what is left. Test
   `quitting_lets_proofmesh_end_the_adapters_it_started_outside_its_group` (fails with the old
   SIGKILL-first quit). A watch that ignores SIGTERM for 3 s still loses its adapters: stated.
2. P1 trusted build evaluation fetches: fixed. `repository_at` now returns the trust flag; a
   trusted registration is refused before every start and stops a running watch within 30 s.
   Test `a_trusted_or_moved_registration_is_refused_before_and_while_it_runs`. A grant made in
   the 30 s between checks can reach one index: stated.
3. P1 group signal after reap: fixed. Exit is observed with `waitid(WNOWAIT)`; the group is killed
   and the leader reaped under the same lock every signal takes, so the id is never reused while
   it can be signalled.
4. P1 delayed Start for a closed project: fixed. The freshness answer carries `project`; Start
   names it back (compared only) and the host re-checks the open project under the slot lock after
   its checks. Test `a_start_for_a_project_closed_meanwhile_starts_nothing`.
5. P1 repository identity: the moved-registration route is fixed (registration re-read before each
   start and every 30 s; a changed id stops it; same test as 2). The ambiguous-listing route (a
   registration name holding a newline and two spaces) is in `repository_at` from #341 and is
   pre-existing; ids are now held to `repo_[A-Za-z0-9]+`.
6. P2 stop racing spawn: fixed. Spawn happens under the group lock after the stop flag is read
   there; a stop either prevents the spawn or finds the group.
7. P2 retiring groups lost on project close: fixed. Stopped watches are kept in `retiring` until
   their group is reaped; quit ends them; Start refuses while one is still stopping.
8. P2 freshness CLI children outliving quit: not changed. `run_bounded` children are owned by the
   caller's thread for every Proofmesh CLI call (Reach, export) since #340; pre-existing.
9. P2 login-shell probe from the code map: fixed. Freshness reads use `find_without_probe`, whose
   PATH is now `binaries::search_dirs_without_probe()` (the login PATH only where the probe already
   answered). Start, a press, may probe as Reach does.
10. P2 `diff.external`: fixed in `repository_diff_programs` (Reach gains it too), and re-checked
    every 30 s while running. Test `diff_external_is_refused_like_a_driver`.
11. P2 freshness about another snapshot than the answer: the line now names this project's snapshot
    id and commit, so it can be told from the snapshot a Reach or code-map answer names.
12. P2 inconsistent status reads: fixed. Two different snapshot ids, or a missing `changed_count`,
    are no answer. Test extended in `status_reads_the_snapshots_commit_freshness_and_the_running_index`.
13. P2 watch indexes are not jobs: a snapshot that matches the tree is now said to be current
    before any older failure; the watch's own last line ("working tree changed; indexing") is drawn
    beside it. A watch-driven index is not shown as "indexing" in the line itself: stated.
14. P2 slow polls: fixed. The next read starts 30 s after the last one ends. Test
    `a_read_slower_than_the_interval_is_drawn_and_the_next_waits_for_it`.
15. P2 reader threads: an earlier run's reader no longer writes over a later run's line (run
    number); a reader that cannot be started stops the watch. Readers are still detached.
16. P2 memory budget: reworded as Proofmesh's default per adapter process, with the repository
    override and several processes per index said.
17. P3 phantom slot: fixed; a failed thread start ends the slot with the reason.
18. P3 untrusted strings: ids held to Proofmesh's grammar; the refusal is cleaned and capped.
