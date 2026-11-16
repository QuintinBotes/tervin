# Review gate: model providers and keys

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), sections "Where a key lives, and
what proves it", "Design" and "Review gate" | **Written**: 2026-11-15, amended after round 1 the same day
and after rounds 2 and 3 on 2026-11-16 | **Blocks**: T006 to T014, T023

**Tree read**: branch `wave-1-review-gates` at `5fc74f1`. Every `file:line` below was read there
on 2026-11-15. Line numbers move daily in this tree; each is given with its symbol. Nothing this
gate proposes exists yet: there is no `models.rs`, no `providers.rs`, no `login_env_var` and no
provider command.

**Status of the review: round 1 returned NO-GO; this file is amended for round 2.** Round 1 ran
on 2026-11-15 against `7657e03` and is recorded unedited in
`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`. It confirmed most of this gate's
"What could go wrong" items, added four P2 findings, and ruled that none needs an architectural
change. Every finding is answered in "Round 1 findings and answers" at the end of this file; where
an answer changes the design it is written into the items below (each change is marked **Round
1**), into plan.md and into tasks.md, including T002 to T004, whose wire types moved. The
amendments cite `5fc74f1`, whose code HEAD has not changed, and one commit on another branch,
`4e91de2` on `wave-1-providers` (T001, the provider table). Round 2 is requested with
`docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt`. No `[REVIEW]` task (T006 to
T014, and the new T023) starts before it returns GO.

**Round 2 returned NO-GO on 2026-11-16; this file is amended for round 3.** Round 2 ran against
`ce69d93` and is recorded unedited in `docs/superpowers/plans/2026-11-16-wave1-review-round2.md`.
It closed twenty-six of the thirty-one round 1 rows. The five it left open, and its three new
findings, come to four changes, each inside the existing architecture as round 2 ruled: the CLI
is resolved without the unbounded PATH probe (009-29), fish gets a probe in its own syntax, Google's
decoder handles both edges of its mapping (009-20, 009-21), and the cached endpoint address waits
on spec 007's corrected origin (009-3, 009-8). They are written into items 1, 4, 5 and 6 below
(each marked **Round 2**) and listed in "Round 2 findings and answers" at the end. Round 3 is
requested with `docs/superpowers/plans/2026-11-16-wave1-review-brief-round3.txt`.

**Round 3 returned NO-GO on 2026-11-16; this file is amended for round 4.** Round 3 is recorded
unedited in `docs/superpowers/plans/2026-11-16-wave1-review-round3.md` (`3abc3b8`). It closed
009-20, 009-21, 009-N2 and 009-N3, and left four rows open on two points, each inside the existing
architecture as it ruled: the cached address still waits on a 007 helper that would print a
`blob:` URL's path (009-3, 009-8), and `locate_cached`'s deadline bounded acquiring the lock but
not the filesystem lookup under it (009-29, 009-N1; its P2 is 009-R3-1). Spec 008's probe uses the
same function, so one answer serves both. The answers are in item 1 and item 6 (marked **Round
3**) and in "Round 3 findings and answers" at the end. Round 4 is requested with
`docs/superpowers/plans/2026-11-16-wave1-review-brief-round4.txt`.

## What changes and what does not

| Protected area | Touched? | Where |
|---|---|---|
| IPC command surface | Yes: two new commands (items 1, 2), one reshaped payload (item 3) | `generate_handler!`, `crates/tervin-app/src/lib.rs:1089`; `commands::agents_discovery` at `:1137` |
| A path that carries a secret | Yes (items 4 to 6). Not on CLAUDE.md's protected list by name; the plan puts it under review because a key's value passes through it. | `tervin-core`, `agent-runtime`, `tervin-app` |
| Network reach | Yes: one new outbound site (item 5), so `OUTBOUND` and SECURITY.md move | `crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`, `SECURITY.md:138-160` |
| Rules engine policy, approvals, audit | No | No file under `crates/rules-engine/`. |
| The ledger's seal | No | Nothing here writes a `Run`. |
| SQLite schema | No | Nothing is stored: no table, no file under `config_dir()`, no Keychain. |
| Shell-integration hooks | No | `login_env_var` runs the user's login shell once per press with a probe built from a validated name and a fresh marker, as `search_path_from` already runs it for `PATH` (`crates/tervin-core/src/binaries.rs:429-471`). It installs and changes no hook. |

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

New `crates/agent-runtime/src/models.rs` (T001, no review: no command, no request). **Built**
on branch `wave-1-providers` in `4e91de2`, not yet on this branch; the shape below is that
commit's.

**Round 1: the wire spelling is decided and built.** `ProviderId` serialises
`#[serde(rename_all = "lowercase")]`, one lowercase word per provider: `anthropic`, `openai`,
`google`, `meta`, `local`. The earlier `snake_case` spelled `OpenAi` as `open_ai`, which round 1
confirmed would not match `providerId: "openai"`. `4e91de2` holds the five spellings in the test
`a_provider_id_is_one_lowercase_word_on_the_wire` (named in its comment at `models.rs:12-13`), and
`api.ts`'s `ProviderId` (T002) is the union of the same five strings.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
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
pub struct ProvidersStatus {
    pub rows: Vec<ProviderRow>,
    pub own_configuration: Vec<String>,
    pub discovered_at: Option<String>,          // Round 1: when the cached discovery was taken
}

