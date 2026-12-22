# Spec 049: review of the built diff, round 1

One read-only Codex review (`gpt-6.3-astra`, high effort) of `origin/v3-p4-models...f87c37b0`, on
2026-12-22. Verdict: **NO-GO**. The fixes below are in the next commit and have not been reviewed.

| Finding | What was done | Held by |
|---|---|---|
| 1 P1, 4, 5, 10 | The host judges the whole output and cuts pages only from output that stays on its own lines; every page starts and ends outside a sequence | `output_is_drawn_anywhere_only_when_all_of_it_stays_on_its_own_lines`, `output_only_its_pane_can_draw_has_no_pages` |
| 2 P1 | An answer is put on a card only if the card is as it was asked about | `a_page_that_answers_after_the_fold_let_go_of_the_one_below_it_leaves_no_gap` |
| 3 | Output with a line longer than a page keeps the screen's rows; long lines are no longer cut | `output_only_its_pane_can_draw_has_no_pages` |
| 6 | `133;D` ends the command's rows; what follows it is a card of its own | `what_is_printed_between_a_commands_end_and_the_next_prompt_stays` |
| 7 | As 2, and the pane's history must be the one that asked | `a_page_asked_for_by_a_closed_pane_is_not_drawn_in_the_one_that_took_its_id` |
| 8 | Find waits for a first page that is on its way, then counts and reveals again | `a_match_found_before_the_first_page_arrived_is_still_drawn_after_it` |
| 9 | Find reads pages through the card's own parser, not `block_output` | `a_line_not_loaded_is_searched_as_the_terminal_draws_it` |
| 13, pre-existing | Fixed: a success nobody gave a code says "Finished" | `a_command_whose_exit_code_nobody_reported_says_finished_and_no_number` |
| 11, pre-existing | Fixed 2026-12-22: the release counts and reads to the last row with content, below the cursor included | `rows_a_command_left_below_the_cursor_are_on_its_card`, `rows_that_were_below_the_cursor_before_a_command_are_not_called_its_output` |
| 12, pre-existing | Fixed 2026-12-22: the boundary and the banner wait behind the reads the gate holds | `a write of Tervin's own meant to follow the output waits for the output held here` |
| P3, spill validation | A read that ends early is now an error. A spill longer than the Block's total is still read whole | none for the short read |
| P3, event and stored previews | Open: they differ for output holding a NUL or bytes that are not UTF-8 | none |
| P3, replayed agent summaries | Open, pre-existing: the event can lack a stored bookmark or note | none |
| P3, memory | Open: a card keeps its last page, up to 2,000 lines. Find now keeps at most 10,000 lines of text a command and no split copy of the output | none |

## The verdict as given

### Review of `origin/v3-p4-models...HEAD`

Reviewed through `f87c37b0`, including the existing release path covered by the review gate.

**The paging implementation has merge-blocking correctness defects.** I reproduced lost output, a skipped middle page, and parser state leaking between commands. The IPC access boundary and the generated prefix’s character set look sound.

### P1 — Output corruption

### 1. An incomplete escape sequence can suppress subsequent commands’ output

**Introduced by this diff in production.** The shared parser previously existed only in the spike.

`crates/block-engine/src/store.rs:3727–3737`  
`ui/src/terminal/outputparse.ts:21–46`  
`ui/src/terminal/history.ts:342–359`

Consider stored output consisting of 13 ordinary lines followed by:

```text
ESC ] 1337;File=: + 1,048,576 × A + BEL
```

The last page has nowhere safe to cut. `page_of` returns an empty page with a smaller offset. The preceding page consequently ends **inside the OSC**, without its terminator.

The UI writes that incomplete OSC into its shared terminal. xterm's `reset()` resets the buffer and attributes but leaves the escape parser's pending input intact.

I reproduced this using the repository's `parseOutput` and installed xterm. After parsing the incomplete OSC, parsing an unrelated command containing `normal\r\n` returned **zero rows**.

