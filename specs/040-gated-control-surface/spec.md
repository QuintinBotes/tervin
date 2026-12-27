# Feature Specification: The control socket gains acting verbs one at a time, each evaluated by Tervin Rules, audited and deniable

**Feature Branch**: `040-gated-control-surface`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14: every unbuilt feature captured as a spec. `docs/superpowers/plans/2026-11-14-road-to-standard.md`, gap 11 and its ways-in row: "More `ctl` verbs and MCP tools, each classified, audited and deniable. cmux's socket, with a gate cmux lacks."

## Context

**What the tree has.**

- `tervin ctl` speaks one JSON object per line over `ctl.sock` (`crates/tervin-app/src/ctl.rs:1-14`, `:104`). Nine verbs, spelled once in `crates/tervin-app/src/cli.rs:43-60`: `list-panes`, `send-text`, `read-block`, `open-tab`, and five that only answer, `list-threads`, `read-thread`, `read-plan`, `list-runs`, `disclosure`.
- `send-text` fills a prompt and never runs. `--submit` (`cli.rs:65`) is evaluated by the real `RulesEngine` as `ActionKind::Command` (`ctl.rs:918`) under `ActionContext::external(tool, cwd)` (`ctl.rs:852`), whose actor reads `external tool “<name>”` or "an unnamed external tool" (`crates/rules-engine/src/policy.rs:313-326`). A command that needs approval is refused: "the control socket has no way to ask for one" (`ctl.rs:159`). Control characters are refused whole and a pane that is not echoing is refused (`ctl.rs:58-78`).
- The switch is `ctl.enabled`; off means no socket is bound (`ctl.rs:34-48`, `is_enabled` at `:478`). The AppleScript handlers read the same switch.
- **Identity today.** The socket is mode 0600 in a 0700 directory (`ctl.rs:1096`, `:1105`), so "a connection proves the caller runs as this user. It proves nothing else: the `tool` a request names is a self-report" (`ctl.rs:50-56`). `ctl.rs` reads no peer credential. Every pane Tervin spawns has `TERVIN_PANE` in its environment (`crates/terminal-core/src/pty.rs:656`).
- `tervin mcp` serves two read-only tools over stdio, `tervin_recent_runs` and `tervin_verify_ledger` (`crates/tervin-app/src/mcp_server.rs:99`, `:125`), behind its own switch, with each answer attributed in the ledger as `Actor::External` (`:19-22`, `:52-57`).
- `crates/tervin-app/src/disclosure.rs` is the one place deciding what leaves. `Wider` has six entries (`:67`); `CommandOutput`, `FileContents` and `Environment` are `NOT_BUILT` (`:101-105`) because CLAUDE.md forbids sending them, and the file says a switch for one "would be a control claiming a capability the product has deliberately refused".
- `read-block` serialises the stored Block whole (`ctl.rs:779-785`). Whether that row carries output text was not checked for this spec and is unverified; US3 depends on the answer.

**What the tree decided.** `docs/EXTENSIBILITY.md`: more verbs on the socket, "each added one at a time, because each is a permanent promise, and each gated, audited and attributable", and "A gated action over MCP has not cleared this bar and is a separate argument".

**Related.** Spec 030 US3 and FR-008 own `list-approvals` and `answer`. Spec 041 (sidecars) and spec 044 (the driven browser) stand on this surface. cmux's default access mode, described by the owner as "only processes Tervin spawned", was not read from cmux's documentation for this spec and is unverified.

## User Scenarios & Testing

### User Story 1 - The socket answers only processes that began in a Tervin pane, unless the person widens it (Priority: P1)

Today any process running as the user may connect. With verbs that act, the default narrows.

**Independent Test**: `crates/tervin-app/tests/external_control.rs`, over a real socket with real child processes: `a_caller_outside_every_pane_is_refused_in_the_default_mode`, `a_caller_started_in_a_pane_is_answered`, `a_caller_whose_origin_cannot_be_established_is_refused_and_told_why`, `the_audit_row_says_how_the_callers_origin_was_established`.

**Acceptance Scenarios**:

