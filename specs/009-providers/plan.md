# Implementation Plan: Model providers and keys

**Branch**: `009-providers` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/009-providers/spec.md`, reconciled against the tree
on `v3-p4-models` in [research.md](research.md).

## Summary

Settings gains a Model providers panel in place of the absence it draws today. Five rows,
Anthropic, OpenAI, Google, Meta and Local, each naming the runtimes that serve it, whether its
key variable is set, whether its CLI is installed, and, after the user presses a button that
names the host and the variable first, what one `GET /v1/models` answered.

Technical approach: a new table module `crates/agent-runtime/src/models.rs` maps runtime ids to
providers and holds the one function that sends a provider request. A new
`crates/tervin-app/src/providers.rs` composes the rows and runs a test; two thin commands in
`commands.rs` expose it. `Discovery` gains one optional structured field so the Local row can be
drawn from what the probe established instead of from its prose. `tervin_core::binaries` gains
one function that reads a named variable through the login shell. Nothing is stored: no schema,
no file, no Keychain.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript, React 19.

**Primary Dependencies**: `reqwest` 0.12 with `rustls-tls` (already in
`crates/agent-runtime/Cargo.toml:37`), `tokio`, `serde`, `chrono` (already in both crates). No
new dependency.

**Storage**: none. No SQLite schema change in `block-engine` or `tervin-work`. No new file under
`config_dir()`.

**Testing**: `cargo test --workspace --no-fail-fast`; hand-written HTTP servers on loopback
ports over real sockets (shape of `nothing_leaves_this_machine.rs:889` `recorder`); real
`/bin/sh` as the login shell with `HOME` pointed at a temporary directory; live provider and CLI
calls behind `TERVIN_LIVE_PROVIDERS=1`, skipped by default; `pnpm exec vitest run --maxWorkers=4`
for the dom tests and the consistency tests.

**Target Platform**: macOS.

**Project Type**: desktop app (Tauri host, Rust crates, React UI).

**Performance Goals**: `providers_status` sends nothing and spawns nothing: it reads the host's
discovery cache (filled by `agents_discovery`), `binaries::locate_cached` (which never starts a
login shell), and `std::env::var_os`. (Round 1: the earlier sentence, "reads the discovery the
window already has, `locate` (cached)", was not true of the tree; see amendment 1.) A test is one
request inside `PROBE_TIMEOUT` (1500 ms) for the whole exchange, body included, or one CLI verb
inside the same budget. The login shell is asked only on a press, never at mount, because it can
take up to `LOGIN_PATH_TIMEOUT` (10 s).

**Constraints**: the honesty rule (pills and sentences below); the consent rule (the button
names the host and the variable before anything is sent); SECURITY.md (every outbound site
listed, nothing sent the user did not attach); the secret rules in the next section.

**Scale/Scope**: two new Rust modules (est. 250 and 300 lines with unit tests), two new
integration test files, one new UI component with its hook and dom test, edits to 9 existing
Rust and TypeScript files and 5 documents.

## Where a key lives, and what proves it

A key is the value of an environment variable. It starts in one of three places:

1. Tervin's own process environment, where the user's launch put it.
2. The user's login shell, read through a pipe for one request when (1) has nothing.
3. One `LocalModelRuntime`'s memory, for a key typed into Add a model endpoint, until the window
   closes (built already: `registry.rs:174`).

Round 1 corrected this section, which said "three places and no fourth" and "held nowhere". A key
read for a test passes through the shell's memory, a pipe, a `String`, a header map, and
reqwest's and rustls's buffers, none of them zeroised. What is promised is **no persistence, no
IPC, no log**, no cache between presses, and no destination but the row's one host. Nothing says
the memory is scrubbed.

| Rule | How it is held | Test (file) |
|---|---|---|
| Never written to a plain file | No code path in `models.rs` or `providers.rs` opens a file for writing; the login-shell read returns a `String` that is passed to one request and dropped | `a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere`, `a_key_typed_into_the_app_is_in_no_file_under_the_config_dir` (`crates/tervin-app/tests/providers.rs`, `HOME` redirected, every file under `config_dir()` scanned for a sentinel value) |
| Never logged | `models.rs` and `providers.rs` contain no log or print macro at all; a failure reason is passed through `identify::without_credentials` and built from the status, never from the request | `nothing_in_the_provider_path_can_print_a_key` (source scan, `crates/tervin-app/tests/providers.rs`); `the_reason_a_test_failed_never_contains_the_key` (`crates/agent-runtime/tests/providers.rs`) |
| Never sent to the webview | The wire types hold a variable's name, a `set` flag and where it was found; no field is filled from a value. The CLI's output does not cross either | `the_status_wire_type_has_no_field_a_key_could_sit_in`, `the_test_result_wire_type_has_no_field_a_key_could_sit_in`, `the_cli_s_own_output_is_not_forwarded_to_the_window` (`crates/tervin-app/tests/providers.rs`, sentinel value in the environment, serialized JSON searched for it) |
| Never sent anywhere but its provider | `provider_test` takes a provider id and nothing else; host, path, header and variable come from one `Provider` row; the client follows no redirect | `a_test_connection_sends_the_key_as_a_header_and_nothing_else`, `a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named`, `the_key_of_one_provider_is_not_sent_to_another_provider_s_host` (`crates/agent-runtime/tests/providers.rs`, two hand-written servers); `a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent` (`crates/tervin-app/tests/providers.rs`) |
| Never in a process's argv | The login shell is handed the variable's name; the value comes back on stdout. The name is checked as an identifier before any shell runs | `the_login_shell_is_handed_the_name_and_never_a_value`, `a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs` (`crates/tervin-core/src/binaries.rs`) |

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | `Connected` and `Signed in` exist only in the window that received the reply, with its time. A 401 is "Could not establish", never "No key". `Unproven` is "could not check", never "not found". No capability row is added or raised: a pill is not a capability, and nothing here marks anything `Supported`. |
| II Real-thing testing | Pass | Real sockets, real `/bin/sh`, real temporary `HOME`; the request function is never mocked. A stand-in script is used for the provider CLIs, which are external; the installed binaries are driven behind `TERVIN_LIVE_PROVIDERS=1`. |
| III Consent | Pass | No request at mount. One request per press, to the host on the button, carrying the variable on the button, with no body. |
| IV Gate integrity | Pass with required review | Two new IPC commands, a reshaped `agents_discovery` return, and a path that carries a secret. T005 writes the review gate and requests an adversarial Codex review; every `[REVIEW]` task waits for it. |
| V Out-of-process | Pass | The CLIs stay child processes; their credentials are not read. |
| VI Host neutrality | Pass | Provider knowledge is one table in `agent-runtime`; `tervin-app` reads it. |
| VII One list | Pass | One provider table; the UI draws what the host returns and declares no list of its own. |
| VIII Smallest change | Pass | Reuses `ProbeOutcome`, `identify::without_credentials`, `locate`, `run_briefly_for_status`, `LookAgain`, `AddLocalModel`, Glow's `Pill`, `Panel` and `Button`. No new crate, dependency, schema or stored state. |

## Spec claims checked against the tree

Verified as the spec states them (lines as read on 2026-11-14): the name-not-value rule in
`profile.rs` and `local/mod.rs`; the nine loopback addresses; `PROBE_TIMEOUT`,
`CONCURRENT_PROBES`; the three `ProbeOutcome` arms and their sentences; `is_model_endpoint_id`
(`local/mod.rs:277`); the absence at `useSettings.ts:109-117`; no `models.rs`; no request to a
provider host; no `muse` runtime; `GENERIC_AGENTS` (`registry.rs:86-120`); the `OUTBOUND` list
and its hand-written recorder; the no-Keychain sentences in `macos.rs`, SECURITY.md and
`docs/AGENTS.md`.

Found false or drifted, each with what the plan does (detail in research.md R2):

1. `copilot-acp` and `claude-code-acp` are registered and unplaced by the spec.
   `claude-code-acp` is placed under Anthropic and `copilot-acp` in `OWN_CONFIGURATION`. Open
   question Q4.
2. `Discovery` carries no `ProbeOutcome`. T006 adds `Discovery.endpoint`.
3. No login shell query for a variable exists. T009 adds `login_env_var`.
4. OpenAI through `local/mod.rs` would falsify SECURITY.md's row. All provider requests go
   through `models.rs`, a new `OUTBOUND` site (the tenth: round 1 counted nine today).
5. Redirects are unaddressed. The client follows none.
6. `ipc.registered.test.ts` sees only `commands::` and `work::`. The commands are thin wrappers
   in `commands.rs`.
7. Spec 016's stacked page does not exist. The panel is a branch in the current
   `SettingsSurface.tsx`.
8. Four more places count the absences as five. They move with T008.
9. Line references moved; the current ones are in research.md R1 and R2.9.

## Story status

| Story | State | Evidence |
|---|---|---|
| US1 provider table and rows | Unbuilt | no `models.rs`; `useSettings.ts:109-117` absence |
| US2 a key is a name | Partly built | names on disk, `missing_secrets`, unset-variable sentence, typed key kept from `agents.toml` are built (research.md R1). Presence per provider, the login-shell read, Test, the CLI status form and the config-dir-wide scan are unbuilt |
| US3 Local row | Partly built | the probe, the three outcomes, identification, Look again and the Add form are built and drawn under Advanced, Agents. The designed sentence, the pill and the structured outcome are unbuilt |

Nothing in this plan rebuilds the built parts. `local/mod.rs` changes by one field assignment
in `discover` and no line of `probe`.

## Design

### `crates/agent-runtime/src/models.rs`

```text
ProviderId      Anthropic | OpenAi | Google | Meta | Local          (serde lowercase: openai)
Provider        { id, name, variable: Option<&'static str>, cli: Option<&'static str>,
                  status_verb: Option<&'static [&'static str]>, route: Option<ModelsRoute> }
