# Orbit and Unknot: how each could plug into Tervin

I ran neither tool and no tests. Everything below comes from reading code, docs and git. Neither repo has a Muse adapter on its main line.

## ORBIT (~/Projects/orbit)

**1. What it is**
- A Claude Code plugin plus the `orbit` CLI. It turns a goal into a frozen policy and a contract, then runs isolated workers: Claude implements and Codex reviews independently. Your own checks are the evidence. It repairs within fixed budgets, writes a report, and can optionally commit, push, open a draft PR and repair CI.
- Stack: TypeScript, Node ≥22.16, bundled into `plugin/dist/orbit.mjs`. Its only runtime dependency is `@anthropic-ai/sandbox-runtime` (srt). State is SQLite. MIT licence.
- Layout: `src/{adapters,cli,contract,controller,delivery,evidence,inquisition,isolation,knowledge,notify,observability,policy,recovery,review,routing,scheduling,storage,ui}`, `plugin/`, `schemas/`, `templates/config.yaml`.
- Tests: 649 files under `tests/{unit,integration,fault-injection,acceptance}`. `coverage/coverage-summary.json` shows 99.48% of lines.
- CI: `.github/workflows/{ci,codeql,publish-guard,release}.yml`.
- Version: origin/main is at 0.3.2 (e474971, 2026-11-03). The local checkout is on branch `fix/dotnet-env-denial-order` (7fce52f, 0.3.1 plus one commit), so it is behind main.
- Not proven: `docs/gaps.md` has one open blocker, G39: the live demo has only partly run. These have never run against real providers: CI repair, release mode, container isolation, the os-sandbox tier with a real exported key, the learning layer beyond curator calls, and the service on Linux.

**2. Capabilities**
- **CLI** (`src/cli/commands/*.ts`):
  - Runs: `doctor [--probe]`, `init`, `run --goal <t|-> [--mode supervised|autonomous|autonomous-delivery|release] [--detach|--foreground]`, `status`, `timeline [--follow --json --last --all]`, `logs`, `verify`, `repair`, `pause`, `resume`, `cancel`, `report [--interim|--learning]`.
  - Questions and policy: `questions [--pending]`, `decide <run> <q> <answer>`, `policy show`.
  - Housekeeping: `stats`, `gc`, `notify test`, `release resolve`, `models list|refresh`, `learn list|show|ingest|export|overlays|eval`, `service install|uninstall|status|run`.
  - Every command takes `--repo`, `--json` and `--help`.
- **Skills** (`plugin/skills/*/SKILL.md`): an agent may call `doctor`, `init`, `status` and `inquisition`. Only a person can start `run`, `resume`, `repair` and `verify` (`disable-model-invocation: true`).
- **Agents** (`plugin/agents/*.md`): planner, implementer, verifier, reviewer, inquisitor, curator, explorer. These are role prompts for Orbit's own headless workers (`src/adapters/prompt.ts` `readRolePrompt`), not subagents of the user's session.
- **Hooks** (`plugin/hooks/hooks.json`):
  - `SessionStart` runs `session-start.mjs`, which prints pending questions labelled as data.
  - `PreToolUse` runs `guard.mjs`, which does nothing unless `ORBIT_WORKER=1`.
- **MCP:** none.
- **Config:** `.orbit/config.yaml` (`schemas/config.schema.json`).
- **State:**
  - `.orbit/state.sqlite` and `.orbit/knowledge.sqlite`.
  - `.orbit/runs/<id>/`: frozen policy, contract, evidence, `final.md`/`final.json`, and `workers/<id>/`.
  - `~/.orbit/{logs/controller.jsonl,worktrees/,models/,toolchains/}`.
  - Git refs `refs/orbit/<run>/candidates/<n>` and branch `orbit/<run-id>`.
- **Schemas:** contract, config, lesson (`orbit.lesson/1`), and one output schema per role. The notification payload is `orbit.notification/1` (`src/notify/payload.ts`). `final.json` and the status JSON have no schema; their shape is defined only in code.
- **Run states:** listed in `src/core/run-states.ts`.

**3. Agent hosts**
- **Claude Code:** the only interactive host. Workers start as `claude -p --output-format stream-json --permission-mode dontAsk --setting-sources "" --strict-mcp-config --settings <worker>/settings.json` (`src/adapters/claude.ts:516-539`).
- **Codex:** reviewer only. The adapter refuses any task that is not read-only (`src/adapters/codex.ts:1-4`).
- **Others:** `providerKind()` in `src/adapters/index.ts` rejects anything that is not claude or codex.
- **Muse:** only on the unmerged branch `origin/feat/108-muse-reviewer` (4 commits, 2026-10-20). It adds `src/adapters/muse.ts`, ADR 0017 and `plugin/docs/interfaces/muse.md`, as a reviewer only, run as `muse exec --permission-profile :read-only --disable-shell --json --output-schema`. That interfaces doc holds facts probed against a live Muse 1.4.11: its JSONL event envelope, exit codes and credentials. Tervin could reuse them.
- Host-neutral parts: the CLI, state, timeline and service.

