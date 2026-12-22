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
  which an agent's instruction cannot authorise. *After round 1: T051 and T077 are deferred with
  the parts that asked them (D1, D4), so T047 and T026's half are what is left.*

## Round 1 of the seven reviews, and what round 2 asks (2026-11-16)

Round 1 ran on 2026-11-16 against `4e1e97d` and is on record in
`specs/037-boundary-hardening/reviews/<surface>-review-round1.md` (`b0b8d36`). file-writes (T034)
and pane-writes (T101) said GO; another agent builds those two in its own worktree, and nothing in
this pass changes their sections or tasks. edit-and-run, mcp-server, shell-hooks, approvals (parts
A, B, C) and stores (parts A, B, C) said NO-GO. Their sections in "The open protected work, grouped
for review" are amended below, documents only, and each has a round 2 brief,
`docs/superpowers/plans/2026-11-16-037-review-brief-<surface>-round2.txt`, which asks CLOSED or OPEN
for every round 1 finding and GO or NO-GO per part. Where a part was taken out, the finding that
took it out is its reason under "Deferred".

**The coordinating session's decisions, recorded as its own.** An agent's instruction does not make
an architecture decision; these were made by the session that holds them, and are written here so a
reader can tell them from this plan's own reasoning.

1. **Converge by narrowing.** Where a finding can be met either by more mechanism or by taking a
   feature out of this spec, it is taken out, unless that leaves a story with nothing. Each removal
   is in "Deferred" with the finding as its reason, and nothing kept claims more than the round 1
   review accepts. Spec 054 is the precedent: seven rounds of adding did not converge it, and
   removing did.
