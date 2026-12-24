# Plan: what the Ledger records, and what gated it (#195, #304, #306, #226, #313, #307, #303)

Branch `fix-ledger-recording`, cut from `origin/v3-p4-models` at `63940074`. Every section touches
the ledger's seal, the audit table or the origin join that decides a Run's gate and actor, so this
plan and its review come before code. The earlier attempt on `fix-ledger-approval-issues`
(`specs/fix-ledger-approval-issues/plan.md`, `review-round1..3.md`) is the starting point: its
#195 design reached round 3 with the stored-word approach accepted and three reader findings
standing; its #226 design had the removal of the text lookup accepted and stood on the origin
join's races, filed as #306. This plan answers those findings where it can; #306 and #307 are
taken out (sections B and C2), and A (#195, #304) after its third round.

**Summary of the data question.** No section reseals a row, changes `Run::canonical`'s arrangement
or changes a column. Section A would have changed a verification answer only for a row that stores a word
this build does not know or a timestamp or exit code a re-rendering would change (see A's
"Verification, said plainly"). C1 changes what *new* Runs say about their gate. No migration;
`SCHEMA_VERSION` unchanged. A is taken out, so this branch changes no verification answer.

The branch lands one commit: C1 (#226 with #313). A (#195 with #304) is taken out after round 3,
#306 after round 1 (section B), #307 after round 2 (section C2), and #303 is not in this branch
(section D).

## After round 3 (2026-12-09)

`review-round3.md`: NO-GO for A, the third and last round, so **A is taken out** and no code from
it lands. Standing findings: P1, a separator in a stored timestamp verifies `Intact`, because the
separator check reads the decoded `Run` while the seal is recomputed over the stored text; P1,
`SealedRun` carries the timestamps twice (decoded and `stored_times`), so `verify` accepts an
in-memory edit of `started_at` that it used to report `Broken`; P2, a copied trace and the
disclosure serialise the decoded instant and drop the stored text, so a respelled row verifies
from the copy and an unparseable one shows the time of the read; P2, an `i64` exit code past
JavaScript's safe range is rounded in the window. Each answer needs the stored timestamp text
carried as the row's one value through the trace, the disclosure and IPC, which is a change to
those formats rather than to the reader. The issues get the findings.

## After round 2 (2026-12-09)

`review-round2.md`: GO for C1, B and D; NO-GO for A and C2.

- **A, revised for round 3, the last.** P1 (round 1's stored-form check reported a row sealed over
  a `Z` timestamp as edited, overrode an `Unsealable` answer, and could not tell an unparseable
  year-10000 timestamp Tervin wrote from an edit): the check is removed. Instead **verification
  seals over the stored text** of the two timestamps (item 6), and `Run.exit_code` is widened to the
  column's `i64` so no exit code is narrowed. Every column `verify` hashes is then the stored value,
  so a respelling is `Broken`, a row sealed over any spelling verifies, and the separator check
  keeps its place after the sequence and link. P1 (a NULL optional column changed to `''` on a row
  sealed over an unknown word now verifies): that is the seal format's own blind spot, which every
  row already has; stated under "Verification, said plainly" rather than hidden by a substitute.
  P2 (a copied trace drops an exit code past `i32`): the widened field carries it into the window,
  the trace and its JSON. P2 (`AGENT_NAMES["__proto__"]`): own-key lookup, tested. P3s: the
  discriminating tests below, spec 011's Usage row, and the MCP `failed_only` lead.
- **C1, GO.** Its P3s are applied: the regression test covers `unanswered` (a timed-out hold) as
  well as `allowed` and `denied`; the architecture names the moment "a pane's Block closing"; the
  last "second key" wording is gone.
- **C2 (#307) is taken out.** Both P1s are the origin join's (#306): a dispatch whose Block starts
  outside the window or whose origin was evicted would be named the person; and a socket command
  sealed before its origin is filed leaves that origin for the person's identical line, which C2's
  claim on a tagged pane would then take, with the tool's name and decision. Naming the actor of a
  tagged pane's Block needs that join fixed, or an unresolved-actor representation. No code; the
  issue gets the findings.

## After round 1 (2026-12-09)

`review-round1.md`: NO-GO for A, B and C; GO for D. Revised for round 2:

- **A.** P1 (a column decoding normalises, a `Z` timestamp or an exit code past `i32`, would let an
  edit verify once the gate is kept as stored): the reader now names any column whose stored text
  is not the form `append_run` writes, and `verify` reports that row `Broken` before recomputing
  the seal (item 6 below). P2 (a named `human` drawn as You; unknown actors in "Not you"): an
  unrecognised actor now serialises in `MoveActor::Unknown`'s house form, `{"kind":
  "unrecognised", "stored_kind", "stored_name"}`, so no reader can take it for a known kind, and
  "Not you" excludes it. P2 (three gate readers): the Runs tooltip has its own unknown sentence,
  Usage's sentence saying an unknown word counts as Observed is removed, and `Decisions.tsx`
  indexes its icon table only after `isKnownGate`, an own-key check, so `__proto__` draws the
  neutral icon. P3s applied: the discriminating fixtures, the MCP `failed_only` description, and
  the reader tests listed under A's tests.
- **B (#306) is taken out.** Each P1 asks for more mechanism than the branch should add: a
  per-pane ordering boundary shared by concurrent socket handlers and the writes, a dispatch
  identity carried through `pty_write` from the step runner (an IPC change) and retired on
  cancellation, and an approval's origin owned by the resolver that consumed the request. Its
  accepted half (claiming on the ordered finish path) has no test that can fail without the Tauri
  runtime, and alone it does not close the issue. No code; the issue gets the findings.
- **C** is split. C1 (#226, #313) is the text lookup's removal alone, which round 1 found fixes the
  stale-allow and stale-denial cases; the claim keeps refusing a Block with a Thread and the actor
  is unchanged, so no Block gains a claim or a name. C2 (#307) is the actor change, now stated
  against the origin join as it stands (B out).

## A. Taken out after round 3: a stored word this build does not know is kept, sealed over as stored, and drawn as unreadable (#195, #304)

Kept as the design the three rounds reviewed. None of it is in the branch; see "After round 3".

**Today.** `run_from_row` decodes an unknown `gate` as `Gate::Observed`, an unknown `outcome` as
`Outcome::Unobserved`, and an unknown actor kind as `Actor::External { tool: "<kind>: <name>" }`.
`verify` recomputes each seal from the decoded `Run`, so (1) a row sealed over such a word (a newer
build's, written while this process had the file open) verifies `Broken`, "changed since it was
written", and (2) a row sealed over `observed` / `unobserved` / an external tool whose stored word
was later changed to an unknown one verifies `Intact`, the substitution hiding the edit. Every
reader then draws the substitute as a known answer ("Observed, not gated", "Ended, unobserved",
"outside").

**Change, `block-engine/src/run.rs` and `store.rs`.**
1. `Gate::Unrecognised(String)`, `Outcome::Unrecognised(String)`, and
   `Actor::Unrecognised { kind: String, name: String }`, each holding the stored bytes. `Gate` and
   `Outcome` stop being `Copy` (`Clone` stays). `Gate::as_str(&self) -> &str`,
   `Outcome::as_str(&self) -> &str` and `Actor::kind(&self) -> &str` return the stored word for the
   new arm, so `Run::canonical` seals over exactly what is stored and verification checks the
   stored bytes. `Gate::was_enforceable` is false for it; readers that need "not known" match the
   arm (below).
2. `run_from_row`: `Gate::parse(&gate).unwrap_or(Gate::Unrecognised(gate))`, the same for the
   outcome; `Actor::from_columns` returns `Unrecognised` for an unknown kind, and also for `human`
   with a non-empty name (today it drops the name, which seals different bytes than are stored;
   Tervin never writes one).
3. `Run::refused_cause` refuses a Run carrying any `Unrecognised` arm
   (`RefusedCause::Unrecognised(field)`), so `append_run` never stores one: only a reader produces
   them.
4. `field_carrying_the_separator` also checks the gate, the outcome and the actor kind, since they
   are now free text when unrecognised (a known word never holds a NUL, so no existing answer
   moves). A stored word with a NUL is `Unsealable`, like any other field.
5. Serde: a known value serialises exactly as today. An unknown gate or outcome serialises as
   **its stored word** (hand-written, three lines each), and reads back as `Unrecognised` for any
   word that is not known. An unknown actor is a derived variant in `MoveActor::Unknown`'s form,
   `{"kind": "unrecognised", "stored_kind": .., "stored_name": ..}`, so the stored bytes are in the
   JSON and no reader can take the object for one of the four kinds. Every JSON copy of a row (the
   window, the trace's JSON fence) carries the bytes it was sealed over.
6. **Verification hashes what is stored** (rounds 1 and 2). Decoding a timestamp normalises it
   (`Z` and `+00:00` are one instant; an unparseable one becomes the current time), so the reader
   keeps the two stored timestamp strings on `SealedRun` (`stored_times`, not serialised) and
   `verify` seals over them through `Run::canonical_at`, the same encoding with the timestamps
   given as text. A row Tervin wrote stores exactly `to_rfc3339()`, so its bytes are unchanged.
   `Run.exit_code` becomes `Option<i64>`, the column's type: today a stored value past `i32` reads
   back as none. With both, every field `verify` hashes is the stored value (strings were already
   verbatim; gate, outcome and actor by items 1 and 2). The checks keep their order: sequence,
   link, separator, then the seal.

**Readers, each saying the word is one this build cannot read, never a known answer.**
- `disclosure::run_row` (MCP and `ctl`): the stored words as they are; `"was_enforceable": null`
  for an unrecognised gate (today it could only be `false`), and `"unreadable": [..]` naming the
  columns (`gate`, `outcome`, `actor`) this build could not read, present only when non-empty, so
  every existing row's JSON is unchanged.
- `mcp_server.rs` `went_wrong`: an unrecognised outcome counts as not `ok` (it is not known to have
  succeeded), unchanged in effect.
- `work.rs` `render_run_trace_markdown`: for an unrecognised gate the prose line reads
  `Gate: a word this build cannot read (the record below carries it as stored). Enforceable: not
  known.`, and the same form for the outcome. **The stored word is never interpolated into the
  Markdown prose**; it appears only inside the JSON fence, which serde already escapes. That
  answers round 3's P2 (a stored word carrying a blank line and a heading) without an escaper.
- `ui/src/lib/api.ts`: `SealedRun.gate` and `.outcome` are typed `string` where they come from the
  host, with `isKnownGate`, `isKnownOutcome` and `knownActor` narrowing them; `gateLabel(gate)`
  and `outcomeLabel(outcome)` return the known label, or **`Unreadable gate “<word>”`** /
  **`Unreadable outcome “<word>”`** as visible text. So a stored `Observed` (capital O) is drawn
  `Unreadable gate “Observed”`, never as the known label, and an empty stored word is drawn
  `Unreadable gate “”` rather than a blank cell (round 3's P1). Every `Record<LedgerGate, …>` is
  indexed only after narrowing; typing the field as `string` makes the compiler find every site.
- `useLedger.ts`: the gate cell's `stoppable` gets an arm for an unknown word (word
  `Unreadable gate “<word>”`, tone muted, why "This row records a gate this build of Tervin cannot
  read, so whether anything could stop it is not known."); `whoRan` gets an `unrecognised` arm
  (the stored kind and name, role "unreadable", why "This row names an actor this build of Tervin
  cannot read, shown as stored."); "You" keeps only `human` and "Not you" excludes `unrecognised`
  (an unreadable actor is not known to be someone else); an unknown outcome's words are
  `outcomeLabel`, muted, never "exit", "no result reported" or a known label.
- `useRuns.ts` / `Runs.tsx`: the list's gate and outcome cells use the two labels; the observation
  icon comes from the known value (`gate === "observed"`), not from comparing label text; the
  list's tooltip and the trace's sentence for an unknown gate are "Tervin cannot read which gate
  this row records." (not "This was not an enforceable gate." / "No gate was asked."); an
  unrecognised actor reads `Unreadable actor “<kind>” “<name>”`.
- `useUsage.ts`: the five gate rows are unchanged; a sixth row, "A gate this build cannot read",
  is drawn only when its count is non-zero, so the rows sum to the read. The sentence saying an
  unknown word is read as Observed (`usage.gates.unknown`) is removed, since it is no longer true.
- `Decisions.tsx`: the icon table is typed `Record<LedgerGate, …>` and read only after
  `isKnownGate` (an own-key check), so `__proto__` or any unknown word draws the neutral icon.
- MCP `tervin_recent_runs`' `failed_only` description adds "or with an outcome this build cannot
  read", which `went_wrong` already includes.

**Verification, said plainly.** An answer changes for an existing file **only** where a row stores
a gate, outcome or actor word this build does not know (or a `human` row with a name), a timestamp
whose text differs from its re-rendering (a `Z`, or one the parser cannot read, such as year
10000, which `append_run` writes and today verifies `Broken` because the reader substitutes the
current time), or an exit code past `i32`; in every case the answer becomes the one the stored
bytes give: a row sealed over what it stores verifies, and a row whose stored text was changed is
`Broken`. **What the seal cannot see stays unseen, now for these rows as for every other.** The
canonical form encodes an absent optional field and an empty one alike (`parent_id`, `repo_root`,
`worktree`, `branch`, `thread_id`, `block_id`, `cost`), so a NULL changed to `''` is invisible to
any seal ever written. A row sealed over `future_gate` with such an edit used to read `Broken`
only because its gate was substituted, which was the wrong answer for the unedited row too; it now
reads `Intact`, exactly as a known-word row with that edit always has. Closing that needs a new
seal format that marks presence, which changes every row's bytes and is not in this branch.
Otherwise: a row sealed over that word is now checked like any other (was
`Broken`); a row whose stored word was changed after sealing is now `Broken` at that row (was
`Intact` when the substitute equalled the original). Tervin writes only known words, so no ledger
Tervin wrote alone changes answer, and the committed schema-1 fixture still verifies. With #304 in
the same branch the earlier plan's caveat (a row with an unknown gate *and* outcome still
mismatches) no longer holds.

**Tests.** `block-engine`, real files: one row sealed over `future_gate`, `paused` and actor
`("scheduler", "nightly")` reads back as stored and verifies intact (today `Broken`); a row sealed
over `observed`, one over `unobserved`, and one over `External { tool: "scheduler: nightly" }`
each verify intact, then with the stored word changed to `future_gate`, `paused`, and
`("scheduler", "nightly")` respectively each verify `Broken` (today all three `Intact`); a row
sealed over `future_gate` with `started_at` respelled `Z`, and one with a NULL exit code changed
to `2147483648`, verify `Broken` (and the exit code reads back as stored); a row sealed over the
`Z` spelling verifies intact (today `Broken`); a row `append_run` wrote in year 10000 verifies
intact (today `Broken`); a NUL in the intent beside a respelled timestamp is still `Unsealable`
naming `intent`; a NUL in a stored gate is `Unsealable` naming `gate`; `append_run` refuses each `Unrecognised` arm. `run.rs`: `from_columns` keeps `("human",
"nightly")`, `("scheduler", "nightly")` and `("robot", "")` as stored; gate and outcome words
round-trip through serde (including `Observed` and `""`). `tervin-app`: `run_row` (`null` and
`unreadable` for unknown words; known `false` and no `unreadable` otherwise) and the trace Markdown
for a gate word carrying `\n\n# Injected heading` (no Markdown line starts with it). Vitest: the
Ledger draws `Observed`, `""` and `__proto__` gates as `Unreadable gate “…”` and an agent
runtime id `__proto__` as itself, an unknown outcome
without exit/known words, a named `human` not as You and in neither actor filter; Runs' list and
trace for gate `Observed` and outcome `paused` (no Eye icon, the unknown tooltip and sentence);
Usage's sixth row and no "read as Observed" copy. The five-key `GATE_LABEL` and `OUTCOME_LABEL`
assertions stay. The old test that an unknown actor reads as `External` is rewritten to the new
claim.

One commit for #195 and #304: they are one change to one decoder and one set of readers, and
splitting the three columns would leave a commit whose verification still substitutes in two.

## B. Taken out after round 1: the origin join (#306)

Round 1's three P1s each need new mechanism (above). Nothing here changes the origin join; the
issue gets a comment with the findings that stood and the accepted half. C is written against the
join as it stands.

## C1. No gate is found by text (#226, #313)

**Today.** For a Block with a Thread, `gate_of` asks `Store::gate_for(thread, command)`, the newest
`decided` row for that Thread and text, of any age. A managed agent's commands never reach
`record_block` (#303), so the only Blocks with a Thread that do are a pane's, from a pane spawned
with `SpawnRequest.thread_id`, and every decision the lookup finds was made for another call.

**Change.** `gate_of` reads only the claimed origin's decision id. `Store::gate_for` is deleted;
`gate_recorded_as` keeps its one reader, `gate_of_decision`. Nothing else moves: `claim` still
refuses a Block with a Thread, and `actor_of` is unchanged, so no Block gains a claim, a decision
or a name; a Block with a Thread now always reads `ungated`.

**Inputs treated differently.** A pane Block with a Thread whose text matches an earlier decision
in that Thread: was `enforced_allow` / `enforced_deny`, now `ungated`. Nothing else.

**Data.** Existing rows untouched; no verification answer changes.

**Docs and tests.** `ledger.rs` header and `gate_of`; `origin.rs`'s two mentions; `store.rs`'s
`gate_of_decision` and `gate_recorded_as` comments; `docs/ARCHITECTURE.md` "An under-claim is still
a false sentence", retitled, with a paragraph on the removed key. Tests: `ledger.rs`, real `Store`:
an `allowed` and, separately, a `denied` decision for `make deploy` in Thread `T`, then a pane
Block of `make deploy` in `T`, each read `ungated` (today the decision). The ledger test that
pinned the lookup (`a_gate_that_was_recorded_is_the_gate_the_run_reports`) and its held-row twin
are removed; `block-engine`'s held-row test keeps its `gate_of_decision(held) == None` assertion.

## C2. Taken out after round 2: a pane's Thread names its commands' actor (#307)

The design (claim Thread-tagged pane Blocks like any other, and name an unclaimed one the person)
was NO-GO in rounds 1 and 2 on the origin join's own defects (#306), above. No code; the issue gets
the findings. C1 leaves the actor of a tagged pane's Block as it is (the Thread's agent).

## D. Not in this branch: #303 (a managed agent's commands are recorded)

Recording an agent Block's Run with the gate of its own call needs the host's call id at both ends:
on `ArbiterRequest` (from the Claude hook's and `can_use_tool`'s `tool_use_id`, ACP's
`toolCallId`, Codex's item id, Muse's), written into a new `audit` column (a schema change and a
version bump), and on `EventPayload::CommandStarted` from every normaliser (Claude stream and
transcript, Codex, Muse, ACP, handoff) through `agent_blocks` to a new ledger moment. That is the
event vocabulary, four adapters, the audit schema and the ledger at once, with its own review; it
is not attempted here and its issue gets a comment mapping the plumbing. Section C keeps the
ledger correct meanwhile: with no text lookup, nothing can lend a decision to an agent's call.

Round 1's P3 for D, for whoever takes #303 up: a host call id is scoped to its runtime session or
Thread, not global; a call with no id (Muse's approval `item_id` is optional) is recorded unmatched
(`ungated`) rather than matched by text; and the actor comes from the event, not from the Thread
alone: Muse's `userShell` item emits `CommandStarted` for a command the person ran, and a recorder
that named every managed `CommandStarted` the agent's would repeat #307.
