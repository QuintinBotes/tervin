# Tasks: Model providers and keys

**Input**: Design documents from `specs/009-providers/`: [spec.md](spec.md), [plan.md](plan.md),
[research.md](research.md).

**Tests**: required. Each task names its tests first, as claims about behaviour; write them,
see them fail, then implement. Tests that need `/bin/sh`, a provider CLI or a live host return
early with the reason when it is absent or the gate variable is unset.

**Markers**: `[P]` can run in parallel with its neighbours (different files, no dependency).
`[US1]`, `[US2]`, `[US3]` are the spec's stories. `[REVIEW]` touches the IPC command surface or
the secret path and may not start until T005's review is recorded. `[BLOCKED: owner]` waits for
an answer from the owner.

**Line numbers** are the tree's on 2026-11-14 and other agents are editing `commands.rs` and
`ui/`. Re-read by symbol before editing.

## Phase 1: Work that needs no review

Nothing here adds a command, reshapes one, or handles a key's value. It can proceed while the
review of Phase 2 is pending. T002 to T004 are written against the wire types in plan.md,
Design; if the review reshapes them, these move with it.

- [x] T001 [US1] Provider table. Tests first, in `crates/agent-runtime/src/models.rs`:
  `every_registered_runtime_belongs_to_exactly_one_provider` (build `RuntimeRegistry::new(None)`,
  take every `runtime_id` plus every `GENERIC_AGENTS` id, and assert each maps through
  `provider_of` to one provider or is in `OWN_CONFIGURATION`);
  `each_of_the_five_providers_names_at_least_one_runtime_id`;
  `an_acp_agent_the_user_added_belongs_to_no_provider`;
  `claude_code_over_its_acp_bridge_is_anthropic_and_copilot_chooses_its_own`;
  `a_provider_with_a_route_names_the_variable_its_request_carries`. Then implement
  `ProviderId`, `Provider`, `ModelsRoute`, `KeyHeader`, `PROVIDERS`, `OWN_CONFIGURATION`,
  `provider_of` exactly as plan.md, Design. No `reqwest` in this task. Add `pub mod models;` to
  `crates/agent-runtime/src/lib.rs`. Same commit: `docs/ARCHITECTURE.md` names
  `agent-runtime/src/models.rs` in the agent adapters section (`docs.cratemap.test.ts`).
- [x] T002 [P] [US1] Row sentences and pills, pure. Tests first, in
  `ui/src/surfaces/settings/useproviders.test.ts`:
  `a_row_nobody_has_tested_says_not_tested_and_never_connected`;
  `connected_and_signed_in_are_reachable_only_from_a_test_result_with_a_time`;
  `a_401_reads_could_not_establish_with_the_status_and_never_no_key`;
  `no_key_is_said_only_when_the_variable_is_unset_and_the_cli_was_observed_absent`;
  `an_unproven_cli_reads_could_not_check_with_its_reason`;
  `a_cli_answer_reads_signed_in_and_names_the_command_that_said_so`;
  `every_pill_is_one_of_the_seven`; round 1 adds
  `an_unusable_variable_says_why_and_never_quotes_the_value`,
  `a_reply_with_more_says_listed_in_this_reply`, and
  `a_row_with_both_tests_labels_each_button_with_what_it_will_do`. Then add the wire types of
  plan.md, Design, as amended in round 1, to
  `ui/src/lib/api.ts` (`ProviderId` as `"anthropic" | "openai" | "google" | "meta" | "local"`,
  `TestAction`, `ProviderRow` with `tests`, `ProvidersStatus` with `discovered_at`, `TestResult`
  with `more`, `EndpointObservation` without `outcome` or `reason`) and write `subFor`,
  `pillFor`, `buttonLabelFor` in
  `ui/src/surfaces/settings/useProviders.ts`, with their strings in `ui/src/lib/strings.ts`.
  Every type added to `api.ts` is imported by `useProviders.ts` in this commit
  (`exports.reachable.test.ts`).
- [x] T003 [US3] The Local sentence, pure (same files as T002, after it). Tests first, in
  `ui/src/surfaces/settings/useproviders.test.ts`: `the_local_row_names_only_what_answered`
  (LM Studio answered with 2, 11434 refused: "LM Studio at 127.0.0.1:1234 answered with 2
  models. Ollama not answering on 11434.", pill `Partial`);
  `a_row_where_nothing_answered_is_nothing_answering_and_muted`;
  `every_address_answering_is_connected`;
  `an_undecided_address_reads_could_not_establish_and_is_not_an_absence`;
  `an_endpoint_is_named_by_the_product_its_reply_gave_and_otherwise_by_its_address`;
  `an_unset_key_variable_is_named_on_the_local_row`; round 1 adds
  `before_any_discovery_the_local_row_says_discovery_has_not_run`. Then write `localSubFor` and
  `localPillFor` in `useProviders.ts`, ordering answered, refused, undecided, each read from the
  endpoint row's `presence` (spec 007's `Presence`), not from an `outcome` field, which round 1
  removed.
  - Built 2026-11-16. The designed sentence's "Ollama not answering on 11434" is drawn as
    "Not answering: Ollama.": a refused endpoint's row carries no address (item 1, item 3), so
    the port is not on the wire and the label is the only name it has; refused rows are
    joined in one clause because nine built-in addresses would otherwise be nine sentences.
    The answered clause names the origin the host sends (`http://127.0.0.1:1234`), scheme
    included. A row where none answered and one could not be read is `Not reached`, not
    `Nothing answering`, because an unread address is not an absence.
