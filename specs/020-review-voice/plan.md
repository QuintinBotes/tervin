# Implementation Plan: Review Voice inside Tervin

**Branch**: `020-review-voice` | **Date**: 2026-11-15, brought up to the code on 2026-11-19 | **Spec**: [spec.md](spec.md)

**Input**: `specs/020-review-voice/spec.md`, first checked against the tree at `2336885` (`plans-018-022`)
and review-voice 1.25.0; re-read on 2026-11-19 against `aaad4352` (`origin/v3-p4-models`, wave 5 branch
`wave-5-020-review-voice`) and review-voice **1.27.0**, which is the contract now (see "The contract,
pinned to 1.27.0").

**Built since, on 2026-12-22, against review-voice 1.30.0**: US6 (`review_voice.rs`), US1 without
posting (`review_voice_run.rs`) and US2. `review-gate.md`, "Round 4", says how each earlier finding was
answered, and `tasks.md` what is left. What follows was written before that.

## Summary

The design: Tervin spawns the review-voice bundle as a process and draws what it prints. A new
`crates/tervin-app/src/review_voice.rs` builds every argv Tervin may send, resolves `node` through
`tervin_core::binaries` and the bundle from a Settings value, checks the bundle's own `--version`
against the pinned contract, bounds every spawn, and hands back what review-voice printed. Nothing of
review-voice runs in Tervin's process, as `docs/EXTENSIBILITY.md` requires: it is a Node process on the
far side of argv and stdout, and its agents are `claude` processes it starts itself, outside Tervin
Rules.

**What changed on 2026-11-19.** review-voice 1.27.0 has `review --base <ref>` (its issue #410), the
local review spec US5 asked for: a branch review reads nothing from GitHub. This plan first put US1 on
it ("Review with Review Voice" on a change set's commits), with US2's finding rows and a consent sheet,
and took that design to review with five IPC commands. **Three rounds of review left none of
them** (`review-gate.md`, `reviews/`): round 1 took out the branch review, `feedback` and `explain`,
with four P1 and nine P2 findings, three of which need a change in review-voice; round 2 took `policy
rollback` out; round 3, the last, found NO-GO for the two left, `review_voice_status` and
`review_voice_policy` (US6, the voice's policies in Settings), and they were taken out too ("After
round 3" below). **This wave builds no code.** What it leaves is this plan and tasks.md brought up to
1.27.0 and to the tree at `aaad4352`, the gate with three rounds of findings, the owner's list of
changes in review-voice those findings ask for, and the US6 host half as round 3 read it in the
branch's history (`19098f64`, removed in `e6b1ccfa`).

The pull-request form of US1 still needs a pull request number Tervin does not hold (spec 015 US1) and
a captured fixture (T002). Posting (US4) is not built. The merge-queue gate (US3) waits on spec 013's
queue, which has none of its tasks done at `aaad4352`.

Protected, and covered by `review-gate.md` (T003) and its review: what each command would have added
to the IPC surface. Nothing protected changed.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Review section and the
Settings group. review-voice needs Node 22 or newer; this machine has
`/opt/homebrew/opt/node@22/bin/node` (22.23.5) and an nvm Node 26, neither of which a `.app` launched
from Finder sees on its own PATH (the `binaries` case `OnLoginPath`).

**Primary Dependencies**: none new in Tervin. review-voice 1.27.0 is the contract.

**Storage**: none new, then or now. The design read one `kv` key, `review_voice.bundle` (the bundle
path, written by Settings through `settings_set`). review-voice's own SQLite store under `~/Library/Application
Support/review-voice/` is the record of findings, feedback and policies; Tervin copies nothing out of
it. The design named that store once, canonically, and never created it (round 1, P2 11; round 2, P2 4);
round 3 found the canonical default could differ from review-voice's own lexical one (P2 4).

**Testing**: the real 1.27.0 bundle, offline, for everything that was built and reviewed
(`19098f64`). A branch review
(`review --base`) reads no GitHub, and `REVIEW_VOICE_FAKE_AGENTS=<dir>` serves each agent's answer
from a file instead of calling `claude` (`src/agents/runner.ts:61-63`: with the variable set the
fake answers and nothing falls through to a billed model), so a real review runs end to end in a
temporary repository with a temporary `REVIEW_VOICE_DATA_DIR`, records a real run, and that run is
what `calibrate` and `policy` act on. The four agent answers, inline in
`crates/tervin-app/tests/review_voice_store.rs`, are hand-written to review-voice's own schemas and say
so; everything else in those tests is review-voice's own output. Tests return early, naming the
path they looked at, when no bundle resolves (`TERVIN_REVIEW_VOICE_BUNDLE`, else the newest under
`~/.claude*/plugins/cache/review-voice/review-voice/`). The pull-request form and posting still need a
capture from a real run (T002, owner).

**Constraints** (the design's, for when it returns): four verbs and no others (`--version`, `status`,
`policy show` and `approve <id>`, `calibrate`), in a cleared environment, at `/`, with `/var/empty` as
`PATH`; a policy state drawn only from `policy show` or `calibrate`'s own output; `calibrate` only on a
press.

**Scale/Scope**: documents only on this branch.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass (design) | Every policy row is `policy show`'s own fields; `calibrate`'s answer says "stored as pending" only for a version its `policies[]` names; a refusal is review-voice's stderr with its exit; `Unproven` is drawn as the `Located` sentence; reading the store waits for a press, because every review-voice command opens and can migrate it. |
| II Real-thing testing | Pass (design) | The real 1.27.0 bundle ran offline in every host test of `19098f64`, against a store its own `review --base` and `feedback` made. Only the agents' answers are canned, and the test file says so. The Settings group's test stubs the two commands with payloads captured from the real bundle. |
| III Consent | Not engaged | Nothing built sends anything anywhere; the consent sheet went out with the branch review. |
| IV Gate integrity | Pass | Five commands proposed, three rounds of review, none given GO, none built. |
| VII One list | Pass | `ALLOWED_VERBS` is the one list of what may be spawned, and a test holds every argv to it; `BUNDLE_KEY` is spelled once per language and the Settings test reads the Rust file to hold the pair. |
| VIII Smallest change | Pass | `settings_set`, `binaries::locate_cached`, `blocking` and the Settings group pattern are reused; no schema step. |

## The contract, pinned to 1.27.0

Read on 2026-11-19 from `~/.claude-work/plugins/cache/review-voice/review-voice/1.27.0/`
(`plugin.json` `version` 1.27.0; `node dist/review-voice.mjs --version` printed `1.27.0`), beside the
1.25.0 install in the same cache, by `diff -r` of the two `src/` trees and by running the bundle.
`MIN_VERSION` is 1.27.0: the first version with `review --base`, and the version every test here ran
against. It is a pin to what Tervin tested, not a claim that 1.26 lacks anything else.

**New in 1.27.0 and used:**

- `review --base <ref> [--repository o/r] [--mode ...] [--out <dir>] [--config <path>] [--json]`
  (`help.ts:335-341`, `cli.ts:450-469`, `review/driver.ts:251-279`). HEAD of the working directory
  is reviewed against its merge base with `<ref>`; nothing is read from GitHub; there is no thread
  (an empty `thread.json` is written), no follow-ups, carry, verdict or post (`stages` reads
  `verdict: no pull request`, `post: no pull request`); the configuration and conventions are read at
  the merge base; the run is recorded with `pullNumber: null` and named
  `<owner>-<repo>-base-<ref>-<sha8>`. `--pr` with `--base` exits 2, and so do `--post`, `--since`,
  `--full` and `--no-recheck-thread`. `--expect-head` is honoured (`driver.ts:1577`, exit 3). A ref
  that does not resolve exits 2 with `--base <ref> does not resolve to a commit in this checkout, or
  HEAD does not.` Observed: a branch review in a temporary repository with fake agents exited 0 with
  one finding and one held entry, `verdict: null`, `reviewUrl: null`, `costUsd: null`.
- The agents still call the model in a branch review (`help.ts:341`): only the GitHub half is gone.

**Not in 1.27.0:** `review --staged`. The spec asked for `review --base <ref> [--staged]`; `--staged`
exists on `diff` only. A branch review covers committed work on HEAD, never the index or the working
tree, and the section says so.

**Changed and not used here:** `check-verification --out`, `check-intent --summary`, `challenge
--cwd/--head/--post-narrowed` and the `answered` verdict field, `conventions` printing `searched` and a
stderr line when it finds nothing, `validate-output`'s "or"/"nor" check. `post` now looks for a stale
request for changes to dismiss on every verdict that is not an approval, not only on one capped for a
human (`publish/post.ts:565-570`, review-voice #455), which US4's sheet must name when it is built.

**Unchanged from 1.25.0 and re-run on 1.27.0**: `status` (text), `policy show` (JSON `policies[]`, each
`{policyId, scopeType, scopeKey, version, contentYaml, active, generatedAt, approvedAt, provenance[]}`),
`policy approve <id>` (`Approved policy version <n>.`, exit 1 `No policy <id>.`), `policy rollback
<version>` (exit 1 `No approved policy at version <n> in scope global:owner.`), `--scope` (exit 2 on a bad
value), `calibrate` (`{policies[{policyId, version, scope, active}], blocked[], proposals[]}`, or
`{proposals: [], note}` with no feedback), `feedback <run-id:rv_NN> <action>` (`Recorded <action> for
<id>.`, exit 1 `No finding <id> in that review. Available: ...` or `No review run <id>.` or `A rewrite
needs the replacement text.`, exit 2 `Unknown action ...`), the upsert on `(review_run_id, finding_id,
action)` (two dismissals of one finding left one row with the second reason), `explain --json` (prints
`No review has been recorded yet.` as text and exits 0 on an empty store). All observed on a temporary
store; nothing here touched the owner's store, GitHub or Claude.

**A stale line in review-voice's own help, for the owner (T031):** `review --help` still lists `--pr <n>
the pull request number (required)` under Flags while its usage line offers `--base`; the top-level
`review` help (`help.ts:335`) is the corrected one.

## Spec claims checked against the tree

Verified by symbol at `aaad4352`: `GateKind { Spec, Plan, Pr }` (`crates/tervin-core/src/work.rs`);
`Actor { Human, Agent, Trigger, External }` (`crates/block-engine/src/run.rs`); `Located` with
`Unproven { reason }` (`crates/tervin-core/src/binaries.rs`); `Store::append_run`
(`crates/block-engine/src/store.rs`) and its four moments in `crates/tervin-app/src/ledger.rs`'s header;
`confined_to_project` (`crates/tervin-app/src/commands.rs`); `settings_get` and `settings_set`;
`consent_key`, `read_consent`, `record_consent` (`crates/tervin-app/src/state.rs`); `GitService::
resolve_commit` (`crates/git-service/src/lib.rs`); the Review surface drawn by `ui/src/design/tervin/
Review.tsx` over `useChanges.ts` (048 phase 5); `SETTINGS_SECTIONS` and the Advanced section's groups
(`ui/src/surfaces/settings/useSettings.ts`, 048 phase 6); `OUTBOUND_CONSTRUCTS` and `OUTBOUND` in
`crates/tervin-app/tests/nothing_leaves_this_machine.rs`, eleven sites, with SECURITY.md held to the count.

### Neighbours at `aaad4352`

- **Spec 048** finished its build phases: Review was redrawn in phase 5 and Settings in phase 6, so
  every `[UI: after 048 phase N]` gate below is open. Its remaining open tasks are real-window checks.
- **Spec 013** (`ui/src/surfaces/review` in full: the merge queue, Launchpad, `merge_gate_results`):
  0 of 43 tasks done. US3 and the Launchpad stay BLOCKED on it.
- **Spec 043** (one findings table): 0 of 37 tasks done. T027 stays BLOCKED.
- **Spec 004** (host plugin lists) and **015 US1** (the GitHub sheet, a pull request number): not built.

### 1.25.0 notes that still hold

From the 2026-11-15 reading of 1.25.0, still true of 1.27.0: `post` is not the plugin's only write
(`reply --confirm` is the other); `post` exits 0, 1, 2, 3, 4, 5, 6, 8; `post-check` exists and exits 0;
`calibrate` stores one pending version per scope and lists unapprovable rules in `blocked[]`; the config
a review reads is the base commit's, never the head's; `review --json` carries `category?`, `lane`,
`ruleId`, `heldQueue?`, `configSource`, `provenance`, `families` and `failure`; the validated review
`post` needs on stdin is `<runDir>/review.txt` (observed in a 1.27.0 branch run's directory).

## Scope of wave 5

Proposed to the review on 2026-11-19, and what it left:

| Command | Spawns | Reaches | After review |
|---|---|---|---|
| `review_voice_status` | `--version`, `status`, `policy show` | the local store | taken out after round 3, P2 1 to 6 |
| `review_voice_policy` | `calibrate`, `policy approve <id>` | the local store, written | taken out after round 3, P2 1 to 4 and 7; `policy rollback` taken out in round 2 |
| `review_voice_feedback` | `feedback <run>:<rv_NN> <action> [--reason] [--replacement]` | the local store, written | taken out in round 1: no caller without the run |
| `review_voice_explain` | `explain --run <id> --json` | the local store | taken out in round 1, P2 4 and 6 |
| `review_voice_run` | `conventions --ref <merge base>`, then `review --base <sha> --mode auto --expect-head <sha> --json` | Claude, through `claude -p` | taken out in round 1, P1 7 to 10, P2 3, 12, 13 |

**Not built in this wave**, each with its reason in tasks.md: everything, because the review took
every command out; and beyond the review, the
pull-request form of US1 and all of US4 (no pull request number in Tervin until 015 US1; the `post`
preview reads GitHub, so its fixture is the owner's capture, T002); US3 and the Launchpad (013); T027
(043); T028 (004).

## Where each interface task lands after spec 048

| Slot | 048 screen | Status |
|---|---|---|
| "Review voice" section, finding rows, Why panel, consent sheet | Review, inside `ChangeSetDetail` over `useChanges.ts` | gate open (048 phase 5 landed); DEFERRED by review round 1 |
| Posting sheet | Review, as a Dialog | not built (US4) |
| Merge-queue gate row, Launchpad rows | Review, inside spec 013's queue and Launchpad | BLOCKED: 013 |
| Bundle path, policy rows, corpus row | Settings, Advanced, a "Review Voice" group | gate open (048 phase 6 landed); written and not committed, DEFERRED by review round 3 |

## Open questions

Spec decisions and new ones, each with this plan's default (none is built in this wave):

- **Q1 (Decision 1)** Where the voice's policy rows sit, now that 048 has no Policy panel. Default:
  Settings, Advanced, a "Review Voice" group beside the bundle path. T033.
- **Q2 (Decision 2)** Which bundle runs. Default: the path in Settings until spec 004 US3 lists a host's
  plugins; never the checkout. T034.
- **Q3 (closed by review-voice 1.27.0)** `review --base` exists. `--staged` does not, and the branch
  review covers commits only. T035.
- **Q4** The pull-request fixture must be captured from a real `review --pr` run, which spends the
  owner's Claude quota and reads GitHub. Which pull request? Default: the newest open pull request of
  `QuintinBotes/tervin`, run by the owner. T002, T032.
- **Q5** The section and rows are composed, not drawn by 048's pack. Default: composed. T036.
- **Q6 (new, for when the branch review returns)** Which base a change set is reviewed against.
  Default: a Field filled with `main`; a Thread worktree records no base of its own (`ThreadWorktree`
  in `state.rs`). T040, DEFERRED with the branch review.

## Project Structure

### Documentation (this feature)

```text
specs/020-review-voice/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
├── reviews/         # the Codex verdicts, verbatim, one file per round
└── tasks.md
```

### Source Code (repository root)

None on this branch. What the reviewed design built, at `19098f64`:

```text
crates/tervin-app/src/review_voice.rs        # resolution, the bounded spawn, the two commands' bodies
crates/tervin-app/tests/review_voice_store.rs  # the real bundle, offline, temp store and repo
```

and, never committed because its two commands do not exist, a Settings group
(`ui/src/surfaces/settings/reviewvoice.tsx`) with its dom test.

## After round 3

Round 3 (`reviews/round3.md`) found no P1 and these P2 findings, each with a concrete input; the gate
("Taken out after round 3") has the table, and the owner's list ("For the owner") has the changes in
review-voice they point to:

1. A quit between `spawn` and the pid's registration leaves a child the exit sweep never sees, and no
   flag stops a spawn after the sweep (A and B).
2. A hard NFS mount under the data directory holds `canonicalize` and the wait after `SIGKILL`, and
   so the press (A and B).
3. A bundle path with `..` through a symlink is fingerprinted at one file and run by Node from another
   (A and B).
4. With `HOME` holding `..` through a symlink, Tervin's canonical default store and review-voice's
   lexical one differ (A and B).
5. Save ran the read, which can migrate the store without the read's own press (A).
6. `policy show` drops zero-width characters from scope keys, so two scopes display alike, and a row
   whose provenance is null breaks the group (A and B).
7. A stale Approve on a superseded version re-activates it: review-voice 1.27.0's `policy approve`
   does not check that the version is still pending (B).

Still open from round 2: a store moved between `status` and `policy show` read as one store (P2 4),
and a replaced bundle's valid output drawn as the probed version's (P2 7). Closed by round 3: round
2's 1, 2, 5, 6 and 8. Judged P3: a `setsid` descendant, a store moved before a single open, invalid
UTF-8 shown with the replacement character.

The rule for a third NO-GO is to take the commands out rather than add mechanism. Tervin alone could
answer 3, 4 and 5 and the crash half of 6 with small changes, and 1 with a supervisor that owns
spawning through the app's exit, which is the mechanism the rule declines. 2 has no answer in user
space short of not reading that filesystem. 7, the label half of 6 and round 2's moved store need
review-voice: a `policy approve` that checks "still pending" in its transaction, lossless scope
labels, and a store open that never creates. With those, a fourth round would read a smaller design
than round 3's, not a larger one.

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Canned agent answers in the store tests | The agents are `claude -p` processes billed to the owner; `REVIEW_VOICE_FAKE_AGENTS` is review-voice's own seam for exactly this | A live review spends the owner's quota, which this wave may not do |
| Most of the spec taken out | The review's findings on the branch review, `feedback`, `explain` and `rollback` each asked for mechanism or for a change in review-voice | The rule for a review that does not converge is to take a command out rather than add mechanism |
| The pull-request form and posting left for later | Tervin holds no pull request number, and their fixtures need GitHub | A hand-typed PR number would be a second, unreviewed route to GitHub writes |
| US3 blocked | The queue is spec 013's, with 0 of 43 tasks done | A copy of 013's queue breaks the one-list rule |
