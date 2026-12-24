# Spike 049: can a finished Block leave xterm and become a DOM card without losing a row?

**Verdict: GO**, with three findings Phase 3 must build on (below, "What the build inherits").
Taken 2026-11-15 on branch `spec-049-spike`, xterm 6.0.0, zsh 5.9, headless Chromium
153.0.8010.12 (Playwright's cached build), macOS, one machine, one afternoon.

## What was used, and what stands in for what

- **Bytes.** A real zsh 5.9 session with Tervin's own `crates/shell-integration/assets/tervin.zsh`
  sourced, a two-line prompt, PROMPT_SP on, ten commands (`seq 45`, output with no trailing
  newline, `ls -G`, 16/256/truecolor with bold and inverse, a `\r` progress line, CJK, a
  300-column line, invalid UTF-8, a colour across two lines, and `vim` opened and quit),
  recorded from a real PTY at 80x24 by `spike/capture-zsh.py` into
  `ui/src/terminal/fixtures/zsh-session.bin` (7,375 bytes, 11 prompts). Nothing is hand-built.
- **Stored bytes.** A Block's bytes are sliced from that stream between `133;C` and `133;D`,
  which is the range `block-engine` captures. `block_get` was not called: no app ran. One
  difference from the builder: it pauses capture on the alternate screen, and the slice does
  not, so the `vim` Block's slice carries vim's screen (it parses to an empty normal buffer,
  so the answer is the same).
- **The grid.** jsdom tests drive an unopened `Terminal`. The browser harness
  (`ui/spike049.html`, `ui/src/terminal/spike049-harness.ts`, driven by `spike/measure.mjs`)
  opens a real `Terminal` on the `dom` renderer and again with `@xterm/addon-webgl` loaded
  (the harness reports `webgl`; whether Chromium gave it a GPU or SwiftShader was not read).
- **Raw numbers** are in `spike/results.json`; rerun with `node specs/049-dom-command-cards/spike/measure.mjs`
  (about eight minutes; `SPIKE_QUICK=1` skips the card populations).

## Unknown 1: `term.clear()` inside the OSC 133 handler at `133;A`

**Answer: it may run inside the handler. No `term.write("", cb)` deferral is needed.**

`ui/src/terminal/history.ts` reads every row above the cursor line into cards at `133;A`, then
calls `term.clear()` from inside `term.parser.registerOscHandler(133, …)`. xterm 6.0.0's
`clear()` (`CoreBrowserTerminal.ts:1240`) keeps the cursor's line, moves it to row 0 and keeps
the cursor's column, and the parser carries on writing into the same buffer object, so the
bytes after the mark land where the shell put them.

`ui/src/terminal/spike049.dom.test.ts`, 6 of 6 passing:

| Test | What it saw |
|---|---|
| `a_release_at_the_prompt_mark_keeps_the_prompt_line_and_nothing_above_it` | After `seq 45` and the next prompt: `baseY` 0, the buffer is the two prompt lines and nothing else |
| `a_two_line_prompt_keeps_its_first_line` | Row 0 is `spike spike049-…`, row 1 is `% ` |
| `output_after_a_release_lands_where_the_shell_put_it` | After all ten releases, every row from the last prompt down equals a control terminal fed the same bytes with no release, cursor column and row included |
| `a_release_never_runs_on_the_alternate_screen` | A `133;A` written inside vim releases nothing and leaves the normal buffer's length alone; vim's own Block is released at the next prompt after it quits |
| `every_row_above_the_cursor_is_in_a_card_before_the_clear` | 10 releases; at each `clear()` call, the text of every row it is about to drop equals the text of the cards just published, line for line |
| `rows_no_block_owns_become_their_own_card_and_the_replay_is_whole` | 10,000 replayed rows, then a prompt: one unattributed card holding all 10,000, `replayed row 1` first |

**In the browser, with a renderer drawing**, on both rungs: the ten releases threw no page error,
the grid after the session read `["spike spike049-…", "% exit"]`, and a resize to 60x20 after it
read the same. A release of an ordinary Block takes **0.1 ms p50, 1 ms max** (`dom`) and
**0.2 ms p50, 0.9 ms max** (`webgl`), measured from the handler's entry to the end of `clear()`.

**Form C's row (6) re-taken, without the daemon.** 10,000 coloured replayed rows (buffer of
10,001), then the session's first prompt: **one unattributed card holding 10,000 of 10,000
rows**, the grid holding the two prompt lines. Form C's prototype took the same shape of buffer
from 10,011 rows to 11 with nothing holding them. The loss cannot recur through this release,
because the clear runs only after the card exists, and the test above asserts it at every clear.

