# Review of `fix-saves-2`

**NO-GO.** The branch improves all four areas, but ordinary editor interactions can still overwrite another program’s changes, and Review can still operate outside the project subdirectory.

I reviewed the four commits in `origin/v3-p4-models...HEAD`. The findings distinguish newly introduced defects from existing defects that remain in the behavior being fixed.

## P1 — Data loss and project boundaries

### 1. #246 — Refreshing a plan silently advances the draft’s comparison text

**Pre-existing data loss, incompletely fixed.**

`ui/src/surfaces/specs/SpecsSurface.tsx:495–518,542–551,906`

1. Open a plan containing `A` and edit it to `A edited`.
2. Leave Specs. Another editor writes `B` to the plan file.
3. Return to Specs and save the restored draft.

The revision map preserves the draft but omits its original text. The new `planRead` supplies `B` as `baseText`.

I reproduced the resulting call using the actual React component with mocked IPC.

```ts
planSave("t", "A edited", "B")
```

The comparison succeeds and overwrites `B`. A Thread refresh that replaces the `thread` object can cause the same problem without leaving the surface.

**Fix:** Capture the original text when editing begins and preserve it alongside the draft in `revisions`.

### 2. #246 — Checking a Spec again defeats conflict detection

**Pre-existing data loss, incompletely fixed.**

`ui/src/surfaces/specs/useSpecs.ts:342–350,364–370,462–477`

Open a Spec containing `A`, edit it to `A edited`, let another editor write `B`, then press **Check the file again** followed by **Save to the file**.

`adopt` replaces `detail` while deliberately retaining the draft. Save consequently uses the refreshed `detail.text` as its expectation.

I reproduced this call with the actual hook.

```ts
specSave("x", "A edited", "B")
```

The host accepts the save and loses `B`. Other operations that refresh `detail` while retaining a draft have the same defect.

**Fix:** Keep the draft’s original text independently of refreshed findings, questions and summaries.

### 3. #270 — Isolated Thread worktrees lose the project subdirectory restriction

**Pre-existing, incompletely fixed.**

`crates/tervin-app/src/commands.rs:2283–2300,2343–2344,2484–2489,3453–3459`  
`ui/src/surfaces/review/useChanges.ts:177–184,361`

Open `/repo/docs` and start an isolated Thread whose checkout is `/worktrees/T`. Its working directory is `/worktrees/T/docs`, as established in `commands.rs:5573–5582`.

Review passes `/worktrees/T` as `root`. Consequently, `review_scope` computes an empty `within` prefix. A modification to `/worktrees/T/private.txt` appears in Review alongside changes under `docs/`. Its hunks can also be staged or rejected.

The new restriction works for the main checkout but disappears for the isolated checkout.

**Fix:** Carry the project-relative directory into the selected worktree and enforce it consistently across diff, hunk application and deletion analysis.

### 4. #270 — The per-file untracked fallback can read through a directory symlink

**Pre-existing, incompletely fixed.**

`crates/tervin-app/src/commands.rs:2303–2319,2366–2379`  
`crates/git-service/src/lib.rs:928–941`

With `/repo/docs` open, consider `docs/shared` linked to `/repo/shared`, containing `notes.txt`. A per-file request for `docs/shared/notes.txt` satisfies every lexical component check.

When the tracked diff is empty, the untracked fallback uses `git diff --no-index`. Its directory check examines the final file, which is regular. The intermediate directory link is followed, and Review returns the sibling project's file contents.

I confirmed the underlying Git behavior read-only using an existing dependency directory symlink.

**Fix:** Confine the actual file read, including intermediate directories, and construct the untracked diff from that confined read.

### 5. #246 — Creating a notebook can overwrite an existing notebook

**Pre-existing, incompletely fixed.**

`ui/src/components/Notebook.tsx:174–178,423–434`  
`crates/tervin-app/src/commands.rs:12775–12782,9783–9807`

Suppose `.tervin/notebooks/release.md` already contains a procedure and recorded runs. Enter `release` in **New notebook name** and press **New notebook**.

The UI immediately saves a heading-only document with `expected: null`. The host treats that as an unconditional replacement. The existing procedure and run references are lost.

The same applies when another window creates the file after the listing was loaded.

**Fix:** Give new notebooks create-only semantics, with an atomic refusal when the destination already exists.

## P2 — Incorrect state and refusals

### 6. #246 — A refused stale Spec save revokes another window’s valid approval

**Introduced by the new conflict-refusal path.**

`crates/tervin-app/src/work.rs:3454–3480`  
`crates/tervin-work/src/store.rs:1556–1568`

Window A reads `A`. Window B saves `B` and approves it. Window A attempts to save its older draft.

The host first commits `invalidate_approval`, setting the Spec to `Clarifying` and clearing its approved hash. Only afterwards does `replace_beside` detect the mismatch and return `changed_on_disk`.

The file correctly remains `B`, but its valid approval has been lost.

**Fix:** Check the expected text under the Spec operation lock before invalidating approval. Retain the final comparison immediately before replacement to cover later changes.

### 7. #246 — An unreadable Spec permits an unconditional overwrite

**Pre-existing, incompletely fixed.**

`ui/src/surfaces/specs/useSpecs.ts:370`  
`crates/tervin-app/src/work.rs:2871–2876,3328–3343,3468–3473`

A 300 KiB Spec exceeds discovery’s 256 KiB read limit. Its editor receives empty text and a `read_problem`. The user can type a replacement and save it.

