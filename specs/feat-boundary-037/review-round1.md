# Review of the built diff, round 1

One read-only Codex review (`gpt-6.3-astra`, high effort) of `e9e2b5d7`, the edited-request commit and
the Thread commit, on 2026-12-22, as the owner's rule of 2026-12-10 asks. No second review was asked
for: what follows the verdict's findings was checked by tests and not by the reviewer.

## What was done with each finding

**Part 1, GO.**

- P2, `git -C repo clean -X` with a standing grant: there before this change, and left. Making the
  classifier's clean finding read `-X` would loosen the answer where the rule is switched off. Bare
  `git clean -X` now asks.
- P3, three classifications of one line under the rules lock: left. It is the cost of one decision.

**Part 2, NO-GO.**

| Finding | Introduced here | Answer |
|---|---|---|
| P2, finishing A clears the edit on B, and B says it is being recorded | yes | Fixed: the edit and the wait are kept by request id. `finishing_one_request_leaves_the_edit_typed_into_the_next_one` |
| P2, a step can miss its answer for good | no | Fixed: the runner no longer waits for the list before it listens. `an_answer_given_elsewhere_while_the_list_is_being_read_still_reaches_the_step` |
| P2, a losing answer ends the run before the winning one arrives | no, made likelier | Fixed: `unknown` stands only if no other answer comes within a second. `an_answer_that_lost_to_another_window_does_not_end_the_run_before_the_one_that_won` |
| P2, "Stop the agent" can fail to stop it | no | Fixed: it reads its own answer. `stopping_an_agent_at_its_limit_stops_it_though_another_request_is_answered_meanwhile` |
| P2, a run's description names the original line while the edited one runs | no | Not fixed. Reported to the coordinator |
| P3, answered ids are kept for ever | yes | Fixed: dropped once a newer read has been applied |
| P3, the commit does not build on its own | yes | Fixed: the commit was rebuilt before it was pushed, so its sha is not the one reviewed |

**Part 3, NO-GO.**

| Finding | Introduced here | Answer |
|---|---|---|
| P1, the only copy of an event the host could not store is left out | yes | Fixed: the host says which (`thread://unstored`) and the window holds it. `when_it_began_what_was_last_said_and_what_could_not_be_stored_stay_whatever_their_age`, `a_drawn_event_the_store_refused_is_said_to_be_the_only_copy` |
| P2, the window counts heartbeats towards the 5,000 and the host does not | yes | Fixed. `heartbeats_do_not_count_towards_the_cap` |
| P2, the 15,000 ceiling can drop a plan, a refusal, a cost report or a state | yes | Fixed: it bounds tool calls and file reads alone. `only_tool_calls_and_reads_are_cut_from_a_long_run_and_a_plan_waiting_on_you_is_not` |
| P2, an old event comes back as the newest, and twice | yes | Fixed. `a_live_event_older_than_everything_read_does_not_come_back_as_the_newest`, `a_heartbeat_the_read_folded_away_does_not_come_back_after_what_ended_it` |
| P2, a second observation erases the count and the cursor | yes | Fixed. `another_observation_keeps_what_is_said_to_be_missing` |
| P2, unreadable rows are counted twice, and can hide the way to older ones | yes | Fixed. `a_row_that_could_not_be_read_is_not_also_counted_as_not_shown`, `newest_rows_nobody_can_read_still_lead_to_the_older_ones_that_can_be` |
| P2, the reasoning meter comes back | yes | Fixed. `the_reasoning_meter_does_not_come_back_when_what_ended_it_is_left_out` |
| P2, a waiting agent shows an old question | yes | Fixed: the newest thing it said is held. `when_a_thread_began_and_what_its_agent_last_said_are_read_whatever_their_age` |
| P2, a missing first event changes the duration and the Graph | yes | Fixed: the oldest event is held. The same test |
| P2, many presses that show nothing | yes | Fixed: one press reads on until it finds one. `one_press_goes_on_past_events_that_are_held_already` |
| P3, last activity; grouping across a gap | yes | Left: cosmetic, and the panel says events are missing |
| P3, the timeline scrolls to the newest event while older ones are read | no | Left |
| P3, pages asked for stay in memory | yes | Left: a page is there because somebody asked for it, and leaves with the panel |
| P3, a count whose rows retention removed since | yes | Left: the last page says there are no earlier events |
| P3, the opening query's cost grows with the history | yes | Measured on 100,000 rows on a real file, on this Mac at a load of about 55: 117 ms for output, 145 ms for tool calls, 265 ms for heartbeats, against 5 ms for the old read. Not improved. Graph reads each unloaded Thread once |

