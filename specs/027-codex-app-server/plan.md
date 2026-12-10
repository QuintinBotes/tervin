# Implementation Plan: Codex app-server runtime adapter

**Branch**: `027-codex-app-server` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/027-codex-app-server/spec.md`

## Summary

Codex becomes a gated runtime. A Codex Thread spawns one `codex app-server` child over stdio, speaks
JSON-RPC 2.0 to it, starts every thread with `approvalPolicy: "on-request"`, `approvalsReviewer:
"user"` and Codex's own sandbox on, and answers `item/commandExecution/requestApproval` and
`item/fileChange/requestApproval` through the existing `PermissionArbiter` with `wait: None`.
Allow is `accept`, Deny is `decline`, Stop and an unanswered hold are `cancel`, and the
session-widening decisions are never sent. `codex exec --json` stays as the observed path for
`permission_mode: "exec"` and for a binary whose `initialize` does not answer.

Technical approach, from [research.md](research.md): a new module
`crates/agent-runtime/src/codex/app_server.rs` holds the transport and the session; it reuses the
ACP adapter's JSON-RPC envelope types (`acp::protocol::{Outgoing, Incoming, classify}`), the
existing `CodexNormalizer` item mapping (one new entry point for app-server notifications), the
Claude adapter's Partial-until-fired capability pattern, and the exec path's stderr and exit
reporting. Two small changes outside the adapter make the gate real: Codex is handed the arbiter in
`RuntimeRegistry::new`, and the app's arbiter learns that `shell` is a shell tool and
`apply_patch` is a file write (without that, every Codex request would classify as a generic tool
call; see Research R3).

## Technical Context

**Language/Version**: Rust 1.82 MSRV (workspace `Cargo.toml`), verified on 1.97.1; TypeScript for
the documentation consistency tests only.

**Primary Dependencies**: `tokio` (process, io, sync), `serde_json`, `async-trait`, `parking_lot`,
all already in `crates/agent-runtime/Cargo.toml`. No new dependency.

**Storage**: none. No SQLite schema changes; no `SCHEMA_VERSION` is taken. The Ledger and audit
rows are written by the existing arbiter (`crates/tervin-app/src/state.rs:2529-2737`).

**Testing**: `cargo test --workspace --no-fail-fast`; a hand-written Python JSON-RPC peer over a
real pipe (`crates/agent-runtime/tests/codex_app_server.rs`, shape of
`crates/agent-runtime/tests/acp_session.rs:37-70, 308-321`); the installed `codex` 0.163.0 for the
schema test; `TERVIN_LIVE_CODEX=1` for the live denial. `pnpm exec vitest run --maxWorkers=4` for
`docs.cratemap.test.ts` and `docs.evidence.test.ts`.

**Target Platform**: macOS (the only exercised platform).

**Project Type**: desktop app (Tauri host, Rust crates, React UI). This feature is Rust-only plus
documents.

**Performance Goals**: none new. `CATALOGUE_TIMEOUT` (1500 ms, `codex/runtime.rs:87`) bounds the
`initialize` wait and the post-interrupt kill grace, as the spec says.

**Constraints**: honesty rule (capability text exactly as US3 states); never send
`acceptForSession`, `acceptWithExecpolicyAmendment`, `applyNetworkPolicyAmendment`, `never`,
`auto_review`, or any bypass flag; fail closed with no arbiter; `kill_on_drop` on the child;
stderr is diagnostics, never protocol; no `experimental` field is sent.

**Scale/Scope**: one new module (est. 900 to 1300 lines with unit tests), one new integration
test file, edits to 6 existing Rust files and 3 documents.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | `native_permission_bridge` is `Partial` until a request is answered and its `serverRequest/resolved` observed, then `Supported` for that session only; the exec path keeps today's `Unsupported` set; sandbox-allowed actions are named observed; `Unknown` stays on `subagents` and `remote_execution`; unmapped traffic is `runtime.unclassified` with raw. |
| II Real-thing testing | Pass | Real pipe to a real Python peer, real temporary Git repository, real `codex app-server generate-json-schema`, live test behind `TERVIN_LIVE_CODEX`. Tests needing `python3`, `git` or `codex` return early with the reason. |
| III Consent | Pass | Only the user's prompt and the policy fields are sent. The adapter reads no `config.toml` or `hooks.json`. |
| IV Gate integrity | Pass with required review | This feature adds a gate route into the approvals path and changes `SHELL_TOOLS` and the `ActionKind` mapping in `tervin-app/src/state.rs`. Task T005 writes the plan and requests an adversarial Codex review before T006 and before any code in `app_server.rs` that answers a request. A denial is `decline`, which Codex documents as "the agent will continue the turn" without running the command; the fake-peer test asserts the side-effect file is absent. Binding to the displayed text: see open question Q4. |
| V Out-of-process | Pass | Codex stays a child process over a protocol. |
| VI Host neutrality | Pass | All Codex knowledge stays in `agent-runtime/src/codex/`; `tervin-app` gains two tool-name strings, the same kind of entry `execute` already is. |
| VII One list | Pass | Capability declarations stay in `codex_capabilities()` plus one app-server set; `FAMILIES` keeps one `codex` row (`capability_surface.rs:657-667`). ARCHITECTURE.md names `app_server.rs` in the same commit. |
| VIII Smallest change | Pass | Reuses `acp::protocol` framing, `CodexNormalizer::item`, `reason_from_stderr`, `apply_env`, `path::spawn_name_for`, `PermissionArbiter`. No new crate, dependency, IPC command or schema. |

Post-design re-check (after Phase 1): unchanged. The data model adds no persisted entity and the
contracts add no IPC command.

## Spec claims checked against the tree

Verified (file:line as first read on `v3-p4-models`; see "The tree moved" below for the in-flight shift of two lines in `codex/runtime.rs` tests and 27 in `runtime.rs`): `codex/runtime.rs` turn_args
478-516, stdin 566, capabilities 208-261, modes 359-363, set_permission_mode 758-764,
permissions 789-802, discovery note 319-322, stderr 614-645, exit report 679-698, catalogue
172-195, efforts 132-147, `the_permission_capability_says_tervin_cannot_gate_codex` 1213-1229,
`TERVIN_LIVE_CODEX` 1345-1355; `registry.rs` 136-139 and 141-144; `runtime.rs` LaunchConfig
149-193, HookRun 312, arbiter types 417-476; `normalize.rs` alias note 24-33, aliases 553-580, no
money 188, `Declined` credited `ProviderNative` 354-363; `claude/mod.rs` 237-242 and 902-916;
`events.rs` 192-199 and 475-502; `thread.rs` `WaitingForPermission`; `work.rs` `Isolation`
166-174; `model.rs` `RoleGlyph` 333-341; `binaries.rs` `Located` 87-98; `capability_surface.rs`
657-667 and 689; `docs.cratemap.test.ts` 224-255; `strings.ts` 845-846 and 922-923;
`agents.tsx` 271-277; `docs/AGENTS.md` 19, 33-36, 49-52, 59-61, 414-417, 434, 463-480.

Found false or drifted (none changes the design; each is handled below):

1. `AgentMode::is_bypass (runtime.rs:365-378)`: the function is `SessionMode::is_bypass`
   (now `runtime.rs:392`), with `SessionMode::names_a_bypass` at `:403`. `AgentMode` is an ACP
   struct (`acp/mod.rs`). This plan uses `SessionMode::names_a_bypass`.
2. `acp/mod.rs:976-1003` (the ACP `decide` call): in the working tree it is `acp/mod.rs:1062-1088`
   (the file has uncommitted changes); the handler is `handle_permission` at `:1578`.
3. (withdrawn) `CATALOGUE_TIMEOUT` is at `codex/runtime.rs:87` in the current tree.
4. US2.1 sends `tool_name: "shell"`; `tervin-app/src/state.rs:2294` lists only `Bash` and
   `execute` as shell tools, and `:2552-2557` maps neither `shell` nor `apply_patch`. Without a
   change both would classify as `ActionKind::ToolCall` and render as `shell {json}`, the fail-open
   the comment at `:2286-2293` describes. Spec 022 US2 also plans this change. This plan includes
   it (T006) so US2 is shippable alone; whichever of 022 and 027 lands second drops its copy.
5. US2.3 "the sheet shows the diff": `ui/src/components/ApprovalSheet.tsx` renders the action
   string and has no diff view today, and the Design authority section says "No new pixels".
   Recorded as open question Q3.
6. US2.4's `question.asked` / `question.answered` do not exist in `tervin-core/src/events.rs`;
   spec 003 FR-010 adds them. US2.4's question tasks depend on spec 003 (see tasks.md).
7. US2.7's sentence "unanswered; the turn ended with Tervin" is not in the tree. The existing
   unanswered route writes audit `unanswered` and Ledger `Gate::EnforcedUnanswered`
   (`state.rs:2696-2733`), drawn "Held, and nobody answered" (`ui/src/lib/api.ts:1692`).
   Recorded as open question Q5.

### The tree moved while this plan was written

`crates/agent-runtime/src/{runtime.rs, codex/runtime.rs, acp/mod.rs, lib.rs, local/mod.rs}` and
`tests/acp_session.rs` gained uncommitted changes during planning (2026-11-04 to 05). The visible
one that touches this feature: `SessionMetadata.protocol: Option<ProtocolSeen>` with
`ProtocolFamily::Acp` only, and a comment in the exec session saying "spec 027 records the
app-server's". If that lands first, T010 sets `protocol` on the app-server session (adding a Codex
app-server family variant there) and T022 sets `first_answer_at` on the first answered request.
Line numbers in this plan and in tasks.md were re-read after the change; a builder re-reads them
by symbol before editing.

## Open questions

Carried from the spec's "Decisions for the owner" (the spec has no inline `[NEEDS CLARIFICATION]`
markers) and from the checks above. Each has the default this plan builds.

- **Q1** Offer `approvalPolicy: "untrusted"` as a strict launch mode? Spec default: not offered.
- **Q2** Design gaps for Claude Design: a Codex sentence in `DEADLINE` (D:492), and the
  permissions and user-input questions in the inspector sheet (D:370-392). Default: no new
  pixels; the deadline kind already reads "waits for your answer" because a Codex request carries
  no `holds_until` (`ui/src/lib/deadline.ts:41-44`).
- **Q3** The diff on the approval sheet for `apply_patch` (US2.3). Default: the diff travels in
  the arbiter's `input` and on the Thread's `file.changed` events; the sheet shows the action line
  only until the design draws a diff slot (a design gap beside Q2).
- **Q4** FR-004 "every request binds to the digest of the text displayed": `ApprovalRequest`
  (`rules-engine/src/policy.rs:346-397`) carries no digest for any runtime. Default: binding by
  construction, the answer is written to the JSON-RPC id of the very request whose params were
  rendered, and the adapter keeps no mutable copy; a stored digest is a rules-engine change for
  every runtime and is not in this spec.
- **Q5** Ledger wording for a request left open when Tervin quits (US2.7). Default: the existing
  `enforced_unanswered` row and its label "Held, and nobody answered"; the adapter answers
  `cancel` to an `Unanswered` decision and emits no `permission.denied`.
- **Q6** `concurrent_turns`: research section 5.5 says `Unsupported`; the spec says `Partial`
  (steer). Default: the spec.

## Project Structure

### Documentation (this feature)

```text
specs/027-codex-app-server/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── app-server-wire.md        # what Tervin sends and answers on the JSON-RPC pipe
│   └── capabilities-and-events.md # capability text, PermissionState, events emitted
└── tasks.md             # /speckit-tasks output
```

### Source Code (repository root)

```text
crates/agent-runtime/
├── src/codex/
│   ├── mod.rs              # edit: module doc says which path gates; `pub mod app_server`
│   ├── app_server.rs       # NEW: JSON-RPC transport, session, gate, capability set, unit tests
│   ├── runtime.rs          # edit: launch/resume choose app-server or exec; modes; discovery note
│   └── normalize.rs        # edit: `app_server_notification` entry point reusing `item()`
├── src/registry.rs         # edit: Codex takes the arbiter
└── tests/codex_app_server.rs  # NEW: fake peer over a real pipe, schema test, live test

crates/tervin-app/
├── src/state.rs            # edit: `shell` in SHELL_TOOLS (argv joined), `apply_patch` → FileWrite
├── src/work.rs             # edit (US5): Reviewer glyph → permission_mode "read-only" for codex
└── tests/capability_surface.rs  # unchanged; must stay green

docs/ARCHITECTURE.md        # edit: "Agent adapters" names app_server.rs; stale "deferred Codex adapter" sentence
docs/AGENTS.md              # edit per FR-011
docs/superpowers/TODO.md    # edit per FR-011
```

**Structure Decision**: everything Codex-specific lives in `crates/agent-runtime/src/codex/`,
beside the exec runtime, so `CodexRuntime` stays the one registered `codex` adapter and chooses
the transport per launch. No new crate.

## Complexity Tracking

No violations to justify.
