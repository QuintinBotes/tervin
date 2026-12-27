# Codex review of #983, round 1

One static review of `1aef2dbb`. Verdict: NO-GO. What was done about each finding comes first, the verdict as it was
written after it. The fixes are in the commit that adds this file. No second review was asked for.

## P1

1. **Wrapped buffer hangs the window.** Fixed: the join stops at the buffer's length.
   `a_buffer_that_is_one_wrapped_line_from_end_to_end_is_read_once`
2. **Hidden files that an ignore file lets in.** Fixed: the search leaves out every path with a hidden part, whatever
   the walk yields. `a_hidden_file_an_ignore_file_lets_in_is_still_not_read`. A `.ignore` that lets in a file git
   ignores is still honoured, as the file-name search and ripgrep do: a person wrote that line to say so.
3. **Ignore files are read without a bound.** The walk that builds the list of names did the same when a project was
   opened. Reported, filed as #996, and fixed in a commit of its own on this branch: `file-index/src/rules.rs` reads
   them, with tests for a FIFO, a link and a file over the bound at every place one is read from.
4. **The project's own folder swapped for a link.** Not a fault of this change. The root is the host's own open project,
   and opening a project through a link is allowed; every command that reads the project resolves it the same way.
5. **A pane that comes to a password during the scan.** Fixed: asked after every pause and before a pane's lines are
   given; they are dropped and the pane is counted. `a_pane_that_comes_to_a_password_during_the_search_gives_no_line`.
   Lines found and drawn before the pane came to its password stay: they were read when nothing was hidden.

## P2

| Finding | What was done | Test |
|---|---|---|
| Stop lost before start | Fixed: 1,024 waiting flags instead of 64, and the window no longer sends a stop for a search that ended. Ids are random, so two searches do not share one | `a_stop_ends_the_search_it_names_even_when_it_arrives_first`, `api.search.test.ts` |
| Stop during the pause in typing | Fixed: there is no Stop until this query's search has begun; the old one is stopped by the typing | `enter_does_nothing_until_the_rows_are_the_answer_to_the_query` |
| Old results answer Enter | Fixed: Enter waits for the answer to the query in the box. A click still opens the row that was clicked | same |
| Selection moves under the person | Fixed: once Enter works, the first row is held on to while others arrive | `the_selected_row_stays_selected_while_rows_arrive_above_it` |
| Another project's answers stay | Fixed: a change of project searches again | `another_project_is_searched_again` |
| Duplicate lines when a command ends | Fixed: the pane is read again, three times at most | `a_command_that_ends_during_the_search_gives_its_lines_once` |
| Newest lines left out | Fixed: the unread first lines are loaded before an older command can fill the share | `the_first_lines_of_a_long_command_are_read_from_what_the_store_kept` |
| Card out of view | Said, in a notice: the cards have no rows while a program fills the pane, and that is spec 049's design | `a_line_in_a_card_behind_a_program_that_fills_the_pane_is_said_to_be_out_of_view` |
| Moved line opens another one | Fixed: only a line that says exactly the same | `a_line_opens_the_one_that_says_the_same_and_not_one_that_contains_it` |
| Card line number out of date | Fixed: the text at the number is checked first | `a_card_line_is_still_the_one_opened_once_its_record_arrives` |
| Stopped search counts every pane | Fixed: panes are counted as they are finished | `a_scan_gives_way_and_a_stopped_one_returns_what_it_has` |
| Empty sentence says too much | Fixed: it speaks of the lines that were read | `a_search_that_found_nothing_speaks_only_for_what_it_read` |
| Depth sentence is wrong | Fixed: "what is inside N folders 24 levels down" | `every_bound_that_was_reached_is_said` |
| Lone carriage return | Fixed: lines are counted as the editor counts them, in the search and in the read-only view | `lines_are_numbered_as_the_editor_numbers_them`, `a_document_opens_as_its_source_and_a_read_only_one_marks_the_line` |

## P3

Fixed: the per-file cut reported together with the full answer, the marker left behind by a stop, the note about modes
with no group on screen, the terminal sentence that promised a Blocks search, and the plan's two numbers. Found while
fixing and fixed with them: a full-screen program on a screen taller than 64 rows was read for its last 64 only.

Left: the length of a query has no bound of its own (it comes from this window, and the compiled pattern has one). A long
line in a file ruled out as a whole is not counted, because that file was searched to its end. One very long card is
matched in one go, as the find bar does.

## The verdict

Reviewed `1aef2dbb` against its parent, the #983 plan, and the repository rules. I read the installed `ignore`, `walkdir`, xterm, CodeMirror and Tauri implementations where their behavior determines the result.

**I found five P1 issues.** The most immediate is a terminal scan that can hang the entire window.

### P1 — Exposure or hang

#### 1. A fully wrapped terminal buffer can hang the window

**Introduced by this commit.**

- `ui/src/components/terminalsearch.ts:170–179`
- `@xterm/xterm/src/common/public/BufferApiView.ts:27–32`
- `@xterm/xterm/src/common/CircularList.ts:87–88,238–240`