This can affect other cards and other panes. The page protocol must avoid producing incomplete sequences, and independent parses need genuinely isolated parser state.

### 2. Folding during an outstanding page read silently removes a middle page

**Introduced.**

`ui/src/terminal/history.ts:334–369,590–595`

Take a 6,000-line command:

1. Load lines 4,001–6,000.
2. Open it and load lines 2,001–4,000.
3. Request lines 1–2,000.
4. Fold before that request completes.

`releasePages` restores the last page. The outstanding request then prepends its result to that restored page without checking that the expected intervening page is still present.

The card now contains lines **1–2,000 and 4,001–6,000**, with `start = 0` and `above = 0`. The missing 2,000 lines cannot be requested again.

I reproduced this with the actual history module and delayed page responses. The equivalent three-page fixture ended as `["A", "last"]`.

Validate the expected page offset and read generation before applying every result, including failures.

### P2 — Incorrect or missing output

### 3. A long first line is permanently inaccessible

**Introduced.**

`ui/src/terminal/historyfind.ts:59–75,94–99`  
`ui/src/design/tervin/CommandCard.tsx:227–233,379–383`

Input:

```text
needle + 1,048,574 × X + CRLF
```

The last page starts at byte 6, with zero complete lines above it.

The UI treats `above === 0` as complete output. It offers no earlier-page control, `loadTexts` skips the command, and searching for `needle` returns no match without a partial-search warning.

I reproduced all three results. The byte offset determines completeness. A line count cannot substitute for it.

### 4. The escape scanner permits cuts inside sequences xterm still considers open

**Introduced as a paging defect.** The underlying stripping machine predates this diff.

`crates/block-engine/src/parse.rs:103–132,317–320`  
`crates/block-engine/src/store.rs:3720–3733`

Input:

```text
ESC P q BEL + 1,048,574 × A + ESC \
```

The scanner treats BEL as terminating the DCS. xterm continues consuming its payload until ST.

The byte floor lands immediately after BEL, where the scanner permits a cut. I verified that xterm renders the complete input as **zero lines**, while the resulting last page renders **1,048,574 visible A characters**.

The scanner also treats `ESC #` as a complete escape, although `ESC # 8` is a three-byte terminal instruction.

The existing escape stripper is insufficient as a page-boundary authority.

### 5. Redraw detection examines only the last page

**Introduced.**

`ui/src/terminal/history.ts:342–359`  
`ui/src/terminal/outputparse.ts:64–72`

Input:

```text
before\r\n ESC [ 2 J ESC [ H
```

followed by 2,000 lines of `tail\r\n`.

The erase and cursor positioning are on the earlier page. The last page passes `drawsAnywhere`, so the screen snapshot is discarded. Earlier pages never undergo that check.

Searching for `before` finds line zero through `block_output`. Loading the earlier page erases that text during parsing, leaving `tail` at line zero instead.

I reproduced the match and the incorrect revealed line. Whether output can be reconstructed independently needs to be established across the entire captured stream before replacing the snapshot.

### 6. Output between command completion and the next prompt disappears

**Introduced by the snapshot replacement.**

`ui/src/terminal/history.ts:385–430,346–348`  
`ui/src/components/TerminalPane.tsx:5836–5852`

Input, with OSC marks abbreviated:

```text
133;C
out\r\n
133;D;0
job done\r\n
133;A
```

The release initially holds both `out` and `job done`. The builder stopped capturing at `D`, so the stored output contains only `out`.

Once the page arrives, the entire card body is replaced. **`job done` disappears from history.**

I reproduced the transition from `["out", "job done"]` to `["out"]`. This can happen with background-job notifications and shell hooks.

The release needs a command-end boundary for separating unowned rows from rows that stored output may replace.

### 7. A page response can overwrite a newer card

**Introduced.**

