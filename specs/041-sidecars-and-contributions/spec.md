# Feature Specification: Sidecar processes Tervin starts, and contributions Tervin draws

**Feature Branch**: `041-sidecars-and-contributions`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14: every unbuilt feature as a spec. `docs/superpowers/plans/2026-11-14-road-to-standard.md` gap rows 14 and 26 and the extensibility rows "Sidecars" and "Contributions Tervin draws". Precedents named there: Google Antigravity's `sidecar.json` and Amp's plugins that run as separate Bun processes (both from the plan's market survey; neither vendor page was re-read for this spec, unverified).

## Context

**What this is.** A sidecar is a program declared in a file under `.tervin/`, started and restarted by Tervin, that speaks to the control socket as a named external actor. A contribution is data from a fixed vocabulary of five kinds that Tervin draws with its own components. No third-party code runs in Tervin's process and no third party draws a pixel in Tervin's window, so the bar in `docs/EXTENSIBILITY.md:110-115` does not move: execution is outside the process, every acting request passes the same Rules gate as `tervin ctl`, and there is no plugin-drawn chrome. The first condition there, "a post-1.0 surface somebody is prepared to keep stable", is not met by this spec and is a decision below.

**What the tree has.**
- `.tervin/` holds five kinds of member (`Member`, `crates/block-engine/src/workspace_dir.rs:128-134`), bounded by `MAX_MEMBERS` 512 (`:87`) and `MAX_MEMBER_BYTES` 256 KiB (`:96`), confined to `.tervin/` after link resolution (`:44-62`). `Workspace.digest` is a SHA-256 over the bytes that were listed (`:167-183`). Consent is `Consent { Unasked, Given, Stale }` (`crates/tervin-app/src/state.rs:2027`), read against that digest by `read_consent` (`:2072`) and written by `record_consent` (`:2092`); `Stale` acts exactly as `Unasked`.
- The parsers cannot write or spawn: `no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1785`) scans `workspace_dir.rs`, `workflow.rs`, `notebook.rs` and `spec_file.rs` and fails the build when a route appears.
- The control socket (`crates/tervin-app/src/ctl.rs`) is off by default, and off means nothing is bound (`:34-43`). `Request` has nine verbs (`:290`): four act (`list-panes`, `read-block`, `send-text`, `open-tab`, per the header at `:5-6`) and five only answer (`:18-23`). A request is one JSON line of at most 1 MiB (`MAX_LINE_BYTES`, `:127`). The `tool` a request names is a self-report (`:53-56`): `ActionContext::external` frames it as `external tool “name”` with `enforceable: true` (`crates/rules-engine/src/policy.rs:313-327`). A command the rules hold for approval is refused on the socket, because nobody is there to answer (`APPROVAL_REFUSAL`, `ctl.rs:158`).
- The Ledger's actor for this is `Actor::External { tool }` (`crates/block-engine/src/run.rs:56-69`), drawn as `<tool> (self-reported)` (`ui/src/surfaces/runs/useRuns.ts:17`). An actor kind an older build does not know is read back as `External` (`run.rs:98-103`).
- No verb carries anything to draw. `grep -rli sidecar crates/*/src ui/src` finds one file, `crates/tervin-app/src/work.rs:153,337`, where the word means a marker file beside a record and not a process.
- Progress is `TaskProgress { done, unit }` with no total (`crates/tervin-core/src/task.rs:82`), and `CLAUDE.md` holds that no determinate bar may be drawn from it.
- Tervin is not an MCP client. `mcp.json` is handed to ACP agents, stdio transport only (`crates/agent-runtime/src/mcp.rs:30-41`; `docs/AGENTS.md:579-582`); the only `tools/call` in the tree is Tervin's own server (`crates/tervin-app/src/mcp_server.rs`). So nothing an MCP server says reaches Tervin except through the agent's host.
- The browser preview is a second process that starts no Tauri runtime and registers no IPC handler (`crates/tervin-app/src/preview.rs:1-14`); its title is Tervin's words and the address, never the page's (`:62-66`).

