# Gate plan for the Codex app-server, for adversarial review (T005)

Written 2026-11-05 against the working tree on `v3-p4-models`, where US1 has landed uncommitted:
`crates/agent-runtime/src/codex/app_server.rs` declines every approval Codex asks for (`NO_GATE`).
This plan replaces that blanket decline with Tervin Rules. It changes the approvals path, so
Constitution IV and spec FR-013 require this review before T006 and T022.

## Facts the plan rests on (checked against codex-cli 0.163.0's own schema)

- `item/commandExecution/requestApproval` params: `threadId`, `turnId`, `itemId`, `startedAtMs`
  required; `command` is a **nullable string** (not argv; research R3's `shell_words::join` step is
  dropped), `cwd` nullable, `reason` nullable, `kind` is `command` or `writeStdin` (input to an
  existing terminal), `approvalId` nullable.
- `item/fileChange/requestApproval` params: `threadId`, `turnId`, `itemId`, `startedAtMs`, `reason`,
  `grantRoot`. The changes themselves are not in the request; they arrive on the `fileChange` item's
  `item/started` (`changes[{path, kind: {type}, diff}]`).
- Response `{decision}`: the schema offers `accept`, `acceptForSession`, `acceptWithExecpolicyAmendment`,
  `applyNetworkPolicyAmendment`, `decline`, `cancel`.
- Tervin launches with `approvalPolicy: "on-request"`, `approvalsReviewer: "user"` and the
  `workspace-write` or `read-only` sandbox, so Codex asks only for what its sandbox would block.
  Everything the sandbox allows runs without a request and is observed, not gated.

## The decisions

1. **The answer type is closed.** A private `enum Decision { Accept, Decline, Cancel }` with a
   hand-written `fn wire(self) -> &'static str`. No code path can produce `acceptForSession` or either
   amendment; T020 asserts the serialised set and that those strings appear nowhere else in the module.
2. **Mapping.** `ArbiterDecision::Allow` → `accept`; `Deny` → `decline`; `Unanswered` → `cancel` with
   no `permission.denied` (the existing "held, nobody answered" audit row); no arbiter → `decline`
   with `NO_GATE`; Stop or `interrupt()` while a request is open → `cancel`, then `turn/interrupt`.
