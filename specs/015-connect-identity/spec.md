# Feature Specification: Connectors, notifications and identity

**Feature Branch**: `015-connect-identity` | **Created**: 2026-11-03 | **Status**: Draft, rewritten 2026-11-03 against `f4d0a10`
**Input**: v3 spec section 9 Connect and 8.5 IPC (`docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:306-309,281-288`); phase 8 items `docs/superpowers/TODO.md:350-354`; parity finding 6 (Integrations drawn as Connected); the design's Integrations, Notifications and Team panels and the bell sheet.

## Context

Every sentence here is true of the tree at `f4d0a10`.

1. **No connector exists.** `ls crates` is eleven crates and no `tervin-connect`; `grep -rni "github app|slack|webhook|jira|sso|scim|oidc|saml|smtp" crates --include=*.rs` hits only a sample workflow's description (`crates/block-engine/src/workflow.rs:515`) and prose. Dependants already cite this spec for the transport: 001 (`specs/001-factory-pipeline/spec.md:14,67,174,178,306,317`, issues over "015's hand-written HTTP fixture"), 013 US5 (`specs/013-review-in-full/spec.md:206-219`, PR creation and the Launchpad, "the send is 015 US1's"), 012 (`specs/012-coordinator/spec.md:26`, the webhook rows), 030 (`specs/030-steer-routines-remote/spec.md:254`, event routines read this spec's poll), 004 (`specs/004-cross-host-plugins/spec.md:109`, the MCP connectors row is this spec's), 009 (`specs/009-providers/spec.md:66`, `prices.toml`).
2. **`reqwest` is used in two files, and a test enumerates every network site.** `OUTBOUND` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs:168-252` lists six sites (the two `reqwest` files under `crates/agent-runtime/src/local/`, the ssh probe, ssh panes, ssh forwards and the test-only sshd fixture) and is keyed on file and construct in both directions, so a new `reqwest` site fails the build until it is listed with what it reaches and carries. The webview reaches nothing: `connect-src 'self' ipc: http://ipc.localhost` (`crates/tervin-app/tauri.conf.json:39`), held by `the_production_csp_cannot_reach_off_this_machine` (`crates/tervin-app/tests/capability_surface.rs:499`). Every connector call is therefore Rust behind an IPC command.
3. **No build listens on a network port** (`SECURITY.md:250-256`), and `TcpListener` is itself a listed construct (`nothing_leaves_this_machine.rs:93-97`). An inbound webhook is not something Tervin can receive; GitHub events reach it by polling through the connector.
4. **Secrets are environment variable names only**, resolved through the login shell at the moment of use, no Keychain (v3 decision 29, `2026-09-01-tervin-v3-glow-design.md:72`; `crates/tervin-app/src/macos.rs:430`). `tervin_core::binaries` asks the login shell for PATH only (`crates/tervin-core/src/binaries.rs:64`, "its output is parsed, never executed"); a variable read on the same route does not exist yet and 009 needs the same one.
5. **Notifications today are one channel.** `NotificationPrefs { long_command, approval, thread_end }` (`crates/tervin-app/src/macos.rs:1526-1534`; `ui/src/lib/api.ts:1493-1500`); `notification_settings` and `notification_settings_save` are registered (`crates/tervin-app/src/lib.rs:1149-1150`; `crates/tervin-app/src/commands.rs:5056-5099`); authorisation is `notAsked | granted | refused | unknown` with a `systemNotice` (`api.ts:1511-1526`). `thread_end` posts on Completed, Failed, Interrupted or Disconnected (`macos.rs:252`). Delivery from the built app has never been observed (`macos.rs:246,258,271`). The Settings section draws the three switches beside an `Empty` saying the matrix is not built (`ui/src/surfaces/settings/SettingsSurface.tsx:175-192`), held by `draws_the_notification_rows_it_has_beside_the_matrix_it_does_not` (`ui/src/surfaces/settings/settings.nav.dom.test.tsx:364`).
6. **The bell is derived on every open and stored nowhere**, from four sources: decisions waiting with their deadline sentence, Threads needing a person, errors since Debug was last opened, commands finished out of sight (`ui/src/lib/store.ts:8177-8250`; `ui/src/shell/Bell.tsx:46-58`); width 340 (`Bell.tsx:37`); empty "Nothing is waiting on you." with a Ledger route (`Bell.tsx:142`).
7. **OSC 777;notify is already read** as a desktop-notification request and, under the `warp://cli-agent` title, as an agent's lifecycle (`crates/terminal-core/src/signals.rs:8-11`; `crates/tervin-app/src/pane_agents.rs:11-16`, verified against Claude Code 2.1.220 on a real PTY). The notification half has no reader in the window.
8. **Integrations and Team are absences** (`ui/src/surfaces/settings/useSettings.ts:124-129,131-136`; lines `ui/src/lib/strings.ts:1610-1612,1616-1618`). MCP config is read as names only: `McpConfigFile { path, kind, servers, error }`, "Commands and environment are deliberately never read" (`api.ts:790-796`); a live session reports `mcp_servers { name, status }` (`api.ts:848`); both are drawn under Advanced, Agents (`ui/src/surfaces/settings/agents.tsx:160-161,350`).
9. **Tervin has no account.** The top-bar name is `git config user.name` (`ui/src/shell/Identity.tsx:7-14`; `crates/git-service/src/identity.rs:33-39`) and the identity menu refuses Log out, Upgrade and their kind because "a row implying one would be a capability claimed by a menu item" (`Identity.tsx:24-27`).
10. **The Ledger can name an outside actor** (`Actor::External { tool }`, a self-report framed as a claim, `crates/block-engine/src/run.rs:63-68`; used by `tervin mcp` at `crates/tervin-app/src/mcp_server.rs:273-289`), a trigger and an agent (`run.rs:59-62`); `Run.intent` is verbatim and never redacted (`run.rs:252-258`); gates are `enforced_allow | enforced_deny | enforced_unanswered | observed | ungated` (`api.ts:1553-1558`).
11. **Three tables are named and deliberately absent**: `notifications`, `identity` (with `observed_at`) and `integrations` (v3 section 8.3, `:261-263`); `tervin-work` is at `SCHEMA_VERSION = 5` and says why they are missing (`crates/tervin-work/src/store.rs:16-19,53`; `docs/ARCHITECTURE.md:399-401`). `CLAUDE.md` requires a written plan and an adversarial review before the SQLite schema or the IPC surface changes.
12. **The capability walk covers runtimes only**: `declared_capability_sets` walks `RuntimeRegistry` into `tervin_core::Capabilities` (`capability_surface.rs:631-649`) and `every_capability_a_runtime_declares_absent_says_why` (`:689`) is what makes `Partial` carry a note. A connector is not a runtime and is in no walk today.
13. **Live tests return early**: `TERVIN_LIVE_CLAUDE` (`crates/agent-runtime/src/claude/hooks.rs:987`), `TERVIN_LIVE_CODEX` (`crates/agent-runtime/src/codex/runtime.rs:1349`). No `TERVIN_LIVE_GITHUB` exists.
14. **The Codex adapter refuses a price list**: "Codex reports token counts, never money. Tervin shows the tokens rather than deriving a price from a list that changes." (`codex/runtime.rs:243-245`). v3 decision 34's `prices.toml` (`glow-design.md:77`) is that list; the file does not exist (`find . -name prices.toml`), `TODO.md:351`.
15. `gh` 2.100.0 is on this machine (`gh --version`) and nothing in the tree calls it. `open_path(path, confirmed)` is the one route to a URL (`api.ts:3620`; `SECURITY.md:305-307`, destinations outside `http`, `https`, `mailto` refused by name).

## Design authority

Design = `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a`. The three panels sit in Settings' one stacked page in the design's order (ruling 3; the page is 016's, the rows are this spec's). Renderer: section box D:281, header D:282, empty text D:283, row D:286, tag D:288, main D:290, sub D:291, meta D:296, pill D:297, 32px button D:298; defaults D:1277 (row), D:1472 (section). Settings blurb D:1273.

| Slot | The design draws | What the slot shows, and when |
|---|---|---|
| Integrations, GitHub App (D:1465) | pill `Connected`; sub "Installed on QuintinBotes/tervin. Sends to github.com." | `Not tested` (`--mut`) with "`GITHUB_TOKEN` not set in your environment", or "set, not tested. Test connection sends one request to api.github.com carrying GITHUB_TOKEN". After a token `integration_test` answered: "Reached <owner>/<repo> with GITHUB_TOKEN, answered 09:41. Sends to github.com.", pill `Connected`. The design's "Installed on <owner>/<repo>" is drawn only after the App slice's `GET /repos/{owner}/{repo}/installation` answered (US1), never from a token test. On an error: `Failed` (red) with the status and the words the server sent. |
| Integrations, Slack webhook (D:1466) | `Off`, "No webhook set." | As drawn until a variable name is saved; then "`SLACK_WEBHOOK_URL` set, not tested"; `Connected` only after `test()` answered, with the time. |
| Integrations, Board sync (D:1467) | `Off`, "Jira, Linear, Asana, Monday, ClickUp, Trello, GitLab. None connected." | As drawn, which is honest, until one tracker's `test()` answered; then "<tracker> answered 09:41" per connected one and the rest named as not connected. All seven are always named. |
| Integrations, MCP connectors (D:1468) | `3 registered`, "filesystem, postgres, fetch. All local." | Count = distinct names across every `McpConfigFile.servers`; sub = the names, each with the file it came from. "All local" is never written: commands are not read (`api.ts:793`). A session's `mcp_servers.status` (`api.ts:848`) adds "<name>: <status> in <Thread>" while observed. Empty: "No MCP server is named in any config file Tervin read." |
| Notifications (D:1457-1461) | rows Approval requested, Run failed, Gate refused a command; meta "Desktop on   Email off   Slack: no webhook set" | The three rows plus two product rows the design lacks, Thread ended and Long command (nothing removed). Each meta word is the switch and reads the channel's observed state: Desktop `on` / `off` / "macOS refused delivery" / "unknown in a dev build" from `authorisation`; Email `on` / `off` / "no SMTP set"; Slack `on` / `off` / "no webhook set". A missing channel is a word that opens Integrations, never a disabled switch. |
| Team (D:1456) | empty, muted: "No identity provider connected, nothing observed. SSO, SCIM and the role table stay unconfigured until a sign-in has happened." | "nothing observed" reports a probe that never ran. Until US4 lands: "Team is not built in this tree yet. Single sign-on, provisioning and roles are spec 015 US4; nothing has been probed." After: the design's sentence, which is then true, until a sign-in has been attempted; then the rows in US4. |
| Bell (D:72; sheet D:76-79) | 28px button with amber count; sheet 340 wide, radius 12, glass, header "NOTIFICATIONS" with "desktop only" at the right, rows 12.5px text and 10.5px `when`, empty "Nothing new." | The product's four sources stay (the design computes only the first, D:661-662) and a fifth joins (FR-009). The right-hand word reads the channels that are on: "desktop only" while that is true, "desktop, slack" after. Empty "Nothing new." with the product's Ledger route as the second line. |
| Unattended runs, webhook rows (D:1447-1448) | "Fires from the GitHub App." / "Off. Needs the GitHub App's review scope, which is not granted." | 030 US2 (routines) and 016 E4 (the panel) own the rows; this spec supplies the only inbound route, a poll (Context 3). The sub reads "polled through the GitHub connector, last 09:41", never "fires from". |
| Review, Other tabs (D:1386) | "Pull requests, sends to github.com QuintinBotes/tervin" | 013's row; the repository name is this connector's observed answer, drawn only after one. |

Design gaps (ruling 4): no row for the token variable, no SMTP row, no Test connection control on an Integrations row, no sign-in control on Team. Each is composed from the component sheet (a Field for the variable name under the row's sub; D:298's 32px button labelled "Test connection"; `Button` on Team) and reported for the owner to draw.

## User Scenarios & Testing

### User Story 1 - GitHub, observed (Priority: P1)

`crates/tervin-connect/src/github.rs`: a token from the variable the user names (default `GITHUB_TOKEN`), resolved through the login shell at use (Context 4). `test()` is `GET /repos/{owner}/{repo}` for the open project's `origin` (through `git-service`) and returns words and a timestamp. The App (installation token) is the second slice; its "Installed on" sentence comes from `GET /repos/{owner}/{repo}/installation` and nowhere else.

**Why P1**: 001 US3 (issues), 013 US5 (PR creation and the Launchpad) and 030's event routines all wait on this transport.

**Independent Test**: `crates/tervin-connect/tests/github.rs` against a hand-written HTTP server on loopback (the fixture 001:178 names): `the_row_stays_not_tested_after_a_token_name_is_saved` (the fixture receives zero requests), `a_test_that_answers_draws_connected_with_the_repository_and_the_time`, `a_test_that_fails_names_the_status_and_the_words`, `every_request_carries_only_the_fields_the_sheet_listed`, `a_token_value_never_leaves_the_environment` (the fixture's token appears in no table, no Ledger row, no IPC payload). Live behind `TERVIN_LIVE_GITHUB=1`; returns early otherwise.

1. **Given** `GITHUB_TOKEN` unset, **When** Integrations opens, **Then** the row reads `Not tested`, "`GITHUB_TOKEN` not set in your environment", and no request is made.
2. **Given** the variable set, **When** the user saves its name, **Then** the row still reads `Not tested`, "set, not tested. Test connection sends one request to api.github.com carrying GITHUB_TOKEN".
3. **Given** saved, **When** Test connection is pressed, **Then** one `GET` goes to the named host; the Ledger gets a row, `Actor::Human`, intent "github test → api.github.com /repos/<o>/<r>", gate `ungated` (the press is the consent); the row reads `Connected`, "answered 09:41".
4. **Given** a 401, **Then** `Failed`, "api.github.com answered 401: Bad credentials", and `Connected` is never drawn.
5. **Given** 001 or 013 asks for an issue or a PR, **When** the sheet opens, **Then** it names the destination host, the path and every field; **When** confirmed, the Ledger row records those and not the body text; a send caused by an agent's turn passes Tervin Rules as `enforced_*` rather than `ungated`.

### User Story 2 - Notifications: the matrix, the channels, the bell (Priority: P2)

Five events by three channels, each cell observed; one delivery log; the bell with a fifth source. Answering a gate through a channel (a reply in Slack that approves) is spec 030's; this spec sends and never reads a channel.

**Independent Test**: `ui/src/surfaces/settings/settings.notifications.dom.test.tsx`: `draws_five_event_rows_and_reads_each_channels_word_from_what_the_host_said`, `a_channel_with_no_connector_is_a_word_that_opens_integrations_not_a_switch`. `crates/tervin-app/tests/notifications.rs` against a hand-written HTTP server: `a_slack_post_carries_the_event_the_thread_title_and_the_task_key_and_not_the_command`, `a_gate_refusal_posts_once_per_enforced_deny_and_never_for_an_observed_one`, `run_failed_posts_on_failed_and_thread_ended_on_the_other_three_states`, `every_delivery_is_recorded_with_its_destination_and_outcome`. Bell: `an_osc_777_notify_from_a_pane_lights_the_bell_and_nothing_else` driving `printf '\e]777;notify;t;b\a'` into a real PTY.

1. **Given** macOS `refused`, **Then** the Desktop word reads "macOS refused delivery" and the `systemNotice` is drawn once above the rows (the `macos.tsx:191-195` pattern).
2. **Given** no SMTP and no Slack saved, **Then** "Email: no SMTP set" and "Slack: no webhook set", each a word opening Integrations.
3. **Given** Slack `Connected` and Approval requested's Slack cell on, **When** a gate request arrives, **Then** one POST to the webhook host carrying `{event, thread_title, task_key, deadline_kind, when}` and not the command line unless the per-channel "include the command text" switch (default off) is on; a `notifications` row records channel, host, `posted_at`, outcome.
4. **Given** Gate refused a command on, **When** Rules answer `enforced_deny`, **Then** one post with the rule's reason; an `observed` refusal posts nothing under that event.
5. **Given** a Thread reaches Failed, **Then** Run failed fires; Completed, Interrupted and Disconnected fire Thread ended, so the design's label is never posted for a success.
6. **Given** a pane's program emits `OSC 777;notify;<title>;<body>` without the `warp://cli-agent` title, **Then** the bell lists "<title>: <body>, pane N", amber while the pane is unfocused, gone once it is focused.
7. The sheet's right-hand word reads the on-channel set; empty is "Nothing new." (D:79).

### User Story 3 - Slack, SMTP and the seven trackers (Priority: P3)

Each an adapter in `tervin-connect` with `test()`, a state row and the list of what it sends on the row. Slack: a webhook URL from a named variable; `test()` posts "Tervin test connection at <time>". SMTP: host, port, from, to, a credential variable; `test()` sends one message to the user's own address; tests speak SMTP to a hand-written server on loopback. Trackers (Jira, Linear, Asana, Monday, ClickUp, Trello, GitLab): `test()` and a read-only `list_issues` first; a write (Task to issue) is a later per-tracker task behind US1's sheet. `list_issues` rows land in 013 US5's Launchpad, from which 001 US3 files Tasks.

**Independent Test**: `a_tracker_with_no_variable_is_named_not_connected_and_never_called`, `the_seven_trackers_are_named_whether_or_not_any_is_built`, `a_slack_test_draws_connected_only_after_the_host_answered`, `an_smtp_test_goes_to_the_users_own_address_and_the_row_says_when`.

1. **Given** no variable, **Then** the row is `Off` as drawn and the fixture sees nothing.
2. **Given** Slack answered 200, **Then** `Connected` with the time; 500 draws `Failed` with the words.
3. **Given** a tracker listed issues, **Then** nothing becomes a Task without the sheet (001 US3's rule).

### User Story 4 - Identity and Team (Priority: P3)

[NEEDS CLARIFICATION: scope. The product refuses an account (Context 9) and no build listens (Context 3); the design draws a Team panel (D:1456). Decision 1 below.] If in scope: OIDC sign-in opens the issuer's authorize URL through `open_path` with the destination shown, binds a loopback `TcpListener` for one callback and only for the length of one sign-in (listed in `OUTBOUND` with that reason, and `SECURITY.md:250`'s "No listening network port in any build you can download" amended in the same commit to name it), exchanges the code, and records `identity { subject, issuer, roles, observed_at }`. SAML is the same shape with a POST binding to loopback. SCIM needs an inbound port no build opens: `Unsupported { reason: "needs an inbound HTTP port, and no Tervin build listens. A team server would." }` and the row says so. RBAC maps a signed-in role name to a set of `PolicyRule`s (`crates/rules-engine/src/policy.rs:148-156`) as data through `rbac_roles_save`; the row reads "roles from <issuer>, applied as N rules" only after a sign-in was observed. Nothing changes the top-bar identity (D:73 is git's name and stays so).

**Independent Test**: a hand-written OIDC issuer on loopback (discovery document, authorize redirect, token endpoint): `before_any_attempt_the_team_panel_says_nothing_was_probed`, `a_sign_in_records_the_subject_the_issuer_and_the_time_observed`, `no_port_is_open_before_or_after_a_sign_in`, `scim_is_declared_unsupported_with_the_port_reason`. Live behind `TERVIN_LIVE_OIDC=1`.

1. **Given** nothing configured, **Then** Team is the empty panel with the corrected sentence.
2. **Given** an issuer URL saved, **When** Sign in is pressed, **Then** the browser opens the named issuer, the listener is bound, and **Then** after the callback the panel draws Identity (subject, issuer, observed_at), Provisioning (SCIM, unsupported, reason), Roles (count of rules applied).
3. **Given** Sign out, **Then** `signed_out_at` is written and the panel returns to the empty sentence with "last signed in <time>".

### Edge Cases

- Every request names its destination on screen before it is sent and in the Ledger after; a proxy from the environment (`SECURITY.md:141-143`) is named on the row when set.
- A `.tervin/` that arrives with a clone cannot name a connector, a webhook, a variable or an issuer (Constitution III); connector configuration lives in Tervin's own data directory only.
- A variable set to an empty string reads "set to an empty value", not "not set".
- A `test()` is bounded at 10 s (the reason at the constant: a person is waiting with a button pressed); past it the row says "no answer in 10 s", which is not `Failed`.
- The token value never enters `Run.intent` (`run.rs:252-258`), a table, or an IPC payload; the Ledger row carries host, path and field names.
- A gate refusal that reaches no on-channel is still in the Ledger; the matrix is about delivery, not record.

## Requirements

- **FR-001**: `crates/tervin-connect`, the twelfth crate, depending on `tervin-core` and `git-service` only. `trait Connector { id, display, hosts() -> &[&str], sends() -> &[&str], test() -> Result<Observation { words, at }> }`; `ConnectorState { declared: CapabilityLevel, observed: Option<Observation> }`, `Partial` with a note until the first observation and `Supported` only while one is held. Bound documents move in the same commit: the tree at `docs/ARCHITECTURE.md:54-70`, the count at `CLAUDE.md:176`, `ui/src/lib/docs.cratemap.test.ts`.
- **FR-002**: every `reqwest` and `TcpListener` site in the crate is listed in `OUTBOUND` (`nothing_leaves_this_machine.rs:168`) with what it reaches and carries; `every_connector_the_app_registers_declares_partial_with_a_note_until_observed` in `capability_surface.rs` walks `tervin_connect::registry()` the way `declared_capability_sets` walks runtimes (`:631-649`).
- **FR-003**: IPC, each with an `api.ts` wrapper and an `invoke()` caller (`ui/src/lib/ipc.registered.test.ts`), after a plan and an adversarial review: `integration_list`, `integration_save` (kind, variable names, non-secret config), `integration_test`, `integration_sync_now`; `notification_list` (the delivery log); `notification_settings_save` extended to the matrix; `identity_begin_signin`, `identity_status`, `identity_signout`, `scim_status`, `rbac_roles_save`; events `integration://state`, `identity://observed`.
- **FR-004**: `NotificationPrefs` becomes five events by three channels (`approval`, `run_failed`, `gate_refused`, `thread_end`, `long_command` by `desktop`, `email`, `slack`); the three stored booleans migrate into the desktop column; `gate_refused` posts only on `enforced_deny`; `run_failed` only on Failed; the Desktop word reads `authorisation`.
- **FR-005**: tables in `tervin-work` by a numbered step from `SCHEMA_VERSION` 5 (`store.rs:53`; 001 FR-002 adds a step too, and whichever lands first takes the next number): `integrations (id, kind, config_json, last_test_at, last_test_words, last_test_ok)`, `notifications (id, event, channel, destination_host, posted_at, outcome, thread_id, task_id)`, `identity (subject, issuer, roles_json, observed_at, signed_out_at)`. No column in any of them holds a secret.
- **FR-006**: secrets are variable names (decision 29), read through a login-shell variable route added beside `binaries.rs:64`'s PATH read, with the same ten-second bound (`LOGIN_PATH_TIMEOUT`, `binaries.rs:57`) and `Unproven` arm; shared with 009's `provider_test`; an unset variable draws "not set in your environment".
- **FR-007**: every send a person or an agent starts: a sheet naming host, path and fields; a notification post (US2) is consented by its matrix cell instead, whose switch names the host and the FR-008 fields beside it when it is turned on, and every post gets a delivery row; a Ledger row (`Actor::Human` for a press, the Thread's `Actor::Agent` or `Actor::Trigger` otherwise), intent "<connector> <verb> → <host> <path>"; a person's press is `ungated`, an agent's send passes Tervin Rules.
- **FR-008**: the Slack and email payload is `{event, thread_title, task_key, deadline_kind, when}`; command text only behind "include the command text" per channel, default off.
- **FR-009**: the bell gains a fifth source, `OSC 777;notify` from a pane without the `warp://cli-agent` title (`signals.rs:8-11`), one row per pane, cleared on focus; the sheet's right-hand word reads the on-channel set; empty "Nothing new." with the Ledger route.
- **FR-010**: the MCP connectors row counts distinct names across `McpConfigFile.servers`, names each file, never writes "local", and adds a session's `mcp_servers.status` while observed.
- **FR-011**: GitHub events for 030 US2 and 016 E4 arrive by `integration_sync_now` and a timer whose interval is a named constant with its reason; the row says "polled, last 09:41"; no webhook is ever opened.
- **FR-012**: identity per US4, blocked by Decision 1; SCIM `Unsupported` with the port reason in every case.
- **FR-013**: `prices.toml`, blocked by Decision 2. If kept: `crates/tervin-core/prices.toml` with `as_of`, a test failing past ninety days with the reason at the constant, local models priced zero, and its only reader 011's cost rows, which draw a derived figure as "estimated at prices as of <date>" and never beside a reported figure without that label.

**Key Entities**: Connector (id, hosts, sends, test); Observation (words, at); ConnectorState; Integration row; the notification matrix (event by channel); Delivery record; Identity record.

## Success Criteria

- **SC-001**: no Integrations, Notifications or Team cell reads `Connected`, `on` or a subject without a row in `integrations`, `notifications` or `identity` carrying an observed time; the dom tests assert from the host's answer alone.
- **SC-002**: `every_outbound_network_call_site_is_named_and_justified` and `the_production_csp_cannot_reach_off_this_machine` stay green with every new site listed and no CSP change.
- **SC-003**: the fifteen matrix cells each either switch a channel that exists or name what is missing; zero silent disabled controls (the `settings.refusals.dom.test.tsx` pattern).
- **SC-004**: a gate refusal, a failed run and an approval request each reach every on-channel exactly once, each with a delivery row.
- **SC-005**: `a_token_value_never_leaves_the_environment` holds over the three tables, the Ledger and every IPC payload.
- **SC-006**: 001 US3 and 013 US5 build against this crate's loopback fixture without a network.

## Assumptions

- 016 US2 and E1's stacked Settings page lands before or with this; the rows are the same under the nav rail.
- 030 owns answering a gate through a channel and the routine rows, 016 E4 the Unattended runs panel; 013 owns PR creation; 001 owns issue composition and dedupe; 011 owns every cost figure.
- A hand-written loopback HTTP, SMTP or OIDC server is "the real protocol over a real pipe" (Constitution II).
- Desktop delivery from the built app stays unobserved (`macos.rs:246`) until someone observes it; this spec does not change that sentence.

## Changes outside this repository

A GitHub token or App installation on the owner's account, a Slack incoming webhook, an SMTP account and an OIDC test issuer, each the owner's to create; Tervin installs none and commits none.

## Decisions for the owner

1. **Identity scope (US4, FR-012).** The product refuses an account (`Identity.tsx:24-27`) and no build listens (`SECURITY.md:250`); the design draws Team (D:1456). (a) Build OIDC sign-in with a loopback callback and declare SCIM unsupported, which amends `SECURITY.md:250`'s no-listening-port promise to "none but a loopback port for the length of one sign-in"; (b) keep Team as the honest empty panel and retire `TODO.md:353`. Blocks FR-012.
2. **`prices.toml` (FR-013).** Decision 34 against `codex/runtime.rs:243-245`, which refuses a price list by name. Keep the file with the "estimated" label, or retire decision 34 and let 009:66 and 011 draw tokens where money is not reported. Blocks FR-013.
3. **GitHub token source.** A variable name (decision 29) first and the App second; or `gh auth token` as the source, a CLI read under Constitution V that reuses the owner's existing login. Does not block.
4. **"Include the command text" default off** per channel (FR-008): confirm.
