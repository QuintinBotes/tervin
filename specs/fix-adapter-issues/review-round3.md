# Review round 3 (the last)

Codex (codex-cli 0.169.0), `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, of
`specs/fix-adapter-issues/plan.md` revision 3, before any code, from the brief
`docs/superpowers/plans/2026-11-19-adapter-issues-brief.txt` as reworded for round 3, which asked
for a verdict per issue. The verdict below is the `-o` file, verbatim.

---

Issue #200 — NOT CONFIRMED — NO-GO

P1 — The new working directory can remove a required approval. In a session rooted at /work/project, with default rules and no standing grant, consider this terminal/create request:

{"command":"/bin/rm","args":["/work/project/sub/disposable.txt","/work/project"],"cwd":"/work/project/sub","env":[]}

Today both classifiers rate the line Critical because one operand equals the directory they receive, /work/project. Revision 3 gives both classifiers /work/project/sub. The root check misses, the line rates Low, and the arbiter starts rm without asking. It removes the writable disposable file even though the directory operand fails. The legacy classifier uses the same directory comparison, so its risk floor does not preserve the hold.

The env refusal is confirmed. For requests that proceed, command and args supply both the displayed line and the spawned program and arguments. The same resolved cwd goes to Rules and the spawn, and outputByteLimit affects capture only. The process inherits Tervin’s environment. Ordinary subdirectories still share the same workspace grant, and task grants stay keyed to the thread. The exact-text policy boundary is fair. An Exact rule matches the same effective text in either directory for an agent or a typed line. The regression above happens without an Exact rule.

P3 — The approval carries the new cwd, but the audit claim is inaccurate. For example, /bin/pwd requested in /work/project/sub gets the correct directory in a held approval. TervinArbiter’s append_audit calls still have no cwd argument, and ACP timeline events still use the session directory. These recording gaps predate the change.

Issue #214 — NOT CONFIRMED — NO-GO

P1 — A link above the stored root can redirect every identity check, and replacement can now write an outside file that today’s save cannot. Approve /work/team/project/src/note.md. While approval waits, move /work/team to /work/team.old and put a link to /work/other at /work/team. Let /work/other/project/src be owner-writable and contain an ordinary 0444 note.md. O_NOFOLLOW on the full root path checks the final component, project. Each walk reaches the same outside directory, so revision 3 replaces the outside note.md and reports success. Today’s in-place write follows the same link but fails on the 0444 file. Following the ancestor link predates the plan. Successfully replacing that outside file is new.

P2 — A failure during directory creation can skip cleanup. Approve /work/project/src/new/inner/note.md with new absent. After step 2, move the held src to /work/parked-src and put an empty directory at the original src. Step 3 creates parked-src/new. If new loses write permission before mkdirat for inner, step 3 fails before either cleanup branch runs, leaving the directory outside. Today’s path-based save would create the missing directories under the replacement src.

P2 — Cleanup can remove a different directory. After step 3 creates and opens src/new, rename it to src/new-kept and move a separate empty directory into src/new. Step 4 detects the identity mismatch. Its unlinkat removes the replacement at src/new and leaves the directory Tervin created at src/new-kept.

P2 — The file-loss message can overstate what happened. If step 5 samples an existing note.md, another process renames it to kept.md and moves the held parent aside before renameat, the save installs note.md at a now-vacant name. Step 6 detects the move and can unlink the new note.md, but the earlier sample cannot support a report that the previous file was replaced and lost. It survives as kept.md.

P2 — A writable, searchable directory can still be refused. With a user-owned 0300 src and a user-owned writable src/note.md, today’s save can open the file by name. The proposed open_below walk uses O_RDONLY for the directory and fails for lack of directory read permission. This is beyond the listed case of a directory that cannot accept a new file.

P3 — A real replacement directory already in place when approval returns passes both walks. For example, moving src to src.old and putting another real directory at src sends the save to the replacement. Today also follows that pathname. The plan’s promise about directory-for-directory swaps is broader than its checks.

For the round 2 cases, a move within the project before step 4 is detected there, and a persistent move after step 4 is detected at step 6. The latter attempts the unlink and reports a failure such as lost directory write permission. The moved-ancestor case with successful directory creation reaches step 4 and attempts cleanup. A move away and back between samples remains within the documented limit. At the destination, rename replaces a symlink or hard-link entry without writing through it. The 0555-parent refusal and the dangling-link replacement are stated in the plan. As specified, both existing open_below callers keep their behavior and errors. CheckedDir::open creates nothing, and write_private_within retains its 0700 creation and fchmod.

Issue #201 — CONFIRMED — GO

Both reasons for deferral hold. R14 recorded the Claude Code 2.1.325 recorder launches. The paired comparison with Tervin’s actual launch arguments remains unverified, and a scripted peer cannot establish the real CLI’s behavior.

P1 if the flag were added as-is — R14 recorded a Bash can_use_tool request for touch probe-b.txt. With a matching Tervin Allow rule, handle_inbound_control uses Answering::Policy and returns behavior: "allow" with the original input, without asking the person. Tervin’s PermissionRequest hook only observes. R14 also recorded that hook and the control request running concurrently. The proposed deferral leaves the launch arguments unchanged.

This was a read-only review of the plan, current source, and recorded Claude runs. No files changed and no live agent runs were made.