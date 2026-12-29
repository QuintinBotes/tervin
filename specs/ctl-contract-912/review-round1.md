# Review, round 1 (the one review)

Codex, `gpt-6.3-astra`, read only, of `a9bb9583..c46c9cb2`. Verdict: accept after the listed fixes.

| Finding | Action |
| --- | --- |
| P2 a lost submit reply reads as a refusal | Fixed: `"submitted": null` on stdout and a warning. `a_submit_nobody_answered_is_not_said_as_refused` |
| P2 a field lost from one variant is missed | Fixed: the record holds each set of fields that occur together |
| P2 missing answer shapes | Fixed: samples for `sent: null`, held, no Block, not answered, and three modern MCP results. A failed wait prints the server's line unchanged, which its own test holds. The guide says "samples" |
| P2 the guide overstates what a Block proves | Fixed in both documents. The behaviour predates this change |
| P3 `--timeout` in the place of a pane id | Fixed, with a case in the run-command rules test |
| P3 `open-tab` gives no pane id | Fixed in the guide |
| Existing gaps | Not changed here; reported to the coordinator |

The verdict as received:

### Findings

**P2 — A lost submit reply can lead to duplicate execution.**  
`crates/tervin-app/src/ctl.rs:3061–3064`, `docs/AGENT-GUIDE.md:50–53`, `docs/AGENTS.md:1946–1948`

Submit an allowed command, let the server write it to the pane, then disconnect before the first reply arrives. The client exits 1 with empty stdout, exactly the combination the guide associates with refusal and non-execution. The command may already have run. The existing test at `external_control.rs:6181` covers loss of the *second* connection only.

Distinguish an unanswered submission from a confirmed refusal in the diagnostic and documentation. Explicitly warn against retrying an unanswered submission.

**P2 — The contract comparison misses field loss within a variant.**  
`crates/tervin-app/tests/support/contract.rs:115–158`, `tests/fixtures/contract-1.json:374`

The comparison unions types across all array elements. Remove `path` from `Link::DiffHunk` in `src/disclosure.rs:527–528`, leaving `Link::File` unchanged. The recorded type remains `absent|string`, because file links still supply a string and other links already lack the field. Both variants are sampled, yet the regression passes.

Compare discriminated variants separately, including links grouped by `target`.

**P2 — The fixture omits documented answer shapes.**  
`crates/tervin-app/tests/external_control.rs:6492–6496,6512–6530`, `tests/mcp_wire.rs:591–669`

Concrete examples:

- Approve a held command and query `request-status` while delivery is underway. `sent` is `null` (`src/ctl/ask.rs:139–144`), whereas the fixture records only `boolean`. Retyping that null branch would escape detection.
- Remove `expires_at` specifically from the client's held `run-command` answer. The contract test collects only ended and running answers. The separate held-command test does not assert that field.
- Remove `tervin/contract` from modern `tools/call` results while retaining it on discovery. The contract test checks modern discovery and legacy tool calls, so it passes.

The advertised coverage at `docs/AGENT-GUIDE.md:179–180` is stronger than the test provides. Add samples for the missing variants, including modern MCP forms and the no-Block and failed-wait client answers.

**P2 — The new guide overstates what a Block proves.**  
`docs/AGENT-GUIDE.md:44–46`, `docs/AGENTS.md:1949–1952`

Start `sleep 60`, then close its pane during the wait. `block_watch.rs:148–159` changes the Block to `Unknown` without observing completion. `ctl.rs:2131–2139` returns `finished:true` with a null exit code. The guide says the command ended.

Similarly, losing the pane supervisor leaves the Block running in memory (`commands.rs:926–951`). A subsequent timeout cannot establish that the process is still running.

Describe these as observations about the Block and the absence of a reported outcome. The underlying behavior predates this change.

**P3 — Timeout extraction accepts a malformed pane argument.**  
`crates/tervin-app/src/ctl.rs:3041–3050`

`run-command --pane --timeout 1 P true` becomes `--pane P true` and proceeds to submission. The corresponding `send-text --submit` invocation rejects the extra words. I confirmed this parser difference against the built binary with an unreachable socket. Parse options together so removing a timeout cannot repair a missing pane operand.

**P3 — `open-tab` does not return a pane ID.**  
`docs/AGENT-GUIDE.md:39–40`, `crates/tervin-app/src/ctl.rs:2645–2648`

It returns `{"ok":true,"handed_to":"window"}`. Direct callers to obtain the new ID through `list-panes` after the window opens it. That listing also cannot establish prompt readiness.

### Existing gaps

- **P2 — Busy-pane attribution.** `block_watch.rs:181–193`, `crates/shell-integration/assets/tervin.ps1:113–123`. Start a command manually in PowerShell, then submit the identical line just before the first command finishes. PowerShell announces the first command only at completion. Its newly timestamped Block can satisfy the second command's expectation, returning the first execution's outcome.
- **P2 — Shell status can stand in for command status.** `crates/block-engine/src/builder.rs:617–625`, `crates/tervin-app/tests/blocks_end_to_end.rs:574–579`. Kill the shell while `sleep 30` is running. The builder assigns the shell's exit status to the open Block despite never observing the command's own outcome.
- **P3 — Stale documentation.** `docs/ARCHITECTURE.md:4242–4243` still says approval requests are refused immediately. `docs/AGENTS.md:1907–1909` says an audit failure cannot stop an action, although `ctl.rs:2436–2439` refuses an unrecorded submission.

### Checks that passed

I found no alternative submission handler, rules decision, audit path or actor attribution for an accepted command. Both requests preserve the sidecar nonce. Held and denied replies do not enter the wait path. A Block finishing between requests is handled correctly, and a failed second request preserves the submission receipt.

No `run-command` answer carries command output. The exit-code table matches `EXITS`, and the environment change is confined to test shells.

Reviewed all three commits and ran read-only parser checks. `git diff --check` passed. I did not run the workspace suites or submit anything to a live pane.

**Verdict: accept after the listed fixes.**