#[derive(Debug, Serialize)]
pub struct ProviderRow {
    pub provider: ProviderId,
    pub name: String,
    pub runtimes: Vec<String>,
    pub variable: Option<VariableStatus>,
    pub cli: Option<CliPresence>,
    pub tests: Vec<TestPlan>,                   // Round 1: was `test: Option<TestPlan>`
    pub endpoints: Vec<EndpointRow>,
}
#[derive(Debug, Serialize)]
pub struct VariableStatus { pub name: String, pub set: bool, pub named_by: Vec<String> }
#[derive(Debug, Serialize)]
pub struct CliPresence { pub binary: String, pub located: Option<tervin_core::binaries::Located> }
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TestPlan {                             // each names the TestAction that selects it
    Request { host: String, path: String, variable: String },   // action: request
    Cli { command: String },                                    // action: cli_status
}
#[derive(Debug, Serialize)]
pub struct EndpointRow {
    pub runtime_id: String,
    pub name: String,
    pub address: Option<String>,                 // origin only, never a configured base URL
    pub presence: Presence,                      // Round 1: spec 007's, from the cached Discovery
    pub observation: Option<EndpointObservation>, // item 3
}
```

**Round 1**: `ProviderRow.test: Option<TestPlan>` becomes `tests: Vec<TestPlan>`, each plan
carrying the `TestAction` (item 2) that selects it; `CliPresence.located` becomes an `Option`,
`None` meaning "Tervin has not read your login shell's PATH yet, so it did not look"; and
`ProvidersStatus` gains `discovered_at: Option<String>`, the time of the cached discovery the
endpoint rows were drawn from (`None` before the first one).

No field is filled from an environment value. `variable.set` is
`std::env::var_os(name).is_some_and(|v| !v.is_empty())` on Tervin's own environment. `tests` is
decided by the host so the label and the act cannot differ: a `Request` plan when the row has a
route and a variable, a `Cli` plan when it has a CLI with a status verb and the CLI was located,
both when both hold, none otherwise.

**Round 1: where the rows come from, so that composing them sends nothing and spawns nothing.**

- *Discovery.* `AppState` gains `discovery: RwLock<Option<DiscoveryCache { generation, taken_at,
  rows: Vec<Discovery> }>>`. It is filled by the discovery that already exists:
  `discover_agents` has exactly one production caller, `agents_discovery`
  (`commands.rs:3422-3432`), which the window calls at startup and on Look again; after
  `discover_snapshot` returns, `agents_discovery` stores its rows. Two overlapping calls are
  ordered as spec 007's model lists are: each takes a generation when it starts, and only the
  last one started may write. `providers_status` reads this cache and nothing else for endpoints;
  it never calls `discover_snapshot`. Before the first discovery has returned, the Local row says
  "Discovery has not run in this window yet." and lists no endpoint. The coordinating session
  preferred this design; the code does not make it wrong: there is no second discovery to keep
  in step with, and the window already treats a discovery as a snapshot with a time.
- *CLIs.* `locate` is not called. `tervin_core::binaries` gains `locate_cached(binary) ->
  Option<Located>`, which takes the `LOGIN_PATH` lock (`binaries.rs:363`), returns `None` when no
  login-shell answer is cached, and otherwise runs `locate_with` (`:246`) over the cached answer, holding
  the lock so that a concurrent `retry_login_search_path` (`:390-405`) cannot empty the cache
  between the check and the lookup. A cached failure is a cached answer and is used, so
  `Unproven` still reads "could not check". `login_path_is_resolved` (`:371-376`) is not enough on
  its own for that reason: it is a separate lock acquisition, and a Thread launch calls
  `retry_login_search_path` (round 1: "a prior Thread launch can create that empty-cache
  condition").
- **Round 2: the lookup never waits past its caller's deadline** (**Round 3 replaced the mechanism
  in this bullet**: the `try_lock` poll bounded only the lock, and the next bullet bounds the whole
  lookup; the paragraph is kept for the record). `login_search_path` holds the
  `LOGIN_PATH` lock across the whole login-shell probe (`binaries.rs:334-353`), which is up to
  twenty seconds: `LOGIN_PATH_TIMEOUT` and `run_briefly`'s second drain interval
  (`binaries.rs:567-570`). Spec 008's round 2 input showed a blocking acquisition outliving the
  caller's own deadline. So the signature is `locate_cached(binary: &str, deadline: Instant) ->
  Option<Located>`: it tries the lock with `try_lock` every 25 ms (the poll interval
  `run_briefly_for_status` already uses, `binaries.rs:555`) until `deadline`, and never blocks on
  it. Once it holds the guard it keeps it across the check and `locate_with`, as round 2 closed
  in 009-2. Its answers: `None` when no login-shell answer is cached; `Some(located)` from
  `locate_with` over the cached answer; and, when the deadline passes with the lock still held
  elsewhere, `Some(Located::Unproven { reason: "could not check while PATH discovery is in
  flight" })`, which is what `Unproven` is for: Tervin could not check, and why. A poisoned lock
  is taken with `into_inner`, as every other acquisition here is. `providers_status` passes
  `Instant::now() + STATUS_LOOKUP_WAIT`, 250 ms, with its reason: longer than any holder of the
  lock other than a probe in flight (each other holder clones the cached answer or writes one
  field), and short enough that opening the panel is not visibly held up. Spec 008's probe and
  item 6's CLI test pass their own deadlines.
- **Round 3: the deadline covers the whole lookup, filesystem included.** Round 3's input: the
  cache holds a successful answer; the inherited PATH begins with `/Volumes/paused/bin`, on a
  filesystem that withholds metadata replies for five seconds. Round 2's design bounded only the
  lock: once it held the guard, `locate_with` → `resolve_in` → `is_executable_file` →
  `std::fs::metadata` (`binaries.rs:246`, `:156-169`, `:219`) took no deadline, so the CLI action
  outlived its 1500 ms before reaching `run_briefly_bounded`; a second lookup, timing out behind
  the first, said PATH discovery was in flight when none was; and spec 008's probe inherited both.
  Now:
  - **The lookup runs on a worker the caller can stop waiting for.** `locate_cached(binary,
    deadline)` starts one `std::thread` that takes the `LOGIN_PATH` lock with an ordinary blocking
    `lock()` (a poisoned lock taken with `into_inner`, as every acquisition here is), clones the
    cached `Option<Result<OsString, String>>`, releases the lock, runs `locate_with` over the
    inherited PATH and that clone, and sends the answer on a channel. The caller waits on the
    channel with `recv_timeout` until `deadline` and returns what arrived. Past the deadline it
    returns `Some(Located::Unproven { reason: "could not check in time" })` and drops the receiver,
    so the worker's late answer is sent into a closed channel and discarded. A late answer
    therefore starts nothing: the only code that spawns a CLI is the caller's, and it acts only on
    an answer it received by the deadline.
  - **The snapshot is still one coherent answer.** Checking and reading the cache are one
    acquisition: the clone is the cache as it was at one instant (no answer, a cached failure, or a
    cached PATH), and `locate_with` runs over the clone outside the lock. A
    `retry_login_search_path` (`:390-405`) after the clone changes the cache and not the snapshot,
    which is the guarantee round 2 closed in 009-2. This is how `locate` already uses the cache:
    `login_search_path` returns a clone and `locate_with` runs after the guard is gone
    (`:232-238`, `:338-340`). It also stops holding `LOGIN_PATH` across filesystem calls, so a
    stalled mount delays the lookup that touched it and not every agent launch waiting for the
    lock.
  - **The reason says only what is known.** "could not check in time" makes no claim about why:
    the worker may be waiting behind a login-shell probe that holds the lock (up to twenty seconds,
    `:334-353`) or on a filesystem that does not answer, and the caller cannot tell which. Round
    2's "could not check while PATH discovery is in flight" asserted the first and was false for
    the second, so it is gone everywhere it was written.
  - **No worker starts once the deadline has passed, and at most `LOOKUP_WORKERS` (8) are alive at
    once**, process-wide: a counter is incremented before a spawn and decremented when the worker
    ends, and a lookup that finds eight alive answers "could not check in time" without starting a
    ninth. The bound's reason: one status call looks up at most four CLIs (the table's four `cli`
    values) and spec 008's probe one, so eight lets a status call and a probe overlap while an
    earlier lookup is still held; a stalled mount holds every worker that touches it until it
    answers, and a ninth thread waiting on the same mount would learn nothing the first eight will
    not. A thread that cannot be started (`std::thread::Builder::spawn` returns an error) answers
    `Unproven` with "could not check: <the error>".
  - **One deadline per status call.** `status_from_state` takes `Instant::now() +
    STATUS_LOOKUP_WAIT` once and passes that one `Instant` to every row's lookup, so the panel's
    lookups together take at most 250 ms. The 250 ms and its reason are unchanged: every holder of
    the lock other than a probe in flight clones the answer or writes one field, and `locate_with`
    over a filesystem that answers is a few `stat` calls.
  - Item 6's CLI action and spec 008's probe call the same function with their own deadlines.
    There is one fix, here, for the three of them.
- *Variables.* `std::env::var_os` only, as before. The login shell is asked only by
  `provider_test`.
- *Endpoint addresses.* `EndpointRow.address` is the cached `Discovery.path`, which spec 007's C4
  makes the endpoint's origin (`scheme://host[:port]`); never `SavedEndpoint.base_url`. **Round
  2**: round 1's origin helper was a string splitter, and the base URL
  `https://host\key\<secret>/v1` kept its path through it (009-3, 009-8). Spec 007's round 2
  answer derives the origin from the request's own URL parser (`reqwest::Url`) with a constant
  where it cannot parse. This feature displays no cached address until that version of 007's
  T018 has landed: T006 and T008 depend on it by name (tasks.md, "Dependencies"), and T008's
  `the_status_wire_type_has_no_field_a_key_could_sit_in` gains the backslash input. **Round 3**:
  that version still printed a `blob:` URL's path (`blob:https://<secret>.invalid/v1` gave
  `https://<secret>.invalid`), and 007's round 3 answer prints an origin only for `http` and
  `https`, with "the configured address" for every other scheme. The dependency now names 007's
  T018 in its round 3 form, and the same wire test gains a cached endpoint whose base URL is
  `blob:https://SENTINEL.invalid/v1`, whose `EndpointRow.address` must be "the configured
  address".

**What a caller sees**: five rows in the table's order, each naming its runtimes, its variable by
name and presence, its CLI by `Located`, what its Test button will do, and for Local the
endpoints. Every pill reads `Not tested` or a Local pill until a test returns.

**What could go wrong**:

- *Where `discovered` comes from.* The earlier draft left this open: the host held no discovery
  (`agents_discovery` runs `discover_snapshot` afresh on every call, `commands.rs:3422-3427`), so
  a status command that called it would probe the nine loopback addresses and spawn every
  adapter's `--version` each time the panel opened. Round 1 confirmed it. **Answered** by the
  host's discovery cache above.
- *A login shell at status time.* Round 1 corrected the earlier draft's mechanism: `locate`
  always calls `login_search_path` (`binaries.rs:232-238`), which starts the shell only when
  nothing is cached; a cached failure is returned unchanged (`:338-340`); only an explicit
  `retry_login_search_path` (`:390-405`) forgets it, and a Thread launch is a caller of that, so a
  launch can leave the cache empty for the next lookup. **Answered** by `locate_cached`, which
  never starts a shell.
- *Secrets*: `EndpointRow.address` is the cached `Discovery.path`, which spec 007's C4 makes the
  endpoint's origin; round 1 showed that `identify::without_credentials`
  (`local/identify.rs:240`), the earlier draft's guard, removes userinfo and leaves a key in the
  query or path. Never `SavedEndpoint.base_url`.
- *Wire spelling*: decided, `lowercase` (above).

