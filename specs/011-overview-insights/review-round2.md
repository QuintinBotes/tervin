# Spec 011 review, round 2: insights_series (narrowed)

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-011-review-brief-round2.txt` (codex-cli 0.169.0; 126,347 tokens) against 1f06822 on spec-011-insights. The final answer is recorded below unedited.

```

P2 — T018 retains a false claim that Usage draws nothing from earlier launches.
specs/011-overview-insights/plan.md:121 retains “Cost and tokens per day, and anything from an earlier launch”; tasks.md:68 changes its reason but does not remove that claim.

Concrete input: yesterday’s launch stored one approve verdict for project A. Reopen A today and request a window containing yesterday. The proposed command correctly returns approve: 1, while Usage lists “anything from an earlier launch” under “Not drawn yet.” Existing stored Thread reports also contradict it: openStoredThread loads historical events (ui/src/lib/store.ts:7673), and agentRows draws their newest report (ui/src/surfaces/usage/useUsage.ts:46).

Settle by removing “and anything from an earlier launch,” or naming the particular historical breakdown that is unavailable. Add a DOM assertion with historical data present. This is the only blocking finding.

P3 — The Claude fixture does not establish the complete token sum attributed to it.
specs/011-overview-insights/review-gate.md:251 says the result’s usage is the sum of that turn’s two assistant messages. In crates/agent-runtime/tests/fixtures/claude_stream_sample.jsonl:10 and :14, the two distinct message ids report output_tokens of 2 and 1; the result at :15 reports 107. Line 11 repeats the first message id and its usage.

Input and both cache fields do sum across the distinct messages; output tokens do not. Settle by describing those observations separately. This correction does not establish accounting across successive user turns or resumes and does not require restoring the withdrawn figure.

P3 — The named tests leave some classification boundaries implicit.
specs/011-overview-insights/review-gate.md:288 and tasks.md:68 should explicitly include:

- A gate whose Task has project_root = '' but whose Spec belongs to this project: unscoped, without falling back to the Spec.
- An unscoped row with malformed fields: only unscoped.
- A scoped, out-of-window row with an unreadable selected field: unreadable, because decoding precedes window exclusion.
- Gates requested exactly at since and now; zero-length answered waits; no answered gates producing median_ms: None.
- Independent failures in both directions.
- Acceptance at exactly 744 hours and refusal beyond it.

These are test gaps, not demonstrated defects in the specified algorithm. Settle by adding explicit cases and expected counters.

P3 — The cost description omits the global unscoped population and possible sorting work.
specs/011-overview-insights/review-gate.md:214 describes verdict work in terms of this project’s Tasks, but its query also selects every unscoped Task’s verdicts. An equivalent SQLite query-plan check used tasks_project, then verdicts_task, plus a temporary B-tree for ORDER BY. The gate query scanned the gate primary-key index and looked up both parents.

Settle by including unscoped history and possible SQL sorting/storage in the description. The existing admission of uncapped, unmeasured work remains appropriate.

Round 1’s findings are CLOSED in the revised design, rather than verified implementations:

1. CLOSED — Permission correlation and timing: the event-derived figure is withdrawn.
2. CLOSED — False cumulative-accounting assumption: daily tokens and cost are withdrawn.
3. CLOSED — Retention and missing baselines: neither remaining member depends on event retention or a predecessor.
4. CLOSED — Timestamp bounds and interval: parsed instants, host-owned now, [since, now), and the span bound replace string comparisons.
5. CLOSED — Capped or undecodable populations: no cap remains; malformed selected values receive an explicit classification or the member fails.
6. CLOSED — Unbounded query and median costs: acknowledged, with no frame-budget claim. The additional cost qualifications above are P3.
7. CLOSED — Scope and project changes: Task precedence, separate exclusions, captured project, and projectSwitches guards are specified.
8. CLOSED — Stored text in errors: fixed member sentences, fixed request refusal, no logging, and serialized sentinel tests replace forwarded errors.
9. CLOSED — Registration and implementation tests: work:: is already scanned, and the principal surviving cases are named. The supplementary cases above are P3.

The withdrawal evidence supports keeping both figures out of this command.

All production permission-answer constructors inspected use request_id: None. That includes ACP’s decisions (crates/agent-runtime/src/acp/normalize.rs:465), Codex app-server decisions (codex/app_server.rs:1036), Codex’s observed denial branches, and Claude’s hook, provider-denial, and tervin_decision paths. Claude’s gate_events constructs the request and denial after receiving the decision (claude/mod.rs:1257); their timestamp difference cannot measure the wait. The replacement sentence “Approval wait is not recorded: answers carry no request id” is true for current writers.

