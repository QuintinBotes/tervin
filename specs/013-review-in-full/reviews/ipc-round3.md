# IPC command surface: review round 3 (the last)

- When: 2026-11-19
- Commit: `468cbd7f` (the plan section "Surface 1 after round 2"), read with the git-service half of the round 2 design uncommitted in the working tree (the reviewer notes where the checkout diverged from the plan; part of that read caught a deliberate, temporary test-first edit)
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-013-review-brief-ipc-round3.txt`
- Brief: `docs/superpowers/plans/2026-11-19-013-review-brief-ipc-round3.txt`

Verdict, verbatim (everything after the last `tokens used` line):

## Round 2 findings

I reviewed the three plan sections together. The Git service changed during the review, so I’ve marked where the checkout diverges from the plan. No files changed by me and no mutation tests ran.

1. **Confinement and offline. CLOSED** in the plan for the inherited `GIT_INDEX_FILE` case and partial clones with `extensions.partialClone` set. **OPEN (P2)** in the checkout. `git_command` discards the variable names, so `GIT_INDEX_FILE=/tmp/other.index` still reaches Git. B also hashes an unmerged `f.txt` symlink before rejecting it. With `f.txt` pointing to `/tmp/sample.txt`, Git reads the target first. The promisor-only case remains open below. [Git launcher](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:1631) · [Conflict listing](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:973)
2. **B fidelity. CLOSED** for the reported `eol=crlf` and configured `conflict-marker-size=3` cases. **OPEN (P2)** for index conversion and the staging race. The inputs are `f.txt text eol=lf` with edited bytes `keep\r\n`, and a pane staging its own resolution after the final stage read but before `index.lock`.
3. **B abort identity. OPEN (P2).** Restart the same merge with identical conflict bytes, then stage an unrelated edit to `notes.txt`. The planned token matches and Abort discards the edit. The checkout also computes conflict snapshots and omits them from the token. **Continue press remains CLOSED.** [Operation token](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:1070)
4. **D branch identity. CLOSED** in the plan. **OPEN (P2)** in the checkout. Switch from `task` to `scratch` at the same tip after the reread. The editor checks only `orig-head`. **Cleanup remains OPEN (P3)** if Tervin is killed after creating the todo. [Sequence editor](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:1675)
5. **E preview identity. CLOSED** for a shifting stash reflog. Show and Apply now use the listed object ID.
6. **A and C evidence. CLOSED** for the active Codex prompt claim and the palette badge triggered by the squash trailer alone.

## Changed design

1. **Confinement and offline — DOES NOT HOLD (P2).** In C, `path="docs/example.txt"` passes when HEAD tracks it and worktree `docs` is a symlink to `/tmp/fixtures`. Worktree blame opens the regular file through that parent. `--` and literal pathspecs address argument parsing. Separately, a repo with `remote.origin.promisor=true`, no `extensions.partialClone`, and an uncached blob on D’s target passes the guard and can fetch during rebase. [Git blame source](https://github.com/git/git/blob/v2.54.0/blame.c) · [Git partial clones](https://git-scm.com/docs/partial-clone)

2. **B resolution — DOES NOT HOLD (P2).** Insert a second block above block 0 after snapshot validation and before the file read. The patch is built from the newer bytes, so it resolves the inserted block. With `f.txt text eol=lf`, `hash-object --path` normalizes `keep\r\n` in the index. A file containing a seven-character block and a leftover `<<< HEAD\none\n===\ntwo\n>>> topic` block from before an attribute change can be marked resolved. The whole-file patch supports missing final newlines, raw CRLF when conversion is disabled, and worktree-only apply with stages 1–3. [Resolution](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:1159) · [Git hash-object](https://git-scm.com/docs/git-hash-object)

3. **B abort — DOES NOT HOLD (P2).** The restarted merge with staged `notes.txt` above defeats confirmation. The new rebase warning covers unrelated tracked edits. **Continue — HOLDS.** The press authorizes Git to commit with its prepared message. [Git merge](https://git-scm.com/docs/git-merge) · [Git reset](https://git-scm.com/docs/git-reset)

4. **D grammar and quoting — HOLDS.** Enum verbs and exact full-ID equality constrain the todo. POSIX quoting handles `/Users/O'Neil/Tervin Data`. **Range binding — DOES NOT HOLD (P2).** After reread, a replacement ref for the selected tip can change its parent and patch while `orig-head` and `head-name` still match. The checkout also replans from the submitted target SHA, so it needs the IPC to supply the independently resolved project target. **Cleanup — DOES NOT HOLD (P3).** Killing Tervin just after todo creation leaves the file. [Git replacement refs](https://git-scm.com/docs/git-replace) · [Rebase validation](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:1523)

5. **E stash identity — DOES NOT HOLD (P2).** Preview stash A, then introduce a replacement ref mapping A to stash B. A remains listed by ID, but Apply reads B’s contents. Pop and Drop are absent. [Git replacement refs](https://git-scm.com/docs/git-replace) · [Git stash source](https://github.com/git/git/blob/v2.54.0/builtin/stash.c)

6. **A, C, G evidence — DOES NOT HOLD (P2).** A’s lossy decoding merges distinct Git path bytes `a\xff` and `a\xfe` into one overlap row. C’s graph parser treats commit-body text `\x1eexample\t\tT-10: Note` as another commit row. “Per the commit message” is honest for trailer text, and the separate Role, Run and G labels hold. [Git stdout decoding](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:234) · [Graph parser](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:1340)

7. **F offline — HOLDS.** Spec and Run reads are local. `remote get-url` reads configuration. The outbound table needs no new row. [Git remote](https://git-scm.com/docs/git-remote)

**A NO-GO · B NO-GO · C NO-GO · D NO-GO · E NO-GO**

**Overall NO-GO. F and G retain their prior GO.**