1. **Given** the switch is on and the mode is the default, **When** a process not descended from a pane's child connects, **Then** every verb is refused with a sentence naming the mode and where to change it.
2. **Given** a process started in a pane, **Then** it is answered, and each acting verb's audit row records the pane and "descent from this pane's process, checked at connect".
3. **Given** the peer's process id cannot be read or its ancestry does not reach a pane, **Then** the caller is refused in the default mode; this is "could not establish", and the sentence says so instead of "not allowed".
4. **Given** the mode "any process running as you", **Then** behaviour is today's, and Settings says in words that this includes every program the user runs.
5. **Given** the switch is off, **Then** there is no socket, as today.

### User Story 2 - Split a pane from outside (Priority: P1)

**Built 2026-12-27 as #924, narrower than this story**: the owner allowed a pane beside the caller's own only, so there is no `--pane`, and at most four for one caller.

The first new verb, chosen first because it runs nothing: `split-pane --pane <id> [--direction right|down] [--cwd <dir>]` asks the window for a new shell beside an existing pane.

**Independent Test**: `external_control.rs`: `a_split_denied_by_a_rule_opens_no_pane_and_the_caller_is_told_why`, `a_split_is_audited_before_it_is_decided`, `a_split_outside_the_project_is_refused_by_the_containment_rule`. A DOM test for the listener: `a_split_request_adds_a_leaf_beside_the_named_pane`.

**Acceptance Scenarios**:

1. **Given** an allowed request, **Then** the window is handed the split and the reply claims the request was handed over and nothing more, as `open-tab`'s does (`ctl.rs:111-117`).
2. **Given** a rule denying the actor, **Then** no event is emitted, and the audit holds the request and the denial.
3. **Given** a `--cwd` outside the project, **Then** it is refused by the rule `open-tab` already passes.

### User Story 3 - Each further verb arrives with its own argument (Priority: P2)

Four candidates, each a separate task list and a separate entry in `docs/EXTENSIBILITY.md`. None ships because another did.

**Independent Test**: one file section per verb in `external_control.rs`, each with `a_denied_<verb>_does_not_happen_and_says_why` and `an_allowed_<verb>_is_attributed_to_the_external_actor`; for `read-screen`, `a_screen_is_not_served_while_the_switch_is_off`, `a_pane_that_is_not_echoing_serves_no_screen`.

**Acceptance Scenarios**:

1. **`launch-task <task-id>`**: **Given** an allowed request, **Then** it composes the launch `task_launch` composes (`crates/tervin-app/src/work.rs:4050`) with no second path, the Run names the external actor as who launched it, and the agent's own actions face the gate as any launch's do.
2. **`set-status --pane <id> <text>`**: **Given** an allowed request, **Then** the pane shows the text prefixed with the actor's name, capped and stripped of control characters; it changes no Thread state and is drawn as reported, in the manner of spec 039.
3. **`read-screen --pane <id>`**: **Given** the default settings, **Then** it is refused, because a pane's visible text is command output and `Wider::CommandOutput` is `NOT_BUILT`. It can exist only if the owner decides below that a per-pane, per-request attach by the person at the window is "the user attaching it"; otherwise this verb is declined and recorded as declined.
4. **`list-approvals` and `answer`**: exactly as spec 030 FR-008 decides, and not before it.

### User Story 4 - An MCP tool exists only for a verb that argued for it (Priority: P3)

**Independent Test**: `mcp_server.rs` tests: `tools_list_names_no_acting_tool_that_extensibility_md_does_not_record`, `an_acting_tool_call_is_evaluated_by_the_same_function_as_its_ctl_verb`.

**Acceptance Scenarios**:

1. **Given** a verb with no MCP entry in `docs/EXTENSIBILITY.md`, **Then** `tools/list` does not name it.
2. **Given** a verb that has one, **Then** the tool calls the same function the socket calls, under an actor naming the MCP client's self-reported name, behind `tervin mcp`'s own switch and a second switch for acting tools.

### Edge Cases

- A caller in a pane that exits mid-request: the request finishes or is refused; no verb acts on a pane that no longer exists.
- A process started in a pane that detaches (double fork) and is re-parented: its ancestry no longer reaches the pane, so it is refused in the default mode.
- Panes held by `tervin daemon`: the pane's child is the daemon's child, not the app's. The plan states how ancestry is checked there, or the default mode refuses those callers and says so.
- A process id reused between connect and check: the plan states the window and why it is acceptable, or reads an audit token instead.
- A request naming a `tool` of 1 MiB: bounded by `MAX_LINE_BYTES` (`ctl.rs:127`) today; the name drawn in the audit is capped.
- A verb sent to a build that lacks it: an error naming the verbs this build has.