**Input:** A running command prints one uninterrupted line long enough to fill the entire scrollback and discard its original first row. Open Search everywhere and type anything.

Every remaining row can have `isWrapped === true`. The forward loop in `lineAt` has no `next < buffer.length` check. xterm's underlying list indexes modulo its capacity, so reading beyond the last row returns the first row again.

The loop continues concatenating text until the window hangs or allocation fails. Neither the 8 ms pause nor Stop is reached. The previous implementation explicitly checked the buffer length.

#### 2. Hidden files, including `.env`, can be searched

**Introduced for file contents.** The name walk already had this behavior.

- `crates/file-index/src/lib.rs:343–363,375–381`
- `crates/file-index/src/grep.rs:163–200`
- `ignore-0.4.35/src/dir.rs:527–535,721–726`
- `ui/src/lib/strings.ts:1921`

**Input:** A project containing `.env` and a `.gitignore` with `!.env`.

The `ignore` crate applies hidden-file exclusion only when no explicit ignore or inclusion rule matched. An explicit inclusion therefore admits the hidden file. An inclusion in `.ignore` can also override a Git exclusion.

Grep performs no independent hidden-path check before reading and returning excerpts. The unconditional sentence promising that hidden files are excluded is false.

#### 3. Ignore-file processing bypasses the read and time bounds

**Introduced for this command.** The underlying walker is inherited.

- `crates/file-index/src/lib.rs:343–363`
- `crates/file-index/src/grep.rs:163–171,267–280`
- `ignore-0.4.35/src/dir.rs:432–459,1096–1098`
- `ignore-0.4.35/src/gitignore.rs:454–485`

**Input:** A project with a `.gitignore` that is a FIFO without a writer, or an exceptionally large ignore file.

The walker opens and parses ignore files itself, before yielding the entry where grep checks cancellation and elapsed time. Those opens use ordinary `File::open`, independently of `CheckedDir`, `O_NONBLOCK` and the 4 MiB limit.

The FIFO can leave the search pending indefinitely. Large ignore files have no corresponding input bound. Ignore-file symlinks are also followed. Parent and global ignore configuration is read outside the project by design, although those contents are not returned as search hits.

#### 4. The project root itself can be followed through a link

**Introduced for this command**, through existing path helpers.

- `crates/tervin-app/src/text_search.rs:62–68`
- `crates/file-index/src/store.rs:502–505`
- `crates/tervin-core/src/paths.rs:524–530,556–567`
- `walkdir-2.5.0/src/lib.rs:856–872`

**Input:** The open project directory is moved and its old pathname becomes a symlink to another directory before the next search.

The command captures a pathname. `walkdir` follows root links by default, even with ordinary link following disabled. `CheckedDir` also explicitly follows its trusted base when opening it.

The search can consequently return contents from the replacement directory. Descendant links are correctly refused by the file-opening path. The root is the exception.

#### 5. A pane entering secure input during a scan remains searchable

**Introduced as a race by the asynchronous scan.** The old scanner had no secure-input exclusion at all.

- `ui/src/components/terminalsearch.ts:78–113,130–143,158–165`
- `ui/src/components/TerminalPane.tsx:6108–6114`

**Input:** A large pane is being searched. During a yielded slice, its program enters secure input and draws a password-related prompt or partially masked input in a row the scan has yet to visit.

Secure input is checked before starting the pane. It is never checked again after a pause, during stored-page loading, or before publishing the hits.

The scan can read and publish text while the pane is marked secure. It also continues displaying earlier hits if the pane becomes secure while the box remains open.

### P2 — Incorrect results or behavior

