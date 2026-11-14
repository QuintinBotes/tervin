# Feature Specification: One plugin source for three hosts

**Feature Branch**: `004-cross-host-plugins` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: "Incorporate all my skills ... build for Claude, Codex and Muse so it works
everywhere." Rewritten 2026-11-03 against the tree at `4a5c3a9`, the design at `7525980`, and
controller rulings 10 and 11.

## Context

Checked 2026-11-03: `claude --version` 2.1.317, `codex --version` 0.163.0, `muse --version`
1.4.14. The adapter's readership table was last verified against Claude 2.1.220 and Codex
0.146.0 (`crates/agent-runtime/src/instructions.rs:61-66`).

**Formats.** Claude reads `.claude-plugin/plugin.json`, `skills/`, `commands/`, `agents/`,
`hooks/hooks.json`, `.mcp.json`; it ignores `$schema` and never reads a root `plugin.json` or
`mcp.json` (research `docs/research/2026-11-03-factory/agent-plugins.md` §2, probe validated with `manifest: null`). Codex's
portable entry is a root Agent Plugins 1.0.0 `plugin.json`; `.codex-plugin/plugin.json` is a
fallback, Claude-compatible manifests are accepted, hooks load from `hooks/hooks.json` by
default, and `.codex-plugin/migrated-command-skills/` is written by Codex at install
(`docs/research/2026-11-03-factory/host-codex.md` §6.1-6.3). Muse accepts `native`, `claude-compatible` and `agent-plugins`; its
Claude import rejects a handler `args` field as the fatal `unsupported-field`; two nested
manifests are a warning and `.claude-plugin` wins; which it selects when a root `$schema`
manifest and `.claude-plugin/` coexist is unverified (`docs/research/2026-11-03-factory/agent-plugins.md` §3, §5). Agent Plugins
1.0.0 defines exactly two component types, `skills/<name>/SKILL.md` and `mcp.json` with
`${PLUGIN_ROOT}`; hooks, commands and agents are client extensions with no portable semantics
(§1). A root manifest buys Codex and Muse, nothing on Claude.

**The six plugins on disk**, under `~/Projects/<repo>`:

| Plugin | Hook file | Handler shape today | Other components |
|---|---|---|---|
| circuit-breaker | `hooks/hooks.json` | 5 events, shell form, quoted placeholder (`:9`) | skills x4, agents x1 |
| stack (claude-stack) | `plugins/stack/hooks/hooks.json` | SessionStart, shell form, placeholder unquoted (`:8`) | skills x2, `bin/` |
| orbit | `plugin/hooks/hooks.json` | SessionStart, PreToolUse; exec form `command: "node", args: [...]` (`:10-11`, `:23-24`) | agents x7, skills |
| publish-guard (claude-plugins) | `plugins/publish-guard/hooks/hooks.json` | PreToolUse x2; exec form (`:9-11`, `:19-21`) | `bin/`, `lib/`; no skills, no MCP |
| unknot | `hooks/hooks.json` | 8 events; exec form, every handler (`:9-13` and six more) | agents x12, skills x20, `.mcp.json` (`node ${CLAUDE_PLUGIN_ROOT}/bin/unknot-mcp`) |
| review-voice | none | | `commands/` x10, `skills/review-voice-policy`, agents x6 |

