# Implementation Plan: Boundary hardening

**Branch**: `wave-0-land-what-exists` (the spec names `037-boundary-hardening`; the work is landing here) | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/037-boundary-hardening/spec.md`, the open-work list
(`docs/superpowers/plans/2026-11-14-open-work-issues.md`, rows H1 to H25), the policy plan with
revisions 2 and 3 (`docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md`), and
review rounds 1 and 2 (`docs/superpowers/plans/2026-11-14-r1-review-round1.md`, `-round2.md`), both
NO-GO.

## Summary

Nine stories, each a place where the gate or the project boundary does less than the product says.
The spec is half built. This plan records what is committed, what is built and waits on review
round 3, and what is open, and gives every open story a fix read from the code as it is on
2026-11-14.

Three states:

1. **Committed on this branch.** The classifier in its round 1 form (`f9dfd89`), the two ACP
   routes (`d9d6ec7`), the synchronized-output bound (`a0feb9a`), `write_private` (`1cc632c`). The
   two review rounds and the policy plan are on record in `7a006da`.
2. **Built in the working tree, uncommitted.** The round 2 answers in
   `crates/rules-engine/src/classify.rs`; the write paths in `crates/tervin-app/src/commands.rs`
   (US2.1 to US2.3 and the round 2 answers for `plan_save`, the plan read and the notebook
   directory); US3 in `ui/src` and `crates/block-engine/src/workflow.rs`; US9.5 in
   `ui/src/lib/store.ts`. A third set of fixes to `classify.rs` and `commands.rs` is being written
   by other agents while this plan is written, so neither file is read here as final and no line
   number in either is cited. Round 3 of the review is owed on both before either is committed.
3. **Open.** US1.2 (the three git rules in `policy.rs`, per revision 3), US4.2, US5.1 to US5.3,
   US6.1 to US6.3, US7.1, US7.3, US7.4, US8, US9.1, US9.2, US9.4, the rest of H24, and the five
   `writeToPane` callers that ignore its answer.

Technical approach for the open work: each fix is the smallest change at the place the defect
lives, with its test written first against the real thing (a real SQLite file, a real PTY, a real
socket, a real Git repository, real shells). Ten task groups touch a protected area and each is
preceded by a brief and a read-only Codex review (`codex exec --sandbox read-only - < brief.txt`),
which the implementing agent can run.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript (React 19) for `ui/src`; zsh,
bash, fish and PowerShell for the four hooks US8 edits.

**Primary Dependencies**: none new. `rusqlite`, `sha2`, `portable-pty`, `regex`, `shell_words`,
`libc` are all in the graph already.

**Storage**: two SQLite files. `block-engine`'s workspace database is at schema 2 and
`tervin-work`'s board database at schema 5. **No task in this plan takes a `SCHEMA_VERSION`.**
US9.1 deletes rows and US9.2 changes how a migration takes its lock; neither adds a column or a
table. US5.2 adds one small file outside the database (the ledger's anchored head).

**Testing**: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`,
`pnpm lint`, `pnpm typecheck`. Per story: real PTYs in `crates/terminal-core/tests`, a real Unix
socket in `daemon_client.rs` and `daemon_server.rs`, real shells in
`crates/shell-integration/tests/real_shells.rs`, real temporary Git repositories in `git-service`,
real SQLite files in `block-engine` and `tervin-work`. A test needing `git`, `zsh`, `fish`, `pwsh`
or `python3` returns early with the reason when the binary is absent.

**Target Platform**: macOS, the only exercised platform.

**Project Type**: desktop app (Tauri host, eleven Rust crates, React UI).

**Performance Goals**: none new. US7.1 and US9.4 are bounds, and each bound is a constant with its
reason written beside it.

