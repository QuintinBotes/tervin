# Implementation Plan: One plugin source for three hosts

**Branch**: `004-cross-host-plugins` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/004-cross-host-plugins/spec.md`, checked against the tree at `2336885`
(`plans-003-004-016-023-026`), against `claude` 2.1.325 run in this session, and against the plugin
repositories that are checked out under `~/Projects`.

## Summary

The spec has two halves that live in different places. Most of it (US1, US2, FR-001 to FR-005) is
work in six other repositories: hook files rewritten to the one shape all three hosts parse, a root
Agent Plugins manifest where Muse's precedence allows it, review-voice's commands turned into
skills, and a CI job per repository running the three hosts' validators. Tervin's half is three
pieces: the instruction readership table stops claiming Claude reads `AGENTS.md` beside a
`CLAUDE.md` (US5), a read-only command that lists what each host reports as installed (US3), and
install sequences composed as `StepRunRequest`s so `steprunner.ts` stays the only path that submits
(US4).

Nothing in Tervin is built for this spec yet. Codex and Muse could not be run in this session (each
invocation was refused by the session's permission layer), so every task whose correctness depends
on their flags, JSON fields or exit codes is marked blocked on the tool, and only the Claude half is
written against an observed interface.

Protected, covered by one `review-gate.md` (T003): the IPC reshape of `project_instructions`
(`Readership::Ignored` gains `evidence`), the new `host_plugins` command, and the install sequences,
which run `git` clones from a pane under the person's consent (an outbound call Tervin starts only
by a press, and only through the existing steprunner). No SQLite schema, no rules engine, no ledger,
no shell hook changes.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Settings rows, the
instructions overlay and the install sequence composer.

**Primary Dependencies**: none new. Host CLIs are spawned through `tervin_core::binaries::locate`
(`crates/tervin-core/src/binaries.rs:232`), never by bare name.

**Storage**: none. Host answers are read on demand and held in the surface's state; nothing is
written to the workspace or board database.

**Testing**: unit tests in `crates/agent-runtime/src/instructions.rs`; a new
`crates/tervin-app/tests/host_plugins.rs` driving fixture CLIs named `claude`, `codex` and `muse` on
a test PATH (real subprocesses, real exit codes, a real hang for the timeout); a live test that runs
the real binaries when `binaries::locate` resolves them and returns early otherwise; a live
`TERVIN_LIVE_CLAUDE=1` test that asks the real Claude which instruction file it was given; dom tests
for the rows and the install consent; a source scan for SC-005.

**Constraints**: read only through the hosts' `list --json` commands and the install paths they
name; names only from `skills/`, never contents (the promise at `instructions.rs:45-51`); no list
command without its 10 s bound; `NotInstalled` only when the login shell answered, never from
`Unproven`; nothing writes a host's config except a steprunner sequence listed in full.

**Scale/Scope**: one new module (`crates/tervin-app/src/host_plugins.rs`), edits to
`instructions.rs`, `commands.rs`, `lib.rs`, `api.ts`, one new `ui/src/lib/hostinstall.ts`, the
Agent tools section and the instructions overlay after spec 048, `docs/AGENTS.md`,
`docs/ARCHITECTURE.md`, a new committed `AGENTS.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | A row says installed only because a host said so; `Unproven` is never drawn as absent; the Claude readership arm changes only after a live test observes the 2.1.277 rule; `VERIFIED_AGAINST` moves only with that observation. |
| II Real-thing testing | Pass | Fixture CLIs are real executables over real pipes; the live tests run the real `claude`, `codex`, `muse` when resolved; the out-of-repo checks run each host's real validator. |
| III Consent | Pass | Install and activate sequences are `StepRunRequest`s listed in full, git URL on screen, submitted by `steprunner.ts` alone. No new submitting path. |
| IV Gate integrity | Pass with required review | Two IPC shape changes and the sequences' clone go through T003 before any `[REVIEW]` task. |
| VII One list | Pass | Host binaries resolve through `binaries::locate`; the readership table stays the one table; the plugin row is one type for three hosts. |
| VIII Smallest change | Pass | The Claude sibling check lives in `Discovered::for_runtime`, which already holds the discovered set, instead of widening `readership`'s signature. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: `readership(kind, runtime_id)` at `instructions.rs:231` with the
Claude arm reporting `Agents | ClaudeMd | ClaudeLocal` as `Native` under `CC_HARDCODED`;
`Readership::Ignored` a unit variant (`:187`); `VERIFIED_AGAINST` at `:61` with `claude-code`
2.1.220 and `codex` 0.146.0; tests `claude_code_reads_agents_md_natively_so_tervin_must_not_inject_it`
(`:798`) and `codex_reads_agents_md_but_not_claude_md` (`:860`); no Muse arm and no Muse runtime
anywhere in `crates/` (only Stint fixtures under `crates/agent-runtime/tests/fixtures/stint/`);
`Discovered::for_runtime` (`:313`) as the one caller of `readership` outside tests;
`project_instructions` (`crates/tervin-app/src/commands.rs:3554`, registered in `lib.rs:1140`);
`projectInstructions` (`ui/src/lib/api.ts:2245`); TS `Readership` (`api.ts:778-782`);
`ProjectInstructions.tsx` in `ui/src/components/`; `StepRunRequest` (`ui/src/lib/steprunner.ts:271`)
and `startStepRun` (`:515`); `Located` with `OnPath`, `OnLoginPath`, `NotInstalled`,
`Unproven { reason }` and `ABSENCE_NOT_ESTABLISHED` (`binaries.rs:94-112`); `agents_discovery`
(`commands.rs:3431`); `SETTINGS_SECTIONS` (`ui/src/surfaces/settings/useSettings.ts:107`).