Validators (`docs/research/2026-11-03-factory/agent-plugins.md` §4): Claude passes all six, stack with a warning `--strict` turns
into exit 1. Muse: circuit-breaker valid, partial (`agent-tool-projection`); review-voice valid,
partial (10 `allowed-tools` warnings); stack valid, full; orbit and publish-guard invalid
(`args`); unknot invalid (`args` x8 **and** a second fatal `invalid-plugin-package: "Agent
Definition inventory derivation failed closed"` naming the plugin root). Codex has no validator
(`codex plugin --help`: `add`, `list`, `marketplace`, `remove`). Installed: Codex lists
review-voice 1.21.1, orbit 0.3.1, circuit-breaker 0.2.0, stack 0.2.0, publish-guard, all enabled,
hook trust per hash in `~/.codex/config.toml`; Claude (root `$CLAUDE_CONFIG_DIR`, `~/.claude` when unset) lists review-voice
1.14.0, orbit 0.2.2, stack 0.2.0 read in place, publish-guard 0.1.2, unknot 0.3.3 `enabled:
false`, no circuit-breaker; Muse lists stint 0.2.0 only, family `native`, warning "third-party
plugin: hooks and MCP servers require review before activation". Codex migrates a Claude command
into a skill only when its body has no `$ARGUMENTS` and renders under 4,000 bytes (`docs/research/2026-11-03-factory/host-codex.md`
§6.3): review-voice's `calibrate`, `init` and `status` migrated, the other seven did not.

**One hook file parses on all three** under five constraints (`docs/research/2026-11-03-factory/agent-plugins.md` §6, ruling 11):
Claude's three-level shape; shell-form `command` only, no `args`; the placeholder double-quoted,
`node "${CLAUDE_PLUGIN_ROOT}/x.mjs"`; events inside the intersection SessionStart, SessionEnd,
PreToolUse, PostToolUse, PermissionRequest, UserPromptSubmit, SubagentStart, SubagentStop, Stop,
PreCompact, PostCompact, which holds every event the six declare; handler fields `type`,
`command`, `timeout`, `statusMessage` only. Stdout is not uniform: `deny` is honoured by Claude
and Codex and documented by Muse; `defer` and `ask` are Claude-only, and on Codex an unsupported
value marks the hook failed and the tool runs. Tervin's own gate hook is exec form with `args`
(`crates/agent-runtime/src/claude/hooks.rs:155-176`) and reaches Claude alone through
`--settings`; anything Tervin ships to the other hosts is spec 029.

**Instruction files.** `instructions.rs:237-242` reports `AGENTS.md`, `CLAUDE.md` and
`CLAUDE.local.md` as `Native` for Claude unconditionally, pinned by
`claude_code_reads_agents_md_natively_so_tervin_must_not_inject_it` (`:798`) and repeated in
`docs/AGENTS.md:524-531`. On 2.1.317 Claude reads `AGENTS.md` only when no `CLAUDE.md` or
`CLAUDE.local.md` sits at or above cwd (2.1.277+), and never `.agents/` (`docs/research/2026-11-03-factory/host-claude.md` §7).
Codex reads `AGENTS.md` (`instructions.rs:244-249`, test `:860`). Muse checks `AGENTS.md`,
`CLAUDE.md`, `.agents/AGENTS.md`, `.claude/CLAUDE.md` per level, first wins, after workspace
trust (`docs/research/2026-11-03-factory/host-muse.md` §3); `readership()` has no Muse arm, and this spec adds it (US5; spec 003
does not touch `instructions.rs`). The untracked
`AGENTS.md` is a find-and-replace copy naming Codex as the architect (`AGENTS.md:3`, `:19`,
`:25-26`). `.agents/skills/` holds `debug-tauri`, byte-identical to `.claude/skills/debug-tauri`,
and nine `speckit-*` skills that spec 001 owns; Codex and Muse read `.agents/skills`, Claude
reads `.claude/skills`.

**Tervin today.** Settings has nine section ids and no plugin or skill listing
(`ui/src/surfaces/settings/useSettings.ts:57-66`). Readership is drawn by
`ui/src/components/ProjectInstructions.tsx:97` from `projectInstructions()` (`ui/src/lib/api.ts:2182`,
`crates/tervin-app/src/commands.rs:3439`) with the four-arm `Readership` (`api.ts:774-777`).
`ui/src/lib/steprunner.ts:19-31` is the one place that presses Return; `StepRunRequest`
(`:271-287`) carries `name`, `paneId`, `steps: Step[]` (`:160-164`), optional `origin`, `cwd`.
Discovery is `tervin_core::binaries::Located` (`crates/tervin-core/src/binaries.rs:87-99`):
`OnPath`, `OnLoginPath`, `NotInstalled`, `Unproven { reason }`.

