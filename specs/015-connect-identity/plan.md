# Implementation Plan: Connectors, notifications and identity

**Branch**: `015-connect-identity` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/015-connect-identity/spec.md`, checked against the tree at `74b5750`
(`wave-4-checkpoints`), and the owner's decisions of 2026-11-14 and 2026-11-15 in
`docs/superpowers/plans/2026-11-14-road-to-standard.md`.

## Summary

A twelfth crate, `crates/tervin-connect`, holds every connector: a `Connector` trait with `test()`
returning words and a time, and a `ConnectorState` that is `Partial` with a note until an
observation is held. GitHub comes first (US1), because specs 001, 013 and 030 wait on its
transport; then the notification matrix with Slack and email as channels (US2); then the seven
trackers' `test()` and read-only `list_issues` (US3); then OIDC sign-in with a loopback callback
(US4), which the owner allowed on 2026-11-14: a listener on `127.0.0.1` opened when the person starts
a sign-in, one callback with a one-time code, then closed.

Every secret is a variable name, read through the login shell at the moment of use by spec 009's
`login_env_var` (009 T009, unbuilt). Every connector call is Rust behind an IPC command, every
`reqwest` or `TcpListener` site is a row in `OUTBOUND`, and every send names its host, path and
fields before it goes and writes a Ledger row after.

Spec 048 changes where this lands: Settings is one page with seven sections and the owner left out
Account; the Bell is replaced by the waiting slot and the problem row. Integrations and Team become
rows in Settings, Advanced (Q1), the matrix lives in Notifications, and the spec's fifth Bell source
is already served by spec 036 (below).

Protected, each covered by one `review-gate.md` (T002): three board tables (`integrations`,
`notifications`, `identity`) in one schema step; ten new IPC commands, two events and the reshape
of `notification_settings_save`; every new outbound site (GitHub, Slack, SMTP, seven trackers, the
OIDC issuer) and the first `TcpListener` outside a test fixture; the Ledger rows for each send, a
new `append_run` call site; and the RBAC mapping from a signed-in role to `PolicyRule`s, which
changes what the rules engine's policy holds.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Settings.

**Primary Dependencies**: `reqwest` as `agent-runtime/src/local` already uses it; SMTP spoken over a
`std::net::TcpStream` with `rustls` only if a provider requires TLS (T018 decides by observing the
owner's provider); no OIDC library: discovery, the authorize redirect and the token exchange are
three HTTP calls. `tervin-connect` depends on `tervin-core` and `git-service` only.

**Storage**: board schema: `integrations (id, kind, config_json, last_test_at, last_test_words,
last_test_ok)`, `notifications (id, event, channel, destination_host, posted_at, outcome, thread_id,
task_id)` and `identity (subject, issuer, roles_json, observed_at, signed_out_at)`, one step, the next
free `SCHEMA_VERSION` (5 today; 001, 012, 013 and 014 want steps too). No column holds a secret.
`NotificationPrefs` stays in the settings store and grows from four booleans to the matrix.

**Testing**: hand-written servers on loopback for each protocol: HTTP for GitHub, Slack and the
trackers, SMTP, and an OIDC issuer (discovery, authorize, token). New
`crates/tervin-connect/tests/{github,slack,smtp,trackers,oidc}.rs` and
`crates/tervin-app/tests/notifications.rs`. Live behind `TERVIN_LIVE_GITHUB=1`,
`TERVIN_LIVE_SLACK=1`, `TERVIN_LIVE_OIDC=1`; each returns early otherwise.

**Constraints**: no request before a press or a switched-on matrix cell; a token value never enters a
table, a Ledger row, an IPC payload or `Run.intent`; `test()` bounded at 10 s; no listening port
except during one sign-in on `127.0.0.1`; no webhook received, ever: GitHub events arrive by a poll;
the CSP is unchanged; `.tervin/` cannot name a connector, a variable or an issuer.

**Scale/Scope**: one new crate of about seven modules, edits to `macos.rs`, `commands.rs`, `lib.rs`,
`tervin-work`'s `store.rs` and `model.rs`, `rules-engine`'s policy loading for US4; Settings after
048 phase 6; `CLAUDE.md`, `docs/ARCHITECTURE.md`, `SECURITY.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | No cell reads `Connected`, `on` or a subject without a stored observation; "set, not tested" before a test; "no answer in 10 s" is not `Failed`; SCIM `Unsupported` with the port reason; "polled", never "fires from"; delivery from the built app stays unobserved until observed. |
| II Real-thing testing | Pass | Each protocol spoken to a hand-written server over a real socket; the listener's lifetime checked by connecting to it before, during and after. |
| III Consent | Pass with required review | A sheet naming host, path and every field before a send; a matrix cell's switch names the host and fields when turned on; command text behind its own switch, off by default. |
| IV Gate integrity | Pass with required review | Schema, IPC, outbound sites, the listener, Ledger rows and the RBAC rules: T002 before every `[REVIEW]` task. A person's press is `ungated`; an agent's send passes Rules. |
| VII One list | Pass | `tervin_connect::registry()` is the one list of connectors, walked by the capability test the way runtimes are; the seven trackers are one table. |
| VIII Smallest change | Pass | `login_env_var` (009), `remote_web_url`, `NotificationPrefs`, `authorisation`, `McpConfigFile`, the 036 notification path and the markdown view's URL route are reused. |

