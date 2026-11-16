# Implementation Plan: Review Voice inside Tervin

**Branch**: `020-review-voice` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/020-review-voice/spec.md`, checked against the tree at `2336885` (`plans-018-022`, cut
from `plans-001-013-014-015`) and against review-voice 1.25.0 as installed on this machine.

## Summary

Tervin spawns the review-voice bundle as a process and draws what it prints. A new
`crates/tervin-app/src/review_voice.rs` builds every argv Tervin may send, resolves `node` through
`tervin_core::binaries` and the bundle from a Settings value, bounds a review at 45 minutes, records
each spawn as a Ledger Run, and parses `review --json`, `explain --json`, `policy`, `post-check` and
`post`'s preview. The Review surface gains a "Review voice" section whose rows are review-voice's
findings, labelled with the run id; each row's buttons are one `feedback` process (US1, US2). Posting
is one `post --confirm` after a sheet that shows `post`'s own preview (US4). The voice's policies are
rows in Settings (US6). The merge-queue gate (US3) and the local review (US5) wait on two things that
do not exist: spec 013's queue and a `review --base` in review-voice, which 1.25.0 still lacks.

Nothing of review-voice runs in Tervin's process, as `docs/EXTENSIBILITY.md` requires: it is a Node
process on the far side of argv, stdin and stdout, and its agents are `claude` processes it starts
itself, outside Tervin Rules, which the consent sheet says.

Protected, each covered by one `review-gate.md` (T003): seven new IPC commands; three new outbound
call sites (`review` reads GitHub and sends the diff to Claude through `claude -p`, `queue` reads
GitHub, `post` writes to GitHub), each a row in `nothing_leaves_this_machine.rs` and `SECURITY.md`;
a new `append_run` call site; the consent record. No SQLite schema changes: consent and the last run
id per Task are `kv` rows, as `.tervin/` consent already is (`state.rs`, `record_consent`).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Review section, the
posting sheet and the Settings rows. review-voice needs Node 22 or newer; this machine has
`/Users/quintinbotes/.nvm/versions/node/v26.13.1/bin/node`, which a `.app` launched from Finder does
not see on its own PATH (the `binaries` case `OnLoginPath`).

**Primary Dependencies**: none new in Tervin. review-voice 1.25.0 is the contract read.

**Storage**: none new. `kv` keys `review-voice-consent:<canonical root>` (digest and time, the shape
`ConsentRecord` already has) and `review-voice-run:<task id>` (the last run id). review-voice's own
SQLite store under `~/Library/Application Support/review-voice/` is the record of findings and
feedback; Tervin never copies a finding into its own tables except through spec 043's `findings`
table when that lands (T027). `REVIEW_VOICE_DATA_DIR` is set by tests only.

**Testing**: a fixture executable on a test PATH that replays JSON captured from a real 1.25.0 run and
records its argv (`crates/tervin-app/tests/fixtures/review-voice/`); the real bundle offline with
`REVIEW_VOICE_DATA_DIR=<tmp>` for `record`, `feedback`, `explain`, `calibrate`, `policy`, `status`,
returning early and naming the path when no bundle resolves; one live test behind
`TERVIN_LIVE_REVIEW_VOICE=1`, which needs the owner's Claude session and a GitHub credential;
`pnpm exec vitest run --maxWorkers=4` for the surfaces.

**Constraints**: Tervin never passes `--post` to `review` and never spawns `watch`, `reply`, `sync`,
`outcomes`, `purge` or `decline`; `post` carries `--confirm` only from an answered sheet whose preview
digest still matches; a finding, tier, reach, verifier word or policy state is drawn only from a run
Tervin spawned or from `policy show`; a `held` finding is never drawn as blocking; no Tervin verdict
comes from a finding.

**Scale/Scope**: one new module, edits to `commands.rs`, `lib.rs`, `ledger.rs`'s header,
`nothing_leaves_this_machine.rs`, two surfaces, four documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every row says "per review-voice run <id>"; no run reads "Not reviewed yet", never "clean"; an absent `review --base` is an absence row in the queue, never a pass; `Unproven` is drawn as the `Located` sentence. |
| II Real-thing testing | Pass with a stated gap | The real bundle runs offline for the voice and the policies. `review` and `post` reach GitHub and Claude, so they are tested against a fixture replaying a captured real run, and once live behind `TERVIN_LIVE_REVIEW_VOICE=1`. The capture itself waits on the owner (T002). |
| III Consent | Pass with required review | The sheet shows `conventions`' output and the file list before the first run; consent is to the digest of that text; `REVIEW_VOICE_NO_COMMANDS=1` until the trusted config's bytes are consented to. |
| IV Gate integrity | Pass with required review | Seven IPC commands, three outbound sites, one `append_run` site, consent: T003 before every `[REVIEW]` task. The agents run outside Rules and the sheet says so; Tervin claims no gate over them. |
| VII One list | Pass | `FEEDBACK_ACTIONS` is mirrored once, in `review_voice.rs`, and a test compares it with the bundle's own refusal of an eighth word. The never-spawned verbs are one constant a source scan reads. |
| VIII Smallest change | Pass | `record_consent`'s pattern, `settings_get`, `append_run`, `binaries::locate` and 013's `GateRow` are reused; no schema step. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: `GateKind { Spec, Plan, Pr }` (`crates/tervin-core/src/work.rs`);
`Actor { Human, Agent, Trigger, External }` (`crates/block-engine/src/run.rs`); `Located` with
`Unproven { reason }` (`crates/tervin-core/src/binaries.rs`); `Store::append_run`
(`crates/block-engine/src/store.rs`); `confined_to_project` (`crates/tervin-app/src/commands.rs`);
`settings_get` and `settings_set`; `consent_key`, `read_consent`, `record_consent`
(`crates/tervin-app/src/state.rs`); `ReviewSurface` drawing `DiffView` per hunk
(`ui/src/surfaces/review/ReviewSurface.tsx`); `SettingsSectionId` and `SETTINGS_SECTIONS`
(`ui/src/surfaces/settings/useSettings.ts`); `OUTBOUND_CONSTRUCTS` in
`crates/tervin-app/tests/nothing_leaves_this_machine.rs`, which names `Command::new("ssh")` and similar
literals and states that a runtime-assembled `Command::new(&program)` is invisible to it.

### Review-voice checked on this machine

- **Version read**: 1.25.0. The Claude Code install at
  `~/.claude-work/plugins/cache/review-voice/review-voice/1.25.0/` (`plugin.json` `version`, and
  `node dist/review-voice.mjs --version` printed `1.25.0`). The checkout `~/Projects/review-voice` is at
  `495efa3` on `fix/skill-and-agents` (`review-voice--v1.25.0-16-g495efa3`, two files modified);
  `origin/main` is `cb575ac`, also 1.25.0. No review-voice install exists under
  `~/.codex/plugins/cache/`, so the spec's "Codex holds 1.21.1" no longer holds here.
- **Read**: `--help` for every command (1,198 lines, read in full), `src/review/driver.ts`
  (`ReviewReport`, `NO_FINDINGS`, `review.txt`), `src/cli/feedback.ts`, `src/cli/explain.ts`,
  `src/store/feedback.ts`, `src/store/paths.ts`, `src/publish/gate.ts`, `src/policy/versions.ts`,
  `src/policy/compile.ts`, `src/agents/runner.ts`, `src/contract/limits.ts`, all of the 1.25.0 cache.
  No review, sync, post or queue was run.
- **Holds as the spec says**: `review --pr <n>` required, `--repository`, `--mode
  fast|standard|thorough|auto`, `--expect-head`, `--out`, `--json`; review exit codes 0, 2, 3, 4, 6, 7,
  8; `ReviewReport`'s `exitCode, runId, head, runDir, scope, plan, findings[{findingId, severity, path,
  line, text}], held, verdict, posted, carried, reviewUrl, costUsd, seconds, stages, notes`;
  `feedback <rv_NN|run-id:rv_NN> <action> [--reason] [--replacement]` with the seven actions and exit 0,
  1, 2; "Recorded <action> for <findingId>." (`cli/feedback.ts:31`); the upsert `ON CONFLICT
  (review_run_id, finding_id, action)` (`store/feedback.ts:82`); `MIN_LABELLED = 20`, `MIN_PRECISION =
  0.8` (`publish/gate.ts`); `dataDirectory` honouring `REVIEW_VOICE_DATA_DIR`, else `~/Library/Application
  Support/review-voice` on macOS; `REVIEW_VOICE_AGENT_RUNNER=fake` with `REVIEW_VOICE_FAKE_AGENTS=<dir>`
  (`agents/runner.ts:65`); `REVIEW_VOICE_NO_COMMANDS=1`; the no-findings text `No actionable findings.`
  (`contract/limits.ts:68`, `NO_FINDINGS` in `driver.ts:138`); `status` text only; `queue --json` as
  `{ entries, notReached, outsideAllowlist, truncated }`; `policy approve` refusing a version with a
  rule whose `activatable` is false and naming each `blockedBecause` (`policy/versions.ts:223-229`).

### Already built

Nothing. No file under `crates/` or `ui/src` names review-voice (`git grep -i review-voice` is empty).
The pieces it composes are built: `binaries::locate`, `append_run`, `confined_to_project`,
`record_consent`, `settings_get`, `DiffView`. Its neighbours are not: spec 013 (merge queue, Launchpad)
has 0 of its tasks done, spec 004 (host plugin lists) and spec 043 (one findings table) have a spec only,
spec 015 US1 (the GitHub sheet) has 0 done.

### Where the spec is wrong or stale

1. **Versions.** The spec read 1.21.1 on `origin/main` and a 1.14.0 checkout; both are 1.25.0 now, and
   the checkout is a feature branch with local edits. The pin moves to 1.25.0, the version the fixture is
   captured from (T005).
2. **`post` is not the plugin's only write.** `reply --pr <n> --confirm` posts a reply under its own
   comments, "one of the plugin's two writes" in `post --help`. Tervin never spawns `reply`; it joins
   the never-spawned list (T010).
3. **`post`'s exit codes** are 0 sent, previewed or carried; 1 the send failed; 2 refused; 3 head moved;
   4 CI running; **5 CI red**; 6 CI needs a rerun; 8 thread changed with `{refused: "thread-changed",
   findings: [...]}`. The spec lists neither 1 nor 5.
4. **There is a `post-check` command** (JSON, exit 0 always: "not permitted is an answer, not a
   failure"). The sheet reads the posting gate's reasons from it rather than inferring them (US4).
5. **`calibrate` changed.** It stores one pending version *per scope*, prints `policies[{policyId,
   version, scope}]`, and lists a rule that cannot be approved in `blocked[]` with its reason instead of
   storing it inactive. So a rule below the bar never reaches a pending version, and US6's
   `a_proposal_below_the_bar_is_refused_by_review_voice...` becomes a `blocked[]` row with no Approve.
   `policy show` and `rollback` take `--scope global|path:<glob>`, so the Settings rows are per scope.
   `policy` exits 2 on a bad invocation as well as 1 on a refusal.
6. **The config a review reads is not the checkout's.** `review --pr` reads `--config`, else an absolute
   `REVIEW_VOICE_CONFIG`, else `.review-voice/config.yaml` *at the pull request's base commit*, and never
   the head's. The bytes consented to for `REVIEW_VOICE_NO_COMMANDS` are therefore the base commit's
   file, read with `git show <base>:.review-voice/config.yaml`, not the working tree's.
7. **`review --json` gained fields**: `findings[].category?`, `heldQueue?`, `configSource`, `provenance`,
   `families`, and `failure { code, stage, mode, risk, reasons, facts }` when a run could not complete.
   A report with `failure` set draws review-voice's reasons and no finding row.
8. **`explain --json` with no recorded run prints the text line "No review has been recorded yet."** and
   exits 0 (`cli/explain.ts:31-33`), so the JSON parse must accept that line as the empty answer.
   `explain --json` prints the stored run detail as it is; which fields carry reach and the verifier
   verdict is pinned by the captured fixture, not here.
9. **`review` and `queue` reach the network too.** The spec puts only `post`'s spawn site in the
   enumeration table. `review --pr` reads GitHub and sends the diff, conventions and redacted precedent
   to Claude through `claude -p`; `queue` reads GitHub search. All three are rows (T010).
10. **`review --base` does not exist in 1.25.0** (`review --help`: `--pr <n>` "required"; `--base` and
   `--staged` exist on `diff` only). US5 and US3's real gate stay blocked on a change in review-voice.
11. **The validated review `post` needs on stdin is `<runDir>/review.txt`** (`driver.ts:1166`); the spec
   left it to the fixture. The fixture still confirms it.
12. **Under spec 048** there is no Policy panel (D:1462): Settings is one page of seven sections, and a
   composed group goes in Advanced as 012 placed its board rules. Review is redrawn in 048 phase 5,
   Settings in phase 6.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| "Review voice" section, finding rows, Why panel, consent sheet | Review, as 048 phase 5 redraws it over `useChanges.ts` | 5 |
| Posting sheet | Review, as a Dialog | 5 |
| Merge-queue gate row, Launchpad rows | Review, inside spec 013's queue and Launchpad | 5, after 013 |
| Bundle path, policy rows, corpus row | Settings, Advanced, a "Review Voice" group | 6 |

## Open questions

Spec decisions and new ones, each with this plan's default:

- **Q1 (Decision 1)** Where the voice's policy rows sit, now that 048 has no Policy panel. Default:
  Settings, Advanced, a "Review Voice" group beside the bundle path. T033.
- **Q2 (Decision 2)** Which bundle runs. Default: the newest a host reports once spec 004 US3 lists
  them; until then the path in Settings; never the checkout, which is a feature branch with local edits.
  T034.
- **Q3 (new)** Will the owner add `review --base <ref> [--staged] --json` to review-voice? Default: yes,
  as the spec's "Changes outside this repository" asks; until then US3 is an absence row and US5 is
  not offered. T035.
- **Q4 (new)** The fixture must be captured from a real `review --pr` run, which spends the owner's
  Claude quota and reads GitHub with the owner's credential. Which pull request? Default: the newest
  open pull request of `QuintinBotes/tervin`, run by the owner. T002, T032.
- **Q5 (new)** The section, sheet and rows are composed, not drawn by 048's pack. Default: composed,
  listed in 048's `seen.md`. T036.

## Project Structure

### Documentation (this feature)

```text
specs/020-review-voice/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/review_voice.rs        # NEW: argv, bounds, parse, spawn, consent, Ledger Run
crates/tervin-app/src/{commands,lib,ledger}.rs   # seven commands; ledger.rs header names the new site
crates/tervin-app/tests/review_voice.rs      # NEW: fixture executable on a test PATH
crates/tervin-app/tests/review_voice_store.rs  # NEW: the real bundle, offline, temp store
crates/tervin-app/tests/fixtures/review-voice/ # NEW: captured 1.25.0 output and a /bin/sh replayer
crates/tervin-app/tests/nothing_leaves_this_machine.rs   # three rows
ui/src/surfaces/review/{ReviewSurface.tsx,useReviewVoice.ts,PostSheet.tsx}
ui/src/surfaces/settings/ (Advanced, Review Voice group), ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md, SECURITY.md, docs/PERFORMANCE.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Fixture replay for `review` and `post` instead of the real tool | Both reach GitHub and Claude; the real call is behind `TERVIN_LIVE_REVIEW_VOICE=1` | Running them in the default suite spends the owner's quota and needs a credential, which `CLAUDE.md` gates |
| Fourteen of 39 tasks blocked (six on the owner, three on review-voice's missing `review --base`, the rest on specs 004, 013 and 043) | US3 and US5 need review-voice's `review --base` and spec 013's queue; bundle discovery is spec 004; the one findings table is spec 043 | Building a local review inside Tervin would be a second reviewer, and a copy of 013's queue breaks the one-list rule |