## Design authority

Settings is the ten stacked panels at D:1420-1470 in that order; spec 016 owns the page and this
spec owns rows in one of them. The rail (D:505-516) has no Tools surface; Settings is D:515.

- **Context panel, D:1451-1455.** The `AGENTS.md` row (D:1452) keeps its mono main and `in repo`
  meta; its sub, "Read by every agent at the start of a run", becomes the per-host readership
  sentence US5 computes, because under ruling 10 it is false for Claude when a `CLAUDE.md`
  exists. "What an agent is told" (D:1454) is spec 016's item 8.
- **Per-host plugin rows are a design gap** (ruling 4): the design draws no plugin or skill
  listing, and D:1442, "Tools an agent may call without asking", is the Rules allowlist (spec
  006). The rows use the panel's `row({main, sub, meta, pill})` primitive (defaults D:1277)
  after D:1454: main the plugin name in mono; sub one line per host, "Claude 1.14.0, Codex
  1.21.1, Muse not installed"; meta the read time in D:1427's form ("09:41"); a pill only when a
  state needs a word, `Partial` in D:1430's amber for a host that loads it with named unsupported
  parts, `Disabled` in D:1456's grey for `enabled: false`. Skills are one row per host beneath,
  "Muse: 11 project skills, workspace untrusted", from `muse skills list --json`'s own
  diagnostic. The report records the gap for the owner.
- **Empty states**, each a sentence in the row: no host resolved, "claude, codex and muse were
  not found on the login PATH"; a host `Unproven`, "could not tell whether codex is installed:
  <reason>" (`binaries.rs:97-99`, `ABSENCE_NOT_ESTABLISHED` `:111`); a list command exiting
  non-zero, "`muse plugins list` failed: <first stderr line>"; an empty answer, "codex reports no
  plugins". The panel-level empty form is D:1456's `empty: true, emptyText`.
- D:1468, "MCP connectors", is Tervin's own registry and stays with spec 015; a plugin-shipped
  MCP server (unknot) is named in that plugin's row.

## User Scenarios & Testing

### User Story 1 - Every plugin loads on every host from one checkout (Priority: P1)

**First task, before any layout change:** a probe package with a root `plugin.json` carrying the
exact 1.0.0 `$schema`, a `.claude-plugin/plugin.json` and a `hooks/hooks.json`; run
`muse plugins validate <dir> --json`; record `manifest_family` and `capabilities.hooks`. If Muse
selects the root manifest, the `agent-plugins` family loads skills and `mcp.json` only and a
hook-bearing plugin would lose its hooks on Muse; the root manifest is then withheld from
circuit-breaker, orbit, unknot and stack, which keep loading there as `claude-compatible`.

**Independent Test**: a CI job in each of the six repositories (circuit-breaker, claude-stack, orbit,
claude-plugins, unknot, review-voice) runs `claude plugin validate
--strict` (exit 0); `muse plugins validate . --json` (exit 0, `valid: true`, no diagnostic with
`severity: error`; review-voice's `allowed-tools` and circuit-breaker's `agent-tool-projection`
warnings named in the job as accepted); and, with Codex's config directory pointed at a
temporary directory, `codex plugin marketplace add <path>`, `codex plugin add
<name>@<marketplace>`, then `codex plugin list --json` showing `installed: true`. A job whose
host binary is absent returns early and prints the reason.

- Given orbit's handlers rewritten to `node "${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs"` with no
  `args`, When Muse validates `plugin`, Then `valid: true` with no `unsupported-field`; and
  `claude plugin validate --strict plugin` exits 0.
- Given unknot's eight handlers rewritten the same way, When Muse validates, Then the only
  remaining error is `invalid-plugin-package`; Given it bisected across `agents/*.md` and fixed,
  Then `valid: true`.
- Given stack's placeholder quoted, When `claude plugin validate --strict plugins/stack` runs,
  Then exit 0 where today it is 1.

### User Story 2 - Every command is a skill (Priority: P1)

