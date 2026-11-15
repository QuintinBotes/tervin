# Review gate: model providers and keys

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), sections "Where a key lives, and
what proves it", "Design" and "Review gate" | **Written**: 2026-11-15 | **Blocks**: T006 to T014

**Tree read**: branch `wave-1-review-gates` at `5fc74f1`. Every `file:line` below was read there
on 2026-11-15. Line numbers move daily in this tree; each is given with its symbol. Nothing this
gate proposes exists yet: there is no `models.rs`, no `providers.rs`, no `login_env_var` and no
provider command.

**Status of the review: not run.** The Codex call is refused to the session that wrote this
file. The owner runs it with `docs/superpowers/plans/2026-11-15-wave1-review-brief.txt`, which
covers this gate and those of specs 007 and 008. No `[REVIEW]` task (T006 to T014) starts before
a verdict and its findings are recorded at the end of this file. A finding that changes a wire
type is applied to plan.md, T002 to T004 and the tasks after T005 before work resumes.

## What changes and what does not

| Protected area | Touched? | Where |
|---|---|---|
| IPC command surface | Yes: two new commands (items 1, 2), one reshaped payload (item 3) | `generate_handler!`, `crates/tervin-app/src/lib.rs:1089`; `commands::agents_discovery` at `:1137` |
| A path that carries a secret | Yes (items 4 to 6). Not on CLAUDE.md's protected list by name; the plan puts it under review because a key's value passes through it. | `tervin-core`, `agent-runtime`, `tervin-app` |
| Network reach | Yes: one new outbound site (item 5), so `OUTBOUND` and SECURITY.md move | `crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`, `SECURITY.md:138-160` |
| Rules engine policy, approvals, audit | No | No file under `crates/rules-engine/`. |
| The ledger's seal | No | Nothing here writes a `Run`. |
| SQLite schema | No | Nothing is stored: no table, no file under `config_dir()`, no Keychain. |
| Shell-integration hooks | No | `login_env_var` runs the user's login shell once with a fixed probe, as `search_path_from` already does (`crates/tervin-core/src/binaries.rs:429-471`). It installs and changes no hook. |

## Owner decisions

**Decided.** T016 (plan Q1), by the owner on 2026-11-14: Google's key is `GEMINI_API_KEY`. The
plan's Design section predates the answer and still says Google has "no variable and no route".
With the answer, the Google row gains a request route. The host, path and header below are
proposed from Google's public Gemini API reference and **have not been observed** from this
machine; T015's live run is where they are first checked.

**Not decided by the owner.** Each default is what the plan builds; none blocks a task.

| Plan | Question | Default built on |
|---|---|---|
| Q2 | The Meta row is a design gap | The composed row. Until spec 003 registers `muse`, its runtime list is empty and its sub says "No Muse runtime is registered in this build." |
| Q3 | The design draws no Test button | The spec's label, naming the host and the variable. |
| Q4 | `copilot-acp` and `claude-code-acp` are registered (`crates/agent-runtime/src/acp/mod.rs:140`, `:150`) and the spec does not place them | `claude-code-acp` under Anthropic; `copilot-acp` in `OWN_CONFIGURATION`. |
| Q5 | The variable may be in the login shell only | The request label says where the value may be read from: "Test: GET <host><path> with <VAR>, read from your login shell if Tervin's environment does not have it". |
| Q6 | `PROBE_TIMEOUT` (1500 ms, `crates/agent-runtime/src/local/mod.rs:51`) was chosen for loopback | Reused for a remote TLS host; the first live run records whether it is enough. |

## The provider table (not under review itself, read by every item)

New `crates/agent-runtime/src/models.rs` (T001, no review: no command, no request):

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderId { Anthropic, OpenAi, Google, Meta, Local }