ModelsRoute     { host: &'static str, path: &'static str, auth: KeyHeader, shape: ListShape }
KeyHeader       XApiKey { version: &'static str } | Bearer | GoogApiKey
ListShape       Anthropic | OpenAi | Google      (Round 1: one decoder per route)
PROVIDERS       [Provider; 5], in the panel's order
OWN_CONFIGURATION  ["aider", "opencode", "cursor-agent", "copilot-acp"]
provider_of(runtime_id) -> Option<ProviderId>
request_models(url: &str, route: &ModelsRoute, key: &str) -> ModelsReply
ModelsReply     Listed { models: usize, more: bool } | Refused | Undecided(String)
```

Round 1: `ProviderId` serialises `lowercase` (`openai`), as built in `4e91de2` on
`wave-1-providers`; `KeyHeader::GoogApiKey` is the arm the owner's T016 answer added.

`provider_of`: `claude-code` and `claude-code-acp` are Anthropic; `codex` is OpenAI;
`gemini-acp` and `gemini` are Google; `muse` is Meta; anything `is_model_endpoint_id` accepts is
Local; everything else is `None`. `None` is legitimate only for `OWN_CONFIGURATION` and for an
id ending `-acp` that `known_acp_agents()` does not list, which is a user-added agent.

`request_models` is the only network call this feature adds. `GET`, no body, `PROBE_TIMEOUT`
for the whole exchange, a client built with `redirect::Policy::none()` and `.no_proxy()`, the
body capped at 1 MiB, and (Round 1) the reply read by the route's own decoder rather than
`parse_model_list`, which cannot tell an empty list from a body that is not a list. A
non-success status is reported from the status alone; the body is not read. It takes the full
URL so a test can point it at a loopback server; production callers build the URL from the table
and nothing else.

Rows: Anthropic (`ANTHROPIC_API_KEY`, `claude`, `auth status --json`, `api.anthropic.com`
`/v1/models`, `x-api-key` with `anthropic-version`); OpenAI (`OPENAI_API_KEY`, `codex`,
`login status`, `api.openai.com` `/v1/models`, bearer); Google (`GEMINI_API_KEY` by the owner's
T016 answer, `gemini`, no status verb, `generativelanguage.googleapis.com` `/v1beta/models`,
`x-goog-api-key`, all from Google's public reference and unobserved from this machine); Meta (`META_API_KEY`, `muse`, `usage --json`, no
route); Local (none of the four).

### `Discovery.endpoint`

```text
EndpointObservation { models: usize, product: Option<String>,
                      unset_key_variable: Option<String> }
Discovery.endpoint: Option<EndpointObservation>   // serde default, skipped when None
```

Set only by `LocalModelRuntime::discover`, from the `ProbeOutcome` it already holds. Every other
adapter leaves it `None`. Round 1: `outcome` and `reason` are gone. Spec 007's
`Discovery.presence` is the three-way answer and carries the reason, so T006 lands after 007's
T023.

### `crates/tervin-app/src/providers.rs` and the wire

```text
providers_status() -> ProvidersStatus {
  rows: Vec<ProviderRow { provider: ProviderId, name, runtimes: Vec<String>,
        variable: Option<{ name, set: bool, named_by: Vec<String> }>,
        cli: Option<{ binary, located: Option<Located> }>,   // None: login PATH not read yet
        tests: Vec<"request" { host, path, variable } | "cli" { command }>,
        endpoints: Vec<{ runtime_id, name, address: Option<String>, presence, observation }> }>,
  own_configuration: Vec<String>,  // display names of registered agents with no provider
  discovered_at: Option<String>    // when the cached discovery was taken
}
provider_test(provider_id: ProviderId, action: "request" | "cli_status") -> TestResult {
  kind: "request" | "cli", outcome: "answered" | "refused" | "undecided" | "signed_in" |
  "not_signed_in" | "variable_unset" | "variable_unusable" | "could_not_check",
  models: usize, more: bool,
  reason: Option<String>, from: Option<"tervin" | "login_shell">, checked_at: String }
```

`variable.set` at status time is Tervin's own environment only. `provider_test` with `request`
resolves in order: Tervin's environment, then `login_env_var`; a login shell that did not answer
is `could_not_check` with the reason, never `variable_unset`; a value that cannot be a key
(empty, more than one line, a control character, over 4096 bytes) is `variable_unusable` and
nothing is sent. `tests` on a row is what its buttons will do, decided by the host so the label
and the act cannot differ: a `request` plan when the provider has a route and a variable, a `cli`
plan when it has a CLI with a status verb and the CLI was located. Round 1: the window selects
between them with the closed `action` argument, which the host validates against the row; the
earlier "the window offers the CLI form after `variable_unset`" could not reach the CLI, because
the host chose the request again for the same provider id. Presence in the login shell is unknown
until a press, so the request label says where the value may be read from; see Q5.

### The panel

`ui/src/surfaces/settings/providers.tsx` draws; `useProviders.ts` decides every string and pill.
Pills: `Connected`, `Signed in`, `Partial`, `Not reached`, `No key`, `Not tested`,
`Nothing answering`. None glows or animates. The last test result per provider is hook state.
`LookAgain` and `AddLocalModel` are rendered here and no longer in `AgentsSection`; the
discovered rows whose `endpoint` is set are drawn under the Local row and leave the Discovered
runtimes list, which keeps the agents.

## Review gate

Required before any `[REVIEW]` task (CLAUDE.md, repository-specific agent policy; spec FR-003):

- IPC surface: new `providers_status`, new `provider_test`; reshaped return of
  `agents_discovery` (`Discovery.endpoint`).
- Secret path: `login_env_var`, `request_models`, the resolution in `providers.rs`.

Not touched, so not reviewed: the rules engine's policy, approvals and audit; the Ledger's seal;
any SQLite schema; the shell-integration hooks. `login_env_var` runs the user's login shell with
a fixed probe, as `search_path_from` does, and installs or changes no hook.

T005 writes `specs/009-providers/review-gate.md` from the Design section and the secret table
above, plus the threat list (a hostile `$SHELL` rc file printing a marker line; a proxy in the
environment; a redirect; a provider answering 200 with a non-list body; a variable name typed by
a user reaching the shell probe), and requests the adversarial Codex review. Findings are
recorded in that file with the disposition of each.

### Round 1 amendments (2026-11-15)

Round 1 returned NO-GO (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`) and ruled
that nothing needs an architectural change. `review-gate.md`'s "Round 1 findings and answers"
maps each finding to one of these:

