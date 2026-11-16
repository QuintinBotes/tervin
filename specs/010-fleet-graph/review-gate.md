# Gate plan for spec 010's IPC changes, for an independent design review

Written 2026-11-16 against `spec-053-graphs` (from `redesign-shadcn`, at `7f9e887`). CLAUDE.md asks for
a written plan and an independent Codex review before the IPC command surface in `tervin-app` changes,
and spec 010 has one change that reaches it: the source of a handoff becoming a recorded fact, which
changes an event that crosses IPC as a payload and an event `disclosure.rs` decides about. Section B
records a command the owner decided not to build, so nobody plans it again by accident. Section C is
a contingency.

**Status: reviewed 2026-11-16, section A GO** (T054; recorded unedited in
`docs/superpowers/plans/2026-11-16-graphs-review-round1.md`). The review was `codex exec --sandbox
read-only` over this file and the files it cites (allowed for this project on 2026-11-14). Its findings
and their resolution are written under each section.

**Amended 2026-11-16 for the owner's placement decision** (the graph has its own surface, Graph,
and the Terminal's column is its preview; `plan.md`, "Where the graph lives"). Only the words that
named the dock inside a claim changed, in A.5 and B. No proposal changed, and the placement adds
nothing to review: a surface is a row in `SURFACES` and window code, with no command, event, schema
or hook.

---

## A. The source Thread of a handoff (T055, T056)

### Facts this rests on

- `handoff.received { prompt_event_id, edited, snapshot_built_at }`
  (`crates/tervin-core/src/events.rs:551-564`) is the receipt. Its doc comment says the host writes
  it, only after a send whose bytes were handed to the runtime, and that no adapter's normaliser, pane
  observation or transcript maps onto it.
- The host writes it in `send_handoff` (`crates/tervin-app/src/commands.rs:5395`), at `:5567`, only
  when `sent.handed_over` is true, onto the **receiving** Thread (`.with_thread(to_thread)`), and a
  failed append is reported as `receipt_problem`, not swallowed.
- The source is known to the host at that moment as `taken.snapshot().from_thread` (`:5474`), held by
  the snapshot store (`crates/tervin-app/src/handoff_snapshots.rs:37`). It is used today only to word
  the new Thread's title, "Handoff from <task title>" (`:5470-5480`), which is text and is never read
  back as an edge.
- `disclosure.rs:689` serialises the receipt for readers outside the process (`tervin mcp`,
  `tervin ctl`) as ids, a flag and a time, and nothing of the packet's text.
- The window reads the receipt in `ui/src/components/ThreadPanel.tsx:517-527`.
- Stored events are JSON in the events table; a new optional field takes no `SCHEMA_VERSION`.

### The proposal

**An optional `from_thread: Option<ThreadId>` on `handoff.received`**, written from
`taken.snapshot().from_thread` in the same `if sent.handed_over` arm that writes the receipt now,
`#[serde(default, skip_serializing_if = "Option::is_none")]`.

The alternative is 028 T033's separate `handoff.sent { to_thread, prompt_event_id }` written onto the
source Thread. It is not proposed, because it is a second write to a second Thread that may have been
forgotten or may belong to a session this process does not hold, it adds an event name both sides of
IPC spell as a bare string (`docs/ARCHITECTURE.md`, "Phase 3 added no events"), and the edge needs only
one record that names both ends, which the receipt already is once it carries the source.

### What the review is asked to break

1. **Only the host can produce it.** No adapter's normaliser, no transcript reader and no pane
   observation may construct `HandoffReceived`; the test is a scan of `crates/agent-runtime/src` for the
   variant outside `handoff.rs`'s read path, plus `a_handoff_names_the_thread_it_was_built_from`.
2. **An old receipt deserialises to no source**, never to a guess:
   `a_receipt_stored_before_the_source_was_recorded_still_reads_and_names_none`.
3. **A queued or failed send records no source**: the field is written in the `handed_over` arm only
   (`a_packet_that_was_only_queued_records_no_source`, `a_failed_send_records_nothing`).
