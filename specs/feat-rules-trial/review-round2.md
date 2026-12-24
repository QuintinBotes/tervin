# Review round 2: merge of v3-p4-models and fix-security-10, and #620

Codex `gpt-6.3-astra`, reasoning high, read-only, 2026-12-16. Brief: `/private/tmp/claude-501/-Users-quintinbotes-projects-review-voice/1f58822e-622a-4f83-b37a-5c4240133425/scratchpad/feat-rules-trial/brief2.md` (the combined diffs of 43b9ec75 and d16a81fc, and 7dff3f32). One review, per the owner's override.

## Verdict, verbatim

## P1 — Security

1. **Policy discovery can delay a denial past the hook deadline. Introduced by `7dff3f32`.** [state.rs:3474](crates/tervin-app/src/state.rs#L3474), [project_rules.rs:380–381](crates/tervin-app/src/project_rules.rs#L380)
   - **Input:** An unopened project has a valid policy file. Another SQLite connection holds `BEGIN IMMEDIATE`. A Claude Code hook on a version before 2.1.295 requests a command already denied by a user rule.
   - **Observed:** `ground_for` synchronously reloads the policy and attempts `append_audit` before the engine evaluates the existing deny. SQLite's five-second busy timeout exhausts the hook deadline, allowing the older runtime to proceed unchecked.
   - **Expected:** The denial reaches the hook without waiting for SQLite, as required by `denial_first.rs`.

2. **A failed policy-load audit silently bypasses project restrictions. Pre-existing failure behavior, newly exposed by `7dff3f32`.** [project_rules.rs:235–238](crates/tervin-app/src/project_rules.rs#L235), [project_rules.rs:381](crates/tervin-app/src/project_rules.rs#L381)
   - **Input:** An unopened project denies `git status`. SQLite rejects only audit inserts whose phase is `project_rules_loaded`.
   - **Observed:** `put_in_force` correctly leaves the rule set unchanged. `meet` discards the returned `problem`. The command receives an ordinary allow, whose own audit succeeds.
   - **Expected:** Refuse the action when the discovered restrictions cannot be installed or enforced. Preserve record-before-act.

3. **A worktree-only directory defeats repository policy discovery. Incomplete fix in `7dff3f32`; the missing enforcement pre-existed.** [project_rules.rs:357–365](crates/tervin-app/src/project_rules.rs#L357)
   - **Input:** Unopened repository `R` denies `git status`. Its registered worktree `W` contains a newly created `W/generated` directory, with no corresponding `R/generated`. Submit `git status` from `W/generated`.
   - **Observed:** `canonicalize(R/generated)` fails, so `meet` returns before visiting `R`. The command is allowed.
   - **Expected:** Discover and enforce `R`’s deny even when the corresponding subdirectory exists only in the worktree.

4. **An approved allow crosses into a nested repository in a worktree. Pre-existing for Threads, newly reachable through ctl in `7dff3f32`.** [project_rules.rs:410–431](crates/tervin-app/src/project_rules.rs#L410), [ctl.rs:1473–1475](crates/tervin-app/src/ctl.rs#L1473)
   - **Input:** Approve `R`’s exact allow for `rm -rf build`. `W/vendor` is an independent checkout with its own `.git`, while `R/vendor` is an ordinary directory. Submit the command from `W/vendor`.
   - **Observed:** `vouches` checks `R/vendor/.git`, overlooking `W/vendor/.git`. The parent project's allow decides the command.
   - **Expected:** Ask for approval. The actual checkout boundary must disqualify the parent allow.

5. **The first agent request can precede worktree registration. Pre-existing, still uncovered by #620.** [commands.rs:6266](crates/tervin-app/src/commands.rs#L6266), [commands.rs:6383–6387](crates/tervin-app/src/commands.rs#L6383), [acp/mod.rs:669–675](crates/agent-runtime/src/acp/mod.rs#L669)
   - **Input:** An unopened repository has an uncommitted policy denying `git status`. An ACP agent requests `terminal/create` for that command during `session/new`, before returning its session response.
   - **Observed:** The arbiter runs before the worktree is registered. It discovers policies in the checkout, which lacks the uncommitted file, and allows the command.
   - **Expected:** Repository placement must be available to permission decisions from the start of launch.

6. **Window-triggered commands still miss worktree repository rules. Pre-existing.** [commands.rs:3272](crates/tervin-app/src/commands.rs#L3272), [commands.rs:3435–3439](crates/tervin-app/src/commands.rs#L3435), [triggers.ts:591](ui/src/lib/triggers.ts#L591)
   - **Input:** Repository `R` has an uncommitted deny for `git status`. A global trigger submits that command in a pane whose cwd is registered worktree `W`.
   - **Observed:** `rules_evaluate` uses `ground_for(None, cwd)`, so the trigger receives no repository mapping. `evaluate_action` also discards `ground.repository`. The trigger can submit a command that ctl denies in the same pane.
   - **Expected:** Both submission routes enforce `R`’s deny.

## P2 — Wrong behaviour

7. **Preview writes audit rows and can revoke stored approval. Introduced by `7dff3f32`.** [ctl.rs:1499](crates/tervin-app/src/ctl.rs#L1499), [commands.rs:3369](crates/tervin-app/src/commands.rs#L3369), [project_rules.rs:210–235](crates/tervin-app/src/project_rules.rs#L210)
   - **Input:** Run `try-command` in an unopened project containing a deny rule. Alternatively, preview against a previously approved project whose policy bytes have changed since the previous launch.
   - **Observed:** Context construction calls `meet` and `reload`, which can append `project_rules_loaded`, delete the approval and record `project_policy_approval_dropped`. The shared engine's rule set also changes.
   - **Expected:** Preview evaluates the applicable policy without changing persistent approval, audit history or live enforcement state.

8. **Project rules affect unrelated panes through `rule_for`. Pre-existing, widened by automatic discovery.** [policy.rs:1372–1384](crates/rules-engine/src/policy.rs#L1372), [acting.rs:307–323](crates/tervin-app/src/ctl/acting.rs#L307)
   - **Input:** Project A contains an exact deny for `send-key up`. After its rules load, send the key sequence `up down` to a pane in unrelated project B.
   - **Observed:** The individual-key check calls `rule_for` without context. It finds A's deny and refuses the sequence in B.
   - **Expected:** A's scoped restriction has no effect in B.

The merge resolutions themselves preserve the conditional pending insertion, file identity, repository mapping and recorder-mediated grant installation. The blocking findings are in the surrounding policy-discovery and placement paths.

Read-only static review. I did not rebuild or run the test suites.

**NO-GO**
## Answers

| Finding | What was done |
|---|---|
| 1 Discovery can delay a denial past the hook deadline (introduced) | Fixed. `meet` takes no lock and writes nothing synchronously: it reads the file and the approval, queues `project_rules_loaded` on the recorder ahead of the decision's rows, then puts the rules in force. Test `meeting_a_projects_rules_waits_on_no_database_and_drops_no_approval` (another connection holds `BEGIN IMMEDIATE`; the deny holds in under two seconds). |
| 2 A failed load audit bypasses the project's restrictions (exposed) | Fixed by the same change: the rules go in force whether or not the queued row is written; a refused row is kept in the recorder's unrecorded list, as every queued row is. Only denies, asks and allows whose approval matches the bytes are put in force. Same test. |
| 3 A worktree-only directory defeats discovery (incomplete fix) | Fixed. The place is mapped into the repository without needing the subdirectory to exist there. `a_line_from_a_threads_worktree_meets_the_rules_of_its_repository` (from `W/generated`). |
| 4 An approved allow crosses into a checkout inside a worktree (newly reachable through ctl) | Fixed. `vouches` also refuses below a `.git` inside the worktree. `an_approved_allow_stops_at_a_checkout_inside_a_worktree`. |
| 5 First agent request before worktree registration (pre-existing) | Standing, not fixed: launch ordering in commands.rs/ACP, outside #620's root cause. Posted on #620. |
| 6 Window triggers through `rules_evaluate` get no repository mapping (pre-existing) | Standing, not fixed: `rules_evaluate` takes `ground_for(None, …)` by design (its comment) and `evaluate_action` drops `repository`. They still meet the repository's denies and asks once read. Posted on #620. |
| 7 A preview writes audit rows and can drop an approval (introduced) | Fixed in part. `meet` never deletes an approval (test above). A preview can still cause the one `project_rules_loaded` row, because it puts a project's rules in force as any request there would; SECURITY.md says so. |
| 8 `rule_for` without context lets A's `send-key` deny act in B (pre-existing, widened) | Standing: making `rule_for` scope-aware is an engine API change outside #620. It can only refuse more. Posted on #620. |
