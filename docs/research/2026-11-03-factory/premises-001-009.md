# Premise check, specs 001-009, against the tree on 2026-11-03

Tree: `~/Projects/tervin` at `4a5c3a9` (branch `v3-p4-models`, `specs/`, `.agents/`, `AGENTS.md` untracked).
Method: grep/sed/git on the tree, `--help`/`--version`/`list --json` on `muse`, `codex`, `claude`, `tervin`, `gh`; `muse plugins validate` (read-only validator) on the local checkouts; one WebFetch (agent-plugins.org). Nothing written anywhere but this file.
Verdicts: TRUE, FALSE, STALE (true on 2026-09-19, moved since), PARTIAL (true in substance, wrong in a detail), UNVERIFIABLE.

Shell note: a hook (rtk) rewrites some commands; every Bash call was re-issued verbatim and its output is what is cited.

---

## 001 Tervin as the factory surface

| # | Claim (spec line) | Verdict | Evidence |
|---|---|---|---|
| 1 | Spec-kit 1.3.0 installed for Claude at `.claude/skills/speckit-*` (28) | TRUE | `.specify/init-options.json` `"speckit_version": "1.3.0"`; `.specify/integration.json` `installed_integrations: [claude, codex]`; `.claude/skills/` lists 10 `speckit-*` dirs |
| 2 | ...and for Codex at `.agents/skills/speckit-*` (28) | TRUE | `.agents/skills/` lists 9 `speckit-*` dirs |
| 3 | "with the GitHub extension (`speckit-github-taskstoissues`)" (29) | PARTIAL | present only in `.claude/skills/speckit-github-taskstoissues`; `test -d .agents/skills/speckit-github-taskstoissues` → absent. Codex has no taskstoissues skill |
| 4 | "Muse can import both (`muse skills import --from claude\|codex --dry-run --json` classifies each skill as portable)" (29-31) | FALSE as applied | `muse skills import --from claude --dry-run --json` reads `source.path = ~/.claude/skills` (user dir), 0 candidates contain `speckit`; `--from codex` reads `~/.codex/skills`, `candidates: []`. The repo's skills are reached another way: `muse skills list --source project --workspace <repo> --json` → diagnostic `project-skills-untrusted` on path `.agents/skills` ("skipped because workspace is untrusted"), i.e. Muse reads `.agents/skills` natively behind workspace trust. Stint's R-009 says the same ("Muse Code reads `.agents/skills` natively") |
| 5 | Constitution is `.specify/memory/constitution.md` (31) | TRUE | file exists, 7.0K, eight principles |
| 6 | Specs surface lists `specs/NNN-*/` beside `.tervin/specs/*.md` (36) | TRUE on mechanism | `block-engine/src/spec_file.rs:11` reads `.tervin/specs/<slug>.md`; this repository tracks zero `.tervin/` files (`git ls-files \| grep -c '^\.tervin/'` → 0), so there is no fixture in-tree |
| 7 | 26 specs (39) | TRUE | `specs/001-…026-` |
| 8 | `[NEEDS CLARIFICATION]` markers (37) | TRUE | `.specify/templates/spec-template.md` has 2 occurrences |
| 9 | tasks.md grammar `- [ ] T012 [P] [US1] …` (47) | TRUE | `.specify/templates/tasks-template.md:52-68` (`- [ ] T003 [P] …`), 36 matching lines |
| 10 | `no_route_here_writes_or_runs_anything` in block-engine (76-77) | TRUE | `crates/block-engine/src/workspace_dir.rs:1785`; `spec_file.rs:11` says it is scanned too |
| 11 | Ruling R16 = key by project root + slug, never frontmatter id (78-79) | TRUE | `docs/superpowers/TODO.md:8` |
| 12 | "Tervin's GitHub connector (spec 015)" (54) | TRUE as a reference, not as code | `specs/015-connect-identity/spec.md:8-9` (`crates/tervin-connect`); crate does not exist (`TODO.md:350` open) |
| 13 | Gates 018-022, merge queue 013 (21-25) | TRUE | `specs/013-review-in-full/spec.md:29` "User Story 5 - Merge queue" |
| 14 | `docs/superpowers/plans/2026-11-03-v3-factory-plan.md` (84) | TRUE | exists, untracked, 644 lines |
| 15 | Board Tasks / `task_*` IPC exist to import into | TRUE | `TODO.md:188` seven `task_*` commands done 2026-09-14 |
| 16 | Issues #96-#122 (TODO.md:23) | TRUE | `gh issue list` shows `96 [001] … 121 [026]`, `122 [000]` |