- [x] T004 [US1] The panel from props. Tests first, in
  `ui/src/surfaces/settings/settings.providers.dom.test.tsx`, rendering
  `ui/src/surfaces/settings/providers.tsx` with fixture rows:
  `the_five_rows_are_drawn_in_the_order_the_host_returned_and_each_names_its_runtimes`;
  `agents_that_choose_their_own_provider_are_named_under_the_rows_and_inside_none`;
  `a_provider_with_no_registered_runtime_says_so_in_its_sub` (the Meta row before spec 003);
  `no_pill_carries_a_glow_or_an_animation_class`;
  `the_test_button_is_absent_and_not_disabled_where_the_row_has_nothing_to_test`;
  round 1: `a_row_offering_both_tests_draws_one_button_per_plan_and_each_sends_its_own_action`. Then write
  `providers.tsx` from Glow's `Panel`, `Pill` and `Button` (D:281, D:282, D:286, D:297, D:298),
  taking rows and callbacks as props. It is not mounted anywhere yet.
  - Built 2026-11-16 without the redesign (PR #193): each row is this branch's setting-row
    geometry (`controls.tsx`), with Glow's `Pill` (machine register) and `Button` (inline
    rung); not the design's section box (D:281-282). `prose.test.ts` names
    `providers.tsx` in `NO_CLAUSE_OF_ITS_OWN`, since its sentences are composed in
    `useProviders.ts`.

**Checkpoint**: the table, the sentences and the panel exist and are tested; nothing calls the
host and nothing is reachable from Settings.

## Phase 2: Review gate

- [x] T005 Write `specs/009-providers/review-gate.md`: the two commands with their exact
  signatures and wire types, the `Discovery.endpoint` addition to what `agents_discovery`
  returns, the secret table from plan.md ("Where a key lives, and what proves it"), and the
  threat list from plan.md, Review gate. Request the adversarial Codex review of it. Record each
  finding and its disposition in the same file. No `[REVIEW]` task starts before that record
  exists; a finding that changes a wire type is applied to plan.md, T002 to T004 and the tasks
  below before work resumes.
  - Ticked 2026-11-15 for the document only. `review-gate.md` is written against `5fc74f1`: six
    items (the two commands, `Discovery.endpoint`, `login_env_var`, `request_models` with its
    `OUTBOUND` row, the host's resolution and CLI form), each with its current shape at
    `file:line`, the proposed signature and wire types, what a caller sees, what could go wrong
    and the tests; the secret table; the threat list with inputs; the Google route that T016's
    answer adds, marked unverified. The review has not run. It is requested in
    `docs/superpowers/plans/2026-11-15-wave1-review-brief.txt`, the findings table is empty, and
    no `[REVIEW]` task starts until a verdict is recorded there. Found while writing it, and for
    the review to rule on: `OUTBOUND` holds nine sites, not six, so T010's count is "Ten" and the
    numeral array in `nothing_leaves_this_machine.rs` stops at "Nine"; the host keeps no
    discovery, so `providers_status` cannot both read it and spawn nothing.
  - 2026-11-15, round 1: NO-GO, recorded in
    `docs/superpowers/plans/2026-11-15-wave1-review-round1.md`. Every finding is answered in
    `review-gate.md`, "Round 1 findings and answers", and the wire types moved: `ProviderId` is
    `lowercase` (built in `4e91de2` on `wave-1-providers`), `ProviderRow.test` is `tests` with a
    closed `TestAction`, `CliPresence.located` is an `Option`, `ProvidersStatus` gains
    `discovered_at`, `TestResult` gains `more` and the `variable_unusable` outcome,
    `EndpointObservation` loses `outcome` and `reason`, and `EndpointRow` gains `presence`. T002 to
    T004 move with them (below). T023 is new. Round 2 is requested in
    `docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt`; no `[REVIEW]` task starts
    before it returns GO.
  - 2026-11-16, round 2: NO-GO, recorded in
    `docs/superpowers/plans/2026-11-16-wave1-review-round2.md`. Every open row and new finding is
    answered in `review-gate.md`, "Round 2 findings and answers"; T008 to T010, T012, T013 and
    T023 are amended below (each addition marked "Round 2"), and the dependency on spec 007's
    T018 now names its round 2 version. No wire type moved, so T002 to T004 are unchanged. Round 3
    is requested in `docs/superpowers/plans/2026-11-16-wave1-review-brief-round3.txt`; no
    `[REVIEW]` task starts before it returns GO.
  - 2026-11-16, round 3: NO-GO, recorded in
    `docs/superpowers/plans/2026-11-16-wave1-review-round3.md`. Every open row and the new finding
    are answered in `review-gate.md`, "Round 3 findings and answers"; T008, T009, T012 and T023 are
    amended below (each addition marked "Round 3"), and the dependency on spec 007's T018 names its
    round 3 version. No wire type moved. Round 4 is requested in
    `docs/superpowers/plans/2026-11-16-wave1-review-brief-round4.txt`; no `[REVIEW]` task starts
    before it returns GO.

## Phase 3: User Story 1, which provider serves which runtime (P1)

**Goal**: Settings, Model providers draws five rows from the host, each naming its runtimes.

**Independent test**: open Settings, Model providers; five rows in the table's order, every
registered runtime in exactly one row or in the line under them, every pill `Not tested` or a
Local pill.

- [x] T006 [REVIEW] [US1] [US3] `Discovery.endpoint` (reshapes the return of
  `agents_discovery`). After spec 007's T023 (round 1: `Discovery.presence` stays and is the
  three-way answer; `EndpointObservation` holds `models`, `product` and `unset_key_variable` and
  no `outcome` or `reason`). Tests first, in `crates/agent-runtime/tests/local_model.rs` against its
  hand-written server: `a_discovery_row_carries_how_many_models_the_answer_listed`;
  `a_refused_port_carries_no_address_and_no_observation_of_models`;
  `an_endpoint_that_answered_with_nothing_loaded_is_found_with_zero_models`;
  `no_endpoint_field_carries_an_address_or_a_reason`; and in
  `crates/tervin-app/tests/capability_surface.rs`:
  `only_a_model_endpoint_carries_an_endpoint_observation`. Then add `EndpointObservation` and
  `endpoint: Option<EndpointObservation>` (serde default, skipped when `None`) to
  `crates/agent-runtime/src/runtime.rs:144`, set it in `LocalModelRuntime::discover`
  (`crates/agent-runtime/src/local/mod.rs:616`) from the `ProbeOutcome`, `identified` and
  `key_variable_is_unset` it already holds, and set `None` at every other `Discovery { .. }`
  construction (the compiler lists them). Same commit: `Discovery` in `ui/src/lib/api.ts:614`
  gains `endpoint?`.
