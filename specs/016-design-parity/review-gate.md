# Review gate: spec 016, the design parity remainder

Written 2026-12-17 on `feat-parity-016`, cut from `origin/v3-p4-models` at `3d75f993`. `CLAUDE.md`
asks for a written plan and a read-only Codex review before the IPC command surface in `tervin-app`,
the ledger's check, or the approvals audit changes. This file is that plan (T001): what changes on
each protected surface, what each safeguard is for, and what is left out on purpose. Findings and
what was done about them are recorded at the end.

Nothing here touches a schema: no SQLite step in `block-engine`, no board step.

## A. `daemon_status`, a new IPC command (T030, T031)

**Why.** Diagnostics says "connected" from `app_status().supervisor.kind`, which records that a
handshake happened at launch. It cannot tell "the daemon answers now" from "it answered once". A
round trip is the only thing that can.

**What.** `#[tauri::command] daemon_status(state) -> DaemonStatus`, in `commands.rs`, registered in
`lib.rs`, with `daemonStatus()` in `ui/src/lib/api.ts`. The work is a plain function
`state::Terminals::daemon_status(&self) -> DaemonStatus` so a test can call it on a `Terminals`
built by `Terminals::connect(<temp socket>)`.

```rust
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DaemonStatus {
    /// This window owns its PTYs; `reason` is the `InProcess` arm's sentence.
    NoDaemon { reason: String },
    /// The daemon this window connected to at launch, asked now.
    Daemon { socket: String, reachable: bool, panes: Vec<DaemonPane>, error: Option<String> },
}
pub struct DaemonPane { pane_id: String, alive: bool }
```

- `Daemon` sends the protocol's `ControlMessage::List` over the connection the window already
  holds (`DaemonSupervisor::current().list()`), whose reply wait is bounded by the client's
  `LIST_PATIENCE` (5 s). `reachable` is true only when `Panes` came back; any error (connection
  ended, refused, timed out) is `reachable: false, panes: [], error: Some(<the client's sentence>)`.
- **Read-only.** It never calls `DaemonSupervisor::reconnected()` (which opens a new connection),
  never starts, stops, attaches to or closes anything, and sends only `List`.
- Runs on `spawn_blocking`, because `list()` blocks for up to its patience.
- `pane_id` and `alive` only; the `child` field of `PaneStatus` (pid and command) is not passed on,
  because Diagnostics does not draw it.
- Every pane the daemon owns is listed, not only this window's: that is what lets Diagnostics say
  "alive and not attached by this window" by comparing with the window's own `panes`.

## B. The chain head on `Verification::Intact` (T023, T024)

**What.** `Verification::Intact { checked }` (`crates/block-engine/src/run.rs`) becomes
`Intact { checked, head: Option<ChainHead> }`, `ChainHead { seq: i64, hash: String }`, the last row
walked; `None` exactly when `checked == 0`. `verify()` sets it; `verify_with_end()` passes it
through unchanged when the end record agrees. No other arm changes. `ledger_verify`'s signature is
unchanged; its reply grows a field. The MCP server's `ledger_verify` sentence may name the head.

**What it claims, and what it does not.** The head is the last row present, as walked. Since #155
the ledger keeps a record of its end (`runs_head`), and `verify_with_end` answers `EndMismatch`
when the last row present is not that record. So an intact head *does* say that the tail agrees
with the recorded end. It does not prove no row was cut from the tail: anything that can write the
database can delete tail rows and rewrite `runs_head` to match, and the chain from `GENESIS` will
still verify. The window's sentence says so: "Intact up to row N, seal `abcdef1`. Rows cut from the
end together with the ledger's record of its end could not be told from here."

**Each row's hash.** Decisions draws the first seven characters of each `SealedRun.hash`, which
`ledger_recent` already returns. No host change.

## C. A host log line, `log://line` (T034, T035)

**What.** A `tracing_subscriber::Layer` in a new `crates/tervin-app/src/hostlog.rs`, added beside
the existing `fmt` layer in `lib.rs::run` under the same `TERVIN_LOG` filter (default `info`). It
emits `log://line` with `{ level, target, message, dropped }` to the main window only
(`emit_to(MAIN_WINDOW, ...)`), never to a preview window, a socket or a file.

- **Bounded.** At most 50 lines per wall-clock second; beyond that a line is dropped and counted,
  and the first line of the next second carries `dropped: n` (the count since the last line sent).
- **Until the app handle exists** (the layer is installed before Tauri builds), lines are dropped
  uncounted: there is nobody to show them to, and stderr still has them.
