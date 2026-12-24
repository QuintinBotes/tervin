# Research: Model providers and keys

Read on `v3-p4-models` on 2026-11-14, working tree with about 100 uncommitted paths. The spec was
written against `4a5c3a9`; 38 commits and the uncommitted work sit on top of it. Line numbers
below are the tree's now. A builder re-reads each by symbol before editing, because
`crates/tervin-app/src/commands.rs`, `crates/rules-engine/` and `ui/` are being edited by others.

## R1 What exists

| Thing | Where now | State |
|---|---|---|
| Name-not-value rule for profiles | `crates/agent-runtime/src/profile.rs:133` `secrets_from_env`, `:305` `missing_secrets`, `:51` `ACCOUNT_SELECTING_VARS` | Built |
| Name-not-value rule for endpoints | `profile.rs:350-370` `SavedEndpoint.api_key_env`; `local/mod.rs:346` `with_api_key_from_env`, `:360` `key_variable_is_unset` | Built |
| Session-only typed key | `crates/tervin-app/src/commands.rs:3649` `agents_add_local_model`; `crates/agent-runtime/src/registry.rs:174` `add_saved_endpoint(endpoint, typed_key)` | Built |
| Typed key stays out of `agents.toml` | `commands.rs` tests `a_key_typed_into_settings_never_reaches_agents_toml`, `an_endpoint_added_without_a_variable_name_writes_no_key_field_at_all` (about `:11436`, `:11483`) | Built for one file, not for every file under `config_dir()` |
| Loopback probe, three outcomes | `local/mod.rs:51` `PROBE_TIMEOUT`, `:458` `probe`, `:521` `ProbeOutcome`, `:616` `discover`; nine addresses `:120-197`; `registry.rs:52` `CONCURRENT_PROBES` | Built |
| Unset key variable sentence | `local/mod.rs` in `discover`, after identification (about `:740-751`); test `an_endpoint_whose_key_variable_is_unset_says_which_variable_that_was` (`:1610`) | Built |
| Product identification | `crates/agent-runtime/src/local/identify.rs` | Built |
| Look again, Add a model endpoint, Discovered runtimes | `ui/src/surfaces/settings/agents.tsx:207` `<AddLocalModel />`, `:220` `<LookAgain />` (imported from `./terminal`), `:222-293` list, `:939` `AddLocalModel` | Built, under Advanced, Agents |
| Outbound allowlist | `crates/tervin-app/tests/nothing_leaves_this_machine.rs:139` `Site`, `:168` `OUTBOUND` (six sites), `:469` sweep, `:611` SECURITY.md binding, `:889` hand-written `recorder` | Built |
| Login shell query | `crates/tervin-core/src/binaries.rs:62-65` `PATH_MARKER`, `PATH_PROBE`; `search_path_from` (about `:429`); `run_briefly` `:509`, `run_briefly_for_status` `:529` | Built for `PATH` only |
| `Located` | `binaries.rs:87-98`, `locate` `:232` | Built |
| Provider table `models.rs` | none (`git ls-files crates | grep -i models` is empty) | Unbuilt |
| `providers_status`, `provider_test` | none in `crates/tervin-app/src/lib.rs` `generate_handler!` | Unbuilt |
| Model providers panel | `ui/src/surfaces/settings/useSettings.ts:109-117` is an `absence`; `SettingsSurface.tsx:163-165` draws `Empty` for it | Unbuilt |
| Any request to `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com` | no non-test hit in `crates` | Unbuilt |
| `muse` runtime | no `"muse"` literal in `crates` or `ui/src` | Unbuilt (spec 003, which has no plan yet) |
| `checked_at` on `Discovery` | `crates/agent-runtime/src/runtime.rs:144-154` has no time field | Unbuilt (spec 007 FR-004, which has no plan yet) |
| Settings stacked page | the rail and `SETTINGS_SECTIONS` are still the structure | Unbuilt (spec 016, which has no plan yet) |

## R2 Where the spec is wrong or stale about the tree

1. **The registry registers two runtimes the spec's table does not place.**
   `known_acp_agents()` (`crates/agent-runtime/src/acp/mod.rs:126-160`) registers `copilot-acp`
   and `claude-code-acp` beside `gemini-acp`. US1's test, as written, fails on both. Default
   built: `claude-code-acp` belongs to Anthropic (it is Claude Code behind a bridge);
   `copilot-acp` joins `OWN_CONFIGURATION` (Copilot chooses among several vendors' models in its
   own settings, which Tervin does not read). Any other id ending `-acp` is user-added and
   returns `None` by rule, not by list.
2. **`Discovery` does not carry `ProbeOutcome`.** FR-002 composes the Local row from "the
   registry's `Discovery` (`ProbeOutcome` per endpoint)". `discover` flattens the outcome into
   `available`, `path` and prose `notes` (`local/mod.rs:616-760`); an answered endpoint with no
   model and an undecided one are both `available: false, path: Some(..)`, and the model count
   exists only inside a sentence. `ProbeOutcome` derives `Debug` only. The Local row needs a
   structured field on `Discovery`, which reshapes what `agents_discovery` returns.
