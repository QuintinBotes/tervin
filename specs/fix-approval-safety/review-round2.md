# Round 2 (all four issues)

Codex exec, model_reasoning_effort=high, read-only. Verdict as returned:

### #305 — Approval delivery

**P1 — An answer accepted before a hook’s deadline can still be lost.** Give a held hook 20 ms left and approve it while another thread holds the audit database connection for 50 ms. `rules.resolve` removes the request from pending. `resolve_request` then waits in `append_audit` before calling `release`. Meanwhile, the hook times out, drops its receiver, and returns `Unanswered`. The UI can report approval while the agent is told the request is still pending. This race predates the branch and still violates the requested delivery guarantee. Resolution and expiry need to claim the same per-request state, with the winning answer available to the receiver before audit I/O. [Answer path](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/commands.rs:3083) · [Audit connection lock](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/block-engine/src/store.rs:1945) · [Hook timeout](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2783)

**P2 — Unrelated answers can accumulate without a bound.** If evaluations A and B overlap, then C starts before B finishes, and so on, `evaluating` can stay positive indefinitely. Every answer to a user-typed request during that interval adds an entry that no agent will collect. Registering the sender for the freshly minted ID immediately before the engine publishes the pending request would eliminate both the counter and the early-answer map. [Registry cleanup and release](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2504) · [Pending insertion](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/policy.rs:745)

The original registration race is closed for a live `wait: None` agent on both evaluation routes. The registry lock is released during evaluation, and I found no lock-order cycle. Round 1’s specific delay behind another evaluation and its sleep-dependent test are both resolved. [Arbiter evaluation](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:2667) · [Deterministic tests](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/tervin-app/src/state.rs:3339)

### #366 — Incomplete shell lines

**P1 — Punctuation inside a comment can still erase the missing command.** For `echo | # waiting;`, the shell still owes the right side of the pipe. The splitter processes the comment’s `;` as a separator and clears `owed` before `no_words` runs. The public segments contain only a readable `echo`, so ACP selects `Policy`. The reverse error also occurs: `echo ok # |` is complete, but the comment’s pipe adds an unread row and sends it to a person. A backslash-newline *inside* an operator is another missed case: `echo &` followed immediately by backslash-newline and `&` ends in a logical `&&`, while the splitter sees two background separators. The completion check needs to recognize comments and line continuations before interpreting operators. [Separator handling](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:495) · [ACP decision](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:1834)

**P1 — The marker can still lower a Critical rating.** Consider this four-line classifier input:

```text
git commit --dry-run -F - | <<'END'
'
END
sudo -V
```

At `b9884f7f`, the heredoc recognizer examines the prefix before `<<`, finds `git commit` as its last segment, and removes the heredoc body. That leaves `sudo -V` visible as a separate Critical command. At HEAD, the prefix’s last segment is the synthetic `|`. Recognition fails, and the splitter treats the quote in the heredoc body as opening a quoted span through `sudo -V`. The Critical finding disappears. The legacy floor also receives the unrewritten text. Round 1’s specific pipeline and expansion-budget regression is fixed, but `ends_in_git_commit` is another reader for which adding a segment changes behavior. Keeping incompleteness as a separate diagnostic would preserve the executable segments these readers consume. [Last-segment check](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:190) · [Heredoc rewrite](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:277) · [Rating floor](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:2059)

**P2 — Policy’s whole-line check still reports `echo |` as fully read.** `expand_one` passes the marker through without recording an opaque finding, and pipeline classification skips it. Those are the only two conditions `Expanded::fully_read()` checks. A non-exact allow rule matching all segments therefore passes the coverage check on this incomplete line. ACP catches the plain `echo |` case through its own check. Policy’s coverage predicate should also consume the incompleteness diagnostic. [Whole-line predicate](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/classify.rs:793) · [Policy coverage](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/policy.rs:155)

**P3 — Blast radius gives the wrong reason for `echo |`.** It correctly adds `Unparsed`, but both the Rust and React descriptions say the quotes do not balance. The inspector’s formerly blank row now displays `|`, and explain can surface the parse reason. [Rust wording](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/rules-engine/src/blast.rs:135) · [React wording](/Users/quintinbotes/projects/tervin-fix-approval-safety/ui/src/lib/api.ts:494) · [Inspector label](/Users/quintinbotes/projects/tervin-fix-approval-safety/ui/src/components/CompletionMenu.tsx:538)

### #365 — Writes through existing links

The dangling-symlink fix resolves all three round 1 findings. An indeterminate link lookup is refused, both credential-shaped names are checked, and a final dangling target spelled `new-dir/` cannot become a regular file. Following the link also preserves the previously working write through an in-project link to an absent file with an existing parent. [Path checks](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2035) · [Link handling](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2080)

**P2 — The new credential check also rejects previously working terminal directories.** Let `project/.env-work` be a symlink to the existing directory `project/build`. A `terminal/create` requesting `.env-work` previously resolved to `build` and could run there. HEAD refuses it as a credential file before classification. Apply the requested-basename check to file operations while preserving directory resolution for `terminal/create`. [Credential prefixes](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2010) · [Shared check](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2042) · [Terminal caller](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2327)

The broader guarantee in question 1 still has the hard-link limit identified in round 1. If `project/notes.txt` and an outside pathname already name the same inode, an approved write changes the contents visible through both names. This needs no approval-time swap. The repository records it as a separate, pre-existing issue. [In-place write](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2257) · [Documented hard-link limit](/Users/quintinbotes/projects/tervin-fix-approval-safety/specs/fix-adapter-approvals/plan.md:239)

### #367 — Terminal working directory

Round 1’s mismatch is resolved. For both an explicit cwd and the project-root default, classification and `Conn::decide` receive the UTF-8 representation of the same resolved `PathBuf` passed to `current_dir`. Conversion failure returns before the gate or spawn. The other two decision callers retain their session cwd. The only simplification I see is borrowing `cwd.to_str()` directly to avoid allocating a `String`. [Resolution and classification](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2327) · [Arbiter cwd](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2361) · [Spawn cwd](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/src/acp/mod.rs:2419)

**P3 — The regression test observes only the arbiter’s directory.** Its child runs `/bin/echo`, which succeeds in either directory. Using `/bin/pwd` and asserting its output alongside the recorded arbiter cwd would catch a future spawn-side regression. [Fixture command](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/tests/acp_session.rs:184) · [Test assertions](/Users/quintinbotes/projects/tervin-fix-approval-safety/crates/agent-runtime/tests/acp_session.rs:1550)

I reviewed all ten commits through `42ca2279` and used Bash syntax-only checks for the comment and continuation cases. The Rust and UI findings are from source review. I did not run those suites or modify files.

#305 VERDICT: NO-GO  
#366 VERDICT: NO-GO  
#365 VERDICT: NO-GO  
#367 VERDICT: GO
[exited with code 0]
