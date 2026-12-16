# fix-security-11: review of the merge with v3-p4-models 4c270699 (Codex, gpt-6.3-astra)

Resolution: the `RefuseOnly` refusal returns through `decided(...)` (a `Preview`), after every
deny rule that speaks here and the Role's plan-only refusal; `preview` under `RefuseOnly` reads the
same refusal, with the rule named only where one answered (assertions in
`a_request_no_yes_can_reach_is_refused_and_held_for_nobody`). `put_in_force_if` against
rules-trial's `meet`, `edit_rules` and `vouch`: no lock cycle (the review's lock table below).

## Disposition

| # | Finding | Read as | What was done |
|---|---|---|---|
| 1 | `meet`'s `kv_get` can wait on the app's store mutex past a hook deadline | pre-existing in rules-trial, not this resolution | Not changed; listed for the coordinator. |
| 2 | ACP agent that closes stdout but keeps running: its held question keeps waiting, so a later wider approval is granted | pre-existing in this branch's #621 fix (reader EOF did not signal `closing`) | Fixed: the reader signals `closing` when it ends. `acp_session.rs` `a_question_whose_agent_hung_up_its_output_stops_waiting_for_a_person`, seen failing first. |
| 3 | ctl immediate allow does not recheck the pane's directory after the audit write; project A's allow can run in B, and the dispatch then misses its Block | pre-existing (base and rules-trial) | Not changed; listed. |
| 4 | an evaluation can pair an old rule snapshot with a grant published after a new deny | pre-existing | Not changed; listed. |

---

Reviewed `6384d460` against `HEAD^1` and `HEAD^2`, including the uncommitted `policy.rs` correction and preview assertions. Read-only inspection throughout. No Cargo commands or tests run.

**The `RefuseOnly` resolution is correct. I found no lock inversion involving `put_in_force_if`.** There are, however, three blocking correctness issues in the combined tree, all inherited from one of the parents.

## Findings

### P1 — Project discovery can delay a denial past the hook deadline

**Already present in `HEAD^2` (rules-trial).**

- `crates/tervin-app/src/state.rs:3491`
- `crates/tervin-app/src/project_rules.rs:406,417`
- `crates/block-engine/src/store.rs:2088,2763`
- `crates/rules-engine/src/policy.rs:914`

**Input:** An unopened project has a valid policy file. Another SQLite connection holds `BEGIN IMMEDIATE`. The recorder is already attempting an audit insert against that database. A Claude Code hook requests `make deploy`, which an existing user rule denies.

`meet` synchronously calls `kv_get`. Although SQLite can ordinarily service that read alongside a writer, the application's shared `Store::conn` mutex is held by the recorder's blocked insert. Discovery can therefore wait through SQLite's five-second busy timeout before reaching the deny rule. Concurrent rule editing can introduce another wait through `editing`.

The older hook's five-second deadline is documented at `crates/agent-runtime/src/claude/hooks.rs:58-75`. The existing test at `crates/tervin-app/tests/rules_edited_from_the_window.rs:1036` holds an external writer but leaves the application's connection available.

**Recommendation:** Keep enforcement of discovered restrictions independent of a blocked store connection and an editor waiting on persistence. Extend the contention test to include an outstanding application-side write.

### P1 — An ACP session with a closed protocol stream can still receive a standing grant

**Already present in `HEAD^1` (fix-security-11).**

- `crates/agent-runtime/src/acp/mod.rs:449-453,1118-1120,1303-1325`
- `crates/tervin-app/src/state.rs:3248-3261`
- `crates/tervin-app/src/commands.rs:3921-3929`

**Input:** An ACP agent requests `rm -rf build` with `allow_once`, then closes stdout while its process remains alive. Approve the pending request for Workspace.

The reader sets `running = false` and clears outgoing RPC waiters, but never signals `closing`. The incoming permission task can consequently remain blocked on the arbiter. `Holds::release` successfully sends to that task, and `put_in_force_if` publishes the grant. The subsequent ACP response is guaranteed to fail because `write` checks `running`.

This is a concrete disconnect that Tervin has already observed. The existing process-exit test at `crates/agent-runtime/tests/acp_session.rs:2112` does not exercise it.

**Recommendation:** Signal closure when the protocol reader terminates, and test approval after EOF while the child remains alive. Also signal closure before potentially lengthy container cleanup in the reaper.

### P1 — A project-scoped allow can execute in another project and lose ledger attribution

**Already present in `HEAD^2` for scoped authorization. The underlying stale-directory behavior exists in `HEAD^1`.**

- `crates/tervin-app/src/ctl.rs:1571-1578,1622-1645`
- `crates/tervin-app/src/origin.rs:517-525`
- `crates/tervin-app/src/ctl/ask.rs:471-501`

**Input:** Project A has an approved exact allow for `rm -rf build`. Project B denies that command. Submit the command through `ctl` while the pane is in A. During the audit write, change the pane's directory to B.