**Constraints**: the honesty rule; no rule, grant or always-ask may match less after a change than
before it (the review's own standard, applied in both rounds); nothing here answers `allow` through
a hook; `Unsupported` and `Partial` keep their reasons; no daemon frame changes shape without a
`PROTOCOL_VERSION` step.

**Scale/Scope**: about 20 files across 8 crates and `ui/src`, 4 hook scripts, 4 documents. 109
tasks, 16 of them a record of committed work.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | The ledger's verification names the head it checked to and never says more than that (US5.2). A preview stops fetching, and the fetch that remains is listed (US6.1). `SECURITY.md` says a Block's exit status can be forged from the stream (US8.2). What could not be closed is written down in T108. |
| II Real-thing testing | Pass | Every test task names its claim and its real counterpart. Three limits are stated where they apply: `plan_save` has no test of its own because it needs Tauri `State`; the two notebook directory cases were seen passing only; nothing in the built half has been run in the real application (T107). |
| III Consent | Pass | US3 and T099 to T102 keep "a picker fills the pane" true for every caller. No new path sends anything. |
| IV Gate integrity | Pass with required reviews | Ten review gates, each a brief task followed by `[REVIEW]` tasks: round 3 (classifier, write paths, policy plan), US4.2, US5.1, US5.2, US5.3, US6.2 and US6.3, US8.1, US9.1, US9.2, and US9.4's cursor. See "Protected areas" below. |
| V Out-of-process | Pass | Unchanged. |
| VI Host neutrality | Pass | No crate below `tervin-app` learns about the UI. The classifier's force test is called by `policy.rs`, inside one crate. |
| VII One list | Pass | The git force test exists once, in the classifier, and the policy calls it. The temporary-file write exists twice today and T034 makes it one. |
| VIII Smallest change | Pass | No new crate, dependency or table. One new serialised `Pattern` variant, one optional argument on each of two commands, one field on one daemon message. |

## Protected areas, story by story

The five areas: (1) the rules engine's policy, approvals or audit; (2) the ledger's seal; (3) the
SQLite schema in `block-engine`, with the board's in `tervin-work` treated the same; (4) the IPC
command surface in `tervin-app`; (5) the shell-integration hooks. The spec's FR-007 adds the MCP
surface.

| Story | Area | Why | Gate |
|---|---|---|---|
| US1 classifier (round 2 and 3 answers, H24) | owner's review R1 | Not `policy.rs`, but the owner put the classifier diff to adversarial review and two rounds refused it | T027, T028 |
| US1.2 | 1, and what `rules_list` carries | A new serialised `Pattern::Git`; three default rules change | T027, T028 (the policy plan is the third subject of round 3) |
| US2 write paths | owner's review R1 | Same review; round 2 left two P1 open | T027, T028 |
| US3, US9.5, the five callers | none | UI and a workflow parser | none |
| US4.2 | 1 | Releases a held approval and writes an audit row | T042 |
| US5.1 | 1 | `Grant` and `find_grant` | T046 |
| US5.2 | 2 | What verification may say about the chain's head | T050 |
| US5.3 | 4 | `git_apply_hunks` takes a new argument shape | T054 |
| US6.1 | none | The command keeps its shape; the preview's `fetched` value changes | none |
| US6.2, US6.3 | spec FR-007 | The MCP surface | T061 |
| US7.1, US7.4 | none | `terminal-core` only | none |
| US7.3 | none of the five | The daemon protocol gains a field and a version step; not a Tauri command | none; the version step has its own test |
| US8.1 | 5 | Four hooks | T074 |
| US8.2 | none | `SECURITY.md` | none |
| US9.1 | 1 and 3 | Deletes `blocks` and `audit` rows | T079 |
| US9.2 | 3 | Both migrations | T084 |
| US9.4 cap and selectors | none | UI only | none |
| US9.4 load older | 4 | `thread_events` has no cursor today | T089 |

## Spec claims checked against the tree

Read on 2026-11-14 at `b7f5fe6` plus the working tree. `classify.rs` and `commands.rs` are cited by
symbol only.

Confirmed as the spec says:

- `policy.rs`: the three git rules are regexes over the raw line in `default_rules()` (`:834-854`);
  `Pattern::Program` compares `s.program` exactly (`:93-96`); `Grant` holds `key` and `scope` only
  (`:447-452`); `find_grant` returns any `Workspace` grant whose key matches, with no directory and
  no actor (`:745-761`); `ActionContext` already carries `cwd`, `host`, `actor` and `ground`
  (`:184-199`).
- `resolve_request` in `commands.rs`: the `ReEvaluate` arm returns `("re_evaluate", command)` and
  calls neither `state.holds.release` nor `append_audit`; `RulesEngine::resolve` has already removed
  the request from `pending` (`policy.rs:651-661`), so the hold has nothing left to answer it.
- `block-engine/src/run.rs`: `verify(rows)` walks from `GENESIS` and checks `seq`, `prev_hash` and
  each seal (`:646-708`); a ledger cut at its tail is a shorter intact chain.
- `git_apply_hunks` takes `hunks: Vec<usize>`, re-reads the diff with `diff_file`, and applies
  `patch_for_hunks(&hunks)` (`git-service/src/model.rs:197`). The one caller sends `[index]`
  (`ui/src/surfaces/review/useChanges.ts:308`).
- `preview_launch` calls `git.fetch_if_remote(root)` (`tervin-app/src/work.rs:3545`), which runs
  `git fetch --all` (`git-service/src/lib.rs:655-664`). `OUTBOUND_CONSTRUCTS` in
  `crates/tervin-app/tests/nothing_leaves_this_machine.rs` (`:78`) names HTTP and socket
  constructs and no git verb.
- `mcp_server.rs`: `enabled(&store)` is read once in `run_subcommand` before `serve`; `serve` reads
  with `input.lines()`, unbounded; `ctl.rs` bounds its read at `MAX_LINE_BYTES` (`:127`, `:538-543`).
- `daemon/server.rs`: `Message::Input` calls `self.registry.write` on the connection's own thread
  (`:436`); `PtySession::write` takes the writer lock and calls `write_all` then `flush`
  (`pty.rs:984-999`).
- `daemon/client.rs`: `await_answer` takes the first control message in the queue as the answer to
  whatever is waiting (`:596-621`); `answer` queues any control that arrives while `waiting` is set
  (`:753-762`).
- The four hooks emit `$PWD` raw in OSC 7: `assets/tervin.zsh:24`, `assets/tervin.bash:30`,
  `assets/tervin.fish:23`, `assets/tervin.ps1:33`. `signals::parse_osc7` already percent-decodes
  the path (`signals.rs:235-250`), so an encoded path needs no parser change.
- `block-engine/src/store.rs`: retention prunes events and scrollback (`prune_events`,
  `prune_scrollback`) and nothing deletes a `blocks` row, its `blocks_fts` row or its spill file;
  `migrate` runs its batch and `reindex_annotations` outside the transaction (`:251-600`,
  `:627-633`). `tervin-work/src/store.rs`: `migrate` reads the stamp, then opens a deferred
  `conn.transaction()` (`:668-711`).
- `ui/src/lib/store.ts`: `appendThreadEvent` appends without a cap (`:7229-7275`);
  `TerminalSurface.tsx:57` subscribes with a bare `useWorkspace()`.
- The five callers that ignore `writeToPane`'s answer: `CompletionMenu.tsx:150`,
  `FileExplorer.tsx:1056`, `DirectoryJump.tsx:102`, the drop-path write in `TerminalPane.tsx`
  (`:3198`), the palette's empty-state query in `CommandPalette.tsx:1250`.

Found false, drifted or incomplete (each is handled in tasks.md):

1. **The spec's "State on 2026-11-14" says everything built is uncommitted. Four commits have
   landed since** (`f9dfd89`, `d9d6ec7`, `a0feb9a`, `1cc632c`). US2, US3, US9.5 and the round 2
   answers are still uncommitted.
2. **"Not reviewed. The Codex call was declined twice" is out of date.** Rounds 1 and 2 ran and are
   on record; both were NO-GO on the classifier diff, the policy plan and the write-path diff.
   Round 3 is owed.
3. **The hooks are under `crates/shell-integration/assets/`,** which the spec's bare file names do
   not say. There is a fifth hook, `assets/tervin.nu`, which emits no OSC 7 of its own: nushell
   writes it (`shell_integration.osc7 = true`), so its encoding is nushell's and US8.1 cannot change
   it. T076 says so in the hook's own comment and in `SECURITY.md`.
4. **US7.4 cites `registry.rs:52-80`, which is `reap`, and `reap` does not block:** `is_alive` reads
   an atomic. The stall read from the code is elsewhere. The pump thread holds the child's mutex
   across `wait()` (`pty.rs`, the `child_for_exit.lock().wait()` call); `PtySession::kill` and
   `Drop` take the same mutex; and `PtyRegistry::close` holds the `sessions` write lock across
   `session.kill()` because the guard is a temporary in the `if let` scrutinee. A child that
   outlives its PTY therefore stalls `close`, and with it every reader and writer of the registry.
   Read, not reproduced; T069 reproduces it first.
   **T069 did not reproduce it on macOS (2026-11-15), and the code is unchanged.** The reading
   of the locks is right; the state that needs them is not reachable. The child the pump waits
   on is the session leader, and a session holds its controlling terminal open through the
   session itself: a child that closes all three descriptors and keeps running leaves the
   master reading nothing, not end-of-file, so the pump is still in its read loop. A leader
   cannot give the terminal up either: `TIOCNOTTY` on `/dev/tty` answers `EINVAL` to a session
   leader and succeeds for a process that is not one. The pump therefore never waits on a live
   child here. `a_child_that_closes_its_descriptors_still_holds_its_terminal_open` in
   `pty_roundtrip.rs` pins that premise and says what to change if it ever fails. On Linux the
   premise is false and the stall is likely real; Linux is not claimed.
5. **US3's test names in the spec are not the ones in the tree.** The tree has
   `inserting_a_two_line_block_command_writes_nothing_and_says_why`,
   `inserting_a_one_line_block_command_writes_exactly_its_bytes`,
   `a_step_hiding_a_carriage_return_is_refused_before_anything_is_written`,
   `a_step_carrying_an_escape_cannot_end_its_own_paste_framing` and
   `a_step_edited_to_carry_a_carriage_return_is_not_submitted`. tasks.md cites the real names.
6. **US4.2 is narrower than it reads.** A request marked `once_only` already refuses edit-and-run
   (`once_only_refusal`, `policy.rs:789-806`), and nothing is released because nothing was decided.
   The leak is every other held request.
7. **US9.4's "older ones load on demand" needs an IPC change the spec does not name.**
   `thread_events(thread_id, limit)` has no cursor. The cap and the selectors need no review; the
   cursor does (T089).
8. **US5.3 reshapes a Tauri command**, which FR-007 covers only by naming US5 as a whole.
9. **US7.3's fix changes a daemon message**, so `PROTOCOL_VERSION` (3 today,
   `daemon/protocol.rs`) takes a step. Spec 039 also takes one for a new `ShellSignal` variant.
   Whichever lands second takes the next number and its own refusal test.
