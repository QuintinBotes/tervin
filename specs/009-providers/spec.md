# Feature Specification: Model providers and keys

**Feature Branch**: `009-providers` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: v3 spec phase 4 (`docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:411`: `models.rs`, BYOK, Test
connection); decisions 10, 29 and 34 of that spec (`:53`, `:72`, `:77`); `docs/superpowers/TODO.md:272-273`;
the premise check of 2026-11-03 (`premises-001-009.md`, 009 row 3: the earlier draft reversed decision 29).

## Context

True of the tree at `4a5c3a9`:

- **There is no Keychain, by decision, and the earlier draft of this spec said the opposite.** Decision 29:
  "Secrets are environment variable names only. Tervin resolves them through the login shell at the moment
  of use, Test connection reads them live, absent says 'not set in your environment'. Tervin writes no
  secret to disk. No Keychain." (`glow-design.md:72`). The product says it on its own face
  (`crates/tervin-app/src/macos.rs:426-433`: "Tervin holds no secret of its own and writes nothing to the
  Keychain: each agent authenticates through its own CLI or environment"), `SECURITY.md:587-596` argues it,
  `docs/AGENTS.md:195-202` documents it. This spec keeps decision 29; `provider_key_save` is gone.
- **The name-not-value rule is already implemented twice.** `AgentProfile.secrets_from_env`
  (`crates/agent-runtime/src/profile.rs:123-133`, `ui/src/lib/api.ts:596-602`) holds variable names a
  profile reads at launch; `missing_secrets` (`profile.rs:305-312`) says which are unset before a Thread
  starts; `ACCOUNT_SELECTING_VARS` names `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
  `CLAUDE_CODE_OAUTH_TOKEN` (`:51-56`). `SavedEndpoint.api_key_env` (`profile.rs:350-370`) does the same for
  a model endpoint, and `LocalModelRuntime::with_api_key_from_env` / `key_variable_is_unset`
  (`crates/agent-runtime/src/local/mod.rs:346-365`) is the one resolution, read from Tervin's own
  environment. `agents_add_local_model` (`crates/tervin-app/src/commands.rs:3562-3595`) takes a session-only
  `api_key` that reaches the adapter and no file, and `api_key_env`, the only credential-shaped thing that
  reaches `agents.toml`. Tests: `a_secret_named_in_a_profile_is_read_from_the_environment_not_from_disk`
  (`profile.rs:1191`), `a_profile_whose_secret_is_absent_says_so_before_launching` (`:1235`).
- **Local endpoints are discovered, not assumed.** Nine loopback addresses (`local/mod.rs:120-197`,
  LM Studio `:1234`, Ollama `:11434`, vLLM `:8000`, the contested `:8080`) are probed with `GET /v1/models`
  at window open, in one wave bounded by `CONCURRENT_PROBES = 16` (`registry.rs:52`) and
  `PROBE_TIMEOUT` 1500 ms (`local/mod.rs:51`). `ProbeOutcome` has three arms, `Answered`, `Refused`,
  `Undecided(reason)` (`:521-532`), and only a refusal may be drawn as an absence. The notes are "N
  model(s) loaded: ..." (`:646`), "Nothing is answering at <addr>." (`:667`), "Could not establish what
  is at <addr>: <reason>" (`:676`), "Identified as <product> by its answer to <route>" (`:691-696`), and
  "<VAR> is not set in the environment Tervin was launched in, so requests to this endpoint carry no key"
  (`:743-751`). The result is drawn under Settings, Advanced, Agents: `LookAgain` (`agents.tsx:209-220`),
  Discovered runtimes (`:222-293`), and the Add a model endpoint form with its "Key variable name
  (optional)" field of kind `secret-name` (`:939-1070`, `strings.ts:1582`, `:1698` placeholder
  `OPENAI_API_KEY`). `GET /v1/models` is an allowlisted outbound site
  (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:168-183`); the webview's CSP reaches nothing
  external (`capability_surface.rs:499`), so every provider request is a Rust command.
- **The Model providers panel is an absence** (`ui/src/surfaces/settings/useSettings.ts:109-117`,
  `strings.ts:1604-1606`: "Phase 4 brings providers: Anthropic, OpenAI, Google and the local endpoints").
  Nothing in `crates` contacts `api.anthropic.com` or `generativelanguage.googleapis.com` (grep, no non-test
  hit). `models.rs` does not exist (`git ls-files`). `useSettings.ts:14-15` names a design order and a
  "Board rules" panel the design does not have; spec 016 owns the stacked page that replaces the rail.