review-voice's ten `commands/*.md` move to `skills/<name>/SKILL.md`, one file per command, with
`disable-model-invocation: true` (a command was user-invoked by definition; the field is
Claude's and other hosts ignore it) and the argument taken as prose rather than `$ARGUMENTS`, so
Codex's migration is no longer involved and a native `skills/<name>` wins over any migrated copy
(`docs/research/2026-11-03-factory/host-codex.md` §6.3). The GitHub write stays behind `--confirm --event` and
`writes.github_posting_enabled` (spec 020), so who invokes a skill cannot widen what it may do.

**Independent Test**: after `codex plugin add` from the checkout, the cache's `skills/` holds ten
directories and `.codex-plugin/migrated-command-skills/` is absent; `muse plugins validate
plugins/review-voice --json` reports `commands=0`, `skills=11`; `claude plugin validate --strict`
exits 0; a Claude session lists `/review-voice:review` once.

- Given `commands/review.md` moved to `skills/review/SKILL.md`, When Codex installs the plugin,
  Then `skills/review` is the native skill and no `source-command-review` is migrated.
- Given `draft-review` (9.2 KB, over Codex's 4,000-byte migration bound today), When Codex
  installs, Then it is listed as a skill on Codex for the first time.

### User Story 3 - Settings shows what each host reports (Priority: P1)

The Context panel's plugin rows are the union of `claude plugin list --json`, `codex plugin list
--json` and `muse plugins list --json`, keyed by plugin name, with each host's version and
`enabled` state from its own answer and the read time. A row says "installed" only because a host
said so. The latest version Tervin can see offline is the marketplace clone each host keeps
(`~/.codex/.tmp/marketplaces/<name>`, `$CLAUDE_CONFIG_DIR/plugins/marketplaces/<name>`) or
`readFromFolder` for a plugin read in place; drift is "Codex 1.21.1, Claude 1.14.0", no claim
about origin. Skills come from `muse skills list --workspace <project> --json` and from the
`skills/` directory under the install path Claude and Codex report, names only, as
`instructions.rs:45-51` reads names and never contents. Stint is listed when Muse reports it and
never modified.

**Independent Test**: fixture CLIs named `claude`, `codex` and `muse` on a test PATH replay the
three JSON documents captured 2026-11-03; the rows equal their union with the host each cell came
from; a fixture that exits 1 yields the failure sentence and no row says "none installed"; a
fixture missing from PATH yields the `Located` sentence. `the_rows_equal_what_the_installed_hosts_say`
runs against the real binaries when `tervin_core::binaries` resolves them, else returns early.

- Given Claude lists unknot `enabled: false`, When drawn, Then the Claude cell reads "0.3.3,
  disabled" and the pill says `Disabled`.
- Given Muse lists only stint, When drawn, Then stint has a row with Muse 0.2.0, empty Claude and
  Codex cells, and no control on it writes anything.

### User Story 4 - Install with consent, through the one submitting path (Priority: P2)

"Install on Muse" composes a `StepRunRequest` named "Install <plugin> on Muse" whose steps are
exactly `muse plugins marketplace add quintinbotes https://github.com/QuintinBotes/claude-plugins.git`
and `muse plugins install <plugin>@quintinbotes`, listed in full in the steprunner's consent
surface and submitted by `steprunner.ts` alone; activation is a second sequence of `muse plugins
approve <id>` lines, because Muse holds hooks and MCP servers for review. Codex: `codex plugin
marketplace add https://github.com/QuintinBotes/claude-plugins.git` (one `<SOURCE>` argument on
0.163.0; Codex names the marketplace `quintinbotes` from its catalog, as `codex plugin list --json`
shows today), `codex plugin add <plugin>@quintinbotes`; the row then says
"hooks untrusted until you trust them in codex", since trust is Codex's TUI and Tervin never
passes `--dangerously-bypass-hook-trust`. Claude: `claude plugin marketplace add
https://github.com/QuintinBotes/claude-plugins.git`, `claude plugin install <plugin>@quintinbotes
--scope user`. The git URL is on screen in every sequence (Constitution III).

**Independent Test**: a dom test asserts every step line is visible before the Run control is
enabled and `steps[].command` equals the listed lines; `grep -rn "plugins install\|plugin
add\|plugin install\|plugins approve" ui/src crates` finds no spawn outside the steprunner path.

- Given orbit absent on Muse, When the user presses "Install on Muse", Then the steprunner's
  consent surface lists the two lines with the git URL and nothing is submitted until Run.
- Given the install sequence finished, When `muse plugins list --json` is re-read, Then the row's
  Muse cell shows the version and a second "Activate on Muse" sequence lists the `approve` lines.
- Given a step exits non-zero, When the steprunner halts, Then the row reads the halt sentence and
  no later step was sent.

### User Story 5 - One instruction source (Priority: P2, decided by ruling 10)

`CLAUDE.md` stays canonical and load-bearing (`docs.claudemd.test.ts` reads it). `AGENTS.md`
becomes a short committed pointer: read `CLAUDE.md` first, then only what differs per host
(Codex: the `houtini-lm` MCP server in `.codex/config.toml`; Muse: project rules load after
workspace trust). The untracked find-and-replace `AGENTS.md` is deleted. `instructions.rs` stops
reporting `AGENTS.md` as `Native` for Claude when discovery found a `CLAUDE.md` or
`CLAUDE.local.md` at or above the project root: the arm becomes `Ignored` with an evidence
string naming the 2.1.277 rule and that Tervin does not read the `instructionFiles` setting.
Two shape changes follow, because today `Readership::Ignored` is a unit variant
(`instructions.rs:187`, mirrored at `ui/src/lib/api.ts:775`) and `readership(kind, runtime_id)`
(`:231`) sees no other file: `Ignored` gains `evidence: Option<String>` in both, and readership
takes the discovered set so the Claude arm can see a `CLAUDE.md`;
`VERIFIED_AGAINST` moves to 2.1.317; `.agents/*` is `Ignored` for Claude; the Muse arm this
spec adds reports `AGENTS.md` `Native` and `CLAUDE.md` `Native` only where no `AGENTS.md` sits at that
level. `docs/AGENTS.md:524-531` changes in the same commit.

**Independent Test**: `claude_code_ignores_agents_md_beside_a_claude_md`: a temporary project
with both files reports `Ignored` for `AGENTS.md` under `claude-code`, and `Native` with only
`AGENTS.md` present; `codex_reads_agents_md_but_not_claude_md` unchanged; D:1452's sub reads
"Claude: ignored, CLAUDE.md is present. Codex: read. Muse: read after workspace trust."

- Given this repository (a `CLAUDE.md` at the root), When `project_instructions` runs for
  `claude-code`, Then `AGENTS.md` is `Ignored` with the 2.1.277 evidence and `CLAUDE.md` is `Native`.
- Given a project with only `AGENTS.md`, When it runs for `claude-code`, Then `AGENTS.md` is
  `Native`.
- Given the committed pointer, When `wc -l AGENTS.md` and `head -5 AGENTS.md` run, Then it is under
  40 lines and names `CLAUDE.md` in the first five.

### Edge Cases

- A hook-bearing plugin on a host honouring fewer stdout values: `Partial` per host with the
  values named (`defer`, `ask` on Codex and Muse).
- The probe says the root manifest wins on Muse: FR-002 withholds it and the Muse cell reads
  "loads as claude-compatible".
- A list command hangs: bounded at 10 s, the row reads "did not answer in 10 s", the bound's
  reason sits beside the constant.
- unknot's second error survives the `args` fix: SC-001 excludes unknot until FR-004 lands, and
  its row says so.

## Requirements

- **FR-001**: Rewrite every exec-form handler to shell form with the placeholder quoted in orbit
  (`plugin/hooks/hooks.json`), unknot (`hooks/hooks.json`) and publish-guard
  (`plugins/publish-guard/hooks/hooks.json`); quote stack's. circuit-breaker is the template.
- **FR-002**: Root Agent Plugins 1.0.0 `plugin.json` in review-voice now; in circuit-breaker,
  orbit, unknot and stack only after US1's probe shows Muse keeps `.claude-plugin`'s hooks when
  both are present; unknot also gains `mcp.json` with `${PLUGIN_ROOT}` beside `.mcp.json`.
  publish-guard ships none (it would be empty). warden and forge gain a plugin only with a skill
  worth shipping.
- **FR-003**: review-voice's `commands/` become `skills/` (US2).
- **FR-004**: unknot's `invalid-plugin-package` error is diagnosed and fixed; the plan budgets a
  bisect of `agents/*.md`.
- **FR-005**: Each repository's CI runs US1's three host checks; the `quintinbotes`
  marketplace's `validate.yml` runs them per catalog entry.
- **FR-006**: Tervin reads host state only through the four `list --json` commands and the
  install paths they name; it writes a host's config only through a steprunner sequence listed
  in full.
- **FR-007**: Every absence in the Context panel is one of the sentences in Design authority;
  `NotInstalled` is drawn only when the login shell answered, never from `Unproven`.
- **FR-008**: `AGENTS.md` pointer, `instructions.rs` readership and `docs/AGENTS.md` change in
  one commit (US5).
- **Key Entities**: `HostPluginRow { name, claude?, codex?, muse?: HostAnswer, read_at }`;
  `HostAnswer = Listed { version, enabled, install_path, family?, trust? } | NotInstalled |
  Unproven { reason } | Failed { reason } | NoPlugins`; `InstallSequence` is a `StepRunRequest`
  with `origin: null`.

## Success Criteria

- **SC-001**: Each of the six passes `claude plugin validate --strict`, validates on Muse with
  zero error diagnostics, and installs on Codex from a local marketplace, in CI.
- **SC-002**: The Context panel's rows equal the fixture union by test, and the live test passes
  on a machine with the three binaries.
- **SC-003**: The Muse precedence answer is recorded in this spec's plan before any root manifest
  lands on a hook-bearing plugin.
- **SC-004**: `AGENTS.md` beside `CLAUDE.md` reports `Ignored` for Claude, `Native` for Codex and
  Muse, by test; the committed `AGENTS.md` is under 40 lines and names `CLAUDE.md` in its first five.
- **SC-005**: No code path outside `steprunner.ts` spawns a host's install, add or approve verb.

## Assumptions

- A Claude plugin skill is invoked as `/review-voice:review`, the form the command had
  (`docs/research/2026-11-03-factory/host-claude.md` §5), so US2 changes no invocation.
- Codex sets `CLAUDE_PLUGIN_ROOT` for compatibility (documented); Muse's Claude import runs the
  string through a shell with it set (documented, not observed).
- Where `muse` is absent from a CI runner the Muse check returns early with the reason and
  SC-001's Muse half is verified on the owner's machine. Codex's variable for a temporary config
  directory is confirmed from its documentation in the plan; unverified here.

## Changes outside this repository

- `~/Projects/orbit`, `~/Projects/unknot`, `~/Projects/claude-plugins` (publish-guard): hooks to
  shell form; unknot also `mcp.json` and the agents-inventory fix; claude-plugins' `validate.yml`
  gains the Muse and Codex checks per entry and its README's orbit pin becomes `v0.3.1`.
- `~/Projects/review-voice`: `commands/` to `skills/`; root `plugin.json`.
- `~/Projects/claude-stack`: quote the placeholder. It, orbit, unknot and circuit-breaker gain a
  root manifest only after the probe.
- All six repositories, circuit-breaker included: the US1 CI job (FR-005).

## Decisions for the owner

1. The per-host plugin rows live in the Context panel (D:1451) by default; the alternative is an
   eleventh panel the design does not draw. Either way the design file gains the rows.
2. review-voice drops `commands/` outright (default) or keeps it one release beside the skills;
   keeping both means ten pairs to hold in step.