- **What a line may contain.** The event's `message` field and its `target` (module path) and
  level, and nothing else: no other structured field, no span fields, no environment. Tervin's own
  `tracing` messages are written by this code base, and some interpolate a path (a socket path, a
  project root, a file name) or a macOS sentence. **The open risk**: a path is shown in this window,
  which already shows the same paths elsewhere (Settings, pane headers); the line goes nowhere else
  and is not persisted by the window (the log feed is a bounded in-memory ring). A message that
  interpolates a secret would be a defect in that message, and stderr would have it already.
- No re-entrancy: emitting does not log (Tauri's own `tracing` events from inside `emit_to` are
  dropped by a thread-local guard).

## D. Touch ID on the audit's `decided` row (T027, T028)

**Today.** `confirm_high_risk` returns `Option<refusal>`; `None` means either "nothing was asked"
(`Gate::Proceed`) or "the sensor confirmed". The approved `decided` row's `authority` is the
literal `"tervin"` (`recorder::audit_row`) and its `detail` is unset.

**What.** `confirm_high_risk` returns `Result<Confirmed, refusal>`, `Confirmed::{NotAsked,
TouchId}`. On `TouchId`, `resolve_request`'s approved `decided` row gets `detail:
Some(TOUCH_ID_CONFIRMED)`, a fixed sentence: "Confirmed with Touch ID before it was put through."
**No schema step**: `detail` is an existing column, unset today on an approved row. `authority` is
not changed, because readers in the window match it against `"tervin"` and an approval confirmed
by a fingerprint is still Tervin's gate. Denials are never confirmed (`confirm_high_risk` returns
early), so a denied row never carries it. `audit_recent` already returns `detail`; the window draws
"Touch ID" only where `detail` equals that sentence, which it reads from the host as a constant in
`api.ts`, bound by a test to the Rust constant.

**What it does not claim.** That the person who touched the sensor is the person at the keyboard,
or that the approval was delivered (the `undelivered` rows that may follow say that).

## E. Whether a denial was recorded, on `rules_resolve`'s reply (T018, T020)

**Why.** The toast "Refused. Recorded in the audit." was left out by the earlier builder because
`resolve_request`'s `Denied` arm answers `denied` whether or not its audit row was written (`let _
= recorded.wait();`). The denial itself must not wait on the row (the agent is woken first, on
purpose), and that does not change.

**What.** The `Denied` arm's reply grows `"recorded": true` exactly when `recorded.wait()` returned
`Some(Ok(_))`, and `false` otherwise (write failed, or the job panicked). Nothing else in the arm
moves. The window raises the toast only on `recorded === true`; on `false` it raises nothing new
(the audit log's existing "could not save" list already says so). The control socket's
`ctl.rs` path reads `result` only and is unaffected.

## F. Not protected, listed for completeness

The toast verbs (T017 to T020), the Board card click (T053, T054),
the Diagnostics health section and frame sampler (T032, T033), the log feed's `host` source (T036),
the design-pack digest (T068, T069).

## Review

### T001, the plan (one read-only Codex review, `gpt-6.3-astra`, 2026-12-17)

| Section | Verdict | What was done |
|---|---|---|
| A `daemon_status` | NO-GO | Built as revised. P1: a `List` that outlasts `LIST_PATIENCE` ends the connection it was asked on, which is the window's own; so the probe opens **a connection of its own** (`state::probe_daemon`) and drops it. P2: the patience starts after the call lock; the whole round trip (connect, hello, list) now runs on a thread and is bounded by `recv_timeout(2 s)`. P2: `Terminals::connect` to a dead socket is `InProcess`; the test asks `probe_daemon` directly for a dead socket, and kills the daemon under a connected `Terminals` for "unreachable". |
| B the chain head | GO | Built. P3s taken: the empty ledger keeps its own sentence; the MCP server's arm names the head. |
| C `log://line` | NO-GO | **Not built** (T034 to T036 left open). P1: a `tracing` message can quote content Tervin did not write (a TOML parse error quotes the offending line of `settings.toml`; `ui_log` interpolates an error's detail), so "no file contents" cannot be held by filtering fields. It needs an allowlist of messages and a size cap, which is a design of its own. P3: the existing `fmt` layer writes to stdout, not stderr. |
| D Touch ID | NO-GO | Built as revised. P1: a denial whose reason equals the marker would read as confirmed, so the window names Touch ID only on a row that is `decided`, `approved`, authority `tervin` and carries the marker (`api.touchIdConfirmed`). P1: pairing a decided row with a Ledger Run by Thread and action is ambiguous, so the fact is drawn **on its own audit row** in Settings' audit log, not on Decisions; the answer time (T025) is not built for the same reason. |
| E recorded denial | NO-GO | Built as revised. P1: `rows.audit` discards SQLite's error, so the job returns `rows.record(row).is_ok()` and the reply's `recorded` is that, with release-before-wait kept. P2: `resolveApproval` dropped `recorded`; it now carries it on `lastApprovalAnswer`, and the toast reads it per request. P3: the control socket forwards the whole reply, so `recorded` reaches it too; nothing there reads it. |

