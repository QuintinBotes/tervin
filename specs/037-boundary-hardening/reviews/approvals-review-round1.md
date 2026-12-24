# Spec 037 design review: approvals, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-approvals.txt` (codex-cli 0.169.0; 126,383 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `4e1e97d37e6b8fa64d190a3579279f3d274356a7`, after reading `CLAUDE.md` and the specified spec and plan sections. No files changed. This is source inspection; the concrete cases below were not executed.

**Part A — standing grants**

- **P2 — `ground.project_root` is not necessarily the project containing the action.** [`state.rs:1463`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:1463) always supplies the window’s current project root, independently of `cwd`. The arbiter passes that ground into the context at [`state.rs:2614`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2614).

  Concrete pair: approve `rm -rf build` with actor `claude-code`, host `local`, `cwd=/repos/X`, and ground project `/repos/X`. Then the same runtime asks from `cwd=/repos/Y` while the window still names X. Both proposed places become `/repos/X`; the second request inherits the grant.

  Empty `cwd` also reaches this path: `HookRequest` defaults missing fields, including `cwd`, at [`hooks.rs:191`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/hooks.rs:191), and the hook forwards it at [`hooks.rs:498`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/hooks.rs:498). A missing-`cwd` request can therefore match a known-project grant despite the proposed empty-place guard.

  **Required:** establish that the request belongs to the named project or an explicitly associated worktree. An unrelated or unknown directory must not inherit the window’s project identity. Capture that validated identity with the pending request.

- **P2 — the retained key still approves different commands.** [`policy.rs:856`](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:856) collapses whitespace inside quoted arguments.

  Concrete pair, with identical place, host and actor: approve `rm -rf 'build  cache'`, then request `rm -rf 'build cache'`. The keys are equal, but the commands delete different directories. The grant lookup precedes classification at [`policy.rs:591`](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:591), so the proposed additional fields do not prevent the allowance.

  **Required:** use exact action text for grant identity, or a normalization demonstrably preserving command meaning. Raw text is the straightforward choice. The proposed “same text only” test should include significant quoted whitespace.

- **P3 — actor means runtime identity, not an individual agent session.** [`policy.rs:202`](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:202) defines actors such as `claude-code`. Workspace grants will therefore cover other Claude Code Threads in the same validated place. That is consistent with the proposed actor field, but documentation must not promise isolation between individual sessions.

Callers checked:

| Caller | Relevant behavior |
|---|---|
| `rules_evaluate` → `evaluate_action`, [`commands.rs:2536`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2536), [`commands.rs:2591`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2591) | Person, workflow/notebook step and trigger contexts receive ground. `None` cwd defaults to the project; an explicitly empty string does not. |
| `TervinArbiter::decide`, [`state.rs:2614`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2614) | Receives ground; subject to the project-versus-cwd issue above. |
| Claude bridge and hook, [`claude/mod.rs:1231`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/mod.rs:1231), [`hooks.rs:498`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/hooks.rs:498) | Fixed runtime actor; hook cwd can be empty. |
| ACP, [`acp/mod.rs:1110`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/acp/mod.rs:1110) | Uses session cwd and configured runtime ID. The custom constructor accepts an unrestricted ID at `:185`; the empty-actor guard is useful. |
| Codex and Muse, [`app_server.rs:1058`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/codex/app_server.rs:1058), [`muse/mod.rs:1102`](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/muse/mod.rs:1102) | Use named actors and `HumanOnce`, which bypasses standing grants. |
| Control socket, [`ctl.rs:852`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ctl.rs:852) | Omits ground despite having a project-root supplier. However, requests requiring approval are immediately denied at `:968`; this route currently creates no standing grant. |
| AppleScript contexts, [`lib.rs:828`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/lib.rs:828), [`lib.rs:870`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/lib.rs:870) | Omit ground, but these contexts supply audit attribution rather than standing approvals. |

I found no built-in caller deliberately supplying an empty actor. I also checked the approval-path and menu-bar test constructors.

For “this workspace,” a **validated project root** fits the label. It intentionally lets `rm -rf build` approved in `/X/frontend` cover the same actor’s request in `/X/backend`. Exact-directory scope refuses that second request. Project scope consequently authorizes different relative targets within the project; that breadth should be stated plainly. It must not include unrelated Y merely because X remains open.

The person’s `user` actor should **never implicitly share** a grant with an agent. Approval by the person and identity of the requester are separate facts.

