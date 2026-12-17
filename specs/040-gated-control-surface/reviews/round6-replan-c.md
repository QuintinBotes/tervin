# Part C design review

Reviewed `replan-part-c.md` against its stated base, `2e7d967e`. This is a read-only design review. I have excluded implementation changes appearing in the working tree during the review. No tests were run.

The control-specific pattern and non-holding preview are sound design choices. **The principal blocker is that the project authorizing a launch is not bound to the project performing it.** There are also unresolved scope problems in the existing control verbs that the new rule would inherit.

## P1 findings

### P1. A launch can be authorized in one project and performed in another

Approve `request: "launch-task task_123"` in project A. Let `task_123` belong to project B, which has no such approval. While A is open, submit the request. Switch to B after the Rules decision but before the launcher reads the project root.

The proposed launcher receives only the task ID and tool. `prepare_launch` will read the now-current B, and `task_row` will correctly find B's task. Nothing connects that lookup to A's authorization. Task IDs need not collide for this to happen.

The existing window path also checks the prepared task's project in `Launches::take`. The proposed socket path bypasses that operation.

Pass the authorized canonical project root through preparation and submission. Require the prepared task to belong to that root, and preserve the stale-project refusal for both callers.

`replan-part-c.md:78–95` · `commands.rs:11458–11459` · `work.rs:3779–3787,5680–5688,5733–5737,6743,7156–7165`

### P1. An approved policy can acquire a deny without invalidating an older in-memory allow

Have one running Tervin load an approved policy containing an allow for `launch-task task_123`. In another instance, append a deny or always-ask for that request, leaving the original allow unchanged in its original position, and approve the revised file.

The first instance still has its older rule set. Its decision sees no deny or ask. The vouch rereads the new file, finds its digest approved and finds the unchanged allow in `rules.contains(rule)`. It succeeds.

The single rules-lock snapshot protects against an engine swap during evaluation. It does not establish that the policy containing the vouched allow is the policy whose restrictions were evaluated.

Bind the effective project rule set to its approved digest. Refuse or reevaluate when that digest differs from the set used for the decision.

`policy.rs:1090–1095,1128–1148,1161–1185` · `project_rules.rs:229–237,360–361,377–397,506–510`

### P1. A local control allow can act on a remote pane

Approve `request: "send-key enter"` in local `/Users/me/project`. Connect a pane to another machine whose shell reports the same directory. Send Enter to that pane.

`acting::acted` constructs an external context from the pane's directory but leaves the host as `"local"`. Consequently the local project vouch can succeed for the remote prompt. The command submission path already handles this distinction correctly.

Use the actual pane host and applicable ground consistently for control decisions, including preliminary lookups.

`ctl/acting.rs:377–390` · `policy.rs:603–615` · `ctl.rs:1739–1748` · `project_rules.rs:462–470` · `state.rs:2074–2086`

### P1. A project allow for `close-tab` can end work in another project

Put pane P in project A and pane Q in project B in the same tab. Q is running a command. Only A approves `request: "close-tab"`. Ask to close the tab through P.

The host checks occupancy across the tab but evaluates the rule using P's directory alone. The approval sets `ending: true` for the whole tab. The window then permits closing Q as well.

The design's project-containment promise requires checking every affected pane for an ending close. Refusing mixed-project tabs would also resolve this case.

`replan-part-c.md:37–42` · `ctl/acting.rs:233–258,272–274,377` · `ui/src/App.tsx:869–881`

## P2 findings

### P2. `rule_for` and `decide` still disagree about scope, and some refused requests can become visible

Load a `close-pane` control allow in A and request a busy close in unrelated B. `rule_for` sees the allow without checking `within` or vouching. The subsequent evaluation correctly holds the High action in B, but `evaluate_waiting` has already inserted it into the pending set before `acted` removes it.

The converse is worse for the interaction. A deny in A makes the preliminary lookup return `Deny` in B. That branch continues without setting `ending`, so the actual evaluation can put B's busy close to the person, despite the rule-only requirement.

Likewise, a denial of `send-key ctrl-z` in A can refuse `up ctrl-z` in B. An attached `read-screen` subject to an ask also retains the insert-then-remove race.

Use the scoped, non-holding subject decision for rule-only closes and attached reads. Give the per-key restriction lookup the same placement semantics.

`policy.rs:1439–1450,1305–1316` · `ctl/acting.rs:91–108,253–268,345–358,384–391,414–440` · `ctl/ask.rs:286–295` · `ctl/screen.rs:122–155` · `commands.rs:3489–3490` · `ui/src/lib/store.ts:8486–8488`

### P2. A started agent can be recorded as denied

Allow a valid task, let `start(config)` succeed, then fail the launch ledger append or Thread persistence write.

`attempt_launch` explicitly preserves the running agent and reports a persistence problem. `task_launch` can consequently return `Err("launch_persistence")` after registration. An unconfirmed container is another outcome where absence of a running agent cannot be established.

The proposed `Result<String, String>` and blanket post-allow `denied` row lose these distinctions. Preserve structured outcomes for started, failed before start, and uncertain, including the Thread ID where available.

`replan-part-c.md:90–95` · `work.rs:6629–6641,6674,6689–6703,7233–7283` · `commands.rs:7327–7329`

### P2. The launch Run will still say it was ungated

A successful `launch-task task_123` under an approved control rule will receive the correct external actor, but changing only `Actor::Human` leaves `Gate::Ungated` intact. `list-runs` will consequently report `was_enforceable: false`.