2. **Stores, part A.** Blocks are kept permanently, which is what the code does on purpose
   (`prune_events`'s doc, `block-engine/src/store.rs:1397-1402`). The review accepted it, and
   `docs/ARCHITECTURE.md`'s contrary sentence was the defect; it is corrected (`809d0a1`). Audit
   aging is deferred unless it can be specified so that no decision an unfinished execution needs
   is aged, across processes.
3. **Stores, part C.** A recorded Thread opens on its newest events. If the full design round 1
   lists (semantic summaries, newest-page loading, an insertion-order cursor with expiry, bounded
   browsing, coverage messages) cannot be planned without touching the 45 places that read a
   Thread's event list, only the newest-page loading and its coverage message are planned, and the
   rest is deferred with T087.
4. **Approvals.** Each part meets the review's required changes as worded, or is deferred. Part B is
   the ledger's seal, the most protected surface here, and deferring it is preferred over a design
   with open cross-process questions.
5. **Edit-and-run, MCP server, shell hooks.** Each meets its review's amendments as worded. The
   shell hooks are protected; whether the amendments change the hooks' wire format is said in their
   section and in their brief.

## Round 2 of the five reviews, and what follows from it (2026-11-16)

Round 2 ran on 2026-11-16 against `d878a00` and is on record in
`specs/037-boundary-hardening/reviews/<surface>-review-round2.md` (`b9de217`). shell-hooks: GO for
T072 to T076, with two P3 documentation corrections. approvals: part A GO (T048, T049); part B
NO-GO on three P3 wording inconsistencies; part C NO-GO as recorded, because the active Phase 6
goal still promised hunk identity (P3). stores: part A GO (T081, with a P3 on source
documentation, A4); part B GO (T082 to T085, with two P3 refinements, B5 and B6); part C NO-GO
(C1, C2 and C4 still open, four new P2, C6 to C9, and a P3, C10). mcp-server: NO-GO on two P3 (the
error code and one sentence). edit-and-run: NO-GO, three P2 and two P3.

**The coordinating session's decisions after round 2, recorded as its own.**

1. **Build what round 2 cleared, exactly as planned.** The shell hooks (T072 to T076); approvals part
   A (T048, T049: grants keyed on the exact action, places validated); stores part A (T081, with the
   A4 source-documentation corrections); stores part B (T082 to T085, the migration lock, keeping
   both specified statement orders and the workspace's current-file maintenance). Each touches a
   protected surface; each plan is reviewed GO.
2. **Apply as worded, then build.** The MCP server (T062, T063): the switched-off code becomes the
   application-defined 1001, with its reason and the tests' expectations, and the sentence that every
   request reports "off" is qualified (part 3); nothing else changes. Approvals part B: T111 replaces
   `docs/ARCHITECTURE.md`'s misleading clause rather than adding beside it, corrects
   `ledger.intact.empty`, and the Phase 6 goal acknowledges that a tail cut is not detected; no seal
   mechanism changes. Approvals part C: the active Phase 6 promise that a reverted hunk is the one
   shown is removed and marked deferred under D2; issue #209 tracks the CRLF and mode defects. The
   code review of the built result covers these.
3. **Defer stores part C** (T112, T113, newest-page loading) with T087, as D8. Round 2 found two more
   P2 (opening metadata across sources, C8; one connection hold is not one cross-process snapshot,
   C9) beside C6 and C7, and this is the third design on that surface. What stays is a known limit,
   written in spec.md's "Not claimed": a recorded Thread opens on its oldest 5000 events. The plan
   lookup's half is issue #211.
4. **Edit-and-run: amended for round 3, documents only.** Part 1 below meets round 2's three P2 as
   worded (the settled sentence bound to the answered request id; the advancement and failed-refresh
   states, with their notices and controls; the agent-facing button that promised execution) and its
   two P3 (the Claude Code control bridge in the transport account; the sheet's Ledger promise).
   Round 3: `docs/superpowers/plans/2026-11-16-037-review-brief-edit-and-run-round3.txt`, a design and
   correctness review that asks CLOSED or OPEN for the three P2 and GO or NO-GO for starting code.

**The P3 corrections applied with the parts they belong to.** Shell hooks: the non-UTF-8 sentence
says today's raw hook produces no `Cwd` at all and that U+FFFD is the decoder's answer to the encoded
byte (part 4; spec.md US8 AS1), and PowerShell's status is said to be possibly stale as well as
unchecked (part 4, T075). Stores: A4's sweep (`0e92d3c`); B5, the named error no longer attributes
the other connection to Tervin (part 5, B); B6, D5 says no annotation is indexed twice rather than
that the index is never rebuilt twice. MCP's inherited limit, that a batch or other non-object JSON is
dropped silently because the missing-id test doubles as the notification test (`mcp_server.rs:395`),
asks nothing of this design and goes to T108.

**Built after round 2** (`0e92d3c`, `16ff66f`, `2cbef79`, `f6e8b53`, `7a2073f`, `6cba94a`), and put
to one code review of the whole range: `docs/superpowers/plans/2026-11-16-037-code-review-brief.txt`,
against `git diff b9de217..HEAD`, which ends GO or NO-GO for merging.

**What the build machine could not run.** fish, PowerShell and nushell are not installed where this
is built (zsh 5.9 and bash 3.2.57 are). Their tests are written and return early with the reason;
the fish and PowerShell hook changes are verified by reading only, and `SECURITY.md` says what round 1
read in nushell 0.114.1's source rather than a version it observed.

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
table. US5.2 adds one small file outside the database (the ledger's anchored head). *After round 1:
the anchored head is deferred (D1), so no file is added, and US9.1 deletes nothing (D3, D4).*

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
| I Honesty | Pass | Verification says that it walks the rows present and does not detect rows removed from the end, in the document, the Settings hint and the MCP answer (US5.2 as narrowed after round 1; the anchored head is D1). A preview stops fetching, and the fetch that remains is listed (US6.1). `SECURITY.md` says a Block's exit status can be forged from the stream (US8.2). What could not be closed is written down in T108. |
| II Real-thing testing | Pass | Every test task names its claim and its real counterpart. Three limits are stated where they apply: `plan_save` has no test of its own because it needs Tauri `State`; the two notebook directory cases were seen passing only; nothing in the built half has been run in the real application (T107). |
| III Consent | Pass | US3 and T099 to T102 keep "a picker fills the pane" true for every caller. No new path sends anything. |
| IV Gate integrity | Pass with required reviews | Round 3 and its successors to round 7 are on record. The open protected work is grouped into seven briefs on 2026-11-16, each a design and correctness review before code: edit-and-run (US4.2), approvals (US5.1 to US5.3), mcp-server (US6.2, US6.3), shell-hooks (US8.1), stores (US9.1, US9.2, US9.4), pane-writes (T101, and the two landed caller commits), file-writes (T034). See "The open protected work, grouped for review". Round 1 is on record (`b0b8d36`): file-writes and pane-writes GO; the other five amended or narrowed for round 2, with what was taken out under "Deferred". |
| V Out-of-process | Pass | Unchanged. |
| VI Host neutrality | Pass | No crate below `tervin-app` learns about the UI. The classifier's force test is called by `policy.rs`, inside one crate. |
| VII One list | Pass | The git force test exists once, in the classifier, and the policy calls it. The temporary-file write exists twice today and T034 makes it one. |
| VIII Smallest change | Pass | No new crate, dependency or table. One new serialised `Pattern` variant, one optional argument on each of two commands, one field on one daemon message. *After round 1: no new command argument; `git_apply_hunks` is untouched (D2) and `thread_events` keeps its arguments and returns a page with its counts (part 5, C). Four parts were taken out rather than built on (D1 to D6).* |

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
| US1.2 | 1, and what `rules_list` carries | A new serialised `Pattern::Git`; three default rules change | T027, T028 (the policy plan is the third subject of round 3) | Revision 4 GO in round 4; landed 2026-12-22, re-planned against spec 054 in `specs/feat-boundary-037/plan.md` part 1 |
| US2 write paths | owner's review R1 | Same review; round 2 left two P1 open | T027, T028 | Landed; GO in round 7 |
| US2 / FR-002, the spec save | owner's review R1 | The fourth save, by path today | none, until found on 2026-11-16 | brief `file-writes` (T034) |
| US3, US9.5, the five callers | none | UI and a workflow parser | none | Landed; the callers are under brief `pane-writes` after the fact, with T101 |
| US4.2 | 1 | Releases a held approval and writes an audit row; the sheet's copy for the answer | T042 | Rounds 1 to 3 NO-GO (D9); landed 2026-12-22 by `specs/feat-boundary-037/plan.md` part 2 |
| US5.1 | 1 | `Grant` and `find_grant`; a refused scope in `resolve` | T046 | Round 2 GO (part A); landed (`16ff66f`) |
| US5.2 | 2, by adjacency | What verification says it cannot detect; no seal code | T050 | Anchor deferred (D1); round 2's three P3 applied as worded (T111); landed (`6cba94a`); the code review covers it |
| US5.3 | 4 | `git_apply_hunks` takes a new argument shape | T054 | Deferred (D2); the Phase 6 promise removed after round 2; issue #209 |
| US6.1 | none | The command keeps its shape; the preview's `fetched` value changes | none | Landed (`b76503c`) |
| US6.2, US6.3 | spec FR-007 | The MCP surface | T061 | Round 2 NO-GO on two P3, applied as worded (code 1001, one sentence); landed (`2cbef79`); the code review covers it |
| US7.1, US7.4 | none | `terminal-core` only | none | Landed (`20e96e6`, `8d1fb38`) |
| US7.3 | none of the five | The daemon protocol gains a field and a version step; not a Tauri command | none; the version step has its own test | Landed (`98a3d27`) |
| US8.1 | 5 | Four hooks; the bytes inside OSC 7, not its format | T074 | Round 2 GO; landed (`7a2073f`) |
| US8.2 | none | `SECURITY.md` | none | Landed (`e3fb4a1`) |
| US9.1 | 1 and 3 | Deletes `blocks` and `audit` rows | T079 | Block pruning withdrawn (D3, `809d0a1`), audit aging deferred (D4); the notebook copy GO in round 2 and landed (`0e92d3c`) |
| US9.2 | 3 | Both migrations | T084 | Round 2 GO (part B), "both succeed" narrowed (D5); landed (`f6e8b53`) |
| US9.4 selectors | none | UI only | none | Landed (`6af8118`) |
| US9.4 cap | none | UI only, but it is half of one design with the cursor, and 45 readers derive state from the list it shortens | none | Landed 2026-12-22 by `specs/feat-boundary-037/plan.md` part 3 |
| US9.4 load older | 4 | `thread_events` has no cursor today | T089 | Landed 2026-12-22, same plan |
| US9.4 newest page | 4 | `thread_events`'s answer changes shape; one new store read | T112 | Rounds 1 and 2 NO-GO on part C (D8); landed 2026-12-22, same plan |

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
    document rather than in the code. The stores brief asks which. *Answered by round 1 (A1): the
    document. Corrected in `809d0a1`; the notebook's copy is T081.*
16. **A recorded Thread opens on its oldest events.** `read_thread_events`
    (`block-engine/src/store.rs:2981-3002`) orders by `rowid ASC LIMIT ?`, and the window asks for
    5000 (`ui/src/lib/store.ts:7502`), so a Thread with more opens without its newest. It belongs
    with US9.4's cursor (stores brief, part C). *After round 1 it is the whole of part C (T112,
    T113); the cursor is D6.* The same oldest-first read sits under `recorded_plan_path`
    (`commands.rs:4228-4240`), which looks for a Thread's most recent `plan.proposed` among its
    oldest 5000 events and so finds an older plan in a longer Thread. Not changed here: it is the
    plan save's path, which the write-path reviews covered; T108.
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
  this user can write the anchor. *Deferred with the anchor (D1): no longer asked.*
- **Q3 (owner)** Whether `audit` ages on the history retention setting or on one of its own
  (US9.1). Default: the same setting, `history.retention_days`. *Deferred with audit aging (D4):
  no longer asked.*
- **Q4 (owner)** What "this workspace" means for a grant's directory (US5.1). Default: the project
  root from `ActionContext.ground` when the ground names one, the `cwd` otherwise, plus `host` and
  `actor`. *After round 1 the default is narrower, because the first one let a request outside the
  project inherit the window's root: the Thread's own worktree or the project root, whichever
  canonically holds the request's `cwd`, and otherwise no workspace grant at all (plan.md part 2,
  A). Still the owner's to change; the exact-directory alternative refuses `/X/backend` what was
  approved in `/X/frontend`.*
- **Q5 (review)** Finding 10 above: replace the three regex rules or keep them beside the new ones.
  *Answered: keep them (revision 4, GO in round 4).*
- **Q6 (review)** US5.2 when the ledger is ahead of its anchor (a crash between the append and the
  anchor write). Default: not a break; verification says the anchor is at `n` and the ledger at
  `m > n`, and the next append rewrites the anchor. *Deferred with the anchor (D1); round 1 showed
  the default unsafe: rewriting the anchor on the next append erases a tail cut.*
- **Q7** H25: whether `awk -f file`, `find -exec {} \;` and any `case` statement ask too often in
  ordinary work. Not answerable before the classifier is used; T109 records it as a follow-up.

## The open protected work, grouped for review (2026-11-16)

Seven reviews, one decision surface each, so that every open task that changes a protected
surface waits on exactly one of them. Each brief is
`docs/superpowers/plans/2026-11-16-037-review-brief-<name>.txt`, a design and correctness review
that ends GO or NO-GO for starting code; the coordinating session runs it and records the answer
beside it. Failing tests for a part are written only after its GO, so the suite stays green
between the review and the code. Lines are `e5e12e4`'s.

### 1. edit-and-run: "Edit and run" settles the request it replaced (US4.2; T042 to T045, T110)

*Round 1 NO-GO (`reviews/edit-and-run-review-round1.md`): two P2, two P3. Amended as worded; nothing
deferred. Round 2 NO-GO (`reviews/edit-and-run-review-round2.md`): E1 and E4 closed; three new P2
(the settled sentence is not bound to the request it answered; the failed-refresh state still draws
a live hold and live controls; the agent's button still says "Run edited command") and two P3 (the
Claude Code control bridge missing from the transport account; the sheet's Ledger promise). Amended
for round 3 below, documents only; the host design round 2 called sound is unchanged. Round 3:
`2026-11-16-037-review-brief-edit-and-run-round3.txt`.* *Round 3 NO-GO
(`reviews/edit-and-run-review-round3.md`): three new P2 and two P3. Deferred whole after round 3
(D9). The text below is kept as round 3's subject for whoever takes it up, with those findings as
its start.*

**What the edit does today, read again after round 1.** The host answers an edit with
`{ result: "re_evaluate", command }` and nothing else (`commands.rs:3029-3031`). The renderer
publishes that answer and refreshes the pending list (`store.ts:7091-7105`); it neither evaluates
nor submits the edited text. Only the step runner consumes `re_evaluate`, for its own request ids,
and puts the edited line back through Tervin Rules, which can refuse it (`steprunner.ts:1056`,
`:1025`, `:1137`). So an edited *step* is re-gated and may run; an edited *agent* request is
re-gated by nothing and run by nothing, and the agent waits on a request no longer in the pending
set. Codex and Muse requests are `once_only`, which refuses an edit before anything is removed
(`policy.rs:699-705`, `:835-852`), so the agents this reaches are Claude Code and ACP agents.

**What changes, host (unchanged since round 1; round 2: "the host change itself is sound").** In
`resolve_request` (`crates/tervin-app/src/commands.rs:2953`), the `ReEvaluate` arm (`:3029-3031`)
appends one audit row for the original action in the `Denied` arm's shape (`:3009-3027`: actor
`user`, `decided`, outcome `denied`) and releases the hold as `HeldAnswer::Denied` with the same
reason. The reason claims only what the arm has decided: **"Original request denied because the user
edited the command."** It names no re-evaluation and no run, because neither has happened when the
arm returns and for an agent neither happens at all (round 1, P2-1). The wire answer stays
`{ "result": "re_evaluate", "command": <edited text> }`, the outcome word stays `denied` (round 1
judged it right: a new word would read as unknown to the audit-to-gate parser, `store.rs:2676`, and
to `ledger.rs:165`), and the edited text is never put in what the agent receives: it is the person's
own text and was not attached. The doc comments that say `ReEvaluate` wakes nothing on purpose
(`:2943-2945`, `:3001-3005`, `:3083`) are rewritten to say the original is settled as denied and
that re-gating the edit is the step runner's alone.

**What changes, renderer (round 1, P2-2; round 2, findings 1, 2, 3 and 5).** The sheet reads
`re_evaluate` through `NOT_CONFIRMED` (`ApprovalSheet.tsx:59-65`, `:164-167`), whose sentence says
nothing was decided about the original and the agent is still waiting (`strings.ts:657-658`). After
this change both claims are false. So `re_evaluate` leaves `NOT_CONFIRMED`, and the sheet answers it
with a *settled result* that belongs to the request that was answered and to no other.

- **Bound to the answered request (round 2, finding 2).** `resolve` (`ApprovalSheet.tsx:158-171`)
  already captures the pressed request's id before it awaits. It also captures that request's
  classification at the same moment: an agent's request when it carries a `thread_id`, which only an
  agent's request does (`policy.rs:240-254`; round 2 found no production request either way that
  breaks this), a step's otherwise. When the answer for that id is `re_evaluate`, the sheet keeps
  `settled = { requestId, forAgent }` in its own state, assigned from those captured values and
  never from whichever request is first when the handler finishes. The settled rendering is drawn
  only while the request on screen has that id (`request.id === settled.requestId`). It is not
  cleared by the request-change effect (`:92-104`) and does not rely on it, because that effect can
  run for request B before A's handler, still awaiting its refresh, assigns A's result (round 2's
  sequence: A edited and resolved, A's refresh outstanding, a permission event's refresh draws B, A's
  refresh completes with B first). So A's result cannot be drawn on B, whether B is another agent's
  request or the edited step's own new pending request. The existing `notConfirmed` message is keyed
  the same way, by the id it was answered for, so a refusal word cannot transfer either.
- **The settled rendering (round 2, finding 1).** While request A is drawn and settled: the hold line
  (`approval.held`, "It is held on your answer. Refusing actually refuses.", `strings.ts:683`) is not
  drawn, and the settled sentence stands in its place, announced as a status; no decision control is
  drawn, whatever the edit box holds: not the three allow controls, not "Record a refusal", not
  "Answer in …", not the edit button, and the action is shown read-only, so clearing an edit cannot
  bring back the ordinary controls for an answered id. One control is drawn instead, **Close**. It
  removes A from the window's pending list, through a store action that removes exactly that id, and
  then reads the list again. Removing it is the host's answer applied, not an inference: `resolve`
  has already removed A from the engine's pending set (`policy.rs:694-707`). This is the state a
  failed refresh leaves (round 2's input: an ACP request for `rm -rf build` edited to `ls build`,
  `rulesResolve` answers `re_evaluate`, `rulesPending` rejects, and the old list stays,
  `store.ts:7074-7087`). When the refresh succeeds, A has left the list, the sheet draws the next
  request or closes, and no settled sentence remains, which round 2 said is right.
- **The two settled sentences.** An agent's request: "The original request was denied. The edited
  command was not run, and it was not sent to the agent." (round 2: true, including after a hook's
  timeout.) A step's: "The original request was denied. Only a running workflow, notebook or trigger
  can run the edit, and it must pass Tervin Rules first." This replaces round 1's step sentence, which
  promised that every edit is re-checked; the step runner's eighth edit stops at its cap before
  another evaluation (`steprunner.ts:1056`; round 2, remaining answers). Neither sentence says the
  agent was told: a hook that already timed out was answered `unanswered` before the edit, and a
  release proves no receipt.
