# Quickstart: validating the Codex app-server adapter

Run from the repository root. Contracts: [app-server-wire](contracts/app-server-wire.md),
[capabilities-and-events](contracts/capabilities-and-events.md). Entities:
[data-model.md](data-model.md).

## Prerequisites

- Rust toolchain per `Cargo.toml` (MSRV 1.82), `pnpm install --frozen-lockfile`.
- `python3` and `git` on PATH for the fake-peer tests (they return early without them).
- `codex` on PATH for the schema test (returns early without it); last walked on 0.169.0.
- For the live test only: a signed-in Codex account; it costs tokens.

## 1. The gate over a real pipe (US1, US2)

```sh
cargo test -p agent-runtime --test codex_app_server -- --nocapture
```

Expected: every test passes, including
`a_declined_command_does_not_run_and_codex_is_told` (the peer receives `{decision: "decline"}`,
`side-effect` is absent from the temporary repository, `permission.requested {interceptable:
true}` precedes `permission.denied {authority: Tervin}`) and
`an_allowed_command_is_accepted_once_and_never_for_the_session` (the peer receives `accept`, never
`acceptForSession`).

## 2. The contract still exists in the installed binary

```sh
cargo test -p agent-runtime --test codex_app_server -- the_codex_app_server_contract_tervin_depends_on_still_exists --nocapture
```

Expected: pass on the installed codex (0.163.0, then 0.169.0); prints a skip reason when `codex`
is absent. Side effect outside its temporary `--out`: Codex creates the empty directory
`$CODEX_HOME/tmp/arg0-macos`, as any `codex` invocation does (research R12).

## 3. Capability text (US3)

```sh
cargo test -p agent-runtime codex::
cargo test -p tervin-app --test capability_surface
```

Expected: the bridge is `Unsupported` with no arbiter installed and `Partial` with one, its note
naming the commands-only gate (contracts/capabilities-and-events.md, "As built");
`every_capability_a_runtime_declares_absent_says_why` passes.

## 4. The arbiter reads Codex's names (R3)

```sh
cargo test -p tervin-app state::
```

Expected: a `shell` request is judged as the whole command string it carries
(`a_codex_shell_request_is_judged_as_the_whole_command_it_runs`). Codex's schema sends `command`
as one string, so there is no argv form to join. `apply_patch` is deliberately not mapped: file
changes are declined by the adapter (review-gate.md; T003, T015).

## 5. Live denial (optional, costs tokens)

```sh
TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime --test codex_app_server -- a_real_codex_request_is_declined_and_the_file_is_absent --nocapture
TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime -- a_real_codex_thread_survives_its_second_prompt --nocapture
TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime --test codex_app_server -- a_real_thread_resumes_where_it_ran_and_forks_anywhere_else --nocapture
```

Expected: a request arrived, was declined, the file is absent; the second prompt reaches the same
child process, which is still running between the turns; the thread resumes in its own directory
and forks into another under a new id.

## 6. Whole-repository gates (SC-005)

```sh
cargo fmt && cargo clippy --workspace
cargo test --workspace --no-fail-fast
pnpm exec vitest run --maxWorkers=4
pnpm lint
pnpm typecheck
```

Expected: all green; `docs.cratemap.test.ts` finds `app_server.rs` named in
`docs/ARCHITECTURE.md`.

## 7. In the app (manual, after the automated checks)

`pnpm app`, launch Codex from the composer in a scratch Git repository with Read only selected,
ask it to create a file. Expected: the approval sheet appears with "waits for your answer"; Deny
leaves no file and the timeline credits Tervin Rules; the capability strip's Gate reads
"supported" after that first answer. Record what was observed; a manual run is not a substitute
for steps 1 to 6.
