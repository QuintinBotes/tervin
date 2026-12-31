# Tasks: One plugin source for three hosts

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the
`project_instructions` reshape, the new `host_plugins` command, and the install sequences' clone
through the steprunner.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**Out of repository**: tasks naming `~/Projects/<repo>` change that repository, are committed
there, and are ticked here when its check passed.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: `crates/tervin-app/tests/fixtures/host-plugins/claude` as an executable that prints a captured `claude plugin list --json` (2.1.325 shape: `id`, `version`, `scope`, `enabled`, `installPath`, `installedAt`, `lastUpdated`, `projectEnabled`) and exits 0, plus variants that exit 1 with a stderr line, print `[]`, and sleep past the bound; a new `crates/tervin-app/tests/host_plugins.rs` that builds a test PATH from the fixture directory. Compiles with zero tests. **Done.** Fixtures for `claude` 2.1.351 and `codex` 0.178.0 (each answers its two list verbs and fails any other), in `listed/`, `failing/`, `empty/` and `hanging/`; `VERSIONS` names what was changed by hand.
- [x] T002 [P] Capture `codex plugin list --json` and `muse plugins list --json` and `muse skills list --workspace <project> --json` on this machine into `crates/tervin-app/tests/fixtures/host-plugins/`, with each binary's `--version` in a `VERSIONS` file beside them. Both binaries resolve on PATH; running them was refused in the planning session. **Codex half done 2026-12-17** (`codex plugin list --json` and `plugin marketplace list --json`, 0.178.0, in `listed/`). **Muse half done 2026-12-26** (1.5.5): the owner's Muse lists no plugins, so the capture is from a scratch home with two throwaway plugins; the list, the marketplace list, `inspect` and `skills list`. `VERSIONS` says what was replaced.

## Phase 2: Foundational