3. **What the arbiter is shown.** One adapter-side rule, because the classifier only reads a command
   for names in `SHELL_TOOLS` and renders anything else as `{tool} {json}`, which it rates **Low**:
   - `kind: "command"` with a non-empty `command`: `tool_name: "shell"`, `input: {command, cwd}`, with
     the request's own `cwd` (the thread's cwd when null). `SHELL_TOOLS` gains `"shell"` (T006).
   - a file change whose `itemId` matches a `fileChange` item seen on `item/started`: `tool_name:
     "apply_patch"`, `input: {changes, reason, grantRoot}`; `"apply_patch"` maps to
     `ActionKind::FileWrite` (T006).
   - **anything else is declined without asking the arbiter**: `kind: "writeStdin"`, a null or empty
     `command`, a file change Tervin never saw the item for. The reason names it ("Tervin cannot see
     what this would run, so it declines it"). Presenting these to the arbiter would be asking it to
     rate a tool name, which is the failing open `SHELL_TOOLS` exists to close.
4. **Events.** Before the arbiter: `permission.requested {interceptable: true}` and
   `thread.state WaitingForPermission`; after: `permission.granted {authority: Tervin, scope: "once"}`
   or `permission.denied {authority: Tervin}`. A `commandExecution` item that later completes
   `declined` and whose `itemId` Tervin answered is not credited to Codex a second time; one Tervin never
   answered keeps the existing `ProviderNative` denial.
5. **Each request is answered exactly once**, recorded by JSON-RPC id. A second message with an id
   already answered is ignored. The bridge capability rises from `Partial` ("unproven until a request
   is answered") to `Supported` for the session only on `serverRequest/resolved` naming an id Tervin
   answered.
6. **The wait.** `wait: None`: Codex blocks on the request with no timeout of its own that the schema
   states, so a person may take as long as they need. Unverified: whether Codex times a request out.
7. **Fallback.** Only an `initialize` that times out or a process that exits before answering it
   falls back to `exec`, which is observed and says so. A `thread/start` error is the launch's error.

## Open for the reviewer

- Q-A: is declining every unclassifiable request (decision 3) right, or should those reach the
  arbiter as a `ToolCall` that policy can never auto-allow? The plan chooses decline.
- Q-B: `approvalId` lets several callbacks share one `itemId` (zsh-exec bridge). The plan answers each
  by its JSON-RPC id and shows the arbiter each command; is anything lost by not grouping them?
- Q-C: the sandbox decides what is asked. A command the sandbox allows (inside the workspace, no
  network) is never shown to Tervin Rules. Is the capability text "Tervin Rules answer what Codex asks;
  what its sandbox allows runs without asking and is observed" sufficient, or does the default sandbox
  need to be `read-only` so more is asked?

## Review (2026-11-05, adversarial, Codex, read-only)

The plan does not land as written. Findings, each to be resolved before T006 and T022:

- **High.** `apply_patch` as `FileWrite` still reaches the classifier as a truncated tool summary
  (`state.rs` around `:2544`), so a short patch deleting a file outside the workspace can rate Low and
  be accepted, and different patches can share a standing-grant key. The assessment and the approval
  must bind to the complete structured changes.
- **High.** `/bin/zsh -lc 'rm -rf ~/Documents'` is classified as `zsh` and rated Low. Confirmed on the
  shipped classifier, and wider than Codex: every prefix wrapper and `sh -c` bypasses it for every
  agent. Fixed separately first: `docs/superpowers/plans/2026-11-05-wrapper-classification.md`.
- **High.** The reader awaits the request handler inline; with `wait: None` an interrupt reply or a
  resolution notice would block behind a person. Dispatching off the reader then needs atomic
  pending-to-answered ownership, so an Allow racing a Stop cannot send both `accept` and `cancel`, and
  shutdown must invalidate waiters and sheets.
- **High.** Keeping only `command` and `cwd` drops `networkApprovalContext` and `reason`: a
  managed-network request for `python uploader.py` would be judged as a local command without its
  destination. Preserve and assess the requested access. A non-null `grantRoot` (session-wide write in
  the schema, its behaviour marked uncertain there) is declined until verified.
- **Medium.** Suppressing Codex's own `declined` for a whole `itemId` hides a native refusal for a
  second callback on the same item. Correlate by callback and decision.
- **Medium.** The bridge must not rise to `Supported` on a resolved `NO_GATE` refusal; only on a
  delivered answer from an installed arbiter for a matching request and thread.

Answers: **Q-A** decline what cannot be classified; a later review route may never auto-grant.
**Q-B** decide by JSON-RPC id and keep `approvalId`, thread, turn and item for attribution.
**Q-C** keep `workspace-write`, with the boundary stated beside the capability and on each action;
`read-only` would not make interception universal either.

Sound as planned: the closed answer type, the nullable-string `command`, the no-arbiter decline and
the `thread/start` failure boundary.

## Revision 2 (2026-11-05), answering the review

- **Wrapped commands.** Fixed in the classifier for every agent (see
  `docs/superpowers/plans/2026-11-05-wrapper-classification.md`): `/bin/zsh -lc 'rm -rf ~'` is
  classified as `rm -rf ~`, and code Tervin cannot read is High. `SHELL_TOOLS` gains `"shell"` (T006).
- **Patches, judged per file and never as a summary.** `apply_patch` is not a tool name the arbiter
  sees. A file-change request becomes one arbiter request per change in the `fileChange` item seen on
  `item/started` for that `itemId`, using the routes Claude's file tools already take: an add or update
  is `tool_name: "Write"` with `input.file_path` (the absolute path, `cwd`-joined when relative), and a
  delete is `tool_name: "shell"` with `input.command = "rm -- <path>"` (quoted with `shell_words`), so
  the classifier and the file-write rules judge each path on its own and a standing grant is keyed on
  one path, never on a truncated list. Codex gets `accept` only when every change was allowed; the
  first denial makes it `decline`. More than `MAX_PATCH_FILES` (64) changes, a change whose path is
  empty, or no item seen for the `itemId`, is declined without asking.
- **What the request asks for beyond the command.** A non-null `networkApprovalContext` (the request
  is for network access the sandbox would block), a non-null `grantRoot` (session-wide write in the
  schema, its behaviour marked uncertain there) and `kind: "writeStdin"` are declined without asking,
  with a reason naming which, until each has a mapping that shows the arbiter what is really asked.
  `reason` is carried on every arbiter request as `input.reason` so the sheet shows it.
- **Waiting off the reader, answered once.** Approval requests are handled in a spawned task, so the
  reader keeps serving interrupt replies, `serverRequest/resolved` and item notifications while a person
  decides. `Shared::claim(id) -> bool` inserts the JSON-RPC id into `answered` under one lock and returns
  false when it was already there; the arbiter path, Stop and shutdown each claim before writing, so
  exactly one of `accept`, `decline` or `cancel` is sent. A duplicate request id is claimed by the first
  arrival and the second is ignored. Shutdown sets `stopped`, aborts every in-flight handler task and
  answers `cancel` to each unclaimed id before closing stdin. Not in this slice, and named as open:
  removing the matching pending request from Tervin's approval sheet when the session ends.
- **Attribution by callback.** `answered` records `(id, item_id, approval_id, decision)`. A
  `commandExecution` item that completes `declined` is credited to Tervin only when Tervin's own answer
  for that `item_id` was `decline` and no other callback on the item was accepted; otherwise the existing
  `ProviderNative` denial stands.
- **What proves the gate.** `native_permission_bridge` rises to `Supported` for the session only when an
  arbiter is installed, Tervin delivered an `accept` or `decline` it decided (not a no-arbiter or
  unreadable decline), and `serverRequest/resolved` then names that id on the same thread.

The tests T013 to T020 are written against this revision before T022.

## Re-review of Revision 2 (2026-11-05, adversarial, Codex): no-go

- **Still open, High.** `Write <path>` is display text: `FileWrite` selects no path-aware rule, so an
  ordinary write outside the project is allowed and only credential markers are refused; `rm -- <file>`
  is Low; grants are keyed on the short path and ignore cwd. Under Claude this is harmless, because a
  hook only adds refusals and Claude's own checks still decide. Under the app-server Tervin's `accept`
  is the decision, so this route would approve writes outside the project without asking.
- **Still open, High.** Claim-then-abort leaves an id claimed and never answered, which shutdown then
  skips; sheet cleanup deferred lets a later standing grant answer a dead request; `reply` discards
  delivery failure.
- **New, High.** A rename (`kind: update` with `move_path`) would judge only its source; joining to cwd
  proves neither containment nor symlink resolution.
- **Still open, Medium.** `decide` drops `input.reason`; attribution by item can still misattribute.
- **Closed.** Wrapped commands; the bridge-proof rule, provided "delivered" means a successful write.

## Revision 3 (2026-11-05)

- **A file change Codex asks about is, by construction, one its sandbox would block**: the workspace is
  writable without asking, so what reaches Tervin is a write outside it or a `grantRoot`. Tervin
  therefore does not send file changes to the arbiter at all. Each path, and each `move_path`, is
  resolved with the confinement ACP's `fs/write_text_file` already uses (`resolve_in_project`, after
  symlink resolution, `acp/mod.rs`); a change all of whose paths resolve inside the project root is
  sent as an approval the user must answer on the sheet (`RequireApproval`, never a rule or a grant),
  and anything else is declined with the path that was outside. A standing grant never answers a
  Codex file change.
- **Commands** go to the arbiter as `shell` with the request's own `cwd`, and the arbiter's standing
  grants are not consulted for them either in this slice: every Codex command request is a sheet
  answer. Both restrictions are stated in the capability text and lifted only by a later reviewed
  change that keys grants on the absolute cwd and judges paths.
- **Answered exactly once, and always.** No handler task is aborted. `claim(id)` is taken by whichever
  of the arbiter's answer, Stop or shutdown comes first, under the same lock as the write, and
  `reply` returns whether the write reached the pipe. Shutdown claims every unclaimed id and answers
  `cancel` before it closes stdin; a handler whose claim then fails drops its answer. Removing the
  pending sheet when a session ends stays open, named in the capability text.
- **Attribution.** Tervin's own decline is recorded as Tervin's; Codex's later `declined` item is left
  as Codex reports it and is not suppressed. Two rows for one refusal is honest; one row credited to
  the wrong party is not.
- **`reason`** is shown on the sheet by passing it through `ArbiterRequest.input`; carrying it into
  the sheet's text is a tervin-app change made with T006 and reviewed with it.

## Re-review of Revision 3 (2026-11-05, adversarial, Codex): no-go, with a way through

- `RequireApproval` is something `decide` returns, not something a caller can demand: grants, allow
  rules and the low-risk path still answer first. **Recommended:** an explicit mode on `ArbiterRequest`,
  `Policy | HumanOnce`; under `HumanOnce`, `decide` enqueues a mandatory approval through the existing
  hold and audit path, skips every automatic answer, and the resolver accepts only a `Once` resolution.
  The sheet offering fewer scopes is not enough, because resolution does not check which scopes were
  offered. This is an approvals-path change with its own review.
- Containment by `resolve_in_project` is a snapshot of the path at check time; Codex's own writer acts
  later, so a directory swapped for a symlink, or a hard link, defeats it. Confinement has to be at the
  writer, which Tervin is not here. **So file changes are declined, not checked.**
- Exactly-once answering is closed; delivery is not. Admission and shutdown must be one atomic step,
  and a write that fails is a terminal state the session reports, not a silent drop. Indefinite waiters
  and stale sheets after a session ends remain open.
- Codex's own `declined` row is kept as an observation, not as a `ProviderNative` decision, when Tervin
  had already refused that request.
- Closed: wrapped commands, rename coverage, reason propagation, the bridge-proof rule.

## Revision 4 direction (not yet written as a plan)

The first gated slice is commands only: every `item/commandExecution/requestApproval` goes to a person
through `HumanOnce`, Once scope only; every file-change, network, `grantRoot` and `writeStdin` request is
declined with its reason; admission and shutdown are atomic; a failed delivery ends the session with a
diagnostic. `HumanOnce` is designed and reviewed first, as its own change to `runtime.rs`,
`tervin-app/src/state.rs` and `rules-engine/src/policy.rs`.

## Revision 4, built (2026-11-05), and its review

Built: every `item/commandExecution/requestApproval` with a readable command goes to a person through
`Answering::HumanOnce` as `tool_name: "shell"`; file changes, network access, `grantRoot`,
`writeStdin` and a request naming no command are declined unread with their reason; approvals are
handled off the reader; each id is admitted and answered once.

Adversarial review of the built gate (Codex): no-go, seven findings, all fixed, each with a test:

- `SHELL_TOOLS` lacked `"shell"`, so a person saw a 160-character summary and could approve a hidden
  destructive tail. Added (`crates/tervin-app/src/state.rs`); test
  `a_codex_shell_request_is_judged_as_the_whole_command_it_runs`.
- A duplicate id after settlement was answered again. Every admitted id is now kept, and a duplicate
  is ignored; test `a_duplicate_request_id_is_answered_once`.
- A failed delivery emitted `ThreadFailed` and left the session running. Any failed answer now ends
  the session (`Shared::terminate`); test `an_answer_codex_cannot_receive_ends_the_session_and_says_so`.
- Writes held the request table across an unbounded pipe write, so shutdown could hang. Every write
  is bounded by `WRITE_TIMEOUT` (5 s) and a timed-out write is a failed one.
- The bridge proof ignored `threadId`, and recorded the decision after the write. It now requires the
  session's own thread and records the decision before the write, withdrawing it if the write fails;
  test `another_threads_resolution_proves_nothing_about_this_one`.
- Codex's own `declined` item was credited to Codex after Tervin had refused it. For an item Tervin
  only declined, Codex's provider-native denial is dropped; test
  `codexs_declined_item_after_tervins_refusal_is_not_a_second_refusal`.
- Interrupt left open questions live, and silently did nothing while a turn had no id. It now answers
  every open question `cancel` first, and refuses with a reason while the turn has no id yet; test
  `interrupting_with_a_question_open_answers_it_cancel`.

Accepted as is: a request admitted after shutdown closed stdin cannot be answered, because there is no
pipe to answer on and the process is being ended.

Confirming review (Codex): five of the seven closed; three blockers, now fixed:

- Item attribution was recorded after the answer was written, so a fast `item/completed` could find it
  missing (a second, wrongly credited refusal) or a later acceptance missing (a dropped native denial).
  `settle` now records the item and who decided it before the write, under the request lock, and
  withdraws it if the write fails.
- `cancel_open` on interrupt discarded failed writes. A cancel that does not reach Codex now ends the
  session, as any failed answer does.
- The delivery-failure test called shutdown itself. It now asserts the session ended on its own.

Known limit, written as a `shortcut:` comment: the id and item sets grow for the life of a session, one
entry per approval a person answered. Not forced by a test: the attribution and interrupt races, which
the code now closes by ordering rather than timing.
