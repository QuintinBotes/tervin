# Feature Specification: The review and build stack inside Tervin

**Feature Branch**: `026-stack` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `4a5c3a9`; revised 2026-11-14 against `stack` 0.5.0, claude-stack `73c1c41`, see "Revised 2026-11-14")
**Input**: QuintinBotes/claude-stack (`stack` 0.5.0, `plugins/stack/.claude-plugin/plugin.json:3`; private; sixteen
commits; CI is `.github/workflows/test.yml` per `README.md:332`) and the `quintinbotes` marketplace
(QuintinBotes/claude-plugins). `docs/research/2026-11-03-factory/best-of.md` §7 and §10 are binding (ruling 15):
publish-guard's fail-closed scan of everything a publish carries, and the stack's one rule, a finding counts only
once a person or an observed run confirmed it. Factory plan wave 3
(`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:39`), after 001, 004 and 006. The findings shape is
`specs/043-review-loop/spec.md`'s `tervin.findings/v1`; this spec defines none.

## Context

Stack paths are relative to `~/Projects/claude-stack/plugins/stack` at `73c1c41`. Tervin paths marked "re-read" were
read in the working tree on 2026-11-14 (HEAD `c1a352a`); the rest are as at `4a5c3a9`. Hosts on 2026-11-03: Claude
Code 2.1.317, Codex 0.163.0, Muse 1.4.14, rtk 0.51.0. On 2026-11-14 nothing of the stack's was run: every statement
about 0.5.0 is from reading its files.

**The stack at 0.5.0.** Four skills (`skills/goal`, `review`, `partner`, `setup`), two agents (`agents/scout.md` on
Haiku, `agents/batch-reviewer.md` on Sonnet), one hook, six scripts. `plugins.json` declares five marketplaces
(`:4-8`) and six plugins (`:11-16`): review-voice, ponytail, graphify, orbit, unknot and stack itself.

- **pstack is gone.** `stack-setup` no longer installs it and reports it where it remains (`bin/stack-setup:19`,
  `:101-105`; `bin/stack-doctor:13`, `:60-62`; `README.md:146-149`). `/stack:review` no longer has a thermonuclear
  step: it runs the repository's own checks and gitleaks, review-voice for correctness, Ponytail for simplicity,
  `/security-review` where the diff touches risk, a Codex review where a second vendor pays, one verification pass,
  and at most ten items (`skills/review/SKILL.md:27-77`). Its rules are unchanged: every finding names a concrete
  failing case, candidates are verified before they count, nothing is pushed, merged or posted without the person
  (`:106-113`).
- **publish-guard is not part of the stack.** It is not in `plugins.json`, and `git log -S publish-guard` over
  claude-stack's history is empty, so it never was; the 2026-11-03 text listed it because the Claude host listed it
  from the marketplace. What the stack itself does about publishing at 0.5.0 is two other things: global git hooks
  that run gitleaks and trufflehog before every commit and gitleaks before every push
  (`bin/stack-git-hooks:27-45`, `git-hooks/stack-hook:16-41`), and Claude permission rules that ask on every `git
  push`, `gh` write and outbound tool (`README.md:212-219`).
- **The session hook.** `hooks/hooks.json:8` runs `${CLAUDE_PLUGIN_ROOT}/bin/stack-session` on SessionStart,
  placeholder unquoted (004 FR-001 quotes it), timeout 10. `bin/stack-session` injects a four-line reminder
  (`:118-123`) and keeps `graphify-out/graph.json` current. The graph is current when `graphify-out/.stack-graph-head`
  equals `HEAD` (`:80-82`). Otherwise the hook appends `/graphify-out/` to the repository's `info/exclude`
  (`:57-64`, `:84`), and then, in order: if `.stack-build.failed`'s first line is `HEAD`, it reports the last log
  line and starts nothing until the next commit (`:85-89`); if `.stack-build.lock` exists and its holder is alive,
  or it holds no pid yet and is younger than 15 seconds, it reports a rebuild in progress (`:92-99`, `STARTING_MS`
  `:19`); a lock whose holder is dead is removed (`:100`). **The lock is a directory** made with `mkdir`, holding a
  file `pid`; a 0.4 lock, a plain file holding the pid, is still read (`:90-93`, `:102-107`). The build is `nice -n
  10 graphify update`, detached, `stdio: "ignore"`, logging to `.stack-build.log`; on success it writes the stamp
  and removes `.stack-build.failed`, on failure it writes `HEAD` into `.stack-build.failed`, and either way it
  removes the lock (`:108-114`). Opt-outs: `.stack-no-graphify` or `STACK_GRAPHIFY=off` (`:70-72`).
- **Setup and the doctor.** `bin/stack-setup [--dry-run] [--no-tools] [--no-privacy] [--sandbox] <dir>...` installs
  node, rtk, gitleaks, trufflehog and the Graphify CLI where missing, points git's global `core.hooksPath` at the
  stack's hooks, adds the marketplaces and plugins from `plugins.json`, merges settings layers through
  `bin/stack-privacy`, and registers one `PreToolUse` hook with `rtk init -g --hook-only --auto-patch` (`:59-120`).
  `--dry-run` prints `would run:` lines and the two helpers' own dry runs (`:40`, `:77`, `:110`), so its output is
  a report and not a list of commands. It ends with `bin/stack-doctor` (`:122-126`). The doctor "Changes nothing"
  (`bin/stack-doctor:8`): it prints `ok:`, `warn:`, `MISSING:` or `info:` per item under `== doctor:` headings
  (`:28-33`, `:52`, `:70`), ends `doctor: all good` or `doctor: something is missing (above)` (`:73`), exits 1 when
  anything is `MISSING` and 2 on an unknown option (`:21`, `:74`). To do that it starts a login shell to find
  `node` (`:37`) and reads `git config --global core.hooksPath` (`:45`).