Tools read on 2026-11-15:

- `claude` 2.1.325 (`claude --version`). `claude plugin --help` lists `validate`, `list`,
  `install`, `marketplace`, `enable`, `disable`, `details` and others. `claude plugin validate
  [--json] [--strict] [--profile directory] <path>`: `--strict` treats warnings as errors (exit 1).
  `claude plugin list [--json] [--available]`. `claude plugin install <plugin> [-s|--scope
  user|project|local]` (default `user`) `[--marketplace <source>] [--json] [-y]`. `claude plugin
  marketplace add <source> [--scope] [--json]`. `claude plugin list --json` returns an array of
  `{ id, version, scope, enabled, installPath, installedAt, lastUpdated, projectEnabled,
  hasUserConfig? }`, with `id` as `<name>@<marketplace>`.
- `codex`: resolved at a cmux shim on PATH; `codex --version` was refused by this session's
  permission layer, so no flag, field or exit code is taken from it. Tasks depending on it are
  `[BLOCKED: codex not available to check]`.
- `muse`: resolved at `/Applications/cmux.app/Contents/Resources/bin/muse`; `muse --version` was
  refused the same way. Tasks depending on it are `[BLOCKED: muse not available to check]`. The
  research note `docs/research/2026-11-03-factory/host-muse.md` records 1.4.14's commands; it is a
  record of another session, not a reading in this one.

Plugin repositories under `~/Projects` on 2026-11-15: `orbit`, `claude-stack`, `review-voice`.
Not checked out: `circuit-breaker`, `unknot`, `claude-plugins` (publish-guard). Tasks in those are
`[BLOCKED: <repo> not checked out on this machine]`.

### Already built

- Nothing of this spec in Tervin. The pieces it builds on exist: discovery and readership, the
  `Located` arms, the steprunner and its consent surface, `agents_discovery`.
- Outside Tervin: review-voice's hook is already in the one shape (shell form, quoted placeholder,
  `plugins/review-voice/hooks/hooks.json:8`).
- The untracked `AGENTS.md` and `.agents/skills/` the spec describes are gone from the main checkout
  (`ls` on 2026-11-15); the deletion half of US5 is done and only the pointer is left to write.