- **Each host manages its own sign-in, and reports it.** `claude --help` (2.1.317): "Anthropic auth is
  strictly ANTHROPIC_API_KEY or apiKeyHelper via --settings (OAuth and keychain are never read)" under
  `--bare`; `claude auth status --json`. `codex login --with-api-key` reads stdin ("printenv OPENAI_API_KEY
  | codex login --with-api-key"); `codex login status`. `muse auth set --provider <PROVIDER>
  --api-key-stdin`; `muse login` ("META_API_KEY always takes priority over the account login"); `muse usage
  --json` ("Show your subscription allowance (no model turn)"); `muse --provider echo, meta, or local`.
  `gemini --help` says nothing about keys or sign-in. Tervin reads none of these credentials: Claude's
  `account_hint` reports only the presence of a credential variable (`claude/mod.rs:1192-1217`), the
  pattern this spec extends.
- **What each runtime says about cost and models**, which the panel draws per row: `cost_reporting`
  `Supported` on Claude Code (`claude/mod.rs:263`), `Partial` "Codex reports token counts, never money"
  (`codex/runtime.rs:243-245`), `partial` "no price for a model running on your own machine"
  (`local/mod.rs:417-420`), `unsupported` on ACP (`acp/mod.rs:235-237`); `model_selection` `Unsupported`
  on ACP (`acp/mod.rs:239-242`). Gemini reaches Tervin as `gemini-acp` (`capability_surface.rs:661-663`)
  or the generic pane `gemini` (`registry.rs:86-94`). Muse's runtime id is `muse` (spec 003).

Not this spec: the launch modal's model and effort rows (spec 007); Muse's `model/list` and provider modes
over MSP (spec 003 FR-005); `prices.toml`, cost estimates and the modal's cost row (spec 015, decision 34;
`work.rs:3362` `COST_BASIS` and `useBoard.ts:265-270` stay absences until it lands); Insights' "where
reported" (spec 011); the Settings stacked page and panel order (spec 016); the Codex app-server (spec 027).

## Design authority

The panel is D:1426-1431, drawn by the section box of D:281 (1120px, radius 12, padding 14/16), the header
of D:282 (mono 10.5 uppercase title in `var(--ink2)`, optional count chip and 28px action button), and the
row of D:286 (radius 10, padding 10/12) with `main` 13px/500 (D:290), `sub` 11.5px `var(--ink2)` (D:291),
`pill` 20px mono 10.5 uppercase with a 6px dot, `pillGlow: none`, `pillAnim: none` (D:297), and `buttons`
32px radius 8 at 12.5/500 (D:298). Row and section defaults are D:1277 and D:1472. The blurb (D:1273)
names "model providers". Pill colours: Connected green `#4ADE80`/`rgba(74,222,128,.4)`, No key red
`#F0716B`/`rgba(240,113,107,.4)`, Partial amber `#F5B860`/`rgba(245,184,96,.4)`; the muted pill is
`#7C7E8C`/`var(--bd)` (D:1448's `off`).

| Slot | Design line | What it shows when the data is absent or unobserved |
|---|---|---|
| Anthropic row: main, sub "Reached api.anthropic.com, 6 models listed, 09:41", pill Connected | D:1427 | Before a test: pill `Not tested` (muted), sub "Claude Code manages its own sign-in; Tervin does not read it. ANTHROPIC_API_KEY <is set in Tervin's environment, named by profile 'x' / is not set>." |
| OpenAI row: sub "No key set. codex not found on PATH either.", pill No key | D:1428 | Exactly that sentence only when `OPENAI_API_KEY` is unset in Tervin's environment and the login shell answered without it, and `Located::NotInstalled`; a login shell that did not answer reads "could not check whether OPENAI_API_KEY is set: <reason>", and `Unproven { reason }` reads "could not check whether codex is installed: <reason>"; neither says "No key" or "not found" |
| Google row: sub "Reached generativelanguage.googleapis.com, 4 models listed, 09:41", pill Connected | D:1429 | "Gemini CLI manages its own sign-in; Tervin reaches it over ACP, which has no model selector." (`acp/mod.rs:239-242`), pill `Not tested` |
| Local row: sub "LM Studio at 127.0.0.1:1234 answered with 2 models. Ollama not answering on 11434.", pill Partial | D:1430 | Composed from `ProbeOutcome` per probed address, in probe order: answered first, refused next, undecided as "could not establish what is at <addr>". Pill `Connected` when every probed address answered, `Partial` when some did, `Nothing answering` (muted) when none, never a product name the reply did not give (`local/mod.rs:685-688`) |
| Meta row (design gap, ruling 4): the Anthropic row's form | none | "Muse Code manages its own sign-in (muse login). META_API_KEY <is set / is not set>." pill `Not tested` |
| Section action "Look again" (D:282 `actLabel`) and the Add a model endpoint form under the Local row | D:282, D:1430 | The design draws no action on this panel; the product's `LookAgain` and `AddLocalModel` move here unchanged because nothing is removed |
| Row button `Test` in the `buttons` slot, labelled with what it will do | D:298 | "Test: GET api.anthropic.com/v1/models with ANTHROPIC_API_KEY" where a variable is set, naming the host and the variable whose value the request carries; "Test: claude auth status" where only the CLI is present; hidden, not disabled, where neither exists, because the sub already says why |

## User Scenarios & Testing

### User Story 1 - Which provider serves which runtime (Priority: P1)

`crates/agent-runtime/src/models.rs` holds the provider table and the panel draws one row per provider with
the runtimes that serve it.

**Independent Test**: `models.rs` unit test `every_registered_runtime_belongs_to_exactly_one_provider`:
build the registry the app builds (`registry.rs`, `discover_snapshot`'s set plus `GENERIC_AGENTS`), map each
runtime id through `provider_of`, assert every id lands in exactly one row or in the named `OWN_CONFIGURATION`
list, and that each of Anthropic, OpenAI, Google, Meta and Local names at least one runtime id. `aider`,
`opencode` and `cursor-agent` (`registry.rs:95-120`) and any user-added ACP agent choose their provider in
their own configuration, which Tervin does not read: `provider_of` returns `None` for them and the panel names
them in one line under the five rows, "Aider, OpenCode, Cursor Agent: provider chosen in their own
configuration; Tervin does not read it.", never inside a provider row it did not observe (a design gap, ruling 4). Settings, Model providers: five rows in that order,
each sub naming its runtime ids.

- **Given** `claude-code`, **Then** Anthropic; `codex`, OpenAI; `gemini-acp` and `gemini`, Google; `muse`,
  Meta; every id `is_model_endpoint_id` accepts (`local/mod.rs:277-282`), Local.
- **Given** a user-added endpoint at a non-loopback address (`SavedEndpoint`), **Then** it is its own row
  under Local, named by `display_name`, with the same sub and pill rules.
- **Given** a runtime id the table does not know and `OWN_CONFIGURATION` does not list, **Then** the build fails at the test above, not the row.

### User Story 2 - A key is a name, and Test connection reads it live (Priority: P1)

The row reports whether the provider's variable resolves and Test sends one request the row named first.

**Independent Test**: with `ANTHROPIC_API_KEY` exported in the shell Tervin is launched from, the Anthropic
row's sub reads "ANTHROPIC_API_KEY is set in Tervin's environment" and the button reads "Test: GET
api.anthropic.com/v1/models with ANTHROPIC_API_KEY". Press it: the sub becomes "Reached api.anthropic.com, N models listed, HH:MM"
(full RFC 3339 stamp in `title`), pill `Connected`. Behind `TERVIN_LIVE_PROVIDERS=1` against the real host;
the default run drives `provider_test` at a hand-written HTTP server answering `GET /v1/models` over a real
socket (the shape `nothing_leaves_this_machine.rs:945` already uses) and asserts the request carried the key
in the provider's header and no body.

- **Given** the variable is unset in Tervin's environment, **When** the login shell answers (the query of
  `binaries.rs:64`, output parsed and never executed), **Then** the value is read from it for this one
  request, the sub says "from your login shell", and nothing is written anywhere (decision 29).
- **Given** it is unset in both, **Then** the sub reads "ANTHROPIC_API_KEY is not set in your environment"
  and the button, where the CLI is present, reads "Test: claude auth status".
- **Given** a CLI-status test, **Then** the sub attributes the answer: "claude auth status reports signed in,
  HH:MM"; the pill reads `Signed in` (green), never `Connected`, because Tervin reached nothing itself.
- **Given** the request fails, **Then** `ProbeOutcome`'s arms decide the words: refused is "Nothing is
  answering at <host>", undecided is "Could not establish what is at <host>: <reason>", pill `Not reached`
  (amber); a 401 is undecided with the status in the reason, not "No key".
- **Given** a key typed into the Add a model endpoint form (`api_key`, session only), **When** the endpoint is
  saved and tested, **Then** no file under `tervin_core::paths::config_dir()` (`paths.rs:12-21`) contains
  the value, scanned with `HOME` pointed at a temporary directory (`config_reload.rs:45-48`).

### User Story 3 - Local endpoints, observed in the designed sentence (Priority: P2)

The Local row says what answered, what refused and what could not be established, from the probe already
made; it never lists a default as present.

**Independent Test**: with LM Studio serving two models and nothing on 11434, the Local sub reads "LM Studio
at 127.0.0.1:1234 answered with 2 models. Ollama not answering on 11434." and the pill `Partial`. Stop LM
Studio, press Look again: "Nothing answering" (muted). Point a user endpoint at a port that accepts and never
answers: "could not establish what is at 127.0.0.1:<port>: timed out after 1500 ms".

- **Given** `identify` named the product (`local/mod.rs:689-696`), **Then** the sentence uses that name;
  **otherwise** the address, with the port's documented candidates as the design's "where reported" hedge.
- **Given** the named variable is unset, **Then** the row carries `local/mod.rs:743-751`'s sentence.

### Edge Cases

- The Google variable: `gemini --help` names no variable, so the Google row offers only the CLI-status form
  until the owner decides below; a BYOK test for Google is not drawn as possible.
- Muse's `model/list` carries `providerId` and `source` (`providerCatalog | fakeCatalog | bundledCatalog |
  ...`); the Meta row's sub names the source after spec 003 FR-005 lands, so an echo catalogue is never
  drawn as Meta's.
- Discovery runs once at window open (`agents.tsx:209-220`); every sub carries its check time as spec 007
  FR-004 adds it, and a stale observation is dated rather than refreshed silently.

## Requirements

- **FR-001** `crates/agent-runtime/src/models.rs`: `Provider { id, name, variable: Option<&str>, cli:
  Option<&str>, test: Option<ModelsRoute { host, path, header } > }` for Anthropic (`ANTHROPIC_API_KEY`,
  `claude`, `api.anthropic.com` `/v1/models`, header `x-api-key` with `anthropic-version`), OpenAI
  (`OPENAI_API_KEY`, `codex`, `api.openai.com` `/v1/models`, bearer), Google (variable per the owner's
  decision, `gemini`, `generativelanguage.googleapis.com`), Meta (`META_API_KEY`, `muse`, no route: `muse
  usage --json`), Local (no variable, no CLI, no route: the probe). `provider_of(runtime_id) -> Option<ProviderId>`,
  `None` only for the `OWN_CONFIGURATION` ids of US1.
  Named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`).
- **FR-002** `providers_status` IPC composes the rows in Rust from `models.rs`, the registry's `Discovery`
  (CLI `Located` arm, `ProbeOutcome` per endpoint), the profiles' `secrets_from_env` and `SavedEndpoint
  .api_key_env` names, and presence-only checks of each provider's variable (`claude/mod.rs:1192-1196`
  pattern). No value crosses IPC; the wire type has no field a key could sit in.
- **FR-003** `provider_test(provider_id)` IPC: resolve the variable (Tervin's environment, then the login
  shell), send one `GET` to the row's route with a `PROBE_TIMEOUT` budget and no body, map the reply through
  `ProbeOutcome`, return `{ outcome, models: usize, checked_at }`. OpenAI reuses `LocalModelRuntime::custom`
  (`local/mod.rs:317-329`) pointed at `https://api.openai.com/v1` and calls `probe()` (`:458`), never
  `discover()`, whose `identify` step (`:636-640`) would send further GETs to routes the button did not name; the
  `local/mod.rs` entry in `OUTBOUND` gains api.openai.com in its `reaches` and the key in its `carries`. Where no variable resolves and the CLI
  is present, run its status verb (`claude auth status --json`, `codex login status`, `muse usage --json`)
  with stdin closed and a 1500 ms budget and return its words, attributed. The new file joins `OUTBOUND`
  (`nothing_leaves_this_machine.rs:168`) with its `reaches` and `carries`. Plan and adversarial review
  before code: a secret-carrying path and two IPC commands (Constitution IV).
- **FR-004** The panel: D:1426-1431 plus the Meta row, inside spec 016's stacked page, replacing the absence
  at `useSettings.ts:109-117`; `LookAgain`, Discovered endpoints and `AddLocalModel` move from
  `agents.tsx:209-293, 939-1070` into it; `settings.nav.dom.test.tsx`, `settings.macos.dom.test.tsx:47`,
  `settings.chrome.dom.test.tsx:54` and `strings.ts:1604-1606` move with it. Both commands gain `invoke()`
  callers (`ipc.registered.test.ts:135-154`).
- **FR-005** Every pill is one of `Connected`, `Signed in`, `Partial`, `Not reached`, `No key`, `Not
  tested`, `Nothing answering`; the first two appear only after a reply arrived in this window, with its
  time; no pill glows or animates (D:1427-1430).
- **Key Entities**: `Provider`, `ProviderId`, `ModelsRoute`, `ProviderRow { provider, runtimes, variable:
  { name, set: bool, from: "tervin" | "login_shell" | None, named_by: Vec<profile id> }, cli: Located,
  endpoints: Vec<EndpointRow>, last_test: Option<TestResult> }`, `TestResult { outcome, models, words,
  checked_at }`.

Files: `crates/agent-runtime/src/{models.rs, lib.rs, local/mod.rs}`, `crates/tervin-app/src/{commands.rs,
lib.rs}`, `crates/tervin-app/tests/{nothing_leaves_this_machine.rs, capability_surface.rs}`,
`ui/src/lib/api.ts`, `ui/src/surfaces/settings/{useSettings.ts, agents.tsx, providers.tsx (new)}`,
`ui/src/lib/strings.ts`, `docs/ARCHITECTURE.md`, `docs/AGENTS.md:195-202`, `docs/superpowers/TODO.md:272-273`.

Tests a reader can write from this text: `every_registered_runtime_belongs_to_exactly_one_provider`
(`models.rs`); `a_test_connection_sends_the_key_as_a_header_and_nothing_else` and
`an_unset_variable_is_reported_by_name_and_the_request_is_not_sent` (`crates/tervin-app/tests/providers.rs`,
hand-written server); `a_key_typed_into_the_app_is_in_no_file_under_the_config_dir` (same file, `HOME`
redirected); `a_provider_row_says_not_tested_until_a_reply_arrived` and
`the_local_row_names_only_what_answered` (`ui/src/surfaces/settings/settings.providers.dom.test.tsx`);
`every_outbound_network_call_site_is_named_and_justified` keeps passing with the new site.

## Success Criteria

- **SC-001** No value of any provider variable appears in any file under `config_dir()` after save, test or
  restart; the only credential-shaped strings on disk are variable names.
- **SC-002** Every runtime the registry registers maps to exactly one provider row, and every row's runtime
  list is non-empty or says why.
- **SC-003** `Connected` and `Signed in` are drawn only with a time from a reply received in this window;
  a saved name or an installed CLI never earns either.
- **SC-004** Every outbound request this spec adds names its host, and the variable whose value it carries, on
  the button before it is sent, and the allowlist test enumerates its site.

## Assumptions

- `GET /v1/models` on Anthropic, OpenAI and Google answers an authenticated request with a model list; the
  header names above are from each provider's public reference and are checked at the first live run.
- `claude auth status`, `codex login status` and `muse usage` do not need a model turn; whether each reaches
  the network was not observed and the first live run records it in the row's sub.
- Spec 007 FR-004 lands `checked_at` on `Discovery`; until then the Local row's time is the test's own.
- Spec 003 registers the `muse` runtime id; at `4a5c3a9` no crate names it (grep `"muse"` over `crates` is
  empty), so the Meta row and US1's Meta assertion land with or after 003.

## Changes outside this repository

None.

## Decisions for the owner

- **The Meta row is a design gap**: D:1426-1431 draws four providers and the product has three hosts plus
  ACP and Local. Draw a Meta row in Claude Design or ratify the composed one; the spec builds it either way.
- **Google's BYOK variable** [NEEDS CLARIFICATION: `gemini --help` names none; `GEMINI_API_KEY` is the
  documented name but was not read from the binary]. Until decided, the Google row offers the CLI-status
  form only.
- **The Test button label carries the host** ("Test: GET api.anthropic.com/v1/models"), which the design's
  row vocabulary allows (D:298) and the consent rule requires; the design draws no button on these rows.