`ui/src/terminal/history.ts:324–348,539–562,599–607`

Start a delayed read for Block A, dispose its history, then attach another history under the same pane ID and release its first card for Block B. Both cards have key `o0`.

When A's response returns, `change` looks up the current history by pane ID and the current card by key. It never checks history identity or Block ID.

I reproduced a card whose Block ID was `new` and whose body was `OLD`.

Ordinary ⌘K and close without ID reuse correctly discard the response. A replacement record under an existing key remains vulnerable. Check history identity, Block ID, generation and expected offset together.

### 8. Search loses its selected match when the initial page arrives

**Introduced.**

`ui/src/components/TerminalPane.tsx:1357–1379`  
`ui/src/components/SearchOverlay.tsx:70–78`  
`ui/src/terminal/historyfind.ts:72–99`

A 2,001-line command has `needle` on its first line. Start searching while its initial page request is outstanding.

The screen snapshot contains `needle`, so the search selects line zero. `loadTexts` and `reveal` both return immediately because the card has no stored page yet.

Then the last 2,000 lines replace the snapshot. Line zero disappears, and nothing reruns the search or reveal.

I reproduced the selected match disappearing when `above` changed from zero to one. The search needs to react to snapshot replacement as well as query changes.

### 9. Stored-text search disagrees with terminal carriage-return rendering

**Introduced.**

`ui/src/terminal/historyfind.ts:55–56,109–115`

Put this line above the last 2,000 lines:

```text
abcde\rX\r\n
```

A terminal displays `Xbcde`. `shown()` returns `X`.

Searching for `bcde` finds nothing and reports complete coverage. After the page loads, the same search finds the line. I reproduced both results.

Carriage return moves the cursor. It does not erase the remainder of the line.

### 10. The SGR prefix is safe but can restore the wrong colour

**Introduced.**

`crates/block-engine/src/parse.rs:201–274,294–310`

For example, put the following before a page boundary:

```text
ESC [ 31 m ESC [ ! p
```

The second sequence is a soft terminal reset. xterm restores default foreground. `OutputScan` retains red, so the next page receives `ESC[0;31m`.

Another example is:

```text
ESC [ 31 m ESC 7 ESC [ 32 m ESC 8
```

xterm restores red. The scanner retains green.

I verified both terminal behaviours against the installed xterm. The generated prefix itself is confined to the promised alphabet. Its semantic equivalence is incomplete.

### P2 — Existing defects exposed by the review gate

### 11. The release clears rows below the cursor without preserving them

**Pre-existing.**

`ui/src/terminal/history.ts:435–449,516–528`  
`ui/src/components/TerminalPane.tsx:4103–4106`

Write the following after a command start, then emit `D` and `A`:

```text
one\r\nTWO\r\n ESC [ 2 A
```

The cursor returns to the row containing `one`. The release reads only rows strictly above the cursor. xterm's `clear()` preserves the cursor row and discards all the other rows, including `TWO`.

I reproduced the loss with the installed xterm and the repository's history handler. The resulting command card had no output rows.

The later redraw fallback cannot recover a row the snapshot never captured. This breaks the review gate's central preservation claim independently of the new page command.

### 12. Reattach can resume before replay bytes have entered xterm

**Pre-existing.**

`ui/src/components/TerminalPane.tsx:1184–1209,1230–1260,4527–4561`

On a WebGL pane, let the replay contain an image introducer followed by a recorded command's OSC marks. Keep the image addon import pending until after the replay boundary arrives.

`ImageAddonGate` holds the replay bytes. The boundary callback bypasses that gate and queues `forgetBlockStarts` and `resume` directly on xterm.

They can execute before the held replay is written. Its recorded `C` is then counted as a live start, and the next live Block event can bind to the replayed command.

The boundary needs to travel through the same ordered write path as the bytes.

### 13. Successful agent cards invent an exit code

**Pre-existing.**