### Where the spec is wrong or stale

1. **Claude is 2.1.325, not 2.1.317.** The 2.1.277 instruction rule is still a research claim; this
   plan observes it with a live test (T014) before `VERIFIED_AGAINST` moves.
2. **review-voice has a hook file.** The spec's table says "none"; `plugins/review-voice/hooks/hooks.json`
   declares one `PreToolUse` handler. It is already in shell form, so FR-001 has nothing to do there,
   but it makes review-voice a hook-bearing plugin, so FR-002's "root manifest in review-voice now"
   must wait for US1's probe like the others (T009).
3. **review-voice lives at `plugins/review-voice/`** inside a repository that is its own marketplace
   (`.claude-plugin/marketplace.json` at the root), version 1.25.0, nine agents (the spec says six),
   ten `commands/` (as the spec says) and a `skills/` directory.
4. **Versions moved**: orbit 0.3.2 in its checkout (`.claude-plugin/plugin.json`), 0.3.1 installed;
   stack 0.5.0 in its checkout, 0.6.0 installed under marketplace `my-stack`; review-voice installed
   from marketplace `review-voice`, not `quintinbotes`. The spec's install lines assume one
   `quintinbotes` marketplace; Claude's own answer shows three marketplace names on this machine.
5. **Plugins are keyed by `id`, not name.** Claude's `list --json` gives `<name>@<marketplace>`, so
   a row keyed by bare name must say which marketplace each host's cell came from, or two plugins
   with one name from two marketplaces collapse into one row. T019 keys by name and shows the
   marketplace per cell.
6. **orbit is still exec form** (`plugin/hooks/hooks.json:9-10`, `:22-23`); **stack's placeholder is
   still unquoted** (`plugins/stack/hooks/hooks.json:8`). Both as the spec says.
7. **Line references moved**: `api.ts` `Readership` is at `:778-782` (spec `:774-777`);
   `projectInstructions` at `:2245` (spec `:2182`); `project_instructions` at `commands.rs:3554`
   (spec `:3439`); `docs/AGENTS.md`'s readership text is at `:594-595` (spec `:524-531`);
   `SETTINGS_SECTIONS` at `useSettings.ts:107` (spec `:57-66`). `StepRunRequest` gained a
   `trigger` field since the spec; the install sequences leave it unset.
8. **The Design authority section is superseded by spec 048.** There is no Context panel: Settings is
   one page with seven sections (048 spec US8: Appearance, Approvals, Notifications, Readouts, Agent
   tools, Account, Advanced), and `ProjectInstructions.tsx` becomes a palette overlay (048 T096).
   The plugin rows go in Agent tools after the runtime rows (048 T089), and the readership sentence
   goes in the instructions overlay. The D: line references describe a window that will not ship.
9. **US5 does not need `readership` to take the discovered set.** `Discovered::for_runtime` already
   has every discovered file and is the only non-test caller; the Claude sibling check goes there and
   `readership(kind, runtime_id)` keeps its signature.
10. **Hard-coding the owner's marketplace URL in Tervin** would make a product feature of one
    person's GitHub repository. The install sequence takes its source from a marketplace a host
    already reports (owner question T026).

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Per-host plugin rows and skill lines, absence sentences | Settings, Agent tools, after the runtime rows (048 T089) | 6 |
| Install on <host> and Activate on Muse, through the steprunner consent | Settings, Agent tools (048 T089) | 6 |
| Per-host readership sentence for `AGENTS.md` | Instructions overlay, opened from the palette (048 T096) | 7 |

## Muse precedence (SC-003)

Recorded 2026-12-26 (T004), `muse` 1.5.5, `muse plugins validate <probe> --json` under an empty home.
The probe held one skill, `.claude-plugin/plugin.json` and a `hooks/hooks.json` with one shell-form
`SessionStart` handler.