**Tests** (T007, T008): `every_registered_runtime_appears_in_exactly_one_row_or_in_the_own_configuration_line`,
`a_variable_is_reported_by_name_and_presence_and_by_the_profiles_that_name_it`,
`the_status_wire_type_has_no_field_a_key_could_sit_in` (sentinel in `ANTHROPIC_API_KEY`,
serialised JSON searched for it), `a_cli_tervin_could_not_look_for_is_unproven_on_the_row_and_not_absent`,
`a_saved_endpoint_at_a_remote_address_is_its_own_entry_under_local`,
`before_any_discovery_the_local_row_says_so_and_lists_no_endpoint`,
`a_discovery_that_started_first_and_finished_last_does_not_replace_the_cached_one`, in
`crates/tervin-app/tests/providers.rs`; and, **Round 1**, in a test binary of its own,
`crates/tervin-app/tests/providers_status_spawns_nothing.rs`, so that its process starts with an
empty login-PATH cache that no other test has filled:
`the_status_path_spawns_no_shell_and_sends_nothing` drives the production body the command calls
(`providers::status_from_state(&AppState)`, not a version with `locate` passed in) with `SHELL`
set to `/bin/sh`, `HOME` at a temporary directory whose `.profile` touches a sentinel file, and a
saved endpoint pointed at a loopback recorder; it asserts the sentinel file does not exist and the
recorder received nothing; **round 2**: still before the control, it calls the production body of
`provider_test` for Anthropic with `cli_status` and asserts the outcome is `could_not_check` and
the sentinel file is still absent (item 6); then, as the control that shows the test can see a spawn, it calls
`tervin_core::binaries::locate("sh")` and asserts the sentinel file now exists. **Round 2**, in a
test binary of its own in `tervin-core`, `crates/tervin-core/tests/locate_cached_deadline.rs`:
`a_cached_lookup_returns_by_its_deadline_while_the_login_shell_is_being_read` (`SHELL=/bin/sh`,
`HOME` at a temporary directory whose `.profile` runs `sleep 5`; a thread calls
`prime_login_search_path`; after 100 ms, `locate_cached("sh", now + 200 ms)` returns
`Unproven` with **round 3**'s "could not check in time" in under one second). **Round 3**, in the
same binary: `a_cached_lookup_returns_by_its_deadline_while_the_filesystem_does_not_answer` and
`a_second_lookup_behind_a_stalled_one_says_could_not_check_in_time_and_nothing_about_discovery`
(the cache primed with a successful answer; the resolution `locate_cached` runs on its worker is
replaced, through `locate_cached_over(binary, deadline, resolve)`, the seam production calls with
`locate_with`, by one that sleeps five seconds; each call returns `Unproven` with "could not check
in time" within 100 ms of its deadline). No test stalls a real filesystem: the sleeping resolver
stands in for `metadata` on a mount that does not answer, and the test's comment says so, because
what is under test is the deadline, not a mount. And `at_most_eight_lookups_wait_at_once` (eight
lookups whose resolvers wait on a barrier; a ninth returns "could not check in time" at once and
starts no thread, read from the counter; the barrier is then released). In the earlier
draft `composing_the_rows_sends_nothing_and_spawns_no_shell` asserted only the recorder, which
round 1 showed passes while a shell spawns; it is replaced by this test.
`model_providers_draws_rows_and_no_longer_an_absence` and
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
    action: TestAction,               // Round 1: request | cli_status, a closed enum
) -> Result<TestResult>

#[derive(Debug, Serialize)]
pub struct TestResult {
    pub kind: TestKind,               // request | cli
    pub outcome: TestOutcome,         // answered | refused | undecided | signed_in |
                                      // not_signed_in | variable_unset | variable_unusable |
                                      // could_not_check
    pub models: usize,                // listed in this reply
    pub more: bool,                   // Round 1: the reply said there are more than it listed
    pub reason: Option<String>,       // built from a status or a timeout, never from the request
    pub from: Option<KeySource>,      // tervin | login_shell
    pub checked_at: String,           // RFC 3339, when the reply arrived
}
```

`invoke<TestResult>("provider_test", { providerId, action })` in `api.ts`. **Round 1: the CLI
fallback is selected by a closed enum, not by the host guessing again.** Round 1 showed the plan's
fallback could not be reached: after `variable_unset`, the window offers "Test: claude auth
status", and pressing it sent the same `providerId`, so the stateless host chose the request again.
Both arguments are enums: an id the table does not hold, or an action outside `request` and
`cli_status`, fails deserialisation before the body runs. The host then validates the action
against the row: `request` requires a `route` and a `variable`, `cli_status` requires a `cli` and
a `status_verb` (`models.rs:64-130` in `4e91de2`); an action the row does not offer is refused
with `CommandError::new("not_offered", ...)` and nothing runs. Host, path, header, variable, CLI
name and verb all come from the one `Provider` row; no command text, URL or variable name is an
argument. The spec's behaviour is kept: where the variable is unset in both places and the CLI is
present, the row offers the CLI plan (spec.md, US2, "Given it is unset in both").

**What a caller sees**: one press sends one request to the host the button named, or runs one CLI
verb, and returns a state and a time. `Connected` and `Signed in` exist only in the window that
received the reply (the hook keeps the last result; nothing in Rust does).

**What could go wrong**:

- *IPC exposure*: any script in the window can call it, as often as it likes. It cannot choose
  the host, the path, the header, the variable, the CLI or its arguments. Each call may run the
  user's login files (10 s bound; round 1's input: an rc file containing `touch ~/probe-ran` runs
  on every press) and send one bodiless `GET` carrying the user's key to that provider's own host.
  Extra fields in the IPC object are never read: Tauri deserialises the two named arguments, and
  the body, `providers::test(state, provider_id, action)`, has no parameter through which a URL,
  header or variable could arrive. No test sends a raw invocation with an extra field, because
  nothing in this tree drives Tauri's IPC layer from a test; the signature is what holds it, and
  that is said rather than claimed as tested.
- *Honesty*: a 401 is "Could not establish" with the status, never "No key". A login shell that
  did not answer is `could_not_check`, never `variable_unset`. These are required semantics with
  tests, not behaviour the tree already has.
- *Consent* (**Round 1**, reworded): the host makes no request when the panel mounts, because
  `providers_status` sends nothing (item 1). A test is sent when `provider_test` is invoked. The
  window invokes it from the button, but any script running in the window can invoke it without a
  press; that is the window's trust boundary, as it is for every command, and this feature adds no
  approval step. What the host bounds is what one invocation can do: one fixed request or one fixed
  CLI verb.

**Tests** (T011, T014): `an_unset_variable_is_reported_by_name_and_the_request_is_not_sent`,
`a_variable_in_tervins_environment_is_used_and_the_login_shell_is_not_asked`,
`a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere`,
`a_login_shell_that_did_not_answer_is_could_not_check_and_never_variable_unset`,
`a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent`,
`the_test_result_wire_type_has_no_field_a_key_could_sit_in`,
`the_time_on_a_result_is_when_the_reply_arrived`, and, **Round 1**,
`an_action_the_row_does_not_offer_is_refused_and_nothing_runs` (`request` on Meta, `cli_status`
on Local) and `with_the_variable_unset_the_cli_status_action_runs_the_verb_and_sends_no_request` (`crates/tervin-app/tests/providers.rs`);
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
+    pub models: usize,                        // how many the answer listed; 0 unless it answered
+    pub product: Option<String>,              // what identify proved, if anything
+    pub unset_key_variable: Option<String>,   // a variable's name, never its value
+}
```

**Round 1: `Discovery.presence` stays and `endpoint.outcome` goes**, and with it `reason`. For
an endpoint, spec 007's `Presence` already is the three-way answer (`Presence::from(&ProbeOutcome)`,
`local/mod.rs:534-546`): `Observed` is answered, `Absent` is refused, `Unproven { reason }` is
undecided with the reason. Round 1's input showed the duplicate: `{"data":[]}` would have been
both `presence: observed` and `outcome: answered`, two fields that must be kept in step by hand.
A reader of the Local row takes "answered, refused or could not establish" and the reason from
`presence`, and the model count, product and unset key name from `endpoint`. **This makes T006
depend on spec 007's T023**, which adds `presence`; T006 lands after it.

Set only by `LocalModelRuntime::discover`, from the `ProbeOutcome`, `identified` and
`key_variable_is_unset()` it already holds (`local/mod.rs:645-655`, `:757`). Every other
`Discovery` literal (`registry.rs:365`, `acp/mod.rs:682`, `claude/mod.rs:749`,
`codex/runtime.rs:337`) sets `None`. `api.ts` gains `endpoint?: EndpointObservation`.

**What a caller sees**: the Local row can be drawn from what the probe established instead of
from its prose. Agents' rows are unchanged on the wire (the key is omitted when `None`).

**What could go wrong**:

- *Secrets*: nothing in `EndpointObservation` holds an address or a reason. The address the row
  shows is `Discovery.path`, which spec 007's C4 makes the origin (`scheme://host[:port]`), so a
  key in the configured URL's query or path (round 1's input, `https://host/v1?api_key=SENTINEL`)
  never reaches it; the reason is `Presence::Unproven`'s, built under the same rule. A refused
  endpoint carries no address (`:680-686`).
- *One list*: settled in round 1, above.

**Tests** (T006): `a_discovery_row_carries_how_many_models_the_answer_listed`,
`a_refused_port_carries_no_address_and_no_observation_of_models`,
`an_endpoint_that_answered_with_nothing_loaded_is_found_with_zero_models`,
`no_endpoint_field_carries_an_address_or_a_reason` (`crates/agent-runtime/tests/local_model.rs`);
`only_a_model_endpoint_carries_an_endpoint_observation` (`crates/tervin-app/tests/capability_surface.rs`).
The credential tests for the address and the reason are spec 007's
(`the_absence_sentence_never_carries_a_credential_from_the_configured_url`, widened in round 1).

### 4. `login_env_var`: one variable read through the login shell (T009)