- [x] T007 [REVIEW] [US1] Status composition. Tests first, in
  `crates/tervin-app/tests/providers.rs`:
  `every_registered_runtime_appears_in_exactly_one_row_or_in_the_own_configuration_line`;
  `a_variable_is_reported_by_name_and_presence_and_by_the_profiles_that_name_it`;
  `the_status_wire_type_has_no_field_a_key_could_sit_in` (set `ANTHROPIC_API_KEY` to a sentinel,
  serialize `ProvidersStatus`, assert the sentinel is absent);
  `a_cli_tervin_could_not_look_for_is_unproven_on_the_row_and_not_absent`;
  `a_saved_endpoint_at_a_remote_address_is_its_own_entry_under_local`;
  round 1: `a_cli_not_looked_for_because_the_login_path_is_unread_says_so_and_not_absent`
  (`located: None`) and `a_row_offers_a_request_plan_a_cli_plan_or_both_as_the_table_allows`.
  The earlier `composing_the_rows_sends_nothing_and_spawns_no_shell` asserted only a recorder,
  which round 1 showed passes while a shell spawns; it is replaced by T023's test. Then write
  `status(discovered, profiles, env, locate) -> ProvidersStatus` in new
  `crates/tervin-app/src/providers.rs` over plain inputs (`locate` here is
  `Fn(&str) -> Option<Located>`, the shape of T023's `locate_cached`), and `mod providers;` in
  `crates/tervin-app/src/lib.rs`. No command yet. Same commit: `docs/ARCHITECTURE.md` names
  `tervin-app/src/providers.rs` (`docs.cratemap.test.ts`).
  - Built 2026-11-16. `status` also takes the registered runtimes (`providers::registered`,
    the adapters and the generic panes no adapter answers for), because a row's runtimes are
    the registry's and must be listed before the first discovery has returned. The module is
    `pub mod` so `tests/providers.rs` can reach it, as every other module in the crate is.
    Added `before_any_discovery_the_local_row_says_so_and_lists_no_endpoint`, named in
    `review-gate.md` item 1.
- [x] T008 [REVIEW] [US1] `providers_status` and the panel in place of the absence. One commit,
  bound by `ipc.registered.test.ts`, `exports.reachable.test.ts`, `settings.nav.dom.test.tsx`
  and `usesettings.test.ts`. After spec 007's T018 as amended in round 2 (round 2: the cached
  address is the request parser's origin, never round 1's string splitter). Tests first: in
  `crates/tervin-app/tests/providers.rs`, T007's
  `the_status_wire_type_has_no_field_a_key_could_sit_in` gains a cached endpoint whose base URL is
  `http://127.0.0.1:<port>\key\SENTINEL/v1` (round 2) and one whose base URL is
  `blob:https://SENTINEL.invalid/v1`, whose `address` must be "the configured address" (round 3;
  this task lands after 007's T018 in its round 3 form, which prints an origin only for `http` and
  `https`), and in
  `ui/src/surfaces/settings/settings.providers.dom.test.tsx`,
  `model_providers_draws_rows_and_no_longer_an_absence` and
  `a_provider_row_says_not_tested_until_a_reply_arrived`; in
  `ui/src/surfaces/settings/settings.nav.dom.test.tsx:322-334`, the absent list becomes
  isolation, integrations, team, board; in `ui/src/surfaces/settings/usesettings.test.ts:132`,
  the claim is renamed `..._none_under_the_four_that_are_absent`. Then: thin
  `#[tauri::command] pub async fn providers_status` in `crates/tervin-app/src/commands.rs`
  beside `agents_discovery` (`:3431`), calling `providers::status_from_state(&AppState)`, which
  reads T023's discovery cache and `locate_cached` and never calls `discover_snapshot` or `locate`
  (round 1); `commands::providers_status` in `generate_handler!`
  (`crates/tervin-app/src/lib.rs`, beside `:1137`); `providersStatus` in `ui/src/lib/api.ts`;
  the `useProviders` hook in `useProviders.ts` calling it; remove `absence` from the `providers`
  entry (`ui/src/surfaces/settings/useSettings.ts:109-117`) and correct the comments that say
  five (`:14-17`, `:83`, `:104`); a `providers` branch in
  `ui/src/surfaces/settings/SettingsSurface.tsx` beside `:166`; replace
  `settings.nav.providers.line` (`ui/src/lib/strings.ts:1650-1651`) with a sentence about what
  is there now; `docs/COMPONENTS.md:746` says four; `ui/src/components/empty.dom.test.tsx`
  loses any entry that counts the providers absence.
  - Built 2026-11-16. The backslash and `blob:` inputs passed on their first run, because 007's
    T018 in its round 3 form had already landed: they hold the dependency rather than drive
    new code. The hook asks again whenever a discovery reaches the window, since the host
    draws Local from the discovery it cached. Until T014 wires the press, the panel draws no
    Test button (`onTest` absent) rather than one that does nothing. `empty.dom.test.tsx`
    had no entry counting the absence; it gains `providers.tsx` in its census of files.

