# Round 3 (#305, #366, #365; #367 GO in round 2)

Codex exec, model_reasoning_effort=high, read-only. Verdict as returned:

### #305 — Approval delivery

Both round 2 findings are fixed at the registry. An accepted answer reaches a live receiver whether it arrives before or after registration, on both `evaluate_with` and `evaluate_subject`. Resolution and abandonment take the same lock, and the timeout path checks the receiver after abandonment. Typed requests have no `thread_id`, so their answers no longer accumulate during overlapping evaluations. I found no reverse lock order. [Registration](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2475) · [Answer delivery](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2531) · [Timeout](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2815)

**P1 — An answer already delivered to the receiver can still miss the hook process.** On the supported five-second hook path, let a person deny the request immediately after registration. The denial is now in the receiver. If the arbiter’s `held` audit insert then waits five seconds for another SQLite writer, the hook process expires before the arbiter first polls that receiver. The older runtime treats hook expiry as non-blocking, so the person’s denial can fail to stop the action. This is a pre-existing end-to-end gap that the registry test cannot observe. Take the deadline at hook ingress and keep synchronous audit and notification work off the path from an accepted answer to the socket reply. [Audit before receive](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2780) · [SQLite busy timeout](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/block-engine/src/store.rs:260) · [Runtime deadline and expiry behavior](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/claude/hooks.rs:65)

**P2 — A slow workspace-grant lookup can stall an unrelated hook’s timeout.** Evaluation A holds `grants.read()` while `place_of` canonicalizes a directory on a stalled filesystem. Approval B takes the global hold-registry lock and waits for `grants.write()` to record a standing grant. Hook C reaches its deadline and blocks in `abandon` behind B. This requires no deadlock and lasts as long as A’s filesystem call. Moving canonicalization outside the grants read guard removes that dependency. Registering a sender for a fresh ID before publishing its pending request would also simplify the registry by eliminating the evaluation counter and early-answer map. [Grant lookup](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/policy.rs:853) · [Grant insertion](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/policy.rs:789) · [Registry lock around resolution](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2531)

### #366 — Incomplete shell lines

**P1 — An escaped `>` hides a real trailing pipe.** In `echo \>|`, the backslash makes `>` an ordinary argument. The final `|` still needs a command. The new scan looks back at the raw `>` and treats the pipe as part of `>|`. The splitter correctly leaves one readable `echo` segment, so ACP selects `Policy` and an unrestricted policy can allow it. A here-document gives a second case: `cat <<EOF |`, followed by a body line, `EOF`, and a newline, still owes the right side of the pipe. The scanner clears that obligation on the body text. I checked both inputs with `bash -n`; each reports unexpected EOF and becomes syntactically complete when `cat` is supplied on the right. Track consumed redirection tokens and skip here-document bodies when determining the final operator. [Raw-character check](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:165) · [Existing here-document handling](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:1014) · [ACP decision](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:1834)

**P2 — Inspect hides the whole-line rating for the issue’s basic input.** For `echo |`, the engine returns one Low `echo` row and a Moderate whole-line assessment. The React inspector shows the whole-line tier only for two or more rows, and its reason list for the row comes from `echo`. The user therefore sees only Low. Explain can use the whole-line parse reason. Blast radius, however, has also lost the round 2 warning entirely because it only checks `segment.unparsed`. Carry the incomplete-line diagnostic alongside the segments and display it even when there is only one row. [Inspect aggregation](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:2391) · [Inspector tier condition](/Users/quintinbotes/projects/tervin-fix-approval-safety/ui/src/components/CompletionMenu.tsx:459) · [Blast radius](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/blast.rs:236)

**P2 — The new scan can take quadratic time on ordinary quoted text.** For an `echo` argument containing consecutive literal backslash-newline pairs inside single quotes, each newline calls `joined` over all the remaining pairs. The result is discarded by the quote branch. Moving lookahead into the unquoted operator branches removes the repeated work. [Lookahead before quote handling](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:125)

The specific round 2 comment and continuation inputs are fixed, and non-exact allow rules reject `echo |` at the coverage check. Restoring the original segments also fixes the Critical heredoc regression. I found no path that lowers a classifier level relative to `b9884f7f`. Keeping the diagnostic separate from executable segments is worth preserving. [Policy coverage](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/policy.rs:149) · [Assessment aggregation](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:2094)

### #365 — Writes through existing links

The dangling-symlink fix meets the issue’s goal. The write uses the resolved destination, including for relative and chained links. Indeterminate link inspections are refused, an in-project link to an absent file remains writable, and a final target spelled `new-dir/` cannot become a regular file. The round 2 `.env-work → build` directory regression is fixed. Rejecting all dangling links would be smaller but would lose the supported in-project write. [Link resolution](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2083) · [Directory regression case](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2944) · [Write integration cases](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/tests/acp_session.rs:1161)

**The literal all-links guarantee in question 1 remains false.** If `project/notes.txt` and an outside pathname already name the same inode, `fs::write` changes the contents visible through both names. The repository tracks this hard-link case separately. The GO below applies to #365’s dangling-symlink fix. [In-place write](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2260) · [Documented hard-link scope](/Users/quintinbotes/projects/tervin-fix-approval-safety/specs/fix-adapter-approvals/plan.md:239)

### #367 — Terminal working directory

The restored `.env-work → build` case gives the classifier and arbiter the same resolved directory passed to `current_dir`. Round 2’s GO stands. Its **P3** test gap remains: the fixture asserts the arbiter’s directory and a successful child exit. Asserting `/bin/pwd` output would also verify the child’s directory. [Classification and policy cwd](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2345) · [Spawn cwd](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2424) · [Test assertions](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/tests/acp_session.rs:1550)

I reviewed the branch through `7b028173` and used syntax-only Bash checks. I did not run the Rust or React suites or modify files.

#305 VERDICT: NO-GO  
#366 VERDICT: NO-GO  
#365 VERDICT: GO
[exited with code 0]

## Outcome

Round 3 is the cap. #365 is GO and #367 was GO in round 2; both stay. #305 and #366 are NO-GO at
the third round, so both are taken out of the branch: `crates/tervin-app/src/{state,commands}.rs`,
`crates/rules-engine/src/{classify,lib,policy}.rs`, `ui/src/components/CompletionMenu.tsx` and
ACP's `reads_as_a_command` are as on `v3-p4-models`. The plan and the three records stay as the
account, and the standing findings are posted on #305 and #366.
