# Implementation Plan: A Task on another host

**Branch**: `045-task-on-another-host` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/045-task-on-another-host/spec.md`, checked against the tree at `5049452` (`plans-018-022`).

## Summary

A Task may be launched on a host named by an alias from the person's own `~/.ssh/config`. The host's
own `tmux`, reached in control mode through `ssh <alias>`, is the supervisor: the agent's CLI runs in
a `remain-on-exit` pane in a worktree cut there at the pinned SHA, so an exit status is tmux's record
and never Tervin's inference. A new `crates/tervin-app/src/remote.rs` composes the launch preview
(every byte that crosses), launches, reconnects on one press, and fetches the branch back through the
person's own `ssh`. A card whose host is out of reach uses the wording of `pane://supervisor-lost` and
claims no process state. The board gains one schema step for the host fields.

The owner decided on 2026-11-14 and 2026-11-15 what happens with Tervin disconnected: the person
configures it per host, from "wait", "pause the run" and "standing deny-only policy", and the default
is "wait". This plan builds "wait" as the only option that is buildable without a second evaluator:
the host CLI's own permission prompt holds in the pane until the person re-attaches, and a launch
with a flag that turns those prompts off, or can (`--settings`, `--allowedTools`), is refused (FR-008).
Tervin does not read the CLI's own settings on the host, which can turn them off too, and the preview,
Settings and `SECURITY.md` say so. "Pause the run" is built with a tmux
hook on the session. "Standing deny-only policy" is drawn as an absence, unselectable, because it
needs its own plan and review (it is the evaluator on a machine Tervin does not control). A Tervin
gate on the host (a hook client reaching Tervin over a forwarded socket) is not built and is an owner
question.

Protected, each covered by one `review-gate.md` (T002): the new outbound spawn of `ssh` to a host and
`git fetch` from it (rows in `SECURITY.md` and `nothing_leaves_this_machine.rs`); the board schema
step; the IPC reshape of `task_launch`'s preview and three new commands (`remote_reconnect`,
`remote_fetch`, `remote_disconnect_setting_save`); the tmux hook Tervin sets on a host session; the
Ledger row for a run Tervin did not gate.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the launch modal, the Board
card and Settings.

**Primary Dependencies**: none new. `ssh`, `tmux` and `git` are the person's, resolved through
`tervin_core::binaries` locally and checked on the host with `command -v` over one `ssh` call.

**Storage**: board schema, one step (the next free `SCHEMA_VERSION`; 5 today at
`crates/tervin-work/src/store.rs:53`; spec 008 T034 also asks for 6, and 012, 030 and 047 each want
one, so this takes whatever is free when it lands): `tasks.host_alias`, `remote_repo`,
`remote_worktree`, `supervisor_session`, `host_key_fingerprint`, `last_seen_at`. The per-host
disconnect setting is a `kv` row in the workspace store (`crates/block-engine/src/store.rs:477`,
`kv_get` at `:2510`), so no workspace schema step.

**Testing**: `crates/session-manager/src/sshd_fixture.rs` on loopback, with the fixture host's `tmux`
being this machine's; a new `crates/tervin-app/tests/task_on_host.rs`; `blocks_over_ssh.rs` as the
pattern. A real host other than loopback only behind `TERVIN_TEST_SSH_HOST=<alias>`; Claude's resume
only behind `TERVIN_LIVE_CLAUDE=1`. Every test returns early, naming what was absent, without
`tmux`, `sshd` or `git`.

**Constraints**: no host contacted at startup or on a timer; one press is one host; a connection
gives up after 10 s (`ConnectTimeout=10`) and is refused where the server's key is not one this
machine knows (`StrictHostKeyChecking=yes`), and a run's host is the same one while any key recorded at
launch is still held here; a run is fetched once and not resumed after; its worktree there is removed
only at a commit the merge holds; no `-A`, no key forwarded, no push for the person; a card
out of reach contains none of "exited", "exit status", "finished" or "running"; "live" only after the
host's tmux listed the session in this connection; replayed bytes never reach a `BlockBuilder`.

**Scale/Scope**: one new module, a transport field on `session_manager::tmux_control::Attach`, edits
to `work.rs`, `tervin-work`'s model and store, the Board card, the launch modal, Settings, three
documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | "not gated by Tervin" on every remote card; reach is never a process state; an exit status is tmux's and says so; the capability stays `Partial` until observed off loopback. |
| II Real-thing testing | Pass | A real `sshd` on loopback, real `tmux`, real `git` worktrees; the connection is killed by killing the real `ssh` client. |
| III Consent | Pass | The preview lists every byte that crosses; nothing is sent before the press; SC-004 asserts it at the fixture. |
| IV Gate integrity | Pass with required review | New outbound spawns, a schema step, IPC, a tmux hook on the host and a Ledger mark: T002 before every `[REVIEW]` task. No hook answers `allow`; Tervin evaluates nothing on the host. |
| VII One list | Pass | `Reach` is one type in `tervin-core`, shared with spec 047's pod runs. |
| VIII Smallest change | Pass | `tmux_control` gains a transport rather than a second control-mode client; `sshd_fixture` and `blocks_over_ssh.rs` are reused. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: `SshHost` (`crates/session-manager/src/ssh.rs:39`) and `ssh_args`
(`:94`) passing the alias alone; `probe.rs`; `sshd_fixture.rs` and `crates/tervin-app/tests/blocks_over_ssh.rs`;
`MAX_REPLAY_BYTES` 256 KiB (`crates/terminal-core/src/daemon/server.rs:130`); `ControlMode::attach`
(`crates/session-manager/src/tmux_control.rs:373`); `AgentRuntime::resume`; `Isolation` with three arms
(`crates/tervin-core/src/work.rs:165`); `Task` fields in `crates/tervin-work/src/model.rs:118`;
`SUPERVISOR_LOST_EVENT` (`crates/tervin-app/src/commands.rs:777`); the Claude hook's deny-or-defer rule.