- [x] T023 [REVIEW] [US1] Added by round 1 (findings 009-1, 009-2, 009-30). The host's discovery
  cache and a lookup that never starts a shell; before T008, which reads both. Tests first: in a
  new test binary of its own, `crates/tervin-app/tests/providers_status_spawns_nothing.rs`, so its
  process starts with an empty login-PATH cache no other test has filled,
  `the_status_path_spawns_no_shell_and_sends_nothing`: `SHELL=/bin/sh`, `HOME` at a temporary
  directory whose `.profile` touches a sentinel file, a saved endpoint pointed at a loopback
  recorder, then `providers::status_from_state(&AppState)` (the body `providers_status` calls):
  the sentinel file does not exist and the recorder received nothing; round 2, still before the
  control, the production body of `provider_test` for Anthropic with `cli_status`: outcome
  `could_not_check` and the sentinel file still absent; then, as the control,
  `tervin_core::binaries::locate("sh")`: the sentinel file now exists. In `crates/tervin-core/src/binaries.rs`:
  `locate_cached_never_starts_a_shell_and_says_none_before_the_first_answer` and
  `locate_cached_uses_a_cached_failure_and_reports_unproven`; round 2, in a test binary of its
  own, `crates/tervin-core/tests/locate_cached_deadline.rs`,
  `a_cached_lookup_returns_by_its_deadline_while_the_login_shell_is_being_read` (`review-gate.md`
  item 1). In
  `crates/tervin-app/tests/providers.rs`:
  `a_discovery_that_started_first_and_finished_last_does_not_replace_the_cached_one` (two
  hand-written endpoints whose replies the test releases in reverse order). Then: `pub fn
  locate_cached(binary: &str, deadline: Instant) -> Option<Located>` in `binaries.rs` beside
  `locate` (`:232`). Round 3 replaced round 2's `try_lock` poll, which bounded the lock and not
  the filesystem lookup under it: tests first, in `locate_cached_deadline.rs`,
  `a_cached_lookup_returns_by_its_deadline_while_the_filesystem_does_not_answer`,
  `a_second_lookup_behind_a_stalled_one_says_could_not_check_in_time_and_nothing_about_discovery`
  and `at_most_eight_lookups_wait_at_once` (`review-gate.md` item 1; the stalled mount is a
  resolver that sleeps, said in the test's comment), and the existing in-flight test now expects
  "could not check in time"; then `locate_cached(binary, deadline)` is
  `locate_cached_over(binary, deadline, locate_with)`, which, unless the deadline has passed or
  `LOOKUP_WORKERS` (8, with its reason) workers are alive, starts one `std::thread` that takes
  `LOGIN_PATH` (`:363`) with a blocking `lock()` (`into_inner` on poison), clones the cached
  answer, releases the lock, resolves over the inherited PATH and the clone, and sends the answer
  on a channel; the caller waits with `recv_timeout` until `deadline` and otherwise answers
  `Some(Located::Unproven { reason: "could not check in time" })`, dropping the receiver so a late
  answer is discarded; `None` still means no login-shell answer was cached. `status_from_state`
  takes one `Instant::now() + STATUS_LOOKUP_WAIT` (250 ms, with its reason) and passes it to every
  row's lookup; in
  `crates/tervin-app/src/state.rs`, `AppState.discovery: RwLock<Option<DiscoveryCache {
  generation, taken_at, rows }>>`; in `commands.rs`, `agents_discovery` (`:3431`) takes a
  generation before `discover_agents` and stores its rows after, only if no later discovery has
  started. Nothing else writes the cache.
  - Built 2026-11-16. The cache is `providers::DiscoveryCache` (a started counter and the
    last stored `{ generation, taken_at, rows }`), the field `AppState.discovery`, and
    `agents_discovery` runs `discover_agents` through `DiscoveryCache::discover`. The own-binary
    test builds `AppState` with `SHELL` unset and then forgets that cached failure, because
    the terminal-profile bootstrap in `AppState::new` reads the login PATH through
    `search_dirs`; with `SHELL` set it would have run the `.profile` before the status did.
    The round 2 step that drives `provider_test`'s `cli_status` body is added with T012, which
    writes that body. The worker count uses a compare-exchange loop: `fetch_update` is
    deprecated on 1.97 and its replacement postdates the 1.82 MSRV. The deadline tests prime a
    cached failure where they need an answered cache and the in-flight test has not run,
    because a cached success cannot be forgotten in a running process.

**Checkpoint**: US1 is drawn from live data. No request has been added.

## Phase 4: User Story 2, a key is a name and Test reads it live (P1)

**Goal**: one press sends one request the button named, with the key resolved at that moment
and not written, logged, sent across IPC or cached (round 1: not "held nowhere").

**Independent test**: with `ANTHROPIC_API_KEY` exported, the Anthropic button reads "Test: GET
api.anthropic.com/v1/models with ANTHROPIC_API_KEY"; a press yields "Reached api.anthropic.com,
N models listed, HH:MM" and `Connected` (live, `TERVIN_LIVE_PROVIDERS=1`); by default the same
path is driven at a hand-written server.

- [x] T009 [REVIEW] [US2] Read one variable through the login shell. Tests first, in
  `crates/tervin-core/src/binaries.rs`, with real `/bin/sh` and `HOME` at a temporary directory
  whose `.profile` exports a sentinel:
  `a_variable_exported_in_the_login_profile_is_read_through_the_login_shell`;
  `a_variable_the_login_shell_does_not_have_is_unset_and_that_is_an_observation`;
  `a_login_shell_that_does_not_answer_could_not_be_checked_and_is_not_unset`;
  `rc_file_chatter_around_the_marker_is_not_mistaken_for_the_value`;
  `a_name_that_is_not_an_identifier_is_refused_before_any_shell_runs` (`A;B`, `$(x)`, a newline,
  the empty string);
  `the_login_shell_is_handed_the_name_and_never_a_value`; round 1 adds, each with the shell named
  by path (`/bin/sh`, `/bin/zsh`, `/bin/bash`; `nu` where installed, returning early naming it
  where not), the first two above for every shell, and
  `a_variable_set_to_the_empty_string_is_set_and_unusable_and_not_unset`;
  `a_value_holding_a_newline_or_a_carriage_return_is_unusable_and_never_shortened` (`abc`,
  newline, `DEF`; `abc\rDEF`);
  `a_logout_file_printing_a_forged_record_after_the_probe_does_not_win` (real zsh, `.zlogout`);
  `output_that_repeats_the_marker_could_not_be_read`;
  `the_login_files_run_on_every_read_and_that_is_observable` (an rc file touching a file in the
  temporary `HOME`);
  `a_shell_that_prints_without_end_could_not_be_checked_and_is_stopped`;
  `a_grandchild_holding_the_pipe_does_not_extend_the_deadline`; round 2 adds fish to the first
  three (returning early and naming fish where it is absent, as on the planning machine) and
  `a_multiline_value_in_fish_is_read_whole_and_unusable` (`set -gx NAME abc\nDEF`). Then add, beside
  `search_path_from` (`:429`), `pub enum LoginVar { Unset, Set(String), Unusable(String) }` and
  `pub fn login_env_var(name: &str) -> Result<LoginVar, String>` with the framing in
  `review-gate.md` item 4 (a fresh `uuid::Uuid::new_v4()` marker per call, `${NAME+set}`,
  nushell's `$env.NAME?`, round 2: fish's `if set -q NAME; ...; else; ...; end`, chosen by the
  shell's file name as `probe_for` chooses nushell's; exactly two markers, the whole record, the
  usable-key check), reusing `-lic` and `LOGIN_PATH_TIMEOUT`; and `pub fn
  run_briefly_bounded(command, deadline: Instant, max_bytes)` beside `run_briefly_for_status`
  (`:529`), one deadline for exit and drain and a `Read::take` cap, used here with
  `SHELL_OUTPUT_LIMIT` (64 KiB, with its reason). Round 2: `deadline` is an `Instant`, not a
  `Duration`, so a caller that resolved something first (T012) runs under what is left. Round 3:
  test first `a_runner_whose_deadline_has_passed_starts_nothing` (a deadline in the past and a
  command that would touch a marker: the timeout outcome, no marker); then `run_briefly_bounded`
  checks the deadline before it spawns and spawns nothing once it has passed.
  `Unset` requires the shell to have answered; `Err` is the reason it did not. Nothing is cached:
  the value is read at the moment of use. `search_path_from` is not changed.
  - Built 2026-11-16 with real `/bin/sh`, `/bin/zsh` (5.9) and `/bin/bash` (3.2.57). fish and
    nushell are not installed on this machine, so their halves returned early naming them:
    neither probe has been run, and both stay unverified. `usable_key` is public so the
    host's check of a value in Tervin's own environment is the same function. A runner whose
    child has exited when the deadline arrives returns what was read by then, so a grandchild
    holding the pipe neither extends the deadline nor discards the shell's answer. `LoginVar`
    derives nothing, because `Set` holds a key.
- [x] T010 [REVIEW] [US2] The one provider request, and its place in the allowlist. One commit,
  bound by `every_outbound_network_call_site_is_named_and_justified` and
  `the_security_document_enumerates_exactly_the_call_sites_this_test_declares`. Tests first, in
  new `crates/agent-runtime/tests/providers.rs`, against hand-written HTTP servers on loopback
  ports that record the whole request:
  `a_test_connection_sends_the_key_as_a_header_and_nothing_else` (Anthropic form: `x-api-key`
  and `anthropic-version`, no `Authorization`, no body, no query; OpenAI form: bearer only);
  `a_redirect_is_not_followed_so_the_key_reaches_only_the_host_the_button_named` (server A
  answers 302 to server B; B records nothing; the outcome is undecided with 302 in the reason);
  `the_key_of_one_provider_is_not_sent_to_another_provider_s_host`;
  `a_401_is_undecided_with_the_status_in_the_reason` (round 1: its body quotes the key and the
  reason does not);
  `a_refused_connection_is_the_only_outcome_reported_as_an_absence`;
  `a_200_that_is_not_a_model_list_is_undecided_and_counts_no_models` (round 1: `{}`,
  `{"error":"bad"}`, `{"data":[{}]}`, `{"data":{}}`, HTML);
  `a_host_that_accepts_and_never_answers_is_undecided_inside_the_probe_timeout`;
  `the_reason_a_test_failed_never_contains_the_key`; round 1 adds
  `an_empty_list_is_listed_with_zero_and_is_not_undecided`,
  `a_google_reply_is_read_from_models_and_names`,
  `a_reply_that_says_there_are_more_is_counted_as_this_reply_only` (`has_more`, `nextPageToken`),
  round 2 adds `a_google_entry_with_nothing_after_models_is_not_a_model`,
  `a_google_reply_with_only_a_continuation_is_an_empty_page_that_says_there_are_more` and
  `a_google_error_object_is_never_an_empty_page` (inputs in `review-gate.md` item 5),
  `a_reply_larger_than_the_limit_is_undecided_and_reading_stops`,
  `a_host_that_sends_headers_and_then_stalls_the_body_is_undecided_inside_the_probe_timeout`,
  and `a_proxy_in_the_environment_is_not_used` (`HTTP_PROXY` and `ALL_PROXY` at a recorder, a
  plain-http loopback target, under the file's environment lock). Then write `request_models` in
  `crates/agent-runtime/src/models.rs` per `review-gate.md` item 5 as amended in round 1
  (`redirect::Policy::none()`, `.no_proxy()`, `PROBE_TIMEOUT` via `RequestBuilder::timeout`, a
  body read in chunks to `MODELS_REPLY_LIMIT` (1 MiB, with its reason), a `ListShape` decoder per
  route returning `ModelsReply`, no body read on a non-success status, reasons built from the
  status or the error kind with `without_url()`; `parse_model_list` is not used; `is_refusal` in
  `local/mod.rs:559` becomes `pub(crate)`). Same commit, together: a `Site` for
  `crates/agent-runtime/src/models.rs` in `OUTBOUND`
  (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`), `reaches` naming
  `api.anthropic.com`, `api.openai.com` and `generativelanguage.googleapis.com` as hosts Tervin
  names and the press that sends, `carries` naming the one header and no body, and the doc
  comment's count; `NUMERAL` (`:689-692`) gains `"Ten"`; `SECURITY.md:140-142` becomes "Ten, as
  of this writing" and "Eight reach something" with a row for `agent-runtime/src/models.rs`
  naming the three hosts and saying it uses no proxy, and the proxy sentence at `SECURITY.md:160`
  gains that exception; run `ui/src/lib/docs.security.test.ts`. (Round 1 corrected this task's
  "Seven" and its two hosts.)
  - Built 2026-11-16, with T016's `the_google_request_carries_its_key_in_the_header_the_table_names`
    in the same file. Every test failed first to compile on the missing function. The proxy
    and redirect tests were also run with `.no_proxy()` and `Policy::none()` taken out, and both
    failed, so each holds its guard. A transport failure's reason is built from the error's
    kind alone (`timed out after 1500 ms`, `could not connect`, ...), never its text. The key's
    header value is marked sensitive. The live test, behind `TERVIN_LIVE_PROVIDERS=1`, is
    written here (T015) and was not run.
- [x] T011 [REVIEW] [US2] Resolution and the request, in the host. Tests first, in
  `crates/tervin-app/tests/providers.rs`, one at a time with `HOME` redirected (the lock of
  `config_reload.rs:45-48`):
  `an_unset_variable_is_reported_by_name_and_the_request_is_not_sent`;
  `a_variable_in_tervins_environment_is_used_and_the_login_shell_is_not_asked`;
  `a_key_read_from_the_login_shell_is_used_for_one_request_and_written_nowhere`;
  `a_login_shell_that_did_not_answer_is_could_not_check_and_never_variable_unset`;
  `a_provider_id_the_table_does_not_hold_is_refused_and_nothing_is_sent`;
  `the_test_result_wire_type_has_no_field_a_key_could_sit_in`;
  `the_time_on_a_result_is_when_the_reply_arrived`; round 1 adds
  `an_unusable_value_in_tervins_environment_is_reported_and_the_login_shell_is_not_asked`,
  `an_empty_value_in_tervins_environment_is_a_removal_and_the_login_shell_is_asked`,
  `an_action_the_row_does_not_offer_is_refused_and_nothing_runs` (`request` on Meta,
  `cli_status` on Local). Then write
  `test_with(provider, action, url, env, login) -> TestResult` in
  `crates/tervin-app/src/providers.rs`, with `login` returning `Result<LoginVar, String>` and the
  action validated against the row before anything runs; the production caller builds `url` from
  the provider's `ModelsRoute` and from nothing else.
  - Built 2026-11-16 with T012, in one commit, because `test_with` dispatches both actions:
    it also takes the CLI lookup and hands `cli_status` the `cli_status` action, so the one
    production body (`providers::test`) is what the own-binary no-spawn test drives. A refusal
    is `Err` with a sentence, which `provider_test` turns into `not_offered`. `checked_at` is
    to the millisecond, so the arrival test can see the 400 ms delay. Every test failed first
    to compile.
- [x] T012 [REVIEW] [US2] The CLI status form. First record, in research.md R4, what the
  installed `claude auth status --json`, `codex login status` and `muse usage --json` print and
  exit with (each skipped with its reason where the binary is absent). Tests first, in
  `crates/tervin-app/tests/providers.rs`, with a stand-in script on a temporary `PATH` (the CLI
  is external; the runner is the thing under test):
  `a_cli_status_answer_is_attributed_to_the_command_and_is_signed_in_never_answered`;
  `a_cli_that_does_not_answer_in_time_could_not_be_checked`;
  `a_cli_that_exits_in_a_way_tervin_does_not_recognise_could_not_be_checked` (round 1: exit 0
  with `{"unexpected":true}`);
  `the_cli_is_run_with_stdin_closed`;
  `the_cli_s_own_output_is_not_forwarded_to_the_window` (a stand-in printing an address and a
  sentinel key); round 1: `a_cli_that_prints_without_end_could_not_be_checked_and_is_stopped`;
  `with_the_variable_unset_the_cli_status_action_runs_the_verb_and_sends_no_request`; round 2:
  `a_cli_whose_lookup_cannot_answer_in_time_could_not_be_checked_and_nothing_ran` (round 3: the
  lookup's reason is "could not check in time"); round 3:
  `a_lookup_that_answers_after_the_deadline_starts_no_cli` (`locate_cached_over` with a resolver
  that sleeps past the deadline and then answers `OnPath` with the stand-in; `could_not_check`, and
  after the resolver has answered the stand-in's marker file is still absent). Then write
  `cli_status(provider, locate)` in `providers.rs`. Round 2 replaced `spawn_name` here, which with
  an unread login PATH starts the unbounded PATH probe: one `CLI_DEADLINE` `Instant` (3000 ms, raised from 1500 ms after research.md R4.2)
  covers both steps; `locate` (production: `tervin_core::binaries::locate_cached`, T023) resolves
  the CLI by that deadline and anything but a located path is could not check with its reason and
  spawns nothing; the located absolute path is run by `run_briefly_bounded` (T009) under the same
  `Instant` with `CLI_OUTPUT_LIMIT` (64 KiB), returning the verb and one of signed in, not signed
  in, could not check. The recognised verdicts are
  exactly those recorded first in research.md R4 from the real binaries; anything else is could
  not check.
  - Built 2026-11-16. research.md R4.1 records the three verbs' output and exit statuses,
    read from the installed binaries (Claude Code 2.1.325, codex-cli 0.169.0, Muse Code 1.4.20)
    before any verdict was written, with the signed-out case produced against empty
    configurations so the owner's sign-in was not touched. Codex writes its verdict to stderr,
    which the bounded runner discards, and exits 1 for "Not logged in" and for any other
    failure alike, so exit 1 from Codex or Muse is "could not check" with the status rather
    than "not signed in". The own-binary no-spawn test gains the round 2 step, the production
    `cli_status` body for Anthropic: `could_not_check`, no shell.
- [x] T013 [REVIEW] [US2] The secret holds across the whole path. Tests, in
  `crates/tervin-app/tests/providers.rs`:
  `a_key_typed_into_the_app_is_in_no_file_under_the_config_dir` (add an endpoint with a typed
  key through `agents_add_local_model`'s body, run status and a test, then scan every file under
  `tervin_core::paths::config_dir()` for the sentinel; this widens
  `a_key_typed_into_settings_never_reaches_agents_toml`, which stays);
  `nothing_in_the_provider_path_can_print_a_key` (the production text of
  `crates/agent-runtime/src/models.rs` and `crates/tervin-app/src/providers.rs` contains no
  `tracing::`, `log::`, `println!`, `eprintln!` or `dbg!`);
  `no_provider_type_that_holds_a_value_derives_debug_or_serialize`; round 2:
  `nothing_in_the_provider_path_can_start_a_shell_to_find_a_binary` (the same production text
  contains no `spawn_name`, `spawn_name_for`, `which(`, `locate(`, `run_briefly(` or
  `run_briefly_for_status`). Fix whatever they find.
  - Built 2026-11-16. The shell scan found the closure parameter `locate` in
    `providers.rs` (a call spelled `locate(`), renamed `lookup`; the other three passed on
    their first run against code written to the rules. To reach `agents_add_local_model`'s body
    from a test, the command became a thin wrapper over `commands::add_local_model`; its IPC
    signature is unchanged. The derive test covers `LoginVar` and `LocalModelRuntime`, the
    two types that hold a key's value.
- [x] T014 [REVIEW] [US2] `provider_test` and the button. One commit, bound by
  `ipc.registered.test.ts` and `exports.reachable.test.ts`. Tests first, in
  `ui/src/surfaces/settings/settings.providers.dom.test.tsx`:
  `the_test_button_names_the_host_and_the_variable_before_anything_is_sent`;
  `a_press_sends_one_test_for_that_provider_and_none_at_mount`;
  `connected_is_drawn_only_with_the_time_a_reply_arrived_in_this_window` (short time in the
  sub, RFC 3339 in `title`); `a_value_read_from_the_login_shell_is_said_to_be_from_there`;
  `a_cli_answer_reads_signed_in_and_never_connected`;
  `a_test_result_is_gone_when_the_panel_is_remounted_in_a_new_window`; round 1:
  `after_variable_unset_the_cli_button_sends_the_cli_status_action`. Then: thin
  `#[tauri::command] pub async fn provider_test(provider_id, action)` in
  `crates/tervin-app/src/commands.rs`, on the blocking pool for the shell and the CLI;
  `commands::provider_test` in `generate_handler!`; `providerTest(providerId, action)` in
  `ui/src/lib/api.ts`; the hook keeps the last result per provider in state and calls it from
  the button whose plan names the action.
  - Built 2026-11-16. The command takes no `State`: nothing on `AppState` is read, so the
    gate's `state` parameter is left out. It runs `providers::test` on the blocking pool through
    the runtime's handle, since a press may wait for the login shell or a CLI, and a refusal is
    `not_offered`. While a press is answered its row's buttons are disabled with the reason
    beside them (Glow's `Button` cannot draw a silent one); a refused press is said under the
    row. The seven dom tests failed first on the missing `providerTest`.
- [x] T015 [P] [US2] Live runs, skipped by default. In `crates/agent-runtime/tests/providers.rs`:
  `the_real_anthropic_and_openai_hosts_answer_a_models_request_with_the_header_the_table_names`
  behind `TERVIN_LIVE_PROVIDERS=1`, each half returning early when its variable is unset. In
  `crates/tervin-app/tests/providers.rs`:
  `the_installed_clis_answer_their_status_verb_without_a_model_turn`, same gate. Record in
  research.md R4 what each run observed, including whether 1500 ms was enough (plan.md Q6), and
  add the gate to `docs/TESTING.md` beside `TERVIN_LIVE_CLAUDE` if that file lists the gates.
  - Built 2026-11-16. Both tests are written; the CLI one was run once (research.md R4.2:
    Claude and Codex signed in, Muse past 1500 ms) and the request one was not run, because it
    sends real keys to the real hosts. `docs/TESTING.md` lists no gates, so the gate is named
    in `docs/ARCHITECTURE.md`'s list of real-thing tests beside `TERVIN_LIVE_CLAUDE` instead.
- [x] T016 [DECIDED by the owner 2026-11-14: `GEMINI_API_KEY`] [US2] Which variable holds Google's key: `GEMINI_API_KEY`,
  `GOOGLE_API_KEY`, or none, so the Google row stays CLI-only? On an answer naming one: test
  `the_google_request_carries_its_key_in_the_header_the_table_names` in
  `crates/agent-runtime/tests/providers.rs`, then the route and a `KeyHeader` arm in
  `models.rs`, the host in the `OUTBOUND` `reaches` text and in the SECURITY.md row.
- [ ] T017 [BLOCKED: spec 003 T012, Muse's registration, which waits on 003 T002 (the live run on the owner's Muse configuration, approved by the owner on 2026-11-17 and not yet run, handover 2026-11-19 decision 9); the session that runs 003 T002 and lands T012] [US1] The Meta row gains its runtime, after spec 003 registers `muse`. Until then the
  row's runtime list is empty and its sub says so (T004). When it lands: extend
  `every_registered_runtime_belongs_to_exactly_one_provider` to find `muse` in the registry, and
  remove the empty-list sentence's fixture from `settings.providers.dom.test.tsx` only if no
  other provider can be empty.

**Checkpoint**: US2 works against the hand-written servers by default and against the real
hosts behind the gate.

## Phase 5: User Story 3, Local endpoints in the designed sentence (P2)

**Goal**: the Local row says what answered, what refused and what could not be established,
from the probe already made, with Look again and the Add form beside it.

**Independent test**: with LM Studio serving two models and nothing on 11434, the sub reads the
designed sentence and the pill `Partial`; stop it and press Look again: `Nothing answering`.

- [x] T018 [US3] Look again, the Add form and the endpoint rows move into the panel. Tests
  first: in `ui/src/surfaces/settings/settings.lookagain.dom.test.tsx`,
  `look_again_is_reached_from_model_providers_and_asks_the_host_once`; in
  `settings.providers.dom.test.tsx`,
  `an_endpoint_row_is_drawn_under_local_and_not_under_discovered_runtimes`,
  `the_add_a_model_endpoint_form_is_under_the_local_row_and_still_asks_for_a_variable_name`,
  `an_agent_stays_under_discovered_runtimes`; `settings.nav.dom.test.tsx:205-216` keeps
  `providers: []`. Then render `LookAgain` (from `./terminal`) and `AddLocalModel` (exported from
  `ui/src/surfaces/settings/agents.tsx:939`) in `providers.tsx`, remove both from
  `AgentsSection` (`agents.tsx:207`, `:220`), and filter the Discovered runtimes list
  (`agents.tsx:222-293`) to rows whose `endpoint` is absent. Strings that point a reader at "the
  row under Discovered runtimes" (`agents.tsx:1058`, `:1065`) point at the Local row. Same
  commit: `docs/COMPONENTS.md` where it places these controls.
  - Built 2026-11-16. Tests run first against the unchanged source: six of the seven new or
    moved ones failed, and `an_agent_stays_under_discovered_runtimes` already held. The three
    existing Look again tests in `settings.lookagain.dom.test.tsx` now reach the control
    through Model providers, and the rest of that file waits for the Agents group rather than
    for Look again. The two controls are drawn inside the Local row's column with their own
    geometry (`SettingRow`, `Group`), which the redesign will redraw.
- [x] T019 [US3] The Local sub carries its time. Test first, in `settings.providers.dom.test.tsx`:
  `the_local_row_is_dated_by_when_its_discovery_reached_this_window_and_a_stale_one_keeps_its_time`.
  Then stamp the arrival of each `agentsDiscovery` reply in `useProviders.ts` and draw it as
  T014 draws a test's time. When spec 007 FR-004 puts a time on `Discovery`, this reads that
  instead.
  - Built 2026-11-16 reading the host's time, since spec 007 FR-004 has landed: the Local sub
    ends "Checked HH:MM." from `ProvidersStatus.discovered_at`, the time the cached discovery
    was taken, with the full stamp in its title, so a row asked again with nothing newer keeps
    the time of what it shows. No arrival stamp is kept in the window. The test failed first
    against a sub with no time.

**Checkpoint**: all three stories are drawn.

## Phase 6: Documents and gates

- [x] T020 Documents. `SECURITY.md:600-609`: the no-Keychain paragraph gains what is now true,
  that a provider variable Tervin's environment lacks is read through the login shell for one
  request, running the user's login files to do so, and is not written to a file, logged, sent
  across IPC or cached (round 1: not "held nowhere"; memory is not scrubbed and the paragraph
  does not say it is). `docs/AGENTS.md` (about `:210-218`): the Model providers panel, what
  Test sends, what `Signed in` means against `Connected`.
  `docs/superpowers/TODO.md:333-334`: both items done, with the date, the commits, and what was
  observed live and what was not. `specs/009-providers/spec.md` is left as written; plan.md
  records where it was stale.
  - Built 2026-11-16. The SECURITY.md paragraph is the no-Keychain one (now about `:663`);
    `docs/AGENTS.md` gains a Model providers section after the profile-key paragraph;
    `TODO.md`'s two items (now about `:356-357`) are done; plan.md gains "As built".
- [x] T021 Gates, from the repository root: `cargo fmt && cargo clippy`;
  `cargo test --workspace --no-fail-fast`; `pnpm exec vitest run --maxWorkers=4`; `pnpm lint`;
  `pnpm typecheck`; the NUL sweep from CLAUDE.md, run with `bash`. Report totals from the
  `--no-fail-fast` run only.
  - 2026-11-16, at `b83c994` for Rust (the two commits after it touch `providers.rs`'s branch
    order, whose two binaries were rerun, 33 and 1 passed, and a TypeScript test):
    `cargo test --workspace --no-fail-fast` 2855 passed, 0 failed, 99 result lines, exit 0;
    `cargo +1.97.1 fmt --check` clean; `cargo clippy --workspace --all-targets` no lint, only
    the unused-dependency manifest warnings that were there before (no manifest changed). At
    `737a89d`: `pnpm exec vitest run --maxWorkers=4` 5550 of 5550 in 385 files (the first full
    run found `surfaces.dom.test.tsx` still reading the Add form under Agents, fixed in
    `3c9015d`); `pnpm typecheck` clean; `pnpm exec eslint ui/src tests/e2e --max-warnings 4`
    exit 0; the NUL-byte sweep under `bash` names only `ui/src/lib/markdown.test.ts`, the
    documented exception.
- [x] T022 Write down what was not verified, in research.md R4: any live run that was skipped
  for want of a key or a binary, whether each CLI verb reaches the network, and the Meta row
  until spec 003. Nothing in the panel is described as observed working unless a run above
  observed it.

## Dependencies

- T001 before T002 to T004 only for the provider ids; T002 before T003 (same file); T002 and
  T003 before T004.
- T005, and round 2's GO, before every `[REVIEW]` task.
- Spec 007's T023 (`Discovery.presence`) before T006 (round 1: `endpoint.outcome` is removed in
  favour of `presence`); spec 007's T018 (endpoint addresses by origin) before T006 and T008,
  which display `Discovery.path`. Round 2: T018 as amended in round 2, whose origin is the
  request parser's (`reqwest::Url`) with a constant fallback; a T018 that still splits the string
  does not satisfy this dependency. Round 3: T018 as amended in round 3, which prints an origin
  only for `http` and `https` and "the configured address" for every other scheme; a T018 that
  prints any tuple origin, `blob:` included, does not satisfy it.
- Round 2: T023 (`locate_cached` with its deadline) before T012, which resolves the CLI through
  it; spec 008's T049 uses the same function and lands after T023. Round 3: T023 as amended in
  round 3 (the whole lookup on a worker, "could not check in time"), and T009's runner that spawns
  nothing past its deadline, before T012 and before 008's T049 and T051.
- T006 before T007; T007 and T023 before T008; T004 before T008.
- T009 and T010 before T011; T011 and T012 before T013 and T014; T008 before T014.
- T015 after T010 and T012. T016 waits for the owner and then follows T010. T017 waits for
  spec 003.
- T006 and T008 before T018; T018 before T019.
- T020 to T022 last.

## Parallel opportunities

T001 and T002 touch different crates. After the review, T006, T009 and T010 touch different
files and can run together; T012 can run beside T011 once they agree on `TestResult`. No task in
this list edits `crates/rules-engine/`.

## Capability rows

None is added, raised or lowered. A pill is not a `CapabilityLevel`. `Connected` requires a
reply to a request sent in this window; `Signed in` requires a CLI's answer in this window; a
saved variable name, a located binary or a configured endpoint earns neither.