**4. Integration contract**
- `orbit run --goal - --detach`, with the goal on stdin.
- `orbit status [--json]` returns `{runs:[{id,state,paused,cancel_requested,mode,goal,created_at,last_progress_at}],controllers}` (`src/cli/commands/status.ts:224`).
- `orbit timeline <id> --follow --json` is the event stream: newline-delimited JSON, one entry per step, `{key,at,time,event,category,kind,text,event_id,data}` (`src/observability/timeline.ts:34`).
- `orbit report <id> --json` returns `final.json`.
- `orbit questions --pending --json` and `orbit decide` are the gate.
- Exit codes are in `src/cli/exit.ts`: 0, 1, 2, 3, 4, 5, 7, 10–15, 20.
- No socket and no API. The service is launchd or systemd.

**5. How it would look in Tervin**
- **Runs:** an Orbit run is a Run, with timeline entries shown as Blocks.
- **Board/Specs:**
  - The contract (criteria, non-goals, allowed_paths) maps to a Spec.
  - Worker roles map to `tervin-work` `Role`.
  - The verdict per criterion maps to `VerdictRecord`.
  - Questions map to `GateRequest`, and `orbit decide` to `GateAnswer`.
- **Review/Changes:** the candidate ref or branch, review findings and review depth.
- **Ledger:** decisions and the cost line.
- **Insights:** `orbit stats` and `report --learning`.
- **Settings:** `doctor` results.
- Orbit fits as an external run source driven through the CLI. It is an orchestrator, not an `agent-runtime` adapter.

**6. Conflicts with Tervin's rules**
- **Hooks:** compatible. The guard answers only with deny JSON or nothing (`src/policy/guard-hook.ts:8-14`).
- **Visibility:** because workers start with `--setting-sources ""` and `--strict-mcp-config`, Tervin's hooks and Rules never see an Orbit worker's tool calls. Tervin can only watch through the timeline and logs.
- **Data leaving the machine:**
  - Code goes to Claude, and to Codex only when a person sets `providers.codex.data_policy_eligible: true` (README "Human policy decisions"). Tervin must never set it.
  - The webhook and GitHub-comment notifications are off by default and carry only ids, state and reason.
  - The delivery modes push to GitHub.
- **Who starts a run:** the run, resume, repair and verify skills are for a person only, so Tervin should start them only from a user action.

## UNKNOT (~/Projects/unknot)

**1. What it is**
- A Claude Code plugin plus CLI for governed simplification of existing code:
  - It maps the repo into a graph where every fact records its source.
  - It diagnoses findings, decomposes, and plans campaigns of slices.
  - It applies one approved slice in a git worktree, then verifies it and writes a proof bundle.
  - People approve with Ed25519 keys.
- Stack: JavaScript ESM, Node ≥22.13 with `node:sqlite`, no npm dependencies. Optional tools: python3, helm, terraform, gitleaks, semgrep, SCIP indexers. Apache-2.0 licence.
- Layout: `runtime/*`, `adapters/*`, a `patterns/` catalogue, 20 skills, 12 agents, 17 schemas.
- Version: origin/main is at 0.3.3 (2026-10-14). The local branch `roadmap-1` is 28 commits ahead, at 0.4.0 unreleased (last commit 2026-10-18). The README still says "Version 0.1.0 is pre-release", which is out of date.
- Tests: 173 `*.test.mjs` files (unit, golden, adversarial, integration).
- CI: `ci.yml` runs Node 22 and 24 on Ubuntu and macOS, probes bwrap, runs `npm test`, `claude plugin validate --strict`, and an upgrade test from the last five releases. Also `live.yml`, `quality.yml`, `release.yml`. I did not check CI results.

**2. Capabilities**
- **CLI** (`runtime/cli/commands/*.mjs`, reference in `docs/commands.md`), by area:
  - Setup: `init`, `config show|diff|accept`, `keys`, `policy`, `cli install`, `doctor`.
  - Understanding: `map`, `import runtime|deliveries`, `diagnose [--objective]`, `explain`, `decompose`, `architecture`, `database`, `infrastructure`, `security`, `graph *`, `search`, `pattern *`, `workspace *`, `status`.
  - Deciding and changing: `accept`, `reject`, `plan`, `next`, `apply [finish|replan|abandon]`, `verify`, `lane`, `exec`, `slice`, `rollback`.
  - Other: `learn report|propose`, and the human-only `approve`, `attest`, `run`, `audit`, `backup`, `gc`, `daemon`.
- **Skills** (`skills/*/SKILL.md`): every command above that has a skill. Plan, apply, rollback, accept and reject are person-only.
- **Agents** (`agents/*.md`): real Claude Code subagents whose tools include `mcp__plugin_unknot_unknot__*`. They are cartographer, refactorer, verifier, orchestrator, and eight analysts or planners.
- **Hooks** (`hooks/hooks.json`, `runtime/hooks/handlers.mjs`): PreToolUse, PostToolUse and PermissionRequest (all with matcher `.*`), SubagentStart, SubagentStop, Stop, UserPromptSubmit and SessionStart.
- **MCP** (`.mcp.json` points at `bin/unknot-mcp`, stdio; tools in `runtime/mcp/tools.mjs`):
  - Read-only: `status`, `graph_query`, `graph_hubs`, `graph_neighbourhood`, `finding_get`, `findings_list`, `pattern_index`, `pattern_get`, `pattern_fit`, `slice_get`, `search_text`, `guidance_get`, `next_slice`, `decomposition_get`.
  - Append-only: `submit_handoff`.
