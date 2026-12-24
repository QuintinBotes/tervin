# Spec 002 routing: review round 1 (2026-12-18)

One independent read-only Codex review (gpt-6.3-astra, reasoning high) of the built diff at 1c5712d2 against origin/v3-p4-models. The verdict as written, then what was done.

### Review verdict

**NO-GO.** The submit-time consent check still has a race, the consent screen can conceal matching keywords, and the board migration collides with an existing schema version on the target branch.

I reviewed `feat-routing-002` at `1c5712d2` against `origin/v3-p4-models` at `bd4ad33e`, including the spec, plan, tasks and previous review findings. I used the merge base `9f51ac1d` to distinguish the four routing commits from unrelated changes that landed on the target branch.

No files changed.

#### P1 findings

#### 1. Consent can be withdrawn during the final directory read

**Introduced by this diff. Previous IPC round 3 finding remains open.**

[work.rs:7683–7695](crates/tervin-app/src/work.rs#L7683) · [commands.rs:13149–13160](crates/tervin-app/src/commands.rs#L13149)

Reversing the two reads closes the earlier review's specific file-replacement example, but leaves the opposite interleaving open.

Concrete reproduction with a consented `docs → codex` rule and a Task titled `Update docs`:

1. Preview selects Codex under digest D.
2. Submit reads `Consent::Given` for D.
3. Another window withdraws consent while `discover(root)` is walking the directory.
4. Discovery returns D, since no file changed.
5. Both local comparisons pass. Codex starts with consent withdrawn.

There is a second significant interval between `start(config)` and the actual runtime launch. The production callback establishes the hold, registers placement, acquires the checkpoint lock and takes a Git checkpoint before calling `runtime.launch` at [work.rs:8402](crates/tervin-app/src/work.rs#L8402). A withdrawal or file replacement during that work also passes.

**Required fix:** Establish a launch authorization point coordinated with consent changes. Move potentially slow preparation before it, validate the retained digest and consent there, and serialize withdrawal against authorization. Another reversal of the two reads will leave a race. Document the precise filesystem snapshot guarantee achievable for external edits.

The existing test at [task_launch.rs:4964](crates/tervin-app/tests/task_launch.rs#L4964) changes the file before entering `attempt_launch`. It cannot detect either interleaving.

#### 2. A repository can conceal which keywords the person is enabling

**Introduced by this diff.**

[WorkspaceDirectory.tsx:206–208](ui/src/components/WorkspaceDirectory.tsx#L206) · [WorkspaceDirectory.tsx:324–336](ui/src/components/WorkspaceDirectory.tsx#L324)

Consider this repository file:

```toml
[[rule]]
id = "documentation"
agent = "codex"
keywords = [
  "documentation",
  "readme",
  "documentation reference material and examples",
  "production",
  "credentials"
]
```

`RoutingRow` joins all keywords into a `SUB` span with `overflow-hidden text-ellipsis whitespace-nowrap`. The consent dialog has a fixed maximum width. Later keywords disappear behind the ellipsis, with no expansion or full-text review control.

The person can enable what appears to be a documentation rule and subsequently have `Rotate production credentials` routed by it.

There is also a bidirectional-text problem here. `JSON.stringify` preserves Unicode formatting characters. A keyword written as `"\u202Escod\u202C"` can display as `docs`, while the router tokenizes it as `scod`.

The digest correctly covers the file. The consent interface fails to communicate what that digest empowers.

**Required fix:** Display every match condition in full, distinguish categories from keywords, and render formatting controls visibly using the existing literal-review machinery. Add a constrained-width test and a bidirectional keyword case.

#### 3. Schema 14 already belongs to remote Task runs on the target branch

**Introduced by the integration of this diff. The collision arose after the branches diverged.**

[store.rs:59](crates/tervin-work/src/store.rs#L59) · [store.rs:254](crates/tervin-work/src/store.rs#L254) · [store.rs:1010–1023](crates/tervin-work/src/store.rs#L1010)

I inspected both committed `v14.sqlite3` fixtures in memory.

| Fixture | Stamp | `routes` | `tasks.host_alias` |
|---|---:|---|---|
| `origin/v3-p4-models` | 14 | Absent | Present |
| `feat-routing-002` | 14 | Present | Absent |

Concrete reproduction:

1. Open a board created by the target branch's current build.
2. Open that same board with this branch.
3. `Store::migrate` returns immediately because the stamp is already 14.
4. `tervin route history` fails with `no such table: routes`. Window recording fails and logs a warning.

The reverse direction leaves the target build without the remote Task columns.

This is the same class of failure identified in board-schema round 1, Q3, and explicitly documented in `store.rs`'s schema-version invariant.

**Required fix:** Preserve the target's step 14 and introduce a higher corrective step that establishes both shapes, including for a board previously stamped 14 by this routing branch. Keep both historical fixtures and test upgrading each.

Simply renumbering `routes_step` to 15 would leave routing-only v14 boards without the preceding remote-run columns.

#### 4. An adjacent host sentence still accepts arbitrary profile-name prose

**Pre-existing. Newly routed profiles can reach it.**

[work.rs:6910–6913](crates/tervin-app/src/work.rs#L6910) · [coordinator.rs:189–234](crates/tervin-work/src/coordinator.rs#L189)

Configure a profile with:

```toml
name = "Codex is better than Claude. Codex"
```

Launch a Task without a Role using that profile. The new route sentence correctly quotes the name. The existing coordination sentence immediately beneath it still reads:

> Single agent: Codex is better than Claude. Codex with no Role; a person gives the verdict.

The comparison appears in host-authored prose.

The earlier fix to `routing::quoted` works for `RouteDecision.sentence`. The modal remains capable of making the prohibited claim through `pattern.sentence`.

**Required fix:** Apply equivalent delimiting and formatting-control handling to profile names in the coordinator's sentence.

#### P2 findings

#### 5. A failed route insert prints over the running agent

**Introduced by this diff.**

[route_cli.rs:284–305](crates/tervin-app/src/route_cli.rs#L284) · [route_cli.rs:358–363](crates/tervin-app/src/route_cli.rs#L358)

Concrete reproduction:

1. Hold a board write transaction on another connection for longer than the five-second busy timeout.
2. Run `tervin route run "Fix the failing tests"` with an interactive agent.
3. `open_current` succeeds because the committed schema is readable.
4. The child starts and draws its interface.
5. `record_route` times out and `record()` calls `eprintln!` on the same terminal.

The comment before `record()` claims the failure is reported before the agent owns the terminal. The spawn has already transferred inherited stdio.

**Required fix:** Retain post-spawn recording errors and report them after `wait` returns. Preserve the child's exit status.

#### 6. A configuration reload can produce a decision from two different profile configurations

**Introduced by this diff.**

[work.rs:7897–7929](crates/tervin-app/src/work.rs#L7897) · [config_watch.rs:239–253](crates/tervin-app/src/config_watch.rs#L239)

`prepare_launch` clones profiles under one read lock, then acquires a second lock later for the routing rules and default.

Concrete input:

- Configuration A contains `claude-home`, then `codex-old`, with Claude as default and no matching rule.
- Configuration B replaces `codex-old` with `codex-new` and adds a `docs → codex` rule.
- Reload B between the two reads while preparing `Update docs`.

The decision picks `codex-old`. Configuration A would have picked Claude. Configuration B would have picked `codex-new`.

The modal retains the profile it displays, but that decision never existed in either configuration. An authorized `ctl launch-task` takes this mixed decision straight into launch.

**Required fix:** Clone the complete `ProfileConfig` once and derive profiles, rules and default from that snapshot. Release the lock before directory discovery.

#### 7. Duplicate React keys can leave another Thread's overlap warning visible

**Introduced by this diff.**

[ThreadPanel.tsx:1016–1021](ui/src/components/ThreadPanel.tsx#L1016)

`OverlapLine` and `RouteLine` are siblings with the same `key={thread.id}` whenever the Thread is isolated.

Concrete reproduction:

1. Open isolated Thread A with an overlap warning and a recorded route.
2. Switch the mounted panel to isolated Thread B with no overlap.
3. React reconciles the two children sharing A's key.

I reproduced this with the repository's installed React and jsdom using the same sibling structure. React reported duplicate keys, and A's overlap element remained in the DOM beside B's route.

**Required fix:** Use distinct keys such as `overlap:${thread.id}` and `route:${thread.id}`. Add a Thread-switch regression test with both components mounted.

#### 8. Profile-specific binary discovery can contradict the new IPC decision

**Introduced in the preview reply. The shell's underlying lookup discrepancy is pre-existing.**

[work.rs:6791–6799](crates/tervin-app/src/work.rs#L6791) · [routing.rs:220–224](crates/agent-runtime/src/routing.rs#L220) · [route_cli.rs:38–47](crates/tervin-app/src/route_cli.rs#L38)

Configure a Codex profile with `binary = "codex"` and a profile-specific `PATH` that contains no Codex. Have Codex installed on Tervin's inherited PATH.

The window correctly uses `locate_for` and `note_for`, explaining that the profile's PATH lacks Codex. The newly returned `route.unavailable` instead calls `Located::note`, claiming Codex is absent from both Tervin's and the login shell's PATHs.

The shell's existing `candidates()` also disregards the profile's PATH when resolving the absolute executable. It can start the ambient installation despite the profile pin.

**Required fix:** Carry the environment-aware availability explanation into the decision and use equivalent profile-aware resolution in the shell, preserving preview's no-probe requirement.

#### 9. `history --clear` can report a false count

**Introduced by this diff.**

[route_cli.rs:426–435](crates/tervin-app/src/route_cli.rs#L426)

A board with recorded routes and one unreadable timestamp or rating causes `store.routes()` to fail during deserialization. `unwrap_or(0)` converts that failure into:

> this deletes all 0 recorded routes.

Following the suggested `--clear --yes` command then deletes every row, including those the confirmation failed to count.

**Required fix:** Obtain the count using `SELECT COUNT(*)` and propagate any read failure. Never substitute zero for an unknown count in a destructive confirmation.

#### P3 findings

- **Introduced — History formatting.** [route_cli.rs:482–514](crates/tervin-app/src/route_cli.rs#L482) interpolates directory and profile metadata directly into terminal output. A working directory containing a tab or newline breaks the advertised tab-separated record format. Escape control characters in displayed metadata.
- **Introduced — Recording timestamps.** [route_cli.rs:333–351](crates/tervin-app/src/route_cli.rs#L333) performs another Git root lookup after spawning and only then captures `started_at`. A fast child can already have exited by that point. Capture the timestamp at spawn and retain the root discovered during the decision.

### Checks that hold

| Surface | Assessment |
|---|---|
| Repository parser | Unknown keys, duplicate rule IDs and non-plain IDs are rejected. The shared validator removes the earlier 64-byte limitation. |
| Runtime selection | Rules compare runtime IDs only. They cannot directly supply a profile, binary, environment or permission mode. |
| Shadowed profiles | Candidates, picker rows and retained profile lookup consistently use the first profile per ID. |
| Route sentence | Profile-name quoting, directional-control replacement, plain rule IDs and tokenized keywords address the earlier route-sentence findings. |
| Modal and `Launches::take` | The original draft remains unchanged except for `preview_id`. The modal submits that draft, and the retained prepared profile is launched without routing again. |
| Control socket | `ctl launch-task` continues through the existing authorization gate and shared preparation path. Its changed default selection is intentional, subject to finding 6. |
| `open_current` | No create flag, migration or journal-mode change. The earlier rollback-journal finding is closed, subject to the schema collision above. |
| Rating and deletion | Primary-key selection, the unique non-null Thread index and transactional updates isolate the affected row. Finishing does not recreate a deleted record or overwrite its rating. |
| Route privacy | Neither writer stores the Task title, body, prompt, matched keyword or sentence in `routes`. The existing launch Ledger still contains its prompt independently. |
| Spawn and finish | Failed spawn leaves no row. Successful spawn precedes insertion. Successful wait records the exit code or signal, and a failed finish preserves the child's exit status. |
| Window termination | Leaving exit fields null implements the reviewed N2 narrowing. |

I also replayed the route DDL against the v13 fixture in memory, checked foreign-key integrity, and exercised the rating-by-ID, rating-by-Thread and deletion SQL against two rows. Each operation affected only its intended row.

**Verification limits:** I performed a read-only source review, in-memory SQLite checks and an isolated React reconciliation reproduction. I did not run Cargo or Vitest suites because they can write build and test artifacts. The concurrency findings are established by the code's possible execution order, without a live multi-window reproduction.

The consent race and schema collision independently block approval.

**NO-GO.**
## What was done

1. P1, consent withdrawn during the final read: consent is now read on both sides of the directory read, at submit and again inside the start just before `runtime.launch` (`routing_still_consented`), so a withdrawal while `discover` walks or while the launch prepares is refused; test `a_launch_whose_routing_consent_was_withdrawn_after_the_preview_starts_nothing` (a regression guard: the interleaving itself has no deterministic test). The test's second half withdraws consent from inside the start and is refused. **Standing:** a withdrawal inside `runtime.launch` itself is not serialized against the check; closing it needs a lock shared by consent withdrawal and launch authorization. A route there still only picks one of the person's own profiles, which the preview showed.
2. P1, keywords concealed on the consent screen: every keyword and category is drawn whole, each in its own literal span that names invisible and bidirectional characters; keywords and categories are labelled apart. Test `a_routing_rule_shows_every_keyword_whole_and_names_an_invisible_character`.
3. P1, schema 14 collision: merged origin/v3-p4-models; spec 045 keeps step 14 and `routes_step` is step 15, with a `v15.sqlite3` fixture made from the target's v14. A board an earlier build of this branch stamped 14 (routes, no host columns) gets the host columns at 15: `routes_step` runs `remote_run_step`, which adds nothing already present. Test `a_board_the_routing_branch_stamped_14_gains_the_host_columns`.
4. P1, pre-existing: the coordinator sentence's profile name. Not fixed here; reported.
5. P2: a shell route's insert error is held and said after the agent exits. Test `a_route_that_cannot_be_written_is_said_after_the_agent_and_not_over_it`.
6. P2: `prepare_launch` clones `ProfileConfig` once and takes profiles, rules and default from it. No test (a reload race).
7. P2: keys `overlap:<id>` and `route:<id>`. Test `an_isolated_routed_thread_draws_its_overlap_and_route_lines_without_a_key_clash`.
8. P2: the preview's `route.unavailable` is said with the profile's own environment, as the picker says it. Test `an_unavailable_routed_profile_is_named_on_the_path_its_own_environment_sets`. The shell's PATH lookup is pre-existing and unchanged.
9. P2: `history --clear` without `--yes` fails on a read error rather than saying zero.
P3: history and show print control characters escaped (test `a_directory_with_a_tab_or_newline_in_its_name_stays_one_history_line_of_eight_fields`); `started_at` is taken at spawn. The repository root is still looked up after spawn.
