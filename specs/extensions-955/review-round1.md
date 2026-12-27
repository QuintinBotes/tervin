# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against
`extensions-952` on 2026-12-27. What was done with each finding is first; the verdict follows as it was given.
There was no second round, so the fixes below were not reviewed. Tests named without a file are in
`crates/tervin-app/tests/extension_programs.rs`.

| Finding | What was done |
|---|---|
| 1, P1 a start beside a replace or a remove | Fixed. Starting, installing, removing and switching are done one at a time under one lock. `a_start_pressed_while_it_is_replaced_removed_or_quit_leaves_nothing_running` presses Start without a pause through all of them. |
| 2, P1 a start that escapes a quit | Fixed for both owners: a run entered in the table once a quit has begun is ended there, and a replaced run is never in neither list. Same test. |
| 3, P1 a caller while a program starts or ends | Fixed. The group is read under the lock a spawn holds, a process of the group with no parent left is one of it, a program whose process cannot be read is stopped, and a caller that is gone before it is looked at is refused once a program was started. `leaving_the_token_out_is_not_a_way_round_what_it_may_ask_for`. One step short of the finding: a caller that is there with a parent Tervin may not read is judged as before, because `login` is such a parent of every shell in Terminal. SECURITY.md says so. The unreadable spawn has no test. |
| 4, P1 a refused request recorded as allowed | Fixed. The request is made good first, under the lock, and undone if it cannot be recorded. `a_program_is_refused_what_its_manifest_does_not_ask_for_and_the_audit_has_it`, `answering_an_approval_and_reading_a_panes_output_are_not_operations_it_has`. |
| 5, P1 whose decision a row is | Fixed. The two rows share a call id and the decision names the extension. Every test that reads the audit pairs them. They are not one transaction: a request with no decision can be left, and nothing was done then. |
| 6, P1 the folders skip the last check | Fixed. All five asks end in the same check, and a late withdrawal is refused as `withdrawn`. The moment between is not tested. |
| 7, P1 its token in the log | Fixed for sidecars too. `what_it_prints_is_kept_without_its_token`. |
| 8, P2 a refused install stops it | Fixed. It is stopped once nothing else can refuse. `an_install_that_is_refused_stops_nothing`. |
| 9, P2 external control off and on at once | Fixed for programs. `external_control_off_and_on_again_at_once_still_stops_it`. Project sidecars keep what they did. |
| 10, P2 a switch written after a remove | Fixed by the lock of 1, and only what the installed copy asks for can be switched. |
| 11, P2 two versions on one row | Fixed. The asks come with the command and the digest, a slow answer is dropped, a program whose copy cannot be read stays listed, and a changed copy reads the extensions again. `a_copy_that_changed_while_the_page_is_open_keeps_its_program_and_offers_its_files`. |
| 12, P2 the page still asks for an answer | Fixed. Only the row's own note says it. `starts_on_a_press_with_the_digest_it_showed_and_each_ask_has_a_switch`. |
| 13, P2 the contract number behind a parse error | Fixed. The number is read first. `a_program_that_is_not_a_file_of_the_folder_is_refused`. |
| 14, P2 limits not written down | Fixed in SECURITY.md. |
| 15 to 17, P3 | Fixed: the bound on kept answers, the Ledger's sentence, and no "Approved" on the page. |
| Tests, P3 | Done: a changed byte while it runs, the paired audit, a submitted form, both switches, the reserved key. Not done: a forced audit failure, the sealed Run of a real start, a project's rule against a start. |

## The verdict

# Review of #955

**Verdict: changes requested.** The two-owner design is a reasonable foundation, and the manifest and digest changes are generally sound. The lifecycle, audit, and Settings paths still have correctness defects that break the stated guarantees.

I reviewed `git diff HEAD`, the untracked files, the plan, the specification, and the relevant surrounding implementations. This was a read-only review. I did not run tests or modify the working tree. The sequences below are derived from the source.

## P1 findings

### 1. Replacement and removal do not exclude a concurrent Start

`crates/tervin-app/src/extension_program.rs:258–288`
`crates/tervin-app/src/sidecar.rs:342–358, 955–1026`

`stop_and_wait` takes a snapshot of the runs it needs to stop. Nothing reserves the extension's ID while its files are being replaced or removed.

**Sequence**

