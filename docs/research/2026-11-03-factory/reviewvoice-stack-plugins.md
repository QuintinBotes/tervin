## Summary

- **Format.** All three repos ship only the Claude Code plugin format (`.claude-plugin/plugin.json` and `marketplace.json`). None of them ships `.codex-plugin/`, `.muse-plugin/`, `AGENTS.md` or `.agents/`, and none of them mentions Codex or Muse, apart from review-voice's optional Codex verifier.
- **Codex already loads them through its Claude-compatible marketplaces.** `~/.codex/config.toml`:
  - Lines 93-115 add three marketplaces: `quintinbotes` (git), `my-stack` (local path `~/Projects/claude-stack`) and `review-voice` (git).
  - Lines 255-274 enable `publish-guard`, `stack`, `orbit` and `review-voice`.
  - Lines 404-428 mark these hooks trusted: publish-guard `pre_tool_use` (two entries), stack `session_start`, orbit `pre_tool_use` and `session_start`.
- **Muse has none of them installed.** `muse plugins list` shows only `stint`. I ran `muse plugins validate`, which is documented as not installing or running anything:
  - stack: valid, compatibility **full**.
  - review-voice: valid, compatibility **partial**.
  - publish-guard: **invalid**.
- **Versions drift.**
  - The local review-voice checkout is 55 commits behind `origin/main`: a675707 at 1.14.0 (2026-10-11) against 919d0fd at 1.21.1 (2026-11-03).
  - All three Claude config dirs (`~/.claude`, `~/.claude-<second-profile>`, `~/.claude-<third-profile>`) have review-voice 1.14.0. Codex has 1.21.0 cached.

---

## 1. review-voice (`~/Projects/review-voice`)

**1. What it is.** A code reviewer plugin that learns from the owner's own review history and stays quiet unless it has evidence.
- **Stack:** Node 22 and TypeScript, bundled into one file, `plugins/review-voice/dist/review-voice.mjs`, with no runtime dependencies. Data lives in SQLite through `node:sqlite` (`src/store/db.ts`).
- **Layout:** `plugins/review-voice/{commands,agents,skills,schemas,policies,templates,evals,src,dist}`, plus `docs/adr/` (31 ADRs on origin) and `test/`.
- **Tests:** 154 test files locally, 187 on origin.
- **CI** (`.github/workflows/ci.yml`):
  - typecheck, tests, a check that the committed bundle matches the source, an identity guard, and SHA-pinned actions;
  - `claude plugin validate --strict`;
  - a secret scan and a Conventional Commits check;
  - separate codeql, scorecard, eval, release and publish-guard workflows.
- **Releases:** tags go up to `review-voice--v1.21.1`. Remote branches `feat/action`, `feat/agent-runner`, `feat/queue` and `feat/watch` exist.

**2. Capabilities**
- **Slash commands** (10, in `plugins/review-voice/commands/*.md`): review, init, feedback, calibrate, policy, explain, draft-review, status, sync, purge.
- **Skill:** `skills/review-voice-policy/SKILL.md`.
- **Subagents** (`agents/`):
  - locally: diff-analyst, evidence-verifier, tie-breaker, concise-editor, precedent-ranker, static-evidence-interpreter;
  - on origin: challenger, intent-extractor and structure-analyst are added, and precedent-ranker and static-evidence-interpreter are gone.
- **Hooks:** none. **MCP servers:** none.
- **CLI:** `node dist/review-voice.mjs <cmd>`. Every command's flags and exit codes are in `src/help.ts`.
  - Locally: diff, symbols, anchors, thread, follow-ups, check-candidates/verification/simplification, context, conventions, evidence, verify, reconcile, redact, sync, discover, consent-plan, purge, retrieve, score, calibrate, policy, evaluate, draft, post-check, verdict, post, record, carry, reanchor, carry-candidates, feedback, status, explain, validate-output, doctor.
  - Origin adds: `review` (one PR end to end), `agent`, `queue`, `watch`, `outcomes`, `plan`, `lanes`, `challenge`, `check-intent`, `decline`.