## The verdict as given

Reviewed all three commits against their parents and the current branch at `52ffe6e6`, including the plan, repository rules and earlier review findings. Read-only throughout. No files changed, tests run or database benchmarks performed. The SQL cost assessment below is from the queries and schema.

**The approval audit ordering is sound. The main blockers are cross-window answer handling and the correctness of partial Thread history.**

## Part 1 — Git rules (`e9e2b5d7`)

### The stricter-only claim holds

I found no previously held line that becomes permitted, including with a rules file, a standing grant or a switched-off rule.

- [policy.rs:346–367](crates/rules-engine/src/policy.rs#L346) preserves the existing matching path and adds the Git reader only to `holds_back`. Allow rules use a separate method.
- [policy.rs:1154–1165](crates/rules-engine/src/policy.rs#L1154) and [1192–1223](crates/rules-engine/src/policy.rs#L1192) preserve denial precedence, enabled filtering, switch handling and the precedence of mandatory approval over grants.
- The previous Force push reader remains equivalent. The clean regex gains `X` and loses no existing match.
- No serialized rule representation changes.

The explicitly listed US1.2 inputs are covered, including the global Git options, short clusters, positive refspec and uppercase program name.

### P2 — Capital `-X` coverage stops at the raw regex

**Pre-existing gap, partially fixed by this commit.**

[policy.rs:1744](crates/rules-engine/src/policy.rs#L1744), [git.rs:1867–1872](crates/rules-engine/src/git.rs#L1867), [git_others.rs:552](crates/rules-engine/src/git_others.rs#L552).

Give a standing workspace grant for `git -C repo clean -X`, in a repository configured with `clean.requireForce=false`, then evaluate the same line again.

The regex requires `git` immediately followed by `clean`. The Git reader treats uppercase `-X` as an unread option, without producing the `CLEAN` finding. The legacy reading also misses it. The standing grant can therefore answer.

The bare `git clean -X` test passes because of the regex alone, as its own comment acknowledges at [policy.rs:3893](crates/rules-engine/src/policy.rs#L3893).

The earlier policy design explicitly included capital `X` in the clean mark. The narrower built plan promises the regex plus recognized findings, which this implementation satisfies. I would extend the reader's clean finding and test the wrapped form under a grant.

### P3 — Repeated classification under the rules lock

**Introduced.** [git.rs:143–151](crates/rules-engine/src/git.rs#L143), [policy.rs:1193–1197](crates/rules-engine/src/policy.rs#L1193).

An ordinary command missing all three regexes can now invoke `every_reason` three times, each performing four readings, before ordinary classification. Previously only Force push incurred that extra work. Compute the reasons lazily once per decision.

**Part 1 verdict — GO for the stated stricter-only change.** The wrapped capital-X limitation remains.

## Part 2 — Edited approvals (`41e3257a`)

### What holds

The host removes the request under the engine's lock, records the original denial, waits for the recorder's answer and returns edited text only on success. A rejected write returns `denied` with a null command. The runner validates the edited line and loops through evaluation again.

See [policy.rs:1423–1439](crates/rules-engine/src/policy.rs#L1423), [commands.rs:4884–4933](crates/tervin-app/src/commands.rs#L4884), [recorder.rs:52–78](crates/tervin-app/src/recorder.rs#L52) and [steprunner.ts:1081–1101](ui/src/lib/steprunner.ts#L1081).

I found no path that executes edited text on the original approval.

The pending-list generation and per-ID filtering also handle the delayed older-list cases on the current tree. The sheet's refusal message is keyed by request ID, and the pane card is mounted with the request ID as its React key.

### P2 — Finishing A can erase an edit on B

**Introduced by the immediate-removal ordering, exposing an existing unkeyed cleanup.**

[store.ts:8698–8703](ui/src/lib/store.ts#L8698), [ApprovalSheet.tsx:213–228](ui/src/components/ApprovalSheet.tsx#L213), [ApprovalSheet.tsx:333–343](ui/src/components/ApprovalSheet.tsx#L333).

1. The sheet has two editable step requests, A and B.
2. Answer A. The host returns successfully.
3. The store removes A immediately, displaying B, while A's follow-up list read remains outstanding.
4. Type an edit into B. The textarea remains editable while `busy` is true.
5. A's read completes. A's handler calls `setEdited(null)`, clearing B's draft.

B also displays **“Recording your decision…”** and has disabled decision buttons during A's outstanding read, despite nobody having answered B. See [ApprovalSheet.tsx:644–651](ui/src/components/ApprovalSheet.tsx#L644).

Key all transient state by request ID, or mount the sheet with a request ID key. Clear only the draft belonging to the completed invocation.

### P2 — A step can miss its answer permanently

**Pre-existing, still open.**

[steprunner.ts:440–462](ui/src/lib/steprunner.ts#L440), [473–484](ui/src/lib/steprunner.ts#L473), [1054–1061](ui/src/lib/steprunner.ts#L1054), [1161–1181](ui/src/lib/steprunner.ts#L1161), [store.ts:8712–8719](ui/src/lib/store.ts#L8712).

1. Window W1 raises step request A and awaits `refreshApprovals()` inside `evaluate`.
2. W2 learns of A through another pending-list refresh and answers it with an edit.
3. W1 receives `re_evaluate` for A, then receives an answer for B.
4. W1's original list read completes. Only now does the runner subscribe.
5. Its seed is B's answer. A has already left the engine and will never produce another answer.

The runner waits indefinitely, although the original denial is recorded and the edited command has been returned to W1.

Preserve terminal answers by request ID until consumed, or establish the subscription before awaiting the list round trip.

### P2 — A losing resolver can terminate the runner before the winning answer arrives

**Pre-existing race, made easier to encounter by the new audit wait.**

[commands.rs:4682](crates/tervin-app/src/commands.rs#L4682), [4908–4934](crates/tervin-app/src/commands.rs#L4908), [4591–4609](crates/tervin-app/src/commands.rs#L4591), [steprunner.ts:1158–1178](ui/src/lib/steprunner.ts#L1158).

1. W1 owns a running workflow waiting on A.
2. W2 edits A. The host takes A and waits for its audit write.
3. W1 answers the still-visible A. Its resolver receives `unknown` immediately.
4. W1 publishes `unknown`. The runner accepts it as its first terminal response and stops.
5. W2's successful `re_evaluate` reaches W1 too late.

Removing an unknown ID from the sheet is correct. Using that resolver's losing response as the result of the running step loses the actual decision.

### P2 — “Stop the agent” can fail to stop it

**Pre-existing, still open in another approval consumer.**

[TokenLimit.tsx:88–92](ui/src/design/tervin/TokenLimit.tsx#L88), [store.ts:8698–8703](ui/src/lib/store.ts#L8698).

Press Stop on token-limit request A. The denial succeeds. While its refresh is outstanding, another window answers B. The handler resumes, reads `lastApprovalAnswer`, finds B and skips `threadInterrupt(A.thread_id)`.

The sheet and pane card now use their invocation's returned answer. This consumer needs the same correction. [useAgents.ts:804–809](ui/src/surfaces/agents/useAgents.ts#L804) has the less consequential equivalent for its approval toast.

### P2 — Workflow status can name the original command while executing the edit

**Pre-existing.**

[steprunner.ts:551–557](ui/src/lib/steprunner.ts#L551), [662–665](ui/src/lib/steprunner.ts#L662), [1098–1101](ui/src/lib/steprunner.ts#L1098), [916–921](ui/src/lib/steprunner.ts#L916).

Edit a held `terraform apply` step to `terraform plan`. Once the latter passes Rules, the runner submits `terraform plan`, but its running description still obtains the command from the original `run.steps`. A failure description can likewise attribute the result to `terraform apply`.

This contradicts the audit and the actual submitted command.

### P3 — Answered request IDs accumulate indefinitely

**Introduced.** [store.ts:5269–5286](ui/src/lib/store.ts#L5269).

`approvalReads.ended` gains an entry per terminal answer and has no removal path. Once an applied read has advanced beyond an entry's generation, the existing stale-read guard makes that entry unnecessary.

### P3 — The second commit cannot build independently

**Introduced in `41e3257a`, corrected in `efa4b7e9`.**

In `41e3257a`'s `ui/src/lib/store.ts`, `read` is used at lines 8568–8570 but declared inside `resolveApproval` at line 8628. Lines 8686–8687 contain executable `if` statements directly in the store object literal.

The third commit moves both pieces into the correct functions. The current tree contains the correction, but checking out the approval commit alone breaks the UI.

**Part 2 verdict — NO-GO.** The host ordering passes. The renderer and runner still have user-visible races.

## Part 3 — Long Threads (`efa4b7e9`)

### P1 — Eviction can destroy the only remaining copy of a live event

**Introduced.**

[commands.rs:7797](crates/tervin-app/src/commands.rs#L7797), [7931–7938](crates/tervin-app/src/commands.rs#L7931), [store.ts:5421–5436](ui/src/lib/store.ts#L5421).

1. The host emits an `agent.message` or `runtime.unclassified` event.
2. Its SQLite append fails, for example because the disk is full. The drain ignores the append result.
3. Storage recovers and 5,000 subsequent events arrive.
4. The window evicts the original event and counts it as recoverable history.
5. Paging cannot retrieve it because SQLite never stored it.

Previously the live window retained that event. This change can lose the last copy while the Thread is still open. The observed-agent path also explicitly broadcasts after persistence failure at [commands.rs:1477–1485](crates/tervin-app/src/commands.rs#L1477).

Eviction needs evidence of persistence, or a separately retained record of events that failed to persist.

### P2 — The UI and SQL disagree about what constitutes 5,000 events

**Introduced.**

[store.rs:1839–1849](crates/block-engine/src/store.rs#L1839), [store.ts:5421–5426](ui/src/lib/store.ts#L5421), [5440–5452](ui/src/lib/store.ts#L5440).

Take exactly 5,000 `command.output` events followed by two `reasoning.progress` events.

SQL selects all 5,000 ordinary events and both heartbeats. `withinCap` counts the array length of 5,002 and removes two output events. The live reducer does the same.

The result holds only 4,998 ordinary events and reports two omissions. The existing heartbeat test does not assert this boundary.

Count backwards over non-heartbeat events to establish the common boundary.

### P2 — The 15,000-row exception can discard the event establishing a waiting plan

**Introduced regression for recorded Threads.**

[store.rs:1849–1877](crates/block-engine/src/store.rs#L1849), [store.ts:9832–9836](ui/src/lib/store.ts#L9832), [SpecsSurface.tsx:247–279](ui/src/surfaces/specs/SpecsSurface.tsx#L247).

Store `thread.started`, `user.prompted`, `plan.proposed`, then 20,000 retained tool events and a final `thread.state` of `waiting_for_permission`.

The SQL truncates the plan and adds back only the opening and prompt. The waiting state survives. `threadsAwaitingPlan` no longer identifies the Thread as waiting on a plan, and Specs cannot display the proposal. Loading earlier events into the panel does not repair either reader.

The previous oldest-first read contained the proposal. The new test's `threadsNeedingUser` assertion checks Thread state, which does not establish that the waiting plan survived.

The ceiling is documented. The unconditional preservation claim is still false.

The same ceiling creates further regressions:

- An early refusal disappears from Specs at [SpecsSurface.tsx:293–307](ui/src/surfaces/specs/SpecsSurface.tsx#L293).
- A sole early cost report can disappear from Usage entirely at [useUsage.ts:93–95](ui/src/surfaces/usage/useUsage.ts#L93). The partial-history warning is constructed only after that early return.
- The latest state-bearing event can itself be older than 20,000 retained events. A direct open can default to `completed` at [store.ts:9192](ui/src/lib/store.ts#L9192).

### P2 — The history merge can append old events as new and duplicate them during paging

**Introduced.**

[store.ts:5440–5451](ui/src/lib/store.ts#L5440), [ThreadPanel.tsx:125–148](ui/src/components/ThreadPanel.tsx#L125).

Concrete input:

- SQLite has output events `1…5001`.
- The window has heard event `1` only, before reading history.
- The page returns `2…5001`, with one omitted event.

`newestRead` is `-1`, so `fromPage` appends event `1` after `5001`. Applying the cap drops `2`. The result is `3…5001, 1`, reporting two omissions.

The next earlier page returns `1, 2`. The panel prepends these to its copied tail, which already contains `1`. Event `1` is now present twice and out of chronological order.

A related ordinary case involves heartbeats. Given stored heartbeats H1, H2, H3 followed by a message, the page retains H1 and H3. A window that heard H2, H3 and the message re-appends H2 after the message because heartbeats are outside `MAY_OMIT`. This can reactivate an obsolete reasoning meter.

An ID intersection alone cannot establish which side of a snapshot an absent event belongs to.

### P2 — A second observation erases the omission count and paging cursor

**Introduced by adding history metadata without preserving it on this existing update path.**

[store.ts:8836–8869](ui/src/lib/store.ts#L8836), [scf.rs:1047–1056](crates/tervin-app/src/scf.rs#L1047), [App.tsx:926–930](ui/src/App.tsx#L926).

Follow an SCF run producing 6,000 agent messages. The live cap leaves older messages out and records their count and cursor. When SCF reports completion, the host emits another Thread observation.

`observeThread` constructs a fresh `ThreadView`, carrying forward `events` but losing `eventsOmitted`, `eventsBefore`, `eventsUnreadable` and `eventsCut`.

The history is still incomplete, but its warning and Show earlier events control disappear. Reopening the existing view need not reload it because it now looks like a live, already-read row.

### P2 — Unreadable rows are counted incorrectly across pages

**Introduced.**

[store.rs:1885–1911](crates/block-engine/src/store.rs#L1885), [ThreadPanel.tsx:129–164](ui/src/components/ThreadPanel.tsx#L129).

Take 6,000 ordinary events with event 900 undecodable. The initial page holds `1001…6000` and reports 1,000 omitted.

The first earlier page reads `501…1000`, yielding 499 decoded events and one unreadable row. The UI computes `1000 − 499 = 501` earlier events still missing and separately reports one unreadable row. Only 500 rows remain unvisited.

There is also a cursor failure when all 5,000 newest rows are unreadable. `edge_id` becomes `None` even when readable older rows exist. The initial page then offers no route to them. The earlier-page implementation correctly permits an undecodable cursor row, but the initial one does not.

### P2 — An omitted `agent.message` can resurrect the live reasoning meter

**Introduced.**

[store.ts:5409–5417](ui/src/lib/store.ts#L5409), [ThreadPanel.tsx:540–565](ui/src/components/ThreadPanel.tsx#L540), [1204](ui/src/components/ThreadPanel.tsx#L1204).

Feed a reasoning heartbeat, an ordinary agent message ending that reasoning stretch, then 5,000 command-output events without a tool request or terminal event.

The heartbeat survives. The message clearing it is omitted. Recomputing `reasoning.live` makes the panel report that the agent is thinking again.

The new `eventsOmitted` condition suppresses an absence sentence. It does not repair the live meter.

### P2 — A waiting agent can display an obsolete question

**Introduced.**

[useAgents.ts:274–280](ui/src/surfaces/agents/useAgents.ts#L274), [883–900](ui/src/surfaces/agents/useAgents.ts#L883), [Agents.tsx:185–188](ui/src/design/tervin/Agents.tsx#L185).

Feed message A, a `file.read`, message B, then 5,000 output events. Leave the Thread in `awaiting_input` without a pending approval.

Message A stays because it precedes the read. Message B disappears. The Agents waiting card now presents A as the newest thing the agent said.

This is a direct counterexample to the claim that only the timeline derives information from omitted kinds.

### P2 — A missing first event changes duration and historical Graph membership

**Introduced.**

[useAgents.ts:205–219](ui/src/surfaces/agents/useAgents.ts#L205), [fleet.ts:116–117](ui/src/surfaces/graph/fleet.ts#L116), [428–435](ui/src/surfaces/graph/fleet.ts#L428), [464–469](ui/src/surfaces/graph/fleet.ts#L464).

Use a retained Thread whose original opening has already aged out. Its first remaining event is an agent message at 09:00, followed by 5,000 events starting at 10:00 and ending at 11:00.

The message is omitted with `eventsCut = false`. Agents measures one hour instead of two. Establish a Graph playhead at 09:30 using another Thread and the first Thread disappears from that historical view.

These readers need the earliest retained timestamp independently of the displayed event list.

### P2 — Sparse older history can require many presses that reveal nothing

**Introduced.**

[store.rs:1885–1910](crates/block-engine/src/store.rs#L1885), [ThreadPanel.tsx:139–174](ui/src/components/ThreadPanel.tsx#L139).

Store one omittable message followed by 14,000 retained tool events and 5,000 newest events. The panel reports one missing event.

The initial cursor is at the newest-page boundary. Each earlier read walks 500 already-held tool events. The first 28 presses reveal no additional event and leave the count at one. Only the next reaches the missing message.

The cursor is contiguous in SQL, but it is poorly matched to a sparse retained set.

### P3 — Additional reader and paging defects

All introduced by Part 3 unless otherwise specified.

- **Last activity.** An omitted command completion followed by 5,000 state events can leave an older retained event as the Thread card's apparent latest action. [useThreads.ts:387](ui/src/surfaces/terminal/useThreads.ts#L387), [579–591](ui/src/surfaces/terminal/useThreads.ts#L579).
- **Consecutive grouping.** Two identical retained events separated by an omitted message become one consecutive run. [ThreadPanel.tsx:662–677](ui/src/components/ThreadPanel.tsx#L662).
- **Reading position.** Every new visible event forces a scroll to the bottom, including while someone is reading earlier pages. The unconditional scrolling existed before, and the new dependency continues it under the cap. [ThreadPanel.tsx:646–651](ui/src/components/ThreadPanel.tsx#L646).
- **Unbounded browsing.** Each earlier page is accumulated in component state. Reading all 100,000 rows eventually retains and renders the whole history, with repeated array copies. [ThreadPanel.tsx:122–148](ui/src/components/ThreadPanel.tsx#L122).
- **Stale history after retention.** If the cursor survives but older omitted rows have been pruned, the empty last page says “There are no earlier events.” It does not reconcile the previously counted missing history or explain that those records are unavailable. [ThreadPanel.tsx:156–164](ui/src/components/ThreadPanel.tsx#L156).

### SQL correctness and cost at 100,000 rows

The transaction is a genuine improvement. The initial selection, supplemental rows and count share a SQLite snapshot. The earlier query scopes its cursor to the Thread and uses strict rowid ordering. Equal timestamps do not create an ordering ambiguity.

The existing `events_thread` index supports ordered rowid traversal within a Thread. See [store.rs:478–497](crates/block-engine/src/store.rs#L478).

| Operation | Cost on a 100,000-row Thread |
|---|---|
| Find newest boundary | Scans backwards until 5,000 non-heartbeats are found. Potentially the entire Thread. |
| Select retained events | Can inspect all 100,000 rows when most older events are omittable. |
| Check `file.read` adjacency | Up to roughly 95,000 correlated successor lookups for an output-heavy Thread. Indexed lookups are possible, so a quadratic scan is not established. |
| First/newest heartbeats | Two grouped reads with JSON extraction where applicable. No matching composite expression index. |
| Count older events | Another traversal of roughly 95,000 rows in the ordinary output-heavy case. |
| Read an earlier page | Indexed cursor lookup and descending range scan, generally inexpensive, except when skipping many heartbeats. |

**P3 — The opening query's work remains proportional to history size.** [store.rs:1834–1901](crates/block-engine/src/store.rs#L1834). The result-size ceiling does not bound the scan or successor probes. This work occurs while holding the shared connection mutex, and Graph initiates reads for every unloaded Thread at [useFleet.ts:204–211](ui/src/surfaces/graph/useFleet.ts#L204).

I would require a real query-plan and timing check on output-heavy, heartbeat-heavy and tool-heavy 100,000-row histories before making a responsiveness claim. I did not measure execution time.

For the remaining readers, ordinary `MAY_OMIT` eviction preserves the cost snapshots, token baseline, plans, explicit permission events, handoff receipts, tool calls and `file.read` predecessor needed by Code. Their outstanding problem is principally the separate recorded-history ceiling.

## Final verdicts

| Part | Verdict | Reason |
|---|---|---|
| 1 — Git rules | **GO** | Monotonic tightening holds. Wrapped capital `-X` remains a pre-existing coverage limitation. |
| 2 — Edited approvals | **NO-GO** | Correct audit ordering, but answers can be lost and one request can disturb another's draft. |
| 3 — Long Threads | **NO-GO** | Possible loss of unpersisted events, incorrect history merges and counts, missing waiting context, and false statements from semantic readers. |
