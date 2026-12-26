# Review round 1 (#916, first version)

One design and correctness review by Codex (`gpt-6.3-astra`, high effort, read only) of commit `61f36789`. Its text is below, unchanged.

## What was done

| # | Finding | Answer |
| --- | --- | --- |
| 1 | A refused prompt reaches a checkpoint's Git argument | Fixed. The prompt, attachments and title are looked at before anything is made for the Thread: `a_prompt_that_holds_the_value_is_refused_before_a_checkpoint_is_named_after_it` |
| 2 | A right works before the launch has finished | Fixed. A request waits up to 10 seconds for the launch and is otherwise refused: `nothing_is_sent_before_the_launch_has_finished` |
| 3 | The right outlives the exit of `codex exec` | Fixed in part. It ends when the process does. A next turn that starts within the second before the listener closes keeps it. Said in SECURITY.md; not tested with Codex |
| 4 | A reload can point a pasted value at another host | Fixed. The field is emptied when the profile it is for changes: `a_value_pasted_for_one_site_is_gone_when_the_file_names_another` |
| 5 | A Stop can miss a right that a Resume is making | Fixed: `a_stop_pressed_while_a_launch_is_on_its_way_leaves_it_no_right` |
| 6 | Hold, Forget, Remove and reload are not ordered | Fixed. Each is whole, under one lock. No test races them |
| 7 | A change of model or mode keeps the approval | Fixed. The whole profile is compared: `every_change_to_the_profile_forgets_the_value` |
| 8 | Adding an endpoint can replace the profile and keep the right | Fixed. Every way to replace the profiles is one function; same test |
| 9 | A pasted value can also be the variable's name | Fixed: `a_value_pasted_in_the_wrong_field_too_is_not_saved_as_a_name` |
| 10 | A Forget leaves a sent request with no outcome | Fixed: `an_answer_that_arrives_after_forget_is_not_passed_on` reads the row. Closing Tervin still does; SECURITY.md says so |
| 11 | The Thread count can be stale | Fixed. Asked again when a Thread's state changes |
| 12 | "A handoff is refused" is too wide | Fixed in the words: a Thread started by one is |
| 13 | Tests stand in for the commands | Partly. The bodies of set and remove, and the way profiles are replaced, are now driven. Registration, the window's commands and a real Stop need a window and are not. The proxy is now set before the client is made |

## The review

I found **4 P1s, 6 P2s and 3 P3s** in `remote-place-932...HEAD` (`61f36789`). The HTTP forwarding code is comparatively strong. The main problems are when permission becomes usable, when it ends, and what happens before a launch is refused.

### P1 — Must fix

**1. A refused prompt can put the secret in a Git argument and on disk.**  
`crates/tervin-app/src/commands.rs:8132–8141,8219` · `crates/tervin-app/src/checkpoints.rs:105–109` · `crates/git-service/src/checkpoint.rs:377–384`

Start a Thread in its own worktree with the first prompt `use made-up-value-number-one`, where that is the held value. The checkpoint runs before `Desk::issue` checks the prompt. Its label contains the first 80 characters and becomes a `git commit-tree -m` argument and a checkpoint commit message. The launch is subsequently refused. Successful worktree retirement removes the checkpoint store, but the argument and disk write have already happened.

Check the launch inputs before any checkpoint or other persistence.

**2. A grant works before a successful launch exists.**  
`crates/tervin-app/src/secret_address.rs:170–176,362–385` · `crates/tervin-app/src/commands.rs:8241–8243,8785–8787`

`Grant::stands()` returns `true` when there is no attached session. An ACP process can make a request during initialization and then fail its handshake. The request can succeed even though the Thread never starts successfully. Claude's version probe also receives the launch environment before the actual session starts (`crates/agent-runtime/src/claude/mod.rs:363–376,826`).

The failed-launch cleanup arrives too late to prevent that request. A pending grant needs a distinct, unusable state until activation.

**3. The stand-in survives the exit of a Codex exec process.**  
`crates/tervin-app/src/secret_address.rs:174–176` · `crates/agent-runtime/src/codex/runtime.rs:545–560,600,1045,1211–1215`

Choose Codex's `exec` mode, complete one turn and leave the Thread open. The process exits and `is_running()` becomes false. `accepts_input()` remains true because the session has an ID. The grant therefore remains usable between processes, and the next turn reuses the saved environment. This also applies when the app-server falls back to exec.

That contradicts the promised exit boundary. Either refuse this transport initially or give each actual process its own grant lifecycle.

**4. A config reload can change which host receives an already-pasted value.**  
`ui/src/surfaces/settings/secretaddress.tsx:39–43,55–60,77,116–120` · `crates/tervin-app/src/secret_address.rs:1014–1020`

Open an existing route for host A with no value held. Paste the value into the password field. Reload `agents.toml` with host B on that profile before pressing Hold. React retains the uncontrolled password input while the component reads the updated route. Submitting now approves B with the value pasted for A.

The backend accepts the submitted route and current profile without checking the revision that was displayed when the value was entered. Clear the password on any relevant profile or route change and bind submission to that revision.

### P2 — Correctness and revocation

**5. Stop can miss a grant being created by Resume.**  
`crates/tervin-app/src/commands.rs:9143–9145,9228,11289–11291` · `crates/tervin-app/src/secret_address.rs:306–323,377–385`

