# Plan: the Ledger, approvals and audit (#153, #154, #155, #195, #208, #210, #226, #236)

Branch `fix-ledger-approval-issues`, cut from `origin/v3-p4-models` at `1f91b072`. Every issue
here touches a protected surface (the rules engine's approvals, the audit table, the ledger's
seal or its SQLite schema), so this plan and its review come before code. Each section says what
changes, which inputs are now treated differently, and whether a sealed row's bytes or a
verification answer changes for data already on disk.

**Summary of the data question.** No section reseals a row or changes `Run::canonical`'s
arrangement. #226 changes what *new* Runs say about their gate and actor. #195 changes a
verification answer only for a file that stores a gate word this build does not know, in each
direction to the true one (see its section). Nothing else changes a verification answer.

## After round 1 (2026-11-20)

`review-round1.md`: GO for #154, #208 and #153, whose P3s are applied below as worded; NO-GO for
#226, #210 and #195, revised below for round 2; NO-GO for #236 and #155, taken out (see "Taken out
after round 1"), with a comment on each issue. #208 reproduced before any change: two processes
appending 400 runs each to one file, the second failed with `UNIQUE constraint failed: runs.seq`.

## After round 2 (2026-11-20)

`review-round2.md`: GO for #154, #208 and #153 again (their P3s are applied: the architecture
sentence is written, the once-only copy stops at what the host knows, the sheet comment names the
threadless routes); #208 is committed (`970de31c`). NO-GO for #226 and #195, revised below for
round 3, the last. NO-GO for #210, taken out (see "Taken out").

## After round 3 (2026-11-20), the last round

`review-round3.md`: GO for #154, #208 and #153 for the third time; their code is committed
(`970de31c` #208, `d4288442` #154, `4b241124` #153, and a comment fix for #153's last P3). NO-GO
for #226 and #195, so both are taken out with no code, and each issue has a comment with the
findings that stood. The sections for #226 and #195 below are kept as round 3 read them, as the
starting point for whoever takes them up.

- **#226, round 3.** P1: a dispatched command can be sealed before its origin exists (the socket
  writes the pane before `audit_pair` publishes the origin; a trigger's `pane_write` before the
  promotion), so the Block worker seals `ungated` and the Thread's agent. P1: two dispatches of
  one line to one pane within five seconds can be claimed out of shell order by the detached
  Block workers, so B takes A's origin and A falls back. P2: a trigger that needed a person's
  approval is submitted with no origin at all (`evaluate_action` files one only for an immediate
  allow, and `resolve_request` hands its audit id to nobody). These are properties of the origin
  join that the Thread change would extend to Thread-tagged panes; they are older than this issue
  and filed separately. The text lookup's removal itself was accepted.