| Finding | Concrete input and consequence | Lines | Introduced |
|---|---|---|---|
| **Stop can be lost before start** | Deliver stops for 65 distinct IDs, then start the first search. Cleanup removes its unclaimed flag, so it runs. Two simultaneous starts using the same ID also share a flag that the first completion removes. | `text_search.rs:47–53,79–99` | Yes |
| **Stop during debounce is ineffective** | Change a running query and immediately press the still-visible Stop button. The replacement closure calls an empty `stopText`. The timer subsequently starts the file search anyway. | `UniversalSearch.tsx:634–644,688–699,922–924,1081–1091` | Yes |
| **Previous results remain actionable** | Search `alpha`, replace it with `beta`, then press Enter within 140 ms. The highlighted `alpha` result can still open or fill the pane. Old host results can remain alongside new file results for longer. | `UniversalSearch.tsx:623–643,689–721,954–956,1060` | Pre-existing for host results. Extended to file text and modes here. |
| **Default selection changes under the user** | A file hit arrives first and is highlighted. A matching Block arrives above it before Enter. With `chosen === null`, the selection remains index zero and Enter types the Block command instead of opening the file. | `UniversalSearch.tsx:466–474,564,922–924,954–956,1642–1652` | New file-result case. The underlying fallback existed. |
| **Project changes leave old answers visible** | Search project A, then open project B in another workspace window. The box continues showing A's excerpts under the current project. Opening one can produce an outside-project refusal. | `UniversalSearch.tsx:692–696,742,834–841`, `App.tsx:838–850` | Yes for file contents |
| **A finishing command produces duplicate hits** | A command prints a matching line near the bottom of a large grid and finishes during a scan pause. The captured grid hit survives, and the subsequent card scan finds the same line again. Both consume the pane's allowance. | `terminalsearch.ts:99–111,130–143,157–164`, `history.ts:480–488` | Yes |
| **Newest matching lines can be omitted** | A newer long card has a match on an unloaded earlier page. Older cards supply five loaded matches. The five fill the allowance, so `loadOnce` is skipped and the newer match never competes. | `terminalsearch.ts:99–106,158–164` | Yes |
| **Card results can open somewhere invisible** | Finish a command containing `quokka`, then run a full-screen application or another command that fills the grid. Search for `quokka` and open its card hit. The result reports success while the card column is hidden. | `terminalsearch.ts:99–105,213–215`, `TerminalPane.tsx:5073–5100` | Yes |
| **A moved result can open the wrong line** | A grid line reads `error`. The command finishes with a later line `another error occurred`. The fallback searches for a substring and picks the last matching line, which is the latter. | `terminalsearch.ts:203–220`, `historyfind.ts:114–128` | Yes |
| **A card's line number can become stale** | Search a finished card before its Block record arrives. Its prompt is included in `bodyOf`. When the record arrives, the prompt disappears and output lines shift. Opening the saved result trusts the old line number without checking its text. | `terminalsearch.ts:160–163,213–215`, `history.ts:199–200,591–598` | Yes |
| **Stopped searches overstate coverage** | Stop after the first of three panes. The answer still reports three panes searched because it counted eligible panes before starting. The empty sentence can claim no match while panes remain unread. | `terminalsearch.ts:78–83,92–99`, `UniversalSearch.tsx:824–826,1592–1598` | Yes |
| **The file empty state overstates absence** | Put the only matching line in a 5 MiB file, a line exceeding 64 KiB, or a file left unread by Stop. The group says no file in the project has a matching line despite the incomplete search. | `UniversalSearch.tsx:849–855`, `strings.ts:1917,1927–1933` | Yes |
| **The project depth report describes the wrong thing** | A directory exactly 24 levels down contains only a file, or only an ignored child. `too_deep` increases and the UI claims a folder more than 24 levels down was left out. There may be no such folder. | `grep.rs:180–183`, `file-index/src/lib.rs:333–335`, `strings.ts:1932` | Yes for this report |
| **Some file lines open at the wrong editor position** | An editable file contains `first\rsecond\nneedle`. Rust reports `needle` on line 2. CodeMirror treats the lone carriage return as a line break and displays it on line 3. | `grep.rs:225–227`, `CodeEditor.tsx:592–594,694–699` | Yes |

### P3 — Remaining discrepancies

- **Unbounded request sizes.** `text_search.rs:20–28,47–53,79–81` and `grep.rs:54–63`. The compiled-regex limit does not bound the incoming query, its escaped copy, parsing memory, or the ID strings retained in the stop map. There is also no command-level concurrency limit.
- **Long-line accounting depends on the query.** `grep.rs:218–233`. A 70 KiB line containing only `x` contributes zero long lines to a literal search for `y`, but one to the equivalent regex search. The whole-file shortcut bypasses the counter.
- **The per-file allowance differs from the plan.** `grep.rs:145–147`. The normal 20-result request permits five hits from one file, despite the plan specifying a tenth, which would be two.
- **The report can omit a simultaneous per-file cutoff.** `grep.rs:241–247`. When the next matching line exceeds both limits, the global check wins and `cut_files` is not incremented.
- **The batching and excerpt bounds are slightly exceeded.** `grep.rs:168–171,258,295–302`. The final flush is unconditional, and an excerpt can contain 202 characters with both ellipses.
- **Stopped scans leak markers.** `terminalsearch.ts:138–143`. The cancellation break skips `mark.dispose()`.
- **The 8 ms slice is advisory.** `terminalsearch.ts:130–143,158–165` and `historyfind.ts:114–128`. A complete wrapped line or complete card is processed before yielding, including matches beyond the requested allowance.
- **Some mode combinations give no explanation.** `UniversalSearch.tsx:709–716,1030–1055`. Select only Blocks and enable Match case. Every source is suppressed and the explanatory note sits inside the branch that requires a section to exist.
- **The terminal empty sentence promises a Blocks search that may not have happened.** `UniversalSearch.tsx:824–826` applies even with Scrollback alone or Match case selected.

All P3 items are introduced here except the unconditional reference to Blocks, which was already present and now has another way to be false.

### What held up

The new commands accept no directory argument. Ordinary descendant files are opened with descriptor-relative link refusal and nonblocking flags, and the actual byte read is capped even if the file grows. The host checks for an additional match before declaring the global result limit reached.

I found no direct PTY write in the new terminal scan or its reveal path. The selection race above can nevertheless route Enter to an existing write action. Explicit keyboard selection by row key survives ordinary insertion above it.

This was a static review as requested. I did not run tests, reproduce the hangs, or change files.

**NO-GO**
