# Review round 2: the built diff (3d75f993..7f2c4ef1)

Codex gpt-6.3-astra, read-only, reasoning effort high. Verdict copied as given; resolutions are at the end.

Reviewed `git diff 3d75f993..HEAD` on `feat-sidecars` at `7f2c4ef1`, against the specification, plan and earlier review resolutions. This was a read-only review. I made no changes and ran no tests. `git diff --check` passed.

**The change is not ready to merge.** The most consequential correctness defects concern launch authorization, form isolation and process ownership.

## 1. Consent and launch

**P1 — Authorization can become stale before spawn.**  
[sidecar.rs:538–567](crates/tervin-app/src/sidecar.rs#L538), [694–755](crates/tervin-app/src/sidecar.rs#L694), [1173–1206](crates/tervin-app/src/sidecar.rs#L1173)

`ready()` checks consent and external control before resolving and hashing files. Rules evaluation, audit writes and scheduling the supervisor follow. The actual spawn checks only `shared.stop`. Neither consent withdrawal nor switching off external control sets that flag directly.

**Input:** Start an allowed `bin/marker.sh`, with a slow audit write. Switch external control off while the write is pending. The supervisor can still start the program. The subsequent two-second poll is too late to prevent execution.

The same gap exists after approval and during restart. Authorization needs a common commit point with cancellation, including project changes and quit.

**P1 — Restart validates a different launch from the one it executes.**  
[sidecar.rs:933–964](crates/tervin-app/src/sidecar.rs#L933), [1005–1018](crates/tervin-app/src/sidecar.rs#L1005), [1106–1115](crates/tervin-app/src/sidecar.rs#L1106)

`still()` reconstructs a launch and compares only its bound files. `keep()` retains the original `Launch`, including the resolved working directory and program, for every restart.

**Input:** An `on_failure` worker uses `cwd = "current"`, a directory symlink that changes between releases. Both releases initially reference the same shared script. The working directory changes without changing the bound-file list. The restart continues using the original directory even though validation inspected the new one.

Bind the resolved directory and executable to the launch identity. Execute the launch that passed revalidation.

**P1 — The named-file guarantee is broader than the implemented hashing contract.**  
[sidecar.rs:451–484](crates/tervin-app/src/sidecar.rs#L451), [571–594](crates/tervin-app/src/sidecar.rs#L571)

The implementation interprets each entire argument as a filesystem path. It also retains the original executable spelling after resolution. The shared binary resolver permits relative PATH entries.

**Input:** A normal Node worker configured with `--require=./setup.cjs` and `worker.cjs`. The latter is listed and hashed. The former is another explicitly named repository program whose contents are absent from the listing.

The implementation needs a defined, enforceable contract for supported file-bearing arguments and absolute executable resolution. The documented limitation for files subsequently read by a running program does not describe this case.

**P2 — A held launch does not preserve the history of consent withdrawal.**  
[sidecar.rs:829–873](crates/tervin-app/src/sidecar.rs#L829), [state.rs:2388–2399](crates/tervin-app/src/state.rs#L2388)

**Input:** Start a worker that requires approval, withdraw consent, grant consent again to the unchanged directory, then answer the original approval. The old press remains actionable. The existing consent generation counter is never captured or compared by sidecars.

The earlier review specifically called for cancellation of outstanding starts. Checking only the current answer loses that distinction.

## 2. Socket attribution

**P2 — Held socket actions survive retirement of their originating launch.**  
[ctl.rs:554–567](crates/tervin-app/src/ctl.rs#L554), [ctl/ask.rs:397–428](crates/tervin-app/src/ctl/ask.rs#L397), [ctl/ask.rs:465–513](crates/tervin-app/src/ctl/ask.rs#L465)

**Input:** A worker submits `echo ready` to a pane under a rule requiring approval. It exits and restarts before the person approves. The delivery retains the old attribution and proceeds without checking whether that launch remains live.

The contribution handlers perform a second nonce check. Held acting requests need equivalent lifecycle handling, or explicit cancellation when the originating launch ends.

**P2 — The approval refusal toast can disagree with the audit actor.**  
[ctl.rs:1214–1223](crates/tervin-app/src/ctl.rs#L1214), [App.tsx:755–766](ui/src/App.tsx#L755)

**Input:** The sidecar `indexer` issues an `answer` denial with its live nonce and `tool: "build-helper"`. The decision uses `sidecar “indexer”`, while the window displays “Refused via build-helper.”

Use the resolved actor consistently for the notification.

**P2 — The CLI drops sidecar attribution for existing acting verbs.**  
[ctl.rs:2110–2155](crates/tervin-app/src/ctl.rs#L2110), [2234–2261](crates/tervin-app/src/ctl.rs#L2234)

**Input:** A launched sidecar uses `tervin ctl send-text --pane … --submit "echo ready"`. Only `contribute` and `read-form` import the environment nonce. The ordinary CLI submission is recorded as self-reported `tervin ctl`.

**Nonce boundary:** A separate process possessing a live nonce can act under that attribution. This is the explicitly accepted bearer-token limitation in the earlier review. I found no ordinary request path that converts an explicitly supplied, rejected nonce into a self-report. Omitting it is a separate path. Retirement also occurs when the supervisor observes exit, leaving an observation interval.

## 3. Contributions and form routing

**P1 — Unsaved answers can cross between sidecars.**  
[ContributionsPanel.tsx:28–29,72–85](ui/src/components/ContributionsPanel.tsx#L28), [FormSheet.tsx:36–48](ui/src/components/FormSheet.tsx#L36)

The panel renders one unkeyed `FormSheet`. React preserves its `values` state when the selected form changes.

**Input:** Sidecars A and B both ask for a string named `branch`. Open A, type `private-release`, then open B's form without answering A. Press Send on B. The retained value belongs to A's sheet, but submission uses B's destination and form ID. Host validation accepts it because the field names and types match.

Key the sheet by its host-issued form ID and clear the selection when that form disappears. The Codex component already uses a key.

**P2 — An exited sidecar leaves an open, unanswerable sheet.**  
[ContributionsPanel.tsx:29,85](ui/src/components/ContributionsPanel.tsx#L29)

**Input:** Open a sidecar form, then let its process exit. The host removes the contribution, but the component retains an independent copy in `open`. Send, Decline and Escape all attempt to answer a retired form. Their rejected promises leave the sheet open.

**P2 — Secret-field rejection implements only part of the reviewed vocabulary.**  
[runtime.rs:820–832](crates/agent-runtime/src/runtime.rs#L820), [sidecar.rs:1427–1476](crates/tervin-app/src/sidecar.rs#L1427)

**Input:** A string field named `pin`, `otp` or `credential` is accepted. A field named `value` labelled `Password` is also accepted. These contradict the reviewed form restrictions. Both form sources share the incomplete name validator.

**P2 — Form choices and submitted strings lack meaningful bounds.**  
[sidecar.rs:1452–1468](crates/tervin-app/src/sidecar.rs#L1452), [runtime.rs:794–816](crates/agent-runtime/src/runtime.rs#L794)

**Input:** A single `one-of` field containing 20,000 short options fits within the socket line limit. Every option is accepted and rendered. A pasted multi-megabyte string is also accepted as an answer and retained in memory.

The field-count and retained-answer-count limits do not bound either case.

I found no HTML sink, payload-selected event handler or contribution-generated approval action in the new components. The ordinary status, badge, row and open-form count checks are implemented.

## 4. Codex elicitation

**P2 — The relay sends values the person never supplied.**  
[FormSheet.tsx:17–20,36–48](ui/src/components/FormSheet.tsx#L17), [app_server.rs:1125–1133](crates/agent-runtime/src/codex/app_server.rs#L1125)

**Input:** Use the new `ask-elicitation-flat` fixture. Type only `branch = main` and press Send. The UI also submits `fresh: false` and `mode: "fast"` because it initializes every boolean and enumeration with an answer.

The Rust fixture test expects only supplied values, but bypasses the real sheet. Track unanswered fields separately and omit untouched optional fields.

**P2 — Required fields and numeric constraints are lost.**  
[app_server.rs:1066–1122](crates/agent-runtime/src/codex/app_server.rs#L1066), [FormSheet.tsx:96–106](ui/src/components/FormSheet.tsx#L96)

**Input:** Submit the fixture without its required `branch`. The host accepts the incomplete object. Separately, enter `2.5` in an integer field. `parseInt` silently converts it to `2`.

Preserve supported schema constraints and reject invalid input without changing its meaning.

**P2 — The MCP path bypasses the shared form size limits.**  
[app_server.rs:1091–1122](crates/agent-runtime/src/codex/app_server.rs#L1091), [ThreadForms.tsx:26–37](ui/src/components/ThreadForms.tsx#L26)

**Input:** A flat schema containing 40 string properties is accepted. The fixed, centred overlay has no height limit or scrolling container. On a normal laptop display, the submission controls can fall outside the viewport.

**P2 — Interrupt can miss a newly arriving elicitation.**  
[app_server.rs:322–330](crates/agent-runtime/src/codex/app_server.rs#L322), [1040–1050](crates/agent-runtime/src/codex/app_server.rs#L1040), [1683–1712](crates/agent-runtime/src/codex/app_server.rs#L1683)

**Input:** Stop a running turn. Its final elicitation arrives after `cancel_open(false)` drains the map and before Codex acknowledges `turn/interrupt`. Admission remains open. `turn/completed` clears the active turn without withdrawing that form.

The old question can remain visible and answerable until its ten-minute timeout. Associate requests with their turn and retire admission for the interrupted turn.

**P2 — Reusing a completed request ID leaves the new request unanswered.**  
[app_server.rs:260–271](crates/agent-runtime/src/codex/app_server.rs#L260)

**Input:** The test peer sends elicitation ID `703`, receives its answer, then uses `703` for another question in a later turn of the same session. `seen` still contains the ID. The second request receives neither a form nor a reply.

The existing admission mechanism now applies this lifetime-wide duplicate rule to elicitation. Distinguish outstanding duplicates from subsequent requests.

**Reader and settlement:** Waiting for a person is correctly dispatched off the reader. The shared request lock prevents ordinary competing settlement and cancellation from both writing an answer. The reader can still wait behind pipe writes while acquiring that lock, particularly when cancellation drains multiple requests. I found no deterministic double-answer case for an admitted, unique form ID.

## 5. Process lifecycle and UI

**P2 — Replaced process groups can escape quit cleanup.**  
[sidecar.rs:274–287](crates/tervin-app/src/sidecar.rs#L274), [896–907](crates/tervin-app/src/sidecar.rs#L896), [966–975](crates/tervin-app/src/sidecar.rs#L966)

**Input:** Stop a worker that takes three seconds to terminate. Immediately start the same name again, then quit before the first group's grace period expires. The replacement removes the old entry from the table. `stop_all()` snapshots only the replacement. The old supervisor can disappear with Tervin before escalating its group to SIGKILL.

Keep retiring groups registered until cleanup and reaping finish. Quit must also prevent new starts from entering after its snapshot.

**P2 — Settings does not follow process lifecycle changes.**  
[sidecars.tsx:25–57,79–94](ui/src/surfaces/settings/sidecars.tsx#L25), [sidecar.rs:365–385](crates/tervin-app/src/sidecar.rs#L365)

**Input:** Start a worker that exits with failure five times. Leave Settings open. The row can continue to display Running and Stop indefinitely because listing refreshes happen only on mount and button presses. A held worker is also reported as `running: false`, so its row offers Start again instead of Stop.

**P2 — Quit synchronously waits on the application event thread.**  
[lib.rs:1542–1552](crates/tervin-app/src/lib.rs#L1542), [sidecar.rs:275–287](crates/tervin-app/src/sidecar.rs#L275)

**Input:** Quit while a sidecar does not respond to SIGTERM. The exit callback sleeps in 25 ms increments for up to three seconds, in addition to the application's other shutdown work.

Ordinary list, start, stop and log IPC operations correctly use blocking workers.

**P3 — Process exit detection conflates errors with exit.**  
[sidecar.rs:1147–1164](crates/tervin-app/src/sidecar.rs#L1147)

A `waitid` error, including interruption, is interpreted as an observed exit. Handle interrupted waits separately. The normal unreaped-leader and group-lock sequence looks sound against PID reuse. I found no concrete reused-PID signalling case in that normal sequence.

## Verdict

The directory digest integration, typed Ledger actor, closed contribution parsing and ordinary single-answer settlement are useful foundations. The launch authorization gaps, cross-sidecar form state and retiring-process ownership remain release blockers. The earlier review resolutions are only partially implemented.

**NO-GO**
## Resolutions

Each fix has a test. "Red" means the test was run and failed before the fix, or failed again with the fix switched off. "Compile-red" means the test could not compile before the fix existed.

| Finding | What was done | Commit | Test |
|---|---|---|---|
| P1 stale authorization before spawn | The spawn re-reads project, digest, consent (and when it was given), external control, program, cwd and bound files under the group lock, after the stop check; a failure stops it without spawning. | b11f7ca9 | `turning_external_control_off_just_before_the_spawn_starts_nothing` (red) |
| P1 restart runs a different launch | `still()` compares the re-resolved program and cwd with the launch being run; a change stops it. | b11f7ca9 | `a_restart_runs_only_the_program_and_directory_it_was_checked_for` (red) |
| P1 files named in `--flag=./file`; relative PATH entries | The value after `=` in a `-`flag is a candidate file and is hashed; a program found through a relative PATH entry is refused. | b11f7ca9 | `a_file_named_after_an_equals_sign_in_a_flag_is_bound_and_its_change_stops_it` (red); `a_program_found_through_a_relative_path_entry_is_refused` (compile-red) |
| P2 held launch across withdraw and regrant | A start keeps the `at` of the consent it rode on; consent given again is a new answer and stops it at the spawn. | 1fa9a997 | `a_held_launch_does_not_start_on_consent_withdrawn_and_given_again` (red with the guard off) |
| P2 held socket request outlives its launch | Delivery of an approved request a sidecar made checks its nonce is still live for that name; otherwise "not sent" with the reason. | 1fa9a997 | `a_held_request_from_a_sidecar_that_has_exited_is_not_sent_when_approved` (red with the check off) |
| P2 refusal toast names the tool | The notice names the resolved actor when a nonce attributed the request. | d343a1c0 | `a_sidecars_refusal_is_announced_as_the_sidecar_not_its_tool` (red with the fix off) |
| P2 CLI drops attribution | `tervin ctl` adds `TERVIN_SIDECAR_TOKEN` to every request. | d343a1c0 | `every_request_from_inside_a_sidecar_carries_its_nonce` (compile-red) |
| P1 unsaved answer crosses sidecars; P2 sheet outlives its form | Sheet keyed by form id and drawn only while its form is pending. | 6c5ccba2 | `does_not_carry_what_was_typed_for_one_sidecar_into_anothers_form`, `withdraws_the_sheet_when_its_form_is_gone` (red) |
| P2 secret-field vocabulary | One check for both form sources, by name and label: password, passphrase, passcode, secret, token, api_key, apikey, credential, 2fa, and pin/otp as whole words. | 3813e39b | `a_field_that_asks_for_a_secret_by_name_or_label_is_refused` (compile-red) |
| P2 choices and answers unbounded; MCP path skips limits | Shared limits: 12 fields, 50 choices of 80 characters, 80-character labels, 2000 characters per answer; a relayed message of at most 200 characters. | 3813e39b | `a_form_is_bounded_in_fields_options_and_answers` (compile-red), `a_relayed_form_is_bounded_like_a_sidecars_and_keeps_its_required_fields` (compile-red) |
| P2 relay sends untouched values | Untouched fields are left out; a choice starts as "Not chosen". | 6c5ccba2 | `sends_only_the_fields_the_person_touched` (red) |
| P2 required fields and integer truncation | `required` is kept from the schema, or declared by a sidecar; the host refuses an answer missing one, and the sheet refuses a fraction in a whole-number field instead of truncating it. | 6c5ccba2, 3813e39b | `refuses_a_fraction_in_a_whole_number_field_and_a_missing_required_answer` (red), `an_answer_without_a_required_field_or_with_a_fraction_for_a_whole_number_is_refused` (compile-red) |
| P2 long relayed form unscrollable | The sheet is capped at 80vh and scrolls; the 12-field limit also applies to relayed forms. | 6c5ccba2 | covered by the bounds tests |
| P2 replaced group escapes quit | Replaced entries whose group is still ending are kept, and `stop_all` reaches them; once quit begins, no start is allowed. | 0f23b30a | `once_tervin_is_quitting_no_sidecar_starts` (red). The retiring list itself has no deterministic test: the old supervisor's own grace kill lands within the same window. |
| P2 Settings stale; held row offers Start | The group re-reads every 2 s while open; a held row lists "Waiting for your answer on the approval sheet." as unmet. | 6c5ccba2, 0f23b30a | `reads_the_rows_again_while_the_group_is_open` (red), `a_held_start_is_not_offered_again_and_says_where_to_answer` (red with the fix off) |
| P3 waitid EINTR | Interrupted is not exited. | 0f23b30a | none |
| P2 interrupt race with a new elicitation | Not changed. A form that arrives during an interrupt stays answerable until its 10-minute expiry, and Codex ignores an answer to a finished turn. | - | - |
| P2 reused request id | Not changed. JSON-RPC ids are unique per connection, and the lifetime-wide duplicate rule predates this change for approvals. | - | - |
| P2 quit waits on the event thread | Not changed, deliberately: waiting up to 3 s keeps a sidecar group from outliving Tervin. | - | - |
