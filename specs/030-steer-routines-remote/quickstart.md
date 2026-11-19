# Quickstart: validating Steer, routines and remote answering

Run from the repository root. Contracts: `contracts/steer.md`, `contracts/ctl-approvals.md`,
`contracts/routines-ipc.md`. Entities: `data-model.md`.

## Prerequisites

- `pnpm install --frozen-lockfile`; Rust 1.82 or later; `/usr/bin/python3` (the ACP fixture peer
  is a python script, and tests return early without it).
- External control off by default; the socket tests turn it on in a scratch home.

## US1: steer only where the host takes it

```sh
cargo test -p tervin-core -- the_capability_panel_lists_every_field_the_type_declares
cargo test -p tervin-app --test capability_surface -- every_capability_a_runtime_declares_absent_says_why
cargo test -p tervin-app --test steer_dispatch
pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/terminal/composer.turnactive.dom.test.tsx ui/src/lib/docs.changelog.test.ts
```

Expected: the panel lists "Steer a running turn"; every adapter in the tree declares it
`Unsupported` with a reason; `thread_send` to an ACP session mid-turn returns the ACP refusal and
does not call `steer`; the three composer sentences are distinct and none says "steer" on an
`unsupported` Thread.

Live, opt-in: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- a_mid_turn_prompt_to_claude_is_read_after_the_turn_ends`.

Muse and Codex app-server steer (`muse_session.rs`, `codex_app_server.rs`) run only once specs 003
and 027 have landed their fixtures.

## US3: answer over the socket

```sh
cargo test -p tervin-app --test external_control -- a_denial_over_the_socket an_allow list_approvals an_answer_to_a_request_already_answered
cargo test -p tervin-app --test approval_decision_path
cargo test -p tervin-app --test menu_bar_extra
cargo test -p tervin-app --test man_and_completions
pnpm exec vitest run --maxWorkers=4 ui/src/components/approvals.dom.test.tsx
```

Expected: a socket `deny` reaches the ACP peer and the audit `decided` row's actor is
`external tool “telegram-bridge”`, and the peer's refusal and the row's reason name the tool; every
`allow_once` is refused with a sentence and the request stays pending; `list-approvals` serves
only the fields in the contract, `thread_id` included; the sheet's "Answerable
from" reads "this window" while external control is off.

Manual (optional): turn on external control in Settings > Bridge, start an ACP Thread that asks
for a permission, then:

```sh
tervin ctl list-approvals
tervin ctl answer <request-id> deny
```

The CLI client names itself `tervin ctl` (`CLI_TOOL`, `crates/tervin-app/src/ctl.rs:1133`), so the
audit row reads `external tool “tervin ctl”`. A bridge speaking the socket directly sends its own
`tool` field, as `send-text` and `open-tab` callers do today (`ctl.rs:298-307`).

## US3: the relay's absence (built)

```sh
cargo test -p tervin-core -- relay
cargo test -p agent-runtime --lib -- channels
cargo test -p tervin-app --test capability_surface
pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/settings/settings.bridge.dom.test.tsx ui/src/lib/docs.changelog.test.ts
```

Expected: every set declares "Channel relay" and none as usable; Claude's reason says whether its
`--help` was read and whether it lists `--channels`; Settings › Bridge draws each adapter's reason.

## US2 and US4 (US2 after brief B round 2 and 016 E4; US4 after 011)

```sh
cargo test -p tervin-app --test routines
cargo test -p tervin-app --test insights_series
pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/settings/settings.routines.dom.test.tsx ui/src/surfaces/insights/insights.dom.test.tsx
```

## Before calling any slice done

```sh
pnpm exec vitest run --maxWorkers=4
cargo test --workspace --no-fail-fast
pnpm lint
pnpm typecheck
cargo fmt --check && cargo clippy --workspace
cargo test -p tervin-app --test nothing_leaves_this_machine   # unchanged, SC-004
```
