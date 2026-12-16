# Review of `fix-saves-3`

Reviewed `git diff origin/v3-p4-models...HEAD` at `bb6f8461`, the plan, [#672](https://github.com/QuintinBotes/tervin/issues/672), [#673](https://github.com/QuintinBotes/tervin/issues/673), and the relevant Rust and React callers.

**The create-only save implementation is sound at the rename itself. Review confinement remains incomplete, and the new refusal introduces a legitimate-save regression.**

## Findings

### P1 — Review widens when the Thread's working directory disappears

**Pre-existing behavior, incompletely fixed.**  
`crates/tervin-app/src/commands.rs:2289–2305`

`review_dir` requires both the worktree top and its `cwd` to canonicalize. If either fails, it skips the worktree and ultimately returns the original directory.

**Input:** Open `/repo/docs`, start an isolated Thread, and have the Thread delete or rename its entire `docs` directory. Leave an unrelated tracked modification in `private.txt` at the checkout top. Open Review.

The worktree top still passes confinement. The missing `cwd` prevents narrowing, so Review operates on the whole checkout again. All three commands inherit this behavior.

**Fix:** Identify the matching worktree first. Failure to establish its project scope must never grant the entire checkout. Preserve the repository-relative project prefix so Review can still show deletions when the project directory itself has disappeared.

### P1 — A Thread's `cwd` is not necessarily the open project

**Pre-existing overreach. Newly introduced over-restriction in the opposite direction.**  
`commands.rs:2291–2315, 5720–5730, 6698–6719`  
`ui/src/components/ThreadPanel.tsx:708–720`  
`ui/src/surfaces/terminal/useComposer.ts:799–810`

The new implementation assumes the Thread's launch directory defines the project. Both composers can supply an explicitly selected directory or the focused pane's directory. Registered worktrees also survive project switches.

**Input:** Start an isolated Thread at `/repo`, leave it running, then open `/repo/docs` as the project. Review that Thread's checkout. Its recorded `cwd` is still the checkout top, so the new narrowing does nothing.

The converse also matters. With `/repo/docs` open and a Thread launched in `/repo/docs/api`, Review now omits changes in `docs/guide.md`, although that file belongs to the project.

**Fix:** Derive the permitted repository-relative scope from the open project and its relationship to the registered checkout. Keep the Thread's launch directory as separate information.

### P1 — The untracked fallback still has a check-to-read race

**Pre-existing, partially fixed.**  
`crates/git-service/src/lib.rs:928–958`

The added parent-directory walk handles the ordinary, stable linked-directory case from #672. However, the subsequent Git subprocess resolves the pathname again independently. Metadata failures during the parent walk also pass silently.

**Input:** Review an untracked `docs/shared/notes.txt` while another process replaces its parent directory during the read.

The pathname inspected by Rust need not identify the file subsequently read by Git. The existing comment immediately above the new code already acknowledges the related limitation.

**Fix:** Read the regular file through held directories with no-follow semantics and construct the untracked diff from those bytes. Refuse unresolved intermediate components.

### P2 — Continued editing after restoring a deleted Spec becomes unsavable

**Introduced by this diff for the restoration flow.**  
`ui/src/surfaces/specs/useSpecs.ts:348–381`  
`crates/tervin-app/src/work.rs:3408–3417, 3481–3491`

**Input:**

1. Select a Spec whose file has disappeared.
2. Enter replacement text and press Save.
3. Continue typing before the save completes.
4. Press Save again.

The first save correctly creates the file. `adopt()` preserves the newer draft, but `draftBase.current` remains `null`. The second save consequently requests another exclusive creation and receives `already_exists`.

The same stale-base problem already existed for ordinary edits with expected text, where it produces `changed_on_disk`.

**Fix:** On successful save, advance the surviving draft's comparison base to the submitted text, guarded by the same selection and project generation checks. Extend the existing in-flight editing test at `usespecs.test.ts:590` to exercise the next save.

### P2 — A late creation refusal can still withdraw Spec approval

**New refusal path, existing approval-ordering limitation.**  
`crates/tervin-app/src/work.rs:3481–3514`

**Input:** An approved Spec is missing. A restore begins, and another editor restores the file after the initial absence check but before the exclusive rename.

The save correctly refuses to overwrite the other file. However, `invalidate_approval` has already committed, leaving the Spec `Clarifying` with its approval digest cleared.

The ordinary existing-file refusal does occur before invalidation. The stronger claim that *every* `already_exists` refusal preserves approval is false.

This is consistent with the existing fail-safe ordering documented in `SECURITY.md`. Preserve that ordering and explicitly document and test the late-collision outcome.

### P3 — A refused notebook creation unnecessarily touches the existing file

**Introduced by this diff.**  
`commands.rs:9997–10034`

**Input:** Create a new notebook named `release` when `notebooks/release.md` already exists.

Before returning `already_exists`, the writer attempts to make a backup hard link to the existing file. It subsequently removes that link. This can change inode metadata and can leave an additional name behind if cleanup fails.

**Fix:** Skip backup creation entirely for `Expected::Absent`.

## What looks correct

- **Command coverage:** `git_diff`, `git_apply_hunks` and `review_deletions` all call `review_root`. I found no alternate IPC implementation bypassing that helper. Explicit roots are canonicalized, although the omitted-root path still returns the project's original spelling at `commands.rs:14505`.
- **Atomic creation:** macOS uses `renameatx_np(..., RENAME_EXCL)` and Linux uses `renameat2(..., RENAME_NOREPLACE)`. Neither falls back to an overwriting rename on failure.
- **Notebook creation:** A fresh name succeeds, the returned file supplies the next comparison text, and a duplicate name preserves the existing contents.
- **Spec restoration:** An absent file can be restored. An existing oversized Spec is refused before approval invalidation in the ordinary case.
- **Existing saves:** The `Expected::Text` comparison and the established `Expected::Anything` callers retain their previous semantics.

## Verification

The new tests cover the straightforward issue reproductions. They do not cover a disappearing Thread directory, a project switch, a late destination collision, or a second save after typing during restoration.

`git diff --check` reported no whitespace problems. This was a read-only source review. I did not run build or test commands that would write artifacts, or execute the platform-specific rename paths.

**NO-GO**
## Disposition (builder)

Fixed, each with a test:
- P1 "Thread's cwd disappears" and P1 "cwd is not the open project": the narrowing now uses the open project's place in the repository the checkout was cut from, not the Thread's launch directory; a checkout whose project directory is gone is refused, never read whole. `a_thread_worktree_of_a_subdirectory_project_is_diffed_as_the_project` (Thread started in `docs/api`, then `docs` removed).
- P2 "continued editing after restoring a deleted Spec": a save's answer now moves the surviving draft's base to what the save wrote. `keeps_text_typed_while_a_save_was_in_flight_rather_than_discarding_it` saves again and checks the base.
- P3 "refused create touches the existing file": no aside link is made for a create-only save.

Left:
- P1 untracked read race (parent swapped for a link between the walk and git's read): pre-existing, named by the existing shortcut comment; this change narrows it to a race.
- P2 late collision on a Spec restore withdraws the approval: the documented R18 ordering (approval off before any write; a refusal from the write leaves `Clarifying`, claiming nothing). Nothing on disk is lost; the other editor's file stays.
- A Thread checkout of a repository the project is not inside (nested repository, or the project switched elsewhere) is still read whole: pre-existing, marked with a shortcut comment.