1. Window A begins replacing an installed extension and finishes `stopped()`.
2. Window B presses Start on the existing copy.
3. Its launch passes the final check and starts.
4. Window A replaces the copy.

The old program is now running after its files have been replaced. The periodic check might subsequently stop it. Removal has a second stop, but that happens after deletion, which also violates the required ordering.

**Expected:** Serialize lifecycle operations for an extension ID. Reserve it before stopping, keep the reservation through the filesystem and consent changes, and exclude starts until the operation finishes.

**Pre-existing:** No. This coordination requirement is introduced by #955.

### 2. A start already in progress can escape shutdown

`crates/tervin-app/src/sidecar.rs:434–448, 961–965, 1023–1026, 1179–1187, 1508–1529`

The quitting flag is checked before reading the declaration and deciding Rules. Registering the run is a separate operation. The final spawn check does not examine the quitting flag.

**Sequence**

1. Start passes the quitting check.
2. Pause it before `replace`.
3. Quit sets `quitting`, snapshots the table and finishes `stop_all`.
4. Resume Start.

Its new entry was absent from the shutdown snapshot and can still spawn.

There is a related registration gap when replacing an entry. The old entry leaves `table` before joining `retiring`.

**Expected:** Make accepting a start and registering its lifecycle atomic with respect to shutdown. Include the quitting condition in the final spawn check.

**Pre-existing:** Yes, in the project-sidecar implementation. This change carries it into extension programs.

### 3. Caller attribution does not cover the entire process lifecycle

`crates/tervin-app/src/sidecar.rs:317–334, 1179–1187, 1521–1529, 1582–1593`
`crates/tervin-app/src/extension_program.rs:387–425`
`crates/tervin-app/src/ctl.rs:1614–1650`

The extension-specific caller check depends on a snapshot containing a live session nonce and a readable process identity. It does not represent every process the supervisor is responsible for throughout startup and retirement. An inconclusive process lookup is also treated as an ordinary caller classification.

**Concrete correctness case:** Have the process-identity reader return `None` for a successful launch. The supervisor reports the program as running, but it has no usable identity for the contract it promises to enforce.

The same design needs explicit handling of launches being registered and runs being retired.

**Expected:** Represent those states explicitly, require successful identity establishment for a usable launch, and keep caller classification separate from the lifetime of the token. An uncertain attribution should produce an explicit refusal. Add deterministic tests for each lifecycle state and failed identity reads.

**Pre-existing:** The process-reading machinery existed. The stronger extension-specific guarantee and its dependency on this classification are new.

### 4. Refused operations can be audited as allowed

`crates/tervin-app/src/extension_program.rs:542–577`
`crates/tervin-app/src/sidecar.rs:2258–2307`

The code commits an `allowed` decision before validating the operation's fields, checking the contribution's limits, or completing the last withdrawal check.

**Concrete input:** After agreeing contract 0, with `show status` enabled, send a status contribution missing its required `text` field.

`record` writes `allowed`. `ContributionKind::read` subsequently refuses the request. The caller receives `refused: "request"`, while the audit says allowed.

The existing test at `extension_programs.rs:526–527` already exercises another example, a badge with no existing target. It never checks that call's audit verdict.

**Expected:** Validate and prepare the operation first. Under the appropriate session lock, complete the final checks, record the actual decision, and only then commit the operation.

**Pre-existing:** No.

### 5. Audit decisions cannot reliably be attributed to an extension

`crates/tervin-app/src/extension_program.rs:355–370`
`crates/tervin-app/src/sidecar.rs:882–896`
`crates/block-engine/src/store.rs:2736–2770`

The requested row names the extension. The decided row names `tervin`. Neither carries an identifier linking these two rows.

**Sequence:** Two extensions concurrently request `show status`, with the ask enabled for one and withdrawn for the other. The two requested rows can be followed by two decisions with identical actions and different verdicts. The stored records do not establish which decision belongs to which extension.

The existing `append_call_audit` machinery offers a starting point, although the reader also needs to support correlation without a Thread.

**Expected:** Give each operation a durable correlation identifier and preserve the extension's identity when presenting its decision. Ideally write the pair in one transaction.

**Pre-existing:** The uncorrelated sidecar audit helper existed. Reusing it for these generic operation names creates a new attribution problem.

### 6. The pane-directory response bypasses the final session check

`crates/tervin-app/src/extension_program.rs:543–577`
`crates/tervin-app/src/sidecar.rs:2258–2265`

