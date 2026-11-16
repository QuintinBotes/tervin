# Implementation Plan: The control socket gains acting verbs one at a time

**Branch**: `040-gated-control-surface` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/040-gated-control-surface/spec.md`, checked against the tree at `5049452`
(`plans-018-022`, which contains `wave-3-gate-reach` and daemon protocol 5). The MCP server was also
read on `origin/wave-3-protocol-currency` (`58b7b3e`), where spec 033 moved it to MCP 2026-07-28; that
branch is not merged into this base.

## Summary

Three pieces, in this order. First, the access mode the owner decided on 2026-11-14: one rule for
every verb, the nine existing ones included, answering by default only a process descended from a
child Tervin started in a pane, widened to "any process running as you" in Settings (US1). The
process id comes from the socket's peer credential, descent is a walk of parent ids to a recorded pane
child, and the audit row says which of three origins was established. Second, `split-pane`, the first
new verb, because it runs nothing: classified by Rules, audited before it is decided, handed to the
window as an emitted event in the shape of `ctl://open-tab` (US2). Third, each further verb behind its
own argument, recorded in `docs/EXTENSIBILITY.md`: `set-status` and `launch-task` are planned here;
`read-screen` and the acting MCP tools wait on owner answers; `list-approvals` and `answer` are spec
030's (US3, US4).

The tree does not record a pane child's process id anywhere, in-process or through the daemon. So
the mode needs `PtySession` to expose it and the daemon protocol to carry it, which steps
`PROTOCOL_VERSION` from 5 to 6.

Protected, each covered by one `review-gate.md` (T003): the access check in front of every verb and
the audit row's origin (audit content); `CtlStatus` and `ctl_set` reshaped to carry the mode (IPC
command surface); `split-pane` classified as `ActionKind::ToolCall` (rules engine policy) and its new
emitted event; `set-status` and `launch-task` (audit, Run actor, policy); acting MCP tools (owner
answer first).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the split listener, the pane
status line and Settings.

**Primary Dependencies**: none new. `libc` is already a dependency of `terminal-core` and
`tervin-app`; `proc_pidinfo` and `getsockopt` come through it.

**Storage**: the mode is a `kv` row (`ctl.mode`, `spawned` or `same-user`) beside `CTL_KEY`; no schema
change. The origin is written into the existing audit `actor` and `authority` text, not a new column
(`crates/block-engine/src/store.rs:413`).

**Testing**: `crates/tervin-app/tests/external_control.rs` over a real socket, with a real child
started in a real `PtySession` and a real process started outside one; `crates/terminal-core/tests/daemon_server.rs`
for the protocol step; a DOM test for the split listener; `man_and_completions.rs` for each verb.

**Constraints**: `TERVIN_PANE` is never evidence; the `tool` name stays a self-report; "could not
establish" is refused and said as such, never as "not allowed"; a denied verb leaves the window, the
panes and the board unchanged; no verb serves scrollback, file contents or environment; one verb per
pull request.

**Scale/Scope**: `ctl.rs`, `cli.rs`, a new `crates/tervin-app/src/peer.rs`, `terminal-core`'s
`pty.rs` and daemon protocol, `commands.rs`, `App.tsx` and the pane tree, Settings, three documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | The mode is described as a narrowing, not a boundary; origin has three named values; a split's reply claims hand-over only. |
| II Real-thing testing | Pass | A real socket, a real pty child, a real outside process, a real daemon for the protocol step. |
| III Consent | Pass | No verb sends what the person did not attach; `read-screen` is not built without the owner's answer. |
| IV Gate integrity | Pass with required review | Access check, audit origin, IPC reshape, policy for each verb: T003 before every `[REVIEW]` task. |
| VII One list | Pass | Verbs stay spelled once in `cli.rs`; the acting list in `disclosure` is read from that table. |
| VIII Smallest change | Pass | Origin rides existing audit columns; the mode is a `kv` row; `split-pane` reuses `open-tab`'s containment rule and emitter shape. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: verb constants `VERB_LIST_PANES` to `VERB_DISCLOSURE`
(`crates/tervin-app/src/cli.rs:43-60`); `enum Request` with nine arms (`ctl.rs:290`); `handle`
(`ctl.rs:601`), `serve_connection` (`:531`); `CtlDeps` (`:224`) with `origins` from `crate::origin`;
`OPEN_TAB_EVENT = "ctl://open-tab"` (`:118`); `MAX_LINE_BYTES` (`:127`); `APPROVAL_REFUSAL` (`:158`);
`is_enabled` (`:478`); `CtlStatus { enabled, listening, socket }` (`:442`); `ctl_status` and `ctl_set`
(`commands.rs:7495`, `:7507`); `ActionContext::external` (`crates/rules-engine/src/policy.rs:313`);
`ActionKind`'s five arms (`policy.rs:417`); `Wider` and `NOT_BUILT` (`disclosure.rs:67`, `:101`);
`TERVIN_PANE` set at `crates/terminal-core/src/pty.rs:720`; `PROTOCOL_VERSION = 5`
(`crates/terminal-core/src/daemon/protocol.rs:71`); `tervin mcp` with two tools
(`mcp_server.rs:99`, `:125`), `PROTOCOL_VERSION = "2025-06-18"` on this base.

### Already built

- The socket, its switch, the 0600/0700 modes, the nine verbs, `send-text --submit` through Rules as an
  external actor, the refusal of a held command, the control-character and non-echo refusals,
  `open-tab`'s containment rule and emitted event, the two audit rows per acting verb, `disclosure`.
