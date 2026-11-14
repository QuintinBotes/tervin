# Feature Specification: Review Voice inside Tervin

**Feature Branch**: `020-review-voice` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `4a5c3a9`)
**Input**: QuintinBotes/review-voice at `~/Projects/review-voice`: `origin/main` 919d0fd is 1.21.1
(2026-11-03); the checkout a675707 is 1.14.0, 55 behind. `docs/research/2026-11-03-factory/best-of.md` §1 binds (ruling 15):
what a wrapper loses is the owner's voice, taught from the finding row and compiled into rules the
owner approves and rolls back. Wave 3 (`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:39`).

## Context

`src/`, `schemas/` and `templates/` paths are under `plugins/review-voice/`, `docs/`, `README.md` and
`PRIVACY.md` at the root, all on review-voice's `origin/main`; Tervin paths are the tree at `4a5c3a9`.

**The contract.** One bundle, `plugins/review-voice/dist/review-voice.mjs`, Node 22, no runtime
dependencies (`README.md:115-117`); the store is SQLite under `REVIEW_VOICE_DATA_DIR`, else
`~/Library/Application Support/review-voice/` (`src/store/paths.ts:11-17`). `review --pr <n>
[--repository o/r] [--mode fast|standard|thorough|auto] [--expect-head <sha>] [--out <dir>] [--json]`
(`src/help.ts:829-852`) prints one `ReviewReport { exitCode, runId, head, runDir, scope, plan,
findings[{findingId, severity, path, line, text}], held[], verdict, posted, carried, reviewUrl,
costUsd, seconds, stages[], notes[] }` (`src/review/driver.ts:61-80`); exit 0 done, 2 refused, 3 head
moved, 4 waiting on CI, 6 CI needs a rerun, 7 an agent failed twice, 8 thread changed (`help.ts:858-859`).
`--pr` is required (`:842`); `--expect-head` exits 3 unless the head is that commit at the start and
again before record (`:848`). The agents are `claude -p` processes confined to Read, Grep and Glob
(`help.ts:865-868`; `src/agents/runner.ts:60`); `REVIEW_VOICE_AGENT_RUNNER` recognises only `fake`
(`runner.ts:50`); `REVIEW_VOICE_FAKE_AGENTS=<dir>` serves canned output from `<dir>/<agent>.<n>.json`
(`help.ts:876-877`; `runner.ts:46-47`), a directory, so the old spec's `=1` named a directory called
`1`. `REVIEW_VOICE_NO_COMMANDS=1` skips the repository's static-evidence commands and the second-pass
verifier (`help.ts:854-855`).

**The voice.** `feedback <rv_NN|run-id:rv_NN> <action> [--reason <text>] [--replacement <text>]`, the
actions `keep, dismiss, rewrite, raise_severity, lower_severity, repo_specific, never_flag`, exit 0
recorded, 1 unknown finding (`help.ts:750-761`; `src/store/feedback.ts:6-14`). `explain [--run <id>]
[--json]` says why a recorded review emitted or suppressed each finding (`help.ts:795-800`;
`docs/ARCHITECTURE.md:771-772`). `calibrate` prints JSON and stores the proposal as a new pending policy
version on every run (`help.ts:367-371`; `src/cli.ts:2287-2306`); a proposed rule is stored
inactive, and `policy approve <id>` activates a whole pending version and refuses it, exit 1, when
any of its rules lacks three corroborating signals with at least one from the owner and none from
the owner against (`src/policy/versions.ts:76-91`, `src/policy/compile.ts:36-50`;
`ARCHITECTURE.md:842-846`). `docs/POLICY-FORMAT.md:83-89` says a rule activates on approval *or*
on the signals; the code has the approval path only, and Tervin draws the code's behaviour. Every rule carries `evidence_event_ids`,
`owner_signal_count`, `contradicting_signal_count` and `confidence` (`schemas/policy.schema.json:49-61`;
`POLICY-FORMAT.md:61-67,91-95`). `policy [show | approve <id> | rollback <version>]` prints JSON or one
line, exit 1 refused (`help.ts:378-387`). Severity is derived from the category and a reach the CLI
computes from symbol hits, `local`, `component` or `repository`, never from an agent; an owner may
lower a tier with `score --severity`, and a raise is refused except for a verified finding whose
reach is unknown (`ARCHITECTURE.md:421-452`). `status` writes
text only (`help.ts:782-788`); `evaluate --json` writes the metrics (`:397`).

