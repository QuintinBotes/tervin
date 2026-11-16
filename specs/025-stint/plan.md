# Implementation Plan: Stint as a read-only neighbour

**Branch**: `025-stint` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/025-stint/spec.md`, checked against the tree at `2336885` and against Stint's
repository (`QuintinBotes/stint`) at `ac1ab78` on `main`, read through `gh api` only.

## Summary

Tervin reads a project's Stint daemon and writes nothing to it. A new
`crates/tervin-app/src/stint.rs` finds the daemon from `.stint/cache/daemon.json` (never reading the
token), makes bare `GET`s to fixed `/api/...` paths on the loopback port it names with a 2 s timeout,
holds one `/api/stream` connection per project, and answers four commands: `stint_status`,
`stint_tasks`, `stint_task_questions`, `stint_packet_bundle`. The Board draws Stint's tasks as foreign
cards that cannot be dragged, launched or edited (US1). A Stint packet becomes a launch modal's
prompt through `ContextBundle::from_stint`, which spec 028 already built (US2). Stint's open sharpen
questions reach spec 001 and 032's open-question row, and Resolve fills `stint answer ...` into the
focused pane without a carriage return (US3).

The packet mapping, the largest piece of the spec as written, is built. What remains is the reader,
the stream, the column map and three interface slots, all of which wait on spec 048's Board and
Settings.

Protected, each covered by one `review-gate.md` (T002): a new outbound site (`reqwest` in
`tervin-app`, loopback only), the four new IPC commands and the new `stint://tasks` window event. No
SQLite schema, Ledger, Rules or shell hook is touched.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Board, the launch modal
and Settings.

**Primary Dependencies**: `reqwest` 0.12 added to `crates/tervin-app/Cargo.toml` with the features
`agent-runtime` already builds it with (`crates/agent-runtime/Cargo.toml:37`: `json`, `stream`,
`rustls-tls`, `http2`), so `Cargo.lock` gains no crate.

**Storage**: none. Foreign cards live in `useBoard.ts` state, keyed `stint:<id>` (FR-004).

**Testing**: a new `crates/tervin-app/tests/stint_reader.rs` serving Stint's shapes from a
hand-written HTTP/1.1 server with chunked SSE (the `crates/agent-runtime/tests/local_model.rs`
pattern), logging every request's method and path; the vendored packets already in
`crates/agent-runtime/tests/fixtures/stint/`; `ui/src/lib/stint.test.ts`; Board and Settings dom
tests; `crates/tervin-app/tests/stint_live.rs` behind `TERVIN_LIVE_STINT=1`.

**Constraints**: GET only; only the fixed `/api/...` paths; loopback only, with no proxy; a 2 s
timeout; the token is never deserialised, logged or sent over IPC; a tracked `daemon.json` is not
read; no Ledger row for Tervin's own read (FR-010); nothing filled into a pane carries a carriage
return.

**Scale/Scope**: one new module, one new test binary and its live sibling, `lib.rs` registration,
`ui/src/lib/stint.ts`, edits to `useBoard.ts`, the 048 Board card, the launch modal and the Board
sync row, `SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/PERFORMANCE.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Stint's verification and outcome are drawn as Stint's; its status word is kept on the pill; an unknown word draws `paused` with the word; a replay-mode daemon is named as a replay; absence and unreachability each have a sentence. |
| II Real-thing testing | Pass, with a gap stated | A real HTTP server over a real socket with real chunked SSE; real temporary git repositories for the tracked-file check. The live test against a real `stint up` is written but could not be run: neither `stint` nor `bun` is installed (T027 writes it, T028 is blocked). |
| III Consent | Pass | No POST ever; `stint show` and `stint answer` are filled into a pane without a carriage return; a packet is shown in full in the launch modal before Launch. |
| IV Gate integrity | Pass with required review | New outbound site, four commands and one event: T002 before every `[REVIEW]` task. |
| VII One list | Pass | One total map from Stint's ten words in `ui/src/lib/stint.ts`; the packet mapping is 028's `from_stint` and is not copied. |
| VIII Smallest change | Pass | No storage, no schema, no mirrored Task; the reader reuses 028's mapping and spec 015's Board sync row. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: `ContextBundle::from_stint` (`crates/agent-runtime/src/handoff.rs:1595`)
with `ForeignPacket` (`:469`), `Observer::Foreign` (`:535`) and the hash check (`stint_digest`,
`stint_canonical`); the vendored `handoff-{killed,completed,capped}.json`, `handoff.schema.json`,
`packet-rendering.md` and `sealed-by-stint.json` in `crates/agent-runtime/tests/fixtures/stint/`
with `SOURCE` naming `9a72d30`; `RefusedBy { TervinRules, Runtime, Unattributed }` (`:168`);
`MAX_CARRIED_BRIEFING = 8_000` (`:113`); `thread_handoff` (`crates/tervin-app/src/commands.rs:5181`);
`task_list` (`crates/tervin-app/src/work.rs:1044`); `taskList` (`ui/src/lib/api.ts:5028`);
`generate_handler!` (`crates/tervin-app/src/lib.rs:1089`); `OUTBOUND` (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`);
`Gate::Ungated` on the MCP server's rows (`crates/tervin-app/src/mcp_server.rs:300`); `COLUMNS`
(`ui/src/lib/board.ts:130`); `TaskStatus` (`crates/tervin-work/src/status.rs:31`). No file under
`crates/` or `ui/src` names Stint outside `handoff.rs`.

