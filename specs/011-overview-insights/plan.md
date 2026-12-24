# Implementation Plan: Usage (was Insights), after the shadcn redesign

**Branch**: `spec-011-insights` (from `origin/redesign-shadcn`) | **Date**: 2026-11-16 | **Spec**: [spec.md](spec.md)

**Input**: spec.md as written on 2026-11-03 against the Glow design, re-read against the tree on
this branch after spec 048 (`specs/048-redesign-shadcn/`). The plan of 2026-11-14 is replaced by
this one; its tasks are mapped in tasks.md, "What became of the 2026-11-14 tasks".

## Summary

Spec 011 was written for two surfaces, Overview and Insights, and a stat strip on the Board. The
redesign removed Overview, removed the stat strip with the Glow system, and renamed Insights to
Usage, hidden under More until it is built. What is left of 011 is Usage.

This plan builds Usage in two halves, split at the review line, which is where the 2026-11-14
plan split Overview and Insights.

**Before any review.** Usage is drawn from what the window already holds and from one read that
already crosses IPC: this window's Threads, with the tokens and money each runtime reported in
its newest `cost.updated` and the per-turn token counts the window keeps (`costPoints`), and the
gate column of the newest runs in this machine's ledger (`ledger_recent`). It names on its own
face what it does not draw and why. With that, Usage leaves `UNBUILT`, loses `hidden`, gains a
keymap action with no default chord, and `UnbuiltSurface.tsx` is deleted with its last entry.

**After the review.** One command is new to the IPC surface, `insights_series`: verdict outcomes
and how long board gates waited, for the open project over the last 30 local days, read from the
board. T012 wrote `review-gate.md` and the review brief. Round 1 (2026-11-16) returned NO-GO, and
the command was narrowed in answer: cost and tokens per day, and approval wait from Thread
events, are **not computed**, because nothing stored today supports an exact figure for either
(`review-gate.md`, "What this command does not compute"). Every task that adds the command or
draws from it comes after a round records GO and is marked `[REVIEW]`.

No SQLite schema change in either database. No rules-engine, ledger-seal or shell-hook change.
No new IPC command or event before the review.

## What the redesign already decided

Read from `specs/048-redesign-shadcn/design/PROMPT.md` (the brief), `spec.md` decisions 2, 4 and
7, `tasks.md` T020, T021, T024 and T030, `seen.md` and `gaps.md`.

1. **Overview is removed** (brief, "Remove the top bar, the bottom status bar, and Overview";
   048 decision 4; T024 deleted the untracked `ui/src/surfaces/overview/`). The reason is the
   brief's goal, "a window where the terminal is the main thing and everything else is one step
   away": one sidebar with four places, and a fixed waiting slot at its top that is always
   present. Every section the 2026-11-14 Overview drew now has a home where the work is, and none
   of 011's Overview stories needs rebuilding:

   | Overview section (spec US3) | Where it is drawn now | Built by |
   |---|---|---|
   | Waiting on you | the sidebar's waiting slot, `design/tervin/WaitingBlock.tsx`, on every surface; Agents' Waiting on you group, answerable in place | 048 T020, phase 4 |
   | Running now | Agents' Running group | 048 phase 4 |
   | Gates open | Review (`gate_list`) | 048 plan, surface table |
   | Tasks per column | Board | 048 phase 4 |
   | Recent runs | History, Runs view (`ledger_recent`) | 048 T022 |
   | Repository | each pane's header, branch and folder | 048 phase 3 |
   | Knowledge | Diagnostics, File index and Background work cards (`path_index_status`, the task registry) | 048 T081 |
   | Recent verdicts | nowhere; it needed `verdict_recent`, which never existed | owner question T005 |

