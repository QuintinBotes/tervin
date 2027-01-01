# Research: Muse Code 1.4.20, as installed

**Superseded in part by R11**, which read 1.5.5 on 2026-12-26. R1 to R10 are what 1.4.20 answered.

**Read**: 2026-11-16, on this machine, by running the installed binary. Written by T001.
**Version**: `Muse Code 1.4.20 (1.4.20-R8619.1)`.

What was done, and what was not. Every command below ran with `MUSE_NO_AUTO_UPDATE=1`, so the
launcher made no update check. Nobody logged in. No model turn ran, no session was started, and
the person's Muse configuration and credentials were not read. The two protocol handshakes used
`--provider echo`, ran in an empty scratch directory, and ran under a seatbelt profile that denies
every outbound IP connection (`sandbox-exec -p '(version 1)(allow default)(deny network-outbound
(remote ip))'`), so nothing they did could leave the machine. Checked first:
`curl https://example.com` under the same profile failed to connect. The bytes were sent over a
real pipe by a Python driver that wrote each line, flushed it and recorded every byte that came
back.

## R1. The binary and its launcher

```
$ MUSE_NO_AUTO_UPDATE=1 ~/.local/bin/muse --version
Muse Code 1.4.20 (1.4.20-R8619.1)
```

The output is 34 bytes, one line ending in `\n`. Exit 0. It was recorded byte for
byte; 1.5.5's line replaced that fixture (R11).

`~/.local/bin/muse` is a bash launcher (`file`: "Bourne-Again shell script text executable"),
32,737 bytes. `muse-bin-1.4.20-R8619.1` beside it is 481,584,720 bytes and is dated 2026-11-14.
The launcher's `main` (lines 1071 to 1126, read as data) does three things:

- `exec "$binary" "$@"` at line 1123, so arguments and stdio pass through unchanged.
- At lines 1098 to 1111, when `MUSE_NO_AUTO_UPDATE` is not `1` and the last check is at least
  `MUSE_UPDATE_INTERVAL_SECONDS` old (default 3600, line 6), it runs `update_launcher` and
  `update_binary`, which use `curl`, in a detached background subshell. **Any spawn without the
  variable, `--version` included, can start a network fetch.** The plan already said so (point 7);
  the launcher confirms it.
- When no active binary is installed and the variable is `1`, it dies with "installed binary is
  missing; rerun the installer" (line 1092) rather than download one.

### The second `muse` on PATH

`/Applications/cmux.app/Contents/Resources/bin/muse` is another product's wrapper. Its line 2 is
`# cmux muse wrapper - installs cmux hooks and captures launch metadata.` Read as data, and never
run:

