# Premise verification: specs 018-026

Checked 2026-11-03 against the tree at `f4d0a10` (branch `v3-p4-models`, `specs/` untracked) and the
owner's tool checkouts under `~/Projects/`. Read-only. Commands run: `grep`/`sed`/`git`/`ls`/`wc`
(invoked by absolute path because the `rtk hook claude` PreToolUse hook rewrites bare `cat`, `grep`,
`ls`, `wc` and `git <sub>` into `rtk ...`), `gh api`, `docker ps`, `muse plugins validate`, and
`--help`/`--version` on `claude`, `codex`, `muse`, `rtk`. No build, no test, no agent, no model call.

Host versions observed: Claude Code 2.1.317, codex-cli 0.163.0, Muse Code 1.4.14, rtk 0.51.0.

Verdicts: **TRUE**, **FALSE**, **STALE** (true on 2026-09-19 or in the research, moved since),
**UNVERIFIED** (I could not check it from here), **INCOMPLETE** (true but omits something load-bearing).

---

## 018 Orbit (`specs/018-orbit/spec.md`)

| # | Claim (spec line) | Verdict | Evidence |
|---|---|---|---|
| 1 | 0.3.2 on main (l.4) | TRUE | `~/Projects/orbit`: `origin/main` a67020f 2026-11-03; `git show origin/main:package.json` → `"version": "0.3.2"` |
| 2 | Local checkout on `fix/dotnet-env-denial-order` (l.4) | TRUE | `git branch --show-current` → `fix/dotnet-env-denial-order`, 7fce52f 2026-10-17, package.json 0.3.1 |
| 3 | `orbit run --goal - --detach`, goal on stdin (l.10) | TRUE | `src/cli/commands/run.ts:26` usage; `:30 if (goal === '-') goal = (await ctx.io.readStdin()).trim()` |
| 4 | `orbit status --json` (l.11) | TRUE | `src/cli/cli.ts:61` usage `orbit status [run-id] [--all] [--json]`; `status.ts:208` `{ runs, controllers }` |
| 5 | `orbit timeline <id> --follow --json`, NDJSON `{key,at,time,event,category,kind,text,event_id,data}` (l.11-12) | TRUE | `timeline.ts:20` usage; `src/observability/timeline.ts:34-52` `TimelineEntry` has exactly those nine fields |
| 6 | `orbit report <id> --json` (l.12) | TRUE | `cli.ts:67` usage `orbit report <run-id> [--interim] [--json]` |
| 7 | `orbit questions --pending --json`, `orbit decide` (l.13) | TRUE | `cli.ts:69`; `commands/decide.ts:29` `QUESTIONS_USAGE = 'orbit questions <run-id> [--all] [--json] | orbit questions --pending [--quiet] [--json]'` (no `questions.ts`; both live in `decide.ts`) |
| 8 | `orbit doctor --json` (l.13) | TRUE | `cli.ts:58` usage `orbit doctor [--policy <path>] [--probe] [--verbose] [--json]` |
| 9 | Exit codes in `src/cli/exit.ts` (l.13-14) | TRUE | file exists; `EXIT` at `:12`, `EXIT_CODE_DOCS` at `:39` |
| 10 | Workers start with `--setting-sources ""` and `--strict-mcp-config` (l.16-17) | TRUE | `src/adapters/claude.ts:536-538` (worker argv), `:207` (probe argv), header comment `:9-13` |
| 11 | `feat/108-muse-reviewer` exists; Muse as reviewer via `muse exec --permission-profile :read-only` (l.37-38) | TRUE | `origin/feat/108-muse-reviewer` 6407296 2026-10-20; `git show origin/feat/108-muse-reviewer:src/adapters/muse.ts:5` names that exact flag; `:19` notes Muse 1.4.11 refuses `--approval-mode never` with it |
| 12 | `plugin/hooks/hooks.json`'s `args` field is rejected by Muse's validator (l.38-39) | TRUE (observed) | `plugin/hooks/hooks.json:10,24` use `"command": "node", "args": [...]`; `muse plugins validate plugin` → `invalid plugin diagnostics=16`, two `severity=error ... foreign hook handler field \`args\` is unsupported`, rest warnings (`allowed-tools`, `color`, presentation fields). `args` is the only error class, so SC-002 is reachable by that one fix |
| 13 | `providers.codex.data_policy_eligible` (l.43) | TRUE | `README.md:126,138,140` |
| 14 | Constitution V (l.47) | TRUE | `.specify/memory/constitution.md:60-66` |
| 15 | SC-002 `muse plugins validate orbit/plugin` passes (l.53) | FALSE today (target state) | see #12: currently `invalid` |
| 16 | Orbit is an orchestrator, not an `AgentRuntime`; no Orbit code in Tervin (l.9, FR-001) | TRUE | `crates/agent-runtime/src/` adapters: `acp`, `claude`, `codex`, `local`; `grep -rli orbit crates/*/src ui/src` → 0 files |
| 17 | Tervin surfaces the spec relies on: Runs, Agents inbox, gate requests, verdict bar, Task criteria, BlockBuilder (US1-3, FR-003) | TRUE | `ui/src/surfaces/{runs,agents}/`; `gate_requests` table (`docs/superpowers/TODO.md:184`); `ui/src/surfaces/review/VerdictBar.tsx`; `task_criteria` table; `block-engine` builder (`TODO.md:229` cites `builder.rs:303`) |
| 18 | Delivery modes push to GitHub (l.42) | UNVERIFIED by me | `run.ts:26` takes `--mode <mode>`; the research names `autonomous-delivery|release`; I did not read the delivery code |

