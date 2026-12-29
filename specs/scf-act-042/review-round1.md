I reviewed `git diff origin/v3-p4-models...HEAD` against the owner’s plan, including the requested implementation, tests and documentation. I also checked the API contracts at SCF’s pinned commit `30de54b0f` in the local checkout.

**I would block shipment.** The ordinary single-window path has sensible safeguards, but concurrent windows, incomplete responses and interrupted writes break several of the promises.

This was a static, read-only review. I changed nothing, ran no tests or network commands, and contacted no server.

## P1 — Shipment blockers

### 1. Opening another sheet can re-enable an operation already underway

`crates/tervin-app/src/scf.rs:657–667, 1028, 1312, 1342`

`Desk::press` consumes the digest, but `Desk::show` can immediately insert the same digest again. The digest identifies content and is deterministic.

Window A starts a run. Before SCF answers, window B opens the same Task, obtains the same digest and presses Start. Both POSTs can reach SCF. The same sequence works for an approval that remains pending.

The React `busy` refs protect individual component instances only. The existing concurrent-press tests never reopen the sheet between presses.

**Fix:** Track in-flight operations separately from displayed snapshots. Reserve the operation atomically, reject overlapping sends across windows, and issue a fresh, single-use presentation identifier for each opening. Use the existing cross-process Task hold where appropriate.

### 2. A deciding token can be bound to the wrong server

`ui/src/surfaces/board/ScfApproval.tsx:179–229`  
`crates/tervin-app/src/scf.rs:622–630, 678–686, 2082–2090`

The paste form says “this server” without identifying it. The hold command accepts only the token and looks up the current connection when its blocking worker executes.

A person opens Approvals for server A. Another window saves server B. The first window still displays A’s results and accepts A’s deciding token, which the host binds to B. Opening an approval can then send that token to B.

There is also a race between reading the connection and updating `Desk`.

**Fix:** Display the exact server beside the password field. Issue a host-owned connection generation and require the hold command to present it. Serialize connection changes and token binding, rejecting stale generations.

### 3. Forgetting the deciding token does not stop a pending decision from using it

`crates/tervin-app/src/scf.rs:633–635, 1140–1149, 1184–1196`

`decide` clones the deciding token before its two or three network reads. Forgetting it or saving another server clears `Desk`, but the pending operation retains the clone and can subsequently POST with it.

The window can therefore confirm that it forgot the credential while Tervin is still preparing a new authenticated write.

**Fix:** Associate the credential with a generation and invalidate outstanding preparations on forget, replacement or server change. Check that generation immediately before committing to the POST. Distinguish an operation already transmitted from one still being prepared.

### 4. A successful response need not belong to the requested approval or Task

`crates/tervin-app/src/scf.rs:1088–1096, 1193–1216, 1370–1395`

The entire success check is whether `status` or `run_id` is a string.

Consequently:

- An approval response naming another approval and reporting `"approved"` produces “Approved in SCF.”
- An unrelated JSON object containing `"status":"ok"` becomes a recorded decision.
- An empty or malformed run ID, or a response naming another SCF task, becomes a successful start and replaces the Task’s link.

The pinned SCF contract provides `approval_id`, a defined gate status and an outcome for decisions. Its start response provides the run and task identities.

**Fix:** Deserialize endpoint-specific response types, validate their identities and permissible outcomes, and classify inconsistent or incomplete responses as `Unseen`. Perform that validation before writing the Ledger outcome.

### 5. Redirects and interrupted refusals are reported as definitive refusals

`crates/tervin-app/src/scf.rs:794–804, 1098–1104`

A 302, 303 or 307 response becomes `SentState::Refused` and `Outcome::Failed`. A redirect establishes neither whether the original POST was applied nor what SCF decided.

A truncated 4xx response also becomes a definitive refusal with a null body, despite the acceptance scenario requiring an incomplete answer to be reported as unseen.

For starts, both paths can restore the old link and conceal a potentially accepted request.

**Fix:** Keep redirects disabled. Treat redirects and incomplete answers as uncertain, preserving the observed HTTP status in the explanation. Reserve `Refused` for complete responses that establish refusal.

### 6. An escaped credential can reach IPC and the event database

`crates/tervin-app/src/scf.rs:590–597, 1497–1508, 1820–1842, 296–317`

**Pre-existing for the starting token. Newly affects the deciding token.**

