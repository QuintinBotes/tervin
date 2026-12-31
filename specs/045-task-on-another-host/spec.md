# Feature Specification: A Task that runs on a host the person brings, and is still there after the laptop closes

**Feature Branch**: `045-task-on-another-host`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14, `docs/superpowers/plans/2026-11-14-road-to-standard.md` gap 6 ("Work that survives the laptop closing, on a host the owner brings") and gap 19, wave 8. Cursor, Claude Code, Codex, Warp, Amp and Devin run agents on machines they operate. Tervin operates none.

## Context

**What the tree has.**

- **Hosts.** `session-manager/src/ssh.rs` reads the person's `~/.ssh/config` into `SshHost` (`:39`); `ssh_args` (`:94`) passes the alias alone, so `ssh` resolves host, user, port and keys itself. A saved connection stores an id, a label, a kind and a directory, "no host, user, port or credential" (`docs/ARCHITECTURE.md:1193-1201`). `probe.rs` reaches one host on an explicit action, "never at startup and never across the file" (`SECURITY.md:146`).
- **A supervisor, on this machine.** `crates/terminal-core/src/daemon/` keeps pseudo-terminals alive past the window (`docs/ARCHITECTURE.md:449-550`). It is opt-in ("Tervin never starts a daemon on your behalf", `:455`), the same binary (`:508-514`), replays at most `MAX_REPLAY_BYTES` of 256 KiB (`server.rs:130`), and refuses version skew at `PROTOCOL_VERSION` 3 (`protocol.rs:62`). It does not hold agents: "A Thread the app started is not in it" (`:539-541`).
- **tmux, on any host.** `session-manager/src/tmux_control.rs` speaks `tmux -C` (`ControlMode::attach`, `:373`), and when the stream ends "the panes are told control mode ended and nothing more" (`docs/ARCHITECTURE.md:1189-1191`). Whether `Attach` can be pointed through `ssh` today is unverified.
- **A Task launch.** `task_launch` (`crates/tervin-app/src/work.rs:4050`) consumes a host-owned preview, checks out its pinned SHA below `paths::worktrees_dir()` (`tervin-core/src/paths.rs:62`) and starts the runtime as a child of the window. `Task` records `isolation`, `branch`, `worktree`, `port` and `thread_id` (`tervin-work/src/model.rs:155-171`). `Isolation` has three tiers and none names a host (`tervin-core/src/work.rs:166`).
- **Resume.** `AgentRuntime::resume` (`agent-runtime/src/runtime.rs:612`); the Claude adapter declares it `Supported` (`claude/mod.rs:275`), ACP starts `Partial` because it depends on the agent (`acp/mod.rs:219`).
- **The gate.** Tervin Rules evaluates in Tervin's process. Through a Claude Code hook it may only tighten: `allow` is never returned (`agent-runtime/src/claude/hooks.rs:19-24`).
- **Tests against a real host.** `session-manager/src/sshd_fixture.rs` stands up a throwaway `sshd` on loopback; `crates/tervin-app/tests/blocks_over_ssh.rs` drives it.

**The two rules this inherits.** "A lost connection to the daemon is not an exit" and "A pane may say its session is live only if a supervisor handed that pane back" (`CLAUDE.md`, Load-bearing invariants). Both apply with more force across a network.

**The open problem, stated before the stories.** Tervin Rules gates commands in this process. An agent on another host, running while Tervin is not connected, is outside it. Nothing in this spec solves that; "Decisions for the owner" lists three options and none is free. Every story below is written so that it is true under the most conservative of them.

## User Scenarios & Testing

### User Story 1 - Launch a Task on a host from the person's own ssh config (Priority: P1)

**Independent Test**: `crates/tervin-app/tests/` against `sshd_fixture`: `a_task_launched_on_a_host_runs_in_a_worktree_there_and_not_here`, `a_launch_is_refused_when_the_pinned_commit_is_not_on_the_host`, `the_launch_preview_lists_every_byte_that_will_cross_to_the_host`.

**Acceptance Scenarios**:

