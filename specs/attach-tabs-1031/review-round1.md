# Review of `batch-9...HEAD`

**Recommendation — NO-GO.** The design is broadly sound, particularly the separate terminal model for each pane and the backward-compatible protocol change. The blockers are in input handling, confirmation, and coordination between clients.

I reviewed the diff against the plan, architecture, existing supervisor implementation and new tests. This was a read-only review. I changed nothing and did not run the test suites. The examples below are derived from the code paths unless identified as existing test cases.

## P1 — Release blockers

### 1. A split paste can become a close command

**Introduced.** `crates/tervin-app/src/attach/keys.rs:48–57, 107–128` and `attach/tabs.rs:225–235, 269–280, 522–529`.

The parser holds incomplete paste delimiters, but the event loop flushes them whenever `poll` times out. That timeout can be much shorter than 30 ms because the next redraw and supervisor check also determine it.

Concrete sequence with `--prefix '#'`:

1. The first read ends with `ESC [ 2 0`, part of the opening paste delimiter.
2. A redraw timeout expires. `flush()` sends those bytes as ordinary input.
3. The next read contains `0~#xy`.
4. The parser sees `#x` as close-pane and `y` as confirmation.

The pane can be ended by pasted text. The existing test at `keys.rs:308–327` exercises different chunk sizes but never calls `flush()` between chunks.

An interrupted closing delimiter causes the converse problem. The parser remains in paste mode and subsequent commands, including detach, become pane input.

### 2. Closing can happen before the question is displayed

**Introduced.** `attach/tabs.rs:274–280, 522–529, 576–586, 598–603, 730–745`.

A single read containing `Ctrl-B`, `x`, `y` produces a command followed by a send event. Both are processed before the next call to `show()`.

The first event prepares the question. The second immediately closes the pane. The person never sees the question. The same applies to `&` and an entire tab.

There is also no question displayed in a one-row outer terminal, because `show()` omits the bottom line at `tabs.rs:818–822`.

The confirmation needs a displayed question and a subsequent input event. It should retain the exact pane IDs covered by that question.

### 3. A paste can continue into a different terminal

**Introduced.** `attach/tabs.rs:212, 443–475, 534–545, 605–612`.

Only the bracketed-paste flag is retained across reads. Every piece of pasted text independently looks up the current focus.

Concrete sequence:

1. A tab contains panes A and B. A has focus.
2. A large paste starts in A.
3. A exits before the next read.
4. `hear_ends()` removes A and selects B.
5. The remaining text and potentially the closing paste delimiter go to B.

B receives input intended for another program. This can disclose pasted information or submit unintended input to a shell.

Pin the destination for the lifetime of the paste. If it disappears, discard the remainder through the closing delimiter and say what happened.

### 4. The single-answer security promise is not enforced

**Introduced in the tabbed path.** `attach/tabs.rs:30–31, 217–220, 396–415, 482–495`; `SECURITY.md:387–391`.

`watchers` is a snapshot, cached for up to a second.

Concrete sequence:

1. Attach is the only viewer and records one watcher.
2. The window attaches to the same pane.
3. Before the next refresh, the program requests its cursor position with `CSI 6 n`.
4. Both the window and attach answer.

The extra reply becomes terminal input. The inverse transition also drops legitimate replies. With two tabbed attach clients and no window, both eventually see two watchers and neither answers.

The existing test at `keep_running.rs:1129–1149` waits 1.5 seconds after disconnecting the other viewer, so it misses the transition.

The supervisor needs to establish which viewer answers a particular question. Polling cannot establish that guarantee.

The explicit-ID path already allowed double answers before this change, as `attach.rs:11–13` acknowledges.

## P2 — User-visible correctness failures

### 5. Leaving can overwrite another client's size

**Introduced.** `attach/tabs.rs:302–309, 415–424, 498–507`.

Two reproducible cases:

- Attach changes an 80×24 pane to 40×23. Another client requests 100×30. Attach zooms before its next inspection, overwriting 100×30 without recording it. Leaving restores 80×24.
- Another client resizes after the final `look()` returns and before `give_back_sizes()` sends its resize. The restore overwrites that client's newer request.

Two overlapping attach sessions also produce incorrect restoration when they leave in a different order from the one in which they arrived.

A size comparison cannot identify who last requested it. Restoration needs supervisor-side coordination, ideally a conditional resize tied to a resize generation or owner.

### 6. A lost supervisor can be reported as an ended program