1. **Status spawns and sends nothing, by construction.** `AppState` keeps the last discovery,
   written by `agents_discovery` (last-started wins); `providers_status` reads it and never
   calls `discover_snapshot`. CLI presence comes from a new `binaries::locate_cached`, which never
   starts a login shell. A test in its own binary proves it against a real shell with a side
   effect (new T023).
2. **One description of an endpoint probe.** `Discovery.presence` (spec 007) stays;
   `EndpointObservation.outcome` and `.reason` go. T006 lands after 007's T023.
3. **The login-shell read is framed whole.** A fresh marker per call, presence said with
   `${NAME+set}`, nushell's `$env.NAME?`, the record taken between exactly two markers, and a
   value that is empty, multi-line, holds a control character or is over 4096 bytes reported as
   unusable without being quoted. It guards against accidental output; a hostile rc file controls
   its own shell and nothing claims otherwise.
4. **Each provider's reply is decoded by its own shape**, with an empty list a success, a
   continuation counted as "in this reply", and no proxy used.
5. **The CLI fallback is a closed action**, `request` or `cli_status`, validated against the row.
6. **Bounds**: one deadline and a 64 KiB cap for the shell and the CLI
   (`binaries::run_briefly_bounded`), `PROBE_TIMEOUT` and 1 MiB for the HTTP reply.
