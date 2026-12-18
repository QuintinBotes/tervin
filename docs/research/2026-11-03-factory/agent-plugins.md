# Agent Plugins 1.0.0 and the three hosts — research for spec 004 (and 020, 026)

Read-only researcher, 2026-11-03. Every claim cites a URL, a command and its output, or a
path. Hosts probed on this machine: Claude Code 2.1.317, Codex CLI 0.163.0, Muse Code 1.4.14
(`claude --version`, `codex --version`, `muse --version`). Nothing was installed or run except
validators, `--help`, and `list --json` queries.

## 1. The normative spec

Sources: https://agent-plugins-site-c7uy8oud2.labs.vercel.dev/specification (fetched),
https://raw.githubusercontent.com/agentplugins/agent-plugins-spec/main/spec/1.0.0.md (fetched,
the normative markdown), https://agent-plugins.org/ (fetched; landing page only).

- **`$schema` (exact):** manifest `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`;
  MCP file `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json`. §10.1: "A plugin's
  required `plugin.json` `$schema` value declares the Agent Plugins version that the package
  targets."
- **`plugin.json` fields (closed schema):** `$schema` (required), `name` (required; 1–64 chars,
  `a-z 0-9 - .`, alphanumeric start/end, no `--` or `..`), `version` (semver RECOMMENDED),
  `description`, `author` {`name`,`email`,`url`}, `homepage`, `repository`, `license` (SPDX
  RECOMMENDED), `keywords` (string[]), `extensions` (object keyed by reverse-domain namespace).
  §5.2: clients "MUST report and ignore each unknown field"; any other schema violation is fatal
  ("MUST reject the plugin and MUST NOT discover or execute any of its components").