**Introduced by the new use of an existing helper.** `attach/tabs.rs:274–280, 730–746`; `crates/tervin-app/src/kept.rs:172–188`.

`kept::end()` returns success when the supervisor is absent. `Room::close()` interprets that success as an observed end.

With one pane left, let the supervisor disappear while the confirmation key is ready. If the event loop processes that key before checking `shared.lost` again, `kept::end()` can return `Ok(())`, the pane is forgotten, and the loop returns `AllEnded` with status zero.

This violates the repository's explicit lost-supervisor rule. The helper's existing semantics were suitable for ensuring a pane was no longer held. They do not establish that its program was observed ending.

### 7. Valid prefix choices corrupt ordinary keys

**Introduced.** `attach/keys.rs:107–128, 178–199`.

With `--prefix ';'`, press Ctrl-Right, commonly encoded as `ESC [ 1 ; 5 C`.

The parser sends `ESC [ 1`, treats `;5` as a command to select tab five, and sends `C` separately. The original key never reaches the pane intact.

A `[` prefix also conflicts with fragmented CSI and paste delimiters. Additionally, prefix followed by Escape is discarded at `tabs.rs:588`, contrary to the plan's unknown-key forwarding rule.

Recognize complete terminal keys before looking for a printable prefix inside their encoding.

### 8. Input can be forwarded before replay establishes the pane's modes

**Introduced.** `attach/tabs.rs:336–359, 534–545, 757–761`; `crates/terminal-core/src/daemon/client.rs:377–415`.

An attach call returns on the status answer. The replay and its boundary arrive asynchronously.

Switch to a previously unseen tab running an application with bracketed paste enabled and immediately paste multiline text. If the replay has not restored that mode yet, `modes()` returns the default and attach strips the brackets.

The program receives ordinary multiline input. The window already handles this distinction by holding input during reattachment.

### 9. Removing a pane can leave focus in an invisible pane

**Introduced.** `attach/arrange.rs:55–70, 114–128, 380–388`.

Consider a tab whose left side is a stack containing A and B, with B visible, and whose right side is focused pane C.

When C exits, `remove()` selects the first remaining pane, A. It does not bring A to the front of the stack. The screen still shows B.

Typing now goes to invisible A if it was previously attached, or fails if it was never attached. Close-pane also selects A.

The replacement focus should go through `go_to()`.

### 10. A split made without a saved parent is not restored

**Introduced.** `attach/arrange.rs:321–346`; `crates/tervin-app/tests/keep_running.rs:1018–1022`.

Start with one kept terminal A and no saved arrangement. Split it to create B, detach, and attach again.

The saved place for B names A. During reconstruction A is still in `left`, so the search through `tabs` cannot find it. B becomes a separate tab and A is appended afterwards.

The integration test saves A into a window session between the two attaches, masking precisely this case.

### 11. `Store::peek` reads databases the plan says to refuse

**Introduced.** `crates/block-engine/src/store.rs:3804–3815`; `attach/arrange.rs:197–226`.

A database with a newer `user_version` and compatible `workspaces` and `kv` tables is read normally. The existing `Store::refuse_if_newer()` check is bypassed.

The read-only flag prevents ordinary database writes and migrations. It does not guarantee unchanged WAL shared-memory files. The repository already explains that distinction at `store.rs:180–182, 227–245`.

`peek` also reads every workspace twice during ordinary startup, once for the layout and again for the prefix. It ignores `restoreSession` when deciding whether to use an existing saved arrangement.

Under normal WAL operation these reads should coexist with window writes. They can delay checkpoint progress, and in rollback-journal mode a reader can delay a writer's commit. The two-second timeout bounds waiting for locks, not the duration of a successful scan.

Use the existing newer-schema preflight and obtain the required session rows and appearance in one read.

## P3 — Remaining findings

| Finding | Location | Origin |
|---|---|---|
| The output filter explicitly permits `CSI n C` cursor movement. Its test expects `a   b\x1b[2Cc` to survive. That exceeds the plan's printable-text, SGR and spaces contract. I did not establish that arbitrary pane output can force an unmatched movement through the pinned formatter. Convert it to spaces and tighten the test. | `daemon/view.rs:125–139, 235` | Introduced |
| Bottom-line truncation counts Unicode scalar values instead of terminal cells. Wide characters and combining marks can leave the focus indication or confirmation text incorrectly positioned. | `attach/tabs.rs:879–911` | Introduced |
| The placement file uses an unlocked read-modify-write. Two attach clients opening splits concurrently can each overwrite the other's placement. Atomic rename protects file integrity but does not merge updates. | `attach/arrange.rs:311–315` | Introduced |
| Terminal cleanup resets several modes to defaults instead of restoring their previous values, including cursor shape, palette and keyboard settings. A custom cursor or palette established before attach can be lost. | `attach.rs:147–155, 158–179` | Pre-existing |
| The callback installation has early error returns that skip clearing one or both options. The present caller drops the terminal on error while the answer vector is still alive, so I found no demonstrated dangling-pointer use. The cleanup guarantee nevertheless depends on that caller. | `daemon/vt.rs:350–361`, `daemon/screen.rs:215–223` | Introduced |