## Spec claims checked against the tree

Verified by symbol at `74b5750`: eleven crates and no `tervin-connect`; no connector code (the hits
are a sample workflow, test fixtures and prose); `OUTBOUND_CONSTRUCTS` including `reqwest` and
`TcpListener`; `the_production_csp_cannot_reach_off_this_machine` and the CSP in `tauri.conf.json`;
`SECURITY.md`'s "No listening network port in any build you can download"; `LOGIN_PATH_TIMEOUT`,
`Located` with `Unproven`, PATH-only reads in `binaries.rs`; `NotificationPrefs`,
`notification_settings` and `notification_settings_save`, `authorisation` and `systemNotice`; the
Settings `Empty` for the matrix and
`draws_the_notification_rows_it_has_beside_the_matrix_it_does_not`; `Bell.tsx` (340 wide,
"Nothing is waiting on you.") and `bellItems`; OSC 777 parsing in `signals.rs`; Integrations and Team
as `unbuilt(...)` in `useSettings.ts`; `McpConfigFile` reading names only and `mcp_servers` status;
`Identity.tsx` refusing Log out and Upgrade; `Actor` with `External`, `Trigger`, `Agent`, `Human`;
`Run.intent` never redacted; board `SCHEMA_VERSION` 5 and its absent-tables comment;
`declared_capability_sets` and `every_capability_a_runtime_declares_absent_says_why`; only
`TERVIN_LIVE_CLAUDE` and `TERVIN_LIVE_CODEX`; the Codex sentence refusing a price list; no
`prices.toml`.

### Already built

- **US2 in part.** Desktop is one channel with four switches; OSC 9, 99 and 777 notifications from a
  pane's program reach the window through `pane://notification`, the notice rail and the pane's bell
  mark (spec 036 US4, `App.tsx`), with `notify_program` as an opt-in banner.
- Nothing of US1, US3 or US4.

### Where the spec is wrong or stale

1. **`NotificationPrefs` has four fields**, `{long_command, approval, thread_end, program}`, not three
   (spec 036). The matrix migrates four booleans, and `program` needs a row (Q3).
2. **OSC 777 already has a reader in the window** (spec 036 US4). FR-009's fifth Bell source is
   served by the notice rail and the pane mark, and spec 048 removes the Bell; the plan retires
   FR-009 rather than build a second reader (Q4).
3. **`open_path` is not a URL route.** It opens a file path after a containment check. URLs open only
   through the markdown view's `openUrl` after its `http`, `https`, `mailto` filter, which is where
   `SECURITY.md`'s scheme rule lives. US4 opens the issuer's authorize URL through that route, with
   the destination shown.
