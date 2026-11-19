# IPC command surface: review round 2

- When: 2026-11-19
- Commit: `bc8ccc99` (the plan section "Surface 1 after round 1")
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-013-review-brief-ipc-round2.txt`
- Brief: `docs/superpowers/plans/2026-11-19-013-review-brief-ipc-round2.txt`

Verdict, verbatim (everything after the last `tokens used` line):

## Round 1 findings

| Finding | Round 2 status |
|---|---|
| 1. Confinement | **CLOSED** for nested-root arguments, `:(top)` pathspec expansion, and option-like refs passed as verified object IDs. **OPEN (P2)** for repository redirection. With `GIT_INDEX_FILE=/other/index` inherited by Tervin, resolving `f.txt` can update that index while the common-directory check passes. [Git environment](https://git-scm.com/docs/git#_environment_variables) |
| 2. B resolution and fidelity | **CLOSED** for inserting an identical block before submission, longer markers, `apply.whitespace=fix`, and the porcelain parser fix specified in the amendment. **OPEN (P2)** for conversion and the index race. An LF conflict file with `f.txt text eol=crlf` can be rewritten with CRLF. If a pane stages its own resolution after the patch, `update-index --cacheinfo` replaces it. [Git apply implementation](https://github.com/git/git/blob/v2.54.0/apply.c) |
| 3. B abort and continue | **OPEN (P2)** for abort identity. Open confirmation, abort from a pane, restart the merge against the same incoming commit, and hand-edit the new conflict. `MERGE_HEAD` still matches, so the old confirmation discards the new work. The Continue press finding remains **CLOSED**. |
| 4. D rebase | Grammar and quoting remain **CLOSED**. **OPEN (P2)** for branch identity. Switch from `task` to `scratch` at the same tip after the reread. The editor check passes and Git rewrites `scratch`. **OPEN (P3)** for cleanup. Killing Tervin after todo creation leaves the file. [Git sequencer](https://github.com/git/git/blob/v2.54.0/sequencer.c) |
| 5. E stash identity | **CLOSED** for applying by a moving index and for pop/drop, which were removed. **OPEN (P2)** for preview identity. `show(0, A)` validates A, a pane creates B, and show renders B. The pane removes B before Apply, so the press applies A even if Apply rechecks the slot. |
| 6. A, C, G evidence | **CLOSED** for A’s separate-repository overlap, C’s key-prefix ambiguity and implied Run provenance, and G’s Verdict labels. **OPEN (P2)** for A’s prompt claim during an active Codex turn and C’s authorship badge. A hand-made commit with the squash trailer still gets “committed through Tervin.” |

## Changed design

1. **Confinement and offline operation — DOES NOT HOLD (P2).** The alternate index above survives root and common-directory validation. B’s file reader also follows an unmerged `f.txt` symlink to `/other/notes.txt`. Literal pathspecs and `--` address argument interpretation. The offline rule also needs to cover writes. Rebasing onto a commit with an uncached blob in a partial clone can fetch it. The read-side fix depends on Git supporting `GIT_NO_LAZY_FETCH`. [Git partial clones](https://git-scm.com/docs/partial-clone) · [Conflict reader](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/lib.rs:898)

2. **B resolution — DOES NOT HOLD (P2).** The LF/CRLF and index-race inputs above defeat byte fidelity and staging consent. `hash-object --path` applies clean conversion too. A file with a recognized seven-character block alongside `<<< HEAD\none\n===\ntwo\n>>> topic\n` can be staged with the shorter conflict intact. Git supports `conflict-marker-size=3`. **HOLDS** for the displayed block on an unchanged snapshot, a missing final newline with the existing patch sentinel, and worktree-only apply with stages 1–3. [Git hash-object](https://git-scm.com/docs/git-hash-object) · [Git attributes](https://git-scm.com/docs/gitattributes) · [Patch generator](/Users/quintinbotes/Projects/tervin-w5-013/crates/git-service/src/conflict.rs:218)

3. **B abort consent — DOES NOT HOLD (P2).** The restarted merge above reuses the token. The warning should cover tracked edits made during a rebase, including edits unrelated to the conflict. **Continue press — HOLDS.** The press authorizes committing with the prepared message. `GIT_EDITOR=true` skips the editor. [Git rebase](https://git-scm.com/docs/git-rebase)

4. **D todo grammar and quoting — HOLDS.** Enum verbs and full-ID equality constrain the lines. POSIX quoting handles `/Users/O'Neil/Tervin Data`. **Execution binding — DOES NOT HOLD (P2).** The checked object range can stay identical while the `task` → `scratch` switch changes the branch rewritten. **Cleanup — DOES NOT HOLD (P3).** The kill-after-creation case leaves the todo.

5. **E stash consent — DOES NOT HOLD (P2).** The preview race above survives immutable Apply. Use the verified OID for Show too. [Git stash](https://git-scm.com/docs/git-stash)

6. **A and C evidence — DOES NOT HOLD (P2).** An active Codex turn is `live`, yet a second prompt is refused. Use “session can continue.” A manual `T-10: Fix` commit with `Co-Authored-By: codex <codex@tervin.invalid>` still gets the palette’s provenance badge. **HOLDS** for “per the commit message,” the separately labeled current Role and latest Task Run, and G’s reported test summary and last-recorded runtime. [Liveness](/Users/quintinbotes/Projects/tervin-w5-013/crates/tervin-app/src/work.rs:1249) · [Commit badge](/Users/quintinbotes/Projects/tervin-w5-013/ui/src/components/CommandPalette.tsx:2059)

7. **F offline — HOLDS, carried forward.** Spec and Run reads are local, and `remote get-url` reads configuration. No outbound row is required. [Git remote](https://git-scm.com/docs/git-remote)

**A NO-GO · B NO-GO · C NO-GO · D NO-GO · E NO-GO · G GO**  
**Overall NO-GO.** Static review. No files changed and no mutation tests run.
