# Host research: what Claude Code offers Tervin for gating and plugins

Read-only, 2026-11-03. Local binary: `claude --version` → `2.1.317 (Claude Code)` at
`~/.local/bin/claude`. Tervin tree at 4a5c3a9; the adapter's own recorded
verification baseline is 2.1.220 (`crates/agent-runtime/src/instructions.rs:219`) and a live
observation on 2.1.241 (`crates/agent-runtime/src/claude/mod.rs:248`). Docs fetched from
code.claude.com on 2026-11-03; every doc claim below names its page. Where a doc page was
read in parts, the part is named so the gap is visible.

## 1. What Tervin does today (tree, not specs)

**Launch arguments** (`mod.rs:353-415`): profile `extra_args`, then `-p --input-format stream-json
--output-format stream-json --verbose --include-hook-events`, `--resume <id>` when resuming,
`--model`, `--effort`, `--permission-mode <mode or "auto">` (`:388-393`), `--allowed-tools` /
`--disallowed-tools` joined by spaces (`:397-404`), and last `--settings <hooks-<thread>.json>`
(`:409-412`). Tervin never passes `--permission-prompt-tool`, `--permission-prompts`, `--bare`,
`--plugin-dir` or `--setting-sources` (grep of `crates/` for `permission-prompt|permission_prompt`
is empty; the arg list above is the whole of `build_args`).

**Two gate routes, both probed, neither assumed** (`mod.rs:12-31`):

1. **PreToolUse hook** (`hooks.rs`). `hook_settings` writes exactly one key, `hooks.PreToolUse[0]`
   with `matcher: "*"` and one command hook in exec form: `command: <tervin executable>`,
   `args: ["--tervin-hook", <socket>]`, `timeout: 5`, `statusMessage: "Checking Tervin Rules"`
   (`hooks.rs:155-176`; `the_settings_only_add_a_hook_and_nothing_else` at `:753-770` pins it).
   The client reads stdin, connects to an owner-only Unix socket, and either prints the reason
   to stderr and exits 2 (deny) or prints nothing and exits 0 (`hooks.rs:510-588`). The decision
   JSON `hookSpecificOutput.permissionDecision` is built (`:117-129`) but is **never printed to
   stdout** — only the socket sees it — because printing a `defer` decision ended every turn
   (`:575-587`, `:1129-1140`). Tervin never returns `allow` (`tervin_never_returns_allow_so_it_can_only_tighten`,
   `:722-735`). An unanswered human hold is a **deny** after `HOLD_BUDGET` = 3.5 s (`:75-76`,
   `:354-360`), and the audit row says `unanswered` rather than `denied` (`:350-352`).
   Fail-open is stated as a property of the hook design (`:33-40`) and `an_unreachable_tervin_says_the_call_was_not_checked`
   (`:907-921`) pins exit 1 + "NOT checked" on stderr.
2. **`can_use_tool` control request** over stream-json. Tervin sends `initialize` with
   `{"hooks": {}, "capabilities": {"canUseTool": true}}` (`mod.rs:590-597`); an inbound
   `control_request` with `subtype == "can_use_tool"` flips `bridge_confirmed`, asks the arbiter
   with `wait: None` (no deadline, `:1074-1080`), and replies `{"behavior":"allow","updatedInput": input}`
   or `{"behavior":"deny","message": reason}` (`:1111-1115`). With no arbiter wired it denies
   (`:1084-1089`). This route *does* answer `allow`, and that is correct: it is the runtime's own
   prompt being answered (see §3).

**How `native_permission_bridge` moves Partial → Supported** (`mod.rs:902-916`): the static
capability is `partial(...)` (`:237-242`); `ClaudeSession::capabilities()` upgrades it to
`Supported` only when `bridge_confirmed` is set (a `can_use_tool` arrived) **or** the hook gate's
`confirmed` flag is set (a real hook call reached the socket, `hooks.rs:229-231`, `:407`).
`permissions()` (`mod.rs:842-896`) draws four sentences from the same two flags, and the
"installed but not consulted yet" state is `tervin_can_intercept: false` (`:865-875`).
`docs/AGENTS.md:406-425` documents the four states; `:482-491` documents fail-open and "never
`allow` through a hook"; `:493-502` documents `--settings` *adds* and `--include-hook-events`.