- **The failed-refresh notice (round 2, finding 1).** `refreshApprovals`'s notice (`store.ts:7085`)
  says "Nothing was decided and no action was let through.", which is false right after a decision.
  It says what the failed read means and nothing about decisions: "Tervin could not read its pending
  permission requests, so the requests on screen may be out of date: one already answered can still
  be shown, and one that is waiting can be missing." followed by the error, as now.
- **The button names what it does (round 2, finding 3).** "Run edited command"
  (`approval.edit.label`, `strings.ts:708`; `ApprovalSheet.tsx:733`) names an execution that nothing
  performs for an agent, and correcting its tooltip does not correct the action the label names. The
  label and the tooltip are chosen by the same classification as the settled sentence. An agent's
  request: **"Deny original request"**, tooltip "Denies the request as it was asked. The edited
  command is not run and is not sent to the agent: an agent's runtime cannot be handed a different
  command." A step's: **"Run edited line if Tervin Rules allow it"**, tooltip "Denies the original
  line. Only a running workflow, notebook or trigger can run the edit, and it must pass Tervin Rules
  first." `approval.edit.label` and `approval.edit.why` go; four keys replace them.
- **The Afterwards row (round 2, finding 5).** "Tervin cannot undo it, and it becomes one sealed row
  in the Ledger either way." (`ApprovalSheet.tsx:392`) promises a refusal Run that a held human
  denial does not write (E5, deferred to T108). It becomes "Tervin cannot undo it. Allowing or
  refusing it is written to the audit log.", which is true of both answer arms (`commands.rs:2985-3027`
  append an audit row in each, and the edit's denial does after this change). `prose.test.ts`'s
  pattern for that fact (`:883`) moves with it.

The edit box is cleared on `re_evaluate`, because the request it belonged to is settled; with the
controls withheld, clearing it no longer restores anything.

**What the agent receives depends on its adapter (round 1, P3-3; round 2, finding 4)**, and
`docs/AGENTS.md` (T045) says so per adapter rather than once: a Claude Code hook is answered `deny`
with the reason (`claude/hooks.rs:512`); a Claude Code `can_use_tool` request over the control bridge
(`claude/mod.rs:1231`), which uses `Answering::Policy` and waits without a deadline and so reaches
this path, is answered with a control response carrying `behavior: "deny"` and the reason in
`message`, and no edited input (`:1255`, `:1279`); an ACP `session/request_permission` is answered
with a reject option, or a cancellation, and no reason (`acp/mod.rs:1685-1700`); an ACP
`fs/write_text_file` or `terminal/create` refusal carries the reason (`acp/mod.rs:1973`, `:2080`).
The receiver test in T043 proves delivery to the arbiter's hold, not over any agent's protocol, and is
named for that.

**What does not change.** `once_only` still refuses an edit (`policy.rs:699-705`); `policy.rs` is
untouched; the step runner's loop is untouched. A held request the person denies writes no refusal
Run (`state.rs:2749` returns `ArbiterDecision::Deny` without `record_refusal`); that is true of every
human denial today, is not this story's, and goes to T108 (round 1, remaining answers; E5, round 2:
explicitly deferred). The sheet no longer implies otherwise (finding 5 above).

**Tests.** T043's three in `state.rs`'s `mod tests` against a real `RulesEngine`, real `Holds` and a
real SQLite file; the integration test that pins today's behaviour is rewritten in the same commit
(round 1, P3-4: `approval_decision_path.rs:443-479` asserts no decision row for the original); and
T110's DOM tests, which drive the real sheet through the real store with `rulesResolve` and
`rulesPending` mocked at the IPC boundary: the two settled sentences; the failed refresh (no hold
line, no decision control even after the edit is cleared, Close removes A, and a notice that says
neither "Nothing was decided" nor "no action was let through"); the advance while A's handler awaits
its refresh, for both an agent's B and the edited step's own new request; the two button labels; and
the Afterwards row.