**Current**: the login shell is asked for `PATH` only. `PATH_MARKER` and `PATH_PROBE`
(`binaries.rs:62-65`), `NUSHELL_PATH_PROBE` (`:78-79`), `search_path_from` (`:429-471`: `$SHELL
-lic <probe>`, stdin null, `run_briefly` with `LOGIN_PATH_TIMEOUT`, the last marked line taken,
the answer validated as a search path), shell chosen from `$SHELL` (`:334-349`).

**Proposed**, beside `search_path_from`:

```rust
/// What the login shell said about one variable.
pub enum LoginVar {
    Unset,            // the shell answered, and the variable is not in its environment
    Set(String),      // the shell answered with this value, complete and on one line
    Unusable(String), // the shell answered, and the value cannot be a key: why, never the value
}
/// `Err(reason)`: the shell did not answer, or its answer could not be read; nothing was established.
pub fn login_env_var(name: &str) -> Result<LoginVar, String>
```

The name is checked as an identifier (`^[A-Za-z_][A-Za-z0-9_]*$`) before any shell runs, and is
the only caller-supplied text interpolated into the probe. Nothing is cached. In this plan the
name always comes from the provider table (`models.rs:64-130` in `4e91de2`); a saved endpoint's
`api_key_env` is not resolved this way (plan, "Not in this plan").

**Round 1: the framing, in full.**

1. **A marker per call.** `M` is 32 lowercase hex characters, a fresh `uuid::Uuid::new_v4()`
   (already a `tervin-core` dependency, `crates/tervin-core/Cargo.toml:12`) in simple form, drawn for
   each call, so no file written before the call can contain it. It is the only other text
   interpolated into the probe.
2. **Presence is said explicitly.** The POSIX probe (sh, bash, zsh) is
   `if [ "${NAME+set}" = set ]; then printf '\n%s:set:%s:%s\n' "M" "$NAME" "M"; else printf
   '\n%s:unset::%s\n' "M" "M"; fi`. `${NAME+set}` is POSIX parameter expansion: it is `set` for a
   variable that is set, including to the empty string, and empty for one that is not. So unset
   and empty are two different answers.
3. **nushell takes an optional lookup.** `$env.NAME?` is the optional cell path and is `null` for
   an absent variable instead of an error; the probe is `if $env.NAME? == null { print
   $"(char nl)M:unset::M" } else { print $"(char nl)M:set:($env.NAME | into string):M" }`. The
   spelling follows `NUSHELL_PATH_PROBE` (`binaries.rs:76-79`, verified against nu 0.114.1); this
   one is verified only when T009's nushell test runs, which returns early where `nu` is absent.
   **Round 2: fish takes its own probe.** Round 2's input: `SHELL` names fish, Tervin's
   environment lacks `OPENAI_API_KEY`, and `config.fish` holds `set -gx OPENAI_API_KEY
   example-key`. The POSIX `if ...; then ... fi` and `${NAME+set}` are not fish syntax, so the
   round 1 design answered `could_not_check` for a key the shell has. Fish is a Tervin shell
   (`crates/shell-integration` installs its hooks). Its probe is `if set -q NAME; printf
   '\n%s:set:%s:%s\n' M "$NAME" M; else; printf '\n%s:unset::%s\n' M M; end`, with the same
   framing as the others: `set -q` succeeds for a variable that is set, including to the empty
   string or an empty list, and fails for one that is not, so unset and empty stay two answers;
   inside fish's single quotes `\n` is two characters, which fish's `printf` builtin reads as a
   newline, as POSIX `printf` does; `"$NAME"` is the whole value, a list being joined with spaces
   as fish joins it when it exports one. The record is then read exactly as point 4 reads every
   shell's. The probe is chosen by the shell's file name, as `probe_for` chooses nushell's
   (`binaries.rs:477-482`): `nu` and `fish` have their own, every other name gets the POSIX one.
   A shell that cannot run the POSIX probe (pwsh, tcsh) prints no record with exactly two markers,
   so the answer is `could_not_check`, never `unset`; that is argued from point 4, not tested.
   Like the POSIX probe, both read a variable whether or not the shell exports it. Fish is not
   installed on the planning machine (checked 2026-11-16), so T009's fish tests return early there
   naming it; the probe is verified only where they run.
4. **The record is read whole, or not at all.** The reader takes stdout as bytes, capped (item 6),
   and requires `M` to occur exactly twice. Fewer: the shell did not answer (`Err`). More: the
   output repeated the marker, which a probe that echoes its own command line would do (`Err`,
   "the login shell's output repeated the probe's marker"). Between the first `\nM:` and the next
   `:M\n` is `set:<value>` or `unset:`; anything else is `Err`. The value is every byte between
   `set:` and `:M`, so it is never cut at a newline into a shorter, different key.
5. **What a key can be.** `Set` requires a value that is valid UTF-8, non-empty, at most 4096
   bytes, and free of control characters (U+0000 to U+001F and U+007F), which is what an HTTP
   header value can carry without folding. Otherwise the answer is `Unusable` with one of "is set
   to an empty value", "holds more than one line", "holds a control character", "is longer than
   4096 bytes", "is not valid UTF-8", and the value is never quoted. An empty value is decided
   here as not usable: a key cannot be empty, and sending one would turn "not set" into a 401.
   `Unusable` becomes the `variable_unusable` outcome and no request is sent.

**What this framing guards against, said plainly.** The rc files run in the very shell that prints
the answer. A hostile rc file controls that shell's output entirely: it can read the command it was
given (and so `M`), replace `printf`, or print any record it likes. Nothing here can tell a forged
record from a real one, and nothing claims to. The random marker and the exactly-twice rule guard
against accidental output: a `.zlogout` that prints a line after the probe (zsh runs logout files
when a login shell exits), an rc file that echoes a greeting containing a fixed string, a
`set -x` trace. The login files are the user's own code, which Tervin already runs for `PATH`
(`search_path_from`, `binaries.rs:429-471`).

**What could go wrong**:

- *A chatty rc file.* Round 1's input, a `.zlogout` printing the old fixed marker and
  `forged-key` after the probe, won a last-line parser. With a per-call marker it cannot print
  `M`, and the reader no longer takes "the last marked line". Covered by a test with real zsh.
- *Unset against empty.* Answered by points 2 and 5.
- *nushell*: answered by point 3.
- *Secrets* (**Round 1**, reworded): the value passes through the shell's memory, the pipe, a
  `String` in Tervin, the header map, and reqwest's and rustls's buffers, and none of them is
  zeroised. What is promised is narrower and true: the value is not written to a file, not
  logged, not sent across IPC, not cached between presses, and not sent anywhere but the one host
  the row names.
- *Side effects*: `-lic` runs the user's interactive login files on every press. Round 1's input,
  an rc file containing `touch ~/probe-ran`, creates that file on each press. That is the cost of
  reading a variable only the login shell has, it is said on the button (plan Q5), and a test with
  real shells shows it rather than hiding it.

**Tests** (T009, in `binaries.rs`, each with `HOME` at a temporary directory and the shell named
by path; `/bin/sh`, `/bin/zsh` and `/bin/bash` ship with macOS, and a test returns early naming the
shell where one is absent, as the nushell one does where `nu` is and, **round 2**, the fish ones
where `fish` is):
`a_variable_exported_in_the_login_profile_is_read_through_the_login_shell` (sh, zsh, bash, nu;
round 2 adds fish, with `set -gx NAME value` in `$HOME/.config/fish/config.fish`),
`a_variable_the_login_shell_does_not_have_is_unset_and_that_is_an_observation` (sh, zsh, bash, nu;
round 2 adds fish),
`a_variable_set_to_the_empty_string_is_set_and_unusable_and_not_unset` (round 2 adds fish, with
`set -gx NAME ''`),
**round 2** `a_multiline_value_in_fish_is_read_whole_and_unusable` (fish, `set -gx NAME
abc\nDEF`, where the unquoted `\n` is fish's newline escape: `Unusable`, and neither half appears
in the result),
`a_value_holding_a_newline_or_a_carriage_return_is_unusable_and_never_shortened` (`abc`, newline,
`DEF`; and `abc\rDEF`: `Unusable`, and neither `abc` nor `DEF` appears in the result),
`a_login_shell_that_does_not_answer_could_not_be_checked_and_is_not_unset`,
`rc_file_chatter_around_the_marker_is_not_mistaken_for_the_value`,
`a_logout_file_printing_a_forged_record_after_the_probe_does_not_win` (real zsh, `.zlogout`),
`output_that_repeats_the_marker_could_not_be_read` (an rc file that echoes
`$ZSH_EXECUTION_STRING`),
`the_login_files_run_on_every_read_and_that_is_observable` (an rc file touching a file in the
temporary `HOME`: present after one call),
`a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs` (`A;B`, `$(x)`, a newline,
the empty string),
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
/// GET, no body, PROBE_TIMEOUT for the whole exchange, redirect::Policy::none(), no proxy.
/// The only network call this feature adds. Takes the full URL so a test can point it at a
/// loopback server; production callers build it from a ModelsRoute and nothing else.
pub async fn request_models(url: &str, route: &ModelsRoute, key: &str) -> ModelsReply