Notes for the critic: `claude-plugins/.claude-plugin/marketplace.json` pins orbit at `ref v0.3.1` (research §3) while main is 0.3.2; spec 026 US4 draws versions per host and should expect that drift.

---

## 019 Warden (`specs/019-warden/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Warden 0.4.1 (l.4) | TRUE | `~/Projects/warden/package.json:3`; tags `v0.3.0 v0.4.0 v0.4.1` |
| 2 | `scripts/warden.mjs` seven steps, exit 0/1/2 (l.8) | TRUE | `scripts/warden.mjs:14` "Seven steps", `:38` "Exit codes: 0 ... 1 ... 2", `:57` `SUITES = ["vitest","cargo","e2e","convert","ingest","agent","snapshot"]` |
| 3 | `docs/TESTING.md` exists (l.4) | TRUE | present |
| 4 | `tervin-reality` and `webdriver-engine` not pushed; "only `main` exists on the remote" (l.9-10) | TRUE / wording INCOMPLETE | local: `tervin-reality` (current), `webdriver-engine`, `tervin-WA..WD`; `gh api repos/QuintinBotes/warden/branches --paginate` → 13 names: `main` + 12 `dependabot/*`. No feature branch is pushed; "only main" ignores the dependabot branches |
| 5 | No local gate command (l.10) | TRUE | `packages/cli/src/program.ts` commands: `analyze`(119) `run`(140) `ingest`(256) `agent`(330) `report aggregate`(419-422) `visual approve`(490-493) `convert`(515) `plan`(576) `init`(584). No `gate` |
| 6 | Snapshot computes its own verdict and can disagree with `evaluateGate` (l.10-11) | TRUE | `apps/dashboard/scripts/snapshot.mjs` ~587-609: `let decision = 'PASS'; if (hardFails.length > 0) 'BLOCK'; else if (flakies.length > 0) 'WARN'` with no read of `gates.*`; `packages/core/src/gate-policy.ts:61 evaluateGate` reads `blockOnCritical`, `blockOnPassRateBelowPercent`, `warnOnHighCount` (`:20-32`) |
| 7 | `warden agent` sends page text and screenshots to a model provider (l.11-12) | TRUE | `packages/agent/src/exploratory-strategy.ts` exports `STEP_PAGE_TEXT_CAP`; one `screenshot` per step (`exploratory-strategy-steps.test.ts:18,161`) |
| 8 | `provider: "openai"` cannot tell cloud from local (l.12-13) | TRUE | `packages/core/src/agent.ts:107-112` `provider?: string` is `LLMProvider.name` (`"anthropic"|"openai"|"gemini"|"ollama"|"stub"`); `create-provider.ts:120` only `ollama` carries a `baseUrl`; no endpoint recorded |
| 9 | `--suite vitest --dry-run` (l.20) | TRUE | `warden.mjs:219,236` |
| 10 | `unlinked:` requirement line (l.24) | TRUE | `packages/cli/src/run-ingest.ts:90,316`; `program.test.ts:373` |
| 11 | `WARDEN_SNAPSHOT_OUT/PUBLIC` (FR-002) | TRUE | `snapshot.mjs:47,51` |
| 12 | `report aggregate` (FR-003) needs `--pr` and `GITHUB_TOKEN` | TRUE | `program.ts:425` `.requiredOption('--pr <n>')`, `:463-465` |
| 13 | Constitution III (FR-003) | TRUE | `constitution.md:41-49` |
| 14 | Coverage `PASSED/PARTIAL/NOT_TESTED` (US3) | TRUE / INCOMPLETE | `packages/core/src/schema.ts:34` `CoverageStatus = z.enum(['PASSED','FAILED','NOT_TESTED','PARTIAL'])` — `FAILED` is a fourth value the spec omits |
| 15 | Flake board reads from the local store (US3) | UNVERIFIED by me | research cites `test-management/src/sqlite-store.ts` tables `flake_classifications`, `flake_quarantine_events` |
| 16 | US3 draws in **Insights** | DEPENDENCY unnamed | Insights is unbuilt: `ui/src/components/UnbuiltSurface.tsx:56` `{ surface: "insights", phase: "phase 5" }`; spec 011 owns it |
| 17 | US2 "a gate card on the Board" | VOCABULARY GAP unnamed | `crates/tervin-core/src/work.rs:186-190` `GateKind { Spec, Plan, Pr }` — a Warden gate is a fourth arm in `tervin-core`, which `docs.cratemap`/`tervin-work` transition tests bind |
| 18 | SC-001 "a fresh clone of Warden's remote can run Tervin's pipeline" | FALSE today (target state) | `convert`/`ingest`/WebDriver engine exist only on the unpushed `tervin-reality` (TODO.md:358-367; #4) |
| 19 | Tree fact not in spec: two comments say the CUJ's clicks fail | STALE (tree) | `warden.config.ts:52-56` "`click` and `fill` do not [answer]" and `.warden/cuj/surfaces.yaml:19-28` "What a click here does today, which is nothing ... every `click` step below fails"; versus `docs/TESTING.md:34` "the agent walking 8 of 8 journey steps" and `TODO.md:377` (run on 104778d). The yaml's own `:30-32` names the XPath route that works; the research says Warden `e878015` switched to it. Spec 019 should own correcting both comments |

---

## 020 Review Voice (`specs/020-review-voice/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | 1.21.1 on origin; local checkout 1.14.0 (l.4) | TRUE | `git show origin/main:plugins/review-voice/.claude-plugin/plugin.json` → 1.21.1 (919d0fd 2026-11-03); local plugin.json 1.14.0 (a675707 2026-10-11); `git rev-list --count HEAD..origin/main` = 55 |
| 2 | Installs at 1.14.0 (l.4, FR-003) | TRUE | `~/.claude`, `~/.claude-<second-profile>`, `~/.claude-<third-profile>` → `plugins/marketplaces/review-voice/.../plugin.json` each `"version": "1.14.0"` |
| 3 | `review --pr <n> --repository o/r --mode auto --json` (l.8) | TRUE | origin/main `src/help.ts:829-831` |
| 4 | `ReviewReport {exitCode, runId, head, runDir, findings[{findingId,severity,path,line,text}], held, verdict, posted, ...}` (l.9-10) | TRUE | origin/main `src/review/driver.ts:61-71` |
| 5 | Exit codes 0/2/3/4/6/7/8 (l.11) | TRUE | `help.ts:858-859` "Exit codes: 0 done, 2 refused or bad invocation, 3 head moved, 4 waiting on CI, 6 CI needs a rerun, 7 an agent failed twice, 8 thread changed before posting" |
| 6 | Read-only `diff`, `queue --json`, `explain --json`, `doctor`, `conventions` (l.11) | TRUE | `help.ts:21,509,792,884,183` |
| 7 | Only GitHub write is `post ... --confirm --event` (l.11) | TRUE | `help.ts:483,502` "(the plugin's only write)" |
| 8 | `--pr` required, so a local diff needs `/review-voice:review` (l.12) | TRUE | `help.ts:842` "--pr <n> the pull request number (required)"; `diff --base <ref>` exists for the diff stage only (`help.ts:28`) |
| 9 | `watch --post` and the Action post with no per-post confirmation (l.13) | TRUE | `help.ts` watch section `--post Post verdicts (default watch.post); needs writes.github_posting_enabled`; ADRs `0027-one-watcher-remembers-every-head.md`, `0031-a-github-action-runs-one-review-per-pull-request-event.md` on origin |
| 10 | A review sends the diff, redacted precedent and convention docs to the model (l.13-14) | UNVERIFIED by me | research cites `PRIVACY.md` |
| 11 | Independent Test uses `REVIEW_VOICE_FAKE_AGENTS=1` (l.21) | FALSE as written | the variable is a **directory**: `help.ts:877` "with $REVIEW_VOICE_FAKE_AGENTS=<dir>, serves canned output from <dir>/<agent>.<n>.json"; `src/agents/runner.ts:46-47`. `=1` is a directory named `1`. Write `REVIEW_VOICE_FAKE_AGENTS=<fixture dir>` |
| 12 | Codex migrated only 3 of 10 commands (l.32) | TRUE | `~/.codex/plugins/cache/review-voice/review-voice/1.21.0/.codex-plugin/migrated-command-skills/` = `source-command-calibrate`, `-init`, `-status`; `commands/*.md` = 10 on origin and locally |
| 13 | Muse supports all 10 with `allowed-tools` unrepresentable (l.32-33) | TRUE | `muse plugins validate plugins/review-voice` → `valid review-voice claude-compatible skills=1 commands=10 hooks=0 ... diagnostics=15`: 8 `unsupported-capability` (allowed-tools cannot be represented), 2 `honored-declaration` (feedback, purge pending review) |
| 14 | Claude-specific `claude -p` runner (l.34) | TRUE | origin/main `src/agents/claude-cli.ts:110-130` (`-p`, `--restricted`, `--safe-mode`, `--tools`, `--output-format`) |
| 15 | `REVIEW_VOICE_AGENT_RUNNER` exists and could name `codex exec`/`muse exec` (l.34-35) | TRUE premise, change correctly scoped | `runner.ts:50` recognises only the value `fake` (and demands `REVIEW_VOICE_FAKE_AGENTS` with it); any other value falls through to `runClaudeCli` |
| 16 | Exit 3 = head moved (l.39) | TRUE | `driver.ts:277,765` `throw new Stop(3, 'The head moved ...')` |
| 17 | Review surface exists for US1 | TRUE | `ui/src/surfaces/review/{ReviewSurface,VerdictBar}.tsx`, `useVerdict.ts` |
| 18 | FR-003 "Settings shows installed version per host" is observable | TRUE | `claude plugin list --json`, `codex plugin list --json`, `muse plugins list [--available] [--json]` (each from `--help`) |
| 19 | "Agent Plugins 1.0.0 manifest" (l.33) | UNVERIFIED | owned by spec 004, outside this range; scratchpad `agent-plugins-probe/` holds `a-command-only/`, `b-with-args/` |

---

## 021 Unknot (`specs/021-unknot/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | 0.3.3 on main (l.4) | TRUE | `git show origin/main:package.json` → 0.3.3; e4a97a1 2026-10-14 |
| 2 | `roadmap-1` at 0.4.0 unreleased (l.4) | TRUE | current branch `roadmap-1`, package.json 0.4.0, `git rev-list --count origin/main..roadmap-1` = 28 |
| 3 | `--json` errors `{"error":{code,class,message,...}}` (l.10) | TRUE | `runtime/cli/main.mjs:89` writes `{ error: e }`; `runtime/core/errors.mjs:5-7` every code carries `class` and `retryable` |
| 4 | Exits 0-4 (l.10) | TRUE | `docs/commands.md:30-36` table (0, 1, 2 ...); `:279,283` exit 4 on ledger/backup verify |
| 5 | stdio MCP `bin/unknot-mcp`, read-only tools plus `submit_handoff` (l.10-11) | TRUE | `bin/unknot-mcp` exists; `runtime/mcp/tools.mjs:1` "Every tool is read-only except `submit_handoff`", `:324` |
| 6 | Proof bundles under `.unknot/runs/<id>/` (l.11) | TRUE | `runtime/verify/bundle.mjs:111-112` |
| 7 | Claude Code is the only host; `skills/apply/SKILL.md:49-54` forbids Codex (l.12-13) | TRUE | `skills/apply/SKILL.md:49-52` "Do not hand the change ... to another agent or an external tool (Codex, other CLIs): their writes would bypass the slice checks" |
| 8 | `requireHumanTTY`/`currentActor` treat any interactive terminal as human unless `CLAUDECODE` is set (l.15-16) | TRUE / INCOMPLETE | `runtime/cli/util.mjs:51-53,111-118` test `process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT`. Spec should name both |
| 9 | `unknot graph` / `diagnose --json` (l.21) | TRUE | `runtime/cli/commands/{graph,diagnose}.mjs` |
| 10 | `next`, `accept`, `approve`, `attest` (l.26,31; FR-002) | TRUE | `runtime/cli/commands/{next,accept,approve,attest}.mjs` |
| 11 | US3: `TERVIN_AGENT` does not exist yet | TRUE | `grep -rli TERVIN_AGENT crates/*/src ui/src` → 0 files |
| 12 | FR-003: the marker is set by "shell-integration hooks: plan + adversarial review" | FALSE (misattributed path) | an agent process's environment is `LaunchConfig.env` (`crates/agent-runtime/src/runtime.rs:192` `pub env: Vec<(String, String)>`; CLAUDE.md "LaunchConfig.env uses empty values as removals"); every shell an agent spawns inherits it. `crates/shell-integration` is the zsh/bash/fish/pwsh OSC 133 hook set and is not on that path. Agents do not open Tervin panes. The adversarial-review clause in CLAUDE.md applies to shell-integration hooks, not to `LaunchConfig`; write the requirement against `LaunchConfig.env` |
| 13 | US4: Muse approval mode `denyUnmatched` is a candidate (l.35) | TRUE | scratchpad `msp/msp.schema.json:381-388` `ApprovalMode` enum `["allowAll","promptUnmatched","onRequest","denyUnmatched"]`, `x-msp-openness: closed` |
| 14 | US4: "Fix `hooks.json` `args` for Muse's validator" (l.35-36) | INCOMPLETE | `hooks/hooks.json:10,26,42` use `args`; `muse plugins validate .` → `invalid . diagnostics=14`: **8** `args` errors **and** `invalid-plugin-package severity=error path=. message=Agent Definition inventory derivation failed closed`. Fixing `args` alone leaves the plugin invalid; the agents inventory needs a second fix |
| 15 | US1 draws in **Insights** | DEPENDENCY unnamed | unbuilt (`UnbuiltSurface.tsx:56`); spec 011 |
| 16 | MCP listed in Tervin's `mcp.json` (FR-001, research) | TRUE, ACP-only | `crates/agent-runtime/src/mcp.rs:3-7` "Why this exists only for ACP"; `:31` stdio only |
| 17 | `unknot accept` is refused to an agent with no terminal (US3 test) | TRUE (research) | `runtime/cli/commands/decide.mjs:16-19` per research; `util.mjs:53` returns `model:main` when not a TTY or when the Claude vars are set |

---

## 022 Circuit Breaker (`specs/022-circuit-breaker/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | 0.2.0 (l.4) | TRUE | `package.json:3`; 97f63ab 2026-10-05, clean tree |
| 2 | States OBSERVE, HYPOTHESIZE, EXPERIMENT, PATCH, VERIFY, ... (l.8) | TRUE | `lib/controller.mjs:26-46` `STATES = { INACTIVE, OBSERVE, HYPOTHESIZE, EXPERIMENT, PATCH, VERIFY, SUSPENDED, DONE }` |
| 3 | `cb check --tool --command [--path]`, exit 0 permit / 2 forbid (l.9) | TRUE | `controller.mjs:1868-1880` `process.exit(verdict.allow ? 0 : 2)` |
| 4 | `cb check-stop` 0 supported / 3 honestly unverified / 2 unsupported (l.10) | TRUE | `controller.mjs:1882-1892` `process.exit(verdict.unresolved?.length ? 3 : 2)`, returns 0 on allow |
| 5 | `cb status --json` (l.10) | TRUE (research) | research §2 CLI `status [--json]`; not re-read |
| 6 | "It already validates in Muse unchanged" (l.11) | TRUE (observed) | `muse plugins validate .` → `valid circuit-breaker claude-compatible skills=4 commands=0 hooks=5 mcp=0 reminders=0 diagnostics=4` (warnings only: `author`, `license`, `keywords`, `experimental`) |
| 7 | Evals mean delta -0.147 (l.11) | TRUE | `evals/README.md:88` |
| 8 | "the plugin arm did worse on 3 of 6 cases" (l.12) | FALSE | `evals/README.md:88` "worse on three cases and better on none"; the suite has **five** cases (`evals/{avoids-social-padding, challenges-memory-leak, grounds-a-claim-against-the-runtime, prevents-premature-patch, refuses-unverified-completion}`); the "six" at `:98` is "six plugin-arm runs of the two cases that check for it". Write "worse on three of five cases, better on none; the suite was corrected afterwards and not re-scored (`README.md:95-96`)" |
| 9 | `judge()` passes unknown tool names (l.29) | TRUE | `controller.mjs:982-984` `classifyTool(tool)`; `kind === null` → `{ allow: true, reason: "not a mutation" }` |
| 10 | Codex `apply_patch`, Muse edit tools (l.29) | UNVERIFIED | host tool names; not in any tree here |
| 11 | Review stale when `verification.diffHash` differs from the current tree (l.34) | FALSE (field path) | the fingerprint is `state.diffHash` at the state root: `controller.mjs:445` (`emptyState`), `:1121-1132` `const now = diffHash(root, ...); const changed = now !== state.diffHash`. There is no `verification` object. `cb status --json` reports it beside `treeNow` (research). Write `diffHash` vs `treeNow` |
| 12 | Acknowledge, Interrupt, End are human-only (l.34-35) | TRUE | `controller.mjs:1041` `HUMAN_ONLY = { end, init, ... }` (acknowledge/interrupt per research `:1041`) |
| 13 | "Tervin's arbiter" exists (US1, FR-001) | TRUE | `crates/tervin-app/src/state.rs:967-969` `arbiter: RwLock<Option<Arc<dyn PermissionArbiter>>>`; `rules-engine/src/policy.rs:587,661` |
| 14 | US1 applies to "a Thread" of any host; SC-001 "identical decisions on Claude, Codex and Muse Threads" | PREMISE GAP unnamed | `crates/agent-runtime/src/codex/runtime.rs:10-18` "There is no approval channel ... So Tervin cannot gate Codex"; `:221 native_permission_bridge: Unsupported`. No Muse adapter exists (`agent-runtime/src/` = acp, claude, codex, local). `cb check` before an approval sheet has no sheet to precede on Codex today; SC-001 depends on specs 002/003/009 and should say so |
| 15 | PreToolUse hook matcher covers `mcp__.*` | TRUE | `hooks/hooks.json:5` `Edit|Write|MultiEdit|NotebookEdit|Bash|mcp__.*` |
| 16 | README: "a discipline rather than a security boundary" (research) | TRUE | `README.md:296` |

---

## 023 Forge (`specs/023-forge/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Forge 0.1.0, Apache-2.0; Tervin MIT (l.4) | TRUE | `~/Projects/forge/pyproject.toml:3,7`; `LICENSE`; `tervin/Cargo.toml:21 license = "MIT"` |
| 2 | Needs Postgres, Redis, MinIO, Celery, Caddy (l.9) | TRUE | `README.md:124-129` (Postgres FSM, Redis + Celery, Docker Compose, Caddy, MinIO) |
| 3 | "its agent loop ... runs Claude and Codex as tool-less text oracles" (l.10) | STALE / FALSE for `origin/main` | the local-CLI provider is **not on main**: `git show origin/main:packages/agent-runtime/forge_agent/providers/local_cli/backends.py` → "exists on disk, but not in 'origin/main'"; `origin/main:providers/config.py:26-27` `ProviderName` = `anthropic`, `openai` only. The checkout is on `software-factory-programme`, 27 commits ahead, with no matching remote branch (`git branch -r | grep -i "software\|factory"` empty). Forge 0.1.0 as published has no Claude/Codex CLI path; the oracle description is of unpushed work. Say "on the owner's unpushed `software-factory-programme` branch" |
| 4 | The v3 source spec's Forge API sketch does not match Forge's real routes (l.11) | TRUE (sketch side); UNVERIFIED (Forge side) | `docs/superpowers/specs/2026-09-01-tervin-v3-source-spec.md` §9 "API Contract Sketch" (~l.178-191): `POST /api/runs`, `GET /api/runs/:id/events (SSE)`, `/approve | /deny`, `GET /api/board`. Research says Forge has `/agent/runs`, `/approvals/{id}/decision`, no SSE run stream; I did not re-read Forge's routers |
| 5 | `traceability.py`, 89 lines (table row 1) | TRUE | `wc -l packages/spec-engine/forge_spec/traceability.py` = 89, same on `origin/main` |
| 6 | Requirements R*, criteria A* with `req_refs` (row 2) | TRUE | `forge_spec/criteria.py:4-7`, `dashboard.py:91,159,269` |
| 7 | Deterministic supervisor, five patterns, never-widened role tools, all-or-nothing merge (row 3) | TRUE | `forge_contracts/coordinator.py:56-63` (five patterns); `forge_coordinator/selector.py:25,83-92` "ROLE_TOOLS[role] ∩ task ∩ skill (no widening)"; `merger.py:1-7` |
| 8 | Sandbox Dockerfiles, squid egress, hardening, strengthen-only tiers (row 4) | TRUE | `deploy/sandbox/{base,go,node,python}.Dockerfile`, `squid.conf`; `forge_agent/sandbox/selection.py:1-7` |
| 9 | RRF k=60 (row 5) | TRUE | `forge_knowledge/fusion.py:8,12,27-34` |
| 10 | MCP gateway: read-only default, namespaces, RFC 8707, approval for writes (row 6) | TRUE | `forge_mcp/security.py:6-8,166-173`; `approval.py:1-8` |
| 11 | `agent-runtime/src/mcp.rs` exists in Tervin (row 6) | TRUE | ACP-only (`mcp.rs:3-7`) |
| 12 | DSSE/in-toto attestations (row 7) | TRUE | `forge_contracts/attestation.py:1` "the DSSE envelope + in-toto Statement contract" |
| 13 | Replay cassettes (JSON) (row 8) | TRUE | `forge_agent/replay/cassette.py` exists (format per research) |
| 14 | "Unpriced, never free" for local runs (row 9) | STALE / paraphrase | Forge's words are "Cost is `unpriced`, never zero" in `docs/superpowers/plans/2026-09-19-local-cli-provider.md:20` — on the unpushed branch (see #3). `forge_obs/cost/meter.py:79 record_unpriced_model` and `pricing.py:33 forge_unpriced_model_total` exist on main for models without a price, but "local runs are unpriced" is the branch's |
| 15 | Red-team cross-vendor step (FR-002) | TRUE | `forge_coordinator/red_team.py:73-77` `HomogeneousAdversaryError` |
| 16 | Tervin `spec_validate`, Specs traceability panel (US1) | TRUE | `TODO.md:188` (`spec_validate` IPC), `:192` "Traceability is what a criterion's `(test: name)` parenthetical carries and no further" |
| 17 | `.tervin/specs` frontmatter needs extension (row 2) | TRUE | `crates/block-engine/src/spec_file.rs:97-104` `Frontmatter { id, title, repos, execution_mode, skill_profile }` — no requirement or criterion ids |
| 18 | US2 "A sealed Run exports as a DSSE envelope" | PREMISE GAP | no ledger export route exists: `TODO.md:195` ruling AM "No route exports the ledger as a whole; one trace can be copied as Markdown in Runs"; `crates/block-engine/src/run.rs:36-41` "Nothing in Tervin may describe an export from here as signed until that changes" (no key, deliberately unsigned app). A DSSE envelope is a signed statement; the spec must say whose key signs it or draw it as an unsigned in-toto statement |
| 19 | Tervin copied `TaskStatus` from Forge | TRUE | `crates/tervin-work/src/status.rs` eight arms; `TODO.md:184` |

---

## 024 Utopia (`specs/024-utopia/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Fork of deeplethe/utopia, ahead 0 / behind 71 on main (l.4-5) | TRUE | `gh api repos/deeplethe/utopia/compare/deeplethe:main...QuintinBotes:main` → `{"ahead_by":0,"behind_by":71}` |
| 2 | A local instance runs `ghcr.io/deeplethe/utopia:0.1.0-rc9` (l.5) | TRUE | `docker ps` → `utopia-app-1 ghcr.io/deeplethe/utopia:0.1.0-rc9`, `utopia-db-1 pgvector/pgvector:pg16` |
| 3 | Owner's `utopia-local/utopia.py` stdio MCP wrapper (l.6) | TRUE | `~/Projects/utopia-local/utopia.py:5` "utopia.py mcp — the same search as a stdio MCP server"; tools `search_all_projects` (`:183`), `project_tool` (`:190`); not a git repo |
| 4 | `POST /api/v1/kbs/{kb_id}/mcp`, Bearer PAT (l.11) | TRUE | `~/Projects/utopia/crates/utopia-server/src/api/mod.rs:232` `.route("/kbs/{id}/mcp", post(mcp::handle))`; `mcp.rs:3`; `utopia.py:102` |
| 5 | Tools `search_chunks, get_document, find_entities, entity_facts, neighbors, timeline, paths_between, changes, search_docs, remember` (l.11-13) | INCOMPLETE (two tools missing) | `git show v0.1.0-rc9:crates/utopia-server/src/api/mcp.rs:43-55` `EXPOSED: [&str; 11]` also holds **`list_rules`** and **`rule_matches`** (`:48-49`); `WRITABLE = ["remember"]` (`:63`). The rc9 tag — the running image — exposes them; the research's guess that they were `dev`-only was wrong. Local clone is `v0.1.0-rc9-3-gcda3747` |
| 6 | Export `?format=turtle\|jsonld` (l.13) | TRUE | `api/export_routes.rs:31,47` |
| 7 | Claude `--transport http` (l.18) | TRUE | `claude mcp add --help` → `-t, --transport <transport> Transport type (stdio, sse, http)` |
| 8 | "ACP via Tervin's `mcp.json`" (l.18) | INCOMPLETE | `crates/agent-runtime/src/mcp.rs:31` "Stdio transport only, which is what ACP defines". The HTTP endpoint cannot be listed there; only the stdio wrapper (`utopia.py mcp`) can. Say so |
| 9 | Tervin does not write the user's Claude or Codex config (l.19) | TRUE | `mcp.rs:3-7` "Why this exists only for ACP" |
| 10 | Tool result renders with `document_id`, filename and seq (l.23) | TRUE | `web/src/docs/mcp.md:116` chunks carry `chunk_id, document_id, seq (zero-based), filename, text, truncated` |
| 11 | `remember` is "recorded, awaiting confirmation", never "added" (l.29) | TRUE | `web/src/docs/mcp.md:3,156` "The facts extracted from it do not enter the graph. They queue in Review as proposals" |
| 12 | Utopia returns no scores; `utopia.py` prints its own bge-m3 cosines (l.30-31) | TRUE | `utopia.py:140-149` "Utopia ranks within one base but returns no scores ... bge-m3 ... cosine" |
| 13 | `docsync` LaunchAgent (l.32) | TRUE | `~/Library/LaunchAgents/local.utopia.docsync.plist` (and `local.utopia.llm-proxy.plist`) |
| 14 | "Settings → Knowledge" (l.17) | NEW, not named as new | Settings sections today: about, agents, appearance, controls, keyboard, ledger, macos, roles, rules, terminal, advanced (`ui/src/surfaces/settings/`, `useSettings.ts:149`). The `mcp.json` path is drawn under **Settings → Agents** (`agents.tsx:158-161`). Either add a Knowledge section (spec 014's) or put the row beside the existing one |
| 15 | Spec authoring surface exists (US3) | TRUE | Specs surface editor (`TODO.md:192`) |
| 16 | **Can it be built locally?** (owner's question; spec silent) | TRUE, documented upstream | `~/Projects/utopia/README.md:88` "local development also needs Rust 1.85+, Node 20+, pnpm"; `:107` `docker compose -f docker-compose.yml -f docker-compose.build.yml --profile app up -d --build`; `:114-117` `docker compose up -d db` then `cargo run -p utopia-server`, web via `pnpm dev`. `docker-compose.build.yml` and an untracked `docker-compose.override.yml` are in the clone; no `rust-toolchain` file, no `rust-version` in `Cargo.toml`. The clone is 71 commits behind upstream, so a local build is of rc9+3, not current `main`. Not run here |

---

## 025 Stint (`specs/025-stint/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | v0.1.0, hackathon build (l.4) | TRUE | `gh api repos/QuintinBotes/stint/releases` → `v0.1.0`; shallow clone 9a72d30 2026-11-03; `README.md:11` Meta hackathon |
| 2 | Bun/Hono daemon on 127.0.0.1 (l.9) | TRUE | `package.json` `packageManager bun@1.4.4`, engines `bun >=1.3.14`; `packages/daemon/package.json:24 hono 4.13.14`; `packages/daemon/src/app.ts:213` host allowlist `127.0.0.1, localhost, [::1]` |
| 3 | ~100 routes (l.9) | APPROX (84 counted) | `grep -ohE "\.(get\|post\|put\|patch\|delete)\(['\"]/api" packages/daemon/src/routes/*.ts app.ts \| wc -l` = 84 across 20 route files. Not material |
| 4 | GETs tokenless, mutations need the token in `.stint/cache/daemon.json` (l.9-10) | TRUE | `app.ts:223` "this call changes state and needs the daemon token ... Bearer <token from .stint/cache/daemon.json>" |
| 5 | SSE at `/api/stream` (l.10) | TRUE | `app.ts:372` |
| 6 | `stint mcp`, 15 tools (l.10) | TRUE | `docs/mcp.md` names 15 distinct `stint_*` tools |
| 7 | Hash-chained per-task events (l.10) | TRUE | `packages/core/src/schemas/event.ts:131-132` `prev`, `hash` (HEX64), `:145` |
| 8 | `stint.handoff/1` packets under 600 estimated tokens (l.11) | TRUE | `docs/packet.md:1,28` (characters / 3.6) |
| 9 | Drives Muse by default via `muse exec` (l.11) | TRUE | `packages/daemon/src/autopilot.ts:18` `AUTOPILOT_DEFAULTS.implementers = ['muse-code','stint-agent']`; `packages/adapters/muse-code/src/index.ts:114` "Runs one `muse exec --json`" |
| 10 | Tervin has no `verifying` (l.22) | TRUE | `crates/tervin-work/src/status.rs:34-53` Backlog, Ready, ReadyForAgent, InProgress, InReview, Blocked, Done, Cancelled |
| 11 | Stint has no `blocked` (l.22) | TRUE | `packages/core/src/schemas/task.ts:7-19` ten statuses, no `blocked` |
| 12 | `stint run`/autopilot may call hosted APIs (l.30) | TRUE | `docs/adapters.md:49` Meta Model API, Fireworks, Baseten, Modal, then Ollama |
| 13 | `stint mcp install` edits the user's Claude and Codex config (l.31) | TRUE | `README.md:183,193` |
| 14 | Stint's "green" is Stint's observation (l.32) | UNVERIFIED by me | research cites `runBy: "daemon"` |
| 15 | Context Bundle exists for US2 | TRUE | `crates/agent-runtime/src/handoff.rs:1,200` `pub struct ContextBundle` |
| 16 | Board surface exists for US1 | TRUE | `ui/src/surfaces/board/` |
| 17 | Read through a shallow clone and `gh api` only (l.5) | TRUE | scratchpad `stint-ro/` |

---

## 026 Stack (`specs/026-stack/spec.md`)

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | `stack` 0.2.0, private (l.4) | TRUE | `~/Projects/claude-stack/plugins/stack/.claude-plugin/plugin.json:2-3`; `gh api repos/QuintinBotes/claude-stack --jq .private` → `true` |
| 2 | Marketplace `quintinbotes`: review-voice, circuit-breaker, orbit, swarm, unknot, publish-guard (l.4-5) | TRUE | `~/Projects/claude-plugins/.claude-plugin/marketplace.json:3,11,25,38,53,66,80` |
| 3 | `/stack:review` chains Graphify, Ponytail, thermo-nuclear, review-voice, Orbit, Unknot (l.10) | TRUE | `plugins/stack/skills/review/SKILL.md:3,8-11` |
| 4 | `bin/stack-setup` installs marketplaces and tools; has a dry-run (l.10, US4) | TRUE | `plugins/stack/bin/stack-setup:6,34` `--dry-run` |
| 5 | SessionStart hook injects a reminder and starts `graphify update` detached (l.11) | TRUE | `hooks/hooks.json` SessionStart → `bin/stack-session`; `stack-session:97-98` `nice -n 10 graphify update` with `detached: true, stdio: "ignore"` |
| 6 | It writes `.git/info/exclude` and `graphify-out/` (l.13) | TRUE | `stack-session:13` `OUT = "graphify-out"`, `:53-56` `git ... --git-path info/exclude` |
| 7 | RTK's PreToolUse hook rewrites commands via `updatedInput` (l.14-15) | TRUE (observed this session) | `~/.claude/settings.json:10` `"command": "rtk hook claude"` (rtk 0.51.0). In this session the hook rewrote `cat` → `rtk read`, `grep` → `rtk grep`, `git branch/log/status` → `rtk git ...`, `ls` → `rtk ls`, `wc` → `rtk wc`, and the auto-mode classifier refused each call because the input it reviewed was not the input that would run. Research observed `{"permissionDecisionReason":"RTK auto-rewrite","updatedInput":{"command":"rtk git status"}}` |
| 8 | publish-guard `scan --stdin --json` (l.16) | TRUE | `plugins/publish-guard/lib/cli.mjs:11,24,110` |
| 9 | `graphify-out/.stack-graph-head` vs `HEAD` (FR-001) | TRUE | `stack-session:14` `STAMP = ".stack-graph-head"`; `SKILL.md:30` |
| 10 | Each host's `plugin list --json` (US4) | TRUE | `claude plugin list --json`, `codex plugin list --json`, `muse plugins list [--available] [--json]` (from `--help`) |
| 11 | [NEEDS CLARIFICATION] whether Claude Code orders hook rewrites before Tervin's hook sees the input (US1) | PARTLY ANSWERED by docs | `https://code.claude.com/docs/en/hooks`: "When an event fires, its matching hooks run in parallel"; decision precedence "deny > defer > ask > allow"; `updatedInput` "Replaces the entire input object ... Claude Code evaluates permission rules ... against the input your hook returns ... For `defer`, ignored". Nothing documented about several hooks returning `updatedInput` or one hook seeing another's. Consequence for the spec: Tervin's hook (deny/defer only, `agent-runtime/src/claude/hooks.rs:114-120`) runs **beside** RTK's and sees the original command; a Tervin `defer` plus an RTK `updatedInput` runs RTK's command. The remaining measurement is the multi-`updatedInput` rule, not the ordering |
| 12 | US2: `git push`, `gh pr create` pass publish-guard inside the Rules engine | PREMISE GAP unnamed | `crates/rules-engine/src/classify.rs:62,607` classify `git push`; `:834` `"gh" => seg.args.iter().any(\|a\| a == "release")` — `gh pr create` is **not** a publishing finding today. The spec must add that classification (rules-engine policy: plan + adversarial review per CLAUDE.md) |
| 13 | US2: agent GitHub MCP writes reach Tervin's gate | TRUE for Claude Threads | `hooks.rs:162` matcher `"*"`; publish-guard's own matcher `^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]` (research). Not for Codex (`codex/runtime.rs:10-18`, no gate) |
| 14 | US4 "Settings → Tools" | NEW, not named as new | no such section (`useSettings.ts` sections list) |
| 15 | FR-002: background jobs a hook starts are "shown as observed" | MECHANISM MISSING | the job is `detached` with `stdio: "ignore"` (`stack-session:98`) and reparents away when the hook exits; Tervin's only process walk is `crates/tervin-app/src/system_load.rs` from this process down (`TODO.md:324`), which cannot see it. Observable evidence that exists: `graphify-out/.stack-build.lock` and `.stack-build.log` (`stack-session:13-15`, research). Name that as the observation |
| 16 | SC-001 "for every Tervin-launched Thread" | OUT OF REACH on Codex | no Ledger command gate on Codex Threads (`codex/runtime.rs:10-18`) |
| 17 | Research note: Ponytail injects its mode into every session and subagent | TRUE (observed) | this subagent's `SubagentStart` hook context opened with "PONYTAIL MODE ACTIVE — level: full" |

---

## `docs/superpowers/TODO.md` open items a spec in 018-026 should own but does not

| TODO line | Item | Should be owned by | Why |
|---|---|---|---|
| `TODO.md:381` | Run the pipeline on merged `main`, keep the dashboard served; **two Warden follow-ups**: the verdict card prints a whole stack trace where its first line and a disclosure would do; the results list draws all 6,748 rows where a page or a cap with a sentence would | **019** | 019's "Changes outside Tervin" lists pushing branches, `warden gate`, endpoint recording — not these two dashboard defects the owner's run found |
| `TODO.md:358-367` + `warden.config.ts:52-56` + `.warden/cuj/surfaces.yaml:19-28` | The click/fill-fail statements contradicted by `docs/TESTING.md:34` (8 of 8 steps walked) | **019** | stale comments in Tervin's own tree about Warden's engine |
| `TODO.md:341` | Pull requests through the GitHub App, with the network notice (phase 7, spec 013) | 013, cross-referenced by **026** | 026 US2's publish-guard scan has to sit on that path; 026 does not name 013 |
| `TODO.md:347` | RRF fusion in `file-index` (phase 8, spec 014) | 014 | 023 already routes RRF to 014 (consistent) |
| `TODO.md:385` | `docs/PERFORMANCE.md` gains a row for every measurement the spec names | all | none of 018-026 names a measurement; 019 (pipeline is 20 minutes, `warden.mjs:55`) and 026 (graph build in the background) have one each |
| `TODO.md:188-189` | Plumbing roles into launch, the graph, Agents rows, Runs rows and the trace export | 005 | 018 US3/US4 maps Orbit worker roles (research §5) but the spec does not say roles are unplumbed |

Nothing in `TODO.md` names orbit, unknot, circuit-breaker, forge, utopia, stint or the stack beyond
the 2026-11-03 paragraph (`:18-24`).

---

## What I could not verify

- Forge's real routes (`/agent/runs`, `/approvals/{id}/decision`): research only.
- Warden's flake tables and `report aggregate` body; review-voice `PRIVACY.md`; Stint `runBy: "daemon"`: research only.
- Codex's internal tool name `apply_patch` and Muse's edit tool names.
- How Claude Code combines two `updatedInput` answers (undocumented at `code.claude.com/docs/en/hooks`).
- `cb status --json` output shape (`treeNow`).
- Whether the running `utopia-app-1` container is byte-identical to the `v0.1.0-rc9` tag (tag pin only).
- Anything requiring a build, a test run, or a live model: none run.