10. **Revision 3 of the policy plan may fail its own rule, and this plan could not check it.** The
    rule is "no mark may match less than the regex it replaces". The regexes read the raw line, so
    today they also ask about a git command the classifier does not lift into a segment of its own:
    `ssh host 'git push --force'`, `xargs git clean -fd`, `watch git reset --hard`. Whether
    `expand_line` lifts those is a fact about `classify.rs`, which is being rewritten. T036 puts
    those rows in the table test, and T027 puts the question to round 3. **Default if a row fails:
    the three regex rules stay and the three `Git` rules are added after them.** That matches a
    superset of both by construction, and Settings lists six rows that each say what they match.
11. **Today's "Git clean" regex does not match a lone capital `-X`** (`-[a-zA-Z]*[fdx]`). Revision
    3's `Clean` mark does. That is more, not less, and T036 pins it.
12. **SC-003** ("`grep` finds one test of `/[\r\n]/` on the path into `writeToPane`") was not
    checked here; T101 checks it after the five callers are done.

## Open questions

Each has the default this plan builds on. The four marked owner are `[BLOCKED: owner]` tasks in
tasks.md and block nothing else.

- **Q1 (owner)** `git commit -c core.editor=vim` rated High before the classifier change and Low
  after. Both review rounds call any lowering a P1 and will not close it as a recorded exception.
  Default: it asks again, as it did before, so round 3 can close the finding without a waiver.