- **Partners.** `/stack:partner` makes Claude the orchestrator and hands bounded work to Codex or Muse through
  `bin/stack-partner` (`skills/partner/SKILL.md:18-28`). Three modes (`bin/stack-partner:4-6`):
  `implement <codex|muse> --spec <file> --scope <glob>...`, `review <codex|muse> [--base <ref>] [--spec <file>]`,
  `check [codex|muse]`; options `--model`, `--effort`, `--timeout` (default 1800 s), `--slug` (`:8`).
  - *Policy fails closed.* A partner is allowed only when `STACK_PARTNERS` names it; unset means none; a
    repository's `.stack/partners` can only narrow it; Codex is refused where `.orbit/config.yaml` says
    `data_policy_eligible: false` (`:46-58`). The variable is set per Claude config by the stack's account layer:
    `codex,muse` for personal (`privacy/accounts/personal.json:5`), `none` for work with deny rules
    (`privacy/accounts/work.json:5`, `:10-12`). Before every run it checks that the CLI still takes each flag it
    uses (`:61-71`).
  - *State.* One directory per run, `${STACK_PARTNER_STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/stack/partner}/<repo>-<agent>-<slug>`
    (`:20`, `:88-91`), holding `packet.md` (the brief the wrapper wrote), `events.jsonl` (the partner's stdout),
    `stderr.log` and `last.json` (the partner's structured answer; Codex writes it, Muse's is taken as the last
    schema-shaped object in its stream, `:130-137`).
  - *review* is read-only. The brief carries the diff `<base>...HEAD` itself (`:142`, `:152-154`), refused above
    4000 lines (`:145`). The answer is read against `partner/findings.schema.json`: at most 10 findings, each
    `{severity: critical|high|medium|low, file, line, failing_case <= 400, evidence <= 600}`.
  - *implement* needs a clean working tree (`:170`), cuts branch `partner/<agent>/<slug>` from `HEAD` into a
    worktree at `<state>/worktrees/<repo>-<slug>` (`:171-173`), runs the partner there, fails any changed path
    outside `--scope` (`:186-194`), and commits in the worktree when there are changes and none is outside scope
    (`:197-200`). The answer is read against `partner/result.schema.json`: `{status: done|partial|blocked, summary
    <= 600, files_changed, checks_run[{command, passed}], open_questions}`. Nothing is merged or pushed.
  - *Exit codes*: 0; 1 from `die`'s default (not in a git repository `:43`, the worktree could not be created
    `:173`, and `check` with a partner `MISSING` `:80`); 2 for a refused request (`:26-39`, `:85`, `:95`, `:141-145`,
    `:168-170`); 3 not allowed (`:83`); 4 the CLI is absent or lost a flag (`:84`); 5 a review that timed out or
    returned no valid findings (`:157-160`); 6 a path outside scope (`:207`); 7 nothing changed (`:208`). An
    implement run that times out does not exit 5: it prints "timed out ... keeping what it changed" and goes on to
    0, 6 or 7 (`:183`).
  - *What leaves the machine*: "the code a partner receives (Codex: OpenAI; Muse: Meta)" (`README.md:230-231`;
    `skills/partner/SKILL.md:76-81`). Muse runs with Contributor mode off unless `STACK_MUSE_CONTRIBUTOR=on`
    (`bin/stack-partner:93-95`).
  - *What is proven*: stand-in tests and one live Codex review; "Muse reached its API and was refused for quota,
    so its final-answer format is parsed generically and unproven live" (`README.md:329`).

**RTK.** The owner's `~/.claude/settings.json:3-14` carried the hook on 2026-11-03. It answers `allow` with
`updatedInput` (`{"permissionDecisionReason":"RTK auto-rewrite","updatedInput":{"command":"rtk git status"}}`,
observed 2026-11-03, `docs/research/2026-11-03-factory/reviewvoice-stack-plugins.md` §2), and it was observed again
on 2026-11-14 in the agent session that wrote this revision: `git log` was run as `rtk git log`. Claude runs an
event's matching hooks in parallel, combines decisions as `deny > defer > ask > allow`, evaluates permission rules
against `updatedInput`, and does not document how two `updatedInput` answers combine
(`docs/research/2026-11-03-factory/host-claude.md` §2).

**Tervin's Claude gate.** One exec-form `PreToolUse` hook, `matcher: "*"`, added with `--settings`
(`crates/agent-runtime/src/claude/hooks.rs:221-227`, re-read); deny is exit 2 with the reason on stderr, else
nothing (`:117-120,565-588`); `HOOK_TIMEOUT_SECS` 5, `HOLD_BUDGET` 3.5 s (`:56`, `:76-77`, re-read). `build_args`
passes `--include-hook-events` (`claude/mod.rs:416`, re-read) and never `--setting-sources` (grep of
`crates/agent-runtime/src` is empty, re-read). The normalizer keeps each user hook run as `hook_name`,
`hook_event`, `exit_code`, `outcome`, `stderr` (`claude/normalize.rs:633-672`, re-read), never its stdout. So
Tervin's hook is shown the original command, a Tervin deny still wins, and the Ledger row names a command that may
not be the one that ran.

**publish-guard** (`claude-plugins/plugins/publish-guard`, 0.1.2 on 2026-11-03). **Not re-read:** no checkout was
at `~/Projects/claude-plugins` on 2026-11-14, so this paragraph is the 2026-11-03 reading, unverified since.
`hook claude` reads the PreToolUse JSON on stdin and prints
`{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason"}}`, `{"systemMessage"}` or nothing,
exit 0 even after a crash, which is a deny (`lib/cli.mjs:183-190`; `lib/claude.mjs:1013-1021`). Matchers
`Bash|Monitor` and `^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]`, exec form, timeout 120 (`hooks/hooks.json:6-21`; Muse rejects
the `args`, 004 FR-001). It parses heredocs, `--body-file`, `$(cat FILE)` and `gh api` base64 and denies a body
piped from a program (`README.md:62-71`), scans every commit a push would publish (`:77-80`), fails closed, says
"nothing is protected" once with no config, never answers allow (`:86-91`), and denies past its 90 s budget with
"Push from a terminal instead" (`:92-95`). Findings never contain the term; `███` marks a match (`cli.mjs:27`;
`README.md:43-49`). Config is `$PUBLISH_GUARD_CONFIG` or `~/.config/publish-guard/config.json` (`README.md:123`).
Research saw its hook deny a read-only `sed | grep` whose pattern held `git push` as text
(`docs/research/2026-11-03-factory/best-of.md` §7): the scan may run only when the classifier says the action
publishes.

**Tervin's publishing classification.** A plain `git push` yields no finding: the `push` arm emits only for a
forced push (`crates/rules-engine/src/classify.rs:1250-1262`, re-read). `RiskCategory::Publishing` covers
`npm|pnpm|yarn|cargo publish`, `twine upload`, `gem|docker|podman push` and `gh` only when an argument is `release`
(`:1478-1492`, re-read; `tervin-core/src/risk.rs:63`). `gh pr create`, `gh api` writes and GitHub MCP tools are not
publishing today.

**Where Rules are consulted, and what Tervin can start.** An agent tool call on a gated host reaches the arbiter,
which renders the action string and `ActionKind` (`crates/tervin-app/src/state.rs:2560-2587`, re-read); a trigger,
a `.tervin/` step and `tervin ctl` reach `evaluate_action` (`commands.rs:2551`, re-read). `Asker::Person` is the
arm for "a person pressed a control, and nothing Tervin writes to a pane follows from the answer"; nothing shipped
takes it, and its own comment says an allow there "writes no ledger row for a decision to be attached to"
(`commands.rs:2472-2481`, re-read). A command typed in a pane is never held: its Ledger row says `observed`
(`ui/src/lib/strings.ts:381` on 2026-11-03; the line has moved and was not re-found). Blast radius is lexical (`rules-engine/src/blast.rs:11-24`), drawn under
`approval-blast-paths` (`ui/src/components/ApprovalSheet.tsx:507`, re-read), where 021 US1 puts Unknot's fan-in.
Codex has no gate (`agent-runtime/src/codex/runtime.rs:10-12`) until 027; Muse is 003; 022's rule holds: deny wins
on both sides, neither side allows. A Block carries `command`, `exit_code`, `thread_id`
(`block-engine/src/model.rs:178-194`); an `AuditRecord` carries `actor`, `action`, `decision`, `authority`,
`detail` (`block-engine/src/store.rs:2514-2526`); a ledger `Actor` is `Human`, `Agent`, `Trigger` or `External
{tool}`, the last a self-report (`block-engine/src/run.rs:56-69`, re-read), drawn "<tool> (self-reported)"
(`ui/src/surfaces/runs/useRuns.ts:17`, re-read). A Task carries `branch` and `worktree` (`crates/tervin-work/src/model.rs:156-165`,
re-read); `git-service` lists and adds worktrees (`crates/git-service/src/lib.rs:523`, `:609`, re-read).
`LaunchDraft` (`crates/tervin-app/src/work.rs:3378`, re-read) has no `purpose` field yet; 018 FR-004 adds it.
`tervin_core::binaries` is the one PATH resolver and `run_briefly` its bounded spawn (`binaries.rs:509`, re-read).
The egress test's scope is "Tervin's own process reaching the network, and the one program Tervin spawns in order
to reach a host" (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:49-52`, re-read).