/// What one reply established. `Listed` only for a reply whose shape the route's own
/// decoder accepted; everything else is the existing three-way answer.
pub enum ModelsReply {
    Listed { models: usize, more: bool },
    Refused,
    Undecided(String),   // a reason built by Tervin from a status, a kind of error or a bound
}
```

`is_refusal` becomes `pub(crate)`. **Round 1: the reply is read by the route's own decoder**, and
`parse_model_list` (`local/mod.rs:574-592`) is not used, because it returns an empty list both for
`{"data":[]}` and for a body that is not a list at all. `ModelsRoute` gains a `shape: ListShape`,
one arm per provider, and each decoder accepts only:

| Route | A list | Each entry | "There are more" |
|---|---|---|---|
| Anthropic `GET /v1/models` | top-level object with `data`, an array | an object with a non-empty string `id` | `has_more` is `true` |
| OpenAI `GET /v1/models` | top-level object with `data`, an array | an object with a non-empty string `id` | never; the reference documents no pagination for this route |
| Google `GET /v1beta/models` | top-level object with `models`, an array; or (**round 2**) a top-level object with no `models` whose only key, if any, is `nextPageToken` holding a string: `{}` and `{"nextPageToken":"next"}` are both empty pages, because Google's JSON is proto3's mapping, which omits an empty repeated field whatever else the reply carries (inferred from the documented response schema and the mapping, not observed) | an object with a string `name` of the form `models/<id>`, where (**round 2**) `<id>` is non-empty and holds no `/`, the `{model}` segment of the reference's `models/{model}` resource name | `nextPageToken` is a non-empty string |

An empty array is a valid list (`Listed { models: 0 }`). `{}` (except Google's empty form above),
`{"error":"bad"}`, `{"data":[{}]}`, HTML, or a `data` that is not an array is
`Undecided("the reply was not a model list")`, never "Connected, zero models". **Round 2**, on
the Google route: `{"models":[{"name":"models/"}]}` names no model and is `Undecided`, as are a
`name` without the prefix and one with a second `/`; an object with no `models` that holds any
key besides `nextPageToken` (`{"error":{"code":400,"message":"x"}}`,
`{"nextPageToken":"next","error":{}}`) or a `nextPageToken` that is not a string is `Undecided`, so
an error-shaped reply is never an empty page. With `models` present, keys besides `models` and
`nextPageToken` are ignored, as `first_id` and `last_id` are on Anthropic's route. `models` is the
number of entries in this reply; when `more` is true the sentence is "N models listed in this
reply; the provider says there are more", and no second request is sent, because a press sends
one request. All three shapes are from each vendor's public reference; round 1 checked Google's
host, path and header against Google's documentation and found them right, and found the shared
parser wrong. None of the three has been observed from this machine; T015's live run is the
first, and the live test asserts the decoder accepts the real reply.

**Round 1: proxies are not used.** The client is built with `.no_proxy()`
(`reqwest` 0.12.28, `async_impl/client.rs:1427`), so `HTTPS_PROXY`, `HTTP_PROXY` and `ALL_PROXY`
in Tervin's environment are ignored for this request and the TCP connection goes to the host the
button named. The reason: the `OUTBOUND` row and the button name one destination, and a proxy is a
second party on the connection that neither names. What a proxy would have seen is narrower than
the earlier draft implied: for an `https` URL through a plain HTTP proxy, a `CONNECT` to the
provider's host and port and the TLS stream, not the key. A network that requires a proxy for
egress gets `Undecided` with the transport error's kind, which is the honest answer. What an
`ALL_PROXY=socks5://...` would have done without the `socks` feature was not checked and no longer
matters to this client. SECURITY.md's sentence that "reqwest consults `ALL_PROXY`/`HTTP_PROXY`/
`HTTPS_PROXY`" (`SECURITY.md:160`) stays true of the local adapter's client and gains "except the
provider test, which uses no proxy".

**Round 1: bounds.** The request has one deadline, `PROBE_TIMEOUT`, set with
`RequestBuilder::timeout`, which reqwest applies from connecting until the body has been read. The
body is read in chunks and abandoned past 1 MiB (`MODELS_REPLY_LIMIT`, with its reason: a
list of a few hundred models at well under a kilobyte each is a fraction of it, and a reply past it
is not a list a person needs counted; argued, not measured against a real reply), giving `Undecided("the reply was larger than 1
MiB")`. A non-success status is reported from the status alone: the body is not read, so a 401
whose body quotes the key (`{"error":"bad key SENTINEL"}`) never reaches a reason.

**The count.** A `Site` for `crates/agent-runtime/src/models.rs` joins `OUTBOUND`
(`nothing_leaves_this_machine.rs:189`), its `reaches` naming all three hosts
(`api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`) and the press that
sends, its `carries` naming one header and no body. In the same commit, together: `NUMERAL`
(`:689-692`) gains `"Ten"`, without which a tenth site panics on the index instead of failing with
the test's message; SECURITY.md's section says **"Ten, as of this writing"** and **"Eight reach
something"** (today "Nine" and "Seven", `SECURITY.md:140-142`) with one row for the file naming
the three hosts; and the `Site`'s doc comment's count. The plan and T010 said "Seven"; that was
true of the tree the plan read.

**What could go wrong**:

- *The count test cannot say ten*: answered above (round 1 confirmed the panic).
- *A redirect.* reqwest follows up to ten redirects by default and drops `Authorization` on a
  cross-host hop but not `x-api-key` or `x-goog-api-key` (research.md R2.5). With
  `Policy::none()` a 3xx is `Undecided` with the status and the target is never contacted. Round
  1 checked this against reqwest 0.12.24's redirect code and agreed.
- *A proxy in the environment*: answered above.
- *A 200 that is not a model list*, *Google's shape*, *counting*: answered above.
- *Secrets in a reason.* Every reason is built by Tervin: the status line, or the error's kind
  (`timeout`, `connect`, `tls`, `decode`, `body too large`) from `reqwest::Error` with
  `without_url()` applied; the response body is never quoted. A key holding a newline or another
  control character never reaches header construction: `login_env_var` and the Tervin-environment
  path apply the same check (item 4, point 5) and answer `variable_unusable`. If header
  construction still fails, the reason is "the key cannot be sent as a header" and nothing is
  sent. `identify::without_credentials` is not a key scrubber and is not described as one.