The CLI and SSE paths remove literal token strings before parsing JSON. JSON decoding can reconstruct a token whose characters were escaped in the response.

The CLI then returns it through IPC. The event path can put it into the event summary, payload, database and window.

The new HTTP path already understands this distinction through `cleaned`. The older paths still use textual substitution.

**Fix:** Sanitize decoded JSON keys and values on all three paths before constructing errors, events, raw payloads or IPC responses. Preserve a safe fallback for non-JSON text. Add escaped-token fixtures to both existing integration suites.

### 7. Redaction depends on whichever deciding token happens to be held when the answer arrives

`crates/tervin-app/src/scf.rs:590–597, 691–700, 1369, 1493–1500, 1821–1826`

`without` consults the global desk each time it processes text. A start explicitly supplies only the starting credential.

If the deciding credential is forgotten or replaced while a start, CLI read or follow is outstanding, an answer echoing the former deciding credential can pass through unchanged. In a start response, an unchecked returned identifier can even put that value into `scf.run.*`.

The injected `Desk` used by most integration tests is also different from the global desk consulted by `without`.

**Fix:** Give each operation a consistent redaction context covering the credentials relevant to that operation. Cancel or invalidate outstanding operations when necessary on credential changes. Validate returned identifiers before persistence.

### 8. Following a Task’s run can contact a different server

`ui/src/surfaces/board/useBoard.ts:692–700, 894–895`  
`crates/tervin-app/src/scf.rs:1236–1242, 1892–1906`

The link retains `server`, but the Follow action passes only `run_id`. The host resolves the current Settings connection.

Start a run on A, change Settings to B, then choose “Follow its SCF run.” Tervin sends A’s run identifier to B and could display B’s unrelated run. The card does not name the original server.

**Fix:** Resolve the stored link on the host using the Task ID, require its server to match the active connection, and refuse with an explanation if it differs. Display the link’s server on the card and sheet.

The older general-purpose Follow command already used the current connection. The cross-server Task-link path is new.

### 9. Concurrent starts and deletion can overwrite or resurrect links

`crates/tervin-app/src/scf.rs:1353–1382, 1397–1399`  
`crates/tervin-app/src/work.rs:2653–2656`

The previous link is read, the provisional link written, and the final link written or restored as independent operations.

For example, start A writes its provisional link. Start B reads that link and replaces it. A succeeds. B is refused and restores A’s provisional link, losing A’s confirmed run ID.

Deleting the Task during a start similarly removes the link, after which the returning start can recreate it.

**Fix:** Use `work::hold_task_alone` across the start lifecycle and coordinate deletion with it. Give provisional records an operation ID and condition every replacement or rollback on ownership of that record.

### 10. A failed write can destroy the last confirmed run or claim an unsent run was sent

`crates/tervin-app/src/scf.rs:1358–1361, 1374–1382, 1397–1399`  
`ui/src/lib/strings.ts:284–285, 297–298`

The provisional link replaces the existing link before `act` creates its sending marker or sends anything.

A process exit between those writes loses the previous run and leaves a card saying SCF was asked. A failed marker write followed by a failed rollback has the same effect. A failed final write leaves a permanent “answer was not seen” card even though Tervin observed success.

Rollback failures are discarded.

**Fix:** Preserve the confirmed link separately from a pending operation. Record preparation and transmission uncertainty explicitly, atomically finalize the link where possible, and surface persistence failures without rewriting the observed network outcome.

### 11. Ledger recovery can duplicate a request and contradict its observed outcome

`crates/tervin-app/src/scf.rs:1066–1071, 1112–1115, 1977–1985`

The Ledger append and marker deletion are separate writes. A crash or failed deletion after a successful append leaves the marker behind. On restart, reconciliation creates a different Run ID and appends an additional `Unobserved` row.

A second Tervin process opening the same store can also reconcile a request that the first process is still executing.

If the original append fails after SCF answers, only the intent survives. Recovery loses the known outcome.

**Fix:** Give each operation a stable identity, preserve its observed outcome, and make finalization and recovery idempotent. Coordinate recovery with live owners. Ideally append the Ledger row and remove the marker in one store transaction.

The follow implementation already had the append/deletion gap. The branch extends it to decisions and starts.

### 12. The gate can change after the comparison and before the decision