**Related.** Spec 033 owns MCP elicitation and tasks as protocol; this spec owns the components that draw them. Spec 040 owns further acting verbs on the socket (written the same day, not read). Spec 043 owns the findings shape that the fifth kind carries.

## User Scenarios & Testing

### User Story 1 - A declared sidecar is listed, consented to and started (Priority: P1)

`.tervin/sidecars.toml` lists rows of `name`, `command`, `args`, `cwd` (inside the project) and `restart` (`never` or `on_failure`). `block-engine` parses it as a sixth `Member` in a new `sidecar_file.rs`, which joins the four files the route test scans. The process is started by a new module in `tervin-app`, because the parser may not.

**Independent Test**: `crates/tervin-app/tests/sidecars.rs`, with `/bin/sh` scripts as the sidecars and a real socket: `a_sidecar_is_not_started_until_its_bytes_are_consented_to`, `a_changed_sidecars_file_stops_the_running_sidecar_and_asks_again`, `a_denied_launch_spawns_nothing_and_says_why`, `a_sidecar_that_keeps_failing_is_stopped_and_said_to_be_stopped`. In `workspace_dir.rs`: `no_route_here_writes_or_runs_anything` extended to `sidecar_file.rs`.

**Acceptance Scenarios**:

1. **Given** a cloned project with a `sidecars.toml` and no consent, **When** it opens, **Then** the sidecar is listed with its full command line and nothing is spawned.
2. **Given** consent to the current digest, **When** the person starts it, **Then** the command line is put to Tervin Rules as the actor `sidecar “<name>”`; on allow it is spawned and the Ledger has the row, on deny nothing is spawned and the row says why. A hold raises the approval sheet in the window, since here a person is present.
3. **Given** a running sidecar and a `git pull` that changes any byte under `.tervin/`, **Then** consent is `Stale`, the sidecar is stopped, and Settings says it was stopped because the file changed.
4. **Given** external control is off, **Then** no sidecar starts and its row says "Sidecars speak over the control socket. Turn on external control under Settings, in Bridge."
5. **Given** the app quits or the project closes, **Then** the sidecar's process group is ended.

### User Story 2 - A sidecar's requests are attributed to the sidecar Tervin started (Priority: P1)

Tervin hands each launch a nonce in `TERVIN_SIDECAR_TOKEN` and the socket path in `TERVIN_CTL_SOCKET`. A request carrying a live nonce is attributed to that sidecar. That proves the request came from the process Tervin started or from one it gave the nonce to, and the row says exactly that.

**Independent Test**: `sidecars.rs`: `a_request_with_a_live_nonce_is_recorded_as_that_sidecar`, `a_request_naming_a_sidecar_without_its_nonce_is_recorded_as_self_reported`, `a_nonce_stops_working_when_its_sidecar_exits`, `a_sidecars_submitted_command_that_is_denied_never_reaches_the_pane`.

**Acceptance Scenarios**:

1. **Given** a sidecar sends `send-text` with `submit: true`, **Then** the command passes the same `RulesEngine` call as today, the audit row names `sidecar “<name>”`, and a denial means no byte was written.
2. **Given** any other process sends `tool: "<name>"` with no nonce, **Then** it is `external tool “<name>”` and `(self-reported)`, as now.
3. **Given** a sidecar asks for something the read surface withholds, **Then** it is told what it is not shown (`disclosure`), the same as any caller.

### User Story 3 - Contributions are drawn by Tervin and say whose they are (Priority: P2)

One new verb, `contribute`, with a `kind`. Each kind maps to a Glow component and a fixed place.

| Kind | Fields | Where it is drawn |
|---|---|---|
| `status` | `text`; optional `done` and `unit` | one segment of the status bar, prefixed with the sidecar's name |
| `badge` | `target` (a Task, pane or Thread id), `text`, `tone` (`neutral`, `info`, `warn`) | on that card or pane head, with the name in its tooltip and spoken name |
| `row` | `list`, `id`, `main`, `sub`, `tag` | a panel titled "From sidecars", grouped by sidecar; rows do nothing when pressed |
| `form` | `title`, flat fields of type string, number, integer, boolean or one-of-strings | a sheet titled "<name> asks", never the approval sheet |
| `finding` | spec 043's shape | on the hunk, labelled with the sidecar's name, `candidate` |

