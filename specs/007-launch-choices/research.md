# Research: Model and effort at every launch

Read on 2026-11-14 against the working tree of `v3-p4-models` (about 100 uncommitted paths).
Line numbers are as read that day. A builder re-reads by symbol before editing, because other
agents are editing `ui/`, `crates/rules-engine/` and `crates/tervin-app/src/commands.rs`.

## R1 Where each thing is now

| Symbol | Spec says | Tree says |
|---|---|---|
| `LaunchDraft` | `work.rs:3375-3384` | `crates/tervin-app/src/work.rs:3376-3387`; it also carries `preview_id` |
| `LaunchProfile` | not cited | `work.rs:3390-3401` |
| `LaunchPreview` | `work.rs:3413-3436` | `work.rs:3415-3439` |
| `PreparedLaunch` | `work.rs:3441-3457` | `work.rs:3441-3460`; holds the `draft` it was built from |
| `Launches::take` | not cited | `work.rs:3476-3496`; compares the whole draft with `!=`, so a new draft field is part of the ticket with no further code |
| `preview_launch` | not cited | `work.rs:3506`; pure of Tauri, takes the board, git, profiles and an options map |
| "Configured in this profile" row | `work.rs:3603-3612` | `work.rs:3606-3615` |
| model refusal | `work.rs:3684-3689` | `work.rs:3685-3692` |
| `config.model = view.model.clone()` | `work.rs:3934`, in `task_launch` | `work.rs:3937`, in `attempt_launch` (`:3809`); `task_launch` (`:4050`) only passes the closure |
| `Discovery` | `runtime.rs:68-80` | `crates/agent-runtime/src/runtime.rs:143-154` |
| `LaunchConfig.effort` | `runtime.rs:177` | `runtime.rs:251` |
| `LaunchChoice` | `runtime.rs:513-529` | `runtime.rs:615-633` |
| `LaunchOptions` | `runtime.rs:554-570` | `runtime.rs:657-674`, `Default` at `:682-691` |
| Codex `refresh_catalogue` | `codex/runtime.rs:70-81` | `crates/agent-runtime/src/codex/runtime.rs:79-90` |
| Codex `CATALOGUE_TIMEOUT` | `:87` | `:96` |
| Codex `effort_choices`, `parse_catalogue`, `read_catalogue` | `:132-147`, `:157-160`, `:172-195` | `:141-156`, `:158-179`, `:181` |
| Codex `discover` | `:275`, `:302-304` | `:282-343`; `locate` at `:284`, the catalogue note pushed at `:311-313` |
| Codex `launch_options` | not cited | `:349-374` |
| Codex exec effort argv | `:502-511`, test `:873` | `turn_args` `:540`, the override at `:564-573`, test `:983` |
| Codex failed-catalogue test | to be added | `a_failed_catalogue_refresh_explains_itself_and_removes_stale_choices` exists at `:1247` |
| Claude effort rows, `--effort` | `claude/mod.rs:128-137`, `:384-386` | `crates/agent-runtime/src/claude/mod.rs:131` onward, `:427` |
| Claude `discover` | `:624` | `:685-729`, `locate` at `:687` |
| ACP `model_selection` | `acp/mod.rs:239-242` | `crates/agent-runtime/src/acp/mod.rs:250` |
| ACP `launch_options` | `:563-568` | `:622-627` |
| ACP `discover` | `:583` | `:641-691`, `locate` at `:642` |
| local probe outcome arms | `local/mod.rs:643-682` | same lines; sentences at `:661`, `:667`, `:676` |
| local `launch_options` | `:774-793` | same lines |
| `ProbeOutcome` | not cited | `local/mod.rs:521-531` |
| `discover_generic` | `registry.rs:350-374` | `crates/agent-runtime/src/registry.rs:352-376`; `mod tests` at `:378` |
| `Located` | `binaries.rs:85-98` | `crates/tervin-core/src/binaries.rs:87-98`; `ABSENCE_NOT_ESTABLISHED` at `:112` |
| `AgentsOverview` | `commands.rs:3236-3266` | `crates/tervin-app/src/commands.rs:3322-3352` |
| `tiers` built | `commands.rs:3287-3290` | `commands.rs:3373-3376` |
| `config.effort` on `thread_start` | `commands.rs:4563` | `commands.rs:4671` |
| `api.ts` `Discovery`, `LaunchChoice`, `LaunchOptions`, `AgentsOverview` | `:644` | `ui/src/lib/api.ts:614-622`, `:637-650`, `:659-671`, `:673-691` |
| `api.ts` `ThreadStartRequest.effort` | `:2302` | `:2411` |
| `api.ts` launch types | `:5143-5170` | `LaunchDraft` `:5262-5271`, `LaunchProfile` `:5279-5289`, `LaunchPreview` `:5299-5322` |
| composer sends effort | `useComposer.ts:771` | `ui/src/surfaces/terminal/useComposer.ts:774` |
| `modelUnsupported` | `useComposer.ts:826-827` | `:829-830` |
| `hasModels` | `useComposer.ts:1112` | `:1115` |
| composer picker and reason | `Composer.tsx:257-276` | same lines |
| Thread effort picker | `ThreadPanel.tsx:1680-1690, 1725-1738` | `ui/src/components/ThreadPanel.tsx:1677-1785`; `effortsFor` at `:1714-1717`; the clear on model change at `:1740-1745` |
| `thread.effort.perModel` | `strings.ts:947-948` | `ui/src/lib/strings.ts:963` |
| Look again strings | `strings.ts:1655-1658` | `strings.ts:1700-1703` |
| `LookAgain` | `terminal.tsx:744-782` | same lines |
| Discovered runtimes | `agents.tsx:209-229` | `ui/src/surfaces/settings/agents.tsx:209-293`; a second "Looking for installed agents" at `:412` |
| store profile switch clears effort | `store.ts:6877` | `ui/src/lib/store.ts` near `:7111`; also `:6958` and `:6995` |
| AGENTS.md false paragraph | `docs/AGENTS.md:298-307` | `docs/AGENTS.md:314-324` |
| TODO items | `TODO.md:295-314` | `docs/superpowers/TODO.md:337-375` |