## Checks that passed review

- **Output isolation.** Apart from the cursor-forward exception above, the row filter rejects control characters and non-SGR sequences. The title and folder paths use `clean_to`, and `bottom()` filters controls again. I found no direct forwarding of pane OSC, clipboard, hyperlink or mouse-mode sequences in the tabbed renderer.
- **Answer contents.** `view.rs:169–184` restricts replies to numeric CSI reports and selected final bytes. A program can influence reported coordinates and mode numbers, as expected. I found no path for arbitrary program-supplied text or Return through that filter.
- **Protocol compatibility.** `protocol.rs:375–395` correctly defaults absent fields to `None`, and the older Serde definition accepts unknown fields. Both wire directions work without a version change. An older supervisor deliberately provides neither restoration nor automatic answers.
- **Locking.** `server.rs:361–368, 543–551, 593–615` acquires the subscriber locks under the pane backlog lock, consistent with the existing broadcast path. I found no reverse acquisition that establishes a deadlock.
- **Callback lifetime.** The synchronous write, exclusive mutable borrow, serialized terminal access and immediate disposal on failure support the userdata lifetime. The `Vec` can reallocate its byte buffer without moving the `Vec` object referenced by userdata.
- **Outer-terminal cleanup.** The shared guard and panic hook cover ordinary returns, errors, handled termination signals and normal panic paths. Exact restoration of pre-existing emulator modes remains the older limitation described above. Pane-size restoration itself is outside the panic guard.
- **Program authority.** I found no new supervisor permission or socket operation available to a program in a pane. The existing account-level socket authority, rules classification and `TERVIN_PANE` check remain. The new input-routing failures nevertheless create unintended ways for user input to reach another pane.

The decisive issues are unintended closure, paste destination changes, duplicate answers, and reporting an unobserved exit. Those need correction and real-PTY regression tests covering the transitions, including delayed reads and overlapping clients.

**NO-GO**

---

## What was done with it

1. **Fixed.** Only what a person can type alone (Escape, or Escape and `[` or `O`) is let go after 30 ms, counted from the last read;
   an opening that was let go is still recognised when the rest comes. `a_paste_whose_first_bytes_came_late_is_still_no_command`.
2. **Fixed.** A question keeps its terminals, and a key counts only once the question has been drawn, on one row too.
   `attach_ends_nothing_that_was_not_asked_about_on_screen_and_a_paste_stays_with_its_pane`.
3. **Fixed.** A paste keeps the pane it began in; the rest goes nowhere if that ends, and it is said. The same test.
4. **Narrowed.** The supervisor is asked when a question is to be answered, not up to a second before. A window that attaches between
   that answer and the write can still answer too. Two `tervin attach` and no window: nobody answers, written in the user guide.
5. **Fixed in the supervisor**, which knows who asked for what.
   `a_pane_goes_back_to_the_size_of_who_is_still_there_whichever_viewer_leaves_first`.
6. **Fixed.** An end is said only if the supervisor still answers afterwards. No test: the moment cannot be held still from outside.
7. **Fixed.** Keys are read whole before a prefix is looked for. `a_prefix_that_is_a_sign_is_not_found_inside_another_key`.
   Escape after the prefix still takes it back; the plan now says so.
8. **Fixed.** An attach waits for its replay, at most two seconds. No test of its own.
9. **Fixed.** `the_keyboard_goes_to_a_pane_that_is_on_screen_when_its_own_ends`.
10. **Fixed.** `a_split_of_a_terminal_in_no_saved_tab_is_a_split_the_next_time`.
11. **Fixed**: a newer file is refused. Reading twice stays (two small reads at the start), and so does using a saved arrangement when
    "restore" is off: it is still the last one Tervin saved.

P3: the callback is now always taken out. The step over blanks stays and the documents say it. The width of wide characters in the bottom
line, and two attaches that open a split at the same moment, are left.
