# Spec 011 review, round 1: insights_series

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-011-review-brief.txt` (codex-cli 0.169.0; 157,522 tokens) against 5a2769b on spec-011-insights. The final answer is recorded below unedited.

```

P1 — The proposed permission pairing cannot measure the answers current writers record.
specs/011-overview-insights/review-gate.md:91 requires matching request_id, but ACP answers use None (crates/agent-runtime/src/acp/normalize.rs:465), Codex app-server answers use None (crates/agent-runtime/src/codex/app_server.rs:1036), and Claude hook denials use None despite minting a request id (crates/agent-runtime/src/claude/mod.rs:1286). The command would count those requests and report zero answered. “None answered yet” would be false; no answer could be correlated.

Settle by explicitly reporting historical permission latency as unavailable where correlation is missing, or separately planning propagation of one id through requests and answers for future observations. Do not infer historical pairs from proximity or action text. Claude hook request and denial events are also constructed together after the decision (claude/mod.rs:1249), so their timestamp difference would not measure the person’s wait even if their ids matched.

P1 — CostSnapshot is not universally cumulative; matching the window’s algorithm does not make its result daily usage.
review-gate.md:76 attributes a cumulative contract to CostSnapshot, but crates/tervin-core/src/events.rs:201 declares optional, disjoint fields, not cumulative accounting. Codex app-server supplies cumulative totals (crates/agent-runtime/src/codex/normalize.rs:358), while Codex exec supplies turn usage (normalize.rs:175) and local endpoints overwrite counts with the latest response’s usage (crates/agent-runtime/src/local/mod.rs:1227). For turn reports of 100 then 80 tokens, delta-and-clamp counts 100 instead of the reported 180.

Settle the accounting semantics before implementation. Either restrict actual usage totals to observations known to be cumulative, or name the result precisely as positive changes between reported snapshots and disclose its limits. Historical records cannot acquire missing accounting semantics retrospectively.

Exact equivalence to withCostPoint also requires:
- Sum the four token fields first, then clamp the difference once. Clamping individual field differences produces different answers.
- Skip a snapshot carrying no token fields, while allowing that snapshot to make the next snapshot’s previousTokens result null. previousTokens stops at the immediately preceding cost.updated (ui/src/lib/store.ts:4714).
- Specify missing-money behavior separately. withCostPoint contains no money calculation. Treating absent money as zero can double count a sequence such as $0.50, absent, $0.80.
- Preserve insertion order. Sorting snapshots by timestamp would differ from the window.

railCost supplies the token-field sum, not a daily delta algorithm (ui/src/App.tsx:2997). After falling totals, summed positive deltas can also exceed its newest snapshot.

P1 — Retention and missing baselines cannot be represented honestly by the proposed answer.
review-gate.md:82 promises to mark days whose baseline was lost, but the response at :41 has no such field. An absent predecessor does not establish pruning: it could be the first report, missing persistence, or forgotten history. events_kept_days is a retention setting, not measured historical coverage. Zero disables pruning (crates/tervin-app/src/state.rs:1400), and increasing retention cannot recover deleted events. Pruning can cut through a calendar day (crates/block-engine/src/store.rs:1414).

Counting an unknown cumulative baseline from zero attributes earlier usage to the first retained day. That conflicts with Usage’s existing “Nothing here is estimated” sentence (ui/src/lib/strings.ts:2334).

Settle by adding explicit completeness/baseline status for both series and omitting contributions whose baseline cannot be established, or explicitly presenting those contributions as estimates and changing the surface’s claim. Describe retention as policy, including zero, rather than declaring older days categorically “not kept.”

P1 — Raw request timestamps are unsuitable SQL boundaries, and the observation interval is underspecified.
review-gate.md:28 validates parsability and ordering but allows two “days” years apart. All four reads at :63 specify only a lower bound, leaving the treatment of records and answers at or after now unspecified.

The event writer is append_event, which serializes the UTC Timestamp using to_rfc3339 (crates/block-engine/src/store.rs:1289, :2685; crates/tervin-core/src/lib.rs:51). Board writers use the same UTC serialization (crates/tervin-work/src/store.rs:2531, :2678, :2944). They do not preserve a provider’s original offset.

Nevertheless, comparing these strings directly against the window’s local-offset string is wrong. For example, 23:30 UTC belongs after midnight at +01:00 but sorts before that midnight string. Even an exact midnight stored with +00:00 sorts before the equivalent boundary written with Z.