### Stint's interface, as read

- Version: `DAEMON_VERSION = '0.1.0'` (`packages/daemon/src/app.ts:57`), tag `v0.1.0`, `main` at
  `ac1ab78` (2026-11-04). Neither `stint` nor `bun` is on the login shell's PATH on this machine
  (`zsh -lic 'command -v stint bun'` printed nothing), and no checkout is under
  `/Users/quintinbotes/Projects`. Nothing of Stint was run.
- Drift since the spec's `9a72d30`: seven commits. The read routes, the schemas (`task.ts`,
  `event.ts`, `questions.ts`, `handoff.schema.json`, `outcome.schema.json`) and `server.ts` are
  unchanged. `app.ts` gained a `run` context variable and one line in the auth middleware, which
  moves every line after 123 by seven: the host allowlist is now `:217-222`, the auth check
  `:227-230`, `/api/health` `:237-258`, `/api/tasks` `:260-286`. `routes/work.ts` moved by three:
  the handoff routes are `:125-139`. The decision route now records a run's token as that run; this
  spec never posts a decision, so nothing here changes.
- `GET /api/health` also answers `mode` (`'live'`, or `'replay'` with `replay: {title, recordedAt,
  live}` when a recording is loaded, `replayHealth`) and `startedAt`. The spec's field list omits both.
- `GET /api/health` awaits `modelHealth` and `localModels` (`packages/daemon/src/hosts.ts:15,83`),
  which probe each keyless configured host at 800 ms apiece, serially, cached for 30 s. A daemon
  with three unreachable local hosts can take longer than the 2 s the reader waits.
- `HandoffStore.names()` (`packages/core/src/store/runs.ts`) sorts `h<n>` numerically, so the last
  name is the latest packet; Tervin must not re-sort it as text.
- `GET /api/tasks/:id/handoffs/:name` serves `HandoffSchema.parse`'s output re-serialised, not the
  file's bytes. A stored key the schema does not name would not reach Tervin, and the hash Tervin
  recomputes would then differ. Not observed; recorded so a mismatch on a real daemon is read
  against this first.
- Any path outside `/api` is the web UI's fallback, which writes the daemon token into the HTML it
  serves (`app.ts:427-428`). The reader therefore requests only its fixed `/api/...` paths.

### Already built

- **US2's mapping** is built and tested by spec 028 T039 to T042: `from_stint` validates the fields
  against the vendored schema's `required` list, checks the hash in Stint's canonical form, keeps
  `stint-rules` as `Unattributed` with "refused by Stint rules:", draws verification as one
  `TestLine` with `Observer::Foreign { tool: "Stint's daemon" }`, and refuses an unread packet
  version. `docs/AGENTS.md` has the Stint paragraph (028 T042).
- **Nothing else**: no `stint.rs`, no commands, no `ui/src/lib/stint.ts`, no foreign card, no
  stream, no `reqwest` in `tervin-app`.

### Where the spec is wrong or stale

1. **The packet mapping is not this spec's work any more**; it is built as `from_stint`. US2 reduces
   to fetching the latest packet and handing its JSON to that function.
2. **Fixtures**: the spec puts the three example packets in `crates/tervin-app/tests/fixtures/stint/`;
   028 vendored them into `crates/agent-runtime/tests/fixtures/stint/`. They are read from there and
   not copied again.