3. **There is no login shell query for a variable.** US2 cites "the query of `binaries.rs:64`".
   That constant asks for `PATH` and nothing else, and `search_path_from` validates its answer
   as a search path. Reading one named variable through the login shell is new code with the
   same shape, not a call to something present.
4. **Reusing `LocalModelRuntime::custom` for OpenAI would make SECURITY.md false.** FR-003 sends
   the OpenAI test through `local/mod.rs`. SECURITY.md's row for that file says "Every address
   Tervin probes unasked is `127.0.0.1` ... a remote address is one you typed" (`SECURITY.md:144`).
   A Tervin-named remote host in that file breaks the sentence. The plan puts every provider
   request in `models.rs`, as its own `OUTBOUND` site and its own SECURITY.md row, and leaves
   `local/mod.rs` and its row untouched. Cost: the count in SECURITY.md becomes "Seven"
   (`nothing_leaves_this_machine.rs:630-640` has a numeral for seven and for nothing higher).
5. **A custom key header survives a redirect.** The spec does not mention redirects. `reqwest`
   follows up to ten by default and strips `Authorization` on a cross-host hop, but not
   `x-api-key`. The provider client is built with no redirect following, and a test holds it.
6. **`ipc.registered.test.ts` scans `commands::name` and `work::name` only**
   (`ui/src/lib/ipc.registered.test.ts:43`). A command registered as `providers::name` would be
   invisible to it. The two `#[tauri::command]` functions go in `commands.rs` as thin wrappers
   and their bodies in a new `crates/tervin-app/src/providers.rs`.
7. **FR-004 names "spec 016's stacked page".** It does not exist. The panel replaces the
   absence inside the current rail: `SETTINGS_SECTIONS` loses the `absence` on `providers` and
   `SettingsSurface.tsx` gains a branch beside `appearance`, `policy` and `notifications`.
8. **Tests and documents that count the absences.** `settings.nav.dom.test.tsx:322-334` lists
   the five absent ids; `usesettings.test.ts:132`
   `files_a_group_under_exactly_one_of_the_nine_and_none_under_the_five_that_are_absent`;
   `useSettings.ts:14-17, :83, :104` comments say five; `docs/COMPONENTS.md:746` "Five of the
   nine draw Glow's `Empty`". All become four in the commit that builds the panel. The spec
   lists the first only.
9. **Line references that moved.** `agents_add_local_model` `commands.rs:3562` is now `:3649`;
   `account_hint` `claude/mod.rs:1192` is now `:1277`; `cost_reporting` rows are now
   `claude/mod.rs:305`, `codex/runtime.rs:252`, `acp/mod.rs:246`, `model_selection` on ACP
   `acp/mod.rs:250`; `strings.ts:1604-1606` is now `:1649-1651`; `SECURITY.md:587-596` is now
   `:600-609`; `docs/AGENTS.md:195-202` is now about `:210-218`; `docs/superpowers/TODO.md:272-273`
   is now `:333-334`; `macos.rs:426-433` is now `:447-450`; `capability_surface.rs:661-663`
   `FAMILIES` is now `:765-775`; `ipc.registered.test.ts` lives at `ui/src/lib/`.
10. **`ACCOUNT_SELECTING_VARS` has four entries**, the three the spec names and
    `CLAUDE_CONFIG_DIR`, which is a path and not a credential. The Anthropic row reports
    presence of `ANTHROPIC_API_KEY` only.
11. **The caller's brief mentions "Keychain code in `macos.rs`".** There is none to reuse:
    `macos.rs:447-450` is a capability row whose text says Tervin writes nothing to the
    Keychain, and the spec keeps decision 29. A key lives in an environment, or in one
    adapter's memory for the session, and nowhere else.

## R3 Decisions taken in the plan, with the alternative

- **One request function, in `models.rs`.** Alternative: the spec's OpenAI reuse. Rejected in R2.4.
- **The window keeps the last test result, Rust does not.** The spec's `ProviderRow.last_test`
  would be host state that outlives the reply it came from. Kept in the hook, it is dropped with
  the window, which is SC-003 by construction, and the wire type is smaller.
- **The hook composes every sentence; Rust returns states.** CLAUDE.md: a surface's hook is
  where every string on it is decided. FR-002's "composes the rows in Rust" is read as composes
  the facts.
- **The CLI's own output does not cross IPC.** `claude auth status --json` can carry an account
  name. The host returns the verb it ran and one of signed in, not signed in, could not tell.
- **The Local row's time is when the discovery reply reached the window**, stamped by the hook,
  until spec 007 puts a time on `Discovery`.

## R4 Not verified

- The JSON shape of `claude auth status --json`, and the exit codes of `codex login status` and
  `muse usage --json`, were not read from the binaries in this pass. T012 records them from the
  installed binaries before writing the parser.
