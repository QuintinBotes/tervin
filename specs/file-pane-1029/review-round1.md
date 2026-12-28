# Review of the built diff, round 1 (#1029)

Reviewer: gpt-6.3-astra, read-only, on the diff before this file. What was done about each finding is at the end.


I found release blockers involving wrong-pane dispatch, unsaved edits, concurrent saves and project confinement. The separation between file panes and terminal handles is sound, but several paths around that separation break the stated guarantees.

This was a read-only review of the diff, surrounding implementation and base revision. I ran no tests and changed nothing. The reproduction sequences below are derived from the code.

## P1 — Release blockers

### 1. Closing a window during a move bypasses the unsaved-text question

**Introduced by this change's integration with the existing move protocol.**

Open a second window, edit a file there and move a different terminal pane to the first window. Close the second window while the move is underway.

`waits_for_a_move` short-circuits `asks_to_close`. Once the move succeeds, its background worker destroys the window directly. The unrelated file's draft disappears without a question.

- `crates/tervin-app/src/lib.rs:1312`
- `crates/tervin-app/src/window.rs:183–195`
- `crates/tervin-app/src/pane_move.rs:571–586`

The deferred close must return through the unsaved-text check after the move settles.

### 2. A failed move can delete edits made in the receiving window

**Introduced.**

Move a tab containing a dirty file and a terminal to another window. While the receiving window is reconstructing the terminal, edit the arriving file. Let the move fail, for example because the terminal exceeds the host's output hold limit.

The receiving window installs the original draft before completing the handover. Rollback unconditionally deletes every draft it installed, including one subsequently edited there. The source retains only the original text sent in the parcel.

- `ui/src/lib/windowmove.ts:328–335,364–396`
- `crates/tervin-app/src/pane_move.rs:420–430`

Rollback needs to distinguish an unchanged imported draft from subsequent local edits.

### 3. A file link can change the project boundary to permit its own read

**Introduced.**

With `/work/A` open, select a terminal link to `/work/B/README.md` and choose **Open in a split**. Assume B is another local repository outside A.

The new pane takes `/work/B` as its `cwd`. Focusing it causes the existing project-following subscription to open B. The viewer can then read and edit the file that A's confinement check would have refused.

A restored file pane with the corresponding saved `cwd` and `content.path` follows the same route.

- `ui/src/components/TerminalPane.tsx:8826–8842`
- `ui/src/lib/filepane.ts:25–31,41–46`
- `ui/src/lib/store.ts:8630–8666,10393–10404`
- `ui/src/App.tsx:3902–3904`
- `crates/tervin-app/src/commands.rs:15424–15442`

The filesystem commands still enforce their boundary. The new route changes that boundary before using them.

### 4. Keyboard focus can leave terminal actions targeting the wrong pane

**Introduced.**

Keep a terminal active beside a file pane. Use keyboard navigation or accessibility focus to enter the file editor without a mouse press. Press ⌘W or invoke a global `terminal.sendText` binding.

`FilePane` updates the active pane only on `mousedown`. Keyboard focus entering the editor leaves the terminal's ID active in the store. Dispatch consequently operates on that terminal, including sending the configured bytes.

The terminal component already handles precisely this distinction through its keyboard focus listener.

- `ui/src/components/FilePane.tsx:64–70`
- `ui/src/components/TerminalPane.tsx:4902–4913`
- `ui/src/App.tsx:1373–1375,4242–4253,4304–4310,4408–4424`

### 5. A second termination request during logout can discard unsaved text

**Pre-existing shutdown bypass, incompletely addressed by this change.**

Edit a file, invoke Quit, leave the question unanswered, then initiate logout or shutdown. When AppKit delivers the system termination request, `ASKING` is true. The handler returns `NOW` even though `ANY_UNSAVED` is true.

The pending question's answer is no longer required.

- `crates/tervin-app/src/quit.rs:358–375`

The system termination exception should remain unavailable while unsaved text exists, including when a question is already open.

### 6. Two windows can both successfully overwrite the same disk version

**Pre-existing.**