**Independent Test**: `ui/src/components/contributions.dom.test.tsx`: `every_contribution_carries_its_sidecars_name_in_tervins_words`, `a_status_with_a_count_draws_the_count_and_no_bar`, `a_form_draws_only_flat_primitive_fields`, `a_badge_is_never_drawn_in_a_verdict_colour`. Host: `a_contribution_with_a_total_or_a_percentage_is_refused_whole`, `an_unknown_kind_is_refused_with_a_sentence_and_kept_in_the_sidecars_log`, `bidi_and_control_characters_are_removed_and_each_field_is_capped`, `a_form_answer_reaches_only_the_sidecar_that_asked`.

**Acceptance Scenarios**:

1. **Given** `{"verb":"contribute","kind":"status","text":"indexing","done":412,"unit":"files"}`, **Then** the bar reads "<name>: indexing, 412 files" and no bar or percentage is drawn.
2. **Given** a `form` with a nested object, an array or a field named as a secret type, **Then** it is refused whole with the sentence naming the field.
3. **Given** a form is submitted, declined or closed, **Then** the sidecar's `read-form` answers `answered` with the values, `declined` or `cancelled`; before that it answers `pending`.
4. **Given** the sidecar exits, **Then** its status, badges, rows and open forms are removed and one line says "<name> exited at 09:41"; its findings stay, as records of a Run.
5. **Given** an MCP elicitation relayed by an agent's host (spec 033), **Then** it is drawn with the same form component and titled with the server's name as the host reported it.

### Edge Cases

- Two sidecars with one name: the file is reported as unusable for sidecars, and neither starts.
- A sidecar forks and its parent exits: Tervin observed an exit and says so; it does not claim the child stopped.
- A contribution for a Task, pane or Thread id that does not exist: refused with the id named, not held for later.
- The daemon holds the panes and the window restarts: sidecars are the app's children and restart with it; their nonces are new.
- A sidecar floods the socket: the per-sidecar bound below refuses the excess with a sentence; nothing is dropped silently.
- The sidecar's own network traffic: not watched and not claimed. The consent sheet says so.

## Requirements

### Functional Requirements

