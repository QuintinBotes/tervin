# Implementation Plan: Sidecar processes Tervin starts, and contributions Tervin draws

**Branch**: `041-sidecars-and-contributions` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/041-sidecars-and-contributions/spec.md`, checked against the tree at `5049452`
(`plans-018-022`, which contains `wave-3-gate-reach`, the Codex app-server adapter and daemon
protocol 5).

## Summary

A sidecar is declared in `.tervin/sidecars.toml`, parsed by a new `crates/block-engine/src/sidecar_file.rs`
that the route test scans, and covered by `Workspace::digest`, so a pull that changes any byte under
`.tervin/` makes consent `Stale` and stops it (US1). A new `crates/tervin-app/src/sidecar.rs` starts it
only when consent is `Given`, external control is on and Tervin Rules allowed its command line as the
actor `sidecar “<name>”`; restarts on failure with the spec's backoff; keeps a 64 KiB log ring; ends the
process group on quit. Each launch gets a 32-byte nonce in `TERVIN_SIDECAR_TOKEN`, and a request
carrying a live nonce is attributed to that sidecar (US2). Two new socket verbs, `contribute` and
`read-form`, carry a closed vocabulary of five kinds that Tervin draws with its own components, each
labelled with the sidecar's name taken from the nonce (US3).

Spec 040 lands first: its access mode (owner decision, 2026-11-14) answers only a process descended
from a pane by default, and a sidecar is the app's child. 040 T033's default makes a live nonce a
fourth origin; this plan builds that origin (T012).

Two things the spec could not know. The Codex app-server adapter already receives an MCP server's
elicitation (`mcpServer/elicitation/request`) and declines it whole, "an MCP server's question has no
row of its own yet" (`crates/agent-runtime/src/codex/app_server.rs:853`); this spec's form component is
that row (US3.5). And spec 048 removes the status bar (048 T053), so the `status` kind needs a new place.

MCP Apps: the owner decided on 2026-11-14 that a server's HTML is shown only in the separate preview
process, labelled as the server's. Nothing in the tree receives one (`grep "ui://" crates` is empty;
Tervin is not an MCP client), so the task that builds it waits on a host that relays one (T020).

Protected, each covered by one `review-gate.md` (T003): the Ledger's actor vocabulary (`Actor::Sidecar`,
if the owner keeps that default); the rules engine actor `sidecar “<name>”`; the audit rows for a
sidecar's launch and requests; the new IPC commands (`sidecar_list`, `sidecar_start`, `sidecar_stop`,
`sidecar_log`, `form_answer`); the socket's two new verbs and the nonce origin.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Settings, the panel, the form
sheet, card and pane badges.

**Primary Dependencies**: none new. `toml` is already used by `block-engine` for `.tervin/` files;
the nonce comes from `getrandom` or `uuid`'s source as `mcp_server.rs` uses for its key (T012 reads which
the tree already uses).

**Storage**: none persisted for a sidecar's process, nonce, log, or contributions; all in memory, gone
with the app. Consent rides the existing `workspace_dir.consent:` `kv` row. If `Actor::Sidecar` is
chosen, it is a new value in the Run's existing actor kind column (`run.rs` `from_columns`), which an
older build reads as `External` (`run.rs:98-103`); whether the kind is inside the seal is part of T003.

**Testing**: `crates/tervin-app/tests/sidecars.rs` with `/bin/sh` scripts as sidecars and a real socket;
`crates/block-engine` unit tests for the parser and the route scan; `ui/src/components/contributions.dom.test.tsx`;
a real Codex app-server is not required: the elicitation relay is tested on the adapter's own fixture
peer (`crates/agent-runtime/tests/`), and a live Codex run is gated behind a variable.

**Constraints**: nothing spawned without consent, the switch and Rules; the name drawn is Tervin's from
the nonce, never the payload's; no bar or percentage, ever; no contribution places an approve, allow or
merge control; no HTML, script or style sink fed by a contribution field; no new outbound network call
of Tervin's own.

**Scale/Scope**: two new modules, edits to `workspace_dir.rs`, `ctl.rs`, `cli.rs`, `run.rs`,
`commands.rs`, `lib.rs`, `codex/app_server.rs`; a Glow composite per kind; four documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Nonce attribution says "the process Tervin started or one it gave the nonce to"; a forked child is not claimed stopped; capability `Partial` until a sidecar is seen in the built app. |
| II Real-thing testing | Pass | Real `/bin/sh` sidecars, a real socket, a real `git pull` for staleness, the Codex fixture peer for the relayed form. |
| III Consent | Pass | Spawn waits for consent to the digest; form answers go only to the sidecar that asked; no form field accepts a secret. |
| IV Gate integrity | Pass with required review | Actor vocabulary, rules actor, audit rows, IPC commands, socket verbs: T003 before every `[REVIEW]` task. |
| VII One list | Pass | The kinds are one enum shared by the host and `api.ts`; the verbs stay spelled once in `cli.rs`. |
| VIII Smallest change | Pass | Consent, the switch, `ActionContext::external`'s framing, `binaries::locate` and spec 036's cleaning are reused. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: `Member` (`crates/block-engine/src/workspace_dir.rs:128`), now six
arms including `Dockerfile`; `MAX_MEMBERS` (`:87`), `MAX_MEMBER_BYTES` (`:96`);
`no_route_here_writes_or_runs_anything` (`:1903`) scanning four files; `Consent`, `read_consent`,
`record_consent` (`crates/tervin-app/src/state.rs:2027`, `:2072`, `:2092`); `enum Request` with nine arms
(`ctl.rs:290`), `MAX_LINE_BYTES` (`:127`), `APPROVAL_REFUSAL` (`:158`); `ActionContext::external`
(`crates/rules-engine/src/policy.rs:313`); `Actor::External { tool }` and `from_columns`
(`crates/block-engine/src/run.rs:68`, `:103`); `TaskProgress` (`crates/tervin-core/src/task.rs`);
`binaries::locate` and `Located` (`crates/tervin-core/src/binaries.rs:232`, `:87`); `preview.rs`'s header;
`OUTBOUND` and the `UnixListener` exclusion in `nothing_leaves_this_machine.rs`; the Codex app-server's
`mcpServer/elicitation/request` arm (`app_server.rs:853`).

### Already built

- None of US1 to US3: no `sidecars.toml` member, no `sidecar.rs`, no nonce, no `contribute` or
  `read-form`, no contribution component.
- What it stands on is built: `.tervin/` reading and its consent, the control socket and its switch,
  external actor framing, the audit pair, `binaries::locate`, the preview process, the program-banner
  cleaning in `crates/tervin-app/src/macos.rs`.

### Where the spec is wrong or stale

1. **`.tervin/` has six members, not five.** Spec 008 added `Member::Dockerfile`
   (`workspace_dir.rs:134-137`), which is outside `discover`'s listing and has its own digest. Sidecars
   would be the seventh, and unlike the Dockerfile they are inside the listing and the shared digest, as
   the spec's US1.3 requires.
2. **The ctl header line numbers have moved** and the four "act" verbs are as stated; nothing else
   changed in `ctl.rs`'s shape.
3. **The status bar is gone under spec 048** (048 T053 removes `ui/src/shell/StatusBar.tsx`). The
   `status` kind's place is open: this plan's default is the first line of that sidecar's group in the
   "From sidecars" panel (Q5).
4. **An MCP elicitation already reaches Tervin.** The spec ties US3.5 to spec 033; the Codex
   app-server adapter receives `mcpServer/elicitation/request` today and declines it. Drawing it is this
   spec's form, and answering it is a reply on the app-server's channel, not a socket verb.
5. **Spec 040's default access mode refuses a sidecar** (Q6 there, T033). The nonce origin is built here.
6. **MCP Apps is decided** (preview process only, labelled as the server's), but there is no source for
   a server's HTML in the tree, so it is blocked on a host that relays one, not on the owner.
7. **Spec 043's findings shape is a spec only**, so the `finding` kind waits for it.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Sidecar rows: command line, consent, start, stop, log, why stopped | Settings, Advanced (048 T091) | 6 |
| Consent sheet with the full command line | Dialog (048 T096) | 7 |
| `badge` on a Task card | Board card (048 T060) | 4 |
| `badge` on a pane | `PaneHead` (048 T041) | 3 |
| "From sidecars" panel, `status` and `row` | a panel beside the others (048 T097) | 7 |
| `form` sheet "<name> asks" | Dialog (048 T096) | 7 |
| `finding` on a hunk | `DiffView` (048 T071) and spec 043 | 5 |

## Open questions

Owner decisions taken: MCP Apps in the preview process only (2026-11-14); one access rule for the
socket (2026-11-14). Still open, each with this plan's default:

- **Q1 (spec)** Sidecars behind the external control switch, or a socket of their own? Default: the one
  switch. T023.
- **Q2 (spec)** `Actor::Sidecar`, or `Actor::External` with the name prefixed? Default: `Actor::Sidecar
  { name }`, because `External` is drawn "(self-reported)" and a nonce-checked request is not; an older
  build reads it as `External`. T024.
- **Q3 (spec)** Is the `contribute` vocabulary a surface you will keep stable? Default: no; it ships
  marked unstable in the man page, and the first condition of `docs/EXTENSIBILITY.md`'s bar is stated as
  unmet. T025.
- **Q4 (spec)** Rows that do nothing when pressed. Default: yes; a row that fills a pane is left out. T026.
- **Q5 (new)** Where does `status` draw now that 048 removes the status bar? Default: the first line of
  the sidecar's group in "From sidecars". T027.
- **Q6 (new)** Do sidecars survive a window restart as daemon-held panes do? Default: no; they are the
  app's children and restart with it, with new nonces, as the spec's edge case says. T028.

## Project Structure

### Documentation (this feature)

```text
specs/041-sidecars-and-contributions/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/block-engine/src/sidecar_file.rs       # NEW: parse .tervin/sidecars.toml
crates/block-engine/src/workspace_dir.rs      # Member::Sidecars, route scan gains the file
crates/block-engine/src/run.rs                # Actor::Sidecar (if Q2's default stands)
crates/tervin-app/src/sidecar.rs              # NEW: spawn, restart, nonce, log ring, contributions
crates/tervin-app/src/{ctl,cli,commands,lib}.rs   # contribute, read-form, nonce origin, commands
crates/agent-runtime/src/codex/app_server.rs  # relay the elicitation instead of declining it
crates/tervin-app/tests/sidecars.rs           # NEW
ui/src/design/glow/ (one composite per kind), ui/src/components/ContributionsPanel.tsx, FormSheet.tsx
ui/src/lib/{api,strings}.ts, ui/src/surfaces/settings/
docs/ARCHITECTURE.md, docs/EXTENSIBILITY.md, docs/AGENTS.md, SECURITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A nonce on top of the socket's file modes | The socket's `tool` is a self-report, and a sidecar's row must say more than that | Trusting the `tool` name would let any process speak as a sidecar in the Ledger |
| A closed vocabulary instead of drawn HTML | Tervin draws every pixel (`docs/EXTENSIBILITY.md`) | A sidecar-drawn view is plugin chrome, which the page refuses permanently |