Open the same file containing A in two windows, edit it to B and C respectively, and save concurrently. Both blocking workers can complete their final comparison against A before either performs its rename. Both saves then succeed, with the later rename replacing the earlier save.

- `crates/tervin-app/src/commands.rs:13690–13700,14226–14251,14337–14343`
- `crates/tervin-app/src/state.rs:2615–2618`

The per-window watch sets establish independent baselines. They provide no shared exclusion between writers. The existing comment at `commands.rs:14068–14073` explicitly acknowledges the remaining race.

Serialize Tervin's compare-and-replace operations by resolved destination across windows. The separate race with external writers also needs an accurately stated guarantee.

### 7. A failed save can erase the evidence needed to detect a later conflict

**Pre-existing, still present in the new shared viewer.**

Edit a file originally containing A. Make Save fail for a reason other than `changed_on_disk`, such as exceeding the size limit. Shorten the draft to a valid size, close the viewer, let another writer replace A with B, then reopen and press Save.

The failed save deleted `BASES[path]`. Reopening reads B, and `otherBase` explicitly excludes an undefined base. Save therefore uses B as its expected version and can overwrite it with an edit made against A without presenting the conflict question.

- `ui/src/components/MarkdownView.tsx:515–520,563,614–620`
- `ui/src/components/openfile.ts:77–90`

Preserve the originating base across failed saves. Autosave suppression needs separate state.

### 8. The host can miss the first unsaved edit

**Introduced in the new protection mechanism.**

Type the first character into a clean file in a later window and close that window before its `window_files` update reaches the host. The close handler sees an empty unsaved list and permits destruction.

There is also a persistent failure case. The hook records the snapshot as delivered before the IPC succeeds, then silently catches any rejection. Further typing in the same file does not change the path list, so it does not retry.

- `ui/src/components/windowfiles.ts:23–31`
- `crates/tervin-app/src/quit.rs:252–257`
- `crates/tervin-app/src/window_files.rs:42–59`

A best-effort asynchronous mirror cannot provide the claimed lossless close guarantee.

## P2 — User-visible defects

| Finding | Reproduction and consequence | Origin and location |
|---|---|---|
| Templates accept commands for file panes | Save an arrangement containing a file pane, enter a command for that pane and open it as a template. The review counts the command as starting. The runner waits indefinitely because the file pane never connects or exits. | **Introduced.** `ui/src/components/ConnectionsPanel.tsx:1157–1175`, `ui/src/lib/layouts.ts:160–163`, `ui/src/components/templatestart.ts:47–75` |
| Template and secondary-window layouts retain the original file path | Save a layout in clone A and open its template in clone B, or restore a file pane in a secondary window of that layout. `pinned` rebases `cwd` and removes `projectRoot` while retaining the path in A. The subsequent rebase cannot correct it. | **Introduced.** `ui/src/lib/templates.ts:129–148`, `ui/src/lib/store.ts:9130–9135`, `ui/src/lib/layouts.ts:283–289` |
| Quick terminal offers a split it cannot display | Select a recognized local file link in the quick terminal and choose **Open in a split**. The store creates a tab which the quick window never renders. Its new focused pane can also move the shared project root. | **Introduced.** `ui/src/components/TerminalPane.tsx:8839–8842`, `ui/src/lib/filepane.ts:41–46`, `ui/src/quick.tsx:87–108` |
| Closing one spelling of a file stops another spelling's watch | Open a file through both its real path and an in-project symlink. Close either view and change the file externally. The host has one canonical watch, while the UI tracks two requested paths. Closing one removes the shared watch and leaves the other believing it is watched. | **Pre-existing for panel tabs, newly reachable across panes.** `ui/src/components/openfile.ts:127–158`, `crates/tervin-app/src/open_files.rs:338–340,385–394,407–409` |
| Broadcast gives an impossible instruction | Open two terminals and a file pane, then enable broadcast. The notice tells the user to focus the excluded file pane and add it through the palette. The palette deliberately removes that action for files. | **Introduced.** `ui/src/lib/store.ts:7657–7667`, `ui/src/components/CommandPalette.tsx:1073–1084` |

## P3 — Design and blocking