2. **Insights is Usage, under More, hidden until built** (brief, "Rename Insights to Usage";
   048 decision 2; "Usage is hidden until built (owner, 2026-11-15)", 048 T020 and T021). It
   carries `hidden: true` in `SURFACES` (`ui/src/App.tsx`), has no keymap action, no sidebar row
   and no palette row (`gaps.md`, Palette 3), and `UNBUILT` in
   `ui/src/components/UnbuiltSurface.tsx` holds it alone. The owner's rule is that it is offered
   once it is built, so building it removes the flag (CLAUDE.md, "building it is a component
   and the removal of one flag").
3. **There is no design for Usage.** The 048 design pack has no Usage screen
   (`design/screens/`), and the brief's only words about its content are the calm default:
   "Token use, cost, machine load, and tool versions are hidden by default. They can be turned
   on in Settings under Readouts or called from the command palette." The Glow artboard spec.md
   cites (D:1356-1368) is not authority any more. Usage is composed the way Diagnostics is
   (`design/tervin/Diagnostics.tsx`): a `PageHeader` and bordered sections on theme tokens, with
   `Empty` for an empty state and shadcn `Button`. No bar is drawn: without a design asking for
   one, a count in words is the honest and smaller form.
4. **The Board's stat strip is gone.** `design/screens/Board.html` draws no stat chips and
   nothing under `ui/src` draws one (`StatChip` left with Glow in 048 phase 8). User Story 4,
   FR-006 to FR-009 and the "Blocked" chip question are obsolete.
5. **The Glow vocabulary is deleted** (`tailwind-usage.test.ts`,
   `nothing_of_the_old_system_remains`). FR-005's `Section`, `Row` and `ProportionBar` composites
   and the `threadRow` lift are obsolete; `ui/src/components/ui` and `ui/src/design/tervin` are
   the vocabulary.
6. **The palette already says one cost figure honestly.** "Cost reported in this window"
   (`components/CommandPalette.tsx`, `show.cost`) is the design's "Cost today" made true: no
   runtime dates what it reports in a way the window keeps per day (`gaps.md`, Palette 4). Usage
   uses the same sentence and the same reader, `railCost` in `App.tsx`.

## What Usage draws without a new command

| Figure | Source | Drawn as | When absent |
|---|---|---|---|
| A row per agent in this window | `threads` in the store, each with a `cost.updated` among its events | title and runtime name | a Thread that reported nothing is not a row; with no row at all, an `Empty`: "No agent in this window has reported tokens or a cost" with the chord that starts a Thread |
| Reports | every `cost.updated` among the Thread's events, money-only ones included (round 4) | "N reports", and the newest one's own time | |
| Tokens | the newest report that carried a token field, its four fields summed (`railCost` on that one report, the rule on `CostSnapshot`), the breakdown in the cell's title | exact count, and that report's own time | "no tokens reported" (a runtime that priced the work without counting tokens) |
| Cost | the newest report that carried `total_cost_usd`, only what the runtime priced | `$x.xx`, and that report's own time | "no cost reported", never `$0.00` |
| A stored Thread read to the loader's cap | `readToCap`, set by `openStoredThread` when `thread_events` returns `STORED_THREAD_EVENTS` (5,000, the oldest first) | "These figures come from the first 5,000 events loaded; later events were not read, so a newer report may exist.", and its last report "the last loaded" rather than "the newest" (round 4) | || Cost in this window | the sum of the rows' `usd` | the palette's sentence: "$X reported by N of M agents in this window" and how many priced nothing | "No agent in this window has reported a cost." |
| Gate results | `ledger_recent(200)`, the `gate` column, one row per `LedgerGate` in `GATE_LABEL`'s words | "N of M", M being the runs read, and one sentence that a gate word this build does not know is read as Observed (issue #195, round 4) | each of the five is drawn at zero too, because the set is the vocabulary and not the data; an empty ledger is an `Empty` with the chord that opens a shell; a failed read is an `Empty` with a control that reads again and the host's words |
| Which runs | the count of rows returned against the 200 asked for | "All M runs in this machine's ledger", or "The newest 200 runs in this machine's ledger" when the page is full | |
| Verdict outcomes (after T017) | `insights_series`' `verdicts`, the open project's board, the last 30 local days | "N verdicts recorded in the window", and each outcome "n of N" | no row with none, so no share of zero; each exclusion (`unreadable`, `unscoped`) a sentence; a failed member is the host's fixed sentence |
| Board gate waits (after T017) | `insights_series`' `gate_waits` | "Median wait 2m 41s, over 4 answered of 5 gate requests made in the window", and open, negative, unreadable and unscoped each a sentence | "no median" with nothing answered; a failed member is the host's fixed sentence |

**No rate, no projection, no share without its denominator.** Tokens are per turn and never per
second (ruling R8, `docs/research/2026-11-03-factory/controller-rulings.md`); every count of
runs names the runs it is of; nothing is summed into a future. **No bar**: there is no design for
one, and `docs/INDICATION.md` §8 makes a count the default.

### What Usage says it cannot show, on its face

Each of these is a sentence in a "Not drawn yet" section, with the reason and where it is
specified.

**On the surface now (T008 to T010):**

1. Cost and tokens per day: the window keeps only the turns
   it saw arrive, and no command reads the stored `cost.updated` events back by day.
2. Verdict outcomes: verdicts are stored on the board per Task, and no command reads them across
   Tasks.
3. How long approvals waited: requests and answers are stored as Thread events, and no command
   pairs them.

**After T018**, once `insights_series` draws verdict outcomes and board gate waits, the verdicts
sentence leaves and the section holds two, each with its corrected reason (round 1, findings 1
and 2):

1. **Cost and tokens per day.** Why: "A stored usage report
   does not say whether its counts are a running total or one turn's, so no day's total can be
   added up from them. Codex reports both kinds under one name; a local model reports its latest
   response." Each runtime keeps its row above, with its newest report and the per-turn counts
   this window saw.
2. **How long agents' requests for permission waited.** Why, verbatim: "Approval wait is not
   recorded: no answer is tied to the moment its request was asked." (Claude Code hook
   refusals carry their request id since #710, but both events are built after the decision.) Board gates are drawn, from the board's own requested
   and answered times; this sentence is about the requests agents make.

Both reasons change rather than stay: "no command reads them back by day" and "no command pairs
them" implied that a command could, and none can from what is stored.

## What needs a review

`insights_series` alone, a new command on the IPC surface (CLAUDE.md: "the IPC command surface in
`tervin-app`" needs a written plan and a review). The 2026-11-14 plan carried two commands; this
one carries one, because `verdict_recent` existed only for Overview's Recent verdicts (owner
question T005). Cycle time existed only for the Board chip and is dropped from the command by
default (T006). No event is added; no table, column or index; no `SCHEMA_VERSION` is taken.

The command, its argument, return shape, reads, cost and the record of each review round are in
`review-gate.md`. In brief, as narrowed after round 1: one window-only command in `work.rs`
(registered as `work::insights_series`, which `ipc.registered.test.ts` already reads), taking one
instant, `since`, the first instant of the local day 29 days back, which the window computes; the
host's own `now`; two read-only queries on the board, `verdicts` joined to `tasks`, and
`gate_requests` joined to `tasks` and `specs` with a Task's own project taking precedence, both
scoped to the project the host captures once; every selected time parsed and every row counted in
exactly one place, with `unreadable` and `unscoped` counted rather than dropped; an exact median
of answered gate waits; each member answered or failed in place with a fixed sentence; no text
from a row returned. No read of `block-engine`'s `events`.

## Owner questions, with the default this plan builds

The 2026-11-14 questions T002 to T007, re-read. Each is a task in tasks.md.

- **T002** (was: draw Insights early on the ledger alone? default no). **Answered by the goal of
  2026-11-16**, whose done condition is that no surface is in `UNBUILT`: Usage leaves `UNBUILT`
  on recorded data and names what it lacks. Not blocked.
- **T003** (new) A chord for Usage? **Default: none**; `surface.usage` has an action and an empty
  default, like History and Diagnostics (048 decision 7).
- **T004** (was T004) Approval wait by deadline kind needs a `deadline_kind` on
  `permission.requested`, an event-vocabulary change. **Moot after round 1**: approval wait from
  Thread events is not computed at all, because no stored answer carries its request's id.
- **T005** (new, replaces T005 and the Overview half of T002) Recent verdicts, the per-verdict
  list, has no surface after Overview. **Default: not built by 011; Usage draws verdict outcome
  counts only (from `insights_series`). A list belongs in History's Decisions view and is a
  later change with its own command.**
- **T006** (was T007, and the chip question T006 is obsolete) Cycle time has no slot now the
  chip is gone. **Default: not computed.** If the owner wants it on Usage, the earlier default
  stands: one span from the first `in_progress` to the first `done`, a Send back does not restart
  it.
- **T007** (new) Do the Readouts switches (Settings) hide Usage's figures? **Default: no.** The
  switches govern the always-visible pane header; Usage is a place somebody opens to read these
  figures, which is the brief's "called from the command palette" form.

## Constitution check

| Principle | Status | How |
|---|---|---|
| Honesty | Pass | Every figure is a stored or reported value with its source named; money only where a runtime priced the work; absences are words; the surface names what it cannot show and why. |
| Real-thing testing | Pass, with a stated limit | Derivations are pure and tested directly. The dom test mocks `ledgerRecent` only, which is external to the surface; the command itself is the host's and is already tested there. `insights_series` gets host tests against real in-memory stores after the review. |
| Consent | Pass | Nothing is sent anywhere; the one read is local. |
| Gate integrity | Pass with required review | No new command before T012 and its review. An observed gate is said in `GATE_LABEL`'s words, "Observed, not gated". |
| One list | Pass | `SURFACES` stays the one list; the `hidden` flag and `UNBUILT` both leave with their only member. |
| Smallest change | Pass | No new component in the vocabulary, no dependency, no schema change, no bar. |

## Project structure

```text
specs/011-overview-insights/
├── spec.md          # corrected for 048
├── plan.md          # this file
├── research.md      # 2026-11-14, kept as the record of what Overview read
├── review-gate.md   # T012
└── tasks.md

ui/src/surfaces/usage/
├── UsageSurface.tsx       # NEW: root data-testid="usage-surface"; redrawn (Tailwind reads it)
├── useUsage.ts            # NEW: every derivation and the one read; strings from lib/strings.ts
├── useusage.test.ts       # NEW: the derivations as claims
└── usage.dom.test.tsx     # NEW: the surface mounted over a mocked ledger read

ui/src/App.tsx                       # lazy Usage; SURFACES loses `hidden`; UnbuiltSurface goes
ui/src/components/UnbuiltSurface.tsx # DELETED with its last entry
ui/src/lib/keymap.ts                 # surface.usage, no default chord
ui/src/lib/store.ts                  # COST_SERIES_POINTS exported
ui/src/lib/strings.ts                # usage.* keys
ui/src/surfaces/agents/useAgents.ts  # runtimeName exported for Usage
ui/src/shell/MoreMenu.tsx, ui/src/components/CommandPalette.tsx  # the hidden filter goes
ui/src/design/redrawn.ts, ui/src/design/tailwind.css            # UnbuiltSurface out, UsageSurface in
tests: empty.dom, app.codesplit, app.keybindings.dom, shell.dom, palette.dom, palette.sources.dom
docs: CLAUDE.md, README.md, docs/ARCHITECTURE.md, docs/DESIGN.md, .warden/
```

## What is atomic

**Usage leaves `UNBUILT` and is offered** (T010) is one commit: `App.tsx` (the lazy import, the
case, `SURFACES` without `hidden`, `UnbuiltSurface` gone), `keymap.ts`, the deleted component,
`redrawn.ts` and `tailwind.css`, `MoreMenu.tsx`, `CommandPalette.tsx`, and the tests and documents
that read them: bound by `accounts_for_every_component_and_not_for_a_component_that_is_gone` and
`records_every_site_and_records_no_site_that_is_gone` (`empty.dom.test.tsx`), the code-split
census (`app.codesplit.test.ts`), `every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does`,
the shell and palette walks, `docs.claudemd.test.ts`, `docs.readme.test.ts` and the Tailwind
source list (`tailwind-usage.test.ts`). The surface itself (T008, T009) lands before it,
unmounted, in a commit of its own.

## Complexity tracking

None.