3. **`CARRIED_BRIEFING` 4000** is now `MAX_CARRIED_BRIEFING = 8_000`.
4. **Line numbers**: `thread_handoff` is `commands.rs:5181` (not `:4925`); `generate_handler!` is
   `lib.rs:1089` (not `:1077`); `OUTBOUND` is `:189` (not `:168`); `taskList` is `api.ts:5028` (not
   `:4874`); `SECURITY.md`'s outbound table is the section at `:138` (not `:611`); ARCHITECTURE.md's
   "surfaces read on demand" paragraph is the section at `:2934`. Stint's own lines moved as above.
5. **The column map targets a Board that is being replaced.** FR-003 maps onto three columns
   (Backlog, In progress, Review and approval). Spec 048 T059 and T060 redraw the Board as four
   columns (To do, In progress, In review, Done) and draw no stat chips, so the stat-chip clause is
   moot and the map is re-targeted (T024, owner question).
6. **The card's parts the spec cites are Glow's.** `Kebab` with `disabledReason`, `Bar`, `Pill` and
   the role tile are retired by 048 T098. The foreign card is composed on 048's card, and the slots
   048 does not draw are listed in its `seen.md` (T025).
7. **Board sync is spec 015's row** (015 T025, after 048 phase 6), which is not built; Stint's clause
   waits on it.
8. **The open-question row is spec 032's component** (032 T036, T039 draw Stint's row and its
   Resolve fill through a planned `ui/src/components/OpenQuestion.tsx`, which does not exist). US3
   here supplies the host data and nothing drawn.
9. **FR-005 has no start or stop.** One stream "while the Board is mounted" needs a signal the four
   commands do not carry. This plan starts the stream on the first `stint_tasks` for a project root
   and ends it when the daemon goes, or when `stint_tasks` names another root; an unmounted Board
   leaves one idle loopback connection. T002 reviews that.
10. **The spec omits the replay mode and the slow health answer** (above). T005 tests both.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Foreign cards, their column, pill word, amber line, menu items and refusals | Board card (048 T060) | 4 |
| Continue from the latest packet | `LaunchModal` (048 T067) | 4 |
| Stint's Board sync clause | Settings, the Board sync row (spec 015 T025) | 6 |
| Open question rows with `source: stint` | Specs view inside Board (048 T061), through spec 032 T039 | 4 |

## Open questions

Each with this plan's default:

- **Q1 (carried decision 9, spec Decision 1)** Are Stint's answers copied into spec 032's decision
  record? Default: no; Stint records them and owns them. T022.
- **Q2 (spec Decision 2)** Foreign cards on by default where `daemon.json` exists? Default: on. T023.
- **Q3 (new)** Stint's ten words onto 048's four columns. Default: planned to To do; building and
  verifying to In progress; reviewing, in_review, awaiting_approval, approved and rejected to In
  review; done and abandoned draw no card, because 048's Done means Tervin merged it. T024.
- **Q4 (new)** The amber line, the menu's refused items and Stint's outcome bar have no slot on
  048's card. Default: composed, listed in 048's `seen.md`. T025.
- **Q5 (new)** A daemon in replay mode serves a recording's tasks. Default: draw them, and the Board
  sync clause and every foreign card's meta say "replay of a recording from <recordedAt>". T026.

## Project Structure

### Documentation (this feature)

```text
specs/025-stint/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/stint.rs              # NEW: discovery, the GET reader, the stream, four commands
crates/tervin-app/src/lib.rs                # registration in generate_handler!
crates/tervin-app/Cargo.toml                # reqwest, same features as agent-runtime's
crates/tervin-app/tests/stint_reader.rs     # NEW: fake daemon over a real socket
crates/tervin-app/tests/stint_live.rs       # NEW: TERVIN_LIVE_STINT=1 against a real stint up
crates/tervin-app/tests/fixtures/stint/     # NEW: outcome.json, questions.json, task status list, SOURCE
crates/tervin-app/tests/nothing_leaves_this_machine.rs   # the Site
ui/src/lib/stint.ts, ui/src/lib/api.ts, ui/src/lib/strings.ts
ui/src/surfaces/board/{useBoard.ts,BoardSurface.tsx,board.dom.test.tsx}
ui/src/components/LaunchModal.tsx, ui/src/surfaces/settings/
SECURITY.md, docs/ARCHITECTURE.md, docs/PERFORMANCE.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A long-lived SSE connection in the host | Stint's cards change with no Tervin action behind them | Polling `/api/tasks` would either be slow to show a change or hammer a daemon whose health route probes model hosts |
| `reqwest` in `tervin-app` | The reader belongs to the app, not to an agent runtime | Putting it in `agent-runtime` would make Stint an agent runtime, which it is not to Tervin |