Open TODO items this spec should own and does not: `TODO.md:188-189` — the atomic "file a Task with its criteria in one call" (`task_create` taking criteria or `task_duplicate`), and "a command that writes should take the project root it was invoked for and refuse a mismatch"; both are Board-Task IPC that US2 (tasks.md → Tasks) will hit. `TODO.md:188` also still says "`verdicts` and `runs` remain open" while `:194-195` record the verdict bar and Runs surface as done — the list contradicts itself and spec 001 US4 (verdict, Runs) should say which it relies on.

---

## 002 Deterministic agent routing

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | `~/Downloads/local-cli-agent-router-spec.md` exists; says "do not build a terminal"; precedence; `history`, `rate … good\|wrong-agent\|failed`, `history --clear` (6, 11, 52-54) | TRUE | file exists; `:7` "Do not build a terminal, desktop application, web interface, or model gateway"; `:75-77` "Selection precedence: 1. Explicit `--agent` override"; `:48-54` history/rate verbs |
| 2 | Discovery is `tervin_core::binaries`, `Located` (26) | TRUE | `crates/tervin-core/src/binaries.rs:87` `pub enum Located` (`NotInstalled` :94, `Unproven { reason }` :97) |
| 3 | Adapters in `agent-runtime` (27) | TRUE | `crates/agent-runtime/src/{acp,claude,codex,local}` |
| 4 | Dirty-tree awareness in `git-service` (28) | TRUE | `crates/git-service/src/model.rs:97 pub dirty: bool`; `lib.rs:340` |
| 5 | `launch_preview` exists (87) | TRUE | `crates/tervin-app/src/work.rs:4007` |
| 6 | `.tervin/` consent is SHA-256 of the bytes shown (62-63) | TRUE | `crates/block-engine/src/workspace_dir.rs:76` `use sha2::{Digest, Sha256}`, `:494` fingerprint |
| 7 | Constitution III forbids a repo file setting executable path/env/logging/permission mode (74-75) | TRUE | `.specify/memory/constitution.md:46-49` |
| 8 | `tervin route` is new (52) | TRUE | `tervin --help` lists `daemon`, `ctl`, `mcp`, `man`, `completions` only |
| 9 | "Settings → Agents → Routing" (60) | new | `ui/src/surfaces/settings/agents.tsx` exists; `grep -i routing` in it → nothing |
| 10 | Insights shows routes by rule (66-67) | depends on 011 | `ui/src/components/UnbuiltSurface.tsx:56` Insights is unbuilt |
| 11 | ACP and local are registered runtimes (99-100) | TRUE | adapter dirs above |
| 12 | "each Role may carry its own default agent" (77) | not in the model today | `RoleDraft` (`ui/src/lib/api.ts:4705-4722`): name, colour, glyph, defaultMode, instructions, handoffRules, subagentPolicy — no agent field |
| 13 | FR-006 Ledger row gains `route_rule`, `route_reason`, `override`, `rating` | note | that is a seal change; Constitution IV (`constitution.md:55-58`) requires a plan + adversarial review and the spec does not say so (spec 005 FR-002 does for the same kind of change) |

No open TODO item maps to this spec.

---