Pass the gate outcome alongside the actor. Preserve the existing human-launch semantics separately.

`work.rs:6354–6375` · `crates/block-engine/src/run.rs:143–160,196–200` · `disclosure.rs:388–394`

### P2. The claimed compatibility change omits documented key allows

An approved Exact allow for `send-key enter` currently permits Enter without another question. After narrowing, it will be held. The same applies to `send-key ctrl-d` and qualifying sequences. This is documented existing behaviour.

The existing external-control close test also installs an Exact allow and expects success. The re-plan names the engine test migration but misses this integration test.

Document the full migration and test both the old rule's refusal or hold and the replacement rule's success.

`replan-part-c.md:120–130,144–148` · `docs/AGENTS.md:1497–1499` · `ctl/acting.rs:35,54,334–338` · `external_control.rs:3756–3776`

### P2. Launch defaults and enforcement are overstated

Two concrete inputs contradict the description.

- A Worktree task in a project with a saved Container default receives Container. The modal also refreshes Docker observations when opened. A socket launch immediately after startup can encounter an unprobed host where the modal would refresh successfully.
- A default Codex profile configured with `permission_mode: "exec"`, with no restrictive Role, can launch an observed-only agent. The proposed classifier sentence promises subsequent enforcement that this runtime cannot provide.

Preserve the actual default-resolution algorithm, specify Docker observation handling, and describe subsequent enforcement according to runtime capabilities.

`replan-part-c.md:68–77` · `work.rs:5198–5208,5873–5877,6533–6539` · `isolation_defaults.rs:265–281` · `ui/src/components/LaunchModal.tsx:199–209` · `crates/agent-runtime/src/codex/runtime.rs:528–556,586–591`

### P2. The production launcher needs an explicit runtime owner

Launch a long-running task, then switch External control off. If production blocks using the current socket runtime, the launch and registration inherit that runtime. Registration spawns the Thread's event pump there, and switching off the socket shuts that runtime down.

Specify that the application runtime owns launch and all continuing agent work. The socket blocking thread can wait for its result.

`replan-part-c.md:92–95` · `ctl.rs:718–743,806–819,1079` · `work.rs:7167,7225–7228` · `commands.rs:7169–7177`

### P2. Failure replies need an explicit disclosure contract

For an approved launch whose `git fetch --all` fails, Git's command error contains captured stdout and stderr. `CommandError` preserves that text. Passing it through the proposed string error channel would expose command output to the socket, contrary to FR-008. The existing disclosure layer deliberately withholds task-launch errors for this reason.

Define socket-safe failure categories and keep detailed diagnostics local.

`spec.md:94` · `work.rs:6297` · `crates/git-service/src/lib.rs:1354–1362,1678–1688` · `commands.rs:296–308` · `disclosure.rs:365–375`

## P3 findings

- **Verb count.** The current CLI has thirty verbs. Thirty-one after this addition is correct. The opening twenty-nine is stale. Extend the count test's word table as well. `replan-part-c.md:11,98` · `cli.rs:315–650` · `man_and_completions.rs:537–544`
- **Future split wording.** “Handed … to the window” still claims delivery that an ignored emit cannot establish. Keep splitting refused under 051 Q7. If revisited, claim only that an event was emitted or require acknowledgement. `replan-part-c.md:60–62,113–115` · `ctl.rs:340–347`
- **Settings representation.** Add the control variant to the readable policy type and render it explicitly. The current fallback displays serialized JSON. `ui/src/lib/api.ts:534` · `ui/src/surfaces/settings/useSettings.ts:139–154`

## Answers to the five questions

| Question | Assessment |
|---|---|
| Round 2 findings | Command/control separation and byte-exact matching are answered by the proposed design. Non-holding is answered for launch. The two split-specific findings remain outside the build. |
| Rule-only launch | The `Allow` plus matched-rule condition is sound, subject to the project-binding and policy-snapshot P1s above. I found no independent AppleScript or pending-approval route to launch. |
| Pending and window visibility | `before_held = None` prevents insertion and approval notification. A refused launch remains visible in audit history, as intended. Other control paths retain the races described above. |
| Narrowing existing allows | Correct direction, with incomplete migration coverage and unresolved placement differences between `rule_for` and `decide`. |
| Strength of claims | Project containment, grant impossibility, defaults, subsequent enforcement, launch outcomes and ledger gate attribution all need qualification or implementation changes. |

One important distinction about grants: `ActionContext::external` has no Thread, but attaching project ground can give it a workspace place (`policy.rs:845–856`). A matching workspace grant is therefore possible at the engine level. The proposed launch condition still rejects it because grant and classifier allows have `matched_rule: None` (`policy.rs:1170–1174,1218–1233`). Keep that explicit condition. Also check the decision variant, since an always-ask preview can have `Preview::rule` populated (`policy.rs:1317–1321`).

For matching, retain the existing command deny/ask normalization and precedence. Implement control matching separately for all three effects, and pass subject scope explicitly into `decide`. Its current rating closure alone cannot distinguish a control request from another tool call.

The highest-value additions to the proposed tests are a project switch between authorization and preparation, an approved policy revision retaining an allow while adding a deny, remote and mixed-project pane fixtures, and a successful start followed by persistence failure. The recording launcher alone cannot establish production launch parity.

**Verdict: NO-GO**