4. **What leaves the process.** `disclosure.rs:689` would gain `from_thread`. A Thread's id is already
   in every Thread row the outside readers are served (`disclosure.rs:251`), so this discloses a relation between two ids the
   reader can already see, not new content. The reviewer is asked whether a relation between two Threads
   is itself something a reader outside should not learn, and if so, the arm omits the field and the
   edge is the window's alone.
5. **A forgotten source Thread.** The edge is drawn only when both Threads are on the graph
   (`a_handoff_whose_source_thread_is_not_on_the_graph_draws_no_edge_and_keeps_its_receipt_row`). The id
   is kept even if the source row is later deleted; nothing dereferences it on the host.
6. **The command does not change.** `thread_handoff_send`'s arguments and return type are untouched; if
   the review finds they must change, that is a second IPC change and this section is rewritten first.

### Findings and resolution

**Round 1, 2026-11-16: GO for T055 and T056.** A.1, A.2, A.3, A.5 and A.6 hold as written. Two
conditions and one qualification, each taken:

- **Capture the source before `taken.spend()`** (A.3): the spend consumes the snapshot token, so
  `from_thread` is read from `taken.snapshot()` first and written only in the `handed_over` arm.
- **The existing Rust test constructors and exhaustive patterns move in the field-addition commit**,
  in particular `handoff.rs` (the receipt built in its tests, about `:3357`) and
  `tests/handoff_send.rs` (about `:230`), so no commit has a tree that does not build.
- **A.4's "two ids the reader can already see" is not universally true.** After a source Thread is
  deleted its id may no longer appear in any Thread row a reader outside is served, so the arm in
  `disclosure.rs` can disclose an id the reader cannot otherwise see. The reviewer judged the disclosed
  fact to be the historical relation and nothing more, and the arm carries it; the sentence in A.4 is
  read with that qualification.

The review's findings 5 and 6 are against spec 010's timeline, not this section, and are answered in
T046 and T071.

---

## B. `fleet_events_since(seq)`: not built

**Decided by the owner on 2026-11-14** (T005, `docs/superpowers/plans/2026-11-14-road-to-standard.md`):
"Not built; the existing reads serve the relaunch case."

What serves it: `thread_events(thread_id, limit)` (`commands.rs:5161`, capped at 5000) returns a stored
Thread's events, and `threads_recent` (`:4512`) lists stored Threads. T046 loads a stored Thread's track
through `thread_events` once per Thread, while the Graph surface is open.

**Corrected after review round 1, finding 5.** This section said a Thread whose events reach the cap
"keeps the gap mark that says the track does not begin at its start". That described the wrong
omission: `read_thread_events` (`crates/block-engine/src/store.rs`) reads `ORDER BY rowid ASC LIMIT`, so
a capped answer is the Thread's first 5,000 events and what is missing is its end. Such a Thread's
track carries an end mark that says its later events were not loaded (spec US5.6, T046), and no gap
mark. The read is kept rather than turned to the newest 5,000: the same function serves the Thread
panel through the store's `openThread` and the handoff packet through `thread_events_counted`, which
names what it left out of the record as a count of rows after the first ones, so reversing it would
change what two readers already say. It is not a schema change, which is why it would not need this
gate; it is a change to what other readers are shown, which is why it is not made here.

What the command would have added: one ordered cursor across Threads, and no 5000 cap. **What would
reopen this:** a measured case where the per-Thread reads are the bottleneck of opening the Graph
surface, or a
Thread whose recorded track is cut by the cap often enough that the end mark is the common case. Either
reopening starts with a plan in this section and its review, and asks first whether a cursor needs a
column or an index in `block-engine`'s schema, which is a second gated change.

`fleet_graph` is retired rather than deferred: the graph is a pure function of the events the window
holds, and a host copy would be a second list of the same thing.

---

## C. A route to seed 200 Threads for the scale measurement (T049), only if none exists

T049 reads `tests/e2e/fixture.ts` and `tests/e2e/ipc.ts` first. If the harness can already put Threads
into a window, nothing here applies. If the only route is a new host command or an e2e-only hook, T049
stops, is recorded as not done, and this section is written: the command's name, that it is compiled
only under the `e2e` feature (`crates/tervin-app/tests/e2e_feature_off_by_default.rs` holds that the
feature is off by default), what it writes, and that it cannot be reached from a release build. It then
goes to review like section A.