`crates/tervin-app/src/agent_blocks.rs:245–260`  
`ui/src/design/tervin/CommandCard.tsx:128–130,141–145`

For an agent completion with `exit_code_reported = false`, inferred success and a positive duration, the host deliberately produces:

```text
status = succeeded
exit_code = null
```

The card and its accessible name both say **exit 0**.

That number was never observed. The failed-status branch already handles a missing numeric code correctly. Success needs the equivalent treatment.

### P3 — Design and completeness

- **Introduced — spill validation is one-sided.** `store.rs:3680–3688,3709–3711,3736–3737`. A nontruncated Block reporting 300,000 bytes whose spill contains 300,000 bytes plus `EXTRA` returns the extra bytes. A file shortened after metadata inspection can also produce a successful short read. Validate the expected length and enforce complete reads.
- **Introduced — event and query previews differ on binary output.** `query.rs:161–165,188` and `store.rs:1271,3796`. For `a\0b`, the event preview contains all three characters, while SQLite's text `substr` returns `a`. I confirmed the SQLite behaviour in memory. Invalid UTF-8 also takes different paths through lossy event conversion and strict database string decoding.
- **Pre-existing — replayed agent summaries can disagree with persisted metadata.** `agent_blocks.rs:409–425`. Replaying an already bookmarked and annotated call skips persistence but announces the freshly constructed Block. Its summary can lose the stored bookmark and note. The existing replay test checks persistence only.
- **Introduced — folded memory and search memory exceed the intended design.** `history.ts:346–348,590–595` keeps the entire last page per card, potentially 2,000 lines each. `historyfind.ts:72–85` additionally caches complete split outputs up to 8 MiB per eligible Block without a pane-wide budget. The 10,000-line search limit bounds matching, not allocation.

### Checks that passed

| Area | Assessment |
|---|---|
| Page progress | With the host's positive bounds, every nonterminal cursor decreases, including the empty-page fallback. |
| Page contiguity | Ordinary pages are contiguous. The oversized-sequence fallback deliberately skips bytes and can return an offset inside a sequence. |
| UTF-8 | Normal cuts reject continuation bytes. The empty-page fallback bypasses that check, and an arbitrary caller-supplied `before` can split a character at the page end. |
| Host memory | The scan uses a fixed 64 KiB buffer, bounded line-start history and bounded SGR parameters. The IPC page payload is bounded by 1 MiB plus prefix and header. |
| Prefix safety | `SgrState::sequence` constructs numeric parameters and fixed punctuation. I found no route for output-controlled OSC or cursor instructions in the generated prefix. |
| IPC scope | Same store and Block-ID lookup as `block_output`. The new command additionally exposes original escape sequences and non-UTF-8 bytes from stored output. |
| IPC encoding | `tauri::ipc::Response::new(Vec<u8>)` produces a raw response with two little-endian `u64` fields. |
| External transmission | No new network or external transmission path found. |
| Card controls | Copy reads stored output and writes the clipboard. Folding and paging read history. Existing link activation opens or copies its destination. No pane-write path found. |
| Ordinary pairing | `recordBlockEndRow` precedes release. `commandStart` takes the correct pre-increment ordinal. Disposed markers do not prevent `history.finish`. The pairing bounds preserve ordinal alignment. |
| Clear ordering | Publication precedes decoration disposal and `term.clear()`. The sliced-release generation check handles ordinary ⌘K invalidation. |
| Event consumers | I found no listener requiring a removed whole-Block field. Switching to `BlockSummary` fixes the missing `output_total` contract. |

**Verification scope:** Read-only source review, base-branch comparison, in-memory SQLite checks, and executable probes using the repository's TypeScript modules and real installed xterm. Delayed IPC responses were simulated. I did not run the Rust workspace suite or the native Tauri window. I made no repository edits.

The two P1 defects alone warrant holding this change. The release preservation and reattach findings also mean the existing review gate should remain open.

**NO-GO**