- None of US1 to US4. Nothing reads a peer credential (`grep -rn "LOCAL_PEERPID\|peer_cred" crates` is
  empty), nothing records a pane child's process id, no access mode exists, no new verb exists, no
  acting MCP tool exists.

### Where the spec is wrong or stale

1. **`read-block` does carry output.** The spec left this unverified. `read_block` (`ctl.rs:779`)
   serialises `Block` whole, and `Block.output` is `BlockOutput { inline, spill_path, total_bytes,
   truncated }` (`crates/block-engine/src/model.rs:75`), where `inline` is "head of the output, raw
   bytes with ANSI intact", base64 on the wire. So the socket already serves the head of command
   output, while `ctl.rs`'s own header says what is served is "never the contents: no scrollback" and
   `Wider::CommandOutput` is `NOT_BUILT`. This is an existing inconsistency, not a spec 040 change;
   Q5 asks the owner, and T032 is its task.
2. **Decision 1 is answered**: the owner decided on 2026-11-14 that the default applies to all nine
   existing verbs. No "one release where the refusal names the setting" was asked for; the refusal
   names the setting permanently (FR-012).
3. **Nothing records a pane child's process id.** `PtySession` holds a `portable_pty::Child`
   (`pty.rs:769`), which can report one, but no accessor exposes it and the daemon's protocol carries
   none. Under `tervin daemon` the pane's child is the daemon's child, so descent from the app proves
   nothing there; the pid must cross the socket, which steps the protocol to 6. The spec's edge case
   asked the plan to state this; this is the statement.
4. **The MCP server has moved on another branch.** On `wave-3-protocol-currency` it serves 2026-07-28
   and 2025-06-18, with `TOOLS_TTL_MS` and an `ENABLED_KEY`; spec 033 T050 to T052 add elicitation to
   it. US4 builds on whichever is merged when it starts; this plan names no line numbers there.
5. **Sidecars collide with the default.** Spec 041's sidecars are the app's children, not a pane's,
   so under `spawned` they would be refused. Q6 asks how 041's nonce counts as an origin.
6. **The AppleScript verbs are outside the spec's scope (FR-011) but inside the owner's rule** ("one
   rule for every verb"). Q4 asks whether the mode governs `new tab` and `run workflow` too.
7. **Under spec 048**, the Bridge toggle moves to Settings, Advanced (048 T091 lists `ctl` there), and
   the status bar is removed (048 T053), so `set-status` draws in the pane header.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Access mode select and its sentence | Settings, Advanced (048 T091) | 6 |
| Split from outside | the pane tree, `App.tsx` listener (unchanged by 048) | none |
| `set-status` text with the actor's name | `PaneHead` (048 T041) | 3 |

## Open questions

Owner decisions taken: the access rule (2026-11-14). Still open, each with this plan's default:

- **Q1 (spec decision 2)** `read-screen`: declined, or allowed through a per-request attach by the
  person at the window? Default: declined and recorded as declined in `docs/EXTENSIBILITY.md`. T028.
- **Q2 (spec decision 3)** May an agent in a Tervin pane ask `launch-task`? Default: only under a rule
  the person wrote; default policy holds every `launch-task` for approval, which the socket refuses.
  T029.
- **Q3 (spec decision 4)** Are acting MCP tools wanted before spec 041 needs them? Default: no; US4
  waits. T030.
- **Q4 (new)** Does the access mode govern the two AppleScript verbs? Default: yes, reading the
  sender's process id from the Apple event and walking it the same way; "could not establish" where
  the event carries none. T031.
- **Q5 (new)** `read-block` serves the head of command output today. Keep it, on the argument that
  the same bytes are in the database the caller can open, or withhold `output.inline` and name it in
  `disclosure`? Default: withhold it and say so, because the module and `SECURITY.md` both say the
  socket serves no command output. T032.
- **Q6 (new)** How does a spec 041 sidecar, which is the app's child and not a pane's, pass the
  `spawned` mode? Default: a live sidecar nonce is a fourth origin, "started by Tervin as sidecar
  <name>", admitted under `spawned`. T033.

## Project Structure

### Documentation (this feature)

```text
specs/040-gated-control-surface/
├── spec.md
├── plan.md          # this file
├── research.md      # written by T001
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/peer.rs                 # NEW: peer pid, parent walk, Origin
crates/tervin-app/src/ctl.rs                  # access check, origin in audit, new verbs
crates/tervin-app/src/cli.rs                  # verb constants, usage, CTL table rows
crates/tervin-app/src/{commands,lib,disclosure,mcp_server}.rs
crates/terminal-core/src/pty.rs               # PtySession::child_pid
crates/terminal-core/src/daemon/protocol.rs   # pid in the spawn reply; PROTOCOL_VERSION 6
crates/tervin-app/tests/{external_control,man_and_completions}.rs
crates/terminal-core/tests/{daemon_server,daemon_protocol}.rs
ui/src/App.tsx, ui/src/lib/api.ts, ui/src/surfaces/settings/, the pane header
docs/EXTENSIBILITY.md, docs/AGENTS.md, SECURITY.md, docs/ARCHITECTURE.md, the man page
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A daemon protocol step for one integer | Descent cannot be checked for a daemon-held pane without the child's pid | Refusing every caller in a daemon-held pane under the default would make the default unusable for anyone running `tervin daemon` |