- **FR-001**: `Member::Sidecars` at `.tervin/sidecars.toml`, parsed by `crates/block-engine/src/sidecar_file.rs`, which reads bytes and returns values. The file is covered by `Workspace.digest` and by `no_route_here_writes_or_runs_anything`.
- **FR-002**: The spawn, the restart loop and the nonce live in `crates/tervin-app/src/sidecar.rs`. The binary is resolved by `tervin_core::binaries::locate`; `Unproven` is drawn as "Tervin could not check", never as not installed.
- **FR-003**: A sidecar starts only when consent is `Given` for the current digest, external control is on, and Tervin Rules allowed its command line. Each condition that fails is named on the row.
- **FR-004**: Restart on failure waits 1 s and doubles to 60 s: 1 s because a crash on start is usually a missing file and an immediate retry repeats it, 60 s because a person watching will not wait longer to see a second attempt. After five failed starts inside ten minutes the sidecar is stopped and says so: five separates a flaky start from a broken one, and ten minutes is long enough that a slow dependency has come up.
- **FR-005**: A sidecar's stdout and stderr are kept in a 64 KiB ring per sidecar and shown in Settings as the sidecar's own words. 64 KiB is about a thousand lines, enough to read a crash, and bounded because the writer is untrusted. Nothing from it enters the Ledger.
- **FR-006**: A request with a live nonce is attributed as the sidecar; without one it is `external` and `(self-reported)`. The nonce is 32 random bytes, lives in memory only, and dies with the process it was given to.
- **FR-007**: `contribute` and `read-form` are the only new verbs. Both are ungated for the reason the read verbs are: they cannot act. Every text field is cleaned as spec 036's program banner is, and capped: `status.text` 80 characters (one status segment at the narrowest supported window, unverified until laid out), `badge.text` 12, `row.main` and `row.sub` 200, a form at most 12 fields. A sidecar holds at most 1 status, 50 badges, 200 rows and 1 open form, each number being what one screen can show without scrolling twice; over any of them the request is refused with the bound named.
- **FR-008**: The vocabulary is closed. A kind or field Tervin does not know, and any of `total`, `percent` or `progress`, refuses the whole request and is recorded in the sidecar's log. Nothing is drawn from a partly understood contribution.
- **FR-009**: Every contribution is drawn with the sidecar's name supplied by Tervin from the nonce, never from the payload. A badge has three tones and none of them is a verdict or gate colour. No contribution can place an approve, allow or merge control.
- **FR-010**: Form answers are what the person typed and submitted, and go only to the sidecar that asked. No form field accepts a secret; the sheet says "Do not type a password here. This goes to <name>."
- **FR-011**: The capability row for sidecars is `Partial` until a sidecar has been observed running in the built app, and says what was not observed.
- **FR-012**: `SECURITY.md` gains a paragraph: a sidecar is a program the person consented to run, its traffic is its own, and `nothing_leaves_this_machine.rs` does not see it (`:45-52` already says a spawn assembled at runtime is invisible to the scan). This spec adds no outbound network call of Tervin's own, so no row is added to `OUTBOUND`; the Unix socket is excluded there by name (`:53-56`).
- **FR-013**: This changes the rules engine's actors and audit, the Ledger's actor column, the IPC command surface (list, consent, start, stop, log) and the socket's verbs. A plan and an adversarial review are on record before any of them is edited.
- **FR-014**: `docs/ARCHITECTURE.md` names `sidecar_file.rs` and `sidecar.rs` in the same commit, and `docs/EXTENSIBILITY.md` records sidecars as a fifth route with the bar unchanged.

### Key Entities

- **Sidecar declaration**: name, command, args, cwd, restart.
- **Sidecar process**: declaration, pid, nonce, started at, failures, log ring.
- **Contribution**: sidecar, kind, id, fields, received at.
- **Form request**: sidecar, fields, state (`pending`, `answered`, `declined`, `cancelled`).

## Success Criteria

- **SC-001**: With consent withheld, opening a project with a `sidecars.toml` spawns zero processes, measured by a script that would write a file.
- **SC-002**: No test input makes a contribution appear without its sidecar's name, or with a bar.
- **SC-003**: A denied `send-text` from a sidecar leaves the recording pane door empty and one deny row in the audit.
- **SC-004**: `grep` for an HTML, script or style sink fed by a contribution field finds none; a test holds it.

## Assumptions

- A per-launch nonce in the environment is enough identity. It cannot stop a sidecar from sharing it, and the wording in US2 is chosen to stay true when it does.
- MCP form-mode elicitation is limited to flat objects of primitive fields and forbids asking for secrets. This is taken from the MCP specification as the plan's survey read it; the specification text was not re-read here (unverified).
- Sidecars are children of the app and not of the daemon. Whether they should survive a window restart as panes do is not decided here.

## Decisions for the owner

- **MCP Apps.** A server's HTML in an iframe cannot be drawn in the main window without breaking "Tervin draws every pixel". Either show it only in the separate preview process (`preview.rs`), in a window titled as the server's with Tervin's words, or decline and say so where the server is listed. This spec builds neither until you choose.
- Whether sidecars need the external control switch (proposed, one switch for everything outside) or a socket of their own.
- A new `Actor::Sidecar` kind, or `Actor::External` with the name prefixed. The first is clearer in the Ledger; the second changes no stored vocabulary.
- Whether the `contribute` vocabulary is a surface you are prepared to keep stable. If not, it ships marked unstable in the manual page and the first condition of the bar stays unmet, stated.
- Rows that do nothing when pressed is the proposal. A row that fills a pane would follow the picker rule and is left out until asked for.