- **Schemas** (`schemas/`): candidate, challenge, feedback, finding-category, intent, policy, review-event, review-output, verification.
- **Config:** `.review-voice/config.yaml`, with sections identity, repositories, review, ci, verdict, static_evidence, verification, queue, watch and writes (`templates/config.example.yaml`). Also `.review-voice/policy.yaml` and `policies/baseline-global.yaml`.
- **Data store:** `~/Library/Application Support/review-voice/`, or `$REVIEW_VOICE_DATA_DIR` (`src/store/paths.ts`).
  - Holds `review-voice.db`, `embeddings/`, `policies/`, `audit/events.jsonl` and `exports/`.
  - Origin adds `runs/<owner>-<repo>-<n>-<sha8>/`, `clones/`, `watch.lock` and `watch-config.yaml`.
- **Environment variables:** `REVIEW_VOICE_{DATA_DIR,CONFIG,CLAUDE_BIN,FAKE_AGENTS,AGENT_RUNNER,NO_COMMANDS}`.
- **Other:** evals (confinement, restraint, injection), and on origin a GitHub Action at `action.yml` (ADR-0031).

**3. Host support**
- **Claude Code:** native. Commands call `${CLAUDE_PLUGIN_ROOT}` and use `Task` subagents. On origin, `review`, `watch` and `agent` start `claude -p --restricted --safe-mode --strict-mcp-config --tools Read,Grep,Glob --json-schema … --output-format json` (ADR-0021, `src/agents/claude-cli.ts`). So Claude Code is a hard runtime dependency of those commands.
- **Codex:**
  - Loads 1.21.0 from the git marketplace.
  - Codex generated `~/.codex/plugins/cache/review-voice/review-voice/1.21.0/.codex-plugin/migrated-command-skills/` for only **calibrate, init and status**. review, draft-review and the other five commands were not migrated, and I could not tell why.
  - Codex can also act as the optional second-pass verifier: `verification.command: codex exec -s read-only`. It reads one finding as JSON on stdin and prints a verdict as JSON (`docs/ARCHITECTURE.md`).
- **Muse:** the validator classifies all 10 commands and 6 agents as supported. The `allowed-tools` pre-approvals for 8 commands and the agent tool lists for diff-analyst, evidence-verifier and tie-breaker are unsupported, so those commands run under Muse's ordinary approval.
- **Host-neutral:** the CLI, the schemas, and convention discovery, which already reads `AGENTS.md` and `.agents/rules/*.md` (`src/conventions/discover.ts`).

**4. Integration contract**
- **One full review (origin only):** `review-voice review --pr <n> --repository o/r --mode auto --json`. It returns one `ReviewReport` (`src/review/driver.ts`):

  ```
  {exitCode, runId, head, runDir, scope, plan,
   findings[{findingId, severity, path, line, text}],
   held, verdict, posted, carried, reviewUrl,
   costUsd, seconds, stages[], notes[], error?}
  ```

  - Exit codes: 0 done, 2 refused, 3 head moved, 4 waiting on CI, 6 CI needs a rerun, 7 an agent failed twice, 8 thread changed.
  - Every stage writes its input and output as files under `runDir`.
  - `--pr` is required, so a review of a local, unpushed diff still needs the host-driven `/review-voice:review`.
- **Read-only building blocks:**
  - `diff --base|--staged --out <dir>` writes `diff.patch` and `files.json`;
  - `queue --json` returns `{entries, notReached, outsideAllowlist, truncated}`;
  - `verdict --pr --head`, `post-check`, `explain --json`, `evaluate --json`, `outcomes --json`, `status`, `doctor`, `conventions`.
- **Writes:**
  - `feedback <rv_NN> <action>` writes to the local store;
  - `post … --confirm --event <EVENT>` is the only GitHub write.