**Default permission mode is `auto`** (`mod.rs:391`, `:499`); offered modes are
`plan, auto, acceptEdits, manual` with `bypassPermissions` deliberately absent (`:75-96`).

## 2. The hook channel on 2.1.317: what the docs now say

Source: https://code.claude.com/docs/en/hooks (284 KB; read in three parts, 0-100k, 100k-200k,
200k-end).

**PreToolUse output fields** (part 2, "PreToolUse decision control"):
- `permissionDecision`: `"allow"` skips the permission prompt "except for actions no mode
  auto-approves and reads from network paths"; `"deny"` prevents the call; `"ask"` prompts the
  user; **`"defer"`** "ends the turn so the tool can be resumed later, and requires
  non-interactive mode with the `-p` flag". Then: "Deny and ask rules are still evaluated
  regardless of what the hook returns."
- `permissionDecisionReason`: for `ask`, shown in the prompt — "When Claude Code denies the call
  in a `-p` run where no one can answer that prompt, Claude reads the reason in the tool result
  instead"; for `deny`, shown to Claude; for `allow`/`defer`, debug log only.
- `updatedInput`: "Replaces the entire input object … Claude Code evaluates permission rules …
  against the input your hook returns, not the input Claude sent. Combine with `allow` to
  auto-approve, or `ask` to show the modified input to the user. For `defer`, ignored."
- `additionalContext`: "String added to Claude's context alongside the tool result. Ignored when
  `permissionDecision` is `defer`."
- Deprecated: top-level `decision`/`reason` with `approve`/`block` map to `allow`/`deny`.
- "A hook that blocks by exiting 2 routes the same way as `deny`: Claude sees the stderr message
  as the denial reason." (This is the route Tervin uses.)

**`defer`, verbatim essentials** (part 2, "Defer a tool call for later"): "Claude Code honors this
value only in non-interactive mode with the `-p` flag. In interactive sessions it logs a warning
and ignores the hook result." The turn "ends with a result carrying `stop_reason: "tool_deferred"`,
and the pending tool call stays in the transcript"; the result carries `deferred_tool_use`
(`id`, `name`, `input`); the caller resumes with `claude -p --resume <session-id>` "with the same
permission host", the same call fires PreToolUse again, and the hook answers `allow` (+
`updatedInput`) or `deny`. "There is no timeout or retry limit." "`defer` only works when Claude
makes a single tool call in the turn. If Claude makes several tool calls at once, `defer` is
ignored with a warning and the tool proceeds through the normal permission flow." On resume with
`-p`, the permission mode is **not** restored; pass `--permission-mode` again.