Settle by parsing request instants, comparing them chronologically, bounding the elapsed span, and specifying [first_start, now) throughout. Serialize SQL bounds through the same UTC formatter as the writers. Under that current canonical writer contract, variable fractional precision does not itself require scanning and parsing every row merely to filter. Parse selected timestamps strictly for bucketing and durations. Parsing after an incorrect SQL filter cannot recover excluded rows.

Also establish how consecutive local midnights are guaranteed. Without a zone, the host cannot verify that arbitrary increasing instants are calendar days. Test the window’s boundary generator across DST changes.

P1 — A capped or undecodable sample can be presented as an unanswered population.
review-gate.md:64 gives permission events no ORDER BY. LIMIT can therefore choose requests and answers without defining a reproducible population. A request’s answer may fall outside the cap; “none answered yet” still does not follow. Cost’s thread_id,rowid ordering gives a prefix of Threads, potentially including a partial Thread, rather than a complete early portion of the requested days.

Existing decoding is unsuitable for silent reuse: row_to_event drops invalid payloads (crates/block-engine/src/store.rs:2951), while parse_ts substitutes the current time for an invalid timestamp (:2689). rows_read alone cannot identify either problem.

Settle deterministic selection order and sample semantics, distinguish “no correlated answer read” from “unanswered,” and report undecodable/excluded records or fail the affected member. Define whether rows_read includes the lookahead row and predecessor reads. Perform each cost sample and its predecessor lookups under one consistent store read so pruning cannot change the baseline between queries.

P2 — The named indexes are plausible access paths, not the bounds the document implies.
review-gate.md:63–72 and crates/block-engine/src/store.rs:368 establish separate thread, kind, and timestamp indexes, not a composite covering the proposed predicates and ordering.

The four reads have these properties:
- cost_snapshots_since selects the right event kind, subject to the time/accounting corrections above. An equivalent in-memory query used events_kind and a temporary sort for thread_id,rowid. LIMIT bounds returned rows, not all scanning and sorting.
- permission_events_since selects the three intended kinds, but needs deterministic ordering and explicit request-cohort semantics. Its independent kind/time indexes likewise do not guarantee bounded work.
- verdicts_since can use tasks_project followed by verdicts_task. It counts verdict records, including repeated verdicts on one Task, rather than distinct Tasks. GROUP BY bounds output size, not records examined.
- gate_waits_since can use tasks_project and gate_requests_task for Task gates. That index does not serve Spec-only gates. There is no gate_requests(spec_id) or requested_at index; an equivalent Task-or-Spec join scanned gate_requests.

Board latency is not merely a count: an exact median requires examining the answered durations. Board reads are uncapped, and retention zero can also leave large historical event scans.

Settle by acknowledging these unbounded costs, specifying the full gate query and median implementation, and measuring the predecessor queries as well as the main reads. If introducing caps, expose their consequences. T019 currently permits “not measured”; that cannot substantiate the proposed frame-budget claim.

P2 — Scope needs to be explicit within approval_wait, including exclusions and project changes.
review-gate.md:104 labels event figures as machine-wide and board figures as project-wide. That is defensible. However, approval_wait combines both scopes, and its single uncounted number mixes unobservable requests, id-less answer events, and unscoped board gates. Those are different populations; a request and its id-less answer can contribute two exclusions.

Task gates can have both task_id and spec_id (crates/tervin-work/src/store.rs:2004). The join must count them once and make the Task’s own project authoritative; tasks.project_root exists specifically for Tasks without a Spec (:791).

Settle per-row scope labels, exclusion counts by source/reason/unit, and Task-versus-Spec precedence. Capture the host project once. The future hook must clear project-specific results and reject stale replies on projectSwitches as well as root changes; current useUsage only guards replacement reads and unmount (ui/src/surfaces/usage/useUsage.ts:129). Board documents the existing race and its guard (ui/src/surfaces/board/useBoard.ts:262, :469).

P2 — The no-text response promise needs an error-path contract.
review-gate.md:44 deliberately excludes event bodies, prompts, commands, verdict notes, and paths from successful aggregates. However, failed: String is defined as the host’s reason. WorkError::Unreadable includes the stored value verbatim (crates/tervin-work/src/store.rs:396); forwarding arbitrary errors does not guarantee the promised absence of stored text.

Settle with deliberately constructed aggregate DTOs and safe failure messages that identify the failed operation without echoing stored values. Keep coverage to registry identity/capability reads, without invoking discovery or probes. Add sentinel tests covering failures as well as successful responses.

