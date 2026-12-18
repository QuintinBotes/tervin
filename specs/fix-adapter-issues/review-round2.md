# Review round 2

Codex (codex-cli 0.169.0), `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, of
`specs/fix-adapter-issues/plan.md` revision 2, before any code, from the brief
`docs/superpowers/plans/2026-11-19-adapter-issues-brief.txt` as reworded for round 2. The verdict
below is the `-o` file, verbatim.

---

#200 — NOT CONFIRMED

P1 — The request’s working directory can still change the program and its environment without appearing on the consent line. Suppose `/work/project/probe` and `/work/project/other/probe` are different executables. In a host session rooted at `/work/project`, send `{"command":"/bin/sh","args":["-c","exec ./probe"],"cwd":"/work/project/other","env":null}`. With an Exact Allow rule for `/bin/sh -c 'exec ./probe'`, Tervin runs `/work/project/other/probe` without asking. The shell passes `PWD=/work/project/other` to that executable. Omitting `cwd` runs the root’s copy under the same rule and the same displayed line. The classifier and arbiter both receive the session directory. This gap already exists and survives revision 2.

The `env` refusal itself is correct. Omitted `env`, `null`, and `[]` all proceed through the existing gate. Every other value gets an `ERR_REFUSED` JSON-RPC response with the request ID and an explanation before arbitration or spawn. Removing `Command::envs` closes the direct environment override.

#214 — NOT CONFIRMED

P2 — A move within the project can report success at the wrong path. Approve `/work/project/src/note.md`. After step 2, rename `src` to `src.old` and put a fresh directory at `src`. The held descriptor still points to `src.old`, so Tervin saves `src.old/note.md`. Step 5 sees a directory inside the project and reports success for `/work/project/src/note.md`.

P1 — Step 5’s cleanup can fail. After step 2, move the held `src` to `/work/parked-src`. Let step 4 finish, then remove write permission from `parked-src` before step 5. For an unprivileged Tervin process, the unlink fails and the new file remains outside the project. The house helper documents this and reports the unlink error. The plan’s promise that the written name is removed is too strong.

P2 — Step 1 can create directories outside the project before step 2 refuses the save. Approve `/work/project/src/new/note.md` with `new` absent. After the walk opens `src`, move it to `/work/parked-src`. `mkdirat` creates `/work/parked-src/new` through the held descriptor. Step 2 refuses the file write and leaves the directory behind.

P2 — The file-type check is a sample. If `note.md` is regular at step 3 and is replaced with a symlink before `renameat`, Tervin replaces the symlink and reports success. The link’s target is untouched, but the promised refusal never happens.

P2 — Ordinary saves can also be declined. A user-owned `0644` file in a user-owned `0555` directory can be updated by today’s in-place write. The proposed save fails to create its temporary sibling. A dangling `draft.md -> new.md` within the project is another intentional refusal where today’s write creates `new.md`. A live in-project link is resolved before approval, so the save still reaches its regular-file target. Refusing a directory, FIFO, or device already present at the destination is appropriate for a text-file save.

A root symlink or a file substituted for a directory before its open is refused. A real replacement root installed before the open is accepted at the stored pathname because the plan pins a path. A missing directory created concurrently is accepted through the `EEXIST` branch if the no-follow open finds a real directory. A hard link is replaced at the destination name without modifying the shared inode. The two existing `open_below` callers retain their specified behavior and messages. `CheckedDir::open` creates nothing, and `write_private_within` keeps its `0700` creation and `fchmod` behavior.

#201 — CONFIRMED

Both reasons for deferral hold. R14 used recorder launches, so it leaves the comparison using Tervin’s exact launch arguments unverified. A scripted peer cannot establish what the real CLI emits.

P1 if the flag were added as-is — R14 recorded a `can_use_tool` request for Bash `touch probe-b.txt`. With a matching Tervin Allow rule, `handle_inbound_control` uses `Answering::Policy` and replies `behavior: "allow"` without asking the person. Tervin’s `PermissionRequest` hook only observes. Deferring the flag avoids adding that approval path.

NO-GO. The concrete findings in #200 and #214 block revision 2. This was a read-only design review. No files changed, and no live agent runs were made.