→ Consequence for the tree: `hooks.rs:28-31` and `:578-583` ("The runtime accepts `allow`, `deny`
and `ask` and nothing else … ends the turn immediately and reports success") describe `defer`
being honoured as designed in `-p`. The comment is stale; the behaviour (print nothing) is still
right, because Tervin's `defer` means "no opinion" and the runtime's `defer` means "park this
call and end the turn". The runtime's `defer` is also a *usable* indefinite hold (§5).

**`onFailure: "block"`** (part 1, "Block the action when a hook fails", requires v2.1.295+):
"On most events, when a hook fails or times out, Claude Code still carries out the action. A
policy hook with a wrong path or a crashing script then lets everything through. To block the
action instead, set `"onFailure": "block"` on a `command` or `http` hook." Failure cases: can't
start, exit code other than 0/2, HTTP error, timeout, invalid output. With it, a failure "does
what exit code 2 does on that event".

→ Consequence: `hooks.rs:33-40` ("The gate fails open. That is a property of the hook design,
not a choice") is no longer true on 2.1.317. Fail-closed is one field. It also changes the
arithmetic behind `HOLD_BUDGET` (`hooks.rs:57-76`): a timed-out hook with `onFailure: block`
*blocks* rather than proceeds, so a longer `timeout` becomes a hold that denies on expiry instead
of one that lets the action through.

**Timeouts** (part 1): default 600 s for `command`/`http`/`mcp_tool`, 30 s for `prompt`, 60 s for
`agent`; "a timed-out command, http, or mcp_tool hook doesn't block the tool call" unless
`onFailure: "block"`.

**Hook types** (part 1 and part 3): `command`, `http` ("send the event's JSON input as an HTTP
POST request to a URL"; non-2xx is a non-blocking error), `mcp_tool`, `prompt`, `agent`
(experimental). PreToolUse supports all five; PermissionRequest supports all but `agent`.
`async: true` hooks cannot block.

**Exec form vs shell form** (part 1): "A command hook runs as exec form when `args` is set, and
shell form when `args` is omitted … each element is passed as one argument with no quoting."
Tervin's hook is exec form (`hooks.rs:166-167`), so a `.app` path with spaces is safe.

**Matcher** (part 1): `"*"`, `""` or omitted match all; MCP tools are `mcp__<server>__<tool>`.
`if` (one permission rule such as `Bash(git *)`) further filters; `once` is honoured only in
skill frontmatter.

**Events that exist** (part 1, 33): SessionStart, Setup, UserPromptSubmit, UserPromptExpansion,
PreToolUse, **PermissionRequest**, **PermissionDenied**, PostToolUse, PostToolUseFailure,
PostToolBatch, Notification, MessageDisplay, SubagentStart, SubagentStop, TaskCreated,
TaskCompleted, Stop, StopFailure, TeammateIdle, InstructionsLoaded, ConfigChange, CwdChanged,
DirectoryAdded, FileChanged, WorktreeCreate, WorktreeRemove, PreCompact, PostCompact,
PreModelSwitch, PostModelSwitch, Elicitation, ElicitationResult, SessionEnd.

**`PermissionRequest`** (part 2): "Runs when Claude Code is about to ask you for permission to use
a tool. In sessions that can't show a prompt … Claude Code still runs these hooks, and if no hook
returns a decision, it denies the tool call. For a call that reaches a `--permission-prompt-tool`
or the Agent SDK's `canUseTool` callback, the hooks run alongside your host, and whichever
decides first applies." Output is `hookSpecificOutput.decision.{behavior: allow|deny,
updatedInput, updatedPermissions, message, interrupt}`; "Deny and ask rules are still evaluated,
so a hook returning `allow` doesn't override a matching deny rule"; an `allow` `updatedInput` "is
re-evaluated against deny and ask rules". Input has `tool_name`, `tool_input`, no `tool_use_id`.

**`PermissionDenied`** (part 2): fires only when **auto mode** denies; "doesn't run when you
manually deny a permission dialog, when a `PreToolUse` hook blocks a call, or when a `deny` rule
matches." Only output read is `hookSpecificOutput.retry`.

**Hook ordering — the exact documented facts**:
- "When an event fires, its matching hooks run in parallel." (part 1)
- "If you define the same handler in more than one settings file, it runs once." (part 1)
- "When multiple PreToolUse hooks return different decisions, precedence is `deny` > `defer` >
  `ask` > `allow`." (part 2)
- "When several hooks return `additionalContext` for the same event, Claude receives all of the
  values." (part 1)
- PreModelSwitch: `deny` > `ask` > `allow`; Elicitation: a decline overrides accept/cancel.
- **Undocumented**: whether a later hook sees an earlier hook's `updatedInput`, and how two
  `updatedInput`s combine. All three parts were read with that question in the prompt and none
  answers it. Since matching hooks run in parallel, chaining is not a model the docs offer; treat
  "the last/most-restrictive `updatedInput` wins" as unknown.
- Hook merge across sources (part 1): "Hook entries merge across settings levels rather than
  replacing each other." The locations table lists user, project, local, managed, plugin
  `hooks/hooks.json`, skill frontmatter, subagent frontmatter. Whether `--settings` is "a settings
  level" for hooks is not stated on that page; the plugin-loading page lists `flag` (`--settings`)
  as a source for `enabledPlugins`, and Tervin's gate demonstrably loads this way (the live test
  `the_real_cli_honours_a_refusal`, `hooks.rs:986-1048`). Under `allowManagedHooksOnly` "user,
  project, local, and plugin hooks are blocked".

**Workspace trust** (part 3, "Security considerations"): "`-p` or SDK session: Claude Code never
shows the dialog and treats the folder as trusted, so hooks committed in a repository's
`.claude/settings.json` run in a folder you've never trusted." Tervin runs `-p`, so a worktree's
committed hooks run alongside Tervin's. `--include-hook-events` makes them visible
(`docs/AGENTS.md:498-502`; normalizer reads `hook_started`/`hook_response`,
`normalize.rs:322-324`).

## 3. The permission-prompt channel: is `allow` there honest?

Sources: https://code.claude.com/docs/en/agent-sdk/permissions (whole page),
https://code.claude.com/docs/en/agent-sdk/user-input (whole page),
https://code.claude.com/docs/en/cli-reference (whole page),
https://code.claude.com/docs/en/headless (whole page),
https://code.claude.com/docs/en/permissions (whole page, two parts).

**Evaluation order** (agent-sdk/permissions, "How permissions are evaluated"): 1 hooks → 2 deny
rules → 3 ask rules → 4 permission mode → 5 allow rules → 6 `canUseTool`. "If a deny rule …
matches, the call is denied and `canUseTool` isn't called, even in `bypassPermissions` mode and
even when a hook returned `allow`." "If not resolved by any of the above, call your `canUseTool`
callback for a decision. In `dontAsk` mode, this step is skipped and the tool is denied."
"**Auto-approved tools never reach `canUseTool`.**" "For checks that must run on every tool
call, use a `PreToolUse` hook: hooks run before every other step, and a hook deny applies even in
`bypassPermissions` mode."

**So**: answering `allow` from `canUseTool` / `--permission-prompt-tool` / a `PermissionRequest`
hook is the user answering the runtime's own prompt, after hooks, deny rules, ask rules and the
mode have already run. It skips nothing the runtime would otherwise check, with these documented
residues: `--permission-prompt-tool` "can't approve an MCP tool marked as requiring user
interaction: Claude Code converts an `allow` result for one to a deny" (cli-reference,
v2.1.199+); `AskUserQuestion` always falls through to the callback; a PermissionRequest `allow`
`updatedInput` is re-checked against deny/ask rules. Tervin's `mod.rs:1111-1115` `allow` reply is
therefore honest, and is a different act from a hook `allow` (which *would* skip the prompt).

**What the CLI flag is** (cli-reference `--permission-prompt-tool`): "Specify an MCP tool to
handle permission prompts in non-interactive mode. Pass the full name, such as
`mcp__<server>__<tool>`, of a tool on an MCP server that the run loads. Claude Code waits for that
tool's MCP server to connect before running the first turn." `--permission-prompts host|none`
(v2.1.259+): "With the default `host`, Claude Code sends them to the Agent SDK host or the
`--permission-prompt-tool` tool. Pass `none` when nobody can answer, and Claude Code denies them
instead." The headless page adds: with `none`, "Claude Code removes the tools that need an answer
from a person, such as `AskUserQuestion`", and denials appear as `permission_denied` system
messages and in the result's `permission_denials`.

**The MCP tool's payload** is *not* in the official pages fetched. Community implementations
agree on input `{tool_name, input, tool_use_id}` and a text-content result that is a JSON string
`{"behavior":"allow","updatedInput":{…}}` or `{"behavior":"deny","message":"…"}`
([anthropics/claude-code#1175](https://github.com/anthropics/claude-code/issues/1175),
[UnknownJoe796/claude-code-mcp-permission](https://github.com/UnknownJoe796/claude-code-mcp-permission),
[Mearman/agent-permissions#75](https://github.com/Mearman/agent-permissions/pull/75)). The SDK
`canUseTool` return shape is official (user-input page): `{behavior:"allow", updatedInput,
updatedPermissions}` / `{behavior:"deny", message, interrupt}`; "Before v2.1.207, Claude Code
rejected an allow result that omitted `updatedInput`". The stream-json `control_request
can_use_tool` wire format Tervin implements (`mod.rs:1055-1115`) is the SDK host transport; I
found no public reference page for that wire format (unverified beyond the tree).

**Hold time**: user-input page: "The callback can stay pending indefinitely. Execution remains
paused until your callback returns. If a user might take longer to respond than your process can
reasonably stay running, register a `PreToolUse` hook that returns the `defer` decision instead."
This confirms `mod.rs:1074-1080` (`wait: None`) and `docs/AGENTS.md:469-472`.

**Why Tervin's bridge is rarely consulted**: Tervin defaults to `--permission-mode auto`
(`mod.rs:391`). In auto mode "a classifier reviews actions … allowing or blocking each one it
reviews" (agent-sdk/permissions), and `canUseTool` is reached only for what nothing earlier
resolved: ask rules, `AskUserQuestion`, network-path reads (prompt comes to you), and — in a
`-p` auto run — critical-path `rm` is **denied without calling it** (permission-modes,
"Critical-path removals in each permission mode": `auto` … "Elsewhere, denies it"). In
`default`/`manual` mode with a host, every approval-needing call reaches the host. `claude -p`
runs start in Manual mode when nothing sets a mode (v2.1.302+, headless page); Tervin always sets
one.

**Permission modes** (permission-modes page): `default` (labelled Manual; `manual` alias
v2.1.200+), `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`. "Deny rules block in
every mode, including `bypassPermissions`." Auto mode's classifier "sees user messages, tool
calls other than read-only lookups … and your CLAUDE.md content. Tool results are stripped."
"Explicit ask rules still force a prompt." Repeated blocks pause auto mode and resume prompting.
`claude auto-mode defaults` prints the classifier rules as JSON (cli-reference).

**Plan mode and hook `allow`** (permissions page, "Hook approvals in plan mode"): "apart from
`ExitPlanMode`, your `PreToolUse` hook's `allow` has no effect on a file edit or another call
that isn't read-only."

**Mods can override a hook deny** (permissions page, "Precedence among rules, hooks, and mods";
plugins/mods/overview): a mod is "JavaScript or TypeScript event handlers" that "run inside
Claude Code"; its `tool.check` "gives its answer after the `PreToolUse` hooks have run". "With
neither managed settings nor a Team or Enterprise `/login` as the session's credential, the mod
can approve a call that a deny rule refuses or a `PreToolUse` hook blocked." Mods' hooks run in
`claude -p` ("Where mods run" table). Built-in mods (`cc-plugin-agents-md`, `cc-plugin-diff`,
`cc-plugin-sec-default`, `cc-plugin-telemetry`, …) are not stopped by `--bare`/`--safe-mode`.
→ Tervin's sentence "a refusal stops the action before it runs" (`mod.rs:858-862`) is true only
when no user-installed mod handles `tool.check` on a consumer login. The `system/init` event
lists loaded `plugins` and `plugin_errors` (headless page, "Fail CI when a plugin or MCP server
doesn't load"); the normalizer already parses `init` (`mod.rs:835`), so the honest form is
observable.

## 4. Strongest honest gate per channel (2.1.317)

| Channel | Can hold for a person | Fails | Can loosen? | Honest claim |
|---|---|---|---|---|
| PreToolUse hook, exit 2 / `deny` (what ships) | 3.5 s then deny-as-unanswered (`hooks.rs:75`) | **open** by default; **closed** with `onFailure:"block"` (v2.1.295+) | never (`allow` is never emitted) | "refused before it ran", subject to mods |
| PreToolUse hook, `ask` + reason (not used) | in `-p`, routes the prompt to the host = Tervin's `can_use_tool`, no deadline (inferred from "ask prompts the user" + `--permission-prompts host`; **not exercised live**) | as above | no | "Tervin asked for a person; the runtime brought the question back to Tervin" |
| PreToolUse hook, `defer` (not used) | indefinitely, across process death: turn ends, `stop_reason: tool_deferred`, resume with `--resume` + same host | n/a | no | single tool call per turn only; mode must be re-passed on resume |
| `can_use_tool` host reply (what ships) | indefinitely (`wait: None`) | the runtime waits; if Tervin dies the process is killed (`kill_on_drop`, `mod.rs:446`) | `allow` is the prompt's answer, not a skip | strongest; reached only after hooks/deny/ask/mode/allow, so seldom in `auto` |
| `PermissionRequest` hook (not used) | runs "alongside your host, and whichever decides first applies" | no decision ⇒ deny where no prompt can show | `allow` cannot beat a deny rule | an alternative host that needs no stream-json; redundant with the above |
| `--permission-prompt-tool` (not used) | indefinitely, via MCP | server must connect before turn 1 (`MCP_TIMEOUT` 30 s) | same as host | redundant with `can_use_tool`; useful only for a non-stream-json launch |
| `--permission-prompts none` (not used) | n/a | denies everything that would prompt | — | the unattended-factory setting; removes `AskUserQuestion` |

## 5. Plugin facts

Sources: https://code.claude.com/docs/en/plugins-reference (redirects to the manifest
reference), https://code.claude.com/docs/en/plugins/marketplace-reference,
https://code.claude.com/docs/en/plugins/cli-reference, https://code.claude.com/docs/en/plugins/loading,
https://code.claude.com/docs/en/skills, https://agentskills.io/specification.

- **Layout**: `.claude-plugin/plugin.json` (optional; `name` is the only required key),
  `skills/<name>/SKILL.md`, `commands/*.md` ("Prefer `skills/` for new plugins"), `agents/*.md`,
  `hooks/hooks.json` (wrapped in a top-level `"hooks"` key; a file without the wrapper fails to
  load), `.mcp.json`, `.lsp.json`, `output-styles/`, `workflows/*.js`, `themes/`,
  `monitors/monitors.json`, `bin/` (on the Bash tool's PATH while enabled), `settings.json`
  (`agent`, `subagentStatusLine` only). A root `CLAUDE.md` is not loaded as context.
- **plugin.json fields**: `name`, `displayName`, `version` (pins users until changed), `description`,
  `author{name,email,url}`, `homepage`, `repository`, `license`, `keywords`, `metadata`,
  `defaultEnabled`, `dependencies`, `settings`, `userConfig` (`type`
  string|number|boolean|directory|file, `title`, `description`, `required`, `default`, `options`,
  `multiple`, `sensitive`, `min`/`max`), `channels`, `skills`, `commands`, `agents`, `hooks`,
  `mcpServers`, `lspServers`, `outputStyles`, `workflows`, `experimental.{themes,monitors,evals}`,
  `types` (for a mod). Paths must start `./` and stay inside the root. `${CLAUDE_PLUGIN_ROOT}`
  (version dir, changes on update), `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/<id>/`,
  survives updates), `${CLAUDE_PROJECT_DIR}`; exported to hook processes with
  `CLAUDE_PLUGIN_OPTION_<KEY>`. Plugin hooks return the same `permissionDecision` as settings
  hooks; an `ask` prompt is labelled `[plugin:<name>]`.
- **marketplace.json** at `.claude-plugin/marketplace.json`: `name`, `owner{name}`, `plugins[]`
  required; entry `name` + `source` required; `source` is a relative path string (`./…`) or an
  object: `github{repo,ref,sha}`, `url{url,ref,sha}` (any git URL), `git-subdir{url,path,ref,sha}`,
  `npm{package,version,registry}` (no install scripts run), `archive{url,sha256}` (v2.1.224+),
  `command{command,timeout,mode}` (v2.1.229+). `strict` (default true) decides whether entry
  components merge with `plugin.json`. Marketplace *sources* in settings differ (`url` = direct
  file; `git`; `github{repo,ref,path,sparsePaths}`; `file`; `directory`; `settings`).
- **Add/install**: `claude plugin marketplace add <owner/repo | url | path>`, `claude plugin install
  <name>@<marketplace> --scope user|project|local`, `enable`/`disable`/`update`/`uninstall`
  (`--keep-data`), `validate [--strict --json]`, `init`, `tag`, `eval`, `test` (mods),
  `details`, `configure`, `prune`. Session-only: `--plugin-dir <path>` (repeatable; a folder of
  plugins loads each child) and `--plugin-url`. Enablement key `enabledPlugins` merges across
  `--add-dir`, user, project, local, `--settings` flag, managed (lowest→highest).
- **On disk** (loading page): `<root>/cache/<marketplace>/<plugin>/<version>/`, `data/<id>/`,
  `marketplaces/<name>/`, `synced/`, `installed_plugins.json`, `known_marketplaces.json`; root is
  `~/.claude/plugins` unless `CLAUDE_CODE_PLUGIN_CACHE_DIR`.
- **`claude plugin list --json`, run locally**: an array of 16 objects. Fields seen: `id`,
  `version`, `scope`, `enabled`, `installPath`, `installedAt`, `lastUpdated`, `projectEnabled`,
  plus `mcpServers` (on `unknot@quintinbotes`) and `readFromFolder`/`folderVersion` (on
  `stack@my-stack`, read in place from `~/Projects/claude-stack/plugins/stack`).
  Documented but absent here: `projectPath`, `errors`, `notes`, `errorDetails`, `noteDetails`,
  `hasUserConfig`, `dataDirSize`. Entries: `codex@openai-codex 1.0.6`, `graphify@pleaseai 1.0.0`,
  `muse@meta-muse-code 0.1.0`, `orbit@quintinbotes 0.2.2`, `ponytail@ponytail 5.1.0`,
  `pstack@pstack-claude 0.9.82`, `publish-guard@quintinbotes 0.1.2`,
  `pyright-lsp@claude-plugins-official 1.0.0`, `<a private plugin> 0.38.0`,
  `review-voice@review-voice 1.14.0`, `stack@my-stack 0.2.0`, `unknot@quintinbotes 0.3.3`
  (**enabled: false**, `mcpServers.unknot = node ${CLAUDE_PLUGIN_ROOT}/bin/unknot-mcp`), and four
  `scope: "synced"`: `code-review 1.0.1`, `productivity 1.3.1`, `product-management 1.2.0`,
  `engineering 1.2.0`. Every `installPath` is under `~/.claude-<third-profile>/plugins/`,
  so this machine's plugin root is `~/.claude-<third-profile>`, not `~/.claude` (cause not verified: either
  `CLAUDE_CONFIG_DIR` or `CLAUDE_CODE_PLUGIN_CACHE_DIR`; `claude auth status` would name
  `configDirectory` per cli-reference, not run).
- **Skills**: Claude Code "follow[s] the Agent Skills open standard". Spec (agentskills.io):
  `name` required, ≤64 chars, lowercase/digits/hyphens, must match the directory; `description`
  required, ≤1024; optional `license`, `compatibility` ≤500, `metadata` (string map),
  `allowed-tools` (experimental); `scripts/`, `references/`, `assets/`; progressive disclosure
  (metadata ~100 tokens at startup, body <5000 tokens recommended, keep SKILL.md under 500 lines);
  validate with `skills-ref validate`. Claude Code adds non-standard frontmatter:
  `disable-model-invocation`, `user-invocable`, `disallowed-tools`, `model`, `effort`,
  `context: fork` + `agent` + `background`, `hooks`, `paths`, `shell`, `argument-hint`,
  `arguments`, `when_to_use`; "ignores a field it doesn't recognize". "Custom commands have been
  merged into skills." Locations: enterprise, `~/.claude/skills`, `.claude/skills`, nested,
  plugin `skills/`; plugin skills are `/plugin:skill`. Substitutions: `$ARGUMENTS`,
  `$ARGUMENTS[N]`, `$N`, `$name`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`,
  `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}`, `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`.

## 6. Checkpointing / `/rewind`

Source: https://code.claude.com/docs/en/checkpointing (whole page).
- "Every prompt you send that starts a turn creates a new checkpoint"; snapshots kept for "the
  100 most recent checkpoints"; "saves checkpoints with the conversation, so you can still run
  `/rewind` after you resume"; snapshots deleted by the retention sweep "about 30 days after the
  session last saved one" (`cleanupPeriodDays`).
- Menu (`/rewind` or `Esc Esc` on empty input): Restore code and conversation; Restore
  conversation; Restore code; Summarize from here; Summarize up to here; Never mind. Code
  options appear only when tracked file changes exist.
- **Not covered**: "A file that only Bash commands changed isn't tracked" (once Claude's file
  tools edited a file, later Bash changes to *that* file are undone); subagent edits ("rewinding
  restores only the files Claude had already edited in your conversation") except a foreground
  forked skill; "Manual changes you make to files outside of Claude Code and edits from other
  concurrent sessions are normally not captured"; mid-turn queued messages have no checkpoint;
  symlinked and hard-linked paths are skipped ("Restored the code, but skipped N files");
  "Not a replacement for version control".
- The page describes an interactive menu only; no `-p`/stream-json control request for rewind is
  documented there (unverified whether one exists). Tervin's `spec-rewind.md` is a *view*
  rebuilt from recorded Block bytes, a different artefact from Claude Code's file snapshots; the
  two should not be presented as one capability.

## 7. Does Claude Code read AGENTS.md? (cite)

Source: https://code.claude.com/docs/en/memory, section "AGENTS.md" (persisted fetch lines
351-459). Verbatim: "Claude Code can read `AGENTS.md` as your project instructions … Reading
`AGENTS.md` directly requires Claude Code v2.1.277 or later." Default rule: "By default, Claude
reads `AGENTS.md` only when you have no `CLAUDE.md` in your working directory or above it."
Table: AGENTS.md and no CLAUDE.md/CLAUDE.local.md → reads AGENTS.md; AGENTS.md **and** a
CLAUDE.md or CLAUDE.local.md in cwd or above → "Your `CLAUDE.md` files only"; CLAUDE.md that
imports `@AGENTS.md` → both via the import. Setting `instructionFiles` under
`pluginConfigs["cc-plugin-agents-md@builtin"].options` ∈ `claude-md-or-agents-md` (default),
`claude-md-and-agents-md`, `claude-md`, `managed-only`; read from `~/.claude/settings.json`, a
`--settings` file, or managed settings, "and ignores it in project and local settings files".
"Not read: `AGENTS.local.md`, `AGENTS.override.md`, or anything under a `.agents/` directory."
The reader is a built-in mod, `cc-plugin-agents-md` (mods overview table), disable-able in
`/plugin`. `InstructionsLoaded` hooks "Don't fire" for an AGENTS.md read through the setting.

**Against the tree**: `instructions.rs:218-219` records `"Claude Code hardcodes CLAUDE.md /
AGENTS.md discovery (verified in 2.1.220)"` and `readership()` returns `Native` for
`K::Agents | K::ClaudeMd | K::ClaudeLocal` unconditionally (`:237-242`);
`claude_code_reads_agents_md_natively_so_tervin_must_not_inject_it` (`:798-815`) pins it, and
`docs/AGENTS.md:524-531` repeats it to the user. On 2.1.317 the answer is conditional: in a
project that has a `CLAUDE.md` in cwd or above (this repository does: `~/Projects/tervin/CLAUDE.md`,
with an untracked `AGENTS.md` beside it per `git status`), `AGENTS.md` is **not** in force by
default, and `.agents/` (also untracked here) is never read. Settings › Agents would therefore
report "the runtime reads it itself" for a file the runtime ignores — the exact failure the
module's header (`:16-18`) says it exists to prevent. The honest table needs: the version
(2.1.277+), the presence of a `CLAUDE.md`/`CLAUDE.local.md` at or above cwd, and the
`instructionFiles` option value; and `.agents/*` reported as ignored.

## 8. Other flags observed in `claude --help` on 2.1.317 (local output)

`--permission-mode` choices: `acceptEdits, auto, bypassPermissions, manual, dontAsk, plan`
(`manual` listed in place of `default`). `--bare`: "skip hooks (those defined in settings and by
installed plugins …) … Explicitly provide context via: … --settings …" — whether a `--settings`
hook survives `--bare` was not tested. `--restricted` (v2.1.248+): removes command-running tools,
loads only managed settings and `--settings`, refuses `bypassPermissions`. `--include-hook-events`
requires stream-json; some events never produce `hook_started`. `--replay-user-messages`,
`--setting-sources user,project,local`, `--strict-mcp-config`, `--plugin-dir`, `--plugin-url`
present.

## 9. What I could not verify

- The stream-json `control_request`/`control_response` wire format for `can_use_tool` and
  `initialize{capabilities.canUseTool}` has no public reference page I found; the tree's
  implementation is the evidence.
- That a PreToolUse `ask` in a `-p` run with a stream-json host routes to `can_use_tool` (table
  row 2) is inferred from three doc sentences, not exercised; `TERVIN_LIVE_CLAUDE=1` would settle it.
- Whether a `--settings`-supplied hook loads under `--bare`.
- Why this machine's plugin root is `~/.claude-<third-profile>`.
- Whether a non-interactive rewind exists.
- No agent, model call, build or write was performed in any repository; `claude --version`,
  `claude --help`, `claude plugin list --json`, `grep` and `git`-free reads only.