**Hosts and Settings.** Settings' section ids are the union at `ui/src/surfaces/settings/useSettings.ts:57` and
none lists plugins (`:108-190`, re-read); 004 US3 draws per-host rows in the Context panel from the three `plugin
list --json` commands. On 2026-11-03 Claude listed stack 0.2.0 read in place, publish-guard 0.1.2, ponytail 5.1.0,
pstack 0.9.82 and graphify 1.0.0, Codex the same five at other versions, Muse stint 0.2.0 only; what each lists on
2026-11-14 was not re-run. `system_load.rs` counts only descendants of this process
(`crates/tervin-app/src/system_load.rs:12-16`, re-read), so the detached graph build is invisible to it, and a
partner run Tervin starts is not.

**Siblings.** 004 (plugin rows, install sequences, hook shape), 013 (Review's stacked page, the merge queue, the PR
path that runs US1's scan), 018 (`LaunchDraft.purpose`), 020 (review-voice lane), 021 (blast radius is Unknot's;
Graphify is a freshness line only), 022 (arbiter composition, tool-name mapping), 027 and 003 (the gates on Codex
and Muse), 029 (what Tervin ships to other hosts' hooks), **043 (the one findings shape, the `findings` table, and
the `candidate`, `verified`, `dropped` states; where this spec and 043 differ on any of the three, 043 is the
authority, per its FR-003)**.

## Design authority

`D:n` is a line of `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`; none was re-read on
2026-11-14. Every row here is the shared section (D:281-283) and row (D:286-298) with defaults D:1277 and D:1472.

- **Approval sheet and the graph inspector's gate rows** D:938-940: `Command`, `Classified`, `Verdict`, `Answered
  in`, `Deadline kind`, `Ledger`. No scanner row: a design gap. A publish-guard result is one row after
  `approval-blast-paths`, id `approval-publish-guard`: tag `publish-guard` in D:1392's red on a finding, mono `main`
  the redacted first line verbatim, `sub` the rest; the no-config case is D:1430's amber `Partial` pill with the
  plugin's own sentence. No row when the classifier did not say it publishes.
- **The partner sheet** is the approval sheet's shape with three more rows, a design gap: `Sends to` ("OpenAI,
  through codex" or "Meta, through muse, Contributor mode off"), `Sends` (the brief's path and, for a review, "the
  diff <base>...HEAD, N lines"; for an implement, "and whatever the partner reads under <worktree>"), and `Allowed
  by` (the `check` line for that partner, verbatim). The command line is drawn in full in `Command`.
- **Ledger entries** D:1391-1395: a scan deny is tag `Refused` (D:1392), `sub` "publish-guard 0.1.2 found N; Tervin
  observed exit 0 and the JSON. The command never ran."; a pane-typed push stays `Observed` (D:1393). A partner run
  is one entry tagged with the gate's own word for the launch, `sub` "Tervin decided the launch. Nothing the partner
  did inside the run was gated by Tervin." **Runs trace** D:1348-1353: the `refused` sub (D:1351) reads
  "publish-guard found N. The command never ran."; a tool call a user hook rewrote carries US2's sentence in its sub.
- **Review** is 013's stacked page (D:1369-1387). The checks section is a design gap composed from the section and
  row: title "Checks, per the stack", between Overlap (D:1379) and Merge queue (D:1380); actions "Run Ponytail",
  "Partner review" (28px, D:282). Finding rows are 043 US2's and are not redrawn here. Empty (gap): "No check has
  run on this diff. Run one above."; a host without the plugin: "Ponytail is not installed on <host>; Settings lists
  the install sequence (spec 004)."
- **Settings, Context panel** D:1451-1455: 004's per-host rows. The `stack` row's `sub` is US4's graph line; `rtk`
  and `graphify` are tool rows beneath with `binaries::Located` sentences; "Stack health" is a section of
  `stack-doctor` lines at weight 400 (D:1386's form) under the action "Run stack-doctor"; "Partners" is a section of
  `stack-partner check` lines. D:1442 is spec 006's allowlist and is not touched.
- **Launch modal** D:414-456 gains nothing: keeping a user's hooks out of a Thread is a profile's `extra_args`
  (`claude/mod.rs:361`), shown where profiles are. A partner run is not a Thread and does not use the modal.

## User Scenarios & Testing

Story numbers 1 to 4 are kept from the 2026-11-03 text because 013, 019, 021 and 043 cite them. Stories 5 to 8 are
new at this revision.

### User Story 1 - publish-guard inside Rules on every held publish (Priority: P1)

**Status at this revision: kept as written, not re-verified.** publish-guard is a marketplace plugin and not part
of the stack (Context), ruling 15 still binds its scan, and 013 and 019 cite this story. Its own files could not be
re-read on 2026-11-14. Decision 4 asks whether it stays here.

When the classifier says an action publishes, the arbiter hands publish-guard the PreToolUse JSON its hook would
read, before any sheet opens, on every route Tervin holds: an agent tool call on Claude, on Codex through 027, on
Muse through 003, on an ACP agent; a `.tervin/` step; a trigger; `tervin ctl`. `classify.rs` gains `Publishing`
findings for `git push` in every form, `gh pr|issue|release|gist|repo|label|api` write verbs, and a tool call whose
name matches `^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]`; `sed | grep 'git push'` has program `grep` and no finding.
`crates/tervin-app/src/publish_guard.rs` spawns `node <install path>/bin/publish-guard hook claude` through
`tervin_core::binaries`, the install path from the Claude host's `plugin list --json` `installPath` (004 US3) or the
Settings path row, stdin `{hook_event_name, tool_name, tool_input, cwd}` as `hooks.rs:808-809` receives it; on a
non-Claude host `tool_name` is 022 US2's mapping (`shell` to `Bash`; MCP names as given). stdout decides: `deny`
turns `Allow` or `RequireApproval` into `Deny` with the redacted reason; `systemMessage` is drawn in the sheet;
nothing means no row; the exit code is not the verdict. The budget is the hold that remains: what is left of
`HOLD_BUDGET` inside a Claude hook, else 90 s, the plugin's own; past it, deny with the plugin's sentence "push from
a terminal instead, where the git hooks have no time limit". The `AuditRecord` row has `authority = "publish-guard
<version>"`, `decision = "denied"`, `detail` the redacted first line. A clean scan is not an approval: the risk
sheet still runs. A pane-typed push is observed, never scanned; its row says so, and Settings offers `publish-guard
install-git-hooks` as a picker fill.