**5. Where it surfaces in Tervin**
- **Review/Changes surface** (`ui/src/surfaces/review/ReviewSurface.tsx`, `VerdictBar.tsx`, `useVerdict.ts`): findings pinned to diff lines with severity; held and unverified findings shown as such; the APPROVE/COMMENT/REQUEST_CHANGES event shown next to Tervin's own verdict.
- **Board gates** (`crates/tervin-work`): a recorded run as evidence for a review gate.
- **Runs and Ledger:** stage timings and cost.
- **Agents inbox:** the `queue` output, as pull requests awaiting the owner's review.
- **Process model:** run it as a Rules-gated block from `tervin-app`. It does not need a new adapter.

**6. Conflicts with Tervin's rules**
- **Data leaves without being attached.** A review sends the diff, redacted precedent text, and convention docs it collects itself (CLAUDE.md, AGENTS.md, CONTRIBUTING.md, `.agents/rules`, skill docs) to the model (`PRIVACY.md`). Tervin should show the `conventions` output and get consent before the first run.
- **Posting consent.**
  - What is built in: posting needs `writes.github_posting_enabled: true` (`src/publish/gate.ts`) plus a per-call `--confirm --event`. It also has a head guard, a CI guard, an idempotency key and an audit entry (ADR-0010).
  - The gap: **`watch --post` / `watch.post: true` and the Action's `post: true` post with no per-post human confirmation** (ADR-0027, ADR-0031).
  - What Tervin must do: never pass `--post` or `--confirm` without its own approval sheet for each post.
  - The comment in the template's `writes:` section still says the switch "does nothing yet". That is stale, because the code enforces it.
- **Agents outside Tervin's gate.** The `claude -p` processes are billed and run outside Tervin Rules. They are confined to Read, Grep and Glob, and the child environment drops `GITHUB_TOKEN`.
- **Hooks:** none, so the allow problem does not apply.

---

## 2. claude-stack (`~/Projects/claude-stack`, private)

**1. What it is.** A local marketplace called `my-stack` with one plugin, `stack` 0.2.0 (`plugins/stack/.claude-plugin/plugin.json`).
- **History:** two commits, both 2026-10-11.
- **Tests:** two `node:test` files, `test/setup.test.mjs` and `test/session.test.mjs`. There is no CI.

**2. Capabilities**
- **Skills:**
  - `/stack:setup` (`skills/setup/SKILL.md`);
  - `/stack:review` (`skills/review/SKILL.md`), with three modes: Review, Audit and Build. It chains Graphify, Ponytail, pstack's thermo-nuclear review, review-voice, Orbit and Unknot.
- **Hook:** `hooks/hooks.json` runs `${CLAUDE_PLUGIN_ROOT}/bin/stack-session` on SessionStart (10 s timeout).
  - It injects a workflow reminder as `additionalContext`.
  - It starts `nice graphify update` in the background as a detached process.
- **CLI:** `bin/stack-setup [--dry-run] [--no-tools] <config-dir>…`.
  - Adds 5 marketplaces plus itself, and installs review-voice, ponytail, pstack, graphify, orbit, unknot and stack.
  - Installs `rtk` (through brew) and `graphifyy` (through uv).
  - Runs `rtk init -g --hook-only --auto-patch`, which adds a Bash PreToolUse hook.
- **State files:** `graphify-out/graph.json`, `.stack-graph-head`, `.stack-build.lock` and `.stack-build.log`. It appends `/graphify-out/` to `.git/info/exclude`. Opt-outs are a `.stack-no-graphify` file or `STACK_GRAPHIFY=off`.
- **None:** MCP servers, subagents, output schemas.

**3. Host support**
- **Claude Code:** the only target. `stack-setup` drives `claude plugin …` with `CLAUDE_CONFIG_DIR`. The reminder names Claude slash commands and Sonnet subagents.
- **Codex:** loads the plugin from the local checkout, and its SessionStart hook is trusted. I did not verify whether Codex honours the hook's `hookSpecificOutput`.
- **Muse:** compatibility **full** (2 skills and 1 hook). Not installed.
- **Host-neutral part:** keeping the graph fresh.