- It finds the real `muse` further down PATH and ends in `exec "$REAL_MUSE" "$@"` (line 153).
- It passes `--help`, `-h`, `--version` and `-V` through untouched (lines 76 to 83). **So
  `--version` prints the real Muse's line through the wrapper, and plan Q4's test ("register
  nothing when `--version` does not begin Muse Code") cannot tell the wrapper from Muse.** Only
  the resolved path can. Observed, not only read: in this session `command -v muse` answers the
  wrapper, and `the_discovery_note_carries_the_version_text_verbatim` resolved it there and read
  `Muse Code 1.4.20 (1.4.20-R8619.1)` through it.
- Its list of one-shot commands, which it runs without hooks, is `exec config export trace
  model-profile skills voice plugins sandbox schema serve session-message mcp auth login logout
  init help` (lines 85 to 93). `serve` is on that list. **`acp` is not.** Inside a cmux terminal
  (`CMUX_SURFACE_ID` set, the cmux socket answering, `CMUX_MUSE_HOOKS_DISABLED` not `1`),
  `muse acp` through the wrapper first runs `cmux hooks muse install --yes` (lines 139 to 146).
  Outside cmux it is a plain `exec`.

## R2. `muse --help`, verbatim

```
muse — interactive terminal coding agent

If no subcommand is given, options run the interactive TUI; pass a prompt to start
a session, or use a command below.

Usage: muse [OPTIONS] [PROMPT]
       muse [OPTIONS] <COMMAND>

Commands:
  resume           Resume a previous session (--last or <session-ref>)
  exec             Run one prompt non-interactively (headless)
  config           Validate enterprise configuration documents
  export           Export a session transcript to a file
  trace            Inspect a recorded session or run trace
  model-profile    Show what a model resolves to per knob and effort tier
  skills           List, inspect, enable, or disable skills
  voice            Transcribe an audio clip into text
  plugins          Validate and manage plugin bundles
  sandbox          Check or set up the OS sandbox
  schema           Export the MSP wire schema (JSON Schema or TypeScript)
  serve            Serve an MSP session host over stdio
  mxp              MXP execution protocol commands (serve an executor)
  attach           Attach this terminal to a live session (--stdio = MSP bridge)
  acp              Serve the Agent Client Protocol to an editor over stdio
  session-message  List or send cross-session messages
  sessions         List the sessions running on this machine
  mcp              Manage MCP servers and OAuth login
  auth             Store provider API credentials
  login            Log in to a provider
  logout           Remove stored provider credentials
  usage            Show your subscription allowance
  init             Scaffold agent config in this workspace

Options:
  -h, --help
          Print help
  -V, --version
          Print version
      --agents <JSON>
          Supply one ephemeral agent-definition overlay
      --provider <MODE>
          Startup provider: echo, meta, or local (default: meta)
      --preset <NAME>
          Run a built-in preset: native-basic, miniswe, empty, ac_orch,
          openai-apply-patch
      --model <MODEL>
          Model id for non-echo providers
      --contributor-mode <on|off>
          Per-run contributor mode override (this run only; never persisted)
  -c, --config <KEY=VALUE>
          Set one setting for this run (repeatable; values are JSON). Secrets
          only as whole-value ${VAR}; unknown or clashing keys refuse the run.
      --reasoning-effort <EFFORT>
          Meta reasoning effort: none|minimal|low|medium|high|xhigh|max|ultra
          (default: high; alias: --effort)
      --base-url <URL>
          Override the Meta provider base URL
      --image <PATH>
          Attach a local image file to the next submitted prompt
      --workspace <PATH>
          Register policy-gated workspace tools rooted at PATH
  -w, --worktree [<MODE>]
          Session Git worktree: off|create|existing; a bare -w means create
          (default: off)
      --worktree-base <REF>
          Base ref for --worktree create (default: HEAD)
      --worktree-existing <PATH>
          Existing worktree path for --worktree existing
      --parallel-tool-calls
          Enable Meta API parallel tool calls
      --no-parallel-tool-calls
          Disable Meta API parallel tool calls
      --subagent-worktree-isolation
          Compatibility flag; capability defaults on. Only an affirmative
          per-child request asks for isolation; omission stays shared. Requests
          may reject when capability, provider, or Git prerequisites are
          unavailable.
      --approval-mode <MODE>
          Tool approval mode: untrusted|on-request|never (default: on-request)
      --permission-profile <ID>
          Select a named permission profile for this session.
      --approval-judge <off|on>
          LLM approval judge for Prompt-bound calls (default: on)
      --no-session-log
          Do not persist session event logs to disk
      --echo-delay-ms <MS>
          Deterministic echo reply delay (echo provider only)

Safety (approval and the sandbox are ON by default):
      --yolo
          Disable approval and sandbox, trust this workspace, enable async
          questions (this run)
      --disable-request-user-input
          Withhold request_user_input for this run
      --trust-workspace
          Trust this workspace for this run (load its skills and rules); does
          not save trust
      --disable-approval
          Disable tool approval prompts for this workspace run
      --disable-sandbox
          Disable shell filesystem/network sandboxing for this run
      --sandbox-network <MODE>
          Sandbox network mode: restricted|enabled|proxy-only (default:
          proxy-only)
      --disable-write
          Disable non-shell workspace filesystem writes
      --disable-shell
          Disable workspace shell execution
      --enable-shell-tool
          Use the legacy shell tool instead of the managed platform shell

Run `muse <command> --help` for command-specific options.
```

Two things in it that the spec does not say. The top-level `--approval-mode` vocabulary
(`untrusted|on-request|never`) is not MSP's `ApprovalMode` (`allowAll | promptUnmatched |
onRequest | denyUnmatched`, R5), so the two must not be mapped onto each other by spelling. The LLM
approval judge defaults to **on** "for Prompt-bound calls". `serve` takes no `--approval-judge`
flag (R3), so under `serve` the judge follows the person's settings, which were not read.

## R3. `muse serve --help`, verbatim

```
muse serve — serve an MSP session host over stdio

Usage: muse serve [--provider <PROVIDER>] [--model <MODEL>] [--preset <PRESET>] [OPTIONS]

The client owns this process's stdin and stdout and is its only
connection, unless `--enable-attach` also opens a per-host attach
socket. Sandbox posture and session durability are constructed
here and apply to every session the host loads; neither is negotiable
over the wire. With `--listen` the same binary serves a multi-client
socket daemon instead, and each session narrows trust under the
ceiling. Approval mode is the other way round — it is selected
on the wire, so there is no approval flag here.

Options:
  -h, --help
          Print this help
      --no-session-log
          Use memory-only sessions
      --per-session
          Serve this connection from a fresh host of its own, which lists its
          sessions so other clients can attach to them (not with --listen,
          --join, --no-session-log or --trust-workspace)
  -c, --config <KEY=VALUE>
          Set one setting for this host (repeatable; values are JSON). Secrets
          only as whole-value ${VAR}; unknown or clashing keys refuse the run.

Provider selection (this process only; never rewrites settings):
      --preset <PRESET>
          Existing preset for this host (this process only; never rewrites
          settings)
      --provider <PROVIDER>
          Startup provider for this host: echo, meta, or local (default: from
          your settings, else meta)
      --model <MODEL>
          Model id for non-echo providers (default: your configured model, else
          the provider's default)
      --contributor-mode <on|off>
          Per-process contributor mode override (this host only; never
          persisted)
      --disable-request-user-input
          Withhold request_user_input from the main conversation of every served
          session (side chats keep it)

Sandbox posture (fixed for the host's lifetime):
      --disable-sandbox
          Disable shell filesystem/network sandboxing for this host
      --sandbox-network <MODE>
          Sandbox network mode (default: proxy-only)
      --disable-write
          Disable non-shell workspace filesystem writes
      --disable-shell
          Disable workspace shell execution
      --trust-workspace
          Load each session workspace's skills and rules

Socket daemon (multi-client; sessions choose trust per session):
      --listen [unix:<PATH>]
          Serve a multi-client socket daemon instead of the stdio host (bare:
          the well-known per-user-machine socket)
      --allow-workspace-trust
          Allow sessions on this daemon to choose workspace trust (socket-only:
          requires --listen; sessions default untrusted)
      --enable-attach
          Also serve attach clients on a per-host socket (stdio serve only; off
          unless the spawner asks, so the stdio client stays the only connection
          by default)
      --vacate-on-upgrade
          Opt this daemon spawn into vacating and draining when its executable
          is replaced by an upgrade (socket-only: requires --listen)
      --allow-session-posture
          Allow each session on this daemon to choose its own sandbox, network,
          writes, shell and workspace trust, up to what managed policy allows
          (socket-only: requires --listen; sessions default to this daemon's
          posture)
      --join
          Serve through this machine's session daemon when one runs, starting
          one when none does; otherwise serve in-process, as without --join
      --client-started
          Mark this daemon as started by an interactive client: it exits once it
          has no connection, no loaded session and no pending start
          (socket-only: requires --listen)

Examples:
  muse serve --provider meta
  muse serve --model <MODEL>
  muse serve --provider meta --model <MODEL>
  muse serve --preset native-basic
```

New since the spec's reading, and none of it used by this plan: `--per-session`, `--enable-attach`,
`--join` and the daemon flags. `--join` matters for one reason: without it, the stdio host is
in-process, which is what "one `muse serve` per Thread" assumes. Never pass it.

## R4. `muse acp --help`, verbatim, and its handshake

```
muse acp — serve the Agent Client Protocol (ACP v1) to an editor over stdio

Usage: muse acp [--provider <PROVIDER>] [--model <MODEL>] [OPTIONS]

The editor launches this process and owns its stdin and stdout, which carry
ACP messages only. Sandbox posture and session durability are constructed here
and apply to every session; approval mode is chosen per session with the
editor's mode selector, so there is no approval flag here.

Options:
  -h, --help
          Print this help
      --no-session-log
          Use memory-only sessions (no session load, resume or list)
  -c, --config <KEY=VALUE>
          Set one setting for this host (repeatable; values are JSON). Secrets
          only as whole-value ${VAR}; unknown or clashing keys refuse the run.

Provider selection (this process only; never rewrites settings):
      --preset <PRESET>
          Existing preset for this host (this process only; never rewrites
          settings)
      --provider <PROVIDER>
          Startup provider for this host: echo, meta, or local (default: from
          your settings, else meta)
      --model <MODEL>
          Model id for non-echo providers (default: your configured model, else
          the provider's default)
      --contributor-mode <on|off>
          Per-process contributor mode override (this host only; never
          persisted)
      --disable-request-user-input
          Withhold request_user_input from the main conversation of every served
          session (side chats keep it)

Sandbox posture (fixed for the host's lifetime):
      --disable-sandbox
          Disable shell filesystem/network sandboxing for this host
      --sandbox-network <MODE>
          Sandbox network mode (default: proxy-only)
      --disable-write
          Disable non-shell workspace filesystem writes
      --disable-shell
          Disable workspace shell execution
      --trust-workspace
          Load each session workspace's skills and rules
```

**The spec does not know this mode exists.** Sent over a real pipe to `muse acp --provider echo`:
the same `initialize` that `crates/agent-runtime/src/acp/mod.rs` sends, with
`ClientCapabilities::default()` written out:

```
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{"fs":{"readTextFile":true,"writeTextFile":true},"terminal":true}}}
```

Received, 460 bytes, one line; stderr empty; exit 0 when stdin closed:

```
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":true,"promptCapabilities":{"image":true,"audio":false,"embeddedContext":true},"mcpCapabilities":{"http":true,"sse":false},"sessionCapabilities":{"list":{},"resume":{},"additionalDirectories":{}}},"authMethods":[{"id":"muse-login","name":"Log in to Muse","description":"Sign in with a device code shown in your browser."}],"agentInfo":{"name":"muse","version":"1.4.20"}}}
```

It answers protocol version 1, which is what `AcpRuntime` asks for and the only version it
accepts. Tervin's existing ACP adapter would read this answer as a working agent that can load
sessions and take images, and would note the `muse-login` method without attempting it.

**Not observed**: `session/new`, so not the modes Muse offers over ACP, not which mode a session
starts in, and not whether Muse asks through `session/request_permission` or runs commands through
the `terminal/*` methods Tervin offers. Those three decide whether the ACP route is gated at all,
and each needs a session to be started on the person's configuration (Q5).

## R5. The MSP schema, exported offline

```
$ MUSE_NO_AUTO_UPDATE=1 muse schema generate-json-schema --out <scratch>/schema-stable
wrote manifest.json, msp.schema.json to <scratch>/schema-stable (stable surface)
```

`manifest.json` is `{"experimental": false, "schemaVersion": 1}`. `msp.schema.json` is 472.5 KB,
SHA-256 `70c917598a6df13762572ad15ab15d3380b11de93432ea16bcdcb6019dcaa110`, and its `description`
reads "Muse Session Protocol (MSP) v1 wire schema bundle, rendered from the tbh-protocol schema
model (spec 206). Generated; do not edit." It holds 75 methods, 47 notifications, 2 server-to-client
requests (`approval/request`, `userInput/request`), 39 error codes and 422 definitions. The export
is not committed; regenerate it with the command above to re-check.

Each fact in the spec's Context, against 1.4.20:

| Spec fact (read on 1.4.14) | 1.4.20 |
|---|---|
| `schemaVersion: 1` | Same. |
| fingerprint `sha256:c94c3d1f…` | **Moved**: `sha256:283b1b125dcc9172928fb5d6711a92a353796d030a7c186988ed527a13cf07f0` (from `initialize`, R6). |
| 70 methods, 45 notifications | **Moved**: 75 and 47. No 1.4.14 list was kept, so which ones are new is unknown. |
| Two server requests | Same: `approval/request`, `userInput/request`. |
| `ApprovalMode` closed: `allowAll`, `promptUnmatched`, `onRequest`, `denyUnmatched` | Same, `"x-msp-openness": "closed"`. |
| `SessionStartParams.approvalMode` is the start-time mode | Same; omitted or `null` selects "the server default". |
| `permissionProfile` on `session/start` | Same. An unknown id is refused `-32030` `permission_profile_unknown` before any durable byte. `permissionProfile/list` is still not a stable method. |
| `approval/request` is acknowledged with `{}` | Same: the result is `RequestReceipt`, an empty object that "acknowledges presentation only". An error answer or a dropped connection leaves the approval pending, re-issued on the next subscribe. |
| `approval/decide {commandId, sessionId, approvalId, choiceId, requirementId, feedback?}` | Same, all but `feedback` required. |
| `-32050` unknown approval, `-32052` choice not offered, `-32053` stale requirement | Same: `approvalNotFound`, `approvalChoiceInvalid`, `approvalRequirementStale`. New beside them: `-32051 approvalAlreadyResolved`, `-32054 approvalReviewerUnavailable`, `-32058 approvalBrokerUnavailable` (retryable), `-32059 approvalResolving`, `-32055` to `-32057` for user input. |
| `ApprovalChoice {choiceId, decision, scope, acceptsFeedback}` | Same, plus `label` (required) and `rulePreview`. `decision` is open: `approved`, `approvedForSession`, `approvedPolicyAmendment`, `denied`, `deniedPolicyAmendment`, `timedOut`, `abort`. `scope` is open: `once`, `session`, `localPersistent`. |
| Subject kinds | Open: "`shell \| fileAccess \| network \| unixSocket \| process \| tool \| computerUseTakeover`", and "Unknown kinds are rendered generically and never auto-approved by clients". `computerUseTakeover` is new to this plan. |
| `approval/resolved.resolvedBy`: `user \| policy \| llmJudge` | Same, and open. |
| `userInput/engaged` | Same: a client-to-server notification `{sessionId, userInputId}` that disarms a timed prompt's countdown. |
| `session/resume.pendingRequests` | Same, required. `history` defaults to `auto`. `lastTurn.reason` names `crash`, `crash_inferred`, `incomplete` and is "free display text: clients never branch on it". |
| `--provider echo` | Same (`echo, meta, or local`). |
| `--approval-judge` is not a `serve` flag | Same. |
| The exit-code table (0 to 5) | **Not re-observed.** Neither `serve --help` nor the schema states it. One observation: closing stdin ended the host with exit 0 and the stderr line `muse serve: exit reason recorded: stdin_closed`. |
| `inputTokens` vs `cachedTokens` (US3.3, T024) | `session/tokenUsage` now carries a server-derived `promptTokens`, "counted exactly once under the provider's cache convention (#8803)", and says clients "display and sum these and never re-derive the provider's cache convention". This bears on T024's question; it does not settle how it maps onto `CostSnapshot`'s four disjoint fields. |

## R6. The MSP handshake over a real pipe

`muse serve --provider echo`, network denied as above. Sent:

```
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"tervin","version":"0.0.0-probe"},"capabilities":{"userInputDialogs":true}}}
{"jsonrpc":"2.0","method":"initialized"}
{"jsonrpc":"2.0","id":2,"method":"model/list","params":{}}
```

Received, 2,019 bytes, two lines. The first is replaced by 1.5.5's (R11); the second is kept in
`crates/agent-runtime/tests/fixtures/muse_1.4.20/model_list.recv.jsonl`:

```
{"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"muse","version":"1.4.20"},"userAgent":"muse-build/1.4.20 (serve; macos-aarch64; build 44c2c7550706810d408d301d040ba5eeb5b9b850)","museHome":"<home>/.local/share/muse","platformFamily":"unix","platformOs":"macos","schema":{"version":1,"fingerprint":"sha256:283b1b125dcc9172928fb5d6711a92a353796d030a7c186988ed527a13cf07f0","experimentalFingerprint":"sha256:c2f9255c3e027d8c167a64f638429655f2121d5b28d7b5f6b5da437a99dbe57a"},"grantedCapabilities":[],"experimentalApi":false,"sessionDurability":"durable","sandboxAvailability":"unavailable"}}
{"jsonrpc":"2.0","id":2,"result":{"providerId":"meta","profileId":"tbh","source":"providerCatalog","models":[{"modelId":"muse-wonder-1.0","displayLabel":"muse-wonder-1.0","providerId":"meta","profileId":"tbh","releaseDate":"2026-10-12","description":null,"contextLimit":1007997,"outputLimit":128000,"cost":null,"isActive":false,"isDefault":true,"variants":"unknown"}, … four more rows of the same shape …]}}
```

The `initialized` notification drew no answer, as a notification should not. stderr was the one
line `muse serve: exit reason recorded: stdin_closed`, and the exit status 0.

What it settles:

- **`model/list` needs no session.** `ModelListParams.sessionId` is optional ("a client may list
  before it has a session"), and the host answered it after `initialize` alone. FR-005's
  "short-lived echo session" is therefore `initialize` plus `model/list`, with no `session/start`
  and nothing written to a session log.
- With the network denied, the echo host still returned the Meta provider's catalogue: five rows,
  `source: providerCatalog`, every `cost` `null` and every `variants` `"unknown"`. So on this
  install, US3.1's effort control is hidden for every model and no row carries a price.
- `sessionDurability` is `durable` without `--no-session-log`, as the spec assumed.
- `grantedCapabilities` is empty because none was requested. `userShell`, which US1.2's
  `userShell` items depend on, is a grantable capability and has to be requested by name.

What it does not settle:

- `sandboxAvailability` came back `unavailable` with no `sandboxUnavailableReason`. The host was
  running inside the seatbelt profile this probe put around it, and a process already in a seatbelt
  sandbox cannot apply another, so this is very likely the probe's doing and not the host's. The
  unwrapped value was not taken, because running the host without the wrapper would have let it
  reach the network. Spec 008 must not read this as the machine's answer.

## R7. What is still unobserved, and why

| Fact | Needs | Task |
|---|---|---|
| The gating `permissionProfile` id, and whether `:unrestricted` honours `promptUnmatched` | `session/start` on the person's configuration, then a real model turn that asks for a shell stage | T002 |
| Whether the echo provider ever issues a tool call | an echo `turn/start` after `session/start` | T002 |
| The modes `muse acp` offers, the one a session starts in, and whether it asks through `session/request_permission` | ACP `session/new` and a real model turn | Q5 |
| `sandboxAvailability` outside a wrapper | a host run with the network reachable | spec 008 |
| The exit-code table | Muse's own documentation, or a host made to fail each way | T005 |
| Whether `muse serve --provider echo`, run without the network denied, attempts a connection or starts anything from the person's Muse configuration | a host run with the network reachable and its connections and children watched | T023 (review round 1) |
| What happens to a timed question's countdown when `userInput/engaged` arrives after the prompt was drawn but before the person acted | a timed `userInput/request` from a real turn | T032 |

## R8. Three schema reads for the round 1 amendments

**Read**: 2026-11-16, after review round 1. The schema was exported again as in R5, under the
same network-denying seatbelt profile as R6, into an empty scratch directory; the SHA-256 of
`msp.schema.json` was `70c917598a6df13762572ad15ab15d3380b11de93432ea16bcdcb6019dcaa110`, the same
file R5 read. Read as data; nothing else was run.

- **`ApprovalSubject`** (`$defs.ApprovalSubject`): `access` is "`read` or `write` for
  `fileAccess`, `control` for `process`. Absent for other kinds." There is no delete access.
  `path` is, "for `fileAccess`, the path the tool asked to access, normalized by the host
  (workspace-relative inside the workspace)", and for `unixSocket` "the exact resolved socket
  path". `host`, `port` and `protocol` are `network`'s; `target` is `process`'s; `holder` (the
  session holding the Computer Use lock) is `computerUseTakeover`'s; `toolName` is present for
  every kind except `shell`; `command` is "Present when `kind` is `shell`" and is not in
  `required`, which holds `kind` alone.
- **A timed question**: `UserInputRequestParams.autoResolutionMs` is "the auto-resolution time
  per question ... a prompt nobody engages with settles as `timedOut` after this value times the
  number of questions." The settlement is the notification `userInput/settled`
  (`UserInputSettledParams`): `outcome`, `answers` ("empty for every other outcome" than
  `answered` and `interrupted`), and `decidedByCommandId`, "`null` when no command did, for
  example after a timeout". `UserInputOutcome` is open: `answered`, `cancelled`, `interrupted`,
  `clarified`, `timedOut`, `aborted`, "More values may be added". A late answer is refused `-32056
  userInputAlreadySettled`, and `UserInputSettlementSummary` is the "Winning terminal returned to
  a late user-input command".
- **`userInput/engaged`** (`UserInputEngagedParams`): "a fire-and-forget engagement note — the
  user started interacting with a timed prompt, so the host disarms that prompt's
  auto-resolution countdown. No result, no errors, no `commandId`, no ledger row."

## R9. An echo session on an empty configuration

**Read**: 2026-11-16, during the build, by running the installed binary. `muse serve --provider
echo` ran under the same network-denying seatbelt profile as R6, with `MUSE_NO_AUTO_UPDATE=1`,
in an empty temporary workspace, and with `XDG_CONFIG_HOME` and `XDG_DATA_HOME` pointed at empty
temporary directories. The binary reads both (its strings name them), and `initialize` answered
with `museHome` inside the temporary data directory, so **none of the person's Muse configuration,
saved rules, sessions or credentials was read or written**. This is not T002: no model ran, and
the configuration was Muse's built-in one, not the person's.

Sent: `initialize` (with `requestedCapabilities: ["userShell"]`), `initialized`, `session/start
{commandId, workspaceRoot, approvalMode: "promptUnmatched"}`, `turn/start` with one text part,
then `skill/list`, `hook/list`, `plugin/list` and `approval/listPending`, then stdin closed.
Received: 28 lines; the fixture is now 1.5.5's (R11). Exit 0, stderr
`muse serve: exit reason recorded: stdin_closed`.

What it settles:

- **An echo turn runs with no model and no network**: `turn/started`, an `agentMessage` item
  opened with empty text, one `item/delta` (`field: "text"`, `"echo: hello from the probe"`),
  `session/tokenUsage` with every counter `0` and `modelId: null`, the item completed with the
  whole text, `turn/completed {terminal: "completed"}`. The echo provider called no tool.
- Each turn also opened three `reminderChild` items (Muse's own skill, goal and verify reminders,
  each a child session) and a `turn/foregroundCompleted` naming the two that held the turn open.
- `session/start` answered `approvalMode: {mode: "promptUnmatched", source: "startup"}`, and a
  `session/approvalModeChanged` notification preceded the answer.
- `skill/list` answered bundled and plugin skills (`selector`, `displayName`, `description`,
  `source`); `hook/list`, `plugin/list` and `approval/listPending` answered empty.
- **Permission profiles on an empty configuration**: `session/start` with `permissionProfile`
  `:unrestricted`, `:read-only`, `:ask-me` and `:auto-review` was admitted; `:ask`, `:default`,
  `read-only` and `ask-me` were refused `-32030` (`permission_profile_unknown`), with a message
  that lists nothing. **Which of the four asks the client about an unmatched stage is not
  known**: that needs a tool call, which only a real model makes (T002).
- `PatchSummary.files` is a count of files, not a list of paths (schema, R5); the paths are behind
  `patchRef`, fetched with `item/readOutput`. A per-file `patch.applied` therefore cannot be drawn
  from the summary without inventing paths.

## R10. Reading the models on an empty configuration, timed

**Read**: 2026-11-16, during the build. `muse serve --provider echo` under the R6 seatbelt, on
an empty temporary configuration as in R9, sent `initialize`, `initialized` and `model/list`
and nothing else. Three starts answered `model/list` in 0.69 s, 0.29 s and 0.27 s from the
spawn, and exited 0.01 to 0.02 s after stdin closed. That is the measurement `MODELS_BUDGET`
(ten seconds) is argued from.

On an empty configuration the answer was `source: "bundledCatalog"` with **no models**; R6, on
the person's configuration, answered `providerCatalog` with five. So the catalogue depends on
the person's configuration, and a test on an empty one can show that the read finishes, not
what it reads; `launch_options_equal_model_list_by_model_id_with_efforts_from_variants` reads
R6's recorded bytes for that.

## R11. Muse Code 1.5.5

**Read**: 2026-12-26. `muse --version`: `Muse Code 1.5.5 (1.5.5-R11585.1)`. Nobody signed in, no
model turn ran, and the person's Muse configuration was not read. Each `muse serve` was
`--provider echo` only, under R6's seatbelt, with an environment built from nothing: an empty
temporary `HOME`, `XDG_CONFIG_HOME` and `XDG_DATA_HOME`, `MUSE_NO_AUTO_UPDATE=1`, no other
variable of the person's. The seatbelt was proven first: `curl` to a name, to `1.1.1.1` and to
`127.0.0.1` each failed to connect under it, and reached `1.1.1.1` without it. It refuses
connections to an IP address; a name lookup through the system's resolver is not one, so nothing
here says the host made none.

**The schema**, exported again (`muse schema generate-json-schema`): SHA-256
`505923a36cdfbeff1c6c5eafd27f99ebbf94a91664408021bf927f2908d905f5`, 75 methods, 47 notifications,
2 server requests, 427 definitions (422 before). The fingerprint a host reports is
`sha256:3021e84b1e324a9e5b68e24ad3434460aaee7c2c767f0bfe8fc862901f4b54d1`. New is
`compatibilityEpoch` (2), which the schema says is equal between versions that differ only by
additions; Tervin still compares the fingerprint, which is the stricter test. The params of every
method Tervin sends or answers are kept, resolved, in
`crates/agent-runtime/tests/fixtures/muse_1.5.5/msp.extract.json`, and `muse_session.rs` holds to
them every call it reads back from its peer. `initialized` and the bare receipts are not in it.

| What was read | 1.5.5 | What it changed here |
|---|---|---|
| `session/resume` | **Has no `approvalMode`. The host accepts one, ignores it and says nothing**: a session left in `allowAll`, resumed with `approvalMode: "promptUnmatched"`, answered `allowAll` | A gap in the gate. The adapter now sets the mode with `session/setApprovalMode` after every resume and hands the session over only when Muse answers `promptUnmatched`. A start whose answer names another mode is refused, one that names none is set the same way, and a session Muse later moves to another mode is ended (`resume.recv.jsonl`) |
| Unknown members in general | Not refused, on `session/start` either | Tests check what is sent against the extract, because the host will not |
| Approval vocabulary: modes, subject kinds, decisions, scopes, `resolvedBy`, error codes | Unchanged | Nothing |
| `ApprovalStage.resolution` | An object with `kind` (`unresolved`, `knownSafe`, `policyAllow`, `allowOnce`, `policyAmendment`; open) | The scripted requests carried a string; corrected |
| `--trust-workspace` | **Now also starts MCP servers.** A project's are in `.mcp.json` | T030's digest covers `.mcp.json` as well (spec US4.2) |
| Flags not refused before: `--per-session`, `--enable-attach`, `--allow-session-posture`, `--allow-workspace-trust`, `--sandbox-network`; `-c`/`--config` sets any one setting | Each can add a client, or loosen what the gate rests on | Refused on a spawn, with the eleven before them |
| An echo turn | One `reminderChild` item, where 1.4.20 sent three | `echo_turn.recv.jsonl` |

**The permission profiles**, from the experimental `permissionProfile/list`, which Tervin does not
use. Who reviews is the host's word:

| Profile | Host's description | Reviewer |
|---|---|---|
| `:ask-me` | Edits workspace and temporary files; requires approval for protected writes, new network targets, and other restricted actions. | human |
| `:read-only` | Reads files only. | human |
| `:auto-review` | Same access as Ask me; AI reviews eligible actions; trusted permission hooks may decide approval requests first. | autoReview |
| `:unrestricted` | No filesystem sandbox or approval prompts | none |

A session that names no profile starts on **`:auto-review`** on an empty configuration, so an AI
answers there and not a person: Tervin must always name one. `:ask-me` is the candidate for T002
and `:read-only` the second. **Neither is shown to gate**: "Edits workspace files" may mean a
command that writes in the workspace runs unasked, and only a real model asks for one.
`:ask`, `:default` and `:workspace-write` are refused (`-32030`).

**Token counts (T024)**: the schema calls `cachedTokens` "inside or beside `inputTokens`,
provider-convention-dependent", and `promptTokens` "counted exactly once". So `promptTokens` minus
`cachedTokens` may be the disjoint figure whatever the convention. One real turn settles it.

**Not read**: the model rows. An empty configuration answers `bundledCatalog` with no models, as
in R10, so the five rows the tests read are still 1.4.20's.

Fixtures under `muse_1.5.5/` are the host's bytes with the temporary path written `/probe` and
every UUID renumbered.

## R12. The live run, 2026-12-29

Muse 1.5.5 (`1.5.5-R11585.1`), model `muse-spark-1.3`, by `live-run.md`'s command.

- **The gate.** On `:ask-me`: `requests 1, the command itself Credited, the file exists false, bridge
  Supported`. `approval/request` came with `judgeEscalated false`, then `approval/resolved` with
  `resolvedBy "user" decision "abort"`, and the turn ended `completed`. No judge settled first.
- **The judge (T045).** The answer to "who settled first" is Tervin, once, with the test's own refuse-everything
  answer, which Muse records as `user`; no person was at the keyboard. No `approval/reviewing` and no
  `resolvedBy "llmJudge"` came before it. One request on one profile does not show that the
  judge never settles one, so the Thread panel says both, and a judge's resolution is still drawn as Muse's.
- **A first run hung, and that was Tervin's fault.** For a `shell` subject 1.5.5 offers `allow_once`,
  `allow_local_prefix` and `abort` (label "Reject", scope `once`, `acceptsFeedback`), and no `denied`.
  Tervin sent only `denied`, so its refusal had nothing to send and the request stayed open. It now
  sends `abort` for `once` where no `denied` is offered:
  `a_reject_offered_only_as_abort_is_sent_and_never_for_an_allowance`.
- **Tokens.** `inputTokens includes cachedTokens`: 38067 with 37873 cached, `promptTokens` 38067.
- **Skills.** `tervin-probe` was absent on an untrusted host and present on a trusted one.

## R13. Two more live runs, 2026-12-29

Muse Code 1.5.5, `muse-spark-1.3`, profile `:ask-me`, empty temporary workspaces. Tests in
`crates/agent-runtime/tests/muse_session.rs`, behind `TERVIN_LIVE_MUSE=1`.

- **Stopping.** `stopping_the_real_host_in_the_middle_of_a_command_ends_the_command_too`: a script Tervin
  allowed started one `sleep` in the background and one in the foreground. Closing stdin ended `muse serve`,
  reaped after 0.17 s, and neither `sleep` was left. So `observed_termination` is Supported and the Board
  launches on Muse. A command that detaches itself from its session was not tried.
- Muse's own policy refuses a command that holds `&`, after both of its stages were allowed.
- **Trust.** `the_real_host_loads_a_projects_rules_only_where_they_were_agreed_to`: a code word in `AGENTS.md`
  was unknown to the model without `--trust-workspace` and known with it. Hooks and MCP servers were not tried.

## R14. `muse acp` with a real model, 2026-12-31

Muse Code 1.5.5 (`1.5.5-R11585.1`), model `muse-spark-1.3`, an empty temporary Git repository, driven by a script
that speaks ACP version 1 and refuses whatever it is asked.

- **Modes.** `session/new` offers `allowAll`, `promptUnmatched`, `onRequest` (the one it starts in) and `denyUnmatched`.
- **It never asked.** Told to run `touch made-by-muse.txt` in `promptUnmatched` and in `onRequest`, it ran the command
  and sent no `session/request_permission`; the file was there. Told to fetch a page with `curl` in `promptUnmatched`,
  the command failed and it sent none either. Three turns of three.
- So over ACP Tervin would see a Muse command and could not stop it, while the adapter Tervin has gates the same
  commands (R12). `muse-acp` is not added (T044). Not tried: `denyUnmatched`, and a permission rule of the person's own.