## R2 A Codex Board launch no longer spawns `codex exec`

Spec 027 landed (uncommitted) after this spec was written. `start()` in `codex/runtime.rs:390`
opens `codex app-server` first and uses `exec` only when `permission_mode` is `"exec"`
(`EXEC_MODE`, `:387`) or `initialize` is not answered (`:412-418`). On the app-server path the
effort travels as `thread/start` `config.model_reasoning_effort`
(`crates/agent-runtime/src/codex/app_server.rs:559-560`), not as `-c model_reasoning_effort=...`
in an argv. `ps -o args` shows `codex app-server` and no effort. No test in
`crates/agent-runtime/tests/codex_app_server.rs` asserts that the effort reaches the peer.
`turn/start` carries no effort in the tree, so the spec's assumption that it travels as
`turn/start.effort` is not what was built.

## R3 What `available` means differs per adapter, so `presence` cannot be derived from it

- Codex: `--version` exiting non-zero still gives `available: true` (`codex/runtime.rs:301-307`).
- Claude: the same case gives `available: false` (`claude/mod.rs:698-701`).
- Both withhold the `Located` note when a binary answered `--version` although the search did
  not resolve it (`codex/runtime.rs:320`, `claude/mod.rs:713`): a binary that answered is
  installed.
- ACP and generic: `available` is `path.is_some()` and nothing is spawned to decide it.
- Local: `Answered` with no model loaded gives `available: false` with a path
  (`local/mod.rs:659-665`).

So `presence` is: `Observed` when a spawn of the binary returned (any exit status) or the
endpoint answered; otherwise `Presence::from(&located)`; for an endpoint, from `ProbeOutcome`.
Never from `available` and never from a note.

## R4 The overview is re-read after discovery, and only `launch_options` is merged

`refreshAgents` (`ui/src/lib/store.ts:6967-7013`) reads `agents_overview`, then
`agents_discovery`, then `agents_overview` again and merges only `launch_options` from the second
read (`:7002-7008`). A sentence carried in `LaunchOptions.models_absent` therefore reaches the
composer after "Look again" with no store change. `model_selection` is static per adapter and
arrives with the first read.

## R5 Fixtures

- `Discovery` literals in the UI: `ui/src/lib/runtime-installed.test.ts:29`,
  `ui/src/surfaces/settings/settings.bridge.dom.test.tsx:119`,
  `ui/src/surfaces/settings/settings.lookagain.dom.test.tsx:28`,
  `ui/src/surfaces/settings/settings.addacp.dom.test.tsx:32`,
  `ui/src/surfaces/settings/usesettings.test.ts:51`. `pnpm typecheck` names any other.
- `AgentsOverview` literals: about thirty test files match `launch_options:` or `tiers:` under
  `ui/src`. `pnpm typecheck` is the enumeration.
- `crates/tervin-app/tests/task_launch.rs:71-94` builds the options map inside `preview_in`; a
  test that needs efforts needs a variant that takes the map.

## R6 The chip has its own test file

`ui/src/shell/agentchip.dom.test.tsx` holds `names_the_model_where_the_profile_names_one` (`:70`)
and `draws_no_model_at_all_for_a_profile_that_names_none` (`:76`). The spec places the new chip
test in `shell.dom.test.tsx`; the chip's own file is where its claims are.

## R7 Not found, and not looked for

- The design asset (`Tervin.dc.html`) line references in the spec's Design authority table were
  not re-read.
- `toolchain.rs:143-149` and `commands.rs:11309-11324` (triggers) were not re-read; neither is
  edited by this plan.
- No test can cheaply force `Located::Unproven` (a login shell that does not answer). The mapping
  is tested on the type; the end-to-end case is a manual step.