**4. Integration contract**
- `stack-setup` prints plain-text lines (`ok:`, `FAILED:`, `skipped:`, `would run:`), not JSON. Exit codes: 0 ok, 1 a step failed, 2 bad option.
- `stack-session` reads hook JSON on stdin and prints `{hookSpecificOutput:{hookEventName:"SessionStart",additionalContext}}`.
- The graph counts as fresh when `graphify-out/.stack-graph-head` equals `git rev-parse HEAD`. Tervin can read this without running anything.

**5. Where it surfaces in Tervin**
- **Settings:** a per-host setup checklist in the style of `doctor`.
- **Instructions panel** (`commands.rs` `project_instructions`, `agent-runtime/src/instructions.rs`): show the reminder there rather than injecting it.
- **Board roles and gates:** the Review/Audit/Build chain.
- **Review surface:** Graphify graph status next to blast radius, which overlaps `rules-engine/src/blast.rs`.

**6. Conflicts with Tervin's rules**
- **Unattended actions.** The SessionStart hook spawns a detached background job and writes `.git/info/exclude` and `graphify-out/` in every Thread without asking, outside Rules and the Ledger.
- **RTK rewrites commands.** I observed `rtk hook claude` return `{"permissionDecisionReason":"RTK auto-rewrite","updatedInput":{"command":"rtk git status"}}` with exit 0.
  - It does not answer `allow`.
  - But the command that runs is not the one Tervin's gate assessed and the Ledger records. That breaks "nothing claimed unless observed".
  - The same rewrite made the auto-mode classifier refuse several of my own calls in this session.
- **Ponytail.** It is installed by the stack and injects its mode into every session and subagent. I saw it at this subagent's own start.

---

## 3. claude-plugins (`~/Projects/claude-plugins`)