**Tests** (T010, against hand-written HTTP servers on loopback that record the whole request):
`a_test_connection_sends_the_key_as_a_header_and_nothing_else`,
`a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named`,
`the_key_of_one_provider_is_not_sent_to_another_provider_s_host`,
`a_401_is_undecided_with_the_status_in_the_reason` (round 1: its body quotes the key, and the
reason does not),
`a_refused_connection_is_the_only_outcome_reported_as_an_absence`,
`a_200_that_is_not_a_model_list_is_undecided_and_counts_no_models` (round 1: `{}`,
`{"error":"bad"}`, `{"data":[{}]}`, `{"data":{}}`, HTML),
`an_empty_list_is_listed_with_zero_and_is_not_undecided`,
`a_google_reply_is_read_from_models_and_names` (`{"models":[{"name":"models/gemini-example"}]}`
is one model; a `data` array on the Google route is not a list),
`a_reply_that_says_there_are_more_is_counted_as_this_reply_only` (`has_more: true`;
`nextPageToken`), **round 2** `a_google_entry_with_nothing_after_models_is_not_a_model`
(`{"models":[{"name":"models/"}]}`, `{"models":[{"name":"gemini-example"}]}`,
`{"models":[{"name":"models/a/b"}]}`: each `Undecided`),
`a_google_reply_with_only_a_continuation_is_an_empty_page_that_says_there_are_more`
(`{"nextPageToken":"next"}` is `Listed { models: 0, more: true }`; `{}` is `Listed { models: 0,
more: false }`), `a_google_error_object_is_never_an_empty_page`
(`{"error":{"code":400,"message":"x"}}`, `{"nextPageToken":"next","error":{}}`,
`{"nextPageToken":5}`: each `Undecided`),
`a_reply_larger_than_the_limit_is_undecided_and_reading_stops`,
`a_host_that_accepts_and_never_answers_is_undecided_inside_the_probe_timeout`,
`a_host_that_sends_headers_and_then_stalls_the_body_is_undecided_inside_the_probe_timeout`,
`a_proxy_in_the_environment_is_not_used` (`HTTP_PROXY` and `ALL_PROXY` pointed at a recorder, the
target a plain-http loopback server: the target receives the request and the recorder nothing;
run under the file's environment lock),
`the_reason_a_test_failed_never_contains_the_key`; for Google (T016),
`the_google_request_carries_its_key_in_the_header_the_table_names`; in the tree and extended,
`every_outbound_network_call_site_is_named_and_justified` (`nothing_leaves_this_machine.rs:518`)
and `the_security_document_enumerates_exactly_the_call_sites_this_test_declares` (`:673`); live,
behind `TERVIN_LIVE_PROVIDERS=1`,
`the_real_anthropic_and_openai_hosts_answer_a_models_request_with_the_header_the_table_names`,
which also asserts the decoder accepts each real reply.

### 6. Resolution and the CLI status form, in the host (T011, T012, T013)

**Proposed**, in `crates/tervin-app/src/providers.rs`:

```rust
fn test_with(provider: &Provider, action: TestAction, url: &str,
             env: impl Fn(&str) -> Option<OsString>,
             login: impl Fn(&str) -> Result<LoginVar, String>) -> TestResult
fn cli_status(provider: &Provider,                 // Round 2: locate_cached + run_briefly_bounded,
              locate: impl Fn(&str, Instant) -> Option<Located>) -> TestResult
                                                   // one 3000 ms deadline for both
```

**Round 2: the CLI is resolved without starting a shell.** Round 1's design resolved it with
`binaries::spawn_name` (T012). Round 2's input: `provider_test(openai, cli_status)` with no cached
login PATH and a `.profile` that backgrounds an endless writer to stdout. `spawn_name` calls
`which` and then `locate` (`binaries.rs:282`, `:273`, `:232`), which starts the login shell
through `search_path_from` and the unchanged `run_briefly` (`binaries.rs:429-471`, `:509`): its
reader is an unbounded `read_to_end`, the background writer keeps the pipe open after the lookup
stops waiting, and neither the CLI's 64 KiB cap nor its 1500 ms deadline governs that subprocess.
Now `cli_status` takes one deadline, `Instant::now() + CLI_DEADLINE` (3000 ms: 1500 ms, the
figure the earlier design gave the CLI alone, until research.md R4.2 measured `muse usage --json`
at 1.41 to 1.63 s; now twice the slowest observation), and spends it on both steps:

1. `binaries::locate_cached(cli, deadline)` (item 1), which starts no shell and returns by the
   deadline. `Some(OnPath(p))` or `Some(OnLoginPath(p))` goes on to step 2 with that absolute
   path. Any other answer is `could_not_check` and nothing is spawned: `None` with "Tervin has not
   read your login shell's PATH yet, so it did not look for <cli>."; `Some(NotInstalled)` with
   "<cli> is on neither PATH."; `Some(Unproven { reason })` with the reason, which includes
   (**round 3**) "could not check in time". A lookup answer that arrives after the deadline is
   never seen by `cli_status` (item 1, round 3), so it cannot lead to a spawn.
2. `run_briefly_bounded(Command::new(path).args(verb), deadline, CLI_OUTPUT_LIMIT)`, whose
   deadline is the same `Instant` (T009 defines its `deadline` parameter as an `Instant` for this
   reason), with stdin closed. **Round 3**: `run_briefly_bounded` spawns nothing when its deadline
   has already passed and returns its timeout outcome ("could not check in time"), so a lookup that
   answered at the last instant does not start a CLI the bound cannot cover.

No path in `provider_test` reaches the PATH runner: `providers.rs` and `models.rs` call none of
`spawn_name`, `spawn_name_for`, `which`, `locate`, `run_briefly` or `run_briefly_for_status`, which
the source scan in T013 holds, and the status-path test in its own binary (item 1) drives the
CLI action with an empty cache and asserts no shell ran. `login_env_var` spawns `$SHELL` itself,
which is the one shell a `request` press is documented to start, under its own bounded runner.

Resolution order for `request`: Tervin's environment, then `login_env_var`. A value in Tervin's
environment passes the same check as one from the login shell (item 4, point 5): an empty value
there is treated as a removal, as `LaunchConfig.env` treats one, and resolution goes on to the
login shell; a non-empty value that fails the check is `variable_unusable` and the login shell is
not asked. A login shell that did not answer is `could_not_check` with the reason, never
`variable_unset`. `cli_status` runs only for the `cli_status` action (item 2). The CLI is run with
stdin closed; its own output never crosses IPC, only the verb that ran and one of signed in, not
signed in, could not check.

**Round 1: output is bounded, and so is the whole operation.** `run_briefly_for_status`
(`binaries.rs:529-571`) reads the child's stdout with `read_to_end`, unbounded, and waits a second
full `limit` for the pipe after the child exits (`:567-570`), so a timeout does not bound either
the bytes or the time. `tervin_core::binaries` gains `run_briefly_bounded(command, deadline,
max_bytes)`: one deadline for the child's exit and the pipe's drain together; the reader takes at
most `max_bytes + 1` bytes (`Read::take`) and the child is killed when that is exceeded; past the
deadline the reader is abandoned and holds at most that many bytes. `login_env_var` and
`cli_status` use it with 64 KiB (`SHELL_OUTPUT_LIMIT`, `CLI_OUTPUT_LIMIT`, with their reasons: the
probe's own record is at most 4 KiB plus two markers, and a status verb prints a line or a small
JSON object; argued, not measured), and exceeding it is `could_not_check` with "printed more than
64 KiB". `search_path_from` keeps `run_briefly`; changing the PATH probe is not this feature.

**What could go wrong**:

- *The CLI's verdict is unverified.* What `claude auth status --json`, `codex login status` and
  `muse usage --json` print and exit with was not read from the binaries (research.md R4); T012
  records it first, before any verdict is coded. **Round 1**: the recognised verdicts are exactly
  those T012 records, matched on exit status and, where the CLI prints JSON, on the field T012
  names; any other output, including JSON of an unfamiliar shape with exit 0, is
  `could_not_check`, never `signed_in`. Whether each verb reaches the network is unknown. If it
  does, that is the agent program's connection, not Tervin's process, and it is outside
  `OUTBOUND` for the reason SECURITY.md gives for agents.
- *Honesty*: `Signed in` means the CLI said so in this window. It is not a reply from the
  provider and is never drawn as `Connected`.
- *Stray output*: `run_briefly_bounded` discards stderr, as `run_briefly_for_status` does
  (`binaries.rs:535`), and returns stdout to `cli_status`, which parses it for the verdict and
  drops it. A CLI that prints an account address or a key has it read into memory, bounded, and
  forwarded nowhere.

**Tests** (T012, T013): `a_cli_status_answer_is_attributed_to_the_command_and_is_signed_in_never_answered`,
`a_cli_that_does_not_answer_in_time_could_not_be_checked`,
`a_cli_that_exits_in_a_way_tervin_does_not_recognise_could_not_be_checked` (round 1: exit 0 with
`{"unexpected":true}`),
`the_cli_is_run_with_stdin_closed`, `the_cli_s_own_output_is_not_forwarded_to_the_window` (a
stand-in printing an address and a sentinel key: neither is in the serialised result),
`a_cli_that_prints_without_end_could_not_be_checked_and_is_stopped`,
`a_grandchild_holding_the_pipe_does_not_extend_the_deadline` (in `binaries.rs`, for
`run_briefly_bounded`),
`a_key_typed_into_the_app_is_in_no_file_under_the_config_dir`,
`nothing_in_the_provider_path_can_print_a_key`,
`no_provider_type_that_holds_a_value_derives_debug_or_serialize`, and, **round 2**,
`nothing_in_the_provider_path_can_start_a_shell_to_find_a_binary` (the same source scan as the
one before it, over `spawn_name`, `spawn_name_for`, `which(`, `locate(`, `run_briefly(` and
`run_briefly_for_status`) and `a_cli_whose_lookup_cannot_answer_in_time_could_not_be_checked_and_nothing_ran`
(the lookup answering `Unproven` with "could not check in time", round 3's reason in place of
round 2's in-flight one: `could_not_check` with that reason, and the
stand-in CLI's marker file absent; `cli_status` takes the lookup as a parameter for this, as T007's
`status` does, and production passes `binaries::locate_cached`). **Round 3**:
`a_lookup_that_answers_after_the_deadline_starts_no_cli` (`cli_status` given
`locate_cached_over` with a resolver that sleeps past the 1500 ms and then answers `OnPath` with
the stand-in CLI: `could_not_check` with "could not check in time"; the test then waits until the
resolver has answered and asserts the stand-in's marker file is still absent) and, in
`binaries.rs`, `a_runner_whose_deadline_has_passed_starts_nothing` (`run_briefly_bounded` with a
deadline in the past and a command that would touch a marker: the timeout outcome, no marker).

## Where a key lives, and what proves it

From plan.md, with the places in the tree. A key is the value of an environment variable.
**Round 1 corrected this section**: the earlier draft said a key "exists in three places and no
fourth" and is "held nowhere", which is false of memory. A key read for a test passes through the
login shell's memory, a pipe, a `String` in Tervin, a header map, and reqwest's and rustls's
buffers, and none of them is zeroised. Where a key starts is one of:

1. Tervin's own process environment, where the user's launch put it.
2. The user's login shell, read through a pipe for one request when (1) has nothing (item 4).
3. One `LocalModelRuntime`'s memory, for a key typed into "Add a model endpoint", until the
   window closes: `add_saved_endpoint(endpoint, typed_key)`
   (`crates/agent-runtime/src/registry.rs:174`), held in the private `api_key` field
   (`local/mod.rs:288`) of a type that derives no `Debug`.

What is promised, and held by the rows below, is: **no persistence, no IPC, no log**, no cache
between presses, and no destination but the one host the row names. Nothing promises the memory
is scrubbed.

| Rule | How it is held | Test |
|---|---|---|
| Never written to a plain file | No path in `models.rs` or `providers.rs` opens a file for writing; the value read from the login shell is passed to one request and dropped. | `a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere`, `a_key_typed_into_the_app_is_in_no_file_under_the_config_dir` (which widens `a_key_typed_into_settings_never_reaches_agents_toml`, `commands.rs:11651`) |
| Never logged | `models.rs` and `providers.rs` contain no log or print macro; a failure reason is built by Tervin from a status, an error kind or a bound, never from the response body or the request. | `nothing_in_the_provider_path_can_print_a_key` (source scan), `the_reason_a_test_failed_never_contains_the_key` |
| Never sent to the window | The wire types hold a variable's name, a `set` flag and where it was found; no field is filled from a value; the CLI's output does not cross. | `the_status_wire_type_has_no_field_a_key_could_sit_in`, `the_test_result_wire_type_has_no_field_a_key_could_sit_in`, `the_cli_s_own_output_is_not_forwarded_to_the_window` |
| Never sent anywhere but its provider | `provider_test` takes a provider id and a closed action and nothing else; host, path, header and variable come from one row; the client follows no redirect and uses no proxy. | `a_test_connection_sends_the_key_as_a_header_and_nothing_else`, `a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named`, `the_key_of_one_provider_is_not_sent_to_another_provider_s_host`, `a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent` |
| Never in a process's argv | The login shell is handed the variable's name; the value comes back on stdout. The name is checked as an identifier first. | `the_login_shell_is_handed_the_name_and_never_a_value`, `a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs` |

## What round 1 was asked to try (kept for the record; each is answered in the table at the end)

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

## Round 1 findings and answers

Round 1: NO-GO, 2026-11-15, against `7657e03` (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`,
section "009"). One row per finding. "Accepted" means the design changed as the answer says;
"Agreed, no change" means the reviewer refuted a risk the gate raised and the gate keeps what it
proposed; "Disputed" would mean this file disagrees, with the line that shows why. No finding is
disputed. Each cited line was re-read at `5fc74f1`.

| # | Round 1 finding | Answer | Where it now lives |
|---|---|---|---|
| 009-1 | Discovery source: CONFIRMED. Calling `discover_snapshot` for the status sends requests and spawns probes (`commands.rs:3422-3427`); choose a hook, display-only inputs, or a host cache | Accepted: a host cache, `AppState.discovery`, written by `agents_discovery`, the one production caller of `discover_agents` (`commands.rs:3432`); last-started discovery wins. The code does not make this wrong. | Item 1 "where the rows come from"; plan.md "Round 1 amendments" 1; T023 |
| 009-2 | Login shell during status: CONFIRMED before the first PATH resolution; the gate's automatic-retry explanation REFUTED (`binaries.rs:232-238`, `:338-340`, `:390-405`) | Accepted, and the explanation corrected in item 1. `providers_status` calls `locate_cached`, which never starts a shell and holds the lock across check and lookup. | Item 1; plan.md amendment 1; T023 |
| 009-3 | Status endpoint secrets: userinfo REFUTED via `Discovery.path`; query/path key CONFIRMED | Accepted: `Discovery.path` is the origin under spec 007's C4, so the row's address carries neither. | Item 1; spec 007 C4, T018 |
| 009-4 | Wire spelling: CONFIRMED (`snake_case` gives `open_ai`) | Accepted and built: `lowercase`, `openai`, in `4e91de2` on `wave-1-providers`, held by `a_provider_id_is_one_lowercase_word_on_the_wire`. | Provider table; T001 (built), T002 |
| 009-5 | `provider_test` exposure: CONFIRMED within the fixed table; repeated calls run login files and send the key to the provider; extra fields must never be consulted | Agreed as described; no rate limit is added (none was asked for). The body has no parameter through which a URL could arrive; no test sends a raw IPC object, and the gate says so. | Item 2 "IPC exposure" |
| 009-6 | Honesty: 401 and shell timeout semantics REFUTE "401 means no key", as required semantics, not existing evidence | Agreed; the gate now says these are required semantics held by tests. | Item 2; T010, T011 |
| 009-7 | Consent: "no request at mount" not established until 009-1 is resolved; a page script can invoke without a press | Accepted: 009-1 establishes it; the boundary is described as the window's, with no new approval mechanism. | Item 2 "Consent" |
| 009-8 | `Discovery.endpoint` secrets: userinfo REFUTED; query key CONFIRMED | Accepted: `EndpointObservation` holds no address and no reason; the address is `Discovery.path` (origin). | Item 3 |
| 009-9 | Duplicate outcome: CONFIRMED (`{"data":[]}` is both `observed` and `answered`); remove `endpoint.outcome` | Accepted, and `reason` goes with it (it is `Presence::Unproven`'s). T006 now lands after spec 007's T023. | Item 3; plan.md amendment 2; T006 |
| 009-10 | Fixed shell marker: CONFIRMED (a `.zlogout` printing the marker and a forged key after the probe wins a last-line parser) | Accepted: a fresh marker per call and an exactly-twice rule; the last-line rule is gone. Test with real zsh. | Item 4, points 1 and 4; plan.md amendment 3; T009 |
| 009-11 | A random marker as a complete defence against a hostile rc file: REFUTED | Agreed, and said plainly in item 4: the rc file controls its own shell's output; the marker guards against accidental output only. | Item 4 "What this framing guards against" |
| 009-12 | Unset against empty: CONFIRMED | Accepted: `${NAME+set}` says presence explicitly; an empty value is `Unusable` ("is set to an empty value"), decided separately from unset, and no request is sent. | Item 4, points 2 and 5; T009 |
| 009-13 | nushell unset: CONFIRMED for `$env.NAME` | Accepted: `$env.NAME?`, the optional cell path, with its own unset branch; verified only where `nu` is present. | Item 4, point 3; T009 |
| 009-14 | Identifier validation: REFUTED if implemented as proposed; production names come only from the table | Agreed, no change; the four inputs are named in the test. | Item 4 tests; T009 |
| 009-15 | Secret memory: CONFIRMED documentation error ("held nowhere", "three places and no fourth") | Accepted: the promise is no persistence, no IPC, no log, no cache between presses, one destination; memory is not scrubbed and nothing says it is. | "Where a key lives"; plan.md "Where a key lives"; T020 |
| 009-16 | Shell side effects: CONFIRMED (`touch ~/probe-ran` runs on a press); `/bin/sh` alone cannot establish zsh logout or nushell behaviour | Accepted: tests with real `/bin/sh`, `/bin/zsh`, `/bin/bash` and `nu` where present, including one that shows the login files run on every read. | Item 4 tests; T009 |
| 009-17 | OUTBOUND count: CONFIRMED (nine to ten; `NUMERAL` stops at "Nine", `nothing_leaves_this_machine.rs:689-692`) | Accepted: `NUMERAL` gains "Ten"; SECURITY.md says "Ten" and "Eight reach something"; the `Site` and the SECURITY.md row name all three hosts; one commit. | Item 5 "The count"; T010 |
| 009-18 | Redirect: REFUTED for `Policy::none()` | Agreed, no change; the test stays. | Item 5; T010 |
| 009-19 | Proxy: CONFIRMED as unspecified | Accepted: the client uses `.no_proxy()`; the reason and SECURITY.md's corrected sentence are in item 5; a test points the proxy variables at a recorder. | Item 5 "proxies are not used"; plan.md amendment 4; T010, T020 |
| 009-20 | 200 non-list: CONFIRMED (`{}`, `{"error":"bad"}`, `{"data":[{}]}`) | Accepted: a decoder per route validates the list and each entry; an empty list stays a success. | Item 5 table; plan.md amendment 4; T010 |
| 009-21 | Google shape: CONFIRMED parser mismatch | Accepted: Google's decoder reads `models[].name`; `parse_model_list` is not used for any provider route. | Item 5 table; T010, T016 |
| 009-22 | Counting: a page plus a continuation is a count in that reply | Accepted: `more` on the result, "N models listed in this reply", no automatic second request. | Item 2 (`TestResult.more`), item 5; T010, T002 |
| 009-23 | Newline key and error bodies: CONFIRMED test obligation | Accepted: a control character in a key is `variable_unusable` before any header is built; a non-success body is not read, so a 401 quoting the key never reaches a reason; both tested. | Item 4 point 5, item 5; T009, T010 |
| 009-24 | CLI verdict: CONFIRMED unverified; an unfamiliar shape with exit 0 must be `could_not_check` | Accepted: verdicts are exactly those T012 records from the real binaries; anything else is `could_not_check`. | Item 6; T012 |
| 009-25 | CLI honesty and stray output: automatic forwarding REFUTED by the restricted result; stdout still reaches the caller | Agreed: stdout is parsed for the verdict and dropped, and now bounded. | Item 6; T012 |
| 009-26 | The Google host, path and header match Google's documentation; the shared parser is what was wrong; Google paginates; nothing authenticated was verified | Agreed. The route stands, marked unverified until T015's live run, which also asserts the decoder accepts the real reply. | Provider table; item 5; T015 |
| 009-27 | P2 the promised CLI fallback cannot be selected (`plan.md:247-252`) | Accepted: a closed `TestAction` (`request`, `cli_status`) validated against the row; no command text, URL or variable is an argument. The spec's fallback is kept, not removed. | Item 2; plan.md amendment 5; T002, T004, T012, T014 |
| 009-28 | P2 a line protocol can truncate a key into a different valid key | Accepted: the record is read whole between two markers; a value with a newline or carriage return is `Unusable` and never shortened; tests for both. | Item 4 points 4 and 5; T009 |
| 009-29 | P2 output limits are missing (`binaries.rs:544-547`) | Accepted: `run_briefly_bounded` with one deadline and a byte cap for the shell and the CLI (64 KiB); the HTTP body is capped at 1 MiB inside `PROBE_TIMEOUT`. | Item 5 "bounds", item 6; plan.md amendment 6; T009, T010, T012 |
| 009-30 | P2 status's "spawns nothing" test does not prove its claim (T007) | Accepted: a test in its own binary drives the production status body with an empty login-PATH cache and an rc file that writes a sentinel, with a control that shows the spawn is visible. | Item 1 tests; T023 |
| 009-31 | Verdict: none of this inherently requires an architectural change | Agreed. The cache is a field on `AppState` filled by the existing discovery; the rest is inside the planned modules and `binaries.rs`. | — |

A finding that needs an architectural change stops the feature. Round 1 named none for 009.

## Round 2 findings and answers

Round 2: NO-GO, 2026-11-16, against `ce69d93` (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`,
section "009"). It closed every round 1 row but 009-3, 009-8, 009-20, 009-21 and 009-29, and the
closed rows are not repeated here. One row per item it left open or raised; the new findings are
numbered 009-N1 onwards in the record's order. "Accepted" means the design changed as the answer
says; "Disputed" would mean this file disagrees, with the line that shows why. Nothing is disputed.
Each cited line was re-read at `5fc74f1`.

| # | Round 2 said | Answer | Where it now lives |
|---|---|---|---|
| 009-3 | OPEN: the cached `Discovery.path` still carries `\key\<secret>` for `https://host\key\<secret>/v1` until 007's origin helper is corrected | Accepted. Spec 007's round 2 answer derives the origin from `reqwest::Url`'s parse with a constant fallback; this feature displays no cached address before that version of 007's T018 has landed, and T008's wire test gains the backslash input. | Item 1 "Endpoint addresses"; tasks.md "Dependencies"; T008 |
| 009-8 | OPEN: the address inherited from `Discovery.path` has the same counterexample (`review-gate.md:363-367`) | Accepted, as 009-3. `EndpointObservation` still holds no address. | Item 1, item 3; T006, T008 |
| 009-20 | OPEN: `{"models":[{"name":"models/"}]}` passes and counts an entry with no model | Accepted: a Google entry's `name` is `models/<id>` with `<id>` non-empty and holding no `/`; anything else is `Undecided`. | Item 5 table and the paragraph after it; T010 |
| 009-21 | OPEN: `{"nextPageToken":"next"}` is refused although it is an empty page with a continuation | Accepted: an object with no `models` whose only key is `nextPageToken` holding a string is an empty page (`more` when the token is non-empty); any other key, or a non-string token, is `Undecided`, so an error-shaped object never becomes an empty page. Inferred from the documented schema and proto3's JSON mapping, not observed. | Item 5; T010 |
| 009-29 | OPEN: T012 still calls `spawn_name`, which with an unread login PATH reaches the unbounded PATH probe before the bounded CLI runner | Accepted: `cli_status` resolves through `locate_cached` and runs through `run_briefly_bounded`, both under one `CLI_DEADLINE` (3000 ms since research.md R4.2); no path in `provider_test` reaches `spawn_name`, `which`, `locate` or `run_briefly`, held by a source scan and by the own-binary status test driving the CLI action. | Item 6 "the CLI is resolved without starting a shell"; item 1 tests; T012, T013, T023 |
| 009-N1 | P2: CLI resolution escapes both new bounds (`tasks.md:311`; `binaries.rs:282`, `:334-351`, `:544-571`) | Accepted, as 009-29. `locate_cached` also gained a deadline (item 1), because a blocking acquisition of `LOGIN_PATH` could itself outlive the caller's bound; spec 008's probe uses the same function. | Item 1, item 6; T012, T023 |
| 009-N2 | P2: the amended probe breaks fish login shells (`review-gate.md:409-418`; `tasks.md:234-238`) | Accepted: a fish probe in fish's own syntax (`set -q`, `if ...; ...; else; ...; end`) with the same framing, chosen by the shell's file name; real-fish tests that return early naming fish where it is absent, as it is on the planning machine. | Item 4, point 3; T009 |
| 009-N3 | P2: Google's decoder mishandles both edges of its stated mapping (`review-gate.md:514`) | Accepted, as 009-20 and 009-21, with three tests. | Item 5; T010 |

Round 2's other checks found nothing to change: `discover_agents` has one production caller; the
specified lock scope keeps `retry_login_search_path` from clearing the cache between check and
lookup; the `locate("sh")` control does exercise shell startup; the framing does not truncate a
multi-line key; the Anthropic, OpenAI and Google shapes agree with the public references; and in
reqwest 0.12.28 `no_proxy()` covers `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY`.

Round 2 ruled every 009 correction to be within the existing architecture. None of the answers
above adds a module, a command or a stored value: they change `binaries.rs`'s lookup and probe
choice, the Google decoder and the order of two steps in `providers.rs`.

## Round 3 findings and answers

Round 3: NO-GO, 2026-11-16 (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`, section
"009"). It closed 009-20, 009-21, 009-N2 and 009-N3, which are not repeated here. One row per item
it left open and one for its new finding (009-R3-1). "Accepted" means the design changed as the
answer says; "Disputed" would mean this file disagrees, with the line that shows why. Nothing is
disputed. Each cited `binaries.rs` line was re-read at HEAD, whose code is `5fc74f1`'s.

| # | Round 3 said | Answer | Where it now lives |
|---|---|---|---|
| 009-3 | OPEN: a cached `Discovery` for `blob:https://s3cr3t.invalid/v1` still displays `https://s3cr3t.invalid` after 007's round 2 helper lands | Accepted. 007's round 3 answer prints an origin only for `http` and `https` and "the configured address" otherwise; this feature displays no cached address before 007's T018 in that form, and T008's wire test gains the `blob:` input. | Item 1 "Endpoint addresses"; tasks.md "Dependencies"; T008; spec 007 C4 |
| 009-8 | OPEN: the same input reaches `EndpointRow.address` through the cached `Discovery.path` | Accepted, as 009-3. | Item 1, item 3; T006, T008 |
| 009-29 | OPEN: with a resolved login cache and an inherited PATH beginning on a stalled filesystem, `locate_cached` enters blocking `metadata` after acquiring the guard and can exceed 1500 ms | Accepted. The whole lookup (lock, snapshot, `locate_with`) runs on a worker; the caller waits for its answer only until the deadline, and a late answer goes into a closed channel. `run_briefly_bounded` spawns nothing past its deadline. | Item 1 "the deadline covers the whole lookup"; item 6 steps 1 and 2; plan.md "Round 3 amendments" 1; T009, T012, T023 |
| 009-N1 | OPEN: the same filesystem input escapes the lookup deadline, though the old shell-probe escape is gone | Accepted, as 009-29. | Item 1; T023 |
| 009-R3-1 | P2: the deadline bounds lock acquisition but not the lookup under the lock (`review-gate.md:203`); a second lookup says discovery is in flight when none is; 008's probe inherits it. Cover filesystem resolution, keep the coherent snapshot, and do not assert discovery unless known | Accepted, all four parts. Worker with a deadline; the snapshot is one acquisition's clone, as `locate` already takes it; the reason is "could not check in time", which asserts no cause; one function serves the status rows, the CLI action and 008's probe. Workers are bounded at eight process-wide, with the reason. Tests: the deadline under a resolver that does not answer (a stand-in for a stalled mount, said so), a second lookup behind it, the eight-worker bound, a late answer that starts no CLI, and a runner past its deadline that starts nothing. | Item 1; item 6 tests; T009, T012, T023 |

Round 3's other checks found nothing to change and the gate keeps them: no specified route in the
provider path reaches `spawn_name`, `which`, `locate`, `search_path_from` or either old runner;
the request action's login-shell read uses the bounded runner directly; the output caps close the
earlier unbounded reader; the own-binary status test proves its no-spawn claim; no ordering with
`retry_login_search_path` or `login_path_is_resolved` changes the cache beneath an acquired guard;
fish's quoted list expansion agrees with the framing, and pwsh and tcsh correctly answer
`could_not_check`; Google's `models/{model}` pattern and `nextPageToken` support both decoder rules,
which remain an inference from the schema and not a live observation.

Round 3 ruled that no architectural change is needed. The answer changes the inside of one
function in `binaries.rs` and the reason it gives, and adds a check to `run_briefly_bounded`; no
module, command or stored value is added.