**The cost that came with it: that release blocked the parser for 446 to 1,024 ms** (two runs
each: `dom` 510 and 446 ms, `webgl` 1,024 and 970 ms). Reading 10,000 rows into styled runs
cell by cell is that work; why the `webgl` rung doubles it was not established. A reattach
pays it once. T015 must not ship it as is: read text only at the release and style later, or
read in slices across frames, either of which keeps the order "card exists, then clear".

## Unknown 2: stored bytes in an unopened `Terminal` against the grid

**Answer: they draw what the grid drew, for every fixture, at the grid's width.**

`ui/src/terminal/outputparse.ts` parses a Block's bytes in one `Terminal` per window that is
never opened, with `unicode11` loaded, reset between Blocks, and read with the same `wellc.ts`
reader as the grid. `ui/src/terminal/outputparse.dom.test.ts`, 8 of 8 passing:

| Test | What it saw |
|---|---|
| `stored_bytes_draw_the_colours_the_grid_drew` | For all nine non-vim Blocks, the parsed runs equal the grid's runs, colour, bold and inverse included; `ls -G` draws `#75507b` for the link; `orange-bold` is `#ff8700` bold; truecolor is `#0ac85a` |
| `a_carriage_return_progress_line_draws_its_last_state` | `["progress 5/5"]` |
| `a_carriage_return_over_a_wrapped_line_depends_on_the_width_it_is_parsed_at` | At 10 columns the same bytes do not draw `progress 5/5` |
| `a_wrapped_line_is_one_logical_line` | 300 `x` as one line |
| `a_wide_character_is_one_glyph_and_keeps_its_line` | `漢字テスト wide 字` |
| `invalid_utf8_is_dropped_in_the_card_as_the_grid_drops_it` | `bad  end`, in both |
| `a_page_that_starts_inside_a_colour_needs_the_sgr_prefix` | `still green` alone has a default foreground; prefixed with `ESC[32m` it is `#4e9a06` |
| `the_offscreen_parser_never_opens_a_renderer` | No `webgl` context requested, no `canvas` or `.xterm` element added, `localStorage` (the renderer marker's home) unchanged |

In the browser, each of the ten released snapshots was replaced in place by its stored
rendering, and all ten bodies were equal in text. The harness's first count said 8 of 10. The two
it flagged were its own error: zsh breaks a long command echo itself with ` \r` and does not
leave a soft wrap, so those command lines take two logical lines and the harness's "skip two
prompt lines" was off by one.

**Parse cost, explained.** Built one `parseOutput` at a time, a Block costs **5.1 ms** (500
Blocks of 60 lines). The same 1.39 MB in one write to a plain terminal takes **37 to 41 ms**,
or 0.08 ms a Block. So about 98% of the 5.1 ms is waiting on xterm's write scheduling, one
timer turn per Block, and not parsing. At 2,000 cards that is **10.3 s** of build, all of it
avoidable by writing several Blocks per turn.

## Unknown 3: paint and scroll cost of 50 to 2,000 cards

Cards of real styled output, 60 lines each, alternating `CLICOLOR_FORCE=1 ls -G /usr/bin` and
`git diff --color` over this repository, in an 800x600 column above an opened grid. "Folded"
draws the last 10 lines and a "Show 50 more lines" button, as the design does. "Main/frame" is
`UpdateLayoutTree`, `Layout`, `PrePaint`, `Paint`, `Layerize` and `Commit` from the timeline
trace, summed over a scroll of the whole column at 300 px a frame and divided by the frames.
Raster runs off the main thread and is listed apart. `dom` rung shown. `webgl` agrees within
noise, and its rows are in `results.json`.

| Cards | Body | `content-visibility` | Elements | DOM build | To first paint | Main thread per scroll frame | Paint per frame | Raster per frame | Longest frame |
|---|---|---|---|---|---|---|---|---|---|
| 50 | folded | off | 1,200 | 4 ms | 19 ms | 0.24 ms | 0.14 ms | 2.8 ms | 17 ms |
| 500 | folded | off | 12,000 | 32 ms | 38 ms | 0.53 ms | 0.42 ms | 6.2 ms | 83 ms |
| 2,000 | folded | off | 48,000 | 125 ms | 148 ms | 0.88 ms | 0.76 ms | 2.7 ms | 50 ms |
| 2,000 | folded | auto | 48,000 | 92 ms | 102 ms | **5.16 ms** | 1.06 ms | 8.2 ms | **967 ms** |
| 500 | open | off | 62,250 | 178 ms | 206 ms | 0.60 ms | 0.49 ms | 5.7 ms | 300 ms |
| 500 | open | auto | 62,250 | 33 ms | 45 ms | 0.71 ms | 0.17 ms | 1.5 ms | 17 ms |

- **2,000 folded cards scroll at under 1 ms of main-thread rendering a frame** in Chromium,
  frame interval p95 16.8 ms on both rungs.
- **`content-visibility: auto` is the wrong tool for folded cards.** At 2,000 it multiplied
  main-thread rendering by six, mostly `Layout` (3,360 ms over the scroll against none) and
  `PrePaint`, with a 967 ms frame (1,817 ms on `webgl`). A folded card's real height (about 260
  px) disagrees with `contain-intrinsic-size: auto 220px`, so every card relaid out as it came
  into view. For opened cards it is the right tool: 500 opened cards built in 33 ms against
  178 ms. The plan's "platform feature first" holds for opened pages only, and the folded
  column needs no virtualisation at 2,000.