## Requirements

### Functional Requirements

- **FR-001**: An access mode setting with two values. `spawned` (default): only a peer whose process descends from a child Tervin started in a pane. `same-user`: today's behaviour. The mode is read at connect and on every request.
- **FR-002**: Identity is established as follows and described no more strongly than this. The user id comes from the socket's file modes, as today. The process id comes from the socket's peer credential (on macOS `LOCAL_PEERPID`; the plan confirms the call and its guarantees, unverified here). Descent is a walk of parent process ids to a recorded pane child. **The `tool` name stays a self-report.** `TERVIN_PANE` in the environment is not evidence, because any process can set it.
- **FR-003**: `spawned` is a narrowing and not a security boundary against a program already running as the user, which can start a child inside a pane through `send-text`. Settings and `docs/AGENTS.md` say this in words. The audit row's origin field has three values: descent checked, same-user only, could not establish.
- **FR-004**: Every acting verb is evaluated by `RulesEngine` under `ActionContext::external` before anything happens, is written to the audit before it is decided, and on denial does nothing and returns the reason. A verb that would need a person's approval is refused with the existing sentence until spec 030 gives the socket a way to ask.
- **FR-005**: Each new verb needs a way to be classified. `ActionKind` has `Command`, `FileWrite`, `FileDelete`, `ToolCall`, `NetworkRequest` (`policy.rs:417-423`). Whether a split or a launch is a `ToolCall` or a new kind is a change to the rules engine's policy; a plan and an adversarial review are required first.
- **FR-006**: Every new verb is a change to the audit's contents and, where the window must act, a new emitted event or command. Changes to approvals, audit and the IPC command surface each require a plan and an adversarial review first. An emitted event with no command, as `ctl://open-tab` is, is preferred.
- **FR-007**: One verb per pull request. Each adds its constant to `cli.rs`, its usage line, its man page entry, its row in `docs/EXTENSIBILITY.md` stating the promise made, and its tests, in one commit.
- **FR-008**: No verb serves scrollback, file contents or environment. `read-screen` is not built unless the owner's decision below is recorded, and then only through `disclosure.rs`, with a row in `Wider` and a refusal on a pane that is not echoing (`ctl.rs:175`).
- **FR-009**: `disclosure` reports the access mode and the list of acting verbs this build has, so a script learns what it may ask.
- **FR-010**: An MCP tool for an acting verb is added only after `docs/EXTENSIBILITY.md` records that verb's argument against the four conditions, and it shares the verb's implementation. Acting tools have their own switch, default off, separate from `ctl.enabled` and from the read-only MCP switch.
- **FR-011**: The AppleScript dictionary gains nothing in this spec.
- **FR-012**: A refused caller is told which of three things happened: the surface is off, the mode excludes it, or a rule denied the action.

### Key Entities

- **External actor**: self-reported tool name, origin (descent checked with the pane, same-user only, could not establish), transport (socket, MCP).
- **Acting verb**: name, what it is classified as, what it emits, what its reply claims.
- **Access mode**: `spawned` or `same-user`.

## Success Criteria

- **SC-001**: For every acting verb, a test shows a denying rule leaves the window, the panes and the board unchanged.
- **SC-002**: Every acting request, allowed or denied, has an audit row naming the actor and how its origin was established.
- **SC-003**: With the switch off, no socket exists; with the default mode, a process started outside Tervin gets no verb answered.
- **SC-004**: `tools/list` names an acting tool only if `docs/EXTENSIBILITY.md` names it.

## Assumptions

- macOS exposes the peer's process id for a Unix socket and the parent chain can be read for the user's own processes. Unverified here.
- The window can perform a split from an emitted event the way it opens a tab from `ctl://open-tab`.
- Verbs after US2 are ordered by the owner; the order in US3 is not a commitment.

## Decisions for the owner

- Whether the default mode changes for the nine existing verbs as well, which breaks any script run from outside Tervin today. This spec says yes, with one release where the refusal sentence names the setting.
- `read-screen`: declined outright, or allowed through a per-request attach at the window. CLAUDE.md's rule reads as declined unless the person attaches.
- Whether `launch-task` may be asked by an agent running inside a Tervin pane, which lets one agent start another. This spec says only under a rule the person wrote, never by default policy.
- Whether acting MCP tools are wanted at all before spec 041's sidecars need them.