- **#195, round 3.** P1: a verbatim unknown word can read as a known label (`Observed` with a
  capital O is not `observed` and would be drawn exactly as the known label; an empty stored word
  draws no label), so the cell needs a visible unknown-gate label beside the raw value, and Runs'
  observation icon must come from the known value. P2: the copied Markdown must escape an
  arbitrary stored word, which can carry a blank line and a heading. P3: the compatibility claim
  needs the outcome caveat (a newer row with both an unknown gate and an unknown outcome still
  mismatches, #304). Keeping and sealing over the stored word, and `null` for enforceability,
  were accepted.

## #154: a "this workspace" grant ignores the directory and the agent — already fixed

Fixed in `16ff66f` (spec 037 T048, T049; approvals review round 2, part A, GO), which is in this
branch's history. `Grant { key, scope, place, host, actor }`: the key is the exact action text,
the place is computed once from the request's canonical `cwd` against the Thread's worktree and
the project root (`place_of`, `policy.rs`), a request whose place cannot be told is not offered
"for this workspace", `resolve` refuses a scope that was not offered, and `find_grant` matches on
text, actor, host and validated place. Nine tests in `policy.rs`'s `mod tests` hold it
(`a_workspace_grant_does_not_cover_the_same_command_in_another_project`,
`a_request_standing_outside_the_project_the_window_names_inherits_nothing`,
`a_workspace_grant_does_not_cover_another_actor_in_the_same_project`, and six more).

**Change.** No code. `docs/ARCHITECTURE.md` "Rules" still says "Grants key on the exact
normalised action", which `16ff66f` made false (grants stopped using `normalise`). Round 1's P3:
the sentence names both kinds: a workspace grant keys on the exact action text, the host, the
runtime actor and the place (the Thread's own worktree or the project root that holds the
request's directory); a task grant on the text, the actor and the Thread. The issue gets a
comment naming the commit and tests; it is not closed by this branch.

## #208: two processes appending at once can lose a Run

**Today.** `Store::append_run` (`block-engine/src/store.rs`) holds the process's connection mutex,
then reads the tail with an autocommit `SELECT` and inserts with an autocommit `INSERT`. The mutex
orders appends within one process only. The app and `tervin mcp` open the same file with separate
connections, so both can read tail `n` and both insert `seq = n + 1`; `seq` is `UNIQUE`, so the
second insert fails, `append_run` returns an error, and that recording is lost (the arbiter and
`record_block` log and continue). The doc comment claims "exactly one writer process".

**Change.** The read of the tail and the insert run inside one
`transaction_with_behavior(TransactionBehavior::Immediate)`. An immediate transaction takes
SQLite's write lock before the read, so a second process's append waits on the connection's busy
timeout (5 s, set in `Store::configure`) and then reads the row the first one wrote. The doc
comment says what is true: two processes append, and the immediate transaction is what orders
them; a wait past the busy timeout fails the append with `SQLITE_BUSY` and nothing written, as any
other write past that timeout does today.

**Inputs treated differently.** Two appends from two processes at the same tail: both are now
written, in some order, as consecutive rows. Nothing else.

**Data.** No row's bytes change; no verification answer changes.

**Test.** `block-engine` re-executes its own test binary as a second process (the pattern
`agent-runtime`'s hook tests already use) and both processes append a few hundred rows to one real
file at once; the claim is that every submitted intent is present exactly once (round 1's P3: the
set, not only the count) and the ledger verifies intact. It is a stress test, not a forced
interleaving; against today's code it failed on its first run (above).

## #226: a later unasked call can be sealed with an earlier call's decision

*Round 1 NO-GO: two P1 (a decision lent twice; a denial lent before its refusal Run is written)
and a P2 (the Blocks reaching the lookup are not the arbiter's calls). Round 2 NO-GO: the text
lookup's removal closes both P1s and is GO in substance, but one P1 stood: a pane opened with a
Thread (`pty_spawn` with `thread_id: T`) can receive a gated dispatch (`ctl send-text --submit`,
or a trigger), and `PendingOrigins::claim` refuses every Block with a Thread, so that command's
own decision id is dropped and its Run says `ungated` and names the Thread's agent. Revised for
round 3: the claim no longer refuses a Thread.*

**Today.** For a Block with a Thread, `ledger::gate_of` asks `Store::gate_for(thread, command)`, the
newest `decided` audit row with that Thread and exact text, and seals what it says; and
`PendingOrigins::claim` returns `None` for any Block with a Thread ("an agent's Block is attributed
from its Thread"). Round 1 established that a managed agent's commands become Blocks through
`agent_blocks::apply`, which appends no Run, so the only Blocks with a Thread that reach
`record_block` are a pane's (`SpawnRequest.thread_id`). The text lookup therefore always reads a
decision made for some other call, and the claim's refusal throws away the one piece of evidence
such a Block can have: a dispatch seen going to its pane.

**Change.**
1. `gate_of` reads only the claimed origin's decision id (`gate_of_decision`), for every Block.
   `Store::gate_for` loses its only caller and is deleted (its direct test in `block-engine/src/lib.rs`
   moves with it). No decision is ever found by text.
2. `PendingOrigins::claim` drops its `thread_id` refusal. A Block in a Thread-tagged pane is
   claimed by the same evidence as any other: the pane its bytes were seen going to, the same
   command line, the same directory, a start inside five seconds, a dispatched origin, spent once.
3. `actor_of` puts a claimed dispatch first: a dispatch seen going to this pane is evidence about
   this command, while a pane's Thread is a tag on the pane. Then the Thread (the agent, as
   today), then `Human`. So a `send-text --submit` into a Thread's pane is `External { tool }` with
   the socket's decision, and a trigger's command there is `Trigger { name }` with its decision.
4. A Block with a Thread that nothing claimed reads `ungated` and names the Thread's agent, as
   before for the actor. `ungated` is the documented under-claim; the actor half is unchanged here.

**What it does not do.** It does not record managed agents' commands in the ledger, and it does
not change who a typed line in a Thread's pane is attributed to (the Thread's agent, today's
answer); both are older than this issue and filed separately. The origin match keeps its
documented limits (`origin.rs`: an identical line typed or pasted at the same prompt inside the
window can take the dispatch first), now in Thread-tagged panes as well as plain ones.

**Inputs treated differently.** A pane Block with a Thread whose text matches an arbiter decision
in that Thread: was `enforced_*` from that decision; now `ungated` unless a dispatch to the pane
claims it. A dispatch (`send-text --submit`, a trigger) into a Thread-tagged pane: was `ungated`
with the agent's name; now that dispatch's gate and actor. Threadless Blocks are unchanged.

**Data.** Existing rows untouched; no verification answer changes.

**Docs.** `ledger.rs`'s header, `actor_of` and `gate_of`; `origin.rs`'s header and `claim`; and
`docs/ARCHITECTURE.md` "An under-claim is still a false sentence" and "There is no under-claiming
direction for a name", which describe the Thread-keyed lookup and the Thread exclusion.

**Tests.** `tervin-app`, real arbiter, real engine, real SQLite file: an allowed `X` in Thread `T`,
then an unclaimed pane Block of `X` in `T`, reads `ungated` (today `enforced_allow`); a denied `X`
with its refusal Run, then a pane Block of `X`, reads `ungated` (today `enforced_deny`). In
`ledger.rs`, with the existing `dispatched_by_trigger` and `gate_decided` helpers: a trigger's
allowed dispatch into a Thread-tagged pane reads that decision and that trigger (today `ungated`
and the agent). `external_control.rs`, real socket into a real shell in a pane spawned with a
Thread: `send-text --submit` reads the socket's decision and `External`. The tests that assert a
Thread Block reads the arbiter's decision by text are rewritten to the claims above.

## #153: "Edit and run" on an agent's held request leaves the agent waiting

**Today.** The approval sheet lets a person edit the line of any request that is not `once_only`
and press "Run edited command" (`approval.edit.label`). `RulesEngine::resolve` answers an edit with
`ResolveResult::ReEvaluate` and takes the request out of the pending set; `resolve_request` writes
no audit row and releases no hold. Only the step runner consumes `re_evaluate`, for its own
requests. For an agent's request the arbiter keeps waiting on a hold nothing will release (an ACP
or `can_use_tool` request waits with no deadline), the request is no longer listed anywhere, and
nobody can answer it. Spec 037 tried to settle such a request as denied and draw a settled state in
the sheet; three design rounds each found a new state race in the sheet (D9).

**Change: an agent's request is not editable, so this state cannot be reached.** An agent runs its
own command, and no adapter can hand it a different one; the edit has never been delivered to an
agent. So:
1. `policy.rs`'s `refusal` refuses `ApprovalOutcome::EditAndRun` for a request that carries a
   `thread_id` (only an agent's request does: the arbiter builds every one with
   `ActionContext::agent(.., thread_id, ..)`, and the renderer's step route, triggers and the socket
   build `user`, `trigger` and `external` contexts with none), with the sentence `once_only`
   already uses: "This agent runs its own command, so an edited one cannot be sent back." The check
   is under `resolve`'s lock, so the request stays pending, nothing is decided, no audit row is
   written and nobody is woken, exactly as for a `once_only` edit. `resolve_request` returns its
   existing refusal shape (`result: "once_only"` with the reason).
2. `ApprovalSheet.tsx` makes the line read-only for such a request (today: only for `once_only`),
   so "Run edited command" is never drawn for it and the allow and deny controls stay. The step
   path (no `thread_id`) is unchanged.
3. Round 1's P3. `NOT_CONFIRMED.once_only` says "This request can only be allowed once or
   denied", which is false of the two other refusals that word carries (a scope that was not
   offered, and now an agent's edit). The sheet never sends either, but the sentence becomes one
   true of all three: "Tervin did not take that answer, so nothing was decided, and the request is
   still waiting." (Round 2's P3: it stops at the answer and the request, since after a hook's
   timeout on a release that fails open the host cannot say the action has not run.) The once-only caption beside the controls still says why
   for a once-only request. The edit button's tooltip (`approval.edit.why`) and the comments that
   describe an agent's edit are rewritten to describe a step's.
4. `NOT_CONFIRMED.re_evaluate` is now reachable only for a request with no Thread (a step's, or a
   standalone `rules_evaluate` with `sequence: false`), where "and the agent is still waiting" was
   never true. It becomes "The edited line was not run here. Only a running
   workflow, notebook or trigger can run an edit, and only after it passes Tervin Rules." (true for
   the step runner's eighth edit too, which stops at its cap and runs nothing). The comment above
   `NOT_CONFIRMED` that describes the agent case is rewritten.

**Inputs treated differently.** An `edit_and_run` answer to an agent's held request: was
`re_evaluate` with the request removed and the agent left waiting; now `once_only` with the
request still pending and answerable. A step's edit is unchanged.

**Data.** None.

**Test.** `policy.rs`: an agent request answered with an edit is `Refused` and still pending, and
can then be denied. `approval_decision_path.rs` (real `AppState`, real engine, real SQLite):
`resolve_request` with an edit on an agent's held request answers `once_only`, writes no decision
row, and the request is still in `pending_requests()`; the existing step-edit test is unchanged.
A DOM test drives the real sheet: an agent's request draws a read-only line and no edit button; a
step's request keeps both.

## #195: the ledger reads a gate word it does not know as Observed

*Round 1 NO-GO (sealing over a substitute word changes verification; readers still claim an
answer). Round 2 NO-GO: keeping and sealing over the stored word was accepted, and one P1 stood:
the trace copied as Markdown and the trace drawn in Runs show `"unrecognised"` beside the
original digest, so a reader hashing the displayed gate cannot reproduce the seal, and the
Markdown says `Enforceable: false`. Revised for round 3: the stored word itself crosses every
boundary, labelled as a word this build cannot read.*

**Change.**
1. `Gate` gains `Unrecognised(String)`, the stored word. `Gate` stops being `Copy` (`Clone`
   stays). `as_str(&self) -> &str` returns the stored word for it, so `Run::canonical` seals over
   exactly what is stored, and `field_carrying_the_separator` checks it for a NUL like other free
   text. `was_enforceable(&self)` is false for it, and a new `is_known(&self)` is false for it.
   `Serialize` and `Deserialize` are hand-written: a known gate is its word, as today; an unknown one
   **is its stored word** (not a placeholder), and any word that is not one of the five reads back
   as `Unrecognised(word)`. So every serialised row carries the bytes it was sealed over.
2. `run_from_row` decodes an unknown word to `Unrecognised(word)` instead of `Observed`.
3. `Run::refused_cause` refuses a Run whose gate is `Unrecognised`, so no Tervin write stores one.
4. Readers, each saying the word is one this build cannot read and never "observed", "no rule
   asked", "not enforceable" or `false`:
   - `disclosure::run_row` (MCP, `ctl`): `"gate": <stored word>`, `"was_enforceable": null`, and
     `"gate_known": false` beside it (absent for a known gate, so existing rows are unchanged); the
     comment says null means the stored gate is a word this build does not know.
   - `work.rs`, the trace as Markdown: the gate line reads ``Gate: `future_gate`, a word this build
     cannot read. Enforceable: not known.`` and its JSON carries the stored word (item 1), so the
     JSON beside the digest is the row that was sealed.
   - `api.ts`: `SealedRun.gate` is typed `LedgerGate | string` where it is read from the host;
     `isKnownGate(gate)` narrows it, and is used by every reader below (so it is reachable).
   - `useLedger.ts` `stoppable`: an arm for an unknown word, which it already keeps verbatim, with
     tone muted and why "This row records a gate this build of Tervin cannot read, so whether
     anything could stop it is not known."
   - `Runs.tsx` (the list's tooltip and the trace's sentence) and `useRuns.ts`'s label: the same
     arm, "Tervin cannot read which gate this row records.", with the stored word shown as the gate.
   - `useUsage.ts`: a sixth bucket, "a gate this build cannot read", counting every row whose gate
     is not one of the five, so the buckets sum to the read; Usage's copy naming the old fallback
     is corrected.
   - Every `Record<LedgerGate, …>` (`GATE_LABEL`, `Decisions.tsx`'s icons, `GATE_WORD`) is read
     only after `isKnownGate`, so an unknown word never indexes one.

**Verification, said loudly.** A verification answer changes for an existing file **only** where a
row stores a gate word this build does not know, and in both directions it changes to the true
one: a row sealed over that word (a newer build's) was `Broken` and is now checked like any other;
a row whose stored word was changed after it was sealed over a known word was `Intact` through the
substitution and is now `Broken` at that row. Rows Tervin writes store only the five words, so no
ledger Tervin wrote alone changes answer, and the committed schema-1 fixture still verifies.

**The schema version.** A build that adds a gate word has to raise `SCHEMA_VERSION`, which guards
opening a newer file, not a process that already has it open; such a process now reads the word
as unreadable and seals over it as stored.

**Not here.** `Outcome` and the actor kind substitute a known word in the same way; filed
separately.

**Tests.** `block-engine`, real files: a row stored as `future_gate` and sealed over it reads as
`Unrecognised("future_gate")`, serialises as `"future_gate"`, is not known and not enforceable,
and verifies intact (today `Observed`, `Broken`); the same row sealed over `observed` verifies
`Broken` at it (today `Intact`); a stored word holding a NUL is `Unsealable`; `append_run` refuses
an `Unrecognised` gate; a serialised `SealedRun` deserialises back to the same gate. `tervin-app`:
`disclosure::run_row` and the trace Markdown for that row. Vitest: the Ledger, the Runs list and
trace, and Usage for a row whose gate is `future_gate`, none saying "observed", "no rule asked",
"not an enforceable gate" or "false".

## Taken out: #236 and #155 after round 1, #210 after round 2

Both were NO-GO in round 1 (`review-round1.md`), and what each finding asks for is more
mechanism, which this branch does not add. Each issue gets a comment with the findings that stood.

**#236.** The client deadline proposed in round 1 cannot be ordered against the runtime's own
timer: the runtime starts counting before the hook process exists, so a client that starts late
(1.2 s in round 1's input) reaches its deadline after the runtime has let the call run, and on a
release older than 2.1.295 that is the false refusal the issue names; a settings file without the
argument keeps the old wait; and a client that refuses a late *allow* leaves a refusal the ledger
never records. Closing it needs either a delivery acknowledgement from the client with the seal
written after it (the "settle" step spec 012 deferred, its C1 and D17), or a decision that a hook
on a release that fails open never seals `enforced_*`. Neither is small, and the second changes
what the ledger says about every hook denial on those releases. Untouched here; #210 is narrowed
so it does not add a Run on this path.

**#155.** Round 1 found the same-database head sound as a mechanism and the cross-process and link
findings of spec 037's anchor answered by it, and asked for what the result says: a head failure
reported without assigning a cause, a count and a position defined for it and carried through
`seal.ts`, the Ledger, Runs, Settings and the MCP answer, and a head status (matched, behind an
older build's rows, absent) in the result, so that "a cut is detected" is never said of a ledger
whose head cannot detect it. That is a new result shape and five readers. Untouched here: the
sentences that say a tail cut is not detected stay true, and the issue keeps the design and round
1's findings as its starting point.

**#210** (taken out after round 2). Round 2 found that `wait: None` proves only that the arbiter
has no timer, not that the adapter delivered the refusal: a Codex turn cancelled before the
denial (`cancel_open` closes the request, and `settle` then sends nothing), and a Muse approval
that offers no refusal choice (the adapter sends nothing and the request stays parked), would both
be sealed `refused / enforced_deny`. A true refusal Run needs the adapter to report what it
delivered, which is the same "settle" step #236 needs. Round 2 also found the early-answer cache
can still strand an untimed waiter (an answer pruned at ten seconds or by the 64-entry cap before
`hold` registers), which is older than this issue and is filed separately. Untouched here.

## Not in these issues, noticed while planning

- `Outcome` and the actor kind have the same decoder pattern as #195 (`Outcome::Unobserved` and
  `Actor::External` for an unknown word). Not changed here; filed if the review agrees it is a
  defect.
- The sheet's "Afterwards" row ("it becomes one sealed row in the Ledger either way") and its
  footer ("one row in the Ledger with your name on it") over-claim: an allowed tool call that is
  not a command writes no Run, a held denial and a step's denial write none, and a Run names the
  agent, not the person. Unchanged here (#210 is taken out).

## Commits

One per issue, test first: #208, #154 (documentation only), #153 and its comment fix. #226, #195,
#210, #236 and #155 have no code on this branch. Each names its issue, its test, and what was and was not
observed.
