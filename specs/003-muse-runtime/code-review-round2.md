# Spec 003 code review, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-003-code-review-brief-round2.txt` (codex-cli 0.169.0; 101,905 tokens) against ed1e16a on spec-003-muse. The final answer is recorded below unedited.

```

All six original reproductions are fixed. **One new P2 in unknown-item retention prevents merging.**

1. **CLOSED — Engagement of an unknown question.** [mod.rs:1585](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1585) checks the question suffix against the prompt before changing `engaged` or writing. Unknown question, bare prompt and unknown prompt receive the refusal sentence. A valid settled question writes nothing. The [regression test:1340](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/muse_session.rs:1340) checks all three refusals, absence of engagement, and subsequent valid engagement; the existing test at line 1269 covers settlement.

2. **CLOSED — Duplicate request reopening a prompt.** The guard at [mod.rs:903](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:903) preserves the entire existing prompt, including settlement, engagement, partial answers and command history. An unseen settlement creates an entry at line 958, so a subsequent request cannot reopen it either. The reader processes requests and settlements serially. The [regression test:1287](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/muse_session.rs:1287) checks no repeated question, no late answer write, and no second engagement. Partial answers and settlement-before-request are established by source inspection rather than that test.

3. **CLOSED — Losing the winning answer’s attribution.** Commands accumulate at [mod.rs:1557](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1557); settlement matches any retained command at line 961 and uses Muse’s recorded answers. A refusal alone emits no answer event. I found no protocol-consistent sequence in which a refused command supplies another client’s winning attribution.

   The [regression test:1535](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/muse_session.rs:1535) checks the winning `dev` answer, two distinct commands, and the second press’s refusal. It covers settlement before `-32056`. If the error arrives first, [line 1569](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1569) instead returns the existing generic “already settled” sentence. Thus the quoted “already answered” sentence is accurate when used, but is not guaranteed in both orderings; attribution remains correct.

4. **CLOSED — Unknown approval subject lacking raw storage.** [mod.rs:1070](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1070) retains the complete JSON-RPC request through `unclassified`. The High rating, `permission.requested`, and arbiter call under the original kind remain intact. [SUBJECT_KINDS:253](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:253) exactly matches R5’s seven.

   The known `unixSocket`, `process` and `tool` kinds receive an explicitly opaque High assessment whose reason states that Tervin cannot inspect the operation. That conservative classification and human gate do not claim detailed inspection. The [regression test:754](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/muse_session.rs:754) checks raw retrieval, retained request content, High risk, interceptability and the arbiter’s kind.

5. **CLOSED for the original start-then-disconnect input — with an unacceptable regression below.** [normalize.rs:353](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/normalize.rs:353) now retains an unknown item immediately. The [pipe test:1056](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/muse_session.rs:1056) verifies the unfinished item’s body survives and an earlier completion does not create another row. Keeping only the first revision, however, loses later unread content.

6. **CLOSED — Initial attachments omitted.** [mod.rs:389](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:389) applies the same `with_attachments` used by `send_input`, before spawning. The initial turn still receives effort at line 1377. Every attachment variant either contributes its defined prompt text or refuses the operation. The [regression test:415](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/muse_session.rs:415) checks selection inclusion, equality with subsequent input, `reasoningEffort: low`, and image refusal before peer startup. Attachments without a nonblank launch prompt still send nothing.

**New P2 — Changed unknown-item revisions are discarded.** [normalize.rs:353](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/normalize.rs:353)

Concrete input:

```jsonl
{"jsonrpc":"2.0","method":"item/started","params":{"item":{"itemId":"i-1","kind":"futureKind","revision":1,"payload":"starting"}}}
{"jsonrpc":"2.0","method":"item/completed","params":{"item":{"itemId":"i-1","kind":"futureKind","revision":2,"payload":"completion-only-result"}}}
```

Tervin retains revision 1. Revision 2 produces neither an event nor a raw body: `unread.insert` returns false and the fallback returns an empty vector. The completion-only result disappears from Tervin’s record. This violates “do not drop what you cannot classify.” Documenting the loss does not satisfy that rule.

The recording already demonstrates differing revisions: [echo_turn.recv.jsonl:10](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/tests/fixtures/muse_1.4.20/echo_turn.recv.jsonl:10) starts a reminder at revision 1; line 18 completes it at revision 2. The [normalizer test:599](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/normalize.rs:599) checks counts, pointers and a shared field, so it cannot detect loss of the completion.

7. **Behavior outside the six.** I found no unrelated production behavior change. Approval choice selection and error handling, T002 refusal, refused flags and modes, discovery, and model reading retain their existing paths. Resume uses the shared `open`, so it intentionally gains the same initial-attachment handling. Nothing registers Muse or supplies production gating evidence.

8. **Regression tests and peer compatibility.** By inspection, each of the six new pipe tests would fail with its corresponding fix removed, consistent with the commit messages. The recorded normalizer test would still pass under the old completion-only implementation; it does not distinguish the retained revision.

   Existing overrides preserve their first-unused matching behavior when `nth` is absent. `exit` is opt-in. `PEER_SETTLE=1` now settles only the first answer call, whereas previously it could settle every accepted answer; the earlier tests using it each send one complete answer, so their wire behavior is preserved. The new second-press test explicitly exercises settlement before the error.

**NO-GO for merging.** Preserve materially changed unknown-item updates and completions in reachable raw-backed records while retaining immediate preservation of the first message. Deduplication must not discard changed bodies. Add a pipe regression with different start and completion payloads that retrieves both, then rerun the required gates. If one displayed row per item remains required, provide retention that preserves later revisions behind it.

Read-only source review; no files changed, and I ran neither tests nor Muse. The reported gate results were supplied, not independently verified.
```
