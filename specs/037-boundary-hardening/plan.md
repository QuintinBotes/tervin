# Implementation Plan: Boundary hardening

**Branch**: `wave-3-boundary-hardening`, cut from `origin/v3-p4-models` at `e5e12e4`, which holds
all of `wave-0-land-what-exists` (where Phases 1 and 2 landed) | **Date**: 2026-11-14; converged with
the code on 2026-11-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/037-boundary-hardening/spec.md`, the open-work list
(`docs/superpowers/plans/2026-11-14-open-work-issues.md`, rows H1 to H26), the policy plan with
revisions 2 to 4 (`docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md`), and
review rounds 1 to 7 (`docs/superpowers/plans/2026-11-14-r1-review-round1.md` to
`2026-11-16-r1-review-round7.md`).

## State on 2026-11-16

Read from the code at `e5e12e4` and the review records on it. This supersedes the three states in
the Summary below, which is kept as it was written on 2026-11-14.

- **Landed and reviewed: the write paths (US2.1 to US2.3).** `5a8bd6d`, then `68068cf` (after
  round 3), `69fda44` (after round 4), `9c879ad`, `0ab7bcd`, `d457fde` (after round 5), `1083733`,
  `622e135` (after round 6). Round 7 said GO (`d6a043a`). The policy plan's revision 4 (keep the
  three regex rules, add three `Git` rules after them) was GO in round 4 (`f21a0c2`).
- **Landed on the owner's decision: the classifier (US1.1, US1.3, US1.2's classifier half, H24).**
  `f9dfd89`, `e9fb098` (round 2's answers), `cf0388c` (round 3's), `446ac4b` (round 4's), and
  `0371a93`, `92347be`, `a00f3bf`, `c54c531`, `6ddcf36`, `6c64f50` (after round 5). Rounds 3 to 6
  said NO-GO; rounds 5 and 6 found no line rated lower than at `c1a352a` and no allow rule that
  covers more. On 2026-11-16 the owner merged it on that evidence and moved the classifier's
  completeness for git to spec 054, which makes git an allowlist
  (`docs/superpowers/plans/2026-11-16-r1-review-round7.md`, its header).
- **Landed with no protected area under this plan's table.** US3 (`5a8bd6d`; the five callers that
  discarded the answer, `baa2418`; every control character refused, `359965c`), US4.1 (`d9d6ec7`),
  US6.1 (`b76503c`), US7.1 (`20e96e6`), US7.2 (`a0feb9a`), US7.3 (`98a3d27`, daemon protocol 5),
  US7.4 (`8d1fb38`: not reproducible on macOS, no code), US9.3 (`1cc632c`), US9.5 (`5a8bd6d`). The
  coordinating session counts `writeToPane`'s callers as a protected surface; `baa2418` and
  `359965c` changed them with no review on record, and part 6 below asks for one.
- **Built on this branch on 2026-11-16, no protected surface.** T040 (`a0fc735`, a test only),
  T071 (`e3fb4a1`, `SECURITY.md`), T088 (`6af8118`, `411e07a`, `7438b39`, `TerminalSurface`'s selectors).
- **Waiting on spec 054.** US1.2's policy half (T036 to T039, T041) and the specification's
  table test (T099). Spec 054 replaces the classifier's git reading that the `Git` rules would
  call (revision 3, "the classifier's own force, hard and clean tests ... called, not copied"),
  and is in design review.
- **Waiting on a review.** Every other open task that changes a protected surface, grouped into
  seven briefs in "The open protected work, grouped for review" below.
- **Waiting on the owner.** T047 (Q4), T051 (Q2), T077 (Q3), and the `CLAUDE.md` half of T026,
  which an agent's instruction cannot authorise.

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
| IV Gate integrity | Pass with required reviews | Round 3 and its successors to round 7 are on record. The open protected work is grouped into seven briefs on 2026-11-16, each a design and correctness review before code: edit-and-run (US4.2), approvals (US5.1 to US5.3), mcp-server (US6.2, US6.3), shell-hooks (US8.1), stores (US9.1, US9.2, US9.4), pane-writes (T101, and the two landed caller commits), file-writes (T034). See "The open protected work, grouped for review". |
| V Out-of-process | Pass | Unchanged. |
| VI Host neutrality | Pass | No crate below `tervin-app` learns about the UI. The classifier's force test is called by `policy.rs`, inside one crate. |
| VII One list | Pass | The git force test exists once, in the classifier, and the policy calls it. The temporary-file write exists twice today and T034 makes it one. |
| VIII Smallest change | Pass | No new crate, dependency or table. One new serialised `Pattern` variant, one optional argument on each of two commands, one field on one daemon message. |

## Protected areas, story by story

The five areas: (1) the rules engine's policy, approvals or audit; (2) the ledger's seal; (3) the
SQLite schema in `block-engine`, with the board's in `tervin-work` treated the same; (4) the IPC
command surface in `tervin-app`; (5) the shell-integration hooks. The spec's FR-007 adds the MCP
surface.

The coordinating session added a sixth on 2026-11-16: the callers of `writeToPane`, under the
consent rule CLAUDE.md names. The last column says where each story stands on 2026-11-16; a brief
is `docs/superpowers/plans/2026-11-16-037-review-brief-<name>.txt`.

| Story | Area | Why | Gate | 2026-11-16 |
|---|---|---|---|---|
| US1 classifier (round 2 and 3 answers, H24) | owner's review R1 | Not `policy.rs`, but the owner put the classifier diff to adversarial review and two rounds refused it | T027, T028 | Landed; rounds 3 to 6 NO-GO; merged on the owner's decision (round 7 record); completeness moves to spec 054 |
| US1.2 | 1, and what `rules_list` carries | A new serialised `Pattern::Git`; three default rules change | T027, T028 (the policy plan is the third subject of round 3) | Revision 4 GO in round 4; blocked on spec 054 |
| US2 write paths | owner's review R1 | Same review; round 2 left two P1 open | T027, T028 | Landed; GO in round 7 |
| US2 / FR-002, the spec save | owner's review R1 | The fourth save, by path today | none, until found on 2026-11-16 | brief `file-writes` (T034) |
| US3, US9.5, the five callers | none | UI and a workflow parser | none | Landed; the callers are under brief `pane-writes` after the fact, with T101 |
| US4.2 | 1 | Releases a held approval and writes an audit row | T042 | brief `edit-and-run` |
| US5.1 | 1 | `Grant` and `find_grant` | T046 | brief `approvals`, part A |
| US5.2 | 2 | What verification may say about the chain's head | T050 | brief `approvals`, part B |
| US5.3 | 4 | `git_apply_hunks` takes a new argument shape | T054 | brief `approvals`, part C |
| US6.1 | none | The command keeps its shape; the preview's `fetched` value changes | none | Landed (`b76503c`) |
| US6.2, US6.3 | spec FR-007 | The MCP surface | T061 | brief `mcp-server` |
| US7.1, US7.4 | none | `terminal-core` only | none | Landed (`20e96e6`, `8d1fb38`) |
| US7.3 | none of the five | The daemon protocol gains a field and a version step; not a Tauri command | none; the version step has its own test | Landed (`98a3d27`) |
| US8.1 | 5 | Four hooks | T074 | brief `shell-hooks` |
| US8.2 | none | `SECURITY.md` | none | Landed (`e3fb4a1`) |
| US9.1 | 1 and 3 | Deletes `blocks` and `audit` rows | T079 | brief `stores`, part A |
| US9.2 | 3 | Both migrations | T084 | brief `stores`, part B |
| US9.4 selectors | none | UI only | none | Landed (`6af8118`) |
| US9.4 cap | none | UI only, but it is half of one design with the cursor, and 45 readers derive state from the list it shortens | none | brief `stores`, part C, with the cursor |
| US9.4 load older | 4 | `thread_events` has no cursor today | T089 | brief `stores`, part C |

## Spec claims checked against the tree

Read on 2026-11-14 at `b7f5fe6` plus the working tree. Re-read by symbol on 2026-11-16 at `e5e12e4`
(T035), and every line cited in this section is now `e5e12e4`'s. `classify.rs` and `commands.rs`
are no longer being edited by other agents, so their lines are cited too.

Confirmed as the spec says, at its current lines:

- `policy.rs`: the three git rules are regexes over the raw line in `default_rules()`
  (`:865-900`: "Force push" `:880-886`, "Hard reset" `:887-893`, "Git clean" `:894-900`);
  `Pattern::Program` compares `s.program` exactly (`:93-96`); `Grant` holds `key` and `scope` only
  (`:460-466`), in memory; `find_grant` returns any `Workspace` grant whose key matches, with no
  directory and no actor (`:791-807`); `ActionContext` already carries `cwd`, `host`, `actor` and
  `ground` (`:196-221`).
- `resolve_request` in `commands.rs` (`:2953`): the `ReEvaluate` arm (`:3029-3031`) returns
  `("re_evaluate", command)` and calls neither `state.holds.release` nor `append_audit`;
  `RulesEngine::resolve` has already removed the request from `pending` (`policy.rs:694-707`), so
  the hold has nothing left to answer it.
- `block-engine/src/run.rs`: `verify(rows)` walks from `GENESIS` and checks `seq`, `prev_hash` and
  each seal (`:646-708`); a ledger cut at its tail is a shorter intact chain.
- `git_apply_hunks` (`commands.rs:2239-2271`) takes `hunks: Vec<usize>`, re-reads the diff with
  `diff_file`, and applies `patch_for_hunks(&hunks)` (`git-service/src/model.rs:197-230`). The one
  caller sends `[index]` (`ui/src/surfaces/review/useChanges.ts:308`).
- *Closed by `b76503c`:* `preview_launch` (`work.rs:3533`) no longer fetches, and
  `OUTBOUND_CONSTRUCTS` (`nothing_leaves_this_machine.rs:78`) names git's network verbs.
- `mcp_server.rs`: `enabled(&store)` (`:376-381`) is read once in `run_subcommand` (`:562`) before
  `serve`; `handle` (`:394-490`) never reads it; `serve` (`:501-528`) reads with `input.lines()`
  (`:507`), unbounded; `ctl.rs` bounds its read at `MAX_LINE_BYTES` (`:127`, `:531-555`).
- *Closed by `20e96e6` and `98a3d27`:* the daemon's blocking write and its misattributed refusal.
- The four hooks emit `$PWD` raw in OSC 7: `assets/tervin.zsh:24`, `assets/tervin.bash:30`,
  `assets/tervin.fish:23`, `assets/tervin.ps1:31-33`. `signals::parse_osc7` already percent-decodes
  the path (`signals.rs:311-326`), so an encoded path needs no parser change.
- `block-engine/src/store.rs`: retention prunes events (`prune_events_reporting`, `:1413-1469`) and
  scrollback (`prune_scrollback`, `:2293-2303`), called at launch (`tervin-app/src/state.rs:1183-1199`),
  and nothing deletes a `blocks` row, its `blocks_fts` row or its spill file, or an `audit` row;
  `migrate` (`:251-599`) runs its batch, `add_missing_columns` and `reindex_annotations` (`:581`,
  body `:627-634`) outside the transaction, which is deferred (`:591`). `tervin-work/src/store.rs`:
  `migrate` (`:668`) reads the stamp (`:670`), then opens a deferred `conn.transaction()` (`:692`).
- `ui/src/lib/store.ts`: `appendThreadEvent` appends without a cap (`:7277-7326`).
  *Closed by `6af8118`:* `TerminalSurface.tsx` no longer subscribes with a bare `useWorkspace()`.
- *Closed by `baa2418`:* the five callers that ignored `writeToPane`'s answer.

Found false, drifted or incomplete (each is handled in tasks.md):

1. **The spec's "State on 2026-11-14" says everything built is uncommitted. Four commits have
   landed since** (`f9dfd89`, `d9d6ec7`, `a0feb9a`, `1cc632c`). US2, US3, US9.5 and the round 2
   answers are still uncommitted. *2026-11-16: all landed; "State on 2026-11-16" says where.*
2. **"Not reviewed. The Codex call was declined twice" is out of date.** Rounds 1 and 2 ran and are
   on record; both were NO-GO on the classifier diff, the policy plan and the write-path diff.
   Round 3 is owed. *2026-11-16: rounds 3 to 7 are on record; see "State on 2026-11-16".*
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
    *Round 3 found the rule failed for raw-text forms (`git reset --harder`, `git clean --dry-run`,
    `echo 'git push --force'`); revision 4 took the default above, and round 4 said GO for it.*
11. **Today's "Git clean" regex does not match a lone capital `-X`** (`-[a-zA-Z]*[fdx]`). Revision
    3's `Clean` mark does. That is more, not less, and T036 pins it.
12. **SC-003** ("`grep` finds one test of `/[\r\n]/` on the path into `writeToPane`") was not
    checked here; T101 checks it after the five callers are done. *Checked 2026-11-16: two, the
    rule itself (`TerminalPane.tsx:1530`) and a copy in `useLedger.ts:307` that decides whether a
    Ledger row offers "fill". T101 is under the pane-writes brief.*

Found on 2026-11-16, when the tree was read against tasks.md (each is handled in tasks.md):

13. **A link's refusal is never drawn, by design** (`tervin-app/src/lib.rs:625-643`: "A refusal is
    logged and nothing else", so a page cannot write a sentence into the workspace or make it
    flash). The `home_directory` refusal's words therefore reach the log only. T022 closes on that
    finding; no DOM test can exist without a new event, which the design refuses.
14. **The ledger refuses `DELETE` by trigger** (`runs_refuse_delete`, `block-engine/src/store.rs:562-566`).
    US5 AS2's `DELETE FROM runs WHERE seq > 40` fails as written; removing rows means dropping the
    trigger first, which anything that can write the file can do. T052 drops it.
15. **Blocks are not pruned on purpose** (`prune_events`'s doc, `block-engine/src/store.rs:1397-1402`),
    and the Settings hint agrees (`ui/src/lib/strings.ts:1840-1841`), while `docs/ARCHITECTURE.md:1405`
    says notebook output's lifetime is governed by the retention setting. H19 may be a defect in the
    document rather than in the code. The stores brief asks which.
16. **A recorded Thread opens on its oldest events.** `read_thread_events`
    (`block-engine/src/store.rs:2981-3002`) orders by `rowid ASC LIMIT ?`, and the window asks for
    5000 (`ui/src/lib/store.ts:7502`), so a Thread with more opens without its newest. It belongs
    with US9.4's cursor (stores brief, part C).
17. **"Re-renders every pane twice" measured as once** under React 19 in jsdom, before `6af8118`.
18. **The spec save writes by path** (`save_spec_text`, `work.rs:2266`; `specs_dir`, `:1756-1793`;
    `replace_file`, `:2380-2406`), outside `replace_beside`, and `SECURITY.md:521` (after `e3fb4a1`; `:509` at `e5e12e4`) names three saves
    and not this one. T034 is the fix; it is under review as brief `file-writes`.
19. **T023 holds by construction.** The plan root is the one the recorded text names
    (`authorised_plan`, `commands.rs:4266-4302`, after round 3's W1), and a Thread's adapter records
    a plan only under its own profile's plans directory (`agent-runtime/src/claude/normalize.rs:1851-1854`).
20. **`resolve_request` already takes `&Arc<AppState>`** (`commands.rs:2953`), so T043's conditional
    lift is not needed.

## Open questions

Each has the default this plan builds on. The four marked owner are `[BLOCKED: owner]` tasks in
tasks.md and block nothing else.

- **Q1 (owner)** `git commit -c core.editor=vim` rated High before the classifier change and Low
  after. Both review rounds call any lowering a P1 and will not close it as a recorded exception.
  Default: it asks again, as it did before, so round 3 can close the finding without a waiver.
  *Settled without the owner: `cf0388c` keeps the reading at `c1a352a` as a floor, so no line rates
  lower than it did, and round 5 found the line already asked (C1). T019 is ticked.*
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
  *Answered: keep them (revision 4, GO in round 4).*
- **Q6 (review)** US5.2 when the ledger is ahead of its anchor (a crash between the append and the
  anchor write). Default: not a break; verification says the anchor is at `n` and the ledger at
  `m > n`, and the next append rewrites the anchor.
- **Q7** H25: whether `awk -f file`, `find -exec {} \;` and any `case` statement ask too often in
  ordinary work. Not answerable before the classifier is used; T109 records it as a follow-up.

## The open protected work, grouped for review (2026-11-16)

Seven reviews, one decision surface each, so that every open task that changes a protected
surface waits on exactly one of them. Each brief is
`docs/superpowers/plans/2026-11-16-037-review-brief-<name>.txt`, a design and correctness review
that ends GO or NO-GO for starting code; the coordinating session runs it and records the answer
beside it. Failing tests for a part are written only after its GO, so the suite stays green
between the review and the code. Lines are `e5e12e4`'s.

### 1. edit-and-run: "Edit and run" releases the request it replaced (US4.2; T042 to T045)

**What changes.** In `resolve_request` (`crates/tervin-app/src/commands.rs:2953`), the
`ReEvaluate` arm (`:3029-3031`) appends one audit row for the original action in the `Denied`
arm's shape (`:3009-3027`) with the reason "edited and re-run by the user", and releases the hold
as `HeldAnswer::Denied` with that reason. The renderer's answer (`re_evaluate` and the edited
command) and the re-evaluation of the edited text are unchanged. The agent is told the reason and
not the edited text, which is the person's and was not attached. The comments that say
`ReEvaluate` wakes nothing on purpose (`:2943-2945`, `:3001-3005`, `:3083`) are rewritten.
**What does not.** `once_only` requests still refuse an edit (`policy.rs:835-852`); `policy.rs`
is untouched. **Tests.** T043's three, in `state.rs`'s `mod tests`, against a real `RulesEngine`,
real `Holds` and a real SQLite file. **Open.** Whether the audit word is "denied" or a new one.

### 2. approvals: an approval covers what was looked at (US5.1, US5.2, US5.3; T046, T048 to T050, T052 to T057)

Three parts, three verdicts, one claim: what a person approved, verified or reverted is what they
were shown.

- **A, grants.** `Grant` (`policy.rs:460-466`) gains `place`, `host` and `actor`; `place` is the
  project root from `ActionContext.ground` when it names one, else `cwd` (Q4, T047). The place is
  computed in `decide` and kept beside the pending request inside the engine, so
  `ApprovalRequest`, which crosses IPC, does not change shape. `find_grant` (`:791-807`) requires
  all four of key, place, host and actor for `Workspace`, and adds actor to `Task`. An empty place
  or actor matches nothing. `ApprovalScope` and its labels are unchanged; grants stay in memory.
- **B, the ledger's head.** After each `append_run` (`block-engine/src/store.rs:1901`) the head
  `(seq, hash)` is written beside the database with `tervin_core::paths::write_private`
  (`tervin-core/src/paths.rs:207`; Q2, T051). `verify` (`run.rs:646-708`) takes the anchor;
  `Verification` (`run.rs:599-639`) gains `Truncated { checked, anchored_seq, found_seq }` and
  `Intact` names its head. No anchor: intact to the head found, and says nothing anchors it. Ahead
  of the anchor: said, not a failure (Q6). Every reader carries the arm: `ledger_verify`
  (`commands.rs:5825`), `tervin_verify_ledger` (`mcp_server.rs:264-302`), `ledger.rs`,
  `useLedger.ts`, `settings/ledger.tsx`. No row is resealed.
- **C, hunks.** `Hunk` (`git-service/src/model.rs:147-156`) gains a `digest` computed in Rust when
  the diff is built, so the webview never hashes (this replaces T054's first wording, in which the
  webview computed it). `git_apply_hunks` (`commands.rs:2239-2271`) takes `{ header, digest }` per
  hunk in place of an index, keeps its name, and refuses `diff_changed`, applying nothing, when a
  selected hunk is not found or is found twice. `useChanges.ts:308` sends what it drew.

### 3. mcp-server: off is off, and a read is bounded (US6.2, US6.3; T061 to T063)

**What changes.** `handle` (`crates/tervin-app/src/mcp_server.rs:394-490`) reads `enabled(store)`
on every `tools/call` and answers a JSON-RPC error carrying `SWITCHED_OFF` when it is off,
running and recording nothing. `serve` (`:501-528`) reads each line through
`take(MAX_LINE_BYTES + 1)` and `read_until`, as `ctl.rs` does (`:531-555`), answers one error for
an over-long line and ends the session. **What does not.** The tools, their answers and the
dual-era handling. **Open.** Which other methods refuse when off; whether a refused call is
recorded; the bound's reason.

### 4. shell-hooks: a directory name cannot write a prompt mark (US8.1; T072 to T076)

**What changes.** `tervin.zsh:24`, `tervin.bash:30`, `tervin.fish:23` and `tervin.ps1:31-33`
percent-encode every byte of the working directory outside `A-Za-z0-9/._~-` before OSC 7, in the
shell's own builtins with no subprocess per prompt; `signals::parse_osc7` (`signals.rs:311-326`)
already decodes. `tervin.nu` gains a header comment only: nushell writes its own OSC 7.
**What does not.** OSC 133 and 7373; the base64 values. **Open.** Bytes versus characters per
shell, bash 3.2's cost per prompt, the host name, nushell.

### 5. stores: what retention removes, how a migration locks, and a long Thread (US9.1, US9.2, US9.4; T078 to T091 but T077, T088)

- **A, retention.** `prune_blocks(days)` and `prune_audit(days)` in `block-engine/src/store.rs`,
  called beside `prune_history` and `prune_scrollback` (`tervin-app/src/state.rs:1183-1199`);
  blocks with their FTS and annotation rows in one immediate transaction, spill files removed
  after the commit. Finding 15 is the first question: the code keeps Blocks on purpose.
- **B, migrations.** Both `migrate` functions take an immediate transaction and read the stamp
  again inside it; block-engine's batch, `add_missing_columns`, indexes and `reindex_annotations`
  move inside it. No step and no `SCHEMA_VERSION` changes.
- **C, a long Thread.** The cap in `appendThreadEvent` (`ui/src/lib/store.ts:7277-7326`) with a
  dropped count and derived state computed first, and an optional `before` cursor on
  `thread_events` (`commands.rs:5293-5306`) with a "Show earlier events" control. The cap touches
  no protected surface, and is here because it is half of one design with the cursor and 45
  readers in 12 files derive state from the list it shortens. Finding 16 belongs here.

### 6. pane-writes: one rule on the way into a pane (Phase 11's remainder; T101)

**What changes.** `writeToPane`'s two tests (`ui/src/components/TerminalPane.tsx:1529-1533`)
become one exported pure function that answers the refusal a text would get; `writeToPane` and
`useLedger.ts`'s `typeable` (`:307`) both call it, so a Ledger row offers "fill" exactly when the
write would accept the text, and no caller keeps a copy. **Also asked.** `baa2418` and `359965c`
changed the callers with no review on record; the brief has the reviewer read both.
**Round 2 (2026-11-17), and the coordinating session's decisions on it.** D stayed open: printable
ASCII does not establish what DEL does in the receiving editor, since a person's own binding can
make it erase more. So completion never erases: the menu writes no DEL, types only the rest of a
candidate that begins with the typed word and refuses any other with a notice (`254d4e8`). A
Paste History recall into a pane whose supervisor is lost is a failed delivery, answered with
`writeToPane`'s `noShell` and said with the picker left open (`d90a6e3`). Round 3 asks both.
**Round 3 (2026-11-17), and the coordinating session's decisions on it.** Finding 2 closed; D
stayed open: a printable character is read through the person's own bindings as well, so under
`bindkey k accept-line` a suffix `k` ran the line and under `bindkey k backward-kill-word` a suffix
`kkX` erased the command. So at the shared picker boundary, `writeToPane` frames every fill in
`ESC[200~ … ESC[201~` while the pane's program has turned bracketed paste on (xterm's reading of
DECSET 2004), which zsh, bash 5.1 and later and fish insert literally without reading bindings; the
guard already refuses ESC and every other control character, so a fill cannot close the frame
early, and a test holds that. With the mode off, as in bash 3.2, the fill is typed as text, and
fills are not refused there, because that would take every picker away from bash 3.2. The reason,
in the picker rule's terms: the text is typed as if the person typed it, with no Return and no
control character, and the person's own key bindings apply to it. A person's key bindings are
their configuration, which Tervin neither reads nor overrides. Round 4 asks D again.
**Round 4 (2026-11-17), and the coordinating session's decision on it, replacing round 3's.** D
stayed open (P2): xterm's bracketed-paste mode is the last program's request and can describe one
that has gone. A nested zsh killed with SIGKILL never sends `CSI ? 2004 l`, so the mode stays on for
the bash 3.2 that gets its prompt back, and bash 3.2's vi-mode Readline read the frame's ESC as a
key and a fill of `dd` as deleting the line. A P3 besides: the pickers' unconditional "nothing
runs" promises, which the typed text already falsified under a person's own `bindkey k
accept-line`. The decision: **a fill sends only the validated printable text, with no frame, no
ESC, no Return and no control character, ever.** No terminal-side signal reliably says which
editor will read the bytes, and any byte Tervin adds beyond the text can act as a key in some
editor; the text itself is what the person chose to fill. What the person's own line editor does
with typed text, their key bindings included, is their configuration, exactly as if they had typed
it, which round 4 accepted as the reading of the person's bindings. The completion menu still never
erases: no DEL, a suffix only, or nothing. `writeToPane` loses the frame; `paneFramesPaste` stays,
because `lib/steprunner.ts`'s consented multi-line submit reads it. Every picker footer and comment
that promised that nothing runs states the limited contract instead: the text is typed at the
prompt, nothing is sent with a Return, and the shell's key bindings apply. `CLAUDE.md`'s "Enter
fills the pane and does not run" stays as written, since it is about the bytes Tervin sends. Round
5 asks D and the P3.

### 7. file-writes: the fourth save goes through the held directory (FR-002; T034)

**What changes.** `save_spec_text` (`crates/tervin-app/src/work.rs:2266`) reaches `.tervin/specs`
through the notebook walk (`commands.rs:9908-9961`, made general over the directory under
`.tervin/` and its caller's refusal code) and writes through `replace_beside`
(`commands.rs:7190-7233`), with `inside` true only for that directory. `work::replace_file`
(`work.rs:2380-2406`) goes. `SECURITY.md` names four saves. **Why it is reviewed.** It changes
confinement code rounds 1 to 7 reviewed, and it is the one save they did not cover (finding 18).
**The code review (2026-11-17), and the coordinating session's decisions on it.** NO-GO on item 2:
the directory was compared by spelling, so a case-insensitive volume refused `.tervin/Specs`. It is
compared by identity now, device and inode against the directory reached from the resolved root
through `.tervin` and `specs` with a link refused at each (`8e64744`). Item 4, the read-back
following an ancestor link after the write, is a separate task: GitHub issue #216. Round 3 asks
item 2 again.
**Round 3 (2026-11-17), and the coordinating session's decision on it.** Item 2 stayed open: the
held side of the comparison was `symlink_metadata` of the kernel's name for the held directory,
and a name is reusable, so a link put at one of its ancestors after the second sample made the
decoy moved in at `.tervin/specs` match itself while the text stayed in the held directory
outside. The held side is the `fstat` of the descriptor the writes go through, handed to the
predicate beside the name; the anchored walk, its link refusals and both location samples stay.
Round 4 asks item 2 again.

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
├── 2026-11-14-r1-review-brief-round3.txt to 2026-11-16-r1-review-round7.md   # rounds 3 to 7, on record
└── 2026-11-16-037-review-brief-<name>.txt            # the seven open reviews; each record goes beside its brief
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