- **Introduced.** Every mounted `FileViewer` registers its own listener for the same window-wide file event. Every listener scans the shared watch map and invalidates every subscriber. This duplicates work as pane count grows. Register one listener per window. `ui/src/components/MarkdownView.tsx:379–388`, `ui/src/components/openfile.ts:165–177`.
- **Introduced on the dirty-file logout path.** The termination delegate now performs the full synchronous running-work inventory during logout when drafts exist. That includes the supervisor inquiry, whose configured patience is one second. A file-only shutdown question could avoid that blocking work. `crates/tervin-app/src/quit.rs:121–130,353–375`, `crates/tervin-app/src/kept.rs:85,162–168,179–182`.

## Claims that held under inspection

- **Direct terminal writes and ctl.** I found no fallback from a correctly targeted file-pane ID to another terminal in the write helpers, pickers, triggers, workflow runner or ctl dispatch. Broadcast excludes file IDs. The keyboard-focus defect above occurs before those checks.
- **Session compatibility.** `SESSION_VERSION` remains 1. The old parser ignores the additional field, and the new parser accepts its absence. An older build restores a file pane as a shell, as planned.
- **Committed layouts.** `fromCommitted` reconstructs the permitted pane fields explicitly and drops `content`. A committed file path does not survive that reader.
- **Watch-close confinement.** The new close command resolves a supplied path and removes a matching watch belonging to the caller. I found no file-content read or write granted by that command.
- **Lock order.** I found no new lock-order inversion among the named registries. The watcher clones its per-window handles before polling, and the unsaved-list lock is released before the supervisor inquiry or alert.

**Verdict: NO-GO.** The new wrong-pane, confinement and draft-loss paths are sufficient to block release independently of the pre-existing save races.

---

## What was done

| Finding | Done | Held by |
| --- | --- | --- |
| P1.1 close during a move | Fixed. The close that waited for the move asks about unsaved text before it closes. | Not tested: it needs a window. The question itself is tested in `quit.rs`. |
| P1.2 failed move, edits where it arrived | Fixed. Text typed since is kept in that window, and said. | `what_was_typed_where_it_arrived_is_kept_when_the_move_fails` |
| P1.3 a link moves the project | Fixed. A new file pane's folder is the open project, never the file's own. The host refuses the read and the pane says so. | `a_file_outside_the_project_opens_no_other_project_to_be_read` |
| P1.4 focus without a press | Fixed. | `is_what_a_chord_acts_on_once_the_keyboard_came_without_a_press` |
| P1.5 log out over an open question | Fixed. | `quit_question`, mode "unsaved text, then shutdown" |
| P1.6 two windows save at once | Fixed between Tervin's windows with one lock. The moment between Tervin's last comparison and its rename is still open to another program, as `replace_beside_after` says. | `of_two_windows_saving_over_the_same_version_at_once_one_is_refused` |
| P1.7 a refused save forgets its base | Fixed. "Do not save by itself again" is kept apart from what the edit began on. | `a_refused_save_does_not_forget_what_the_edit_began_on` |
| P1.8 the host hears late | Narrowed. The host is told in the turn of the change, not after a render, and again after a failure. What is left is the time one message takes, or a host that keeps refusing it. | `is_told_to_the_host_in_the_turn_it_is_typed_and_again_after_a_failure` |
| P2 command for a file pane | Fixed. The form offers none, and none is saved. | `a_layout_gives_no_command_to_a_pane_without_a_prompt` |
| P2 template and later window keep the old path | Fixed. | `a_saved_layout_opens_the_same_file_of_the_clone_it_is_opened_in` |
| P2 quick terminal | Fixed. The row is not offered there. | `a_file_link_offers_no_split_in_a_window_that_has_no_tab_to_split` |
| P2 two names of one file | Fixed. | `open_under_two_names_is_still_watched_when_one_of_them_closes` |
| P2 broadcast's instruction | Fixed. | `a_broadcast_does_not_send_the_person_to_a_row_the_palette_has_not_got` |
| P3 a listener for each viewer | Fixed: one for each window. | |
| P3 the whole inventory at a log out | Left. It runs only when text is unsaved, and takes at most the supervisor's one second. | |

There was no second review.