7. **The count is ten**, with the test's numeral array, SECURITY.md's two counts and the three
   hosts moving in one commit.
8. **The memory wording** is "no persistence, no IPC, no log", not "held nowhere".

### Round 2 amendments (2026-11-16)

Round 2 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`) and ruled
every correction to be within the existing architecture. `review-gate.md`'s "Round 2 findings and
answers" maps each finding to one of these:

1. **No step of `provider_test` can start the PATH probe.** The CLI is resolved by
   `locate_cached` and run by `run_briefly_bounded` under one 1500 ms deadline, never by
   `spawn_name`; a source scan and the own-binary status test hold it.
2. **`locate_cached` takes a deadline.** It polls the `LOGIN_PATH` lock with `try_lock` until the
   caller's deadline and answers "could not check while PATH discovery is in flight" rather than
   waiting behind a probe that can hold it for twenty seconds. Status passes 250 ms.
3. **Fish gets its own probe**, `set -q` and fish's `if`, with the same complete-value framing and
   real-fish tests that return early where fish is absent.
4. **Google's decoder** requires a non-empty `<id>` in `models/<id>`, and reads an object whose
   only key is `nextPageToken` as an empty page with a continuation, while still refusing an
   error-shaped object.
5. **A cached address is displayed only after spec 007's corrected origin** (the request parser's
   origin) has landed.

### Round 3 amendments (2026-11-16)

Round 3 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`) on two points
and ruled that neither needs an architectural change. `review-gate.md`'s "Round 3 findings and
answers" maps each to one of these:

1. **`locate_cached`'s deadline covers the whole lookup.** The lock, the snapshot and
   `locate_with`'s filesystem calls run on a worker thread; the caller waits for its answer only
   until the deadline and then answers "could not check in time", a reason that claims no cause.
   A late answer goes into a closed channel and starts nothing; `run_briefly_bounded` spawns
   nothing once its deadline has passed. At most eight workers are alive at once. Spec 008's probe
   uses the same function, so this is the fix for both.
2. **The cached address waits on 007's round 3 helper**, which prints an origin only for `http`
   and `https`; a `blob:` URL is "the configured address".

### As built (2026-11-16)

Where the build departed from the text above, each inside the gate's architecture:

1. `providers::status` also takes the registered runtimes, because a row's runtimes are the
   registry's and have to be listed before the first discovery returns.
2. `test_with` takes the CLI lookup as well and hands the `cli_status` action to `cli_status`, so
   one production body (`providers::test`) serves both actions and is what the own-binary
   no-spawn test drives. `provider_test` takes no `State`, since it reads nothing on `AppState`.
3. The CLI verdicts are those research.md R4.1 recorded: Codex and Muse exit 1 for "not signed in"
   and for any other failure alike, with the words on stderr, so their exit 1 is "could not check".
4. `CLI_DEADLINE` (1500 ms) was not enough for `muse usage --json` on this machine (R4.2). It
   was raised to 3000 ms on 2026-11-16, twice the slowest observation, and the gate's text with it.
5. A refused endpoint carries no address on the wire, so the Local sentence names it by its label
   ("Not answering: Ollama."), not the design's "Ollama not answering on 11434"; a Local row
   where none answered and one could not be read is `Not reached`, not `Nothing answering`.
6. The Local row is dated by `ProvidersStatus.discovered_at`, because spec 007 FR-004 landed
   before T019; no arrival time is kept in the window.
