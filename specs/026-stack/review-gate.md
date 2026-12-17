# Spec 026 review gate (T002)

Branch `feat-stack-026`, cut from `origin/v3-p4-models`. One independent read-only review of
the built diff by Codex (`gpt-6.3-astra`, `--sandbox read-only`, reasoning effort high), as
`brief-common.md` asks for a change touching protected surfaces.

## What is protected here

- The IPC command surface in `tervin-app`: six new commands in `work.rs`
  (`partner_check`, `partner_launch`, `partner_stop`, `partner_answer`, `stack_status`,
  `stack_doctor`), and `partner_launch` refusing a window that is not a workspace.
- Approvals and audit: a partner process seals one Ledger Run with `Actor::Human`, the
  person's command as intent and the exit as observed (T016, owner decision T039).
- The outbound list: `bin/stack-partner` is a new `OUTBOUND` row and a `SECURITY.md` row.

Items (a) and (b) of T002 (the classifier's `Publishing` findings and `publish_guard.rs`) were
built and reviewed on `feat-publishing` (T008 to T011); item (c) (`HookRun.updated_input`) is
not built on this branch (T004, T005 left out, see tasks.md).

## The brief, items (d) to (h)

(d) the six commands, and that no trigger, `.tervin/` step, `tervin ctl` verb or agent path
reaches `partner_launch` (FR-007); (e) one sealed Run per partner process; (f) the `OUTBOUND`
row and the `SECURITY.md` sentence, including the user's `partner-ledger.jsonl`; (g) the
child's environment: Tervin's own passed through, no `STACK_*` or `CLAUDE_CONFIG_DIR` set,
added or widened; (h) Stop signalling the process group Tervin created and nothing else.

## Verdict and findings

(recorded below after the review)