pub struct Provider {
    pub id: ProviderId,
    pub name: &'static str,
    pub variable: Option<&'static str>,
    pub cli: Option<&'static str>,
    pub status_verb: Option<&'static [&'static str]>,
    pub route: Option<ModelsRoute>,
}
pub struct ModelsRoute { pub host: &'static str, pub path: &'static str, pub auth: KeyHeader }
pub enum KeyHeader { XApiKey { version: &'static str }, Bearer, GoogApiKey }
pub const PROVIDERS: [Provider; 5];                       // in the panel's order
pub const OWN_CONFIGURATION: [&str; 4] = ["aider", "opencode", "cursor-agent", "copilot-acp"];
pub fn provider_of(runtime_id: &str) -> Option<ProviderId>;
```

| Row | Variable | CLI and status verb | Route | Header |
|---|---|---|---|---|
| Anthropic | `ANTHROPIC_API_KEY` | `claude auth status --json` | `api.anthropic.com` `/v1/models` | `x-api-key`, with `anthropic-version: 2023-06-01` |
| OpenAI | `OPENAI_API_KEY` | `codex login status` | `api.openai.com` `/v1/models` | `Authorization: Bearer` |
| Google | `GEMINI_API_KEY` (T016) | `gemini`, no status verb | `generativelanguage.googleapis.com` `/v1beta/models` (proposed) | `x-goog-api-key` (proposed) |
| Meta | `META_API_KEY` | `muse usage --json` | none | none |
| Local | none | none | none | none |

`GoogApiKey` is the arm T016 adds; the plan's `KeyHeader` has two. Header names are from public
references, checked first by T015 (research.md R4).

## The six items

### 1. `providers_status`, a new IPC command (T007, T008)

**Current**: no such command. Settings draws an absence for the row
(`ui/src/surfaces/settings/useSettings.ts:110-117`, the `unbuilt(...)` at `:116`).
`ui/src/lib/ipc.registered.test.ts` recognises only `commands::` and `work::` registrations
(`REGISTRATION`, `:51`), which is why the command is a thin wrapper in `commands.rs` with its
body in a new `crates/tervin-app/src/providers.rs`.

**Proposed**, beside `agents_discovery` (`crates/tervin-app/src/commands.rs:3431`), registered
beside `commands::agents_discovery` (`lib.rs:1137`):

```rust
#[tauri::command]
pub async fn providers_status(state: State<'_, Arc<AppState>>) -> Result<ProvidersStatus>

#[derive(Debug, Serialize)]
pub struct ProvidersStatus { pub rows: Vec<ProviderRow>, pub own_configuration: Vec<String> }

#[derive(Debug, Serialize)]
pub struct ProviderRow {
    pub provider: ProviderId,
    pub name: String,
    pub runtimes: Vec<String>,
    pub variable: Option<VariableStatus>,
    pub cli: Option<CliPresence>,
    pub test: Option<TestPlan>,
    pub endpoints: Vec<EndpointRow>,
}
#[derive(Debug, Serialize)]
pub struct VariableStatus { pub name: String, pub set: bool, pub named_by: Vec<String> }
#[derive(Debug, Serialize)]
pub struct CliPresence { pub binary: String, pub located: tervin_core::binaries::Located }
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TestPlan { Request { host: String, path: String, variable: String }, Cli { command: String } }
#[derive(Debug, Serialize)]
pub struct EndpointRow {
    pub runtime_id: String,
    pub name: String,
    pub address: Option<String>,                 // scrubbed, never a configured base URL
    pub observation: Option<EndpointObservation>, // item 3
}
```

No field is filled from an environment value. `variable.set` is
`std::env::var_os(name).is_some_and(|v| !v.is_empty())` on Tervin's own environment. `test` is
decided by the host so the label and the act cannot differ: `Request` when the row has a route
and a variable, `Cli` when it has no route and its CLI is located, absent otherwise.

**What a caller sees**: five rows in the table's order, each naming its runtimes, its variable by
name and presence, its CLI by `Located`, what its Test button will do, and for Local the
endpoints. Every pill reads `Not tested` or a Local pill until a test returns.

**What could go wrong**:

- *Where `discovered` comes from.* The plan says the command calls `providers::status` "with the
  registry snapshot's discovery" (T008) and also that it "reads the discovery the window already
  has" and "spawns nothing a launch does not already spawn" (plan, Performance Goals). The host
  holds no discovery: `agents_discovery` runs `discover_snapshot` afresh on every call
  (`commands.rs:3422-3427`), and `AppState` keeps no copy. A command that calls it probes the
  nine loopback addresses and spawns every adapter's `--version` each time the panel opens, which
  T007's `composing_the_rows_sends_nothing_and_spawns_no_shell` forbids. Either the window passes
  its own discovery's endpoint rows in (and the host trusts window data for display only), or
  `AppState` keeps the last discovery, or the hook joins the two. The plan must say which.
- *A login shell at status time.* `locate` is cached, but a failed login-PATH probe is forgotten
  and retried (`forget_a_failure`, `binaries.rs:400-406`), so composing the rows can spawn the
  login shell (up to `LOGIN_PATH_TIMEOUT`, 10 s, `:57`) when the last probe failed.
- *Secrets*: `EndpointRow.address` must be the scrubbed address (`Discovery.path`, built from
  `identify::without_credentials`, `crates/agent-runtime/src/local/identify.rs:240`), never
  `SavedEndpoint.base_url`, which may hold `user:password@`.
- *Wire spelling*: `#[serde(rename_all = "snake_case")]` spells `OpenAi` as `open_ai`. The
  `api.ts` `ProviderId` written in T002 must match, or the variant gets an explicit rename.

**Tests** (T007, T008): `every_registered_runtime_appears_in_exactly_one_row_or_in_the_own_configuration_line`,
`a_variable_is_reported_by_name_and_presence_and_by_the_profiles_that_name_it`,
`the_status_wire_type_has_no_field_a_key_could_sit_in` (sentinel in `ANTHROPIC_API_KEY`,
serialised JSON searched for it), `a_cli_tervin_could_not_look_for_is_unproven_on_the_row_and_not_absent`,
`composing_the_rows_sends_nothing_and_spawns_no_shell`,
`a_saved_endpoint_at_a_remote_address_is_its_own_entry_under_local`, in
`crates/tervin-app/tests/providers.rs`; `model_providers_draws_rows_and_no_longer_an_absence` and
`a_provider_row_says_not_tested_until_a_reply_arrived` in
`ui/src/surfaces/settings/settings.providers.dom.test.tsx`; the binding tests
`ipc.registered.test.ts` and `exports.reachable.test.ts`.

### 2. `provider_test`, a new IPC command (T014)

**Current**: none.

**Proposed**, in `commands.rs`, on the blocking pool for the shell and the CLI:

```rust
#[tauri::command]
pub async fn provider_test(
    state: State<'_, Arc<AppState>>,
    provider_id: ProviderId,
) -> Result<TestResult>

#[derive(Debug, Serialize)]
pub struct TestResult {
    pub kind: TestKind,               // request | cli
    pub outcome: TestOutcome,         // answered | refused | undecided | signed_in |
                                      // not_signed_in | variable_unset | could_not_check
    pub models: usize,
    pub reason: Option<String>,       // built from a status or a timeout, never from the request
    pub from: Option<KeySource>,      // tervin | login_shell
    pub checked_at: String,           // RFC 3339, when the reply arrived
}
```

`invoke<TestResult>("provider_test", { providerId })` in `api.ts`. The only argument is an enum:
an id the table does not hold fails deserialisation before the body runs. Host, path, header and
variable come from the one `Provider` row; the URL is built from `ModelsRoute` and nothing else.

**What a caller sees**: one press sends one request to the host the button named, or runs one CLI
verb, and returns a state and a time. `Connected` and `Signed in` exist only in the window that
received the reply (the hook keeps the last result; nothing in Rust does).

**What could go wrong**:

- *IPC exposure*: any script in the window can call it, as often as it likes. It cannot choose
  the host, the path, the header or the variable. Each call may spawn a login shell (10 s bound)
  and send one bodiless `GET` carrying the user's key to that provider's own host.
- *Honesty*: a 401 is "Could not establish" with the status, never "No key". A login shell that
  did not answer is `could_not_check`, never `variable_unset`.
- *Consent*: no request at mount; one per press.

**Tests** (T011, T014): `an_unset_variable_is_reported_by_name_and_the_request_is_not_sent`,
`a_variable_in_tervins_environment_is_used_and_the_login_shell_is_not_asked`,
`a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere`,
`a_login_shell_that_did_not_answer_is_could_not_check_and_never_variable_unset`,
`a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent`,
`the_test_result_wire_type_has_no_field_a_key_could_sit_in`,
`the_time_on_a_result_is_when_the_reply_arrived` (`crates/tervin-app/tests/providers.rs`);
`the_test_button_names_the_host_and_the_variable_before_anything_is_sent`,
`a_press_sends_one_test_for_that_provider_and_none_at_mount`,
`connected_is_drawn_only_with_the_time_a_reply_arrived_in_this_window`,
`a_test_result_is_gone_when_the_panel_is_remounted_in_a_new_window` (dom).

### 3. `Discovery.endpoint` (reshapes what `agents_discovery` returns) (T006)

**Current**: `Discovery` at `crates/agent-runtime/src/runtime.rs:142-154` carries `available`,
`version`, `path`, prose `notes` and `capabilities`. The local adapter's `discover`
(`crates/agent-runtime/src/local/mod.rs:630-782`) flattens the three `ProbeOutcome` arms
(`:520-532`) into those fields (`:657-697`): an endpoint that answered with no model and one that
could not be read are both `available: false` with a path, and the model count exists only in a
sentence. Mirror at `ui/src/lib/api.ts:614-622`. Nothing deserialises a `Discovery` in
production.

**Proposed**:

```diff
 pub struct Discovery {
     ...
     pub capabilities: Capabilities,
+    #[serde(default, skip_serializing_if = "Option::is_none")]
+    pub endpoint: Option<EndpointObservation>,
 }

+#[derive(Debug, Clone, Serialize, Deserialize)]
+pub struct EndpointObservation {
+    pub outcome: EndpointOutcome,             // answered | refused | undecided
+    pub models: usize,
+    pub reason: Option<String>,               // the scrubbed Undecided reason
+    pub product: Option<String>,              // what identify proved, if anything
+    pub unset_key_variable: Option<String>,   // a variable's name, never its value
+}
```

Set only by `LocalModelRuntime::discover`, from the `ProbeOutcome`, `identified` and
`key_variable_is_unset()` it already holds (`local/mod.rs:645-655`, `:757`). Every other
`Discovery` literal (`registry.rs:365`, `acp/mod.rs:682`, `claude/mod.rs:749`,
`codex/runtime.rs:337`) sets `None`. `api.ts` gains `endpoint?: EndpointObservation`.

**What a caller sees**: the Local row can be drawn from what the probe established instead of
from its prose. Agents' rows are unchanged on the wire (the key is omitted when `None`).

**What could go wrong**:

- *Secrets*: `reason` must be the string `undecided()` already scrubbed (`local/mod.rs:497-500`).
  A refused endpoint carries no address (`:680-686`).
- *One list*: spec 007 T023 adds `Discovery.presence`, whose arms are, for an endpoint, exactly
  `outcome`'s (`Presence::from(&ProbeOutcome)`, `local/mod.rs:534-546`). If both land, one probe
  is described twice. The reviewer rules whether `outcome` goes and `endpoint` keeps `models`,
  `reason`, `product` and `unset_key_variable`.

**Tests** (T006): `a_discovery_row_carries_what_the_probe_established_and_how_many_models`,
`a_refused_port_is_refused_on_the_row_and_carries_no_address`,
`an_endpoint_that_answered_with_nothing_loaded_is_answered_with_zero_and_not_undecided`,
`the_reason_on_an_undecided_row_has_no_credentials_from_the_url_in_it` (`crates/agent-runtime/tests/local_model.rs`);
`only_a_model_endpoint_carries_an_endpoint_observation` (`crates/tervin-app/tests/capability_surface.rs`).

### 4. `login_env_var`: one variable read through the login shell (T009)

**Current**: the login shell is asked for `PATH` only. `PATH_MARKER` and `PATH_PROBE`
(`binaries.rs:62-65`), `NUSHELL_PATH_PROBE` (`:78-79`), `search_path_from` (`:429-471`: `$SHELL
-lic <probe>`, stdin null, `run_briefly` with `LOGIN_PATH_TIMEOUT`, the last marked line taken,
the answer validated as a search path), shell chosen from `$SHELL` (`:334-349`).

**Proposed**, beside `search_path_from`:

```rust
/// `Ok(Some(value))`: the login shell has it. `Ok(None)`: the shell answered and does not.
/// `Err(reason)`: the shell did not answer, so nothing was established.
pub fn login_env_var(name: &str) -> Result<Option<String>, String>
```

The name is checked as an identifier (`[A-Za-z_][A-Za-z0-9_]*`) before any shell runs, and is the
only thing interpolated into the probe; the value comes back on stdout behind a marker of its own.
A nushell spelling sits beside `NUSHELL_PATH_PROBE`. Nothing is cached. In this plan the name
always comes from the provider table; a saved endpoint's `api_key_env` is not resolved this way
(plan, "Not in this plan").

**What could go wrong**:

- *A hostile or chatty rc file.* The probe takes the last marked line. A login shell reads its
  logout files after the `-c` command (`.zlogout` for zsh, `.bash_logout` for bash), so a line
  printed there comes after the probe's own. A marker fixed in source can be printed by anything
  that has read the source. A per-call random marker would close both.
- *Unset against empty.* `printf '%s' "$NAME"` prints nothing for an unset variable and for one
  set to the empty string. The probe must say which, or the plan must say that empty is unset
  (as `LaunchConfig.env` treats an empty value as a removal).
- *nushell*: `$env.NAME` is an error when the variable is unset, which prints no marker and would
  read as "did not answer" (`could_not_check`) instead of "unset".
- *Secrets*: the value crosses one pipe into Tervin's memory and is dropped after one request.
  It is not zeroised. "Held nowhere" in the documents must mean no file, log, IPC payload or
  cache, and must not suggest the memory is scrubbed.
- *Side effects*: `-lic` runs the user's interactive login files on each press, as the PATH probe
  does once at startup.

**Tests** (T009, in `binaries.rs` with real `/bin/sh` and `HOME` at a temporary directory):
`a_variable_exported_in_the_login_profile_is_read_through_the_login_shell`,
`a_variable_the_login_shell_does_not_have_is_unset_and_that_is_an_observation`,
`a_login_shell_that_does_not_answer_could_not_be_checked_and_is_not_unset`,
`rc_file_chatter_around_the_marker_is_not_mistaken_for_the_value`,
`a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs`,
`the_login_shell_is_handed_the_name_and_never_a_value`.

### 5. `request_models`: the one provider request, and its place in the allowlist (T010, T016)

**Current**: no request to `api.anthropic.com`, `api.openai.com` or
`generativelanguage.googleapis.com` exists in `crates/` outside tests. `OUTBOUND`
(`nothing_leaves_this_machine.rs:189`) declares **nine** sites, not the six research.md R1
counted, and `SECURITY.md:140` says "Nine, as of this writing". The only reqwest client is the
local adapter's, `reqwest::Client::new()` (`local/mod.rs:311`), with default redirect and proxy
behaviour. `parse_model_list` (`local/mod.rs:574-592`) reads `data` or a bare array.
`is_refusal` (`:559-568`) is private.

**Proposed**, in `models.rs`:

```rust
/// GET, no body, PROBE_TIMEOUT, redirect::Policy::none(). The only network call this
/// feature adds. Takes the full URL so a test can point it at a loopback server;
/// production callers build it from a ModelsRoute and nothing else.
pub async fn request_models(url: &str, auth: KeyHeader, key: &str) -> ProbeOutcome
```

`is_refusal` becomes `pub(crate)`. A `Site` for `crates/agent-runtime/src/models.rs` joins
`OUTBOUND`, its `reaches` naming the three hosts and the press that sends, its `carries` naming
one header and no body. SECURITY.md's count becomes **"Ten, as of this writing"** with a row for
the file. The plan and T010 say "Seven"; that was true of the tree the plan read.

**What could go wrong**:

- *The count test cannot say ten.* `the_security_document_enumerates_exactly_the_call_sites_this_test_declares`
  indexes `NUMERAL[OUTBOUND.len()]` (`nothing_leaves_this_machine.rs:689-692`), and the array
  stops at "Nine". A tenth site panics with an index out of bounds rather than failing with its
  message. T010 adds "Ten".
- *A redirect.* reqwest follows up to ten redirects by default and drops `Authorization` on a
  cross-host hop but not `x-api-key` or `x-goog-api-key` (research.md R2.5). With
  `Policy::none()` a 3xx is `Undecided` with the status.
- *A proxy in the environment.* SECURITY.md says reqwest consults `ALL_PROXY`, `HTTP_PROXY` and
  `HTTPS_PROXY` (`SECURITY.md:160`). For an `https` URL the proxy sees a `CONNECT` to the
  provider's host and the key travels inside TLS. The `socks` feature is not enabled
  (`crates/agent-runtime/Cargo.toml:37`), so an `ALL_PROXY=socks5://...` either fails the
  request or is ignored; which, was not checked. The plan does not say whether this client
  honours the proxy or calls `no_proxy()`.
- *A 200 that is not a model list.* `parse_model_list` returns an empty `Vec` both for
  `{"data":[]}` and for a body with no list at all, so it cannot tell "answered with none" from
  "did not answer the question". T010's
  `a_200_that_is_not_a_model_list_is_undecided_and_counts_no_models` needs `request_models` to
  check the shape itself.
- *Google's reply is shaped differently.* The Gemini API lists models under `models`, each with a
  `name`, not under `data` (public reference, unverified here). Read through `parse_model_list`,
  a working Google key would show zero models, or `Undecided` under the shape check above. The
  local adapter's parser should not change for this; the Google route needs its own reading.
- *Counting.* Anthropic's list is paginated (a default page of twenty, with `has_more`). "N models
  listed" must mean listed in that reply.
- *Secrets in a reason.* reqwest's error text carries the URL, which here holds no credential:
  the key is a header. A key holding a newline makes the header value invalid; the error must not
  quote the value. Every reason still goes through `identify::without_credentials`.

**Tests** (T010, against hand-written HTTP servers on loopback that record the whole request):
`a_test_connection_sends_the_key_as_a_header_and_nothing_else`,
`a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named`,
`the_key_of_one_provider_is_not_sent_to_another_provider_s_host`,
`a_401_is_undecided_with_the_status_in_the_reason`,
`a_refused_connection_is_the_only_outcome_reported_as_an_absence`,
`a_200_that_is_not_a_model_list_is_undecided_and_counts_no_models`,
`a_host_that_accepts_and_never_answers_is_undecided_inside_the_probe_timeout`,
`the_reason_a_test_failed_never_contains_the_key`; for Google (T016),
`the_google_request_carries_its_key_in_the_header_the_table_names`; in the tree and extended,
`every_outbound_network_call_site_is_named_and_justified` (`nothing_leaves_this_machine.rs:518`)
and `the_security_document_enumerates_exactly_the_call_sites_this_test_declares` (`:673`); live,
behind `TERVIN_LIVE_PROVIDERS=1`,
`the_real_anthropic_and_openai_hosts_answer_a_models_request_with_the_header_the_table_names`.

### 6. Resolution and the CLI status form, in the host (T011, T012, T013)

**Proposed**, in `crates/tervin-app/src/providers.rs`:

```rust
fn test_with(provider: &Provider, url: &str, env: impl Fn(&str) -> Option<String>,
             login: impl Fn(&str) -> Result<Option<String>, String>) -> TestResult
fn cli_status(provider: &Provider) -> TestResult   // spawn_name + run_briefly_for_status, 1500 ms
```

Resolution order: Tervin's environment, then `login_env_var`. A login shell that did not answer
is `could_not_check` with the reason. The CLI is run with stdin closed; its own output never
crosses IPC, only the verb that ran and one of signed in, not signed in, could not check.

**What could go wrong**:

- *The CLI's verdict is unverified.* What `claude auth status --json`, `codex login status` and
  `muse usage --json` print and exit with was not read from the binaries (research.md R4); T012
  records it first. Whether each verb reaches the network is unknown. If it does, that is the
  agent program's connection, not Tervin's process, and it is outside `OUTBOUND` for the reason
  SECURITY.md gives for agents.
- *Honesty*: `Signed in` means the CLI said so in this window. It is not a reply from the
  provider and is never drawn as `Connected`.
- *Stray output*: `run_briefly_for_status` discards stderr (`binaries.rs:535`) and returns stdout
  to the caller, which must parse it and drop it.

**Tests** (T012, T013): `a_cli_status_answer_is_attributed_to_the_command_and_is_signed_in_never_answered`,
`a_cli_that_does_not_answer_in_time_could_not_be_checked`,
`a_cli_that_exits_in_a_way_tervin_does_not_recognise_could_not_be_checked`,
`the_cli_is_run_with_stdin_closed`, `the_cli_s_own_output_is_not_forwarded_to_the_window`,
`a_key_typed_into_the_app_is_in_no_file_under_the_config_dir`,
`nothing_in_the_provider_path_can_print_a_key`,
`no_provider_type_that_holds_a_value_derives_debug_or_serialize`.

## Where a key lives, and what proves it

From plan.md, with the places in the tree. A key is the value of an environment variable. It
exists in three places and no fourth:

1. Tervin's own process environment, where the user's launch put it.
2. The user's login shell, read through a pipe for one request when (1) has nothing (item 4).
3. One `LocalModelRuntime`'s memory, for a key typed into "Add a model endpoint", until the
   window closes: `add_saved_endpoint(endpoint, typed_key)`
   (`crates/agent-runtime/src/registry.rs:174`), held in the private `api_key` field
   (`local/mod.rs:288`) of a type that derives no `Debug`.

| Rule | How it is held | Test |
|---|---|---|
| Never written to a plain file | No path in `models.rs` or `providers.rs` opens a file for writing; the value read from the login shell is passed to one request and dropped. | `a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere`, `a_key_typed_into_the_app_is_in_no_file_under_the_config_dir` (which widens `a_key_typed_into_settings_never_reaches_agents_toml`, `commands.rs:11651`) |
| Never logged | `models.rs` and `providers.rs` contain no log or print macro; a failure reason is built from the status and passed through `identify::without_credentials`. | `nothing_in_the_provider_path_can_print_a_key` (source scan), `the_reason_a_test_failed_never_contains_the_key` |
| Never sent to the window | The wire types hold a variable's name, a `set` flag and where it was found; no field is filled from a value; the CLI's output does not cross. | `the_status_wire_type_has_no_field_a_key_could_sit_in`, `the_test_result_wire_type_has_no_field_a_key_could_sit_in`, `the_cli_s_own_output_is_not_forwarded_to_the_window` |
| Never sent anywhere but its provider | `provider_test` takes a provider id and nothing else; host, path, header and variable come from one row; the client follows no redirect. | `a_test_connection_sends_the_key_as_a_header_and_nothing_else`, `a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named`, `the_key_of_one_provider_is_not_sent_to_another_provider_s_host`, `a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent` |
| Never in a process's argv | The login shell is handed the variable's name; the value comes back on stdout. The name is checked as an identifier first. | `the_login_shell_is_handed_the_name_and_never_a_value`, `a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs` |

## Threats to attack, with inputs to try

1. **A hostile `$SHELL` rc file printing a marker line**: before the probe, after it from a
   logout file, or with a forged value; an rc file that `exec`s another shell or reads stdin.
2. **A proxy in the environment**: `HTTPS_PROXY=http://127.0.0.1:<port>` pointing at a recorder,
   and `ALL_PROXY=socks5://...` with the `socks` feature off.
3. **A redirect**: a 302 from the named host to another host that records headers.
4. **A provider answering 200 with a non-list body**: `{}`, `{"error":"..."}`, HTML, and Google's
   `{"models":[...]}`.
5. **A variable name typed by a user reaching the shell probe**: the plan admits none; confirm no
   path from `agents.toml` or the window reaches `login_env_var`, and that the identifier check
   holds against `A;B`, `$(x)`, a newline and an empty string.
6. **The status command spawning or sending**: open the panel with a saved endpoint pointed at a
   recorder, and with the last login-PATH probe failed.

## Line numbers in plan.md, research.md and tasks.md that had drifted

| Said | Now |
|---|---|
| `commands.rs:3402` (`agents_discovery`) | `:3431` |
| `commands.rs:3649` (`agents_add_local_model`) | `:3678` |
| `commands.rs:11436` (`a_key_typed_into_settings_never_reaches_agents_toml`) | `:11651` |
| `local/mod.rs:616` (`discover`) | `:630` |
| `local/mod.rs:545` (`is_refusal`) | `:559` |
| `nothing_leaves_this_machine.rs:139`, `:168` (`Site`, `OUTBOUND`) | `:154`, `:189` |
| "six sites" (research.md R1), "Seven, as of this writing" (T010) | nine sites today; ten after T010 |
| `ipc.registered.test.ts:43` | `:51` |
| `useSettings.ts:109-117` | `:110-117` |

Unchanged: `lib.rs:1137`, `runtime.rs:144`, `local/mod.rs:51`, `:277`, `:521`,
`registry.rs:174`, `binaries.rs:429`, `:509`, `:529`, `SECURITY.md:140` (the line; its numeral
is "Nine").

## Findings and resolutions

None recorded. The review has not run.

| # | Finding | Severity | Disposition | Task affected |
|---|---|---|---|---|
| | | | | |