Resume acquires `verdicts` and waits for the login-shell checks. Stop calls `end()` while no grant exists, then waits for `verdicts`. Resume subsequently installs the grant and starts the process. Requests can succeed after Stop was pressed, through registration and the subsequent shutdown wait. Stop never calls `end()` again.

A cancellation marker or launch generation must survive the interval before grant insertion.

**6. Hold, Forget, Remove and reload are not ordered together.**  
`crates/tervin-app/src/secret_address.rs:989–995,1014–1020,1027–1043` · `crates/tervin-app/src/config_watch.rs:248–255`

A Hold operation can finish `keep()` and pause before `hold()`. Forget or Remove can then complete, after which the older Hold installs the value again. A reload can similarly replace the profile and run `keep_if_unchanged()` while the desk is empty, followed by installation of the stale approval. A launch already holding the old profile snapshot can still pass the identity comparison.

Use one ordered state transition for profile changes and approval changes, with a revision checked when the grant is issued.

**7. Changes to the model and permission mode do not revoke approval.**  
`crates/tervin-app/src/commands.rs:9091–9114` · `crates/tervin-app/src/secret_address.rs:272–282`

Paste a value, start a Thread, then change only `permission_mode` or `model` in `agents.toml`. Both fields affect launch configuration (`commands.rs:8687–8696`), but neither enters `execution_identity`. Existing grants survive and a new launch can use the changed profile without another paste.

Use a separate full-profile approval identity. Preserve the existing resume digest for profiles without routes.

**8. Adding a model endpoint can remove a routed profile without revoking its grant.**  
`crates/tervin-app/src/commands.rs:6555–6559,6627–6635` · `crates/agent-runtime/src/profile.rs:625–632`

Give a runnable profile the ID `example-model`, configure a route and start it. Add a model endpoint called `Example`. Its generated ID is `example-model`, and `adding_endpoint` replaces the existing profile. This save path never calls `keep_if_unchanged`. The watcher subsequently sees the same configuration already installed and skips revocation.

The running Thread retains access even though its routed profile has disappeared from Settings.

**9. A valid variable name can also be the pasted value.**  
`crates/tervin-app/src/secret_address.rs:473–485,844–848,1014–1020`

Enter `EXAMPLE_TOKEN_1234` as both the secret variable name and the pasted value, with an otherwise valid route. Both validations accept it. The value is written into `agents.toml` as the name, returned through the profile overview and used in the audit action. The environment check occurs before insertion of the route's variables.

Reject a pasted value appearing in the route metadata before saving anything. The current validation comment explicitly anticipates accidental pasting into the wrong field, but the implementation only catches some spellings.

**10. Revocation can leave a sent request without an audit outcome.**  
`crates/tervin-app/src/secret_address.rs:181–185,603–623,848–866` · `SECURITY.md:1220–1221`

Let the HTTPS server receive a request and delay its answer. Press Forget. Dropping the grant aborts the listener, which drops its `JoinSet` and cancels the request task before the `completed` audit write. The `requested` row survives alone. The existing delayed-answer test at `crates/tervin-app/tests/secret_address.rs:729–744` checks the caller's answer but never checks the audit pair.

Record a cancellation or unknown outcome independently of the connection task, or narrow the audit guarantee.

### P3 — Honesty and coverage

**11. Settings can display a stale live Thread count.**  
`ui/src/surfaces/settings/secretaddress.tsx:28–36,72–75` · `ui/src/lib/strings.ts:2950–2951`

The state refresh depends on changes to `agents`. Starting, stopping or exiting a Thread does not necessarily change that object. The displayed count can remain wrong while Settings is open. Refresh on grant lifecycle changes or describe it as a snapshot.

**12. The documentation overstates which handoffs are refused.**  
`SECURITY.md:1204–1205` · `crates/tervin-app/src/commands.rs:10688–10739,10810–10813`

Launching a new handoff target correctly refuses a routed profile. Sending a handoff to an existing, idle routed Thread remains allowed. That is consistent with the narrower launch-only requirement, but the documentation says a handoff is refused without qualification.

**13. The lifecycle tests substitute the operations most in need of integration coverage.**  
`crates/tervin-app/tests/secret_address.rs:305–320,362–367,700–705,838–843`

The tests directly invoke `hold`, `attach`, `end` and `keep_if_unchanged`. They establish useful behaviour of the desk, but cannot establish the ordering of the actual commands, registration and config watcher. The proxy test at lines 636–647 also sets `HTTPS_PROXY` after constructing the client, so it does not establish that client construction ignores that variable.

### What held up

- I found no additional unguarded **new launch path** among the composer, trigger, fork, handoff launch, Board, arena, routine, Clarify, judge, check and route CLI paths examined.
- I found no destination-changing request path through the HTTP forwarding implementation. The fixed HTTPS origin, reconstructed request, header allowlist and disabled redirects are sound choices.
- Exact response-value checking covers header values and the accumulated body across chunks. The documented encoded and split-copy limitation is appropriate.
- The conditional addition to `execution_identity` preserves the old digest calculation for profiles without a route. I found no regression in that older-Thread resume path.

This was a read-only source review. `git diff --check remote-place-932...HEAD` passed. I did not run the build or test suites, and I did not modify the repository.

**Verdict: Request changes. The value-handling and grant-lifetime guarantees are not yet met.**