- **Daemon** (`runtime/daemon/README.md`): `unknot daemon`, bound to 127.0.0.1, with a bearer token in `<UNKNOT_HOME>/daemon/<id>.token`. Endpoints: `/v1/runs`, `/v1/maps`, `/v1/diagnoses`, `/v1/campaigns`, `/v1/slices/{id}/apply|verify|proof-bundle`, `/v1/decisions`, and `GET /v1/audit/events` (newline-delimited JSON). `approve` always returns 403.
- **State:**
  - `.unknot/{config.yaml, decisions.jsonl, campaigns/, slices/, decompositions/DEC-*.json, docs/, state/unknot.db, worktrees/, telemetry/}`.
  - `.unknot/runs/<id>/` holds the proof bundle: `manifest.json`, `diff.patch`, `verification.json`, `command-log.jsonl`, `approvals.json`, `uncertainties.md`, `recovery.md`.
- **Schemas:** 17 in `schemas/`, including a hash-chained ledger `event.schema.json`.

**3. Agent hosts**
- **Claude Code:** the only host (`COMPATIBILITY.md`). Scoping, capability grants, handoff checks and edit confinement all live in Claude Code hooks.
- **Codex:** not supported. `skills/apply/SKILL.md:49-54` forbids handing a slice to Codex because its writes would bypass the hooks.
- **Muse:** never mentioned. It appears only in branch names (`muse-delivery`, `muse-di`).
- Host-neutral parts: the CLI with `--json`, the MCP server (it uses `CLAUDE_PROJECT_DIR` or the cwd, `runtime/mcp/server.mjs:83`), the daemon, the OS-sandbox broker, proof bundles and the ledger.
- Under Codex or Muse, nothing would keep the agent's own edits inside the slice worktree. Verify's scope-check and diff-budget obligations should catch a violation afterwards (`docs/concepts.md:135`), but I did not test that.

**4. Integration contract**
- **CLI JSON:** put `--json` after positional arguments. `slice`, `graph stats|node` and `pattern show|fit` always print JSON. Errors come back as `{"error":{code,class,message,run_id,slice_id,retryable,details}}`. Exit codes are 0–4.
- **MCP:** the stdio server can be listed in Tervin's `mcp.json`, which `agent-runtime/src/mcp.rs` hands to ACP agents.
- **Event stream:** `/v1/audit/events?after=<seq>` on the daemon. A person has to start the daemon.
- **Files:** the bundle `manifest.json`, `decisions.jsonl`, and `decompositions/*.json`.

**5. How it would look in Tervin**
- **Insights / architecture view:** the graph, hubs and cycles, ranked findings, decomposition recommendations.
- **Board/Specs:** a campaign is a Spec, slices are Tasks with their states, the required approval roles are gates, and `next` gives the next task.
- **Review/Changes:** the slice diff plus the proof bundle. The person runs `unknot approve` in a Tervin pane, with the passphrase read from `/dev/tty`.
- **Ledger:** the hash-chained events and approvals.
- **Settings:** `config diff`/`accept` (human-only) and `doctor`.
- **Agents:** subagent capabilities and handoffs.

**6. Conflicts with Tervin's rules**
- **Hooks:** compatible.
  - PreToolUse returns deny or nothing; PermissionRequest only denies; Stop, SubagentStop and PostToolUse use `decision:block`.
  - `preToolAsk` exists (`runtime/hooks/io.mjs:45`) but nothing uses it.
  - The policy engine itself does return `allow|ask|deny`. Tervin must not pass an Unknot "allow" on as a hook allow.
- **MCP inside runs:** during a run, MCP servers not listed in `mcp.allowed_servers` are denied (`docs/security-model.md:58`). Tervin-supplied MCP servers will be blocked unless they are listed.
- **Who counts as human:** `requireHumanTTY` and `currentActor` (`runtime/cli/util.mjs:51-121`) treat any interactive terminal as human, unless `CLAUDECODE` or `CLAUDE_CODE_ENTRYPOINT` is set.
  - Tervin panes are real terminals. A Codex or Muse shell running in one could pass this check. Approvals would still need the key's passphrase.
  - `accept`/`reject` from an agent with no terminal is refused (`runtime/cli/commands/decide.mjs:16-19`).
  - I could not verify whether Codex or Muse shells run with a terminal.
- **Data:** no data leaves the machine by default. Telemetry is off, and its exporter keeps only allowlisted fields and sends only to allowed domains (`runtime/telemetry/otel.mjs`). Compatible.

Not checked: GitHub CI status, whether Muse speaks ACP, and the live behaviour of either tool. Making Unknot work under Codex or Muse, or Orbit with Muse, is new work; neither works today, so don't claim it.