Contributions and form reads recheck session ownership and the switch through `live()`. `ReadPaneCwd` returns directly without that check.

**Sequence**

1. A directory request passes `allowed()`.
2. Pause it during the audit write.
3. Switch off `read pane.cwd` and let that operation complete.
4. Resume the directory request.

The response is assembled after withdrawal without rechecking the switch. This contradicts the plan's explicit requirement for a second check under the lock in which the operation acts.

There is a related inconsistency where a late withdrawal in `serve` becomes a generic `request` refusal.

**Expected:** Give all five asks the same final authorization and commit boundary. Preserve the typed `withdrawn` refusal when that check fails.

**Pre-existing:** No.

### 7. The output log does not enforce the token confidentiality guarantee

`crates/tervin-app/src/sidecar.rs:1488–1493, 1543–1557, 1604–1625`
`crates/tervin-app/src/extension_program.rs:241–244`

The program receives its token in its environment. Its stdout and stderr are copied directly into the retained log. `printed()` removes control and direction characters but does not redact the token.

**Concrete case:** A diagnostic build of an extension prints its startup environment. Its own log can consequently contain the launch token.

**Expected:** Redact the current launch's token before retaining output, including across reads, and test that behavior with synthetic values. Document the distinction between Tervin's logging behavior and what an unconfined program can independently write elsewhere.

**Pre-existing:** The output-ring behavior existed for project sidecars. The extension token guarantee is new.

## P2 findings

### 8. A refused installation can stop a working program

`crates/tervin-app/src/extension_program.rs:265–273`
`crates/tervin-app/src/extensions.rs:283–319`

The wrapper stops the existing run before checking whether the requested replacement is still valid.

**Sequence:** Open an installation sheet for a previously absent ID. Install that ID in another window and start it. Confirm the original sheet, which still carries `replaces: false`.

The running program is stopped. The installation then correctly refuses because the installation state changed.

**Expected:** Complete the install preconditions before stopping the current run, within the lifecycle reservation described in finding 1.

**Pre-existing:** No.

### 9. Turning external control off and back on can leave the program running

`crates/tervin-app/src/ctl.rs:1698–1719`
`crates/tervin-app/src/sidecar.rs:1245–1250, 1568–1580`

Stopping the listener does not directly stop extension programs. Their supervisor polls the stored switch.

**Sequence:** Turn external control off and back on between two supervisor checks. The supervisor sees `on` both times. The existing program survives without another Start press.

**Expected:** Explicitly stop extension runs when the switch transitions off, or invalidate their launch generation so a subsequent enable cannot preserve them.

**Pre-existing:** Yes, the polling behavior existed for project sidecars. The extension lifecycle now inherits it.

### 10. Removal and switch writes can leave inconsistent stored choices

`crates/tervin-app/src/extension_program.rs:277–288, 316–338`

`SWITCHING` serializes switch operations with one another. Removal does not participate in that lock.

**Sequence:** Begin switching off `show row`, pause after the installed-ID check, remove the extension, then resume the switch write. The withdrawn key is recreated after removal. Reinstalling the ID can inherit that stale choice.

`set_ask` also checks that the folder exists and that the ask is globally known, without establishing that the installed manifest actually declares it.

**Expected:** Coordinate switch changes with installation and removal, validate the current declaration, and ensure the stored choice belongs to the intended installation.

**Pre-existing:** No.

### 11. Settings can combine two different versions of an extension

`ui/src/surfaces/settings/extension-program.tsx:155–190`
`ui/src/surfaces/settings/extensions.tsx:135–141, 177–221`
`crates/tervin-app/src/extension_program.rs:184–215`

The page obtains the list of asks from `extensionList`, while it polls `extensionPrograms` for the command, digest and withdrawal state. It joins them by ID alone.

**Sequence:** Keep Settings open on version 1. Replace it in another window with version 2 declaring another ask. The polling result can supply version 2's command and Start digest while the page continues to show version 1's switches and reasons.

There is a second visible failure. Remove the executable bit from the installed program while Settings is open. The manifest read fails, `rows()` skips the program, and its controls disappear. The cached extension row can still lack the problem and the **Read again** action.

**Expected:** Return a consistent snapshot containing the declaration, consent problem, current lifecycle and withdrawal state. Keep a stopped or unreadable program visible with its reason and recovery action. Discard out-of-order polling replies.