No section needs a SQLite schema step.

### The built diff (one read-only Codex review, `gpt-6.3-astra`, 2026-12-17)

| Part | Verdict | Finding | What was done |
|---|---|---|---|
| A | NO-GO | P1, introduced: every pane's `backendId` counted as attached, but a pane keeps its id after its connection is lost, to be reattached, so a daemon pane nobody holds read as attached. | A pane with `supervisorLost` is not attached (`useStatus.ts`); `a_daemon_pane_alive_and_not_attached_here_reads_not_attached_by_this_window` now holds a lost pane, failing before. |
| A | | P2, introduced: the caller's wait is bounded, the probe thread is not, so probes could stack on a daemon that stalls its hello. | One probe per socket at a time; a second while the first waits answers "has not answered the last question yet" and opens nothing (`a_daemon_that_does_not_answer_is_asked_once_at_a_time`, failing before). |
| B | GO | P3, pre-existing: the MCP sentence for an empty ledger says its last row is the recorded end. | Left; it predates this change. |
| D | GO | none | |
| E | NO-GO | P1, the claim introduced, the storage gap pre-existing: `append_call_audit` ignored the affected-row count, so a trigger's `RAISE(IGNORE)` wrote nothing and returned an id. | `append_call_audit` refuses an insert that took no row (`block-engine/src/store.rs`); `a_denial_says_whether_its_row_was_written` covers `RAISE(IGNORE)`, failing before. This also makes an approval whose row was silently skipped read as unrecorded, which is what it is. |
| E | | P2, introduced: the toast read the store's last answer, which a second request resolved meanwhile replaces. | `resolveApproval` resolves to its own answer, and the toast reads that (`a_refusal_answered_while_another_is_resolved_still_raises_its_toast`, failing before). |

### feat-hostlog-016, the built diff (one read-only Codex review, `gpt-6.3-astra`, 2026-12-18)

C is built with an allowlist of whole messages (`hostlog::ALLOWED`), as the T001 review asked. T025's
answer time is built on Settings' audit log, where D put Touch ID, since rows now carry the call id
(#303).

| Part | Verdict | Finding | What was done |
|---|---|---|---|
| C | NO-GO | P2, introduced: the clock was read outside the lock and any change of second reset the count, so a stale or set-back second opened a second fifty; the lock was released before sending. | The lock is held from reading the clock to sending; only a later second resets (`a_clock_set_back_does_not_open_a_new_second`, failing before). |
| C | | P2, introduced: the dropped count was cleared by a line that failed to send, and lines before the window existed used up the second. | `settle` clears the count only after a send that worked and counts a failed one (`the_count_is_cleared_only_by_a_line_the_window_had`); readiness is checked before admission (`lines_before_the_window_exists_are_dropped_uncounted`); both failing before. |
| C | | P2: `emit_to(main)` also reaches a listener another Tervin window registers with target `Any`. | Not changed. Every window that can listen is Tervin's own page, every other `emit_to` event has the same property, and the payload is only an allowlisted fixed sentence, so nothing reaches a page it should not. |
| T025 | | P2, introduced: the pair was found only among the 60 rows listed, so a second request for the same call just outside them went unseen. | The host pairs them over the whole table by the `audit_call` index and sends `asked_at` only for exactly one earlier request; `recent_audit` no longer sends `call_id` (`a_decision_names_when_it_was_asked_only_where_one_request_has_its_call`, failing before). |
| T025 | | P3, introduced: two rows with no Thread paired. | Fixed by the same query (SQL `NULL = NULL` is not true); covered by the same test. |
| C | | P3, introduced: `fmt::layer()` does not report its own write failures as `fmt()` did. | `log_internal_errors(true)`. |
| C | | Note: `ui_log` can log an allowed sentence, which then reads as a host line. | Left: the payload is still a fixed sentence. |