`crates/tervin-app/src/scf.rs:949–974, 1149–1158, 1172–1196`

The second context read precedes the pending-list request, local work and POST. SCF can change the underlying context during that interval. The decision carries no expected context revision.

The pinned SCF decision endpoint accepts the decision, note and fact IDs. It does not accept a condition requiring the context read by Tervin to remain current.

The implementation performs the owner’s requested reread, but the stronger guarantee in `docs/AGENTS.md:260–261` cannot be established by this client alone.

**Fix:** Obtain an SCF-supported revision or conditional-decision mechanism that checks the reviewed context during resolution. Until then, describe the precise protection the reread provides and the remaining race.

## P2 — User-visible defects

### 13. The SCF task selection is independent of the reviewed sheet

`ui/src/surfaces/board/StartScf.tsx:43–48, 108–141`  
`crates/tervin-app/src/scf.rs:1295–1299, 1332–1344`

The sheet digest excludes the SCF task. The board read discards provenance, and an editable field accepts any syntactically valid UUID without requiring a board selection.

A person can accidentally supply an unrelated existing task. A server change during the picker’s lifetime can also mix a board result from one connection with a sheet from another.

This matters because SCF can incorporate the selected task’s own specification and settings into the governed run.

**Fix:** Bind the selection to a board read from the sheet’s connection. Show the selected task’s key, title and ID together, and include the confirmed selection in a host-owned final snapshot. If manual IDs remain supported, resolve and display them before confirmation.

### 14. The project change leaves the SCF dialog selection behind

`ui/src/surfaces/board/useBoard.ts:553–566, 1273–1274`

The project-change reset clears other pending actions but leaves `scfId` intact. Returning to the original project can reopen the old dialog automatically. A project-switch notification that ultimately leaves the root unchanged can also remount the dialog and discard the current selection or result.

**Fix:** Clear `scfId` with the other pending actions. Preserve outstanding operation outcomes independently of the dialog component.

### 15. Closing an approval can silently discard its result

`ui/src/surfaces/board/ScfView.tsx:46–52, 141–152`  
`ui/src/surfaces/board/ScfApproval.tsx:87–99`

Close, another list read, a tab change or a token change can unmount the approval while its request is outstanding. The host continues processing it, but the only handler displaying the eventual result belongs to the removed component.

The person can reopen a still-pending gate without learning that a vote was recorded or an answer was unseen.

**Fix:** Retain in-flight state and results above the approval component, keyed by operation and gate. Prevent accidental dismissal or provide a persistent completion notice.

### 16. A late read can be displayed under the wrong SCF tab

`ui/src/surfaces/board/ScfView.tsx:76–89, 116, 152`

**Pre-existing read race, with a new consequence.**

Switching tabs clears the displayed result without invalidating the pending request. A board response arriving after switching to Approvals is rendered using the approval columns. Every row with a string ID now gets an Open button that requests an approval for that board task ID.

**Fix:** Associate each request with a generation and command, discard superseded results, and validate the returned envelope kind before rendering actionable rows.

### 17. Approval reads can run twice in development

`ui/src/surfaces/board/ScfApproval.tsx:68–85`  
`ui/src/main.tsx:303–311`

The application uses React Strict Mode. Its development effect replay calls `open()` twice. Cleanup suppresses the first result in React but does not stop either host read, its Ledger entry or its `Desk::show`.

A late first read can replace the digest corresponding to the approval actually displayed.

**Fix:** Initiate the read from the explicit Open action or deduplicate outstanding reads. Ensure obsolete reads cannot register a presentation on the host.

### 18. Some failures are classified as “not sent” without that evidence

`ui/src/surfaces/board/ScfApproval.tsx:91–95`  
`ui/src/surfaces/board/StartScf.tsx:61–67`

The approval catch block assigns `not_sent` to every rejected IPC invocation. A lost IPC response or host-side panic after transmission does not establish that. The start catch block leaves Start available even when the host may already have consumed the presentation.

**Fix:** Return typed preparation failures separately from transmitted outcomes. Treat transport-level uncertainty as unknown, and require a fresh read before another attempt.

## P3 — Documentation and test claims

### 19. Several displayed and documented guarantees are too broad