P2 — The implementation/test plan misses an existing registration constraint and the cases exposing these defects.
The new insights module in review-gate.md:20 is invisible to the registration scanner, which recognizes only commands:: and work:: (ui/src/lib/ipc.registered.test.ts:51). T017 names that test but omits its necessary update (specs/011-overview-insights/tasks.md:65).

Settle by explicitly adding the third command module to that scanner and expanding T014–T018 before coding. Real SQLite tests are appropriate, but fabricated matching ids would prove a capability the adapters do not supply. Include observations generated by the real normalizers; use real protocol fixtures if changing those writers.

The remaining figure contracts can be sound with those changes. coverage is a list of registered capabilities, not proof of historical reporting completeness or an observed-agent denominator. cost_per_day and tokens_per_day should preserve absent versus explicit zero; Codex and local snapshots carry no money and must never be priced from tokens. priced_by names distinct reporting runtimes, not Threads or agents. tokens_per_day.ended should mean the calendar bucket closed, not that runtimes finished.

verdict_outcomes counts surviving stored decisions in the project and interval. Their sum is a valid named denominator; zero supplies no percentage. approval_wait.requests should count eligible recorded requests, answered should count correlated responses within the observation cutoff, and median_ms should describe only that sample. Specify even-sample rounding and invalid/negative-duration handling. These are counts, amounts, and a descriptive duration statistic, with no rate or projection. The unknown-baseline rule currently introduces an estimate.

The seven numbered questions have these answers:

1. No invented denominator is required by the intended verdict shares or answered-of-requests figures. But the permission denominator currently supports no claim about actual unanswered requests. Mixed machine/project scopes are intentional and must be named on each affected row; uncounted currently obscures that distinction.

2. Yes. Board reads and their work are uncapped. Event result sets are capped, but scan/sort work is not necessarily capped. Predecessor lookups add up to one query per selected Thread, and exclusions/decoding losses are not adequately reported.

3. Current request ids are freshly minted UUIDs (crates/tervin-core/src/ids.rs:20), but the type accepts arbitrary external strings (:26). Specify identity as Thread, runtime, and request_id. Require later insertion order and a valid nonnegative elapsed span; an earlier stored answer must not satisfy a later request. Consume at most one answer and treat duplicate requests with the same identity as ambiguous. An id-less answer remains unpairable. “First later answer on the same Thread” is insufficient; exact identity is essential, and current writers supply no matching answer ids.

4. Raw local-offset comparisons are unsound. Canonical UTC SQL bounds can use the current writer format; selected rows should be parsed strictly for bucketing. Do not use the fallback-to-now decoder.

5. Per-Thread predecessor reads are acceptable if measured and performed consistently. Explicitly filter to cost.updated and the chosen predecessor ordering; events_thread indexes all event kinds. Current absence cannot be attributed specifically to retention. Prefer omitting an unknown first contribution and marking the result incomplete. The proposed marking is neither represented nor sufficient for an exact-total claim.

6. Keep event figures machine-wide by default. Filtering events.project would discard legitimate projectless usage and answer a different question. A project-specific view can be added explicitly, with its exclusions stated.

7. Successful aggregate fields intentionally carry none of the listed content, subject to the error-path correction. Current ctl dispatch is closed over its Request enum (crates/tervin-app/src/ctl.rs:601), MCP dispatch uses explicit tool names (mcp_server.rs:218), and disclosure constructs explicit event projections (disclosure.rs:403). Registering a Tauri command does not automatically expose it through those routes. Preserve and test that separation. Aggregates remain data someone could later copy; their shape cannot make them unsendable.

Before implementation, the tests should cover exact boundaries and equivalent timestamp spellings, both DST transitions, invalid/spanning requests, observations after now, missing predecessors after real pruning, retention zero and changed retention, optional token/money fields, per-turn reports, cap-split pairs, duplicate/reused ids, reversed storage order, malformed rows, cross-project and Spec-only gates, stale project replies, independent member failures, and serialized payload exclusion.

I changed no files. I inspected the source and ran read-only, in-memory SQLite comparison and query-plan checks against equivalent relevant schemas. I did not run the application, benchmarks, or repository suites; this does not establish runtime performance or IPC behavior. The implementation must still satisfy CLAUDE.md:23’s full checks.

NO-GO (blocks: unavailable permission correlation/timing, false cumulative-accounting assumption, unrepresented missing-baseline uncertainty, incorrect/underspecified time windows, and misleading capped or unreadable populations).
```