**The writes.** `post --pr <n> --head <sha> --confirm --event <COMMENT|APPROVE|REQUEST_CHANGES>` is
the plugin's only write (`help.ts:483-503`), behind `writes.github_posting_enabled` and a measured
precision floor with no override (`src/publish/gate.ts`, `evaluatePostingGate`: 20 labelled findings,
precision 0.8). `watch --post` and the GitHub Action post with no per-post confirmation (`help.ts:557`;
`docs/adr/0027`, `0031`). What leaves: the diff, bounded redacted precedent and the convention files
`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `.agents/rules/*.md`, `.claude/skills/*/SKILL.md`, to
Claude through the user's own Claude Code session; `conventions` prints exactly that and reaches no
network (`PRIVACY.md:22-27,85-94`; `help.ts:183-194`). `queue --json` lists the pull requests needing
review as `{ entries, notReached, outsideAllowlist, truncated }`, reads only (`help.ts:522-529`).

**Hosts.** Codex holds 1.21.1 and migrated three of ten commands
(`~/.codex/plugins/cache/review-voice/review-voice/1.21.1/.codex-plugin/migrated-command-skills/source-command-{calibrate,init,status}`);
the seven it skipped carry `$ARGUMENTS` or render over 4,000 bytes (`docs/research/2026-11-03-factory/host-codex.md` §6.3).
Claude installs are 1.14.0; Muse validates it `partial`, ten `allowed-tools` warnings
(`specs/004-cross-host-plugins/spec.md:40-41,45-47`). 004 US2 and FR-002 own skills and the manifest.

**Tervin.** Review is `ui/src/surfaces/review/` (`ReviewSurface.tsx`, `VerdictBar.tsx`, `useChanges.ts`,
`useVerdict.ts`); spec 013 rebuilds it as the design's stacked page and owns the merge queue, whose gate
rows are `GateRow { tool, run_id, reported, observed_exit, diff_hash }` over `merge_gate_results`
(`specs/013-review-in-full/spec.md:152-180,241-243,258-259`), and `:163-164` already names this spec
for the review-voice gate; 026 US3 lists review-voice as a Review lane (`specs/026-stack/spec.md:180-181`)
and that lane is this spec's US1. `GateKind` is `Spec | Plan | Pr` (`crates/tervin-core/src/work.rs:186-190`).
Settings has nine section ids and none for a tool (`ui/src/surfaces/settings/useSettings.ts:57-66`). A
Ledger row has `actor` (`Human | Agent | Trigger | External`, `crates/block-engine/src/run.rs:56-68`),
`intent`, `exit_code`, `gate` (`enforced_* | observed | ungated`) and `task_id` (`ui/src/lib/api.ts:1553-1598`).
Binaries resolve through `tervin_core::binaries::Located`, and `Unproven` is never `NotInstalled`
(`crates/tervin-core/src/binaries.rs:87-98`). `crates/tervin-app/tests/nothing_leaves_this_machine.rs`
enumerates every outbound construct in `crates/*/src`, `ssh` spawns included (`SECURITY.md:114-119`).
Nothing in `crates/*/src` or `ui/src` names review-voice; `ui/src/lib/ipc.registered.test.ts` binds
every IPC command to an `invoke()` caller.

## Design authority

`D:n` is a line of `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`. The
design never draws review-voice: every slot below is composed from the shared section (D:281-283:
radius 12, padding 14px 16px, mono 10.5px uppercase title, 20px count chip, 28px action) and row
(D:286-298: tag 20px mono; main 13px; sub and note 11.5px; meta mono 11.5px tabular; pill 20px with a
6px dot; buttons 32px radius 8), defaults D:1277 and D:1472, and is a design gap for the owner (ruling 4).

| Slot | Composition | When empty or unobserved |
|---|---|---|
| Review, a "Review voice" section between Changes (D:1373-1378) and Overlap (D:1379) | title "Review voice, run <runId>", count chip = findings; action (D:282) "Review with Review Voice", then "Review again". One row per finding: `tag` = the tier in the verdict colours (D:1292-1294: `blocking` #F0716B, `important` #F5B860, `minor` `var(--mut)`); mono `main` = `path:line`; `sub` = the finding's `text` verbatim; `note` = "reach: component, per review-voice run <runId>", or amber "held: <reason>", or "verifier did not run"; `meta` = the requested severity when it differs from the derived tier; buttons (D:298) Keep, Dismiss, Rewrite, Never flag, and a `Kebab` for raise severity, lower severity, repo-specific; `go` scrolls 013's `DiffView` (`specs/013-review-in-full/spec.md:91-92`) to the line and opens the Why panel under the row | No run: "Not reviewed yet. Review with Review Voice runs review-voice <version> on this diff." A run with nothing to say: the bundle's own no-findings sentence (`DEFAULT_LIMITS.noFindingsResponse`, `help.ts:601-602`) verbatim, "per run <runId>", never "clean". No bundle: "review-voice is not installed for any host (spec 004)"; `Unproven`: the `Located` sentence |
| Merge queue gate row (D:1380-1385; 013 US2) | `tag` "review-voice"; `main` "<n> findings, <b> blocking"; `sub` "reported by review-voice run <runId> on head <sha8>; Tervin observed exit <code> after <wall>"; `pill` `stopped` (013's red) when a `blocking` finding stands | Exit 3: "the worktree moved during the review". Before US5's local mode exists: "review-voice reviews pull requests as GitHub holds them, and the rebased tip exists only in this worktree; the local review (US5) is a change in review-voice", the gate absent, never a pass |
| Settings, Policy panel (D:1462-1463), rows after `.tervin/policy.yaml` | mono `main` "review-voice policy v<version>"; `sub` "<n> active rules, <m> proposals awaiting your approval"; `pill` `Pending` in D:1430's amber while m > 0. One row per pending version: mono `main` "pending v<version>, <k> rules", buttons Approve (the whole version, as `policy approve <policyId>` does) and Roll back on an earlier version's row; under it one row per rule: `main` the rule text; `sub` "<owner_signal_count> owner signals, <contradicting_signal_count> against, confidence <c>, events <evidence_event_ids>", and the rule's `blockedBecause` in the amber `note` when it has not met the bar; no button on a rule row, because approval is per version. A "Propose rules" action runs `calibrate`. One row "corpus" whose `sub` is `status`'s text lines | No store: "review-voice has no store at <path>; `/review-voice:init` creates one". No proposal: "No proposal is pending" |
| Posting sheet (Glow `Modal`, 015 US1's form) | repository, PR, head, run id, event, and every comment as `path:line` with its text, all read from the preview `post` prints without `--confirm`; "Sends to api.github.com through review-voice `post`; review-voice recomputes the verdict when it sends"; Confirm | `writes.github_posting_enabled` false or the precision floor unmet: the sheet draws review-voice's own reasons and has no Confirm |
| Launchpad (D:1386; 013 US5) | `queue --json` entries as rows: `tag` the rule word (REVIEW, VERDICT-ONLY, RECHECK-CI, SKIP); `main` "o/r#n title"; `meta` "<notReached> not reached" | exit 2: "queue: empty allowlist or no credential", verbatim from stderr |

## User Scenarios & Testing

Tests of Tervin's side run a `review-voice` fixture executable on a test PATH that replays JSON
captured from 1.21.1 and records its argv, as 004 US3's fixture hosts do (`specs/004-cross-host-plugins/spec.md:167-171`).
Tests of the voice run the real bundle offline with `REVIEW_VOICE_DATA_DIR=<tmp>` and return early,
naming the path, when no bundle resolves. Nothing below needs the network.

### User Story 1 - Findings on the diff, as review-voice's (Priority: P1)

"Review with Review Voice" resolves `node` and the newest bundle a host reports (004 US3) through
`tervin_core::binaries`, runs `review --pr <n> --repository <o/r> --mode auto --expect-head <sha>
--out <runDir> --json` with `<sha>` the checkout's HEAD Tervin read, and draws the report as the
section above. Before the first run in a project a sheet shows `conventions`' output and
`PRIVACY.md`'s file list, names Claude Code as the destination, says the agents are billed to the
user's Claude session and run outside Tervin Rules under review-voice's own confinement, and records
consent against the digest of the shown text (Constitution IV). `REVIEW_VOICE_NO_COMMANDS=1` is set
unless the user consented to the repository's `.review-voice/config.yaml` bytes, because its commands
arrive with `git clone` (Constitution III). The spawn is a Ledger Run: `Actor::Human`, `intent` the
exact command line, `gate: ungated` (the press is the consent, as 015 US1 scenario 3), `exit_code`
observed, `task_id` set when run for a Task. The process is bounded at 45 minutes, review-voice's own
`watch.review_timeout` default (`help.ts:549`), then SIGTERM to the process group and SIGKILL 10 s
later as `watch` does (`:550-551`); the row then reads "stopped after 45m; nothing recorded".

**Independent Test**: `a_finding_row_is_drawn_from_the_run_and_labelled_as_review_voices`: the fixture
prints a captured report with three findings and exits 0; three rows, each `main` equal to
`path:line`, each note naming the run id. `a_moved_head_reads_the_branch_moved_and_draws_no_row` on
exit 3. `review_voice_absent_is_an_absence_sentence_never_a_failed_gate` with no bundle on PATH.

1. **Given** no run, **When** the section opens, **Then** the empty sentence names the version and
   nothing is spawned.
2. **Given** a first run in a project, **When** pressed, **Then** the sheet lists the convention files
   and the destination, and no process starts before Confirm.
3. **Given** `held` entries, **Then** each is an amber-note row with its reason and no button but Why.

### User Story 2 - Teach the voice from the finding row (Priority: P1)

Each control runs `feedback <runId>:<findingId> <action>`; Rewrite opens a `Field` and passes
`--replacement`; Dismiss and Never flag offer `--reason` in the same `Field`, optional. The row then
reads review-voice's own line verbatim, "Recorded <action> for <findingId>." (`src/cli.ts:3709`),
with "in review-voice's store", never "learned"; a second press of the same action on the same
finding updates that one record rather than adding one (`src/store/feedback.ts:80-82`, an upsert). Why runs `explain --run
<runId> --json` and draws, under the row, the policy layer and precedent events that scored the
finding, and every finding the run suppressed with its reason, so silence is visible.

**Independent Test**: real bundle, temp store: `record` a fixture review, then
`dismiss_writes_one_feedback_record_and_nothing_else` (one row in `feedback`, `explain --json` lists
it, no other table changed); `an_unknown_finding_is_review_voices_refusal_drawn_verbatim` (exit 1 text
in the row).

1. **Given** a finding row, **When** Keep is pressed, **Then** exactly one `feedback` process ran with
   `keep` and the row shows the line it printed.
2. **Given** Rewrite with an empty replacement, **Then** nothing is spawned and the `Field` says so.
3. **Given** Why, **Then** suppressed findings appear with "suppressed: <reason>" and no buttons.

### User Story 3 - The owner's voice in the merge queue (Priority: P1)

The queue reviews the rebased tip, and that tip exists only in the Task's worktree: 013 rebases
locally and Tervin never pushes (`specs/013-review-in-full/spec.md` FR-004), while `review --pr`
reads the pull request's head from GitHub and `--expect-head` exits 3 unless that head is the
commit named (`help.ts:832, 848, 853`). So `--pr` with the rebased tip would exit 3 every time. 013
US2's step runs US5's `review --base <merge_target> --mode auto --json` in the rebased worktree and
checks the report's `head` equals the rebased tip, then writes `merge_gate_results { tool:
"review-voice", run_id, verdict, observed_exit, diff_hash: head }`. A `blocking` finding sets
`stopped` with its `path:line` and text; `held` and unverified findings never block; exit 3 stops
reading "the worktree moved during the review"; exit 2 or 7 stops with review-voice's own text.
Until US5 lands the row is the absence sentence in Design authority, never a pass. A finding the owner dismissed through
US2 on that run is drawn "dismissed by you on <date>" from the `feedback` record and does not block.

**Independent Test**: on 013 SC-003's real-repository harness (`specs/013-review-in-full/spec.md:268-269`)
with the fixture bundle: a report with one `blocking` finding leaves `main` unchanged and the row
`stopped` naming the line; the same report with that finding under `held` merges.

1. **Given** a bundle without US5's `review --base`, **When** the queue reaches this gate, **Then**
   the gate row is the absence sentence, no `review` is spawned, and the step continues to the next
   gate (013 Assumptions: an absent gate is an absence row, never a pass).
2. **Given** a `blocking` finding, **Then** nothing merges and the queue names the file and line.

### User Story 4 - Posting only through Tervin's sheet (Priority: P1)

Tervin never passes `--post` to `review`, never runs `watch`, and spawns `post` with `--confirm` only
after the sheet is answered: `post --pr <n> --head <sha> --run <runId> --confirm --event <EVENT>`
with the run's validated review on stdin, which `post` requires (`src/cli.ts:1212-1221`: "Nothing
on stdin. Pipe the validated review in."). `--run` binds the send to the run the sheet showed, where
the default is the newest run for the pull request (`help.ts:483-503`); the sheet's text is the
preview the same argv prints without `--confirm`, and its digest is recorded with the consent
(Constitution IV). The file in `<runDir>` holding the validated review is pinned by the captured
fixture. The Ledger row is `Actor::Human`, `gate: ungated`, intent the command line without the
stdin text. The head guard's exit 3 and the thread guard's exit 8 are drawn as review-voice's refusal,
and the sheet reopens on the new head only on a new press.

**Independent Test**: `post_is_never_spawned_with_confirm_before_the_sheet_is_answered`: the fixture
records argv; before Confirm the only `post` call carries no `--confirm` (the preview); after Confirm
exactly one carries `--confirm --event APPROVE`. The spawn site is in `nothing_leaves_this_machine.rs`'s table.

### User Story 5 - Review a local diff (Priority: P1, US3's queue gate depends on it)

A Task's branch is a worktree, usually without a PR, so US3 and a Task's "Review with Review Voice"
need `review --base <ref> [--staged] --json` in review-voice: the stage `diff --base` already supports
(`help.ts:28-29`), the same report with `head` = the worktree's HEAD and `reviewUrl: null`, no GitHub
read. Until it lands Tervin offers the PR path only and the gate row says so.

**Independent Test**: real bundle after the change: a temporary repository with one commit on a
branch, `REVIEW_VOICE_FAKE_AGENTS=<fixture dir>`, `REVIEW_VOICE_DATA_DIR=<tmp>`: `review --base main
--json` exits 0, `head` equals `git rev-parse HEAD`, findings sit at the fixture's lines.

### User Story 6 - The voice's policies in Settings (Priority: P2)

The Policy panel rows read `policy show` and `status`, on open and after each press. `calibrate`
stores a new pending version every time it runs (`src/cli.ts:2295`), so it runs only from the
"Propose rules" press, never on open, and the row then says "stored as pending v<n>". Approve runs
`policy approve <policyId>` on a pending version, Roll back runs `policy rollback <version>`; a
refusal (exit 1, the stderr naming each rule's `blockedBecause`) is drawn verbatim, because the
activation bar is review-voice's and Tervin never relaxes it.

**Independent Test**: real bundle, temp store:
`a_proposal_below_the_bar_is_refused_by_review_voice_and_drawn_as_its_refusal`;
`rollback_to_a_version_that_exists_changes_what_policy_show_reports`.

### Edge Cases

- Every host: the agents run on `claude -p` whichever host runs the Task (`runner.ts:60`), and the row
  says "agents ran on Claude Code under review-voice's confinement (Read, Grep, Glob), <k> calls,
  $<costUsd> reported"; a Codex or Muse runner is a change outside (below); the second-pass verifier
  may be `codex exec -s read-only` and its `didNotRun` is drawn as such (`ARCHITECTURE.md:737,768-769`).
- `writes.github_posting_enabled` false: US4's sheet has no Confirm and draws the gate's reasons;
  Tervin never edits `.review-voice/config.yaml`.
- The bundle resolves `Unproven`: every control is absent and the `Located` sentence is drawn.
- The checkout is 1.14.0 and Codex holds 1.21.1: the section names the version that ran; `review
  --json` and `--expect-head` first shipped in 1.19.0 (tag `review-voice--v1.19.0`) and 1.14.0 has no
  `review`; the fixture is captured from 1.21.1, so a bundle older than 1.21.1 is refused with
  "install 1.21.1 or newer", a pin to the contract Tervin tested rather than a claim that older
  bundles lack the command.
- `costUsd` null: "cost not reported"; `seconds` is review-voice's and Tervin's wall time sits beside it.

## Requirements

- **FR-001**: Findings, tiers, reach, held reasons and verifier words come only from a `ReviewReport`
  or `explain --json` of a run Tervin spawned, labelled with `runId`; Tervin's own words are the exit
  code, the head it passed, its wall time and the absence sentences. No Tervin verdict comes from a finding.
- **FR-002**: Every GitHub write is one `post --confirm` spawned after a sheet listing the event and
  every comment; `--post` and `watch` are never spawned; the spawn site is in the enumeration table.
- **FR-003**: Every control on a finding row is one `feedback` process on `<runId>:<findingId>`; the
  seven actions are `FEEDBACK_ACTIONS`; the result is review-voice's own text.
- **FR-004**: The queue gate reads this spec's row text into 013's `GateRow`; `blocking` stops, `held`
  and unverified never do; the queue reviews the rebased tip only through US5's local review, and
  an absent tool or an absent local review is an absence row, never a pass.
- **FR-005**: IPC `review_voice_run`, `_feedback`, `_explain`, `_policy`, `_status`, `_post`, `_queue`,
  each with an `invoke()` caller in the same commit and a root confined by 013's `confined_to_project`;
  the IPC change gets a plan and an adversarial review first (`CLAUDE.md`).
- **FR-006**: Consent before the first run per project, bound to the digest of the shown `conventions`
  text; `REVIEW_VOICE_NO_COMMANDS=1` until the repository's config bytes are consented to.
- **FR-007**: Binaries through `tervin_core::binaries`; the bundle path from a host's plugin list (004
  US3) or a Settings row; `REVIEW_VOICE_DATA_DIR` unset so the owner's store is the voice, set by tests only.
- **FR-008**: The 45-minute bound and the 10 s grace carry their reason beside the constant;
  `docs/PERFORMANCE.md` gains a row for a review's wall time.

**Key Entities**: `VoiceRun { run_id, head, exit_code, wall_ms, report: ReviewReport, explain? }`;
`FindingRow { finding_id, tier, requested_severity?, path, line, text, reach?, held_reason?,
verifier? }`; `FeedbackPress { finding_ref, action, reason?, replacement?, result }`; `PolicyRow {
policy_id, version, active, rules[{ rule, owner_signal_count, contradicting_signal_count,
confidence, evidence_event_ids, activatable, blocked_because? }] }` (approval is per `policy_id`);
`PostRequest { pr, head, run_id, event, comments[], preview_digest }`.

## Success Criteria

- **SC-001**: A Task's diff gets review-voice findings pinned to its lines without leaving Tervin: on a
  PR today, on a local branch once US5's change lands; by test with the fixture and the real bundle.
- **SC-002**: No GitHub write happens without a sheet the user answered, by
  `post_is_never_spawned_with_confirm_before_the_sheet_is_answered` and the enumeration test.
- **SC-003**: Every press on a finding row is exactly one `feedback` process, and the store then
  holds one record per (run, finding, action), by test on the real bundle.
- **SC-004**: Of two approved Tasks, one carrying a `blocking` finding never merges, on 013's harness.
- **SC-005**: No row claims a finding, tier, reach, verifier result or policy state Tervin did not
  read from a run or from `policy show`; a `held` finding is never drawn as blocking.

## Assumptions

- `explain --json` carries each finding's reach and verifier verdict; the field names are pinned by the
  captured fixture, and if reach is absent there it is read from `<runDir>`'s scores file, kept "so
  explain can show its working" (`help.ts:586`). Not verified against 1.21.1's output.
- Tier words are `blocking`, `important`, `minor` (`ARCHITECTURE.md:331,469,485`); `policy show`
  prints JSON (`help.ts:386`: "JSON or a one-line result"), and a one-line answer is drawn verbatim.
- The fixture report is captured from a real 1.21.1 run as a task of the plan; 013 US2 lands the
  queue and US5's change lands in review-voice before US3 is reachable; US1 and US4 need a PR,
  which 015 US1 composes; US2 and US6 need neither.

## Changes outside this repository

`~/Projects/review-voice`: `review --base <ref> [--staged]` (US5); `status --json`; reach and the
verifier verdict in `explain --json` where absent; a `codex exec` and `muse exec` runner behind
`REVIEW_VOICE_AGENT_RUNNER` (Edge Cases); the stale "does nothing yet" comment on `writes:` in
`templates/config.example.yaml`, since `evaluatePostingGate` enforces it. Owner's actions: update the
checkout from 1.14.0 and the three Claude installs. Commands to skills and the root manifest: spec 004.

## Decisions for the owner

1. The voice's rows sit in the Policy panel (D:1462) beside `.tervin/policy.yaml`, because both are
   consent against shown text; the alternative is the Context panel (D:1451) beside 004's plugin rows.
2. Which bundle runs: the newest a host reports (default; Codex's 1.21.1 today) or the checkout, which
   is 1.14.0 and has no `review --json`.