The immediate-allow path rechecks secure input after recording but never rechecks the pane's directory or host. The command can reach B under A's authorization. The dispatch also retains A's directory, so `Origin::fits` rejects B's resulting Block, which can subsequently appear human and ungated.

The held-approval path already checks the directory again after recording.

**Recommendation:** Revalidate the pane's execution context after persistence and before dispatch. Refuse or reevaluate if it changed.

### P2 — An evaluation can combine an old rule snapshot with a newly published grant

**Already present in `HEAD^1`, `policy.rs:963-969`.**

- `crates/rules-engine/src/policy.rs:1113-1127,1367-1373,1441-1464`

**Input:** One `rm -rf build` request awaits approval. A second identical request reads the rules, finding no deny, and pauses immediately after `drop(rules)`. Install a matching deny, then approve the first request for Task. Resume the second evaluation.

The second evaluation can consume the new grant without observing the new deny. There was no instant when that grant existed without the deny.

The new single rule snapshot correctly keeps deny, ask and allow rules internally consistent. It does not extend that consistency to grant publication. Existing semantics explicitly preserve earlier held requests, so the first approval itself is legitimate.

**Recommendation:** If evaluations require a consistent rules-and-grants snapshot, validate a rule-set generation before returning a grant-based allow, retrying when it changed.

## RefuseOnly review

All three entry points use the corrected decision body at `crates/rules-engine/src/policy.rs:933-1012`.

| Input under `RefuseOnly` | Result |
|---|---|
| Matching enabled deny that speaks here | Deny with the rule's reason and name |
| Matching deny scoped exclusively elsewhere | Falls through to the applicable refusal |
| Plan-only Role refusing a change | Role refusal, no rule |
| Low-risk command, matching allow, standing grant, forced ask or token limit | `NO_YES_REACHES`, no rule |

The `decided` helper copies `matched_rule` into `Preview.rule` at lines 1014–1022. Every refusal returns before grant lookup, classification, `before_held` and pending insertion at lines 1256–1265.

The ACP option selection at `acp/mod.rs:1967-1982` preserves this behavior. The arbiter records the denial through `state.rs:3612-3618`.

The new preview assertions at `policy.rs:2437-2445` are appropriate. I would additionally test `evaluate_waiting` with a callback that panics if invoked, including matching and nonmatching project scopes.

One distinction worth retaining is that `try-command` explicitly uses `Answering::Policy` at `commands.rs:3336`. The engine's `preview(..., RefuseOnly)` supports the refusal semantics independently.

## Lock ordering

`R` denotes a read guard and `W` a write guard. Sequential acquisitions below release the preceding guard unless nesting is explicitly indicated.

| Path | Acquisition order |
|---|---|
| `resolve_held` | Atomic clear generation → `pending W` → release. `policy.rs:1297-1309` |
| Approval recorder job | `Store::conn` during recording → release → `grants W` **holding** `Holds::waiting` during delivery → generation check and publication. `commands.rs:3921-3929`, `policy.rs:1367-1373` |
| `decide` | `rules R` → release → `vouch R` clone → release → `grants R` candidate copy → release → optional vouch callback. `policy.rs:1054-1134,1441-1464` |
| Holding a request | `Holds::waiting` → release → recorder enqueue → `pending W`. `state.rs:3572-3589`, `policy.rs:1256-1265` |
| `meet` | `rules R` snapshot → release → `Store::conn` read → release → `edit_rules`. No `TURN`. `project_rules.rs:355-436` |
| `edit_rules` | `editing` held across `rules R` clone, callback and `rules W` swap. The rules guards do not span the callback. `policy.rs:910-918` |
| Project reload and answer | `TURN` surrounds reads, persistence and editing. The edit callback can acquire `Store::conn` under `editing`. `project_rules.rs:183-235,267-292,307-344` |
| Vouch callback | Filesystem reads and `Store::conn`, with engine guards released. `project_rules.rs:442-498` |
| Grant clearing | `grants W` → atomic generation increment → clear or retain. `policy.rs:1419-1434` |
| Banner | `Holds::waiting` → release → `pending R`. `state.rs:3303-3309` |

**No deadlock cycle found.** No production path takes `grants` while holding `Holds::waiting`. The recorder's enqueue operation does not wait for the queued job, and recording completes before grant publication acquires its locks.

An immediately repeated request must pass the grants read lock before inheriting a grant. A concurrent clear either removes an already published grant or invalidates the unpublished grant's generation. Both orderings are correct.

## Remaining checks

- **`resolve_request`** preserves record-before-release and conditional grant publication.
- **`origin.rs`** retains reservation and settlement on both immediate and approved submissions. The previously documented one-second settlement limitation remains unchanged at `origin.rs:451-472`.
- **`banner_due` and `is_waiting`** correctly suppress banners for already-resolved, disconnected and expired requests at check time. The existing interval between checking and posting remains.
- **Merge commit alone** has the `Decision`/`Preview` return-type mismatch. The current uncommitted correction fixes it.

The merge resolution itself is sound. I would withhold approval of the combined tree because of the inherited P1 issues above, particularly the ACP disconnect and denial-deadline cases.

**NO-GO**