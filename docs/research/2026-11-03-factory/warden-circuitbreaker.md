## Overview
I covered both repos fully, read-only. I did not run any test suite: running them would create temporary git repos and stores, which this task forbids.

---

## A. Warden (`~/Projects/warden`)

**1. What it is**
- An AI QA platform: reads a diff, picks tests, merges CTRF results, decides PASS/WARN/BLOCK, can post to GitHub, and has a requirements-traceability dashboard.
- Stack: TypeScript, pnpm and turbo monorepo, Node 20 or later, vitest, Zod, better-sqlite3, commander, and a Next 16 dashboard.
- Version 0.4.1 (tags v0.2.0 to v0.4.1). There are 246 `*.test.ts` files under `packages/`. CI is `.github/workflows/ci.yml` (build, typecheck, test, lint, and a check that the Action bundle is fresh), plus CodeQL and two self-test workflows. CI on `origin/main` was green on 2026-10-05.
- **Branches.**
  - The main checkout is on `tervin-reality`, 14 commits ahead of `main`.
  - `webdriver-engine` is 1 commit ahead (fabee60).
  - The worktree branches `tervin-WA..WD` exist.
  - None of these are pushed: only `main` exists on the remote. Local `main` is 1 commit behind origin (publish-guard).
  - So `convert`, `ingest`, the WebDriver engine, the CUJ walk and the real-store dashboard exist only locally.
  - `packages/*/dist` was built at Sep 7 01:30, which is before 9d811ae (01:28 author time, close enough that I can't be sure dist includes it).
- The working tree is dirty: `apps/dashboard/app/generated/data.json` (+68k lines). That was written by Tervin's snapshot step.

**2. Capabilities**
- **CLI** (`packages/cli/src/program.ts`):
  - `analyze --base --head [--output]` prints `test_tags`, `risk_score`, `run_full_suite` and `configured` as key=value lines.
  - `run` runs Playwright only, with `--grep`, `--db` and `--impact-index`. Exit 1 on BLOCK.
  - `agent --strategy exploratory|generative|healer --output [--url --cuj --provider --model --artifacts-dir --stub-provider]`.
  - `report aggregate --reports --pr` requires `--pr` and `GITHUB_TOKEN` (or a non-GitHub VCS provider). Add `--json` to get a GateReport.
  - `convert --from vitest-json|cargo-log|wdio-json <in> --out [--repo-root --tool --tag]`.
  - `ingest --db --reports... [--requirements --trigger-type --trigger-ref --environment --plan --started]`.
  - `plan`, `init`, and `visual approve <module>`. The last one is not in `docs/cli.md`.
- **What the CLI can't actually do** (my reading of `run-agent.ts:150-260`):
  - `healer` always throws, because there is no flag for a failure context.
  - `generative` gets no diff.
  - The `claude-chrome` engine needs an injected MCP client the CLI never supplies (`runner/src/create-engine.ts`).
- **Engines:** Playwright, WebDriver, Claude-Chrome (library only) and Stagehand (library only).
- **Model providers:** anthropic, openai, gemini, ollama (`packages/agent/src/create-provider.ts`).
- **Schemas:**
  - `CTRFReportSchema` and `ctrfTestIdentity` (`core/src/ctrf.ts`). Test identity is `filePath::name`, `suite::name`, or the bare name.
  - `AgentOutput` (findings, screenshots, `stepsRun`, provider) in `core/src/agent.ts`.
  - `GateReport` (`core/src/gate-report.ts`).
  - `CujSchema` with click, fill or screenshot actions (`core/src/cuj.ts`).
  - `evaluateGate(results, policy)` (`core/src/gate-policy.ts`).
- **Store:** SQLite with no schema version. Tables are executions, results, requirements, test_plans, flake_classifications and flake_quarantine_events, with rows stored as JSON blobs (`test-management/src/sqlite-store.ts`).
- **Dashboard:** `apps/dashboard/scripts/snapshot.mjs`, driven by `WARDEN_STORE`, `WARDEN_AGENT_REPORTS`, `WARDEN_SNAPSHOT_OUT` and `WARDEN_SNAPSHOT_PUBLIC`. Without `WARDEN_STORE` it shows the demo data with `demo: true`.
- **Library-only packages** (not reachable from the CLI): coverage-sync, enterprise, fixtures, grid, integrations, learning-studio, notifications, observability, plugin-registry, proactive-healer, recorder, traffic, results-service (an HTTP share-link server, off unless `WARDEN_RESULTS_ENABLED=true`), github-app, and the GitHub Action.
- **Claude Code plugin, skills, hooks or MCP server: none.**

**3. Host support**
- It is a host-neutral Node CLI, built from source; it is not on npm.
- "Claude" appears only as the default API provider and the unwired Chrome engine.
- Codex: none. The OpenAI provider calls the API; it is not the Codex CLI.
- Muse: none.
- Any host can shell out to it.

**4. Integration contract for Tervin**
- **Today:** `node scripts/warden.mjs [--suite …] [--dry-run]`. Exit codes: 0 all steps passed, 1 a step failed, 2 bad arguments or environment.
- **Building blocks:** `convert` → a CTRF file. `ingest` prints these lines: `ingested N result(s) from M report(s) as EXEC-xxxx`, `linked N requirement(s)`, `unlinked: <REQ> <key>`, `wrote <db>`.
- `analyze` prints key=value lines.
- `agent` writes AgentOutput JSON, and stdout says `wrote agent report to … (provider: X)`.
- **Gate:**
  - There is no local, no-PR gate command. Tervin should call `evaluateGate` from `@warden/core` over the CTRF, or drive `report aggregate --json` against a VCS stub.
  - Do not take the gate from the snapshot. `snapshot.mjs:587-609` computes its own verdict and ignores `gates.*` thresholds, so it can disagree with Warden's real gate.

**5. Where it surfaces in Tervin**
- **Runs:** each of the seven pipeline steps as a row, with the exact command line, exit code and last line. `--dry-run` serves as the preview.
- **Review:** for each Thread's worktree, `analyze` gives risk score, tags and full-suite flag; the gate decision and failures use the GateReport shape.
- **Board gates:** a Warden gate card with PASS/WARN/BLOCK and reason. Any `unlinked:` line is a failed gate. CUJ health reads "not measured" until two runs exist.
- **Insights:** coverage per requirement (PASSED/PARTIAL/NOT_TESTED), the flake board, and agent findings with their step screenshots.
- **Settings:** the CLI path or `$WARDEN_CLI`, store path, requirements path, provider and model, and the endpoint shown up front.
- **Ledger:** execution id, trigger sha, which reports fed it, provider and endpoint.

**6. Conflicts with Tervin's rules**
- **Data leaving the machine:**
  - `agent` sends the window's page text and screenshots to the model provider. That can include terminal output the user never attached.
  - `report aggregate` posts failures to GitHub.
  - Both need explicit per-run consent.
  - `AgentOutput.provider` is `"openai"` for both the OpenAI cloud and a local LM Studio server. The last run (`artifacts/warden/agent/exploratory.json`, provider openai, 8 steps, 1 finding, 9 screenshots) cannot say which endpoint it reached.
- **Claims not backed by observation:**
  - The snapshot's own gate (above).
  - Tervin's `warden.config.ts` comment still says click and fill fail. That is stale: e878015 switched to XPath, and TESTING.md records 8 of 8 steps walked.
  - The store is from Sep 7. A Sep 12 run's `cargo.log` ends mid-compile.
- **Writes into another repo:** the snapshot writes Warden's committed `data.json` and `public/media`. Setting `WARDEN_SNAPSHOT_OUT` and `WARDEN_SNAPSHOT_PUBLIC` would keep it out.
- **Hooks:** not applicable, Warden has none.

---

## B. circuit-breaker (`~/Projects/circuit-breaker`)

**1. What it is**
- A Claude Code plugin that puts a debugging session through a state machine, enforced by hooks.
- Stack: plain Node ESM, no dependencies.
- Layout:
  - `lib/controller.mjs` (1,939 lines) holds all the logic.
  - `bin/cb`, `hooks/*.mjs`, `skills/`, `agents/skeptic.md`, `evals/`, `test/`.
- Version 0.2.0 in package.json, no git tags, 21 commits (2026-09-13 to 2026-10-05), in sync with origin.
- **Tests:** `npm test` runs `test/controller.test.mjs` plus `test/end-to-end.sh`. The README says 75 tests; I count about 139 `test(` calls. I didn't run them.
- **CI:** publish-guard only. No test job.
- **Evals:** scored once. Mean delta was **-0.147**: the plugin arm did worse on 3 cases and better on none. The agent opened a session in only 2 of 6 plugin runs (`evals/README.md`).
- It is not installed in this Claude Code profile (`claude plugin list` shows codex and muse, not this one).

**2. Capabilities**
- **States** (`controller.mjs:26`): INACTIVE, OBSERVE, HYPOTHESIZE, EXPERIMENT, PATCH, VERIFY, SUSPENDED, DONE.
- **Gates** (`:48`): reproduction and unit are critical; equivalence, integration, ui, performance, memory and review are not.
- **CLI:** `init`, `status [--json]`, `hypothesis add|list|confirm|reject|ground|verdict`, `experiment record`, `transition`, `reproduce`, `scratch`, `gate`.
  - `check --tool --command [--path]` exits 0 if permitted, 2 if forbidden.
  - `check-stop [--message]` exits 0 supported, 3 honestly unverified, 2 unsupported.
  - Human-only, and refused to the agent in every spelling (`:1041`): `acknowledge`, `interrupt`, `end` (and `init` once a session is open).
- **Hooks** (`hooks/hooks.json`):
  - PreToolUse on `Edit|Write|MultiEdit|NotebookEdit|Bash|mcp__.*`.
  - PostToolUse logs observations in EXPERIMENT and VERIFY.
  - UserPromptSubmit handles the protocol words SUSPEND, RESUME, VERIFY, STATUS, REFUTE Hn and REJECT Hn.
  - Stop returns `decision:"block"`, with a loop guard.
  - SessionStart injects context.
- **Skills:** investigate, refute, verify, systems-cost-model. **Agent:** skeptic.
- **State file:** `<repo>/.claude/circuit-breaker/state.json`, version 2. Closed sessions are renamed to `.closed`.
- MCP server: none. Network calls: none.

**3. Host support**
- **Claude-Code-specific:**
  - Hook event fields: `tool_name`, `tool_input.command`, `file_path`, `tool_response`, `last_assistant_message`, `stop_hook_active`.
  - Environment variables `CLAUDE_PROJECT_DIR` and `CLAUDE_PLUGIN_ROOT`.
  - Claude tool names, the skeptic subagent, and `claude plugin eval`.
- **Host-neutral:** `cb check`, `cb check-stop`, `cb status --json`, and the state file.
- Codex and Muse: nothing in the repo.
  - Codex 0.163 has hooks (it offers `--dangerously-bypass-hook-trust`).
  - Muse has plugin hooks (`muse plugins hook test`) and `muse serve`, where approval mode is chosen on the wire.
  - I did not check whether either accepts Claude-style hook JSON. Tervin's Codex adapter (`codex exec`) has no gate at all, and Tervin has no Muse adapter yet.

**4. Integration contract for Tervin**
- **Claude Threads:** install the plugin. Its PreToolUse hook and Tervin's (`agent-runtime/src/claude/hooks.rs`, loaded via `--settings`) both run, and either one can deny.
- **Other hosts:** Tervin's permission arbiter calls `cb check`. Exit 2 means deny, exit 0 means defer.
  - Any other exit should be a deny. A state-version mismatch throws and exits 1.
  - Tool names must be mapped to `Edit` or `Bash` first. `judge()` lets any unknown tool name through (`:982-984`), so a Codex `apply_patch` would pass untouched.
- **Reading state:** `cb status --json` (state plus `treeNow`).
- **End of a Thread:** `cb check-stop --message <final>`.

**5. Where it surfaces in Tervin**
- **Thread header:** a chip showing the current state.
- **Review:** hypotheses (what each blames, citation, verdict), classified experiments, and the eight-gate matrix. It is marked stale when `verification.diffHash` differs from `treeNow`.
- **Board gate:** "verified against current tree", from `check-stop` 0/3/2.
- **Ledger:** `state.log` entries and closed sessions.
- **Person-only buttons:** Acknowledge, Interrupt, End.
- **Settings:** enable per project, and the path to `cb`.

**Overlap with Tervin Rules, and how they compose.** They answer different questions.
- Rules: how risky an action is and where it points, plus approvals and audit, always on.
- circuit-breaker: whether the current phase of a debugging session permits that kind of action.
- Both lex shell commands, and they can disagree. cb treats `curl`, `npm` and `node` as diagnostics allowed in EXPERIMENT; Rules may still require approval for them.
- Composition: deny wins on both sides, and neither may allow.
  - cb decides whether the phase permits the action. Rules decide risk and approval. Tervin enforces both through its one arbiter, or Claude Code runs both hooks.
  - Check cb before asking for approval, so the user is never asked to approve something cb will then deny.
- Tervin owns the Ledger, and cb's log comes in as read-only evidence.

**6. Conflicts with Tervin's rules**
- **Deny/defer only:** compliant. PreToolUse returns `deny` or `{}`; it never returns allow (`hooks/pre-tool-use.mjs`).
- **Data leaving the machine:** none.
- **Claims not backed by observation:**
  - Gates and skeptic verdicts are written by the agent itself; the README admits this. Tervin should mark a gate observed only if a matching run appears in Tervin's own transcript or in the PostToolUse log.
- **Enforcement limits:**
  - `judge()` ignores the path argument, so in PATCH the agent can edit `state.json` itself. The README calls it "a discipline rather than a security boundary".
  - `state.json` shows up as an untracked file in the user's repo.
  - Tervin's buttons for acknowledge, interrupt and end must fire only on a real user click; if anything automated triggers them, the human-only guarantee is gone.

---

**What I could not verify:**
- Test results for either repo.
- Whether Codex or Muse hooks accept Claude's hook JSON.
- Whether the Sep 7 dist build includes 9d811ae.
- Which endpoint the last agent run actually reached.
- Whether Claude Code fires PreToolUse for subagent tool calls.

**Risks:**
- Tervin's pipeline depends on unpushed Warden branches.
- Warden's dashboard verdict can disagree with its real gate.
- cb's own evals scored worse with the plugin than without it.