1. **Given** a host alias, a repository path on that host and a Task, **When** the person presses Launch, **Then** the preview names the host, the path, the command line and every text that will be sent (the Task's spec text and prompt), and nothing is sent before the press.
2. **Given** the press, **Then** a worktree is cut on the host at the pinned SHA, the agent's CLI starts in it under the host's supervisor, and the Task records the alias, the remote worktree path and the supervisor's session name.
3. **Given** the pinned SHA is absent from the host's repository, **Then** the launch is refused with "that commit is not on `<alias>`; push the branch or fetch it there", and Tervin does not push.
4. **Given** the host has no supervisor Tervin can use, **Then** the launch is refused naming what to install. No fallback to a bare `ssh` child that dies with the connection.
5. **Given** the card on the board, **Then** it says "on `<alias>`" and "not gated by Tervin" for as long as that is true.

### User Story 2 - The run continues when the window or the laptop goes (Priority: P1)

**Independent Test**: `a_run_on_a_host_is_still_running_after_the_connection_is_killed` (kills the `ssh` client, then asks the fixture host's supervisor directly); DOM: `a_card_whose_host_is_out_of_reach_never_says_exited_or_running`.

**Acceptance Scenarios**:

1. **Given** a run on a host, **When** the connection drops, **Then** the card reads "last seen running on `<alias>` at `<time>`; Tervin is not connected" and none of "exited", "finished", "running" or a status appears.
2. **Given** Tervin is quit and relaunched, **Then** the card says the same, and no host is contacted until the person presses Reconnect on that card.
3. **Given** the connection dropped, **Then** the process on the host is unaffected: the supervisor there owns it, not the `ssh` session.

### User Story 3 - Re-attach, and say only what the host's supervisor said (Priority: P1)

**Independent Test**: `a_reattached_run_is_called_live_only_when_the_hosts_supervisor_lists_it`, `a_run_that_ended_while_away_reports_the_status_the_supervisor_recorded`, `a_session_missing_from_the_host_is_reported_as_missing_and_not_as_an_exit`.

**Acceptance Scenarios**:

1. **Given** Reconnect and the supervisor lists the session with a live process, **Then** the pane attaches, replays what the supervisor kept, marks where the replay ends, and says "live on `<alias>`".
2. **Given** the supervisor lists the session with a dead process and its exit status, **Then** the card says "ended on `<alias>` with status N, as tmux recorded it" and the Task moves as a finished run does.
3. **Given** the supervisor does not list the session (the host rebooted), **Then** the card says "the session is no longer on `<alias>`; no exit was observed" and the worktree's branch is offered for fetching.
4. **Given** output scrolled past the supervisor's history while away, **Then** the pane names the gap rather than drawing a continuous log.
5. **Given** replayed bytes, **Then** none reaches a `BlockBuilder`.

### User Story 4 - The work comes back as a branch the verdict can read (Priority: P2)

**Independent Test**: `a_finished_remote_run_is_fetched_as_a_branch_and_reviewed_like_a_local_one`.

**Acceptance Scenarios**:

1. **Given** a finished run, **When** the person presses Fetch, **Then** the branch is fetched from the host's worktree through the person's own `ssh`, and review, diff and verdict proceed on the local copy.
2. **Given** an approve verdict, **Then** the remote worktree is removed only after the merge has landed here, and never forced; uncommitted work on the host stays there and is named.

### User Story 5 - A conversation resumed after a restart, where the host's CLI can (Priority: P3)

Related to the plan's gap 19 and spec 027 US4. Only where the CLI on the host has its own resume, and drawn as that CLI's claim.

**Independent Test**: `a_resume_is_offered_only_for_a_runtime_whose_capability_says_it_can`; a gated live test behind `TERVIN_LIVE_CLAUDE=1`.

**Acceptance Scenarios**:

1. **Given** a run whose session is gone and a runtime whose `resume` is `Supported`, **Then** "Resume on `<alias>`" starts the CLI's own resume in the same worktree, and the card says "resumed by `<cli>`, as it reports".
2. **Given** a runtime whose `resume` is `Partial` or `Unsupported`, **Then** no control is drawn as working; the card gives the capability's note.
3. **Given** a resume, **Then** Tervin does not claim the conversation is complete or unchanged; it did not hold it.

### Edge Cases

- The host's clock differs: "last seen" is this machine's time of the last byte received, and says so.
- Two Tervin windows, or two machines, reconnect to one session: the supervisor feeds both; the board row is one machine's. Not solved here; the second attach is read-only.
- The alias now resolves to a different host: the recorded host key fingerprint is compared; a mismatch is refused and named. `ssh` itself may also refuse.
- The remote worktree was deleted by hand: reconnect reports it missing; nothing is recreated.
- The agent on the host is waiting at its own permission prompt: the pane shows the prompt because it is terminal output. Tervin does not parse it into an approval sheet unless a hook on the host said so.
- Agent forwarding: Tervin adds no `-A` and forwards no key; what the person's config does is theirs.

## Requirements

### Functional Requirements

- **FR-001**: A Task may be launched on a host named by an alias from the person's `~/.ssh/config`. Tervin stores the alias and never a host name, user, port or credential.
- **FR-002**: The supervisor on the host is the host's own `tmux`, spoken to in control mode through `ssh`. The agent's pane is created with `remain-on-exit` so that an exit status is the supervisor's record and not Tervin's inference. A Tervin daemon on the host is not in scope: it needs a build for the host's platform, and Linux is not claimed.
- **FR-003**: The launch preview lists every text that crosses to the host and the exact remote command line. `SECURITY.md`'s outbound table and `nothing_leaves_this_machine.rs` gain a row for this spawn naming what it carries.
- **FR-004**: No host is contacted at startup or on a timer. Reconnect is one press for one card. The connection attempt gives up after 10 s, the reason being that a sleeping laptop's first network seconds are slow and a longer hold reads as a hang.
- **FR-005**: A card whose host is out of reach uses the wording of `pane://supervisor-lost`. A test asserts the recorded reason contains none of "exited", "exit status", "finished" or "running".
- **FR-006**: "Live" is said only after the host's supervisor listed the session during this connection. An exit status is shown only when the supervisor recorded one, and is attributed to it.
- **FR-007**: A run on a host is drawn "not gated by Tervin" unless the gating decision below is made and built. `enforceable` is false for every action Tervin did not evaluate. No audit row claims a decision Tervin did not make.
- **FR-008**: Tervin refuses to launch on a host with any flag that disables the host CLI's own permission prompts, until the gating decision says otherwise.
- **FR-009**: `Task` gains the host alias, the remote worktree path and the supervisor session name. This is a numbered step in `tervin-work`'s schema (currently 5) with a migration test from schema 5.
- **FR-010**: Resume is offered only where the runtime's `resume` capability is `Supported`, and its result is attributed to the host's CLI.
- **FR-011**: The capability row for remote launch is `Partial` with a note until a launch, a dropped connection and a re-attach have each been observed against a host that is not the loopback fixture.
- **FR-012**: Principle IV: this changes the IPC command surface (launch on a host, reconnect, fetch), and under two of the three gating options it changes the rules engine's policy, the audit, and what a hook answers. A plan and an adversarial review are required before any code. The board's schema step is included in that review.

### Key Entities

- **Remote run**: Task, host alias, remote repository path, remote worktree path, supervisor session name, host key fingerprint at launch, last byte seen at.
- **Reach**: connected, or out of reach since a time. Never a process state.
- **Supervisor report**: listed and alive, listed and dead with a status, or not listed.

## Success Criteria

- **SC-001**: With the `ssh` client killed mid-run, the fixture host's process is alive 30 s later and the card's text contains no process state.
- **SC-002**: After reconnect, the pane's bytes after the replay marker equal what the process wrote after the reconnect, with no duplicate.
- **SC-003**: No test produces "live", "running" or an exit status on a card without a supervisor report from the current connection.
- **SC-004**: The bytes sent to the host at launch equal the preview's list, asserted at the fixture.

## Assumptions

- The host has `git`, `tmux` and the agent's CLI on the `PATH` a non-interactive `ssh` command sees. `tervin_core::binaries` exists because that is often false locally; the remote check must distinguish "not found" from "could not check".
- `tmux`'s `remain-on-exit` and `#{pane_dead_status}` are available on the versions hosts run. Measured 2026-12-31: on 3.4 (Ubuntu 24.04) the pane is dead but the status is often empty; see spec 057, "Tried on a second machine".
- `ControlMode::attach` can run `tmux -C` through `ssh <alias>`. Unverified.
- Linux as a remote host is exercised only through what `tmux`, `git` and `ssh` do there. Tervin itself is not claimed on Linux.

## Decisions for the owner

- **What gates an agent on a host while Tervin is not connected.** This is unsolved. Three options:
  1. **The agent holds until Tervin reconnects.** A hook on the host defers every gated action to Tervin and blocks when Tervin is absent. Honest, and it means closing the laptop pauses the work at the first gated command, which is most of the point lost. It needs a hook client on the host.
  2. **A standing deny-only policy shipped to the host.** Rules that can only refuse are copied at launch and evaluated there. Work continues. The cost: a second evaluator on a machine Tervin does not control, a policy that is stale the moment the local one changes, and audit rows written on the host that this process did not observe and that the ledger's seal would have to mark as imported.
  3. **No unattended approvals.** Tervin gates nothing on the host and says so. The host CLI's own prompts are the only gate; a prompt waits in the pane until the person re-attaches. This is what FR-007 and FR-008 assume, and it is the only option buildable without touching the rules engine.
- **Whether a Run that Tervin did not gate may enter the ledger at all**, and with what mark.
- **tmux or a Tervin daemon on the host.** tmux is proposed; the daemon gives the 256 KiB replay contract and exact protocol versions at the price of a Linux build.
- **Whether Tervin may push a branch for the person** when the pinned commit is not on the host. Proposed: no.