### Already built

- Reading `~/.ssh/config`, a pane over `ssh`, the loopback `sshd` fixture, and Blocks over SSH.
- tmux control mode against a local server, including the honest end of stream
  (`a_detach_ends_control_mode_without_claiming_any_process_exited`).
- `resume` per runtime: Claude `Supported` (`claude/mod.rs:291`), Codex `Supported`
  (`codex/runtime.rs:231`, with `thread/resume` over the app-server landed uncommitted per spec 027's
  notes), ACP `Partial` (`acp/mod.rs:219`).
- None of US1 to US5's own work: no host on a Task, no remote launch, no reach state, no reconnect, no
  remote fetch, no per-host disconnect setting.

### Where the spec is wrong or stale

1. **The daemon's `PROTOCOL_VERSION` is 5**, not 3 (`crates/terminal-core/src/daemon/protocol.rs:71`).
   The argument is unchanged: the daemon is not the host supervisor.
2. **`task_launch` is at `crates/tervin-app/src/work.rs:4087`**, not `:4050`; `AgentRuntime::resume` is
   at `crates/agent-runtime/src/runtime.rs:651`, not `:612`; Claude's `resume` declaration is at
   `claude/mod.rs:291`, not `:275`.
3. **`ControlMode::attach` cannot be pointed through `ssh` today, and this is now verified rather than
   unverified.** `Attach` is `{ session, socket, config, binary }` (`tmux_control.rs:338`); nothing in it
   names a host, and the child is a local `tmux -C`. T004 adds the transport.
4. **The outbound table has nine rows**, not six or seven (`SECURITY.md`, "Every place Tervin's own
   process reaches the network"). This spec adds the `ssh` spawn to a host for a launch and a reconnect,
   and the `git fetch` from it.
5. **Codex is missing from the resume list.** It declares `resume` `Supported`, so US5 offers it.
6. **The "Decisions for the owner" on gating are partly decided.** The owner chose a per-host setting
   with "wait" as default (2026-11-14 and 2026-11-15). The spec's option 1 ("the agent holds until Tervin
   reconnects") needs a hook client on the host; this plan reads "wait" as the host CLI's own prompt
   holding, which is the spec's option 3 with FR-008, and asks whether a Tervin gate on the host is
   wanted (Q1).
7. **Spec 008's `crates/agent-runtime/src/isolation.rs` now exists** (probe, plan, `wrap`, `observe`).
   A host is not an isolation tier: this plan keeps the host on its own fields and does not add an
   `Isolation` arm.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Host picker, remote path and the "every byte that crosses" list | `LaunchModal` (048 T067) | 4 |
| "on `<alias>`", "not gated by Tervin", reach line, Reconnect, Fetch, Resume | Board card (048 T060) | 4 |
| The fetched branch in Review | Review (048 T073) | 5 |
| Per-host disconnect setting, the deny-only absence | Settings, Advanced (048 T091) | 6 |

## Open questions

Each with this plan's default:

- **Q1** Is a Tervin gate on the host wanted (a hook client on the host reaching Tervin over an
  `ssh -R` forwarded Unix socket, deferring while Tervin is absent)? Default: not built; "wait" is the
  host CLI's own prompt holding in the pane. T030.
- **Q2** May a Run Tervin did not gate enter the Ledger, and with what mark? Default: yes, as a Run
  whose `intent` says `remote: <alias>, not gated by Tervin`, with no gated-action rows. T031.
- **Q3** tmux or a Tervin daemon on the host? Default: tmux (FR-002). T032.
- **Q4** May Tervin push the branch when the pinned commit is absent on the host? Default: no. T033.
- **Q5** What "pause the run" does to the process. Default: `SIGSTOP` to the pane's process group
  when the session's last client detaches, `SIGCONT` on re-attach, set by a tmux `client-detached`
  hook on that session alone. An agent stopped mid-request may lose that request; the setting's
  sentence says so. T034.

## Project Structure

### Documentation (this feature)

```text
specs/045-task-on-another-host/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/session-manager/src/tmux_control.rs   # Attach.via: Option<String> (an ssh alias)
crates/tervin-core/src/work.rs               # Reach, shared with spec 047
crates/tervin-work/src/{model,store}.rs      # host fields, one schema step
crates/tervin-app/src/remote.rs              # NEW: preview, launch, reconnect, fetch, disconnect setting
crates/tervin-app/src/{work,lib}.rs          # preview reshape, three commands registered
crates/tervin-app/tests/{task_on_host,nothing_leaves_this_machine,capability_surface}.rs
ui/src/components/LaunchModal.tsx, ui/src/surfaces/{board,settings}/, ui/src/lib/api.ts
docs/ARCHITECTURE.md, docs/AGENTS.md, SECURITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A transport field on `Attach` rather than a separate remote client | Control mode is one protocol whichever side of `ssh` the server is on | A second parser would be a second copy of `tmux_control`, which the one-list rule forbids |
| "Standing deny-only policy" drawn and unselectable | The owner listed it as a choice | Building it is a second evaluator and imported Ledger rows, a protected change with no design |
