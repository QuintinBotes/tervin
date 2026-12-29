**NO-GO.** I found two P1 issues, including a confirmed loss of an unsaved edit. The exclusive creation and rename operations look sound. The main problems are in the window’s handling of asynchronous operations and keyboard events.

I reviewed `cb62453b` and `8e460098` against the plan, checked the preceding implementation for provenance, and ran read-only, in-memory jsdom reproductions using the installed React and CodeMirror packages. I did not run the full suites, modify the repository, or invoke macOS’s Trash.

## P1 — Release blockers

### 1. Mouse clicks cannot reach the new menu actions

**Pre-existing defect, inherited by every new action.** [FileExplorer.tsx:348](ui/src/components/FileExplorer.tsx#L348), [1152–1167](ui/src/components/FileExplorer.tsx#L1152).

Right-click `main.rs`, then press the Rename menu item with the mouse.

The window’s capture-phase `mousedown` listener closes the menu before the menu’s own `onMouseDown` can stop propagation. React unmounts the button before its click handler runs.

I reproduced this. The button was disconnected immediately after mouse-down, and the rename bar never appeared. Dispatching a click alone opened it successfully.

That explains why [explorer.change.dom.test.tsx:54–55](ui/src/components/explorer.change.dom.test.tsx#L54) passes. It omits mouse-down entirely. The header’s New menu has the same problem.

### 2. A completed Trash operation can silently discard a newer edit

**Introduced by `cb62453b`.** [FileChange.tsx:40–67](ui/src/components/FileChange.tsx#L40), [80–85](ui/src/components/FileChange.tsx#L80), [122–130](ui/src/components/FileChange.tsx#L122).

1. Leave an unsaved draft containing `before` in `a.txt`.
2. Confirm Trash while the host response is delayed.
3. Press **Keep it**, which remains enabled, or Escape.
4. Reopen the still-present file, change the draft to `efore`, and close the editor.
5. Let the original Trash request complete successfully.

I reproduced this with a delayed IPC response. The newer draft disappeared.

The confirmation captures paths only. Completion deletes whatever draft currently occupies each path. The cancellation control also implies that an already submitted operation can be cancelled.

The operation needs to retain the confirmed draft revisions and reconcile completion against them. Cancellation must stop being offered once the request is irrevocable.

## P2 — Correctness issues

### 3. Rename can overwrite a draft created while the request is pending

**Introduced by `cb62453b`.** [FileChange.tsx:50–66](ui/src/components/FileChange.tsx#L50), [drafts.ts:38–41](ui/src/components/drafts.ts#L38).

Start renaming an edited `a.txt` to `b.txt`. Before the completion handler runs, leave an edit under `b.txt`, for example by opening the newly renamed file while the response is outstanding.

The collision check happened before the request. `moveDrafts` subsequently performs an unconditional `Map.set`.

I reproduced the state transition. The destination’s `B edit` was replaced by `A edit` without a warning. The filesystem’s exclusive rename does not protect the draft map.

### 4. A draft opened through a different spelling of the path is missed

**Introduced by `cb62453b`, relying on pre-existing path-based draft storage.** [drafts.ts:28–41](ui/src/components/drafts.ts#L28), [MarkdownView.tsx:313–340](ui/src/components/MarkdownView.tsx#L313).

In a project containing `real.txt` and a symlink `alias.txt` pointing to it, edit `alias.txt` and close the panel. Rename `real.txt` to `new.txt`, or trash `real.txt`.

The bar finds no draft because it compares requested path strings. The edit remains keyed by `alias.txt`, which now points nowhere. Opening the new name does not recover the edit, and opening the broken link displays the read refusal instead of the draft.

This violates the practical promise that rename carries an edit along and Trash warns before making it inaccessible.

### 5. Undo during Save can itself be undone by the response

**Pre-existing, incompletely fixed by `8e460098`.** [MarkdownView.tsx:611–617](ui/src/components/MarkdownView.tsx#L611), [686–688](ui/src/components/MarkdownView.tsx#L686).

I reproduced this with the real Vim extension.

- Start with `abc`.
- Press `x`, leaving `bc`.
- Execute `:w` with a delayed response.
- Press `u`, restoring `abc`.
- Complete the save.

The editor returns to `bc` with no draft.

Returning to the old baseline clears the draft before the new baseline arrives. The new comparison protects additional typing, but cannot distinguish this undo from an untouched clean buffer.

### 6. A late save response replaces another tab’s read state

**Pre-existing.** [MarkdownView.tsx:247–248](ui/src/components/MarkdownView.tsx#L247), [687–694](ui/src/components/MarkdownView.tsx#L687).

Save file A, switch to B, wait for B to load, then let A’s save resolve.

I reproduced B’s editor disappearing and being replaced by the Reading state. A’s completion unconditionally installs A’s `read` object. The current path is B, so `file` becomes null, and no new read starts.

Completion needs to update the saved file’s baseline without replacing the active editor’s state unless it still belongs to that file.

### 7. The rename field renders untrusted direction characters literally

**Introduced by `cb62453b`.** [FileChange.tsx:38](ui/src/components/FileChange.tsx#L38), [89–104](ui/src/components/FileChange.tsx#L89).

Rename an existing file named `a\u202Etxt.exe`, where `\u202E` represents the actual right-to-left override character.

The heading correctly shows `U+202E`. The editable input contains the original direction override, which can reorder the visible suffix. I verified that the actual Base UI input retains it.

The existing test covers only the Trash heading. The rename field needs a trustworthy representation of the proposed destination too.

### 8. Escape handling misses actual Vim states and intercepts rebound chords

**Introduced by `8e460098`.** [vimkeys.ts:58–67](ui/src/components/vimkeys.ts#L58), [App.tsx:1325](ui/src/App.tsx#L1325).

I observed two counterexamples with the installed extension.

- Press `i`, then Ctrl+O. Vim displays `--NORMAL(C-O)--`, but `vimTakesEscape` returns false. App closes the panel while Vim still has a temporary mode to leave.
- Press `qa` to record a macro. Repeated Escape presses leave `cm.state.dialog` set and the helper returning true. Recording must first be stopped with `q`.

There is also a chord regression. Rebind Close overlay to Ctrl+Escape and press it in Insert mode. The exception checks `e.key === "Escape"` without checking the modifiers, so the rebound application chord is surrendered to Vim.

### 9. Trash treats an unsuccessful verification as success

**Introduced by `cb62453b`.** [file_ops.rs:274–279](crates/tervin-app/src/file_ops.rs#L274).

Consider a successful Trash callback followed by a failed `fstatat` returning `EIO` or `EACCES`.

The wildcard arm returns `Ok(())`. It treats inability to inspect the entry identically to observing that the entry is gone. The window then discards the associated drafts.

Only a confirmed absence or a distinguishable replacement establishes the intended postcondition. Other errors need an explicit outcome describing what could not be verified.

### 10. Search-result actions receive the wrong path representation

**Pre-existing mismatch, extended to destructive actions by `cb62453b`.** [FileExplorer.tsx:429](ui/src/components/FileExplorer.tsx#L429), [1315–1324](ui/src/components/FileExplorer.tsx#L1315), [file_ops.rs:147–154](crates/tervin-app/src/file_ops.rs#L147), [file-index/src/lib.rs:271–309](crates/file-index/src/lib.rs#L271).

With `/repo` open and `src/main.rs` indexed, search for `src/`. The directory-list completion returns `src/main.rs`, relative to the index root. The menu passes it directly to rename or Trash, whose Rust `split` requires an absolute path.

Both operations refuse an ordinary search result. The existing search tests supply absolute paths instead of the index’s actual representation.

## P3 — Documentation and design

### 11. The same-user boundary needs a more precise description

**Introduced documentation gap in `cb62453b`.** [SECURITY.md:1268–1277](SECURITY.md#L1268), [plan.md:17–32](specs/files-tree-989/plan.md#L17), [file_ops.rs:109–124](crates/tervin-app/src/file_ops.rs#L109).

The distinction between descriptor-relative operations and pathname-based Trash is correct. The limitation on a process already running as the same user is real and appropriately acknowledged.

The new paragraph should explicitly state that create and rename perform an after-the-fact location check, that a completed change can remain in place despite an error response, and that Trash cannot provide the same descriptor-relative guarantee. The preceding save discussion describes cleanup that these new operations do not perform.

I would also distinguish proposed names from existing names. Control characters are refused by `one_name` for destinations. Existing source names are accepted by `split`.

### 12. The changelog overstates behavior

**Introduced by both commits.** [CHANGELOG.md:17–23](CHANGELOG.md#L17).

The right-click instructions, draft preservation promise, and unconditional keyboard promise are contradicted by findings 1–8.

The new [ARCHITECTURE.md:2645–2653](docs/ARCHITECTURE.md#L2645) description of the kernel operations and injected Trash callback is substantially accurate.

## Language servers — plan only

**P2 design gap, introduced in the plan.** [plan.md:63–72](specs/files-tree-989/plan.md#L63), [83–86](specs/files-tree-989/plan.md#L83).

The proposed consent needs to explicitly cover transmitting **unsaved editor text** to the selected language-server process. The plan describes accepting execution of project code, but does not state clearly that the server receives buffer contents before Save.

For example, opening a TypeScript file and typing an unfinished edit would make that text available to the server through `lsp_sync`. That deserves an explicit decision under this repository’s attachment and local-process rules. The plan should also avoid promising that nothing is ever downloaded by an external program whose project-driven behavior Tervin does not control.

This is a future design issue. No language-server implementation was assessed as shipped functionality.

## Claim assessment

| Claim | Result |
|---|---|
| 1. Project and Thread confinement | Qualified by the documented concurrent-process boundary |
| 2. Exclusive create and rename | Looks sound |
| 3. Trash only, honest failures | Trash only holds. Failure reporting is incomplete |
| 4. Unsaved edits protected | **Fails** |
| 5. Disk text cannot mislead | **Fails** |
| 6. Vim opt-in and keyboard compatibility | Lazy loading holds. Escape and chord behavior fail |
| 7. Documentation matches behavior | **Fails** |

I verified that the Vim package remained unloaded in the initially disabled editor. I found no fallback unlink in the new file operations and no ordinary overwrite route through the exclusive create and rename calls. The actual `NSFileManager` behavior remains unverified, as the plan acknowledges.

**NO-GO.**