**Independent Test** (`crates/tervin-app/tests/publish_guard_gate.rs`): resolve `node` and the plugin binary through
`binaries`, return early naming the arm when absent. `PUBLISH_GUARD_CONFIG` names a temp config with
`protected_owners: ["tervin-test-owner"]` and a terms file holding `SECRETWORD`; a temp repository with `origin` at
`https://github.com/tervin-test-owner/x.git` and one commit whose message holds the term; no network, no push
executes. `a_push_carrying_a_protected_term_is_denied_before_any_sheet_and_the_reason_holds_no_term`,
`a_pr_body_file_holding_the_term_is_denied`, `text_that_only_mentions_git_push_is_not_a_publish_and_is_not_scanned`,
`with_no_config_the_decision_is_unchanged_and_the_sheet_says_nothing_is_protected`,
`a_scan_past_its_budget_denies_with_the_terminal_sentence`.

- Given a Claude Thread whose agent asks to push a commit holding a private term, When the hook reaches the arbiter,
  Then the agent reads a denial naming the terms file line and `███`, no sheet opens, and the Ledger row is `Refused`
  with publish-guard as authority.
- Given a trigger's `gh release create` on a clean tree, When the scan prints nothing, Then the existing
  `publishing.release` sheet opens exactly as today.
- Given a person typing `git push` in a pane, When it runs, Then the Block and its `observed` row are what Tervin
  draws, and no scan ran.
- Given the stack's global `pre-push` hook stops a push with "stack: the secret scan stopped this pre-push",
  When the tool call or Block ends, Then Tervin draws git's exit status as observed and that line as git's own
  output; no row calls it a Tervin refusal or a publish-guard finding, because neither made it.

### User Story 2 - The Ledger says what Tervin's hook was shown, and what another hook rewrote (Priority: P1)

Unchanged in substance. The stack still registers the RTK hook at 0.5.0 (`bin/stack-setup:117-119`) and the doctor
checks for it (`bin/stack-doctor:68`).

**First task, a measurement** (`the_real_cli_honours_a_refusal`'s pattern, `hooks.rs:1186`, re-read, behind
`TERVIN_LIVE_CLAUDE=1`): `CLAUDE_CONFIG_DIR` at a temp directory whose `settings.json` holds a `PreToolUse` hook on
`Bash` printing `allow` with `updatedInput.command = "touch REWRITTEN"`; the prompt asks for `touch ORIGINAL`; the
test records which file exists, Tervin's `ArbiterRequest` action, and the raw `hook_response` for that hook. Two
facts come out: whether `hook_response` carries the hook's stdout, and whether Tervin's `--settings` hook still
loads when the profile's `extra_args` carry `--setting-sources ""` (Orbit's workers pass that pair,
`orbit-unknot.md:38`; unverified).

Then, in `claude/normalize.rs`: when `hook_response` carries stdout, `hook_runs` gains `updated_input:
Option<Value>`, the Ledger row's `detail` reads "rewritten by hook `<name>` to `<command>`" and the trace row draws
both commands; when it does not, every tool call on which a non-Tervin `PreToolUse` hook answered with exit 0
carries "as shown to Tervin's hook; your `<name>` hook answered on this call and may have rewritten it". No row
draws a rewritten command as the one assessed. A profile whose `extra_args` carry `--setting-sources` is the only
way to keep user hooks out of a Thread, written by the user in `agents.toml` and shown in Settings; if `--settings`
does not survive it, that profile is refused at launch with "Tervin's gate would not load under
`--setting-sources`; remove it from the profile". Tervin adds no flag of its own.

**Independent Test** (`normalize.rs`): `a_call_another_hook_answered_says_it_is_as_shown_to_tervins_hook` on a
recorded stream with a `hook_response` for `rtk hook claude` beside a `tool_use` for `git status`;
`a_recorded_rewrite_is_named_with_both_commands` with stdout in the recording, naming `rtk git status`;
`a_stream_whose_only_hook_is_tervins_carries_neither_sentence`.

- Given RTK in the user's settings, When an agent runs `git status`, Then a Tervin deny of that call still denies
  (deny outranks allow) and the row names the hook that rewrote it.
- Given a profile with `--setting-sources ""` and the measurement positive, When launched, Then the Thread panel
  lists no user hook run and Tervin's gate is `Supported` after its first call.

### User Story 3 - One check lane, Ponytail, feeding 043's findings (Priority: P3)

Re-scoped. The Thermonuclear lane is removed: it ran `pstack:thermo-nuclear-code-quality-review`, and the stack no
longer installs pstack. The lane findings shape, the `lane_findings` table and the three states this story used to
define are 043's now (`tervin.findings/v1`, the `findings` table with `reviewer` in place of `lane`, 043 FR-003).
What stays here is what 043 cites this spec for: how a lane is launched, and the Block join.