- **`docs/AGENTS.md:262, 277`** — Some SCF gates only record decisions. The pinned SDK explicitly distinguishes them. Also, the starting token is intentionally available through the environment, so the statement that no agent can start anything in SCF exceeds what Tervin controls. Describe the absence of Tervin automation routes and SCF’s gate-specific enforcement.
- **`docs/AGENTS.md:265–266, 274–275`** — The personal-token examples omit the required `name` field from the pinned SCF request model. Include complete examples.
- **`ui/src/lib/strings.ts:284`** — “Leaves that one going in SCF” claims the previous run is still running. Say that starting again does not stop or change the previous run.
- **`crates/tervin-app/src/scf.rs:622–629`** — An invalid replacement says Tervin holds no deciding token, although validation returns before removing a previously held one. Report that the replacement was refused and accurately state whether the previous credential remains.
- **`specs/042-forge-connected/spec.md:90`** — The documented 404 sentence still describes the former behavior. Update it to match the new distinction between a missing run and one awaiting gates.

### 20. Test names promise more than their assertions establish

| Location | Gap and concrete fix |
|---|---|
| `scf_act.rs:167–192` | The “endless answer” is a finite 4 MiB plus one byte response. Add a server that holds the connection open and verify the deadline. |
| `scf_act.rs:400–414, 757–767` | The two-press cases cover one previously registered digest. Add another opening while the first POST is blocked, using two windows and a second process where applicable. |
| `scf_act.rs:520–537` | “Only a spec gate” tests two actions on a spec gate. Add a non-spec gate containing `knowledge_refs`, and assert field absence with `get()` instead of treating absent and JSON null as equivalent. |
| `scf_act.rs:583–613` | The test checks the note only against database bytes. It never asserts its absence from `said`, and never captures logs. Make SCF echo the note, check the actual promised boundaries, capture tracing, and narrow the name where returned notes are permitted. |
| `scf_act.rs:617–646` | “No child’s environment” examines one fake SCF CLI child. Add representative pane and agent child-environment checks or narrow the claim. |
| `scf_act.rs:649–659` | The closed-window test manually inserts a marker. Add interrupted finalization, failed marker deletion and concurrent live-owner recovery cases. |
| `scf_act.rs:664–691` | The “nothing but the window” test scans six Rust spellings. It cannot establish that a press caused the operation or detect automatic frontend invocation. Add behavioral UI and command-routing tests. |
| `scf.dom.test.tsx:90–116, 232–250` | The approval fixture omits several required context sections. The start fixture uses a non-UUID SCF task ID the real host rejects. Exercise complete wire-shaped fixtures and assert all displayed fields. |
| `forge_stream.rs:451–474` | **Pre-existing.** The Ledger assertion iterates over a store populated by `follow_with`, which does not append the final follow Run. Require a nonempty Ledger result through `follow`, or move that claim to the existing full-follow test. |

## What held up

I found no automatic POST caller in the reviewed application code, and no retry loop around either acting POST. The explicit `retry::never()`, disabled redirects and proxy, sensitive authorization header, password field, server-inclusive digest, host-side action filtering, and Task project lookup are all appropriate safeguards.

The main issue is that several guarantees hold for an uninterrupted interaction in one component, while the application supports multiple windows, concurrent operations and recovery after interruption.

VERDICT: CHANGES NEEDED

---

## What was done with it

Fixed, each with a test that failed first: 1 (one request on its way per gate or Task), 3, 4, 5, 6, 8, 9, 10 (the last confirmed run is kept beside an unseen start), 14, 15, 16, 18. In 11, a marker that outlived its row adds no second one. 2 is fixed with a test written beside it, since the call changed shape: a paste is kept only for the server named beside the field. In 7, a start takes the held deciding token out of the answer too, which no test of its own holds. 19 and the test names in 20 that said too much are corrected, and the spec-gate test has a gate of another kind.

Not changed:

- 7, the rest: SCF is not given the deciding token by a read through the command line or a followed stream, so neither can echo one forgotten since.
- 11, the rest: a second Tervin process starting on the same store while the first is mid-request can write that request's row as not seen. The follows of 042 have had this since they were built, and the store has no owner for a marker.
- 12: SCF's decision endpoint takes no revision. `docs/AGENTS.md` says what the second read does not catch.
- 13: the id is on the screen when Start is pressed, and a start for another server than the sheet's is refused by the digest. The field stays because the command line lists 100 tasks at most.
- 17: a development build only. The second read is of the same gate; where it differs the press is refused.