7. The panel is drawn with this branch's setting-row geometry, not the design's section box,
   because the redesign (PR #193) is not on this branch.

## Consistency tests this feature moves

| Test | What must move in the same commit |
|---|---|
| `docs.cratemap.test.ts` | `docs/ARCHITECTURE.md` names `agent-runtime/src/models.rs` (T001) and `tervin-app/src/providers.rs` (T007) |
| `ipc.registered.test.ts` | each new command in `generate_handler!` has an `invoke()` caller in `ui/src/lib/api.ts` (T008, T014) |
| `exports.reachable.test.ts` | each new `api.ts` export is used by `useProviders.ts` (T002, T008, T014) |
| `every_outbound_network_call_site_is_named_and_justified` | `OUTBOUND` gains the `models.rs` site (T010) |
| `the_security_document_enumerates_exactly_the_call_sites_this_test_declares`, `docs.security.test.ts` | SECURITY.md says "Ten, as of this writing" and "Eight reach something" and gains the row; the test's `NUMERAL` array gains "Ten" (T010; round 1 corrected "Seven") |
| `settings.nav.dom.test.tsx`, `usesettings.test.ts`, `empty.dom.test.tsx` | the absent list is four; the providers entry leaves the `Empty` table if it has one (T008) |
| `docs.claudemd.test.ts`, `docs.readme.test.ts` | unchanged: the surface count and the crate count do not move |

## Open questions

Each has the default this plan builds. Q1 was answered by the owner on 2026-11-14 (`GEMINI_API_KEY`, T016); none blocks a task now.

- **Q1** (answered: `GEMINI_API_KEY`) Google's key variable (spec, Decisions for the owner). The default before the answer was: none; the Google row
  offers no request test. T016 is `[BLOCKED: owner]`.
- **Q2** The Meta row is a design gap. Default: the composed row, as the spec rules. Until spec
  003 registers `muse`, the row's runtime list is empty and its sub says "No Muse runtime is
  registered in this build."
- **Q3** The Test button's label carries the host and the variable; the design draws no button.
  Default: the spec's label.
- **Q4** `copilot-acp` in `OWN_CONFIGURATION` and `claude-code-acp` under Anthropic (research.md
  R2.1). Default: as stated.
- **Q5** When the variable is unset in Tervin's environment, the login shell might hold it, and
  asking costs a shell spawn. Default: the row offers "Test: GET <host><path> with <VAR>, read
  from your login shell if Tervin's environment does not have it" whenever the provider has a
  route, and the CLI form for a provider with no route (Meta). After a press returns
  `variable_unset`, the window offers the CLI form on that row where the CLI is located, and
  (round 1) selects it with `action: "cli_status"`, which the host validates against the row.
  This keeps the label true before the press.
- **Q6** `PROBE_TIMEOUT` for a remote TLS host is unmeasured (research.md R4). Default: reuse
  it; the first live run records whether it is enough.

## Project Structure

### Documentation (this feature)

```text
specs/009-providers/
├── spec.md
├── research.md
├── plan.md          # this file
├── tasks.md
└── review-gate.md   # written by T005
```

### Source Code (repository root)

```text
crates/agent-runtime/
├── src/models.rs            # NEW: provider table, provider_of, request_models
├── src/lib.rs               # edit: pub mod models
├── src/runtime.rs           # edit: Discovery.endpoint, EndpointObservation
├── src/local/mod.rs         # edit: discover sets endpoint; is_refusal becomes pub(crate)
└── tests/providers.rs       # NEW: hand-written servers, header and redirect claims, live test

crates/tervin-core/src/binaries.rs   # edit: login_env_var, run_briefly_bounded, locate_cached

crates/tervin-app/
├── src/providers.rs         # NEW: status and test bodies, CLI status
├── src/state.rs             # edit: AppState.discovery, the cache agents_discovery writes
├── src/commands.rs          # edit: two thin commands
├── src/lib.rs               # edit: mod providers; two handler entries
├── tests/providers.rs       # NEW: wire, secret and file claims
└── tests/nothing_leaves_this_machine.rs   # edit: OUTBOUND gains models.rs

ui/src/lib/api.ts                          # edit: types, providersStatus, providerTest
ui/src/lib/strings.ts                      # edit: panel strings; settings.nav.providers.line
ui/src/surfaces/settings/
├── providers.tsx                          # NEW
├── useProviders.ts                        # NEW
├── settings.providers.dom.test.tsx        # NEW
├── useSettings.ts, SettingsSurface.tsx, agents.tsx   # edit
└── settings.nav.dom.test.tsx, usesettings.test.ts, settings.lookagain.dom.test.tsx  # edit

SECURITY.md, docs/ARCHITECTURE.md, docs/AGENTS.md, docs/COMPONENTS.md, docs/superpowers/TODO.md
```

**Structure Decision**: the table and the request live in `agent-runtime` because that crate
owns the runtime ids and the only HTTP client; composition lives in `tervin-app` because it
needs the registry, the profiles and `locate` together. No new crate.

## Not in this plan

Persisting a test result; a background or timed test; resolving a saved endpoint's
`api_key_env` through the login shell (it stays Tervin's environment, as built); the model and
effort rows (spec 007); prices (spec 015); Muse's catalogue source (spec 003); the stacked page
(spec 016).

## Complexity Tracking

No violations to justify.
