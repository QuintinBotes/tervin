# 028 stage 1: Tervin owns a prepared packet

Written 2026-11-07 for adversarial review before code, as CLAUDE.md requires for a change to the IPC
surface (`thread_handoff`'s response) and the shared event vocabulary (`handoff.received`). It builds
`specs/028-handoff-packet/redesign.md` revisions R2.2 and R2.4 and the response fields of §4, on the
interface `docs/superpowers/plans/2026-11-07-prompt-identity.md` built. Stage 2 (`thread_handoff_send`)
reads what this stage stores; nothing here sends anything.

## Facts it rests on (checked in the tree at `02ec2c5`)

- `thread_handoff` (`commands.rs:4950`) reads up to 50,000 events, builds `ContextBundle::from_events`,
  and returns `{prompt, summary, bundle}`. Nothing is kept host-side.
- A Thread's *runtime* leaves `AppState.threads` when it stops (`work.rs:1485`, `:1532`), and a stopped
  Thread is the ordinary one to hand off, so "the Thread is removed" means its record is deleted:
  `thread_forget` (`commands.rs:4276`, `Store::forget_thread`), `threads_forget_all`
  (`Store::forget_all_threads`), and the retention prune (`tasks.rs:prune_history` →
  `Store::prune_events`, which deletes `threads` rows with no events left).
- `fit` is not built. Truncation happens in four places outside it: `absorb_briefing` cuts a carried
  briefing to `CARRIED_BRIEFING` (4,000) while its omission says "included whole"; `to_prompt` cuts the
  last message to 2,000 characters and each excerpt to 8 lines, neither named; `from_events` caps
  lists at `MAX_ITEMS` and names each.
- A well-formed briefing's own `## The briefing this Thread began with` is dropped by
  `absorb_briefing` on the next hop (R2.4).
- `getrandom 0.3.4` is already in `Cargo.lock` (through `uuid`); `sha2 0.11` is a `tervin-app`
  dependency. `uuid::new_v4` carries 122 random bits, not 128.
- The webview's event type is `{ type: string } & Record<string, unknown>` (`api.ts:920`); the kinds
  are listed by hand in `ui/src/lib/severity.test.ts` (`EVERY_KIND`).

## The change

### agent-runtime `handoff.rs`

1. Constants, each with its reason: `PACKET_CEILING_TOKENS = 2_000` and `CHARS_PER_TOKEN = 4` (spec
   US1, Decision 3); `MAX_CARRIED_BRIEFING = 8_000` replaces `CARRIED_BRIEFING` (R2.4: one ceiling's
   worth of history, refused rather than cut).
2. `ContextBundle` gains `cut: Vec<String>`, `tokens_estimate: usize`, `over_ceiling_by: Option<usize>`,
   all `#[serde(default)]` so a stored bundle still reads.
3. `pub fn fit(&mut self)`: render, estimate `ceil(chars / 4)`, and while over the ceiling apply the
   next cut, re-rendering after each, pushing the same words to `cut` and to `omissions`:
   1. excerpts of every command but the last three that exited non-zero: "excerpts of N commands";
   2. commands beyond the last six: "N earlier commands", replacing the entry `from_events` wrote so N
      counts every command not rendered;
   3. files beyond six: "N further files", replacing the `MAX_ITEMS` entry the same way;
   4. the last message to 1,000 characters: "the last message, cut at 1,000 characters";
   5. the task to 1,200 characters: "the task, cut at 1,200 characters; the Thread's first prompt holds
      the rest".
   The spec's cut 3 (the carried briefing to 2,000) is removed by R2.4: the carried briefing,
   refusals, tests and `## Not included` are never cut. Then `tokens_estimate` is set from the final
   render and `over_ceiling_by = Some(est - 2_000)` when still over.
4. No truncation outside `fit` that is not named: the last message renders whole (cut 4 is its bound);
   `from_events` stores an excerpt already bounded to 8 lines as well as 600 characters and sets the
   existing "only excerpts are included" omission when either bound bit.
5. `absorb_briefing` never truncates. A well-formed hop's own carried section is carried forward into
   `carried_briefing` (appended after any already held, separated by a rule line). An edited briefing
   is kept whole as now, with the omission's wording unchanged and now true.
6. `pub fn carried_len(&self) -> usize`, the character count of `carried_briefing`, for the host's
   refusal.

### tervin-core `events.rs`

7. `EventPayload::HandoffReceived { prompt_event_id: EventId, edited: bool, snapshot_built_at:
   Timestamp }`, kind `handoff.received`, not notable, announcing no state. Stage 2 is its only writer;
   this stage adds the variant so stage 2's IPC change is one command and not a vocabulary change too.
   No source that writes events today can produce it (redesign R2.1, re-checked: adapters' normalisers,
   pane observation and transcripts map onto fixed variants that do not include it).

### tervin-app

8. New module `handoff_snapshots.rs`: `Snapshot { id, from_thread, built_at, text, sha256 }` and
   `Snapshots(Mutex<VecDeque<Snapshot>>)`, `MAX_SNAPSHOTS = 8` (one per Thread a person might have
   prepared and not sent in a session, bounded so a window left open cannot grow it). `insert` evicts
   the oldest past eight; `take(id)` removes and returns; `put_back(snapshot)` re-inserts (stage 2,
   NotSent only); `forget(thread)` and `forget_all()`; `retain_existing(store)` for the prune.
   The id is 16 bytes from `getrandom::fill`, lowercase hex (32 characters): 128 bits from the
   operating system's generator. `getrandom` becomes a direct dependency at the version already locked.
9. `AppState.handoff_snapshots: Snapshots`.
10. `pub fn prepare_handoff(store, snapshots, id) -> Result<HandoffResponse>`, the body of
    `thread_handoff` (which calls it inside `blocking`), doing everything under the snapshots lock:
    read the events; none → `no_events` and nothing inserted; build; `carried_len() >
    MAX_CARRIED_BRIEFING` → `carried_too_long` with R2.4's sentence ("The earlier handoffs carried here
    are N characters, more than a packet holds. Nothing was sent; start the next agent from the task,
    or attach the earlier packet as a file.") and nothing inserted; `fit`; render; insert the snapshot
    (`sha256` of the prompt's UTF-8 bytes, `built_at` now). The response gains `snapshot_id`, `cut`,
    `tokens_estimate`, `over_ceiling_by`; nothing is removed.
11. The three removal paths take the same lock around the store delete: `thread_forget` →
    `forget(id)`; `threads_forget_all` → `forget_all()`; `prune_history` gains the snapshots and calls
    `retain_existing` (drop any whose `from_thread` has no `threads` row). Because `prepare_handoff`
    holds the lock from its read to its insert, a forget either finishes before the read (no events,
    nothing inserted) or starts after the insert (and removes it). One lock, so no window.

### ui

12. `api.ts`: `ContextBundle` gains `cut`, `tokens_estimate`, `over_ceiling_by`; `HandoffResponse` gains
    `snapshot_id`, `cut`, `tokens_estimate`, `over_ceiling_by`. `severity.test.ts`'s `EVERY_KIND` gains
    `handoff.received`. The composer flow that uses `thread_handoff` today is unchanged; stage 4 replaces
    it with the modal.

## Tests, written first, against the real thing

- `handoff.rs`: `a_packet_over_the_ceiling_is_cut_in_the_named_order_and_says_what_it_cut` (forty
  commands with 600-character excerpts, the last two exiting 1, two refusals, a 3,000-character last
  message: at most 8,000 characters, the cuts named in order with the right counts, both refusals and
  both failing excerpts kept); `a_packet_under_the_ceiling_is_not_cut`;
  `a_packet_still_over_after_every_cut_says_by_how_much` (a carried history near the limit: prompt
  produced, `over_ceiling_by` set, carried text whole); `a_carried_briefing_is_never_truncated`;
  `a_nested_carried_briefing_survives_a_well_formed_hop`; `the_last_message_is_not_cut_outside_fit`.
- `crates/tervin-app/tests/handoff_snapshots.rs` (a real `Store` in a temp dir, driving
  `prepare_handoff` and `Snapshots`, which the header says rather than the `#[tauri::command]`s):
  `a_snapshot_id_is_128_random_bits_and_never_repeats` (32 hex characters; 10,000 ids distinct);
  `a_snapshot_is_taken_once`; `a_ninth_snapshot_evicts_the_oldest`;
  `forgetting_a_thread_removes_its_snapshots` (and leaves another Thread's);
  `preparing_a_forgotten_thread_inserts_nothing`; `a_pruned_thread_loses_its_snapshots`;
  `an_oversized_carried_history_is_refused_and_nothing_is_kept`;
  `the_estimate_in_the_response_is_the_one_the_prompt_was_cut_against`; a forget racing a prepare on
  threads, many rounds, never leaves a snapshot of a forgotten Thread (holds the outcome; the guarantee
  is the shared lock).
- `events.rs`: `handoff.received` round-trips through serde and `kind()`.

## Not in this stage

`## Packet`, versions, `TestLine`/`Observer`, the ask of next and `## Left out` (US1/US2 beyond the
response fields); sending; the receipt's writer; read-back; the modal.

## Rollback

Additive: new fields default, a new variant, a new module, one more lock. Reverting the commit restores
today's behaviour; a stored bundle with the new fields reads under the old code because serde ignores
unknown fields.

## Review (2026-11-07, adversarial, Codex): no-go, and the amendments

1. **Every prune goes through the snapshots.** `history_set_retention` (`commands.rs:5140`) calls
   `prune_events` directly, beside `tasks::prune_history` at startup (`state.rs:1155`). Both call one
   `Snapshots::prune(store, days)`, which holds the lock, prunes, and drops snapshots whose Thread has
   no `threads` row left. No caller of `prune_events` remains outside it.
2. **A Thread exists by its row, checked under the lock.** A forgotten Thread whose agent is still
   running keeps appending events (`commands.rs:4809`), so a non-empty read does not prove the record
   survived. `prepare_handoff` requires `thread_exists` and a non-empty read, both under the lock, and
   refuses `no_events` otherwise. A running Thread forgotten and then re-recorded by its pump is a
   pre-existing defect (forget does not stop recording) and goes to the Tervin feedback file, not into
   this stage. `upsert_thread`'s `INSERT OR REPLACE` cannot delete events (`events` has no foreign key
   to `threads`, `store.rs:352`), and a resumed pane conversation reusing its Thread (`pane_agents.rs:298`)
   is the same Thread, so neither invalidates a snapshot.
3. **Integration scope.** The exhaustive match in `disclosure.rs:404` gains the variant; the TS
   fixtures in `threadpanel.briefing.dom.test.tsx` and `threadpanel.handoff.dom.test.tsx` gain the new
   response fields; `docs/ARCHITECTURE.md` names `handoff_snapshots.rs` and any event count the docs
   tests read is moved in the same commit.
4. **Every loss is reported in `cut`, not only fit's.** The `from_events` caps (tests, files,
   problems, refusals, commands at `MAX_ITEMS`) push their entry to `cut` as well as `omissions`, so
   `cut` is the full list of what was left out of the record, in the order it was applied; fit's
   replacements ("N earlier commands", "N further files") replace the entry in both. A Thread longer
   than the 50,000-event read is no longer silent: the read asks for 50,001 and, if it gets them, names
   "events after the first 50,000; this packet was built from the oldest" in both lists.
5. **The excerpt count is recomputed at the end.** `fit` tracks which commands lost an excerpt to cut
   1, keeps that in step when cut 2 drops commands, and writes "excerpts of M commands" with M counted
   over the commands still rendered.
6. **`getrandom` 0.3.4 is Tauri's, not uuid's** (uuid locks 0.4.3); the direct dependency pins 0.3.4,
   which is already compiled. An evicted snapshot is gone, and stage 2 refuses its send with a sentence
   saying the packet expired and must be prepared again.

## Confirming review (Codex): five closed, two answered here

Closed: retention routing, Thread existence by row, integration scope, the excerpt count, getrandom.
**New P1, the prune race**, answered: `Store::prune_events_reporting` returns the Thread ids its own
transaction deleted and `HandoffSnapshots::prune` invalidates those, so a row a running pump writes
back afterwards cannot revive a packet (`a_pruned_thread_loses_its_snapshots_even_if_its_row_comes_back`).
**P2, the 50,001 probe**, answered without one: `prepare_handoff` reads with `thread_events_read`, which
reports stored rows read, and `Store::thread_event_count`; any shortfall is named, saying whether rows
were unreadable, past the 50,000 read, or recorded while the packet was built.

## Built (2026-11-07)

As planned with the amendments above. Tests: `handoff.rs` (the cut order and counts, under and still
over the ceiling, the carried history never cut and carried forward, the last message and the excerpt
line bound), `crates/tervin-app/tests/handoff_snapshots.rs` (ten, against a real store, including a
forget racing a prepare over 200 rounds, which holds the outcome while the guarantee is the lock), and
`events.rs`'s receipt round trip.

## Review of the built change (Codex): no-go, seven findings, all fixed

1. The excerpts line was finalised after the last measurement and could add two characters past the
   ceiling: it is now written with its real count when cut 1 applies and recounted when cut 2 drops
   commands, so it only shrinks (`a_packet_cut_to_fit_is_never_over_the_ceiling_while_a_cut_remains`).
2. The eight-line excerpt bound was named in `omissions` but not `cut`: it is in both.
3. Two carried-history headings lost the second: `H_CARRIED` joins the headings whose duplication
   sends the whole briefing down the carried path (`two_carried_histories_in_one_briefing_are_carried_whole_not_half`).
4. A line with two backslashes before `## ` lost one per hop: escape and unescape share
   `reads_as_heading`, which sees through any run of backslashes
   (`a_heading_behind_backslashes_survives_two_hops_unchanged`).
5. Carrying many briefings copied the growing history each time: `carry` stops appending once the
   history is over the limit, which the host refuses anyway.
6. One shortfall sentence could blame the 50,000 read for an event recorded during preparation: it
   now names both.
7. `docs/AGENTS.md` said a packet is used up by its send, which is stage 2's; the sentence now says
   only what is true today. The prune test is documented as holding the outcome, and
   `the_prune_names_the_threads_its_own_transaction_deleted` holds the mechanism.

## Confirming review (Codex): five closed, four more answered

- The ceiling test now sweeps by one character across the edge and asserts it reached a packet that
  cut 1 alone brought within 30 characters of the ceiling, the case a late line would have tipped over.
- `carry` checks bytes before counting characters, so it only ever counts a bounded string.
- `reads_as_heading` strips whitespace and backslashes together, so `\ \\## x` round-trips; the test's
  lines include it and an indented escaped heading.
- `a_pruned_thread_loses_its_snapshots_even_while_its_pump_writes_the_row_back` races a thread
  upserting the row against the prune, 100 rounds. With invalidation switched to "which rows are gone
  now" it failed ("a pruned Thread's packet survived"); with the transaction's ids it passes.

## Verified (2026-11-07)

On the whole tree: `cargo fmt --all --check` clean; `cargo clippy --workspace --all-targets` clean;
`pnpm exec vitest run --maxWorkers=4` 5331 passed (5331); `pnpm lint` and `pnpm typecheck` clean;
`cargo test --workspace --no-fail-fast` 2405 passed, 1 failed. The failure,
`codex_app_server::a_child_that_dies_mid_turn_fails_the_thread_with_its_last_error_line` ("codex
app-server exited (exit status: 3)" where the test expects the child's last error line), is recorded
as load: the load average was 55 to 77, it passed 5 of 5 alone and its file passed 26 of 26 alone, and
this stage does not touch `crates/agent-runtime/src/codex`. It is still a finding: under load the exit
can be handled before the last stderr line is read, and the reason a person sees loses its cause
(`docs/superpowers/feedback/2026-11-tervin.md`, 5).

## Muse's review of `2797edb`: GO for stage 2, two conditions, both met

- Events recorded between the count and the insert were unnamed: the page and the count now come
  from one hold of the connection (`Store::thread_events_counted`), so the packet names exactly what
  it left out of the record as it stood when it was read.
- `cut` claimed to be everything left out: reasoning passages are in it now, and its documentation
  says it covers this Thread's recorded events and not the standing statements (scrollback, earlier
  hops) that `## Not included` also makes.
- `put_back` is stage 2's (`docs/superpowers/plans/2026-11-07-028-stage2-send.md`).
- The id test is renamed to what it proves; `every_cut_applies_in_its_order_when_the_never_cut_parts_fill_the_packet`
  exercises all five cuts and their counts.

Verified with the app-server fix beside it on the whole tree: fmt, clippy, lint and typecheck clean;
vitest 5331 passed; cargo test 2408 passed, 1 failed: `shutdown_wait::acp_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes`,
recorded as load (load average about 55; 5 of 5 alone and its file 5 of 5; this change does not
touch it; feedback file, entry 6).