| Package | `valid` | `manifest_family` | `capabilities.hooks` | Said |
|---|---|---|---|---|
| with a root `plugin.json` carrying the 1.0.0 `$schema` | true | `agent-plugins` | none | `agent-overlay-inactive`: the `.claude-plugin` declaration "is inactive beside the authoritative Agent root" |
| without it | true | `claude-compatible` | 1 | nothing |
| without it, the handler in exec form | false | none | none | `unsupported-field`: "foreign hook handler field `args` is unsupported" |

So Muse selects the root manifest and drops the hooks without saying that it dropped hooks. FR-002's
root manifest is withheld from every hook-bearing plugin, review-voice included, which leaves no
plugin that gets one. T009 is closed on that answer.

## Read on 2026-12-26, against what this plan says above

- `codex plugin list --json` (0.180.0) asks chatgpt.com for its remote catalogue and did not answer in
  120 s in three tries, so Tervin's Codex half would have read "did not answer in 10 s". With
  `--disable remote_plugin` it answered in about a second. It still asks chatgpt.com which of its
  plugins the account has, and with no network it answers without them. Tervin asks that way and says
  what the list leaves out.
- Codex's list and its `--help` say nothing of hook trust. Muse's list prints the same text before and
  after a hook is approved; `muse plugins inspect <id> --json` is what carries `review_needed` and
  `trusted_enabled`, so Tervin asks it for a plugin that declares a hook or an MCP server. That is one
  read-only verb more than FR-006 names.
- `muse plugins marketplace add` takes a name and a source, and exits 1 on a name it has. Where
  Muse has that name from the same URL the first line of the install looks for it there instead.
- Muse's rule files were observed offline with `muse exec --provider echo`, no network and an empty home
  (`crates/agent-runtime/tests/instructions_live.rs`).

## Open questions

- **Q1 (spec Decision 1, restated)** Where the per-host plugin rows live, given 048 has no Context
  panel. Default: Settings, Agent tools, after the runtime rows. T025.
- **Q2 (spec Decision 2)** review-voice drops `commands/` outright or keeps it one release. Default:
  drop. T012.
- **Q3 (new)** Whether Tervin offers "Install on <host>" for a fixed marketplace URL. Default: no
  fixed URL; a row offers Install on a host only when another host already reports the plugin from a
  marketplace whose source is a git URL, and the sequence names that URL. T026.

## Project Structure

### Documentation (this feature)

```text
specs/004-cross-host-plugins/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/src/instructions.rs      # Ignored { evidence }, Claude sibling check, Muse arm
crates/tervin-app/src/host_plugins.rs         # NEW: HostPluginRow, HostAnswer, the three list readers
crates/tervin-app/src/{commands,lib}.rs       # host_plugins command
crates/tervin-app/tests/host_plugins.rs       # NEW: fixture CLIs and the live test
crates/tervin-app/tests/fixtures/host-plugins/  # NEW: claude, codex, muse fixture executables and JSON
ui/src/lib/{api,hostinstall}.ts               # hostPlugins(); install sequences
ui/src/surfaces/settings/                     # Agent tools rows (after 048 phase 6)
ui/src/components/ProjectInstructions.tsx     # readership sentence (after 048 phase 7)
AGENTS.md                                     # NEW: committed pointer to CLAUDE.md
docs/AGENTS.md, docs/ARCHITECTURE.md
```

Outside this repository: `~/Projects/orbit`, `~/Projects/claude-stack`, `~/Projects/review-voice`
(checked out); `circuit-breaker`, `unknot`, `claude-plugins` (not checked out).

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| 10 of 36 tasks blocked: seven on Codex or Muse, three on a repository not checked out | Codex and Muse could not be run here and three repositories are absent | Writing their flags from the research notes would put unobserved interfaces into tasks, which the honesty rule forbids |
| Out-of-repo tasks listed in this repository's tasks | The spec's success criteria are in those repositories | Leaving them out would let this spec read done with SC-001 unmet |