- **Q2 (owner)** Where the ledger's head is anchored (US5.2). Default: a 0600 file beside the
  workspace database, written with `tervin_core::paths::write_private`. The Keychain is the
  alternative. Either way the module's own caveat stands: anyone who can write the database as
  this user can write the anchor.
- **Q3 (owner)** Whether `audit` ages on the history retention setting or on one of its own
  (US9.1). Default: the same setting, `history.retention_days`.
- **Q4 (owner)** What "this workspace" means for a grant's directory (US5.1). Default: the project
  root from `ActionContext.ground` when the ground names one, the `cwd` otherwise, plus `host` and
  `actor`.
- **Q5 (review)** Finding 10 above: replace the three regex rules or keep them beside the new ones.
- **Q6 (review)** US5.2 when the ledger is ahead of its anchor (a crash between the append and the
  anchor write). Default: not a break; verification says the anchor is at `n` and the ledger at
  `m > n`, and the next append rewrites the anchor.
- **Q7** H25: whether `awk -f file`, `find -exec {} \;` and any `case` statement ask too often in
  ordinary work. Not answerable before the classifier is used; T109 records it as a follow-up.

## Project Structure

### Documentation (this feature)

```text
specs/037-boundary-hardening/
├── spec.md
├── plan.md      # This file
└── tasks.md

docs/superpowers/plans/
├── 2026-11-14-037-policy-follows-the-classifier.md   # the policy plan, revisions 2 and 3
├── 2026-11-14-r1-review-round1.md, -round2.md        # on record
├── 2026-11-14-r1-review-brief-round3.txt             # T027 writes it
└── 2026-11-14-037-review-<story>.txt and .md         # one brief and one record per review gate
```