There is positive running-total evidence for Codex app-server: codex/normalize.rs:358 reads tokenUsage.total and explicitly identifies it as the thread’s running count. However, exec’s turn usage at :175 and app-server’s total pass through the same cost_event at :242, with the same runtime identity, payload shape, and summary. Those cost.updated rows contain no transport/accounting discriminator. The different thread-start summary exists, but the design explicitly declines treating display text as an accounting contract. With that constraint, withdrawing the combined historical Codex figure is justified; it should not be described as absence of cumulative evidence for the app-server itself.

Claude’s ingest_result copies total_cost_usd directly (claude/normalize.rs:1320). absorb_usage takes each token field’s maximum over values seen by that normalizer, rather than adding them (:1426). One normalizer belongs to one process (claude/mod.rs:567), and resume starts a process with --resume (:435). The captured fixture shows one result, not two successive user turns or a resumed session. It establishes neither money’s cross-turn baseline nor token accounting across resumes.

Local endpoints overwrite input/output fields from a response’s usage (local/mod.rs:1227) and emit the stored snapshot at response completion (:1277). They do not accumulate session usage or report money. If a later response omits usage, the previous stored fields can remain, further preventing unconditional historical summation. ACP writes no accounting reports.

The daily Usage explanation accurately describes a limitation of these mixed historical reports. The gate’s broader assertion at :243 that a daily total necessarily requires cumulative reports is too strong: known per-turn reports can also be summed. Prefer “these stored reports cannot be reliably totalled by day.” No additional identifiable historical running-total population was established that requires restoring the withdrawn member.

The board reads are sound as specified.

The schema allows Task-only, Spec-only, both-parent, and parentless gates; it does not require the parents to share a project. Tasks carry their own project independently of their Spec (store.rs:791). The CASE expression therefore implements the stated precedence. Primary-key parent lookups cannot multiply a gate. Foreign-key enforcement and cascading deletion support the verdict inner join (store.rs:654, :913).

For successfully read selected rows, both ordered classifications are exhaustive and exclusive. Unscoped wins before decoding; unreadable wins before window exclusion. Gate requests outside the window contribute no request count. A valid answer at or after now leaves an eligible gate open. A valid earlier answer is either negative or answered, never both.

The median rule is exact for the explicitly defined sample of truncated whole-millisecond durations. Half-up averaging gives 1,001 for 1,000 and 1,001. Eligible nonnegative durations are below the 744-hour bound, so the expression cannot overflow u64 here. Checking negativity before truncation correctly excludes a negative fraction of a millisecond. This is not an exact sub-millisecond median; the stated millisecond conversion must remain part of the contract.

The projections need neither verdict_from_row nor gate_from_row nor parse_ts. Consequently, unrelated malformed titles, notes, summaries, actor fields, or gate words need not prevent counting. None is returned. Selected malformed values must be counted or cause the fixed member failure, never be forwarded.

The window contract is sound. Parsing since, converting to UTC, comparing instants, taking one host now, and enforcing since < now with a maximum 31-day elapsed span avoids the previous boundary defect. The 721-hour upper bound for 30 local days spanning one one-hour autumn change is correct: 29 full days, today so far, and one extra hour.

T018 names the essential DST and skipped-midnight cases. Their assertions should check the resulting instant and target calendar date, including the target date’s offset—not merely a formatted date. Ordinary month/year rollover and leap-day cases would strengthen them.

The error and exposure contracts are sound at design level. Static per-member sentences prevent WorkError::Unreadable’s stored value from crossing IPC; the fixed invalid-request sentence avoids echoing since. Success/failure sentinel tests are appropriate. “Nothing logged” still requires implementation inspection: serialization tests alone do not prove it. Also preserve the fixed-message contract around the outer blocking helper, whose existing JoinError conversion formats its error (commands.rs:295).

Registration adds no ctl variant, MCP tool, or disclosure projection. Those routes remain explicit (ctl.rs:290, mcp_server.rs:218, disclosure.rs:403). Nothing in this design sends the aggregates elsewhere.

Placement in work.rs is appropriate. ipc.registered.test.ts:51 already recognizes work::. Registration, the API wrapper, and its real caller must land together; exports.reachable also applies. No other consistency test necessarily needs editing just because of this placement. Adding an Empty call site during T018 would additionally require updating empty.dom.test.tsx’s census. No new Rust module, surface, event, or version requires the other listed consistency tables to move.

The blocking pool moves these reads off the async executor; it does not bound their duration, memory, queueing, or contention. Both hold this Store’s connection mutex, delaying other commands using it. The gate acknowledges that consequence correctly. T019’s measurement-or-“not measured” requirement makes no unsupported responsiveness guarantee.

I changed no files. I inspected the source and ran in-memory SQLite scope/query-plan checks and fixture inspection. I did not run the application, repository suites, or performance measurements.

NO-GO — narrow and test the retained “anything from an earlier launch” claim.

```