No additional grant reader needs the new fields: [`clear_task_grants`, `policy.rs:780`](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:780) removes by Thread, and `clear_all_grants` clears everything. I found no production caller of `clear_all_grants` and no Settings grant enumeration. Changing the pending entry to retain place also requires adapting `note_hold` and `pending_requests` at `:763` and `:769`; their public return shapes can remain unchanged.

**Part B — verification and the anchored head**

- **P2 — unconditional anchoring after append can erase the evidence of truncation.** The current append derives its next sequence from the surviving tail at [`store.rs:1916`](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1916).

  Concrete sequence: append through 50 and anchor `(50,H50)`; drop `runs_refuse_delete`; delete rows 41–50; append one ordinary run. It becomes row 41. The proposed unconditional write replaces the anchor with `(41,H41′)`, after which verification can report intact.

  A sequence-only maximum is insufficient: allowing replacement at equal sequence erases the checkpoint when replacement history reaches 50; allowing replacement at a greater sequence eventually erases it at 51.

  **Required:** verify that the existing anchored row and hash still belong to the current chain before advancing the anchor. Never automatically replace a checkpoint when its prefix is missing or disagrees. Verification must compare the anchored **hash**, including when the ledger is ahead.

- **P2 — append, anchor publication and verification need coordination across processes.** [`append_run`, store.rs:1913`](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1913) holds only the connection’s process-local mutex. MCP opens its own Store at [`mcp_server.rs:555`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:555).

  Three concrete interleavings matter:

  1. App commits row 51 and pauses before writing its anchor. MCP commits 52 and writes anchor 52. App resumes and writes 51: the anchor goes backwards.
  2. Both processes read tail 50 before either inserts. Both choose 51. The unique constraint at [`store.rs:504`](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:504) rejects one append, losing that recording attempt; the mutex does not serialize the two Stores.
  3. Verification reads rows through 50; another process appends and anchors 51; verification then reads anchor 51. It falsely reports truncation against its older row snapshot.

  **Required:** define one cross-process protocol. For example, a stable advisory lock covering checkpoint validation, an immediate SQLite append transaction, commit and anchor publication, with verification participating in compatible locking. A compare followed by an unlocked rename is insufficient. Reading the tail inside a transaction fixes sequence allocation, but does not alone serialize post-commit anchor writes.

- **P2 — `write_private` follows the destination link.** [`paths.rs:212`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-core/src/paths.rs:212) explicitly canonicalizes the destination, preserving links into dotfiles.

  Concrete input: the anchor pathname is a symlink to an existing `agents.toml`. Appending writes checkpoint contents over that configuration file. The temporary-name protection does not prevent this.

  **Required:** use an anchor-specific replacement/read operation that refuses destination symlinks. Do not change `write_private`’s established dotfile behavior incidentally. The proposed symlink test must cover the destination, not just its temporary name.

- **P3 — the reader inventory and result shape need completing.** The omitted production readers are [`sealState`, seal.ts:26](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/seal.ts:26) and [`verificationLine`, useRuns.ts:28](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/runs/useRuns.ts:28). Settings and Ledger share `sealState`.

  Neither currently treats an unknown variant as intact: they fall through to broken/unsealable wording with nonexistent fields. Rust’s MCP match is exhaustive and will require updating. MCP currently converts verification into text at [`mcp_server.rs:264`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:264); it does not directly transmit the tagged enum.

  `Intact` needs explicit anchor status as well as its checked head, so readers can distinguish absent, matched and lagging anchors. Malformed or unreadable anchors must not silently become “no anchor.”

The correct order is **commit the row, then publish its anchor**:

| Crash point | Durable interpretation |
|---|---|
| Before commit | Previous ledger and anchor remain. |
| After commit, before anchor publication | Ledger may be ahead; report both heads. |
| After publication, before returning | Append and checkpoint may already be complete. |
| Anchor write fails after commit | Row still exists; do not describe the append as wholly absent or blindly retry it. |

Ahead-of-anchor is indeed ambiguous. With anchor 40, rows through 50 may lose rows 45–50 and acquire replacement rows 45–51. If the anchored prefix through 40 remains unchanged, this is indistinguishable from ordinary uncheckpointed extension. The anchor protects only the prefix it actually records. An anchored-row hash disagreement is different and must fail verification.

The file is worthwhile for detecting database-only truncation or rollback while the checkpoint survives. Suggested SECURITY.md wording:

> Verification compares the ledger with a separately stored local checkpoint. It can detect missing or replaced checkpointed history while that checkpoint remains unchanged; processes running as this user can replace or delete both files.

It must not claim complete history, guaranteed rollback detection, an independent trust boundary, signatures or protection against the owner’s other processes.

**Part C — hunk identity**

- **P2 — the selected hunk does not bind all changes carried by its patch.** [`patch_for_hunks`, model.rs:201`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/model.rs:201) copies the entire freshly read `raw_header`, including mode changes parsed at [`diff.rs:58`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/diff.rs:58).

  Concrete input: committed `f.txt` is mode 0644 with `old\n`; the displayed working change is `new\n`. After drawing, another process makes the file executable. Its hunk header and lines remain identical. The proposed selector accepts it, but the newly generated patch also contains `old mode 100644` / `new mode 100755`. Stage stages the unseen executable bit; reverse apply reverts it.

  **Required:** hunk operations must exclude unrelated metadata changes, or bind and display that metadata as part of the approved selection.