4. **`OUTBOUND` has nine sites, not six.**
5. **Decision 1 is answered** (2026-11-14): the loopback listener only during a sign-in. US4 is in
   scope for OIDC; SAML is not addressed by the answer (Q5).
6. **No login-shell variable read exists.** Spec 009 T009 plans `login_env_var` and is unbuilt and
   under its own review; US1 waits on it.
7. **Settings' Account section is left out** (2026-11-15) and Settings has seven fixed sections under
   048, none named Integrations or Team (Q1).
8. Stale line numbers (`SECURITY.md:268` for the listening-port line, the CSP test
   `capability_surface.rs:607`, `declared_capability_sets` `:739`, the Codex price sentence
   `codex/runtime.rs:259`). Symbols are unchanged.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Integrations rows (GitHub, Slack, email, board sync, MCP connectors), each with Test connection | Settings, Advanced (048 T091) | 6 |
| Notification matrix and delivery log | Settings, Notifications (048 T089) | 6 |
| Team rows (Identity, Provisioning, Roles), Sign in and Sign out | Settings, Advanced (048 T091) | 6 |
| The issue and pull-request consent sheet | A Dialog, opened by 001 and 013 | 4, 5 |
| A delivery failure | Problem row (048 T027) | 2 |

## Open questions

Owner decisions, each with this plan's default:

- **Q1 (new, from 048)** Where Integrations and Team go on a Settings page of seven fixed sections.
  Default: rows in Advanced, so 048's section list does not change. T032.
- **Q2 (spec decision 3)** The GitHub token's source. Default: a variable name, `GITHUB_TOKEN`,
  through the login shell; `gh auth token` not used. T033.
- **Q3 (new, from 036)** May a pane program's notification text go to Slack or email? Default: no;
  the `program` row is desktop only and its other cells say "a program's text stays on this machine".
  T034.
- **Q4 (new)** Retire FR-009's Bell source, since spec 036 reads OSC notifications and spec 048
  removes the Bell? Default: retire it. T035.
- **Q5 (new)** SAML with a POST binding to loopback, or OIDC only? Default: OIDC only. T036.
- **Q6 (spec decision 2)** `prices.toml`, against the Codex adapter's refusal of a price list.
  Default: not built; costs show tokens where money is not reported. T037.
- **Q7 (spec decision 4)** "Include the command text" off by default per channel. Default: off. T038.

## Project Structure

### Documentation (this feature)

```text
specs/015-connect-identity/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-connect/                              # NEW: the twelfth crate
crates/tervin-connect/src/{lib,github,slack,smtp,oidc,poll}.rs
crates/tervin-connect/src/trackers/{mod,jira,linear,asana,monday,clickup,trello,gitlab}.rs
crates/tervin-connect/tests/{github,slack,smtp,trackers,oidc}.rs, tests/support/servers.rs
crates/tervin-work/src/{store,model}.rs             # integrations, notifications, identity
crates/tervin-app/src/{connect,macos,commands,lib}.rs
crates/tervin-app/tests/{notifications,nothing_leaves_this_machine,capability_surface}.rs
crates/rules-engine/src/policy.rs                   # US4: rules from a signed-in role, as data
ui/src/surfaces/settings/, ui/src/lib/{api,strings}.ts
CLAUDE.md, docs/ARCHITECTURE.md, SECURITY.md, Cargo.toml
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A twelfth crate | Every network connector in one place, depending on `tervin-core` and `git-service` only, so no crate below `tervin-app` gains a network client by accident | Connectors inside `tervin-app` mix the network with the IPC host and make the outbound sweep's rows harder to read |
| A listener during sign-in | The owner allowed it on 2026-11-14; OIDC's redirect needs a receiver | A device-code flow is not offered by every issuer, and a pasted code is a worse consent surface |
| Seven trackers | The design names all seven; each is a `test()` and a read | Naming fewer would draw a list the design says is complete as shorter than it is |