**Pre-existing:** No. The two independent listings are introduced here.

### 12. The page can continue asking for an answer that has already been given

`ui/src/surfaces/settings/extension-program.tsx:55–64, 73–85, 101–107`

The message set when Start returns `held` is local state. Polling updates `row.note`, but never clears the earlier message.

**Sequence:** Start a program requiring approval, answer its question, and return to Settings. The page can simultaneously say “Running.” and “Answer it on the approval sheet.”

**Expected:** Derive the waiting message from the current host state, or clear the transient message when the hold ends.

**Pre-existing:** No.

### 13. Unsupported contract numbers can be obscured by parsing errors

`crates/block-engine/src/extension.rs:136–148, 265–296`

The comment says the contract is checked before interpreting the program. However, the initial `toml::from_str::<ManifestFile>` already deserializes `ProgramFile` using this version's schema.

**Concrete input:** An otherwise valid extension declaring `api = 1` with a new `[program]` field, such as `working_directory = "/"`.

The reader can report an unknown field before reporting that contract 1 is required.

**Expected:** Read the contract envelope first, then deserialize the sections according to the supported contract. FR-007 specifically requires the page to say which number is needed.

**Pre-existing:** No. The previous manifest reader rejected programs wholesale.

### 14. The documented timing and audit limits are incomplete

`SECURITY.md:1151–1177`
`crates/tervin-app/src/extension_program.rs:45–47, 453–469`
`crates/tervin-app/src/sidecar.rs:1514–1521, 1574–1580`

Three statements need qualification.

- **Audit coverage.** With 302 calls in one minute, the 301st is recorded as refused and the 302nd is refused without an audit entry. The plan explicitly allows this exception. The security document does not disclose it, and FR-004 as written promises every call.
- **Change detection.** Change a file and restore it between checks. Polling cannot establish that the change occurred. Two seconds is the polling interval, not a guaranteed detection deadline.
- **Execution.** The existing sidecar module documents the interval between the last hash and execution at `sidecar.rs:21–23`. The extension documentation omits the same limitation.

**Expected:** Explain the actual limits in `SECURITY.md` and reconcile the rate-limit exception with the specification.

**Pre-existing:** The polling and execution limitations existed in the shared machinery. These extension-specific claims are new.

## P3 findings

### 15. Withdrawing forms can exceed the answer-retention bound

`crates/tervin-app/src/sidecar.rs:2137–2168`

`answer()` enforces `KEPT_ANSWERS`. `take_back()` appends cancellations without applying that bound.

Repeatedly opening a form, withdrawing the ask and restoring it can accumulate more than 16 answers. A subsequent ordinary answer removes only one.

Use a single bounded insertion function for both paths.

**Pre-existing:** No.

### 16. The Ledger can say a refused program was started

`ui/src/lib/strings.ts:850–851`
`crates/tervin-app/src/sidecar.rs:1028–1040`

A Rules denial produces a sealed `Actor::Extension` Run with outcome `Refused`. Its actor description nevertheless says “which you started.”

Describe it as the program the person asked to start, or derive the sentence from the outcome.

**Pre-existing:** The analogous sidecar wording existed. The extension wording is new.

### 17. Shared approval messages contain prohibited wording

`crates/tervin-app/src/sidecar.rs:1138–1149`
`ui/src/surfaces/settings/extension-program.tsx:73–75`

A held launch that becomes stale before the answer can produce “Approved, but not started”. The extension page renders that sentence directly. Another branch refers to `.tervin/sidecars.toml` even for a person-owned program.

Use owner-specific wording such as “You chose to start it, but its files changed while it waited.”

**Pre-existing:** The messages existed for project sidecars. Their use for extensions is new.

## Test review

The integration harness is a strong choice. It uses real installed copies, subprocesses, a descendant relay and the production control socket. The following claims need stronger assertions.

All line references in the first table are to `crates/tervin-app/tests/extension_programs.rs`. These are **P3 test-coverage findings**, newly introduced with this suite. The production defects they could miss retain their severities above.