- Whether those three verbs reach the network (the spec's own assumption).
- The header names for Anthropic and OpenAI are from the public references, checked at the first
  run with `TERVIN_LIVE_PROVIDERS=1`.
- `PROBE_TIMEOUT` (1500 ms) was chosen for loopback. Whether it is enough for a TLS handshake to
  a remote host on a slow link is unmeasured; a timeout reads "Could not establish", which is
  honest and may be frequent.
- Whether `docs/COMPONENTS.md:746` is held by a test was not established; it is edited either way.

### R4.1 What the three status verbs printed (T012, 2026-11-16, before any verdict was coded)

Read from the installed binaries with stdin closed. Values (addresses, names, plan, paths) were not
recorded; only field names, types and exit statuses. The signed-out case was produced without
touching the owner's sign-in, by pointing each CLI at an empty configuration (`CLAUDE_CONFIG_DIR`,
`CODEX_HOME`, `HOME` for Muse) with its key variable empty.

| Verb | Signed in | Signed out |
|---|---|---|
| `claude auth status --json` (Claude Code 2.1.325, `~/.local/bin/claude`) | exit 0; stdout one JSON object: `loggedIn: true`, `authMethod`, `apiProvider`, `analyticsDisabled`, `projectsDirectory`, `configDirectory`, `loginExpiresAt`, `consoleProfileSignInOffered`, `email`, `orgId`, `orgName`, `subscriptionType`, `storedClaudeAiLogin`, `planTier` | exit 1; stdout one JSON object with `loggedIn: false` and the account fields absent |
| `codex login status` (codex-cli 0.169.0, `~/.local/bin/codex`) | exit 0; stdout empty; stderr "Logged in using ChatGPT" | exit 1; stdout empty; stderr "Not logged in" |
| `muse usage --json` (Muse Code 1.4.20, the copy inside `/Applications/cmux.app`) | exit 0; stdout one JSON object: `schemaVersion`, `allowance` (an object: `tier`, `window`, `weekly`, `asOfMs`, `source`), `reason: null`, `hint: null` | exit 1; stdout empty; stderr "muse usage: not logged in: run `muse login` first" |

The verdicts `providers::cli_status` recognises are exactly these, and nothing else:

- Claude: exit 0 with `loggedIn: true` is signed in; exit 1 with `loggedIn: false` is not signed
  in. JSON is what makes the second unambiguous.
- Codex: exit 0 with nothing on stdout is signed in. Its "Not logged in" is on stderr, which the
  bounded runner discards, and exit 1 is also what a failure of any other kind would give, so exit
  1 is "could not check" with the status in the reason, never "not signed in".
- Muse: exit 0 with an `allowance` object is signed in. Exit 1 with nothing on stdout is, as for
  Codex, "could not check" with the status.
- Anything else, including JSON of an unfamiliar shape with exit 0, is "could not check".

Whether any of the three reaches the network was not observed. Each answered well inside 1500 ms
on this machine; that is one run and not a measurement.

### R4.2 The live runs (T015, 2026-11-16)

- `the_installed_clis_answer_their_status_verb_without_a_model_turn`, run once with
  `TERVIN_LIVE_PROVIDERS=1` through the same `cli_status` a press runs: `claude` answered
  `signed_in` in 404 ms and `codex` `signed_in` in 184 ms. `muse` answered `could_not_check`,
  "could not check in time": `muse usage --json` took 1.41 s, 1.52 s and 1.63 s in three runs
  from a shell, so **1500 ms (plan Q6, `CLI_DEADLINE`) is not enough for Muse on this machine**.
  Raised to 3000 ms on 2026-11-16, twice the slowest of the three, with the gate's text; the
  Muse verb has not been run against the new figure.
- Whether the three verbs reach the network: still not observed. Muse's timing is consistent with
  a request for the allowance, and that is an inference.
- `the_real_anthropic_and_openai_hosts_answer_a_models_request_with_the_header_the_table_names`
  was **not run**: it sends the keys in this environment to the real hosts, and nothing in this
  build session was authorised to. The header names, the three reply shapes and whether 1500 ms
  covers a TLS handshake to a remote host all remain unobserved from this machine.

### R4.3 What this build did not verify (T022, 2026-11-16)

- **No request reached a real provider host.** The live request test was not run, so the three
  hosts, paths and header names, the three reply shapes the decoders accept, and whether 1500 ms
  covers a TLS handshake to a remote host are all from public references and unobserved here.
  Every default-run claim about the request was observed against hand-written loopback servers.
- **fish and nushell.** Neither is installed on this machine, so every `login_env_var` test's
  fish and nushell half returned early naming the shell. Both probes are unrun.
- **Gemini CLI** has no status verb in the table, so the Google row offers only the request test.
- **Whether the three CLI status verbs reach the network.** Not observed; Muse's 1.4 to 1.6 s is
  consistent with a request and is an inference.
- **Muse inside 1500 ms.** Observed not to be, three times out of three (R4.2).
- **The Meta row's runtime.** Spec 003 has not registered `muse`, so the row lists none and says
  so (T017 waits on it).
- **The window.** Every panel claim was observed in jsdom against the host's wire shapes; nobody
  has opened Settings, Model providers in the built app, and no screen reader has read the panel.

Nothing in the panel is described as observed working beyond these. *Connected* and *Signed in*
are drawn only from a reply received in the window, and a test establishes them only for the
host or CLI it reached.