- [x] T003 Write `specs/004-cross-host-plugins/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `Readership::Ignored` becoming `Ignored { evidence: Option<String> }` in `crates/agent-runtime/src/instructions.rs` and `{ readership: "ignored"; evidence?: string }` in `ui/src/lib/api.ts`, and every reader of the unit form; (b) the Claude sibling check placed in `Discovered::for_runtime` so a `CLAUDE.md` or `CLAUDE.local.md` at or above the root turns `AGENTS.md` to `Ignored`, and why a wrong `Native` is the most damaging answer (`instructions.rs:225-230`); (c) the new `host_plugins` command: binaries resolved through `tervin_core::binaries::locate`, only `plugin list --json` / `plugins list --json` / `skills list --json` spawned, never `--available` (which reads marketplaces), a 10 s bound per spawn, no file contents read under an install path; (d) the install sequences: composed as `StepRunRequest` and submitted by `startStepRun` alone, each step passing Rules as a workflow step does, the git clone they cause as an outbound call the person starts by Run, and the SC-005 scan that holds it. Record findings and resolutions in the same file. **Done as the owner's one review (2026-12-10): one read-only Codex review of the built diff, recorded in `review-gate.md`.**

**Checkpoint**: the review is on record; nothing has changed shape.

---

## Phase 3: User Story 1 - Every plugin loads on every host from one checkout (Priority: P1)

- [x] T004 [US1] The probe (SC-003), before any root manifest: a scratch package with a root `plugin.json` carrying the exact 1.0.0 `$schema`, a `.claude-plugin/plugin.json` and a `hooks/hooks.json`; `muse plugins validate <dir> --json`; write `manifest_family` and `capabilities.hooks` into plan.md's "Muse precedence" section. **Done 2026-12-26**: Muse takes the root manifest and drops the hooks. The table is in plan.md, "Muse precedence".
- [x] T005 [P] [US1] **Merged in orbit on 2026-12-31 (#381).** In `~/Projects/orbit/plugin/hooks/hooks.json`, rewrite the two exec-form handlers (`:9-10`, `:22-23`) to `"command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs\""` and `".../hooks/guard.mjs"` with no `args`. Check: `claude plugin validate --strict plugin` exits 0. The Muse half of the check is T010. **Not done in orbit** (0.5.0). The exact edit, tried on a copy, is in [other-repositories.md](other-repositories.md).
- [x] T006 [P] [US1] In `~/Projects/claude-stack/plugins/stack/hooks/hooks.json:8`, quote the placeholder: `"\"${CLAUDE_PLUGIN_ROOT}/bin/stack-session\""`. Check: `claude plugin validate --strict plugins/stack` exits 0, recording the exit before the change. **Already made in claude-stack** (0.6.3); `--strict` exits 0 there. The exit before the change was not recorded here.
- [x] T007 [P] [US1] unknot: the eight exec-form handlers in `hooks/hooks.json` to shell form; `mcp.json` with `${PLUGIN_ROOT}` beside `.mcp.json`; then bisect `agents/*.md` against Muse's `invalid-plugin-package` until `muse plugins validate . --json` reports `valid: true` (FR-004). Until then unknot is excluded from SC-001 and its row says so. **Done 2026-12-30** in QuintinBotes/unknot#657, merged: the eight handlers in shell form and the host check; no bisect was needed and no `mcp.json`, since there is no root manifest (T009).
- [x] T008 [P] [US1] publish-guard: `plugins/publish-guard/hooks/hooks.json`'s two handlers to shell form; `validate.yml` runs the three host checks per catalog entry (FR-005); the README's orbit pin to the released version. **Done 2026-12-30** in QuintinBotes/claude-plugins#22, merged (publish-guard 0.1.3). The catalogue still pins orbit v0.4.1; moving it is a release decision.
- [x] T009 [US1] Root Agent Plugins 1.0.0 `plugin.json` (FR-002) in `~/Projects/review-voice/plugins/review-voice/`, `~/Projects/orbit/plugin/` and `~/Projects/claude-stack/plugins/stack/`, only if T004 shows Muse keeps `.claude-plugin`'s hooks when both are present. review-voice is hook-bearing (plan.md, "Where the spec is wrong" 2), so it waits too. Blocked on T004. **Closed 2026-12-26 with nothing to add**: T004 shows Muse drops the hooks, and all three have hooks.
- [x] T010 [US1] **Merged in the last of the three, orbit, on 2026-12-31 (#381).** The CI job (FR-005) in `~/Projects/orbit`, `~/Projects/claude-stack` and `~/Projects/review-voice` as `.github/workflows/hosts.yml`: `claude plugin validate --strict <dir>` (exit 0); `muse plugins validate <dir> --json` (exit 0, `valid: true`, no `severity: error`, named accepted warnings); with Codex's config directory pointed at a temporary directory, `codex plugin marketplace add <path>`, `codex plugin add <name>@<marketplace>`, `codex plugin list --json` showing it installed. Each half returns early with the reason when its binary is absent. The Codex config-directory variable and both hosts' flags are read from their `--help` first; none is written from the research notes. **Not done in those repositories.** The job and its script are in [other-repositories.md](other-repositories.md); the script passed for all six plugins on copies with the edits made, and failed on an exec-form hook. `CODEX_HOME` is Codex's variable, observed. The workflow was not run.
- [x] T011 [US1] The same CI job in circuit-breaker. **Done 2026-12-30** in QuintinBotes/circuit-breaker#62, merged.

---

## Phase 4: User Story 2 - Every command is a skill (Priority: P1)

- [x] T012 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [US2] [was BLOCKED: owner] Drop `commands/` outright or keep it one release beside the skills? Default: drop; keeping both is ten pairs to hold in step.
- [x] T013 [US2] Failing check first, in `~/Projects/review-voice`'s own test suite: `every_command_is_a_skill_and_no_commands_directory_remains` (ten `plugins/review-voice/skills/<name>/SKILL.md`, each with `disable-model-invocation: true` and no `$ARGUMENTS`; `commands/` absent). Then move the ten `commands/*.md` (`calibrate`, `draft-review`, `explain`, `feedback`, `init`, `policy`, `purge`, `review`, `status`, `sync`); the GitHub write stays behind `--confirm --event` and `writes.github_posting_enabled`. Check: `claude plugin validate --strict plugins/review-voice` exits 0 and a Claude session lists `/review-voice:review` once. After T012. **Done 2026-12-30** in QuintinBotes/review-voice#630, merged; the test is `test/commands-are-skills.test.mjs`. That a Claude session lists `/review-voice:review` once was not looked at.
- [x] T014 [US2] After T013: `codex plugin add` from the checkout leaves ten native `skills/` directories and no `.codex-plugin/migrated-command-skills/`, `draft-review` listed as a skill; `muse plugins validate plugins/review-voice --json` reports no commands and eleven skills. **Done 2026-12-31** on the merged `main`: Codex 0.180.0 under an empty `CODEX_HOME` installs eleven `skills/` and no `migrated-command-skills/`; Muse 1.5.5 reports `valid: true` and eleven skills.

---

## Phase 5: User Story 5 - One instruction source (Priority: P2, built first in this repository)

- [x] T015 [US5] Live, gated: `the_real_claude_ignores_agents_md_beside_a_claude_md` in `crates/agent-runtime/tests/instructions_live.rs` behind `TERVIN_LIVE_CLAUDE=1`: a temporary project whose `CLAUDE.md` and `AGENTS.md` each hold a different nonce; `claude -p` asked to repeat any nonce it was given; assert only the `CLAUDE.md` nonce appears; a second project with only `AGENTS.md` yields its nonce. Record the `claude --version` it ran against. This is the observation T017 needs. **Passed 2026-12-31** on Haiku with Claude Code 2.1.358: only the `CLAUDE.md` nonce with both files there, and the `AGENTS.md` nonce where it is alone. The Muse half of the file passed too.
- [x] T016 [REVIEW] [US5] Done: the six tests plus `codex_still_reads_agents_md_beside_a_claude_md` in `instructions.rs`, and `readership.matrix.test.ts`'s "Claude Code's AGENTS.md beside a CLAUDE.md" for the UI copy. Failing unit tests in `crates/agent-runtime/src/instructions.rs` (after T003): `claude_code_ignores_agents_md_beside_a_claude_md`, `claude_code_ignores_agents_md_beside_a_claude_local_md`, `claude_code_reads_agents_md_when_no_claude_md_is_at_or_above_the_root`, `the_ignored_answer_names_the_rule_and_that_instruction_files_is_not_read`, `a_nested_claude_md_does_not_silence_the_root_agents_md`; `claude_code_reads_agents_md_natively_so_tervin_must_not_inject_it` narrowed to the only-`AGENTS.md` case; `codex_reads_agents_md_but_not_claude_md` unchanged.
- [x] T017 [REVIEW] [US5] Done before T015's live run, which passed on 2026-12-31: the rule and the version (2.1.352) are read from the shipped binary, as 2.1.220 was ("AGENTS.md as project instructions: by default loaded where the project has no CLAUDE.md"). A `CLAUDE.md` under `~/.claude/` does not silence a project's `AGENTS.md` (the binary says "the project"); `readershipIn` in `ProjectInstructions.tsx` mirrors the check. Implement (FR-008, one commit): `Readership::Ignored { evidence: Option<String> }`; the sibling check in `Discovered::for_runtime` for `claude-code` and `claude-code-acp` over files with `Scope::User` or `Scope::ProjectRoot`; `CC_HARDCODED` and `VERIFIED_AGAINST`'s `claude-code` entry moved to the version T015 observed; `ui/src/lib/api.ts`'s `Readership` with the optional `evidence`; `docs/AGENTS.md:594-595` rewritten to the rule; a committed `AGENTS.md` under 40 lines that names `CLAUDE.md` in its first five and says only what differs per host. T016 passes. After T015.
- [x] T018 [US5] Done. Failing then passing `ui/src/lib/docs.agentsmd.test.ts`: `agents_md_is_a_pointer_under_forty_lines_naming_claude_md_in_its_first_five` (SC-004). Commits with T017.
- [x] T019 [US5] The Muse arm in `readership`: `AGENTS.md` and `CLAUDE.md` `Native`, `CLAUDE.md` only where no `AGENTS.md` sits at that level, read after workspace trust. Tests `muse_reads_agents_md_and_claude_md_only_where_no_agents_md_sits_beside_it` and a `VERIFIED_AGAINST` entry from a `muse --version` read when the task runs. The arm keys on spec 003's runtime id, which is not registered. **Done 2026-12-26**, from observation (echo provider, no network, empty home): one file per folder, `AGENTS.md` before `CLAUDE.md`, none before trust, so the answer is `after_trust` and not `Native`. `the_real_muse_loads_one_rule_file_per_folder_and_none_before_trust` repeats it wherever `muse` is installed. A file in the home folder or below the root reads Unknown. The arm keys on `muse::RUNTIME_ID`, which exists; spec 003 has not registered the runtime.
- [x] T020 [US5] [UI: after 048 phase 7] The per-host readership sentence in the instructions overlay (`ui/src/components/ProjectInstructions.tsx`, as 048 T096 redraws it): "Claude: ignored, CLAUDE.md is present. Codex: read." plus Muse once T019 lands. Test in `ui/src/components/projectinstructions.dom.test.tsx`: `the_claude_answer_says_ignored_and_names_the_claude_md_beside_it`. **Done 2026-12-26**, on the root `AGENTS.md` row, with Muse.

---

## Phase 6: User Story 3 - Settings shows what each host reports (Priority: P1)

- [x] T021 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/host_plugins.rs` (after T003, T001): `the_rows_equal_the_union_of_what_each_host_listed_with_the_host_each_cell_came_from`, `a_plugin_from_two_marketplaces_names_the_marketplace_in_each_cell`, `a_disabled_plugin_carries_enabled_false_from_the_hosts_own_answer`, `a_host_that_exits_non_zero_gives_its_first_stderr_line_and_no_row_says_none_installed`, `a_host_missing_from_the_path_gives_the_located_sentence`, `an_unproven_host_is_never_reported_not_installed`, `a_list_that_hangs_reads_did_not_answer_in_10_s`, `an_empty_list_reads_reports_no_plugins`, `skills_are_directory_names_and_no_file_under_an_install_path_is_opened`; live `the_rows_equal_what_the_installed_hosts_say`, returning early per host when `binaries::locate` does not resolve it. **Done**, plus `a_marketplace_from_github_is_named_by_its_git_url` and `a_host_that_prints_something_else_is_failed_and_not_empty`. The live test is gated by `TERVIN_LIVE_HOSTS=1` and was not run.
- [x] T022 [REVIEW] [US3] Implement `crates/tervin-app/src/host_plugins.rs`: `HostPluginRow { name, claude, codex, muse, read_at }`, `HostAnswer = Listed { version, enabled, marketplace, install_path } | NotInstalled | Unproven { reason } | Failed { reason } | NoPlugins | TimedOut`, `HOST_LIST_TIMEOUT = 10 s` with its reason beside it, the Claude reader over the 2.1.325 fields; `host_plugins` in `commands.rs` beside `agents_discovery`, registered in `lib.rs`; `hostPlugins()` in `ui/src/lib/api.ts`; the module named in `docs/ARCHITECTURE.md` (bound by `docs.cratemap.test.ts`). Commits with T024. The Claude-backed tests in T021 pass. **Done.** `HostAnswer` is per host (`Listed | NoPlugins | NotInstalled | Unproven | Failed | TimedOut`) and a cell carries `host, version, enabled, marketplace, source_url, skills`; first stderr line through `binaries::run_bounded_keeping_stderr`.
- [x] T023 [US3] The Codex and Muse readers in `host_plugins.rs` (version, enabled, family, hook trust as each answers it) and Muse's skills line from `muse skills list --workspace <project> --json`'s own diagnostic, over T002's captures. The fields are not written until captured. **Codex reader done 2026-12-17** (version, enabled, marketplace, a URL `marketplaceSource.source`); Codex reports no install path, so a Codex cell names no skills. Hook trust is not in `codex plugin list --json`. **Muse reader done 2026-12-26**: version, enabled, family, marketplace (matched by the folder Muse's own lists name), skills, and the hooks and MCP servers `inspect` says wait for review. Codex is now asked with `--disable remote_plugin` (plan.md, "Read on 2026-12-26").
- [x] T024 [US3] [UI: after 048 phase 6] Failing then passing `ui/src/surfaces/settings/settings.hostplugins.dom.test.tsx`: `a_row_names_the_plugin_in_mono_and_one_line_per_host`, `a_disabled_plugin_reads_its_version_and_disabled_with_a_disabled_pill`, `a_plugin_only_muse_lists_has_no_control_that_writes`, `each_absence_is_one_of_the_four_sentences`, `a_host_that_could_not_be_checked_never_reads_not_installed`. Implement the rows in the Agent tools section after the runtime rows (048 T089), from `hostPlugins()`. **Done.** Rows in `ui/src/surfaces/settings/hostplugins.tsx`; the Muse-only case is `a_plugin_with_no_git_source_has_no_control_that_writes`, and placement is `the_rows_are_in_agent_tools_after_the_runtime_rows`.
- [x] T025 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [US3] [was BLOCKED: owner] Where do the plugin rows live, given 048's Settings has no Context panel? Default: Agent tools, after the runtime rows; listed in 048's `seen.md` as composed, not drawn.

---

## Phase 7: User Story 4 - Install with consent, through the one submitting path (Priority: P2)

- [x] T026 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [US4] [was BLOCKED: owner] May Tervin offer "Install on <host>" for a fixed marketplace URL? Default: no fixed URL. A row offers Install on a host only when another host reports the plugin from a marketplace whose source is a git URL, and the sequence names that URL on screen.
- [x] T027 [US4] Failing tests first: `ui/src/lib/hostinstall.test.ts`: `the_claude_sequence_is_marketplace_add_then_install_with_user_scope`, `the_git_url_is_a_listed_line_in_every_sequence`; `ui/src/lib/hostinstall.scan.test.ts`: `no_host_install_add_or_approve_verb_is_spawned_outside_the_steprunner` (scans `ui/src` and `crates` for `plugin install`, `plugin add`, `plugins install`, `plugins approve` outside `hostinstall.ts`) (SC-005). **Done**, with the Codex sequence and `a_name_or_source_that_is_not_plain_is_never_composed_into_a_line`.
- [x] T028 [US4] Implement `ui/src/lib/hostinstall.ts`: a `StepRunRequest` named "Install <plugin> on Claude" with steps `claude plugin marketplace add <url>` and `claude plugin install <plugin>@<marketplace> --scope user`, `origin: null`, `trigger` unset, as checked against `claude` 2.1.325's `--help`. T027 passes. After T026. **Done**, checked against `claude` 2.1.351's `--help`. The marketplace is always added from the URL (review finding 1).
- [x] T029 [US4] The Codex and Muse sequences: Codex `marketplace add` and `add`, with the row's "hooks untrusted until you trust them in codex" and never `--dangerously-bypass-hook-trust`; Muse `marketplace add`, `install`, and a second "Activate on Muse" sequence of `approve` lines. Each verb and argument order read from the host's `--help` when the task runs. **Codex half done 2026-12-17** from `codex` 0.178.0's `--help`: `codex plugin marketplace add <url>`, `codex plugin add <plugin>@<marketplace>`, and the trust sentence on the consent. **Muse half done 2026-12-26** from `muse` 1.5.5's `--help`, and run in a scratch home: `muse plugins marketplace add <name> <url>`, `muse plugins install <plugin>@<name>`, and "Activate on Muse", one `muse plugins approve <id>` line per hook or MCP server, each listed with what it runs and preceded by a line that stops the run if its definition has changed.
- [x] T030 [US4] [UI: after 048 phase 6] Failing then passing `ui/src/surfaces/settings/settings.hostinstall.dom.test.tsx`: `every_step_line_is_visible_before_run_is_enabled`, `the_steps_sent_equal_the_lines_listed`, `nothing_is_submitted_until_run`, `a_halted_step_reads_the_halt_sentence_and_no_later_step_was_sent`, `after_the_sequence_the_row_is_read_again`. The Install control on a row in Agent tools opens the steprunner's consent surface. **Done.**

---

## Phase 8: Gates

- [x] T031 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. **2026-12-26**: fmt, clippy with `-D warnings` over `agent-runtime` and `tervin-app` (the crates changed), and the sweep, which names only `markdown.test.ts`, whose NUL is deliberate.
- [ ] T032 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T022, `ipc.registered.test.ts` for T022, `exports.reachable.test.ts` for T028). **2026-12-26**: the files this change touches and the consistency tests pass; the whole workspace is the coordinator's one gate on the combined tree.
- [x] T033 `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --test instructions_live` and the live `host_plugins` test on this machine; record which hosts resolved and which returned early. **Half done 2026-12-26**: the `host_plugins` live test passed against `claude` 2.1.358, `codex` 0.180.0 and `muse` 1.5.5, none returning early; the owner's Muse lists no plugins. The Claude half passed on 2026-12-31 (T015).
- [x] T034 Out of repository: record each checked-out plugin repository's `claude plugin validate --strict` exit and, once T010 is unblocked, the Muse and Codex halves (SC-001), naming any repository still absent. **Recorded 2026-12-26** for all six, none absent, in [other-repositories.md](other-repositories.md): `--strict` exits 0 in all; Muse refuses orbit, unknot and publish-guard until T005, T007 and T008; all install on Codex, checked on copies with the edits made.
- [ ] T035 Real window, after 048 phase 6: Agent tools rows equal `claude plugin list --json` on this machine, a disabled plugin reads disabled, the Install sequence's lines are all on screen before Run. Write what was and was not seen. **Not done**: no window was opened for it. Now covers Muse and Codex's rows too.
- [ ] T036 Real window, after 048 phase 7: the instructions overlay in this repository says Claude ignores `AGENTS.md` because `CLAUDE.md` is present. **Not done**: no window was opened for it.

---

## Dependencies and execution order

- T001 first; T002 when the tools can be run. T003 before every `[REVIEW]` task.
- US1: T004 before T009. T005, T006 need nothing. T007, T008, T011 when the repositories are checked out. T010 when Codex and Muse can be run.
- US2: T012 before T013; T014 after T013 and the tools.
- US5: T015 before T017; T016, T017, T018 after T003, one commit; T019 after spec 003 registers Muse; T020 after 048 phase 7.
- US3: T021, T022 after T001 and T003; T023 after T002; T024 after 048 phase 6 and T022; T025 any time.
- US4: T026 before T028; T027 before T028; T029 after the tools; T030 after 048 phase 6 and T028.

## Parallel opportunities

- T005, T006 (other repositories) beside T001 and T003.
- T015 (live, needs quota) beside T016.
- T021 beside T016.

## Implementation strategy

1. MVP: T005, T006, T015 to T018. The hook files that can be fixed are fixed, and Tervin stops telling the person Claude reads a file it does not.
2. Review (T003), then the Claude half of the rows (T021, T022) and the Claude install sequence (T027, T028).
3. Done 2026-12-26: T002, T004, T009, T019, T020, T023, T029. Left: T015 and T033's live runs, and the other repositories ([other-repositories.md](other-repositories.md)).
4. Interface with 048 phases 6 and 7.
5. Gates.