### Source Code (repository root)

```text
crates/rules-engine/src/classify.rs     # US1: round 2 and 3 answers, H24 (in flux, other agents)
crates/rules-engine/src/policy.rs       # US1.2: Pattern::Git, GitMark; US5.1: Grant, find_grant
crates/rules-engine/tests/program_rules.rs
crates/tervin-app/src/commands.rs       # US2 (in flux); US4.2 resolve_request; US5.3 git_apply_hunks;
                                        # US9.4 thread_events
crates/tervin-app/src/state.rs          # US4.2: the other ResolveResult match; US9.1: retention call
crates/tervin-app/src/work.rs           # US6.1: preview_launch; FR-002: replace_file
crates/tervin-app/src/mcp_server.rs     # US6.2, US6.3
crates/tervin-app/src/tasks.rs          # US9.1: prune_history
crates/tervin-app/tests/nothing_leaves_this_machine.rs   # US6.1
crates/block-engine/src/run.rs          # US5.2: verify, Verification
crates/block-engine/src/store.rs        # US5.2: verify_ledger; US9.1: prune; US9.2: migrate
crates/tervin-work/src/store.rs         # US9.2: migrate
crates/git-service/src/model.rs         # US5.3: selection by header and content
crates/terminal-core/src/pty.rs         # US7.1: a writer per pane; US7.4: the child mutex
crates/terminal-core/src/registry.rs    # US7.4: close
crates/terminal-core/src/daemon/{protocol,client,server}.rs   # US7.3
crates/shell-integration/assets/tervin.{zsh,bash,fish,ps1}    # US8.1
ui/src/components/{CompletionMenu,FileExplorer,DirectoryJump,TerminalPane,CommandPalette}.tsx
ui/src/surfaces/review/useChanges.ts    # US5.3
ui/src/surfaces/settings/rules.tsx      # US1.2: the sentence for a Git rule
ui/src/surfaces/terminal/TerminalSurface.tsx, ui/src/lib/store.ts, ui/src/lib/api.ts   # US9.4
SECURITY.md, docs/AGENTS.md, docs/ARCHITECTURE.md   # SC-004, in the commit that changes the code
```

**Structure Decision**: no new crate and no new module. Every fix is in the file the defect is in,
so `docs.cratemap.test.ts` has nothing new to bind.

## Complexity Tracking

| Addition | Why it is needed | Simpler alternative rejected because |
|---|---|---|
| `Pattern::Git { subcommand, mark }`, serialised | A default rule must say in Settings what it matches (round 1, P2) | A private matcher behind a displayed regex was option (b), withdrawn in revision 2 |
| A file holding the ledger's head | A chain cut at its tail is a shorter intact chain; only something outside the chain can say where it ended | Storing the head in the same SQLite file is deleted by the same statement that deletes the rows |
| A writer thread per pane | `write_all` to a PTY whose program is not reading blocks the caller, and the caller is the daemon connection's only thread | A non-blocking master changes the read side too, which the OSC scanner and the sync hold are written against |
