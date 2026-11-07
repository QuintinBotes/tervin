# Quickstart: validating protocol currency

Prerequisites: `pnpm install --frozen-lockfile`; `python3` on PATH (the fake ACP agent; tests return early without it).

## US1 (landed scenarios 1 and 2)

```sh
cargo test -p agent-runtime --test acp_session -- protocol_version disconnected newer_version
```

Expect the three tests in `contracts/acp-version-handling.md` rows 2 and 3 to pass. Scenario 3, once built:
`cargo test -p agent-runtime --test acp_session -- negotiated_version_is_recorded` and
`cargo test -p tervin-app -- protocol_seen`.

## US2

```sh
cargo test -p agent-runtime --test acp_session -- v2_
TERVIN_LIVE_ACP=1 cargo test -p agent-runtime --test acp_session -- live_gemini
```

Expect SC-001 and SC-002's claims; the live test returns early naming why when `gemini` is not found.

## US3 and US5 (UI)

```sh
pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/settings/settings.protocol.dom.test.tsx ui/src/surfaces/settings/settings.acpregistry.dom.test.tsx
cargo test -p agent-runtime -- acp::registry
cargo test -p tervin-app --test nothing_leaves_this_machine
```

## US4

```sh
cargo test -p tervin-app --test mcp_wire
```

## Done

```sh
pnpm exec vitest run --maxWorkers=4 && cargo test --workspace --no-fail-fast && pnpm lint && pnpm typecheck && cargo fmt --check && cargo clippy
```
