# Spec 037 code review, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-code-review-brief.txt` (codex-cli 0.169.0; 213,922 tokens) against cb1116eb on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `b9de2171..cb1116eb` on `wave-3-boundary-hardening`. No files changed. I found no P1 or P2. Three P3 wording gaps remain.

1. **Surface 1 — standing grants: matches the reviewed plan.**

   Exact text, actor, host and canonical place are matched as specified; task grants match text, actor and Thread. Pending placement is captured separately without changing `ApprovalRequest`. Both placement paths use the same function; I found no differing placement algorithm that permits an unintended grant. The documented filesystem-root exclusion only narrows coverage. See [policy.rs:504](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:504) and [policy.rs:857](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:857).

   I found no shipped control that sends an unoffered scope. The sheet gates its buttons on `available_scopes`; other answering surfaces send Once. A manually constructed IPC request can reach the misleading `once_only` word, but the refusal still decides nothing.

2. **Surface 2 — verification wording: incomplete. P3 — the Ledger still claims an empty ledger means nothing ran.**

   Append runs, drop `runs_refuse_delete`, delete every run, then open Ledger and check its seal. Verification returns `Intact { checked: 0 }`. The corrected result says “No rows are present,” while the same screen still displays **“Nothing has run yet.”** That contradicts the retained requirement in [spec.md:71](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/spec.md:71).

   The surviving sentence is at [LedgerSurface.tsx:65](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/ledger/LedgerSurface.tsx:65). An existing DOM test explicitly requires it at [ledger.dom.test.tsx:634](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/ledger/ledger.dom.test.tsx:634); the new test checks only the hook’s verification-result text, so it misses the contradiction.

   The other requested wording changes are present. `Verification`, `verify`, sealing, `append_run`, `verify_ledger` and the inspected readers are unchanged.

3. **Surface 3 — MCP: matches the reviewed plan.**

   Every off branch returns before bookkeeping or tools. Revision errors retain precedence, notifications remain silent, and modern `ping` retains `-32601`. See [mcp_server.rs:433](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:433).

   The framing bound is correct: at most `MAX_LINE_BYTES` is accepted, including any newline; byte `MAX_LINE_BYTES + 1` causes one refusal and termination. Exactly-bound input without a newline waits for EOF or another byte. Invalid UTF-8 consumes its bounded line before returning a parse error, preserving the next line’s framing. See [mcp_server.rs:577](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:577).

4. **Surface 4 — hooks: the encoding implementation matches; the exact-round-trip claim needs qualification. P3.**

   PowerShell still replaces every backslash with `/` before encoding at [tervin.ps1:57](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:57). Thus a provider path containing literal U+005C is transformed before serialization. The commit acknowledges this retained behavior, but [spec.md:95](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/spec.md:95) and [plan.md:771](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:771) still promise exact UTF-8 round trips without that qualification.

   I found no terminator-injection route in the four changed OSC 7 writers, nor a new process in their cwd reports. The zsh option normalization is function-local. The new reader leaves earlier callers on their previous completion-based path; the directory probes use escaped inputs and controlled prompts.

   Fish and PowerShell conclusions remain source-based. The documents correctly distinguish reading them from observing them.

5. **Surface 5 — stores: migration logic matches; the new whole-open documentation overstates the guarantee. P3.**

   Both migrations lock before their authoritative version read. Workspace maintenance remains inside that transaction on current files; board retains its unlocked current-file return and steps-before-batch order. I found no half-migration, duplicate-step or restamping path within those locked operations.

   However, the new `open` comments promise that Busy “writes nothing” to the database: [workspace store.rs:140](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:140), [board store.rs:557](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-work/src/store.rs:557). Configuration runs first and can persistently change `journal_mode` to WAL. An opener can complete that conversion, then lose the migration lock to another writer and return Busy. No migration schema/data changes occur, but the broader file-write claim is false. Qualify those comments to describe the migration guarantee and its configuration exception.

   Beside an ordinary writer, the workspace opener waits or fails before maintenance; successful maintenance runs atomically under the lock. I found no implicit-commit statement inside either migration.

The remaining dispositions and verification qualifications are accurately recorded, including absent shells, the annotation test never seen failing, the board’s stand-in step, and the recorded Vitest failure.

My additional execution was limited to read-only, in-memory probes: zsh/bash encoding matched bytes 1–255 and preserved the tested locale/options; both exact schema batches remained transactional and rolled back. I did not rerun repository suites or independently replay historical failing-test claims.

**NO-GO for merging this range until:**

- **Surface 2:** replace the remaining “Nothing has run yet” Ledger sentence, update expectations that require it, and check the whole rendered empty screen.
- **Surface 4:** qualify the exact-round-trip documentation for PowerShell’s retained path normalization.
- **Surface 5:** narrow the new whole-open “writes nothing” comments to the actual migration guarantee.

These corrections require no new seal, grant, framing or migration mechanism.
```
