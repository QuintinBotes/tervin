# Part 2 (#201), review round 3

Codex exec, codex-cli 0.172.0, model_reasoning_effort=high, read-only. Verdict as returned:

**NO-GO. No P1 found.** On the production `can_use_tool` path, only a person’s **Allow once** produces `allow`. `HumanOnce` skips grants, allow rules, and classifier passes. The reply returns the original input and omits `updatedPermissions`. [Rules engine](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/rules-engine/src/policy.rs:622) · [Wire reply](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/claude/mod.rs:1479)

Both P2 findings apply to `manual`, an arbiter wired, no matching deny, and `can_use_tool(Bash, {"command":"touch x"})`.

- **P2 — A question can outlive shutdown.** If a profile wrapper leaves a helper holding stdout open, `shutdown_and_wait` can return after reaping the child while the reader still owns the answering task. Clicking **Allow once** then publishes “Bash approved” even though stdin is closed. The new test proves cancellation on stdout EOF. Its fake makes child exit and EOF coincide. [Reaper](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/claude/mod.rs:852) · [Reader lifetime](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/claude/mod.rs:1306)
- **P2 — A person’s answer can still be lost.** If **Allow once** arrives between the early-answer check and waiter registration, the sheet resolves the row and Claude waits indefinitely. This is the pre-existing race reported in round 2. Interrupt acknowledgements can now pass a held prompt, although runtime cancellation still leaves its row answerable. [Hold registration](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/tervin-app/src/state.rs:2484) · [Cancellation](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/claude/mod.rs:1383)
- **P3 — The docs overstate who can deny.** With external control enabled, a tool can deny a held request through Tervin’s control socket. The paragraph correctly describes the separate race with a user’s `PermissionRequest` hook. [Docs](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/docs/AGENTS.md:792) · [Socket contract](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/tervin-app/src/ctl.rs:53)

I found no further regression in no-arbiter launches, profile prompt tools, container arguments, resume, mode selection, `PreToolUse`, or capability promotion. The dispatch test verifies `HumanOnce` but discards the wire reply. R1 exercised `manual` and one `auto` command. I reviewed the tests without rerunning them.
## Outcome

NO-GO at the third round, so under this branch's cap the change is taken out: `crates/agent-runtime/src/claude/mod.rs` and the AGENTS.md bridge paragraph are as on `v3-p4-models`. The plan, R1's live run and the three records stay as the account, and the standing findings are posted on #201.