## 003 Muse Code runtime adapter

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Codex via `exec --json`, `debug models` (10) | TRUE | `crates/agent-runtime/src/codex/mod.rs:27` `"--json"`; `codex/runtime.rs:180` `["debug","models","--bundled"]` |
| 2 | "no Muse support anywhere in the tree (`grep -ri muse crates ui/src docs` is empty)" (11-12) | STALE | the grep returns 2 files today: `docs/superpowers/TODO.md`, `docs/superpowers/plans/2026-11-03-v3-factory-plan.md` (both this plan's own prose). `crates` and `ui/src`: none. No `crates/agent-runtime/src/muse/` |
| 3 | Muse Code 1.4.14 at `~/.local/bin/muse` (12-13) | TRUE, with a wrinkle | `~/.local/bin/muse --version` → `Muse Code 1.4.14 (1.4.14-R7309.1)`. The file is a 32K bash launcher (`#!/usr/bin/env bash`, `channel_url=https://api.meta.ai/muse-code/channels/…`, `update_interval 3600`) that self-updates; what `binaries` resolves is the wrapper, and the schema fingerprint can move under a channel update |
| 4 | `muse serve` over stdio; sandbox fixed per host; approval mode selected on the wire (15-16) | TRUE | `muse serve --help`: "The client owns this process's stdin and stdout… Sandbox posture… neither is negotiable over the wire… Approval mode… is selected on the wire, so there is no approval flag here" |
| 5 | `muse schema generate-json-schema --out DIR` offline; schemaVersion 1; sha256 fingerprint; 70 methods; 45 notifications; 2 server→client requests `approval/request`, `userInput/request` (17-19) | TRUE | `muse schema --help`; scratchpad `msp/manifest.json` `schemaVersion: 1`, `fingerprint: sha256:c94c3d1f…`, `experimental: false`; `msp.schema.json` parsed: `methods` 70, `notifications` 45, `requests` `['approval/request','userInput/request']` |
| 6 | `ApprovalMode` = `allowAll`, `promptUnmatched`, `onRequest`, `denyUnmatched` (20) | TRUE | `$defs/ApprovalMode.enum` exactly that |
| 7 | `--provider echo` runs the host with no model (21) | TRUE | `muse --help` "--provider <MODE> Startup provider: echo, meta, or local (default: meta)" |
| 8 | `model/list`, `session/setModel`, `session/setReasoningEffort`, `session/tokenUsage`, `usage/read`, `skill/list`, `plugin/list`, `subagent/*`, `item/delta`, `turn/*`, `session/setApprovalMode`, `approval/decide`, `session/resume`, `initialize`, `session/start` (22-23, 68-69, 78) | TRUE | all in the methods list; `session/tokenUsage`, `session/modelChanged`, `item/delta` are notifications |
| 9 | `approval/decide` echoes a requirement id (69, 124) | TRUE | `"requirementId"` appears 7× in `msp.schema.json` |
| 10 | Stint drives Muse through `muse exec` and ships `packages/adapters/muse-code/plugin` (25-26) | TRUE | scratchpad `stint-ro/packages/adapters/muse-code/src/index.ts:114` "Runs one `muse exec --json`"; `muse plugins list --json` shows `stint` 0.2.0 from `~/hackathon-meta-stint/packages/adapters/muse-code/plugin` (`.muse-plugin/`) |
| 11 | `Located::Unproven` (50) | TRUE | `binaries.rs:97` |
| 12 | `runtime.unclassified` (52) | TRUE | `crates/tervin-core/src/events.rs:539,577` |
| 13 | `Capabilities`, `native_permission_bridge` (106-107) | TRUE | `crates/tervin-core/src/capability.rs:99`; field referenced in `registry.rs`, `codex/runtime.rs`, `local/mod.rs`, `tests/capability_surface.rs` |
| 14 | `every_capability_a_runtime_declares_absent_says_why` (131) | TRUE | `crates/tervin-app/tests/capability_surface.rs:689` |
| 15 | `launch_options`, `CostSnapshot`, `LaunchConfig`, `LaunchChoice.efforts`, ACP pipe patterns, Rules arbiter (111, 114, 142-143) | TRUE | `runtime.rs:500` / `events.rs:218` / `runtime.rs:177` / `runtime.rs:521` / `src/acp/` / `rules-engine/src/policy.rs` mentions arbiter |
| 16 | `--disable-sandbox`, `--listen`, contributor mode, `--experimental` (97-98, 136) | TRUE | `muse serve --help` (`--listen`, `--disable-sandbox`, `--contributor-mode`); `muse schema --help` (`--experimental`) |
| 17 | `TERVIN_LIVE_CLAUDE` pattern (118) | TRUE | `claude/hooks.rs:987` |
| 18 | `docs/AGENTS.md`, `docs/ARCHITECTURE.md` (119) | TRUE | both tracked |

Open TODO item this spec covers: `TODO.md:354` "`capability_surface.rs` walks every new declaration" → FR-007. Note for the critic: `muse exec --help` shows `--approval-mode untrusted\|on-request\|never` for exec, but `serve` has none (wire-selected) — the spec is right to use `session/setApprovalMode`.

---

## 004 One plugin source for three hosts

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Claude `.claude-plugin/plugin.json` (9) | TRUE | all six checkouts carry one (orbit `plugin/.claude-plugin/`, unknot, claude-plugins `plugins/publish-guard/`, review-voice `plugins/review-voice/`, claude-stack `plugins/stack/`, circuit-breaker) |
| 2 | Codex CLI 0.163.0; `codex plugin`; marketplaces (9) | TRUE | `codex --version` → `codex-cli 0.163.0`; `codex plugin --help`: `add`, `list`, `marketplace`, `remove` (no `install`, no `validate`) |
| 3 | `.codex-plugin/` (10) | TRUE | Codex writes `~/.codex/plugins/cache/review-voice/review-voice/1.21.1/.codex-plugin/migrated-command-skills/` |
| 4 | Muse 1.4.14 `muse plugins`, marketplaces (10) | TRUE | `muse plugins --help`: `install <path>`, `install <plugin>@<marketplace>`, `list [--available] [--json]`, `marketplace add <name> <source>`, `validate <path> [--json]` |
| 5 | Muse accepts a root `plugin.json` with the Agent Plugins 1.0.0 `$schema` (10-11) | TRUE | `muse plugins validate <scratchpad>/agent-plugins-probe --json` → `{"valid": true}`; probe manifest `$schema: https://agent-plugins.org/schemas/1.0.0/plugin.schema.json` |
| 6 | …or one nested `.muse-plugin/`, `.codex-plugin/` or `.claude-plugin/` (11-12) | PARTIAL | `.muse-plugin` TRUE (stint, `manifest_family: native`); `.claude-plugin` TRUE (probe `a-command-only` valid, `manifest_family: claude-compatible`); `.codex-plugin` UNVERIFIED (no probe, nothing on disk to validate) |
| 7 | Agent Plugins 1.0.0 = root `plugin.json`, `skills/<name>/SKILL.md`, `mcp.json`; no hooks (12-13) | TRUE | agent-plugins.org: "`plugin.json` identifies the plugin and the Agent Plugins version it targets", `skills/summarize/SKILL.md`, "`mcp.json` describes stdio, Streamable HTTP, or legacy HTTP+SSE MCP servers"; hooks only under a client extension namespace (`com.example.client/hooks/`), not the portable core |
| 8 | Table: circuit-breaker valid, claude-compatible (20) | TRUE | `muse plugins validate ~/Projects/circuit-breaker --json` → valid |
| 9 | review-voice valid, partial, `allowed-tools` not representable (21) | TRUE | valid, `manifest_family: claude-compatible`, 15 diagnostics, e.g. `unsupported-capability` "Claude command declares `allowed-tools` entries that cannot be represented exactly" |
| 10 | stack valid, full (22) | TRUE | valid, `diagnostics: []` |
| 11 | orbit (`plugin/`), unknot, publish-guard invalid: hook handler field `args` unsupported (23-25) | TRUE | each → `{"error":{"code":"unsupported-field","message":"foreign hook handler field `args` is unsupported"}}`; probe `b-with-args` (`"command": "node", "args": [...]`) reproduces it |
| 12 | warden, forge: no plugin (26) | TRUE | `git ls-files` in both: no plugin manifest |
| 13 | Codex loads publish-guard, stack, orbit, review-voice (28-29) | TRUE | `~/.codex/config.toml:255 [plugins."publish-guard@quintinbotes"]`, `:258 stack@my-stack`, `:270 orbit@quintinbotes`, `:273 review-voice@review-voice`, all `enabled = true`; marketplaces `:93 quintinbotes = https://github.com/QuintinBotes/claude-plugins.git`, `:97 my-stack = ~/Projects/claude-stack` |
| 14 | migrated only 3 of review-voice's 10 commands into skills (29-30) | TRUE | `…/1.21.1/.codex-plugin/migrated-command-skills/` holds `source-command-calibrate`, `-init`, `-status`; `commands/` has 10 `.md` |
| 15 | Muse has none installed (only `stint`) (30) | TRUE | `muse plugins list --json` → one record, `stint` |
| 16 | review-voice 1.14.0 in all three Claude config dirs (30-31) | TRUE | `~/.claude`, `~/.claude-<second-profile>`, `~/.claude-<third-profile>` each `plugins/cache/review-voice/review-voice/1.14.0/.claude-plugin/plugin.json` `"version": "1.14.0"` |
| 17 | "1.21.0 in Codex" (31) | STALE | Codex cache today is `1.21.1` (`~/.codex/plugins/cache/review-voice/review-voice/1.21.1/`), the only version dir; `~/.codex/.tmp/marketplaces/review-voice/…` also 1.21.1. The 1.21.0 figure is the research file's (`research/reviewvoice-stack-plugins.md:14,52`) |
| 18 | "1.21.1 on origin" (31) | TRUE | `~/Projects/review-voice`: `main...origin/main [behind 55]`, `origin/main:plugins/review-voice/.claude-plugin/plugin.json` → 1.21.1, tag `review-voice--v1.21.1`; local HEAD a675707 at 1.14.0 |
| 19 | `claude plugin validate --strict` (39) | TRUE | `claude plugin validate --help`: `--strict  Treat warnings as errors (exit 1)`, `--json` |
| 20 | `claude plugin list --json`, `codex plugin list --json`, `muse plugins list --json`, `muse skills list --json` (46-47) | TRUE | each `--help` shows `--json` |
| 21 | "Codex's install from a local marketplace" (40) | PARTIAL wording | the verbs are `codex plugin marketplace add` + `codex plugin add`, not "install" |
| 22 | `steprunner` is the one consented-sequence exception (55) | TRUE | `ui/src/lib/steprunner.ts`, CLAUDE.md |
| 23 | untracked AGENTS.md is a find-and-replace copy naming Codex as architect (60-62) | TRUE | `AGENTS.md:19` "Codex must retain all architecture, security, and migration decisions", `:25-26` "Codex may modify only … unless Codex explicitly expands its scope" |
| 24 | `--dangerously-bypass-hook-trust` (66) | TRUE | `codex --help:100` |
| 25 | Claude Code version (not claimed) | info | `claude --version` → 2.1.317 |

No open TODO item maps to this spec.

---

## 005 Roles you can create

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | `store.rs` implements `save_role`, `role`, `tasks_using_role`, `delete_role` (8-9) | TRUE | `crates/tervin-work/src/store.rs:2142, 2197, 2247, 2268` (+ `roles` :2224) |
| 2 | "none has a caller in `tervin-app`; there is no `role_*` command and no `invoke` for one" (9-10) | STALE → FALSE today | `crates/tervin-app/src/lib.rs:1186-1188` registers `work::role_list`, `role_save`, `role_delete`; `work.rs:1236-1259` implements them; `ui/src/lib/api.ts:4731 roleList`, `:4742 roleSave`, `roleDelete`; `ui/src/surfaces/settings/roles.tsx` + `settings.roles.dom.test.tsx`. Landed `bc99974` 2026-09-19 (`TODO.md:188`) |
| 3 | "`LaunchPreview.roles` is always empty" (10) | FALSE | `work.rs:3645-3646` fills it from `board.roles(&task.project_root)`; `ui/src/components/LaunchModal.tsx:114` reads `preview.roles` |
| 4 | "`task.role_id` is always null" (10) | FALSE | `task_create`/`patch` take `role_id` (`work.rs:2650, 2751`); the launch resolves `role_id` from the draft or the task (`work.rs:3636-3640`); the Thread carries it (`ui/src/lib/store.ts:2630 role?: { id; name } \| null`; `useFleet.ts:227-228` "`ThreadView.role` is written at launch") |
| 5 | graph hardcodes `role: "custom"` (`useFleet.ts:223`) (11) | STALE | `useFleet.ts:222-224` is now a comment recording that the literal was removed; `:230 role: thread.role?.name` |
| 6 | Agents draws the profile name in the role's place (`useAgents.ts:533`) (11-12) | PARTIAL | `useAgents.ts:533 role: ROLE_UNTIL_PHASE_3` (`:229 const ROLE_UNTIL_PHASE_3: Role = "custom"`); `:534 agent: profile?.name ?? view.runtimeId` is a separate field. The placeholder is real; "profile name in the role's place" is not what the code does |
| 7 | trace export says "Role attribution is absent from Run records" (`work.rs:801`) (12-13) | STALE line | text is at `work.rs:924`; a fourth placeholder is `ui/src/surfaces/runs/RunTrace.tsx:26` "Role was not recorded on this Run; phase 5 adds role presentation." |
| 8 | "Six drawn things wait on this" (13) | UNVERIFIABLE | the parity audit's count (`docs/research/2026-09-19-design-parity.md:365`) |
| 9 | US1: Settings → Roles with name, colour, default mode, instructions, handoff rules, subagent policy; create/edit/delete (18-19) | STALE (exists) | `RoleDraft` (`api.ts:4705-4722`): `name`, `colour`, `glyph`, `defaultMode`, `instructions`, `handoffRules: string[]`, `subagentPolicy`; `roles.tsx` is the editor. What is open is `TODO.md:161`: four form defects (false "was written before Tervin kept a shape" hint on a new Role, two New-role buttons on an empty list, "Roles" heading twice, two label registers) — the spec does not own them |
| 10 | FR-001 `role_list/role_save/role_delete` with `invoke()` callers | STALE (done) | as #2 |
| 11 | FR-004 Settings → Roles composed from Glow with a dom test per state | STALE (exists) | `settings.roles.dom.test.tsx` |
| 12 | SC-002 no `role: "custom"` / `ROLE_UNTIL_PHASE_3` in `ui/src` | TRUE as still-open | `useAgents.ts:229,533` remain; `role: "custom"` survives only in `useFleet.ts:222` comment |
| 13 | `SealedRun`; seal change needs plan + adversarial review (Constitution IV) (47-48) | TRUE | `block_engine::run::SealedRun` (`crates/tervin-app/tests/run_trace.rs:4`); `constitution.md:55-58` |
| 14 | Input: parity finding 2 (`docs/research/2026-09-19-design-parity.md` §3 finding 2) (4) | TRUE but stale source | `docs/research/2026-09-19-design-parity.md:346-365` makes the same four claims; `bc99974` landed the same day |
| 15 | "colours are role tokens, not free hex" (41) | UNVERIFIED | `RoleDraft.colour: string`; `api.ts:4738` names a `bad_colour` refusal; whether it is restricted to tokens was not read. Role glyph union is `ui/src/design/glow/icons.tsx:168` |
| 16 | the five role tiles / spec 8.1, 8.5 (4, 54) | TRUE | `glow-design.md:240` §8 The work model |

Open TODO items this spec should own and does not: `TODO.md:161` (four Roles form defects); `TODO.md:188-189` "plumbing": filled `RoleTile`, Block header role label, Threads card role avatar are fixture-tested and "none has run against a real Role"; `TODO.md:320` "what phase 5 adds is the roles column once roles exist" (US3 covers Agents rows, say so).

---

## 006 Tervin Rules edited from the window

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | `rules_add`/`rules_remove` registered and unwired (`ipc.registered.test.ts:139-160`) (8) | TRUE, path imprecise | registered `crates/tervin-app/src/lib.rs:1120-1121`, bodies `commands.rs:3201-3208`; the UNWIRED list is `ui/src/lib/ipc.registered.test.ts:135-154` with `"rules_add"`, `"rules_remove"` at `:151-152` |
| 2 | design Policy panel names `.tervin/policy.yaml` (9-10); cited `Tervin.dc.html:996-997` (4) | TRUE fact, STALE/FALSE line | `Tervin.dc.html:996-997` are graph-node stroke lines (`stroke: sel ? "#F2F3F7" …`). The Policy panel is `:1462-1463`: title "Policy", action "Open in editor", row `main: ".tervin/policy.yaml"`, sub "Read only. Consent is recorded against a digest of the bytes you were shown." (also fixture rows `:566`, `:573`). The design refreshed in `7525980` after the audit, which moved the lines |
| 3 | `policy.yaml` exists nowhere in the tree | TRUE | `grep -rn policy.yaml crates ui/src` → 0 |
| 4 | real store is `PolicyRule[]` via `rulesList()` (`rules.tsx:94`) (10-11) | TRUE | `ui/src/surfaces/settings/rules.tsx:94 .rulesList()`; `api.ts:2067 invoke<PolicyRule[]>("rules_list")` |
| 5 | Guided sentence is an Option, `None` (28) | TRUE | `crates/rules-engine/src/explain.rs`; CLAUDE.md |
| 6 | FR-003 dry-run evaluation | building blocks exist | `classify(command, cwd)` `classify.rs:298`; `Policy::evaluate(action, kind, ctx)` `policy.rs:488` |
| 7 | FR-004 audit before effect | today absent | `rules_add` is `state.rules.add_rule(rule)` with nothing else (`commands.rs:3201-3203`) |
| 8 | Input: parity finding 3 (4) | TRUE | `design-parity.md:367-375` |
| 9 | Design form of the panel | note for rule 2 | the design draws Policy as a read-only path row with an "Open in editor" action (`:1462`); FR-001/US1 draw an add/remove editor in Settings → Rules. That is a deliberate deviation from the designed form, which rule 2 says is a finding unless argued as the honest form in the designed slot |

No open TODO item maps to this spec.

---

## 007 Model and effort at every launch

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Codex models and efforts from `codex debug models --bundled` (done, `e91103d`) (9-10) | TRUE | `codex/runtime.rs:178-187`; commit `e91103d` exists; `TODO.md:289` |
| 2 | local adapter offers its probed `/v1/models` (10) | TRUE | `local/mod.rs:774 launch_options`; `local/identify.rs:29`; `TODO.md:290-292` done |
| 3 | `LaunchDraft`/`LaunchPreview` carry `model`, no `effort` (11-13) | TRUE | `work.rs:3375-3378`, `:3413-3421` (`pub model: Option<String>`); `grep -rn effort crates/tervin-work/src/` → empty |
| 4 | `LaunchProfile.models[].efforts` reaches the modal (12) | TRUE | `api.ts:644 efforts?: LaunchChoice[]`; `work.rs:3392 models: Vec<LaunchChoice>` |
| 5 | `LaunchConfig.effort` exists (13) | TRUE | `agent-runtime/src/runtime.rs:177` |
| 6 | `shell/DefaultAgentChip.tsx:93` draws `profile.model` for any profile (14) | TRUE | `:93 {profile.model && (` |
| 7 | ACP declares `model_selection: Unsupported` (15) | TRUE | `acp/mod.rs:239-242` |
| 8 | composer draws nothing on an empty list (16) | TRUE | `ui/src/surfaces/terminal/Composer.tsx:257 {composer.hasModels && …}` with no else; `useComposer.ts:1112 hasModels: models.length > 0`; `components/ThreadPanel.tsx:1690` returns `null` |
| 9 | `Discovery` has no typed "could not establish" and no `checked_at` (17) | TRUE | `runtime.rs:70-80`: `available: bool`, `notes: Vec<String>`, no `checked_at` |
| 10 | `binaries.rs:99-111` forbids matching on note text (47) | TRUE | `ABSENCE_NOT_ESTABLISHED` doc, `binaries.rs:100-111` |
| 11 | Input `TODO.md:287-306` (4) | STALE range | the four items run `TODO.md:295-314` (effort `:312`, Discovery `:313-314`) |
| 12 | `docs/research/choosing-a-cli-and-a-model.md` (5) | TRUE | tracked |
| 13 | example: `gpt-5.5` at `high`; a model without `max` never offers it (23-24) | TRUE | `codex debug models --bundled`: `gpt-5.5` → low, medium, high, xhigh (no max); `gpt-5.6-luna` has max |
| 14 | `LaunchModal.tsx`, `api.ts` (44) | TRUE | `ui/src/components/LaunchModal.tsx` |
| 15 | US4 `Unestablished { reason }` | note | `Located::Unproven { reason }` already exists (`binaries.rs:97`); `TODO.md:193` says the preview "carries `Located` itself because `Discovery` collapses `NotInstalled` and `Unproven` into one boolean" — the spec should reuse the arm, not mint a second word |

Open TODO items: all four (`TODO.md:295-314`) are owned by this spec.

---

## 008 Container and gVisor isolation

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | v3 spec §9 Isolation: `isolation.rs`, `docker run --rm -it`, `-w <worktree>`, `PORT`, `--runtime=runsc` after `docker info` (4, 8-12) | TRUE | `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:290-298` |
| 2 | `agent-runtime/src/isolation.rs` does not exist yet | TRUE | `git ls-files crates/agent-runtime/src \| grep -i isolation` → empty |
| 3 | Forge `deploy/sandbox/*.Dockerfile`, squid egress config (12-13) | TRUE | `~/Projects/forge`: `deploy/sandbox/{base,go,node,python}.Dockerfile`, `deploy/sandbox/squid.conf` |
| 4 | hardening: non-root, `cap_drop ALL`, read-only rootfs, `network=none`, strengthen-only (13-14) | TRUE | `forge/packages/agent-runtime/forge_agent/sandbox/container.py:5-7, 78-90`; `selection.py:1-7` "strengthen-only, never downgrade … worktree < container < gvisor < microvm" |
| 5 | Forge Apache-2.0, Tervin MIT (15) | TRUE | `forge/LICENSE` Apache 2.0; `tervin/LICENSE` MIT |
| 6 | "Forge's microVM tier is not adopted: Forge never observed it passing" (15-16) | UNVERIFIABLE / overstated | `research/forge.md:65` "Forge's gVisor and Firecracker tiers only run in a CI job that needs virtualization; I did not see them pass", `:91` "Not checked live: … that gVisor/Firecracker run"; `grep -i "runsc\|firecracker\|kata\|microvm\|gvisor" forge/.github/workflows/*.yml` → nothing. The non-observation is the researcher's, and it covers gVisor as much as microVM |
| 7 | "no client crate (spec §13)" (47) | TRUE | `glow-design.md:396` "Docker through the CLI in the PTY, never a client crate" |
| 8 | `isolation_probe`, `isolation_defaults_save` are new (43) | TRUE | grep → nothing |
| 9 | Settings → Isolation (32) | today an absence | `ui/src/surfaces/settings/useSettings.ts:122` `unbuilt("Isolation defaults", …, "phase 4 …")` |
| 10 | `Located::Unproven` → "could not check" (44-45) | TRUE | `binaries.rs:97` |
| 11 | Muse's own OS sandbox stays on (40) | TRUE | `muse sandbox` subcommand; `--disable-sandbox` exists and the spec says never passed |
| 12 | docker / `runsc` presence on this machine | not probed | no docker command was run |

Open TODO items: `TODO.md:269-271, 274` are owned by this spec. `TODO.md:331` "Port isolation with `PORT` and `TERVIN_PORT`" (phase 6) overlaps the `PORT` mount in US1 — say which spec owns it (012 or 008).

---

## 009 Model providers and keys

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Input: v3 spec phase 4 `models.rs`, BYOK, Test connection, Local row (4) | TRUE | `glow-design.md:411` "Isolation and providers. Section 9 isolation, `models.rs`, BYOK and Test…"; `:123` `models.rs` (provider to runtime) in `crates/agent-runtime` |
| 2 | `models.rs` does not exist yet (9) | TRUE | `git ls-files \| grep models.rs` → empty |
| 3 | "it goes to the macOS Keychain, never to a file Tervin writes" (16-17); FR-002 "Keys only in Keychain" | FALSE premise | the v3 spec this spec cites decided the opposite: `glow-design.md:72` decision 29 "**Secrets are environment variable names only.** Tervin resolves them through the login shell at the moment of use, Test connection reads them live … Tervin writes no secret to disk. **No Keychain.**" The product says so too: `crates/tervin-app/src/macos.rs:430` "Tervin holds no secret of its own and writes nothing to the Keychain". Spec 009 reverses a recorded decision without saying so |
| 4 | Anthropic → Claude Code, OpenAI → Codex, Meta → Muse, OpenAI-compatible → local (9-10) | TRUE in substance | `muse --help` providers `echo, meta, local` (default meta); the v3 spec never names Muse (`grep -i muse` → nothing), so the row is new |
| 5 | Local row from the adapter's `/v1/models` probe (23) | TRUE | `local/identify.rs:29`; `local/mod.rs:774` |
| 6 | `prices.toml` owned by spec 015 (29) | TRUE | `specs/015-connect-identity/spec.md:27`; `TODO.md:351` phase 8; file does not exist |
| 7 | `provider_key_save`, `provider_test`, `TERVIN_LIVE_PROVIDERS` are new (19, 32) | TRUE | grep → nothing |
| 8 | host CLIs hold their own auth (27) | TRUE | `muse auth`, `muse login`; `macos.rs:430-432` "each agent … owns them" |
| 9 | Muse provider modes `meta`, `local`, `echo` (35) | TRUE | `muse --help` |

Open TODO items: `TODO.md:272-273` are owned by this spec; `:351` is 015's as the spec says.

---

## Cross-cutting notes for the controller

- Two specs cite line numbers from the 2026-09-19 parity audit that have moved: 005 (`useFleet.ts:223`, `work.rs:801`) and 006 (`Tervin.dc.html:996-997`, `ipc.registered.test.ts` path). The audit itself (`docs/research/2026-09-19-design-parity.md:346-375`) is stale on roles.
- Spec 005's whole Context paragraph is the pre-`bc99974` world; the spec needs rewriting around what remains: `ROLE_UNTIL_PHASE_3` in Agents, `RunTrace.tsx:26` and `work.rs:924` in Runs/trace, the role inside the seal, and `TODO.md:161`'s form defects.
- `~/.local/bin/muse` is a self-updating launcher, not the binary; spec 003's fingerprint edge case is the common case, not the edge.
- Spec 009 contradicts v3 decision 29 (no Keychain) and the spec 004/003 hosts' own auth; the critic should rule which stands.
- Not verified: `.codex-plugin/` accepted by Muse; docker/runsc presence; the 1.21.1 origin state beyond the local clone's fetched refs.