**1. What it is.** The `quintinbotes` marketplace.
- **History:** last commit 420373c on 2026-10-16.
- **CI** (`.github/workflows/`):
  - `validate.yml` runs the in-repo tests, `scripts/validate-catalog.mjs` (fetches each entry's `plugin.json` and checks the name) and `claude plugin validate --strict`, on every change and weekly by cron;
  - `guard.yml`;
  - a reusable `publish-guard.yml`.
- **Doc drift:** the README says orbit is pinned to v0.1.0, but `marketplace.json` pins v0.3.1.

**2. Catalog** (`.claude-plugin/marketplace.json`)

| Plugin | What it does | Source |
|---|---|---|
| review-voice | Precedent-aware reviewer | `git-subdir` QuintinBotes/review-voice, `plugins/review-voice`, default branch |
| circuit-breaker | Investigation, mutation, refutation and verification states enforced by a hook | `github` QuintinBotes/circuit-breaker (0.2.0 installed) |
| orbit | Autonomous engineering loop | `git-subdir` QuintinBotes/orbit, `plugin`, `ref v0.3.1` |
| swarm | Spec → exclusive-ownership tasks → worktrees, merge gated on QA and review | `github` QuintinBotes/swarm (no local clone, not inspected) |
| unknot | Simplification in small approved slices | `github` QuintinBotes/unknot, `ref stable` (local clone has `.mcp.json`) |
| publish-guard | Private-term and email leak guard | `./plugins/publish-guard`, 0.1.2, 9 test files |

**publish-guard capabilities**
- **Hook:** PreToolUse on `Bash|Monitor` and on `^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]`, running `node ${CLAUDE_PLUGIN_ROOT}/bin/publish-guard hook claude` (timeout 120 s, internal budget `PUBLISH_GUARD_HOOK_BUDGET_MS`, default 90 s).
- **CLI:** `scan --text-file|--stdin|--git-staged|--git-range|--commit-msg-file`, `audit`, `install-git-hooks`, `init`, `ci`.
- **Config:** `~/.config/publish-guard/config.json` (or `$PUBLISH_GUARD_CONFIG`), `terms.txt`, and `git config publish-guard.protect`.
- **Other layers:** git hooks (pre-commit, commit-msg, pre-push) and the CI secret `PUBLISH_GUARD_TERMS`.

**3. Host support**
- **Claude Code:** the catalog is Claude format only.
- **Codex:** has publish-guard and orbit enabled. I did not verify whether Codex's shell tool name matches the `Bash|Monitor` matcher.
- **Muse:** publish-guard is **rejected**: "foreign hook handler field `args` is unsupported" (`hooks/hooks.json`). I did not validate the other catalog plugins against Muse.

**4. Integration contract**
- `publish-guard scan --stdin --json` returns `{findings:[…]}`.
- `audit --json` returns `{stats, findings}`.
- Exit codes: 0 clean, 1 findings, 2 config or usage error.
- Findings never contain the matched term; excerpts are blacked out.
- This scan is a host-neutral check Tervin could run before any publishing block.

**5. Where it surfaces in Tervin.** As a check inside Tervin Rules (`crates/rules-engine/src/{classify,policy}.rs`) for `git push` and `gh pr` blocks, whether a person types them in a pane or an agent tool call makes them. The redacted reason goes to the approval sheet and the Ledger. The catalog itself would be a per-host install status list in Settings, not a plugin API, since `docs/EXTENSIBILITY.md` refuses one.

**6. Conflicts with Tervin's rules.** It complies with the never-allow rule. It only ever returns `permissionDecision:"deny"`, a `systemMessage`, or nothing (`lib/claude.mjs`, `hookOutput`). It fails closed. It reads local files that commands reference and sends nothing anywhere.

---

## Tervin's untracked files

- **`AGENTS.md`** (538 lines): a copy of `CLAUDE.md` with "Claude" replaced by "Codex", taken before the phase-3 edits. The replacement broke its meaning:
  - "Keep these tasks with Codex";
  - "Codex may modify … unless Codex";
  - "Never answer `allow` through a Codex hook".

  Tervin's own `instructions.rs` (lines 27-36) says Claude Code also discovers `AGENTS.md`. If that holds, Claude now reads these inverted delegation rules alongside `CLAUDE.md`.
- **`.agents/skills/debug-tauri/SKILL.md`**: byte-identical to `.claude/skills/debug-tauri/SKILL.md`.
- **`.codex/config.toml`**: one MCP server, `houtini-lm` (`npx -y @houtini/lm`), pointing at `http://127.0.0.1:1234` with model `qwen/qwen3.8-27b`. It mirrors the "Local-model delegation" section of `CLAUDE.md`.
- **Origin:** all three have mtime 2026-09-15 18:48:54. `~/.codex/claude-cowork-import-history.json` records a Claude-to-Codex CONFIG/PLUGINS import at 18:49:08 the same day. My inference, not verified: Codex's Claude import wrote them. None of the three repos writes these paths.

## What I could not verify

- Why Codex migrated only 3 of review-voice's 10 commands into skills.
- Whether Codex runs Claude `commands/` and `agents/` at all, sets `CLAUDE_PLUGIN_ROOT`, or matches `Bash` in hooks.
- Whether Muse speaks ACP. Its help lists `muse serve` (its own MSP protocol over stdio), `muse exec` and `muse schema`. Tervin has no Muse adapter: `agent-runtime` has only acp, claude, codex and local.
- Swarm's contents, and the other catalog plugins' compatibility with Muse.
- Anything in `~/.claude.json`: reading it was denied, so I skipped it.
- I ran no review-voice or stack code. The only commands I ran were `muse plugins validate`, `muse plugins list` and one `rtk hook claude` test payload.

The biggest risks: `watch --post` posts to GitHub with no per-post confirmation, and the RTK rewrite means the command Tervin's gate checked is not the command that runs.