- **Layout, fixed and non-overridable:** `plugin.json` at root; `skills/<name>/SKILL.md`, immediate
  children only (§7.1 "Clients MUST NOT recursively search deeper descendants"); `mcp.json` at
  root (§7.2.2 "MUST load configuration only from `mcp.json` at the plugin root"); client
  extension dirs named exactly after a namespace, e.g. `com.example.client/hooks/hooks.json`
  (§8; contents client-defined, "no portable discovery, validation, loading, or failure
  semantics"). The spec's own example shows `LICENSE` and `CHANGELOG.md` but defines neither.
- **`mcp.json`:** `{ "$schema", "mcpServers" }` and no other top-level key. Each server has `type`
  = `stdio` (`command` is "a single executable token, not a shell command string"; optional
  `args`, `env`, `cwd`) | `streamable-http` (`url`, optional `headers`) | `sse` (deprecated
  2024-11-05 transport). Clients MUST support at least one of `stdio`/`streamable-http`; `sse`
  OPTIONAL. No OAuth or credential fields in v1.
- **Placeholders:** `${PLUGIN_ROOT}`, `${PLUGIN_DATA}`; expanded in `args`, `env` values, `cwd`
  only — "It does not apply to `env` keys, `command`, or fixed component locations" (§9.2).
- **Out of scope, verbatim:** §7 "Agent Plugins v1 defines exactly two component types: skills
  and MCP servers." Design Decisions: "Other proposed component types — such as commands, hooks,
  agents, rules, and LSP servers —" remain "too client-specific for a stable portable contract".
  Installation, distribution, permissions, trust, signing, sandboxing are not defined
  (FUTURE_CONSIDERATIONS.md: "v1.0.0 does not define a trust model, permission system, or
  sandboxing requirements for plugins"; that file does not mention hooks, commands or agents at
  all).
- **Versioning:** both schemas published per release at the same version; "A change to either
  schema requires a new specification release"; `mcp.json` `$schema` version must match
  `plugin.json`'s or the MCP config is invalid while other components still load. A **1.1.0
  working draft** exists (`spec/1.1.0.md`, "Status: Working Draft"): same two component types,
  same fields, only the `$schema` URLs move to `/schemas/1.1.0/`.
- **Maintainers** (MAINTAINERS.md): Clare Liguori (Amazon), Roshan Sadanani (Cursor), Harald
  Kirschner (Microsoft), Gav Verma (OpenAI), Jonathan Hefner (Vercel, lead). No Anthropic.

## 2. Which clients claim support (primary sources only)

| Client | Claim | Source |
|---|---|---|
| **Codex / ChatGPT** | "The root `plugin.json` is the portable entry point." `$schema` = the 1.0.0 URL above. "Existing `.codex-plugin/plugin.json` files remain supported as a compatibility fallback." "OpenAI also accepts legacy and Claude-compatible manifests, but new packages should use this format." Hooks: `hooks/hooks.json` by default or `extensions.com.openai.hooks`; presentation under `extensions.com.openai.interface`; apps under `extensions.com.openai.apps`. | https://developers.openai.com/codex/plugins/build/ |
| **Cursor** | "A plugin that conforms to the Agent Plugins specification loads in Cursor." Two formats told apart by manifest location (root `plugin.json` vs `.cursor-plugin/plugin.json`); only the Cursor format carries rules, agents, commands, hooks, variables. "Cursor does not expand the standard's `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` variables in `mcp.json`". | https://cursor.com/docs/reference/plugins |
| **GitHub Copilot** (VS Code, CLI, app, cloud) | 1.0 manifest at root `plugin.json`, "must include the Agent Plugins 1.0 `$schema`"; portable = skills + `mcp.json`; agents, hooks, commands, rules, LSP under `com.github.copilot/`, "other clients ignore it". | https://docs.github.com/en/copilot/concepts/customizations/plugins ; https://code.visualstudio.com/docs/agent-customization/agent-plugins.md |
| **Muse Code 1.4.14** | Validator error text: "plugin root must contain one supported plugin manifest: a root plugin.json with the exact Agent Plugins 1.0.0 $schema, or exactly one nested .muse-plugin/.codex-plugin/.claude-plugin plugin.json". The probe validated `"manifest_family": "agent-plugins"`, `"summary": "full"`, with the skill and the stdio MCP server both `supported`. | `muse plugins validate <scratchpad>/research --json` (manifest-less dir) and `muse plugins validate <scratchpad>/agent-plugins-probe --json` |
| **Claude Code 2.1.317** | **No.** Manifest reference: the manifest is `.claude-plugin/plugin.json`; "`$schema` … Claude Code ignores it at load time"; MCP is read from `.mcp.json`, never `mcp.json`; no mention of Agent Plugins anywhere in the docs. `claude plugin validate --json` on the probe returned `"manifest": null, "contents": []` and passed only because it found nothing to check; on a dir with both a root `plugin.json` and `.claude-plugin/plugin.json` (ponytail in Codex's cache) it validated the nested one and said nothing about the root file. Without a manifest Claude still loads `skills/` ("Without it, Claude Code loads the components it finds in the standard layout"). | https://code.claude.com/docs/en/plugins-reference ; `claude plugin validate --json <probe>` |
| Kiro, ChatGPT "at launch" | Third-party only (blakecrosley.com, 2026-08-12). The spec repo and site name no implementers. **Unverified.** | — |

Bottom line for spec 004: the Agent Plugins manifest buys Codex (preferred format), Muse
(accepted), Cursor and Copilot. It buys nothing on Claude Code, which keeps `.claude-plugin/`.

## 3. Each host's plugin + hook format

**Claude Code** (plugins-reference, hooks reference): `.claude-plugin/plugin.json`; defaults
`skills/`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json`, `.lsp.json`, `bin/` (on the
Bash tool's PATH). Hook file: `{"hooks": {Event: [{matcher, hooks: [{type:"command", command,
args?, timeout, if?, async?, shell?, onFailure?}]}]}}`. `args` is documented: "When present,
`command` is resolved as an executable and spawned directly with `args` as the argument vector,
with no shell involved" (exec form); without `args` the string runs through a shell (shell form),
and `claude plugin validate` warns when `${CLAUDE_PLUGIN_ROOT}` is unquoted in shell form
(observed on the `a-command-only` probe; `--strict` then exits 1). 33 events. PreToolUse stdout:
`hookSpecificOutput.permissionDecision` ∈ allow | deny | ask | defer (`defer` "requires
non-interactive mode with the `-p` flag"); precedence `deny > defer > ask > allow`. Matcher sees
`Bash`, `Edit`, `Write`, `Read`, …, `mcp__<server>__<tool>`.

**Codex 0.163.0** (build guide; https://learn.chatgpt.com/docs/hooks, the redirect target of
developers.openai.com/codex/hooks): root `plugin.json` (Agent Plugins) + `mcp.json` + `skills/`,
`.codex-plugin/plugin.json` as overlay/fallback; hooks from `hooks/hooks.json` by default, same
three-level shape, handler fields `type`, `command` (string), `timeout`, `statusMessage`,
`async`, `additionalContextLimit`, `commandWindows`. **`args` is not documented.** Env:
`PLUGIN_ROOT`, `PLUGIN_DATA`, and "Codex also sets `CLAUDE_PLUGIN_ROOT` and
`CLAUDE_PLUGIN_DATA` for compatibility with existing plugin hooks." 14 events: SessionStart,
SessionEnd, PreToolUse, PermissionRequest, PostToolUse, PreCompact, PostCompact,
UserPromptSubmit, SubagentStart, SubagentStop, Stop, Interrupt, PreModelRequest,
PostModelRequest. PreToolUse stdout: `deny`, `allow` (+`updatedInput`); "`permissionDecision:
"ask"` … parsed but not supported yet"; `defer` absent; "If an unsupported field is returned,
Codex marks the hook run as failed, reports the error, and continues the tool call." Matcher:
"Canonical hook tool name, such as `Bash`, `apply_patch`, or an MCP name like `mcp__fs__read`";
`apply_patch` also matches `Edit`/`Write`. Hooks on by default (`[features] hooks = false` to
disable); trust per hook hash — observed in `~/.codex/config.toml` lines 395–432 as
`[hooks.state."orbit@quintinbotes:hooks/hooks.json:pre_tool_use:0:0"] trusted_hash = …` for
orbit, publish-guard (two entries), stack, graphify, ponytail, pstack, gitkraken. Codex is
currently loading all of the owner's Claude-format plugins (`codex plugin list --json`: orbit
0.3.1, publish-guard 0.1.2, review-voice **1.21.1**, stack 0.2.0, circuit-breaker 0.2.0).

**Muse 1.4.14**: `muse plugins {install,list,inspect,approve,reject,hook test,marketplace
add|list|update|remove,enable,disable,update,remove,validate}` (`muse plugins --help`). Three
manifest families observed: `native` (`.muse-plugin/plugin.json`, `schemaVersion: 1`,
`capabilities.hooks[] = {id, event, command: [argv…], timeoutMs, statusMessage}` — stint,
pstack, superpowers), `claude-compatible` (`.claude-plugin/plugin.json` + `hooks/hooks.json`;
imports commands, agents, skills, hooks, `.mcp.json`), and `agent-plugins` (root manifest;
skills + `mcp.json` only). Claude-compat hook import keeps the shell string verbatim
(`"shell_command": "node ${CLAUDE_PLUGIN_ROOT}/bin/guard.mjs"`, matcher kept) and **rejects
`args` as a fatal error**: `"code": "unsupported-field", "message": "foreign hook handler field
\`args\` is unsupported"`. Claude events Muse classified `supported` across the cached plugins
it validated: SessionStart, SessionEnd, PreToolUse, PostToolUse, PostToolUseFailure,
PermissionRequest, UserPromptSubmit, SubagentStart, SubagentStop, Stop, StopFailure,
Notification, PreCompact, PostCompact; classified `unsupported`: ConfigChange, CwdChanged,
Elicitation, ElicitationResult, InstructionsLoaded, PermissionDenied, TaskCompleted,
TeammateIdle (gitkraken-hooks 3.1.76 run). Two manifests in one dir is a *warning*, not an
error: `"code": "multiple-manifests", "message": "selected \`.claude-plugin/plugin.json\`;
ignoring \`.codex-plugin/plugin.json\`"` (claude-cowork/apollo). Muse has no marketplaces and
only stint installed (`muse plugins marketplace list --json` → `[]`; `muse plugins list --json`).

## 4. The six owner plugins today

Validators run 2026-11-03 (`muse plugins validate <dir> --json`; `claude plugin validate <dir>`):

| Plugin (path) | Components on disk | Hook shape | Claude | Muse | Codex |
|---|---|---|---|---|---|
| review-voice `review-voice/plugins/review-voice` | `.claude-plugin`, commands×10, agents×6, skills×1; no hooks, no MCP | — | passed | valid, **partial** (10 `allowed-tools` warnings, 3 `agent-tool-projection` unsupported) | installed 1.21.1; migrated 3/10 commands to skills |
| stack `claude-stack/plugins/stack` | `.claude-plugin`, skills×2, `hooks/hooks.json`, `bin/` | SessionStart, shell form, **unquoted** `${CLAUDE_PLUGIN_ROOT}/bin/stack-session` | passed *with warnings* (strict would fail) | valid, full | trusted |
| orbit `orbit/plugin` | `.claude-plugin`, agents×7, skills, `hooks/hooks.json`, `bin/` | SessionStart (matcher `startup|resume`) + PreToolUse, **exec form** `command:"node", args:[…]` | passed | **invalid** (2× `args`) | trusted (both hooks) |
| circuit-breaker `circuit-breaker` | `.claude-plugin` (+`experimental.evals`), skills×4, agents×1, `hooks/hooks.json` | 5 events, shell form, **quoted** `node "${CLAUDE_PLUGIN_ROOT}/hooks/*.mjs"` | passed, no warnings | valid, partial (`agent-tool-projection:circuit-breaker/skeptic` unsupported; `experimental` ignored) | installed 0.2.0 |
| unknot `unknot` | `.claude-plugin`, agents×12, skills×20, `hooks/hooks.json`, `.mcp.json` | 8 events, exec form ×8 | passed | **invalid**: 8× `args` **and** `"code": "invalid-plugin-package", "message": "Agent Definition inventory derivation failed closed", "path": "~/Projects/unknot"` | not installed |
| publish-guard `claude-plugins/plugins/publish-guard` | `.claude-plugin`, `hooks/hooks.json`, `bin/`, `lib/`; **no skills, no MCP, no commands** | PreToolUse ×2 (matchers `Bash|Monitor`, `^mcp__.*[Gg][Ii][Tt]…`), exec form, timeout 120 | passed | **invalid** (2× `args`) | trusted (both) |

Facts the spec text gets wrong or misses (critic rule 1):
- spec 004:9 says Codex's format is `.codex-plugin/`; Codex's own guide says the root Agent
  Plugins `plugin.json` is the portable entry point and `.codex-plugin` is the fallback, and that
  Claude-compatible manifests are accepted. One root manifest can carry Codex-specific hooks via
  `extensions.com.openai.hooks` — no `.codex-plugin/` overlay is needed.
- spec 004:24 and plan:23–24 ("one shared defect") — unknot has a second, separate fatal error
  (`invalid-plugin-package`) that an `args` fix will not clear.
- spec 004:31 "1.21.0 in Codex" — Codex now holds 1.21.1 (`codex plugin list --json`; cache
  `~/.codex/plugins/cache/review-voice/review-voice/1.21.1/`).
- spec 004:20 circuit-breaker "valid" — valid but `partial`, and the agent's tool projection is
  what Muse cannot represent.
- Codex's 3-of-10 migration has a visible criterion: the three migrated commands (calibrate,
  init, status) are exactly the ones whose frontmatter has no `argument-hint`; all seven
  unmigrated ones carry one (`~/.codex/plugins/cache/review-voice/review-voice/1.21.1/commands/*.md`).
  Inference from the pattern, not from a Codex document.

## 5. What a dual-manifest layout needs, per plugin

Shared shape (what every host reads, nothing duplicated but the manifest):

```
<plugin>/
  plugin.json                 Agent Plugins 1.0.0 ($schema, name, version, description, author,
                              license, keywords; extensions.com.openai.hooks → "./hooks/hooks.json")
  .claude-plugin/plugin.json  Claude metadata (unchanged)
  skills/<name>/SKILL.md      read by all four families
  hooks/hooks.json            Claude shape, shell form only (see §6)
  commands/ agents/           Claude + Muse-claude-compat only; Codex partial; spec clients ignore
  mcp.json                    only if the plugin has an MCP server (spec form, ${PLUGIN_ROOT})
  .mcp.json                   Claude's copy of the same server (${CLAUDE_PLUGIN_ROOT})
```

- **review-voice**: add root `plugin.json`; the 7 argument-taking commands need `skills/<cmd>/SKILL.md`
  twins (Agent Plugins has no commands; Codex migrates only argument-less ones; Muse already runs
  all 10 as commands). No `mcp.json`, no hooks. Muse's partial is `allowed-tools`, which no
  manifest can fix — document it as `Partial` in Settings rather than chase it.
- **stack**: add root `plugin.json`; quote the placeholder (`"\"${CLAUDE_PLUGIN_ROOT}\"/bin/stack-session"`)
  so `claude plugin validate --strict` (spec 004 US1's test) passes; otherwise already full on Muse.
- **orbit**: add root `plugin.json`; rewrite both handlers to shell form
  (`node "${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs"`). Muse also warns on skill `allowed-tools` and
  agent `color` (ignored, harmless).
- **circuit-breaker**: add root `plugin.json` only. Its `hooks/hooks.json` is already the shape
  all three parse (§6) — use it as the template for the other four.
- **unknot**: add root `plugin.json` + `mcp.json` (`{"type":"stdio","command":"node","args":["${PLUGIN_ROOT}/bin/unknot-mcp"]}`)
  beside the existing `.mcp.json` (`${CLAUDE_PLUGIN_ROOT}`); rewrite all 8 handlers to shell form
  (`node "${CLAUDE_PLUGIN_ROOT}/bin/unknot-hook" PreToolUse`); **then diagnose the
  `invalid-plugin-package` error** — the validator names the plugin root, not a file, so the
  spec must budget an investigation (bisect `agents/*.md`).
- **publish-guard**: an Agent Plugins manifest would be an **empty plugin** (no skills, no MCP);
  that contradicts spec 004 FR-001's own "no empty plugins" rule for warden/forge. The only
  change that matters is the hook rewrite to shell form, which is what the plan table already
  says (plan:72). Spec 004 US1 ("each plugin repo … plus a root Agent Plugins 1.0.0 plugin.json
  with skills and mcp.json") should exempt publish-guard, or give it a skill worth shipping.

**Open precedence question that must be probed before the layout is written into the spec:**
what Muse selects when a root `plugin.json` *with the exact `$schema`* and a nested
`.claude-plugin/plugin.json` coexist. Observed only: (a) root `plugin.json` *without* the
`$schema` is ignored and `.claude-plugin` wins (ponytail, graphify, wix); (b) two nested
manifests → warning, `.claude-plugin` wins. If Muse prefers the root manifest, the
`agent-plugins` family loads **only** skills + `mcp.json` and the plugin *loses* its hooks,
commands and agents on Muse — the dual layout would then make circuit-breaker, orbit, unknot and
publish-guard worse on Muse than they are with `.claude-plugin` alone. One probe dir answers it:
copy `agent-plugins-probe/`, add `.claude-plugin/plugin.json` + `hooks/hooks.json`, run
`muse plugins validate <dir> --json`, read `manifest_family` and `capabilities.hooks`. I could
not create it (this task writes one file).

## 6. Can one `hooks.json` satisfy Claude, Codex and Muse at once?

**Yes for parsing, with these constraints; partly unverified for running.**

1. Claude's three-level shape (`hooks → Event → [{matcher, hooks:[handler]}]`), which Codex
   documents identically and Muse's claude-compatible importer reads.
2. **Shell form only**: one `command` string, no `args`. Muse rejects `args` outright; Codex does
   not document it (Codex *trusted* orbit's and publish-guard's `args` handlers — a hash over the
   JSON — but nothing shows it passes `args` when it runs them; unverified).
3. Double-quote the placeholder inside the string: `node "${CLAUDE_PLUGIN_ROOT}/x.mjs"`.
   Claude: exported to the hook's env and expanded in `command`; strict validation warns when
   unquoted. Codex: sets `CLAUDE_PLUGIN_ROOT` in the env, so the shell expands it. Muse: the
   literal is kept in `shell_command`; **whether Muse sets `CLAUDE_PLUGIN_ROOT` in the hook's env
   is unverified** (`muse plugins hook test <id> --fixture` would show it, but needs an install).
4. Events: use the intersection Claude(33) ∩ Codex(14) ∩ Muse-observed(14) = SessionStart,
   SessionEnd, PreToolUse, PostToolUse, PermissionRequest, UserPromptSubmit, SubagentStart,
   SubagentStop, Stop, PreCompact, PostCompact. Every event the six plugins declare is inside it.
5. Handler fields: `type`, `command`, `timeout` (seconds; Muse stores `timeout_ms`),
   `statusMessage`. Avoid Claude-only `if`/`async`/`onFailure`/`shell` and Codex-only
   `commandWindows`.
6. stdout contract is **not** uniform, and this is the Tervin-relevant part: `deny` via
   `hookSpecificOutput.permissionDecision` works on Claude and Codex; `defer` is Claude-only
   (and only under `-p`); on Codex an unknown value "marks the hook run as failed … and continues
   the tool call", so a hook that answers `defer` on Codex is a hook that *let the tool run*.
   `ask` is Claude-only. What Muse honours from a claude-compat hook's stdout is unverified. A
   Tervin-driven hook must answer `deny` only when `tool_name`/host is Codex, and the spec's
   "deny/defer" sentence (goal §2) needs that footnote.
7. Matchers: tool names agree for `Bash` and `mcp__*` on Claude and Codex (Codex aliases
   `Edit`/`Write` to `apply_patch`); Muse's tool names, and SessionStart's `startup|resume`
   matcher on Codex/Muse, are unverified.

The escape hatch, already in the wild on this machine: pstack ships `hooks/hooks.json` (Claude),
`hooks/codex-hooks.json` (named from `.codex-plugin/plugin.json` `"hooks"`), and a native
`.muse-plugin/plugin.json` with argv `command` arrays — three files, one per host. Only needed
if a host turns out to need a different shape at run time; the cost is keeping three in step.

## 7. Facts for Settings → Tools (spec 004 US3)

All three list commands exist and emit JSON: `claude plugin list --json` (array of
`{id, version, scope, enabled, installPath, …}`; shows `orbit@quintinbotes` 0.2.2 and
review-voice 1.14.0 in `~/.claude-<third-profile>`), `codex plugin list --json` (`installed[]` with `name`,
`version`, `installed`, `enabled`), `muse plugins list --json` (`plugins[].record{id, version,
manifest_family, enabled, trust, source, cache_path}` + `warning: "third-party plugin: hooks and
MCP servers require review before activation"`). Version drift is real: orbit 0.2.2 (Claude
work dir) vs 0.3.1 (Codex) vs 0.3.1 (checkout); review-voice 1.14.0 vs 1.21.1 vs 1.14.0.

## 8. Could not verify

- Muse precedence root-`$schema` manifest vs nested `.claude-plugin` (§5); Muse's hook env
  (`CLAUDE_PLUGIN_ROOT`), stdout handling, and tool names for matchers (§6).
- Whether Codex passes `args` at run time for exec-form handlers it has trusted.
- Whether Claude's `mcpServers: "./mcp.json"` tolerates the spec file's `$schema` and `type`
  keys (would let unknot keep one MCP file).
- Kiro/ChatGPT desktop support (third-party claim only).
- The cause of unknot's `invalid-plugin-package` error.
- Which hook events Muse supports beyond the 14 observed and the 8 refused (its MSP schema
  export writes to a directory, which this task could not do).
