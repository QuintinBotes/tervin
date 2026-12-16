## Findings

### P1 — The guard counts matches before actions are carried out

**Introduced by this diff.** `crates/tervin-app/src/commands.rs:1656-1666,1857-1863`, `crates/tervin-app/src/state.rs:2431-2444`, `ui/src/lib/triggers.ts:426-452,833-843,874-883`.

**Input:** A global trigger matching `^error:` with `start_thread`, a valid prompt and `attach_output = false`. Eleven separate commands print `error:` within a minute.

**Expected:** Zero Threads start. The trigger remains enabled.

**Actual:** The renderer refuses every launch, but Rust counts the matches and permanently disables the trigger on the eleventh. The notice and audit incorrectly state that its action was carried out ten times.

The same problem affects ordinary `run` triggers held by the five-second cooldown, and opted-in Thread triggers held by the sixty-second cooldown. Counting needs to reflect actual dispatches.

### P1 — Waiting Blocks can produce more than ten launches in a minute

**Pre-existing renderer behaviour, left unresolved by this diff.** `ui/src/lib/triggers.ts:874-901,921-954`, `crates/tervin-app/src/state.rs:2431-2438,2505-2515`.

**Input:** An opted-in Thread trigger matches ten long-running Blocks in separate panes at time zero. An eleventh Block matches 61 seconds later. All eleven finish around second 70.

**Expected:** At most ten Blocks cause launches within that minute. The eleventh trips the guard.

**Actual:** The first ten matches have expired from Rust's counter before the eleventh arrives. All eleven waits were accepted before any launch established the renderer's cooldown. `waitAndStart` does not recheck that cooldown, and `match_refusal` does not count launches. All eleven can request launches without a trip.

This and the preceding finding share a root cause. The minute is measured at the wrong point.

### P2 — Project reload can leave a re-enabled trigger permanently held

**Introduced by this diff.** `crates/tervin-app/src/state.rs:2209-2215,2227-2233,2296-2305`.

**Input:** Process A trips a global trigger and stores it off. A person turns it on in process B. Before A's two-second storage poll, A opens another project.

**Expected:** A observes the off-to-on transition and resumes dispatching.

**Actual:** `reload_project_triggers` directly replaces `global_triggers`, bypassing the re-arm logic in `put_global_in_force`. The subsequent poll sees the current revision and does nothing. Settings reports the trigger enabled while its in-memory guard continues returning `Held`.

### P2 — An outdated switch-off worker can undo a person's re-enable

**Introduced by this diff.** `crates/tervin-app/src/state.rs:2227-2233,2474-2489`, `crates/tervin-app/src/commands.rs:1681-1683`.

**Input:** The guard trips. Its background worker is delayed. During that delay the person saves the trigger off, fixes it and saves it on again. The worker resumes.

**Expected:** The explicit off-to-on transition resolves the original trip.

**Actual:** The worker reads the latest enabled definition by ID and switches it off again with the original timestamp. Revision checking protects intervening field edits, but does not establish that the original trip is still outstanding.

### P2 — Three conflicting saves can leave a tripped trigger enabled on disk

**Introduced by this diff.** `crates/tervin-app/src/state.rs:2454-2496`.

**Input:** Another process saves an unrelated trigger between each of the worker's three reads and conditional writes.

**Expected:** The tripped trigger is durably disabled, or the failure to persist that decision is surfaced.

**Actual:** The worker silently exhausts its retries. The audit already records `off`, the stored trigger remains enabled, and restarting loses the in-memory hold.

### P2 — Recompilation can bring another trigger into force automatically

**Introduced interaction with the existing compilation cap.** `crates/block-engine/src/trigger.rs:61,424-441`, `crates/tervin-app/src/state.rs:2485-2489,2817-2825`.

**Input:** Save 51 valid enabled triggers. The first 50 compile. Trigger 51 is reported as over capacity. One of the first 50 trips.

**Expected:** The guard only removes the tripped trigger from operation.

**Actual:** Recompiling the set admits trigger 51, which can now execute actions without another user decision. Its stored `enabled` flag was already true, so the narrow guarantee against writing `enabled = true` holds. The stronger operational guarantee against switching another trigger on does not.

### P3 — The open Triggers overlay remains stale after a trip

**Introduced integration gap.** `ui/src/App.tsx:990-992`, `ui/src/components/Triggers.tsx:131-145,338-341`.

**Input:** Leave the Triggers overlay open while a global trigger trips.

**Expected:** Its row becomes unchecked and displays the guard problem.

**Actual:** The rail receives the notice, but the overlay retains its original snapshot until reopened or refreshed through a save conflict. The new DOM test starts with an already-tripped snapshot and therefore misses this case.

### P3 — The disclosure description no longer describes the complete widening

**Introduced by this diff.** `crates/tervin-app/src/disclosure.rs:120,760-765,797-800`.

**Input:** Inspect `tervin ctl disclosure` and enable `disclosure.prompt_text`.

**Expected:** The description explains that runtime failure and provider-native refusal reasons are also served.

**Actual:** It still describes only prompts as typed. The implementation now widens additional categories of text.

## Other checks

**#701.** The reported Codex failure is addressed by inspection. `codex/normalize.rs:567-578` constructs `ThreadFailed`, and `disclosure.rs:794-800` now applies the prompt-text setting while preserving `recoverable`. Provider-native refusal reasons follow the same setting. Tervin-authored refusal reasons remain available. The raw unclassified excerpt is removed even when widened, consistent with the written plan. I cannot provide a broader search for previously unidentified disclosure vulnerabilities.

**Concurrency and compatibility.** I found no lock cycle in the new event-handler and switch-off paths. The pane write guard is released before `handle_block_events`, and the loop-guard mutex is released before spawning the worker. Existing stored trigger sets deserialize with `tripped = None`. Project TOML retains its separate schema. The ordinary enabled-save path clears `tripped` correctly.

**Waiting actions.** While the guard remains tripped, both the command-write and Thread-launch paths check the recorded match again. The outstanding timing problem is when dispatches are counted.

This was a read-only static review against `cc42324c`. `git diff --check` passed. I did not run the Rust or React test suites or modify files.

**NO-GO**