- **P2 — revalidation still leaves Git free to apply at another occurrence.** [`commands.rs:2260`](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2260) reads the diff separately from applying it; [`apply_patch`, lib.rs:817`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/lib.rs:817) invokes ordinary `git apply`, which can relocate hunks.

  Concrete file: two copies of `a\nb\nc\nold\nd\ne\nf\n`, separated by twenty distinct lines. Both `old` lines have become `new`. The person selects the first hunk. After the command re-reads and matches it, but before reverse apply, another writer restores the first occurrence to `old`. Git can locate the identical remaining `new` block at the second occurrence and revert that unselected occurrence.

  **Required:** specify an application mechanism that checks the target preimage at the approved position and refuses relocation to another occurrence. Coordinate Tervin’s own writers across validation/application, and state the remaining external-write race honestly. Header matching before ordinary offset-tolerant apply does not establish the full claim.

- **P2 — the current parsed representation loses CRLF bytes before hashing.** [`parse_unified_diff`, diff.rs:17`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/diff.rs:17) uses `str::lines()`, which strips the terminal CR from CRLF. Patch reconstruction inserts LF at [`model.rs:221`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/model.rs:221).

  Concrete input: index contains `old\n`, working file contains `new\r\n`, with no line-ending conversion configured. The parsed addition is `"new"`; Stage reconstructs `+new\n` and writes LF into the index. Computing its digest in Rust does not repair that loss.

  **Required:** preserve patch bytes, including CR, or refuse operations whose representation is lossy. Add a real-repository test asserting the resulting index/worktree bytes.

- **P3 — distinguish the canonical selector header from its display string.** Rust produces ASCII `-` at [`model.rs:161`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/model.rs:161); Review displays Unicode `−` at [`useChanges.ts:403`](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/review/useChanges.ts:403). Echo a canonical Rust header, or construct its exact equivalent independently of typography. Also map a completely vanished `FileDiff` to `diff_changed`, so the promised refresh occurs.

For ordinary Git-produced hunks within one file, complete range headers distinguish separate occurrences. Still, the parser accepts repeated headers, and uniqueness should be checked rather than assumed. Refusing zero or multiple matches is correct. Resolve the whole selection before applying anything.

A moved header should **refuse** under this design. Example: a change at line 20 has header `@@ -17,7 +17,7 @@`; inserting two lines near the start changes it to `@@ -17,7 +19,7 @@`, while its body remains unchanged. Those are different selectors.

Rust computation and webview echoing are sound for the representation supplied to both display and patch construction. Include each line’s kind and content with unambiguous framing. `NoNewline` is already retained as a distinct kind at [`diff.rs:120`](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/diff.rs:120); hash it, including its position. Browser hashing would add another normalization boundary.

There is one production positional IPC caller, [`useChanges.ts:308`](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/review/useChanges.ts:308), shared by project and worktree Review. Board verdict handling calls `gateAnswer`/`taskVerdict`, not hunk apply, at [`useVerdict.ts:98`](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/review/useVerdict.ts:98). Update `api.Hunk`, parser construction, Review fixtures, positional assertions in `usechanges.test.ts`, `review.worktree.dom.test.tsx` and `review.dom.test.tsx`, and the Rust `patch_for_hunks` tests.

The verdicts for starting code are:

- **Part A: NO-GO.** Validate place against the action’s actual directory/worktree association, fail closed for unknown placement, and replace whitespace-collapsed grant identity with exact action identity.
- **Part B: NO-GO.** Define cross-process append/checkpoint/verification coordination; validate and preserve the existing anchored prefix before advancement; refuse destination symlinks; explicitly represent anchor status and disagreement; include `sealState` and Runs in the reader updates.
- **Part C: NO-GO.** Bind or exclude file metadata, prevent application to another occurrence after validation, preserve CRLF patch bytes or refuse lossy operations, and specify the canonical selector header and vanished-diff refusal.
```