### 2. approvals: an approval covers what was looked at (US5.1, US5.2; T046 to T049, T111)

*Round 1 NO-GO on all three parts (`reviews/approvals-review-round1.md`). After it: part A meets
the required changes as worded; part B's anchored head is deferred (D1) and what is kept is a
narrowed US5.2 that changes no seal code; part C is deferred whole (D2). Round 2:
`2026-11-16-037-review-brief-approvals-round2.txt`, parts A and B.*

One claim: what a person approved or verified is what they were shown, and the product says no
more than that.

**A, grants (round 1: two P2, one P3; met as worded).**

- **Identity is the exact action text** (round 1, P2-2). `Grant.key` is `request.action` as it was
  asked, compared byte for byte, not `normalise`'s whitespace-collapsed text (`policy.rs:856-858`),
  which makes `rm -rf 'build  cache'` and `rm -rf 'build cache'` one key though they delete
  different directories. `normalise` stays where `Pattern::Exact` and `Pattern::Prefix` use it
  (`:85-90`); only grants stop using it.
- **The place is validated, not taken from the window** (round 1, P2-1). `ground.project_root` is
  the window's project whatever the request's `cwd` (`state.rs:1463-1475`), so the first wording let
  a request standing in `/repos/Y` inherit a grant given in `/repos/X` while the window still named
  X, and let a request with an empty `cwd` (a hook's missing field, `claude/hooks.rs:191`) take the
  project's identity. Now the engine computes a request's place once, in `evaluate`, when it builds
  the pending request (`:651-681`), from `ctx.cwd` and `ctx.ground`:
  - `cwd` must be non-empty and absolute, and `std::fs::canonicalize` must succeed on it and on the
    root it is compared with; any failure is an unknown place;
  - if the canonical `cwd` is the Thread's own worktree root or beneath it
    (`ground.worktree_root`, which `ground_for` sets only for a Thread Tervin gave a worktree), the
    place is that worktree;
  - else, if it is the canonical project root or beneath it, the place is the project root;
  - else the place is unknown. A directory outside the project the window names, an empty `cwd`,
    and a directory reached through a link that lands outside the project are all unknown.
  Containment is component-wise, as `blast::under` already does it (`blast.rs:439`). Canonical
  rather than lexical, unlike `blast.rs`, because here the error that lexical placing makes, a link
  inside the project that lands outside it, is in the direction of letting something through; the
  call is one syscall per root and is made once per held request, not per keystroke.
- **Unknown place, no workspace grant.** `evaluate` offers `Workspace` in `available_scopes`
  (`:631-640`) only when the place is known, exactly as it offers `Task` only inside a Thread. And
  `resolve` refuses an `Approve` whose scope the request was not offered, with
  `ResolveResult::Refused` and nothing decided, as it already refuses a scope a `once_only` request
  does not take (`:699-705`): the sheet offers only what was offered, and the host holds that rather
  than trusting it.
- **What a grant holds and matches.** `Grant { key, scope, place, host, actor }`. The place, with
  the request, is kept in the engine's pending entry (a private `Pending { request, place }`), so
  `ApprovalRequest`, which crosses IPC, does not change shape; `note_hold` and `pending_requests`
  (`:763`, `:769`) read through it and keep their return shapes. `find_grant` (`:791-807`) matches a
  `Workspace` grant only when the key, the host and the actor are equal, the actor is non-empty, and
  the asking request's validated place equals the grant's; a `Task` grant when the key, the
  `thread_id` and the actor are equal. The place for a match is computed the same way, and only when
  a grant with the same key and actor exists.
- **Breadth, said plainly** (round 1, P3-3, and its analysis of the scope). An actor is a runtime's
  identity (`claude-code`), not one session, so a workspace grant covers every Thread of that
  runtime standing in the same place. A project place covers every directory under the project
  root: `rm -rf build` approved in `/X/frontend` also answers `rm -rf build` in `/X/backend`, a
  different directory. The person's own actor (`user`) never shares a grant with an agent, because
  the actor is part of the match.
- **Unchanged.** `ApprovalScope` and its labels; grants stay in memory and end at restart, which is
  also why the spec's edge case about a classifier change needs nothing of its own: the classifier
  changes only with the binary, and exact text means a grant covers its own text and nothing else.
  `clear_task_grants` and `clear_all_grants` (`:780-789`) need no new field.

**B, verification, narrowed (the anchored head deferred, D1).** Round 1's four findings on the
anchor (a tail cut followed by one append overwrites the evidence; three cross-process interleavings
of append, anchor and verify; `write_private` following a link at the anchor's own name; readers and
anchor status) are not answered with more mechanism: the anchor is taken out, under decision 4.
What is kept is the half of US5 AS2 that needs no seal change, the "or" in "verification does not
say intact, or the result names the head it checked to": **the product stops implying that
verification would notice rows removed from the end.** Today it does not, and three places come
close to saying it does:
- `docs/ARCHITECTURE.md`, "Tamper-evident, not signed" (`:1745-1748` after `809d0a1`): "an intact
  result means the file has not been edited by something that did not know how". Removing the
  newest rows needs no knowledge of the chain, only dropping a trigger.
- `tervin_verify_ledger`'s answer begins "Intact." (`mcp_server.rs:266-270`), which an agent can
  repeat as "complete".
- The Settings seal hint (`strings.ts:1849-1850`) names resealing and not truncation.
Each gains one sentence, the same claim in each: verification walks the rows that are present and
checks each against the one before it; rows removed from the end are not detected, and a ledger cut
at its tail verifies as a shorter, intact one. No `Verification` variant, no reader, no store code
and no seal byte changes. A test in `block-engine` pins the behaviour the sentence describes, so the
sentence cites evidence rather than reasoning.

*Round 2 (part B, three P3), applied as worded.* `docs/ARCHITECTURE.md`'s clause "an intact result
means the file has not been edited by something that did not know how" is **replaced**, not left
beside the new sentence, since the tail cut contradicts it. `ledger.intact.empty`
(`strings.ts:465`, drawn by `useLedger.ts:267`) says "Nothing has run yet.", which verification
cannot establish: delete every row past the trigger and the result is `Intact { checked: 0 }`. It
becomes "No rows are present.", an observation. And the Phase 6 goal in tasks.md, which said a tail
cut does not read as intact, says it is not detected. The readers round 2 read (`seal.ts:26`,
`useRuns.ts:28`, the `ledger.seal.*` strings) describe agreement among rows and are unchanged.

**C, hunks: deferred whole (D2).** *Round 2 (part C, P3): the active Phase 6 goal still promised that
a reverted hunk is the one shown; the promise is removed and the goal says it is deferred under D2.
The two defects in today's code are issue #209.*

### 3. mcp-server: off is off, and a read is bounded (US6.2, US6.3; T061 to T063)

*Round 1 NO-GO (`reviews/mcp-server-review-round1.md`): one P2, five P3. Amended as worded; nothing
deferred. Round 2: `2026-11-16-037-review-brief-mcp-server-round2.txt`.*

**The switch, and where it is read (round 1, P2-1 and P3-2).** In `handle`
(`crates/tervin-app/src/mcp_server.rs:394-490`) the switch is read once per request, at admission,
after the pure protocol checks and before anything that touches the database. The order is:
read `id`, `method` and the `_meta` revision; answer an unsupported revision (`:409-421`, which
writes nothing); then `enabled(store)`; then, only when on, `record_seen` (`:422-429`), the
argument clone, the tool and the Ledger `record`. Placing the read inside the `tools/call` arm, the
first wording, would still have run `record_seen` for a modern request, which is round 1's input.
When the switch is off:
- a notification gets no reply and writes nothing;
- `initialize`, legacy `ping`, `tools/list` in either era, modern `server/discover` and
  `tools/call` are answered with one JSON-RPC error, code `SWITCHED_OFF_CODE` = 1001, an
  application-defined code outside every range JSON-RPC and MCP reserve, documented as Tervin's
  switched-off error, message `SWITCHED_OFF` (`:138-140`), `data: { "switchedOff": true }`, so a
  client can tell "disabled" from "no tools" and from a failure. *Round 2, P3: the first wording's
  -32050 is unassigned but not available; the 2026-07-28 revision reserves -32020 to -32099 for MCP
  and forbids emitting an undefined code there, and allows no new allocation in -32000 to -32019.*
- a modern `ping` and any method this server does not implement keep their `-32601`, which writes
  nothing either, so the revision distinctions are preserved.

**What a client then believes (round 1, P3-2).** A modern client may hold a tool list for
`TOOLS_TTL_MS`; refusing discovery and listing means a refresh can no longer renew it. Supported
requests admitted while the switch is off receive the switched-off error; notifications stay silent,
and revision and method errors keep their specified responses (`-32022`, `-32601`); none reaches
bookkeeping or a tool (round 2, P3, which also notes that admission can wait for the switch's read).
Nothing can erase a cache a client already
holds, so withdrawal is enforced by the call refusing, not by the TTL; a legacy list has no TTL and
may be held for the whole session. `TOOLS_TTL_MS`'s comment (`:93-97`), which says a minute bounds
how long a client keeps a stale list after the owner flips the switch, is corrected to say that.

**Off writes nothing (round 1, P3-3).** A refused request writes no Ledger row, no
`protocol.seen.tervin-mcp` and nothing else: a disabled surface supplied no facts, and recording
its refusals would keep writing to a database the person told it to stop using. `record`
(`:342-373`) is not reused, since it would seal `Outcome::Ok` and `Gate::Ungated` for a refusal.

**A switch that cannot be read is off (round 1, P3-6).** `enabled` (`:376-381`) already turns a
failed read into off and accepts only the exact value `on`; it is kept, and no earlier "on" is
ever remembered as a fallback. "Switched off" means a committed change observed when a request is
admitted; a call already admitted when the person switches off is not cancelled.

**The bound (round 1, P3-4).** `serve` (`:501-528`) reads each line with
`take(MAX_LINE_BYTES + 1)` and `read_until(b'\n')`, matching `ctl.rs:531-555` exactly: raw bytes
counted with the newline, at most `MAX_LINE_BYTES` accepted, refused on reading byte
`MAX_LINE_BYTES + 1`. The refusal is one JSON-RPC error, code `-32600`, `id: null` (the line was
never parsed), message naming the bound; it is flushed, the tail is not drained, and `serve`
returns an `InvalidData` error naming the bound, so `tervin mcp` exits failed with that sentence on
stderr. `MAX_LINE_BYTES` is a constant of `mcp_server.rs`'s own, 1 MiB, with its own reason: a
ceiling on what an unterminated client can make this process buffer, not a payload requirement,
since the parser also accepts arbitrary whitespace, string ids and metadata, and a real request is
hundreds of bytes. `ctl.rs`'s constant keeps its command-line reason.

**Bytes that are not UTF-8 (round 1, P3-5).** A bounded line ending in a newline has kept its
framing, so a line that is not UTF-8 is answered with one `-32700`, `id: null`, and the session
carries on, as a line that is not JSON already does. The check is strict (`std::str::from_utf8`),
never `ctl`'s lossy decoding, which could turn malformed bytes inside a JSON string into an
accepted request. A real read or write error still ends the session.

**What does not change.** The tools, their answers, the dual-era handling, `run_subcommand`'s
refusal to start while off (`:541-583`), and `ctl.rs`.

**Tests (T062).** Over a real `UnixStream::pair()` with `serve` on a thread and a real SQLite file,
each refusal asserting an unchanged Ledger (row count and head hash) and an unchanged `SEEN_KEY`
beside the error and the absence of any tool data: round 1's three-line modern sequence; every
supported method in both eras while off, and the modern `ping` still `-32601`; a notification
while off; a switch made unreadable through a second connection; the exact bound and one byte
over; an unterminated line with the client's write side held open until the answer and `serve`'s
return are both observed; and `FF 0A` followed by a legacy `ping`.

### 4. shell-hooks: neither a directory name nor a host name can write a prompt mark (US8.1; T072 to T076)

*Round 1 NO-GO (`reviews/shell-hooks-review-round1.md`): two P2, five P3. Amended as worded;
nothing deferred but a nushell takeover the review called unnecessary (D7). Round 2:
`2026-11-16-037-review-brief-shell-hooks-round2.txt`.*

**The wire format does not change.** OSC 7 stays `ESC ] 7 ; file://<host><path> BEL`. The path is
percent-encoded, which is what the `file://` form already means and what `parse_osc7` already
decodes (`signals.rs:311-326`, `percent_decode` at `:897-914`), and the host is either the name the
shell has or the literal `localhost` the hooks already write when it is unset. No sequence is added,
none is renamed, OSC 133 and OSC 7373 are untouched, and neither the parser nor `remote_host`
(`:342`) changes. A hook from before this change (on a remote host, say) still reads exactly as it
does today. What changes is which bytes the four hooks put between `file://` and BEL.

**The path (round 1, P3-3, P3-4).** `tervin.zsh:24`, `tervin.bash:30`, `tervin.fish:23` and
`tervin.ps1:27-33` percent-encode every byte of the working directory outside `A-Za-z0-9/._~-`,
with the shell's own builtins and no subprocess or subshell anywhere in the cwd report:
- **zsh and bash.** One function, `__tervin_url_encode`, with `local LC_ALL=C` as its own
  assignment before any length, slice or ordinal operation, so a multi-byte character is encoded
  byte by byte (round 1 measured this in bash 3.2.57 and zsh 5.9, and the caller's locale was
  restored after). It returns through a variable, `__tervin_encoded`, never `$(...)`, which
  forks even when the function holds only builtins. A path with no unsafe byte is returned as
  it is at once; otherwise maximal safe runs are copied whole and only unsafe bytes are formatted.
  bash formats a byte with `printf -v` (present since bash 3.1; macOS ships 3.2.57) after
  normalising its ordinal with `& 255`, because `printf '%02X' "'$c"` on a byte above `0x7F`
  gives `FFFFFFFFFFFFFFC3` there; zsh uses its own arithmetic or `printf -v` likewise.
- **fish.** `string escape --style=url -- $PWD`, whose safe set is exactly the one above,
  including `/` (round 1 read fish 4.0.2's source). The `hostname` command the hook runs every
  prompt today (`tervin.fish:23`) is replaced by fish's `$hostname` variable.
- **PowerShell.** `[Text.Encoding]::UTF8.GetBytes($p)` once over the whole string, so a surrogate
  pair stays one character, then each byte outside the ASCII safe set is written `%XX`. The hook
  already uses this conversion for base64 (`tervin.ps1:24`).

The distinguishing inputs, which the tests carry: `é` must be `%C3%A9` (a character-wise encoder
gives `%E9`, which Tervin decodes to U+FFFD), and `😀` catches a UTF-16 code-unit encoder.
"No subprocess per prompt" means the whole cwd report, host included.

**The host (round 1, P2-1).** Today a person, or anything that sets `HOST` in zsh or `HOSTNAME` in
bash, can put BEL and a prompt mark in the host, and round 1 reproduced it in both shells. A path
encoder cannot fix it, since it keeps `/`, which moves the host and path boundary. So the hooks
validate rather than encode: the host is written only when it is non-empty and every byte is in
`A-Za-z0-9._-`; anything else is written as `localhost`, the value the hooks already write when the
variable is unset. That needs no parser change, because no `%` can reach `remote_host`, which
compares the text undecoded (`signals.rs:342`). fish's `$hostname` (set by fish) and PowerShell's
`GetHostName()` (the system's) are validated the same way. **The limit
this leaves, said in `SECURITY.md`:** a remote shell whose host name falls outside that set reports
its directory as local, exactly as a remote shell with the variable unset does today.

**Exact round trips are claimed for UTF-8 paths only (round 1, P2-2).** `percent_decode` gathers
bytes and then decodes them with `String::from_utf8_lossy` (`signals.rs:914`), and
`ShellSignal::Cwd` holds a `String` (`:47`), so a path byte that is not part of valid UTF-8 is
recorded as U+FFFD: `/tmp/x\xFF` is reported as `/tmp/x%FF` and recorded as `/tmp/x\u{FFFD}`.
That is today's *decoder's* behaviour, not today's raw hook's (round 2, P3): today the hook writes the
raw `0xFF`, `parse_osc7` rejects the payload at its UTF-8 check, and no `Cwd` is produced at all;
after encoding, `/tmp/x%FF` passes that check and is recorded with U+FFFD. Recording the byte itself
is a representation change across every reader of a working directory, which this story does not
make. `SECURITY.md` and the hook comments say it, and
a unit test in `signals.rs` pins it so the sentence has evidence. **PowerShell's is narrower still
(code review round 1, P3).** Its hook writes every `\` in the provider path as `/` before encoding
(`tervin.ps1:57`), a normalization this story keeps, so a path holding a literal U+005C is recorded
with `/` in its place; the exact round trip holds there only for a path with no backslash.

**What this closes and what it does not.** It closes the four hooks' own OSC 7 as a route for a
directory name or a host name to write a mark. It does not close: a program in the pane writing the
same bytes, which `SECURITY.md` already says (`e3fb4a1`); a prompt theme or any other program that
writes the directory raw into the stream, a window title for instance, which is the same limit;
PowerShell's `$global:LASTEXITCODE`, which the hook copies into OSC 133 D without checking it is a
number (`tervin.ps1:46`, `:54`) and which a script can assign, so the hook and `SECURITY.md` make
no claim that the PowerShell status field is always numeric (round 1, P3-5), and which can also be
stale: after a native command exits 7, a later successful cmdlet leaves it at 7 and the hook reports
`133;D;7` for that later entry (round 2, P3), so the hook's header no longer says Blocks are exact;
and nushell, below.

**nushell (round 1, P3-6).** Tervin does not take over nushell's OSC 7 and does not turn nushell's
title off (D7). T076 records what the installed nushell actually writes, the full stream rather
than OSC 7 alone, and `SECURITY.md` says what it saw, with the version. What round 1 read in
nushell 0.114.1's source, and what T076 is expected to see: its OSC 7 encodes control bytes and
non-ASCII but not a literal `%`, so `/tmp/%41` is recorded as `/tmp/A`; and with its OSC 2 title
on, nushell writes the directory raw into the title, so a directory named with BEL and a prompt
mark writes the mark through the title even though its OSC 7 is encoded.

**What the tests claim (round 1, P3-7).** They observe signals and claim signals. Round 1 noted
that an ordinary `cd` reports its own completion before the hook reports the directory, and the
Block builder only finishes a command already open (`builder.rs:648`), so a forged `D;0` after a
`cd` is not, by itself, a Block whose status was overwritten; the tests are named for the signal
and no sentence claims the Block consequence without its own reproduction. The `real_shells.rs`
helper stops at the first new completion when its drain is zero (`real_shells.rs:353`), before the
directory report that follows it, so T072 collects through the prompt drawn after the command and
its trailing signals. Directory names are made with escaped shell expressions, not raw control
bytes typed through the PTY, under a controlled prompt, so what is measured is the hook.

### 5. stores: what retention keeps, how a migration locks, and a long Thread (US9.1, US9.2, US9.4; T079, T081 to T085, T112, T113)

*Round 1 NO-GO on all three parts (`reviews/stores-review-round1.md`). After it: part A's Block
pruning is withdrawn because its premise was a document defect (D3) and audit aging is deferred
(D4); part B meets the required changes, with the "both succeed" claim narrowed (D5); part C plans
only the newest-page loading and its coverage line and defers the rest with T087 (D6). Round 2:
`2026-11-16-037-review-brief-stores-round2.txt`, all three parts.*

**A, retention: Blocks are kept, and the copy that said otherwise is corrected (round 1, A1).**
Round 1 accepted keeping Blocks permanently, which is what the code does on purpose (`prune_events`'s
doc, `block-engine/src/store.rs:1397-1402`), and named `docs/ARCHITECTURE.md`'s sentence that the
retention setting governs a notebook output's lifetime as the defect. That sentence is corrected
(`809d0a1`). One more place says it: the notebook's unresolved-run copy offers "It may have passed
the history retention setting" as a reason (`ui/src/components/Notebook.tsx:910-913`), which no
retention window can now be. T081 removes that clause and keeps the rest: the Block is not in this
machine's history, and the run may have happened on another machine and arrived with the file.
No store code, no prune, no Settings hint change: `settings.retention.hint` already says the window
prunes agent transcripts and saved output (`strings.ts:1840-1841`), which is true. What is said
instead of pruned: the Blocks store and its spill files grow with every command, by policy, and
`docs/ARCHITECTURE.md` now says so. Audit aging is deferred (D4): round 1 showed that aging an
`audit` row can change the gate a later Run is sealed with when another process still holds that
decision for an unfinished command (A2), and that an aged audit list reads "Nothing recorded yet"
under an "Append-only" hint (A3); the coordinating session's condition for keeping it, that no
decision an unfinished execution needs is aged across processes, cannot be met without state shared
between processes that does not exist (an origin lives in one process's memory, `origin.rs:164-188`,
and no time margin bounds how long a command runs).

**B, migrations: one lock, the version read under it, and a named failure (round 1, B1 to B4).**
Both `migrate` functions take their transaction with `TransactionBehavior::Immediate`, so a second
opener waits for the first rather than reading a stamp the first is about to change. Under that
lock each reads the stamp again and rejects a future one before any schema or data statement (B1:
an older build that passed the early check while a newer one migrated must not run its batch and
stamp the file back). The early, unlocked `refuse_a_future_schema` stays as well. The two stores
keep their own orders, because each order has a reason that still holds:
- **workspace** (`block-engine/src/store.rs:251-599`): lock; reject a future stamp; read `from`
  before the batch, which erases the evidence of what the file was; the batch; `add_missing_columns`
  and the three indexes; `reindex_annotations`; the numbered steps when `from` is behind; the stamp
  when it changed; commit. **On a current file this maintenance still runs, under the lock** (B2):
  block-engine adds objects without a version step and its rebuild of `annotations_fts` repairs a
  duplicate left by today's race, so an opener that found the stamp current cannot skip it. It
  skips only the numbered steps and the restamp. The batch is transaction-safe: round 1 ran its 35
  statements, FTS5 tables included, inside `BEGIN IMMEDIATE` and rolled them back cleanly;
  `journal_mode` stays in `configure`.
- **board** (`tervin-work/src/store.rs:668` onward): the unlocked "already current, return" stays as
  a fast path that writes nothing; otherwise lock; reject a future stamp; return if current; read
  `from`; the steps **before** the batch, for the reason written at `:694-709` (the batch's indexes
  need the columns the steps add); the stamp; commit.

**Waiting and failing (round 1, B3).** No fixed wait can promise that a second opener succeeds
against a migration of unbounded length, so this part no longer claims that both opens succeed
(D5). The lock waits as long as the connection's busy timeout, the five seconds both `configure`
functions already set (`block-engine` `:233-241`, `tervin-work` `:646-660`), with no new constant and
no retry loop. Past it, `BEGIN IMMEDIATE` returns `SQLITE_BUSY` before any statement has run, and
`migrate` turns that into a named error, "Another connection is writing to this database ({path});
nothing was changed. Open it again when that finishes.", rather than a bare SQLite busy. It names a
connection rather than a Tervin process, because SQLite cannot say whose it is, and it says writing
rather than migrating, because an ordinary write holds the same lock (round 2, B5). Where a
person sees it: `tervin mcp` prints it and exits failed, which its client reports; the app's launch
returns it through `AppState::with_terminals` to `main.rs`, which prints it and exits 1, the path
every database open failure takes today, and which a launch from the Finder does not show. A window
for a failed launch is not this story's (D5). This is no regression: a second opener today meets the
same five seconds on its first write, without the lock that makes the wait mean anything.

**Tests (round 1, B4).** Deterministic first, then stress. Each is a real file and real connections,
and each test that waits sets a short busy timeout on its own connection before calling `migrate`, as
`migrate` already takes `steps` so its tests can reach what production cannot.
- A lock wait: a third connection holds `BEGIN IMMEDIATE`; an opener on a thread waits, the holder
  commits, the opener succeeds and ran its work once.
- A future stamp committed while an opener waits: the holder stamps `SCHEMA_VERSION + 1` and
  commits; the waiting opener refuses it, and the stamp stays `SCHEMA_VERSION + 1`.
- Busy past the bound: the opener fails with the named error, and the file's schema and stamp are as
  they were.
- Current-file maintenance: a current workspace file with one annotation and two `annotations_fts`
  rows for it is opened; afterwards each annotation id has exactly one index row and its text
  matches (grouped by id, not a total count).
- The workspace's real schema-1 shape (attribution columns `task_id` and `spec_hash` missing; its
  `UPGRADES` is empty, `:79`), opened by two connections at once: the columns and the three indexes
  exist once, and the stamp is current.
- The board one version behind, opened by two connections at once, asserting on the column or row
  the step adds.
- The barrier-released twenty-round runs stay as stress coverage, named as such and not as the proof.

*Round 2 NO-GO on part C (`reviews/stores-review-round2.md`): C1, C2 and C4 still open, four new
P2 (C6, six readers acquire false statements on a tail; C7, the newest page need not hold the latest
state; C8, opening metadata must take precedence over later same-kind events; C9, one connection
hold is not one cross-process snapshot) and a P3 (C10). Deferred whole after round 2 (D8). The text
below is kept as round 2's subject for whoever takes it up, with those findings as its start.*

**C, a long Thread: a recorded Thread opens on its newest events, and says how much it shows (round
1, C2 and C4's coverage half; the rest is D6).** Today `thread_events` (`commands.rs:5292-5306`) reads
`read_thread_events` (`block-engine/src/store.rs:2981-3002`), `ORDER BY rowid ASC LIMIT ?`, and the
window asks for 5000 (`store.ts:7502`), so a recorded Thread of 6001 events opens on events 1 to 5000
and derives its state from that prefix (finding 16). The cap, the cursor, semantic summaries and
bounded browsing need decisions about the 45 places that read a Thread's events (round 1, C1), so
they are deferred with T087 (D6), and this part changes only what opening a recorded Thread reads:
- **A new store read, not a changed one.** `Store::thread_events_newest(thread_id, limit)` selects
  `ORDER BY rowid DESC LIMIT ?` and reverses the page into chronological order, and returns with it,
  from one hold of the connection as `thread_events_counted` does (`:1498-1511`): the rows read, the
  rows stored for that Thread now, and the Thread's opening events (its first `thread.started` and
  first `user.prompted`, found by `kind` in insertion order, at most two rows, and only when they are
  older than the page). `read_thread_events` and every reader of it keep oldest-first: the handoff
  says its bounded read is built from the oldest events (`commands.rs:5359-5373`), and round 1 said
  not to reverse the shared reader under it; `ctl` and the plan lookup are unchanged too.
- **`thread_events` keeps its name and its two arguments; its answer changes shape** (area 4):
  `{ events, rowsRead, stored, opening }` in place of a bare list. One caller in `ui/src`
  (`api.threadEvents`, `store.ts:7502`), plus test mocks (`useledger.test.ts`, `app.link.dom.test.tsx`,
  `threadpane.route.dom.test.tsx`, `search.filters.dom.test.tsx`, `search.universal.dom.test.tsx`,
  `tests/e2e/agents.ts`). `ipc.registered.test.ts` stays green: the name has its caller.
- **`openStoredThread` (`store.ts:7495-7545`)** takes `events` from the newest page, so `state`
  (`lastThreadState`) is now the Thread's latest; it takes the title, the runtime and the pane from
  the opening events when the page does not hold them, because a newest page of a long Thread does
  not start at `thread.started`, and a pane session that lost its `pane_id` would be drawn as one it
  is not. A failed read pushes a notice naming the failure and leaves the Thread unopened, so opening
  it again is the retry; today the rejection is unhandled.
- **The coverage line.** The Thread view keeps `{ rowsRead, decoded, stored }` for a recorded
  Thread, and the Thread panel draws, above the first event, only what is true of them:
  `rowsRead < stored`: "Showing the newest {decoded} of the {stored} events this machine holds for
  this Thread. Earlier ones are not loaded." `decoded < rowsRead`: "{n} stored events could not be
  read and are not shown." Neither line says why earlier events might be missing from the store,
  because retention and forgetting cannot be told apart from here, and neither claims the stored
  count is the Thread's whole life. Nothing is drawn when the page is the whole stored Thread and
  every row decoded.
- **What it does not change, and why that is not a regression.** The 45 readers read whatever list
  the Thread holds; for a recorded Thread of 5000 events or fewer that list is identical to today's.
  For a longer one, today's readers already draw from a partial list (the oldest 5000: a stale
  state, the latest plan and cost missing); they now draw from the newest 5000 (the start, the
  earliest refusals and the first cost baseline missing). Surfaces other than the panel do not say
  so; that is D6, with T087. Live Threads in this window are not re-read (`openStoredThread` returns
  early for a Thread that already holds events), so nothing here touches the live path.
- **Tests.** Round 1's input exactly: a stored Thread of 6001 events whose last is a failure opens
  on events 1002 to 6001, in order, in state failed, titled from its first prompt, with its pane id,
  and the panel says it shows the newest 5000 of 6001. Tied timestamps: events sharing one `ts` keep
  insertion order across the page. Unreadable rows: a page holding undecodable rows counts them and
  the panel says how many. A short Thread: nothing is drawn. And a handoff still reads oldest-first.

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
that promised that nothing runs is to state the limited contract instead: the text is typed at the
prompt, no Return is sent with it, and the shell's key bindings apply. `CLAUDE.md`'s "Enter
fills the pane and does not run" stays as written, since it is about the bytes Tervin sends. Round
5 asks D and the P3.
**Round 5 (2026-11-17).** D CLOSED. The P3 stayed open as finding 2: round 4's sweep was not
complete. Saved Commands' parameter form still said "It will be typed into the pane, not run.", and
comments in the pickers and their tests, five test names, the External control hint, `ctl.rs`'s `send-text`
documentation and audit row, and the `--submit` sentences in `docs/AGENTS.md` and `SECURITY.md`
still promised an outcome.
Each now says what Tervin sends, and `ui/src/design/wording.test.ts` refuses "not run", "unrun" and
round 5's other phrases in drawn text and holds the parameter form's footer as a row of its own.
Finding 1, a P2, is in `lib/steprunner.ts` rather than on this path: a stale paste mode changes a
consented multi-line submission. It is tracked in #223 and does not hold this branch. Round 6 asks
only whether finding 2 is closed.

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

## Deferred (2026-11-16, after review rounds 1 and 2)

Each entry is a part of this spec taken out under decision 1 ("Round 1 of the seven reviews"),
with the round 1 finding that took it out. A deferred task in tasks.md names its entry. Nothing here
is closed: each is a known gap, and where the finding is a defect in today's code rather than in a
design, T108 carries it into `docs/superpowers/plans/2026-11-14-open-work-issues.md`.

The entries are numbered by when they were decided, not by surface: D1 and D2 are approvals, D3 to
D6 are stores, D7 is the shell hooks, D8, decided after round 2, is stores again, and D9, decided
after edit-and-run's round 3, is edit-and-run. The MCP server took nothing out.

- **D1. The ledger's anchored head** (US5.2 as first written; T050, T051 and owner question Q2,
  T052, T053; Q6). Approvals round 1, part B: P2, an unconditional anchor write after each append
  erases the evidence of a tail cut once one more row is appended (cut 41 to 50, append, and the
  anchor reads `(41, H41′)`); P2, append, anchor publication and verification need one protocol
  across the app and `tervin mcp`, which both append (the anchor can go backwards; a verify can
  read rows before an append and the anchor after it and report a truncation that did not happen);
  P2, `write_private` follows a link at the destination name by design, so an anchor path planted
  as a link to `agents.toml` would be overwritten; P3, `seal.ts` and `useRuns.ts` were missing from
  the readers and an anchor needs an explicit status. Meeting them is a cross-process lock around
  the append, an anchor-specific writer and a new result shape, on the ledger's seal; decision 4
  defers that rather than plan it with the cross-process questions open. Kept instead: plan.md part
  2's narrowed B, which says the limit in three places and changes no seal code (T111). **Found by
  the same review in today's code** (interleaving 2): `append_run` reads the tail outside any
  write transaction and its doc says there is "exactly one writer process"
  (`block-engine/src/store.rs:1895-1925`), which `tervin mcp` falsifies, so two appends at once
  can choose the same `seq` and the unique constraint refuses one, losing that recording. Not
  fixed here: it changes the ledger's append, which needs its own plan and review. T108.
- **D2. A reverted or staged hunk bound to the hunk that was shown** (US5.3; T054 to T057).
  Approvals round 1, part C: P2, the patch carries the file's whole header, so a mode change made
  after the diff was drawn is staged or reverted with the hunk (`model.rs:201`, `diff.rs:58`); P2,
  `git apply` may place a hunk at another occurrence of the same lines after the selection is
  re-checked (`lib.rs:817`), so the claim needs an apply that checks the preimage at the shown
  position and refuses to move; P2, the parser drops a line's CR before anything could hash it
  (`diff.rs:17`, `str::lines()`), and the rebuilt patch writes LF; P3, the canonical header and a
  vanished diff. Meeting them is a byte-preserving parser and a position-pinned apply that Tervin
  performs itself, a new write path into the working tree and the index; decision 1 takes the part
  out rather than plan that. Selection stays positional, as today, with its limit. **Found by the
  same review in today's code**, independent of this spec: with index `old\n` and working copy
  `new\r\n`, staging the hunk writes `new\n` into the index (round 1's precondition, which round 2
  asked to keep: not a claim that every CRLF preimage stages after the CR is dropped), and a mode
  change made after drawing is staged or reverted with the hunk. Issue #209; T108.
- **D3. Pruning Blocks, their search rows and spill files** (US9.1 as first written; T078's Block
  tests, T080's `prune_blocks`). Stores round 1, A1: keeping Blocks is a stated policy
  (`block-engine/src/store.rs:1397-1402`), the review would accept it, and the conflicting sentence
  was in `docs/ARCHITECTURE.md`. Withdrawn rather than postponed: the premise was a document defect,
  corrected in `809d0a1`, and the notebook copy follows in T081. The cost, said in the document: the
  Blocks store and its spill files grow with every command.
- **D4. Aging the `audit` table** (US9.1; T077 and owner question Q3, T078's audit test, T080's
  `prune_audit`, T081's audit copy). Stores round 1: A2 (P2), a decision an unfinished command still
  needs can be aged by another process's launch prune, and the Run sealed when the command finishes
  then says `Ungated` (`ledger.rs:161`, `store.rs:2022`, `RunTrace.tsx:21`); A3 (P2), an aged audit
  list reads "Nothing recorded yet" under an "Append-only" hint (`rules.tsx:188`, `strings.ts:1864`).
  Decision 2's condition, that no decision an unfinished execution needs is aged, across processes,
  needs every process's in-flight origins (`origin.rs:164-188`, in one process's memory) to be
  visible to every other, which nothing provides, and no time margin bounds a command's length. So
  `audit` keeps growing, which is today's behaviour and which no document claims otherwise.
- **D5. "Both opens succeed", and a window for a failed launch** (US9.2 AS2 as first written).
  Stores round 1, B3: no fixed wait guarantees a second opener succeeds against a migration of
  unbounded length. The claim kept is narrower: a second opener never half-migrates, never runs a
  step twice, never leaves an annotation indexed twice (two successful opens rebuild the index
  twice, one after the other, which is deliberate; round 2, B6), never stamps a newer file back, and,
  if the
  lock outlasts its wait, fails with a named error having changed nothing. Where that error reaches a
  person is the existing open-failure path (`tervin mcp`'s stderr; the app's `main.rs`, which a
  Finder launch does not show); a window that says why a launch failed is a separate change to the
  launch path for every open failure, not this story's.
- **D6. The cap on a live Thread's events, the cursor, and what goes with them** (US9.4; T086's
  first half, T087, T089 to T091). Stores round 1: C1 (P2), dropping events changes what the plan,
  cost, duration, Fleet, refusal and panel readers say, so a cap needs bounded summaries and
  migrated readers across the 45 reads; C2's cursor half (a Thread-scoped anchor resolved to its
  `rowid` in the read, with an expired-anchor answer, because `INSERT OR REPLACE` renumbers rows);
  C3 (P2), bounded browsing that does not replay old pages through the live reducer; C4's paging
  half (an expired anchor, a page pruned while browsing, live events emitted before they are
  stored); C5 (P3), scrolling once length is constant. Decision 3 defers all of it with T087. Kept:
  the newest page and its coverage line (T112, T113). What D6 leaves: a live Thread's list still
  grows without bound while it runs, and surfaces other than the panel do not say when a recorded
  Thread's list is partial.
- **D7. Taking over nushell's OSC 7, or turning its OSC 2 title off** (shell-hooks round 1, P3-6).
  Not taken. Round 1 called the takeover unnecessary for a four-hook change, and noted it would
  not close the title route anyway; turning the title off would change how nushell behaves in a
  Tervin pane beyond what this story is about. What stays: T076 records what the installed nushell
  writes, title included, and `SECURITY.md` says it as a known limit with the version. *After round
  2: nushell is not installed where this is built, so the test returns early and `SECURITY.md` says
  what round 1 read in nushell 0.114.1's source, not an observed version.*
- **D8. Opening a recorded Thread on its newest events, and its coverage line** (US9.4 as narrowed
  after round 1; T112, T113). Stores round 2, part C: C6 (P2), six readers acquire new false
  statements on a tail (Agents' cost and duration, Fleet, the Specs refusals, `threadsAwaitingPlan`,
  the panel's reasoning sentence); C7 (P2), the newest page need not hold the latest state-bearing
  event, so opening defaults to `completed`; C8 (P2), opening metadata must take precedence over a
  later event of the same kind; C9 (P2), one hold of one connection is not one snapshot across
  processes; C10 (P3), `kind` plus rowid finds the earliest retained occurrence, not the original.
  The third design on that surface; decision 3 after round 2 defers it with T087 rather than plan a
  fourth. What stays is today's behaviour, written in spec.md's "Not claimed": a recorded Thread
  opens on its oldest 5000 events and derives its state, plan and cost from that prefix. The plan
  lookup that reads the same oldest-first page is issue #211. *Settled 2026-12-22 (#138), same
  place.*
- **D9. "Edit and run" settles the request it replaced** (US4.2; T042 to T045, T110). **The
  coordinating session's decision, recorded as its own, on 2026-11-17**, after edit-and-run round 3
  said NO-GO (`reviews/edit-and-run-review-round3.md`). The reason: three design rounds, each
  finding new state races between an answer, a refresh and the next request, and no design has
  reached GO. Round 3's: P2, another answer (through a macOS notification or the menu) overwrites
  the shared `lastApprovalAnswer` while A's refresh is awaited, so A's handler never establishes
  A's settled state (finding 1); P2, Close exposes a B another window already answered, which then
  answers `unknown` with no way past it (finding 2); P2, the sheet's footer still promises a Ledger
  row the held denial does not write (finding 3); P3, "is written" for an audit write whose result
  is discarded (finding 4); P3, the settled action keeps its future-execution captions (finding 5).
  Deferring changes nothing today: the `ReEvaluate` arm writes no audit row and releases no hold
  (`commands.rs:3029-3031`), and the sheet reads `re_evaluate` through `NOT_CONFIRMED`. What that
  leaves is said in spec.md's "Not claimed". **It unblocks with** a design that holds one
  invocation's host answer across a refresh (`resolveApproval` returning its own answer, or the
  answer kept by request id before the refresh is awaited, and never read back from the shared
  slot), re-planned from round 3's five findings. Part 1 above is kept as round 3 read it, as that
  re-plan's start. *Settled 2026-12-22 (#138): `specs/feat-boundary-037/plan.md` part 2.*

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
crates/tervin-app/src/commands.rs       # US2 (in flux); US4.2 resolve_request; US5.3 git_apply_hunks
                                        # (deferred, D2); US9.4 thread_events
crates/tervin-app/src/state.rs          # US4.2: the other ResolveResult match; US9.1: retention call
crates/tervin-app/src/work.rs           # US6.1: preview_launch; FR-002: replace_file
crates/tervin-app/src/mcp_server.rs     # US6.2, US6.3
crates/tervin-app/src/tasks.rs          # US9.1: prune_history (D3, D4: unchanged)
ui/src/components/Notebook.tsx          # US9.1: the unresolved-run copy (T081)
ui/src/components/ThreadPanel.tsx       # US9.4: the coverage line (T113)
crates/tervin-app/tests/nothing_leaves_this_machine.rs   # US6.1
crates/block-engine/src/run.rs          # US5.2: verify, Verification (deferred, D1: unchanged)
crates/block-engine/src/store.rs        # US5.2: a test pinning a tail cut; US9.1: prune; US9.2: migrate
crates/tervin-work/src/store.rs         # US9.2: migrate
crates/git-service/src/model.rs         # US5.3: selection by header and content (deferred, D2)
crates/terminal-core/src/pty.rs         # US7.1: a writer per pane; US7.4: the child mutex
crates/terminal-core/src/registry.rs    # US7.4: close
crates/terminal-core/src/daemon/{protocol,client,server}.rs   # US7.3
crates/shell-integration/assets/tervin.{zsh,bash,fish,ps1}    # US8.1
ui/src/components/{CompletionMenu,FileExplorer,DirectoryJump,TerminalPane,CommandPalette}.tsx
ui/src/surfaces/review/useChanges.ts    # US5.3 (deferred, D2)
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
| ~~A file holding the ledger's head~~ | Deferred after round 1 (D1); nothing is added | The narrowed US5.2 says the limit instead |
| A writer thread per pane | `write_all` to a PTY whose program is not reading blocks the caller, and the caller is the daemon connection's only thread | A non-blocking master changes the read side too, which the OSC scanner and the sync hold are written against |