| Lines | Test claim | Assessment |
|---|---|---|
| 45–76 | Relay helper | Appropriate helper. It explicitly makes no independent behavioral claim. |
| 321–348 | Installation starts nothing and Rules decide Start | Substantially demonstrated. Also assert no held request and no launch record from installation itself. |
| 350–371 | Held start runs once after approval | Proves waiting and eventual execution. It does not count executions or inspect the once-only scopes. |
| 373–384 | External control off prevents Start | Checks the returned error and explanation. Add a negative process assertion. |
| 386–421 | Short environment | Good real-process coverage. Restore the original environment variables instead of unconditionally removing them. This test does not establish log confidentiality. |
| 424–446 | Manifest refusal and audit | Good operation and visible-state coverage. Audit correlation is insufficient. |
| 448–473 | Withdrawal affects the next call | Good sequential coverage, including malformed storage. No concurrent withdrawal or fresh-process persistence check. |
| 475–495 | Form answering and cancellation | Demonstrates both normal paths. Add an assertion that the pending form is unreadable while its ask remains withdrawn. |
| 498–528 | Forbidden operations and indirect pane output | Demonstrates the listed typed refusals and title omission for the constructed pane. It does not establish every indirect path. Check the refused badge's audit verdict too. |
| 530–554 | Agreement per connection | Good coverage of missing, unsupported and successful agreement, including a second connection. |
| 556–580 | Token omission and process attribution | Good coverage of ordinary, established process identities in wide mode. Missing startup, retirement, uncertain identity and Apple-event coverage. |
| 582–606 | Project independence | Proves survival of project switches and a same-named sidecar stop. It never exercises project policy against a fresh or held extension start. |
| 608–631 | Changed byte and executable bit | Adds a file, then changes a mode while already stopped. It never modifies an existing byte or executable bit during a live run. |
| 633–652 | Token retirement and rotation | Good normal-exit coverage. The second launch should also establish a successful contract using its new token. |
| 654–679 | Replacement and removal stop first | Checks process state after completion. A delete-then-stop implementation could pass. Observe that the process is gone before the filesystem change. |
| 681–709 | Quit and external-control shutdown | Demonstrates ordinary shutdown of one group and survival of one bystander. Missing concurrent Start and rapid disable/enable cases. |
| 711–727 | Rate limit recorded once | Good sequential boundary test. It should also verify reset and independence between launches. |

### Additional test gaps

- **P3 — Audit helper.** `extension_programs.rs:282–290` finds any matching requested row and independently finds the latest decided row. It can attribute another extension's decision to the fixture. Use a correlated pair and assert both rows.
- **P3 — Settings switches.** `ui/src/surfaces/settings/settings.extensions.dom.test.tsx:257–278` claims each ask has a switch, but checks only `show status`. It also replaces the withdrawn fixture before checking the other switch and simulates a held response alongside an already-running row.
- **P3 — Settings form.** `settings.extensions.dom.test.tsx:287–307` proves routing of a decline. Add a submitted value and verify the extension ID, form ID and actual answer.
- **P3 — Reserved storage.** `crates/tervin-app/src/commands.rs:21491–21510` does not include the new withdrawn prefix in the keys tested by `settings_set_refuses_every_key_another_command_owns`.
- **P3 — Audit failure.** No new integration test forces either audit insert to fail and asserts the resulting refusal and absence of an effect.
- **P3 — Ledger.** The serialization and UI tests do not establish that a real extension launch produces the expected sealed Run, actor, working directory, project association and outcome.

The new manifest tests are generally focused and convincing. The executable-bit digest test at `crates/block-engine/src/extension.rs:790–804` correctly distinguishes the owner's executable bit from unrelated permission changes.

## What looks sound

- Separate program and project-sidecar tables, with project changes reaching only the latter.
- Direct execution of the declared file with explicit arguments, a `/` working directory and an environment allowlist.
- The closed manifest vocabulary and the separate operation table.
- The contract handshake being stored per connection.
- Reading executable metadata from the opened file, incorporating it in the versioned digest, copying it as `0700` or `0600`, and checking the resulting copy.
- Reserving the withdrawn-settings prefix against generic settings writes.
- The explicit warning that the program runs as the person and is unconfined.

I found no clear new regression in ordinary project-sidecar restart behavior. The inherited lifecycle races remain relevant to both owners.

**Overall verdict:** Keep the shared supervisor and separate ownership model. Block the merge until lifecycle registration and replacement are coordinated, caller identity is accounted for throughout the lifecycle, and audited decisions correspond to actual operation outcomes. The current tests establish much of the sequential behavior, but they do not establish those guarantees under concurrency.