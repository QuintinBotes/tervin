<!-- Codex (gpt-6.3-astra), read-only, on specs/041-sidecars-and-contributions/review-gate.md as first written. Resolutions are recorded in review-gate.md. -->
# Spec 041 review gate

**The plan is not ready for implementation on the protected surfaces.** The parser and shared digest are a sound foundation. The launch lifecycle, approval handling and attribution path need revisions.

I reviewed the gate, spec, plan, tasks, repository policy and the relevant Rust and React implementations. This was a read-only review. No files were changed and no tests were run.

## P1 — Required before implementation

### P1.1 — Consent does not cover the repository program

[review-gate.md:16–26,55–58](specs/041-sidecars-and-contributions/review-gate.md#L16) · [workspace_dir.rs:621–641](crates/block-engine/src/workspace_dir.rs#L621)

**Answer to question (a): the program's bytes must be bound to consent under the stated requirement.**

Consider the ordinary declaration `command = "bin/index"`. Two revisions of the repository can have identical declarations and different implementations of `bin/index`. The current workspace digest describes both revisions identically.

The consent record needs to identify the executable content being approved, and execution must use the approved content. This also needs a stated policy for interpreters running repository scripts. Binding only the interpreter's digest would leave the same question unanswered.

If the intended guarantee is narrower, covering only the declaration, that requires an explicit change to the requirement. A warning on the row cannot establish byte-level consent.

### P1.2 — A held launch lacks a final authorization check

[review-gate.md:16–43](specs/041-sidecars-and-contributions/review-gate.md#L16) · [state.rs:2393–2416](crates/tervin-app/src/state.rs#L2393) · [commands.rs:11153](crates/tervin-app/src/commands.rs#L11153)

The plan checks the conditions at the press and subsequently says an approved hold spawns. Those moments can be ten minutes apart.

A concrete lifecycle case is a person starting a sidecar, receiving an approval sheet, then withdrawing workspace consent before answering it. The original launch no longer has all three prerequisites.

Specify a launch identity containing the project, approved digest and declaration, with cancellation throughout the pending, starting, running and restarting states. Revalidate authorization immediately before committing a spawn, including after waits and audit writes. Project changes, withdrawal, Stop and quit must invalidate outstanding starts.

The trigger machinery's `match_answer` already illustrates why checking the current answer and the original read are separate questions.

### P1.3 — An approved hold does not establish a successful audit write

[review-gate.md:29–37,62–64](specs/041-sidecars-and-contributions/review-gate.md#L29) · [commands.rs:4477–4569](crates/tervin-app/src/commands.rs#L4477) · [ctl/ask.rs:488–511](crates/tervin-app/src/ctl/ask.rs#L488)

`resolve_request` deliberately preserves a person's approval when SQLite refuses the audit write. It can release `HeldAnswer::Approved` and return a notice about the recording failure.

Consequently, a held launch receiving approval during a database write failure has no evidence that the required decision was recorded.

Follow the existing socket delivery contract. Require a successfully recorded launch decision before spawning, including after human approval. Record and display an approved-but-not-started outcome when delivery fails.

### P1.4 — The nonce design does not establish the full attribution guarantee

[review-gate.md:78–94](specs/041-sidecars-and-contributions/review-gate.md#L78) · [ctl.rs:892–945](crates/tervin-app/src/ctl.rs#L892) · [sidecars.rs:9–14](crates/tervin-app/tests/sidecars.rs#L9)

The proposed random generation, rotation and constant-time comparison are reasonable. The evidence established by the protocol is possession of a live bearer value.

The existing fixture illustrates the distinction. The launched program supplies the value and a separate test client makes the request. The socket establishes possession without independently establishing process identity.

The plan needs an explicit, reviewed account of what evidence supports the stronger process-origin wording, including its confidentiality and lifetime assumptions. Spec 040's peer admission remains deferred. Until that is resolved, the Ledger should describe only the evidence actually established.

## P2 — Correctness and completeness defects

### P2.1 — `evaluate` creates a pending approval on restart

[review-gate.md:39–40](specs/041-sidecars-and-contributions/review-gate.md#L39) · [policy.rs:958–1010,1305–1315](crates/rules-engine/src/policy.rs#L958)

`evaluate` delegates to `evaluate_with`, which supplies a callback to `decide`. A `RequireApproval` result enters the pending set.

**Example:** A sidecar fails, its restart requires approval, and the supervisor stops it. The engine still contains an unanswered request for that restart.

Use `preview(command_line, ctx, Answering::Policy)` for the unattended decision and explicitly audit the result. Test that the pending count remains unchanged.

### P2.2 — Monitoring checks current consent without comparing the launch digest

[review-gate.md:39–43](specs/041-sidecars-and-contributions/review-gate.md#L39) · [state.rs:3050–3063](crates/tervin-app/src/state.rs#L3050)

**Example:** A running sidecar belongs to digest A. A repository update produces B, and the person consents to B before the next poll. `read_consent` for B returns `Given`. That does not establish that the running process belongs to B.

Compare each discovery against the original launch digest independently of the current answer. Preserve this identity across backoff.

Also correct the promise about *any byte under `.tervin/`*. Discovery hashes listed members. It excludes other files, and some unreadable members contribute their diagnostic sentence. Changing `.tervin/README.md`, for example, leaves the digest unchanged.

### P2.3 — The hold lifecycle is underspecified

[ctl/ask.rs:274–318,397–463](crates/tervin-app/src/ctl/ask.rs#L274) · [state.rs:3474–3548](crates/tervin-app/src/state.rs#L3474)

**Example:** The ten-minute timer expires without an answer. Ending the start thread alone leaves the engine's pending request and potentially its sheet.

Require registration inside `before_held`, `holds_until`, the existing deadline arbitration, wall-clock expiry checking after sleep, withdrawal of unanswered requests, and a refresh event on termination. Define cancellation for Stop, project close, switch-off and quit.

The existing `ctl://requests` event is suitable. The React listener refreshes approvals, and requests without a Thread reach the modal sheet.

### P2.4 — Proofmesh's restart semantics cannot be copied unchanged

[proofmesh_watch.rs:404–460,481–561](crates/tervin-app/src/proofmesh_watch.rs#L404)

**Example:** A sidecar configured `on_failure` completes successfully with exit code zero. Proofmesh's loop counts every exit and restarts it. Its `run_once` discards the exit status.

Return a typed termination result. Distinguish successful completion, failure, spawn error and deliberate shutdown. Count failures only, define the backoff reset, and make the wait cancellable.

The process-group locking and unreaped-leader pattern are appropriate. Preserve Proofmesh's final group cleanup before reaping, including when the leader exits independently. Retain retiring groups through shutdown and keep the forked-child wording conservative.

### P2.5 — Audit rows do not create the promised Ledger Run

[review-gate.md:60–76](specs/041-sidecars-and-contributions/review-gate.md#L60) · [ledger.rs:9–55](crates/tervin-app/src/ledger.rs#L9)

**Example:** A sidecar starts, runs for a minute and exits successfully without submitting anything to a pane. The proposed audit pair exists, but no Block closes and no existing Ledger writer records this process.

Define the new recording moment, its outcome, decision linkage, timestamps and refusal behavior. Keep stdout and stderr out of the Run as required by FR-005.

The actor also needs wiring through immediate and held socket dispatches. Both currently use `dispatched_by_external`, and [origin.rs:539–580](crates/tervin-app/src/origin.rs#L539) contains behavior specific to external dispatches. Carry a typed actor through those paths, preserving write settlement and withdrawal.

### P2.6 — Form identity and retention are incomplete

[review-gate.md:108–123](specs/041-sidecars-and-contributions/review-gate.md#L108)

**Example:** A form is open when its sidecar exits. The replacement launch has the same name and submits a form with the same identifier. A delayed answer from the first sheet must belong exclusively to the first request.

Use host-issued request identities tied to a launch generation. Define how `contribute` returns the form ID, how `read-form` selects it, when completed answers expire, and how duplicate submissions are handled.

One open form does not bound retained completed answers. Specify that bound too.

### P2.7 — The proposed cleaner conflicts with the field limits

[macos.rs:2259,2299–2318](crates/tervin-app/src/macos.rs#L2299)

**Example:** A valid 150-character `row.main` passed through `program::clean` becomes 80 characters plus an ellipsis. Conversely, an 81-character status can become 81 displayed characters despite the stated 80-character cap.

Separate cleaning from field-specific validation. Specify limits for `unit`, `list`, `id`, `tag`, titles, labels, enum choices and answer strings. Define update versus insertion semantics for statuses, badges and rows.

The closed vocabulary, whole-request refusal and text-only rendering are appropriate. Include the nested form schema and retained answer bounds in the tests.

### P2.8 — IPC does not identify the listing sufficiently

[review-gate.md:116–123](specs/041-sidecars-and-contributions/review-gate.md#L116) · [commands.rs:12231–12265,12441–12496](crates/tervin-app/src/commands.rs#L12231)

**Example:** Two openable projects contain identical declarations. A Settings listing is read under one project and the active project changes before its Start invocation arrives. The digest alone cannot distinguish the listings.

Return the project identity and digest together from `sidecar_list`. Require both on Start and bind Stop and Log to the intended launch. Explicitly reuse `workspace_dir_consent` and its `project` and `seen` checks, extending the consent contract as required by P1.1.

Also specify duplicate Start behavior and ensure the IPC operation does not block the window while waiting for approval.

### P2.9 — Waiting inside the Codex request arm stalls the reader

[app_server.rs:230–315,960–975,1015–1023](crates/agent-runtime/src/codex/app_server.rs#L960)

**Example:** Codex asks a form question. While it remains open, the person presses Stop. An inline wait prevents the reader from processing subsequent protocol replies and notifications.

Dispatch elicitation independently of the reader, following the approval task pattern. Track requests by session and original RPC ID, settle once, handle interrupt and shutdown, and use the elicitation reply shape throughout cancellation. The existing approval cancellation uses `decision`, whereas elicitation uses `action`.

The IPC plan also needs an answer route for Codex forms. The proposed sidecar-only `form_answer` does not provide one.

Keeping the existing explicit decline until this entire path is ready is appropriate.

## P3 — Minor corrections

- **Seal:** The gate's correction is right. [run.rs:386–387](crates/block-engine/src/run.rs#L386) seals both actor kind and name. No schema migration is necessary. Extend `name()` as well as `kind()` and `from_columns`. Test both fields and retain the unknown-kind `Unreadable` behavior.
- **Ledger UI:** Update [api.ts:1847](ui/src/lib/api.ts#L1847) and [useLedger.ts:30](ui/src/surfaces/ledger/useLedger.ts#L30) alongside `useRuns.ts`.
- **Socket coverage:** The current request vocabulary is substantially larger than the feature spec describes. Include the streaming `Watch` arm, held deliveries, window actions and the CLI client in the attribution and protocol coverage matrix.
- **Watcher:** `config_watch.rs` watches user configuration files. T006's reference to an existing project `.tervin/` watcher is inaccurate. Shared project-level polling would avoid repeating full discovery for every running sidecar.
- **Restart after app relaunch:** Reconcile T028 with the gate's explicit-start-only rule and the plan's memory-only process state. Specify whether another press is required.
- **External control:** `is_enabled` correctly reads the owner's switch. Settings should separately report an enabled switch with a failed listener, which the existing `CtlStatus` already distinguishes.

The parser, same-read declaration digest, once-only approval scope, process-group ownership pattern and actor seal are worth retaining. The unresolved consent, launch authorization, audit and attribution guarantees prevent approval of the gate as written.

**NO-GO**