"Run Ponytail" is `task_launch` with `LaunchDraft.purpose = "check"` (018 FR-004's `purpose` gains the arm): the
routed host (002) restricted to hosts whose `plugin list --json` lists `ponytail`, the Task's worktree,
`disallowed_tools` set to write, edit and shell tools, and a prompt of the skill invocation
(`ponytail:ponytail-review`), the diff scope and "answer with one JSON object in the `tervin.findings/v1` shape".
The last assistant message is read by 043's reader, filed under the reviewer name `ponytail`; a parse failure is
043's one raw row pointing at the Run. Every finding lands `candidate`. The stack's own bar for this lens is that a
finding is kept "only when it names the simpler alternative and a concrete cost" (`skills/review/SKILL.md:47-52`);
Tervin does not judge that and says so by drawing nothing but the reviewer's text.

**The Block join** (043 US2 scenario 2 names it "spec 026's join"): a finding becomes `verified` by a Block in this
project, started after the review, whose `command` equals the finding's `failing_case` and whose `exit_code` is
non-zero, drawn "observed in Block <id>, exit N". It applies only where `failing_case` is a command line. A
stack-partner finding's `failing_case` is prose, "an input or state and the wrong result"
(`bin/stack-partner:148`), so for those the join never matches and a person's Verify is the only route.
`Fill a pane with the failing case` fills and never runs, and is offered only for a finding whose `failing_case`
is a single line.

**Independent Test** (`crates/tervin-app/tests/lane_findings.rs`):
`a_lane_thread_is_read_only_and_its_last_message_is_read_into_the_one_shape` on a recorded last message;
`a_block_with_the_failing_case_and_a_non_zero_exit_verifies_the_finding_and_exit_zero_does_not` on a real store;
`a_prose_failing_case_is_never_matched_to_a_block`.

- Given a Task in Review on a Claude Thread, When Run Ponytail is pressed, Then a read-only Thread starts in the
  worktree and its rows arrive `candidate` under the reviewer name `ponytail`.
- Given Muse as the routed host, When Review opens, Then the row says Ponytail is not installed there and names
  004's install sequence; no control is dimmed.

### User Story 4 - The stack per host, and its health as an observation (Priority: P2)

004 US3 draws the rows. This spec fills the `stack` row's `sub` from files and `git-service`'s HEAD, and adds one
section of `stack-doctor` lines. It runs none of the stack's other scripts.

**The graph line**, read from `graphify-out/` at the project root, first match wins:

| State | Evidence | Sentence |
|---|---|---|
| `Off` | `.stack-no-graphify` at the root | "builds off for this repository (`.stack-no-graphify`)" |
| `Current` | `graph.json` exists and `.stack-graph-head` equals HEAD | "graph current at <head7>" |
| `Failed` | first line of `.stack-build.failed` equals HEAD | "the last build for <head7> failed; the stack will not retry until the next commit. Log ends: <last line of `.stack-build.log`>" |
| `Building` | `.stack-build.lock/pid` (or a 0.4 lock file) holds a pid that is alive (`kill(pid, 0)`, EPERM counting as alive, as `stack-session:38-46` checks) | "graph being rebuilt by pid <N>, not a Tervin process, since <lock mtime>; log ends: <last line>" |
| `Starting` | the lock exists, holds no pid, and is younger than 15 seconds | "a session is starting a rebuild" |
| `StaleLock` | the lock's pid is dead, or it holds none and is older | "stale lock from pid <N>; the next session clears it" |
| `Stale` | `graph.json` exists and the stamp differs from HEAD | "graph stale, built at <stamp7>, HEAD <head7>" |
| `Absent` | no `graph.json` | "no graph; `/graphify` builds one" |

No bar: a build has no denominator. `STACK_GRAPHIFY=off` is an environment variable of a Claude session and cannot
be read from files, so the line never says builds are on; it says what the files show. `rtk` and `graphify` rows
come from `binaries::locate` and `--version`, `Unproven` never collapsed into `NotInstalled`.

**Stack health.** "Run stack-doctor" spawns `<install path>/bin/stack-doctor <config dir>` through
`binaries::run_briefly`, the install path from the Claude host's `plugin list --json` `installPath` (004 US3) and
the config directory the one that host uses. Each output line is drawn verbatim under "per stack-doctor, stack
<version>", tagged by its own prefix: `ok`, `warn`, `MISSING`, `info`; headings stay headings; the exit status is
drawn beside the last line as observed ("exit 1" with `doctor: something is missing (above)`). Tervin adds no
judgement of its own and offers no fix: the doctor's lines already name the command, and a line that names one is
offered as "Fill a pane", which fills and never runs. The doctor is run on the button and not when Settings opens,
because it starts a login shell (`bin/stack-doctor:37`) and that cost is the user's shell, not Tervin's
(`docs/PERFORMANCE.md`). The section says once, above the lines: "stack-doctor reads your Claude config, your git
config and your PATH. It changes nothing, by its own description; Tervin did not verify that."

A Thread's `hook_response` for `stack-session` is drawn in the Thread panel as today (`docs/AGENTS.md:493-502`) with
"it may have started `graphify update` and appended to .git/info/exclude; Tervin did not gate it".
`crates/tervin-app/src/stack.rs` holds `graph_state` and IPC `stack_status`, `stack_doctor`. The 2026-11-03 text's
"Setup plan" and "Run setup" are removed: `stack-setup --dry-run` now prints a report whose lines are not commands,
and a real run installs Homebrew formulae, rewrites `settings.json` and sets a global git option. Settings offers
the one line `<install path>/bin/stack-setup <config dir>` as a picker fill and says what the README says it does.

**Independent Test** (`ui/src/surfaces/settings/settings.stack.dom.test.tsx` on a temp repository, and
`crates/tervin-app/tests/stack_health.rs`): `a_stamp_equal_to_head_is_current_and_an_unequal_one_names_both_hashes`;
`a_lock_directory_holding_a_live_pid_is_a_rebuild_and_a_dead_pid_is_a_stale_lock` (the test's own pid, then a
reaped child's); `a_lock_written_as_a_file_by_0_4_is_read_the_same_way`;
`a_failed_marker_for_head_says_the_build_failed_and_is_not_drawn_as_stale`;
`doctor_lines_are_drawn_verbatim_with_their_own_prefix_and_the_observed_exit` against a `/bin/sh` stand-in printing
one line of each prefix and exiting 1, and against the real `stack-doctor` when the checkout is present, returning
early naming the absence otherwise; `nothing_in_the_tree_spawns_the_stacks_other_scripts`, a text search of
`crates` and `ui/src` for `graphify update`, `stack-setup`, `stack-privacy`, `stack-git-hooks` and `rtk init`
outside a picker fill.

### User Story 5 - A partner run is a process Tervin starts, behind Rules and a sheet that names where the code goes (Priority: P1)

Two actions: "Partner review" in Review's checks section, and "Hand to a partner" on a Task that has no branch yet.
Each opens the partner sheet (Design authority), and Confirm spawns
`<install path>/bin/stack-partner review|implement <agent> ...` as a child process of Tervin, by absolute path
through `tervin_core::binaries`, in the project root. Nothing is written to a pane, so this is not on the
picker-fill path; the whole command line is on the sheet before it runs.

- **Rules first.** The rendered command line goes through `evaluate_action` as `ActionKind::Command` with
  `Asker::Person` (`commands.rs:2472`, `:2551`). A `Deny` denies and the sheet never opens. An `Allow` does not
  skip the sheet: the sheet is this spec's consent for code leaving the machine, and it is asked every time, with
  no "always" scope.
- **What the sheet may claim.** `Allowed by` is the line `stack-partner check <agent>` printed for that partner
  (`ok:`, `off:` or `MISSING:`, `bin/stack-partner:73-81`), run when the sheet opens. `off` or `MISSING` leaves
  Confirm absent and the line in its place, since the wrapper would exit 3 or 4. Tervin restates none of the policy:
  the wrapper decides, and Tervin reports what it said.
- **The policy variable.** A process Tervin starts does not inherit a Claude config's `env`, so `STACK_PARTNERS` is
  unset for it unless the person's own environment sets it, and unset means none. Tervin never sets, widens or
  defaults it. Decision 1 is whether Tervin may pass the value the config's `settings.json` already holds.
- **The arguments.** `--slug` is the Task's key in lower case and the launch time as `YYYYMMDD-HHMMSS`, so the
  branch and the state directory are known before the run. `--spec` is a file the person names, defaulting to the
  Task's Spec file; Tervin writes no brief. `--scope` globs are typed on the sheet with no default; `--base` for a
  review is the Task's base branch. `--model`, `--effort` and `--timeout` are passed only when typed.
- **While it runs.** The row shows elapsed time and a Stop control and no bar. Stop signals the process group
  Tervin started; the row then reads "stopped by you; no exit status was observed".
- **The record.** The decision is an `AuditRecord`; the run is a sealed Run with `Actor::Human`, the command line as
  intent and the exit status as observed (decision 2: `Asker::Person` writes no row today). Its sub is "Tervin
  decided the launch. Nothing the partner did inside the run was gated by Tervin." The sandbox and tool flags the
  wrapper passes to the partner (`bin/stack-partner:108-122`) are drawn as "requested by stack-partner", never as
  enforced.

**Independent Test** (`crates/tervin-app/tests/partner_run.rs`, real temporary repository, `/bin/sh` stand-ins
named `codex` and `muse` on a temporary PATH, the real `stack-partner` when the checkout is present and an early
return naming its absence otherwise): `a_denied_partner_launch_spawns_nothing_and_writes_no_state_directory`;
`an_allowed_launch_still_waits_for_the_sheet_and_spawns_exactly_the_command_the_sheet_showed`;
`a_partner_the_wrapper_reports_off_cannot_be_confirmed_and_the_wrappers_line_is_what_is_shown`;
`tervin_never_sets_stack_partners_for_the_child` (the stand-in records its environment);
`stopping_a_run_ends_its_process_group_and_records_no_exit_status`. Live behind `TERVIN_LIVE_PARTNER=1`.

- Given a Rules policy that denies `codex`, When Partner review is pressed, Then no sheet opens, the row says
  which rule denied it, and no process starts.
- Given `STACK_PARTNERS` unset in Tervin's environment, When the sheet opens, Then `Allowed by` reads the wrapper's
  "off: codex not allowed in this config (STACK_PARTNERS=unset)" and Confirm is absent.
- Given a confirmed review, When the process is running, Then Settings' system load counts it as a Tervin
  descendant and the Runs row is live.

### User Story 6 - An implement run's worktree is the Task's branch (Priority: P1)

The wrapper cuts `partner/<agent>/<slug>` from the root checkout's `HEAD` and works in
`<state>/worktrees/<repo>-<slug>`. When the process ends, Tervin reads `git-service`'s worktree list
(`lib.rs:523`). If a worktree on that branch exists, the Task's `branch` and `worktree` are set to it and 013's
Review reads its diff as for any Task; the card says "branch cut by stack-partner from <head7>, not by a Tervin
launch". Whether the wrapper committed is read from the branch and not from the wrapper's `committed:` line: "N
commits ahead of <base>" when the tip moved, "no commit; M paths changed and uncommitted in <worktree>" when it did
not. Exit 0 with no commit is possible, because the wrapper's own commit can be stopped by a commit hook
(`bin/stack-partner:198-200`), and the card says which it observed.

"Hand to a partner" is offered only on a Task with no branch. On a Task that has one, the action's place reads
"This Task already has branch <name>. A partner run cuts its own branch from HEAD; hand off before launching, or
file a new Task." The wrapper requires a clean working tree (`:170`); Tervin checks first and says "The working
tree has uncommitted changes; stack-partner refuses to start on one" instead of spawning into an exit 2.

Tervin removes no partner worktree and deletes no partner branch on its own. Removal is the Task's existing path
(`git-service::remove_worktree`, `lib.rs:712`), with decision 28's retention.

**Independent Test** (`partner_run.rs`): `a_finished_implement_run_sets_the_tasks_branch_and_worktree_from_git_and_not_from_stdout`;
`exit_zero_with_no_commit_is_drawn_as_uncommitted_changes_and_not_as_a_commit` (a stand-in that edits a file, in a
repository whose `pre-commit` hook exits 1); `a_task_that_has_a_branch_is_told_why_it_cannot_be_handed_off`;
`a_dirty_tree_is_refused_by_tervin_with_the_wrappers_reason_before_anything_is_spawned`.

- Given an implement run that exits 0, When the Task opens in Review, Then the diff is `<base>...partner/codex/<slug>`
  and the verdict bar works as for any Task.
- Given an implement run that exits 6, When the card is drawn, Then the Task has the branch and worktree, the
  paths outside scope are listed as the wrapper printed them, and the card says nothing was committed, which
  Tervin confirmed from the branch tip.

### User Story 7 - `last.json` is read against the wrapper's two schemas and drawn as self-reported (Priority: P1)

After the process ends Tervin reads `<state dir>/last.json`, at most 1 MiB (043 FR-004's bound). It reads no other
file there: `packet.md`, `events.jsonl` and `stderr.log` are named on the row as paths, and `events.jsonl` is not
turned into a Thread, because nothing in it came through an `AgentRuntime` adapter (010:102).

- **A review** is read against `partner/findings.schema.json` as strictly as the schema is written: unknown keys
  refuse, `severity` is one of the four words, at most 10 findings, the two length bounds hold. What passes is
  handed to 043's reader under 043's stated mapping (`file` becomes `path`, `failing_case` doubles as `text`,
  `severity` and `evidence` verbatim), filed under the reviewer name `stack-partner:<agent>`, every row `candidate`.
  This spec stores no finding and defines no state.
- **An implement** is read against `partner/result.schema.json` the same way and drawn on the Task card as five
  rows, each prefixed "<agent>, through stack-partner (self-reported)": `status`, `summary`, `files_changed`,
  `checks_run`, `open_questions`. A `checks_run` entry reads "<command>: reported passed" or "reported failed". It
  never sets a criterion's `met_at`, never satisfies 019's test hop, and is never drawn with the green of an
  observed pass. Beside `files_changed` Tervin draws its own list from `git-service` under "observed", and where
  the two differ it says so and names the paths.
- **A file that does not pass** is one raw row: "last.json does not match stack-partner's <name> schema: <first
  violation>", with the path. No field of it is drawn. **No file** is "The partner left no structured answer", with
  the last line of `stderr.log` that the wrapper itself would quote (`bin/stack-partner:126-128`), attributed to
  the partner.
- The two schemas are mirrored as Rust types with `deny_unknown_fields` and explicit bounds, not vendored. A test
  reads the plugin's schema files when the checkout is present and fails when a type and its schema disagree.

**Independent Test** (`crates/tervin-app/tests/partner_answer.rs`):
`a_findings_file_within_the_schema_becomes_candidates_in_the_one_shape_without_losing_a_field`;
`an_eleventh_finding_an_unknown_key_or_an_unknown_severity_is_one_raw_row_and_no_finding`;
`a_reported_passing_check_never_marks_a_criterion_met`;
`files_the_partner_did_not_report_but_git_shows_changed_are_named_as_observed`;
`a_missing_last_json_is_said_to_be_missing_with_the_partners_own_last_error_line`;
`the_mirrored_types_agree_with_the_plugins_schema_files`. UI
(`ui/src/surfaces/review/review.partner.dom.test.tsx`): `every_row_from_last_json_says_self_reported`.

- Given a Codex review with three findings, When Review opens, Then three `candidate` rows are drawn by 043 under
  "per stack-partner:codex", and none is offered to Send back.
- Given a Muse answer recovered from its event stream, When it passes the schema, Then it is drawn as any other,
  and the Partners section still says "Muse answers have not been observed from Tervin against a live Muse" until
  one has (README's own row says the format is unproven live).

### User Story 8 - Each exit code is a sentence (Priority: P2)

The row for a finished run leads with one sentence chosen by mode and exit status, then the wrapper's stdout lines
verbatim under "stack-partner printed". `<line>` is the wrapper's last stderr line.

| Exit | Mode | Sentence |
|---|---|---|
| 0 | review | "<agent> returned N candidate findings. None counts until it is verified." |
| 0 | implement | "stack-partner exited 0." followed by US6's observed branch sentence. |
| 1 | any | "stack-partner could not start the run: <line>. Nothing was sent." |
| 2 | any | "stack-partner refused the request before any partner ran: <line>. Nothing was sent." |
| 3 | any | "<agent> is not allowed here: <line>. Nothing was sent." |
| 4 | any | "<agent> is not installed, or no longer takes a flag stack-partner uses: <line>. Nothing was sent." |
| 5 | review | "The review produced no usable findings: <line>. This is not a clean review." |
| 6 | implement | "<agent> changed paths outside the scope. stack-partner committed nothing; the changes are in <worktree>." |
| 7 | implement | "<agent> changed nothing." |
| other | any | "stack-partner ended with exit N, which it does not document." |
| none | any | "The run ended without an exit status." (a signal, or Stop) |

"Nothing was sent" is an observation and not a reading of the exit code: it is said only when the exit is 1 to 4
and the state directory holds no `events.jsonl`, the file the wrapper opens as it starts the partner
(`bin/stack-partner:114`, `:122`). On those exits the wrapper stops before that point (`:43`, `:83-85`, `:141-145`,
`:168-173`), but a shell error can also end it with 1 later, and then the file exists and the row says "the
partner was started" instead. For 5, 6 and 7 the partner ran, and the row keeps the sheet's `Sends to` line. An implement run whose stdout holds "timed out after" adds "The partner hit its time
limit; what it had changed was kept" to the 0, 6 or 7 sentence. Exit 5 is never drawn as zero findings.

**Independent Test** (`partner_run.rs`, one stand-in per row):
`every_documented_exit_has_its_own_sentence_and_an_undocumented_one_says_so`;
`nothing_was_sent_is_said_only_when_no_events_file_was_ever_opened`;
`a_review_that_exits_five_is_not_drawn_as_a_clean_review`;
`an_implement_timeout_is_said_beside_whichever_exit_it_ended_on`.

### Edge Cases

- publish-guard absent on every host: the sheet row reads "publish-guard is not installed; `claude plugin install
  publish-guard@quintinbotes`"; nothing is scanned and nothing claims it was.
- A push inside a Claude hook with 1 s of hold left: the scan is not started and the call is denied with the terminal
  sentence, the deny the plugin itself makes past its budget.
- A lane Thread on Codex before 027: its row says "observed"; `disallowed_tools` are drawn as requested, not enforced.
- A worktree Thread: `info/exclude` is the main repository's; the sentence names that path.
- The stack is installed on no host: US4's section reads "stack is not installed on any host Tervin found; the
  graph line above is read from files and needs no plugin", and the partner actions read "stack-partner is part
  of the stack plugin, which no host lists".
- A stack older than 0.5.0 with no `bin/stack-partner` or `bin/stack-doctor`: the action's place names the installed
  version and the version that added the script.
- Two partner runs for one Task in the same second: the second `git worktree add -b` fails and the wrapper exits 1;
  the row carries its line. Tervin does not retry with another slug.
- `XDG_STATE_HOME` or `STACK_PARTNER_STATE` set in the person's environment: Tervin computes the state directory
  the way `bin/stack-partner:20` does from the environment it gives the child, and when that directory does not
  exist after the run it says so and names where it looked.
- A partner run started by Claude inside a Thread, through its own `Bash` tool: that is an ordinary tool call at
  the arbiter, classified as a command. It gets no partner sheet, and its row carries "this command sends code to
  a partner; Tervin's sheet was not shown because Tervin did not start it". Decision 3.

## Requirements

- **FR-001**: `classify.rs` gains `Publishing` findings for `git push` (all forms), `gh` write verbs and GitHub MCP
  tool names; a plain push's level is set in the plan under adversarial review (CLAUDE.md: rules-engine policy).
- **FR-002**: `publish_guard.rs` runs only on a `Publishing` finding, hands the hook JSON to `hook claude`, reads
  stdout, converts a `deny` before any sheet, writes `authority` and `detail`, honours the remaining hold; the
  arbiter and `evaluate_action` are its two callers.
- **FR-003**: The Ledger never draws a rewritten command as the one assessed; the normalizer records `updated_input`
  when the stream carries it and the "as shown" sentence otherwise.
- **FR-004**: `LaunchDraft.purpose` gains `"check"`; the Ponytail lane's Thread is read-only by `disallowed_tools`
  and its output is read by 043's reader into `tervin.findings/v1`. This spec adds no findings table, no findings
  schema file and no state: `lane_findings` and `lane-findings.schema.json` are withdrawn in favour of 043 FR-003.
- **FR-005**: Nothing in Tervin spawns `graphify`, `rtk`, `stack-setup`, `stack-privacy`, `stack-git-hooks` or
  `stack-session`. Graph state is read from the files under `graphify-out/` and `.stack-no-graphify`. The stack
  scripts Tervin does spawn are exactly two: `stack-doctor`, on a button, and `stack-partner`, for `check` and for
  a confirmed run.
- **FR-006**: `docs/ARCHITECTURE.md` names `publish_guard.rs`, `stack.rs` and `partner.rs`; every IPC command
  (`stack_status`, `stack_doctor`, `partner_check`, `partner_launch`, `partner_stop`, `partner_answer`) has an
  `invoke()` caller in the same commit (`docs.cratemap.test.ts`, `ipc.registered.test.ts`). The IPC surface, the
  classifier and the ledger write each get a plan and an adversarial review before they change.
- **FR-007**: A partner run starts only from the sheet, only after `evaluate_action` did not deny, and only with
  the command line the sheet drew. No trigger, `.tervin/` step, `tervin ctl` verb, routine or agent path reaches
  `partner_launch`.
- **FR-008**: `stack-partner` is added to the allowlist in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`
  and to SECURITY.md's enumeration, with its site and sentence: "reaches OpenAI through `codex` or Meta through
  `muse`; carries the brief file, for a review the diff `<base>...HEAD`, and whatever the partner reads in the
  worktree; started only from a sheet that names all three". Tervin's own process opens no connection for a
  partner run.
- **FR-009**: Tervin does not set `STACK_PARTNERS`, `STACK_MUSE_CONTRIBUTOR`, `STACK_PARTNER_STATE` or
  `STACK_PARTNER_MAX_DIFF` for the child beyond what decision 1 allows, and never to a value wider than the one it
  read.
- **FR-010**: Everything read from `last.json` and every stdout line of `stack-partner` and `stack-doctor` is drawn
  as that tool's report, with its name. What Tervin draws as observed is limited to: the exit status, the branch
  and its tip, the changed paths from `git-service`, the process being alive, and the files under `graphify-out/`.
  No reported check, status or count is drawn as a gate, a pass or a met criterion.
- **FR-011**: The Partners section says a partner "has been observed working from Tervin" only after a run Tervin
  started exited 0 with an answer that passed its schema, and names the date; until then it is `Partial` with the
  note "configured and allowed, not yet observed from Tervin". Muse carries the stack's own caveat until then.
- **FR-012**: No third-party code is loaded into Tervin's process: the stack's scripts run as child processes and
  their schemas are mirrored as types (`docs/EXTENSIBILITY.md`, "In-process plugins are refused, permanently").
- **Key Entities**: `ScanOutcome = Clean | Found { reason_redacted } | NoConfig { sentence } | NotInstalled |
  TimedOut { budget }`; `GraphState = Off | Current { head } | Failed { head, last_log_line } | Building { pid,
  since, last_log_line } | Starting | StaleLock { pid } | Stale { stamp, head } | Absent`; `DoctorLine { prefix: ok
  | warn | missing | info | heading | other, text }`; `PartnerRun { task_id, mode: review | implement, agent: codex
  | muse, slug, state_dir, branch, started_at, exit: Option<i32>, run_id }`; `PartnerAnswer = Findings(..) |
  Result(..) | Invalid { schema, violation } | Missing { last_error_line }`. Findings are 043's entity.

## Success Criteria

- **SC-001**: Every held publish on every gated route is scanned when publish-guard is installed, and a finding
  denies with a reason holding no term, by test.
- **SC-002**: A pane-typed push is never drawn as scanned, gated or clean.
- **SC-003**: On a recorded stream with a rewriting hook, every affected row carries the rewrite or the "as shown to
  Tervin's hook" sentence, and a Tervin deny on that call still denies live.
- **SC-004**: No finding from a lane or a partner leaves Review unverified; the risk, reach and widening DOM is
  identical with and without those rows.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm
  typecheck` pass with the new modules named and the IPC callers present.
- **SC-006**: A denied partner launch spawns no process and creates no state directory, and a confirmed one spawns
  exactly the command line the sheet drew, by test with a recording stand-in.
- **SC-007**: For each of the eleven rows of US8's table a stand-in run draws that row's sentence and no other, and
  "Nothing was sent" appears only for exits 1 to 4 with no `events.jsonl` in the state directory.
- **SC-008**: No string drawn from `last.json` appears without "self-reported" on its row, and no `checks_run`
  entry changes a criterion, by DOM and store tests.
- **SC-009**: A text search of `crates` and `ui/src` finds no spawn of a stack script other than `stack-doctor` and
  `stack-partner`, and `nothing_leaves_this_machine.rs` passes with `stack-partner` listed and fails with the row
  removed.

## Assumptions

- `publish-guard hook claude` resolves the repository from the payload's `cwd` as under its own hook; US1's test
  asserts it. Unverified since 2026-11-03.
- Codex runs a Claude plugin skill by its `/plugin:skill` name; unverified, and a lane on Codex stays observed until
  027 regardless.
- Whether `hook_response` carries stdout, and whether `--settings` survives `--setting-sources ""`, are US2's
  measurement; the spec holds either answer.
- The Claude host's `plugin list --json` still reports an `installPath` for a directory marketplace at 0.5.0, so
  `bin/stack-doctor` and `bin/stack-partner` can be found. Not re-run on 2026-11-14; if it does not, Settings gains
  a path row as US1 already allows for publish-guard.
- `stack-doctor` changes nothing. That is its own header's claim (`:8`) and this spec's reading of its 74 lines; no
  test here proves it.
- `stack-partner`'s exit codes and state layout are 0.5.0's. A later version that changes either is caught by the
  two tests that run the real scripts when the checkout is present, and by US8's "does not document" row otherwise.
- 043's mapping for stack-partner findings stays as its US2 states it. If 043 changes the mapping, 043 wins and
  US7's first bullet follows it.

## Changes outside this repository

- `~/Projects/claude-stack`: the quoted placeholder in `hooks/hooks.json:8` and the root manifest are spec 004's.
  The graph build's opt-in (factory plan line 74) is still not shipped: 0.5.0 builds unless `.stack-no-graphify` or
  `STACK_GRAPHIFY=off` says otherwise (`bin/stack-session:70`). Nothing else is asked; in particular this spec asks
  for no change to `stack-partner`.
- `~/Projects/claude-plugins`: publish-guard's hook to shell form is 004 FR-001; nothing else.

## Revised 2026-11-14

Against `stack` 0.5.0 at claude-stack `73c1c41`. The 2026-11-03 text was written against 0.2.0.

- **Removed: the Thermonuclear lane.** pstack left the stack at 0.5.0 (`bin/stack-setup:19`, `README.md:146-149`).
- **Re-scoped: US3.** One lane, Ponytail. Its findings shape, table and states are withdrawn in favour of 043's
  `tervin.findings/v1` (043 FR-003), so that 020, 026 and 043 do not carry three shapes. The launch and the Block
  join stay here because 043 cites them.
- **Re-scoped: US4.** The lock is a directory holding `pid` (a 0.4 file lock is still read), `.stack-build.failed`
  and the 15 second starting window are new states, and the health section is `stack-doctor`'s own lines. "Setup
  plan" and "Run setup" are removed: `--dry-run` no longer prints a list of commands, and a real run now changes
  settings, Homebrew and a global git option.
- **Kept, not re-verified: US1.** publish-guard is not in the stack's `plugins.json` and never was in its history;
  the earlier text reached it through the host's plugin list. Its checkout was absent on 2026-11-14. The story
  keeps its number because 013 and 019 cite it, gains one scenario for the stack's own pre-push hook, and is
  decision 4.
- **Kept: US2**, with the stack and Tervin citations re-read and a second observation of the RTK rewrite.
- **Added: US5 to US8**, partner runs: `stack-partner` and `/stack:partner` are new at 0.5.0.
- **Corrected against the brief for this revision:** `stack-partner` also exits 1 (`die`'s default, and `check`),
  and an implement run that times out does not exit 5.
- **Moved in this tree:** the Tervin line numbers marked "re-read". `classify.rs`, `hooks.rs`, `state.rs`,
  `commands.rs` and `useSettings.ts` had all moved since `4a5c3a9`; Settings no longer has "nine section ids".
- **A reference this revision breaks:** `specs/043-review-loop/spec.md:24` cites this file's lines `185-193` for
  the lane shape. Those lines no longer hold it; the shape it describes is the withdrawn one.
- **Not verified:** everything about publish-guard; what each host's `plugin list --json` returns today; every
  `D:n` design line; Tervin line numbers not marked "re-read"; `privacy/settings.json` and `bin/stack-privacy`
  beyond what the README says of them; any behaviour of the stack's scripts, none of which was run.

## Decisions for the owner

1. **`STACK_PARTNERS` for a run Tervin starts.** The variable lives in a Claude config's `settings.json` `env`,
   which a Tervin child does not inherit. (a) Inherit only: partner runs work from Tervin only when the person's
   login environment exports it, and are `off` otherwise; nothing to build. (b) Read `env.STACK_PARTNERS` from the
   config directory the Claude host uses and pass exactly that value, with `Allowed by` naming the file. Tervin
   then follows the account layer's policy, including `none` for work. Recommended: (b), read-only and never
   widened. Blocks US5 for anyone who has not exported the variable.
2. **Does a partner run seal a Run?** `Asker::Person` writes no ledger row today (`commands.rs:2472-2481`). A
   process Tervin started that sent code to another vendor and left no row would be a gap in the Ledger.
   Recommended: yes, one sealed Run per partner process, under the plan and adversarial review the ledger
   requires. Blocks US5's record bullet.
3. **A partner run that Claude starts itself.** The stack's design is that Claude hands off without asking
   (`skills/partner/SKILL.md:10-12`), and the personal account layer allows the wrapper without a prompt
   (`privacy/accounts/personal.json:9-11`). In a Tervin Thread that call reaches the arbiter as a shell command.
   (a) Classify `*/stack-partner review|implement` as a network-and-data action that always requires approval,
   which is a rules-engine policy change; (b) leave it to the person's rules and draw the edge case's sentence.
   Recommended: (a). Does not block.
4. **Where publish-guard lives.** It is not part of the stack. Keep US1 here, where 013 and 019 already point, or
   move it to a spec of its own and leave a pointer. Either way it needs a re-read once a checkout exists.
5. Scan at push only (default; the push scan covers every reachable commit) or also at `git commit`, which costs a
   node spawn per agent commit and catches the term earlier.
6. The checks section's place in Review (between Overlap and Merge queue by default) and its drawing in Claude
   Design, with the partner sheet's three rows: the design has neither.
7. Whether the stack's graph build moves to opt-in, as the factory plan says, or stays opt-out as
   `stack-session:70` ships it.