Because `read_problem` is present, the caller sends `expected: null`. The existing regular file is replaced without comparison, including if another editor has since corrected it.

**Fix:** Distinguish an absent file from an existing file whose contents could not be read. Refuse ordinary replacement of the latter until a successful read establishes a baseline.

### 8. #292 — Two windows binding a legacy Role to the same project conflict unnecessarily

**Introduced.**

`crates/tervin-work/src/store.rs:2810–2823`

Both windows in `/project` open a legacy Role with `project_root = ""`. Window A changes its instructions and saves, binding it to `/project`. Window B changes only its colour and saves.

The transaction rejects B because the stored root differs from `opened.project_root`, even though the stored root is now exactly the intended destination project.

The edits are independent and should merge under the stated contract.

**Fix:** Permit an unbound-to-current-project transition while continuing to refuse a binding to another project.

### 9. #292 — Glyph validation rejects an independent edit before merging

**Pre-existing validation, incompletely integrated with the new merge.**

`crates/tervin-app/src/work.rs:4294–4306,4391,4419–4421`

Start with a project-bound legacy Role whose glyph is `None`. Two windows open it. A selects a glyph and saves. B changes only the instructions, leaving the glyph untouched.

B receives `glyph_required` because `checked_glyph` compares the stale draft against the latest row before `save_role_over` can preserve A’s glyph.

**Fix:** Validate glyph removal against the merged result and distinguish an unchanged originally absent glyph from an explicit removal.

### 10. #292 — Reopening a conflicted Role reuses the stale copy

**Introduced failure in conflict recovery.**

`ui/src/surfaces/settings/roles.tsx:148–181,271–276`  
`crates/tervin-app/src/work.rs:4429–4434`

Two windows edit the same instructions. After one saves, the other receives `role_changed` and is instructed to reopen the Role.

Cancel and press Edit again in that same Settings section. The form is rebuilt from the unchanged `roles` array. The list is refreshed on mount and successful writes, but the conflict handler returns without refreshing it.

The user gets the old instructions and can encounter the same refusal repeatedly.

**Fix:** Refresh the list on conflict while retaining the current draft for copying, or fetch the current Role when reopening it.

### 11. #246 — Previously readable notebook links now fail to open

**Introduced.**

`crates/tervin-app/src/commands.rs:12627–12634,5932–5937`  
`crates/block-engine/src/workspace_dir.rs:777–796,953–970`

A notebook `notebooks/alias.md` that links to `notebooks/real.md` is admitted by discovery because its target remains inside `.tervin/`. It appears in the listing and previously opened from the discovered document.

The new second read uses `O_NOFOLLOW` on the filename and returns `notebook_unreadable`.

**Fix:** Retain the bounded source text from discovery alongside the parsed notebook. That also avoids combining a digest and consent computed from one read with document text obtained from another.

## P3 — Remaining integration issues

- **#270 — Introduced caller mismatch.** `commands.rs:2252–2255` still returns repository-wide status. `ui/src/components/ContextInspector.tsx:805–827` consequently offers sibling files that the newly scoped Review rejects. The inspector should offer paths Review can open.
- **#246 — Pre-existing in-flight draft loss.** `SpecsSurface.tsx:912–913` and `Notebook.tsx:179–180` unconditionally replace editor state after a successful save. Typing additional changes while the save is pending can discard those changes when the response arrives. The Spec editor already has a submitted-draft guard worth reusing.
- **#292 — Pre-existing form normalization can cause false conflicts.** `useSettings.ts:535–539` trims handoff rules and subagent policy even when untouched. A stored policy of `"none "` becomes `"none"` on submission, making the new merger treat that field as edited. Preserve the original value when its form representation is unchanged.

## #254 — Disclosure

No concrete defect found in the changed disclosure path.

Task launches acquire their task attribution before either successful or failed ledger writes (`work.rs:5890–5894`). The ledger reader preserves it, and both MCP (`mcp_server.rs:547`) and ctl (`ctl.rs:1235`) use the shared `run_row` projection.

Withholding the entire intent string is a sound design here.

## Verification

- Reviewed all four commits and their surrounding Rust and React callers.
- TypeScript no-emit check passed.
- `git diff --check` passed.
- Reproduced both stale comparison-text defects using in-memory React tests with mocked IPC.
- Did not run the Rust build or filesystem-writing test suites, respecting the read-only request.
- No files changed.

**NO-GO**
## Disposition (builder)

Fixed, each with a test seen failing first:
- 1 (plan draft base moved on remount) and 2 (Spec draft base moved on check): pre-existing, but they left #246 incomplete; the base is now taken when an edit begins and kept with the draft. c907422e.
- 6 (refused stale Spec save withdrew an approval): introduced; the expected text is compared before the approval is touched. c907422e.
- 8 (two windows binding one legacy Role into one project): introduced; a binding to the saving project is still this edit's Role. 284f44b1.
- 10 (Edit after role_changed reopened the refused copy): introduced; the list is read again on that refusal. 284f44b1.
- 11 (linked notebook no longer opened): introduced; the view falls back to discovery's document and names no text. c907422e.

Left, pre-existing (not introduced): 3 (Thread worktree of a subdirectory project is diffed whole), 4 (untracked per-file fallback follows an intermediate directory link), 5 (New notebook over an existing name replaces it), 7 (an unreadable Spec is saved without a comparison), 9 (glyph check runs before the merge), and the three P3s.