- **Typing in the grid did not move**: 60 samples per population, p50 33.3 ms and p95 35.0 to
  35.4 ms at every population, cards or none. That is the instrument's floor, two frames of a
  60 Hz headless compositor (a write, xterm's render, the next frame), so all it says is that
  no population added a frame. It cannot see anything finer.
- **The JS heap stayed at 4.8 to 7.2 MB** after a forced GC. Blink keeps DOM nodes outside that
  heap, so this does not price the 72,086 nodes of 2,000 folded cards. The resident set was not
  read.
- **Selection across two cards** (the Selection API, no pointer) copied
  `…44\n45\n% printf 'no newline at end'\n…`, with line breaks where the output had them, and
  the 300-column line, wrapped by CSS, copied as one line.

## What the build inherits

1. **The release must not read styled runs synchronously for large buffers** (446 to 1,024 ms for
   10,000 rows). The order stays "card holds the rows, then clear". Only the read changes.
2. **Parse in batches, not one write per Block.** 5.1 ms a Block is scheduling, and 0.08 ms is the
   work. `PAGE_LINES` can be set from that, not from the 5 ms.
3. **Parse at the pane's current width, and say so.** The store does not record the width a
   Block was drawn at. Cursor-addressed output (`\r` over a wrapped line, cursor-up redraws)
   draws differently at another width, and nothing can recover the original.
4. **Take the card's command from the Block record, never from the screen.** zsh hard-breaks a
   long command echo.
5. **Invalid UTF-8 is dropped by xterm 6.0.0, not drawn as U+FFFD.** The spec's edge case says
   otherwise and is wrong. The card matches the grid, which is what matters, and the sentence
   should change.
6. **The SGR prefix (FR-004) is needed.** A page that starts inside a colour loses it without one.
7. **Do not put `content-visibility: auto` on folded cards.** Keep it for opened pages.
8. **A wide-glyph bug in the form C reader was found and fixed.** `wellc.ts`'s `runsOfLine`
   measured a row with `translateToString(true).length`, which counts characters. Every row
   with a wide glyph lost one cell per glyph from its end (`漢字テスト wide 字` read as
   `漢字テスト w`). It now counts cells.
9. **A row the next row continues is read to its edge**, so trailing spaces inside a logical line
   survive. `logicalLines` joins rows xterm marks `isWrapped`.

## What this spike did not measure, and why

- **WKWebView.** Every paint, raster and frame number is headless Chromium on a software or
  unknown GPU path. Tervin's window is WebKit. US6's numbers must be re-taken in the real
  window (T034) before a budget is set.
- **The real app at all**: no Tauri, no PTY behind the grid, no `block://` events, no pairing
  queues in `TerminalPane.tsx`, no `block_get`. T006, T007 and T008 name the real window and a
  real daemon, and this spike stood in for them with the harness. The instruction for this run
  was not to start the app.
- **A real daemon reattach and `SIGKILL`.** The replay was 10,000 rows written to the grid, which
  is what a reattach delivers, but the daemon did not send them.
- **A pointer drag, ⌘F, vi-mode, `less`, `htop`, Claude Code's interface.** None was driven.
- **Resident set**, and **paint cost of the grid itself** under cards (only the column was scrolled).
- **bash, fish and pwsh.** Only zsh's bytes were recorded. In bash, with no PROMPT_SP, output
  without a trailing newline leaves the cursor mid-row at `133;A`. That row is kept by the clear
  and stays in the grid above the prompt, so it is not lost, but the snapshot card does not have
  it and only the stored rendering does. Inferred from `clear()`'s source, not observed.

## Gates on this branch

Recorded in the commit message.
